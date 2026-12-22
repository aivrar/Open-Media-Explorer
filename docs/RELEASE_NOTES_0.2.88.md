# Open Media Explorer v0.2.88

Release date: 2026-12-22

## Highlights

### MPV Video Dock, EQ Visibility & Tuner HEVC Playback Fixes (Issue #10)
- **Keep MPV video visible alongside Equalizer & `EQ ^` (`src/lib/player.js`, `src/lib/eq-placement.js`, `src/lib/eq-overlay.js`, `src/lib/eq-quick-menu.js`):** Opening the main Equalizer modal or the `EQ ^` quick-select chevron now checks overlap against the actual EQ panel rect (instead of the full-viewport backdrop) and shifts clear of `#video-dock` whenever screen space permits - keeping MPV video playing visibly beside EQ while still yielding cleanly whenever overlap or a native dropdown is unavoidable (and keeping MPV keyboard shortcuts yielded while EQ is open).
- **Restore floating video move/drag arrows in Computer tab (`src/styles/base.css`, `src/lib/player.js`, `src/modes/computer-music-panel.js`):** Kept the left/right move/drag button (`video-dock-pos-btn`) visible in Computer mode even when the right-side rail is docked (only fixed stages like Tuner, Now Playing, and fullscreen hide it). Moving the video to `bottom-center` or `bottom-left` now releases the right-rail width and bottom reservation so the right-side panel reclaims full height.
- **Fixed Tuner HEVC/H.265 audio-only stuck `"Loading ..."` state (`src/lib/player.js`, `src/lib/mpv-playback.js`, `worldmedia_mpv_player.py`):** Fixed `syncMpvPicture` returning early before checking `FIRST_FRAME_SAFETY_MS` when `video_ready === false`, added safe `source_aspect` fallback in `worldmedia_mpv_player.py` once playback is presenting and advancing (preventing a hidden `0x0` HWND from deadlocking HEVC output geometry), and added automatic `syncMpvSurface` retry on status polls until visible bounds are confirmed.

### Computer Subfolder Sorting (`A-Z` / `Year` / `Custom`), Year Editing & `Export` Label (Discussion #9)
- **Subfolder `A-Z`, `Year`, and `Custom` sorting (`src/lib/computer-folder-order.js`, `src/modes/computer-browse.js`, `src/modes/computer-table.js`, `src/modes/computer-window.js`, `src/lib/profile-storage.js`, `worldmedia_runtime.py`, `worldmedia_packs.py`):** Added subfolder sort controls (`A-Z`, reversible `Year` ascending/descending, and `Custom`) in the right-side Computer folder panel. Automatically detects unanimous album years from track metadata, displays crisp year badges with inline 4-digit year editing (`1000..2999`, clearing restores tag detection), supports sibling drag-and-drop and `Alt+ArrowUp`/`Alt+ArrowDown` keyboard reordering (without breaking expanded trees, track drops, or EQ pin drops), syncs `Play folder` and `Shuffle` playback order, and persists preferences in local profiles/backups while excluding them from public Media Packs.
- **Cleaner playlist `Export` button (`src/modes/computer-playlist-view.js`):** Shortened the Computer playlist button label from `Export .m3u8` to **`Export`** while keeping UTF-8 `.m3u8` export and `.m3u8` tooltip/accessibility labels intact.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.88-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
