# Open Media Explorer v0.2.80

Release date: 2026-12-19

## Highlights

### Steady Now Playing Video Layout, Upward Playlist Drag Scroll, Clean Remove `X` Highlight & Alphabetical Smart Playlists (Issue #10)
- **Floating video no longer shifts or squeezes the Now Playing LED/Wiki card (Issue #10 - `src/styles/now-playing.css`):** Wide Now Playing now keeps identical layout height, LED sound-meter height, card spacing, and Wikipedia card width across audio, Small video, Large video, MPV, and the `380 ms` player drawer slide transition - eliminating the video-induced card movement and forced scrollbars while keeping narrow stacked clearance, Surprise/wide-waveform clearance, and short-window card overflow containment intact.
- **Smooth upward & downward playlist drag auto-scrolling (Issue #10 - `src/modes/computer-table.js`, `src/styles/computer.css`):** Added smooth bidirectional edge auto-scrolling when dragging playlist rows (including just below and directly over the sticky table header, plus accepted external and cross-list drops), fixed dragging over the header to target the top visible insertion index instead of jumping to the end of the playlist, suppressed competing native vertical drag jitter, and ensured clean animation-frame teardown on drop, leave, blur, or unmount.
- **No stuck `X` remove highlight after drag-and-drop (Issue #10 - `src/styles/computer.css`, `src/modes/computer-table.js`, `src/modes/computer-playlist-view.js`):** Restricted playlist row `X` remove-button highlighting to hover and keyboard `:focus-visible` (instead of `tr:focus-within`) and released pointer-drag row focus while keeping keyboard `Tab`, `Alt+Arrow` reordering, and `Delete` on multi-selected blocks working seamlessly.
- **Alphabetical Smart Playlist choices by default (Issue #10 - `src/lib/computer-smart-playlist.js`):** Sorted both **Artists / Bands** and **Genres** in natural case-insensitive alphabetical order by default while keeping each item's track count visible.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.80-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
