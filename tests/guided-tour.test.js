import { readSettingsSourceSync } from './helpers/read-module-group.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getEventListeners } from 'node:events';
import { guidedTourSteps, bindTourReplay, hasSavedProfile, maybeStartGuidedTour, openGuidedTour } from '../src/lib/guided-tour.js';
import { getState, initState, normalizeSettings, saveSettings, STORAGE_KEYS } from '../src/lib/state.js';
import { FakeElement } from './helpers/fake-dom.js';

function setup(t) {
  const win = Object.assign(new EventTarget(), {
    innerWidth: 1000, innerHeight: 700, getComputedStyle: () => ({ visibility: 'visible' }),
  });
  const doc = { defaultView: win, getElementById: () => null };
  class Element extends FakeElement {
    append(...children) {
      for (const child of children) child.parentNode = this;
      this.children.push(...children);
    }
    focus() { doc.activeElement = this; }
    showModal() { this.setAttribute('open', ''); }
    close() { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); }
    remove() {
      if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
      super.remove();
    }
    click() { this.dispatchEvent(new Event('click')); }
  }
  doc.createElement = tag => new Element('', tag);
  doc.body = new Element();
  const opener = new Element();
  opener.isConnected = true;
  opener.focus();
  const target = new Element();
  target.getBoundingClientRect = () => ({ left: 10, top: 5, right: 210, bottom: 40, width: 200, height: 35 });
  doc.querySelector = selector => selector.includes('#modes-nav') ? target : null;
  const saves = [];
  const open = () => openGuidedTour({ doc, save: patch => saves.push(patch) });
  const tour = open();
  t.after(tour.destroy);
  const dialog = doc.body.children[0];
  const [spot, panel] = dialog.children;
  const [progress, title] = panel.children[0].children;
  const [skip, back, next] = panel.children[1].children;
  const key = (key, shiftKey = false) => win.dispatchEvent(Object.assign(
    new Event('keydown', { cancelable: true }), { key, shiftKey },
  ));
  return { doc, win, tour, open, dialog, key, progress, title, skip, back, next, saves, opener, spot, target };
}

test('fresh profiles auto-launch once, upgrades and invalid storage stay quiet', t => {
  const storage = new Map();
  const previous = globalThis.localStorage;
  t.after(() => { globalThis.localStorage = previous; });
  globalThis.localStorage = { getItem: key => storage.get(key) ?? null };
  const open = t.mock.fn();
  assert.equal(normalizeSettings({ guidedTourSeen: 'true' }).guidedTourSeen, false);
  maybeStartGuidedTour(hasSavedProfile(), normalizeSettings({}), open);
  maybeStartGuidedTour(false, normalizeSettings({ guidedTourSeen: true }), open);
  for (const key of [STORAGE_KEYS.settings, STORAGE_KEYS.favorites]) {
    for (const value of ['{}', '']) {
      storage.clear();
      storage.set(key, value);
      maybeStartGuidedTour(hasSavedProfile(), normalizeSettings({}), open);
    }
  }
  globalThis.localStorage.getItem = () => { throw new Error('blocked'); };
  assert.equal(hasSavedProfile(), true);
  assert.equal(open.mock.callCount(), 1);
});

test('an empty profile stays fresh through initialization and both preferences survive a restart', async t => {
  const saved = new Map();
  const previous = globalThis.localStorage;
  t.after(() => { globalThis.localStorage = previous; });
  globalThis.localStorage = {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key),
  };
  await initState();
  assert.equal(hasSavedProfile(), false);
  saveSettings({ guidedTourSeen: true, nowPlayingSongArt: false });
  assert.equal(hasSavedProfile(), true);
  assert.equal(JSON.parse(saved.get(STORAGE_KEYS.settings)).guidedTourSeen, true);
  await initState();
  assert.equal(getState().settings.guidedTourSeen, true);
  assert.equal(getState().settings.nowPlayingSongArt, false);
});

