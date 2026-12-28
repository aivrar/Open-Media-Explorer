import { saveSettings, subscribe } from '../../state.js';
import { clearCachedUpdateCheck, getCachedUpdateCheck, subscribeUpdateStatus } from '../../update-status.js';
import { SOURCES } from '../../sources.js';
import { flushProfileHandoff } from '../../profile-transfer.js';
import { controlRequest } from '../../capture-client.js';

export function renderAboutTabHtml(VERSION) {
  return {
    about: `
        <section>
          <h3>About</h3>
          <div class="row">
            <span>Get to know Open Media Explorer</span>
            <button class="btn" type="button" data-act="guided-tour">Guided tour</button>
          </div>
          <div class="row backup-row" data-settings-updates>
            <div>
              <label>Updates</label>
              <span class="description">Checks GitHub for a newer release of Open Media Explorer. Runs on demand, or automatically when the app opens if enabled below.</span>
              <progress id="setting-update-progress" max="1" value="0" style="width:100%; max-width:360px; margin-top:6px;" hidden></progress>
              <span class="description backup-status" data-update-status role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="check-updates">Check for updates</button>
              <button class="btn btn-primary" id="setting-update-install" type="button" hidden>Update</button>
              <button class="btn" id="setting-update-cancel" type="button" hidden>Cancel</button>
              <a class="btn" data-update-link href="https://github.com/aivrar/Open-Media-Explorer/releases/latest" target="_blank" rel="noreferrer" hidden>View release</a>
            </div>
          </div>
          <div class="row">
            <div>
              <label for="setting-check-updates-startup">Check for updates on open</label>
              <span class="description">Automatically check GitHub once when Open Media Explorer opens and show a topbar indicator when a newer release is available.</span>
            </div>
            <input id="setting-check-updates-startup" class="switch" type="checkbox" role="switch" data-field="checkUpdatesOnStartup" />
          </div>
          <div style="font-size: 13px; color: var(--text-dim); line-height: 1.55;">
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${VERSION} \u2014 A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${SOURCES.map((source) => `<li>${source.displayName} \u2014 ${source.description}</li>`).join('')}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>`,
  };
}

export function bindAboutTab(root, state, { bindUpdateCheck, isDisposed, onRefreshed }) {
  const startupToggle = root.querySelector('#setting-check-updates-startup');
  startupToggle.checked = state.settings.checkUpdatesOnStartup === true;
  startupToggle.addEventListener('change', () => saveSettings({ checkUpdatesOnStartup: startupToggle.checked }));
  const unsubscribeStartupToggle = subscribe('settings-change', (settings) => {
    startupToggle.checked = settings.checkUpdatesOnStartup === true;
  });
  const checkUpdates = root.querySelector('[data-act="check-updates"]');
  const updateCheck = bindUpdateCheck({
    initialCheck: getCachedUpdateCheck()?.result || null,
    onCheckError: clearCachedUpdateCheck,
    subscribeCheck: subscribeUpdateStatus,
    button: checkUpdates,
    status: root.querySelector('[data-update-status]'),
    link: root.querySelector('[data-update-link]'),
    installButton: root.querySelector('#setting-update-install'),
    cancelButton: root.querySelector('#setting-update-cancel'),
    progress: root.querySelector('#setting-update-progress'),
    getStatus: () => controlRequest('/api/v1/updates/status', { method: 'GET' }),
    startDownload: () => controlRequest('/api/v1/updates/download', { method: 'POST', body: {} }),
    cancelDownload: () => controlRequest('/api/v1/updates/cancel', { method: 'POST', body: {} }),
    flushProfile: flushProfileHandoff,
    applyUpdate: () => controlRequest('/api/v1/updates/apply', { method: 'POST', body: {} }),
    isDisposed,
  });
  void updateCheck.refresh().then(onRefreshed);
  return { checkUpdates, unsubscribeStartupToggle, updateCheck };
}
