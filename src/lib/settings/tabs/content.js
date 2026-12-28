import { saveSettings, setShowExplicitContent, setSourceEnabled } from '../../state.js';
import { SOURCES } from '../../sources.js';
import { BEST_STREAM_MODES, BEST_STREAM_MODE_LABELS, bestStreamMode } from '../../best-stream.js';
import { bindComputerLockControls } from '../computer-lock-ui.js';

const BEST_STREAM_DESCRIPTIONS = {
  listed: 'starts with the best listed stream and tries the next if it fails or is slow to start.',
  auto: 'does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.',
  off: 'tries the first two listed streams together and plays whichever answers first.',
};

export function renderContentTabHtml() {
  return {
    content: `
        <section data-content-settings>
          <h3>Content</h3>
          <div class="row">
            <div>
              <label for="settings-show-explicit">Show explicit/NSFW content</label>
              <span class="description">Off by default. Marked items stay hidden until you deliberately enable this setting.</span>
            </div>
            <input id="settings-show-explicit" type="checkbox" class="switch" data-field="showExplicitContent" />
          </div>
          <div class="row" data-computer-lock-row>
            <div>
              <label>Computer media lock (PIN / password)</label>
              <span class="description" data-computer-lock-status>Off. Require a PIN or password to open or play files in the Computer tab.</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
              <button class="btn" type="button" data-act="computer-lock-set">Set PIN / password</button>
              <button class="btn" type="button" data-act="computer-lock-now" hidden>Lock now</button>
              <button class="btn btn-primary" type="button" data-act="computer-lock-unlock" hidden>Unlock</button>
              <button class="btn" type="button" data-act="computer-lock-change" hidden>Change</button>
              <button class="btn" type="button" data-act="computer-lock-remove" hidden>Remove</button>
            </div>
          </div>
          <form class="row" data-computer-lock-form hidden novalidate style="flex-direction:column; align-items:stretch; gap:8px;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <input type="password" data-role="lock-current" autocomplete="off" placeholder="Current PIN or password" aria-label="Current PIN or password" hidden />
              <input type="password" data-role="lock-next" autocomplete="off" placeholder="New PIN or password (4+ chars)" aria-label="New PIN or password" />
              <input type="password" data-role="lock-confirm" autocomplete="off" placeholder="Confirm PIN or password" aria-label="Confirm PIN or password" />
            </div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
              <span class="description" data-role="lock-feedback" role="status" aria-live="polite"></span>
              <div style="display:flex; gap:6px;">
                <button class="btn" type="button" data-act="computer-lock-cancel">Cancel</button>
                <button class="btn btn-primary" type="submit" data-role="lock-save">Save lock</button>
              </div>
            </div>
          </form>
          <div class="row">
            <div>
              <label for="settings-best-stream">Pick the best stream</label>
              <div class="description" id="settings-best-stream-hint">
                When a station or channel lists several streams:
                <ul>
                  ${BEST_STREAM_MODES.map((id) => `<li><strong>${BEST_STREAM_MODE_LABELS[id]}</strong>: ${BEST_STREAM_DESCRIPTIONS[id]}</li>`).join('')}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${BEST_STREAM_MODES.map((id) => `<option value="${id}">${BEST_STREAM_MODE_LABELS[id]}</option>`).join('')}
            </select>
          </div>
        </section>`,
    sources: `
        <section>
          <h3>Sources</h3>
          ${SOURCES.map((s) => `
            <div class="row">
              <div>
                <label for="src-${s.id}">${s.displayName}</label>
                <span class="description">${s.description} ${s.capabilities.join(' \u00b7 ')}.</span>
              </div>
              <input id="src-${s.id}" type="checkbox" class="switch" data-source="${s.id}" />
            </div>
          `).join('')}
        </section>`,
  };
}

export function bindContentTab(root, state) {
  const bestSel = root.querySelector('select[data-field="bestStreamMode"]');
  bestSel.value = bestStreamMode(state.settings);
  bestSel.addEventListener('change', () => saveSettings({ bestStreamMode: bestStreamMode({ bestStreamMode: bestSel.value }) }));

  const explicitToggle = root.querySelector('input[data-field="showExplicitContent"]');
  explicitToggle.checked = state.settings.showExplicitContent === true;
  explicitToggle.addEventListener('change', () => setShowExplicitContent(explicitToggle.checked));

  const stopLockControls = bindComputerLockControls(root);

  for (const cb of root.querySelectorAll('input[data-source]')) {
    cb.checked = state.settings.enabledSources[cb.dataset.source] !== false;
    cb.addEventListener('change', () => setSourceEnabled(cb.dataset.source, cb.checked));
  }

  return stopLockControls;
}
