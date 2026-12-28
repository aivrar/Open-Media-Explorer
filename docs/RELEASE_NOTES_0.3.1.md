# Open Media Explorer v0.3.1

Release date: 2026-12-28

## Highlights

### Reliable MPV Horizontal Video Flip, Rearrangeable Favorites Category Folders, Player Bar Chrome Options & Fullscreen Mouse-Wheel Volume (Issue #11)
- **Zero-copy GPU horizontal flip in embedded native MPV (`worldmedia_mpv_player.py`, `src/lib/player-video-flip.js`, `tests_python/test_mpv.py`, `tests/v0299-flip-and-skip.test.js`):**
  - Fixed horizontal flip (`⇄`) stopping after ~3–20 toggles in a single MPV session by replacing repeated mid-stream `hwdec` (`auto-safe` ↔ `auto-copy`) decoder teardowns with a lightweight GPU GLSL horizontal-flip shader (`//!DESC worldmedia-hflip`) on `vo=gpu` and `vo=gpu-next` — keeping zero-copy `d3d11va` hardware decoding active with zero decoder reinit across unlimited toggles (verified live across 41 consecutive toggles on both renderers).
  - Verified actual shader execution at runtime via `vo-passes` (including paused frames and hardware-forced GPU dumb mode where `gpu-dumb-mode` reports `false`), clearing unverified shaders cleanly before falling back to steady-`hwdec` `vf=hflip` (only restoring `auto-safe` at new-file / `stop()` boundaries instead of thrashing on every click), and serialized/coalesced rapid JS flip requests so quick clicks stay cleanly in sync.
- **Rearrangeable Library Favorites category folder lane & optional hideable `"Remove all favorites"` (`src/lib/favorite-groups.js`, `src/modes/library/favorite-categories.js`, `src/modes/library/personal-controls.js`, `src/styles/library.css`, `src/lib/layout-config.js`, `src/lib/layout-editor.js`):**
  - Added drag-and-drop reordering, `←` / `→` move buttons (beside `Rename` / `Delete`), and `Alt+←` / `Alt+→` keyboard reordering directly on the **Library → Favorites** category chips lane (persisted in `worldmedia.favgroups.v1` with full backup and Media Pack compatibility).
  - Gave `"Remove all favorites"` subtle caution hover styling and added a **`Show "Remove all favorites"`** toggle under **`Edit Layout → Toolbar & chrome`** so users can hide it completely when locked.
- **Player bar layout customization in `Edit Layout → Toolbar & chrome` (`src/lib/layout-config.js`, `src/lib/layout-topbar.js`, `src/lib/layout-editor.js`, `src/styles/base/layout-editor.css`, `src/lib/player-bar-fit.js`):**
  - Added **`Show EQ button`**, **`Show Picture button`**, and **`Center playback controls`** (placing `Play`, `Stop`, `-10s`, and `+10s` in the center of the player bar with the title/icon on the left) inside `Edit Layout → Toolbar & chrome`, keeping the classic default layout 100% unchanged unless customized.
- **Fullscreen mouse-wheel volume adjustment (`src/lib/player-video-dock.js`, `src/lib/player-mpv-stage.js`, `src/lib/player.js`, `src/styles/base/video-dock.css`, `worldmedia_mpv_host.py`, `worldmedia_mpv_player.py`):**
  - Scrolling the mouse wheel while watching fullscreen video now adjusts volume in 5% steps (clamped 0–100%, unmuting on scroll-up, respecting commercial ducking, ignoring `Ctrl+wheel` and horizontal touchpad swipes, and accumulating fractional touchpad notches) across both **HTML5 / IPTV** and **embedded native MPV** (via MPV's native child-window wheel bindings + WinForms parent guard), displaying a brief translucent volume HUD pill in the top-right corner and reconciling mid-load volume/mute changes on MPV adoption.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.3.1-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
