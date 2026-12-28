/** Lightweight DOM and media doubles for deterministic player unit tests. */

// For event delegation in the card and folder DOM doubles.
export function closestTagOrClass(selectors) {
  const parts = selectors.split(',').map(s => s.trim());
  for (let node = this; node; node = node.parentElement || node.parentNode) {
    if (parts.some(s => s.startsWith('.')
      ? node.className?.split(/\s+/).includes(s.slice(1)) || node.classList?.contains(s.slice(1))
      : node.tagName === s.toUpperCase())) return node;
  }
  return null;
}

export class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...names) { names.forEach((name) => this.values.add(name)); }
  remove(...names) { names.forEach((name) => this.values.delete(name)); }
  contains(name) { return this.values.has(name); }
  toggle(name, force) {
    const next = force === undefined ? !this.values.has(name) : Boolean(force);
    if (next) this.values.add(name); else this.values.delete(name);
    return next;
  }
}

export class FakeElement extends EventTarget {
  constructor(id = '', tagName = 'div') {
    super();
    this.id = id;
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.disabled = false;
    this.value = '';
    this.textContent = '';
    this.title = '';
    this.style = {};
    this.dataset = {};
    this.classList = new FakeClassList();
    this.children = [];
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, force) {
    const next = force === undefined ? !this.hasAttribute(name) : Boolean(force);
    if (next) this.setAttribute(name, ''); else this.removeAttribute(name);
    return next;
  }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(value) { this.toggleAttribute('hidden', Boolean(value)); }
  appendChild(child) { this.children.push(child); return child; }
  remove() { this.removed = true; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}

export class FakeMediaElement extends FakeElement {
  constructor(id, tagName = 'audio') {
    super(id, tagName);
    this.paused = true;
    this.ended = false;
    this.currentTime = 0;
    this.duration = Number.NaN;
    this.volume = 1;
    this.muted = false;
    this.src = '';
    this.currentSrc = '';
    this.playError = null;
    this.autoEvents = true;
  }

  async play() {
    if (this.playError) throw this.playError;
    this.paused = false;
    this.ended = false;
    if (this.autoEvents) {
      this.dispatchEvent(new Event('play'));
      this.dispatchEvent(new Event('playing'));
    }
  }

  pause() {
    const changed = !this.paused;
    this.paused = true;
    if (changed && this.autoEvents) this.dispatchEvent(new Event('pause'));
  }

  load() {
    this.currentSrc = this.src;
    if (this.autoEvents) this.dispatchEvent(new Event('emptied'));
  }

  removeAttribute(name) {
    super.removeAttribute(name);
    if (name === 'src') {
      this.src = '';
      this.currentSrc = '';
    }
  }

  canPlayType() { return ''; }
  emit(type) { this.dispatchEvent(new Event(type)); }
}

export function createFakeDocument(elements = []) {
  const byId = new Map(elements.map((element) => [element.id, element]));
  const documentElement = new FakeElement('document-element', 'html');
  const body = new FakeElement('body', 'body');
  return {
    documentElement,
    body,
    getElementById: (id) => byId.get(id) ?? null,
    createElement: (tagName) => new FakeElement('', tagName),
    addEventListener() {},
    removeEventListener() {},
    register(element) { byId.set(element.id, element); return element; },
  };
}

export function createPlayerDom() {
  const ids = [
    'app', 'player-bar', 'player-title', 'player-source', 'player-art',
    'player-play', 'icon-play', 'icon-pause', 'player-stop', 'player-seek',
    'player-time', 'player-dur', 'player-volume', 'player-mute',
    'player-volume-control', 'player-volume-down', 'player-volume-up', 'player-volume-readout',
    'player-next-broken', 'player-fav',
    'player-capture', 'player-capture-label', 'player-capture-secondary',
    'player-capture-status', 'player-capture-status-text', 'player-capture-progress',
    'player-capture-progress-bar', 'player-capture-announcement', 'player-capture-hint',
    'player-eq', 'player-eq-state',
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, new FakeElement(id)]));
  elements['audio-el'] = new FakeMediaElement('audio-el', 'audio');
  elements['computer-audio-el'] = new FakeMediaElement('computer-audio-el', 'audio');
  elements['video-el'] = new FakeMediaElement('video-el', 'video');
  elements['icon-pause'].hidden = true;
  elements['player-seek'].disabled = true;
  return { elements, document: createFakeDocument(Object.values(elements)) };
}

class MediaElement extends FakeElement {
  closest = closestTagOrClass;
  clientWidth = 1024;
  clientHeight = 520;
  scrollTop = 0;
  scrollLeft = 0;
  style = { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } };
  get className() { return [...this.classList.values].join(' '); }
  set className(value) { this.classList.values = new Set(value.split(/\s+/)); }
  get textContent() { return this.text + this.children.map(el => el.textContent).join(''); }
  set textContent(value) { this.text = value; this.children?.splice(0); }
  get isConnected() { return this.ownerDocument.body?.contains(this); }
  get parentNode() { return this.parentElement; }
  appendChild(child) { return this.insertBefore(child, null); }
  append(...children) { for (const child of children) this.appendChild(child); }
  insertBefore(child, next) {
    child.remove();
    child.parentElement = this;
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child);
    return child;
  }
  replaceChildren(...children) {
    for (const child of [...this.children]) child.remove();
    this.append(...children);
  }
  remove() {
    const siblings = this.parentElement?.children;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(el) { return el === this || this.children.some(child => child.contains(el)); }
  focus() {
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement = this;
    this.dispatchEvent(new Event('focus'));
  }
  querySelectorAll(selector) {
    return this.children.flatMap(el => [
      ...(el.closest(selector) === el ? [el] : []), ...el.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

/** A connected tree for media surfaces, including focus and scroll positions. */
export function createMediaDom(t) {
  const previous = globalThis.localStorage;
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  t.after(() => { globalThis.localStorage = previous; });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  doc.createElement = tag => Object.assign(new MediaElement('', tag), { ownerDocument: doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.body = doc.createElement('body');
  doc.documentElement = doc.createElement('html');
  doc.documentElement.append(doc.body);
  doc.querySelector = selector => doc.body.querySelector(selector);
  doc.getElementById = () => null;
  const win = doc.defaultView = Object.assign(new EventTarget(), {
    document: doc, innerWidth: 1280, innerHeight: 800,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    getComputedStyle: () => ({}),
  });
  const host = doc.createElement('main');
  doc.body.append(host);
  const one = selector => host.querySelector(selector);
  const all = selector => host.querySelectorAll(selector);
  const button = name => all('button').find(el => el.textContent === name);
  return { doc, win, host, one, all, button, storage };
}
