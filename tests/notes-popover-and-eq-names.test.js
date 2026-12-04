import test from 'node:test';
import assert from 'node:assert/strict';
import { uniqueEqPresetName } from '../src/lib/eq-store.js';
import { closeBookNotes, openBookNotes } from '../src/modes/book-notes.js';
import { FakeElement } from './helpers/fake-dom.js';

class NoteNode extends FakeElement {
  append(...nodes) {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }
  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }
  focus() {}
  getBoundingClientRect() { return { left: 10, top: 10, right: 200, bottom: 200 }; }
}

function targeted(type, target, props = {}) {
  const event = new Event(type, { cancelable: true });
  for (const [key, value] of Object.entries({ target, ...props })) {
    Object.defineProperty(event, key, { value });
  }
  return event;
}

test('Audiobook Notes: a drag that starts inside and ends outside does not dismiss', (t) => {
  const store = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new NoteNode('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  t.after(() => { closeBookNotes(); globalThis.localStorage = prev; });

  const notes = openBookNotes({ doc, bookKey: 'book:a', bookTitle: 'A' });
  const { dialog } = notes;
  const textarea = dialog.children[1].children[0];

  const press = (target, clientX) => dialog.dispatchEvent(targeted('pointerdown', target, {
    button: 0, isPrimary: true, clientX, clientY: 20,
  }));
  const click = (clientX) => dialog.dispatchEvent(targeted('click', dialog, { clientX, clientY: 20 }));

  press(textarea, 150);
  click(210);
  assert.equal(dialog.parentElement, doc.body, 'resize drag stays open');

  press(dialog, 100);
  click(210);
  assert.equal(dialog.parentElement, doc.body, 'press on the dialog border stays open');

  press(dialog, 210);
  click(100);
  assert.equal(dialog.parentElement, doc.body, 'outside press released inside stays open');

  press(dialog, 210);
  click(210);
  assert.equal(dialog.parentElement, null, 'outside press and click closes');

  const cancel = targeted('cancel', dialog);
  dialog.dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented, false, 'detached dialog listeners were removed');
  assert.equal(textarea.dispatchEvent(targeted('keydown', textarea, { key: 'Escape' })), true);

  const reopened = openBookNotes({ doc, bookKey: 'book:b' }).dialog;
  assert.equal(reopened.dispatchEvent(targeted('cancel', reopened)), false, 'native Escape cancels');
  assert.equal(reopened.parentElement, null);
  const nativeClose = openBookNotes({ doc, bookKey: 'book:c' }).dialog;
  nativeClose.dispatchEvent(new Event('close'));
  assert.equal(nativeClose.parentElement, null);
});

test('uniqueEqPresetName: trims, de-dupes case-insensitively, numbers sequentially', () => {
  assert.equal(uniqueEqPresetName('  Rock  ', []), 'Rock (2)');
  assert.equal(uniqueEqPresetName('  \t ', []), '');
  assert.equal(uniqueEqPresetName('voice boost', ['Voice   Boost']), 'voice boost (2)');
  const long = 'A'.repeat(80);
  const suffix = 'A'.repeat(76);
  assert.equal(uniqueEqPresetName(long, [long, suffix + ' (2)']), suffix + ' (3)');
  assert.equal(uniqueEqPresetName('A'.repeat(79) + '\u{1f3b5}'), 'A'.repeat(79));
  assert.equal(uniqueEqPresetName('audiobook', ['Bass']), 'audiobook');
  assert.equal(uniqueEqPresetName('audiobook', ['audiobook']), 'audiobook (2)');
  assert.equal(uniqueEqPresetName('Audiobook', ['audiobook']), 'Audiobook (2)');
  assert.equal(uniqueEqPresetName(' audiobook ', ['audiobook', 'audiobook (2)']), 'audiobook (3)');
  assert.equal(uniqueEqPresetName('audiobook (2)', ['audiobook', 'audiobook (2)']), 'audiobook (3)');
  assert.equal(uniqueEqPresetName('audiobook', ['audiobook', 'audiobook (3)']), 'audiobook (2)');
});
