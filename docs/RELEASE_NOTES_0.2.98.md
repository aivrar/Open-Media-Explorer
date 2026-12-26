# Open Media Explorer v0.2.98

Release date: 2026-12-26

## Highlights

### Embedded WebP Cover Art Support Across MKV, MP4/M4V/MOV, M4A/M4B & Audio Formats (Issue #10)
- **Full embedded WebP detection and extraction (`worldmedia_computer_art.py`, `worldmedia_computer_probe.py`, `worldmedia_computer_tags.py`, `worldmedia_computer_library.py`):**
  - Added an in-process Matroska/EBML attachment reader (`_mkv_spans`) supporting `.mkv`, `.mka`, and `.webm` — reading embedded JPEG, PNG, and WebP covers from direct `Attachments`, primary/secondary `SeekHead` jumps, and unindexed trailing attachments while ignoring subtitle fonts and preferring primary `cover`/`poster` attachments.
  - Extended in-process MP4 cover extraction (`_mp4_spans`) to `.mp4`, `.m4v`, and `.mov` (both ISO FullBox `meta` and legacy QuickTime `meta`, including leading `free` atoms) and accepted MP4 `covr` data types `0` and `28` plus 12-byte `RIFF....WEBP` magic sniffing in `worldmedia_computer_tags.py` (MP4/M4A/M4B and ID3 `APIC`/`PIC`).
  - Updated FFprobe metadata extraction (`probe_fields`) to recognize image `codec_type == "attachment"` streams (`image/webp`, `.webp`, etc.) and added fast, deadline-bounded in-process cover discovery for both new scans, manual folder rescans (without spawning FFprobe for already-probed videos), and upgraded libraries with previously cached video frames.

### Local Folder Rescan Reliability & Status Accuracy (Issue #10)
- **Parallel folder availability probing & spin-up resilience (`worldmedia_computer.py`, `worldmedia_computer_library.py`, `src/modes/computer.js`):**
  - Added `folder_ids` batch filtering to `ComputerFolders.list()` so multi-folder rescans probe all folders in parallel instead of waiting sequentially on each offline drive before reaching connected local folders.
  - Added spin-up grace (`timeout_scale=3.0`) for targeted single-folder rescans and raised `_DIRECTORY_TIMEOUT` from `2.0s` to `8.0s` so spinning-up local hard drives no longer time out and report 0 files.
  - Updated the walking scan label in `src/modes/computer.js` to show `Looking for files...` until files are counted rather than prematurely displaying `Looking for files... 0 found`.

### Tightened Subfolder-to-Files Spacing & Video Resume Pill Alignment (Discussion #9)
- **Compact subfolder strip above files (`src/styles/computer.css`):**
  - Sized the subfolder card viewport in split folder views (`flex: 0 1 auto`, capped at `min(46%, two rows)`) so folders with one row of subfolders sit directly above the `Sort` bar and file thumbnails/table with no half-screen empty gap.
- **Responsive video `Resume` pill placement (`src/styles/computer.css`):**
  - Positioned `.computer-file-card > .computer-video-resume` using container-query thumbnail height (`container-type: inline-size` with `75cqw` for `4:3` video thumbnails, `100cqw` for `1:1` tiles, and `150cqw` for `2:3` Movies posters) so the `Resume` button always sits cleanly inside the lower edge of the artwork and never overlaps movie titles at any card width.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.98-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
