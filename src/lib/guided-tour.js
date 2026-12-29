import { activeTopTabs, layoutTabLabel } from './layout-config.js';
import { getState, saveSettings } from './state.js';
import { PROFILE_STORAGE_KEYS } from './profile-storage.js';

const tabTips = {
  library: 'Save stations in Favorites or import playlists. Right-click a station card to see its details without starting playback.',
  tuner: 'Use the dial to explore stations. Select several bands to mix them.',
  computer: 'Add folders of music, videos and audiobooks. Double-click empty space inside a subfolder to go up.',
  movies: 'Browse your videos and use Edit info to add a synopsis or correct a movie match.',
  music: 'Explore your music collection and play an album or a single track.',
  audiobooks: 'Choose a book to browse its chapters and resume listening.',
  radio: 'Browse live radio stations and save the ones you like.',
  tv: 'Browse live channels and save the ones you like.',
  'now-playing': 'Open Display to customize the artwork and background for the current track.',
  visualizer: 'Choose a scene that responds to your music. Press ? here to see the Visualizer shortcuts.',
  browser: 'Open websites and save pages for later.',
  about: 'Find app information, credits and the guided tour here.',
};

export function guidedTourSteps(settings) {
  const tabs = activeTopTabs(settings);
  const names = ids => ids.map(layoutTabLabel).join(', ');
  const search = tabs.filter(id => ['library', 'radio', 'tv', 'computer', 'music', 'movies', 'audiobooks'].includes(id));
  const chrome = settings?.uiLayout?.chrome;
  const steps = [
    {
      title: 'Welcome to Open Media Explorer',
      text: 'Listen to radio, watch live TV and explore your own collection in one portable app. No account is needed. Take a quick look around, or skip the tour at any time.',
    },
    {
      title: 'Top navigation tabs',
      text: 'Use the top bar to open ' + names(tabs) + '. Playback continues when you switch tabs.',
      targets: ['#modes-nav'],
    },
  ];
  // Group only neighbors, so a custom order never highlights unrelated tabs.
  for (let i = 0; i < tabs.length; i++) {
    const id = tabs[i];
    if (['browser', 'about'].includes(id) && tabs.length > 2) continue;
    const ids = [id];
    if (['tuner,computer', 'now-playing,visualizer', 'radio,tv'].includes(id + ',' + tabs[i + 1])) ids.push(tabs[++i]);
    steps.push({
      title: ids.map(layoutTabLabel).join(' & '),
      text: ids.map(tab => tabTips[tab]).join(' '),
      targets: ids.map(tab => '#modes-nav [data-mode="' + tab + '"]'),
    });
  }
  steps.push({
    title: 'Player bar',
    text: 'Use the player bar to play or pause, adjust the volume and record live streams.'
      + (chrome?.showPlayerEq === false ? '' : ' Open EQ to adjust the 10-band equalizer.'),
    targets: ['#player-bar'],
  }, {
    title: 'Settings & shortcuts',
    text: (search.length ? 'In ' + names(search) + ', press / to focus the search box when it is visible. ' : '')
      + 'Press Ctrl+Shift+L to edit the layout. Open Settings to configure playback or replay this tour.',
    targets: ['#open-settings, #settings-btn'],
  });
  return steps;
}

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
  const steps = guidedTourSteps(getState().settings);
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
