# v0.2.6 release verification - 2026-12-03

Released from `main` on Windows 11 x64 (`Python 3.13.11`, `PyInstaller 6.21.0`,
`Vite 8.3.6`). See the [release notes](RELEASE_NOTES_0.2.6.md).

## Summary of changes

Audited across 3 review rounds to explicit **`APPROVE`** by **Codex Sol 6.2**
(`gpt-6.2-sol`):

- **Waveform seekbar click dead-zone fix (`src/lib/player.js`, `src/styles/base.css`):**
  - Shrunk `.player-seek.is-waveform` invisible range thumb from `14px` to
    `2px` (`border: 0`) and set `touch-action: none`.
  - Added exact pointer-capture seeking (`pointerdown` with `preventDefault()`,
    slider `focus({ preventScroll: true })`, `setPointerCapture`, `pointermove`
    with 0.5 px dedupe, non-passive `touchstart`/`touchmove` suppression, and
    active-pointer `input` guard) so clicking even 1-5 s ahead of or behind the
    playhead jumps cleanly on the first click with zero Chromium mouse/touch
    double-seek.
  - Added `lostpointercapture` alongside `change`, `pointerup`,
    `pointercancel`, and `blur` in `finishSeek` so interrupted drags never leave
    `__seeking` stuck.
- **Compact Computer floating panel header (`src/modes/computer-music-panel.js`,
  `src/styles/computer.css`):**
  - Moved the floating Computer panel's **Back** (`←`) and **Close** buttons
    into the right side of `.computer-album-hero` (`64px minmax(0, 1fr) auto`,
    `align-self: end`), reclaiming ~44 px of vertical space for the song list.
  - Wrapped `.computer-music-panel-header` onto a full-width row below the hero
    in `.is-music-panel-compact` (`< 640px`) so narrow windows never squeeze
    titles or action buttons.
  - Preserved **Back** / **Close** button focus across live library refreshes
    when DOM reparenting blurs the moved header.

## Evidence

- `npm run build` produced `v0.2.6` assets cleanly (`390` modules, `0` errors).
- `ruff check --select F,E9` passed with `0` issues across all tracked Python files.
- Full JavaScript test suite (`npm test`) passed **2,559 / 2,559** active tests
  (`0` failures; 1 optional `@napi-rs/canvas` Skia subtest skipped), plus
  **71 / 71** passing under `--test-isolation=none` for the targeted seekbar,
  player, and Computer browser suites.
- Python unit tests passed (`test_computer_waveform`, `test_build_windows`,
  `test_build_single_exe`, `test_control_api`: **39 / 39** tests OK).
- Live Playwright Chromium verification confirmed single-seek mouse clicks
  (`+3 s` / `-3 s`), touchscreen tap (`has_touch=True`), outside-slider drag
  release, preserved slider focus, and non-overlapping hero layout at both
  `960px` desktop and `280px` compact widths.
- `src/visualizer/vendor/` remained untouched (`0` diffs).
- Packaged headless smoke checks passed on both built artifacts:
  - `dist\WorldMediaWindows.exe`: HTTP 200 on `/`, `/api/health` `ok`,
    `/api/v1/session` `ok`, `/api/v1/runtime` `ok`, `/api/v1/browser/state`
    `ok`, `/api/v1/packs/export` method check (`405`),
    `/THIRD_PARTY_NOTICES.txt` served `0.2.6`, clean shutdown (`rc=0`).
  - `dist\WorldMediaWindows\WorldMediaWindows.exe`: `Valid` Authenticode
    signature (`Python Software Foundation`), HTTP 200 on `/`, `/api/health`
    `ok`, `/api/v1/session` `ok`, `/api/v1/runtime` `ok`,
    `/api/v1/browser/state` `ok`, `/api/v1/packs/export` method check (`405`),
    `/THIRD_PARTY_NOTICES.txt` served `0.2.6`, clean shutdown (`rc=0`).

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 14,437,645 | `6451A785C910F2F346EBB9B774835559A6729A9A0A16D23249B613AA2C1702E4` |
| `WorldMediaWindows-0.2.6-portable.zip` | 15,758,390 | `A264F9313A0A179D26E149CB05831DD29C5E3D7CC659660186501E588088B39F` |
