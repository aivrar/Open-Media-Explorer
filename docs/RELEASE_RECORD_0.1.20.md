# v0.1.20 release verification - 2026-11-28

The Tuner follows what's playing, files are easier to browse in Computer and
favorites can move together. See the [release notes](RELEASE_NOTES_0.1.20.md).

## What changed and why

- **Tuner.** Opening the Tuner keeps playback going and shows the right
  stop. Music, Videos and Audiobooks bring your own files and their stars to
  the dial. Each turn starts only the stop where the dial settles.
- **Computer.** The songs panel keeps the tiles in view, and folder pictures
  make folders easier to recognize. Short CD pre-gap files stay in Folders.
  Film starts wait for conversion, queues skip unreadable files, and the cover
  stays visible between tracks. **Surprise me** works during file playback.
- **Library.** Select and move favorites together and drop them where the
  marker shows. Backup badges show which address plays. Empty chips are dimmed,
  song titles stay visible, and the original name of a renamed station stays
  in search and the rename control.
- **Video.** The video box holds its place with a loading note between videos.

## Evidence

- `npm test` reported 2,297 passing JavaScript tests. Python unit tests
  reported 1,032 passing tests and 15 skips.
- In the application window at 1024 x 640 and 1280 x 800, in the light and dark themes: every item of this release.
- Tuner: opening it after starting a radio station, a TV channel, a song, a film, an audiobook and a catalog item elsewhere put it on the right band and stop with no restart, no stall and no new stream request; twenty quick turns of the dial by keys, wheel, drag and clicks started one stop in each of the five bands; starred files counted and listed the same in the Tuner, the Computer tab and the Library.
- Computer tab: 70 of 70 film starts across ten formats played on the first action; 26 presses of Next in a row over a queue with an unreadable file never stopped on it; the cover never showed the default picture between tracks, gapless hand-overs included; in a music folder of about 10,000 files, 43 files under two seconds were left out of the album views.
- Library: 20 of 20 drops between cards, at row ends and above and below the list landed where the marker showed; group moves kept the order of the group; song titles stayed on the cards through Stop, a station change, scrolling and filtering.
- Processor use at rest of under 1 % of one core on the Tuner, the Computer tab and Favorites with the catalog sources switched off.
- The release EXE and the extracted portable ZIP: each was started with every file marked as downloaded from the internet. The start page, the health check, the token check and the third-party notices passed, the window opened, and each closed with exit code 0.

## Artifact hashes

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `WorldMediaWindows.exe` | 20,130,159 | `E73A3D07BB2B16A0FA19B48381CE6DCF7161AF0159E6FF552BEFDFDC9B6E47A3` |
| `WorldMediaWindows-0.1.20-portable.zip` | 15,700,296 | `F4002F496D1E2CFB580588922D8DA218C93AC5ABE5A374CFA1F1EEB7E1A9F609` |

## Boundaries

- Picture-based DVD subtitles are not shown.
- A film that needs converting takes a moment to start.
- Films resume only when longer than ten minutes.
- Files in your own folders are not added to My Playlists.
- Catalog podcasts and videos have no Tuner band of their own.
- The four Visualizer scenes held back in 0.1.18 remain held back.
