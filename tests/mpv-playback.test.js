import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginMpvPlayback, bindMpvPlayback, MPV_POLL_MS, resetMpvPlaybackForTests,
} from '../src/lib/mpv-playback.js';

for (const clipped of [false, true]) {
  test('next MPV poll recovers ' + (clipped ? 'clipped Tuner bounds' : 'a refused show'), async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.after(resetMpvPlaybackForTests);
    const writes = [];
    let ready = false;
    let shown = 0;
    t.mock.method(globalThis, 'fetch', async (path, options) => {
      const ok = data => Response.json({ ok: true, data });
      if (path.endsWith('/session')) return ok({ token: 'test' });
      const body = options?.body && JSON.parse(options.body);
      if (body?.action === 'bounds') {
        writes.push(body.visible);
        return ok({ visible: ready && body.visible });
      }
      if (path.endsWith('/status')) throw new Error('missed poll');
      return ok({ active: true, running: true });
    });
    bindMpvPlayback({
      stageRect: () => ({ left: 0, top: 0, width: 320, height: 180, visible: !clipped || ready }),
      awaitingSurface: () => clipped && !shown,
      onSurfaceShown: () => shown++,
    });
    await beginMpvPlayback({ payload: { item_id: 'a'.repeat(24) } });
    await new Promise(setImmediate);
    assert.deepEqual(writes, [!clipped]);
    assert.equal(shown, 0);
    ready = true;
    t.mock.timers.tick(MPV_POLL_MS);
    await new Promise(setImmediate);
    assert.deepEqual(writes, [!clipped, true]);
    assert.equal(shown, 1);
    t.mock.timers.tick(MPV_POLL_MS);
    await new Promise(setImmediate);
    assert.equal(writes.length, 2);
  });
}
