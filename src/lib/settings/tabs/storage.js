import { getState, clearCache } from '../../state.js';
import { bindShaderPackSettings } from '../../../visualizer/shader-packs-panel.js';
import { bindPackControls } from '../../packs.js';
import { bindBackupControls } from '../../backup.js';
import { STATION_IMAGES_HINT, bindStationImageControls } from '../../station-images.js';
import { getPlaylistItems, playlistsLoaded } from '../../playlists.js';
import { controlRequest } from '../../capture-client.js';
import { notifyArtPurged } from '../../computer-library.js';
import { bindLibraryPrecache } from '../precache.js';
import { runCachePurge, bindClearCache } from '../cache-clear.js';

export function renderStorageTabHtml() {
  return {
    data: `
        <section>
          <h3>Data</h3>
          <div class="row backup-row">
            <div>
              <label>Back up my data</label>
              <span id="settings-backup-note" class="description">Saves a .zip in the downloads folder with a copy of your favorites, settings, equalizer curves, song log and imported playlists, plus .m3u8 playlist files that other players can open. Playlist addresses can contain private links or account tokens, so share the backup only with people you trust.</span>
              <span id="settings-backup-status" class="description backup-status" data-backup-status role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="create-backup" aria-describedby="settings-backup-note settings-backup-status">Back up my data</button>
              <button class="btn" type="button" data-act="backup-open-folder" hidden>Open folder</button>
            </div>
          </div>
          <div class="row backup-row" data-media-packs>
            <div>
              <label>Media Packs (Share &amp; Import)</label>
              <span class="description">Share playlists, favorites and station pictures. Importing adds to your collection.</span>
            </div>
            <div class="backup-actions">
              <button type="button" class="btn" data-pack-export>Export Pack...</button>
              <button type="button" class="btn" data-pack-import>Import Pack...</button>
              <input type="file" accept=".zip" aria-label="Choose media pack" hidden />
              <button type="button" class="btn" data-pack-folder aria-describedby="pack-settings-details" hidden>Open folder</button>
            </div>
            <div id="pack-settings-status" role="status" aria-live="polite" aria-atomic="true" tabindex="-1">
              <strong class="pack-progress-heading">
                <i class="pack-spinner" aria-hidden="true"></i>
                <span id="pack-busy-title" data-pack-title></span>
              </strong>
              <div class="pack-progress-track" role="progressbar" aria-labelledby="pack-busy-title"></div>
              <span id="pack-settings-details" data-pack-details></span>
              <ul data-pack-checklist aria-label="Media pack results" aria-live="off" tabindex="0"></ul>
              <span data-pack-notice></span>
            </div>
            <dialog class="pack-dialog" aria-labelledby="pack-dialog-title">
              <form novalidate>
                <div class="pack-dialog-fields">
                  <h2 id="pack-dialog-title">Export media pack</h2>
                  <label>Pack name<input name="packName" required maxlength="80" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" /></label>
                  <label>Description (optional)<input name="description" maxlength="240" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" /></label>
                  <p class="description">Public radio and IPTV links are included. Private hosts and embedded logins are always excluded. Links with access tokens are left out by default.</p>
                  <fieldset><legend>Media types</legend>
                    ${[['radio','Radio'], ['tv','TV'], ['audio','Audio'], ['video','Video']].map(([value, label]) =>
                      `<label><input type="checkbox" name="type" value="${value}" checked /> ${label}</label>`).join('')}
                  </fieldset>
                  <fieldset><legend>Playlists</legend><div data-pack-playlists></div></fieldset>
                  <label><input type="checkbox" name="favorites" checked /> Include favorites &amp; chips</label>
                  <label><input type="checkbox" name="images" checked /> Include custom images</label>
                  <label class="pack-private"><input type="checkbox" name="include_tokens" aria-describedby="pack-token-warning" />
                    Include stream links with access tokens (private transfer only)</label>
                  <span class="description" id="pack-token-warning">Transfer Plex X-Plex-Token or signed IPTV links between your own devices. Do not share packs exported with this checked.</span>
                </div>
                <div class="pack-dialog-footer">
                  <div class="pack-dialog-feedback">
                    <p id="pack-dialog-error" class="pack-dialog-error" role="alert"></p>
                    <div data-pack-progress role="group" aria-labelledby="pack-progress-title" tabindex="-1" hidden>
                      <div class="pack-progress-heading">
                        <i class="pack-spinner" aria-hidden="true"></i>
                        <strong id="pack-progress-title">Exporting media pack...</strong>
                        <span role="timer" data-pack-elapsed></span>
                      </div>
                      <div class="pack-progress-track" role="progressbar" aria-labelledby="pack-progress-title"></div>
                    </div>
                  </div>
                  <div class="backup-actions">
                    <button type="button" class="btn" data-pack-cancel>Cancel</button>
                    <button type="submit" class="btn">Export pack</button>
                  </div>
                </div>
              </form>
            </dialog>
          </div>
        </section>`,
    storage: `
        <section>
          <h3>Storage</h3>
          <div class="row backup-row">
            <div>
              <label>Shader Packs</label>
              <span class="description" data-shader-count role="status">Checking installed shaders...</span>
              <span class="description">WebGL2 scenes for the Visualizer. Personal .glsl files go in WorldMediaWindows-data/shaders/.</span>
            </div>
            <div class="backup-actions" data-shader-actions></div>
          </div>
          <div data-shader-manager></div>
          <div class="row backup-row station-images-row" data-station-images>
            <div>
              <label>Station images</label>
              <span id="settings-station-images-note" class="description">${STATION_IMAGES_HINT}</span>
              <span id="settings-station-images-rule" class="description" data-station-images-rule></span>
              <code class="station-images-path" data-station-images-path></code>
              <span id="settings-station-images-status" class="description backup-status" data-station-images-status role="status" aria-live="polite"></span>
              <div class="station-images-problems" data-station-images-problems hidden></div>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="station-images-open" aria-describedby="settings-station-images-note">Open folder</button>
              <button class="btn" type="button" data-act="station-images-refresh" aria-describedby="settings-station-images-status">Refresh</button>
            </div>
          </div>
          <div class="row">
            <div>
              <label for="settings-cache-save">Save caches on disk</label>
              <span class="description">Keeps catalog, thumbnail, and browser media caches between launches for faster loading. Turn off to automatically clear disposable caches on exit.</span>
            </div>
            <input id="settings-cache-save" type="checkbox" class="switch" data-cache-save checked />
          </div>
          <div class="row backup-row" data-library-precache>
            <div>
              <label>Prepare library (one-touch setup)</label>
              <span id="settings-precache-note" class="description">Installs FFmpeg and MPV if needed, scans your saved folders, and pre-caches embedded artwork and audio waveforms so browsing and playback stay instant.</span>
              <progress data-precache-progress max="1" value="0" style="width:100%; max-width:360px; margin-top:6px;" hidden></progress>
              <div class="precache-meta" data-precache-meta>
                <span class="precache-badge" data-precache-ffmpeg-badge data-state="pending">
                  <svg class="precache-check-icon" data-precache-ffmpeg-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-ffmpeg-label>FFmpeg</span>
                </span>
                <span class="precache-badge" data-precache-mpv-badge data-state="pending">
                  <svg class="precache-check-icon" data-precache-mpv-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-mpv-label>MPV</span>
                </span>
                <span class="precache-badge" data-precache-done-scan data-state="pending">
                  <svg class="precache-check-icon" data-precache-scan-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-scan-label>Folders</span>
                </span>
                <span class="precache-badge" data-precache-done-artwork data-state="pending">
                  <svg class="precache-check-icon" data-precache-artwork-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-artwork-label>Artwork</span>
                </span>
                <span class="precache-badge" data-precache-done-waveforms data-state="pending">
                  <svg class="precache-check-icon" data-precache-waveforms-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-waveforms-label>Waveforms</span>
                </span>
                <span class="precache-step" data-precache-step hidden></span>
              </div>
              <span id="settings-precache-status" class="description backup-status" data-precache-status role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button class="btn btn-primary" type="button" data-act="precache-start" aria-describedby="settings-precache-note settings-precache-status">Prepare library</button>
              <button class="btn" type="button" data-act="precache-cancel" hidden>Cancel</button>
            </div>
          </div>
          <div class="row">
            <div>
              <label for="settings-cache-refresh">Catalog cache refresh</label>
              <span class="description">Shows cached Radio &amp; TV lists right away on launch, then quietly refreshes them in the background once older than this to clean out dead streams.</span>
            </div>
            <select id="settings-cache-refresh" data-cache-refresh>
              <option value="0">Every launch</option>
              <option value="1">1 hour</option>
              <option value="3">3 hours</option>
              <option value="6" selected>6 hours</option>
              <option value="12">12 hours</option>
              <option value="24">24 hours</option>
              <option value="72">3 days</option>
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-cache-age">Auto-dump old caches</label>
              <span class="description">Automatically removes cached files older than this on startup.</span>
            </div>
            <select id="settings-cache-age" data-cache-age>
              <option value="0">Off</option>
              <option value="3">3 days</option>
              <option value="7">7 days</option>
              <option value="14" selected>14 days</option>
              <option value="30">30 days</option>
              <option value="60">60 days</option>
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-cache-size">Cache size limit</label>
              <span class="description">Oldest cached files are dropped first once disposable caches exceed this size.</span>
            </div>
            <select id="settings-cache-size" data-cache-size>
              <option value="100">100 MB</option>
              <option value="250">250 MB</option>
              <option value="500" selected>500 MB</option>
              <option value="1024">1 GB</option>
              <option value="2048">2 GB</option>
              <option value="0">Unlimited</option>
            </select>
          </div>
          <div class="row backup-row">
            <div>
              <label>Purge disposable cache</label>
              <span class="description">Clears Recently Played history, catalog snapshots, cached thumbnails, and browser disk cache. Keeps favorites, playlists, settings, and saved logins.</span>
              <span class="description backup-status" data-cache-status role="status" aria-live="polite">Checking cache size...</span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="purge-cache">Purge cache</button>
            </div>
          </div>
          <div class="row">
            <div>
              <label>Reset saved profile &amp; favorites</label>
              <span class="description">Removes favorites, stream address edits, preferences, equalizer and picture settings, Recently Played history, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools are kept.</span>
            </div>
            <button class="btn btn-danger" type="button" data-act="clear-cache">Reset profile</button>
          </div>
          <p class="clear-cache-status" data-clear-cache-status role="status" aria-live="polite" hidden></p>
        </section>`,
  };
}

