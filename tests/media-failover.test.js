import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACKUP_RACE_CONCURRENCY, BACKUP_STREAM_HEAD_START_MS, connectMediaRelay, playedStream, probeMediaRelay,
  streamCandidatesForItem,
} from '../src/lib/media-failover.js';
import {
  BACKUP_START_FAILOVER_MS, START_CONFIRM_MS, START_FAILOVER_MS, createStartWatch,
} from '../src/lib/start-failover.js';
import { startFailureKind } from '../src/lib/did-not-play.js';

function tvItem() {
  return {
    id: 'iptv-org:fixture', title: 'Fixture TV', source: 'iptv-org', type: 'tv',
    stream_url: 'https://dead.example/live.m3u8', stream_kind: 'hls',
    delivery: 'live', capture_headers: {},
    _extra: {
      streamCandidates: [
        { url: 'https://dead.example/live.m3u8', kind: 'hls', headers: {} },
        { url: 'https://good.example/live.m3u8', kind: 'hls', headers: { userAgent: 'Fixture/1' } },
      ],
    },
  };
}

test('aborting mid-registration expires the late committed relay instead of leaking it', async () => {
  const item = tvItem();
  const expired = [];
  const controller = new AbortController();
  let finishRegister;
  const sent = new Promise((resolve) => { finishRegister = resolve; });
  let sawSignal = 'unset';
  const connecting = connectMediaRelay(item, {
    signal: controller.signal,
    timeoutMs: 1_000,
    fetchImpl: async () => { throw new Error('not used'); },
    registerImpl: async (_candidate, opts) => {
      sawSignal = opts.signal;
      opts.beforeSend?.();
      return sent;
    },
    probeImpl: async () => true,
    expireImpl: async (mediaId) => { expired.push(mediaId); },
  });
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(connecting);
  assert.ok(sawSignal, 'custom registerImpl receives the signal');
  finishRegister({ media_id: 'late_media_1234567890', relay_url: '/api/v1/media/late' });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(expired.includes('late_media_1234567890'), 'late relay must be expired');
});

test('aborting mid-registration expires the late relay of a custom registerImpl that ignores the signal', async () => {
  const item = tvItem();
  const expired = [];
  const controller = new AbortController();
  let finishRegister;
  const sent = new Promise((resolve) => { finishRegister = resolve; });
  const connecting = connectMediaRelay(item, {
    signal: controller.signal,
    timeoutMs: 1_000,
    fetchImpl: async () => { throw new Error('not used'); },
    registerImpl: async () => sent,
    probeImpl: async () => true,
    expireImpl: async (mediaId) => { expired.push(mediaId); },
  });
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(connecting);
  finishRegister({ media_id: 'late_ignored_1234567890', relay_url: '/api/v1/media/late' });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(expired.includes('late_ignored_1234567890'), 'late relay must be expired');
});

test('aborting mid-registration with the real registerMedia expires the late relay and never aborts the POST', async () => {
  const item = tvItem();
  const expired = [];
  const controller = new AbortController();
  let finishFetch;
  let postSignal = 'unset';
  const fetchImpl = (url, init = {}) => {
    if (String(url).endsWith('/api/v1/session')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ ok: true, data: { token: 'test-session-token' } }),
      });
    }
    postSignal = init.signal;
    return new Promise((resolve) => {
      finishFetch = () => resolve({
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ ok: true, data: { media_id: 'late_real_1234567890', relay_url: '/api/v1/media/late' } }),
      });
    });
  };
  const connecting = connectMediaRelay(item, {
    signal: controller.signal,
    timeoutMs: 1_000,
    fetchImpl,
    probeImpl: async () => true,
    expireImpl: async (mediaId) => { expired.push(mediaId); },
  });
  for (let i = 0; i < 10 && !finishFetch; i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(finishFetch, 'the allocation POST was sent');
  controller.abort();
  await assert.rejects(connecting);
  assert.notEqual(postSignal, controller.signal, 'the sent POST is not given the caller signal');
  assert.equal(postSignal?.aborted ?? false, false, 'caller abort does not abort the sent POST');
  finishFetch();
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(expired.includes('late_real_1234567890'), 'late relay must be expired');
});

