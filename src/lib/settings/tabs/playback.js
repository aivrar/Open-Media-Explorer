import { getState, saveSettings, subscribe } from '../../state.js';
import { loudnessStatus, manualLoudness } from '../../loudness-schedule.js';
import {
  LEVELLING_MODES, LEVELLING_PREAMP_MIN, LEVELLING_PREAMP_MAX, levellingMode, levellingPreamp,
} from '../../computer-levelling.js';
import {
  PROCESSOR_LIMIT_MAX, PROCESSOR_LIMIT_MIN, PROCESSOR_LIMIT_STEP, PROCESSOR_USE_LABELS, PROCESSOR_USE_LEVELS,
} from '../../processor-budget.js';
import { PROCESSOR_USE_HINT, bindProcessorUse } from '../processor.js';

export function renderPlaybackTabHtml() {
  return {
    playback: `
        <section>
          <h3>Playback</h3>
          <div class="row">
            <div>
              <label for="settings-skip-buttons">10-second skip buttons in player bar</label>
              <span class="description" id="settings-skip-buttons-hint">Show -10s and +10s together after Stop for seekable audio, video, and Browser media.</span>
            </div>
            <input id="settings-skip-buttons" type="checkbox" class="switch" data-field="showSkipButtons" aria-describedby="settings-skip-buttons-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-video-flip-button">Horizontal video flip button in player bar</label>
              <span class="description" id="settings-video-flip-button-hint">Show a mirror toggle beside the sound meter to flip video horizontally for local video, IPTV, and Browser video.</span>
            </div>
            <input id="settings-video-flip-button" type="checkbox" class="switch" data-field="showVideoFlipButton" aria-describedby="settings-video-flip-button-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-browser-fullscreen">Browser video full screen</label>
              <span class="description" id="settings-browser-fullscreen-hint">Fill the Browser tab or the entire monitor. Press Esc to exit.</span>
            </div>
            <select id="settings-browser-fullscreen" data-field="browserVideoFullscreen" aria-describedby="settings-browser-fullscreen-hint">
              <option value="in-app">In app</option>
              <option value="whole-screen">Whole screen</option>
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-keep-awake">Keep monitor awake during playback</label>
              <span class="description" id="settings-keep-awake-hint">Keep your screen from sleeping while media or the Visualizer plays. Turn off to follow Windows display sleep (pair with the Sleep timer in the top bar for bedtime TV).</span>
            </div>
            <input id="settings-keep-awake" type="checkbox" class="switch" data-field="keepMonitorAwake" aria-describedby="settings-keep-awake-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-sleep-monitor-off">Turn off monitor when Sleep timer ends</label>
              <span class="description" id="settings-sleep-monitor-off-hint">After the Sleep timer fades out and pauses playback, immediately put the monitor to sleep.</span>
            </div>
            <input id="settings-sleep-monitor-off" type="checkbox" class="switch" data-field="sleepTimerTurnOffMonitor" aria-describedby="settings-sleep-monitor-off-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-volume-levelling">Volume levelling</label>
              <span class="description" id="settings-volume-levelling-hint">Evens out loudness between songs from your computer. Album keeps the loudness differences inside an album.</span>
            </div>
            <select id="settings-volume-levelling" data-field="volumeLevelling" aria-describedby="settings-volume-levelling-hint">
              ${Object.entries(LEVELLING_MODES).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({ length: LEVELLING_PREAMP_MAX - LEVELLING_PREAMP_MIN + 1 }, (_, index) => {
                const db = LEVELLING_PREAMP_MIN + index;
                return `<option value="${db}">${db > 0 ? '+' : ''}${db} dB</option>`;
              }).join('')}
            </select>
          </div>
          <div class="row">
            <div><label for="night-mode">Loudness leveling (Night mode)</label>
              <span class="description" id="night-mode-hint">Smooths loud spikes and quiet passages across IPTV, radio, and local audio for late-night listening. Also toggleable next to Mute.</span></div>
            <input id="night-mode" type="checkbox" class="switch" aria-describedby="night-mode-hint" />
          </div>
          <div class="row"><label for="night-schedule">Automatic night schedule</label>
            <input id="night-schedule" type="checkbox" class="switch" /></div>
          <div class="row"><label for="night-start">Start time</label><input id="night-start" type="time" /></div>
          <div class="row"><label for="night-end">End time</label><input id="night-end" type="time" /></div>
        </section>`,
    processor: `
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${PROCESSOR_USE_HINT}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${PROCESSOR_USE_LEVELS.map((id) => `<option value="${id}">${PROCESSOR_USE_LABELS[id]}</option>`).join('')}
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-processor-limit">Limit (% of the whole processor)</label>
              <span class="processor-limit-hints" data-processor-limit-hints><span class="description" id="settings-processor-limit-hint" data-processor-limit-hint></span><span class="description processor-limit-note" role="status" data-processor-limit-note></span></span>
            </div>
            <input id="settings-processor-limit" type="number" data-field="processorLimit" aria-describedby="settings-processor-limit-hint"
              min="${PROCESSOR_LIMIT_MIN}" max="${PROCESSOR_LIMIT_MAX}" step="${PROCESSOR_LIMIT_STEP}" inputmode="numeric" autocomplete="off" />
          </div>
        </section>`,
  };
}

