// A slim vertical A-Z index beside a long alphabetical Computer list
// (Discussion #8). Click or drag along it to jump; it follows normal
// scrolling and the keyboard. The list itself does the jumping
// (scrollToIndex), so a jump is an ordinary scroll: tab-switch and
// panel scroll memory see it like any other.

// The views sort with this collator (computer-catalog.js), so a letter here
// groups exactly the names the list puts together.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export const ALPHA_LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
// Shorter lists scroll quickly enough on their own.
export const ALPHA_MIN_ITEMS = 24;
// Width of the slot beside the list's scrollbar (computer.css --computer-alpha-w).
export const ALPHA_INDEX_WIDTH = 24;
// Below this height per letter every other letter turns into a dot.
const COMPACT_LETTER_HEIGHT = 13;
// Below this the index would be unreadable, so it steps aside.
const MIN_HEIGHT = 120;
const LETTER_COUNT = ALPHA_LETTERS.length;
const foldedFirst = new Map();

/**
 * The index position (0 for '#', 1-26 for A-Z) of a name, from the first
 * character of the exact string the view sorts by. ASCII letters are
 * themselves. Digits, symbols and anything the shared collator orders
 * before A are '#'. Every other character takes the last A-Z letter it
 * sorts with or after (an accent, a ligature, a sharp s, a stroked letter).
 * A character that sorts at or after Z, including another script, stays on
 * Z, so a bucket never moves backwards through the sorted list.
 */
export function alphaBucket(text) {
  const value = String(text ?? '');
  const code = value.charCodeAt(0);
  if (code >= 65 && code <= 90) return code - 64;
  if (code >= 97 && code <= 122) return code - 96;
  if (!value || code < 128) return 0;
  const first = String.fromCodePoint(value.codePointAt(0));
  let bucket = foldedFirst.get(first);
  if (bucket != null) return bucket;
  // Last letter this character sorts with or after. Equality misses
  // expansions (sharp s, the fi ligature) and letters that only share a
  // base (AE with A); a fixed sentinel cannot tell a long Z name from a
  // character that sorts after Z.
  bucket = 0;
  if (collator.compare(first, 'A') >= 0) {
    bucket = 1;
    for (let letter = 2; letter < LETTER_COUNT; letter++) {
      if (collator.compare(first, ALPHA_LETTERS[letter]) < 0) break;
      bucket = letter;
    }
  }
  foldedFirst.set(first, bucket);
  return bucket;
}

/** Each item's letter and the first item under every letter (-1: none). */
export function alphaIndex(items, getLabel) {
  const buckets = new Uint8Array(items.length);
  const first = new Int32Array(LETTER_COUNT).fill(-1);
  for (let index = 0; index < items.length; index++) {
    const bucket = alphaBucket(getLabel(items[index]));
    buckets[index] = bucket;
    if (first[bucket] < 0) first[bucket] = index;
  }
  return { buckets, first };
}

/**
 * The letter with items closest to `letter`: itself when it has any, else
 * the nearest one, looking the way the pointer travels first (down when
 * still), so a drag across empty letters glides on to the next filled one.
 */
export function nearestAlphaLetter(first, letter, direction = 0) {
  if (letter >= 0 && letter < first.length && first[letter] >= 0) return letter;
  const ahead = direction < 0 ? -1 : 1;
  for (let distance = 1; distance < first.length; distance++) {
    for (const side of [ahead, -ahead]) {
      const candidate = letter + side * distance;
      if (candidate >= 0 && candidate < first.length && first[candidate] >= 0) return candidate;
    }
  }
  return -1;
}

const letterName = (letter) => (letter === '#' ? 'numbers and symbols' : letter);

