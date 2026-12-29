"""Thread-safe mpv process controller with Windows named-pipe JSON IPC.

``mpv.exe`` is spawned with ``CREATE_NO_WINDOW`` and a private
``\\\\.\\pipe\\worldmedia-mpv-<hex>`` IPC server. The pipe client opens one
handle with ``FILE_FLAG_OVERLAPPED`` and uses a separate ``OVERLAPPED`` block
and event for reads and writes, so a command write cannot deadlock a blocked
read. Playback commands travel as JSON, never as shell arguments.

``ipc_factory`` and ``process_factory`` replace the pipe and the process in
tests. The default factories are the Win32 client and ``subprocess.Popen``.
"""
from __future__ import annotations

import ctypes
import json
import math
import os
import queue
import secrets
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from typing import Callable

from worldmedia_mpv import mpv_picture_properties
from worldmedia_security import safe_message


FLIP_SHADER_DESC = "worldmedia-hflip"
FLIP_RENDER_TIMEOUT = 0.75
FLIP_SHADER = f"""//!HOOK MAIN
//!BIND HOOKED
//!DESC {FLIP_SHADER_DESC}
vec4 hook() {{
    return HOOKED_tex(vec2(1.0 - HOOKED_pos.x, HOOKED_pos.y));
}}
"""

PROBE_FLAGS = (
    "--idle=yes",
    "--no-config",
    "--no-terminal",
    "--no-osc",
    "--no-osd-bar",
    "--osd-level=0",
    "--keep-open=yes",
    "--hwdec=auto-safe",
    # "auto" doesn't tell us whether the renderer can run custom shaders.
    "--gpu-dumb-mode=no",
    "--audio-display=no",
    "--ytdl=no",
    "--autoload-files=no",
    "--access-references=no",
    "--load-scripts=no",
    "--sub-auto=no",
    "--input-default-bindings=no",
)
# A scalable binding preserves high-resolution WM_MOUSEWHEEL deltas in
# client-message events. Plain script-message rounds them to whole presses.
WHEEL_BINDINGS = (
    "WHEEL_UP script-binding worldmedia-wheel\n"
    "WHEEL_DOWN script-binding worldmedia-wheel"
)
OBSERVED_PROPERTIES = (
    "time-pos",
    "duration",
    "pause",
    "volume",
    "mute",
    "eof-reached",
    "core-idle",
    "track-list",
    "chapter-list",
    "speed",
    "video-params",
    "video-out-params",
    "seekable",
    "sid",
    "aid",
    "path",
    "paused-for-cache",
)
IPC_CONNECT_TIMEOUT = 5.0
IPC_CONNECT_INTERVAL = 0.05
COMMAND_TIMEOUT = 5.0
QUIT_WAIT_SECONDS = 1.5
READ_POLL_SECONDS = 0.5
MAX_IPC_BUFFER = 8 * 1024 * 1024
MAX_CHAPTERS = 500
MAX_CHAPTER_TIME = (1 << 53) - 1  # Preserve second-level precision in the browser.
SUBTITLE_SUFFIXES = frozenset({".srt", ".vtt", ".ass"})
MAX_SUBTITLES = 32
_UNSET = object()

ERROR_FILE_NOT_FOUND = 2
ERROR_ACCESS_DENIED = 5
ERROR_BROKEN_PIPE = 109
ERROR_OPERATION_ABORTED = 995
ERROR_IO_PENDING = 997
ERROR_PIPE_BUSY = 231
ERROR_NO_DATA = 232
ERROR_PIPE_NOT_CONNECTED = 233
ERROR_HANDLE_EOF = 38
WAIT_OBJECT_0 = 0
WAIT_TIMEOUT = 258
GENERIC_READ = 0x80000000
GENERIC_WRITE = 0x40000000
OPEN_EXISTING = 3
FILE_FLAG_OVERLAPPED = 0x40000000
_PIPE_EOF = frozenset({
    ERROR_BROKEN_PIPE,
    ERROR_NO_DATA,
    ERROR_PIPE_NOT_CONNECTED,
    ERROR_HANDLE_EOF,
})
_CONNECT_RETRY = frozenset({ERROR_FILE_NOT_FOUND, ERROR_PIPE_BUSY, ERROR_ACCESS_DENIED})

kernel32 = None
_OVERLAPPED = None
if os.name == "nt":
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    class _Overlapped(ctypes.Structure):
        _fields_ = [
            ("Internal", ctypes.c_size_t),
            ("InternalHigh", ctypes.c_size_t),
            ("Offset", wintypes.DWORD),
            ("OffsetHigh", wintypes.DWORD),
            ("hEvent", wintypes.HANDLE),
        ]

    _OVERLAPPED = _Overlapped
    kernel32.CreateFileW.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
        wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
    ]
    kernel32.CreateFileW.restype = wintypes.HANDLE
    kernel32.CreateEventW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.BOOL, wintypes.LPCWSTR]
    kernel32.CreateEventW.restype = wintypes.HANDLE
    kernel32.ReadFile.argtypes = [
        wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD), ctypes.POINTER(_Overlapped),
    ]
    kernel32.ReadFile.restype = wintypes.BOOL
    kernel32.WriteFile.argtypes = [
        wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD), ctypes.POINTER(_Overlapped),
    ]
    kernel32.WriteFile.restype = wintypes.BOOL
    kernel32.GetOverlappedResult.argtypes = [
        wintypes.HANDLE, ctypes.POINTER(_Overlapped), ctypes.POINTER(wintypes.DWORD), wintypes.BOOL,
    ]
    kernel32.GetOverlappedResult.restype = wintypes.BOOL
    kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WaitForSingleObject.restype = wintypes.DWORD
    kernel32.ResetEvent.argtypes = [wintypes.HANDLE]
    kernel32.ResetEvent.restype = wintypes.BOOL
    kernel32.CancelIoEx.argtypes = [wintypes.HANDLE, ctypes.POINTER(_Overlapped)]
    kernel32.CancelIoEx.restype = wintypes.BOOL
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL


class MpvPlayerError(RuntimeError):
    code = "MPV_PLAYER_ERROR"

    def __init__(self, message: str, *, code: str | None = None) -> None:
        super().__init__(safe_message(message))
        if code:
            self.code = code

    @property
    def command_rejected(self) -> bool:
        return self.code in ("IPC_ERROR", "COMMAND_FAILED")


def _windows_process_flags() -> int:
    return getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0


def _invalid_handle(value) -> bool:
    if not value:
        return True
    integer = int(ctypes.cast(value, ctypes.c_void_p).value or 0)
    return integer in {0, -1, 0xFFFFFFFF, 0xFFFFFFFFFFFFFFFF}


def normalize_wid(wid: int | None) -> int | None:
    if wid is None:
        return None
    if isinstance(wid, bool) or not isinstance(wid, int) or wid <= 0 or wid > 0xFFFFFFFFFFFFFFFF:
        raise MpvPlayerError("Window handle is invalid.", code="INVALID_ARGUMENT")
    return wid


