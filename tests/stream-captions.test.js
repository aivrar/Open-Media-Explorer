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
      target.dispatchEvent(new Event('addtrack'));
      return track;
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
