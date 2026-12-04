# Open Media Explorer v0.2.8

A focused quality-of-life release across **Audiobooks**, **Computer**, **Videos**,
**Now Playing**, **Waveform scrubbing**, and **Favorites**, delivering every item
from Discussion #8 and fixing large video grid resets from Issue #6.

### Audiobooks & Now Playing (Discussion #8)

- **Audiobook label & full uncropped covers:** `.m4b` and audiobook files now show
  **`AUDIOBOOK`** instead of `MUSIC` on Now Playing, with full uncropped cover art
  (`object-fit: contain`) for portrait and landscape book covers.
- **Embedded `.m4b` cover priority:** Audiobooks prefer embedded cover art over
  loose folder images (such as `Map of Narnia.jpg`), while exact filename-stem
  sidecars (`Book.jpg` next to `Book.m4b`) still win.
- **Resume & multiple Bookmarks:** Book pages show a **Resume** button, progress
  bar, and manual timestamp bookmarks (add, one-click jump, remove with Undo)
  persisted across restarts and profile backups; Now Playing includes a live Resume
  & Bookmarks strip while playing an audiobook.
- **Audiobook views & sorting:** Added **Books / Authors / Genres / Folders** views
  plus a **Books** sort dropdown.
- **Standalone `.m4b` series/author folder fix:** Standalone `.m4b` novels inside
  author or series folders keep their own titles and entries instead of collapsing
  into one combined book, while true multipart `.m4b` and `.mp3` books stay grouped.
- **Waveform chapter markers, bookmark dots & snap-to-chapter:** The waveform
  seekbar draws chapter ticks, chapter-aware hover tooltips, and bookmark dots with
  magnetic **snap-to-chapter** (hold **Shift** to bypass snap and scrub freely).

### Computer Tab, Videos & Favorites

- **Floating `Folders (N)` popover:** Keeps the folder manager inline only when no
  folders exist; once folders are added, `Folders (N)` opens a clamped floating
  popover below the button instead of taking ~180 px above the grid.
- **Video title source toggle (`Metadata` / `File name`):** Switch between embedded
  metadata tags and clean filenames right from the Videos toolbar across Movies,
  Shows, All videos, Video Folders, and playback.
- **Large Movies grid stability (Issue #6):** Non-artwork metadata updates
  (duration/probe results) no longer purge artwork caches; unchanged movie cards
  stay mounted with their thumbnails, scroll stays anchored across live scans, and
  open Movie details preserve scroll and focus.
- **Favorites category popover fix:** Clicking `New category...` on a Favorites card
  now repositions the popover above the fold, scrolls the form into view, and gives
  cleaner spacing between the input and `Add` / `Cancel` buttons.

### Downloads

- **Portable ZIP (Fastest Launch - signed Python launcher, no `%TEMP%` unpack):** `WorldMediaWindows-0.2.8-portable.zip`
- **Single EXE:** `WorldMediaWindows.exe`
- **Checksums:** `SHA256SUMS.txt` - [Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.2.8.md) - [Previous release (v0.2.7)](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.2.7)
