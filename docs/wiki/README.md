# Open Media Explorer — User Wiki

This is the end-to-end guide for the Windows-native World Media application.
It covers version 0.1.22. Learn to install the app, browse ten public sources,
play your own files, use the built-in Browser tab, shape playback with the
ten-band equalizer and Visualizer, download or record media, and keep your data
when you update.

Online sources supply their own catalogs and streams. Their stations, channels,
episodes and archive records can change between visits.

![World Media Library with uniform filters and waveform player bar](<../../screenshots/v0.1.22/library.png>)

![Browser tab with Pinned Shortcuts and Web Favorites Dashboard](<../../screenshots/v0.1.22/browser-home.png>)

![World Media Tuner with the radio dial, station list, and live broadcast capsule](<../../screenshots/v0.1.22/tuner.png>)

![Bottom player bar with real audio waveform scrubber and LED sound meter](<../../screenshots/v0.1.22/player-waveform.png>)

## New in 0.1.22

- **Built-in Browser tab & Web integration:** Isolated WebView2 web view
  (`webview2_browser_data\`), **Web Favorites Dashboard** with Pinned Shortcuts
  and **Scan page**, **Shield** ad/tracker blocker, Windows WASAPI Process
  Loopback audio capture for **Visualizer** and LED sound meter, live 10-band
  **EQ**, and full **Web** sync across **Library → Favorites**, **Tuner → Web**,
  **Now Playing**, and the collapsible player bar.
- **Waveform scrubber, Live capsule & Touchpad volume:** 32 px audio waveform
  scrubber for local **Computer** files (real FFmpeg peaks) and remote
  on-demand media, matching 32 px **LIVE** broadcast capsule for live radio and
  TV, natural 2-finger touchpad volume scroll, and a cleaner top bar without
  duplicate branding.
- **Library, Computer & Settings:** Uniform **All / Radio / TV / Audio / Video**
  and **Sort** filters on **All Sources**, instant embedded artwork refresh on
  **Computer** rescan, Music Folders click/sidebar & view-memory fixes, and
  disposable disk cache controls in **Settings → Storage**.

[Release notes](../RELEASE_NOTES_0.1.22.md) ·
[Full release history (v0.1.22 – v0.1.2)](10-release-history.md) ·
[Using the application](02-using-the-application.md)

## Pages

- [Installation and portable data](01-installation-and-portable-data.md) —
  packages, requirements, first launch, moving between drives, port settings.
- [Using the application](02-using-the-application.md) — Library, Favorites,
  My Playlists, Tuner, Computer, Now Playing, Browser, Settings, and Song log.
- [Sources and channels](03-sources-and-channels.md) — all ten public sources,
  pacing, caching, and provider boundaries.
- [Playback, EQ, downloads, and recording](04-playback-eq-downloads-recording.md) —
  waveform scrubber, LIVE capsule, Picture/Fit/Quality, ten-band EQ, downloads,
  and live recording.
- [Data, cache, and portability](05-data-cache-and-portability.md) — directory
  map, Browser profile, disposable cache policy, backups, and safe updates.
- [Troubleshooting](06-troubleshooting.md) — fixes for playback, catalog,
  Browser, Computer, and Visualizer issues.
- [Visualizer](09-visualizer.md) — 103 audio-reactive scenes, effects, overlays,
  flash limiter, and processor budget.
- [Release history](10-release-history.md) — highlights for every release from
  v0.1.22 back to v0.1.2.
- [Developer and release guide](07-developer-and-release-guide.md) — repo
  layout, APIs, testing, packaging, and wiki publishing.
- [Architecture and runtime reference](08-architecture-and-runtime-reference.md) —
  native launcher, relays, security boundaries, and single-instance locking.

## What the screens mean

- **Library** is the accumulating, searchable catalog. It keeps collected item
  identities in memory for the session; only the number of mounted DOM cards is
  limited for performance.
- **Tuner** follows what's playing. The dial tunes **Radio**, **TV**,
  **Music**, **Videos**, **Audiobooks**, and **Web**, with **★ My favorites**
  on each band. Playing video appears above the list on any band.
- **Computer** browses music, films, shows and audiobooks in folders you add.
  Open songs beside the music tiles, browse picture tiles in **Folders**,
  star your files and pick up an audiobook where you stopped.
- **Now Playing** shows what is playing (including active Browser sessions).
  **Surprise me** picks from enabled sources with a **Play for** timer and
  works during Computer playback.
- **Visualizer** shows pictures that move with the sound of whatever is
  playing, including live Browser audio via WASAPI loopback.
- **Browser** embeds an isolated WebView2 web view with Pinned Shortcuts, a
  categorized Web Favorites Dashboard, **Scan page** link collector, and
  **Shield** tracker blocking.
- **About** explains the public sources, privacy model, licenses, and bundled
  runtime notices, and credits the code the Visualizer borrows.

## Screenshots in this repository

These screenshots show the main views and settings:

- [All Sources with uniform filters and waveform player bar](<../../screenshots/v0.1.22/library.png>)
- [Favorites with categories and a station's details](<../../screenshots/v0.1.22/favorites.png>)
- [My Playlists and Add link](<../../screenshots/v0.1.22/my-playlists.png>)
- [Browser tab — Pinned Shortcuts and Web Favorites Dashboard](<../../screenshots/v0.1.22/browser-home.png>)
- [Tuner on the Web band with saved web stops](<../../screenshots/v0.1.22/tuner-web.png>)
- [Bottom player bar with audio waveform scrubber](<../../screenshots/v0.1.22/player-waveform.png>)
- [Video in the larger player](<../../screenshots/v0.1.22/video.png>)
- [Tuner with the radio dial, station list, and live capsule](<../../screenshots/v0.1.22/tuner.png>)
- [Tuner with a TV channel playing above the station list](<../../screenshots/v0.1.22/tuner-tv.png>)
- [Tuner on the Music band with the album stops](<../../screenshots/v0.1.22/tuner-music.png>)
- [Tuner on the Videos band with the film and episode stops](<../../screenshots/v0.1.22/tuner-videos.png>)
- [Computer Albums with the songs panel open](<../../screenshots/v0.1.22/computer-albums.png>)
- [Computer Folders with picture tiles](<../../screenshots/v0.1.22/computer-folders.png>)
- [Computer Videos showing Movies with posters](<../../screenshots/v0.1.22/computer-videos.png>)
- [A film playing beside its details in Computer](<../../screenshots/v0.1.22/computer-film.png>)
- [Computer Audiobooks with a book and its chapters](<../../screenshots/v0.1.22/computer-audiobooks.png>)
- [Picture panel with Fit and Quality](<../../screenshots/v0.1.22/picture-panel.png>)
- [Now Playing](<../../screenshots/v0.1.22/now-playing.png>)
- [Equalizer](<../../screenshots/v0.1.22/equalizer.png>)
- [Song log](<../../screenshots/v0.1.22/song-log.png>)
- [Settings](<../../screenshots/v0.1.22/settings.png>)
- [Visualizer settings panel: Effects](<../../screenshots/v0.1.22/visualizer-panel.png>)
- [Visualizer settings panel: Overlays](<../../screenshots/v0.1.22/visualizer-overlays.png>)
- [Visualizer: Black Hole](<../../screenshots/v0.1.22/visualizer-black-hole.jpg>)
- [Visualizer: Synthwave Grid](<../../screenshots/v0.1.22/visualizer-synthwave.jpg>)
- [Visualizer: Kleinian Group](<../../screenshots/v0.1.22/visualizer-kleinian.jpg>)
- [Visualizer: Hyperbolic Tiling](<../../screenshots/v0.1.22/visualizer-hyperbolic.jpg>)
- [Visualizer: Mandelbrot Deep with Stained Glass](<../../screenshots/v0.1.22/visualizer-stained-glass.jpg>)
- [Visualizer: Flow Field with Oil Paint](<../../screenshots/v0.1.22/visualizer-flow-field.jpg>)
- [Visualizer: Physarum](<../../screenshots/v0.1.22/visualizer-physarum.jpg>)
- [Visualizer: Aurora](<../../screenshots/v0.1.22/visualizer-aurora.jpg>)
- [Theme: Midnight · Blue](<../../screenshots/v0.1.22/theme-midnight.png>)
- [Theme: Forest · Green](<../../screenshots/v0.1.22/theme-forest.png>)
- [Theme: Ember · Orange](<../../screenshots/v0.1.22/theme-ember.png>)
- [Theme: Amethyst · Violet](<../../screenshots/v0.1.22/theme-amethyst.png>)

Short GIF demos:

- [The Tuner dial moving beside the station list, with tone knobs below](<../../screenshots/v0.1.22/demo-tuner.gif>)
- [Now Playing with the sound meter](<../../screenshots/v0.1.22/demo-now-playing.gif>)
- [The Visualizer in motion](<../../screenshots/v0.1.22/demo-visualizer.gif>)
- [A short tour of the app](<../../screenshots/v0.1.22/demo-tour.gif>)

Screenshots show a point-in-time provider result. Counts, logos, stream
availability, and status labels are live data and will not necessarily match a
later launch.

## Important operational truths

- There is no application cap that stops a Library source at 300 or 6,000
  items. The Library keeps the complete session catalog; `300` is the maximum
  number of cards mounted in one render window. Use **Show earlier items** and
  the normal scroll sentinel to move through a larger session.
- All enabled sources are scheduled through a shared fair queue, with one
  provider lane per source by default and stricter policies for providers that
  request pacing. A rate-limited or failed source retains its cursor and retries;
  it is not falsely marked complete.
- Playing media deliberately receives network/CPU priority. Catalog and
  artwork work continues at a reduced background rate, and returns to normal
  when playback stops. This is why thumbnails can arrive more slowly while a
  stream is active.
- A live stream is always an upstream dependency. The app can rotate through
  known candidates and recover HLS/DASH sessions, but it cannot make an offline
  broadcaster reliable.
- Favorites, settings, EQ curves, job history, cache records, logs, downloads,
  and optional FFmpeg tools have different storage locations. See [Data,
  cache, and portability](05-data-cache-and-portability.md) before moving or
  cleaning an installation.

## Related repository documents

The wiki is the user-facing guide. The original engineering records remain
useful for implementation detail:

- [Provider endpoint and cache contract](../PROVIDERS.md)
- [Windows build guide](../BUILD_WINDOWS.md)
- [Repository file tree](../FILE_TREE.md)
- [Release checklist](../RELEASE_CHECKLIST.md)
