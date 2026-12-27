# Open Media Explorer v0.2.104

Release date: 2026-12-27

## Highlights

### Computer Tab Polish, Icon Subfolder Layout Switcher, Bold Inline Folder Cards & Recently Played in Empty Now Playing (Discussion #9)
- **Icon-only subfolder layout switcher & hiding `Inline` in `List` view (`src/modes/computer-browse.js`, `src/styles/computer.css`, `tests/v02104-ui-polish-and-recent-plays.test.js`):**
  - Replaced the `<select class="computer-folder-layout-select">` dropdown with a compact icon-only segmented control (`.computer-folder-layout-switch`) matching the `List` / `Grid` / `Large` view switcher, complete with accessible `aria-label`, `aria-pressed`, and tooltips (`Subfolders inline with files`, `Subfolders in compact bar`, `Subfolders as top cards`).
  - Hidden the `Inline` option automatically whenever the active file view is `List` (where `Inline` has no visual effect separate from `Compact bar`), while keeping clicks on the already-active `Compact bar` button idempotent so switching back to `Grid` or `Large` preserves a saved `Inline` preference.
- **Red dot/pill `Not connected` aesthetic in the floating `Folders` pop-out panel (`src/modes/computer-folders.js`, `src/styles/computer.css`):**
  - Updated disconnected folder rows inside the floating **Folders** pop-out panel to use the same danger-red `.computer-offline-badge` pill with a crisp red status dot (and high-contrast `forced-colors` fallback) matching offline subfolder chips, folder tiles, and detail headers.
- **Symmetrical vertical padding around the Computer top bar (`src/styles/computer.css`):**
  - Normalized `.computer-root` and `#app.has-video .computer-root` to symmetrical `gap: 8px; padding: 8px 16px 10px;` (eliminating the uneven `16px` top vs `6px` bottom spacing around `.computer-top-bar` while keeping docked-video clearance via `--computer-dock-clearance`).
- **Bolder visual distinction for inline folder cards in `Grid` / `Large` views (`src/styles/computer.css`):**
  - Elevated `.computer-file-card.is-folder-card` with a distinct accent-tinted folder surface, bold top/side accent framing, solid accent folder emblem tab (`.computer-folder-emblem`), subtle folder-tab silhouette, and bold accent-tinted hover/focus elevation so inline subfolders stand out immediately from adjacent media file cards across dark, light, and Synthwave themes.
- **Clickable `Recently Played` cards in empty `Now Playing` (`src/lib/recent-plays.js`, `src/lib/recent-plays-store.js`, `src/modes/now-playing.js`, `src/styles/now-playing.css`, `src/lib/player.js`, `src/lib/media-failover.js`, `src/lib/station-stream-addresses.js`, `src/lib/cue-sheet.js`, `src/lib/state.js`, `src/lib/settings.js`):**
  - Populated empty **Now Playing** with a responsive grid of clickable **Recently Played** cards (up to 12 locally cached items across radio, TV, podcasts, audiobooks, archive, video, and Computer media) with artwork, source/kind badges, subtitle context, one-click replay, and a **`Clear`** control.
  - Preserves distinct CUE track slices (`cueStart`/`cueEnd`/`cueTitle`), multipart audiobook/podcast parent items, sanitized stream candidates/headers (without leaking primary headers onto headerless alternates), and edited station stream URLs/backups — honoring live favorite configurations and never overwriting a saved favorite's original provider stream metadata on replay, while keeping ordered edited addresses intact even after unfavoriting.
  - Respects Computer media lock and explicit-content visibility filters dynamically, refreshes artwork automatically on art/generation changes, transfers keyboard focus cleanly to `#player-play` (with standalone fallback and cancellation) when playback starts from an empty-state recent card, and clears cleanly via **`Clear`**, **`Purge cache`**, and **`Reset profile`** with accurate storage-error reporting.

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.104-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