test('modal is unique, follows visible targets, cycles focus and handles Escape once', t => {
  const h = setup(t);
  assert.equal(h.open(), h.tour);
  assert.equal(h.doc.body.children.length, 1);
  assert.ok(h.dialog.hasAttribute('open'));
  assert.match(h.title.textContent, /Welcome/);
  assert.equal(h.doc.activeElement, h.next);
  assert.ok(h.back.disabled && h.spot.hidden);
  h.key('Tab');
  assert.equal(h.doc.activeElement, h.skip);
  h.key('Tab', true);
  assert.equal(h.doc.activeElement, h.next);
  h.dialog.focus();
  h.key('Tab', true);
  assert.equal(h.doc.activeElement, h.next);
  h.dialog.focus();
  h.key('Tab');
  assert.equal(h.doc.activeElement, h.skip);
  h.key('ArrowRight');
  assert.equal(h.progress.textContent, 'Step 2 of 7');
  assert.equal(h.spot.hidden, false);
  h.target.hidden = true;
  h.win.dispatchEvent(new Event('resize'));
  assert.ok(h.spot.hidden);
  h.next.click();
  h.back.click();
  h.key('ArrowLeft');
  assert.equal(h.progress.textContent, 'Step 1 of 7');
  h.key('Escape');
  h.key('ArrowRight');
  h.key('Escape');
  assert.equal(h.progress.textContent, 'Step 1 of 7');
  assert.equal(h.doc.activeElement, h.opener);
  assert.ok(h.dialog.removed);
  assert.deepEqual(h.saves, [{ guidedTourSeen: true }]);
});

test('native close and cancel persist once per replay and remove global listeners and DOM', t => {
  const h = setup(t);
  h.dialog.close();
  for (let i = 0; i < 3; i++) {
    assert.equal(h.doc.body.children.length, 0);
    for (const name of ['keydown', 'resize', 'scroll']) assert.equal(getEventListeners(h.win, name).length, 0);
    h.open();
    const [dialog] = h.doc.body.children;
    assert.ok(dialog.hasAttribute('open'));
    assert.equal(getEventListeners(h.win, 'keydown').length, 1);
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    assert.equal(cancel.defaultPrevented, true);
    assert.equal(h.doc.activeElement, h.opener);
  }
  assert.equal(h.doc.body.children.length, 0);
  assert.deepEqual(h.saves, Array.from({ length: 4 }, () => ({ guidedTourSeen: true })));
});

test('failure to present the native dialog removes it and leaves replay available', t => {
  const h = setup(t);
  const create = h.doc.createElement;
  h.tour.destroy();
  h.doc.createElement = tag => Object.assign(create(tag), { showModal() { throw new Error('unavailable'); } });
  assert.equal(h.open(), null);
  assert.equal(h.doc.body.children.length, 0);
  assert.deepEqual(h.saves, []);
  h.doc.createElement = create;
  t.after(h.open().destroy);
  assert.equal(h.doc.body.children.length, 1);
});

for (const action of ['Skip', 'Done', 'destroy']) {
  test(action + ' closes and only user completion persists', t => {
    const h = setup(t);
    if (action === 'Skip') h.skip.click();
    if (action === 'Done') {
      for (let i = 0; i < 6; i++) h.key('ArrowRight');
      assert.equal(h.next.textContent, 'Done');
      h.next.click();
    }
    h.tour.destroy();
    assert.equal(h.doc.activeElement, h.opener);
    assert.deepEqual(h.saves, action === 'destroy' ? [] : [{ guidedTourSeen: true }]);
  });
}

test('tour targets only visible neighbors and names the search modes in custom order', () => {
  for (const tabs of [['library', 'now-playing'], ['radio', 'tv', 'tuner'], ['music', 'about', 'movies'], ['about']]) {
    const steps = guidedTourSteps({ uiLayout: { customized: true, tabs } });
    const tips = steps.slice(2, -2);
    for (const tip of tips) {
      const positions = tip.targets.map(target => tabs.indexOf(target.match(/data-mode="([^"]+)"/)[1]));
      assert.ok(positions.every((n, i) => n >= 0 && (!i || n === positions[i - 1] + 1)));
    }
    assert.doesNotMatch(steps.at(-1).text, /Space/);
    assert.equal(steps.at(-1).text.includes('press /'), tabs.length > 1);
    assert.equal(steps[1].text.includes('Library'), tabs.includes('library'));
  }
});

test('Settings closes before replay, and About can replay directly', () => {
  const calls = [];
  for (const fromSettings of [true, false]) {
    const trigger = new EventTarget();
    bindTourReplay({ querySelector: () => trigger }, fromSettings ? () => calls.push('close') : null, () => calls.push('open'));
    trigger.dispatchEvent(new Event('click'));
  }
  assert.deepEqual(calls, ['close', 'open', 'open']);
});

test('tour is ASCII and has motion and high-contrast rules', () => {
  const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
  const css = read('styles/guided-tour.css');
  assert.doesNotMatch(read('lib/guided-tour.js') + css, /[^\x00-\x7f]/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /forced-colors/);
  const main = read('main.js');
  assert.match(main, /hasSavedProfile\(\);[\s\S]*await initState\(\);[\s\S]*maybeStartGuidedTour\(hadSavedProfile/);
  for (const source of [readSettingsSourceSync(), read('modes/about.js')]) assert.match(source, /data-act="guided-tour"/);
});
