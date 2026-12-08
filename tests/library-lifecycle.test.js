import test from 'node:test';
import assert from 'node:assert/strict';

import {
  closeDetail, detailTagsAndDescription, getRestorableDetailItem, openDetail,
} from '../src/modes/library/detail.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { view } from '../src/modes/library/state.js';
import { nextBrokenItem } from '../src/modes/library/index.js';
import { readFileSync } from 'node:fs';
import { getState, normalizeSettings, setMode } from '../src/lib/state.js';
import { FakeElement } from './helpers/fake-dom.js';

function mountFakeDetail(itemId) {
  view.detailItemId = itemId;
  ui.root = new FakeElement('library-root');
  ui.root.classList.add('has-detail');
  ui.detailPanel = new FakeElement('detail-panel', 'aside');
}

test('Library teardown removes stale panel DOM but preserves its selected item', () => {
  mountFakeDetail('archive:selected');

  closeDetail({ preserveSelection: true });

  assert.equal(ui.detailPanel, null);
  assert.equal(ui.root.classList.contains('has-detail'), false);
  assert.equal(view.detailItemId, 'archive:selected');

  const selected = { id: 'archive:selected', title: 'Selected media' };
  assert.equal(
    getRestorableDetailItem(selected, new Map(), []),
    selected,
  );
});

test('an explicit detail close clears restoration while fallback lookup survives player stop', () => {
  const selected = { id: 'archive:selected', title: 'Selected media' };
  mountFakeDetail(selected.id);
  assert.equal(
    getRestorableDetailItem(null, new Map([[selected.id, selected]]), []),
    selected,
  );

  closeDetail();

  assert.equal(view.detailItemId, null);
  assert.equal(getRestorableDetailItem(selected, new Map(), [selected]), null);
});

test('Library remount restores the selected detail identity instead of an unrelated player item', () => {
  const selected = { id: 'archive:selected', title: 'Selected detail' };
  const playing = { id: 'radio:playing', title: 'Unrelated player item' };
  mountFakeDetail(selected.id);

  assert.equal(
    getRestorableDetailItem(playing, new Map([[selected.id, selected]]), []),
    selected,
  );
  closeDetail();
});

test('turning policy off closes a nonfavorite explicit detail instead of retaining a placeholder', () => {
  mountFakeDetail('owncast:explicit');
  openDetail({
    id: 'owncast:explicit', source: 'owncast', type: 'tv',
    content_rating: 'explicit', title: 'Sensitive title',
  });
  assert.equal(ui.detailPanel, null);
  assert.equal(view.detailItemId, null);
});

test('Library Try next requires a distinct playable item in the current view', () => {
  const prevMode = getState().mode;
  const prevItems = view.items;
  const prevSource = view.activeSource;
  const prevCurrentId = view.currentId;
  const movieA = { id: 'vod:a', title: 'Movie A', source: 'internet-archive', type: 'video', stream_kind: 'video' };
  const movieB = { id: 'vod:b', title: 'Movie B', source: 'internet-archive', type: 'video', stream_kind: 'video' };
  const hiddenB = { ...movieB, __contentHidden: true };
  try {
    view.activeSource = 'all';
    setMode('library');

    // Single item in view: never loops back onto the broken movie.
    view.items = [movieA];
    view.currentId = movieA.id;
    assert.equal(nextBrokenItem(movieA), null);

    // Second item hidden by content policy: still no distinct playable next item.
    view.items = [movieA, hiddenB];
    assert.equal(nextBrokenItem(movieA), null);

    // Two playable items: advances to movieB even if view.currentId is stale.
    view.items = [movieA, movieB];
    view.currentId = 'stale:id';
    assert.equal(nextBrokenItem(movieA)?.id, movieB.id);

    // Leaving Library mode disables Library's Try next candidate.
    setMode('now-playing');
    assert.equal(nextBrokenItem(movieA), null);
  } finally {
    view.items = prevItems;
    view.activeSource = prevSource;
    view.currentId = prevCurrentId;
    setMode(prevMode);
  }
});

/* ---- Issue 6: the detail panel's tags and description ---- */

