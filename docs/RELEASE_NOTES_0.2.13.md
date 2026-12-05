# Open Media Explorer v0.2.13

Release focused on **Tuner stability** (changing bands, country, source or list never starts or hijacks playback) and clear **loading cues for IPTV and live streams** in the video veil and the bottom player bar.

## Highlights

### Tuner - Zero Autoplay on Band, Country, Source, or List Changes
- **No more hijacked playback:** Removed `tuneAfterLoad` and `tuneChosenList`. Changing Tuner bands (Radio / TV / Music / Web / Favorites), country, media source, or refreshing lists never auto-starts or takes over playback, whether a local Computer song, a Tuner station, Browser audio, or nothing is playing.
- **Explicit actions only:** Playback starts only from turning the dial, clicking a station, Enter, arrow keys, Next / Previous, or the natural end of the queue when following that stop.
- **Pending dial turns:** A pending dial turn keeps the chosen station across list refreshes and cancels cleanly if the station disappears.

### IPTV and Live Stream Loading Cues
- **Video veil:** A gently breathing app logo with a `Loading <channel>...` caption shows during IPTV channel switches, after a 250 ms delay so instant hops stay clean black. The first IPTV tune from idle or Radio now opens the dock immediately with the loading veil.
- **Bottom player bar:** A subtle spinning accent ring around Play and a `Loading... - ` prefix before the channel's source line while connecting. It clears on `playing`, error, or Stop, and the prefix is suppressed whenever `Resolving stream...`, `Trying stream...`, or `Reconnecting...` is already shown.
- **Accessibility:** Full `prefers-reduced-motion` support for both cues.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.13-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
