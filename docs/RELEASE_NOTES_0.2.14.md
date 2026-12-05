# Open Media Explorer v0.2.14

Release focused on **cleaner IPTV channel switches**, **Now Playing layout polish** (no unnecessary outer scrollbar with Wikipedia), a **distinctive Commercial break icon**, and a tidier **Surprise me** bar.

## Highlights

### IPTV - No Double-Transition Flash on Channel Switches (Issue #6)
- **Veil stays closed until real playback:** The switching veil now stays closed through paused HLS startup buffering and the full failover confirmation window, lifting only on real playback. It still reveals paused starts when the user pauses during load, and lifts cleanly on single-URL streams at zero playhead.
- **Clean recovery fades:** `hls.recoverMediaError()` media re-attach and DASH retries now fade cleanly into the veil (`Recovering...`) instead of flashing raw black. Frozen-frame network recovery stays uncovered, and the first-frame safety timer no longer lifts over a paused or empty video.

### Now Playing - No Unnecessary Outer Scrollbar for Wikipedia (Issue #6)
- **Bounded info column:** The wide Now Playing layout now bounds `.np-info` to the viewport height so the Wikipedia box yields height first and keeps scrolling strictly inside the box instead of spawning an outer page scrollbar when a long title wraps.
- **Kept behavior:** The steady anti-jump height on shuffle and the full-height artwork clearance when a video dock is open are unchanged.

### Distinctive Commercial Break Icon and Visibility (Discussion #8)
- **New icon:** The speaker-like icon on the live-TV Commercial button is replaced by a retro TV with rabbit-ear antennas, a stand and a zigzag symbol.
- **Visibility:** The button stays gently visible on live TV without hovering (`opacity: 0.72`), and the active state is a full-opacity filled accent badge, including forced-colors support.

### Cleaner Now Playing "Surprise me" Bar
- **Switch only when off:** With the "Surprise me" switch off, its filter chips, dropdowns, buttons and status stay hidden so only the switch is shown.
- **Clean reveal:** Turning it on reveals all controls, preserves saved filters, and discards canceled searches cleanly.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.14-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
