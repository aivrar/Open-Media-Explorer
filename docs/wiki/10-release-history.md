# Release History

Version-by-version highlights for **Open Media Explorer** (`World Media`). For
full file-level details see [CHANGELOG.md](../../CHANGELOG.md), and for
binaries and checksums see [GitHub Releases](https://github.com/aivrar/Open-Media-Explorer/releases).

## v0.3.4 (2026-12-31)

**Browser Shield ABP Filter Lists & Mini/Docked Video 2% Mouse-Wheel Volume (Issue #11):**
Upgraded the isolated built-in **Browser** tab's **Shield** with a pure-Python, ReDoS-safe **Adblock Plus (ABP) & hosts filter engine** (`worldmedia_browser_filters.py`, `worldmedia_psl.py`, `worldmedia_browser_scripts/shield_cosmetic.js`) supporting public filter URL subscriptions (with GitHub `blob` and `FutaGuard/LowTechFilter` URL normalization), one-click opt-in starter presets (**ABP Anti-Circumvention**, **FutaGuard LowTechFilter**, **EasyList**, **EasyPrivacy**), local `.txt` file imports, custom ABP rules, `@@` network & page exceptions (`@@$document`, `@@$elemhide`, combined `$script,elemhide`), CSP-safe cosmetic element hiding via `CSSStyleSheet`/`adoptedStyleSheets` with `<style>` fallback, merged single-pass URL tokenization, full 10,637-rule official Mozilla Public Suffix List with non-transitional IDNA2008 (`idna==3.11`), non-blocking public-IP/DNS-deadline-bounded downloads, portable backup integration, and a clean **Shield filters (ABP)…** dialog reachable from **Browser Options (`…`)** or right-clicking **Shield**. Extended **mouse-wheel volume adjustment** from fullscreen to **hovering the mini/docked video** across HTML5/IPTV and embedded native MPV (with compact docked HUD, safe non-clipping MPV cutout, and mode/move accumulator resets), and lowered the video wheel volume step from `5%` down to **`2%`** per notch.
[Release notes](../RELEASE_NOTES_0.3.4.md)

## v0.3.3 (2026-12-28)

**Restored Classic Far-Left Player Bar Thumbnail:**
Restored `[Thumbnail + Title + Artist + Favorites]` (`meta`) back to the far left of the default bottom player bar (`meta controls actions progress volume`) across standard, live, measuring, hidden-progress, stacked, and Now Playing **Wide Waveform** views, while preserving the adjacent `-10s`/`+10s` skip button order right after Play/Stop, keeping **Edit Layout → Toolbar & chrome → `Center playback controls`** working identically, and reserving 4px focus-ring clearance in stacked narrow-window mode.
[Release notes](../RELEASE_NOTES_0.3.3.md)

## v0.3.2 (2026-12-28)

**Full-App v0.3.x Shakeout — Visual Polish, Runtime Hardening & Native/Updater Safety:**
End-to-end polish and reliability release fixing 42 verified findings across the entire stack. Overhauled **Now Playing Art FX (`Dynamic` bleed)** with rounded-corner SDF masking, outward-clamped bounded glow, artwork-derived calm color, preserved `.is-logo` backing, `.np-info` text elevation, and glitch-only chromatic aberration. Fixed **Edit Layout** Tuner grid alignment, `#app[data-wide-waveform]` player-bar re-measurement, **Book Reader** `--player-h` clearance/modal layering/focus trap/Light-theme contrast, preset-aware **Guided Tour**, Library `/` search, global `C`/VJ shortcut overlay guards, and system Light-theme contrast. Hardened **Reset profile** against late Computer star/restoration races, added settings write rollback, fixed cold-start local playlist drops, preserved **Movies → Edit info** drafts during scans, fixed Tuner Computer Lock (`refreshList`) and preset Favorites cleanup, aligned Favorites `A–Z` playback queues, hardened Library async playlist teardown, and fixed discrete wheel volume steps. On the native/Python backend, protected interrupted portable builds from wiping user data, preserved working recordings on disk-full (`ENOSPC`), added continuous FFmpeg consumer leases across recordings/conversions/HLS sessions, sealed MPV permanently on bounded shutdown, hardened updater worker generations/stream errors/SemVer prereleases/single-EXE & portable rollback retention, cleared `MinimumSize` for smaller-monitor fullscreen, preserved newer opaque keys in private backups, mapped unknown RSS encodings to cached fallback, enforced catalog HTTPS deadlines across connect/TLS/reads, and rolled back station images on failed media pack imports.
[Release notes](../RELEASE_NOTES_0.3.2.md)

## v0.3.1 (2026-12-28)

**Zero-Copy GPU MPV Flip Fix, Rearrangeable Favorites Category Folders, Player Bar Layout Options & Fullscreen Mouse-Wheel Volume (Issue #11):**
Replaced repeated mid-stream MPV `hwdec` toggling on horizontal video flip (`⇄`) with a runtime-verified zero-copy GPU GLSL flip shader (`//!DESC worldmedia-hflip` checked via `vo-passes` across `gpu`/`gpu-next`, paused frames, and hardware-forced dumb mode) with steady-`hwdec` `vf=hflip` fallback (restoring `auto-safe` only on `stop()`/new load) and serialized JS rapid-click handling. Added drag-and-drop, `←`/`→` button, and `Alt+Arrow` keyboard reordering for **Library → Favorites** category chips, added optional **`Show EQ button`**, **`Show Picture button`**, **`Show "Remove all favorites"`**, and **`Center playback controls`** toggles in **`Edit Layout → Toolbar & chrome`**, and added **fullscreen mouse-wheel volume adjustment** (5% steps, touchpad/Ctrl gesture guards, brief translucent volume HUD, mid-load MPV volume reconciliation) across HTML5/IPTV and embedded native MPV.
[Release notes](../RELEASE_NOTES_0.3.1.md)

## v0.3.0 (2026-12-28)

**Foobar2000-Style `Edit Layout` / `Lock Layout` Mode, Dedicated Media Tabs, Film Showcase Genres Fix & Major Core Modularization (Discussion #9):**
Introduced an optional, lazy-loaded **Edit Layout / Lock Layout** mode (right-click the tab bar, **Settings → Appearance → `Edit Layout…`**, or `Ctrl+Shift+L`) keeping 100% of Open Media Explorer's default UI and visual identity intact out of the box while letting users choose from 5 starter presets (**Default Explorer**, **Media Center**, **Movies & Music**, **Radio & TV**, **Minimal Player**), add/remove/reorder 5 dedicated top-level tabs (**`Movies`**, **`Music`**, **`Audiobooks`**, **`Radio`**, **`TV`**) with independent per-surface navigation/search/filter/scroll snapshots, hide optional toolbar and view-layout clutter when locked, and keep `Locate playing`, Tuner local bands/favorites, hidden-Library/hidden-Browser visits, profile backups, and Media Pack exclusions working seamlessly. Fixed the **Film Showcase** Genres tab far-right alignment bug (`grid-template-columns: minmax(0, 1fr)`, `min-width: 0`, `white-space: nowrap`, horizontal wheel scrolling, and automatic scroll reset). Modularized `src/lib/player.js`, `src/lib/settings.js`, `src/modes/now-playing.js`, `src/modes/library/render.js`, `src/modes/computer.js`, `src/modes/computer-browse.js`, `src/styles/base.css`, `src/styles/computer.css`, and `worldmedia_catalog.py` (3,143 → 443 lines), and optimized cold startup with lazy `defusedxml` imports, faster `unblock_bundled_assemblies()` scanning, and idle-deferred local-library hydration.
[Release notes](../RELEASE_NOTES_0.3.0.md)

## v0.2.108 (2026-12-27)

**Horizontal Video Flip Fix (MPV & IPTV), Remembered Window Size/Position & Adjacent `-10s` / `+10s` Skip Buttons (Issue #11):**
Fixed horizontal video flip (`⇄`) doing nothing on Windows zero-copy hardware-decoded embedded MPV streams (`--hwdec=auto-safe`) by switching MPV automatically to copy-back (`auto-copy`), retrying with software decoding (`no`) if a filter is rejected, reconciling actual `vf`/`hwdec` properties after ambiguous IPC timeouts (forcing cleanup/restart if unreadable), and restoring `auto-safe` when unflipped or stopped. Hardened HTML5/IPTV video flip with a dedicated fullscreen flip button inside `#video-dock:fullscreen`, unified `syncVideoFlipSurface()` across transitions/fullscreen/metadata, fade-out fixes, and mirrored `video-veil.js` switching snapshots. Added atomic local-only window placement persistence (`<state_dir>/window-state.json`) remembering normal size, position, and maximized state across launches with DPI-aware (`GetDpiForWindow`) scaling, working-area clamping for smaller laptops and shrunk displays on startup and fullscreen exit, immediate placement capture across minimize/fullscreen/close, and safe guard retention on failed fullscreen restore. Grouped the optional `-10s` and `+10s` skip buttons directly side-by-side right after Play and Stop (`[Play] [Stop] [-10s] [+10s]`).
[Release notes](../RELEASE_NOTES_0.2.108.md)

## v0.2.107 (2026-12-27)

**Subfolder-Only Film Showcase Support & Per-Folder File View Memory (Discussion #9):**
Enabled the right-side file view switcher (including the **Film showcase** icon) on Videos folders that contain only subfolders (such as a `Movies/` folder organized by genre with zero loose files), showcasing and searching all videos recursively inside the open folder while keeping breadcrumbs, header controls, and navigable subfolder chips/cards intact (and keeping empty folders and the unsearched `Videos → Folders` root cleanly separated). Added private **per-folder file view memory** (`worldmedia.computerFolderViews.v1`) scoped by media kind with automatic ancestor inheritance into subfolders, explicit child pinning/overrides, bounded 500-entry deterministic LRU eviction under the 2 MiB profile budget, cross-tab `storage`-event cache invalidation, focus and scroll continuity across view switches/rescans/availability rebuilds, automatic cleanup on folder-root removal, profile backup preservation, and automatic exclusion from shareable media packs.
[Release notes](../RELEASE_NOTES_0.2.107.md)

## v0.2.106 (2026-12-27)

**Custom IPTV Art in Recently Played, Click-and-Drag A–Z Scrubbing, Per-Folder Film Showcase Icon & Manual Film Info Editor (Discussion #9):**
Updated **Recently Played** cards in empty **Now Playing** to display custom user-assigned IPTV and radio station images (`stationImageSourceFor`, hydrating on startup, reacting live to replacements/removals, and enforcing the explicit-content policy against live favorites). Upgraded **Film showcase**'s `# A–Z` bar with smooth horizontal click-and-drag scrubbing (`nearestAlphaLetter`), a floating letter callout bubble, `>= 24×24px` accessible touch targets with full `#`–`Z` drag reach on narrow screens, and keyboard focus reveal. Added a 4th **Film showcase** icon (`data-file-view="showcase"`) to the right-side Videos file view switcher so any folder (including recursive folder searches and **All videos**) can switch into Showcase per folder while preserving breadcrumbs and navigable subfolders. Added an inline **`Edit info`** editor to Film Showcase supporting exact English Wikipedia URL/title lookup (with Wikidata credits and case-sensitive exact-title caching), clickable Genre bubbles + custom genres (including persisting empty `genres: []`), manual Synopsis/Director/Cast/Rating/IMDb editing stored in profile-backed `worldmedia.filmoverrides.v1`, immediate Genre filter updates, and **`Reset to auto`**.
[Release notes](../RELEASE_NOTES_0.2.106.md)

## v0.2.105 (2026-12-27)

**Live MPV LED Audio Bars & Visualizer + Dedicated Local Film Showcase View (Issue #10 & Discussion #9):**
Wired Windows WASAPI Process Loopback (`worldmedia_loopback.py` -> `/api/v1/mpv/audio-pcm`) into embedded native MPV playback so local movies drive the **Now Playing** LED audio bars, bottom **Player Bar** LED meter, and **Visualizer** live via the shared 2048-point FFT virtual `AnalyserNode` bridge (with observed MPV volume scaling, atomic worker-ownership synchronization, clean buffer reset on same-PID worker restarts, and full pause/mute/stop/shutdown cleanup). Added a new **Film showcase** view under **Computer → Videos** (`computerVideoView: 'showcase'`) featuring an O(1) 5-slot Cover-Flow poster carousel, a rich left detail sidebar powered by zero-API-key **Wikipedia + Wikidata** lookups (year-aware synopsis, directors, cast, genres, MPAA rating, validated IMDb & Wikipedia links, path-privacy sanitization preserving slash titles like *Face/Off* and *50/50*, and a bounded 200-entry disposable cache), live **Resume** / **Play** / **Favorite** / **+ Playlist** buttons, and a bottom **`A–Z` / `Genre`** scrubber and filter bar with focus/scroll continuity and docked-video clearance across all themes.
[Release notes](../RELEASE_NOTES_0.2.105.md)

## v0.2.104 (2026-12-27)

**Icon Subfolder Layout Switcher, Red Dot/Pill Offline Badges in Folders Pop-Out, Symmetrical Top-Bar Padding, Bold Inline Folder Cards & Recently Played in Empty Now Playing (Discussion #9):**
Replaced the Computer subfolder layout dropdown with a compact icon-only segmented control (`.computer-folder-layout-switch`) matching the **List / Grid / Large** switcher and automatically hid the `Inline` option in **List** view (while keeping clicks on `Compact bar` idempotent so returning to **Grid** / **Large** keeps a saved `Inline` choice). Brought the consistent red dot/pill **`Not connected`** badge styling into the floating **Folders** pop-out panel, normalized vertical spacing above and below `.computer-top-bar` to a symmetrical `8px`, and gave inline folder cards in **Grid** / **Large** views a bold accent-tinted folder surface, solid folder emblem tab, and folder-tab silhouette so subfolders stand out immediately from file cards. Populated empty **Now Playing** with a responsive grid of clickable **Recently Played** cards (up to 12 locally cached items across online and local media, preserving CUE slices, multipart items, and live/edited station addresses without modifying saved favorites, respecting Computer lock and explicit-content settings, transferring focus smoothly to `#player-play`, and clearing cleanly via **`Clear`**, **`Purge cache`**, and **`Reset profile`**).
[Release notes](../RELEASE_NOTES_0.2.104.md)

## v0.2.103 (2026-12-27)

**Zero-Layout-Shift Alert Toast, Horizontal Compact Subfolder Bar, Red Offline Folder Pills, LED Folder Status Bars & Icon-Only View Switcher (Discussion #9):**
Converted the Computer play-rejection alert into a floating zero-layout-shift overlay toast positioned below the toolbar with a dismiss **`×`** button and dynamic focus-overlap dodging (`.is-bottom`) so **`Back`** and media rows never jump under the cursor. Upgraded **`Folders: Compact bar`** into a single-row horizontal scroll strip with left/right overflow arrows, `deltaMode`-aware mouse-wheel horizontal scrolling, keyboard focus preservation, and restored horizontal scroll on **`Back`**. Unified **`Not connected`** into consistent red pill badges across subfolder chips, folder cards, inline folder tiles, and detail headers across all themes. Added miniature vertical LED status bars inside the **`Folders`** toolbar button (tall solid green bars for connected folders, shorter outlined red bars for offline folders, with accessible screen-reader counts and high-contrast fallbacks), and compacted the **List / Grid / Large** switcher to icon-only buttons with tooltips.
[Release notes](../RELEASE_NOTES_0.2.103.md)

## v0.2.102 (2026-12-27)

**Clear Offline & Missing-File Play-Rejection Feedback (Discussion #9):**
Added a prominent top Computer danger alert banner (`.computer-play-error`, backed by a dedicated continuously mounted polite `role="status"` live region) with a one-click **`Open Folders`** button for disconnected drives (opening the Folders panel, refreshing availability, and focusing the first enabled **`Locate...`** button) alongside a high-contrast bottom player-bar alert (`.player-source.is-alert`, `>= 6.06:1` across all dark themes and preserved through live metadata updates) even when another track or movie is already playing. Flashes the exact clicked row, thumbnail card, poster, bookmark, or `Play`/`Resume`/`Shuffle` button red (`0.85s`, with reduced-motion and Windows forced-colors support preserving `:focus-visible`), adds **`Not connected`** badges to fully disconnected Album, Audiobook, TV Show, Folder, Movie Details, and Docked Music Panel headers, propagates post-scan backend drive/file refusals cleanly across all Computer views and Session Playlists, marks known missing files consistently across all tables and grids, preserves hero-control focus across availability and metadata refreshes, and preserves sorted Session Playlist column order when toggling Shuffle off.
[Release notes](../RELEASE_NOTES_0.2.102.md)

## v0.2.101 (2026-12-27)

**Double-Click Blank Space Back on Detail Pages & Reliable Video Drag-and-Drop into Favorites and Playlists (Issue #10 & Discussion #9):**
Extended double-click empty space to move back up the tree across Audiobook pages (including both the empty space right of book details and below short chapter lists), TV Show pages, Audiobook Author/Genre pages, Music Artist/Genre pages, and full-page Album views while keeping headers, controls, covers, titles, and rows excluded. Fixed video drag-and-drop into Favorites and Session Playlists across Movies, Shows, All videos, and Video folders in List, Grid, and Large views by disabling native `<img>` dragging on covers/cards, making the Movie Details poster and title draggable alongside a keyboard-accessible **Add to playlist** button, prioritizing internal drag payloads over browser-synthesized files, preserving `is-drop-target` highlights across status updates, accepting direct Explorer file drops on the open Favorites view with accurate Favorites drop hints, and rendering video filenames/titles and container formats (`MP4`, `MKV`, etc.) cleanly inside Session Playlists.
[Release notes](../RELEASE_NOTES_0.2.101.md)

## v0.2.100 (2026-12-26)

**Computer Top-Space Optimization & Tabbed Settings Menu (Discussion #9):**
Eliminated the standalone `Sort` row across Computer thumbnail views by mounting `Sort` inline inside the folder header (right beside `Folders: ...`), TV Show/Album/Artist headers, Favorites bar, and flat Songs/All videos toolbar (with automatic zero-file hiding and clean teardown). Merged `.computer-kinds` and `.computer-toolbar` into a responsive `.computer-top-bar` that shares one top row on wide monitors while wrapping cleanly on narrower windows, and tightened Computer top padding and gaps so more artwork fits above the fold. Reorganized the Settings dialog into six sticky accessible tabs (**Appearance**, **Playback**, **Content**, **Tools**, **Storage**, **About**) with keyboard navigation (`ArrowLeft`/`ArrowRight`/`Home`/`End` + focusable tabpanels), a live update badge dot on **About**, remembered tab selection, deep-linking (`openSettings({ tab, focusUpdates })`), and hidden-panel safety for async Media Pack exports.
[Release notes](../RELEASE_NOTES_0.2.100.md)

## v0.2.99 (2026-12-26)

**Computer Lock Unlock Fix, Horizontal Video Flip & ±10s Skip, Seamless Song Art Transitions, Opt-in Startup Update Check & Optimized Computer Folder Layouts (Issue #11 & Discussion #9):**
Fixed the Computer media PIN/password unlock gate leaving its overlay mounted over `.computer-root`, guarded async PBKDF2 unlock commits against concurrent locks/cancels, added a direct **Unlock** button under **Settings -> Content**, and kept locked Computer favorites/counts/details hidden in Library. Added optional **Horizontal Video Flip** (`#player-flip`) and **`-10s` / `+10s` Skip** (`#player-skip-back`, `#player-skip-forward`) controls in the player bar (toggleable in **Settings -> Playback**) working across HTML5 video (with upright mirrored captions), embedded native MPV (`vf=hflip`), and Browser tab video (including shadow DOM and same-origin iframes). Eliminated station-logo flashes between Now Playing Song Art transitions (including late-resolving station logos and **Beside info** crossfades). Added an opt-in **Check for updates on open** switch under **Settings -> About** with a clickable topbar update badge and shared cached release state. Added persistent **`Inline`** (default), **`Compact bar`**, and **`Top cards`** subfolder layouts for mixed Computer folders so subfolders merge inline at the start of Grid/Large thumbnail grids with a clear `Folder` badge or render in a sleek single-line pill strip with zero wasted horizontal space.
[Release notes](../RELEASE_NOTES_0.2.99.md)

## v0.2.98 (2026-12-26)

**Embedded WebP Cover Art, Reliable Local Folder Rescans & Tighter Folder Grid Layout (Issue #10 & Discussion #9):**
Added in-process embedded WebP cover detection and extraction for `.mkv`, `.mka`, `.webm`, `.mp4`, `.m4v`, `.mov`, `.m4a`, `.m4b`, and ID3 audio files (supporting Matroska direct/SeekHead/trailing attachments, ISO FullBox and legacy QuickTime `meta`, MP4 `covr` data types `0`/`28`, FFprobe image attachment streams, fast in-process manual cover verification without FFprobe, and instant implicit WebP discovery on previously indexed videos). Fixed local folder rescan stalls and premature `"0 found"` displays by probing multi-folder scans in parallel instead of waiting sequentially on offline drives, adding HDD spin-up grace (`timeout_scale=3.0` and `8.0s` directory timeout), and hiding `"0 found"` before files are counted. Removed the half-screen empty gap between subfolder cards and file grids/tables in split folder views and positioned video `Resume` pills dynamically inside thumbnails (`cqw`) so they never overlap titles.
[Release notes](../RELEASE_NOTES_0.2.98.md)

## v0.2.97 (2026-12-26)

**Complete Computer Table Header Sorting & `List` / `Grid` / `Large` File Thumbnail Views (Discussion #9):**
Enabled click-to-sort headers across all remaining Computer tables — including Video folders (`Title`, `Year`, `Length`, `Size`, `Quality`, optional `Format`), Audiobook folders, TV Show episodes, Audiobook chapters/files, Genres, and non-destructive 3-state (`asc -> desc -> custom`) sorting on Favorites and Playlists — while preserving keyboard focus on inline folder headers. Added a persistent **`List` | `Grid` | `Large`** toolbar view switcher (`settings.computerFileView`) for individual Computer files (Video/Music/Audiobook folders, All videos, Songs, Album tracks, Artist songs, Show episodes, and Favorites) with virtualized embedded-artwork / video-frame thumbnails, high-resolution `Large` art, synced inline sort controls, Ctrl/Shift multi-select & drag-to-playlist, A-Z scrubber clearance, offline cached art, and Favorites category pills & custom-order reordering.
[Release notes](../RELEASE_NOTES_0.2.97.md)

## v0.2.96 (2026-12-25)

**Movable Floating Video Dock on Now Playing (Issue #10):**
Unlocked floating video dock placement on the **Now Playing** tab so only the Tuner bezel and fullscreen lock video position. Both native MPV and HTML5 floating video docks now show the Move button (`↔`) on Now Playing and move smoothly between **bottom right**, **bottom center**, and **bottom left** by click or drag-to-snap. Also made **Now Playing Options** position-aware around `bottom-left` and `bottom-center` docks (accounting for Wide Waveform and Surprise bar heights) and added `.np-wiki-editor` to MPV floating-overlap detection.
[Release notes](../RELEASE_NOTES_0.2.96.md)

## v0.2.95 (2026-12-24)

**Anchored `Beside info` Song Art in Now Playing (Discussion #9):**
Moved the **`Beside info`** secondary song cover art into a dedicated station-header row (`.np-info-head`) right beside the station title, favorite star, and Categories button, sized to match the header height (`clamp(56px, 6.8cqmin, 108px)`) and capped to the LED meter's width so discovered album art stays tightly anchored on wide screens without pushing the Song line or LED meter down.
[Release notes](../RELEASE_NOTES_0.2.95.md)

## v0.2.94 (2026-12-24)

**Reorderable Browser Pins, Optional Computer Media PIN/Password Lock & Monitor Sleep Controls (Issue #11):**
Added drag-and-drop and `Alt+ArrowLeft`/`Alt+ArrowRight` position sorting for Browser pinned shortcuts across both the top shortcuts bar and the Home Dashboard Pinned Shortcuts strip (persisted via `POST /api/v1/browser/bookmarks/reorder`). Added an optional salted PBKDF2-SHA256 PIN/password lock for Computer media in **Settings -> Content** (gating the Computer tab behind an unlock prompt, blocking locked Computer playback, hiding Computer bands on the Tuner while locked, and offering a one-click **Lock** button in the Computer toolbar). Added **Keep monitor awake during playback** (persistent-thread Windows `SetThreadExecutionState` + live MPV `stop-screensaver`) and **Turn off monitor when Sleep timer ends** (`SC_MONITORPOWER` display sleep after the Sleep timer fades out and pauses playback) in **Settings -> Playback**.
[Release notes](../RELEASE_NOTES_0.2.94.md)

## v0.2.93 (2026-12-24)

**Instant Live MP3 Radio via MSE, Smarter Song Art + Deezer Fallback, Secondary Song Art & Smooth Transitions, and MPV Locale/PowerShell Fixes (Issue #10 & Discussion #9):**
Added an MSE live `audio/mpeg` streaming path (`src/lib/live-mp3-mse.js`) with rolling buffer eviction, quota recovery, paused backpressure, and automatic native `<audio>` fallback for non-MP3/finite streams - cutting live MP3 station startup from 15s Chromium demuxer timeouts down to ~0.4-1.1s while preserving Web Audio EQ, visualizer taps, ICY Now Playing titles, and recording. Upgraded live radio song cover art matching to tolerate edition/remaster/radio-edit/collab/leading-`"The "`/swapped `"Song - Artist"` variations and added automatic keyless Deezer fallback (`api.deezer.com`) when iTunes misses. Added **Main cover / Beside info** placement chips under **Song cover art** in Now Playing Options (keeping custom Web Radio station artwork in the main hero cover + backdrop while displaying discovered song art beside the Song info panel) along with reduced-motion-safe cross-fade and reveal transitions. Generalized Windows `tar.exe -tvf` listing date parsing for non-English locales (fixing `MPV ARCHIVE LISTING COULD NOT BE AUDITED.`) and added fresh Windows Registry `Path`, PowerShell/WinGet/Scoop directory scanning, and resolved-target `mpv.com` sibling probing for symlinked MPV installs.
[Release notes](../RELEASE_NOTES_0.2.93.md)

## v0.2.92 (2026-12-23)

**Fast MP3 Radio Startup, Resilient Recording, Right-Click Station Edit, Live Song Cover Art, Double-Click Folder Back & Guided Tour (Discussion #9):**
Added `Mp3Aligner` (MPEG-1/2/2.5 + VBR frame boundary confirmation) and stripped `Accept-Ranges` on endless streams without `Content-Length` so MP3 radio starts promptly like AAC. Hardened live radio recording with immediate relay chunk flushing (`iter_available`, eliminating 64 KiB buffering stalls on 32-64 kbps stations), 30s FFmpeg read timeouts, network/HTTP/live-EOF reconnects, and protected capture tokens. Added right-click on Library/Favorites/My Playlists station cards to open the right-side Details/Edit panel without interrupting playback, optional live radio song album art in Now Playing (keyless iTunes Search via allowlisted proxy with a **Song cover art** toggle in Now Playing Options and seamless station-logo fallback), double-click empty space to navigate up a folder level in Computer Folders, and an accessible skippable 7-step Guided Tour shown once on fresh profiles and replayable anytime from Settings or About.
[Release notes](../RELEASE_NOTES_0.2.92.md)

## v0.2.91 (2026-12-23)

**Computer Recently Added Deduplication & Folder Back Focus Fixes (Issue #10):**
Deduplicated **`Recently added`** music albums and movies across multiple saved folders (preferring online copies over offline roots and refreshing overviews when folders connect or disconnect) and collapsed artist-prefixed album-tag splits (such as `"Artist - Album"` alongside `"Album"` for the same artist) into the fuller album while keeping genuinely distinct editions and different-year remakes separate. Also kept focus off subfolder table rows after mouse, touch, or pen clicks on **Back** in the Computer Folders panel so the returned-to subfolder's **`EQ`** button no longer stays highlighted until you click elsewhere (while preserving keyboard Back row focus and scroll restoration).
[Release notes](../RELEASE_NOTES_0.2.91.md)

## v0.2.90 (2026-12-23)

**Computer Folder Rescan & Year Column Alignment Fixes (Issue #10):**
Preserved manual subfolder collapse overrides (both **Collapse all subfolders** and individual subfolder chevrons) across rescans, forced refreshes, intermediate scan ticks, folder renames, and followed docked-rail folders while **`Always expand subfolders`** is enabled — while still letting **Expand all subfolders** restore automatic expansion for newly discovered subfolders. Also reserved a fixed `84px` song-count column in Computer folder rows so `Year` badges and `+ Year` pills line up along straight vertical edges regardless of single-digit vs multi-digit song counts.
[Release notes](../RELEASE_NOTES_0.2.90.md)

## v0.2.89 (2026-12-22)

**Computer Subfolder Sort Guard & `Custom` Button Hint (Discussion #9):**
Disallowed sibling drag-and-drop and `Alt+ArrowUp` / `Alt+ArrowDown` subfolder reordering while browsing in **`A-Z`** or **`Year`** so an accidental move never switches tabs or overwrites an existing saved **`Custom`** order. Attempting a subfolder reorder in `A-Z` or `Year` suppresses drop insertion indicators and pulses the **`Custom`** sort button twice (with static reduced-motion and forced-colors fallbacks plus a polite status announcement) to guide you to switch to `Custom` first, while keeping folder-to-playlist dragging working cleanly in every sort mode.
[Release notes](../RELEASE_NOTES_0.2.89.md)

## v0.2.88 (2026-12-22)

**MPV EQ/Drag/HEVC Fixes (Issue #10) + Computer Subfolder `Year` & `Custom` Sorting (Discussion #9):**
Kept native MPV video visible alongside the Equalizer modal and `EQ ^` quick-select chevron whenever room permits (shifting EQ overlays clear of the dock and still yielding cleanly on unavoidable overlap or open `<select>` dropdowns), restored the floating video move/drag arrows in the Computer tab even with a docked right rail (releasing rail width and bottom clearance when moved to center or left), and fixed Tuner HEVC/H.265 videos getting stuck on `"Loading ..."` while audio played by making the first-frame safety reveal reachable, allowing `source_aspect` readiness fallback once presenting with a positive clock, and retrying unconfirmed bounds on polls. Also shortened the Computer playlist export button label to **`Export`** and added **`A-Z`**, reversible **`Year`** (auto-detected from track metadata plus clickable inline year overrides), and drag-and-drop / `Alt+Arrow` **`Custom`** sorting for Computer subfolders with synchronized `Play folder` / `Shuffle` order and local profile/backup persistence.
[Release notes](../RELEASE_NOTES_0.2.88.md)

## v0.2.87 (2026-12-20)

**Computer Playlist `.m3u8` Export & Unified Import (Discussion #9) + Optional Browser Video Full Screen (Issue #11):**
Added **`Export .m3u8`** (UTF-8 `#EXTM3U`/`#EXTINF`, server-validated local paths, atomic Downloads write) to Computer playlists and replaced `Import .cue` with a unified **`Import`** button (plus drag-and-drop) accepting `.m3u`, `.m3u8`, and `.cue` files while keeping `.cue` chapter playback intact. Also added an optional **`Video full screen`** setting (`In app` default vs edge-to-edge **`Whole screen`**) in Browser Options (`...`) and Settings so webpage videos in the Browser tab can either stay inside the Browser pane or expand across the entire monitor with clean `Esc`/tab-switch restoration.
[Release notes](../RELEASE_NOTES_0.2.87.md)

## v0.2.86 (2026-12-20)

**Tight Player-Bar Track Title Hitbox (Issue #10):**
Shrink-wrapped the playing track, station, and Browser title hitbox in the bottom player bar (`align-self: flex-start; max-width: 100%`) so hovering or clicking empty bar space to the right of a short title no longer shows a pointer/underline or triggers click-to-locate, while keeping long-title ellipsis truncation, narrow one-row title clearance (at least 42 px beside both Favorites buttons), and non-overlapping 24x24 px song-star targets intact.
[Release notes](../RELEASE_NOTES_0.2.86.md)

## v0.2.85 (2026-12-20)

**Fast Non-Blocking Startup & Hardened Cache Pruning:**
Eliminated multi-minute Windows startup stalls on populated portable cache folders by rewriting disposable cache scanning and deletion around verified directory handles anchored to `state_root` and single-pass `os.scandir()` (zero per-file `Path.resolve()` calls, eliminating hundreds of thousands of antivirus-intercepted handle opens while pinning ancestors against junction/symlink rename races), computing post-prune stats without a redundant second disk walk, binding the HTTP server before pruning, capping pre-WebView2 browser-cache pruning to 1.5 seconds, and moving app-cache pruning to a background daemon thread with cooperative shutdown cancellation.
[Release notes](../RELEASE_NOTES_0.2.85.md)

## v0.2.84 (2026-12-20)

**Single Clean Progress Bar for Media Pack Export (Issue #10):**
Removed the duplicate spinner and progress bar that appeared on the background Settings page while the **Export media pack** modal was open and showing its own live progress indicator. Non-modal operations (**Loading playlists...** and **Importing media pack...**) keep their Settings progress banner, validation and export errors no longer duplicate behind the open modal, programmatic mid-export dialog close transfers progress cleanly without flashing busy on normal completion, and detach/disposal cleanup and focus restoration are hardened.
[Release notes](../RELEASE_NOTES_0.2.84.md)

## v0.2.83 (2026-12-20)

**Hardened MPV Install & Version Probe (Issue #11):**
Fixed false `"mpv version output is invalid."` failures during MPV setup on Windows by passing `--no-config` and case-insensitively stripping `MPV_VERBOSE`/`MPV_LEAK_REPORT`/`MPV_HOME` during `mpv --version` probing, parsing verbose `[cplayer]` prefixes, BOMs, CRLF, leading warnings, and `stderr` fallback (with bounded 64 KiB stream caps), retrying transient Windows antivirus `PermissionError` locks, falling back to verified sibling `mpv.com` when GUI `mpv.exe` returns exit code `0` with empty/unparseable output, preferring sibling `mpv.exe` on Windows `PATH`, and reporting distinct safe error messages for empty output, invalid banners, and nonzero exits.
[Release notes](../RELEASE_NOTES_0.2.83.md)

## v0.2.82 (2026-12-20)

**Balanced Equal-Weight Smart Playlists & Zero-Shift Tuner Tone Knobs (Issue #10):**
Upgraded Smart Playlist mixing so every selected Artist/Band and Genre receives an equal randomized share whenever enough tracks exist (preventing large artist libraries from drowning out smaller genres, with zero duplicates, balanced **Hours** mode, preserved artist-variety separation, and matching live previews). Also fixed unpositioned Tone Knob SVGs spawning a temporary root scrollbar when toggling **Tone knobs** in Tuner so toggling ON/OFF produces `0.000 px` horizontal shift across all viewports while keeping Bass, Treble, and Loudness non-overlapping and accessible.
[Release notes](../RELEASE_NOTES_0.2.82.md)

## v0.2.81 (2026-12-19)

**Steady Tuner Dials & Additive Smart Playlist Mixing (Issue #10 & Discussion #9):**
Eliminated Tuner dial glitches and movement upon selecting media (across the `380 ms` player drawer slide, stacked/capture-only/collapsed player bars, receiver status-line updates, and hidden-list TV selection), keeping both HTML5 and MPV video docks locked inside the Tuner picture slot and all player controls fully interactive. Also updated Smart Playlists so selected **Artists / Bands** and **Genres** combine additively (`OR` union) into a single deduplicated mix while Media Type and Favorites-only continue to scope the pool.
[Release notes](../RELEASE_NOTES_0.2.81.md)

## v0.2.80 (2026-12-19)

**Steady Now Playing Video Layout, Upward Playlist Drag Scroll, Clean Remove `X` & Alphabetical Smart Playlists (Issue #10):**
Stopped the floating video player (Small, Large, or MPV) and player drawer transitions from shifting, resizing, or forcing scrollbars on the wide Now Playing LED/Wiki info card while preserving narrow stacked clearance and short-window card containment. Added smooth upward and downward playlist drag-and-drop auto-scrolling past the sticky header with accurate top-row drop targeting, prevented mouse drag-and-drop from leaving the playlist `X` remove button highlighted (while keeping hover, keyboard `:focus-visible`, `Alt+Arrow` reorder, and multi-select `Delete` intact), and sorted Smart Playlist artist and genre choices alphabetically by default.
[Release notes](../RELEASE_NOTES_0.2.80.md)

## v0.2.79 (2026-12-19)

**Hover-Only Computer Card Favorite Buttons (Issue #10):**
Fixed unstarred Favorite star buttons staying permanently affixed to Computer media cards on Windows systems reporting secondary touch/pen input alongside a mouse. Unstarred Favorite, Folder Rename, and inactive EQ card/row buttons now all stay hidden at rest (passing pointer input through cleanly) and fade in together on hover or keyboard focus, while active favorites, pinned/inherited EQ badges, touch-only usability, forced colors, and reduced motion remain preserved.
[Release notes](../RELEASE_NOTES_0.2.79.md)

## v0.2.78 (2026-12-19)

**Smart Playlist Builder, Custom Table Columns & Smart Resizing, Smooth Player Drawer, Shuffle Badges & Issue #10 Fixes:**
Hid the film `Resume` button while actively watching (HTML5 and MPV) so it appears only after pause/stop/switch, clarified Now Playing controls (`Star song`, `Copy song`) and blocked station-name variants from song starring, and enabled clicking web radio / TV station artwork or title to jump straight to its card in Favorites, My Playlists, or Library. Added live shuffle indicator badges on shuffling subfolder rows and cards, a smooth `380 ms` bottom player-bar drawer slide animation (respecting `prefers-reduced-motion`), customizable Computer table columns with horizontal mouse-wheel scrolling and zero-dead-space smart resizing, and an inline **Smart Playlist** builder for generating randomized local playlists by artists, genres, song count, or hours.
[Release notes](../RELEASE_NOTES_0.2.78.md)

## v0.2.77 (2026-12-19)

**Local Video Picture Adjustments, Non-Click-Through EQ Undo Toast, Smart `#` Sort & Computer Collection Stars (Issue #10 & Discussion #9):**
Enabled **Picture** adjustments (Brightness, Contrast, Saturation, Hue, and all 5 Fit modes) on local Computer videos across both HTML5 and native MPV playback (keeping local per-video tweaks session-only and out of portable profiles). Blocked click-through on EQ pin toasts and added a one-click **`Undo`** button on single and batch EQ pin clears across Computer and Library views, dynamically disabled `#` Track sorting when visible rows have no track numbers, and added synchronized one-click favorite star buttons to Computer Folder, Album, Artist, Genre, Show, Audiobook, and Book-group cards, detail headers, docked Folder/Genre panels, and right-side music folder-tree subfolder rows.
[Release notes](../RELEASE_NOTES_0.2.77.md)

## v0.2.76 (2026-12-18)

**EQ Drop Border Fix, Resizable Auto-Fit Computer Tables, Clear Playlists Strip, Right-Click EQ Clear & Local File Drop Playlists (Issue #10 & Discussion #9):**
Fixed EQ drag-and-drop highlight borders so all four sides render cleanly on top of card artwork and table rows. Eliminated Computer audio table text bleed with content-aware auto-fitting and draggable/double-click/keyboard resizable column headers, made `Favorites` and `+ New playlist` / `+ Playlist` permanently visible and clearly separated, added instant right-click EQ pin clearing across all Computer and Library `EQ` badges and buttons, and enabled dragging local audio/video files from Windows Explorer onto session playlists or anywhere in the app to auto-create and open an ephemeral Computer playlist.
[Release notes](../RELEASE_NOTES_0.2.76.md)

## v0.2.75 (2026-12-18)

**Computer Track Auto-Sort, Click-to-Sort Audio Tables, Early IPTV Pause Fix & Personal Strip (Issue #10 & Discussion #9):**
Music folders and albums now automatically sort audio tracks numerically by disc and track number (`#1..#13`, including tags like `"02"` and `"2/12"`, with matching **Play folder** order), and all Computer audio tables (Album, Folder, docked Folder, Artist, and Genre) now support click-to-sort ascending/descending column headers (`Track`, `Title`, `Artist`, `Album`, `Length`, `Format`) whose queues stay in sync with search and folder expansion. Also fixed the ghost video panel when pausing an unloaded IPTV/video stream (closing the unloaded dock cleanly on HTML5/HLS and MPV and restarting on Play while preserving paused frames once loaded) and visually separated `Favorites` and session playlists into their own accented strip apart from `Music / Videos / Audiobooks` in the Computer tab.
[Release notes](../RELEASE_NOTES_0.2.75.md)

## v0.2.74 (2026-12-18)

**Multi-Select Backup Stream URLs & Drag-and-Drop EQ Pins for IPTV Chips (Discussion #9):**
Upgraded **Stream address... -> Find in playlists** to display up to 20 scrollable matches with checkboxes, cross-search and playlist-refresh selection persistence, live 5-slot cap and duplicate pruning, and one-click **`Add selected (N)`** to fill all 5 backup slots without diving back in. Also extended flicker-free EQ preset drag-and-drop from the player-bar **`EQ ^`** menu onto **IPTV / Radio station cards**, **Favorites category chips**, **personal & browse media-type chips**, and the **Library detail header** with live **`EQ`** badges, click and right-click/`Shift+F10` pin editing or clearing, atomic mixed online/local saves, and immediate playback EQ handoff.
[Release notes](../RELEASE_NOTES_0.2.74.md)

## v0.2.73 (2026-12-18)

**Browse-Grouping EQ Pinning (Authors, Artists & Genres) & Flicker-Free Drag-and-Drop (Issue #10):**
Extended Computer EQ preset pinning and drag-and-drop to **Audiobook Authors**, **Audiobook Genres**, **Music Artists**, and **Music Genres** across cards, detail pages, docked panels, Genre table rows, and Equalizer's searchable **`Stations & Library...`** picker (`Item -> Container -> Author / Artist -> Genre -> Deepest folder -> Ancestor folders -> Section -> Main EQ`). Also eliminated the flashing rejection cursor (circle with a slash) when dragging EQ presets near buttons like `Back` by handling both `dragenter` and `dragover`, shielding non-drop inner buttons during preset drags, closing adjacent header/row drop gaps, and restricting the Book `Media` button to external file drops.
[Release notes](../RELEASE_NOTES_0.2.73.md)

## v0.2.72 (2026-12-18)

**Pin EQ Presets to Audiobooks, Albums, Videos & Folders + Visual EQ Badges & Drag-and-Drop (Discussion #9):**
Added local-device Computer EQ preset pinning with deterministic `Item -> Container -> Deepest folder -> Ancestor folders -> Section -> Main EQ` precedence (strictly excluded from portable transfers and Media Packs, seamlessly handing pinned MPV videos to the EQ-capable player at the current playhead). Added inline **`EQ`** header buttons and visual cue badges on Audiobook, Album, Video, and Folder cards/rows with quick-pick popovers, drag-and-drop pinning straight from the player-bar **`EQ ^`** menu onto books/albums/videos/folders, and searchable **Audiobooks / Videos / Music / Folders** filters inside Equalizer's **`Stations & Library...`** picker.
[Release notes](../RELEASE_NOTES_0.2.72.md)

## v0.2.71 (2026-12-17)

**Floating Video Dock Uniform Sizing & Backdrop Fix (Issue #10) + Persistent Removed Favorites Log (Discussion #9):**
Fixed `Bottom-Left` floating video docking so all 3 positions (**Bottom-Left**, **Bottom-Center**, **Bottom-Right**) keep identical Normal and Large video dimensions without resizing the Library sidebar, and eliminated the dark field behind the floating video by replacing `margin-bottom` cutouts with internal scroll padding and clearing stray backgrounds/shadows. Added a persistent, searchable **Removed** Favorites log (last 100 removed stations with custom logo thumbnails, custom names, original category pills, timestamps, order, EQ, and stream/backup URLs) with one-click **Restore**, **Restore all**, and confirmed **Clear log**.
[Release notes](../RELEASE_NOTES_0.2.71.md)

## v0.2.70 (2026-12-17)

**Fullscreen Freeze Fix (Issue #10) + Right-Click EQ Toggle, Undo Toast Fix, EQ Header Polish & Auto-Dockable Floating Video Panel (Discussion #9):**
Fixed the fullscreen freeze and disappearing video bug by adding native WebView2 `ContainsFullScreenElementChanged` borderless fullscreen and Normal/Maximized window restoration, viewport-sized MPV fullscreen with a clickable 32x32 exit cutout, and app-level fullscreen (`F11`). Added right-click bypass toggling on the main player-bar `EQ` button, raised Undo toasts above open modals and native dialogs, clarified the Equalizer header with a safe **Main EQ / This station** scope switch (never removing favorites) and cleaner `Manual curve` dropdown, and added persisted **Bottom-Right / Bottom-Center / Bottom-Left** auto-docking (click or drag-to-snap) for the floating video panel synced with native MPV bounds.
[Release notes](../RELEASE_NOTES_0.2.70.md)

## v0.2.69 (2026-12-17)

**Media Pack Live Progress Spinner & `Find in your playlists` for Backup Streams (Discussion #9):**
Added a high-contrast animated spinner, indeterminate progress bar, and live elapsed-seconds timer inside the locked **Export Media Pack** dialog (plus matching busy indicators on the Settings status banner for Export, Import, and playlist loading) so large multi-playlist exports clearly show active progress. Also brought the fast **Find in your playlists** live matcher directly into the Favorites detail panel's **Add backup** stream editor with automatic duplicate filtering and one-click backup insertion.
[Release notes](../RELEASE_NOTES_0.2.69.md)

## v0.2.68 (2026-12-16)

**Equalizer De-Esser On-Graph Handle, Vertical Strength Fader & Full Gain Reduction Bar (Discussion #9):**
Replaced the horizontal De-Esser `Freq` and strength sliders with a draggable inverted green triangle crossover handle at the bottom of the EQ frequency graph (`4.0-10.0 kHz`, independent of the top yellow `LP` handle even at identical frequencies) and a matching vertical green-filled **De-Ess** strength fader beside the `16k` band in the 12-column fader rack, leaving a clean bottom strip with live De-Esser status and the full spelled-out **Gain reduction** meter.
[Release notes](../RELEASE_NOTES_0.2.68.md)

## v0.2.67 (2026-12-16)

**Media Pack Placeholders, Locked Export & Checklist Summary (Issue #10) + EQ De-Esser Frequency Map Visual Aid (Discussion #9):**
Expanded Media Pack placeholder coverage so every withheld public-host `http`/`https` Favorite is preserved as a zero-URL `Needs URL` card with its artwork and category intact, locked all Export modal fields while exporting, and replaced technical `withheld addresses` / `promoted backups` summaries with a color-coded green/amber/red checklist. Also added an interactive LR4 **De-Esser** visual aid directly on the Equalizer frequency graph showing the crossover marker, collision-safe pill, shaded high-band influence zone, dashed max-reduction envelope, and live `GR`-synced ducking fill.
[Release notes](../RELEASE_NOTES_0.2.67.md)

## v0.2.66 (2026-12-16)

**Media Pack Export Secret-Guard Hardening (Issue #10):**
Fixed false-positive `Pack contains a private session token.` errors when exporting public multi-playlist IPTV/radio Media Packs with `Include stream links with access tokens` unchecked. Shared host/Shoutcast selector context, prevented benign flags, channel names, shared FAST TV UUIDs/24- and 32-hex IDs, and compressed image bytes from triggering archive-wide blocks, and preserved strict protection against real session-token, signed-URL, credential-pair, and JWT leaks.
[Release notes](../RELEASE_NOTES_0.2.66.md)

## v0.2.65 (2026-12-16)

**Media Pack Placeholder Channels & One-Click Playlist Matcher (Discussion #9):**
Public Media Pack exports now preserve token-protected public-host Favorites (such as Plex `X-Plex-Token` channels) as zero-token `needs_url` placeholders carrying their title, type, custom name, category, sort order, and bundled custom station artwork (with a ZIP-wide credential-leak guard). Imported placeholders appear as red **`Needs URL`** cards in Favorites and open a **Stream URL needed** prompt in the Library detail panel with a live **Find in your playlists** search and one-click **`Use URL`** binding.
[Release notes](../RELEASE_NOTES_0.2.65.md)

## v0.2.64 (2026-12-16)

**Real-Time EQ De-Esser, Media Pack Clarity & Token Opt-In (Discussion #9) + Blank Wikipedia Fix (Issue #10):**
Added a phase- and delay-matched LR4 split-band dynamic **De-Esser** (`0%-100%`, `4.0-10.0 kHz`, live gain-reduction meter, saved per preset and profile) inside the Equalizer to tame audiobook/vocal sibilance without muffling speech. Upgraded **Media Packs** with prominent import/export confirmation cards, withheld channel name reporting, and an opt-in private-transfer checkbox for tokenized stream URLs (such as Plex `X-Plex-Token`) while keeping default exports privacy-safe. Fixed rare blank Wikipedia gaps in Now Playing so empty, failed, or timed-out lookups collapse cleanly to zero height.
[Release notes](../RELEASE_NOTES_0.2.64.md)

## v0.2.63 (2026-12-15)

**Favorites `+ Add URL`, 3-State Shuffle Cycling & Rounded MPV Dock Frame (Discussion #9):**
Added **`+ Add URL`** in the Favorites toolbar to save any orphan `http://` or `https://` IPTV, radio, video, or audio stream directly into Favorites with auto-naming, smart type detection, category assignment, duplicate protection, and full playback/recording/backup support. Upgraded the player-bar Shuffle button to cycle **Current Scope (`Folder`/`Album`/`Artist`/`Playlist`) -> `All` -> `Off`** without restarting playback, and framed docked embedded MPV videos in rounded corners with the app's warm amber accent border via DPI-aware native WinForms region clipping (returning to edge-to-edge `0px` in fullscreen).
[Release notes](../RELEASE_NOTES_0.2.63.md)

## v0.2.62 (2026-12-14)

**Now Playing Options Overhaul & Punchier Audio-Reactive Artwork (Discussion #9):**
Reorganized **Now Playing options** into compact **Background**, **Artwork**, and **Display** sections with a Background On/Off switch (remembering the last active mode), smooth live sliders for Cover strength, Blur (backward-compatible with saved presets), Visualizer strength, and Effect strength, a single non-duplicated **Animated / Static** badge, **`Dynamic`** UI-bleed naming, and concise **Details / Wiki / Surprise me / Wide waveform** toggles. Upgraded **React to audio** with a beat-kick transient tracker so all 22 artwork shaders and Dynamic spillover visibly pulse to music beats while staying flash-safe.
[Release notes](../RELEASE_NOTES_0.2.62.md)

## v0.2.61 (2026-12-14)

**Now Playing Artwork FX v2 - Extreme UI Bleed, One-Touch Cycler, Motion Badges & Glitch Fix (Discussion #9):**
Added three Extreme animated WebGL shaders (`Cyberpunk Glitch`, `Signal Tear`, `CRT Overdrive`) plus a persistent **Spill onto UI** toggle that lets RGB glitch streaks and scanline tears spill organically past the cover across the Now Playing title, LED sound meter, and File Details while keeping every control clickable. Also added one-touch `<` / `>` effect cycling flanking the grouped 22-effect picker, bouncing-ball **Animated** vs. **Static** indicator badges, and vivid Glitch/CRT/VHS tuning.
[Release notes](../RELEASE_NOTES_0.2.61.md)

## v0.2.60 (2026-12-14)

**Now Playing Featured Artwork Visual Distortion (Discussion #9) & FFmpeg/MPV Installer Hardening (Issue #10):**
Apply 19 flash-safe Visualizer Post-FX shaders (`CRT Scanlines`, `Glitch`, `Film Grain`, `VHS Tape`, `Chromatic Aberration`, `Halftone`, `Dither`, `Pixelate`, `ASCII`, `LED Wall`, `Liquid Glass`, `Wave`, `Prism Split`, `Neon Contour`, `Oil Paint`, `Watercolor`, `Holo Foil`, `Stained Glass`, and `Velvet Duotone`) directly to the Now Playing featured artwork via **Now Playing options**, with strength, audio reactivity, reduced-motion static rendering, and zero overhead when `Off`. Also prevents redundant FFmpeg and MPV re-downloads when already installed and preserves existing ready installations and **Prepare library** badges if a download is cancelled.
[Release notes](../RELEASE_NOTES_0.2.60.md)

## v0.2.59 (2026-12-13)

**Downloadable Visualizer Shader Packs (14 Packs, 992 WebGL2 Shaders) & Beat Reactor:**
Install SHA-256-verified MIT-licensed GLSL ES 3.00 shader packs (6.12 MB total
zipped across 14 themed bundles from `aivrar/glsl-studies` /
`gokayfem/glsl-studies`) from **Visualizer -> Scenes -> Get Shader Packs** or
**Settings -> Storage -> Manage Shader Packs**, or add personal `.glsl` shaders
under `WorldMediaWindows-data/shaders/`. Every shader runs with full **Beat
Reactor** timing/surge, aperture pulses, camera/lighting changes, view drift,
zoom punch, Post-FX, Overlays, 3D Models, Clips, Favorites, Shuffle, and Shows.
[Release notes](../RELEASE_NOTES_0.2.59.md)

## v0.2.58 (2026-12-13)

**Simultaneous multi-stream live recording (Issue #10):** Record up to 4 live
IPTV and web radio streams simultaneously. Switching away from a recording
channel restores **Record** for any new stream you open while returning to a
recording stream restores its **Stop** control. A red recording counter in the
header opens an accessible popover with individual **Stop** and **Cancel**
controls (with MPV overlap coordination), collision-safe filenames, per-recording
EQ snapshots, and parallel shutdown finalization.
[Release notes](../RELEASE_NOTES_0.2.58.md)

## v0.2.57 (2026-12-13)

**EQ quick-select & overlap-aware floating menus (Issue #10):** Opening the
bottom-left EQ quick-select chevron (or other non-overlapping floating menus,
popovers, or toasts) now keeps embedded MPV video visible, yielding only when a
floating menu actually intersects `#video-dock` and recovering automatically.

**Gentle logo transition & single-size MPV reveal (Issue #10):** Restored the
gentle logo transition veil when opening or switching local MPV videos,
preserved catalog video dimensions (including rotation), and gated native panel
reveal on MPV output readiness and settled layout so videos open cleanly at one
final size without multi-size jumps.
[Release notes](../RELEASE_NOTES_0.2.57.md)

## v0.2.56 (2026-12-13)

**Reliable MPV minimize/restore (Issue #10):** Switched window state tracking
to WinForms `Form.Resize` on the UI thread so restoring from Minimized to
either Normal or Maximized reliably restores embedded MPV geometry, region
cutout, Z-order, and live video repainting without letting collapsed WebView
measurements overwrite visibility.

**Zero-shift Favorites & Playlist Export toolbar (Issue #10):** Moved export
status text onto a dedicated compact reserved line below the controls with a
stable scrollbar gutter so clicking **Export...** never shifts or wraps the
toolbar buttons.
[Release notes](../RELEASE_NOTES_0.2.56.md)

## v0.2.55 (2026-12-13)

**Flicker-free waveform scrubbing (Issue #10):** Fixed the rewind-hover
rendering condition that lit unplayed right-hand bars when dragging or hovering
behind the playhead, and unified single-playhead drag rendering across both the
bottom player bar and Now Playing wide waveform.

**Edge-to-edge embedded MPV video dock (Issue #10):** Removed the 42 px black
top control strip and video border, synced MPV's actual display aspect ratio
(including anamorphic and rotated clips, resetting cleanly on stop/switch), and
switched the native WinForms panel to a tight DPI-aware corner cutout covering
only the visible controls.
[Release notes](../RELEASE_NOTES_0.2.55.md)

## v0.2.54 (2026-12-13)

**MPV waveform, chapters & fine-grain mouse scrubbing (Issue #10):** Embedded
MPV local videos now display the bottom-bar waveform seekbar and chapter
markers/subtitles across all tabs (including bounded embedded MPV chapter
fallback) and share the same chapter snapping, Shift-to-free-scrub, and
5x/20x vertical precision mouse scrubbing while keeping single-commit seeks.

**Clickable remaining countdown toggle (Discussion #9):** Clicking the
total-time display at the right end of the seekbar toggles between total
duration and remaining countdown (`-MM:SS`), synced across both the bottom
player bar and Now Playing, live-updating while scrubbing, and persisted across
restarts.

**Folder double-click pinning & Favorites selection polish (Issue #10):**
Double-clicking a selected folder, album, artist, or Recently Added card keeps
the right-side panel pinned instead of bouncing back to Recently Added. Renamed
**Clear selection** and **Clear search**, placed **Remove selected (N)** beside
**Clear selection**, and added `Delete`/`Backspace` removal in Favorites. All 6
flagship AAA TRELLIS.2 3D packs (105 models; 27 packs total) are live on
`models3d-packs`.
[Release notes](../RELEASE_NOTES_0.2.54.md)

## v0.2.53 (2026-12-13)

**Built-in Clip Packs, My Clips Folder & VP9 Alpha transparency:** Visualizer
Clip Scenes adds downloadable SHA-256-verified **Built-in** Clip Packs
(**Get Clip Packs**, 12 themed genre bundles with 299 clips from the
`clips-packs` release), a local **My Clips Folder**
(`WorldMediaWindows-data/clips/`), clickable music-type folder pills across
both sources, and real VP9 Alpha transparent `.webm` video overlays over any
live visualizer scene. Five new TRELLIS.2 sculpted AAA 3D model packs (74
models) were also added to `models3d-packs`.

**Safe Favorites/Playlist multi-select & local video scrubbing (Issue #10):**
Favorites and Playlists now display **Remove selected (N)** (including `(1)`),
label whole-playlist removal **Remove playlist** (disabled while tracks are
selected), and keep Ctrl/Shift selection explicit. Local videos support
press-and-hold keyboard Arrow scrubbing (`5 s` steps, `1 s` with Shift) across
both MPV and HTML5 playback, and clicking the MPV seek bar now commits cleanly
once without a 0.5-second jump-back.
[Release notes](../RELEASE_NOTES_0.2.53.md)

## v0.2.52 (2026-12-12)

**MPV across all tabs and EQ fix (Issue #10):** Embedded MPV local video now
renders inside the video dock on every tab that shows video (Now Playing,
Computer, Tuner, Library, Archive, Books, Podcasts, and TV) as well as
fullscreen, while yielding cleanly to the Browser tab's WebView2 surface,
Settings, and overlays. MPV playback no longer raises the **EQ Suspended**
warning (showing calm `Flat`, `Bypassed`, or `Direct` status instead).

**Stable live artwork (Issue #10):** Selecting songs in Computer no longer
causes folder or cover artwork to re-render. Scoped invalidation, retained
mounted blob URLs, and stale-response guards keep artwork steady even when
embedded cover images are edited on disk while the app is running.

**Prepare Library MPV + Computer video Resume buttons (Discussion #9):**
**Prepare library** now includes an **MPV** pill right beside **FFmpeg**
(using the same SHA-256-verified installer and preserving completed
`v0.2.50`/`v0.2.51` checkpoints). Computer video rows and cards with saved
playback progress display a standalone **Resume HH:MM** button, while clicking
the video row starts from `0:00`.
[Release notes](../RELEASE_NOTES_0.2.52.md)

## v0.2.51 (2026-12-11)

**Optional MPV video engine (Discussion #9):** Settings adds an **MPV video
engine** add-on directly under FFmpeg (**Install MPV**, **Cancel**, **Remove**,
portable or user destination). **Use MPV for local videos**
(`settings.useMpvForLocalVideo`) defaults on when MPV is installed and is
kept across restarts and profile backups. Official Windows x86_64 builds are
downloaded with a mandatory SHA-256 check. Local video plays inside the
window with hardware decoding, instant scrubbing, audio and subtitle
switching, resume bookmarks, and double-click fullscreen. Playback falls
back to built-in WebView2/FFmpeg when MPV is off, uninstalled, or the app is
a plain browser.

**Cleaner playlist drag-and-drop (Issue #10):** Reordering tracks inside the
same Computer playlist shows only the horizontal insertion line. Dragging
external tracks or a `.cue` file into a playlist highlights only the inner
track list, with rounded corners.
[Release notes](../RELEASE_NOTES_0.2.51.md)

## v0.2.50 (2026-12-11)

**Immediate multi-select highlight (Issue #10):** Ctrl/Shift-selected rows in
Songs, Favorites, Playlists, Videos, Audiobooks, and Folder trees show their
full selection highlight at once, while the pointer is still on the row. The
highlight no longer waits until the pointer leaves.
[Release notes](../RELEASE_NOTES_0.2.50.md)

## v0.2.49 (2026-12-11)

**Folder tree indentation (Discussion #9):** expanded subfolder tracks and nested
child subfolders shift their entire row contents (star, track number, title, and
icons) inward by a blank left gutter (32 px per level up to 96 px, adapting on a
narrow panel) with a 1 px vertical guide. Length columns stay aligned.

**Accent-highlighted expanded headers (Discussion #9):** expanded subfolder header
rows inherit the active theme's accent highlight across folder label, icon,
chevron, song count, hover, and keyboard focus rings. Collapsed subfolder rows
stay neutral.

**Always expand subfolders toolbar toggle (Discussion #9):** the global **Always
expand subfolders** toggle sits in the top Computer toolbar beside **Shuffle all**
(Music -> Folders only). The per-folder panel keeps **Expand all** / **Collapse
all** beside **Rescan** and **Close**. A five-bar expanded-tree icon replaces the
padlock and lights up in the theme accent when enabled. The setting remains
`settings.computerFoldersExpandLock`.
[Release notes](../RELEASE_NOTES_0.2.49.md)

## v0.2.48 (2026-12-11)

**Playlist reorder (Issue #10):** dragging a single track or a multi-selected block inside a
Computer playlist moves those rows to the drop indicator, including several CUE slices from the
same audio file. A drag that starts outside the playlist still appends.

**Prepare Library progress (Issue #10):** finished steps in `precache_state.json` follow a
`content-v2` digest of the library (saved folder ids plus each item's id, size, and modified
time). An app update or a restart no longer clears them. The digest is cached for the current
index snapshot, so later polls stay fast on a library of 26,000 items or more. An offline drive
or a temporary path from the packaged app does not wipe the checkpoint.

**Playlist multi-select removal (Issue #10):** **Ctrl+Click**, **Meta+Click**, and **Shift+Click**
select cleanly. The **x** on a selected row, **Remove selected (N)** in the header, and
**Delete** or **Backspace** remove every highlighted track. Those keys leave **Rename** and
**Search** alone while you are typing.

**Recently added drops (Issue #10):** album and movie **Recently added** cards, and audiobooks
sorted by **Recently added**, drag onto a playlist pill, **+**, an open playlist, or
**Favorites**. **Favorites** also accepts tracks, a multi-selection, folders, albums, and
artists, and it skips files that are already starred.

**Computer Favorites reorder (Discussion #9):** drag one starred file or a multi-selected group
inside Computer Favorites, or press **Alt+ArrowUp** and **Alt+ArrowDown**. The order is saved in
`settings.computerFavoritesOrder` and kept across reloads and profile backups.

**Cleaner playlist rows and rename (Discussion #9):** rows show a drag grip, the track length
(including a CUE slice), and a compact **x**, with **Alt+ArrowUp** and **Alt+ArrowDown** to
reorder. The playlist title shows a dashed underline when you point at it, and a pencil beside
it opens rename with the name selected. **Enter** commits, **Escape** cancels, and leaving the
field commits without swallowing a click on another playlist pill.
[Release notes](../RELEASE_NOTES_0.2.48.md)

## v0.2.47 (2026-12-11)

**Playlist drop hint (Issue #10):** dragging Computer tracks, a multi-selection, or a folder
inside the app no longer shows **Drop a playlist file (.m3u, .m3u8, .pls, .xspf, .json, .csv or
.cue) to import it into My Playlists**. Drop, drag end, Escape, and leaving the window clear the
banner, including when a playlist pill handles the drop. A file dragged in from outside the app
still shows the hint and still imports.

**Full-height playlist lists (Issue #10):** an open Computer playlist fills the window. The track
list scrolls inside that height instead of collapsing to a single row.

**Computer tab and Music scroll memory (Issue #10):** **Music**, **Videos**, **Audiobooks**,
**Favorites**, and session playlists, and Music's **Folders**, **Albums**, **Artists**, **Genres**,
and **Songs**, each keep their scroll place. The spot does not drift at 100% or 175% display
scaling. A new search starts at the top, and a rescan clamps a saved place that no longer fits.

**Search, rename, and playlist pill contrast (Issue #10):** dragging a track or folder over
**Search** or the playlist rename box no longer writes the drag data into that field. The track
count on an active playlist pill uses the same text color as **Music**, **Videos**, **Audiobooks**,
and **Favorites**. On Studio - Amber & Teal that is `#1a1102` (10.65:1 against the amber pill).
[Release notes](../RELEASE_NOTES_0.2.47.md)

## v0.2.46 (2026-12-10)

**Resumable Prepare Library (Issue #10):** completed steps are saved outside the purgeable cache
and keyed to the library index revision. Cancelling during Waveforms keeps finished **Folders** and
**Artwork** work across retries and restarts, and **Resume** skips that work and continues at
Waveforms. Clearing caches or changing the library invalidates the affected steps. When every step
is already green, Prepare Library runs a fresh scan. Four pills -- **FFmpeg**, **Folders**,
**Artwork**, and **Waveforms** -- stay visible and move from grey to active to green with a
checkmark (red if FFmpeg install fails).

**Inline Folder Tree and Expand Lock (Discussion #9):** a subfolder row's **Expand folder** button
opens nested subfolders and tracks in place, indented with tree guides, so a track can be played
without leaving the folder or losing scroll position. The folder name still drills in. **Expand
all** / **Collapse all** and a remembered **Lock expanded** toggle sit beside **Rescan** and
**Close** whenever a folder has subfolders. While locked, newly opened folders, drilled
subfolders, and rescans start expanded.

**Cue Sheets and Session Playlists (Discussion #9):** `.cue` sheets import in Library (for `http`
and `https` audio, with guidance when the files are local) and in Computer (matched to indexed
local audio, including several tracks in one file). A `+` beside **Favorites** creates a session
playlist that disappears on close unless **Lock** saves it. Tracks, selections, and whole folders,
albums, or artists can be dragged on, and a `.cue` file can be dropped directly.
[Release notes](../RELEASE_NOTES_0.2.46.md)

## v0.2.45 (2026-12-10)

**Show in Computer and a Panel That Stays Put (Issue #6):** while a local file plays, the player
bar's artwork and song title (click, Enter or Space) jump to it in the Computer tab, clearing an
active search; streams and a hidden Computer tab leave both non-interactive. A picture dropped on
the bar's artwork sets the playing saved station's picture. Once you open a folder or tile, the right-hand panel no longer snaps back to the
playing track, **Close** returns to the **Your music** overview, and each Music view remembers its
own open tile and scroll spot.

**Steady Computer Grids at Every Display Scaling (Issue #6):** fixed a 1 px rounding error at
Windows scaling such as 125%, 150%, 175% or 225% that briefly dropped a grid column on the way back
from Now Playing. A change in column count (Now Playing, a window resize, **Large video**) now keeps
the items at the top instead of sliding down the list.
[Release notes](../RELEASE_NOTES_0.2.45.md)

## v0.2.44 (2026-12-09)

**Per-List Scroll Memory and a Steady Now Playing Layout (Issue #6):** every folder, album, artist
and genre song list in the docked right-hand Computer panel now remembers its exact scroll position
(the 200 most recently saved lists, while the app is open) when you switch tiles, close and reopen,
or switch primary tabs, with safe clamping if a list shrinks. Now Playing no longer jumps about
124 px when the Wikipedia card finishes loading some 300-450 ms after the tab opens: its space is
reserved from the start, and it takes none when summaries are off or do not apply.

**Vertical A-Z Index and a Slimmer Right-Hand Panel (Discussion #8):** a slim `#` / `A`-`Z` index
beside alphabetical local Computer views of 24 or more items (Music, Videos and Audiobooks), with
click to jump, drag to scrub with a floating letter badge, a live current letter, grouping that
matches the sort order and Arrow, Home and End keys. The docked panel's minimum width is 40-60 px
narrower, and the grid keeps a 24 px index slot so sorting and searching do not reflow it.
[Release notes](../RELEASE_NOTES_0.2.44.md)

## v0.2.43 (2026-12-09)

**Computer Tab Exact Scroll & Location Preservation Across Tab Switches (Issue #6):** fixed the
jump up the list when switching away from the Computer tab and returning (docked-panel grids such
as Albums, Artists, Genres, Folders and Movies restored your scroll at full width before the side
panel narrowed the column count, so you landed rows above where you left; the saved spot is now
placed again once the panel has docked, in `src/modes/computer.js`). The exact row or tile offset
(`anchorExact`) is now preserved across every Computer grid and table view (Songs, Albums,
Artists, Genres, Folders, Movies, All videos, Shows, Favorites, Audiobooks, Authors and book
chapters) even when no row is focused or the playing track changes while you are away, with safe
clamping if the list shrinks; Back, Escape and keyboard navigation are unchanged.
[Release notes](../RELEASE_NOTES_0.2.43.md)

## v0.2.42 (2026-12-09)

**Higher 3D Model Collection Limits (5,000 Models & 5 MB Manifest):** raised `MAX_MODELS` and
`MODEL3D_PACK_MAX_MODELS` from `2,000` to `5,000` and `MAX_MANIFEST_BYTES` from `2 MB` to `5 MB`,
so all downloadable Built-in 3D Model Packs can be installed alongside the starter models and a
large personal `My 3D Folder` collection without running into the old cap; external network
sources remain capped at 24 per site (`worldmedia_models3d.py`,
`src/visualizer/model3d-search.js`).
**Expanded 21-Pack 3D Model Catalog (2,000 Animated Models on GitHub Releases):** the
`models3d-packs` release grew from 8 packs (233 models) to 21 balanced themed bundles (2,000
verified animated models, ~3.6 GB total, 63-289 MB per pack) covering AAA Sculpted Showcase
(Talking Heads, Heroes, Wildlife/Sea Life, Aircraft), Sculta Classics & Duos/Trios, Toon Kit
Characters, and Creature Kit Animals & Dragons, installable on demand inside **Visualizer -> 3D
Overlays -> Get 3D Packs**; the pack builder gained `###` subcategory parsing and balanced volume
splitting (`scripts/build_model3d_packs.py`).
[Release notes](../RELEASE_NOTES_0.2.42.md)

## v0.2.41 (2026-12-09)

**Consistent First Embedded Cover Art Across All Views (Audiobooks & Local Audio) (Issue #6):**
fixed a bug where audiobooks and local audio files with multiple embedded images showed
picture 2 on grid cards and the player bar while Now Playing showed picture 1 (caused by the
small-tile 1 MB fast path skipping oversized covers and MP3/FLAC/Ogg preferring picture-type 3
over file order); unified MP3 (ID3 APIC), M4A/M4B (MP4 covr), FLAC, and Ogg/Opus extraction to
return deduplicated embedded images strictly in file order (`index 0` always first), shrinking an
oversized picture 0 through FFmpeg instead of falling through to picture 2, with full
image/pixel/symlink validation and offline count caching (`worldmedia_computer_art.py`,
`worldmedia_routes_computer.py`).
**Now Playing Hover-Cycle Arrows for Multi-Image Embedded Artwork:** added `?index=0..31`
support and the `X-WorldMedia-Art-Count` response header on `/api/v1/computer/art/<id>`; when a
playing audiobook or audio track has more than one embedded image, subtle `<` / `>` arrow
buttons and a `1 / N` counter appear on Now Playing cover hover or keyboard focus, cycling
cleanly with wrap-around, request cancellation, synced ambient background, in-memory cache
reuse, and automatic reset to image 1 on track change (`src/lib/artwork.js`,
`src/modes/now-playing.js`, `src/styles/now-playing.css`).
[Release notes](../RELEASE_NOTES_0.2.41.md)

## v0.2.40 (2026-12-08)

**Visualizer 3D Overlays -- Downloadable 3D Model Packs (Built-in Expansion via GitHub Releases):**
added a **Get 3D Packs** drawer inside the Visualizer's 3D Overlays section that connects on
demand to the dedicated `models3d-packs` GitHub release (8 themed bundles totaling 233 animated
models: AAA Sculpted Showcase & Talking Heads, Anime & Club Dancers, Classic Heroes/Glam/Stage,
Fantasy & Dragons, Aliens/Robots/Elementals, Dancing Animals, Monsters/Cryptids/Skeletons, and
Face-to-Face Duos & Trios); streams downloads with a live progress bar, cancel, SHA-256
verification, strict zip/GLB validation, and one-click update/remove into persistent
`WorldMediaWindows-data/models3d-packs/` (survives EXE updates and never touches `My 3D Folder`);
displays the live **`Built-in (N)`** model count on the Built-in pill and clickable **Folders**
filter pills for downloaded Built-in packs + `Starter Built-ins`; and includes reusable
`scripts/build_model3d_packs.py` for generating and publishing future packs
(`worldmedia_models3d_packs.py`, `src/visualizer/model3d-packs-panel.js`,
`src/visualizer/model3d-panel.js`, `src/visualizer/model3d-controller.js`,
`scripts/build_model3d_packs.py`).
**Recursive `My 3D Folder` Subfolders & In-App Folders Filter Bar:** scans
`WorldMediaWindows-data/models3d/` recursively up to 4 levels deep and up to 2,000 `.glb` models
(with per-subfolder `manifest.json` support, space-friendly folder names, and strict
symlink/junction/path-traversal protection), and automatically displays a **Folders** filter pill
bar (`All (N)`, per-folder pills with counts, `Top folder (K)`) that filters both the scrollable
model list and Free-Flow shuffle immediately, with folder badges on rows and Saved/Hidden
persistence up to 240-character paths (`worldmedia_models3d.py`,
`src/visualizer/model3d-search.js`, `src/visualizer/model3d-panel.js`,
`src/visualizer/model3d-controller.js`).
**Universal 3D Rig Expansion (35 live bone families) + Authoring Guide:** expanded the live 3D
rig driver with 13 new audio-reactive bone families covering facial & skull bones
(`eye`/`eyeball`/`pupil`/`iris`, `eyelid`/`lid` including upper/lower `_top`/`_bot`/`lower_`,
`brow`/`eyebrow`, `ear`/`horn`, and `tongue` chains alongside `head` and `jaw`), mechanical &
prop bones (continuous face-on Z-spinners `gear`/`cog`/`disc`/`vinyl`/`turntable`/`propeller`/
`blade`/`spinner`, rolling `wheel` on X, flat-spinning `rotor` on Y, bass-pumping `speaker`/
`woofer`/`cone`/`sub`/`subwoofer` with +Z excursion, and levitating `orb`/`crystal`/`gem`/`rune`/
`shard`/`floater`/`hover` alongside `ring` and `piston`), and organic & creature bones (flowing
multi-strand waves `hair`/`cape`/`ribbon`/`flame`/`fire`/`cloth`/`strand`/`chain`/`banner`,
snapping `claw`/`pincer`/`mandible`, and multi-legged tripod gaits `spider_leg`/`bug_leg`/
`insect_leg`/`mech_leg`/`crawler`/`leg_1_l`... without colliding with humanoid `upper_leg`/
`lower_leg`); added `left_`/`right_` prefix side support (`left_eye`, `right_wing`,
`left_upper_arm`), strict word-boundary matching so unrelated bones (`earring`, `submesh`,
`orbit`, `firearm`, Mixamo `LeftArm`) stay untouched, smooth continuous spinner transitions
across builds/drops/breakdowns/wraps, full compatibility when mixed onto floor-grounded humanoid
dancers, zero per-frame allocations, and the new [3D_RIG_BONE_NAMES.md](../3D_RIG_BONE_NAMES.md)
authoring guide (`src/visualizer/model3d-rig.js`, `docs/3D_RIG_BONE_NAMES.md`).
[Release notes](../RELEASE_NOTES_0.2.40.md)

## v0.2.39 (2026-12-08)

**Visualizer 3D Overlays -- occasional foreground close-up passes (Scale > 100%) & livelier
leg and hip choreography across all 16 dances:** expanded the 3D Overlay Scale slider from
`35%-120%` to `35%-150%` (step `5%`, with clean share-code round-tripping), keeping
`35%-100%` unchanged for a polite background show while settings above `100%` grow resting
size gently (`1 + 0.18 * closeup`) and glide the lead copy from normal depth (~80% of the
time) into occasional brief (~4.6s every ~23s) foreground close-up passes rotating across
face/upper body, mid-section, and kicking feet before sweeping cleanly off-screen with smooth
alpha fade, using near-plane safe depth bounds (`closeupNearestTz`) and portrait/high-FOV
safe exits (`src/lib/visualizer-settings.js`, `src/visualizer/model3d-panel.js`,
`src/visualizer/model3d-renderer.js`); and upgraded lower-body weight shifts, hip
sway/tilt/twist, and alternating knee/ankle articulation across Robot Pop & Lock, Hands-Up
Party, Disco Point, Muzz / Rave, The Floss, Headbang Thrash, Hakken, Club Fist-Pump,
Side-to-Side Groove, plus subtle hip flow on Melbourne Shuffle, Jumpstyle, Running Man, and
Low Squat Kick so all 16 dances stay lively, floor-grounded, free of leg crossing at Wild
energy, and zero-allocation per frame (`src/visualizer/model3d-rig.js`).
[Release notes](../RELEASE_NOTES_0.2.39.md)

## v0.2.38 (2026-12-08)

**Visualizer 3D Overlays -- grounded foot physics, calibrated dance tempo, clean silhouettes
& solid skinned limbs:** added per-performer post-FK floor grounding (`groundRig`) across
single and multi-performer (`g1:`/`g2:`/`g3:`) rigs with unprefixed child-bone inheritance
and zero per-frame allocations (`0` bytes over 400,000 poses) so every dancer's standing foot
stays locked to the floor plane (0 sinking, 0 hovering -- with controlled hops only during
Jumpstyle/drop jumps); recalibrated all 16 routines to natural human tempo with 4-beat kick
cycles, 2-beat rhythmic steps, and silky ease-in-out kick/snap curves bringing peak limb
velocity from `5.68` down to `<= 2.21` radii/beat; eliminated torso clipping in Floss, leg
crossing in Charleston, behind-the-back arms in Can-Can / Robot / Disco Point, and excessive
lateral lean in Side-Kick Flare (`src/visualizer/model3d-rig.js`); and set
`MODEL3D_SKIN_MORPH_SCALE = 0` with uniform scale on actively dancing skinned dancers so
limbs stay 100% crisp and anatomical while static rig mode and unskinned forms still morph
and squash at full strength (`src/visualizer/model3d-renderer.js`).
[Release notes](../RELEASE_NOTES_0.2.38.md)

## v0.2.37 (2026-12-08)

**Visualizer 3D Overlays -- graceful rig choreography, duo/trio prefixes, morph damping &
clearer labels:** added `g1:`/`g2:`/`g3:` (up to 2-digit) colon and underscore performer
prefix support so multi-person custom `.glb` models dance distinct routines simultaneously
(`src/visualizer/model3d-rig.js`); damped vertex morph distortion (`u_morph_scale = 0.15`) on
actively dancing skinned models so limbs stay crisp and anatomical while static rig mode and
unskinned forms keep full morph strength (`src/visualizer/model3d-renderer.js`); upgraded all
16 humanoid dance routines with deliberate beat-synced groove holds, grounded weight shift,
full shoulder/neck/hand/foot articulation, gaze stabilization, anatomical per-joint limits,
35ms/140ms audio impulse smoothing, and choreography-preserving drop/build accents with zero
per-frame heap allocation (`src/visualizer/model3d-rig.js`); and renamed the starred/favorites
pool button from `My 3D Models (0)` to `Saved (0)` while showing the live folder model count
directly on the `My 3D Folder (N)` source pill (`src/visualizer/model3d-panel.js`). **Now
Playing -- custom Wikipedia article override (Discussion #8):** added a subtle `...` menu on
the Now Playing Wikipedia card plus a `Change Wikipedia article...` option in Now Playing
Options (when Wikipedia summary is enabled and media is playing) to paste an English Wikipedia
URL or exact page title to pin the right article for that artist/media topic or reset back to
automatic, persisted in profile settings and backups (`src/lib/wikipedia.js`,
`src/lib/wikipedia-overrides.js`, `src/lib/profile-storage.js`, `src/lib/state.js`,
`worldmedia_runtime.py`, `src/modes/now-playing.js`, `src/modes/now-playing-options.js`,
`src/styles/now-playing.css`).
[Release notes](../RELEASE_NOTES_0.2.37.md)

## v0.2.36 (2026-12-08)

**Waveform seekbar drag-to-end stability & stutter fix (Issue #6):** clamped interactive
waveform/seekbar clicks and drags 1 second short of the end (10% on clips under 10s) across
the bottom player bar waveform, Now Playing wide waveform, and plain range slider; previewed
smoothly during drag with one clean seek on release (eliminating the ~0.5s record-skip
stutter); and held natural `ended` events firing mid-drag so scrubbing near the end never
falls off the cliff into the next file (`src/lib/player-waveform.js`, `src/lib/player.js`,
`src/modes/now-playing.js`). **Visualizer 3D Overlays -- My 3D Folder full shuffle, count,
and scrollable list:** raised local folder capacity to 500 models / 1 MB manifest
(`worldmedia_models3d.py`, `src/visualizer/model3d-search.js`), included every model in
`My 3D Folder` in Free-Flow shuffle instead of slicing off the first 24 before shuffling while
keeping online sources polite at 24 each, displayed all folder models in the scrollable
results list (even in short windows), showed the live folder model count under the source
pills, and clarified the `My 3D Models (0)` tooltip (`src/visualizer/model3d-controller.js`,
`src/visualizer/model3d-panel.js`, `src/visualizer/visualizer.css`).
[Release notes](../RELEASE_NOTES_0.2.36.md)

## v0.2.35 (2026-12-08)

**Audiobook Resume / Bookmark button stability:** moved the conditional **Resume** button to the
right of **+ Bookmark** and bookmark chips on the Computer audiobook detail page, and added a
`startBook` startup guard so clicking **Play** never transiently flashes **Resume** while loading
(`src/modes/computer-browse.js`). **Rename Playlist text field hover cursor:** fixed
`.chip`-styled text inputs (including the Rename Playlist dialog input and 4 sibling text inputs)
inheriting `cursor: pointer`, setting `cursor: text` on enabled chip text fields and
`cursor: default` on disabled chips while keeping `cursor: pointer` on chip buttons, selects,
checkboxes, and radios (`src/styles/library.css`). **Single-folder Local Media rescan thumbnail
stability:** scoped artwork cache invalidation and in-place card/panel updates to the
rescanned/changed folder(s) across Folders, Albums, Movies, open folder pages, and the docked
Music panel so rescanning one folder refreshes only that folder's (and its ancestors') thumbnails
without reloading or flashing untouched audio folder cards (`src/lib/artwork.js`,
`src/lib/computer-library.js`, `src/modes/computer-albums.js`, `src/modes/computer-music-panel.js`,
`src/modes/computer.js`, `src/modes/computer-browse.js`).
[Release notes](../RELEASE_NOTES_0.2.35.md)

## v0.2.34 (2026-12-08)

**Library IPTV & playlist detail panel cleanup (Issue #6):** replaced fake-clickable `.chip`
tags in the right-hand detail panel with compact, non-interactive `.detail-tag` labels
(`cursor: default`, no hover button glow, clean multi-line wrapping, verified contrast, and
`forced-colors` support); deduplicated tags case-insensitively and omitted any tag that
already appears in the detail header (playlist/source badge, country, language, year, license,
or content rating); and omitted empty descriptions and redundant descriptions that only repeat
the source/playlist badge, verbatim title, or separated tag list (eliminating duplicate
`"Entertainment"` lines on IPTV/playlist channels while preserving real descriptions and
Computer file info), tightening `.detail-description` margin and wrapping (`margin: 0;
overflow-wrap: anywhere;`) plus `__contentHidden` defense-in-depth
(`src/modes/library/detail.js`, `src/styles/library.css`).
[Release notes](../RELEASE_NOTES_0.2.34.md)

## v0.2.33 (2026-12-08)

**Computer -> Videos split-folder single-files panel height fix (Issue #6):** fixed enlarging
the floating video dock inflating the top subfolder grid's `padding-bottom` and pushing or
shrinking the single-files panel below it; both panes now keep a steady split height regardless
of video size (Off / Small / Large) while preserving bottom scroll clearance inside the files
table and Artist songs table (`src/styles/computer.css`). **Visualizer 3D Overlays -- 16
selectable rig dances, Hardstyle Mix & independent multi-dancer support:** expanded **Rig
motion** with 16 directly selectable dances (Club Fist-Pump, Robot Pop & Lock, Side-to-Side
Groove, Hands-Up Party, Melbourne Shuffle, Jumpstyle, Hakken, Muzz / Rave, Disco Point, The
Floss, Running Man, Headbang Thrash, Can-Can High-Kick, Side-Kick Flare, Charleston
Swivel-Kick, Low Squat Kick), plus **Live Mix (all 16)** and **Hardstyle Mix (8)** (with
`Shuffle` picking active dances without freezing into `Static`), and added independent
multi-dancer choreography across multi-copy dances (`Twin Orbit`, `Dancing Trio`, `Squadron
Fly-By`, `Kaleido Ring`, `Meteor Rain`) and 2-person custom `.glb` models using performer bone
prefixes (`p1_*` / `p2_*`, `dancer1_*` / `dancer2_*`, `char1_*` / `char2_*` within a single
`<= 32`-bone skin) with anatomical knee caps and verified zero-GC per-frame rig evaluation
(`src/visualizer/model3d-rig.js`, `src/visualizer/model3d-renderer.js`,
`src/visualizer/model3d-panel.js`, `src/visualizer/model3d-controller.js`,
`src/lib/visualizer-settings.js`).
[Release notes](../RELEASE_NOTES_0.2.33.md)

## v0.2.32 (2026-12-07)

**Now Playing custom station artwork & logos rounded corners (Issue #6):** flex-centered `.np-art`
and applied crisp rounded corners (`border-radius: clamp(10px, 1.6cqmin, 22px)`) and a soft
`drop-shadow` directly to custom station pictures (`.np-art-img.is-station-image`) and station
logos (`.np-art.is-logo`, removing the 9% inset padding halo), plus automatic natural aspect
scaling (`data-aspect="wide" | "tall"`) in `src/modes/now-playing.js` so small or non-square
images fill the hero slot cleanly with rounded corners on all four corners and zero cropping
(`src/modes/now-playing.js`, `src/styles/now-playing.css`). **Tuner Web bookmarks & Library
Favorites/History custom station pictures:** updated `.pill-art-img.is-station-image` on Tuner Web
bookmarks (`src/styles/tuner.css`) and `.library-root.is-personal-view .card-thumb img.is-station-image`
in Library Favorites/History (`src/styles/library.css`) so non-square custom station pictures hug
their natural aspect ratio with rounded corners and no letterbox bars.
[Release notes](../RELEASE_NOTES_0.2.32.md)

## v0.2.31 (2026-12-07)

**Visualizer TV / Fullscreen & VJ Stage Controls:** added clean Fullscreen (`F` or double-click),
beat/downbeat-quantized VJ shortcuts (`N`/`P`/`C`/`O`/`X`/`M`/`H`/`S`/`?` + `T` Tap Tempo /
`B` Beat 1), **Hold** (`H`), an on-screen **Cheat Sheet** (`?`), and high-resolution PNG
**Snapshot** (`S`) export that composites 3D overlay blend modes cleanly
(`src/visualizer/vj-controls.js`, `src/visualizer/index.js`). **In-Scene Track Toast:** added a
beat-aware, contrast-verified floating track card inside the Visualizer on track, station, radio
ICY, and Browser audio changes (`src/visualizer/track-toast.js`, `src/visualizer/track-boundary.js`).
**One-Click Shows, Custom Presets & Share Codes:** added 5 built-in Shows (`Chill Ambient`,
`Club Wild`, `Retro VJ`, `3D Showcase`, `Pure Psychedelic`), up to 24 saved custom Shows,
`OME-SHOW-1:` share codes, multi-select **Show Shuffle** pools, **Source Auto-Pick**, and
**Per-Song Signature Look** (`src/visualizer/shows.js`). **The Conductor & Clip Upgrades:** added
coordinated build-up/drop choreography (**The Conductor**: `Off` / `Subtle` / `Full`) with a
combined photosensitivity flash guard, plus **Frame-Diff Neon**, **Silhouette Mask**, **Channel
Surf TV Static**, and downbeat-locked **Bar-Locked Clip Loops** (`src/visualizer/conductor.js`).
**3D Overlays -- Expressive Rigging, Stage Controls & Local 3D Folder:** added WebGL1-safe
32-bone GPU skinning with multi-move beat-synced dance routines (4 rotating humanoid routines +
build/drop/breakdown choreography + expressive winged-skull sweeps/roaring jaw/gyroscope rings +
upright stage framing), bundled rigged **`Built-in`** models (`Cyber Beat-Bot`, `Synth Beat-Skull`),
non-obtrusive **Scale** (`35-120%`, default `75%`), **Placement** (`Lower Stage` default, Corners,
Perimeter, Center), and **Blend** (`Screen` default, Lighten, Normal), plus local **`My 3D Folder`**
browsing via read-only token-authenticated `/api/v1/models3d/*` endpoints
(`src/visualizer/model3d-rig.js`, `worldmedia_models3d.py`, `public/models3d/`). **Beat Reactor &
Visualizer 3-Way Audit Hardening + Beat & Music Controls:** switched to a **Pre-EQ** default visual
tap (with live Pre/Post-EQ toggle), added Browser-tab loopback unsmoothed float FFT and stale-packet
recovery, low-volume byte spectrum compensation (Spectrum overlay & Cymatics), fixed GPU/canvas
overlay energy drive, unified musical transport across Overlays/Clips/3D/FX/VJ/Toast/Shows (15 FPS
crossing latches, credible downbeat lock), single drop ownership and strict flash-budget enforcement,
clean ICY/Browser/gapless track boundaries, and direct **Beat & Music Controls** (Tap Tempo, `/2`,
`x2`, Beat 1, Auto, Reactivity `50%-150%` pre-limiter, Energy Lock, Bluetooth Audio Offset +
`outputLatency`, and live telemetry) (`src/visualizer/reactor.js`,
`src/visualizer/musical-clock.js`, `src/visualizer/music-controls.js`).
[Release notes](../RELEASE_NOTES_0.2.31.md)

## v0.2.30 (2026-12-07)

**Stream URL sidebar quick-play & one-click primary delete (Discussion #8):** added a **`Play`**
button on every backup address row in the Library detail **Stream address...** editor so users can
test or play any backup stream URL directly (including unsaved valid edits) without reordering
saved streams or falling back to Main, with live **`Playing now`** badge support
(`src/modes/library/stream-addresses.js`, `src/lib/player.js`, `src/lib/media-failover.js`,
`src/styles/library.css`); and added a one-click **`Remove`** button beside the **`Main address`**
field that deletes the primary stream URL and automatically promotes the first non-empty backup
into Main (or clears Main cleanly when no backups remain), while keeping **`Restore original`**
available before saving. **Computer tab folder breadcrumbs long-name overflow fix (Issue #6):**
fixed Computer folder breadcrumb pills wrapping to 2-3 lines and bleeding clipped text into the
bottom button padding when folder names are long; breadcrumbs now render as crisp single-line
truncated pills (`24ch` parent crumbs, `36ch` current folder) with full path/name tooltips on
hover, plus defensive `grid-template-columns: minmax(0, 1fr)` on `.computer-card-body`
(`src/styles/computer.css`). **Broken/reconnecting `"Try next"` button accuracy (Issue #6):** hid
`#player-next-broken` (**"Try next"**) whenever no active mode or list has a distinct next playable
item (such as Now Playing without Surprise Me active, Visualizer, Browser, single-item filtered
lists, or Tuner with fewer than 2 stations), and fixed Library `tryNext()` so it resolves the
active item reliably and never loops onto the same broken item (`src/lib/player.js`,
`src/modes/library/index.js`, `src/modes/library/render.js`, `src/modes/tuner.js`,
`src/modes/now-playing-surprise.js`). **Online HLS VOD subtitles & stale caption cleanup
(Issue #6):** fixed online HLS VOD subtitle selection where `English` could remain clickable yet
show no captions by guarding `stream-captions.js` `sync()` against re-entrancy, setting
`hls.subtitleDisplay = true` before assigning `hls.subtitleTrack`, broadening `hlsIndex` matching
(ISO 639-2/639-1 codes, language-name labels, single-track fallback, and SDH WebVTT `captions`
tracks), suppressing stale leftover `TextTrack`s from prior streams on subtitle-free VOD content,
wiring `SUBTITLE_TRACK_LOADED`, and raising `MAX_CHILDREN_PER_ROOT` (`4096` -> `12288`) and
`MAX_REGISTRATIONS` (`8192` -> `24576`) in `worldmedia_media.py` so long VOD HLS movies with video,
audio, and WebVTT subtitles do not hit `HLS_CHILD_LIMIT`.
[Release notes](../RELEASE_NOTES_0.2.30.md)

## v0.2.29 (2026-12-07)

**Computer subtitle activation & embedded MKV ASS/SRT reliability (Issue #6):** fixed embedded
MKV/MP4 subtitle conversion failing and auto-deselecting back to `Off` when subtitle streams
contain legacy non-UTF-8 bytes (such as Windows-1252, CP1251, or CP1250), ASS leading `\N` or
double `\N\N` blank lines, or late non-fatal container errors by adding strict-first conversion
with permissive charset/error fallback, line-level legacy decoding, WebVTT cue blank-line
normalization, and path-redacted failure logging (`worldmedia_computer_subtitles.py`); disabled
`hls.js` native text-track/caption controllers (`renderTextTracksNatively: false`,
`enableWebVTT: false`, `enableCEA708Captions: false`, `enableIMSC1: false`) for converted Computer
HLS video (`HEVC >>> H.264`) so `hls.js` cannot wipe cues or disable external `<track>` subtitles
(`src/lib/computer-play.js`); and guarded `<track>` attachment against spurious `video.textTracks`
`change` events while disabling stale caption tracks from prior online streams
(`src/lib/computer-tracks.js`). **My Playlists default playlist cover artwork (Discussion #8):**
added a **`Cover`** button (click to pick an image or drag-and-drop an image file) and contextual
**`Clear cover`** action right beside `Rename` in **My Playlists** so users can assign one default
cover image to an entire playlist (ideal for dynamic VOD playlists like Pluto VOD whose movie
titles rotate regularly), stored using existing scoped `station-images/` storage
(`playlist-cover:<playlistId>`) with automatic priority (`individual custom image > M3U tvg-logo >
playlist default cover > initials`), live refresh across Library, Favorites, Player Bar, Now
Playing, Tuner, and Visualizer, and automatic cleanup when removing a playlist.
[Release notes](../RELEASE_NOTES_0.2.29.md)

## v0.2.28 (2026-12-07)

**`Prepare library` completed step pills & checkmark fix:** fixed the WebView2/Chromium
`SVGElement` `hidden` attribute bug via `setHiddenAttr` so checkmark icons render crisply inside
green pills, and added green completion pills with checkmarks as each phase finishes (**`FFmpeg
installed`**, **`Folders scanned`**, **`Artwork cached`**, and **`Waveforms built`**) alongside
the active step indicator pill while running. **EQ `Filter slope` inactive visual state:** gated
the bright accent highlight on `[data-eq-slope-group][data-pass-active="true"]` so `12 dB` /
`24 dB` / `Brickwall` stay visually muted/neutral when neither High-Pass nor Low-Pass is engaged,
lighting up gold as soon as either cutoff handle is dragged in while remaining clickable to
pre-select a slope beforehand. **Offline cached thumbnails & external drive unplug detection:**
added offline fallback lookup in `ComputerArt._offline()` across `(large, folder_scope)` ->
`(large, False)` -> `(False, True)` -> `(False, False)` plus sidecar `large -> small` fallback so
thumbnails pre-cached by `Prepare library` serve offline for Folders tiles and detail pages too,
dropped volatile per-rescan `art_ver` from default offline sidecar pointer keys (with legacy
fallback), persisted no-FFmpeg sidecar caches/pointers, updated `ComputerPrecache._art_is_cached()`
to repair missing offline sidecar pointers on re-run, and added lightweight periodic (`8s` when
visible & idle) plus window `focus`/`visibilitychange` availability refreshes on the Computer tab
so unplugging or replugging an external drive updates dynamically in real time. **Library rounded
corners & Folders pop-up font:** restored rounded corners (`var(--radius-sm)`) on Library
personal-view station image cards, updated `.detail-thumb.is-station-image` to hug its natural
aspect ratio so `border-radius: var(--radius)` rounds the visible artwork corners cleanly, and
updated `.computer-folder-path` in the Folders pop-up from monospace (`var(--font-mono)`) to
`inherit` (matching the crisp UI sans-serif font).
[Release notes](../RELEASE_NOTES_0.2.28.md)

## v0.2.27 (2026-12-07)

**In-app update persistence & graceful WebView2 shutdown:** `Restart & install` now awaits
`flushProfileHandoff()` before triggering `/api/v1/updates/apply` so recent EQ/settings changes
(including Brickwall `48 dB/oct` filter slope) are flushed to `profile-preferences.json`, and
`finish_process_shutdown()` gracefully closes the main `pywebview` window (`window.destroy()`,
with a `3.5s` failsafe fallback) so Chromium/WebView2 cleanly commits `localStorage` to
`webview2_data` before exiting and swapping binaries. **Now Playing LED Loudness indicator:**
added matching top and bottom illuminated accent rails and a **`LOUDNESS`** pill on the Now
Playing LED meter whenever Loudness is engaged (manual toggle or Night schedule), with Mute
always taking priority whenever **`MUTED`** is active. **Offline folder relink discoverability:**
the Computer tab `Folders` button highlights missing or moved folders (`Folders (N offline)` /
`Folders (total, N offline)`) with a warning dot and tooltip, and **`Locate...`** inside
`Folders` uses primary styling and a tooltip explaining that pointing a moved folder to its new
path preserves cached artwork, waveforms, bookmarks, notes, and resume positions.
[Release notes](../RELEASE_NOTES_0.2.27.md)

## v0.2.26 (2026-12-07)

**No red `"EQ Suspended"` flash on transitions & pausing:** added a `1200ms` grace-period
debounce on transient `AudioContext` `suspended` states (both native and Browser tab) so track
transitions, pausing, and `resume()` handoffs never flash the main EQ button red, while genuine
hard `'unavailable'` and `'error'` states still surface immediately. **Streamlined bottom-bar EQ
Quick-Select Menu:** removed the redundant bottom footer (`Reset to flat` + `Open Equalizer...`),
moved **`Flat`** into the top-right header pill (disabled and marked active when already flat),
and omitted the duplicate `Flat` row from the built-in list so `Flat` stays one click away even
in custom-only mode. **Single-bar Tuner controls:** consolidated `Shuffle`, `Prev`, `Next`, and
the Browser button into the primary top bar beside `[...]`, eliminating the mostly-empty
full-width second bar whenever no receiver status message is shown. **Streamlined Audiobook
header & `Media` label:** hides `Resume <time>` while actively playing, places it neatly beside
`+ Bookmark` when stopped with saved progress, replaces `Play from start` text with a compact
Play icon button (`title="Play from start"`), and renames `Maps & Art` to **`Media`**
(`Media (N)`) across the Audiobook view, Now Playing, and Book Reader modal. **Verbose
`Prepare library` scan progress & FFmpeg checkmark:** surfaces live folder counts, safe folder
display names, scanned item totals, tag-reading counts, and step pills (`Step 1/3` to `3/3`)
during library preparation, and adds a live **`FFmpeg installed`** checkmark badge in
Settings -> Prepare library.
[Release notes](../RELEASE_NOTES_0.2.26.md)

## v0.2.25 (2026-12-06)

**Self-Updater (`Restart & Install`) Windows swap & relaunch fix:** replaced mutually exclusive
`CREATE_NO_WINDOW | DETACHED_PROCESS` with `CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP` so Windows
PowerShell executes the swap script reliably instead of exiting early, scrubbed PyInstaller
`--onefile` environment variables (`_MEI*`, `_PYI_*`, `PYINSTALLER_*`) in both `Popen(env=...)` and
the PowerShell script before `Start-Process` so the relaunched EXE boots cleanly, added full waits
for the child PID, frozen bootloader parent PID, and any process locking `WorldMediaWindows.exe`,
wrote the helper `.ps1` with UTF-8 BOM (`utf-8-sig`) for PowerShell 5.1 non-ASCII path safety,
added `.update-error.log` error reporting (silently removed on success), cleaned up stale `.new`
files on startup, and verified end-to-end swap and relaunch with real Windows `powershell.exe` for
both `single-exe` and `portable-zip` installs (users upgrading from v0.2.23/v0.2.24 should download
v0.2.25 once manually; starting from v0.2.25 onward, 1-click Restart & Install works end-to-end).
**Bottom-bar Quick EQ Preset Menu & custom-only preset filter:** added a compact quick-select
chevron button right beside the bottom-bar EQ button that opens a portaled preset popover (active
checkmark, quick bypass/flat controls, and instant preset switching without opening the full EQ
dialog) plus a persisted **Hide built-in presets** toggle in both the EQ dialog and the quick menu.
**Audiobook Notes `Clear` button fix:** clicking **Clear** now clears and persists the empty note,
updates the status to `Cleared.`, refocuses the textarea, and keeps the Notes dialog open instead
of closing it. **Live TV Commercial button hover-only & duplicate fullscreen removal:** kept the
video-dock Commercial button hidden until hovering/focusing the video (or tapping on touch) while
remaining visible whenever Commercial ducking is active, and hid the redundant greyed-out native
`<video>` fullscreen button (`::-webkit-media-controls-fullscreen-button`) so only the working dock
fullscreen button is shown.
[Release notes](../RELEASE_NOTES_0.2.25.md)

## v0.2.24 (2026-12-06)

**Live Browser seekbar & timestamps:** connected the bottom player bar seekbar, elapsed time, and
duration directly to Browser-tab playback (YouTube, Vimeo, SoundCloud, Tubi, and HTML5
`<video>`/`<audio>`) with smooth live scrubbing, arrow-key seeking, background polling across tabs,
and automatic `LIVE` badge handling for live streams. **Brickwall EQ High-Pass & Low-Pass filters
(`12 / 24 / 48 dB/oct`):** added a Filter slope selector (`12 dB`, `24 dB`, `Brickwall` 48 dB/oct)
backed by 4 cascaded 8th-order Butterworth Web Audio stages for razor-sharp static hiss and
low-rumble removal with a flat passband, plotted live on the EQ graph, saved with custom presets
and station EQ, and synced to the Browser tab. **EQ & modal polish:** prevented accidental modal
closure when dragging text or sliders from inside a dialog out onto the backdrop (EQ, Settings,
Song Log, Book Reader, Browser panel), greyed out no-op EQ buttons (`Reset to flat`, `Save new
preset`, built-in `Rename`/`Delete`) with crisp disabled styling, suppressed Edge autofill popups
on the main app WebView2 (`IsGeneralAutofillEnabled = False`) with `autocomplete="off"` on app
inputs, and fixed low-contrast `<option disabled>` text (such as `Manual curve`) on Studio (Amber
& Teal) and all themes. **At-a-glance Shuffle scope visibility:** added active highlights on
`Shuffle all` and Folder / Album / Artist / Favorites `Shuffle` buttons, a compact scope badge and
rich tooltips on the bottom player bar's Shuffle button, and live scope labels on Now Playing's
shuffle badge. **Visualizer Settings overhaul & faster bar cadences:** fixed `Play` and `Next` in
Clip Scenes and 3D Overlays (skipping stuck loads, clearing retry backoffs, live loading/error
status while a clip is active, PeerTube progressive MP4 fallback for `downloadEnabled: false`,
Wikimedia 3D `?utm_source` URLs, local `.glb`/`.stl` re-open after Hide, live Brightness dimming
on 3D Overlays, hiding the settings panel while the photosensitivity notice is declined, and
Picture Quality summary / external settings sync), added **`2 bars`** and **`4 bars`** to every
Visualizer bar selector (`Scene Shuffle`, `Clip Scenes`, `3D Overlays`, `Effects`) with scaled
dwell floors and 2-bar phrase snapping, and added a dedicated **`Change overlays`** bar dropdown
(`With the scene`, `Every 2, 4, 8, 16, 32 bars`).
[Release notes](../RELEASE_NOTES_0.2.24.md)

## v0.2.23 (2026-12-06)

**1-click in-app self-updater (`Settings -> About -> Check for updates`):** detects both
single-file EXE (`WorldMediaWindows.exe`) and portable ZIP installs, downloads directly from
official GitHub Releases over HTTPS with live progress and Cancel, verifies the exact
`SHA256SUMS.txt` digest plus PE/ZIP safety checks, and performs an atomic `.bak`-protected swap
+ auto-relaunch while leaving `WorldMediaWindows-data/` completely untouched. **Draggable
High-Pass & Low-Pass filters on the EQ graph:** added left (`20-600 Hz` High-Pass / Low-Cut)
and right (`1-20 kHz` Low-Pass / High-Cut) draggable vertical cutoff handles with gold top
thumbs, shaded cut regions, and live frequency readout pills directly on the Equalizer's
frequency-response graph, backed by exact 2nd-order Butterworth Web Audio biquad filters
(bit-transparent when Off or bypassed), synced to Browser-tab EQ, with keyboard/wheel/double-click
reset support and automatic saving in custom presets and per-station EQ curves. **Eliminated local
music artwork re-rendering & flicker:** upgraded the Computer artwork memory cache to 2,000
persistent reusable object URLs (including folder covers), painted cached covers synchronously on
mount with zero blank/initials flicker, and preserved mounted main-screen and right-rail DOM cards
across artist/subfolder selections and loudness/probe metadata updates. **Fixed Now Playing
`Stream Details` overflow on Large video:** bounded `.np-info` cleanly with internal vertical
scrolling and compact Large-video spacing/meter sizing so `Stream Details` never spills past the
bottom of the rounded card frame at any window or video size. **CI test stability:** stabilized
`test_oldest_used_trim_and_protect_open_file` in `tests_python/test_computer_convert.py` with
explicit monotonic timestamps to prevent NTFS same-millisecond mtime tie flakes.
[Release notes](../RELEASE_NOTES_0.2.23.md)

## v0.2.22 (2026-12-06)

**Glitch-free bottom bar & full-width waveform on track switches (`<` / `>`):** separated
seekability from metadata-load readiness in `src/modes/now-playing.js` so switching between
finite/on-demand items (Computer files, audiobooks, podcasts, and videos) keeps `.np-wide-waveform`
visible and `#app[data-wide-waveform="true"]` steady across the switch instead of collapsing for
50-300 ms and briefly popping the mini seekbar back into the bottom player bar. Fixed a CSS
specificity collision in `src/styles/wide-waveform.css` where the wide-waveform player-bar grid
override interfered with `#player-bar[data-measuring]` and `[data-fit="stack"]`, preventing
spurious `data-fit` layout jumps during track-switch re-measurement. Switching to live Radio/TV
streams or stopping playback continues to hide the wide waveform immediately.
[Release notes](../RELEASE_NOTES_0.2.22.md)

## v0.2.21 (2026-12-06)

**Animated live codec badge on Now Playing:** replaced the `"Playing a converted copy"` label, `?`
cursor, and verbose tooltip with a sleek theme-tinted codec pill (`DTS >>> AAC`, `AC-3 >>> AAC`,
`HEVC >>> H.264`, `ALAC >>> FLAC`) displaying live source-to-target conversion telemetry with
softly pulsing/flowing chevrons that pause when playback is paused and honor reduced motion.
**Chapter hover card layering & steady full-width waveform:** `.waveform-hover-card` is now
portaled to `document.body` (`position: fixed; z-index: 260`) so chapter cards always render in
front of `#video-dock`, while `#video-dock` sits above `.np-wide-waveform` so the full-width
seekbar stays 100% steady full-width and never resizes when video opens or changes size. **5x-10x
faster secondary audio track switching on local MKV/videos:** added a bounded LRU `ffprobe`
metadata cache (215 ms -> ~2 ms on switch), zero-copy hardlinked donor TS segment remuxing
(`-c:v copy` video + audio-only AAC transcode for ~0.6-0.8 s switches on watched/buffered segments
instead of 4-8 s), immediate first-segment publish for clean MKV/MP4 containers, and
`-preset superfast` for software `libx264`. **One-touch `Prepare library` setup button:** added in
**Settings -> Storage** to install FFmpeg (if needed), scan saved Computer folders, and gently
pre-cache uncached embedded artwork thumbnails and audio waveforms in the background with live
phase progress, O(1) skip of already-cached files, offline-drive skip, `Save caches` guard, and
instant Cancel. **Tuner transition fix:** switching from a local video to a Web Radio station or
Web bookmark on Tuner clears the video reservation cleanly without briefly flashing incoming radio
artwork inside the outgoing video placeholder box.
[Release notes](../RELEASE_NOTES_0.2.21.md)

## v0.2.20 (2026-12-06)

**Now Playing full-width waveform & floating chapter hover card:** a new **Full-width waveform**
toggle in **Now Playing -> Options** docks a high-resolution (up to 360 bars) seekbar across the
bottom of Now Playing for seekable media, hides automatically on live Radio/TV streams, hides the
duplicate mini waveform in the bottom player bar (`#app[data-wide-waveform="true"]`), and works
even when the bottom player bar is collapsed. Hovering either the wide waveform or the bottom
player bar waveform shows a floating **Chapter Hover Card** with chapter number, title, time range,
duration, and diamond/tick chapter markers with gentle snapping on audiobooks, chaptered MKVs, and
podcasts (or a compact timestamp pill on non-chaptered tracks). A new **Show Surprise me** toggle
in **Now Playing -> Options** (OFF by default) keeps the bottom of Now Playing clean until opted
in. **Targeted Computer rescans:** the toolbar **Rescan** button is now context-aware (`Rescan
folder`, `Rescan audiobooks`, `Rescan videos`, `Rescan music`, or `Rescan all`), every saved folder
row in **Folders (N)** has a per-folder **Rescan** button alongside a **Rescan all folders** header
action, and five causes of unexpected full rescans when visiting Computer / Music were fixed.
**Consistent rounded artwork corners:** non-square audiobook covers and movie posters across Now
Playing, Tuner, the player bar, Computer, and Library now hug their natural aspect ratio with
uniform rounded corners and zero cropping. (Also rolls up v0.2.19's dynamic online playlists,
upgraded Subtitles & Audio track popovers, auto-scrolling player-bar errors, single-book Audiobook
shortcut, Music overview cleanup, and `"Playing a converted copy"` tooltip into the public GitHub
Release.)
[Release notes](../RELEASE_NOTES_0.2.20.md)

## v0.2.19 (2026-12-06)

**Dynamic online playlists:** pasting a GitHub `/blob/`, `/raw/`, or Gist playlist link into
**Library -> My Playlists -> Add link** automatically converts it to its raw URL and saves a
live-refreshable M3U/PLS/XSPF subscription (`source_url`, `refresh_mode`, `refreshed_at`) with a
status bar, one-click **Refresh**, and **Auto-refresh** schedule (`On launch`, `Every 6h`,
`Daily`, or `Manual`). Smart in-place refresh matches items across rotating query tokens (such as
`?jwt=...`), `tvg-id`, and title/group so stable item IDs and saved **Favorites** (custom names,
categories, EQ curves, and backup streams) stay intact while stream URLs update automatically, and
failed fetches keep existing items intact. **Subtitles & Audio track popovers** now sit 8 px above
the player bar border with taller/wider menus (`#player-audio-menu` up to `440px`), `1.` / `2.` /
`3.` audio numbering, subtle row dividers, and deduplicated `Track N:` prefixes. Long player-bar
capture/error messages show a full tooltip and auto-scroll horizontally when truncated (pausing on
hover and respecting reduced motion). Single-book **Audiobooks** folders jump straight to the
Book/Chapters page, the duplicate `Shuffle all` button was removed from Computer -> Music `Your
music`, and **Now Playing** gained an explanatory `"Playing a converted copy"` tooltip.
[Release notes](../RELEASE_NOTES_0.2.19.md)

## v0.2.18 (2026-12-06)

**Faster staggered backup-stream failover:** user backup streams (`addresses.ordered`) now launch in a
staggered parallel race (3 s head start for the primary stream, then backup 1 joins in parallel, then
backup 2 after another 3 s up to 3 concurrent attempts; immediate failures advance with zero delay;
first healthy stream wins and cleanly aborts/expires losing relays), and post-connect startup handover
takes 8 s instead of 30 s when a primary stream stalls after answering its manifest. The player bar
**Picture** button now mirrors **EQ** with a live stacked `Picture` + `Default` / `Active` readout and
accent highlight, and shrinking `:active` transforms were removed from player bar buttons and hovered
cards/pinned tiles to eliminate the 1-2 px dead click rim.
[Release notes](../RELEASE_NOTES_0.2.18.md)

## v0.2.17 (2026-12-06)

**Computer artwork** (direct `poster.jpg`/`folder.jpg`/`cover.jpg` sidecars and embedded audio covers)
is now cached on disk, so repeat visits load instantly and disconnected drives keep showing their
cached thumbnails while playback stays blocked. The **online artwork cache** grew to 4,096 entries
with 7-day freshness, local track **waveforms** are cached across restarts, and the **Picture** panel
now opens right beside the video on wide and ultrawide monitors. Screenshots, animated demos and
Wiki pages were refreshed. All caches honor **Settings -> Storage -> Save caches**.
[Release notes](../RELEASE_NOTES_0.2.17.md)

![v0.2.17 and v0.2.16 highlights: 3D Overlays, Clip Scenes, cached Computer covers, and the Picture panel beside the video](<../../screenshots/v0.2.17/wiki-release-v0217-collage.png>)

## v0.2.16 (2026-12-05)

**Visualizer Clip Scenes (VJ mode):** mix or blend real video clips from Internet Archive, NASA,
Wikimedia Commons, PeerTube and optionally your Computer library with Visualizer scenes, with 8 layer
blend modes, 6 stylized looks, 3 framings and a `My Clips` list. **Visualizer 3D overlays:** native
WebGL, no external dependencies, with 6 built-in forms (including `Live Album Art 3D`), `.glb`/`.stl`
search and local loading, 11 GPU shader looks, 17 tempo-driven motions and 6 audio-reactive morphs.
**Regular overlays** gain cinematic `Motion` modes and a sub-bass thump. **Local videos** open behind
the breathing-globe loading veil at 16:9, **Now Playing** is vertically centered beside the cover, and
a full audit brought stability fixes.
[Release notes](../RELEASE_NOTES_0.2.16.md)

## v0.2.15 (2026-12-05)

**Flash-free IPTV transitions:** remote/live video starts and mid-playback HLS/DASH recoveries confirm
steady advancing video frames before lifting the switching veil, and reveal is blocked while `hls.js`
recovery is in flight; local videos, user-paused starts and backup-failover-confirmed streams still lift
immediately. **Computer Folders search fixed:** Folders, Albums, Artists and Genres share one fast cached
search (parent-path labels on folder results), with clickable **Also in:** pills to jump to matches in
other views while keeping your query.
[Release notes](../RELEASE_NOTES_0.2.15.md)

## v0.2.14

**Cleaner IPTV switches:** the switching veil stays closed through paused HLS startup buffering and the
failover confirmation window, lifting only on real playback; media re-attach and DASH retries fade into
the veil (`Recovering...`) instead of flashing black. **Now Playing:** `.np-info` is bounded to the
viewport so Wikipedia scrolls inside its box with no outer scrollbar, and the **Surprise me** bar shows
only its switch while off. **Commercial button:** a distinctive retro TV icon, gently visible on live TV
without hovering, with a filled accent badge when active (forced-colors aware).
[Release notes](../RELEASE_NOTES_0.2.14.md)

## v0.2.13

**Tuner zero autoplay:** changing bands, country, media source or refreshing lists never starts or
hijacks playback (`tuneAfterLoad` and `tuneChosenList` removed); playback starts only from explicit
actions, and pending dial turns survive list refreshes. **IPTV and live stream loading cues:** a
breathing-logo video veil with a `Loading <channel>...` caption (after 250 ms, and opening the dock
immediately on the first IPTV tune), plus a spinning ring and `Loading...` prefix in the bottom player
bar, with `prefers-reduced-motion` support.
[Release notes](../RELEASE_NOTES_0.2.13.md)

## v0.2.12

**Visualizer Overlays and Effects** overhaul: 8 new GPU shader overlays (Rose Window, Guilloche, Neon
Wire, Phyllotaxis, Poincare Lace, Prism Veil, Liquid Ribbons, Moire Lens), 2 new flash-safe post-FX
(Chroma Ghost, Tempo Ripple), Normal / Wild shuffle for both, standalone favorites, tempo-coupled FX
clock and safe parameter creep. The **Computer tab** gets a stride-snapped docked right rail with
anchored bottom video. IPTV gets smooth channel transitions, dock fullscreen and a **Commercial**
button. Also: one shared mousewheel direction for all rotary knobs (Tuner tone knobs and Equalizer knobs match the big Tuner dial), Picture popover, Equalizer Bypass, Audiobook Shuffle leaks,
Now Playing fade, and Media Pack export URL filtering with withheld-reason counts.
[Release notes](../RELEASE_NOTES_0.2.12.md)

## v0.2.11

**Visualizer Trip Machine** overhaul: Menger Citadel speeding-blur fix, deeper curated fractal dives
with per-cycle rotation and palette travel, tempo-locked parameter creep, luminance-neutral color
dance, gentle view sway, and upgraded DIFS Tunnel, Buddhabrot Lab and built-in `own/` fractals.
Media Pack export no longer withholds public IPTV, radio and CDN URLs falsely, counts local-file
favorites left out, and keeps PNG transparency when compacting images. Also: Audiobook Maps & Art
Fit zoom, Audiobook Notes resize-handle dismissal, and unique names for duplicate custom EQ presets.
[Release notes](../RELEASE_NOTES_0.2.11.md)

## v0.2.10

Media Pack export update: public radio, IPTV and FAST-TV stream addresses are kept instead of
being falsely withheld (Pluto, Samsung, DistroTV and other channel-ID URLs and their logos), while
credentials, tokens, Xtream subscriber paths and private hosts stay blocked. Images are budgeted
and compacted to fit the 32 MiB pack cap on a low-CPU, deduplicated path, and the export summary
shows included counts. Also: Computer folder row button order and focus restore, and Visualizer
silence tempo easing.
[Release notes](../RELEASE_NOTES_0.2.10.md)

## v0.2.9

Major **Visualizer Beat Reactor & Musical Choreography** overhaul, **Audiobook Companion Maps &
Art Reader**, **Audiobook Notes**, custom non-destructive **Folder Display Names**, auto-skipped
single empty root folders, and an **Issue #6** fix pass (fast keyframe MKV thumbnails, Movies
side-panel scroll, embedded `.m4b` covers, uncropped Now Playing posters, Tuner `Titles: File name`,
and public IPTV Media Pack export fixes).
[Release notes](../RELEASE_NOTES_0.2.9.md)

## v0.2.8

Major **Audiobooks**, **Computer**, **Videos**, **Now Playing**, and **Favorites**
update addressing Discussion #8 and Issue #6: added the **`AUDIOBOOK`** badge and
full uncropped book covers on Now Playing, embedded `.m4b` cover art priority over
loose folder images (while keeping exact-stem sidecars), Book page and Now Playing
**Resume** + manual timestamp **Bookmarks** (with Undo and profile backup),
**Books / Authors / Genres / Folders** views and book sorting, standalone `.m4b`
series/author folder grouping fix, waveform **chapter markers**, **bookmark dots**,
and magnetic **snap-to-chapter** (hold Shift to scrub freely), floating
**`Folders (N)`** popover on Computer, **`Titles: Metadata` / `Titles: File name`**
video title toggle, Issue #6 scroll/thumbnail/details preservation for large Movies
grids, and Favorites card `New category...` popover placement & spacing polish.
[Release notes](../RELEASE_NOTES_0.2.8.md) -
[Verification record](../RELEASE_RECORD_0.2.8.md)

## v0.2.7

Major polish pass across **Computer**, **Now Playing**, **Tuner**, and **IPTV
HLS playback**: upgraded the Computer floating drawer into a **full-height
floating side sheet** (15–20+ songs visible, zero grid reflow/redraw, smart
opposite-side docking, beside floating video, `240ms` video dock fade-out),
added **scoped folder/subfolder rescan**, **auto-rescan on deleted local
files**, an in-panel **Rescan** button, **Shuffle all**, and a live player-bar
**Shuffle** toggle/indicator + Now Playing badge; redesigned **Now Playing**
with **Surprise Me** on the bottom, an out-of-the-way top-right **`⋯` options
popover** unifying Cover / Visualizer / Cover + Visualizer / Off backdrops,
lush cover visibility over an 84% text plate, Show/Hide **File / stream
details** and **About (Wikipedia)** toggles, and the shared live **Visualizer**
backdrop; overhauled **Tuner** into a clean single-row hi-fi receiver (`⋯` View
popover, segmented pill bands, inset receiver strip with Shuffle/Next/Open,
borderless preset bank, station-first dial readout); and fixed **Issue #6**'s
half-open IPTV HLS `Loading...` stall with bounded auto-resume.
[Release notes](../RELEASE_NOTES_0.2.7.md) ·
[Verification record](../RELEASE_RECORD_0.2.7.md)

## v0.2.6

Two quick precision & layout fixes from Issue #6 and Discussion #8: eliminated
the **waveform seekbar** ~5 s click dead-zone near the playhead with exact
pointer-capture scrubbing (zero double-seek on mouse or touch, guaranteed
release on capture loss, and preserved keyboard arrow focus), and moved the
floating **Computer** panel's **Back** and **Close** buttons down into the
right side of the hero row alongside **Play folder / Shuffle** (reclaiming
~44 px of vertical space for songs, with clean narrow-window wrapping and
preserved Back-button focus during live library refreshes).
[Release notes](../RELEASE_NOTES_0.2.6.md) ·
[Verification record](../RELEASE_RECORD_0.2.6.md)

## v0.2.5

Five community workflow & polish upgrades from Discussion #8: hardened
**Export Media Pack** (pre-filled pack name, inline red validation, dialog stays
open during export and on errors, exact portable `downloads\` path with
highlighted **Open folder** button, `2,000`-member cap, per-image budget and
unreadable-image skipping), converted the **Computer** tab music drawer into a
**floating low horizontal overlay panel** that never reflows grid columns or
re-renders folder artwork and persists across tab switches to Now Playing and
back, added **playlist badges and optional manual notes** beside backup stream
addresses, added **real-time stream failover status** across the player bar,
Library detail panel, and active card, and stabilized the **Subtitles** button
slot during IPTV channel switches.
[Release notes](../RELEASE_NOTES_0.2.5.md) ·
[Verification record](../RELEASE_RECORD_0.2.5.md)

## v0.2.4

**Infinite Flow & Sacred Filigree Visualizer Expansion Pack (+24 new visuals)**
plus **2 community playlist fixes** and the new `packs/` community contributor
hub: added **12 new original lazy-loaded scenes** (48 palettes across
raymarched carved temples, liquid-chrome canyons, circle-inversion maelstroms,
and unbroken multi-scale curl currents — `Filigree Cathedral`, `Mercury Canyon`,
`Spiral Sanctum`, `Obsidian Cloister`, `Luminous Aqueduct`, `Celestial Vault`,
`Inversion Maelstrom`, `Filigree Vortex`, `Silk Eddies`, `Arabesque Infinity`,
`Mobius Scrollwork`, and `Chrono Tapestry`), **6 new Infinite-Flow Post-FX**,
and **6 new Sacred-Filigree Overlays** (bringing Visualizer totals to **139
scenes, 57 Post-FX, and 47 overlays**, GPU-verified in WebGL1 & WebGL2 across
`16:9`, `2.4:1`, and `32:9` with contiguous-frame spatial luminance reversal
checks). Fixed M3U/M3U8 exports so `#WORLDMEDIA-BACKUP:` and optional tags
precede `#EXTINF:-1` (keeping `#EXTINF` and stream URLs strictly adjacent for
third-party players while keeping backwards-compatible imports), and unified
custom short playlist names across **Tuner**, the player bar, and **Now
Playing**.
[Release notes](../RELEASE_NOTES_0.2.4.md) ·
[Verification record](../RELEASE_RECORD_0.2.4.md)

## v0.2.3

Added additive **Export & Import Media Packs** in **Settings → Data** so users
and community contributors can share curated playlists, favorites, categories,
custom names, and station artwork (`PNG`, `JPEG`, `WebP`, `GIF`) as clean `.zip`
packs (`pack.json`, `playlists/*.m3u8`, `images/*`) with automatic credential
and private-address scrubbing and non-destructive additive merging on import.
Also fixed **4 community-reported UI issues**: eliminated windowed **Tuner**
dial/chip jitter and transient overlap when toggling the 3 tone knobs, fixed the
dark right-edge strip behind the floating `.video-dock` by capping width from
intrinsic aspect ratio, upgraded waveform seekbar arrow keys to **5-second**
steps (`Shift` = **1-second**) with exact fractional precision, and switched the
disabled **Stopping...** recording button from `not-allowed` to `default`
cursor.
[Release notes](../RELEASE_NOTES_0.2.3.md) ·
[Verification record](../RELEASE_RECORD_0.2.3.md)

## v0.2.2

Massive **+48 Visualizer Expansion Pack** and **6 community UX upgrades**:
added **24 new original lazy-loaded scenes** (96 curated palettes across deep
fractals, hypnotic optical voyages, and cosmic bioluminescence — all built in
linear light and GPU-verified on WebGL1 & WebGL2), **12 new native Post-FX**
(`Beat Hue Wave`, `Prism Split`, `Kaleido Spin`, `Hyperbolic Warp`, `Oil Slick`,
`Spiral Echo`, `Crystal Facets`, `Liquid Glass`, `Neon Contour`, `Fractal
Mirror`, `Starburst Glint`, `Velvet Duotone`), and **12 new native overlays**
(bringing Visualizer totals to **127 scenes, 51 Post-FX, and 41 overlays**).
Added **Loudness / Night Mode** dynamic-range leveling across IPTV, Radio, and
local audio with a permanent quick-toggle icon next to Mute and optional
overnight schedule in **Settings**, custom short display names & card source
badges for imported **My Playlists** (with prompt on import, Rename anytime,
and duplicate/reserved-name collision checks), first-pass **EQ** station
filters, smooth continuous center-detent **EQ** Q & Preamp knobs, a centered
horizontal `•••` visualizer toggle in **Now Playing**, and a default cursor
while saving recordings.
[Release notes](../RELEASE_NOTES_0.2.2.md) ·
[Verification record](../RELEASE_RECORD_0.2.2.md)

## v0.2.1

Musical-responsiveness upgrade for the **Visualizer**, **Studio Equalizer**
overhaul, **16-style LED sound meter**, four new multi-tone dark themes, and
community-requested UI polish: enabled Visualizer tone tracking, gentle
tempo-scaled animation speed (`0.78×–1.25×` inside flash-safety limits),
>150 BPM slow-drift ceiling fix, `locked` vs `organic` rhythm differentiation
for fast techno vs fast rock, mood-weighted overlays, excitement-scaled FX
within user budgets, faster `calm ↔ energetic` transitions, and ±6% live-rock
tempo tolerance; redesigned the 10-band **Equalizer** with dual-axis tactile
rotary knobs and Advanced auto-scroll; added **16 distinct LED meter styles**
with click-to-cycle on the bottom player bar and a toggleable **Now Playing**
meter stylizer; added **Synthwave**, **Sunset**, **Nordic**, and **Studio**
themes; fixed Tuner per-dial hover glow, Library/Favorites `Lists` toggle,
zero-shift Now Playing `MUTED` badge, icon-only Shutdown button, and About
update reminder.
[Release notes](../RELEASE_NOTES_0.2.1.md) ·
[Verification record](../RELEASE_RECORD_0.2.1.md)

## v0.2.0

Major architecture, startup-speed, packaging, and UI polish milestone: modularized
monolithic playback and backend files (`src/lib/player.js` split into focused
single-owner controllers, `worldmedia_server.py` split into 4 domain route
modules, and all 7 Browser WebView2 scripts extracted from `worldmedia_browser.py`
into standalone testable `.js` files); cut the initial frontend JS bundle in half
with on-demand lazy loading for **Tuner**, **Computer**, **Browser**, **Now Playing**,
**About**, **Settings**, and **Song Log**; eliminated 4 redundant Windows SSL
certificate-store loads at startup and trimmed 20 unused PyInstaller packages from
the single-file EXE; polished **Browser Home**, **Settings**, and empty states
across all six themes; and added a reproducible GitHub Actions Windows release &
optional Authenticode signing workflow.
[Release notes](../RELEASE_NOTES_0.2.0.md) ·
[Verification record](../RELEASE_RECORD_0.2.0.md)

## v0.1.23

Two-way **Browser** volume and mute sync with the bottom player bar, dynamic
capture button hiding when unavailable, top **All Sources** search results
count with unclipped status bar, **Favorites** removal **Undo** toast
(preserving order, categories, custom names, custom stream edits, and station
EQ), tile-anchored **Computer** Music Folders and Movies scroll restore across
tabs, safer **IPTV** channel fallback matching, and a full 4-way security,
concurrency, and stability hardening sweep across the backend and frontend.
[Release notes](../RELEASE_NOTES_0.1.23.md) ·
[Verification record](../RELEASE_RECORD_0.1.23.md)

## v0.1.22

Built-in **Browser** tab with isolated WebView2 profile, Web Favorites Dashboard,
WASAPI audio capture for Visualizer and LED meter, live 10-band EQ, and **Web**
band integration across Library Favorites, Tuner, and Now Playing; stylish
**waveform scrubber** for local and on-demand files plus a matching 32 px
**LIVE** broadcast capsule; uniform filter bar on Library **All Sources**;
clean top bar without duplicate branding; disposable disk cache policy in
Settings > Storage; fixed 2-finger touchpad volume scroll direction; and
Computer artwork rescan, sidebar click, and view-persistence fixes.
[Release notes](../RELEASE_NOTES_0.1.22.md) ·
[Verification record](../RELEASE_RECORD_0.1.22.md)

## v0.1.21

Tuner **Shuffle**, **Play next**, **Albums / All songs** view and scope
controls; switch-driven **Surprise me** discovery with multi-select types,
**Play for** timer, and Wikipedia summaries in **Now Playing**; live
**Shuffle** toggle in **Computer**; live TV **Subtitles** and **Fine tune**
picture sliders; **Extra large** Library cards and move-button toggle; cleaner
category chips; more reliable TV starts; and **Check for updates** in Settings.
[Release notes](../RELEASE_NOTES_0.1.21.md) ·
[Verification record](../RELEASE_RECORD_0.1.21.md)

## v0.1.20

The **Tuner** follows playback and adds **Music**, **Videos**, and
**Audiobooks** bands for your own files. **Computer** opens songs beside the
tiles and shows picture tiles for folders. Move several **Favorites** together
and see which backup address is playing.
[Release notes](../RELEASE_NOTES_0.1.20.md) ·
[Verification record](../RELEASE_RECORD_0.1.20.md)

## v0.1.19

The **Computer** tab plays music, films, shows, and audiobooks from folders you
add. Browse, search, and star your files, choose a film's subtitles and sound
track, or even out music loudness with ReplayGain / background levelling.
Library search finds your own files, and **Surprise me** in **Now Playing**
plays a random pick.
[Release notes](../RELEASE_NOTES_0.1.19.md) ·
[Verification record](../RELEASE_RECORD_0.1.19.md)

## v0.1.18

Redesigned Tuner with a station list beside the dial and optional **Bass**,
**Treble**, and **Loudness** knobs. TV keeps its picture above the list, the
**Picture** panel chooses video quality levels, and the Visualizer can show
behind the Tuner during TV and video. Improved narrow player bar fit, picture
drop highlights, Favorites edge scrolling, and **Pick the best stream**
explanations.
[Release notes](../RELEASE_NOTES_0.1.18.md) ·
[Verification record](../RELEASE_RECORD_0.1.18.md)

## v0.1.17

Video **Picture** adjustments and **Fit** zoom modes (including fullscreen),
Favorites / My Playlists export, editable stream addresses with up to five
backups, live song titles on Favorites cards, multi-part Internet Archive /
LibriVox track progression, batch EQ preset assignments and per-band Q, Now
Playing blur and **Tabs shown** controls, and music-aware Visualizer dissolves.
[Release notes](../RELEASE_NOTES_0.1.17.md) ·
[Verification record](../RELEASE_RECORD_0.1.17.md)

## v0.1.16

Stream format and bitrate remembered for stations from any source once played,
clean frame-aligned Shoutcast AAC starts, compact volume control (up, number,
down), one-row player bar, one-station Tuner wheel steps, Tuner **Visualizer:**
strength control, and single-instance window activation per data folder.
[Release notes](../RELEASE_NOTES_0.1.16.md) ·
[Verification record](../RELEASE_RECORD_0.1.16.md)

## v0.1.15

Faster compressed catalog loading (Radio Browser arrives 300 stations at a
time), parallel address failover, automatic retry of failed sources on
reconnect, broader podcast/archive audio format support (M4A, Ogg, Opus, FLAC,
WAV, WebM), and immediate Owncast / media.ccc.de live listings.
[Release notes](../RELEASE_NOTES_0.1.15.md) ·
[Verification record](../RELEASE_RECORD_0.1.15.md)

## v0.1.14

Older Shoutcast servers now play cleanly with song titles.
[Release notes](../RELEASE_NOTES_0.1.14.md) ·
[Verification record](../RELEASE_RECORD_0.1.14.md)

## v0.1.13

Added the **Now Playing** tab with blurred artwork backdrop and large sound
meter, hidden seek bar for live broadcasts, larger player-bar song titles,
failed-station indicator, drag-and-drop station pictures, 103 Visualizer scenes,
and fixed Favorites drag ordering.
[Release notes](../RELEASE_NOTES_0.1.13.md) ·
[Verification record](../RELEASE_RECORD_0.1.13.md)

## v0.1.12

Starred songs, custom Favorite names, drag-to-reorder Favorites, `.json` and
`.csv` playlist import, **Pick the best stream**, **Processor use** setting,
99 Visualizer scenes, and automatic live stream reconnect.
[Release notes](../RELEASE_NOTES_0.1.12.md) ·
[Verification record](../RELEASE_RECORD_0.1.12.md)

## v0.1.11

Added the **Visualizer** tab (71 scenes, effects, overlays, photosensitivity
notice), **Add as: Auto** playlist import, **Move to bottom**, and **Remove all
favorites**.
[Release notes](../RELEASE_NOTES_0.1.11.md) ·
[Verification record](../RELEASE_RECORD_0.1.11.md)

## v0.1.10

LED sound meter in the player bar, three Tuner card sizes (with station artwork
on Medium and Large), and unclipped custom station pictures.
[Release notes](../RELEASE_NOTES_0.1.10.md) ·
[Verification record](../RELEASE_RECORD_0.1.10.md)

## v0.1.9

Manual and A–Z Favorites sorting, Favorites categories, `.pls` and `.xspf`
playlist import, radio song titles with Song log, custom station images, and
one-click data backup ZIP.
[Release notes](../RELEASE_NOTES_0.1.9.md) ·
[Verification record](../RELEASE_RECORD_0.1.9.md)

## v0.1.8 – v0.1.2

Early releases establishing the portable Windows WebView2 runtime, ten public
open-media sources, ten-band EQ, live recording, Favorites-first Library,
drag-and-drop `.m3u` import, Tuner dial polish, and signed-runtime portable ZIP
packaging. See [CHANGELOG.md](../../CHANGELOG.md) for full notes.