class PanelNode extends FakeElement {
  constructor(id = '', tag = 'div') {
    super(id, tag);
    this.parentNode = null;
    this.className = '';
  }
  get isConnected() {
    let node = this;
    while (node) { if (node.root) return true; node = node.parentNode; }
    return false;
  }
  get innerHTML() { return ''; }
  set innerHTML(value) { if (value === '') for (const child of [...this.children]) this.removeChild(child); }
  appendChild(child) {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (!ref) return this.appendChild(child);
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.children.splice(this.children.indexOf(ref), 0, child);
    return child;
  }
  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  remove() { this.parentNode?.removeChild(this); }
  contains(node) {
    for (let current = node; current; current = current.parentNode) if (current === this) return true;
    return false;
  }
  focus() { globalThis.document.activeElement = this; }
  all() { return this.children.flatMap((child) => [child, ...(child.all?.() || [])]); }
}

/** Opens the real detail panel for an item on a fake page and returns its nodes. */
function renderDetail(item) {
  const state = getState();
  const previous = {
    settings: state.settings, root: ui.root, panel: ui.detailPanel, detailItemId: view.detailItemId,
    document: globalThis.document, fetch: globalThis.fetch, window: globalThis.window,
  };
  globalThis.fetch = () => new Promise(() => {});
  globalThis.window = {};
  globalThis.document = {
    activeElement: null,
    createElement: (tag) => new PanelNode('', tag),
    createTextNode: (text) => Object.assign(new PanelNode('', '#text'), { textContent: text }),
  };
  state.settings = normalizeSettings({});
  const root = new PanelNode('', 'div');
  root.root = true;
  ui.root = root;
  ui.detailPanel = null;
  try {
    openDetail(item);
    const nodes = ui.detailPanel.all();
    const withClass = (name) => nodes.filter((node) => String(node.className).split(/\s+/).includes(name));
    return {
      badge: withClass('source-badge')[0]?.textContent,
      tags: withClass('detail-tag').map((node) => node.textContent),
      tagHosts: withClass('detail-tags').length,
      chips: withClass('chip').length,
      descriptions: withClass('detail-description').map((node) => node.textContent),
      texts: nodes.map((node) => node.textContent).filter(Boolean),
    };
  } finally {
    closeDetail();
    state.settings = previous.settings;
    ui.root = previous.root;
    ui.detailPanel = previous.panel;
    view.detailItemId = previous.detailItemId;
    globalThis.document = previous.document;
    globalThis.fetch = previous.fetch;
    globalThis.window = previous.window;
  }
}

const playlistChannel = (fields) => ({
  id: `playlist:test:${fields.title}`, source: 'playlist', type: 'tv', stream_url: 'https://example.test/live.m3u8',
  stream_kind: 'hls', delivery: 'live', country: '', language: '', year: null, license: 'See provider terms',
  content_rating: 'unrated', ...fields,
});

test('Issue 6: a playlist channel shows its group once, as a plain tag, with no repeated description', () => {
  const shown = renderDetail(playlistChannel({
    title: 'Pluto Movies', tags: ['Entertainment'], description: 'Entertainment',
    _extra: { playlistName: 'PLUTO - LIVE' },
  }));
  assert.equal(shown.badge, 'PLUTO - LIVE');
  assert.deepEqual(shown.tags, ['Entertainment']);
  assert.equal(shown.texts.filter((text) => text === 'Entertainment').length, 1, 'Entertainment appears once');
  assert.equal(shown.chips, 0, 'tags are not clickable-looking chips');
  assert.equal(shown.tagHosts, 1);
  assert.deepEqual(shown.descriptions, [], 'no repeated or empty description paragraph');
});

test('Issue 6: iptv-org categories are shown once as tags; their joined description is left out', () => {
  const shown = renderDetail({
    id: 'iptv-org:news', source: 'iptv-org', type: 'tv', title: 'World News 24',
    stream_url: 'https://example.test/news.m3u8', stream_kind: 'hls', delivery: 'live',
    tags: ['news', 'entertainment', 'News'], description: 'News, Entertainment',
    country: 'US', language: 'eng', content_rating: 'not-explicit',
  });
  assert.deepEqual(shown.tags, ['news', 'entertainment'], 'case-insensitive duplicates dropped, first casing kept');
  assert.equal(shown.chips, 0);
  assert.deepEqual(shown.descriptions, []);
});

test('Issue 6: a group named after its playlist adds neither a tag nor a description', () => {
  const shown = renderDetail(playlistChannel({
    title: 'Aftermath One', tags: ['Aftermath'], description: 'Aftermath',
    _extra: { playlistName: 'Aftermath' },
  }));
  assert.equal(shown.badge, 'Aftermath');
  assert.deepEqual(shown.tags, []);
  assert.equal(shown.tagHosts, 0, 'no empty tag row');
  assert.deepEqual(shown.descriptions, []);
  assert.equal(shown.texts.filter((text) => /aftermath/i.test(text) && text !== 'Aftermath One').length, 1);
});

