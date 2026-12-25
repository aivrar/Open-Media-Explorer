/**
 * Now Playing options: a small sliders button at the top right of the tab
 * opens a non-modal popover with what is drawn behind the tab (cover,
 * Visualizer, both or neither, and how strongly), the cover's blur, and
 * which optional sections the tab lists. Sliders preview on input and save
 * on commit; Reset puts the tab's display defaults back.
 *
 * Closed, it costs nothing beyond its button's listeners: the outside
 * pointerdown listener exists only while it is open. Escape closes it and
 * puts focus back on the button; a press or focus outside closes it too.
 */

import { nowPlayingBlurPercent } from '../lib/state.js';
import {
  NOW_PLAYING_BACKGROUND_LABELS, NOW_PLAYING_BACKGROUND_MODES, NOW_PLAYING_DISPLAY_DEFAULTS,
  NOW_PLAYING_SONG_ART_PLACEMENT_LABELS, NOW_PLAYING_SONG_ART_PLACEMENTS, lastBackgroundMode, nowPlayingDisplay,
} from '../lib/now-playing-background.js';
import { ART_DEFAULTS, ART_EFFECTS, artFxMeta, normalizeArtSettings } from '../lib/now-playing-art.js';

export const NOW_PLAYING_OPTIONS_TEXT = Object.freeze({
  button: 'Now Playing options',
  panel: 'Now Playing options',
  backgroundHeading: 'Background',
  coverStrength: 'Cover',
  coverBlur: 'Blur',
  visualizerStrength: 'Visualizer',
  artworkHeading: 'Artwork',
  effect: 'Effect',
  effectStrength: 'Strength',
  reactive: 'React to audio',
  bleed: 'Dynamic',
  displayHeading: 'Display',
  details: 'Details',
  wikipedia: 'Wiki',
  wikipediaChange: 'Change article...',
  wikipediaChangeTitle: 'Choose a Wikipedia article for what is playing',
  showSurprise: 'Surprise me',
  wideWaveform: 'Wide waveform',
  wideWaveformDesc: 'Show a wide seekbar with chapter markers on Now Playing for seekable media',
  reset: 'Reset',
  resetTitle: 'Put the Now Playing display back to its defaults',
  noticeNote: 'Review the Visualizer flash notice first.',
  openVisualizer: 'Open the Visualizer',
  reducedMotionNote: 'Reduced motion keeps the Visualizer off here.',
  playbackNote: 'The Visualizer runs during music, TV and video playback.',
});

const SLIDERS_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" aria-hidden="true" focusable="false">'
  + '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="17" x2="20" y2="17"/>'
  + '<circle cx="9" cy="7" r="2.4" fill="currentColor"/><circle cx="15" cy="17" r="2.4" fill="currentColor"/></svg>';

const chevron = (d) => `<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" focusable="false"><path d="${d}" fill="none" `
  + 'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * Build the button and the popover. Changes take effect on input, including
 * keyboard changes to native range controls.
 */
