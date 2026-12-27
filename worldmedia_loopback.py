"""Pure-ctypes Windows WASAPI Process Loopback audio tap for the Browser tab.

Captures 48 kHz mono float32 PCM from only the built-in browser WebView2
process tree (Windows 10 2004+ / Windows 11) so the Visualizer and player-bar
sound meter can react to web audio without touching any other Windows app or
requiring third-party packages.
"""
from __future__ import annotations

import array
import ctypes
import os
import struct
import threading
import time
import uuid


PCM_SAMPLE_RATE = 48000
PCM_SAMPLES = 2048
IDLE_STOP_SECONDS = 3.0
ACTIVATE_TIMEOUT_SECONDS = 4.0
POLL_SLEEP_SECONDS = 0.01

_COINIT_MULTITHREADED = 0x0
_VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK = "VAD\\Process_Loopback"
_AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK = 1
_PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE = 0
_VT_BLOB = 65
_AUDCLNT_SHAREMODE_SHARED = 0
_AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000
_AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM = 0x80000000
_AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY = 0x08000000
_AUDCLNT_BUFFERFLAGS_SILENT = 0x2
_WAVE_FORMAT_IEEE_FLOAT = 3
_E_NOINTERFACE = -2147467262
_RPC_E_CHANGED_MODE = -2147417850
_ZERO_FRAME_BYTES = b"\x00" * (PCM_SAMPLES * 4)


def _windows_process_loopback_supported() -> bool:
    if os.name != "nt":
        return False
    try:
        version = os.sys.getwindowsversion()  # type: ignore[attr-defined]
        return (version.major, version.build) >= (10, 19041)
    except Exception:
        return False


