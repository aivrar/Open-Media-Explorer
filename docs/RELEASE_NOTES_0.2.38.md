# Open Media Explorer v0.2.38

Release focused on **Visualizer 3D Overlays grounded foot physics, calibrated dance tempo, clean silhouettes, and solid skinned limbs**.

## Highlights

### Visualizer 3D Overlays -- Grounded Foot Physics, Calibrated Tempo, Clean Silhouettes & Solid Skinned Limbs
- **Per-performer floor grounding (`src/visualizer/model3d-rig.js`):** Added post-FK floor grounding (`groundRig`) across single and multi-performer (`g1:`/`g2:`/`g3:`) rigs with unprefixed child-bone inheritance and zero per-frame allocations (`0` bytes over 400,000 poses), keeping every dancer's standing foot locked to the floor plane (0 sinking, 0 hovering -- with controlled hops only during Jumpstyle/drop jumps).
- **Calibrated natural human tempo (`src/visualizer/model3d-rig.js`):** Recalibrated dance phrasing across all 16 routines with 4-beat kick cycles, 2-beat rhythmic steps, and silky ease-in-out kick/snap curves, bringing peak limb velocity from `5.68` down to `<= 2.21` radii/beat.
- **Clean silhouettes (`src/visualizer/model3d-rig.js`):** Eliminated torso clipping in Floss, leg crossing in Charleston, behind-the-back arms in Can-Can / Robot / Disco Point, and excessive lateral lean in Side-Kick Flare.
- **Solid skinned limbs (`src/visualizer/model3d-renderer.js`):** Set `MODEL3D_SKIN_MORPH_SCALE = 0` and uniform scale on actively dancing skinned dancers so limbs stay 100% crisp and anatomical, while static rig mode and unskinned forms still morph and squash at full strength.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.38-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
