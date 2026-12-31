# Changelog

## 0.3.4 - 2026-12-31

Added Adblock Plus (ABP) & hosts filter list import, opt-in starter presets, custom rules, cosmetic element hiding, and full Mozilla Public Suffix List third-party matching to the built-in Browser Shield, and enabled 2% mouse-wheel volume control when hovering the mini/docked video as well as fullscreen across HTML5/IPTV and embedded native MPV (Issue #11).

### Browser Shield — Public ABP Filter Lists, Local `.txt` Import & Custom Rules (Issue #11)
- **ABP/hosts filter engine & Mozilla PSL (`worldmedia_browser_filters.py`, `worldmedia_psl.py`, `worldmedia_browser_store.py`, `worldmedia_browser.py`, `worldmedia_routes_browser.py`, `worldmedia_server.py`, `worldmedia_backup.py`, `worldmedia_browser_scripts/shield_cosmetic.js`, `tests_python/test_browser_filters.py`, `tests_python/test_backup.py`):** Added a pure-Python, ReDoS-safe ABP + hosts filter engine supporting `||domain^`, path/wildcard rules, `$third-party`/`$first-party`/`$domain`/resource-type options, `@@` network & page exceptions (`@@$document`, `@@$elemhide`, combined `$script,elemhide`), validated cosmetic hiding (`##`/`#@#` via constructable `CSSStyleSheet` / `adoptedStyleSheets` with `<style>` fallback for CSP-strict pages), merged single-pass URL tokenization, full 10,637-rule official Mozilla Public Suffix List with non-transitional IDNA2008 (`idna==3.11`), public-IP/redirect/DNS-deadline-bounded downloads performed outside the store writer lock, portable atomic state & backup support, and authenticated `/api/v1/browser/filters*` routes.
- **Shield Filters UI (`src/lib/browser-client.js`, `src/modes/browser.js`, `src/styles/browser.css`, `tests/browser-tab.test.js`):** Added **Shield filters (ABP)…** under **Browser Options (`…`)** and right-click on the **Shield** toolbar button with opt-in starter presets (**ABP Anti-Circumvention**, **FutaGuard LowTechFilter**, **EasyList**, **EasyPrivacy**), public URL subscription (with GitHub `blob` and `FutaGuard/LowTechFilter` normalization), local `.txt` file import, custom rules editor, enable/disable/refresh/remove controls, and live snapshot sync across dialog reopenings.

### Mini/Docked Video Mouse-Wheel Volume & 2% Step Size (Issue #11)
- **Docked + fullscreen 2% wheel volume (`src/lib/player-video-dock.js`, `src/lib/player-mpv-stage.js`, `src/lib/volume-stepper.js`, `src/styles/base/video-dock.css`, `worldmedia_mpv_host.py`, `tests/v0299-flip-and-skip.test.js`, `tests/mpv-dock.test.js`, `tests_python/test_mpv_routes.py`):** Extended mouse-wheel volume from fullscreen-only to hovering the docked mini video across HTML5/IPTV and embedded native MPV, reduced the step size from `5%` to `2%` per notch (matching the player bar volume stepper), added compact docked `.video-volume-hud` display with safe non-clipping MPV top-right cutout math, and reset both JS and native partial wheel accumulators on mode/position changes.

## 0.3.3 - 2026-12-28

Restored the classic default bottom player bar layout with the album/station thumbnail and track metadata anchored on the far left (`meta controls actions progress volume`), while keeping `-10s` and `+10s` side-by-side right after Play/Stop and keeping the optional `Center playback controls` toggle in `Edit Layout`.

### Restored Default Player Bar Thumbnail & Metadata Placement
- **Far-left player metadata (`src/index.html`, `src/styles/base/player-bar.css`, `src/styles/base/responsive-and-a11y.css`, `src/styles/base/video-dock.css`, `src/styles/wide-waveform.css`, `src/styles/base/layout-editor.css`, `tests/contracts.test.js`, `tests/player-bar-start.test.js`, `tests/player-bar-wide-title.test.js`, `tests/v0299-flip-and-skip.test.js`, `tests/v0300-layout-mode.test.js`, `tests/wide-waveform.test.js`):** Restored `.player-meta` ahead of `.player-controls` in DOM and CSS grid order across default, live, measuring, hidden-progress, stacked, and Wide Waveform states, retained `[Play] [Stop] [-10s] [+10s] [Try next] [Prev] [Next] [Shuffle]` button order, preserved centered playback controls when enabled, and reserved 4px focus-ring clearance on stacked `.player-primary` rows.

## 0.3.2 - 2026-12-28

Full-app v0.3.x stability, visual-polish, and hardening release fixing 42 verified issues across frontend state/lifecycle, Now Playing Art FX & layout responsiveness, accessibility, native Windows/MPV/FFmpeg hosting, updater/backup resilience, and portable build recovery.

### Visual, Layout & Accessibility Polish
- **Now Playing Art FX (`Dynamic` bleed) overhaul (`src/modes/now-playing-art-fx.js`, `src/styles/now-playing.css`, `tests/now-playing-art-fx.test.js`):** Elevated `.np-info` (`z-index: 2`) above the bleed canvas, applied a rounded-rectangle SDF cover mask, clamped bleed outward so cover art is never notched, bounded and feathered edge glow & scanlines tightly around the artwork perimeter, sampled palette-aware bleed tint on calm effects (attenuated in Light theme), preserved `.np-art.is-logo` tile backing, and scoped cyan/magenta chromatic aberration strictly to glitch/CRT effects.
- **Edit Layout Tuner grid, Wide Waveform fit & theme contrast (`src/styles/tuner.css`, `src/lib/player-bar-fit.js`, `src/styles/base/video-dock.css`, `tests/shakeout-layout.test.js`, `tests/player-bar-wide-title.test.js`):** Added `:root[data-layout-editing="true"]` grid row overrides for Tuner, observed `#app[data-wide-waveform]` in `player-bar-fit.js`, fixed system Light-theme Tuner frequency contrast, and switched MPV Commercial Break active button text to `var(--accent-contrast)`.
- **Book Reader, Guided Tour & keyboard overlay hygiene (`src/modes/book-reader.js`, `src/styles/book-reader.css`, `src/lib/guided-tour.js`, `src/modes/library/index.js`, `src/lib/keyboard-overlays.js`, `src/lib/computer-tracks.js`, `src/visualizer/vj-controls.js`, `src/modes/about.js`, `src/lib/settings/tabs/appearance.js`):** Fixed Book Reader `--player-h` clearance, modal layering below `#eq-overlay`, Tab focus trap, companion `<select>` `Escape` behavior, and Light-theme active button contrast; made Guided Tour dynamic across v0.3.x presets and added `/` search focus in Library; centralized modal/popover guards across global `C` subtitles (with MPV subtitle cycling and Visualizer `C` ownership) and Visualizer VJ shortcuts; updated About tab Settings paths and Appearance default-mode fallback; added backdrop dismissal to removed-favorites dialog and visible empty-state focus fallback in `computer-surface.js`.

### Frontend Runtime & State Hardening
- **Profile Reset, settings atomicity & cold-start local flows (`src/lib/state.js`, `src/lib/removed-favorites.js`, `src/modes/computer-drag-drop.js`, `src/lib/computer-session-playlists.js`, `src/modes/computer-surface.js`, `src/modes/computer-film-showcase.js`):** Serialized profile reset with pending Computer star operations and favorite restorations via reset-generation guards; added primary-settings rollback when extra-settings persistence fails; awaited `ensureComputerLibrary()` for cold-start playlist/Favorites drops; preserved open **Movies → Edit info** drafts across background library scans; and consumed one-shot navigation options so unlocking Computer always renders restored dropped playlists.
- **Tuner, Library, Now Playing & fullscreen wheel precision (`src/modes/tuner.js`, `src/modes/library/computer.js`, `src/modes/library/personal-controls.js`, `src/modes/library/favorite-categories.js`, `src/modes/library/card-category.js`, `src/modes/now-playing/track-info.js`, `src/lib/volume-stepper.js`, `src/lib/player-video-dock.js`):** Fixed `ReferenceError: refreshList is not defined` on Computer Lock in Tuner and stale Favorites on preset changes; fixed Favorites playback queue ordering to honor displayed `A–Z` sort; guarded Library playlist UI mutations on teardown while preserving committed ID migration and cover cleanup; closed category rename on selection changes, excluded locked Computer favorites from category counts, fixed filtered move controls and drop-bar padding; awaited `withComputerStars()` during Now Playing category assignment and deduplicated category metadata; and normalized discrete fullscreen mouse-wheel notches without touchpad direction reversal or dropped line-mode steps.

### Backend, Native Host, Updater & Packaging Safety
- **Portable build recovery & updater hardening (`build_windows.py`, `worldmedia_updates.py`, `tests_python/test_packaging.py`, `tests_python/test_updater_shakeout.py`):** Protected `.previous`/`.staging` user runtime data from deletion after interrupted portable builds; isolated update worker generations and staging paths; normalized `IncompleteRead`/ZIP extraction errors into retryable terminal states; preserved prerelease SemVer comparison (`v0.3.2` > `0.3.2-rc.1`); and retained incomplete rollback backups across both portable and single-EXE updates.
- **Recording safety, FFmpeg leases & bounded MPV shutdown (`worldmedia_recording.py`, `worldmedia_ffmpeg.py`, `worldmedia_computer_video.py`, `worldmedia_computer_media.py`, `worldmedia_mpv_host.py`, `worldmedia_mpv_player.py`, `worldmedia_server.py`, `tests_python/test_recording_shakeout.py`, `tests_python/test_native_shakeout.py`, `tests_python/test_computer_video.py`):** Preserved original working recordings when disk-full (`ENOSPC`) fails finalization/recovery; added continuous FFmpeg consumer leases across recordings, conversions, and HLS playback sessions (with seamless `prepare()` → `register()` handoff and shutdown revocation); sealed MPV permanently on shutdown with bounded lock/IPC/join deadlines so recordings finalize reliably; and prevented closed workers from reacquiring leases.
- **Native fullscreen, backups, catalog & media packs (`worldmedia_browser.py`, `worldmedia_backup.py`, `worldmedia_catalog_parsers.py`, `worldmedia_catalog_cache.py`, `worldmedia_media.py`, `worldmedia_packs.py`, `worldmedia_station_images.py`, `tests_python/test_backend_shakeout.py`):** Cleared `MinimumSize` during native fullscreen for smaller secondary displays and kept failed restores retryable; preserved valid opaque newer preference keys in private backups; mapped unknown RSS encodings (`LookupError`) to `FEED_XML_INVALID`; enforced catalog deadlines across TCP connect, TLS handshake, and socket reads; returned HTTP 400 for non-string media registration fields; and rolled back all newly created station pictures on failed media pack imports.

## 0.3.1 - 2026-12-28

Fixed embedded MPV horizontal flip stopping after repeated toggles per session by switching to a runtime-verified zero-copy GPU GLSL flip shader with steady-`hwdec` fallback, added drag/button/keyboard reordering for Library Favorites category folders, added optional player-bar chrome controls (`Center playback controls`, hideable `EQ`, `Picture`, and `Remove all favorites`) to `Edit Layout`, and added fullscreen mouse-wheel volume adjustment across HTML5/IPTV and native MPV (Issue #11).

### Reliable MPV Horizontal Flip, Rearrangeable Favorites Categories, Player Bar Chrome Options & Fullscreen Wheel Volume (Issue #11)
- **Zero-copy GPU MPV horizontal flip (`worldmedia_mpv_player.py`, `src/lib/player-video-flip.js`, `tests_python/test_mpv.py`, `tests/v0299-flip-and-skip.test.js`):** Replaced repeated mid-stream `hwdec` (`auto-safe` ↔ `auto-copy`) reinitialization with a static `//!DESC worldmedia-hflip` GLSL shader on `vo=gpu`/`gpu-next` verified via `vo-passes` (including paused frames and hardware-forced dumb mode), clearing unverified shaders before falling back to steady-`hwdec` `vf=hflip` (restoring `auto-safe` only on `stop()` / new `load_file()`), cleaning up shader files on shutdown, and serializing/coalescing rapid JS flip toggles.
- **Rearrangeable Favorites category folders & hideable `"Remove all favorites"` (`src/lib/favorite-groups.js`, `src/modes/library/favorite-categories.js`, `src/modes/library/personal-controls.js`, `src/styles/library.css`, `tests/favorite-groups.test.js`, `tests/favorite-categories-ui.test.js`):** Added `reorderFavoriteGroups()` / `moveFavoriteGroup()`, drag-and-drop reordering on `.category-chips` (isolated from card drags), `←` / `→` move buttons and `Alt+ArrowLeft` / `Alt+ArrowRight` keyboard reordering with focus preservation, caution styling on `"Remove all favorites"`, and a `showRemoveAllFavorites` toggle in `Edit Layout → Toolbar & chrome`.
- **Player bar chrome customization (`src/lib/layout-config.js`, `src/lib/layout-topbar.js`, `src/lib/layout-editor.js`, `src/lib/player-bar-fit.js`, `src/styles/base/layout-editor.css`, `tests/v0300-layout-mode.test.js`):** Added `showPlayerEq`, `showPlayerPicture`, `showRemoveAllFavorites`, and `centerPlayerControls` to `Edit Layout → Toolbar & chrome`, preserving the classic default layout unchanged.
- **Fullscreen mouse-wheel volume (`src/lib/player-video-dock.js`, `src/lib/player-mpv-stage.js`, `src/lib/player.js`, `src/styles/base/video-dock.css`, `worldmedia_mpv_host.py`, `worldmedia_mpv_player.py`, `tests_python/test_mpv_routes.py`, `tests/v0299-flip-and-skip.test.js`):** Added 5% fullscreen mouse-wheel volume adjustment with translucent `.video-volume-hud` (extending MPV's top-right exit cutout while visible), reusing `volumeWheelDelta()` gesture guards (`Ctrl+wheel`, horizontal swipes, fractional touchpad notches), capturing native MPV child-window wheel input via MPV's scalable keybinds + WinForms `Ctrl` modifier guard, and reconciling volume/mute changes made during MPV loading upon adoption.

## 0.3.0 - 2026-12-28

Major architecture, customization, and core-optimization release introducing foobar2000-style **Edit Layout / Lock Layout** mode with dedicated customizable top-level tabs (`Movies`, `Music`, `Audiobooks`, `Radio`, `TV`), fixing the Film Showcase Genres bar alignment bug, breaking down the largest JS/CSS/Python monoliths, and optimizing cold startup (Discussion #9).

### Foobar2000-Style `Edit Layout` / `Lock Layout`, Dedicated Tabs & Clean Locked Chrome (Discussion #9)
- **Customizable layout engine & lazy-loaded editor (`src/lib/layout-config.js`, `src/lib/layout-topbar.js`, `src/lib/layout-editor.js`, `src/styles/base/layout-editor.css`, `src/lib/state.js`, `src/main.js`, `src/lib/settings/tabs/appearance.js`, `tests/v0300-layout-mode.test.js`):** Added profile-backed `uiLayout` persistence in `worldmedia.settings-extra.v1` (backed up automatically, excluded from public Media Packs, 100% identical default out of the box), five starter presets (**Default Explorer**, **Media Center**, **Movies & Music**, **Radio & TV**, **Minimal Player**), five dedicated top-level tabs (**`Movies`**, **`Music`**, **`Audiobooks`**, **`Radio`**, **`TV`**) with drag-and-drop & keyboard (`Alt+←`/`Alt+→`) reordering, right-click tab-strip menu + Settings → Appearance `Edit Layout…` + `Ctrl+Shift+L` entry points, configurable locked-chrome toggles (hiding optional layout/toolbar clutter when locked while keeping primary `Shows`/`Albums` navigation accessible), temporary hidden-Library / hidden-Browser visits without mutating locked presets, Tuner local-band/favorite compatibility with dedicated local tabs, per-surface isolated search/filter/scroll/window snapshots across `Library`/`Radio`/`TV` with interrupted-search resumption, and synchronous playback-selection generation guards.

### Film Showcase Genres Bar Alignment Fix (Discussion #9)
- **Genres bar layout, scroll reset & wheel scrolling (`src/styles/computer/film-showcase.css`, `src/modes/computer-film-showcase.js`, `tests/v0300-showcase-genres.test.js`):** Added explicit `grid-template-columns: minmax(0, 1fr)` on `.computer-showcase-main`, `min-width: 0` on `.computer-showcase-header` / `.computer-showcase-bar`, `white-space: nowrap` on Genre chips, horizontal wheel scrolling, central `scrollLeft = 0` reset when switching from `A–Z` or clearing genre filters, and horizontal-only chip reveal.

### Monolith Modularization & Cold-Startup Optimizations
- **Frontend JS & CSS modularization:** Split `src/lib/player.js` (5,367 → 1,846 lines, 11 `player-*.js` submodules, 3 circular imports removed), `src/lib/settings.js` (3,181 → 292 lines, 6 feature binders + 6 tab modules), `src/modes/now-playing.js` (3,164 → 515 lines, 8 panel modules), `src/modes/library/render.js` (2,200 → 216 lines, 5 modules), `src/modes/computer.js` (3,134 → 7 lines) & `src/modes/computer-browse.js` (2,420 → 9 lines) into reusable `renderComputerSurface` + 9 domain/controller modules, and `src/styles/base.css` (3,866 → 8 lines) & `src/styles/computer.css` (3,248 → 7 lines) into ordered `@import` partials with `tests/helpers/read-css.js` and `tests/helpers/read-module-group.js` preserving 100% of contract assertions.
- **Python catalog split & startup optimization (`worldmedia_catalog.py`, `worldmedia_catalog_cache.py`, `worldmedia_catalog_parsers.py`, `worldmedia_catalog_assets.py`, `worldmedia_playlists.py`, `worldmedia_native.py`, `src/main.js`, `tests/main-startup.test.js`, `tests_python/test_catalog.py`, `tests_python/test_native_unblock.py`, `tests_python/test_build_windows.py`, `tests_python/test_build_single_exe.py`):** Split `worldmedia_catalog.py` (3,143 → 443 lines) into 4 modules preserving all 166 bindings and verified portable ZIP/single-EXE packaging, lazy-loaded `defusedxml` on XML parsing, optimized `unblock_bundled_assemblies()` DLL scanning (with Python 3.11 compatibility guard), and idle-deferred non-active local-library hydration on cold start with immediate demand wake-up for Favorites, search, playback, and media drops.

## 0.2.108 - 2026-12-27

Fixed horizontal video flip (`⇄`) in both PC (native MPV) and TV (HTML5/IPTV) modes, added persistent window size/position/maximized memory with DPI-aware small-laptop clamping, and grouped the `-10s` and `+10s` skip buttons side-by-side (Issue #11).

### Horizontal Video Flip (MPV & IPTV), Persistent Window Placement & Adjacent Skip Buttons (Issue #11)
- **Horizontal video flip in PC (MPV) & TV (IPTV/HTML5) mode (`worldmedia_mpv_player.py`, `src/lib/player.js`, `src/lib/player-ui.js`, `src/lib/video-veil.js`, `src/styles/base.css`, `src/index.html`, `tests/v0299-flip-and-skip.test.js`, `tests_python/test_mpv.py`):** Fixed `vf=hflip` being ignored on Windows zero-copy hardware-decoded MPV surfaces (`--hwdec=auto-safe`) by switching MPV to `auto-copy` (falling back to software `no` on filter rejection), reconciling `vf`/`hwdec` after ambiguous IPC timeouts with forced cleanup/restart if unreadable, and restoring `auto-safe` when unflipped or stopped. Added a fullscreen flip button inside `#video-dock:fullscreen`, unified `syncVideoFlipSurface()` across mode/fullscreen/metadata/transition changes, fixed `hasLocalVideo()` during fade-out, and mirrored `video-veil.js` transition frames.
- **Persistent window size, position & maximized state (`worldmedia_window_state.py`, `worldmedia_native.py`, `worldmedia_browser.py`, `tests_python/test_window_state.py`, `tests_python/test_browser_tab.py`, `tests_python/test_build_single_exe.py`, `tests_python/test_build_windows.py`):** Added atomic local-only window placement persistence (`<state_dir>/window-state.json`) capturing valid normal/maximized bounds immediately on bind and across move/resize/fullscreen-exit events (flushing the last valid placement on close even if minimized or fullscreen, and retaining the fullscreen guard on failed restoration), scaling default and minimum bounds by actual DPI (`GetDpiForWindow`) without double-scaling `pywebview`, and clamping startup and fullscreen-exit bounds against the current monitor's `WorkingArea` for smaller laptops and display changes.
- **Adjacent `-10s` and `+10s` skip buttons (`src/index.html`, `src/styles/base.css`, `src/styles/wide-waveform.css`, `tests/contracts.test.js`, `tests/player-bar-start.test.js`, `tests/player-bar-wide-title.test.js`, `tests/v0299-flip-and-skip.test.js`):** Placed `-10s` and `+10s` directly side-by-side (`[Play] [Stop] [-10s] [+10s]`) ahead of the flexible title column so Play and Stop stay horizontally anchored across live and seekable playback.

## 0.2.107 - 2026-12-27

Enabled Film Showcase on subfolder-only video folders (recursive per-folder Showcase) and added per-folder file view memory with ancestor inheritance (Discussion #9).

### Subfolder-Only Film Showcase Support & Per-Folder File View Memory (Discussion #9)
- **Subfolder-only & recursive per-folder `Film showcase` (`src/modes/computer.js`, `src/modes/computer-browse.js`, `src/modes/computer-film-showcase.js`, `tests/v02106-recent-art-scrub-and-folder-showcase.test.js`):** Enabled `.computer-file-view-switch` (including the **Film showcase** icon) on any Videos folder containing direct or nested videos (`folder.end > folder.start`) while keeping empty folders and the unsearched `Videos -> Folders` root hidden. Embedded folder Showcase now shows and searches `catalogFolderEntries(currentFolder)` across the folder and its subfolders while preserving breadcrumbs and navigable subfolder chips/cards, normalizing Showcase anchors (`anchorOffset: 0, anchorExact: true`), preserving selected film & detail scroll across double-pass layout round-trips, preventing nested posters from stealing focus in `List`/`Grid`/`Large`, restoring carousel poster/stage focus across drive availability rebuilds and rescans, and preserving audiobook folder focus recovery.
- **Per-folder file view memory with ancestor inheritance (`src/lib/computer-folder-views.js`, `src/modes/computer.js`, `src/modes/computer-folders.js`, `src/lib/profile-storage.js`, `src/lib/state.js`, `worldmedia_runtime.py`, `worldmedia_packs.py`, `tests/v02107-per-folder-view-memory.test.js`, `tests/computer-file-views-and-sorting.test.js`, `tests_python/test_backup.py`, `tests_python/test_packs.py`):** Added private per-folder/per-kind file view persistence (`worldmedia.computerFolderViews.v1`) with ancestor inheritance, explicit child pinning, session-only fallback when `localStorage` is unavailable, 500-entry deterministic LRU eviction under the shared 2 MiB profile budget (with shrinking writes for root removal), `storage`-event cache invalidation, focus/anchor-preserving external view transitions, automatic root-removal cleanup, profile backup/transfer preservation, exclusion from exported public media packs, preservation across **Purge cache**, and clearing on **Reset profile**.

## 0.2.106 - 2026-12-27

Added custom IPTV & radio station artwork support to Recently Played, click-and-drag alphabetical scrubbing in Film Showcase, a per-folder Film Showcase toggle on the right-side file view switcher, and a built-in Edit info panel with custom Wikipedia lookup and manual genre/synopsis/director/cast editing (Discussion #9).

### Recently Played Custom Station Images, Drag A–Z Scrubbing, Per-Folder Film Showcase & Manual Film Info Editor (Discussion #9)
- **Custom IPTV & station artwork in `Recently Played` (`src/modes/now-playing.js`, `src/styles/now-playing.css`, `tests/v02106-recent-art-scrub-and-folder-showcase.test.js`):** Resolved user-assigned station artwork (`stationImageSourceFor`, honoring live favorite display names and hydrating custom pictures on startup), subscribed to `onStationImagesChange`, fell back cleanly to relay thumbnails or initials on error, and enforced the current explicit-content policy against live favorites before showing artwork or allowing replay.
- **Click-and-drag alphabetical scrubbing in `Film showcase` (`src/modes/computer-film-showcase.js`, `src/styles/computer.css`):** Added horizontal pointer drag scrubbing across `# A–Z` using `nearestAlphaLetter` directional snapping, an unclipped floating letter callout bubble, `>= 24×24px` touch targets with `scrollbar-width: thin`, full `#`–`Z` reach across narrow overflowing strips, and keyboard focus reveal (`revealLetter`) without page scrolling.
- **Per-folder `Film showcase` toggle on the right-side File View Switcher (`src/modes/computer.js`, `src/modes/computer-browse.js`, `src/modes/computer-film-showcase.js`, `src/lib/state.js`, `src/styles/computer.css`):** Added a 4th icon button (`data-file-view="showcase"`) to `.computer-file-view-switch` in Videos (**Folders**, including recursive folder search results, and **All videos**), keeping breadcrumbs and navigable subfolders intact while hiding `Inline` layout in Showcase and falling back cleanly to `List` outside Videos without overwriting the saved preference.
- **Custom Wikipedia link & manual film metadata editor (`src/lib/film-fields.js`, `src/lib/film-overrides.js`, `src/lib/film-metadata.js`, `src/modes/computer-film-editor.js`, `src/modes/computer-film-showcase.js`, `src/lib/profile-storage.js`, `src/lib/state.js`, `worldmedia_runtime.py`, `src/styles/computer.css`, `tests/v02106-film-info-editor.test.js`, `tests_python/test_backup.py`):** Added an inline **`Edit info`** panel on Film Showcase cards supporting exact English Wikipedia URL/title lookup (with Wikidata credits and case-sensitive exact-title caching), clickable Genre bubbles + custom genre tags (including persisting explicitly empty `genres: []`), manual Synopsis, Director(s), Cast, Rating, and validated IMDb ID/link editing, profile-backed storage (`worldmedia.filmoverrides.v1`, preserved by **Purge cache** and cleared by **Reset profile**), immediate Genre filter count updates, and **`Reset to auto`**.

## 0.2.105 - 2026-12-27

Restored live LED audio bars and Visualizer reactivity during native embedded MPV video playback via Windows WASAPI Process Loopback (Issue #10), and added a dedicated **Film showcase** view under **Computer -> Videos** with a Cover-Flow poster carousel, zero-API-key Wikipedia + Wikidata movie details, and bottom `A–Z` / `Genre` browsing (Discussion #9).

### Live LED Audio Bars & Visualizer for Embedded MPV Playback (Issue #10)
- **Backend WASAPI Process Loopback for `mpv.exe` (`worldmedia_mpv_host.py`, `worldmedia_mpv_player.py`, `worldmedia_loopback.py`, `worldmedia_routes_mpv.py`, `worldmedia_routes_browser.py`, `worldmedia_server.py`, `tests_python/test_mpv.py`, `tests_python/test_mpv_routes.py`):** Attached a dedicated `ProcessAudioLoopback` instance to `MpvHost` targeting `mpv.exe`'s live PID, exposed `GET /api/v1/mpv/audio-pcm` (authenticated, rate-limit-exempt binary PCM with `since` validation and `204` idle responses) and `loopback_available` in `/api/v1/mpv/player/status`, synchronized worker-ownership checks atomically with ring-buffer writes, cleared stale samples on same-PID worker restarts while keeping sequence monotonic, and tracked/joined retired capture threads cleanly on pause, mute, zero-volume, stop, crash, and shutdown.
- **Shared FFT virtual `AnalyserNode` bridge (`src/lib/mpv-client.js`, `src/lib/mpv-playback.js`, `src/lib/browser-client.js`, `src/lib/capture-client.js`, `src/lib/browser-audio.js`, `src/lib/player.js`, `tests/v02105-mpv-audio-meter.test.js`):** Reused `createBrowserAudioBridge` for MPV PCM packets inside `audioSignal.source.getAnalyser()` so native MPV local videos drive the Now Playing LED bars, bottom Player Bar LED meter, and all 139 Visualizer scenes live, scaling by observed MPV volume (with slider fallback), guarding stale status polls after mute, and releasing cleanly on handoff.

### Local Film Showcase View with Wikipedia + Wikidata Metadata (Discussion #9)
- **Zero-API-key Wikipedia + Wikidata film enrichment (`src/lib/film-metadata.js`, `worldmedia_server.py`, `src/lib/settings.js`, `src/lib/state.js`, `tests_python/test_control_api.py`):** Allowlisted `www.wikidata.org` alongside `en.wikipedia.org` for year-aware Wikipedia synopsis/disambiguation queries (`ppprop=wikibase_item|disambiguation`) and batched Wikidata claims (directors `P57`, cast `P161`, genres `P136`, MPAA rating `P1657`, strictly validated `^tt\d{5,12}$` IMDb links `P345`), stripping embedded filesystem paths before lookup while preserving slash titles like *Face/Off* and *50/50*, extracting offline local tag/folder genre baselines, and storing a bounded 200-entry LRU disposable cache (`worldmedia.filmmeta.v1`) cleared by **`Purge cache`** and **`Reset profile`**.
- **Cover-Flow `Film showcase` view under `Computer -> Videos` (`src/modes/computer-film-showcase.js`, `src/modes/computer.js`, `src/styles/computer.css`, `tests/v02105-film-showcase.test.js`):** Added **`Film showcase`** (`computerVideoView: 'showcase'`) with an O(1) 5-slot Cover-Flow poster carousel (keyboard/wheel/arrow/side-card navigation, live `Resume` overlay, drag-to-Favorites/Playlists, folder breadcrumbs and count), a rich left detail panel (poster thumb, `Wikipedia` & `IMDb` pills, MPAA/spec badges, live `Resume`/`Play`/`Favorite`/`+ Playlist`, offline `Not connected` badges & rejection feedback, clickable Genre pills, Synopsis, Director, Cast, and relative path with preserved focus and scroll position across refreshes/rebuilds), a bottom **`A–Z` / `Genre`** bar, and dock-aware `scroll-padding-bottom` clearance across all themes.

## 0.2.104 - 2026-12-27

Computer tab layout and visual distinction polish plus Recently Played cards in empty Now Playing (Discussion #9).

### Computer Tab Polish, Icon Subfolder Layout Switcher, Bold Inline Folder Cards & Recently Played in Empty Now Playing (Discussion #9)
- **Icon-only subfolder layout switcher & hiding `Inline` in `List` view (`src/modes/computer-browse.js`, `src/styles/computer.css`, `tests/v02104-ui-polish-and-recent-plays.test.js`):** Replaced `<select class="computer-folder-layout-select">` with an icon-only segmented control (`.computer-folder-layout-switch`) matching `.computer-file-view-switch` (with accessible `aria-label`, `aria-pressed`, and tooltips), hiding `Inline` automatically in `List` view while keeping clicks on the already-active `Compact bar` button idempotent so a saved `Inline` preference is preserved when returning to `Grid` or `Large`.
- **Red dot/pill `Not connected` aesthetic in floating `Folders` panel & symmetrical top-bar padding (`src/modes/computer-folders.js`, `src/styles/computer.css`):** Styled disconnected folder rows inside the floating **Folders** pop-out panel with the same danger-red `.computer-offline-badge` pill and status dot (with `forced-colors` support), and unified `.computer-root` / `#app.has-video .computer-root` to symmetrical `gap: 8px; padding: 8px 16px 10px;` (retaining docked-video clearance via `--computer-dock-clearance`) so vertical spacing above and below `.computer-top-bar` matches cleanly.
- **Bolder inline folder cards in `Grid` / `Large` views (`src/styles/computer.css`):** Distinguished `.computer-file-card.is-folder-card` from adjacent file cards with a distinct accent-tinted folder surface, solid accent `.computer-folder-emblem` tab, folder-tab silhouette, and bold accent border/elevation across dark, light, and Synthwave themes.
- **Clickable `Recently Played` cards in empty `Now Playing` (`src/lib/recent-plays.js`, `src/lib/recent-plays-store.js`, `src/modes/now-playing.js`, `src/styles/now-playing.css`, `src/lib/player.js`, `src/lib/media-failover.js`, `src/lib/station-stream-addresses.js`, `src/lib/cue-sheet.js`, `src/lib/state.js`, `src/lib/settings.js`):** Added up to 12 locally cached clickable **Recently Played** cards (with artwork, source/kind badges, subtitle context, one-click replay, and **`Clear`**) inside the empty **Now Playing** state. Preserves distinct CUE track slices, multipart parent items, sanitized per-stream headers/candidates, live favorite metadata/addresses (never overwriting a saved favorite's original provider stream on replay while retaining edited ordered addresses after unfavoriting), Computer media lock and explicit-content filters, art invalidation refreshes, real-lifecycle `#player-play` focus transfer, and accurate error reporting across **`Clear`**, **`Purge cache`**, and **`Reset profile`**.

## 0.2.103 - 2026-12-27

Computer tab layout, toolbar density, and offline visual polish eliminating alert-banner layout shifts, upgrading `Compact bar` for 50+ subfolders, unifying red pill `Not connected` styling across all offline folders, adding LED vertical status bars to the `Folders` button, and making the file view switcher icon-only (Discussion #9).

### Computer Tab UI Polish & LED Folder Indicators (Discussion #9)
- **Zero-layout-shift floating play-rejection alert toast (`src/modes/computer.js`, `src/styles/computer.css`, `tests/v02103-ui-polish-and-led-folders.test.js`):** Moved `.computer-play-error` out of `.computer-notes` directly under `.computer-root` as an absolutely positioned floating overlay toast anchored below `.computer-top-bar` (`--computer-toast-top`), eliminating vertical layout shifts when appearing or auto-dismissing. Added a dismiss **`×`** button (`.computer-play-error-close`) with safe focus restoration and dynamic focus-overlap dodging (`.is-bottom`, recalculated on focus changes, frame updates, capturing scroll, `.computer-notes` resize, and window resize, while holding steady during `focusout`/`focusin` inside the toast so clicking its buttons never shifts targets).
- **Single-row horizontal-scrolling `Compact bar` (`src/modes/computer-browse.js`, `src/modes/computer-albums.js`, `src/styles/computer.css`):** Replaced the clipped multi-row wrapping box on `.computer-folder-strip` with a single-row horizontal scroll strip inside `.computer-folder-strip-shell`, complete with left/right overflow navigation arrows (preserving keyboard focus at both boundaries and when rescans remove subfolders), `deltaMode`-aware mouse-wheel horizontal scrolling with boundary chaining, `ResizeObserver` chip-width tracking, horizontal scroll restoration on `Back`, and blank-space double-click Back support on `.computer-folder-strip-shell`.
- **Consistent red pill `Not connected` folder badges (`src/styles/computer.css`, `src/modes/computer-browse.js`, `src/modes/computer-albums.js`, `src/modes/computer-file-grid.js`):** Switched `.computer-offline-badge` to `var(--danger)` (`#ae2424` on light themes) across all shipped themes and applied `.computer-offline-badge.is-compact` to offline subfolder chips, `Folders` / `Top cards` folder tiles, and inline `Grid`/`Large` folder cards so offline folders stand out immediately from file-count text.
- **LED vertical status bars on `Folders` & icon-only view switcher (`src/modes/computer.js`, `src/modes/computer-file-grid.js`, `src/styles/computer.css`):** Added connected-first vertical LED status bars inside `.computer-folders-btn` (tall solid green online bars vs shorter hollow-outlined red offline bars for non-color accessibility, capped proportionally at 16 bars with minority-state preservation, `.sr-only` exact accessible counts, and `forced-colors` fallbacks), and streamlined the `List` / `Grid` / `Large` file view switcher to compact icon-only buttons with crisp SVG icons and accessible `aria-label`/`title` tooltips.

## 0.2.102 - 2026-12-27

Computer tab offline and missing-file play-rejection polish making refused playback immediately unmistakable right where the user clicked and at the top of the Computer browser, even while another item is already playing (Discussion #9).

### Offline & Missing-File Play-Rejection Feedback (Discussion #9)
- **Top alert banner, `Open Folders` action, red click-target flash & `Not connected` detail badges (`src/modes/computer.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-favorites.js`, `src/modes/computer-file-grid.js`, `src/modes/computer-music-panel.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer-table.js`, `src/modes/computer-video-resume.js`, `src/styles/computer.css`, `tests/v02102-offline-play-rejection-feedback.test.js`):**
  - Replaced the hidden-only play-rejection text with a structured `.computer-play-error` danger banner at the top of the Computer view (paired with a continuously mounted `sr-only` `role="status"` live region for reliable screen-reader announcements on repeated retries) and an **`Open Folders`** button for disconnected-drive refusals that opens the Folders panel, refreshes availability, focuses the first enabled **`Locate...`** control (falling back to **`Close`**), and automatically hides/restores as the Folders panel toggles during the 5-second alert window.
  - Added a `0.85s` red rejection flash (`.is-play-rejected`, with `prefers-reduced-motion` and Windows `forced-colors` non-outline rules that preserve `:focus-visible` outlines) on the exact activated table row, thumbnail card, movie poster, bookmark, or `Play`/`Resume`/`Shuffle` button alongside the banner and offline `Folders (...)` toolbar button, clearing cleanly on virtual row recycling, view navigation, and teardown.
  - Added `Not connected` badges to fully offline Album, Audiobook, TV Show, Folder, Movie Details, and Docked Music Panel heroes while keeping partially offline collections unbadged, propagated known missing-file status (`snapshot.missingFiles`) consistently across all tables and grids, preserved surviving hero-control focus across availability and metadata refreshes across all detail pages, and fixed sorted Session Playlist `Shuffle` to pass `displayedEntries` so unshuffling restores the active column sort order.
- **Backend refusal propagation & high-contrast Player Bar alert styling (`src/lib/computer-play.js`, `src/lib/player.js`, `src/lib/player-computer.js`, `src/lib/player-ui.js`, `src/styles/base.css`):**
  - Propagated post-scan backend refusals (`COMPUTER_FOLDER_OFFLINE`, `COMPUTER_ENTRY_NOT_FOUND`, `COMPUTER_FILE_GONE`, and row errors) from both protected and idle starts back to Computer with original activation targets, superseded older unattached playback starts (including during `AudioEngine.resume()`, EQ setup, and MPV routing) when a newer selection refusal arrives, and invalidated stale async refusals across view, playlist, movie-detail, docked-panel, search, and Favorites/Playlist membership or order changes.
  - Added `.player-source.is-alert` with WCAG AA contrast (`#ff7878` >= 6.06:1 across all nine dark themes; `#ae2424` 5.58:1 on light) and preserved alert styling across live playback/metadata refreshes for both transient selection refusals and persistent `playbackProblem` states.

## 0.2.101 - 2026-12-27

Computer tab navigation and drag-and-drop polish extending double-click empty-space Back across all Computer detail views and fixing video media drag-and-drop into Favorites and Session Playlists (Issue #10 & Discussion #9).

### Double-Click Blank Space to Go Back on Detail Pages (Issue #10)
- **Full detail-page coverage & hero blank-space hit-testing (`src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/styles/computer.css`, `tests/v02101-dblclick-back-and-video-drag.test.js`):** Moved `onFolderSpaceDoubleClick` to `computer-albums.js` (re-exported from `computer-browse.js` with no circular dependency) and wired it into `detailPage` (`mountBookPage`, `mountShowPage`, `mountBookGroupPage`, `mountMusicCollection`) and full-page `mountAlbumPage` (when `onBack` is provided, leaving embedded docked-rail panels untouched). Expanded the blank-space container selector to include `.computer-detail-drop-region`, `.computer-album-hero`, and `.computer-album-details` while strictly excluding headers, buttons, covers, headings, and rows, and updated `.computer-album-details` to `justify-items: start` (with `width: 100%` preserved on `.computer-book-progress-row`) so double-clicking either the empty area right of book/album hero details or the empty space below short chapter/track lists moves back up cleanly without stealing row focus.

### Reliable Video Drag-and-Drop into Favorites & Playlists (Discussion #9)
- **Eliminated native image drag hijacking & added Movie Details drag/keyboard actions (`src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-file-grid.js`, `src/lib/computer-selection.js`, `src/styles/computer.css`, `tests/v02101-dblclick-back-and-video-drag.test.js`):** Set `img.draggable = false` in `computerCover` and `-webkit-user-drag: none; user-select: none` on `.computer-cover img`, `.computer-album-card img`, and `.computer-rail-card img` so dragging video posters or Grid/Large video thumbnail cards in WebView2/Chromium drags the card payload cleanly without native `Files` image-drag interference. Made the Movie Details poster and heading draggable for playable movies (with clean listener teardown when `keepCover: true` reuses covers), added a keyboard-accessible **Add to playlist** button to Movie Details with live status announcements, and added `event.stopPropagation?.()` to `computer-file-grid.js` `onDragStart`.
- **Hardened Favorites & Playlist drops and video row rendering (`src/modes/computer.js`, `src/modes/computer-favorites.js`, `src/modes/computer-playlist-view.js`, `src/lib/playlist-drop.js`, `tests/v02101-dblclick-back-and-video-drag.test.js`):** Prioritized internal Computer drag payloads over `dataTransfer.files` in `receiveDrop` and `receiveFavoritesDrop`, preserved transient `is-drop-target` highlights across `syncFavoriteChip` and `syncPlaylistPills` updates, accepted external Explorer audio/video drops directly on the open Favorites view with accurate Favorites drop hints in `playlist-drop.js` (keeping `.m3u`/`.cue` import precedence and internal Favorites reordering intact), and fixed Session Playlist rows to display `cueTitle` -> `videoTitle` (following `Titles: Metadata / File name`) and `computerFileFormat` (`MP4`/`MKV`/etc.) for video items instead of blank dashes and audio codecs.

## 0.2.100 - 2026-12-26

UI density and navigation upgrade reclaiming vertical media space across the Computer tab and reorganizing the Settings dialog into six accessible sticky tabs (Discussion #9).

### Computer Top-Space Optimization (Discussion #9)
- **Inline `Sort` controls across all thumbnail file views (`src/modes/computer-file-grid.js`, `src/modes/computer-browse.js`, `src/modes/computer-albums.js`, `src/modes/computer-favorites.js`, `src/modes/computer.js`, `src/styles/computer.css`, `tests/v02100-ui-space-and-tabbed-settings.test.js`):** Added `sortHost` / `sortBefore` inline mounting to `mountComputerFileGrid` so `.computer-file-sort-bar.is-inline` sits directly inside the folder header (right before `Folders: ...`), TV Show/Album/Artist headers, Favorites bar, and flat Songs/All videos toolbar instead of occupying its own row, hiding automatically on zero-file searches/rescans and removing cleanly on view switches or teardown.
- **Responsive single-row wide chrome & tighter vertical spacing (`src/modes/computer.js`, `src/styles/computer.css`):** Grouped `.computer-kinds` and `.computer-toolbar` inside a `.computer-top-bar` flex-wrap container so wide screens merge both bars onto one top row while narrower windows wrap cleanly, and tightened `.computer-root`, `.computer-detail-header`, and `.computer-folder-strip` padding and gaps while keeping all toolbar direct-child contracts and docked-video clearances intact.

### Tabbed Settings Menu (Discussion #9)
- **Six accessible sticky tabs (`src/lib/settings.js`, `src/lib/packs.js`, `src/styles/base.css`, `tests/v02100-ui-space-and-tabbed-settings.test.js`):** Organized all twelve Settings sections into six WAI-ARIA tabs (`Appearance`, `Playback`, `Content`, `Tools`, `Storage`, `About`) pinned above the scrollable `.modal-body` with roving `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard navigation, `tabindex="0"` tabpanels in the modal focus trap, live update indicator dot on `About`, remembered last regular tab, deep-linking (`openSettings({ tab, focusUpdates })`), exact-target deferred update-focus cancellation, persistent form state across tab switches, and hidden-panel guarding for async Media Pack export dialogs.

## 0.2.99 - 2026-12-26

Combined playback, lock, artwork, update, and Computer browsing release fixing the Computer media PIN/password unlock gate, adding optional horizontal video flip and `-10s` / `+10s` skip controls across HTML5, MPV, and Browser playback, eliminating station-logo flashes during Now Playing Song Art transitions, adding opt-in startup update checks with a topbar indicator, and adding `Inline`, `Compact bar`, and `Top cards` subfolder layouts for mixed Computer folders (Issue #11 & Discussion #9).

### Computer Media Lock Unlock Fix (Issue #11)
- **Fixed lock gate dismissal & direct Settings unlock (`src/modes/computer.js`, `src/lib/computer-lock.js`, `src/lib/settings.js`, `src/modes/library/filter.js`, `src/modes/library/computer.js`, `src/modes/library/index.js`, `src/modes/library/render.js`, `tests/v0299-computer-lock-unlock.test.js`):** Removed `.computer-lock-gate` during `destroyGate()` so unlocking reveals `.computer-root` cleanly instead of leaving the full-height overlay on top, added a monotonic `lockGeneration` guard and live-settings check so stale async PBKDF2 completions or cancelled forms cannot unlock after a concurrent lock/close, added a direct **Unlock** button under **Settings -> Content**, eliminated the premature lock flash when saving or changing a password, and kept locked Computer favorites, counts, and detail views consistently hidden across Library while locked.

### Video Horizontal Flip & `-10s` / `+10s` Skip Controls (Issue #11)
- **Player bar controls & Settings toggles (`src/index.html`, `src/styles/base.css`, `src/styles/wide-waveform.css`, `src/lib/state.js`, `src/lib/settings.js`, `src/lib/player.js`, `src/lib/player-ui.js`, `src/lib/player-browser-sync.js`, `src/lib/player-computer.js`, `src/lib/computer-tracks.js`, `src/lib/stream-captions.js`, `src/modes/now-playing.js`, `tests/v0299-flip-and-skip.test.js`):** Added `#player-skip-back` (`-10s`) and `#player-skip-forward` (`+10s`) flanking Play/Stop and `#player-flip` (horizontal mirror toggle) between `#player-meter` and `#player-time`, with `showSkipButtons` and `showVideoFlipButton` switches under **Settings -> Playback** (default on) and zero-phantom-gap grid compaction across full/live/compact/stack/wide-waveform layouts. HTML5 flipped video disables mirrored native controls, keeps active `TextTrack` captions mirrored upright in `#video-flip-cues`, and supports Spacebar play/pause cleanly.
- **Native MPV & Browser tab parity (`worldmedia_mpv_player.py`, `worldmedia_mpv_host.py`, `worldmedia_routes_mpv.py`, `src/lib/mpv-client.js`, `src/lib/mpv-playback.js`, `worldmedia_browser.py`, `worldmedia_routes_browser.py`, `worldmedia_browser_scripts/browser_eq_media.js`, `src/lib/browser-client.js`, `tests_python/test_mpv.py`, `tests_python/test_mpv_routes.py`, `tests_python/test_browser_tab.py`):** Added MPV `vf=hflip` (`set_flip_h`), `flip_h`/`seekable` snapshot reporting, cross-reload request sequencing/cancellation (`X-WorldMedia-Mpv-Client`/`X-WorldMedia-Mpv-Seq`), Browser `video_flip` across open shadow trees and same-origin iframes with SPA reconciliation and strict `videoWidth > 0 && videoHeight > 0` gating, and rapid seek accumulation with bounded acknowledgment and rollback on failure.

### Seamless Now Playing Song Art Transitions (Discussion #9)
- **Eliminated station-logo flashes between songs (`src/modes/now-playing.js`, `src/styles/now-playing.css`, `tests/now-playing-tab.test.js`, `tests/v0299-discussion9-features.test.js`):** Held the outgoing song cover across both main cover + backdrop and **Beside info** placements while the next song's artwork lookup is in flight on the same station, separated station identity from station-logo artwork identity so late-resolving station logos update quietly behind active song art, added `.np-song-art-fade` crossfade for **Beside info** replacements, and restored station artwork smoothly only when the next song has no cover, playback pauses, Song Art is disabled, or the station changes.

### Opt-in Check for Updates on Open (Discussion #9)
- **Startup update check & topbar badge (`src/lib/update-status.js`, `src/lib/state.js`, `src/lib/settings.js`, `src/main.js`, `src/index.html`, `src/styles/base.css`, `tests/v0299-discussion9-features.test.js`):** Added `checkUpdatesOnStartup` (default `false`) in **Settings -> About**, running a single silent idle check on open when enabled, coordinating startup and manual checks through a shared session cache, displaying a clickable topbar `Update vX.Y.Z` indicator (and subtle Settings dot) that opens Settings directly to the Updates row with cached release info, gating install actions until backend status syncs, using semantic version comparison to preserve verified staged updates, and safely restoring focus when responsive/updated controls hide.

### Computer Mixed-Folder Subfolder Layouts (Discussion #9)
- **Inline, Compact bar & Top cards subfolder layouts (`src/lib/state.js`, `src/modes/computer.js`, `src/modes/computer-browse.js`, `src/modes/computer-file-grid.js`, `src/modes/computer-albums.js`, `src/styles/computer.css`, `tests/v0299-discussion9-features.test.js`):** Added persistent `computerFolderLayout` (`'inline'` default, `'compact'`, `'cards'`) with a `Folders:` selector in mixed Computer folder headers (folders containing both subfolders and direct files). In `Grid` and `Large` views, **`Inline`** merges subfolders directly at the front of the unified thumbnail grid with unmistakable `Folder` corner emblems, folder artwork, favorite stars, EQ pins, shuffle indicators, rename actions, and zero wasted right-hand space; **`Compact bar`** (also used by `Inline` in `List` view) renders subfolders as a sleek wrapping strip of thin single-line folder chips; and **`Top cards`** keeps the classic split card row. Preserves file-relative playback/sorting/multi-select/drag/reorder indices, folder focus and file scroll anchors across layout/view switches and rescans, and automatic rename popover cleanup.

## 0.2.98 - 2026-12-26

Computer tab reliability and polish release adding full embedded WebP cover art detection and extraction across MKV/MKA/WebM, MP4/M4V/MOV, M4A/M4B, and ID3 audio files, fixing local folder rescan stalls and premature `"0 found"` status when offline folders are present, tightening subfolder-to-files spacing in split folder views, and fixing video `Resume` pill alignment on Grid and Large thumbnail cards (Issue #10 & Discussion #9).

### Embedded WebP Cover Art Support (Issue #10)
- **In-process MKV/MP4/MOV/M4V/ID3 WebP detection & extraction (`worldmedia_computer_art.py`, `worldmedia_computer_probe.py`, `worldmedia_computer_tags.py`, `worldmedia_computer_library.py`, `tests_python/test_computer_art.py`, `tests_python/test_computer_probe.py`, `tests_python/test_computer_tags.py`, `tests_python/test_computer_library.py`):** Added bounded EBML `Attachments` parsing (direct, primary/secondary `SeekHead`, and unindexed trailing attachments with strict unknown-size checks and primary-cover ranking), extended MP4/QuickTime `covr` parsing to `.mp4`/`.m4v`/`.mov` (supporting FullBox and legacy `meta` plus `covr` data types `0` and `28`), added 12-byte `RIFF....WEBP` magic sniffing in `worldmedia_computer_tags.py`, recognized MKV image `attachment` streams in `probe_fields`, enabled fast deadline-bounded in-process cover verification on manual rescans without spawning FFprobe, and added implicit embedded-cover discovery on upgraded legacy video rows (with separate cover/frame cache and failure keys and bounded in-memory confirmed-absence tracking).

### Local Folder Rescan Reliability (Issue #10)
- **Parallel offline-folder probing, spin-up grace & walking status (`worldmedia_computer.py`, `worldmedia_computer_library.py`, `src/modes/computer.js`, `tests_python/test_computer_library.py`, `tests/computer-file-views-and-sorting.test.js`):** Added `folder_ids` batch probing to `ComputerFolders.list()` so multi-folder scans probe all saved folders concurrently instead of sequentially blocking on offline drives, added spin-up grace (`timeout_scale=3.0`) on targeted single-folder rescans, raised `_DIRECTORY_TIMEOUT` from `2.0s` to `8.0s` for spinning-up local hard drives, and suppressed premature `"0 found"` text while `phase === 'walking'` before files are counted.

### Folder Grid Spacing & Video Resume Pill Alignment (Discussion #9)
- **Eliminated half-screen folder gap & title-overlapping Resume pill (`src/styles/computer.css`, `tests/computer-file-views-and-sorting.test.js`):** Sized `.computer-album-page > .computer-album-scroll` above visible file tables/grids with `flex: 0 1 auto` and `max-height: min(46%, calc(var(--computer-card-height, 230px) * 2 + 18px))` so 1-row subfolder strips sit right above the files, and anchored `.computer-file-card > .computer-video-resume` via `container-type: inline-size` (`cqw`) inside the lower edge of `4:3`, `1:1`, and `2:3` thumbnails so it never overlaps titles at any width.

## 0.2.97 - 2026-12-26

Computer tab browsing upgrade enabling click-to-sort headers across all remaining Computer tables (Video/Audiobook folders, TV Show episodes, Audiobook chapters/files, Genres, plus non-destructive 3-state sorting on Favorites and Playlists) and adding persistent **`List` | `Grid` | `Large`** virtualized thumbnail views for individual files with embedded artwork, synced sorting, multi-select, and full card controls (Discussion #9).

### Computer Table Header Sorting & File Thumbnail Views (Discussion #9)
- **Complete Computer table header sorting (`src/modes/computer-table.js`, `src/modes/computer-columns.js`, `src/modes/computer-browse.js`, `src/modes/computer-favorites.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer-window.js`, `tests/computer-file-views-and-sorting.test.js`):** Generalized `computerTableSort()` and wired click-to-sort headers for Video folders (`Title`, `Year`, `Length`, `Size`, `Quality`, optional `Format`), Audiobook folders, Show episodes, Audiobook chapters/files, Genres, and non-destructive 3-state (`asc -> desc -> custom`) sorting on Favorites and Playlists while keeping inline header sort buttons focused across keyboard re-sorts.
- **Virtualized `List` | `Grid` | `Large` file thumbnail views (`src/modes/computer-file-grid.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-favorites.js`, `src/modes/computer.js`, `src/lib/state.js`, `src/styles/computer.css`, `tests/computer-file-views-and-sorting.test.js`):** Added `settings.computerFileView` (`'list' | 'grid' | 'large'`) and a toolbar view switcher for file-list screens (Video/Music/Audiobook folders, All videos, Songs, Album tracks, Artist songs, Show episodes, Favorites) featuring embedded artwork / cached video thumbnails, high-resolution `Large` art, synced inline sort controls, preserved sort/file anchors/Favorites list filters across view switches, active playing highlight, Ctrl/Shift multi-select & drag-to-playlist, A-Z index clearance, offline cached art, live technical codec badges, and Favorites category pills & custom-order reordering.

## 0.2.96 - 2026-12-25

Now Playing floating video dock fix restoring click-to-move and drag-to-snap placement (`bottom-right` / `bottom-center` / `bottom-left`) for both native MPV and HTML5 video on the Now Playing tab, along with position-aware Now Playing Options clearance and MPV overlap protection for the Wikipedia article editor (Issue #10).

### Movable Floating Video Dock on Now Playing (Issue #10)
- **Unlocked Now Playing dock placement (`src/styles/base.css`, `tests/video-position.test.js`):** Narrowed the fixed-stage placement lock (`--dock-position-display: none; --dock-position-count: 0`) to `[data-mode="tuner"]` and `:fullscreen` so the floating MPV and HTML5 video docks on Now Playing show the Move button and reposition smoothly across `bottom-right`, `bottom-center`, and `bottom-left`.
- **Position-aware Now Playing Options & Wikipedia editor MPV clearance (`src/styles/now-playing-options.css`, `src/lib/player.js`, `tests/mpv-dock.test.js`, `tests/video-position.test.js`):** Kept `.np-options` anchored on the right whenever the video dock is moved to `bottom-left` or `bottom-center` (constraining width beside centered docks from `820px`/`980px` up and subtracting `--wide-waveform-h` and `--np-surprise-h` when narrowed above the dock), and added `.np-wiki-editor` to `mpvOverlayOpen()` so the native MPV surface yields whenever it overlaps an open Wikipedia article editor.

## 0.2.95 - 2026-12-24

Now Playing layout polish anchoring **`Beside info`** song cover art in the station header row beside the station title and Categories controls so it stays aligned on wide monitors without pushing the Song line or LED meter down (Discussion #9).

### Now Playing `Beside info` Song Art Alignment (Discussion #9)
- **Header-anchored secondary song art (`src/modes/now-playing.js`, `src/styles/now-playing.css`, `tests/now-playing-tab.test.js`):** Wrapped the station kind/title/category header with `.np-song-art` inside `.np-info-head` (`max-width` aligned with `.np-meter`, `flex: 0 1 auto` header main column, reserved header-matched height `clamp(56px, 6.8cqmin, 108px)` in `side` mode) so discovered song cover art sits snugly beside the station header without floating into far-right empty space or vertically shifting the Song row, LED meter, Stream details, or Wikipedia panel.

## 0.2.94 - 2026-12-24

Christmas feature release adding drag-and-drop and keyboard position sorting for Browser pins, an optional PBKDF2-SHA256 PIN/password lock for Computer media, and Windows monitor wake-lock plus Sleep timer monitor-off controls (Issue #11).

### Browser Pin Sorting, Computer Media Lock & Monitor Sleep Controls (Issue #11)
- **Position sorting for Browser pins (`worldmedia_browser_store.py`, `worldmedia_routes_browser.py`, `worldmedia_server.py`, `src/lib/browser-client.js`, `src/modes/browser.js`, `src/modes/browser-dashboard.js`, `src/styles/browser.css`, `tests_python/test_power_and_pins.py`, `tests/v0294-christmas-features.test.js`):** Added `BrowserBookmarkStore.reorder()` and authenticated `POST /api/v1/browser/bookmarks/reorder` plus drag-and-drop and `Alt+ArrowLeft`/`Alt+ArrowRight` keyboard reordering with crisp insertion markers on both the top Browser shortcuts bar and the Home Dashboard Pinned Shortcuts tiles.
- **Optional Password / PIN lock for Computer media (`src/lib/computer-lock.js`, `src/modes/computer.js`, `src/lib/settings.js`, `src/lib/player.js`, `src/modes/tuner.js`, `src/lib/state.js`, `src/styles/computer.css`, `tests/v0294-christmas-features.test.js`):** Added opt-in PIN/password protection (salted PBKDF2-SHA256 digest stored locally, never plaintext; session-scoped unlock) with Set / Change / Remove / Lock now controls in Settings -> Content, a full unlock gate and quick Lock button in the Computer tab, playback blocking in `player.js`, and locked Computer band hiding in `tuner.js`.
- **Keep monitor awake & Sleep timer monitor-off controls (`worldmedia_power.py`, `worldmedia_server.py`, `worldmedia_mpv_player.py`, `worldmedia_mpv_host.py`, `worldmedia_routes_mpv.py`, `src/lib/power-client.js`, `src/lib/sleep-timer.js`, `src/lib/mpv-playback.js`, `src/main.js`, `src/lib/settings.js`, `tests_python/test_power_and_pins.py`, `tests/v0294-christmas-features.test.js`):** Added persistent-thread Windows `SetThreadExecutionState` and non-blocking `SC_MONITORPOWER` monitor-off support behind authenticated `POST /api/v1/system/power`, live MPV `stop-screensaver` synchronization, and **Keep monitor awake during playback** plus **Turn off monitor when Sleep timer ends** switches in Settings -> Playback.

## 0.2.93 - 2026-12-24

Live radio reliability, cover art, and MPV fixes adding low-latency MSE live MP3 playback (cutting MP3 station startup from 15s timeouts to ~0.4-1.1s), smarter iTunes song-art matching with keyless Deezer fallback, a `Main cover` / `Beside info` song-art placement option with smooth cross-fade and reveal transitions in Now Playing, localized Windows `tar.exe` archive auditing, and PowerShell/WinGet/Scoop/Registry `PATH` MPV detection (Issue #10 & Discussion #9).

### Live MP3 Radio Fast-Start via MSE (Issue #10 & Discussion #9)
- **MSE live MP3 audio pipeline (`src/lib/live-mp3-mse.js`, `src/lib/player.js`, `tests/live-mp3-mse.test.js`):** Added `createLiveMp3Mse` and `shouldTryLiveMp3Mse` to feed same-origin live `audio/mpeg` relay responses directly into `MediaSource` + `SourceBuffer('audio/mpeg')` with rolling 30s buffer eviction, `QuotaExceededError` recovery, paused backpressure, clean teardown on stop/switch, and automatic fallback to native `<audio src>` for non-MP3 codecs (`AAC`, `OGG`, `Opus`, `FLAC`) or finite `Content-Length` streams - resolving Chromium/WebView2's 15+ second live MP3 demuxer stall while preserving Web Audio EQ, visualizer taps, ICY Now Playing metadata, and live recording.

### Song Album Art Matching, Deezer Fallback & Placement/Transitions (Discussion #9)
- **Relevance-scored iTunes lookup + Deezer fallback (`src/lib/song-artwork.js`, `worldmedia_server.py`, `tests/song-artwork.test.js`, `tests_python/test_catalog_routes.py`):** Broadened edition/version cleanup (`Radio Edit`, `Single Version`, `Album Version`, `2011 Remaster`, `Acoustic`, `Deluxe`, `Extended`, `Explicit/Clean`, `From ...`), normalized apostrophes/`&`/leading `"The "`, added primary-artist collaboration matching and exact swapped `"Song - Artist"` fallback (still rejecting rearranged titles and unsafe URLs), raised query limit to 10, allowlisted `api.deezer.com`, and added automatic keyless Deezer fallback with strict `dzcdn.net`/`deezer.com` HTTPS validation.
- **Song art placement (`Main cover` / `Beside info`) & smooth transitions (`src/modes/now-playing.js`, `src/modes/now-playing-options.js`, `src/lib/now-playing-background.js`, `src/lib/state.js`, `src/styles/now-playing.css`, `src/styles/now-playing-options.css`, `tests/now-playing-tab.test.js`, `tests/now-playing-background.test.js`):** Added `nowPlayingSongArtPlacement` (`'main'` | `'side'`) chips under **Song cover art** in Now Playing Options. **`Main cover`** cross-fades cleanly (`320ms`) between station artwork and discovered song art; **`Beside info`** retains custom Web Radio station artwork in the main hero frame and backdrop while showing discovered song art as a framed secondary tile beside the Song info panel (`280ms` reveal, all motion disabled under `prefers-reduced-motion: reduce`).

### MPV Localized Archive Audit & PowerShell Detection (Discussion #9)
- **Localized `tar.exe` listing audit & PowerShell MPV discovery (`worldmedia_mpv.py`, `tests_python/test_mpv.py`):** Generalized `_TAR_LISTING_RE` to parse localized Windows `tar.exe -tvf` dates (Spanish, French, German, Japanese, Korean, day-first, ISO, numeric) while preserving strict member path/link/device/size/count auditing; allowed resolved-target `mpv.com` console fallback for symlinked system installs (`WinGet`, `Scoop`) in `probe_mpv`; and scanned fresh Windows Registry `Path` (`HKCU`/`HKLM`) plus standard PowerShell/package-manager MPV directories in `discovery_candidates()`.

## 0.2.92 - 2026-12-23

Live radio reliability and usability release adding fast MP3 frame alignment, resilient radio recording reconnects and immediate relay flushing, right-click station Details/Edit without playback, optional live-radio song album art in Now Playing, double-click empty space to navigate up in Computer Folders, and a skippable first-run Guided Tour (Discussion #9).

### Live Radio Streaming, Recording, Right-Click Edit & Song Cover Art (Discussion #9)
- **MP3 live-stream frame alignment & live range hygiene (`worldmedia_icy.py`, `worldmedia_server.py`, `worldmedia_routes_catalog.py`, `tests_python/test_adts_align.py`, `tests_python/test_icy_metadata.py`):** Added `Mp3Aligner` (MPEG-1/2/2.5 Layer III + VBR confirmation with bounded byte/time fallback) to `relay_frame_aligner` for `audio/mpeg` streams so MP3 radio starts promptly on a clean frame boundary like AAC, and stripped `Accept-Ranges` on endless streams without `Content-Length`.
- **Resilient live radio recording (`worldmedia_recording.py`, `worldmedia_routes_catalog.py`, `worldmedia_media.py`, `tests_python/test_recording.py`, `tests_python/test_recording_integration.py`):** Enabled immediate `iter_available` flushing on live audio capture relays (eliminating 64 KiB stalls on 32-64 kbps streams), raised FFmpeg `-rw_timeout` to 30s with `-reconnect_on_network_error 1`, `-reconnect_on_http_error 408,429,500,502,503,504`, and `-reconnect_delay_max 10`, added `-reconnect_at_eof 1` strictly for direct endless live audio relays (preserving clean EOF on finite audio and graceful `q` stop), and verified capture token protection during multi-hour recordings.
- **Right-click station card to open Details/Edit (`src/modes/library/render.js`, `tests/favorite-categories-ui.test.js`):** Bound `contextmenu` on Library, Favorites, and My Playlists cards to open the right-side detail/edit panel without starting playback, while keeping `.card-eq` pin-clear and interactive form/button right-clicks intact.
- **Optional live radio song album art in Now Playing (`src/lib/song-artwork.js`, `src/modes/now-playing.js`, `src/modes/now-playing-options.js`, `src/lib/now-playing-background.js`, `src/lib/state.js`, `worldmedia_server.py`, `worldmedia_catalog.py`, `tests/song-artwork.test.js`, `tests/now-playing-tab.test.js`, `tests/now-playing-background.test.js`, `tests_python/test_catalog.py`, `tests_python/test_catalog_routes.py`):** Added keyless iTunes Search cover-art lookup via the allowlisted proxy (strict relevance matching, HTTPS `mzstatic.com`-only upgrade, 64-entry LRU cache, abort-safe stale cancellation, seamless fallback to station logo) and a **Song cover art** toggle (`nowPlayingSongArt`, default on) in Now Playing Options.

### Computer Folder Empty-Space Back & First-Run Guided Tour (Discussion #9)
- **Double-click empty space to go up a folder (`src/modes/computer-music-panel.js`, `src/modes/computer-browse.js`, `src/modes/computer.js`, `tests/computer-folder-tree.test.js`, `tests/computer-browser.test.js`, `tests_python/test_computer_drop_layout.py`):** Double-clicking empty space inside nested Computer folder views navigates up one folder level without focusing a subfolder row or sticking its EQ highlight, while keeping the Back button visible for keyboard/touch users.
- **Skippable first-run Guided Tour (`src/lib/guided-tour.js`, `src/styles/guided-tour.css`, `src/index.html`, `src/main.js`, `src/lib/settings.js`, `src/modes/about.js`, `src/lib/state.js`, `src/lib/player.js`, `tests/guided-tour.test.js`, `tests/mpv-dock.test.js`):** Added an accessible 7-step spotlight walkthrough shown once on brand-new profiles (never interrupting existing profiles on upgrade), skippable via button or `Escape`, yielding cleanly to native MPV playback, and replayable anytime from Settings or About.

## 0.2.91 - 2026-12-23

Computer tab polish deduplicating `Recently added` music albums and movies (handling offline/multi-folder duplicates and artist-prefixed album-tag splits) and preventing the subfolder row `EQ` button from staying highlighted after clicking Back with the mouse (Issue #10).

### Computer Recently Added Deduplication & Folder Back Focus Fixes (Issue #10)
- **Deduplicate `Recently added` music & movies (`src/lib/computer-catalog.js`, `src/modes/computer.js`, `tests/computer-catalog.test.js`, `tests/computer-docked-rail.test.js`):** Added `recentMusicAlbums` and `recentMovieEntries` to deduplicate `Recently added` entries across multiple saved folders (preferring online copies via live folder availability and invalidating overview caches when roots connect/disconnect) and collapse artist-prefixed album-tag splits (e.g., `"Artist - Album"` vs `"Album"` for the same artist, including Unicode separators) into the fuller representative album while keeping distinct editions, different artists, distinct `"Unknown album"` directories, and different-year movie remakes separate.
- **Prevent stuck subfolder `EQ` button highlight on pointer Back (`src/modes/computer-music-panel.js`, `src/modes/computer-browse.js`, `tests/computer-folder-tree.test.js`, `tests_python/test_computer_drop_layout.py`):** Kept focus off subfolder table rows when clicking **Back** via mouse, touch, or pen at any folder depth (preventing `:focus-within` from keeping `.computer-eq-row` highlighted) while preserving scroll/tree state, keyboard `Enter`/`Space` Back focus restoration, and closing anchored EQ quick menus when leaving a folder.

## 0.2.90 - 2026-12-23

Computer folder panel polish preserving manual subfolder collapse overrides across rescans when `Always expand subfolders` is enabled and aligning subfolder `Year` badges into a straight vertical column regardless of song-count digit width (Issue #10).

### Computer Folder Rescan & Year Column Alignment Fixes (Issue #10)
- **Preserve manual subfolder collapse across rescans (`src/modes/computer-music-panel.js`, `src/modes/computer-browse.js`, `tests/computer-folder-tree.test.js`):** Preserved full and partial manual collapse overrides when `Always expand subfolders` (`computerFoldersExpandLock`) is active across panel **Rescan**, Folders-dialog **Rescan**, **Rescan all folders**, forced refreshes, intermediate flat scan snapshots, folder renames, and followed folders in the docked rail; clicking **Expand all subfolders** restores automatic expansion for newly added subfolders, and flat folders gaining their first subfolder continue to expand automatically.
- **Aligned subfolder `Year` badge column (`src/styles/computer.css`, `tests/computer-folder-tree.test.js`):** Gave `.computer-directory-name .computer-quiet` a fixed `84px` single-line ellipsis column so `Year` badges, `+ Year` pills, and inline year editors align along straight vertical edges regardless of single-digit, double-digit, or longer song counts.

## 0.2.89 - 2026-12-22

Computer subfolder sort polish disallowing accidental folder reorders while on `A-Z` or `Year` so saved `Custom` orders are never overwritten, and blinking the `Custom` sort button as guidance when a move is rejected (Discussion #9).

### Computer Subfolder Sort Guard & `Custom` Button Hint (Discussion #9)
- **Protect saved `Custom` order in `A-Z` / `Year` (`src/lib/computer-folder-order.js`, `src/modes/computer-browse.js`, `src/modes/computer-table.js`, `src/styles/computer.css`, `tests/computer-folder-order.test.js`, `tests/computer-folder-tree.test.js`):** Blocked sibling drag-and-drop and `Alt+ArrowUp` / `Alt+ArrowDown` subfolder reordering whenever the parent folder's active sort mode is `alpha` (`A-Z`) or `year` (verifying against the latest saved mode so stale rows cannot overwrite `Custom` order), suppressed drop insertion bars on disallowed sibling targets, added a two-pulse `Custom` button blink hint (`is-reorder-hint` with `prefers-reduced-motion` and `forced-colors` fallbacks plus polite `role="status"` announcements for outer and nested folders), and kept folder-to-playlist dragging working across siblings without false hints.

## 0.2.88 - 2026-12-22

MPV video usability and Computer folder organization release keeping MPV visible beside Equalizer/`EQ ^`, restoring Computer tab video drag/move arrows with a docked rail, fixing Tuner HEVC H.265 stuck loading screens (Issue #10), shortening the playlist `Export` button label, and adding `A-Z`, `Year` (with inline year editing), and `Custom` drag-and-drop sorting for Computer subfolders (Discussion #9).

### MPV Dock, EQ Placement & Tuner HEVC Fixes (Issue #10)
- **EQ & `EQ ^` smart placement with live MPV (`src/lib/player.js`, `src/lib/eq-placement.js`, `src/lib/eq-overlay.js`, `src/lib/eq-quick-menu.js`, `tests/eq-quick-menu.test.js`, `tests/mpv-dock.test.js`):** Checked MPV occlusion against the actual `.eq-modal` / `.eq-quick-menu` geometry and shifted EQ overlays clear of `#video-dock` on open/resize/move when room exists, while still yielding MPV cleanly on unavoidable overlap or open native `<select>` menus and keeping MPV keyboard shortcuts yielded whenever EQ is open.
- **Always-available Computer video move arrows (`src/styles/base.css`, `src/lib/player.js`, `src/modes/computer-music-panel.js`, `tests/video-position.test.js`, `tests/computer-docked-rail.test.js`):** Kept `.video-dock-pos-btn` visible in Computer mode even when `.has-docked-rail` is active so both MPV and HTML5 videos can be dragged/snapped to `bottom-right`, `bottom-center`, or `bottom-left`, releasing right-rail width and bottom reservation whenever parked away from the right.
- **Tuner HEVC/H.265 MPV reveal & poll recovery (`src/lib/player.js`, `src/lib/mpv-playback.js`, `worldmedia_mpv_player.py`, `tests/mpv-playback.test.js`, `tests_python/test_mpv.py`):** Made `FIRST_FRAME_SAFETY_MS` and advancing-clock reveals reachable when `video_ready === false`, allowed `source_aspect` readiness fallback once `presenting` and positive `time-pos` are observed on hidden initial HWNDs (guarding audio-only, loading, EOF, and switched items), and retried unconfirmed visible bounds on status polls.

### Computer Subfolder Sorting, Year Editing & `Export` Label (Discussion #9)
- **Subfolder `A-Z` / `Year` / `Custom` order & inline year editor (`src/lib/computer-folder-order.js`, `src/modes/computer-browse.js`, `src/modes/computer-folders.js`, `src/modes/computer-table.js`, `src/modes/computer-window.js`, `src/styles/computer.css`, `src/lib/profile-storage.js`, `worldmedia_runtime.py`, `worldmedia_packs.py`, `tests/computer-folder-order.test.js`, `tests/computer-folder-tree.test.js`, `tests_python/test_packs.py`):** Added per-folder `A-Z`, reversible `Year` (auto-detected from unanimous track year tags + clickable inline `1000..2999` year overrides), and `Custom` sibling drag-and-drop / `Alt+Arrow` keyboard reordering in the Computer folder panel, synced `Play folder` and `Shuffle` playback order, and persisted preferences in local profiles/backups while excluding them from public Media Packs.
- **Shorter `Export` button label (`src/modes/computer-playlist-view.js`, `tests/computer-session-playlists.test.js`):** Renamed the Computer playlist `Export .m3u8` button text to `Export` while preserving UTF-8 `.m3u8` output and accessible `.m3u8` tooltip/label.

## 0.2.87 - 2026-12-20

Playlist portability and Browser fullscreen release adding UTF-8 `.m3u8` export and unified `.m3u`/`.m3u8`/`.cue` import for Computer playlists (Discussion #9) plus an optional `In app` / `Whole screen` Browser video fullscreen mode (Issue #11).

### Computer Playlist `.m3u8` Export & Unified Import (Discussion #9)
- **Server-validated UTF-8 `.m3u8` export (`worldmedia_playlist_export.py`, `worldmedia_routes_computer.py`, `worldmedia_server.py`, `src/lib/computer-client.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer.js`, `tests_python/test_playlist_export.py`):** Added `POST /api/v1/computer/playlist/export` and the **`Export .m3u8`** button in Computer playlists (enabled on locked playlists too), resolving only server-indexed library paths with atomic temp-file writes to Downloads, collision-safe naming, UTF-8 `#EXTM3U`/`#EXTINF` encoding for Unicode names and paths, consecutive `.cue` chapter deduping, and clear skipped-track feedback for session-only dropped files.
- **Unified `Import` for `.m3u`, `.m3u8`, and `.cue` (`src/lib/computer-m3u.js`, `src/lib/cue-sheet.js`, `src/lib/playlist-drop.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer.js`, `tests/computer-session-playlists.test.js`, `tests/cue-sheet.test.js`, `tests/playlist-drop.test.js`):** Replaced the single-format `Import .cue` button with **`Import`** accepting `.m3u`, `.m3u8`, and `.cue` via picker or drag-and-drop (handling UTF-8 BOMs, malformed/percent-encoded `file://` URIs, absolute and relative paths, unambiguous filename matching, and lock checks including mid-import locking while keeping global Library playlist drops and `.cue` chapter playback intact).

### Optional Browser Video Full Screen (`In app` / `Whole screen`) (Issue #11)
- **Selectable Browser fullscreen mode (`worldmedia_browser.py`, `worldmedia_routes_browser.py`, `worldmedia_native.py`, `src/lib/state.js`, `src/lib/settings.js`, `src/lib/browser-client.js`, `src/main.js`, `src/modes/browser.js`, `src/styles/browser.css`, `tests/browser-tab.test.js`, `tests_python/test_browser_tab.py`):** Added persistent `browserVideoFullscreen` preference (`in-app` default vs `whole-screen`) synced across Browser Options (`...`), Settings, startup, and backend `BROWSER_HOST`. Wired child WebView2 `ContainsFullScreenElementChanged` on the WinForms UI thread with shared window-restore state between main and Browser WebView2 controls, caching incoming docked bounds and cleanly restoring window geometry and Z-order on exit, `Esc`, tab hide, mode toggle, or close.

## 0.2.86 - 2026-12-20

Player-bar interaction polish release tightening the playing track/station title hitbox so empty space to the right of the title no longer registers hover or click actions (Issue #10).

### Tight Player-Bar Track Title Hitbox (Issue #10)
- **Shrink-wrapped `#player-title` hitbox & neighbor target polish (`src/styles/base.css`, `tests/song-title-size.test.js`, `tests/player-bar-wide-title.test.js`, `tests/player-bar-start.test.js`, `tests/starred-songs.test.js`):** Added `align-self: flex-start; max-width: 100%` on `.player-title` so short titles hug their text width (clicks and hovers in blank bar space to the right no longer underline or activate click-to-locate / Browser jump) while long titles preserve ellipsis truncation across all viewports; preserved at least 42 px title width in the tightest one-row layout beside both Favorites buttons and prevented `#player-song-star`'s 24x24 px target from intercepting clicks on `.player-title`.

## 0.2.85 - 2026-12-20

Startup reliability and performance release eliminating multi-minute Windows launch stalls caused by synchronous cache pruning on populated portable folders.

### Fast Non-Blocking Startup & Hardened Cache Pruning
- **Single-pass `os.scandir()` + handle-pinned cache pruning & async startup (`worldmedia_cache_policy.py`, `worldmedia_cache_fs.py`, `worldmedia_native.py`, `worldmedia_server.py`, `worldmedia_computer_precache.py`, `tests_python/test_cache_policy.py`):** Replaced per-file `Path.resolve()` and redundant `os.lstat()` / second-pass `cache_stats()` walks with verified directory-handle-anchored `os.scandir()` traversal and handle-pinned unlinks/rmdirs (rejecting symlinks, junctions, and ancestor rename races with zero per-file `Path.resolve()` calls); bound the HTTP server before pruning; capped pre-WebView2 browser-cache pruning to 1.5 seconds (skipped in headless mode); moved app-cache pruning onto a background daemon thread with cooperative shutdown cancellation before service teardown; and added regression coverage for symlink/junction/rename-race safety, stats accuracy, cancellation, deadlines, and startup ordering.

## 0.2.84 - 2026-12-20

Settings polish release removing the duplicate background progress bar on the main Settings page while exporting a Media Pack (Issue #10).

### Single Clean Progress Bar for Media Pack Export (Issue #10)
- **Modal-only Media Pack export progress & hardened handoff (`src/lib/packs.js`, `src/lib/settings.js`, `src/styles/base.css`, `tests/packs.test.js`):** Stopped activating `#pack-settings-status` (`data-state="busy"`) in the background while the **Export media pack** modal is open and showing its own live spinner, elapsed timer, and progress bar; kept `#pack-settings-status` busy progress intact for non-modal playlist loading and pack imports; avoided duplicate background error banners behind the open modal while identifying and focusing invalid fields; transferred progress cleanly to Settings on programmatic mid-export dialog close without flashing busy on normal completion; and fixed stale progress on detach/disposal and post-close focus restoration.

## 0.2.83 - 2026-12-20

MPV setup reliability release hardening `mpv --version` detection on Windows so installing or selecting MPV no longer triggers false version output errors (Issue #11).

### Hardened MPV Install & Version Probe (Issue #11)
- **Robust MPV version parsing, probe isolation, and `mpv.com` fallback (`worldmedia_mpv.py`, `tests_python/test_mpv.py`):** Passed `--no-config` and case-insensitively stripped `MPV_VERBOSE`, `MPV_LEAK_REPORT`, and `MPV_HOME` during version probing, capped stdout/stderr capture to 64 KiB per stream, parsed verbose `[cplayer]` prefixes, UTF-8 BOMs, CRLF, leading warnings, and `stderr` fallback while strictly rejecting non-mpv banners, added bounded retries for transient Windows antivirus `PermissionError` locks, added verified sibling `mpv.com` fallback when GUI-subsystem `mpv.exe` returns exit code `0` with empty/unparseable output (without masking nonzero exits), preferred sibling `mpv.exe` on Windows `PATH` when `shutil.which("mpv")` resolves `mpv.com`, and distinguished empty-output, invalid-output, and nonzero-exit probe failures cleanly without leaking paths or raw output.

## 0.2.82 - 2026-12-20

Smart Playlist balance and Tuner Tone Knobs polish release giving each selected artist and genre equal weight in Smart Playlists and eliminating the horizontal pixel shift when toggling Tuner Tone Knobs (Issue #10).

### Balanced Smart Playlists & Zero-Shift Tuner Tone Knobs (Issue #10)
- **Equal-weight Smart Playlist selection mixing (`src/lib/computer-smart-playlist.js`, `src/modes/computer-playlist-view.js`, `tests/computer-smart-playlist.test.js`, `tests/computer-session-playlists.test.js`):** Replaced flat union sampling with balanced per-selection bucket draws so every selected Artist/Band and Genre gets an equal randomized turn (e.g., `8/8/9` across skewed 120/80/11 pools for 25 tracks) with zero duplicates, clean handling of overlapping tracks and exhausted buckets, balanced **Hours** mode, preserved artist-variety separation, and matching live previews.
- **Zero-shift Tuner Tone Knobs toggle (`src/styles/tuner.css`, `src/modes/tuner-tone-knobs.js`, `src/modes/tuner-layout.js`, `tests/issue6-steady-dial.test.js`, `tests/tuner-tone-knobs.test.js`, `tests/tuner-layout.test.js`):** Positioned `.tuner-tone-column` out of normal flow with non-blocking pointer pass-through so toggling Tone Knobs never spawns a temporary root scrollbar or shifts the Tuner stage/controls (`0.000 px` shift verified across 6 viewports and scrollbar styles), and tightened compact `720x640` fit so all three knobs stay non-overlapping and accessible.

## 0.2.81 - 2026-12-19

Tuner stability and Smart Playlist mixing release eliminating Tuner dial glitches and movement when selecting media (Issue #10) and making Smart Playlist Artists/Bands and Genres additive so you can freely mix specific artists alongside genres (Discussion #9).

### Steady Tuner Dials & Additive Smart Playlists (Issue #10 & Discussion #9)
- **Rock-steady Tuner dials on media selection (`src/styles/tuner.css`, `src/styles/base.css`, `src/modes/tuner.js`, `src/modes/tuner-layout.js`, `tests/issue6-steady-dial.test.js`, `tests/issue4-feedback.test.js`):** Reserved consistent drawer clearance independent of the `380 ms` `--player-h` transition (including stacked `120 px`, capture-only `72 px`, and collapsed `24 px`), stabilized receiver status-line height (keeping full tooltips and live-region text), and kept hidden-list TV selection from shifting the dial horizontally while keeping HTML5/MPV docks locked in the picture slot and all player controls clickable.
- **Additive Smart Playlist matching (`src/lib/computer-smart-playlist.js`, `src/modes/computer-playlist-view.js`, `tests/computer-smart-playlist.test.js`, `tests/computer-session-playlists.test.js`):** Combined selected Artists/Bands and Genres via deduplicated `OR` union so picking artists and genres mixes tracks from every selection together, updated live summary messaging, and kept empty selections, Media Type, and Favorites-only pool scoping intact.

## 0.2.80 - 2026-12-19

Usability and polish release keeping the Now Playing LED/Wiki info card rock-steady when a floating video plays, adding smooth upward and downward playlist drag-and-drop auto-scrolling past the sticky header, clearing the stuck `X` remove highlight after pointer reordering, and sorting Smart Playlist artists and genres alphabetically by default (Issue #10).

### Steady Now Playing Layout, Upward Playlist Drag Scroll, Clean Remove `X` & Alphabetical Smart Playlists (Issue #10)
- **Steady wide Now Playing LED/Wiki card (`src/styles/now-playing.css`, `tests/issue6-ui-fixes.test.js`, `tests/now-playing-tab.test.js`):** Kept wide Now Playing card geometry, LED meter height, spacing, and Wikipedia width identical across audio, Small/Large floating video, MPV, and player drawer transitions without forcing card scrollbars, while preserving narrow stacked clearance, Surprise bar and wide-waveform clearance, and short-window card containment.
- **Upward & downward playlist drag auto-scroll + clean `X` highlight (`src/modes/computer-table.js`, `src/modes/computer-playlist-view.js`, `src/styles/computer.css`, `tests/issue10-playlist-favorites.test.js`):** Added smooth bidirectional edge auto-scroll around the sticky header and bottom edge with accurate top-row insertion markers, suppressed native drag-scroll jitter, switched `.computer-playlist-remove` highlighting from `tr:focus-within` to hover/`:focus-visible`, and preserved keyboard `Alt+Arrow` reorder and immediate `Delete` on multi-selected blocks after pointer drops.
- **Alphabetical Smart Playlist choices (`src/lib/computer-smart-playlist.js`, `tests/computer-smart-playlist.test.js`):** Changed default Smart Playlist Artists/Bands and Genres sorting from descending count to case-insensitive, numeric-aware alphabetical order while retaining item counts.

## 0.2.79 - 2026-12-19

Computer card overlay polish release fixing unstarred Favorite buttons staying permanently visible on hybrid mouse+touch Windows machines so Favorite, Rename, and EQ card buttons all appear cleanly on hover or keyboard focus (Issue #10).

### Consistent Hover-Only Computer Card Controls (Issue #10)
- **Unified hover/focus visibility for Favorite, Rename & EQ overlays (`src/styles/computer.css`, `tests/computer-browser.test.js`):** Removed the `@media (any-pointer: coarse)` override that kept unstarred `.computer-star` buttons permanently affixed on mouse-driven Windows PCs with secondary touch/pen input, unified hover/focus hiding and `140 ms` fades across Favorite, Rename, and inactive EQ card/row controls (passing pointer input through while hidden), and preserved always-visible `.is-fav` / pinned EQ indicators, pure touch-only usability, `forced-colors: active`, and `prefers-reduced-motion`.

## 0.2.78 - 2026-12-19

Major usability & polish release fixing film `Resume` visibility while watching, clarifying Now Playing `Star song` and `Copy song` actions, adding artwork click-to-locate for web radio and TV stations (Issue #10), adding live shuffle indicators on shuffling subfolders, adding a smooth player-bar drawer slide transition, adding customizable Computer table columns with horizontal wheel scroll and zero-dead-space smart resizing, and introducing the inline **Smart Playlist** builder (Discussion #9).

### Film Resume, Now Playing, Artwork Locate, Shuffle Badges, Drawer Slide, Custom Columns & Smart Playlist
- **Film `Resume` fix & Now Playing clarity (Issue #10 - `src/modes/computer-video-resume.js`, `src/lib/mpv-playback.js`, `src/modes/now-playing.js`, `src/lib/starred-songs.js`, `src/lib/song-star.js`, `src/lib/copy-labels.js`):** Hid local video `Resume` during startup, buffering, and active HTML5/MPV playback (guarding stale MPV polls) so it appears only after pause/stop/switch; updated Now Playing buttons to `Star song` / `Song starred` and `Copy song` / `Copied song`, excluded station-name variants and stream URLs from song starring, and prevented delayed clipboard writes from marking subsequent songs.
- **Web radio / station artwork locate, subfolder shuffle badge & player drawer slide (Issue #10 & Discussion #9 - `src/lib/player-locate.js`, `src/main.js`, `src/modes/library/index.js`, `src/modes/computer-shuffle-indicator.js`, `src/lib/player-drawer.js`, `src/styles/base.css`, `src/styles/computer.css`):** Enabled clicking player-bar or Now Playing artwork/title to jump straight to online stations in Favorites, My Playlists, or Library (with card reveal, focus, and detail view); added live shuffle icon indicators on shuffling subfolder rows and cards; and added a `380 ms` slide-in / slide-out player bar drawer transition with `inert` state, dock/MPV clearance sync, and `prefers-reduced-motion` support.
- **Customizable Computer table columns, horizontal wheel scroll & smart resizing (Discussion #9 - `src/modes/computer-columns.js`, `src/modes/computer-table.js`, `src/lib/settings.js`, `src/styles/computer.css`):** Added header `Columns` button and right-click menu to toggle metadata criteria (persisted via validated generic keys in `settings.computerTableColumns`), horizontal wheel scrolling when wide tables overflow (passing through cleanly at boundaries), and automatic right-side width redistribution so shrinking columns never leaves dead space.
- **Smart Playlist builder (Discussion #9 - `src/lib/computer-smart-playlist.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer.js`, `src/styles/computer.css`):** Added an inline Smart Playlist builder inside empty Computer session playlists (and a `Smart Playlist` toggle in the header) supporting media-type, artist/band, genre, and favorites-only filters, `Songs` count or `Hours` duration sliders, live pool preview, artist-varied random selection, and duplicate prevention while keeping empty-playlist drag-and-drop working.

## 0.2.77 - 2026-12-19

Local video, EQ toast, and Computer Favorites polish release enabling **Picture** adjustments on local HTML5 and MPV videos, blocking click-through on EQ pin toasts with a one-click **Undo** button on clear, disabling `#` Track sorting when no tracks have track numbers (Issue #10), and adding one-click Favorite star buttons across Computer folders, albums, collections, and right-side music panel subfolders (Discussion #9).

### Local Video Picture Controls, EQ Pin Undo, Smart Track `#` Sort & Collection Stars (Issue #10 & Discussion #9)
- **Local video Picture adjustments for HTML5 & MPV (`src/lib/picture-panel.js`, `src/lib/picture-settings.js`, `src/lib/player.js`, `src/lib/mpv-playback.js`, `src/lib/mpv-client.js`, `worldmedia_mpv*.py`, `worldmedia_routes_mpv.py`, `src/styles/base.css`):** Enabled Brightness, Contrast, Saturation, Hue, and all 5 Fit modes on local Computer videos (catalog and dropped) across HTML5 and validated MPV IPC with handoff continuity, popover positioning beside the dock, hidden local HLS quality controls, and strict local-only filtering out of portable `worldmedia.picture.v1`.
- **Non-click-through EQ toast + Undo (`src/lib/eq-quick-menu.js`, `src/lib/eq-station-pins.js`, `src/lib/eq-store.js`, `src/lib/favorite-undo.js`, `src/styles/eq.css`):** Set `pointer-events: auto` on `.eq-pin-status` to block click-through, added **`Undo`** on Computer and Library (single and batch) EQ pin clears with hover/focus timeout pause, and handled deleted presets and replacement toasts safely.
- **Disable Track `#` sorting when unnumbered (`src/modes/computer-table.js`, `src/modes/computer-browse.js`, `src/modes/computer-albums.js`, `src/lib/computer-catalog.js`, `src/styles/computer.css`):** Dynamically disabled `#` header sorting and cleared stale `aria-sort` when visible rows have no positive track numbers while keeping other columns sortable.
- **Favorite stars on Computer folders, albums & right-side music panel (`src/modes/computer-star.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-table.js`, `src/styles/computer.css`):** Added synchronized group favorite stars to Album, Artist, Genre, Folder, Show, Audiobook, and Book-group cards, detail headers, docked Folder/Genre panels, and right-side folder-tree subfolder rows with verified zero-overlap spacing and live `favorites-change` updates.

## 0.2.76 - 2026-12-18

Computer & EQ usability release fixing the EQ drop-target highlight border behind card images (Issue #10), adding zero-bleed content auto-fit and drag-resizable columns to Computer tables, clarifying the permanently visible `Favorites` and `Playlists` strip, adding right-click EQ pin clearing across Computer and Library controls, and allowing drag-and-drop of local audio/video files directly into Computer session playlists or anywhere in the app (Discussion #9).

### EQ Border Fix, Resizable Tables, Right-Click EQ Clear & Local File Drops (Issue #10 & Discussion #9)
- **Full 4-sided EQ drop-target highlight above artwork (Issue #10 - `src/styles/base.css`, `src/styles/computer.css`, `src/styles/library.css`):** Rendered `.is-eq-drop-target` on top of opaque card artwork and table rows without layout shift or clashing with picture-drop labels across Dark, Light, and forced-colors modes.
- **Auto-fitting & drag-resizable Computer table columns (Discussion #9 - `src/modes/computer-columns.js`, `src/modes/computer-table.js`, `src/styles/computer.css`):** Prevented column text bleed, measured visible row content to auto-fit columns when data fits (preserving `EQ` and `Resume` badge clearance), and added drag, double-click auto-fit, and keyboard column resizing with per-column session widths and clean pointer-capture teardown without triggering sort.
- **Permanent `Favorites` & labeled `Playlists` controls + Right-click EQ clear (Discussion #9 - `src/modes/computer.js`, `src/lib/eq-computer-controls.js`, `src/modes/library/eq-pins.js`, `src/lib/eq-quick-menu.js`):** Separated permanent `Favorites` from an explicit `Playlists` group (`+ New playlist` / `+ Playlist`), and extended right-click instant EQ pin clearing with confirmation toasts (and inherited-pin guidance) across all Computer and Library `EQ` buttons and badges.
- **Drag-and-drop local audio/video files into ephemeral playlists (Discussion #9 - `src/lib/computer-dropped-files.js`, `src/lib/playlist-drop.js`, `src/lib/computer-session-playlists.js`, `src/modes/computer.js`, `src/modes/computer-playlist-view.js`, `src/lib/computer-play.js`, `src/lib/player-computer.js`, `src/main.js`):** Accepted local audio/video file drops onto playlist pills, open playlists, `+ New playlist`, or anywhere in the app window to create/open an ephemeral Computer session playlist while preserving `.m3u`/`.cue`/artwork/Book-Media drops, revoking object URLs safely after playlist and playback release, and excluding session-only dropped files from locked settings, portable profiles, and Media Packs.

## 0.2.75 - 2026-12-18

Computer library & IPTV polish release adding numeric disc/track auto-sorting for music folders and albums (Issue #10), click-to-sort column headers across all Computer audio tables (Discussion #9), clean early-pause teardown that eliminates the ghost video panel when pausing an unloaded IPTV channel (Issue #10), and a distinct visual strip separating `Favorites` and session playlists from `Music / Videos / Audiobooks` in the Computer tab (Discussion #9).

### Computer Track Sorting, Early IPTV Pause Fix & Personal Strip (Issue #10 & Discussion #9)
- **Numeric track auto-sorting & click-to-sort audio tables (`src/lib/computer-catalog.js`, `src/modes/computer-table.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/modes/computer-music-panel.js`, `src/modes/computer.js`):** Hardened numeric disc/track tag parsing (`"02"`, `"2/12"`, `1..13`) so music folders, albums, and **Play folder** sort cleanly by disc and track number while preserving audiobook and video folder ordering; enabled ascending/descending header click sorting (`Track`, `Title`, `Artist`, `Album`, `Length`, `Format`) with `aria-sort` indicators across Album, Folder, docked Folder, Artist, and Genre tables with visible-queue playback parity across search, folder expansion, and panel refreshes.
- **Ghost video panel fix on early IPTV pause (`src/lib/player.js`, `src/lib/mpv-playback.js`, `src/lib/player-ui.js`):** Tearing down an unloaded HTML5/HLS or MPV video on early user pause immediately closes `#video-dock`, clears `videoVeil` and reserved dock clearance, blocks stale startup/failover callbacks from reopening an empty panel, avoids false "Did not play last time" marks, and cleanly restarts on next **Play** while preserving paused frames for loaded videos.
- **Distinct Computer `Favorites` & Playlists strip (`src/modes/computer.js`, `src/styles/computer.css`):** Grouped `Music / Videos / Audiobooks` separately from a visually distinct personal collections tray (`Favorites` with star icon, session playlist pills, and `+` new playlist) verified at `720px`, `1024px`, and `1440px` across Dark, Light, and forced-colors modes while keeping drag-and-drop, inline rename, and lock icons intact.

## 0.2.74 - 2026-12-18

Favorites & Library ergonomics release adding multi-select backup stream picking (fill up to 5 backup slots in one pass across searches) inside **Stream address... -> Find in playlists**, and extending flicker-free EQ preset drag-and-drop and live **`EQ`** badges to IPTV / Radio station cards, Favorites category chips, media-type chips, and the Library detail panel (Discussion #9).

### Multi-Select Backup URLs & Library / IPTV EQ Chip Pinning (Discussion #9)
- **Multi-select backup stream matcher (`src/modes/library/stream-addresses.js`, `src/styles/library.css`):** Raised the backup matcher to 20 scrollable results with accessible checkboxes, cross-search and playlist-refresh selection persistence, live 5-slot cap & duplicate pruning, empty-slot-first insertion via **`Add selected (N)`** + **`Clear`**, and save-time locking while keeping **`Use URL`** and single-select placeholder URL prompts intact.
- **Drag-and-drop EQ pins for IPTV chips & station cards (`src/lib/eq-station-pins.js`, `src/lib/eq-quick-menu.js`, `src/lib/eq-computer-pins.js`, `src/lib/eq-stations.js`, `src/lib/eq-store.js`, `src/modes/library/eq-pins.js`, `src/modes/library/render.js`, `src/modes/library/detail.js`, `src/modes/library/favorite-categories.js`, `src/styles/base.css`, `src/styles/library.css`, `src/styles/computer.css`):** Enabled zero-flicker EQ preset drops from the player-bar **`EQ ^`** menu onto IPTV/TV/Radio station cards, Favorites category chips, personal & browse media-type chips, IPTV-org, and the Library detail header with live **`EQ`** badges, click/context-menu pin editing & clearing, atomic mixed online/local save with rollback, immediate playback EQ / MPV-to-HTML5 handoff, non-interference with Favorites reorder and picture/playlist drops, portable profile round-tripping for online pins, and device-only isolation for Computer pins.

## 0.2.73 - 2026-12-18

Computer EQ pinning follow-up release adding direct EQ preset pinning and drag-and-drop for **Audiobook Authors**, **Audiobook Genres**, **Music Artists**, and **Music Genres** groupings, and eliminating the flashing rejection cursor (circle with a slash) when dragging EQ presets across drop zones near buttons like `Back` (Issue #10).

### Browse-Grouping EQ Pins & Flicker-Free Drag-and-Drop (Issue #10)
- **Authors, Artists & Genres EQ pinning (`src/lib/eq-computer-pins.js`, `src/lib/computer-catalog.js`, `src/lib/computer-play.js`, `src/lib/player-computer.js`, `src/lib/eq-overlay.js`, `src/modes/computer-browse.js`, `src/modes/computer-table.js`):** Added `groupTarget` support across Audiobook **Authors** and **Genres** and Music **Artists** and **Genres** (cards, detail headers, docked right-hand panels, and Genre table rows) with deterministic `Item -> Container -> Author / Artist -> Genre -> Deepest folder -> Ancestor folders -> Section -> Main EQ` resolution, consistent multi-part audiobook genre matching, searchable accent-insensitive grouping rows in Equalizer's **`Stations & Library...`** picker, and strict local-device-only storage.
- **Zero-flicker EQ preset drag-and-drop (`src/lib/eq-quick-menu.js`, `src/lib/eq-computer-controls.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`, `src/styles/computer.css`):** Handled both `dragenter` and `dragover` with `copy` acceptance, shielded non-drop inner child buttons (`Back`, `Play`, `Media`, `Notes`, stars, breadcrumbs) during active EQ preset drags with a row-level table hit surface, closed drop gaps around Album `Back`, Book header/hero, and Movie controls, restricted the Book `Media` button to external file drops, and hardened drag-state/listener cleanup on drop, Escape, and cancel.

## 0.2.72 - 2026-12-18

Major Equalizer + Computer library upgrade allowing EQ presets to be pinned to **Audiobooks**, **Music Albums**, **Videos / Series**, **Folders**, individual files, or entire Computer sections - with inline **`EQ`** cue buttons and card badges, drag-and-drop from the player-bar EQ quick-pick menu, and searchable Computer filters inside Equalizer's **Stations & Library...** picker (Discussion #9).

### Computer EQ Preset Pinning, Inline Badges & Drag-and-Drop (Discussion #9)
- **Local-device Computer EQ pin engine & playback handoff (`src/lib/eq-computer-pins.js`, `src/lib/eq-store.js`, `src/lib/player.js`, `src/lib/mpv-playback.js`, `src/lib/capture-ui.js`, `src/lib/computer-catalog.js`, `src/lib/computer-library.js`, `src/lib/computer-play.js`):** Added deterministic `Item -> Container -> Deepest folder -> Ancestor folders -> Section -> Main EQ` EQ preset resolution stored locally in `worldmedia.eqcomputerpins.v1` (strictly excluded from portable profiles and Media Packs), hardened Windows/UNC/sibling path matching, propagated custom preset renames/deletes live, and cleanly handed pinned MPV videos over to the EQ-capable player at the current playhead.
- **Inline `EQ` controls, visual cue badges, drag-and-drop & `Stations & Library...` (`src/lib/eq-computer-controls.js`, `src/lib/eq-quick-menu.js`, `src/lib/eq-overlay.js`, `src/modes/computer*.js`, `src/styles/base.css`, `src/styles/computer.css`, `src/styles/eq.css`):** Added header **`EQ`** pin buttons and card/row visual cue badges (showing direct and inherited pins with quick-pick popovers), enabled dragging presets directly from the player-bar **`EQ ^`** menu onto Audiobooks, Albums, Videos, and Folders with drop highlights and confirmation, and expanded the Equalizer's picker to **`Stations & Library...`** with `Audiobooks`, `Videos`, `Music`, and `Folders` filters (31 ms warm search across 25,000+ local tracks).

## 0.2.71 - 2026-12-17

Floating video dock polish and Favorites recovery release keeping all 3 floating dock positions uniform in size without resizing the sidebar or showing a dark backdrop (Issue #10), and adding a persistent, searchable **Removed Favorites** log with custom artwork thumbnails, original category pills, and one-click restore (Discussion #9).

### Floating Video Dock Polish & Persistent Removed Favorites Log
- **Uniform floating video dock & dark backdrop fix (Issue #10 - `src/styles/library.css`, `src/styles/base.css`, `src/lib/player.js`):** Removed the left-sidebar resize and width-shrink rules for `bottom-left` so **Bottom-Left**, **Bottom-Center**, and **Bottom-Right** render at identical Normal and Large dimensions without modifying the 220 px sidebar, replaced dark `margin-bottom` cutouts with internal scroll padding, and cleared stray MPV shadow and HTML5 video backgrounds while keeping native MPV rounding and corner cutouts intact.
- **Persistent Removed Favorites log (Discussion #9 - `src/lib/removed-favorites.js`, `src/modes/library/removed-favorites-dialog.js`, `src/lib/favorite-undo.js`, `src/lib/state.js`, `src/lib/profile-storage.js`, `src/modes/library/personal-controls.js`, `worldmedia_runtime.py`, `worldmedia_backup.py`):** Added a 100-entry persistent recovery log and **Removed** toolbar button capturing removed Favorites across all removal paths with custom artwork, custom names, original category pills, timestamps, order, EQ settings, and stream/backup edits; supports live search, one-click **Restore**, filtered **Restore all**, confirmed **Clear log**, automatic pruning on re-star/Undo, and sanitized profile backup round-tripping while keeping Media Packs clean.

## 0.2.70 - 2026-12-17

Reliability and ergonomics release fixing the fullscreen freeze and disappearing video bug (Issue #10), adding right-click EQ bypass toggle, fixing Undo toast layering over modals, clarifying the Equalizer header controls, and adding 3-position auto-docking for the floating video panel (Discussion #9).

### Fullscreen Freeze Fix, EQ UX Polish & Movable Floating Video Dock
- **Fullscreen freeze & native WebView2/MPV fix (Issue #10 - `worldmedia_native.py`, `src/lib/player.js`, `src/lib/video-veil.js`, `src/styles/base.css`):** Added coalesced, shutdown-safe WebView2 `ContainsFullScreenElementChanged` borderless fullscreen and Normal/Maximized window restoration (with disconnected-monitor fallback), switched fullscreen MPV to viewport bounds with a clickable 32x32 exit-fullscreen cutout (100%-200% DPI), prevented windowed clipping checks from hiding fullscreen video, and added app-level fullscreen + `F11` support.
- **Right-click EQ toggle, Undo toast fix & safer EQ header (Discussion #9 - `src/lib/eq-overlay.js`, `src/lib/eq-store.js`, `src/lib/player.js`, `src/lib/favorite-undo.js`, `src/styles/base.css`, `src/styles/eq.css`):** Added right-click bypass toggling on the main player-bar `EQ` button, raised `.favorite-undo-toast` above modals and native `<dialog>` layers so `Undo` stays clickable without dismissing modals, replaced destructive un-starring in EQ with a safe **Main EQ / This station** scope switch (and **Save EQ for this station** for non-favorites), and hid `Manual curve` in the preset dropdown when a named preset is active.
- **3-position auto-dockable floating video panel (Discussion #9 - `src/lib/video-position.js`, `src/lib/player.js`, `src/lib/video-veil.js`, `src/index.html`, `src/styles/base.css`, `src/styles/library.css`):** Added persisted **Bottom-Right / Bottom-Center / Bottom-Left** floating dock positions via a tiled corner button and horizontal drag-to-snap preview synced with native MPV HWND bounds, keeping the right-hand Favorites detail panel unobstructed while editing names and stream URLs.

## 0.2.69 - 2026-12-17

Quality-of-life release adding a live spinner, indeterminate progress bar, and elapsed-time counter to **Media Pack** export/import and bringing the fast **Find in your playlists** live matcher directly into the Favorites detail panel's **Add backup** stream editor (Discussion #9).

### Media Pack Progress Feedback & Backup Stream Playlist Matcher (Discussion #9)
- **Export/Import live spinner, progress bar & elapsed timer (`src/lib/packs.js`, `src/lib/settings.js`, `src/styles/base.css`, `tests/packs.test.js`):** Added a high-contrast animated spinner, indeterminate progress bar (`role="progressbar"`), and 1-second elapsed timer inside the Export Media Pack dialog footer (outside the dimmed locked controls so it stays readable during 60+ second exports) plus matching busy indicators on the Settings Media Packs status banner for Export, Import, and playlist loading, with deterministic timer cleanup and `prefers-reduced-motion` styling.
- **`Find in your playlists` matcher for Backup Stream URLs (`src/modes/library/stream-addresses.js`, `src/styles/library.css`, `tests/station-stream-addresses.test.js`):** Extracted a shared playlist-channel matcher powering both `Needs URL` placeholders and the Favorites **Stream address...** editor so clicking **Add backup** (or toggling **Find in playlists**) searches all loaded playlists (5,000+ channels in ~1.4-2.8 ms), filters out already-added main/backup URLs, and inserts chosen backup streams in one click while respecting the 5-backup limit.

## 0.2.68 - 2026-12-16

Equalizer De-Esser UX redesign moving crossover frequency directly onto the EQ frequency map as a draggable inverted green bottom triangle, adding a matching vertical **De-Ess** strength fader beside the 10 EQ bands, removing the horizontal `Freq` slider, and spelling out **Gain reduction** in full on the meter strip (Discussion #9).

### Redesigned Equalizer De-Esser Controls (Discussion #9)
- **Draggable on-graph crossover handle & vertical `De-Ess` fader (`src/lib/eq-overlay.js`, `src/styles/eq.css`, `src/styles/base.css`, `tests/eq-overlay.test.js`):** Replaced the horizontal `De-Esser` and `Freq` sliders with a draggable green bottom-triangle crossover handle on `.eq-response` (`4.0-10.0 kHz`, independent hit zones from top yellow `LP` handle even at identical frequencies, wheel/Shift/keyboard/double-click reset, smooth pointer capture release) and a matching vertical green-filled **De-Ess** strength fader in the 12-column `.eq-bands` rack (reflowing cleanly on narrow viewports). Spelled out **Gain reduction** in full on the bottom bar with live De-Esser status and an expanded-headroom `40 dB` baseline meter, verified across 216 dark/light browser layout checks and 32 coincident-frequency drags.

## 0.2.67 - 2026-12-16

Media Pack UX/completeness and Equalizer visual-feedback release expanding placeholder coverage to all withheld public-host Favorites, locking the Export dialog while running, replacing technical export/import summaries with a color-coded checklist (Issue #10), and adding a live LR4 De-Esser influence visual aid to the Equalizer frequency graph (Discussion #9).

### Media Pack Placeholders, Dialog Lock & Checklist Summary (Issue #10)
- **Full public-host placeholder coverage (`worldmedia_packs.py`, `tests_python/test_packs.py`):** Emits zero-URL `needs_url: true` placeholders for all withheld public-host `http`/`https` Favorites (including credential/account parameters, nested redirects, fragments, unusual query values, or bad backup URLs alongside a public-host main URL) while keeping local/LAN/private hosts, `computer:`/`browser`/`web` sources, unsafe schemes, embedded `user:pass@` logins, and control-character URLs excluded.
- **Locked Export dialog & human-friendly checklist (`worldmedia_packs.py`, `src/lib/packs.js`, `src/lib/settings.js`, `src/styles/base.css`, `tests/packs.test.js`):** Locks all export modal controls with `aria-busy="true"` and Escape blocking while exporting, adds sanitized per-playlist `playlist_results` reporting (`added`, `partial`, `skipped`), and replaces technical `withheld addresses` / `promoted backups` walls with a scannable green/amber/red checklist card across dark and light themes.

### Equalizer De-Esser Frequency Map Visual Aid (Discussion #9)
- **LR4 influence zone, crossover pill & live ducking curve (`src/lib/audio-engine.js`, `src/lib/eq-curve.js`, `src/lib/eq-overlay.js`, `src/lib/player.js`, `src/styles/eq.css`, `tests/eq-overlay.test.js`):** Added a vertical crossover line, collision-aware `De-Ess` pill, shaded high-band influence zone, dashed maximum-reduction envelope matching the shared LR4 compressor model, and real-time `GR`-synced ducking fill directly on the EQ frequency response graph (hidden cleanly when De-Esser is Off or bypassed, with zero interference with `LP` handle dragging).

## 0.2.66 - 2026-12-16

Reliability fix hardening the `v0.2.65` Media Pack ZIP-wide credential guard so public multi-playlist IPTV/radio exports never hit false-positive `Pack contains a private session token.` errors while keeping genuine credential leak protection intact (Issue #10).

### Media Pack Export Secret-Guard Fix (Issue #10)
- **Eliminated false-positive publication-guard blocks (`worldmedia_packs.py`, `tests_python/test_packs.py`):** Removed archive-wide matching of short/ambiguous tokens, common/channel names, generic CDN path segments, UUIDs, and 24/32-hex channel IDs; shared host and Shoutcast context between URL filtering and secret extraction (preserving JetStream accounts, numeric Shoutcast `sid`, Google thumbnail selectors, `appBundle`, `partnerName`, and `clientModel`); isolated per-favorite and per-row secret scrubbing from pack-wide checks; and tightened binary JWT matching so compressed PNG/JPEG artwork never false-triggers while genuine session tokens, signed URLs, credential assignments, and JWTs remain strictly blocked.

## 0.2.65 - 2026-12-16

Media Pack sharing breakthrough adding privacy-safe **Placeholder Channels** so public Media Packs preserve curated token-protected channels and their custom artwork without leaking session tokens, paired with red **Needs URL** Favorites cards and a one-click **Find in your playlists** URL matcher in the Library detail panel (Discussion #9).

### Media Pack Placeholder Channels (Discussion #9)
- **Zero-token placeholder export, import & backup (`worldmedia_packs.py`, `worldmedia_backup.py`, `worldmedia_playlist_export.py`, `src/lib/packs.js`, `src/lib/state.js`):** Public Media Pack exports (`include_tokens=False`) now emit `needs_url: true` placeholders with empty `stream_url` for token-protected public-host Favorites - preserving title, type, custom name, categories, order, and bundled custom station images while enforcing a ZIP-wide credential-leak publication guard and continuing to exclude local/LAN/unsafe URLs. Import validates placeholder schemas strictly, preserves existing working favorite URLs and stream edits, attaches bundled artwork, reports placeholder counts, round-trips cleanly through full profile backups, and skips unresolved placeholders in M3U/M3U8/PLS/XSPF/JSON/CSV exports.
- **Red `Needs URL` cards & detail-panel playlist matcher (`src/lib/station-stream-addresses.js`, `src/modes/library/render.js`, `src/modes/library/detail.js`, `src/modes/library/stream-addresses.js`, `src/modes/library/computer.js`, `src/modes/library/index.js`, `src/styles/library.css`):** Highlighted unresolved Favorites with accessible dark/light red border + `Needs URL` badge styling, prevented broken playback on click/Enter/Space by focusing the detail-panel Stream URL form, and added a live normalized **Find in your playlists** matcher with one-click **Use URL** that binds the user's own stream link while preserving curated artwork, categories, name, and sort order.

## 0.2.64 - 2026-12-16

Audio, Media Pack, and Now Playing polish release adding a real-time split-band dynamic De-Esser to the Equalizer, prominent Media Pack import/export confirmation banners with withheld-channel names and private access-token opt-in (Discussion #9), and fixing blank Wikipedia fields in Now Playing (Issue #10).

### Real-Time EQ De-Esser, Media Packs & Now Playing Wikipedia Fix
- **Split-band dynamic De-Esser (`src/lib/audio-engine.js`, `src/lib/eq-curve.js`, `src/lib/eq-store.js`, `src/lib/eq-overlay.js`, `src/lib/player.js`, `src/styles/base.css`):** Added a phase- and delay-matched 4th-order Linkwitz-Riley (LR4) split-band dynamic De-Esser (`deEsser: 0..100`, `deEsserFreq: 4000..10000` Hz) with click-free crossfade, live gain-reduction (`GR`) meter, `EQ Active` badge awareness, and full preset, Main EQ, per-station, and profile backup/restore persistence.
- **Media Pack clarity & private token opt-in (`worldmedia_packs.py`, `src/lib/packs.js`, `src/lib/settings.js`, `src/styles/base.css`):** Replaced tiny pack status text with prominent accessible import/export confirmation banners, added sanitized withheld channel name reporting (`withheld_names`) on export, and added an unchecked-by-default `include_tokens` private-transfer option (resetting on each dialog open) so tokenized public `http`/`https` streams such as Plex `X-Plex-Token` URLs round-trip cleanly when explicitly opted in while keeping default exports privacy-safe and blocking local/LAN/unsafe URLs.
- **Blank Wikipedia field collapse (`src/modes/now-playing.js`, `src/styles/now-playing.css`):** Collapsed blank, empty-extract, failed, interrupted, and timed-out (8 s) Wikipedia lookups to zero height with independent info-panel sizing and clean timer/lookup cancellation on track changes and teardown while keeping the override editor accessible.

## 0.2.63 - 2026-12-15

Feature and UI-craft release adding direct orphan stream URL additions to Favorites (`+ Add URL`), 3-state player-bar Shuffle cycling (`Scope -> All -> Off`), and rounded-corner warm accent framing for embedded MPV video (Discussion #9).

### Favorites `+ Add URL`, 3-State Shuffle Cycling & MPV UI Integration (Discussion #9)
- **Direct stream URL Favorites (`src/modes/library/favorite-url-dialog.js`, `src/modes/library/personal-controls.js`, `src/lib/sources.js`, `src/styles/library.css`):** Added a `+ Add URL` button and accessible modal dialog in the Favorites toolbar supporting direct `http://` and `https://` stream URLs with strict validation (preserving ports, paths, and signed queries while rejecting invalid schemes/control chars), fallback name derivation, smart type auto-detection (`TV`, `Radio`, `Video`, `Audio`), live category selection, canonical duplicate protection, full relay playback/recording/export/backup integration, and zero toolbar shift.
- **3-state Shuffle cycling (`src/lib/computer-play.js`, `src/lib/player.js`, `src/lib/player-bar-fit.js`, `src/modes/computer.js`):** Upgraded the player-bar Shuffle button to cycle `Current Scope (Folder/Album/Artist/Playlist) -> All -> Off` without restarting playback, restoring the original scoped queue and track position when turning Shuffle off, preserving mid-open changes, clearing stale origin scopes when starting a new queue, and maintaining fixed player-bar layout contracts.
- **Rounded MPV dock frame (`worldmedia_mpv_host.py`, `src/lib/mpv-client.js`, `src/lib/player.js`, `src/styles/base.css`):** Added a rounded-corner warm accent border on docked `#video-dock` and `.video-veil`, measured inner-border inset bounds and `corner_radius`, and clipped the native WinForms MPV HWND with a DPI-aware rounded `GraphicsPath` `Region` + corner-controls `Exclude` cutout (verified at 100%-200% DPI with deterministic GDI cleanup and edge-to-edge `0px` fullscreen).

## 0.2.62 - 2026-12-14

Now Playing UX and audio-reactivity polish release streamlining the **Now Playing options** popover with live sliders, a Background On/Off switch, concise Display labels, **`Dynamic`** naming, and visibly punchy flash-safe beat-reactive artwork distortion (Discussion #9).

### Now Playing Options Overhaul & Beat-Reactive Artwork (Discussion #9)
- **Streamlined Now Playing options popover (`src/modes/now-playing-options.js`, `src/styles/now-playing-options.css`, `src/lib/now-playing-background.js`, `src/lib/state.js`, `src/modes/now-playing.js`, `src/styles/now-playing.css`):** Added a header **Background** On/Off toggle switch that recalls the last active mode, dropped the redundant `"Show"` label, replaced steppers and blur chips with live-preview range sliders (**Cover**, **Blur** with full legacy preset + profile round-trip compatibility, **Visualizer**, and **Strength**), deduplicated the **Animated / Static** indicator down to one header badge, renamed `"Spill onto UI"` to **`Dynamic`**, and tightened the bottom **Display** section to **Details**, **Wiki**, **Surprise me**, and **Wide waveform**.
- **Punchy flash-safe React to audio (`src/modes/now-playing-art-fx.js`):** Upgraded audio reactivity with a fast-attack, smooth-release beat-kick transient tracker that visibly drives geometric link depth, artwork thump, animated clock surge, Extreme shader drive, and **Dynamic** spillover streaks across all 22 effects while preserving pinned exposure/mix flash-safety, clean silence/pause decay, and static reduced-motion rendering.

## 0.2.61 - 2026-12-14

Now Playing Artwork FX v2 upgrade adding three Extreme animated distortion shaders, a real-time WebGL **Spill onto UI** bleed mode, a one-touch `<` `>` effect cycler, Animated vs. Static motion indicator badges, and vivid Glitch/CRT/VHS tuning (Discussion #9).

### Now Playing Artwork FX v2 (Discussion #9)
- **Extreme presets, Spill onto UI & Glitch fix (`src/modes/now-playing-art-fx.js`, `src/lib/now-playing-art.js`, `src/modes/now-playing.js`, `src/styles/now-playing.css`):** Added `cyber_glitch` (**Cyberpunk Glitch**), `signal_tear` (**Signal Tear**), and `crt_overdrive` (**CRT Overdrive**) animated flash-safe WebGL shaders; wired `glitch` into continuous time animation and boosted Glitch/CRT/VHS visibility at default 60% strength (`color_swap` pinned to `0`); and implemented the persistent **Spill onto UI** (`nowPlayingArtFxBleed`) 2-pass offscreen FBO + transparent bleed canvas that lets RGB glitch streaks and scanline tears spill organically past `.np-art` over the Now Playing hero while preserving full clickability, transparent backgrounds, reduced-motion static frames, and zero overhead when `Off`.
- **One-touch cycler, motion badges & persistence (`src/modes/now-playing-options.js`, `src/styles/now-playing-options.css`, `src/lib/state.js`, `src/lib/now-playing-background.js`):** Added `<` / `>` wrap-around buttons flanking the grouped 22-effect `<select>` picker, added live bouncing-ball **Animated** vs. **Static** indicator badges reflecting true shader motion, persisted `nowPlayingArtFxBleed` through settings and profile backups with Reset support, and verified all 88 WebGL 1 and WebGL 2 combinations in Chromium.

## 0.2.60 - 2026-12-14

Feature and reliability release adding Visualizer-powered visual distortion effects for Now Playing featured artwork (Discussion #9) and fixing 3rd-party FFmpeg/MPV redundant downloads and cancellation status bugs in Settings and Prepare Library (Issue #10).

### Now Playing Featured Artwork Visual Distortion (Discussion #9)
- **Visualizer Post-FX artwork renderer (`src/lib/now-playing-art.js`, `src/modes/now-playing-art-fx.js`, `src/modes/now-playing.js`, `src/styles/now-playing.css`):** Wired 19 single-pass flash-safe Visualizer Post-FX shaders (`crt`, `glitch`, `grain`, `vhs`, `chromatic`, `halftone`, `dither`, `pixelate`, `ascii`, `led_wall`, `liquid_glass`, `wave`, `prism_split`, `neon_contour`, `oil_paint`, `watercolour`, `holo_foil`, `stained_glass`, `velvet_duotone`) directly onto `.np-art` with zero allocation when `Off`, HiDPI cover/contain sizing, optional audio reactivity, static reduced-motion rendering, WebGL context recovery, clickable multi-artwork arrows above the canvas, and clean `<img>` fallback on CORS/WebGL unavailability.
- **Now Playing options & persistence (`src/modes/now-playing-options.js`, `src/styles/now-playing-options.css`, `src/lib/state.js`, `src/lib/volume-stepper.js`):** Added an **Artwork** section in the Now Playing options popover with quick preset chips (`Off`, `CRT`, `Glitch`, `Film grain`, `VHS`), a full 19-effect picker, an **Effect strength** stepper (`0%-100%`), a **React to audio** toggle, Reset support, scrollable compact-window popover layout, and persisted profile round-tripping (`nowPlayingArtFx`, `nowPlayingArtFxStrength`, `nowPlayingArtFxReactive`).

### 3rd-Party FFmpeg & MPV Installer + Prepare Library Cancel Fix (Issue #10)
- **Already-installed guards & non-destructive cancellation (`worldmedia_ffmpeg.py`, `worldmedia_mpv.py`, `worldmedia_routes_capture.py`, `worldmedia_routes_mpv.py`, `worldmedia_computer_precache.py`, `src/lib/settings.js`):** Blocked redundant FFmpeg and MPV downloads in both Settings UI and backend install routes when a working copy is already ready (preserving explicit Repair and managed Remove), moved cancel/error rediscovery outside the status lock so working binaries stay `ready` instead of flipping to `cancelled` or breaking **Prepare library** badges, and prevented stale polling responses or Settings-close races from overwriting current readiness state.

## 0.2.59 - 2026-12-13

Major Visualizer expansion adding downloadable Visualizer Shader Packs (14 themed packs, 992 WebGL2 `#version 300 es` shaders, 6.12 MB zipped) with full Beat Reactor manipulation, personal `shaders/` folder support, and pack management in both Visualizer Scenes and Settings.

### Visualizer Shader Packs, Beat Reactor & Settings
- **Shader Packs backend & personal folder (`worldmedia_shaders.py`, `worldmedia_shaders_packs.py`, `worldmedia_server.py`, `worldmedia_models3d_packs.py`):** Added `/api/v1/shaders-packs/*` and `/api/v1/shaders/*` authenticated control routes sharing the GitHub release policy, SHA-256 verification, flat-archive allowlist (`manifest.json`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `.glsl`), atomic install/rollback/cancel/remove, and read-only `WorldMediaWindows-data/shaders/` scanning, plus `public/THIRD_PARTY_NOTICES.txt` MIT attribution for `gokayfem/glsl-studies` / `aivrar/glsl-studies`.
- **WebGL2 Shader Pack runner & Beat Reactor integration (`src/visualizer/shader-pack-runner.js`, `src/visualizer/shader-library.js`, `src/visualizer/scene-renderer.js`, `src/visualizer/scene-switcher.js`, `src/visualizer/scenes.js`, `src/visualizer/index.js`, `src/visualizer/shows.js`, `src/visualizer/shuffle.js`):** Added a universal `#version 300 es` runner supporting both study and Shadertoy uniforms driven by Beat Reactor's monotonic integrated clock, time surge, stillness hold, flash-limited `uOpen` aperture pulses, phrase-synced camera/lighting modes, mouse drift, zoom punch, isolated FX-chain sampling, stale fetch/preload cancellation, and full compatibility with Post-FX, Shader Overlays, 3D Overlays, Clips, Favorites, Shuffle, and custom Shows.
- **Visualizer Scenes & Settings UI (`src/visualizer/shader-packs-panel.js`, `src/visualizer/scene-list.js`, `src/lib/settings.js`, `src/lib/visualizer-settings.js`, `src/visualizer/visualizer.css`, `src/styles/base.css`):** Added **Get Shader Packs** inside Visualizer Scenes and **Manage Shader Packs** inside Settings (live-synced across both surfaces), searchable pack groups, personal folder Rescan, restart restoration, and clean fallback to Plasma if the active pack is removed.

## 0.2.58 - 2026-12-13

Feature release adding simultaneous multi-stream live recording (up to 4 concurrent recordings), a per-item player-bar Record button, and a header active-recordings popover with individual Stop and Cancel controls (Issue #10).

### Simultaneous Multi-Stream Live Recording (Issue #10)
- **Concurrent recording backend (`worldmedia_jobs.py`, `worldmedia_recording.py`):** Raised the default active live recording limit from 1 to 4 (`JobRegistry(max_recordings=4)`), added atomic duplicate detection across media ID, item ID, and normalized stream URLs (preserving signed paths/queries), isolated per-job FFmpeg working files and collision-safe final filenames (including first-time downloads folder creation races and long titles), gated video `running` state on a complete MP4 media fragment so early Stops preserve playable files, and signaled all active workers in parallel during shutdown.
- **Per-item Record control & active-recordings popover (`src/lib/capture-view.js`, `src/lib/capture-ui.js`, `src/lib/recording-client.js`, `src/lib/recording-popover.js`, `src/lib/settings.js`, `src/lib/player.js`, `src/styles/base.css`):** Scoped the player-bar Record button to the currently playing item so switching to another live stream regains **Record** while returning to a recording stream restores **Stop** (preserving fixed player-bar widths, finite downloads, independent per-recording EQ snapshots, and Recorder-Off visibility of existing jobs), and added a header red recording counter + accessible popover with individual **Stop** / **Cancel** controls and MPV overlap coordination.

## 0.2.57 - 2026-12-13

Focused polish release resolving two Issue #10 video-dock bugs: keeping embedded MPV visible when opening the EQ quick-select chevron or other non-overlapping floating menus, and restoring the gentle logo transition screen while preventing multi-size dock jumps on local video startup and switches.

### EQ Quick-Select Overlap & Single-Size MPV Video Transitions (Issue #10)
- **Overlap-aware floating overlay blocking (`src/lib/player.js`, `src/lib/eq-quick-menu.js`, `src/styles/base.css`):** Switched floating overlays (`.eq-quick-menu`, category menus, Now Playing options, popovers, toasts, and floating Computer folders) from global blocking to bounding-rectangle intersection checks against `#video-dock`, kept blocked docks measurable so MPV recovers automatically when overlap clears or the window widens, and kept `.eq-quick-menu` re-anchored on resize with clean listener teardown.
- **Gentle logo transition veil & single-size MPV reveal (`src/lib/computer-play.js`, `src/lib/player.js`, `src/lib/mpv-playback.js`, `src/lib/video-veil.js`, `src/styles/base.css`, `worldmedia_mpv_player.py`):** Preserved validated catalog video dimensions and rotation when opening local items, unified dock sizing rules through loading, restored `.video-veil` during zero-to-MPV and MPV-to-MPV transitions until Windows confirms the panel is visible, and added a `video_ready` output-readiness gate (reset on load, `start-file`, and stop, with a 2.5 s fallback and stale-token guards) so local videos reveal cleanly once at their final dimensions.

## 0.2.56 - 2026-12-13

Focused reliability and polish release resolving two Issue #10 bugs: embedded MPV video turning black after minimizing and restoring the window, and the Favorites/Playlist Export toolbar flashing ~200 px horizontally while saving.

### Embedded MPV Restore & Library Export Toolbar Fixes (Issue #10)
- **MPV video restore after minimize (`worldmedia_native.py`, `worldmedia_mpv_host.py`, `src/lib/mpv-playback.js`, `src/lib/player.js`):** Tracked window state transitions directly via WinForms `Form.Resize` on the UI thread (detaching cleanly on close/disposal/shutdown) so restoring from Minimized to either Normal or Maximized reliably restores panel geometry, region cutout, Z-order, and live video repainting; prevented collapsed `0x0` WebView bounds from overwriting saved visibility while minimized; cleared saved visibility before UI wait on Stop so a stopped panel cannot resurrect; and forced deduplicated JS bounds resync on visibility/focus recovery.
- **Zero-shift Favorites & Playlist Export toolbar (`src/modes/library/personal-controls.js`, `src/modes/library/shell-refs.js`, `src/styles/library.css`):** Moved the export/import status message into a dedicated compact reserved line below the controls with stable scrollbar gutter and disabled scroll anchoring, keeping all buttons and format selectors completely stationary (`0 px` shift across 420 px-1920 px viewports) through saving, completion, skipped-item warnings, and errors.

## 0.2.55 - 2026-12-13

Focused polish release resolving two Issue #10 visual bugs: unwatched-side waveform flicker while click-dragging and the black frame around embedded MPV video playback.

### Waveform Scrubbing & Embedded MPV Framing Fixes (Issue #10)
- **Flicker-free waveform scrubbing (`src/lib/player-waveform.js`, `src/lib/player.js`, `src/modes/now-playing.js`):** Fixed the rewind-hover rendering branch that previously lit unplayed right-hand bars whenever the pointer moved behind the playhead, unified single-playhead per-frame rendering during drags across both the bottom bar and Now Playing wide waveform, suppressed conflicting hover highlights and intermediate playback paints while scrubbing, and preserved clean restoration on cancel or release.
- **Edge-to-edge embedded MPV video dock (`src/styles/base.css`, `src/lib/player.js`, `src/lib/mpv-client.js`, `src/lib/mpv-playback.js`, `worldmedia_mpv_host.py`, `worldmedia_mpv_player.py`):** Removed the 42 px black top control strip and border, synced MPV's actual display aspect ratio (including anamorphic and rotated videos, resetting cleanly on stop/switch), rounded stage and cutout edges in one coordinate system across 100%-200% DPI scaling, and added a tight, leak-free WinForms region cutout covering only the visible corner controls.

## 0.2.54 - 2026-12-13

Release focused on three Issue #10 fixes (MPV local video waveform seekbar, chapter markers & fine-grain mouse scrubbing, Computer folder/album/artist double-click pinning, and unambiguous Favorites selection controls) plus a Discussion #9 clickable total-time to remaining-countdown toggle.

### Local Video Waveform, Chapters & Fine-Grain Mouse Scrubbing (Issue #10)
- **Waveform & chapters across all tabs (`src/lib/player.js`, `src/lib/player-waveform.js`, `src/lib/mpv-playback.js`, `src/modes/computer-chapters.js`, `src/modes/now-playing.js`, `worldmedia_mpv_player.py`):** Restored the bottom-bar waveform seekbar during embedded MPV playback across all tabs, decoupled chapter tracking from HTML5 playback so chapter tick marks, hover cards, and active chapter subtitles work across MPV and HTML5, and added bounded/sanitized embedded MPV chapter fallback.
- **Fine-grain mouse scrubbing (`src/lib/player.js`, `src/lib/player-waveform.js`, `src/modes/now-playing.js`):** Wired MPV playback into the waveform pointer handler with chapter snapping, Shift-to-free-scrub, and 5x/20x vertical precision gearing while keeping MPV's single-commit seek on release.

### Computer Folders & Favorites Multi-Select Polish (Issue #10)
- **Double-clicking stays pinned (`src/modes/computer-music-panel.js`):** Re-clicking an already-selected folder, album, artist, or Recently Added card no longer unpins the right-side detail panel back to Recently Added during a double-click, while double-click starts playback once cleanly.
- **Unambiguous Favorites & Playlist selection controls (`src/modes/computer.js`, `src/modes/computer-favorites.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer-table.js`):** Renamed the two `Clear` buttons to **Clear selection** and **Clear search**, positioned **Remove selected (N)** next to **Clear selection**, added `Delete`/`Backspace` removal for highlighted Favorites (skipping editable inputs, modifiers, and repeats), and clarified single-row star tooltips.

### Clickable Remaining Countdown Display (Discussion #9)
- **Total duration <-> remaining countdown (`src/lib/player-ui.js`, `src/lib/player.js`, `src/modes/now-playing.js`, `src/styles/base.css`):** Upgraded the seekbar right-hand duration readouts on both the bottom player bar and Now Playing into synchronized, keyboard-accessible buttons that toggle between total duration and remaining countdown (`-MM:SS`, clamped at `-0:00`), update live while scrubbing, persist in `localStorage`, and disable cleanly on live streams.

## 0.2.53 - 2026-12-13

Release focused on Visualizer Clip Scenes upgrades (Built-in Clip Packs, My Clips Folder with clickable music-type genre filters, and real VP9 Alpha transparent `.webm` overlays) alongside three Issue #10 fixes for Favorites/Playlist multi-select safety and local video scrubbing.

### Visualizer Clip Scenes -- Built-in Clip Packs, Local Folder & Transparent Cutouts
- **Built-in Clip Packs (`worldmedia_clips_packs.py`, `worldmedia_server.py`, `src/visualizer/clip-packs-panel.js`, `src/visualizer/clip-controller.js`, `src/visualizer/clip-panel.js`):** Added downloadable SHA-256-verified `.zip` Clip Packs backed by the `clips-packs` GitHub Release (12 themed genre bundles, 299 clips), stored in `WorldMediaWindows-data/clips-packs/` separately from the user's own `clips/` folder, with a live **Built-in (N)** source toggle, **Get Clip Packs** install/update/cancel/remove manager, and tokenized HTTP 206/416 byte-range playback.
- **My Clips Folder & Music-Type Folder Pills (`worldmedia_clips.py`, `src/visualizer/clip-search.js`, `src/visualizer/clip-panel.js`, `src/lib/visualizer-settings.js`):** Added read-only recursive scanning of `WorldMediaWindows-data/clips/` (`.mp4`, `.m4v`, `.webm`, optional root and per-folder `manifest.json`), strict symlink/magic-byte validation, clickable music-type folder pills combining Built-in packs and My Clips Folder, and persistent saved-clip replay across restarts.
- **VP9 Alpha transparent `.webm` rendering (`src/visualizer/clip-renderer.js`, `src/visualizer/clip-decks.js`):** Updated the Clip Scenes WebGL shader and texture upload to preserve per-pixel alpha across all seven clip looks, eight blend modes, silhouette masks, and framing modes, while keeping opaque `.mp4` rendering pixel-identical.

### Computer & MPV Video Fixes (Issue #10)
- **Safe Favorites & Playlist Ctrl/Shift multi-select and removal (`src/lib/computer-selection.js`, `src/modes/computer-table.js`, `src/modes/computer-favorites.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer.js`):** Both Favorites and Playlists now show exact counts on **Remove selected (N)** (including `(1)`), label whole-playlist deletion **Remove playlist** (disabled while tracks are selected), toggle only the clicked track on Ctrl/Meta+Click, require an explicit anchor for Shift+Click ranges, and keep row remove buttons scoped to that single row.
- **Press-and-hold keyboard scrubbing (`src/lib/seek-keys.js`, `src/lib/player.js`, `src/lib/mpv-playback.js`, `src/lib/mpv-client.js`):** Enabled continuous ArrowRight/ArrowLeft repeat scrubbing (`5 s` steps, `1 s` with Shift) on both embedded MPV and built-in HTML5 local video with 80 ms MPV IPC coalescing and stale-poll/EOF guards, while keeping discrete transport keys repeat-suppressed.
- **Single-commit MPV click-seek (`src/lib/player-ui.js`, `src/lib/player.js`, `src/lib/mpv-playback.js`):** Eliminated duplicate seek dispatches across `input`, `change`, `pointerup`, `lostpointercapture`, and `blur` so dragging previews cleanly and clicking/releasing commits exactly once without a 0.5-second jump-back.

## 0.2.52 - 2026-12-12

Release focused on Issue #10 fixes (MPV video across all tabs, false EQ Suspended alert, and live artwork stability) and Discussion #9 upgrades (MPV inside Prepare Library and explicit Computer video Resume buttons).

### MPV Video & Equalizer Fixes (Issue #10)
- **MPV video across all tabs (`src/lib/player.js`, `src/lib/mpv-playback.js`, `src/modes/tuner.js`, `src/styles/base.css`, `worldmedia_mpv_host.py`, `worldmedia_browser.py`):** Removed the Now Playing-only restriction so embedded MPV local video renders cleanly in the video dock on Computer, Tuner, Library, Archive, Books, Podcasts, TV, Now Playing, and fullscreen. Native HWND coordination yields to the Browser tab's WebView2 surface, Settings, overlays, and clipped states while keeping the 42 px dock control strip clear across DPI scales.
- **No false EQ Suspended alert (`src/lib/capture-ui.js`, `src/lib/player.js`):** MPV playback clears any pending WebAudio suspension timer and displays calm `Flat`, `Bypassed`, or `Direct` status (never the red `Suspended` warning), restoring live EQ reporting immediately when switching back to local audio or streams.
- **No artwork re-render flicker (`src/lib/artwork.js`, `src/lib/computer-library.js`, `src/modes/computer*.js`):** Scoped artwork invalidation so playback metadata updates cannot purge the whole cache, retained mounted blob URLs until replacement art decodes and old images unmount, and guarded against stale library responses overwriting newer rescanned embedded covers.

### Prepare Library & Computer Video Upgrades (Discussion #9)
- **MPV inside Prepare Library (`worldmedia_computer_precache.py`, `worldmedia_server.py`, `src/lib/settings.js`):** Added an **MPV** pill right beside **FFmpeg** (`FFmpeg`, `MPV`, `Folders`, `Artwork`, `Waveforms`) using the same SHA-256-verified installer, with progress, cancellation, offline fallback resilience, Settings MPV panel refresh, and checkpoint compatibility so already-prepared `v0.2.50`/`v0.2.51` libraries install MPV without re-running completed local cache steps.
- **Standalone Resume button on Computer videos (`src/modes/computer-video-resume.js`, `src/modes/computer-table.js`, `src/modes/computer-browse.js`, `src/modes/computer-favorites.js`, `src/modes/computer-playlist-view.js`, `src/lib/computer-play.js`, `src/lib/part-resume.js`, `src/styles/computer.css`):** Video rows and cards with saved progress show a live-updating standalone **Resume HH:MM** button (keyboard and screen-reader accessible, styled across all themes and forced colors). Clicking the video row plays from `0:00`, while clicking **Resume** continues from the saved bookmark with the three-second lead-in. Audiobook and podcast auto-resume remain untouched.

## 0.2.51 - 2026-12-11

Release focused on an optional embedded MPV video engine for local videos (Discussion #9) and cleaner playlist drag-and-drop visuals (Issue #10).

### Settings -- Optional Embedded MPV Video Engine (Discussion #9)
- **One-click add-on under FFmpeg (`src/lib/settings.js`, `worldmedia_mpv.py`):** Settings adds an **MPV video engine** card directly below FFmpeg, with **Install MPV**, **Cancel**, and **Remove**, and a **Portable** or **User folder** destination. **Use MPV for local videos** (`settings.useMpvForLocalVideo`) defaults on when MPV is installed and is kept across restarts and profile backups.
- **Verified download, no extra EXE (`worldmedia_mpv.py`):** The install downloads official Windows x86_64 builds from `shinchiro/mpv-winbuild-cmake` over `SafeConnector`, checks SHA-256 before extraction, and audits archive members, paths, links, and sizes. If Windows `tar.exe` cannot read LZMA, a SHA-256-verified temporary `ip7z/7zip` `7zr.exe` extracts the archive. No 7-Zip install is required, and the app EXE does not grow.
- **Embedded local playback with automatic fallback (`worldmedia_mpv_host.py`, `worldmedia_mpv_player.py`, `src/lib/mpv-client.js`):** Native `mpv.exe` plays inside the Windows app window (`--wid` on a WinForms child panel, with overlapped Windows named-pipe JSON IPC). Local video gets hardware decoding (MKV, HEVC, 10-bit, AV1, AVI, and DTS/AC3/FLAC), instant scrubbing, native audio-track and embedded or sidecar subtitle switching (ASS, SRT, PGS, and VTT), resume bookmarks, and double-click fullscreen. Overlays, modals, and other tabs hide the MPV window and hand keyboard focus back. If MPV is off, not installed, or the app is a plain browser, playback uses built-in WebView2/FFmpeg automatically.

### Computer -- Cleaner Playlist Drag-and-Drop (Issue #10)
- **Insertion line only (`src/styles/computer.css`):** Reordering tracks inside the same Computer playlist shows only the horizontal row insertion line. The Playlists panel and its header are no longer wrapped in a full-screen yellow outline.
- **Inner list highlight (`src/styles/computer.css`):** Dragging external tracks or a `.cue` file into a playlist highlights only the inner track viewport, with rounded corners.

## 0.2.50 - 2026-12-11

Release focused on an **Issue #10** fix: Ctrl/Shift-selected rows in every Computer table show their full selection highlight immediately while the pointer is still hovering, instead of waiting until the pointer leaves.

### Computer -- Immediate Multi-Select Highlight While Hovering (Issue #10)
- **Hover no longer hides the selection (`src/styles/computer.css`):** Ctrl/Shift-selected rows in Songs, Favorites, Playlists, Videos, Audiobooks, and Folder trees show their full selection highlight at once, while the cursor is still over the row. The hover background no longer wins over the selection fill.

## 0.2.49 - 2026-12-11

Release focused on two **Discussion #9** Computer folder tree upgrades: a true blank left indentation gutter with accent-highlighted expanded folder headers, and a global **Always expand subfolders** toggle moved to the Computer toolbar with an expanded-tree bars icon.

### Computer -- Folder Tree Indentation and Accent Headers (Discussion #9)
- **Blank left gutter (`src/styles/computer.css`, `src/modes/computer-table.js`):** Expanded subfolder tracks and nested child subfolders shift their entire row contents (star, track number, title, and icons) inward by a clear blank left gutter (32 px per level up to 96 px, adapting on a narrow panel) with a subtle 1 px vertical guide line. Length columns stay aligned and the 36 px virtualized row height stays crisp.
- **Accent-highlighted expanded headers (`src/styles/computer.css`):** Expanded subfolder header rows inherit the active theme's accent highlight (for example yellow/amber with dark text in Studio Amber & Teal, teal with dark text in Dark, deep teal with white text in Light) across folder label, icon, chevron, song count, hover, and keyboard focus rings. Collapsed subfolder rows stay neutral.

### Computer -- Always Expand Subfolders Toolbar Toggle (Discussion #9)
- **Moved beside Shuffle all (`src/modes/computer.js`, `src/modes/computer-music-panel.js`):** The global **Always expand subfolders** toggle left the per-folder right-hand panel header and now sits in the top Computer toolbar beside **Shuffle all** (Music -> Folders view only). The panel keeps only the per-folder **Expand all** / **Collapse all** chevron beside **Rescan** and **Close**.
- **Expanded-tree bars icon (`src/modes/computer.js`):** The padlock icon is replaced with a five-bar expanded-tree icon (full bar on top and bottom with three shorter indented bars inside). It lights up in the active theme accent when enabled. The setting remains `settings.computerFoldersExpandLock` and stays compatible with profile backups.

## 0.2.48 - 2026-12-11

Release focused on four **Issue #10** fixes and three **Discussion #9** upgrades: playlist drag-and-drop that moves instead of duplicating, Prepare Library progress that survives updates and restarts, playlist multi-select removal, Recently added drops, Computer Favorites reorder, cleaner playlist rows, and a clearer playlist rename.

### Computer -- Playlist Drag Reorder (Issue #10)
- **Move, do not copy (`src/lib/computer-selection.js`, `src/lib/computer-session-playlists.js`, `src/modes/computer.js`):** Dragging a single track or a multi-selected block inside a Computer playlist moves those rows to the drop indicator, including several CUE slices from the same audio file. `reorderKeyedList` treats the drop index as insert-before in the original list, and a drop on the block's own span does nothing. A drag from outside the playlist still appends.

### Prepare Library -- Progress Across Updates (Issue #10)
- **Restart-stable `content-v2` digest (`worldmedia_computer_precache.py`):** `precache_state.json` no longer keys finished steps to in-memory revision, generation, or art-version values. The checkpoint stores a SHA-256 of the saved folder ids plus each item's id, size, and mtime (`digest_kind: content-v2`). That digest ignores the app version and process restarts. It is cached for the current index snapshot, so later status polls do not hash the library again (a 26,000-item library is hashed once per published revision). An offline drive, an empty snapshot while saved folders still exist, or a PyInstaller `_MEI` temporary path cannot retire or relocate the checkpoint. A checkpoint written before this digest is adopted on the same folders, so an update keeps completed steps.

### Computer -- Playlist Multi-Select and Bulk Removal (Issue #10)
- **One removal for the whole selection (`src/modes/computer-playlist-view.js`, `src/lib/computer-session-playlists.js`, `src/modes/computer.js`):** Ctrl/Meta+Click and Shift+Click select cleanly. Clicking **x** on a selected row, clicking **Remove selected (N)** in the header (shown when two or more tracks are selected), or pressing Delete or Backspace removes every highlighted track. Delete and Backspace return immediately when the target is an input, textarea, or contenteditable, so Rename and Search keep editing.

### Computer -- Recently Added Drops (Issue #10)
- **Recent cards and the Favorites pill (`src/lib/computer-selection.js`, `src/modes/computer-music-panel.js`, `src/modes/computer-browse.js`, `src/modes/computer-albums.js`, `src/modes/computer.js`):** Album and movie Recently added cards, and audiobook cards while sorted by Recently added, drag onto a playlist pill, **+**, an open playlist, or the **Favorites** pill. Favorites also accepts tracks, a multi-selection, folders, albums, and artists, and it skips files that are already starred.

### Computer -- Favorites Reorder (Discussion #9)
- **Saved order (`src/lib/computer-favorites-order.js`, `src/modes/computer-favorites.js`, `src/modes/computer.js`, `src/lib/state.js`):** Drag a single starred file or a multi-selected group inside Computer Favorites, or press Alt+ArrowUp or Alt+ArrowDown. The order is stored as `settings.computerFavoritesOrder` (unique `computer:` ids) and is kept across reloads and profile backups. Ids that are not in the saved list yet append after it.

### Computer -- Cleaner Playlist Rows (Discussion #9)
- **Grip, length, and x (`src/modes/computer-playlist-view.js`, `src/styles/computer.css`):** The Up, Down, and Remove text buttons are gone. Each row has a drag grip, a length (a CUE slice uses the slice end, or the file duration, minus its start), Alt+ArrowUp and Alt+ArrowDown to nudge the selection, and a compact **x** remove button.

### Computer -- Playlist Rename Affordance (Discussion #9)
- **Pencil and hover title (`src/modes/computer-playlist-view.js`, `src/styles/computer.css`):** The playlist title shows a dashed underline and a tint when you point at it, and a compact pencil button beside the title starts rename. Focus selects the whole name. Enter commits, Escape cancels, and blur commits. Committing on blur does not rebuild the playlist pill under the pointer, so a click on another pill is not swallowed.

## 0.2.47 - 2026-12-11

Release focused on five **Issue #10** follow-up fixes from v0.2.46: the playlist-file drop hint, full-height Computer playlist lists, Computer tab and Music sub-view scroll memory, Search and rename fields during internal drags, and active playlist pill contrast.

### Computer -- Playlist Drop Hint (Issue #10)
- **Internal drags no longer raise the import banner (`src/lib/playlist-drop.js`, `src/lib/computer-selection.js`):** Dragging Computer tracks, a multi-selection, or a folder inside the app no longer shows **Drop a playlist file (.m3u, .m3u8, .pls, .xspf, .json, .csv or .cue) to import it into My Playlists**. Capture-phase drop, drag end, Escape, and leaving the window clear the banner, including when a playlist pill stops the bubble. A file dragged in from outside the app still shows the hint and still imports.

### Computer -- Full-Height Playlist Track List (Issue #10)
- **Flex height chain (`src/styles/computer.css`):** `.computer-playlist-view` and its scrollable `.computer-viewport` are a flex column with `min-height: 0`, so an open playlist fills the Computer window instead of collapsing to a single row.

### Computer -- Tab and Music Sub-View Scroll Memory (Issue #10)
- **Each view keeps its place (`src/modes/computer.js`):** Cycling **Music**, **Videos**, **Audiobooks**, **Favorites**, and session **Playlists**, and cycling Music **Folders**, **Albums**, **Artists**, **Genres**, and **Songs**, saves and restores that view's scroll spot. The restored offset does not drift at 100% or 175% display scaling. A new search starts at the top, and a rescan clamps a saved place that no longer fits.

### Computer -- Search and Rename Fields (Issue #10)
- **No JSON in text fields (`src/lib/computer-selection.js`):** An internal Computer drag no longer writes its payload to `text/plain`. A drop of that drag on an `<input>` or `<textarea>`, including **Search** and the playlist rename box, is ignored, so the field keeps what you typed.

### Computer -- Active Playlist Pill Count (Issue #10)
- **Count inherits the active chip color (`src/styles/computer.css`, `src/styles/library.css`, `src/styles/base.css`):** The track count on an active playlist pill uses the pill foreground (`color: inherit`, which is `--accent-contrast`). On Studio - Amber & Teal that is `#1a1102` on `#f7b944` (10.65:1), matching **Music**, **Videos**, **Audiobooks**, and **Favorites**. The count in the playlist header stays `--text-dim`.

## 0.2.46 - 2026-12-10

Release focused on **resumable Prepare Library** with four always-visible step pills (Issue #10), an **inline expandable folder tree** with expand lock, and **`.cue` cue sheets** plus **ephemeral session playlists** in Computer (Discussion #9).

### Settings -- Resumable Prepare Library (Issue #10)
- **Checkpoint outside the purgeable cache (`worldmedia_computer_precache.py`):** Prepare Library writes completed steps atomically to `<state_root>/precache_state.json`, keyed to the library index revision. Cancelling during Waveforms keeps completed **Folders** and **Artwork** steps across retries and app restarts. **Resume** skips that finished scan and artwork work in O(1) and continues at Waveforms, checking and repairing cached waveform files on disk. Clearing caches or changing library contents invalidates the affected steps. When every step is already green, Prepare Library runs a fresh scan.
- **Four step pills (`src/lib/settings.js`):** Replaced the mixed `Step 2/3` indicator with **FFmpeg**, **Folders**, **Artwork**, and **Waveforms**, always visible, moving from grey (pending) to active to green with a checkmark. An FFmpeg install failure turns that pill red. The button reads **Resume** whenever partial progress is saved.

### Computer -- Inline Expandable Folder Tree (Discussion #9)
- **Expand in place (`src/modes/computer-table.js`, `computer-music-panel.js`):** A subfolder row's folder icon button (**Expand folder** / **Collapse folder**) opens nested subfolders and tracks inline, with depth indentation and vertical tree guides, so a track can be clicked and played without leaving the current folder or losing scroll position. The folder name and the rest of the row still drill into the subfolder.
- **Expand all and lock (`src/modes/computer-music-panel.js`, `src/modes/computer.js`):** **Expand all** / **Collapse all** and a persisted **Lock expanded** toggle (`computerFoldersExpandLock`) sit beside **Rescan** and **Close** when a folder contains subfolders. While locked, newly opened folders, drilled subfolders, and rescans expand automatically.

### Computer -- Cue Sheets and Session Playlists (Discussion #9)
- **`.cue` import (`src/lib/cue-sheet.js`, `src/lib/playlists.js`, `src/modes/library/personal-controls.js`, `src/modes/computer.js`, `src/lib/computer-play.js`, `src/lib/player-computer.js`):** Cue sheets parse and import from Library playlist import (for `http` and `https` sheets, with clear guidance when the sheet names local files) and from Computer playlists (matching local indexed audio, including single-file multi-track `INDEX 01` timestamps at 75 fps, `INDEX 00` pregaps, long timestamps, a leading BOM, and Windows paths). Playback seeks to the track start and advances when the track ends.
- **Session playlists (`src/lib/computer-session-playlists.js`, `src/modes/computer-playlist-view.js`, `src/modes/computer.js`):** A `+` button beside **Favorites** on the Computer tab bar creates a playlist that lives in memory for the session and disappears on close unless **Lock** saves it in settings and profile backups. **Ctrl+Click** and **Shift+Click** multi-select. Drag one track, a multi-selected group, or a whole folder, album, or artist onto a playlist pill or `+`. Playlists can be renamed, reordered, played, and shuffled, and a `.cue` file can be dropped directly on one.

## 0.2.45 - 2026-12-10

Release focused on **Show in Computer from the player bar**, a Computer right-hand panel that **stays on what you chose**, and **steady Computer grids at every Windows display scaling** (Issue #6).

### Player Bar -- Show in Computer (Issue #6)
- **Artwork and song title open the playing file (`src/lib/player-locate.js`, `src/main.js`, `src/modes/computer.js`, `computer-music-panel.js`, `computer-window.js`):** While a local file plays, clicking either one, or pressing Enter or Space on it, jumps to its album, artist, genre, folder or song row, its video or clip folder, or its audiobook chapter, clearing an active search so it can always be reached. Streams and a hidden Computer tab leave both non-interactive.
- **Station pictures (`src/modes/library/picture-drop.js`):** A picture file dropped on the player bar artwork sets the picture of the saved station that owned the bar at the time of the drop.

### Computer Tab -- Browsing Stays Put (Issue #6)
- **The panel keeps your choice (`src/modes/computer-music-panel.js`, `computer.js`):** Once you open a folder or tile, the right-hand panel no longer snaps back to the playing track when tracks advance, views or tabs switch, or the panel is closed. **Close** returns to the **Your music** overview, and each Music view remembers its own open tile and scroll spot. Before you open anything, the panel still follows playback.

### Computer Tab -- Steady Grids at Every Display Scaling (Issue #6)
- **Scrollbar measurement (`src/modes/computer-music-panel.js`):** Fixed a 1 px rounding error at Windows scaling such as 125%, 150%, 175% or 225% that briefly dropped a grid column on the way back from Now Playing, and prevented a phantom 1 px gutter beside overlay scrollbars.
- **Column changes (`src/modes/computer-window.js`):** A change in column count now keeps the items at the top of the view instead of the raw pixel offset, fixing the jump down the list (for example J to L) after Now Playing, a window resize or **Large video**, including at the bottom of a list and after a refresh while the tab is hidden.

## 0.2.44 - 2026-12-09

Release focused on **per-list scroll memory in the Computer right-hand panel** and a **steady Now Playing layout** (Issue #6), plus a **vertical A-Z index** for large local libraries (Discussion #8).

### Computer Tab -- Per-List Scroll Memory in the Right-Hand Panel (Issue #6)
- **Every song list keeps its spot (`src/modes/computer-music-panel.js`, `computer.js`, `computer-window.js`):** Each folder, album, artist and genre song list in the docked right-hand panel now remembers its exact scroll position when you go from one tile to another, close and reopen it, or switch between primary tabs (Computer, Now Playing, Library and the rest). The 200 most recently saved lists are kept while the app is open, and a list that got shorter is clamped safely.

### Now Playing -- Steady Layout While the Wikipedia Card Loads (Issue #6)
- **No more jump after opening the tab (`src/modes/now-playing.js`, `src/styles/now-playing.css`):** Fixed the vertical jump (about 124 px) when the Wikipedia card finished loading some 300-450 ms after Now Playing opened. The card's space is now reserved, unseen, as soon as the tab is built, unless the last lookup had nothing to show. If no article is found, the space stays blank until the track changes.
- **Hidden means hidden:** The card takes no space when Wikipedia summaries are off or do not apply, including in wide layouts.

### Computer Tab -- Vertical A-Z Index (Discussion #8)
- **New `#` / `A`-`Z` index (`src/modes/computer-alpha-scrubber.js`):** A slim vertical index sits beside local Computer views of 24 or more items sorted alphabetically: Music Songs, Albums, Artists, Genres and Folders; Videos All videos, Movies, Shows and Folders; Audiobooks Books, Authors, Genres and Folders. In Folders it covers the folder tiles; the file list keeps its own order.
- **Click, drag or keyboard:** Click a letter to jump, or drag along the index with a floating letter badge. The current letter stays highlighted as you scroll or resize. Up, Down, Home and End move between letters that have items, and focusing a letter does not scroll the page.
- **Matches the sort order:** Letters are grouped with the same collator the views sort by, so the AE ligature falls under A, the sharp s under S, and a leading "The " is skipped.
- **Slimmer right-hand panel:** The docked panel's minimum width is 40-60 px narrower, and the docked grid always keeps a 24 px slot for the index, so it keeps full card columns and does not reflow when you sort or search.

## 0.2.43 - 2026-12-09

Release focused on **Computer Tab Exact Scroll & Location Preservation Across Tab Switches** (Issue #6).

### Computer Tab -- Exact Scroll & Location Preservation Across Tab Switches (Issue #6)
- **No more drift when you return to the Computer tab (`src/modes/computer.js`):** Fixed the jump up the list after switching away from the Computer tab and coming back. Docked-panel grids (Albums, Artists, Genres, Folders and Movies) restored your scroll at full width, then the side panel docked and narrowed the column count, so you landed rows above where you left. The saved spot is now placed again once the panel has docked.
- **Exact row and tile offsets (`anchorExact`):** The saved position now keeps the exact row or tile offset (`src/modes/computer-window.js`, `computer-table.js`, `computer-albums.js`, `computer-browse.js`, `computer-favorites.js`) across every Computer grid and table view: Songs, Albums, Artists, Genres, Folders, Movies, All videos, Shows, Favorites, Audiobooks, Authors and book chapters. It holds even when no row is focused or the playing track changes while you are away, and it is clamped safely if the list shrinks. Back, Escape and keyboard navigation behave as before.

## 0.2.42 - 2026-12-09

Release focused on **Higher 3D Model Collection Limits (5,000 Models & 5 MB Manifest)** and an **Expanded 21-Pack 3D Model Catalog (2,000 Animated Models on GitHub Releases)**.

### Visualizer 3D Overlays -- Higher 3D Model Collection Limits
- **5,000 models and 5 MB manifests (`worldmedia_models3d.py`, `src/visualizer/model3d-search.js`):** Raised `MAX_MODELS` and `MODEL3D_PACK_MAX_MODELS` from `2,000` to `5,000`, and `MAX_MANIFEST_BYTES` from `2 MB` to `5 MB`, so all downloadable Built-in 3D Model Packs can be installed alongside the starter models and a large personal `My 3D Folder` collection without running into the old cap. External network sources remain capped at 24 per site.

### Visualizer 3D Overlays -- Expanded 21-Pack 3D Model Catalog
- **21 themed bundles on the [`models3d-packs`](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) release:** Expanded from 8 packs (233 models) to 21 balanced themed bundles (2,000 verified animated models, ~3.6 GB total, 63-289 MB per pack) covering AAA Sculpted Showcase (Talking Heads, Heroes, Wildlife/Sea Life, Aircraft), Sculta Classics & Duos/Trios, Toon Kit Characters, and Creature Kit Animals & Dragons -- all installable on demand inside **Visualizer -> 3D Overlays -> Get 3D Packs**.
- **Pack builder (`scripts/build_model3d_packs.py`):** Added `###` subcategory parsing and balanced volume splitting, plus checks that every pack and the pack index stay within the limits the app enforces.

## 0.2.41 - 2026-12-09

Release focused on **Consistent First Embedded Cover Art Across All Views (Audiobooks & Local Audio)** and **Now Playing Hover-Cycle Arrows for Multi-Image Embedded Artwork** (Issue #6).

### Computer Tab -- Consistent First Embedded Cover Art Across All Views (Audiobooks & Local Audio)
- **Fixed picture 2 showing on cards and the player bar (`worldmedia_computer_art.py`, `worldmedia_routes_computer.py`):** Fixed an Issue #6 bug where audiobooks and local audio files with multiple embedded images showed picture 2 on grid cards and the player bar while Now Playing showed picture 1. Two causes: the small-tile 1 MB fast path skipped an oversized cover and fell through to the next image, and MP3/FLAC/Ogg extraction preferred picture-type 3 (front cover) over file order.
- **One file-order rule for every format (`worldmedia_computer_art.py`):** Unified MP3 (ID3 `APIC`), M4A/M4B (MP4 `covr`), FLAC, and Ogg/Opus extraction so each returns deduplicated embedded images strictly in file order (`index 0` is always first), shrinks an oversized picture 0 through FFmpeg instead of falling through to picture 2, and keeps full image/pixel/symlink validation with offline count caching.

### Now Playing -- Hover-Cycle Arrows for Multi-Image Embedded Artwork
- **Picture index & count header (`worldmedia_routes_computer.py`, `src/lib/artwork.js`):** `/api/v1/computer/art/<id>` now accepts `?index=0..31` and answers with an `X-WorldMedia-Art-Count` header carrying the number of embedded images in the file.
- **Hover/focus arrows & `1 / N` counter (`src/modes/now-playing.js`, `src/styles/now-playing.css`):** When the playing audiobook or audio track has more than one embedded image, subtle `<` / `>` arrow buttons and a `1 / N` counter appear on Now Playing cover hover or keyboard focus, cycling cleanly with wrap-around, request cancellation, synced ambient background, in-memory cache reuse, and automatic reset to image 1 on track change.

## 0.2.40 - 2026-12-08

Release focused on **Visualizer 3D Overlays Downloadable 3D Model Packs**, **Recursive `My 3D Folder` Subfolders & In-App Folders Filter Bar**, and **Universal 3D Rig Expansion (35 live bone families)** with the new **[docs/3D_RIG_BONE_NAMES.md](docs/3D_RIG_BONE_NAMES.md)** authoring guide.

### Visualizer 3D Overlays -- Downloadable 3D Model Packs (Built-in Expansion via GitHub Releases)
- **Get 3D Packs drawer & GitHub release catalog (`worldmedia_models3d_packs.py`, `src/visualizer/model3d-packs-panel.js`, `src/visualizer/model3d-panel.js`, `src/visualizer/model3d-controller.js`):** Added a **Get 3D Packs** drawer inside the Visualizer's 3D Overlays section that connects on demand to the dedicated `models3d-packs` GitHub release (8 themed bundles totaling 233 animated models: AAA Sculpted Showcase & Talking Heads, Anime & Club Dancers, Classic Heroes/Glam/Stage, Fantasy & Dragons, Aliens/Robots/Elementals, Dancing Animals, Monsters/Cryptids/Skeletons, and Face-to-Face Duos & Trios).
- **Verified streaming installs & persistent storage (`worldmedia_models3d_packs.py`, `worldmedia_models3d.py`):** Streams downloads with live progress bar, cancel, SHA-256 verification, strict zip/GLB validation, and one-click update/remove into persistent `WorldMediaWindows-data/models3d-packs/` (survives EXE updates and never touches the user's own `My 3D Folder`).
- **Live Built-in count, pack filter pills & pack builder (`src/visualizer/model3d-panel.js`, `src/visualizer/model3d-controller.js`, `scripts/build_model3d_packs.py`):** Added live **`Built-in (N)`** model count on the Built-in pill, clickable **Folders** filter pills for downloaded Built-in packs + `Starter Built-ins`, and reusable `scripts/build_model3d_packs.py` for generating and publishing future packs.

### Visualizer 3D Overlays -- Recursive `My 3D Folder` Subfolders & In-App Folders Filter Bar
- **Recursive local folder scanning (`worldmedia_models3d.py`, `src/visualizer/model3d-search.js`):** Scans `WorldMediaWindows-data/models3d/` recursively up to 4 levels deep and up to 2,000 `.glb` models with per-subfolder `manifest.json` support, space-friendly folder names, and strict symlink/junction/path-traversal protection.
- **Folders filter pill bar & path persistence (`src/visualizer/model3d-panel.js`, `src/visualizer/model3d-controller.js`):** Automatically displays a **Folders** filter pill bar (`All (N)`, per-folder pills with counts, `Top folder (K)`) that filters both the scrollable model list and Free-Flow shuffle immediately, with folder badges on rows and Saved/Hidden persistence up to 240-character paths.

### Visualizer 3D Overlays -- Universal 3D Rig Expansion (35 Live Bone Families) + Authoring Guide
- **Facial & skull bones (`src/visualizer/model3d-rig.js`):** Added live choreography for `eye`/`eyeball`/`pupil`/`iris`, `eyelid`/`lid` (including upper/lower `_top`/`_bot`/`lower_`), `brow`/`eyebrow`, `ear`/`horn`, and `tongue` chains alongside existing `head` and `jaw`.
- **Mechanical & prop bones (`src/visualizer/model3d-rig.js`):** Added continuous face-on Z-spinners (`gear`, `cog`, `disc`, `vinyl`, `turntable`, `propeller`, `blade`, `spinner`), rolling `wheel` (X), flat-spinning `rotor` (Y), bass-pumping `speaker`/`woofer`/`cone`/`sub`/`subwoofer` (+Z excursion), and levitating `orb`/`crystal`/`gem`/`rune`/`shard`/`floater`/`hover` alongside existing `ring` and `piston`.
- **Organic & creature bones (`src/visualizer/model3d-rig.js`):** Added flowing multi-strand waves (`hair`, `cape`, `ribbon`, `flame`, `fire`, `cloth`, `strand`, `chain`, `banner`), snapping `claw`/`pincer`/`mandible`, and multi-legged tripod gaits (`spider_leg`, `bug_leg`, `insect_leg`, `mech_leg`, `crawler`, `leg_1_l`...) without colliding with humanoid `upper_leg`/`lower_leg`.
- **Safe matching, smooth motion & authoring guide (`src/visualizer/model3d-rig.js`, `docs/3D_RIG_BONE_NAMES.md`):** Added `left_`/`right_` prefix side support (`left_eye`, `right_wing`, `left_upper_arm`), strict word-boundary matching so unrelated bones (`earring`, `submesh`, `orbit`, `firearm`, Mixamo `LeftArm`) stay untouched, smooth continuous spinner transitions across builds/drops/breakdowns/wraps, full compatibility when mixed onto humanoid dancers (keeping floor grounding intact), zero per-frame allocations, and the new [docs/3D_RIG_BONE_NAMES.md](docs/3D_RIG_BONE_NAMES.md) authoring guide.

## 0.2.39 - 2026-12-08

Release focused on **Visualizer 3D Overlays occasional foreground close-up passes (Scale > 100%)** and **livelier leg and hip choreography across all 16 dances**.

### Visualizer 3D Overlays -- Occasional Foreground Close-Up Passes (Scale > 100%)
- **Expanded Scale range (`src/lib/visualizer-settings.js`, `src/visualizer/model3d-panel.js`):** Expanded the 3D Overlay Scale slider from `35%-120%` to `35%-150%` (step `5%`) with clean `OME-SHOW-1:` share-code round-tripping. `35%-100%` stays unchanged for a clear, polite background show.
- **Foreground close-up passes (`src/visualizer/model3d-renderer.js`):** Above `100%`, resting size grows gently (`1 + 0.18 * closeup`) while the lead copy stays at normal depth ~80% of the time and glides in for an occasional brief (~4.6s every ~23s) foreground close-up pass -- rotating framing across **face/upper body**, **mid-section**, and **kicking feet** -- before sweeping cleanly off-screen with smooth alpha fade and returning at normal depth.
- **Near-plane & portrait/high-FOV safety (`src/visualizer/model3d-renderer.js`):** Near-plane safe depth bounds (`closeupNearestTz`) prevent polygon slicing on both solid geometric models and forward-kicking skinned dancers, and portrait/high-FOV sweep exits clear the screen cleanly.

### Visualizer 3D Rig Choreography -- Livelier Legs & Hip Movement Across All 16 Dances
- **Upgraded lower-body motion (`src/visualizer/model3d-rig.js`):** Upgraded lower-body weight shifts, hip sway/tilt/twist, and alternating knee/ankle articulation across Robot Pop & Lock, Hands-Up Party, Disco Point, Muzz / Rave, The Floss, Headbang Thrash, Hakken, Club Fist-Pump, Side-to-Side Groove, and subtle hip flow on Melbourne Shuffle, Jumpstyle, Running Man, and Low Squat Kick so no routine looks glued to the floor.
- **Floor-grounded & allocation-free (`src/visualizer/model3d-rig.js`):** All 16 dances remain cleanly floor-grounded with zero leg crossing at Wild energy and zero per-frame allocations.

## 0.2.38 - 2026-12-08

Release focused on **Visualizer 3D Overlays grounded foot physics, calibrated dance tempo, clean silhouettes, and solid skinned limbs**.

### Visualizer 3D Overlays -- Grounded Foot Physics, Calibrated Tempo, Clean Silhouettes & Solid Skinned Limbs
- **Per-performer floor grounding (`src/visualizer/model3d-rig.js`):** Added post-FK floor grounding (`groundRig`) across single and multi-performer (`g1:`/`g2:`/`g3:`) rigs with unprefixed child-bone inheritance and zero per-frame allocations (`0` bytes over 400,000 poses), keeping every dancer's standing foot locked to the floor plane (0 sinking, 0 hovering -- with controlled hops only during Jumpstyle/drop jumps).
- **Calibrated natural human tempo (`src/visualizer/model3d-rig.js`):** Recalibrated dance phrasing across all 16 routines with 4-beat kick cycles, 2-beat rhythmic steps, and silky ease-in-out kick/snap curves, bringing peak limb velocity from `5.68` down to `<= 2.21` radii/beat.
- **Clean silhouettes (`src/visualizer/model3d-rig.js`):** Eliminated torso clipping in Floss, leg crossing in Charleston, behind-the-back arms in Can-Can / Robot / Disco Point, and excessive lateral lean in Side-Kick Flare.
- **Solid skinned limbs (`src/visualizer/model3d-renderer.js`):** Set `MODEL3D_SKIN_MORPH_SCALE = 0` and uniform scale on actively dancing skinned dancers so limbs stay 100% crisp and anatomical, while static rig mode and unskinned forms still morph and squash at full strength.

## 0.2.37 - 2026-12-08

Release focused on **Visualizer 3D Overlays graceful rig choreography, duo/trio prefixes, morph damping, and clearer labels** and **Now Playing custom Wikipedia article overrides (Discussion #8)**.

### Visualizer 3D Overlays -- Graceful Rig Choreography, Duo/Trio Prefixes & Morph Damping
- **Duo/trio performer prefixes (`src/visualizer/model3d-rig.js`):** Added `g1:`/`g2:`/`g3:` (up to 2-digit) colon and underscore performer prefix support so multi-person custom `.glb` models dance distinct routines simultaneously.
- **Skinned morph damping (`src/visualizer/model3d-renderer.js`):** Damped vertex morph distortion (`u_morph_scale = 0.15`) on actively dancing skinned models so limbs stay crisp and anatomical instead of warping like rubber, while static rig mode and unskinned forms keep full morph strength.
- **Upgraded 16 humanoid dance routines (`src/visualizer/model3d-rig.js`):** Refined all 16 humanoid dances with deliberate beat-synced groove holds, grounded weight shift, full shoulder/neck/hand/foot articulation, gaze stabilization, anatomical per-joint limits, 35ms/140ms audio impulse smoothing, and choreography-preserving drop/build accents with zero per-frame heap allocation.
- **Clearer source & saved labels (`src/visualizer/model3d-panel.js`):** Renamed the starred/favorites pool button from `My 3D Models (0)` to `Saved (0)` and displayed the live folder model count directly on the `My 3D Folder (N)` source pill.

### Now Playing -- Custom Wikipedia Article Override (Discussion #8)
- **Pin or reset Wikipedia articles (`src/lib/wikipedia.js`, `src/lib/wikipedia-overrides.js`, `src/lib/profile-storage.js`, `src/lib/state.js`, `worldmedia_runtime.py`, `src/modes/now-playing.js`, `src/modes/now-playing-options.js`, `src/styles/now-playing.css`):** Added a subtle 3-dot menu (`...`) on the Now Playing Wikipedia card plus a `Change Wikipedia article...` option in Now Playing Options (when Wikipedia summary is enabled and media is playing) so users can paste an English Wikipedia URL (for example `https://en.wikipedia.org/wiki/Crumb_(band)`) or exact page title to pin the right article for that artist/media topic, or reset back to automatic. Overrides persist in profile settings and are included in backups.

## 0.2.36 - 2026-12-08

Release focused on **waveform seekbar drag-to-end stability & stutter elimination (Issue #6)** and **Visualizer 3D Overlays `My 3D Folder` full shuffle, capacity, count, and scrollable list**.

### Waveform Seekbar Drag-to-End Stability & Stutter Fix (Issue #6)
- **End-clamped interactive scrubbing (`src/lib/player-waveform.js`, `src/lib/player.js`, `src/modes/now-playing.js`):** Clamped interactive waveform/seekbar clicks and drags 1 second short of the end (10% on clips under 10s) across the bottom player bar waveform, Now Playing wide waveform, and plain range slider.
- **Smooth drag preview & single clean seek (`src/lib/player-waveform.js`, `src/lib/player.js`, `src/modes/now-playing.js`):** Previewed scrub position smoothly during drag with one clean seek on release (eliminating the ~0.5s record-skip stutter), and held natural `ended` events firing mid-drag so scrubbing near the end never falls off the cliff into the next file.

### Visualizer 3D Overlays -- My 3D Folder Full Shuffle, Count & Scrollable List
- **500-model local capacity & full-folder shuffle (`worldmedia_models3d.py`, `src/visualizer/model3d-search.js`, `src/visualizer/model3d-controller.js`):** Raised local `My 3D Folder` capacity to 500 models / 1 MB manifest and included every model in `My 3D Folder` in Free-Flow shuffle instead of slicing off the first 24 before shuffling, while keeping online sources polite at 24 each.
- **Scrollable list, live count & clearer tooltip (`src/visualizer/model3d-panel.js`, `src/visualizer/visualizer.css`):** Displayed all folder models in the scrollable results list (even in short windows), showed the live folder model count under the source pills, and clarified the `My 3D Models (0)` tooltip.

## 0.2.35 - 2026-12-08

Maintenance release focused on **UI polish and Local Media stability**, fixing audiobook Resume/Bookmark button jumping, Rename Playlist text field hover cursors, and single-folder rescan thumbnail flashing.

### Audiobook Resume / Bookmark Button Stability
- **Stable button order & startup guard (`src/modes/computer-browse.js`):** Moved the conditional **Resume** button to the right of **+ Bookmark** and bookmark chips on the Computer audiobook detail page, and added a `startBook` startup guard so clicking **Play** never transiently flashes **Resume** while loading.

### Rename Playlist Text Field Hover Cursor
- **Text cursor on `.chip` text inputs (`src/styles/library.css`):** Fixed `.chip`-styled text inputs (including the Rename Playlist dialog input and 4 sibling text inputs) inheriting `cursor: pointer`, setting `cursor: text` on enabled chip text fields and `cursor: default` on disabled chips while keeping `cursor: pointer` on chip buttons, selects, checkboxes, and radios.

### Single-Folder Local Media Rescan Thumbnail Stability
- **Scoped artwork invalidation & in-place updates (`src/lib/artwork.js`, `src/lib/computer-library.js`, `src/modes/computer-albums.js`, `src/modes/computer-music-panel.js`, `src/modes/computer.js`, `src/modes/computer-browse.js`):** Scoped artwork cache invalidation and in-place card/panel updates to the rescanned/changed folder(s) across Folders, Albums, Movies, open folder pages, and the docked Music panel so rescanning one folder refreshes only that folder's (and its ancestors') thumbnails without reloading or flashing untouched audio folder cards.

## 0.2.34 - 2026-12-08

Maintenance release focused on **Library IPTV & playlist detail panel cleanup (Issue #6)**, replacing fake-clickable tag chips with compact non-interactive labels and eliminating duplicate tags and redundant descriptions.

### Library IPTV & Playlist Detail Panel Cleanup (Issue #6)
- **Non-interactive `.detail-tag` labels (`src/modes/library/detail.js`, `src/styles/library.css`):** Replaced fake-clickable `.chip` tags in the right-hand detail panel with compact, non-interactive `.detail-tag` labels (`cursor: default`, no hover button glow, clean multi-line wrapping, verified contrast, and `forced-colors` support).
- **Header-aware tag deduplication (`src/modes/library/detail.js`):** Deduplicated tags case-insensitively and omitted any tag that already appears in the detail header (playlist/source badge, country, language, year, license, or content rating).
- **Redundant & empty description suppression (`src/modes/library/detail.js`, `src/styles/library.css`):** Omitted empty descriptions and redundant descriptions that only repeat the source/playlist badge, verbatim title, or separated tag list (eliminating duplicate `"Entertainment"` lines on IPTV/playlist channels while preserving real descriptions and Computer file info), tightened `.detail-description` margin and wrapping (`margin: 0; overflow-wrap: anywhere;`), and added `__contentHidden` defense-in-depth.

## 0.2.33 - 2026-12-08

Release focused on fixing the **Computer -> Videos split-folder single-files panel height** when resizing the floating video dock (Issue #6) and expanding **Visualizer 3D Overlays** with **16 selectable rig dances**, **Hardstyle Mix (8)**, and **independent multi-dancer choreography**.

### Computer -> Videos Split-Folder Single-Files Panel Height Fix (Issue #6)
- **Steady split-pane heights regardless of video size (`src/styles/computer.css`):** Removed flex-item `padding-bottom: var(--computer-clearance)` from the top folder grid when a visible `.computer-folder-table-scroll` sits below it, and moved bottom scroll clearance on `.computer-album-page > .computer-folder-table-scroll` and `.computer-artist-page > .computer-table-scroll` to an inner `::after` block while keeping `scroll-padding-bottom: var(--computer-clearance)`. Resizing the floating video dock (Off / Small / Large) no longer inflates the subfolder grid or shrinks/clips the single-files panel below it.

### Visualizer 3D Overlays -- 16 Selectable Rig Dances, Hardstyle Mix & Independent Multi-Dancer Support
- **16 selectable rig dances & mix modes (`src/visualizer/model3d-rig.js`, `src/visualizer/model3d-panel.js`, `src/visualizer/model3d-controller.js`, `src/lib/visualizer-settings.js`):** Expanded **Rig motion** with **16 directly selectable dances** (`Club Fist-Pump`, `Robot Pop & Lock`, `Side-to-Side Groove`, `Hands-Up Party`, `Melbourne Shuffle`, `Jumpstyle`, `Hakken`, `Muzz / Rave`, `Disco Point`, `The Floss`, `Running Man`, `Headbang Thrash`, `Can-Can High-Kick`, `Side-Kick Flare`, `Charleston Swivel-Kick`, and `Low Squat Kick`), plus **Live Mix (all 16)** and **Hardstyle Mix (8)**; **Shuffle** selects active dances without freezing into `Static`.
- **Independent multi-dancer choreography (`src/visualizer/model3d-rig.js`, `src/visualizer/model3d-renderer.js`):** Multi-copy dances (`Twin Orbit`, `Dancing Trio`, `Squadron Fly-By`, `Kaleido Ring`, `Meteor Rain`) and 2-person custom `.glb` models using performer bone prefixes (`p1_*` / `p2_*`, `dancer1_*` / `dancer2_*`, `char1_*` / `char2_*` within a single `<= 32`-bone skin) automatically perform distinct simultaneous dances on the beat, with anatomical knee caps and verified zero-GC per-frame rig evaluation.

## 0.2.32 - 2026-12-07

Maintenance release focused on **Now Playing custom station artwork & station logos rounded corners (Issue #6)** and **Tuner Web bookmarks & Library Favorites/History custom station pictures**.

### Now Playing Custom Station Artwork & Logos Rounded Corners (Issue #6)
- **Flex-centered hero art with direct rounded corners (`src/styles/now-playing.css`):** Flex-centered `.np-art` and applied crisp rounded corners (`border-radius: clamp(10px, 1.6cqmin, 22px)`) and a soft `drop-shadow` directly to custom station pictures (`.np-art-img.is-station-image`) and station logos (`.np-art.is-logo`), removing the 9% inset padding halo around station logos while keeping forced-colors accessible (`filter: none`).
- **Automatic natural aspect scaling (`src/modes/now-playing.js`, `src/styles/now-playing.css`):** Added `syncArtAspect()` (`data-aspect="wide" | "tall"`) so small or non-square station pictures and logos still fill the hero slot cleanly with rounded corners on all four corners and zero cropping.

### Tuner Web Bookmarks & Library Favorites/History Custom Station Pictures
- **Tuner Web bookmarks (`src/styles/tuner.css`):** Updated `.pill-art-img.is-station-image` to use `width: auto; height: auto` so non-square custom station pictures on Web bookmarks hug their natural aspect ratio with rounded corners and no letterbox bars.
- **Library Favorites/History (`src/styles/library.css`):** Flex-centered `.library-root.is-personal-view .card-thumb` and updated `.library-root.is-personal-view .card-thumb img.is-station-image` so non-square custom station pictures hug their natural aspect ratio with rounded corners (`var(--radius-sm)`) and transparent letterbox-free framing.

## 0.2.31 - 2026-12-07

Release focused on a major **Visualizer Show & VJ Stage upgrade**: **Fullscreen & quantized VJ Stage Controls**, **In-Scene Track Toast**, **One-Click Shows, Custom Presets & Share Codes**, **The Conductor & Clip Upgrades**, **3D Overlays Expressive Rigging, Stage Controls & Local 3D Folder**, and **Beat Reactor & Visualizer 3-Way Audit Hardening + Beat & Music Controls**.

### Visualizer TV / Fullscreen & VJ Stage Controls
- **Fullscreen & beat/downbeat-quantized VJ shortcuts (`src/visualizer/vj-controls.js`, `src/visualizer/index.js`, `src/visualizer/visualizer.css`):** Added clean Fullscreen (`F` or double-click), beat/downbeat-quantized live shortcuts (`N`/`P`/`C`/`O`/`X`/`M`/`H`/`S`/`?` plus `T` Tap Tempo and `B` Beat 1), **Hold** (`H`), an on-screen **Cheat Sheet** (`?`), and high-resolution PNG **Snapshot** (`S`) export that composites 3D overlay blend modes cleanly.

### In-Scene Track Toast
- **Beat-aware floating track card (`src/visualizer/track-toast.js`, `src/visualizer/track-boundary.js`, `src/visualizer/index.js`):** Added a beat-aware, contrast-verified floating track card inside the Visualizer that announces track, station, radio ICY, and Browser audio changes without cluttering the stage.

### One-Click Shows, Custom Presets & Share Codes
- **Built-in & custom Shows (`src/visualizer/shows.js`, `src/visualizer/index.js`):** Added 5 built-in Shows (`Chill Ambient`, `Club Wild`, `Retro VJ`, `3D Showcase`, `Pure Psychedelic`), up to 24 saved custom Shows, compact `OME-SHOW-1:` import/export share codes, multi-select **Show Shuffle** pools, **Source Auto-Pick**, and **Per-Song Signature Look**.

### The Conductor & Clip Upgrades
- **Coordinated choreography & flash guard (`src/visualizer/conductor.js`, `src/visualizer/structure.js`, `src/visualizer/loop.js`):** Added **The Conductor** (`Off` / `Subtle` / `Full`) to coordinate build-ups, drops, and breakdowns across Visualizer layers under a combined photosensitivity flash guard.
- **Clip FX & Bar-Locked Clip Loops (`src/visualizer/clips.js`, `src/visualizer/clip-layer.js`, `src/visualizer/overlay-layer.js`):** Added **Frame-Diff Neon**, **Silhouette Mask**, **Channel Surf TV Static**, and downbeat-locked **Bar-Locked Clip Loops**.

### 3D Overlays -- Expressive Rigging, Non-Obtrusive Stage Controls & Local 3D Folder
- **32-bone GPU skinning & beat-synced dance routines (`src/visualizer/model3d-rig.js`, `src/visualizer/model3d-renderer.js`, `src/visualizer/model3d-parser.js`, `src/visualizer/model3d-controller.js`, `public/models3d/`):** Added WebGL1-safe 32-bone GPU skinning with multi-move beat-synced dance routines (4 rotating humanoid routines + build/drop/breakdown choreography + expressive winged-skull sweeps, roaring jaw, and gyroscope rings + upright stage framing) and bundled rigged **`Built-in`** models (`Cyber Beat-Bot` and `Synth Beat-Skull` merged cleanly into `Built-in`).
- **Non-obtrusive stage controls (`src/visualizer/model3d-panel.js`, `src/visualizer/model3d-controller.js`, `src/visualizer/model3d-renderer.js`):** Added **Scale** (`35-120%`, default `75%`), **Placement** (`Lower Stage` default, Corners, Perimeter, Center), and **Blend** (`Screen` default, Lighten, Normal).
- **Local `My 3D Folder` (`worldmedia_models3d.py`, `worldmedia_server.py`, `src/visualizer/model3d-search.js`, `src/visualizer/model3d-panel.js`):** Added read-only, token-authenticated `/api/v1/models3d/*` browsing and loading for local `.glb`/`.stl` model folders.

### Beat Reactor & Visualizer 3-Way Audit Hardening + Beat & Music Controls
- **Audio analysis & unified musical transport (`src/visualizer/reactor.js`, `src/visualizer/musical-clock.js`, `src/visualizer/overlay-drive.js`, `src/visualizer/overlay-sync.js`, `src/visualizer/loop.js`, `src/visualizer/track-boundary.js`):** Switched to a **Pre-EQ** default visual tap (with a live Pre/Post-EQ toggle), upgraded Browser-tab loopback to unsmoothed float FFT with stale-packet recovery, added low-volume byte spectrum compensation (Spectrum overlay & Cymatics), fixed GPU/canvas overlay energy drive, unified musical transport across Overlays/Clips/3D/FX/VJ/Toast/Shows (15 FPS crossing latches, credible downbeat lock), enforced single drop ownership and strict flash-budget enforcement, and hardened ICY/Browser/gapless track boundaries.
- **Direct Beat & Music Controls (`src/visualizer/music-controls.js`, `src/visualizer/index.js`, `src/visualizer/visualizer.css`):** Added **Tap Tempo**, `/2`, `x2`, **Beat 1**, **Auto**, pre-limiter **Reactivity** (`50%-150%`), **Energy Lock**, **Bluetooth Audio Offset** + `outputLatency`, and live telemetry.

## 0.2.30 - 2026-12-07

Release focused on **Stream URL sidebar quick-play & one-click primary delete (Discussion #8)**, **Computer tab folder breadcrumbs long-name overflow fix (Issue #6)**, **broken/reconnecting `"Try next"` button accuracy (Issue #6)**, and **online HLS VOD subtitles & stale caption cleanup (Issue #6)**.

### Stream URL Sidebar Quick-Play & One-Click Primary Delete (Discussion #8)
- **Backup stream quick-play (`src/modes/library/stream-addresses.js`, `src/lib/player.js`, `src/lib/media-failover.js`, `src/styles/library.css`):** Added a **`Play`** button on every backup address row in the Library detail **Stream address...** editor so users can test or play any backup stream URL directly (including unsaved valid edits) without reordering saved streams or falling back to Main, with live **`Playing now`** badge support.
- **One-click primary stream removal (`src/modes/library/stream-addresses.js`, `src/styles/library.css`):** Added a **`Remove`** button beside the **`Main address`** field that deletes the primary stream URL and automatically promotes the first non-empty backup into Main (or clears Main cleanly when no backups remain), while keeping **`Restore original`** available before saving.

### Computer Tab Folder Breadcrumbs Long-Name Overflow Fix (Issue #6)
- **Single-line truncated folder breadcrumbs (`src/styles/computer.css`):** Fixed Computer folder breadcrumb pills wrapping to 2-3 lines and bleeding clipped text into the bottom button padding when folder names are long; breadcrumbs now render as crisp single-line truncated pills (`24ch` parent crumbs, `36ch` current folder) with full path/name tooltips on hover, plus defensive `grid-template-columns: minmax(0, 1fr)` on `.computer-card-body`.

### Broken/Reconnecting `"Try next"` Button Accuracy (Issue #6)
- **Context-aware visibility & non-looping skip (`src/lib/player.js`, `src/modes/library/index.js`, `src/modes/library/render.js`, `src/modes/tuner.js`, `src/modes/now-playing-surprise.js`):** Hid `#player-next-broken` (**"Try next"**) whenever no active mode or list has a distinct next playable item (such as Now Playing without Surprise Me active, Visualizer, Browser, single-item filtered lists, or Tuner with fewer than 2 stations), and fixed Library `tryNext()` so it resolves the active item reliably and never loops onto the same broken item.

### Online HLS VOD Subtitles & Stale Caption Cleanup (Issue #6)
- **Reliable HLS VOD WebVTT subtitle rendering (`src/lib/stream-captions.js`, `src/lib/player.js`):** Fixed online HLS VOD subtitle selection where `English` could remain clickable yet show no captions by guarding `stream-captions.js` `sync()` against re-entrancy, setting `hls.subtitleDisplay = true` before assigning `hls.subtitleTrack`, broadening `hlsIndex` matching (ISO 639-2/639-1 codes, language-name labels, single-track fallback, and SDH WebVTT `captions` tracks), suppressing stale leftover `TextTrack`s from prior streams on subtitle-free VOD content, and wiring `SUBTITLE_TRACK_LOADED`.
- **Expanded HLS VOD relay capacity (`worldmedia_media.py`):** Raised `MAX_CHILDREN_PER_ROOT` (`4096` -> `12288`) and `MAX_REGISTRATIONS` (`8192` -> `24576`) so long VOD HLS movies combining video, audio, and WebVTT subtitle segments do not hit `HLS_CHILD_LIMIT`.

## 0.2.29 - 2026-12-07

Release focused on **Computer subtitle activation & embedded MKV ASS/SRT reliability (Issue #6)** and **My Playlists default playlist cover artwork (Discussion #8)**.

### Computer Subtitle Activation & Embedded MKV ASS/SRT Reliability (Issue #6)
- **Resilient embedded subtitle conversion (`worldmedia_computer_subtitles.py`):** Fixed embedded MKV/MP4 subtitle conversion failing and auto-deselecting back to `Off` when subtitle streams contain legacy non-UTF-8 bytes (such as Windows-1252, CP1251, or CP1250), ASS leading `\N` or double `\N\N` blank lines, or late non-fatal container errors; adds strict-first conversion with permissive charset/error fallback, line-level legacy decoding, WebVTT cue blank-line normalization, and path-redacted failure logging.
- **Prevented `hls.js` subtitle track clobbering (`src/lib/computer-play.js`):** Disabled `hls.js` native text-track and caption controllers (`renderTextTracksNatively: false`, `enableWebVTT: false`, `enableCEA708Captions: false`, `enableIMSC1: false`) for converted Computer HLS video (`HEVC >>> H.264`) so `hls.js` cannot wipe cues or disable external `<track>` subtitles.
- **Guarded `<track>` attachment (`src/lib/computer-tracks.js`):** Guarded `<track>` attachment against spurious `video.textTracks` `change` events and disabled stale caption tracks from prior online streams.

### My Playlists Default Playlist Cover Artwork (Discussion #8)
- **Playlist-wide `Cover` & `Clear cover` controls (`src/modes/library/personal-controls.js`, `src/modes/library/index.js`, `src/modes/library/shell-refs.js`, `src/styles/library.css`):** Added a **`Cover`** button (click to pick an image or drag-and-drop an image file) and contextual **`Clear cover`** action right beside `Rename` in **My Playlists** so users can assign one default cover image to an entire playlist -- ideal for dynamic VOD playlists like Pluto VOD whose movie titles rotate regularly.
- **Scoped storage, fallback priority & live refresh (`src/lib/station-images.js`, `src/lib/station-image-files.js`, `src/lib/artwork.js`, `src/lib/player-ui.js`, `src/lib/tuner-card-art.js`, `src/modes/library/detail.js`, `src/modes/library/render.js`, `src/modes/library/thumbnails.js`, `src/modes/now-playing.js`, `src/modes/visualizer.js`):** Stored using existing scoped `station-images/` storage (`playlist-cover:<playlistId>`) with automatic priority (`individual custom image > M3U tvg-logo > playlist default cover > initials`), live refresh across Library, Favorites, Player Bar, Now Playing, Tuner, and Visualizer, and automatic cleanup when removing a playlist.

## 0.2.28 - 2026-12-07

Release focused on **`Prepare library` completed step pills & SVG checkmark fix**, an **EQ `Filter slope` inactive visual state**, **offline cached thumbnails & live external drive unplug detection**, and **Library rounded artwork corners & Folders pop-up font polish**.

### `Prepare library` Completed Step Pills & Checkmark Fix
- **SVG checkmark rendering fix (`src/lib/settings.js`, `src/styles/base.css`):** Fixed the WebView2/Chromium `SVGElement` `hidden` attribute bug via `setHiddenAttr` so checkmark icons render crisply inside green status pills.
- **Per-phase green completion pills (`src/lib/settings.js`, `src/styles/base.css`):** Added green completion pills with checkmarks as each phase finishes (**`FFmpeg installed`**, **`Folders scanned`**, **`Artwork cached`**, and **`Waveforms built`**) alongside the active step indicator pill while running.

### EQ `Filter slope` Inactive Visual State
- **Pass-gated accent highlight (`src/lib/eq-overlay.js`, `src/styles/eq.css`):** Gated the bright accent highlight on `[data-eq-slope-group][data-pass-active="true"]` so `12 dB` / `24 dB` / `Brickwall` stay visually muted/neutral when neither High-Pass nor Low-Pass is engaged, lighting up gold as soon as either cutoff handle is dragged in while remaining clickable to pre-select a slope beforehand.

### Offline Cached Thumbnails & External Drive Unplug Detection
- **Broader offline artwork fallback (`worldmedia_computer_art.py`):** Added offline fallback lookup in `ComputerArt._offline()` across `(large, folder_scope)` -> `(large, False)` -> `(False, True)` -> `(False, False)` plus sidecar `large -> small` fallback so thumbnails pre-cached by `Prepare library` also serve offline for Folders tiles and detail pages.
- **Stable offline sidecar pointers (`worldmedia_computer_art.py`, `worldmedia_computer_precache.py`):** Dropped volatile per-rescan `art_ver` from default offline sidecar pointer keys (retaining legacy fallback), persisted no-FFmpeg sidecar caches/pointers, and updated `ComputerPrecache._art_is_cached()` to repair missing offline sidecar pointers on re-run.
- **Dynamic external drive availability detection (`src/modes/computer.js`):** Added lightweight periodic (`8s` when visible & idle) plus window `focus`/`visibilitychange` availability refreshes on the Computer tab so unplugging or replugging an external drive updates live.

### Library Rounded Corners & Folders Pop-Up Font
- **Rounded station artwork corners (`src/styles/library.css`):** Restored rounded corners (`var(--radius-sm)`) on Library personal-view station image cards (removing the `border-radius: 0` override) and updated `.detail-thumb.is-station-image` to hug its natural aspect ratio so `border-radius: var(--radius)` rounds the visible artwork corners cleanly.
- **Consistent Folders pop-up typography (`src/styles/computer.css`):** Updated `.computer-folder-path` in the Folders pop-up from monospace (`var(--font-mono)`) to `inherit` to match the UI sans-serif font.

## 0.2.27 - 2026-12-07

Release focused on **reliable in-app update persistence with graceful WebView2 shutdown**, a **Now Playing LED Loudness indicator**, and **improved offline folder relink discoverability in the Computer tab**.

### In-App Update Persistence & Graceful WebView2 Shutdown
- **Profile flush before update apply (`src/lib/settings.js`):** Clicking **`Restart & install`** now awaits `flushProfileHandoff()` before triggering `/api/v1/updates/apply`, guaranteeing recent EQ and settings changes (including Brickwall `48 dB/oct` filter slope) are flushed to `profile-preferences.json`.
- **Graceful WebView2 window close (`worldmedia_server.py`, `worldmedia_native.py`):** `finish_process_shutdown()` now gracefully closes the main `pywebview` window (`window.destroy()`, with a `3.5s` failsafe fallback) so Chromium/WebView2 cleanly commits `localStorage` to `webview2_data` before exiting and swapping binaries.

### Now Playing LED Loudness Indicator
- **Illuminated accent rails & `LOUDNESS` pill (`src/modes/now-playing.js`, `src/styles/now-playing.css`, `src/styles/meter-stylizer.css`):** Added matching top and bottom illuminated accent rails and a **`LOUDNESS`** pill on the Now Playing LED meter whenever Loudness is engaged (via manual toggle or Night schedule).
- **Mute priority:** Mute always takes priority and overrides the Loudness indicator whenever **`MUTED`** is active.

### Offline Folder Relink Discoverability
- **Offline indicator on the `Folders` button (`src/modes/computer.js`, `src/styles/computer.css`):** The Computer tab `Folders` button now highlights missing or moved folders (`Folders (N offline)` / `Folders (total, N offline)`) with a warning dot and descriptive tooltip.
- **Highlighted `Locate...` action (`src/modes/computer-folders.js`, `src/styles/computer.css`):** Highlighted the existing **`Locate...`** button inside `Folders` with primary styling and a tooltip explaining that pointing a moved folder to its new path preserves cached artwork, waveforms, bookmarks, notes, and resume positions.

## 0.2.26 - 2026-12-07

Release focused on **eliminating the red `"EQ Suspended"` flash on transitions and pausing**, a **streamlined bottom-bar Quick EQ Preset Menu**, **single-bar Tuner controls**, a **streamlined Audiobook header with the `Media` label**, and **verbose `Prepare library` scan progress with an `FFmpeg installed` checkmark badge**.

### No Red `"EQ Suspended"` Flash on Transitions & Pausing
- **Transient `suspended` debounce (`src/lib/capture-ui.js`):** Added a `1200ms` grace-period debounce on transient `AudioContext` `suspended` states (both native and Browser tab) so track transitions, pausing, and `resume()` handoffs never flash the main EQ button red, while genuine hard `'unavailable'` and `'error'` states still surface immediately.

### Streamlined Bottom-Bar EQ Quick-Select Menu
- **Header `Flat` pill & cleaner popover (`src/lib/eq-quick-menu.js`, `src/styles/eq.css`):** Removed the redundant bottom footer (`Reset to flat` + `Open Equalizer...`), moved **`Flat`** into the top-right header pill (disabled and marked active when already flat), and omitted the duplicate `Flat` row from the built-in list so `Flat` stays one click away even in custom-only mode.

### Single-Bar Tuner Controls
- **Consolidated top transport bar (`src/modes/tuner.js`, `src/styles/tuner.css`):** Moved the Tuner transport controls (`Shuffle`, `Prev`, `Next`, and the Browser button) into the primary top bar beside `[...]`, eliminating the mostly-empty full-width second bar whenever no receiver status message is shown.

### Streamlined Audiobook Header & `Media` Label
- **Cleaner Audiobook playback controls (`src/modes/computer-browse.js`, `src/modes/computer.js`, `src/styles/computer.css`):** Hides `Resume <time>` while the book is actively playing, places it neatly beside `+ Bookmark` when stopped with saved progress, and replaces the `Play from start` text button with a compact Play icon button (`title="Play from start"`).
- **Consistent `Media` label (`src/modes/computer-browse.js`, `src/modes/computer.js`, `src/modes/now-playing.js`, `src/modes/book-reader.js`):** Renamed `Maps & Art` to **`Media`** (`Media (N)`) across the Audiobook view, Now Playing, and Book Reader modal.

### Verbose `Prepare library` Scan Progress & FFmpeg Checkmark
- **Live step-by-step scan visibility (`worldmedia_computer_library.py`, `worldmedia_computer_precache.py`, `src/lib/settings.js`, `src/styles/base.css`):** Surfaces live folder counts, safe folder display names, scanned item totals, tag-reading counts, and step pills (`Step 1/3` to `3/3`) during library preparation.
- **At-a-glance FFmpeg readiness:** Added a live **`FFmpeg installed`** checkmark badge in Settings -> Prepare library so users can confirm immediately that FFmpeg is ready and scanning is actively progressing.

## 0.2.25 - 2026-12-06

Release focused on **fixing the Windows 1-click self-updater (`Restart & Install`) swap & relaunch**, a **bottom-bar Quick EQ Preset Menu with a persisted Hide built-in presets filter**, an **Audiobook Notes `Clear` button fix**, and **Live TV video dock hover polish with duplicate native fullscreen removal**.

### Self-Updater (`Restart & Install`) Windows Swap & Relaunch Fix
- **Reliable PowerShell swap launch:** Replaced mutually exclusive `CREATE_NO_WINDOW | DETACHED_PROCESS` with `CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP` in `worldmedia_updates.py` so Windows PowerShell executes the update swap script reliably instead of exiting early.
- **Clean PyInstaller `--onefile` relaunch:** Scrubbed PyInstaller `--onefile` environment variables (`_MEI*`, `_PYI_*`, `PYINSTALLER_*`) both in `Popen(env=...)` and inside the PowerShell helper before `Start-Process` so the relaunched EXE boots cleanly instead of failing on the deleted temporary folder.
- **Safer file locking, paths & cleanup:** Waits for the child PID, frozen bootloader parent PID, and any process locking `WorldMediaWindows.exe` before swapping; writes the helper `.ps1` with UTF-8 BOM (`utf-8-sig`) for PowerShell 5.1 non-ASCII path safety; logs unexpected swap errors to `.update-error.log` (silently removed on success); and cleans up stale `.new` files on startup.
- **End-to-end Windows verification:** Verified with real Windows `powershell.exe` end-to-end swap and relaunch tests for both `single-exe` and `portable-zip` installs. *(Users upgrading from v0.2.23/v0.2.24 should download v0.2.25 once manually; starting from v0.2.25 onward, 1-click Restart & Install works end-to-end.)*

### Bottom-Bar Quick EQ Preset Menu & Custom-Only Preset Filter
- **Instant bottom-bar preset switcher:** Added a compact quick-select chevron button right beside the bottom-bar EQ button that opens a portaled preset popover with active checkmark, quick bypass/flat controls, and instant preset switching without opening the full EQ dialog.
- **Persisted custom-only preset filter:** Added a persisted **Hide built-in presets** toggle in both the EQ dialog and the quick menu for a clean custom-only preset list.

### Audiobook Notes `Clear` Button Fix
- **Keep Notes open on Clear:** Clicking **Clear** in Audiobook Notes (`src/modes/book-notes.js`) now clears and persists the empty note, updates the status to `Cleared.`, refocuses the textarea, and keeps the Notes dialog open instead of closing it.

### Live TV Commercial Button Hover-Only & Duplicate Fullscreen Removal
- **Hover-only Commercial dock button:** The Commercial button on the video dock now stays hidden until hovering/focusing the video (or tapping on touch), while remaining visible whenever Commercial ducking is active.
- **No duplicate native fullscreen control:** Hid the redundant greyed-out native `<video>` fullscreen button (`::-webkit-media-controls-fullscreen-button`) so only the working dock fullscreen button is shown.

## 0.2.24 - 2026-12-06

Release focused on a **live Browser seekbar & timestamps in the bottom player bar**, **Brickwall (`12 / 24 / 48 dB/oct`) EQ High-Pass & Low-Pass filter slopes**, **EQ & modal polish**, **at-a-glance Shuffle scope visibility**, and a **Visualizer Settings overhaul with faster `2 bars` and `4 bars` cadences**.

### Live Browser Seekbar & Timestamps
- **Direct Browser-tab timeline control:** Connected the bottom player bar seekbar, elapsed time, and duration directly to Browser-tab playback across YouTube, Vimeo, SoundCloud, Tubi, and HTML5 `<video>`/`<audio>` players.
- **Smooth scrubbing & live detection:** Added smooth live scrubbing, arrow-key seeking, background timeline polling across tabs, and automatic `LIVE` badge handling for live streams.

### Brickwall EQ High-Pass & Low-Pass Filters (`12 / 24 / 48 dB/oct`)
- **Selectable filter slopes:** Added a Filter slope selector (`12 dB`, `24 dB`, `Brickwall` 48 dB/oct) backed by 4 cascaded 8th-order Butterworth Web Audio stages for razor-sharp static hiss and low-rumble removal with a flat passband.
- **Live graph, persistence & Browser sync:** Plotted the active slope live on the EQ frequency-response graph, saved it with custom presets and per-station EQ curves, and synced it to the Browser tab.

### EQ & Modal Polish
- **Safe drag-outside modal handling:** Prevented accidental modal closure when dragging text or sliders from inside a dialog out onto the backdrop across EQ, Settings, Song Log, Book Reader, and the Browser panel.
- **Crisp disabled no-op EQ buttons:** Greyed out no-op EQ buttons (`Reset to flat` when flat, `Save new preset` when empty or unchanged, and `Rename`/`Delete` on built-in presets) with clear disabled styling.
- **Suppressed Edge autofill popups:** Disabled Edge's `"this was saved in Microsoft Edge"` autofill popups on the main app WebView2 (`IsGeneralAutofillEnabled = False`) and added `autocomplete="off"` to app text inputs.
- **Readable disabled dropdown options:** Fixed dark/low-contrast `<option disabled>` text (such as `Manual curve` in the EQ Preset dropdown) on Studio (Amber & Teal) and all other themes.

### At-a-Glance Shuffle Scope Visibility
- **Active highlights & live scope readouts:** Added active highlights on `Shuffle all` and Folder / Album / Artist / Favorites `Shuffle` buttons, a compact scope badge and rich tooltips on the bottom player bar's Shuffle button, and live scope labels on Now Playing's shuffle badge.

### Visualizer Settings Overhaul & Faster Bar Cadences
- **Reliable `Play` & `Next` for Clip Scenes and 3D Overlays:** Fixed `Play` and `Next` to skip stuck loads, clear retry backoffs, show live loading/error status even while a clip is active, fall back to progressive MP4 streams on PeerTube for `downloadEnabled: false` videos, accept Wikimedia 3D `?utm_source` URLs, allow re-opening local `.glb`/`.stl` files after Hide, apply live Brightness dimming on 3D Overlays, hide the settings panel while the photosensitivity notice is declined, and keep Picture Quality summary and external settings in sync.
- **Faster `2 bars` & `4 bars` bar cadences:** Added **`2 bars`** and **`4 bars`** options to every Visualizer bar selector (`Scene Shuffle`, `Clip Scenes`, `3D Overlays`, `Effects`) with scaled dwell floors and 2-bar phrase snapping.
- **Dedicated `Change overlays` bar dropdown:** Added a dedicated **`Change overlays`** bar dropdown (`With the scene`, `Every 2, 4, 8, 16, 32 bars`) to the Overlays section.

## 0.2.23 - 2026-12-06

Release focused on a **1-click in-app self-updater**, **draggable High-Pass & Low-Pass filters on the EQ graph**, **eliminating local music artwork re-rendering & flicker**, **fixing Now Playing `Stream Details` overflow on Large video**, and **CI test stability**.

### 1-Click In-App Self-Updater (`Settings -> About -> Check for updates`)
- **Single-file EXE & portable ZIP auto-detection:** Checking for updates detects both single-file EXE (`WorldMediaWindows.exe`) and portable ZIP installs automatically.
- **Verified HTTPS download & atomic swap:** Downloads directly from official GitHub Releases over HTTPS with live progress and **Cancel**, verifies the exact `SHA256SUMS.txt` digest plus PE/ZIP safety checks, and performs an atomic `.bak`-protected swap + auto-relaunch while leaving `WorldMediaWindows-data/` completely untouched.

### Draggable High-Pass & Low-Pass Filters on the EQ Graph
- **Interactive cutoff handles on the EQ response curve:** Added left (`20-600 Hz` High-Pass / Low-Cut) and right (`1-20 kHz` Low-Pass / High-Cut) draggable vertical cutoff handles with gold top thumbs, shaded cut regions, and live frequency readout pills directly on the Equalizer's frequency-response graph.
- **Exact 2nd-order Butterworth DSP & persistence:** Powered by exact 2nd-order Butterworth Web Audio biquad filters (bit-transparent when Off or bypassed) and synced to Browser-tab EQ as well, with full keyboard/wheel/double-click reset support and automatic saving in custom presets and per-station EQ curves.

### Eliminated Local Music Artwork Re-Rendering & Flicker
- **2,000-entry persistent reusable object-URL cache:** Upgraded the Computer artwork memory cache to 2,000 persistent reusable object URLs (including folder covers) and painted cached covers synchronously on mount with zero blank/initials flicker.
- **Preserved mounted DOM cards:** Preserved mounted main-screen and right-rail DOM cards across artist/subfolder selections and loudness/probe metadata updates so covers never re-render or blink during browsing.

### Fixed Now Playing `Stream Details` Overflow on Large Video
- **Bounded card scrolling & compact Large-video spacing:** Bounded `.np-info` cleanly with internal vertical scrolling and compact Large-video spacing/meter sizing so `Stream Details` never spills past the bottom of the rounded card frame at any window or video size.

### CI Test Stability
- **Deterministic NTFS mtime ordering:** Stabilized `test_oldest_used_trim_and_protect_open_file` in `tests_python/test_computer_convert.py` with explicit monotonic timestamps to prevent NTFS same-millisecond mtime tie flakes.

## 0.2.22 - 2026-12-06

Release focused on **eliminating the bottom-bar & full-width waveform glitch when switching tracks (`<` / `>`)**.

### Glitch-Free Bottom Bar & Full-Width Waveform on Track Switches
- **Steady wide waveform across finite/on-demand switches:** Separated seekability from metadata-load readiness in `src/modes/now-playing.js` so switching between finite/on-demand items (Computer files, audiobooks, podcasts, and videos) keeps `.np-wide-waveform` visible and `#app[data-wide-waveform="true"]` steady across the switch instead of collapsing for 50-300 ms and popping the mini seekbar back into the bottom player bar.
- **No spurious `data-fit` layout jumps:** Fixed a CSS specificity collision in `src/styles/wide-waveform.css` where the wide-waveform player-bar grid override interfered with `#player-bar[data-measuring]` and `[data-fit="stack"]`, preventing spurious `data-fit` jumps during track-switch re-measurement.
- **Immediate hide on live streams and stop:** Switching to live Radio/TV streams or stopping playback still hides the wide waveform immediately.

## 0.2.21 - 2026-12-06

Release focused on an **animated live codec badge on Now Playing**, **fixed chapter hover card layering and a steady full-width waveform**, **5x-10x faster secondary audio track switching on local videos**, a **one-touch `Prepare library` setup button in Settings**, and **eliminating the Tuner video-box flash when switching from local video to Web Radio**.

### Now Playing Animated Live Codec Badge
- **Live codec telemetry pill (`DTS >>> AAC`, `AC-3 >>> AAC`, `HEVC >>> H.264`, `ALAC >>> FLAC`):** Replaced the `"Playing a converted copy"` label, `?` help cursor, and verbose tooltip with a sleek theme-tinted codec pill showing the actual live source-to-target conversion codecs and softly pulsing/flowing chevrons.
- **Playback and motion aware:** Chevron animation pauses automatically when playback is paused and honors `prefers-reduced-motion`.

### Chapter Hover Card Z-Index & Steady Full-Width Waveform
- **Always-on-top chapter cards:** Portaled `.waveform-hover-card` to `document.body` (`position: fixed; z-index: 260`) so chapter hover cards always render cleanly in front of `#video-dock`.
- **Rock-steady full-width seekbar:** Lifted `#video-dock` above `.np-wide-waveform` so the full-width Now Playing seekbar stays 100% steady full-width and never resizes or shifts when video opens or changes size.

### 5x-10x Faster Secondary Audio Track Switching on Local Videos
- **Bounded LRU `ffprobe` metadata cache:** Reuses parsed stream probe metadata across track switches (215 ms -> ~2 ms on switch).
- **Zero-copy hardlinked donor TS segment remuxing:** Reuses already-encoded video via `-c:v copy` and transcodes audio-only to AAC so switching tracks on watched or buffered segments finishes in ~0.6-0.8 s instead of 4-8 s.
- **Faster startup and software encoding:** Publishes the first segment immediately for clean MKV/MP4 containers and uses `-preset superfast` for software `libx264`.

### One-Touch `Prepare library` Setup Button in Settings
- **Background library warm-up:** Added a one-touch **Prepare library** button in **Settings -> Storage** that installs FFmpeg (if needed), scans saved Computer folders, and gently pre-caches uncached embedded artwork thumbnails and audio waveforms in the background.
- **Safe and responsive controls:** Reports live phase progress, skips already-cached files in O(1), skips disconnected/offline drives safely, respects the **Save caches** guard, and supports instant **Cancel**.

### Tuner Local Video -> Web Radio Transition Fix
- **No outgoing video-box flash:** Switching from a local Computer video to a Web Radio station or Web bookmark on Tuner now clears the video reservation cleanly without briefly flashing the incoming radio station's artwork inside the outgoing video placeholder box.

## 0.2.20 - 2026-12-06

Release focused on the **Now Playing full-width waveform & floating chapter hover card**, **targeted Computer rescans with unexpected full-rescan fixes**, and **consistent rounded artwork corners** across non-square covers and posters.

### Now Playing Full-Width Waveform & Floating Chapter Hover Card
- **Full-width waveform toggle:** Added **Full-width waveform** in **Now Playing -> Options** to dock a high-resolution (up to 360 bars) seekbar across the bottom of Now Playing for seekable media. It hides automatically on live Radio/TV streams, hides the duplicate mini waveform in the bottom player bar (`#app[data-wide-waveform="true"]`), and remains usable even when the bottom player bar is collapsed.
- **Floating Chapter Hover Card:** Hovering either the Now Playing wide waveform or the bottom player bar waveform now shows a floating chapter card with chapter number, title, time range, duration, and diamond/tick chapter markers with gentle snapping on audiobooks, chaptered MKVs, and podcasts (and a compact timestamp pill on non-chaptered tracks).
- **Opt-in `Show Surprise me` toggle:** Added **Show Surprise me** in **Now Playing -> Options** (OFF by default) so the bottom of Now Playing stays clean until opted in.

### Targeted Rescan & Unexpected Full-Rescan Fixes
- **Context-aware toolbar Rescan:** Toolbar **Rescan** now displays explicit scope labels (`Rescan folder`, `Rescan audiobooks`, `Rescan videos`, `Rescan music`, or `Rescan all`) and only walks the active folder/subfolder or the saved roots containing that media type instead of scanning all 23,000+ files.
- **Per-folder Rescan buttons:** Added a per-folder **Rescan** button beside Rename/Remove on every saved folder row in **Folders (N)**, plus a **Rescan all folders** header button.
- **Eliminated 5 unexpected full-rescan triggers:** Preloaded saved libraries no longer trigger an automatic full walk on first Computer/Music tab visit, scoped rescans clear `firstScan`, `markFileMissing` uses non-manual scoped scans, `onRescanFolder` no longer falls back to all roots, and `relocate_folder` and manual art-version bumps stay scoped per root.

### Consistent Rounded Artwork Corners
- Non-square audiobook covers and movie posters on Now Playing, Tuner station thumbnails, Player bar station pictures, Computer artist-album/movie-side covers, and Library thumbnails now hug their natural aspect ratio with uniform rounded corners and zero cropping.

## 0.2.19 - 2026-12-06

Release focused on **dynamic auto-refreshing online playlists**, **upgraded Subtitles & Audio track popovers**, **auto-scrolling player-bar status messages**, and **Computer / Now Playing polish**.

### Dynamic Online Playlists (Auto-Refreshing M3U/PLS/XSPF Subscriptions)
- **GitHub & Gist raw link conversion:** Pasting a GitHub `/blob/`, `/raw/`, or Gist playlist link into **Library -> My Playlists -> Add link** automatically converts it to its raw URL and saves it as a live-refreshable playlist (`source_url`, `refresh_mode`, `refreshed_at`).
- **Live refresh controls:** Added a live status bar with one-click **Refresh** and an **Auto-refresh** schedule (`On launch`, `Every 6h`, `Daily`, or `Manual`).
- **Smart in-place refresh:** Refreshes match items across rotating query tokens (such as `?jwt=...`), `tvg-id`, and title/group so stable item IDs and saved **Favorites** (including custom names, categories, EQ curves, and backup streams) stay intact while stream URLs update automatically; failed fetches preserve existing items cleanly.

### Subtitles & Audio Track Popovers Fixed and Upgraded
- **Clean placement and expanded sizing:** Both `#player-subtitles-menu` and `#player-audio-menu` now sit 8 px above the bottom player bar border instead of overlapping it, and expand taller/wider (`max-height` up to available space above the bar, `#player-audio-menu` up to `440px` wide) so tracks stay visible without unnecessary scrolling.
- **Clearer audio track list:** Audio track choices now display `1.`, `2.`, `3.` numbering, subtle horizontal divider lines between rows, and deduplicated `Track N:` prefixes.

### Auto-Scrolling Player-Bar Capture & Error Status Text
- Long capture or error messages in the bottom player bar now show a full hover tooltip and smoothly scroll horizontally when truncated, pausing on hover and respecting reduced motion.

### Computer & Now Playing Polish
- **Single-book Audiobook folder shortcut:** Clicking an Audiobooks folder with no subfolders and 1 book now opens the Book/Chapters page directly instead of an intermediary 1-row table, with **Back** returning cleanly to the folders grid.
- **Removed redundant `Shuffle all` button:** Removed the duplicate `Shuffle all` button inside the Computer -> Music `Your music` overview card since the top toolbar already provides `Shuffle all`.
- **Now Playing `"Playing a converted copy"` tooltip:** Added an explanatory tooltip detailing why WebView2 streams a temporary FFmpeg-compatible copy for unsupported local formats/audio tracks without modifying original files.

## 0.2.18 - 2026-12-06

Release focused on **faster staggered backup-stream failover**, a **Picture** button active indicator, and eliminating the 1-2 px dead click rim on buttons and cards.

### Faster Staggered Backup-Stream Failover
- **Staggered parallel race:** User backup streams (`addresses.ordered`) now launch in a staggered parallel race (3 s head start for the primary stream, then backup 1 joins in parallel, then backup 2 after another 3 s, up to 3 concurrent attempts). Immediate failures still advance with zero delay, and the first healthy stream wins while cleanly aborting and expiring all losing relays without marking aborted losers as failed.
- **Faster post-connect handover:** Ordered backup streams now hand over in 8 s (`BACKUP_START_FAILOVER_MS`) instead of waiting 30 s when a primary stream answers its manifest and then stalls before playback starts.

### Picture Button Active Indicator
- The player bar **Picture** button now mirrors the **EQ** button with a stacked `Picture` + `Default` / `Active` readout and accent highlight whenever brightness, contrast, saturation, hue, fit mode, or video quality is non-default, updating live during slider adjustments and channel switches.

### Eliminated 1-2 px Dead Click Rim on Buttons and Cards
- Removed hit-box-shrinking `:active { transform: scale(...); }` and hover-drop `:active` transforms across player bar buttons (including **Picture**, **EQ**, play/transport, favorite, and shutdown) and hovered cards/pinned tiles, replacing them with non-shrinking press feedback so clicks anywhere inside the pointer cursor area register reliably.

## 0.2.17 - 2026-12-06

Release focused on **persistent Computer artwork and waveform caches**, a faster online artwork cache, and **Picture** panel placement beside the video.

### Computer Artwork Persistent Disk Cache and Offline Recall (Discussion #8)
- **Cached on disk:** Direct sidecar posters (`poster.jpg`, `folder.jpg`, `cover.jpg`) and embedded audio covers are now cached in `cache/computer-art/`, so repeat visits load instantly without re-reading slow drives or NAS shares.
- **Offline recall:** Disconnected (`Not connected`) drives keep showing previously cached thumbnails instead of reverting every folder and album tile to initials, while playback stays safely blocked.
- Honors **Settings -> Storage -> Save caches**.

### Faster Online Artwork Cache
- The station/catalog artwork disk cache (`cache/assets-v1/`) grew from 512 to 4,096 entries and disk freshness from 6 hours to 7 days, still bounded by your Storage size/age limits and the `Save caches` toggle. Relay tokens stay short-lived.

### Persistent Audio Waveform Cache
- Local track waveforms are cached on disk (`cache/computer-waveforms/`), so replaying a track shows its waveform immediately across restarts without re-running FFmpeg.

### Picture Panel Placement Beside Video (Discussion #8)
- Opening the **Picture** panel now places it right beside the video (preferring the adjacent left or right edge) instead of jumping to the far-left edge on wide and ultrawide monitors.

### Refreshed Screenshots, Animated Demos, and Full Wiki Refresh
- Updated all GitHub screenshots, animated GIF demos, the hero showcase, and Wiki pages for v0.2.17.

## 0.2.16 - 2026-12-05

Release focused on **Visualizer Clip Scenes (VJ mode)**, native **3D overlays**, cinematic regular-overlay motion, a local video loading veil, and a full stability audit.

### Visualizer - Clip Scenes (VJ Mode)
- **Clips alongside scenes:** Mix or blend real video clips from Internet Archive, NASA, Wikimedia Commons, PeerTube, and optionally your Computer library alongside Visualizer scenes using the `Scenes`, `Clips`, `Mix`, and `Blend` modes. Multi-select `Search in` sources choose where clips come from.
- **Layer blend modes:** 8 modes (`Screen`, `Add`, `Overlay`, `Multiply`, `Difference`, `Lighten`, `Darken`, `Normal`) plus `Shuffle`, with a `Clip strength` control.
- **Looks and framings:** 6 stylized looks plus `Shuffle`, and 3 framings (`Fill window`, `Mirror fill`, `Fit whole clip`) plus `Shuffle`.
- **My Clips and timing:** A `My Clips` saved list and independent bar timing for clips.

### Visualizer - 3D Overlays
- **Native WebGL, no dependencies:** 3D overlays render natively in WebGL with zero external runtime dependencies.
- **Models:** 6 built-in procedural 3D forms (including `Live Album Art 3D`), multi-source search across Built-in, Internet Archive (`.glb`), Wikimedia Commons (`.stl`), and Poly Haven (`.glb`/`.gltf`), local `.glb`/`.stl` file loading, and a `My 3D Models` list.
- **11 GPU shader looks:** `Iridescent Chrome`, `Neon Wireframe`, `Hologram`, `Thermal`, `Liquid Glass`, `Synthwave Sunset`, `Molten Gold`, `Neon X-Ray`, `Comic Ink`, `Cosmic Plasma`, and `Original Color`, plus `Shuffle`.
- **17 tempo-driven 3D motions** (plus `Shuffle`, the default): 7 centered dances, full-screen sweeps and bounces, deep-space zooms and fly-bys, and multi-dancer formations (2 to 5 synchronized copies in one WebGL pass).
- **Audio-reactive morphs:** 6 GPU vertex morphs plus `Shuffle`.

### Visualizer - Regular Overlays Cinematic Motion and Sub-Bass Thump
- **Cinematic Motion:** Regular overlays gain `Motion` modes: `Shuffle`, `Cinematic Zoom`, `Orbit Drift`, `Dutch Roll`, `Bass Push`, and `Gentle`.
- **Sub-bass thump:** A dedicated sub-bass `thump` detector drives beat impact.

### Local Video Loading Veil and Crisp 16:9 Opening (Discussion #8)
- **Loading veil:** Local Computer videos now open with the same dark breathing-globe loading veil as live TV.
- **Immediate 16:9:** First-time TV and local video starts open immediately at 16:9 instead of a short loading box.

### Now Playing Layout Polish
- **Centered info panel:** The right-hand Now Playing info panel is vertically centered alongside the album cover whether 1, 2, or all 3 sections are visible, while the Wikipedia box still shrinks first in shorter windows.

### Stability and Audit Hardening
- **Fixes from a full multi-model audit:** Clip Scenes deck recovery, Live Album Art 3D texture loading, cancelled-startup relay cleanup, Browser EQ curve ordering, Windows loopback buffer release safety, and portable rebuild data preservation, plus dead-code cleanups.

## 0.2.15 - 2026-12-05

Release focused on **flash-free IPTV transitions** and a fixed, unified **Computer search** with cross-view jump shortcuts.

### IPTV - Flash-Free Transitions with Steady-Frame Confirmation (Issue #6)
- **Steady-frame confirmation:** Remote/live video starts and mid-playback HLS/DASH recoveries now confirm steady advancing video frames (3+ frames, at least 0.25 s of forward `mediaTime`, and 300 ms of wall time, restarting the window on backwards steps or live-edge seeks) before lifting the switching veil, and block reveal while `hls.js` recovery is in flight.
- **Unchanged fast paths:** Local Computer videos, user-paused starts, and streams already confirmed by backup failover still lift immediately without extra delay.

### Computer - Folders Search Fixed and Unified Cross-View Search (Issue #6)
- **Folders search fixed:** The docked Music `Folders` grid no longer ignores search input. `Folders`, `Albums`, `Artists`, and `Genres` now all use one fast cached search pass, showing tiles whose name matches or that contain matching songs, with parent-path labels on folder search results and live in-place updates across multi-root 24k+ song libraries.
- **Also in: jump pills:** Clickable `Also in:` pills (Artists, Albums, Folders, Songs, Genres) below the search bar jump straight to matches in other views while keeping your search query.

## 0.2.14 - 2026-12-05

Release focused on **cleaner IPTV channel switches**, **Now Playing layout polish** (no unnecessary outer scrollbar with Wikipedia), a **distinctive Commercial break icon**, and a tidier **Surprise me** bar.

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

## 0.2.13 - 2026-12-05

Release focused on **Tuner stability** (changing bands, country, source or list never starts or hijacks playback) and clear **loading cues for IPTV and live streams** in the video veil and the bottom player bar.

### Tuner - Zero Autoplay on Band, Country, Source, or List Changes
- **No more hijacked playback:** Removed `tuneAfterLoad` and `tuneChosenList`. Changing Tuner bands (Radio / TV / Music / Web / Favorites), country, media source, or refreshing lists never auto-starts or takes over playback, whether a local Computer song, a Tuner station, Browser audio, or nothing is playing.
- **Explicit actions only:** Playback starts only from turning the dial, clicking a station, Enter, arrow keys, Next / Previous, or the natural end of the queue when following that stop.
- **Pending dial turns:** A pending dial turn keeps the chosen station across list refreshes and cancels cleanly if the station disappears.

### IPTV and Live Stream Loading Cues
- **Video veil:** A gently breathing app logo with a `Loading <channel>...` caption shows during IPTV channel switches, after a 250 ms delay so instant hops stay clean black. The first IPTV tune from idle or Radio now opens the dock immediately with the loading veil.
- **Bottom player bar:** A subtle spinning accent ring around Play and a `Loading... - ` prefix before the channel's source line while connecting. It clears on `playing`, error, or Stop, and the prefix is suppressed whenever `Resolving stream...`, `Trying stream...`, or `Reconnecting...` is already shown.
- **Accessibility:** Full `prefers-reduced-motion` support for both cues.

## 0.2.12 - 2026-12-05

Release focused on the **Visualizer Overlays and Effects overhaul**, the **Computer tab docked right rail**, smooth **IPTV channel transitions** with dock fullscreen and a **Commercial** button, and a round of Issue #6 fixes.

### Visualizer Overlays and Effects
- **8 new GPU shader overlays:** Rose Window, Guilloche, Neon Wire, Phyllotaxis, Poincare Lace, Prism Veil, Liquid Ribbons and Moire Lens.
- **Overlay shuffle:** Normal / Wild modes, downbeat and syncopation sync, a continuous kick and thrash-plateau drive, and safe parameter creep.
- **Overlay favorites:** Standalone favorites (up to 64 saved sets) with chips and `Shuffle from: All / Favorites`.
- **2 new flash-safe GPU post-FX:** Chroma Ghost (luminance-pinned spectral trails) and Tempo Ripple (continuous BPM-coupled prism rings).
- **Effect shuffle:** Normal / Wild modes (Wild aims for 3 role-composed effects every 8 bars) and `warp -> optic -> echo -> finish` chain ordering.
- **Effect favorites:** Standalone FX favorites that follow the current Strength, plus a **New settings** button.
- **Effects engine:** Tempo-coupled FX clock, zero-crossing speed fix, a shared flash trigger arbiter, and safe parameter creep across 27 effects.
- **Styling:** Cohesive star, chip and action-row styling across the Overlays and Effects panels.

### Computer Tab: Stride-Snapped Docked Right Rail
- **Stride-snapped grid:** The tile grid snaps to an exact whole number of columns, with no dead strip and no tile reflow on clicks, closes or video playback.
- **Permanent right rail:** Shows the pinned selection, follows the album or folder that is playing, or shows **Your music** / **Your movies** overviews with Recently added cards and an audiobook-safe Shuffle all.
- **Anchored bottom video:** Docked video sits at the bottom of the right rail, pixel-aligned from 1080p to 4K and never covering tiles. Below 720 px it falls back to a full-area sheet, with `:not(:fullscreen)` protection.

### IPTV Transitions, Dock Fullscreen and Commercial Button
- **Dock fullscreen:** Fullscreen applies to the video dock (`#video-dock`) with a dedicated toggle, double-click and the `F` shortcut, so overlays and controls stay available.
- **Smooth channel switches:** Fade to black with a subtle delayed logo and a first-frame reveal (`requestVideoFrameCallback`), with failover continuity and reduced-motion support.
- **Commercial button:** On Live TV, a translucent click-to-restore dimming veil and a smooth transient -60% volume duck that never overwrites your saved volume.

### Fixes (Issue #6)
- **Rotary knobs:** Every rotary knob now turns the same way with the mousewheel as the main Tuner dial (wheel down turns clockwise, wheel up counter-clockwise): the Bass, Treble and Loudness tone knobs and the Equalizer Preamp, band Gain and band Q knobs.
- **Picture popover:** The Tuner no longer jumps from center to left (it positions before paint), and outside-click close is instant (`#picture-scope` autofocus removed, capture `pointerdown` dismiss).
- **Equalizer Bypass:** Disabled when the curve is flat, and shows `Flat` instead of `Bypassed`.
- **Audiobook Shuffle:** Closed every leak across Computer folders, Favorites shuffle, toolbar Shuffle all, playback guards and the Tuner Audiobooks-only band.
- **Now Playing:** The Wikipedia card fades with `.is-leaving` and keeps a steady height across track changes.
- **Library Favorites:** Clarified the `Show what's playing` tooltip.
- **Tuner:** Switching bands while a local Computer song plays no longer auto-plays TV.
- **Media Pack export:** The URL filter now handles 9 public IPTV and radio URL shapes while private credentials, tokens, Xtream credentials, emails and local hosts stay blocked. `omitted_logos` is counted separately and the export summary shows a `withheld_reasons` breakdown.

## 0.2.11 - 2026-12-04

Release focused on the **Visualizer Trip Machine** overhaul, plus Media Pack export accuracy and
Audiobook and Equalizer fixes.

### Visualizer Trip Machine
- **Menger Citadel:** Lattice-period parameter guard and safe repetition cap fix the speeding-blur defect.
- **Deep-dive fractals:** `mandelbrot`, `mandelbrot_deep`, `burning_ship`, `multibrot`, `tricorn` and
  `julia` gain curated float32 boundary targets, deeper entry points, golden-angle per-cycle rotation
  and palette travel.
- **Tempo-locked creep:** `trip-motion.js` and 40 curated profiles in `creep-profiles.js` drift scene
  parameters in time with the music.
- **Color and view motion:** `color-dance.js` (luminance-neutral monotone color dance with a continuous
  plateau drive for fast music) and `view-motion.js` (gentle view sway and ratchet).
- **Scenes:** DIFS Tunnel beat-colored rings; Buddhabrot Lab GPU swirl and chroma dance; upgraded
  built-in `own/` fractals (Escher Mirrors hyperbolic Moebius glide, Filigree Cathedral scrolling and
  winding, Julia Morph beat-driven tour, shared `fractal-material.js` plane creep and enamel hue dance).

### Media Pack Export (Issue #6)
- **URL filter:** Public IPTV, radio and CDN playlist URLs (query parameters, Akamai, Radio France,
  YouTube, Icecast and Shoutcast patterns) no longer get falsely withheld; credentials, JWTs, emails,
  private and local hosts, and opaque random tokens stay blocked.
- **Local favorites:** The summary counts local-file favorites left out (`N local-file favorites left out`),
  including local stars in `computer-stars.json`.
- **Image compaction:** Over-32 MiB compaction is uniform across large images and PNG transparency is
  preserved at every tier.

### Fixes
- **Audiobook Maps & Art (Discussion #8):** Fit mode keeps large images inside the viewer stage, the
  toggle to 100% is accurate, and the view resets to Fit when switching items.
- **Audiobook Notes (Discussion #8):** Releasing the mouse after dragging the notes resize handle past
  the dialog edge no longer dismisses the dialog.
- **Custom EQ presets (Issue #6):** Duplicate built-in or custom names get a case-insensitive
  `(2)`, `(3)` suffix on save and rename.

## 0.2.10 - 2026-12-04

Release focused on the **Media Pack Export** overhaul for public IPTV and FAST-TV streams,
plus Computer, Visualizer and regression fixes.

### Media Pack Export (public IPTV & FAST-TV URLs)
- **URL filtering overhaul (`src/lib/packs.js`, `worldmedia_packs.py`):** Public stream addresses use a
  credential denylist with safe handling of placeholder and macro values, channel-ID parameter support,
  and bounded nested-URL validation. This removes thousands of false-positive withheld Pluto, Samsung,
  DistroTV and IPTV entries and logos, while credentials, tokens, Xtream subscriber paths and private
  hosts stay blocked.
- **Proactive 32 MiB image budgeting (`worldmedia_packs.py`):** Exports check the image budget first. A
  verbatim, zero-FFmpeg fast path is used when everything fits. Otherwise images are compacted in
  progressive largest-first tiers (alpha-preserving PNG/WebP and JPEG) with a 2-worker low-CPU limit and
  deduplication, so large station-logo libraries fit with 0 skipped images.
- **Export summary:** The status now shows included counts (`Included X playlists, Y favorites, Z images.`).
  Importing an empty ZIP gives a clearer error, and playlist picture keys load reliably.

### Computer, Visualizer & Regression Fixes
- **Faster Computer thumbnails** reuse the existing file thumbnail disk cache and serve eligible
  PNG and WebP sidecars directly without FFmpeg. An eight-slot artwork queue lets other
  thumbnails load while all four FFmpeg render slots are busy.
- **Folder rows:** Row buttons are ordered `Rename`, `Locate`, `Remove`, and focus is restored after an
  action (`src/modes/computer-folders.js`).
- **Audiobook Maps & Art** finds loose images and CBZ/CBR archives in nested book and companion folders.
- **Audiobook chapters** highlight the active chapter and follow playback and seeks.
- **Tuner browsing** stays silent when you change bands or filters while idle.
- **Tuner receiver** removes duplicate live station and song text while keeping playback controls and messages.
- **Visualizer silence:** Tempo eases during silence and settles exactly within a `1e-4` deadband
  (`src/visualizer/index.js`, `src/visualizer/reactor.js`).
- **Hand-picked scenes:** Scene changes reuse the instant stage where possible.

## 0.2.9 - 2026-12-04

Feature and stability release shipping the **Visualizer Beat Reactor & Musical Choreography**
overhaul, **Audiobook Maps & Art Reader**, **Audiobook Notes**, custom **Folder Display Names**,
and a complete **Issue #6** & **Discussion #8** fix pass:

### Visualizer Beat Reactor, Musical Clock & Song Structure
- **Multi-band musical analysis (`src/visualizer/music-features.js`, `src/visualizer/musical-clock.js`, `src/visualizer/structure.js`):**
  Tracks real musical tempo, beats, 4-beat bars, and 4/8/16-bar phrases alongside multi-band spectral flux,
  chroma novelty, build/drop/breakdown/bridge detection, and musical tone.
- **Phrase-aware choreography & tempo-coupled motion (`src/visualizer/choreography.js`, `src/visualizer/reactor.js`, `src/visualizer/transition.js`, `src/visualizer/shuffle.js`, `src/visualizer/fx-shuffle.js`, `src/visualizer/overlay-shuffle.js`, `src/visualizer/drift.js`, `src/visualizer/colour-travel.js`, `src/visualizer/tone.js`):**
  Aligns dramatic scene/effect transitions with real drops, builds, and phrase boundaries while scaling
  scene drift, colour travel, and animation speed to match song tempo and tone cleanly (still strictly
  guarded by the photosensitive flash limiter).

### Audiobooks & Computer Library (Discussion #8)
- **Audiobook Companion Maps & Art Reader (`worldmedia_book_extras.py`, `src/modes/book-reader.js`, `src/modes/computer-browse.js`, `src/modes/now-playing.js`):**
  Auto-discovers loose images and `.cbz`/`.cbr` archives in the book folder and `Artwork & Maps` subfolders,
  supports drag-and-drop into portable storage (`WorldMediaWindows-data/book-extras/`), and opens an in-app
  reader from both the Book page and Now Playing.
- **Audiobook Notes (`src/lib/book-notes.js`, `src/modes/book-notes.js`, `src/modes/computer-browse.js`, `src/modes/now-playing.js`):**
  Adds a **Notes** button (with a saved-note indicator dot) on Book pages and Now Playing, stored portably
  in the profile backup and following moved audiobook files.
- **Custom Folder Display Names (`src/lib/computer-folder-names.js`, `src/modes/computer-browse.js`, `src/modes/computer-folders.js`):**
  Rename Computer folder cards non-destructively inside the app without renaming folders on disk.
- **Auto-skip single empty root folder (`src/modes/computer-browse.js`):**
  Folders view across Music, Videos, and Audiobooks skips straight past a single root folder that only holds subfolders.
- **Removed Streaming URL backup Notes input (`src/modes/library/stream-addresses.js`):**
  Decluttered backup stream rows while staying backwards-compatible with existing saved stream data.

### Bug Fixes (Issue #6)
- **Fast MKV thumbnails & timeout recovery (`worldmedia_computer_art.py`, `src/lib/artwork.js`):**
  Uses `-noaccurate_seek` before `-ss` for fast keyframe extraction on large HEVC/H.264 MKV folders, falls back once to frame 0 when needed, and returns retryable HTTP `503` on timeout instead of poisoning the 404 miss cache.
- **Movies scroll & side-panel independence (`src/styles/computer.css`):**
  Keeps the Movies grid and right-side details panel independently scrollable on desktop heights so starting/stopping playback no longer chains scrolling or snaps back to the top.
- **Audiobook folder cards prefer embedded `.m4b` covers (`worldmedia_computer_art.py`):**
  Folder tiles now prefer embedded `.m4b`/audiobook covers over loose incidental pictures (such as `Map of Narnia.jpg`), with `_FORMAT_VERSION` bumped to refresh cached folder thumbnails.
- **"Open the Visualizer" works when the Visualizer tab is hidden (`src/modes/now-playing-options.js`, `src/modes/now-playing.js`):**
  Automatically re-enables the Visualizer tab if it was hidden in Settings so the flashing-lights notice can always be opened.
- **Tuner respects `Titles: File name` (`src/modes/tuner-media.js`, `src/modes/tuner.js`):**
  Both the Videos band and mixed Favorites band now honor `computerVideoTitles` and live-update on change.
- **Uncropped Video posters on Now Playing (`src/modes/now-playing.js`, `src/styles/now-playing.css`):**
  Local video posters now render whole (`object-fit: contain`) instead of square-cropped.
- **Library Favorites "Show what's playing" tooltip (`src/modes/library/favorite-titles.js`):**
  Adds a clear hover tooltip explaining it peeks live song titles on favorite radio stations.
- **Media Pack Export for public IPTV & station images (`worldmedia_packs.py`):**
  Stops withholding public `/live/.../index.m3u8` HLS CDN streams while still strictly blocking Xtream credential URLs and tokens, expands benign public IPTV/logo query keys, packs smaller station images first, and compacts oversized non-GIF images to fit inside the 32 MiB pack cap instead of skipping dozens of logos.

## 0.2.8 - 2026-12-04

Focused quality-of-life release covering **Audiobooks**, **Computer tab layout & Videos**,
**Now Playing**, **Waveform scrubbing**, and **Favorites categories**, addressing community
requests from Discussion #8 and Issue #6:

### Audiobooks & Now Playing (Discussion #8)

- **Audiobook badge (`src/modes/now-playing.js`, `src/lib/player-computer.js`):** `.m4b` and
  audiobook files now display `AUDIOBOOK` instead of `MUSIC` on Now Playing.
- **Embedded cover priority (`worldmedia_computer_art.py`, `worldmedia_computer_library.py`,
  `src/lib/computer-catalog.js`, `src/lib/computer-play.js`):** Audiobooks prefer embedded `.m4b`
  cover art over loose incidental folder images (e.g. `Map of Narnia.jpg`), while exact
  filename-stem sidecars (`Book.jpg` beside `Book.m4b`) still win.
- **Resume & multiple timestamp Bookmarks (`src/lib/book-bookmarks.js`, `src/lib/part-resume.js`,
  `src/modes/computer-browse.js`, `src/modes/now-playing.js`, `src/lib/profile-storage.js`,
  `worldmedia_runtime.py`):** Book pages show a **Resume** button, progress bar, and manual
  timestamp bookmarks (add, one-click jump, remove with Undo) persisted across restarts and
  profile backups; Now Playing includes a live Resume & Bookmarks strip while playing an
  audiobook.
- **Audiobook grouping & sorting (`src/modes/computer.js`, `src/lib/computer-catalog.js`):**
  Added **Books / Authors / Genres / Folders** views and a **Books** sort dropdown.
- **Standalone `.m4b` grouping fix (`worldmedia_computer_probe.py`,
  `src/lib/computer-catalog.js`):** Standalone `.m4b` novels inside author or series folders keep
  their own titles and identities instead of merging into one combined book, while genuine
  multipart `.m4b` and `.mp3` books stay grouped.
- **Waveform chapter markers, bookmark dots & snap-to-chapter (`src/lib/player-waveform.js`,
  `src/lib/player.js`):** Waveform seekbar draws chapter ticks, chapter-aware hover tooltips,
  and bookmark dots with magnetic **snap-to-chapter** (hold **Shift** to bypass snap and scrub
  freely).
- **Full uncropped audiobook covers on Now Playing (`src/styles/now-playing.css`):** Portrait
  and landscape book covers display uncropped (`object-fit: contain`).

### Computer Tab, Videos & Favorites

- **Floating `Folders (N)` popover (`src/modes/computer.js`, `src/modes/computer-folders.js`,
  `src/styles/computer.css`):** Keeps the folder manager inline only when no folders are added;
  once folders exist, `Folders (N)` opens a clamped floating popover below the button instead of
  pushing the grid down ~180 px.
- **Video title source toggle (`src/lib/state.js`, `src/lib/computer-catalog.js`,
  `src/lib/computer-play.js`, `src/modes/computer-table.js`, `src/modes/computer.js`):** Added
  `Titles: Metadata` / `Titles: File name` selector in the Videos toolbar (saved as
  `settings.computerVideoTitles`) across Movies, Shows, All videos, Video Folders, and playback.
- **Preserve Movies grid scroll, details & thumbnails on play/scan (Issue #6;
  `src/lib/computer-library.js`, `src/modes/computer-albums.js`, `src/modes/computer-browse.js`):**
  Non-artwork metadata updates (duration/probe completion) no longer purge artwork caches;
  unchanged movie cards stay mounted in place, scroll anchors across live scans, and open Movie
  details keep their scroll position and focus.
- **Favorites card category popover polish (`src/modes/library/card-category.js`,
  `src/styles/library.css`):** Expanding `New category...` (or showing a message) now
  repositions the popover above the fold, scrolls the form into view with `flex: 0 0 auto`, and
  adds cleaner vertical spacing between the input and `Add` / `Cancel` buttons.

## 0.2.7 - 2026-12-03

Major usability and visual overhaul across **Computer**, **Now Playing**,
**Tuner**, and **IPTV HLS playback**, driven by live feedback and Discussion #8
/ Issue #6:

### Computer Tab, Scoped Rescan & Shuffle

- **Full-height floating side sheet (`src/modes/computer-music-panel.js`,
  `src/styles/computer.css`):** Upgraded the cramped bottom popup into a
  full-height floating side sheet (`position: absolute` — zero grid reflow, zero
  column shifts, zero artwork re-renders) fitting 15–20+ songs cleanly with a
  fixed hero and scrolling track list. Opens on the side opposite the clicked
  tile, sits at full height to the left of floating video on desktop widths, and
  stacks cleanly on narrow windows.
- **240ms floating video fade-out (`src/lib/player.js`, `src/styles/base.css`,
  `src/styles/tuner.css`):** Dismissing the floating video dock (e.g. clicking a
  song or stopping) now fades the outgoing frame smoothly over 240 ms while
  audio starts immediately; starting a new video cancels dismissal with zero
  flicker (instant under reduced motion and fullscreen).
- **Scoped folder/subfolder rescan & auto-rescan on deleted files
  (`worldmedia_computer_library.py`, `worldmedia_routes_computer.py`,
  `src/lib/computer-library.js`, `src/lib/player-computer.js`):** Extended
  `POST /api/v1/computer/scan` with optional validated `folder_id` + `subdir`
  scoping (case-aware on Windows, preserving move recovery across later full
  scans). Playing a deleted local file (`COMPUTER_FILE_GONE`) now automatically
  triggers a cooldown-guarded scoped rescan of that directory, and open Computer
  folder panels include a **Rescan** button right beside **Close**.
- **Collection-wide Shuffle all & live player-bar indicator (`src/index.html`,
  `src/lib/player.js`, `src/modes/computer.js`, `src/modes/now-playing.js`):**
  Converted Computer's top-left Shuffle control into an active **Shuffle all**
  action that immediately shuffles and plays the active collection, added a live
  **Shuffle** toggle/indicator (`#player-shuffle`) to the bottom player bar for
  Computer music/video queues, and added a subtle **Shuffle** badge on **Now
  Playing**.

### Now Playing Redesign & Live Visualizer Backdrop

- **Bottom Surprise Me bar (`src/modes/now-playing.js`, `src/styles/now-playing.css`):**
  Moved **Surprise Me** from the top to the bottom of the Now Playing tab with
  video-dock clearance.
- **Top-right `⋯` Options popover (`src/modes/now-playing-options.js`,
  `src/styles/now-playing-options.css`, `src/lib/settings.js`):** Consolidated
  **Background** (`Off`, `Cover`, `Visualizer`, `Cover + Visualizer`), **Cover
  strength** (`1–100`), **Cover blur** (`Sharp`, `Light`, `Medium`, `Strong`),
  **Visualizer strength** (`1–100`), and **File / stream details** & **About
  (Wikipedia)** show/hide toggles into one out-of-the-way popover on Now
  Playing, removing those two Now-Playing-only rows from Settings.
- **Lush cover backdrop, ambient tint & shared Visualizer backdrop
  (`src/modes/visualizer-backdrop.js`, `src/lib/now-playing-background.js`,
  `src/lib/visualizer-slot.js`, `src/main.js`):** Moved the WCAG text contrast
  guarantee onto an 84% translucent plate behind `.np-info` so album covers
  shine cleanly behind the soft veil (with a hue-matched ambient tint when no
  artwork exists), and generalized the Tuner's live Visualizer backdrop host to
  power Now Playing too with zero-remount tab handoff even on cold lazy tabs.

### Tuner Hi-Fi Receiver Overhaul

- **Cleaner single-row receiver layout (`src/modes/tuner.js`,
  `src/styles/tuner.css`):** Grouped secondary view toggles (`Stations`, `Tone
  knobs`, `Visualizer` strength stepper, `Card size`) into one **`⋯` View**
  popover, joined bands into a unified segmented pill control, restyled
  `.tuner-playback` into an inset hi-fi receiver display strip with **Shuffle**,
  **Next**, and **Open in Browser** docked onto it, turned the station list into
  a borderless preset bank with monospace channel numbers over a translucent
  panel, elevated the dial station name as the primary readout with a dark
  artwork bezel, and kept clean dark text-stroke labels on `Bass` / `Treble` /
  `Loudness`.

### IPTV HLS Playback Reliability

- **Self-healing half-open HLS auto-resume (`src/lib/player.js`):** Added a
  bounded (max 2 retries per attach) automatic resume when a non-user-paused
  IPTV HLS stream finishes buffering (`canplay` / `loadeddata` / `FRAG_BUFFERED`)
  while stuck paused under `Loading...`, strictly honoring intentional Pause
  (including native Pause during rebuffering or recovery) and autoplay denial.

## 0.2.6 - 2026-12-03

Two surgical precision & layout fixes from Issue #6 and Discussion #8:

### Waveform Seekbar Precision

- **Zero click dead-zone near the playhead (`src/lib/player.js`, `src/styles/base.css`):**
  Shrunk the invisible `.player-seek.is-waveform` range thumb from `14px` to
  `2px` and added exact pointer-capture seeking (`pointerdown`, `pointermove`,
  `pointerup`, `pointercancel`, `lostpointercapture`, plus non-passive
  `touchstart`/`touchmove` suppression and `touch-action: none`) so clicking
  even 1-5 s ahead of or behind the current playhead jumps immediately on the
  first click without Chromium native range double-seek or interrupted-drag
  freeze, while preserving slider focus for keyboard arrow seeking.

### Computer Floating Panel Layout

- **More vertical room for songs (`src/modes/computer-music-panel.js`, `src/styles/computer.css`):**
  Moved the floating Computer panel's **Back** (`←`) and **Close** buttons down
  into the empty right side of `.computer-album-hero` alongside **Play folder**
  and **Shuffle** (reclaiming ~44 px of vertical space for the song list),
  wrapping cleanly to a full-width row below `< 640px` compact layouts and
  preserving **Back** button focus across live library refreshes.

## 0.2.5 - 2026-12-03

Five community workflow & polish upgrades from Discussion #8: bulletproof
**Export Media Pack** UX & heavy-profile hardening, a non-shifting **floating
horizontal Computer music drawer** that persists across tab switches, **backup
stream source & manual notes**, **real-time stream failover status**, and a
**zero-jitter Subtitles button** during IPTV channel switches.

### Export Media Pack Hardening

- **Clear dialog feedback & validation (`src/lib/packs.js`, `src/lib/settings.js`):**
  Pre-fills a default pack name, uses inline `novalidate` red error alerts right
  inside the dialog, keeps the dialog open with live progress while exporting
  and on any error (with bold red `data-state="error"` styling), closes only on
  success, displays the exact filename and portable app `downloads\` path, and
  highlights the **Open folder** button.
- **Heavy-profile backend resilience (`worldmedia_packs.py`):** Raises the ZIP
  member limit to `2,000` (keeping `32 MiB` compressed / `64 MiB` uncompressed
  caps), tolerates empty/whitespace `favoriteGroups` or `stationimageowners`
  strings, skips unreadable station images individually instead of aborting, and
  checks each image individually against the remaining pack budget (reporting
  `skipped_images` cleanly while still exporting later smaller images that fit).

### Computer Tab Floating Horizontal Drawer

- **Zero grid reflow & zero artwork re-render (`src/modes/computer-music-panel.js`,
  `src/modes/computer.js`, `src/styles/computer.css`):** Replaced the
  grid-shrinking side flyout with an elevated floating low horizontal overlay
  card anchored over the bottom-right (stretching across below `640px`). Opening,
  swapping, or closing folders/artists/albums never changes grid columns,
  scroll position, viewport height, or mounted tile nodes; extra bottom scroll
  room on `.computer-grid-space` lets the last rows scroll cleanly above the
  drawer.
- **Persists across tab switches:** Switching from **Computer** to **Now
  Playing** (or another tab) and back restores the open floating drawer and its
  subfolder navigation stack automatically; explicit **Close** or **Escape**
  clears the remembered panel.

### IPTV Failover & Player Bar Polish

- **Backup stream source & manual notes (`src/lib/station-stream-addresses.js`,
  `src/modes/library/stream-addresses.js`):** Automatically displays matching
  imported playlist badges next to backup stream URLs (matching canonical
  normalized URLs including Unicode/percent-encoded paths) and supports an
  optional sanitized 40-character manual note per backup address synced with
  your profile.
- **Real-time stream failover status (`src/lib/player.js`, `src/lib/player-ui.js`,
  `src/modes/library/detail.js`, `src/modes/library/render.js`):** Displays live
  attempt progress (`Trying stream 1 of N`, `Failed -> Trying backup 2 of N
  (PLEX)`) across the bottom player bar (including during automatic reconnect),
  the Library detail Stream Address rows (`Trying`, `Playing`, `Failed`), and
  the active Library card, clearing cleanly on pause, stop, or connect.
- **Zero-jitter Subtitles button (`src/lib/player.js`, `src/lib/player-ui.js`,
  `src/styles/base.css`):** Reserves a steady layout slot for `#player-subtitles`
  across IPTV and online video switches (dimmed/disabled when a stream has no
  captions) so neighboring player-bar controls never jump horizontally, while
  hiding cleanly for radio/audio-only items and TV-to-audio fallbacks.

## 0.2.4 - 2026-12-03

**Infinite Flow & Sacred Filigree Visualizer Expansion Pack (+24 new visuals)**
bringing Visualizer totals to **139 scenes, 57 Post-FX, and 47 overlays**,
paired with **2 community playlist fixes** (Issue #6) and the new `packs/`
community media-pack contributor directory.

### Infinite Flow & Sacred Filigree Visualizer Pack (+24 Items: 12 Scenes, 6 Post-FX, 6 Overlays)

- **+6 Raymarched Sacred Architecture & Liquid Horizon Scenes (24 palettes):**
  `Filigree Cathedral`, `Mercury Canyon`, `Spiral Sanctum`, `Obsidian Cloister`,
  `Luminous Aqueduct`, and `Celestial Vault` — unbroken forward-gliding 3D
  architecture with carved glowing scrollwork, deep crevice occlusion, and
  iridescent liquid-chrome reflections.
- **+6 Infinite Swirling Flow & Circle-Inversion Scenes (24 palettes):**
  `Inversion Maelstrom`, `Filigree Vortex`, `Silk Eddies`, `Arabesque Infinity`,
  `Mobius Scrollwork`, and `Chrono Tapestry` — unbroken multi-scale swirling
  currents, log-polar arabesque descents, bipolar Mobius conveyors, and
  concentric depth-sorted filigree rings filling standard and 32:9 ultrawide
  viewports.
- **+6 Infinite-Flow Native Post-FX (`src/visualizer/own-fx.js`; 51 -> 57):**
  `Filigree Emboss`, `Mercury Sheen`, `Spiral Current`, `Cathedral Bloom`,
  `Inversion Halo`, and `Silk Refract` — linear-light luminance-preserving
  effects verified across WebGL1 & WebGL2.
- **+6 Sacred-Filigree Overlays (`src/visualizer/overlay-patterns.js`; 41 -> 47):**
  `Sacred Filigree`, `Gothic Rosette`, `Infinity Scrolls`, `Temple Coffer`,
  `Mobius Ribbons`, and `Chrome Caustics` (all 3 styles distinct across sizes
  `0.5-1.5`).
- **Spatial per-pixel flash-safety verification:** Added contiguous-frame
  per-pixel luminance reversal checks across `16:9`, `2.4:1`, and `32:9`
  viewports (peak reversal `0.669%` vs `1.0%` limit) with portable GPU
  capability gating.

### Community Playlist Fixes & Contributor Hub

- **Standard M3U/M3U8 export ordering:** All M3U/M3U8 exports (Backups,
  Playlists, and Media Packs) now emit `#WORLDMEDIA-BACKUP:`, `#EXTGRP:`, and
  `#EXTVLCOPT:` before `#EXTINF:-1`, keeping `#EXTINF` and the stream URL
  strictly adjacent so third-party media players preserve every station name.
  The importer remains backwards-compatible with both layouts, deduplicates
  backups by canonical stream key before the 5-backup cap, and enforces
  printable ASCII on `#EXTVLCOPT:http-user-agent`.
- **Custom short playlist names everywhere:** **Tuner** station cards and
  tooltips, the bottom player bar, **Now Playing**, and **Surprise Me** now
  display custom short playlist names (instead of `"My Playlists"`), auto-load
  playlist metadata when opening directly in Tuner, and live-refresh on rename.
- **Community Media Packs folder (`packs/README.md`):** Added step-by-step PR
  instructions for sharing curated Media Packs and becoming a GitHub
  contributor.

## 0.2.3 - 2026-12-03

Additive **Media Pack Export & Import** (`Settings -> Data -> Media Packs`) for
sharing curated playlists, favorites, categories, custom names, and station
artwork cleanly without overwriting a recipient's existing setup, plus **4
community UI polish fixes** covering Tuner tone-knob transitions, floating video
dock framing, waveform seekbar arrow-key skips, and the stopping-recording
button cursor.

### Additive Media Packs

- **Export Media Pack (`POST /api/v1/packs/export`):** Exports selected
  playlists, favorites, custom favorite names, category chips, and station
  artwork (`PNG`, `JPEG`, `WebP`, `GIF`) as a clean, shareable `.zip`
  (`pack.json`, `playlists/*.m3u8`, `images/*`) ready for direct sharing or
  GitHub pull requests (`packs/<pack-name>/`).
- **Privacy & public-stream URL safety:** Preserves legitimate public stream
  query parameters (such as `?format=aac` and `?channel=123`) while withholding
  credentialed, private-network, or unrecognized query/path/metadata URLs and
  reporting withheld/omitted/promoted counts clearly in Settings.
- **Additive Import Media Pack (`POST /api/v1/packs/import`):** Strictly
  additive merge that never overwrites or deletes existing playlists, favorites,
  custom names, category chips, or existing station pictures (including legacy
  and custom-named pictures). Skips normalized duplicate streams/playlists
  without orphaning artwork, auto-suffixes colliding playlist names, enforces
  CSRF/Origin/token, zip-slip/symlink/size-cap, and image magic-byte checks, and
  recovers cleanly with refreshed lists on partial client capacity limits.

### Community UI Polish Fixes

- **Windowed Tuner tone-knob toggle stability:** Keeps the main dial axis and
  station column steady when opening or closing the 3 tone knobs, coordinates
  knob reveal with the 180 ms dial shrink transition (respecting reduced
  motion), and preserves the station list when the stage is too short for tone
  controls.
- **Floating video dock aspect framing:** Caps `.video-dock` width from the
  video's intrinsic aspect ratio when `max-height` constrains height and clips
  overlays cleanly to the rounded frame, eliminating the dark strip along the
  right edge.
- **Waveform seekbar 5-second arrow skips:** Pressing `ArrowLeft`/`ArrowRight`
  (or `ArrowUp`/`ArrowDown`) on the seekbar now steps **5 seconds** (`Shift` +
  Arrow = **1 second**) using exact fractional playback position and duration so
  the end of every track is reachable cleanly.
- **Recording `Stopping...` cursor:** Disabled `stop-recording` stays
  non-clickable with `cursor: default` instead of `not-allowed`.

## 0.2.2 - 2026-12-02

Massive **+48 Visualizer Expansion Pack** (bringing totals to **127 scenes**,
**51 Post-FX**, and **41 overlays**) plus **6 community-requested UX upgrades**
covering Loudness / Night Mode leveling & scheduling, custom playlist names &
card badges, Equalizer station filters & knob detents, Now Playing visualizer
menu polish, and recording save cursor polish.

### Visualizer Expansion Pack (+48 Items: 24 Scenes, 12 Post-FX, 12 Overlays)

- **+8 Deep & Intricate Fractal Scenes (32 palettes):** `Nebula Orbit`,
  `Apollonian Glass`, `Escher Mirrors`, `Magnetic Basins`, `Biomorph Reef`,
  `Hyper Carpet`, `Julia Morph`, and `Prism Temple` — all original lazy-loaded
  WebGL1/WebGL2 shaders built with linear-light beat-dancing chroma (`enamel`)
  so colors dance vividly while displayed luminance stays flash-safe.
- **+8 Hypnotic Optical Voyage Scenes (32 palettes):** `Chromatic Wormhole`,
  `Sacred Lotus Portal`, `Mobius Infinity`, `Opalescent Ferrofluid`,
  `Psychedelic Batik`, `Kaleidosphere`, `Mirror Corridor`, and `Moire Mandala`.
- **+8 Cosmic Flow & Bioluminescence Scenes (32 palettes):** `Aurora Vortex`,
  `Sound Caustics`, `Constellation Loom`, `Chromatic Lava`, `Cosmic Jellyfish`,
  `Coral Waves`, `Quantum Orbitals` (verified across 32:9 & 2.4:1 ultrawide
  viewports), and `Stained Vortex`.
- **+12 Native Post-FX (`src/visualizer/own-fx.js`):** `Beat Hue Wave`,
  `Prism Split`, `Kaleido Spin`, `Hyperbolic Warp`, `Oil Slick`, `Spiral Echo`
  (frame-rate-independent `u_fstep` decay), `Crystal Facets`, `Liquid Glass`,
  `Neon Contour`, `Fractal Mirror`, `Starburst Glint`, and `Velvet Duotone` —
  with 4-tap linear bilinear sampling, linear-light luminance preservation,
  `FX_LIVELY` calm-scene safety, and manual `FX_CLASHES` protection.
- **+12 Native Overlays (`src/visualizer/overlay-patterns.js`):** `Chromatic
  Mandala`, `Flower of Life`, `Hypno Spirals`, `Beat Halos` (flash-gated),
  `Dreamcatcher`, `Floating Prisms`, `Spirograph Lace`, `Aurora Curtains`,
  `Fractal Ferns`, `Lissajous Rings`, `Stardust Trails`, and `Sonic Frame`.

### Community UX Upgrades

- **Loudness / Night Mode toggle & evening schedule:** Added a permanent
  quick-toggle icon beside the bottom-bar Mute button controlling a shared
  Web Audio dynamic-range compressor across IPTV, Radio, and Computer playback
  with a delay-matched 6 ms dry path (zero comb filtering on toggle), plus an
  optional overnight schedule (default `22:00-07:00`) in **Settings** with
  manual overrides that expire cleanly at the next schedule boundary.
- **Custom short playlist names & card source badges:** File and link playlist
  imports now prompt for a short display name with live duplicate/reserved-name
  collision validation (`409` on backend), playlists can be renamed anytime via
  `POST /api/v1/playlists/rename` without losing channel IDs, favorites, or EQ
  curves, and channel cards show the playlist's short name (e.g., `PLEX`) right
  in the source badge slot instead of generic `My Playlists`.
- **Equalizer station picker filters & center-detent knobs:** Added first-pass
  **All / Favorites / TV / Radio** pills and a per-playlist selector alongside
  text search (with match count & one-click reset), plus smooth continuous ±7°
  center detents on every Q and Preamp knob (`Shift` bypasses detent).
- **Cleaner Now Playing `•••` menu & recording cursor:** Replaced the Now
  Playing visualizer Show/Hide toggle with a subtle centered horizontal `•••`
  button underneath the LED bar, and replaced `cursor: not-allowed` with
  `cursor: default` on disabled busy recording states (`checking`,
  `installing`, `finalizing`).

## 0.2.1 - 2026-12-02

Visualizer musical-responsiveness upgrade, redesigned Studio Equalizer with
dual-axis rotary knobs, 16-style LED sound visualizer with click-to-cycle and
Now Playing stylizer, four new multi-tone dark themes, and community UI fixes.

### Visualizer Musical Responsiveness

- **Tone tracking enabled:** Enabled `MOOD_TONE_RELEASED` in `tone.js` so
  warm, bright, and dark sonic character actively guides scene looks and color
  feel.
- **Tempo-scaled animation speed & wider mood contrast:** Added smooth
  BPM-scaled base motion (`0.78x` slow -> `1.0x` mid -> `1.25x` fast, eased
  over ~2 s) and wider `MOOD_STRENGTH` (`0.72` / `1.0` / `1.22`), strictly
  enforced downstream by `flash-limiter.js` speed caps and active-frame slew.
- **High-BPM slow-drift fix:** Kept >150 BPM tracks capped at the flash-verified
  `150 BPM` drift ceiling instead of halving 151-200 BPM tracks down to ~80 BPM.
- **Fast rock vs. fast techno differentiation:** Added a calibrated `rhythm`
  character signal (`locked`, `organic`, `neutral` with 3-eval hysteresis) and
  gentle `1.9x` character weighting across scenes, post-FX, and overlays.
- **Mood-weighted overlays & excitement-scaled FX:** Added gentle `2.5x` mood
  weighting to overlay shuffle while keeping `color_strobe` roll-time gated and
  `Lightning` manual-only; dynamically scaled FX density and character with
  song excitement strictly inside the user's chosen `FX_BUDGETS`,
  `FX_MAX_ACTIVE`, and `FX_COST_BUDGET` caps.
- **Faster mood shifts & live-rock tempo continuity:** Added direct
  `calm <-> energetic` fast-track transitions (`1.5 s` hold, `4.5 s` cooldown),
  widened ±6% tempo tolerance (`relatedRatio`), bounded harmonic BPM
  (`60-200 BPM`) with weak-pulse freeze, required sustained post-fill energy
  before calling drops, and hardened reduced-motion (`still`) / paused / off
  scene-cap and flash-ledger preservation via motion-only `resetMotion()`.

### Studio Equalizer, 16-Style LED Meter & New Themes

- **Studio Equalizer overhaul:** Redesigned the 10-band EQ panel with tactile
  dual-axis (vertical + horizontal) rotary knobs for smooth fine-tuning, clearer
  readouts, and automatic scroll-into-view when expanding **Advanced**.
- **16 distinct LED sound meter styles:** Added 16 distinct styles (including
  Classic LED, Analog VU needle, Stereo Rails, Arc Gauge, Dot Matrix, Harmonic
  Ribbons, Pulse Rings, Waterfall, Starburst, and more). Click directly on the
  bottom-bar meter to cycle styles, or toggle **Show/Hide** on the **Now
  Playing** meter stylizer to browse and preview styles cleanly.
- **Four new multi-tone dark themes:** Added **Synthwave**, **Sunset**,
  **Nordic**, and **Studio** alongside the existing six themes.

### UI Polish & Community Fixes

- **Tuner per-dial hover glow:** Hovering a Tuner dial highlights only that
  individual dial instead of glowing all dials together.
- **Library/Favorites `Lists` button toggle:** Clicking `Lists` now toggles the
  lists drawer cleanly on and off.
- **Zero-shift Now Playing `MUTED` badge:** Muting shows a crisp `MUTED` badge
  without shifting adjacent controls.
- **Icon-only Shutdown button & About update note:** Streamlined the header
  Shutdown control to an icon-only button and added a reminder on **About** to
  check for updates often.

## 0.2.0 - 2026-12-01

Major architecture, startup-speed, packaging, and UI polish milestone:
modularized monolithic playback and backend files (`player.js`,
`worldmedia_server.py`, and `worldmedia_browser.py` injected scripts); cut
initial frontend JS load in half with lazy tab and dialog chunk splitting;
accelerated server startup and trimmed unused PyInstaller packages from the
single-file EXE; polished **Browser Home**, **Settings**, and empty states
across all six themes; and added a reproducible GitHub Actions Windows release
and optional Authenticode signing workflow.

### Architecture & Modularity

- **Player controller split:** Decomposed monolithic `src/lib/player.js`
  (4,785 -> 3,077 lines) into three zero-module-state, single-owner factory
  controllers — `src/lib/player-ui.js`, `src/lib/player-browser-sync.js`, and
  `src/lib/player-computer.js` — preserving all 45 exports and fresh-instance
  isolation.
- **Backend HTTP route modularization:** Split `worldmedia_server.py`
  (2,583 -> 1,267 lines) into a lean dispatcher plus four focused route modules
  (`worldmedia_routes_browser.py`, `worldmedia_routes_computer.py`,
  `worldmedia_routes_capture.py`, `worldmedia_routes_catalog.py`).
- **Standalone Browser injected scripts:** Extracted all 7 inline JavaScript
  blobs out of `worldmedia_browser.py` (2,643 -> 1,555 lines) into standalone
  ASCII `.js` files under `worldmedia_browser_scripts/` with frozen-EXE
  (`sys._MEIPASS`) and portable-folder loading plus direct JS syntax and unit
  tests.

### Startup Speed & Packaging Weight

- **Frontend lazy chunk splitting:** Converted **Tuner**, **Computer**,
  **Browser**, **Now Playing**, **About**, **Settings**, and **Song Log** to
  on-demand dynamic `import()` chunks guarded by monotonic generation tokens,
  cutting the initial `index-*.js` bundle from `907.9 KB` to `432.3 KB`
  (-52.4%).
- **Shared lazy SSL context:** Replaced five redundant per-connector
  `ssl.create_default_context()` calls in `worldmedia_media.py` with a single
  thread-safe lazily initialized default `SSLContext`, removing ~0.59 s of
  repeated Windows certificate-store loading on every launch.
- **Leaner single-file EXE & fast-launch Portable ZIP:** Excluded 20 unused
  third-party and build-time modules (`cryptography`, `bcrypt`, `setuptools`,
  `jinja2`, `pydoc_data`, `PyInstaller`, `pefile`, `unittest`, etc.) from
  `build_single_exe.py`, bundled `worldmedia_browser_scripts/` in both single
  EXE and portable ZIP builds, and elevated the signed-runtime Portable ZIP as
  the recommended fastest-launch distribution.
- **UI responsiveness & WebView2 snappiness pass:** Removed persistent
  `backdrop-filter: blur(...)` compositor layers on opaque toolbars and modal
  scrims, enabled `immutable` HTTP caching for hashed `/assets/*` JS/CSS chunks
  (keeping `no-store` on HTML/API), added lazy-tab loading status + background
  idle chunk prefetch, eliminated 3 s `capture-ui` → `player-bar-fit` reflow
  storms, cached `loadEqState()`, short-circuited no-op `applyTheme()` WinForms
  IPC calls, paced Browser PCM FFT polling & stopped idle Browser polling when
  closed and silent, narrowed the Browser overlay `MutationObserver`, skipped
  background Library grid redraws on Favorites/My Playlists, and replaced full
  300-card `.is-playing` scans with 2-card `markPlayingCard()`.
- **Post-audit security & reliability hardening:** Hardened all injected
  Browser scripts against `Object.prototype.toJSON` spoofing and kept native
  WebView2 `core.Source` authoritative for the address bar, bounded proxy gzip
  decompression against gzip bombs (25 MiB cap), fixed async `pause_media()`
  mute-fallback race, guarded `cancelled=None` + select-error loops in
  `worldmedia_media.py`, fixed `Settings → "What this means"` first-visit focus
  and `openDialog()` stacking guard, cleared stale `role="button"` on
  `#player-title`, and added a portable-launcher smoke check to
  `.github/workflows/release-windows.yml`.

### Visual Polish

- Refined **Browser Home** layout, card depth, pinned shortcut tile hover/focus
  feedback, favorite card thumbnails/tags, and full-width empty states
  (`src/styles/browser.css`, `src/modes/browser-dashboard.js`).
- Elevated **Settings** modal visual rhythm with framed section cards, accent
  headings, softer row dividers, aligned controls, and responsive compact
  breakpoints (`src/styles/base.css`).
- Unified empty-state presentation across **Library**, **Computer**, **Now
  Playing**, and **Browser** using theme tokens and CSS-only accents (zero SVG,
  full `prefers-reduced-motion` and `forced-colors` support across all 6
  themes).
- Fixed **My Playlists** & **Favorites** filter lockup (Issue #6): isolated
  catalog `Country` / `Lang` / `Year` filters from personal collections (hiding
  those inputs on **My Playlists** and **Favorites**), switched `Year` inputs
  from `type="number"` to numeric text so wheel scrolling cannot silently filter
  out items, added a clickable **Clear filters** button to empty states, and
  wired the native `search` event alongside `input` on the search box.
- **Single-click Computer track playback:** Track rows in **Computer** album
  and detail tables now play immediately on single click (with `cursor: pointer`
  and accidental double-click dedupe) while keeping star and action buttons
  independent (`src/modes/computer-table.js`, `src/styles/computer.css`).
- **Tuner multi-select source mixing:** Source buttons next to **★ Favorites**
  (**Radio**, **TV**, **Music**, **Videos**, **Audiobooks**, **Web**) can now
  be toggled on and off together to mix multiple bands on one interleaved dial
  while snapping smoothly between audio and video player layouts
  (`src/modes/tuner.js`, `src/modes/tuner-media.js`).
- **Concurrent high-speed Computer scanner:** Parallelized directory walking
  (`_WALK_WORKERS`), replaced per-file `os.path.realpath()` kernel lookups with
  a singleflight per-directory cache (`_DirectoryRealCache`), removed per-folder
  thread-pool barriers in `_read_tags` with up to 12 streaming in-process tag
  workers, and batched lock/journal publishing (`worldmedia_computer_library.py`)
  — achieving ~1,450–1,620 files/s on full audio tag scans (~12–14 s for 20,000
  files) and ~16,600 files/s on warm unchanged rescans (~1.2 s for 20,000 files).
- **Instant Computer album-art scrolling:** Fixed scrolled-off Computer album
  covers ignoring `AbortSignal` when `useMemoryCache` was active (which jammed
  all localhost sockets and backend slots behind off-screen tiles), moved
  Computer artwork onto its own un-throttled 6-slot loopback queue with a
  500-cover RAM cache (`src/lib/artwork.js`), and added pure-Python 0.15 ms
  embedded cover extraction (MP3 `APIC`/`PIC`, FLAC `PICTURE`, M4A/M4B `covr`,
  OGG/Opus `METADATA_BLOCK_PICTURE`) plus fast direct JPEG sidecar serving
  without spawning `ffmpeg.exe` (`worldmedia_computer_art.py`).
- **Smooth bidirectional Library infinite scroll:** Fixed long playlists (500+
  channels) jumping to the end of a new slice when scrolling past 300 cards —
  `expandRenderWindow()` and `rewindRenderWindow()` now anchor the viewport card
  to the exact pixel on both downward and automatic upward scrolling
  (`src/modes/library/render.js`, `src/modes/library/shell.js`).
- **Cleaner empty badges & Stream address editor fixes:** Hid **Computer**'s
  `Favorites 0` chip until at least one local favorite exists and omitted
  trailing `0` chip counts on **Browser Home** (`src/modes/computer.js`,
  `src/modes/browser-dashboard.js`); updated **Stream address...** to reject
  duplicate URLs immediately on input/paste (inline alert, red border, disabled
  Save) and ignore blank backup address rows on Save instead of blocking
  (`src/modes/library/stream-addresses.js`, `src/lib/station-stream-edit.js`,
  `src/styles/library.css`).

### Reproducible Releases & Windows SmartScreen Readiness

- Added `.github/workflows/release-windows.yml` to build, headless-smoke-test,
  checksum (`SHA256SUMS.txt`), and optionally Authenticode-sign Windows release
  artifacts on tag pushes or manual dispatch.
- Documented SmartScreen submission, SignPath Foundation, Microsoft Trusted
  Signing, and fast-launch Portable ZIP guidance in `docs/BUILD_WINDOWS.md`.

## 0.1.23 - 2026-12-01

Two-way **Browser** volume and mute sync with the bottom player bar; dynamic
capture button hiding; top **All Sources** search results count; **Favorites**
removal Undo toast; tile-anchored **Computer** scroll restore across tabs;
safer **IPTV** fallback channel matching; and a full 4-way security,
concurrency, and reliability hardening sweep across the Python backend and
frontend.

### Player Bar, Browser Volume Sync & Capture Controls

- Added two-way volume and mute synchronization between in-page **Browser**
  media players (YouTube and standard HTML5 audio/video) and the app's bottom
  player bar, hardened with trusted-gesture filtering (`event.isTrusted`),
  monotonic volume command sequencing, captured `JSON.stringify`, and
  host-mute protection.
- Dynamically hid the bottom player bar's capture button when a source has no
  direct download or recording action (such as **Browser** web playback or
  unavailable on-demand items) while keeping active **Stop recording** controls
  visible even when switching to local **Computer** playback.

### Library, Favorites Undo, Computer & IPTV

- Displayed live **All Sources** search result counts directly at the top of
  the results list beside the unclipped `Collecting · Waiting · Done` status
  bar (`flex: 1 1 auto; min-width: 0`).
- Added a bottom **Undo** toast when removing favorites that restores exact
  list order, categories, custom names, edited stream addresses, and custom
  station EQ curves, pauses its auto-dismiss timer on hover/focus, clears on
  cache/favorites resets, and coordinates cleanly with the Browser WebView2
  overlay boundary.
- Anchored **Computer → Music → Folders** and **Movies** grid scroll positions
  by tile identity across tab switches (such as visiting **Now Playing** or
  **Tuner** and returning) so the active folder or movie stays in view.
- Hardened **iptv-org** fallback stream matching to unwrap renamed
  `originalTitle`, enforce `country` matches, respect the explicit-content
  setting, and refresh stale candidates on connection failover.

### Security, Concurrency & Reliability Hardening

- Prevented concurrent same-title downloads and recordings from colliding on or
  deleting an existing finished file (`worldmedia_downloads.py`,
  `worldmedia_recording.py`).
- Detected truncated `Content-Length` upstream responses before writing to the
  6-hour proxy disk cache or reusing keep-alive connections
  (`worldmedia_server.py`, `worldmedia_proxy_cache.py`).
- Hardened SSRF and supply-chain checks: HTTPS-only managed FFmpeg downloads,
  RFC 6052 NAT64/multicast/IPv4-mapped IPv6 blocking, cross-origin `Referer`
  stripping on redirects, loopback-only `WORLDMEDIA_BIND`, Origin checks on
  `POST /api/proxy`, and ASCII-only `Content-Length` parsing.
- Improved native process/thread safety in `ComputerWaveform`,
  `ProcessAudioLoopback`, and `FfmpegService`, and cleaned nested empty cache
  directories on the first pruning pass.
- Fixed async DASH ownership races, PeerTube `fc*`/`fd*` domain filtering,
  corrupt-favorites category/name pruning protection, live Library detail star
  updates, NASA/Internet Archive/LibriVox/Wikimedia adapter edge cases,
  sleep-timer short-fade clamping, Computer Favorites keyboard tab stops, Tuner
  Country `aria-label`, and Visualizer photosensitivity/context-restore edge
  cases.

## 0.1.22 - 2026-11-30

Built-in **Browser** tab with isolated WebView2 profile, WASAPI audio capture,
live 10-band EQ, and **Web** integration across Library, Tuner, and Now
Playing; stylish **waveform scrubber** and matching **LIVE** broadcast capsule;
uniform **All Sources** filter bar; cleaner top bar; disposable cache controls;
natural 2-finger touchpad volume scrolling; and Computer artwork rescan and UX
fixes.

### Built-in Browser Tab & Web Integration

- Added the **Browser** tab hosting an isolated WinForms WebView2 control with
  its own portable `webview2_browser_data\` profile, loopback/private-network
  blocking, OAuth-safe popup handling, and built-in **Shield** ad/tracker
  blocker.
- Added the **Web Favorites Dashboard** on Browser Home with Pinned Shortcuts,
  category filtering, search, Cards/Compact layouts, `+ Add URL`, and **Scan
  page** link collection synced live with **Library → Favorites** and the
  **Tuner → Web** band.
- Added Windows WASAPI Process Loopback audio capture (`worldmedia_loopback.py`)
  so Browser audio drives the **Visualizer** and LED **sound meter**, plus
  injected ten-band Web Audio **EQ** with DRM/no-CORS safety.
- Unified Browser playback across the persistent collapsible bottom player bar,
  **Tuner → Web** band, **Library → Favorites** (**Web** chip), and **Now
  Playing**.

### Player Bar, Waveform Scrubber & Top Bar

- Added a 32 px **waveform scrubber** (`worldmedia_computer_waveform.py`,
  `src/lib/player-waveform.js`) for finite local **Computer** files (real
  read-only FFmpeg audio peaks cached in memory) and remote archive/on-demand
  media (deterministic waveform silhouette) with playhead pill and hover-time
  preview.
- Upgraded live broadcast progress to a matching 32 px **LIVE** studio capsule
  (`● LIVE | 04:18`) in light and dark themes.
- Fixed 2-finger touchpad scroll direction on the volume stepper to follow
  natural scrolling (up = louder, down = quieter) while preserving standard
  physical mouse wheel direction.
- Removed the redundant web header brand logo and "World Media" label already
  displayed in the native Windows title bar.

### Library, Computer, Settings & Reliability

- Added the uniform multi-select **All / Radio / TV / Audio / Video** filter
  chips and **Sort: Default / A–Z** bar to Library **All Sources** and archive
  views.
- Fixed **Computer** embedded artwork rescanning so updated covers and folder
  tiles refresh immediately across Computer, Tuner, Now Playing, Library, and
  the player bar without requiring restarts.
- Fixed **Computer → Music → Folders** double-click sidebar reflow mis-clicks,
  kept the songs sidebar open without restarting track 1 when clicking an
  already-playing album/folder, persisted Computer music/video view dropdowns
  across restarts, and preserved scroll position across tab switches.
- Added **Settings → Storage** disposable cache controls (**Save caches on
  disk**, **Auto-dump old caches**, **Cache size limit**, **Purge cache**).
- Added a dedicated fast queue for custom local station images, fixed Favorites
  drag-reorder HiDPI row alignment/windowing, improved ICY Song Title parsing
  for structured iHeartMedia/Triton streams, and resolved cross-tab stale-data
  synchronization issues.

Reports and requests are in [issue #6](https://github.com/aivrar/Open-Media-Explorer/issues/6)
and [discussion #8](https://github.com/aivrar/Open-Media-Explorer/discussions/8).

[Release notes](docs/RELEASE_NOTES_0.1.22.md) · [Verification](docs/RELEASE_RECORD_0.1.22.md).

## 0.1.21 - 2026-11-29

Finer picture controls, live TV captions and start reliability, Wikipedia
summaries and larger square artwork in Now Playing, extra-large Library cards,
and **Check for updates** in Settings.

### Video and Live TV

- **Subtitles** menu and **C** toggle now work on live TV channels, and streams carrying two caption sources (such as WebVTT and CEA-608) no longer display each caption twice.
- **Picture** panel gains **Full range** (with snap-to-default) and **Fine tune** (±5% brightness/contrast/saturation, ±18° hue, 0.5 step, no snap) sharing the same value, plus double-click to reset a single slider.
- Live TV starts more reliably: short live playlists start cleanly, master playlists fall back across variants, transient `502`/`503`/`504`/`429` errors retry once, probes use `credentials: 'omit'`, and relay slots wait briefly under burst load.
- Fixed `iptv-org` channel logos showing affiliate feed logos or SVG files.

### Tuner

- Added **Shuffle** and **Play next** controls to the Tuner bar, narrowed the **Source** selector, and removed the duplicate playback line above the dial.
- Added **Show: Albums / All songs** and **Next: All in source / This album** selectors on the Music band, with automatic stop progression when a local Music or Video stop ends.

### Now Playing

- Redesigned the **Surprise me** bar: removed the separate Surprise Me button so the on/off switch starts and stops discovery directly, made **Radio / TV / Video / Audio** multi-select toggle chips, added **★ My favorites** as a source, and added a **Play for** timer (`Manual`, `30 sec`–`30 min`) with live countdown and a compact **Next** button.
- Translucent, scrollable plain-text Wikipedia summary panel for the playing artist, film, show or channel, clear of docked video.
- Square 90° corners matching Library cards and larger artwork with tighter margins.

### Library and Favorites

- **Extra large** card size option in **Settings > Appearance > Library card size**.
- **Hide favorite move buttons** toggle in **Settings > Appearance** for cleaner cards with more room for titles and stream details.
- Custom station images use 90° corners with no inner padding and load reliably on the first launch after copying a `WorldMediaWindows-data` folder.
- Category chips hide 0-count categories for the selected media type and display type-specific counts.

### Computer

- Added a live **Shuffle: Off / On** toggle to the Computer toolbar (reorders active queues in place and applies to subsequent plays), added **Shuffle** beside **Play folder**, and queued full folder / Library Favorites lists instead of single-song queues.
- A single root music folder unwraps directly to its subfolder tiles with artwork in **Music > Folders**, with albums and songs in the right panel.
- Empty root folders no longer appear as "0 songs" tiles in **Music > Folders**.
- **Play all** and **Shuffle** are hidden when **Computer > Favorites** is empty.
- Docked video leaves scroll clearance inside Computer tab viewports so files are no longer cut off at the top of the video frame.

### Settings

- **Check for updates** button in **Settings > About** checks the latest GitHub release.

Reports and requests are in [issue #6](https://github.com/aivrar/Open-Media-Explorer/issues/6)
and [discussion #8](https://github.com/aivrar/Open-Media-Explorer/discussions/8).

[Release notes](docs/RELEASE_NOTES_0.1.21.md) · [Verification](docs/RELEASE_RECORD_0.1.21.md).

## 0.1.20 - 2026-11-28

The Tuner follows what's playing and tunes your own music, videos and
audiobooks. Computer opens songs beside the tiles, and Favorites can move
several cards together.

### Tuner

- Open the Tuner while something is playing and it opens on the matching band, list and dial stop without interrupting playback. It keeps following until you turn the dial or change bands.
- Music, Videos and Audiobooks appear beside Radio and TV when you have files for those bands. Music has one stop per album and its song line follows the tracks. Videos has a stop for each film and episode. Audiobooks has a stop for each book and resumes where you left off.
- Files starred on Computer appear under **My favorites** in their band. You can star them from the Tuner too.
- A playing video appears in the Tuner's picture area on any band. Other playing items show their name and cover.
- The dial starts only the stop it comes to rest on, however you turn it. Only the playing stop is highlighted, and the band buttons keep their width.

### Computer

- Click an album, artist, genre or folder tile to open its songs in a panel on the right. The tiles stay in place, and subfolders open inside the panel.
- Music and Video Folders show picture tiles. A tile uses the folder's picture, a track's cover or a subfolder's picture, in that order. Rescan a library scanned earlier to fill in the pictures.
- Films start on the first try, even while another start is under way. A slow conversion shows a loading note while it finishes.
- **Next**, **Previous** and automatic advance skip files that cannot be read.
- The cover stays on Now Playing and in the player bar between tracks.
- Audio files shorter than two seconds, such as CD pre-gap files, stay in **Folders** and are left out of Albums, Artists, Genres, Songs, search and queues.
- **Surprise me** works while one of your own files is playing. It appears when at least one catalog source is switched on.

### Library

- In **My order**, use Ctrl+click and Shift+click to select several favorites. Drag them or use the move buttons to move them together.
- Drop favorites between cards, at the end of a row, or above or below the list. The marker shows where they will land. Scrolling resumes when the pointer comes back into the window.
- A station playing from a backup address shows a small badge such as **Backup 1**. The address list marks **Playing now** and **Last used**.
- Type and category chips with no results are dimmed.
- Song titles on Favorites cards stay through refreshes, Stop and station changes. Stations that failed once are tried again.
- Renamed stations show your chosen name on cards, in details, in the Tuner and in Now Playing. The original name stays in the rename control and in search.

### Video

- The video box stays in place and shows a loading note when you switch videos.

Reports and requests are in [issue #6](https://github.com/aivrar/Open-Media-Explorer/issues/6)
and [discussion #8](https://github.com/aivrar/Open-Media-Explorer/discussions/8).

[Release notes](docs/RELEASE_NOTES_0.1.20.md) · [Verification](docs/RELEASE_RECORD_0.1.20.md).

## 0.1.19 - 2026-11-27

The **Computer** tab plays music, films, shows and audiobooks from folders
you add. The Library can find your files too. **Surprise me** in Now Playing
plays a random pick from your enabled sources.

- **Computer** — Add up to 200 folders with **Add folder...**. Subfolders
  are included. Browse albums, artists, songs, genres and music folders.
  Find movies with posters and details, shows by season, all videos and
  video folders. Audiobooks show chapters when available and remember where
  you stopped. Search, sort, use **Play all** or **Shuffle**, and step
  through the queue with **Previous** and **Next**.
- **Album covers** — Album covers for a large library fill in quickly,
  and songs can start while covers load.
- **Favorites and Library search** — Star songs, albums, artists, films
  and shows with the star button or **F**. Starred files show in Computer
  and Library **Favorites**. Library search labels local results **Computer**,
  with **Audio** and **Video** filters.
- **Playback** — Common formats play directly. FFmpeg prepares other audio
  and video formats for playback with seeking. Video uses the graphics card's
  encoder when available. The app can rebuild the timeline of DVD VOB files
  whose timestamps restart, for the true length and exact seeking.
  The current item plays until the next file is ready. If the new file
  cannot be opened, playback continues and a short message appears. The app
  uses almost no processor time when nothing is playing. Sound processing
  pauses after a few seconds of silence.
- **Tracks** — **Subtitles** offers text subtitles in or beside a film,
  including files in a **Subs** folder. Older Cyrillic, Greek, Turkish,
  Central European and Baltic encodings are supported. A subtitle goes with
  the film whose name is the longest match. **C** turns subtitles on or off.
  **Audio** switches sound tracks. Choices are remembered per film and by
  language.
- **Music** — **Settings > Playback > Volume levelling** offers **Off**,
  **Track** and **Album**, with a **Pre-amp**. The app uses ReplayGain tags
  or measures untagged songs one song ahead. It prepares the next song of an
  album for a gapless start.
- **Scans** — Tested with 50,000 files. Scans reuse the results for
  unchanged files. Disconnected folders stay in the list and can be pointed
  to a new location with **Locate...**. Stars follow files the app recognizes
  after a move or rename.
- **Tabs** — **Library**, **Tuner**, **Computer**, **Now Playing**,
  **Visualizer** and **About**. Library covers Grid's live stations, and
  **Surprise me** in Now Playing takes the place of Discovery. An old Grid
  or Discovery start setting opens Library. Hide Computer under **Tabs shown**.
- **Light theme** — The scrollbar and switches that are off are easy to see.
  Pale channel logos stay visible in the player bar and appear larger on
  a grey tile in the Tuner's picture box.
- **Library details** — In small windows, the details pane stays clear of
  the video box.
- **Playlist import (issue #6)** — Import channels from a linked web list,
  up to four links per import, one level deep, and up to 5,000 channels.
  A link that cannot be loaded stays as one entry and the import message
  says so.
- **Text fields (issue #6)** — Right-click for **Undo**, **Cut**, **Copy**,
  **Paste** and **Select all**.
- **Stream addresses (issue #6)** — **Up** on the first backup makes it the
  main address. Stream format and quality stay saved until the main address
  changes.
- **Station pictures (issue #6)** — A picture you set stays with its station,
  even when a radio station and a TV channel share a name.
- **Video box (issue #6)** — The dark blur over **Play** and **Fullscreen**
  is gone.
- **Library (issue #6)** — Clear Search, Country or Language to return to
  where you were. A count beside the filters shows how many results match,
  with "so far" while sources load. Cards stay put when their details open.
  Language accepts codes and names such as `en`, `eng` and `English`,
  including for iptv-org TV channels.
- **Tuner (issue #6)** — Clicking a station already in view keeps the list
  in place.
- **Saved stations (issue #6)** — If an address answers without sending a
  stream, the app tries the backups. If none start, it marks the station
  "Did not play last time."

## 0.1.18 - 2026-11-26

The Tuner puts the dial and tone knobs beside a station list and keeps TV
video above that list. The Picture panel can choose a video quality level.
The player bar fits narrow windows better, and the Library handles picture
drops, long Favorites lists and video channel changes more smoothly.

- **Tuner layout** — The dial and optional **Bass**, **Treble** and
  **Loudness** knobs sit on the left. The list on the right shows station
  names and details in whole rows, with two columns when there is room.
  The tuned station stays in view. Use the arrow keys and Enter in the list,
  or turn the dial one station per wheel notch, wrapping at the ends.
  Station names can use two lines on the dial. A count under the list
  replaces the status line under the dial and is announced by screen
  readers. **Stations** and **Tone knobs** remember what you show. The knobs
  have bold labels and show dB on hover.
- **TV in the Tuner** — The TV picture sits above the list. A panel with
  channel art or initials, the channel name and **Loading…** or **Stopped**
  holds its place. Hide **Stations** for a larger picture beside the dial,
  or a larger, centered dial on Radio.
- **Player and top bars** — In a narrow window, the player bar narrows the
  title, hides the meter and time, reduces **Record** to its icon, and
  hides the second **EQ** line before using two rows. The main header and
  Tuner bar each use a common control height and even gaps. **Tone knobs**
  has a larger icon.
- **Visualizer behind the Tuner** — It now shows during TV and video as well
  as music playback. The background skips audio identified as speech. Set
  **Visualizer:** to 0 to turn it off.
- **Video quality** — When a stream offers at least two levels, **Quality**
  under **Fit** offers **Auto**, **Best available** or a fixed level. The
  **Now 720p** readout shows the current resolution when known. **Auto**
  follows the picture size and connection, including in fullscreen, and
  replaces buffered lower-quality video when stepping up. Save your choice
  for a channel or for all video. A failed fixed level falls back to **Auto**
  for the session. The **Picture** panel now opens on the side where it
  covers the least of the video picture.
- **Picture drops and video controls (issue #6)** — Both were reported by
  TaxicabMessiah. Dragging a picture highlights the target card. The new
  picture appears with **Saving…** and the previous picture returns if the
  save fails. A refusal clears after 6 seconds, or 8 for longer messages.
  Escape, a click or a new drag clears it right away. The video's own
  controls use a shorter, lighter shade and shadows on the icons.
- **Favorites drag scrolling (issue #6)** — The missing auto-scroll was
  reported by TaxicabMessiah. A drag near the top or bottom edge now scrolls
  the list so you can reach cards farther away.
- **Best-stream settings (issue #6)** — The unclear wording was reported by
  TaxicabMessiah. **Pick the best stream** now explains **Off**, **Listed
  streams** and **Auto (verified)** in a short list.
- **Scroll position on video changes (issue #6)** — The jump was reported by
  TaxicabMessiah. Library, Grid, About and Now Playing keep the space for the
  picture while another video starts. The space is released on Stop, on a
  failed start or when the next item has no picture.

## 0.1.17 - 2026-11-25

The player bar has a **Picture** panel for video and TV. You can export saved
stations, edit stream addresses and add backups, and see what Favorites are
playing. The equalizer can assign presets to several stations at once, and the
Visualizer times scene changes to the music. Low-bitrate live streams start
sooner.

- **Picture controls and live TV (discussion #8)** — **Picture**, beside **EQ**,
  adjusts **Brightness**, **Contrast**, **Saturation** and **Hue**. **Fit** offers
  **Whole picture**, **Fill** and three zoom levels. Save the look **For this
  channel** or **For all video**. Fit also applies in fullscreen. Live TV hides
  the timeline and time numbers in the video controls. On-demand video keeps
  them, and a stream found to be finite gets them back.
- **Stream details (issue #6)** — the missing details were reported by
  TaxicabMessiah. HLS streams now get a stream line. Video can show its
  resolution, frame rate, codec and bitrate after five stable seconds.
  They appear in tooltips, in the item's details and in the **Format**
  row of Now Playing. Turn on **Show technical source
  details** to see them on Library cards too.
- **Room for the video picture (discussion #8)** — Lists scroll past the
  picture so you can reach the last cards' buttons. The Tuner makes room in
  one movement, centers the picture under the station strip and keeps the
  room between TV channels and after Stop. Switch to Radio to get the full
  dial back. In smaller windows the picture shrinks or floats at the bottom right.
- **Export and backup stream addresses (discussion #8)** — **Export...** saves
  the current view of **Favorites** or **My Playlists** as M3U8 or JSON, with
  custom names and stream addresses. Each export creates a new file and
  reports how many items had no playable address. **Stream address...** in
  a saved station's details edits the main address and adds up to five
  backups. The app tries them in order on start and reconnect. Data backups
  keep the addresses.
- **Show what's playing (discussion #8)** — Turn it on in **Favorites** to
  see the song first and the performer below, where the station sends both.
  Titles on visible cards refresh while Favorites is open and the window is
  visible. Favorites cards now make room for their buttons at every width.
- **Sources and audio parts** — Disabled sources sit below enabled sources
  and are dimmed in the Library sidebar. Turning a source back on reruns the
  current search for it. Internet Archive audio tracks and LibriVox chapters
  play in order, with previous and next part controls, resume and individual
  downloads.
- **Now Playing and the player bar** — **Now Playing background blur** offers
  **Off**, **Light**, **Medium** and **Strong**. The large sound meter turns red
  and announces **Muted** when muted. **EQ** and **Record** stay in place for
  radio and TV, with room for recording status. Settings, EQ and the Song log
  stay above the player bar and scroll in small windows.
- **Equalizer and tabs (discussion #8)** — Use **Stations...** in EQ to apply
  a preset to several saved stations or clear their assignments. To assign
  the current curve, first use **Save new preset**. **Advanced** sets Q for
  each band from 0.25 to 8, including for recordings made with EQ.
  **Tabs shown** in Settings lets you hide tabs. Library stays visible.
- **Visualizer** — Shuffle follows builds, drops and breaks within the existing
  interval. Scene changes dissolve, and a quick manual change uses a slower
  dissolve to stay within the flash limiter. **Color travel** lets the palette
  drift with the music. DIFS Tunnel Flight is brighter. FLAM3 Density Lab,
  IFS / L-System Lab, Attractor Density Lab and Hypercomplex Slice Flight
  remain held back.
- **Live starts and profile restore** — Live radio can start as bytes arrive
  even when the server labels the type generically or supplies a length. AAC
  alignment releases after 1.5 seconds even if the stream stalls. Cancelling
  one start no longer cancels another start's session lookup. The app waits
  for the saved profile to restore before saving settings.
- **A song title is cut short (issue #6)** — Reported by TaxicabMessiah.
  The SomaFM channel's own track data was already cut short. The app shows
  what the station sends. A 59-character title from another station appeared
  in full.
- **Safer local server and Downloads folder** — Relayed content is served with
  a sandboxing Content Security Policy and `nosniff`. HTML, XHTML and SVG
  from a relay are served as plain text. The Downloads folder is checked for
  links and junctions before writes.

## 0.1.16 - 2026-11-23

A station's stream format and bitrate show for stations from any source once
they have played, live AAC stations on Shoutcast servers that failed on some
starts now start at a whole sound frame, the volume has a compact control, the
player bar is one row, the Tuner gets the mouse wheel over its station strip and
a strength control for the Visualizer behind it, and starting the app again
brings the open window to the front.

- **Stream format and bitrate on any station that has played (issue #6):**
  reported by TaxicabMessiah: with **Show technical source details** on, a
  station from a playlist showed no format and bitrate, because only Radio
  Browser lists them. The app now remembers the format and bitrate a station
  played with, as its own stream says them (the audio type of its reply and,
  when it sends one, its bitrate), for each station, once it has played for a
  second. They show as "Stream: AAC+ · 320 kbps" in the tooltip of a station in
  the Library and the Tuner, as a tag in the station's details and, with
  **Show technical source details** on, on the Library card and in a short form
  on the Tuner card (for example "AAC+ 320k · My Playlists"). What Radio
  Browser lists is shown as before; a played value only fills in what the
  listing leaves out. The values are kept on this computer in the browser
  storage (at most 1,000 stations), are not in backups, and **Clear local
  cache** removes them. The description of **Show technical source details**
  in Settings now says what it shows. A station shows its format and bitrate
  after it has played once, unless Radio Browser lists them; a station
  delivered as HLS does not get them this way.
- **Live AAC stations start at a whole sound frame (issue #6):** a Shoutcast
  server starts a new listener wherever its buffer is, often in the middle of a
  sound frame, and then the player could stop with a decode error. About one
  start in five or six of Radio Caprice - Trip Hop, the station from issue #6,
  failed this way; v0.1.14 and v0.1.15 did too. A live AAC stream now starts at
  its first whole frame: the first frame header that the next two headers
  confirm. The bytes before it are dropped and nothing else is changed; if no
  such frame is found within 64 KB or 1.5 seconds, the stream is passed on
  unchanged. A saved start that failed 3 times out of 3 in the window's browser
  engine played 3 times out of 3 with this change, and in the real window of
  the release build 12 of 12 starts of that station played.
- **Live audio starts a little sooner:** a live audio reply that comes without a
  length is now passed on as it arrives; before, the app waited until it had
  read 64 KiB. On four stations that take this path the first bytes came 0.3 to
  0.5 seconds sooner.
- **Compact volume control:** the volume slider is replaced by a control beside
  the speaker (mute) button: an up button, the volume as a number from 0 to 100,
  and a down button, in a narrow column (in a window 1000 px wide or narrower,
  in a row of its own: down, number, up). A click changes the volume by 1;
  holding a button repeats after a 0.4 second pause (about 14 steps in the first
  second); the mouse wheel over the control changes it by 2 per notch; with the control focused,
  the arrow keys change it by 1, Page Up and Page Down by 10, and Home and End
  set 0 and 100. The volume area of the bar is 69 px wide where the slider's
  was 138. Changing the volume or mute with a video's own controls now updates
  the bar's number and speaker icon and is saved, and a volume you set while the
  sleep timer fades the sound is kept when the timer is cancelled.
- **Tuner:** the mouse wheel over the strip of station cards under the dial moves
  one station per notch, like the wheel over the dial. A new **Visualizer:**
  control at the right of the Tuner's top bar (a down button, a number and an up
  button, the same kind of control as the volume) sets how strongly the
  Visualizer shows behind the Tuner, from 0 to 100. The default, 8, is the look
  it had before; 100 shows it at full strength. 0 turns **Show the Visualizer
  behind the Tuner** off and pressing up from 0 turns it on; the switch in
  Settings and the control follow each other, and turning the switch off in
  Settings keeps the level. Nothing is drawn until the notice about flashing
  pictures has been accepted, as before, and the flash limiter works at every
  level. Processor use measured the same at 8 and at 100.
- **Player bar in one row:** in a window wider than 1000 px the bar is one row
  with every control on one centre line, 74 px high where it was 96 (168 where
  it was 198 in a window 1000 px wide or narrower, where its rows are stacked).
  The line of text under the buttons is gone: why the **Record** button is
  unavailable is its hover text and its description for screen readers (with
  Recorder off, it says where to turn it on: Settings, Capture & storage), and
  a capture's progress, result or error shows beside the button. The **Open
  Settings** button that appeared beside it with Recorder off or after a failed
  capture is removed; the gear at the top opens Settings. A Record button that
  only carries a hint can still be reached with the keyboard.
- **One copy per data folder:** starting the app again while it runs with the
  same data folder brings the running window to the front (restored if it was
  minimized) and does not open a second window or a second server. Copies with
  different data folders, such as two portable folders, still run side by side.
  After a crash the next start opens normally. A start without a window
  (`WORLDMEDIA_NO_BROWSER=1`) on a data folder that is in use exits with code 3.
  The one-file EXE takes a few seconds before a second start hands over,
  because it unpacks first.

## 0.1.15 - 2026-11-21

Channels, stations and episodes load faster and keep loading through a poor
connection, more podcast episodes and recordings are listed and play, and the
README and wiki have new screenshots.

- **Radio stations load much faster:** the Library asks Radio Browser for 300
  stations in one request where it asked for 30. On the test connection it
  collected 14,700 stations in 104 seconds; v0.1.14 collected about 690 in the
  same time.
- **Lists are sent compressed:** the app asks the catalog providers for
  compressed answers. The three iptv-org files that make up the TV list are
  now 2.5 MB on the wire where they were 17.9 MB. Channel pictures for that
  list are fetched beside it, so the channels appear without waiting for them
  (at most six seconds).
- **A server with several addresses:** many servers have more than one
  address, and one of them can be dead or slow. The app tried them one after
  another and waited eight seconds on a dead one for every request, so a
  podcast file on such a server did not start within a minute. It now tries
  the addresses together, the older address type (IPv4) first, uses the first
  that connects, and remembers the one that answered for ten minutes. The same
  file now starts in about seven seconds, and a directory that sent 100
  stations in 4 to 18 seconds over one address type on the test connection is
  read in 1.3 seconds over the other.
- **After the connection drops:** a Library source that fails twice in a row
  is asked again by itself after one minute, then two, four and eight, then
  every ten minutes; its page says, for example, "LibriVox is not answering",
  with **Retry now**. When the connection comes back, the app notices within
  about half a minute and asks the waiting sources again at once. In the
  Tuner and the Grid, a source that could not be loaded is tried again after
  15 seconds, a minute, then every five minutes, and at once when the
  connection is back, while the other sources stay in the list. A podcast feed
  that fails for a passing reason is tried again instead of being left out
  until the next start.
- **Owncast and the media.ccc.de live rooms are listed from the start:** these
  two live lists were first fetched only while a Library view that includes
  them was open, so with the Library opened on Favorites or Radio they stayed
  at 0. They are now fetched at start whichever view is open, and refreshed,
  as before, only while they are shown.
- **More podcast episodes:** an episode was listed only when its file was MP3,
  MP4 video or HLS. Episodes published as M4A or AAC, Ogg Vorbis, Opus, FLAC,
  WAV, WebM, M4V and MOV are now listed and play, so a show that publishes
  only such files has episodes. An episode that offers several files still
  plays the one it played before. Larger feeds are read (up to 16 MiB and
  250,000 elements), and a feed with a style sheet line is no longer refused.
- **More recordings play:** a media.ccc.de talk whose only recordings are
  WebM, Opus or in another language than the talk's own now plays, and a talk
  whose video file carries two languages plays as video. The Internet Archive
  no longer picks an old Ogg Theora file over an MP4. Wikimedia Commons FLAC
  and Opus files are listed. A Radio Browser station with only its listed
  address, and a LibriVox book whose feed has no MP3, now play.
- **Downloads:** a sound file that its server labels as video (an M4A sent as
  `video/mp4`, sound-only WebM or Ogg) is downloaded when it begins the way
  that kind of file begins, and keeps its own file ending.
- **Other changes to loading:** at most four catalog requests are sent at a
  time, so a request's time limit is not used up waiting for a free
  connection; LibriVox pages are asked for without the extended details (0.4
  seconds a page where it was 1.1); the Radio Browser mirrors are checked at
  the same time and a mirror that failed is left out; the TV list is read
  again after six hours; a NASA page that comes back short is asked for again
  instead of ending the list; the Grid keeps the keyboard focus when its tiles
  are redrawn.
- **Screenshots:** the README and the wiki show the current application in 25
  new screenshots and four short GIF demos (`screenshots/v0.1.14/`); the old
  screenshots are removed.

## 0.1.14 - 2026-11-21

One fix for a report in issue #6: stations on an old Shoutcast server did not
play.

- **Old Shoutcast stations play:** an old Shoutcast server (version 1) starts
  its answer to a player with "ICY 200 OK" where a web server says
  "HTTP/1.0 200 OK". The app refused that first line, so such a station failed
  every time, whatever **Pick the best stream** was set to, although its
  address worked in a browser or another player. The app now reads that answer
  like any other: the station plays, shows its song titles, and can be
  recorded. Reported with Radio Caprice - Trip Hop.

## 0.1.13 - 2026-11-21

Five requests from discussion #8 (a Now Playing tab, a mark on stations that did
not play last time, station pictures from a file or a drop, a larger song
title, and no seek bar on live radio and TV), three fixes for dragging
favorites reported in issue #6, four more Visualizer scenes (103 in all) with
new overlays and blends, and other fixes.

- **Now Playing:** a new tab between **Discovery** and **Visualizer** shows what
  plays now, large: its picture (your own station picture if you have one, else
  its artwork, else its initials) over a blurred, dimmed copy of the picture,
  its name (your own name for a renamed favorite, with the original name under
  it) and, for a favorite, its category. A star beside the name adds it to or
  removes it from your favorites. For radio and other live audio, the song the
  station announces is shown in large type, with a star and **Copy**, or a line
  says that the station is not announcing a song title. **Stream details**
  lists the source, the type, the format and bitrate of the stream that plays,
  the country and language when known, the **Better stream** line when **Pick
  the best stream** is on **Auto (verified)**, and **Playing for**, the time it
  has played (only time with sound counts). Below the song, a large copy of
  the sound meter moves with the sound; **Sound meter in the player bar**
  switches only the small one. With nothing playing, the tab says so and offers
  **Open the Library** and **Open the Tuner**. Play, pause and stop stay in the
  player bar, and nothing in the tab runs while it is closed (discussion #8).
- **No seek bar on live radio and TV:** internet radio showed a seek bar that
  did nothing. A live station or channel now shows no seek bar and no length,
  and the time label shows how long it has played, starting at 0:00 (no dimmed
  bar with "--:--" first). A film, a podcast episode or a file keeps both, and
  so does an entry in your own playlist that turns out to be a file with a set
  length. A recording has its seek bar from the press of **Play**, dimmed until
  its length is known (discussion #8).
- **Larger song title:** on the player bar the song is larger, bolder and
  brighter than the rest of the line, and the song and the station name grow
  with the window (the song from 14 px in a 1024 px wide window to 22 px in one
  about 2,800 px wide or wider). The Tuner dial's station name grows too. On
  windows wider than 1000 px, a live station's song and name also take the room
  the seek bar had, and their column is wider on wide windows, so a long title
  is cut short less often (discussion #8).
- **Did not play last time:** a station of yours that did not play when you
  last tried it gets a small red **!** on its card in Favorites, My Playlists
  and the Tuner, and a line in its details. Pointing at the mark reads "Did not
  play last time (date). It is tried again when you play it." The mark never
  stops you from pressing Play, and it goes as soon as the station plays. Only
  favorites and My Playlists stations are marked. A failure caused by your
  connection, not the station, is not marked: nothing is marked while Windows
  reports no connection or when the station's address could not be looked up,
  and a station that could not be reached is marked only if something on the
  internet answered within the last minute or a small check (one short request
  to Radio Browser, at most once every 30 seconds) gets an answer. Stopping a
  station, or choosing another before it starts, is not a failure. The marks
  are kept only on this computer (at most 2,000) and are not in backups, and
  **Clear local cache** removes them (discussion #8).
- **Station pictures from a file or a drop:** **Choose picture...** in the
  details of a favorite or a My Playlists station, or dropping one picture file
  on its card in Favorites or My Playlists, gives the station a picture of your
  own. It takes PNG, JPG, WebP or GIF up to 2 MB and checks the file as it
  checks the `station-images` folder (an SVG or a file that is not really a
  picture is refused, with the reason), then saves a copy in that folder, named
  after the station. If a file is already there, you are asked before it is
  replaced, and the question names it. **Remove picture**, shown while the
  station has a picture of its own, asks first, names the file or files, and
  deletes only those. A picture dropped anywhere else changes nothing, and a
  message says where to drop it (discussion #8).
- **Dragging favorites** in **My order** (issue #6): a drag worked only about
  half the time unless the card was dropped picture onto picture, a "no entry"
  cursor flickered over the tag and **Move** buttons while dragging, and a card
  dropped on another landed one place too low. A drop anywhere on another card
  now puts the dragged card in that card's place and moves the cards between by
  one. The "no entry" cursor is gone, and a drop in a gap or on the card itself
  changes nothing.
- **Visualizer behind the Tuner:** **Settings > Appearance > Show the
  Visualizer behind the Tuner**, off by default, draws the Visualizer faintly
  behind the Tuner while sound plays. It starts only after the notice about
  flashing has been accepted in the Visualizer tab, draws light scenes only
  with no overlays or effects, and stops a few seconds after the sound stops
  and when you leave the Tuner. The flash limiter still applies.
- Visualizer: four more scenes, 103 in all (32 Light, 23 Medium, 48 Heavy): the
  3D flights DIFS Tunnel Flight and Quaternion Julia Flight, and the line
  drawings Fourier Epicycles and 4D Polytopes. Mandelbrot has two more looks,
  Neon and Ocean, with slower color cycling.
- Visualizer overlays: three new calm overlays, **Ripples**, **Fireflies** and
  **Orbits** (29 overlays in all).
- Visualizer blends: two more ways to blend an overlay into the scene.
  **Lighten** keeps whichever is brighter, the scene or the overlay. **Color**
  puts the overlay's color on the scene without changing how bright it is.
- Visualizer: **Extra glow (Medium and High quality)**, a switch under
  **Shuffle overlays**, off by default, spreads some of the overlays' light
  into a soft glow around them. It does nothing at Low quality.
- Visualizer: with **Slow drift** on, the size or spread of some overlays also
  drifts gently. Their colors and brightness never drift.
- Player bar: a station's logo is shown whole in the square and in the details
  panel (a wide logo used to be cut to its middle), and a logo with transparent
  parts no longer shows the station's initials behind it.
- Player bar: after a station failed to start, the record button is grayed out
  and the status line says "Recording is available once this item plays." A
  file in your own playlist is no longer called live in that line once its
  length is known: it says "This stream can be recorded."
- Player bar: a station whose address does not exist says "This station's
  address does not exist. Press Play to retry." An address that could not be
  looked up says "This stream's address could not be looked up. Check your
  internet connection, then press Play to retry." After a station failed to
  start, **Play** stays in the player bar and tries the station again.
- Sleep timer: the menu shows the choice that is running (a custom time too,
  such as "45 min") and goes back to **Off** when the timer ends or is
  cancelled. An empty or non-numeric custom answer starts nothing (it used to
  start a 6-second timer).
- Tuner and Grid: a refresh that fails keeps the stations a source had already
  listed, and the status line says that source could not be refreshed. When a
  failed source leaves the view empty, it tries again by itself, after about
  8 seconds and once more about 20 seconds after that, and says so.
- Visualizer: the **Music:** line (calm, steady or energetic) is read from the
  sound's spectrum instead of counting drum hits. It does not depend on how
  loud the sound is and changes little with the frame rate (at 15 frames a
  second a very fast, dense beat can read as steady).
- Visualizer: overlay lines and particles are drawn at the same size on the
  screen at every quality whose picture is at least 720 pixels tall. Lines are
  thicker at Medium and High than before.
- Visualizer: Fireworks, Lasers, Stage Lights, Lightning and Spectrum can no
  longer go under the effects (they still work over them), and the grayed
  **Under the effects** box says "Not available for this overlay." A line by
  the **Blend** choice says "Only one overlay can be blended in at a time."
  when choosing a blend sets another overlay back to plain.
- Visualizer: Voronoi Cells no longer takes the **Mirror** effect, the effect
  **Heat Haze & Caustic Light** is named **Heat Haze**, and the side panel is
  nearly opaque, so a bright scene does not show through behind its text.
- Favorites and My Playlists cards show a long name on two lines, and the whole
  name on hover. The empty star on a card now shows on light themes (it was
  white on a light card). With **Show technical source details** on, the Library
  sidebar puts each source's status label under its count, so a long source
  name has more room.
- Links on the About page and **What this means** in Settings use the app's
  link color, and the local port line in Settings uses the same small
  description text as the other settings.
- Library: **Retry now** asks a podcast feed that is waiting after a failure
  again at once. A feed the app refuses because of what the publisher sends
  (too large, too complex or unsafe) is otherwise asked about once in six
  hours.
- The names you gave stations that are no longer favorites, and the categories
  they were in, are cleared at start-up, so a station you star again shows its
  own name.
- Settings and playback: saving your favorites and settings no longer waits
  behind slow catalog loading. A save uses a connection of its own, and slow
  catalog lookups hold at most three connections at once, so a first start with
  a large catalog load is less likely to show "The portable profile backup
  could not be updated". Pressing **Play** no longer waits behind slow catalog
  loading to start the stream either.
- Artwork: a picture the app refuses because of its address is remembered, and
  not asked for again on every visit to the Grid.
- Tuner and Grid: one source is written in the singular ("Loading 1 live
  source..."), and the status line never says "from 0 sources".

## 0.1.12 - 2026-11-20

The five requests promised in discussion #8 (starred songs, your own station
names, drag to reorder, JSON and CSV playlists, and a better stream chosen for
you), a Processor use setting, 28 more Visualizer scenes, and fixes, two of
them for issue #6.

- Starred songs: star a song in the **Song log**, or the song playing now with
  the star beside it on the player bar. **Starred songs** in the Song log
  panel lists them, newest first, with the station and the time. Each one can
  be copied, looked up on the web or on YouTube in your browser, or unstarred.
  **Save as text** and **Save as CSV** write the list to a file. Up to 2,000
  are kept; starring one more removes the oldest, and the panel says which.
  They are kept apart from the song log, so **Clear log** leaves them, and
  they are in backups (discussion #8).
- Rename a station: **Rename** in a favorite's details gives it a name of your
  own, shown everywhere that favorite is: the Library, the Tuner's dial and
  cards, the player bar, the song log and starred songs. The details still
  show the original name, and **Use original name** brings it back. A renamed
  favorite is found in searches by either name, keeps the station picture
  named after the station, and is still matched to its other directory
  entries under the station's own name. It works for any favorite, radio or
  TV (discussion #8).
- Drag to reorder: in Favorites, with **My order**, a card can be dragged
  before or after another. **Move to top**, **Move up**, **Move down** and
  **Move to bottom** still work, also from the keyboard (discussion #8).
- JSON and CSV playlists: **My Playlists** imports `.json` and `.csv` channel
  lists, from a file, by dropping the file on the window, or from a web
  address. A JSON list is a list of entries with a `url` (or an object with a
  `stations` or `channels` list); a CSV list has a header row with a `url`
  column, and name, logo, group and type columns are used too. Comma,
  semicolon and tab are all read, and a CSV list without a header row is read
  too when its first row holds a web address. When a file cannot be read, the
  message says why, and for a broken file near which line (discussion #8).
- Pick the best stream (**Settings > Content**) has three choices
  (discussion #8):
  - **Listed streams** (the default): when a station or channel lists several
    streams, the best one is tried first (a larger picture for TV; for radio a
    higher bitrate up to 320 kbps, then the more efficient format). The next
    one is tried too if the best has not answered within six seconds, or at
    once if it fails. A stream that connects but never begins hands over to
    the streams not tried yet, at the latest after 30 seconds. A stream that
    has begun gets 10 seconds from when it started to play one full second
    before the next one is tried; after that, an interruption is handled by
    the usual reconnecting.
  - **Auto (verified)**: as Listed streams, and for a radio station also other
    Radio Browser entries of the same station. One is used, from the next
    start of that station, only after it is verified: two checks in the
    background, a few minutes apart, each found both streams playing the same
    song, a different song each time. So only a station that announces song
    titles can be verified; any other keeps its own stream. The first check
    waits for about 45 seconds of playing, counted from when the sound starts
    (and again after a pause). Pausing, changing station, or choosing another
    setting stops a check on its way. A line in the station's details says
    what the checks know so far (checking, one match so far, none found, or
    could not be verified). Once a better stream is verified it reads
    **Better stream: ..., verified. It is used from the next start.**, and
    **Use the station's own stream** is there at once; choosing it keeps the
    station's own stream and restarts nothing.
  - **Off**: as in earlier versions.
- Processor use (**Settings > Processor use**, and a new section on the About
  page): **Low**, the default, is how the app has always behaved. **Balanced**
  and **High** let the Visualizer use more of the processor, up to a limit you
  set from 2% to 80% of the whole processor (40% and 60% to start with); a
  number outside that range is corrected, and a note says so. While the
  Visualizer plays at those levels, the app checks every few seconds how much
  of the processor it uses: over the limit for a few seconds, the picture
  quality steps down; with plenty of room for a while, it steps back up,
  slowly. The limit is a target, not a hard cap: the sound is never held back
  to meet it. With a graphics card the Visualizer usually needs only a small
  share of the processor, so the limit matters most on computers without one
  or with few cores. At Balanced and High the shuffle's default **Scenes**
  choice includes heavy scenes too, and a line under it says so.
- Processor use, Balanced and High: **Quality** also offers **Very high**. It
  is sharper than High on a large screen, where High cannot draw every pixel;
  on a smaller one it looks the same. Light and Medium scenes, Mandelbox
  Flight, Curl-Noise Silk, Fluid Ink, Lenia and Physarum draw at Very high;
  the other heavy scenes stay at High, and the panel says so. At
  the High level, Curl-Noise Silk, Fluid Ink and Physarum start one size
  larger at High or Very high quality. The frame rate, the most effects and
  overlays at once (three of each), and the flash and brightness safety
  limits are the same at every level.
- Visualizer: 28 more scenes, 99 in all (32 Light, 23 Medium, 44 Heavy):
  - Line drawings: Hopf Fibration, Knots & Surfaces, Lissajous, Attractor
    Ribbons and Spirograph, glowing lines with trails.
  - Simulations: Curl-Noise Silk, Fluid Ink, Lenia, Physarum, Reaction-Diffusion
    and Feedback Loop, pictures that grow and flow from one frame to the next.
  - 3D flights: Apollonian Foam Flight, Folded Box Variants Flight, Mandelbox
    Flight, Triplex Mutation Flight and Glass Fractal DE Flight.
  - Labs and more: 2D Formula Lab, Analytic Field Lab, Procedural Field Lab,
    Fractal Flame Lab, Buddhabrot Lab, Cymatics and Robot Foundry.
  - Five scenes of World Media's own: Band Ridgelines, Sound Ring and Petal
    Bloom (in a new group, Sound Shapes), Hex Weave and Contour Lines. The
    music moves only their shapes, never their colors or brightness.
- Visualizer: Buddhabrot Lab builds its picture point by point for about a
  minute and then holds it. The cross-fade into it waits (up to four seconds)
  until its picture shows, so the screen does not go dark meanwhile.
- Visualizer: 28 more looks for three labs, one for each formula that no
  ready-made look showed:
  - 2D Formula Lab (16): Multibrot, Tricorn, Burning Ship, Burning Ship Julia,
    Perpendicular Mandelbrot, Perpendicular Burning Ship, Perpendicular
    Buffalo, Perpendicular Celtic, Phoenix, Magnet II, Cosine, Sine,
    Exponential, Lyapunov, Nova and Manowar.
  - Analytic Field Lab (2): Pentagrid Loom and Arnold Tongue Map.
  - Fractal Flame Lab (10): Linear + Spherical, Polar + Spherical,
    Handkerchief + Spherical, Heart + Spherical, Spiral + Spherical, Swirl +
    Linear, Swirl + Horseshoe, Swirl + Disc, Swirl + Julia and Swirl + Popcorn.
- Visualizer effect: **Palette Map** recolors the picture with a color scheme
  (39 effects in all).
- Visualizer overlay: **Strobe**, a soft colored pulse on the beat, picked by
  the shuffle only while the music is energetic. Its **Style** is Any, From
  the center, From the edges, Sweep or Halves, and the choice is kept with
  the other Visualizer settings (26 overlays in all).
- Visualizer: **Slow drift** (on by default, in the panel): between scene
  changes, a few settings of the scene and its effects move slowly in time
  with the music's bars, further when the music swells, and the overlays turn
  and sway slowly. It changes shape, size and color mixes, never brightness.
- Visualizer panel: each section (Scene, Shuffle, Effects, Overlays and
  Picture) has a title bar. A click, or Enter or Space, folds the section, and
  the bar says at the right what is set, for example "Medium, 30 fps". Folded
  sections stay folded next time. **Effects on** and **Overlays on** are
  always shown; the other effect and overlay controls show while their switch
  is on.
- Visualizer: the music's mood (calm, steady, energetic) is read more
  carefully. One drum stroke heard on several bands counts once, hi-hats
  alone count half, and the tempo adds energy only from 80 beats a minute, so
  a slow beat with busy hi-hats no longer reads as energetic. Music now reads
  as energetic from a lower energy than before (above 0.48, was 0.65), set
  from readings of seven stations of different styles.
- Visualizer: the **Music:** mood line in the panel is read out once when the
  panel opens, not at every change.
- Larger targets for the pointer: the Move buttons on Favorites cards in **My
  order** (now a 2 x 2 block) and the effect and overlay rows in the
  Visualizer panel.
- Library: the media.ccc.de live list is read again at most every five minutes
  (was every minute), and live lists (media.ccc.de and Owncast) are refreshed
  only while they are shown in the Library.
- Tuner: a long station name on the dial ends in an ellipsis and shows in full
  when the pointer rests on it.
- American spelling throughout, also in names that come from the Visualizer's
  scenes and effects (Watercolor, favorites, license).
- Backups also carry the names you gave your favorites, your starred songs and
  the stations you keep on their own stream.
- Player: a live station whose connection closed stayed silent with a **Play**
  button, with no message and no new try. It now says "Connection lost.
  Retrying..." and connects again, as for other dropped connections (found
  while looking into a report in issue #6).
- Favorites: with **Show technical source details** on, cards in **My order**
  in a wide window squeezed the source label (such as "MY PLAYLISTS") into a
  narrow box, where it wrapped. The cards are now wide enough for the label to
  show whole on one line (issue #6).
- Library: a catalog page that failed without the server saying when to try
  again was retried at once, again and again, with no wait and no limit. It now
  waits longer each time, and after two failures in a row the source stops
  loading by itself until you press **Retry now**.
- Tuner: when a live source did not answer in time and the dial stayed empty,
  it said "No stations found for this country." It now says the stations could
  not be loaded and that **Radio** or **TV** tries again. A Radio Browser
  directory server that stayed silent until the time limit is replaced by
  another at the next request.
- Library: a page a source refuses outright (for example PeerTube search past
  the deepest page its index serves) ends that listing instead of being asked
  for again.
- Library: a live list that fails to refresh is asked again after its usual
  wait (five minutes for media.ccc.de, two for Owncast), not every 30 seconds.
- Player: pressing **Play** after a stream had ended by itself now connects to
  the stream again, instead of trying to play the stream that had ended.
- Settings: a long description beside a switch could squeeze the switch to a
  dot; the switch now keeps its size and the text wraps. Buttons such as
  **Clear cache** stay on one line.
- A notice that "the portable profile backup could not be updated" could show
  on a first start, while the first catalog load was still busy: an automatic
  save that fails is now tried once more, quietly, before the notice is shown.
- Visualizer: when it cannot start, everything it had made is freed again.
  The mood starts fresh after another station, a resume or a gap in the sound,
  and keeps its last word until the new reading is ready.

## 0.1.11 - 2026-11-18

A new Visualizer tab, fixes for issue #6, and more requests from
discussion #8.

- Visualizer: a new tab between **Discovery** and **About** shows pictures that
  move with the sound of whatever is playing. It is ported from Psychedelia
  Studio, the author's own project
  (https://github.com/aivrar/psychedelia-studio). It has 71 scenes, from flat
  patterns to 3D scenes you fly through. A badge on each scene says how hard it
  works the graphics card: **Light**, **Medium** or **Heavy** (26, 21 and 24
  scenes). A scene with ready-made colour schemes has a **Look** choice. Work on
  the visualizer continues, and more is planned.
- Visualizer shuffle: changes the scene every 8, 16 or 32 bars of the music.
  **Scenes** chooses how heavy the scenes may be: **Light only**, **Light and
  medium** (the default) or **All, heavy too**. The shuffle can use all scenes
  or only your favourites, and it leans towards calmer scenes for calm music.
- Visualizer effects: 38 post effects can go over the picture. They are off by
  default. Pick up to three by hand, or let **Shuffle effects** pick them with
  each scene or every 4, 8 or 16 bars. **Strength** is Subtle, Normal or
  Strong.
- Visualizer overlays: 25 overlays (lasers, stage lights, fireworks, particles,
  matrix rain and more) can be drawn over the picture. They are off by
  default, up to three at a time, and can be shuffled. One of them can be
  blended in: with a blend mode (Add, Screen, Multiply, Soft light or
  Difference), under the effects, shown only in the bright or the dark areas
  of the scene, in the scene's colours, or bending the scene.
- Visualizer favourites: the star over the picture keeps the scene, its look,
  the effects and the overlays. The scene list has a **Favourites** filter,
  and the shuffle can use only your favourites. They are separate from your
  station favorites.
- Visualizer picture: **Quality** is Low, Medium (the default) or High, **Frame
  rate** is 15, 30 (the default) or 60, and **Brightness** goes from 30% to
  100%. **Show measured fps** shows the frame rate it really gets.
- Visualizer step-down: when the computer cannot keep up with a scene, the
  Visualizer lowers the load for that scene by itself: effects first, then
  overlays, then quality, then frame rate. A note says what changed. Your
  choices stay as they were, and effects and overlays that were held back stay
  ticked. The next scene starts at the chosen quality again, unless it needed
  less earlier in the same visit.
- Visualizer safety: a notice about flashing and photosensitivity comes before
  the first picture moves, and again from **About flashing and
  photosensitivity** in the panel. A flash limiter is always on. It keeps light
  pulses to at most three a second and fades between scenes. It cannot rule
  out every risk.
- The Visualizer costs nothing while its tab is closed, and it never changes
  the sound: it only reads it, as the sound meter does.
- Credits: the shader code the Visualizer borrows from others is credited under
  **Visualizer credits** on the About page, in `CREDITS.md` and in the
  packaged third-party notices.
- Playlist import: **Add as** starts on **Auto**. Auto gives a channel that does
  not say radio or TV the type most channels in the same file say, or TV when
  the file does not decide. When some channels needed a type from **Add as**,
  the import result says how many and, with Auto, what it chose and why. When
  every channel says its own type, there is nothing to report. **TV** and
  **Radio** work as before (issue #6).
- Playlist import: importing the same playlist again with another type, for
  example as **Radio**, moves the favorites of the channels whose type changed
  (here from TV to radio) to the new channel, with their place in My order,
  their category and their own equalizer curve. Before, they stayed behind as
  TV favorites that the radio dial never showed (issue #6).
- Playlist import: the result now says how many entries were skipped because
  they point at this computer or a private network address, and why. Two
  entries with the same address but different names are both kept (issue #6).
- My Playlists: a first read of the saved playlists that failed (for example
  just after the app started) is tried again each time My Playlists is opened,
  instead of leaving the list empty until you restart (issue #6).
- Tuner: when some of your favorites are saved as the other type, the status
  line says so, for example "3 more saved as TV (switch to TV to see them)",
  instead of the stations silently missing from the dial (issue #6).
- Player bar: the bar no longer jumps sideways on every station change. The
  **Play** button was hidden for a moment, which narrowed the buttons (issue #6).
- Channels from your own playlists no longer show "See provider terms" on their
  cards and detail panel. Other sources keep their notes (issue #6).
- Station images: a station whose name has a character a file name cannot have
  (`\ / : * ? " < > |`), for example "Nu-Metal/Alternative", now matches a
  picture in which each such character is written as `-`, `_` or a space, or
  left out. The rule is shown in **Settings > Station images**
  (discussion #8).
- Station images: Settings lists the pictures that were not used at the last
  scan and why (too large, not a valid picture, an SVG, a second picture with
  the same name, and so on). It also lists a picture that fits more than one
  station, and a picture that no favorite or playlist station is named like
  (discussion #8).
- Favorites: in My order, each card has a fourth button, **Move to bottom**
  (discussion #8).
- Favorites: **Remove all favorites** asks first, with the number of favorites
  and a hint to use **Back up my data**. It also removes the favorites' own
  equalizer curves (discussion #8).
- The playlist and favorites controls now say how to remove and change
  stations: a note on **Import playlist** and **Remove playlist**, and a clearer
  message when no playlist is chosen (discussion #8).
- Windows: a second copy of World Media can no longer share the first copy's
  local port, which split the page's requests between the two. If the usual
  port is busy and answers as World Media, the new copy waits up to 8 seconds
  before it tries another port. This covers a copy that was just closed and one
  that is still running.
- Tuner: station initials of four letters, such as "SWR3", are no longer cut
  off on Medium and Large cards.
- Light theme: the seek and volume slider tracks in the player bar are now
  visible. They were almost the colour of the bar.
- The status line under the player bar no longer cuts the tails of letters such
  as g, y and p.
- The "0 dB" label in the EQ graph sits above the line instead of across it.
- Internal: the Visualizer's choices are stored inside the existing settings.
- Internal: `native.log` notes how many playlists and channels were listed or
  saved (counts only, no names or addresses), and tells two copies apart by
  process id.

## 0.1.10 - 2026-11-16

Fixes for issue #6 and three more requests from discussion #8.

- Your own station pictures that are not square were cut off at the sides or
  at the top and bottom. They are now shown whole and centred, on a plain
  background, in the player bar, the Library cards, the detail panel, Discovery
  and the Tuner cards. Other artwork is shown as before (issue #6).
- Tuner: the dial no longer grows and shrinks by a few pixels on some stations.
  A station name in another script, for example Chinese, made its card 2 px
  taller; all cards now have a fixed height (issue #6).
- Tuner: the dial no longer becomes smaller the first time something is played
  after starting the app. The Tuner now keeps room for the player bar before
  the first play, so the dial has the same size before and after (issue #6).
- Tuner: the dial no longer jumps when the strip under it shows a message
  instead of cards, for example while stations load or when none are found.
  The strip keeps its height (issue #6).
- Sound meter: small LED-style bars beside **EQ** in the player bar move with
  the sound, so you can see that a station is really playing. 14 bars, from
  about 40 Hz to 16 kHz. The meter only reads the sound and never changes it.
  It rests completely while playback is paused or stopped, muted or at volume
  0, and slows to about one update a second while the window is minimised.
  **Settings > Appearance > Sound meter
  in the player bar** switches it; it is on by default. In a window up to
  1000 px wide it sits at the end of the button row (discussion #8).
- Tuner: the knob shows only the station's name. The source (for example
  "My Playlist") is no longer added after it; it is still on the station's card
  in the strip (discussion #8).
- Tuner card size: **Settings > Appearance > Tuner card size** offers
  **Small** (as before, the default), **Medium** and **Large**. Medium and
  Large cards are bigger and show the station's picture: your own station
  picture, otherwise the station's logo, otherwise its initials. Pictures load
  only for the cards you can see, after the strip stops moving
  (discussion #8).
- Internal: the two new choices are stored inside the existing settings, so
  going back to v0.1.9 keeps your favorites and settings.
- Internal: a Python relay test that sometimes failed on a busy machine now
  waits long enough, and a new test covers a short pause in a stream.

## 0.1.9 - 2026-11-15

Most of this release answers the feature requests in discussion #8.

- Player bar: the speaker button shows a crossed-out speaker when the sound is
  muted or the volume is at zero. Point at the volume slider to see the volume
  as a percentage. It starts at 80%; 100% is full volume and there is no boost
  (discussion #8).
- Tuner: the dial glows when the mouse is over it and the wheel can turn it.
  The station cards under the dial can always scroll to the centre, including
  the first and the last station (discussion #8).
- Favorites and My Playlists: the media type is a row of buttons (**All**,
  **Radio**, **TV**, **Audio**, **Video**) instead of a drop-down
  (discussion #8).
- Favorites: sort by **My order** or **A-Z**. In My order, each card has buttons
  to move it up, move it down, or move it to the top. The Tuner follows the
  same order (discussion #8).
- Favorites: make your own categories, for example "Rock" or "Talk". Put a
  favorite in one with the tag button on its card, show one category with the
  category buttons above the list, and rename or delete a category (its
  favorites are kept). The Tuner's Source list offers each category
  (discussion #8).
- My Playlists: **Star all** adds all the channels that are listed (for the
  chosen playlist, media type and search) to Favorites (discussion #8).
- Playlist import also accepts `.pls` and `.xspf` files, besides `.m3u` and
  `.m3u8`. This works with the file picker, with drag and drop, and with an
  online link (discussion #8).
- Song title: a radio station that sends the title of its current song shows
  it under the station name in the player bar, with a note sign, and in the
  Windows media overlay. Not every station sends titles. Stations that are
  delivered as HLS do not show one, and some stations send jingles or filler
  text instead of a song (discussion #8).
- Song log: the note button at the top right opens a list of the songs you
  heard, with time, station and title. **Copy** puts a title on the clipboard,
  **Remove** takes a song off the list, **Save to file** writes a CSV file into
  the downloads folder, and **Clear log** empties the list (discussion #8).
- Stream quality: Radio Browser stations show their format and bitrate, for
  example "MP3 · 128 kbps", in the detail panel. **Other streams** lists other
  listings of the same station to pick from by hand. Nothing switches
  automatically (discussion #8).
- Station images: **Settings → Station images → Open folder** opens a
  `station-images` folder inside the data folder, so it travels with the
  portable folder. A picture named exactly like a station (PNG, JPG, WebP or
  GIF, up to 2 MB) replaces that station's artwork after **Refresh**.
  Characters Windows does not allow in file names are left out when names are
  compared (discussion #8).
- Backup: **Settings → Storage → Back up my data** writes one ZIP into the
  downloads folder. It holds favorites, settings, equalizer curves, categories,
  the song log, imported playlists and station images, plus `.m3u8` playlist
  files that other players can open (favorites for radio, TV and other media,
  and one file for each imported playlist). There is no restore button: to
  restore, close the app and copy the `WorldMediaWindows-data` folder from the
  ZIP back. Playlist addresses can contain private links or account tokens, so
  share the ZIP only with people you trust (discussion #8).
- Live radio and TV now reconnect by themselves after a dropped connection. The
  player bar says "Connection lost. Retrying..." and tries again for up to ten
  minutes. A radio stream that silently freezes is noticed after about 20
  seconds and restarted.
- Library of Congress was removed as a source: its website now refuses requests
  from apps like this one. The app has ten sources. Library of Congress
  favorites stay in the list and say "Source no longer available." when they
  cannot play.
- Library: a search with no results no longer leaves a blank loading area.
  Choosing one source right after opening no longer restarts loading for every
  source. **Retry now** and the explicit-content switch no longer leave a
  source stuck.
- The status texts in the player bar fit in a small window, and "Checking..." no
  longer stays forever after a failed Play.
- Internal: relays left behind by a rejected download or recording start, or by
  a page reload, are now released.
- Internal: the new data is stored in separate files
  (`state/profile-preferences-extra.json`, `state/song-log.json` and the
  `station-images` folder), so that going back to v0.1.8 keeps your favorites
  and settings.

## 0.1.8 - 2026-11-10

- Tuner: with only one station on the dial, the dial stays put. Arrow keys,
  the mouse wheel and dragging no longer turn it or restart the station
  (issue #6). An arrow key still starts the station when nothing is playing.
- Tuner: the knob now rests at the same angle for the same station, so the
  first station is always at the top. Going round a list, or letting go of a
  drag between two stations, used to leave the marker at an arbitrary angle.
- Tuner: clicking or releasing the dial on the station that is already playing
  no longer restarts it.
- Tuner: the dial shrinks to fit a short window instead of being cut off at
  the top and bottom, and the station name stays inside the knob. The small
  dot behind the station number is gone.
- Playlist import wording: the drop hint now names both accepted file types
  (`.m3u` and `.m3u8`), and the button is **Import playlist**.
- The player bar shows the item's initials when it has no artwork, the same as
  the cards.
- Settings: the Local port box matches the other controls.

## 0.1.7 - 2026-11-10

- Dropping a local `.m3u`/`.m3u8` file on the window imports it into My
  Playlists, the same as **Import M3U**, instead of Windows opening the file in
  Notepad (issue #5). Dropped on the Tuner, new channels default to the band the
  dial is on. Other dropped files are ignored with a short message.
- Radio and audio items whose stream has no picture (audio-only HLS or DASH)
  no longer open an empty video square. TV and video items are unchanged.
- Tuner: the station strip under the dial now keeps the current station in
  view, centred where possible, instead of letting it scroll out of sight.
- Library sidebar: the "By archive" heading is hidden when every source is
  switched off.

## 0.1.6 - 2026-11-10

- Sources switched off in Settings are left out of the Library sidebar instead
  of staying in the list greyed out (issue #4).
- Tuner: the mouse wheel now turns the dial, one station per notch; the station
  is tuned when the wheel comes to rest.
- Tuner: dragging the dial across the 9 o'clock position no longer jumps 30
  stations.
- The floating video grows with the window (320 px wide on a 1080p-wide window,
  up to 640 px at 4K), and a button in its corner switches to a larger size;
  the choice is remembered.
- Fixed the managed FFmpeg install in Settings. The provider's GitHub project
  moved from `BtbN/FFmpeg-Builds` to `FFmpeg-Builds/FFmpeg-Builds`, and the app
  refused the new address ("GitHub release repository identity is invalid").
  Existing FFmpeg installs were not affected.

## 0.1.5 - 2026-11-08

- Fixed the portable ZIP not opening a window (issue #3). The ZIP was missing
  two window-component runtime folders that pywebview checks for at startup.
  The app's own bundled .NET DLLs are also now unblocked when they were
  extracted from a downloaded zip, which Windows otherwise refused to load.
  Affected the portable ZIP since 0.1.2; the single EXE was not affected.
- A portable startup failure now exits cleanly and is written to
  `logs\native.log`, instead of leaving a hidden process running.

## 0.1.4 - 2026-11-08

- Library opens on Favorites when you have saved items (the full catalog still
  loads in the background for All Sources).
- Tuner: new "★ My favorites" choice in the Source menu puts only your starred
  stations on the dial; the choice is remembered.
- Favorites and My Playlists use compact cards, so about three times as many
  saved items fit on screen.
- Tuner marks your starred stations with ★ in the station strip and on the dial.
- Simpler cards and sidebar by default: source status labels (Pull/Wait/Done/
  Live/Stale), boxed source badges, and license notes are hidden; a source that
  needs attention shows an amber dot, and hovering a source shows its status.
  Settings → Appearance → "Show technical source details" restores the full view.
- Tuner and Grid show stations as each source answers instead of waiting for
  the slowest one, and a source that does not answer within 20 seconds is marked
  unavailable rather than holding the view on "Loading".
- More station logos appear: .ico favicons are converted to PNG, and common
  serving mistakes are repaired (images labelled as generic downloads, and
  extra bytes after the end of a PNG or JPEG). SVG logos and web pages returned
  in place of an image are still refused.
- Items without artwork show their initials on a coloured square instead of a
  grey icon, so saved lists are easier to scan.
- Tuner shows the station's place in the list ("12 of 80") instead of a made-up
  FM frequency that changed whenever the list reloaded.
- Tuner dial text is readable in the light theme.
- The window title bar now starts in the app's saved theme and repaints right
  away on Windows 10, instead of showing white until focus changed; Windows
  "settings changed" broadcasts no longer reset it to the Windows app theme.
- The Shutdown button is a quiet outline that turns red on hover, instead of a
  bright red button.
- Short HLS clips that are fully buffered start at once instead of waiting up to
  30 seconds for a six-second playback cushion they can never build.
- Update Vite to 8.3.6 (development server advisory); npm audit reports no
  vulnerabilities.
- Repository cleanup: remove completed planning/research logs, duplicate
  screenshots, one-off phase probes, and small unused code; refresh the user
  guide, file tree, and acceptance-harness instructions.

## 0.1.3 - 2026-10-07

- Keep the playlist toolbar and Add link form usable in narrow windows.
- Update vulnerable transitive build dependencies; npm audit reports no vulnerabilities.
- Keep the previous Favorites list and star state if saving fails; display an
  accessible warning for failed Favorites/settings saves and native profile backups.

- Add a friendly Add link form for named direct TV/radio streams or online M3U
  playlists, including safe remote fetching and relative stream/logo URLs.
- Acknowledge shutdown before background cleanup and exit; prevent a UI cleanup
  error from displaying Retry after the server already accepted the request.

- Add local M3U/M3U8 live-channel imports in Library's My Playlists, with portable
  native storage, playlist selection, safe artwork/playback, deduplication, and
  explicit replacement/removal that preserves favorites.
- Add local Favorites search and All/Radio/TV/Video/Audio filters.
- Reject incomplete/oversized port-change profile snapshots instead of silently
  dropping saved values; roll back partial restores and allow escaped JSON backups.
- Add an image-load watchdog so stalled artwork cannot hold a queue slot forever.
- Always schedule exit after an authenticated shutdown, even if the client
  disconnects during the response.
- Show zero counts explicitly instead of blank sidebar counts.

## 0.1.2

- Add five no-key sources: media.ccc.de/C3VOC, Library of Congress, gPodder
  podcasts, PeerTube/SepiaSearch, and Owncast, bringing the registry to eleven.
- Add an eleven-source concurrent catalog scheduler, per-provider rate limits,
  retry/cooldown handling, continuous cursor discovery, live-snapshot refresh, and
  truthful stale/rate-limited/complete status without false zero completion.
- Add authenticated semantic catalog routes for podcast feeds, PeerTube origin
  resolution, and Owncast rating-verified snapshots, plus a bounded persistent
  catalog cache and opaque artwork relay.
- Add an explicit/NSFW preference that is off by default, labels opted-in
  content, filters every mode, and preserves hidden favorites without weakening
  the network trust boundary.
- Add keyboard state, focus visibility, forced-colors support, and reduced-motion
  support while retaining a bounded 300-card DOM.
- Add seven immediate, persistent appearance choices and synchronize the
  native Windows title bar with the selected light, dark, or color theme.
- Add finite downloads, live MP3/MP4 recording, managed FFmpeg, automatic EQ,
  and global/favorite-specific presets to the persistent player bar.
- Add secure non-DRM DASH playback using bundled dash.js and an opaque,
  allow-listed SegmentTemplate relay; reject DRM and unsafe external MPD URLs.
- Make shutdown deterministic during startup and stale localhost sessions.
- Flush any EQ slider or preset-name edit still inside its debounce window
  before Shutdown or page hide so the automatic Global/favorite save cannot be
  lost during an immediate exit.
- Require every recording, download, FFmpeg-install, and job owner to confirm
  cleanup before shutdown is accepted.
- Pin the legacy metadata proxy to validated DNS addresses and enforce
  same-origin, query, redirect, and request-body limits.
- Add complete capture/storage guidance, Windows 10 22H2 provider requirements,
  reproducible build pins, and packaged third-party notices.
- Replace the antivirus-prone generated PyInstaller launcher with the official
  signed CPython 3.13.14 embedded runtime in a portable release folder/ZIP.
- Restore the owner-preferred classic `dist\WorldMediaWindows.exe` as a
  reproducible, current PyInstaller one-file build while retaining the signed
  portable folder/ZIP as an antivirus-friendly fallback.
- Keep transient source failures retryable instead of treating them as end-of-catalog.
- Give every provider a stable, cursor-based browse session with correct pagination.
- Continue automatic Internet Archive browsing across every curated collection;
  finishing a small collection such as the 81-item Classic Cartoons bucket no
  longer marks the entire Archive provider complete.
- Align proxy/client timeouts, recover failed IPTV preloads, and reduce disconnect log noise.
- Add visible Retry/Check Again controls, restore Library filters, and honor source settings live.
- Replace the rapidly wrapping per-source status pills with one fixed-height
  collection summary and compact, fixed-width Pull/Wait/Done/Live states in
  the source sidebar so catalog updates never move the gallery.
- Restore the original complete per-session Library pool so collection can grow
  past 40,000 items and finished-source counts never disappear.
- Recover transient fatal HLS media/network errors with bounded retries, cap
  IPTV adaptation to the video window, and preserve terminal Try Next behavior.
- Make legacy IPTV favorites immediately expose video recording instead of
  remaining on Checking, and keep FFmpeg capability checks single-flight.
- Select one quality-appropriate HLS rendition before recording instead of
  probing every master-playlist variant; retain cancellable bounded startup.
- Resume suspended Web Audio processing when delayed IPTV playback actually
  begins so EQ is not falsely reported unavailable after long buffering.
- Keep the EQ available when a live video has silent, delayed, or changing HLS
  audio segments; signal sampling is no longer treated as an engine failure.
- Detect HLS playback that stops advancing without a fatal error and perform a
  bounded reconnect, while cancelling recovery immediately when playback moves.
- Add a deeper live buffer and conservative bitrate headroom for irregular IPTV
  channels, and lower Windows recording-process priority to protect playback.
- Give every recording a readable local date/time suffix plus collision-safe
  numbering instead of adding a timestamp only after a name collision.
- Make Discovery query providers concurrently with a bounded deadline and strict filters.
- Add deterministic discovery regression tests and continuous integration.
- Fetch LibriVox cover art with catalog pages instead of per-card RSS requests.
- Queue, prioritize, retry, and clean up fallback thumbnail hydration; retry failed image loads.
- Remove large-session hot loops from Library filtering, IPTV paging, artwork
  registration, cache pruning, and HLS/DASH relay expiry; continuous pages now
  do work proportional to the new page rather than the whole collected catalog.
- Hydrate 24 visible thumbnails eagerly, prefetch 1,800 px ahead through 12
  bounded lanes, and release any artwork task that exceeds its 25-second
  watchdog so one failed host cannot clog thumbnail loading.
- Add a 60-second final catalog-task watchdog, a 128-request localhost backlog,
  higher bounded localhost/artwork throughput, batched disposable-cache writes,
  and change-only collection status rendering.
- Preserve the personalized portable data tree byte-for-byte while refreshing
  only its test EXE with the performance-unblocked build.

## 0.1.1

- Persist WebView2 storage so favorites, settings, and volume survive app restarts.
- Keep the Library background browse chain running while a search term is active.
- Prevent search pagination from exhausting the general browse stream.

## 0.1.0

- Created Windows-native World Media repo.
- Replaced Linux-in-a-box runtime with a local Python server and WebView2 shell.
- Added PyInstaller single-exe build path.
