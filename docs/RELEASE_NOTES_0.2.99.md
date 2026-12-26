# Open Media Explorer v0.2.99

Release date: 2026-12-26

## Highlights

### Computer Media PIN / Password Unlock Fix (Issue #11)
- **Proper lock-gate dismissal & direct Settings unlock (`src/modes/computer.js`, `src/lib/computer-lock.js`, `src/lib/settings.js`, `src/modes/library/`):**
  - Fixed `destroyGate()` in the Computer tab so unlocking removes `.computer-lock-gate` before mounting `.computer-root`, eliminating the stuck lock overlay after entering the correct PIN or password.
  - Added a direct **Unlock** button under **Settings -> Content**, prevented premature lock flashes when saving or changing passwords, guarded async PBKDF2 verification against concurrent locks/cancels, and kept locked Computer favorites, counts, and search/detail views hidden across Library while locked.

### Horizontal Video Flip & `-10s` / `+10s` Skip Controls (Issue #11)
- **Bottom player bar controls with optional Settings toggles (`src/index.html`, `src/styles/base.css`, `src/styles/wide-waveform.css`, `src/lib/player.js`, `src/lib/player-ui.js`, `src/lib/settings.js`):**
  - Added **`-10s`** (`#player-skip-back`) and **`+10s`** (`#player-skip-forward`) seek buttons flanking Play/Stop for seekable media (automatically hidden on live/non-seekable streams) and a **Flip video horizontally** toggle (`#player-flip`) between the sound meter and time readout.
  - Added **Show -10s / +10s skip buttons** and **Show horizontal video flip button** toggles under **Settings -> Playback** (both enabled by default, collapsing cleanly with zero empty gaps when hidden).
- **Full playback parity across HTML5, MPV, and Browser (`worldmedia_mpv_player.py`, `worldmedia_mpv_host.py`, `worldmedia_browser.py`, `worldmedia_browser_scripts/browser_eq_media.js`, `src/lib/mpv-client.js`, `src/lib/browser-client.js`):**
  - Works seamlessly across HTML5 `<video>` (keeping active captions mirrored upright in `#video-flip-cues` and disabling mirrored native controls), embedded native MPV (`vf=hflip` plus snapshot `flip_h` and `seekable` tracking), and Browser tab video (including open shadow trees, same-origin iframes, SPA route reconciliation, and rapid seek accumulation).

### Seamless Now Playing Song Art Transitions (Discussion #9)
- **Zero station-logo flash between songs (`src/modes/now-playing.js`, `src/styles/now-playing.css`):**
  - Keeps the outgoing song cover visible across both the main hero cover/backdrop and **Beside info** placements while the next song's artwork lookup runs on the same station, crossfading directly from Song A to Song B (and adding an outgoing `.np-song-art-fade` crossfade for **Beside info**).
  - Separates station identity from station-logo artwork identity so late-resolving station logos update quietly behind active song art without clearing the display, while smoothly restoring the station image when a song genuinely has no cover, playback pauses, Song Art is turned off, or the station changes.

### Opt-in Check for Updates on Open (Discussion #9)
- **Automatic startup check & clickable topbar indicator (`src/lib/update-status.js`, `src/lib/settings.js`, `src/main.js`, `src/index.html`, `src/styles/base.css`):**
  - Added **Check for updates on open** under **Settings -> About** (off by default to preserve zero unsolicited network requests unless opted in).
  - When enabled, performs one silent background check on idle startup, caches the result for the session, reveals a subtle clickable **`Update vX.Y.Z`** pill in the topbar (and dot on Settings) that jumps straight to **Settings -> About -> Updates** with the one-click update button ready, shares in-flight startup/manual requests cleanly, and preserves already-verified staged updates via semantic version comparison.

### Optimized Computer Mixed-Folder Layouts (Discussion #9)
- **`Inline`, `Compact bar`, and `Top cards` subfolder layouts (`src/modes/computer.js`, `src/modes/computer-browse.js`, `src/modes/computer-file-grid.js`, `src/modes/computer-albums.js`, `src/styles/computer.css`):**
  - Eliminates empty right-hand space in mixed Computer folders (folders containing both subfolders and direct files) via a persisted **`Folders:`** layout selector right in the folder header:
    - **`Inline`** (default): In `Grid` and `Large` views, renders subfolders inline at the start of the unified file thumbnail grid with a crisp `Folder` corner emblem, folder artwork, item count, favorite star, EQ pin, shuffle indicator, and rename action; in `List` view, renders a sleek compact horizontal folder strip.
    - **`Compact bar`**: Displays subfolders in a thin, wrapping bar of single-line folder chips above the files across `List`, `Grid`, and `Large`.
    - **`Top cards`**: Keeps the classic separate subfolder card row above the files.
  - Preserves file-relative playback indices, sorting (keeping subfolders grouped first while sorting files), multi-select, drag-and-drop, focus and file scroll anchors across view/layout switches and live rescans, and clean rename popover teardown.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.99-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
