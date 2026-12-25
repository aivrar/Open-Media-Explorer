import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveMp3Mse, isMp3ContentType, shouldTryLiveMp3Mse } from '../src/lib/live-mp3-mse.js';

function fakeMediaSourceEnv({ quotaOnce = false } = {}) {
  const revoked = [];
  let sourceBuffer = null;
  let mediaSource = null;

  class FakeSourceBuffer extends EventTarget {
    constructor() {
      super();
      this.updating = false;
      this.mode = 'segments';
      this.appended = [];
      this.removed = [];
      this.aborted = false;
      this._ranges = [];
      this._quotaLeft = quotaOnce ? 1 : 0;
    }
    get buffered() {
      const ranges = this._ranges;
      return {
        get length() { return ranges.length; },
        start: (i) => ranges[i][0],
        end: (i) => ranges[i][1],
      };
    }
    appendBuffer(chunk) {
      if (this._quotaLeft > 0) {
        this._quotaLeft -= 1;
        const err = new Error('Buffer full');
        err.name = 'QuotaExceededError';
        throw err;
      }
      this.updating = true;
      this.appended.push(chunk);
      const prevEnd = this._ranges.length ? this._ranges[0][1] : 0;
      const start = this._ranges.length ? this._ranges[0][0] : 0;
      this._ranges = [[start, prevEnd + 10]];
      queueMicrotask(() => {
        this.updating = false;
        this.dispatchEvent(new Event('updateend'));
      });
    }
    remove(start, end) {
      this.updating = true;
      this.removed.push([start, end]);
      if (this._ranges.length) {
        const curEnd = this._ranges[0][1];
        this._ranges = end < curEnd ? [[end, curEnd]] : [];
      }
      queueMicrotask(() => {
        this.updating = false;
        this.dispatchEvent(new Event('updateend'));
      });
    }
    abort() { this.aborted = true; }
  }

  class FakeMediaSource extends EventTarget {
    constructor() {
      super();
      this.readyState = 'closed';
      this.ended = [];
      mediaSource = this;
    }
    static isTypeSupported(mime) {
      return mime === 'audio/mpeg';
    }
    addSourceBuffer(mime) {
      assert.equal(mime, 'audio/mpeg');
      sourceBuffer = new FakeSourceBuffer();
      return sourceBuffer;
    }
    endOfStream(reason) {
      this.readyState = 'ended';
      this.ended.push(reason || '');
    }
  }

  const audio = new EventTarget();
  audio.paused = false;
  audio.currentTime = 0;
  Object.defineProperty(audio, 'src', {
    get() { return this._src || ''; },
    set(value) {
      this._src = value;
      if (value === 'blob:live-mp3' && mediaSource) {
        queueMicrotask(() => {
          mediaSource.readyState = 'open';
          mediaSource.dispatchEvent(new Event('sourceopen'));
        });
      }
    },
  });

  const urlImpl = {
    createObjectURL: () => 'blob:live-mp3',
    revokeObjectURL: (u) => revoked.push(u),
  };

  return {
    audio,
    urlImpl,
    FakeMediaSource,
    revoked,
    get sourceBuffer() { return sourceBuffer; },
    get mediaSource() { return mediaSource; },
  };
}

test('isMp3ContentType and shouldTryLiveMp3Mse guard live relay MP3 eligibility', () => {
  assert.equal(isMp3ContentType('audio/mpeg'), true);
  assert.equal(isMp3ContentType('audio/mpeg; charset=utf-8'), true);
  assert.equal(isMp3ContentType('audio/mp3'), true);
  assert.equal(isMp3ContentType('audio/aac'), false);
  assert.equal(isMp3ContentType(''), false);

  const env = fakeMediaSourceEnv();
  const base = {
    url: '/api/v1/media/token1234',
    kind: 'audio',
    delivery: 'live',
    relayAvailable: true,
    computerPlayback: null,
    partPlayback: null,
    codec: 'MP3',
    MediaSourceImpl: env.FakeMediaSource,
    urlImpl: env.urlImpl,
    fetchImpl: async () => ({}),
  };
  assert.equal(shouldTryLiveMp3Mse(base), true);
  assert.equal(shouldTryLiveMp3Mse({ ...base, codec: '' }), true);
  assert.equal(shouldTryLiveMp3Mse({ ...base, codec: 'AAC' }), false);
  assert.equal(shouldTryLiveMp3Mse({ ...base, codec: 'AAC+' }), false);
  assert.equal(shouldTryLiveMp3Mse({ ...base, codec: 'OGG' }), false);
  assert.equal(shouldTryLiveMp3Mse({ ...base, delivery: 'on-demand' }), false);
  assert.equal(shouldTryLiveMp3Mse({ ...base, kind: 'hls' }), false);
  assert.equal(shouldTryLiveMp3Mse({ ...base, computerPlayback: {} }), false);
  assert.equal(shouldTryLiveMp3Mse({ ...base, partPlayback: {} }), false);
  assert.equal(shouldTryLiveMp3Mse({ ...base, url: 'https://example.invalid/stream.mp3' }), false);
  assert.equal(shouldTryLiveMp3Mse({ ...base, relayAvailable: false }), false);
});

