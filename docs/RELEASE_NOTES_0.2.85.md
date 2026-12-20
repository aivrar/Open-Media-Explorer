# Open Media Explorer v0.2.85

Release date: 2026-12-20

## Highlights

### Fast Non-Blocking Startup & Hardened Cache Pruning
- **Eliminated multi-minute Windows startup stalls on populated caches (`worldmedia_cache_policy.py`, `worldmedia_cache_fs.py`, `worldmedia_native.py`, `worldmedia_server.py`, `worldmedia_computer_precache.py`, `tests_python/test_cache_policy.py`):**
  - Replaced per-file `Path.resolve()` and double `os.lstat()` cache walks (which triggered hundreds of thousands of antivirus-scanned `CreateFileW` handles on large portable caches) with single-pass `os.scandir()` and verified directory handles anchored to `state_root`, pinning ancestors against symlink/junction rename races through unlink and directory removal with zero per-file `Path.resolve()` calls.
  - Eliminated the redundant second full disk walk after pruning by computing post-prune statistics cleanly from in-memory scan results.
  - Changed native startup so the local HTTP server binds immediately before pruning, GUI startup waits at most 1.5 seconds for browser-cache pruning (skipped in headless mode), and app-cache pruning runs asynchronously on a background daemon thread with cooperative shutdown cancellation signaled before service teardown.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.85-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
