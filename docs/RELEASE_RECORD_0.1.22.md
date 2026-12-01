# v0.1.22 release verification - 2026-11-30

Built-in **Browser** tab with isolated WebView2 profile, WASAPI audio capture,
live 10-band EQ, and **Web** integration across Library, Tuner, and Now
Playing; stylish **waveform scrubber** and matching 32 px **LIVE** capsule in
the player bar; uniform **All Sources** filter bar; cleaner top bar; disposable
cache controls in Settings; natural 2-finger touchpad volume scrolling; and
Computer artwork rescan and UX fixes. See the [release notes](RELEASE_NOTES_0.1.22.md).

## What changed and why

- **Built-in Browser tab & Web integration.** Added an isolated child WinForms
  WebView2 host (`worldmedia_browser.py`, `worldmedia_browser_store.py`) backed
  by its own portable `WorldMediaWindows-data\webview2_browser_data\` profile,
  blocking loopback and private-network URLs while preserving OAuth login
  popups. Added the **Web Favorites Dashboard** (`src/modes/browser-dashboard.js`)
  with Pinned Shortcuts, category filters, search, `+ Add URL`, and **Scan page**
  link collection. Added **Shield** third-party ad/tracker blocking, pure-ctypes
  Windows WASAPI Process Loopback (`worldmedia_loopback.py`, `src/lib/browser-audio.js`)
  feeding the Visualizer and LED sound meter, and injected ten-band Web Audio EQ
  with DRM/no-CORS safety. Unified Browser playback across the collapsible
  player bar, **Library → Favorites** (**Web** chip), **Tuner → Web** band, and
  **Now Playing**.
- **Waveform scrubber, LIVE capsule, touchpad volume & cleaner header.** Added
  read-only FFmpeg peak extraction (`worldmedia_computer_waveform.py`,
  `GET /api/v1/computer/waveform/<id>`, 128-entry in-memory LRU cache, zero disk
  writes, skips files > 1 hour) and a 32 px canvas waveform scrubber
  (`src/lib/player-waveform.js`) layered behind `#player-seek` with playhead
  pill and hover-time preview (using real audio peaks for local Computer files
  and a deterministic silhouette for remote on-demand media). Upgraded the live
  broadcast readout to a matching 32 px `● LIVE | 04:18` capsule in light and
  dark themes. Updated `src/lib/volume-stepper.js` so 2-finger Windows Precision
  Touchpad scrolling follows natural direction (up = louder, down = quieter)
  while preserving physical mouse-wheel direction. Removed the redundant
  top-left `.brand` logo and title from the web header since the native Windows
  title bar directly above already displays them.
- **Library, Computer & Settings.** Added the uniform multi-select
  **All / Radio / TV / Audio / Video** filter chips and **Sort: Default / A–Z**
  bar to Library **All Sources** and archive views. Fixed Computer embedded
  artwork rescanning across Computer, Tuner, Now Playing, Library, and the
  player bar (21-point audit & fix pass). Fixed Music Folders double-click
  sidebar reflow mis-clicks, kept the sidebar open without restarting track 1 on
  already-playing album/folder clicks, persisted Computer view dropdowns across
  restarts, and preserved scroll position across tab switches. Added
  **Settings → Storage** disposable disk cache controls (`worldmedia_cache_policy.py`),
  dedicated local queue for custom station images, Favorites HiDPI drag-reorder
  fixes, iHeartMedia/Triton ICY Song Title parser fixes, and cross-tab
  stale-data synchronization fixes.
- **Documentation & screenshots.** Captured updated `screenshots/v0.1.22/`
  (Library hero, Browser Home Dashboard, Tuner Web band, Waveform player bar,
  Tuner with LIVE capsule), streamlined `README.md` with a hero-first layout,
  and moved historical release summaries to `docs/wiki/10-release-history.md`.

## Evidence

- `npm test` reported 2,344 passing JavaScript tests (0 failures), including
  release version/documentation/screenshot contract checks, waveform scrubber
  (including long-track 250 ms tick regression), touchpad volume scroll tests,
  Browser tab tests, and Computer artwork rescan tests.
- Python unit tests (`python -m unittest discover -s tests_python`) ran 1,079
  tests: 1,064 passed, 15 skipped, 0 failures (and 1,079 tests / 76 skipped /
  0 failures without `ffmpeg` on `PATH`, matching GitHub Actions CI, which
  passed cleanly on `main`). `ruff check --select F,E9 .` reported no issues.
- Playwright visual and functional verification confirmed zero `.brand` elements
  in the web header, 2-finger touchpad scroll-up increasing volume, real MP3
  `/api/v1/computer/waveform/<id>` HTTP 200 decoding and scrubbing, uniform
  All Sources filter bar, RED → BLUE → GREEN Computer embedded artwork rescan
  across all 5 UI surfaces, and visually inspected both the waveform scrubber
  and 32 px LIVE capsule in light and dark themes.
- Packaged smoke verification on both `WorldMediaWindows.exe` and the extracted
  `WorldMediaWindows-0.1.22-portable.zip` (604 ZIP entries, clean of user data,
  all three `win-arm64`/`win-x64`/`win-x86` WebView runtimes present, valid
  Python Software Foundation Authenticode signature on the portable launcher):
  `/`, `/api/health`, `/api/v1/session`, `/api/v1/runtime`,
  `/api/v1/cache/status`, `/api/v1/browser/state`, and `/THIRD_PARTY_NOTICES.txt`
  (`Open Media Explorer 0.1.22`) passed, and both exited cleanly with code 0 via
  authenticated `/api/shutdown`.

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 20,302,335 | `EC4312342A246FCFDEC4E3484D38216E2F96C64A1ED3E43802F77982EECC48AB` |
| `WorldMediaWindows-0.1.22-portable.zip` | 15,596,465 | `19AB93DE411937F6203A955DC6761D26FE8231F368900BEB504004155B1D4A0E` |

## Boundaries

- Picture-based DVD subtitles are not shown.
- A film that needs converting takes a moment to start.
- Films resume only when longer than ten minutes.
- Files in your own folders are not added to My Playlists.
- Catalog podcasts and videos have no Tuner band of their own.
- Local audio waveform extraction skips files longer than 1 hour and falls back
  to a smooth deterministic silhouette.
- DRM-protected or no-CORS streams in the Browser tab play directly without EQ
  injection (reported as **Direct** in the EQ status).
- Some public IPTV channels remain unavailable upstream (HTTP 403 or offline).
- The four Visualizer scenes held back in 0.1.18 remain held back.
