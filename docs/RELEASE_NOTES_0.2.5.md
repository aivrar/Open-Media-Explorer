# Open Media Explorer v0.2.5

Five community-requested workflow and polish upgrades from Discussion #8 —
hardening **Export Media Pack** for large real-world profiles, replacing the
**Computer** tab's shifting flyout with a floating low horizontal panel, adding
**backup stream source/manual notes** and **real-time failover status**, and
eliminating **Subtitles** button jitter on IPTV channel switches.

### Export Media Pack Hardening

- **Clear dialog feedback & inline validation:** Pre-fills a default pack name,
  validates inline inside the dialog with bold red messages, keeps the dialog
  open with progress while exporting and on any error (never closing silently),
  shows the exact filename and portable app `downloads\` folder path on success,
  and highlights the **Open folder** button.
- **Heavy-profile resilience:** Supports up to `2,000` archive members (within
  the `32 MiB` compressed / `64 MiB` uncompressed safety limits), tolerates
  empty metadata strings, skips any unreadable station picture gracefully, and
  checks each image individually against the remaining pack budget (reporting
  any `skipped_images` instead of aborting the export).

### Computer Tab Floating Horizontal Panel

- **Zero grid reflow & zero artwork re-render:** Opening, swapping, or closing
  folders, artists, or albums now displays an elevated floating horizontal card
  over the bottom-right (stretching across on narrow windows) without shrinking
  grid columns, shifting scroll position, or recreating folder tiles. Extra
  bottom scroll room lets the last rows scroll cleanly above the panel.
- **Stays open across tab switches:** Switching from **Computer** to **Now
  Playing** (or another tab) and back restores your open floating panel and
  subfolder position automatically; clicking **Close** or pressing **Escape**
  clears it.

### IPTV Failover & Player Bar Polish

- **Backup stream playlist badges & manual notes:** Opening **Stream
  address...** in Library automatically tags backup URLs that match an imported
  playlist (e.g., `PLEX`, `XUMO`) and lets you add an optional 40-character note
  per backup stream (saved with your profile).
- **Real-time failover status:** Live attempt progress (e.g., `Trying stream 1
  of 3...` → `Stream 1 failed · Trying backup 2 of 3 (PLEX)...`) now appears in
  the bottom player bar (including during automatic reconnect), beside each
  address in the Library **Stream address...** editor (`Trying`, `Playing`,
  `Failed`), and on the active Library card.
- **Zero-jitter Subtitles button:** Keeps `#player-subtitles` in a steady layout
  slot during IPTV and online video channel switches (dimmed/disabled when no
  captions exist) so neighboring player-bar controls never jump horizontally,
  while hiding cleanly for radio/audio-only streams and TV-to-audio fallbacks.

### Downloads

- **Portable ZIP (Fastest Launch — signed Python launcher, no `%TEMP%` unpack):** `WorldMediaWindows-0.2.5-portable.zip`
- **Single EXE:** `WorldMediaWindows.exe`
- **Checksums:** `SHA256SUMS.txt` · [Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.2.5.md) · [Previous release (v0.2.4)](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.2.4)
