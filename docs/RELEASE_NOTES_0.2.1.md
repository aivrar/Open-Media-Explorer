# Open Media Explorer v0.2.1

A musicality, visual customization, and audio-control polish release: makes the
**Visualizer** respond much more naturally to tempo, tone, and genre feel (while
preserving every photosensitivity and flash-budget guarantee), overhauls the
**10-Band Equalizer** with smooth dual-axis rotary knobs, introduces **16
distinct LED sound meter styles** with one-click cycling and a collapsible **Now
Playing** stylizer, adds **four multi-tone dark themes**, and ships community UI
fixes.

### Visualizer Musical Responsiveness

- **Tone tracking enabled:** Warm, bright, and dark tonal character now actively
  steers scene looks and palette feel instead of sitting behind a feature flag.
- **Tempo-scaled motion & wider mood contrast:** Base animation pace smoothly
  tracks song tempo (`0.78×` slow → `1.0×` mid → `1.25×` fast, eased over ~2 s)
  with slightly wider calm/steady/energetic contrast — all strictly bounded
  downstream by per-scene `maxSpeed` caps, active-frame slew limits, and the
  rolling 1-second flash ledger.
- **No more half-speed drift above 150 BPM:** High-tempo tracks (151–200 BPM)
  now stay at the flash-verified `150 BPM` drift ceiling instead of halving down
  to ~80 BPM.
- **Fast rock vs. fast techno feel:** Distinguishes machine-tight electronic
  grooves (`locked`) from live organic drumming (`organic`) with 3-evaluation
  hysteresis, gently weighting matching scenes, post-FX, and overlays.
- **Mood-weighted overlays & dynamic FX within your budget:** Overlays now align
  gently with track mood (while keeping `color_strobe` gated and `Lightning`
  manual-only), and post-FX scale with song excitement strictly inside your
  chosen FX intensity and cost caps.
- **Snappier transitions & live-rock steadiness:** Faster direct
  `calm ↔ energetic` transitions with hysteresis, ±6% live-rock tempo tolerance
  with bounded harmonic lock (`60–200 BPM`), sustained-energy drop detection
  through drum fills, and hardened reduced-motion (`still`) cap and flash-ledger
  safety.

### Studio Equalizer, 16-Style LED Meter & New Themes

- **Redesigned Studio Equalizer:** Cleaner console styling, clearer frequency
  and gain visibility, automatic scroll-into-view when opening **Advanced**, and
  responsive **dual-axis rotary knobs** (drag vertically or horizontally for
  smooth fine adjustments).
- **16 distinct LED sound meter styles:** Click directly on the bottom player
  bar's LED visualizer to cycle through 16 distinct meters — including Classic
  LED, swinging **Analog VU** needle, horizontal **Stereo Rails**, **Arc
  Gauge**, **Dot Matrix**, **Harmonic Ribbons**, **Pulse Rings**, **Waterfall**,
  **Starburst**, and more — or use the toggleable (**Show / Hide**) meter
  stylizer panel in **Now Playing**.
- **Four new multi-tone dark themes:** Added **Synthwave**, **Sunset**,
  **Nordic**, and **Studio** in **Settings → Appearance**.

### Community & UI Polish

- **Tuner individual dial glow:** Hovering a dial now lights up only that
  specific knob rather than all dials at once.
- **Library / Favorites `Lists` toggle:** Clicking `Lists` toggles the drawer
  open and closed cleanly.
- **Zero-shift `MUTED` badge:** Now Playing shows a clean `MUTED` indicator
  without shifting neighboring controls.
- **Icon-only Shutdown button & About update reminder:** Removed redundant text
  from the header Shutdown icon button and added a note on **About** to check
  for updates often.

### Downloads

- **Portable ZIP (Fastest Launch — signed Python launcher, no `%TEMP%` unpack):** `WorldMediaWindows-0.2.1-portable.zip`
- **Single EXE:** `WorldMediaWindows.exe`
- **Checksums:** `SHA256SUMS.txt` · [Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.2.1.md) · [Previous release (v0.2.0)](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.2.0)
