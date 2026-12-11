# Open Media Explorer v0.2.48

Release focused on four **Issue #10** fixes and three **Discussion #9** upgrades: playlist drag-and-drop that moves instead of duplicating, Prepare Library progress that survives updates and restarts, playlist multi-select removal, Recently added drops onto playlists and Favorites, Computer Favorites reorder, cleaner playlist rows, and a clearer playlist rename.

## Highlights

### Computer -- Playlist Drag Reorder (Issue #10)
- **Dragging inside a playlist moves the rows:** Dragging a single track or a multi-selected block inside a Computer playlist moves those rows to the drop indicator, including several CUE slices from the same audio file. A drag from outside the playlist still appends.

### Prepare Library -- Progress Across Updates (Issue #10)
- **Finished steps stay finished:** Prepare Library progress in `precache_state.json` follows a restart-stable `content-v2` library digest of the saved folders and each item's id, size, and modified time. An app update or a process restart no longer clears finished steps. The digest is cached for each index snapshot, so later polls stay fast on libraries of 26,000 items and more, and an offline drive or a packaged-app temporary path does not wipe the checkpoint.

### Computer -- Playlist Multi-Select Removal (Issue #10)
- **Remove every highlighted track at once:** Ctrl/Meta+Click and Shift+Click select cleanly. Clicking **x** on a selected row, clicking **Remove selected (N)** in the playlist header, or pressing Delete or Backspace removes all highlighted tracks. Delete and Backspace stay out of Rename and Search.

### Computer -- Recently Added Drops (Issue #10)
- **Drop recent cards onto a playlist or Favorites:** Album and movie Recently added cards, and audiobooks sorted by Recently added, drag onto any playlist pill, **+**, an open playlist, or the **Favorites** pill. Favorites also accepts tracks, a multi-selection, folders, albums, and artists, and it does not add a duplicate.

### Computer -- Favorites Reorder (Discussion #9)
- **Put Computer Favorites in your order:** Drag a single starred file or a multi-selected group inside Computer Favorites, or press Alt+ArrowUp and Alt+ArrowDown. The order is saved in `settings.computerFavoritesOrder` and kept across reloads and profile backups.

### Computer -- Cleaner Playlist Rows (Discussion #9)
- **A grip, a length, and an x:** Playlist rows no longer show Up, Down, and Remove text buttons. Each row has a drag grip, the track length (including a CUE slice), Alt+ArrowUp and Alt+ArrowDown to move the selection, and a compact **x**.

### Computer -- Playlist Rename (Discussion #9)
- **The title looks editable:** The playlist title shows a dashed underline when you point at it, and a compact pencil sits beside it. The pencil and the title focus the name and select all of it. Enter commits, Escape cancels, and leaving the field commits without swallowing a click on another playlist pill.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.48-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (21 Themed Bundles, 2,000 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
