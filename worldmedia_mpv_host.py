"""Embedded mpv video surface for the native WinForms window.

The host owns a borderless black child Panel. Its HWND is the ``--wid`` mpv
draws into. The panel follows the video dock and yields to the native Browser
control, menus, modals, and Settings.

Headless and plain-browser sessions have no WinForms form. ``embedded_supported``
is then false and playback routes fail cleanly instead of opening a window.

Media paths are never taken from an HTTP body. ``load_computer_file`` resolves
a Computer library id, checks the folder, and only then asks mpv to open that
file plus sidecar subtitles discovered inside the same folder.
"""
from __future__ import annotations

import json
import math
import re
import threading
import time
from http import HTTPStatus
from pathlib import Path

from worldmedia_computer import _disk_path
from worldmedia_computer_library import VIDEO_EXTENSIONS
from worldmedia_computer_subtitles import sidecar_subtitles
from worldmedia_loopback import ProcessAudioLoopback
from worldmedia_mpv import mpv_picture_properties
from worldmedia_mpv_player import (
    MAX_SUBTITLES,
    SUBTITLE_SUFFIXES,
    MpvPlayer,
    MpvPlayerError,
    validate_local_file,
)
from worldmedia_security import ApiError


_ITEM_ID = re.compile(r"[0-9a-fA-F]{24}\Z")
_MAX_CSS_PIXELS = 100_000.0
_MIN_DPR = 0.5
_MAX_DPR = 4.0
_MIN_VISIBLE_CSS = 2.0
_PLAYER_CONFLICT = {"MPV_MISSING", "MPV_SPAWN_FAILED", "NOT_RUNNING"}
_CONTROL_FIELDS = {
    "play": frozenset(),
    "pause": frozenset(),
    "toggle_pause": frozenset(),
    "stop": frozenset(),
    "seek": frozenset({"seconds"}),
    "picture": frozenset({"picture"}),
    "volume": frozenset({"value"}),
    "mute": frozenset({"muted"}),
    "flip_h": frozenset({"flipped"}),
    "speed": frozenset({"speed"}),
    "audio_track": frozenset({"id"}),
    "sub_track": frozenset({"id"}),
    "keep_awake": frozenset({"enabled"}),
    "bounds": frozenset({"left", "top", "width", "height", "dpr", "visible", "viewport_w", "viewport_h",
                         "controls_w", "controls_h", "corner_radius"}),
}


def create_video_panel():
    """Borderless black WinForms panel. Imported only when a native form exists."""

    import clr

    clr.AddReference("System.Windows.Forms")
    clr.AddReference("System.Drawing")
    from System.Drawing import Color
    from System.Windows.Forms import BorderStyle, Panel

    panel = Panel()
    panel.BackColor = Color.Black
    # BorderStyle.None is a Python keyword, so the enum member is looked up by name.
    panel.BorderStyle = getattr(BorderStyle, "None")
    panel.Visible = False
    panel.TabStop = False
    return panel


def _pixel_edge(value: float) -> int:
    return math.floor(value + 0.5)


def scale_css_rect(
    left: float,
    top: float,
    width: float,
    height: float,
    dpr: float,
    client_w: int | None,
    client_h: int | None,
    viewport_w=None, viewport_h=None,
) -> tuple[int, int, int, int]:
    """Convert CSS pixels to WinForms client pixels.

    Under PerMonitorV2 the form client is in physical pixels. ``dpr`` is the
    same scale the browser host derives from ``ClientSize / viewport``: one
    CSS pixel becomes ``dpr`` physical pixels, then the rect is clamped inside
    the client area.
    """

    sx = client_w / viewport_w if client_w and viewport_w else dpr
    sy = client_h / viewport_h if client_h and viewport_h else dpr
    if viewport_w and viewport_h and client_w is not None and client_h is not None:
        # Snap both edges to the nearest device pixel. Always rounding inward
        # leaves a seam at fractional DPI, even for a full-screen surface.
        x = max(0, _pixel_edge(left * sx))
        y = max(0, _pixel_edge(top * sy))
        right = min(client_w, _pixel_edge((left + width) * sx))
        bottom = min(client_h, _pixel_edge((top + height) * sy))
        return x, y, max(0, right - x), max(0, bottom - y)
    px_x = max(0, _pixel_edge(left * sx))
    px_y = max(0, _pixel_edge(top * sy))
    px_w = max(1, _pixel_edge((left + width) * sx) - _pixel_edge(left * sx))
    px_h = max(1, _pixel_edge((top + height) * sy) - _pixel_edge(top * sy))
    if client_w is not None and client_h is not None:
        px_w = max(1, min(int(client_w) - px_x, px_w))
        px_h = max(1, min(int(client_h) - px_y, px_h))
    return px_x, px_y, px_w, px_h


def _set_panel_region(panel, width, height, controls_w, controls_h, corner_radius=0):
    """Clip the native picture inside the frame and expose the WebView2 buttons."""
    diameter = min(2 * corner_radius, width, height)
    if diameter <= 0 and (not controls_w or not controls_h):
        panel.Region = None
        return
    from System import Object
    from System.Drawing import Rectangle, Region

    region = None
    assigning = False
    assigned = False
    try:
        if diameter > 0:
            from System.Drawing.Drawing2D import GraphicsPath

            path = GraphicsPath()
            try:
                # A window region uses exclusive right and bottom edges.
                # End the arcs at width and height to include the last pixels.
                right, bottom = width - diameter, height - diameter
                path.AddArc(0, 0, diameter, diameter, 180, 90)
                path.AddArc(right, 0, diameter, diameter, 270, 90)
                path.AddArc(right, bottom, diameter, diameter, 0, 90)
                path.AddArc(0, bottom, diameter, diameter, 90, 90)
                path.CloseFigure()
                region = Region(path)
            finally:
                path.Dispose()
        else:
            region = Region(Rectangle(0, 0, width, height))
        if controls_w and controls_h:
            region.Exclude(Rectangle(width - controls_w, 0, controls_w, controls_h))
        assigning = True
        panel.Region = region  # WinForms disposes the previous region on assignment.
        assigned = True
    finally:
        if region is not None and not assigned:
            # WinForms can take ownership before a native update or event fails.
            if assigning and Object.ReferenceEquals(panel.Region, region):
                panel.Region = None
            else:
                region.Dispose()


