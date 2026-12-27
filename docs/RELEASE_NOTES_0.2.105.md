# Open Media Explorer v0.2.105

Release date: 2026-12-27

## Highlights

### Live LED Audio Bars & Visualizer for Embedded MPV Playback (Issue #10)
- **Windows WASAPI Process Loopback for native MPV (`worldmedia_mpv_host.py`, `worldmedia_mpv_player.py`, `worldmedia_loopback.py`, `worldmedia_routes_mpv.py`, `worldmedia_routes_browser.py`, `worldmedia_server.py`):**
  - Bound a dedicated `ProcessAudioLoopback` capture worker to `mpv.exe`'s live PID whenever embedded native MPV is playing, exposing authenticated binary PCM packets over `GET /api/v1/mpv/audio-pcm` and `loopback_available` in `/api/v1/mpv/player/status`.
  - Hardened `ProcessAudioLoopback` with atomic worker-ownership checks synchronized with ring-buffer writes, cleared ring buffers on worker restarts for the same PID while keeping sequence numbers monotonic, and tracked/joined retired workers cleanly on pause, mute, zero-volume, stop, crash, and shutdown.
- **Shared FFT audio-signal integration (`src/lib/mpv-client.js`, `src/lib/mpv-playback.js`, `src/lib/browser-client.js`, `src/lib/capture-client.js`, `src/lib/browser-audio.js`, `src/lib/player.js`, `tests/v02105-mpv-audio-meter.test.js`):**
  - Reused the existing 2048-point Blackman FFT virtual `AnalyserNode` bridge (`createBrowserAudioBridge`) for MPV playback so native MPV local videos now drive both the **Now Playing** LED audio bars, the bottom **Player Bar** LED meter, and all **Visualizer** scenes live with zero re-encoding.
  - Uses observed MPV snapshot volume (falling back to the player volume slider) for accurate Visualizer scaling, prevents stale status polls from restarting capture after mute, and cleanly releases/hands off audio taps across HTML5, MPV, and Browser playback.

### Local Film Showcase View with Cover-Flow Carousel, Wikipedia + Wikidata Details & A–Z / Genre Bar (Discussion #9)
- **Dedicated `Film showcase` view under `Computer -> Videos` (`src/modes/computer-film-showcase.js`, `src/modes/computer.js`, `src/lib/state.js`, `src/styles/computer.css`, `tests/v02105-film-showcase.test.js`):**
  - Added **`Film showcase`** (`computerVideoView: 'showcase'`) alongside `Movies`, `Shows`, `All videos`, and `Folders` (keeping `Movies` as the default view).
  - **Cover-Flow Poster Carousel:** Bounded O(1) 5-slot poster carousel (keeps 5,000+ local movie collections smooth) with a highlighted active center poster, peeking side posters, live **`▶ Resume`** overlay badge, folder breadcrumb & index counter, drag-to-Favorites/Playlists support, keyboard (`ArrowLeft`/`ArrowRight`/`Home`/`End`/`Enter`/`Space`) and mouse-wheel navigation, and responsive wide/stacked layout with docked-video `scroll-padding-bottom` clearance across all themes.
  - **Left Film Detail Sidebar:** Poster thumbnail, title, year, runtime, MPAA rating badge, resolution/codec/size specs, live **`▶ Resume HH:MM`** / **`▶ Play`**, **`☆ Favorite`** / **`★ Favorited`**, and **`+ Playlist`** buttons (with red **`Not connected`** badges and play-rejection feedback for offline/missing files), clickable **Genre** pills, **Synopsis**, **Director** & **Cast** chips, direct **`Wikipedia`** & **`IMDb`** link badges, and relative file path — preserving keyboard focus and detail scroll position across passive library refreshes, async metadata updates, and folder-availability rebuilds.
  - **Bottom `A–Z` / `Genre` Bar:** Instant toggle between an alphabetical `# A–Z` scrubber (dimming empty letters and jumping straight to the first matching film) and a scrollable **Genre** filter bar combining local file/folder genres with cached Wikidata genres.
- **Zero-API-key Wikipedia + Wikidata Film Metadata (`src/lib/film-metadata.js`, `worldmedia_server.py`, `src/lib/settings.js`, `src/lib/state.js`):**
  - Allowlisted `www.wikidata.org` alongside `en.wikipedia.org` (Wikimedia Foundation, CC0 public domain, zero API key, zero account).
  - Fetches year-aware film matches (`ppprop=wikibase_item|disambiguation`) and batched Wikidata labels for directors (`P57`), cast (`P161`), genres (`P136`), MPAA rating (`P1657`), and strictly validated IMDb IDs (`P345`, `^tt\d{5,12}$`) while stripping embedded filesystem paths to protect privacy and preserving genuine slash titles like *Face/Off* and *50/50*.
  - Stores a bounded 200-entry LRU disposable cache (`worldmedia.filmmeta.v1`) cleared cleanly by **`Purge cache`** and **`Reset profile`**, and strictly honors the user's Wikipedia lookup setting.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.105-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
