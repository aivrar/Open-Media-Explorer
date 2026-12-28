#!/usr/bin/env python3
"""Windows-native World Media launcher.

This is the portable Windows entry point. It starts the local HTTP server on
127.0.0.1, opens the UI in a WebView2 desktop window, and stores all runtime
state beside the launcher. End users do not need Python, Node, WSL, or Linux.
"""
from __future__ import annotations

import os
import socket
import stat
import sys
import threading
import time
from pathlib import Path

import worldmedia_window_state as window_state
from worldmedia_browser import WebViewFullscreenWindow
from worldmedia_runtime import (
    DEFAULT_SERVER_PORT,
    configured_server_port,
    ensure_state_directories,
    get_runtime_paths,
    migrate_legacy_state,
    normalize_server_port,
)
from worldmedia_single_instance import (
    ALREADY_RUNNING_EXIT_CODE,
    bring_own_window_to_front,
    claim_data_folder,
    wait_for_folder,
)
from worldmedia_theme import NativeThemeBridge, saved_theme


APP_TITLE = "World Media"
DEFAULT_PORT = DEFAULT_SERVER_PORT
# If the stable default is occupied, avoid common development ranges rather
# than silently switching the profile to a neighboring port.
FALLBACK_PORTS = range(19124, 19180)
# How long a busy preferred port is waited for at start (a copy that was just
# closed needs up to about 5 seconds to shut down; see main()).
PREFERRED_PORT_WAIT_SECONDS = 8.0
PORT_WAIT_STEP_SECONDS = 0.25
# How long the program on a busy port gets to say it is World Media.
PORT_CHECK_TIMEOUT_SECONDS = 0.5
PORT_BIND_ATTEMPTS = 5
MAX_NATIVE_LOG_BYTES = 8 * 1024 * 1024
_LOG_HANDLE = None


_EDIT_MENU_COMMANDS = {
    "cut", "copy", "paste", "pasteAndMatchStyle", "pasteAsPlainText", "selectAll", "undo", "redo",
}


def _hidden_context_menu_items(items):
    """Indices to remove from a WebView2 menu of (name, is_separator) pairs."""
    kept = set()
    separator = None
    for index, (name, is_separator) in enumerate(items):
        if is_separator and kept and separator is None:
            separator = index
        if name in _EDIT_MENU_COMMANDS:
            if separator is not None:
                kept.add(separator)
                separator = None
            kept.add(index)
    return [index for index in reversed(range(len(items))) if index not in kept]


def _initial_window_bounds(saved, form=None):
    try:
        import clr

        # Match pywebview's DPI awareness before WinForms caches screen sizes.
        if form is None and os.name == "nt":
            from ctypes import windll

            windll.user32.SetProcessDPIAware()
        clr.AddReference("System.Windows.Forms")
        from System.Windows.Forms import Screen

        primary = window_state.rectangle_tuple(Screen.PrimaryScreen.WorkingArea)
        monitors = [window_state.rectangle_tuple(screen.WorkingArea) for screen in Screen.AllScreens]
        return window_state.resolve_window_bounds(saved, monitors, primary, scale=window_state.dpi_scale(form))
    except Exception as error:
        print(f"[native] Screen working areas unavailable: {error}", flush=True)
        return None


def _webview_geometry(bounds):
    # pywebview 6.2.1 multiplies all five arguments by the starting monitor's
    # scale before moving the HWND. before_show sets the exact physical rect.
    if bounds is None:
        return dict(width=1280, height=860, x=None, y=None, min_size=(980, 660))
    scale = window_state.dpi_scale()
    return dict(width=round(bounds.width / scale), height=round(bounds.height / scale),
                x=round(bounds.x / scale), y=round(bounds.y / scale),
                min_size=tuple(round(value / scale) for value in bounds.min_size))


