# Open Media Explorer v0.2.95

Release date: 2026-12-24

## Highlights

### Anchored `Beside info` Song Art in Now Playing (Discussion #9)
- **Station-header placement with zero layout shift (`src/modes/now-playing.js`, `src/styles/now-playing.css`, `tests/now-playing-tab.test.js`):** Moved the **`Beside info`** secondary song cover art out of the Song row into a dedicated station-header row (`.np-info-head`) right beside the station title, favorite star, and Categories button, matching the header's height (`clamp(56px, 6.8cqmin, 108px)`) and capping the row width to align cleanly with the LED sound meter. Song art no longer floats far to the right on wide monitors or pushes the Song row and LED meter down when album art appears or changes.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.95-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