export function bindPlaybackTab(root, state) {
  const browserFullscreen = root.querySelector('[data-field="browserVideoFullscreen"]');
  browserFullscreen?.addEventListener('change', () => saveSettings({ browserVideoFullscreen: browserFullscreen.value }));
  const skipButtons = root.querySelector('input[data-field="showSkipButtons"]');
  skipButtons?.addEventListener('change', () => saveSettings({ showSkipButtons: skipButtons.checked }));
  const videoFlipButton = root.querySelector('input[data-field="showVideoFlipButton"]');
  videoFlipButton?.addEventListener('change', () => saveSettings({ showVideoFlipButton: videoFlipButton.checked }));
  const keepAwakeToggle = root.querySelector('input[data-field="keepMonitorAwake"]');
  keepAwakeToggle?.addEventListener('change', () => saveSettings({ keepMonitorAwake: keepAwakeToggle.checked }));
  const sleepMonitorOffToggle = root.querySelector('input[data-field="sleepTimerTurnOffMonitor"]');
  sleepMonitorOffToggle?.addEventListener('change', () => saveSettings({ sleepTimerTurnOffMonitor: sleepMonitorOffToggle.checked }));
  const levellingSel = root.querySelector('[data-field="volumeLevelling"]');
  const preampSel = root.querySelector('[data-field="levellingPreamp"]');
  const preampRow = root.querySelector('[data-levelling-preamp]');
  const nightMode = root.querySelector('#night-mode');
  const nightSchedule = root.querySelector('#night-schedule');
  const nightStart = root.querySelector('#night-start');
  const nightEnd = root.querySelector('#night-end');
  nightMode.addEventListener('change', () => saveSettings(manualLoudness(getState().settings, nightMode.checked)));
  nightSchedule.addEventListener('change', () => saveSettings({
    loudnessScheduleEnabled: nightSchedule.checked, loudnessOverrideUntil: 0,
  }));
  for (const [input, field] of [[nightStart, 'loudnessScheduleStart'], [nightEnd, 'loudnessScheduleEnd']]) {
    input.addEventListener('change', () => saveSettings({ [field]: input.value, loudnessOverrideUntil: 0 }));
  }
  const unsubscribeNight = subscribe('loudness-change', (enabled) => { nightMode.checked = enabled; });
  function syncPlaybackControls(settings) {
    if (browserFullscreen) browserFullscreen.value = settings.browserVideoFullscreen;
    if (keepAwakeToggle) keepAwakeToggle.checked = settings.keepMonitorAwake !== false;
    if (skipButtons) skipButtons.checked = settings.showSkipButtons !== false;
    if (videoFlipButton) videoFlipButton.checked = settings.showVideoFlipButton !== false;
    if (sleepMonitorOffToggle) sleepMonitorOffToggle.checked = settings.sleepTimerTurnOffMonitor === true;
    nightMode.checked = loudnessStatus(settings).enabled;
    nightSchedule.checked = settings.loudnessScheduleEnabled;
    nightStart.value = settings.loudnessScheduleStart;
    nightEnd.value = settings.loudnessScheduleEnd;
    nightStart.disabled = nightEnd.disabled = !nightSchedule.checked;
    levellingSel.value = levellingMode(settings);
    preampSel.value = String(levellingPreamp(settings));
    preampRow.hidden = levellingSel.value === 'off';
  }
  syncPlaybackControls(state.settings);
  const unsubscribePlayback = subscribe('settings-change', syncPlaybackControls);
  levellingSel.addEventListener('change', () => saveSettings({ volumeLevelling: levellingSel.value }));
  preampSel.addEventListener('change', () => saveSettings({ levellingPreamp: Number(preampSel.value) }));

  bindProcessorUse(root, state.settings);

  return { unsubscribePlayback, unsubscribeNight };
}