test('candidate selection is bounded, canonical, de-duplicated, and rejects unsafe URLs', () => {
  const item = tvItem();
  item._extra.streamCandidates.push(
    { url: 'file:///private', kind: 'hls', headers: {} },
    { url: 'https://user:secret@example.test/live.m3u8', kind: 'hls', headers: {} },
    ...Array.from({ length: 12 }, (_value, index) => ({
      url: `https://backup${index}.example/live.m3u8`, kind: 'hls', headers: {},
    })),
  );
  const candidates = streamCandidatesForItem(item);
  assert.equal(candidates.length, 8);
  assert.equal(candidates[0].url, 'https://dead.example/live.m3u8');
  assert.equal(candidates.some((candidate) => candidate.url.startsWith('file:')), false);
  assert.equal(candidates.some((candidate) => candidate.url.includes('secret')), false);
});

test('two endpoint attempts race and the reachable winner becomes the recording URL', async () => {
  const item = tvItem();
  const expired = [];
  const relay = await connectMediaRelay(item, {
    timeoutMs: 1_000,
    fetchImpl: async () => { throw new Error('probeImpl owns this fixture'); },
    registerImpl: async (candidate) => ({
      media_id: candidate.stream_url.includes('dead') ? 'dead_media_1234567890' : 'good_media_1234567890',
      relay_url: candidate.stream_url.includes('dead') ? '/api/v1/media/dead' : '/api/v1/media/good',
    }),
    probeImpl: async (_registration, candidate) => {
      if (candidate.url.includes('dead')) throw Object.assign(new Error('upstream 502'), { status: 502 });
      return true;
    },
    expireImpl: async (mediaId) => { expired.push(mediaId); },
  });
  assert.equal(relay.media_id, 'good_media_1234567890');
  // The item keeps its own address; the stream that plays is kept apart.
  assert.equal(item.stream_url, 'https://dead.example/live.m3u8');
  assert.equal(playedStream(item).url, 'https://good.example/live.m3u8');
  assert.equal(playedStream(item).headers.userAgent, 'Fixture/1');
  assert.equal(streamCandidatesForItem(item)[0].url, 'https://good.example/live.m3u8', 'a recording takes it');
  assert.deepEqual(expired, ['dead_media_1234567890']);
});

test('a lone TV backup uses audio only when its relay confirms plain audio', async () => {
  const item = tvItem();
  const backup = 'https://backup.example/live.mp3';
  item._extra.streamCandidates = [{ url: backup }];
  for (const [status, contentType, expectedKind] of [
    [206, 'audio/mpeg; charset=binary', 'audio'],
    [206, 'application/octet-stream', 'video'],
    [206, 'video/mp4', 'video'],
    [416, 'text/plain', 'video'],
  ]) {
    const relay = await connectMediaRelay(item, {
      skipUrls: [item.stream_url],
      registerImpl: async () => ({ relay_url: '/api/v1/media/backup' }),
      fetchImpl: async () => new Response(null, { status, headers: { 'Content-Type': contentType } }),
    });
    assert.equal(relay.relay_url, '/api/v1/media/backup');
    assert.equal(playedStream(item).url, backup);
    assert.equal(playedStream(item).kind, expectedKind, contentType);
  }
});

test('HLS preflight reaches a segment and rejects a playlist whose media is dead', async () => {
  const calls = [];
  const fetchImpl = async (path) => {
    calls.push(path);
    if (path === '/api/v1/media/root_opaque_1234567890') {
      return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n/api/v1/media/child_opaque_1234567890.m3u8\n', {
        status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' },
      });
    }
    if (path === '/api/v1/media/child_opaque_1234567890.m3u8') {
      return new Response('#EXTM3U\n#EXTINF:4,\n/api/v1/media/segment_opaque_1234567890.ts\n', {
        status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' },
      });
    }
    return new Response(JSON.stringify({
      ok: false, error: { code: 'MEDIA_CONNECT_FAILED' },
    }), { status: 502, headers: { 'content-type': 'application/json' } });
  };
  await assert.rejects(
    probeMediaRelay(
      { relay_url: '/api/v1/media/root_opaque_1234567890' },
      { kind: 'hls' },
      { fetchImpl },
    ),
    (error) => error.code === 'MEDIA_CONNECT_FAILED' && error.status === 502,
  );
  assert.deepEqual(calls, [
    '/api/v1/media/root_opaque_1234567890',
    '/api/v1/media/child_opaque_1234567890.m3u8',
    '/api/v1/media/segment_opaque_1234567890.ts',
  ]);
});

