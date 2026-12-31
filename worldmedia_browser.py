"""Isolated native Edge WebView2 host for the Browser tab.

Hosts a second Microsoft.Web.WebView2.WinForms.WebView2 control inside the
existing pywebview WinForms window using its own UserDataFolder so cookies and
logins persist in the portable data folder while external sites remain strictly
isolated from the app's js_api bridge and localStorage origin.
"""
from __future__ import annotations

import base64
import json
import os
import re
import stat
import sys
import threading
import time
import urllib.parse
from pathlib import Path

import worldmedia_window_state as window_state
from worldmedia_browser_filters import BrowserFilterStore
from worldmedia_browser_store import (
    clean_text,
    is_loopback_or_unspecified_host,
    normalize_web_url,
    optional_artwork_url,
)
from worldmedia_loopback import ProcessAudioLoopback


_YT_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


class WebViewFullscreenWindow:
    """Own the Form's restore state for both WebView2 controls on the UI thread."""

    def __init__(self):
        self._owners = set()
        self._restore = None
        self.on_restored = None

    def is_fullscreen(self) -> bool:
        # Keep the guard set during synchronous Move/Resize events on exit.
        return self._restore is not None

    def set_on_ui(self, form, owner, active):
        if active:
            if owner in self._owners:
                return
            self._owners.add(owner)
            if self._restore is None:
                self._enter_on_ui(form)
        else:
            self._owners.discard(owner)
            if not self._owners and self._restore is not None:
                # Keep the guard through synchronous resize events and, if
                # restoration fails, through any subsequent close or retry.
                self._exit_on_ui(form)
                self._restore = None
                if form is not None and self.on_restored is not None:
                    self.on_restored()

    def _enter_on_ui(self, form):
        from System.Drawing import Size
        from System.Windows.Forms import FormBorderStyle, FormWindowState, Screen

        screen = Screen.FromControl(form)
        state = form.WindowState
        bounds = form.Bounds if state == FormWindowState.Normal else form.RestoreBounds
        self._restore = state, form.FormBorderStyle, bounds
        form.SuspendLayout()
        try:
            form.MinimumSize = Size(0, 0)
            form.WindowState = FormWindowState.Normal
            form.FormBorderStyle = getattr(FormBorderStyle, "None")
            form.Bounds = screen.Bounds
        finally:
            form.ResumeLayout()

    def _exit_on_ui(self, form):
        state, style, bounds = self._restore
        if form is None:
            return
        from System.Drawing import Rectangle, Size
        from System.Windows.Forms import FormWindowState, Screen

        # A taskbar, resolution or DPI change can shrink the same monitor.
        area = window_state.rectangle_tuple(Screen.FromRectangle(bounds).WorkingArea)
        placement = window_state.resolve_window_bounds(
            window_state.state_from_bounds(bounds, maximized=False), [], area,
            scale=window_state.dpi_scale(form),
        )
        form.SuspendLayout()
        try:
            form.WindowState = FormWindowState.Normal
            form.FormBorderStyle = style
            form.MinimumSize = Size(*placement.min_size)
            form.Bounds = Rectangle(placement.x, placement.y, placement.width, placement.height)
            form.WindowState = state
        finally:
            form.ResumeLayout()


def youtube_thumbnail_for_url(raw_url: str) -> str:
    """Return the canonical YouTube video thumbnail URL for watch/shorts/live/youtu.be links."""
    if not raw_url:
        return ""
    try:
        parsed = urllib.parse.urlsplit(raw_url)
    except ValueError:
        return ""
    host = (parsed.hostname or "").lower().strip(".")
    vid = ""
    if host in {"youtu.be", "www.youtu.be"}:
        vid = parsed.path.strip("/").split("/")[0]
    elif host == "youtube.com" or host.endswith(".youtube.com"):
        if parsed.path.startswith("/watch"):
            qs = urllib.parse.parse_qs(parsed.query)
            vid = (qs.get("v") or [""])[0]
        elif parsed.path.startswith(("/shorts/", "/live/", "/embed/")):
            parts = [p for p in parsed.path.split("/") if p]
            if len(parts) >= 2:
                vid = parts[1]
    if _YT_VIDEO_ID.fullmatch(vid):
        return f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    return ""


_SCRIPTS_DIRNAME = "worldmedia_browser_scripts"


def _scripts_dir() -> Path:
    """Locate the bundled Browser JavaScript folder in frozen, portable and source layouts."""
    meipass = getattr(sys, "_MEIPASS", None)
    if getattr(sys, "frozen", False) and meipass:
        return Path(meipass) / _SCRIPTS_DIRNAME
    return Path(__file__).resolve().parent / _SCRIPTS_DIRNAME


def _load_script(filename: str) -> str:
    """Read one injected page script verbatim (line endings normalised to LF)."""
    text = (_scripts_dir() / filename).read_text(encoding="ascii")
    text = text.replace("\r\n", "\n")
    if not text.strip():
        raise RuntimeError(f"Browser script {filename} is empty.")
    return text


_MEDIA_META_SCRIPT = _load_script("media_meta.js")
_COLLECT_LINKS_SCRIPT = _load_script("collect_links.js")
_INSPECT_PAGE_SCRIPT = _load_script("inspect_page.js")
_PAUSE_MEDIA_SCRIPT = _load_script("pause_media.js")
_RESUME_MEDIA_SCRIPT = _load_script("resume_media.js")
_BROWSER_EQ_SCRIPT = _load_script("browser_eq_media.js")
_VOLUME_POLL_SCRIPT = _load_script("volume_poll.js")
_SHIELD_SCRIPT = _load_script("shield_cosmetic.js")
# Page volume polls are UI-thread work; keep them sparse so WebView2 input is not starved.
_VOL_POLL_MIN_INTERVAL = 0.9


