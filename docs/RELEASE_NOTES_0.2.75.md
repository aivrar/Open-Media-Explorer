# Open Media Explorer v0.2.75

Release date: 2026-12-18

## Highlights

### Computer Audio Auto-Sort, Click-to-Sort Tables, Early-Pause Video Fix & Personal Strip (Issue #10 & Discussion #9)
- **Automatic disc & numeric track sorting for Computer folders and albums (Issue #10 - `src/lib/computer-catalog.js`, `src/modes/computer-browse.js`):** Music folders and albums now automatically sort audio tracks numerically by disc and track number (`#1, #2, ..., #13`, handling tags like `"02"` and `"2/12"` with natural filename fallback for untagged files and snippets kept at the end), while **Play folder** follows the exact sorted order and audiobook/video folders keep their existing ordering.
- **Click-to-sort audio table headers across Computer views (Discussion #9 - `src/modes/computer-table.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-music-panel.js`, `src/modes/computer.js`):** Added clickable ascending/descending column headers (`# / Track`, `Title`, `Artist`, `Album`, `Length`, `Format`) with `aria-sort` indicators and focus styling across Album pages, Folder browsers, docked Folder trees, Artist pages, and docked Artist/Genre panels. Playback queues follow the visible sorted order (never queuing hidden search tracks), sort state survives search filtering, folder expansion, and docked panel refreshes, and restoring default Track ascending brings disc/album headings back cleanly.
- **Fixed ghost video panel on early IPTV pause (Issue #10 - `src/lib/player.js`, `src/lib/mpv-playback.js`, `src/lib/player-ui.js`):** Pausing an HTML5/HLS or MPV IPTV/video stream before its first frame has loaded now tears down the unloaded video dock immediately, clears its veil and reserved bottom clearance, blocks late async startup callbacks from reviving an empty dock, avoids falsely flagging the channel as "Did not play last time", and cleanly restarts the channel when you press **Play** (while pausing an already-loaded video keeps its paused frame visible as normal).
- **Distinct Computer `Favorites` & Playlists strip (Discussion #9 - `src/modes/computer.js`, `src/styles/computer.css`):** Separated library media types (`Music`, `Videos`, `Audiobooks`) from personal collections (`Favorites` with star icon, session playlists, and `+` new playlist) in a distinct, accented personal tray with verified `>= 5.07:1` contrast across Dark, Light, and high-contrast themes while preserving drag-and-drop, inline rename, and playlist locking.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.75-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
