import { getPlaylistItems, loadPlaylists, playlistsLoaded } from './playlists.js';
import { getState, favoritesLoaded, saveSettings, subscribe } from './state.js';
import { ProfileStorageBudgetError } from './profile-storage.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import {
  PICTURE_SLIDERS, applyVideoPicture, effectivePicture, formatPictureSliderValue, isLocalPicture, isPictureActive,
  loadPictureSettings, normalizePicture, pictureChannelId, pictureSliderBounds, prunePictureChannels,
  savePictureSettings, snapPictureSlider,
} from './picture-settings.js';

const PANEL_EDGE_GAP = 12;

export function choosePicturePanelLeft(panel, picture, viewportWidth) {
  const overlapHeight = picture && Math.min(panel.bottom, picture.bottom) - Math.max(panel.top, picture.top);
  if (!(overlapHeight > 0)) return panel.left;

  // Each candidate has the same vertical overlap, so only compare widths.
  const overlap = left => Math.max(0, Math.min(left + panel.width, picture.right) - Math.max(left, picture.left));
  // Horizontal gap between the panel and the picture; 0 when they overlap.
  const distance = left => (left >= picture.right
    ? left - picture.right : Math.max(0, picture.left - (left + panel.width)));
  // Already clear of the picture and right beside it: leave the CSS position alone.
  if (overlap(panel.left) === 0 && distance(panel.left) <= PANEL_EDGE_GAP * 3) return panel.left;

  const maxLeft = Math.max(PANEL_EDGE_GAP, viewportWidth - PANEL_EDGE_GAP - panel.width);
  const clamp = left => Math.min(maxLeft, Math.max(PANEL_EDGE_GAP, left));
  // Beside the picture first, so a wide screen does not send the panel to its far edge.
  // Whole pixels, rounded away from the picture.
  const candidates = [
    Math.floor(picture.left - PANEL_EDGE_GAP - panel.width),
    Math.ceil(picture.right + PANEL_EDGE_GAP),
    PANEL_EDGE_GAP,
    viewportWidth - PANEL_EDGE_GAP - panel.width,
  ].map(clamp);
  let best = panel.left;
  for (const left of candidates) {
    const covered = overlap(left);
    const bestCovered = overlap(best);
    if (covered < bestCovered || (covered === bestCovered && distance(left) < distance(best))) best = left;
  }
  return best;
}

function samePicture(a, b) {
  if (!a || !b) return a === b;
  return a.fit === b.fit && JSON.stringify(a.quality) === JSON.stringify(b.quality)
    && Object.keys(PICTURE_SLIDERS).every((name) => a[name] === b[name]);
}

function visiblePictureRect(video, view) {
  if (video.hidden || !video.videoWidth || !video.videoHeight) return null;
  const style = view.getComputedStyle(video);
  if (style.visibility !== 'visible') return null;
  const box = video.getBoundingClientRect();
  const borderLeft = parseFloat(style.borderLeftWidth);
  const borderTop = parseFloat(style.borderTopWidth);
  const width = box.width - borderLeft - parseFloat(style.borderRightWidth);
  const height = box.height - borderTop - parseFloat(style.borderBottomWidth);
  if (width <= 0 || height <= 0) return null;

  let pictureWidth = width;
  let pictureHeight = height;
  if (style.objectFit === 'contain') {
    const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
    pictureWidth = video.videoWidth * scale;
    pictureHeight = video.videoHeight * scale;
  }
  const left = box.left + borderLeft + (width - pictureWidth) / 2;
  const top = box.top + borderTop + (height - pictureHeight) / 2;
  return { left, top, right: left + pictureWidth, bottom: top + pictureHeight };
}

