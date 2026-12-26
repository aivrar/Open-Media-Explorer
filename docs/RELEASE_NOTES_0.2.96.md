# Open Media Explorer v0.2.96

Release date: 2026-12-25

## Highlights

### Movable Floating Video Dock on Now Playing (Issue #10)
- **Restored floating video move & drag-snap on Now Playing (`src/styles/base.css`, `tests/video-position.test.js`):** Removed the fixed-stage lock on `[data-mode="now-playing"]` so only the Tuner bezel and fullscreen lock video dock placement. Both native MPV and HTML5 floating video docks now show the Move button (`↔`) on Now Playing and move cleanly between **bottom right**, **bottom center**, and **bottom left** by click or drag-to-snap so you can shift the player clear of File Details, Wikipedia summaries, or artwork.
- **Position-aware Now Playing Options & Wikipedia editor clearance (`src/styles/now-playing-options.css`, `src/lib/player.js`, `tests/mpv-dock.test.js`, `tests/video-position.test.js`):** Scoped bottom-right dock avoidance in Now Playing Options so it stays anchored neatly under its top-right button when the video dock is moved to `bottom-left` or `bottom-center` (fitting beside centered docks at full height with horizontal clearance, and accounting for Wide Waveform and Surprise bar heights when narrow), and added `.np-wiki-editor` to MPV floating-overlap checks so an open Wikipedia article editor is never covered by the native MPV window.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.96-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
