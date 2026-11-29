# v0.1.21 release verification - 2026-11-29

Live TV subtitles and start reliability, finer picture sliders, Wikipedia
summaries and larger square artwork in Now Playing, extra-large Library cards,
type-filtered category chips, Computer folder/scroll fixes, and **Check for
updates** in Settings. See the [release notes](RELEASE_NOTES_0.1.21.md).

## What changed and why

- **Video and Live TV.** Live TV gained the **Subtitles** menu and **C**
  shortcut plus caption deduplication when a stream carries two caption sources
  (such as WebVTT and CEA-608 merged into one track). **Picture** gained **Full
  range** (with snap-to-default) and **Fine tune** (±5% / ±18° hue, 0.5 step,
  no snap), plus double-click to reset a single slider. Live TV starts were
  hardened with `initialLiveManifestSize: 1`, `credentials: 'omit'` probes,
  master-playlist variant fallback, one automatic retry on transient
  `502`/`503`/`504`/`429` errors, relay-slot waiting, and live-video
  `NotAllowedError` retry. `iptv-org` channel logos skip SVGs and keep
  channel-level logos separate from affiliate feeds.
- **Tuner and Now Playing.** Added **Shuffle** and **Play next** controls to
  the Tuner bar, narrowed the **Source** selector, removed the duplicate
  playback line above the dial, added **Show: Albums / All songs** and
  **Next: All in source / This album** on the Music band, and added automatic
  progression when a local Music or Video stop ends. Redesigned Now Playing's
  **Surprise me** bar so the on/off switch starts and stops discovery directly
  (no separate button), made **Radio / TV / Video / Audio** multi-select toggle
  chips, added **★ My favorites** as a source, and added a **Play for** timer
  (`Manual`, `30 sec`–`30 min`) with live countdown plus a compact **Next**
  button, alongside a translucent scrollable Wikipedia summary panel clear of
  docked video and larger 90° square artwork matching Library cards.
- **Library and Favorites.** Added **Extra large** to **Library card size** and
  **Hide favorite move buttons** in Settings > Appearance. Removed inner
  padding on Library custom station images and fixed first-load custom radio
  images after copying `WorldMediaWindows-data` (pre-warmed scoped keys,
  renamed-title lookup, dedicated connection/retry path, and slot wait).
  Category chips now hide 0-count categories for the active media type and show
  type-specific counts.
- **Computer and Settings.** Added a live **Shuffle: Off / On** toolbar toggle
  that reorders active queues in place and applies to subsequent plays, added
  **Shuffle** beside **Play folder**, and queued full folder / Library
  Favorites lists instead of stopping after a single song. A single root music
  folder unwraps directly to its subfolder tiles with artwork in **Music >
  Folders**; empty root folders are omitted; empty **Computer > Favorites**
  hides **Play all** and **Shuffle**; docked video clearance moved inside the
  scrollable Computer viewports so files are not cut off at the top of the
  video frame. **Settings > About** added **Check for updates** via GitHub's
  latest release API.

## Evidence

- `npm test` reported 2,324 passing JavaScript tests (0 failures), including
  release version/documentation contract checks and auto-advance/shuffle tests.
- Python unit tests (`python -m unittest discover -s tests_python`) reported
  1,051 passing tests and 15 skips. `ruff check --select F,E9 .` reported no
  issues.
- In the application window (WebView2): visually verified Red Bull TV single
  clean captions (`dedupeTrackCues` reduced merged WebVTT + CEA-608 cues from
  32 to 13), Computer tab single-root subfolder unwrapping and docked-video
  scroll clearance, Now Playing square larger artwork and Wikipedia summary
  panel, Library custom station images on first load, and type-filtered
  Favorites category chips, with zero console errors and zero leftover
  processes.
- The release EXE and the extracted portable ZIP: each was launched with every
  file marked as downloaded from the internet (`Zone.Identifier` `ZoneId=3`).
  The start page, `/api/health`, `/api/v1/session`, `/api/v1/runtime`,
  `/api/v1/updates/check` (`current_version: 0.1.21`), and
  `/THIRD_PARTY_NOTICES.txt` passed, the native **World Media** window opened,
  and each closed cleanly via `/api/shutdown` with exit code 0.

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 20,147,016 | `5C5527FCDA96600986491F187C3086E15A1659BB08E8B5FC525EACFCD6AAA635` |
| `WorldMediaWindows-0.1.21-portable.zip` | 15,713,934 | `B5168930FB6C61F59E88D86D7E87FA010B4CE0C9CDF46605C48DD0EBE9525FAF` |

## Boundaries

- Picture-based DVD subtitles are not shown.
- A film that needs converting takes a moment to start.
- Films resume only when longer than ten minutes.
- Files in your own folders are not added to My Playlists.
- Catalog podcasts and videos have no Tuner band of their own.
- Some public IPTV channels remain unavailable upstream (HTTP 403 or offline).
- The four Visualizer scenes held back in 0.1.18 remain held back.
