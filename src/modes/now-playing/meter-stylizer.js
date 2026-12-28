import {
  DEFAULT_METER_APPEARANCE, METER_BAND_OPTIONS, METER_PALETTE_OPTIONS, METER_STYLE_OPTIONS,
  meterAppearanceFromSettings, meterPaletteSwatch, meterStyleId,
} from '../../lib/player-meter.js';
import { isWebBookmarkItem } from '../../lib/browser-client.js';
import { loudnessStatus } from '../../lib/loudness-schedule.js';
import { NOW_PLAYING_METER_SEGMENTS, NOW_PLAYING_METER_TEXT } from './format.js';

export function createMeterStylizerController(ctx) {
  const { deps, doc, make, append, listen, setText, stops, hidden } = ctx;
  const meterBox = make('div', 'np-meter');
  const loudnessTopBar = make('div', 'np-meter-loudness-bar np-meter-loudness-bar-top', { 'aria-hidden': 'true' });
  const canvas = make('canvas', 'player-meter-canvas np-meter-canvas', { 'aria-hidden': 'true' });
  const loudnessBottomBar = make('div', 'np-meter-loudness-bar np-meter-loudness-bar-bottom', { 'aria-hidden': 'true' });
  const mutedLabel = make('span', 'np-meter-muted', {
    role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
  });
  const loudnessLabel = make('span', 'np-meter-loudness', {
    role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
  });
  // Customize meter: one small button under the meter opens a panel (closed
  // until asked) with the style, colors, bands and peak hold. Every control
  // saves at once; there is no Save button.
  const meterToggle = make('button', 'np-meter-toggle', {
    type: 'button', 'aria-expanded': 'false', 'aria-controls': 'np-meter-stylizer', title: NOW_PLAYING_METER_TEXT.toggleTitle,
    'aria-label': NOW_PLAYING_METER_TEXT.toggle,
  });
  meterToggle.innerHTML = '<svg width="20" height="12" viewBox="0 0 20 12" fill="currentColor" aria-hidden="true">'
    + '<circle cx="4" cy="6" r="1.6"/><circle cx="10" cy="6" r="1.6"/><circle cx="16" cy="6" r="1.6"/></svg>';
  const meterPanel = make('div', 'np-meter-stylizer', {
    id: 'np-meter-stylizer', role: 'group', 'aria-label': NOW_PLAYING_METER_TEXT.panel,
  });
  meterPanel.hidden = true;
  const meterStyleSelect = make('select', 'np-ms-select', { id: 'np-ms-style' });
  for (const option of METER_STYLE_OPTIONS) append(meterStyleSelect, make('option', '', { value: option.id }, option.label));
  // A group of toggle chips: [value, button] pairs, one pressed at a time.
  function chipGroup(labelId, entries) {
    const group = make('div', 'np-ms-chips', { role: 'group', 'aria-labelledby': labelId });
    const chips = entries.map(([value, label, swatch]) => {
      const chip = make('button', 'chip np-ms-chip', { type: 'button', 'aria-pressed': 'false' });
      if (swatch) {
        const dot = make('span', 'np-ms-swatch', { 'aria-hidden': 'true' });
        dot.style?.setProperty?.('--np-ms-swatch', swatch);
        append(chip, dot);
      }
      append(chip, make('span', '', null, label));
      append(group, chip);
      return [value, chip];
    });
    return { group, chips };
  }
  const meterPalettes = chipGroup('np-ms-colors-label',
    METER_PALETTE_OPTIONS.map((option) => [option.id, option.label, meterPaletteSwatch(option.id)]));
  const meterBands = chipGroup('np-ms-bands-label', METER_BAND_OPTIONS.map((count) => [count, String(count)]));
  const meterHolds = chipGroup('np-ms-peak-label',
    [[true, NOW_PLAYING_METER_TEXT.on], [false, NOW_PLAYING_METER_TEXT.off]]);
  const meterReset = make('button', 'btn np-ms-reset', { type: 'button' }, NOW_PLAYING_METER_TEXT.reset);
  const meterRow = (label, control) => append(make('div', 'np-ms-row'), label, control);
  append(meterPanel,
    meterRow(make('label', 'np-ms-label', { for: 'np-ms-style' }, NOW_PLAYING_METER_TEXT.style), meterStyleSelect),
    meterRow(make('span', 'np-ms-label', { id: 'np-ms-colors-label' }, NOW_PLAYING_METER_TEXT.colors), meterPalettes.group),
    meterRow(make('span', 'np-ms-label', { id: 'np-ms-bands-label' }, NOW_PLAYING_METER_TEXT.bands), meterBands.group),
    meterRow(make('span', 'np-ms-label', { id: 'np-ms-peak-label' }, NOW_PLAYING_METER_TEXT.peakHold), meterHolds.group),
    append(make('div', 'np-ms-actions'), meterReset));
  append(meterBox, loudnessTopBar, canvas, loudnessBottomBar,
    append(make('div', 'np-meter-bar'), mutedLabel, loudnessLabel, meterToggle), meterPanel);

  let loudnessEventState = null;

  function isLoudnessEngaged() {
    if (typeof deps.isLoudness === 'function') return Boolean(deps.isLoudness());
    if (typeof loudnessEventState === 'boolean') return loudnessEventState;
    return loudnessStatus(deps.getSettings?.() || {}).enabled;
  }

  function syncMeter() {
    if (hidden()) return;
    const bState = deps.getBrowserState?.();
    const muted = isWebBookmarkItem(ctx.current)
      ? Boolean(bState?.playing_audio && bState?.muted)
      : Boolean(ctx.current && deps.isPlaying() && deps.isAdvancing() && deps.isSilent());
    // Mute always overrides Loudness: never show a hybrid Mute + Loudness state.
    const loudness = Boolean(ctx.current && !muted && isLoudnessEngaged());
    setText(mutedLabel, muted ? 'Muted' : '');
    setText(loudnessLabel, loudness ? 'Loudness' : '');
    meterBox.classList.toggle('is-loudness', loudness);
    meter?.setMuted?.(muted);
  }

  // Attach only after the canvas is in the document.
  let meter;
  function mount() {
    // The large sound meter: the player bar's meter with bigger LEDs, on the
    // same shared signal. Muted playback shows a steady row while the signal
    // rests. The signal runs only while audible playback is visible.
    meter = deps.createMeter({
      root: meterBox,
      canvas,
      signal: deps.signal,
      win: deps.win,
      doc,
      segments: NOW_PLAYING_METER_SEGMENTS,
      ...meterAppearanceFromSettings(deps.getSettings?.()),
    });
    stops.push(() => meter?.destroy?.());
    return meter;
  }

  // The meter and its controls follow the saved look (style, colors, bands,
  // peak hold), whoever changed it: these controls, the player bar's meter
  // (a click cycles the style) or a restored profile.
  function setPressed(chip, on) {
    chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    chip.classList.toggle('is-active', on);
  }
  function syncMeterLook() {
    const look = meterAppearanceFromSettings(deps.getSettings?.());
    meter?.setAppearance?.(look);
    if (meterStyleSelect.value !== look.style) meterStyleSelect.value = look.style;
    for (const [id, chip] of meterPalettes.chips) setPressed(chip, id === look.palette);
    for (const [count, chip] of meterBands.chips) setPressed(chip, count === look.bars);
    for (const [hold, chip] of meterHolds.chips) setPressed(chip, hold === look.peakHold);
  }
  function saveMeterLook(partial) {
    deps.saveSettings(partial);
    syncMeterLook();
  }
  function setMeterPanelOpen(open) {
    meterPanel.inert = !open;
    meterPanel.hidden = !open;
    meterToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    meterToggle.classList.toggle('is-open', open);
  }
  listen(meterToggle, 'click', () => setMeterPanelOpen(meterPanel.hidden));
  // Escape closes the panel and puts focus back on its button.
  listen(meterBox, 'keydown', (event) => {
    if (event.key !== 'Escape' || meterPanel.hidden) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    setMeterPanelOpen(false);
    meterToggle.focus?.();
  });
  listen(meterStyleSelect, 'change', () => saveMeterLook({ meterStyle: meterStyleId(meterStyleSelect.value) }));
  for (const [id, chip] of meterPalettes.chips) listen(chip, 'click', () => saveMeterLook({ meterPalette: id }));
  for (const [count, chip] of meterBands.chips) listen(chip, 'click', () => saveMeterLook({ meterBands: count }));
  for (const [hold, chip] of meterHolds.chips) listen(chip, 'click', () => saveMeterLook({ meterPeakHold: hold }));
  listen(meterReset, 'click', () => saveMeterLook({
    meterStyle: DEFAULT_METER_APPEARANCE.style,
    meterPalette: DEFAULT_METER_APPEARANCE.palette,
    meterBands: DEFAULT_METER_APPEARANCE.bars,
    meterPeakHold: DEFAULT_METER_APPEARANCE.peakHold,
  }));

  return {
    parts: {
      meterBox, loudnessTopBar, canvas, loudnessBottomBar, mutedLabel, loudnessLabel,
      meterToggle, meterPanel, meterStyleSelect, meterReset,
      meterPaletteChips: meterPalettes.chips, meterBandChips: meterBands.chips, meterPeakChips: meterHolds.chips,
    },
    mount, syncMeter, syncMeterLook,
    setLoudness(enabled) {
      loudnessEventState = typeof enabled === 'boolean' ? enabled : null;
    },
  };
}
