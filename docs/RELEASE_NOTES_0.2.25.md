# Open Media Explorer v0.2.25

Release focused on **fixing the Windows 1-click self-updater (`Restart & Install`) swap & relaunch**, a **bottom-bar Quick EQ Preset Menu with a persisted Hide built-in presets filter**, an **Audiobook Notes `Clear` button fix**, and **Live TV video dock hover polish with duplicate native fullscreen removal**.

> **Upgrade note:** Users upgrading from v0.2.23 or v0.2.24 should download v0.2.25 once manually. Starting from v0.2.25 onward, 1-click **Restart & Install** works end-to-end for both single-file EXE and portable ZIP installs.

## Highlights

### Self-Updater (`Restart & Install`) Windows Swap & Relaunch Fix
- **Reliable PowerShell swap launch:** Replaced mutually exclusive `CREATE_NO_WINDOW | DETACHED_PROCESS` with `CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP` so Windows PowerShell executes the swap script reliably instead of exiting early.
- **Clean PyInstaller `--onefile` relaunch:** Scrubbed PyInstaller `--onefile` environment variables (`_MEI*`, `_PYI_*`, `PYINSTALLER_*`) both in `Popen(env=...)` and inside the PowerShell script before `Start-Process` so the relaunched EXE boots cleanly instead of failing on the deleted temporary folder.
- **Safer file locking, path safety & diagnostics:** Waits for the child PID, frozen bootloader parent PID, and any process locking `WorldMediaWindows.exe` before swapping; writes the helper `.ps1` with UTF-8 BOM (`utf-8-sig`) for PowerShell 5.1 non-ASCII path safety; logs unexpected swap errors to `.update-error.log` (silently removed on success); and cleans up stale `.new` files on startup.
- **End-to-end Windows verification:** Verified with real Windows `powershell.exe` end-to-end swap and relaunch tests for both `single-exe` and `portable-zip` installs.

### Bottom-Bar Quick EQ Preset Menu & Custom-Only Preset Filter
- **Instant bottom-bar preset switching:** Added a compact quick-select chevron button right beside the bottom-bar EQ button that opens a portaled preset popover with an active checkmark, quick bypass/flat controls, and instant preset switching without opening the full EQ dialog.
- **Persisted Hide built-in presets toggle:** Added a persisted **Hide built-in presets** toggle (available in both the EQ dialog and the quick menu) for a clean custom-only preset list.

### Audiobook Notes `Clear` Button Fix
- **Clear without dismissing Notes:** Clicking **Clear** now clears and persists the empty note, updates the status to `Cleared.`, refocuses the textarea, and keeps the Notes dialog open instead of closing it.

### Live TV Commercial Button Hover-Only & Duplicate Fullscreen Removal
- **Uncluttered video dock:** The Commercial button on the video dock now stays hidden until hovering/focusing the video (or tapping on touch), while remaining visible whenever Commercial ducking is active.
- **Single working fullscreen button:** Hid the redundant greyed-out native `<video>` fullscreen button (`::-webkit-media-controls-fullscreen-button`) so only the working dock fullscreen button is shown.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.25-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
