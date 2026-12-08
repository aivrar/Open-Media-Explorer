# Open Media Explorer v0.2.34

Maintenance release focused on **Library IPTV & playlist detail panel cleanup (Issue #6)**, replacing fake-clickable tag chips with compact non-interactive labels and removing redundant tags and descriptions.

## Highlights

### Library IPTV & Playlist Detail Panel Cleanup (Issue #6)
- **Compact, non-interactive tag labels (`src/modes/library/detail.js`, `src/styles/library.css`):** Replaced fake-clickable `.chip` tags in the right-hand detail panel with compact, non-interactive `.detail-tag` labels (`cursor: default`, no hover button glow, clean multi-line wrapping, verified contrast, and `forced-colors` support).
- **Case-insensitive tag deduplication:** Deduplicated tags case-insensitively and omitted any tag that already appears in the detail header (playlist/source badge, country, language, year, license, or content rating).
- **No duplicate or empty descriptions:** Omitted empty descriptions and redundant descriptions that only repeat the source/playlist badge, verbatim title, or separated tag list (eliminating duplicate `"Entertainment"` lines on IPTV/playlist channels while preserving real descriptions and Computer file info), tightened `.detail-description` margin and wrapping (`margin: 0; overflow-wrap: anywhere;`), and added `__contentHidden` defense-in-depth.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.34-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