def normalize_volume_pct(raw: object) -> int:
    """Validate and clamp a Browser volume percentage (0..100 integer)."""
    if type(raw) is bool:
        raise ValueError("Volume must be a number between 0 and 100.")
    try:
        num = float(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError("Volume must be a number between 0 and 100.") from exc
    if num != num or num in (float("inf"), float("-inf")):
        raise ValueError("Volume must be a finite number between 0 and 100.")
    return max(0, min(100, int(round(num))))


def normalize_seek_seconds(raw: object) -> float:
    """Validate a Browser seek position in seconds (non-negative finite float)."""
    if type(raw) is bool:
        raise ValueError("Seek position must be a non-negative number.")
    try:
        num = float(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError("Seek position must be a non-negative number.") from exc
    if num != num or num in (float("inf"), float("-inf")) or num < 0.0:
        raise ValueError("Seek position must be a non-negative number.")
    return num

_DEFAULT_EQ_Q = (1.0, 1.4142135623730951, 1.4142135623730951, 1.4142135623730951, 1.4142135623730951,
                 1.4142135623730951, 1.4142135623730951, 1.4142135623730951, 1.4142135623730951, 1.0)


def normalize_eq_curve_payload(curve: object) -> dict:
    """Validate and clamp a 10-band EQ curve payload for Browser Web Audio injection."""
    src = curve if isinstance(curve, dict) else {}

    def clamp(val: object, lo: float, hi: float, fallback: float = 0.0) -> float:
        try:
            num = float(val)
        except (TypeError, ValueError):
            return fallback
        if num != num:  # NaN
            return fallback
        return max(lo, min(hi, num))

    def clamp_cutoff(val: object, lo: float, hi: float) -> int:
        if isinstance(val, bool):
            return 0
        try:
            num = float(val)
        except (TypeError, ValueError):
            return 0
        if num != num or abs(num) == float("inf") or num <= 0.0:
            return 0
        return int(round(max(lo, min(hi, num))))

    def normalize_pass_slope(val: object) -> int:
        if isinstance(val, bool):
            return 12
        try:
            num = float(val)
        except (TypeError, ValueError):
            return 12
        if num in (12.0, 24.0, 48.0):
            return int(num)
        return 12

    raw_bands = src.get("bands") if isinstance(src.get("bands"), list) else []
    raw_q = src.get("q") if isinstance(src.get("q"), list) else []
    bands = [clamp(raw_bands[i] if i < len(raw_bands) else 0.0, -12.0, 12.0, 0.0) for i in range(10)]
    q = [clamp(raw_q[i] if i < len(raw_q) else _DEFAULT_EQ_Q[i], 0.25, 8.0, _DEFAULT_EQ_Q[i]) for i in range(10)]
    return {
        "preamp": clamp(src.get("preamp", 0.0), -12.0, 6.0, 0.0),
        "bands": bands,
        "q": q,
        "highPassHz": clamp_cutoff(src.get("highPassHz", 0), 20.0, 600.0),
        "lowPassHz": clamp_cutoff(src.get("lowPassHz", 0), 1000.0, 20000.0),
        "passSlope": normalize_pass_slope(src.get("passSlope", 12)),
        "bypassed": bool(src.get("bypassed", True)),
    }


class NativeBrowserHost:
    """Manages an isolated child WebView2 control inside the main WinForms window."""

    def __init__(self, user_data_folder: Path, loopback: ProcessAudioLoopback | None = None,
                 *, on_visibility=None, filters: BrowserFilterStore | None = None) -> None:
        self._user_data_folder = Path(user_data_folder)
        self._filters = filters or BrowserFilterStore(self._user_data_folder.parent / "state")
        self._on_visibility = on_visibility
        self._loopback = loopback if loopback is not None else ProcessAudioLoopback()
        self._window = None
        self._ui_thread = None
        self._webview = None
        self._core = None
        self._sync_scheduler = None
        self._creating = False
        self._closing = False
        self._disposed = False
        self._pending_url = ""
        self.fullscreen_window = WebViewFullscreenWindow()
        self._fullscreen_child_index = None
        self._fullscreen_queued = False
        self._docked_bounds = None
        self._pending_bounds: tuple[float, float, float, float, float, float, bool] | None = None
        self._eq_curve = normalize_eq_curve_payload({"bypassed": True})
        self._app_volume: int | None = None
        self._vol_cmd_gen = 0
        self._last_vol_cmd_seq = 0
        self._last_eq_cmd_seq = 0
        self._last_page_vol_seq = 0
        self._last_vol_poll_at = 0.0
        self._vol_poll_inflight = False
        self._seek_cmd_gen = 0
        self._last_seek_cmd_seq = 0
        self._seek_settle_until = 0.0
        self._media_sample_mono = 0.0
        self._auto_muted = False
        self._user_muted = False
        self._video_flip = False
        self._confirmed_video_flip = False
        self._confirmed_video_flip_gen = 0
        self._video_flip_gen = 0
        self._mute_fallback_timer: threading.Timer | None = None
        self._mute_gen = 0
        self._meta_refresh_timer: threading.Timer | None = None
        self._meta_gen = 0
        self._lock = threading.Lock()
        self._rev = 0
        self._state = {
            "rev": 0,
            "available": False,
            "ready": False,
            "visible": False,
            "fullscreen_mode": "in-app",
            "fullscreen_active": False,
            "video_flipped": False,
            "url": "",
            "title": "",
            "media_title": "",
            "artist": "",
            "artwork": "",
            "favicon": "",
            "can_go_back": False,
            "can_go_forward": False,
            "loading": False,
            "playing_audio": False,
            "muted": False,
            "volume": None,
            "page_volume_seq": 0,
            "media_position": None,
            "media_duration": None,
            "media_paused": False,
            "media_live": False,
            "media_seekable": False,
            "media_has_video": False,
            "media_rate": 1.0,
            "media_sample_seq": 0,
            "eq_status": "idle",
            "eq_reason": "",
            "adblock": True,
            "blocked_count": 0,
            "browser_pid": 0,
            "loopback_available": self._loopback.available,
            "error": "",
        }

    @property
    def loopback(self) -> ProcessAudioLoopback:
        return self._loopback

    def bind_window(self, window) -> None:
        self._window = window
        with self._lock:
            self._state["available"] = os.name == "nt"

    def attach_on_ui(self) -> None:
        self._ui_thread = threading.get_ident()

    def _bump_rev_locked(self) -> int:
        self._rev += 1
        self._state["rev"] = self._rev
        return self._rev

    def _reset_media_timeline_locked(self) -> None:
        had_values = (
            self._state["media_position"] is not None
            or self._state["media_duration"] is not None
            or self._state["media_paused"] is not False
            or self._state["media_live"] is not False
            or self._state["media_seekable"] is not False
            or self._state["media_has_video"]
            or self._state["media_rate"] != 1.0
        )
        self._state["media_position"] = None
        self._state["media_duration"] = None
        self._state["media_paused"] = False
        self._state["media_live"] = False
        self._state["media_seekable"] = False
        self._state["media_has_video"] = False
        self._state["media_rate"] = 1.0
        self._media_sample_mono = 0.0
        self._seek_settle_until = 0.0
        self._seek_cmd_gen += 1
        if had_values:
            self._state["media_sample_seq"] = int(self._state.get("media_sample_seq") or 0) + 1

    def state(self) -> dict:
        should_poll_vol = False
        now = time.monotonic()
        with self._lock:
            snap = dict(self._state)
            if (
                snap.get("media_seekable")
                and not snap.get("media_paused")
                and snap.get("playing_audio")
                and snap.get("media_position") is not None
                and self._media_sample_mono > 0.0
            ):
                dt = min(3.0, max(0.0, now - self._media_sample_mono))
                rate = float(snap.get("media_rate") or 1.0)
                projected = float(snap["media_position"]) + dt * rate
                dur = snap.get("media_duration")
                if dur is not None and float(dur) > 0.0:
                    projected = min(projected, float(dur))
                snap["media_position"] = projected
            if (
                self._core is not None
                and (snap.get("visible") or snap.get("playing_audio"))
                and snap.get("ready")
                and not self._disposed
                and not self._closing
                and not self._vol_poll_inflight
                and (now - self._last_vol_poll_at) >= _VOL_POLL_MIN_INTERVAL
            ):
                self._vol_poll_inflight = True
                self._last_vol_poll_at = now
                should_poll_vol = True
        if should_poll_vol:
            if not self._run_on_ui(self._poll_media_volume_on_ui, wait=False):
                with self._lock:
                    self._vol_poll_inflight = False
        snap["loopback_available"] = self._loopback.available
        snap["loopback_active"] = self._loopback.active
        snap.update(self._filters.summary())
        return snap

    def is_running(self) -> bool:
        return (self._webview is not None or self._creating) and not self._disposed

    def read_audio_pcm(self, *, since_seq: int = -1) -> bytes | None:
        if self._closing or self._disposed:
            return None
        with self._lock:
            pid = int(self._state.get("browser_pid") or 0)
            playing = bool(self._state.get("playing_audio"))
            muted = bool(self._state.get("muted"))
        if pid <= 0 or not playing or muted:
            return None
        return self._loopback.encode_binary_packet(pid=pid, since_seq=since_seq)

    def _get_form(self):
        if self._disposed or self._window is None:
            return None
        form = getattr(self._window, "native", None)
        if form is None:
            return None
        try:
            if form.IsDisposed or form.Disposing or not form.IsHandleCreated:
                return None
        except Exception:
            return None
        return form

    def _run_on_ui(self, fn, *, wait: bool = False, timeout: float = 5.0):
        form = getattr(self._window, "native", None)
        if form is None or self._disposed:
            return False if not wait else None

        done = threading.Event() if wait else None
        box: list = [None, None]

        def wrapped():
            try:
                if self._get_form() is not None:
                    box[0] = fn()
            except Exception as exc:
                box[1] = exc
                if not wait and not self._closing:
                    print(f"[browser] UI action failed: {exc}", flush=True)
            finally:
                if done is not None:
                    done.set()

        try:
            if threading.get_ident() == self._ui_thread:
                if self._get_form() is None:
                    return False if not wait else None
                wrapped()
            else:
                from System import Action

                form.BeginInvoke(Action(wrapped))
        except Exception:
            return False if not wait else None

        if done is None:
            return box[1] is None
        if not done.wait(timeout):
            raise TimeoutError("Timed out waiting for browser window.")
        if box[1] is not None:
            raise box[1]
        return box[0]

    def _ensure_control_on_ui(self) -> None:
        if self._disposed or self._closing or self._webview is not None or self._creating:
            return
        form = self._get_form()
        if form is None:
            return
        self._creating = True
        try:
            import clr
            from webview.util import interop_dll_path

            clr.AddReference("System.Windows.Forms")
            clr.AddReference("System.Drawing")
            clr.AddReference(interop_dll_path("Microsoft.Web.WebView2.Core.dll"))
            clr.AddReference(interop_dll_path("Microsoft.Web.WebView2.WinForms.dll"))

            from Microsoft.Web.WebView2.WinForms import CoreWebView2CreationProperties, WebView2
            from System.Drawing import Color, Point, Size
            from System.Threading.Tasks import TaskScheduler

            self._user_data_folder.mkdir(parents=True, exist_ok=True)
            control = WebView2()
            props = CoreWebView2CreationProperties()
            props.UserDataFolder = str(self._user_data_folder)
            props.set_IsInPrivateModeEnabled(False)
            props.AdditionalBrowserArguments = "--disable-features=ElasticOverscroll --autoplay-policy=no-user-gesture-required"
            control.CreationProperties = props
            control.DefaultBackgroundColor = Color.FromArgb(255, 17, 21, 27)
            control.Visible = False
            control.Location = Point(0, 0)
            control.Size = Size(1, 1)
            self._sync_scheduler = TaskScheduler.FromCurrentSynchronizationContext()
            control.CoreWebView2InitializationCompleted += self._on_ready
            form.Controls.Add(control)
            control.BringToFront()
            self._webview = control
            control.EnsureCoreWebView2Async(None)
        except Exception as exc:
            self._creating = False
            with self._lock:
                self._state["error"] = f"Browser could not start: {type(exc).__name__}"
            print(f"[browser] WebView2 init failed: {exc}", flush=True)

    def _on_ready(self, sender, args) -> None:
        self._creating = False
        if self._disposed or self._closing:
            try:
                sender.Dispose()
            except Exception:
                pass
            return
        try:
            if args is not None and not args.IsSuccess:
                raise RuntimeError("WebView2 initialization failed")
            from Microsoft.Web.WebView2.Core import CoreWebView2WebResourceContext

            core = sender.CoreWebView2
            self._core = core
            settings = core.Settings
            settings.AreDefaultContextMenusEnabled = True
            settings.AreDevToolsEnabled = False
            settings.IsStatusBarEnabled = False
            settings.AreHostObjectsAllowed = False
            settings.IsWebMessageEnabled = False
            settings.AreDefaultScriptDialogsEnabled = False
            for attr in ("IsPasswordAutosaveEnabled", "IsGeneralAutofillEnabled"):
                try:
                    setattr(settings, attr, False)
                except Exception:
                    pass

            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All)
            core.AddScriptToExecuteOnDocumentCreatedAsync(_BROWSER_EQ_SCRIPT)
            core.WebResourceRequested += self._on_web_resource_requested
            core.NavigationStarting += self._on_navigation_starting
            core.FrameNavigationStarting += self._on_frame_navigation_starting
            core.NavigationCompleted += self._on_navigation_completed
            core.SourceChanged += self._on_source_changed
            core.DocumentTitleChanged += self._on_title_changed
            core.HistoryChanged += self._on_history_changed
            core.IsDocumentPlayingAudioChanged += self._on_audio_changed
            core.IsMutedChanged += self._on_muted_changed
            core.FaviconChanged += self._on_favicon_changed
            core.NewWindowRequested += self._on_new_window_requested
            core.ProcessFailed += self._on_process_failed
            try:
                core.ContainsFullScreenElementChanged += self._on_fullscreen_changed
            except AttributeError:
                pass
            try:
                core.DownloadStarting += self._on_download_starting
            except Exception:
                pass
            try:
                core.PermissionRequested += self._on_permission_requested
            except Exception:
                pass
            try:
                core.LaunchingExternalUriScheme += self._on_launching_external_uri
            except Exception:
                pass

            pid = int(core.BrowserProcessId)
            self._loopback.set_target_pid(pid)
            with self._lock:
                self._state["ready"] = True
                self._state["browser_pid"] = pid
                self._state["error"] = ""
                muted = bool(self._state["muted"])
                self._bump_rev_locked()
            if muted:
                core.IsMuted = True
            if self._pending_bounds is not None:
                self._apply_bounds_on_ui(*self._pending_bounds)
            if self._pending_url:
                target = self._pending_url
                self._pending_url = ""
                core.Navigate(target)
        except Exception as exc:
            with self._lock:
                self._state["error"] = f"Browser setup failed: {type(exc).__name__}"
            print(f"[browser] CoreWebView2 ready error: {exc}", flush=True)

    @staticmethod
    def _is_blocked_local_uri(uri: str) -> bool:
        if not uri:
            return False
        text = str(uri).strip()
        if "\\" in text:
            return True
        if text.lower().startswith("blob:"):
            text = text[5:]
        try:
            parsed = urllib.parse.urlsplit(text)
        except ValueError:
            return True
        if parsed.scheme.lower() not in {"http", "https", "ws", "wss"}:
            return False
        return is_loopback_or_unspecified_host(parsed.hostname or "")

    @staticmethod
    def _on_download_starting(_sender, args) -> None:
        try:
            args.Cancel = True
            args.Handled = True
        except Exception:
            pass

    @staticmethod
    def _on_permission_requested(_sender, args) -> None:
        try:
            from Microsoft.Web.WebView2.Core import CoreWebView2PermissionState

            args.State = CoreWebView2PermissionState.Deny
        except Exception:
            pass

    @staticmethod
    def _on_launching_external_uri(_sender, args) -> None:
        try:
            args.Cancel = True
        except Exception:
            pass

    @staticmethod
    def _resource_type(args) -> str:
        value = getattr(args, "ResourceContext", "")
        if isinstance(value, int):
            # Older CLR bindings can expose the raw WebResourceContext value.
            context = {1: "document", 2: "stylesheet", 3: "image", 4: "media", 5: "font", 6: "script",
                       7: "xmlhttprequest", 8: "fetch", 11: "websocket", 14: "ping"}.get(value, "other")
        else:
            context = str(value).rsplit(".", 1)[-1].lower()
        if context == "document":
            # WebView2 reports both main and frame navigations as Document.
            # Only treat a positively identified frame as blockable.
            try:
                dest = str(args.Request.Headers.GetHeader("Sec-Fetch-Dest")).lower()
                if dest in ("frame", "iframe"):
                    return "subdocument"
            except Exception:
                pass
            return "document"
        if context in ("script", "image", "stylesheet", "xmlhttprequest", "media", "font", "ping", "websocket"):
            return context
        return "xmlhttprequest" if context == "fetch" else "other"

    def _on_web_resource_requested(self, sender, args) -> None:
        try:
            req_uri = str(args.Request.Uri or "")
            if self._is_blocked_local_uri(req_uri):
                args.Response = sender.Environment.CreateWebResourceResponse(None, 403, "Forbidden", "")
                return
            with self._lock:
                adblock = bool(self._state["adblock"])
                page_url = str(self._state["url"])
            if not adblock:
                return
            kind = self._resource_type(args)
            if kind != "document" and self._filters.should_block(req_uri, page_url, resource_type=kind):
                args.Response = sender.Environment.CreateWebResourceResponse(None, 204, "Blocked", "")
                with self._lock:
                    self._state["blocked_count"] = int(self._state["blocked_count"]) + 1
        except Exception:
            pass

    def _on_navigation_starting(self, _sender, args) -> None:
        try:
            uri = str(args.Uri or "")
            lower = uri.lower()
            if uri and not (lower.startswith("http://") or lower.startswith("https://") or lower == "about:blank"):
                args.Cancel = True
                return
            if self._is_blocked_local_uri(uri):
                args.Cancel = True
                return
            with self._lock:
                self._state["loading"] = True
                self._state["blocked_count"] = 0
                if uri and uri != "about:blank":
                    self._state["url"] = uri
        except Exception:
            pass

    def _on_frame_navigation_starting(self, _sender, args) -> None:
        try:
            uri = str(args.Uri or "")
            lower = uri.lower()
            allowed_subframe = (
                not uri
                or lower.startswith("http://")
                or lower.startswith("https://")
                or lower.startswith("blob:")
                or lower in {"about:blank", "about:srcdoc"}
            )
            if not allowed_subframe or self._is_blocked_local_uri(uri):
                args.Cancel = True
        except Exception:
            pass

    def _cancel_meta_refresh(self) -> None:
        with self._lock:
            self._meta_gen += 1
            timer = self._meta_refresh_timer
            self._meta_refresh_timer = None
        if timer is not None:
            try:
                timer.cancel()
            except Exception:
                pass

    def _schedule_meta_refresh(self) -> None:
        with self._lock:
            self._meta_gen += 1
            gen = self._meta_gen
            prev = self._meta_refresh_timer
            self._meta_refresh_timer = None
            if self._disposed or self._closing or not self._state.get("playing_audio"):
                timer = None
            else:
                def tick() -> None:
                    with self._lock:
                        if self._meta_gen != gen or self._disposed or self._closing or not self._state.get("playing_audio"):
                            return
                        self._meta_refresh_timer = None
                    self._run_on_ui(self._refresh_media_meta_on_ui, wait=False)
                    self._schedule_meta_refresh()

                timer = threading.Timer(2.5, tick)
                timer.daemon = True
                self._meta_refresh_timer = timer
        if prev is not None:
            try:
                prev.cancel()
            except Exception:
                pass
        if timer is not None:
            timer.start()

    def _plan_spa_flip_sync_locked(self) -> tuple[bool, bool, int]:
        # A same-document route change keeps the previous style element.
        video_flip = self._video_flip
        prev_needs_unflip = not video_flip and (
            self._confirmed_video_flip or self._video_flip_gen > self._confirmed_video_flip_gen
        )
        self._video_flip_gen += 1
        if not video_flip and not prev_needs_unflip:
            self._confirmed_video_flip_gen = self._video_flip_gen
        return video_flip or prev_needs_unflip, video_flip, self._video_flip_gen

    def _sync_core_source_on_ui(self, core) -> bool:
        """Sync URL, title, and YouTube thumbnail from CoreWebView2 when SPA routes change."""
        if core is None:
            return False
        try:
            src = str(core.Source or "")
        except Exception:
            src = ""
        try:
            doc_title = clean_text(core.DocumentTitle)
        except Exception:
            doc_title = ""
        changed = False
        yt_art = youtube_thumbnail_for_url(src) if src else ""
        with self._lock:
            prev_url = str(self._state.get("url") or "")
            if src and src != prev_url and src.lower().startswith(("http://", "https://")):
                self._state["url"] = src
                self._state["artwork"] = yt_art
                self._state["artist"] = ""
                self._state["media_title"] = ""
                self._reset_media_timeline_locked()
                push_flip, video_flip, flip_gen = self._plan_spa_flip_sync_locked()
                changed = True
            elif yt_art and self._state.get("artwork") != yt_art:
                self._state["artwork"] = yt_art
            if doc_title:
                self._state["title"] = doc_title
            try:
                self._state["can_go_back"] = bool(core.CanGoBack)
                self._state["can_go_forward"] = bool(core.CanGoForward)
            except Exception:
                pass
            if changed or doc_title:
                self._bump_rev_locked()
        if changed:
            self._push_shield_on_ui()
        if changed and push_flip:
            self._push_video_flip_on_ui(video_flip, gen=flip_gen)
        return changed

    def _apply_page_volume_report(self, vol_info: object, cmd_gen: int) -> None:
        if not isinstance(vol_info, dict):
            return
        try:
            seq = int(vol_info.get("seq") or 0)
        except (TypeError, ValueError):
            return
        if seq <= 0:
            return
        raw_vol = vol_info.get("volume")
        vol_pct: int | None = None
        if raw_vol is not None and type(raw_vol) is not bool:
            try:
                vol_pct = normalize_volume_pct(raw_vol)
            except ValueError:
                vol_pct = None
        raw_muted = vol_info.get("muted")
        muted_val = raw_muted if isinstance(raw_muted, bool) else None
        sync_core_mute: bool | None = None
        with self._lock:
            if cmd_gen != self._vol_cmd_gen or seq <= self._last_page_vol_seq:
                return
            self._last_page_vol_seq = seq
            changed = False
            if vol_pct is not None:
                self._app_volume = vol_pct
                self._state["volume"] = vol_pct
                changed = True
            if muted_val is not None and muted_val != bool(self._state.get("muted")):
                # Never let a page report unmute a tab that the app auto-muted or user muted from the app bar.
                if muted_val is False and (self._auto_muted or self._user_muted):
                    pass
                else:
                    self._auto_muted = False
                    self._state["muted"] = muted_val
                    sync_core_mute = muted_val
                    changed = True
            if changed:
                self._state["page_volume_seq"] = int(self._state.get("page_volume_seq") or 0) + 1
                self._bump_rev_locked()
        if sync_core_mute is not None:
            if sync_core_mute:
                self._loopback.request_stop()
            try:
                if self._core is not None:
                    self._core.IsMuted = sync_core_mute
            except Exception:
                pass

    def _apply_page_playback_report(self, playback_info: object, seek_gen: int) -> None:
        now = time.monotonic()
        if not isinstance(playback_info, dict):
            with self._lock:
                if seek_gen != self._seek_cmd_gen or now < self._seek_settle_until:
                    return
                if self._state.get("playing_audio") and self._state["media_has_video"]:
                    self._state["media_has_video"] = False
                    self._bump_rev_locked()
                if not self._state.get("playing_audio"):
                    had_data = (
                        self._state["media_position"] is not None
                        or self._state["media_duration"] is not None
                        or self._state["media_live"]
                        or self._state["media_seekable"]
                        or self._state["media_has_video"]
                    )
                    if had_data:
                        self._reset_media_timeline_locked()
                        self._bump_rev_locked()
            return

        def _nonneg_float(raw: object) -> float | None:
            if raw is None or type(raw) is bool:
                return None
            try:
                num = float(raw)
            except (TypeError, ValueError):
                return None
            if num != num or num in (float("inf"), float("-inf")) or num < 0.0:
                return None
            return num

        pos = _nonneg_float(playback_info.get("position"))
        dur = _nonneg_float(playback_info.get("duration"))
        paused = bool(playback_info.get("paused", False))
        live = bool(playback_info.get("live", False))
        has_video = bool(playback_info.get("hasVideo", False))
        seekable = bool(playback_info.get("seekable", False)) and not live and (dur is not None and dur > 0.0)
        raw_rate = _nonneg_float(playback_info.get("rate"))
        rate = max(0.25, min(4.0, raw_rate)) if (raw_rate is not None and raw_rate > 0.0) else 1.0
        if live:
            dur = 0.0
            seekable = False
        elif seekable and pos is not None and dur is not None and dur > 0.0:
            pos = min(pos, dur)
        if pos is None:
            pos = 0.0
        if dur is None:
            dur = 0.0

        with self._lock:
            if seek_gen != self._seek_cmd_gen or now < self._seek_settle_until:
                return
            prev_pos = self._state.get("media_position")
            prev_dur = self._state.get("media_duration")
            prev_paused = bool(self._state.get("media_paused"))
            prev_live = bool(self._state.get("media_live"))
            prev_seekable = bool(self._state.get("media_seekable"))
            prev_has_video = self._state["media_has_video"]
            prev_rate = float(self._state.get("media_rate") or 1.0)

            self._state["media_position"] = pos
            self._state["media_duration"] = dur
            self._state["media_paused"] = paused
            self._state["media_live"] = live
            self._state["media_seekable"] = seekable
            self._state["media_has_video"] = has_video
            self._state["media_rate"] = rate
            self._state["media_sample_seq"] = int(self._state.get("media_sample_seq") or 0) + 1
            self._media_sample_mono = now

            pos_changed = prev_pos is None or abs(pos - float(prev_pos)) >= 0.25
            dur_changed = prev_dur is None or abs(dur - float(prev_dur)) >= 0.25
            if (
                pos_changed
                or dur_changed
                or paused != prev_paused
                or live != prev_live
                or seekable != prev_seekable
                or has_video != prev_has_video
                or abs(rate - prev_rate) >= 0.01
            ):
                self._bump_rev_locked()

    def _poll_media_volume_on_ui(self) -> None:
        if self._core is None or self._sync_scheduler is None or self._disposed or self._closing:
            with self._lock:
                self._vol_poll_inflight = False
            return
        with self._lock:
            cmd_gen = self._vol_cmd_gen
            seek_gen = self._seek_cmd_gen
        try:
            from System import Action, String
            from System.Threading.Tasks import Task

            def on_done(task):
                try:
                    if task.IsFaulted or task.IsCanceled:
                        return
                    raw = task.Result
                    if not raw:
                        return
                    inner = json.loads(raw)
                    info = json.loads(inner) if isinstance(inner, str) else inner
                    self._apply_page_volume_report(info, cmd_gen)
                    if isinstance(info, dict):
                        self._apply_page_playback_report(info.get("playback"), seek_gen)
                except Exception:
                    pass
                finally:
                    with self._lock:
                        self._vol_poll_inflight = False

            self._core.ExecuteScriptAsync(_VOLUME_POLL_SCRIPT).ContinueWith(
                Action[Task[String]](on_done), self._sync_scheduler
            )
        except Exception:
            with self._lock:
                self._vol_poll_inflight = False

    def _refresh_media_meta_on_ui(self, *, done: threading.Event | None = None) -> None:
        if self._core is None or self._sync_scheduler is None or self._disposed or self._closing:
            if done is not None:
                done.set()
            return
        try:
            self._sync_core_source_on_ui(self._core)
            with self._lock:
                expected_url = str(self._state.get("url") or "")
                cmd_gen = self._vol_cmd_gen
                seek_gen = self._seek_cmd_gen
            from System import Action, String
            from System.Threading.Tasks import Task

            def on_done(task):
                try:
                    if task.IsFaulted or task.IsCanceled:
                        return
                    raw = task.Result
                    if not raw:
                        return
                    inner = json.loads(raw)
                    info = json.loads(inner) if isinstance(inner, str) else inner
                    if not isinstance(info, dict):
                        return
                    # Never trust the page-world URL: a page can spoof JSON serialization. The
                    # native core.Source (synced in _sync_core_source_on_ui) is authoritative.
                    live_doc_title = clean_text(info.get("doc_title", ""))
                    art = optional_artwork_url(info.get("artwork", ""))
                    artist = clean_text(info.get("artist", ""), 120)
                    media_title = clean_text(info.get("title", ""), 160)
                    eq_status = str(info.get("eq_status") or "idle").strip().lower()
                    if eq_status not in {"idle", "attached", "direct", "suspended"}:
                        eq_status = "idle"
                    eq_reason = str(info.get("eq_reason") or "").strip().lower()
                    if eq_reason not in {"", "drm", "cors", "suspended"}:
                        eq_reason = ""
                    with self._lock:
                        cur_url = str(self._state.get("url") or "")
                        if cur_url != expected_url:
                            # Navigated while the script ran; this metadata belongs to the old page.
                            return
                        if live_doc_title:
                            self._state["title"] = live_doc_title
                        self._state["eq_status"] = eq_status
                        self._state["eq_reason"] = eq_reason
                        yt_art = youtube_thumbnail_for_url(cur_url)
                        if yt_art:
                            # Prefer the canonical YouTube video thumbnail so pre-roll ads never hijack it.
                            self._state["artwork"] = yt_art
                        else:
                            self._state["artwork"] = art
                        # On YouTube, skip ad-injected mediaSession metadata when the page has a real
                        # video title that shares no words with the reported mediaSession title.
                        doc_title = self._state["title"]
                        clean_doc = re.sub(r"\s*-\s*YouTube$", "", doc_title, flags=re.IGNORECASE).strip().lower()
                        is_yt_ad_meta = False
                        if yt_art and media_title and clean_doc and clean_doc != "youtube":
                            low_media = media_title.lower()
                            if low_media not in clean_doc and clean_doc not in low_media:
                                media_words = {w for w in re.findall(r"[a-z0-9]{3,}", low_media)}
                                doc_words = {w for w in re.findall(r"[a-z0-9]{3,}", clean_doc)}
                                is_yt_ad_meta = bool(media_words and doc_words and not (media_words & doc_words))
                        if not is_yt_ad_meta:
                            self._state["artist"] = artist
                            self._state["media_title"] = media_title
                        if media_title and not doc_title:
                            self._state["title"] = media_title
                        self._bump_rev_locked()
                    self._apply_page_volume_report(info.get("volume"), cmd_gen)
                    self._apply_page_playback_report(info.get("playback"), seek_gen)
                except Exception:
                    pass
                finally:
                    if done is not None:
                        done.set()

            self._core.ExecuteScriptAsync(_MEDIA_META_SCRIPT).ContinueWith(
                Action[Task[String]](on_done), self._sync_scheduler
            )
        except Exception:
            if done is not None:
                done.set()

    def _on_navigation_completed(self, sender, _args) -> None:
        try:
            src = str(sender.Source or "")
            yt_art = youtube_thumbnail_for_url(src)
            with self._lock:
                self._state["loading"] = False
                if src:
                    self._state["url"] = src
                self._state["title"] = clean_text(sender.DocumentTitle)
                if yt_art:
                    self._state["artwork"] = yt_art
                self._state["can_go_back"] = bool(sender.CanGoBack)
                self._state["can_go_forward"] = bool(sender.CanGoForward)
                self._last_page_vol_seq = 0
                self._vol_cmd_gen += 1
                self._reset_media_timeline_locked()
                curve = dict(self._eq_curve)
                app_vol = self._app_volume
                self._video_flip_gen += 1
                flip_gen = self._video_flip_gen
                self._confirmed_video_flip = False
                self._confirmed_video_flip_gen = flip_gen
                video_flip = self._video_flip
                user_muted = bool(self._state.get("muted")) and not self._auto_muted
                self._bump_rev_locked()
            self._push_shield_on_ui()
            self._push_eq_on_ui(curve)
            if video_flip:
                self._push_video_flip_on_ui(True, gen=flip_gen)
            if app_vol is not None:
                self._push_volume_on_ui(app_vol)
            if user_muted:
                self._push_muted_on_ui(True)
            self._refresh_media_meta_on_ui()
        except Exception:
            pass

    def _on_source_changed(self, sender, _args) -> None:
        try:
            src = str(sender.Source or "")
            yt_art = youtube_thumbnail_for_url(src)
            with self._lock:
                prev_url = str(self._state.get("url") or "")
                self._state["url"] = src
                self._state["artwork"] = yt_art
                self._state["artist"] = ""
                self._state["media_title"] = ""
                self._state["eq_status"] = "idle"
                self._state["eq_reason"] = ""
                self._state["can_go_back"] = bool(sender.CanGoBack)
                self._state["can_go_forward"] = bool(sender.CanGoForward)
                if src != prev_url:
                    self._reset_media_timeline_locked()
                    push_flip, video_flip, flip_gen = self._plan_spa_flip_sync_locked()
                else:
                    push_flip = video_flip = self._video_flip
                    flip_gen = self._video_flip_gen
                self._bump_rev_locked()
            self._push_shield_on_ui()
            if push_flip:
                self._push_video_flip_on_ui(video_flip, gen=flip_gen)
            self._refresh_media_meta_on_ui()
        except Exception:
            pass

    def _on_title_changed(self, sender, _args) -> None:
        try:
            self._sync_core_source_on_ui(sender)
            self._refresh_media_meta_on_ui()
        except Exception:
            pass

    def _on_history_changed(self, sender, _args) -> None:
        try:
            changed = self._sync_core_source_on_ui(sender)
            if changed:
                self._refresh_media_meta_on_ui()
        except Exception:
            pass

    def _on_audio_changed(self, sender, _args) -> None:
        try:
            playing = bool(sender.IsDocumentPlayingAudio)
            unmute = False
            with self._lock:
                was_playing = bool(self._state.get("playing_audio"))
                self._state["playing_audio"] = playing
                if playing and not was_playing and self._auto_muted:
                    self._auto_muted = False
                    self._state["muted"] = False
                    unmute = True
                self._bump_rev_locked()
            if unmute:
                try:
                    sender.IsMuted = False
                except Exception:
                    pass
            if playing:
                self._refresh_media_meta_on_ui()
                self._schedule_meta_refresh()
            else:
                self._cancel_meta_refresh()
                self._loopback.request_stop()
        except Exception:
            pass

    def _on_muted_changed(self, sender, _args) -> None:
        try:
            muted = bool(sender.IsMuted)
            with self._lock:
                self._state["muted"] = muted
            if muted:
                self._loopback.request_stop()
        except Exception:
            pass

    def _on_favicon_changed(self, sender, _args) -> None:
        try:
            uri = optional_artwork_url(sender.FaviconUri)
            with self._lock:
                self._state["favicon"] = uri
        except Exception:
            pass

    def _on_new_window_requested(self, sender, args) -> None:
        try:
            uri = str(args.Uri or "")
            user_initiated = bool(args.IsUserInitiated)
            args.Handled = True
            with self._lock:
                adblock = bool(self._state["adblock"])
            if not user_initiated and adblock:
                with self._lock:
                    self._state["blocked_count"] = int(self._state["blocked_count"]) + 1
                return
            lower = uri.lower()
            if not (lower.startswith("http://") or lower.startswith("https://")) or self._is_blocked_local_uri(uri):
                return
            # Always keep popups (including OAuth and web players) inside our hardened, isolated WebView2.
            sender.Navigate(uri)
        except Exception:
            pass

    def _on_process_failed(self, sender, args) -> None:
        kind = str(getattr(args, "ProcessFailedKind", "") or "")
        if kind and "Frame" in kind and "Browser" not in kind and "RenderProcessExited" not in kind:
            return
        self._cancel_meta_refresh()
        self._cancel_mute_fallback()
        self._loopback.request_stop()
        if "BrowserProcessExited" in kind:
            self._dispose_control_on_ui()
            self._loopback.set_target_pid(0, wait=False)
            with self._lock:
                self._last_page_vol_seq = 0
                self._vol_poll_inflight = False
                self._state["ready"] = False
                self._state["visible"] = False
                self._state["browser_pid"] = 0
                self._state["playing_audio"] = False
                self._state["loading"] = False
                self._state["page_volume_seq"] = 0
                self._reset_media_timeline_locked()
                self._state["error"] = "The browser engine restarted after an unexpected exit. Open a page to continue."
                self._bump_rev_locked()
            if self._on_visibility:
                self._on_visibility(False)
            return
        self._exit_fullscreen_on_ui()
        with self._lock:
            self._state["playing_audio"] = False
            self._state["loading"] = False
            self._reset_media_timeline_locked()
            self._state["error"] = "The browser tab reloaded after a page crash."
        try:
            if sender is not None:
                sender.Reload()
        except Exception:
            pass

    def set_fullscreen_mode(self, mode: str) -> dict:
        if mode not in ("in-app", "whole-screen"):
            raise ValueError("Choose in-app or whole-screen.")
        with self._lock:
            if self._state["fullscreen_mode"] != mode:
                self._state["fullscreen_mode"] = mode
                self._bump_rev_locked()
        self._run_on_ui(self._sync_fullscreen_on_ui, wait=True)
        return self.state()

    def _on_fullscreen_changed(self, _sender, _args) -> None:
        # Defer resizing until WebView2 returns from the event. Escape can
        # overtake entry, so only read the current DOM state in the callback.
        form = self._get_form()
        if form is None or self._fullscreen_queued or self._closing:
            return

        def apply():
            self._fullscreen_queued = False
            self._sync_fullscreen_on_ui()

        try:
            from System import Action

            self._fullscreen_queued = True
            form.BeginInvoke(Action(apply))
        except Exception as error:
            self._fullscreen_queued = False
            print(f"[browser] Could not queue fullscreen change: {error}", flush=True)

    def _sync_fullscreen_on_ui(self) -> None:
        with self._lock:
            enabled = self._state["visible"] and self._state["fullscreen_mode"] == "whole-screen"
        try:
            if (not enabled or self._closing or self._disposed or self._webview is None
                    or not getattr(self._core, "ContainsFullScreenElement", False)):
                self._exit_fullscreen_on_ui()
                return
            form = self._get_form()
            if form is None:
                return
            from System.Drawing import Rectangle

            entering = self._fullscreen_child_index is None
            if entering:
                self._docked_bounds = self._webview.Bounds
                self._fullscreen_child_index = form.Controls.GetChildIndex(self._webview)
                self.fullscreen_window.set_on_ui(form, self, True)
                with self._lock:
                    self._state["fullscreen_active"] = True
                    self._bump_rev_locked()
            self._webview.Bounds = Rectangle(0, 0, form.ClientSize.Width, form.ClientSize.Height)
            if entering:
                self._webview.BringToFront()
                # The Options dialog may have returned focus to the app toolbar.
                # Escape must reach the page when the child covers the monitor.
                self._webview.Focus()
        except Exception as error:
            self._exit_fullscreen_on_ui()
            print(f"[browser] Fullscreen change failed: {error}", flush=True)

    def _exit_fullscreen_on_ui(self) -> None:
        index = self._fullscreen_child_index
        if index is None:
            return
        try:
            form = self._get_form()
            self.fullscreen_window.set_on_ui(form, self, False)
            if form is not None and self._webview is not None and not self._webview.IsDisposed:
                from System.Drawing import Rectangle

                docked = self._docked_bounds
                client = form.ClientSize
                x = min(docked.X, max(0, client.Width - 1))
                y = min(docked.Y, max(0, client.Height - 1))
                self._webview.Bounds = Rectangle(x, y, max(1, min(docked.Width, client.Width - x)),
                                               max(1, min(docked.Height, client.Height - y)))
                form.Controls.SetChildIndex(self._webview, index)
        except Exception as error:
            print(f"[browser] Fullscreen restore failed: {error}", flush=True)
        else:
            self._fullscreen_child_index = None
            with self._lock:
                self._state["fullscreen_active"] = False
                self._bump_rev_locked()

    def _apply_bounds_on_ui(
        self,
        left: float,
        top: float,
        width: float,
        height: float,
        viewport_w: float,
        viewport_h: float,
        visible: bool,
    ) -> None:
        if self._closing or self._disposed:
            return
        self._pending_bounds = (left, top, width, height, viewport_w, viewport_h, visible)
        if self._webview is None:
            if visible:
                self._ensure_control_on_ui()
            return
        form = self._get_form()
        if form is None:
            return
        from System.Drawing import Rectangle

        want_visible = bool(visible) and width >= 16 and height >= 16 and viewport_w > 0 and viewport_h > 0
        # Ignore transient zero-size layout passes during a monitor resize.
        # An explicit hide still restores the window and hides the child.
        fullscreen = self._fullscreen_child_index is not None
        if visible and not want_visible and fullscreen:
            return
        with self._lock:
            if self._state["visible"] != want_visible:
                self._state["visible"] = want_visible
                self._bump_rev_locked()
        if want_visible:
            client = form.ClientSize
            px_x = min(max(0, client.Width - 1), round(min(max(0, left), viewport_w) / viewport_w * client.Width))
            px_y = min(max(0, client.Height - 1), round(min(max(0, top), viewport_h) / viewport_h * client.Height))
            px_w = max(1, min(client.Width - px_x, round(min(width, viewport_w) / viewport_w * client.Width)))
            px_h = max(1, min(client.Height - px_y, round(min(height, viewport_h) / viewport_h * client.Height)))
            self._docked_bounds = Rectangle(px_x, px_y, px_w, px_h)
            if not fullscreen:
                self._webview.Bounds = self._docked_bounds
            if self._on_visibility:
                self._on_visibility(True)
            self._webview.Visible = True
            if not fullscreen:
                self._webview.BringToFront()
            self._sync_fullscreen_on_ui()
        else:
            try:
                self._webview.Visible = False
            finally:
                self._exit_fullscreen_on_ui()
            if self._on_visibility:
                self._on_visibility(False)

    def set_bounds(
        self,
        left: float,
        top: float,
        width: float,
        height: float,
        viewport_w: float,
        viewport_h: float,
        visible: bool,
    ) -> dict:
        self._run_on_ui(
            lambda: self._apply_bounds_on_ui(left, top, width, height, viewport_w, viewport_h, visible),
            wait=False,
        )
        return self.state()

    def _cancel_mute_fallback(self) -> int:
        timer = None
        with self._lock:
            self._mute_gen += 1
            gen = self._mute_gen
            timer = self._mute_fallback_timer
            self._mute_fallback_timer = None
        if timer is not None:
            try:
                timer.cancel()
            except Exception:
                pass
        return gen

    def _push_eq_on_ui(self, curve: dict) -> None:
        if self._core is None:
            return
        payload = json.dumps(curve)
        script = f"{_BROWSER_EQ_SCRIPT}\nwindow.__wmBrowserEq ? window.__wmBrowserEq.apply({payload}) : '';"
        try:
            if self._sync_scheduler is None:
                self._core.ExecuteScriptAsync(script)
                return
            from System import Action, String
            from System.Threading.Tasks import Task

            def on_done(task):
                try:
                    if task.IsFaulted or task.IsCanceled:
                        return
                    raw = task.Result
                    if not raw:
                        return
                    inner = json.loads(raw)
                    info = json.loads(inner) if isinstance(inner, str) else inner
                    if not isinstance(info, dict):
                        return
                    eq_status = str(info.get("state") or "idle").strip().lower()
                    eq_reason = str(info.get("reason") or "").strip().lower()
                    if eq_status in {"idle", "attached", "direct", "suspended"}:
                        with self._lock:
                            self._state["eq_status"] = eq_status
                            self._state["eq_reason"] = eq_reason if eq_reason in {"", "drm", "cors", "suspended"} else ""
                except Exception:
                    pass

            self._core.ExecuteScriptAsync(script).ContinueWith(
                Action[Task[String]](on_done), self._sync_scheduler
            )
        except Exception:
            pass

    def set_eq(self, curve: object, *, cmd_seq: object = None) -> dict:
        normalized = normalize_eq_curve_payload(curve)
        raw_seq = cmd_seq if cmd_seq is not None else (curve.get("seq") if isinstance(curve, dict) else None)
        parsed_seq: int | None = None
        if raw_seq is not None and type(raw_seq) is not bool:
            try:
                parsed_seq = int(raw_seq)
            except (TypeError, ValueError):
                parsed_seq = None
        with self._lock:
            if parsed_seq is not None and parsed_seq > 0:
                if parsed_seq < self._last_eq_cmd_seq:
                    return dict(self._state)
                self._last_eq_cmd_seq = parsed_seq
            self._eq_curve = normalized
        self._run_on_ui(lambda: self._push_eq_on_ui(dict(normalized)), wait=False)
        return self.state()

    def navigate(self, raw_url: str) -> dict:
        url = normalize_web_url(raw_url)
        self._cancel_mute_fallback()
        unmute = False
        with self._lock:
            prev_url = str(self._state.get("url") or "")
            self._state["url"] = url
            self._state["error"] = ""
            if url != prev_url:
                self._reset_media_timeline_locked()
            if self._auto_muted:
                self._auto_muted = False
                self._state["muted"] = False
                unmute = True
            self._bump_rev_locked()

        def go():
            if self._webview is None:
                self._pending_url = url
                self._ensure_control_on_ui()
                return
            if self._core is None:
                self._pending_url = url
                return
            if unmute:
                self._core.IsMuted = False
            self._core.Navigate(url)

        self._run_on_ui(go, wait=False)
        return self.state()

    def go_back(self) -> dict:
        self._run_on_ui(lambda: self._core.GoBack() if self._core and self._core.CanGoBack else None, wait=False)
        return self.state()

    def go_forward(self) -> dict:
        self._run_on_ui(lambda: self._core.GoForward() if self._core and self._core.CanGoForward else None, wait=False)
        return self.state()

    def reload(self) -> dict:
        self._run_on_ui(lambda: self._core.Reload() if self._core else None, wait=False)
        return self.state()

    def stop(self) -> dict:
        self._run_on_ui(lambda: self._core.Stop() if self._core else None, wait=False)
        return self.state()

    def _finish_video_flip(self, gen: int, target: bool, applied: bool, *, reconcile: bool) -> None:
        with self._lock:
            if applied:
                # A newer request can still fail after this script changed the page.
                if gen >= self._confirmed_video_flip_gen:
                    self._confirmed_video_flip = target
                    self._confirmed_video_flip_gen = gen
                return
            if gen != self._video_flip_gen:
                return
            confirmed = self._confirmed_video_flip
            self._video_flip = confirmed
            self._state["video_flipped"] = confirmed
            self._bump_rev_locked()
        if reconcile:
            self._push_video_flip_on_ui(confirmed, gen=gen, reconcile=False)

    def _push_video_flip_on_ui(self, flipped: bool, *, gen: int | None = None, reconcile: bool = True) -> None:
        if self._core is None:
            return
        with self._lock:
            if flipped != self._video_flip:
                return
            if gen is None:
                # A new document supersedes callbacks from the old one.
                self._video_flip_gen += 1
                gen = self._video_flip_gen
            elif gen != self._video_flip_gen:
                return
        want = "true" if flipped else "false"
        script = f"{_BROWSER_EQ_SCRIPT}\nwindow.__wmBrowserMedia ? window.__wmBrowserMedia.setVideoFlip({want}) : '';"
        try:
            pending = self._core.ExecuteScriptAsync(script)
            if self._sync_scheduler is None:
                return
            from System import Action, String
            from System.Threading.Tasks import Task

            def on_done(task):
                applied = False
                try:
                    if not task.IsFaulted and not task.IsCanceled:
                        result = json.loads(task.Result)
                        if isinstance(result, str):
                            result = json.loads(result)
                        if isinstance(result, dict):
                            applied = result.get("applied") is True and result.get("flipped") is flipped
                        else:
                            applied = result is flipped
                except Exception:
                    pass
                self._finish_video_flip(gen, flipped, applied, reconcile=reconcile)

            pending.ContinueWith(Action[Task[String]](on_done), self._sync_scheduler)
        except Exception:
            self._finish_video_flip(gen, flipped, False, reconcile=reconcile)

    def set_video_flip(self, flipped: bool) -> dict:
        with self._lock:
            self._video_flip_gen += 1
            gen = self._video_flip_gen
            self._video_flip = flipped
            self._state["video_flipped"] = flipped
            self._bump_rev_locked()
        scheduled = self._run_on_ui(lambda: self._push_video_flip_on_ui(flipped, gen=gen), wait=False)
        if scheduled is False and self._core is not None:
            self._finish_video_flip(gen, flipped, False, reconcile=False)
        return self.state()

    def _push_volume_on_ui(self, volume: int) -> None:
        if self._core is None:
            return
        level = normalize_volume_pct(volume)
        script = f"{_BROWSER_EQ_SCRIPT}\nwindow.__wmBrowserMedia ? window.__wmBrowserMedia.setVolume({level}) : '';"
        try:
            self._core.ExecuteScriptAsync(script)
        except Exception:
            pass

    def _push_muted_on_ui(self, muted: bool) -> None:
        if self._core is None:
            return
        want = "true" if muted else "false"
        script = f"{_BROWSER_EQ_SCRIPT}\nwindow.__wmBrowserMedia ? window.__wmBrowserMedia.setMuted({want}) : '';"
        try:
            self._core.ExecuteScriptAsync(script)
        except Exception:
            pass

    def _push_seek_on_ui(self, position: float, *, seek_gen: int | None = None,
                         prev_pos: float | None = None, done: threading.Event | None = None) -> None:
        def on_done(task):
            info = None
            explicit_null = False
            try:
                if task is not None and not task.IsFaulted and not task.IsCanceled:
                    raw = json.loads(task.Result)
                    info = json.loads(raw) if isinstance(raw, str) else raw
                    explicit_null = info is None
            except Exception:
                pass
            reported = info.get("position") if isinstance(info, dict) else None
            valid = type(reported) in (float, int) and 0 <= reported < float("inf")
            refresh_pending = False
            try:
                with self._lock:
                    if seek_gen != self._seek_cmd_gen:
                        return
                    self._seek_settle_until = 0.0
                    if not valid:
                        # A metadata refresh can finish after the caller's timeout.
                        self._state["media_position"] = prev_pos
                        self._bump_rev_locked()
                        clear_timeline = explicit_null and not self._state.get("playing_audio")
                if valid:
                    self._apply_page_playback_report(info, seek_gen)
                else:
                    if clear_timeline:
                        self._apply_page_playback_report(None, seek_gen)
                    self._refresh_media_meta_on_ui(done=done)
                    refresh_pending = True
            finally:
                if not refresh_pending and done is not None:
                    done.set()

        with self._lock:
            if seek_gen is None:
                seek_gen = self._seek_cmd_gen
            if seek_gen != self._seek_cmd_gen or self._core is None:
                if done is not None:
                    done.set()
                return
        try:
            target = normalize_seek_seconds(position)
            # A rejected seek (e.g. an empty seekable range) returns null.
            # Read the unchanged position in the same UI turn in that case.
            script = (
                f"{_BROWSER_EQ_SCRIPT}\nwindow.__wmBrowserMedia ? "
                f"(window.__wmBrowserMedia.seekTo({target:.3f}) ?? window.__wmBrowserMedia.getPlaybackStateJson()) : '';"
            )
            pending = self._core.ExecuteScriptAsync(script)
            if self._sync_scheduler is None:
                if done is not None:
                    done.set()
                return
            from System import Action, String
            from System.Threading.Tasks import Task

            pending.ContinueWith(Action[Task[String]](on_done), self._sync_scheduler)
        except Exception:
            on_done(None)

    def seek_media(self, position: object, *, cmd_seq: object = None) -> dict:
        target = normalize_seek_seconds(position)
        parsed_seq: int | None = None
        if cmd_seq is not None and type(cmd_seq) is not bool:
            try:
                parsed_seq = int(cmd_seq)
            except (TypeError, ValueError):
                parsed_seq = None
        now = time.monotonic()
        with self._lock:
            if parsed_seq is not None and parsed_seq > 0:
                if parsed_seq < self._last_seek_cmd_seq:
                    return dict(self._state)
                self._last_seek_cmd_seq = parsed_seq
            dur = self._state.get("media_duration")
            if dur is not None and type(dur) is not bool:
                try:
                    dur_f = float(dur)
                    if dur_f == dur_f and dur_f > 0.0 and dur_f != float("inf"):
                        target = min(target, dur_f)
                except (TypeError, ValueError):
                    pass
            self._seek_cmd_gen += 1
            seek_gen = self._seek_cmd_gen
            self._seek_settle_until = now + 0.45
            self._media_sample_mono = now
            prev_pos = self._state.get("media_position")
            self._state["media_position"] = target
            self._state["media_sample_seq"] = int(self._state.get("media_sample_seq") or 0) + 1
            self._bump_rev_locked()
        done = threading.Event() if self._core is not None and self._sync_scheduler is not None else None
        scheduled = self._run_on_ui(
            lambda: self._push_seek_on_ui(target, seek_gen=seek_gen, prev_pos=prev_pos, done=done), wait=False
        )
        if self._core is not None and not scheduled:
            with self._lock:
                if seek_gen == self._seek_cmd_gen:
                    self._state["media_position"] = prev_pos
                    self._seek_settle_until = 0.0
                    self._bump_rev_locked()
        if scheduled and done is not None:
            done.wait(timeout=0.35)
        return self.state()

    def set_volume(self, volume: object, *, cmd_seq: object = None) -> dict:
        level = normalize_volume_pct(volume)
        parsed_seq: int | None = None
        if cmd_seq is not None and type(cmd_seq) is not bool:
            try:
                parsed_seq = int(cmd_seq)
            except (TypeError, ValueError):
                parsed_seq = None
        with self._lock:
            if parsed_seq is not None and parsed_seq > 0:
                if parsed_seq < self._last_vol_cmd_seq:
                    return dict(self._state)
                self._last_vol_cmd_seq = parsed_seq
            self._app_volume = level
            self._vol_cmd_gen += 1
            self._state["volume"] = level
            self._bump_rev_locked()
        self._run_on_ui(lambda: self._push_volume_on_ui(level), wait=False)
        return self.state()

    def set_muted(self, muted: bool) -> dict:
        want = bool(muted)
        self._cancel_mute_fallback()
        with self._lock:
            self._auto_muted = False
            self._user_muted = want
            self._vol_cmd_gen += 1
            self._state["muted"] = want
            self._bump_rev_locked()
        if want:
            self._loopback.request_stop()

        def apply():
            if self._core is not None:
                self._core.IsMuted = want
                self._push_muted_on_ui(want)

        self._run_on_ui(apply, wait=False)
        return self.state()

    def _push_shield_on_ui(self) -> None:
        core = self._core
        if core is None or self._closing:
            return
        with self._lock:
            enabled = self._state["adblock"]
            url = self._state["url"]
        css = self._filters.cosmetic_css_for_host(url) if enabled and url else ""
        try:
            core.ExecuteScriptAsync(f"({_SHIELD_SCRIPT})({json.dumps(css)})")
        except Exception:
            pass  # The page may have navigated away or the control detached.

    def filters_changed(self) -> None:
        with self._lock:
            self._bump_rev_locked()
        if self._core is not None:
            self._run_on_ui(self._push_shield_on_ui)

    def set_adblock(self, enabled: bool) -> dict:
        with self._lock:
            self._state["adblock"] = bool(enabled)
        self.filters_changed()
        return self.state()

    def clear_disk_cache(self) -> None:
        """Clear WebView2's live disk cache safely via CoreWebView2Profile when active."""
        if self._core is None:
            return

        def apply():
            if self._core is None:
                return
            try:
                from Microsoft.Web.WebView2.Core import CoreWebView2BrowsingDataKinds

                profile = getattr(self._core, "Profile", None)
                if profile is not None:
                    profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache)
            except Exception:
                pass

        self._run_on_ui(apply, wait=False)

    @staticmethod
    def _safe_non_reparse_path(root: Path, rel_parts: tuple[str, ...]) -> Path | None:
        try:
            root_resolved = root.resolve()
            cur = root
            for part in rel_parts:
                cur = cur / part
                st = os.lstat(cur)
                if stat.S_ISLNK(st.st_mode) or (getattr(st, "st_file_attributes", 0) & 0x400):
                    return None
                if not cur.resolve().is_relative_to(root_resolved):
                    return None
            return cur
        except OSError:
            return None

    def clear_cookies(self) -> dict:
        if self._core is not None:
            def apply():
                if self._core is None:
                    return
                cleared_profile = False
                try:
                    from Microsoft.Web.WebView2.Core import CoreWebView2BrowsingDataKinds

                    profile = getattr(self._core, "Profile", None)
                    if profile is not None:
                        kinds = (
                            CoreWebView2BrowsingDataKinds.Cookies
                            | CoreWebView2BrowsingDataKinds.LocalStorage
                            | CoreWebView2BrowsingDataKinds.IndexedDb
                            | CoreWebView2BrowsingDataKinds.CacheStorage
                            | CoreWebView2BrowsingDataKinds.ServiceWorkers
                        )
                        profile.ClearBrowsingDataAsync(kinds)
                        cleared_profile = True
                except Exception:
                    cleared_profile = False
                if not cleared_profile:
                    self._core.CookieManager.DeleteAllCookies()

            self._run_on_ui(apply, wait=True, timeout=3.0)
            return self.state()
        if self._creating:
            return self.state()
        # Browser control hasn't started yet: clear on-disk cookie DBs safely (verifying all ancestors).
        for rel_parts in (
            ("EBWebView", "Default", "Network", "Cookies"),
            ("EBWebView", "Default", "Network", "Cookies-journal"),
            ("EBWebView", "Default", "Network", "Cookies-wal"),
            ("EBWebView", "Default", "Network", "Cookies-shm"),
            ("EBWebView", "Default", "Cookies"),
            ("EBWebView", "Default", "Cookies-journal"),
            ("EBWebView", "Default", "Cookies-wal"),
            ("EBWebView", "Default", "Cookies-shm"),
        ):
            candidate = self._safe_non_reparse_path(self._user_data_folder, rel_parts)
            if candidate is not None and candidate.is_file():
                try:
                    candidate.unlink()
                except OSError:
                    pass
        return self.state()

    def _schedule_mute_fallback(self, delay_seconds: float, *, expected_gen: int | None = None) -> None:
        with self._lock:
            # A pause request superseded by resume/navigate/unmute must never schedule a late auto-mute.
            if expected_gen is not None and self._mute_gen != expected_gen:
                return
            self._mute_gen += 1
            gen = self._mute_gen
            prev = self._mute_fallback_timer
            self._mute_fallback_timer = None
            if self._disposed or self._closing:
                timer = None
            else:
                def fallback_mute() -> None:
                    with self._lock:
                        if self._mute_gen != gen or self._disposed or self._closing:
                            return
                        self._mute_fallback_timer = None
                        still_audible = bool(self._state.get("playing_audio")) and not bool(self._state.get("muted"))
                        if not still_audible:
                            return
                        self._auto_muted = True
                        self._state["muted"] = True
                    self._loopback.request_stop()
                    self._run_on_ui(lambda: setattr(self._core, "IsMuted", True) if self._core is not None else None, wait=False)

                timer = threading.Timer(delay_seconds, fallback_mute)
                timer.daemon = True
                self._mute_fallback_timer = timer
        if prev is not None:
            try:
                prev.cancel()
            except Exception:
                pass
        if timer is not None:
            timer.start()

    def pause_media(self, *, auto_mute_fallback: bool = True) -> dict:
        expected_gen = self._cancel_mute_fallback()

        if self._core is None:
            if auto_mute_fallback:
                self._schedule_mute_fallback(0.22, expected_gen=expected_gen)
            return self.state()

        def apply():
            if self._core is None:
                return
            if not auto_mute_fallback or self._sync_scheduler is None:
                self._core.ExecuteScriptAsync(_PAUSE_MEDIA_SCRIPT)
                if auto_mute_fallback:
                    self._schedule_mute_fallback(2.6, expected_gen=expected_gen)
                return
            try:
                from System import Action, String
                from System.Threading.Tasks import Task

                def on_done(task):
                    paused_count = 0
                    try:
                        if not task.IsFaulted and not task.IsCanceled and task.Result:
                            paused_count = int(json.loads(task.Result) or 0)
                    except Exception:
                        paused_count = 0
                    # If nothing in DOM paused (e.g., cross-origin iframe), mute quickly;
                    # otherwise wait past Chromium's ~2s IsDocumentPlayingAudio hold.
                    self._schedule_mute_fallback(2.6 if paused_count > 0 else 0.25, expected_gen=expected_gen)

                self._core.ExecuteScriptAsync(_PAUSE_MEDIA_SCRIPT).ContinueWith(
                    Action[Task[String]](on_done), self._sync_scheduler
                )
            except Exception:
                self._schedule_mute_fallback(2.6, expected_gen=expected_gen)

        if not self._run_on_ui(apply, wait=False) and auto_mute_fallback:
            self._schedule_mute_fallback(0.22, expected_gen=expected_gen)
        return self.state()

    def toggle_play(self, *, play: bool | None = None) -> dict:
        with self._lock:
            currently_playing = bool(self._state.get("playing_audio")) and not self._auto_muted
        want_play = (not currently_playing) if play is None else bool(play)
        if not want_play:
            return self.pause_media(auto_mute_fallback=True)
        self._cancel_mute_fallback()
        unmute = False
        with self._lock:
            if self._auto_muted or self._state.get("muted"):
                self._auto_muted = False
                self._user_muted = False
                self._vol_cmd_gen += 1
                self._state["muted"] = False
                unmute = True

        def resume_on_ui():
            if self._core is None:
                return
            if unmute:
                self._core.IsMuted = False
                self._push_muted_on_ui(False)
            self._core.ExecuteScriptAsync(_RESUME_MEDIA_SCRIPT)

        self._run_on_ui(resume_on_ui, wait=False)
        return self.state()

    def inspect_page(self, timeout: float = 2.5) -> dict:
        snap = self.state()
        if not snap["ready"] or self._core is None or self._sync_scheduler is None:
            return {
                "url": snap["url"],
                "title": snap["title"],
                "artwork": snap["favicon"],
                "streams": [],
            }
        done = threading.Event()
        result: list = [None]

        def run_script():
            try:
                if self._core is None or self._sync_scheduler is None:
                    done.set()
                    return
                from System import Action, String
                from System.Threading.Tasks import Task

                def on_done(task):
                    try:
                        if not task.IsFaulted and not task.IsCanceled:
                            raw = task.Result
                            if raw:
                                inner = json.loads(raw)
                                if isinstance(inner, str):
                                    result[0] = json.loads(inner)
                    except Exception:
                        result[0] = None
                    finally:
                        done.set()

                self._core.ExecuteScriptAsync(_INSPECT_PAGE_SCRIPT).ContinueWith(
                    Action[Task[String]](on_done), self._sync_scheduler
                )
            except Exception:
                done.set()

        if self._run_on_ui(run_script, wait=False):
            done.wait(timeout)
        info = result[0] if isinstance(result[0], dict) else {}
        url = snap["url"]
        title = clean_text(info.get("title") or snap["title"])
        artwork = optional_artwork_url(info.get("artwork")) or snap["favicon"]
        streams = []
        for entry in info.get("streams") or []:
            if not isinstance(entry, dict):
                continue
            try:
                stream_url = normalize_web_url(entry.get("url", ""))
            except ValueError:
                continue
            kind = "video" if entry.get("kind") == "video" else "audio"
            streams.append({"url": stream_url, "kind": kind})
        return {"url": url, "title": title, "artwork": artwork, "streams": streams[:8]}

    def collect_links(self, timeout: float = 3.0) -> dict:
        """Scan the active page DOM for playable video/audio cards with thumbnails."""
        snap = self.state()
        if not snap["ready"] or self._core is None or self._sync_scheduler is None:
            return {"page": {"url": snap["url"], "title": snap["title"]}, "items": []}
        done = threading.Event()
        result: list = [None]

        def run_script():
            try:
                if self._core is None or self._sync_scheduler is None:
                    done.set()
                    return
                from System import Action, String
                from System.Threading.Tasks import Task

                def on_done(task):
                    try:
                        if not task.IsFaulted and not task.IsCanceled:
                            raw = task.Result
                            if raw:
                                inner = json.loads(raw)
                                if isinstance(inner, str):
                                    result[0] = json.loads(inner)
                    except Exception:
                        result[0] = None
                    finally:
                        done.set()

                self._core.ExecuteScriptAsync(_COLLECT_LINKS_SCRIPT).ContinueWith(
                    Action[Task[String]](on_done), self._sync_scheduler
                )
            except Exception:
                done.set()

        if self._run_on_ui(run_script, wait=False):
            done.wait(timeout)
        raw_data = result[0] if isinstance(result[0], dict) else {}
        page = raw_data.get("page") if isinstance(raw_data.get("page"), dict) else {}
        cleaned_items = []
        seen: set[str] = set()
        for entry in raw_data.get("items") or []:
            if not isinstance(entry, dict):
                continue
            try:
                item_url = normalize_web_url(entry.get("url", ""))
            except ValueError:
                continue
            if item_url in seen:
                continue
            seen.add(item_url)
            title = clean_text(entry.get("title", ""), 160)
            if not title:
                continue
            artwork = optional_artwork_url(entry.get("artwork", "")) or youtube_thumbnail_for_url(item_url)
            cleaned_items.append({
                "url": item_url,
                "title": title,
                "artwork": artwork,
                "channel": clean_text(entry.get("channel", ""), 80),
                "duration": clean_text(entry.get("duration", ""), 24),
                "kind": "audio" if entry.get("kind") == "audio" else "video",
            })
            if len(cleaned_items) >= 60:
                break
        return {
            "page": {
                "url": snap["url"],
                "title": clean_text(page.get("title") or snap["title"], 160),
            },
            "items": cleaned_items,
        }

    def capture_preview(self, timeout: float = 0.6) -> str:
        """Capture a quick JPEG preview of the live browser page for modal backdrops."""
        snap = self.state()
        if not snap["ready"] or not snap["visible"] or self._core is None or self._sync_scheduler is None:
            return ""
        done = threading.Event()
        encoded = [""]

        def run_capture():
            stream = None
            try:
                if self._core is None or self._sync_scheduler is None:
                    done.set()
                    return
                from Microsoft.Web.WebView2.Core import CoreWebView2CapturePreviewImageFormat
                from System import Action
                from System.IO import MemoryStream
                from System.Threading.Tasks import Task

                stream = MemoryStream()

                def on_done(task):
                    try:
                        if not task.IsFaulted and not task.IsCanceled:
                            raw = bytes(stream.ToArray())
                            if raw:
                                encoded[0] = "data:image/jpeg;base64," + base64.b64encode(raw).decode("ascii")
                    except Exception:
                        encoded[0] = ""
                    finally:
                        try:
                            stream.Dispose()
                        except Exception:
                            pass
                        done.set()

                self._core.CapturePreviewAsync(
                    CoreWebView2CapturePreviewImageFormat.Jpeg, stream
                ).ContinueWith(Action[Task](on_done), self._sync_scheduler)
            except Exception:
                if stream is not None:
                    try:
                        stream.Dispose()
                    except Exception:
                        pass
                done.set()

        if self._run_on_ui(run_capture, wait=False):
            done.wait(timeout)
        return encoded[0]

    def _dispose_control_on_ui(self) -> None:
        self._exit_fullscreen_on_ui()
        control = self._webview
        self._webview = None
        self._core = None
        self._creating = False
        if control is not None and not control.IsDisposed:
            try:
                control.Visible = False
                form = self._get_form()
                if form is not None:
                    form.Controls.Remove(control)
            except Exception:
                pass
            try:
                control.Dispose()
            except Exception:
                pass

    def begin_close_on_ui(self) -> None:
        """Non-blocking teardown called from window.events.closing on the WinForms UI thread."""
        self._closing = True
        self._cancel_mute_fallback()
        self._cancel_meta_refresh()
        self._loopback.close_async()
        with self._lock:
            self._state["playing_audio"] = False
            self._state["browser_pid"] = 0
            self._state["ready"] = False
            self._state["visible"] = False
            self._reset_media_timeline_locked()
        self._dispose_control_on_ui()

    def destroy_host_window(self) -> None:
        """Close the main native pywebview window during /api/shutdown exit."""
        win = self._window
        if win is None:
            return
        try:
            win.destroy()
        except Exception:
            pass

    def shutdown(self, timeout: float = 2.0) -> bool:
        self._closing = True
        self._cancel_mute_fallback()
        self._cancel_meta_refresh()
        with self._lock:
            self._state["playing_audio"] = False
            self._state["browser_pid"] = 0
            self._state["ready"] = False
            self._state["visible"] = False
            self._reset_media_timeline_locked()
        stopped = self._loopback.stop(timeout=timeout, permanent=True)
        if not self._disposed:
            try:
                self._run_on_ui(self._dispose_control_on_ui, wait=True, timeout=min(1.0, max(0.2, timeout)))
            except Exception:
                pass
            finally:
                self._disposed = True
        return stopped
