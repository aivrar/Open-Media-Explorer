# Open Media Explorer v0.2.51

Release focused on an optional embedded MPV video engine for local videos (Discussion #9) and cleaner playlist drag-and-drop visuals (Issue #10).

## Highlights

### Settings -- Optional Embedded MPV Video Engine (Discussion #9)
- **One-click add-on under FFmpeg:** Settings adds an **MPV video engine** card directly below FFmpeg, with **Install MPV**, **Cancel**, and **Remove**, and a **Portable** or **User folder** destination. **Use MPV for local videos** (`settings.useMpvForLocalVideo`) defaults on when MPV is installed and is kept across restarts and profile backups.
- **Verified download, no extra EXE:** The install downloads official Windows x86_64 builds from `shinchiro/mpv-winbuild-cmake` over `SafeConnector`, checks SHA-256 before extraction, and audits archive members, paths, links, and sizes. If Windows `tar.exe` cannot read LZMA, a SHA-256-verified temporary `ip7z/7zip` `7zr.exe` extracts the archive. No 7-Zip install is required, and the app EXE does not grow.
- **Embedded local playback with automatic fallback:** Native `mpv.exe` plays inside the Windows app window (`--wid` on a WinForms child panel, with overlapped Windows named-pipe JSON IPC). Local video gets hardware decoding (MKV, HEVC, 10-bit, AV1, AVI, and DTS/AC3/FLAC), instant scrubbing, native audio-track and embedded or sidecar subtitle switching (ASS, SRT, PGS, and VTT), resume bookmarks, and double-click fullscreen. Overlays, modals, and other tabs hide the MPV window and hand keyboard focus back. If MPV is off, not installed, or the app is a plain browser, playback uses built-in WebView2/FFmpeg automatically.

### Computer -- Cleaner Playlist Drag-and-Drop (Issue #10)
- **Insertion line only:** Reordering tracks inside the same Computer playlist shows only the horizontal row insertion line. The Playlists panel and its header are no longer wrapped in a full-screen yellow outline.
- **Inner list highlight:** Dragging external tracks or a `.cue` file into a playlist highlights only the inner track viewport, with rounded corners.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.51-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (21 Themed Bundles, 2,000 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
