# Open Media Explorer v0.2.64

Release date: 2026-12-16

## Highlights

### Real-Time Dynamic De-Esser in Equalizer (Discussion #9)
- **Studio-grade split-band sibilance control:** Added a phase- and delay-matched 4th-order Linkwitz-Riley (LR4) split-band dynamic **De-Esser** directly inside the Equalizer's Web Audio engine (`src/lib/audio-engine.js`, `src/lib/eq-overlay.js`) so harsh `"S"` / `"SH"` / `"T"` audiobook and vocal sibilance ducks smoothly in real time without muffling the rest of the voice.
- **Tactile EQ controls & persistence:** Dial in **De-Esser** strength (`0%` Off to `100%`) and **Freq** (`4.0 kHz` to `10.0 kHz`, default `6.0 kHz`) with a live **Gain Reduction (`GR`)** meter right in the Equalizer modal. Saves cleanly per preset, Main EQ, per-station EQ, and profile backups, lights up the `EQ Active` badge when enabled, and resets cleanly with **Reset to flat**.

### Media Pack Import Clarity & Private Access-Token Opt-In (Discussion #9)
- **Clear import & export confirmation banners:** Replaced the tiny Media Pack status line with prominent, accessible confirmation cards reporting exact counts of imported/exported Favorites, Playlists, Categories, Station Images, duplicates, and errors.
- **Withheld channel reporting & opt-in private token export:** Default Media Pack exports stay 100% privacy-safe (withholding stream URLs with private query credentials like Plex `X-Plex-Token`), now clearly listing withheld channel names so nothing silently disappears. Added an unchecked-by-default **`Include stream links with access tokens (private transfer only)`** checkbox in the Export dialog (resetting to unchecked every time Export opens) so personal device-to-device packs can cleanly preserve tokenized `http`/`https` streams while still strictly rejecting local/LAN addresses and unsafe schemes.

### Now Playing Blank Wikipedia Field Fix (Issue #10)
- **No more empty Wikipedia voids:** Empty, failed, interrupted, or timed-out (8 s) Wikipedia lookups now cleanly collapse `.np-wiki` to zero height with independent `.np-info` sizing and proper timer cancellation on track switches and tab teardown, while preserving anti-jump behavior when articles exist and keeping **Change Wikipedia article...** available even without an automatic match.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.64-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
