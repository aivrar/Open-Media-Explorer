# Open Media Explorer v0.3.0

Release date: 2026-12-28

## Highlights

### Foobar2000-Style `Edit Layout` / `Lock Layout` Mode & Customizable Top-Level Tabs
- **Keep the signature look, customize everything, then lock it clean (`src/lib/layout-config.js`, `src/lib/layout-topbar.js`, `src/lib/layout-editor.js`, `src/styles/base/layout-editor.css`, `src/main.js`, `src/lib/state.js`, `src/lib/settings/tabs/appearance.js`):**
  - Existing profiles and fresh installs open **100% identically** out of the box (same themes, live Visualizer backdrop behind tabs, waveform & LED player bar, Film Showcase, Tuner, Library, Computer, Now Playing, Browser, and About).
  - Unlock **Edit Layout** anytime via **right-clicking the top tab bar**, **Settings → Appearance → `Edit Layout…`**, or **`Ctrl+Shift+L`**.
  - **5 Dedicated Top-Level Tabs:** Pin dedicated **`Movies`** (defaults to Film Showcase), **`Music`**, **`Audiobooks`**, **`Radio`**, and **`TV`** tabs directly onto the top bar alongside or instead of `Computer` and `Library` — each sharing the same underlying catalog & playback state with independent per-tab navigation, search, filter, and scroll memory.
  - **5 Starter Layout Presets:** Switch in one click between **Default Explorer**, **Media Center**, **Movies & Music**, **Radio & TV**, and **Minimal Player**, or drag-and-drop / keyboard-reorder (`Alt+←`/`Alt+→`), add, and hide tabs freely.
  - **Clean Locked Chrome:** Choose which optional layout knobs and toolbar buttons hide automatically when you click **`Lock layout`** (or press `Esc`) — every editing handle unmounts (the layout editor itself is lazy-loaded only while editing!) and every fresh launch starts cleanly locked.
  - **Seamless cross-app integration:** `Locate playing`, `Show in Computer/Movies/Music/Radio/TV`, Tuner local media bands & favorites, temporary hidden-Library / hidden-Browser visits (without mutating locked presets), drag-and-drop playlists, profile backups, and exclusion from public Media Packs all work cleanly across custom layouts.

### Film Showcase Genres Bar Alignment Fix
- **Fixed Genres tab far-right alignment & scrolling (`src/styles/computer/film-showcase.css`, `src/modes/computer-film-showcase.js`, `tests/v0300-showcase-genres.test.js`):**
  - Added explicit `grid-template-columns: minmax(0, 1fr)` on `.computer-showcase-main` and `min-width: 0` on `.computer-showcase-header` / `.computer-showcase-bar` so long Genre strips never blow out the stage column and shove posters/captions to the far right.
  - Added `white-space: nowrap` on Genre chips, horizontal mouse-wheel scrolling across overflowing Genre chips, automatic horizontal scroll reset to `All` when toggling from `A–Z` or clearing filters, and horizontal-only chip reveal that never jumps vertical scroll containers.

### Major Codebase Modularization & Cold-Startup Optimizations
- **Frontend monolith splits (zero breaking exports, zero circular chunk imports):**
  - **`src/lib/player.js`**: 5,367 → 1,846 lines across 11 cohesive `player-*.js` modules (eliminating 3 pre-existing circular imports).
  - **`src/lib/settings.js`**: 3,181 → 292 lines across 6 feature binders and 6 per-tab modules in `src/lib/settings/`.
  - **`src/modes/now-playing.js`**: 3,164 → 515 lines across 8 panel modules in `src/modes/now-playing/`.
  - **`src/modes/library/render.js`**: 2,200 → 216 lines across 5 modules in `src/modes/library/`.
  - **`src/modes/computer.js`** (3,134 → 7 lines) & **`src/modes/computer-browse.js`** (2,420 → 9 lines): decoupled into reusable `renderComputerSurface` + 9 domain/controller modules.
  - **`src/styles/base.css`** (3,866 → 8 lines) & **`src/styles/computer.css`** (3,248 → 7 lines): split into ordered `@import` partials preserving exact CSS cascade order.
- **Python backend modularization & faster cold start (`worldmedia_catalog.py`, `worldmedia_playlists.py`, `worldmedia_native.py`, `src/main.js`):**
  - Split **`worldmedia_catalog.py`** (3,143 → 443 lines, −85.9%) into `worldmedia_catalog_cache.py`, `worldmedia_catalog_parsers.py`, `worldmedia_catalog_assets.py`, and facade with 100% preserved bindings and verified portable ZIP + single-EXE packaging.
  - Made `defusedxml` lazy-loaded on XML feed/XSPF parsing instead of eager server boot, optimized `unblock_bundled_assemblies()` DLL scanning, and deferred non-active local-library hydration on cold start to browser idle (while waking immediately on Favorites, search, playback, or file drops).

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.3.0-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
