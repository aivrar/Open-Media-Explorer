# Open Media Explorer v0.2.62

Release date: 2026-12-14

## Highlights

### Now Playing Options Overhaul & Punchier Audio-Reactive Artwork (Discussion #9)
- **Cleaner, less verbose Now Playing options popover:** Reorganized into three tight sections (**Background**, **Artwork**, and **Display**):
  - **Background:** Replaced the `"Off"` chip and redundant `"Show"` label with a header **On/Off switch** (remembers your last active mode when toggled back on), single-row **Cover / Visualizer / Cover + Viz** chips, and live **range sliders** for **Cover**, **Blur** (smoothly backward-compatible with saved blur presets), and **Visualizer** strength.
  - **Artwork:** Kept one single live **Animated / Static** motion cue in the header (removing the duplicate labels from inside the dropdown), switched **Effect strength** to a live **range slider**, and renamed `"Spill onto UI"` to **`Dynamic`** (with a tooltip explaining the UI spillover).
  - **Display:** Renamed `"Sections"` to **Display** with concise labels (**Details**, **Wiki** + compact **Change article...**, **Surprise me**, and **Wide waveform** with extra context moved into tooltips).
- **Visibly punchy, flash-safe React to audio:** Added a fast-attack, smooth-release beat-kick transient tracker across all **22** artwork effects and **Dynamic** UI spillover so beats visibly drive distortion geometry, timing surge, and bleed streaks while keeping frame-wide mean luminance stable (zero brightness/colour-swap strobing), decaying cleanly in silence/pause, and staying still under `prefers-reduced-motion`.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.62-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
