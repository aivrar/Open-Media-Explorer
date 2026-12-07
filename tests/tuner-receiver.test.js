import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { receiverLine } from '../src/modes/tuner-receiver.js';
import { createTunerListHarness, tunerFunction } from './helpers/tuner-list-harness.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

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

test('tuner transport lives in the primary control bar beside View and the playback strip hides when empty', async () => {
  const { context } = createTunerListHarness();
  const root = context.buildShell();
  const { ui } = context;
  const controls = root.children.find((node) => node.className === 'tuner-controls');
  assert.ok(controls);
  const tools = controls.children.find((node) => node.className === 'tuner-tools');
  assert.ok(tools);
  assert.equal(tools.children[0], ui.transport, 'transport group sits in .tuner-tools');
  assert.equal(tools.children[1], ui.viewButton, 'View overflow button sits right beside transport');
  assert.deepEqual(ui.transport.children, [ui.shuffleToggle, ui.prevBtn, ui.nextBtn, ui.openBrowserBtn]);
  assert.deepEqual(ui.playback.children, [ui.receiverStatus, ui.receiverText],
    '.tuner-playback only houses receiver status and receiver text');
  assert.equal(ui.receiverText.hidden, true);
  assert.equal(ui.receiverStatus.hidden, true);
  assert.equal(ui.playback.hidden, true, '.tuner-playback starts hidden when no receiver text or status is shown');

  let playbackStatus = 'Playing';
  const playbackCtx = {
    ui,
    state: { stations: [item], index: 0 },
    getState: () => ({ currentItem: item }),
    activeBrowserStop: () => false,
    getBrowserState: () => ({}),
    tunerPlaybackStatus: () => playbackStatus,
    getNowPlaying: () => ({ itemId: item.id, title: 'Song' }),
    getComputerPlayMessage: () => '',
    showComputerPlayMessage: () => false,
    receiverLine,
  };
  runInNewContext(`${tunerFunction('showSelectionMessage')}\n${tunerFunction('syncPlaybackLine')}`, playbackCtx);

  playbackCtx.syncPlaybackLine();
  assert.equal(ui.receiverText.hidden, true);
  assert.equal(ui.receiverStatus.hidden, true);
  assert.equal(ui.playback.hidden, true, 'normal live playback keeps .tuner-playback completely hidden');

  playbackStatus = 'Loading...';
  playbackCtx.syncPlaybackLine();
  assert.equal(ui.receiverStatus.hidden, false);
  assert.equal(ui.playback.hidden, false, 'loading status reveals .tuner-playback');

  playbackStatus = 'Playing';
  playbackCtx.syncPlaybackLine();
  assert.equal(ui.playback.hidden, true, 'returning to normal live playback hides .tuner-playback again');

  playbackCtx.showSelectionMessage('Folder unavailable');
  assert.equal(ui.receiverText.hidden, false);
  assert.equal(ui.playback.hidden, false, 'transient selection message reveals .tuner-playback');

  const css = (await read('src/styles/tuner.css')).replace(/\r\n/g, '\n');
  assert.match(css, /\.tuner-playback\[hidden\],\n\.tuner-playback:not\(:has\(> \.tuner-receiver-text:not\(\[hidden\]\), > \.tuner-receiver-status:not\(\[hidden\]\)\)\) \{\n  display: none;\n\}/);
  assert.doesNotMatch(css, /\.tuner-playback:not\(:has\([^)]*\.tuner-transport/);
  const transportToggle = css.match(/\n\.tuner-transport \.tuner-toggle \{([^}]*)\}/)[1];
  assert.match(transportToggle, /width: var\(--tuner-control-height\);/);
  assert.match(transportToggle, /height: var\(--tuner-control-height\);/);
  assert.match(transportToggle, /border: 1px solid var\(--border\);/);
  assert.doesNotMatch(transportToggle, /color: #d3dce2/);
  ui.stationList.destroy();
});
