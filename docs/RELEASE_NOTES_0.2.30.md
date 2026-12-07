# Open Media Explorer v0.2.30

Release focused on **Stream URL sidebar quick-play & one-click primary delete (Discussion #8)**, **Computer tab folder breadcrumbs long-name overflow fix (Issue #6)**, **broken/reconnecting `"Try next"` button accuracy (Issue #6)**, and **online HLS VOD subtitles & stale caption cleanup (Issue #6)**.

## Highlights

### Stream URL Sidebar Quick-Play & One-Click Primary Delete (Discussion #8)
- **Backup stream quick-play:** Added a **`Play`** button on every backup address row in the Library detail **Stream address...** editor so users can test or play any backup stream URL directly (including unsaved valid edits) without reordering saved streams or falling back to Main, with live **`Playing now`** badge support.
- **One-click primary stream removal:** Added a **`Remove`** button beside the **`Main address`** field that deletes the primary stream URL and automatically promotes the first non-empty backup into Main (or clears Main cleanly when no backups remain), while keeping **`Restore original`** available before saving.

### Computer Tab Folder Breadcrumbs Long-Name Overflow Fix (Issue #6)
- **Single-line truncated folder breadcrumbs:** Fixed Computer folder breadcrumb pills wrapping to 2-3 lines and bleeding clipped text into the bottom button padding when folder names are long; breadcrumbs now render as crisp single-line truncated pills (`24ch` parent crumbs, `36ch` current folder) with full path/name tooltips on hover, plus defensive `grid-template-columns: minmax(0, 1fr)` on `.computer-card-body`.

### Broken/Reconnecting `"Try next"` Button Accuracy (Issue #6)
- **Context-aware visibility & non-looping skip:** Hid `#player-next-broken` (**"Try next"**) whenever no active mode or list has a distinct next playable item (such as Now Playing without Surprise Me active, Visualizer, Browser, single-item filtered lists, or Tuner with fewer than 2 stations), and fixed Library `tryNext()` so it resolves the active item reliably and never loops onto the same broken item.

### Online HLS VOD Subtitles & Stale Caption Cleanup (Issue #6)
- **Reliable HLS VOD WebVTT subtitles:** Fixed online HLS VOD subtitle selection where `English` could remain clickable yet show no captions by guarding `stream-captions.js` `sync()` against re-entrancy, setting `hls.subtitleDisplay = true` before assigning `hls.subtitleTrack`, broadening `hlsIndex` matching (ISO 639-2/639-1 codes, language-name labels, single-track fallback, and SDH WebVTT `captions` tracks), suppressing stale leftover `TextTrack`s from prior streams on subtitle-free VOD content, and wiring `SUBTITLE_TRACK_LOADED`.
- **Expanded HLS VOD relay limits:** Raised `MAX_CHILDREN_PER_ROOT` (`4096` -> `12288`) and `MAX_REGISTRATIONS` (`8192` -> `24576`) in `worldmedia_media.py` so long VOD HLS movies with video + audio + WebVTT subtitles do not hit `HLS_CHILD_LIMIT`.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.30-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
