# Open Media Explorer v0.2.84

Release date: 2026-12-20

## Highlights

### Single Clean Progress Bar for Media Pack Export (Issue #10)
- **Removed duplicate background progress bar during Media Pack export (Issue #10 - `src/lib/packs.js`, `src/lib/settings.js`, `src/styles/base.css`, `tests/packs.test.js`):** Exporting a Media Pack now displays its spinner, elapsed timer, and progress bar exclusively inside the open **Export media pack** modal instead of simultaneously showing a duplicate spinner and progress bar on the underlying Settings page behind the modal backdrop.
- **Hardened modal/settings handoff, errors, and focus:** Preserved Settings-page progress bars for non-modal operations (**Loading playlists...** and **Importing media pack...**), avoided duplicate error banners behind the open modal while highlighting and focusing the offending validation field, cleanly transferred progress to Settings if the modal closes programmatically mid-export (without flashing busy on normal close-before-success), and prevented stale progress on detach or teardown.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.84-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
