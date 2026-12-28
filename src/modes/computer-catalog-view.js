import {
  albumsOf, artistsOf, audiobooksOf, bookAuthorsOf, bookGenresOf, booksOf, fileName, folderArtAnchors,
  folderTree, genresOf, groupSearch, moviesOf, computerAlbumKey, computerFolderKeys, isAudioSnippet,
  isAudiobook, musicOf, newestAlbums, pluralCount, prepareEntrySearch, showsOf, computerSearchHits,
  computerSortName, recentMovieEntries, recentMusicAlbums, searchGroups, sortBy, totalLengthText,
  videoFileNameTitle, videosOf,
} from '../lib/computer-catalog.js';
import { getComputerFolderName } from '../lib/computer-folder-names.js';
import { searchFolders, topFolders } from './computer-browse.js';
import { showcaseMovie } from './computer-film-showcase.js';

const isSong = (entry) => entry.kind === 'audio' && !isAudiobook(entry) && !isAudioSnippet(entry);

// The exact strings the A-Z index groups by: the ones each view sorts by.
const sortedTitle = (item) => computerSortName(item.title);
const sortedArtist = (album) => computerSortName(album.artist);
const sortedAuthor = (book) => computerSortName(book.author);
// Saved folders sort by their names, subfolders by their names on disk.
const folderSortName = (folder) => (folder.parent ? folder.defaultTitle : computerSortName(folder.title));
const columnSortNames = new WeakMap();
function columnSortName(column) {
  if (!columnSortNames.has(column)) columnSortNames.set(column, (entry) => computerSortName(column.key(entry)));
  return columnSortNames.get(column);
}

