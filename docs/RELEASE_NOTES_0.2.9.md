# Open Media Explorer v0.2.9

Feature and stability release shipping the **Visualizer Beat Reactor & Musical Choreography** overhaul, **Audiobook Maps & Art Reader**, **Audiobook Notes**, custom **Folder Display Names**, and a complete **Issue #6** & **Discussion #8** fix pass.

## Highlights

### Visualizer Beat Reactor, Musical Clock & Choreography
- **Musical Clock & Song Structure:** Tracks real tempo, beats, 4-beat bars, and 4/8/16-bar phrases alongside multi-band spectral flux, chroma novelty, builds, drops, breakdowns, and bridges.
- **Phrase-Aware Choreography & Tempo-Coupled Motion:** Aligns major scene and effect transitions with real drops, builds, and phrase boundaries while scaling scene drift, colour travel, and animation speed to match song tempo and musical tone (with full photosensitive flash limiting).

### Audiobooks & Computer Library (Discussion #8)
- **Companion Maps & Art Reader:** Auto-discovers loose images and `.cbz`/`.cbr` archives in audiobook folders (and `Artwork & Maps` subfolders), supports drag-and-drop into portable storage (`WorldMediaWindows-data/book-extras/`), and opens an in-app viewer from both the Book page and Now Playing.
- **Audiobook Notes:** New **Notes** button (with a saved-note indicator dot) on both the Book page and Now Playing. Notes persist across restarts, move with relocated files, and are included in portable profile backups.
- **Custom Folder Display Names:** Rename Computer folder cards inside the app without touching folder names on disk.
- **Auto-Skip Single Empty Root Folder:** Folders view across Music, Videos, and Audiobooks skips straight past a single root folder that only contains subfolders.
- **Cleaner Streaming URL Backup Rows:** Removed the unused `Note (optional)` input from backup stream address rows.

### Bug Fixes (Issue #6)
- **Fast MKV Thumbnails & Timeout Recovery:** Uses `-noaccurate_seek` before `-ss` for fast keyframe extraction on large HEVC/H.264 MKV folders, falls back once to frame 0 when needed, and returns retryable HTTP `503` on timeout instead of poisoning the 404 miss cache.
- **Movies Scroll & Side-Panel Independence:** Keeps the Movies poster grid and right-side details panel independently scrollable on desktop heights so starting/stopping playback no longer chains scrolling or snaps back to the top.
- **Audiobook Folder Covers:** Folder cards now prefer embedded `.m4b`/audiobook covers over loose incidental pictures (like `Map of Narnia.jpg`), with thumbnail cache version bumped to refresh automatically.
- **"Open the Visualizer" Always Works:** Re-enables the Visualizer tab automatically if it was hidden in Settings so you can always open it to accept the flashing-lights notice.
- **Tuner `Titles: File name` Support:** Tuner's Videos band and mixed Favorites stops now respect `Titles: File name` and refresh live when toggled.
- **Uncropped Video Posters on Now Playing:** Rectangular movie/video posters render whole (`object-fit: contain`) instead of square-cropped.
- **Library Favorites "Show what's playing" Tooltip:** Clarifies that it peeks live song titles on favorite radio stations.
- **Media Pack Export Fixes:** Fixes false-positive withholding of public `/live/.../index.m3u8` HLS IPTV streams (while still blocking Xtream credential paths and tokens), expands benign public IPTV/logo query parameters, packs smaller station images first, and downscales oversized non-GIF logos only when needed to fit inside the 32 MiB pack cap.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.9-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
