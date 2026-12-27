# Open Media Explorer v0.2.106

Release date: 2026-12-27

## Highlights

### Custom IPTV Artwork in Recently Played, Per-Folder Film Showcase, Drag A–Z Scrubbing & Manual Film Info Editor (Discussion #9)
- **Custom IPTV & radio station images in `Recently Played` (`src/modes/now-playing.js`, `src/styles/now-playing.css`, `tests/v02106-recent-art-scrub-and-folder-showcase.test.js`):**
  - Updated **Recently Played** cards in empty **Now Playing** to resolve user-assigned custom station artwork (`stationImageSourceFor`, honoring live favorite names and hydrating custom station pictures on startup even before visiting Library/Tuner), react live to `onStationImagesChange`, and fall back cleanly to relay thumbnails or initials on error while enforcing the active explicit-content policy against live favorites.
- **Click-and-drag alphabetical scrubbing in `Film showcase` (`src/modes/computer-film-showcase.js`, `src/styles/computer.css`):**
  - Added full horizontal pointer click-and-drag scrubbing across the `# A–Z` strip using `nearestAlphaLetter` directional snapping, a live floating letter callout bubble outside the scrolling clip region, `>= 24×24px` accessible touch targets with `scrollbar-width: thin`, full `#`–`Z` drag reach across narrow viewports, and keyboard focus reveal (`revealLetter`) without scrolling the page.
- **Per-folder `Film showcase` toggle on the right-side File View Switcher (`src/modes/computer.js`, `src/modes/computer-browse.js`, `src/modes/computer-film-showcase.js`, `src/lib/state.js`, `src/styles/computer.css`):**
  - Added a 4th icon button (**Film showcase**, `data-file-view="showcase"`) to `.computer-file-view-switch` in **Videos** (**Folders**, including recursive folder search results, and **All videos**) while keeping it hidden in **Music** and **Audiobooks** (where a saved `showcase` preference cleanly falls back to `List` without being overwritten).
  - Opening any video folder in **Showcase** mode keeps the folder header, breadcrumbs, and navigable subfolder strip intact (hiding `Inline` layout like `List` view) so movies, anime, and music videos stay cleanly separated per folder.
- **Custom Wikipedia link & manual film metadata editor (`src/lib/film-fields.js`, `src/lib/film-overrides.js`, `src/lib/film-metadata.js`, `src/modes/computer-film-editor.js`, `src/modes/computer-film-showcase.js`, `src/lib/profile-storage.js`, `src/lib/state.js`, `worldmedia_runtime.py`, `src/styles/computer.css`, `tests/v02106-film-info-editor.test.js`, `tests_python/test_backup.py`):**
  - Added an **`Edit info`** button on every **Film showcase** card (standalone and per-folder) opening an accessible inline editor where users can:
    - Paste an English **Wikipedia URL or article title** and click **`Look up`** to fetch that exact article's synopsis plus linked **Wikidata** directors, cast, genres, rating, and validated IMDb link (with case-sensitive exact-title caching, abort safety, and validation rejecting bad links).
    - Click **Genre bubbles** (`Action`, `Adventure`, `Animation`, `Comedy`, `Crime`, `Drama`, `Horror`, `Romance`, `Sci-Fi`, `Thriller`, etc.) or add custom genres, and type or edit **Synopsis**, **Director(s)**, **Cast**, **Rating**, and **IMDb ID / link** directly.
  - Saved per-film overrides persist under `worldmedia.filmoverrides.v1` in profile storage (backed up with the profile, preserved by **`Purge cache`**, cleared by **`Reset profile`**), support explicitly clearing all genres (`genres: []`), update bottom **Genre** filter counts immediately, and include **`Reset to auto`** to restore automatic lookup anytime.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.106-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
