# Open Media Explorer v0.2.101

Release date: 2026-12-27

## Highlights

### Double-Click Blank Space to Go Back Everywhere (Issue #10)
- **Full detail-page blank-space navigation (`src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/styles/computer.css`):**
  - Double-clicking empty space now navigates back up the tree on **Audiobook** pages (whether opened from **Folders** or **Books**), **TV Show** pages, **Audiobook Author/Genre** pages, **Music Artist/Genre** pages, and full-page **Album** views — matching existing folder browser behavior without focusing the origin card.
  - Updated `.computer-album-details` to size labels to their content (`justify-items: start` while keeping the listening progress bar full-width up to `420px`) and expanded blank-space matching to `.computer-detail-drop-region`, `.computer-album-hero`, and `.computer-album-details` so double-clicking either the empty area right of the book/album hero or the empty space below short chapter/track lists works reliably, while headers, controls, covers, titles, and rows stay excluded.

### Reliable Video Drag-and-Drop into Favorites & Playlists (Discussion #9)
- **Clean card & poster dragging across all video views (`src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-file-grid.js`, `src/lib/computer-selection.js`, `src/styles/computer.css`):**
  - Disabled native `<img>` dragging (`img.draggable = false` + `-webkit-user-drag: none; user-select: none`) on Computer covers and cards so dragging video posters (`Movies`, `Shows`) or `Grid`/`Large` video thumbnail cards (`All videos`, `Videos -> Folders`, `Show episodes`) drags the internal media payload cleanly in Edge WebView2 instead of hijacking the drag as a native image `Files` drop.
  - Made the **Movie Details** side-panel poster and title draggable for playable movies (with clean listener lifecycle on cover reuse) and added a keyboard-accessible **Add to playlist** button to Movie Details with live status announcements.
- **Hardened Favorites & Playlist drops and video row display (`src/modes/computer.js`, `src/modes/computer-favorites.js`, `src/modes/computer-playlist-view.js`, `src/lib/playlist-drop.js`):**
  - Prioritized internal Computer drag payloads over `dataTransfer.files` in both Favorites and Playlist drop handlers, and preserved `is-drop-target` drop highlights on the Favorites chip and playlist pills across live status updates.
  - Added direct external Explorer media drop support onto the open **Favorites** view (with accurate Favorites drop hints while preserving `.m3u`/`.cue` playlist import precedence and internal Favorites reordering across `List`, `Grid`, and `Large`).
  - Fixed **Session Playlists** to display video titles/filenames (following `Titles: Metadata / File name` while preserving `cueTitle`) and video formats (`MP4`, `MKV`, etc.) instead of blank dashes or audio codecs.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.101-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
