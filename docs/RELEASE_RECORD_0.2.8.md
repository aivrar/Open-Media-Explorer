# v0.2.8 release verification - 2026-12-04

Released from `main` on Windows 11 x64 (`Python 3.13.11`, `PyInstaller 6.21.0`,
`Vite 8.3.6`). See the [release notes](RELEASE_NOTES_0.2.8.md).

## Summary of changes

- **Audiobooks & Now Playing (Discussion #8; `worldmedia_computer_art.py`,
  `worldmedia_computer_library.py`, `worldmedia_computer_probe.py`,
  `worldmedia_runtime.py`, `src/lib/book-bookmarks.js`,
  `src/lib/computer-catalog.js`, `src/lib/computer-play.js`,
  `src/lib/part-resume.js`, `src/lib/player-computer.js`,
  `src/lib/profile-storage.js`, `src/modes/computer.js`,
  `src/modes/computer-browse.js`, `src/modes/now-playing.js`,
  `src/styles/now-playing.css`):**
  - Displays `AUDIOBOOK` instead of `MUSIC` on Now Playing for `.m4b` and
    audiobook files, with full uncropped cover rendering (`object-fit: contain`).
  - Prefers embedded `.m4b` cover art over loose folder images (`Map of Narnia.jpg`)
    while preserving exact filename-stem sidecars (`Book.jpg` beside `Book.m4b`).
  - Adds Book page **Resume**, progress bar, and manual timestamp **Bookmarks**
    (add, jump, remove + Undo) persisted across restarts & profile transfer, plus
    a live Resume & Bookmarks strip on Now Playing.
  - Adds **Books / Authors / Genres / Folders** views and a **Books** sort
    dropdown in Audiobooks.
  - Keeps standalone `.m4b` novels inside author/series folders distinct instead
    of merging them into one combined book while keeping true multipart books
    grouped.
- **Waveform chapter markers, bookmark dots & snap-to-chapter (Discussion #8;
  `src/lib/player-waveform.js`, `src/lib/player.js`):**
  - Renders chapter ticks, chapter-aware hover tooltips, and bookmark dots on the
    waveform seekbar with magnetic **snap-to-chapter** (hold **Shift** to bypass
    snap and scrub freely).
- **Computer tab floating `Folders (N)` popover, Video title source toggle &
  Movies grid stability (Discussion #8 & Issue #6; `src/lib/state.js`,
  `src/lib/computer-library.js`, `src/modes/computer.js`,
  `src/modes/computer-albums.js`, `src/modes/computer-browse.js`,
  `src/modes/computer-folders.js`, `src/modes/computer-table.js`,
  `src/styles/computer.css`):**
  - Keeps the folder manager inline only on empty state; once folders exist,
    `Folders (N)` opens a clamped floating popover below the button.
  - Adds `Titles: Metadata` / `Titles: File name` toggle in the Videos toolbar
    (`settings.computerVideoTitles`) across Movies, Shows, All videos, Video
    Folders, and playback.
  - Prevents non-artwork metadata updates (duration/probe completion) from
    purging artwork caches; reuses unchanged movie cards, anchors scroll across
    live scans, and keeps open Movie details scroll and focus intact.
- **Favorites card category popover polish (`src/modes/library/card-category.js`,
  `src/styles/library.css`):**
  - Repositions the card category popover above the fold and scrolls the form
    into view when `New category...` expands (or a status message appears), with
    `flex: 0 0 auto` and cleaner vertical spacing between the input and `Add` /
    `Cancel`.

## Evidence

- `npm run build` produced `v0.2.8` assets cleanly (`395` modules, `0` errors).
- Targeted JavaScript test suites passed:
  - `computer-browser`, `computer-catalog`, `computer-art-rescan`,
    `computer-player`, `player-waveform`, `now-playing-tab`: **279 / 279** passed.
  - Card & category suites (`favorite-categories`, `card-category`, tuner card
    tests): **59 / 59** passed.
- Python test suite passed (`1,136 / 1,136` including `test_computer_art`,
  `test_computer_library`, `test_computer_probe`, `test_computer_loudness`), and
  `ruff check --select F,E9` passed with `0` issues.
- Hygiene verified: `0` non-ASCII additions, CRLF intact, `src/visualizer/vendor/`
  untouched (`0` diffs).
- Headless smoke check on `dist\WorldMediaWindows.exe` returned HTTP `200` on
  `/api/health` (`ok=True`) and `/` HTML.

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 14,459,268 | `4AC4C7D5AF6D50D680DFEA8086BC67B2528709EC64F551A3A8C79466163C72E2` |
| `WorldMediaWindows-0.2.8-portable.zip` | 15,779,833 | `0DE16DE168BEB0BB688BEB68B4757D7B939B37EB07834CC82228650D61AA254F` |
