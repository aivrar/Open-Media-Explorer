import { saveSettings } from './state.js';
import { PROFILE_STORAGE_KEYS } from './profile-storage.js';

const steps = [
  {
    title: 'Welcome to Open Media Explorer',
    text: 'Listen to radio, watch live TV and explore your own collection in one portable app. No account is needed. Take a quick look around, or skip the tour at any time.',
  },
  {
    title: 'Top navigation tabs',
    text: 'Switch between Library, Tuner, Computer, Now Playing, Visualizer, Browser and About. Your media keeps playing as you move between tabs.',
    targets: ['.mode-tabs, #modes-nav'],
  },
  {
    title: 'Library, Favorites & right-click details',
    text: 'Browse 10 open sources, save stations in Favorites or import your own playlists. Right-click a station card to view or edit its details without starting playback.',
    targets: ['[data-mode="library"]'],
  },
  {
    title: 'Tuner & Computer',
    text: 'Use the Tuner dial to move quickly through radio and TV stations. In Computer, add folders of music, videos and audiobooks. Double-click empty space inside a subfolder to go up.',
    targets: ['[data-mode="tuner"]', '[data-mode="computer"]'],
  },
  {
    title: 'Now Playing & Visualizer',
    text: 'Now Playing can show live song cover art and Wikipedia information. Adjust both in Display. Open Visualizer to choose from 139 audio-reactive scenes.',
    targets: ['[data-mode="now-playing"]', '[data-mode="visualizer"]'],
  },
  {
    title: 'Player bar, equalizer & recording',
    text: 'Play or pause here. Open EQ for the 10-band equalizer, or use its chevron to pick a preset quickly. Record live streams and set a sleep timer for later.',
    targets: ['#player-bar'],
  },
  {
    title: 'Settings & shortcuts',
    text: 'Press Space to play or pause. Press / to search, or use the search box. Open Settings to set up MPV and FFmpeg. You can replay this tour from Settings or About.',
    targets: ['#open-settings, #settings-btn'],
  },
];

let active = null;

export function hasSavedProfile() {
  try {
    return PROFILE_STORAGE_KEYS.some(key => localStorage.getItem(key) != null);
  } catch {
    // If storage is unavailable, avoid interrupting a returning user.
    return true;
  }
}

export function maybeStartGuidedTour(hadSavedProfile, settings, open = openGuidedTour) {
  if (!hadSavedProfile && settings.guidedTourSeen !== true) return open();
}

export function bindTourReplay(root, close, open = openGuidedTour) {
  root.querySelector('[data-act="guided-tour"]')?.addEventListener('click', () => {
    close?.();
    open();
  });
}

