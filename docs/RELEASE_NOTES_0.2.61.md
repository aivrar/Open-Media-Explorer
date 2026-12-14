# Open Media Explorer v0.2.61

Release date: 2026-12-14

## Highlights

### Now Playing Artwork FX v2 - Extreme UI Bleed, One-Touch Cycler, Motion Badges & Glitch Fix (Discussion #9)
- **Extreme distortion presets + Spill onto UI (`UI bleed`):** Added three new Extreme animated WebGL shaders (**Cyberpunk Glitch**, **Signal Tear**, and **CRT Overdrive**) plus a persistent **Spill onto UI** toggle in **Now Playing options**. When enabled, an oversized transparent WebGL bleed canvas lets RGB-split glitch streaks, phosphor scanlines, and horizontal tear bands physically break out past the artwork box across the Now Playing title, LED sound meter, and File Details while keeping every control clickable and text readable.
- **One-touch `<` `>` effect cycler:** Replaced the preset chip strip in **Now Playing options** with compact **Previous (`<`)** and **Next (`>`)** buttons flanking the full effect dropdown so you can rapidly cycle through `Off` and all **22** effects with one click (wrapping cleanly at both ends).
- **Animated vs. Static motion indicator:** Added a live motion badge right beside the effect picker - a bouncing-ball icon for continuously animated effects (`Animated`) vs. a crisp still icon for static stylizers (`Static`), matched 1-to-1 with each shader's real animation behavior and grouped clearly in the dropdown.
- **Glitch, CRT & VHS tuning:** Added `Glitch` to the continuous animation loop and tuned `Glitch`, `CRT Scanlines`, and `VHS Tape` so they look crisp and unmistakable at the default 60% strength while keeping strict flash-safety (`colorSwap = 0`, `flicker = 0`). Zero GPU/canvas overhead when `Off`, static still-frame rendering (including static bleed) under `prefers-reduced-motion`, and clean alignment across wide/stacked layouts, scrolling, and HiDPI displays.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.61-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
