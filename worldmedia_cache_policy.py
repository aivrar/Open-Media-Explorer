"""Safe disposable disk cache policy, auto-pruning, and manual purge.

Strictly touches ONLY disposable caches:
- ``<state_root>/cache`` (catalog snapshots, relayed artwork, local art/convert cache)
- ``<state_root>/webview2_browser_data/EBWebView/Default/{Cache,Code Cache,GPUCache}``

Never touches user state (favorites, settings, playlists, song log, starred songs,
station images, downloads, recordings) or Browser cookies/logins.
"""
from __future__ import annotations

import json
import os
import stat
import threading
import time
from contextlib import ExitStack
from pathlib import Path

from worldmedia_cache_fs import (
    delete_entry, directory_entries, open_directory, open_state_root, read_policy, valid_component,
)


CACHE_POLICY_FILENAME = "cache-policy.json"
ALLOWED_AGE_DAYS = (0, 3, 7, 14, 30, 60)
ALLOWED_SIZE_MB = (0, 100, 250, 500, 1024, 2048)
ALLOWED_REFRESH_HOURS = (0, 1, 3, 6, 12, 24, 72)

DEFAULT_CACHE_POLICY: dict[str, int | bool] = {
    "save_caches": True,
    "max_age_days": 14,
    "max_size_mb": 500,
    "catalog_refresh_hours": 6,
}

_POLICY_LOCK = threading.Lock()
_PRUNE_LOCK = threading.Lock()


_ACTIVE_COMPUTER_CACHE_DIRS = frozenset({"computer-video", "computer-convert"})


def normalize_cache_policy(raw: object) -> dict[str, int | bool]:
    src = raw if isinstance(raw, dict) else {}
    raw_save = src.get("save_caches", DEFAULT_CACHE_POLICY["save_caches"])
    save_caches = raw_save if type(raw_save) is bool else bool(DEFAULT_CACHE_POLICY["save_caches"])

    def pick_int(value: object, allowed: tuple[int, ...], default: int) -> int:
        if type(value) is bool:
            return default
        if type(value) is int:
            num = value
        elif isinstance(value, str) and value.strip().isdecimal():
            num = int(value.strip())
        else:
            return default
        return num if num in allowed else default

    return {
        "save_caches": save_caches,
        "max_age_days": pick_int(src.get("max_age_days"), ALLOWED_AGE_DAYS, int(DEFAULT_CACHE_POLICY["max_age_days"])),
        "max_size_mb": pick_int(src.get("max_size_mb"), ALLOWED_SIZE_MB, int(DEFAULT_CACHE_POLICY["max_size_mb"])),
        "catalog_refresh_hours": pick_int(
            src.get("catalog_refresh_hours"),
            ALLOWED_REFRESH_HOURS,
            int(DEFAULT_CACHE_POLICY["catalog_refresh_hours"]),
        ),
    }


def policy_path(state_root: Path) -> Path:
    return Path(state_root) / "state" / CACHE_POLICY_FILENAME


def _load_cache_policy_locked(state_root: Path, stopped=lambda: False) -> dict[str, int | bool]:
    try:
        with open_state_root(state_root, stopped) as root:
            data = json.loads(read_policy(root, CACHE_POLICY_FILENAME, stopped).decode("utf-8"))
    except (OSError, ValueError):
        return dict(DEFAULT_CACHE_POLICY)
    return normalize_cache_policy(data)


def load_cache_policy(state_root: Path) -> dict[str, int | bool]:
    with _POLICY_LOCK:
        return _load_cache_policy_locked(state_root)


def save_cache_policy(state_root: Path, body: object) -> dict[str, int | bool]:
    if not isinstance(body, dict):
        raise ValueError("Cache policy must be a JSON object.")
    path = policy_path(state_root)
    with _POLICY_LOCK:
        current = _load_cache_policy_locked(state_root)
        merged = {**current, **body}
        policy = normalize_cache_policy(merged)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(policy, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp, path)
    return policy


