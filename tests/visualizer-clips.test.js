import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DEFAULT_VISUALIZER_CLIP_BLEND_AMOUNT, DEFAULT_VISUALIZER_CLIP_SOURCES, VISUALIZER_CLIP_BARS, VISUALIZER_CLIP_BLENDS, VISUALIZER_CLIP_BLEND_MAX,
  VISUALIZER_CLIP_BLEND_MIN, VISUALIZER_CLIP_BLEND_STEP, VISUALIZER_CLIP_FITS, VISUALIZER_CLIP_HIDDEN_MAX, VISUALIZER_CLIP_MODES,
  VISUALIZER_CLIP_SAVED_MAX, VISUALIZER_CLIP_SHUFFLE, VISUALIZER_CLIP_SOURCE_IDS, VISUALIZER_CLIP_STYLES, VISUALIZER_PANEL_SECTIONS,
  normalizeVisualizerClipHidden, normalizeVisualizerClipBlendAmount, normalizeVisualizerClipSaved, normalizeVisualizerClipSources,
  normalizeVisualizerExtras,
} from '../src/lib/visualizer-settings.js';
import { normalizeSettings } from '../src/lib/state.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { createPeerTubeAdapter, search as searchPeerTube, browse as browsePeerTube, resolveStream as resolvePeerTube } from '../src/adapters/peertube.js';
import {
  CLIP_ALL_SOURCES, CLIP_QUICK_CHIPS, CLIP_SOURCE_CHOICES, compactClip, isPlayableClipUrl, resolveClipStream, searchClips,
} from '../src/visualizer/clip-search.js';
import {
  CLIP_LOAD_TIMEOUT_MS, CLIP_SEEK_TIMEOUT_MS, createClipDecks, measureFrames, nextProbeTime, pickSafeStart, probePasses, safeZone,
} from '../src/visualizer/clip-decks.js';
import {
  CLIP_BLENDS, CLIP_BLEND_ORDER, CLIP_FITS, CLIP_FRAGMENT, CLIP_STYLES, createClipRenderer, createLumaCeiling,
} from '../src/visualizer/clip-renderer.js';
import {
  CLIP_BAR_CHOICES, CLIP_BLEND_CHOICES, CLIP_FIT_CHOICES, CLIP_MODE_CHOICES, CLIP_SOURCE_TOGGLES, CLIP_TEXT, CLIP_STYLE_CHOICES, clipSummary,
} from '../src/visualizer/clip-panel.js';
import { createClipController } from '../src/visualizer/clip-controller.js';
import { createFxChain } from '../src/visualizer/fx-chain.js';
import { createSceneRenderer, SIM_PROGRAM } from '../src/visualizer/scene-renderer.js';
import { FakeGL, FakeNodeEl } from './helpers/visualizer-fakes.js';

/* Clip Scenes: the settings, the search over several sources, the stream
   through the app's relay, the two video decks, the WebGL renderer and the
   controller with its panel. No network, no GPU, fake videos and timers. */

const BRITISH_RE = /colour|favourite|centre|grey|licence/i;
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const flush = async (rounds = 30) => {
  for (let index = 0; index < rounds; index += 1) await new Promise((resolve) => setImmediate(resolve));
};

/* ---------------- Doubles ---------------- */

class FakeVideo extends EventTarget {
  constructor() {
    super();
    this.tagName = 'VIDEO';
    this.attributes = new Map();
    this.readyState = 0;
    this.duration = Number.NaN;
    this.time = 0;
    this.paused = true;
    this.plays = 0;
    this.src = '';
    this.videoWidth = 640;
    this.videoHeight = 360;
    this.fakeDuration = 120;
    this.seeks = [];
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); if (name === 'src') this.src = ''; }
  get currentTime() { return this.time; }
  set currentTime(value) {
    this.time = value;
    this.seeks.push(value);
    queueMicrotask(() => this.dispatchEvent(new Event('seeked')));
  }
  load() {
    if (!this.src) { this.readyState = 0; return; }
    queueMicrotask(() => {
      this.duration = this.fakeDuration;
      this.readyState = 4;
      this.dispatchEvent(new Event('loadedmetadata'));
      this.dispatchEvent(new Event('canplay'));
    });
  }
  play() { this.paused = false; this.plays += 1; return Promise.resolve(); }
  pause() { this.paused = true; }
}

function fakeDoc() {
  const videos = [];
  return {
    videos,
    createElement(tag) {
      if (tag === 'video') { const video = new FakeVideo(); videos.push(video); return video; }
      return new FakeNodeEl(tag);
    },
  };
}

function fakeTimers() {
  let next = 0;
  let now = 1000;
  const pending = new Map();
  return {
    pending,
    setTimeout(fn, ms) { next += 1; pending.set(next, { fn, ms }); return next; },
    clearTimeout(id) { pending.delete(id); },
    now: () => now,
    advance(ms) { now += ms; },
    fire(ms) {
      for (const [id, entry] of [...pending]) {
        if (entry.ms === ms) { pending.delete(id); entry.fn(); }
      }
    },
  };
}

const PASS = Object.freeze({ meanLuma: 0.4, contrast: 0.1, motion: 0.05 });
const passProbe = async () => PASS;
const relayFor = async (clip) => ({ url: `/api/v1/media/m-${clip.id}/stream`, sameOrigin: true, mediaId: `m-${clip.id}`, computerToken: null });
const card = (id, source = 'internet-archive') => ({
  id, source, title: `Clip ${id}`, url: '', identifier: id, thumb: '',
});

function videoItem(id, extra = {}) {
  return {
    id, type: 'video', stream_kind: 'video', title: `Title ${id}`, stream_url: '', thumbnail: '', _extra: { needsResolve: true, identifier: id.split(':')[1] }, ...extra,
  };
}

/* ---------------- Settings ---------------- */

test('settings: Clip Scenes defaults to Scenes only; bad values fall back; the panel has a Clip Scenes section', () => {
  const plain = normalizeVisualizerExtras({});
  assert.equal(plain.visualizerClipMode, 'scenes');
  assert.equal(plain.visualizerClipStyle, 'neon_edge');
  assert.equal(plain.visualizerClipSource, 'all');
  assert.deepEqual(plain.visualizerClipSources, ['internet-archive', 'nasa', 'wikimedia']);
  assert.equal(plain.visualizerClipQuery, '');
  assert.equal(plain.visualizerClipPool, 'search');
  assert.deepEqual(plain.visualizerClipSaved, []);
  assert.deepEqual(plain.visualizerClipHidden, []);
  assert.equal(plain.visualizerClipBars, 16);
  const odd = normalizeVisualizerExtras({
    visualizerClipMode: 'both', visualizerClipStyle: 'sepia', visualizerClipSource: 'youtube', visualizerClipPool: 'mine', visualizerClipBars: 12, visualizerClipQuery: 7,
  });
  assert.deepEqual(
    [odd.visualizerClipMode, odd.visualizerClipStyle, odd.visualizerClipSource, odd.visualizerClipPool, odd.visualizerClipBars, odd.visualizerClipQuery],
    ['scenes', 'neon_edge', 'all', 'search', 16, ''],
  );
  const good = normalizeVisualizerExtras({
    visualizerClipMode: 'mix', visualizerClipStyle: 'kaleido', visualizerClipSource: 'nasa', visualizerClipPool: 'saved', visualizerClipBars: '32', visualizerClipQuery: '  space  ',
  });
  assert.deepEqual(
    [good.visualizerClipMode, good.visualizerClipStyle, good.visualizerClipSource, good.visualizerClipPool, good.visualizerClipBars, good.visualizerClipQuery],
    ['mix', 'kaleido', 'nasa', 'saved', 32, 'space'],
  );
  assert.deepEqual(VISUALIZER_CLIP_BARS, [2, 4, 8, 16, 32]);
  assert.deepEqual(CLIP_BAR_CHOICES, [[2, '2 bars'], [4, '4 bars'], [8, '8 bars'], [16, '16 bars'], [32, '32 bars']]);
  for (const [input, expected] of [[2, 2], ['2', 2], [4, 4], ['4', 4]]) {
    assert.equal(normalizeVisualizerExtras({ visualizerClipBars: input }).visualizerClipBars, expected);
  }
  assert.equal(normalizeVisualizerExtras({ visualizerClipQuery: 'x'.repeat(300) }).visualizerClipQuery.length, 120);
  assert.equal(VISUALIZER_PANEL_SECTIONS[1], 'clips');
  assert.ok(VISUALIZER_PANEL_SECTIONS.includes('clips'));
  assert.deepEqual(normalizeVisualizerExtras({ visualizerFolded: ['picture', 'clips'] }).visualizerFolded, ['clips', 'picture']);
  // Kept through the app's settings.
  const kept = normalizeSettings({ visualizerClipMode: 'clips', visualizerClipStyle: 'thermal', visualizerClipHidden: ['a'] });
  assert.deepEqual([kept.visualizerClipMode, kept.visualizerClipStyle, kept.visualizerClipHidden], ['clips', 'thermal', ['a']]);
});

test('settings: Search in holds any mix of sources, never none; the single saved source upgrades', () => {
  assert.deepEqual([...VISUALIZER_CLIP_SOURCE_IDS], ['internet-archive', 'nasa', 'wikimedia', 'peertube', 'computer']);
  assert.deepEqual([...DEFAULT_VISUALIZER_CLIP_SOURCES], ['internet-archive', 'nasa', 'wikimedia']);
  assert.deepEqual(normalizeVisualizerClipSources(undefined), ['internet-archive', 'nasa', 'wikimedia']);
  assert.deepEqual(normalizeVisualizerClipSources(['computer', 'nasa', 'nasa', 'youtube', 7]), ['nasa', 'computer'], 'known, once, in order');
  assert.deepEqual(normalizeVisualizerClipSources([]), ['internet-archive', 'nasa', 'wikimedia'], 'never none');
  assert.deepEqual(normalizeVisualizerClipSources(['bogus'], 'nasa'), ['internet-archive', 'nasa', 'wikimedia'], 'a list wins over the old field');
  assert.deepEqual(normalizeVisualizerClipSources(undefined, 'all'), ['internet-archive', 'nasa', 'wikimedia']);
  assert.deepEqual(normalizeVisualizerClipSources(undefined, 'peertube'), ['peertube']);
  assert.deepEqual(normalizeVisualizerClipSources(undefined, 'youtube'), ['internet-archive', 'nasa', 'wikimedia']);
  assert.deepEqual(normalizeVisualizerExtras({ visualizerClipSource: 'computer' }).visualizerClipSources, ['computer'], 'an older single source upgrades');
  assert.deepEqual(normalizeVisualizerExtras({ visualizerClipSources: ['peertube', 'nasa'], visualizerClipSource: 'computer' }).visualizerClipSources, ['nasa', 'peertube']);
  assert.deepEqual(normalizeSettings({ visualizerClipSources: ['wikimedia', 'computer'] }).visualizerClipSources, ['wikimedia', 'computer'], 'kept through the app settings');
});

test('settings: My Clips are checked, deduplicated and capped; hidden ids are unique and capped', () => {
  const list = normalizeVisualizerClipSaved([
    {
      id: ' internet-archive:a1 ', source: 'internet-archive', title: ' A ', url: 'https://archive.org/a.mp4', identifier: 'a1', thumb: 'https://archive.org/t.jpg',
    },
    { id: 'internet-archive:a1', source: 'internet-archive', title: 'Twice' },
    { id: 'x1', source: 'all', title: 'All is not a source' },
    { id: 'x2', source: 'youtube', title: 'Unknown source' },
    { id: 'x3', source: 'nasa', title: 'Bad URL', url: 'ftp://example.org/a.mp4' },
    { id: 'x4', source: 'nasa', title: 'Script', url: 'javascript:alert(1)' },
    { id: 'y'.repeat(181), source: 'nasa', title: 'Long id' },
    { id: 'computer:c1', source: 'computer', title: 'T'.repeat(200), url: '/api/v1/computer/media/abc' },
    'not a clip',
    null,
  ]);
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], {
    id: 'internet-archive:a1', source: 'internet-archive', title: 'A', url: 'https://archive.org/a.mp4', identifier: 'a1', thumb: 'https://archive.org/t.jpg',
  });
  assert.equal(list[1].title.length, 160);
  assert.equal(list[1].url, '/api/v1/computer/media/abc');
  const many = Array.from({ length: 100 }, (_, n) => ({ id: `nasa:${n}`, source: 'nasa', title: `N${n}` }));
  assert.equal(normalizeVisualizerClipSaved(many).length, VISUALIZER_CLIP_SAVED_MAX);
  assert.deepEqual(normalizeVisualizerClipSaved('nope'), []);
  assert.deepEqual(normalizeVisualizerClipHidden(['a', 'a', '', 5, 'x'.repeat(181), ' b ']), ['a', 'b']);
  const hidden = normalizeVisualizerClipHidden(Array.from({ length: 300 }, (_, n) => `h${n}`));
  assert.equal(hidden.length, VISUALIZER_CLIP_HIDDEN_MAX);
  assert.equal(hidden.at(-1), 'h299', 'the newest kept');
  assert.deepEqual(normalizeVisualizerClipHidden({}), []);
});

/* ---------------- Search ---------------- */

test('isPlayableClipUrl: MP4, M4V, WebM and Computer media only', () => {
  for (const url of [
    'https://archive.org/download/x/x.mp4', 'https://x.org/a.M4V', 'https://upload.wikimedia.org/a.webm?x=1', '/api/v1/computer/media/abc123',
  ]) assert.equal(isPlayableClipUrl(url), true, url);
  for (const url of [
    'https://x.org/a.ogv', 'https://x.org/a.ogg', 'https://x.org/a.avi', 'https://x.org/a.mkv', 'https://x.org/a.mpg', 'https://x.org/a.mpeg',
    'https://x.org/live.m3u8', 'https://x.org/a.mpd', 'ftp://x.org/a.mp4', 'https://x.org/page', '', null, '/api/v1/computer/hls/t/index.m3u8',
  ]) assert.equal(isPlayableClipUrl(url), false, String(url));
  assert.equal(CLIP_QUICK_CHIPS.length, 8);
  assert.deepEqual(CLIP_SOURCE_CHOICES.map(([id]) => id), ['all', 'internet-archive', 'nasa', 'wikimedia', 'peertube', 'computer']);
});

