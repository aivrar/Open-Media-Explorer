# Developer and release guide

## Repository structure

The UI is under `src/` and is bundled by Vite into `frontend/`. The Windows
runtime is the Python files at repository root. The most important boundaries
are listed in [docs/FILE_TREE.md](../FILE_TREE.md).

| Area | Primary files |
|---|---|
| Source registry/adapters | `src/lib/sources.js`, `src/adapters/*.js` |
| Library collection | `src/modes/library/`, `src/lib/search.js`, `src/lib/catalog-scheduler.js` |
| Computer | `worldmedia_computer*.py`, `src/modes/computer*.js` (including the songs panel), `src/lib/computer-*.js`, `src/modes/library/computer.js`, `src/styles/computer.css` |
| Browser tab & loopback | `worldmedia_browser.py`, `worldmedia_browser_store.py`, `worldmedia_loopback.py`, `src/modes/browser.js`, `src/lib/browser-client.js`, `src/lib/browser-audio.js`, `src/styles/browser.css` |
| Cache policy | `worldmedia_cache_policy.py` |
| Random picks | `src/modes/now-playing-surprise.js` |
| Player and failover | `src/lib/player.js`, `src/lib/media-failover.js`, `src/lib/start-failover.js`, `src/lib/hls-recovery.js`, `src/lib/dash-player.js` |
| Pick the best stream | `src/lib/best-stream.js` (ranking and the setting), `src/lib/best-stream-auto.js` and `src/lib/stream-verify.js` (Auto (verified) checks), `src/lib/stream-lookups.js`, `worldmedia_stream_probe.py` |
| Processor use | `src/lib/processor-budget.js`, `worldmedia_processor.py`, the Processor use section in `src/modes/about.js` |
| Artwork | `src/lib/artwork.js`, `src/modes/library/thumbnails.js` |
| EQ | `src/lib/audio-engine.js`, `src/lib/eq-store.js`, `src/lib/eq-overlay.js` |
| Player bar layout & waveform | `src/lib/player-bar-fit.js`, `src/lib/player-waveform.js`, `worldmedia_computer_waveform.py`, `src/styles/base.css` |
| Video quality | `src/lib/picture-panel.js`, `src/lib/picture-settings.js`, `src/lib/video-quality.js` |
| Sound meter | `src/lib/audio-signal.js`, `src/lib/player-meter.js`, the visual side tap in `src/lib/audio-engine.js` |
| Visualizer | `src/modes/visualizer.js` (tab shell), `src/lib/visualizer-settings.js`, `src/visualizer/` (the tab, its scenes, effects and overlays), `src/visualizer/vendor/psychedelia/` (copied code, do not edit), `scripts/import_psychedelia.mjs` |
| Visualizer credits | `src/modes/about-credits.js`, `src/modes/about-credits-load.js`, `CREDITS.md`, `public/THIRD_PARTY_NOTICES.txt` |
| Tuner | `src/modes/tuner.js` (band, source and player wiring), `src/modes/tuner-media.js` (Computer stops and playback following), `src/modes/tuner-layout.js` (layout), `src/modes/tuner-dial.js` (readout and rotation), `src/modes/tuner-station-list.js` (station rows and keyboard focus), `src/modes/tuner-tone-knobs.js` and `src/lib/tuner-tone.js` (tone controls and EQ) |
| Tuner card size and pictures | `src/lib/tuner-card-size.js`, `src/lib/tuner-card-art.js`, `src/modes/tuner.js`, `src/styles/tuner.css` |
| Personal playlists | `src/lib/playlists.js`, `src/modes/library/personal-controls.js`, `src/lib/favorite-migration.js`, `worldmedia_playlists.py`, `worldmedia_playlist_tables.py` (JSON and CSV lists, turned into M3U) |
| Favorites order, categories and names | `src/lib/favorites-order.js`, `src/lib/favorite-groups.js`, `src/modes/library/favorite-categories.js`, `src/modes/library/card-category.js`, `src/modes/library/render.js` (dragging in My order), `src/modes/library/reorder-scroll.js` (edge scrolling), `src/lib/favorite-names.js`, `src/lib/favorite-rename.js`, `src/modes/library/detail.js` (Rename) |
| Song title, song log and starred songs | `src/lib/now-playing.js`, `src/lib/song-log.js`, `src/lib/song-log-panel.js`, `src/lib/starred-songs.js`, `src/lib/song-star.js`, `worldmedia_icy.py`, `worldmedia_songlog.py`, `worldmedia_starred.py` |
| Live stream reconnect | `src/lib/live-resume.js`, `src/lib/relay-memory.js`, `src/lib/player.js` |
| Station images and stream quality | `src/lib/station-images.js`, `worldmedia_station_images.py`, `src/lib/stream-quality.js`, `src/lib/other-streams.js`, `src/modes/library/other-streams.js` |
| Backup | `src/lib/backup.js`, `worldmedia_backup.py` |
| Capture UI/client | `src/lib/capture-ui.js`, `src/lib/capture-client.js`, `src/lib/download-client.js`, `src/lib/recording-client.js` |
| Native server/security | `worldmedia_server.py`, `worldmedia_security.py`, `worldmedia_catalog.py`, `worldmedia_media.py` |
| Jobs/downloads/recording | `worldmedia_jobs.py`, `worldmedia_downloads.py`, `worldmedia_recording.py`, `worldmedia_ffmpeg.py` |
| Runtime/launcher | `worldmedia_native.py`, `worldmedia_runtime.py`, `worldmedia_theme.py` |

