# Open Media Explorer v0.2.7

A major UX, layout, and reliability upgrade across **Computer**, **Now Playing**,
**Tuner**, and **IPTV playback**, bringing together community requests from
Discussion #8 and the IPTV HLS half-open fix from Issue #6.

### Computer Tab, Scoped Rescan & Shuffle

- **Full-height floating side sheet:** Replaces the short bottom popup with a
  tall floating overlay sheet (15–20+ songs visible with a fixed hero and
  scrolling track table) while preserving **zero grid reflow** and **zero
  artwork re-renders**. Docks opposite the clicked tile on first open, stands at
  full height to the left of floating video on desktop widths, and wraps cleanly
  on narrow windows.
- **240ms floating video fade-out:** Clicking a song or stopping video now
  starts audio immediately while smoothly fading out the outgoing video frame
  over 240 ms (canceling cleanly if a new video starts; instant under reduced
  motion and fullscreen).
- **Scoped folder/subfolder rescan & auto-rescan:** Playing a deleted local file
  (`COMPUTER_FILE_GONE`) now automatically triggers a cooldown-guarded rescan of
  just that folder (preserving move recovery for later full scans), and open
  Computer folder panels include a **Rescan** button right beside **Close**.
- **Shuffle all + live player-bar indicator:** Computer's top-left button is now
  an active **Shuffle all** action that immediately shuffles and plays your
  entire active collection, while a live **Shuffle** toggle/indicator sits in
  the bottom player bar (and a subtle **Shuffle** badge appears on **Now
  Playing**).

### Now Playing Redesign & Live Visualizer Backdrop

- **Surprise Me on the bottom:** Moved the **Surprise Me** bar cleanly to the
  bottom of the Now Playing tab.
- **Out-of-the-way `⋯` options popover:** One top-right button on Now Playing
  controls **Background** (`Off`, `Cover`, `Visualizer`, `Cover + Visualizer`),
  **Cover strength** (`1–100`), **Cover blur** (`Sharp`, `Light`, `Medium`,
  `Strong`), **Visualizer strength** (`1–100`), and **Show/Hide** switches for
  **File / stream details** and **About (Wikipedia)** — trimming those two
  Now-Playing-only toggles out of the Settings modal.
- **Lush cover visibility + shared Visualizer backdrop:** Moves text contrast
  onto a subtle 84% translucent plate behind the track info so album covers
  (and an ambient hue gradient when a track has no art) shine clearly, and
  brings the Tuner's adjustable live **Visualizer** backdrop onto Now Playing
  with seamless zero-remount tab handoff.

### Tuner Hi-Fi Receiver Overhaul

- **Single-row top bar with `⋯` View popover:** Moves **Stations**, **Tone
  knobs**, **Visualizer** strength, and **Card size** into one clean popover,
  joins bands into a unified segmented pill control, and drops redundant filter
  prefixes.
- **Inset receiver strip & preset bank:** Upgrades playback status into a dark
  hi-fi display strip with **Shuffle**, **Next**, and **Open in Browser**
  docked to it, restyles the station list into borderless numbered preset rows
  over a translucent panel, elevates the station name on the dial with a dark
  artwork bezel, and keeps clean dark text-stroke labels on the tone knobs.

### IPTV HLS Reliability (Issue #6)

- **Half-open HLS auto-resume:** Automatically kicks playback (bounded to at
  most 2 retries per attach) when an IPTV HLS stream finishes buffering while
  stuck paused under `Loading...`, while strictly honoring user Pause (including
  native Pause during rebuffering or recovery) and autoplay policy.

### Downloads

- **Portable ZIP (Fastest Launch — signed Python launcher, no `%TEMP%` unpack):** `WorldMediaWindows-0.2.7-portable.zip`
- **Single EXE:** `WorldMediaWindows.exe`
- **Checksums:** `SHA256SUMS.txt` · [Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.2.7.md) · [Previous release (v0.2.6)](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.2.6)
