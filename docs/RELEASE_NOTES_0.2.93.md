# Open Media Explorer v0.2.93

Release date: 2026-12-24

## Highlights

### Instant Live MP3 Radio Startup via MSE (Issue #10 & Discussion #9)
- **Fast MP3 live-radio playback (`src/lib/live-mp3-mse.js`, `src/lib/player.js`, `tests/live-mp3-mse.test.js`):** Modern Chromium/WebView2's native `<audio src>` demuxer stalls 15+ seconds buffering indeterminate-length live `audio/mpeg` streams (causing MP3 stations like DKFM and Dork Radio to time out and fail while AAC stations play immediately). Live MP3 relay streams now stream directly into an MSE `SourceBuffer('audio/mpeg')` with rolling buffer eviction, quota recovery, paused backpressure, and automatic native `<audio>` fallback for AAC/OGG/Opus/FLAC or finite streams - cutting live MP3 startup from 15s timeouts down to ~0.4-1.1s while keeping Web Audio EQ, visualizer taps, ICY Now Playing titles, and recording intact.

### Smarter Live Song Cover Art & Deezer Fallback (Discussion #9)
- **Improved iTunes matching + keyless Deezer fallback (`src/lib/song-artwork.js`, `worldmedia_server.py`, `tests/song-artwork.test.js`, `tests_python/test_catalog_routes.py`):** Replaced strict token-count equality with a relevance scorer that handles edition/remaster/radio-edit/single-version/acoustic/deluxe suffixes, leading `"The "`, apostrophe/`&` variants, featured artist collaborations, and stations announcing `"Song - Artist"` (while still rejecting unrelated hits and rearranged titles). When iTunes has no match or fails, lookup now falls back automatically to keyless Deezer Search (`api.deezer.com`) with strict HTTPS cover-host validation.

### Now Playing Song Art Placement & Smooth Transitions (Discussion #9)
- **Choose `Main cover` or `Beside info` (`src/modes/now-playing.js`, `src/modes/now-playing-options.js`, `src/lib/now-playing-background.js`, `src/lib/state.js`, `src/styles/now-playing.css`, `src/styles/now-playing-options.css`):** Added a **Main cover / Beside info** placement selector under **Song cover art** in Now Playing Options. **`Main cover`** smoothly cross-fades between station artwork and discovered song album art; **`Beside info`** retains your custom Web Radio station artwork in the main hero frame and backdrop while revealing discovered song cover art as a secondary framed tile alongside the right-side info panels (all animations respect `prefers-reduced-motion: reduce`).

### MPV Localized Archive Audit & PowerShell Detection Fixes (Discussion #9)
- **Localized Windows `tar.exe` archive audit (`worldmedia_mpv.py`, `tests_python/test_mpv.py`):** Generalized `_TAR_LISTING_RE` so Windows `tar.exe -tvf` listings on non-English locales (Spanish, French, German, Japanese, Korean, day-first, ISO, and numeric date formats) audit cleanly instead of failing with `MPV ARCHIVE LISTING COULD NOT BE AUDITED.` while keeping every member path, link, device, count, and size check strictly enforced.
- **PowerShell / WinGet / Scoop / Registry `PATH` MPV detection (`worldmedia_mpv.py`, `tests_python/test_mpv.py`):** Enabled resolved-target `mpv.com` console fallback for symlinked system installs (such as WinGet/Scoop) during version probing and added fresh Windows Registry `Path` (`HKCU` / `HKLM`) plus standard PowerShell/package-manager directory discovery so MPV installed via PowerShell is detected right away in Settings.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.93-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
