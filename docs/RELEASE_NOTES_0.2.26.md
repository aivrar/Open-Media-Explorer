# Open Media Explorer v0.2.26

Release focused on **eliminating the red `"EQ Suspended"` flash on transitions and pausing**, a **streamlined bottom-bar Quick EQ Preset Menu**, **single-bar Tuner controls**, a **streamlined Audiobook header with the `Media` label**, and **verbose `Prepare library` scan progress with an `FFmpeg installed` checkmark badge**.

## Highlights

### No Red `"EQ Suspended"` Flash on Transitions & Pausing
- **Transient `suspended` debounce:** Added a `1200ms` grace-period debounce on transient `AudioContext` `suspended` states (both native and Browser tab) so track transitions, pausing, and `resume()` handoffs never flash the main EQ button red, while genuine hard `'unavailable'` and `'error'` states still surface immediately.

### Streamlined Bottom-Bar EQ Quick-Select Menu
- **Header `Flat` pill & cleaner popover:** Removed the redundant bottom footer (`Reset to flat` + `Open Equalizer...`), moved **`Flat`** into the top-right header pill (disabled and marked active when already flat), and omitted the duplicate `Flat` row from the built-in list so `Flat` stays one click away even in custom-only mode.

### Single-Bar Tuner Controls
- **Consolidated top transport bar:** Moved the Tuner transport controls (`Shuffle`, `Prev`, `Next`, and the Browser button) into the primary top bar beside `[...]`, eliminating the mostly-empty full-width second bar whenever no receiver status message is shown.

### Streamlined Audiobook Header & `Media` Label
- **Cleaner Audiobook playback controls:** Hides `Resume <time>` while the book is actively playing, places it neatly beside `+ Bookmark` when stopped with saved progress, and replaces the `Play from start` text button with a compact Play icon button (`title="Play from start"`).
- **Consistent `Media` label:** Renamed `Maps & Art` to **`Media`** (`Media (N)`) across the Audiobook view, Now Playing, and Book Reader modal.

### Verbose `Prepare library` Scan Progress & FFmpeg Checkmark
- **Live step-by-step scan visibility:** Surfaces live folder counts, safe folder display names, scanned item totals, tag-reading counts, and step pills (`Step 1/3` to `3/3`) during library preparation.
- **At-a-glance FFmpeg readiness:** Added a live **`FFmpeg installed`** checkmark badge in Settings -> Prepare library so users can confirm immediately that FFmpeg is ready and scanning is actively progressing.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.26-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