def _bind_window_state(form, fullscreen, state_dir, bounds):
    """Restore and track outer bounds on the WinForms UI thread."""
    from System.Drawing import Rectangle, Size
    from System.Windows.Forms import FormStartPosition, FormWindowState, Timer

    # pywebview scales the creation arguments by DPI. Work directly in the
    # same units as Screen.WorkingArea, including the minimum and title bar.
    form.StartPosition = FormStartPosition.Manual
    form.WindowState = FormWindowState.Normal
    form.MinimumSize = Size(*bounds.min_size)
    form.Bounds = Rectangle(bounds.x, bounds.y, bounds.width, bounds.height)
    # Snapshot the actual normal bounds before maximizing. The first event
    # after binding may already be a minimize.
    latest = window_state.state_from_bounds(form.Bounds, bounds.maximized)
    if bounds.maximized:
        form.WindowState = FormWindowState.Maximized

    timer = Timer()
    timer.Interval = 350
    last_saved = None

    def capture():
        nonlocal latest
        try:
            state = window_state.capture_window_state(form, fullscreen)
            if state is not None:
                latest = state
                return True
        except Exception as error:
            print(f"[native] Could not capture window placement: {error}", flush=True)
        return False

    def flush(*_args):
        nonlocal last_saved
        timer.Stop()
        try:
            if latest != last_saved:
                window_state.save_window_state(state_dir, latest)
                last_saved = latest
        except Exception as error:
            print(f"[native] Could not save window placement: {error}", flush=True)

    def save(*_args):
        capture()
        flush()

    def changed(*_args):
        # Debounce only disk writes. A minimize or fullscreen transition can
        # invalidate the form's live bounds before the timer fires.
        if capture():
            timer.Stop()
            timer.Start()

    def closed(_sender, _args):
        fullscreen.on_restored = None
        timer.Dispose()

    fullscreen.on_restored = changed
    timer.Tick += flush
    form.Move += changed
    form.Resize += changed
    form.ResizeEnd += save
    form.FormClosing += save
    form.FormClosed += closed
    return save


def _bind_webview_fullscreen(form, core, fullscreen_window=None):
    """Mirror WebView2's DOM fullscreen state without reentering its event."""
    from System import Action

    fullscreen_window = fullscreen_window or WebViewFullscreenWindow()
    owner = object()
    queued = False

    def apply():
        nonlocal queued
        queued = False
        if form.IsDisposed or form.Disposing:
            return
        try:
            # Read the latest state here. A quick Escape can overtake entry.
            fullscreen_window.set_on_ui(form, owner, core.ContainsFullScreenElement)
        except Exception as error:
            print(f"[native] Fullscreen window change failed: {error}", flush=True)
            try:
                fullscreen_window.set_on_ui(form, owner, False)
            except Exception as restore_error:
                print(f"[native] Fullscreen restore failed: {restore_error}", flush=True)

    def changed(_sender, _args):
        nonlocal queued
        if queued or form.IsDisposed or form.Disposing or not form.IsHandleCreated:
            return
        queued = True
        try:
            form.BeginInvoke(Action(apply))
        except Exception as error:
            queued = False
            if form.IsHandleCreated and not form.IsDisposed and not form.Disposing:
                print(f"[native] Could not queue fullscreen window change: {error}", flush=True)

    core.ContainsFullScreenElementChanged += changed


def _enable_edit_context_menu(window, fullscreen_window=None) -> None:
    """Attach on the UI thread, after pywebview sets its debug defaults."""
    settings = None
    reported = False

    def unavailable(error):
        nonlocal reported
        try:
            if settings is not None:
                settings.AreDefaultContextMenusEnabled = False
        except Exception:
            pass
        if not reported:
            reported = True
            print(f"[native] Edit context menu unavailable: {type(error).__name__}", flush=True)

    def requested(_sender, args):
        try:
            if not args.ContextMenuTarget.IsEditable:
                args.Handled = True
                return
            items = args.MenuItems
            menu = [(str(items[i].Name), str(items[i].Kind) == "Separator") for i in range(items.Count)]
            hidden = _hidden_context_menu_items(menu)
            if len(hidden) == len(menu):
                args.Handled = True
            for index in hidden:
                items.RemoveAt(index)
        except Exception as error:
            try:
                args.Handled = True
            except Exception:
                pass
            unavailable(error)

    def ready(sender, args=None):
        nonlocal settings
        try:
            if args is not None and not args.IsSuccess:
                raise RuntimeError("WebView2 initialization failed")
            core = sender.CoreWebView2
            try:
                _bind_webview_fullscreen(window.native, core, fullscreen_window)
            except Exception as error:
                print(f"[native] Window fullscreen unavailable: {error}", flush=True)
            settings = core.Settings
            core.ContextMenuRequested += requested
            settings.AreDefaultContextMenusEnabled = True
            try:
                settings.IsGeneralAutofillEnabled = False
            except Exception:
                pass
            try:
                settings.IsPasswordAutosaveEnabled = False
            except Exception:
                pass
        except Exception as error:
            unavailable(error)

    try:
        control = window.native.webview
        if control.CoreWebView2 is None:
            control.CoreWebView2InitializationCompleted += ready
        else:
            ready(control)
    except Exception as error:
        unavailable(error)


