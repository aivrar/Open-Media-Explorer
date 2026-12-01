import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerWaveform, resamplePeaks, syntheticWaveformPeaks } from '../src/lib/player-waveform.js';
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
