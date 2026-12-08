# Open Media Explorer v0.2.33

Release fixing the **Computer -> Videos split-folder single-files panel height** when resizing the floating video dock (Issue #6) and upgrading **Visualizer 3D Overlays** with **16 selectable rig dances**, **Hardstyle Mix (8)**, and **independent multi-dancer choreography**.

## Highlights

### Computer -> Videos Split-Folder Single-Files Panel Height Fix (Issue #6)
- **Steady split heights across Off / Small / Large video sizes:** Fixed enlarging the floating video dock inflating the top subfolder grid's `padding-bottom` and pushing or shrinking the single-files panel below it (`src/styles/computer.css`). Both panes now keep a steady split height regardless of video size while preserving bottom scroll clearance (`scroll-padding-bottom` and inner scroll room) inside the files table and Artist songs table.

### Visualizer 3D Overlays -- 16 Selectable Rig Dances, Hardstyle Mix & Independent Multi-Dancer Support
- **16 directly selectable rig dances + Live Mix & Hardstyle Mix:** Expanded **Rig motion** with **16 selectable dances** (`Club Fist-Pump`, `Robot Pop & Lock`, `Side-to-Side Groove`, `Hands-Up Party`, `Melbourne Shuffle`, `Jumpstyle`, `Hakken`, `Muzz / Rave`, `Disco Point`, `The Floss`, `Running Man`, `Headbang Thrash`, `Can-Can High-Kick`, `Side-Kick Flare`, `Charleston Swivel-Kick`, and `Low Squat Kick`), plus **Live Mix (all 16)** and **Hardstyle Mix (8)**; **Shuffle** picks active dance modes without freezing into `Static`.
- **Independent multi-dancer choreography:** Multi-copy formations (`Twin Orbit`, `Dancing Trio`, `Squadron Fly-By`, `Kaleido Ring`, `Meteor Rain`) and 2-person custom `.glb` models using performer bone prefixes (`p1_*` / `p2_*`, `dancer1_*` / `dancer2_*`, `char1_*` / `char2_*` within a single `<= 32`-bone skin) automatically perform distinct simultaneous dances on the beat, with anatomical knee caps and verified zero-GC per-frame rig evaluation.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.33-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
