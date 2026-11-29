# Open Media Explorer v0.1.21

Finer picture controls, live TV captions and start reliability, Wikipedia
summaries and larger square artwork in Now Playing, extra-large Library cards,
and **Check for updates** in Settings.

### Video and Live TV

- **Subtitles on live TV:** the **Subtitles** menu and **C** shortcut work on live TV channels so you can switch captions off or choose a track. Channels carrying two caption sources (such as WebVTT and CEA-608) no longer show each line twice.
- **Picture fine-tuning:** the **Picture** panel now has **Full range** (with snap-to-default) and **Fine tune** (±5% brightness/contrast/saturation and ±18° hue in 0.5 steps, without snapping). Both views share the same value, and double-clicking any slider resets just that slider.
- **More reliable TV starts:** live playlists with short windows start cleanly, master playlists try alternate variants if one fails, transient server errors retry once automatically, probes avoid credentialed redirects, and relay slots wait briefly instead of dropping under burst load.
- **Channel logos:** `iptv-org` channels keep their own channel logo instead of picking up another affiliate feed's logo, and SVG logos are skipped.

### Tuner

- **Shuffle, Play next and Music options:** the Tuner bar now has **Shuffle** and **Play next** buttons (with a narrower **Source** selector to leave comfortable room). On the **Music** band, **Show** switches between **Albums** and **All songs**, and **Next** chooses whether Shuffle and Play next advance through **All in source** (your whole library or **★ My favorites**) or stay inside **This album**.
- **Automatic stop progression and cleaner bar:** finishing an album, single song or video on the Tuner's Music or Videos band automatically moves on to the next (or next shuffled) stop (unless scoped to **This album**), and the duplicate playback line above the dial is removed so playback details stay cleanly in the bottom player bar.

### Now Playing

- **Cleaner Surprise me bar with Play-for timer:** the **Surprise me** on/off switch now starts and stops discovery directly (no separate button), the **Radio**, **TV**, **Video** and **Audio** chips can be multi-selected in any combination (or left unselected for all types), **★ My favorites** is available as a source, and a **Play for** timer (`Manual`, `30 sec` to `30 min`) with live countdown plus a compact **Next** button automatically switches to a new channel when time is up.
- **Wikipedia summaries:** a translucent, scrollable plain-text summary box appears for the playing artist, film, show or channel, styled to match the UI and kept clear of docked video.
- **Larger square artwork:** Now Playing uses square 90° corners matching Library cards, with tighter margins so custom station artwork shows noticeably larger.

### Library and Favorites

- **Extra-large cards:** **Settings > Appearance > Library card size** now offers **Default**, **Large** and **Extra large**.
- **Hide card move buttons:** a toggle in **Settings > Appearance** hides the move buttons on Favorite cards for a cleaner layout with more room for titles and stream details.
- **Custom station images:** Library cards show custom station images with 90° corners and no inner border padding, and custom radio pictures load reliably on the first launch after copying a `WorldMediaWindows-data` folder.
- **Category chips by media type:** when filtering Favorites by a media type (such as Radio or TV), categories with no items in that type are hidden and chip counts reflect only that type. Under **All**, empty categories remain visible and dimmed so you can manage them.

### Computer

- **Clear Shuffle toggle and Folder shuffle:** the Computer toolbar now has a **Shuffle: Off / On** toggle that shuffles or unshuffles the active queue in place and applies to new playback. **Music > Folders** also gets a **Shuffle** button beside **Play folder**, and clicking a song in a single-file folder or in **Library > Favorites** queues the rest of the folder or favorites list instead of stopping after one song.
- **Root music folder:** when you add a single root music folder, **Music > Folders** shows its subfolders directly as picture tiles on the main screen, opening albums and songs in the right panel.
- **No empty root tiles:** root folders with no songs are left out of **Music > Folders** instead of showing as "0 songs".
- **Empty Favorites:** **Play all** and **Shuffle** stay hidden when **Computer > Favorites** is empty.
- **Docked video clearance:** browsing the Computer tab with a docked video open leaves scroll room below the list so files are no longer cut off at the top of the video frame.

### Settings

- **Check for updates:** **Settings > About** now has a **Check for updates** button that checks GitHub for a newer release and links straight to it.

Reports and requests are in [issue #6](https://github.com/aivrar/Open-Media-Explorer/issues/6)
and [discussion #8](https://github.com/aivrar/Open-Media-Explorer/discussions/8).

## Download and update

The one-file EXE is unsigned. The ZIP is the complete portable folder with the
signed Python runtime launcher. Extract the entire package and keep its files
together. The downloads are `WorldMediaWindows.exe` and
`WorldMediaWindows-0.1.21-portable.zip`.

Close the old app and back up **WorldMediaWindows-data** first. For the
single-file version, replace only the EXE and keep your data, downloads and
tools. [v0.1.20](https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.1.20)
remains available for rollback.

[Release verification](https://github.com/aivrar/Open-Media-Explorer/blob/main/docs/RELEASE_RECORD_0.1.21.md) ·
[User wiki](https://github.com/aivrar/Open-Media-Explorer/wiki) ·
[Full changelog](https://github.com/aivrar/Open-Media-Explorer/blob/main/CHANGELOG.md).
