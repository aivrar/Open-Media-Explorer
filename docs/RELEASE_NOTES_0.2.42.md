# Open Media Explorer v0.2.42

Release focused on **Higher 3D Model Collection Limits (5,000 Models & 5 MB Manifest)** and an **Expanded 21-Pack 3D Model Catalog (2,000 Animated Models on GitHub Releases)**.

## Highlights

### Visualizer 3D Overlays -- Higher 3D Model Collection Limits
- **5,000 models and 5 MB manifests:** Raised `MAX_MODELS` and `MODEL3D_PACK_MAX_MODELS` from 2,000 to 5,000 and `MAX_MANIFEST_BYTES` from 2 MB to 5 MB, so you can install all downloadable Built-in 3D Model Packs alongside the starter models and a large personal `My 3D Folder` collection without running into the old cap.
- **Network sources unchanged:** External network sources remain capped at 24 per site.

### Visualizer 3D Overlays -- Expanded 21-Pack 3D Model Catalog
- **21 themed bundles, 2,000 animated models:** The [`models3d-packs`](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) release grew from 8 packs (233 models) to 21 balanced themed bundles (2,000 verified animated models, ~3.6 GB total, 63-289 MB per pack).
- **What is inside:** AAA Sculpted Showcase (Talking Heads, Heroes, Wildlife/Sea Life, Aircraft), Sculta Classics & Duos/Trios, Toon Kit Characters, and Creature Kit Animals & Dragons, all installable on demand inside **Visualizer -> 3D Overlays -> Get 3D Packs**.
- **Pack builder:** `scripts/build_model3d_packs.py` now parses `###` subcategories and splits large categories into balanced volumes.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.42-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (21 Themed Bundles, 2,000 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
