# Open Media Explorer - User Wiki

This is the end-to-end guide for the Windows-native World Media application.
It covers version 0.3.4. Learn to install the app, browse ten public sources,
play your own files, use the built-in Browser tab, shape playback with the
ten-band equalizer and Visualizer, download or record media, and keep your data
when you update.

Online sources supply their own catalogs and streams. Their stations, channels,
episodes and archive records can change between visits.

![Open Media Explorer v0.2.17 - Visualizer 3D Overlays, Now Playing, Tuner, and Library](<../../screenshots/v0.2.17/hero-showcase.png>)

![World Media Library with uniform filters and waveform player bar](<../../screenshots/v0.2.17/library.png>)

![A short tour of the seven tabs](<../../screenshots/v0.2.17/demo-tour.gif>)

## New in 0.2.16 to 0.3.4

- **Browser Shield ABP Filter Lists & Mini/Docked Video 2% Wheel Volume (v0.3.4):**
  Upgraded the built-in **Browser** tab's **Shield** with **Adblock Plus (ABP) &
  hosts filter list support** — right-click the **Shield** button or open
  **Browser Options (`…`) → `Shield filters (ABP)…`** to subscribe to public
  filter URLs (including one-click opt-in presets for **ABP Anti-Circumvention**,
  **FutaGuard LowTechFilter**, **EasyList**, and **EasyPrivacy**), import local
  `.txt` lists, or add custom rules with `@@` exceptions, CSP-safe cosmetic
  element hiding, and full Mozilla Public Suffix List third-party matching.
  Also enabled **mouse-wheel volume adjustment when hovering the mini/docked
  video** (both HTML5/IPTV and embedded native MPV, with a compact volume HUD)
  and reduced the video wheel step from `5%` to **`2%`** per notch.

- **Restored Classic Far-Left Player Bar Thumbnail (v0.3.3):**
  Restored `[Thumbnail + Title + Artist + Favorites]` back to the far left of
  the default bottom player bar across standard, live, stacked, and Now Playing
  **Wide Waveform** layouts (with 4px focus-ring clearance in stacked mode),
  while keeping `-10s`/`+10s` side-by-side right after Play/Stop and keeping
  **Edit Layout → Toolbar & chrome → `Center playback controls`** available for
  users who prefer centered transport controls.

- **Full-App v0.3.x Shakeout — Visual Polish, Runtime Hardening & Native/Updater Safety (v0.3.2):**
  Overhauled **Now Playing Art FX (`Dynamic` bleed)** with rounded-corner
  masking, outward-only bounded edge glow, palette-aware calm tints, `.np-info`
  text layering, and glitch-scoped chromatic aberration. Fixed **Edit Layout**
  on Tuner, **Wide Waveform** player-bar re-measurement, **Book Reader**
  clearance/modal layering/focus trap/Light-theme contrast, preset-aware
  **Guided Tour**, Library `/` search, and global `C`/VJ shortcut overlay
  guards. Hardened **Reset profile**, settings rollback, cold-start drops,
  **Movies → Edit info** draft preservation, Tuner Computer-lock and preset
  reconciliation, Favorites `A–Z` playback order, discrete wheel volume,
  portable build user-data recovery, disk-full recording safety, active FFmpeg
  consumer leases, bounded MPV shutdown, updater worker/rollback/SemVer safety,
  smaller-monitor fullscreen sizing, private backup forward compatibility, and
  catalog HTTPS deadline enforcement.

- **Zero-Copy GPU MPV Flip Fix, Rearrangeable Favorites Categories, Player Bar Chrome Options & Fullscreen Wheel Volume (v0.3.1):**
  Fixed embedded native **MPV** horizontal flip (`⇄`) stopping after repeated
  toggles in a session by using a runtime-verified zero-copy GPU GLSL flip
  shader on `vo=gpu` / `vo=gpu-next` (zero `hwdec` reinit) with steady-`hwdec`
  `vf=hflip` fallback and serialized rapid clicks. Added drag-and-drop,
  arrow-button, and `Alt+←`/`Alt+→` keyboard reordering for the **Library →
  Favorites** category folder chips, added optional **`Center playback
  controls`**, **`Show EQ button`**, **`Show Picture button`**, and **`Show
  "Remove all favorites"`** toggles under **`Edit Layout → Toolbar & chrome`**,
  and added **fullscreen mouse-wheel volume adjustment** (5% steps with a brief
  translucent volume HUD) across both HTML5/IPTV and embedded native MPV.

- **Foobar2000-Style `Edit Layout` / `Lock Layout`, Dedicated Media Tabs, Film Showcase Genres Fix & Core Modularization (v0.3.0):**
  Added an optional **Edit Layout / Lock Layout** workflow (open via right-clicking
  the top tab bar, **Settings → Appearance → `Edit Layout…`**, or `Ctrl+Shift+L`,
  and lock cleanly via **`Lock layout`** or `Esc`). Existing profiles stay 100%
  identical out of the box, while users who want a tailored setup can pick from
  5 presets (**Default Explorer**, **Media Center**, **Movies & Music**, **Radio &
  TV**, **Minimal Player**), add/remove/reorder dedicated top-level **`Movies`**,
  **`Music`**, **`Audiobooks`**, **`Radio`**, and **`TV`** tabs (each keeping
  independent navigation, search, filter, and scroll state), and hide optional
  view-layout/toolbar clutter when locked. Fixed the **Film Showcase** Genres tab
  far-right alignment bug (adding horizontal mouse-wheel scrolling and automatic
  scroll reset to `All`), broke down the largest frontend JS/CSS and Python
  catalog monoliths (`player.js`, `settings.js`, `now-playing.js`, `computer.js`,
  `computer-browse.js`, `library/render.js`, `base.css`, `computer.css`,
  `worldmedia_catalog.py`), and optimized cold startup with lazy XML loading and
  idle-deferred non-active local-library hydration.

- **Horizontal Video Flip (MPV & IPTV), Remembered Window Placement & Adjacent `-10s` / `+10s` Skip Buttons (v0.2.108):**
  Fixed horizontal video flip (`⇄`) on local **PC** videos playing in embedded
  native **MPV** (automatically switching from zero-copy hardware decoding to
  copy-back or software fallback so `vf=hflip` works reliably and restores
  `auto-safe` when turned off) as well as **TV (IPTV/HTML5)** streams (with a
  fullscreen flip button, unified sync across channel transitions, and mirrored
  switch frames). Added local-only **window size, position, and maximized
  memory** (`window-state.json`) with DPI-aware scaling and monitor working-area
  clamping so smaller laptops and display changes never open oversized or
  off-screen. Grouped the optional **`-10s`** and **`+10s`** skip buttons
  directly side-by-side right next to **Play** and **Stop**.

- **Subfolder-Only Film Showcase & Per-Folder File View Memory (v0.2.107):**
  Videos folders containing only subfolders (such as a `Movies/` folder organized
  into genre subfolders with no loose files) now show the file view switcher and
  open cleanly in **Film showcase**, displaying and searching the folder's full
  subtree while keeping breadcrumbs and navigable subfolder chips/cards intact.
  File view choices (`List`, `Grid`, `Large`, and **Film showcase**) are now
  remembered **per folder** (with automatic ancestor inheritance into subfolders,
  independent per-folder overrides, private profile backup support, and exclusion
  from exported media packs) so `Movies/` stays in **Film showcase** while
  `Music Videos/` stays in **Grid** or **List** automatically.

- **Custom IPTV Art in Recently Played, Click-and-Drag A–Z Scrubbing, Per-Folder Film Showcase & Manual Film Info Editor (v0.2.106):**
  **Recently Played** cards in empty **Now Playing** now display user-assigned
  custom IPTV and radio station pictures (hydrating on startup and reacting live
  to changes while respecting the explicit-content filter). **Film showcase**
  now supports click-and-drag alphabetical scrubbing across `# A–Z` with a live
  floating callout bubble and accessible narrow-width touch dragging, and is now
  available per folder via a 4th **Film showcase** icon on the right-side Videos
  view switcher so any folder keeps its breadcrumbs and subfolders navigable
  without mixing music videos and movies. Every film card also includes an
  inline **Edit info** panel where you can link a custom English **Wikipedia**
  article (auto-pulling Wikidata credits) and/or click **Genre bubbles** and
  manually enter **Synopsis**, **Director(s)**, **Cast**, **Rating**, and
  **IMDb** links (saved with your profile and resettable to automatic anytime).

- **Live MPV LED Audio Bars & Local Film Showcase View (v0.2.105):**
  Wired Windows WASAPI Process Loopback capture directly to native embedded
  MPV playback so local HEVC/MKV/5.1 movies bounce both the **Now Playing**
  LED audio bars and the bottom **Player Bar** LED meter (and drive all
  **Visualizer** scenes) live with zero re-encoding. Added a dedicated
  **Film showcase** view under **Computer → Videos** with a 5-slot Cover-Flow
  poster carousel, a left movie detail card powered by free zero-API-key
  **Wikipedia + Wikidata** lookups (synopsis, director, cast, genres, MPAA
  rating, plus direct **Wikipedia** and **IMDb** links cached locally), live
  **Resume** / **Play** / **Favorite** / **+ Playlist** buttons, and a bottom
  **`A–Z`** alphabet scrubber and **`Genre`** filter bar.

- **Icon Subfolder Layout Switcher, Folders Pop-Out Offline Pills, Symmetrical Padding, Bold Inline Folder Cards & Recently Played in Empty Now Playing (v0.2.104):**
  Replaced the subfolder layout dropdown with a compact icon-only segmented
  control matching the **List / Grid / Large** view switcher and hid the
  `Inline` option automatically in **List** view (preserving a saved `Inline`
  preference when returning to **Grid** / **Large**). Brought the danger-red
  dot/pill **`Not connected`** aesthetic into the floating **Folders** pop-out
  panel, unified vertical spacing symmetrically (`8px`) above and below the
  Computer top bar, and elevated inline folder cards in **Grid** / **Large**
  views with a distinct accent-tinted folder silhouette and solid folder tab so
  folders stand out immediately from adjacent media files. Empty **Now Playing**
  now displays clickable **Recently Played** cards (with artwork, badges,
  one-click replay preserving CUE tracks, multipart items, and edited station
  addresses safely, Computer-lock and explicit-content filtering, and a
  **Clear** action).

