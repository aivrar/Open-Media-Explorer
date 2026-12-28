# Release Checklist

Record date, commit, operator, commands, result, artifact SHA-256, and any
expected upstream outage for every checked release.

## Current release: v0.2.108 (2026-12-27)

See [the v0.2.108 release notes](RELEASE_NOTES_0.2.108.md) for what changed.
This release brings embedded MPV video to all video-dock tabs (Computer,
Tuner, Library, Archive, Books, Podcasts, TV, and Now Playing), fixes the
false EQ Suspended alert on MPV local videos, stabilizes Computer artwork
during song selection and live file edits, adds MPV installation to
**Prepare library**, and adds live standalone **Resume HH:MM** buttons on
Computer video rows and cards while direct row clicks start from `0:00`.
Previous releases include
[v0.2.51](RELEASE_NOTES_0.2.51.md),
[v0.2.50](RELEASE_NOTES_0.2.50.md),
[v0.2.49](RELEASE_NOTES_0.2.49.md),
[v0.2.48](RELEASE_NOTES_0.2.48.md),
[v0.2.47](RELEASE_NOTES_0.2.47.md),
[v0.2.46](RELEASE_NOTES_0.2.46.md),
[v0.2.45](RELEASE_NOTES_0.2.45.md),
[v0.2.44](RELEASE_NOTES_0.2.44.md),
[v0.2.43](RELEASE_NOTES_0.2.43.md),
[v0.2.42](RELEASE_NOTES_0.2.42.md),
[v0.2.41](RELEASE_NOTES_0.2.41.md),
[v0.2.40](RELEASE_NOTES_0.2.40.md),
[v0.2.39](RELEASE_NOTES_0.2.39.md),
[v0.2.38](RELEASE_NOTES_0.2.38.md),
[v0.2.37](RELEASE_NOTES_0.2.37.md),
[v0.2.36](RELEASE_NOTES_0.2.36.md),
[v0.2.35](RELEASE_NOTES_0.2.35.md),
[v0.2.34](RELEASE_NOTES_0.2.34.md),
[v0.2.33](RELEASE_NOTES_0.2.33.md),
[v0.2.32](RELEASE_NOTES_0.2.32.md),
[v0.2.31](RELEASE_NOTES_0.2.31.md),
[v0.2.30](RELEASE_NOTES_0.2.30.md),
[v0.2.29](RELEASE_NOTES_0.2.29.md),
[v0.2.28](RELEASE_NOTES_0.2.28.md),
[v0.2.27](RELEASE_NOTES_0.2.27.md),
[v0.2.26](RELEASE_NOTES_0.2.26.md),
[v0.2.25](RELEASE_NOTES_0.2.25.md),
[v0.2.24](RELEASE_NOTES_0.2.24.md),
[v0.2.23](RELEASE_NOTES_0.2.23.md),
[v0.2.22](RELEASE_NOTES_0.2.22.md),
[v0.2.21](RELEASE_NOTES_0.2.21.md),
[v0.2.20](RELEASE_NOTES_0.2.20.md),
[v0.2.19](RELEASE_NOTES_0.2.19.md),
[v0.2.18](RELEASE_NOTES_0.2.18.md),
[v0.2.17](RELEASE_NOTES_0.2.17.md),
[v0.2.16](RELEASE_NOTES_0.2.16.md),
[v0.2.15](RELEASE_NOTES_0.2.15.md),
[v0.2.14](RELEASE_NOTES_0.2.14.md),
[v0.2.13](RELEASE_NOTES_0.2.13.md),
[v0.2.12](RELEASE_NOTES_0.2.12.md),
[v0.2.11](RELEASE_NOTES_0.2.11.md),
[v0.2.10](RELEASE_NOTES_0.2.10.md),
[v0.2.9](RELEASE_NOTES_0.2.9.md),
[v0.2.8](RELEASE_RECORD_0.2.8.md),
[v0.2.7](RELEASE_RECORD_0.2.7.md),
[v0.2.4](RELEASE_RECORD_0.2.4.md),
[v0.2.3](RELEASE_RECORD_0.2.3.md),
[v0.2.2](RELEASE_RECORD_0.2.2.md),
[v0.2.1](RELEASE_RECORD_0.2.1.md),
[v0.2.0](RELEASE_RECORD_0.2.0.md),
[v0.1.23](RELEASE_RECORD_0.1.23.md),
[v0.1.21](RELEASE_RECORD_0.1.21.md),
[v0.1.20](RELEASE_RECORD_0.1.20.md),
[v0.1.19](RELEASE_RECORD_0.1.19.md),
[v0.1.18](RELEASE_RECORD_0.1.18.md),
[v0.1.17](RELEASE_RECORD_0.1.17.md), [v0.1.16](RELEASE_RECORD_0.1.16.md),
[v0.1.15](RELEASE_RECORD_0.1.15.md), [v0.1.14](RELEASE_RECORD_0.1.14.md),
[v0.1.13](RELEASE_RECORD_0.1.13.md), [v0.1.12](RELEASE_RECORD_0.1.12.md),
[v0.1.11](RELEASE_RECORD_0.1.11.md), [v0.1.10](RELEASE_RECORD_0.1.10.md),
[v0.1.9](RELEASE_RECORD_0.1.9.md),
[v0.1.8](RELEASE_RECORD_0.1.8.md), [v0.1.7](RELEASE_RECORD_0.1.7.md),
[v0.1.6](RELEASE_RECORD_0.1.6.md), [v0.1.5](RELEASE_RECORD_0.1.5.md),
[v0.1.4](RELEASE_RECORD_0.1.4.md) and [v0.1.3](RELEASE_RECORD_0.1.3.md)
records are kept for reference.

