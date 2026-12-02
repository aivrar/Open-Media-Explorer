# v0.2.0 release verification - 2026-12-01

Major architecture, startup-speed, packaging, and UI polish milestone:
decomposed monolithic playback and backend files (`player.js`,
`worldmedia_server.py`, and `worldmedia_browser.py`), cut the initial frontend
JS bundle in half via lazy tab/dialog chunk splitting, sped up cold launch with
a shared lazy SSL context and 20 PyInstaller excludes (-6.02 MB / -29.6% single
EXE size), polished **Browser Home**, **Settings**, and empty states across all
six themes, and added a reproducible GitHub Actions Windows release & optional
Authenticode signing workflow. See the [release notes](RELEASE_NOTES_0.2.0.md).

## What changed and why

- **Monolithic file breakup (frontend & backend).**
  - Split `src/lib/player.js` (4,785 -> 3,077 lines) into three zero-module-state
    factory controllers (`src/lib/player-ui.js` 530 lines,
    `src/lib/player-browser-sync.js` 396 lines, `src/lib/player-computer.js`
    1,120 lines) with explicit state ownership, zero circular imports, and all
    45 public exports preserved.
  - Split `worldmedia_server.py` (2,583 -> 1,267 lines) into a lean dispatcher
    plus four flat domain route modules (`worldmedia_routes_browser.py`,
    `worldmedia_routes_computer.py`, `worldmedia_routes_capture.py`,
    `worldmedia_routes_catalog.py`) with dynamic module-attribute lookup for
    full unit-test monkeypatch compatibility.
  - Extracted all 7 inline WebView2 JavaScript strings out of
    `worldmedia_browser.py` (2,643 -> 1,555 lines) into standalone ASCII `.js`
    files under `worldmedia_browser_scripts/` (`browser_eq_media.js`,
    `collect_links.js`, `media_meta.js`, `inspect_page.js`, `pause_media.js`,
    `resume_media.js`, `volume_poll.js`) resolved cleanly from both PyInstaller
    (`sys._MEIPASS`) and portable/source layouts.
- **Startup speed & packaging weight.**
  - Converted **Tuner**, **Computer**, **Browser**, **Now Playing**, **About**,
    **Settings**, and **Song Log** in `src/main.js` to generation-guarded
    dynamic `import()` chunks (with tiny shared helpers `src/lib/copy-labels.js`
    and `src/lib/tuner-band.js`), cutting initial `frontend/assets/index-*.js`
    from **907.9 KB -> 432.3 KB (-52.4%)**.
  - Replaced five separate `ssl.create_default_context()` calls in
    `SafeConnector.__init__` (`worldmedia_media.py`) with one thread-safe shared
    lazy `SSLContext`, removing ~0.59 s of repeated Windows certificate-store
    loading at startup.
  - Excluded 20 unused third-party and build-time packages (`cryptography`,
    `bcrypt`, `jinja2`, `markupsafe`, `setuptools`, `_distutils_hack`,
    `pkg_resources`, `PyInstaller`, `pefile`, `altgraph`, `win32ctypes`,
    `pydoc`, `pydoc_data`, `unittest`, `tkinter`, `tomli`, `tomllib`, `curses`,
    `_pyrepl`, `xmlrpc`) in `build_single_exe.py` and bundled
    `worldmedia_browser_scripts/` in both `build_single_exe.py` and
    `build_windows.py`. Single EXE dropped from **20,318,674 bytes ->
    14,298,885 bytes (-6,019,789 bytes / -29.6%)**.