- **Zero-Layout-Shift Alert Toast, Horizontal Compact Subfolder Bar, Red Offline Folder Pills, LED Folder Status Bars & Icon-Only View Switcher (v0.2.103):**
  Floated the Computer play-rejection alert toast cleanly below the toolbar
  with a dismiss **`×`** button and focus-overlap dodging so **`Back`** and
  media rows never shift when alerts appear or auto-dismiss. Upgraded
  **`Folders: Compact bar`** from a clipped multi-row box into a single-row
  horizontal scroll strip with left/right arrows, wheel scrolling, and preserved
  scroll position on **`Back`**. Unified **`Not connected`** into a red pill
  badge across subfolder chips, folder cards, inline folder tiles, and detail
  headers; replaced wide **`Folders (...)`** text with vertical green/red LED
  status bars (tall solid green for connected, shorter outlined red for
  offline); and compacted the **List / Grid / Large** file view switcher to
  icon-only buttons.

- **Clear Offline & Missing-File Play-Rejection Feedback (v0.2.102):**
  Attempting to play disconnected or missing local media now always displays a
  prominent danger alert banner at the top of the **Computer** tab (with a
  one-click **Open Folders** button for disconnected drives that opens the
  Folders panel and focuses **Locate...**) alongside a high-contrast player-bar
  alert, even while another track or video is already playing. The exact clicked
  row, thumbnail card, poster, bookmark, or **Play** / **Resume** / **Shuffle**
  button flashes red alongside the offline **Folders** button, fully
  disconnected detail pages display a **Not connected** badge, post-scan drive
  disconnects and missing files propagate cleanly across all Computer views and
  Session Playlists, and keyboard focus is preserved across availability and
  metadata refreshes.

- **Double-Click Blank Space to Go Back Everywhere & Video Drag-and-Drop into Favorites and Playlists (v0.2.101):**
  Extended double-click blank-space Back navigation to Audiobook pages (both the
  empty space beside the hero info and below short chapter/file lists), TV Show
  pages, Author/Genre pages, Artist/Genre pages, and full-page Album views while
  keeping headers, buttons, and rows untouched. Fixed native image-drag
  hijacking on video posters and Grid/Large video thumbnail cards, made the
  Movie Details poster and title draggable alongside a new keyboard-accessible
  **Add to playlist** button, added direct Explorer file drops onto the open
  Favorites view with accurate drop hints, and fixed Session Playlist video
  titles and container formats (`MP4`/`MKV`).

- **Computer Top-Space Optimization & Tabbed Settings Menu (v0.2.100):**
  Moved the thumbnail-view `Sort` selector and direction toggle inline into the
  Computer folder header (beside `Folders: ...`), TV Show/Album/Artist headers,
  Favorites bar, and flat Songs/Videos toolbar to eliminate the extra Sort row.
  Merged the Computer media-type chips and toolbar onto a single responsive top
  row on wide monitors and tightened vertical chrome spacing so more media
  posters fit on screen. Reorganized the Settings modal into six sticky tabs
  (`Appearance`, `Playback`, `Content`, `Tools`, `Storage`, `About`) with full
  keyboard navigation, remembered tab selection, and a live update badge on
  `About`.

- **Computer Lock Fix, Video Flip & ±10s Skip, Seamless Song Art, Startup Update Check & Inline/Compact Folder Layouts (v0.2.99):**
  Fixed the Computer PIN/password unlock gate overlay and added a direct
  **Unlock** button in **Settings -> Content**. Added optional horizontal video
  flip and `-10s` / `+10s` skip buttons in the bottom player bar (with
  **Settings -> Playback** toggles) across HTML5, embedded MPV, and Browser
  playback. Eliminated station-logo flashes between Now Playing Song Art
  transitions across both **Main cover** and **Beside info** placements. Added
  an opt-in **Check for updates on open** switch under **Settings -> About**
  with a clickable topbar update pill. Added **`Inline`**, **`Compact bar`**,
  and **`Top cards`** subfolder layout options for mixed Computer folders so
  subfolders sit cleanly inline in Grid/Large thumbnails or on a thin wrapping
  bar with zero wasted right-hand space.

- **Embedded WebP Cover Art, Reliable Folder Rescans & Tighter Grid Layout (v0.2.98):**
  Added embedded WebP cover detection and extraction across MKV/MKA/WebM,
  MP4/M4V/MOV, M4A/M4B, and ID3 audio files (including instant discovery on
  already-indexed videos). Made multi-folder rescans probe offline folders in
  parallel with HDD spin-up grace and removed premature `"0 found"` walking
  text. Tightened subfolder-to-files spacing in split folder views and anchored
  the video `Resume` button inside the thumbnail so it never overlaps titles.

- **Computer Table Header Sorting & `List` / `Grid` / `Large` File Thumbnail Views (v0.2.97):**
  Click-to-sort column headers now cover Video and Audiobook folders (`Title`,
  `Year`, `Length`, `Size`, `Quality`, `Format`), TV Show episodes, Audiobook
  chapters/files, Genres, and non-destructive 3-state sorting on Favorites and
  Playlists. File views in Computer also add a persistent **`List` | `Grid` |
  `Large`** toolbar switcher to browse individual videos, songs, episodes, and
  favorites visually with embedded artwork, synced sorting, multi-select, and
  card controls.

- **Movable Floating Video Dock on Now Playing (v0.2.96):**
  The floating MPV and HTML5 video docks on Now Playing can now be clicked or
  dragged between bottom right, bottom center, and bottom left so you can keep
  File Details, Wikipedia summaries, and artwork clear, with position-aware
  Now Playing Options placement and MPV overlap protection for the Wikipedia
  editor.

- **Anchored `Beside info` Song Art in Now Playing (v0.2.95):**
  Secondary live radio song cover art in `Beside info` mode now sits cleanly in
  the station header row right beside the station title and Categories button,
  matched to the header height so it never drifts across wide screens or pushes
  the Song line and LED sound meter down.

- **Reorderable Browser Pins, Computer Media PIN/Password Lock & Monitor Sleep Controls (v0.2.94):**
  Browser pinned shortcuts can now be sorted by drag-and-drop or
  `Alt+ArrowLeft`/`Alt+ArrowRight` on both the top shortcuts bar and Home
  Dashboard, Computer media can optionally be locked behind a locally hashed
  PIN or password in Settings (with a quick Lock button in the Computer tab),
  and Settings -> Playback adds **Keep monitor awake during playback** plus
  **Turn off monitor when Sleep timer ends**.

- **Instant Live MP3 Radio, Smarter Song Art + Deezer Fallback, Beside-Info Song Art & MPV Fixes (v0.2.93):**
  Live MP3 radio stations now play via MSE (`audio/mpeg`) to start in ~0.4-1.1s
  instead of timing out on Chromium's native MP3 demuxer, live song cover art
  handles edition/remaster/collaboration/swapped titles and falls back to
  Deezer when iTunes misses, Now Playing Options adds `Main cover` / `Beside
  info` song-art placement (keeping custom station artwork in the main hero
  slot) with smooth cross-fades, and MPV fixes non-English `tar.exe` archive
  audits plus PowerShell/WinGet/Scoop/Registry `PATH` detection.

- **Fast MP3 Radio, Resilient Recording, Right-Click Edit, Song Cover Art, Double-Click Back & Guided Tour (v0.2.92):**
  MP3 radio streams align onto clean frame boundaries for faster startup, live
  audio recordings stream without 64 KiB stalls and recover from network/HTTP
  glitches, right-clicking a station card opens Details/Edit without starting
  playback, Now Playing optionally displays live song cover art (with a
  station-logo toggle), double-clicking empty space in Computer Folders moves
  up a level, and brand-new profiles get a skippable Guided Tour (replayable
  from Settings or About).

- **Computer Recently Added Deduplication & Folder Back Focus Fixes (v0.2.91):**
  `Recently added` music albums and movies now deduplicate online/offline copies
  and artist-prefixed album-tag splits while keeping distinct editions separate,
  and clicking **Back** from a subfolder in Folders no longer leaves that
  subfolder's `EQ` button highlighted.

- **Computer Folder Rescan & Year Column Alignment Fixes (v0.2.90):**
  Rescanning a folder while `Always expand subfolders` is enabled now preserves
  manual subfolder collapse overrides instead of re-expanding collapsed albums,
  and subfolder `Year` badges stay vertically aligned across rows with
  different song-count lengths.

- **Computer Subfolder Sort Guard & `Custom` Button Hint (v0.2.89):**
  Subfolder drag-and-drop and `Alt+Arrow` reordering are now disabled while on
  the `A-Z` or `Year` tabs so an accidental move never overwrites a saved
  `Custom` order, pulsing the `Custom` button to guide you when a move is
  rejected while keeping folder-to-playlist dragging intact.

- **MPV EQ/Drag/HEVC Fixes & Computer Subfolder Year/Custom Sorting (v0.2.88):**
  MPV stays visible beside Equalizer and `EQ ^` when room permits, Computer tab
  keeps floating video drag/move arrows even with a docked rail, Tuner HEVC
  videos reveal cleanly without stalling on `"Loading ..."`, playlist export
  reads simply `Export`, and Computer subfolders now sort by `A-Z`, reversible
  `Year` (with inline year editing), or drag-and-drop `Custom` order.

- **Computer Playlist `.m3u8` Export, Unified Import & Optional Browser Full Screen (v0.2.87):**
  Computer playlists can now export UTF-8 `.m3u8` files to Downloads and import
  `.m3u`, `.m3u8`, or `.cue` files from one unified `Import` button or
  drag-and-drop. In the Browser tab, `...` Browser Options and Settings now let
  you choose whether webpage video fullscreen stays `In app` (default) or
  expands across the `Whole screen`.

- **Tight Player-Bar Track Title Hitbox (v0.2.86):**
  The clickable track/station title in the bottom player bar now hugs the actual
  text width instead of stretching across empty bar space to the right, while
  preserving long-title ellipsis and clean neighboring button hit targets.

- **Fast Non-Blocking Startup & Hardened Cache Pruning (v0.2.85):**
  Replaced per-file path resolution during startup cache pruning with
  handle-anchored single-pass scanning and background app-cache pruning so the
  app launches rapidly even with large portable caches and active Windows
  antivirus scanning.

- **Single Clean Progress Bar for Media Pack Export (v0.2.84):**
  Exporting a Media Pack now shows its spinner, elapsed timer, and progress bar
  only inside the open Export modal instead of duplicating it behind the modal
  on the Settings page, while keeping Settings progress for playlist loading and
  pack imports.

- **Hardened MPV Install & Version Probe (v0.2.83):**
  MPV setup now isolates `mpv --version` with `--no-config` and clean MPV
  environment overrides, parses verbose/prefixed/warning/stderr banners safely,
  retries transient Windows antivirus file locks, and falls back to sibling
  `mpv.com` when GUI `mpv.exe` returns empty console output.

- **Balanced Smart Playlists & Zero-Shift Tuner Tone Knobs (v0.2.82):**
  Every selected Artist/Band and Genre in Smart Playlists now receives an equal
  randomized share so big discographies never drown out smaller genres, and
  toggling Tuner Tone Knobs ON/OFF keeps the entire stage rock-steady with zero
  horizontal pixel shift.