The completed matrix below is the **historical v0.1.2 record from August 1**.

## Clean build and automated gates

- [x] Verify Windows 10 22H2/11 x64, Edge WebView2, Python 3.13, Node 20+, and
  the exact versions in `requirements-build.txt`.
- [x] Run `npm ci`, `npm audit --audit-level=high`, both complete test suites,
  the reversed-order suites, and `npm run build`.
- [x] Confirm the eleven-source public source matrix and Phase 10 performance
  audit pass, or document a reproducible upstream-only failure.
- [x] Force automatic Internet Archive startup in the currently empty `tvnews`
  and `fedflix` buckets; verify bounded fallback in paged Library discovery,
  generic one-shot browse, and random Discovery, pin the successful collection
  cursor, keep explicit collection selection exact, and preserve the cursor
  after exhausted transport retries.
- [x] Run `python .\build_windows.py --skip-frontend` and
  `python .\build_single_exe.py --skip-frontend` from the clean bundle.
- [x] Record SHA-256 for both release artifacts, record the expected unsigned
  status of the classic EXE, verify the portable launcher Authenticode
  signature, and review generated assets and final diff.

## Packaged headless gates

- [x] Launch the final EXE with `WORLDMEDIA_NO_BROWSER=1` on a unique port.
- [x] Verify `/`, `/api/health`, `/api/v1/session`, authenticated runtime status,
  and `/THIRD_PARTY_NOTICES.txt`.
- [x] Submit authenticated shutdown and verify the process, listening port,
  FFmpeg/ffprobe children, staging archives, partials, and locks are gone.

## Portable ZIP windowed launch gate

