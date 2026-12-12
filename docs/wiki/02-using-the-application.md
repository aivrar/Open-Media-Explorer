# Using the application

My Playlists, Add link, and Favorites media/local-search filters require v0.1.3
or newer. Opening on Favorites, the Tuner's **★ My favorites** source, compact
saved-item cards, and the simplified source labels require v0.1.4 or newer.
Favorites sorting and categories, the media type buttons, **Star all**, `.pls`
and `.xspf` import, the song title and Song log, station images, stream
quality, and **Back up my data** require v0.1.9 or newer. The sound meter in
the player bar and the **Tuner card size** setting require v0.1.10 or newer.
The **Visualizer** tab, **Add as: Auto**, **Move to bottom**, **Remove all
favorites** and the list of pictures that were not used require v0.1.11 or
newer. Starred songs, **Rename** for favorites, dragging favorites in **My
order**, `.json` and `.csv` import, **Pick the best stream** and **Processor
use** require v0.1.12 or newer. The **Now Playing** tab, the "!" mark on a
station that did not play, **Choose picture…** and dropping a picture on a
station's card require v0.1.13 or newer. The stream format and bitrate of
a station that has played, the volume control, the one-row player bar, the
mouse wheel steps in the Tuner, the Tuner's **Visualizer:** control
and one running copy per data folder require v0.1.16 or newer. **Picture**,
**Export...**, **Stream address...**, **Show what's playing**, audio parts,
batch EQ assignments, Q controls, Now Playing blur and **Tabs shown** require
v0.1.17 or newer. The new Tuner layout and the Picture panel's **Quality**
row require v0.1.18 or newer. The **Computer** tab and **Surprise me**
in **Now Playing** require v0.1.19 or newer. Playback following in the
Tuner, the Music, Videos and Audiobooks bands, the Computer songs panel and
group moves in Favorites require v0.1.20 or newer. Live TV subtitles, Picture
**Fine tune**, Wikipedia summaries in Now Playing, **Extra large** Library
cards, hiding card move buttons, and **Check for updates** require v0.1.21 or
newer. The built-in **Browser** tab, **Web** band in Tuner, waveform scrubber
and **LIVE** capsule, uniform **All Sources** filter bar, disposable cache
controls, and natural 2-finger touchpad volume scroll require v0.1.22 or newer.

## Window layout

The top bar is shared by every mode (the window icon and title sit in the
native Windows title bar directly above it):

- **Library**, **Tuner**, **Computer**, **Now Playing**, **Visualizer**,
  **Browser**, and **About** switch modes.
- The **Sleep** control starts or cancels the sleep timer.
- The musical note opens the **Song log**.
- The gear opens **Settings**.
- **Shutdown** asks the local runtime to stop catalog workers, artwork, media,
  downloads, recording, and FFmpeg work before the process exits.

Right-click a text field for **Undo**, **Cut**, **Copy**, **Paste** and
**Select all**.

The bottom player bar is global. It survives mode switches, so you can start a
station in Library and open Computer without interrupting playback.
Outside the Tuner, video appears above the bar at the bottom
right. It grows with the window, and the button in its top-right corner
switches between the normal
and a larger size; the choice is remembered. Audio keeps the bar visible
without showing a video element, including radio stations that stream in a
video format (HLS or DASH) but carry no picture. While the picture is open,
Library, Now Playing, About and the Visualizer panel leave scroll room
so you can reach their bottom controls. When you switch videos, the box stays
in place and shows a loading note. Library, About and Now Playing keep the
scroll room until Stop, a failed start or a switch to an item without a picture.

While a file from your Computer folders plays, the bar's artwork and song title
offer **Show in Computer**: click either one, or Tab to it and press **Enter**
or **Space**. The app opens the Computer tab on that file (its album, artist,
genre, folder or song row, a video or clip folder, or the audiobook chapter)
and clears an active search so the file is in view. For streams, or with the
Computer tab turned off under **Settings > Appearance > Tabs shown**, they are
a plain picture and title.