test('HLS preflight probes the newest live segment instead of an evicted oldest segment', async () => {
  const calls = [];
  const fetchImpl = async (path) => {
    calls.push(path);
    if (path === '/api/v1/media/root_newest_1234567890') {
      return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n/api/v1/media/child_newest_1234567890.m3u8\n', {
        status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' },
      });
    }
    if (path === '/api/v1/media/child_newest_1234567890.m3u8') {
      return new Response([
        '#EXTM3U',
        '#EXTINF:2,', '/api/v1/media/old_segment_1234567890.ts',
        '#EXTINF:2,', '/api/v1/media/middle_segment_1234567890.ts',
        '#EXTINF:2,', '/api/v1/media/newest_segment_1234567890.ts',
      ].join('\n'), {
        status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' },
      });
    }
    if (path === '/api/v1/media/newest_segment_1234567890.ts') {
      return new Response(new Uint8Array([0x47]), {
        status: 200, headers: { 'content-type': 'video/mp2t' },
      });
    }
    return new Response(null, { status: 404 });
  };
  await probeMediaRelay(
    { relay_url: '/api/v1/media/root_newest_1234567890' },
    { kind: 'hls' },
    { fetchImpl },
  );
  assert.deepEqual(calls, [
    '/api/v1/media/root_newest_1234567890',
    '/api/v1/media/child_newest_1234567890.m3u8',
    '/api/v1/media/newest_segment_1234567890.ts',
  ]);
});

const HLS_HEADERS = { 'content-type': 'application/vnd.apple.mpegurl' };
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('header-only HLS waits twelve seconds, then expires and tries its listed backup', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const item = tvItem();
  const backup = 'https://good.example/live.m3u8';
  const registered = [];
  const expired = [];
  let emptyReads = 0;
  const connecting = connectMediaRelay(item, {
    addresses: { main: item.stream_url, backups: [backup], ordered: true },
    concurrency: 1,
    registerImpl: async ({ stream_url }) => {
      registered.push(stream_url);
      const id = stream_url === backup ? 'backup_manifest' : 'empty_manifest';
      return { media_id: id, relay_url: '/api/v1/media/' + id + '.m3u8' };
    },
    fetchImpl: async (path) => {
      if (path.includes('empty_manifest')) {
        emptyReads++;
        return new Response('#EXTM3U\n#EXT-X-MAP:URI="/api/v1/media/init_segment.mp4"\n', { headers: HLS_HEADERS });
      }
      if (path.endsWith('.m3u8')) {
        return new Response('#EXTM3U\n#EXTINF:4,\n/api/v1/media/backup_segment.ts', { headers: HLS_HEADERS });
      }
      return new Response(new Uint8Array([0x47]));
    },
    expireImpl: async (id) => { expired.push(id); },
  });
  await settle();
  for (let second = 0; second < 11; second++) {
    t.mock.timers.tick(1_000);
    await settle();
  }
  t.mock.timers.tick(999);
  assert.deepEqual(registered, [item.stream_url]);
  t.mock.timers.tick(1);
  assert.equal((await connecting).media_id, 'backup_manifest');
  assert.equal(emptyReads, 13);
  assert.deepEqual(registered, [item.stream_url, backup]);
  assert.deepEqual(expired, ['empty_manifest']);
});

