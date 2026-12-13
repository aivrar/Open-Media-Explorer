import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerWaveform, interactiveSeekLimit, resamplePeaks, snapChapterRatio, syntheticWaveformPeaks } from '../src/lib/player-waveform.js';
import { FakeElement } from './helpers/fake-dom.js';

const settle = () => new Promise(setImmediate);

function makeCanvas() {
  const fills = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    save() {},
    restore() {},
    scale() {},
    clearRect() { fills.length = 0; },
    beginPath() {},
    arc(x, y, r) { fills.push({ x, y, r, color: this.fillStyle, alpha: this.globalAlpha }); },
    roundRect(x, y, w, h) { fills.push({ x, y, w, h, color: this.fillStyle, alpha: this.globalAlpha }); },
    fill() {},
    fillRect(x, y, w, h) { fills.push({ x, y, w, h, color: this.fillStyle, alpha: this.globalAlpha }); },
  };
  const canvas = new FakeElement('', 'canvas');
  canvas.width = 240;
  canvas.height = 32;
  canvas.clientWidth = 240;
  canvas.clientHeight = 32;
  canvas.getBoundingClientRect = () => ({ left: 0, width: 240, height: 32 });
  canvas.getContext = () => ctx;
  return { canvas, fills };
}

function chapterWaveform(t, chapters = [], { wide = false, requestAnimationFrame } = {}) {
  const { canvas, fills } = makeCanvas();
  const seek = new FakeElement('', 'input');
  seek.getBoundingClientRect = canvas.getBoundingClientRect;
  const palette = { '--accent': 'played', '--accent-strong': 'strong', '--slider-track': 'unplayed' };
  const win = { requestAnimationFrame, getComputedStyle: () => ({ getPropertyValue: key => palette[key] }) };
  const wf = createPlayerWaveform({ canvas, seek, win, wide });
  t.after(() => wf.destroy());
  const item = { id: 'computer:book', source: 'computer', _extra: { computer: { chapters } } };
  wf.setItem(item);
  wf.setState({ enabled: true, position: 20, total: 120 });
  const hover = (clientX, shiftKey = false) => {
    seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX, shiftKey }));
    return seek.getAttribute('title');
  };
  return { wf, item, fills, hover, seek };
}

for (const wide of [false, true]) {
  test(`${wide ? 'wide' : 'bottom'} waveform keeps unplayed bars steady on rewind, drag and late playback updates`, t => {
    const frames = [];
    const { wf, fills, hover } = chapterWaveform(t, [0, 60, 100].map(start => ({ start })), {
      wide, requestAnimationFrame: fn => frames.push(fn),
    });
    const state = position => wf.setState({ enabled: true, position, total: 120 });
    const bars = () => fills.filter(f => f.w > 2.2 && f.y >= 3);
    const head = () => fills.find(f => f.w === 2.2).x + 1;
    function checkBars() {
      const unplayed = bars().filter(f => f.x + f.w / 2 > head());
      assert.ok(unplayed.length > 5);
      assert.ok(unplayed.every(f => f.color === 'unplayed' && f.alpha === 0.52));
      assert.ok(bars().some(f => f.color === 'played' && f.alpha === 0.96));
    }
    state(80);
    for (const x of [20, 140, 160 - 1e-10]) {
      hover(x, true);
      frames.shift()();
      checkBars();
    }
    state(98);
    assert.match(hover(195), /Shift: free/, 'pointer is behind the playhead but snaps ahead');
    frames.shift()();
    checkBars();
    assert.equal(fills.at(-1).w, 2.2, 'there is no hover needle ahead of the pointer');
    state(80);
    hover(190);
    frames.shift()();
    assert.ok(bars().some(f => f.color === 'strong'));
    hover(210);
    for (const x of [180, 124, 66, 150]) {
      const target = wf.pointerTarget({ clientX: x }, 120, x === 180);
      state(10);
      assert.equal(frames.length, 1, 'a queued hover or playback tick cannot add another paint');
      frames.shift()();
      checkBars();
      const preview = head();
      assert.ok(Math.abs(preview - target * 2) < 5);
      state(10);
      wf.refreshTheme();
      assert.equal(head(), preview);
      checkBars();
    }
    wf.endPointer();
    frames.shift()();
    assert.ok(head() < 30, 'cancel restores the last transport update');
  });
}