test('Issue 6: a real description is still shown beside its tags', () => {
  const description = 'Classic 1990s anime series about a crew of space bounty hunters.';
  const shown = renderDetail({
    id: 'internet-archive:anime', source: 'internet-archive', type: 'video', title: 'Space Crew',
    tags: ['Anime', '  ', ''], description: `  ${description}  `,
  });
  assert.deepEqual(shown.tags, ['Anime']);
  assert.deepEqual(shown.descriptions, [description]);
});

test('Issue 6: tags matching the header (country, language, rating) are not repeated; at most 12 tags', () => {
  const header = detailTagsAndDescription(
    { tags: ['US', 'ENG', 'Explicit', 'Music', 'music', ...Array.from({ length: 20 }, (_, i) => `Tag ${i}`)] },
    { shown: ['IPTV-org', 'US', 'eng', 'Explicit'], description: 'Music | Explicit' },
  );
  assert.deepEqual(header.tags, ['Music', ...Array.from({ length: 11 }, (_, i) => `Tag ${i}`)]);
  assert.equal(header.description, '', 'a list of already shown words is not a description');
  // Separators: semicolon, pipe and bullet lists of known tags are all left out.
  for (const description of ['Movies;Kids', 'Movies | Kids', 'Movies \u2022 Kids', 'movies, kids']) {
    assert.equal(detailTagsAndDescription({ tags: ['Movies', 'Kids'] }, { description }).description, '');
  }
  // A description with anything new in it stays.
  assert.equal(detailTagsAndDescription({ tags: ['Movies'] }, { description: 'Movies, Drama' }).description, 'Movies, Drama');
  // The Computer tab's subtitle is always kept.
  assert.equal(detailTagsAndDescription({ tags: ['Rock'] }, { description: 'Rock', local: true }).description, 'Rock');
});

test('Issue 6: detail tags are styled as plain labels, not as clickable chips', () => {
  const css = readFileSync(new URL('../src/styles/library.css', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../src/modes/library/detail.js', import.meta.url), 'utf8');
  const rule = css.match(/\n\.detail-tag \{([^}]*)\}/)?.[1] || '';
  const descRule = css.match(/\n\.detail-description \{([^}]*)\}/)?.[1] || '';
  assert.match(rule, /cursor: default;/);
  assert.doesNotMatch(rule, /cursor: pointer/);
  assert.match(rule, /max-width: 100%;/);
  assert.match(rule, /overflow-wrap: anywhere;/);
  assert.doesNotMatch(css, /\.detail-tag:hover/);
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.detail-tag \{[^}]*CanvasText/);
  assert.match(descRule, /margin: 0;/);
  assert.match(descRule, /overflow-wrap: anywhere;/);
  assert.match(js, /className: 'detail-tag'/);
  assert.doesNotMatch(js, /className: 'chip'/);
  assert.doesNotMatch(js, /className: 'detail-description', text: description \|\| ''/);
});

