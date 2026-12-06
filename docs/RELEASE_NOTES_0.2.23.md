# Open Media Explorer v0.2.23

Release focused on a **1-click in-app self-updater**, **draggable High-Pass & Low-Pass filters on the EQ graph**, **eliminating local music artwork re-rendering & flicker**, **fixing Now Playing `Stream Details` overflow on Large video**, and **CI test stability**.

## Highlights

### 1-Click In-App Self-Updater (`Settings -> About -> Check for updates`)
- **Single-file EXE & portable ZIP support:** Checking for updates now detects both single-file EXE (`WorldMediaWindows.exe`) and portable ZIP installs automatically.
- **Verified HTTPS download & atomic relaunch:** Downloads directly from official GitHub Releases over HTTPS with live progress and **Cancel**, verifies the exact `SHA256SUMS.txt` digest plus PE/ZIP safety checks, and performs an atomic `.bak`-protected swap + auto-relaunch while leaving `WorldMediaWindows-data/` completely untouched.

### Draggable High-Pass & Low-Pass Filters on the EQ Graph
- **Interactive graph handles:** Added left (`20-600 Hz` High-Pass / Low-Cut) and right (`1-20 kHz` Low-Pass / High-Cut) draggable vertical cutoff handles with gold top thumbs, shaded cut regions, and live frequency readout pills right on the Equalizer's frequency-response graph.
- **2nd-order Butterworth DSP & full sync:** Powered by exact 2nd-order Butterworth Web Audio biquad filters (bit-transparent when Off or bypassed), synced to Browser-tab EQ as well, with full keyboard/wheel/double-click reset support and automatic saving in custom presets and per-station EQ curves.

### Eliminated Local Music Artwork Re-Rendering & Flicker
- **2,000-entry persistent artwork cache:** Upgraded the Computer artwork memory cache to 2,000 persistent reusable object URLs (including folder covers) and painted cached covers synchronously on mount with zero blank/initials flicker.
- **Stable mounted DOM cards:** Preserved mounted main-screen and right-rail DOM cards across artist/subfolder selections and loudness/probe metadata updates.

### Fixed Now Playing `Stream Details` Overflow on Large Video
- **Cleanly bounded `.np-info` layout:** Bounded `.np-info` with internal vertical scrolling and compact Large-video spacing/meter sizing so `Stream Details` never spills past the bottom of the rounded card frame at any window or video size.

### CI Test Stability
- **Eliminated NTFS timestamp flakes:** Stabilized `test_oldest_used_trim_and_protect_open_file` in `tests_python/test_computer_convert.py` with explicit monotonic timestamps to prevent NTFS same-millisecond mtime tie flakes.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.23-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
