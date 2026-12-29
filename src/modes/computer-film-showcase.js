import { computerItemId, computerSortName, durationText, movieCodec, movieResolution, sizeText, videoTitle } from '../lib/computer-catalog.js';
import { computerVideoResume } from '../lib/computer-play.js';
import { attachCollectionDrag } from '../lib/computer-selection.js';
import {
  fetchFilmMetadata, filmLookupsEnabled, getCachedFilmMetadata, localFilmGenres, resolveFilmDisplayMetadata,
} from '../lib/film-metadata.js';
import { filmOverrideSnapshot, getFilmOverride } from '../lib/film-overrides.js';
import { createFilmEditor } from './computer-film-editor.js';
import { onPartResumeChange } from '../lib/part-resume.js';
import { getState, subscribe } from '../lib/state.js';
import { computerCover, offlineBadge } from './computer-albums.js';
import { ALPHA_LETTERS, alphaIndex, nearestAlphaLetter } from './computer-alpha-scrubber.js';
import { computerFileStar } from './computer-star.js';

const facts = (...parts) => parts.filter(Boolean).join(' · ');

// File views include episodes too. computerCover resolves posters by artEntryId.
export function showcaseMovie(entry, titleSource) {
  return {
    key: entry.id, title: videoTitle(entry, { titleSource }), entry,
    artEntryId: entry.id, cover: entry.cover, error: entry.error,
  };
}

function runtime(entry) {
  if (!(entry.duration > 0)) return '';
  const minutes = Math.floor(entry.duration / 60);
  const hours = Math.floor(minutes / 60);
  return (entry.duration_estimated ? '~' : '') + (hours ? hours + 'h ' : '') + (minutes % 60) + 'm';
}

