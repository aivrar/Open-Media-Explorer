import{Dt as Ke,H as Ye,Jr as Qe,L as f,O as Ze,U as Xe,Un as Je,Ur as et,W as oe,Xn as tt,Yn as at,_ as K,_t as st,ai as it,c as ot,dt as nt,ft as ce,gr as rt,gt as lt,ht as ct,i as dt,ii as Me,n as ut,r as pt,si as Re,vr as ht}from"./state-CvJ6TG63.js";import{t as ke}from"./sources-BtCGwlt-.js";import{F as Ce,_ as ft,b as vt,d as Ee,f as ne,g as gt,h as bt,m as mt,p as _e,v as yt,x as ze,y as wt}from"./index-BSFgA2m6.js";import{n as I}from"./capture-client-DfRAPOB9.js";import{n as Le}from"./tuner-background-EOGP5WUB.js";import{C as xe,b as $e,y as Te}from"./stream-quality-BCS7UeAR.js";import{d as qe,f as Pe,n as St,p as kt,r as Ct}from"./processor-budget-CxltLoGI.js";var Et="/api/v1/backup/create",_t="Back up my data",Lt="Creating backup…",xt="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",$t="Backup failed: the backup could not be created.";function Ie(a={}){return I(Et,{...a,method:"POST",body:{}})}function re(a){const i=Number(a);return Number.isInteger(i)&&i>0?i:0}function le(a,i,t){return`${a} ${a===1?i:t}`}function Tt(a){const i=typeof a?.name=="string"&&a.name?a.name:"backup file",t=a?.summary||{};let u=`Backup saved: ${i} (${le(re(t.favorites),"favorite","favorites")}, ${le(re(t.playlists),"playlist","playlists")})`;const c=re(t.favorites_skipped);return c&&(u+=`. ${le(c,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${c===1?"it":"them"} out`),u}var de=class extends Error{constructor(a){super(xt),this.name="BackupFlushError",this.cause=a}};async function qt({flush:a=Me,create:i=Ie,suspend:t=Re}={}){const u=t();try{let c;try{c=await a()}catch(p){throw new de(p)}if(c?.saved!==!0)throw new de(null);return await i()}finally{u()}}function Pt(a){if(a instanceof de)return a.message;const i=typeof a?.message=="string"?a.message.trim():"";return i?`Backup failed: ${i}`:$t}function Bt({button:a,status:i,openButton:t,flush:u=Me,create:c=Ie,openFolder:p=ze,isDisposed:l=()=>!1}){let n=!1;t.hidden=!0;function v(d,g){i.textContent=d,i.dataset.state=g}async function y(){if(!n){n=!0,a.disabled=!0,a.textContent=Lt,t.hidden=!0,v("","checking");try{const d=await qt({flush:u,create:c});if(l())return;v(Tt(d),"ready"),t.hidden=!1}catch(d){if(l())return;v(Pt(d),"error")}finally{n=!1,l()||(a.disabled=!1,a.textContent=_t)}}}async function h(){t.disabled=!0;try{await p()}catch(d){if(l())return;v(`The folder could not be opened: ${typeof d?.message=="string"&&d.message.trim()?d.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return a.addEventListener("click",()=>{y()}),t.addEventListener("click",()=>{h()}),{backUp:y,open:h}}var At={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Fe="0.2.1";function Mt(){const a=K(),i=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${Ke.map(({id:e,label:s})=>`<option value="${e}">${s}</option>`).join("")}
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
              ${ut.map(e=>`<option value="${e}">${pt[e]}</option>`).join("")}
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
              ${ct.map(e=>`<option value="${e}">${lt[e]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${Le.label}</label>
              <span class="description">${Le.description}</span>
            </div>
            <input id="settings-tuner-visualizer" type="checkbox" class="switch" data-field="tunerVisualizerBackground" />
          </div>`}
          <div class="row">
            <label for="settings-now-playing-background-blur">Now Playing background blur</label>
            <select id="settings-now-playing-background-blur" data-field="nowPlayingBackgroundBlur">
              ${Object.entries(dt).map(([e,s])=>`<option value="${e}">${s}</option>`).join("")}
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
            ${Object.entries(nt).map(([e,s])=>`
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
              ${Object.entries(Je).map(([e,s])=>`<option value="${e}">${s}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(e,s)=>{const o=-12+s;return`<option value="${o}">${o>0?"+":""}${o} dB</option>`}).join("")}
            </select>
          </div>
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
                  ${Te.map(e=>`<li><strong>${$e[e]}</strong>: ${At[e]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Te.map(e=>`<option value="${e}">${$e[e]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${Ft}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Ct.map(e=>`<option value="${e}">${St[e]}</option>`).join("")}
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
              Managed install: <strong>${_e}</strong> from
              <a href="https://github.com/${ne}" target="_blank" rel="noreferrer">${ne}</a>
              (${Ee}). This GPL build is downloaded only after confirmation, verified against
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
          ${ke.map(e=>`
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
              <span id="settings-station-images-note" class="description">${rt}</span>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${Fe} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${ke.map(e=>`<li>${e.displayName} — ${e.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const u=t.querySelector('select[data-field="theme"]');u.value=a.settings.theme,u.addEventListener("change",()=>f({theme:u.value}));const c=t.querySelector('select[data-field="defaultMode"]');c.value=a.settings.defaultMode,c.addEventListener("change",()=>f({defaultMode:c.value}));const p=t.querySelector('select[data-field="libraryCardSize"]');p.value=Ze(a.settings.libraryCardSize),p.addEventListener("change",()=>f({libraryCardSize:p.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=a.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>f({hideFavoriteMoveButtons:l.checked}));const n=t.querySelector('select[data-field="tunerCardSize"]');n.value=st(a.settings.tunerCardSize),n.addEventListener("change",()=>f({tunerCardSize:n.value}));const v=t.querySelectorAll("input[data-show-tab]"),y=t.querySelector('[data-act="processor-about"]');function h(e){for(const s of v)s.checked=ce(s.dataset.showTab,e);y.hidden=!ce("about",e)}h(a.settings);for(const e of v)e.disabled||e.addEventListener("change",()=>f({tabsShown:{...K().settings.tabsShown,[e.dataset.showTab]:e.checked}}));const d=oe("settings-change",h),g=t.querySelector('input[data-field="tunerVisualizerBackground"]');let F=null;g&&(g.checked=a.settings.tunerVisualizerBackground===!0,g.addEventListener("change",()=>f({tunerVisualizerBackground:g.checked})),F=oe("settings-change",e=>{g.checked=e.tunerVisualizerBackground===!0}));const w=t.querySelector('select[data-field="nowPlayingBackgroundBlur"]');w.value=a.settings.nowPlayingBackgroundBlur,w.addEventListener("change",()=>f({nowPlayingBackgroundBlur:w.value}));const _=t.querySelector('input[data-field="nowPlayingWikipedia"]');_.checked=a.settings.nowPlayingWikipedia!==!1,_.addEventListener("change",()=>f({nowPlayingWikipedia:_.checked}));const b=t.querySelector('input[data-field="soundMeter"]');b.checked=a.settings.soundMeter!==!1,b.addEventListener("change",()=>f({soundMeter:b.checked}));const Y=t.querySelector('select[data-field="bestStreamMode"]');Y.value=xe(a.settings),Y.addEventListener("change",()=>f({bestStreamMode:xe({bestStreamMode:Y.value})}));const O=t.querySelector('[data-field="volumeLevelling"]'),Q=t.querySelector('[data-field="levellingPreamp"]'),Oe=t.querySelector("[data-levelling-preamp]");function ue(e){O.value=at(e),Q.value=String(tt(e)),Oe.hidden=O.value==="off"}ue(a.settings);const Ne=oe("settings-change",ue);O.addEventListener("change",()=>f({volumeLevelling:O.value})),Q.addEventListener("change",()=>f({levellingPreamp:Number(Q.value)})),Dt(t,a.settings);const Z=t.querySelector('input[data-field="showTechnicalDetails"]');Z.checked=a.settings.showTechnicalDetails===!0,Z.addEventListener("change",()=>f({showTechnicalDetails:Z.checked}));const X=t.querySelector('input[data-field="showExplicitContent"]');X.checked=a.settings.showExplicitContent===!0,X.addEventListener("change",()=>Ye(X.checked));const $=t.querySelector('input[data-field="recordingEnabled"]');$.checked=a.settings.recordingEnabled!==!1;const T=t.querySelector('select[data-field="recordingQuality"]');T.value=a.settings.recordingQuality,T.disabled=!$.checked,$.addEventListener("change",()=>{T.disabled=!$.checked,f({recordingEnabled:$.checked})}),T.addEventListener("change",()=>f({recordingQuality:T.value}));for(const e of t.querySelectorAll("input[data-source]"))e.checked=a.settings.enabledSources[e.dataset.source]!==!1,e.addEventListener("change",()=>Xe(e.dataset.source,e.checked));const q=t.querySelector("[data-ffmpeg-destination]"),pe=t.querySelector("[data-ffmpeg-summary]"),P=t.querySelector("[data-ffmpeg-state]"),Ue=t.querySelector("[data-ffmpeg-detail]"),De=t.querySelector("[data-ffmpeg-progress]"),He=t.querySelector("[data-ffmpeg-progress-bar]"),N=t.querySelector('[data-act="ffmpeg-install"]'),U=t.querySelector('[data-act="ffmpeg-repair"]'),D=t.querySelector('[data-act="ffmpeg-cancel"]'),H=t.querySelector('[data-act="ffmpeg-remove"]'),J=t.querySelector("[data-ffmpeg-destination-note]"),he=t.querySelector("[data-runtime-portable]"),fe=t.querySelector("[data-runtime-downloads]"),ve=t.querySelector("[data-runtime-tools]"),C=t.querySelector("[data-runtime-writable]"),ee=t.querySelector('[data-act="open-downloads"]'),B=t.querySelector("#settings-server-port"),te=t.querySelector('[data-act="save-server-port"]'),m=t.querySelector("[data-server-port-status]");let W=0,ae=null,r=!1;function se(){return q.value}function ge(e){const s=se()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${e} ${_e} from ${ne}?

Download size: ${Ee}.
Destination: ${s}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function be(e){if(r)return;ae=e;const s=e.state==="installing",o=e.state.charAt(0).toUpperCase()+e.state.slice(1);P.textContent!==o&&(P.textContent=o),P.dataset.state=e.state,pe.textContent=e.state==="ready"?`${e.source} toolchain is ready for recording.`:e.actionable_reason||e.error?.message||"A capable FFmpeg toolchain is not available.",Ue.textContent=[e.version,e.ffmpeg_path].filter(Boolean).join(" | "),De.hidden=!s,He.style.width=`${Math.round((e.progress||0)*100)}%`,N.disabled=s,q.disabled=s,U.hidden=s||!["error","cancelled"].includes(e.state),D.hidden=!s,H.hidden=!(e.managed&&["portable","LocalAppData"].includes(e.source))||s,s&&We()}function me(e){r||(P.textContent="Unavailable",P.dataset.state="error",pe.textContent=e?.message||"FFmpeg status could not be checked.")}async function ye(){window.clearTimeout(W);try{const e=await bt();r||be(e)}catch(e){r||me(e)}}function We(){window.clearTimeout(W),r||(W=window.setTimeout(ye,750))}async function j(e){for(const s of[N,U,D,H])s.disabled=!0;try{const s=await e();r||be(s)}catch(s){r||me(s)}finally{if(r)return;const s=ae?.state==="installing";N.disabled=s,q.disabled=s,U.disabled=!1,D.disabled=!1,H.disabled=!1}}N.addEventListener("click",()=>{confirm(ge("Install"))&&j(()=>vt(se()))}),U.addEventListener("click",()=>{confirm(ge("Repair"))&&j(()=>yt(se()))}),D.addEventListener("click",()=>j(()=>mt())),H.addEventListener("click",()=>{const e=ae?.source;["portable","LocalAppData"].includes(e)&&confirm(`Remove only the managed FFmpeg copy from ${e}?`)&&(q.value=e,j(()=>ft(e)))}),te.addEventListener("click",async()=>{const e=Number(B.value);if(!Number.isInteger(e)||e<1024||e>65535){m.textContent="Enter a whole port number from 1024 through 65535.",m.dataset.state="error",B.focus();return}te.disabled=!0,m.textContent="Saving your profile and local server port…",m.dataset.state="checking";const s=Re();try{await it();const o=await wt(e),E=Number(o?.next_launch_port);B.value=Number.isInteger(E)?String(E):String(e),m.textContent=`Saved port ${B.value}. Restart World Media to use it.`,m.dataset.state="ready"}catch(o){m.textContent=o?.message||"Local server port could not be saved.",m.dataset.state="error"}finally{s(),r||(te.disabled=!1)}}),gt().then(e=>{if(r)return;he.textContent=e.portable_root,fe.textContent=e.downloads_root,ve.textContent=e.tools_root,C.textContent=e.portable_writable?"Portable writable":"Portable read-only",C.dataset.state=e.portable_writable?"ready":"error";const s=Number.isInteger(e.server_port)?e.server_port:null,o=Number.isInteger(e.next_launch_port)?e.next_launch_port:null;o&&(B.value=String(o)),s&&o?(m.textContent=s===o?`Using local port ${s}.`:`Using local port ${s}; port ${o} is saved for next launch.`,m.dataset.state="ready"):(m.textContent="Local server port unavailable.",m.dataset.state="error"),e.portable_writable?J.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(q.value="LocalAppData",J.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{r||(he.textContent="Unavailable",fe.textContent="Unavailable",ve.textContent="Unavailable",C.textContent="Runtime status unavailable",C.dataset.state="error",J.textContent="Choose a destination; writability is verified before download.",m.textContent="Local server port unavailable.",m.dataset.state="error")}),ee.addEventListener("click",async()=>{ee.disabled=!0;try{if(await ze(),r)return;C.textContent="Downloads folder opened",C.dataset.state="ready"}catch(e){if(r)return;C.textContent=e?.message||"Downloads folder could not be opened",C.dataset.state="error"}finally{r||(ee.disabled=!1)}}),Bt({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>r}),ht({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Qe()?[...K().favorites,...et()].map(e=>e?.title):null,isDisposed:()=>r}),ye();const je=zt({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),check:({signal:e})=>I("/api/v1/updates/check",{method:"GET",signal:e}),isDisposed:()=>r});It({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:ot,onDone:()=>G(),isDisposed:()=>r});const x=t.querySelector("[data-cache-save]"),L=t.querySelector("[data-cache-refresh]"),A=t.querySelector("[data-cache-age]"),M=t.querySelector("[data-cache-size]"),S=t.querySelector("[data-cache-status]"),R=t.querySelector('[data-act="purge-cache"]'),we=[x,L,A,M].filter(Boolean);for(const e of we)e.disabled=!0;let k=0;const z=e=>{const s=Number(e)||0;return s<1024?`${s} B`:s<1048576?`${(s/1024).toFixed(1)} KB`:`${(s/1048576).toFixed(1)} MB`},ie=(e,s="")=>{if(r||!e)return;const o=e.policy||{};x&&typeof o.save_caches=="boolean"&&(x.checked=o.save_caches),L&&o.catalog_refresh_hours!=null&&(L.value=String(o.catalog_refresh_hours)),L&&typeof o.save_caches=="boolean"&&(L.disabled=!o.save_caches),A&&o.max_age_days!=null&&(A.value=String(o.max_age_days)),M&&o.max_size_mb!=null&&(M.value=String(o.max_size_mb));const E=`${z(e.total_bytes)} cached (App & artwork: ${z(e.app_cache_bytes)} · Browser: ${z(e.browser_cache_bytes)}).`;S&&(S.textContent=s?`${s} ${E}`:E)},Ve=async()=>{const e=++k;try{const s=await I("/api/v1/cache/status");if(r||e!==k)return;for(const o of we)o.disabled=!1;ie(s)}catch{!r&&e===k&&S&&(S.textContent="Cache status unavailable.")}},V=async()=>{const e=++k;try{const s=await I("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!x?.checked,catalog_refresh_hours:Number(L?.value??6),max_age_days:Number(A?.value||0),max_size_mb:Number(M?.value||0)}});if(r||e!==k)return;x?.checked||Ce();const o=s?.removed_files>0?`Pruned ${s.removed_files} files (${z(s.freed_bytes)}).`:"Policy saved.";ie(s?.stats,o)}catch{!r&&e===k&&S&&(S.textContent="Could not update cache settings.")}};x?.addEventListener("change",V),L?.addEventListener("change",V),A?.addEventListener("change",V),M?.addEventListener("change",V),R?.addEventListener("click",async()=>{if(!R||R.disabled)return;const e=++k;R.disabled=!0,S&&(S.textContent="Purging disposable cache...");try{const s=await I("/api/v1/cache/purge",{method:"POST",body:{}});if(r||e!==k)return;Ce(),ie(s?.stats,`Purged ${s?.removed_files||0} files (${z(s?.freed_bytes||0)}).`)}catch{!r&&e===k&&S&&(S.textContent="Could not purge disposable cache.")}finally{r||(R.disabled=!1)}}),Ve();const Se=e=>{if(e.key==="Escape"){e.preventDefault(),G();return}if(e.key!=="Tab")return;const s=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(Ge=>Ge.getClientRects().length>0);if(!s.length)return;const o=s[0],E=s[s.length-1];e.shiftKey&&document.activeElement===o?(e.preventDefault(),E.focus()):!e.shiftKey&&document.activeElement===E&&(e.preventDefault(),o.focus())};function G(){if(r)return;r=!0,je.cancel(),window.clearTimeout(W),F?.(),d(),Ne();const e=document.getElementById("app");e&&(e.inert=!1),t.remove(),document.removeEventListener("keydown",Se),i?.focus&&i.focus()}return t.querySelector('[data-act="close"]').addEventListener("click",G),t.addEventListener("click",e=>{e.target===t&&G()}),document.addEventListener("keydown",Se),t._activate=()=>{const e=document.getElementById("app");e&&(e.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Rt="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Be="Could not check for updates right now. Try again later.";function zt({button:a,status:i,link:t,check:u,isDisposed:c=()=>!1}){if(!a||!i)return{run:async()=>{},cancel:()=>{}};const p=a.textContent;let l=!1,n=null;function v(){n?.abort(),n=null}async function y(){if(!l){l=!0,n=new AbortController,a.disabled=!0,a.textContent="Checking…",i.textContent="Checking GitHub for the latest release…",delete i.dataset.state,t&&(t.hidden=!0);try{const h=await u({signal:n.signal});if(c()||n?.signal.aborted)return;const d=h?.current_version||Fe,g=h?.latest_version||"";h?.update_available&&g?(i.textContent=`Update available: v${g} (you have v${d}).`,i.dataset.state="ok",t&&(t.href=typeof h.release_url=="string"&&h.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?h.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1)):g?(i.textContent=`You are up to date (v${d}).`,i.dataset.state="ok"):(i.textContent=Be,i.dataset.state="error")}catch{if(c()||n?.signal.aborted)return;i.textContent=Be,i.dataset.state="error"}finally{l=!1,n=null,c()||(a.disabled=!1,a.textContent=p)}}}return a.addEventListener("click",()=>{y()}),{run:y,cancel:v}}function It({button:a,status:i,confirmClear:t,clear:u,onDone:c,isDisposed:p=()=>!1}){const l=a.textContent;let n=!1;async function v(){if(!(n||!t())){n=!0,a.disabled=!0,a.textContent="Clearing…",i.hidden=!0,i.textContent="";try{await u(),p()||c()}catch{if(p())return;i.textContent=Rt,i.dataset.state="error",i.hidden=!1}finally{n=!1,p()||(a.disabled=!1,a.textContent=l)}}}return a.addEventListener("click",()=>{v()}),{run:v}}var Ft="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",Ot="The limit is from 2% to 80%.",Nt=5e3,Ut=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function Dt(a,i,{save:t=f,openAbout:u=Ht,setTimer:c=(l,n)=>setTimeout(l,n),clearTimer:p=l=>clearTimeout(l)}={}){const l=a.querySelector('select[data-field="processorUse"]'),n=a.querySelector('input[data-field="processorLimit"]'),v=a.querySelector("[data-processor-limit-hint]"),y=a.querySelector("[data-processor-limit-hints]"),h=a.querySelector("[data-processor-limit-note]");let d=null;const g=()=>{d!==null&&p(d),d=null,y?.classList?.remove("is-noting"),h&&(h.textContent="")},F=()=>{h&&(d!==null&&p(d),y?.classList?.add("is-noting"),h.textContent=Ot,d=c(()=>{d=null,g()},Nt))};if(!l||!n)return;let w={processorUse:Pe(i?.processorUse),processorLimit:qe(i?.processorLimit)};const _=()=>{const b=kt(w);l.value=b.level,n.value=String(b.limit),n.disabled=!b.readsUse,v&&(v.textContent=Ut[b.level])};_(),l.addEventListener("change",()=>{w={processorUse:Pe(l.value),processorLimit:null},g(),t(w),_()}),n.addEventListener("change",()=>{const b=String(n.value??"").trim()===""?NaN:Number(n.value);Number.isFinite(b)&&(b<2||b>80)?F():g(),w={...w,processorLimit:qe(n.value)},t({processorLimit:w.processorLimit}),_()}),a.querySelector('[data-act="processor-about"]')?.addEventListener("click",b=>{b.preventDefault(),u(a)})}function Ht(a){ce("about",K().settings)&&((a.closest?.("[data-settings-modal]")||a).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),Wt())}function Ae(a){a?.scrollIntoView?.({block:"start"}),a?.focus?.({preventScroll:!0})}function Wt(){const a=document.getElementById("about-processor-use");if(a){Ae(a);return}const i=document.getElementById("view-host");if(!i||typeof MutationObserver!="function")return;let t=0;const u=new MutationObserver(()=>{const p=document.getElementById("about-processor-use");p&&(c(),Ae(p))});function c(){u.disconnect(),clearTimeout(t)}u.observe(i,{childList:!0,subtree:!0}),t=setTimeout(c,3e3)}function Xt(){const a=document.getElementById("modal-host")||document.body,i=a.querySelector?.("[data-settings-modal]");if(i){i.querySelector?.('[data-act="close"]')?.focus();return}const t=Mt();a.appendChild(t),t._activate?.()}export{Rt as CLEAR_CACHE_FAILED,Ut as PROCESSOR_LIMIT_HINTS,Nt as PROCESSOR_LIMIT_NOTE_MS,Ot as PROCESSOR_LIMIT_RANGE_TEXT,Ft as PROCESSOR_USE_HINT,Be as UPDATE_CHECK_FAILED,It as bindClearCache,Dt as bindProcessorUse,zt as bindUpdateCheck,Ht as openProcessorAbout,Xt as openSettings};