export function createNowPlayingOptions(deps) {
  const { doc } = deps;
  const stops = [];
  let destroyed = false;
  let outsideStop = null;
  const sliderDrafts = new Map();

  function make(tag, className = '', attrs = null, text = null) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (attrs) for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== null) node.textContent = text;
    return node;
  }
  function append(parent, ...children) {
    for (const child of children) if (child) parent.appendChild(child);
    return parent;
  }
  function listen(node, type, fn, options) {
    if (typeof node?.addEventListener !== 'function') return;
    node.addEventListener(type, fn, options);
    stops.push(() => node.removeEventListener(type, fn, options));
  }
  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }
  const settings = () => deps.getSettings?.() || {};
  const contains = (node, target) => Boolean(target && typeof node?.contains === 'function' && node.contains(target));

  /* -- The button -- */
  const button = make('button', 'np-options-btn', {
    type: 'button',
    'aria-label': NOW_PLAYING_OPTIONS_TEXT.button,
    title: NOW_PLAYING_OPTIONS_TEXT.button,
    'aria-haspopup': 'dialog',
    'aria-expanded': 'false',
    'aria-controls': 'np-options',
  });
  button.innerHTML = SLIDERS_SVG;

  /* -- The popover -- */
  const panel = make('div', 'np-options', {
    id: 'np-options', role: 'dialog', 'aria-label': NOW_PLAYING_OPTIONS_TEXT.panel,
  });
  panel.hidden = true;
  panel.inert = true;

  function chips(labelId, entries, { className = 'np-opt-chips', ariaLabel = '' } = {}) {
    const attrs = ariaLabel ? { role: 'group', 'aria-label': ariaLabel } : { role: 'group', 'aria-labelledby': labelId };
    const group = make('div', className, attrs);
    const list = entries.map(([value, label]) => {
      const chip = make('button', 'np-opt-chip', { type: 'button', 'aria-pressed': 'false' }, label);
      append(group, chip);
      return [value, chip];
    });
    return { group, chips: list };
  }

  const row = (className, ...children) => append(make('div', 'np-opt-row ' + className), ...children);

  function slider(name, label, key, min = 0, accessibleName = label) {
    const id = 'np-opt-' + name;
    const input = make('input', 'np-opt-slider', {
      id, type: 'range', min, max: 100, step: 1, 'aria-label': accessibleName,
    });
    const readout = make('span', 'np-opt-value', { 'aria-hidden': 'true' });
    const wrap = row('np-opt-range ' + id, make('label', 'np-opt-label', { for: id }, label), input, readout);
    let savedValue;
    function paint(value) {
      if (input.value !== String(value)) input.value = String(value);
      const text = value + '%';
      if (readout.textContent === text) return;
      readout.textContent = text;
      input.setAttribute('aria-valuetext', text);
      input.style?.setProperty?.('--np-fill', (value - min) * 100 / (100 - min) + '%');
    }
    function syncValue(value, available) {
      if (!available || value !== savedValue) sliderDrafts.delete(key);
      savedValue = value;
      paint(sliderDrafts.get(key) ?? value);
    }
    listen(input, 'input', () => {
      const value = Number(input.value);
      if (value === (sliderDrafts.get(key) ?? savedValue)) return;
      if (value === savedValue) sliderDrafts.delete(key);
      else sliderDrafts.set(key, value);
      paint(value);
      deps.previewSlider?.(key);
    });
    const commit = () => commitSliders([key]);
    listen(input, 'change', commit);
    listen(input, 'blur', commit);
    return { wrap, input, readout, syncValue };
  }

  // Background
  const bgHeading = append(make('h3', 'np-opt-heading', { id: 'np-opt-bg-heading' }),
    make('label', '', { for: 'np-opt-background' }, NOW_PLAYING_OPTIONS_TEXT.backgroundHeading));
  const backgroundSwitch = make('input', 'switch', {
    id: 'np-opt-background', type: 'checkbox', role: 'switch',
  });
  const bgHeader = row('np-opt-bg-header', bgHeading, backgroundSwitch);
  const modes = chips('np-opt-bg-heading', NOW_PLAYING_BACKGROUND_MODES.filter(id => id !== 'off')
    .map(id => [id, id === 'cover-visualizer' ? 'Cover + Viz' : NOW_PLAYING_BACKGROUND_LABELS[id]]));
  const cover = slider('cover', NOW_PLAYING_OPTIONS_TEXT.coverStrength, 'nowPlayingCoverLevel', 1, 'Cover strength');
  const blur = slider('blur', NOW_PLAYING_OPTIONS_TEXT.coverBlur, 'nowPlayingBackgroundBlur', 0, 'Cover blur');
  const viz = slider('viz', NOW_PLAYING_OPTIONS_TEXT.visualizerStrength, 'nowPlayingVisualizerLevel', 1, 'Visualizer strength');
  const vizNote = make('p', 'np-opt-note');
  const vizNoteText = make('span', 'np-opt-note-text');
  const openVisualizer = make('button', 'btn np-opt-open-viz', { type: 'button' }, NOW_PLAYING_OPTIONS_TEXT.openVisualizer);
  append(vizNote, vizNoteText, openVisualizer);

  function switchRow(id, label, title, extra = null) {
    const input = make('input', 'switch', { id, type: 'checkbox', role: 'switch', title });
    const labelNode = make('label', 'np-opt-label', { for: id, title }, label);
    return { wrap: row('np-opt-switch-row', labelNode, input, extra), input };
  }

  // Artwork
  const artHeading = make('h3', 'np-opt-heading', { id: 'np-opt-art-heading' }, NOW_PLAYING_OPTIONS_TEXT.artworkHeading);
  const effects = Object.keys(ART_EFFECTS);
  function artArrow(action, title, path) {
    const arrow = make('button', 'volume-step np-opt-arrow', {
      type: 'button', 'data-act': 'art-fx-' + action, 'aria-label': title, title,
    });
    arrow.innerHTML = chevron(path);
    return arrow;
  }
  const artPrev = artArrow('prev', 'Previous artwork effect', 'M6.5 1.5 3 5 6.5 8.5');
  const artNext = artArrow('next', 'Next artwork effect', 'M3.5 1.5 7 5 3.5 8.5');
  const artSelect = make('select', 'np-opt-effect', {
    id: 'np-opt-effect', 'aria-label': 'Artwork ' + NOW_PLAYING_OPTIONS_TEXT.effect.toLowerCase(),
  });
  const extremeGroup = make('optgroup', '', { label: 'Extreme' });
  const normalGroup = make('optgroup', '', { label: 'Effects' });
  for (const id of effects) {
    const { label, extreme } = artFxMeta(id);
    append(id === 'off' ? artSelect : extreme ? extremeGroup : normalGroup, make('option', '', { value: id }, label));
  }
  append(artSelect, normalGroup, extremeGroup);
  const effectRow = append(make('div', 'np-opt-cycler'), artPrev, artSelect, artNext);
  const motionIcon = make('span', 'np-opt-motion-icon', { 'aria-hidden': 'true' });
  const motionText = make('span');
  const motionBadge = append(make('span', 'np-opt-motion'), motionIcon, motionText);
  // Keep the selected name audible while focus stays on a cycling button,
  // including consecutive presets with the same motion and the wrap to Off.
  const effectStatus = make('span', 'sr-only', { role: 'status', 'aria-atomic': 'true' });
  append(effectRow, effectStatus);
  const artHeader = row('np-opt-art-header', artHeading, motionBadge);
  const strength = slider('strength', NOW_PLAYING_OPTIONS_TEXT.effectStrength, 'nowPlayingArtFxStrength');
  const reactive = switchRow('np-opt-reactive', NOW_PLAYING_OPTIONS_TEXT.reactive,
    'Pulse the artwork and its distortion with the beat of the music');
  const bleed = switchRow('np-opt-bleed', NOW_PLAYING_OPTIONS_TEXT.bleed,
    'Extend artwork distortion and scanlines into the Now Playing interface');
  const artwork = append(make('div', 'np-opt-section np-opt-art', { role: 'group', 'aria-labelledby': 'np-opt-art-heading' }),
    artHeader, effectRow, strength.wrap, reactive.wrap, bleed.wrap);

  // Display
  const displayHeading = make('h3', 'np-opt-heading', { id: 'np-opt-display-heading' }, NOW_PLAYING_OPTIONS_TEXT.displayHeading);
  const detailsSwitch = switchRow('np-opt-details', NOW_PLAYING_OPTIONS_TEXT.details, 'Show file or stream details');
  const songArtSwitch = switchRow('np-opt-song-art', 'Song cover art',
    'Show current song album art for live radio (falls back to station logo)');
  const songArtPlacement = chips('', NOW_PLAYING_SONG_ART_PLACEMENTS.map(id => [id, NOW_PLAYING_SONG_ART_PLACEMENT_LABELS[id]]), {
    className: 'np-opt-chips np-opt-chips-two',
    ariaLabel: 'Song cover art placement',
  });
  const wikiChange = make('button', 'np-opt-wiki-change', {
    type: 'button', title: NOW_PLAYING_OPTIONS_TEXT.wikipediaChangeTitle,
  }, NOW_PLAYING_OPTIONS_TEXT.wikipediaChange);
  const wikiSwitch = switchRow('np-opt-wiki', NOW_PLAYING_OPTIONS_TEXT.wikipedia, 'Show a Wikipedia summary', wikiChange);
  const showSurpriseSwitch = switchRow('np-opt-surprise', NOW_PLAYING_OPTIONS_TEXT.showSurprise, 'Show the Surprise me controls');
  const wideWaveformSwitch = switchRow('np-opt-wide-waveform', NOW_PLAYING_OPTIONS_TEXT.wideWaveform,
    NOW_PLAYING_OPTIONS_TEXT.wideWaveformDesc);
  const displaySection = append(make('div', 'np-opt-section', { role: 'group', 'aria-labelledby': 'np-opt-display-heading' }),
    displayHeading, detailsSwitch.wrap, songArtSwitch.wrap, songArtPlacement.group, wikiSwitch.wrap, showSurpriseSwitch.wrap, wideWaveformSwitch.wrap);

  const reset = make('button', 'btn np-opt-reset', { type: 'button', title: NOW_PLAYING_OPTIONS_TEXT.resetTitle },
    NOW_PLAYING_OPTIONS_TEXT.reset);

  append(panel,
    append(make('div', 'np-opt-section', { role: 'group', 'aria-labelledby': 'np-opt-bg-heading' }),
      bgHeader, modes.group, cover.wrap, blur.wrap, viz.wrap, vizNote),
    artwork, displaySection,
    append(make('div', 'np-opt-actions'), reset));

  /* -- Showing the saved state -- */
  function setPressed(chip, on) {
    const value = on ? 'true' : 'false';
    if (chip.getAttribute('aria-pressed') !== value) chip.setAttribute('aria-pressed', value);
    chip.classList.toggle('is-active', on);
  }

  function sync() {
    if (destroyed) return;
    const s = settings();
    const display = nowPlayingDisplay(s);
    const vizAvailable = deps.visualizerPlaying?.() === true;
    const noticeSeen = s.visualizerNoticeSeen === true;
    backgroundSwitch.checked = display.background !== 'off';
    cover.syncValue(display.coverLevel, display.cover);
    blur.syncValue(nowPlayingBlurPercent(s.nowPlayingBackgroundBlur), display.cover);
    viz.syncValue(display.visualizerLevel, display.visualizer);
    if ((!backgroundSwitch.checked && contains(modes.group, doc.activeElement))
        || (!display.cover && (contains(cover.wrap, doc.activeElement) || contains(blur.wrap, doc.activeElement)))
        || (!display.visualizer && contains(viz.wrap, doc.activeElement))) backgroundSwitch.focus?.();
    if ((vizAvailable || !display.visualizer || noticeSeen) && doc.activeElement === openVisualizer) {
      (display.visualizer ? viz.input : backgroundSwitch).focus?.();
    }
    modes.group.hidden = !backgroundSwitch.checked;
    for (const [id, chip] of modes.chips) setPressed(chip, id === display.background);
    cover.wrap.hidden = blur.wrap.hidden = !display.cover;
    viz.wrap.hidden = !display.visualizer;
    vizNote.hidden = !display.visualizer || vizAvailable;
    const fx = normalizeArtSettings(s);
    const artOff = fx.nowPlayingArtFx === 'off';
    strength.syncValue(fx.nowPlayingArtFxStrength, !artOff);
    if (artOff && [strength.wrap, reactive.wrap, bleed.wrap].some(node => contains(node, doc.activeElement))) {
      artSelect.focus?.();
    }
    const meta = artFxMeta(fx.nowPlayingArtFx);
    const reduced = deps.reducedMotion?.() === true;
    const motion = reduced ? 'static' : meta.motion;
    artSelect.value = meta.id;
    artSelect.title = meta.label;
    setText(effectStatus, artOff ? meta.label : meta.label + ', ' + motion);
    strength.wrap.hidden = reactive.wrap.hidden = bleed.wrap.hidden = motionBadge.hidden = artOff;
    bleed.input.checked = display.artFxBleed;
    motionBadge.title = meta.motion === 'static'
      ? 'Static visual filter (can pulse with audio when React to audio is on)'
      : reduced ? 'Animated effect shown as a still frame with reduced motion' : 'Animates continuously';
    if (motionBadge.getAttribute('data-motion') !== motion) {
      motionBadge.setAttribute('data-motion', motion);
      const moving = motion === 'animated';
      setText(motionText, moving ? 'Animated' : 'Static');
      const shape = moving
        ? '<path d="M5 3l8 5-8 5z" fill="currentColor"/>'
        : '<rect x="1.5" y="1.5" width="13" height="13" rx="3"/><circle cx="8" cy="8" r="2" fill="currentColor"/>';
      motionIcon.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor">'
        + shape + '</svg>';
    }
    reactive.input.checked = fx.nowPlayingArtFxReactive;
    setText(vizNoteText, !noticeSeen
      ? NOW_PLAYING_OPTIONS_TEXT.noticeNote
      : reduced ? NOW_PLAYING_OPTIONS_TEXT.reducedMotionNote : NOW_PLAYING_OPTIONS_TEXT.playbackNote);
    openVisualizer.hidden = noticeSeen;
    if (detailsSwitch.input.checked !== display.details) detailsSwitch.input.checked = display.details;
    songArtSwitch.input.checked = display.songArt;
    if (!display.songArt && contains(songArtPlacement.group, doc.activeElement)) songArtSwitch.input.focus?.();
    songArtPlacement.group.hidden = !display.songArt;
    for (const [id, chip] of songArtPlacement.chips) setPressed(chip, id === display.songArtPlacement);
    if (wikiSwitch.input.checked !== display.wikipedia) wikiSwitch.input.checked = display.wikipedia;
    let canChange = false;
    try { canChange = display.wikipedia && deps.canChangeWikipedia?.() === true; } catch (_) { canChange = false; }
    if (!canChange && doc.activeElement === wikiChange) wikiSwitch.input.focus?.();
    wikiChange.hidden = !canChange;
    const showSurpriseOn = s.nowPlayingShowSurprise === true;
    if (showSurpriseSwitch.input.checked !== showSurpriseOn) showSurpriseSwitch.input.checked = showSurpriseOn;
    const wideOn = s.nowPlayingWideWaveform === true;
    if (wideWaveformSwitch.input.checked !== wideOn) wideWaveformSwitch.input.checked = wideOn;
  }

  function save(partial) {
    deps.saveSettings?.(partial);
    sync();
  }

  function commitSliders(keys = sliderDrafts.keys()) {
    const changes = {};
    let changed = false;
    for (const key of keys) {
      if (!sliderDrafts.has(key)) continue;
      changes[key] = sliderDrafts.get(key);
      sliderDrafts.delete(key);
      changed = true;
    }
    if (changed) save(changes);
  }

  /* -- Opening and closing -- */
  const isOpen = () => !panel.hidden;

  function watchOutside(on) {
    outsideStop?.();
    outsideStop = null;
    if (!on || typeof doc?.addEventListener !== 'function') return;
    const onPointer = (event) => {
      const target = event.target;
      if (contains(panel, target) || target === button || contains(button, target)) return;
      close();
    };
    doc.addEventListener('pointerdown', onPointer, true);
    outsideStop = () => doc.removeEventListener('pointerdown', onPointer, true);
  }

  function setOpen(open) {
    panel.hidden = !open;
    panel.inert = !open;
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
    button.classList.toggle('is-open', open);
    watchOutside(open);
  }

  function open({ focus = true } = {}) {
    if (destroyed || isOpen()) return;
    sync();
    setOpen(true);
    panel.scrollTop = 0;
    if (focus) backgroundSwitch.focus?.();
  }

  function close({ restoreFocus = false } = {}) {
    if (!isOpen()) return;
    commitSliders();
    setOpen(false);
    if (restoreFocus) button.focus?.();
  }

  listen(button, 'click', () => {
    if (isOpen()) close();
    else open();
  });
  // Escape closes it and puts focus back on the button.
  const onEscape = (event) => {
    if (event.key !== 'Escape' || !isOpen()) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    close({ restoreFocus: true });
  };
  listen(panel, 'keydown', onEscape);
  listen(button, 'keydown', onEscape);
  // Focus moving out of the popover (Tab past its end, say) closes it.
  const onFocusOut = (event) => {
    const next = event.relatedTarget;
    if (!next || contains(panel, next) || next === button) return;
    close();
  };
  listen(panel, 'focusout', onFocusOut);
  listen(button, 'focusout', onFocusOut);

  /* -- The controls -- */
  for (const [id, chip] of modes.chips) listen(chip, 'click', () => save({ nowPlayingBackground: id }));
  listen(backgroundSwitch, 'change', () => {
    const previous = lastBackgroundMode(settings());
    save(backgroundSwitch.checked
      ? { nowPlayingBackground: previous }
      : { nowPlayingBackground: 'off', nowPlayingBackgroundLast: previous });
  });
  function cycleEffect(step) {
    const index = effects.indexOf(normalizeArtSettings(settings()).nowPlayingArtFx);
    save({ nowPlayingArtFx: effects[(index + step + effects.length) % effects.length] });
  }
  listen(artPrev, 'click', () => cycleEffect(-1));
  listen(artNext, 'click', () => cycleEffect(1));
  listen(bleed.input, 'change', () => save({ nowPlayingArtFxBleed: bleed.input.checked }));
  listen(artSelect, 'change', () => save({ nowPlayingArtFx: artSelect.value }));
  listen(reactive.input, 'change', () => save({ nowPlayingArtFxReactive: reactive.input.checked }));
  listen(detailsSwitch.input, 'change', () => save({ nowPlayingDetails: detailsSwitch.input.checked }));
  listen(songArtSwitch.input, 'change', () => save({ nowPlayingSongArt: songArtSwitch.input.checked }));
  for (const [id, chip] of songArtPlacement.chips) {
    listen(chip, 'click', () => save({ nowPlayingSongArtPlacement: id }));
  }
  listen(wikiSwitch.input, 'change', () => save({ nowPlayingWikipedia: wikiSwitch.input.checked }));
  listen(wikiChange, 'click', () => {
    close();
    deps.changeWikipedia?.({ returnTo: button });
  });
  listen(showSurpriseSwitch.input, 'change', () => {
    const on = showSurpriseSwitch.input.checked;
    save(on ? { nowPlayingShowSurprise: true } : { nowPlayingShowSurprise: false, nowPlayingSurprise: false });
  });
  listen(wideWaveformSwitch.input, 'change', () => save({ nowPlayingWideWaveform: wideWaveformSwitch.input.checked }));
  listen(openVisualizer, 'click', () => {
    close();
    const s = settings();
    if (s.tabsShown?.visualizer === false) {
      deps.saveSettings?.({ tabsShown: { ...(s.tabsShown || {}), visualizer: true } });
    }
    deps.openMode?.('visualizer');
  });
  listen(reset, 'click', () => {
    sliderDrafts.clear();
    save({
      ...NOW_PLAYING_DISPLAY_DEFAULTS,
      ...ART_DEFAULTS,
      nowPlayingShowSurprise: false,
      nowPlayingSurprise: false,
      nowPlayingWideWaveform: false,
    });
  });

  sync();

  function destroy() {
    if (destroyed) return;
    commitSliders();
    destroyed = true;
    watchOutside(false);
    for (const stop of stops.splice(0).reverse()) {
      try { stop(); } catch (_) { /* the rest still runs */ }
    }
  }

  return {
    button,
    panel,
    sync,
    sliderValue: (key) => sliderDrafts.get(key),
    open,
    close,
    get isOpen() { return isOpen(); },
    destroy,
    parts: {
      artPrev, artSelect, artNext, motionBadge, motionText, bleedRow: bleed.wrap, bleed: bleed.input,
      strengthRow: strength.wrap, strength, reactiveRow: reactive.wrap, reactive: reactive.input,
      backgroundSwitch, modeChips: modes.chips, modeGroup: modes.group,
      coverRow: cover.wrap, coverSlider: cover.input, coverReadout: cover.readout,
      blurRow: blur.wrap, blurSlider: blur.input, blurReadout: blur.readout,
      vizRow: viz.wrap, vizSlider: viz.input, vizReadout: viz.readout,
      vizNote, vizNoteText, openVisualizer,
      detailsSwitch: detailsSwitch.input, songArtSwitch: songArtSwitch.input,
      songArtPlacementGroup: songArtPlacement.group, songArtPlacementChips: songArtPlacement.chips,
      wikiSwitch: wikiSwitch.input, wikiChange,
      showSurpriseSwitch: showSurpriseSwitch.input,
      wideWaveformSwitch: wideWaveformSwitch.input, reset,
    },
  };
}
