# Open Media Explorer v0.2.12

Release focused on the **Visualizer Overlays and Effects overhaul**, the **Computer tab docked right rail**, smooth **IPTV channel transitions** with dock fullscreen and a **Commercial** button, and a round of Issue #6 fixes.

## Highlights

### Visualizer Overlays and Effects
- **8 new GPU shader overlays:** Rose Window, Guilloche, Neon Wire, Phyllotaxis, Poincare Lace, Prism Veil, Liquid Ribbons and Moire Lens.
- **Overlay shuffle:** Normal / Wild modes, downbeat and syncopation sync, a continuous kick and thrash-plateau drive, and safe parameter creep.
- **Overlay favorites:** Standalone favorites (up to 64 saved sets) with chips and `Shuffle from: All / Favorites`.
- **2 new flash-safe GPU post-FX:** Chroma Ghost (luminance-pinned spectral trails) and Tempo Ripple (continuous BPM-coupled prism rings).
- **Effect shuffle:** Normal / Wild modes (Wild aims for 3 role-composed effects every 8 bars) and `warp -> optic -> echo -> finish` chain ordering.
- **Effect favorites:** Standalone FX favorites that follow the current Strength, plus a **New settings** button.
- **Effects engine:** Tempo-coupled FX clock, zero-crossing speed fix, a shared flash trigger arbiter, and safe parameter creep across 27 effects.
- **Styling:** Cohesive star, chip and action-row styling across the Overlays and Effects panels.

### Computer Tab: Stride-Snapped Docked Right Rail
- **Stride-snapped grid:** The tile grid snaps to an exact whole number of columns, with no dead strip and no tile reflow on clicks, closes or video playback.
- **Permanent right rail:** Shows the pinned selection, follows the album or folder that is playing, or shows **Your music** / **Your movies** overviews with Recently added cards and an audiobook-safe Shuffle all.
- **Anchored bottom video:** Docked video sits at the bottom of the right rail, pixel-aligned from 1080p to 4K and never covering tiles. Below 720 px it falls back to a full-area sheet, with `:not(:fullscreen)` protection.

### IPTV Transitions, Dock Fullscreen and Commercial Button
- **Dock fullscreen:** Fullscreen applies to the video dock (`#video-dock`) with a dedicated toggle, double-click and the `F` shortcut, so overlays and controls stay available.
- **Smooth channel switches:** Fade to black with a subtle delayed logo and a first-frame reveal (`requestVideoFrameCallback`), with failover continuity and reduced-motion support.
- **Commercial button:** On Live TV, a translucent click-to-restore dimming veil and a smooth transient -60% volume duck that never overwrites your saved volume.

### Fixes (Issue #6)
- **Rotary knobs:** Every rotary knob now turns the same way with the mousewheel as the main Tuner dial (wheel down turns clockwise, wheel up counter-clockwise): the Bass, Treble and Loudness tone knobs and the Equalizer Preamp, band Gain and band Q knobs.
- **Picture popover:** The Tuner no longer jumps from center to left (it positions before paint), and outside-click close is instant (`#picture-scope` autofocus removed, capture `pointerdown` dismiss).
- **Equalizer Bypass:** Disabled when the curve is flat, and shows `Flat` instead of `Bypassed`.
- **Audiobook Shuffle:** Closed every leak across Computer folders, Favorites shuffle, toolbar Shuffle all, playback guards and the Tuner Audiobooks-only band.
- **Now Playing:** The Wikipedia card fades with `.is-leaving` and keeps a steady height across track changes.
- **Library Favorites:** Clarified the `Show what's playing` tooltip.
- **Tuner:** Switching bands while a local Computer song plays no longer auto-plays TV.
- **Media Pack export:** The URL filter now handles 9 public IPTV and radio URL shapes while private credentials, tokens, Xtream credentials, emails and local hosts stay blocked. `omitted_logos` is counted separately and the export summary shows a `withheld_reasons` breakdown.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.12-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
