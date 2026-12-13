# Open Media Explorer v0.2.55

Focused polish release resolving two **Issue #10** visual bugs: eliminating unwatched-side waveform flicker while click-dragging to scrub and removing the black frame around embedded MPV video playback.

## Highlights

### Flicker-Free Waveform Scrubbing (Issue #10)
- **No unwatched-side flicker while dragging or hovering:** Fixed the waveform rewind-hover rendering condition so hovering or dragging behind the playhead never illuminates unplayed bars on the right half of the waveform.
- **Single-playhead drag preview across both seekbars:** Both the bottom player bar waveform and the Now Playing wide waveform now paint one consistent drag position per frame without intermediate playback updates fighting the scrub preview, while keeping forward-hover previews, chapter snapping, 5x/20x fine-grain dragging, Shift free-scrub, and clean playback restoration on cancel or release.

### Edge-to-Edge Embedded MPV Video Dock (Issue #10)
- **Removed the black frame around embedded MPV videos:** Removed the 42 px black top control bar and border around the docked MPV video surface and replaced it with a tight, DPI-aware WinForms region cutout covering only the compact corner controls (windowed, fullscreen, and optional Commercial button), properly disposing previous WinForms `Region` objects on every resize or hide.
- **True display aspect-ratio matching:** Synced the video dock's aspect ratio directly from MPV's actual display dimensions, anamorphic scaling, and rotation metadata (with clean resets on stop or media switches), eliminating black pillarbox and edge gaps across 16:9, 4:3, 1.85:1, 2.39:1, and portrait videos across 100%-200% Windows display scaling while preserving Computer rail alignment, Tuner height, Now Playing clearance, and fullscreen letterboxing.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.55-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional Visualizer Clip Packs (12 Genre Bundles, 299 Clips including VP9 Alpha Cutouts):** [Download from the `clips-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/clips-packs) (or install directly inside the app via **Visualizer -> Clip Scenes -> Get Clip Packs**).
- **Optional 3D Model Packs (27 Themed Bundles, 2,105 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
