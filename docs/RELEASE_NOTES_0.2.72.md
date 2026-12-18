# Open Media Explorer v0.2.72

Release date: 2026-12-18

## Highlights

### Pin EQ Presets to Audiobooks, Albums, Videos & Folders (Discussion #9)
- **Full Computer EQ preset pinning with clean precedence (`src/lib/eq-computer-pins.js`, `src/lib/eq-store.js`, `src/lib/player.js`, `src/lib/mpv-playback.js`):** Pin any built-in or custom EQ preset (such as `Audiobook Correction`) to individual Computer files, **Audiobooks**, **Music Albums**, **Video Series / Movies**, **Folders** (deepest matching folder wins, hardened for Windows drive roots, UNC paths, mixed separators, and sibling folder names), or entire Computer sections (**All Audiobooks / All Videos / All Music**). Precedence resolves cleanly as `Item -> Container -> Deepest folder -> Ancestor folders -> Section -> Main EQ`, keeps local-device pins strictly out of portable transfers and Media Packs, automatically updates labels on preset rename and prunes pins on delete, and hands pinned MPV videos over to the EQ-capable player seamlessly at the current playhead.
- **Inline `EQ` buttons & visual cue badges (`src/lib/eq-computer-controls.js`, `src/modes/computer*.js`, `src/styles/computer.css`):** Added a crisp **`EQ`** button right in Audiobook, Music Album, Video Series/Movie, and Folder headers plus compact **`EQ`** visual cue badges directly on pinned cards/rows (showing direct vs. inherited status and preset tooltips with >= 5.07:1 contrast in dark & light themes), opening an accessible quick-pick popover on click without starting playback.
- **Drag-and-drop from the player-bar EQ quick-pick menu (`src/lib/eq-quick-menu.js`, `src/lib/eq-computer-controls.js`):** Drag any preset directly from the player-bar **`EQ ^`** menu onto an Audiobook, Album, Folder, or Video card/header with live drop-target highlighting, instant pinning, and confirmation feedback.
- **Searchable Computer library inside Equalizer (`src/lib/eq-overlay.js`, `src/styles/eq.css`):** Expanded the Equalizer's picker to **`Stations & Library...`** with **Audiobooks**, **Videos**, **Music**, and **Folders** filters alongside `All`, `Favorites`, `TV`, and `Radio` so you can search any book, album, movie, or folder (31 ms warm search across 25,000+ local tracks) and bulk-pin or clear presets right from inside Equalizer.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.72-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
