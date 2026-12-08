# Open Media Explorer v0.2.37

Release focused on **Visualizer 3D Overlays graceful rig choreography, duo/trio prefixes, morph damping, and clearer labels** and **Now Playing custom Wikipedia article overrides (Discussion #8)**.

## Highlights

### Visualizer 3D Overlays -- Graceful Rig Choreography, Duo/Trio Prefixes & Morph Damping
- **Duo/trio performer prefixes (`src/visualizer/model3d-rig.js`):** Added `g1:`/`g2:`/`g3:` (up to 2-digit) colon and underscore performer prefix support so multi-person custom `.glb` models dance distinct routines simultaneously.
- **Skinned morph damping (`src/visualizer/model3d-renderer.js`):** Damped vertex morph distortion (`u_morph_scale = 0.15`) on actively dancing skinned models so limbs stay crisp and anatomical instead of warping like rubber, while static rig mode and unskinned forms continue to morph at full strength.
- **Upgraded 16 humanoid dance routines (`src/visualizer/model3d-rig.js`):** Refined all 16 humanoid dances with deliberate beat-synced groove holds, grounded weight shift, full shoulder/neck/hand/foot articulation, gaze stabilization, anatomical per-joint limits, 35ms/140ms audio impulse smoothing, and choreography-preserving drop/build accents (0 bytes per-frame heap allocation).
- **Clearer source & saved labels (`src/visualizer/model3d-panel.js`):** Renamed the starred/favorites pool button from `My 3D Models (0)` to `Saved (0)` and displayed the live folder model count directly on the `My 3D Folder (N)` source pill.

### Now Playing -- Custom Wikipedia Article Override (Discussion #8)
- **Pin or reset Wikipedia articles (`src/lib/wikipedia.js`, `src/lib/wikipedia-overrides.js`, `src/lib/profile-storage.js`, `src/lib/state.js`, `worldmedia_runtime.py`, `src/modes/now-playing.js`, `src/modes/now-playing-options.js`, `src/styles/now-playing.css`):** Added a subtle 3-dot menu (`...`) on the Now Playing Wikipedia card plus a `Change Wikipedia article...` option in Now Playing Options (when Wikipedia summary is enabled and media is playing) so users can paste an English Wikipedia URL (e.g. `https://en.wikipedia.org/wiki/Crumb_(band)`) or exact page title to pin the right article for that artist/media topic, or reset back to automatic. Stored persistently in profile settings and included in backups.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.37-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