- **Steady Tuner Dials & Additive Smart Playlists (v0.2.81):**
  Tuner dials now stay completely steady with zero glitch or movement when
  selecting Radio, TV, Audio, or Video across the sliding player bar, and Smart
  Playlist Artists/Bands and Genres combine additively (`OR`) so you can mix
  favorite bands alongside favorite genres with zero duplicates.

- **Steady Now Playing, Playlist Drag Scroll & Alphabetical Smart Playlists (v0.2.80):**
  The floating video dock no longer shifts, shrinks, or forces scrollbars on the
  wide Now Playing LED/Wiki info card, playlist drag-and-drop auto-scrolls
  smoothly both up past the sticky header and down, the `X` remove button no
  longer stays highlighted after mouse reordering, and Smart Playlist artist
  and genre choices now sort alphabetically by default.

- **Hover-Only Computer Card Controls (v0.2.79):**
  Unstarred Favorite star buttons on Computer media cards now stay hidden at
  rest and fade in on hover or keyboard focus alongside the Rename and EQ
  buttons - even on hybrid mouse+touch Windows PCs - while keeping active favorites,
  pinned EQ badges, touch-only access, forced colors, and reduced motion intact.

- **Smart Playlists, Custom Columns, Sliding Player Drawer & Radio Locate (v0.2.78):**
  Build randomized **Smart Playlists** by artist, genre, song count, or hours
  right inside new Computer playlists, customize table columns with horizontal
  wheel scrolling and zero dead space on resize, slide the player bar smoothly
  on Play/Stop, see live shuffle badges on active subfolders, click web radio
  artwork to jump straight to its card, and enjoy clearer `Star song` /
  `Copy song` controls and fixed film `Resume` visibility.

- **Local Video Picture Controls, EQ Undo Toast & Collection Stars (v0.2.77):**
  Adjust Picture brightness, contrast, saturation, hue, and fit on local HTML5
  and MPV videos, undo accidental EQ pin clears right from a non-click-through
  toast, skip `#` sorting when tracks have no numbers, and star entire Computer
  folders, albums, collections, and right-side music tree subfolders in one
  click.

- **Resizable Tables, Local File Drops, Right-Click EQ Clear & Border Fix (v0.2.76):**
  Computer tables now auto-fit columns with drag/double-click resizing and zero
  text bleed, local audio/video files dropped onto a playlist or anywhere in
  the app open an ephemeral Computer playlist, `Favorites` and `+ New playlist`
  stay clearly labeled, right-clicking any pinned `EQ` badge clears it
  immediately, and EQ drop borders render cleanly above card artwork.

- **Computer Track Sorting, Early IPTV Pause Fix & Personal Strip (v0.2.75):**
  Music folders and albums auto-sort numerically by disc and track number, all
  Computer audio tables support click-to-sort column headers, pausing an
  unloaded IPTV channel closes the dock cleanly with no ghost panel, and
  `Favorites` + session playlists sit in their own distinct strip separate from
  `Music / Videos / Audiobooks`.

- **Multi-Select Backup URLs & IPTV Chip EQ Pinning (v0.2.74):**
  Select multiple playlist matches across searches to fill up to 5 backup
  stream slots in one click with **`Add selected (N)`**, and drag EQ presets
  straight from the player-bar **`EQ ^`** menu onto IPTV/Radio station cards,
  Favorites category chips, media-type chips, and the Library detail header
  with live **`EQ`** badges.

- **Author, Artist & Genre EQ Pinning & Flicker-Free Drag-and-Drop (v0.2.73):**
  Pin or drag-and-drop EQ presets directly onto **Audiobook Authors**,
  **Audiobook Genres**, **Music Artists**, and **Music Genres** across cards,
  detail pages, docked panels, and **`Stations & Library...`**, with smooth
  drag-and-drop over headers and buttons like `Back` and zero flashing
  rejection cursor.

- **Computer EQ Preset Pinning, Visual Badges & Drag-and-Drop (v0.2.72):**
  Pin built-in or custom EQ presets directly to Audiobooks, Music Albums,
  Videos, Folders, individual files, or whole sections via inline **`EQ`**
  buttons and card badges, drag presets from the player-bar **`EQ ^`** menu
  onto books or folders, or search local libraries inside Equalizer's
  **`Stations & Library...`** picker.

- **Persistent Removed Favorites Log & Uniform Floating Video Dock (v0.2.71):**
  Recover accidentally removed Favorites anytime via the searchable **Removed**
  history dialog (with custom logo thumbnails, original category pills, and
  one-click **Restore** of names, categories, EQ, and stream URLs), and move
  the floating video cleanly across **Bottom-Left / Bottom-Center /
  Bottom-Right** at identical sizes with no sidebar shift or dark backdrop.

- **Fullscreen Freeze Fix, Auto-Dockable Video Panel & EQ UX Polish (v0.2.70):**
  Fixes WebView2/MPV fullscreen freezing and disappearing video with clickable
  exit cutout and `F11` app fullscreen, lets you move the floating video dock
  between **Bottom-Right / Bottom-Center / Bottom-Left** by click or drag so
  the detail panel stays clear, adds right-click **EQ** bypass toggle, lifts
  Undo toasts above open modals, and streamlines the EQ header safely.

- **Media Pack Progress Spinner & Backup Stream Playlist Matcher (v0.2.69):**
  Watch live spinner, progress-bar, and elapsed-time feedback during large
  Media Pack exports and imports, and search across all loaded playlists right
  inside **Add backup** in the Favorites detail panel to attach backup streams
  in one click without duplicates.

- **Equalizer De-Esser On-Graph Handle, Vertical Fader & Gain Reduction Bar (v0.2.68):**
  Drag the inverted green bottom triangle right on the EQ frequency map to set
  the De-Esser crossover (`4.0-10.0 kHz`, independent of the top yellow `LP`
  handle), dial strength vertically on the new green `De-Ess` fader beside
  `16k`, and monitor the spelled-out **Gain reduction** meter on the clean
  bottom strip.

- **Media Pack Full Placeholders, Checklist Summary & EQ De-Esser Graph Aid (v0.2.67):**
  Preserves all withheld public-host Favorites as zero-URL `Needs URL`
  placeholders, locks Export modal controls while running, displays a plain
  green/amber/red export and import checklist, and draws a live LR4 De-Esser
  crossover marker, influence zone, and ducking curve right on the Equalizer
  frequency graph.

- **Media Pack Export Secret-Guard Hardening (v0.2.66):**
  Fixes false-positive `Pack contains a private session token.` failures on
  public multi-playlist IPTV/radio Media Pack exports while keeping strict
  protection against real session-token, signed-URL, credential-pair, and JWT
  leaks.

- **Media Pack Placeholder Channels & One-Click Playlist Matcher (v0.2.65):**
  Public Media Pack exports keep curated token-protected channels, categories,
  and custom station artwork as token-free red **`Needs URL`** placeholders;
  clicking any placeholder opens an inline Stream URL prompt plus a live
  **Find in your playlists** matcher with one-click **`Use URL`** binding.

- **Real-Time EQ De-Esser, Media Pack Clarity & Wikipedia Collapse Fix (v0.2.64):**
  Tame harsh vocal/audiobook sibilance with a split-band dynamic **De-Esser**
  inside the Equalizer (`4.0-10.0 kHz` + live gain-reduction meter), view clear
  **Media Pack** import/export confirmation banners with withheld channel names
  and opt-in private access-token transfer, and eliminate blank Wikipedia gaps
  in Now Playing.

- **Favorites `+ Add URL`, 3-State Shuffle Cycling & Rounded MPV Dock (v0.2.63):**
  Add any standalone IPTV/radio/media stream URL straight to Favorites with
  **`+ Add URL`**, cycle the player-bar Shuffle button cleanly through **Scope
  (`Folder`/`Album`/`Playlist`) -> `All` -> `Off`** without interrupting
  playback, and view docked MPV videos inside rounded corners with a matching
  warm amber accent border (edge-to-edge in fullscreen).

- **Streamlined Now Playing Options & Beat-Reactive Artwork (v0.2.62):**
  Compact **Background**, **Artwork**, and **Display** sections in **Now Playing
  options** with a Background On/Off switch, live sliders for Cover, Blur,
  Visualizer, and Effect strength, one clean **Animated / Static** cue,
  **`Dynamic`** UI-bleed toggle, concise Display labels, and punchier
  flash-safe beat reactivity across all 22 artwork shaders.

- **Now Playing Artwork FX v2 - Extreme UI Bleed, Cycler & 22 Shaders (v0.2.61):**
  Cycle through 22 GPU artwork effects with one-touch `<` / `>` arrows and live
  **Animated** (bouncing-ball) vs. **Static** badges in **Now Playing options**,
  try the 3 new Extreme animated shaders (**Cyberpunk Glitch**, **Signal Tear**,
  **CRT Overdrive**), and toggle **Spill onto UI** to let RGB glitch streaks and
  scanlines break out past the cover across the Now Playing UI.

- **Now Playing Artwork Distortion (19 Visualizer Post-FX) & Installer Hardening (v0.2.60):**
  Apply real GPU `CRT Scanlines`, `Glitch`, `Film Grain`, `VHS Tape`, and 15
  more Visualizer Post-FX shaders to the featured artwork in **Now Playing**
  from the top-right **Now Playing options** popover, with strength and
  audio-reactive controls and zero cost when Off. FFmpeg and MPV installers now
  block redundant downloads when already installed and preserve existing ready
  copies and **Prepare library** status on cancellation.

- **Downloadable Visualizer Shader Packs (14 Packs, 992 Shaders) & Beat Reactor (v0.2.59):**
  Install SHA-256-verified WebGL2 GLSL ES 3.00 shader packs (6.12 MB total
  zipped) directly from **Visualizer -> Scenes -> Get Shader Packs** or
  **Settings -> Storage -> Manage Shader Packs**, or drop personal `.glsl` files
  into `WorldMediaWindows-data/shaders/`. All installed shaders run with full
  **Beat Reactor** manipulation, Post-FX, Overlays, 3D Models, Clips, Favorites,
  Shuffle, and custom Shows.