test('an empty HLS media playlist can recover, cancel, or fail after twelve seconds', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const root = '/api/v1/media/root_manifest.m3u8';
  const child = '/api/v1/media/child_manifest.m3u8';
  const segment = '/api/v1/media/first_segment.ts';
  let childReads = 0;
  let recover = true;
  const controller = new AbortController();
  const fetchImpl = async (path) => {
    if (path === root) return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n' + child, { headers: HLS_HEADERS });
    if (path === segment) return new Response(new Uint8Array([0x47]));
    assert.equal(path, child);
    childReads++;
    if (recover && childReads === 2) {
      return new Response('#EXTM3U\n#EXT-X-PART:DURATION=1,URI="' + segment + '"', { headers: HLS_HEADERS });
    }
    const body = '#EXTM3U\n';
    return new Response(body, { headers: { ...HLS_HEADERS, 'content-length': String(body.length) } });
  };
  const probe = (signal) => probeMediaRelay({ relay_url: root }, { kind: 'hls' }, { fetchImpl, signal });
  const recovered = probe();
  await settle();
  t.mock.timers.tick(1_000);
  assert.equal(await recovered, true);
  recover = false;
  const cancelled = assert.rejects(probe(controller.signal), { name: 'AbortError' });
  await settle();
  controller.abort();
  await cancelled;
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(childReads, 3, 'the cancelled probe did not poll again');

  let failed = false;
  const outcome = assert.rejects(probe(), (error) => {
    failed = true;
    return error.code === 'EMPTY_HLS_MANIFEST' && startFailureKind(error) === 'refused';
  });
  await settle();
  for (let second = 0; second < 11; second++) {
    t.mock.timers.tick(1_000);
    await settle();
  }
  t.mock.timers.tick(999);
  await settle();
  assert.equal(failed, false);
  assert.equal(childReads, 15);
  t.mock.timers.tick(1);
  await outcome;
  assert.equal(childReads, 16);
});
test('HLS preflight leaves inconclusive replies and ordinary starts on the immediate path', async () => {
  const root = '/api/v1/media/root_manifest.m3u8';
  const child = '/api/v1/media/child_manifest.m3u8';
  const part = '/api/v1/media/latest_part.m4s';
  const cases = [
    ['#EXTM3U\n#EXT-X-TARGETDURATION:6\n', []],
    ['#EXTM3U\n#EXT-X-ENDLIST\n', []],
    ['#EXTM3U\n#EXT-X-UNRECOGNIZED:VALUE\n', []],
    ['#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n', []],
    ['#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,URI="' + child + '"\n', [child, part]],
    ['#EXTM3U\n#EXT-X-PART:DURATION=1,URI="' + part + '"\n', [part]],
    ['#EXTM3U\n', [], 206],
  ];

  for (const [manifest, expected, status = 200] of cases) {
    const requests = [];
    const ready = await probeMediaRelay({ relay_url: root }, { kind: 'hls' }, {
      fetchImpl: async (path) => {
        requests.push(path);
        if (path === root) return new Response(manifest, { status, headers: HLS_HEADERS });
        if (path === child) return new Response('#EXTM3U\n#EXT-X-PART:DURATION=1,URI="' + part + '"\n', { headers: HLS_HEADERS });
        assert.equal(path, part);
        return new Response(new Uint8Array([0x47]));
      },
      onEmptyPlaylist: () => assert.fail('this response must not start polling'),
    });
    assert.equal(ready, true, manifest);
    assert.deepEqual(requests, [root, ...expected]);
  }
});

test('HLS preflight rejects refused, blank, and non-HLS replies without waiting or polling', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const root = '/api/v1/media/root_manifest.m3u8';
  const refused = Response.json({ error: { code: 'INVALID_HLS_MANIFEST' } }, { status: 502 });
  const blank = new Response('', { headers: HLS_HEADERS });
  const binary = new Response(new Uint8Array([0x47]), { headers: { 'content-type': 'application/octet-stream' } });
  for (const response of [refused, blank, binary]) {
    let reads = 0;
    await assert.rejects(probeMediaRelay({ relay_url: root }, { kind: 'hls' }, {
      fetchImpl: async () => {
        reads++;
        return response;
      },
      onEmptyPlaylist: () => assert.fail('this response must not start polling'),
    }), (error) => error.code === 'INVALID_HLS_MANIFEST' && (response.ok || error.status === 502));
    t.mock.timers.tick(12_000);
    await settle();
    assert.equal(reads, 1);
  }
});

test('a complete empty HLS response polls, even when it has an end marker and parts', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const root = '/api/v1/media/root_manifest.m3u8';
  const part = '/api/v1/media/latest_part.m4s';
  const cases = [
    '#EXTM3U\n#EXT-X-TARGETDURATION:6\n',
    '#EXTM3U\n#EXT-X-PART:DURATION=1,URI="' + part + '"\n#EXT-X-ENDLIST\n',
  ];
  for (const manifest of cases) {
    let polls = 0;
    const requests = [];
    const result = probeMediaRelay({ relay_url: root }, { kind: 'hls' }, {
      fetchImpl: async (path) => {
        requests.push(path);
        assert.equal(path, root);
        const body = requests.length === 1 ? manifest : '#EXTM3U\n#EXTINF:6,\nsegment.ts\n';
        return new Response(body, { headers: { ...HLS_HEADERS, 'content-length': String(body.length) } });
      },
      onEmptyPlaylist: () => { polls++; },
    });
    await settle();
    assert.equal(polls, 1);
    assert.deepEqual(requests, [root]);
    t.mock.timers.tick(1_000);
    assert.equal(await result, true);
    assert.deepEqual(requests, [root, root]);
  }
});

