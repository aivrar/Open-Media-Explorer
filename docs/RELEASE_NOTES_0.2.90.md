# Open Media Explorer v0.2.90

Release date: 2026-12-23

## Highlights

### Computer Folder Rescan & Year Column Alignment Fixes (Issue #10)
- **Preserve manual subfolder collapse across rescans when `Always expand subfolders` is on (`src/modes/computer-music-panel.js`, `src/modes/computer-browse.js`):** Manually collapsing all subfolders (via **Collapse all subfolders**) or individual subfolder chevrons is now preserved when rescanning the folder (from the folder panel **Rescan** button, **Folders -> Rescan**, or **Rescan all folders**), across multi-step scan updates, folder renames, and followed folders in the docked rail - while clicking **Expand all subfolders** restores automatic expansion for newly discovered subfolders, and flat folders gaining their first subfolder still expand automatically.
- **Vertically aligned subfolder `Year` badges (`src/styles/computer.css`):** Reserved a fixed `84px` song-count column inside `.computer-directory-name` so `Year` badges (and `+ Year` pills / active year inputs) keep crisp, straight vertical edges regardless of whether a folder has `3 songs`, `9 songs`, `27 songs`, `999 songs`, or `Not connected`.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.90-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
