# Open Media Explorer v0.2.70

Release date: 2026-12-17

## Highlights

### Fullscreen Freeze & Native WebView2 / MPV Fix (Issue #10)
- **Fixed fullscreen freeze and disappearing video (`worldmedia_native.py`, `src/lib/player.js`, `src/lib/video-veil.js`, `src/styles/base.css`):** Resolved all three root causes behind fullscreen freezing the UI and hiding video:
  - Added coalesced, shutdown-safe WebView2 `ContainsFullScreenElementChanged` handling in `worldmedia_native.py` that cleanly toggles native borderless fullscreen and accurately restores Normal and Maximized window bounds (with disconnected-monitor fallback).
  - Used true viewport bounds for fullscreen MPV video and exposed a clickable 32x32 exit-fullscreen cutout (verified at 100%-200% DPI), preventing windowed clipping checks or underlying overlays from hiding MPV while Chromium's fullscreen layer blocked clicks.
  - Added an app-level fullscreen toggle button and `F11` shortcut alongside video fullscreen (`F`), double-click, and `Esc` exit.

### Right-Click EQ Bypass Toggle, Undo Toast Fix & EQ Header Polish (Discussion #9)
- **Right-click player-bar `EQ` toggle (`src/lib/player.js`, `src/lib/eq-store.js`, `src/lib/eq-overlay.js`):** Right-clicking the main player-bar `EQ` button now immediately toggles EQ bypass on/off, persists the state, updates the button badge/tooltip, and synchronizes an open Equalizer modal live.
- **Undo toast visible above modals (`src/lib/favorite-undo.js`, `src/styles/base.css`):** Raised `.favorite-undo-toast` above modal backdrops and stacked native `<dialog>` layers so `Undo` stays bright and clickable without dismissing open dialogs.
- **Safer, cleaner Equalizer top controls (`src/lib/eq-overlay.js`, `src/lib/eq-store.js`, `src/styles/eq.css`):** Removed the confusing behavior where clicking `Add favorite` inside EQ could remove a station from Favorites; favorited stations now show a safe **Main EQ / This station** scope switch (preserving saved curves and preset assignments), non-favorites show **Save EQ for this station**, and `Manual curve` only appears in the preset dropdown when a manual curve is active.

### Auto-Dockable Floating Video Panel (Discussion #9)
- **Move the floating video out of your way (`src/lib/video-position.js`, `src/lib/player.js`, `src/lib/video-veil.js`, `src/index.html`, `src/styles/base.css`, `src/styles/library.css`):** Snap the floating video dock between **Bottom-Right**, **Bottom-Center**, and **Bottom-Left** either by clicking the new corner position button or dragging horizontally with a live snap preview (persisted across launches and synced immediately with native MPV HWND bounds and corner-control cutouts). Sliding the video to Bottom-Center or Bottom-Left leaves the right-hand detail panel completely open for renaming stations, picking artwork, and editing stream URLs.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.70-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
