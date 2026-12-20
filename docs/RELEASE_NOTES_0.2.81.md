# Open Media Explorer v0.2.81

Release date: 2026-12-19

## Highlights

### Steady Tuner Dials & Additive Smart Playlist Mixing (Issue #10 & Discussion #9)
- **Zero Tuner dial glitch or movement upon selecting media (Issue #10 - `src/styles/tuner.css`, `src/styles/base.css`, `src/modes/tuner.js`, `src/modes/tuner-layout.js`):** Stabilized the Tuner stage across the `380 ms` player drawer slide transition (normal, stacked, capture-only, and collapsed), eliminated receiver status-line height shifts, prevented narrow player bar height jumps, and kept the dial horizontally anchored when selecting TV with the station list hidden - locking both HTML5 and MPV video docks cleanly inside the Tuner picture slot with `0 px` unintended dial movement while keeping all player controls, overlays, and tab exits fully interactive.
- **Additive Smart Playlist selection (Discussion #9 - `src/lib/computer-smart-playlist.js`, `src/modes/computer-playlist-view.js`):** Selected **Artists / Bands** and **Genres** now combine additively (`OR` union) rather than intersecting, so selecting artists on the left (e.g., Phil Collins, Metallica) and genres on the right (e.g., Alt Rock, Nu-Metal) builds a deduplicated mix of all selected artists and genres together, with live match counts, duration preview, and clear summary copy (while Media Type and Favorites-only continue to scope the pool).

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.81-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
