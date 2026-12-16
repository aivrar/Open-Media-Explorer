# Open Media Explorer v0.2.65

Release date: 2026-12-16

## Highlights

### Media Pack Placeholder Channels - Zero-Token Sharing with Full Artwork & One-Click Playlist Matching (Discussion #9)
- **Token-free placeholder export & import:** When exporting a public Media Pack (with `Include stream links with access tokens` off by default), token-protected public-host Favorites (such as Plex `?X-Plex-Token=...` channels like `ONE Championship TV`) are no longer discarded. Instead, their secret URL is stripped completely (with a ZIP-wide guard ensuring zero credential bytes can ever leak), while their title, media type, custom name, category, manual order, and **bundled custom station artwork** are preserved as a clean `needs_url` placeholder. Unsafe schemes and local/LAN addresses remain strictly excluded, existing working favorites on the recipient's machine are never overwritten by placeholders, and unresolved placeholders round-trip safely through both Media Packs and full profile backups.
- **Red `Needs URL` cards in Favorites:** Imported placeholder channels show up right in their curated Favorites category with their custom artwork intact and a crisp red border + **`Needs URL`** badge (verified for contrast in both dark and light themes). Clicking, double-clicking, or pressing Enter/Space focuses the URL prompt instead of starting broken playback, and standard playlist exports (M3U/M3U8, PLS, XSPF, JSON, CSV) skip unresolved placeholders cleanly.
- **One-click `Find in your playlists` matcher & URL editor in the Library detail panel:** Selecting a red placeholder card opens a **Stream URL needed** panel in the right-hand detail view where you can either paste your own `http://` or `https://` URL or use the live **Find in your playlists** matcher (pre-filled with the channel's title, matching case/punctuation/resolution suffixes across all loaded playlists - verified at 5,000+ channels) and click **`Use URL`** to bind your own tokenized stream in one click. Saving a valid URL immediately clears the red highlight, keeps the curated artwork/category/order intact, and focuses **Play**.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.65-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