_BUCKETS = (
    ("app_cache", ("cache",)),
    ("browser_cache", ("webview2_browser_data", "EBWebView", "Default", "Cache")),
    ("browser_cache", ("webview2_browser_data", "EBWebView", "Default", "Code Cache")),
    ("browser_cache", ("webview2_browser_data", "EBWebView", "Default", "GPUCache")),
)


def _safe_bucket_dir(root, parts, stopped):
    # The root handle anchors all lookups. Each part must be a single name.
    return open_directory(root, parts, stopped)


def _iter_files(
    root, base, *, stopped, visited_dirs=None, protect_active_computer=False, scan_protected=False,
):
    pending = [()]
    while pending and not stopped():
        relative = pending.pop()
        children = []
        try:
            with _safe_bucket_dir(root, base + relative, stopped) as handle:
                protected_tree = protect_active_computer and relative and (
                    relative[0].casefold() in _ACTIVE_COMPUTER_CACHE_DIRS
                )
                if relative and visited_dirs is not None and not protected_tree:
                    visited_dirs.append((base, relative))
                for name, mode, size, modified in directory_entries(handle, stopped):
                    if stopped():
                        return
                    if not valid_component(name):
                        continue
                    if stat.S_ISDIR(mode):
                        protected = not relative and name.casefold() in _ACTIVE_COMPUTER_CACHE_DIRS
                        if scan_protected or not (protect_active_computer and protected):
                            children.append(relative + (name,))
                    elif stat.S_ISREG(mode):
                        yield relative + (name,), size, modified
        except OSError:
            pass
        pending.extend(reversed(children))


def _safe_unlink(root, base, relative, stopped):
    # Concatenating validated single components cannot replace the anchored
    # root or bucket. delete_entry reopens the entire chain without following links.
    return bool(relative) and delete_entry(root, base + relative, stopped)


def _remove_empty_dirs(root, visited_dirs, stopped):
    for base, relative in reversed(visited_dirs):
        if stopped():
            return
        delete_entry(root, base + relative, stopped, directory=True)


def _summary(policy, sizes, count):
    return {
        "policy": policy,
        "total_bytes": sizes["app_cache"] + sizes["browser_cache"],
        "app_cache_bytes": sizes["app_cache"],
        "browser_cache_bytes": sizes["browser_cache"],
        "file_count": count,
    }


def _stats(root, policy, stopped):
    sizes = {"app_cache": 0, "browser_cache": 0}
    count = 0
    if root is not None:
        for kind, base in _BUCKETS:
            for _, size, _ in _iter_files(root, base, stopped=stopped):
                sizes[kind] += size
                count += 1
    return None if stopped() else _summary(policy, sizes, count)


def cache_stats(state_root: Path) -> dict:
    policy = load_cache_policy(state_root)
    try:
        with open_state_root(state_root) as root:
            return _stats(root, policy, lambda: False)
    except (OSError, ValueError):
        return _stats(None, policy, lambda: False)


