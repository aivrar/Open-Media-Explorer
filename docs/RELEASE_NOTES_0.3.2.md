# Open Media Explorer v0.3.2

**Release date:** 2026-12-28

v0.3.2 is a comprehensive **full-app v0.3.x stability, visual-polish, and hardening release** resulting from an end-to-end shakeout across frontend runtime state, layout & visual shaders, accessibility, native Windows hosting, FFmpeg/MPV lifecycles, updater/backup safety, and portable packaging.

---

## Highlights

### Visual, Layout & Accessibility Polish
- **Now Playing Art FX (`Dynamic` bleed) overhaul:** Fixed unfeathered neon scanlines and wide bars painting across track title/subtitle text, clamped edge bleed outward so it no longer chews notches into cover art, applied a rounded-rectangle SDF mask matching the cover border radius, preserved `.is-logo` tile backing, derived calm bleed colors from artwork edge pixels (attenuated on Light theme), elevated `.np-info` cleanly above the effect canvas, and scoped cyan/magenta glitch aberration strictly to glitch/CRT effects.
- **Edit Layout on Tuner:** Fixed `Edit Layout` grid row offsets in `tuner.css` so Tuner's top bar and bottom player bar stay cleanly positioned instead of overlapping the layout toolbar and dial.
- **Player Bar Wide Waveform responsiveness:** `player-bar-fit.js` now observes `#app[data-wide-waveform]` so toggling Wide Waveform in Now Playing immediately re-measures controls on mid-width windows (`900–1150px`) without stacking or clipping.
- **Book Reader hardening:** Fixed bottom player clearance (`--player-h`), corrected z-index layering below `#eq-overlay` and top modals, added Tab/Shift+Tab focus containment, fixed `Escape` handling with the companion selector, and replaced low-contrast hardcoded active page text on Light theme with `var(--accent-contrast)`.
- **Preset-aware Guided Tour & keyboard shortcuts:** Guided Tour now adapts dynamically to active top-bar tabs across all v0.3.x presets, Library now supports `/` to focus search, global `C` subtitles shortcut respects modals and Visualizer Clips (`C`) while cycling MPV subtitles, Visualizer VJ shortcuts respect `<dialog open>` and Edit Layout popovers, and Light-theme contrast fixes were applied to system-light Tuner frequency readouts and MPV Commercial Break buttons.

### Frontend Runtime & State Hardening
- **Profile Reset & settings persistence:** Serialized **Reset profile** with pending Computer favorites reads/writes and favorite restorations using a reset generation guard so late responses can never resurrect deleted Computer favorites or metadata; `saveSettings()` now rolls back primary settings cleanly if the secondary extra-settings write fails (`QuotaExceededError`).
- **Cold-start local drops & Film Showcase editing:** Cold-start drag-and-drop onto `+ New playlist`, Favorites, and local playlists now awaits `ensureComputerLibrary()` before resolving canonical catalog IDs; background library scans now preserve an open **Movies → Edit info** form and unsaved drafts; unlocking Computer after a global media drop always renders the restored dropped playlist cleanly.
- **Tuner, Library & fullscreen wheel reliability:** Fixed `ReferenceError: refreshList is not defined` on Computer Lock in Tuner and stale Favorites remaining on the Radio dial after preset switches; Favorites playback queues now honor displayed `A–Z` ordering; async Library playlist imports cancel UI mutations on teardown while still completing durable favorite migrations and cover cleanup; category rename closes cleanly when switching selections; locked Computer favorites no longer inflate category counts; discrete fullscreen mouse-wheel notches normalize cleanly without dropping line-mode notches or reversing mid-touchpad gesture; Now Playing deduplicates category readouts and serializes local starring with `withComputerStars`.

### Backend, Native Host, Updater & Build Safety
- **Interrupted portable build recovery (`build_windows.py`):** Portable builds now recover preserved user data from `.previous` / `.staging` after an interrupted swap rather than deleting runtime data on the next build.
- **Recording & FFmpeg toolchain protection:** Disk-full (`ENOSPC`) errors during recording finalization/recovery no longer delete the only remaining working recording; active recordings, media conversions, and active HLS playback sessions now hold continuous FFmpeg consumer leases (preventing managed FFmpeg removal while in use, with clean handoff and shutdown revocation).
- **Updater & rollback reliability:** Added per-run generation isolation so cancelling and restarting an update cannot create competing workers; `http.client.IncompleteRead` and ZIP extraction failures now cleanly exit to a retryable terminal state; SemVer comparison now recognizes stable releases as newer than matching prereleases (`v0.3.2` > `0.3.2-rc.1`); incomplete rollback backups are preserved across both portable and single-EXE modes instead of being discarded on retry.
- **MPV shutdown & native fullscreen:** MPV shutdown now permanently seals the host/player immediately before waiting on locks, honors its bounded deadline, interrupts IPC cleanly, terminates racing launches, and leaves time for FFmpeg recording finalization; native fullscreen clears `MinimumSize` so windows fit smaller secondary displays and keeps failed fullscreen restores retryable.
- **Backup, Catalog & Media Packs:** Private profile backups preserve valid opaque preference keys from newer app versions instead of dropping the whole extra-settings file; RSS feeds with unknown character encodings map to `FEED_XML_INVALID` with cached fallback; catalog HTTPS fetches enforce their total deadline across TCP connect, TLS handshake, and body reads; invalid media-registration field types return HTTP 400; and failed media pack imports roll back all newly saved station images cleanly.

---

## Downloads
- **Single-file EXE (recommended):** `WorldMediaWindows.exe`
- **Fast-launch Portable ZIP:** `WorldMediaWindows-0.3.2-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
