# Open Media Explorer v0.2.21

Release focused on an **animated live codec badge on Now Playing**, **fixed chapter hover card z-index and a steady full-width waveform**, **5x-10x faster secondary audio track switching on local MKV/videos**, a **one-touch `Prepare library` setup button in Settings**, and **eliminating the Tuner video-box flash when switching from local video to Web Radio**.

## Highlights

### Animated Live Codec Badge on Now Playing
- **Live conversion telemetry (`DTS >>> AAC`, `AC-3 >>> AAC`, `HEVC >>> H.264`, `ALAC >>> FLAC`):** Replaced the clunky `"Playing a converted copy"` label, `?` cursor, and verbose tooltip with a sleek theme-tinted codec pill displaying the actual live source-to-target conversion telemetry with softly pulsing/flowing chevrons.
- **Respects playback state and accessibility:** The chevron animation pauses cleanly when playback is paused and honors reduced motion settings.

### Chapter Hover Card Layering & Steady Full-Width Waveform
- **Portaled hover card:** Moved `.waveform-hover-card` into `document.body` (`position: fixed; z-index: 260`) so chapter cards always render cleanly in front of `#video-dock` instead of clipping behind video.
- **Steady full-width seekbar:** Lifted `#video-dock` above `.np-wide-waveform` so the Now Playing full-width waveform stays 100% steady full-width and never resizes when video opens or changes size.

### 5x-10x Faster Secondary Audio Track Switching on Local MKV/Videos
- **Bounded LRU `ffprobe` metadata cache:** Cuts repeat probe overhead from ~215 ms down to ~2 ms when switching audio tracks.
- **Zero-copy hardlinked donor TS segment remuxing:** Copies video streams directly (`-c:v copy`) while transcoding only the newly selected audio track to AAC, reducing track switches on watched/buffered segments from 4-8 s to ~0.6-0.8 s.
- **Faster first-segment startup:** Clean MKV/MP4 containers publish their first segment immediately, and software `libx264` encoding now uses `-preset superfast`.

### One-Touch `Prepare library` Setup Button in Settings
- **Guided background pre-caching:** Added **Prepare library** in **Settings -> Storage** to install FFmpeg (if needed), scan saved Computer folders, and gently pre-cache uncached embedded artwork thumbnails and audio waveforms in the background.
- **Smart guards and live feedback:** Shows live phase progress, skips already-cached files in O(1), skips offline/disconnected drives cleanly, honors the **Save caches** toggle, and supports instant **Cancel**.

### Eliminated Tuner Video-Box Flash on Local Video -> Web Radio Switch
- **Clean video teardown:** Switching from a local video to a Web Radio station or Web bookmark on Tuner now clears the video reservation cleanly without briefly flashing the incoming radio station's artwork inside the outgoing video placeholder box.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.21-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
