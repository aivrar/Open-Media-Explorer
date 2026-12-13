# Open Media Explorer v0.2.58

Feature release adding **simultaneous multi-stream live recording** (up to 4 concurrent recordings at once), a per-item player-bar **Record** button, and a header active-recordings popover with individual Stop and Cancel controls (inspired by **Issue #10** `#7681701624`).

## Highlights

### Simultaneous Multi-Stream Live Recording (Issue #10)
- **Record up to 4 live streams at once:** Raised the backend live recording limit from 1 to 4 concurrent recordings (`JobRegistry(max_recordings=4)`), so you can keep an IPTV channel recording in the background while opening and recording a web radio station or another live stream simultaneously.
- **Per-item player-bar Record button:** Switching from a recording channel to any other recordable live stream immediately restores the **Record** button for the newly opened stream; switching back to a stream already recording restores its **Stop** button so you can stop only that recording while others keep running. Finite downloads also remain available during background recording.
- **Header recording pill & individual Stop/Cancel popover:** A red active-recording counter in the top header opens an accessible popover listing every active recording with live status and individual **Stop** / **Cancel** buttons, cleanly repositioning before MPV overlap checks so native video never covers the popover on narrow or fullscreen layouts.
- **Hardened concurrency, filenames, and shutdown:** Atomic lock-protected duplicate detection (across media ID, item ID, and normalized stream URLs while preserving signed query paths), job-specific FFmpeg working files with collision-safe final names, MP4 fragment-gated video readiness so early Stops preserve playable files, per-recording EQ snapshots, and parallel shutdown signaling so all active recordings finalize cleanly.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.58-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional Visualizer Clip Packs (12 Genre Bundles, 299 Clips including VP9 Alpha Cutouts):** [Download from the `clips-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/clips-packs) (or install directly inside the app via **Visualizer -> Clip Scenes -> Get Clip Packs**).
- **Optional 3D Model Packs (27 Themed Bundles, 2,105 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
