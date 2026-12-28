"""Local desktop window placement, in WinForms working-area coordinates."""
from __future__ import annotations

import ctypes
import json
import os
from dataclasses import dataclass
from pathlib import Path

from worldmedia_runtime import _atomic_write_json


FILENAME = "window-state.json"
Rect = tuple[int, int, int, int]


@dataclass(frozen=True)
class WindowBounds:
    x: int
    y: int
    width: int
    height: int
    maximized: bool
    min_size: tuple[int, int]


def _valid(state) -> bool:
    return (
        isinstance(state, dict)
        and all(type(state.get(key)) is int for key in ("v", "x", "y", "width", "height"))
        and state["v"] == 1 and state["width"] > 0 and state["height"] > 0
        and isinstance(state.get("maximized"), bool)
    )


def load_window_state(state_dir: Path) -> dict | None:
    path = state_dir / FILENAME
    try:
        if path.stat().st_size > 4096:
            return None
        state = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, RecursionError):
        return None
    return state if _valid(state) else None


def save_window_state(state_dir: Path, state: dict) -> None:
    if not _valid(state):
        raise ValueError("Invalid window placement")
    _atomic_write_json(state_dir / FILENAME, state)


def dpi_scale(form=None) -> float:
    """Use the window DPI once a handle exists, otherwise the startup DPI."""
    if form is not None:
        # Match pywebview. DeviceDpi can still be 96 on a scaled WinForms HWND.
        try:
            hwnd = ctypes.c_void_p(form.Handle.ToInt64())
            dpi = ctypes.windll.user32.GetDpiForWindow(hwnd)
            if dpi:
                return dpi / 96
        except (AttributeError, OSError):
            pass
        dpi = getattr(form, "DeviceDpi", 0)
        if isinstance(dpi, int) and dpi > 0:
            return dpi / 96
    if os.name == "nt":
        try:
            return (ctypes.windll.user32.GetDpiForSystem() or 96) / 96
        except (AttributeError, OSError):
            pass
    return 1.0


def resolve_window_bounds(saved, monitors, primary: Rect, default_size=(1280, 860),
                          min_size=(980, 660), *, scale=1.0) -> WindowBounds:
    """Scale only logical preferences. Saved and working-area rects are physical."""
    monitor = primary
    valid = _valid(saved)
    center = True
    width, height = (round(value * scale) for value in default_size)
    min_size = tuple(round(value * scale) for value in min_size)
    if valid:
        x, y, width, height = (saved[key] for key in ("x", "y", "width", "height"))
        largest = 0
        for area in (primary, *monitors):
            left, top, w, h = area
            visible_w = min(x + width, left + w) - max(x, left)
            visible_h = min(y + height, top + h) - max(y, top)
            if visible_w <= 0 or visible_h <= 0 or visible_w * visible_h <= largest:
                continue
            largest = visible_w * visible_h
            center = visible_w < 100 or visible_h < 60
            monitor = primary if center else area

    left, top, w, h = monitor
    # A secondary display may itself be smaller than the primary minimum.
    min_w, min_h = min(min_size[0], primary[2], w), min(min_size[1], primary[3], h)
    width, height = min(w, max(min_w, width)), min(h, max(min_h, height))
    if center:
        x, y = left + (w - width) // 2, top + (h - height) // 2
    else:
        x = min(max(x, left), left + w - width)
        y = min(max(y, top), top + h - height)
    return WindowBounds(x, y, width, height, valid and saved["maximized"], (min_w, min_h))


def rectangle_tuple(rect) -> Rect:
    return rect.X, rect.Y, rect.Width, rect.Height


def state_from_bounds(bounds, maximized: bool) -> dict:
    x, y, width, height = rectangle_tuple(bounds)
    return dict(v=1, x=x, y=y, width=width, height=height, maximized=maximized)


def capture_window_state(form, fullscreen_window) -> dict | None:
    if fullscreen_window.is_fullscreen():
        return None
    mode = str(form.WindowState)
    if mode not in ("Normal", "Maximized"):
        return None
    maximized = mode == "Maximized"
    state = state_from_bounds(form.RestoreBounds if maximized else form.Bounds, maximized)
    return state if _valid(state) else None
