# Open Media Explorer v0.2.31

Release focused on a major **Visualizer Show & VJ Stage upgrade**: **Fullscreen & quantized VJ Stage Controls**, **In-Scene Track Toast**, **One-Click Shows, Custom Presets & Share Codes**, **The Conductor & Clip Upgrades**, **3D Overlays Expressive Rigging, Stage Controls & Local 3D Folder**, and **Beat Reactor & Visualizer 3-Way Audit Hardening + Beat & Music Controls**.

## Highlights

### Visualizer TV / Fullscreen & VJ Stage Controls
- **Clean Fullscreen & stage shortcuts:** Toggle borderless Fullscreen with **`F`** or double-clicking the canvas, and drive live shows with beat/downbeat-quantized VJ shortcuts (**`N`** next scene, **`P`** previous scene, **`C`** next clip, **`O`** next overlay, **`X`** next post-effect, **`M`** next 3D model, **`H`** Hold, **`S`** Snapshot, **`?`** Cheat Sheet, plus **`T`** Tap Tempo and **`B`** Beat 1).
- **Hold, Cheat Sheet & high-res PNG Snapshot:** Press **`H`** to freeze automatic scene/layer rotation during a favorite look, **`?`** to toggle the on-screen keyboard cheat sheet, and **`S`** to save a high-resolution PNG snapshot that composites 3D overlay blend modes cleanly.

### In-Scene Track Toast
- **Beat-aware floating track card:** Displays a contrast-verified floating track toast inside the Visualizer whenever tracks, stations, radio ICY titles, or Browser audio sessions change.

### One-Click Shows, Custom Presets & Share Codes
- **Built-in & custom Shows:** Launch 5 built-in Shows (**`Chill Ambient`**, **`Club Wild`**, **`Retro VJ`**, **`3D Showcase`**, **`Pure Psychedelic`**) or save up to 24 custom Shows capturing your favorite scene, clip, overlay, 3D, post-FX, and Conductor setup.
- **Share codes, Show Shuffle & Per-Song Signature Look:** Import and export Shows with compact **`OME-SHOW-1:`** share codes, rotate across a multi-select **Show Shuffle** pool, enable **Source Auto-Pick**, and keep a consistent **Per-Song Signature Look** for returning tracks.

### The Conductor & Clip Upgrades
- **Coordinated musical choreography:** **The Conductor** (`Off` / `Subtle` / `Full`) coordinates build-ups, drops, and breakdowns across scenes, overlays, post-effects, clips, and 3D models while enforcing a combined photosensitivity flash guard.
- **New Clip FX & Bar-Locked Clip Loops:** Added **Frame-Diff Neon**, **Silhouette Mask**, **Channel Surf TV Static**, and downbeat-locked **Bar-Locked Clip Loops** for tight musical clip cuts.

### 3D Overlays -- Expressive Rigging, Stage Controls & Local 3D Folder
- **WebGL1-safe 32-bone GPU skinning & dance routines:** Added 32-bone GPU skinning with multi-move beat-synced dance routines (4 rotating humanoid routines plus build/drop/breakdown choreography, expressive winged-skull sweeps, roaring jaw, and gyroscope rings, with upright stage framing) and bundled rigged **`Built-in`** models (**`Cyber Beat-Bot`** and **`Synth Beat-Skull`** merged cleanly into **`Built-in`**).
- **Non-obtrusive Stage Controls:** Added **Scale** (`35-120%`, default `75%`), **Placement** (`Lower Stage` default, Corners, Perimeter, Center), and **Blend** (`Screen` default, Lighten, Normal) so 3D performers frame the canvas without blocking the main scene.
- **Local `My 3D Folder`:** Browse and load your own `.glb`/`.stl` models from a local folder through the read-only, token-authenticated `/api/v1/models3d/*` API.

### Beat Reactor & Visualizer 3-Way Audit Hardening + Beat & Music Controls
- **Cleaner audio tap & loopback fidelity:** Switched the Visualizer to a **Pre-EQ** default visual tap (with a live **Pre/Post-EQ** toggle), upgraded Browser-tab WASAPI loopback to unsmoothed float FFT with stale-packet recovery, added low-volume byte spectrum compensation for the Spectrum overlay and Cymatics, and fixed GPU/canvas overlay energy drive.
- **Unified musical transport & safety:** Unified musical transport across Overlays, Clips, 3D, FX, VJ controls, Track Toast, and Shows (with 15 FPS crossing latches and credible downbeat lock), enforced single drop ownership and strict combined flash budgets, and cleaned up ICY/Browser/gapless track boundary transitions.
- **Direct Beat & Music Controls:** Added **Tap Tempo** (`T`), **`/2`**, **`x2`**, **Beat 1** (`B`), **Auto**, pre-limiter **Reactivity** (`50%-150%`), **Energy Lock**, **Bluetooth Audio Offset** (paired with `outputLatency`), and live musical telemetry.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.31-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
