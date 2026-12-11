# Open Media Explorer v0.2.47

Release focused on five **Issue #10** follow-up fixes from v0.2.46: the playlist-file drop hint, full-height Computer playlist lists, scroll memory for Computer tabs and Music sub-views, Search and rename fields during internal drags, and active playlist pill contrast.

## Highlights

### Computer -- Playlist Drop Hint (Issue #10)
- **No more stuck playlist-drop banner:** Dragging Computer tracks, a multi-selection, or a folder inside the app no longer shows **Drop a playlist file (.m3u, .m3u8, .pls, .xspf, .json, .csv or .cue) to import it into My Playlists**. Drop, drag end, Escape, and leaving the window clear the banner, so a file dragged in from outside the app still imports and the hint does not stay up.

### Computer -- Full-Height Playlist Track List (Issue #10)
- **Playlists fill the window:** The open playlist's track list uses the full height of the Computer view instead of collapsing to a single row.

### Computer -- Tab and Music Sub-View Scroll Memory (Issue #10)
- **Each view keeps its place:** Cycling **Music**, **Videos**, **Audiobooks**, **Favorites**, and session **Playlists**, and cycling Music **Folders**, **Albums**, **Artists**, **Genres**, and **Songs**, saves and restores that view's exact scroll spot. The spot does not drift at 100% or 175% display scaling. A new search starts at the top, and a rescan clamps a saved place that no longer fits.

### Computer -- Search and Rename Fields (Issue #10)
- **Drag data stays out of text fields:** Dragging a track or folder over **Search** or the playlist rename box no longer dumps the drag payload into the field.

### Computer -- Active Playlist Pill Count (Issue #10)
- **Readable count on every theme:** The track count on an active playlist pill uses the same text color as **Music**, **Videos**, **Audiobooks**, and **Favorites**. On Studio - Amber & Teal that is `#1a1102` on the amber pill (10.65:1).

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.47-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (21 Themed Bundles, 2,000 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
