# Open Media Explorer v0.2.60

Release date: 2026-12-14

## Highlights

### Now Playing Featured Artwork Visual Distortion (Discussion #9)
- **Powered directly by the Visualizer's GPU Post-FX engine:** Select from **19 flash-safe Visualizer Post-FX shaders** right on the Now Playing featured artwork (`CRT Scanlines`, `Glitch`, `Film Grain`, `VHS Tape`, `Chromatic Aberration`, `Halftone`, `Dither`, `Pixelate`, `ASCII`, `LED Wall`, `Liquid Glass`, `Wave`, `Prism Split`, `Neon Contour`, `Oil Paint`, `Watercolor`, `Holo Foil`, `Stained Glass`, and `Velvet Duotone`), with `Off` as the zero-overhead default.
- **Now Playing options integration:** Open the top-right **Now Playing options** popover to pick quick presets (`Off`, `CRT`, `Glitch`, `Film grain`, `VHS`) or choose any effect from the full picker, dial in **Effect strength** (`0%-100%`), toggle **React to audio** (subtle beat/energy modulation using the shared audio signal), or reset back to defaults. Settings persist across restarts and profile backups.
- **Performance, safety & accessibility:** Creates no WebGL canvas or animation loop when set to `Off`, preserves the Visualizer's no-strobe/no-flicker `FX_PINNED` rules, renders a crisp static processed frame when `prefers-reduced-motion` is enabled, handles HiDPI/cover/contain artwork sizing and context recovery cleanly, keeps multi-artwork prev/next arrows clickable above the effect canvas, and falls back smoothly to the standard image if WebGL or cross-origin texture sampling is unavailable.

### 3rd-Party FFmpeg & MPV Installer + Prepare Library Cancel Fix (Issue #10)
- **Prevents redundant downloads when already installed:** Both **Settings** and the local backend (`/api/v1/tools/ffmpeg/install`, `/api/v1/mpv/install`) now prevent repeated re-downloads when a working FFmpeg or MPV installation is already ready (showing the installed state cleanly while keeping **Remove** for managed copies and **Repair** for explicit recovery).
- **Cancelling a download preserves existing installations & Prepare Library status:** Cancelling (or failing) an FFmpeg or MPV download now re-discovers existing working binaries outside the status lock and preserves `ready` state, paths, and playback readiness instead of overwriting status to `cancelled` or flipping **Prepare library** badges to "not downloaded". Stale polling responses no longer clobber newer tool state, and cancelling when nothing is installed cleanly cleans up staging files and enables retry.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.60-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