export function openGuidedTour({ doc = document, save = saveSettings } = {}) {
  if (active) return active;
  const previous = doc.activeElement;
  const win = doc.defaultView;
  const make = (tag, name, text = '') => {
    const node = doc.createElement(tag);
    node.className = name;
    node.textContent = text;
    return node;
  };
  const dialog = make('dialog', 'guided-tour-modal');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'tour-title');
  dialog.setAttribute('aria-describedby', 'tour-description');
  const spot = make('div', 'tour-spot');
  spot.setAttribute('aria-hidden', 'true');
  const panel = make('section', 'tour-panel');
  const content = make('div', 'tour-content');
  content.setAttribute('aria-live', 'polite');
  content.setAttribute('aria-atomic', 'true');
  const progress = make('p', 'tour-progress');
  const title = make('h2', 'tour-title');
  title.id = 'tour-title';
  const description = make('p', 'tour-description');
  description.id = 'tour-description';
  content.append(progress, title, description);
  const actions = make('div', 'tour-actions');
  const skip = make('button', 'btn tour-skip', 'Skip tour');
  const back = make('button', 'btn', 'Back');
  const next = make('button', 'btn btn-primary', 'Next');
  const buttons = [skip, back, next];
  for (const button of buttons) button.type = 'button';
  actions.append(...buttons);
  panel.append(content, actions);
  dialog.append(spot, panel);

  let index = 0;
  let closed = false;
  function position() {
    const width = win.innerWidth;
    const height = win.innerHeight;
    const rects = [];
    for (const selector of steps[index].targets || []) {
      const target = doc.querySelector(selector);
      if (!target || target.hidden) continue;
      const style = win.getComputedStyle(target);
      if (style.display === 'none' || style.visibility !== 'visible' || style.opacity === '0') continue;
      const r = target.getBoundingClientRect();
      if (r.width && r.height && r.right > 0 && r.bottom > 0 && r.left < width && r.top < height) rects.push(r);
    }
    spot.hidden = !rects.length;
    panel.style.transform = '';
    if (spot.hidden) return;
    const left = Math.max(2, Math.min(...rects.map(r => r.left)) - 4);
    const top = Math.max(2, Math.min(...rects.map(r => r.top)) - 4);
    const right = Math.min(width - 2, Math.max(...rects.map(r => r.right)) + 4);
    const bottom = Math.min(height - 2, Math.max(...rects.map(r => r.bottom)) + 4);
    Object.assign(spot.style, {
      left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px',
    });
    const gap = (height - panel.offsetHeight) / 2;
    const shift = bottom <= gap * 2 - 24 ? Math.max(0, bottom + 12 - gap)
      : top >= height - gap * 2 + 24 ? Math.min(0, top - 12 - height + gap) : 0;
    if (shift) panel.style.transform = 'translateY(' + shift + 'px)';
  }

  function render() {
    progress.textContent = 'Step ' + (index + 1) + ' of ' + steps.length;
    title.textContent = steps[index].title;
    description.textContent = steps[index].text;
    if (!index && doc.activeElement === back) next.focus();
    back.disabled = index === 0;
    next.textContent = index === steps.length - 1 ? 'Done' : 'Next';
    panel.scrollTop = 0;
    position();
  }

  function destroy() {
    if (closed) return;
    closed = true;
    active = null;
    win.removeEventListener('keydown', onKey, { capture: true });
    win.removeEventListener('resize', position);
    win.removeEventListener('scroll', position, { capture: true });
    dialog.removeEventListener('cancel', onCancel);
    dialog.removeEventListener('close', finish);
    if (dialog.hasAttribute('open')) dialog.close();
    dialog.remove();
    if (previous?.isConnected && previous !== doc.body && !previous.closest?.('[hidden], [inert]')) {
      previous.focus({ preventScroll: true });
    } else {
      doc.querySelector('.mode-btn[aria-current="page"]')?.focus({ preventScroll: true });
    }
  }

  function finish() {
    if (closed) return;
    destroy();
    save({ guidedTourSeen: true });
  }

  function onCancel(event) {
    event.preventDefault();
    finish();
  }

  function goBack() {
    if (index > 0) {
      index--;
      render();
    }
  }

  function advance() {
    if (index === steps.length - 1) return finish();
    index++;
    render();
  }

  function onKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.stopImmediatePropagation();
    if (!['Escape', 'ArrowRight', 'ArrowLeft', 'Tab'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Escape') return finish();
    if (event.key === 'ArrowRight') return advance();
    if (event.key === 'ArrowLeft') return goBack();
    const enabled = buttons.filter(button => !button.disabled);
    const at = enabled.indexOf(doc.activeElement);
    const nextIndex = at < 0 ? (event.shiftKey ? enabled.length - 1 : 0)
      : (at + (event.shiftKey ? -1 : 1) + enabled.length) % enabled.length;
    enabled[nextIndex].focus();
  }

  skip.addEventListener('click', finish);
  back.addEventListener('click', goBack);
  next.addEventListener('click', advance);
  dialog.addEventListener('cancel', onCancel);
  dialog.addEventListener('close', finish);
  (doc.getElementById('modal-host') || doc.body).append(dialog);
  try {
    dialog.showModal();
  } catch {
    destroy();
    return null;
  }
  active = { destroy };
  render();
  next.focus();
  win.addEventListener('keydown', onKey, { capture: true });
  win.addEventListener('resize', position);
  win.addEventListener('scroll', position, { capture: true });
  return active;
}
