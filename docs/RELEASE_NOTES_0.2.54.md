# Open Media Explorer v0.2.54

Release focused on three **Issue #10** fixes (MPV local video waveform seekbar, chapter markers & fine-grain mouse scrubbing, Computer folder/album/artist double-click pinning, and unambiguous Favorites selection controls) plus a **Discussion #9** upgrade adding a clickable total-time to remaining-countdown toggle at the right end of the seekbar.

## Highlights

### Local Video Waveform, Chapter Markers & Fine-Grain Mouse Scrubbing (Issue #10)
- **Waveform seekbar restored for local MPV videos:** Embedded MPV playback now keeps the bottom-bar waveform seekbar active across every tab (Computer, Tuner, Library, Archive, Books, Podcasts, TV, and Now Playing) and clears it cleanly on stop, fatal error, or switching to a live stream.
- **Chapter markers & subtitles across MPV and HTML5:** Chapter tick marks, chapter hover previews, and active chapter subtitles now work independently of the playback engine, with bounded/sanitized embedded MPV chapter fallback when catalog chapters are not present.
- **Fine-grain mouse scrubbing restored:** Both the bottom seekbar and Now Playing seekbar share chapter snapping, Shift-to-free-scrub, and 5x/20x vertical precision gearing while keeping MPV's single-commit release behavior (zero 0.5-second jump-back).

### Computer Folders & Favorites Multi-Select Polish (Issue #10)
- **Double-clicking a selected folder, album, or artist stays pinned:** Re-clicking an already-selected folder, album, artist, or Recently Added card no longer unpins the right-side detail panel back to Recently Added during a double-click, while double-clicking still starts playback once cleanly.
- **Unambiguous Favorites & Playlist selection controls:** Disambiguated the two `Clear` buttons into **Clear selection** (with tooltip) and **Clear search**, placed **Remove selected (N)** right beside **Clear selection** in both Favorites and Playlists, added `Delete`/`Backspace` removal for highlighted Favorites (guarding modifiers, repeats, and text inputs), and kept row star buttons clearly scoped to that single row.

### Clickable Remaining Countdown Display (Discussion #9)
- **Total duration <-> remaining countdown toggle:** Clicking (or pressing Enter/Space on) the total-time readout at the right end of the seekbar toggles between total duration (`1:42:15`) and remaining countdown (`-38:10`, clamped at `-0:00`). Syncs immediately between the bottom player bar and Now Playing, updates live while dragging/scrubbing, persists across restarts, and disables cleanly on live streams.

### 3D Model Packs Catalog Update
- **All 6 flagship AAA sculpted & auto-rigged 3D packs complete (105 models):** Topped up the `models3d-packs` release to **27 packs (2,105 models)** with the complete 6-pack AAA TRELLIS.2 collection (Wizards/Orcs/Fantasy, Sculpted Dancers, Cyber/Sci-Fi/Robots, Anthro DJs & Beasts, Heavy Metal, and Music/Trippy Relics).

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.54-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional Visualizer Clip Packs (12 Genre Bundles, 299 Clips including VP9 Alpha Cutouts):** [Download from the `clips-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/clips-packs) (or install directly inside the app via **Visualizer -> Clip Scenes -> Get Clip Packs**).
- **Optional 3D Model Packs (27 Themed Bundles, 2,105 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
