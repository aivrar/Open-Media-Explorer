# Open Media Explorer v0.2.59

Major Visualizer expansion adding **downloadable Visualizer Shader Packs** (**14 themed packs, 992 WebGL2 `#version 300 es` shaders**, only **6.12 MB** total zipped) with full **Beat Reactor** manipulation, a personal `shaders/` folder, and management from both **Visualizer -> Scenes** and **Settings**.

## Highlights

### Visualizer Shader Packs & Full Beat Reactor Integration
- **14 themed SHA-256-verified Shader Packs (992 WebGL2 shaders):** Packaged from our MIT-licensed fork [`aivrar/glsl-studies`](https://github.com/aivrar/glsl-studies) (upstream [`gokayfem/glsl-studies`](https://github.com/gokayfem/glsl-studies)) and hosted on the [`shader-packs`](https://github.com/aivrar/Open-Media-Explorer/releases/tag/shader-packs) release — covering *Space & Cosmos*, *VFX, Energy & Resonance*, *Volumetrics & Clouds*, *Optics, Fluids & Water*, *Crystals, Ice & Metals*, *Swarms, Growth & Motion*, *Procedural Terrains*, *Featured Showcases*, *Patterns, Noise & Domains*, *SDF Geometry & Raymarching*, *Camera, Temporal & Post Lab*, *Nature & Organic Forms*, *Sculpted Forms & Materials*, and *Craft, Ceramics & Urban*.
- **Full Beat Reactor manipulation:** Every installed Shader Pack scene (both study-style and Shadertoy-style shaders) runs through Open Media Explorer's WebGL2 scene pipeline and is driven live by **Beat Reactor** — monotonic integrated beat-clock timing with time surge and stillness hold, smoothed flash-limited audio aperture (`uOpen`) pulses, phrase-driven camera and lighting variations, mouse/view drift, zoom punch, plus full compatibility with **Beat Reactor Post-FX & Reactions**, **Shader Overlays**, **3D Model Overlays**, **Transparent Clip Cutouts**, **Flash Limiter**, and **Processor Quality** scaling.
- **Visualizer Scenes + App Settings management:** Install, update, cancel, or remove Shader Packs directly from **Visualizer -> Scenes -> Get Shader Packs** OR **Settings -> Storage -> Manage Shader Packs** (kept live-synchronized across both surfaces). Installed shaders appear right inside the Visualizer Scenes browser with pack groups, search, Favorites, Shuffle, custom Shows, restart restoration, and clean fallback if the active pack is removed.
- **Personal Shaders Folder (`WorldMediaWindows-data/shaders/`):** Drop your own standalone WebGL2 `#version 300 es` `.glsl` shaders into `WorldMediaWindows-data/shaders/` and click **Rescan** to use them alongside Built-in Shader Packs and built-in scenes.
- **Strict security & attribution:** Every pack zip is SHA-256 verified before extraction, restricted to flat validated `.glsl` files plus `manifest.json`, `LICENSE` (MIT), and `THIRD_PARTY_NOTICES.md`, with atomic swaps, rollback on error, and MIT attribution added to `THIRD_PARTY_NOTICES.txt`.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.59-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional Visualizer Shader Packs (14 Themed Bundles, 992 WebGL2 Shaders, 6.12 MB total):** [Download from the `shader-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/shader-packs) (or install directly inside the app via **Visualizer -> Scenes -> Get Shader Packs** or **Settings -> Storage -> Manage Shader Packs**).
- **Optional Visualizer Clip Packs (12 Genre Bundles, 299 Clips including VP9 Alpha Cutouts):** [Download from the `clips-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/clips-packs) (or install directly inside the app via **Visualizer -> Clip Scenes -> Get Clip Packs**).
- **Optional 3D Model Packs (27 Themed Bundles, 2,105 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
