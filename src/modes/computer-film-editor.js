import { filmWikipediaTarget, normalizeFilmGenre } from '../lib/film-fields.js';
import { fetchFilmByWikipediaTitle, localFilmGenres, parseImdbInput } from '../lib/film-metadata.js';
import { clearFilmOverride, FILM_GENRE_PRESETS, getFilmOverride, saveFilmOverride } from '../lib/film-overrides.js';

let statusId = 0;

// A draft belongs to one selection. Only changes to the preview become manual fields.
export function createFilmEditor({ movie, data, genres, node, button, cancel, saved }) {
  const controller = new AbortController();
  const { signal } = controller;
  const override = getFilmOverride(movie);
  const panel = node('div', 'editor');
  const status = node('div', 'edit-status');
  status.id = 'film-edit-status-' + ++statusId;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const controls = node('div', 'edit-actions');
  const save = button('Save', submit);
  save.className = 'btn btn-primary';
  const close = button('Cancel', cancel);
  close.className = 'btn';
  controls.append(save, close);
  if (override) {
    const reset = button('Reset to auto', () => {
      if (signal.aborted) return;
      if (clearFilmOverride(movie)) saved(null, true);
      else report('Could not reset film info. Check profile storage and try again.');
    });
    reset.className = 'btn';
    controls.append(reset);
  }

  let invalid;
  function report(message, input, before = controls) {
    invalid?.removeAttribute('aria-invalid');
    invalid?.removeAttribute('aria-describedby');
    invalid = input;
    // Keep feedback next to the relevant controls even in a short, scrolling sidebar.
    if (message) panel.insertBefore(status, input === wiki ? genreTitle : input === custom ? synopsis.parentElement : before);
    status.textContent = message;
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', status.id);
      input.focus();
    }
    if (message) status.scrollIntoView?.({ block: 'nearest' });
  }

  function row() {
    const el = node('div', 'edit-row');
    panel.append(el);
    return el;
  }
  function field(container, label, placeholder, maxLength, multiline = false) {
    const wrap = node('label', 'edit-field');
    const input = node(multiline ? 'textarea' : 'input');
    if (multiline) input.rows = 4;
    else input.type = 'text';
    input.setAttribute('aria-label', label);
    input.placeholder = placeholder;
    input.maxLength = maxLength;
    input.addEventListener('input', () => { if (invalid === input) report(''); });
    wrap.append(node('span', '', label), input);
    container.append(wrap);
    return input;
  }

  const article = row();
  const wiki = field(article, 'Wikipedia article link or title', 'https://en.wikipedia.org/wiki/... or Film Title (Year film)', 2048);
  const initialTitle = override?.wikiTitle || data?.wikiTitle || '';
  wiki.value = initialTitle;
  const lookup = button('Look up', () => lookupArticle(false));
  lookup.className = 'btn';
  article.append(lookup);

  const bubbles = node('div', 'edit-genres');
  bubbles.setAttribute('role', 'group');
  bubbles.setAttribute('aria-label', 'Genres');
  const genreTitle = node('strong', 'edit-title', 'Genres');
  panel.append(genreTitle, bubbles);
  const customRow = row();
  const custom = field(customRow, 'Add genre', 'Custom genre', 48);
  const add = button('Add', addCustom);
  add.className = 'btn';
  customRow.append(add);
  const chosen = new Set(genres);
  const options = new Map();
  function addOption(name) {
    if (options.has(name)) return;
    const pill = button(name, () => {
      if (chosen.has(name)) chosen.delete(name);
      else if (chosen.size < 12) chosen.add(name);
      else return report('Choose up to 12 genres.', null, customRow);
      pill.setAttribute('aria-pressed', String(chosen.has(name)));
      report('');
    });
    pill.setAttribute('aria-pressed', String(chosen.has(name)));
    options.set(name, pill);
    bubbles.append(pill);
  }
  for (const name of [...FILM_GENRE_PRESETS, ...chosen]) addOption(name);
  function addCustom() {
    const name = normalizeFilmGenre(custom.value).slice(0, 48).trim();
    if (!name) return report('Enter a genre to add.', custom);
    if (!chosen.has(name) && chosen.size >= 12) return report('Choose up to 12 genres.', custom);
    chosen.add(name);
    addOption(name);
    options.get(name).setAttribute('aria-pressed', 'true');
    custom.value = '';
    report('');
    custom.focus();
  }
  custom.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    addCustom();
  });

  const synopsis = field(panel, 'Synopsis', 'Enter a synopsis', 1600, true);
  const directors = field(panel, 'Directors', 'Comma-separated, e.g. Michael Mann', 8 * 82);
  const cast = field(panel, 'Cast', 'Comma-separated, e.g. Al Pacino, Robert De Niro', 16 * 82);
  const last = row();
  const rating = field(last, 'Rating', 'R, PG-13...', 16);
  const imdbId = field(last, 'IMDb link or ID', 'tt0113277 or imdb.com/title/tt...', 2048);
  const fields = { synopsis, directors, cast, rating, imdbId };
  const baseline = {};
  let originalGenres = new Set(chosen);
  function changedGenres() {
    return chosen.size !== originalGenres.size || [...chosen].some(name => !originalGenres.has(name));
  }

  function fill(source, preview = false) {
    for (const [key, input] of Object.entries(fields)) {
      if (preview && (override?.[key] || input.value !== baseline[key])) continue;
      const value = source?.[key];
      baseline[key] = input.value = Array.isArray(value) ? value.join(', ') : value || '';
    }
    if (preview && !Array.isArray(override?.genres) && !changedGenres()) {
      chosen.clear();
      for (const name of [...localFilmGenres(movie, null), ...source.genres]) {
        chosen.add(name);
        addOption(name);
      }
      originalGenres = new Set(chosen);
      for (const [name, pill] of options) pill.setAttribute('aria-pressed', String(chosen.has(name)));
    }
  }
  fill(data);
  panel.append(status, controls);
  panel.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      cancel();
    }
  });

  let preview;
  const badWiki = 'Enter an English Wikipedia article link or exact article title.';
  async function lookupArticle(andSave) {
    if (signal.aborted || lookup.disabled) return;
    const target = filmWikipediaTarget(wiki.value);
    if (!target) return report(badWiki, wiki);
    wiki.focus();
    save.disabled = lookup.disabled = wiki.readOnly = true;
    report('Looking up the article…', null, genreTitle);
    try {
      const result = await fetchFilmByWikipediaTitle(target.title, { signal });
      if (signal.aborted) return;
      if (!result) return report('No article found. Check the Wikipedia title or link.', wiki);
      preview = { title: target.title, data: result };
      wiki.value = target.title;
      fill(result, true);
      report('Article loaded. Review the details and save.', null, genreTitle);
    } catch {
      if (!signal.aborted) report('Could not load Wikipedia. Check your connection and try again.', null, genreTitle);
      return;
    } finally {
      save.disabled = lookup.disabled = wiki.readOnly = false;
    }
    if (andSave) submit();
  }

  function submit() {
    if (signal.aborted || save.disabled) return;
    const target = filmWikipediaTarget(wiki.value);
    if (wiki.value.trim() && !target) return report(badWiki, wiki);
    const id = parseImdbInput(imdbId.value);
    if (id === null) return report('Enter an IMDb title link or an ID such as tt0113277.', imdbId);
    const title = target?.title || '';
    const lookedUp = title && title === preview?.title;
    if (title && !lookedUp && title !== initialTitle) return lookupArticle(true);

    const patch = {};
    if (lookedUp || title !== initialTitle) patch.wikiTitle = title;
    for (const [key, input] of Object.entries(fields)) {
      if (input.value === baseline[key]) continue;
      if (key === 'directors' || key === 'cast') patch[key] = input.value.split(',');
      else patch[key] = key === 'imdbId' ? id : input.value;
    }
    if (changedGenres()) patch.genres = [...chosen];
    const result = saveFilmOverride(movie, patch);
    if (!result.ok) return report(result.error);
    saved(lookedUp ? preview.data : null, false);
  }

  return { panel, focus: () => wiki.focus(), destroy: () => { controller.abort(); panel.remove(); } };
}
