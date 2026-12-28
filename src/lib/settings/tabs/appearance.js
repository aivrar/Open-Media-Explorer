import {
  getState, saveSettings, subscribe, LIBRARY_CARD_SIZES, LIBRARY_CARD_SIZE_LABELS, normalizeLibraryCardSize,
} from '../../state.js';
import { THEME_OPTIONS } from '../../themes.js';
import { TUNER_CARD_SIZES, TUNER_CARD_SIZE_LABELS, normalizeTunerCardSize } from '../../tuner-card-size.js';
import { TOP_TABS, isTabShown } from '../../top-tabs.js';
import { TUNER_BACKGROUND_RELEASED, TUNER_BACKGROUND_TEXT } from '../../tuner-background.js';

export function renderAppearanceTabHtml() {
  return {
    appearance: `
        <section>
          <h3>Appearance</h3>
          <div class="row">
            <div>
              <label for="settings-theme">Theme</label>
              <span class="description">Updates immediately. System follows Windows dark/light mode.</span>
            </div>
            <select id="settings-theme" data-field="theme">
              ${THEME_OPTIONS.map(({ id, label }) => `<option value="${id}">${label}</option>`).join('')}
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-default-mode">Default mode on launch</label>
              <span class="description">If the chosen tab is hidden, World Media opens Library.</span>
            </div>
            <select id="settings-default-mode" data-field="defaultMode">
              <option value="library">Library</option>
              <option value="tuner">Tuner</option>
              <option value="computer">Computer</option>
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-library-card-size">Library card size</label>
              <span class="description">Size of cards in the Library, Favorites and My Playlists. Updates immediately.</span>
            </div>
            <select id="settings-library-card-size" data-field="libraryCardSize">
              ${LIBRARY_CARD_SIZES.map((id) => `<option value="${id}">${LIBRARY_CARD_SIZE_LABELS[id]}</option>`).join('')}
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-hide-move-buttons">Hide card move buttons</label>
              <span class="description">Removes the move buttons from Favorites cards in My order for a cleaner look with more room for pictures and stream details. You can still drag cards to reorder them.</span>
            </div>
            <input id="settings-hide-move-buttons" type="checkbox" class="switch" data-field="hideFavoriteMoveButtons" />
          </div>
          <div class="row">
            <div>
              <label for="settings-tuner-card-size">Tuner card size</label>
              <span class="description">The rows of the Tuner's station list. Every size shows each station's picture, with larger names and thumbnails on Medium and Large. Updates immediately.</span>
            </div>
            <select id="settings-tuner-card-size" data-field="tunerCardSize">
              ${TUNER_CARD_SIZES.map((id) => `<option value="${id}">${TUNER_CARD_SIZE_LABELS[id]}</option>`).join('')}
            </select>
          </div>
          ${TUNER_BACKGROUND_RELEASED ? `<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${TUNER_BACKGROUND_TEXT.label}</label>
              <span class="description">${TUNER_BACKGROUND_TEXT.description}</span>
            </div>
            <input id="settings-tuner-visualizer" type="checkbox" class="switch" data-field="tunerVisualizerBackground" />
          </div>` : ''}
          <div class="row">
            <div>
              <label for="settings-sound-meter">Sound meter in the player bar</label>
              <span class="description">Small bars beside EQ that move with the sound, so you can see a station is really playing. They rest while nothing plays. Updates immediately.</span>
            </div>
            <input id="settings-sound-meter" type="checkbox" class="switch" data-field="soundMeter" />
          </div>
          <div class="row">
            <div>
              <label for="settings-tech-details">Show technical source details</label>
              <span class="description">Shows per-source status labels (Pull, Wait, Done, Live, Stale), boxed source names and license notes, and on station cards the stream format and bitrate (such as MP3 \u00b7 128 kbps) once a station has played or its directory lists them. Off keeps the screen simpler; a source's status and a station's format and bitrate still show on hover.</span>
            </div>
            <input id="settings-tech-details" type="checkbox" class="switch" data-field="showTechnicalDetails" />
          </div>
          <fieldset class="settings-tabs-shown">
            <legend>Tabs shown</legend>
            ${Object.entries(TOP_TABS).map(([mode, label]) => `
              <div class="row">
                <label for="settings-tab-${mode}">${label}</label>
                <input id="settings-tab-${mode}" type="checkbox" role="switch" class="switch" data-show-tab="${mode}"${mode === 'library' ? ' disabled' : ''} />
              </div>
            `).join('')}
          </fieldset>
        </section>`,
  };
}