test('HLS preflight omits credentials, tries backup variants in a master playlist, and retries one transient failure on a lone channel', async () => {
  const root = '/api/v1/media/root_variants_123456.m3u8';
  const badVar = '/api/v1/media/bad_variant_123456.m3u8';
  const goodVar = '/api/v1/media/good_variant_123456.m3u8';
  const seg = '/api/v1/media/good_segment_123456.ts';
  const seenCredentials = [];
  const variantReady = await probeMediaRelay({ relay_url: root }, { kind: 'hls' }, {
    fetchImpl: async (path, init) => {
      seenCredentials.push(init?.credentials);
      if (path === root) {
        return new Response(
          `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3000000\n${badVar}\n#EXT-X-STREAM-INF:BANDWIDTH=1500000\n${goodVar}\n`,
          { headers: HLS_HEADERS },
        );
      }
      if (path === badVar) return new Response('{}', { status: 502 });
      if (path === goodVar) return new Response(`#EXTM3U\n#EXTINF:4,\n${seg}\n`, { headers: HLS_HEADERS });
      return new Response(new Uint8Array([0x47]), { status: 200 });
    },
  });
  assert.equal(variantReady, true);
  assert.ok(seenCredentials.every((value) => value === 'omit'));

  let attempts = 0;
  const single = {
    id: 'iptv-org:single-flaky', title: 'Flaky TV', source: 'iptv-org', type: 'tv',
    stream_url: 'https://flaky.example/live.m3u8', stream_kind: 'hls', delivery: 'live',
  };
  const relay = await connectMediaRelay(single, {
    retryDelayMs: 0,
    registerImpl: async () => ({ media_id: `m${++attempts}`, relay_url: `/api/v1/media/flaky_${attempts}` }),
    probeImpl: async () => {
      if (attempts === 1) {
        const err = new Error('transient 503');
        err.status = 503;
        err.retryable = true;
        throw err;
      }
      return true;
    },
    expireImpl: async () => {},
  });
  assert.equal(attempts, 2);
  assert.equal(relay.media_id, 'm2');
});

function orderedRaceFixture(plan, { ignoreAbort = [] } = {}) {
  const clock = { now: 0, timers: [] };
  clock.set = (fn, ms) => {
    const timer = { at: clock.now + ms, fn };
    clock.timers.push(timer);
    return timer;
  };
  clock.clear = (timer) => {
    clock.timers = clock.timers.filter((other) => other !== timer);
  };
  clock.advance = async (ms) => {
    const target = clock.now + ms;
    for (;;) {
      const due = clock.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      clock.clear(due);
      clock.now = due.at;
      due.fn();
      await settle();
    }
    clock.now = target;
    await settle();
  };
  const started = [];
  const aborted = [];
  const expired = [];
  const lateResolvers = new Map();
  const ignoreSet = new Set(ignoreAbort);
  const options = {
    timeoutMs: 15_000,
    setTimer: clock.set,
    clearTimer: clock.clear,
    fetchImpl: async () => { throw new Error('probeImpl owns this fixture'); },
    registerImpl: (candidate, { signal }) => {
      const url = candidate.stream_url;
      started.push(url);
      const step = plan[url];
      if (step === 'hang-late') {
        return new Promise((resolve, reject) => {
          lateResolvers.set(url, () => resolve({ media_id: `late_${url}`, relay_url: `/api/v1/media/${url}` }));
          signal?.addEventListener('abort', () => {
            aborted.push(url);
            if (!ignoreSet.has(url)) reject(signal.reason);
          }, { once: true });
        });
      }
      return new Promise((resolve, reject) => {
        const done = () => (step === 'fail'
          ? reject(new Error(`failed ${url}`))
          : resolve({ media_id: `m_${url}`, relay_url: `/api/v1/media/${url}` }));
        const timer = clock.set(done, step === 'fail' ? 1 : step);
        signal?.addEventListener('abort', () => {
          clock.clear(timer);
          aborted.push(url);
          reject(signal.reason);
        }, { once: true });
      });
    },
    probeImpl: async () => true,
    expireImpl: async (mediaId) => { expired.push(mediaId); },
  };
  return { clock, options, started, aborted, expired, lateResolvers };
}

