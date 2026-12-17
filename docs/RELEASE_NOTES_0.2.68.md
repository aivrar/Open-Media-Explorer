# Open Media Explorer v0.2.68

Release date: 2026-12-16

## Highlights

### Redesigned Equalizer De-Esser Controls: On-Graph Handle, Vertical Fader & Full Gain Reduction Meter (Discussion #9)
- **Draggable inverted green triangle crossover handle on the EQ frequency map (`src/lib/eq-overlay.js`, `src/styles/eq.css`):** Replaced the backwards-feeling horizontal `Freq` slider with a direct, spatially intuitive **green crossover handle** anchored at the bottom of the EQ frequency graph (`4.0 kHz - 10.0 kHz`) with an upward-pointing green triangle directly opposite the yellow top triangles on `HP` and `LP`. Top (`LP`) and bottom (`De-Ess`) hit zones stay completely independent even at identical frequencies, supporting smooth mouse/touch dragging (without edge-grab jumps), mouse wheel & Shift fine steps, full keyboard slider navigation, and double-click reset to `6.0 kHz`.
- **Dedicated vertical `De-Ess` strength fader (`src/lib/eq-overlay.js`, `src/styles/eq.css`, `src/styles/base.css`):** Placed a matching vertical **De-Ess** strength fader (`Off` / `1%-100%`) beside the `16k` band in the 12-column fader rack with an upward green fill, clean divider separation, wheel/keyboard/double-click-reset ergonomics, and responsive 2-row reflow on narrow windows.
- **Spelled-out `Gain reduction` meter strip (`src/lib/eq-overlay.js`, `src/styles/base.css`, `src/styles/eq.css`):** With the old horizontal sliders removed, the bottom strip now clearly displays live **De-Esser** status (`Off` or `N% / X.X kHz`) alongside the full **`Gain reduction`** label, expanded-headroom live meter (`40 dB` baseline scaling cleanly for stronger sibilant hits), and tabular `dB` readout - verified across 216 dark/light viewport checks with >= 5.46:1 text contrast.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.68-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
