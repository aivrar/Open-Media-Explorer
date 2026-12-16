# Open Media Explorer v0.2.66

Release date: 2026-12-16

## Highlights

### Media Pack Export Secret-Guard Hardening (Issue #10)
- **Eliminated false-positive `Pack contains a private session token.` export failures:** Tightened the ZIP-wide Media Pack publication guard introduced in `v0.2.65` so public multi-playlist IPTV/radio exports (with `Include stream links with access tokens` unchecked) no longer fail on harmless short parameter values, numeric/boolean flags, common provider or channel names, public host-specific selectors (such as Google thumbnail URLs, JetStream accounts, numeric Shoutcast IDs, `appBundle`, `partnerName`, and `clientModel`), shared FAST TV UUIDs / 24- and 32-hex channel IDs, or compressed binary PNG/JPEG image payloads.
- **Preserved full credential-leak protection:** Genuine secrets - including the app's local session token, full withheld signed URLs, credential `key=value` assignments (e.g. `X-Plex-Token=...`, `sig=...`), JWTs, and copied provider credentials - remain scrubbed from metadata and blocked across every archive member (raw and percent-decoded).

## Downloads

- **Single-file Windows EXE:** `WorldMediaWindows.exe`
- **Portable ZIP (fast launch):** `WorldMediaWindows-0.2.66-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
