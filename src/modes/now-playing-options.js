/**
 * Now Playing options: a small sliders button at the top right of the tab
 * opens a non-modal popover with what is drawn behind the tab (cover,
 * Visualizer, both or neither, and how strongly), the cover's blur, and
 * which optional sections the tab lists. Every control saves at once; Reset
 * puts the tab's display defaults back.
 *
 * Closed, it costs nothing beyond its button's listeners: the outside
 * pointerdown listener exists only while it is open. Escape closes it and
 * puts focus back on the button; a press or focus outside closes it too.
 */

import { NOW_PLAYING_BACKGROUND_BLUR_LABELS, normalizeNowPlayingBackgroundBlur } from '../lib/state.js';
import {
  NOW_PLAYING_BACKGROUND_LABELS, NOW_PLAYING_BACKGROUND_MODES, NOW_PLAYING_DISPLAY_DEFAULTS, clampNowPlayingLevel,
  nowPlayingDisplay,
} from '../lib/now-playing-background.js';
import { ART_DEFAULTS, ART_EFFECTS, artFxMeta, normalizeArtSettings } from '../lib/now-playing-art.js';
import { bindVolumeStepper } from '../lib/volume-stepper.js';

export const NOW_PLAYING_OPTIONS_TEXT = Object.freeze({
  button: 'Now Playing options',
  panel: 'Now Playing options',
  backgroundHeading: 'Background',
  show: 'Show',
  coverStrength: 'Cover strength',
  coverBlur: 'Cover blur',
  visualizerStrength: 'Visualizer strength',
  fainter: 'fainter',
  stronger: 'stronger',
  artworkHeading: 'Artwork',
  effect: 'Effect',
  effectStrength: 'Effect strength',
  reactive: 'React to audio',
  bleed: 'Spill onto UI',
  sectionsHeading: 'Sections',
  details: 'File / stream details',
  wikipedia: 'About (Wikipedia)',
  wikipediaChange: 'Change Wikipedia article\u2026',
  wikipediaChangeTitle: 'Paste the right Wikipedia link for what is playing, for example when no article or the wrong one is shown',
  showSurprise: 'Show Surprise me',
  wideWaveform: 'Full-width waveform',
  wideWaveformDesc: 'Show a wide seekbar with chapter markers on Now Playing for seekable media',
  reset: 'Reset',
  resetTitle: 'Put the Now Playing display back to its defaults',
  noticeNote: 'The Visualizer can show flashing lights. Open it once to read the notice; then it can play here.',
  openVisualizer: 'Open the Visualizer',
  reducedMotionNote: 'Your system asks for reduced motion, so the Visualizer stays off here.',
  playbackNote: 'It plays behind Now Playing during music, TV and video, not during speech.',
});

const SLIDERS_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" aria-hidden="true" focusable="false">'
  + '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="17" x2="20" y2="17"/>'
  + '<circle cx="9" cy="7" r="2.4" fill="currentColor"/><circle cx="15" cy="17" r="2.4" fill="currentColor"/></svg>';

const chevron = (d) => `<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" focusable="false"><path d="${d}" fill="none" `
  + 'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * Build the button and the popover. `deps`: doc, win, getSettings,
 * saveSettings, openMode, reducedMotion () => bool, timers (for the
 * steppers). Returns { button, panel, sync, open, close, isOpen, destroy, parts }.
 */
