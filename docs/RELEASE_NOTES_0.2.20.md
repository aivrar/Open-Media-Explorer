# Open Media Explorer v0.2.20

Combined release covering everything new since v0.2.18: **Now Playing full-width waveform & floating chapter hover card**, **targeted Computer rescans with unexpected full-rescan fixes**, **consistent rounded artwork corners**, **dynamic online playlists**, **upgraded Subtitles & Audio track popovers**, and **player / library polish** (rolling in internal tag v0.2.19).

## Highlights

### Now Playing Full-Width Waveform & Floating Chapter Hover Card
- **Full-width waveform toggle:** Turn on **Full-width waveform** in **Now Playing -> Options** to dock a high-resolution (up to 360 bars) seekbar across the bottom of Now Playing for seekable media. It automatically hides on live Radio/TV streams, hides the duplicate mini waveform in the bottom player bar (`#app[data-wide-waveform="true"]`), and continues working even when the bottom player bar is collapsed.
- **Floating Chapter Hover Card:** Hovering either the Now Playing wide waveform or the bottom player bar waveform opens a floating chapter card showing the chapter number, title, time range, duration, and diamond/tick chapter markers with gentle snapping on audiobooks, chaptered MKVs, and podcasts (and a compact timestamp pill on non-chaptered tracks).
- **Opt-in `Show Surprise me` toggle:** Added a **Show Surprise me** toggle in **Now Playing -> Options** (OFF by default) to keep the bottom of Now Playing completely clean until opted in.

### Targeted Rescan & Unexpected Full-Rescan Fixes
- **Context-aware toolbar Rescan:** Toolbar **Rescan** now shows explicit labels (`Rescan folder`, `Rescan audiobooks`, `Rescan videos`, `Rescan music`, or `Rescan all`) and only scans the active folder/subfolder or the saved roots containing that media type instead of all 23,000+ files.
- **Per-folder Rescan controls:** Added a per-folder **Rescan** button right beside Rename/Remove on every saved folder row in **Folders (N)**, plus a **Rescan all folders** header button.
- **Fixed 5 unexpected full-rescan triggers:** Preloaded saved libraries no longer trigger an automatic full walk on first Computer / Music tab visit, scoped rescans clear `firstScan`, `markFileMissing` uses non-manual scoped scans, `onRescanFolder` no longer falls back to all roots, and `relocate_folder` / manual art-version bumps stay scoped per root.

### Consistent Rounded Artwork Corners
- **Natural aspect ratio with uniform rounding:** Non-square audiobook covers and movie posters on Now Playing, Tuner station thumbnails, Player bar station pictures, Computer artist-album/movie-side covers, and Library thumbnails now hug their natural aspect ratio with uniform rounded corners and zero cropping.

### Dynamic Online Playlists (also rolled in from v0.2.19)
- **Live-refreshable subscriptions:** Paste a GitHub `/blob/`, `/raw/`, Gist, or any online M3U/PLS/XSPF/JSON/CSV link in **My Playlists -> Add link** to create a live-refreshable playlist with one-click **Refresh** and **Auto-refresh** (`On launch`, `Every 6h`, `Daily`, or `Manual`).
- **Favorites preserved across rotating tokens:** Smart in-place refreshes preserve stable item IDs and saved **Favorites** (custom names, categories, EQ curves, and backup streams) even when stream URLs rotate query tokens (`?jwt=...`).

### Track Popovers, Auto-Scrolling Errors, Audiobook Shortcut & UI Polish (also rolled in from v0.2.19)
- **Upgraded Subtitles & Audio popovers:** **Subtitles** and **Audio** popovers now clear the bottom player bar border cleanly, grow taller and wider so tracks stay visible, and number Audio tracks (`1.`, `2.`, ...) with divider lines.
- **Auto-scrolling player-bar errors:** Truncated player-bar capture and error messages now carry a full hover tooltip and smoothly scroll horizontally.
- **Single-book Audiobook shortcut:** Single-book Audiobook folders (no subfolders) jump straight to the Book/Chapters page, with **Back** returning to Folders.
- **Cleaner Computer Music overview:** Removed the redundant `Shuffle all` button inside the Computer Music overview card.
- **Conversion tooltip on Now Playing:** Added an explanatory hover tooltip on Now Playing's **Playing a converted copy** label.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.20-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
