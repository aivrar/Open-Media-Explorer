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
from pathlib import Path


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


_ACTIVE_COMPUTER_CACHE_DIRS = frozenset({"computer-video", "computer-convert"})
_FILE_ATTRIBUTE_REPARSE_POINT = 0x0400


def normalize_cache_policy(raw: object) -> dict[str, int | bool]:
    src = raw if isinstance(raw, dict) else {}
    raw_save = src.get("save_caches", DEFAULT_CACHE_POLICY["save_caches"])
    save_caches = raw_save if type(raw_save) is bool else bool(DEFAULT_CACHE_POLICY["save_caches"])

    def pick_int(value: object, allowed: tuple[int, ...], default: int) -> int:
        if type(value) is bool:
            return default
        if type(value) is int:
            num = value
        elif isinstance(value, str) and value.strip().isdigit():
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


def _load_cache_policy_locked(state_root: Path) -> dict[str, int | bool]:
    path = policy_path(state_root)
    if not path.is_file():
        return dict(DEFAULT_CACHE_POLICY)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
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


def _is_reparse_or_symlink(path: Path) -> bool:
    try:
        st = os.lstat(path)
    except OSError:
        return True
    if stat.S_ISLNK(st.st_mode):
        return True
    attrs = getattr(st, "st_file_attributes", 0)
    return bool(attrs & _FILE_ATTRIBUTE_REPARSE_POINT)


def _is_within(path: Path, base: Path) -> bool:
    try:
        return path.resolve().is_relative_to(base.resolve())
    except OSError:
        return False


def _safe_bucket_dir(state_root: Path, rel_parts: tuple[str, ...]) -> Path | None:
    """Verify every path component from ``state_root`` down to the bucket is non-reparse and contained."""
    root = Path(state_root)
    if not root.exists() or _is_reparse_or_symlink(root) or not root.is_dir():
        return None
    current = root
    for part in rel_parts:
        current = current / part
        if not current.exists() or _is_reparse_or_symlink(current) or not current.is_dir():
            return None
        if not _is_within(current, root):
            return None
    return current


def _safe_unlink(file_path: Path, base: Path, state_root: Path) -> bool:
    """Re-verify every ancestor and leaf right before unlink to close junction TOCTOU windows."""
    try:
        if not _is_within(file_path, base) or not _is_within(file_path, state_root):
            return False
        cur = file_path
        while True:
            if _is_reparse_or_symlink(cur):
                return False
            if cur == base or cur == state_root or cur.parent == cur:
                break
            cur = cur.parent
        st = os.lstat(file_path)
        if not stat.S_ISREG(st.st_mode):
            return False
        file_path.unlink()
        return True
    except OSError:
        return False


def _disposable_cache_buckets(state_root: Path) -> dict[str, list[Path]]:
    app_dir = _safe_bucket_dir(state_root, ("cache",))
    browser_dirs = [
        d for rel in (
            ("webview2_browser_data", "EBWebView", "Default", "Cache"),
            ("webview2_browser_data", "EBWebView", "Default", "Code Cache"),
            ("webview2_browser_data", "EBWebView", "Default", "GPUCache"),
        )
        if (d := _safe_bucket_dir(state_root, rel)) is not None
    ]
    return {
        "app_cache": [app_dir] if app_dir is not None else [],
        "browser_cache": browser_dirs,
    }


def _iter_files(
    directories: list[Path],
    *,
    skip_subdirs: frozenset[str] = frozenset(),
) -> list[tuple[Path, Path, int, float]]:
    entries: list[tuple[Path, Path, int, float]] = []
    for base in directories:
        if not base.exists() or _is_reparse_or_symlink(base) or not base.is_dir():
            continue
        for dirpath, dirnames, filenames in os.walk(base, followlinks=False):
            current_dir = Path(dirpath)
            if current_dir != base and (_is_reparse_or_symlink(current_dir) or not _is_within(current_dir, base)):
                dirnames[:] = []
                continue
            safe_dirs: list[str] = []
            for dname in dirnames:
                if current_dir == base and dname in skip_subdirs:
                    continue
                child = current_dir / dname
                if not _is_reparse_or_symlink(child) and _is_within(child, base):
                    safe_dirs.append(dname)
            dirnames[:] = safe_dirs
            for name in filenames:
                file_path = current_dir / name
                if _is_reparse_or_symlink(file_path) or not _is_within(file_path, base):
                    continue
                try:
                    st = os.lstat(file_path)
                except OSError:
                    continue
                if not stat.S_ISREG(st.st_mode):
                    continue
                entries.append((file_path, base, int(st.st_size), float(st.st_mtime)))
    return entries


