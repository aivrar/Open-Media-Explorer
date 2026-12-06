# Open Media Explorer v0.2.19

Release focused on **dynamic auto-refreshing online playlists**, **upgraded Subtitles & Audio track popovers**, **auto-scrolling player-bar status text**, and **Computer / Now Playing polish**.

## Highlights

### Dynamic Online Playlists (Auto-Refreshing M3U/PLS/XSPF Subscriptions)
- **Automatic GitHub & Gist raw links:** Pasting a GitHub `/blob/`, `/raw/`, or Gist playlist link into **Library -> My Playlists -> Add link** automatically converts it to its raw URL and saves it as a live-refreshable playlist (`source_url`, `refresh_mode`, `refreshed_at`).
- **Live refresh status bar & schedule:** Added a live status bar with one-click **Refresh** and an **Auto-refresh** schedule (`On launch`, `Every 6h`, `Daily`, or `Manual`).
- **Smart in-place matching:** Refreshing matches items across rotating query tokens (such as `?jwt=...`), `tvg-id`, and title/group so stable item IDs and saved **Favorites** (including custom names, categories, EQ curves, and backup streams) stay intact while stream URLs update automatically; failed fetches preserve existing items cleanly.

### Subtitles & Audio Track Popovers Fixed and Upgraded
- **Clean spacing & expanded viewport:** Both `#player-subtitles-menu` and `#player-audio-menu` now sit 8 px above the bottom player bar border instead of overlapping it, and expand taller/wider (`max-height` up to available space above the bar, `#player-audio-menu` up to `440px` wide) so tracks stay visible without unnecessary scrolling.
- **Numbered, divided audio rows:** Audio track choices now show clear `1.`, `2.`, `3.` numbering, subtle horizontal divider lines between rows, and deduplicated `Track N:` prefixes.

### Auto-Scrolling Player-Bar Capture & Error Status Text
- **Full hover tooltip & smooth marquee:** Long capture or error messages in the bottom player bar now display a full hover tooltip and smoothly scroll horizontally when truncated (pausing on hover and respecting reduced motion).

### Single-Book Audiobook Folder Shortcut
- **Direct jump to chapters:** Clicking an Audiobooks folder with no subfolders and 1 book jumps straight to the Book/Chapters page instead of an intermediary 1-row table, with **Back** returning cleanly to the folders grid.

### Removed Redundant `Shuffle all` Button
- **Cleaner Computer -> Music overview:** Removed the duplicate `Shuffle all` button inside the Computer -> Music `Your music` overview card since the top toolbar already provides `Shuffle all`.

### Now Playing `"Playing a converted copy"` Tooltip
- **Clear compatibility explanation:** Added an explanatory tooltip detailing why WebView2 streams a temporary FFmpeg-compatible copy for unsupported local formats/audio tracks without modifying original files.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.19-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