class NativeWindowBridge(NativeThemeBridge):
    """WebView API for the caption theme and the app-owned folder picker."""

    def pick_media_folder(self) -> dict[str, str]:
        try:
            form = getattr(self._window, "native", None)
            if form is None or form.IsDisposed or form.Disposing or not form.IsHandleCreated:
                raise RuntimeError("The native window is unavailable.")

            chosen = None

            def show() -> None:
                nonlocal chosen
                # The public pywebview wrapper logs dialog exceptions and returns None.
                from webview.platforms.winforms import OpenFolderDialog

                profile = os.environ.get("USERPROFILE", "")
                chosen = OpenFolderDialog.show(form, profile if os.path.isdir(profile) else "", False)

            if form.InvokeRequired:
                from System import Action

                form.Invoke(Action(show))
            else:
                show()
            return {"path": str(chosen[0]) if chosen else ""}
        except Exception:
            return {"path": "", "error": "The folder picker could not be opened."}


def bundled_root() -> Path:
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS"))
    return Path(__file__).resolve().parent


def _can_bind_port(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        # On Windows SO_REUSEADDR makes this bind succeed even while another
        # World Media is listening on the port, so the check is made without
        # it there (POSIX SO_REUSEADDR only skips TIME_WAIT and is kept).
        if os.name != "nt":
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("127.0.0.1", port))
        except OSError:
            return False
    return True


def _answers_as_world_media(port: int, *, timeout: float = PORT_CHECK_TIMEOUT_SECONDS) -> bool:
    """True when the program listening on ``port`` answers /api/health as
    World Media (worldmedia_server answers it until its very last moment,
    while it shuts its services down). Anything else, no answer, or no answer
    in time is False."""
    import http.client
    import json

    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        connection.request("GET", "/api/health")
        response = connection.getresponse()
        if response.status != 200:
            return False
        data = json.loads(response.read(4096) or b"null")
        return isinstance(data, dict) and data.get("app") == APP_TITLE
    except (OSError, ValueError, http.client.HTTPException):
        return False
    finally:
        connection.close()


def _forced_port() -> int | None:
    forced = os.environ.get("WORLDMEDIA_WINDOWS_PORT") or os.environ.get("WORLDMEDIA_PORT")
    if not forced:
        return None
    try:
        return normalize_server_port(int(forced))
    except (TypeError, ValueError) as exc:
        raise RuntimeError("WORLDMEDIA_WINDOWS_PORT must be a valid unprivileged TCP port.") from exc


