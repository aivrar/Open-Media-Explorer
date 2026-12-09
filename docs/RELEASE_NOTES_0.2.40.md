# Open Media Explorer v0.2.40

Release focused on **Visualizer 3D Overlays Downloadable 3D Model Packs**, **Recursive `My 3D Folder` Subfolders & In-App Folders Filter Bar**, and **Universal 3D Rig Expansion (35 live bone families)** with the new **[3D_RIG_BONE_NAMES.md](3D_RIG_BONE_NAMES.md)** authoring guide.

## Highlights

### Visualizer 3D Overlays -- Downloadable 3D Model Packs (Built-in Expansion via GitHub Releases)
- **On-demand Get 3D Packs drawer:** Added a **Get 3D Packs** drawer inside the Visualizer's 3D Overlays section that connects on demand to the dedicated `models3d-packs` GitHub release, offering **8 themed bundles totaling 233 animated models** (AAA Sculpted Showcase & Talking Heads, Anime & Club Dancers, Classic Heroes/Glam/Stage, Fantasy & Dragons, Aliens/Robots/Elementals, Dancing Animals, Monsters/Cryptids/Skeletons, and Face-to-Face Duos & Trios).
- **Verified persistent installs:** Streams pack downloads with a live progress bar, cancel, SHA-256 verification, strict zip/GLB validation, and one-click update or remove into persistent `WorldMediaWindows-data/models3d-packs/` so packs survive EXE updates and never touch your own `My 3D Folder`.
- **Live Built-in count & pack filter pills:** Shows the live **`Built-in (N)`** model count directly on the Built-in source pill and adds clickable **Folders** filter pills for downloaded Built-in packs alongside `Starter Built-ins`.
- **Reusable pack builder:** Includes `scripts/build_model3d_packs.py` for generating and publishing future 3D model packs.

### Visualizer 3D Overlays -- Recursive `My 3D Folder` Subfolders & In-App Folders Filter Bar
- **Recursive scanning up to 2,000 models:** Scans `WorldMediaWindows-data/models3d/` recursively up to 4 levels deep and up to 2,000 `.glb` models, supporting per-subfolder `manifest.json` files, space-friendly folder names, and strict symlink/junction/path-traversal protection.
- **In-app Folders filter bar:** Automatically displays a **Folders** filter pill bar (`All (N)`, per-folder pills with counts, and `Top folder (K)`) that filters both the scrollable model list and Free-Flow shuffle immediately, complete with folder badges on rows and Saved/Hidden persistence up to 240-character paths.

### Visualizer 3D Overlays -- Universal 3D Rig Expansion (35 Live Bone Families) + Authoring Guide
- **Facial & skull bones:** Added live audio-reactive choreography for `eye`/`eyeball`/`pupil`/`iris`, `eyelid`/`lid` (including upper/lower `_top`/`_bot`/`lower_`), `brow`/`eyebrow`, `ear`/`horn`, and `tongue` chains alongside existing `head` and `jaw`.
- **Mechanical & prop bones:** Added continuous face-on Z-spinners (`gear`, `cog`, `disc`, `vinyl`, `turntable`, `propeller`, `blade`, `spinner`), rolling `wheel` (X), flat-spinning `rotor` (Y), bass-pumping `speaker`/`woofer`/`cone`/`sub`/`subwoofer` (+Z excursion), and levitating `orb`/`crystal`/`gem`/`rune`/`shard`/`floater`/`hover` alongside existing `ring` and `piston`.
- **Organic & creature bones:** Added flowing multi-strand waves (`hair`, `cape`, `ribbon`, `flame`, `fire`, `cloth`, `strand`, `chain`, `banner`), snapping `claw`/`pincer`/`mandible`, and multi-legged tripod gaits (`spider_leg`, `bug_leg`, `insect_leg`, `mech_leg`, `crawler`, `leg_1_l`...) without colliding with humanoid `upper_leg`/`lower_leg`.
- **Clean matching, smooth motion & authoring guide:** Added `left_`/`right_` prefix side support (`left_eye`, `right_wing`, `left_upper_arm`), strict word-boundary matching so unrelated bones (`earring`, `submesh`, `orbit`, `firearm`, Mixamo `LeftArm`) stay untouched, smooth continuous spinner transitions across builds/drops/breakdowns/wraps, full compatibility when mixed onto humanoid dancers (keeping floor grounding intact), zero per-frame allocations, and the new [3D_RIG_BONE_NAMES.md](3D_RIG_BONE_NAMES.md) authoring guide.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.40-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
