# Open Media Explorer v0.2.27

Release focused on **reliable in-app update persistence with graceful WebView2 shutdown**, a **Now Playing LED Loudness indicator**, and **improved offline folder relink discoverability in the Computer tab**.

## Highlights

### In-App Update Persistence & Graceful WebView2 Shutdown
- **Profile flush before update apply:** Clicking **`Restart & install`** now awaits `flushProfileHandoff()` before triggering `/api/v1/updates/apply`, guaranteeing recent EQ and settings changes (including Brickwall `48 dB/oct` filter slope) are flushed to `profile-preferences.json`.
- **Graceful WebView2 window close:** `finish_process_shutdown()` now gracefully closes the main `pywebview` window (`window.destroy()`, with a `3.5s` failsafe fallback) so Chromium/WebView2 cleanly commits `localStorage` to `webview2_data` before exiting and swapping binaries.

### Now Playing LED Loudness Indicator
- **Illuminated accent rails & `LOUDNESS` pill:** Added matching top and bottom illuminated accent rails and a **`LOUDNESS`** pill on the Now Playing LED meter whenever Loudness is engaged (via manual toggle or Night schedule).
- **Mute priority:** Mute always takes priority and overrides the Loudness indicator whenever **`MUTED`** is active.

### Offline Folder Relink Discoverability
- **Offline indicator on the `Folders` button:** The Computer tab `Folders` button now highlights missing or moved folders (`Folders (N offline)` / `Folders (total, N offline)`) with a warning dot and descriptive tooltip.
- **Highlighted `Locate...` action:** Highlighted the existing **`Locate...`** button inside `Folders` with primary styling and a tooltip explaining that pointing a moved folder to its new path preserves cached artwork, waveforms, bookmarks, notes, and resume positions.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.27-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
