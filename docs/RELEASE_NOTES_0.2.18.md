# Open Media Explorer v0.2.18

Release focused on **faster staggered backup-stream failover**, an active status readout on the player bar **Picture** button, and eliminating the 1-2 px dead click rim on buttons and cards.

## Highlights

### Faster Staggered Backup-Stream Failover
- **Staggered parallel race:** User backup streams (`addresses.ordered`) now launch in a staggered parallel race: the primary stream gets a 3 s head start, then backup 1 joins in parallel, and backup 2 joins after another 3 s (up to 3 concurrent attempts).
- **Zero-delay error handoff and clean cancellation:** Immediate failures still advance with zero delay, and the first healthy stream wins while cleanly aborting and expiring all losing relays without marking aborted losers as failed.
- **Faster post-connect startup handover:** Ordered backup streams now hand over in 8 s (`BACKUP_START_FAILOVER_MS`) instead of waiting 30 s when a primary stream answers its manifest and then stalls before playback starts.

### Picture Button Active Indicator
- **Matches the EQ button:** The player bar **Picture** button now shows a stacked `Picture` + `Default` / `Active` readout with an accent highlight whenever brightness, contrast, saturation, hue, fit mode, or video quality is non-default.
- **Live updates:** The readout and active highlight update immediately while dragging Picture sliders and when switching between channels.

### Eliminated 1-2 px Dead Click Rim on Buttons and Cards
- **Reliable edge clicks:** Removed hit-box-shrinking `:active { transform: scale(...); }` and hover-drop `:active` transforms across player bar buttons (including **Picture**, **EQ**, play/transport, favorite, and shutdown) and hovered cards/pinned tiles.
- **Non-shrinking press feedback:** Replaced shrinking transforms with non-shrinking press feedback so clicks anywhere inside the pointer cursor area register reliably.

## Downloads

- **Portable ZIP (Fastest Launch):** `WorldMediaWindows-0.2.18-portable.zip` - extract the folder and run `WorldMediaWindows.exe`.
- **Single-File EXE:** `WorldMediaWindows.exe` - standalone portable executable.
- **Checksums:** `SHA256SUMS.txt`