test('Issue 6 hardening: non-string tags/descriptions, internal whitespace, overflow tags, and separators', () => {
  // Non-string tag entries and non-string descriptions are safely ignored; internal whitespace is normalized.
  const messy = detailTagsAndDescription(
    { tags: [null, undefined, 42, true, {}, ['x'], '  News   TV  ', 'News\tTV', ''] },
    { shown: [null, undefined, {}, 'IPTV-org'], description: { bad: true } },
  );
  assert.deepEqual(messy.tags, ['News TV']);
  assert.equal(messy.description, '');
  assert.equal(detailTagsAndDescription({ tags: ['News'] }, { description: null }).description, '');
  assert.equal(detailTagsAndDescription({ tags: ['News'] }, { description: undefined }).description, '');
  assert.equal(detailTagsAndDescription({ tags: ['News'] }, { description: 123 }).description, '');

  // >12 tags: a description matching ONLY an unrendered overflow tag (#13) stays visible,
  // while a full Radio Browser tag-list dump overlapping rendered tags is still dropped.
  const manyTags = Array.from({ length: 15 }, (_, i) => `Tag ${i}`);
  assert.equal(
    detailTagsAndDescription({ tags: manyTags }, { description: 'Tag 12' }).description,
    'Tag 12',
    'unrendered overflow tag is not silently dropped when it is the description',
  );
  assert.equal(
    detailTagsAndDescription({ tags: manyTags }, { description: 'Tag 12, Tag 13' }).description,
    'Tag 12, Tag 13',
  );
  assert.equal(
    detailTagsAndDescription({ tags: manyTags }, { description: manyTags.join(', ') }).description,
    '',
    'multi-tag dump overlapping rendered tags is suppressed',
  );

  // Middle dot, trailing comma/whitespace, and trailing period around tag lists are recognized.
  for (const description of ['Entertainment, ', 'News \u00b7 Entertainment', 'News, Entertainment.', 'Entertainment.']) {
    assert.equal(
      detailTagsAndDescription({ tags: ['news', 'entertainment'] }, { description }).description,
      '',
      `redundant list "${description}" is left out`,
    );
  }

  // Genuine multi-word sentences containing commas must never be dropped.
  const sentence = 'News, weather, and live sports from London.';
  assert.equal(
    detailTagsAndDescription({ tags: ['News', 'Sports'] }, { description: sentence }).description,
    sentence,
  );
  const twoClause = 'News, broadcast live every evening.';
  assert.equal(
    detailTagsAndDescription({ tags: ['News'] }, { description: twoClause }).description,
    twoClause,
  );
});

test('Issue 6 hardening: header year/license/title handling and __contentHidden defense in depth', () => {
  // Year and shown license in the header are not repeated as tags; real descriptions stay intact.
  const archiveShown = renderDetail({
    id: 'internet-archive:doc1', source: 'internet-archive', type: 'video', title: 'Flight 1969',
    year: 1969, license: 'Public Domain',
    tags: ['1969', 'Public Domain', 'Aviation'],
    description: '1969 public domain documentary, restored from film.',
  });
  assert.deepEqual(archiveShown.tags, ['Aviation']);
  assert.deepEqual(archiveShown.descriptions, ['1969 public domain documentary, restored from film.']);

  // A description that literally echoes the title is dropped, while a genre tag matching the title stays.
  assert.deepEqual(
    detailTagsAndDescription({ title: 'Jazz', tags: ['Jazz'] }, { description: 'Jazz' }),
    { tags: ['Jazz'], description: '' },
  );
  assert.deepEqual(
    detailTagsAndDescription({ title: 'Aftermath One', tags: ['News'] }, { description: 'Aftermath One' }),
    { tags: ['News'], description: '' },
  );
  // Title with a comma is never split to suppress unrelated descriptions.
  assert.equal(
    detailTagsAndDescription({ title: 'News, Sports', tags: [] }, { description: 'News' }).description,
    'News',
  );

  // __contentHidden never leaks explicit tags or descriptions in detailTagsAndDescription or openDetail.
  const leaked = detailTagsAndDescription(
    { title: 'Secret', tags: ['ExplicitTag', 'Adult'], description: 'Secret text', __contentHidden: true },
    { description: 'Secret text' },
  );
  assert.deepEqual(leaked, { tags: [], description: '' });

  const state = getState();
  const prevFavs = state.favorites;
  try {
    const explicitFav = {
      id: 'iptv-org:nsfw-fav', source: 'iptv-org', type: 'tv', title: 'Hidden Channel',
      stream_url: 'https://example.test/nsfw.m3u8', stream_kind: 'hls', delivery: 'live',
      tags: ['Explicit', 'Adult'], description: 'Explicit description',
      content_rating: 'explicit',
    };
    state.favorites = [explicitFav];
    const hiddenShown = renderDetail(explicitFav);
    assert.deepEqual(hiddenShown.tags, []);
    assert.equal(hiddenShown.tagHosts, 0);
    assert.deepEqual(hiddenShown.descriptions, ['Enable explicit/NSFW content in Settings to reveal this saved favorite.']);

    // Unstripped __contentHidden object also leaks neither tags nor description in openDetail.
    const unstripped = renderDetail({
      id: 'playlist:test:masked', source: 'playlist', type: 'tv', title: 'Masked',
      stream_url: 'https://example.test/live.m3u8', stream_kind: 'hls', delivery: 'live',
      tags: ['PrivateGroup'], description: 'Private description', __contentHidden: true,
    });
    assert.deepEqual(unstripped.tags, []);
    assert.deepEqual(unstripped.descriptions, []);
  } finally {
    state.favorites = prevFavs;
  }
});
