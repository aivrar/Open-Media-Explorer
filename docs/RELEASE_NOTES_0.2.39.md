# Open Media Explorer v0.2.39

Release focused on **Visualizer 3D Overlays occasional foreground close-up passes (Scale > 100%)** and **livelier leg and hip choreography across all 16 dances**.

## Highlights

### Visualizer 3D Overlays -- Occasional Foreground Close-Up Passes (Scale > 100%)
- **Expanded Scale range (`35%-150%`):** Expanded the 3D Overlay Scale slider from `35%-120%` to `35%-150%` (step `5%`) with clean share-code round-tripping. `35%-100%` stays unchanged for a clear, polite background show.
- **Occasional foreground close-up passes:** Above `100%`, resting size grows gently (`1 + 0.18 * closeup`) while the lead copy stays at normal depth ~80% of the time and glides in for an occasional brief (~4.6s every ~23s) foreground close-up pass -- rotating framing across **face/upper body**, **mid-section**, and **kicking feet** -- before sweeping cleanly off-screen with smooth alpha fade and returning at normal depth.
- **Near-plane & portrait/high-FOV safety:** Near-plane safe depth bounds (`closeupNearestTz`) prevent polygon slicing on both solid geometric models and forward-kicking skinned dancers, and portrait/high-FOV sweep exits clear the screen cleanly.

### Visualizer 3D Rig Choreography -- Livelier Legs & Hip Movement Across All 16 Dances
- **Full lower-body energy:** Upgraded lower-body weight shifts, hip sway/tilt/twist, and alternating knee/ankle articulation across Robot Pop & Lock, Hands-Up Party, Disco Point, Muzz / Rave, The Floss, Headbang Thrash, Hakken, Club Fist-Pump, Side-to-Side Groove, and subtle hip flow on Melbourne Shuffle, Jumpstyle, Running Man, and Low Squat Kick so no routine looks glued to the floor.
- **Clean & floor-grounded:** All 16 dances remain cleanly floor-grounded with zero leg crossing at Wild energy and zero per-frame allocations.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.39-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
