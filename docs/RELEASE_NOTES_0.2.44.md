# Open Media Explorer v0.2.44

Release focused on **per-list scroll memory** and a **steady Now Playing layout** (Issue #6), plus a **vertical A-Z index** for large local libraries (Discussion #8).

## Highlights

### Computer Right-Hand Panel -- Every List Keeps Its Place (Issue #6)
- **Per-list scroll memory:** Each folder, album, artist and genre song list in the docked right-hand panel now remembers its exact scroll position when you go from one tile to another, close and reopen it, or switch between primary tabs (Computer, Now Playing, Library and the rest).
- **Safe limits:** The 200 most recently saved lists are kept while the app is open, and a list that got shorter is clamped safely.

### Now Playing -- Steady Layout While the Wikipedia Card Loads (Issue #6)
- **No more jump after opening the tab:** Fixed the vertical jump (about 124 px) when the Wikipedia card finished loading some 300-450 ms after Now Playing opened. The card's space is now reserved, unseen, as soon as the tab is built, unless the last lookup had nothing to show. If no article is found, the space stays blank until the track changes.
- **Hidden means hidden:** The card takes no space when Wikipedia summaries are off or do not apply, including in wide layouts.

### Computer Tab -- Vertical A-Z Index (Discussion #8)
- **A slim `#` / `A`-`Z` index** beside local Computer views of 24 or more items sorted alphabetically: Music Songs, Albums, Artists, Genres and Folders; Videos All videos, Movies, Shows and Folders; Audiobooks Books, Authors, Genres and Folders. In Folders it covers the folder tiles; the file list keeps its own order.
- **Click, drag or keyboard:** Click a letter to jump, or drag along the index with a floating letter badge. The current letter stays highlighted as you scroll or resize. Up, Down, Home and End move between letters that have items, and focusing a letter does not scroll the page.
- **Matches the sort order:** Letters follow the same ordering rules as the views, so the AE ligature falls under A, the sharp s under S, and a leading "The " is skipped.
- **Slimmer right-hand panel:** The docked panel's minimum width is 40-60 px narrower, and the docked grid always keeps a 24 px slot for the index, so it keeps full card columns and does not reflow when you sort or search.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.44-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional 3D Model Packs (21 Themed Bundles, 2,000 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
