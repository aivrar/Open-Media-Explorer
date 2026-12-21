# Open Media Explorer v0.2.87

Release date: 2026-12-20

## Highlights

### Computer Playlist UTF-8 `.m3u8` Export & Unified Import (Discussion #9)
- **Export Computer playlists as UTF-8 `.m3u8` (`worldmedia_playlist_export.py`, `worldmedia_routes_computer.py`, `src/lib/computer-client.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer.js`):** Added an **`Export .m3u8`** button in the Computer playlist header that saves UTF-8 `#EXTM3U` / `#EXTINF` playlists (preserving Unicode characters in titles, artists, and file paths) safely into Downloads with server-verified library paths, atomic writes, collision-safe filenames, consecutive `.cue` chapter deduplication, and clear reporting when session-only dropped files are skipped (works on locked playlists too).
- **Unified `Import` (`.m3u`, `.m3u8`, `.cue`) replacing `Import .cue` (`src/lib/computer-m3u.js`, `src/lib/playlist-drop.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer.js`):** Replaced the narrow `Import .cue` button with a general **`Import`** button accepting `.m3u`, `.m3u8`, and `.cue` files (via file picker or drag-and-drop onto Computer playlists). Parses UTF-8 BOMs, `#EXTINF`, `file://` URIs, absolute Windows paths, relative paths, and unambiguous filename fallbacks while keeping single-file CD-rip `.cue` sheet chapter support intact and enforcing playlist lock protection.

### Optional Browser Video Full Screen (`In app` / `Whole screen`) (Issue #11)
- **Two-mode Browser video fullscreen (`worldmedia_browser.py`, `worldmedia_routes_browser.py`, `worldmedia_native.py`, `src/lib/state.js`, `src/lib/settings.js`, `src/lib/browser-client.js`, `src/modes/browser.js`, `src/styles/browser.css`):** Added a persistent **`Video full screen`** setting (`In app` | `Whole screen`, defaulting to **`In app`**) available right at the top of the Browser toolbar's **`...` (Browser Options)** menu and mirrored in **Settings**.
  - **`In app` (default):** Webpage video fullscreen stays neatly inside the Browser pane.
  - **`Whole screen`:** Clicking a webpage video's fullscreen button expands the video borderless across the entire monitor (hiding window borders, taskbar, and app bars), with clean window, Z-order, and docked-bounds restoration on `Esc`, fullscreen exit, tab switch, mode toggle, or window close.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.87-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
