# Open Media Explorer v0.2.107

Release date: 2026-12-27

## Highlights

### Subfolder-Only Film Showcase Support & Per-Folder File View Memory (Discussion #9)
- **Film Showcase on subfolder-only video folders (`src/modes/computer.js`, `src/modes/computer-browse.js`, `src/modes/computer-film-showcase.js`, `tests/v02106-recent-art-scrub-and-folder-showcase.test.js`):**
  - Enabled the right-side file view switcher (including the **Film showcase** icon) on any **Videos** folder containing direct **or nested** videos (such as a top-level `Movies/` folder organized exclusively into genre subfolders like `Action/`, `Drama/`, and `Sci-Fi/` with zero loose files), while keeping empty folders and the unsearched `Videos → Folders` root hidden so sibling folders stay separate.
  - Opening a video folder in **Film showcase** now displays and searches all videos recursively inside that folder and its subfolders while keeping breadcrumbs, folder header controls, and navigable subfolder chips/cards (`Compact bar` / `Top cards`) intact — so you can browse your whole `Movies/` library in Film Showcase OR click any genre subfolder chip to narrow down cleanly.
  - Hardened view switching, offscreen scroll anchors, live rescans, and drive-availability rebuilds so nested Showcase posters never leak focus/scroll into unrelated rows in `List` / `Grid` / `Large`, preserve carousel poster/stage focus and detail scroll across refreshes, and retain normal audiobook folder focus recovery.
- **Per-folder file view memory with ancestor inheritance (`src/lib/computer-folder-views.js`, `src/modes/computer.js`, `src/modes/computer-folders.js`, `src/lib/profile-storage.js`, `src/lib/state.js`, `worldmedia_runtime.py`, `worldmedia_packs.py`, `tests/v02107-per-folder-view-memory.test.js`, `tests_python/test_backup.py`, `tests_python/test_packs.py`):**
  - Picking `List`, `Grid`, `Large`, or **Film showcase** inside a folder now remembers that choice per folder (and media kind) in `worldmedia.computerFolderViews.v1` without bleeding into sibling folders or global defaults — set `Movies/` to **Film showcase** once and `Music Videos/` to **Grid** once, and each folder automatically reopens in its chosen view.
  - Subfolders automatically inherit their nearest customized parent folder's view (so `Movies/Action/` and `Movies/Drama/` automatically open in **Film showcase** when `Movies/` is set to Showcase) while allowing any subfolder to be explicitly pinned or overridden independently.
  - Persists privately in profile storage with bounded 500-entry deterministic LRU eviction under the 2 MiB profile budget, cross-tab `storage`-event refresh, automatic root-removal cleanup (even when a profile is over budget), full profile backup/restore support, automatic exclusion from exported shareable media packs, preservation across **`Purge cache`**, and clean reset via **`Reset profile`**.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.107-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