export function createNowPlayingOptions(deps) {
  const { doc } = deps;
  const win = deps.win || globalThis;
  const stops = [];
  let destroyed = false;
  let outsideStop = null;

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

  function chips(labelId, entries) {
    const group = make('div', 'np-opt-chips', { role: 'group', 'aria-labelledby': labelId });
    const list = entries.map(([value, label]) => {
      const chip = make('button', 'chip np-opt-chip', { type: 'button', 'aria-pressed': 'false' }, label);
      append(group, chip);
      return [value, chip];
    });
    return { group, chips: list };
  }

  function stepper(name, labelId) {
    const down = make('button', 'volume-step', {
      type: 'button', 'aria-label': `${name} ${NOW_PLAYING_OPTIONS_TEXT.fainter}`, title: 'Fainter',
    });
    down.innerHTML = chevron('M2 3.5 5 6.5 8 3.5');
    const readout = make('output', 'volume-led', { 'aria-live': 'polite' });
    const up = make('button', 'volume-step', {
      type: 'button', 'aria-label': `${name} ${NOW_PLAYING_OPTIONS_TEXT.stronger}`, title: 'Stronger',
    });
    up.innerHTML = chevron('M2 6.5 5 3.5 8 6.5');
    const group = make('div', 'volume-stepper is-row np-opt-stepper', {
      role: 'group', 'aria-labelledby': labelId, tabindex: '-1',
    });
    append(group, down, readout, up);
    return { group, down, up, readout };
  }

  const row = (className, label, control) => append(make('div', `np-opt-row ${className}`.trim()), label, control);

  // Background
  const bgHeading = make('h3', 'np-opt-heading', { id: 'np-opt-bg-heading' }, NOW_PLAYING_OPTIONS_TEXT.backgroundHeading);
  const modes = chips('np-opt-show-label',
    NOW_PLAYING_BACKGROUND_MODES.map((id) => [id, NOW_PLAYING_BACKGROUND_LABELS[id]]));
  const showRow = row('np-opt-show',
    make('span', 'np-opt-label', { id: 'np-opt-show-label' }, NOW_PLAYING_OPTIONS_TEXT.show), modes.group);

  const cover = stepper(NOW_PLAYING_OPTIONS_TEXT.coverStrength, 'np-opt-cover-label');
  const coverRow = row('np-opt-cover',
    make('span', 'np-opt-label', { id: 'np-opt-cover-label' }, NOW_PLAYING_OPTIONS_TEXT.coverStrength), cover.group);

  const blurs = chips('np-opt-blur-label',
    Object.entries(NOW_PLAYING_BACKGROUND_BLUR_LABELS).map(([id, label]) => [id, label]));
  const blurRow = row('np-opt-blur',
    make('span', 'np-opt-label', { id: 'np-opt-blur-label' }, NOW_PLAYING_OPTIONS_TEXT.coverBlur), blurs.group);

  const viz = stepper(NOW_PLAYING_OPTIONS_TEXT.visualizerStrength, 'np-opt-viz-label');
  const vizRow = row('np-opt-viz',
    make('span', 'np-opt-label', { id: 'np-opt-viz-label' }, NOW_PLAYING_OPTIONS_TEXT.visualizerStrength), viz.group);
  const vizNote = make('p', 'np-opt-note');
  const vizNoteText = make('span', 'np-opt-note-text');
  const openVisualizer = make('button', 'btn np-opt-open-viz', { type: 'button' }, NOW_PLAYING_OPTIONS_TEXT.openVisualizer);
  append(vizNote, vizNoteText, openVisualizer);

  function switchRow(id, label, desc = '') {
    const descId = desc ? `${id}-desc` : '';
    const attrs = descId ? { id, type: 'checkbox', 'aria-describedby': descId } : { id, type: 'checkbox' };
    const input = make('input', 'switch', attrs);
    const labelNode = make('label', 'np-opt-label', { for: id }, label);
    const textNode = desc
      ? append(make('div', 'np-opt-label-group'), labelNode, make('span', 'np-opt-desc', { id: descId }, desc))
      : labelNode;
    const wrap = append(make('div', 'np-opt-row np-opt-switch-row'), textNode, input);
    return { wrap, input };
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
    id: 'np-opt-effect', 'aria-label': NOW_PLAYING_OPTIONS_TEXT.effect,
  });
  const extremeGroup = make('optgroup', '', { label: 'Extreme - Animated' });
  for (const id of effects) {
    const { label, motion, extreme } = artFxMeta(id);
    const hint = motion === 'animated' ? 'Animated' : 'Static';
    const text = id === 'off' || extreme ? label : label + ' (' + hint + ')';
    append(extreme ? extremeGroup : artSelect, make('option', '', { value: id }, text));
  }
  append(artSelect, extremeGroup);
  const effectRow = append(make('div', 'np-opt-cycler'), artPrev, artSelect, artNext);
  const motionIcon = make('span', 'np-opt-motion-icon', { 'aria-hidden': 'true' });
  const motionText = make('span');
  const motionBadge = append(make('span', 'np-opt-motion'), motionIcon, motionText);
  // Keep the selected name audible while focus stays on a cycling button,
  // including consecutive presets with the same motion and the wrap to Off.
  const effectStatus = make('span', 'sr-only', { role: 'status', 'aria-atomic': 'true' });
  append(effectRow, effectStatus);
  const artHeader = row('np-opt-art-header', artHeading, motionBadge);
  const strength = stepper(NOW_PLAYING_OPTIONS_TEXT.effectStrength, 'np-opt-strength-label');
  const strengthRow = row('np-opt-strength',
    make('span', 'np-opt-label', { id: 'np-opt-strength-label' }, NOW_PLAYING_OPTIONS_TEXT.effectStrength), strength.group);
  const reactive = switchRow('np-opt-reactive', NOW_PLAYING_OPTIONS_TEXT.reactive);
  const bleed = switchRow('np-opt-bleed', NOW_PLAYING_OPTIONS_TEXT.bleed);
  bleed.input.title = bleed.wrap.title = 'Extend animated streaks and scanlines beyond the artwork, including with static effects';
  const artwork = append(make('div', 'np-opt-section np-opt-art', { role: 'group', 'aria-labelledby': 'np-opt-art-heading' }),
    artHeader, effectRow, strengthRow, reactive.wrap, bleed.wrap);

  // Sections
  const sectionsHeading = make('h3', 'np-opt-heading', { id: 'np-opt-sections-heading' }, NOW_PLAYING_OPTIONS_TEXT.sectionsHeading);
  const detailsSwitch = switchRow('np-opt-details', NOW_PLAYING_OPTIONS_TEXT.details);
  const wikiSwitch = switchRow('np-opt-wiki', NOW_PLAYING_OPTIONS_TEXT.wikipedia);
  // Shown while the summary is on and something is playing, even when no
  // article was found automatically (so there is no card to use).
  const wikiChange = make('button', 'btn np-opt-wiki-change', {
    type: 'button', title: NOW_PLAYING_OPTIONS_TEXT.wikipediaChangeTitle,
  }, NOW_PLAYING_OPTIONS_TEXT.wikipediaChange);
  const wikiChangeRow = append(make('div', 'np-opt-row np-opt-wiki-change-row'), wikiChange);
  wikiChangeRow.hidden = true;
  const showSurpriseSwitch = switchRow('np-opt-surprise', NOW_PLAYING_OPTIONS_TEXT.showSurprise);
  const wideWaveformSwitch = switchRow(
    'np-opt-wide-waveform',
    NOW_PLAYING_OPTIONS_TEXT.wideWaveform,
    NOW_PLAYING_OPTIONS_TEXT.wideWaveformDesc,
  );
  const sections = append(make('div', 'np-opt-section', { role: 'group', 'aria-labelledby': 'np-opt-sections-heading' }),
    sectionsHeading, detailsSwitch.wrap, wikiSwitch.wrap, wikiChangeRow, showSurpriseSwitch.wrap, wideWaveformSwitch.wrap);

  const reset = make('button', 'btn np-opt-reset', { type: 'button', title: NOW_PLAYING_OPTIONS_TEXT.resetTitle },
    NOW_PLAYING_OPTIONS_TEXT.reset);

  append(panel,
    append(make('div', 'np-opt-section', { role: 'group', 'aria-labelledby': 'np-opt-bg-heading' }),
      bgHeading, showRow, coverRow, blurRow, vizRow, vizNote),
    artwork, sections,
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
    const blur = normalizeNowPlayingBackgroundBlur(s.nowPlayingBackgroundBlur);
    for (const [id, chip] of modes.chips) setPressed(chip, id === display.background);
    for (const [id, chip] of blurs.chips) setPressed(chip, id === blur);
    coverRow.hidden = !display.cover;
    blurRow.hidden = !display.cover;
    vizRow.hidden = !display.visualizer;
    vizNote.hidden = !display.visualizer;
    setText(cover.readout, String(display.coverLevel));
    setText(viz.readout, String(display.visualizerLevel));
    const fx = normalizeArtSettings(s);
    const artOff = fx.nowPlayingArtFx === 'off';
    if (artOff && [strengthRow, reactive.wrap, bleed.wrap].some(node => contains(node, doc.activeElement))) {
      artSelect.focus?.();
    }
    const meta = artFxMeta(fx.nowPlayingArtFx);
    const reduced = deps.reducedMotion?.() === true;
    artSelect.value = meta.id;
    setText(effectStatus, artOff ? meta.label : meta.label + ', ' + meta.motion);
    strengthRow.hidden = reactive.wrap.hidden = bleed.wrap.hidden = motionBadge.hidden = artOff;
    bleed.input.checked = display.artFxBleed;
    motionBadge.setAttribute('data-reduced-motion', String(reduced));
    motionBadge.title = meta.motion === 'static'
      ? 'Static visual filter (can pulse with audio when React to audio is on)'
      : reduced ? 'Animated effect shown as a still frame with reduced motion' : 'Animates continuously';
    if (motionBadge.getAttribute('data-motion') !== meta.motion) {
      motionBadge.setAttribute('data-motion', meta.motion);
      const moving = meta.motion === 'animated';
      setText(motionText, moving ? 'Animated' : 'Static');
      const shape = moving
        ? '<circle cx="8" cy="10" r="3" fill="currentColor"/><path d="M3 15h10"/>'
        : '<rect x="1.5" y="1.5" width="13" height="13" rx="3"/><circle cx="8" cy="8" r="2" fill="currentColor"/>';
      motionIcon.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor">'
        + shape + '</svg>';
    }
    setText(strength.readout, fx.nowPlayingArtFxStrength + '%');
    reactive.input.checked = fx.nowPlayingArtFxReactive;
    const noticeSeen = s.visualizerNoticeSeen === true;
    setText(vizNoteText, !noticeSeen
      ? NOW_PLAYING_OPTIONS_TEXT.noticeNote
      : reduced ? NOW_PLAYING_OPTIONS_TEXT.reducedMotionNote : NOW_PLAYING_OPTIONS_TEXT.playbackNote);
    openVisualizer.hidden = noticeSeen;
    if (detailsSwitch.input.checked !== display.details) detailsSwitch.input.checked = display.details;
    if (wikiSwitch.input.checked !== display.wikipedia) wikiSwitch.input.checked = display.wikipedia;
    let canChange = false;
    try { canChange = display.wikipedia && deps.canChangeWikipedia?.() === true; } catch (_) { canChange = false; }
    wikiChangeRow.hidden = !canChange;
    const showSurpriseOn = s.nowPlayingShowSurprise === true;
    if (showSurpriseSwitch.input.checked !== showSurpriseOn) showSurpriseSwitch.input.checked = showSurpriseOn;
    const wideOn = s.nowPlayingWideWaveform === true;
    if (wideWaveformSwitch.input.checked !== wideOn) wideWaveformSwitch.input.checked = wideOn;
  }

  function save(partial) {
    deps.saveSettings?.(partial);
    sync();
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
    if (focus) {
      const first = modes.chips.find(([, chip]) => chip.getAttribute('aria-pressed') === 'true')?.[1] || modes.chips[0][1];
      first.focus?.();
    }
  }

  function close({ restoreFocus = false } = {}) {
    if (!isOpen()) return;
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
  listen(panel, 'focusout', (event) => {
    const next = event.relatedTarget;
    if (!next || contains(panel, next) || next === button) return;
    close();
  });

  /* -- The controls -- */
  for (const [id, chip] of modes.chips) listen(chip, 'click', () => save({ nowPlayingBackground: id }));
  for (const [id, chip] of blurs.chips) listen(chip, 'click', () => save({ nowPlayingBackgroundBlur: id }));
  for (const [key, control] of [['nowPlayingCoverLevel', cover], ['nowPlayingVisualizerLevel', viz]]) {
    const read = () => (key === 'nowPlayingCoverLevel'
      ? nowPlayingDisplay(settings()).coverLevel
      : nowPlayingDisplay(settings()).visualizerLevel);
    stops.push(bindVolumeStepper({
      group: control.group,
      down: control.down,
      up: control.up,
      win,
      timers: deps.timers || globalThis,
      getVolume: read,
      setVolume: (level) => {
        const next = clampNowPlayingLevel(level);
        if (next !== read()) save({ [key]: next });
      },
    }));
  }
  function cycleEffect(step) {
    const index = effects.indexOf(normalizeArtSettings(settings()).nowPlayingArtFx);
    save({ nowPlayingArtFx: effects[(index + step + effects.length) % effects.length] });
  }
  listen(artPrev, 'click', () => cycleEffect(-1));
  listen(artNext, 'click', () => cycleEffect(1));
  listen(bleed.input, 'change', () => save({ nowPlayingArtFxBleed: bleed.input.checked }));
  listen(artSelect, 'change', () => save({ nowPlayingArtFx: artSelect.value }));
  listen(reactive.input, 'change', () => save({ nowPlayingArtFxReactive: reactive.input.checked }));
  // One step is ten percentage points. Keep the shared hold, wheel and key handling.
  stops.push(bindVolumeStepper({
    ...strength, win, timers: deps.timers || globalThis, step: 10,
    getVolume: () => normalizeArtSettings(settings()).nowPlayingArtFxStrength,
    setVolume: (level) => save({ nowPlayingArtFxStrength: level }),
  }));
  listen(detailsSwitch.input, 'change', () => save({ nowPlayingDetails: detailsSwitch.input.checked }));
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
  listen(reset, 'click', () => save({
    ...NOW_PLAYING_DISPLAY_DEFAULTS,
    ...ART_DEFAULTS,
    nowPlayingShowSurprise: false,
    nowPlayingSurprise: false,
    nowPlayingWideWaveform: false,
  }));

  sync();

  function destroy() {
    if (destroyed) return;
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
    open,
    close,
    get isOpen() { return isOpen(); },
    destroy,
    parts: {
      artPrev, artSelect, artNext, motionBadge, motionText, bleedRow: bleed.wrap, bleed: bleed.input,
      strengthRow, strength, reactiveRow: reactive.wrap, reactive: reactive.input,
      modeChips: modes.chips, blurChips: blurs.chips,
      coverRow, coverGroup: cover.group, coverDown: cover.down, coverUp: cover.up, coverReadout: cover.readout,
      blurRow,
      vizRow, vizGroup: viz.group, vizDown: viz.down, vizUp: viz.up, vizReadout: viz.readout,
      vizNote, vizNoteText, openVisualizer,
      detailsSwitch: detailsSwitch.input, wikiSwitch: wikiSwitch.input, wikiChange, wikiChangeRow,
      showSurpriseSwitch: showSurpriseSwitch.input,
      wideWaveformSwitch: wideWaveformSwitch.input, reset,
    },
  };
}
