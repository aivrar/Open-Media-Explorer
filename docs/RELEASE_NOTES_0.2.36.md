# Open Media Explorer v0.2.36

Release focused on **waveform seekbar drag-to-end stability & stutter elimination (Issue #6)** and **Visualizer 3D Overlays `My 3D Folder` full shuffle, capacity, count, and scrollable list**.

## Highlights

### Waveform Seekbar Drag-to-End Stability & Stutter Fix (Issue #6)
- **End-clamped interactive scrubbing (`src/lib/player-waveform.js`, `src/lib/player.js`, `src/modes/now-playing.js`):** Clamped interactive waveform/seekbar clicks and drags 1 second short of the end (10% on clips under 10s) across the bottom player bar waveform, Now Playing wide waveform, and plain range slider.
- **Smooth drag preview & single clean seek (`src/lib/player-waveform.js`, `src/lib/player.js`, `src/modes/now-playing.js`):** Previewed scrub position smoothly during drag with one clean seek on release (eliminating the ~0.5s record-skip stutter), and held natural `ended` events firing mid-drag so scrubbing near the end never falls off the cliff into the next file.

### Visualizer 3D Overlays -- My 3D Folder Full Shuffle, Count & Scrollable List
- **500-model local capacity & full-folder shuffle (`worldmedia_models3d.py`, `src/visualizer/model3d-search.js`, `src/visualizer/model3d-controller.js`):** Raised local `My 3D Folder` capacity to 500 models / 1 MB manifest and included every model in `My 3D Folder` in Free-Flow shuffle instead of slicing off the first 24 before shuffling, while keeping online sources polite at 24 each.
- **Scrollable list, live count & clearer tooltip (`src/visualizer/model3d-panel.js`, `src/visualizer/visualizer.css`):** Displayed all folder models in the scrollable results list (even in short windows), showed the live folder model count under the source pills, and clarified the `My 3D Models (0)` tooltip.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.36-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