test('chapter snapping uses an inclusive eight-pixel radius and leaves room between dense markers', () => {
  const markers = [{ start: 0 }, { start: 50, title: 'Woods' }];
  const at = (px, chapters = markers, options) => snapChapterRatio(px / 200, 100, chapters, 200, options);
  assert.deepEqual(at(92), { ratio: 0.5, time: 50, snappedChapter: { index: 1, start: 50, title: 'Woods' } });
  assert.equal(at(109).snappedChapter, null);
  assert.equal(at(1).time, 0);
  assert.deepEqual(at(96, markers, { snap: false }), { ratio: 0.48, time: 48, snappedChapter: null });
  const dense = [...markers, { start: 55 }];
  assert.equal(at(104, dense).time, 50);
  assert.equal(at(105, dense).snappedChapter, null);
  assert.equal(at(106, dense).time, 55);
  for (const chapters of [[], [{ start: -1 }, { start: 0 }, { start: 100 }]]) {
    assert.deepEqual(at(1, chapters), { ratio: 0.005, time: 0.5, snappedChapter: null });
  }
  assert.deepEqual(at(250), { ratio: 1, time: 100, snappedChapter: null });
  assert.deepEqual(snapChapterRatio(-1, 100, markers, 0), { ratio: 0, time: 0, snappedChapter: null });
  assert.deepEqual(snapChapterRatio(0.5, 0, markers, 200), { ratio: 0.5, time: 0, snappedChapter: null });
});

test('hover and seek agree on a snapped chapter and Shift restores free scrubbing', (t) => {
  const { wf, fills, hover } = chapterWaveform(t, [{ start: 0 }, { start: 60, title: 'Woods' }]);
  assert.equal(wf.resolveSeekRatio(0.525).time, 60);
  assert.equal(hover(126), '1:00 / 2:00 - Ch 2: Woods (Shift: free)');
  const needle = fills.at(-1);
  const tick = fills.find(fill => fill.y === 1 && fill.h === 5);
  assert.equal(needle.x + needle.w / 2, tick.x + tick.w / 2);
  assert.deepEqual([needle.w, needle.alpha], [2, 1]);
  assert.deepEqual(wf.resolveSeekRatio(0.525, { shiftKey: true }), { ratio: 0.525, time: 63, snappedChapter: null });
  assert.equal(hover(126, true), '1:03 / 2:00 - Ch 2: Woods');
  assert.deepEqual([fills.at(-1).w, fills.at(-1).alpha], [1.5, 0.7]);
});

test('vertical travel gears the horizontal drag and keeps the chapter tooltip at the preview', t => {
  const { wf, seek } = chapterWaveform(t, [{ start: 0 }, { start: 60, title: 'Woods' }]);
  const move = (clientX, clientY, start = false) => wf.pointerTarget({ clientX, clientY }, 120, start);
  assert.equal(move(126, 200, true), 60);
  assert.equal(move(126, 140), 60);
  assert.ok(Math.abs(move(146, 140) - 62) < 1e-9);
  assert.ok(Math.abs(move(186, 80) - 63) < 1e-9);
  assert.equal(seek.getAttribute('title'), '1:03 / 2:00 - Ch 2: Woods');
  wf.endPointer();
  assert.equal(seek.getAttribute('title'), null);
  assert.equal(move(180, 80, true), 90);
});

test('chapter ticks thin dense boundaries and highlight both edges and unplayed bars of the hovered chapter', (t) => {
  const chapters = [0, 10, 11, 12, 30, 45, 60, 120, 130].map(start => ({ start }));
  const { fills, hover } = chapterWaveform(t, chapters);
  const top = () => fills.filter(fill => fill.y === 1);
  assert.deepEqual(top().map(({ w, h, alpha, color }) => [w, h, alpha, color]), [
    [1, 4, 0.9, 'played'], [1, 4, 0.9, 'played'], [1, 2, 0.5, 'played'], [1, 4, 0.9, 'unplayed'],
    [1, 4, 0.9, 'unplayed'], [1, 4, 0.9, 'unplayed'],
  ]);
  for (const tick of top()) {
    assert.ok(fills.some(fill => fill.x === tick.x && fill.y === 31 - tick.h && fill.h === tick.h));
  }
  const [start, end] = top().slice(3, 5).map(tick => tick.x + tick.w / 2);
  hover(80);
  assert.deepEqual(top().filter(tick => tick.h === 5).map(tick => [tick.x + tick.w / 2, tick.w, tick.alpha]),
    [[start, 1.6, 1], [end, 1.6, 1]]);
  const bars = fills.filter(fill => fill.w === 2.5);
  assert.ok(bars.some(fill => fill.color === 'played' && fill.alpha === 0.96));
  const band = bars.filter(fill => fill.x + fill.w / 2 >= start && fill.x + fill.w / 2 <= end);
  assert.ok(band.length > 0);
  assert.ok(band.every(fill => Math.abs(fill.alpha - (fill.color === 'strong' ? 0.70 : 0.67)) < 1e-6));
  assert.ok(bars.filter(fill => fill.x > end).every(fill => fill.alpha === 0.52));
});

