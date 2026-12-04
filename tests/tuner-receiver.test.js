import test from 'node:test';
import assert from 'node:assert/strict';
import { receiverLine } from '../src/modes/tuner-receiver.js';

const item = { id: 'a', title: 'Pulse87', delivery: 'live' };

test('a live station already in the player bar hides the strip text', () => {
  for (const status of ['Playing', 'Paused', 'Stopped']) {
    const line = receiverLine({ currentItem: item, program: 'Orphans - Coldplay', status });
    assert.deepEqual(line, { statusText: '', stationText: '', detailText: '' });
  }
});

test('a playback problem shows alone, without the station or the song', () => {
  const line = receiverLine({ currentItem: item, program: 'Song', status: 'Stream offline' });
  assert.equal(line.stationText, '');
  assert.equal(line.detailText, 'Stream offline');
  assert.equal(line.statusText, '');
});

test('connecting and loading states are shown', () => {
  const line = receiverLine({ currentItem: item, status: 'Loading...' });
  assert.equal(line.statusText, 'Loading...');
  assert.equal(line.stationText, '');
  assert.equal(receiverLine({ status: 'Loading...' }).statusText, 'Loading...');
});

test('a computer playback message is shown', () => {
  const line = receiverLine({ currentItem: item, message: 'Track 2 skipped', status: 'Playing' });
  assert.equal(line.detailText, 'Track 2 skipped');
  assert.equal(line.stationText, '');
});

test('idle with a selected stop names it', () => {
  const line = receiverLine({ selected: { title: 'Pulse87' }, status: 'Stopped' });
  assert.equal(line.stationText, 'Pulse87');
  assert.equal(line.statusText, 'Stopped');
});

test('idle with nothing selected hides the strip text', () => {
  assert.deepEqual(receiverLine({ status: 'Stopped' }), { statusText: '', stationText: '', detailText: '' });
});

test('the web band shows the page and its media title', () => {
  const line = receiverLine({ web: { title: 'Site', media_title: 'Clip' }, status: 'Playing' });
  assert.equal(line.stationText, 'Site');
  assert.equal(line.detailText, 'Clip');
});

test('a local file keeps its title and playback status', () => {
  const line = receiverLine({ currentItem: { title: 'Book' }, status: 'Playing' });
  assert.deepEqual(line, { statusText: 'Playing', stationText: 'Book', detailText: '' });
});
