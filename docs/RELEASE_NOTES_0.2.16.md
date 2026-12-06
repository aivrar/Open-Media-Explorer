# Open Media Explorer v0.2.16

Release focused on **Visualizer Clip Scenes (VJ mode)**, native **3D overlays**, cinematic regular-overlay motion, a local video loading veil, and a full stability audit.

## Highlights

### Visualizer - Clip Scenes (VJ Mode)
- **Clips alongside scenes:** Mix or blend real video clips from Internet Archive, NASA, Wikimedia Commons, PeerTube, and optionally your Computer library alongside Visualizer scenes using the `Scenes`, `Clips`, `Mix`, and `Blend` modes. Multi-select `Search in` sources choose where clips come from.
- **Layer blend modes:** 8 modes (`Screen`, `Add`, `Overlay`, `Multiply`, `Difference`, `Lighten`, `Darken`, `Normal`) plus `Shuffle`, with a `Clip strength` control.
- **Looks and framings:** 6 stylized looks plus `Shuffle`, and 3 framings (`Fill window`, `Mirror fill`, `Fit whole clip`) plus `Shuffle`.
- **My Clips and timing:** A `My Clips` saved list and independent bar timing for clips.

### Visualizer - 3D Overlays
- **Native WebGL, no dependencies:** 3D overlays render natively in WebGL with zero external runtime dependencies.
- **Models:** 6 built-in procedural 3D forms (including `Live Album Art 3D`), multi-source search across Built-in, Internet Archive (`.glb`), Wikimedia Commons (`.stl`), and Poly Haven (`.glb`/`.gltf`), local `.glb`/`.stl` file loading, and a `My 3D Models` list.
- **11 GPU shader looks:** `Iridescent Chrome`, `Neon Wireframe`, `Hologram`, `Thermal`, `Liquid Glass`, `Synthwave Sunset`, `Molten Gold`, `Neon X-Ray`, `Comic Ink`, `Cosmic Plasma`, and `Original Color`, plus `Shuffle`.
- **17 tempo-driven 3D motions** (plus `Shuffle`, the default): 7 centered dances, full-screen sweeps and bounces, deep-space zooms and fly-bys, and multi-dancer formations (2 to 5 synchronized copies in one WebGL pass).
- **Audio-reactive morphs:** 6 GPU vertex morphs plus `Shuffle`.

### Visualizer - Regular Overlays Cinematic Motion and Sub-Bass Thump
- **Cinematic Motion:** Regular overlays gain `Motion` modes: `Shuffle`, `Cinematic Zoom`, `Orbit Drift`, `Dutch Roll`, `Bass Push`, and `Gentle`.
- **Sub-bass thump:** A dedicated sub-bass `thump` detector drives beat impact.

### Local Video Loading Veil and Crisp 16:9 Opening (Discussion #8)
- **Loading veil:** Local Computer videos now open with the same dark breathing-globe loading veil as live TV.
- **Immediate 16:9:** First-time TV and local video starts open immediately at 16:9 instead of a short loading box.

### Now Playing Layout Polish
- **Centered info panel:** The right-hand Now Playing info panel is vertically centered alongside the album cover whether 1, 2, or all 3 sections are visible, while the Wikipedia box still shrinks first in shorter windows.

### Stability and Audit Hardening
- **Fixes from a full multi-model audit:** Clip Scenes deck recovery, Live Album Art 3D texture loading, cancelled-startup relay cleanup, Browser EQ curve ordering, Windows loopback buffer release safety, and portable rebuild data preservation, plus dead-code cleanups.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.16-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
