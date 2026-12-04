# Open Media Explorer v0.2.10

Release focused on the **Media Pack Export** overhaul for public IPTV and FAST-TV streams, plus
Computer, Visualizer and regression fixes.

## Highlights

### Media Pack Export
- **Public IPTV & FAST-TV URLs:** A reworked URL filter keeps public radio, IPTV and FAST-TV stream addresses (including channel-ID parameters) instead of withholding them. Pluto, Samsung, DistroTV and other IPTV entries and logos that were falsely withheld now export. Credentials, tokens, Xtream subscriber paths and private hosts remain blocked, and nested URLs are checked within a bounded depth.
- **Proactive 32 MiB Image Budget:** Exports check the image budget first. When everything fits, images are copied verbatim with no FFmpeg work. Otherwise they are compacted in progressive tiers (largest first, alpha-preserving PNG/WebP and JPEG) with at most 2 workers and deduplication, so large station-logo libraries fit with 0 skipped images.
- **Export Summary Counts:** The status shows included counts (`Included X playlists, Y favorites, Z images.`). Importing an empty ZIP gives a clearer error, and playlist picture keys load reliably.

### Fixes
- **Faster Computer thumbnails** reuse the existing file thumbnail disk cache and serve eligible
  PNG and WebP sidecars directly without FFmpeg. An eight-slot artwork queue lets other
  thumbnails load while all four FFmpeg render slots are busy.
- **Computer folder rows:** Buttons are ordered `Rename`, `Locate`, `Remove`, and focus returns to the row after an action.
- **Audiobook Maps & Art** finds loose images and CBZ/CBR archives in nested book and companion folders.
- **Audiobook chapters** highlight the active chapter and follow playback and seeks.
- **Tuner browsing** stays silent when you change bands or filters while idle.
- **Tuner receiver** removes duplicate live station and song text while keeping playback controls and messages.
- **Visualizer silence:** Tempo eases during silence and settles exactly within a `1e-4` deadband.
- **Hand-picked scenes:** Scene changes reuse the instant stage where possible.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.10-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