test('drawing and hover use the current duration and a zero-length timeline clears hover', (t) => {
  const { wf, fills, hover, seek } = chapterWaveform(t, [
    { start: -1, title: 'Negative' }, { start: 0, title: 'First' },
    { start: 120, title: 'Second' }, { start: 130, title: 'Third' },
  ]);
  const ticks = () => fills.filter(fill => fill.y === 1).length;
  assert.equal(ticks(), 1);
  assert.equal(hover(240), '2:00 / 2:00 - Ch 1: First');
  wf.setState({ enabled: true, total: 130 });
  assert.equal(ticks(), 2);
  assert.equal(seek.getAttribute('title'), '2:10 / 2:10 - Ch 2: Second');
  for (const total of [0, NaN]) {
    wf.setState({ enabled: true, total });
    assert.equal(ticks(), 0);
    assert.equal(hover(240), null);
    wf.setState({ enabled: true, total: 120 });
    assert.equal(seek.hasAttribute('title'), false);
    assert.equal(hover(240), '2:00 / 2:00 - Ch 1: First');
  }
});

test('bookmark dots normalize, draw before the playhead, and update the nearest hover label within six pixels', (t) => {
  const { wf, fills, hover, seek } = chapterWaveform(t, [{ start: 0, title: 'Overture' }]);
  const marks = [{ position: 120 }, { position: '62', label: 'Aside' }, { position: 60 }, { position: 0 },
    { position: 121 }, { position: -1 }, { position: NaN }, { position: Infinity }, null];
  wf.setBookmarks(marks);
  const dots = fills.filter(fill => fill.r);
  assert.equal(dots.length, 4);
  assert.ok(dots.every(({ r, y, alpha, color }) => r === 2.2 && y === 3.2 && alpha === 0.95 && color === 'strong'));
  assert.deepEqual(dots.map(dot => dot.x), [...dots.map(dot => dot.x)].sort((a, b) => a - b));
  assert.equal(dots[1].x, 120);
  assert.ok(dots[0].x > 0 && dots[3].x < 240);
  assert.equal(fills.at(-1).w, 2.2);
  assert.equal(hover(120), '1:00 / 2:00 - Ch 1: Overture - Bookmark');
  assert.equal(hover(125), '1:02 / 2:00 - Ch 1: Overture - Bookmark: Aside');
  assert.equal(hover(113), '0:56 / 2:00 - Ch 1: Overture');
  hover(120);
  const previous = fills[0];
  wf.setBookmarks([...marks].reverse());
  assert.equal(fills[0], previous, 'equivalent bookmarks do not repaint');
  wf.setBookmarks([]);
  assert.equal(fills.some(fill => fill.r), false);
  assert.equal(seek.getAttribute('title'), '1:00 / 2:00 - Ch 1: Overture');
});

test('late chapters on the same item redraw and refresh the stationary tooltip, including untitled and long chapters', (t) => {
  const { wf, item, fills, hover, seek } = chapterWaveform(t);
  assert.equal(hover(80), '0:40 / 2:00');
  const long = 'A'.repeat(70);
  item._extra.computer.chapters.push({ start: 60, title: long }, { start: 30 });
  wf.setItem(item);
  assert.equal(fills.filter(fill => fill.y === 1).length, 2);
  assert.equal(seek.getAttribute('title'), '0:40 / 2:00 - Chapter 1');
  assert.equal(hover(20), '0:10 / 2:00');
  assert.equal(hover(120), '1:00 / 2:00 - Ch 2: ' + 'A'.repeat(45) + '... (Shift: free)');
  const previous = fills[0];
  wf.setItem(item);
  assert.equal(fills[0], previous);
  item._extra.computer.chapters[0].title = 'New title';
  wf.setItem(item);
  assert.equal(seek.getAttribute('title'), '1:00 / 2:00 - Ch 2: New title (Shift: free)');
  wf.setItem({ id: 'different' });
  assert.equal(seek.hasAttribute('title'), false);
  assert.equal(fills.filter(fill => fill.y === 1).length, 0);
});

