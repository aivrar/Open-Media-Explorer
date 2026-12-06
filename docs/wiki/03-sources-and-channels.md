# Sources and channels

World Media currently registers ten adapters. Each adapter converts a public
provider response into the same item shape (stable ID, title, type, stream or
download capability, artwork, metadata, tags, and rights note). The source is
queried directly by the adapter through the local server's approved catalog
boundary; the app never pretends that a provider's directory is its own content.

The source list is dynamic. A source can add, remove, rename, rate-limit, or
temporarily lose a station/channel without a World Media release. Use the
provider's **Source** link for authoritative rights, schedule, and availability.

![All ten public source directories, with NASA and Internet Archive thumbnails](<../../screenshots/v0.2.17/wiki-sources-directory.png>)

## Source reference

| Source | What appears in World Media | Live/on-demand behavior | Download/record behavior | Important caveat |
|---|---|---|---|---|
| [Radio Browser](https://www.radio-browser.info/) | Community internet-radio stations with country, language, tags, click rank, optional favicon, and the stream format and bitrate when listed (the detail panel also offers **Other streams**) | Live audio; mirror is resolved and re-resolved if a mirror fails | Record audio; no finite download is claimed for a station stream | Community entries can be offline, malformed, or missing artwork |
| [iptv-org](https://iptv-org.github.io/) | Publicly listed TV channels joined from streams, channels, and logos data | Live video; up to eight validated stream candidates are retained per channel | Record video; HLS candidates are probed and fail over | Directory presence does not prove the broadcaster is reachable |
| [Internet Archive](https://archive.org/) | Archive films and audio from curated collections and search | On-demand; per-item metadata resolves the playable derivative lazily | Download finite original/derivative when the item exposes one | Rights vary by item; Archive search and metadata can be transiently unavailable |
| [NASA Image and Video Library](https://images.nasa.gov/) | NASA mission video and audio records with descriptions, dates, and assets | On-demand | Download when a playable finite asset resolves | NASA work is generally public domain in the U.S.; item guidance still applies |
| [Wikimedia Commons](https://commons.wikimedia.org/) | Searchable free-licensed/public-domain audio and video files | On-demand | Download the file URL when available | Every file carries its own license and attribution requirements |
| [LibriVox](https://librivox.org/) | Public-domain audiobook records and chapter/track media | On-demand audio | Download chapter audio or the available full-audiobook archive | RSS, cover, or older mirror endpoints may fail independently |
| [media.ccc.de](https://media.ccc.de/) / C3VOC | Technical talks, event recordings, and current conference live rooms | VOD recordings plus independently refreshed live snapshots | Download VOD; record live C3VOC audio/video | An empty live snapshot between events is valid and does not end VOD collection |
| [gPodder Podcasts](https://gpodder.net/) | Podcast directory shows resolved through publisher RSS/Atom feeds | On-demand episodes plus feeds that declare a current live enclosure | Download finite episodes; record only explicitly live items | Dead/slow/malformed publisher feeds are isolated; publisher terms apply |
| [PeerTube](https://joinpeertube.org/) | Federated video indexed by public SepiaSearch and resolved at exact origins | On-demand and live HLS video | Conditional download; record live video | Independent instances vary in rate limits, licenses, and uptime |
| [Owncast](https://owncast.online/) | Verified independent self-hosted live video directory entries | Live video snapshots refreshed about every two minutes | Record live video | Entries without an exact rating join fail closed; servers can disappear |

Library of Congress was removed from the app because its site (loc.gov)
no longer answers apps: every request now gets a browser check instead of
data, and World Media does not try to get around that.
Favorites and playlist items saved from it are kept and still show "Library of
Congress" as their source. One that carries its own stream URL still plays; one
that needed the old adapter to find its stream shows "Source no longer
available." in the player bar when you press Play.

## Provider pacing and caching

The shared catalog scheduler allows independent source progress while respecting
adapter policies:

| Adapter | Same-source policy in code | Cache/refresh highlights |
|---|---:|---|
| Radio Browser | Default one lane | Mirror and results coalesced for the session; the Library asks for 300 stations in one request |
| iptv-org | Default one lane | Joined streams/channels/logos snapshot once per session |
| Internet Archive | Default one lane plus a 5-request/sec metadata gate | Curated browse cursors rotate collections; item metadata is session-cached |
| NASA | Default one lane | Search pages are finite; assets resolve lazily |
| Wikimedia Commons | Default one lane | Audio/video searches are paged independently and may run in parallel |
| LibriVox | Default one lane | Audiobook pages finite; RSS and cover resolution cached in session |
| media.ccc.de | Two lanes, at least 500 ms between starts | Recent/search ~5 minutes, details ~1 hour, live ~10 seconds; the live list is read once at start, then again at most every 5 minutes and only while it is shown in the Library; after a failed read it also waits 5 minutes |
| gPodder | Four lanes | Directory/feed data ~30 minutes; searches ~5 minutes; at most four feeds active globally and one per host |
| PeerTube | Two lanes, at least 500 ms between starts | Index ~5 minutes, origin details ~10 minutes; `Retry-After` is honored |
| Owncast | One lane | Verified snapshot read once at start whichever view is open, then about every 2 minutes while the list is shown in the Library; after a failed read it also waits 2 minutes; last-known-good data can be stale |

These are provider-protection policies, not an item cap. The Library can keep
collecting while a source has more authoritative pages. A short or empty page is
not treated as exhaustion unless the adapter returns an explicit end marker.

Station logos and catalog thumbnails from every source share one online
artwork cache on disk (`cache\assets-v1\`). Since v0.2.17 it keeps up to 4,096
pictures and treats each as fresh for 7 days, so logos and posters show at once
on later visits. It still follows the size and age limits and the **Save
caches** switch in **Settings > Storage**, and relay links stay short-lived.

Since v0.1.12, a page that fails without the provider saying when to try again
(and is not a rate limit) is asked for again after a wait that grows each time.
Since v0.1.15, after two failures in a row the source is asked again only
slowly: after one minute, then two, four and eight, then every ten minutes,
until it answers. While it waits, its page says that the source is not
answering, and **Retry now** tries at once. When the connection has dropped
and comes back, the waiting sources are asked again at once, without waiting
for their turn. A page the provider refuses
outright, such as a PeerTube search past the deepest page its index serves,
ends that listing instead of being asked for again.

## Which file of an item plays

Since v0.1.15 a podcast episode is listed when its file is one the built-in
player plays: MP3, M4A or AAC, Ogg Vorbis, Opus, FLAC, WAV, WebM, MP4, M4V or
MOV video, or HLS. An episode that offers several files plays the MP3 or MP4
when there is one. Files the player cannot be relied on to play (Ogg Theora,
HEVC, MKV) are left out. A media.ccc.de talk plays its MP4 or MP3 in the
talk's own language when there is one, otherwise WebM, Opus or a recording in
another language.

Internet Archive audio with several tracks and LibriVox books with several
chapters play each part in order. You can choose a part, resume from the saved
position or download one part. See
[Tracks and chapters](04-playback-eq-downloads-recording.md#tracks-and-chapters).

## Live snapshots versus finite catalogs

C3VOC and Owncast are snapshot sources. Since v0.1.15 each is read once at
start whichever Library view is open, so its count is there from the start;
after that it is refreshed only while it is shown. They can legitimately return an empty
live set and later return new rooms/servers. The snapshot manager tracks fresh,
refreshing, stale, retrying, and live states independently of the finite browse
cursor. A `Done` label applies only to a finite catalog lane; it does not mean a
live snapshot will never change.

## Content ratings

PeerTube, gPodder, iptv-org, and Owncast normalize provider ratings. The global
setting is the only authority that reveals marked content. Filtering happens in
Library, Tuner, Favorites and **Surprise me** in Now Playing. Enabling the setting never
permits unsafe URLs or unverified dynamic origins.

## Rights and channel responsibility

World Media passes through public metadata and streams. It does not grant a
license, bypass DRM, or verify that a broadcaster has permission to transmit a
program. Before downloading or recording, open the source page and follow its
license, attribution, broadcaster terms, and local law.

For exact endpoint allowlists, response limits, cache TTLs, retry semantics, and
the implementation evidence behind the five newer sources, see
[docs/PROVIDERS.md](../PROVIDERS.md) and the linked research/execution logs.
