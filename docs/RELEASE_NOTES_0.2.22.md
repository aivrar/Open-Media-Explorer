# Open Media Explorer v0.2.22

Release focused on **eliminating the bottom-bar & full-width waveform glitch when switching tracks (`<` / `>`)**.

## Highlights

### Eliminated Bottom-Bar & Full-Width Waveform Glitch on Track Switches
- **Steady wide waveform across track switches:** Separated seekability from metadata-load readiness in `src/modes/now-playing.js` so switching between finite/on-demand items (Computer files, audiobooks, podcasts, and videos) keeps `.np-wide-waveform` visible and `#app[data-wide-waveform="true"]` steady across the switch instead of collapsing for 50-300 ms and popping the mini seekbar back into the bottom bar.
- **Fixed player-bar measurement specificity collision:** Resolved a CSS specificity collision in `src/styles/wide-waveform.css` where the wide-waveform player-bar grid override interfered with `#player-bar[data-measuring]` and `[data-fit="stack"]`, preventing spurious `data-fit` layout jumps during track-switch re-measurement.
- **Live Radio/TV and stop behavior preserved:** Switching to live Radio/TV streams or stopping playback still hides the wide waveform immediately.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.22-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
