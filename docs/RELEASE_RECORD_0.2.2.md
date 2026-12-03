# v0.2.2 release verification - 2026-12-02

Released from `main` on Windows 11 x64 (`Python 3.13.11`, `PyInstaller 6.21.0`,
`Vite 8.3.6`). See the [release notes](RELEASE_NOTES_0.2.2.md).

## Summary of changes

- **Visualizer Expansion Pack (+48 new visuals across 3 waves — implemented
  with Codex Astra 6.2, independently verified & approved across all 3 waves by
  Codex Sol 6.2, and live GPU-verified on NVIDIA GeForce RTX 3060 via ANGLE
  D3D11 in both WebGL1 and WebGL2):**
  - **+24 original lazy-loaded scenes (96 curated palettes; 103 -> 127):**
    *Wave 1 (Deep Fractals):* `Nebula Orbit`, `Apollonian Glass`, `Escher
    Mirrors`, `Magnetic Basins`, `Biomorph Reef`, `Hyper Carpet`, `Julia
    Morph`, `Prism Temple`.
    *Wave 2 (Optical Voyages):* `Chromatic Wormhole`, `Sacred Lotus Portal`,
    `Mobius Infinity`, `Opalescent Ferrofluid`, `Psychedelic Batik`,
    `Kaleidosphere`, `Mirror Corridor`, `Moire Mandala`.
    *Wave 3 (Cosmic & Bioluminescence):* `Aurora Vortex`, `Sound Caustics`,
    `Constellation Loom`, `Chromatic Lava`, `Cosmic Jellyfish`, `Coral Waves`,
    `Quantum Orbitals` (verified across 16:9, 2.4:1, and 32:9 ultrawide), and
    `Stained Vortex`.
  - **+12 native Post-FX (`src/visualizer/own-fx.js`; 39 -> 51):** `Beat Hue
    Wave`, `Prism Split`, `Kaleido Spin`, `Hyperbolic Warp`, `Oil Slick`,
    `Spiral Echo` (`u_fstep` frame-rate-independent decay), `Crystal Facets`,
    `Liquid Glass`, `Neon Contour`, `Fractal Mirror`, `Starburst Glint`, and
    `Velvet Duotone` — with linear-light chroma preservation, 4-tap linear
    bilinear sampling (`sampleLinearBilinear`), `FX_LIVELY` calm-scene safety,
    and manual `FX_CLASHES` rules.
  - **+12 native Overlays (`src/visualizer/overlay-patterns.js`; 29 -> 41):**
    `Chromatic Mandala`, `Flower of Life`, `Hypno Spirals`, `Beat Halos`
    (flash-gated), `Dreamcatcher`, `Floating Prisms`, `Spirograph Lace`,
    `Aurora Curtains`, `Fractal Ferns`, `Lissajous Rings`, `Stardust Trails`,
    and `Sonic Frame`.
- **6 community UX upgrades (Discussion #8 — implemented with Codex Astra 6.2,
  independently verified & approved by Codex Sol 6.2):**
  - **EQ station picker filters:** First-pass `All / Favorites / TV / Radio`
    pills + per-playlist selector intersecting with search, live match count,
    and one-click reset.
  - **Now Playing `•••` visualizer toggle:** Centered horizontal three-dot SVG
    button underneath the Now Playing LED bar with keyboard/ARIA/Escape support.
  - **Loudness / Night Mode toggle & overnight schedule:** Permanent button
    beside Mute powering a shared Web Audio dynamic-range compressor across
    IPTV, Radio, and Computer playback with a 6 ms delay-matched dry path (zero
    comb filtering on toggle), clear unavailable indicator on direct-fallback
    streams, optional overnight schedule (`22:00-07:00`) in **Settings**,
    bounded overrides expiring at the next schedule boundary, and
    `pagehide`/`pageshow` refresh.
  - **EQ Q & Preamp snap-to-center detents:** Smooth continuous ±7° center
    detent on every Q knob and Preamp (`Shift` bypasses detent; double-click
    resets).
  - **Cleaner recording save cursor:** Disabled `checking`, `installing`, and
    `finalizing` states use `cursor: default` instead of `cursor: not-allowed`.
  - **Custom short playlist names & card badges:** Accessible naming dialog on
    both file and link imports plus `POST /api/v1/playlists/rename` with CSRF/
    Origin checks, case-insensitive duplicate & reserved-source rejection
    (`409`), bidi & Unicode line-separator sanitization across JS/Python/M3U
    exports, preserved channel/favorite/EQ identities, and short playlist
    source badges on Library, Favorites, and My Playlists cards.

## Evidence

- `npm run build` produced `v0.2.2` assets cleanly (`377` modules, `0` errors;
  all 24 new scenes emitted as 1.2–2.7 KB lazy chunks).
- `ruff check --select F,E9 .` reported `0` issues across all Python files.
- `npm test` passed **2,522 / 2,522** JavaScript tests (`0` failures, `0`
  skips), including live RTX 3060 GPU ANGLE WebGL1/WebGL2 compilation and
  temporal luminance checks across all new scenes and FX.
- `python -m unittest discover -s tests_python -p "test_*.py"` passed **1,102**
  Python tests (`0` failures, `15` opt-in live/integration tests skipped;
  `test_backup.py` updated for the stricter bidi URL rejection and re-verified
  35/35 OK).
- `src/visualizer/vendor/` remained untouched.
- Packaged headless smoke checks passed on both built artifacts:
  - `dist\WorldMediaWindows.exe`: HTTP 200 on `/`, `/api/health` `ok`,
    `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`,
    `/THIRD_PARTY_NOTICES.txt` served `0.2.2`, clean shutdown.
  - `dist\WorldMediaWindows\WorldMediaWindows.exe`: `Valid` Authenticode
    signature (`Python Software Foundation`), HTTP 200 on `/`, `/api/health`
    `ok`, `/api/v1/runtime` `ok`, `/api/v1/browser/state` `ok`,
    `/THIRD_PARTY_NOTICES.txt` served `0.2.2`, clean shutdown.

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 14,376,221 | `BCF8ED41BABDAD8572B07CAD7D00A0FBF63DA9CD1F3461D2262300D00716882F` |
| `WorldMediaWindows-0.2.2-portable.zip` | 15,713,914 | `71A6F1F46C8BAB7E65909C9959A759B45521A1AF456073F2D81DE4CCD459389E` |