// Keep derived collections and their sort/search indices for the lifetime of
// the item array. Folder availability and title changes invalidate less.
export function createCatalogViewCache({ preferences, trail, bookSorts, sortColumns, currentId }) {
  let snapshot;
  let source;
  let music = [];
  let videos = [];
  let audioBooks = [];
  let unprobed = false;
  let catalog = {};
  let savedFolders;
  let offlineFolders = new Set();
  // The last "Also in" counts (musicSearchCounts) and what they were counted from.
  let jumpCounts = null;
  let sortedLists = new WeakMap();
  let groupIndices = new WeakMap();
  let genreAlbums;

  function update(nextSnapshot) {
    snapshot = nextSnapshot;
    let availabilityChanged = false;
    if (source !== snapshot.items) {
      source = snapshot.items;
      sortedLists = new WeakMap();
      groupIndices = new WeakMap();
      genreAlbums = undefined;
      music = musicOf(source);
      videos = videosOf(source);
      audioBooks = audiobooksOf(source);
      prepareEntrySearch(source);
      unprobed = source.some((entry) => entry.probed === false);
      catalog = {};
      jumpCounts = null;
    }
    if (savedFolders !== snapshot.folders) {
      savedFolders = snapshot.folders;
      const next = new Set(savedFolders.filter(({ available }) => available === false).map(({ id }) => id));
      if (next.size !== offlineFolders.size || [...next].some((id) => !offlineFolders.has(id))) {
        delete catalog.overview;
        delete catalog.overviewWithFolders;
        delete catalog.movieOverview;
        availabilityChanged = true;
      }
      offlineFolders = next;
      invalidateFolders();
    }
    return availabilityChanged;
  }

  function invalidateFolders() {
    delete catalog.musicFolders;
    delete catalog.videoFolders;
    delete catalog.bookFolders;
  }

  function invalidateVideoTitles() {
    delete catalog.movies;
    delete catalog.showcaseVideos;
    delete catalog.movieOverview;
    delete catalog.shows;
    sortedLists = new WeakMap();
    groupIndices = new WeakMap();
  }

  function offline(entry) { return offlineFolders.has(entry?.folder); }

  function folderEntries(kind) {
    return kind === 'audiobooks' ? audioBooks : kind === 'videos' ? videos
      : catalog.allMusic ||= musicOf(source, { includeSnippets: true });
  }

  function findEntry(id) {
    catalog.itemById ||= new Map(source.map(item => [item.id, item]));
    return catalog.itemById.get(id);
  }

  function showcaseVideos() {
    return catalog.showcaseVideos ||= videos.map(entry => showcaseMovie(entry, preferences.videoTitles));
  }

  // What the unpinned music rail follows: the album (or, in Folders, the
  // folder) of the local song that is playing. Anything else shows the overview.
  function playingInRail(view) {
    const id = currentId();
    if (typeof id !== 'string' || !id.startsWith('computer:')) return null;
    catalog.musicById ||= new Map(music.map((song) => [song.id, song]));
    const song = catalog.musicById.get(id.slice('computer:'.length));
    if (!song) return null;
    if (view === 'folders') {
      const folder = foldersFor('music').nodes.get(computerFolderKeys(song).at(-1));
      return folder ? { type: 'folder', item: folder } : null;
    }
    const album = groupByKey(collection('albums'), computerAlbumKey(song));
    return album ? { type: 'album', item: album } : null;
  }

  // Count, total running time and the newest movies for the Movies rail.
  function movieOverview() {
    if (!catalog.movieOverview) {
      const movies = collection('movies');
      let duration = 0;
      let duration_estimated = false;
      for (const { entry } of movies) {
        duration += Number(entry.duration) || 0;
        duration_estimated ||= entry.duration_estimated === true;
      }
      const length = totalLengthText({ duration, duration_estimated }, true);
      catalog.movieOverview = {
        counts: [pluralCount(movies.length, 'movie')],
        length: length && `${length} in total`,
        recent: recentMovieEntries(movies, 8, offline),
      };
    }
    return catalog.movieOverview;
  }

  // Library counts, total length and the newest albums for the music rail.
  function musicOverview() {
    if (!catalog.overview) {
      const albums = collection('albums');
      let duration = 0;
      let duration_estimated = false;
      for (const song of music) {
        duration += Number(song.duration) || 0;
        duration_estimated ||= song.duration_estimated === true;
      }
      const length = totalLengthText({ duration, duration_estimated }, true);
      catalog.overview = {
        counts: [
          pluralCount(albums.length, 'album'), pluralCount(music.length, 'song'),
          pluralCount(collection('artists').length, 'artist'),
        ],
        length: length && `${length} in total`,
        recent: recentMusicAlbums(albums, 12, offline),
      };
    }
    const folderCount = snapshot.folders?.length || 0;
    if (catalog.overviewWithFolders?.folderCount !== folderCount) {
      catalog.overviewWithFolders = {
        ...catalog.overview, folderCount,
        counts: [...catalog.overview.counts, folderCount ? pluralCount(folderCount, 'folder') : ''].filter(Boolean),
      };
    }
    return catalog.overviewWithFolders;
  }

  // One cached search pass over every file (computerSearchHits): each view
  // and the "Also in" counts read it, and a longer query narrows the last one.
  function searchHits(text) {
    return computerSearchHits(source, text);
  }

  function albumMatches(album, named, hits) {
    return Boolean(named?.(album)) || album.tracks.some(hits.has);
  }

  // How many matches each Music view shows for `text`, by the views' own
  // rules. The first count builds the other views' lists once.
  function musicSearchCounts(text, hits, compute = true) {
    if (jumpCounts?.hits === hits && jumpCounts.tree === catalog.musicFolders
        && jumpCounts.albums === catalog.albums) return jumpCounts.counts;
    if (!compute) return null;
    const tree = foldersFor('music');
    const albumList = collection('albums');
    const named = groupSearch(text);
    let songs = 0;
    for (const entry of hits.hits) if (isSong(entry)) songs++;
    let albums = 0;
    for (const album of albumList) if (albumMatches(album, named, hits)) albums++;
    const counts = {
      songs, albums,
      artists: searchGroups(collection('artists'), text, hits).length,
      genres: searchGroups(collection('genres'), text, hits).length,
      folders: searchFolders(tree.roots, text, hits).length,
    };
    jumpCounts = { hits, tree, albums: albumList, counts };
    return counts;
  }

  function filteredList(list, choice, key, numeric, isAlbums = false, getEntry) {
    let sorted = sortedLists.get(list);
    if (sorted?.choice !== choice) {
      const entries = sortBy(list, key, { numeric, descending: choice.descending ?? choice[3] });
      let duration = 0;
      let duration_estimated = false;
      if (!isAlbums && !getEntry) {
        for (const entry of entries) {
          duration += Number(entry.duration) || 0;
          duration_estimated ||= entry.duration_estimated === true;
        }
      }
      sorted = { choice, entries, duration, duration_estimated };
      sortedLists.set(list, sorted);
    }
    const text = preferences.search;
    if (sorted.filtered?.text === text) return sorted.filtered;
    // Music views share their search pass. Video typing only scans videos.
    const hits = preferences.kind === 'videos' ? computerSearchHits(videos, text) : searchHits(text);
    if (!hits) {
      const { entries, duration, duration_estimated } = sorted;
      sorted.filtered = { text, entries, duration, duration_estimated };
      return sorted.filtered;
    }
    const named = isAlbums ? groupSearch(text) : null;
    let duration = 0;
    let duration_estimated = false;
    const entries = sorted.entries.filter((item) => {
      if (isAlbums) return albumMatches(item, named, hits);
      if (!hits.has(getEntry ? getEntry(item) : item)) return false;
      if (!getEntry) {
        duration += Number(item.duration) || 0;
        duration_estimated ||= item.duration_estimated === true;
      }
      return true;
    });
    sorted.filtered = { text, entries, duration, duration_estimated };
    return sorted.filtered;
  }

  function foldersFor(kind) {
    const key = kind === 'videos' ? 'videoFolders' : kind === 'audiobooks' ? 'bookFolders' : 'musicFolders';
    if (!catalog[key]) {
      const entries = folderEntries(kind);
      const tree = folderTree(snapshot.folders, entries, { folderName: getComputerFolderName });
      const anchors = catalog.folderArt ||= folderArtAnchors(snapshot.items);
      for (const [key, folder] of tree.nodes) folder.artEntryId = anchors.get(key);
      catalog[key] = tree;
    }
    return catalog[key];
  }

  function collection(type) {
    switch (type) {
      case 'albums': return catalog.albums ||= albumsOf(music);
      case 'artists': return catalog.artists ||= artistsOf(music);
      case 'genres': return catalog.genres ||= genresOf(music);
      case 'shows': return catalog.shows ||= showsOf(videos);
      case 'audiobooks': return catalog.books ||= booksOf(audioBooks);
      case 'book-authors': return catalog.bookAuthors ||= bookAuthorsOf(collection('audiobooks'));
      case 'book-genres': return catalog.bookGenres ||= bookGenresOf(collection('audiobooks'));
      case 'movies': return catalog.movies ||= moviesOf(videos).map((entry) => {
        const filename = preferences.videoTitles === 'filename' ? videoFileNameTitle(entry).trim() : '';
        const title = filename || entry.title?.trim() || fileName(entry).trim() || 'Unknown movie';
        return { key: entry.id, title, artEntryId: entry.id, error: entry.error, entry };
      });
    }
  }

  function sortedBooks() {
    const choice = bookSorts[preferences.bookSort] || bookSorts[0];
    const list = collection('audiobooks');
    let sorted = sortedLists.get(list);
    if (sorted?.choice !== choice) {
      sorted = { choice, entries: sortBy(list, (book) => book[choice[1]], { numeric: choice[2], descending: choice[3] }) };
      sortedLists.set(list, sorted);
    }
    return sorted.entries;
  }

  function groupByKey(list, key) {
    if (!groupIndices.has(list)) groupIndices.set(list, new Map(list.map((group) => [group.key, group])));
    return groupIndices.get(list).get(key);
  }

  function resolveTrail() {
    let item;
    for (const [index, page] of trail.entries()) {
      switch (page.type) {
        case 'folder': item = foldersFor(preferences.kind).nodes.get(page.key); break;
        case 'artist': item = groupByKey(collection('artists'), page.key); break;
        case 'genre': item = groupByKey(collection('genres'), page.key); break;
        case 'show': item = groupByKey(collection('shows'), page.key); break;
        case 'book': item = groupByKey(collection('audiobooks'), page.key); break;
        case 'book-author': item = groupByKey(collection('book-authors'), page.key); break;
        case 'book-genre': item = groupByKey(collection('book-genres'), page.key); break;
        case 'album': item = groupByKey(item?.albums || (item === genreAlbums?.group && genreAlbums?.albums)
          || collection('albums'), page.key); break;
      }
      if (!item) return { missing: index };
      if (page.type === 'genre' && genreAlbums?.group !== item) {
        genreAlbums = { group: item, albums: newestAlbums(albumsOf(item.entries)) };
      }
    }
    if (!trail.some(({ type }) => type === 'genre')) genreAlbums = undefined;
    return { item };
  }

  // How the A-Z index reads the shown list: the string each item sorts by,
  // how many items the whole view holds, and whether the shown order is
  // still alphabetical. Null for views in another order (Newest year,
  // Recently added, Longest, number columns, Z-A, detail pages, Favorites).
  function alphaPlan(screenType, mounted, tilesUsePanel) {
    const kind = preferences.kind;
    const searching = Boolean(preferences.search.trim());
    switch (screenType) {
      case 'albums': {
        const label = [sortedTitle, sortedArtist][preferences.albumSort];
        return label ? { label, total: collection('albums').length } : null;
      }
      case 'songs':
      case 'videos': {
        const choice = preferences[screenType];
        const column = sortColumns[screenType][choice.column];
        if (!column || column.numeric || choice.descending) return null;
        return { label: columnSortName(column), total: (screenType === 'songs' ? music : videos).length };
      }
      case 'movies':
        return preferences.movieSort === 0 ? { label: sortedTitle, total: collection('movies').length } : null;
      case 'audiobooks': {
        const label = [sortedTitle, sortedAuthor][preferences.bookSort];
        return label ? { label, total: collection('audiobooks').length } : null;
      }
      // A search lists name matches first, then groups holding a matching song.
      case 'artists':
      case 'genres':
        return { label: sortedTitle, total: collection(screenType).length, ordered: !searching };
      case 'shows':
      case 'book-authors':
      case 'book-genres':
        return { label: sortedTitle, total: collection(screenType).length };
      case 'folders':
      case 'folder': {
        const folder = screenType === 'folder' ? mounted?.item : null;
        const total = folder ? folder.children?.size ?? 0
          : topFolders(foldersFor(kind), null, { isVideo: kind === 'videos', docked: tilesUsePanel }).length;
        return { label: folderSortName, total, ordered: !searching };
      }
      default:
        return null;
    }
  }

  return {
    update, invalidateFolders, invalidateVideoTitles, folderEntries, findEntry, showcaseVideos,
    offline, playingInRail, movieOverview, musicOverview, searchHits, musicSearchCounts, filteredList,
    foldersFor, collection, sortedBooks, groupByKey, resolveTrail, alphaPlan,
    get music() { return music; },
    get videos() { return videos; },
    get audioBooks() { return audioBooks; },
    get offlineCount() { return offlineFolders.size; },
    get unprobed() { return unprobed; },
    get genreAlbums() { return genreAlbums?.albums; },
  };
}
