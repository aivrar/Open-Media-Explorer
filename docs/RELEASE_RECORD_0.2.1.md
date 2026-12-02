# v0.2.1 release verification - 2026-12-02

Released from `main` on Windows 11 x64 (`Python 3.13.11`, `PyInstaller 6.21.0`,
`Vite 8.3.6`). See the [release notes](RELEASE_NOTES_0.2.1.md).

## Summary of changes

- **Visualizer musical responsiveness (implemented with Codex Astra 6.2,
  independently verified & approved by Codex Sol 6.2 across 4 review rounds).**
  - Enabled tone tracking (`MOOD_TONE_RELEASED = true` in
    `src/visualizer/tone.js`).
  - Added gentle tempo-scaled base animation speed (`0.78x` -> `1.0x` ->
    `1.25x`, eased over ~2 s) and wider `MOOD_STRENGTH` (`0.72` / `1.0` / `1.22`)
    guarded downstream by per-scene `maxSpeed` caps, active-frame slew, and the
    rolling 1-second flash ledger.
  - Fixed Slow Drift (`src/visualizer/drift.js`) halving >150 BPM tracks down
    to ~80 BPM; high-BPM tracks now stay at the flash-verified `150 BPM`
    ceiling.
  - Added calibrated `locked` / `organic` / `neutral` rhythm classification
    with 3-evaluation hysteresis (`src/visualizer/mood.js`) and `1.9x` character
    weighting across scenes, post-FX, and overlays.
  - Added `2.5x` gentle mood weighting to overlay shuffle while keeping
    `color_strobe` roll-time gated and `Lightning` manual-only; scaled FX
    excitement dynamically strictly inside user `FX_BUDGETS`, `FX_MAX_ACTIVE`,
    and `FX_COST_BUDGET`.
  - Added faster direct `calm <-> energetic` fast-track transitions (`1.5 s`
    hold, `4.5 s` cooldown), ±6% live-rock tempo tolerance (`relatedRatio`),
    bounded harmonic BPM (`60-200 BPM`) with weak-pulse freeze, sustained-energy
    drop verification, and motion-only `resetMotion()` on reduced-motion
    (`still`) entry so lower-cap scenes never exceed their cap and the rolling
    flash ledger is never pruned.
- **Studio Equalizer, 16-style LED sound meter & four new themes.**
  - Redesigned the 10-band Equalizer with dual-axis (vertical + horizontal)
    rotary knobs and automatic **Advanced** scroll-into-view.
  - Added 16 distinct LED sound meter styles (including swinging Analog VU
    needle, horizontal Stereo Rails, Arc Gauge, Dot Matrix, Harmonic Ribbons,
    Pulse Rings, Waterfall, Starburst, and more) with click-to-cycle on the
    bottom bar and a toggleable Show/Hide stylizer in **Now Playing**.
  - Added four multi-tone dark themes: **Synthwave**, **Sunset**, **Nordic**,
    and **Studio**.
- **Community & UI polish.**
  - Fixed Tuner per-dial hover glow, Library/Favorites `Lists` toggle,
    zero-shift Now Playing `MUTED` badge, icon-only Shutdown button, and About
    "check for updates often" note.

## Evidence

- `npm run build` produced `v0.2.1` assets cleanly (`348` modules, `0` errors).
- `ruff check --select F,E9 .` reported `0` issues across all Python files.
- `npm test` passed **2,448 / 2,448** JavaScript tests (including the new
  `tests/visualizer-musical-response.test.js` regression suite; `computer-library.test.js`
  confirmed 23/23 standalone with warm search of 10,576 entries in `9.96 ms`).
- `python -m unittest discover -s tests_python -p "test_*.py"` passed **1,095**
  Python tests (`0` failures, `15` opt-in live/integration tests skipped).
- `src/visualizer/vendor/` remained untouched; all modified/added source and
  test files verified ASCII-only with CRLF endings.
- Packaged headless smoke checks passed on both built artifacts:
  - `dist\WorldMediaWindows.exe`: HTTP 200 on `/`, `/api/health` `ok`,
    `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`,
    `/THIRD_PARTY_NOTICES.txt` served `0.2.1`, clean shutdown.
  - `dist\WorldMediaWindows\WorldMediaWindows.exe`: `Valid` Authenticode
    signature (`Python Software Foundation`), HTTP 200 on `/`, `/api/health`
    `ok`, `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`,
    `/THIRD_PARTY_NOTICES.txt` served `0.2.1`, clean shutdown.

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 14,335,024 | `53A1F39FFDB3FF79B30CC6E1FCFC924C2B71EF37F746A2B36C9A3B97CF921AC1` |
| `WorldMediaWindows-0.2.1-portable.zip` | 15,671,213 | `6693052D5BB37F69D8C3FEF6BBAE925E20CA65CB62A76586DB0BEEC87D05DDC8` |
