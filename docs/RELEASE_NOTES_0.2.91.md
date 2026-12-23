# Open Media Explorer v0.2.91

Release date: 2026-12-23

## Highlights

### Computer Recently Added Deduplication & Folder Back Focus Fixes (Issue #10)
- **Deduplicated `Recently added` music and movies (`src/lib/computer-catalog.js`, `src/modes/computer.js`):** Deduplicated `Recently added` albums and movies across multiple saved folders (preferring online copies over offline folders and refreshing overviews whenever a folder disconnects or reconnects) and merged artist-prefixed album-tag splits (such as `"Lacuna Coil - Unleashed Memories"` alongside `"Unleashed Memories"` for the same artist) into the fuller album entry with the group's newest timestamp - while keeping genuinely distinct editions, different artists, separate untagged folders, and different-year movie remakes distinct.
- **No stuck `EQ` button highlight after clicking Back from a subfolder (`src/modes/computer-music-panel.js`, `src/modes/computer-browse.js`):** Pointer-clicking **Back** (mouse, touch, or pen) in the Computer Folders panel now restores the parent folder, scroll offset, and expanded tree without focusing the subfolder row beneath it - eliminating the lingering highlighted row `EQ` button while keeping keyboard `Enter` / `Space` Back row-focus navigation intact and closing any open EQ menu anchored to the folder you left.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.91-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
