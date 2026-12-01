# v0.1.23 release verification - 2026-12-01

Two-way **Browser** volume and mute sync with the bottom player bar; dynamic
hiding of the capture button when unavailable; live top-of-list search result
counts in **Library → All Sources**; **Favorites** removal **Undo** toast;
tile-anchored **Computer** Music Folders and Movies scroll restore across tabs;
safer **IPTV** fallback channel matching; and a full 4-way security,
concurrency, and stability hardening sweep across the backend and frontend.
See the [release notes](RELEASE_NOTES_0.1.23.md).

## What changed and why

- **Two-way Browser volume & mute sync + dynamic capture hiding.** Connected
  in-page YouTube and HTML5 media player volume and mute controls two-way with
  the app's bottom player bar (`worldmedia_browser.py`,
  `src/lib/browser-client.js`, `src/lib/player.js`), hardened with
  `event.isTrusted` gesture filtering, captured `JSON.stringify`, host-mute
  safeguards, monotonic `seq` command ordering, and navigation/resume
  generation bumps. Updated `src/lib/capture-ui.js` to hide `#player-capture`
  when a source has no direct download or recording action while preserving
  active `Stop recording` controls even during local **Computer** playback.
- **Library search count, Favorites Undo, Computer scroll & IPTV fallback.**
  Added top-of-list search result counts beside the unclipped full-width
  `Collecting · Waiting · Done` status bar (`src/styles/library.css`,
  `src/modes/library/shell.js`, `src/modes/library/render.js`). Added an
  8-second **Favorites** removal **Undo** toast (`src/lib/favorite-undo.js`,
  `src/lib/state.js`) that restores exact list order, categories, custom names,
  edited stream addresses, and custom station EQ curves, pauses auto-dismiss on
  hover/focus, dismisses on `clearCache()` / `removeAllFavorites()`, and
  registers with `hasOpenAppOverlay()` in `src/modes/browser.js`. Anchored
  **Computer → Music → Folders** and **Movies** scroll positions by tile
  identity across tab switches (`src/modes/computer-window.js`,
  `src/modes/computer-albums.js`, `src/modes/computer-browse.js`). Hardened
  `src/adapters/iptv-org.js` fallback matching (`originalTitle`, country match,
  explicit-content filtering, and failover refresh).
- **4-way audit security, concurrency & reliability hardening.** Fixed
  concurrent same-title download/recording filename collisions
  (`worldmedia_downloads.py`, `worldmedia_recording.py`), truncated upstream
  `Content-Length` proxy cache poisoning and HTTP/1.1 keep-alive desync
  (`worldmedia_server.py`, `worldmedia_proxy_cache.py`), HTTPS-only managed
  FFmpeg policy and socket cancel (`worldmedia_ffmpeg.py`), SSRF NAT64 /
  multicast / mapped private IPv6 and cross-origin `Referer` stripping
  (`worldmedia_media.py`, `worldmedia_catalog.py`, `worldmedia_playlists.py`),
  loopback-only `WORLDMEDIA_BIND`, Origin enforcement on `POST /api/proxy`,
  ASCII-only `Content-Length` checks, `ComputerWaveform` non-blocking timeout &
  shutdown teardown, `ProcessAudioLoopback` thread lifecycle & non-blocking
  crash reset, single-pass nested empty cache dir cleanup, async DASH ownership
  guards, PeerTube `fc*`/`fd*` domain handling, corrupt-favorites prune
  protection, live Library detail star updates, adapter signal/abort fixes,
  short sleep-timer fade clamping, Computer Favorites keyboard tab stops, Tuner
  accessibility, and Visualizer notice/context-restore fixes.

## Evidence

- `npm test` reported 2,354 passing JavaScript tests (0 failures), including
  `tests/contracts.test.js` (16/16), `tests/audit-fixes.test.js`,
  `tests/favorite-undo.test.js`, `tests/browser-tab.test.js`,
  `tests/capture-ui.test.js`, `tests/computer-browser.test.js`, and
  `tests/library-orchestration.test.js`.
- Python unit tests (`python -m unittest discover -s tests_python`) passed
  across all 1,086 tests (1,080 existing + 6 new in
  `tests_python/test_audit_fixes.py`, 0 failures). `ruff check --select F,E9 .`
  reported no issues.
- Live Playwright end-to-end verification in Chromium (`1440×900`) against the
  built `frontend/` and an isolated `worldmedia_server` passed 5/5 scenarios
  with 0 console errors and 0 page errors: Library All Sources top search count
  + unclipped 1,003 px status bar, Favorites Undo toast positioning + live
  detail sync + full restore (order, category, custom name, custom stream
  address, and custom station EQ), Computer Movies exact tile-anchored scroll
  restore (`620 → 620`), Browser two-way volume sync + dynamic capture hiding,
  and Tuner accessibility.

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 20,318,674 | `D5881C46A0E556C4E30CFA4B8907B60FB213391D8A6FC3E56C86FF24456ED2D6` |
| `WorldMediaWindows-0.1.23-portable.zip` | 15,605,807 | `8ACA3FEFB3BBA5BF175F128431463C45B17D484708B492DFD13F0C5980D7E7EB` |