if os.name == "nt":
    from ctypes import wintypes

    class _GUID(ctypes.Structure):
        _fields_ = [
            ("Data1", wintypes.DWORD),
            ("Data2", wintypes.WORD),
            ("Data3", wintypes.WORD),
            ("Data4", ctypes.c_ubyte * 8),
        ]

        @classmethod
        def from_str(cls, text: str) -> "_GUID":
            return cls.from_buffer_copy(uuid.UUID(text).bytes_le)

    class _AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS(ctypes.Structure):
        _fields_ = [
            ("TargetProcessId", wintypes.DWORD),
            ("ProcessLoopbackMode", wintypes.DWORD),
        ]

    class _AUDIOCLIENT_ACTIVATION_PARAMS(ctypes.Structure):
        _fields_ = [
            ("ActivationType", wintypes.DWORD),
            ("ProcessLoopbackParams", _AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS),
        ]

    class _BLOB(ctypes.Structure):
        _fields_ = [
            ("cbSize", wintypes.ULONG),
            ("pBlobData", ctypes.c_void_p),
        ]

    class _PROPVARIANT(ctypes.Structure):
        _fields_ = [
            ("vt", wintypes.WORD),
            ("wReserved1", wintypes.WORD),
            ("wReserved2", wintypes.WORD),
            ("wReserved3", wintypes.WORD),
            ("blob", _BLOB),
        ]

    class _WAVEFORMATEX(ctypes.Structure):
        _pack_ = 1
        _fields_ = [
            ("wFormatTag", wintypes.WORD),
            ("nChannels", wintypes.WORD),
            ("nSamplesPerSec", wintypes.DWORD),
            ("nAvgBytesPerSec", wintypes.DWORD),
            ("nBlockAlign", wintypes.WORD),
            ("wBitsPerSample", wintypes.WORD),
            ("cbSize", wintypes.WORD),
        ]

    _QI_FUNC = ctypes.WINFUNCTYPE(
        ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(_GUID), ctypes.POINTER(ctypes.c_void_p)
    )
    _ADDREF_FUNC = ctypes.WINFUNCTYPE(wintypes.ULONG, ctypes.c_void_p)
    _RELEASE_FUNC = ctypes.WINFUNCTYPE(wintypes.ULONG, ctypes.c_void_p)
    _COMPLETED_FUNC = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_void_p)

    class _CompletionHandlerVtbl(ctypes.Structure):
        _fields_ = [
            ("QueryInterface", _QI_FUNC),
            ("AddRef", _ADDREF_FUNC),
            ("Release", _RELEASE_FUNC),
            ("ActivateCompleted", _COMPLETED_FUNC),
        ]

    class _CompletionHandlerObj(ctypes.Structure):
        _fields_ = [("lpVtbl", ctypes.POINTER(_CompletionHandlerVtbl))]

    _IID_IUNKNOWN = _GUID.from_str("00000000-0000-0000-C000-000000000046")
    _IID_IAGILEOBJECT = _GUID.from_str("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90")
    _IID_COMPLETION_HANDLER = _GUID.from_str("41D949AB-9862-444A-80F6-C261334DA5EB")
    _IID_IAUDIOCLIENT = _GUID.from_str("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2")
    _IID_IAUDIOCAPTURECLIENT = _GUID.from_str("C8ADBD64-E71E-48a0-A4DE-185C395CD317")

    def _vtbl_call(com_ptr: ctypes.c_void_p, index: int, restype, *argtypes_and_args):
        vtbl_ptr = ctypes.cast(com_ptr, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
        fn_addr = vtbl_ptr[index]
        argtypes = [ctypes.c_void_p] + [t for t, _ in argtypes_and_args]
        args = [com_ptr] + [v for _, v in argtypes_and_args]
        return ctypes.WINFUNCTYPE(restype, *argtypes)(fn_addr)(*args)

    def _guid_bytes(guid: _GUID) -> bytes:
        return ctypes.string_at(ctypes.byref(guid), 16)


class PcmRingBuffer:
    """Thread-safe circular float32 buffer holding the latest ``size`` samples."""

    def __init__(self, size: int = PCM_SAMPLES) -> None:
        self.size = int(size)
        self._samples = array.array("f", [0.0]) * self.size
        self._pos = 0
        self._seq = 0
        self._has_audio = False
        self._lock = threading.Lock()

    def write_bytes(self, raw: bytes, *, silent: bool = False) -> None:
        count = len(raw) // 4
        if count <= 0:
            return
        with self._lock:
            if silent:
                if not self._has_audio:
                    return
                if count >= self.size:
                    self._samples = array.array("f", [0.0]) * self.size
                    self._pos = 0
                else:
                    end = self._pos + count
                    if end <= self.size:
                        self._samples[self._pos:end] = array.array("f", [0.0]) * count
                        self._pos = end % self.size
                    else:
                        first = self.size - self._pos
                        second = count - first
                        self._samples[self._pos:self.size] = array.array("f", [0.0]) * first
                        self._samples[0:second] = array.array("f", [0.0]) * second
                        self._pos = second
                self._seq += 1
                return
            incoming = array.array("f")
            incoming.frombytes(raw[:count * 4])
            if count >= self.size:
                self._samples[:] = incoming[-self.size:]
                self._pos = 0
            else:
                end = self._pos + count
                if end <= self.size:
                    self._samples[self._pos:end] = incoming
                    self._pos = end % self.size
                else:
                    first = self.size - self._pos
                    self._samples[self._pos:self.size] = incoming[:first]
                    self._samples[0:count - first] = incoming[first:]
                    self._pos = count - first
            self._has_audio = True
            self._seq += 1

    def clear(self) -> None:
        with self._lock:
            self._samples = array.array("f", [0.0]) * self.size
            self._pos = 0
            self._has_audio = False
            self._seq += 1

    def snapshot(self) -> tuple[int, bytes, bool]:
        with self._lock:
            if not self._has_audio:
                zero = _ZERO_FRAME_BYTES if self.size == PCM_SAMPLES else (b"\x00" * (self.size * 4))
                return self._seq, zero, False
            pos = self._pos
            ordered = self._samples[pos:] + self._samples[:pos] if pos else self._samples
            return self._seq, ordered.tobytes(), True


_ACTIVE_COM_HANDLERS_LOCK = threading.Lock()
_ACTIVE_COM_HANDLERS: dict[int, dict] = {}
_WANTED_HANDLER_GUIDS: frozenset = frozenset()
if os.name == "nt":
    _WANTED_HANDLER_GUIDS = frozenset({
        _guid_bytes(_IID_IUNKNOWN),
        _guid_bytes(_IID_IAGILEOBJECT),
        _guid_bytes(_IID_COMPLETION_HANDLER),
    })


def _com_handler_qi(this, riid, ppv):
    key = int(this or 0)
    if _guid_bytes(riid.contents) in _WANTED_HANDLER_GUIDS:
        with _ACTIVE_COM_HANDLERS_LOCK:
            entry = _ACTIVE_COM_HANDLERS.get(key)
            if entry is not None:
                entry["refcount"] += 1
        ppv[0] = this
        return 0
    ppv[0] = None
    return _E_NOINTERFACE


def _com_handler_addref(this):
    key = int(this or 0)
    with _ACTIVE_COM_HANDLERS_LOCK:
        entry = _ACTIVE_COM_HANDLERS.get(key)
        if entry is None:
            return 0
        entry["refcount"] += 1
        return entry["refcount"]


def _com_handler_release(this):
    key = int(this or 0)
    with _ACTIVE_COM_HANDLERS_LOCK:
        entry = _ACTIVE_COM_HANDLERS.get(key)
        if entry is None:
            return 0
        entry["refcount"] -= 1
        remaining = entry["refcount"]
        if remaining <= 0:
            _ACTIVE_COM_HANDLERS.pop(key, None)
            return 0
        return remaining


def _com_handler_completed(this, op_ptr):
    key = int(this or 0)
    with _ACTIVE_COM_HANDLERS_LOCK:
        entry = _ACTIVE_COM_HANDLERS.get(key)
    hr_act = ctypes.c_long()
    iface = ctypes.c_void_p()
    hr_get = _vtbl_call(
        op_ptr,
        3,
        ctypes.c_long,
        (ctypes.POINTER(ctypes.c_long), ctypes.byref(hr_act)),
        (ctypes.POINTER(ctypes.c_void_p), ctypes.byref(iface)),
    )
    if entry is None:
        if iface.value:
            try:
                _vtbl_call(iface, 2, wintypes.ULONG)
            except Exception:
                pass
        return 0
    late = False
    with entry["state_lock"]:
        if entry["abandoned"]:
            late = True
        else:
            entry["activate_result"][0] = hr_get
            entry["activate_result"][1] = hr_act.value
            entry["client"].value = iface.value
    if late and iface.value:
        try:
            _vtbl_call(iface, 2, wintypes.ULONG)
        except Exception:
            pass
    entry["done"].set()
    return 0


# Immortal module-level COM callbacks + vtable so ffi_closure is never freed on stack.
if os.name == "nt":
    _IMMORTAL_QI_CB = _QI_FUNC(_com_handler_qi)
    _IMMORTAL_ADDREF_CB = _ADDREF_FUNC(_com_handler_addref)
    _IMMORTAL_RELEASE_CB = _RELEASE_FUNC(_com_handler_release)
    _IMMORTAL_COMPLETED_CB = _COMPLETED_FUNC(_com_handler_completed)
    _IMMORTAL_VTBL = _CompletionHandlerVtbl(
        _IMMORTAL_QI_CB,
        _IMMORTAL_ADDREF_CB,
        _IMMORTAL_RELEASE_CB,
        _IMMORTAL_COMPLETED_CB,
    )
else:
    _IMMORTAL_VTBL = None


class ProcessAudioLoopback:
    """On-demand WASAPI Process Loopback capture for a single target PID tree."""

    def __init__(self, *, idle_timeout: float = IDLE_STOP_SECONDS) -> None:
        self._idle_timeout = max(0.5, float(idle_timeout))
        self._supported = _windows_process_loopback_supported()
        self._ring = PcmRingBuffer(PCM_SAMPLES)
        self._lock = threading.Lock()
        self._target_pid = 0
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._retired_workers: set[threading.Thread] = set()
        self._last_read = 0.0
        self._active = False
        self._closed = False
        self._fail_count = 0
        self._retry_after = 0.0
        self._last_error = ""

    @property
    def available(self) -> bool:
        return self._supported

    @property
    def active(self) -> bool:
        with self._lock:
            return self._active

    @property
    def last_error(self) -> str:
        with self._lock:
            return self._last_error

    def _retire_worker_locked(self) -> threading.Thread | None:
        self._stop_event.set()
        thread = self._thread
        self._thread = None
        self._active = False
        self._ring.clear()
        if thread is not None:
            self._retired_workers.add(thread)
        self._retired_workers = {worker for worker in self._retired_workers if worker.is_alive()}
        return thread

    def set_target_pid(self, pid: int, *, wait: bool = True) -> None:
        new_pid = int(pid) if pid and int(pid) > 0 else 0
        with self._lock:
            if new_pid == self._target_pid:
                return
            self._target_pid = new_pid
            self._fail_count = 0
            self._retry_after = 0.0
            thread_to_join = self._retire_worker_locked()
        if wait and thread_to_join is not None and thread_to_join.is_alive():
            thread_to_join.join(timeout=1.0)

    def ensure_running(self, pid: int | None = None) -> bool:
        if not self._supported:
            return False
        if pid is not None:
            self.set_target_pid(pid)
        now = time.monotonic()
        with self._lock:
            if self._closed or self._target_pid <= 0:
                return False
            if now < self._retry_after:
                return False
            self._last_read = now
            if self._thread is not None and self._thread.is_alive():
                return True
            # An idle worker can exit without being explicitly retired.
            self._ring.clear()
            self._stop_event = threading.Event()
            stop_event = self._stop_event
            target_pid = self._target_pid
            thread = threading.Thread(
                target=self._capture_loop,
                args=(target_pid, stop_event),
                name="worldmedia-wasapi-loopback",
                daemon=True,
            )
            self._thread = thread
            thread.start()
            return True

    def read_packet(self, *, pid: int | None = None, since_seq: int = -1) -> tuple[int, int, bytes] | None:
        """Return ``(seq, sample_rate, pcm_bytes)`` or None when unchanged/unavailable."""
        if not self.ensure_running(pid):
            return None
        seq, raw, _has_audio = self._ring.snapshot()
        if seq == since_seq:
            return None
        return seq, PCM_SAMPLE_RATE, raw

    def encode_binary_packet(self, *, pid: int | None = None, since_seq: int = -1) -> bytes | None:
        packet = self.read_packet(pid=pid, since_seq=since_seq)
        if packet is None:
            return None
        seq, rate, raw = packet
        return struct.pack("<II", seq & 0xFFFFFFFF, rate) + raw

    def request_stop(self) -> None:
        """Signal capture shutdown without blocking the caller (e.g. UI thread)."""
        with self._lock:
            self._retire_worker_locked()

    def close_async(self) -> None:
        """Permanently prevent new capture threads without blocking the caller."""
        with self._lock:
            self._closed = True
            self._retire_worker_locked()

    def stop(self, timeout: float = 2.0, *, permanent: bool = False) -> bool:
        deadline = time.monotonic() + max(0.0, float(timeout))
        with self._lock:
            if permanent:
                self._closed = True
            self._retire_worker_locked()
            workers = self._retired_workers.copy()
        for worker in workers:
            worker.join(timeout=max(0.0, deadline - time.monotonic()))
        with self._lock:
            finished = {worker for worker in workers if not worker.is_alive()}
            self._retired_workers.difference_update(finished)
            return finished == workers

    def _write_samples(self, raw: bytes, *, silent: bool) -> bool:
        # Keep the ownership check and write atomic with session changes and ring clears.
        with self._lock:
            if self._thread is not threading.current_thread() or self._stop_event.is_set():
                return False
            self._ring.write_bytes(raw, silent=silent)
            return True

    def _record_failure(self, message: str) -> None:
        with self._lock:
            if self._thread is not threading.current_thread():
                return
            self._last_error = message
            self._fail_count += 1
            delay = min(5.0, 0.5 * (2 ** min(self._fail_count - 1, 4)))
            self._retry_after = time.monotonic() + delay

    def _capture_loop(self, target_pid: int, stop_event: threading.Event) -> None:
        if os.name != "nt" or _IMMORTAL_VTBL is None:
            return
        ole32 = ctypes.WinDLL("ole32", use_last_error=False)
        ole32.CoInitializeEx.argtypes = [ctypes.c_void_p, wintypes.DWORD]
        ole32.CoInitializeEx.restype = ctypes.c_long
        mmdevapi = ctypes.WinDLL("mmdevapi", use_last_error=False)
        mmdevapi.ActivateAudioInterfaceAsync.argtypes = [
            wintypes.LPCWSTR,
            ctypes.POINTER(_GUID),
            ctypes.POINTER(_PROPVARIANT),
            ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_void_p),
        ]
        mmdevapi.ActivateAudioInterfaceAsync.restype = ctypes.c_long

        hr_co = ole32.CoInitializeEx(None, _COINIT_MULTITHREADED)
        com_inited = hr_co in (0, 1)
        if not com_inited and hr_co != _RPC_E_CHANGED_MODE:
            self._record_failure(f"CoInitializeEx failed (0x{hr_co & 0xFFFFFFFF:08X})")
            return

        client = ctypes.c_void_p()
        capture = ctypes.c_void_p()
        op = ctypes.c_void_p()
        started = False
        current_thread = threading.current_thread()
        handler_addr = 0
        state_lock = threading.Lock()
        entry: dict | None = None
        try:
            done = threading.Event()
            activate_result = [0, 0]
            handler = _CompletionHandlerObj(ctypes.pointer(_IMMORTAL_VTBL))
            handler_addr = ctypes.addressof(handler)
            entry = {
                "handler": handler,
                "refcount": 1,
                "done": done,
                "state_lock": state_lock,
                "abandoned": False,
                "activate_result": activate_result,
                "client": client,
            }
            with _ACTIVE_COM_HANDLERS_LOCK:
                _ACTIVE_COM_HANDLERS[handler_addr] = entry

            params = _AUDIOCLIENT_ACTIVATION_PARAMS()
            params.ActivationType = _AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK
            params.ProcessLoopbackParams.TargetProcessId = target_pid
            params.ProcessLoopbackParams.ProcessLoopbackMode = _PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE

            pv = _PROPVARIANT()
            pv.vt = _VT_BLOB
            pv.blob.cbSize = ctypes.sizeof(params)
            pv.blob.pBlobData = ctypes.addressof(params)

            hr = mmdevapi.ActivateAudioInterfaceAsync(
                _VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
                ctypes.byref(_IID_IAUDIOCLIENT),
                ctypes.byref(pv),
                ctypes.byref(handler),
                ctypes.byref(op),
            )
            if hr != 0:
                with state_lock:
                    entry["abandoned"] = True
                self._record_failure(f"ActivateAudioInterfaceAsync failed (0x{hr & 0xFFFFFFFF:08X})")
                return
            deadline = time.monotonic() + ACTIVATE_TIMEOUT_SECONDS
            while not done.is_set():
                if stop_event.is_set():
                    with state_lock:
                        entry["abandoned"] = True
                    return
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    with state_lock:
                        entry["abandoned"] = True
                    self._record_failure("ActivateAudioInterfaceAsync timed out")
                    return
                done.wait(min(0.05, remaining))
            if activate_result[0] != 0 or activate_result[1] != 0 or not client.value:
                self._record_failure(
                    f"Process loopback activation failed "
                    f"(0x{activate_result[1] & 0xFFFFFFFF:08X})"
                )
                return

            wfx = _WAVEFORMATEX()
            wfx.wFormatTag = _WAVE_FORMAT_IEEE_FLOAT
            wfx.nChannels = 1
            wfx.nSamplesPerSec = PCM_SAMPLE_RATE
            wfx.wBitsPerSample = 32
            wfx.nBlockAlign = 4
            wfx.nAvgBytesPerSec = PCM_SAMPLE_RATE * 4
            wfx.cbSize = 0

            flags = (
                _AUDCLNT_STREAMFLAGS_LOOPBACK
                | _AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
                | _AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY
            )
            hr = _vtbl_call(
                client,
                3,  # IAudioClient::Initialize
                ctypes.c_long,
                (wintypes.DWORD, _AUDCLNT_SHAREMODE_SHARED),
                (wintypes.DWORD, flags),
                (ctypes.c_longlong, 200_000),  # 20 ms
                (ctypes.c_longlong, 0),
                (ctypes.POINTER(_WAVEFORMATEX), ctypes.byref(wfx)),
                (ctypes.c_void_p, None),
            )
            if hr != 0:
                self._record_failure(f"IAudioClient::Initialize failed (0x{hr & 0xFFFFFFFF:08X})")
                return

            hr = _vtbl_call(
                client,
                14,  # IAudioClient::GetService
                ctypes.c_long,
                (ctypes.POINTER(_GUID), ctypes.byref(_IID_IAUDIOCAPTURECLIENT)),
                (ctypes.POINTER(ctypes.c_void_p), ctypes.byref(capture)),
            )
            if hr != 0 or not capture.value:
                self._record_failure(f"GetService(IAudioCaptureClient) failed (0x{hr & 0xFFFFFFFF:08X})")
                return

            hr = _vtbl_call(client, 10, ctypes.c_long)  # IAudioClient::Start
            if hr != 0:
                self._record_failure(f"IAudioClient::Start failed (0x{hr & 0xFFFFFFFF:08X})")
                return
            started = True
            with self._lock:
                if self._thread is not current_thread or stop_event.is_set():
                    return
                self._active = True
                self._fail_count = 0
                self._retry_after = 0.0
                self._last_error = ""

            pkt_frames = wintypes.UINT(0)
            data_ptr = ctypes.c_void_p()
            num_frames = wintypes.UINT(0)
            buf_flags = wintypes.DWORD(0)
            while not stop_event.is_set():
                with self._lock:
                    idle = (time.monotonic() - self._last_read) > self._idle_timeout
                if idle:
                    break
                hr = _vtbl_call(
                    capture,
                    5,  # IAudioCaptureClient::GetNextPacketSize
                    ctypes.c_long,
                    (ctypes.POINTER(wintypes.UINT), ctypes.byref(pkt_frames)),
                )
                if hr != 0:
                    self._record_failure(f"GetNextPacketSize failed (0x{hr & 0xFFFFFFFF:08X})")
                    break
                if pkt_frames.value == 0:
                    stop_event.wait(POLL_SLEEP_SECONDS)
                    continue
                while pkt_frames.value > 0 and not stop_event.is_set():
                    hr = _vtbl_call(
                        capture,
                        3,  # IAudioCaptureClient::GetBuffer
                        ctypes.c_long,
                        (ctypes.POINTER(ctypes.c_void_p), ctypes.byref(data_ptr)),
                        (ctypes.POINTER(wintypes.UINT), ctypes.byref(num_frames)),
                        (ctypes.POINTER(wintypes.DWORD), ctypes.byref(buf_flags)),
                        (ctypes.c_void_p, None),
                        (ctypes.c_void_p, None),
                    )
                    if hr != 0:
                        pkt_frames.value = 0
                        break
                    frames_got = int(num_frames.value)
                    try:
                        if frames_got > 0:
                            silent = bool(buf_flags.value & _AUDCLNT_BUFFERFLAGS_SILENT) or not data_ptr.value
                            byte_len = frames_got * 4
                            raw = b"\x00" * byte_len if silent else ctypes.string_at(data_ptr.value, byte_len)
                            if not self._write_samples(raw, silent=silent):
                                break
                    finally:
                        _vtbl_call(capture, 4, ctypes.c_long, (wintypes.UINT, frames_got))  # ReleaseBuffer
                    hr = _vtbl_call(
                        capture,
                        5,
                        ctypes.c_long,
                        (ctypes.POINTER(wintypes.UINT), ctypes.byref(pkt_frames)),
                    )
                    if hr != 0:
                        pkt_frames.value = 0
                        break
        except Exception as exc:
            self._record_failure(f"{type(exc).__name__}: {exc}")
        finally:
            if entry is not None:
                with state_lock:
                    entry["abandoned"] = True
            if started and client.value:
                try:
                    _vtbl_call(client, 11, ctypes.c_long)  # IAudioClient::Stop
                except Exception:
                    pass
            for ptr in (capture, client, op):
                if ptr.value:
                    try:
                        _vtbl_call(ptr, 2, wintypes.ULONG)  # IUnknown::Release
                    except Exception:
                        pass
            if handler_addr:
                try:
                    _com_handler_release(handler_addr)
                except Exception:
                    pass
            with self._lock:
                if self._thread is current_thread:
                    self._active = False
            if com_inited:
                try:
                    ole32.CoUninitialize()
                except Exception:
                    pass
