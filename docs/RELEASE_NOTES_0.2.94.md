# Open Media Explorer v0.2.94

Release date: 2026-12-24

## Highlights

### Christmas Feature Release (Issue #11)
- **Position sorting for Browser pins (`worldmedia_browser_store.py`, `worldmedia_routes_browser.py`, `src/lib/browser-client.js`, `src/modes/browser.js`, `src/modes/browser-dashboard.js`, `src/styles/browser.css`):** Drag-and-drop pinned shortcuts into any order on either the top Browser shortcuts bar or the Home Dashboard's Pinned Shortcuts strip (or press `Alt+ArrowLeft` / `Alt+ArrowRight` on a focused pin). Order persists atomically via `POST /api/v1/browser/bookmarks/reorder`.
- **Optional Password / PIN lock for Computer media (`src/lib/computer-lock.js`, `src/modes/computer.js`, `src/lib/settings.js`, `src/lib/player.js`, `src/modes/tuner.js`, `src/lib/state.js`, `src/styles/computer.css`):** Set an optional PIN or password under **Settings -> Content -> Computer media lock** (stored locally only as a salted PBKDF2-SHA256 digest - never plaintext). While locked, the Computer tab shows an unlock gate, Computer playback is blocked, and Computer bands stay hidden on the Tuner until unlocked for the session. Includes a quick **Lock** button in the Computer toolbar and verified **Change / Remove** controls in Settings.
- **Monitor sleep & Keep monitor awake controls (`worldmedia_power.py`, `worldmedia_server.py`, `worldmedia_mpv_player.py`, `worldmedia_mpv_host.py`, `worldmedia_routes_mpv.py`, `src/lib/power-client.js`, `src/lib/sleep-timer.js`, `src/lib/mpv-playback.js`, `src/main.js`, `src/lib/settings.js`):** Added two options under **Settings -> Playback**:
  - **Keep monitor awake during playback** (controls Windows `SetThreadExecutionState` on a persistent wake thread and MPV's `stop-screensaver` property live, so turning it off lets Windows sleep your monitor normally).
  - **Turn off monitor when Sleep timer ends** (after the top-bar Sleep timer fades out and pauses playback, immediately sends Windows `SC_MONITORPOWER` sleep so you can fall asleep watching TV safely).

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.94-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