export function bindPicturePanel(video, getElement, quality, onPicture, syncSurface) {
  const slot = getElement('player-picture-slot');
  const panel = getElement('picture-panel');
  if (!slot || !panel) return () => {};

  const pictureButton = getElement('player-picture');
  const pictureState = getElement('player-picture-state');
  const view = panel.ownerDocument?.defaultView;
  const scope = getElement('picture-scope');
  const channelOption = getElement('picture-scope-channel');
  const fit = getElement('picture-fit');
  const qualitySelect = getElement('picture-quality');
  const qualityRow = getElement('picture-quality-row');
  const qualityLabel = getElement('picture-quality-label');
  const qualityNow = getElement('picture-quality-now');
  const qualityHint = getElement('picture-quality-hint');
  const picks = new WeakMap();
  let qualityView = null;
  let shownOptions = null;
  const sessionNote = getElement('picture-session-note');
  const feedback = getElement('picture-feedback');
  const fullModeButton = getElement('picture-mode-full');
  const fineModeButton = getElement('picture-mode-fine');
  const sliders = Object.keys(PICTURE_SLIDERS).map((name) => [
    name, getElement(`picture-${name}`), getElement(`picture-${name}-value`),
  ]);
  const channels = new Map();
  const videos = new Map();
  let session = channels;
  let settings = loadPictureSettings();
  let fineMode = getState().settings?.pictureFineTune === true;
  let savedChannels = new Set();
  let item = null;
  let channelId = '';
  let localVideo = false;
  const channelNote = sessionNote?.textContent;
  let open = false;
  let resizeTimer;
  let pictureObserver;
  let saveError = '';
  let shown = null;

  function forChannel() {
    return Boolean(channelId && scope.value === 'channel');
  }

  function savedChannelId() {
    if (localVideo) return '';
    const membershipKnown = favoritesLoaded() && playlistsLoaded();
    return !membershipKnown || savedChannels.has(channelId) ? channelId : '';
  }

  function channelPicture() {
    return session.get(channelId) || settings.channels[savedChannelId()];
  }

  function currentPicture() {
    const local = session.get(channelId);
    if (!local) return effectivePicture(settings, savedChannelId());
    return local.quality == null ? { ...local, quality: settings.main.quality } : local;
  }

  function scopedPicture() {
    return forChannel() ? currentPicture() : settings.main;
  }

  function clearQuality() {
    if (!qualitySelect) return;
    qualityLabel.hidden = qualityRow.hidden = qualityNow.hidden = qualityHint.hidden = true;
    qualityNow.textContent = '';
    if (shownOptions) qualitySelect.replaceChildren();
    shownOptions = qualityView = null;
  }

  function renderQuality() {
    if (localVideo || !open || !item || !qualitySelect || !quality) return;
    const { quality: choice } = scopedPicture();
    qualityView = quality.view(choice, picks.get(choice));
    const { options, selected, now, fellBack } = qualityView;
    const fallbackHere = fellBack && (forChannel() || channelPicture()?.quality == null);
    feedback.textContent = saveError || (fellBack ? 'Fixed quality failed. Using Auto for this session.' : '');
    if (options.length < 2) {
      clearQuality();
      return;
    }
    qualityLabel.hidden = qualityRow.hidden = false;
    qualityNow.hidden = !now;
    qualityHint.hidden = fallbackHere || choice !== 'best';
    qualityNow.textContent = now ? 'Now ' + now + 'p' : '';
    if (shownOptions !== options) {
      shownOptions = options;
      const entries = [['auto', 'Auto'], ['best', 'Best available'],
        ...options.map((option, index) => [String(index), option.label])];
      qualitySelect.replaceChildren(...entries.map(([value, label]) => {
        const option = qualitySelect.ownerDocument.createElement('option');
        option.value = value;
        option.textContent = label;
        return option;
      }));
    }
    if (fallbackHere) qualitySelect.value = 'auto';
    else if (selected) qualitySelect.value = String(options.indexOf(selected));
    else qualitySelect.value = choice === 'best' ? 'best' : 'auto';
  }

  function syncModeButtons() {
    fullModeButton?.classList.toggle('is-active', !fineMode);
    fullModeButton?.setAttribute('aria-pressed', String(!fineMode));
    fineModeButton?.classList.toggle('is-active', fineMode);
    fineModeButton?.setAttribute('aria-pressed', String(fineMode));
  }

  function syncSliderControl(name, slider, output, value) {
    const bounds = pictureSliderBounds(name, value, fineMode);
    slider.min = String(bounds.min);
    slider.max = String(bounds.max);
    slider.step = String(bounds.step);
    slider.value = String(value);
    if (output) output.textContent = formatPictureSliderValue(name, value);
  }

  function syncPictureButton(picture) {
    const resolved = picture && picture.quality == null ? { ...picture, quality: settings.main.quality } : picture;
    const active = Boolean(item && isPictureActive(localVideo ? { ...resolved, quality: 'auto' } : resolved));
    pictureButton?.classList.toggle('is-active', active);
    if (pictureState) pictureState.textContent = active ? 'Active' : 'Default';
    if (pictureButton) {
      const label = active ? 'Picture active' : 'Picture default';
      pictureButton.title = label;
      pictureButton.setAttribute?.('aria-label', label);
    }
  }

  function preview(picture) {
    applyVideoPicture(video, picture);
    syncPictureButton(picture);
    if (picture && localVideo) onPicture?.(picture);
  }

  function render(chosen = false) {
    const current = currentPicture();
    if (item && !localVideo) quality?.setPreference(current.quality, picks.get(current.quality), chosen === true);
    const picture = open ? scopedPicture() : current;
    shown = item ? picture : null;
    preview(shown);
    if (!open) return;
    syncModeButtons();
    for (const [name, slider, output] of sliders) syncSliderControl(name, slider, output, picture[name]);
    fit.value = picture.fit;
    renderQuality();
    if (sessionNote) sessionNote.hidden = !forChannel() || (!localVideo && savedChannels.has(channelId));
  }

  function persist(next) {
    try {
      savePictureSettings(next);
    } catch (error) {
      saveError = feedback.textContent = error instanceof ProfileStorageBudgetError
        ? error.message : 'Could not save picture settings.';
      return false;
    }
    settings = next;
    saveError = feedback.textContent = '';
    scheduleProfileHandoff();
    return true;
  }

  function reconcileChannels() {
    savedChannels = new Set([...getState().favorites, ...getPlaylistItems()].map(pictureChannelId).filter(Boolean));
    if (favoritesLoaded() && playlistsLoaded()) {
      const next = { ...settings, channels: { ...settings.channels } };
      if (prunePictureChannels(next, savedChannels)) persist(next);
    }
    render();
  }

  function readControls() {
    const values = sliders.map(([name, slider]) => [name, Number(slider.value)]);
    const quality = forChannel() ? channelPicture()?.quality ?? null : settings.main.quality;
    return { ...normalizePicture({ ...Object.fromEntries(values), fit: fit.value }), quality };
  }

  function setFineMode(next) {
    const value = next === true;
    if (fineMode === value) return;
    fineMode = value;
    saveSettings({ pictureFineTune: fineMode });
    render();
  }

  function commit(picture, chosen = false) {
    if (!item || !open) return;
    saveError = feedback.textContent = '';
    if (!forChannel()) {
      const main = localVideo ? { ...picture, quality: settings.main.quality } : picture;
      if (!persist({ ...settings, main })) {
        render();
        return;
      }
    } else if (!localVideo && savedChannels.has(channelId)) {
      if (!persist({ ...settings, channels: { ...settings.channels, [channelId]: picture } })) return;
      session.delete(channelId);
    } else {
      session.set(channelId, picture);
    }
    render(chosen && (forChannel() || channelPicture()?.quality == null));
  }

  function positionPanel() {
    panel.style.left = '';
    const dock = getElement('app')?.classList.contains('is-mpv') ? getElement('video-dock') : null;
    dock?.classList.remove('beside-picture-panel');
    const picture = dock ? dock.getBoundingClientRect() : visiblePictureRect(video, view);
    if (!picture) return;
    const bounds = panel.getBoundingClientRect();
    let left = choosePicturePanelLeft(bounds, picture, view.innerWidth);
    // A native window cannot sit behind a WebView popover. If neither side
    // fits, temporarily move the dock right and give the panel its own space.
    if (dock && bounds.bottom > picture.top && bounds.top < picture.bottom
        && left < picture.right && left + bounds.width > picture.left) {
      dock.classList.add('beside-picture-panel');
      left = PANEL_EDGE_GAP;
    }
    if (left !== bounds.left) panel.style.left = left + 'px';
    return dock ? syncSurface?.() : undefined;
  }

  function onResize() {
    view.clearTimeout(resizeTimer);
    // Let the Tuner layout and its 180 ms dock transition settle after resize.
    resizeTimer = view.setTimeout(() => { if (open) positionPanel(); }, 220);
  }

  function onFullscreenChange() {
    const fullscreen = panel.ownerDocument?.fullscreenElement;
    if (open && fullscreen && (fullscreen === video || fullscreen === getElement('video-dock'))) {
      panel.hidePopover();
    } else if (open && view) onResize();
  }

  // Measure the open popover before revealing it. In MPV mode, wait for the
  // native surface to acknowledge its new bounds first.
  let placed = true;
  let placeFrame = 0;
  let placementRevision = 0;
  function placePanel() {
    if (placeFrame) view?.cancelAnimationFrame?.(placeFrame);
    placeFrame = 0;
    if (!open || placed) return;
    placed = true;
    const placement = ++placementRevision;
    const doc = panel.ownerDocument;
    const previous = doc?.activeElement;
    const finish = () => {
      if (!open || placement !== placementRevision) return;
      panel.classList.remove('is-placing');
      // The popover's autofocus can run while the panel is still hidden.
      if (doc?.activeElement === previous && !panel.contains?.(previous)) panel.focus?.({ preventScroll: true });
    };
    const ready = positionPanel();
    if (ready) void ready.then(finish, finish);
    else finish();
  }

  function onOutsidePress(event) {
    const target = event.target;
    if (!open || panel.contains(target) || pictureButton?.contains(target)) return;
    // Close on press, not on release as popover light dismiss does.
    panel.hidePopover();
  }

  function stopWatching() {
    placementRevision += 1;
    getElement('video-dock')?.classList.remove('beside-picture-panel');
    view?.removeEventListener('resize', onResize);
    view?.clearTimeout(resizeTimer);
    pictureObserver?.disconnect();
    pictureObserver = null;
    panel.ownerDocument?.removeEventListener?.('fullscreenchange', onFullscreenChange);
    panel.ownerDocument?.removeEventListener?.('pointerdown', onOutsidePress, true);
    if (placeFrame) view?.cancelAnimationFrame?.(placeFrame);
    placeFrame = 0;
    placed = true;
    panel.classList.remove('is-placing');
  }

  panel.addEventListener('toggle', (event) => {
    if (!view || !open || event.newState !== 'open') return;
    placePanel();
    view.addEventListener('resize', onResize);
    if (view.ResizeObserver && !pictureObserver) {
      pictureObserver = new view.ResizeObserver(onResize);
      pictureObserver.observe(video);
    }
  });
  panel.addEventListener('beforetoggle', (event) => {
    const wasOpen = open;
    open = event.newState === 'open';
    if (open) {
      saveError = feedback.textContent = '';
      channelOption.hidden = channelOption.disabled = !channelId;
      scope.value = channelId ? 'channel' : 'all';
      channelOption.textContent = localVideo ? 'This video' : 'For this channel';
      if (sessionNote) sessionNote.textContent = localVideo ? 'This video only. Changes last for this session.' : channelNote;
      if (channelId && !localVideo) loadPlaylists().catch(() => {});
      panel.style.left = '';
      if (view && !video.hidden) {
        placed = false;
        panel.classList.add('is-placing');
        if (view.requestAnimationFrame) placeFrame = view.requestAnimationFrame(placePanel);
      }
      panel.ownerDocument?.addEventListener?.('pointerdown', onOutsidePress, true);
      panel.ownerDocument?.addEventListener?.('fullscreenchange', onFullscreenChange);
      render();
      return;
    }
    stopWatching();
    panel.style.left = '';
    clearQuality();
    // Only put back the saved picture if the open panel showed something else.
    if (wasOpen && item && !samePicture(shown, currentPicture())) render();
  });
  // Refresh when the decoder starts showing a different resolution.
  video.addEventListener?.('resize', renderQuality);
  scope.addEventListener('change', render);
  fullModeButton?.addEventListener('click', () => setFineMode(false));
  fineModeButton?.addEventListener('click', () => setFineMode(true));
  for (const [name, slider, output] of sliders) {
    const applySnap = () => {
      const snapped = snapPictureSlider(name, Number(slider.value), fineMode);
      if (String(snapped) !== slider.value) slider.value = String(snapped);
      if (output) output.textContent = formatPictureSliderValue(name, snapped);
      return snapped;
    };
    const resetOne = () => {
      if (!open || !item) return;
      const neutral = PICTURE_SLIDERS[name].neutral;
      syncSliderControl(name, slider, output, neutral);
      commit(readControls());
    };
    slider.addEventListener('input', () => {
      applySnap();
      if (open && item) {
        shown = readControls();
        preview(shown);
      }
    });
    slider.addEventListener('change', () => {
      applySnap();
      commit(readControls());
    });
    slider.addEventListener('dblclick', resetOne);
    output?.addEventListener('dblclick', resetOne);
  }
  fit.addEventListener('change', () => commit(readControls()));
  qualitySelect?.addEventListener('change', () => {
    if (localVideo) return;
    const value = qualitySelect.value;
    const option = qualityView?.options[value];
    if (!option && value !== 'auto' && value !== 'best') return;
    const choice = option ? { ...option.quality } : value;
    if (option) picks.set(choice, qualityView.pick(option));
    commit({ ...readControls(), quality: choice }, true);
  });
  getElement('picture-reset').addEventListener('click', () => commit(normalizePicture(null), true));

  subscribe('favorites-change', reconcileChannels);
  subscribe('playlists-change', reconcileChannels);
  subscribe('settings-change', (nextSettings) => {
    const nextFine = nextSettings?.pictureFineTune === true;
    if (nextFine !== fineMode) {
      fineMode = nextFine;
      render();
    }
  });
  subscribe('picture-settings-cleared', () => {
    settings = loadPictureSettings();
    channels.clear();
    videos.clear();
    saveError = feedback.textContent = '';
    render(true);
  });
  if (Object.keys(settings.channels).length) loadPlaylists().catch(() => {});
  reconcileChannels();

  const setItem = (nextItem) => {
    if (item === nextItem) return;
    if (open) panel.hidePopover();
    clearQuality();
    item = nextItem;
    localVideo = isLocalPicture(item);
    session = localVideo ? videos : channels;
    channelId = localVideo && item.id ? item.id : pictureChannelId(item);
    slot.toggleAttribute('inert', !item);
    render();
  };
  setItem.picture = () => shown;
  setItem.renderQuality = renderQuality;
  return setItem;
}