function searchDeps({ failNasa = false } = {}) {
  const calls = [];
  const adapters = {
    'internet-archive': {
      search: async (q, opts) => { calls.push(['ia', q, opts.type]); return [videoItem('internet-archive:a1'), videoItem('internet-archive:a1'), videoItem('internet-archive:a2'), { id: 'internet-archive:au', type: 'audio' }]; },
      browse: async (opts) => { calls.push(['ia-browse', opts.collection]); return [videoItem(`internet-archive:${opts.collection}`)]; },
    },
    nasa: {
      search: async (q) => {
        calls.push(['nasa', q]);
        if (failNasa) throw new Error('NASA is down');
        return [videoItem('nasa:n1'), videoItem('nasa:n2')];
      },
    },
    wikimedia: {
      search: async (q, opts) => {
        calls.push(['wiki', q, opts.filetype]);
        return [
          videoItem('wikimedia:1', { stream_url: 'https://upload.wikimedia.org/a.webm', _extra: {} }),
          videoItem('wikimedia:2', { stream_url: 'https://upload.wikimedia.org/b.ogv', _extra: {} }),
        ];
      },
    },
  };
  return {
    calls,
    deps: {
      loadAdapter: async (id) => { if (!adapters[id]) throw new Error(`no ${id}`); return adapters[id]; },
      loadComputerLibrary: async () => ({
        items: [
          { id: 'c1', folder: 'f', kind: 'video', rel: 'Films/Dance Party.mp4', title: 'Dance Party' },
          { id: 'c2', folder: 'f', kind: 'video', rel: 'Films/Dance.mkv', title: 'Dance MKV' },
          { id: 'c3', folder: 'f', kind: 'audio', rel: 'Dance.mp3', title: 'Dance song' },
          { id: 'c4', folder: 'f', kind: 'video', rel: 'Space/Rocket.webm', title: 'Rocket' },
        ],
      }),
    },
  };
}

test('searchClips: every source at once, interleaved, deduplicated, hidden ones and unplayable files left out', async () => {
  const { calls, deps: plainDeps } = searchDeps();
  let computerAsked = 0;
  const deps = {
    ...plainDeps,
    loadComputerLibrary: async (...args) => { computerAsked += 1; return plainDeps.loadComputerLibrary(...args); },
  };
  const clips = await searchClips({
    source: 'all', query: 'dance', hidden: ['nasa:n2'], deps,
  });
  assert.deepEqual(clips.map((clip) => clip.id), ['internet-archive:a1', 'nasa:n1', 'wikimedia:1', 'internet-archive:a2']);
  assert.deepEqual(clips.map((clip) => clip.source), ['internet-archive', 'nasa', 'wikimedia', 'internet-archive']);
  assert.deepEqual([...CLIP_ALL_SOURCES], ['internet-archive', 'nasa', 'wikimedia']);
  assert.equal(computerAsked, 0, 'All sources never reads the Computer library');
  const local = await searchClips({ source: 'computer', query: 'dance', deps });
  assert.equal(computerAsked, 1, 'choosing Computer reads it');
  assert.deepEqual(local.map((clip) => clip.id), ['computer:c1']);
  assert.ok(calls.some(([name, q, type]) => name === 'ia' && q === 'dance' && type === 'video'));
  assert.ok(calls.some(([name, q]) => name === 'nasa' && q === 'dance'));
  assert.ok(calls.some(([name, , filetype]) => name === 'wiki' && filetype === 'video'));
  assert.equal(clips[2].url, 'https://upload.wikimedia.org/a.webm', 'a direct file is kept');
  assert.ok(clips[0].rawItem, 'the adapter item stays with the card');
  // Serializable without it.
  assert.doesNotThrow(() => JSON.stringify(clips.map(({ rawItem, ...rest }) => rest)));
});

test('searchClips: one failing source leaves the rest; all failing rejects; empty words use lively defaults', async () => {
  const { deps } = searchDeps({ failNasa: true });
  const clips = await searchClips({ source: 'all', query: 'dance', deps });
  assert.ok(clips.length >= 3);
  assert.equal(clips.some((clip) => clip.source === 'nasa'), false);
  await assert.rejects(searchClips({ source: 'nasa', query: 'x', deps }), /NASA is down/);
  const { calls, deps: other } = searchDeps();
  await searchClips({ source: 'internet-archive', query: '', deps: other });
  assert.deepEqual(calls.filter(([name]) => name === 'ia-browse').map(([, collection]) => collection).sort(), ['classic_cartoons', 'prelinger']);
  await searchClips({ source: 'nasa', query: '', deps: other });
  assert.ok(calls.some(([name, q]) => name === 'nasa' && q === 'earth space rocket'));
  // Computer: MP4 and WebM videos only, any words matched on name and path.
  const local = await searchClips({ source: 'computer', query: 'rocket', deps: other });
  assert.deepEqual(local.map((clip) => clip.id), ['computer:c4']);
  const all = await searchClips({ source: 'computer', query: '', deps: other });
  assert.deepEqual(all.map((clip) => clip.id).sort(), ['computer:c1', 'computer:c4']);
});

test('searchClips: a list of sources is asked at once, in order, interleaved; nothing valid falls back to the default three', async () => {
  const { calls, deps: plainDeps } = searchDeps();
  let computerAsked = 0;
  const deps = {
    ...plainDeps,
    loadComputerLibrary: async (...args) => { computerAsked += 1; return plainDeps.loadComputerLibrary(...args); },
  };
  const mixed = await searchClips({ sources: ['computer', 'nasa', 'nasa', 'youtube'], query: 'dance', deps });
  assert.deepEqual(mixed.map((clip) => clip.id), ['nasa:n1', 'computer:c1', 'nasa:n2']);
  assert.equal(computerAsked, 1, 'Computer is read when it is chosen');
  assert.equal(calls.some(([name]) => name === 'ia' || name === 'wiki'), false, 'sources not chosen are not asked');
  const capped = await searchClips({ sources: ['internet-archive', 'nasa', 'wikimedia'], query: 'dance', limit: 2, hidden: ['nasa:n1'], deps });
  assert.deepEqual(capped.map((clip) => clip.id), ['internet-archive:a1', 'wikimedia:1'], 'hidden skipped, capped at the limit');
  for (const sources of [[], ['bogus'], 'nasa']) {
    calls.length = 0;
    const clips = await searchClips({ sources, query: 'dance', deps });
    assert.deepEqual([...new Set(clips.map((clip) => clip.source))].sort(), ['internet-archive', 'nasa', 'wikimedia'], JSON.stringify(sources));
  }
  assert.equal(computerAsked, 1, 'the fallback never reads the Computer library');
  calls.length = 0;
  const legacy = await searchClips({ source: 'nasa', query: 'dance', deps });
  assert.deepEqual(legacy.map((clip) => clip.source), ['nasa', 'nasa'], 'the single source still works');
});

/* ---------------- Resolving a stream ---------------- */

test('resolveClipStream: external clips go through the relay; Computer files through their own route; .ogv only is refused', async () => {
  const registered = [];
  const rawItem = videoItem('internet-archive:a1');
  const deps = {
    loadAdapter: async () => ({
      resolveStream: async (item) => {
        item.stream_url = 'https://archive.org/download/a1/a1.mp4';
        return item;
      },
    }),
    registerMedia: async (item) => { registered.push(item); return { relay_url: '/api/v1/media/m1/stream', media_id: 'm1' }; },
    openComputerMedia: async (id) => ({ url: `/api/v1/computer/media/tok-${id}`, kind: 'video' }),
  };
  const out = await resolveClipStream({ ...card('internet-archive:a1'), rawItem }, { deps });
  assert.deepEqual([out.url, out.sameOrigin, out.mediaId], ['/api/v1/media/m1/stream', true, 'm1']);
  assert.equal(registered.length, 1);
  assert.deepEqual(
    [registered[0].id, registered[0].type, registered[0].stream_kind, registered[0].delivery, registered[0].stream_url],
    ['internet-archive:a1', 'video', 'video', 'on-demand', 'https://archive.org/download/a1/a1.mp4'],
  );
  assert.equal(rawItem.stream_url, '', 'the search result itself is left as it was');
  // A saved clip with a direct WebM: no adapter, straight to the relay.
  const direct = await resolveClipStream({ ...card('wikimedia:9', 'wikimedia'), url: 'https://upload.wikimedia.org/a.webm' }, {
    deps: { ...deps, loadAdapter: async () => { throw new Error('not needed'); } },
  });
  assert.equal(direct.mediaId, 'm1');
  assert.equal(registered.at(-1).stream_url, 'https://upload.wikimedia.org/a.webm');
  // Computer.
  const local = await resolveClipStream({ ...card('computer:c1', 'computer'), identifier: 'c1' }, { deps });
  assert.deepEqual(local, {
    url: '/api/v1/computer/media/tok-c1', sameOrigin: true, mediaId: null, computerToken: 'tok-c1',
  });
  await assert.rejects(resolveClipStream(card('computer:c2', 'computer'), {
    deps: {
      ...deps,
      openComputerMedia: async () => ({ url: '/api/v1/computer/hls/t/index.m3u8', hls: true }),
      releaseComputerHls: async () => {},
    },
  }), /cannot be played/);
  // Ogg Theora only: refused before the relay is asked.
  const before = registered.length;
  await assert.rejects(resolveClipStream({ ...card('internet-archive:o1'), rawItem: videoItem('internet-archive:o1') }, {
    deps: {
      ...deps,
      loadAdapter: async () => ({ resolveStream: async (item) => { item.stream_url = 'https://archive.org/o1.ogv'; item.download_url = 'https://archive.org/o1.ogv'; return item; } }),
    },
  }), /MP4 or WebM/);
  assert.equal(registered.length, before);
  // The relay not there: a plain message.
  await assert.rejects(resolveClipStream({ ...card('internet-archive:a1'), rawItem }, {
    deps: { ...deps, registerMedia: async () => { throw new Error('ECONNREFUSED'); } },
  }), /relay is not available/);
});

