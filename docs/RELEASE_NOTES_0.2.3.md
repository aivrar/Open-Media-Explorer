# Open Media Explorer v0.2.3

Additive **Media Pack Export & Import** (`Settings → Data → Media Packs`) for
one-click community playlist/station sharing, paired with **4 community UI
polish fixes** from Discussion #8.

### Additive Media Packs (Export & Import)

- **Export Media Pack (`Settings → Data → Media Packs`):** Choose which
  playlists, favorites, and station images to include and export a clean `.zip`
  (`pack.json`, `playlists/*.m3u8`, `images/*`) directly to your Downloads
  folder — ready to share with friends or unzip into `packs/<pack-name>/` for a
  GitHub contributor PR.
- **Public-stream friendly & privacy-safe:** Keeps legitimate public stream
  query parameters (such as `?format=aac` and `?channel=123`) while stripping
  credentialed, private-network, or unrecognized query/path/metadata tokens and
  reporting withheld/omitted/promoted counts clearly.
- **Non-destructive additive Import:** Imports any Media Pack `.zip` without
  ever deleting or overwriting your existing playlists, favorites, custom names,
  category chips, or displayed station artwork (`PNG`, `JPEG`, `WebP`, `GIF`).
  Automatically skips normalized duplicate streams/playlists without orphaning
  images, auto-suffixes colliding playlist names, and validates archive safety
  (CSRF/Origin/token, zip-slip, symlinks, size caps, and image magic bytes).

### Community UI Polish Fixes

- **Windowed Tuner tone-knob stability:** Opening or closing the 3 tone knobs
  keeps the main dial axis and station column steady, coordinates knob reveal
  with the 180 ms dial transition (honoring reduced motion), and leaves the
  station list untouched when the window is too short for tone controls.
- **Floating video dock framing:** Caps floating `.video-dock` width using the
  video's intrinsic aspect ratio when `max-height` constrains height and clips
  overlays cleanly to the rounded frame, eliminating the dark strip along the
  right edge.
- **5-second waveform seekbar arrow keys:** `ArrowLeft`/`ArrowRight` (and
  `ArrowUp`/`ArrowDown`) now skip **5 seconds** (`Shift+Arrow` = **1 second**)
  using exact fractional playback position and duration so the exact end of a
  track is reachable cleanly.
- **Calm `Stopping...` recording cursor:** Disabled `stop-recording` stays
  non-clickable with `cursor: default` instead of `not-allowed`.

### Downloads

- **Portable ZIP (Fastest Launch — signed Python launcher, no `%TEMP%` unpack):** `WorldMediaWindows-0.2.3-portable.zip`
- **Single EXE:** `WorldMediaWindows.exe`
- **Checksums:** `SHA256SUMS.txt` · [Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.2.3.md) · [Previous release (v0.2.2)](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.2.2)
