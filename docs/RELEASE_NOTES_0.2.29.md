# Open Media Explorer v0.2.29

Release focused on **Computer subtitle activation & embedded MKV ASS/SRT reliability (Issue #6)** and **My Playlists default playlist cover artwork (Discussion #8)**.

## Highlights

### Computer Subtitle Activation & Embedded MKV ASS/SRT Reliability (Issue #6)
- **Resilient embedded subtitle conversion:** Fixed embedded MKV/MP4 subtitle conversion failing and auto-deselecting back to `Off` when subtitle streams contain legacy non-UTF-8 bytes (such as Windows-1252, CP1251, or CP1250), ASS leading `\N` or double `\N\N` blank lines, or late non-fatal container errors; adds strict-first conversion with permissive charset/error fallback, line-level legacy decoding, WebVTT cue blank-line normalization, and path-redacted failure logging.
- **Prevented `hls.js` subtitle track clobbering:** Disabled `hls.js` native text-track and caption controllers (`renderTextTracksNatively: false`, `enableWebVTT: false`, `enableCEA708Captions: false`, `enableIMSC1: false`) for converted Computer HLS video (`HEVC >>> H.264`) so `hls.js` cannot wipe cues or disable external `<track>` subtitles.
- **Guarded `<track>` attachment:** Guarded `<track>` attachment against spurious `video.textTracks` `change` events and disabled stale caption tracks from prior online streams.

### My Playlists Default Playlist Cover Artwork (Discussion #8)
- **Playlist-wide `Cover` & `Clear cover` controls:** Added a **`Cover`** button (click to pick an image or drag-and-drop an image file) and contextual **`Clear cover`** action right beside `Rename` in **My Playlists** so users can assign one default cover image to an entire playlist -- ideal for dynamic VOD playlists like Pluto VOD whose movie titles rotate regularly.
- **Scoped storage, fallback priority & live refresh:** Stored using existing scoped `station-images/` storage (`playlist-cover:<playlistId>`) with automatic priority (`individual custom image > M3U tvg-logo > playlist default cover > initials`), live refresh across Library, Favorites, Player Bar, Now Playing, Tuner, and Visualizer, and automatic cleanup when removing a playlist.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.29-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
