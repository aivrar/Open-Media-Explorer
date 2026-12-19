# Open Media Explorer v0.2.77

Release date: 2026-12-19

## Highlights

### Local Video Picture Adjustments, Non-Click-Through EQ Undo Toast, Smart `#` Sort & Collection Stars (Issue #10 & Discussion #9)
- **Picture adjustments on local Computer videos (HTML5 + MPV) (Issue #10 - `src/lib/picture-panel.js`, `src/lib/picture-settings.js`, `src/lib/player.js`, `src/lib/mpv-playback.js`, `src/lib/mpv-client.js`, `worldmedia_mpv*.py`, `worldmedia_routes_mpv.py`, `src/styles/base.css`):** Enabled the player-bar **Picture** panel (Brightness, Contrast, Saturation, Hue, and all 5 Fit modes: `Whole`, `Fill`, `110%`, `125%`, `133%`) for local Computer videos (movies, shows, folder videos, and dropped local videos) across both HTML5 `<video>` and native MPV playback, preserving settings across video switches and EQ-triggered MPV-to-HTML5 handoff while keeping per-video local adjustments session-only and filtering local IDs/paths out of portable Picture settings.
- **Non-click-through EQ pin toast with one-click Undo (Issue #10 - `src/lib/eq-quick-menu.js`, `src/lib/eq-station-pins.js`, `src/lib/eq-store.js`, `src/lib/favorite-undo.js`, `src/styles/eq.css`):** Blocked click-through on `.eq-pin-status` toasts so clicks never activate obscured items underneath, added an **`Undo`** button whenever an EQ pin is cleared (single or batch category/type clears across Computer and Library views), paused timeout on hover or focus, and safely handled replacement toasts, deleted presets, and newer pins.
- **Disable Track `#` sorting when no tracks are numbered (Issue #10 - `src/modes/computer-table.js`, `src/modes/computer-browse.js`, `src/modes/computer-albums.js`, `src/lib/computer-catalog.js`, `src/styles/computer.css`):** Disabled the `#` / Track column header whenever the visible audio table has zero positive track numbers (clearing any stale `aria-sort` and updating dynamically as you search or switch lists) while keeping `Title`, `Artist`, `Album`, `Length`, and `Format` sortable.
- **One-click Favorite stars on Computer folders, albums & right-side music panel (Discussion #9 - `src/modes/computer-star.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-table.js`, `src/styles/computer.css`):** Added synchronized favorite star buttons to Computer Folder, Album, Artist, Genre, Show, Audiobook, and Book-group cards, detail headers, docked right-side Folder & Genre panels, and subfolder rows inside the docked right-side music folder tree (with zero overlap against `EQ` and Rename buttons, clean virtualized recycling, and live sync when individual tracks change).

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.77-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
