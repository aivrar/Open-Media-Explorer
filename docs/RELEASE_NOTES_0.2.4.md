# Open Media Explorer v0.2.4

**Infinite Flow & Sacred Filigree Visualizer Expansion Pack (+24 new visuals)**
paired with **2 community playlist fixes** (Issue #6) and the new `packs/`
contributor guide for sharing Media Packs via pull request.

### Infinite Flow & Sacred Filigree Visualizer Pack (+24 New Visuals)

All **12 new scenes** (48 curated palettes) are original lazy-loaded WebGL1 &
WebGL2 shaders built around **unbroken one-way infinite flow**, carved sacred
filigree, and iridescent liquid reflections — zero changes to any of the 127
existing scenes, bringing Visualizer totals to **139 scenes, 57 Post-FX, and 47
overlays**:

- **+6 Raymarched Sacred Architecture & Liquid Horizon Scenes (24 palettes):**
  *Filigree Cathedral*, *Mercury Canyon*, *Spiral Sanctum*, *Obsidian Cloister*,
  *Luminous Aqueduct*, and *Celestial Vault*.
- **+6 Infinite Tight Swirling Flow & Circle-Inversion Scenes (24 palettes):**
  *Inversion Maelstrom*, *Filigree Vortex*, *Silk Eddies*, *Arabesque Infinity*,
  *Mobius Scrollwork*, and *Chrono Tapestry*.
- **+6 Infinite-Flow Native Post-FX (`51 → 57`):** *Filigree Emboss*, *Mercury
  Sheen*, *Spiral Current*, *Cathedral Bloom*, *Inversion Halo*, and *Silk
  Refract*.
- **+6 Sacred-Filigree Overlays (`41 → 47`):** *Sacred Filigree*, *Gothic
  Rosette*, *Infinity Scrolls*, *Temple Coffer*, *Mobius Ribbons*, and *Chrome
  Caustics*.
- **Spatial flash-safety verified:** Every new look and Post-FX passed both
  whole-frame and contiguous-frame per-pixel luminance reversal checks across
  `16:9`, `2.4:1`, and `32:9` ultrawide viewports (peak spatial reversal
  `0.669%` vs `1.0%` limit).

### Community Playlist Fixes & Contributor Hub

- **Third-party M3U/M3U8 player compatibility:** Exported playlists, backups,
  and Media Packs now write `#WORLDMEDIA-BACKUP:` (and any `#EXTGRP` /
  `#EXTVLCOPT` lines) **before** `#EXTINF:-1`, so `#EXTINF` is always
  immediately followed by the stream URL and third-party radio/IPTV players
  preserve every station name. Imports remain 100% compatible with both layouts,
  deduplicate backups canonically, and sanitize `User-Agent` headers.
- **Custom short playlist names everywhere:** **Tuner** station cards &
  tooltips, the bottom player bar, **Now Playing**, and **Surprise Me** now
  display your custom playlist name instead of `"My Playlists"`, auto-load
  playlist metadata when starting in Tuner, and update immediately on rename.
- **Community Media Packs (`packs/`):** Added [`packs/README.md`](https://github.com/aivrar/Open-Media-Explorer/blob/main/packs/README.md)
  with step-by-step instructions to submit a curated Media Pack PR and become an
  official GitHub contributor.

### Downloads

- **Portable ZIP (Fastest Launch — signed Python launcher, no `%TEMP%` unpack):** `WorldMediaWindows-0.2.4-portable.zip`
- **Single EXE:** `WorldMediaWindows.exe`
- **Checksums:** `SHA256SUMS.txt` · [Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.2.4.md) · [Previous release (v0.2.3)](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.2.3)