Headless launches skip the window component, so they cannot catch a portable
ZIP that never opens its window (issue #3).

- [ ] Extract the final ZIP into two new folders. In one, mark every file as
  downloaded (`Zone.Identifier` with `ZoneId=3`, as Explorer does for a zip
  from the internet).
- [ ] Launch `WorldMediaWindows.exe` from each folder with disposable state and
  confirm a visible "World Media" window opens.
- [ ] Confirm `webview\lib\runtimes\` contains `win-arm64`, `win-x64` and
  `win-x86`.

## Writable portable functional matrix

- [x] Launch the final EXE from a new writable folder with no PATH FFmpeg and
  no managed `tools/` directory.
- [x] Confirm Library, Tuner, Grid, Discovery, About, settings, search/filter,
  detail restoration, playback controls, favorites, and shutdown.
- [x] Install the managed FFmpeg copy only after the disclosure/confirmation;
  verify provenance/license files and capability status.
- [x] Download one finite original, record live MP3 and live MP4, stop/finalize,
  open the outputs, and verify formats with ffprobe.
- [x] Apply Global EQ, two favorite curves, built-in/custom presets, restart,
  reselect, and confirm automatic persistence without a Save action.
- [x] Play a current non-DRM DASH channel and verify pause/resume/stop and a
  clear unsupported result for DRM content.
- [x] Run the production EQ overlay in installed Edge with an isolated profile;
  verify Global, two favorite scopes, two custom presets, focus/narrow layout,
  automatic persistence, and restored controls across a real page reload.
- [x] Run the opaque-relay browser matrix in installed Edge; verify real signal
  and completion for audio, video, HLS, and non-DRM DASH plus DASH pause/resume,
  bounded Web Audio source ownership, and backend DRM rejection coverage.
- [x] Run the exact production HLS path with automatic measured-bandwidth ABR,
  a 720p maximum ceiling, deeper live/buffer headroom, and repeated-short-stall
  fallback; verify real playback time advances and Stop cleans up.
- [x] Simulate a live HLS stream that silently stops advancing without emitting
  a stall/fatal event; verify the progress watchdog force-restarts the loader,
  coalesces duplicate recovery, avoids false reconnects when the media clock did
  advance, and remains disabled while paused.
- [x] Verify a master with no rendition below 720p reconnects at 720p instead of
  waiting for a nonexistent lower video level; recording remains independent.
- [x] Run the exact hashed production frontend in installed Edge with isolated
  state and loopback relayed media; verify all five modes, Library sidebar and
  detail restoration, search/filter, player state, favorite persistence, EQ,
  Settings/runtime fields, stop cleanup, and Shutdown click/pointer bindings.
- [x] Validate every appearance palette, normal-text/accent/title-bar contrast,
  theme migration, immediate persistence, bridge allowlist, and native Windows
  dark-caption DWM state with automated tests and a loaded WebView2 smoke.
- [x] Switch through System, Dark, Light, Midnight, Forest, Ember, and Amethyst
  in the exact production bundle; visually review the final layout and verify
  the native title-bar DWM bridge with the packaged WebView2 smoke.

The final production bundle passed its installed-Edge keyboard, focus, theme,
zoom, HLS, player, EQ, settings, and visual checks. Native launcher/theme and
shutdown ownership were independently exercised in the packaged smoke. To
repeat the browser acceptance run, see `tests_python/production_ui_harness.py`.

## Alternate and failure matrix

- [x] Repeat tool discovery with a capable system PATH FFmpeg.
- [x] Test a read-only app folder: media download must be explicitly unavailable
  and the selected LocalAppData managed-tool destination must work.
- [x] Test no-network startup and recovery without resetting source cursors,
  favorites, settings, or EQ state.
- [x] Test a corrupted managed install: it must be rejected and Repair must
  stage, verify, and atomically replace it.
- [x] Start with existing 0.1.2 LocalStorage/WebView2 data and confirm migration
  preserves favorites, volume, source settings, and valid EQ state.
- [x] Test shutdown during install, download, recording, and finalization; a
  refused/incomplete shutdown must remain open with a retry action.

## Documentation and compliance

- [x] Confirm README, About, Settings help, build guide, file tree, changelog,
  privacy/runtime description, troubleshooting, and this checklist match the
  final controls and paths.
- [x] Confirm dash.js BSD-3-Clause, hls.js Apache-2.0, Python/runtime notices,
  embedded Python license, and optional FFmpeg provenance are available through
  the packaged `/THIRD_PARTY_NOTICES.txt`.
- [x] Confirm the release does not embed `downloads/`, `tools/`, user state,
  logs, test output, managed FFmpeg, or secrets.

## Final artifact record - 2026-08-01

- [x] Classic EXE: 18,919,875 bytes, SHA-256
  `6E99D9AD97D7058F1424D0D30FCFB201903FCDD662CA0A7492A0FD551D238458`,
  expected `NotSigned` status.
- [x] Portable ZIP: 14,624,027 bytes, SHA-256
  `420835939BBA3E38A0F29A943F5B0AFAEBBFE17EF7951ECCF450529FF0B2C295`.
- [x] Folder launcher: 104,160 bytes, SHA-256
  `95225ED035643523E8C586C11981E276541DCE4949EB35CF8CF5741C824249D4`,
  valid Python Software Foundation Authenticode signature.
- [x] Current release gates: JavaScript 286/286, Python 148/148, npm audit
  with zero vulnerabilities, frontend production build, classic EXE build,
  portable ZIP build, packaged headless health/session/shutdown smoke, diff
  check, and a 443-entry ZIP audit with no user data or runtime output.
- [ ] Publish only after all gates have evidence; tag and upload only the
  reviewed `dist\WorldMediaWindows.exe` and
  `dist\WorldMediaWindows-0.1.2-portable.zip` whose hashes are recorded above.