def build_mpv_command(mpv_path: str | Path, pipe_name: str, wid: int | None) -> list[str]:
    command = [str(mpv_path), *PROBE_FLAGS, f"--input-ipc-server={pipe_name}"]
    if wid is None:
        command.extend(("--force-window=no", "--input-cursor=no"))
    else:
        command.append("--input-cursor=yes")
        command.append(f"--wid={int(wid)}")
        command.append("--force-window=yes")
    return command


def new_pipe_name() -> str:
    return rf"\\.\pipe\worldmedia-mpv-{secrets.token_hex(16)}"


def _require_finite(value: object, message: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise MpvPlayerError(message, code="INVALID_ARGUMENT")
    number = float(value)
    if not math.isfinite(number):
        raise MpvPlayerError(message, code="INVALID_ARGUMENT")
    return number


def _pass_descriptions(report: object, kind: str) -> list[str]:
    entries = report.get(kind) if isinstance(report, dict) else None
    if not isinstance(entries, list):
        return []
    return [entry["desc"] for entry in entries
            if isinstance(entry, dict) and isinstance(entry.get("desc"), str)]


def _as_bool(value: object) -> bool | None:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return bool(value)
    if isinstance(value, str) and value.lower() in {"yes", "true", "1"}:
        return True
    if isinstance(value, str) and value.lower() in {"no", "false", "0"}:
        return False
    return None


def _as_float(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        number = float(value)
    except OverflowError:
        return None
    if not math.isfinite(number):
        return None
    return number


def _as_int(value: object) -> int | None:
    number = _as_float(value)
    if number is None or number < 0:
        return None
    return int(number)


def _display_aspect(params: object) -> float | None:
    # Read the output parameters together so dimensions and rotation belong
    # to the same frame, including anamorphic and phone video.
    if not isinstance(params, dict):
        return None
    width, height = _as_int(params.get("dw")), _as_int(params.get("dh"))
    aspect = width / height if width and height else _as_float(params.get("aspect"))
    if aspect is None or aspect <= 0:
        return None
    if _as_int(params.get("rotate")) in (90, 270):
        aspect = 1 / aspect
    return aspect if math.isfinite(aspect) else None


def _track_text(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text:
        return None
    return text[:256]


def _parse_chapter_list(data: object) -> list[dict]:
    by_start = {}
    for entry in data[:MAX_CHAPTERS] if isinstance(data, list) else ():
        if not isinstance(entry, dict):
            continue
        start = _as_float(entry.get("time"))
        if start is None or not 0 <= start <= MAX_CHAPTER_TIME or by_start.get(start):
            continue
        title = _track_text(entry.get("title")) or ""
        by_start[start] = "".join(
            " " if ord(char) < 32 or 127 <= ord(char) <= 159 or 0xD800 <= ord(char) <= 0xDFFF else char
            for char in title
        ).strip()
    return [{"start": start, "title": by_start[start]} for start in sorted(by_start)]


def _channel_count(item: dict) -> int | None:
    for key in ("demux-channel-count", "audio-channels"):
        number = _as_int(item.get(key))
        if number:
            return number
    return None


def _public_track_id(value: object) -> int | None:
    if isinstance(value, bool) or value in {None, "no", "none", 0, "0"}:
        return None
    if isinstance(value, int) and value > 0:
        return value
    if isinstance(value, str) and value.isdigit() and int(value) > 0:
        return int(value)
    return None


def _coerce_track_argument(value: object) -> int | str:
    if value is False or value == "no":
        return "no"
    if isinstance(value, bool) or value is True:
        raise MpvPlayerError("Track id is invalid.", code="INVALID_ARGUMENT")
    if isinstance(value, int):
        if value <= 0:
            raise MpvPlayerError("Track id is invalid.", code="INVALID_ARGUMENT")
        return value
    if isinstance(value, str):
        text = value.strip()
        if text == "no":
            return "no"
        if text.isdigit() and int(text) > 0:
            return int(text)
    raise MpvPlayerError("Track id is invalid.", code="INVALID_ARGUMENT")


def parse_track_list(value: object) -> tuple[list[dict], list[dict]]:
    audio: list[dict] = []
    subtitles: list[dict] = []
    if not isinstance(value, list):
        return audio, subtitles
    for item in value:
        if not isinstance(item, dict):
            continue
        track_id = item.get("id")
        if isinstance(track_id, bool) or not isinstance(track_id, int):
            continue
        kind = item.get("type")
        selected = _as_bool(item.get("selected")) is True
        if kind == "audio":
            audio.append({
                "id": track_id,
                "title": _track_text(item.get("title")),
                "lang": _track_text(item.get("lang")),
                "codec": _track_text(item.get("codec")),
                "channels": _channel_count(item),
                "selected": selected,
            })
        elif kind in {"sub", "subtitle"}:
            subtitles.append({
                "id": track_id,
                "title": _track_text(item.get("title")),
                "lang": _track_text(item.get("lang")),
                "codec": _track_text(item.get("codec")),
                "external": _as_bool(item.get("external")) is True,
                "selected": selected,
            })
    return audio, subtitles


def _unsafe_media_text(text: str) -> bool:
    if not text or text.strip() != text or any(ord(character) < 32 for character in text):
        return True
    lowered = text.lower()
    if "://" in text or lowered.startswith(("http:", "https:", "file:", "ftp:", "rtsp:", "rtmp:")):
        return True
    slash = text.replace("/", "\\")
    if slash.startswith("\\\\.\\") or slash.startswith("\\\\?\\"):
        return True
    rest = slash[2:] if len(slash) >= 2 and slash[1] == ":" and slash[0].isalpha() else slash
    return ":" in rest


def validate_local_file(value: object, *, suffixes: frozenset[str] | None = None) -> Path:
    if not isinstance(value, (str, Path)):
        raise MpvPlayerError("Media path is invalid.", code="INVALID_PATH")
    text = str(value)
    if _unsafe_media_text(text):
        raise MpvPlayerError("Media path is invalid.", code="INVALID_PATH")
    path = Path(text)
    try:
        if not path.is_file():
            raise MpvPlayerError("Media file does not exist.", code="INVALID_PATH")
        resolved = path.resolve()
    except OSError as error:
        raise MpvPlayerError("Media path is invalid.", code="INVALID_PATH") from error
    if not resolved.is_file():
        raise MpvPlayerError("Media file does not exist.", code="INVALID_PATH")
    if suffixes is not None and resolved.suffix.lower() not in suffixes:
        raise MpvPlayerError("Subtitle file type is not supported.", code="INVALID_SUBTITLE")
    return resolved


def _start_option(seconds: float) -> str | None:
    value = _require_finite(seconds, "Start position is invalid.")
    if value < 0:
        raise MpvPlayerError("Start position is invalid.", code="INVALID_ARGUMENT")
    if value == 0:
        return None
    text = format(value, ".3f").rstrip("0").rstrip(".")
    return f"+{text}"


def spawn_mpv_process(command: list[str]) -> subprocess.Popen:
    return subprocess.Popen(
        command,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        shell=False,
        creationflags=_windows_process_flags(),
    )


class MpvPipeClient:
    """Overlapped named-pipe client. Read and write never share one wait.

    Call ``read`` from one thread and ``write`` from any other threads.
    ``interrupt`` cancels only the pending read.
    """

    def __init__(self, pipe_name: str) -> None:
        self.pipe_name = pipe_name
        self._handle = None
        self._read_event = None
        self._write_event = None
        self._read_ov = None
        self._write_ov = None
        self._read_buffer = None
        self._handle_lock = threading.Lock()
        self._read_lock = threading.Lock()
        self._write_lock = threading.Lock()
        self._closed = False

    def connect(self, *, timeout: float, aborted: Callable[[], bool]) -> None:
        with self._read_lock, self._write_lock:
            if self._handle or self._closed:
                raise MpvPlayerError("mpv pipe client already used.", code="IPC_BROKEN")
            self._connect(timeout, aborted)

    def _connect(self, timeout: float, aborted: Callable[[], bool]) -> None:
        if os.name != "nt" or kernel32 is None or _OVERLAPPED is None:
            raise MpvPlayerError("mpv IPC pipes require Windows.", code="IPC_UNSUPPORTED")
        self._read_ov = _OVERLAPPED()
        self._write_ov = _OVERLAPPED()
        self._read_buffer = ctypes.create_string_buffer(65536)
        deadline = time.monotonic() + max(0.0, float(timeout))
        while True:
            if self._closed or aborted():
                raise MpvPlayerError("mpv exited before the IPC pipe was ready.", code="MPV_EXITED")
            handle = kernel32.CreateFileW(
                self.pipe_name,
                GENERIC_READ | GENERIC_WRITE,
                0,
                None,
                OPEN_EXISTING,
                FILE_FLAG_OVERLAPPED,
                None,
            )
            if not _invalid_handle(handle):
                read_event = kernel32.CreateEventW(None, True, False, None)
                write_event = kernel32.CreateEventW(None, True, False, None)
                if _invalid_handle(read_event) or _invalid_handle(write_event):
                    kernel32.CloseHandle(handle)
                    if read_event and not _invalid_handle(read_event):
                        kernel32.CloseHandle(read_event)
                    if write_event and not _invalid_handle(write_event):
                        kernel32.CloseHandle(write_event)
                    raise MpvPlayerError("mpv pipe events could not be created.", code="IPC_BROKEN")
                self._handle = handle
                self._read_event = read_event
                self._write_event = write_event
                return
            error = ctypes.get_last_error()
            remaining = deadline - time.monotonic()
            if error not in _CONNECT_RETRY or remaining <= 0:
                if aborted():
                    raise MpvPlayerError("mpv exited before the IPC pipe was ready.", code="MPV_EXITED")
                raise MpvPlayerError("Timed out connecting to mpv.", code="IPC_CONNECT_TIMEOUT")
            time.sleep(min(IPC_CONNECT_INTERVAL, remaining))

    def _prepare(self, overlapped, event) -> None:
        kernel32.ResetEvent(event)
        overlapped.Internal = 0
        overlapped.InternalHigh = 0
        overlapped.Offset = 0
        overlapped.OffsetHigh = 0
        overlapped.hEvent = event

    def _wait_overlapped(self, overlapped, timeout: float):
        waited = kernel32.WaitForSingleObject(overlapped.hEvent, max(0, int(timeout * 1000)))
        if waited != WAIT_OBJECT_0:
            # Cancellation races successful completion. Drain the actual result
            # before reusing the event or releasing the backing buffer.
            kernel32.CancelIoEx(self._handle, ctypes.byref(overlapped))
        transferred = wintypes.DWORD(0)
        ok = kernel32.GetOverlappedResult(self._handle, ctypes.byref(overlapped), ctypes.byref(transferred), True)
        if not ok:
            error = ctypes.get_last_error()
            if error == ERROR_OPERATION_ABORTED:
                return None
            if error in _PIPE_EOF:
                return b""
            raise MpvPlayerError("mpv pipe read failed.", code="IPC_BROKEN")
        return transferred.value

    def read(self, timeout: float) -> bytes | None:
        """Return bytes, ``None`` on timeout, or ``b""`` on EOF."""

        with self._read_lock:
            return self._read(timeout)

    def _read(self, timeout):
        if self._closed or not self._handle or self._read_buffer is None:
            return b""
        overlapped = self._read_ov
        self._prepare(overlapped, self._read_event)
        transferred = wintypes.DWORD(0)
        ok = kernel32.ReadFile(
            self._handle,
            self._read_buffer,
            len(self._read_buffer),
            ctypes.byref(transferred),
            ctypes.byref(overlapped),
        )
        if not ok:
            error = ctypes.get_last_error()
            if error == ERROR_IO_PENDING:
                count = self._wait_overlapped(overlapped, timeout)
                if count is None:
                    return None
                if count == b"":
                    return b""
                if isinstance(count, int):
                    if count <= 0:
                        return b""
                    return self._read_buffer.raw[:count]
                return count
            if error == ERROR_OPERATION_ABORTED:
                return None
            if error in _PIPE_EOF:
                return b""
            raise MpvPlayerError("mpv pipe read failed.", code="IPC_BROKEN")
        count = int(transferred.value)
        if count <= 0:
            return b""
        return self._read_buffer.raw[:count]

    def write(self, data: bytes, timeout: float = COMMAND_TIMEOUT) -> None:
        if not isinstance(data, bytes) or not data:
            raise MpvPlayerError("mpv IPC write is invalid.", code="IPC_BROKEN")
        with self._write_lock:
            if self._closed or not self._handle or self._write_ov is None:
                raise MpvPlayerError("mpv IPC is closed.", code="IPC_BROKEN")
            view = data
            while view:
                buffer = ctypes.create_string_buffer(view)
                overlapped = self._write_ov
                self._prepare(overlapped, self._write_event)
                transferred = wintypes.DWORD(0)
                ok = kernel32.WriteFile(
                    self._handle,
                    buffer,
                    len(view),
                    ctypes.byref(transferred),
                    ctypes.byref(overlapped),
                )
                if ok:
                    count = int(transferred.value)
                else:
                    error = ctypes.get_last_error()
                    if error != ERROR_IO_PENDING:
                        raise MpvPlayerError("mpv pipe write failed.", code="IPC_BROKEN")
                    count = self._wait_overlapped(overlapped, timeout)
                    if count in (None, b""):
                        raise MpvPlayerError("mpv pipe write timed out.", code="IPC_TIMEOUT")
                if not isinstance(count, int) or count <= 0:
                    raise MpvPlayerError("mpv pipe write failed.", code="IPC_BROKEN")
                view = view[count:]

    def interrupt(self) -> None:
        with self._handle_lock:
            handle = self._handle
            if handle and kernel32 is not None:
                # Both a pending read and a loadfile write can block shutdown.
                kernel32.CancelIoEx(handle, None)

    def close(self) -> None:
        self._closed = True
        self.interrupt()
        with self._read_lock, self._write_lock, self._handle_lock:
            if not self._handle:
                return
            self._closed = True
            handle = self._handle
            self._handle = None
            if handle and kernel32 is not None:
                kernel32.CloseHandle(handle)
            for event in (self._read_event, self._write_event):
                if event and kernel32 is not None:
                    kernel32.CloseHandle(event)
            self._read_event = None
            self._write_event = None


class MpvPlayer:
    def __init__(
        self,
        mpv_path: str | Path | None = None,
        *,
        paths=None,
        executable_provider=None,
        on_state_change: Callable[[dict], None] | None = None,
        on_video_wheel: Callable[[int], None] | None = None,
        ipc_factory: Callable[[str], object] | None = None,
        process_factory: Callable[[list[str]], object] | None = None,
        quit_wait: float = QUIT_WAIT_SECONDS,
    ) -> None:
        self._mpv_path = None if mpv_path is None else Path(mpv_path)
        self._paths = paths
        self._executable_provider = executable_provider
        self._on_state_change = on_state_change
        self._on_video_wheel = on_video_wheel
        self._ipc_factory = ipc_factory
        self._process_factory = process_factory
        self._quit_wait = max(0.0, float(quit_wait))
        self._lock = threading.RLock()
        self._start_lock = threading.RLock()
        # Closing must be able to seal startup even while a load owns
        # _start_lock or a pipe write owns _lock. Never wait for I/O here.
        self._lifecycle_lock = threading.Lock()
        self._closed = False
        self._picture = {}
        self._flip_h: bool | None = False
        self._hwdec: str | None = "auto-safe"
        self._flip_property: str | None = None
        self._shader_path: Path | None = None
        self._stopping = threading.Event()
        self._file_ready = threading.Event()
        self._load_gen = 0
        self._loading = False
        self._process = None
        self._ipc = None
        self._reader: threading.Thread | None = None
        self._ipc_ready = False
        self._wid: int | None | object = _UNSET
        self._next_id = 1
        self._pending: dict[int, tuple[threading.Event, dict]] = {}
        self._props: dict[str, object] = {
            "time-pos": None,
            "duration": None,
            "pause": False,
            "volume": None,
            "mute": False,
            "eof-reached": False,
            "core-idle": True,
            "speed": 1.0,
            "seekable": False,
            "sid": None,
            "aid": None,
            "path": None,
            "paused-for-cache": False,
        }
        self._audio_tracks: list[dict] = []
        self._subtitle_tracks: list[dict] = []
        self._error: str | None = None
        self._callback_queue: queue.Queue = queue.Queue(maxsize=32)
        self._callback_thread: threading.Thread | None = None

    def __enter__(self) -> "MpvPlayer":
        return self

    def __exit__(self, *_args) -> None:
        self.shutdown()

    def _ensure_callback_thread(self) -> None:
        if self._on_state_change is None:
            return
        thread = self._callback_thread
        if thread is not None and thread.is_alive():
            return
        self._callback_queue = queue.Queue(maxsize=32)
        self._callback_thread = threading.Thread(
            target=self._callback_loop,
            args=(self._callback_queue,),
            name="worldmedia-mpv-state",
            daemon=True,
        )
        self._callback_thread.start()

    def _callback_loop(self, work: queue.Queue) -> None:
        while True:
            item = work.get()
            if item is None:
                return
            callback = self._on_state_change
            if callback is None:
                continue
            try:
                callback(item)
            except Exception:
                continue

    def _queue_callback(self, snapshot: dict | None = None) -> None:
        if self._on_state_change is None:
            return
        if snapshot is None:
            with self._lock:
                snapshot = self._snapshot_locked()
        with self._lock:
            if self._callback_thread is None:
                return
            try:
                self._callback_queue.put_nowait(snapshot)
            except queue.Full:
                try:
                    self._callback_queue.get_nowait()
                except queue.Empty:
                    pass
                try:
                    self._callback_queue.put_nowait(snapshot)
                except queue.Full:
                    pass

    def _resolve_path(self) -> Path:
        if self._mpv_path is not None:
            return self._mpv_path
        if self._executable_provider is not None:
            path = self._executable_provider()
            if path is None:
                raise MpvPlayerError("mpv was not found.", code="MPV_MISSING")
            return Path(path)
        from worldmedia_mpv import discover_mpv

        status, candidate = discover_mpv(self._paths)
        if candidate is None:
            raise MpvPlayerError(status.actionable_reason or "mpv was not found.", code="MPV_MISSING")
        return candidate.mpv_path

    def _aborted(self) -> bool:
        if self._stopping.is_set():
            return True
        proc = self._process
        return proc is not None and proc.poll() is not None

    def _is_running(self) -> bool:
        proc = self._process
        return bool(self._ipc_ready and proc is not None and proc.poll() is None and not self._stopping.is_set())

    def _set_error(self, message: str) -> None:
        with self._lock:
            self._error = safe_message(message)
            snapshot = self._snapshot_locked()
        self._queue_callback(snapshot)

    def _encode_command(self, command: list, request_id: int) -> bytes:
        payload = {"command": command, "request_id": request_id}
        return json.dumps(payload, ensure_ascii=True, separators=(",", ":")).encode("ascii") + b"\n"

    def send_command(self, command: list, *, timeout: float = COMMAND_TIMEOUT,
                     load_gen: int | None = None) -> dict:
        if not isinstance(command, list) or not command:
            raise MpvPlayerError("mpv command is invalid.", code="INVALID_ARGUMENT")
        with self._lock:
            if not self._ipc_ready or self._ipc is None:
                raise MpvPlayerError("mpv is not running.", code="NOT_RUNNING")
            request_id = self._next_id
            self._next_id += 1
            holder: dict = {}
            event = threading.Event()
            self._pending[request_id] = (event, holder)
            ipc = self._ipc
        try:
            payload = self._encode_command(command, request_id)
            if load_gen is None:
                ipc.write(payload, timeout=timeout)
            else:
                # Serialize loadfile and unpause writes with cancellation, never the reply wait.
                with self._lock:
                    if load_gen != self._load_gen or self._stopping.is_set():
                        self._pending.pop(request_id, None)
                        return {}
                    ipc.write(payload, timeout=timeout)
        except Exception:
            with self._lock:
                self._pending.pop(request_id, None)
            raise
        if not event.wait(timeout):
            with self._lock:
                self._pending.pop(request_id, None)
            raise MpvPlayerError("mpv command timed out.", code="IPC_TIMEOUT")
        response = holder.get("response")
        if response is None:
            raise MpvPlayerError("mpv disconnected.", code="NOT_RUNNING")
        if not isinstance(response, dict) or not isinstance(response.get("error"), str) or not response["error"]:
            raise MpvPlayerError("mpv returned an unreadable reply.", code="IPC_INVALID_REPLY")
        if response["error"] != "success":
            detail = response["error"]
            self._set_error(f"mpv command failed ({detail}).")
            raise MpvPlayerError(f"mpv command failed ({detail}).", code="IPC_ERROR")
        with self._lock:
            if self._error and self._error.startswith("mpv command failed"):
                self._error = None
        return response

    def _apply_property_locked(self, name: object, data: object) -> None:
        if not isinstance(name, str):
            return
        if name == "eof-reached" and self._loading:
            return
        if name == "chapter-list":
            self._props[name] = _parse_chapter_list(data)
            return
        if name == "track-list":
            self._audio_tracks, self._subtitle_tracks = parse_track_list(data)
            return
        if name in {"pause", "mute", "eof-reached", "core-idle", "seekable", "paused-for-cache"}:
            parsed = _as_bool(data)
            if parsed is not None:
                self._props[name] = parsed
            return
        if name in {"time-pos", "duration", "volume", "speed"}:
            self._props[name] = _as_float(data)
            return
        if name == "video-params":
            params = data if isinstance(data, dict) else {}
            self._props[name] = (_as_int(params.get("w")), _as_int(params.get("h")), _display_aspect(params))
            return
        if name == "video-out-params":
            self._props[name] = _display_aspect(data)
            return
        if name in {"aid", "sid"}:
            self._props[name] = data
            return
        if name == "path":
            self._props["path"] = data if isinstance(data, str) and data else None

    def _handle_wheel_binding(self, args) -> None:
        if self._on_video_wheel is None or self._stopping.is_set() or not self._ipc_ready:
            return
        # mpv sends [key-binding, name, state, key, text, scale, ...].
        if (not isinstance(args, list) or len(args) < 6
                or args[:2] != ["key-binding", "worldmedia-wheel"]
                or not isinstance(args[2], str) or not args[2].startswith("p")
                or args[3] not in ("WHEEL_UP", "WHEEL_DOWN") or not isinstance(args[5], str)):
            return
        try:
            scale = float(args[5])
        except ValueError:
            return
        if not math.isfinite(scale) or scale <= 0:
            return
        delta = round(min(10, scale) * 120)
        try:
            self._on_video_wheel(delta if args[3] == "WHEEL_UP" else -delta)
        except Exception:
            pass  # A closing host must not interrupt the IPC reader.

    def _handle_line(self, raw: bytes) -> None:
        try:
            message = json.loads(raw.decode("utf-8"))
        except (ValueError, RecursionError):
            self._set_error("mpv sent malformed IPC data.")
            return
        if not isinstance(message, dict):
            self._set_error("mpv sent malformed IPC data.")
            return
        callback_snapshot = None
        with self._lock:
            request_id = message.get("request_id")
            if type(request_id) is int and request_id in self._pending:
                event, holder = self._pending.pop(request_id)
                holder["response"] = message
                event.set()
            event_name = message.get("event")
            if event_name == "start-file":
                for name in ("time-pos", "duration", "chapter-list", "path", "eof-reached", "aid", "sid",
                             "video-params", "video-out-params", "paused-for-cache", "playback-restart",
                             "end-file-eof", "seekable"):
                    self._props.pop(name, None)
                self._props["core-idle"] = True
                self._audio_tracks = []
                self._subtitle_tracks = []
            elif event_name == "file-loaded":
                self._loading = False
                self._file_ready.set()
            elif event_name == "playback-restart":
                self._props["playback-restart"] = True
                callback_snapshot = self._snapshot_locked()
            elif event_name == "property-change":
                self._apply_property_locked(message.get("name"), message.get("data"))
                callback_snapshot = self._snapshot_locked()
            elif event_name == "end-file":
                reason = message.get("reason")
                if reason == "eof" and not self._loading:
                    self._props["end-file-eof"] = True
                    callback_snapshot = self._snapshot_locked()
                elif reason not in {None, "eof", "stop", "quit", "redirect"}:
                    self._error = safe_message(f"mpv playback ended ({reason}).")
                    for name in ("path", "time-pos", "duration", "chapter-list", "video-params", "video-out-params"):
                        self._props.pop(name, None)
                    self._file_ready.set()
                    callback_snapshot = self._snapshot_locked()
        if event_name == "client-message":
            self._handle_wheel_binding(message.get("args"))
        if callback_snapshot is not None:
            self._queue_callback(callback_snapshot)

    def _read_loop(self) -> None:
        buffer = bytearray()
        ipc = self._ipc
        proc = self._process
        try:
            while not self._stopping.is_set():
                if ipc is None:
                    break
                try:
                    chunk = ipc.read(READ_POLL_SECONDS)
                except Exception as error:
                    self._set_error(str(error) or "mpv IPC read failed.")
                    break
                if chunk is None:
                    continue
                if chunk == b"":
                    break
                parts = chunk.split(b"\n")
                for index, part in enumerate(parts):
                    if len(buffer) + len(part) > MAX_IPC_BUFFER:
                        self._set_error("mpv IPC message is too large.")
                        return
                    buffer.extend(part)
                    if index < len(parts) - 1:
                        if buffer:
                            self._handle_line(bytes(buffer))
                        buffer.clear()
        finally:
            with self._lock:
                self._ipc_ready = False
                if not self._stopping.is_set():
                    self._error = self._error or "mpv disconnected."
                self._file_ready.set()
                for event, _ in self._pending.values():
                    event.set()
                self._pending.clear()
            if not self._stopping.is_set():
                self._queue_callback()
                try:
                    self._terminate_process(proc)
                finally:
                    if ipc is not None:
                        ipc.close()
                with self._lock:
                    if self._process is proc:
                        self._process = None
                        self._ipc = None

    def _snapshot_locked(self) -> dict:
        path = self._props.get("path")
        pause = self._props.get("pause") is True
        eof = self._props.get("eof-reached") is True or self._props.get("end-file-eof") is True
        caching = self._props.get("paused-for-cache") is True
        position = self._props.get("time-pos")
        active = self._is_running() and isinstance(path, str) and bool(path)
        buffering = bool(active and not eof and (caching or (not pause and position is None)))
        paused = bool(active and pause)
        playing = bool(active and not pause and not eof and not buffering)
        proc = self._process
        running = self._is_running()
        volume = self._props.get("volume")
        duration = self._props.get("duration")
        speed = self._props.get("speed")
        width, height, source_aspect = self._props.get("video-params", (None, None, None))
        # Hidden HWNDs may defer video-out-params until shown. Trust
        # source geometry only after the playback clock has started.
        output_aspect = self._props.get("video-out-params")
        geometry_ready = output_aspect or (source_aspect and isinstance(position, float) and position > 0)
        presenting = self._props.get("playback-restart") or (playing and self._props.get("core-idle") is False)
        return {
            "running": running,
            "active": active,
            "playing": playing,
            "paused": paused,
            "buffering": buffering,
            "eof": eof,
            "position": position if isinstance(position, float) else None,
            "duration": duration if isinstance(duration, float) else None,
            "volume": volume if isinstance(volume, float) else None,
            "muted": self._props.get("mute") is True,
            "flip_h": self._flip_h,
            "seekable": self._props.get("seekable") is True,
            "speed": speed if isinstance(speed, float) else 1.0,
            "width": width,
            "height": height,
            "display_aspect": output_aspect or source_aspect,
            "video_ready": bool(active and not self._loading and not eof and not caching and geometry_ready and presenting),
            "chapters": [
                dict(item) for item in self._props.get("chapter-list", ())
                if active and (duration is None or duration <= 0 or item["start"] < duration)
            ],
            "audio_tracks": [dict(item) for item in self._audio_tracks],
            "subtitle_tracks": [dict(item) for item in self._subtitle_tracks],
            "current_audio": _public_track_id(self._props.get("aid")),
            "current_subtitle": _public_track_id(self._props.get("sid")),
            "path": path if active else None,
            "error": self._error,
            "pid": getattr(proc, "pid", None) if running else None,
        }

    def state(self) -> dict:
        with self._lock:
            proc = self._process
            if proc is not None and proc.poll() is not None:
                self._ipc_ready = False
                if not self._error:
                    self._error = "mpv exited."
            return self._snapshot_locked()

    def _terminate_process(self, proc, deadline: float | None = None) -> None:
        if proc is None or proc.poll() is not None:
            return
        if deadline is None:
            deadline = time.monotonic() + 1.0
        try:
            proc.terminate()
        except OSError:
            pass
        try:
            proc.wait(timeout=min(0.5, max(0.0, deadline - time.monotonic())))
            return
        except subprocess.TimeoutExpired:
            pass
        try:
            proc.kill()
        except OSError:
            pass
        try:
            proc.wait(timeout=min(0.5, max(0.0, deadline - time.monotonic())))
        except subprocess.TimeoutExpired as error:
            raise MpvPlayerError("mpv did not exit.", code="MPV_EXIT_TIMEOUT") from error

    def _require_open_locked(self) -> None:
        if self._closed:
            raise MpvPlayerError("mpv has shut down.", code="NOT_RUNNING")

    def ensure_started(self, wid: int | None = None, *, cancelled: Callable[[], bool] | None = None) -> None:
        selected = normalize_wid(wid)
        with self._start_lock:
            if cancelled and cancelled():
                return
            with self._lifecycle_lock:
                self._require_open_locked()
            current = None if self._wid is _UNSET else self._wid
            if self._is_running() and selected == current:
                return
            if self._reader is not None or self._process is not None or self._ipc is not None:
                # Retiring a previous window is part of the requested load.
                if not self.shutdown_until(time.monotonic() + 2.0, restarting=True):
                    raise MpvPlayerError("mpv did not exit.", code="MPV_EXIT_TIMEOUT")
            path = self._resolve_path()
            if self._process_factory is None and not path.is_file():
                raise MpvPlayerError("mpv executable was not found.", code="MPV_MISSING")
            pipe_name = new_pipe_name()
            command = build_mpv_command(path, pipe_name, selected)
            factory = self._process_factory or spawn_mpv_process
            # Retiring the old window and resolving the executable can both
            # take longer than the host's entire shutdown budget.
            if cancelled and cancelled():
                return
            with self._lifecycle_lock:
                self._require_open_locked()
                self._stopping.clear()
            try:
                proc = factory(command)
            except MpvPlayerError:
                raise
            except Exception as error:
                raise MpvPlayerError("mpv could not be started.", code="MPV_SPAWN_FAILED") from error
            # Popen itself can block. Either shutdown sees the published
            # process or the launching thread owns its immediate cleanup.
            with self._lifecycle_lock:
                stopped = self._closed or self._stopping.is_set()
                if not stopped:
                    self._process = proc
                    self._wid = selected
            if stopped:
                self._terminate_process(proc)
                raise MpvPlayerError("mpv startup was interrupted.", code="NOT_RUNNING")
            with self._lock:
                self._error = None
            ipc_factory = self._ipc_factory or (lambda name: MpvPipeClient(name))
            try:
                self._ensure_callback_thread()
                self._ipc = ipc_factory(pipe_name)
                self._ipc.connect(timeout=IPC_CONNECT_TIMEOUT, aborted=self._aborted)
                self._reader = threading.Thread(
                    target=self._read_loop,
                    name="worldmedia-mpv-ipc",
                    daemon=True,
                )
                with self._lifecycle_lock:
                    self._require_open_locked()
                    self._ipc_ready = True
                self._reader.start()
                for index, name in enumerate(OBSERVED_PROPERTIES, start=1):
                    self.send_command(["observe_property", index, name])
                if selected is not None and self._on_video_wheel is not None:
                    self.send_command(["define-section", "worldmedia-wheel", WHEEL_BINDINGS, "force"])
                    self.send_command(["enable-section", "worldmedia-wheel"])
            except Exception:
                self.shutdown_until(time.monotonic() + 2.0, restarting=True)
                raise

    def current_load_gen(self) -> int:
        with self._lock:
            return self._load_gen

    def cancel_load(self) -> None:
        with self._lock:
            self._load_gen += 1
            self._file_ready.set()

    def load(
        self,
        file_path: str | Path,
        *,
        load_gen: int | None = None,
        cancelled: Callable[[], bool] | None = None,
        start_seconds: float = 0.0,
        paused: bool = False,
        volume: float | None = None,
        muted: bool | None = None,
        flip_h: bool | None = None,
        picture: dict | None = None,
        keep_awake: bool | None = None,
        external_subtitles: list[str] | None = None,
    ) -> None:
        if load_gen is None:
            load_gen = self.current_load_gen()

        def superseded():
            return self.current_load_gen() != load_gen or (cancelled is not None and cancelled())

        if not isinstance(paused, bool):
            raise MpvPlayerError("Pause flag is invalid.", code="INVALID_ARGUMENT")
        if flip_h is not None and not isinstance(flip_h, bool):
            raise MpvPlayerError("Flip flag is invalid.", code="INVALID_ARGUMENT")
        properties = self._picture_properties(picture)
        media = validate_local_file(file_path)
        start = _start_option(start_seconds)
        subtitles: list[Path] = []
        if external_subtitles is not None:
            if not isinstance(external_subtitles, (list, tuple)) or len(external_subtitles) > MAX_SUBTITLES:
                raise MpvPlayerError("Subtitle list is invalid.", code="INVALID_SUBTITLE")
            for item in external_subtitles:
                subtitles.append(validate_local_file(item, suffixes=SUBTITLE_SUFFIXES))
        with self._start_lock:
            if superseded():
                return
            with self._lifecycle_lock:
                self._require_open_locked()
            wid = None if self._wid is _UNSET else self._wid
            if not self._is_running():
                self.ensure_started(wid, cancelled=superseded)
            if superseded() or self._stopping.is_set():
                return
            self._picture.clear()
            self._apply_picture(properties)
            # Decoder and filter fallback choices belong to one file. Probe
            # the replacement's VO again after file-loaded, even if still flipped.
            self._reset_flip()
            if volume is not None:
                self.set_volume(volume)
            if muted is not None:
                self.set_mute(muted)
            if keep_awake is not None:
                self.set_keep_awake(keep_awake)
            # Never allow autoplay between loadfile and the cancellation check.
            options = {"pause": "yes"}
            if start is not None:
                options["start"] = start
            if cancelled and cancelled():
                return
            with self._lock:
                if self._load_gen != load_gen or self._stopping.is_set():
                    return
                self._error = None
                self._loading = True
                self._file_ready.clear()
                self._props.pop("chapter-list", None)
                self._props["seekable"] = False
                for name in ("video-params", "video-out-params", "playback-restart", "end-file-eof"):
                    self._props.pop(name, None)
                self._props["core-idle"] = True
                self._props["eof-reached"] = False
            try:
                self.send_command(["loadfile", str(media), "replace", -1, options], load_gen=load_gen)
                ready = self._file_ready.wait(COMMAND_TIMEOUT)
                if self.current_load_gen() != load_gen:
                    return
                if not ready or self._loading or not self._is_running():
                    raise MpvPlayerError(self._error or "mpv could not load the video.", code="MPV_LOAD_FAILED")
                # current-vo is unavailable on a fresh, idle process.
                # Choose the flip path while the new file is still paused.
                if flip_h:
                    self.set_flip_h(True)
                for subtitle in subtitles:
                    if self.current_load_gen() != load_gen:
                        return
                    self.send_command(["sub-add", str(subtitle), "auto"])
                if not paused and self.current_load_gen() == load_gen:
                    self.send_command(["set_property", "pause", False], load_gen=load_gen)
            finally:
                if self.current_load_gen() != load_gen and not self._stopping.is_set():
                    self.stop()

    @staticmethod
    def _picture_properties(picture: dict | None) -> dict:
        try:
            return mpv_picture_properties(picture)
        except ValueError as error:
            raise MpvPlayerError("Picture settings are invalid.", code="INVALID_ARGUMENT") from error

    def _apply_picture(self, properties: dict) -> None:
        for name, value in properties.items():
            if self._picture.get(name) != value:
                self.send_command(["set_property", name, value])
                self._picture[name] = value

    def set_picture(self, picture: dict | None) -> None:
        properties = self._picture_properties(picture)
        with self._start_lock:
            self._apply_picture(properties)

    def _flip_shader(self) -> str:
        if self._shader_path is None:
            shader = tempfile.NamedTemporaryFile(prefix="worldmedia-hflip-", suffix=".glsl", delete=False)
            try:
                with shader:
                    shader.write(FLIP_SHADER.encode("ascii"))
            except OSError:
                Path(shader.name).unlink(missing_ok=True)
                raise
            self._shader_path = Path(shader.name)
        return str(self._shader_path)

    def _read_flip_state(self) -> tuple[bool, str]:
        """Read back the selected flip path and decoder after an uncertain write."""
        shader = False
        if self._flip_property != "vf":
            reply = self.send_command(["get_property", "glsl-shaders"])
            shaders = reply.get("data") if isinstance(reply, dict) else None
            path = str(self._shader_path)
            if shaders in ([path], path):
                shader = True
            elif shaders not in ([], ""):
                raise MpvPlayerError("Could not read mpv shaders.", code="IPC_INVALID_REPLY")
        vf = self.send_command(["get_property", "vf"])
        hwdec = self.send_command(["get_property", "hwdec"])
        filters = vf.get("data") if isinstance(vf, dict) else None
        mode = hwdec.get("data") if isinstance(hwdec, dict) else None
        if isinstance(mode, list) and len(mode) == 1:
            mode = mode[0]
        if not isinstance(mode, str) or not mode:
            raise MpvPlayerError("Could not read mpv decoder.", code="IPC_INVALID_REPLY")
        if filters in ("", []):
            return shader, mode
        if self._flip_property != "vf":
            raise MpvPlayerError("Unexpected mpv filters.", code="IPC_INVALID_REPLY")
        if filters == "hflip":
            return True, mode
        if isinstance(filters, list) and len(filters) == 1:
            entry = filters[0]
            if isinstance(entry, dict) and entry.get("name") == "hflip" and entry.get("enabled", True) is True:
                return True, mode
        # An unexpected chain cannot safely be treated as an empty filter.
        raise MpvPlayerError("Could not read mpv filters.", code="IPC_INVALID_REPLY")

    def _write_flip_property(self, name: str, value: str | list[str]) -> None:
        # Installing a shader (including a successful readback) only proves
        # that mpv accepted it. Publish True after checking the renderer.
        installing_shader = name == "glsl-shaders" and bool(value)
        try:
            self.send_command(["set_property", name, value])
        except MpvPlayerError as error:
            if error.command_rejected:
                raise  # MPV explicitly rejected this command.
            # A timed-out command may have taken effect before its reply was lost.
            try:
                flipped, mode = self._read_flip_state()
            except MpvPlayerError:
                with self._lock:
                    self._flip_h = None
                    if name == "hwdec":
                        self._hwdec = None
                raise error
            with self._lock:
                self._hwdec = mode
                if flipped and name == "glsl-shaders" and (installing_shader or self._flip_h is None):
                    self._flip_h = None
                else:
                    self._flip_h = flipped
            confirmed = mode == value if name == "hwdec" else flipped == bool(value)
            if not confirmed:
                raise
            return
        with self._lock:
            if name == "hwdec":
                self._hwdec = value
            else:
                self._flip_h = None if installing_shader else bool(value)

    def _set_hwdec(self, mode: str) -> None:
        if mode != self._hwdec:
            self._write_flip_property("hwdec", mode)

    def _flip_shader_rendered(self, vo: str) -> bool:
        # The first pass report can still describe the previous frame while
        # the VO compiles the shader. Never seek or unpause to force a frame.
        deadline = time.monotonic() + FLIP_RENDER_TIMEOUT
        while True:
            try:
                reply = self.send_command(["get_property", "vo-passes"],
                                          timeout=max(0.01, deadline - time.monotonic()))
            except MpvPlayerError as error:
                if not error.command_rejected:
                    return False
                reply = None  # The VO may still be opening after file-loaded.
            report = reply.get("data") if isinstance(reply, dict) else None
            fresh = _pass_descriptions(report, "fresh")
            redraw = _pass_descriptions(report, "redraw")
            with self._lock:
                paused = self._props.get("pause") is True
            if vo == "gpu" and paused and redraw:
                # Legacy gpu leaves "fresh" frozen at the last playing
                # frame. A cached blit overwrites the paused shader passes
                # and is only possible when the renderer is not in dumb mode.
                if "redraw cached frame" in redraw:
                    return True
                current = redraw
            elif vo == "gpu":
                current = fresh or redraw
            else:
                # gpu-next can report a paused shader in the fresh passes.
                current = fresh + redraw
            if any(FLIP_SHADER_DESC in desc for desc in current):
                return True
            if time.monotonic() >= deadline:
                return False
            time.sleep(0.02)

    def _try_flip_shader(self) -> bool:
        if self._flip_property == "vf":
            return False
        try:
            vo = self.send_command(["get_property", "current-vo"])
            if not isinstance(vo, dict) or vo.get("data") not in ("gpu", "gpu-next"):
                return False
            # A disabled option cannot rule out hardware-forced dumb mode.
            dumb = self.send_command(["get_property", "gpu-dumb-mode"])
            if not isinstance(dumb, dict) or _as_bool(dumb.get("data")) is not False:
                return False
            try:
                path = self._flip_shader()
            except OSError:
                return False  # The temporary directory may not be writable.
            self._flip_property = "glsl-shaders"
            self._write_flip_property("glsl-shaders", [path])
        except MpvPlayerError as error:
            if error.command_rejected:
                return False
            raise  # An uncertain shader must never be doubled with hflip.
        if not self._flip_shader_rendered(vo["data"]):
            return False
        with self._lock:
            self._flip_h = True
        return True

    def _reset_flip(self) -> None:
        self.set_flip_h(False)
        self._set_hwdec("auto-safe")
        self._flip_property = None

    def set_flip_h(self, flipped: bool) -> None:
        if not isinstance(flipped, bool):
            raise MpvPlayerError("Flip flag is invalid.", code="INVALID_ARGUMENT")
        with self._start_lock:
            if self._flip_h is flipped:
                return
            # Only one path can be installed. Clear an uncertain write on
            # that same path before trying anything else.
            if not flipped or self._flip_h is None:
                if self._flip_property != "vf":
                    self._write_flip_property("glsl-shaders", [])
                else:
                    self._write_flip_property("vf", "")
                if not flipped:
                    return

            if self._try_flip_shader():
                return
            if self._flip_property != "vf":
                self._flip_property = None
                try:
                    self._write_flip_property("glsl-shaders", [])
                except MpvPlayerError as error:
                    # Some VOs reject the property altogether. Only proceed
                    # on explicit rejection with no previously active shader.
                    if not error.command_rejected or self._flip_h is not False:
                        raise
                self._flip_property = "vf"
            # hflip needs CPU-readable frames. Keep the working decoder
            # across toggles, even if this video requires software decoding.
            if self._hwdec != "no":
                try:
                    self._set_hwdec("auto-copy")
                    self._write_flip_property("vf", "hflip")
                    return
                except MpvPlayerError as error:
                    if not error.command_rejected:
                        raise
            self._set_hwdec("no")
            self._write_flip_property("vf", "hflip")

    def play(self) -> None:
        self.send_command(["set_property", "pause", False])

    def pause(self) -> None:
        self.send_command(["set_property", "pause", True])

    def stop(self) -> None:
        with self._start_lock:
            self.send_command(["stop"])
            self._reset_flip()
            if self._picture:
                self._apply_picture(mpv_picture_properties())
        with self._lock:
            self._loading = False
            self._props["seekable"] = False
            self._props["path"] = None
            self._props["time-pos"] = None
            self._props["duration"] = None
            self._props.pop("chapter-list", None)
            self._props["eof-reached"] = False
            self._props["core-idle"] = True
            self._props["pause"] = False
            self._props["paused-for-cache"] = False
            self._props["aid"] = None
            self._props["sid"] = None
            self._props.pop("video-params", None)
            self._props.pop("video-out-params", None)
            self._props.pop("playback-restart", None)
            self._props.pop("end-file-eof", None)
            self._audio_tracks = []
            self._subtitle_tracks = []
            snapshot = self._snapshot_locked()
        self._queue_callback(snapshot)

    def seek(self, seconds: float) -> None:
        value = _require_finite(seconds, "Seek position is invalid.")
        if value < 0:
            value = 0.0
        self.send_command(["seek", value, "absolute", "exact"])

    def set_volume(self, pct: float) -> None:
        value = _require_finite(pct, "Volume is invalid.")
        if value < 0:
            value = 0.0
        elif value > 100:
            value = 100.0
        self.send_command(["set_property", "volume", value])

    def set_mute(self, muted: bool) -> None:
        if not isinstance(muted, bool):
            raise MpvPlayerError("Mute flag is invalid.", code="INVALID_ARGUMENT")
        self.send_command(["set_property", "mute", muted])

    def set_keep_awake(self, enabled: bool) -> None:
        if not isinstance(enabled, bool):
            raise MpvPlayerError("Keep-awake flag is invalid.", code="INVALID_ARGUMENT")
        self.send_command(["set_property", "stop-screensaver", "yes" if enabled else "no"])

    def set_speed(self, speed: float) -> None:
        value = _require_finite(speed, "Speed is invalid.")
        if value < 0.25:
            value = 0.25
        elif value > 4.0:
            value = 4.0
        self.send_command(["set_property", "speed", value])

    def set_audio_track(self, aid: int | str) -> None:
        self.send_command(["set_property", "aid", _coerce_track_argument(aid)])

    def set_subtitle_track(self, sid: int | str | bool) -> None:
        self.send_command(["set_property", "sid", _coerce_track_argument(sid)])

    def interrupt_shutdown(self, *, restarting: bool = False) -> None:
        """Wake a load or command before waiting for either operation lock."""
        with self._lifecycle_lock:
            if not restarting:
                self._closed = True
            self._stopping.set()
            self._file_ready.set()
            self._ipc_ready = False
        ipc = self._ipc
        if ipc is not None:
            try:
                ipc.interrupt()
            except Exception:
                pass
        # A loadfile write may still hold this lock until CancelIoEx returns.
        if self._lock.acquire(blocking=False):
            try:
                if not restarting:
                    self.cancel_load()
                for event, _ in self._pending.values():
                    event.set()
            finally:
                self._lock.release()

    def force_shutdown(self) -> None:
        try:
            self._terminate_process(self._process, time.monotonic())
        except MpvPlayerError:
            pass  # Termination requested. The caller reports a timed-out shutdown.

    def shutdown(self, timeout: float = 2.0) -> bool:
        deadline = time.monotonic() + max(0.0, float(timeout))
        return self.shutdown_until(deadline)

    def shutdown_until(self, deadline: float, *, restarting: bool = False) -> bool:
        def remaining():
            return max(0.0, deadline - time.monotonic())

        self.interrupt_shutdown(restarting=restarting)
        if not self._start_lock.acquire(timeout=remaining()):
            self.force_shutdown()
            return False
        try:
            ipc = self._ipc
            proc = self._process
            reader = self._reader

            def close_pipe():
                # Closing a Windows pipe drains outstanding overlapped I/O.
                # Keep that wait off the shutdown caller's thread.
                if proc is not None and proc.poll() is None and remaining():
                    try:
                        ipc.write(self._encode_command(["quit"], 0), timeout=min(1.0, remaining()))
                    except Exception:
                        pass
                try:
                    ipc.close()
                except Exception:
                    pass

            closer = None
            if ipc is not None:
                closer = threading.Thread(target=close_pipe, name="worldmedia-mpv-pipe-close", daemon=True)
                closer.start()
                closer.join(timeout=remaining())
            if reader is not None and reader.is_alive() and reader is not threading.current_thread():
                reader.join(timeout=remaining())
            if proc is not None and proc.poll() is None:
                try:
                    proc.wait(timeout=min(self._quit_wait, remaining()))
                except subprocess.TimeoutExpired:
                    self._terminate_process(proc, deadline)
            if (reader and reader.is_alive()) or (closer and closer.is_alive()):
                # Leave the stop signal set until the old reader has exited.
                return False
            if not self._lock.acquire(timeout=remaining()):
                return False
            try:
                for event, _holder in self._pending.values():
                    event.set()
                self._pending.clear()
                self._props.clear()
                self._flip_h = False
                self._hwdec = "auto-safe"
                self._audio_tracks = []
                self._subtitle_tracks = []
                callback_thread = self._callback_thread
                self._callback_thread = None
                if callback_thread is not None:
                    # Discard queued snapshots from the retired session.
                    while True:
                        try:
                            self._callback_queue.get_nowait()
                        except queue.Empty:
                            break
                    self._callback_queue.put_nowait(None)
            finally:
                self._lock.release()
            self._process = None
            self._ipc = None
            self._reader = None
            if self._shader_path is not None:
                try:
                    self._shader_path.unlink(missing_ok=True)
                except OSError:
                    pass  # A locked temporary file must not block shutdown.
                self._shader_path = None
            self._flip_property = None
        finally:
            self._start_lock.release()
        if callback_thread is not None and callback_thread is not threading.current_thread():
            callback_thread.join(timeout=min(1.0, remaining()))
            return not callback_thread.is_alive()
        return True