test('ordered backups: fast primary wins alone before head-start without starting backups', async () => {
  assert.equal(BACKUP_STREAM_HEAD_START_MS, 3_000);
  assert.equal(BACKUP_RACE_CONCURRENCY, 3);
  const main = 'https://main.example/live.mp3';
  const backup1 = 'https://backup1.example/live.mp3';
  const backup2 = 'https://backup2.example/live.mp3';
  const item = { id: 'radio:ordered-fast', type: 'radio', stream_url: main, stream_kind: 'audio' };
  const addresses = { main, backups: [backup1, backup2], ordered: true };
  const { clock, options, started, aborted, expired } = orderedRaceFixture({
    [main]: 500, [backup1]: 50, [backup2]: 50,
  });
  const attempts = [];
  const statuses = [];
  const connecting = connectMediaRelay(item, {
    ...options,
    addresses,
    onAttempt: (url) => attempts.push(url),
    onStatus: (status) => statuses.push(status),
  });
  await clock.advance(500);
  const relay = await connecting;
  assert.equal(relay.media_id, `m_${main}`);
  assert.deepEqual(started, [main]);
  assert.deepEqual(attempts, [main]);
  assert.deepEqual(aborted, []);
  assert.deepEqual(expired, []);
  assert.equal(clock.timers.length, 0, 'no head-start timer left behind');
  assert.deepEqual(statuses.map((s) => [s.url, s.state, s.failedUrls]), [[main, 'trying', []]]);
});

test('ordered backups: hanging primary triggers backup 1 after head-start, aborts loser, and expires late relay', async () => {
  const main = 'https://main.example/hang.mp3';
  const backup1 = 'https://backup1.example/fast.mp3';
  const backup2 = 'https://backup2.example/spare.mp3';
  const item = { id: 'radio:ordered-hang1', type: 'radio', stream_url: main, stream_kind: 'audio' };
  const addresses = { main, backups: [backup1, backup2], ordered: true };
  const { clock, options, started, aborted, expired, lateResolvers } = orderedRaceFixture(
    { [main]: 'hang-late', [backup1]: 100, [backup2]: 50 },
    { ignoreAbort: [main] },
  );
  const attempts = [];
  const statuses = [];
  const connecting = connectMediaRelay(item, {
    ...options,
    addresses,
    onAttempt: (url) => attempts.push(url),
    onStatus: (status) => statuses.push(status),
  });
  await clock.advance(BACKUP_STREAM_HEAD_START_MS - 1);
  assert.deepEqual(started, [main]);
  assert.deepEqual(attempts, [main]);
  await clock.advance(1);
  assert.deepEqual(started, [main, backup1]);
  assert.deepEqual(attempts, [main, backup1]);
  await clock.advance(100);
  const relay = await connecting;
  assert.equal(relay.media_id, `m_${backup1}`);
  assert.deepEqual(aborted, [main]);
  assert.deepEqual(started, [main, backup1], 'backup 2 never started');
  // Late resolution of the aborted primary must expire cleanly instead of leaking.
  lateResolvers.get(main)();
  await settle();
  await settle();
  assert.deepEqual(expired, [`late_${main}`]);
  // Aborted loser must NOT be reported as failed in onStatus.
  assert.equal(statuses.some((s) => s.state === 'failed'), false);
  assert.deepEqual(statuses.at(-1)?.failedUrls, []);
  assert.equal(statuses.at(-1)?.url, backup1);

  // If the primary finishes after backup 1 joined, primary wins, backup 1 is aborted,
  // and onStatus updates back to primary without marking backup 1 failed.
  const second = orderedRaceFixture({ [main]: 3_200, [backup1]: 1_000 });
  const statuses2 = [];
  const connecting2 = connectMediaRelay(item, {
    ...second.options,
    addresses: { main, backups: [backup1], ordered: true },
    onStatus: (status) => statuses2.push(status),
  });
  await second.clock.advance(3_000);
  assert.deepEqual(second.started, [main, backup1]);
  await second.clock.advance(200);
  const relay2 = await connecting2;
  assert.equal(relay2.media_id, `m_${main}`);
  assert.deepEqual(second.aborted, [backup1]);
  assert.equal(statuses2.some((s) => s.state === 'failed'), false);
  assert.deepEqual(statuses2.at(-1)?.url, main);
  assert.deepEqual(statuses2.at(-1)?.index, 1);
});

