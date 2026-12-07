import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreamCaptions, dedupeTrackCues, describeCaptionTracks } from '../src/lib/stream-captions.js';

function makeTrack({ kind = 'subtitles', label = 'English', language = 'en', mode = 'disabled', id = '' } = {}) {
  return { kind, label, language, mode, id };
}

function makeVideo(initial = []) {
  const list = [...initial];
  const target = new EventTarget();
  const textTracks = new Proxy(list, {
    get(arr, prop) {
      if (prop === 'addEventListener') return target.addEventListener.bind(target);
      if (prop === 'removeEventListener') return target.removeEventListener.bind(target);
      if (prop === 'dispatchEvent') return target.dispatchEvent.bind(target);
      return Reflect.get(arr, prop);
    },
  });
  return {
    textTracks,
    addTrack(track) {
      list.push(track);
      const evt = new Event('addtrack');
      evt.track = track;
      target.dispatchEvent(evt);
      return track;
    },
    fireAddTrack(track) {
      const evt = new Event('addtrack');
      evt.track = track;
      target.dispatchEvent(evt);
    },
    fireChange() {
      target.dispatchEvent(new Event('change'));
    },
  };
}

test('stream captions deduplicates simultaneous CEA-608 and WebVTT showing tracks', () => {
  const cc = makeTrack({ kind: 'captions', label: 'English', language: 'en', mode: 'showing' });
  const vtt = makeTrack({ kind: 'subtitles', label: 'English', language: 'en', mode: 'showing' });
  const video = makeVideo([cc, vtt]);
  let choices = [];
  let selected = '';
  const captions = createStreamCaptions(video, {
    onChoices: (next) => { choices = next; },
    onSelect: (next) => { selected = next; },
  });
  const hls = { subtitleTracks: [{ name: 'English', lang: 'en' }], subtitleTrack: 0, subtitleDisplay: true };

  captions.attach({ hls });

  assert.equal(vtt.mode, 'showing', 'prefers WebVTT subtitles track');
  assert.equal(cc.mode, 'disabled', 'disables duplicate closed-captions track');
  assert.deepEqual(choices.map((c) => c.label), ['Off', 'English (CC)', 'English']);
  assert.equal(selected, choices[2].value);
  assert.equal(hls.subtitleDisplay, true);
  assert.equal(hls.subtitleTrack, 0);
});

test('stream captions can switch Off, switch to CC, and stay Off when late tracks arrive', () => {
  const cc = makeTrack({ kind: 'captions', label: 'English', language: 'en', mode: 'showing' });
  const vtt = makeTrack({ kind: 'subtitles', label: 'English', language: 'en', mode: 'showing' });
  const video = makeVideo([cc, vtt]);
  let choices = [];
  let selected = '';
  const captions = createStreamCaptions(video, {
    onChoices: (next) => { choices = next; },
    onSelect: (next) => { selected = next; },
  });
  const hls = { subtitleTracks: [{ name: 'English', lang: 'en' }], subtitleTrack: 0, subtitleDisplay: true };

  captions.attach({ hls });
  captions.select('');

  assert.equal(selected, '');
  assert.equal(cc.mode, 'disabled');
  assert.equal(vtt.mode, 'disabled');
  assert.equal(hls.subtitleDisplay, false);
  assert.equal(hls.subtitleTrack, -1);

  // Late track added while Off stays disabled.
  const late = video.addTrack(makeTrack({ kind: 'subtitles', label: 'Spanish', language: 'es', mode: 'showing' }));
  assert.equal(late.mode, 'disabled');
  assert.equal(selected, '');

  // Switching to CC turns HLS WebVTT off so captions never double up.
  const ccChoice = choices.find((c) => c.label === 'English (CC)');
  captions.select(ccChoice.value);
  assert.equal(cc.mode, 'showing');
  assert.equal(vtt.mode, 'disabled');
  assert.equal(hls.subtitleDisplay, false);
  assert.equal(hls.subtitleTrack, -1);

  // Toggle via C key switches Off and back to last chosen track.
  assert.equal(captions.toggle(), true);
  assert.equal(selected, '');
  assert.equal(cc.mode, 'disabled');
  assert.equal(captions.toggle(), true);
  assert.equal(selected, ccChoice.value);
  assert.equal(cc.mode, 'showing');

  captions.reset();
  assert.deepEqual(choices, []);
});

