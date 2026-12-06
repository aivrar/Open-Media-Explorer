# Open Media Explorer v0.2.17

Release focused on **persistent Computer artwork and waveform caches**, a faster online artwork cache, and **Picture** panel placement beside the video.

## Highlights

### Computer Artwork Persistent Disk Cache and Offline Recall (Discussion #8)
- **Cached on disk:** Direct sidecar posters (`poster.jpg`, `folder.jpg`, `cover.jpg`) and embedded audio covers are now cached on disk in `cache/computer-art/` so repeat visits load instantly without re-reading slow drives or NAS shares.
- **Offline recall:** Disconnected (`Not connected`) drives now continue to display previously cached thumbnails instead of reverting every folder and album tile to initials, while keeping playback blocked safely.
- Honors **Settings -> Storage -> Save caches**.

### Faster Online Artwork Cache
- Expanded the local station/catalog artwork disk cache (`cache/assets-v1/`) from 512 to 4,096 entries and extended disk freshness from 6 hours to 7 days (still bounded by your Storage size/age limits and the `Save caches` toggle) while keeping relay tokens short-lived.

### Persistent Audio Waveform Cache
- Local track waveforms are now cached on disk (`cache/computer-waveforms/`) so replaying tracks displays their waveform immediately across restarts without re-running FFmpeg.

### Picture Panel Placement Beside Video (Discussion #8)
- Opening the **Picture** panel now places it cleanly right beside the video (preferring the adjacent left or right edge) instead of jumping to the far-left edge on wide and ultrawide monitors.

### Refreshed Screenshots, Animated Demos, and Full Wiki Refresh
- Updated all GitHub screenshots, animated GIF demos, hero showcase, and Wiki pages for v0.2.17.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.17-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