def choose_port(preferred: int = DEFAULT_PORT, *, wait_seconds: float = 0.0, exclude=(), sleep=time.sleep,
                clock=time.monotonic, is_world_media=_answers_as_world_media) -> tuple[int, str]:
    """The port to listen on, and a note for the log saying how it was chosen.

    A busy preferred port is waited for (up to ``wait_seconds``) only when the
    program holding it answers as World Media: a copy that was just closed
    keeps its port for a few seconds while it shuts down, and moving to
    another port would also move to another browser origin (other saved
    favorites). A port held by any other program is passed over at once, so
    nobody waits on every start. ``exclude`` are ports already tried."""
    forced = _forced_port()
    if forced is not None:
        if not _can_bind_port(forced):
            raise RuntimeError(f"World Media could not bind requested localhost port {forced}.")
        return forced, "port set by WORLDMEDIA_WINDOWS_PORT"

    candidates: list[int] = []
    for port in (preferred, DEFAULT_PORT, *FALLBACK_PORTS):
        try:
            port = normalize_server_port(port)
        except ValueError:
            continue
        if port not in candidates and port not in exclude:
            candidates.append(port)
    note = ""
    if candidates and candidates[0] == preferred and not _can_bind_port(preferred):
        if wait_seconds > 0 and is_world_media(preferred):
            start = clock()
            deadline = start + wait_seconds
            while clock() < deadline:
                sleep(PORT_WAIT_STEP_SECONDS)
                if _can_bind_port(preferred):
                    return preferred, (f"waited {clock() - start:.1f}s for port {preferred}, "
                                       "held by a World Media that was closing")
            note = f"port {preferred} was still held by World Media after {wait_seconds:g}s"
        else:
            note = f"port {preferred} is used by another program"
        candidates = candidates[1:]
    for port in candidates:
        if _can_bind_port(port):
            return port, note
    raise RuntimeError("No free localhost port found for World Media")


def bind_with_retry(create, port: int, next_port, *, attempts: int = PORT_BIND_ATTEMPTS):
    """Make the listening server, choosing another port when the bind fails.

    Checking that a port is free and then binding it are two steps; two copies
    started together can both see it free, and the second bind then fails.
    ``create(port)`` makes the server; ``next_port(tried)`` picks a port not in
    ``tried`` (it raises RuntimeError when there is none). Returns
    (server, port, tried ports)."""
    tried: list[int] = []
    for _ in range(max(1, attempts)):
        try:
            return create(port), port, tried
        except OSError:
            tried.append(port)
            port = next_port(set(tried))
    raise RuntimeError("World Media could not listen on a localhost port.")


def configure_environment(port: int, paths=None) -> tuple[Path, Path]:
    root = bundled_root()
    selected = paths or get_runtime_paths()
    if paths is None:
        migrate_legacy_state(selected)
    selected = ensure_state_directories(selected)
    runtime = selected.state_root

    os.environ["WORLDMEDIA_PORTABLE_ROOT"] = str(selected.portable_root)
    os.environ["WORLDMEDIA_STATE_ROOT"] = str(selected.state_root)
    os.environ["WORLDMEDIA_FRONTEND"] = str(root / "frontend")
    os.environ["WORLDMEDIA_CACHE_DIR"] = str(runtime / "cache")
    os.environ["WORLDMEDIA_STATE_DIR"] = str(runtime / "state")
    os.environ["WORLDMEDIA_LOG_DIR"] = str(runtime / "logs")
    os.environ["WORLDMEDIA_BIND"] = "127.0.0.1"
    os.environ["WORLDMEDIA_PORT"] = str(port)
    return root, runtime


_BUNDLED_ASSEMBLY_PACKAGES = ("pythonnet", "clr_loader", "webview")


def unblock_bundled_assemblies(root: Path | None = None) -> int:
    """Clear the downloaded-file mark from the app's own .NET assemblies.

    Explorer copies a zip's "downloaded from the internet" mark
    (the ``Zone.Identifier`` stream) onto every extracted file. .NET Framework
    then refuses to load Python.Runtime.dll, and the window never opens
    ("Failed to resolve Python.Runtime.Loader.Initialize"). This is the same
    as ticking Unblock in the file's Properties, limited to the DLLs shipped
    inside this app's own pythonnet/clr_loader/pywebview folders. The single
    EXE unpacks to a fresh temporary folder and never has the mark.
    """

    if os.name != "nt":
        return 0
    base = os.fspath(root if root is not None else Path(__file__).resolve().parent / "Lib" / "site-packages")
    cleared = 0
    # A later extraction can mark just one nested DLL. Walk each directory
    # once using its cached entry types, without following links out of the bundle.
    pending = [base]
    while pending:
        folder = pending.pop()
        try:
            with os.scandir(folder) as entries:
                for entry in entries:
                    if folder == base and entry.name.lower() not in _BUNDLED_ASSEMBLY_PACKAGES:
                        continue
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            if getattr(entry, "is_junction", lambda: False)():
                                continue
                            # Python 3.11 lacks is_junction. Never descend into a
                            # directory reparse point on that runtime either.
                            if not hasattr(entry, "is_junction") and (
                                entry.stat(follow_symlinks=False).st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT
                            ):
                                continue
                            pending.append(entry.path)
                        elif entry.name.lower().endswith(".dll") and entry.is_file(follow_symlinks=False):
                            # One operation per DLL, including when the stream is absent.
                            os.remove(f"{entry.path}:Zone.Identifier")
                            cleared += 1
                    except OSError:
                        continue
        except OSError:
            continue
    return cleared


