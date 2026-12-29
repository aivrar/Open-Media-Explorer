# Open Media Explorer v0.3.3

**Release date:** 2026-12-28

v0.3.3 restores the classic default bottom player bar layout with the **album/station thumbnail and track info anchored back on the far left** while keeping the adjacent `-10s`/`+10s` skip buttons and the optional **`Center playback controls`** layout toggle.

---

## What Changed

- **Restored default player bar track order (`src/index.html`, `src/styles/base/player-bar.css`, `src/styles/base/responsive-and-a11y.css`, `src/styles/base/video-dock.css`, `src/styles/wide-waveform.css`, `src/styles/base/layout-editor.css`):**
  - Placed `[Thumbnail + Title + Artist + Favorites]` (`meta`) back at the far left (`meta controls actions progress volume`) across default, live, measuring, hidden-progress, stacked, and Now Playing **Wide Waveform** layouts.
  - Preserved the adjacent `-10s` / `+10s` button grouping right after Play and Stop (`[Play] [Stop] [-10s] [+10s] [Prev] [Next] [Shuffle]`).
  - Kept **Edit Layout → Toolbar & chrome → `Center playback controls`** working identically for users who prefer playback buttons centered in the bar.
  - Preserved 4px focus-ring clearance on stacked narrow-window `.player-primary` rows so keyboard outlines around artwork and transport buttons are never clipped.

---

## Downloads
- **Single-file EXE (recommended):** `WorldMediaWindows.exe`
- **Fast-launch Portable ZIP:** `WorldMediaWindows-0.3.3-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
