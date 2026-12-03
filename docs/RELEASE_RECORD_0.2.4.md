# v0.2.4 release verification - 2026-12-03

Released from `main` on Windows 11 x64 (`Python 3.13.11`, `PyInstaller 6.21.0`,
`Vite 8.3.6`). See the [release notes](RELEASE_NOTES_0.2.4.md).

## Summary of changes

- **Infinite Flow & Sacred Filigree Visualizer Expansion Pack (+24 new visuals
  — authored across Claude Code Opus 5.5 and Codex Astra 6.2, audited across
  2 review rounds by Codex Sol 6.2, and live GPU-verified on NVIDIA GeForce
  RTX 3060 via ANGLE D3D11 in both WebGL1 and WebGL2):**
  - **+6 Raymarched Sacred Architecture & Liquid Horizon scenes (24 palettes):**
    `Filigree Cathedral`, `Mercury Canyon`, `Spiral Sanctum`,
    `Obsidian Cloister`, `Luminous Aqueduct`, and `Celestial Vault`.
  - **+6 Infinite Tight Swirling Flow & Circle-Inversion scenes (24 palettes):**
    `Inversion Maelstrom`, `Filigree Vortex`, `Silk Eddies`,
    `Arabesque Infinity`, `Mobius Scrollwork`, and `Chrono Tapestry`.
  - **+6 Infinite-Flow Native Post-FX (`src/visualizer/own-fx.js`; 51 -> 57):**
    `Filigree Emboss`, `Mercury Sheen`, `Spiral Current`, `Cathedral Bloom`,
    `Inversion Halo`, and `Silk Refract` — linear-light luminance-preserving
    effects verified in WebGL1 & WebGL2.
  - **+6 Sacred-Filigree Overlays (`src/visualizer/overlay-patterns.js`;
    41 -> 47):** `Sacred Filigree`, `Gothic Rosette`, `Infinity Scrolls`,
    `Temple Coffer`, `Mobius Ribbons`, and `Chrome Caustics` (all 3 styles
    verified distinct across sizes `0.5-1.5`).
  - Zero modifications to the 127 existing scenes, 51 existing Post-FX, 41
    existing overlays, or `src/visualizer/vendor/`. Totals are now **139 scenes,
    57 Post-FX, and 47 overlays**.
- **2 community playlist fixes (Issue #6) + contributor hub (`packs/README.md`):**
  - **M3U/M3U8 export ordering (`worldmedia_backup.py`,
    `worldmedia_playlist_tables.py`, `worldmedia_playlists.py`):** Emits
    `#WORLDMEDIA-BACKUP:`, `#EXTGRP:`, and `#EXTVLCOPT:` before `#EXTINF:-1` so
    `#EXTINF` and the stream URL stay strictly adjacent for third-party players,
    accepts both layouts on import, deduplicates backups via
    `normalized_stream_key` before the 5-backup cap, and enforces printable
    ASCII on `#EXTVLCOPT:http-user-agent`.
  - **Custom short playlist names (`src/modes/tuner.js`, `src/lib/player-ui.js`,
    `src/modes/now-playing.js`, `src/modes/now-playing-surprise.js`):** Displays
    `playlistBadgeName(item)` across Tuner cards/tooltips, bottom player bar,
    Now Playing, and Surprise Me, auto-loads playlist names when starting in
    Tuner, and live-refreshes on rename with clean listener teardown.
  - **Community Media Packs contributor guide (`packs/README.md`):** Added
    browser and CLI PR instructions for submitting unpacked Media Packs under
    `packs/<pack-name>/`.

## Evidence

- `npm run build` produced `v0.2.4` assets cleanly (`390` modules, `0` errors).
- `ruff check --select F,E9` passed with `0` issues across all Python files.
- Full JavaScript test suite (`npm test`) passed **2,546 / 2,546** active tests
  (`0` failures; 1 optional `@napi-rs/canvas` Skia subtest skipped), including
  `tests/visualizer-expansion-wave4.test.js`,
  `tests/playlist-player-labels.test.js`, and `tests/tuner-card-size.test.js`.
- Live RTX 3060 GPU verification (`tests/helpers/visualizer-wave4-angle.py`)
  passed all 48 new looks and 6 new Post-FX in both WebGL1 and WebGL2 across
  `16:9`, `2.4:1`, and `32:9` viewports:
  - Peak contiguous-frame spatial luminance reversal: **0.669%** (limit `1.0%`;
    `Arabesque Infinity` `0.118%`, `Celestial Vault` `0.108%`)
  - Max displayed scene luminance step: `0.041062` (limit `0.045`)
  - Max per-pixel linear audio delta: `0.005163` (limit `0.008`)
  - Max Post-FX linear luminance error: `0.004092` (limit `0.005`)
  - Verified clean exit-77 capability skip when EGL config, float framebuffer,
    or browser cache env is unavailable.
- Python verification passed `test_playlists.py`, `test_packs.py`,
  `test_backup.py`, and `test_control_api.py` (**116 / 116** tests OK; 1 Windows
  symlink skip).
- `src/visualizer/vendor/` remained untouched.
- Packaged headless smoke checks passed on both built artifacts:
  - `dist\WorldMediaWindows.exe`: HTTP 200 on `/`, `/api/health` `ok`,
    `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`, `/api/v1/packs/export`
    method check (`405`), `/THIRD_PARTY_NOTICES.txt` served `0.2.4`, clean
    shutdown (`rc=0`).
  - `dist\WorldMediaWindows\WorldMediaWindows.exe`: `Valid` Authenticode
    signature (`Python Software Foundation`), HTTP 200 on `/`, `/api/health`
    `ok`, `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`,
    `/api/v1/packs/export` method check (`405`), `/THIRD_PARTY_NOTICES.txt`
    served `0.2.4`, clean shutdown (`rc=0`).

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 14,431,805 | `C98067D52FA9DFC16E8D83984439921CBD1A95D8E51E6AE78BFA433090E7380B` |
| `WorldMediaWindows-0.2.4-portable.zip` | 15,753,816 | `FDCE3F1E6A3CE7FD7E0D5147C40E570393C05B4C0C2AAC519C0DC8A9563A32C5` |