- **Simultaneous Multi-Stream Live Recording (Issue #10) (v0.2.58):**
  Record up to 4 live IPTV and web radio streams at once. The player-bar
  **Record** button follows the currently playing stream so switching away from
  a recording channel lets you start another recording immediately, while a red
  header recording counter opens a popover with individual **Stop** / **Cancel**
  controls for every active recording.

- **EQ Quick-Select Overlap Fix & Single-Size Logo Video Transitions (Issue #10) (v0.2.57):**
  Opening the EQ quick-select chevron or other non-overlapping floating menus no
  longer hides embedded MPV video. Restored the gentle logo transition screen
  for local MPV videos and gated reveal on final aspect ratio and output
  readiness so the video dock settles cleanly at one size without multi-size
  glitches.

- **Reliable MPV Minimize/Restore & Zero-Shift Export Toolbar (Issue #10) (v0.2.56):**
  Fixed embedded MPV video going black after minimizing and restoring the app
  (to Normal or Maximized) and moved Favorites/Playlist export status text onto
  a dedicated compact line below the toolbar so clicking **Export...** keeps all
  buttons completely steady.

- **Flicker-Free Waveform Scrubbing & Edge-to-Edge MPV Video (Issue #10) (v0.2.55):**
  Fixed unwatched-side waveform flicker while click-dragging or hovering across
  both seekbars, removed the 42 px black top bar and border around embedded MPV
  videos, synced MPV's actual display aspect ratio (including rotated and
  anamorphic clips), and replaced the black strip with a tight DPI-aware corner
  cutout for the video dock controls.

- **MPV Waveform, Chapters & Fine-Grain Mouse Scrubbing (Issue #10) (v0.2.54):**
  Restored the bottom-bar waveform seekbar, chapter markers/subtitles (with
  embedded MPV chapter fallback), and 5x/20x fine-grain mouse scrubbing for
  local MPV videos across all tabs while preserving single-commit click-seeking.

- **Clickable Remaining Countdown Time (Discussion #9) (v0.2.54):**
  Click the total-time readout at the right end of the seekbar (bottom bar or
  Now Playing) to toggle between total duration and remaining countdown
  (`-MM:SS`), persisted across restarts and updated live while scrubbing.

- **Folder Double-Click Pinning & Favorites Clear Controls (Issue #10) (v0.2.54):**
  Double-clicking a selected folder, album, or artist keeps its detail panel
  pinned while starting playback cleanly. Renamed the ambiguous `Clear` buttons
  to **Clear selection** and **Clear search**, placed **Remove selected (N)**
  beside **Clear selection**, and added `Delete`/`Backspace` removal in Favorites.

- **Built-in Clip Packs, My Clips Folder & Transparent `.webm` Overlays (v0.2.53):**
  Clip Scenes adds downloadable SHA-256-verified **Built-in** Clip Packs
  (`Get Clip Packs`, 12 genre bundles), a local **My Clips Folder**
  (`WorldMediaWindows-data/clips/`), clickable music-type folder pills, and real
  VP9 Alpha transparent `.webm` video compositing over live visualizer scenes.

- **Favorites/Playlist Multi-Select Safety & Local Video Scrubbing (Issue #10) (v0.2.53):**
  Favorites and Playlists now show **Remove selected (N)** (including `(1)`),
  label whole-playlist deletion **Remove playlist** (disabled while tracks are
  selected), and keep Ctrl/Shift selection strictly explicit. Local videos now
  support press-and-hold Arrow scrubbing (`5 s` / `1 s` with Shift) and clean
  single-commit MPV click-seeking.

- **MPV Across All Tabs & EQ Fix (Issue #10) (v0.2.52):**
  Embedded MPV local video now displays in the video dock on Computer, Tuner,
  Library, Archive, Books, Podcasts, TV, Now Playing, and fullscreen, while
  yielding to Browser, Settings, and overlays. MPV playback no longer shows a
  false **EQ Suspended** warning.

- **Stable Artwork on Selection & Live File Edits (Issue #10) (v0.2.52):**
  Selecting songs in Computer keeps folder and album covers steady without
  re-rendering, even after embedded images are updated on disk while running.

- **Prepare Library MPV & Computer Video Resume Buttons (Discussion #9) (v0.2.52):**
  **Prepare library** adds an **MPV** pill right beside **FFmpeg** (preserving
  existing completed checkpoints). Computer video rows and cards with saved
  progress show a standalone **Resume HH:MM** button while clicking the row
  starts from `0:00`.

- **Optional MPV Video Engine (Discussion #9) (v0.2.51):**
  Settings adds an **MPV video engine** add-on under FFmpeg. **Install MPV**
  downloads a SHA-256-verified Windows build to a portable or user folder.
  **Use MPV for local videos** plays local files inside the window with
  hardware decoding and instant scrubbing, and falls back to built-in
  playback when MPV is off, uninstalled, or the app is a plain browser.

- **Cleaner Playlist Drag-and-Drop (Issue #10) (v0.2.51):**
  Reordering tracks inside a Computer playlist shows only the horizontal
  insertion line. Dragging tracks or a `.cue` file in from outside highlights
  only the inner track list, with rounded corners.

- **Immediate Multi-Select Highlight (Issue #10) (v0.2.50):**
  Ctrl/Shift-selected rows in Songs, Favorites, Playlists, Videos,
  Audiobooks, and Folder trees show their full selection highlight while
  the pointer is still on the row.

- **Folder Tree Indentation (Discussion #9) (v0.2.49):**
  Expanded subfolder tracks and nested child subfolders shift inward by a
  blank left gutter (32 px per level up to 96 px) with a 1 px vertical
  guide. Length columns stay aligned.

- **Accent-Highlighted Expanded Folder Headers (Discussion #9) (v0.2.49):**
  Expanded subfolder headers use the theme accent (label, icon, chevron,
  song count, hover, and keyboard focus). Collapsed subfolder rows stay
  neutral.

- **Always Expand Subfolders Toolbar Toggle (Discussion #9) (v0.2.49):**
  Always expand subfolders sits in the Computer toolbar beside Shuffle all
  in Music Folders. Expand all / Collapse all stay beside Rescan and Close
  in the panel. A five-bar expanded-tree icon replaces the padlock.

- **Playlist Drag Reorder (Issue #10) (v0.2.48):**
  Dragging a track or a selected block inside a Computer playlist moves those
  rows, including several cue slices from the same audio file. A drag from
  outside the playlist still adds tracks at the end.

- **Prepare Library Survives Updates (Issue #10) (v0.2.48):**
  Finished Prepare Library steps stay finished after an app update or a
  restart. The saved progress follows the files in the library, and a drive
  that is offline does not wipe it.

- **Playlist Multi-Select Removal (Issue #10) (v0.2.48):**
  Ctrl+Click, Meta+Click, and Shift+Click select tracks. The x on a selected
  row, Remove selected (N), or Delete or Backspace removes every highlighted
  track, and those keys leave Rename and Search alone.

- **Recently Added Drops (Issue #10) (v0.2.48):**
  Recently added album and movie cards, and audiobooks sorted by Recently
  added, drag onto a playlist pill, +, an open playlist, or Favorites.
  Favorites also takes tracks, a selection, folders, albums, and artists,
  without adding a duplicate.

- **Computer Favorites Reorder (Discussion #9) (v0.2.48):**
  Drag starred files inside Computer Favorites, or press Alt+ArrowUp and
  Alt+ArrowDown. The order is kept across reloads and profile backups.

- **Cleaner Playlist Rows (Discussion #9) (v0.2.48):**
  Playlist rows show a drag grip, the track length (including a cue slice),
  and a compact x. Alt+ArrowUp and Alt+ArrowDown move the selection.

- **Playlist Rename Cue (Discussion #9) (v0.2.48):**
  The playlist title shows a dashed underline when you point at it, and a
  pencil beside the title opens rename with the name selected. Enter commits,
  Escape cancels, and clicking away commits without taking another pill's click.

- **Playlist Drop Hint (Issue #10) (v0.2.47):**
  Dragging tracks, a selection, or a folder inside Computer no longer raises
  the playlist-file drop hint, and a real file drop clears it on drop, drag
  end, Escape, or leaving the window.

- **Full-Height Playlist Lists (Issue #10) (v0.2.47):**
  An open Computer playlist fills the window instead of collapsing to one row.

- **Computer Tab and Music Scroll Memory (Issue #10) (v0.2.47):**
  Music, Videos, Audiobooks, Favorites, session playlists, and Music's
  Folders, Albums, Artists, Genres, and Songs each return to the scroll spot
  you left, including at 100% and 175% scaling. A new search starts at the top.

- **Search and Rename Stay Clear (Issue #10) (v0.2.47):**
  Dragging a track or folder over Search or the playlist rename box no longer
  writes the drag data into that field.

- **Readable Playlist Counts (Issue #10) (v0.2.47):**
  The track count on an active playlist pill uses the same text color as
  Music, Videos, Audiobooks, and Favorites, including on Amber and Teal.

- **Resumable Prepare Library (Issue #10) (v0.2.46):**
  Finished Folders and Artwork steps are kept, and **Resume** continues at
  Waveforms. Four pills -- FFmpeg, Folders, Artwork, and Waveforms -- show
  pending, active, and done.

- **Inline Folder Tree and Expand Lock (Discussion #9) (v0.2.46):**
  Expand a subfolder in the song list and play its tracks in place. Expand all
  or Collapse all, and Lock expanded, sit beside Rescan and Close.

- **Cue Sheets and Session Playlists (Discussion #9) (v0.2.46):**
  Import `.cue` sheets, and start a session playlist beside Favorites. It
  disappears on close unless you click Lock. Drag tracks, selections, or whole
  folders onto a playlist.

- **Show in Computer and a Panel That Stays Put (Issue #6) (v0.2.45):**
  While a local file plays, click the player bar's artwork or song title to
  jump to it in the Computer tab. The right-hand panel stays on what you opened
  instead of snapping back to the playing track.

- **Steady Computer Grids at Every Display Scaling (Issue #6) (v0.2.45):**
  Computer grids no longer drop a column or slide down the list when you come
  back from Now Playing, resize the window or switch Large video.

- **Per-List Scroll Memory and a Steady Now Playing Layout (Issue #6) (v0.2.44):**
  Every folder, album, artist and genre song list in the right-hand Computer
  panel returns to where you left it, across tiles and tabs. Now Playing no
  longer jumps when the Wikipedia card finishes loading.

- **Vertical A-Z Index and a Slimmer Right-Hand Panel (Discussion #8) (v0.2.44):**
  Large alphabetical Computer views of 24 or more items get a slim `#` /
  `A`-`Z` index with click to jump, drag to scrub, a live current letter and
  keyboard support. The docked panel's minimum width is 40-60 px narrower, with
  a 24 px index slot kept beside the grid.

- **Computer Tab Exact Scroll & Location Preservation Across Tab Switches (Issue #6) (v0.2.43):**
  Fixed the jump up the list when you switch away from the Computer tab and
  return. Albums, Artists, Genres, Folders and Movies no longer restore at full
  width before the side panel narrows the grid, and every Computer grid and
  table (Songs, Albums, Artists, Genres, Folders, Movies, All videos, Shows,
  Favorites, Audiobooks, Authors and book chapters) returns to the exact row or
  tile offset, even when no row is focused or the playing track changes while
  you are away. The spot is clamped safely if the list shrinks.

- **Higher 3D Model Collection Limits and an Expanded 21-Pack 3D Model Catalog (v0.2.42):**
  Raised the 3D model limit from 2,000 to 5,000 and the manifest limit from
  2 MB to 5 MB, so all downloadable packs fit alongside the starter models and a
  large `My 3D Folder` (external network sources remain capped at 24 per site).
  The `models3d-packs` GitHub release grew from 8 packs (233 models) to 21 themed
  bundles with 2,000 animated models (about 3.6 GB in all, 63-289 MB per pack),
  installed on demand from **Visualizer -> 3D Overlays -> Get 3D Packs**.

- **Consistent First Embedded Cover Art Across All Views (Audiobooks & Local Audio) & Now Playing Hover-Cycle Arrows for Multi-Image Embedded Artwork (Issue #6) (v0.2.41):**
  Fixed a bug where audiobooks and local audio files with multiple embedded
  images showed picture 2 on grid cards and the player bar while Now Playing
  showed picture 1. MP3 (ID3 APIC), M4A/M4B (MP4 covr), FLAC, and Ogg/Opus
  extraction now returns deduplicated embedded images strictly in file order
  (picture 1 always first), shrinking an oversized first picture through FFmpeg
  instead of falling through to picture 2. When a playing audiobook or audio
  track has more than one embedded image, subtle `<` / `>` arrows and a
  `1 / N` counter appear on Now Playing cover hover or keyboard focus, cycling
  with wrap-around and resetting to image 1 on track change.

- **Visualizer 3D Overlays Downloadable 3D Model Packs, Recursive `My 3D Folder` Subfolders & Folders Filter Bar, and Universal 3D Rig Expansion (35 live bone families) (v0.2.40):**
  Added a **Get 3D Packs** drawer inside 3D Overlays that connects on demand to
  the dedicated `models3d-packs` GitHub release (8 themed bundles totaling 233
  animated models: AAA Sculpted Showcase & Talking Heads, Anime & Club Dancers,
  Classic Heroes/Glam/Stage, Fantasy & Dragons, Aliens/Robots/Elementals,
  Dancing Animals, Monsters/Cryptids/Skeletons, and Face-to-Face Duos & Trios),
  streaming downloads with live progress bar, cancel, SHA-256 verification,
  strict zip/GLB validation, and one-click update/remove into persistent
  `WorldMediaWindows-data/models3d-packs/` (survives EXE updates and never
  touches `My 3D Folder`), with live **`Built-in (N)`** counts, clickable
  **Folders** filter pills for downloaded Built-in packs + `Starter Built-ins`,
  and reusable `scripts/build_model3d_packs.py`. Expanded `My 3D Folder` to scan
  `WorldMediaWindows-data/models3d/` recursively up to 4 levels deep and up to
  2,000 `.glb` models (with per-subfolder `manifest.json` support,
  space-friendly folder names, and strict symlink/junction/path-traversal
  protection), automatically displaying a **Folders** filter pill bar
  (`All (N)`, per-folder pills with counts, `Top folder (K)`) that filters both
  the scrollable model list and Free-Flow shuffle immediately, with folder
  badges on rows and Saved/Hidden persistence up to 240-character paths. Added
  13 new audio-reactive bone families to the live 3D rig driver across facial &
  skull rigs (`eye`/`eyeball`/`pupil`/`iris`, `eyelid`/`lid` including
  upper/lower `_top`/`_bot`/`lower_`, `brow`/`eyebrow`, `ear`/`horn`, `tongue`
  chains alongside `head` and `jaw`), mechanical & prop rigs (continuous face-on
  Z-spinners `gear`/`cog`/`disc`/`vinyl`/`turntable`/`propeller`/`blade`/`spinner`,
  rolling `wheel` on X, flat-spinning `rotor` on Y, bass-pumping `speaker`/
  `woofer`/`cone`/`sub`/`subwoofer` with +Z excursion, and levitating `orb`/
  `crystal`/`gem`/`rune`/`shard`/`floater`/`hover` alongside `ring` and `piston`),
  and organic & creature rigs (flowing multi-strand waves `hair`/`cape`/`ribbon`/
  `flame`/`fire`/`cloth`/`strand`/`chain`/`banner`, snapping `claw`/`pincer`/
  `mandible`, and multi-legged tripod gaits `spider_leg`/`bug_leg`/`insect_leg`/
  `mech_leg`/`crawler`/`leg_1_l`... without colliding with humanoid `upper_leg`/
  `lower_leg`); with `left_`/`right_` prefix side support (`left_eye`,
  `right_wing`, `left_upper_arm`), strict word-boundary matching so unrelated
  bones (`earring`, `submesh`, `orbit`, `firearm`, Mixamo `LeftArm`) stay
  untouched, smooth continuous spinner transitions across
  builds/drops/breakdowns/wraps, full compatibility when mixed onto
  floor-grounded humanoid dancers, zero per-frame allocations, and the new
  [3D_RIG_BONE_NAMES.md](../3D_RIG_BONE_NAMES.md) authoring guide.

- **Visualizer 3D Overlays occasional foreground close-up passes (Scale > 100%) & livelier leg and hip choreography across all 16 dances (v0.2.39):**
  Expanded the 3D Overlay Scale slider from `35%-120%` to `35%-150%` (step `5%`,
  clean share-code round-tripping), keeping `35%-100%` unchanged for a clear,
  polite background show while settings above `100%` grow resting size gently
  (`1 + 0.18 * closeup`) and glide the lead copy from normal depth (~80% of the
  time) into occasional brief (~4.6s every ~23s) foreground close-up passes
  rotating across face/upper body, mid-section, and kicking feet before sweeping
  cleanly off-screen with smooth alpha fade, protected by near-plane safe depth
  bounds (`closeupNearestTz`) and portrait/high-FOV safe exits; and upgraded
  lower-body weight shifts, hip sway/tilt/twist, and alternating knee/ankle
  articulation across all 16 dances so no routine looks glued to the floor while
  remaining cleanly floor-grounded with zero leg crossing at Wild energy and
  zero per-frame allocations.

- **Visualizer 3D Overlays grounded foot physics, calibrated dance tempo, clean silhouettes & solid skinned limbs (v0.2.38):**
  Added per-performer post-FK floor grounding (`groundRig`) across single and
  multi-performer (`g1:`/`g2:`/`g3:`) rigs with unprefixed child-bone
  inheritance and zero per-frame allocations (`0` bytes over 400,000 poses) so
  every dancer's standing foot stays locked to the floor plane (0 sinking, 0
  hovering -- with controlled hops only during Jumpstyle/drop jumps);
  recalibrated all 16 routines to natural human tempo with 4-beat kick cycles,
  2-beat rhythmic steps, and silky ease-in-out kick/snap curves bringing peak
  limb velocity from `5.68` down to `<= 2.21` radii/beat; eliminated torso
  clipping in Floss, leg crossing in Charleston, behind-the-back arms in
  Can-Can / Robot / Disco Point, and excessive lateral lean in Side-Kick Flare;
  and set `MODEL3D_SKIN_MORPH_SCALE = 0` with uniform scale on actively dancing
  skinned dancers so limbs stay 100% crisp and anatomical while static rig mode
  and unskinned forms still morph and squash at full strength.

- **Visualizer 3D Overlays graceful rig choreography, duo/trio prefixes, morph damping & clearer labels + Now Playing custom Wikipedia article overrides (Discussion #8) (v0.2.37):**
  Added `g1:`/`g2:`/`g3:` (up to 2-digit) colon and underscore performer prefix
  support so multi-person custom `.glb` models dance distinct routines
  simultaneously; damped vertex morph distortion (`u_morph_scale = 0.15`) on
  actively dancing skinned models so limbs stay crisp and anatomical while
  static rig mode and unskinned forms keep full morph strength; upgraded all 16
  humanoid dance routines with deliberate beat-synced groove holds, grounded
  weight shift, full shoulder/neck/hand/foot articulation, gaze stabilization,
  anatomical per-joint limits, 35ms/140ms audio impulse smoothing, and
  choreography-preserving drop/build accents (0 bytes per-frame heap
  allocation); renamed `My 3D Models (0)` to `Saved (0)` and displayed the live
  folder model count directly on `My 3D Folder (N)`. Added a subtle `...` menu
  on the Now Playing Wikipedia card plus `Change Wikipedia article...` in Now
  Playing Options (when Wikipedia summary is enabled and media is playing) to
  paste an English Wikipedia URL or exact page title to pin the right article
  for that artist/media topic or reset to automatic, saved persistently in
  profile settings and included in backups.

- **Waveform seekbar drag-to-end stability & stutter fix (Issue #6) & Visualizer 3D Overlays My 3D Folder full shuffle, count, and scrollable list (v0.2.36):**
  Clamped interactive waveform/seekbar clicks and drags 1 second short of the
  end (10% on clips under 10s) across the bottom player bar waveform, Now
  Playing wide waveform, and plain range slider; previewed smoothly during drag
  with one clean seek on release (eliminating the ~0.5s record-skip stutter);
  and held natural `ended` events firing mid-drag so scrubbing near the end
  never falls off the cliff into the next file. Raised local `My 3D Folder`
  capacity to 500 models / 1 MB manifest, included every folder model in
  Free-Flow shuffle instead of slicing off the first 24 while keeping online
  sources polite at 24 each, displayed all folder models in the scrollable
  results list (even in short windows), showed the live folder model count
  under the source pills, and clarified the `My 3D Models (0)` tooltip.

- **Audiobook Resume/Bookmark button stability, Rename Playlist cursor fix & single-folder Local Media rescan thumbnail stability (v0.2.35):**
  Moved the conditional **Resume** button to the right of **+ Bookmark** and
  bookmark chips on the Computer audiobook detail page with a `startBook` guard
  so clicking **Play** never transiently flashes **Resume** while loading; fixed
  `.chip`-styled text inputs (including the Rename Playlist dialog input and 4
  sibling text fields) inheriting `cursor: pointer`, setting `cursor: text` on
  enabled chip text fields and `cursor: default` on disabled chips while
  preserving `cursor: pointer` on chip buttons, selects, checkboxes, and radios;
  and scoped artwork cache invalidation and in-place card/panel updates across
  Folders, Albums, Movies, open folder pages, and the docked Music panel so
  rescanning one folder refreshes only that folder's (and its ancestors')
  thumbnails without reloading or flashing untouched audio folder cards.

- **Library IPTV & playlist detail panel cleanup (Issue #6) (v0.2.34):**
  Replaced fake-clickable `.chip` tags in the right-hand detail panel with
  compact, non-interactive `.detail-tag` labels (`cursor: default`, no hover
  button glow, clean multi-line wrapping, verified contrast, and `forced-colors`
  support); deduplicated tags case-insensitively and omitted any tag already
  shown in the detail header (playlist/source badge, country, language, year,
  license, or content rating); and omitted empty or redundant descriptions that
  only repeat the source/playlist badge, verbatim title, or separated tag list
  (eliminating duplicate `"Entertainment"` lines on IPTV/playlist channels while
  preserving real descriptions and Computer file info), with tightened
  `.detail-description` margin/wrapping and `__contentHidden` defense-in-depth.

- **Computer -> Videos split-folder single-files panel height fix (Issue #6) & 3D Overlays 16 selectable rig dances, Hardstyle Mix & multi-dancer choreography (v0.2.33):**
  Fixed enlarging the floating video dock inflating the top subfolder grid's
  `padding-bottom` and pushing or shrinking the single-files panel below it so
  both panes keep a steady split height across Off / Small / Large video sizes
  while preserving bottom scroll clearance inside the files list; expanded
  **3D Overlays -> Rig motion** with 16 directly selectable dances plus
  **Live Mix (all 16)** and **Hardstyle Mix (8)** (with `Shuffle` picking
  active dances without freezing into `Static`); and added independent
  multi-dancer choreography across multi-copy formations (`Twin Orbit`,
  `Dancing Trio`, `Squadron Fly-By`, `Kaleido Ring`, `Meteor Rain`) and
  2-person custom `.glb` models using `p1_*`/`p2_*`, `dancer1_*`/`dancer2_*`,
  or `char1_*`/`char2_*` bone prefixes with anatomical knee caps and zero-GC
  per-frame rig evaluation.

- **Now Playing custom station artwork & logos rounded corners, plus Tuner Web bookmarks & Library Favorites/History custom station pictures (v0.2.32):**
  Flex-centered `.np-art` and applied crisp rounded corners
  (`border-radius: clamp(10px, 1.6cqmin, 22px)`) and a soft `drop-shadow`
  directly to custom station pictures and station logos (removing the 9% inset
  padding halo), with automatic natural aspect scaling
  (`data-aspect="wide" | "tall"`) so small or non-square images still fill the
  hero slot cleanly with rounded corners on all four corners and zero cropping;
  and updated Tuner Web bookmarks and Library Favorites/History so non-square
  custom station pictures hug their natural aspect ratio with rounded corners
  and no letterbox bars.

- **Visualizer Fullscreen & VJ Stage Controls, Track Toast, Shows, The Conductor, 3D Rigging & Local Folder, and Beat Reactor Audit + Music Controls (v0.2.31):**
  Added clean Fullscreen (`F`, double-click), beat/downbeat-quantized VJ
  shortcuts (`N`/`P`/`C`/`O`/`X`/`M`/`H`/`S`/`?` + `T` Tap Tempo / `B` Beat 1),
  **Hold** (`H`), **Cheat Sheet** (`?`), and high-res PNG **Snapshot** (`S`)
  export compositing 3D blend modes cleanly; a beat-aware, contrast-verified
  **In-Scene Track Toast** on track, station, radio ICY, and Browser audio
  changes; 5 built-in **Shows** (`Chill Ambient`, `Club Wild`, `Retro VJ`,
  `3D Showcase`, `Pure Psychedelic`), up to 24 custom Shows, `OME-SHOW-1:`
  share codes, multi-select **Show Shuffle**, **Source Auto-Pick**, and
  **Per-Song Signature Look**; **The Conductor** (`Off` / `Subtle` / `Full`)
  build-up/drop choreography with combined photosensitivity flash guard plus
  **Frame-Diff Neon**, **Silhouette Mask**, **Channel Surf TV Static**, and
  downbeat-locked **Bar-Locked Clip Loops**; WebGL1-safe 32-bone GPU skinning
  for **3D Overlays** with multi-move beat-synced dance routines, bundled rigged
  **`Built-in`** models (`Cyber Beat-Bot`, `Synth Beat-Skull`), non-obtrusive
  **Scale** (`35-120%`, default `75%`), **Placement** (`Lower Stage` default,
  Corners, Perimeter, Center), and **Blend** (`Screen` default, Lighten, Normal)
  stage controls, and read-only token-authenticated local **`My 3D Folder`**
  loading (`/api/v1/models3d/*`); plus 3-way **Beat Reactor & Visualizer**
  hardening (Pre-EQ default tap with Pre/Post-EQ toggle, Browser loopback
  unsmoothed float FFT & stale-packet recovery, low-volume byte spectrum
  compensation, fixed GPU/canvas overlay energy drive, unified musical
  transport with 15 FPS crossing latches and credible downbeat lock, single
  drop ownership, strict flash-budget enforcement, clean ICY/Browser/gapless
  track boundaries) and direct **Beat & Music Controls** (Tap Tempo, `/2`,
  `x2`, Beat 1, Auto, Reactivity `50%-150%` pre-limiter, Energy Lock,
  Bluetooth Audio Offset + `outputLatency`, and live telemetry).

- **Stream URL quick-play & primary delete, folder breadcrumbs, `"Try next"` accuracy & HLS VOD subtitles (v0.2.30):**
  Added a **`Play`** button on every backup address row in the Library detail
  **Stream address...** editor so you can test or play any backup stream URL
  directly (including unsaved valid edits) without reordering saved streams or
  falling back to Main, with live **`Playing now`** badge support; added a
  one-click **`Remove`** button beside **`Main address`** that deletes the
  primary stream URL and automatically promotes the first non-empty backup into
  Main (or clears Main cleanly when no backups remain) while keeping
  **`Restore original`** available before saving; fixed Computer tab folder
  breadcrumb pills wrapping onto 2-3 lines and clipping into bottom button
  padding on long folder names by rendering single-line truncated pills (`24ch`
  parent crumbs, `36ch` current folder) with full path/name hover tooltips and
  defensive `grid-template-columns: minmax(0, 1fr)` on `.computer-card-body`;
  hid **"Try next"** whenever no active mode or list has a distinct next
  playable item and fixed Library `tryNext()` so it never loops onto the same
  broken item; and fixed online HLS VOD WebVTT subtitles (re-entrancy guard,
  `hls.subtitleDisplay = true`, ISO/language/SDH track matching, stale
  prior-stream `TextTrack` suppression, `SUBTITLE_TRACK_LOADED`, and raised
  `MAX_CHILDREN_PER_ROOT` / `MAX_REGISTRATIONS` limits for long movies).

- **Computer subtitle reliability & My Playlists default cover artwork (v0.2.29):**
  Fixed embedded MKV/MP4 subtitle conversion failing and auto-deselecting back
  to `Off` when subtitle streams contain legacy non-UTF-8 bytes (such as
  Windows-1252, CP1251, or CP1250), ASS leading `\N` or double `\N\N` blank
  lines, or late non-fatal container errors by adding strict-first conversion
  with permissive charset/error fallback, line-level legacy decoding, WebVTT
  cue blank-line normalization, and path-redacted failure logging; disabled
  `hls.js` native text-track/caption controllers for converted Computer HLS
  video (`HEVC >>> H.264`) so external `<track>` subtitles stay active; and
  guarded `<track>` attachment against spurious `video.textTracks` `change`
  events and stale caption tracks from prior online streams. Added a **`Cover`**
  button (click to pick an image or drag-and-drop an image file) and contextual
  **`Clear cover`** action right beside `Rename` in **My Playlists** so an
  entire playlist can share one default cover image -- stored in scoped
  `station-images/` storage (`playlist-cover:<playlistId>`) with automatic
  priority (`individual custom image > M3U tvg-logo > playlist default cover >
  initials`), live refresh across Library, Favorites, Player Bar, Now Playing,
  Tuner, and Visualizer, and automatic cleanup on playlist removal.

- **`Prepare library` step pills, EQ `Filter slope` state, offline thumbnails & live drive detection, and UI polish (v0.2.28):**
  Fixed the WebView2/Chromium `SVGElement` `hidden` attribute bug via
  `setHiddenAttr` and added green completion pills with checkmarks in Settings ->
  Prepare library as each phase finishes (**`FFmpeg installed`**, **`Folders
  scanned`**, **`Artwork cached`**, and **`Waveforms built`**) alongside the
  active step indicator pill. Gated the bright accent highlight on
  `[data-eq-slope-group][data-pass-active="true"]` so EQ `Filter slope` buttons
  (`12 dB` / `24 dB` / `Brickwall`) stay muted and neutral when neither
  High-Pass nor Low-Pass is engaged, lighting up gold as soon as either cutoff
  handle is dragged in while remaining clickable to pre-select beforehand.
  Expanded offline cached thumbnail lookup in `ComputerArt._offline()` across
  `(large, folder_scope)` -> `(large, False)` -> `(False, True)` ->
  `(False, False)` plus sidecar `large -> small` fallback, dropped volatile
  per-rescan `art_ver` from default offline sidecar pointer keys (with legacy
  fallback), persisted no-FFmpeg sidecar caches/pointers, updated
  `ComputerPrecache._art_is_cached()` to repair missing offline sidecar pointers
  on re-run, and added lightweight periodic (`8s` when visible & idle) plus
  window `focus`/`visibilitychange` availability refreshes on the Computer tab
  so unplugging or replugging an external drive updates live. Restored rounded
  corners (`var(--radius-sm)`) on Library personal-view station image cards,
  updated `.detail-thumb.is-station-image` to hug its natural aspect ratio for
  clean `var(--radius)` rounding, and updated `.computer-folder-path` in the
  Folders pop-up from monospace to `inherit` (UI sans-serif).

- **In-app update persistence, Now Playing LED Loudness indicator & offline folder relink discoverability (v0.2.27):**
  `Restart & install` now awaits `flushProfileHandoff()` before calling
  `/api/v1/updates/apply` so recent EQ and settings changes (including
  Brickwall `48 dB/oct` filter slope) flush to `profile-preferences.json`, and
  `finish_process_shutdown()` gracefully closes the main `pywebview` window
  (`window.destroy()` with a `3.5s` failsafe fallback) so Chromium/WebView2
  cleanly commits `localStorage` to `webview2_data` before exiting and swapping
  binaries. The Now Playing LED meter adds matching top/bottom illuminated
  accent rails and a **`LOUDNESS`** pill whenever Loudness is engaged (manual
  toggle or Night schedule), while **`MUTED`** always takes priority and
  overrides it. In the Computer tab, the `Folders` button highlights missing or
  moved folders (`Folders (N offline)` / `Folders (total, N offline)`) with a
  warning dot and tooltip, and the **`Locate...`** button inside `Folders` uses
  primary styling with a tooltip explaining that pointing a moved folder to its
  new path preserves cached artwork, waveforms, bookmarks, notes, and resume
  positions.

- **EQ Suspended debounce, streamlined Quick EQ Menu, single-bar Tuner, Audiobook header & Prepare library progress (v0.2.26):**
  Added a `1200ms` grace-period debounce on transient `AudioContext` `suspended`
  states (both native and Browser tab) so track transitions, pausing, and
  `resume()` handoffs never flash the EQ button red while genuine hard
  `'unavailable'`/`'error'` states still surface immediately. Streamlined the
  bottom-bar Quick EQ Preset Menu by removing the redundant bottom footer and
  duplicate `Flat` row and moving **`Flat`** into the top-right header pill
  (disabled and marked active when already flat, one click away even in
  custom-only mode). Consolidated Tuner transport controls (`Shuffle`, `Prev`,
  `Next`, and Browser) into the primary top bar beside `[...]` so no empty
  second bar appears without a receiver status message. Streamlined the
  Audiobook header by hiding `Resume <time>` while playing, placing it beside
  `+ Bookmark` when stopped with saved progress, replacing `Play from start`
  text with a compact Play icon button, and renaming `Maps & Art` to **`Media`**
  (`Media (N)`) across Audiobook, Now Playing, and Book Reader. Upgraded
  Settings -> Prepare library with live folder counts, safe folder display
  names, scanned item totals, tag-reading counts, step pills (`Step 1/3` to
  `3/3`), and a live **`FFmpeg installed`** checkmark badge.

- **Windows self-updater fix, Quick EQ Preset Menu, Audiobook Notes Clear & Live TV dock polish (v0.2.25):**
  Fixed the 1-click **Restart & Install** self-updater on Windows by replacing
  mutually exclusive `CREATE_NO_WINDOW | DETACHED_PROCESS` with
  `CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP`, scrubbing PyInstaller
  `--onefile` environment variables (`_MEI*`, `_PYI_*`, `PYINSTALLER_*`) before
  relaunch, waiting for child/parent/file-lock exit before swapping, writing
  UTF-8 BOM `.ps1` scripts for non-ASCII path safety, logging swap failures to
  `.update-error.log`, and cleaning up stale `.new` files on startup (download
  v0.2.25 once manually from v0.2.23/v0.2.24; 1-click Restart & Install works
  end-to-end from v0.2.25 onward). Added a compact bottom-bar Quick EQ Preset
  chevron menu beside the EQ button (active checkmark, quick bypass/flat
  controls, instant switching) plus a persisted **Hide built-in presets** toggle
  in both the EQ dialog and quick menu. Fixed Audiobook Notes **Clear** to clear
  and save the note, show `Cleared.`, refocus the textarea, and keep the dialog
  open. Made the Live TV video-dock Commercial button hover/focus-only (staying
  visible while ducking is active) and hid the duplicate greyed-out native
  `<video>` fullscreen button.

- **Live Browser seekbar, Brickwall EQ slopes, Shuffle scope & Visualizer overhaul (v0.2.24):**
  The bottom player bar seekbar, elapsed time, and duration now connect directly
  to Browser-tab playback (YouTube, Vimeo, SoundCloud, Tubi, and HTML5
  `<video>`/`<audio>`) with smooth live scrubbing, arrow-key seeking, cross-tab
  polling, and automatic `LIVE` badges. The Equalizer adds a Filter slope
  selector (`12 dB`, `24 dB`, `Brickwall` 48 dB/oct) backed by 4 cascaded
  8th-order Butterworth stages (plotted live on the graph, saved with custom
  presets and station EQ, and synced to the Browser tab), plus drag-outside
  modal safety, disabled styling for no-op EQ buttons, suppressed Edge autofill
  popups on the main WebView2, and readable `<option disabled>` text across
  themes. Shuffle scope is now visible at a glance via active Computer/Favorites
  button highlights, a compact player-bar scope badge and rich tooltips, and
  live Now Playing shuffle labels. Visualizer Settings fixes Clip Scenes and 3D
  Overlays `Play`/`Next` (skipping stuck loads, clearing retry backoffs, live
  status, PeerTube progressive MP4 fallback, Wikimedia 3D `?utm_source` URLs,
  local `.glb`/`.stl` re-open after Hide, live 3D Brightness dimming, hidden
  panel when photosensitivity is declined, and Picture Quality / external sync),
  adds **`2 bars`** and **`4 bars`** cadences across every bar selector with
  scaled dwell floors and 2-bar phrase snapping, and adds a dedicated
  **`Change overlays`** bar dropdown (`With the scene`, `Every 2, 4, 8, 16, 32
  bars`).

- **1-click in-app self-updater, draggable EQ HPF/LPF filters & Computer/Now Playing polish (v0.2.23):**
  **Settings -> About -> Check for updates** now detects both single-file EXE
  (`WorldMediaWindows.exe`) and portable ZIP installs, downloads directly from
  official GitHub Releases over HTTPS with live progress and Cancel, verifies
  `SHA256SUMS.txt` plus PE/ZIP safety checks, and performs an atomic
  `.bak`-protected swap + auto-relaunch while leaving `WorldMediaWindows-data/`
  untouched. The Equalizer graph adds left (`20-600 Hz` High-Pass) and right
  (`1-20 kHz` Low-Pass) draggable vertical cutoff handles with gold top thumbs,
  shaded cut regions, and live frequency pills backed by exact 2nd-order
  Butterworth Web Audio biquad filters (synced to Browser-tab EQ, bit-transparent
  when Off or bypassed, with keyboard/wheel/double-click reset and preset/station
  saving). Computer music artwork now uses a 2,000-entry persistent reusable
  object-URL cache with synchronous cached paint and preserved main-screen and
  right-rail DOM cards (zero flicker), Now Playing `.np-info` scrolls cleanly so
  `Stream Details` never overflows on Large video, and
  `test_oldest_used_trim_and_protect_open_file` is stabilized against NTFS
  same-millisecond mtime ties.

- **Glitch-free bottom bar & full-width waveform on track switches (v0.2.22):**
  Switching between finite/on-demand tracks (`<` / `>`, Computer files,
  audiobooks, podcasts, and videos) now keeps `.np-wide-waveform` visible and
  `#app[data-wide-waveform="true"]` steady instead of collapsing for 50-300 ms
  and popping the mini seekbar back into the bottom player bar, and a CSS
  specificity fix in `src/styles/wide-waveform.css` prevents spurious
  `data-fit` jumps during re-measurement while live Radio/TV streams and stop
  still hide the wide waveform immediately.

- **Live codec badge, 5x-10x faster audio track switching, `Prepare library` & waveform/Tuner fixes (v0.2.21):**
  Now Playing displays an animated theme-tinted codec pill (`DTS >>> AAC`,
  `AC-3 >>> AAC`, `HEVC >>> H.264`, `ALAC >>> FLAC`) with pulsing chevrons
  that pause with playback and honor reduced motion. Chapter hover cards portal
  to `document.body` cleanly above `#video-dock` while the full-width seekbar
  stays 100% steady full-width when video opens or resizes. Local MKV/video
  audio track switching is 5x-10x faster (~0.6-0.8 s on watched/buffered
  segments) via an LRU `ffprobe` cache, zero-copy hardlinked donor TS remuxing
  (`-c:v copy` + audio-only AAC), immediate first-segment publish, and
  `-preset superfast` for software `libx264`. **Settings -> Storage** adds a
  one-touch **Prepare library** button to install FFmpeg (if needed), scan
  saved Computer folders, and gently pre-cache artwork thumbnails and waveforms
  in the background (with live progress, O(1) cache skip, offline-drive skip,
  `Save caches` guard, and instant Cancel), and Tuner no longer flashes
  incoming radio artwork inside the outgoing video box when switching from
  local video to Web Radio.

- **Full-width waveform, chapter hover card, targeted rescans & rounded artwork (v0.2.20):**
  Turn on **Full-width waveform** in **Now Playing -> Options** for a docked
  high-resolution (up to 360 bars) seekbar that hides automatically on live
  Radio/TV streams, hides the duplicate mini waveform in the player bar, and
  works even when the player bar is collapsed. Hovering either waveform reveals
  a floating **Chapter Hover Card** with diamond/tick markers and gentle
  snapping for audiobooks, chaptered MKVs, and podcasts (plus an opt-in **Show
  Surprise me** toggle, OFF by default). Computer **Rescan** is now
  context-aware (`Rescan folder`, `Rescan audiobooks`, `Rescan videos`, `Rescan
  music`, or `Rescan all`) with per-folder **Rescan** buttons and five
  unexpected full-rescan fixes, and non-square covers/posters keep uniform
  rounded corners with zero cropping across Now Playing, Tuner, the player bar,
  Computer, and Library.

- **Dynamic online playlists & player/library polish (v0.2.19):** Paste GitHub
  `/blob/`, `/raw/`, or Gist playlist links into **Library -> My Playlists -> Add
  link** to save auto-refreshing M3U/PLS/XSPF subscriptions (`On launch`, `Every
  6h`, `Daily`, or `Manual`) with smart in-place matching across rotating tokens
  (such as `?jwt=...`) that keeps saved **Favorites** intact. Subtitles and Audio
  track popovers sit cleanly 8 px above the player bar with numbered, divided
  audio rows; long player-bar status text auto-scrolls with hover tooltips;
  single-book Audiobook folders open chapters directly; the duplicate Music
  `Shuffle all` button is removed; and Now Playing explains `"Playing a converted
  copy"`.

- **Faster backup-stream failover & player polish (v0.2.18):** User backup streams
  launch in a staggered parallel race (3 s head start, up to 3 concurrent attempts,
  8 s post-connect stall handover), the **Picture** button shows a live
  `Default` / `Active` readout and accent highlight like **EQ**, and player bar
  buttons and hovered cards/pinned tiles no longer shrink on press (eliminating the
  1-2 px dead click rim).

- **Visualizer Clip Scenes (VJ mode):** `Scenes | Clips | Mix | Blend` mixes
  real video clips from public archives (and optionally your Computer library)
  with the scenes, using 8 blend modes, 6 looks, 3 framings and `My Clips`.
- **Visualizer 3D Overlays:** native WebGL with no external runtime
  dependencies; 11 GPU looks, 17 tempo-driven motions (including multi-dancer
  formations and fly-bys) and 6 audio-reactive morphs. Regular overlays gain
  Cinematic Motion and a sub-bass thump.
- **Faster, persistent caches:** Computer folder and album covers are cached on
  disk (and still show while a drive is not connected), online artwork keeps
  4,096 entries for 7 days, and local track waveforms survive restarts.
- **Playback polish:** the Picture panel opens right beside the video, local
  videos open behind the dark loading veil at 16:9, and Now Playing is
  vertically centered beside the cover.

[Release notes](../RELEASE_NOTES_0.2.54.md) |
[Full release history (v0.2.54 to v0.1.2)](10-release-history.md) |
[Using the application](02-using-the-application.md)

## Pages

- [Installation and portable data](01-installation-and-portable-data.md) —
  packages, requirements, first launch, moving between drives, port settings.
- [Using the application](02-using-the-application.md) — Library, Favorites,
  My Playlists, Tuner, Computer, Now Playing, Browser, Settings, and Song log.
- [Sources and channels](03-sources-and-channels.md) — all ten public sources,
  pacing, caching, and provider boundaries.
- [Playback, EQ, downloads, and recording](04-playback-eq-downloads-recording.md) —
  waveform scrubber, LIVE capsule, Picture/Fit/Quality, ten-band EQ, downloads,
  and live recording.
- [Data, cache, and portability](05-data-cache-and-portability.md) — directory
  map, Browser profile, disposable cache policy, backups, and safe updates.
- [Troubleshooting](06-troubleshooting.md) — fixes for playback, catalog,
  Browser, Computer, and Visualizer issues.
- [Visualizer](09-visualizer.md) - 139 audio-reactive scenes, 59 effects,
  55 overlays, Clip Scenes, 3D Overlays, flash limiter, and processor budget.
- [Release history](10-release-history.md) - highlights for every release from
  v0.2.54 back to v0.1.2.
- [Developer and release guide](07-developer-and-release-guide.md) — repo
  layout, APIs, testing, packaging, and wiki publishing.
- [Architecture and runtime reference](08-architecture-and-runtime-reference.md) —
  native launcher, relays, security boundaries, and single-instance locking.

## What the screens mean

- **Library** is the accumulating, searchable catalog. It keeps collected item
  identities in memory for the session; only the number of mounted DOM cards is
  limited for performance.
- **Tuner** follows what's playing. The dial tunes **Radio**, **TV**,
  **Music**, **Videos**, **Audiobooks**, and **Web**, with **★ My favorites**
  on each band. Playing video appears above the list on any band.
- **Computer** browses music, films, shows and audiobooks in folders you add.
  Open songs beside the music tiles, browse picture tiles in **Folders**,
  star your files and pick up an audiobook where you stopped.
- **Now Playing** shows what is playing (including active Browser sessions).
  **Surprise me** picks from enabled sources with a **Play for** timer and
  works during Computer playback.
- **Visualizer** shows pictures that move with the sound of whatever is
  playing, including live Browser audio via WASAPI loopback.
- **Browser** embeds an isolated WebView2 web view with Pinned Shortcuts, a
  categorized Web Favorites Dashboard, **Scan page** link collector, and
  **Shield** tracker blocking.
- **About** explains the public sources, privacy model, licenses, and bundled
  runtime notices, and credits the code the Visualizer borrows.

## Screenshots and animated demos

All 57 pictures for v0.2.17, grouped by screen.

Hero and animated demos:

- [Hero: Visualizer 3D Overlays, Now Playing, Tuner, and Library](<../../screenshots/v0.2.17/hero-showcase.png>)
- [The Visualizer with 3D Overlays and overlays in motion](<../../screenshots/v0.2.17/demo-visualizer.gif>)
- [3D Overlays: multi-dancer formations and fly-bys](<../../screenshots/v0.2.17/demo-3d-overlays.gif>)
- [Clip Scenes in Blend mode](<../../screenshots/v0.2.17/demo-clip-blend.gif>)
- [The Tuner dial moving beside the station list, with tone knobs below](<../../screenshots/v0.2.17/demo-tuner.gif>)
- [Now Playing centered beside the cover, with the live sound meter](<../../screenshots/v0.2.17/demo-now-playing.gif>)
- [A short tour of the seven tabs](<../../screenshots/v0.2.17/demo-tour.gif>)

Core tabs and playback:

- [All Sources with uniform filters and waveform player bar](<../../screenshots/v0.2.17/library.png>)
- [Favorites with categories and a station's details](<../../screenshots/v0.2.17/favorites.png>)
- [My Playlists and Add link](<../../screenshots/v0.2.17/my-playlists.png>)
- [Song log](<../../screenshots/v0.2.17/song-log.png>)
- [Bottom player bar with audio waveform scrubber](<../../screenshots/v0.2.17/player-waveform.png>)
- [Equalizer](<../../screenshots/v0.2.17/equalizer.png>)
- [Video in the larger player](<../../screenshots/v0.2.17/video.png>)
- [Picture panel right beside the video, with Fit and Quality](<../../screenshots/v0.2.17/picture-panel.png>)
- [Browser tab - Pinned Shortcuts and Web Favorites Dashboard](<../../screenshots/v0.2.17/browser-home.png>)
- [Settings](<../../screenshots/v0.2.17/settings.png>)

Tuner:

- [Tuner with the radio dial, station list, and live capsule](<../../screenshots/v0.2.17/tuner.png>)
- [Tuner with a TV channel playing above the station list](<../../screenshots/v0.2.17/tuner-tv.png>)
- [Tuner on the Music band with the album stops](<../../screenshots/v0.2.17/tuner-music.png>)
- [Tuner on the Videos band with the film and episode stops](<../../screenshots/v0.2.17/tuner-videos.png>)
- [Tuner on the Web band with saved web stops](<../../screenshots/v0.2.17/tuner-web.png>)
- [Tuner with the Visualizer behind it](<../../screenshots/v0.2.17/tuner-visualizer.png>)

Computer:

- [Computer Albums with the songs panel open](<../../screenshots/v0.2.17/computer-albums.png>)
- [Computer Folders with picture tiles](<../../screenshots/v0.2.17/computer-folders.png>)
- [Computer Videos showing Movies with posters](<../../screenshots/v0.2.17/computer-videos.png>)
- [A film playing beside its details in Computer](<../../screenshots/v0.2.17/computer-film.png>)
- [Computer Audiobooks with a book and its chapters](<../../screenshots/v0.2.17/computer-audiobooks.png>)

Now Playing:

- [Now Playing](<../../screenshots/v0.2.17/now-playing.png>)
- [Now Playing with the large sound meter and its style picker](<../../screenshots/v0.2.17/now-playing-meter.png>)
- [Now Playing Options popover](<../../screenshots/v0.2.17/now-playing-options.png>)

Visualizer:

- [Visualizer settings panel: Effects](<../../screenshots/v0.2.17/visualizer-panel.png>)
- [Visualizer settings panel: Overlays](<../../screenshots/v0.2.17/visualizer-overlays.png>)
- [Visualizer settings panel: Clip Scenes](<../../screenshots/v0.2.17/visualizer-clips.png>)
- [Visualizer settings panel: 3D Overlays](<../../screenshots/v0.2.17/visualizer-3d-panel.png>)
- [3D Overlays: multi-dancer formation](<../../screenshots/v0.2.17/visualizer-3d-formations.jpg>)
- [3D Overlays: GPU looks](<../../screenshots/v0.2.17/visualizer-3d-looks.jpg>)
- [Visualizer: Black Hole](<../../screenshots/v0.2.17/visualizer-black-hole.jpg>)
- [Visualizer: Synthwave Grid](<../../screenshots/v0.2.17/visualizer-synthwave.jpg>)
- [Visualizer: Kleinian Group](<../../screenshots/v0.2.17/visualizer-kleinian.jpg>)
- [Visualizer: Hyperbolic Tiling](<../../screenshots/v0.2.17/visualizer-hyperbolic.jpg>)
- [Visualizer: Mandelbrot Deep with Stained Glass](<../../screenshots/v0.2.17/visualizer-stained-glass.jpg>)
- [Visualizer: Flow Field with Oil Paint](<../../screenshots/v0.2.17/visualizer-flow-field.jpg>)
- [Visualizer: Physarum](<../../screenshots/v0.2.17/visualizer-physarum.jpg>)
- [Visualizer: Aurora](<../../screenshots/v0.2.17/visualizer-aurora.jpg>)

Themes:

- [Theme: Midnight - Blue](<../../screenshots/v0.2.17/theme-midnight.png>)
- [Theme: Forest - Green](<../../screenshots/v0.2.17/theme-forest.png>)
- [Theme: Ember - Orange](<../../screenshots/v0.2.17/theme-ember.png>)
- [Theme: Amethyst - Violet](<../../screenshots/v0.2.17/theme-amethyst.png>)
- [Theme: Light](<../../screenshots/v0.2.17/theme-light.png>)

Pictures on the other wiki pages:

- [First launch and the portable layout](<../../screenshots/v0.2.17/wiki-install-first-launch.png>)
- [The ten public source directories](<../../screenshots/v0.2.17/wiki-sources-directory.png>)
- [Settings - Storage and caches](<../../screenshots/v0.2.17/wiki-storage-cache.png>)
- [FFmpeg, Storage, and diagnostics status](<../../screenshots/v0.2.17/wiki-diagnostics-status.png>)
- [About and Visualizer credits](<../../screenshots/v0.2.17/wiki-about-credits.png>)
- [Runtime architecture and the Visualizer layers](<../../screenshots/v0.2.17/wiki-runtime-architecture.png>)
- [v0.2.17 release collage](<../../screenshots/v0.2.17/wiki-release-v0217-collage.png>)

Screenshots show a point-in-time provider result. Counts, logos, stream
availability, and status labels are live data and will not necessarily match a
later launch.

## Important operational truths

- There is no application cap that stops a Library source at 300 or 6,000
  items. The Library keeps the complete session catalog; `300` is the maximum
  number of cards mounted in one render window. Use **Show earlier items** and
  the normal scroll sentinel to move through a larger session.
- All enabled sources are scheduled through a shared fair queue, with one
  provider lane per source by default and stricter policies for providers that
  request pacing. A rate-limited or failed source retains its cursor and retries;
  it is not falsely marked complete.
- Playing media deliberately receives network/CPU priority. Catalog and
  artwork work continues at a reduced background rate, and returns to normal
  when playback stops. This is why thumbnails can arrive more slowly while a
  stream is active.
- A live stream is always an upstream dependency. The app can rotate through
  known candidates and recover HLS/DASH sessions, but it cannot make an offline
  broadcaster reliable.
- Favorites, settings, EQ curves, job history, cache records, logs, downloads,
  and optional FFmpeg tools have different storage locations. See [Data,
  cache, and portability](05-data-cache-and-portability.md) before moving or
  cleaning an installation.

## Related repository documents

The wiki is the user-facing guide. The original engineering records remain
useful for implementation detail:

- [Provider endpoint and cache contract](../PROVIDERS.md)
- [Windows build guide](../BUILD_WINDOWS.md)
- [Repository file tree](../FILE_TREE.md)
- [Release checklist](../RELEASE_CHECKLIST.md)
