# Open Media Explorer v0.2.24

Release focused on a **live Browser seekbar & timestamps in the bottom player bar**, **Brickwall (`12 / 24 / 48 dB/oct`) EQ High-Pass & Low-Pass filter slopes**, **EQ & modal polish**, **at-a-glance Shuffle scope visibility**, and a **Visualizer Settings overhaul with faster `2 bars` and `4 bars` cadences**.

## Highlights

### Live Browser Seekbar & Timestamps
- **Direct Browser-tab timeline control:** The bottom player bar seekbar, elapsed time, and duration now connect directly to Browser-tab playback across YouTube, Vimeo, SoundCloud, Tubi, and HTML5 `<video>`/`<audio>` players.
- **Smooth scrubbing & live detection:** Supports smooth live scrubbing, arrow-key seeking, background timeline polling across tabs, and automatic `LIVE` badge handling for live streams.

### Brickwall EQ High-Pass & Low-Pass Filters (`12 / 24 / 48 dB/oct`)
- **Selectable filter slopes:** Added a Filter slope selector (`12 dB`, `24 dB`, and `Brickwall` 48 dB/oct) backed by 4 cascaded 8th-order Butterworth Web Audio stages for razor-sharp static hiss and low-rumble removal with a flat passband.
- **Live plotting, persistence & Browser sync:** Plotted live on the EQ frequency-response graph, saved automatically with custom presets and per-station EQ curves, and synced to the Browser tab.

### EQ & Modal Polish
- **Safe drag-outside modal handling:** Prevented accidental modal closure when dragging text or sliders from inside a dialog out onto the backdrop across EQ, Settings, Song Log, Book Reader, and the Browser panel.
- **Clearer no-op EQ button states:** Greyed out no-op EQ buttons (`Reset to flat` when already flat, `Save new preset` when empty or unchanged, and `Rename`/`Delete` on built-in presets) with crisp disabled styling.
- **No spurious Edge autofill popups:** Suppressed Edge's `"this was saved in Microsoft Edge"` autofill popups on the main app WebView2 (`IsGeneralAutofillEnabled = False`) and added `autocomplete="off"` to app text inputs.
- **Readable disabled dropdown options:** Fixed dark/low-contrast `<option disabled>` text (such as `Manual curve` in the EQ Preset dropdown) on Studio (Amber & Teal) and all other themes.

### At-a-Glance Shuffle Scope Visibility
- **Active highlights & live scope readouts:** Added active highlights on `Shuffle all` and Folder / Album / Artist / Favorites `Shuffle` buttons, a compact scope badge and rich tooltips on the bottom player bar's Shuffle button, and live scope labels on Now Playing's shuffle badge.

### Visualizer Settings Overhaul & Faster Bar Cadences
- **Reliable `Play` & `Next` for Clip Scenes and 3D Overlays:** Fixed `Play` and `Next` to skip stuck loads, clear retry backoffs, show live loading/error status even while a clip is active, fall back to progressive MP4 streams on PeerTube when `downloadEnabled: false`, accept Wikimedia 3D `?utm_source` URLs, allow re-opening local `.glb`/`.stl` files after Hide, apply live Brightness dimming to 3D Overlays, hide the settings panel while the photosensitivity notice is declined, and sync Picture Quality summary and external settings changes.
- **Faster `2 bars` & `4 bars` cadences:** Added **`2 bars`** and **`4 bars`** options to every Visualizer bar selector (`Scene Shuffle`, `Clip Scenes`, `3D Overlays`, `Effects`) with scaled dwell floors and 2-bar phrase snapping.
- **Dedicated `Change overlays` cadence dropdown:** Added a dedicated **`Change overlays`** bar dropdown (`With the scene`, `Every 2, 4, 8, 16, 32 bars`) to the Overlays section.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.24-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
