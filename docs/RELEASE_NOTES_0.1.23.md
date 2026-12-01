# Open Media Explorer v0.1.23

Two-way **Browser** volume and mute sync with the bottom player bar; dynamic
hiding of the capture button when no download or recording is available; live
top-of-list search result counts in **Library → All Sources**; a **Favorites**
removal **Undo** toast; tile-anchored **Computer** scroll restore across tabs;
safer **IPTV** fallback matching; and a comprehensive 4-way security,
concurrency, and stability hardening pass across the whole app.

### Player Bar, Browser Volume Sync & Capture Controls

- **Two-way Browser volume & mute sync:** Adjusting volume or mute on the
  bottom player bar now updates YouTube and HTML5 media players inside the
  **Browser** tab, and adjusting a web player's volume or mute inside the page
  updates the app's bottom player bar to match — protected by trusted-gesture
  checks (`event.isTrusted`), monotonic volume command sequencing, and
  host-mute safeguards.
- **Dynamic capture button:** The bottom player bar no longer displays an
  unclickable **Unavailable** download button on **Browser** pages or
  non-downloadable sources, while still showing **Stop recording** whenever a
  background remote recording is active (even while listening to local
  **Computer** files).

### Library, Favorites Undo, Computer & IPTV

- **Top search results count:** Searching in **Library → All Sources** now
  shows the live result count directly at the top of the results list beside
  the full-width `Collecting · Waiting · Done` source status line.
- **Favorites removal Undo toast:** Unstarring a favorite (or batch) shows an
  8-second **Undo** toast above the bottom player bar that restores exact list
  order, categories, custom names, edited stream addresses, and custom station
  EQ curves. Hovering or focusing the toast pauses auto-dismiss, and the toast
  coordinates cleanly with the Browser WebView2 overlay boundary.
- **Tile-anchored Computer scroll restore:** Switching away from **Computer →
  Music → Folders** or **Movies** (for example to **Now Playing** or **Tuner**)
  and returning now keeps the active folder or movie anchored in view instead
  of dropping down rows.
- **Safer IPTV channel fallback:** Refreshing stale **iptv-org** favorite
  streams now respects renamed `originalTitle`, enforces country matching,
  filters explicit channels unless enabled, and retries fresh endpoints when
  saved candidates fail.

### Security, Concurrency & Reliability Hardening

- Prevented concurrent same-title downloads and recordings from colliding on or
  unlinking finished files, detected truncated upstream `Content-Length`
  responses before disk caching or keep-alive reuse, enforced HTTPS-only
  managed FFmpeg downloads, tightened SSRF checks (RFC 6052 NAT64, multicast,
  IPv4-mapped private IPv6, cross-host `Referer` stripping, loopback-only
  `WORLDMEDIA_BIND`), and hardened `ComputerWaveform` and WASAPI loopback
  teardown.
- Fixed async DASH startup races, PeerTube `fc*`/`fd*` domain blocking,
  corrupt-favorites category/name pruning protection, live Library detail panel
  star synchronization, NASA/Internet Archive/LibriVox/Wikimedia adapter edge
  cases, short sleep-timer fade clamping, Computer Favorites keyboard tab stops,
  Tuner Country `aria-label`, Browser Save destination validation, and
  Visualizer photosensitivity notice / `colour-travel` context-restore bugs.

### Downloads

- **Single EXE:** `WorldMediaWindows.exe`
- **Portable ZIP:** `WorldMediaWindows-0.1.23-portable.zip`

Checksums are verified in [RELEASE_RECORD_0.1.23.md](RELEASE_RECORD_0.1.23.md).
