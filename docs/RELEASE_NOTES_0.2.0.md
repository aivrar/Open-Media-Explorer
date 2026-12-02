# Open Media Explorer v0.2.0

A major architecture, startup-speed, packaging, and UI polish milestone:
modularized monolithic playback and backend files, cut initial frontend JS load
in half with lazy tab/dialog chunk splitting, sped up cold launch and trimmed
single-file EXE weight, polished **Browser Home**, **Settings**, and empty
states across all six themes, and added a reproducible GitHub Actions Windows
release & optional Authenticode signing workflow.

### Architecture & Modularity

- **Single-owner player controllers:** Split `src/lib/player.js`
  (4,785 → 3,077 lines) into focused zero-module-state factory modules
  (`player-ui.js`, `player-browser-sync.js`, `player-computer.js`) with
  explicit state ownership and zero circular imports.
- **Modular backend HTTP routes:** Split `worldmedia_server.py`
  (2,583 → 1,267 lines) into a clean dispatcher plus four domain route modules
  (`worldmedia_routes_browser.py`, `worldmedia_routes_computer.py`,
  `worldmedia_routes_capture.py`, `worldmedia_routes_catalog.py`).
- **Standalone Browser scripts:** Extracted all 7 inline WebView2 JavaScript
  scripts out of `worldmedia_browser.py` (2,643 → 1,555 lines) into standalone
  ASCII `.js` files under `worldmedia_browser_scripts/` bundled in both the
  single EXE and Portable ZIP, with direct JS syntax and loader tests.

### Startup Speed & Packaging Weight

- **52% smaller initial frontend JS bundle:** **Tuner**, **Computer**,
  **Browser**, **Now Playing**, **About**, **Settings**, and **Song Log** now
  load on demand via generation-guarded dynamic `import()` chunks, dropping
  `index-*.js` from **907.9 KB → 432.3 KB**.
- **Faster Python cold start:** Replaced five separate Windows certificate
  store loads (`ssl.create_default_context()`) at server import with one
  thread-safe shared lazy `SSLContext` (~0.59 s saved per launch).
- **Leaner single-file EXE:** Excluded 20 unused third-party and build-time
  modules (`cryptography`, `bcrypt`, `setuptools`, `jinja2`, `pydoc_data`,
  `PyInstaller`, `pefile`, `unittest`, etc.) from `build_single_exe.py`,
  dropping `WorldMediaWindows.exe` by ~6 MB (-30%) and cutting per-launch
  `%TEMP%` unpacking work.
- **Snappier clicks & lower background overhead:** Removed persistent
  `backdrop-filter: blur(...)` compositor passes on opaque bars/modals, enabled
  immutable caching for hashed `/assets/*` chunks + idle background tab
  prefetch, eliminated 3 s player-bar reflow storms and redundant WinForms
  `set_theme` IPC on minor toggles, paced Browser audio FFT & stopped idle
  Browser polling when closed and silent, and skipped background Library redraws
  while viewing Favorites or My Playlists.
- **Security & reliability hardening:** Hardened Browser injected scripts
  against `Object.prototype.toJSON` URL-bar/volume spoofing, bounded proxy gzip
  decompression against gzip bombs, fixed async `pause_media()` mute-fallback
  and `_connect_first` socket-error races, fixed `Settings → "What this means"`
  scroll/focus and dialog stacking guards on lazy imports, and added a portable
  launcher smoke test to CI.

### Visual Polish Across All 6 Themes

- **Browser Home:** Framed card sections, refined pinned shortcut tiles with
  contained keyboard focus rings and subtle hover lift, larger favorite card
  thumbnails and crisp tags, and full-width empty states.
- **Settings modal:** Framed section cards with accent headings, balanced row
  spacing, cleaner dividers, aligned controls, and responsive compact rules.
- **Unified empty states & My Playlists filter fix:** Consistent framed surface,
  CSS-only accent badge (no SVG), and clear typographic hierarchy across
  **Library**, **Computer**, **Now Playing**, and **Browser** in Light, Dark,
  Midnight, Forest, Ember, and Amethyst themes. Fixed a **My Playlists** /
  **Favorites** filter trap where catalog `Country` / `Lang` / `Year` filters
  could silently hide imported channels across tab switches: those catalog
  filters no longer apply to personal collections, `Year` boxes use numeric text
  (preventing accidental scroll-wheel changes), the search box listens to both
  `input` and `search` events, and empty filtered views now include a one-click
  **Clear filters** button.
- **Single-click Computer tracks & Tuner multi-select mixing:** Track rows in
  **Computer** now start playing on a single click (no double-click required),
  and **Tuner** source buttons (**Radio**, **TV**, **Music**, **Videos**,
  **Audiobooks**, **Web**) can now be toggled on/off together to interleave
  multiple sources on one dial while automatically snapping between radio and
  video player layouts.
- **High-speed concurrent Computer scanner:** Parallelized folder walking,
  added singleflight per-directory path verification (eliminating redundant
  per-file `realpath` kernel queries), streamed in-process audio tag reads
  across up to 12 workers without per-folder stalls, and batched index updates
  for ~1,450–1,620 files/s cold/manual scans (~12–14 s for 20,000 files) and
  ~1.2 s warm rescans.
- **Instant Computer album-art scrolling:** Eliminated `ffmpeg.exe` spawning on
  embedded MP3/FLAC/M4A/M4B/OGG/Opus covers and JPEG sidecars via a pure-Python
  in-process extractor (`0.15 ms/cover`, 6,500+ covers/s), fixed scrolled-off
  album tiles aborting their server fetches immediately, and gave local
  Computer art its own un-throttled 6-slot loopback queue and 500-cover RAM
  cache.
- **Smooth 500+ channel playlist scrolling & Stream address polish:** Fixed
  long Library playlists resetting the grid when scrolling past 300 items (now
  smoothly anchors the viewport card scrolling both down and back up), hid the
  empty `Favorites 0` chip on **Computer** and trailing `0` chip counts on
  **Browser Home**, and updated **Stream address...** to reject duplicate URLs
  immediately as you type/paste while letting **Save** cleanly ignore blank
  backup address fields.

### Reproducible Releases & SmartScreen Readiness

- Added `.github/workflows/release-windows.yml` for reproducible Windows builds
  with full test gates, headless EXE smoke testing, `SHA256SUMS.txt`
  generation, and optional Authenticode signing via repository secrets.
- Documented Windows SmartScreen guidance, SignPath Foundation / Microsoft
  Trusted Signing, and the fast-launch signed-runtime Portable ZIP in
  [docs/BUILD_WINDOWS.md](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/BUILD_WINDOWS.md).

### Downloads

- **Portable ZIP (Fastest Launch — signed Python launcher, no `%TEMP%` unpack):** `WorldMediaWindows-0.2.0-portable.zip`
- **Single EXE:** `WorldMediaWindows.exe`
- **Checksums:** `SHA256SUMS.txt` · [Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.2.0.md) · [Previous release (v0.1.23)](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.1.23)
