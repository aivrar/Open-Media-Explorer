# Open Media Explorer v0.2.89

Release date: 2026-12-22

## Highlights

### Computer Subfolder Sort Guard & `Custom` Button Hint (Discussion #9)
- **Preserve saved `Custom` folder order when browsing in `A-Z` or `Year` (`src/lib/computer-folder-order.js`, `src/modes/computer-browse.js`, `src/modes/computer-table.js`):** Subfolder reordering (both sibling drag-and-drop and `Alt+ArrowUp` / `Alt+ArrowDown`) is now disabled while on the **`A-Z`** or **`Year`** sort tabs so an accidental move never switches tabs or overwrites an existing saved **`Custom`** order.
- **Visual `Custom` button blink cue & accessible guidance (`src/modes/computer-browse.js`, `src/modes/computer-table.js`, `src/styles/computer.css`):** Attempting to move a subfolder while on **`A-Z`** or **`Year`** keeps the saved order untouched, shows no drop insertion line, pulses the **`Custom`** sort button twice to guide you to switch first (with a static reduced-motion / forced-colors alternative and polite screen-reader announcement), and keeps dragging folders upward across siblings onto Computer playlists working cleanly without false blinks.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.89-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
