import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeElement } from './helpers/fake-dom.js';
import { bindPicturePanel } from '../src/lib/picture-panel.js';
import { loadPictureSettings, pictureChannelId, savePictureSettings } from '../src/lib/picture-settings.js';
import { cancelScheduledProfileHandoff, captureProfileStorage } from '../src/lib/profile-transfer.js';
import { PICTURE_STORAGE_KEY } from '../src/lib/profile-storage.js';
import { beginMpvPlayback, releaseMpvPlayback, updateMpvPicture } from '../src/lib/mpv-playback.js';

test('local Picture uses Main on load, previews live, and never saves This video', async t => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  const requests = [];
  const fetch = async (url, options) => {
    if (options?.body) requests.push(JSON.parse(options.body));
    return Response.json({ ok: true, data: { token: 'test', running: true } });
  };
  for (const [key, value] of Object.entries({ localStorage: storage, fetch })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  t.after(cancelScheduledProfileHandoff);
  const item = { source: 'computer', id: 'computer:movie', type: 'video' };
  assert.equal(pictureChannelId({ ...item, type: 'tv' }), '');
  assert.equal(pictureChannelId({ source: 'computer', id: 'private', type: 'tv' }), '');
  savePictureSettings({ main: { brightness: 120, quality: 'best' }, channels: { [item.id]: { hue: 15 } } });
  assert.ok(!values.get(PICTURE_STORAGE_KEY).includes(item.id));
  const nodes = new Map();
  function get(id) {
    if (!nodes.has(id)) nodes.set(id, new FakeElement(id));
    return nodes.get(id);
  }
  const video = get('video');
  video.style.removeProperty = key => { delete video.style[key]; };
  const panel = get('picture-panel');
  panel.ownerDocument = { defaultView: Object.assign(new EventTarget(), { innerWidth: 1200, clearTimeout }) };
  const toggle = newState => {
    for (const type of ['beforetoggle', 'toggle']) panel.dispatchEvent(Object.assign(new Event(type), { newState }));
  };
  panel.hidePopover = () => toggle('closed');
  const slot = get('player-picture-slot');
  slot.toggleAttribute('inert', true);
  const setItem = bindPicturePanel(video, get, { view: assert.fail, setPreference: assert.fail }, updateMpvPicture);
  setItem(item);
  assert.equal(slot.hasAttribute('inert'), false);
  assert.equal(video.style.filter, 'brightness(120%)');
  toggle('open');
  assert.equal(get('picture-quality-row').hidden, true);
  assert.match(get('picture-session-note').textContent, /session/);
  const change = (name, value, event = 'change') => {
    const input = get('picture-' + name);
    input.value = String(value);
    input.dispatchEvent(new Event(event));
  };
  change('contrast', 80, 'input');
  assert.match(video.style.filter, /contrast\(80%\)/);
  change('contrast', 80);
  change('hue', -90);
  change('saturation', 110);
  for (const fit of ['fill', 'zoom-110', 'zoom-125', 'zoom-133']) {
    change('fit', fit);
    assert.ok(video.classList.contains('video-fit-' + fit));
  }
  setItem({ ...item, id: 'dropped:local' });
  assert.equal(video.style.filter, 'brightness(120%)');
  toggle('open');
  change('scope', 'all');
  get('picture-reset').dispatchEvent(new Event('click'));
  assert.equal(loadPictureSettings().main.quality, 'best');
  change('brightness', 130);
  assert.equal(loadPictureSettings().main.brightness, 130);
  assert.ok(!JSON.stringify(captureProfileStorage(storage)).includes('computer:'));
  setItem(item);
  assert.equal(video.style.filter, 'brightness(120%) contrast(80%) saturate(110%) hue-rotate(-90deg)');
  get('app').classList.add('is-mpv');
  get('video-dock').getBoundingClientRect = () => ({ left: 800, right: 1184, top: 320, bottom: 640 });
  panel.getBoundingClientRect = () => ({ left: 720, top: 300, width: 320, bottom: 710 });
  toggle('open');
  assert.equal(panel.style.left, '468px');
  toggle('closed');
  get('video-dock').getBoundingClientRect = () => ({ left: 200, right: 1000, top: 320, bottom: 640 });
  toggle('open');
  assert.equal(panel.style.left, '12px');
  assert.ok(get('video-dock').classList.contains('beside-picture-panel'));
  const expected = { brightness: 120, contrast: 80, saturation: 110, hue: -90, fit: 'zoom-133' };
  try {
    assert.equal(await beginMpvPlayback({ payload: { item_id: 'a'.repeat(24) }, picture: setItem.picture }), 'started');
    assert.deepEqual(requests.find(body => body.item_id).picture, expected);
    change('hue', 45, 'input');
    change('fit', 'whole');
    await new Promise(resolve => setTimeout(resolve, 65));
    assert.deepEqual(requests.at(-1), { action: 'picture', picture: { ...expected, hue: 45, fit: 'whole' } });
    const start = requests.length;
    change('brightness', 160, 'input');
    setItem({ ...item, id: 'computer:next' });
    assert.equal(await beginMpvPlayback({ payload: { item_id: 'b'.repeat(24) }, picture: setItem.picture }), 'started');
    assert.deepEqual(requests[start].picture, { brightness: 130, contrast: 100, saturation: 100, hue: 0, fit: 'whole' });
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(!requests.slice(start).some(body => body.action === 'picture'));
    assert.equal(video.style.filter, 'brightness(130%)');
  } finally {
    await releaseMpvPlayback();
  }
  setItem(null);
  assert.ok(slot.hasAttribute('inert'));
  assert.ok(!get('video-dock').classList.contains('beside-picture-panel'));
  assert.equal(video.style.filter, undefined);
});
