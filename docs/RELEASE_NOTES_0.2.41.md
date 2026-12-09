# Open Media Explorer v0.2.41

Release focused on **Consistent First Embedded Cover Art Across All Views (Audiobooks & Local Audio)** and **Now Playing Hover-Cycle Arrows for Multi-Image Embedded Artwork** (Issue #6).

## Highlights

### Computer Tab -- Consistent First Embedded Cover Art Across All Views (Audiobooks & Local Audio)
- **Same cover everywhere:** Fixed an Issue #6 bug where audiobooks and local audio files with multiple embedded images showed picture 2 on grid cards and the player bar while Now Playing showed picture 1 (caused by the small-tile 1 MB fast path skipping oversized covers and MP3/FLAC/Ogg preferring picture-type 3 over file order).
- **Strict file order for every format:** Unified MP3 (ID3 APIC), M4A/M4B (MP4 covr), FLAC, and Ogg/Opus extraction to return deduplicated embedded images strictly in file order (`index 0` always first), shrinking an oversized picture 0 via FFmpeg instead of falling through to picture 2, with full image/pixel/symlink validation and offline count caching.

### Now Playing -- Hover-Cycle Arrows for Multi-Image Embedded Artwork
- **Index and count on the picture route:** Added `?index=0..31` support and the `X-WorldMedia-Art-Count` response header on `/api/v1/computer/art/<id>`.
- **Hover/focus arrows and `1 / N` counter:** When a playing audiobook or audio track has more than one embedded image, subtle `<` / `>` arrow buttons and a `1 / N` counter appear on Now Playing cover hover or keyboard focus, cycling cleanly with wrap-around, request cancellation, synced ambient background, in-memory cache reuse, and automatic reset to image 1 on track change.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.41-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (8 Themed Bundles, 233 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