def prune_caches(
    state_root: Path,
    *,
    force_all: bool = False,
    now: float | None = None,
    protect_active_computer: bool = False,
    include_app_cache: bool = True,
    include_browser_cache: bool = True,
    compute_stats: bool = True,
    max_seconds: float | None = None,
    stop_event: threading.Event | None = None,
    on_computer_eviction=None,
    wait_for_lock: bool = True,
    only_when_disabled: bool = False,
) -> dict:
    """Serialize cache mutations and return post-prune stats when available."""
    deadline = None if max_seconds is None else time.monotonic() + max_seconds

    def stopped():
        return ((stop_event is not None and stop_event.is_set())
                or (deadline is not None and time.monotonic() >= deadline))

    def acquire(lock):
        if not wait_for_lock:
            return not stopped() and lock.acquire(blocking=False)
        if deadline is None and stop_event is None:
            return lock.acquire()
        while not stopped():
            timeout = 0.05 if deadline is None else max(0.0, min(0.05, deadline - time.monotonic()))
            if lock.acquire(timeout=timeout):
                return True
        return False

    result = {"removed_files": 0, "freed_bytes": 0, "stats": None}
    if not acquire(_PRUNE_LOCK):
        return result
    evicted = set()
    snapshot = None
    try:
        if not acquire(_POLICY_LOCK):
            return result
        try:
            if stopped():
                return result
            policy = _load_cache_policy_locked(state_root, stopped)
        finally:
            _POLICY_LOCK.release()
        if stopped() or (only_when_disabled and policy["save_caches"]):
            return result

        wipe_all = force_all or policy["save_caches"] is False
        max_age = int(policy["max_age_days"])
        current_time = time.time() if now is None else float(now)
        cutoff = current_time - max_age * 86400 if max_age else 0
        budget = int(policy["max_size_mb"]) * 1024 * 1024

        with ExitStack() as handles:
            try:
                root = handles.enter_context(open_state_root(state_root, stopped))
            except (OSError, ValueError):
                root = None
            if root is not None:
                def remove(base, relative, size):
                    if not _safe_unlink(root, base, relative, stopped):
                        return False
                    result["removed_files"] += 1
                    result["freed_bytes"] += size
                    if snapshot is not None:
                        kind = "app_cache" if base == ("cache",) else "browser_cache"
                        snapshot[f"{kind}_bytes"] -= size
                        snapshot["file_count"] -= 1
                        snapshot["total_bytes"] -= size
                    if base == ("cache",) and len(relative) == 2:
                        evicted.add(relative[0].casefold())
                    return True

                visited_dirs = []
                files = []
                bounded_stats = compute_stats and (max_seconds is not None or stop_event is not None)
                sizes = {"app_cache": 0, "browser_cache": 0}
                count = 0
                for kind, base in _BUCKETS:
                    enabled = include_app_cache if kind == "app_cache" else include_browser_cache
                    if not enabled and not bounded_stats:
                        continue
                    protect = kind == "app_cache" and protect_active_computer
                    for relative, size, modified in _iter_files(
                        root, base, stopped=stopped, visited_dirs=visited_dirs if enabled else None,
                        protect_active_computer=protect, scan_protected=bounded_stats,
                    ):
                        if bounded_stats:
                            sizes[kind] += size
                            count += 1
                        protected = protect and relative[0].casefold() in _ACTIVE_COMPUTER_CACHE_DIRS
                        if enabled and not (protected and len(relative) > 1):
                            files.append((base, relative, size, modified))
                if bounded_stats and not stopped():
                    snapshot = _summary(policy, sizes, count)
                kept = []
                total = 0
                for base, relative, size, mtime in files:
                    if stopped():
                        break
                    if wipe_all or (cutoff > 0 and mtime < cutoff):
                        if remove(base, relative, size):
                            continue
                    if not wipe_all and budget:
                        kept.append((base, relative, size, mtime))
                        total += size

                if total > budget and not stopped():
                    kept.sort(key=lambda item: item[3])
                    for base, relative, size, _ in kept:
                        if total <= budget or stopped():
                            break
                        if remove(base, relative, size):
                            total -= size

                _remove_empty_dirs(root, visited_dirs, stopped)
    finally:
        _PRUNE_LOCK.release()

    artwork = only_when_disabled or "computer-art" in evicted
    waveforms = only_when_disabled or "computer-waveforms" in evicted
    if (artwork or waveforms) and on_computer_eviction:
        on_computer_eviction(artwork=artwork, waveforms=waveforms)
    if compute_stats and not stopped() and acquire(_POLICY_LOCK):
        try:
            if not stopped():
                policy = _load_cache_policy_locked(state_root, stopped)
        finally:
            _POLICY_LOCK.release()
        try:
            with open_state_root(state_root, stopped) as root:
                result["stats"] = _stats(root, policy, stopped)
        except (OSError, ValueError):
            if not stopped():
                result["stats"] = _stats(None, policy, stopped)
    if result["stats"] is None:
        result["stats"] = snapshot
    return result
