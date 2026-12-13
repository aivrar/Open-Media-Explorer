# Open Media Explorer v0.2.56

Focused reliability and polish release resolving two **Issue #10** bugs: restoring embedded MPV video cleanly after minimizing and reopening the app (including restoring directly to Maximized), and eliminating the 200 px button-shift flash when exporting Favorites or Playlists.

## Highlights

### Reliable Embedded MPV Restore After Minimize (Issue #10)
- **No more black video screen after minimizing and restoring:** Replaced `pywebview`'s restore-only event hook with direct WinForms `Form.Resize` state tracking on the UI thread so restoring from Minimized to either Normal or Maximized reliably brings the embedded MPV video surface back.
- **Preserves playback visibility and live video frames:** Minimizing no longer lets collapsed `0x0` WebView measurements overwrite saved video visibility, restores panel geometry, clipping region, Z-order, and repaint cleanly (both while playing and while paused), forces deduplicated JS bounds resync on visibility/focus recovery, and still respects Browser, Settings, overlays, clipped docks, and Stop-while-minimized.

### Rock-Steady Favorites & Playlist Export Toolbar (Issue #10)
- **Eliminated the Export button jump/flash:** Moved Favorites and Playlist status messages into a dedicated, compact reserved status line below the toolbar controls with a stable scrollbar gutter and disabled scroll anchoring, keeping every button and selector completely stationary (`0 px` shift across 420 px to 1920 px viewports) before, during (`Saving playlist...`), and after export (`Saved ... in Downloads.`, skipped-item warnings, or errors).

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.56-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional Visualizer Clip Packs (12 Genre Bundles, 299 Clips including VP9 Alpha Cutouts):** [Download from the `clips-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/clips-packs) (or install directly inside the app via **Visualizer -> Clip Scenes -> Get Clip Packs**).
- **Optional 3D Model Packs (27 Themed Bundles, 2,105 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