## Computer API

Computer uses these local routes under `/api/v1/computer`:

| Method and path | Purpose |
|---|---|
| `GET /folders`, `GET /status` | List saved folders and check scan status |
| `POST /folders/add`, `/remove`, `/relocate` | Add, remove or relocate a folder under `/folders` |
| `POST /scan` | Start a scan |
| `GET /library` | Read the index or changes since a revision |
| `GET /stars`, `POST /stars` | Read or update starred files |
| `POST /play`, `POST /loudness` | Prepare playback and request loudness measurement |
| `GET /art/{id}`, `GET /waveform/{id}`, `GET /subtitle` | Read artwork, audio waveform peaks, or a subtitle track |
| `GET /media/{token}`, `GET /hls/{token}/{file}` | Read a local file or converted video |
| `POST /hls/{token}/release` | Release a video conversion session |

Both Windows packages include TinyTag 2.3.2 (MIT) to read music tags and
embedded covers.

## Local setup

Requirements are Node.js for the frontend/test toolchain and Python for the
build/test harness. End users of a packaged EXE do not need either runtime.

```powershell
npm install
```

Run the frontend test suite:

```powershell
npm test
```

Run Python tests:

```powershell
python -m unittest discover -s tests_python -v
```

Build the frontend:

```powershell
npm run build
```

The release record of each version lists the number of JavaScript and Python
tests that passed for it; the exact count should be reported by the command
rather than assumed after later changes.

## Development server

`npm run dev` starts Vite for frontend work. It is not the packaged desktop
runtime and does not exercise the native server, WebView2 profile, relays,
FFmpeg, or portable data layout. Use the Python launcher/server for integrated
testing, with a non-conflicting local port when required.

## Packaging

Install build dependencies from the pinned requirements file, then build the
classic one-file EXE or the folder/ZIP portable release:

```powershell
python -m pip install --cache-dir .\build\local-cache\pip -r requirements-build.txt
python .\build_single_exe.py --skip-frontend
python .\build_windows.py --skip-frontend
```

Outputs are normally:

```text
dist\WorldMediaWindows.exe
dist\WorldMediaWindows\WorldMediaWindows.exe
dist\WorldMediaWindows-0.2.106-portable.zip
```

`--skip-frontend` assumes `frontend/` was already produced by `npm run build`.
Check the versions in About and Settings in the packaged app. Both use
their own version constant in source. The build manifest and package versions
are set separately.

The full release/smoke flow is in [docs/BUILD_WINDOWS.md](../BUILD_WINDOWS.md)
and [docs/RELEASE_CHECKLIST.md](../RELEASE_CHECKLIST.md).

## Safe portable test workflow

Use a separate test root such as:

```text
dist\PortableTest\WorldMediaWindows.exe
dist\PortableTest\WorldMediaWindows-data\
```

