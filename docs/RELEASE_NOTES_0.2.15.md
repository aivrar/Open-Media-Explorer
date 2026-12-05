# Open Media Explorer v0.2.15

Release focused on **flash-free IPTV transitions** and a fixed, unified **Computer search** with cross-view jump shortcuts.

## Highlights

### IPTV - Flash-Free Transitions with Steady-Frame Confirmation (Issue #6)
- **Steady-frame confirmation:** Remote/live video starts and mid-playback HLS/DASH recoveries now confirm steady advancing video frames (3+ frames, at least 0.25 s of forward `mediaTime`, and 300 ms of wall time, restarting the window on backwards steps or live-edge seeks) before lifting the switching veil, and block reveal while `hls.js` recovery is in flight.
- **Unchanged fast paths:** Local Computer videos, user-paused starts, and streams already confirmed by backup failover still lift immediately without extra delay.

### Computer - Folders Search Fixed and Unified Cross-View Search (Issue #6)
- **Folders search fixed:** The docked Music `Folders` grid no longer ignores search input. `Folders`, `Albums`, `Artists`, and `Genres` now all use one fast cached search pass, showing tiles whose name matches or that contain matching songs, with parent-path labels on folder search results and live in-place updates across multi-root 24k+ song libraries.
- **Also in: jump pills:** Clickable `Also in:` pills (Artists, Albums, Folders, Songs, Genres) below the search bar jump straight to matches in other views while keeping your search query.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.15-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