export function mountAlphaScrubber({
  container, viewport, items = [], getLabel = (item) => item, scrollToIndex, topIndex, enabled = true,
  label = 'Alphabetical index', minItems = ALPHA_MIN_ITEMS,
  doc = container.ownerDocument, win = doc?.defaultView,
  requestFrame = win?.requestAnimationFrame?.bind(win),
  cancelFrame = win?.cancelAnimationFrame?.bind(win),
  ResizeObserver = win?.ResizeObserver,
}) {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const nav = doc.createElement('nav');
  nav.className = 'computer-alpha-index';
  nav.setAttribute('role', 'navigation');
  nav.setAttribute('aria-label', label);
  const list = doc.createElement('div');
  list.className = 'computer-alpha-letters';
  const callout = doc.createElement('div');
  callout.className = 'computer-alpha-callout';
  callout.setAttribute('aria-hidden', 'true');
  callout.hidden = true;
  const buttons = ALPHA_LETTERS.map((letter, index) => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'computer-alpha-letter';
    button.textContent = letter;
    button.tabIndex = -1;
    button.setAttribute('aria-label', `Jump to ${letterName(letter)}`);
    if (button.dataset) button.dataset.letter = String(index);
    return button;
  });
  list.append(...buttons);
  nav.append(list, callout);
  container.append(nav);

  let currentItems = null;
  let currentLabel = null;
  let index = { buckets: new Uint8Array(0), first: new Int32Array(LETTER_COUNT).fill(-1) };
  let shown = false;
  let active = -1;
  let tabStop = -1;
  // The letter of the last jump, kept while the list stays where the jump
  // left it (a letter near the end can never reach the top of the list).
  let pinned = null;
  let lastTop = Number(viewport.scrollTop) || 0;
  let drag = null;
  let observer = null;

  function filled(letter) {
    return letter >= 0 && letter < LETTER_COUNT && index.first[letter] >= 0;
  }

  function setActive(letter) {
    if (letter !== active) {
      buttons[active]?.classList.remove('is-active');
      buttons[active]?.removeAttribute('aria-current');
      active = letter;
      buttons[active]?.classList.add('is-active');
      buttons[active]?.setAttribute('aria-current', 'true');
    }
    setTabStop(filled(active) ? active : nearestAlphaLetter(index.first, Math.max(0, active)));
  }

  function setTabStop(letter) {
    if (letter === tabStop) return;
    if (buttons[tabStop]) buttons[tabStop].tabIndex = -1;
    tabStop = letter;
    if (buttons[tabStop]) buttons[tabStop].tabIndex = 0;
  }

  function syncLetters() {
    buttons.forEach((button, letter) => {
      const empty = !filled(letter);
      button.classList.toggle('is-empty', empty);
      if (empty) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
    });
  }

  function populatedCount() {
    let total = 0;
    for (const start of index.first) if (start >= 0) total++;
    return total;
  }

  function place() {
    if (!shown) return;
    const top = Number(viewport.offsetTop) || 0;
    const left = (Number(viewport.offsetLeft) || 0) + (Number(viewport.offsetWidth) || 0);
    // Keep clear of the docked video's band at the bottom of the list.
    const clearance = Number.parseFloat(win?.getComputedStyle?.(viewport)?.paddingBottom) || 0;
    const height = Math.max(0, (Number(viewport.offsetHeight) || 0) - clearance);
    nav.style.top = `${top}px`;
    nav.style.left = `${left}px`;
    nav.style.height = `${height}px`;
    const measured = height > 0;
    nav.classList.toggle('is-compact', measured && height / LETTER_COUNT < COMPACT_LETTER_HEIGHT);
    nav.classList.toggle('is-too-short', measured && height < MIN_HEIGHT);
  }

  function syncFromScroll() {
    if (!shown || drag) return;
    if (pinned && Math.abs(lastTop - pinned.top) <= 1) return;
    pinned = null;
    const top = topIndex?.(lastTop) ?? -1;
    setActive(top >= 0 && top < index.buckets.length ? index.buckets[top] : -1);
  }

  // The browser sends at most one scroll event per frame, and layout is
  // clean when it does: one offset read, a little arithmetic and, only when
  // the letter changes, two class flips. No frame of its own is needed.
  function scrolled() {
    lastTop = Number(viewport.scrollTop) || 0;
    syncFromScroll();
  }

  // Jumps to the first item under `letter` (or the nearest filled letter)
  // and returns the letter it landed on.
  function jump(letter, direction = 0) {
    const target = nearestAlphaLetter(index.first, letter, direction);
    if (target < 0) return -1;
    const top = scrollToIndex?.(index.first[target]);
    lastTop = Number.isFinite(top) ? top : Number(viewport.scrollTop) || 0;
    pinned = { letter: target, top: lastTop };
    setActive(target);
    return target;
  }

  function letterAt(clientY) {
    const { top, height } = drag.rect;
    if (!(height > 0)) return -1;
    return Math.max(0, Math.min(LETTER_COUNT - 1, Math.floor(((clientY - top) / height) * LETTER_COUNT)));
  }

  function showCallout(letter) {
    if (letter < 0) return;
    callout.textContent = ALPHA_LETTERS[letter];
    const { top, height } = drag.rect;
    const navTop = drag.navTop;
    const centre = top - navTop + ((letter + 0.5) * height) / LETTER_COUNT;
    callout.style.top = `${Math.round(centre)}px`;
    callout.hidden = false;
  }

  function scrubTo(clientY) {
    const letter = letterAt(clientY);
    if (letter < 0 || letter === drag.letter) return;
    const direction = drag.letter < 0 ? 0 : Math.sign(letter - drag.letter);
    drag.letter = letter;
    const landed = jump(letter, direction);
    showCallout(landed);
  }

  function endDrag(event) {
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    if (drag.moveFrame != null) cancelFrame?.(drag.moveFrame);
    try {
      list.releasePointerCapture?.(drag.pointerId);
    } catch {
      // The pointer was already released.
    }
    drag = null;
    callout.hidden = true;
    nav.classList.remove('is-scrubbing');
  }

  list.addEventListener('pointerdown', (event) => {
    if (!shown || (event.button != null && event.button !== 0)) return;
    // No focus ring or text selection from a press; the jump is enough.
    event.preventDefault();
    endDrag();
    const rect = list.getBoundingClientRect?.();
    const navRect = nav.getBoundingClientRect?.();
    drag = {
      pointerId: event.pointerId,
      rect: rect && rect.height > 0 ? rect : { top: 0, height: 0 },
      navTop: navRect?.top ?? rect?.top ?? 0,
      letter: -1,
      moveFrame: null,
      clientY: event.clientY,
    };
    try {
      list.setPointerCapture?.(event.pointerId);
    } catch {
      // Capture is a nicety: the drag still works inside the rail.
    }
    nav.classList.add('is-scrubbing');
    const pressed = buttons.indexOf(event.target);
    if (drag.rect.height > 0) scrubTo(event.clientY);
    else if (pressed >= 0) {
      drag.letter = pressed;
      showCallout(jump(pressed));
    }
  }, options);

  list.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.clientY = event.clientY;
    if (!requestFrame) {
      scrubTo(drag.clientY);
      return;
    }
    if (drag.moveFrame != null) return;
    const current = drag;
    current.moveFrame = requestFrame(() => {
      current.moveFrame = null;
      if (drag === current) scrubTo(current.clientY);
    });
  }, options);
  list.addEventListener('pointerup', (event) => {
    // A last move that had not reached its frame still counts.
    if (drag && event.pointerId === drag.pointerId && drag.moveFrame != null) scrubTo(event.clientY ?? drag.clientY);
    endDrag(event);
  }, options);
  list.addEventListener('pointercancel', endDrag, options);
  list.addEventListener('lostpointercapture', endDrag, options);

  // Enter or Space on a focused letter (a pointer press already jumped).
  list.addEventListener('click', (event) => {
    const letter = buttons.indexOf(event.target);
    if (letter < 0 || (event.detail ?? 0) > 0) return;
    jump(letter);
  }, options);

  list.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const from = buttons.indexOf(event.target);
    if (from < 0) return;
    let target = -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      for (let letter = from + step; letter >= 0 && letter < LETTER_COUNT; letter += step) {
        if (filled(letter)) {
          target = letter;
          break;
        }
      }
      if (target < 0) target = filled(from) ? from : nearestAlphaLetter(index.first, from, step);
    } else if (event.key === 'Home') target = nearestAlphaLetter(index.first, 0, 1);
    else if (event.key === 'End') target = nearestAlphaLetter(index.first, LETTER_COUNT - 1, -1);
    else return;
    event.preventDefault();
    if (target < 0) return;
    jump(target);
    setTabStop(target);
    buttons[target].focus({ preventScroll: true });
  }, options);

  viewport.addEventListener('scroll', scrolled, { ...options, passive: true });
  if (ResizeObserver) {
    // Column count can change with the width and never fire a scroll event.
    // Follow the row that is at the top now; a drag in progress is left alone.
    observer = new ResizeObserver(() => {
      place();
      lastTop = Number(viewport.scrollTop) || 0;
      syncFromScroll();
    });
    observer.observe(viewport);
    observer.observe(container);
  }

  function update({ items: nextItems = currentItems || [], getLabel: nextLabel = currentLabel, enabled: nextEnabled = enabled } = {}) {
    enabled = nextEnabled;
    if (nextItems !== currentItems || nextLabel !== currentLabel) {
      // The queued move still points at the old letters and the old box.
      if (drag) endDrag();
      currentItems = nextItems;
      currentLabel = nextLabel;
      index = alphaIndex(currentItems, currentLabel);
      pinned = null;
      syncLetters();
    }
    const visible = Boolean(enabled) && !viewport.hidden && currentItems.length >= minItems && populatedCount() >= 2;
    if (!visible && drag) endDrag();
    shown = visible;
    nav.hidden = !visible;
    if (!visible) return;
    place();
    lastTop = Number(viewport.scrollTop) || 0;
    syncFromScroll();
  }

  update({ items, getLabel, enabled });

  return {
    nav,
    viewport,
    update,
    place,
    jump,
    isShown: () => shown,
    activeLetter: () => (active >= 0 ? ALPHA_LETTERS[active] : null),
    destroy() {
      endDrag();
      listeners.abort();
      viewport.removeEventListener('scroll', scrolled);
      observer?.disconnect();
      observer = null;
      nav.remove();
    },
  };
}