def cache_stats(state_root: Path) -> dict:
    buckets = _disposable_cache_buckets(state_root)
    app_files = _iter_files(buckets["app_cache"])
    browser_files = _iter_files(buckets["browser_cache"])
    app_bytes = sum(size for _, _, size, _ in app_files)
    browser_bytes = sum(size for _, _, size, _ in browser_files)
    return {
        "policy": load_cache_policy(state_root),
        "total_bytes": app_bytes + browser_bytes,
        "app_cache_bytes": app_bytes,
        "browser_cache_bytes": browser_bytes,
        "file_count": len(app_files) + len(browser_files),
    }


def _remove_empty_dirs(
    directories: list[Path],
    state_root: Path,
    *,
    skip_subdirs: frozenset[str] = frozenset(),
) -> None:
    for base in directories:
        if not base.exists() or _is_reparse_or_symlink(base) or not base.is_dir() or not _is_within(base, state_root):
            continue
        for dirpath, dirnames, filenames in os.walk(base, topdown=False, followlinks=False):
            current = Path(dirpath)
            if current == base:
                continue
            if current.parent == base and current.name in skip_subdirs:
                continue
            if _is_reparse_or_symlink(current) or not _is_within(current, base) or not _is_within(current, state_root):
                continue
            try:
                if not any(current.iterdir()):
                    current.rmdir()
            except OSError:
                pass


def prune_caches(
    state_root: Path,
    *,
    force_all: bool = False,
    now: float | None = None,
    protect_active_computer: bool = False,
    include_browser_cache: bool = True,
    on_computer_eviction=None,
) -> dict:
    """Prune disposable cache files by policy or purge all when ``force_all=True``."""
    root = Path(state_root)
    policy = load_cache_policy(root)
    buckets = _disposable_cache_buckets(root)
    skip = _ACTIVE_COMPUTER_CACHE_DIRS if protect_active_computer else frozenset()
    browser_dirs = buckets["browser_cache"] if include_browser_cache else []
    files = _iter_files(buckets["app_cache"], skip_subdirs=skip) + _iter_files(browser_dirs)
    current_time = time.time() if now is None else float(now)

    removed_files = 0
    freed_bytes = 0
    kept: list[tuple[Path, Path, int, float]] = []

    wipe_all = force_all or (policy["save_caches"] is False)
    max_age_days = int(policy["max_age_days"])
    max_age_cutoff = current_time - (max_age_days * 86400.0) if max_age_days > 0 else 0.0

    computer_dirs = {root / "cache" / "computer-art": "artwork",
                     root / "cache" / "computer-waveforms": "waveforms"}
    evicted = set()

    def remove(path, base):
        if not _safe_unlink(path, base, root):
            return False
        step = computer_dirs.get(path.parent)
        if step:
            evicted.add(step)
        return True

    for file_path, base, size, mtime in files:
        if wipe_all or (max_age_cutoff > 0 and mtime < max_age_cutoff):
            if remove(file_path, base):
                removed_files += 1
                freed_bytes += size
                continue
        kept.append((file_path, base, size, mtime))

    max_size_mb = int(policy["max_size_mb"])
    if not wipe_all and max_size_mb > 0:
        budget_bytes = max_size_mb * 1024 * 1024
        total = sum(size for _, _, size, _ in kept)
        if total > budget_bytes:
            # Evict oldest cached files first until within budget.
            kept.sort(key=lambda item: item[3])
            for file_path, base, size, _mtime in kept:
                if total <= budget_bytes:
                    break
                if remove(file_path, base):
                    removed_files += 1
                    freed_bytes += size
                    total -= size

    _remove_empty_dirs(buckets["app_cache"], root, skip_subdirs=skip)
    _remove_empty_dirs(browser_dirs, root)
    if evicted and on_computer_eviction:
        on_computer_eviction(artwork="artwork" in evicted, waveforms="waveforms" in evicted)
    after = cache_stats(root)
    return {
        "removed_files": removed_files,
        "freed_bytes": freed_bytes,
        "stats": after,
    }
