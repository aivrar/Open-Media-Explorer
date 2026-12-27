# Open Media Explorer v0.2.102

Release date: 2026-12-27

## Highlights

### Clear, Immediate Offline & Missing-File Play-Rejection Feedback (Discussion #9)
- **Top Computer alert banner with quick `Open Folders` recovery (`src/modes/computer.js`, `src/styles/computer.css`):**
  - Attempting to start an offline or missing file from anywhere in the **Computer** tab now always displays a high-visibility danger alert banner (`.computer-play-error`) right at the top of the Computer browser alongside the bottom player bar notice — even when another movie, track, or stream is already playing.
  - When the refusal is due to a disconnected drive or folder (`COMPUTER_FOLDER_OFFLINE` / `COMPUTER_ENTRY_NOT_FOUND`), the banner includes an **`Open Folders`** button right next to the message that opens the Folders panel, refreshes availability, and focuses the first enabled **`Locate...`** button (falling back to **`Close`** while a scan or folder action is busy). Opening Folders hides the action and closing Folders while the 5-second alert is still active restores it.
  - Added a continuously mounted visually hidden `role="status"` (`aria-live="polite"`, `aria-atomic="true"`) live region so assistive technologies reliably announce repeated rejections, while keeping `prefers-reduced-motion` and Windows `forced-colors` contrast and keyboard focus outlines intact.
- **Red click-target flash & `Not connected` detail badges (`src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-favorites.js`, `src/modes/computer-file-grid.js`, `src/modes/computer-music-panel.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer-table.js`, `src/modes/computer-video-resume.js`, `src/styles/computer.css`):**
  - Clicking, double-clicking, pressing `Enter`, or hitting `Play` / `Resume` / `Shuffle` on a disconnected or missing item flashes the exact clicked row, thumbnail card, poster, button, bookmark, or `Resume` pill red (`0.85s` ease-out, restarted cleanly on rapid retries) along with the top banner and offline **`Folders (...)`** toolbar button.
  - Added clear **`Not connected`** badges to fully disconnected **Album**, **Audiobook**, **TV Show**, **Folder**, **Movie Details**, and **Docked Music Panel** detail headers, while keeping partially offline collections unbadged and still flashing individual offline files inside them.
  - Propagated backend selection refusals (`COMPUTER_FOLDER_OFFLINE`, `COMPUTER_ENTRY_NOT_FOUND`, `COMPUTER_FILE_GONE`, and unreadable row errors) from `player.js`, `player-computer.js`, and `computer-play.js` back into Computer's top banner and clicked target flash — including drives disconnected or files deleted after scanning — while superseding stale unattached starts and invalidating stale rejections across view, playlist, movie-detail, docked-panel, search, and Favorites/Playlist membership changes.
  - Marked known missing files (`snapshot.missingFiles`) consistently across all Computer tables and grids, preserved keyboard focus on surviving hero controls across availability and metadata refreshes (including Audiobook `Resume` & bookmarks, Movie Details actions, Show controls, and Docked Album/Folder actions), and fixed sorted Session Playlist `Shuffle` to preserve the active column sort order when unshuffling.
- **High-contrast Player Bar alert styling (`src/lib/player.js`, `src/lib/player-ui.js`, `src/styles/base.css`):**
  - Upgraded the bottom player bar's transient and persistent rejection line (`.player-source.is-alert`) to a high-contrast danger accent (`>= 6.06:1` across all dark themes and `5.58:1` on light) and preserved `.is-alert` across live playback/metadata refreshes until expiry or recovery.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.102-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
