"""Windows display wake-lock and monitor sleep control.

Uses one dedicated daemon thread for ``SetThreadExecutionState`` because Windows
scopes execution-state assertions to the calling thread. Calling it from an
ephemeral HTTP handler thread would drop the assertion as soon as the thread
exited.
"""
from __future__ import annotations

import ctypes
import os
import threading
from typing import Callable


ES_CONTINUOUS = 0x80000000
ES_SYSTEM_REQUIRED = 0x00000001
ES_DISPLAY_REQUIRED = 0x00000002

HWND_BROADCAST = 0xFFFF
WM_SYSCOMMAND = 0x0112
SC_MONITORPOWER = 0xF170
MONITOR_POWER_OFF = 2


def _default_set_execution_state(flags: int) -> bool:
    if os.name != "nt":
        return False
    try:
        kernel32 = ctypes.windll.kernel32
        return bool(kernel32.SetThreadExecutionState(ctypes.c_uint32(flags)))
    except Exception:
        return False


def _default_turn_off_monitor() -> bool:
    if os.name != "nt":
        return False
    try:
        user32 = ctypes.windll.user32
        return bool(user32.PostMessageW(
            ctypes.c_void_p(HWND_BROADCAST),
            ctypes.c_uint(WM_SYSCOMMAND),
            ctypes.c_size_t(SC_MONITORPOWER),
            ctypes.c_ssize_t(MONITOR_POWER_OFF),
        ))
    except Exception:
        return False


class PowerController:
    """Thread-safe display wake-lock and monitor-off controller."""

    def __init__(
        self,
        *,
        set_execution_state: Callable[[int], bool] | None = None,
        turn_off_monitor: Callable[[], bool] | None = None,
    ) -> None:
        self._set_execution_state = set_execution_state or _default_set_execution_state
        self._turn_off_monitor = turn_off_monitor or _default_turn_off_monitor
        self._cond = threading.Condition()
        self._desired = False
        self._applied = False
        self._closed = False
        self._thread: threading.Thread | None = None

    def _ensure_thread_locked(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._thread = threading.Thread(
            target=self._worker,
            name="worldmedia-power-wake",
            daemon=True,
        )
        self._thread.start()

    def _worker(self) -> None:
        while True:
            with self._cond:
                while not self._closed and self._desired == self._applied:
                    self._cond.wait()
                closing = self._closed
                target = False if closing else self._desired
                needs_update = target != self._applied
                self._applied = target
            if needs_update:
                flags = (
                    ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED
                    if target
                    else ES_CONTINUOUS
                )
                try:
                    self._set_execution_state(flags)
                except Exception:
                    pass
            with self._cond:
                self._cond.notify_all()
            if closing:
                return

    def set_keep_awake(self, active: bool) -> dict:
        if not isinstance(active, bool):
            raise ValueError("Keep-awake state must be a boolean.")
        with self._cond:
            if self._closed:
                return {"keep_awake": False}
            self._desired = active
            if active or (self._thread is not None and self._thread.is_alive()):
                self._ensure_thread_locked()
                self._cond.notify_all()
                self._cond.wait_for(lambda: self._closed or self._applied == active, timeout=2.0)
            return {"keep_awake": bool(self._applied)}

    def turn_off_monitor(self) -> dict:
        self.set_keep_awake(False)
        sent = False
        try:
            sent = bool(self._turn_off_monitor())
        except Exception:
            sent = False
        return {"keep_awake": False, "monitor_off_sent": sent}

    def status(self) -> dict:
        with self._cond:
            return {"keep_awake": bool(self._applied)}

    def shutdown(self, timeout: float = 2.0) -> bool:
        with self._cond:
            self._closed = True
            self._desired = False
            thread = self._thread
            self._cond.notify_all()
        if thread is not None and thread.is_alive():
            thread.join(timeout=timeout)
            return not thread.is_alive()
        return True
