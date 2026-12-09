# Open Media Explorer

[![Latest release](https://img.shields.io/github/v/release/aivrar/Open-Media-Explorer?display_name=tag&sort=semver)](https://github.com/aivrar/Open-Media-Explorer/releases/latest)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2022H2%2F11-0078D4)
![Portable](https://img.shields.io/badge/portable-single%20EXE-2ea44f)
![Sources](https://img.shields.io/badge/public%20sources-10-F28C52)
![Privacy](https://img.shields.io/badge/accounts%20%7C%20telemetry-none-success)
![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)

**Explore the world's open media, your own files, and the web from one portable Windows app.**
World Media brings together internet radio, live television, podcasts, public-domain films,
space media, cultural archives, audiobooks, conference recordings, PeerTube, and Owncast
streams alongside your local media library and an isolated built-in Browser tab — with a
ten-band equalizer, 139-scene audio-reactive Visualizer, waveform scrubbing, downloads, and
live stream recording. No account, subscription, API key, or telemetry.

[**Download v0.2.40 EXE**](https://github.com/aivrar/Open-Media-Explorer/releases/download/v0.2.40/WorldMediaWindows.exe)
&middot; [Portable ZIP (Fast Launch)](https://github.com/aivrar/Open-Media-Explorer/releases/download/v0.2.40/WorldMediaWindows-0.2.40-portable.zip)
&middot; [What's new in v0.2.40](docs/RELEASE_NOTES_0.2.40.md)
· [Release History](docs/wiki/10-release-history.md)
· [User Wiki](docs/wiki/README.md)

![Open Media Explorer v0.2.17 - Visualizer 3D Overlays, Now Playing, Tuner, and Library](screenshots/v0.2.17/hero-showcase.png)

> **New in v0.2.40:** **Downloadable 3D Model Packs (8 themed bundles, 233 animated models)**
> (new **Get 3D Packs** drawer inside Visualizer -> 3D Overlays connects on demand to the
> `models3d-packs` GitHub release with live streaming progress, cancel, SHA-256 + strict zip/GLB
> validation, and one-click update/remove into persistent `WorldMediaWindows-data/models3d-packs/`
> without touching `My 3D Folder`; plus live **`Built-in (N)`** counts, clickable **Folders** filter
> pills for downloaded packs + `Starter Built-ins`, and reusable `scripts/build_model3d_packs.py`),
> **Recursive `My 3D Folder` Subfolders & In-App Folders Filter Bar** (scans
> `WorldMediaWindows-data/models3d/` recursively up to 4 levels deep and up to 2,000 `.glb` models
> with per-subfolder `manifest.json`, space-friendly folder names, strict
> symlink/junction/path-traversal protection, an automatic **Folders** filter pill bar (`All (N)`,
> per-folder pills with counts, `Top folder (K)`) filtering both the scrollable list and Free-Flow
> shuffle immediately, folder badges on rows, and Saved/Hidden persistence up to 240-character
> paths), and **Universal 3D Rig Expansion (35 live bone families) + Authoring Guide** (13 new
> audio-reactive bone families covering eyes, upper/lower blinking eyelids, brows, ears/horns,
> tongue chains, continuous Z-spinners/gears/vinyls, rolling wheels, Y-rotors, bass-pumping
> speakers/woofers, levitating orbs/crystals, flowing hair/capes/flames/ribbons, snapping
> claws/mandibles, and multi-leg tripod crawlers, plus `left_`/`right_` prefix support,
> word-boundary safety, zero-GC, and [docs/3D_RIG_BONE_NAMES.md](docs/3D_RIG_BONE_NAMES.md)).
> See the [v0.2.40 Release Notes](docs/RELEASE_NOTES_0.2.40.md)
> or browse the full [Release History](docs/wiki/10-release-history.md).

---

## Highlights

The tabs are **Library**, **Tuner**, **Computer**, **Now Playing**, **Visualizer**, **Browser** and **About**.

### Library & Organized Favorites

Search and browse ten public sources plus your own local **Computer** files from one sidebar.
Filter **All Sources**, **Favorites**, and **My Playlists** with multi-select **All / Radio / TV / Audio / Video**
(plus **Web** in Favorites) chips, **Default / A–Z** sorting, country, language, and year bounds.
Import `.m3u`, `.m3u8`, `.pls`, `.xspf`, `.json`, or `.csv` playlists by file, drop, or link,
organize Favorites into categories, drag-reorder groups in **My order**, set custom station artwork,
and keep a searchable **Song log** with starred songs.
[Library & Favorites guide →](docs/wiki/02-using-the-application.md#library)

| | |
|---|---|
| ![Library - All Sources with uniform filters and waveform player bar](screenshots/v0.2.17/library.png) | ![Library - Favorites in categories with station details](screenshots/v0.2.17/favorites.png) |

### Built-in Browser Tab

Open public web radio, video, and music sites (YouTube, SomaFM, Radio Paradise, Bandcamp,
Mixcloud, Twitch, SoundCloud, Pluto TV, Tubi, or any URL) right inside World Media without
leaving the app. The **Browser** tab runs in its own isolated `webview2_browser_data\` profile,
includes a **Shield** ad/tracker blocker, captures live audio via Windows WASAPI Process Loopback
for the **Visualizer** and LED sound meter, injects the ten-band **EQ** into compatible media,
and syncs saved **Web Favorites** live with **Library → Favorites**, **Now Playing**, and the
**Tuner → Web** band.
[Browser tab guide →](docs/wiki/02-using-the-application.md#browser)

| | |
|---|---|
| ![Browser tab - Pinned Shortcuts and Web Favorites Dashboard](screenshots/v0.2.17/browser-home.png) | ![Tuner on the Web band with saved web stops](screenshots/v0.2.17/tuner-web.png) |

### Radio-Style Tuner

Spin a hardware-inspired dial beside a station list with optional **Bass**, **Treble**, and
**Loudness** tone knobs, **Shuffle**, **Play next**, and an optional live **Visualizer** backdrop.
Tune live **Radio** and **TV**, your own **Music** (Albums or All songs), **Videos**, and
**Audiobooks**, or saved **Web** stops — or switch to **★ My favorites** and any Favorites category.
[Tuner guide →](docs/wiki/02-using-the-application.md#tuner)

| | |
|---|---|
| ![World Media Tuner - radio dial, station list, and live broadcast capsule](screenshots/v0.2.17/tuner.png) | ![Tuner dial moving between stations with tone knobs](screenshots/v0.2.17/demo-tuner.gif) |

### Computer — Your Own Media Library

Add up to 200 local folders (including subfolders; tested with 50,000+ files) to browse **Music**
(Albums, Artists, Songs, Genres, Folders), **Videos** (Movies, Shows, All videos, Folders),
**Audiobooks** with chapter lists and resume, and **Favorites**. Enjoy gapless album playback,
ReplayGain / background **Volume levelling**, subtitle and audio-track selection, hardware-assisted
FFmpeg conversion for non-native formats, and instant embedded artwork updates on rescan.
[Computer guide →](docs/wiki/02-using-the-application.md#computer)

| | |
|---|---|
| ![Computer Albums with songs panel](screenshots/v0.2.17/computer-albums.png) | ![Computer Videos - Movies with posters](screenshots/v0.2.17/computer-videos.png) |

### Waveform Player Bar, Now Playing & Ten-Band EQ

- **Waveform Scrubber & Live Capsule:** Local and on-demand files render a responsive audio
  waveform in the bottom player bar with playhead and hover-time preview; live broadcasts display
  a matching 32 px **LIVE** capsule with elapsed clock.
- **Now Playing:** Large square artwork over a blurred backdrop, live radio song title, large LED
  sound meter, scrollable Wikipedia summaries, and switch-driven **Surprise me** discovery with
  multi-select media types and a **Play for** timer.
- **Equalizer & Picture:** Ten-band parametric EQ with per-band Q, global or per-station curves,
  and a **Picture** panel with **Full range** / **Fine tune** sliders, **Fit** zoom, and HLS
  **Quality** selection. Compact volume stepper supports clicks, hold-repeat, mouse wheel, and
  natural 2-finger touchpad scrolling.
- **Download & Record:** Save finite originals directly to `downloads\`, or record live radio
  (MP3) and live TV (H.264/AAC MP4) independently of volume, mute, or pause via optional FFmpeg.
  [Playback, EQ, Downloads & Recording →](docs/wiki/04-playback-eq-downloads-recording.md)

![Bottom player bar with real audio waveform scrubber and LED sound meter](screenshots/v0.2.17/player-waveform.png)

| | |
|---|---|
| ![Now Playing centered beside the cover with the large sound meter](screenshots/v0.2.17/now-playing-meter.png) | ![Ten-band equalizer with presets](screenshots/v0.2.17/equalizer.png) |

### Audio-Reactive Visualizer

A four-layer, beat-aware Visualizer with a built-in flash limiter and a photosensitivity notice
before first run:

- **139 audio-reactive scenes** (2D/3D shaders, fractal flights, simulations, line drawings) with
  **59 post-effects** and **55 overlays**. Regular overlays gain **Cinematic Motion** (`Cinematic
  Zoom`, `Orbit Drift`, `Dutch Roll`, `Bass Push`, `Gentle`) and a dedicated **sub-bass thump**.
- **Clip Scenes (VJ mode):** `Scenes | Clips | Mix | Blend` mixes real video clips from Internet
  Archive, NASA, Wikimedia Commons, PeerTube, and optionally your Computer library with the scenes,
  using **8 blend modes**, 6 stylized looks, 3 framings, and a `My Clips` list.
- **Native WebGL 3D Overlays:** built-in forms (including `Live Album Art 3D`) or `.glb`/`.stl`
  models, **11 GPU looks**, **17 tempo-driven motions** including multi-dancer formations and
  fly-bys, and **6 audio-reactive morphs**, with zero external runtime dependencies.

[Visualizer guide ->](docs/wiki/09-visualizer.md)

![Visualizer with 3D Overlays and regular overlays moving with the music](screenshots/v0.2.17/demo-visualizer.gif)

| 3D Overlays | Clip Scenes - Blend |
|---|---|
| ![3D Overlays multi-dancer formations and fly-bys](screenshots/v0.2.17/demo-3d-overlays.gif) | ![Clip Scenes VJ mode blending a video clip with a scene](screenshots/v0.2.17/demo-clip-blend.gif) |
| ![3D Overlays - the 11 GPU looks](screenshots/v0.2.17/visualizer-3d-looks.jpg) | ![Visualizer settings - Clip Scenes section](screenshots/v0.2.17/visualizer-clips.png) |

### Themes

Choose from eleven themes (**System**, **Dark - Teal**, **Light**, **Midnight - Blue**,
**Forest - Green**, **Ember - Orange**, **Amethyst - Violet**, **Synthwave**, **Sunset**,
**Nordic**, and **Studio**), including native Windows title-bar coloring.

| Light | Midnight - Blue | Forest - Green | Ember - Orange | Amethyst - Violet |
|---|---|---|---|---|
| ![Light theme](screenshots/v0.2.17/theme-light.png) | ![Midnight theme](screenshots/v0.2.17/theme-midnight.png) | ![Forest theme](screenshots/v0.2.17/theme-forest.png) | ![Ember theme](screenshots/v0.2.17/theme-ember.png) | ![Amethyst theme](screenshots/v0.2.17/theme-amethyst.png) |

---

## Install & Update

Download and run the single-file app or extract the signed-runtime portable ZIP:

- **Single EXE:** `WorldMediaWindows.exe` (unsigned; heuristic antivirus may require allowing the folder).
- **Portable ZIP (Recommended for fastest launch):** `WorldMediaWindows-0.2.40-portable.zip` (ships the unmodified, Python Software Foundation Authenticode-signed launcher with no `%TEMP%` unpacking &mdash; extract the whole folder and run `WorldMediaWindows.exe` inside it).

Both start a local server on `127.0.0.1`, open a native Edge WebView2 window, and keep all data
portably beside the launcher in `WorldMediaWindows-data\`. No Python, Node, Git, Docker, or WSL
required. Only one copy runs per data folder; starting it again brings the open window to the front.

**Updating without losing data:** Shut down the app, back up `WorldMediaWindows-data\`, and replace
only `WorldMediaWindows.exe` (or copy your data, downloads, and tools beside a newly extracted ZIP).
[Full installation & portability guide →](docs/wiki/01-installation-and-portable-data.md)

## Public Media Sources

Online catalogs come from ten public directories and archives (no API keys required), alongside
your local **Computer** folders and the optional **Browser** tab.
[Provider details & limits →](docs/PROVIDERS.md)

| Source | Content | Home |
|---|---|---|
| [Radio Browser](https://www.radio-browser.info) | Internet radio stations | `radio-browser.info` |
| [iptv-org](https://iptv-org.github.io) | Free-to-air IPTV channels | `iptv-org.github.io` |
| [Internet Archive](https://archive.org) | Films, audio, books, cultural archives | `archive.org` |
| [NASA Image & Video Library](https://images.nasa.gov) | Mission photos, videos, and audio | `images.nasa.gov` |
| [Wikimedia Commons](https://commons.wikimedia.org) | Free-licensed media files | `commons.wikimedia.org` |
| [LibriVox](https://librivox.org) | Public-domain audiobooks | `librivox.org` |
| [media.ccc.de](https://media.ccc.de) | Conference talks & live C3VOC streams | `media.ccc.de` |
| [gPodder](https://gpodder.net) | Open podcast directory | `gpodder.net` |
| [PeerTube](https://joinpeertube.org) | Federated on-demand & live video | Independent instances |
| [Owncast](https://owncast.online) | Independent self-hosted live streams | Independent servers |

## Privacy & Security

- **No accounts, no telemetry, no API keys** for built-in sources.
- **Localhost only (`127.0.0.1`)** with HTTPS-only DNS-pinned catalog relays and opaque expiring
  media relay IDs. Upstream URLs and playback headers are never exposed in logs or control routes.
- **Isolated Browser profile:** Websites visited in the optional **Browser** tab run inside a
  separate `WorldMediaWindows-data\webview2_browser_data\` profile with loopback/private-network
  blocking. Keep `WorldMediaWindows-data\` private if you sign in to websites.
- **Disposable cache controls:** Manage disk caching, auto-pruning age, size limits, and one-click
  cache purge in **Settings → Storage** without touching favorites or site logins.
- **Explicit/NSFW content** is off by default and gated behind **Settings → Content**.

## Documentation

| Guide | What it covers |
|---|---|
| [Wiki Home](docs/wiki/README.md) | Complete user & developer documentation hub |
| [Installation & Portable Data](docs/wiki/01-installation-and-portable-data.md) | Packages, first launch, moving drives, port settings |
| [Using the Application](docs/wiki/02-using-the-application.md) | Library, Favorites, Playlists, Tuner, Computer, Browser, Now Playing, Settings |
| [Sources & Channels](docs/wiki/03-sources-and-channels.md) | All ten public catalogs, pacing, caching, and boundaries |
| [Playback, EQ, Downloads & Recording](docs/wiki/04-playback-eq-downloads-recording.md) | Waveform & live bar, Picture/Fit/Quality, ten-band EQ, FFmpeg recording |
| [Data, Cache & Portability](docs/wiki/05-data-cache-and-portability.md) | Directory map, Browser profile, cache policy, backups |
| [Troubleshooting](docs/wiki/06-troubleshooting.md) | Common playback, catalog, Browser, and Visualizer fixes |
| [Visualizer](docs/wiki/09-visualizer.md) | 139 scenes, 59 effects, 55 overlays, Clip Scenes, 3D Overlays, flash limiter, processor use |
| [Release History](docs/wiki/10-release-history.md) | Version summaries from v0.2.40 back to v0.1.2 ([CHANGELOG.md](CHANGELOG.md)) |
| [Developer & Release Guide](docs/wiki/07-developer-and-release-guide.md) | Architecture, APIs, testing, and packaging ([BUILD_WINDOWS.md](docs/BUILD_WINDOWS.md)) |

## Requirements & Build From Source

Requires **Windows 10 22H2 or Windows 11 (64-bit)** and **Microsoft Edge WebView2 Runtime**.

```powershell
npm install
npm test
npm run build
python -m pip install --cache-dir .\build\local-cache\pip -r requirements-build.txt
python .\build_single_exe.py --skip-frontend
python .\build_windows.py --skip-frontend
```

Outputs: `dist\WorldMediaWindows.exe`, `dist\WorldMediaWindows\WorldMediaWindows.exe`, and
`dist\WorldMediaWindows-0.2.40-portable.zip`. See [docs/BUILD_WINDOWS.md](docs/BUILD_WINDOWS.md).

## License & Third-Party Notices

MIT — see [LICENSE](LICENSE). Content from public sources and websites retains its original license;
only download or record media when permitted by its source and local law.

- **Playback:** [dash.js 5.2.0](https://github.com/Dash-Industry-Forum/dash.js) (BSD-3-Clause; DRM
  streams rejected) and [hls.js 1.5.13](https://github.com/video-dev/hls.js/tree/v1.5.13) (Apache-2.0).
- **Visualizer:** Ported from [Psychedelia Studio](https://github.com/aivrar/psychedelia-studio) (MIT),
  with shader attributions in **About → Visualizer credits**, [CREDITS.md](CREDITS.md), and
  `/THIRD_PARTY_NOTICES.txt`.
- **Optional FFmpeg:** Not bundled in the EXE; optionally installs verified
  `ffmpeg-n8.1-latest-win64-gpl-8.1.zip` from
  [FFmpeg-Builds](https://github.com/FFmpeg-Builds/FFmpeg-Builds) after explicit confirmation
  ([ffmpeg.org/legal.html](https://ffmpeg.org/legal.html)).
