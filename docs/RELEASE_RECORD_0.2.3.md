# v0.2.3 release verification - 2026-12-03

Released from `main` on Windows 11 x64 (`Python 3.13.11`, `PyInstaller 6.21.0`,
`Vite 8.3.6`). See the [release notes](RELEASE_NOTES_0.2.3.md).

## Summary of changes

- **Additive Media Pack Export & Import (`Settings -> Data -> Media Packs` —
  implemented with Codex Astra 6.2 and independently verified across 3 review
  rounds by Codex Sol 6.2):**
  - Added `worldmedia_packs.py`, `/api/v1/packs/export`, and
    `/api/v1/packs/import` wired through `worldmedia_routes_catalog.py` and
    `worldmedia_server.py`, plus frontend workflow in `src/lib/packs.js` and
    `src/lib/settings.js`.
  - Exports selected playlists, favorites, custom favorite names, category
    chips, and station artwork (`PNG`, `JPEG`, `WebP`, `GIF`) as a clean `.zip`
    (`pack.json`, `playlists/*.m3u8`, `images/*`) ready for direct sharing or
    GitHub contributor pull requests (`packs/<pack-name>/`).
  - Public-stream query allowlist keeps legitimate public stream parameters
    (such as `?format=aac` and `?channel=123`) while withholding credentialed,
    private-network, or unrecognized query/path/metadata URLs and reporting
    withheld/omitted/promoted counts cleanly.
  - Strictly additive non-destructive import preserves existing playlists,
    favorites, custom names, categories, and displayed station artwork
    (including legacy and custom-named pictures), resolves normalized duplicate
    streams/playlists without orphaning artwork, enforces CSRF/Origin/token,
    zip-slip/symlink/size caps, and magic-byte validation, and refreshes
    committed lists on partial client limits or scan warnings.
- **4 community UI polish fixes (Discussion #8):**
  - **Windowed Tuner tone-knob toggle stability (`src/modes/tuner-layout.js`,
    `src/modes/tuner-dial.js`, `src/styles/tuner.css`):** Keeps the dial axis
    and station column steady on toggle, coordinates knob reveal with the
    180 ms dial transition (honoring `prefers-reduced-motion`), and preserves
    the station list when the stage is too short for tone controls.
  - **Floating video dock framing (`src/styles/base.css`, `src/lib/player.js`):**
    Caps `.video-dock` width from intrinsic video aspect ratio when `max-height`
    constrains height and clips overlays to the rounded frame, eliminating the
    dark right-edge strip.
  - **5-second waveform seekbar arrow keys (`src/lib/player-ui.js`,
    `src/lib/player.js`):** `ArrowLeft`/`ArrowRight` (and `ArrowUp`/`ArrowDown`)
    step 5 seconds (`Shift` = 1 second) from exact fractional playback position
    and duration so the exact track end is reachable cleanly.
  - **Recording `Stopping...` cursor (`src/styles/base.css`):** Disabled
    `stop-recording` uses `cursor: default` instead of `cursor: not-allowed`.

## Evidence

- `npm run build` produced `v0.2.3` assets cleanly (`378` modules, `0` errors).
- `ruff check --select F,E9` passed with `0` issues across all Python files.
- Full JavaScript test suite (`npm test`) passed **2,535 / 2,535** tests (`0`
  failures, `0` skips), including `tests/packs.test.js`,
  `tests/player-ui.test.js`, `tests/video-dock.test.js`, and
  `tests/live-timeline.test.js`.
- Python verification passed full discovery (**1,122** tests; re-verified
  `test_station_images.py` + `test_packs.py` 63/63 OK and `test_packs.py` +
  `test_playlists.py` + `test_backup.py` + `test_control_api.py` 110/110 OK).
- `src/visualizer/vendor/` remained untouched.
- Packaged headless smoke checks passed on both built artifacts:
  - `dist\WorldMediaWindows.exe`: HTTP 200 on `/`, `/api/health` `ok`,
    `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`, `/api/v1/packs/export`
    method check (`405`), `/THIRD_PARTY_NOTICES.txt` served `0.2.3`, clean
    shutdown (`rc=0`).
  - `dist\WorldMediaWindows\WorldMediaWindows.exe`: `Valid` Authenticode
    signature (`Python Software Foundation`), HTTP 200 on `/`, `/api/health`
    `ok`, `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`,
    `/api/v1/packs/export` method check (`405`), `/THIRD_PARTY_NOTICES.txt`
    served `0.2.3`, clean shutdown (`rc=0`).

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 14,408,720 | `CF726BDD9B14D534B0653391ED758BE947725DFEFFC2EF3CD5ED85370274A6EF` |
| `WorldMediaWindows-0.2.3-portable.zip` | 15,728,980 | `EE226A8B8B603E0DD7D2908BC073D8A8F72D4BCAB5117F8E78F8DF669F8D4F84` |
