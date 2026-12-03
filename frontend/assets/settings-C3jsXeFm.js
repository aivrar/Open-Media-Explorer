import{Dt as Je,H as et,L as u,Mi as tt,O as at,U as st,Un as it,Ur as ot,W as Z,Xn as nt,Yn as rt,Zr as lt,_ as I,_t as ct,c as dt,dt as ut,fi as Fe,ft as he,gr as pt,gt as ht,ht as vt,i as ft,ji as gt,li as Oe,n as bt,r as mt,ui as yt,vr as St}from"./state-CsuaZSvb.js";import{n as _e}from"./sources-CHWSTLyT.js";import{F as xe,_ as wt,b as kt,d as qe,f as de,g as Et,h as Ct,m as Lt,p as Te,v as _t,x as Ne,y as xt}from"./index-CFqMipdE.js";import{n as F}from"./capture-client-DfRAPOB9.js";import{n as $e}from"./tuner-background-EOGP5WUB.js";import{C as Pe,b as Be,y as Ae}from"./stream-quality-BCS7UeAR.js";import{d as Me,f as Re,n as qt,p as Tt,r as $t}from"./processor-budget-CxltLoGI.js";var Pt="/api/v1/backup/create",Bt="Back up my data",At="Creating backup…",Mt="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Rt="Backup failed: the backup could not be created.";function Ue(a={}){return F(Pt,{...a,method:"POST",body:{}})}function ue(a){const i=Number(a);return Number.isInteger(i)&&i>0?i:0}function pe(a,i,t){return`${a} ${a===1?i:t}`}function zt(a){const i=typeof a?.name=="string"&&a.name?a.name:"backup file",t=a?.summary||{};let p=`Backup saved: ${i} (${pe(ue(t.favorites),"favorite","favorites")}, ${pe(ue(t.playlists),"playlist","playlists")})`;const c=ue(t.favorites_skipped);return c&&(p+=`. ${pe(c,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${c===1?"it":"them"} out`),p}var ve=class extends Error{constructor(a){super(Mt),this.name="BackupFlushError",this.cause=a}};async function It({flush:a=Oe,create:i=Ue,suspend:t=Fe}={}){const p=t();try{let c;try{c=await a()}catch(h){throw new ve(h)}if(c?.saved!==!0)throw new ve(null);return await i()}finally{p()}}function Ft(a){if(a instanceof ve)return a.message;const i=typeof a?.message=="string"?a.message.trim():"";return i?`Backup failed: ${i}`:Rt}function Ot({button:a,status:i,openButton:t,flush:p=Oe,create:c=Ue,openFolder:h=Ne,isDisposed:l=()=>!1}){let n=!1;t.hidden=!0;function f(d,g){i.textContent=d,i.dataset.state=g}async function y(){if(!n){n=!0,a.disabled=!0,a.textContent=At,t.hidden=!0,f("","checking");try{const d=await It({flush:p,create:c});if(l())return;f(zt(d),"ready"),t.hidden=!1}catch(d){if(l())return;f(Ft(d),"error")}finally{n=!1,l()||(a.disabled=!1,a.textContent=Bt)}}}async function v(){t.disabled=!0;try{await h()}catch(d){if(l())return;f(`The folder could not be opened: ${typeof d?.message=="string"&&d.message.trim()?d.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return a.addEventListener("click",()=>{y()}),t.addEventListener("click",()=>{v()}),{backUp:y,open:v}}var Nt={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},De="0.2.2";function Ut(){const a=I(),i=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" aria-describedby="settings-description">
      <div class="modal-header">
        <div><h2 id="settings-title">Settings</h2><span id="settings-description" class="sr-only">World Media preferences, capture storage, and recording tools.</span></div>
        <button class="icon-btn" type="button" data-act="close" aria-label="Close Settings">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="modal-body">
        <section>
          <h3>Appearance</h3>
          <div class="row">
            <div>
              <label for="settings-theme">Theme</label>
              <span class="description">Updates immediately. System follows Windows dark/light mode.</span>
            </div>
            <select id="settings-theme" data-field="theme">
              ${Je.map(({id:e,label:s})=>`<option value="${e}">${s}</option>`).join("")}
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
              ${bt.map(e=>`<option value="${e}">${mt[e]}</option>`).join("")}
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
              ${vt.map(e=>`<option value="${e}">${ht[e]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${$e.label}</label>
              <span class="description">${$e.description}</span>
            </div>
            <input id="settings-tuner-visualizer" type="checkbox" class="switch" data-field="tunerVisualizerBackground" />
          </div>`}
          <div class="row">
            <label for="settings-now-playing-background-blur">Now Playing background blur</label>
            <select id="settings-now-playing-background-blur" data-field="nowPlayingBackgroundBlur">
              ${Object.entries(ft).map(([e,s])=>`<option value="${e}">${s}</option>`).join("")}
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-now-playing-wikipedia">Wikipedia info on Now Playing</label>
              <span class="description">Shows a subtle, scrollable Wikipedia summary for the artist, film or station on the Now Playing tab.</span>
            </div>
            <input id="settings-now-playing-wikipedia" type="checkbox" class="switch" data-field="nowPlayingWikipedia" />
          </div>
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
              <span class="description">Shows per-source status labels (Pull, Wait, Done, Live, Stale), boxed source names and license notes, and on station cards the stream format and bitrate (such as MP3 · 128 kbps) once a station has played or its directory lists them. Off keeps the screen simpler; a source's status and a station's format and bitrate still show on hover.</span>
            </div>
            <input id="settings-tech-details" type="checkbox" class="switch" data-field="showTechnicalDetails" />
          </div>
          <fieldset class="settings-tabs-shown">
            <legend>Tabs shown</legend>
            ${Object.entries(ut).map(([e,s])=>`
              <div class="row">
                <label for="settings-tab-${e}">${s}</label>
                <input id="settings-tab-${e}" type="checkbox" role="switch" class="switch" data-show-tab="${e}"${e==="library"?" disabled":""} />
              </div>
            `).join("")}
          </fieldset>
        </section>
        <section>
          <h3>Playback</h3>
          <div class="row">
            <div>
              <label for="settings-volume-levelling">Volume levelling</label>
              <span class="description" id="settings-volume-levelling-hint">Evens out loudness between songs from your computer. Album keeps the loudness differences inside an album.</span>
            </div>
            <select id="settings-volume-levelling" data-field="volumeLevelling" aria-describedby="settings-volume-levelling-hint">
              ${Object.entries(it).map(([e,s])=>`<option value="${e}">${s}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(e,s)=>{const o=-12+s;return`<option value="${o}">${o>0?"+":""}${o} dB</option>`}).join("")}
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
        </section>
        <section data-content-settings>
          <h3>Content</h3>
          <div class="row">
            <div>
              <label for="settings-show-explicit">Show explicit/NSFW content</label>
              <span class="description">Off by default. Marked items stay hidden until you deliberately enable this setting.</span>
            </div>
            <input id="settings-show-explicit" type="checkbox" class="switch" data-field="showExplicitContent" />
          </div>
          <div class="row">
            <div>
              <label for="settings-best-stream">Pick the best stream</label>
              <div class="description" id="settings-best-stream-hint">
                When a station or channel lists several streams:
                <ul>
                  ${Ae.map(e=>`<li><strong>${Be[e]}</strong>: ${Nt[e]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Ae.map(e=>`<option value="${e}">${Be[e]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${jt}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${$t.map(e=>`<option value="${e}">${qt[e]}</option>`).join("")}
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-processor-limit">Limit (% of the whole processor)</label>
              <span class="processor-limit-hints" data-processor-limit-hints><span class="description" id="settings-processor-limit-hint" data-processor-limit-hint></span><span class="description processor-limit-note" role="status" data-processor-limit-note></span></span>
            </div>
            <input id="settings-processor-limit" type="number" data-field="processorLimit" aria-describedby="settings-processor-limit-hint"
              min="2" max="80" step="1" inputmode="numeric" />
          </div>
        </section>
        <section data-server-settings>
          <h3>Local server</h3>
          <div class="row">
            <div>
              <label for="settings-server-port">Local port</label>
              <span class="description">Used only by World Media's localhost server. Your profile follows a saved port change; common development ports are avoided by default.</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; justify-content:flex-end;">
              <input id="settings-server-port" type="number" min="1024" max="65535" step="1" inputmode="numeric" aria-describedby="settings-server-port-status" />
              <button class="btn" type="button" data-act="save-server-port">Save for next launch</button>
            </div>
          </div>
          <p id="settings-server-port-status" class="description" data-server-port-status role="status" aria-live="polite">Checking current port…</p>
        </section>
        <section data-capture-settings>
          <h3>Capture &amp; storage</h3>
          <p class="tool-disclosure">
            Finite originals download beside the app. Live recording uses a separate upstream connection;
            turn Recorder off to reserve network and processor for smoother playback. The EQ curve active when a
            recording starts is baked into its audio. Stop recording finalizes MP3 audio or H.264/AAC MP4 video.
            A read-only portable folder disables media downloads; choose LocalAppData explicitly for managed
            FFmpeg tools. Capture only content you have permission to save.
          </p>
          <div class="row">
            <div>
              <label for="settings-recording-enabled">Recorder</label>
              <span class="description">Turn off to prevent new recordings and stop an active recording, giving playback more bandwidth and processor while recording would otherwise be active. An idle recorder uses essentially none. Downloads remain available.</span>
            </div>
            <input id="settings-recording-enabled" type="checkbox" class="switch" data-field="recordingEnabled" />
          </div>
          <div class="row">
            <div>
              <label for="recording-quality">Recording quality</label>
              <span class="description">Applies immediately to the next audio or video recording.</span>
            </div>
            <select id="recording-quality" data-field="recordingQuality">
              <option value="compact">Compact — 96 kbps / 480p</option>
              <option value="balanced">Balanced — 160 kbps / 720p</option>
              <option value="high">High — 256 kbps / 1080p</option>
            </select>
          </div>
          <div class="runtime-card" data-runtime-card aria-live="polite">
            <div class="runtime-path"><span>Portable root</span><code data-runtime-portable>Checking…</code></div>
            <div class="runtime-path"><span>Downloads</span><code data-runtime-downloads>Checking…</code></div>
            <div class="runtime-path"><span>FFmpeg tools</span><code data-runtime-tools>Checking…</code></div>
            <div class="runtime-card-footer">
              <span class="tool-status" data-runtime-writable>Checking writability</span>
              <button class="btn" type="button" data-act="open-downloads">Open downloads</button>
            </div>
          </div>
        </section>
        <section data-ffmpeg-section>
          <h3>Recording tools</h3>
          <div class="tool-card">
            <div class="tool-card-head">
              <div>
                <label>FFmpeg</label>
                <span class="description" data-ffmpeg-summary>Checking for a capable installation...</span>
              </div>
              <span class="tool-status" data-ffmpeg-state role="status" aria-live="polite">Checking</span>
            </div>
            <div class="tool-detail" data-ffmpeg-detail></div>
            <div class="tool-progress" data-ffmpeg-progress hidden>
              <span data-ffmpeg-progress-bar></span>
            </div>
            <p class="tool-disclosure">
              Managed install: <strong>${Te}</strong> from
              <a href="https://github.com/${de}" target="_blank" rel="noreferrer">${de}</a>
              (${qe}). This GPL build is downloaded only after confirmation, verified against
              GitHub's SHA-256 digest, and includes its license and source record.
              <a href="https://ffmpeg.org/legal.html" target="_blank" rel="noreferrer">FFmpeg legal information</a>.
            </p>
            <div class="tool-actions">
              <select data-ffmpeg-destination aria-label="FFmpeg installation destination">
                <option value="portable">Portable - next to this app</option>
                <option value="LocalAppData">LocalAppData - per-user fallback</option>
              </select>
              <button class="btn btn-primary" type="button" data-act="ffmpeg-install">Install managed copy</button>
              <button class="btn" type="button" data-act="ffmpeg-repair" hidden>Repair</button>
              <button class="btn" type="button" data-act="ffmpeg-cancel" hidden>Cancel</button>
              <button class="btn btn-danger" type="button" data-act="ffmpeg-remove" hidden>Remove managed copy</button>
            </div>
            <span class="description" data-ffmpeg-destination-note></span>
          </div>
        </section>
        <section>
          <h3>Sources</h3>
          ${_e.map(e=>`
            <div class="row">
              <div>
                <label for="src-${e.id}">${e.displayName}</label>
                <span class="description">${e.description} ${e.capabilities.join(" · ")}.</span>
              </div>
              <input id="src-${e.id}" type="checkbox" class="switch" data-source="${e.id}" />
            </div>
          `).join("")}
        </section>
        <section>
          <h3>Storage</h3>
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
          <div class="row backup-row station-images-row" data-station-images>
            <div>
              <label>Station images</label>
              <span id="settings-station-images-note" class="description">${pt}</span>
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
              <span class="description">Clears catalog snapshots, cached thumbnails, and browser disk cache without touching favorites, playlists, settings, or saved logins.</span>
              <span class="description backup-status" data-cache-status role="status" aria-live="polite">Checking cache size...</span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="purge-cache">Purge cache</button>
            </div>
          </div>
          <div class="row">
            <div>
              <label>Reset saved profile &amp; favorites</label>
              <span class="description">Removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools are kept.</span>
            </div>
            <button class="btn btn-danger" type="button" data-act="clear-cache">Reset profile</button>
          </div>
          <p class="clear-cache-status" data-clear-cache-status role="status" aria-live="polite" hidden></p>
        </section>
        <section>
          <h3>About</h3>
          <div class="row backup-row">
            <div>
              <label>Updates</label>
              <span class="description">Checks GitHub for a newer release of Open Media Explorer. Only runs when you press this button.</span>
              <span class="description backup-status" data-update-status role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="check-updates">Check for updates</button>
              <a class="btn btn-primary" data-update-link href="https://github.com/aivrar/Open-Media-Explorer/releases/latest" target="_blank" rel="noreferrer" hidden>View release</a>
            </div>
          </div>
          <div style="font-size: 13px; color: var(--text-dim); line-height: 1.55;">
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${De} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${_e.map(e=>`<li>${e.displayName} — ${e.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const p=t.querySelector('select[data-field="theme"]');p.value=a.settings.theme,p.addEventListener("change",()=>u({theme:p.value}));const c=t.querySelector('select[data-field="defaultMode"]');c.value=a.settings.defaultMode,c.addEventListener("change",()=>u({defaultMode:c.value}));const h=t.querySelector('select[data-field="libraryCardSize"]');h.value=at(a.settings.libraryCardSize),h.addEventListener("change",()=>u({libraryCardSize:h.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=a.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>u({hideFavoriteMoveButtons:l.checked}));const n=t.querySelector('select[data-field="tunerCardSize"]');n.value=ct(a.settings.tunerCardSize),n.addEventListener("change",()=>u({tunerCardSize:n.value}));const f=t.querySelectorAll("input[data-show-tab]"),y=t.querySelector('[data-act="processor-about"]');function v(e){for(const s of f)s.checked=he(s.dataset.showTab,e);y.hidden=!he("about",e)}v(a.settings);for(const e of f)e.disabled||e.addEventListener("change",()=>u({tabsShown:{...I().settings.tabsShown,[e.dataset.showTab]:e.checked}}));const d=Z("settings-change",v),g=t.querySelector('input[data-field="tunerVisualizerBackground"]');let O=null;g&&(g.checked=a.settings.tunerVisualizerBackground===!0,g.addEventListener("change",()=>u({tunerVisualizerBackground:g.checked})),O=Z("settings-change",e=>{g.checked=e.tunerVisualizerBackground===!0}));const S=t.querySelector('select[data-field="nowPlayingBackgroundBlur"]');S.value=a.settings.nowPlayingBackgroundBlur,S.addEventListener("change",()=>u({nowPlayingBackgroundBlur:S.value}));const L=t.querySelector('input[data-field="nowPlayingWikipedia"]');L.checked=a.settings.nowPlayingWikipedia!==!1,L.addEventListener("change",()=>u({nowPlayingWikipedia:L.checked}));const b=t.querySelector('input[data-field="soundMeter"]');b.checked=a.settings.soundMeter!==!1,b.addEventListener("change",()=>u({soundMeter:b.checked}));const X=t.querySelector('select[data-field="bestStreamMode"]');X.value=Pe(a.settings),X.addEventListener("change",()=>u({bestStreamMode:Pe({bestStreamMode:X.value})}));const N=t.querySelector('[data-field="volumeLevelling"]'),J=t.querySelector('[data-field="levellingPreamp"]'),He=t.querySelector("[data-levelling-preamp]"),U=t.querySelector("#night-mode"),D=t.querySelector("#night-schedule"),ee=t.querySelector("#night-start"),te=t.querySelector("#night-end");U.addEventListener("change",()=>u(tt(I().settings,U.checked))),D.addEventListener("change",()=>u({loudnessScheduleEnabled:D.checked,loudnessOverrideUntil:0}));for(const[e,s]of[[ee,"loudnessScheduleStart"],[te,"loudnessScheduleEnd"]])e.addEventListener("change",()=>u({[s]:e.value,loudnessOverrideUntil:0}));const We=Z("loudness-change",e=>{U.checked=e});function fe(e){U.checked=gt(e).enabled,D.checked=e.loudnessScheduleEnabled,ee.value=e.loudnessScheduleStart,te.value=e.loudnessScheduleEnd,ee.disabled=te.disabled=!D.checked,N.value=rt(e),J.value=String(nt(e)),He.hidden=N.value==="off"}fe(a.settings);const je=Z("settings-change",fe);N.addEventListener("change",()=>u({volumeLevelling:N.value})),J.addEventListener("change",()=>u({levellingPreamp:Number(J.value)})),Yt(t,a.settings);const ae=t.querySelector('input[data-field="showTechnicalDetails"]');ae.checked=a.settings.showTechnicalDetails===!0,ae.addEventListener("change",()=>u({showTechnicalDetails:ae.checked}));const se=t.querySelector('input[data-field="showExplicitContent"]');se.checked=a.settings.showExplicitContent===!0,se.addEventListener("change",()=>et(se.checked));const q=t.querySelector('input[data-field="recordingEnabled"]');q.checked=a.settings.recordingEnabled!==!1;const T=t.querySelector('select[data-field="recordingQuality"]');T.value=a.settings.recordingQuality,T.disabled=!q.checked,q.addEventListener("change",()=>{T.disabled=!q.checked,u({recordingEnabled:q.checked})}),T.addEventListener("change",()=>u({recordingQuality:T.value}));for(const e of t.querySelectorAll("input[data-source]"))e.checked=a.settings.enabledSources[e.dataset.source]!==!1,e.addEventListener("change",()=>st(e.dataset.source,e.checked));const $=t.querySelector("[data-ffmpeg-destination]"),ge=t.querySelector("[data-ffmpeg-summary]"),P=t.querySelector("[data-ffmpeg-state]"),Ve=t.querySelector("[data-ffmpeg-detail]"),Ge=t.querySelector("[data-ffmpeg-progress]"),Ke=t.querySelector("[data-ffmpeg-progress-bar]"),H=t.querySelector('[data-act="ffmpeg-install"]'),W=t.querySelector('[data-act="ffmpeg-repair"]'),j=t.querySelector('[data-act="ffmpeg-cancel"]'),V=t.querySelector('[data-act="ffmpeg-remove"]'),ie=t.querySelector("[data-ffmpeg-destination-note]"),be=t.querySelector("[data-runtime-portable]"),me=t.querySelector("[data-runtime-downloads]"),ye=t.querySelector("[data-runtime-tools]"),E=t.querySelector("[data-runtime-writable]"),oe=t.querySelector('[data-act="open-downloads"]'),B=t.querySelector("#settings-server-port"),ne=t.querySelector('[data-act="save-server-port"]'),m=t.querySelector("[data-server-port-status]");let G=0,re=null,r=!1;function le(){return $.value}function Se(e){const s=le()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${e} ${Te} from ${de}?

Download size: ${qe}.
Destination: ${s}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function we(e){if(r)return;re=e;const s=e.state==="installing",o=e.state.charAt(0).toUpperCase()+e.state.slice(1);P.textContent!==o&&(P.textContent=o),P.dataset.state=e.state,ge.textContent=e.state==="ready"?`${e.source} toolchain is ready for recording.`:e.actionable_reason||e.error?.message||"A capable FFmpeg toolchain is not available.",Ve.textContent=[e.version,e.ffmpeg_path].filter(Boolean).join(" | "),Ge.hidden=!s,Ke.style.width=`${Math.round((e.progress||0)*100)}%`,H.disabled=s,$.disabled=s,W.hidden=s||!["error","cancelled"].includes(e.state),j.hidden=!s,V.hidden=!(e.managed&&["portable","LocalAppData"].includes(e.source))||s,s&&Ye()}function ke(e){r||(P.textContent="Unavailable",P.dataset.state="error",ge.textContent=e?.message||"FFmpeg status could not be checked.")}async function Ee(){window.clearTimeout(G);try{const e=await Ct();r||we(e)}catch(e){r||ke(e)}}function Ye(){window.clearTimeout(G),r||(G=window.setTimeout(Ee,750))}async function K(e){for(const s of[H,W,j,V])s.disabled=!0;try{const s=await e();r||we(s)}catch(s){r||ke(s)}finally{if(r)return;const s=re?.state==="installing";H.disabled=s,$.disabled=s,W.disabled=!1,j.disabled=!1,V.disabled=!1}}H.addEventListener("click",()=>{confirm(Se("Install"))&&K(()=>kt(le()))}),W.addEventListener("click",()=>{confirm(Se("Repair"))&&K(()=>_t(le()))}),j.addEventListener("click",()=>K(()=>Lt())),V.addEventListener("click",()=>{const e=re?.source;["portable","LocalAppData"].includes(e)&&confirm(`Remove only the managed FFmpeg copy from ${e}?`)&&($.value=e,K(()=>wt(e)))}),ne.addEventListener("click",async()=>{const e=Number(B.value);if(!Number.isInteger(e)||e<1024||e>65535){m.textContent="Enter a whole port number from 1024 through 65535.",m.dataset.state="error",B.focus();return}ne.disabled=!0,m.textContent="Saving your profile and local server port…",m.dataset.state="checking";const s=Fe();try{await yt();const o=await xt(e),C=Number(o?.next_launch_port);B.value=Number.isInteger(C)?String(C):String(e),m.textContent=`Saved port ${B.value}. Restart World Media to use it.`,m.dataset.state="ready"}catch(o){m.textContent=o?.message||"Local server port could not be saved.",m.dataset.state="error"}finally{s(),r||(ne.disabled=!1)}}),Et().then(e=>{if(r)return;be.textContent=e.portable_root,me.textContent=e.downloads_root,ye.textContent=e.tools_root,E.textContent=e.portable_writable?"Portable writable":"Portable read-only",E.dataset.state=e.portable_writable?"ready":"error";const s=Number.isInteger(e.server_port)?e.server_port:null,o=Number.isInteger(e.next_launch_port)?e.next_launch_port:null;o&&(B.value=String(o)),s&&o?(m.textContent=s===o?`Using local port ${s}.`:`Using local port ${s}; port ${o} is saved for next launch.`,m.dataset.state="ready"):(m.textContent="Local server port unavailable.",m.dataset.state="error"),e.portable_writable?ie.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":($.value="LocalAppData",ie.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{r||(be.textContent="Unavailable",me.textContent="Unavailable",ye.textContent="Unavailable",E.textContent="Runtime status unavailable",E.dataset.state="error",ie.textContent="Choose a destination; writability is verified before download.",m.textContent="Local server port unavailable.",m.dataset.state="error")}),oe.addEventListener("click",async()=>{oe.disabled=!0;try{if(await Ne(),r)return;E.textContent="Downloads folder opened",E.dataset.state="ready"}catch(e){if(r)return;E.textContent=e?.message||"Downloads folder could not be opened",E.dataset.state="error"}finally{r||(oe.disabled=!1)}}),Ot({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>r}),St({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>lt()?[...I().favorites,...ot()].map(e=>e?.title):null,isDisposed:()=>r}),Ee();const Qe=Ht({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),check:({signal:e})=>F("/api/v1/updates/check",{method:"GET",signal:e}),isDisposed:()=>r});Wt({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:dt,onDone:()=>Q(),isDisposed:()=>r});const x=t.querySelector("[data-cache-save]"),_=t.querySelector("[data-cache-refresh]"),A=t.querySelector("[data-cache-age]"),M=t.querySelector("[data-cache-size]"),w=t.querySelector("[data-cache-status]"),R=t.querySelector('[data-act="purge-cache"]'),Ce=[x,_,A,M].filter(Boolean);for(const e of Ce)e.disabled=!0;let k=0;const z=e=>{const s=Number(e)||0;return s<1024?`${s} B`:s<1048576?`${(s/1024).toFixed(1)} KB`:`${(s/1048576).toFixed(1)} MB`},ce=(e,s="")=>{if(r||!e)return;const o=e.policy||{};x&&typeof o.save_caches=="boolean"&&(x.checked=o.save_caches),_&&o.catalog_refresh_hours!=null&&(_.value=String(o.catalog_refresh_hours)),_&&typeof o.save_caches=="boolean"&&(_.disabled=!o.save_caches),A&&o.max_age_days!=null&&(A.value=String(o.max_age_days)),M&&o.max_size_mb!=null&&(M.value=String(o.max_size_mb));const C=`${z(e.total_bytes)} cached (App & artwork: ${z(e.app_cache_bytes)} · Browser: ${z(e.browser_cache_bytes)}).`;w&&(w.textContent=s?`${s} ${C}`:C)},Ze=async()=>{const e=++k;try{const s=await F("/api/v1/cache/status");if(r||e!==k)return;for(const o of Ce)o.disabled=!1;ce(s)}catch{!r&&e===k&&w&&(w.textContent="Cache status unavailable.")}},Y=async()=>{const e=++k;try{const s=await F("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!x?.checked,catalog_refresh_hours:Number(_?.value??6),max_age_days:Number(A?.value||0),max_size_mb:Number(M?.value||0)}});if(r||e!==k)return;x?.checked||xe();const o=s?.removed_files>0?`Pruned ${s.removed_files} files (${z(s.freed_bytes)}).`:"Policy saved.";ce(s?.stats,o)}catch{!r&&e===k&&w&&(w.textContent="Could not update cache settings.")}};x?.addEventListener("change",Y),_?.addEventListener("change",Y),A?.addEventListener("change",Y),M?.addEventListener("change",Y),R?.addEventListener("click",async()=>{if(!R||R.disabled)return;const e=++k;R.disabled=!0,w&&(w.textContent="Purging disposable cache...");try{const s=await F("/api/v1/cache/purge",{method:"POST",body:{}});if(r||e!==k)return;xe(),ce(s?.stats,`Purged ${s?.removed_files||0} files (${z(s?.freed_bytes||0)}).`)}catch{!r&&e===k&&w&&(w.textContent="Could not purge disposable cache.")}finally{r||(R.disabled=!1)}}),Ze();const Le=e=>{if(e.key==="Escape"){e.preventDefault(),Q();return}if(e.key!=="Tab")return;const s=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(Xe=>Xe.getClientRects().length>0);if(!s.length)return;const o=s[0],C=s[s.length-1];e.shiftKey&&document.activeElement===o?(e.preventDefault(),C.focus()):!e.shiftKey&&document.activeElement===C&&(e.preventDefault(),o.focus())};function Q(){if(r)return;r=!0,Qe.cancel(),window.clearTimeout(G),O?.(),d(),je(),We();const e=document.getElementById("app");e&&(e.inert=!1),t.remove(),document.removeEventListener("keydown",Le),i?.focus&&i.focus()}return t.querySelector('[data-act="close"]').addEventListener("click",Q),t.addEventListener("click",e=>{e.target===t&&Q()}),document.addEventListener("keydown",Le),t._activate=()=>{const e=document.getElementById("app");e&&(e.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Dt="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",ze="Could not check for updates right now. Try again later.";function Ht({button:a,status:i,link:t,check:p,isDisposed:c=()=>!1}){if(!a||!i)return{run:async()=>{},cancel:()=>{}};const h=a.textContent;let l=!1,n=null;function f(){n?.abort(),n=null}async function y(){if(!l){l=!0,n=new AbortController,a.disabled=!0,a.textContent="Checking…",i.textContent="Checking GitHub for the latest release…",delete i.dataset.state,t&&(t.hidden=!0);try{const v=await p({signal:n.signal});if(c()||n?.signal.aborted)return;const d=v?.current_version||De,g=v?.latest_version||"";v?.update_available&&g?(i.textContent=`Update available: v${g} (you have v${d}).`,i.dataset.state="ok",t&&(t.href=typeof v.release_url=="string"&&v.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?v.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1)):g?(i.textContent=`You are up to date (v${d}).`,i.dataset.state="ok"):(i.textContent=ze,i.dataset.state="error")}catch{if(c()||n?.signal.aborted)return;i.textContent=ze,i.dataset.state="error"}finally{l=!1,n=null,c()||(a.disabled=!1,a.textContent=h)}}}return a.addEventListener("click",()=>{y()}),{run:y,cancel:f}}function Wt({button:a,status:i,confirmClear:t,clear:p,onDone:c,isDisposed:h=()=>!1}){const l=a.textContent;let n=!1;async function f(){if(!(n||!t())){n=!0,a.disabled=!0,a.textContent="Clearing…",i.hidden=!0,i.textContent="";try{await p(),h()||c()}catch{if(h())return;i.textContent=Dt,i.dataset.state="error",i.hidden=!1}finally{n=!1,h()||(a.disabled=!1,a.textContent=l)}}}return a.addEventListener("click",()=>{f()}),{run:f}}var jt="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",Vt="The limit is from 2% to 80%.",Gt=5e3,Kt=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function Yt(a,i,{save:t=u,openAbout:p=Qt,setTimer:c=(l,n)=>setTimeout(l,n),clearTimer:h=l=>clearTimeout(l)}={}){const l=a.querySelector('select[data-field="processorUse"]'),n=a.querySelector('input[data-field="processorLimit"]'),f=a.querySelector("[data-processor-limit-hint]"),y=a.querySelector("[data-processor-limit-hints]"),v=a.querySelector("[data-processor-limit-note]");let d=null;const g=()=>{d!==null&&h(d),d=null,y?.classList?.remove("is-noting"),v&&(v.textContent="")},O=()=>{v&&(d!==null&&h(d),y?.classList?.add("is-noting"),v.textContent=Vt,d=c(()=>{d=null,g()},Gt))};if(!l||!n)return;let S={processorUse:Re(i?.processorUse),processorLimit:Me(i?.processorLimit)};const L=()=>{const b=Tt(S);l.value=b.level,n.value=String(b.limit),n.disabled=!b.readsUse,f&&(f.textContent=Kt[b.level])};L(),l.addEventListener("change",()=>{S={processorUse:Re(l.value),processorLimit:null},g(),t(S),L()}),n.addEventListener("change",()=>{const b=String(n.value??"").trim()===""?NaN:Number(n.value);Number.isFinite(b)&&(b<2||b>80)?O():g(),S={...S,processorLimit:Me(n.value)},t({processorLimit:S.processorLimit}),L()}),a.querySelector('[data-act="processor-about"]')?.addEventListener("click",b=>{b.preventDefault(),p(a)})}function Qt(a){he("about",I().settings)&&((a.closest?.("[data-settings-modal]")||a).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),Zt())}function Ie(a){a?.scrollIntoView?.({block:"start"}),a?.focus?.({preventScroll:!0})}function Zt(){const a=document.getElementById("about-processor-use");if(a){Ie(a);return}const i=document.getElementById("view-host");if(!i||typeof MutationObserver!="function")return;let t=0;const p=new MutationObserver(()=>{const h=document.getElementById("about-processor-use");h&&(c(),Ie(h))});function c(){p.disconnect(),clearTimeout(t)}p.observe(i,{childList:!0,subtree:!0}),t=setTimeout(c,3e3)}function oa(){const a=document.getElementById("modal-host")||document.body,i=a.querySelector?.("[data-settings-modal]");if(i){i.querySelector?.('[data-act="close"]')?.focus();return}const t=Ut();a.appendChild(t),t._activate?.()}export{Dt as CLEAR_CACHE_FAILED,Kt as PROCESSOR_LIMIT_HINTS,Gt as PROCESSOR_LIMIT_NOTE_MS,Vt as PROCESSOR_LIMIT_RANGE_TEXT,jt as PROCESSOR_USE_HINT,ze as UPDATE_CHECK_FAILED,Wt as bindClearCache,Yt as bindProcessorUse,Ht as bindUpdateCheck,Qt as openProcessorAbout,oa as openSettings};