test('native video CC toggle never leaves two caption tracks showing', () => {
  const cc = makeTrack({ kind: 'captions', label: 'English', language: 'en', mode: 'disabled' });
  const vtt = makeTrack({ kind: 'subtitles', label: 'English', language: 'en', mode: 'showing' });
  const video = makeVideo([cc, vtt]);
  let selected = '';
  const captions = createStreamCaptions(video, {
    onSelect: (next) => { selected = next; },
  });
  captions.attach();
  assert.equal(vtt.mode, 'showing');

  // Simulate user enabling CC in native controls while VTT is still showing.
  cc.mode = 'showing';
  video.fireChange();
  assert.equal(cc.mode, 'showing');
  assert.equal(vtt.mode, 'disabled');
  assert.ok(selected.includes(':captions:'));
});

test('describeCaptionTracks ignores non-caption kinds and labels unnamed tracks cleanly', () => {
  const described = describeCaptionTracks([
    makeTrack({ kind: 'captions', label: '', language: '' }),
    makeTrack({ kind: 'subtitles', label: '', language: 'fr' }),
  ]);
  assert.deepEqual(described.map((entry) => entry.label), ['Captions 1', 'French']);
});

test('dedupeTrackCues removes duplicate CEA-608 + WebVTT cues merged into one TextTrack', () => {
  const cues = [
    { text: 'as you can see.', line: 'auto', startTime: 41.2742, endTime: 41.8742 },
    { text: 'as you can see.', line: 15, startTime: 41.2746, endTime: 41.8752 },
    { text: 'next line', line: 'auto', startTime: 42.0, endTime: 43.0 },
  ];
  const target = new EventTarget();
  const track = Object.assign(target, {
    kind: 'subtitles',
    label: 'English',
    language: 'eng',
    mode: 'showing',
    id: '',
    cues,
    removeCue(cue) {
      const idx = cues.indexOf(cue);
      if (idx >= 0) cues.splice(idx, 1);
    },
  });
  const video = makeVideo([track]);
  const captions = createStreamCaptions(video);
  captions.attach();
  assert.equal(cues.length, 2);
  assert.equal(cues[0].line, 'auto');
  assert.equal(cues[1].text, 'next line');

  // Later duplicate cues arriving on cuechange are also deduplicated.
  cues.push({ text: 'later line', line: 15, startTime: 50.0, endTime: 51.0 });
  cues.push({ text: 'later line', line: 'auto', startTime: 50.01, endTime: 51.01 });
  track.dispatchEvent(new Event('cuechange'));
  assert.equal(cues.filter((c) => c.text === 'later line').length, 1);
  assert.equal(cues.find((c) => c.text === 'later line').line, 'auto');

  // Distinct non-overlapping cues with the same text stay intact.
  cues.push({ text: 'later line', line: 'auto', startTime: 60.0, endTime: 61.0 });
  assert.equal(dedupeTrackCues(track), 0);
  assert.equal(cues.filter((c) => c.text === 'later line').length, 2);
  captions.reset();
});

test('selecting an HLS VOD subtitle sets subtitleDisplay before subtitleTrack and guards re-entrant sync', () => {
  const vtt = makeTrack({ kind: 'subtitles', label: 'English', language: 'en', mode: 'disabled' });
  const video = makeVideo([vtt]);
  let choices = [];
  let selected = '';
  const captions = createStreamCaptions(video, {
    onChoices: (next) => { choices = next; },
    onSelect: (next) => { selected = next; },
  });

  const ops = [];
  let displayValue = false;
  let trackValue = -1;
  const hls = {
    subtitleTracks: [{ name: 'English', lang: 'eng' }],
    get subtitleDisplay() { return displayValue; },
    set subtitleDisplay(next) {
      displayValue = next;
      ops.push(`display:${next}`);
    },
    get subtitleTrack() { return trackValue; },
    set subtitleTrack(next) {
      trackValue = next;
      ops.push(`track:${next}:display=${displayValue}`);
      // Simulate hls.js synchronously setting mode and emitting SUBTITLE_TRACK_SWITCH -> sync().
      vtt.mode = displayValue ? 'showing' : 'hidden';
      captions.sync();
      video.fireChange();
    },
  };

  captions.attach({ hls });
  assert.deepEqual(choices.map((c) => c.label), ['Off', 'English']);
  assert.equal(selected, '');

  captions.select(choices[1].value);
  assert.equal(selected, choices[1].value);
  assert.equal(vtt.mode, 'showing');
  assert.equal(hls.subtitleDisplay, true);
  assert.equal(hls.subtitleTrack, 0);
  assert.deepEqual(ops, ['display:true', 'track:0:display=true']);
});

