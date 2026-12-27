# Open Media Explorer v0.2.103

Release date: 2026-12-27

## Highlights

### Computer Tab UI Polish, Zero-Layout-Shift Alert Toast & LED Folder Status Bars (Discussion #9)
- **Zero-layout-shift floating play-rejection alert toast (`src/modes/computer.js`, `src/styles/computer.css`):**
  - Converted `.computer-play-error` from an in-flow banner into a floating overlay toast anchored cleanly below `.computer-top-bar`, eliminating vertical layout shift so `Back`, breadcrumbs, subfolder bars, and media rows never jump out from under the cursor when the alert appears or auto-dismisses.
  - Added a compact dismiss **`×`** button (`.computer-play-error-close`) alongside **`Open Folders`** and focus-overlap dodging (`.is-bottom`, recalculated on focus, frame updates, scroll, notes resize, and window resize while staying steady when clicking buttons inside the toast) so keyboard-focused controls are never obscured.
- **Single-row horizontal-scrolling `Compact bar` for large subfolder lists (`src/modes/computer-browse.js`, `src/modes/computer-albums.js`, `src/styles/computer.css`):**
  - Replaced the clipped multi-row wrapping box on `.computer-folder-strip` with a crisp single-row horizontal scroll strip (`flex-wrap: nowrap; overflow-x: auto;`) with left/right overflow navigation arrows (preserving keyboard focus at both boundaries and when rescans remove subfolders), mouse-wheel horizontal scrolling (`deltaMode`-aware with natural vertical scrolling at boundaries), `ResizeObserver` chip-width tracking, preserved horizontal scroll position on `Back`, and blank-space double-click Back support across `.computer-folder-strip-shell`.
- **Consistent red pill `Not connected` badges on offline folders (`src/styles/computer.css`, `src/modes/computer-browse.js`, `src/modes/computer-albums.js`, `src/modes/computer-file-grid.js`):**
  - Switched `.computer-offline-badge` to danger red across all dark and light themes and applied compact red pill styling (`.computer-offline-badge.is-compact`) to offline subfolder chips in `Compact bar`, offline folder cards in `Folders` and `Top cards`, and inline offline folder cards in `Grid` / `Large` views so disconnected folders stand out immediately from connected file-count metadata.
- **LED vertical status bars inside the `Folders` button (`src/modes/computer.js`, `src/styles/computer.css`):**
  - Replaced the wide `Folders (N, M offline)` visual text with compact **`Folders`** + miniature vertical LED status bars — tall solid green bars for connected drives and shorter outlined red bars for disconnected drives (non-color-only distinction, capped proportionally at 16 bars while preserving minority states, with accessible `.sr-only` counts and high-contrast `forced-colors` fallbacks).
- **Icon-only `List` / `Grid` / `Large` file view switcher (`src/modes/computer.js`, `src/modes/computer-file-grid.js`, `src/styles/computer.css`):**
  - Streamlined the Computer file view switcher to compact, distinct SVG icons with accessible `aria-label` names and `title` tooltips (`List view`, `Grid view`, `Large grid view`), reclaiming horizontal toolbar space.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.103-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
