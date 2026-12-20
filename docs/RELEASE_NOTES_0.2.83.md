# Open Media Explorer v0.2.83

Release date: 2026-12-20

## Highlights

### Hardened MPV Install & Version Probe (Issue #11)
- **Reliable MPV version detection on Windows (Issue #11 - `worldmedia_mpv.py`, `tests_python/test_mpv.py`):** Hardened the `mpv --version` probe so installing or setting a custom MPV path no longer fails with a false `"mpv version output is invalid."` error when:
  - `mpv` prints verbose `[cplayer]` log prefixes, UTF-8 BOMs, CRLF line endings, leading startup warnings, or writes the version banner to `stderr`.
  - User `MPV_VERBOSE`, `MPV_LEAK_REPORT`, `MPV_HOME`, or global `mpv.conf` settings alter `--version` output (the probe now passes `--no-config` and strips MPV-specific environment overrides case-insensitively while preserving Windows system variables).
  - Windows GUI-subsystem `mpv.exe` returns exit code `0` with empty or unparseable console output (the probe now automatically retries via the verified sibling `mpv.com` console wrapper in the same folder, while keeping nonzero `mpv.exe` errors surfaced directly).
  - Windows Defender or antivirus briefly locks a freshly installed `mpv.exe` (bounded short retries for transient lock errors).
  - `mpv` is discovered on Windows `PATH` where `mpv.com` precedes `mpv.exe` (preferring sibling `mpv.exe` while still allowing explicit `mpv.com` overrides).
- **Clearer diagnostics & bounded output capture:** Capped probe stream capture to 64 KiB per stream and separated probe failure messages for empty output, invalid version banners, and nonzero exit codes without exposing local paths or raw process output.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.83-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
