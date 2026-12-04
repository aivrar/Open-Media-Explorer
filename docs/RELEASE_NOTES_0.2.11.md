# Open Media Explorer v0.2.11

Release focused on the **Visualizer Trip Machine** overhaul, plus Media Pack export accuracy and
Audiobook and Equalizer fixes.

## Highlights

### Visualizer Trip Machine
- **Menger Citadel fix:** A lattice-period parameter guard and a safe repetition cap remove the speeding-blur defect.
- **Deeper fractal dives:** `mandelbrot`, `mandelbrot_deep`, `burning_ship`, `multibrot`, `tricorn` and `julia` use curated float32 boundary targets, deeper entry points, golden-angle rotation on every cycle and palette travel.
- **Tempo-locked parameter creep:** `trip-motion.js` drives 40 curated profiles in `creep-profiles.js`, so scene parameters drift in time with the music.
- **Color dance:** `color-dance.js` adds a luminance-neutral, monotone color dance, with a continuous plateau drive for fast music. `view-motion.js` adds a gentle view sway and ratchet.
- **Scene upgrades:** DIFS Tunnel gets beat-colored rings. Buddhabrot Lab gets a GPU swirl and chroma dance. Built-in `own/` fractals are upgraded: Escher Mirrors glides through a hyperbolic Moebius transform, Filigree Cathedral scrolls and winds, Julia Morph follows a beat-driven tour, and shared `fractal-material.js` adds plane creep and an enamel hue dance.

### Media Pack Export (Issue #6)
- **Fewer false withholdings:** Public IPTV, radio and CDN playlist URLs (query parameters, Akamai, Radio France, YouTube, Icecast and Shoutcast patterns) now export. Credentials, JWTs, emails, private and local hosts, and opaque random tokens stay blocked.
- **Local favorites count:** The summary states how many local-file favorites were left out (`N local-file favorites left out`), including local stars stored in `computer-stars.json`.
- **Image compaction:** Compaction of packs over 32 MiB is applied uniformly across large images, and PNG transparency is preserved at every tier.

### Fixes
- **Audiobook Maps & Art (Discussion #8):** Large maps and art fit inside the viewer stage in Fit mode, toggle accurately to 100% zoom, and reset to Fit when you switch items.
- **Audiobook Notes (Discussion #8):** Dragging the notes resize handle past the dialog edge no longer closes the dialog when you release the mouse.
- **Custom EQ presets (Issue #6):** Saving or renaming a preset to an existing built-in or custom name adds a suffix (`(2)`, `(3)`, ...), compared without regard to case, instead of rejecting it or colliding.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.11-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
