# Open Media Explorer v0.2.63

Release date: 2026-12-15

## Highlights

### Favorites Direct Stream URL (`+ Add URL`), 3-State Shuffle Cycling & Rounded MPV Dock Frame (Discussion #9)
- **Add any orphan stream/channel URL directly to Favorites (`+ Add URL`):** Click **`+ Add URL`** in the Favorites toolbar to paste any direct `http://` or `https://` stream URL (IPTV `.m3u8`/`.mpd`/`.ts`, radio streams, or direct video/audio links), auto-derive a clean name if left blank, smartly auto-detect type (**TV**, **Radio**, **Video**, or **Audio**) while respecting manual overrides, optionally assign a Favorite category, and save straight into Favorites with full playback, recording, renaming, custom artwork, export, backup/restore, duplicate protection, and zero toolbar shift.
- **3-state Shuffle cycling right in the player bar:** Clicking the bottom player-bar **Shuffle** button now cycles cleanly through **Current Scope (`Folder` / `Album` / `Artist` / `Playlist`) -> `All` (Shuffle All) -> `Off`** without interrupting or restarting the current song, automatically restoring your original scoped queue and track position when cycling back to `Off`, while preserving fixed player-bar widths and accessible status tooltips.
- **MPV UI integration (rounded corners + warm accent frame):** Docked embedded MPV videos now sit inside a matching rounded-corner warm amber accent frame with DPI-aware native WinForms `GraphicsPath` clipping (verified at 100%, 125%, 150%, and 200% scaling with zero GDI handle leaks), cleanly integrated top-right expand/close corner controls, matching rounded `.video-veil` transitions, and clean edge-to-edge `0px` fullscreen playback.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.63-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
