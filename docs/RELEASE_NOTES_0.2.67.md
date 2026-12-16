# Open Media Explorer v0.2.67

Release date: 2026-12-16

## Highlights

### Media Pack Full Placeholder Coverage, Locked Export Modal & Simple Checklist Summary (Issue #10)
- **All withheld public-host Favorites become zero-URL placeholders (`worldmedia_packs.py`):** Expanded placeholder eligibility so every withheld public-host `http`/`https` IPTV or radio Favorite (including URLs with credential/account parameters, nested redirects, fragments, special query characters, or an unusable backup alongside a public-host main link) is preserved as a clean `needs_url: true` placeholder with its custom artwork, name, category, and order intact - while keeping local/LAN/private hosts, local files, browser/web sources, embedded `user:pass@` logins, and control-character URLs strictly excluded.
- **Locked Export modal while exporting (`src/lib/packs.js`, `src/styles/base.css`):** Exporting a Media Pack now locks every input, checkbox, description field, and button (`aria-busy="true"`, blocking Escape dismissal) until the export finishes, restoring the exact form state cleanly on completion or error.
- **Plain, color-coded export & import checklist (`worldmedia_packs.py`, `src/lib/packs.js`, `src/lib/settings.js`, `src/styles/base.css`):** Replaced dense technical phrasing (`withheld addresses`, `promoted backups`) with a clean, scannable checklist showing green **Included / Added** items, amber **Partial** playlists & **Needs URL** placeholders, and red **Skipped** playlists or local-only favorites (with compact scrolling for large multi-playlist exports and >= 6.5:1 contrast in dark and light themes).

### De-Esser Visual Aid on the Equalizer Frequency Map (Discussion #9)
- **Interactive LR4 De-Esser influence zone & live ducking curve (`src/lib/audio-engine.js`, `src/lib/eq-curve.js`, `src/lib/eq-overlay.js`, `src/lib/player.js`, `src/styles/eq.css`):** When **De-Esser > 0%** (and EQ is active), the EQ frequency graph now displays a vertical crossover marker and non-overlapping `De-Ess` frequency pill, a subtle shaded influence band, a dashed maximum-reduction envelope matching the actual split-band LR4 crossover and compressor ceiling, and a live ducking curve synchronized with the real-time `GR` meter (hiding completely when Off or bypassed, without blocking `LP` drag handles).

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.67-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