test('describeCaptionTracks matches HLS subtitle tracks across ISO language codes, labels, SDH characteristics, and single-track fallback', () => {
  // 1. ISO 639-2 / regional tag mismatches (en vs eng, en-US vs en).
  const byIso = describeCaptionTracks(
    [
      makeTrack({ kind: 'subtitles', label: 'English', language: 'en-US' }),
      makeTrack({ kind: 'subtitles', label: 'Spanish', language: 'es' }),
    ],
    [
      { name: 'English', lang: 'eng' },
      { name: 'es', lang: 'spa' },
    ],
  );
  assert.equal(byIso[0].hlsIndex, 0);
  assert.equal(byIso[1].hlsIndex, 1);

  // 2. SDH WebVTT track created with kind="captions" due to HLS CHARACTERISTICS.
  const sdhChars = 'public.accessibility.transcribes-spoken-dialog,public.accessibility.describes-music-and-sound';
  const sdhTrack = makeTrack({ kind: 'captions', label: 'English', language: 'en' });
  const cea608Track = Object.assign(makeTrack({ kind: 'captions', label: 'English', language: 'en' }), { textTrack1: true });
  const bySdh = describeCaptionTracks(
    [cea608Track, sdhTrack],
    [{ name: 'English', lang: 'en', characteristics: sdhChars }],
  );
  assert.equal(bySdh[0].hlsIndex, -1, 'CEA-608 track is never bound to WebVTT index');
  assert.equal(bySdh[1].hlsIndex, 0, 'SDH WebVTT captions track binds to its HLS subtitle track');

  // 3. Single subtitle TextTrack paired with single HLS subtitle track even with generic labels.
  const single = describeCaptionTracks(
    [makeTrack({ kind: 'subtitles', label: 'Closed Captions', language: '' })],
    [{ name: 'sub0', lang: 'und' }],
  );
  assert.equal(single[0].hlsIndex, 0);
});

test('stale TextTracks from a prior stream stay hidden on a subtitle-free VOD stream and revive when reused', () => {
  const prevTrack = makeTrack({ kind: 'subtitles', label: 'English', language: 'en', mode: 'showing' });
  const video = makeVideo([prevTrack]);
  let choices = [];
  const captions = createStreamCaptions(video, {
    onChoices: (next) => { choices = next; },
  });

  // Stream 1 has English WebVTT subtitles.
  captions.attach({ hls: { subtitleTracks: [{ name: 'English', lang: 'en' }], subtitleTrack: 0, subtitleDisplay: true } });
  assert.deepEqual(choices.map((c) => c.label), ['Off', 'English']);

  // Stream 1 ends; prevTrack stays on the reused <video> element.
  captions.reset();
  assert.equal(prevTrack.mode, 'disabled');
  assert.deepEqual(choices, []);

  // Stream 2 is a VOD movie with NO subtitles: ghost English track must NOT appear.
  captions.attach({ hls: { subtitleTracks: [], subtitleTrack: -1, subtitleDisplay: false } });
  assert.deepEqual(choices, []);
  assert.equal(captions.hasTracks(), false);

  // Stream 3 actually carries English WebVTT subtitles and reuses prevTrack: it revives cleanly.
  captions.reset();
  captions.attach({ hls: { subtitleTracks: [{ name: 'English', lang: 'eng' }], subtitleTrack: -1, subtitleDisplay: false } });
  assert.deepEqual(choices.map((c) => c.label), ['Off', 'English']);
  assert.equal(captions.hasTracks(), true);
});
