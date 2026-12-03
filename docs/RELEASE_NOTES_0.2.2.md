# Open Media Explorer v0.2.2

A huge **Visualizer Expansion Pack (+48 new visuals)** paired with **6
community-requested UX upgrades** — bringing the Visualizer to **127 scenes, 51
Post-FX, and 41 overlays** while adding late-night **Loudness leveling** with
an automatic evening schedule, custom short display names & card badges for
imported playlists, smarter **Equalizer** filtering and tactile center-detent
knobs, a cleaner **Now Playing** visualizer menu, and smoother recording polish.

### Visualizer Expansion Pack (+48 New Visuals)

All 24 new scenes are original lazy-loaded chunks (1.2–2.7 KB each, zero
startup penalty), built with **linear-light beat-dancing chroma** so colors
dance vividly to bass, mids, and highs while staying 100% inside flash-safety
bounds (GPU-verified on WebGL1 & WebGL2, including ultrawide viewports):

- **+8 Deep & Intricate Fractals (32 palettes):** *Nebula Orbit*, *Apollonian
  Glass*, *Escher Mirrors*, *Magnetic Basins*, *Biomorph Reef*, *Hyper Carpet*,
  *Julia Morph*, and *Prism Temple*.
- **+8 Hypnotic Optical Voyages (32 palettes):** *Chromatic Wormhole*, *Sacred
  Lotus Portal*, *Mobius Infinity*, *Opalescent Ferrofluid*, *Psychedelic
  Batik*, *Kaleidosphere*, *Mirror Corridor*, and *Moire Mandala*.
- **+8 Cosmic Flow & Bioluminescence (32 palettes):** *Aurora Vortex*, *Sound
  Caustics*, *Constellation Loom*, *Chromatic Lava*, *Cosmic Jellyfish*, *Coral
  Waves*, *Quantum Orbitals*, and *Stained Vortex*.
- **+12 Native Post-FX (`39 → 51`):** *Beat Hue Wave*, *Prism Split*, *Kaleido
  Spin*, *Hyperbolic Warp*, *Oil Slick*, *Spiral Echo* (frame-rate-independent
  decay across 15/30/60 fps), *Crystal Facets*, *Liquid Glass*, *Neon Contour*,
  *Fractal Mirror*, *Starburst Glint*, and *Velvet Duotone*.
- **+12 Native Overlays (`29 → 41`):** *Chromatic Mandala*, *Flower of Life*,
  *Hypno Spirals*, *Beat Halos* (flash-gated), *Dreamcatcher*, *Floating
  Prisms*, *Spirograph Lace*, *Aurora Curtains*, *Fractal Ferns*, *Lissajous
  Rings*, *Stardust Trails*, and *Sonic Frame*.

### Community UX Upgrades

- **Loudness / Night Mode quick-toggle + evening schedule:** Added a permanent
  quick-toggle button right beside **Mute** on the bottom player bar powering a
  delay-matched Web Audio dynamic-range leveler across **IPTV, Radio, and
  Computer** playback (zero comb filtering on toggle, with clear status when a
  direct-fallback stream bypasses Web Audio). Configure an optional **Automatic
  night schedule** (default `22:00–07:00`) in **Settings**, with manual
  overrides that survive restarts and reset at the next schedule boundary.
- **Custom short playlist names & card badges:** Importing a playlist file or
  link now opens a clean naming dialog (rejecting duplicate or reserved-source
  names with live inline feedback), and you can **Rename** any playlist anytime
  without losing favorites or custom EQ curves. Library, Favorites, and My
  Playlists cards now display your short playlist name (e.g., `PLEX`) right in
  the source badge slot instead of generic `My Playlists`.
- **Equalizer station picker filters & snap-to-center knobs:** Added quick
  **All / Favorites / TV / Radio** pills plus a **Playlist** dropdown alongside
  the EQ text search (with live match count and one-click reset), and added a
  smooth continuous ±7° center detent to every **Q** and **Preamp** knob (hold
  `Shift` to bypass for micro-adjustments; double-click still resets).
- **Cleaner Now Playing `•••` visualizer menu:** Replaced the Show/Hide toggle
  with a subtle centered horizontal three-dot (`•••`) button tucked underneath
  the Now Playing LED visualizer.
- **Cleaner recording save cursor:** Removed the `⊘` (`not-allowed`) cursor
  while a recorded video is finalizing/saving — buttons remain non-clickable
  with a calm default cursor.

### Downloads

- **Portable ZIP (Fastest Launch — signed Python launcher, no `%TEMP%` unpack):** `WorldMediaWindows-0.2.2-portable.zip`
- **Single EXE:** `WorldMediaWindows.exe`
- **Checksums:** `SHA256SUMS.txt` · [Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.2.2.md) · [Previous release (v0.2.1)](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.2.1)
