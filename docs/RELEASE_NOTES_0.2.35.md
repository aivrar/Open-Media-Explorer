# Open Media Explorer v0.2.35

Maintenance release focused on **UI polish and Local Media stability**, fixing audiobook Resume/Bookmark button jumping, Rename Playlist text field hover cursors, and single-folder rescan thumbnail flashing.

## Highlights

### Audiobook Resume / Bookmark Button Stability
- **Stable action-bar layout (`src/modes/computer-browse.js`):** Moved the conditional **Resume** button to the right of **+ Bookmark** and bookmark chips on the Computer audiobook detail page so clicking or toggling bookmarks never shifts neighboring buttons.
- **No loading flash (`src/modes/computer-browse.js`):** Added a `startBook` startup guard so clicking **Play** never transiently flashes **Resume** while the book is still loading.

### Rename Playlist Text Field Hover Cursor
- **Proper text cursor on chip inputs (`src/styles/library.css`):** Fixed `.chip`-styled text inputs (including the Rename Playlist dialog input and 4 sibling text fields) inheriting `cursor: pointer`, applying `cursor: text` to enabled chip text fields and `cursor: default` to disabled chips while preserving `cursor: pointer` on chip buttons, selects, checkboxes, and radios.

### Single-Folder Local Media Rescan Thumbnail Stability
- **Scoped artwork refresh (`src/lib/artwork.js`, `src/lib/computer-library.js`, `src/modes/computer-albums.js`, `src/modes/computer-music-panel.js`, `src/modes/computer.js`, `src/modes/computer-browse.js`):** Scoped artwork cache invalidation and in-place card/panel updates to the rescanned or changed folder(s) across Folders, Albums, Movies, open folder pages, and the docked Music panel so rescanning one folder refreshes only that folder's (and its ancestors') thumbnails without reloading or flashing untouched audio folder cards.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.35-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
