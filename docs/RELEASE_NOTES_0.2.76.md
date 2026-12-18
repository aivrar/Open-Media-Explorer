# Open Media Explorer v0.2.76

Release date: 2026-12-18

## Highlights

### EQ Drop Border Fix, Resizable Auto-Fit Tables, Right-Click EQ Clear & Local File Drop Playlists (Issue #10 & Discussion #9)
- **Full 4-sided EQ drop-target highlight above artwork (Issue #10 - `src/styles/base.css`, `src/styles/computer.css`, `src/styles/library.css`):** Fixed the EQ drag-and-drop highlight border so all four sides render cleanly on top of opaque card artwork and table rows without layout shift or conflicting with station picture-drop overlays (verified across Dark, Light, and forced-colors modes).
- **Zero-bleed Computer audio tables with content auto-fit & drag-resizable columns (Discussion #9 - `src/modes/computer-columns.js`, `src/modes/computer-table.js`, `src/styles/computer.css`):** Eliminated adjacent text bleed across Computer audio/video/folder tables, added content-aware auto-sizing that expands columns cleanly whenever all track data fits in frame (preserving room for inline `EQ` and `Resume` badges), and added draggable column resize handles (`cursor: col-resize`) with double-click auto-fit, keyboard resizing, per-column session persistence, and clean separation from header click-to-sort.
- **Always-visible `Favorites` & unmistakable `Playlists` controls (Discussion #9 - `src/modes/computer.js`, `src/styles/computer.css`):** Kept **`Favorites`** permanently visible alongside a clearly separated, labeled **`Playlists`** group (`+ New playlist` when empty, session playlist pills + `+ Playlist` once playlists exist) so both features are immediately discoverable and `+` is unmistakably for creating playlists.
- **Right-click to clear any EQ pin (Discussion #9 - `src/lib/eq-computer-controls.js`, `src/modes/library/eq-pins.js`, `src/lib/eq-quick-menu.js`):** Right-clicking any directly pinned **`EQ`** button, card badge, row badge, or category/type chip across Computer and Library views now clears the pin immediately with a confirmation toast and live playback update (right-clicking an inherited-only Computer `EQ` badge shows where the pin is inherited from).
- **Drag-and-drop local audio/video files into playlists or anywhere in the app (Discussion #9 - `src/lib/computer-dropped-files.js`, `src/lib/playlist-drop.js`, `src/lib/computer-session-playlists.js`, `src/modes/computer.js`, `src/modes/computer-playlist-view.js`, `src/lib/computer-play.js`, `src/lib/player-computer.js`, `src/main.js`):** Drop local audio or video files from Windows Explorer directly onto a Computer session playlist pill, an open playlist view, `+ New playlist` / `+ Playlist`, or anywhere else in the app to auto-create and open an ephemeral session playlist with immediate playback and queue support. Keeps `.m3u`/`.pls`/`.cue`, station artwork, and Book Media drops working as before, revokes object URLs cleanly only after the last playlist and active player release them, and keeps dropped files strictly session-only (never saved into settings, portable profiles, or Media Packs).

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.76-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
