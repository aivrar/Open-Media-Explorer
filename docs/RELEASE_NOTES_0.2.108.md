# Open Media Explorer v0.2.108

Release date: 2026-12-27

## Highlights

### Reliable Horizontal Video Flip (MPV & HTML5/IPTV), Remembered Window Placement & Adjacent `-10s` / `+10s` Skip Buttons (Issue #11)
- **Horizontal video flip (`⇄`) in PC (MPV) & TV (IPTV/HTML5) mode (`worldmedia_mpv_player.py`, `src/lib/player.js`, `src/lib/player-ui.js`, `src/lib/video-veil.js`, `src/styles/base.css`, `src/index.html`, `tests/v0299-flip-and-skip.test.js`, `tests_python/test_mpv.py`):**
  - Fixed horizontal video flip doing nothing on local PC videos playing in embedded native MPV under Windows zero-copy hardware decoding (`--hwdec=auto-safe` / `d3d11va`): enabling flip now automatically switches MPV to copy-back decoding (`auto-copy`), falls back to software decoding (`no`) if a decoder rejects `vf=hflip`, reconciles actual `vf`/`hwdec` properties after any ambiguous IPC timeout (forcing cleanup/restart if unknown), and restores `auto-safe` cleanly when unflipped or stopped.
  - Unified HTML5/IPTV video flip synchronization (`syncVideoFlipSurface()`) across playback transitions, fullscreen toggles, metadata loads, and channel switches, added a dedicated fullscreen flip button inside `#video-dock:fullscreen`, fixed `hasLocalVideo()` during fade-out, and mirrored `video-veil.js` transition snapshots so flipped IPTV streams stay flipped seamlessly without flashing unflipped frames.
- **Remembered window size, position & maximized state with small-laptop clamping (`worldmedia_window_state.py`, `worldmedia_native.py`, `worldmedia_browser.py`, `tests_python/test_window_state.py`, `tests_python/test_browser_tab.py`, `tests_python/test_build_single_exe.py`, `tests_python/test_build_windows.py`):**
  - Persisted the app window's normal size, screen position, and maximized state locally in `<state_dir>/window-state.json` via atomic writes, capturing valid placement immediately on bind and on move/resize/state changes so minimizing, fullscreening, or closing immediately never loses your last layout.
  - Scaled default and minimum window dimensions cleanly by actual window/monitor DPI (`GetDpiForWindow`) and clamped startup bounds and fullscreen-exit restoration against the current monitor's `WorkingArea`, keeping the app comfortably sized and never oversized or off-screen on smaller laptops or after display/taskbar changes.
- **Adjacent `-10s` and `+10s` skip buttons (`src/index.html`, `src/styles/base.css`, `src/styles/wide-waveform.css`, `tests/contracts.test.js`, `tests/player-bar-start.test.js`, `tests/player-bar-wide-title.test.js`, `tests/v0299-flip-and-skip.test.js`):**
  - Grouped the optional **`-10s`** and **`+10s`** skip buttons side-by-side right after **`Play`** and **`Stop`** (`[Play] [Stop] [-10s] [+10s]`) so skipping backward and forward sits directly adjacent while keeping **`Play`** and **`Stop`** anchored horizontally when switching between live and seekable media.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.108-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