test('ordered backups: primary and backup 1 both hang -> backup 2 joins at 2x head-start and wins; cap holds 4th until a slot opens', async () => {
  const main = 'https://main.example/hang2.mp3';
  const backup1 = 'https://backup1.example/hang2.mp3';
  const backup2 = 'https://backup2.example/good.mp3';
  const backup3 = 'https://backup3.example/fourth.mp3';
  const item = { id: 'radio:ordered-hang2', type: 'radio', stream_url: main, stream_kind: 'audio' };

  // Three streams: main and backup 1 hang, backup 2 joins at 6 s and wins.
  {
    const { clock, options, started, aborted, expired, lateResolvers } = orderedRaceFixture(
      { [main]: 'hang-late', [backup1]: 'hang-late', [backup2]: 50 },
      { ignoreAbort: [main, backup1] },
    );
    const connecting = connectMediaRelay(item, {
      ...options,
      addresses: { main, backups: [backup1, backup2], ordered: true },
    });
    await clock.advance(3_000);
    assert.deepEqual(started, [main, backup1]);
    await clock.advance(2_999);
    assert.deepEqual(started, [main, backup1]);
    await clock.advance(1);
    assert.deepEqual(started, [main, backup1, backup2]);
    await clock.advance(50);
    assert.equal((await connecting).media_id, `m_${backup2}`);
    assert.deepEqual(aborted, [main, backup1]);
    lateResolvers.get(main)();
    lateResolvers.get(backup1)();
    await settle();
    await settle();
    assert.deepEqual(expired.sort(), [`late_${backup1}`, `late_${main}`].sort());
  }

  // Four streams with concurrency cap of 3: backup 3 waits until an in-flight stream fails, then launches at once.
  {
    const { clock, options, started, aborted } = orderedRaceFixture({
      [main]: 'hang-late',
      [backup1]: 'hang-late',
      [backup2]: 'hang-late',
      [backup3]: 50,
    });
    const statuses = [];
    const connecting = connectMediaRelay(item, {
      ...options,
      timeoutMs: 10_000,
      addresses: { main, backups: [backup1, backup2, backup3], ordered: true },
      onStatus: (status) => statuses.push(status),
    });
    await clock.advance(9_999);
    assert.deepEqual(started, [main, backup1, backup2], '4th stream held by concurrency cap');
    // At t = 10_000, main times out (real timeout failure, not race abort) -> backup 3 launches immediately.
    await clock.advance(1);
    assert.deepEqual(started, [main, backup1, backup2, backup3]);
    await clock.advance(50);
    assert.equal((await connecting).media_id, `m_${backup3}`);
    assert.deepEqual(aborted, [main, backup1, backup2]);
    // Main timed out (real failure), while backup1 and backup2 were aborted by race win.
    const failedEvents = statuses.filter((s) => s.state === 'failed').map((s) => s.url);
    assert.deepEqual(failedEvents, [main]);
  }
});

test('ordered backups: immediate primary failure launches backup 1 without waiting for head-start', async () => {
  const main = 'https://main.example/dead.mp3';
  const backup1 = 'https://backup1.example/dead.mp3';
  const backup2 = 'https://backup2.example/ok.mp3';
  const item = { id: 'radio:ordered-fast-fail', type: 'radio', stream_url: main, stream_kind: 'audio' };
  const { clock, options, started } = orderedRaceFixture({
    [main]: 'fail', [backup1]: 'fail', [backup2]: 20,
  });
  const attempts = [];
  const statuses = [];
  const connecting = connectMediaRelay(item, {
    ...options,
    addresses: { main, backups: [backup1, backup2], ordered: true },
    onAttempt: (url) => attempts.push(url),
    onStatus: (status) => statuses.push(status),
  });
  await clock.advance(1);
  assert.deepEqual(started, [main, backup1], 'backup 1 started immediately on main failure');
  await clock.advance(1);
  assert.deepEqual(started, [main, backup1, backup2], 'backup 2 started immediately on backup 1 failure');
  await clock.advance(20);
  assert.equal((await connecting).media_id, `m_${backup2}`);
  assert.deepEqual(attempts, [main, backup1, backup2]);
  assert.deepEqual(statuses.map((s) => [s.url, s.state]), [
    [main, 'trying'], [main, 'failed'],
    [backup1, 'trying'], [backup1, 'failed'],
    [backup2, 'trying'],
  ]);
  assert.deepEqual(statuses.at(-1)?.failedUrls, [main, backup1]);
});

