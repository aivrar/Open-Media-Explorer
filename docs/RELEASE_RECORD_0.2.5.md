# v0.2.5 release verification - 2026-12-03

Released from `main` on Windows 11 x64 (`Python 3.13.11`, `PyInstaller 6.21.0`,
`Vite 8.3.6`). See the [release notes](RELEASE_NOTES_0.2.5.md).

## Summary of changes

Implemented across **Claude Code Opus 5.5** and **Codex Astra 6.2**, audited
across 2 review rounds by **Codex Sol 6.2**:

- **Export Media Pack hardening (`worldmedia_packs.py`, `src/lib/packs.js`,
  `src/lib/settings.js`, `src/styles/base.css`):**
  - Pre-fills a sensible default pack name, uses inline `novalidate` red error
    validation inside `<dialog class="pack-dialog">`, keeps the dialog open
    with live progress while exporting and on any error (with bold red
    `data-state="error"` feedback inside the dialog and Settings row), closes
    only on success, displays the exact filename and portable app `downloads\`
    folder path, and highlights the **Open folder** button.
  - Raised `MAX_MEMBERS` to `2,000` (keeping `32 MiB` compressed / `64 MiB`
    uncompressed bounds), tolerates empty `favoriteGroups` /
    `stationimageowners` strings, skips unreadable station images individually,
    and checks each image individually against the remaining pack budget (so an
    oversized image never blocks later smaller images that fit, reporting
    `skipped_images` cleanly).
- **Computer tab floating low horizontal overlay panel
  (`src/modes/computer-music-panel.js`, `src/modes/computer.js`,
  `src/styles/computer.css`):**
  - Replaced the grid-shrinking side flyout with a floating low horizontal
    overlay card over the bottom-right (stretching full width below `640px`).
  - Zero column reflow, zero viewport height change (extra bottom scroll room
    applied via `.computer-grid-space` `margin-bottom`), zero mounted-tile
    rebuilding on open, swap, or close (even when scrolled past the opener or
    at the bottom in a short docked grid), and preserves the open panel +
    subfolder navigation stack across tab switches to Now Playing and back.
- **Backup stream source & manual notes (`src/lib/station-stream-addresses.js`,
  `src/lib/station-stream-edit.js`, `src/lib/playlists.js`,
  `src/modes/library/stream-addresses.js`, `src/styles/library.css`):**
  - Auto-displays matching imported playlist badges beside backup stream rows
    (canonical URL matching including raw Unicode & percent-encoded paths) and
    supports optional sanitized 40-character manual notes synced with the
    profile.
- **Real-time stream failover status (`src/lib/media-failover.js`,
  `src/lib/start-failover.js`, `src/lib/player.js`, `src/lib/player-ui.js`,
  `src/modes/library/detail.js`, `src/modes/library/render.js`):**
  - Displays live attempt progress across the bottom player bar (including
    during automatic reconnect), the Library Stream Address editor rows
    (`Trying`, `Playing`, `Failed`), and the active Library card, clearing
    cleanly on pause, stop, or connect.
- **Zero-jitter Subtitles button (`src/lib/player.js`, `src/lib/player-ui.js`,
  `src/styles/base.css`):**
  - Reserves a steady slot for `#player-subtitles` during IPTV and online video
    switches (dimmed/disabled when captions are absent), hiding cleanly for
    audio-only streams and TV-to-audio fallbacks.

## Evidence

- `npm run build` produced `v0.2.5` assets cleanly (`390` modules, `0` errors).
- `ruff check --select F,E9` passed with `0` issues across all Python files.
- Full JavaScript test suite (`npm test`) passed **2,558 / 2,558** active tests
  (`0` failures; 1 optional `@napi-rs/canvas` Skia subtest skipped;
  `tests/computer-library.test.js` re-verified standalone 23/23 OK with warm
  search `10.63 ms`), including 54/54 tests in `tests/computer-browser.test.js`
  and updated pack, failover, stream-address, and subtitle suites.
- Python verification passed `test_packs.py`, `test_playlists.py`,
  `test_backup.py`, and `test_control_api.py` (**118 / 118** tests OK; 1
  Windows symlink skip).
- `src/visualizer/vendor/` remained untouched.
- Packaged headless smoke checks passed on both built artifacts:
  - `dist\WorldMediaWindows.exe`: HTTP 200 on `/`, `/api/health` `ok`,
    `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`, `/api/v1/packs/export`
    method check (`405`), `/THIRD_PARTY_NOTICES.txt` served `0.2.5`, clean
    shutdown (`rc=0`).
  - `dist\WorldMediaWindows\WorldMediaWindows.exe`: `Valid` Authenticode
    signature (`Python Software Foundation`), HTTP 200 on `/`, `/api/health`
    `ok`, `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`,
    `/api/v1/packs/export` method check (`405`), `/THIRD_PARTY_NOTICES.txt`
    served `0.2.5`, clean shutdown (`rc=0`).

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 14,436,992 | `B21F213C6AF1711A0D13E452E936BD4AEFAF2C37E7B006F781A0A9DE906DB145` |
| `WorldMediaWindows-0.2.5-portable.zip` | 15,757,797 | `4F9508B5199BE7BA314EAAEC31236EE61CC8ED93323299DA88D3E1176E6D04DD` |
