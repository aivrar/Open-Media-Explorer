# Open Media Explorer v0.2.28

Release focused on **`Prepare library` completed step pills & SVG checkmark fix**, an **EQ `Filter slope` inactive visual state**, **offline cached thumbnails & live external drive unplug detection**, and **Library rounded artwork corners & Folders pop-up font polish**.

## Highlights

### `Prepare library` Completed Step Pills & Checkmark Fix
- **SVG checkmark rendering fix:** Fixed the WebView2/Chromium `SVGElement` `hidden` attribute bug (`setHiddenAttr`) so checkmark icons render crisply inside green pills.
- **Per-phase green completion pills:** Added green completion pills with checkmarks as each phase finishes (**`FFmpeg installed`**, **`Folders scanned`**, **`Artwork cached`**, and **`Waveforms built`**) alongside the active step indicator pill while running.

### EQ `Filter slope` Inactive Visual State
- **Pass-gated accent highlight:** Gated the bright accent highlight on `[data-eq-slope-group][data-pass-active="true"]` so `12 dB` / `24 dB` / `Brickwall` stay visually muted/neutral when neither High-Pass nor Low-Pass is engaged, lighting up gold as soon as either cutoff handle is dragged in (while remaining clickable to pre-select a slope beforehand).

### Offline Cached Thumbnails & External Drive Unplug Detection
- **Broader offline artwork fallback:** Added offline fallback lookup in `ComputerArt._offline()` across `(large, folder_scope)` -> `(large, False)` -> `(False, True)` -> `(False, False)` plus sidecar `large -> small` fallback so thumbnails pre-cached by `Prepare library` serve offline for Folders tiles and detail pages too.
- **Stable offline sidecar pointers:** Dropped volatile per-rescan `art_ver` from default offline sidecar pointer keys (with legacy fallback), persisted no-FFmpeg sidecar caches/pointers, and updated `ComputerPrecache._art_is_cached()` to repair missing offline sidecar pointers on re-run.
- **Dynamic external drive availability detection:** Added lightweight periodic (`8s` when visible & idle) plus window `focus`/`visibilitychange` availability refreshes on the Computer tab so unplugging or replugging an external drive updates dynamically in real time.

### Library Rounded Corners & Folders Pop-Up Font
- **Rounded station artwork corners:** Restored rounded corners (`var(--radius-sm)`) on Library personal-view station image cards (removing the `border-radius: 0` override) and updated `.detail-thumb.is-station-image` to hug its natural aspect ratio so `border-radius: var(--radius)` rounds the visible artwork corners cleanly.
- **Consistent Folders pop-up typography:** Updated `.computer-folder-path` in the Folders pop-up from monospace (`var(--font-mono)`) to `inherit` to match the crisp UI sans-serif font.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.28-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