With video playing, open **Picture** beside **EQ** to adjust **Brightness**,
**Contrast**, **Saturation** or **Hue**. Switch between **Full range** (which
snaps near each slider's default) and **Fine tune** (±5% brightness, contrast
and saturation, ±18° hue in 0.5 steps, without snapping); both views share the
same exact value, and double-clicking any slider resets just that slider.
**Reset** restores all defaults and removes the picture filter. **Fit** offers **Whole picture**, **Fill**,
**Zoom 110%**, **Zoom 125%** and **Zoom 133%**. Pick a zoom level to crop
black bars. Fit also applies in fullscreen. **Quality** below **Fit** appears
when the stream offers at least two levels. Choose **Auto** (the default),
**Best available** or a fixed level. See [Picture quality](04-playback-eq-downloads-recording.md#picture-quality)
for how **Auto** and fixed levels work.

Under **Apply to**, choose **For this channel** or **For all video**. Channel settings are saved while the
channel is in Favorites or My Playlists. A channel outside those lists keeps
its settings for the session. Use **For all video** for on-demand video.
Backups include picture settings. **Clear local cache** removes them.
Recordings and downloads use the original stream.

The player bar keeps its controls in one row as long as they fit. As space
runs out, the title narrows first, followed by the meter, the time, the
**Record** label and the second **EQ** line. The bar uses two rows if it still
needs room. Use the collapse button on the bar to tuck it down to a slim strip
when you want extra vertical space, and click it again to restore the full bar.
Dragging the bottom player bar waveform, the Now Playing wide waveform, or the
plain range slider previews smoothly during the drag, commits one clean seek on
release, clamps clicks and drags 1 second short of the end (10% on clips under
10s), and holds natural track-end transitions while dragging so scrubbing near
the end never stutters or skips into the next file.
Point at **Record** to see why it is unavailable. If **Recorder**
is off, the hint points to **Settings > Capture & storage**. **Record audio**,
**Record video** and **Stop recording** share the same button. The recording
status has space beside it. Point at it to read the full text.
Settings, EQ and the Song log stay above the player bar and scroll inside
in a small window.

The speaker button shows a crossed-out speaker when the sound is muted or the
volume is at zero. The volume control beside it is an up button, the volume as
a number from 0 to 100, and a down button. When the bar uses two rows,
the volume control reads down, number, up. Point at it to see the volume as a
percentage: it starts at 80%, and 100% is full volume (there is no boost). A
click on a button changes the volume by 1, a held button repeats after 0.4
seconds, the mouse wheel over the control changes it by 2 per notch, and with
the control focused the arrow keys change it by 1, Page Up and Page Down by 10,
and Home and End set 0 and 100. The number and the speaker also follow a
video's own volume and mute controls.
When a radio station sends the title of its current song, the bar shows it
under the station name with a note sign, and a star beside it stars that song;
see **Song log** below. The song is shown larger and brighter than the rest of
the line, and both the song and the station name grow with the window on large
screens (the song from 14 px in a 1024 px wide window to 22 px in one about
2,800 px wide or wider).
A title too long for the bar ends in an ellipsis; point at it to read all of
it. The Tuner dial's station name grows with the window the same way.

The **sound meter** is a row of small LED-style bars beside **EQ** that move
with the sound, so you can see that a station is really playing. It has 14 bars,
from the lows on the left (about 40 Hz) to the highs on the right (about
16 kHz), and each bar keeps a falling peak segment. It only reads the sound and
never changes what you hear. It rests, with flat bars, while playback is
paused or stopped and while the sound is muted or the volume is at zero, and it
slows to about one update a second while the window is minimized. It sits beside the progress controls and gives way as
the bar runs out of room. Turn it off with **Settings >
Appearance > Sound meter in the player bar**. It also stays off when Windows is
set to show fewer animations. See
[Playback](04-playback-eq-downloads-recording.md) for when it has no sound to
show.

## Library

Library is the main browse and search surface. When you have saved favorites,
the first Library visit of a session opens on **Favorites**; the full catalog
still loads in the background for **All Sources**. Favorites and My Playlists
use compact cards so many saved items fit on screen. Favorites cards make room
for their buttons at every width.

### Search and filters

The search box accepts ordinary words such as `news`, `BBC`, or `Prelinger`.
Results appear as providers answer. Search also finds your files and labels
them **Computer**. Use **Audio** or **Video** to narrow these results.
Use the live radio and TV filters to browse stations. Other filters include:

- **Country** — ISO-style country code, for example `US` or `GB`.
- **Lang** — a language code or name, for example `en`, `eng` or `English`.
  This also works for iptv-org TV channels.
- **Year ≥** and **Year ≤** — inclusive numeric year bounds.

Search shows the first page of matches from each source. Clear what you typed
in Search, Country or Language to return to where you were. The count beside
the filters shows how many channels, stations or items match, with "so far"
while sources load. Clicking a card opens its details and keeps it in place.

### Sidebar sections

- **Browse → All Sources** shows the enabled-source pool with the same
  multi-select **All / Radio / TV / Audio / Video** chips and **Sort: Default
  / A–Z** bar as Favorites.
- **Browse → Favorites** switches to the separately persisted favorite pool.
  Its **All / Radio / TV / Audio / Video** buttons filter only favorites, and
  so do its sort buttons and category buttons (see **Favorites order** and
  **Favorites categories** below).
  Its search box searches saved titles, descriptions, and groups locally, without
  sending a provider search. This search and type choice are kept separate from
  public-catalog filters during the session. Country/language/year filters still apply.
- **Browse → My Playlists** opens imported channel lists and direct links. It
  has the same type buttons.
- **By Type** selects Radio, TV, Video, or Audio.
- **By Archive** selects one of the ten sources. Sources switched off in
  **Settings > Sources** appear dimmed below those that are on. Turning a
  source back on runs the current search for it again.

The number beside a row is the session count for the selected catalog (or the
persisted favorite count). By default the sidebar stays quiet: a source that
needs attention (rate limited or retrying) shows a small amber dot, and
hovering any source shows its status. With **Settings → Appearance → Show
technical source details** on, each source instead shows a compact status word:

| Label | Meaning |
|---|---|
| **Pull** | More catalog work is available or being scheduled. |
| **Sync** | A live snapshot is being refreshed. |
| **Live** | The source has a current live snapshot. |
| **Wait** | The source is rate limited or retrying after an error. |
| **Stale** | A prior live snapshot is still shown while refresh retries. |
| **Done** | A finite cursor reached an authoritative end. |

The full status summary above the cards groups the currently relevant sources as
**Collecting**, **Waiting**, and **Done**. Status words are intentionally short;
hovering a source exposes the longer reason.

Selecting a sidebar row changes the local filter and re-renders the collected
pool; it does not start a duplicate fetch. The background chain continues for
all enabled sources, so rapidly switching tabs cannot wipe the catalog.

### Import your own channel playlists

![My Playlists and Add link with public sample channels](<../../screenshots/v0.2.17/my-playlists.png>)

1. Open **Library → My Playlists**.
2. Leave **Add as** on **Auto**, or set it to **TV** or **Radio**. It decides
   the type of the channels that do not say whether they are radio or TV (see
   below).
3. Click **Add link**, paste the URL, optionally enter a name, and click **Add**.
   Leave **Single channel** selected for a direct stream (including HLS `.m3u8`
   or DASH `.mpd`). Choose **Online playlist** to fetch a list of channels
   (M3U, PLS, XSPF, JSON, CSV or a `.cue` cue sheet). To use a local file instead, click **Import playlist** and
   select the file, or drop the `.m3u`, `.m3u8`, `.pls`, `.xspf`, `.json`, `.csv` or `.cue` file anywhere
   on the window. A JSON or CSV list needs a `url` for each station (a CSV file
   starts with a header row such as `name,url`); `name`, `logo`, `group` and
   `type` (radio or tv) are used when given. A Radio Browser JSON export works
   as it is. A drop opens My
   Playlists and shows the result; dropped on the Tuner, new channels are added
   as the band the dial is on.
4. Choose that playlist (or **All playlists**), search titles/groups, or press
   one of the type buttons (**All / Radio / TV / Audio / Video**). Click a
   channel to play; star it to save it in Favorites, or press **Star all**.

A `.cue` cue sheet is accepted the same way. When every audio file in the sheet
is an `http` or `https` link, it imports as a channel playlist. When the sheet
names files on disk, the import says to drop it on a Computer playlist, where
those files can be matched and played.

A playlist that points to a channel list on the web can import that list's
channels. The app follows up to four links per import, one level deep. It
imports up to 5,000 channels. If a linked list cannot be loaded, its link
stays as one entry and the import message says so.

**Star all** adds every channel that is listed under the chosen playlist, type
button and search to Favorites, including channels further down that are not
drawn yet. If more than 25 of them are new, it asks first, because there is no
undo for all of them at once. It stops when Favorites holds 1,000 items. A
short message beside the buttons says how many were added, how many were
already in Favorites, and how many were left out.

**Add as** matters only for channels that do not say what they are. A mark in
the file decides: `radio="true"` makes a channel radio, and `radio="false"`
makes it TV, even when its address ends in an audio file extension. Only a
channel with no mark is radio because its address ends in an audio file
extension. For the other channels:

- **Auto** (the default) uses the type that most channels in the same file say.
  If the file does not decide (no channel says, or it is a tie), it uses TV, as
  every import did before Auto existed.
- **TV** and **Radio** give those channels that type.

When some channels had to be given a type, the import result says how many, and
with Auto it says what it chose and why, so a wrong guess is easy to fix:
choose the other type in **Add as** and import the file again. When every
channel says its own type, there is nothing to report. Auto is saved as
the type it chose, so older versions of World Media can still read the list.

Import supports UTF-8 and legacy Windows-1252 text, `#EXTINF` names, `tvg-name`,
`tvg-logo`, `tvg-country`, `tvg-language`, `group-title`, `#EXTGRP`, and `radio`
metadata. Audio filename extensions are recognized when no explicit `radio`
attribute is present. VLC-style HTTP referrer/user-agent options are accepted
when safe. Local file entries must be absolute HTTP(S) URLs; relative stream and
logo URLs in online playlists resolve against the playlist's final URL after
redirects. PLS and XSPF lists are converted to M3U when imported: XSPF track
`title` (or `creator` when there is no title), the first public web `location`,
and `image` as the logo are kept; XSPF files with a DTD or entity declarations
are refused. Unsupported entries and
duplicates are counted in the import result. It also says how many entries were
skipped because they point at this computer or a private network address, and
why. A wholly invalid list is rejected. Two entries with the same address and type are one channel when
their names are the same too. With different names both are kept. Channel IDs
stay stable when only their display names change.

**JSON and CSV lists.** A JSON list is a list of stations, or an object that
holds one under `stations` or `channels` (`items`, `entries`, `playlist`,
`tracks` and `streams` work too). Each station is an object with at least a
stream address (`url`; `url_resolved`, `stream_url` and similar names are read
too), or just the address as text. A CSV list starts with a header row that
names its columns, separated by commas, semicolons or tabs, and one column must
be the stream address (`url`). Columns for the name (`name` or `title`), the
picture (`logo`, `favicon` or `image`), the group (`group`, `category` or
`genre`), the type (`type` with radio or tv, or `radio` with true or false),
`country` and `language` are used when they are there. Capital letters do not
matter, and a space in a column name counts as `_`, so `Stream URL` is read as
`stream_url`. A CSV list without a header row is read too when its first row
holds a web address: that column is the stream address and the first other
column the name. Like PLS and XSPF, JSON and CSV lists are kept as M3U, so older
versions of World Media can still read them. When a file cannot be read, the
message says why and what to do (for example, that a CSV list has no column
for the stream address and one column must be named `url`), and for a broken
file near which line.

Importing the same filename replaces that saved playlist after confirmation.
A channel's ID is made from its type and address. So when you import a
playlist again and a channel has changed between radio and TV (for example
after you chose **Add as Radio** this time), its old favorite would point at a
channel that no longer exists. World Media therefore moves each such favorite
to the new channel (same address and same name, the other type). It keeps the
favorite's place in My order, its category and its own equalizer curve, and the
import result says how many were moved. A favorite is left alone when the
channel's name changed or the new channel is already a favorite. If the change
cannot be saved, nothing changes and the result says so.

**Remove playlist** removes only the selected imported list; it preserves the
original file, saved favorites, and current playback. It asks first, with the
playlist's name and its number of channels. If you have several playlists, first
choose the one to remove in the list that says **All playlists**; with only one
playlist, that one is meant. To change the stations of a playlist, edit your own
playlist file and import it again under the same file name. The copy that World
Media keeps is not meant to be edited by hand. Imports are snapshots:
reimport the file or add the same online link to update its entries. Links are
identified by URL, so two different links with the same display name do not
overwrite each other. A direct channel is saved without opening a connection;
availability is checked when you play it. Find your imports in
**Library > My Playlists** and starred imports in **Favorites**.

The importer is for live TV/radio channel lists, not local media files, private
network streams, DRM, provider login/cookie workflows, or Kodi/pipe-URL options.
An HLS `.m3u8` containing segments or variants is a playback manifest, not a
channel list; use **Add link → Single channel** for its public URL. Logos and streams
use the same defended relays as built-in sources. Import does not grant any
viewing or recording rights; provider terms and availability still apply.

Files and online playlist responses are limited to 8 MiB, a JSON or CSV list
to 50,000 entries, and the saved playlist document to 64 MiB, with a
visible error before saving if exceeded. These are input/storage safeguards,
not limits on the continuously collected public catalog or mounted-card window.

### Export saved stations

In **Favorites** or **My Playlists**, choose **M3U8** or **JSON** and press
**Export...**. The export follows the **All / Radio / TV / Audio / Video**
buttons, the selected playlist or category, and the search. World Media saves
a new file in Downloads each time. It counts skipped items that have no
playable address. Import the file again to get the same exported stations
with their custom names, edited addresses and backups.

### Edit a stream address

Open a station in **Favorites** or **My Playlists** and press **Stream
address...** in its details. Edit the main address or add up to five
**Backup addresses**. Press **Play** on any backup row to test or play that
backup URL directly (including unsaved valid edits) without reordering saved
streams or falling back to Main; the row updates with a live **Playing now**
badge. Press **Remove** beside **Main address** to delete the primary stream
URL and automatically promote the first non-empty backup into Main (or clear
Main cleanly when no backups remain), while keeping **Restore original**
available before saving. Press **Up** on the first backup to make it the main
address. The app remembers stream format and quality until the main address
changes. World Media validates public HTTP and HTTPS addresses before saving.
If the main address fails to start, the app tries the backups in order.
It also uses them when reconnecting. A station playing from a backup shows
a badge such as **Backup 1**. The address list marks **Playing now** and
**Last used**. Data backups keep the addresses.

When writing a playlist by hand, use a `backups` list in JSON or a
`#WORLDMEDIA-BACKUP:` line for each backup in M3U.

### Show what's playing

Turn on **Show what's playing** above the Favorites cards. As you browse
radio Favorites, the song appears on the first line and the performer on the
second when the station supplies both. Point at the title for the original
text. The app reads up to four stations at once and refreshes titles on
visible cards while Favorites is open and the window is visible. Each read uses at most 160 KiB or eight
seconds. The last titles stay on cards through refreshes, Stop and station
changes. The app tries stations again after a failed title check. The button
is off by default. A station that sends no title starts with a blank song line.

### Continuous collection and large catalogs

At startup the app fetches a page from every enabled source. It then asks ready
sources for more pages in a fair rotation. The scroll sentinel asks for another
page when the user nears the end of the mounted window. **Retry now** retries
waiting sources without changing their cursor. A source that does not answer
is tried again by itself every few minutes, and its page says so. **Check again** resets finite
sources that completed the current catalog and starts another pass.

The resident catalog is not evicted during an ordinary session. The renderer
mounts an initial 300-card window and advances it in 200-card steps; this is a
DOM/reflow safeguard, not a data discard. Items remain searchable and counted,
including sessions well above 40,000 items.

### Cards, detail, and favorites

Each card can contain artwork, title, source, year/country, license, and a star.
Artwork is lazy: the first visible/nearby cards are prioritized and off-screen
cards wait for the viewport. An item without artwork shows its initials on a
colored square (the same color every time); a logo that fails can be retried
without affecting the catalog item. Source badges, license notes and the
stream's format and bitrate are shown on the card when technical source details
are switched on. Channels from your own
playlists show no license note: the same "See provider terms" on every card
told you nothing about a stream you added yourself.

Click the card body to open its detail panel and start playback. The panel can
show:

- title and description (omitting empty descriptions and ones that only repeat
  the source/playlist badge, title, or tag list, while keeping real
  descriptions and Computer file info);
- source, country, language, compact non-interactive tag labels (deduplicated
  case-insensitively and against the header metadata), year, and license;
- **Play** or **Try next** behavior for live candidates (the player bar hides
  **Try next** automatically when no distinct next playable item exists in the
  current mode or filtered list);
- **Download** when a finite original is available;
- **Record audio/video** when the item is live and FFmpeg is ready;
- a link to the provider's **Source** page.

A station's stream format and bitrate show as one short label, for example
"MP3 · 128 kbps": in the detail panel, in the tooltip of its card in the
Library and the Tuner ("Stream: MP3 · 128 kbps"), on the Library card when
technical source details are on (on the Tuner card in a short form, such as
"AAC+ 320k · My Playlists"), and in the player bar's tooltip. Radio Browser
lists them for its stations. Since v0.1.16 the app also remembers what a
station's own stream said the last time it played, so a station from another
source, a playlist station for example, shows them after it has played once.
HLS now gets a stream line too. Video can show resolution, frame rate, codec
and bitrate. See
[Playback](04-playback-eq-downloads-recording.md#stream-format-and-other-streams).
The detail panel of a Radio Browser station has an **Other streams** button that
lists other Radio Browser entries for
the same station (same name and same homepage) with a **Play** button each.
A station without a homepage lists stations with the same name, which may be
different stations. **Pick the best stream** set to **Auto (verified)** (see
Content below) uses one of these entries on its own only after it passed every
check, which takes two checks a few minutes apart that each find both streams
playing the same song (a different song each time), so it works only for a
station that announces song titles; same-name-only entries are never used. Items from your own
playlists have no station id, so the button is not offered for them.

Click the star on a card, detail panel, or player bar to add/remove a favorite.
Favorites retain stable item identity and favorite-scoped EQ. Short-lived local
artwork and media relay URLs are deliberately removed before persistence and
resolved again on a later launch.

![Favorites with categories and a station's details](<../../screenshots/v0.2.17/favorites.png>)

### Favorites order

In **Favorites**, the **Sort** buttons choose how the list is shown.

- **My order** is your own order. New favorites go to the top. Each card has
  four small buttons in a 2 x 2 block: **Move to top**, **Move up**, **Move
  down** and **Move to bottom**. A button that cannot move the card, such as
  **Move up** on the first card, does nothing. When a type button, a category
  or the search box is hiding some favorites, up and down swap the card with
  the next favorite you can see, and the top and bottom buttons put the card
  before or after all the others.
- In **My order**, Ctrl+click toggles cards in your selection and
  Shift+click selects a range. Drag the selected cards or use the **Move**
  buttons to move the whole group in the same order.
- Drop favorites between cards, at the end of a row, or above or below the
  list. A marker shows where they will land. Hold the pointer near the
  top or bottom to scroll while dragging. Scrolling resumes when the
  pointer comes back into the window. You can also use the **Move** buttons
  from the keyboard. Dropping a playlist file still imports it.
- **A-Z** sorts by name, and numbers count as numbers, so "Radio 2" comes
  before "Radio 10". It only changes how the list is shown. Your own order is
  kept, and **My order** brings it back exactly.

The Tuner's **★ My favorites** source and its category sources follow the same
choice. It is saved with your settings.

With **Settings > Appearance > Show technical source details** on, the cards
in **My order** are a little wider, so the source badge fits whole beside the
**Move** buttons.

### Rename a station

Open a favorite's detail panel and press **Rename** to give it a name of your
own, up to 80 characters. Type the name and press **Save** (or Enter);
**Cancel** or Escape closes the form without a change. Leaving the name empty
brings back the original name, and so does **Use original name**, which the
rename control shows once a favorite has a name of your own. The rename
control shows the station's original name when you edit the name.

The new name is shown everywhere that favorite is: the Library cards, the
Tuner's dial and station list, the player bar, the song log and starred songs (for
songs heard from then on), and the favorites `.m3u8` files in a backup.
**A-Z** sorts by it, and the Favorites search finds a renamed favorite by
either name. A station picture named after the station's own name still
belongs to it; without one, a picture named after the new name is used.
Lookups in the station directory, such as **Other streams**,
always use the station's own name. Rename works for any favorite, radio or TV.
Only favorites can be renamed; remove the favorite and its name goes too.

### Favorites categories

Sort favorites into your own categories, such as "Rock" or "Talk". In
**Favorites**, choose **+ New category** in the second row of chips, type a name
(up to 40 characters) and press Enter. Each favorite card has a small tag
button: open it to put that favorite in a category, take it out (**None**), or
make a new category and put the favorite in it in one step. A favorite is in at
most one category. Type and category chips with no results are dimmed. Click a
category chip to see only its favorites (it works
together with the type buttons, the search box and both sort orders, and the
move buttons work inside it); **Uncategorized** shows the ones in none. The
chosen chip offers **Rename** and **Delete**; deleting a category keeps its
favorites. In the Tuner each category with favorites appears on the **Source**
list after **★ My favorites**. In a backup, a favorite's category becomes its
group in the favorites `.m3u8` files. Categories are kept in
`profile-preferences-extra.json` beside `profile-preferences.json`, so an older
version of World Media still reads your favorites (without their categories).
**Clear local cache** removes them with the rest of your favorites.

### Did not play last time

When the last try to play a favorite or a My Playlists station failed (none of
its streams worked, or the last of them did not begin within 30 seconds), its
Library card and its entry in the Tuner station list show a small red **!**. Point at
it, or open the detail panel, to read "Did not play last time (date). It is
tried again when you play it." The mark never stops you: press Play as usual,
and it goes as soon as the station plays. Stopping a station, choosing another
one before it starts, a start Windows or the browser holds back until you
press Play, or closing the app does not count as a failure. A station with
more than one stream is only judged once every stream has had its turn.

A failure caused by your connection, not the station, is not marked either.
Nothing is marked while Windows reports no connection, or when the station's
address could not be looked up at all. When a station could not be reached,
World Media marks it only if something on the internet answered within the
last minute, or if a small check (Radio Browser's short statistics page, at
most once every 30 seconds) gets an answer; otherwise nothing is marked. The
check never holds up a play. A result still waiting for the check is dropped
if that station plays meanwhile, if you clear the cache, or after two minutes. Stations you have not saved are not marked. The
marks are kept only on this computer, at most 2,000 of them, are not part of
a backup, and **Clear local cache** removes them.

### Remove all favorites

**Remove all favorites** is at the end of the sort row in **Favorites**. You can
press it only while you have favorites. It asks first and says how many it will
remove, for example "Remove all 12 favorites? This cannot be undone. To keep a
copy, first use Back up my data in Settings > Storage." Nothing is removed
without a yes. It removes the favorites and their own equalizer curves. Your
category names and your other settings stay. If the list cannot be saved,
nothing is removed and a message says so. In the one case where the curves
could not be put back, the favorites stay but now use the main equalizer, and
the message says that too. To remove just one favorite, press its star.

## Tuner

The dial is on the left and the list is on the right. Open the Tuner while
something plays and it follows playback without interruption. When the item
has a band, the Tuner opens on its band, list and dial stop. It keeps
following until you turn the dial or switch bands.

1. Choose **Radio** or **TV** and filter by **Country** and **Source**.
   When Computer is shown and has matching files, **Music** tunes one stop
   per album and follows each track on the song line. **Videos** tunes each
   film and episode. **Audiobooks** tunes each book and resumes playback.
2. Pick **★ My favorites** in **Source** to tune starred stations or files
   in the current band. Star your files from Computer or the Tuner. On Radio
   and TV, a category such as **★ Rock** uses the order chosen in Favorites
   (**My order** or **A-Z**). The favorites choice is remembered.
3. Drag the dial, use the wheel over it or focus it and use the arrow keys.
   The dial wraps at the ends and starts only the stop it settles on.
   Use Enter or Space to play. The wheel over the list scrolls the list.
4. Click a list entry to play it. With the list focused, use the arrow keys
   to move through the rows, Home or End to jump to the first or last
   entry, and Page Up or Page Down to move a page. Press Enter or Space to
   play the focused entry.

The dial shows the stop's place in the list ("12 of 80"). Point at its name
to read it in full. The dial glows when it can turn and the pointer is over
it. The first stop is at the top.

Only the playing stop is highlighted. Clicking a stop already in view
leaves the list in place. Live entries show their source, country and
radio format and bitrate when known. Stars mark favorites on the dial and
in the list. The list fits whole rows and uses two columns when there is
room. Its caption shows how many entries are listed. In **★ My favorites**
on Radio or TV, it can also show how many are on the other live band,
for example "19 favorite stations · 17 more in TV".
Point at the caption for details. A playlist station imported as TV
appears on the TV band. Import the playlist again with the right **Add as**
choice to move it.

**Settings > Appearance > Tuner card size** sets list entries to **Small**
(the default), **Medium** or **Large**. Medium and Large show your own
picture for the station, its logo or its initials. Artwork loads for
visible entries once the list rests.

Use **Stations** and **Tone knobs** in the Tuner bar to show or hide the
list and the three knobs. Both choices are remembered. **Stations** starts
on and **Tone knobs** starts off. The knobs sit below the dial, labeled
**Bass**, **Treble** and **Loudness**. Point at one for its value and where
it saves, for example "Bass · main EQ · +2 dB". Drag or use the wheel to
adjust it. With the knob focused, use the arrow keys for small changes,
Page Up or Page Down for larger changes, and Home or End for the limits.
Double-click or press Backspace or Delete to set the knob to 0 dB.
Bass and Treble adjust the low and high EQ bands. Loudness adjusts EQ
preamp. Changes save to the playing favorite's EQ or to the main EQ.

![Tuner - the dial, tone knobs and station list](<../../screenshots/v0.2.17/tuner.png>)

![Tuner - the dial turning beside the station list, with tone knobs below](<../../screenshots/v0.2.17/demo-tuner.gif>)

On any band, playing video sits at the top of the right column with the
list below. Other playing items show their name and cover. While a video
loads or after **Stop**, the picture area shows its art or initials, name and
**Loading…** or **Stopped**. Band buttons keep their width. Hide the list
for a larger dial or a larger picture beside the dial.

![Tuner on the TV band with a channel playing above the list](<../../screenshots/v0.2.17/tuner-tv.png>)

![Tuner on the Music band with the album stops](<../../screenshots/v0.2.17/tuner-music.png>)

![Tuner on the Videos band with the film and episode stops](<../../screenshots/v0.2.17/tuner-videos.png>)

The **Visualizer:** control in the Tuner bar sets the background strength
from 0 to 100 during music, TV and video playback. The default strength is
8. A click or arrow key moves it by 1, and a wheel notch by 2. Set it to
0 to turn the background off. Press up from 0 to turn it on. The Settings
switch also turns it off and keeps the level for next time. Accept the
flashing notice in the Visualizer tab first.

![Tuner with the Visualizer drawn behind it](<../../screenshots/v0.2.17/tuner-visualizer.png>)

Stations appear as each live source answers. A source that does not
answer within 20 seconds is marked unavailable. If no stations load,
read the message in the list and press **Radio** or **TV** to try again.

## Computer

Use **Add folder...** to choose a folder with music, films, shows or audiobooks.
You can add up to 200 folders. The app includes their subfolders and reuses
what it read from unchanged files on the next scan. Disconnected folders
stay in the list. Use **Locate...** to point to the new location after a move
or drive letter change.

**Ctrl+Click** and **Shift+Click** select rows in **Songs**, **Favorites**,
**Playlists**, **Videos**, **Audiobooks**, and folder trees. A selected row
shows its full highlight at once, while the pointer is still on that row.

- **Music** has **Albums**, **Artists**, **Songs**, **Genres** and **Folders**.
  Click an album, artist, genre or folder tile to open its songs on the
  right. The tiles stay in place. Open subfolders inside the panel.
  A subfolder row also has an **Expand folder** button (it reads **Collapse
  folder** when that row is open). Expanding shows nested subfolders and tracks
  in place. Nested rows shift their star, track number, title, and icons
  inward by a blank left gutter (32 px per level, up to 96 px, and smaller
  on a narrow panel) with a 1 px vertical guide, so Length stays aligned.
  An expanded subfolder header uses the theme accent (label, icon, chevron,
  song count, hover, and keyboard focus). A collapsed subfolder row stays
  neutral. Clicking the folder name or the rest of the row still opens that
  subfolder.
  When the folder contains subfolders, **Expand all** / **Collapse all** sit
  beside **Rescan** and **Close**. **Always expand subfolders** sits in the
  Computer toolbar beside **Shuffle all**, only in Music **Folders**. It is
  remembered. While it is on, a folder you open, a subfolder you drill into,
  and a rescan all start expanded.
  Once you open something, the panel stays on it: a new track, another view or
  another tab does not move it to the playing music, and each of these views
  keeps its own open tile. **Close** returns to the **Your music** overview.
  Until you open something, the panel follows what is playing.
  Audio files shorter than two seconds, such as CD pre-gap files, stay in
  **Folders** and are left out of Albums, Artists, Genres, Songs, search and
  queues.
- **Videos** has **Movies** with posters and a details panel, **Shows** by
  season, **All videos** and **Folders**. When a folder contains both
  subfolders and loose video files, both panes keep a steady split height
  regardless of docked video size (Off, Small, or Large) while preserving
  bottom scroll clearance inside the files list.
- **Audiobooks** shows chapters when available. Open the book to continue
  where you stopped. On the book detail page, the conditional **Resume**
  button sits to the right of **+ Bookmark** and saved bookmark chips so
  actions stay in place, and clicking **Play** never flashes **Resume** while
  loading.
- **Favorites** shows your starred files. Use the star button or press **F**
  on a song, album, artist, film or show. Starred files also appear in
  **Library > Favorites** and under **My favorites** on their Tuner band.
  Stars follow files the app can match after a move or rename.
  Drag a starred file, or several selected files, inside this list to set
  your own order, or press **Alt+ArrowUp** and **Alt+ArrowDown**. That order
  is saved with your settings and in a profile backup. Drop a track, a
  selection, a folder, an album, an artist, or a **Recently added** card on
  the **Favorites** pill to star those files. A file that is already starred
  is left as it is.

Beside **Favorites** on the same bar, **+** starts a session playlist. The new
list lives only in memory and is gone when you close the app, unless you click
**Lock**, which saves it with your settings (and so in a profile backup).
**Unlock** makes it session-only again. Open a playlist to rename it, reorder
tracks, and press **Play** or **Shuffle**. **Ctrl+Click** and **Shift+Click**
select several songs; drag one song, the selection, or a whole folder, album
or artist onto a playlist pill or onto **+**. Drop a `.cue` file on a playlist
or use **Import .cue**. The sheet is matched to audio files already in your
library, including several tracks in one file (`INDEX 01` at 75 frames per
second, with `INDEX 00` pregaps). Playing a track seeks to its start and moves
on when that track ends.

Dragging a song, a selection, or a folder inside Computer does not raise the
hint **Drop a playlist file (.m3u, .m3u8, .pls, .xspf, .json, .csv or .cue) to
import it into My Playlists**. That hint is for a file dragged in from outside
the app. It clears when you drop, when the drag ends, when you press Escape,
or when the pointer leaves the window. The open playlist fills the height of
the Computer view, and its track list scrolls in that space. Dragging a song
or folder across **Search** or the playlist rename box leaves the text there
as it was. The track count on the active playlist pill uses the same text
color as **Music**, **Videos**, **Audiobooks**, and **Favorites**, including
on Studio - Amber & Teal.

Dragging a track, or several selected tracks, inside the open playlist moves
those rows to the line under the pointer. That reorder shows only the
horizontal insertion line. The Playlists panel and its header stay
unoutlined. Several cue slices from the same audio file move together. A drag
that starts outside the playlist still adds tracks at the end, and highlights
only the inner track list, with rounded corners, including when the drop is a
`.cue` file. **Ctrl+Click**, **Meta+Click**, and **Shift+Click** select
cleanly. Click **x** on a selected row, click **Remove selected (N)** in the
header when two or more tracks are selected, or press **Delete** or
**Backspace** to remove every highlighted track. **Delete** and **Backspace**
leave the letters in **Rename** and **Search** alone. Each row shows its
length, including the length of a cue slice, a drag grip, and a compact **x**.
**Alt+ArrowUp** and **Alt+ArrowDown** move the selection up or down. The
playlist title shows a dashed underline when you point at it, and a pencil
beside the title opens rename with the whole name selected. **Enter** keeps
the new name, **Escape** puts the old name back, and clicking away keeps the
new name without taking a click meant for another playlist pill. **Recently
added** album cards, **Recently added** movie cards, and audiobook cards
while Audiobooks is sorted by **Recently added** drag onto a playlist pill,
**+**, or the open playlist.

Music and Video **Folders** show picture tiles. They pick the folder's own
picture, a track's cover or a subfolder's picture, in that order. Rescan
folders scanned earlier to fill in the pictures; rescanning a single folder
refreshes only that folder's (and its ancestors') thumbnails without reloading
or flashing untouched folder cards. Folder breadcrumbs keep long
names on a single truncated line (`24ch` for parent folders, `36ch` for the
current folder) with full path/name tooltips on hover.

Folder and album covers are cached on disk, so they show at once on repeat
visits. A drive or share that is not connected keeps showing its cached
pictures, while its files cannot be played until it is back.

![Computer Albums with the songs panel open](<../../screenshots/v0.2.17/computer-albums.png>)

**Search** in Music works the same in **Folders**, **Albums**, **Artists** and
**Genres**: one fast search across all four. Folder results show their parent
path so folders with the same name can be told apart. When the words you typed
also match in another view, **Also in:** pills name those views with their
counts; click one to jump there with your search kept.

![Computer Folders with picture tiles](<../../screenshots/v0.2.17/computer-folders.png>)

![Computer Videos showing Movies with posters](<../../screenshots/v0.2.17/computer-videos.png>)

A local video opens straight away at 16:9 behind the same dark loading veil as
live TV, and the veil lifts when the picture is ready.

![A film playing beside its details in Computer](<../../screenshots/v0.2.17/computer-film.png>)

![Computer Audiobooks with a book and its chapters](<../../screenshots/v0.2.17/computer-audiobooks.png>)

Search or sort the list and use **Play all** or **Shuffle**. **Previous**,
**Next** and automatic advance skip unreadable files. The player prepares
the next album track so it can start as the current one ends. The cover
stays visible in Now Playing and the player bar between tracks.

Start a film even while another is opening. A slow conversion shows a
loading note while it finishes. Videos with a saved resume position show a
standalone **Resume HH:MM** button directly on their row or card; clicking
**Resume** continues from where you left off (with a three-second lead-in),
while clicking the video row starts from the beginning (`0:00`). The app
handles large collections (tested with 50,000 files).

The player can read MP3, AAC / M4A, FLAC, PCM WAV, Ogg Vorbis and Opus
directly when it supports the file. FFmpeg prepares other formats for playback
with seeking. Examples include AIFF, ALAC, APE, WavPack, DSD, WMA, AC-3 and
DTS for sound, and MPEG-2 / DVD VOB, AVI, WMV, HEVC and other MKV or MP4
variants for video. Video conversion uses the graphics card's encoder when
available. The app can rebuild the timeline for DVD VOB files with restarting
timestamps, for the true length and exact seeking. Use an existing capable
FFmpeg pair or confirm the install in Settings.
[FFmpeg management](04-playback-eq-downloads-recording.md#ffmpeg-management)

An optional **MPV video engine** sits directly under FFmpeg in **Settings**.
**Install MPV**, **Cancel**, and **Remove** manage the add-on, into a
**Portable** folder beside the app or a **User folder**. The download is the
official Windows x86_64 build, checked with SHA-256 before it is unpacked.
**Use MPV for local videos** (`settings.useMpvForLocalVideo`) is on by
default when MPV is installed, and the choice is kept across restarts and
profile backups. Local video then plays inside the window: hardware decoding
for MKV, HEVC, 10-bit, AV1, AVI, and DTS, AC3, or FLAC audio, instant
scrubbing, audio-track and subtitle switching (ASS, SRT, PGS, and VTT,
embedded or sidecar), resume bookmarks, and double-click fullscreen across
every tab that shows the video dock (Now Playing, Computer, Tuner, Library,
Archive, Books, Podcasts, and TV). Overlays, dialogs, Settings, and the
Browser tab hide the MPV surface and return keyboard focus. When MPV
is off, not installed, or you are in a plain browser, playback uses the
built-in player instead.

Open **Subtitles** in the player bar to choose text subtitles. The app reads
.srt, .vtt and .ass files beside the film or in a **Subs** folder, embedded
text subtitles inside MKV and MP4 containers (including legacy non-UTF-8
encodings such as Windows-1252, CP1251, and CP1250, ASS line-break quirks, and
converted HLS video playback), and WebVTT/SDH caption tracks on online HLS VOD
movies (clearing stale tracks when switching to subtitle-free streams). **C**
turns subtitles on or off. Picture-based
DVD and Blu-ray subtitles are unavailable. Use **Audio** to switch sound
tracks, such as stereo, 5.1, another language or commentary. The app remembers
your choices per film and by language.

Leave the Computer tab and come back and every list and grid returns to the
exact row or tile you were on, down to the pixel offset. This holds in Songs,
Albums, Artists, Genres, Folders, Movies, All videos, Shows, Favorites,
Audiobooks, Authors and book chapters, even when no row is focused or the
playing track changes while you are away. If the list got shorter in the
meantime, the view settles on the nearest place that still exists. Back,
Escape and keyboard navigation work as before.

The **Music**, **Videos**, **Audiobooks**, **Favorites**, and session playlist
buttons, and Music's **Folders**, **Albums**, **Artists**, **Genres**, and
**Songs**, each keep their own scroll place when you move between them. The
spot does not drift at 100% or 175% display scaling. A new search starts at
the top. After a rescan, a saved place that no longer fits settles on the
nearest place that still exists.

When a grid changes its number of columns, for example after you resize the
window or switch the video size, the items that were at the top stay at the
top.

Each folder, album, artist and genre song list in the right-hand panel also
keeps its own place. Open another tile, close the panel, or switch to another
tab and back, and the list returns to where you left it. The app keeps the 200
most recently saved lists while it is open.

Large lists show a slim **A-Z index** beside them: **#** for numbers and
symbols, then **A** to **Z**. It appears for 24 or more items sorted
alphabetically, in Music (Songs, Albums, Artists, Genres, Folders), Videos (All
videos, Movies, Shows, Folders) and Audiobooks (Books, Authors, Genres,
Folders). Click a letter to jump, or drag along the index to scrub; the
highlighted letter follows as you scroll. With a letter focused, **Up** and
**Down** move to the next letter that has items, and **Home** and **End** go to
the first and last. A leading "The " is ignored, as in the sort order. The index
steps aside in other sort orders and in search results for Artists, Music
Genres and Folders. In Folders it covers the folder tiles, not the file list.

## Now Playing

**Now Playing** shows whatever plays now, large: the station or item picture
(your own station picture when you have one, else its artwork, else the same
initials tile the cards show), its name (your chosen name for a renamed
favorite) and, for a favorite, its category. A star
beside the name adds it to or removes it from your favorites. For radio and
other live audio, the song announced is shown in large type, with the same star as
the player bar (shown only when the title looks like a song) and **Copy**;
when the station announces no title, the tab says so. **Stream details** lists
what the app already knows: the source, the type, the format and bitrate of
the stream that plays, including remembered **Format** details for playlists
and HLS, the **Better stream** line of **Pick the best stream:
Auto**, the country and language when the item has them, and how long it has
played (only time with sound counts, not connecting or buffering; a pause is
marked). Below the song a large
copy of the sound meter moves with the sound (the setting **Sound meter in the
player bar** switches only the small one); like the small one, it rests with
flat bars when there is no sound to show, and it stays still when Windows is set
to show fewer animations. When muted, the large meter turns red and reads
**Muted**, which screen readers announce. **Settings > Appearance > Now
Playing background blur** sets the background blur. Play, pause and stop stay in the player bar, and a TV channel or video
keeps playing in its own square. With nothing playing, the tab says so and
offers the Library and the Tuner. Turn on **Surprise me** to play a random
pick from your enabled sources, even while a file from Computer plays. The
button appears when a catalog source is switched on.

When the audiobook or audio file from **Computer** that plays has more than one
embedded picture, the cover always starts on the first picture in the file, the
same one the grid cards and the player bar show. Hover the cover, or tab to it,
and quiet **<** and **>** arrows appear with a **1 / N** counter. They page
through the embedded pictures with wrap-around, the blurred background follows
the picture, and the next track starts again on its first picture.

![Now Playing with the cover, song title and stream details](<../../screenshots/v0.2.17/now-playing.png>)

The information beside the cover is centered top to bottom, whether one, two
or all three of its parts are shown. In a short window the Wikipedia box gets
smaller first.

When you open the tab, the Wikipedia box keeps its room while the entry loads,
so the page does not jump, unless the last lookup had nothing to show. If no
article is found, that room can stay blank until the track changes. With
**About (Wikipedia)** off, it takes no room.

The large sound meter has 16 styles, such as Classic LED, Analog VU needle,
Stereo Rails, Arc Gauge, Dot Matrix and Waterfall. The **Customize sound
visualizer** button by the large meter opens **Customize meter**, where you
choose its **Style**, **Colors**, **Bands** and **Peak hold** and see each
change at once. Clicking the small meter in the player bar steps through the
styles.

![Now Playing with the large sound meter and its style picker](<../../screenshots/v0.2.17/now-playing-meter.png>)

The **Now Playing options** button at the top right opens one popover with **Background**
(**Off**, **Cover**, **Visualizer** or **Cover + Visualizer**), **Cover
strength**, **Cover blur**, **Visualizer strength**, and switches to show or
hide **File / stream details** and **About (Wikipedia)**. When **About
(Wikipedia)** is enabled and media is playing, you can also use the subtle
`...` menu on the Wikipedia card or **Change Wikipedia article...** in Now
Playing Options to paste an English Wikipedia URL or exact page title to pin
the right article for that artist or media topic (or reset back to automatic);
overrides are saved in profile settings and included in backups.

![Now Playing Options popover](<../../screenshots/v0.2.17/now-playing-options.png>)

![Now Playing centered beside the cover, with the live sound meter](<../../screenshots/v0.2.17/demo-now-playing.gif>)

## Visualizer

The Visualizer shows pictures that move with the sound of whatever is playing:
139 scenes, 59 post effects, 55 overlays, Clip Scenes (video clips mixed or
blended with the scenes, including Frame-Diff Neon, Silhouette Mask, Channel
Surf TV Static, and Bar-Locked Clip Loops), 3D Overlays (with 32-bone GPU
rigged dance routines across 35 live bone families -- humanoid dancers, facial
and skull rigs, mechanical/prop rigs, and organic/creature rigs documented in
[3D_RIG_BONE_NAMES.md](../3D_RIG_BONE_NAMES.md) -- 16 selectable dances plus
Live Mix and Hardstyle Mix,
independent multi-dancer choreography across multi-copy formations and
multi-person `.glb` rigs (including `g1:`/`g2:`/`g3:` performer prefixes),
grounded foot physics, calibrated natural-tempo dance routines with lively
lower-body and hip articulation, clean silhouettes, solid skinned limbs,
non-obtrusive Scale (`35%-150%`, with occasional foreground close-up passes
above `100%`)/Placement/Blend stage controls,
bundled rigged **`Built-in (N)`** models expandable on demand via the **Get 3D
Packs** drawer (21 themed GitHub release bundles totaling 2,000 animated models
with streaming progress, cancel, SHA-256 and strict zip/GLB validation, and
one-click update/remove into persistent `WorldMediaWindows-data/models3d-packs/`,
plus clickable **Folders** filter pills for downloaded packs and `Starter
Built-ins`), a `Saved (N)` favorites pool, and recursive local
`My 3D Folder (N)` support up to 4 levels deep and 5,000 `.glb` models (with
per-subfolder `manifest.json` support, space-friendly folder names, strict
symlink/junction/path-traversal protection, an automatic **Folders** filter pill
bar (`All (N)`, per-folder pills with counts, `Top folder (K)`) filtering both
the scrollable model list and Free-Flow shuffle immediately, folder badges on
rows, and Saved/Hidden persistence up to 240-character paths)), One-Click
Shows & `OME-SHOW-1:` share codes, **The Conductor** build-up/drop choreography,
beat-aware In-Scene Track Toast, clean Fullscreen (`F` / double-click) with
quantized VJ Stage shortcuts (`N`/`P`/`C`/`O`/`X`/`M`/`H`/`S`/`?`, `T` Tap
Tempo, `B` Beat 1) and PNG Snapshots, direct **Beat & Music Controls**
(Pre/Post-EQ tap, Reactivity, Energy Lock, Bluetooth Audio Offset), a shuffle,
and favorites of its own. It shows moving, flashing pictures, so a notice about
photosensitivity comes first. It loads only when you open the tab and costs
nothing while the tab is closed, unless you turned on the setting that shows it
behind the Tuner.
It has its own page: [Visualizer](09-visualizer.md).

Since v0.2.42 the **Get 3D Packs** drawer offers 21 themed packs with 2,000
animated models (about 3.6 GB in all, 63-289 MB per pack): the AAA Sculpted
Showcase (talking heads and heroes, wildlife and sea life, aircraft), the Sculta
Classics and Duos/Trios, Toon Kit Characters, and Creature Kit Animals and
Dragons. Install only the ones you want. Up to 5,000 models can be listed at
once and a `manifest.json` may be up to 5 MB, so all the packs fit alongside
the starter models and a large `My 3D Folder`. External network sources are
still capped at 24 models per site.

## Browser

The **Browser** tab embeds an isolated WebView2 web view inside the window so
you can open public web radio, video, and music pages without leaving World
Media. It runs in its own profile (`webview2_browser_data\`), separate from the
app's local server and settings, and blocks loopback and private-network URLs.

![Browser tab with Pinned Shortcuts and Web Favorites Dashboard](<../../screenshots/v0.2.17/browser-home.png>)

- Opening the **Browser** tab (or clicking **Home**) shows the **Web Favorites
  Dashboard** with your **Pinned Shortcuts** strip and a searchable, categorized
  organizer for all saved web pages (**Cards** or **Compact** views, **Select**
  for bulk category assignment, pinning, renaming, and **Open in Library**).
- Use the address bar, **Back**, **Forward**, **Reload**, and **Home** to
  navigate public HTTP(S) pages.
- Toggle **Shield** to block third-party ad and tracker domains (with a live
  per-page block counter) without interrupting primary media playback.
- Click **☆ Favorite** to save a page into one or more named Favorites lists
  (shared live with **Library → Favorites** and the **Tuner → ★ Favorites** and
  **Web** bands). Click **Scan page** on playlists, channels, or guides to
  batch-save multiple links with thumbnails.
- Windows WASAPI Process Loopback feeds live Browser audio into the
  **Visualizer** and the LED **sound meter**, while compatible web media routes
  through World Media's ten-band **EQ** (DRM and no-CORS streams play untouched
  and display **Direct** in the EQ status).
- Play, Pause, Stop, Mute, Sleep Timer, and hardware Media Session keys control
  active Browser playback from the persistent bottom player bar, and switching
  to a native radio, TV, or local Computer item hands off audio cleanly.
- Open the **⋯** menu to add a custom URL, restore starter shortcuts, or clear
  Browser cookies and site storage after confirmation. You can hide the Browser
  tab under **Settings → Appearance → Tabs shown**.

![Tuner on the Web band with saved web stops](<../../screenshots/v0.2.17/tuner-web.png>)

## About

About is a static reference page. It lists the ten sources, their media types,
capabilities, home links, rights notes, privacy guarantees, app version, hls.js
and dash.js notices, a **Processor use** section that explains the levels of
that setting (see **Processor use** below), the **Visualizer credits** for the
shader code the Visualizer borrows, and optional FFmpeg licensing information.
The counts on About are descriptive; live counts belong to Library.

## Settings

Open Settings with the gear. Changes that say “immediately” apply without a
restart; the local server port is explicitly marked **for next launch**.

![Settings](<../../screenshots/v0.2.17/settings.png>)

### Appearance

- **Theme:** System, Dark - Teal, Light, Midnight - Blue, Forest - Green,
  Ember - Orange, Amethyst - Violet, Synthwave - Cyan & Magenta, Sunset -
  Coral & Gold, Nordic - Emerald & Frost, or Studio - Amber & Teal.

  ![The Light theme](<../../screenshots/v0.2.17/theme-light.png>)

- **Default mode on launch** offers **Library**, **Tuner** or **Computer**.
  Library opens if your saved start tab was removed.
- **Tabs shown** hides individual tabs. Library is always visible. If you hide
  the tab you are on, the app opens Library.
- **Now Playing background blur** offers **Off**, **Light**, **Medium**
  (the default) and **Strong**.
- **Tuner card size:** Small (default), Medium or Large. Medium and Large show
  each station's picture in the Tuner's station list. Updates immediately.
- **Library card size:** Default, Large or Extra large. Updates immediately.
- **Hide favorite move buttons:** hides the reorder arrow buttons on Favorite
  cards for a cleaner layout with more room for titles and stream details.
  Updates immediately.
- **Sound meter in the player bar:** on by default. Shows the small bars beside
  EQ that move with the sound. Updates immediately.
- **Show the Visualizer behind the Tuner:** off by default. After you accept
  the flashing notice, it draws the Visualizer behind the Tuner during music,
  TV and video playback. Use **Visualizer:** in the Tuner bar to set its
  strength. See
  [Visualizer](09-visualizer.md).
- **Show technical source details:** off by default. Turn it on to see the
  per-source status words (Pull, Wait, Done, Live, Stale), boxed source badges
  and license notes on cards, and on station cards the stream format and
  bitrate (such as MP3 · 128 kbps) once a station has played or its directory
  lists them. With it off, a source's status and a station's format and bitrate
  still show on hover.

The native title bar starts in the saved theme and follows theme changes
immediately, including on Windows 10 (where only its dark/light mode can be
set, not the exact palette color).

### Playback

**Volume levelling** applies to music from Computer. Choose **Off**,
**Track** to even out songs or **Album** to keep the loudness differences
between songs on the same album. With levelling on, **Pre-amp** adjusts
the overall level. The app uses ReplayGain tags or measures untagged songs
in the background, one song ahead.

### Content

**Show explicit/NSFW content** is off by default. Turning it on is a deliberate
user gesture and reveals provider-marked items with a visible rating label. It
does not relax URL validation, redirect checks, private-network blocking,
malformed-schema rejection, or Owncast verification. Turning it off hides
marked items everywhere while keeping saved favorites as non-revealing
placeholders.

**Pick the best stream** in Settings explains each choice under "When a station
or channel lists several streams:".

- **Off** tries the first two listed streams together and plays whichever
  answers first.
- **Listed streams** (the default) starts with the best listed stream and
  tries the next if it fails or is slow to start.
- **Auto (verified)** does the same and looks for a better stream in other
  radio directory entries. It can use one on a later start if both streams
  match on two different songs.

**Listed streams** ranks the streams by what the directory reports. For TV
it puts the largest picture first (1080p before 720p). For radio it puts
the highest bitrate up to 320 kbps first, with Opus or AAC before MP3 at
the same bitrate. Lossless streams are tried last. If the
best stream does not connect, the next one is tried, and the station's own
stream always keeps a place in the list. The best stream gets six seconds on
its own; if it has not started by then (or fails sooner), the next one is tried
as well and whichever starts first plays. A stream can also connect and then
never begin (its list of parts answers, its sound or picture does not): then
the streams not tried yet get their turn, in the same order, as soon as the
player gives up on it and at the latest 30 seconds after it connected. A stream
that has begun (it started playing and moved on) is not cut off at 30 seconds:
it gets 10 seconds from when it started to play one full second, and only if
it does not is the next stream tried. Once it has played a full second, a later
interruption is handled by the player's usual reconnecting, not by trying other
streams.
With **Off**, the remaining streams are tried if both first choices fail.
Playing preserves the address a favorite is saved with.

**Auto (verified)** does the same and, for a Radio Browser station, may also
use another directory entry of the same station, but only when there is
evidence that it is the same station and really better. It never delays a
start and never looks anything up before one. After a station has played for
about 45 seconds (counted from when its sound starts, not from when it
connected), a check runs in the background:

- the entry must have the same name, the same homepage, the same country (both
  must give one) and a stream address on the same site as the station's own
  stream (on shared hosting such as github.io, the very same host). This only
  narrows the choice; the content check below is what proves it is the same
  program. An https station is never moved to plain http;
- the directory's own last check of the entry must have passed, and the entry
  must have been unchanged for at least 30 days, with some votes or plays;
- both streams are then opened briefly (at most 8 seconds in all, a limited
  amount of data, one check at a time). Both must say their format and
  bitrate, the other stream's must be what the directory lists and better than
  the station's own, neither may be redirected from https to plain http or off
  the station's site, both must give the same station name, and both must be
  playing the same song: a title of the form "Artist - Title" that is not the
  station's name, an advert or a jingle.

One match is not enough: a second check, a few minutes later in the same
listening (or at a later play), must find both streams on the same song again,
and a different song from the first time. Only then is the stream verified. At
most two checks run per station a week. Pausing, changing station, or
switching **Pick the best stream** to **Listed streams** or **Off** stops a
check on its way, and nothing from it is kept; after a pause, the next check
waits again for about 45 seconds of playing. If the station directory does not answer the lookup in
time, that is not taken as a finding: the check is tried again after 30
minutes.

A station that does not announce song titles could not be verified and keeps
its own stream. A verified stream is used from the next start of that station
for a week; a failed check is not repeated for a day. Once a stream is
verified, the station's detail panel says so at once, for example **Better
stream: 320 kbps MP3, verified. It is used from the next start.**, and offers
**Use the station's own stream**: choosing it then keeps the station on its own
stream, and nothing restarts. While the verified stream plays, the player
bar's tooltip and the detail panel say **Better stream: 320 kbps MP3,
verified**, and the same button goes back to the station's own stream at once.
The choice is remembered for that station (also in a backup). If the verified
stream does not connect, or is redirected to plain http, the station's own
stream plays at once and the verified one is not tried or checked again for a
day; the same happens if it connects but does not play. **Clear cache**
forgets all check results; the stations you keep on their own stream stay.

With **Auto (verified)**, the detail panel of a Radio Browser station has one
quiet line under the stream details that says what the checks know so far:
**Better stream: checking...** (while this station plays and a check is
planned), **one match so far, checking again later**, **none found**, **could
not be verified (this station sends no song titles)**, **could not be
verified**, or the verified stream. It changes as the checks go, also while
the panel is open. With **Listed streams** or **Off** the line is not shown.

### Processor use

**Processor use** sets how much of the computer the Visualizer may use. It
changes nothing while the Visualizer is not playing.

- **Low (default):** the app works as it always has. The Visualizer lowers its
  picture quality when the computer cannot keep up and does not raise it again
  by itself, and the app does not check how busy the processor is. A picture
  drawn without a graphics card starts at Low quality.
- **Balanced** and **High:** the Visualizer may use more of the processor, up
  to the **Limit**, a share of the whole processor (all cores together). The
  limit starts at 40% for Balanced and 60% for High; you can set it from 2% to
  80%. It is kept in whole percent, a number outside that range is set to the
  nearest end, and "The limit is from 2% to 80%." shows under **Limit** for a few seconds.
  Choosing a level puts the limit back to that level's start. While the
  Visualizer plays, the app checks every few seconds how much of the
  processor it and its window use. Over the limit for a few seconds,
  the picture quality steps down; with plenty of room for a while, it steps back
  up, slowly. Without a graphics card, pictures start at the quality you chose
  instead of Low. In the Visualizer's shuffle, the default **Scenes** choice
  takes heavy scenes too. The Visualizer's **Quality** offers **Very high**
  too; it is sharper than High only where the picture is bigger than High
  draws at every pixel (a little over a full 1920 x 1080 screen), such as on a
  2560 x 1440 screen. At **High**, the simulations Curl-Noise Silk, Fluid Ink
  and Physarum start at a larger size when **Quality** is High or Very high.
  No level shows more effects or overlays at once: it stays at three of each.

With a graphics card the Visualizer usually needs only a small share of the
processor, so the limit matters most on computers without one or with few
cores.

The limit is a target the app steers by, not a hard cap: playing the sound is
never held back to meet it. At the higher levels the computer may get warmer
and its fans louder, a laptop's battery may last less, and other programs may
slow down. The flash and brightness safety limits of the Visualizer are the
same at every level. At **Low** the **Limit** box is off. **What this means**
opens the same explanation on the About page. To go back, choose **Low**; it
takes effect at once.

### Local server

Enter a whole port from `1024` through `65535` and choose **Save for next
launch**. The current process continues on its existing port; restart World
Media to activate the saved port. The app normally uses `9124` and searches a
safe fallback range only when the configured port is occupied. A forced port
environment variable is intended for diagnostics, not ordinary use.

### Capture and storage

- **Recorder:** on by default. Turning it off prevents new recordings and asks
  active recordings/FFmpeg preparation to stop. It reserves playback bandwidth
  and CPU; downloads remain available. An idle recorder uses essentially no
  resources.
- **Recording quality:** Compact (96 kbps/480p), Balanced (160 kbps/720p), or
  High (256 kbps audio/1080p video).
- **Open downloads:** opens the runtime's approved `downloads` directory.
- The runtime card shows the portable root, downloads root, FFmpeg tools root,
  and whether the portable location is writable.

### Sources

Every source has an independent switch. Disabling a source cancels its queued
catalog/snapshot work and removes its ordinary Library items; existing favorites
remain visible. Disabled sources appear dimmed below enabled ones in the
Library sidebar. Turning a source back on reruns the current search for it.

### Storage

#### Cache retention

**Settings → Storage** lets you inspect cache sizes on disk, choose a maximum
cache size and age policy (`state/cache-policy.json`), and prune old cache files
on demand or automatically at shutdown without touching favorites, playlists, or
downloads.

**Prepare library**, on the same settings page, checks or installs FFmpeg
and MPV, scans your saved folders, and pre-caches artwork and waveforms. Five
pills stay visible in order: **FFmpeg**, **MPV**, **Folders**, **Artwork**,
and **Waveforms**. Each moves from grey to active to green with a checkmark.
FFmpeg or MPV turns red if install fails. Finished steps are saved in
`precache_state.json` under the
state folder, and that file stays when caches are cleared. Cancel during Waveforms and
**Resume** later, even after a restart: the finished folder scan and artwork
are skipped and Waveforms continues, checking cached waveform files on disk.
Clearing caches, or changing what is in the library, clears the steps that no
longer apply. When every pill is already green, **Prepare library** runs a
fresh scan. The checkpoint follows the files in the library (each saved
folder, and each item's id, size, and modified time), not the app version and
not a count that changes when the app starts again. Updating the app, or
opening it again, keeps finished steps. That check is remembered for the
current library snapshot, so it stays quick on a large library. A drive that
is not connected, or a temporary folder created while the packaged app starts,
does not erase the checkpoint.

#### Back up your data

**Back up my data** saves one `.zip` file in the downloads folder, named like
`WorldMedia-backup-20261114-221500.zip`. Before it starts, World Media saves
your latest favorites and settings; if that fails, no backup is made and the
message says so. When it is done, Settings shows the file name and how many
favorites and playlists it holds, with an **Open folder** button.

The ZIP contains:

- `exports\`: playlist files (`.m3u8`) that most players, IPTV apps and
  internet radio apps can open: `favorites-radio.m3u8`, `favorites-tv.m3u8`,
  `favorites-other.m3u8` (videos and audio), and one file for each playlist you
  imported. These files are cleaned: they hold only the web addresses World
  Media can play, with names, groups, pictures and backup stream addresses.
  A file is made only when it has at least one entry.
  Favorites without a direct stream address (items World Media looks up again
  each time you play them) cannot go in these files; the README says how many.
- `WorldMediaWindows-data\state\`: a copy of `playlists.json` (your imported
  playlists) and `profile-preferences.json` (favorites, settings, volume and
  equalizer curves). Old download history is left out of the copy.
  `profile-preferences-extra.json` (your favorites categories, the names you
  gave your favorites, the stations you keep on their own stream, saved
  picture settings, edited and backup stream addresses, and audio bookmarks),
  `song-log.json` and `starred-songs.json` are copied too when you have them.
- `WorldMediaWindows-data\station-images\`: your own station pictures (see
  below), when you have any. Only pictures World Media actually uses are
  copied. If they would push the backup over its 192 MB limit, the ones that
  do not fit are left out and the README says how many.
- `README.txt`: what each file is and how to use it.

Cache, logs, browser data, FFmpeg tools, downloads and the saved local port are
never included.

There is no restore button. To restore by hand, close World Media, copy the
`WorldMediaWindows-data` folder from the ZIP (it holds `state` and, if you had
pictures, `station-images`) into the folder that holds `WorldMediaWindows.exe`,
let it replace files with the same names, and start World Media again. Imported
playlists, the song log and starred songs come back straight away. Favorites
and settings are only taken from the backup by a copy of World Media that has
none of its own yet, such as a new computer or a fresh copy of the app.

Playlist addresses can contain private links or account tokens, so share a
backup only with people you trust.

#### Station images

You can give any station your own picture. Press **Open folder** under
**Station images**; World Media makes a `station-images` folder inside the
`WorldMediaWindows-data` folder next to the app (so it travels with the
portable folder) and opens it. Put a picture in it named exactly like the
station, for example `Radio Paradise.png`, then press **Refresh**. The status
line says how many pictures were found and why any were ignored, for example
`12 pictures found. 1 ignored: too large.`

- The name is compared without caring about capital letters or extra spaces, so
  `radio paradise.png` also works for a station called `Radio Paradise`. A dot
  at the end of a station's name is ignored too.
- Windows does not allow `\ / : * ? " < > |` in file names, so a station whose
  name has one of them cannot have a file named exactly like it. Write each of
  those characters as `-`, `_` or a space, or leave it out. The station
  `Nu-Metal/Alternative` can use `Nu-Metal-Alternative.png`,
  `Nu-Metal_Alternative.png`, `Nu-Metal Alternative.png` or
  `Nu-MetalAlternative.png`, and `AC/DC Radio` can use `AC-DC Radio.png`. A name
  that Windows keeps for itself, such as `CON`, `AUX`, `NUL`, `COM1` or `LPT1`,
  takes a `_` or `-` at the end: `AUX_.png`. The rule is also written in
  **Settings > Station images**.
- If several pictures fit one station, the first of these is used, comparing
  the names from left to right: `-`, then `_`, then a space, then a left-out
  character. So `Rock-Pop.png` wins over `Rock_Pop.png`, then `Rock Pop.png`,
  then `RockPop.png`. A picture named exactly like a station always belongs to
  that station. If one picture fits two stations, it goes to one of them, the
  same one every time, and the other uses its next choice.
- PNG, JPG, WebP or GIF, up to 2 MB each, at most 2,000 pictures. Each one is
  checked to be a real image of that kind; anything else (an SVG, a renamed
  text file) is ignored.
- If two files would match the same station, the one whose file name sorts
  first is used, so `Radio Paradise.jpg` wins over `Radio Paradise.png`.
- The picture is used everywhere the station appears: cards, favorites,
  imported playlists, the detail panel, the player bar, Now Playing and the
  Tuner (on Medium and Large cards). If a picture cannot be shown, the
  station's own logo (or its initials) is shown instead.
- Your picture is always shown whole and centered, never cut off, hugging its
  natural aspect ratio with rounded corners and no letterbox bars across Now
  Playing (alongside station logos), Tuner Web bookmarks, and Library Favorites
  and History. The space beside it stays plain.
- Only plain files directly in the folder are used. Subfolders, shortcuts and
  links are ignored.

You can also give a favorite or a My Playlists station a picture without
opening the folder. In the station's detail panel (where **Rename** is), press
**Choose picture…** and pick a PNG, JPG, WebP or GIF file of up to 2 MB, or
drop one picture file on the station's card in **Favorites** or **My
Playlists**, or on the player bar's artwork while that station plays. Only
the card or artwork under the pointer is highlighted during a drag.
It reads "Drop to set this station's picture". The new picture appears on
the card with **Saving…** while it is stored. If saving fails, the card
returns to its previous picture. The app checks the picture and saves a copy
for that station. A radio station and a TV channel with the same name can
have their own pictures. The app asks before replacing a picture. **Remove
picture** asks before deleting the station's picture. If you drop a picture
outside an eligible card, a message says where to drop it. Refusal messages
clear after 6 seconds, or 8 for longer text. Escape, a click or a new drag
clears them right away. Playlist files dropped on the window are imported.

You can also set one **default cover image for an entire playlist** in
**Library -> My Playlists** -- useful for dynamic VOD playlists (such as Pluto
VOD) whose titles rotate regularly. Select a playlist and click **Cover**
beside **Rename** (or drag and drop an image file directly onto the **Cover**
button) to save a playlist-wide cover in `station-images/`
(`playlist-cover:<playlistId>`). A contextual **Clear cover** button appears
when a cover is set, and removing the playlist cleans up its cover
automatically. Artwork priority is `individual custom image > M3U tvg-logo >
playlist default cover > initials`, updating live across Library, Favorites,
Player Bar, Now Playing, Tuner, and Visualizer.

Under the status line, **Pictures to check** lists the files in the folder that
need a look, each as the file name and the reason. It shows up to ten lines and
then "and N more". It lists:

- files that were not used at the last scan, with the reason in plain words:
  "too large (the limit is 2 MB)", "not a valid picture", "SVG is not allowed",
  "not a supported picture type", "another picture has the same name", "a link,
  not a file", "file name not allowed", "over the 2,000 picture limit" or
  "could not be read";
- a picture that fits more than one station, for example "used for Rock/Pop;
  also fits Rock:Pop", and a picture that lost to a better fit, for example
  "not used: Rock/Pop uses Rock-Pop.png";
- a picture that no favorite or playlist station is named like ("no favorite or
  playlist station has this name"). This is only judged once your playlists
  have been read.

The list follows the last scan. It is made again when you press **Refresh**, and
it is hidden when there is nothing to report.

World Media lists the folder when it starts and again whenever you press
**Refresh**. The app remembers which saved stations used older pictures
matched by name.

#### Clear local cache

**Clear local cache** is a reset, not a thumbnail-only cleanup. It removes
favorites, favorites categories, the names you gave your favorites, preferences
(including the Visualizer's choices and favorites), picture settings, stream
address edits, audio bookmarks, volume, EQ, job history and the results of
**Auto (verified)** checks from the browser profile,
empties the song log and your starred songs, and clears catalog/artwork cache
records. It keeps downloaded media, imported playlists, your station pictures,
the stations you keep on their own stream, and managed FFmpeg tools. Back up
the data directory before using it. If the saved copy in your data folder
cannot be cleared, Settings stays open and says so; press **Clear cache** again
before closing World Media.

## Song log

Many internet radio stations announce the song they are playing, and the player
bar shows it. World Media keeps a list of these songs: open it with the musical
note in the top bar. The newest song is at the top, with the date and time it
started and the station. A song is added once, even if you pause or the
station reconnects; another station playing the same song gets its own line.
The list keeps the newest 500 songs. **Copy** puts a song's title on the
clipboard, for example to look it up, and **Remove** takes it off the list.

![Song log with starred songs](<../../screenshots/v0.2.17/song-log.png>)

**Save to file** writes the list as a spreadsheet file
(`WorldMedia-song-log-20261115-093005.csv`, with the columns Date, Time, Song
and Station) into the downloads folder; **Open folder** then shows it.
**Clear log** empties the list after asking. The log is saved in the
`WorldMediaWindows-data\state` folder as `song-log.json`, so it stays when you
change the local port, is included in backups, and is emptied by **Clear local
cache**. Older versions of World Media ignore this file. If the saved log
cannot be read, World Media starts a new one and keeps the old file in the same
folder as `song-log-unreadable-<date>-<time>.json` (the newest three are kept;
backups leave them out).

### Starred songs

Star a song you want to keep: press the star on its row in the **Song log**,
or the star beside the song on the player bar while it plays. The player bar's
star shows only while the station announces something that looks like a song;
a line that is just the station's name, for example, cannot be starred, and
the log's star for it cannot be pressed (pointing at it says why). Press a
star again to unstar the song.

The **Song log** and **Starred songs** buttons at the top of the panel switch
between the two lists. **Starred songs** lists the songs you starred, newest
first, with the station and the date and time you starred each. Each song has
**Web** and **YouTube**, which search for it in your browser, **Copy** and
**Unstar**. **Save as text** writes the list into the downloads folder as
`WorldMedia-starred-songs-<date>-<time>.txt`, one song a line with its station
and date; **Save as CSV** writes a spreadsheet file of the same name ending in
`.csv`, with the columns Song, Station, Date starred and Time starred.

Up to 2,000 songs are kept. Starring one more removes the oldest, and the panel
says which. Starred songs are kept apart from the song log, in
`starred-songs.json` in the `WorldMediaWindows-data\state` folder, so **Clear
log** and the log's limit of 500 songs leave them, and they are included in
backups. **Clear local cache** empties them. A starred song keeps the station
name shown when you starred it. If the saved list cannot be read, World Media
starts a new one, says so, and keeps the old file in the same folder.

## Sleep timer

The Sleep selector offers Off, 1 minute, 15 minutes, 30 minutes, 1 hour,
2 hours, and Custom (0.1–720 minutes). Ten seconds before expiry it fades both
audio and video volume, pauses playback, restores the pre-fade volume, and
cancels itself. A volume you set with the volume control while it fades is the
one that is restored, when the timer ends or is cancelled.

## Keyboard and accessibility

Cards, sidebar rows, dialogs, the tuner dial, sliders, the volume control, and
buttons expose keyboard focus and ARIA labels. Enter/Space activates focused
cards and tuner selection; arrow keys navigate sidebar/tuner controls; Escape
closes Settings and EQ dialogs. Press **F** to star the focused item on
Computer and **C** to turn available subtitles on or off. On the volume control and on the Tuner's
**Visualizer:** control, the arrow keys change the level by 1, Page Up and Page
Down by 10, and Home and End set the lowest and the highest level. Reduced-motion and forced-colors behavior is covered by the
frontend accessibility tests.
