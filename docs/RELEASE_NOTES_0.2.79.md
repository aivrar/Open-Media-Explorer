# Open Media Explorer v0.2.79

Release date: 2026-12-19

## Highlights

### Hover-Only Computer Card Favorite Buttons (Issue #10)
- **Consistent hover-reveal for Computer card overlay controls (Issue #10 - `src/styles/computer.css`, `tests/computer-browser.test.js`):** Removed the `@media (any-pointer: coarse)` override that forced unstarred Favorite buttons to stay permanently visible on Windows machines reporting a touch or pen input alongside a mouse. Unstarred Favorite stars, Folder Rename buttons, and inactive card/row EQ controls now all hide at rest (`opacity: 0`, passing pointer input through cleanly) and fade in together on hover or keyboard focus (`:hover` / `:focus-within`), while already-favorited stars (`.is-fav`) and pinned/inherited EQ badges remain visible, and touch-only devices, Windows High Contrast (`forced-colors: active`), and `prefers-reduced-motion` stay properly supported.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.79-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
