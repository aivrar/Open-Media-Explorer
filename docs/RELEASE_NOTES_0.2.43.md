# Open Media Explorer v0.2.43

Release focused on **Computer Tab Exact Scroll & Location Preservation Across Tab Switches** (Issue #6).

## Highlights

### Computer Tab -- Exact Scroll & Location Preservation Across Tab Switches (Issue #6)
- **No more drift when you return to the Computer tab:** Fixed the jump up the list after switching away from the Computer tab and coming back. Docked-panel grids (Albums, Artists, Genres, Folders and Movies) used to restore your scroll at full width before the side panel narrowed the column count, so you landed rows above where you left on every return.
- **Exact row and tile offsets (`anchorExact`):** The exact row or tile scroll offset is now preserved across all Computer grids and table views (Songs, Albums, Artists, Genres, Folders, Movies, All videos, Shows, Favorites, Audiobooks, Authors and book chapters), even when no row is focused or the playing track changes while you are away. The spot is clamped safely if the list shrinks, and Back, Escape and keyboard navigation behave as before.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.43-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (21 Themed Bundles, 2,000 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