test('ordered backups: custom headStartMs overrides default and header-only HLS fails over at 3 s by default', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const item = { ...tvItem(), id: 'iptv-org:fixture-staggered' };
  const backup = 'https://good.example/live.m3u8';
  const registered = [];
  const expired = [];
  const connecting = connectMediaRelay(item, {
    addresses: { main: item.stream_url, backups: [backup], ordered: true },
    registerImpl: async ({ stream_url }) => {
      registered.push(stream_url);
      const id = stream_url === backup ? 'backup_fast' : 'empty_slow';
      return { media_id: id, relay_url: '/api/v1/media/' + id + '.m3u8' };
    },
    fetchImpl: async (path) => {
      if (path.includes('empty_slow')) {
        return new Response('#EXTM3U\n#EXT-X-MAP:URI="/api/v1/media/init_segment.mp4"\n', { headers: HLS_HEADERS });
      }
      if (path.endsWith('.m3u8')) {
        return new Response('#EXTM3U\n#EXTINF:4,\n/api/v1/media/backup_segment.ts', { headers: HLS_HEADERS });
      }
      return new Response(new Uint8Array([0x47]));
    },
    expireImpl: async (id) => { expired.push(id); },
  });
  await settle();
  t.mock.timers.tick(BACKUP_STREAM_HEAD_START_MS - 1);
  await settle();
  assert.deepEqual(registered, [item.stream_url]);
  t.mock.timers.tick(1);
  assert.equal((await connecting).media_id, 'backup_fast');
  await settle();
  assert.deepEqual(registered, [item.stream_url, backup]);
  assert.deepEqual(expired, ['empty_slow']);

  // Custom headStartMs override works for ordered backups.
  const main = 'https://main.example/custom.mp3';
  const alt = 'https://alt.example/custom.mp3';
  const fixture = orderedRaceFixture({ [main]: 10_000, [alt]: 10 });
  const customRace = connectMediaRelay({ id: 'radio:custom', type: 'radio', stream_url: main }, {
    ...fixture.options,
    headStartMs: 250,
    addresses: { main, backups: [alt], ordered: true },
  });
  await fixture.clock.advance(249);
  assert.deepEqual(fixture.started, [main]);
  await fixture.clock.advance(11);
  assert.equal((await customRace).media_id, `m_${alt}`);
});

test('createStartWatch supports per-arm BACKUP_START_FAILOVER_MS while keeping START_FAILOVER_MS default', () => {
  assert.equal(BACKUP_START_FAILOVER_MS, 8_000);
  assert.equal(START_FAILOVER_MS, 30_000);
  let clock = 0;
  const timers = new Map();
  let nextId = 0;
  const handoffs = [];
  const watch = createStartWatch({
    onNext: (item, tried, token) => handoffs.push({ id: item.id, tried, token, at: clock }),
    setTimer: (fn, ms) => { nextId += 1; timers.set(nextId, { fn, at: clock + ms }); return nextId; },
    clearTimer: (handle) => timers.delete(handle),
    now: () => clock,
  });
  const advance = (ms) => {
    const end = clock + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      clock = due[1].at;
      due[1].fn();
    }
    clock = end;
  };

  // Per-arm BACKUP_START_FAILOVER_MS hands off at 8 s instead of 30 s.
  watch.arm(1, { id: 'ordered' }, ['https://main.example/a'], BACKUP_START_FAILOVER_MS);
  advance(BACKUP_START_FAILOVER_MS - 1);
  assert.equal(handoffs.length, 0);
  advance(1);
  assert.equal(handoffs.length, 1);
  assert.equal(handoffs[0].at, BACKUP_START_FAILOVER_MS);

  // Default arm (omitted 4th argument) still uses START_FAILOVER_MS (30 s).
  const start2 = clock;
  watch.arm(2, { id: 'listed' }, ['https://main.example/b']);
  advance(BACKUP_START_FAILOVER_MS);
  assert.equal(handoffs.length, 1, 'default watch does not fire at 8 s');
  advance(START_FAILOVER_MS - BACKUP_START_FAILOVER_MS - 1);
  assert.equal(handoffs.length, 1);
  advance(1);
  assert.equal(handoffs.length, 2);
  assert.equal(handoffs[1].at - start2, START_FAILOVER_MS);

  // Playing + movement before 8 s still switches to START_CONFIRM_MS.
  watch.arm(3, { id: 'ordered-moving' }, ['https://main.example/c'], BACKUP_START_FAILOVER_MS);
  advance(BACKUP_START_FAILOVER_MS - 500);
  watch.playing(3);
  watch.moved(3);
  advance(1_000);
  assert.equal(handoffs.length, 2, 'movement lifts the 8 s start timer');
  advance(START_CONFIRM_MS - 1_000 - 1);
  assert.equal(handoffs.length, 2);
  advance(1);
  assert.equal(handoffs.length, 3);
  watch.end();
});