Before replacing the EXE:

1. Ask the app to shut down and confirm the process has exited.
2. Copy the current EXE to a backup name or record its hash.
3. Copy the new EXE into the test root without touching the data directory.
4. Launch and verify Settings runtime paths, Favorites count, a Library source,
   Computer folder and artwork, playback, and Shutdown.

Since v0.1.16 a second start with the same data folder only brings the first
window to the front, so the old process must have exited (step 1) before the new
EXE is tried; a test copy with its own data folder runs beside it.

Do not use `git clean`, recursive deletion, or a profile reset against a user
data directory without an explicit backup and approval.

For the v0.2.8 checks and artifact hashes, see the
[release record](../RELEASE_RECORD_0.2.8.md). The optional
`tests_python/playlist_release_browser_smoke.py` uses Playwright and installed
Edge to test the packaged app with disposable state. To prepare the GitHub wiki
from these docs, run `python scripts/prepare_wiki.py <wiki-checkout>` and review
the resulting diff before committing/pushing that checkout.

## Tests worth running after source/runtime changes

- `npm test` for adapter contracts, cursor progression, scheduler fairness,
  player/failover, EQ, thumbnails, accessibility, and capture state.
- Python unittest discovery for frozen backend schemas, fixture server,
  security, job transitions, runtime paths, download/recording seams, and
  packaging contracts.
- The optional real FFmpeg/download smoke test only when deliberately enabled;
  it downloads a large external toolchain and is not part of the default suite.
- The Visualizer's flash checks, by hand and not part of `npm test`:
  `tests/helpers/visualizer-flash-check.mjs` with
  `tests/helpers/visualizer-flash-check.py` (scenes), and
  `tests/helpers/visualizer-fx-check.mjs` with
  `tests/helpers/visualizer-fx-check.py` (effects and overlays). They need
  Python Playwright with Chromium, and `--gpu` draws on the graphics card. Run
  them again after changing a scene, a look, an effect or an overlay.

## Updating the Visualizer's copied code

`src/visualizer/vendor/psychedelia/` holds code copied from Psychedelia Studio
(same author, MIT) by `scripts/import_psychedelia.mjs`, with a `manifest.json`
that records each file's source and SHA-256. Do not edit those files by hand.
`npm test` checks them against the manifest only. To bring in newer code, run
`node scripts/import_psychedelia.mjs --check-drift` to see what changed
upstream, then run the script again (it only takes committed upstream files
unless told otherwise), repeat the flash checks above, and update `CREDITS.md`
and `public/THIRD_PARTY_NOTICES.txt` when the borrowed pieces change. The About
page's **Visualizer credits** are built from the manifest, so they follow it
(see the picture below). A
scene that fails the flash check is listed in `HELD_SCENES` in
`src/visualizer/scenes.js`, and is not offered until it passes.

![About page with the Visualizer credits and borrowed shader code](<../../screenshots/v0.2.17/wiki-about-credits.png>)

## Adding or changing a source

1. Add the source definition to `src/lib/sources.js` (ID, display name, types,
   color, homepage, description, rights note, capabilities).
2. Add a lazy adapter loader entry.
3. Implement the adapter contract (`search`, `browsePage`, `random`, and any
   `resolveStream`, `resolveArtwork`, or `refreshSnapshot` behavior needed).
4. Declare a `catalogPolicy` when the provider needs a concurrency or pacing
   limit.
5. Normalize IDs, URLs, content ratings, delivery type, licenses, download
   names, and capture headers; never return private origins or sensitive query
   tokens.
6. Add deterministic fixtures and retry/cursor tests.
7. Update `docs/PROVIDERS.md` and this wiki's source table.
8. Run both test suites and perform an opt-in live probe only when necessary.

## Retiring a source

When a provider stops answering apps, remove its adapter, its entry in the
`SOURCES` list, and its host in the server allowlist, as was done for Library of
Congress in 0.1.9. Keep an entry in `RETIRED_SOURCES` in `src/lib/sources.js`.
It gives items saved from that source a readable label and a neutral color,
and playing one that needs the removed adapter shows "Source no longer
available." Update `docs/PROVIDERS.md`, the source counts in the docs, and the
sources badge in the README.
