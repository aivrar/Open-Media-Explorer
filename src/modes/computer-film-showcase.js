import { computerItemId, computerSortName, durationText, movieCodec, movieResolution, sizeText } from '../lib/computer-catalog.js';
import { computerVideoResume } from '../lib/computer-play.js';
import { attachCollectionDrag } from '../lib/computer-selection.js';
import { fetchFilmMetadata, getCachedFilmMetadata, localFilmGenres } from '../lib/film-metadata.js';
import { onPartResumeChange } from '../lib/part-resume.js';
import { getState, subscribe } from '../lib/state.js';
import { computerCover, offlineBadge } from './computer-albums.js';
import { ALPHA_LETTERS, alphaIndex } from './computer-alpha-scrubber.js';
import { computerFileStar } from './computer-star.js';

const facts = (...parts) => parts.filter(Boolean).join(' · ');

function runtime(entry) {
  if (!(entry.duration > 0)) return '';
  const minutes = Math.floor(entry.duration / 60);
  const hours = Math.floor(minutes / 60);
  return (entry.duration_estimated ? '~' : '') + (hours ? hours + 'h ' : '') + (minutes % 60) + 'm';
}

export function mountFilmShowcase(host, {
  play, loadImage, offline, missing, empty, onNavigate, onAddToPlaylist, folderDisplayName, appState = getState,
}) {
  const doc = host.ownerDocument;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  function node(tag, name, content = '') {
    const el = doc.createElement(tag);
    if (name) el.className = 'computer-showcase-' + name;
    el.textContent = content;
    return el;
  }
  function button(label, action, name) {
    const el = node('button', name, label);
    el.type = 'button';
    el.addEventListener('click', event => { if (!signal.aborted && !el.disabled) action(event); });
    return el;
  }
  const root = node('div');
  root.className = 'computer-showcase';
  const detail = node('section', 'detail');
  const main = node('div', 'main');
  const header = node('div', 'header');
  const trail = node('span', 'trail');
  const clear = button('', () => selectGenre(''), 'filter');
  clear.setAttribute('aria-label', 'Clear genre filter');
  const status = node('span', 'status');
  status.setAttribute('role', 'status');
  header.append(trail, clear, status);
  const stage = node('div', 'stage');
  stage.setAttribute('role', 'region');
  stage.setAttribute('aria-roledescription', 'carousel');
  stage.setAttribute('aria-label', 'Film showcase');
  stage.tabIndex = 0;
  const prev = button('‹', () => move(index - 1), 'arrow');
  const next = button('›', () => move(index + 1), 'arrow');
  prev.setAttribute('aria-label', 'Previous movie');
  next.setAttribute('aria-label', 'Next movie');
  stage.append(prev, next);
  const caption = node('div', 'caption');
  const bar = node('div', 'bar');
  const modes = node('div', 'modes');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', 'Browse movies by');
  const az = button('A–Z', () => selectGenre('', false));
  const genreMode = button('Genre', () => selectGenre(filter));
  modes.append(az, genreMode);
  const choices = node('div', 'choices');
  bar.append(modes, choices);
  main.append(header, stage, caption, bar);
  const blank = node('div', 'empty');
  root.append(detail, main, blank);
  host.append(root);

  let all = [];
  let list = [];
  let index = 0;
  let byGenre = false;
  let filter = '';
  let letters;
  let selected;
  let lastWheel = -Infinity;
  const counts = new Map();
  const genres = new Map();
  const slots = new Map();
  const letterButtons = ALPHA_LETTERS.map((letter, i) => button(letter, () => move(letters.first[i])));

  function replaceGenreButtons(container, buttons) {
    const focused = container.contains(doc.activeElement) ? doc.activeElement.dataset.genre : undefined;
    container.replaceChildren(...buttons);
    if (focused !== undefined) {
      const restore = buttons.find(el => el.dataset.genre === focused) || buttons[0] || selected?.center;
      restore?.focus?.({ preventScroll: true });
    }
  }

  function drawBar() {
    az.setAttribute('aria-pressed', String(!byGenre));
    genreMode.setAttribute('aria-pressed', String(byGenre));
    choices.classList.toggle('is-genres', byGenre);
    if (!byGenre) {
      choices.replaceChildren(...letterButtons);
      highlightLetter();
      return;
    }
    const sorted = [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b));
    replaceGenreButtons(choices, [['', all.length], ...sorted].map(([name, count]) => {
      const chip = button((name || 'All') + ' (' + count + ')', () => selectGenre(name));
      chip.dataset.genre = name;
      chip.setAttribute('aria-pressed', String(name === filter));
      return chip;
    }));
  }

  function highlightLetter() {
    if (byGenre) return;
    letterButtons.forEach((el, i) => {
      el.disabled = letters.first[i] < 0;
      el.setAttribute('aria-pressed', String(letters.buckets[index] === i));
    });
  }

  function selectGenre(name, showGenres = true) {
    if (name === filter && byGenre === showGenres) return;
    onNavigate?.();
    byGenre = showGenres;
    if (name === filter) return drawBar();
    const restoreFocus = detail.contains(doc.activeElement) || doc.activeElement === clear || blank.contains(doc.activeElement);
    const key = list[index]?.key;
    filter = name;
    applyFilter(key);
    if (restoreFocus) selected?.center.focus?.({ preventScroll: true });
  }

  function applyFilter(key, previous = location()) {
    list = filter ? all.filter(movie => genres.get(movie).has(filter)) : all;
    index = key == null ? 0 : Math.max(0, list.findIndex(movie => movie.key === key));
    letters = alphaIndex(list, movie => computerSortName(movie.title));
    drawBar();
    render(previous?.key === list[index]?.key ? previous?.detailScrollTop : 0);
  }

  function addGenres(movie, names) {
    const set = genres.get(movie);
    let changed = false;
    for (const name of names) {
      if (set.has(name)) continue;
      set.add(name);
      counts.set(name, (counts.get(name) || 0) + 1);
      changed = true;
    }
    return changed;
  }

  function move(to) {
    if (signal.aborted || to < 0 || to >= list.length || to === index) return;
    onNavigate?.();
    index = to;
    highlightLetter();
    render();
  }

  function start(target, resume) {
    if (!selected) return;
    const { entry } = selected.movie;
    const mark = resume && !selected.overlay.hidden && computerVideoResume(entry);
    play([entry], 0, { startAt: mark?.startAt || 0 }, undefined, target);
  }

  function syncResume(changed) {
    if (!selected) return;
    const { movie, resume, overlay, center, unavailable } = selected;
    const id = computerItemId(movie.entry);
    if (changed && changed !== id) return;
    const state = appState();
    const watching = state.startingVideoId === id || (state.isPlaying && state.currentItem?.id === id);
    const mark = !unavailable && !watching && computerVideoResume(movie.entry);
    resume.hidden = overlay.hidden = !mark;
    const label = mark ? 'Resume ' + durationText(mark.position) : 'Play';
    if (mark) resume.textContent = overlay.textContent = label;
    center.setAttribute('aria-label', label + ' ' + movie.title);
  }

  function markFavorites() {
    if (!selected) return;
    const { star } = selected;
    star.sync();
    star.button.textContent = star.button.getAttribute('aria-pressed') === 'true' ? '★ Favorited' : '☆ Favorite';
  }

  function disposeSlot(slot) {
    slot.cover.dispose();
    slot.el.remove();
    slots.delete(slot.movie);
  }

  // Preserve overlapping nodes (and decoded artwork) so CSS can animate the actual posters.
  function drawSlots() {
    const first = Math.max(0, index - 2);
    const visible = list.slice(first, index + 3);
    const hadFocus = [...slots.values()].some(slot => slot.el === doc.activeElement);
    for (const slot of slots.values()) if (!visible.includes(slot.movie)) disposeSlot(slot);
    for (const [i, movie] of visible.entries()) {
      const offset = first + i - index;
      if (!slots.has(movie)) {
        const el = button('', event => {
          if (event.detail > 1) return;
          if (selected?.movie === movie) start(el, true);
          else move(index + Number(el.dataset.offset));
        }, 'slot');
        // A native double click has already played on its first click.
        el.addEventListener('dblclick', event => {
          if (!event.detail && selected?.movie === movie) start(el, true);
        });
        const cover = computerCover(doc, movie, { loadImage, poster: true, large: true, priority: offset ? 10 : 30 });
        el.append(cover.tile);
        slots.set(movie, { movie, el, cover });
        stage.append(el);
      }
      const { el, cover } = slots.get(movie);
      cover.update(movie);
      el.dataset.offset = String(offset);
      el.classList.toggle('is-active', !offset);
      el.setAttribute('aria-label', 'Show ' + movie.title);
      el.title = movie.title;
      el.tabIndex = offset ? -1 : 0;
    }
    const center = slots.get(list[index])?.el;
    if (hadFocus) center?.focus?.({ preventScroll: true });
    return center;
  }

  function releaseSelection() {
    if (!selected) return;
    selected.controller.abort();
    selected.mini.dispose();
    selected.detachDrag?.();
    selected.center.draggable = false;
    selected.overlay.remove();
    selected = null;
  }

  function showMetadata(view, data, message) {
    const { movie, links, pills, info } = view;
    links.replaceChildren();
    for (const [name, url] of [['Wikipedia', data?.wikiUrl], ['IMDb', data?.imdbUrl]]) {
      if (!url) continue;
      const link = node('a', 'source', name);
      link.dataset.showcaseAction = name.toLowerCase();
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      links.append(link);
    }
    if (data?.rating) links.append(node('span', 'rating', data.rating));
    if (addGenres(movie, data?.genres || []) && byGenre) drawBar();
    replaceGenreButtons(pills, [...genres.get(movie)].map(name => {
      const pill = button(name, () => selectGenre(name));
      pill.dataset.genre = name;
      return pill;
    }));
    info.replaceChildren();
    if (data?.description && data.description !== data.synopsis) info.append(node('p', 'description', data.description));
    info.append(node('h3', '', 'Synopsis'), node('p', 'synopsis', data?.synopsis || message));
    for (const [title, names] of [['Director', data?.directors], ['Cast', data?.cast]]) {
      if (!names?.length) continue;
      const group = node('div', 'people');
      group.append(...names.map(name => node('span', '', name)));
      info.append(node('h3', '', title), group);
    }
  }

  function lookupsEnabled() {
    const settings = appState().settings;
    return settings?.nowPlayingWikipedia !== false && settings?.wikipedia !== false;
  }

  async function lookup(view) {
    const { movie, controller } = view;
    const enabled = lookupsEnabled();
    view.enabled = enabled;
    const hit = getCachedFilmMetadata(movie);
    if (hit || !enabled) {
      showMetadata(view, hit, 'Wikipedia lookups are off. You can enable them in Settings.');
      return;
    }
    showMetadata(view, null, 'Looking up this film…');
    view.info.setAttribute('aria-busy', 'true');
    try {
      const data = await fetchFilmMetadata(movie, { signal: controller.signal, enabled });
      if (!controller.signal.aborted) showMetadata(view, data, 'No matching film found on Wikipedia.');
    } catch {
      if (!controller.signal.aborted) showMetadata(view, null, 'Couldn’t load the synopsis. Check your connection and try again.');
    } finally {
      view.info.removeAttribute('aria-busy');
    }
  }

  function render(scrollTop = 0) {
    releaseSelection();
    const movie = list[index];
    detail.hidden = main.hidden = !movie;
    blank.hidden = Boolean(movie);
    const center = drawSlots();
    detail.replaceChildren();
    blank.replaceChildren();
    if (!movie) {
      blank.append(node('p', '', filter ? 'No matching movies in ' + filter + '.' : empty('movies')));
      if (filter) blank.append(button('Clear genre filter', () => selectGenre(''), 'filter'));
      return;
    }
    const { entry, title } = movie;
    const disconnected = offline?.(entry);
    const gone = missing?.(entry);
    const unavailable = Boolean(movie.error || disconnected || gone);
    const path = entry.rel || '';
    const folders = path.split(/[\\/]/).slice(0, -1);
    const folder = folderDisplayName?.(entry.folder);
    if (folder && folders[0] !== folder) folders.unshift(folder);
    trail.title = trail.textContent = ['Folders', ...folders].join(' / ');
    clear.hidden = !filter;
    clear.textContent = filter + ' ×';
    status.title = status.textContent = 'Showing ' + title + ' · ' + (index + 1) + ' of ' + list.length;
    prev.disabled = index === 0;
    next.disabled = index === list.length - 1;
    if ((prev.disabled && doc.activeElement === prev) || (next.disabled && doc.activeElement === next)) center.focus();
    const duration = runtime(entry);
    const specs = facts(movieResolution(entry), movieCodec(entry.vcodec));
    const size = sizeText(entry.size);
    const year = entry.year || '';
    const captionTitle = node('strong', '', title + (year ? ' (' + year + ')' : ''));
    captionTitle.title = captionTitle.textContent;
    caption.replaceChildren(captionTitle, node('span', '', facts(duration, size, specs)));
    const overlay = node('span', 'overlay');
    center.append(overlay);
    const top = node('div', 'top');
    const mini = computerCover(doc, movie, { loadImage, poster: true, priority: 20 });
    mini.tile.classList.add('computer-showcase-mini-poster');
    const head = node('div', 'head');
    const links = node('div', 'links');
    head.append(links, node('h2', '', title), node('div', 'meta', facts(year, duration)), node('div', 'spec', facts(specs, size)));
    if (disconnected) head.append(offlineBadge(doc));
    else if (gone || movie.error) {
      const badge = node('span', '', gone ? 'File missing' : 'File unavailable');
      badge.className = 'computer-offline-badge';
      badge.title = movie.error || path;
      head.append(badge);
    }
    top.append(mini.tile, head);
    const actions = node('div', 'actions');
    const resume = button('', () => start(resume, true));
    resume.dataset.showcaseAction = 'resume';
    resume.className = 'computer-video-resume';
    const playButton = button('▶ Play', () => start(playButton, false));
    playButton.dataset.showcaseAction = 'play';
    playButton.className = 'btn btn-primary';
    playButton.title = 'Play from the beginning';
    const star = computerFileStar(center, entry, title);
    star.button.dataset.showcaseAction = 'favorite';
    star.button.className = 'btn computer-showcase-favorite';
    actions.append(resume, playButton, star.button);
    if (onAddToPlaylist) {
      const add = button('+ Playlist', () => onAddToPlaylist(movie));
      add.dataset.showcaseAction = 'playlist';
      add.className = 'btn';
      add.disabled = unavailable;
      actions.append(add);
    }
    const pills = node('div', 'genres');
    const info = node('div', 'info');
    const footer = node('div', 'path', path);
    footer.title = path;
    detail.append(top, actions, pills, info, footer);
    selected = {
      movie, center, resume, overlay, mini, star, unavailable, actions, playButton, links, pills, info,
      controller: new AbortController(), detachDrag: unavailable ? null : attachCollectionDrag(center, () => movie),
    };
    markFavorites();
    syncResume();
    void lookup(selected);
    detail.scrollTop = scrollTop;
  }

  stage.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.target === stage && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      if (!event.repeat && selected) start(selected.center, true);
      return;
    }
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: list.length - 1 }[event.key];
    if (!Number.isInteger(to)) return;
    event.preventDefault();
    move(to);
  }, { signal });
  stage.addEventListener('wheel', event => {
    if (event.ctrlKey || list.length < 2) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;
    const to = index + Math.sign(delta);
    if (to < 0 || to >= list.length) return;
    event.preventDefault();
    if (event.timeStamp - lastWheel < 180) return;
    lastWheel = event.timeStamp;
    move(to);
  }, { passive: false, signal });
  const stopResume = onPartResumeChange(syncResume);
  const stopStarting = subscribe('starting-video', () => syncResume());

  function location() {
    const focused = detail.contains(doc.activeElement) ? doc.activeElement.dataset : null;
    return {
      showcase: true, key: list[index]?.key, filter, byGenre,
      focusedAction: focused?.showcaseAction, focusedGenre: focused?.genre, detailScrollTop: detail.scrollTop,
    };
  }

  return {
    location,
    update(entries, saved, { reset = false, restoreFocus = false } = {}) {
      const previousKey = list[index]?.key;
      const current = location();
      const previous = saved?.showcase ? saved : current;
      const { key: focusKey, focusedAction, focusedGenre } = restoreFocus ? previous : current;
      const key = saved?.key ?? (!reset ? previousKey : null);
      if (saved?.showcase) {
        filter = saved.filter;
        byGenre = saved.byGenre;
      }
      all = entries;
      counts.clear();
      genres.clear();
      for (const movie of all) {
        genres.set(movie, new Set());
        addGenres(movie, localFilmGenres(movie));
        addGenres(movie, getCachedFilmMetadata(movie, { touch: false })?.genres || []);
      }
      applyFilter(key, reset ? null : previous);
      if (!reset && selected && focusKey === selected.movie.key && (focusedAction || focusedGenre)) {
        const { actions, links, pills, playButton } = selected;
        const target = focusedGenre
          ? [...pills.children].find(el => el.dataset.genre === focusedGenre)
          : [...actions.children, ...links.children].find(el => el.dataset.showcaseAction === focusedAction);
        (target && !target.hidden && !target.disabled ? target : playButton).focus({ preventScroll: true });
      }
      if (previousKey != null && previousKey !== list[index]?.key) onNavigate?.();
    },
    markFavorites,
    markPlaying: () => syncResume(),
    syncLookups() {
      if (selected && selected.enabled !== lookupsEnabled()) render(detail.scrollTop);
    },
    destroy() {
      lifetime.abort();
      stopResume();
      stopStarting();
      releaseSelection();
      for (const slot of slots.values()) disposeSlot(slot);
      root.remove();
    },
  };
}
