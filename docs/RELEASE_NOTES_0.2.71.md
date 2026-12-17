# Open Media Explorer v0.2.71

Release date: 2026-12-17

## Highlights

### Floating Video Dock Sizing & Backdrop Fix (Issue #10)
- **Identical video size across all 3 dock positions (`src/styles/library.css`, `src/styles/base.css`, `src/lib/player.js`):** Moving the floating video to **Bottom-Left** no longer resizes the left Library sidebar or shrinks the video - **Bottom-Left**, **Bottom-Center**, and **Bottom-Right** now render at the exact same dimensions in both Normal and Large sizes (verified across 720-1920 px in dark and light themes, plus live MPV bounds and corner-controls cutouts).
- **Removed dark field behind the floating video:** Replaced `margin-bottom` cutouts on `.library-sidebar` and `.detail-panel` with internal scroll padding, removed the stray MPV dock shadow and HTML5 video background box, and kept the right-hand detail panel completely unobstructed in Bottom-Center and Bottom-Left placements.

### Persistent Removed Favorites Log with One-Click Restore (Discussion #9)
- **Durable recovery log right in the Favorites toolbar (`src/lib/removed-favorites.js`, `src/modes/library/removed-favorites-dialog.js`, `src/lib/favorite-undo.js`, `src/modes/library/personal-controls.js`, `worldmedia_runtime.py`, `worldmedia_backup.py`):** Added a persistent **Removed** history button (with live count badge) beside your Favorites toolbar controls, keeping the instant Undo toast too.
- **Find & restore missing channels in one click:** Logs the last 100 removed Favorites (newest first, across card, detail, player-bar, and Remove All actions) along with their custom artwork thumbnails, custom names, original category pills (e.g. `News`), removal timestamps, order, EQ settings, and saved stream/backup addresses. Search by title, custom name, or category, click **Restore** or **Restore all** (re-adding the station, categories, name, EQ, and stream edits while respecting favorite limits), or **Clear log** safely. Round-trips cleanly in full profile backups while staying excluded from public Media Packs and scrubbing local file paths.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.71-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
