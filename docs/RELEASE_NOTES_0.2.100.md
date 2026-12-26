# Open Media Explorer v0.2.100

Release date: 2026-12-26

## Highlights

### Computer Top-Space Optimization (Discussion #9)
- **Inline `Sort` controls across all thumbnail file views (`src/modes/computer-file-grid.js`, `src/modes/computer-browse.js`, `src/modes/computer-albums.js`, `src/modes/computer-favorites.js`, `src/modes/computer.js`, `src/styles/computer.css`):**
  - Moved the **`Sort`** selector and ascending/descending toggle directly into the folder header (right beside **`Folders: ...`**), eliminating the dedicated Sort row above thumbnail grids.
  - Applied the same inline `Sort` mounting to TV Show episodes, Album tracks, Artist songs, Favorites, and flat Songs / All videos thumbnail views, automatically hiding when zero files match a search/rescan and cleaning up cleanly across view switches.
- **Single-row wide top bar & tighter vertical spacing (`src/modes/computer.js`, `src/styles/computer.css`):**
  - Wrapped the media-type chips (`.computer-kinds`) and toolbar (`.computer-toolbar`) in a responsive `.computer-top-bar` so wide screens combine both onto one crisp top row while narrower windows wrap gracefully.
  - Tightened top padding and vertical gaps across `.computer-root`, `.computer-detail-header`, and `.computer-folder-strip` to reclaim vertical room for artwork grids and lists.

### Tabbed Settings Menu (Discussion #9)
- **Six sticky, accessible Settings tabs (`src/lib/settings.js`, `src/lib/packs.js`, `src/styles/base.css`):**
  - Reorganized all twelve Settings sections into six clear tabs pinned above the scrollable dialog body:
    - **Appearance** — Theme, launch mode, Library/Tuner card sizes, sound meter, technical details, Tabs shown
    - **Playback** — Skip & video flip bar controls, Browser fullscreen, monitor wake/sleep, volume levelling, Night mode, Processor use
    - **Content** — Explicit/NSFW filter, Computer media PIN/password lock, Pick the best stream, Sources
    - **Tools** — MPV video engine, Recording tools (FFmpeg), Capture & storage, Local server port
    - **Storage** — Back up my data, Media Packs, Shader Packs, Station images, Prepare library, Cache controls, Reset profile
    - **About** — Guided tour, Updates & Check for updates on open (with a live accent dot on the **About** tab when an update is available), Version & Credits
  - Full WAI-ARIA tablist accessibility (`ArrowLeft`/`ArrowRight`/`Home`/`End` roving focus, `tabindex="0"` tabpanels included in modal Tab/Shift+Tab trapping, preserved form state across tab switches, remembered regular tab selection, direct `About` tab jump from the topbar update pill, and hidden-panel guarding for async Media Pack exports).

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.100-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
