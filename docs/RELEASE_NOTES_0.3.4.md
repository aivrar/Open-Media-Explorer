# Open Media Explorer v0.3.4

**Release date:** 2026-12-31

v0.3.4 upgrades the built-in **Browser** tab's **Shield** with **Adblock Plus (ABP) & hosts filter list support** (public URLs, opt-in starter presets, local `.txt` imports, custom rules, cosmetic element hiding, and accurate Mozilla Public Suffix List third-party matching) and adds **2% mouse-wheel volume control** on **hovering the mini/docked video** as well as fullscreen across HTML5/IPTV and embedded native MPV (Issue #11).

---

## Highlights

### Browser Shield — Public ABP Filter Lists, Local `.txt` Import & Custom Rules
- **Manage filters without cluttering the toolbar:** Left-click **Shield** to toggle ad/tracker blocking on or off as before, or **right-click Shield** (or open **Browser Options `…` → `Shield filters (ABP)…`**) to manage filter lists.
- **Public URLs, opt-in presets & local imports (`worldmedia_browser_filters.py`, `worldmedia_routes_browser.py`, `src/modes/browser.js`):**
  - Subscribe to any public `http://` / `https://` ABP or hosts filter list (automatically normalizing GitHub `blob` URLs and `https://github.com/FutaGuard/LowTechFilter` → `https://filter.futa.gg/filter.txt`), import local `.txt` filter files, or write custom ABP rules (`||ads.example.com^`, `@@||allowed.example.com^`, `example.com##.promo`).
  - Includes one-click **opt-in** starter presets (**ABP Anti-Circumvention**, **FutaGuard LowTechFilter**, **EasyList**, **EasyPrivacy**) — nothing is ever downloaded automatically unless you add it.
  - Supports enabling/disabling individual lists (plus the built-in curated list), refreshing one or all subscribed URL lists, removing lists cleanly, and preserving filter configuration in portable backups (`worldmedia_backup.py`).
- **Fast, safe ABP engine + full Mozilla Public Suffix List (`worldmedia_browser_filters.py`, `worldmedia_psl.py`, `worldmedia_browser_scripts/shield_cosmetic.js`):**
  - Supports `||domain^`, path/wildcard rules, hosts-file lines, `$third-party`/`$~third-party`/`$first-party`, `$domain=a|~b`, resource types (`$script`, `$image`, `$stylesheet`, `$xmlhttprequest`, `$subdocument`, `$media`, `$font`, `$ping`, `$websocket`, `$other`), `@@` network & page exceptions (`@@$document`, `@@$elemhide`, combined `$script,elemhide`), and validated cosmetic hiding (`##` / `#@#`, including CSS child combinators `>`).
  - Uses constructable `CSSStyleSheet` (`document.adoptedStyleSheets`) with safe `<style>` fallback so cosmetic rules work even on CSP-strict websites and clear immediately when Shield is turned off.
  - Embeds the full official 10,637-rule **Mozilla Public Suffix List** (MPL-2.0) with non-transitional IDNA2008 (`idna==3.11`) for exact third-party site classification across `co.uk`, `com.tw`, `co.ke`, `k12.ca.us`, `s3.amazonaws.com`, and IDN domains.
  - Enforces public-only DNS/IP validation on initial URLs and redirects, bounded 20-second deadlines across DNS & HTTP reads (never blocking the store lock), 5 MiB per-list / 20-list / 250k-rule caps, and merged single-pass URL tokenization for sub-millisecond WebView2 request filtering.

### Mini/Docked Video Mouse-Wheel Volume & Finer 2% Step Size
- **Hover-to-adjust on docked mini video (`src/lib/player-video-dock.js`, `src/lib/player-mpv-stage.js`, `src/styles/base/video-dock.css`, `worldmedia_mpv_host.py`):**
  - Rolling the mouse wheel while hovering over the **docked mini video** now adjusts volume smoothly (preventing background page scroll while still passing through `Ctrl+wheel` zoom, horizontal swipes, and open menus/popovers) on both **HTML5 / IPTV** and **embedded native MPV** playback, showing a compact volume HUD cleanly positioned inside the dock (and extending MPV's top-right cutout only when room allows without clipping).
  - Resets the HUD and native/JS partial wheel accumulators cleanly across mode changes and dock moves.
- **Finer `2%` volume step (`src/lib/player-video-dock.js`, `src/lib/volume-stepper.js`):**
  - Reduced video mouse-wheel volume steps from `5%` down to **`2%`** per notch across both docked and fullscreen video, matching the player bar's own volume stepper for fine-grained control.

---

## Downloads
- **Single-file EXE (recommended):** `WorldMediaWindows.exe`
- **Fast-launch Portable ZIP:** `WorldMediaWindows-0.3.4-portable.zip`
- **Checksums:** `SHA256SUMS.txt`