def main() -> int:
    # Only the data folder is worked out before the single-copy check; nothing
    # is written, migrated, or listened on until this copy holds the folder.
    paths = get_runtime_paths()
    headless = os.environ.get("WORLDMEDIA_NO_BROWSER") == "1"
    instance = claim_data_folder(paths.state_root, listen=not headless)
    if not instance.owned:
        if headless:
            # Callers of a windowless start wait for its server, so they are
            # told plainly (exit code) that none was started.
            try:
                print(f"World Media is already running with the data folder {paths.state_root}; "
                      "a second server was not started.", file=sys.stderr, flush=True)
            except (AttributeError, OSError, ValueError):
                pass  # no console (pythonw, the windowed EXE)
            return ALREADY_RUNNING_EXIT_CODE
        # The running copy is asked to come forward. If it has no window to
        # show (it is closing, or it is windowless), this start waits for the
        # folder to come free and then starts as usual; if it stays held, this
        # start ends quietly.
        instance, _outcome = wait_for_folder(paths.state_root)
        if not instance.owned:
            return 0
    # The folder is held until this copy's work is fully done (after the
    # server and services have shut down).
    try:
        return _run(paths, instance, headless=headless)
    finally:
        instance.release()


def _run(paths, instance, *, headless: bool) -> int:
    global _LOG_HANDLE

    migrate_legacy_state(paths)
    paths = ensure_state_directories(paths)
    try:
        from worldmedia_updates import cleanup_old_update_artifacts

        cleanup_old_update_artifacts()
    except Exception:
        pass
    preferred = configured_server_port(paths)
    forced = _forced_port()
    port, port_note = choose_port(preferred, wait_seconds=PREFERRED_PORT_WAIT_SECONDS)
    _root, runtime = configure_environment(port, paths)
    log_path = runtime / "logs" / "native.log"
    try:
        if log_path.is_file() and log_path.stat().st_size > MAX_NATIVE_LOG_BYTES:
            rotated = log_path.with_suffix(".log.1")
            rotated.unlink(missing_ok=True)
            log_path.replace(rotated)
        _LOG_HANDLE = log_path.open("a", encoding="utf-8", buffering=1)
        sys.stdout = _LOG_HANDLE
        sys.stderr = _LOG_HANDLE
    except OSError:
        pass

    # worldmedia_server reads environment at import time, so import after
    # configure_environment().
    import worldmedia_server
    from worldmedia_cache_policy import prune_caches

    def next_port(tried):
        if forced is not None:
            raise RuntimeError(f"World Media could not bind requested localhost port {forced}.")
        chosen, _note = choose_port(preferred, exclude=tried)
        configure_environment(chosen, paths)
        worldmedia_server.PORT = chosen
        return chosen

    httpd, port, lost = bind_with_retry(
        lambda candidate: worldmedia_server.ThreadingServer(("127.0.0.1", candidate), worldmedia_server.WorldMediaHandler),
        port, next_port,
    )
    url = f"http://127.0.0.1:{port}/"

    # The process id tells two copies apart in this log; a different port
    # means the saved favorites of another browser origin are in use.
    notes = [port_note] if port_note else []
    if lost:
        notes.append("another program took port " + ", ".join(str(value) for value in lost) + " first")
    note = f" ({'; '.join(notes)})" if notes else ""
    print(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] listening {url} pid={os.getpid()}{note}", flush=True)

    prune_stop_event = threading.Event()

    def prune_startup_cache(*, browser=False, stop_event):
        try:
            options = {
                "include_app_cache": not browser,
                "include_browser_cache": browser,
                "compute_stats": False,
                "stop_event": stop_event,
            }
            if browser:
                options["max_seconds"] = 1.5
            else:
                options["protect_active_computer"] = True
                options["on_computer_eviction"] = worldmedia_server.COMPUTER_PRECACHE.invalidate_caches
            prune_caches(paths.state_root, **options)
        except Exception as exc:
            name = "Browser" if browser else "App"
            print(f"[native] {name} cache pruning failed: {exc}", flush=True)

    server_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    serving = False
    try:
        server_thread.start()
        serving = True
        if not headless:
            # Limit the main thread's wait even if Windows stalls a filesystem call.
            browser_stop = threading.Event()
            browser_thread = threading.Thread(
                target=prune_startup_cache, kwargs={"browser": True, "stop_event": browser_stop},
                name="browser-cache-prune", daemon=True,
            )
            try:
                browser_thread.start()
                browser_thread.join(timeout=1.5)
            finally:
                browser_stop.set()

        threading.Thread(
            target=prune_startup_cache, kwargs={"stop_event": prune_stop_event},
            name="app-cache-prune", daemon=True,
        ).start()
        if headless:
            server_thread.join()
            return 0

        try:
            unblock_bundled_assemblies()
            import webview

            bridge = NativeWindowBridge(saved_theme(os.environ.get("WORLDMEDIA_STATE_DIR")))
            state_dir = runtime / "state"
            saved = window_state.load_window_state(state_dir)
            initial = _initial_window_bounds(saved)
            window = webview.create_window(
                APP_TITLE,
                url,
                js_api=bridge,
                **_webview_geometry(initial),
                background_color="#11151b",
                text_select=False,
            )
            if window is None:
                raise RuntimeError("pywebview did not create the native window")
            worldmedia_server.register_main_window_closer(window.destroy)
            bridge._bind_window(window)
            worldmedia_server.BROWSER_HOST.bind_window(window)
            worldmedia_server.MPV_HOST.attach(window)

            save_placement = None

            def _on_window_created():
                nonlocal save_placement
                host = worldmedia_server.BROWSER_HOST
                try:
                    placement = _initial_window_bounds(saved, window.native) or initial
                    if placement:
                        save_placement = _bind_window_state(
                            window.native, host.fullscreen_window, state_dir, placement,
                        )
                except Exception as error:
                    print(f"[native] Window placement unavailable: {error}", flush=True)
                host.attach_on_ui()
                _enable_edit_context_menu(window, host.fullscreen_window)

            window.events.before_show += _on_window_created

            def _on_window_closing():
                if save_placement:
                    save_placement()
                # Dispose child WebView2 and loopback without blocking the UI thread.
                # The mpv host handles WinForms FormClosing directly.
                try:
                    worldmedia_server.BROWSER_HOST.begin_close_on_ui()
                except Exception:
                    pass
                return None

            window.events.closing += _on_window_closing
            # Another start with this data folder asks this window to come
            # forward; the wait begins once the window exists (a request made
            # earlier is kept until then).
            window.events.shown += lambda: instance.listen(bring_own_window_to_front)
            webview.start(
                gui="edgechromium",
                debug=False,
                private_mode=False,
                storage_path=str(runtime / "webview2_data"),
                icon=str(_root / "assets" / "worldmedia.ico"),
            )
            return 0
        except Exception as exc:
            print(f"[native] WebView startup failed: {exc}", flush=True)
            if os.environ.get("WORLDMEDIA_ALLOW_SYSTEM_BROWSER") == "1":
                import webbrowser

                webbrowser.open(url)
                while True:
                    time.sleep(3600)
            return 1
    except KeyboardInterrupt:
        return 0
    finally:
        prune_stop_event.set()
        # The window is closed: stop services while /api/health still answers for
        # port-handoff, then close the HTTP server before releasing the folder lock.
        if not headless:
            worldmedia_server.register_main_window_closer(None)
            instance.stop_listening()
        try:
            worldmedia_server.shutdown_services(timeout=5.0)
        finally:
            if serving:
                httpd.shutdown()
            httpd.server_close()



if __name__ == "__main__":
    exit_code = main()
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    except Exception:
        pass
    os._exit(exit_code)