test('createLiveMp3Mse falls back cleanly for non-MP3, finite Content-Length, or HTTP error', async () => {
  for (const [contentType, contentLength, ok] of [
    ['audio/aac', '', true],
    ['audio/mpeg', '1048576', true],
    ['audio/mpeg', '', false],
  ]) {
    const env = fakeMediaSourceEnv();
    let cancelled = false;
    const session = createLiveMp3Mse(env.audio, '/api/v1/media/test', {
      MediaSourceImpl: env.FakeMediaSource,
      urlImpl: env.urlImpl,
      fetchImpl: async () => ({
        ok,
        headers: new Headers({
          ...(contentType ? { 'content-type': contentType } : {}),
          ...(contentLength ? { 'content-length': contentLength } : {}),
        }),
        body: {
          getReader: () => ({ read: async () => ({ done: true }) }),
          cancel: async () => { cancelled = true; },
        },
      }),
    });
    assert.equal(await session.start(), false);
    assert.equal(cancelled, true);
    assert.equal(env.audio.src, '');
    session.destroy();
  }
});

test('createLiveMp3Mse streams live MP3 chunks, evicts old buffer, and reports unexpected EOF', async () => {
  const env = fakeMediaSourceEnv();
  const chunks = [new Uint8Array([0xff, 0xfb, 0x90, 0x00]), new Uint8Array([0xff, 0xfb, 0x90, 0x01])];
  let idx = 0;
  let errors = 0;
  let waitNext;
  const session = createLiveMp3Mse(env.audio, '/api/v1/media/live', {
    MediaSourceImpl: env.FakeMediaSource,
    urlImpl: env.urlImpl,
    onError: () => { errors += 1; },
    fetchImpl: async () => ({
      ok: true,
      headers: new Headers({ 'content-type': 'audio/mpeg' }),
      body: {
        getReader: () => ({
          async read() {
            if (idx < chunks.length) return { done: false, value: chunks[idx++] };
            await new Promise((r) => { waitNext = r; });
            return { done: true, value: undefined };
          },
          cancel: async () => {},
        }),
      },
    }),
  });
  assert.equal(await session.start(), true);
  assert.deepEqual(env.revoked, ['blob:live-mp3']);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(env.sourceBuffer.appended.length, 2);
  assert.equal(errors, 0);

  // Advance playback time far ahead so eviction triggers before EOF.
  env.audio.currentTime = 120;
  env.sourceBuffer._ranges = [[0, 125]];
  waitNext();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(env.sourceBuffer.removed.length >= 1, 'old buffered range was evicted');
  assert.equal(errors, 1, 'unexpected EOF triggers onError');
  assert.deepEqual(env.mediaSource.ended, ['network']);
  session.destroy();
});

test('createLiveMp3Mse recovers from QuotaExceededError by evicting and retrying append', async () => {
  const env = fakeMediaSourceEnv({ quotaOnce: true });
  let served = false;
  let errors = 0;
  const session = createLiveMp3Mse(env.audio, '/api/v1/media/quota', {
    MediaSourceImpl: env.FakeMediaSource,
    urlImpl: env.urlImpl,
    onError: () => { errors += 1; },
    fetchImpl: async () => ({
      ok: true,
      headers: new Headers({ 'content-type': 'audio/mpeg' }),
      body: {
        getReader: () => ({
          async read() {
            if (!served) {
              served = true;
              env.audio.currentTime = 40;
              env.sourceBuffer._ranges = [[0, 45]];
              return { done: false, value: new Uint8Array([0xff, 0xfb, 0x90, 0x02]) };
            }
            return new Promise(() => {});
          },
          cancel: async () => {},
        }),
      },
    }),
  });
  assert.equal(await session.start(), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(errors, 0);
  assert.equal(env.sourceBuffer.removed.length, 1);
  assert.equal(env.sourceBuffer.appended.length, 1);
  session.destroy();
});