test('real source adapters and control clients agree on video filters, relay payloads and Computer sessions', async () => {
  const previousFetch = globalThis.fetch;
  const manifest = 'https://images-assets.nasa.gov/video/clip-audit/actual-manifest.json';
  const nasaFile = 'https://images-assets.nasa.gov/video/clip-audit/clip.m4v';
  const calls = [];
  let abortAllocation = null;
  resetControlSession();
  globalThis.fetch = async (input, options) => {
    const url = new URL(input, 'https://app.example');
    const body = options.body && JSON.parse(options.body);
    calls.push({ url, options, body });
    const control = (data) => Response.json({ ok: true, data });
    if (url.pathname === '/api/v1/session') return control({ token: 'test-session' });
    if (url.pathname === '/api/v1/computer/library') return control({ revision: 1, items: [
      { id: 'file-1', kind: 'video', rel: 'Clips/first.mp4', title: 'First clip' },
    ] });
    if (url.pathname === '/api/v1/computer/play') {
      assert.deepEqual(body, { id: 'file-1' });
      return control({ hls: true, url: '/api/v1/computer/hls/local-token/index.m3u8', entry: { kind: 'video' } });
    }
    if (url.pathname === '/api/v1/computer/hls/local-token/release') return new Response('');
    if (url.pathname === '/api/v1/media/register') {
      assert.equal(options.signal, undefined, 'an allocation already sent remains readable on cancellation');
      abortAllocation?.abort();
      return control({ media_id: 'relay-token', relay_url: '/api/v1/media/relay-token' });
    }
    if (url.pathname === '/api/v1/media/relay-token/expire') return control({});
    if (url.pathname === '/advancedsearch.php') {
      assert.match(url.searchParams.get('q'), /AND mediatype:movies/);
      return Response.json({ response: { docs: [{ identifier: 'wm-clip-audit', title: 'Archive clip', mediatype: 'movies' }] } });
    }
    if (url.pathname === '/metadata/wm-clip-audit') return Response.json({ files: [
      { name: 'clip.mov', source: 'derivative' }, { name: 'clip.mp4', source: 'original' },
    ] });
    if (url.hostname === 'images-api.nasa.gov') {
      assert.equal(url.searchParams.get('media_type'), 'video');
      return Response.json({ collection: { items: [
        { href: manifest, data: [{ nasa_id: 'clip-audit', media_type: 'video', title: 'NASA clip' }] },
      ] } });
    }
    if (url.href === manifest) return Response.json([nasaFile, nasaFile.replace('.m4v', '.mov')]);
    if (url.hostname === 'commons.wikimedia.org') {
      assert.match(url.searchParams.get('gsrsearch'), /^filetype:video /);
      return Response.json({ query: { pages: { 41: { title: 'File:Clip.webm', imageinfo: [
        { url: 'https://upload.wikimedia.org/file.webm', mime: 'video/webm' },
      ] } } } });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  try {
    const [local] = await searchClips({ source: 'computer' });
    const [archive] = await searchClips({ source: 'internet-archive' });
    const [nasa] = await searchClips({ source: 'nasa' });
    const [wiki] = await searchClips({ source: 'wikimedia' });
    assert.equal(local.identifier, 'file-1');
    await assert.rejects(resolveClipStream(local), /cannot be played/);
    assert.ok(calls.some(({ url }) => url.pathname.endsWith('/local-token/release')));
    assert.match((await resolveClipStream(archive)).streamUrl, /clip\.mp4$/);
    assert.equal((await resolveClipStream(compactClip(nasa))).streamUrl, nasaFile);
    assert.equal((await resolveClipStream(compactClip(wiki))).url, '/api/v1/media/relay-token');
    assert.deepEqual(calls.findLast(({ url }) => url.pathname.endsWith('/register')).body, {
      item_id: 'wikimedia:41', url: 'https://upload.wikimedia.org/file.webm', title: 'Clip.webm',
      delivery: 'on-demand', media_type: 'video', recording_kind: 'video',
      capture_headers: {}, source: 'wikimedia', download_name: '',
    });
    abortAllocation = new AbortController();
    await assert.rejects(resolveClipStream(wiki, { signal: abortAllocation.signal }), { name: 'AbortError' });
    const expiry = calls.find(({ url }) => url.pathname.endsWith('/relay-token/expire'));
    assert.deepEqual(expiry.body, { grace_seconds: 0 });
    assert.equal(expiry.options.keepalive, true);
  } finally {
    globalThis.fetch = previousFetch;
    resetControlSession();
  }
});

test('saved PeerTube clips use the real adapter identity check and its progressive fallback', async () => {
  for (const fn of [searchPeerTube, browsePeerTube, resolvePeerTube]) assert.equal(typeof fn, 'function');
  const uuid = '00000000-0000-4000-8000-000000000001';
  const origin = 'https://video.example.org';
  const watchUrl = `${origin}/w/ShortFixtureId`;
  const mp4 = `${origin}/download/video.mp4`;
  const actual = createPeerTubeAdapter({
    getJson: async () => ({ total: 1, data: [{
      uuid, url: watchUrl, name: 'PeerTube clip', duration: 60, privacy: { id: 1 },
      publishedAt: '2026-07-10T12:00:00.000Z', isLive: false, nsfw: false, nsfwFlags: 0,
    }] }),
    resolvePeerTubeVideo: async (url, id) => {
      assert.equal(url, watchUrl);
      assert.equal(id, uuid);
      return {
        provider: 'peertube', origin, uuid, watch_url: watchUrl, title: 'PeerTube clip', nsfw_flags: 0,
        content_rating: 'not-explicit', is_live: false, delivery: 'on-demand', recording_kind: 'video',
        media_type: 'hls', playback_url: `${origin}/master.m3u8`, download_url: mp4,
        download_enabled: true, download_permission: true, hls_choices: [], file_choices: [],
        download_choices: [], license_id: null,
      };
    },
  });
  const deps = {
    loadAdapter: async () => actual,
    registerMedia: async () => ({ media_id: 'test', relay_url: '/api/v1/media/test' }),
  };
  try {
    const [clip] = await searchClips({ source: 'peertube', query: 'clip', deps });
    assert.equal(clip.identifier, watchUrl);
    assert.equal((await resolveClipStream(compactClip(clip), { deps })).streamUrl, mp4);
  } finally {
    actual.dispose();
  }
});

/* ---------------- Decks ---------------- */

test('pickSafeStart: short clips from the start, longer ones inside their safe zone', () => {
  assert.equal(pickSafeStart(10, () => 0.5), 0);
  assert.equal(pickSafeStart(12, () => 0.9), 0);
  assert.equal(pickSafeStart(Number.NaN, () => 0.5), 0);
  assert.ok(Math.abs(pickSafeStart(100, () => 0) - 20) < 1e-9);
  assert.ok(Math.abs(pickSafeStart(100, () => 1) - 75) < 1e-9);
  assert.ok(Math.abs(pickSafeStart(1000, () => 0) - 150) < 1e-9);
  assert.ok(Math.abs(pickSafeStart(1000, () => 1) - 820) < 1e-9);
  const [from, to] = safeZone(100);
  for (let at = from; at <= to; at += 7) {
    const next = nextProbeTime(at, 100);
    assert.ok(next >= from && next <= to, `${at} -> ${next}`);
  }
});

test('the probe reads the middle of the frame only, and wants light, contrast and movement', () => {
  const w = 32;
  const h = 18;
  const frame = (fill, inner) => {
    const grid = new Float32Array(w * h).fill(fill);
    for (let y = 4; y < 14; y += 1) for (let x = 7; x < 25; x += 1) grid[y * w + x] = inner(x, y);
    return grid;
  };
  // Letterboxed (black bars) but lively in the middle.
  const a = frame(0, (x, y) => ((x + y) % 2 ? 0.7 : 0.2));
  const b = frame(0, (x, y) => ((x + y) % 2 ? 0.2 : 0.7));
  const lively = measureFrames(a, b);
  assert.ok(lively.meanLuma > 0.3 && lively.meanLuma < 0.6);
  assert.ok(probePasses(lively));
  // Black, or still.
  assert.equal(probePasses(measureFrames(frame(0, () => 0), frame(0, () => 0))), false);
  assert.equal(probePasses(measureFrames(a, a)), false, 'no movement');
});

test('decks: muted hidden videos, never in the page, never in the sound graph; staged promotion and relay clean-up', async () => {
  const doc = fakeDoc();
  const timers = fakeTimers();
  const expired = [];
  const statuses = [];
  const actives = [];
  const decks = createClipDecks({
    doc, resolveStream: relayFor, expireMedia: async (id, grace) => { expired.push([id, grace]); }, timers, probeFrame: passProbe, random: () => 0.5,
    onStatus: (kind) => statuses.push(kind), onClipActive: (clip) => actives.push(clip?.id ?? null),
  });
  assert.equal(await decks.loadClip(card('a')), true);
  assert.equal(decks.activeClip.id, 'a', 'nothing was playing: straight to deck A');
  const video = decks.activeVideo;
  assert.deepEqual(
    [video.muted, video.defaultMuted, video.playsInline, video.loop, video.preload, video.crossOrigin],
    [true, true, true, true, 'auto', 'anonymous'],
  );
  assert.equal(video.src, '/api/v1/media/m-a/stream', 'the same-origin relay');
  assert.ok(Math.abs(video.currentTime - 120 * (0.2 + 0.5 * 0.55)) < 1e-9, 'started inside the safe zone');
  assert.equal(video.paused, false);
  const source = read('src/visualizer/clip-decks.js');
  assert.doesNotMatch(source, /import[^\n]*audio-engine|createMediaElementSource|new AudioContext|appendChild|\.append\(/);
  // Deck B loads while A plays.
  assert.equal(await decks.preloadClip(card('b')), true);
  assert.equal(decks.stagedReady, true);
  assert.equal(decks.activeClip.id, 'a');
  assert.equal(doc.videos.length, 2, 'two decks');
  assert.equal(doc.videos[1].paused, true, 'B waits paused');
  const versionBefore = decks.frameVersion;
  assert.equal(decks.promoteStaged(), true);
  assert.equal(decks.activeClip.id, 'b');
  assert.notEqual(decks.frameVersion, versionBefore);
  assert.equal(decks.stagedReady, false);
  assert.equal(decks.promoteStaged(), false, 'nothing staged');
  await flush();
  assert.deepEqual(expired, [['m-a', 0]], 'the old clip given back');
  assert.deepEqual(actives, ['a', 'b']);
  assert.ok(statuses.includes('ready'));
  decks.pause();
  assert.equal(doc.videos[1].paused, true);
  decks.resume();
  assert.equal(doc.videos[1].paused, false);
  decks.destroy();
  await flush();
  assert.deepEqual(expired, [['m-a', 0], ['m-b', 0]], 'every registration given back on destroy');
  assert.equal(decks.activeVideo, null);
  assert.equal(timers.pending.size, 0, 'no timer left');
});

test('decks: a dull frame is looked past, a blank clip is refused, a slow one gives up after the timeout', async () => {
  const doc = fakeDoc();
  const timers = fakeTimers();
  const expired = [];
  let probes = 0;
  const decks = createClipDecks({
    doc,
    resolveStream: relayFor,
    expireMedia: async (id) => { expired.push(id); },
    timers,
    random: () => 0,
    probeFrame: async () => {
      probes += 1;
      return probes < 2 ? { meanLuma: 0.4, contrast: 0.1, motion: 0 } : PASS;
    },
  });
  assert.equal(await decks.loadClip(card('still')), true);
  const video = doc.videos[0];
  assert.equal(probes, 2, 'at most one retry look');
  assert.equal(video.seeks.length, 2, 'the start, then one look further on');
  assert.ok(video.seeks[1] > video.seeks[0]);
  decks.destroy();
  // Black all the way: refused, its registration given back.
  const statuses = [];
  const blank = createClipDecks({
    doc, resolveStream: relayFor, expireMedia: async (id) => { expired.push(id); }, timers, random: () => 0, onStatus: (kind) => statuses.push(kind),
    probeFrame: async () => ({ meanLuma: 0, contrast: 0, motion: 0 }),
  });
  assert.equal(await blank.loadClip(card('black')), false);
  assert.equal(blank.activeClip, null);
  assert.ok(statuses.includes('failed'));
  await flush();
  assert.ok(expired.includes('m-black'));
  // A load that never answers: given up after CLIP_LOAD_TIMEOUT_MS.
  const slow = createClipDecks({
    doc,
    timers,
    probeFrame: passProbe,
    resolveStream: (clip, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
    }),
  });
  const waiting = slow.loadClip(card('slow'));
  await flush(3);
  assert.equal(slow.loading, true);
  timers.fire(CLIP_LOAD_TIMEOUT_MS);
  assert.equal(await waiting, false);
  assert.equal(slow.loading, false);
  slow.destroy();
  blank.destroy();
  assert.equal(timers.pending.size, 0);
});

test('decks: a replaced or destroyed load stops waiting and releases its late token', async () => {
  const doc = fakeDoc();
  const timers = fakeTimers();
  const issued = [];
  const expired = [];
  const decks = createClipDecks({
    doc, timers, probeFrame: passProbe,
    resolveStream: (clip) => new Promise((resolve) => issued.push(() => resolve(relayFor(clip)))),
    expireMedia: async (id) => { expired.push(id); },
  });
  const old = decks.loadClip(card('old'));
  const current = decks.loadClip(card('current'));
  assert.equal(await old, false);
  assert.equal(timers.pending.size, 1);
  issued[1]();
  assert.equal(await current, true);
  const late = decks.loadClip(card('late'));
  decks.destroy();
  assert.equal(await late, false);
  assert.equal(timers.pending.size, 0);
  assert.ok(doc.videos.every((video) => video.paused && !video.src));
  issued[0]();
  issued[2]();
  await flush();
  assert.deepEqual(expired.sort(), ['m-current', 'm-late', 'm-old']);
});

/* ---------------- Renderer ---------------- */

test('renderer: one program on the tab\'s context; uploads only new frames; draws to the screen or the FX target; cleans up', () => {
  const gl = new FakeGL();
  const renderer = createClipRenderer({ gl, mode: 'webgl2' });
  assert.equal(gl.programs.size, 1);
  assert.equal(gl.textures.size, 2, 'current and previous frame');
  for (const name of ['u_tex', 'u_prev', 'u_resolution', 'u_video_res', 'u_time', 'u_style', 'u_zoom', 'u_pan', 'u_audio', 'u_beat', 'u_trip', 'u_luma_gain', 'u_cut_suppress']) {
    assert.match(CLIP_FRAGMENT, new RegExp(`uniform [A-Za-z0-9]+ ${name};`), name);
  }
  assert.doesNotMatch(CLIP_FRAGMENT, /#version/, 'GLSL 100: WebGL 1 and 2');
  const look = {
    width: 800, height: 450, time: 1, dt: 1 / 30, style: CLIP_STYLES.diff_glow.index, zoom: 1.1, pan: [0.2, -0.1], audio: { bass: 0.5 }, beat: { kick: 1 }, trip: 0.2, luma: 0.4,
  };
  assert.equal(renderer.draw(null, look), false, 'no frame yet');
  const video = { readyState: 4, videoWidth: 640, videoHeight: 360 };
  assert.equal(renderer.upload(video, 1), true);
  assert.equal(gl.uploads, 1);
  assert.equal(renderer.upload(video, 1), true);
  assert.equal(gl.uploads, 1, 'the same frame is not uploaded again');
  renderer.upload(video, 2);
  assert.equal(gl.uploads, 2);
  assert.equal(renderer.draw(null, look), true);
  assert.equal(gl.screenDraws, 1);
  assert.deepEqual(gl.uniforms.get('u_style'), [3]);
  assert.deepEqual(gl.uniforms.get('u_video_res'), [640, 360]);
  assert.ok(gl.uniforms.get('u_cut_suppress')[0] > 0, 'Motion Glow held back right after a cut');
  const target = gl.createFramebuffer();
  assert.equal(renderer.draw(target, look), true);
  assert.equal(gl.boundFramebuffer, target);
  assert.equal(gl.screenDraws, 1, 'into the FX chain, not the screen');
  // A frame that cannot be read: the last good one stays.
  const original = gl.texImage2D.bind(gl);
  gl.texImage2D = (...args) => { if (args.length === 6) throw new Error('not ready'); return original(...args); };
  assert.equal(renderer.upload({ readyState: 4, videoWidth: 10, videoHeight: 10 }, 3), false);
  assert.equal(renderer.hasFrame, true);
  gl.texImage2D = original;
  renderer.destroy();
  assert.equal(gl.textures.size, 0);
  assert.equal(gl.programs.size, 0);
  assert.equal(gl.buffers.size, 0);
  assert.equal(renderer.draw(null, look), false);
});

test('the soft luma ceiling: shimmer passes, a sudden flash is damped, then it recovers', () => {
  const ceiling = createLumaCeiling();
  for (let frame = 0; frame < 60; frame += 1) {
    assert.equal(ceiling.step(frame % 2 ? 0.46 : 0.4, 1 / 30), 1, 'projector shimmer untouched');
  }
  const flash = createLumaCeiling();
  for (let frame = 0; frame < 30; frame += 1) flash.step(0.3, 1 / 30);
  assert.ok(flash.step(0.9, 1 / 30) <= 0.5, 'a jump to white is damped at once');
  for (let frame = 0; frame < 120; frame += 1) flash.step(0.3, 1 / 30);
  assert.ok(flash.gain > 0.95, 'and recovers');
  assert.equal(createLumaCeiling().step(Number.NaN), 1, 'no reading: drawn as it is');
});

/* ---------------- Controller and panel ---------------- */

function panelKit(doc) {
  const el = (tag, className, attributes = {}, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const selectField = (label, className, choices) => {
    const field = el('label', 'viz-field');
    const select = el('select', `viz-select ${className}`, { 'aria-label': label });
    for (const [value, text] of choices) select.append(Object.assign(el('option', '', {}, text), { value: String(value) }));
    field.append(el('span', 'viz-label', {}, label), select);
    return { field, select };
  };
  const body = el('div', 'viz-section-body');
  const removers = [];
  const listen = (target, name, fn) => {
    target.addEventListener(name, fn);
    removers.push(() => target.removeEventListener(name, fn));
  };
  return {
    el, selectField, section: { body }, listen, removers,
  };
}

function makeController({
  settings = {}, library = null, failLoads = false, canPlay, changePicture, resolveStream, probeFrame = passProbe, onSave = null,
} = {}) {
  const doc = fakeDoc();
  const timers = fakeTimers();
  const kit = panelKit(doc);
  const gl = new FakeGL();
  gl.blendEquation = () => {};
  gl.blendFuncSeparate = () => {};
  const saved = {};
  const summaries = [];
  const searches = [];
  const expired = [];
  let changes = 0;
  const clips = library || ['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => card(`internet-archive:${id}`));
  const controller = createClipController({
    doc,
    el: kit.el,
    selectField: kit.selectField,
    section: kit.section,
    listen: kit.listen,
    summarize: (id, text) => summaries.push([id, text]),
    extras: normalizeVisualizerExtras(settings),
    saveSettings: (partial) => {
      Object.assign(saved, partial);
      onSave?.(partial, controller);
    },
    setTimer: timers.setTimeout,
    clearTimer: timers.clearTimeout,
    clock: timers.now,
    gl: () => gl,
    glMode: 'webgl2',
    size: () => ({ width: 640, height: 360 }),
    change: (apply) => { changes += 1; (changePicture || ((fn) => fn()))(apply); },
    canPlay,
    random: () => 0.5,
    deps: {
      searchClips: async (options) => {
        searches.push({ sources: options.sources, query: options.query });
        return clips.filter((clip) => !options.hidden.includes(clip.id)
          && (!library || options.sources.includes(clip.source)));
      },
      resolveClipStream: resolveStream || (failLoads ? async () => { throw new Error('No MP4 or WebM file was found for this clip.'); } : relayFor),
      createClipDecks: (options) => createClipDecks({ ...options, probeFrame }),
      expireMedia: async (id) => { expired.push(id); },
      releaseComputerMedia: async () => {},
    },
  });
  let time = 0;
  let bars = 0;
  const frame = async (barStep = 0.05) => {
    time += 1 / 30;
    bars += barStep;
    timers.advance(33);
    controller.tick({
      time, dt: 1 / 30, still: false, live: true, zoom: 1, audio: {}, beat: {},
    }, { bars });
    await flush(8);
  };
  return {
    controller, doc, timers, kit, gl, saved, summaries, searches, expired, frame, get changes() { return changes; },
  };
}

const lastSummary = (rig) => rig.summaries.filter(([id]) => id === 'clips').at(-1)?.[1];
const click = (node) => node.dispatchEvent(new Event('click'));
const change = (node, value) => { node.value = value; node.dispatchEvent(new Event('change')); };

test('controller: Scenes does nothing; Clips searches, loads ahead, shows a clip and cuts on Next; Scenes again gives everything back', async () => {
  const rig = makeController();
  const { controller } = rig;
  const { panel } = controller;
  assert.equal(controller.mode, 'scenes');
  assert.equal(lastSummary(rig), 'Off');
  assert.equal(panel.hint.hidden, false, 'the hint while Scenes is chosen');
  assert.equal(panel.more.hidden, true);
  await rig.frame();
  assert.equal(controller.decks, null, 'nothing made');
  assert.equal(rig.searches.length, 0, 'nothing asked');
  assert.equal(controller.shouldDrawClip(), false);
  assert.equal(controller.next(), false, 'the scene\'s Next applies');
  // Clips, from the panel.
  click(panel.modeButtons.find((button) => button.getAttribute('data-clip-mode') === 'clips'));
  assert.equal(controller.mode, 'clips');
  assert.equal(rig.saved.visualizerClipMode, 'clips');
  assert.equal(lastSummary(rig), 'Clips: Neon Edge');
  assert.equal(panel.hint.hidden, true);
  assert.equal(panel.more.hidden, false);
  for (let n = 0; n < 6 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  assert.equal(rig.searches.length, 1, 'Free-Flow asked once');
  assert.equal(controller.shouldDrawClip(), true, 'a clip shows');
  assert.equal(controller.draw({ time: 1, dt: 1 / 30, zoom: 1.2, audio: {}, beat: {} }, null), true);
  assert.ok(rig.gl.uploads >= 1 && rig.gl.screenDraws >= 1);
  const first = controller.decks.activeClip.id;
  for (let n = 0; n < 4 && !controller.decks.stagedReady; n += 1) await rig.frame();
  assert.equal(controller.decks.stagedReady, true, 'the next one loaded ahead');
  assert.equal(panel.now.hidden, false);
  assert.equal(panel.nowTitle.textContent, controller.decks.activeClip.title);
  // Next (the HUD's, while a clip shows).
  assert.equal(controller.next(), true);
  assert.notEqual(controller.decks.activeClip.id, first);
  await flush();
  assert.ok(rig.expired.includes(`m-${first}`), 'the first clip given back');
  // A change every 16 bars.
  const before = controller.decks.activeClip.id;
  for (let n = 0; n < 6; n += 1) await rig.frame();
  for (let n = 0; n < 3; n += 1) await rig.frame(3.9);
  assert.equal(controller.decks.activeClip.id, before, 'not before 16 bars');
  for (let n = 0; n < 2; n += 1) await rig.frame(3.9);
  assert.notEqual(controller.decks.activeClip.id, before, 'cut after 16 bars');
  // Scenes again: no clip, every registration given back, no timer left.
  controller.setMode('scenes');
  await flush();
  assert.equal(controller.shouldDrawClip(), false);
  assert.equal(controller.decks.activeClip, null);
  assert.equal(lastSummary(rig), 'Off');
  controller.destroy();
  await flush();
  assert.equal(rig.timers.pending.size, 0);
  for (const remove of rig.kit.removers) remove();
});

test('controller: My Clips save and remove, Hide never shows a clip again, the Look is saved', async () => {
  const rig = makeController({ settings: { visualizerClipMode: 'clips' } });
  const { controller } = rig;
  const { panel } = controller;
  for (let n = 0; n < 8 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  const active = controller.decks.activeClip;
  assert.ok(active);
  click(panel.saveButton);
  assert.deepEqual(controller.saved.map((clip) => clip.id), [active.id]);
  assert.equal(rig.saved.visualizerClipSaved.length, 1);
  assert.equal('rawItem' in rig.saved.visualizerClipSaved[0], false, 'saved compact');
  assert.equal(panel.saveButton.getAttribute('aria-pressed'), 'true');
  assert.equal(panel.poolButtons[1].textContent, 'My Clips (1)');
  assert.equal(panel.savedBox.hidden, false);
  controller.remove(0);
  assert.deepEqual(controller.saved, []);
  assert.deepEqual(rig.saved.visualizerClipSaved, []);
  assert.equal(panel.savedBox.hidden, true);
  // Hide: on the list for good, and never queued again.
  for (let n = 0; n < 4 && !controller.decks.stagedReady; n += 1) await rig.frame();
  click(panel.hideButton);
  assert.deepEqual(controller.hidden, [active.id]);
  assert.deepEqual(rig.saved.visualizerClipHidden, [active.id]);
  assert.notEqual(controller.decks.activeClip?.id, active.id);
  assert.equal(controller.queue.some((clip) => clip.id === active.id), false);
  // The Look.
  change(panel.styleSelect, 'thermal');
  assert.equal(controller.style, 'thermal');
  assert.equal(rig.saved.visualizerClipStyle, 'thermal');
  assert.equal(lastSummary(rig), 'Clips: Thermal');
  assert.deepEqual(panel.barsSelect.children.map((opt) => [opt.value, opt.textContent]), [
    ['2', '2 bars'], ['4', '4 bars'], ['8', '8 bars'], ['16', '16 bars'], ['32', '32 bars'],
  ]);
  change(panel.barsSelect, '2');
  assert.equal(rig.saved.visualizerClipBars, 2);
  change(panel.barsSelect, '4');
  assert.equal(rig.saved.visualizerClipBars, 4);
  change(panel.barsSelect, '8');
  assert.equal(rig.saved.visualizerClipBars, 8);
  controller.destroy();
});

test('controller: Mix takes turns between scenes and clips, and stays on the scene while no clip is ready', async () => {
  const rig = makeController({ settings: { visualizerClipMode: 'mix' } });
  const { controller } = rig;
  assert.equal(lastSummary(rig), 'Mix: Neon Edge');
  for (let n = 0; n < 6; n += 1) await rig.frame();
  assert.equal(controller.shouldDrawClip(), false, 'the scene first');
  for (let n = 0; n < 5; n += 1) await rig.frame(3.9);
  assert.equal(controller.shouldDrawClip(), true, 'a clip after 16 bars');
  for (let n = 0; n < 5; n += 1) await rig.frame(3.9);
  assert.equal(controller.shouldDrawClip(), false, 'and the scene again');
  controller.destroy();
  // Every clip fails: the scene stays, nothing flips to an empty clip.
  const broken = makeController({ settings: { visualizerClipMode: 'mix' }, failLoads: true });
  for (let n = 0; n < 12; n += 1) await broken.frame(2.1);
  assert.equal(broken.controller.shouldDrawClip(), false);
  assert.equal(broken.controller.visible, false);
  assert.equal(broken.changes, 0, 'no change of picture at all');
  broken.controller.destroy();
});

test('controller: Play on a search result from Scenes switches to Clips and shows it; the search box and chips search', async () => {
  const rig = makeController();
  const { controller } = rig;
  const { panel } = controller;
  panel.input.value = 'cartoons';
  click(panel.searchButton);
  await flush();
  assert.deepEqual(rig.searches.at(-1), { sources: ['internet-archive', 'nasa', 'wikimedia'], query: 'cartoons' });
  assert.equal(rig.saved.visualizerClipQuery, 'cartoons');
  assert.equal(panel.results.hidden, false);
  assert.equal(panel.results.children.length, 5);
  const sourceButton = (id) => panel.sourceButtons.find((button) => button.getAttribute('data-clip-source') === id);
  click(sourceButton('internet-archive'));
  click(sourceButton('wikimedia'));
  click(panel.chipButtons.find((button) => button.getAttribute('data-chip') === 'Space'));
  await flush();
  assert.deepEqual(rig.searches.at(-1), { sources: ['nasa'], query: 'Space' });
  const wanted = controller.results[2];
  assert.equal(await controller.play(2), true);
  assert.equal(controller.mode, 'clips', 'Play from Scenes switches to Clips');
  await rig.frame();
  assert.equal(controller.decks.activeClip.id, wanted.id);
  assert.equal(controller.shouldDrawClip(), true);
  controller.add(2);
  assert.deepEqual(controller.saved.map((clip) => clip.id), [wanted.id]);
  controller.destroy();
});

test('controller: Mix uses its own Change every (never disabled by Scene Shuffle) and HUD Next returns to the scene', async () => {
  const { controller, frame } = makeController({
    settings: { visualizerClipMode: 'mix', visualizerClipBars: 16, visualizerShuffleBars: 8 },
  });
  assert.equal(controller.panel.barsSelect.value, '16', 'the clips own interval, not the shuffle one');
  assert.equal(controller.panel.barsSelect.disabled, false, 'never disabled');
  for (let n = 0; n < 5; n += 1) await frame(0);
  const first = controller.decks.activeClip.id;
  assert.equal(controller.visible, false);
  for (let n = 0; n < 3; n += 1) await frame(3);
  assert.equal(controller.visible, false, 'nine bars: the shuffle interval (8) does not turn it');
  assert.equal(controller.panel.barsSelect.disabled, false);
  for (let n = 0; n < 3; n += 1) await frame(3);
  assert.equal(controller.visible, true, 'sixteen bars: the clips own interval turns it');
  assert.equal(controller.decks.activeClip.id, first, 'the first prepared clip is shown');
  assert.equal(controller.next(), true);
  assert.equal(controller.visible, false);
  assert.equal(controller.decks.paused, true);
  assert.equal(controller.next(), false, 'HUD Next on a scene steps the scene');
  controller.destroy();
});

test('controller: notice gates playback, a held frame previews Play, and stale picture changes are ignored', async () => {
  let accepted = false;
  const pending = [];
  const { controller, doc, frame, timers } = makeController({
    settings: { visualizerClipMode: 'clips' }, canPlay: () => accepted, changePicture: (apply) => pending.push(apply),
  });
  await controller.search('dance');
  await frame();
  assert.equal(await controller.play(0), false);
  assert.equal(doc.videos.length, 0);
  accepted = true;
  assert.equal(await controller.play(0), true);
  assert.equal(pending.length, 1);
  controller.setMode('scenes');
  controller.setMode('blend');
  pending.shift()();
  assert.equal(controller.shouldBlendClip(), false);
  assert.ok(doc.videos.every((video) => video.paused && !video.src));
  assert.equal(await controller.play(1), true);
  pending.shift()();
  assert.equal(controller.shouldBlendClip(), true, 'Play supplies a frame without a music tick');
  assert.equal(controller.decks.activeVideo.paused, true, 'the held preview is still');
  controller.resetPlayback();
  assert.ok(doc.videos.every((video) => video.paused && !video.src));
  assert.equal(timers.pending.size, 0);
  controller.destroy();
});

test('the clip search input keeps editing keys local and ignores Enter during composition', async () => {
  const { controller, searches } = makeController();
  const { input } = controller.panel;
  input.value = 'space dance';
  for (const [key, isComposing] of [[' ', false], ['ArrowLeft', false], ['ArrowRight', false], ['Escape', false], ['Enter', true], ['Enter', false]]) {
    const event = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key, isComposing });
    let stopped = false;
    event.stopPropagation = () => { stopped = true; };
    input.dispatchEvent(event);
    assert.equal(stopped, true, key);
    assert.equal(event.defaultPrevented, key === 'Enter' && !isComposing);
  }
  await flush();
  assert.deepEqual(searches, [{ sources: ['internet-archive', 'nasa', 'wikimedia'], query: 'space dance' }]);
  controller.destroy();
});

test('settings: the mode order, the eight layer blend modes (older looks upgraded), Shuffle and the clip strength', () => {
  assert.deepEqual([...VISUALIZER_CLIP_MODES], ['scenes', 'clips', 'mix', 'blend']);
  const plain = normalizeVisualizerExtras({});
  assert.deepEqual([plain.visualizerClipBlend, plain.visualizerClipBlendAmount], ['screen', 70]);
  assert.equal(normalizeVisualizerExtras({ visualizerClipMode: 'blend' }).visualizerClipMode, 'blend');
  assert.deepEqual([...VISUALIZER_CLIP_BLENDS], ['screen', 'add', 'overlay', 'multiply', 'difference', 'lighten', 'darken', 'normal']);
  for (const look of [...VISUALIZER_CLIP_BLENDS, 'shuffle']) {
    assert.equal(normalizeVisualizerExtras({ visualizerClipBlend: look }).visualizerClipBlend, look);
  }
  assert.equal(normalizeVisualizerExtras({ visualizerClipBlend: 'alpha' }).visualizerClipBlend, 'normal', 'Double exposure becomes Normal');
  assert.equal(normalizeVisualizerExtras({ visualizerClipBlend: 'silhouette' }).visualizerClipBlend, 'multiply', 'Silhouette mask becomes Multiply');
  for (const bad of ['glow', '', null, 3]) assert.equal(normalizeVisualizerExtras({ visualizerClipBlend: bad }).visualizerClipBlend, 'screen', String(bad));
  assert.equal(VISUALIZER_CLIP_SHUFFLE, 'shuffle');
  assert.equal(normalizeVisualizerExtras({ visualizerClipStyle: 'shuffle' }).visualizerClipStyle, 'shuffle');
  assert.equal(normalizeVisualizerExtras({ visualizerClipFit: 'shuffle' }).visualizerClipFit, 'shuffle');
  assert.deepEqual(
    [VISUALIZER_CLIP_BLEND_MIN, VISUALIZER_CLIP_BLEND_MAX, VISUALIZER_CLIP_BLEND_STEP, DEFAULT_VISUALIZER_CLIP_BLEND_AMOUNT],
    [15, 100, 5, 70],
  );
  assert.equal(normalizeVisualizerClipBlendAmount(5), 15, 'clamped up');
  assert.equal(normalizeVisualizerClipBlendAmount(500), 100, 'clamped down');
  assert.equal(normalizeVisualizerClipBlendAmount(47.6), 48, 'a whole number');
  assert.equal(normalizeVisualizerClipBlendAmount('75'), 75, 'a numeric string');
  for (const bad of ['', 'abc', null, undefined, NaN, {}]) assert.equal(normalizeVisualizerClipBlendAmount(bad), 70, String(bad));
  assert.equal(normalizeVisualizerExtras({ visualizerClipBlendAmount: '30' }).visualizerClipBlendAmount, 30);
});

test('renderer: the eight layer blend modes in the shader, in their order, with the scene unflipped', () => {
  assert.deepEqual([...CLIP_BLEND_ORDER], ['screen', 'add', 'overlay', 'multiply', 'difference', 'lighten', 'darken', 'normal']);
  assert.deepEqual(CLIP_BLEND_ORDER.map((id) => CLIP_BLENDS[id].index), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(CLIP_BLEND_ORDER.map((id) => CLIP_BLENDS[id].label), [
    'Screen', 'Add (Linear Dodge)', 'Overlay', 'Multiply', 'Difference', 'Lighten', 'Darken', 'Normal (Opacity)',
  ]);
  for (const name of ['u_blend_mode', 'u_blend_alpha']) assert.match(CLIP_FRAGMENT, new RegExp(`uniform float ${name};`), name);
  assert.match(CLIP_FRAGMENT, /uniform sampler2D u_scene;/);
  assert.match(CLIP_FRAGMENT, /vec3 base = texture2D\(u_scene, suv\)\.rgb;/, 'the backing is read as it is (no flip)');
  for (const formula of [
    '1.0 - (1.0 - base) * (1.0 - layer)',
    'min(base + layer, vec3(1.0))',
    'mix(2.0 * base * layer, 1.0 - 2.0 * (1.0 - base) * (1.0 - layer), step(0.5, base))',
    'base * layer',
    'abs(base - layer)',
    'max(base, layer)',
    'min(base, layer)',
  ]) assert.ok(CLIP_FRAGMENT.includes(`blended = ${formula};`), formula);
  assert.ok(CLIP_FRAGMENT.includes('float a = clamp(u_blend_alpha, 0.0, 1.0) * edge;'), 'outside a fitted clip only the scene shows');
  assert.ok(CLIP_FRAGMENT.includes('gl_FragColor = vec4(clamp(mix(base, blended, a), 0.0, 1.0), 1.0);'));
  assert.ok(CLIP_FRAGMENT.includes('gl_FragColor = vec4(col * edge, 1.0);'), 'the opaque clip as before');
});

test('renderer: Blend draws over a lazy scene backing with u_scene on unit 2, never with GL blending, and gives the backing back', () => {
  const gl = new FakeGL();
  const log = [];
  gl.enable = (cap) => log.push(['enable', cap]);
  gl.disable = (cap) => log.push(['disable', cap]);
  const unit2 = gl.TEXTURE0 + 2;
  let onUnit2 = null;
  const drawArrays = gl.drawArrays.bind(gl);
  gl.drawArrays = (...args) => { onUnit2 = gl.boundTextures.get(unit2) ?? null; return drawArrays(...args); };
  const renderer = createClipRenderer({ gl, mode: 'webgl2' });
  assert.equal(gl.framebuffers.size, 0, 'no backing until Blend draws');
  assert.equal(gl.textures.size, 2);
  renderer.upload({ readyState: 4, videoWidth: 640, videoHeight: 360 }, 1);
  const look = { width: 800, height: 450, time: 1, dt: 1 / 30, style: 1, zoom: 1.1, luma: 0.4 };
  assert.equal(renderer.draw(null, { ...look, blend: { mode: 'screen', amount: 0.7 } }), false, 'no scene in a backing: nothing drawn');
  const into = renderer.beginBlendScene(800, 450);
  assert.ok(into);
  assert.equal(renderer.hasBlendScene, true);
  assert.deepEqual([gl.framebuffers.size, gl.textures.size], [1, 3], 'one framebuffer and its texture');
  assert.equal(gl.boundFramebuffer, null, 'left unbound for the scene to bind');
  assert.equal(renderer.beginBlendScene(800, 450), into);
  assert.equal(gl.framebuffersMade, 1, 'the same size is reused');
  const target = gl.createFramebuffer();
  for (const [at, mode] of CLIP_BLEND_ORDER.entries()) {
    renderer.beginBlendScene(800, 450);
    log.length = 0;
    assert.equal(renderer.draw(target, { ...look, blend: { mode, amount: 0.5 } }), true, mode);
    assert.equal(gl.boundFramebuffer, target);
    assert.deepEqual(gl.uniforms.get('u_blend_mode'), [at + 1], mode);
    assert.deepEqual(gl.uniforms.get('u_blend_alpha'), [0.5], mode);
    assert.deepEqual(gl.uniforms.get('u_scene'), [2], mode);
    assert.deepEqual(gl.uniforms.get('u_prev'), [1]);
    assert.deepEqual(gl.uniforms.get('u_tex'), [0]);
    assert.ok(gl.textures.has(onUnit2), 'the backing on unit 2 while drawing');
    assert.equal(gl.boundTextures.get(unit2), null, 'and let go of after');
    assert.equal(gl.activeUnit, gl.TEXTURE0, 'unit 0 restored');
    assert.equal(log.some(([call]) => call === 'enable'), false, 'no fixed-function blending');
    assert.deepEqual(log.at(-1), ['disable', gl.BLEND]);
  }
  assert.equal(renderer.draw(target, { ...look, blend: { mode: 'screen', amount: 0.5 } }), false, 'a backing is used once per frame');
  assert.equal(renderer.draw(null, look), true);
  assert.deepEqual([gl.uniforms.get('u_blend_mode'), gl.uniforms.get('u_scene')], [[0], [0]], 'opaque: no scene sampler on the backing');
  // The blend draw fails: the scene is copied as it is (never an empty frame).
  const original = gl.drawArrays.bind(gl);
  let calls = 0;
  gl.drawArrays = (...args) => { calls += 1; if (calls === 1) throw new Error('lost'); return original(...args); };
  renderer.beginBlendScene(800, 450);
  assert.equal(renderer.draw(target, { ...look, blend: { mode: 'overlay', amount: 0.6 } }), true);
  assert.deepEqual([gl.uniforms.get('u_blend_mode'), gl.uniforms.get('u_blend_alpha')], [[8], [0]], 'the plain scene');
  assert.equal(renderer.stats.sceneCopies, 1);
  assert.equal(gl.activeUnit, gl.TEXTURE0);
  // Both fail: the error is thrown, the state still restored.
  gl.drawArrays = () => { throw new Error('lost'); };
  renderer.beginBlendScene(800, 450);
  log.length = 0;
  assert.throws(() => renderer.draw(target, { ...look, blend: { mode: 'screen', amount: 0.5 } }), /lost/);
  assert.deepEqual(log.at(-1), ['disable', gl.BLEND]);
  assert.equal(gl.activeUnit, gl.TEXTURE0);
  gl.drawArrays = original;
  // A new size resizes the same objects; leaving Blend gives them back.
  renderer.beginBlendScene(400, 300);
  assert.equal(gl.framebuffersMade, 2, 'the test target and the one backing');
  renderer.releaseBlendScene();
  assert.equal(renderer.hasBlendScene, false);
  assert.deepEqual([gl.framebuffers.has(into), gl.textures.size], [false, 2]);
  renderer.beginBlendScene(64, 36);
  renderer.destroy();
  assert.deepEqual([gl.framebuffers.size, gl.textures.size], [1, 0], 'only the test target is left');
  // No frame yet: Blend still shows the scene.
  const fresh = createClipRenderer({ gl, mode: 'webgl2' });
  fresh.beginBlendScene(64, 36);
  assert.equal(fresh.draw(null, { ...look, blend: { mode: 'multiply', amount: 0.5 } }), true);
  assert.deepEqual(gl.uniforms.get('u_blend_mode'), [8]);
  fresh.contextLost();
  assert.equal(fresh.hasBlendScene, false);
  // A framebuffer the driver will not complete: no backing, nothing kept.
  const weak = new FakeGL();
  weak.checkFramebufferStatus = () => 0;
  const other = createClipRenderer({ gl: weak, mode: 'webgl' });
  assert.equal(other.beginBlendScene(64, 36), null);
  assert.deepEqual([weak.framebuffers.size, weak.textures.size], [0, 2]);
  other.destroy();
});

test('Blend composites after a SIM_PROGRAM draw on the screen and inside the FX chain', () => {
  const gl = new FakeGL();
  const frames = [];
  const originalDraw = gl.drawArrays.bind(gl);
  gl.drawArrays = (...args) => {
    frames.push(gl.boundFramebuffer);
    originalDraw(...args);
  };
  const canvas = { width: 64, height: 36 };
  const scene = createSceneRenderer({ canvas, gl, mode: 'webgl2' });
  const chain = createFxChain({ gl, mode: 'webgl2', charge: () => true });
  const clip = createClipRenderer({ gl, mode: 'webgl2' });
  scene.install({
    def: { name: 'clip-blend-test', params: {}, render(g) { g.activeTexture(g.TEXTURE1); g.drawArrays(); } },
    values: {},
  }, SIM_PROGRAM);
  const state = { time: 1, dt: 0.03 };
  const look = { ...canvas, ...state, blend: { mode: 'normal', amount: 0.6 } };
  try {
    for (const withEffects of [false, true]) {
      if (withEffects) chain.setOverlay(() => ({
        canvas, version: 1, blend: { mode: 'screen' }, gain: 1,
      }));
      const target = chain.begin(canvas.width, canvas.height);
      assert.equal(Boolean(target), withEffects);
      frames.length = 0;
      assert.equal(clip.upload({ readyState: 4, videoWidth: 64, videoHeight: 36 }, 1), true);
      const into = clip.beginBlendScene(canvas.width, canvas.height);
      assert.ok(into);
      assert.equal(scene.draw(state, into), true);
      assert.equal(clip.draw(target, look), true);
      assert.deepEqual(frames, [into, target], 'the scene into the backing, the composite into the target');
      assert.equal(gl.activeUnit, gl.TEXTURE0);
      if (withEffects) {
        assert.equal(chain.finish(state), true);
        assert.equal(frames.at(-1), null);
      }
    }
  } finally {
    clip.destroy();
    chain.destroy();
    scene.destroy();
  }
});

test('controller: Blend keeps the scene, lays the clip over it, saves its look and strength, and Play stays in Blend', async () => {
  const rig = makeController({ settings: { visualizerClipMode: 'blend' } });
  const { controller } = rig;
  const { panel } = controller;
  const state = { time: 1, dt: 1 / 30, zoom: 1, audio: {}, beat: {} };
  assert.equal(lastSummary(rig), 'Blend: Screen');
  assert.equal(panel.blendField.hidden, false);
  assert.equal(panel.strengthField.hidden, false);
  assert.equal(panel.barsField.hidden, false, 'Change every shows in Blend');
  assert.deepEqual(panel.modeButtons.map((button) => button.getAttribute('data-clip-mode')), ['scenes', 'clips', 'mix', 'blend']);
  assert.deepEqual(panel.modeButtons.map((button) => button.textContent), ['Scenes', 'Clips', 'Mix', 'Blend']);
  assert.deepEqual(panel.blendSelect.children.map((option) => option.textContent), [
    'Shuffle', 'Screen', 'Add (Linear Dodge)', 'Overlay', 'Multiply', 'Difference', 'Lighten', 'Darken', 'Normal (Opacity)',
  ]);
  assert.deepEqual(['min', 'max', 'step'].map((name) => panel.strengthSlider.getAttribute(name)), ['15', '100', '5']);
  assert.equal(controller.blendSceneTarget(), null, 'no clip frame yet: the scene draws straight to its target');
  assert.equal(rig.gl.framebuffers.size, 0);
  for (let n = 0; n < 8 && !controller.shouldBlendClip(); n += 1) await rig.frame();
  assert.equal(controller.shouldBlendClip(), true, 'a clip is ready to blend');
  assert.equal(controller.shouldDrawClip(), false, 'the scene still draws first');
  assert.equal(controller.draw(state, null), false);
  const target = rig.gl.createFramebuffer();
  assert.equal(controller.drawBlend(state, target), false, 'no scene in the backing this frame: nothing drawn');
  const into = controller.blendSceneTarget();
  assert.ok(into, 'the scene backing');
  assert.equal(controller.renderer.hasFrame, true, 'the clip frame was uploaded first');
  assert.equal(controller.drawBlend(state, target), true);
  assert.equal(rig.gl.boundFramebuffer, target, 'composited into the target');
  assert.deepEqual(rig.gl.uniforms.get('u_blend_mode'), [1], 'Screen');
  assert.deepEqual(rig.gl.uniforms.get('u_blend_alpha'), [0.7]);
  assert.deepEqual(rig.gl.uniforms.get('u_scene'), [2]);
  assert.equal(controller.next(), false, 'the HUD Next steps the scene');
  // The blend mode and the strength.
  change(panel.blendSelect, 'multiply');
  assert.equal(rig.saved.visualizerClipBlend, 'multiply');
  assert.equal(lastSummary(rig), 'Blend: Multiply');
  // Dragging draws live and saves nothing; letting go saves.
  panel.strengthSlider.value = '85';
  panel.strengthSlider.dispatchEvent(new Event('input'));
  assert.equal(controller.blendAmount, 85, 'live while dragging');
  assert.equal(rig.saved.visualizerClipBlendAmount, undefined, 'not saved while dragging');
  assert.equal(panel.strengthValue.textContent, '85%');
  panel.strengthSlider.dispatchEvent(new Event('change'));
  assert.equal(rig.saved.visualizerClipBlendAmount, 85, 'saved on release');
  assert.equal(controller.blendSceneTarget(), into, 'the same backing');
  assert.equal(controller.drawBlend(state, null), true);
  assert.deepEqual(rig.gl.uniforms.get('u_blend_mode'), [4]);
  assert.deepEqual(rig.gl.uniforms.get('u_blend_alpha'), [0.85]);
  // The panel's own Next steps the clip.
  const first = controller.decks.activeClip.id;
  for (let n = 0; n < 4 && !controller.decks.stagedReady; n += 1) await rig.frame();
  click(panel.nextButton);
  assert.notEqual(controller.decks.activeClip.id, first);
  // Play on a result keeps Blend.
  panel.input.value = 'space';
  click(panel.searchButton);
  await flush();
  assert.equal(await controller.play(1), true);
  assert.equal(controller.mode, 'blend', 'Play does not leave Blend');
  await rig.frame();
  assert.equal(controller.shouldBlendClip(), true);
  assert.equal(controller.shouldDrawClip(), false);
  // Other modes hide the Blend controls and give the backing back.
  assert.ok(controller.blendSceneTarget());
  controller.setMode('clips');
  assert.equal(panel.blendField.hidden, true);
  assert.equal(controller.shouldBlendClip(), false);
  assert.equal(controller.renderer.hasBlendScene, false, 'no backing outside Blend');
  assert.equal(controller.blendSceneTarget(), null);
  assert.equal(rig.gl.framebuffers.has(into), false);
  controller.destroy();
});

test('controller: Shuffle on Look, Framing and Blend rolls a fresh choice at every clip and saves Shuffle', async () => {
  const rig = makeController({
    settings: {
      visualizerClipMode: 'blend', visualizerClipStyle: 'shuffle', visualizerClipFit: 'shuffle', visualizerClipBlend: 'shuffle',
    },
  });
  const { controller } = rig;
  const { panel } = controller;
  assert.deepEqual([controller.style, controller.fit, controller.blend], ['shuffle', 'shuffle', 'shuffle']);
  assert.deepEqual([panel.styleSelect.value, panel.fitSelect.value, panel.blendSelect.value], ['shuffle', 'shuffle', 'shuffle']);
  assert.equal(panel.styleSelect.children[0].textContent, 'Shuffle');
  assert.equal(panel.fitSelect.children[0].textContent, 'Shuffle');
  const seen = [[controller.activeStyle, controller.activeFit, controller.activeBlend]];
  for (let n = 0; n < 8 && !controller.shouldBlendClip(); n += 1) await rig.frame();
  seen.push([controller.activeStyle, controller.activeFit, controller.activeBlend]);
  for (let cut = 0; cut < 3; cut += 1) {
    for (let n = 0; n < 6 && !controller.decks.stagedReady; n += 1) await rig.frame();
    const before = controller.decks.activeClip.id;
    click(panel.nextButton);
    assert.notEqual(controller.decks.activeClip.id, before, `cut ${cut}`);
    seen.push([controller.activeStyle, controller.activeFit, controller.activeBlend]);
  }
  for (let at = 1; at < seen.length; at += 1) {
    const [style, fit, blend] = seen[at];
    const [lastStyle, lastFit, lastBlend] = seen[at - 1];
    assert.ok(VISUALIZER_CLIP_STYLES.includes(style) && VISUALIZER_CLIP_FITS.includes(fit) && VISUALIZER_CLIP_BLENDS.includes(blend), seen[at].join());
    assert.ok(style !== lastStyle && fit !== lastFit && blend !== lastBlend, `never the same twice in a row: ${seen[at - 1]} -> ${seen[at]}`);
  }
  assert.equal(lastSummary(rig), `Blend: Shuffle (${CLIP_BLENDS[controller.activeBlend].label})`);
  // What is drawn is the roll.
  assert.ok(controller.blendSceneTarget());
  assert.equal(controller.drawBlend({ time: 1, dt: 1 / 30, zoom: 1, audio: {}, beat: {} }, null), true);
  assert.deepEqual(rig.gl.uniforms.get('u_style'), [CLIP_STYLES[controller.activeStyle].index]);
  assert.deepEqual(rig.gl.uniforms.get('u_fit_mode'), [CLIP_FITS[controller.activeFit].index]);
  assert.deepEqual(rig.gl.uniforms.get('u_blend_mode'), [CLIP_BLENDS[controller.activeBlend].index]);
  // A fixed choice is drawn as it is, and saved.
  change(panel.styleSelect, 'thermal');
  assert.deepEqual([controller.style, controller.activeStyle, rig.saved.visualizerClipStyle], ['thermal', 'thermal', 'thermal']);
  controller.setMode('clips');
  assert.equal(lastSummary(rig), 'Clips: Thermal');
  // Choosing Shuffle rolls away from the one showing, and is saved as Shuffle.
  change(panel.styleSelect, 'shuffle');
  assert.equal(rig.saved.visualizerClipStyle, 'shuffle');
  assert.notEqual(controller.activeStyle, 'thermal');
  assert.equal(lastSummary(rig), `Clips: Shuffle (${CLIP_STYLES[controller.activeStyle].label})`);
  change(panel.fitSelect, 'fit');
  const fixedFit = controller.activeFit;
  change(panel.fitSelect, 'shuffle');
  assert.equal(rig.saved.visualizerClipFit, 'shuffle');
  assert.notEqual(controller.activeFit, fixedFit);
  change(panel.blendSelect, 'darken');
  change(panel.blendSelect, 'shuffle');
  assert.equal(rig.saved.visualizerClipBlend, 'shuffle');
  assert.notEqual(controller.activeBlend, 'darken');
  controller.destroy();
});

test('controller: Clips, Blend, Mix and Blend again keep the clip showing; show() resumes the deck; a stuck change is given up', async () => {
  const rig = makeController({ settings: { visualizerClipMode: 'clips' } });
  const { controller } = rig;
  const state = { time: 1, dt: 1 / 30, zoom: 1, audio: {}, beat: {} };
  for (let n = 0; n < 8 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  const id = controller.decks.activeClip.id;
  const changesBefore = rig.changes;
  controller.setMode('blend');
  assert.equal(controller.decks.activeClip.id, id, 'the clip kept');
  assert.equal(controller.shouldBlendClip(), true, 'and shown at once');
  assert.equal(rig.changes, changesBefore, 'no change of picture needed');
  assert.ok(controller.blendSceneTarget());
  assert.equal(controller.drawBlend(state, null), true);
  controller.setMode('mix');
  assert.equal(controller.decks.activeClip.id, id);
  assert.equal(controller.shouldDrawClip(), true);
  assert.equal(controller.renderer.hasBlendScene, false, 'the backing given back');
  // Mix turns back to the scene: the deck pauses.
  controller.next();
  assert.equal(controller.visible, false);
  assert.equal(controller.decks.paused, true);
  await rig.frame(0);
  let resumes = 0;
  const resume = controller.decks.resume;
  controller.decks.resume = () => { resumes += 1; resume(); };
  controller.setMode('blend');
  assert.equal(controller.decks.activeClip.id, id, 'still the same clip');
  assert.equal(controller.shouldBlendClip(), true, 'shown again');
  assert.ok(resumes >= 1, 'show() resumed the deck');
  assert.equal(controller.decks.paused, false, 'frames advance at once');
  assert.ok(controller.blendSceneTarget());
  assert.equal(controller.drawBlend(state, null), true);
  controller.destroy();
  // A change of picture the tab never makes does not block later shows.
  const held = [];
  const stuck = makeController({ settings: { visualizerClipMode: 'clips' }, changePicture: (apply) => held.push(apply) });
  for (let n = 0; n < 8 && !stuck.controller.decks?.activeReady; n += 1) await stuck.frame();
  assert.equal(stuck.controller.decks.activeReady, true);
  assert.equal(stuck.controller.visible, false, 'waiting for the change');
  const asked = held.length;
  for (let n = 0; n < 4; n += 1) await stuck.frame();
  assert.equal(held.length, asked, 'no second change while one waits');
  stuck.timers.advance(5000);
  await stuck.frame();
  assert.ok(held.length > asked, 'given up and asked again');
  held.at(-1)();
  assert.equal(stuck.controller.shouldDrawClip(), true);
  stuck.controller.destroy();
});

test('controller: Search in toggles sources on and off, never none, drops a clip whose source goes, and searches the chosen ones', async () => {
  const rig = makeController({ library: mixedLibrary(), settings: { visualizerClipMode: 'clips' } });
  const { controller } = rig;
  const { panel } = controller;
  const button = (id) => panel.sourceButtons.find((node) => node.getAttribute('data-clip-source') === id);
  const pressed = () => panel.sourceButtons.filter((node) => node.getAttribute('aria-pressed') === 'true').map((node) => node.getAttribute('data-clip-source'));
  assert.deepEqual(CLIP_SOURCE_TOGGLES.map(([, label]) => label), ['Internet Archive', 'NASA', 'Wikimedia', 'PeerTube', 'Computer']);
  assert.deepEqual(panel.sourceButtons.map((node) => node.textContent), ['Internet Archive', 'NASA', 'Wikimedia', 'PeerTube', 'Computer']);
  assert.deepEqual(panel.sourceButtons.map((node) => node.getAttribute('type')), Array(5).fill('button'));
  assert.equal(panel.sourceField.children[1].getAttribute('role'), 'group');
  assert.equal(panel.sourceField.children[1].getAttribute('aria-label'), 'Search in');
  assert.deepEqual(controller.sources, ['internet-archive', 'nasa', 'wikimedia']);
  assert.deepEqual(pressed(), ['internet-archive', 'nasa', 'wikimedia']);
  for (let n = 0; n < 8 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  assert.deepEqual(rig.searches.at(-1).sources, ['internet-archive', 'nasa', 'wikimedia']);
  const playing = controller.decks.activeClip;
  const other = playing.source === 'nasa' ? 'internet-archive' : 'nasa';
  // On: Computer joins, the clip playing stays.
  click(button('computer'));
  assert.deepEqual(controller.sources, ['internet-archive', 'nasa', 'wikimedia', 'computer']);
  assert.deepEqual(rig.saved.visualizerClipSources, ['internet-archive', 'nasa', 'wikimedia', 'computer']);
  assert.equal(rig.saved.visualizerClipSource, 'all');
  assert.equal(controller.decks.activeClip.id, playing.id, 'its source is still searched');
  assert.equal(button('computer').getAttribute('aria-pressed'), 'true');
  // Off, down to the clip's own source and the other one.
  click(button('wikimedia'));
  click(button('computer'));
  assert.equal(controller.decks.activeClip.id, playing.id);
  // The clip's source goes: the clip goes, the other source loads at once.
  click(button(playing.source));
  assert.deepEqual(controller.sources, [other]);
  assert.deepEqual(rig.saved.visualizerClipSources, [other]);
  assert.equal(rig.saved.visualizerClipSource, other, 'one source: saved for earlier releases as it is');
  assert.equal(controller.visible, false);
  assert.equal(controller.decks.activeClip, null, 'dropped');
  await flush();
  assert.deepEqual(rig.searches.at(-1).sources, [other]);
  assert.equal(controller.decks.activeClip.source, other);
  // The last one stays on.
  click(button(other));
  assert.deepEqual(controller.sources, [other], 'never none');
  assert.deepEqual(pressed(), [other]);
  assert.match(button(other).getAttribute('title'), /At least one source stays on/);
  // The single-source helper still works.
  controller.setSource('all');
  assert.deepEqual(controller.sources, ['internet-archive', 'nasa', 'wikimedia']);
  controller.setSource('peertube');
  assert.deepEqual(controller.sources, ['peertube']);
  controller.setSource('youtube');
  assert.deepEqual(controller.sources, ['peertube']);
  controller.destroy();
});

test('Clip Scenes text: American spelling, and the look names as listed', async () => {
  const strings = [];
  const collect = (value) => {
    if (typeof value === 'string') strings.push(value);
    else if (typeof value === 'function') collect(value('X'));
    else if (value && typeof value === 'object') for (const item of Object.values(value)) collect(item);
  };
  collect(CLIP_TEXT);
  collect(CLIP_STYLE_CHOICES);
  collect(CLIP_FIT_CHOICES);
  collect(CLIP_BLEND_CHOICES);
  collect(CLIP_MODE_CHOICES);
  collect(CLIP_SOURCE_CHOICES);
  collect(CLIP_QUICK_CHIPS);
  for (const text of strings) assert.doesNotMatch(text, BRITISH_RE, text);
  assert.deepEqual(CLIP_MODE_CHOICES.map(([id]) => id), ['scenes', 'clips', 'mix', 'blend']);
  assert.deepEqual(CLIP_STYLE_CHOICES.map(([, label]) => label), ['Shuffle', 'Neon Edge', 'Vivid Color', 'Thermal', 'Motion Glow', 'Poster CRT', 'Kaleido Mirror', 'Frame-Diff Neon']);
  assert.deepEqual(CLIP_FIT_CHOICES.map(([id]) => id), ['shuffle', 'fill', 'mirror', 'fit']);
  assert.deepEqual(CLIP_BLEND_CHOICES.map(([id]) => id), ['shuffle', 'screen', 'add', 'overlay', 'multiply', 'difference', 'lighten', 'darken', 'normal']);
  assert.equal(clipSummary('scenes', 'vivid'), 'Off');
  assert.equal(clipSummary('mix', 'kaleido'), 'Mix: Kaleido Mirror');
  assert.equal(clipSummary('clips', 'shuffle', { rolled: { style: 'thermal' } }), 'Clips: Shuffle (Thermal)');
  assert.equal(clipSummary('blend', 'vivid', { blend: 'overlay' }), 'Blend: Overlay');
  assert.equal(clipSummary('blend', 'vivid', { blend: 'shuffle', rolled: { blend: 'overlay' } }), 'Blend: Shuffle (Overlay)');
  // The panel as built.
  const rig = makeController();
  const seen = [];
  for (const node of [rig.kit.section.body, ...rig.kit.section.body.descendants()]) {
    seen.push(node.textContent || '');
    for (const name of ['aria-label', 'title', 'placeholder']) {
      const value = node.getAttribute?.(name);
      if (value) seen.push(value);
    }
  }
  assert.ok(seen.includes('Search clips (cartoons, dance, space...)'));
  for (const text of seen) assert.doesNotMatch(text, BRITISH_RE, text);
  rig.controller.destroy();
});

/* ---------------- Live-testing fixes: framing, opt-in Computer, no lockout ---------------- */

test('settings: Clip Scenes framing is Fill, Mirror fill or Fit; anything else is Fill', () => {
  assert.deepEqual([...VISUALIZER_CLIP_FITS], ['fill', 'mirror', 'fit']);
  assert.equal(normalizeVisualizerExtras({}).visualizerClipFit, 'fill');
  for (const fit of VISUALIZER_CLIP_FITS) assert.equal(normalizeVisualizerExtras({ visualizerClipFit: fit }).visualizerClipFit, fit);
  for (const bad of ['cover', '', null, 3, 'FIT']) assert.equal(normalizeVisualizerExtras({ visualizerClipFit: bad }).visualizerClipFit, 'fill');
  assert.deepEqual(Object.values(CLIP_FITS).map((entry) => entry.label), ['Fill window', 'Mirror fill', 'Fit whole clip']);
});

test('renderer: u_fit_mode is set for fill, mirror and fit', () => {
  assert.match(CLIP_FRAGMENT, /uniform float u_fit_mode;/);
  const gl = new FakeGL();
  const renderer = createClipRenderer({ gl, mode: 'webgl2' });
  renderer.upload({ readyState: 4, videoWidth: 640, videoHeight: 360 }, 1);
  const look = {
    width: 360, height: 800, time: 1, dt: 1 / 30, style: 0, zoom: 1, pan: [0, 0], audio: {}, beat: {}, trip: 0, luma: 0.4,
  };
  assert.equal(renderer.draw(null, look), true);
  assert.deepEqual(gl.uniforms.get('u_fit_mode'), [0], 'Fill when nothing is asked');
  for (const id of ['fill', 'mirror', 'fit']) {
    assert.equal(renderer.draw(null, { ...look, fit: CLIP_FITS[id].index }), true);
    assert.deepEqual(gl.uniforms.get('u_fit_mode'), [CLIP_FITS[id].index], id);
  }
  renderer.destroy();
});

test('decks: the first frame waits for loadeddata, a dark clip is kept, and the loading clip is exposed', async () => {
  class SlowVideo extends FakeVideo {
    load() {
      if (!this.src) return;
      queueMicrotask(() => {
        this.duration = this.fakeDuration;
        this.readyState = 1;
        this.dispatchEvent(new Event('loadedmetadata'));
      });
      setTimeout(() => {
        this.readyState = 2; // enough data to draw: not canplay (3)
        this.dispatchEvent(new Event('loadeddata'));
      }, 30);
    }
  }
  const videos = [];
  const doc = { createElement: () => { const video = new SlowVideo(); videos.push(video); return video; } };
  const timers = fakeTimers();
  const decks = createClipDecks({
    doc, resolveStream: relayFor, timers, random: () => 0.5, probeFrame: async () => ({ meanLuma: 0.01, contrast: 0.01, motion: 0 }),
  });
  assert.equal(decks.loadingClip, null);
  const loading = decks.loadClip(card('dark'));
  await flush(3);
  assert.equal(decks.loadingClip?.id, 'dark');
  assert.equal(videos[0].plays, 0, 'not played before loadeddata');
  assert.equal(await loading, true, 'a dark, moody clip is not thrown out as blank');
  assert.equal(videos[0].readyState, 2);
  assert.ok(videos[0].plays >= 1);
  assert.equal(decks.loadingClip, null);
  decks.destroy();
  const source = read('src/visualizer/clip-decks.js');
  assert.match(source, /'loadeddata'/);
  assert.doesNotMatch(source, /'canplay'/);
});

function mixedLibrary() {
  return [
    card('internet-archive:i1'), card('internet-archive:i2'), card('internet-archive:i3'),
    card('nasa:n1', 'nasa'), card('nasa:n2', 'nasa'), card('nasa:n3', 'nasa'),
  ];
}

test('controller: choosing Clips starts loading on the click, and clears a rest after failures', async () => {
  let broken = true;
  const rig = makeController({
    settings: { visualizerClipMode: 'clips' },
    resolveStream: async (clip, options) => {
      if (broken) throw new Error('No MP4 or WebM file was found for this clip.');
      return relayFor(clip, options);
    },
  });
  const { controller } = rig;
  for (let n = 0; n < 80 && controller.stats.failed < 6; n += 1) await rig.frame();
  assert.ok(controller.stats.failed >= 6, 'a burst of failures rests the loader');
  const failedBefore = controller.stats.failed;
  for (let n = 0; n < 5; n += 1) await rig.frame();
  assert.equal(controller.stats.failed, failedBefore, 'resting: nothing tried');
  broken = false;
  controller.setMode('scenes');
  controller.setMode('clips');
  await flush();
  assert.ok(controller.decks.activeClip, 'loaded without waiting for a frame, and without waiting out the rest');
  assert.equal(controller.status, '');
  controller.destroy();
});

test('controller: a fresh Clips click searches and loads before any audio tick', async () => {
  const rig = makeController({ library: mixedLibrary() });
  const { controller } = rig;
  controller.setMode('clips');
  assert.ok(controller.decks, 'decks made on the click');
  await flush();
  assert.equal(rig.searches.length, 1);
  assert.ok(controller.decks.activeClip, 'a clip is ready with no tick');
  await rig.frame();
  assert.equal(controller.shouldDrawClip(), true);
  controller.destroy();
});

test('controller: changing the source drops a clip from another source, clears rests and loads the new source at once', async () => {
  let broken = false;
  const rig = makeController({
    library: mixedLibrary(),
    settings: { visualizerClipMode: 'clips' },
    resolveStream: async (clip, options) => {
      if (broken) throw new Error('No MP4 or WebM file was found for this clip.');
      return relayFor(clip, options);
    },
  });
  const { controller } = rig;
  for (let n = 0; n < 8 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  assert.equal(controller.shouldDrawClip(), true);
  const target = controller.decks.activeClip.source === 'nasa' ? 'internet-archive' : 'nasa';
  controller.setSource(target);
  assert.equal(controller.visible, false, 'the old clip no longer shows');
  assert.equal(controller.decks.activeClip, null, 'dropped');
  assert.equal(controller.status, 'waiting', 'the new source search started at once');
  await flush();
  assert.equal(controller.decks.activeClip.source, target);
  assert.deepEqual(rig.searches.at(-1).sources, [target]);
  for (let n = 0; n < 4; n += 1) await rig.frame();
  assert.equal(controller.shouldDrawClip(), true);
  assert.equal(controller.decks.activeClip.source, target);
  // After a rest, a source change starts over.
  broken = true;
  const other = target === 'nasa' ? 'internet-archive' : 'nasa';
  controller.setSource(other);
  for (let n = 0; n < 60 && controller.stats.failed < 6; n += 1) await rig.frame();
  assert.ok(controller.stats.failed >= 6, 'resting after six failures');
  broken = false;
  controller.setSource(target);
  await flush();
  assert.ok(controller.decks.activeClip, 'the rest did not hold it back');
  assert.equal(controller.decks.activeClip.source, target);
  controller.destroy();
});

test('controller: Framing is saved, shown in the panel under Look, and drawn', async () => {
  const rig = makeController({ settings: { visualizerClipMode: 'clips' } });
  const { controller } = rig;
  const { panel } = controller;
  assert.equal(controller.fit, 'fill');
  assert.equal(panel.fitSelect.value, 'fill');
  const slot = (select) => panel.more.children.findIndex((field) => field.children.includes(select));
  assert.equal(slot(panel.fitSelect), slot(panel.styleSelect) + 1, 'Framing sits right under Look');
  assert.deepEqual(panel.fitSelect.children.map((option) => option.textContent), ['Shuffle', 'Fill window', 'Mirror fill', 'Fit whole clip']);
  for (let n = 0; n < 8 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  const state = { time: 1, dt: 1 / 30, zoom: 1, audio: {}, beat: {} };
  assert.equal(controller.draw(state, null), true);
  assert.deepEqual(rig.gl.uniforms.get('u_fit_mode'), [0]);
  change(panel.fitSelect, 'mirror');
  assert.equal(rig.saved.visualizerClipFit, 'mirror');
  assert.equal(controller.draw(state, null), true);
  assert.deepEqual(rig.gl.uniforms.get('u_fit_mode'), [1]);
  controller.setFit('fit');
  assert.equal(controller.draw(state, null), true);
  assert.deepEqual(rig.gl.uniforms.get('u_fit_mode'), [2]);
  controller.setFit('sideways');
  assert.equal(controller.fit, 'fit');
  controller.destroy();
});

/* ---------------- Audit fixes: no deadlock, errors mid-play, profiles ---------------- */

test('decks: a playing clip that errors is let go of at once (event or video.error); a failed seek back never fails a probed clip', async () => {
  const doc = fakeDoc();
  const timers = fakeTimers();
  const expired = [];
  const statuses = [];
  const actives = [];
  const decks = createClipDecks({
    doc, resolveStream: relayFor, expireMedia: async (id) => { expired.push(id); }, timers, probeFrame: passProbe, random: () => 0.5,
    onStatus: (kind) => statuses.push(kind), onClipActive: (clip) => actives.push(clip?.id ?? null),
  });
  assert.equal(await decks.loadClip(card('a')), true);
  decks.activeVideo.dispatchEvent(new Event('error'));
  assert.equal(decks.activeClip, null, 'dropped on the error event');
  assert.equal(decks.activeReady, false);
  assert.ok(statuses.includes('active-error'));
  assert.deepEqual(actives, ['a', null]);
  await flush();
  assert.deepEqual(expired, ['m-a'], 'its registration given back');
  // An error the video holds without an event: activeReady sees it.
  assert.equal(await decks.loadClip(card('b')), true);
  assert.equal(decks.activeReady, true);
  decks.activeVideo.error = { code: 3 };
  assert.equal(decks.activeReady, false);
  assert.equal(decks.activeClip, null);
  assert.equal(statuses.filter((kind) => kind === 'active-error').length, 2);
  decks.destroy();
  // The seek back to the best frame fails: the clip still plays from where it is.
  class StuckSeekVideo extends FakeVideo {
    get currentTime() { return this.time; }
    set currentTime(value) {
      this.time = value;
      this.seeks.push(value);
      const failing = this.seeks.length >= 3;
      queueMicrotask(() => this.dispatchEvent(new Event(failing ? 'error' : 'seeked')));
    }
  }
  const videos = [];
  let probes = 0;
  const stuck = createClipDecks({
    doc: { createElement: () => { const video = new StuckSeekVideo(); videos.push(video); return video; } },
    resolveStream: relayFor,
    timers,
    random: () => 0.5,
    probeFrame: async () => {
      probes += 1;
      return probes === 1 ? { meanLuma: 0.4, contrast: 0.1, motion: 0.001 } : { meanLuma: 0.4, contrast: 0.05, motion: 0 };
    },
  });
  assert.equal(await stuck.loadClip(card('stuck')), true, 'a clip that passed probing is never failed by the last seek');
  assert.equal(videos[0].seeks.length, 3, 'the start, one look further on, the failed seek back');
  assert.equal(stuck.activeClip.id, 'stuck');
  stuck.destroy();
});

test('controller: a clip that breaks while it plays gives way to deck B at once; an empty deck A never holds a ready deck B back', async () => {
  const rig = makeController({ settings: { visualizerClipMode: 'clips' } });
  const { controller } = rig;
  for (let n = 0; n < 8 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  for (let n = 0; n < 6 && !controller.decks.stagedReady; n += 1) await rig.frame();
  assert.equal(controller.decks.stagedReady, true);
  const broken = controller.decks.activeClip.id;
  const next = controller.decks.stagedClip.id;
  controller.decks.activeVideo.dispatchEvent(new Event('error'));
  assert.equal(controller.decks.activeClip?.id, next, 'deck B promoted at once');
  assert.equal(controller.visible, true);
  assert.equal(controller.shouldDrawClip(), true);
  assert.equal(controller.stats.failed, 1);
  await flush();
  assert.ok(rig.expired.includes(`m-${broken}`));
  // Deck A emptied while deck B waits ready (the live deadlock): the next frame promotes B.
  for (let n = 0; n < 6 && !controller.decks.stagedReady; n += 1) await rig.frame();
  assert.equal(controller.decks.stagedReady, true);
  const waiting = controller.decks.stagedClip.id;
  controller.decks.dropActive();
  await rig.frame();
  assert.equal(controller.decks.activeClip?.id, waiting, 'never a scene waiting forever');
  assert.equal(controller.visible, true);
  // The same from a mode change: Mix to Clips with A empty and B ready.
  for (let n = 0; n < 6 && !controller.decks.stagedReady; n += 1) await rig.frame();
  assert.equal(controller.decks.stagedReady, true);
  controller.setMode('mix');
  controller.decks.dropActive();
  const ready = controller.decks.stagedClip.id;
  controller.setMode('clips');
  assert.equal(controller.decks.activeClip?.id, ready, 'promoted on the click');
  assert.equal(controller.visible, true);
  controller.destroy();
});

test('controller: applySettings follows a profile reset to Scenes and other profiles, never saving anything back', async () => {
  const rig = makeController({ settings: { visualizerClipMode: 'clips', visualizerClipStyle: 'thermal' } });
  const { controller } = rig;
  for (let n = 0; n < 8 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  await controller.search('dance');
  assert.ok(controller.results.length > 0);
  for (const key of Object.keys(rig.saved)) delete rig.saved[key];
  controller.applySettings(normalizeVisualizerExtras({}));
  assert.deepEqual(rig.saved, {}, 'nothing written back');
  assert.deepEqual([controller.mode, controller.style, controller.query], ['scenes', 'neon_edge', '']);
  assert.equal(controller.panel.input.value, '');
  assert.deepEqual(controller.results, []);
  assert.deepEqual(controller.queue, []);
  assert.equal(controller.visible, false);
  assert.equal(controller.decks.activeClip, null, 'every clip given back');
  assert.equal(controller.shouldDrawClip(), false);
  assert.equal(lastSummary(rig), 'Off');
  // Another profile: shown at once, still not saved.
  const profile = { visualizerClipMode: 'blend', visualizerClipBlend: 'overlay', visualizerClipBlendAmount: 40 };
  controller.applySettings(normalizeVisualizerExtras(profile));
  assert.deepEqual([controller.mode, controller.blend, controller.blendAmount], ['blend', 'overlay', 40]);
  assert.deepEqual(rig.saved, {});
  // Its own saves coming back change nothing.
  controller.setStyle('kaleido');
  controller.applySettings(normalizeVisualizerExtras({ ...profile, ...rig.saved }));
  assert.equal(controller.style, 'kaleido');
  assert.deepEqual(Object.keys(rig.saved), ['visualizerClipStyle']);
  controller.destroy();
});

test('controller: My Clips keeps its clip when a source is switched off; Play from Scenes loads only the chosen clip', async () => {
  const rig = makeController({ library: mixedLibrary(), settings: { visualizerClipMode: 'clips' } });
  const { controller } = rig;
  for (let n = 0; n < 8 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  controller.save();
  const playing = controller.decks.activeClip;
  assert.deepEqual(controller.saved.map((clip) => clip.id), [playing.id]);
  controller.setPool('saved');
  const others = controller.sources.filter((id) => id !== playing.source);
  controller.setSources(others.length ? others : ['peertube']);
  assert.equal(controller.decks.activeClip?.id, playing.id, 'My Clips plays on');
  assert.equal(controller.visible, true);
  controller.destroy();
  // Play from Scenes: one load (the clip asked for), no background load aborted.
  const asked = [];
  const fresh = makeController({ resolveStream: async (clip, options) => { asked.push(clip.id); return relayFor(clip, options); } });
  await fresh.controller.search('space');
  const wanted = fresh.controller.results[1];
  assert.equal(await fresh.controller.play(1), true);
  assert.deepEqual(asked, [wanted.id], 'only the chosen clip was asked for');
  assert.equal(fresh.controller.mode, 'clips');
  assert.equal(fresh.saved.visualizerClipMode, 'clips');
  assert.equal(fresh.controller.shouldDrawClip(), true);
  fresh.controller.destroy();
});

test('renderer: the Blend scene copy draws from a plain known state, so a clip with no size never gives NaN', () => {
  assert.equal((CLIP_FRAGMENT.match(/float video = max\(u_video_res\.x, 1\.0\) \/ max\(u_video_res\.y, 1\.0\);/g) || []).length, 2, 'both framings guarded');
  assert.doesNotMatch(CLIP_FRAGMENT, /float video = u_video_res\.x \//);
  const gl = new FakeGL();
  const renderer = createClipRenderer({ gl, mode: 'webgl2' });
  renderer.upload({ readyState: 4, videoWidth: 640, videoHeight: 360 }, 1);
  assert.equal(renderer.draw(null, { width: 64, height: 36, style: 3, fit: 2, time: 1, dt: 0.03 }), true);
  assert.deepEqual([gl.uniforms.get('u_video_res'), gl.uniforms.get('u_fit_mode'), gl.uniforms.get('u_style')], [[640, 360], [2], [3]]);
  assert.ok(renderer.beginBlendScene(64, 36));
  assert.equal(renderer.copyScene(null, 64, 36), true);
  assert.deepEqual(gl.uniforms.get('u_video_res'), [1, 1]);
  assert.deepEqual(gl.uniforms.get('u_fit_mode'), [0]);
  assert.deepEqual(gl.uniforms.get('u_style'), [0]);
  assert.deepEqual(gl.uniforms.get('u_prev'), [0]);
  assert.deepEqual(gl.uniforms.get('u_blend_mode'), [8]);
  for (const name of ['u_video_res', 'u_resolution', 'u_fit_mode', 'u_style']) assert.ok(gl.uniforms.get(name).every(Number.isFinite), name);
  renderer.destroy();
});

test('index.js: an undrawn Blend falls back to the scene, clips follow reduced motion and profile changes, the old timing hooks are gone', () => {
  const index = read('src/visualizer/index.js');
  assert.match(index, /if \(into && !clipFlow\.drawBlend\(state, to\)\) return renderer\.draw\(state, to\);/);
  assert.match(index, /clipFlow\.tick\(state, \{ bars: driftState\.musicBars, reducedMotion: !started \|\| Boolean\(loop\?\.reducedMotion\)(, hold: vj\.held)? \}\)/);
  assert.match(index, /clipFlow\.applySettings\(more\)/);
  assert.doesNotMatch(index, /refreshTiming|shuffleBars: \(\) =>|overlayToken/);
  assert.doesNotMatch(read('src/visualizer/clip-controller.js'), /refreshTiming|shuffleBars/);
});

test('controller: Play while a clip is active shows loading and failure status and cuts past pending transitions', async () => {
  const pendingChanges = [];
  let holdTarget = null;
  let releaseTarget = null;
  let failId = null;
  const rig = makeController({
    settings: { visualizerClipMode: 'clips' },
    changePicture: (apply) => pendingChanges.push(apply),
    resolveStream: (clip, options) => {
      if (clip.id === failId) return Promise.reject(new Error('No MP4 or WebM file was found for this clip.'));
      if (clip.id === holdTarget) {
        return new Promise((resolve, reject) => {
          options.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })), { once: true });
          releaseTarget = () => resolve(relayFor(clip));
        });
      }
      return relayFor(clip);
    },
  });
  const { controller } = rig;
  const { panel } = controller;
  await controller.search('space');
  for (let n = 0; n < 8 && !controller.decks?.activeReady; n += 1) await rig.frame();
  while (pendingChanges.length) pendingChanges.shift()();
  assert.equal(controller.shouldDrawClip(), true);
  const firstId = controller.decks.activeClip.id;
  const second = controller.results.find((clip) => clip.id !== firstId);
  const third = controller.results.find((clip) => clip.id !== firstId && clip.id !== second.id);
  // Click Play on a second clip while Deck A plays: loading status shows with its title.
  holdTarget = second.id;
  const playingSecond = controller.playClip(second);
  await flush(4);
  assert.equal(controller.status, 'loading', 'loading status visible even while Deck A is active');
  assert.equal(panel.status.hidden, false);
  assert.equal(panel.status.textContent, CLIP_TEXT.loadingTitle(second.title));
  // Even if an earlier transition was queued, Play cancels it and switches to the clicked clip.
  releaseTarget();
  assert.equal(await playingSecond, true);
  assert.equal(pendingChanges.length, 1);
  pendingChanges.shift()();
  assert.equal(controller.decks.activeClip.id, second.id);
  assert.equal(controller.shouldDrawClip(), true);
  assert.equal(controller.status, '');
  // Clicking Play on a broken clip keeps Deck A playing and shows a plain failed message.
  failId = third.id;
  assert.equal(await controller.playClip(third), false);
  assert.equal(controller.decks.activeClip.id, second.id, 'previous clip stays playing');
  assert.equal(controller.status, 'playFailed');
  assert.equal(panel.status.hidden, false);
  assert.equal(panel.status.textContent, CLIP_TEXT.status.playFailed);
  // A new search or Play clears the failure message.
  await controller.search('dance');
  assert.equal(controller.status, '');
  controller.destroy();
});

test('controller: Next aborts a stuck Deck B load, clears backoff, and advances in Mix mode from a scene', async () => {
  let stuckId = null;
  let stuckAborted = false;
  let allFail = false;
  const rig = makeController({
    settings: { visualizerClipMode: 'clips' },
    resolveStream: (clip, { signal }) => {
      if (allFail) return Promise.reject(new Error('No MP4 or WebM file was found for this clip.'));
      if (clip.id === stuckId) {
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            stuckAborted = true;
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          }, { once: true });
        });
      }
      return relayFor(clip);
    },
  });
  const { controller } = rig;
  const { panel } = controller;
  for (let n = 0; n < 8 && !controller.shouldDrawClip(); n += 1) await rig.frame();
  const firstId = controller.decks.activeClip.id;
  // Drop staged and force Deck B to stall on the next queued candidate.
  controller.decks.dropStaged();
  stuckId = controller.queue[0].id;
  await rig.frame();
  assert.equal(controller.decks.loading, true);
  assert.equal(controller.decks.loadingClip.id, stuckId);
  // Clicking Next aborts the stuck load and advances to the following clip immediately.
  click(panel.nextButton);
  await flush(12);
  assert.equal(stuckAborted, true, 'stuck Deck B load aborted on Next');
  assert.notEqual(controller.decks.activeClip.id, firstId);
  assert.notEqual(controller.decks.activeClip.id, stuckId);
  // Put controller into failure backoff, then click Next: backoff clears immediately.
  stuckId = null;
  allFail = true;
  controller.decks.dropStaged();
  for (let n = 0; n < 60 && controller.stats.failed < 6; n += 1) await rig.frame();
  assert.ok(controller.stats.failed >= 6, 'entered failure rest');
  const beforeBackoffNext = controller.decks.activeClip.id;
  allFail = false;
  click(panel.nextButton);
  await flush(12);
  assert.notEqual(controller.decks.activeClip.id, beforeBackoffNext, 'Next cleared failure backoff');
  // Mix mode while on a scene (!visible): clicking panel Next advances to a new clip instead of re-showing the old one.
  controller.setMode('mix');
  controller.next(); // HUD Next returns to the scene
  assert.equal(controller.visible, false);
  const oldMixClip = controller.decks.activeClip.id;
  controller.decks.dropStaged();
  click(panel.nextButton);
  await flush(12);
  assert.equal(controller.visible, true);
  assert.notEqual(controller.decks.activeClip.id, oldMixClip, 'Next in Mix advances to a new clip');
  controller.destroy();
});

test('decks and controller: manual Play accepts a dark opening frame while Free-Flow skips it; slow seek falls back to 0s', async () => {
  // Blank probe: Free-Flow (manual: false) rejects, manual Play (manual: true) accepts when video has frame data.
  const blankProbe = async () => ({ meanLuma: 0, contrast: 0, motion: 0 });
  const doc = fakeDoc();
  const timers = fakeTimers();
  const decks = createClipDecks({ doc, resolveStream: relayFor, timers, probeFrame: blankProbe, random: () => 0.5 });
  assert.equal(await decks.loadClip(card('auto-black')), false, 'Free-Flow rejects blank clip');
  assert.equal(await decks.loadClip(card('manual-dark'), { manual: true }), true, 'manual Play accepts decoded frame');
  assert.equal(decks.activeClip.id, 'manual-dark');
  decks.destroy();
  // Slow seek falls back to 0s after CLIP_SEEK_TIMEOUT_MS instead of burning CLIP_LOAD_TIMEOUT_MS.
  class SlowSeekVideo extends FakeVideo {
    get currentTime() { return this.time; }
    set currentTime(value) {
      this.time = value;
      this.seeks.push(value);
      if (value === 0) queueMicrotask(() => this.dispatchEvent(new Event('seeked')));
    }
  }
  const slowVideos = [];
  const slowTimers = fakeTimers();
  const slowDecks = createClipDecks({
    doc: { createElement: () => { const video = new SlowSeekVideo(); slowVideos.push(video); return video; } },
    resolveStream: relayFor,
    timers: slowTimers,
    probeFrame: passProbe,
    random: () => 0.5,
  });
  const pendingSeek = slowDecks.loadClip(card('slow-seek'), { manual: true });
  await flush(6);
  assert.ok(slowVideos[0].seeks[0] > 0, 'attempted safe-zone seek');
  slowTimers.fire(CLIP_SEEK_TIMEOUT_MS);
  assert.equal(await pendingSeek, true, 'fell back to 0s and loaded before overall load timeout');
  assert.equal(slowVideos[0].currentTime, 0);
  slowDecks.destroy();
  assert.equal(slowTimers.pending.size, 0, 'no leaked timers after seek fallback');
  // Play from live Scenes mode resumes playback immediately and accepts dark opening frame.
  const rig = makeController({ probeFrame: blankProbe });
  await rig.frame(); // Visualizer is live in Scenes mode
  await rig.controller.search('dark');
  assert.equal(await rig.controller.play(0), true);
  assert.equal(rig.controller.mode, 'clips');
  assert.equal(rig.controller.shouldDrawClip(), true);
  assert.equal(rig.controller.decks.activeVideo.paused, false, 'resumes live playback from Scenes');
  rig.controller.destroy();
});

test('controller: synchronous saveSettings echo does not re-entrantly clobber search results or queue during Play', async () => {
  let state = normalizeVisualizerExtras({});
  const rig = makeController({
    onSave: (partial, ctrl) => {
      state = normalizeVisualizerExtras({ ...state, ...partial });
      // Mirrors state.js firing settings-change synchronously during saveSettings.
      ctrl.applySettings(state);
    },
  });
  const { controller } = rig;
  await controller.search('space');
  assert.equal(controller.results.length, 5, 'search results kept across synchronous save echo');
  assert.equal(controller.queue.length, 5, 'queue kept across synchronous save echo');
  const picked = controller.results[2];
  assert.equal(await controller.play(2), true);
  assert.equal(controller.mode, 'clips');
  assert.equal(controller.decks.activeClip.id, picked.id);
  assert.equal(controller.results.length, 5, 'Play from Scenes kept search results intact');
  controller.destroy();
});

test('PeerTube clips with download_enabled: false play via file_choices and _extra.fileUrls fallback', async () => {
  const uuid = '00000000-0000-4000-8000-000000000002';
  const origin = 'https://video.example.org';
  const watchUrl = `${origin}/w/NoDownloadClip`;
  const mp4 = `${origin}/static/web-videos/${uuid}-720.mp4`;
  const actual = createPeerTubeAdapter({
    getJson: async () => ({ total: 1, data: [{
      uuid, url: watchUrl, name: 'No-download PeerTube clip', duration: 45, privacy: { id: 1 },
      publishedAt: '2026-07-10T12:00:00.000Z', isLive: false, nsfw: false, nsfwFlags: 0,
    }] }),
    resolvePeerTubeVideo: async () => ({
      provider: 'peertube', origin, uuid, watch_url: watchUrl, title: 'No-download PeerTube clip', nsfw_flags: 0,
      content_rating: 'not-explicit', is_live: false, delivery: 'on-demand', recording_kind: 'video',
      media_type: 'hls', playback_url: `${origin}/master.m3u8`, download_url: '',
      download_enabled: false, download_permission: false, hls_choices: [{ url: `${origin}/master.m3u8`, relation: 'hls' }],
      file_choices: [{ url: mp4, relation: 'play', height: 720, size: 120 }],
      download_choices: [], license_id: null,
    }),
  });
  const deps = {
    loadAdapter: async () => actual,
    registerMedia: async () => ({ media_id: 'pt-nodl', relay_url: '/api/v1/media/pt-nodl' }),
  };
  try {
    const [clip] = await searchClips({ source: 'peertube', query: 'clip', deps });
    assert.equal((await resolveClipStream(compactClip(clip), { deps })).streamUrl, mp4);
    // Even if an adapter only exposes progressive URLs in _extra.fileUrls, resolveClipStream uses them.
    const fallbackDeps = {
      loadAdapter: async () => ({
        resolveStream: async (item) => ({
          ...item, type: 'video', delivery: 'on-demand', stream_url: `${origin}/master.m3u8`, download_url: '',
          _extra: { fileUrls: [mp4] },
        }),
      }),
      registerMedia: async () => ({ media_id: 'pt-extra', relay_url: '/api/v1/media/pt-extra' }),
    };
    assert.equal((await resolveClipStream(compactClip(clip), { deps: fallbackDeps })).streamUrl, mp4);
  } finally {
    actual.dispose();
  }
});

test('controller: switching Play from to My Clips clears Free-Flow noClips/backoff and pumps immediately', async () => {
  const savedClip = card('nasa:c99');
  const rig = makeController({
    settings: { visualizerClipMode: 'clips', visualizerClipPool: 'search', visualizerClipSaved: [savedClip] },
    library: [],
  });
  const { controller } = rig;
  await rig.frame();
  await flush();
  assert.equal(controller.status, 'none');
  controller.setPool('saved');
  assert.notEqual(controller.status, 'none', 'noClips cleared on pool switch');
  await flush();
  assert.ok(
    controller.decks?.activeClip?.id === savedClip.id || controller.decks?.stagedClip?.id === savedClip.id,
    'immediately pumped saved clip without waiting for backoff',
  );
  controller.destroy();
});

test('Clip Scenes files: ASCII only, one kind of line ending, no CSS filter', () => {
  for (const name of [
    'src/visualizer/clip-search.js', 'src/visualizer/clip-decks.js', 'src/visualizer/clip-renderer.js', 'src/visualizer/clip-panel.js',
    'src/visualizer/clip-controller.js', 'src/visualizer/clip-cards.js', 'src/lib/visualizer-settings.js', 'src/visualizer/visualizer.css',
    'tests/visualizer-clips.test.js',
  ]) {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), 'latin1');
    assert.equal(/[^\x00-\x7f]/.test(text), false, `${name} is ASCII`);
    // Whatever the checkout gives (CRLF on Windows, LF elsewhere), never a mix.
    const lines = text.split('\n').slice(0, -1);
    const crlf = lines.filter((line) => line.endsWith('\r')).length;
    assert.ok(crlf === 0 || crlf === lines.length, `${name} has one kind of line ending`);
  }
  const css = read('src/visualizer/visualizer.css');
  const clipRules = css.slice(css.indexOf('/* Clip Scenes (clip-panel.js)'), css.indexOf('/* Developer strip'));
  assert.doesNotMatch(clipRules, /(^|[\s;{])filter\s*:/, 'no CSS filter in the Clip Scenes rules');
  assert.match(clipRules, /\.viz-btn\.viz-clip-source\[aria-pressed="true"\] \{\s*background: #f1f4f7;\s*color: #15161a;/);
  assert.doesNotMatch(read('src/visualizer/clip-panel.js'), /tabindex/i);
});

test('controller: Hold (vj-controls.js) keeps the clip playing and drawn, no cut by the bar; Next still cuts; released, the bars count again', async () => {
  const rig = makeController({ settings: { visualizerClipMode: 'clips' } });
  const { controller } = rig;
  for (let n = 0; n < 10 && !(controller.shouldDrawClip() && controller.decks?.stagedReady); n += 1) await rig.frame();
  assert.equal(controller.shouldDrawClip(), true, 'a clip shows');
  assert.equal(controller.decks.stagedReady, true, 'the next one ready');
  let time = 100;
  let bars = 0;
  const tick = async (barStep, hold) => {
    time += 1 / 30;
    bars += barStep;
    rig.timers.advance(33);
    controller.tick({
      time, dt: 1 / 30, still: false, live: true, zoom: 1, audio: {}, beat: {},
    }, { bars, hold });
    await flush(8);
  };
  const first = controller.decks.activeClip.id;
  const cuts = controller.stats.cuts;
  // Accumulate 14 bars (just shy of the 16-bar default) before engaging Hold.
  for (let n = 0; n < 4; n += 1) await tick(3.5, false);
  assert.equal(controller.decks.activeClip.id, first, 'still before 16-bar threshold');
  for (let n = 0; n < 12; n += 1) await tick(3.9, true);
  assert.equal(controller.decks.activeClip.id, first, 'no cut by the bar while held');
  assert.equal(controller.stats.cuts, cuts);
  assert.equal(controller.shouldDrawClip(), true, 'the clip goes on showing');
  // Releasing Hold resets accumulated bars so the clip does not jump immediately.
  await tick(3.5, false);
  assert.equal(controller.decks.activeClip.id, first, 'no immediate cut right after Hold release');
  // Re-engage Hold and verify Next still cuts while held.
  await tick(0.5, true);
  assert.equal(controller.next(), true);
  await flush();
  const second = controller.decks.activeClip.id;
  assert.notEqual(second, first, 'Next cuts while held');
  // Released: 16 bars later, the next clip.
  for (let n = 0; n < 6; n += 1) await tick(0.05, false);
  for (let n = 0; n < 5; n += 1) await tick(3.9, false);
  assert.notEqual(controller.decks.activeClip.id, second, 'cut by the bar again once released');
  controller.destroy();
  await flush();
  for (const remove of rig.kit.removers) remove();
});