def _client_pixels(form) -> tuple[int, int] | None:
    client = getattr(form, "ClientSize", None)
    if client is None:
        return None
    try:
        width = int(client.Width)
        height = int(client.Height)
    except (TypeError, ValueError, AttributeError):
        return None
    if width < 1 or height < 1:
        return None
    return width, height


def _assign_bounds(panel, x: int, y: int, width: int, height: int) -> None:
    try:
        from System.Drawing import Rectangle

        panel.Bounds = Rectangle(int(x), int(y), int(width), int(height))
        return
    except Exception:
        panel.Bounds = (int(x), int(y), int(width), int(height))


def _finite(value: object, message: str, code: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ApiError(HTTPStatus.BAD_REQUEST, code, message)
    try:
        number = float(value)
    except OverflowError as error:
        raise ApiError(HTTPStatus.BAD_REQUEST, code, message) from error
    if not math.isfinite(number):
        raise ApiError(HTTPStatus.BAD_REQUEST, code, message)
    return number


def _bounds_number(value: object, label: str) -> float:
    number = _finite(value, f"{label} is invalid.", "INVALID_BOUNDS")
    if abs(number) > _MAX_CSS_PIXELS:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOUNDS", f"{label} is invalid.")
    return number


def _require_track(value: object, *, allow_off: bool):
    if allow_off and value is False:
        return False
    if isinstance(value, str):
        text = value.strip()
        if allow_off and text.lower() == "no":
            return "no"
        if re.fullmatch(r"[0-9]{1,10}", text):
            value = int(text)
    if type(value) is not int or not 0 < value <= 0x7fffffff:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Track id is invalid.")
    return value


class MpvVideoHost:
    """Child-panel HWND host plus the authenticated playback commands."""

    def __init__(self, mpv_manager, player: MpvPlayer | None = None, panel_factory=None,
                 loopback: ProcessAudioLoopback | None = None) -> None:
        self._manager = mpv_manager
        self._player = player if player is not None else MpvPlayer(
            executable_provider=mpv_manager.mpv_executable, on_state_change=self._on_player_state,
            on_video_wheel=self._on_video_wheel,
        )
        self._loopback = loopback if loopback is not None else ProcessAudioLoopback()
        self._loopback_pid = 0
        self._panel_factory = panel_factory or create_video_panel
        self.operation_lock = threading.RLock()
        self._lock = threading.RLock()
        self._active_client: str | None = None
        self._active_epoch = 0
        self._active_seq = 0
        self._retired_clients: set[str] = set()
        self._command_token = object()
        self._window = None
        self._form = None
        self._panel = None
        self._wid: int | None = None
        self._visible = False
        self._want_visible = False
        self._accept_updates = True
        self._suspended_for_minimize = False
        self._browser_visible = False
        self._last_css = None
        self._panel_region = None
        self._item_id: str | None = None
        self._click_seq = 0
        self._dblclick_seq = 0
        self._click_token = 0
        self._click_timer: threading.Timer | None = None
        self._double_click_seconds = 0.5
        self._native_fullscreen_seq = None
        self._shown_hooked = False
        self._closing = False
        self._disposed = False

    @property
    def embedded_supported(self) -> bool:
        with self._lock:
            panel = self._panel
            form = self._form
            wid = self._wid
            closed = self._disposed or self._closing
        if closed or panel is None or form is None or not isinstance(wid, int) or wid <= 0:
            return False
        try:
            if getattr(form, "IsDisposed", False) or getattr(form, "Disposing", False):
                return False
            if getattr(panel, "IsDisposed", False):
                return False
        except Exception:
            return False
        return True

    def attach(self, window) -> None:
        """Remember the pywebview window and create the panel when its form exists.

        ``create_window`` returns before the WinForms form exists, so a failed
        first attempt is normal. The shown event and the next playback request
        create the panel on the UI thread once the form is alive.
        """

        self._window = window
        if not self._shown_hooked:
            shown = getattr(getattr(window, "events", None), "shown", None)
            if shown is not None:
                try:
                    shown += self._on_window_shown
                    self._shown_hooked = True
                except Exception:
                    pass
        try:
            self.ensure_panel()
        except Exception:
            return

    def _on_window_shown(self, *_args) -> None:
        try:
            self.ensure_panel()
        except Exception:
            return

    def ensure_panel(self) -> bool:
        if self.embedded_supported:
            return True
        with self._lock:
            if self._disposed or self._closing:
                return False
        try:
            self._run_on_ui(self._create_panel_on_ui, wait=True, timeout=5.0)
        except Exception:
            return False
        return self.embedded_supported

    def set_bounds(
        self,
        left: object,
        top: object,
        width: object,
        height: object,
        *,
        dpr: object = 1.0,
        visible: object = True,
        viewport_w=None, viewport_h=None,
        controls_w=0, controls_h=0, corner_radius=0.0,
    ) -> dict:
        parsed = self._validate_bounds(left, top, width, height, dpr, visible, viewport_w, viewport_h,
                                       controls_w, controls_h, corner_radius)
        if parsed[5]:
            self.ensure_panel()
            if not self.embedded_supported:
                raise ApiError(
                    HTTPStatus.CONFLICT,
                    "MPV_HOST_UNAVAILABLE",
                    "Embedded mpv is only available in the desktop window.",
                )
        self._ui(lambda: self._apply_bounds_on_ui(*parsed))
        return self.status()

    def current_load_gen(self) -> int:
        return self._player.current_load_gen()

    def _retire_client_locked(self, client_id: str) -> None:
        if len(self._retired_clients) >= 64:
            self._retired_clients.pop()
        self._retired_clients.add(client_id)

    def _is_command_seq_stale_locked(self, client_id: str | None, seq: int | None) -> bool:
        if client_id is not None and client_id != self._active_client:
            return client_id in self._retired_clients or int(client_id.partition("-")[0]) < self._active_epoch
        return seq is not None and seq <= self._active_seq

    def _claim_command_seq_locked(self, client_id: str | None, seq: int | None) -> bool:
        if self._is_command_seq_stale_locked(client_id, seq):
            return False
        if client_id is not None and client_id != self._active_client:
            epoch = int(client_id.partition("-")[0])
            if self._active_client is not None:
                self._retire_client_locked(self._active_client)
            self._active_client = client_id
            self._active_epoch = epoch
            self._active_seq = seq or 0
        elif seq is not None:
            self._active_seq = seq
        # Identity also distinguishes successive commands with omitted headers.
        self._command_token = object()
        return True

    def cancel_load(self, seq: int | None = None, *, client_id: str | None = None) -> object | None:
        with self._lock:
            if not self._claim_command_seq_locked(client_id, seq):
                return None
            self._player.cancel_load()
            self._accept_updates = False
            self._stop_loopback_locked()
            return self._command_token

    def load_computer_file(
        self,
        computer_folders,
        item_id: object,
        *,
        load_gen: int | None = None,
        client_id: str | None = None,
        seq: int | None = None,
        start_seconds: object = 0.0,
        paused: object = False,
        volume: object = None,
        muted: object = None,
        flip_h: bool | None = None,
        picture: object = None,
        keep_awake: object = None,
        bounds: object = None,
    ) -> dict:
        with self._lock:
            if self._closing or self._disposed:
                raise ApiError(HTTPStatus.CONFLICT, "MPV_HOST_UNAVAILABLE", "The video window is closing.")
            # Only unsequenced callers depend on arrival order before operation_lock.
            # A newer sequence can legitimately overtake a waiting stop.
            if seq is None and load_gen is not None and load_gen != self.current_load_gen():
                return {"active": False, "playing": False, "cancelled": True}
            if self._is_command_seq_stale_locked(client_id, seq):
                return {"active": False, "playing": False, "cancelled": True}
            load_gen = self.current_load_gen()

        parsed_bounds = None
        if bounds is not None:
            parsed_bounds = self._parse_bounds_mapping(bounds)
        start = _finite(start_seconds, "Start position is invalid.", "INVALID_ARGUMENT")
        if start < 0:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Start position is invalid.")
        if not isinstance(paused, bool):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Pause flag is invalid.")
        volume_value = None if volume is None else self._volume_value(volume)
        muted_value = None if muted is None else self._mute_value(muted)
        if flip_h is not None and not isinstance(flip_h, bool):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Flip flag is invalid.")
        if keep_awake is not None and not isinstance(keep_awake, bool):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Keep-awake flag is invalid.")
        self._validate_picture(picture)
        entry_id, media, subtitles = self._resolve_video(computer_folders, item_id)
        self._require_executable()
        self.ensure_panel()
        if not self.embedded_supported:
            raise ApiError(
                HTTPStatus.CONFLICT,
                "MPV_HOST_UNAVAILABLE",
                "Embedded mpv is only available in the desktop window.",
            )
        with self._lock:
            wid = self._wid
            if not wid or self._closing or self._disposed:
                raise ApiError(HTTPStatus.CONFLICT, "MPV_HOST_UNAVAILABLE", "The video window is closing.")
            # Validation must not supersede a stop waiting for operation_lock.
            if seq is None and load_gen != self.current_load_gen():
                return {"active": False, "playing": False, "cancelled": True}
            if not self._claim_command_seq_locked(client_id, seq):
                return {"active": False, "playing": False, "cancelled": True}
            load_token = self._command_token
            load_gen = self.current_load_gen()

        def cancelled():
            with self._lock:
                return (self._closing or self._disposed or load_token is not self._command_token
                        or load_gen != self.current_load_gen())

        cancelled_status = {"active": False, "playing": False, "cancelled": True}
        self._cancel_click_timer()
        self._hide_playback()
        if cancelled():
            return cancelled_status
        self._call_player(lambda: self._player.ensure_started(wid=wid, cancelled=cancelled))
        if cancelled():
            return cancelled_status
        self._call_player(lambda: self._player.load(
            media,
            load_gen=load_gen,
            cancelled=cancelled,
            start_seconds=start,
            paused=paused,
            volume=volume_value,
            muted=muted_value,
            flip_h=flip_h,
            picture=picture,
            keep_awake=keep_awake,
            external_subtitles=subtitles,
        ))
        with self._lock:
            if cancelled():
                return cancelled_status
            self._item_id = entry_id
            self._accept_updates = not self._closing
        if parsed_bounds is not None:
            self._ui(lambda: self._apply_bounds_on_ui(*parsed_bounds))
        return self.status()

    def control(self, action: object, *, stop_token: object | None = None, **params) -> dict:
        if not isinstance(action, str):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_MPV_ACTION", "Unknown mpv action.")
        name = action.strip().lower()
        allowed = _CONTROL_FIELDS.get(name)
        if allowed is None:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_MPV_ACTION", "Unknown mpv action.")
        if set(params) - allowed:
            raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "mpv control contains unsupported fields.")
        if name == "play":
            self._call_player(self._player.play)
        elif name == "pause":
            self._call_player(self._player.pause)
        elif name == "toggle_pause":
            self._toggle_playback()
        elif name == "stop":
            with self._lock:
                # Another load may have won operation_lock after we cancelled.
                if stop_token is not None and stop_token is not self._command_token:
                    return self.status()
            self._cancel_click_timer()
            self._hide_playback()
            try:
                try:
                    self._player.stop()
                except MpvPlayerError as error:
                    if error.code != "NOT_RUNNING":
                        raise
            finally:
                with self._lock:
                    self._item_id = None
        elif name == "seek":
            if "seconds" not in params:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Seek position is invalid.")
            seconds = _finite(params["seconds"], "Seek position is invalid.", "INVALID_ARGUMENT")
            if seconds < 0:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Seek position is invalid.")
            self._call_player(lambda: self._player.seek(seconds))
        elif name == "flip_h":
            if not isinstance(params.get("flipped"), bool):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Flip flag is invalid.")
            self._call_player(lambda: self._player.set_flip_h(params["flipped"]))
        elif name == "picture":
            if not isinstance(params.get("picture"), dict):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Picture settings are invalid.")
            self._validate_picture(params["picture"])
            self._call_player(lambda: self._player.set_picture(params["picture"]))
        elif name == "volume":
            if "value" not in params:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Volume is invalid.")
            value = self._volume_value(params["value"])
            self._call_player(lambda: self._player.set_volume(value))
        elif name == "mute":
            if "muted" not in params:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Mute flag is invalid.")
            muted = self._mute_value(params["muted"])
            self._call_player(lambda: self._player.set_mute(muted))
        elif name == "speed":
            if "speed" not in params:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Speed is invalid.")
            speed = _finite(params["speed"], "Speed is invalid.", "INVALID_ARGUMENT")
            if speed < 0.25 or speed > 4.0:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Speed is invalid.")
            self._call_player(lambda: self._player.set_speed(speed))
        elif name == "audio_track":
            if "id" not in params:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Track id is invalid.")
            track_id = _require_track(params["id"], allow_off=False)
            self._call_player(lambda: self._player.set_audio_track(track_id))
        elif name == "sub_track":
            if "id" not in params:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Track id is invalid.")
            track_id = _require_track(params["id"], allow_off=True)
            self._call_player(lambda: self._player.set_subtitle_track(track_id))
        elif name == "keep_awake":
            if "enabled" not in params or not isinstance(params["enabled"], bool):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Keep-awake flag is invalid.")
            enabled = params["enabled"]
            self._call_player(lambda: self._player.set_keep_awake(enabled))
        else:
            return self._control_bounds(params)
        return self.status()

    @staticmethod
    def _audio_pid(state: dict) -> int:
        pid = state.get("pid")
        if (not state.get("running") or not state.get("active") or not state.get("playing")
                or state.get("paused") or state.get("eof") or state.get("muted") or (state.get("volume") or 0) <= 0
                or type(pid) is not int or pid <= 0):
            return 0
        return pid

    def _stop_loopback_locked(self) -> None:
        if self._loopback_pid:
            self._loopback_pid = 0
            self._loopback.request_stop()

    def _player_state_locked(self) -> dict:
        try:
            return self._player.state()
        except Exception:
            return {"running": False, "error": "mpv status is unavailable."}

    def _on_player_state(self, state: dict) -> None:
        # Native clicks, EOF and IPC disconnects can arrive between HTTP polls.
        if not self._audio_pid(state):
            with self._lock:
                # A queued notification can belong to an earlier load.
                if self._loopback_pid and not self._audio_pid(self._player_state_locked()):
                    self._stop_loopback_locked()

    def audio_pcm_packet(self, since_seq: int | None = None) -> bytes | None:
        # Serialize activation with stop/close so a late poll cannot restart capture.
        with self._lock:
            if self._closing or self._disposed or not self._accept_updates or not self._loopback.available:
                return None
            pid = self._audio_pid(self._player_state_locked())
            if not pid:
                self._stop_loopback_locked()
                return None
            if pid != self._loopback_pid:
                self._loopback.set_target_pid(pid, wait=False)
                self._loopback_pid = pid
            return self._loopback.encode_binary_packet(pid=pid, since_seq=-1 if since_seq is None else since_seq)

    def status(self) -> dict:
        with self._lock:
            data = dict(self._player_state_locked())
            if self._loopback_pid and not self._audio_pid(data):
                self._stop_loopback_locked()
            item_id = self._item_id
            visible = self._visible
            dblclick_seq = self._dblclick_seq
            click_seq = self._click_seq
            native_fullscreen_seq = self._native_fullscreen_seq
        embedded = bool(self.embedded_supported)
        data["embedded_supported"] = embedded
        data["loopback_available"] = bool(self._loopback.available)
        data["visible"] = bool(visible) and embedded
        data["item_id"] = item_id
        data["dblclick_seq"] = dblclick_seq
        data["click_seq"] = click_seq
        data["native_fullscreen_seq"] = native_fullscreen_seq
        return data

    def _on_form_resize(self, form, _event) -> None:
        # pywebview dispatches window events on separate threads and only
        # emits restored for Normal. Observe both return paths in UI order.
        with self._lock:
            if self._closing or form != self._form or form.Disposing or form.IsDisposed:
                return
            self._set_minimized_on_ui(str(form.WindowState) == "Minimized")

    def _on_form_closing(self, form, event) -> None:
        if not event.Cancel and form == self._form:
            self.begin_close_on_ui()

    def _on_form_disposed(self, form, _event) -> None:
        if form == self._form:
            self.begin_close_on_ui()

    def hide_for_minimize(self) -> None:
        """Hide the native surface while the desktop window is minimized."""

        self._ui(lambda: self._set_minimized_on_ui(True))

    def restore_after_minimize(self) -> None:
        self._ui(lambda: self._set_minimized_on_ui(False))

    def _set_minimized_on_ui(self, minimized: bool) -> None:
        with self._lock:
            if self._closing or minimized == self._suspended_for_minimize:
                return
            self._suspended_for_minimize = minimized
            if minimized:
                self._hide_panel_on_ui()
            else:
                self._restore_bounds_on_ui()

    def set_browser_visible_on_ui(self, visible: bool) -> None:
        """Give the Browser HWND priority on the shared WinForms UI thread."""
        with self._lock:
            if self._closing or visible == self._browser_visible:
                return
            self._browser_visible = visible
            if visible:
                self._hide_panel_on_ui()
            else:
                self._restore_bounds_on_ui()

    def _restore_bounds_on_ui(self) -> None:
        with self._lock:
            if self._want_visible and self._last_css is not None:
                self._apply_bounds_on_ui(*self._last_css)

    def release_player(self) -> None:
        """Quit mpv.exe before a managed install is deleted, and hide the panel."""

        self._cancel_click_timer()
        self._hide_playback()
        self._player.cancel_load()
        if not self._shutdown_player(restarting=True):
            raise ApiError(HTTPStatus.CONFLICT, "MPV_EXIT_TIMEOUT", "mpv did not exit.")
        with self._lock:
            self._item_id = None

    def begin_close_on_ui(self) -> None:
        """Hide and dispose the panel from the WinForms close event.

        The mpv process is stopped on a background thread so the UI thread
        does not wait on the pipe. ``shutdown`` joins that work later.
        """

        with self._lock:
            start_shutdown = not self._closing
            self._closing = True
            self._command_token = object()
            if start_shutdown:
                self._interrupt_player()
            self._loopback.close_async()
            self._want_visible = False
            self._suspended_for_minimize = False
        self._cancel_click_timer()
        try:
            invoke_required = False
            form = self._form if self._form is not None else self._get_form()
            if form is not None:
                invoke_required = bool(getattr(form, "InvokeRequired", False))
        except Exception:
            invoke_required = False
            form = None
        if invoke_required:
            try:
                self._begin_invoke(form, self._dispose_panel_on_ui)
            except Exception:
                pass  # Form disposal owns the remaining child controls.
        else:
            self._dispose_panel_on_ui()
        if start_shutdown:
            threading.Thread(target=self._shutdown_player, name="worldmedia-mpv-close", daemon=True).start()

    def shutdown(self, timeout: float = 2.0) -> bool:
        """Stop mpv and dispose the panel. Safe to call more than once."""

        timeout = max(0.0, float(timeout))
        deadline = time.monotonic() + timeout
        # Closing is one-way. Publish it even if a stalled command owns the
        # host lock for the entire shutdown budget.
        self._closing = True
        self._command_token = object()
        self._interrupt_player()
        capture_stopped = self._loopback.stop(timeout=timeout, permanent=True)
        if not self._lock.acquire(timeout=max(0.0, deadline - time.monotonic())):
            return self._force_shutdown()
        try:
            self._want_visible = False
            self._cancel_click_timer()
        finally:
            self._lock.release()
        if self._shown_hooked:
            try:
                self._window.events.shown -= self._on_window_shown
            except Exception:
                pass  # The window may already have torn down its events.
            self._shown_hooked = False
        detached = True
        ui_timeout = min(1.0, max(0.0, deadline - time.monotonic()))
        form = self._get_form()
        if form is not None:
            try:
                self._run_on_ui(self._dispose_panel_on_ui, wait=True, timeout=ui_timeout)
            except Exception:
                detached = False
                try:
                    self._begin_invoke(form, self._dispose_panel_on_ui)
                except Exception:
                    pass  # The form's close/dispose hooks still own cleanup.
        stopped = self._shutdown_player(deadline)
        if not self._lock.acquire(timeout=max(0.0, deadline - time.monotonic())):
            return False
        try:
            self._disposed = True
            self._window = None
            self._item_id = None
            self._visible = False
        finally:
            self._lock.release()
        return stopped and detached and capture_stopped

    def _control_bounds(self, params: dict) -> dict:
        required = {"left", "top", "width", "height"}
        if not required.issubset(params):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOUNDS", "Bounds are invalid.")
        return self.set_bounds(
            params["left"],
            params["top"],
            params["width"],
            params["height"],
            dpr=params.get("dpr", 1.0),
            visible=params.get("visible", True),
            viewport_w=params.get("viewport_w"), viewport_h=params.get("viewport_h"),
            controls_w=params.get("controls_w", 0), controls_h=params.get("controls_h", 0),
            corner_radius=params.get("corner_radius", 0.0),
        )

    def _parse_bounds_mapping(self, bounds: object) -> tuple:
        if not isinstance(bounds, dict):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOUNDS", "Bounds are invalid.")
        allowed = _CONTROL_FIELDS["bounds"]
        if set(bounds) - allowed or not {"left", "top", "width", "height"}.issubset(bounds):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOUNDS", "Bounds are invalid.")
        return self._validate_bounds(
            bounds["left"],
            bounds["top"],
            bounds["width"],
            bounds["height"],
            bounds.get("dpr", 1.0),
            bounds.get("visible", True), bounds.get("viewport_w"), bounds.get("viewport_h"),
            bounds.get("controls_w", 0), bounds.get("controls_h", 0), bounds.get("corner_radius", 0.0),
        )

    def _validate_bounds(
        self,
        left: object,
        top: object,
        width: object,
        height: object,
        dpr: object,
        visible: object,
        viewport_w=None, viewport_h=None,
        controls_w=0, controls_h=0, corner_radius=0.0,
    ) -> tuple:
        if not isinstance(visible, bool):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOUNDS", "Visibility is invalid.")
        css_left = _bounds_number(left, "Left")
        css_top = _bounds_number(top, "Top")
        css_width = _bounds_number(width, "Width")
        css_height = _bounds_number(height, "Height")
        css_dpr = _bounds_number(dpr, "Display scale")
        if css_width < 0 or css_height < 0 or css_dpr < _MIN_DPR or css_dpr > _MAX_DPR:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOUNDS", "Bounds are invalid.")
        want_visible = visible and css_width >= _MIN_VISIBLE_CSS and css_height >= _MIN_VISIBLE_CSS
        if viewport_w is not None or viewport_h is not None:
            viewport_w = _bounds_number(viewport_w, "Viewport width")
            viewport_h = _bounds_number(viewport_h, "Viewport height")
            if min(viewport_w, viewport_h) < 1:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOUNDS", "Viewport is invalid.")
        radius = _bounds_number(corner_radius, "Corner radius")
        if not 0 <= radius <= 500:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOUNDS", "Corner radius is invalid.")
        cw = _bounds_number(controls_w, "Controls width")
        ch = _bounds_number(controls_h, "Controls height")
        if (min(cw, ch) < 0 or bool(cw) != bool(ch) or cw > css_width or ch > css_height
                or (cw and cw == css_width and ch == css_height)):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOUNDS", "Controls are invalid.")
        return (css_left, css_top, css_width, css_height, css_dpr, want_visible, viewport_w, viewport_h,
                cw, ch, radius)

    def _resolve_video(self, computer_folders, item_id: object) -> tuple[str, Path, list[str]]:
        if not isinstance(item_id, str) or not _ITEM_ID.fullmatch(item_id):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_ITEM", "Choose a library video.")
        library = getattr(computer_folders, "library", None)
        lookup = getattr(library, "entry_with_folder", None)
        if not callable(lookup):
            raise ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_ENTRY_NOT_FOUND", "That file is not in the library.")
        try:
            found = lookup(item_id)
        except OSError as error:
            raise ApiError(
                HTTPStatus.SERVICE_UNAVAILABLE,
                "COMPUTER_LIBRARY_UNAVAILABLE",
                "The library index could not be opened.",
                retryable=True,
            ) from error
        if not found or not isinstance(found, tuple) or len(found) != 2:
            raise ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_ENTRY_NOT_FOUND", "That file is not in the library.")
        entry, folder = found
        if not isinstance(entry, dict) or not isinstance(folder, dict):
            raise ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_ENTRY_NOT_FOUND", "That file is not in the library.")
        if not self._is_video_entry(entry):
            raise ApiError(HTTPStatus.BAD_REQUEST, "MPV_NOT_VIDEO", "That file is not a video.")
        connected = computer_folders.connected_root(folder)
        if connected is None:
            raise ApiError(HTTPStatus.CONFLICT, "COMPUTER_FOLDER_OFFLINE", "That folder is not connected.")
        rel = entry.get("rel")
        if not isinstance(rel, str) or not rel:
            raise ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_FILE_GONE", "That file is no longer there.")
        raw = computer_folders.allowed_path(folder, rel)
        if not isinstance(raw, str) or not raw:
            raise ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_FILE_GONE", "That file is no longer there.")
        try:
            media = validate_local_file(_disk_path(raw))
        except (MpvPlayerError, ValueError) as error:
            raise ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_FILE_GONE", "That file is no longer there.") from error
        root = Path(_disk_path(connected)).resolve()
        if not media.is_relative_to(root):
            raise ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_FILE_GONE", "That file is outside its folder.")
        if media.suffix.casefold().lstrip(".") not in VIDEO_EXTENSIONS:
            raise ApiError(HTTPStatus.BAD_REQUEST, "MPV_NOT_VIDEO", "That file is not a video.")
        return str(entry.get("id") or item_id).lower(), media, self._sidecar_paths(computer_folders, folder, entry, media, root)

    def _is_video_entry(self, entry: dict) -> bool:
        if entry.get("kind") != "video":
            return False
        ext = entry.get("ext")
        if not isinstance(ext, str) or not ext:
            rel = entry.get("rel")
            ext = Path(rel).suffix.lstrip(".") if isinstance(rel, str) else ""
        return ext.casefold().lstrip(".") in VIDEO_EXTENSIONS

    def _sidecar_paths(self, computer_folders, folder: dict, entry: dict, media: Path, root: Path) -> list[str]:
        try:
            tracks = sidecar_subtitles(computer_folders, folder, entry, str(media))
        except OSError:
            return []
        found: list[str] = []
        seen: set[str] = set()
        for track in tracks or ():
            rel = getattr(track, "rel", None)
            if not isinstance(rel, str) or not rel:
                continue
            checked = computer_folders.allowed_path(folder, rel)
            if not isinstance(checked, str) or not checked:
                continue
            try:
                resolved = validate_local_file(_disk_path(checked), suffixes=SUBTITLE_SUFFIXES)
            except (MpvPlayerError, ValueError):
                continue
            if not resolved.is_relative_to(root):
                continue
            text = str(resolved)
            key = text.casefold()
            if key in seen:
                continue
            seen.add(key)
            found.append(text)
            if len(found) >= MAX_SUBTITLES:
                break
        return found

    def _require_executable(self) -> None:
        executable = None
        try:
            executable = self._manager.mpv_executable()
        except Exception as error:
            raise ApiError(
                HTTPStatus.CONFLICT,
                "MPV_NOT_INSTALLED",
                "mpv is not installed.",
                retryable=True,
            ) from error
        if executable is None:
            raise ApiError(
                HTTPStatus.CONFLICT,
                "MPV_NOT_INSTALLED",
                "mpv is not installed.",
                retryable=True,
            )

    def _volume_value(self, value: object) -> float:
        number = _finite(value, "Volume is invalid.", "INVALID_ARGUMENT")
        if number < 0 or number > 100:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Volume is invalid.")
        return number

    def _mute_value(self, value: object) -> bool:
        if not isinstance(value, bool):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Mute flag is invalid.")
        return value

    def _toggle_playback(self) -> None:
        try:
            state = self._player.state()
        except Exception:
            state = {}
        if state.get("playing"):
            self._call_player(self._player.pause)
        elif state.get("paused"):
            self._call_player(self._player.play)

    def _hide_playback(self) -> None:
        with self._lock:
            self._stop_loopback_locked()
            self._accept_updates = False
            self._want_visible = False
            self._last_css = None
        if self._get_form() is None:
            with self._lock:
                self._visible = False
            return
        try:
            self._ui(self._hide_panel_on_ui)
        except ApiError:
            pass  # A closing form disposes its children.

    @staticmethod
    def _validate_picture(picture: object) -> None:
        try:
            mpv_picture_properties(picture)
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Picture settings are invalid.") from error

    def _call_player(self, fn) -> None:
        try:
            fn()
        except MpvPlayerError as error:
            status = HTTPStatus.CONFLICT if error.code in _PLAYER_CONFLICT else HTTPStatus.BAD_REQUEST
            raise ApiError(status, error.code, str(error)) from error

    def _interrupt_player(self) -> None:
        try:
            interrupt = getattr(self._player, "interrupt_shutdown", None) or self._player.cancel_load
            interrupt()
        except Exception:
            self._force_shutdown()

    def _force_shutdown(self) -> bool:
        try:
            self._player.force_shutdown()
        except Exception:
            pass
        return False

    def _shutdown_player(self, deadline: float | None = None, *, restarting: bool = False) -> bool:
        try:
            if deadline is None:
                deadline = time.monotonic() + 2.0
            if not self.operation_lock.acquire(timeout=max(0.0, deadline - time.monotonic())):
                return self._force_shutdown()
            try:
                shutdown_until = getattr(self._player, "shutdown_until", None)
                if shutdown_until is not None:
                    return shutdown_until(deadline, restarting=restarting)
                self._player.shutdown()
                return True
            finally:
                self.operation_lock.release()
        except Exception:
            return self._force_shutdown()

    def _cancel_click_timer(self) -> None:
        with self._lock:
            self._click_token += 1
            timer = self._click_timer
            self._click_timer = None
        if timer is not None:
            timer.cancel()

    def _on_video_wheel(self, delta: int) -> None:
        # The child HWND lives in mpv.exe, outside the WinForms message
        # pump. mpv consumes that wheel message and reports it over IPC.
        panel = self._panel
        if panel is not None and not self._closing:
            self._run_on_ui(lambda: self._forward_wheel(panel, delta))

    def _on_mouse_wheel(self, sender, args) -> None:
        try:
            from System.Windows.Forms import Control, Keys

            if int(Control.ModifierKeys) & int(Keys.Control):
                return  # Leave zoom gestures out of the partial-notch accumulator.
        except (ImportError, AttributeError, TypeError, ValueError):
            pass  # Headless hosts may have no WinForms keyboard state.
        try:
            delta = int(args.Delta)
        except (AttributeError, TypeError, ValueError, OverflowError):
            return
        self._forward_wheel(sender, delta)

    def _forward_wheel(self, panel, delta: int) -> None:
        # A child IPC event can reach the UI after the dock was hidden.
        if self._closing or self._disposed or not self._visible or panel != self._panel:
            return
        # Accumulate fractional notches from high-resolution wheels.
        total = self._wheel_remainder + max(-1200, min(1200, delta))
        steps = int(total / 120)
        self._wheel_remainder = total - steps * 120
        if not steps:
            return
        try:
            webview = getattr(self._get_form(), "webview", None)
            if webview is not None and not webview.IsDisposed:
                core = getattr(webview, "CoreWebView2", None)
                if core is not None:
                    core.ExecuteScriptAsync(f"window.__worldMediaVideoWheel?.({steps})")
        except Exception:
            pass  # WebView2 can detach during navigation or shutdown.

    def _on_mouse_down(self, _sender, args) -> None:
        if str(getattr(args, "Button", "Left")) != "Left" or self._closing:
            return
        form = self._get_form()
        webview = getattr(form, "webview", None)
        try:
            if webview is not None and not webview.IsDisposed:
                webview.Focus()
                core = getattr(webview, "CoreWebView2", None)
                if core is not None:
                    core.ExecuteScriptAsync("document.querySelector('#app.is-mpv #video-dock')?.focus({preventScroll:true})")
        except Exception:
            return  # WebView2 can detach while the form is closing.
        clicks = 1
        try:
            raw = getattr(args, "Clicks", 1)
            clicks = int(raw) if raw is not None else 1
        except (TypeError, ValueError):
            clicks = 1
        if clicks >= 2:
            self._cancel_click_timer()
            # Chromium requires user activation for DOM fullscreen. Forward the
            # actual native gesture to the same button used by keyboard users.
            core = getattr(webview, "CoreWebView2", None)
            forwarded = False
            if core is not None:
                try:
                    core.CallDevToolsProtocolMethodAsync("Runtime.evaluate", json.dumps({
                        "expression": "document.querySelector('#app.is-mpv #video-fullscreen-btn')?.click()",
                        "userGesture": True,
                    }))
                    forwarded = True
                except Exception:
                    pass  # Navigation or form disposal can detach the controller.
            with self._lock:
                self._dblclick_seq += 1
                if forwarded:
                    self._native_fullscreen_seq = self._dblclick_seq
            return
        self._arm_single_click()

    def _arm_single_click(self) -> None:
        with self._lock:
            self._click_token += 1
            token = self._click_token
            previous = self._click_timer
            self._click_timer = None
            delay = self._double_click_seconds
        if previous is not None:
            previous.cancel()
        timer = threading.Timer(delay, self._confirm_single_click, args=(token,))
        timer.daemon = True
        with self._lock:
            if token != self._click_token or self._closing or self._disposed:
                return
            self._click_timer = timer
        timer.start()

    def _confirm_single_click(self, token: int) -> None:
        with self.operation_lock:
            with self._lock:
                if token != self._click_token or self._closing or self._disposed:
                    return
                self._click_timer = None
                self._click_seq += 1
            try:
                state = self._player.state()
            except Exception:
                return
            try:
                if state.get("playing"):
                    self._player.pause()
                elif state.get("paused"):
                    self._player.play()
            except Exception:
                return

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

    def _begin_invoke(self, form, fn) -> None:
        try:
            from System import Action

            form.BeginInvoke(Action(fn))
            return
        except Exception:
            pass
        begin = getattr(form, "BeginInvoke", None)
        if begin is None:
            raise RuntimeError("The video window cannot accept UI work.")
        begin(fn)

    def _run_on_ui(self, fn, *, wait: bool = False, timeout: float = 5.0):
        form = self._get_form()
        if form is None:
            return None if wait else False
        try:
            invoke_required = bool(form.InvokeRequired)
        except Exception:
            invoke_required = False
        if not wait:
            try:
                if invoke_required:
                    self._begin_invoke(form, fn)
                else:
                    fn()
                return True
            except Exception:
                return False

        done = threading.Event()
        cancelled = threading.Event()
        box: list = [None, None]

        def wrapped():
            try:
                if not cancelled.is_set() and self._get_form() is form:
                    box[0] = fn()
            except Exception as exc:
                box[1] = exc
            finally:
                done.set()

        try:
            if invoke_required:
                self._begin_invoke(form, wrapped)
            else:
                wrapped()
        except Exception as exc:
            box[1] = exc
            done.set()
        if not done.wait(timeout):
            cancelled.set()
            raise TimeoutError("Timed out waiting for the video window.")
        if box[1] is not None:
            raise box[1]
        return box[0]

    def _ui(self, fn):
        try:
            return self._run_on_ui(fn, wait=True, timeout=5.0)
        except TimeoutError as error:
            raise ApiError(
                HTTPStatus.GATEWAY_TIMEOUT,
                "MPV_HOST_TIMEOUT",
                "The video window did not respond.",
                retryable=True,
            ) from error

    def _create_panel_on_ui(self) -> bool:
        with self._lock:
            if self._disposed or self._closing:
                return False
            if self._panel is not None and self._wid:
                return True
        form = self._get_form()
        if form is None:
            return False
        try:
            panel = self._panel_factory()
        except Exception as exc:
            print(f"[mpv] video host could not attach: {type(exc).__name__}", flush=True)
            return False
        try:
            panel.Visible = False
            panel.TabStop = False
        except Exception:
            pass
        try:
            form.Controls.Add(panel)
            raw = panel.Handle
            handle = raw.ToInt64() if hasattr(raw, "ToInt64") else int(raw)
        except Exception as exc:
            self._drop_panel(form, panel)
            print(f"[mpv] video host could not attach: {type(exc).__name__}", flush=True)
            return False
        if handle <= 0:
            self._drop_panel(form, panel)
            return False
        if self._panel_factory is create_video_panel:
            from System.Windows.Forms import SystemInformation
            self._double_click_seconds = (SystemInformation.DoubleClickTime + 30) / 1000
        with self._lock:
            if self._disposed or self._closing:
                self._drop_panel(form, panel)
                return False
            self._panel = panel
            self._form = form
            self._wid = handle
            self._visible = False
        self._bind_mouse(panel)
        form.Resize += self._on_form_resize
        form.FormClosing += self._on_form_closing
        form.Disposed += self._on_form_disposed
        self._on_form_resize(form, None)
        return True

    def _bind_mouse(self, panel) -> None:
        self._wheel_remainder = 0
        try:
            panel.MouseDown += self._on_mouse_down
        except Exception:
            pass
        try:
            panel.MouseWheel += self._on_mouse_wheel
        except Exception:
            pass

    def _apply_bounds_on_ui(
        self,
        left: float,
        top: float,
        width: float,
        height: float,
        dpr: float,
        visible: bool,
        viewport_w=None, viewport_h=None,
        controls_w=0, controls_h=0, corner_radius=0.0,
    ) -> None:
        with self._lock:
            if self._closing or not self._accept_updates:
                return
            # A mode switch can move the dock without resizing it. HUD-only
            # updates should preserve partial wheel notches.
            previous = self._last_css
            if previous is None or previous[:4] != (left, top, width, height) or previous[5] != visible:
                self._wheel_remainder = 0
            self._last_css = (left, top, width, height, dpr, visible, viewport_w, viewport_h,
                              controls_w, controls_h, corner_radius)
            self._want_visible = visible
            if self._panel is None or not visible or self._suspended_for_minimize or self._browser_visible:
                self._hide_panel_on_ui()
                return
            self._show_panel_on_ui(left, top, width, height, dpr, viewport_w, viewport_h,
                                   controls_w, controls_h, corner_radius)

    def _show_panel_on_ui(self, left, top, width, height, dpr, viewport_w, viewport_h,
                          controls_w, controls_h, corner_radius):
        panel = self._panel
        was_visible = self._visible
        client = _client_pixels(self._form)
        if client is None:
            rect = scale_css_rect(left, top, width, height, dpr, None, None)
        else:
            rect = scale_css_rect(left, top, width, height, dpr, client[0], client[1], viewport_w, viewport_h)
        if not rect[2] or not rect[3]:
            self._hide_panel_on_ui()
            return
        try:
            _assign_bounds(panel, *rect)
            # Snap the button edges in the same coordinate system as the
            # panel. Moving the dock alone usually needs no new window region.
            sx = client[0] / viewport_w if client and viewport_w else dpr
            sy = client[1] / viewport_h if client and viewport_h else dpr
            radius = min(_pixel_edge(corner_radius * min(sx, sy)), rect[2] // 2, rect[3] // 2)
            cw = ch = 0
            if controls_w and controls_h:
                cw = min(rect[2], rect[0] + rect[2] - _pixel_edge((left + width - controls_w) * sx))
                ch = min(rect[3], _pixel_edge((top + controls_h) * sy) - rect[1])
                if cw <= 0 or ch <= 0 or (cw, ch) == rect[2:]:
                    cw = ch = 0
            region = (*rect[2:], cw, ch, radius) if radius or cw else None
            if region != self._panel_region:
                _set_panel_region(panel, *rect[2:], cw, ch, radius)
                self._panel_region = region
            panel.Visible = True
            bring = getattr(panel, "BringToFront", None)
            if bring is not None:
                bring()
        except Exception:
            self._hide_panel_on_ui()
            return
        self._visible = True
        if not was_visible:
            # Include mpv's child HWND even when the restored size is
            # unchanged and no resize would prompt it to repaint.
            try:
                panel.Invalidate(True)
                panel.Update()
            except Exception:
                pass  # A failed repaint request must not hide a visible panel.

    def _hide_panel_on_ui(self) -> None:
        with self._lock:
            self._wheel_remainder = 0
            panel = self._panel
            self._visible = False
        if panel is None:
            return
        try:
            panel.Visible = False
            if self._panel_region is not None:
                _set_panel_region(panel, 0, 0, 0, 0)
                self._panel_region = None
        except Exception:
            return

    def _dispose_panel_on_ui(self) -> None:
        with self._lock:
            panel = self._panel
            form = self._form
            self._form = None
            self._panel = None
            self._panel_region = None
            self._wid = None
            self._visible = False
            self._want_visible = False
            self._last_css = None
        if form is not None:
            try:
                form.Resize -= self._on_form_resize
                form.FormClosing -= self._on_form_closing
                form.Disposed -= self._on_form_disposed
            except Exception:
                pass
        if panel is None:
            return
        try:
            panel.MouseDown -= self._on_mouse_down
        except Exception:
            pass
        try:
            panel.MouseWheel -= self._on_mouse_wheel
        except Exception:
            pass
        if panel.IsDisposed:
            return
        try:
            panel.Visible = False
        except Exception:
            pass
        if form is not None:
            try:
                if not getattr(form, "IsDisposed", False):
                    form.Controls.Remove(panel)
            except Exception:
                pass
        dispose = getattr(panel, "Dispose", None)
        if dispose is not None:
            try:
                dispose()
            except Exception:
                pass
        try:
            panel.IsDisposed = True
        except Exception:
            pass

    def _drop_panel(self, form, panel) -> None:
        try:
            form.Controls.Remove(panel)
        except Exception:
            pass
        dispose = getattr(panel, "Dispose", None)
        if dispose is not None:
            try:
                dispose()
            except Exception:
                pass