export function bindStorageTab(root, { tools, close }) {
  let disposed = false;
  const stopPackControls = bindPackControls(root);
  const stopShaderPacks = bindShaderPackSettings(root, document);
  bindBackupControls({
    button: root.querySelector('[data-act="create-backup"]'),
    status: root.querySelector('[data-backup-status]'),
    openButton: root.querySelector('[data-act="backup-open-folder"]'),
    isDisposed: () => disposed,
  });
  bindStationImageControls({
    path: root.querySelector('[data-station-images-path]'),
    status: root.querySelector('[data-station-images-status]'),
    openButton: root.querySelector('[data-act="station-images-open"]'),
    refreshButton: root.querySelector('[data-act="station-images-refresh"]'),
    rule: root.querySelector('[data-station-images-rule]'),
    problems: root.querySelector('[data-station-images-problems]'),
    // "Matches no station" is only judged once the playlists are known.
    knownTitles: () => (playlistsLoaded()
      ? [...getState().favorites, ...getPlaylistItems()].map((item) => item?.title)
      : null),
    isDisposed: () => disposed,
  });

  bindClearCache({
    button: root.querySelector('[data-act="clear-cache"]'),
    status: root.querySelector('[data-clear-cache-status]'),
    confirmClear: () => confirm('Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, Recently Played history, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept.'),
    clear: clearCache,
    onDone: () => close(),
    isDisposed: () => disposed,
  });

  const cacheSave = root.querySelector('[data-cache-save]');
  const cacheRefresh = root.querySelector('[data-cache-refresh]');
  const cacheAge = root.querySelector('[data-cache-age]');
  const cacheSize = root.querySelector('[data-cache-size]');
  const cacheStatus = root.querySelector('[data-cache-status]');
  const cachePurge = root.querySelector('[data-act="purge-cache"]');
  const cacheControls = [cacheSave, cacheRefresh, cacheAge, cacheSize].filter(Boolean);
  for (const ctrl of cacheControls) ctrl.disabled = true;
  let cacheReqSeq = 0;
  const formatMb = (bytes) => {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  };
  const renderCacheStats = (stats, prefix = '') => {
    if (disposed || !stats) return;
    const policy = stats.policy || {};
    if (cacheSave && typeof policy.save_caches === 'boolean') cacheSave.checked = policy.save_caches;
    if (cacheRefresh && policy.catalog_refresh_hours != null) cacheRefresh.value = String(policy.catalog_refresh_hours);
    if (cacheRefresh && typeof policy.save_caches === 'boolean') cacheRefresh.disabled = !policy.save_caches;
    if (cacheAge && policy.max_age_days != null) cacheAge.value = String(policy.max_age_days);
    if (cacheSize && policy.max_size_mb != null) cacheSize.value = String(policy.max_size_mb);
    const summary = `${formatMb(stats.total_bytes)} cached (App & artwork: ${formatMb(stats.app_cache_bytes)} \u00b7 Browser: ${formatMb(stats.browser_cache_bytes)}).`;
    if (cacheStatus) cacheStatus.textContent = prefix ? `${prefix} ${summary}` : summary;
    precacheControl.syncSaveCachesState();
  };
  const refreshCacheStatus = async () => {
    const seq = ++cacheReqSeq;
    try {
      const data = await controlRequest('/api/v1/cache/status');
      if (disposed || seq !== cacheReqSeq) return;
      for (const ctrl of cacheControls) ctrl.disabled = false;
      renderCacheStats(data);
    } catch (_) {
      if (!disposed && seq === cacheReqSeq && cacheStatus) cacheStatus.textContent = 'Cache status unavailable.';
    }
  };
  const saveCachePolicyChange = async () => {
    const seq = ++cacheReqSeq;
    try {
      const res = await controlRequest('/api/v1/cache/policy', {
        method: 'POST',
        body: {
          save_caches: Boolean(cacheSave?.checked),
          catalog_refresh_hours: Number(cacheRefresh?.value ?? 6),
          max_age_days: Number(cacheAge?.value || 0),
          max_size_mb: Number(cacheSize?.value || 0),
        },
      });
      if (disposed || seq !== cacheReqSeq) return;
      if (!cacheSave?.checked) notifyArtPurged();
      const note = res?.removed_files > 0 ? `Pruned ${res.removed_files} files (${formatMb(res.freed_bytes)}).` : 'Policy saved.';
      renderCacheStats(res?.stats, note);
      void precacheControl.refresh();
    } catch (_) {
      if (!disposed && seq === cacheReqSeq && cacheStatus) cacheStatus.textContent = 'Could not update cache settings.';
    }
  };
  cacheSave?.addEventListener('change', saveCachePolicyChange);
  cacheRefresh?.addEventListener('change', saveCachePolicyChange);
  cacheAge?.addEventListener('change', saveCachePolicyChange);
  cacheSize?.addEventListener('change', saveCachePolicyChange);
  cachePurge?.addEventListener('click', async () => {
    if (!cachePurge || cachePurge.disabled) return;
    const seq = ++cacheReqSeq;
    cachePurge.disabled = true;
    try {
      await runCachePurge({
        status: cacheStatus,
        isCurrent: () => !disposed && seq === cacheReqSeq,
        onPurged(res) {
          notifyArtPurged();
          void precacheControl.refresh();
          renderCacheStats(res?.stats, `Purged ${res?.removed_files || 0} files (${formatMb(res?.freed_bytes || 0)}).`);
        },
      });
    } finally {
      if (!disposed) cachePurge.disabled = false;
    }
  });
  const precacheControl = bindLibraryPrecache({
    startButton: root.querySelector('[data-act="precache-start"]'),
    cancelButton: root.querySelector('[data-act="precache-cancel"]'),
    progress: root.querySelector('[data-precache-progress]'),
    statusEl: root.querySelector('[data-precache-status]'),
    metaEl: root.querySelector('[data-precache-meta]'),
    ffmpegBadge: root.querySelector('[data-precache-ffmpeg-badge]'),
    ffmpegCheckEl: root.querySelector('[data-precache-ffmpeg-check]'),
    ffmpegLabelEl: root.querySelector('[data-precache-ffmpeg-label]'),
    mpvBadge: root.querySelector('[data-precache-mpv-badge]'),
    mpvCheckEl: root.querySelector('[data-precache-mpv-check]'),
    mpvLabelEl: root.querySelector('[data-precache-mpv-label]'),
    onMpvChange: tools.refreshMpv,
    doneScanBadge: root.querySelector('[data-precache-done-scan]'),
    doneArtworkBadge: root.querySelector('[data-precache-done-artwork]'),
    doneWaveformsBadge: root.querySelector('[data-precache-done-waveforms]'),
    scanCheckEl: root.querySelector('[data-precache-scan-check]'),
    artworkCheckEl: root.querySelector('[data-precache-artwork-check]'),
    waveformsCheckEl: root.querySelector('[data-precache-waveforms-check]'),
    stepEl: root.querySelector('[data-precache-step]'),
    isSaveCachesEnabled: () => (cacheSave ? Boolean(cacheSave.checked) : true),
    getDestination: tools.selectedDestination,
    onFfmpegStatus: () => { if (!disposed) void tools.refreshToolStatus(); },
    onFinished: () => { if (!disposed) void refreshCacheStatus(); },
    isDisposed: () => disposed,
  });
  tools.connectPrecache(precacheControl);
  void refreshCacheStatus();
  void precacheControl.refresh();

  return {
    stopPackControls,
    stopShaderPacks,
    destroy() {
      disposed = true;
      precacheControl.destroy();
    },
  };
}
