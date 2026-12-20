# Open Media Explorer v0.2.86

Release date: 2026-12-20

## Highlights

### Tight Player-Bar Track Title Hitbox (Issue #10)
- **Tightened playing-media title hitbox (`src/styles/base.css`, `tests/song-title-size.test.js`, `tests/player-bar-wide-title.test.js`, `tests/player-bar-start.test.js`, `tests/starred-songs.test.js`):** Shrink-wrapped `#player-title` (`align-self: flex-start; max-width: 100%`) so hovering or clicking blank space to the right of a short track, station, or Browser title no longer triggers cursor/underline highlights or click-to-locate actions.
- **Preserved truncation and neighboring hit targets:** Long titles still truncate cleanly with ellipsis across wide, medium, and stacked player bars, the tightest one-row layout keeps at least 42 px for the title beside both Favorites buttons, and the song star keeps its 24x24 px click target without intercepting clicks on the title above it.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.86-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
