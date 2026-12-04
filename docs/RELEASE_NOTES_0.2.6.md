# Open Media Explorer v0.2.6

Two quick precision and layout fixes requested in Issue #6 and Discussion #8 —
eliminating the **waveform seekbar** click dead-zone near the playhead and
reclaiming vertical song-list space in the floating **Computer** panel.

### Waveform Seekbar Precision (Issue #6)

- **No more click dead-zone near the playhead:** Clicking anywhere along the
  waveform seekbar — even 1–5 seconds ahead of or behind the current playback
  position — now jumps immediately on the first click to the exact cursor
  position.
- **Smooth single-seek mouse & touch scrubbing:** Shrunk the invisible slider
  thumb from `14px` to `2px` and added pointer-capture scrubbing with native
  range double-seek suppression (mouse and touch), guaranteed drag release on
  capture loss, and immediate slider focus so Left/Right arrow keys work right
  after clicking.

### Compact Computer Floating Panel Header (Discussion #8)

- **More vertical room for songs:** Moved the floating **Computer** panel's
  **Back** (`←`) and **Close** buttons down into the empty right side of the
  hero row alongside **Play folder** and **Shuffle**, freeing ~44 px of
  vertical height for the song list.
- **Clean narrow-window & refresh behavior:** Automatically wraps the controls
  cleanly below the hero row on narrow (`< 640px`) windows so titles and
  buttons never squeeze, and keeps keyboard focus on **Back** during live
  library refreshes while drilled into subfolders.

### Downloads

- **Portable ZIP (Fastest Launch — signed Python launcher, no `%TEMP%` unpack):** `WorldMediaWindows-0.2.6-portable.zip`
- **Single EXE:** `WorldMediaWindows.exe`
- **Checksums:** `SHA256SUMS.txt` · [Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.2.6.md) · [Previous release (v0.2.5)](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.2.5)
