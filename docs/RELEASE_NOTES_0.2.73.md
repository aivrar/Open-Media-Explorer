# Open Media Explorer v0.2.73

Release date: 2026-12-18

## Highlights

### Browse-Grouping EQ Pinning & Flicker-Free Drag-and-Drop (Issue #10)
- **Pin & drop EQ presets onto Authors, Artists & Genres (`src/lib/eq-computer-pins.js`, `src/lib/computer-catalog.js`, `src/lib/computer-play.js`, `src/modes/computer-browse.js`, `src/modes/computer-table.js`, `src/lib/eq-overlay.js`):** Extended Computer EQ preset pinning beyond folders and containers so you can click **`EQ`** or drag-and-drop presets directly onto **Audiobook Authors**, **Audiobook Genres**, **Music Artists**, and **Music Genres** across cards, detail pages, docked panels, and table rows. Precedence resolves cleanly as `Item -> Container (Book/Album/Show) -> Author / Artist -> Genre -> Deepest folder -> Ancestor folders -> Section -> Main EQ`, keeps grouping cards inheriting only from their Section (never a random book's folder), syncs multi-part audiobook genres across all parts, adds accent-insensitive grouping search & bulk pinning to Equalizer's **`Stations & Library...`** picker, and keeps `worldmedia.eqcomputerpins.v1` strictly local-device-only.
- **Zero-flicker EQ preset drag-and-drop (`src/lib/eq-quick-menu.js`, `src/lib/eq-computer-controls.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/styles/computer.css`):** Eliminated the flashing forbidden/rejection cursor (circle with a slash) when dragging an EQ preset across headers and buttons like `Back`, `Play`, `Media`, `Notes`, star buttons, and table rows by handling both `dragenter` and `dragover` with `copy` acceptance, shielding non-drop inner controls during active EQ preset drags, adding a row-level hit surface for tables, closing drop gaps around Album `Back`, Book header/hero, and Movie controls, restricting the Book `Media` button to external file drops, and guaranteeing clean drag-state reset on drop, Escape, or cancel.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.73-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