test('syntheticWaveformPeaks is deterministic and bounded; resamplePeaks interpolates smoothly', () => {
  const a = syntheticWaveformPeaks('archive:item-1', 64);
  const b = syntheticWaveformPeaks('archive:item-1', 64);
  const c = syntheticWaveformPeaks('archive:item-2', 64);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.equal(a.length, 64);
  assert.ok(a.every((v) => v >= 0.14 && v <= 0.96));

  const resampled = resamplePeaks([0.2, 0.8], 5);
  assert.equal(resampled.length, 5);
  assert.ok(Math.abs(resampled[2] - 0.5) < 1e-6);
});

test('waveform activates for finite files, fetches real Computer peaks with abort, and disables for live', async (t) => {
  const { canvas, fills } = makeCanvas();
  const seek = new FakeElement('', 'input');
  seek.disabled = false;
  seek.getBoundingClientRect = () => ({ left: 0, width: 240, height: 32 });

  const pending = [];
  const fetchWaveform = t.mock.fn((id, { signal }) => new Promise((resolve) => {
    pending.push({ id, signal, resolve });
  }));
  const wf = createPlayerWaveform({ canvas, seek, win: {}, fetchWaveform });
  t.after(() => wf.destroy());

  // 1. Archive on-demand file activates waveform without calling Computer endpoint.
  wf.setItem({ id: 'internet-archive:song-1', source: 'internet-archive', delivery: 'on-demand' });
  wf.setState({ enabled: true, position: 30, total: 120 });
  assert.equal(seek.classList.contains('is-waveform'), true);
  assert.equal(canvas.classList.contains('is-active'), true);
  assert.equal(fetchWaveform.mock.callCount(), 0);
  assert.ok(fills.length > 20, 'waveform drew bars + playhead');

  // Hover updates tooltip with preview time.
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 120 }));
  assert.equal(seek.getAttribute('title'), '1:00 / 2:00');
  seek.dispatchEvent(new Event('pointerleave'));
  assert.equal(seek.hasAttribute('title'), false);

  // 2. Computer file triggers real peak fetch; switching tracks aborts stale request.
  wf.setItem({ id: 'computer:track1', source: 'computer', _extra: { computer: { id: 'track1', artVer: 'v1' } } });
  assert.equal(fetchWaveform.mock.callCount(), 1);
  wf.setItem({ id: 'computer:track2', source: 'computer', _extra: { computer: { id: 'track2', artVer: 'v1' } } });
  assert.equal(pending[0].signal.aborted, true);
  assert.equal(fetchWaveform.mock.callCount(), 2);
  pending[1].resolve({ id: 'track2', peaks: Array.from({ length: 120 }, () => 0.9) });
  await settle();

  // 3. Switching to live disables waveform cleanly.
  wf.setItem(null);
  wf.setState({ enabled: false });
  assert.equal(seek.classList.contains('is-waveform'), false);
  assert.equal(canvas.classList.contains('is-active'), false);
});

