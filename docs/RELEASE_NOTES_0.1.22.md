# Open Media Explorer v0.1.22

Built-in **Browser** tab with isolated WebView2 profile and live **Web**
integration across Library, Tuner, Now Playing, EQ, and Visualizer; stylish
**waveform scrubber** and matching **LIVE** broadcast capsule in the player bar;
uniform filter bar on Library **All Sources**; cleaner top bar; disposable cache
controls in Settings; natural 2-finger touchpad volume scrolling; and Computer
artwork rescan and navigation fixes.

### Built-in Browser Tab & Web Integration

- **Isolated Browser tab:** Open public web radio, video, and music sites
  (YouTube, SomaFM, Radio Paradise, Bandcamp, Mixcloud, Twitch, SoundCloud,
  Pluto TV, Tubi, or any HTTP/HTTPS URL) inside the window using a separate
  portable `WorldMediaWindows-data\webview2_browser_data\` profile with loopback
  and private-network blocking.
- **Web Favorites Dashboard & Page Scanner:** Opening **Browser** or clicking
  **Home** shows your **Pinned Shortcuts** strip and a searchable, categorized
  **Web Favorites** organizer synced live with **Library → Favorites** and the
  **Tuner → Web** band. Click **☆ Favorite** to save any page into one or more
  lists, or **Scan page** to batch-save links and thumbnails from playlists,
  channels, or guides.
- **Shield, WASAPI Audio & Live 10-Band EQ:** Built-in **Shield** blocks
  third-party ad/tracker domains with a live counter; Windows WASAPI Process
  Loopback feeds Browser audio into the **Visualizer** and LED **sound meter**;
  and compatible web media routes through World Media's ten-band **EQ** while
  DRM/no-CORS streams play untouched.
- **Unified Web Playback:** Play, Pause, Stop, Mute, Sleep Timer, and Media
  Session keys work uniformly from the persistent, collapsible bottom player
  bar. **Tuner** gains a dedicated **Web** band, **Library → Favorites** gains a
  **Web** filter chip, and **Now Playing** shows active Browser playback with
  artwork and favorite controls.

### Player Bar, Waveform Scrubber & Touchpad Volume

- **Stylish waveform scrubber:** Finite local **Computer** files and remote
  archive/on-demand media now display a responsive 32 px audio waveform in the
  bottom player bar with vertical playhead pill and hover-time preview. Local
  Computer files extract real audio peaks via read-only FFmpeg piping (cached in
  memory with zero disk writes); remote on-demand files render a smooth
  waveform silhouette.
- **Matching LIVE broadcast capsule:** Live radio and TV broadcasts display a
  matching 32 px studio capsule (`● LIVE | 04:18`) aligned cleanly with the
  sound meter and neighboring controls in both light and dark themes.
- **2-finger touchpad volume scroll:** Scrolling with 2 fingers on a Windows
  Precision Touchpad over the volume control now follows natural direction (up
  = louder, down = quieter) while discrete physical mouse wheel notches keep
  standard wheel-up = louder behavior.
- **Collapsible player bar & cleaner top bar:** Tuck the bottom player bar down
  to a slim strip when you want extra vertical room, and enjoy a cleaner web
  header with the redundant top-left brand icon and "World Media" label removed
  (already shown in the native Windows title bar directly above).

### Library, Computer & Settings

- **Uniform All Sources filter bar:** **Library → All Sources** (and archive
  views) now share the same multi-select **All / Radio / TV / Audio / Video**
  chips and **Sort: Default / A–Z** controls as Favorites.
- **Instant embedded artwork rescan:** Rescanning **Computer** folders now
  immediately refreshes updated embedded album covers and folder artwork across
  **Computer**, **Tuner**, **Now Playing**, **Library**, and the bottom player
  bar without requiring app restarts.
- **Computer UX fixes:** Protected **Music → Folders** double-clicks from
  sidebar reflow mis-clicks; clicking an already-playing album or folder keeps
  the songs sidebar open without restarting track 1; Computer view dropdown
  choices (such as **Folders** or **Artists**) persist across restarts; and
  switching tabs preserves your scroll position.
- **Disposable cache policy:** **Settings → Storage** adds **Save caches on
  disk**, **Auto-dump old caches**, **Cache size limit**, and one-click **Purge
  cache** for disposable disk caches without touching favorites or Browser
  logins.
- **Stream & Favorites reliability:** Dedicated local queue for custom station
  images so slow remote art never delays them; improved Favorites drag-reorder
  alignment on HiDPI displays; and improved ICY song-title parsing for
  structured iHeartMedia/Triton streams.

Reports and requests are in [issue #6](https://github.com/aivrar/Open-Media-Explorer/issues/6)
and [discussion #8](https://github.com/aivrar/Open-Media-Explorer/discussions/8).
Thanks to TaxicabMessiah for the bug reports and feature suggestions!

## Download and update

The one-file EXE is unsigned. The ZIP is the complete portable folder with the
signed Python runtime launcher. Extract the entire package and keep its files
together. The downloads are `WorldMediaWindows.exe` and
`WorldMediaWindows-0.1.22-portable.zip`.

Close the old app and back up **WorldMediaWindows-data** first. For the
single-file version, replace only the EXE and keep your data, downloads and
tools. [v0.1.21](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.1.21)
remains available for rollback.

[Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.1.22.md) ·
[User wiki](https://github.com/aivrar/Open-Media-Explorer/wiki) ·
[Full changelog](https://github.com/aivrar/Open-Media-Explorer/blob/main/CHANGELOG.md).
