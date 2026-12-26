# Open Media Explorer v0.2.97

Release date: 2026-12-26

## Highlights

### Click-to-Sort Headers Across All Computer Tables (Discussion #9)
- **Full header sorting everywhere (`src/modes/computer-table.js`, `src/modes/computer-columns.js`, `src/modes/computer-browse.js`, `src/modes/computer-favorites.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer-window.js`, `tests/computer-file-views-and-sorting.test.js`):**
  - Enabled click-to-sort on **Video folder** tables (`Title`, `Year`, `Length`, `Size`, `Quality`, plus optional `Format`), **Audiobook folder** tables, **TV Show episode** tables (`Episode`, `Title`, `Length`, plus optional video columns — preserving season headings on ascending Episode sort), **Audiobook chapter & multi-file** tables, and **Genres** tables.
  - Added non-destructive 3-state header sorting (`ascending` -> `descending` -> saved custom order) to **Computer Favorites** and **Session Playlists** so sorting never overwrites your manual drag-and-drop order.
  - Preserved keyboard focus on inline folder table sort buttons across repeated sorting presses.

### List / Grid / Large Thumbnail Views for Individual Computer Files (Discussion #9)
- **Visual thumbnail browsing for files (`src/modes/computer-file-grid.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-favorites.js`, `src/modes/computer.js`, `src/lib/state.js`, `src/styles/computer.css`, `tests/computer-file-views-and-sorting.test.js`):**
  - Added a persistent **`List` | `Grid` | `Large`** view switcher in the Computer toolbar (`settings.computerFileView`) for screens displaying individual files (**Videos -> Folders**, **All videos**, **Music -> Songs**, **Music/Audiobook Folders**, **Album tracks**, **Artist songs**, **TV Show episodes**, and **Favorites**).
  - Virtualized thumbnail cards display embedded cover art (or cached video poster frames when a video has no embedded cover) using uncropped `4:3` framing for videos and square tiles for audio, requesting high-resolution artwork in **`Large`** mode and retaining cached covers when folders are offline.
  - Full parity with List view: synced inline **Sort** selector + ascending/descending toggle (preserving your sort order and file anchor across view switches), active playing highlight, favorite star, EQ pin, video Resume bar, Ctrl/Shift multi-select & multi-item drag-to-playlist, A-Z scrubber clearance, double-click empty space to go up a folder, and Favorites category list pills & drag/keyboard reordering in Custom order.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.97-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
