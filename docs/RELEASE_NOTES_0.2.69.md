# Open Media Explorer v0.2.69

Release date: 2026-12-17

## Highlights

### Export Media Pack Live Spinner & Progress Bar (Discussion #9)
- **Live busy indicator inside the locked Export dialog & Settings (`src/lib/packs.js`, `src/lib/settings.js`, `src/styles/base.css`):** Exporting large multi-playlist Media Packs now displays a bright, full-contrast rotating spinner, animated indeterminate progress bar (`role="progressbar"`), and live elapsed-seconds counter (`0s`, `1s`, `2s`, ...) directly in the Export modal footer (kept crisp outside the dimmed locked controls) as well as on the Settings Media Packs busy banner during Export, Import, and playlist loading - with deterministic timer cleanup and accessible `prefers-reduced-motion` static/striped styling.

### `Find in your playlists` Matcher for Backup Stream URLs (Discussion #9)
- **Embedded playlist search when adding backup streams (`src/modes/library/stream-addresses.js`, `src/styles/library.css`):** Generalized the fast **Find in your playlists** matcher from `Needs URL` placeholders so it is now available right inside the Favorites detail panel's **Stream address...** editor. Clicking **Add backup** (or toggling **Find in playlists**) opens the matcher pre-filled with the station's title (editable), filters out streams already present in Main or Backups, fills an empty backup row or appends a new one in one click (updating source badges and direct **Play** immediately, respecting the 5-backup limit), and searches 5,000+ channels in ~1.4-2.8 ms.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.69-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