test('long tracks advancing in sub-threshold 250ms ticks never freeze the waveform playhead', () => {
  const { canvas, fills } = makeCanvas();
  let drawCount = 0;
  const origClear = canvas.getContext().clearRect;
  canvas.getContext().clearRect = (...args) => { drawCount += 1; origClear(...args); };

  const seek = new FakeElement('', 'input');
  seek.disabled = false;
  seek.getBoundingClientRect = () => ({ left: 0, width: 240, height: 32 });

  const wf = createPlayerWaveform({ canvas, seek, win: {}, fetchWaveform: () => Promise.resolve(null) });
  // 10-minute track: each 0.25s tick is 0.000417 (< 0.001) of duration.
  wf.setItem({ id: 'computer:long-track', source: 'computer', _extra: { computer: { id: 'long-track' } } });
  wf.setState({ enabled: true, position: 0, total: 600 });
  const initialDraws = drawCount;
  // Advance 120 seconds in 0.25s ticks (480 ticks, each smaller than 0.0005).
  for (let sec = 0.25; sec <= 120; sec += 0.25) {
    wf.setState({ enabled: true, position: sec, total: 600 });
  }
  assert.ok(drawCount - initialDraws >= 100, `expected continuous repaints, got only ${drawCount - initialDraws}`);
  // Playhead pill (last drawn rect, width 2.2) should be near 20% across the 240px bar (~48px), NOT stuck at 0!
  const playhead = fills.at(-1);
  assert.ok(playhead && playhead.x > 35 && playhead.x < 65, `playhead stuck at x=${playhead?.x}`);

  // Switching to a new track resets progress cleanly and keeps advancing.
  wf.setItem({ id: 'computer:next-track', source: 'computer', _extra: { computer: { id: 'next-track' } } });
  wf.setState({ enabled: true, position: 0, total: 480 });
  const afterSwitchDraws = drawCount;
  for (let sec = 0.25; sec <= 240; sec += 0.25) {
    wf.setState({ enabled: true, position: sec, total: 480 });
  }
  assert.ok(drawCount - afterSwitchDraws >= 200, `expected continuous repaints after track switch, got ${drawCount - afterSwitchDraws}`);
  const midHead = fills.at(-1);
  assert.ok(midHead && midHead.x > 105 && midHead.x < 135, `playhead not near midpoint after switch: x=${midHead?.x}`);
  wf.destroy();
});

test('auto-created hover card portals to doc.body in fixed coordinates and detaches cleanly on destroy', (t) => {
  const { canvas } = makeCanvas();
  const wireDomNode = (el) => {
    el.appendChild = (node) => {
      if (node.parentElement && node.parentElement !== el) node.parentElement.removeChild?.(node);
      if (!el.children.includes(node)) el.children.push(node);
      node.parentElement = el;
      return node;
    };
    el.removeChild = (node) => {
      const idx = el.children.indexOf(node);
      if (idx >= 0) el.children.splice(idx, 1);
      if (node.parentElement === el) node.parentElement = null;
      return node;
    };
    el.replaceChildren = (...nodes) => {
      el.children = [];
      for (const node of nodes) el.appendChild(node);
    };
    return el;
  };
  const body = wireDomNode(new FakeElement('', 'body'));
  const doc = {
    body,
    createElement: (tag) => {
      const el = wireDomNode(new FakeElement('', tag));
      el.className = '';
      return el;
    },
  };
  const parent = doc.createElement('div');
  const seek = new FakeElement('', 'input');
  seek.parentElement = parent;
  seek.getBoundingClientRect = () => ({ left: 200, top: 660, width: 240, height: 32 });
  const wf = createPlayerWaveform({
    canvas, seek, doc, win: { innerWidth: 1280, innerHeight: 720 },
    fetchWaveform: () => Promise.resolve(null),
  });
  t.after(() => wf.destroy());

  assert.equal(body.children.length, 1);
  const card = body.children[0];
  assert.equal(card.className, 'waveform-hover-card');
  assert.equal(card.classList.contains('is-fixed'), true);
  assert.equal(parent.children.includes(card), false);

  wf.setItem({
    id: 'computer:film',
    source: 'computer',
    _extra: { computer: { chapters: [{ start: 0, title: 'Start' }, { start: 60, title: 'Middle' }] } },
  });
  wf.setState({ enabled: true, position: 10, total: 120 });

  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 320, shiftKey: false }));
  assert.equal(card.hidden, false);
  assert.equal(card.style.position, 'fixed');
  assert.equal(card.style.bottom, '70px');
  assert.equal(card.style.left, '320px');

  wf.destroy();
  assert.equal(body.children.length, 0);
  assert.equal(card.hidden, true);
});

test('interactive seeks stop short of the end without going negative on short clips', () => {
  assert.equal(interactiveSeekLimit(180), 179);
  assert.equal(interactiveSeekLimit(10), 9);
  assert.ok(Math.abs(interactiveSeekLimit(3) - 2.7) < 1e-9);
  assert.ok(Math.abs(interactiveSeekLimit(1) - 0.9) < 1e-9);
  assert.ok(Math.abs(interactiveSeekLimit(0.2) - 0.18) < 1e-9);
  for (const bad of [0, -5, Number.NaN, Infinity, undefined, null]) assert.equal(interactiveSeekLimit(bad), 0);
});
