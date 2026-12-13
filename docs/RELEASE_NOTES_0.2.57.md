# Open Media Explorer v0.2.57

Focused polish release resolving two **Issue #10** video-dock UX bugs: keeping embedded MPV video visible when opening the EQ quick-select chevron (and other non-overlapping floating menus), and restoring the gentle logo transition screen while eliminating multi-size dock glitches on startup and video switches.

## Highlights

### Non-Overlapping EQ Quick-Select & Floating Overlays (Issue #10)
- **EQ quick-select chevron no longer hides the video window:** Replaced global floating-menu blocking with actual bounding-rectangle overlap checks (1 px safety margin) so opening the bottom-left EQ quick-select menu, category menus, Now Playing options, popovers, toasts, or floating Computer folders leaves embedded MPV playing undisturbed whenever they do not overlap `#video-dock`.
- **Automatic narrow-window yield and recovery:** On narrow windows where a floating menu does intersect `#video-dock`, the dock becomes invisible without losing layout geometry or clearance so the menu stays clickable, and MPV restores automatically when the menu closes or the window widens. Browser, Settings, modals, dialogs, and native select popups continue to take priority.

### Gentle Logo Transition & Single-Size Video Reveal (Issue #10)
- **Restored the gentle logo transition screen for local MPV videos:** Kept `.video-veil` visible during zero-to-local-video startup and video-to-video switches (as well as HTML5 fallbacks) until the native MPV panel is actually confirmed visible on Windows.
- **Eliminated 2-3 intermediate dock size jumps:** Preserved validated catalog dimensions (and optional quarter-turn rotation) when building local video items, unified dock sizing from initial open through MPV playback, and gated native surface reveal on MPV output readiness (`video_ready` with a 2.5 s safety fallback and stale-timer/stale-callback guards) so each video reveals cleanly once at its exact final size.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.57-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
- **Optional Visualizer Clip Packs (12 Genre Bundles, 299 Clips including VP9 Alpha Cutouts):** [Download from the `clips-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/clips-packs) (or install directly inside the app via **Visualizer -> Clip Scenes -> Get Clip Packs**).
- **Optional 3D Model Packs (27 Themed Bundles, 2,105 Models):** [Download from the `models3d-packs` release](https://github.com/aivrar/Open-Media-Explorer/releases/tag/models3d-packs) (or install directly inside the app via **Visualizer -> 3D Overlays -> Get 3D Packs**).
