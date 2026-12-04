# v0.2.7 release verification - 2026-12-03

Released from `main` on Windows 11 x64 (`Python 3.13.11`, `PyInstaller 6.21.0`,
`Vite 8.3.6`). See the [release notes](RELEASE_NOTES_0.2.7.md).

## Summary of changes

Designed with **Claude Code Fable 5.2**, implemented across **Codex Astra 6.2**
and **Claude Code Opus 5.5**, and audited across 3 full bug-hunt rounds by
**Codex Sol 6.2**:

- **Computer tab full-height floating side sheet & 240ms video dock fade
  (`src/modes/computer*.js`, `src/styles/computer.css`, `src/lib/player.js`,
  `src/styles/base.css`, `src/styles/tuner.css`):**
  - Full-height floating side sheet (`position: absolute` — zero grid column
    reflow, zero tile redraws, fixed hero + scrolling track list fitting
    15–20+ songs cleanly), smart opposite-side docking on first open, full-height
    placement beside floating video with live `#app` `MutationObserver` video
    breakpoint tracking, and non-collapsing narrow/stacked fallback.
  - Smooth 240 ms opacity/scale video dock fade-out preserving the outgoing
    frame while audio starts immediately (canceled cleanly if a new video starts;
    instant under reduced motion and fullscreen).
- **Scoped folder/subfolder rescan, auto-rescan on deleted files, Shuffle all &
  player-bar Shuffle (`worldmedia_computer*.py`, `worldmedia_routes_computer.py`,
  `worldmedia_server.py`, `src/index.html`, `src/lib/computer-*.js`,
  `src/lib/player*.js`, `src/modes/computer*.js`, `src/modes/now-playing.js`):**
  - Validated `folder_id` + `subdir` scoped rescan on `POST /api/v1/computer/scan`
    (Windows case-aware prefix matching, preserving move recovery across later
    full scans), automatic 5 s cooldown-guarded rescan on `COMPUTER_FILE_GONE`,
    and an in-panel **Rescan** button beside **Close** with focus preservation.
  - Top-left **Shuffle all** action on Computer, live `#player-shuffle` toggle &
    indicator in the bottom player bar (hidden for audiobooks/live/idle), and
    subtle **Shuffle** badge on **Now Playing**.
- **Now Playing redesign & live Visualizer backdrop (`src/modes/now-playing*.js`,
  `src/styles/now-playing*.css`, `src/modes/visualizer-backdrop.js`,
  `src/lib/now-playing-background.js`, `src/lib/visualizer-slot.js`,
  `src/main.js`, `src/lib/state.js`, `src/lib/settings.js`):**
  - Moved **Surprise Me** to the bottom of Now Playing with video-dock clearance.
  - Added out-of-the-way top-right `⋯` options popover unifying Background
    (`Off`, `Cover`, `Visualizer`, `Cover + Visualizer`), Cover strength, Cover
    blur (`Sharp`, `Light`, `Medium`, `Strong`), Visualizer strength (`1–100`),
    and **File / stream details** & **About (Wikipedia)** toggles; trimmed those
    two Now-Playing-only rows from Settings.
  - Added 84% translucent text plate behind `.np-info` so album covers (and
    hue-matched ambient tint when no cover exists) shine clearly while keeping
    WCAG contrast across all themes, plus generalized `attachVisualizerBackdrop`
    with cold-tab `holdVisualizerHandoff()` zero-remount handoff.
- **Tuner hi-fi receiver overhaul (`src/modes/tuner.js`, `src/styles/tuner.css`):**
  - Single-row top bar with `⋯` View popover (`Stations`, `Tone knobs`,
    `Visualizer` stepper, `Card size`), segmented pill band switch, inset hi-fi
    receiver display strip with Shuffle/Next/Open attached, borderless numbered
    preset bank over a translucent panel (zero `backdrop-filter`), station-first
    dial readout with dark bezel, and clean `-webkit-text-stroke` labels on the
    tone knobs.
- **Issue #6 IPTV HLS half-open auto-resume (`src/lib/player.js`):**
  - Bounded (strictly max 2 retries per attach) automatic resume when a
    non-user-paused IPTV HLS stream finishes buffering while stuck paused under
    `Loading...`, honoring intentional Pause (including native Pause during
    rebuffering/recovery) and autoplay denial.

## Evidence

- `npm run build` produced `v0.2.7` assets cleanly (`394` modules, `0` errors).
- `ruff check --select F,E9` passed with `0` issues across all tracked Python files.
- Full JavaScript test suite (`npm test`) passed **2,586 / 2,586** active tests
  (`0` failures; 1 optional `@napi-rs/canvas` Skia subtest skipped).
- Python unit tests passed (`test_computer_library`, `test_control_api`,
  `test_build_windows`, `test_build_single_exe`, `test_packs`, `test_playlists`:
  **149 / 149** tests OK; 1 Windows symlink skip).
- `src/visualizer/vendor/` remained untouched (`0` diffs).
- Packaged headless smoke checks passed on both built artifacts:
  - `dist\WorldMediaWindows.exe`: HTTP 200 on `/`, `/api/health` `ok`,
    `/api/v1/session` `ok`, `/api/v1/runtime` `ok`, `/api/v1/browser/state`
    `ok`, `/api/v1/packs/export` method check (`405`),
    `/THIRD_PARTY_NOTICES.txt` served `0.2.7`, clean shutdown (`rc=0`).
  - `dist\WorldMediaWindows\WorldMediaWindows.exe`: `Valid` Authenticode
    signature (`Python Software Foundation`), HTTP 200 on `/`, `/api/health`
    `ok`, `/api/v1/session` `ok`, `/api/v1/runtime` `ok`,
    `/api/v1/browser/state` `ok`, `/api/v1/packs/export` method check (`405`),
    `/THIRD_PARTY_NOTICES.txt` served `0.2.7`, clean shutdown (`rc=0`).

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 14,448,654 | `F87E359ACFAFF6B8BF42C11067718FF12C06B7AD3DAA40C4EF504DEE09043903` |
| `WorldMediaWindows-0.2.7-portable.zip` | 15,768,311 | `D6617074A92340A220C29792F0B1E9D3DD7B2A4A2FB604BEB125D8C7583DBB07` |
