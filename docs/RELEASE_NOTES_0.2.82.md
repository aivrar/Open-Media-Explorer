# Open Media Explorer v0.2.82

Release date: 2026-12-20

## Highlights

### Balanced Equal-Weight Smart Playlists & Zero-Shift Tuner Tone Knobs (Issue #10)
- **Equal-weight mixing across Smart Playlist selections (Issue #10 - `src/lib/computer-smart-playlist.js`, `src/modes/computer-playlist-view.js`):** Each selected **Artist / Band** and each selected **Genre** now receives an equal randomized share of tracks whenever available, so large discographies no longer drown out smaller genres or artists (for example, 120 + 80 + 11 tracks targeting 25 songs now splits `8/8/9` instead of `12/12/1`), with deduplicated overlap handling, automatic redistribution when a small selection runs out, balanced duration mixing in **Hours** mode, preserved artist-variety spacing, and accurate live previews.
- **Zero horizontal shift when toggling Tuner Tone Knobs (Issue #10 - `src/styles/tuner.css`, `src/modes/tuner-tone-knobs.js`, `src/modes/tuner-layout.js`):** Fixed unpositioned Tone Knob SVGs temporarily triggering a root scrollbar during Tuner stage measurement (which shifted the stage and controls sideways by several pixels). Toggling **Tone knobs** ON or OFF now measures `0.000 px` horizontal shift across all viewports and scrollbar styles while keeping Bass, Treble, and Loudness non-overlapping, keyboard-accessible, and click-through-safe.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.82-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
