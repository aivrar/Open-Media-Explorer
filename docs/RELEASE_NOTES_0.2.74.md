# Open Media Explorer v0.2.74

Release date: 2026-12-18

## Highlights

### Multi-Select Backup Stream URLs & Drag-and-Drop EQ Pins for IPTV Chips (Discussion #9)
- **Multi-select up to 5 backup stream URLs in one pass (`src/modes/library/stream-addresses.js`, `src/styles/library.css`):** Upgraded **Stream address... -> Add backup / Find in playlists** to show up to 20 scrollable matching channels with accessible checkboxes, a live remaining-slots counter, **`Add selected (N)`**, and **`Clear`** actions while keeping one-click **`Use URL`** and single-select placeholder prompts intact. Checked backups persist across multiple search queries and playlist refreshes, automatically prune duplicates and trim to the 5-backup cap if you type/paste above, fill empty backup slots first before appending, and lock safely during save.
- **Drag-and-drop EQ pins onto IPTV chips, station cards & categories (`src/lib/eq-station-pins.js`, `src/lib/eq-quick-menu.js`, `src/modes/library/eq-pins.js`, `src/modes/library/render.js`, `src/modes/library/detail.js`, `src/modes/library/favorite-categories.js`, `src/styles/base.css`, `src/styles/library.css`):** Extended flicker-free EQ preset drag-and-drop from the player-bar **`EQ ^`** quick-pick menu to **Library / Favorites / My Playlists / IPTV-org station cards**, **Favorites category chips** (e.g. `News`, `Movies`, `All categories`, `Uncategorized`), **personal & browse media-type chips** (`TV`, `Radio`, `Audio`, `Video`, `All`), and the **Library detail header**. Added live **`EQ`** badges on pinned cards, detail headers, and category chips (click card/detail **`EQ`** or right-click/`Shift+F10` category/type chips to swap or clear pins), atomic rollback when pinning mixed online/local categories, immediate live playback EQ updates (including MPV-to-HTML5 handoff), zero conflict with Favorites reorder or picture/playlist drops, portable profile round-tripping for online station pins, and strict local-device-only storage for Computer favorites.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.74-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
