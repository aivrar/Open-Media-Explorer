# Open Media Explorer v0.2.92

Release date: 2026-12-23

## Highlights

### Live Radio MP3 Startup, Recording Stability, Right-Click Edit & Song Cover Art (Discussion #9)
- **Fast MP3 radio startup (`worldmedia_icy.py`, `worldmedia_server.py`, `worldmedia_routes_catalog.py`):** Added `Mp3Aligner` (supporting MPEG-1/2/2.5 and VBR streams with bounded fast-start confirmation) so live MP3 radio stations lock onto the first valid frame boundary immediately just like AAC streams, and stopped forwarding `Accept-Ranges` on endless live streams without `Content-Length` to avoid range-probing startup stalls.
- **Resilient long-running radio recording (`worldmedia_recording.py`, `worldmedia_routes_catalog.py`, `worldmedia_media.py`):** Enabled immediate chunk flushing (`iter_available`) on live audio capture relays so 32-64 kbps stations never stall waiting for 64 KiB buffers, extended FFmpeg's read timeout to 30s, added `-reconnect_on_network_error 1`, `-reconnect_on_http_error 408,429,500,502,503,504`, and `-reconnect_at_eof 1` (strictly for direct endless live audio relays while preserving clean EOF for finite audio and graceful `q` stops), and protected capture relay roots across long sessions.
- **Right-click station cards to open Details / Edit (`src/modes/library/render.js`):** Right-clicking any station card in Library, Favorites, or My Playlists now opens the right-hand detail/edit panel immediately without interrupting playback (while preserving right-click EQ pin clearing on `.card-eq` badges).
- **Optional live radio song album art in Now Playing (`src/lib/song-artwork.js`, `src/modes/now-playing.js`, `src/modes/now-playing-options.js`, `src/lib/now-playing-background.js`, `src/lib/state.js`, `worldmedia_server.py`):** Now Playing can now fetch and display album artwork for the currently announced live radio song (keyless iTunes Search via allowlisted proxy, relevance-checked, LRU-cached, with clean station-logo fallback) plus a **Song cover art** toggle in Now Playing Options for listeners who prefer keeping the station logo.

### Computer Folder Empty-Space Back & First-Run Guided Tour (Discussion #9)
- **Double-click empty space to move up in Computer Folders (`src/modes/computer-music-panel.js`, `src/modes/computer-browse.js`):** Double-clicking empty space inside nested Computer folder views now moves up one folder level (without focusing a subfolder row or sticking its EQ highlight), while keeping the Back button available for keyboard, touch, and discoverability.
- **Skippable first-run Guided Tour (`src/lib/guided-tour.js`, `src/styles/guided-tour.css`, `src/main.js`, `src/lib/settings.js`, `src/modes/about.js`, `src/lib/player.js`):** Added an accessible 7-step interactive guided tour introducing the main tabs, Library, Tuner, Computer, Now Playing, Visualizer, Player Bar/EQ/Recording, and shortcuts - shown once on brand-new profiles (never interrupting existing users on upgrade), skippable anytime, yielding cleanly to native MPV playback, and replayable anytime from Settings or About.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.92-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
