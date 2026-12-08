# Open Media Explorer v0.2.32

Maintenance release fixing rounded corners and natural aspect-ratio presentation for custom station pictures and station logos across **Now Playing**, **Tuner Web bookmarks**, and **Library Favorites/History** (Issue #6).

## Highlights

### Now Playing Custom Station Artwork & Station Logos Rounded Corners (Issue #6)
- **Crisp rounded corners & drop shadow:** Flex-centered `.np-art` and applied rounded corners (`border-radius: clamp(10px, 1.6cqmin, 22px)`) and a soft `drop-shadow` directly to custom station pictures (`.np-art-img.is-station-image`) and station logos (`.np-art.is-logo`), removing the 9% inset padding halo around logos.
- **Automatic natural aspect scaling (`data-aspect="wide" | "tall"`):** Added automatic natural aspect detection in `src/modes/now-playing.js` so small or non-square station pictures and logos still fill the hero slot cleanly with rounded corners on all four corners and zero cropping.

### Tuner Web Bookmarks & Library Favorites/History Custom Station Pictures
- **Natural aspect fit without letterbox bars:** Updated `.pill-art-img.is-station-image` on Tuner Web bookmarks (`src/styles/tuner.css`) and `.library-root.is-personal-view .card-thumb img.is-station-image` in Library Favorites/History (`src/styles/library.css`) so non-square custom station pictures hug their natural aspect ratio with rounded corners and no letterbox bars.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.32-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