export function bindAppearanceTab(root, state) {
  const themeSel = root.querySelector('select[data-field="theme"]');
  themeSel.value = state.settings.theme;
  themeSel.addEventListener('change', () => saveSettings({ theme: themeSel.value }));

  const modeSel = root.querySelector('select[data-field="defaultMode"]');
  modeSel.value = state.settings.defaultMode;
  modeSel.addEventListener('change', () => saveSettings({ defaultMode: modeSel.value }));

  const libraryCardSizeSel = root.querySelector('select[data-field="libraryCardSize"]');
  libraryCardSizeSel.value = normalizeLibraryCardSize(state.settings.libraryCardSize);
  libraryCardSizeSel.addEventListener('change', () => saveSettings({ libraryCardSize: libraryCardSizeSel.value }));

  const hideMoveToggle = root.querySelector('input[data-field="hideFavoriteMoveButtons"]');
  hideMoveToggle.checked = state.settings.hideFavoriteMoveButtons === true;
  hideMoveToggle.addEventListener('change', () => saveSettings({ hideFavoriteMoveButtons: hideMoveToggle.checked }));

  const cardSizeSel = root.querySelector('select[data-field="tunerCardSize"]');
  cardSizeSel.value = normalizeTunerCardSize(state.settings.tunerCardSize);
  cardSizeSel.addEventListener('change', () => saveSettings({ tunerCardSize: cardSizeSel.value }));

  const tabToggles = root.querySelectorAll('input[data-show-tab]');
  const processorAbout = root.querySelector('[data-act="processor-about"]');
  function syncTabControls(settings) {
    for (const toggle of tabToggles) toggle.checked = isTabShown(toggle.dataset.showTab, settings);
    processorAbout.hidden = !isTabShown('about', settings);
  }
  syncTabControls(state.settings);
  for (const toggle of tabToggles) {
    if (toggle.disabled) continue;
    toggle.addEventListener('change', () => saveSettings({
      tabsShown: { ...getState().settings.tabsShown, [toggle.dataset.showTab]: toggle.checked },
    }));
  }
  const unsubscribeTabControls = subscribe('settings-change', syncTabControls);

  const tunerVisualizerToggle = root.querySelector('input[data-field="tunerVisualizerBackground"]');
  let unsubscribeTunerVisualizer = null;
  if (tunerVisualizerToggle) {
    tunerVisualizerToggle.checked = state.settings.tunerVisualizerBackground === true;
    // On again brings back its last level (tunerVisualizerLevel is kept).
    tunerVisualizerToggle.addEventListener('change', () => saveSettings({ tunerVisualizerBackground: tunerVisualizerToggle.checked }));
    // The Tuner's stepper turns it off at 0 and on from 0: the switch follows.
    unsubscribeTunerVisualizer = subscribe('settings-change', (settings) => {
      tunerVisualizerToggle.checked = settings.tunerVisualizerBackground === true;
    });
  }

  const meterToggle = root.querySelector('input[data-field="soundMeter"]');
  meterToggle.checked = state.settings.soundMeter !== false;
  meterToggle.addEventListener('change', () => saveSettings({ soundMeter: meterToggle.checked }));

  const techToggle = root.querySelector('input[data-field="showTechnicalDetails"]');
  techToggle.checked = state.settings.showTechnicalDetails === true;
  techToggle.addEventListener('change', () => saveSettings({ showTechnicalDetails: techToggle.checked }));

  return { unsubscribeTunerVisualizer, unsubscribeTabControls };
}
