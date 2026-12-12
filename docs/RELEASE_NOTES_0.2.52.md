# Open Media Explorer v0.2.52

Release focused on Issue #10 fixes (MPV video across all tabs, false EQ Suspended alert, and live artwork stability) and Discussion #9 upgrades (MPV inside Prepare Library and explicit Computer video Resume buttons).

## Highlights

### MPV Video & Equalizer Fixes (Issue #10)
- **MPV video across all tabs:** Embedded MPV local video now renders inside the video dock on every tab that shows video (Now Playing, Computer, Tuner, Library, Archive, Books, Podcasts, and TV) as well as fullscreen. It automatically yields to the Browser tab's native WebView2 window, Settings, overlays/menus, and clipped views, and preserves the 42 px dock control strip across DPI scales.
- **No false "EQ Suspended" alert:** Local videos playing natively through MPV no longer trigger the red **EQ Suspended** warning. The equalizer button clears any suspension timer on MPV takeover and displays calm `Flat`, `Bypassed`, or `Direct` status, restoring normal EQ reporting immediately when switching back to music or streams.
- **Stable artwork during selection and live file edits:** Selecting songs in Computer no longer triggers folder or cover image re-renders. Artwork invalidation is now scoped, mounted covers retain their decoded image until replacement art is ready, and stale playback responses cannot overwrite fresher local scan artwork after embedded images change on disk.

### Prepare Library & Computer Video Upgrades (Discussion #9)
- **MPV inside Prepare Library:** **Settings -> Prepare library (one-touch setup)** now includes an **MPV** pill right beside **FFmpeg** (`FFmpeg`, `MPV`, `Folders`, `Artwork`, `Waveforms`). It uses the same SHA-256-verified official Windows build installer as Settings, supports cancellation and progress, refreshes the MPV settings card, and preserves completed `v0.2.50`/`v0.2.51` checkpoints so existing prepared libraries can install MPV without redoing completed folder, artwork, or waveform work.
- **Explicit video resume indicator and standalone Resume button:** Computer video rows and cards now show a standalone **Resume HH:MM** button whenever a saved playback position exists (with live updates when bookmarks are saved, cleared, or evicted). Clicking the video row or filename starts cleanly from `0:00`, while clicking **Resume** continues from the saved spot (with the standard three-second lead-in). Audiobook and podcast auto-resume remain unchanged.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.52-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (21 Themed Bundles, 2,000 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
