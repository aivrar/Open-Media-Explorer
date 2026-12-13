# Open Media Explorer v0.2.53

Release focused on Visualizer Clip Scenes upgrades (**Built-in Clip Packs**, **My Clips Folder** with clickable music-type genre filters, and real **VP9 Alpha transparent `.webm`** video overlays) alongside three **Issue #10** fixes for Favorites/Playlist multi-select safety and local video scrubbing.

## Highlights

### Visualizer Clip Scenes: Built-in Clip Packs, Local Folder & Transparent Cutouts
- **Downloadable Built-in Clip Packs (`clips-packs`):** Clip Scenes adds a **Built-in** source with live clip counts and a **Get Clip Packs** manager right inside the Visualizer (mirroring 3D Overlays' Built-in Packs). Browse and install 12 themed genre bundles (**299 clips** across **Transparent Cutouts**, **Dancing Girls**, **Heavy Metal & Rock**, **Club/EDM**, **Hip-Hop & Rap**, **Skate/Surf/Action**, **Cartoons & Anime**, **Trippy**, **Music Gear**, **Retro**, **Cosmic**, and **Silhouettes**) with mandatory SHA-256 verification, live progress, cancellation, and one-click removal.
- **My Clips Folder & Music-Type Folder Pills:** Drop your own `.mp4`, `.m4v`, or `.webm` videos (organized in subfolders up to four levels deep) into `WorldMediaWindows-data/clips/` and enable **My Clips Folder** in **Search in**. Clickable folder pills let you filter Free-Flow playback by music type across both **Built-in** packs and **My Clips Folder**, and saved **My Clips** entries replay cleanly across restarts.
- **Transparent-Background `.webm` (VP9 Alpha) Support:** The Clip Scenes WebGL renderer now preserves the alpha channel of VP9 `yuva420p` `.webm` clips across all seven clip looks, all eight layer blend modes, silhouette masks, and framing modes - letting transparent dancers, musicians, cartoons, and objects float crisply right over any live visualizer scene while opaque `.mp4` clips remain pixel-identical.
- **New Flagship AAA 3D Model Packs:** Added 5 new TRELLIS.2 sculpted and auto-rigged AAA 3D model packs (**74 new models**: Wizards, Orcs, Goblins, Trolls & Fantasy, Sculpted Dancers, Heavy Metal Rockers & Relics, Cyber/Sci-Fi, and Music/Trippy Objects) directly to the `models3d-packs` catalog (now **26 packs** total).

### Issue #10 Fixes: Favorites/Playlist Multi-Select & Local Video Scrubbing
- **Safe Ctrl/Shift multi-select & removal in Favorites and Playlists:** Fixed an issue where Ctrl-highlighting a single track while another was playing left only the playlist-level **Remove** button visible, risking accidental removal of the whole playlist. Both Favorites and Playlists now display the exact count on **Remove selected (N)** (including `(1)`), clearly label the playlist action **Remove playlist** (disabled while tracks are selected), toggle only the clicked row on Ctrl/Meta+Click, require an explicit selection anchor for Shift+Click, and keep each row's remove button scoped to that single row.
- **Press-and-hold keyboard scrubbing on local videos:** Holding `ArrowRight` / `ArrowLeft` now smoothly scrubs forward and backward through local videos on both embedded MPV and built-in HTML5 playback (`5 s` steps, `1 s` fine steps with `Shift`, 80 ms MPV IPC coalescing, stale-poll and premature-EOF guards), while discrete transport keys continue suppressing unintended repeats.
- **Clean single-commit MPV click-seek:** Clicking a new spot on the seek bar now previews during drag and commits **once** on release, fixing the duplicate-seek glitch where MPV played ~0.5 seconds before jumping back and restarting from the clicked position.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.53-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional Visualizer Clip Packs (12 Genre Bundles, 299 Clips including VP9 Alpha Cutouts):** [Download from the `clips-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/clips-packs) (or install directly inside the app via **Visualizer -> Clip Scenes -> Get Clip Packs**).
- **Optional 3D Model Packs (26 Themed Bundles, 2,074 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
