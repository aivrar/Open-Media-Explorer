# Open Media Explorer v0.2.46

Release focused on **resumable Prepare Library** with four step pills (Issue #10), an **inline expandable folder tree** with expand lock, and **`.cue` cue sheets** plus **ephemeral session playlists** in Computer (Discussion #9).

## Highlights

### Settings -- Resumable Prepare Library (Issue #10)
- **Completed steps are kept:** Prepare Library saves finished steps atomically to `precache_state.json` in the state folder (outside the cache you can clear), keyed to the library index revision. Cancel during Waveforms and the finished **Folders** and **Artwork** steps stay saved across retries and app restarts.
- **Resume picks up at Waveforms:** **Resume** skips the completed scan and artwork work and continues at Waveforms, checking and repairing cached waveform files on disk. Clearing caches or changing what is in the library clears the steps that no longer apply. When every step is already green, Prepare Library runs a fresh scan.
- **Four step pills:** The mixed `Step 2/3` indicator is replaced by four pills that stay visible, in order: **FFmpeg**, **Folders**, **Artwork**, and **Waveforms**. Each moves from grey (pending) to active to green with a checkmark. FFmpeg turns red if installation fails. **Resume** is shown whenever partial progress is saved.

### Computer -- Inline Expandable Folder Tree (Discussion #9)
- **Expand a subfolder in place:** Each subfolder row in the right-hand song panel has a folder icon button (**Expand folder** / **Collapse folder**). It opens nested subfolders and tracks inline, indented with vertical tree guides, so you can click and play a track without leaving the current folder or losing your scroll position.
- **The row still drills in:** Clicking the folder name or the rest of the row opens that subfolder, as before.
- **Expand all and lock:** When a folder contains subfolders, **Expand all** / **Collapse all** and **Lock expanded** sit beside **Rescan** and **Close**. **Lock expanded** is remembered. While it is on, a folder you open, a subfolder you drill into, and a rescan all start expanded.

### Computer -- Cue Sheets and Session Playlists (Discussion #9)
- **`.cue` cue sheets:** Library playlist import accepts a `.cue` sheet whose audio files are `http` or `https` links, and tells you to use a Computer playlist when the sheet names local files. Computer playlists match the sheet to indexed local audio, including several tracks in one file (`INDEX 01` at 75 frames per second, `INDEX 00` pregaps, long timestamps, a leading BOM, and Windows paths). Playback seeks to the track start and advances when that track ends.
- **Session playlists:** A `+` button beside **Favorites** on the Computer tab bar starts a playlist that lives in memory for this session and disappears when you close the app, unless you click **Lock** to save it in settings and profile backups.
- **Build a list by dragging:** **Ctrl+Click** and **Shift+Click** select several tracks. Drag one track, the selection, or a whole folder, album, or artist onto a playlist pill or onto `+`. You can rename a playlist, reorder its tracks, play or shuffle it, and drop a `.cue` file directly on it.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.46-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (21 Themed Bundles, 2,000 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