- **Visual polish across all 6 themes.**
  - Refined **Browser Home** card framing, pinned shortcut tiles, favorite
    cards, and full-width empty states (`src/styles/browser.css`,
    `src/modes/browser-dashboard.js`).
  - Upgraded **Settings** modal section cards, accent headings, row dividers,
    and narrow/short-viewport responsiveness (`src/styles/base.css`).
  - Unified non-SVG framed empty states across **Library**, **Computer**, **Now
    Playing**, and **Browser** (`src/styles/base.css`, `library.css`,
    `computer.css`, `now-playing.css`, `browser.css`).
  - Fixed **My Playlists** & **Favorites** filter lockup (Issue #6): isolated
    catalog `Country` / `Lang` / `Year` filters from personal collections
    (`src/modes/library/filter.js`, `personal-controls.js`), switched `Year`
    inputs from `type="number"` to numeric text (`src/modes/library/shell.js`,
    applying at 0 or 4 digits), added a one-click **Clear filters** button to
    empty filtered views (`src/modes/library/render.js`), and wired the
    `search` event alongside `input` on the search field.
  - Enabled single-click playback on **Computer** track rows with pointer cursor
    and accidental double-click suppression (`src/modes/computer-table.js`,
    `src/styles/computer.css`), and multi-select source mixing on **Tuner** so
    any combination of **Radio**, **TV**, **Music**, **Videos**, **Audiobooks**,
    and **Web** interleaves cleanly on one dial while **★ Favorites** stays
    standalone (`src/modes/tuner.js`, `src/modes/tuner-media.js`).
  - Turbocharged the **Computer** local media scanner with parallel directory
    walking, singleflight `_DirectoryRealCache`, barrier-free multi-worker
    streaming tag reads (up to 12 workers), and batched publishing
    (`worldmedia_computer_library.py`), made **Computer** album-art scrolling
    instant with pure-Python 0.15 ms embedded cover extraction + direct JPEG
    sidecar serving + ref-counted scrolled-off fetch cancellation + dedicated
    un-throttled 6-slot local queue (`worldmedia_computer_art.py`,
    `src/lib/artwork.js`), fixed smooth anchored bidirectional infinite
    scrolling on 500+ channel Library playlists (`src/modes/library/render.js`,
    `src/modes/library/shell.js`), hid empty `Favorites 0` on **Computer** and
    trailing `0` chip counts on **Browser Home** (`src/modes/computer.js`,
    `src/modes/browser-dashboard.js`), and updated **Stream address...** for
    instant duplicate URL rejection and blank-backup-safe Save
    (`src/modes/library/stream-addresses.js`, `src/lib/station-stream-edit.js`,
    `src/styles/library.css`).
- **Post-4-way-audit UI responsiveness, security & reliability pass.**
  - Removed persistent `backdrop-filter: blur(...)` layers on opaque toolbars
    and modal scrims, shrank `.player-bar` shadow, dropped `box-shadow`
    transitions on cards/tiles (`70 ms` + instant `:active`), enabled
    `immutable` caching on hashed `/assets/*` files (`worldmedia_server.py`),
    added lazy-tab loading state + idle prefetch (`src/main.js`), guarded
    `capture-ui.js` DOM writes + 15 s idle poll + `rAF`-coalesced
    `player-bar-fit.js` + cached `loadEqState()`, short-circuited no-op
    `applyTheme()` WinForms IPC, paced Browser PCM FFTs & stopped idle Browser
    polling when closed/silent, narrowed `browser.js` overlay observer, skipped
    background `chain.js` redraws on Favorites/My Playlists, and replaced
    300-card `.is-playing` scans with 2-card `markPlayingCard()`.
  - Hardened injected Browser scripts against `Object.prototype.toJSON`
    spoofing and kept native `core.Source` authoritative (`worldmedia_browser.py`,
    `worldmedia_browser_scripts/*.js`), added 25 MiB bounded gzip decompression
    (`worldmedia_proxy_cache.py`, `worldmedia_routes_catalog.py`), fixed async
    `pause_media()` mute-fallback race, guarded `cancelled=None` + select-error
    loops in `worldmedia_media.py`, fixed `Settings → "What this means"`
    first-visit focus and `openDialog()` stacking guard, cleared stale
    `role="button"` on `#player-title`, and added a portable-launcher smoke
    check to `.github/workflows/release-windows.yml`.
- **Reproducible CI release workflow & SmartScreen readiness.**
  - Added `.github/workflows/release-windows.yml` (test gates, frontend build,
    portable ZIP + single EXE packaging, optional Authenticode PFX signing,
    headless EXE smoke test, `SHA256SUMS.txt`, artifact upload) and documented
    SmartScreen, SignPath Foundation, Microsoft Trusted Signing, and the
    fast-launch signed-runtime Portable ZIP in `docs/BUILD_WINDOWS.md`.

## Evidence

- `npm run build` produced `v0.2.0` assets with `index-*.js` at `432.3 KB` and
  all lazy mode/dialog chunks cleanly separated.
- `ruff check --select F,E9 .` reported 0 issues across all Python files.
- `npm test` passed 2,397 JavaScript tests (0 failures), including all contract,
  player, lazy-chunk, accessibility, My Playlists filter isolation, Computer
  single-click playback, Tuner multi-select source mixing, smooth 500+ playlist
  infinite scrolling, instant Computer album-art cancellation, instant duplicate
  URL / blank-field Save, and browser script syntax tests.
- `python -m unittest discover -s tests_python -p "test_*.py"` passed 1,095
  Python tests (0 failures, 15 opt-in live/integration tests skipped), including
  the concurrent walk / singleflight realpath scanner test, in-process MP3/FLAC/
  M4A embedded cover extraction test, and 4 new security/concurrency regression
  tests in `tests_python/test_audit_fixes.py`.
- Live Playwright E2E verification in headless Chromium (`1366x860`) against
  built `frontend/` and an isolated `worldmedia_server` confirmed:
  - Heavy tab/dialog chunks (`tuner`, `computer`, `browser`, `now-playing`,
    `about`, `settings`) are NOT fetched on initial Library boot and lazy-load
    cleanly on demand.
  - Rapid tab switching (`browser -> tuner -> computer -> now-playing ->
    library`) settles cleanly on the latest tab without stale renders.
  - `0.2.0` version displays in Settings and About; visual screenshot
    verification across Dark and Light themes confirmed clean Browser Home,
    Settings, Computer, and Now Playing layouts with **0 console errors** and
    **0 page errors**.
- Packaged headless smoke checks passed on both built artifacts:
  - `dist\WorldMediaWindows.exe`: healthy in `2,392 ms`, `/THIRD_PARTY_NOTICES.txt`
    served `0.2.0`, `/api/v1/browser/state` and `/api/v1/runtime` returned `ok`,
    authenticated `/api/shutdown` exited cleanly.
  - `dist\WorldMediaWindows\WorldMediaWindows.exe`: healthy in `1,586 ms`,
    `Valid` Authenticode signature (`Python Software Foundation`), `0.2.0`
    notices, `/api/v1/browser/state` and `/api/v1/runtime` `ok`, clean shutdown.
  - Portable ZIP audit: 637 entries, all 7 `worldmedia_browser_scripts/*.js`
    files and 4 `worldmedia_routes_*.py` modules present, 0 user-data /
    `downloads/` / `tools/` / `__pycache__` entries.

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 14,318,486 | `E204CC8E60359A75F7F29B064F1B662982873DCA9D66086019B2E3B85444392B` |
| `WorldMediaWindows-0.2.0-portable.zip` | 15,653,817 | `877D2565176A12AFFF09AC6E95D94EF7903390EF76055FE8F7AC6FE4346AEC8E` |