export function mountFilmShowcase(host, {
  play, loadImage, offline, missing, empty, onNavigate, onAddToPlaylist, folderDisplayName, appState = getState,
  embedded = false, fileView,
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
  if (embedded) root.classList.add('computer-folder-files', 'is-embedded');
  const detail = node('section', 'detail');
  const main = node('div', 'main');
  const header = node('div', 'header');
  const trail = node('span', 'trail');
  trail.hidden = embedded;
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
  const strip = node('div', 'strip');
  const choices = node('div', 'choices');
  const callout = node('span', 'callout');
  callout.setAttribute('aria-hidden', 'true');
  callout.hidden = true;
  // Keep the callout outside the scrollable strip's clipping area.
  strip.append(choices, callout);
  bar.append(modes, strip);
  main.append(header, stage, caption, bar);
  const blank = node('div', 'empty');
  root.append(detail, main, blank);
  host.append(root);

  let all = [];
  let list = [];
  let index = 0;
  let byGenre = false;
  let lastBarMode;
  let lastGenre = '';
  let activeChip;
  let filter = '';
  let letters;
  let selected;
  let lastWheel = -Infinity;
  const counts = new Map();
  const genres = new Map();
  const slots = new Map();
  let drag;
  let suppressClick = false;
  const letterButtons = ALPHA_LETTERS.map((letter, i) => {
    const el = button(letter, event => {
      // A pointer press already navigated. Native keyboard activation has detail 0.
      if (!suppressClick || event.detail === 0) move(letters.first[i]);
      suppressClick = false;
    });
    el.dataset.letter = String(i);
    return el;
  });

  function revealLetter(i, offset = choices.scrollLeft || 0) {
    const viewport = drag?.rect?.width ?? choices.getBoundingClientRect?.()?.width;
    const width = choices.scrollWidth;
    if (i == null || !(viewport > 0 && width > viewport)) return;
    const cell = width / letterButtons.length;
    // Keep the entire button visible, moving only the strip.
    const next = Math.max((i + 1) * cell - viewport, Math.min(i * cell, offset));
    if (next !== choices.scrollLeft) choices.scrollLeft = next;
  }

  function scrub(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const { rect, startX, startScroll } = drag;
    const count = letterButtons.length;
    const width = Math.max(rect?.width || 0, choices.scrollWidth || 0);
    let offset = startScroll;
    const overflow = rect?.width > 0 && width > rect.width;
    if (event.type === 'pointermove' && overflow) {
      // Anchor at the exact press, then use the remaining travel to reach either end.
      const dx = event.clientX - startX;
      const toEdge = dx < 0 ? startX - rect.left : rect.left + rect.width - startX;
      const end = dx < 0 ? 0 : width - rect.width;
      if (dx) offset += (end - startScroll) * Math.min(1, Math.abs(dx) / toEdge);
    }
    const bucket = rect?.width > 0
      ? Math.max(0, Math.min(count - 1, Math.floor((event.clientX - rect.left + offset) * count / width)))
      : Number(event.target.dataset?.letter);
    if (!Number.isInteger(bucket) || (!overflow && bucket === drag.bucket)) return;
    if (bucket !== drag.bucket) {
      const direction = drag.bucket == null ? 0 : Math.sign(bucket - drag.bucket);
      drag.bucket = bucket;
      drag.target = nearestAlphaLetter(letters.first, bucket, direction);
    }
    const { target } = drag;
    if (target < 0) return;
    if (overflow) revealLetter(target, offset);
    const center = (target + .5) * width / count - (choices.scrollLeft || 0);
    move(letters.first[target]);
    callout.textContent = ALPHA_LETTERS[target];
    callout.style.left = `clamp(20px, ${center}px, 100% - 20px)`;
    callout.hidden = false;
  }

  function endScrub(event) {
    if (!drag || (event && drag.id !== event.pointerId)) return;
    const { id } = drag;
    drag = null;
    callout.hidden = true;
    choices.classList.remove('is-scrubbing');
    if (event?.type === 'pointerup') {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
    }
    try { choices.releasePointerCapture?.(id); } catch { /* Already released. */ }
  }

  choices.addEventListener('pointerdown', event => {
    if (byGenre || drag || event.isPrimary === false || (event.button != null && event.button !== 0)) return;
    event.preventDefault();
    drag = {
      id: event.pointerId, rect: choices.getBoundingClientRect?.(),
      startX: event.clientX, startScroll: choices.scrollLeft || 0,
    };
    try { choices.setPointerCapture?.(event.pointerId); } catch { /* Still usable inside the strip. */ }
    choices.classList.add('is-scrubbing');
    scrub(event);
  }, { signal });
  choices.addEventListener('pointermove', scrub, { signal });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    choices.addEventListener(type, endScrub, { signal });
  }
  choices.addEventListener('wheel', event => {
    if (!byGenre || event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    const max = choices.scrollWidth - choices.clientWidth;
    if (max <= 0) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? choices.clientWidth : 1;
    const left = choices.scrollLeft || 0;
    const next = Math.max(0, Math.min(max, left + event.deltaY * unit));
    if (next === left) return;
    event.preventDefault();
    choices.scrollLeft = next;
  }, { passive: false, signal });
  choices.addEventListener('keydown', event => {
    if (byGenre || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    let i = letterButtons.indexOf(event.target);
    if (i < 0) i = letters.buckets[index];
    do { i += step; } while (letterButtons[i]?.disabled);
    if (letterButtons[i]) {
      move(letters.first[i]);
      revealLetter(i);
      letterButtons[i].focus({ preventScroll: true });
    }
  }, { signal });

  function replaceGenreButtons(container, buttons) {
    const focused = container.contains(doc.activeElement) ? doc.activeElement.dataset.genre : undefined;
    container.replaceChildren(...buttons);
    if (focused !== undefined) {
      const restore = buttons.find(el => el.dataset.genre === focused) || buttons[0] || selected?.center;
      restore?.focus?.({ preventScroll: true });
    }
  }

  function drawBar() {
    endScrub();
    if (lastBarMode !== byGenre || (lastGenre && !filter)) choices.scrollLeft = 0;
    lastBarMode = byGenre;
    lastGenre = filter;
    activeChip = null;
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
      if (name === filter) activeChip = chip;
      chip.setAttribute('aria-pressed', String(name === filter));
      return chip;
    }));
    if (filter) revealGenre();
  }

  function revealGenre() {
    // Only move the strip. scrollIntoView can also move the enclosing page.
    const chip = activeChip?.getBoundingClientRect?.();
    const strip = choices.getBoundingClientRect?.();
    if (!chip || !strip) return;
    if (chip.left < strip.left) choices.scrollLeft += chip.left - strip.left;
    else if (chip.right > strip.right) choices.scrollLeft += chip.right - strip.right;
  }

  function highlightLetter() {
    if (byGenre) return;
    const active = letters.buckets[index];
    letterButtons.forEach((el, i) => {
      el.disabled = letters.first[i] < 0;
      el.setAttribute('aria-pressed', String(active === i));
    });
    if (!drag) revealLetter(active);
  }

  function selectGenre(name, showGenres = true) {
    if (name === filter && byGenre === showGenres) {
      if (byGenre) revealGenre();
      return;
    }
    onNavigate?.();
    byGenre = showGenres;
    if (name === filter) return drawBar();
    const restoreFocus = detail.contains(doc.activeElement) || doc.activeElement === clear || blank.contains(doc.activeElement);
    const key = list[index]?.key;
    filter = name;
    applyFilter(key);
    if (restoreFocus) selected?.center.focus?.({ preventScroll: true });
  }

  function applyFilter(key, previous = location(), refresh) {
    list = filter ? all.filter(movie => genres.get(movie).has(filter)) : all;
    index = key == null ? 0 : Math.max(0, list.findIndex(movie => movie.key === key));
    letters = alphaIndex(list, movie => computerSortName(movie.title));
    drawBar();
    render(previous?.key === list[index]?.key ? previous?.detailScrollTop : 0, refresh);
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

  function releaseSelection(keepEditor = false) {
    if (!selected) return;
    if (!keepEditor) selected.editor?.destroy();
    selected.controller.abort();
    selected.mini.dispose();
    selected.detachDrag?.();
    selected.center.draggable = false;
    selected.overlay.remove();
    selected = null;
  }

  function showMetadata(view, data, message) {
    const { movie, links, pills, info } = view;
    view.data = data;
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
    const description = data?.tagline || data?.description;
    if (description && description !== data.synopsis) info.append(node('p', 'description', description));
    info.append(node('h3', '', 'Synopsis'), node('p', 'synopsis', data?.synopsis || message));
    for (const [title, names] of [['Director', data?.directors], ['Cast', data?.cast]]) {
      if (!names?.length) continue;
      const group = node('div', 'people');
      group.append(...names.map(name => node('span', '', name)));
      info.append(node('h3', '', title), group);
    }
  }

  const lookupsEnabled = () => filmLookupsEnabled(appState().settings);

  function indexGenres() {
    const overrideFor = filmOverrideSnapshot();
    const enabled = lookupsEnabled();
    counts.clear();
    genres.clear();
    for (const movie of all) {
      const override = overrideFor(movie);
      genres.set(movie, new Set());
      addGenres(movie, localFilmGenres(movie, override));
      if (enabled && !Array.isArray(override?.genres)) {
        addGenres(movie, getCachedFilmMetadata(movie, { touch: false, override })?.genres || []);
      }
    }
  }

  function toggleEditor(view) {
    if (!view || selected !== view) return;
    const { edit, movie, info, pills } = view;
    if (view.editor) {
      view.editor.destroy();
      view.editor = null;
      info.hidden = pills.hidden = false;
      edit.setAttribute('aria-expanded', 'false');
      edit.focus();
      return;
    }
    view.editor = createFilmEditor({
      movie, data: view.data, genres: genres.get(movie), node, button,
      cancel: () => toggleEditor(selected),
      saved(preview, retryMiss) {
        if (selected?.movie.key !== movie.key) return;
        indexGenres();
        // Keep the edited film selected even when its last matching tag was removed.
        if (filter && !genres.get(selected.movie).has(filter)) filter = '';
        applyFilter(movie.key, null, { preview, retryMiss });
        selected?.edit.focus();
      },
    });
    info.hidden = pills.hidden = true;
    edit.setAttribute('aria-expanded', 'true');
    detail.insertBefore(view.editor.panel, pills);
    view.editor.focus();
  }

  async function lookup(view, { preview, retryMiss } = {}) {
    const { movie, controller } = view;
    const enabled = lookupsEnabled();
    view.enabled = enabled;
    const override = getFilmOverride(movie);
    const hit = preview || (enabled && getCachedFilmMetadata(movie, { override }));
    const local = resolveFilmDisplayMetadata(movie, hit || null, override);
    const emptyMessage = 'No Wikipedia details found for this film. Use Edit info to link a Wikipedia article or enter details manually.';
    if (hit || !enabled) {
      showMetadata(view, local, enabled ? emptyMessage : 'Wikipedia lookups are off. Use Edit info to enter details manually.');
      return;
    }
    showMetadata(view, local, 'Looking up this film…');
    view.info.setAttribute('aria-busy', 'true');
    try {
      const data = await fetchFilmMetadata(movie, { signal: controller.signal, enabled, retryMiss });
      if (!controller.signal.aborted) showMetadata(view, data, emptyMessage);
    } catch {
      if (!controller.signal.aborted) showMetadata(view, local, 'Couldn’t load the synopsis. Try again or use Edit info to add details.');
    } finally {
      view.info.removeAttribute('aria-busy');
    }
  }

  function render(scrollTop = 0, refresh) {
    const movie = list[index];
    // Keep the live fields (including selection, focus and pending previews)
    // attached while rebuilding the surrounding metadata and poster slots.
    const editor = !refresh && movie && selected?.movie.key === movie.key ? selected.editor : null;
    releaseSelection(Boolean(editor));
    detail.hidden = main.hidden = !movie;
    blank.hidden = Boolean(movie);
    const center = drawSlots();
    if (editor) {
      for (const child of [...detail.children]) if (child !== editor.panel) child.remove();
    } else detail.replaceChildren();
    blank.replaceChildren();
    if (!movie) {
      const noun = embedded || fileView === 'showcase' ? 'videos' : 'movies';
      blank.append(node('p', '', filter ? 'No matching movies in ' + filter + '.' : empty(noun)));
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
    const edit = button('Edit info', () => toggleEditor(view));
    edit.className = 'btn';
    edit.dataset.showcaseAction = 'edit';
    edit.setAttribute('aria-expanded', 'false');
    actions.append(edit);
    const pills = node('div', 'genres');
    const info = node('div', 'info');
    const footer = node('div', 'path', path);
    footer.title = path;
    if (editor) {
      detail.insertBefore(top, editor.panel);
      detail.insertBefore(actions, editor.panel);
      edit.setAttribute('aria-expanded', 'true');
      pills.hidden = info.hidden = true;
      detail.append(pills, info, footer);
    } else detail.append(top, actions, pills, info, footer);
    const view = {
      editor, edit, movie, center, resume, overlay, mini, star, unavailable, actions, playButton, links, pills, info,
      controller: new AbortController(), detachDrag: unavailable ? null : attachCollectionDrag(center, () => movie),
    };
    selected = view;
    markFavorites();
    syncResume();
    void lookup(view, refresh);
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
      focusedStage: doc.activeElement === stage,
      focusedPoster: Boolean(selected && doc.activeElement === selected.center),
      focusedAction: focused?.showcaseAction, focusedGenre: focused?.genre, detailScrollTop: detail.scrollTop,
    };
  }

  return {
    location,
    get editingFilm() { return Boolean(selected?.editor); },
    viewport: root,
    focus: () => selected?.center.focus({ preventScroll: true }),
    focusedRow: () => selected && root.contains(doc.activeElement) ? { key: selected.movie.key, index } : null,
    captureAnchor: () => selected && {
      anchorKey: selected.movie.key, anchorOffset: 0, anchorExact: true, film: location(),
    },
    revealEntry: id => move(list.findIndex(movie => movie.key === id)),
    update(entries, saved, { reset = false, restoreFocus = false } = {}) {
      const previousKey = list[index]?.key;
      const current = location();
      const previous = saved?.showcase ? saved : current;
      const { key: focusKey, focusedAction, focusedGenre, focusedPoster } = restoreFocus ? previous : current;
      const key = saved?.key ?? saved?.anchorKey ?? (!reset ? previousKey : null);
      if (saved?.showcase) {
        filter = saved.filter;
        byGenre = saved.byGenre;
      }
      all = entries;
      indexGenres();
      applyFilter(key, reset ? null : previous);
      const restoreSelection = !reset && selected && (focusedPoster || focusedAction || focusedGenre);
      if (restoreFocus && !reset && selected && previous.focusedStage) {
        stage.focus({ preventScroll: true });
      } else if (restoreSelection && (focusedPoster || focusKey !== selected.movie.key)) {
        selected.center.focus({ preventScroll: true });
      } else if (restoreSelection) {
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
      if (selected && selected.enabled !== lookupsEnabled()) {
        indexGenres();
        if (filter && !genres.get(selected.movie).has(filter)) filter = '';
        applyFilter(selected.movie.key);
      }
    },
    destroy() {
      endScrub();
      lifetime.abort();
      stopResume();
      stopStarting();
      releaseSelection();
      for (const slot of slots.values()) disposeSlot(slot);
      root.remove();
    },
  };
}
