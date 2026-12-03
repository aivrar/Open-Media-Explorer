import{$r as nt,Cr as Ue,Dt as rt,Er as lt,Gr as De,H as ct,Jr as je,L as b,Lr as dt,Ni as ut,O as pt,Pi as ht,U as ft,Un as vt,W as J,Xn as gt,Yn as mt,_ as T,_t as bt,b as yt,c as kt,di as ve,dt as wt,fi as St,ft as he,gr as Ct,gt as Et,ht as _t,i as xt,jr as Lt,m as Pt,mi as He,n as qt,pi as Tt,r as $t,s as Bt,si as Mt,t as At,vr as Rt}from"./state-CrCmLk-2.js";import{n as Pe}from"./sources-MLnFlSc4.js";import{C as It,Ct as zt,L as qe,S as ge,_ as Ft,b as Ot,f as Te,g as Nt,h as Ut,i as Dt,m as $e,p as de,v as jt,x as Ht,y as Vt}from"./index-CdJqy7Ur.js";import{n as B}from"./capture-client-DfRAPOB9.js";import{n as Be}from"./tuner-background-EOGP5WUB.js";import{C as Me,b as Ae,y as Re}from"./stream-quality-BCS7UeAR.js";import{d as Ie,f as ze,n as Wt,p as Gt,r as Kt}from"./processor-budget-CxltLoGI.js";async function Ve(a){return!T().favorites.length&&!De().length?{}:(Lt().loaded||await Ue({request:a}),lt())}async function Yt(a,s=B){const t=a.include_images!==!1&&await Ve(s);return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...a,picture_keys:t}:a})}function Qt(a){const s=new URL(a.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(a.type);return{id:a.id,title:a.title,source:a.source,type:a.type,stream_url:a.stream_url,content_rating:a.content_rating,stream_kind:s.endsWith(".m3u8")?"hls":s.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(a.type)?"live":"on-demand",_extra:{artworkUrl:a.artwork_url,playlistName:a.playlist_name,backupStreamUrls:a.backup_urls}}}function Fe(a){if(!a.ok)throw new Error(a.error);return a}function Zt(a,s){const t=new Set(T().favorites.map(r=>r.id)),d=[],l=[],h=[];for(const r of a.favorites){const c=r.destination_id;if(!c)throw new Error("The pack is missing a destination favorite ID.");t.has(c)||(d.push(Qt({...r,id:c})),t.add(c)),l.push([c,r.categories]),h.push([c,a.favorite_names?.[r.id]||r.custom_name])}const n=Bt(d,{allOrNothing:!0});if(n.failed||n.leftOut||n.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=n.added,s.favorites_skipped=a.favorites.length-n.added;const o=new Set(a.categories);for(const[,r]of l)for(const c of r)o.add(c);const p=Fe(zt(o,l));s.categories=p.added,s.categories_skipped=p.skipped,s.names_skipped=Fe(It(h)).skipped}async function Xt(a,s=B){if(!a||!/\.zip$/i.test(a.name))throw new Error("Choose a media pack .zip file.");if(!a.size||a.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Pt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,d]=await Promise.all([Dt(a),Ve(s)]),{names:l}=dt(),h=T().favorites.filter(r=>!yt(r)).map(r=>({id:r.id,title:r.title,stream_url:r.stream_url,effective_main:Mt(r).main,custom_name:l.get(r.id)||r.custom_name||""}));let n,o;const p=[];try{n=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:h,picture_keys:d,favorite_room:Math.max(0,At-h.length)}}),o={...n.summary,favorites:0,categories:0},Zt(n,o)}catch(r){p.push(r?.message||"Media pack import failed.")}finally{const[r,c]=await Promise.allSettled([je(s,{refresh:!0}),Ue({request:s,afterCurrent:!0})]);r.status==="rejected"&&p.push("Could not refresh playlists."),c.status==="rejected"?p.push("Could not refresh station images."):c.value?.problem&&p.push("Could not refresh station images: "+c.value.problem),o&&Tt()}if(p.length){const r=o?Ge({...n,summary:o}).replace(/\.?$/,". "):"";throw new Error(r+p.join(" "))}return{...n,summary:o}}function We({omitted_urls:a,omitted_streams:s,promoted_backups:t}){const d=[];return a&&d.push(a+" withheld "+(a===1?"address":"addresses")),s&&d.push(s+" omitted "+(s===1?"entry":"entries")),t&&d.push(t+" promoted "+(t===1?"backup":"backups")),d.length?" "+d.join(", ")+".":""}function Ge({name:a,summary:s,...t}){const d=[[s.playlists,"playlist","playlists"],[s.favorites,"favorite","favorites"],[s.categories,"category","categories"],[s.images,"image","images"]].map(([n,o,p])=>"+"+n+" "+(n===1?o:p)).join(", "),l=(s.playlists_skipped||0)+(s.favorites_skipped||0),h=[];return s.categories_skipped&&h.push(s.categories_skipped+(s.categories_skipped===1?" category":" categories")+" skipped at the limit"),s.names_skipped&&h.push(s.names_skipped+(s.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+a+'": '+d+(l?" ("+l+" duplicate"+(l===1?"":"s")+" skipped)":"")+(h.length?" ("+h.join(", ")+")":"")+We(t)}function Jt(a,{list:s=je,flush:t=ve,create:d=Yt,importFile:l=Xt,openFolder:h=ge}={}){const n=a.querySelector("[data-media-packs]"),o=n.querySelector("dialog"),p=o.querySelector("form"),r=n.querySelector('[role="status"]'),c=n.querySelector("[data-pack-folder]"),v=n.querySelector('input[type="file"]'),m=n.querySelector("[data-pack-export]"),L=n.querySelector("[data-pack-import]");async function k(y){if(!m.disabled){m.disabled=L.disabled=!0,c.hidden=!0;try{await y()}catch(g){r.textContent=g.message||"Media pack operation failed."}finally{m.disabled=L.disabled=!1}}}m.addEventListener("click",()=>k(async()=>{r.textContent="Loading playlists...";const y=await s();if(!n.isConnected)return;const g=p.querySelector("[data-pack-playlists]");g.replaceChildren(),g.parentElement.hidden=!y.length;for(const _ of y){const C=document.createElement("label"),S=document.createElement("input");S.type="checkbox",S.name="playlist",S.value=_.id,S.checked=!0,C.append(S,document.createTextNode(_.name)),g.append(C)}r.textContent="",o.showModal(),p.elements.packName.focus()})),o.addEventListener("close",()=>m.focus()),o.querySelector("[data-pack-cancel]").addEventListener("click",()=>o.close()),p.addEventListener("submit",y=>{y.preventDefault();const g=new FormData(p),_=g.getAll("type"),C=p.querySelector('[name="type"]');if(!_.length){C.setCustomValidity("Choose at least one media type."),C.reportValidity(),C.setCustomValidity("");return}o.close(),k(async()=>{if(r.textContent="Exporting media pack...",!(await t())?.saved)throw new Error("Could not save your latest profile before exporting.");const S=await d({name:g.get("packName"),description:g.get("description"),media_types:_,playlist_ids:g.getAll("playlist"),include_favorites:g.has("favorites"),include_images:g.has("images")});r.textContent="Saved "+S.filename+" in Downloads.",r.textContent+=We(S),c.hidden=!1})}),L.addEventListener("click",()=>v.click()),v.addEventListener("change",()=>{const y=v.files[0];v.value="",y&&k(async()=>{r.textContent="Importing media pack...",r.textContent=Ge(await l(y))})}),c.addEventListener("click",async()=>{try{await h()}catch(y){r.textContent=y.message}})}var ea="/api/v1/backup/create",ta="Back up my data",aa="Creating backup…",sa="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",ia="Backup failed: the backup could not be created.";function Ke(a={}){return B(ea,{...a,method:"POST",body:{}})}function ue(a){const s=Number(a);return Number.isInteger(s)&&s>0?s:0}function pe(a,s,t){return`${a} ${a===1?s:t}`}function oa(a){const s=typeof a?.name=="string"&&a.name?a.name:"backup file",t=a?.summary||{};let d=`Backup saved: ${s} (${pe(ue(t.favorites),"favorite","favorites")}, ${pe(ue(t.playlists),"playlist","playlists")})`;const l=ue(t.favorites_skipped);return l&&(d+=`. ${pe(l,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${l===1?"it":"them"} out`),d}var fe=class extends Error{constructor(a){super(sa),this.name="BackupFlushError",this.cause=a}};async function na({flush:a=ve,create:s=Ke,suspend:t=He}={}){const d=t();try{let l;try{l=await a()}catch(h){throw new fe(h)}if(l?.saved!==!0)throw new fe(null);return await s()}finally{d()}}function ra(a){if(a instanceof fe)return a.message;const s=typeof a?.message=="string"?a.message.trim():"";return s?`Backup failed: ${s}`:ia}function la({button:a,status:s,openButton:t,flush:d=ve,create:l=Ke,openFolder:h=ge,isDisposed:n=()=>!1}){let o=!1;t.hidden=!0;function p(v,m){s.textContent=v,s.dataset.state=m}async function r(){if(!o){o=!0,a.disabled=!0,a.textContent=aa,t.hidden=!0,p("","checking");try{const v=await na({flush:d,create:l});if(n())return;p(oa(v),"ready"),t.hidden=!1}catch(v){if(n())return;p(ra(v),"error")}finally{o=!1,n()||(a.disabled=!1,a.textContent=ta)}}}async function c(){t.disabled=!0;try{await h()}catch(v){if(n())return;p(`The folder could not be opened: ${typeof v?.message=="string"&&v.message.trim()?v.message.trim():"it is not available."}`,"error")}finally{n()||(t.disabled=!1)}}return a.addEventListener("click",()=>{r()}),t.addEventListener("click",()=>{c()}),{backUp:r,open:c}}var ca={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Ye="0.2.3";function da(){const a=T(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${rt.map(({id:e,label:i})=>`<option value="${e}">${i}</option>`).join("")}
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
              ${qt.map(e=>`<option value="${e}">${$t[e]}</option>`).join("")}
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
              ${_t.map(e=>`<option value="${e}">${Et[e]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${Be.label}</label>
              <span class="description">${Be.description}</span>
            </div>
            <input id="settings-tuner-visualizer" type="checkbox" class="switch" data-field="tunerVisualizerBackground" />
          </div>`}
          <div class="row">
            <label for="settings-now-playing-background-blur">Now Playing background blur</label>
            <select id="settings-now-playing-background-blur" data-field="nowPlayingBackgroundBlur">
              ${Object.entries(xt).map(([e,i])=>`<option value="${e}">${i}</option>`).join("")}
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
            ${Object.entries(wt).map(([e,i])=>`
              <div class="row">
                <label for="settings-tab-${e}">${i}</label>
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
              ${Object.entries(vt).map(([e,i])=>`<option value="${e}">${i}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(e,i)=>{const u=-12+i;return`<option value="${u}">${u>0?"+":""}${u} dB</option>`}).join("")}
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
                  ${Re.map(e=>`<li><strong>${Ae[e]}</strong>: ${ca[e]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Re.map(e=>`<option value="${e}">${Ae[e]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${fa}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Kt.map(e=>`<option value="${e}">${Wt[e]}</option>`).join("")}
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
              Managed install: <strong>${$e}</strong> from
              <a href="https://github.com/${de}" target="_blank" rel="noreferrer">${de}</a>
              (${Te}). This GPL build is downloaded only after confirmation, verified against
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
          ${Pe.map(e=>`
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
              <span class="description backup-status" role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button type="button" class="btn" data-pack-export>Export Pack...</button>
              <button type="button" class="btn" data-pack-import>Import Pack...</button>
              <input type="file" accept=".zip" aria-label="Choose media pack" hidden />
              <button type="button" class="btn" data-pack-folder hidden>Open folder</button>
            </div>
            <dialog class="pack-dialog" aria-labelledby="pack-dialog-title">
              <form>
                <h2 id="pack-dialog-title">Export media pack</h2>
                <label>Pack name<input name="packName" required maxlength="80" /></label>
                <label>Description (optional)<input name="description" maxlength="240" /></label>
                <p class="description">Public stream parameters such as ?format=aac and ?channel=123 are kept. Addresses with credentials, unrecognized parameters in the query or path, or fragments are omitted.</p>
                <fieldset><legend>Media types</legend>
                  ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([e,i])=>`<label><input type="checkbox" name="type" value="${e}" checked /> ${i}</label>`).join("")}
                </fieldset>
                <fieldset><legend>Playlists</legend><div data-pack-playlists></div></fieldset>
                <label><input type="checkbox" name="favorites" checked /> Include favorites &amp; chips</label>
                <label><input type="checkbox" name="images" checked /> Include custom images</label>
                <div class="backup-actions">
                  <button type="button" class="btn" data-pack-cancel>Cancel</button>
                  <button type="submit" class="btn">Export pack</button>
                </div>
              </form>
            </dialog>
          </div>
        </section>
        <section>
          <h3>Storage</h3>
          <div class="row backup-row station-images-row" data-station-images>
            <div>
              <label>Station images</label>
              <span id="settings-station-images-note" class="description">${Ct}</span>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${Ye} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${Pe.map(e=>`<li>${e.displayName} — ${e.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const d=t.querySelector('select[data-field="theme"]');d.value=a.settings.theme,d.addEventListener("change",()=>b({theme:d.value}));const l=t.querySelector('select[data-field="defaultMode"]');l.value=a.settings.defaultMode,l.addEventListener("change",()=>b({defaultMode:l.value}));const h=t.querySelector('select[data-field="libraryCardSize"]');h.value=pt(a.settings.libraryCardSize),h.addEventListener("change",()=>b({libraryCardSize:h.value}));const n=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');n.checked=a.settings.hideFavoriteMoveButtons===!0,n.addEventListener("change",()=>b({hideFavoriteMoveButtons:n.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=bt(a.settings.tunerCardSize),o.addEventListener("change",()=>b({tunerCardSize:o.value}));const p=t.querySelectorAll("input[data-show-tab]"),r=t.querySelector('[data-act="processor-about"]');function c(e){for(const i of p)i.checked=he(i.dataset.showTab,e);r.hidden=!he("about",e)}c(a.settings);for(const e of p)e.disabled||e.addEventListener("change",()=>b({tabsShown:{...T().settings.tabsShown,[e.dataset.showTab]:e.checked}}));const v=J("settings-change",c),m=t.querySelector('input[data-field="tunerVisualizerBackground"]');let L=null;m&&(m.checked=a.settings.tunerVisualizerBackground===!0,m.addEventListener("change",()=>b({tunerVisualizerBackground:m.checked})),L=J("settings-change",e=>{m.checked=e.tunerVisualizerBackground===!0}));const k=t.querySelector('select[data-field="nowPlayingBackgroundBlur"]');k.value=a.settings.nowPlayingBackgroundBlur,k.addEventListener("change",()=>b({nowPlayingBackgroundBlur:k.value}));const y=t.querySelector('input[data-field="nowPlayingWikipedia"]');y.checked=a.settings.nowPlayingWikipedia!==!1,y.addEventListener("change",()=>b({nowPlayingWikipedia:y.checked}));const g=t.querySelector('input[data-field="soundMeter"]');g.checked=a.settings.soundMeter!==!1,g.addEventListener("change",()=>b({soundMeter:g.checked}));const _=t.querySelector('select[data-field="bestStreamMode"]');_.value=Me(a.settings),_.addEventListener("change",()=>b({bestStreamMode:Me({bestStreamMode:_.value})}));const C=t.querySelector('[data-field="volumeLevelling"]'),S=t.querySelector('[data-field="levellingPreamp"]'),Qe=t.querySelector("[data-levelling-preamp]"),j=t.querySelector("#night-mode"),H=t.querySelector("#night-schedule"),ee=t.querySelector("#night-start"),te=t.querySelector("#night-end");j.addEventListener("change",()=>b(ht(T().settings,j.checked))),H.addEventListener("change",()=>b({loudnessScheduleEnabled:H.checked,loudnessOverrideUntil:0}));for(const[e,i]of[[ee,"loudnessScheduleStart"],[te,"loudnessScheduleEnd"]])e.addEventListener("change",()=>b({[i]:e.value,loudnessOverrideUntil:0}));const Ze=J("loudness-change",e=>{j.checked=e});function me(e){j.checked=ut(e).enabled,H.checked=e.loudnessScheduleEnabled,ee.value=e.loudnessScheduleStart,te.value=e.loudnessScheduleEnd,ee.disabled=te.disabled=!H.checked,C.value=mt(e),S.value=String(gt(e)),Qe.hidden=C.value==="off"}me(a.settings);const Xe=J("settings-change",me);C.addEventListener("change",()=>b({volumeLevelling:C.value})),S.addEventListener("change",()=>b({levellingPreamp:Number(S.value)})),ba(t,a.settings);const ae=t.querySelector('input[data-field="showTechnicalDetails"]');ae.checked=a.settings.showTechnicalDetails===!0,ae.addEventListener("change",()=>b({showTechnicalDetails:ae.checked}));const se=t.querySelector('input[data-field="showExplicitContent"]');se.checked=a.settings.showExplicitContent===!0,se.addEventListener("change",()=>ct(se.checked));const A=t.querySelector('input[data-field="recordingEnabled"]');A.checked=a.settings.recordingEnabled!==!1;const R=t.querySelector('select[data-field="recordingQuality"]');R.value=a.settings.recordingQuality,R.disabled=!A.checked,A.addEventListener("change",()=>{R.disabled=!A.checked,b({recordingEnabled:A.checked})}),R.addEventListener("change",()=>b({recordingQuality:R.value}));for(const e of t.querySelectorAll("input[data-source]"))e.checked=a.settings.enabledSources[e.dataset.source]!==!1,e.addEventListener("change",()=>ft(e.dataset.source,e.checked));const I=t.querySelector("[data-ffmpeg-destination]"),be=t.querySelector("[data-ffmpeg-summary]"),z=t.querySelector("[data-ffmpeg-state]"),Je=t.querySelector("[data-ffmpeg-detail]"),et=t.querySelector("[data-ffmpeg-progress]"),tt=t.querySelector("[data-ffmpeg-progress-bar]"),V=t.querySelector('[data-act="ffmpeg-install"]'),W=t.querySelector('[data-act="ffmpeg-repair"]'),G=t.querySelector('[data-act="ffmpeg-cancel"]'),K=t.querySelector('[data-act="ffmpeg-remove"]'),ie=t.querySelector("[data-ffmpeg-destination-note]"),ye=t.querySelector("[data-runtime-portable]"),ke=t.querySelector("[data-runtime-downloads]"),we=t.querySelector("[data-runtime-tools]"),P=t.querySelector("[data-runtime-writable]"),oe=t.querySelector('[data-act="open-downloads"]'),F=t.querySelector("#settings-server-port"),ne=t.querySelector('[data-act="save-server-port"]'),w=t.querySelector("[data-server-port-status]");let Y=0,re=null,f=!1;function le(){return I.value}function Se(e){const i=le()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${e} ${$e} from ${de}?

Download size: ${Te}.
Destination: ${i}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function Ce(e){if(f)return;re=e;const i=e.state==="installing",u=e.state.charAt(0).toUpperCase()+e.state.slice(1);z.textContent!==u&&(z.textContent=u),z.dataset.state=e.state,be.textContent=e.state==="ready"?`${e.source} toolchain is ready for recording.`:e.actionable_reason||e.error?.message||"A capable FFmpeg toolchain is not available.",Je.textContent=[e.version,e.ffmpeg_path].filter(Boolean).join(" | "),et.hidden=!i,tt.style.width=`${Math.round((e.progress||0)*100)}%`,V.disabled=i,I.disabled=i,W.hidden=i||!["error","cancelled"].includes(e.state),G.hidden=!i,K.hidden=!(e.managed&&["portable","LocalAppData"].includes(e.source))||i,i&&at()}function Ee(e){f||(z.textContent="Unavailable",z.dataset.state="error",be.textContent=e?.message||"FFmpeg status could not be checked.")}async function _e(){window.clearTimeout(Y);try{const e=await Nt();f||Ce(e)}catch(e){f||Ee(e)}}function at(){window.clearTimeout(Y),f||(Y=window.setTimeout(_e,750))}async function Q(e){for(const i of[V,W,G,K])i.disabled=!0;try{const i=await e();f||Ce(i)}catch(i){f||Ee(i)}finally{if(f)return;const i=re?.state==="installing";V.disabled=i,I.disabled=i,W.disabled=!1,G.disabled=!1,K.disabled=!1}}V.addEventListener("click",()=>{confirm(Se("Install"))&&Q(()=>Ht(le()))}),W.addEventListener("click",()=>{confirm(Se("Repair"))&&Q(()=>Vt(le()))}),G.addEventListener("click",()=>Q(()=>Ut())),K.addEventListener("click",()=>{const e=re?.source;["portable","LocalAppData"].includes(e)&&confirm(`Remove only the managed FFmpeg copy from ${e}?`)&&(I.value=e,Q(()=>jt(e)))}),ne.addEventListener("click",async()=>{const e=Number(F.value);if(!Number.isInteger(e)||e<1024||e>65535){w.textContent="Enter a whole port number from 1024 through 65535.",w.dataset.state="error",F.focus();return}ne.disabled=!0,w.textContent="Saving your profile and local server port…",w.dataset.state="checking";const i=He();try{await St();const u=await Ot(e),q=Number(u?.next_launch_port);F.value=Number.isInteger(q)?String(q):String(e),w.textContent=`Saved port ${F.value}. Restart World Media to use it.`,w.dataset.state="ready"}catch(u){w.textContent=u?.message||"Local server port could not be saved.",w.dataset.state="error"}finally{i(),f||(ne.disabled=!1)}}),Ft().then(e=>{if(f)return;ye.textContent=e.portable_root,ke.textContent=e.downloads_root,we.textContent=e.tools_root,P.textContent=e.portable_writable?"Portable writable":"Portable read-only",P.dataset.state=e.portable_writable?"ready":"error";const i=Number.isInteger(e.server_port)?e.server_port:null,u=Number.isInteger(e.next_launch_port)?e.next_launch_port:null;u&&(F.value=String(u)),i&&u?(w.textContent=i===u?`Using local port ${i}.`:`Using local port ${i}; port ${u} is saved for next launch.`,w.dataset.state="ready"):(w.textContent="Local server port unavailable.",w.dataset.state="error"),e.portable_writable?ie.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(I.value="LocalAppData",ie.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{f||(ye.textContent="Unavailable",ke.textContent="Unavailable",we.textContent="Unavailable",P.textContent="Runtime status unavailable",P.dataset.state="error",ie.textContent="Choose a destination; writability is verified before download.",w.textContent="Local server port unavailable.",w.dataset.state="error")}),oe.addEventListener("click",async()=>{oe.disabled=!0;try{if(await ge(),f)return;P.textContent="Downloads folder opened",P.dataset.state="ready"}catch(e){if(f)return;P.textContent=e?.message||"Downloads folder could not be opened",P.dataset.state="error"}finally{f||(oe.disabled=!1)}}),Jt(t),la({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>f}),Rt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>nt()?[...T().favorites,...De()].map(e=>e?.title):null,isDisposed:()=>f}),_e();const st=pa({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),check:({signal:e})=>B("/api/v1/updates/check",{method:"GET",signal:e}),isDisposed:()=>f});ha({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:kt,onDone:()=>X(),isDisposed:()=>f});const M=t.querySelector("[data-cache-save]"),$=t.querySelector("[data-cache-refresh]"),O=t.querySelector("[data-cache-age]"),N=t.querySelector("[data-cache-size]"),E=t.querySelector("[data-cache-status]"),U=t.querySelector('[data-act="purge-cache"]'),xe=[M,$,O,N].filter(Boolean);for(const e of xe)e.disabled=!0;let x=0;const D=e=>{const i=Number(e)||0;return i<1024?`${i} B`:i<1048576?`${(i/1024).toFixed(1)} KB`:`${(i/1048576).toFixed(1)} MB`},ce=(e,i="")=>{if(f||!e)return;const u=e.policy||{};M&&typeof u.save_caches=="boolean"&&(M.checked=u.save_caches),$&&u.catalog_refresh_hours!=null&&($.value=String(u.catalog_refresh_hours)),$&&typeof u.save_caches=="boolean"&&($.disabled=!u.save_caches),O&&u.max_age_days!=null&&(O.value=String(u.max_age_days)),N&&u.max_size_mb!=null&&(N.value=String(u.max_size_mb));const q=`${D(e.total_bytes)} cached (App & artwork: ${D(e.app_cache_bytes)} · Browser: ${D(e.browser_cache_bytes)}).`;E&&(E.textContent=i?`${i} ${q}`:q)},it=async()=>{const e=++x;try{const i=await B("/api/v1/cache/status");if(f||e!==x)return;for(const u of xe)u.disabled=!1;ce(i)}catch{!f&&e===x&&E&&(E.textContent="Cache status unavailable.")}},Z=async()=>{const e=++x;try{const i=await B("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!M?.checked,catalog_refresh_hours:Number($?.value??6),max_age_days:Number(O?.value||0),max_size_mb:Number(N?.value||0)}});if(f||e!==x)return;M?.checked||qe();const u=i?.removed_files>0?`Pruned ${i.removed_files} files (${D(i.freed_bytes)}).`:"Policy saved.";ce(i?.stats,u)}catch{!f&&e===x&&E&&(E.textContent="Could not update cache settings.")}};M?.addEventListener("change",Z),$?.addEventListener("change",Z),O?.addEventListener("change",Z),N?.addEventListener("change",Z),U?.addEventListener("click",async()=>{if(!U||U.disabled)return;const e=++x;U.disabled=!0,E&&(E.textContent="Purging disposable cache...");try{const i=await B("/api/v1/cache/purge",{method:"POST",body:{}});if(f||e!==x)return;qe(),ce(i?.stats,`Purged ${i?.removed_files||0} files (${D(i?.freed_bytes||0)}).`)}catch{!f&&e===x&&E&&(E.textContent="Could not purge disposable cache.")}finally{f||(U.disabled=!1)}}),it();const Le=e=>{if(t.querySelector(".pack-dialog[open]"))return;if(e.key==="Escape"){e.preventDefault(),X();return}if(e.key!=="Tab")return;const i=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(ot=>ot.getClientRects().length>0);if(!i.length)return;const u=i[0],q=i[i.length-1];e.shiftKey&&document.activeElement===u?(e.preventDefault(),q.focus()):!e.shiftKey&&document.activeElement===q&&(e.preventDefault(),u.focus())};function X(){if(f)return;f=!0,st.cancel(),window.clearTimeout(Y),L?.(),v(),Xe(),Ze();const e=document.getElementById("app");e&&(e.inert=!1),t.remove(),document.removeEventListener("keydown",Le),s?.focus&&s.focus()}return t.querySelector('[data-act="close"]').addEventListener("click",X),t.addEventListener("click",e=>{e.target===t&&X()}),document.addEventListener("keydown",Le),t._activate=()=>{const e=document.getElementById("app");e&&(e.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var ua="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Oe="Could not check for updates right now. Try again later.";function pa({button:a,status:s,link:t,check:d,isDisposed:l=()=>!1}){if(!a||!s)return{run:async()=>{},cancel:()=>{}};const h=a.textContent;let n=!1,o=null;function p(){o?.abort(),o=null}async function r(){if(!n){n=!0,o=new AbortController,a.disabled=!0,a.textContent="Checking…",s.textContent="Checking GitHub for the latest release…",delete s.dataset.state,t&&(t.hidden=!0);try{const c=await d({signal:o.signal});if(l()||o?.signal.aborted)return;const v=c?.current_version||Ye,m=c?.latest_version||"";c?.update_available&&m?(s.textContent=`Update available: v${m} (you have v${v}).`,s.dataset.state="ok",t&&(t.href=typeof c.release_url=="string"&&c.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?c.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1)):m?(s.textContent=`You are up to date (v${v}).`,s.dataset.state="ok"):(s.textContent=Oe,s.dataset.state="error")}catch{if(l()||o?.signal.aborted)return;s.textContent=Oe,s.dataset.state="error"}finally{n=!1,o=null,l()||(a.disabled=!1,a.textContent=h)}}}return a.addEventListener("click",()=>{r()}),{run:r,cancel:p}}function ha({button:a,status:s,confirmClear:t,clear:d,onDone:l,isDisposed:h=()=>!1}){const n=a.textContent;let o=!1;async function p(){if(!(o||!t())){o=!0,a.disabled=!0,a.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await d(),h()||l()}catch{if(h())return;s.textContent=ua,s.dataset.state="error",s.hidden=!1}finally{o=!1,h()||(a.disabled=!1,a.textContent=n)}}}return a.addEventListener("click",()=>{p()}),{run:p}}var fa="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",va="The limit is from 2% to 80%.",ga=5e3,ma=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function ba(a,s,{save:t=b,openAbout:d=ya,setTimer:l=(n,o)=>setTimeout(n,o),clearTimer:h=n=>clearTimeout(n)}={}){const n=a.querySelector('select[data-field="processorUse"]'),o=a.querySelector('input[data-field="processorLimit"]'),p=a.querySelector("[data-processor-limit-hint]"),r=a.querySelector("[data-processor-limit-hints]"),c=a.querySelector("[data-processor-limit-note]");let v=null;const m=()=>{v!==null&&h(v),v=null,r?.classList?.remove("is-noting"),c&&(c.textContent="")},L=()=>{c&&(v!==null&&h(v),r?.classList?.add("is-noting"),c.textContent=va,v=l(()=>{v=null,m()},ga))};if(!n||!o)return;let k={processorUse:ze(s?.processorUse),processorLimit:Ie(s?.processorLimit)};const y=()=>{const g=Gt(k);n.value=g.level,o.value=String(g.limit),o.disabled=!g.readsUse,p&&(p.textContent=ma[g.level])};y(),n.addEventListener("change",()=>{k={processorUse:ze(n.value),processorLimit:null},m(),t(k),y()}),o.addEventListener("change",()=>{const g=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(g)&&(g<2||g>80)?L():m(),k={...k,processorLimit:Ie(o.value)},t({processorLimit:k.processorLimit}),y()}),a.querySelector('[data-act="processor-about"]')?.addEventListener("click",g=>{g.preventDefault(),d(a)})}function ya(a){he("about",T().settings)&&((a.closest?.("[data-settings-modal]")||a).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),ka())}function Ne(a){a?.scrollIntoView?.({block:"start"}),a?.focus?.({preventScroll:!0})}function ka(){const a=document.getElementById("about-processor-use");if(a){Ne(a);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const d=new MutationObserver(()=>{const h=document.getElementById("about-processor-use");h&&(l(),Ne(h))});function l(){d.disconnect(),clearTimeout(t)}d.observe(s,{childList:!0,subtree:!0}),t=setTimeout(l,3e3)}function Pa(){const a=document.getElementById("modal-host")||document.body,s=a.querySelector?.("[data-settings-modal]");if(s){s.querySelector?.('[data-act="close"]')?.focus();return}const t=da();a.appendChild(t),t._activate?.()}export{ua as CLEAR_CACHE_FAILED,ma as PROCESSOR_LIMIT_HINTS,ga as PROCESSOR_LIMIT_NOTE_MS,va as PROCESSOR_LIMIT_RANGE_TEXT,fa as PROCESSOR_USE_HINT,Oe as UPDATE_CHECK_FAILED,ha as bindClearCache,ba as bindProcessorUse,pa as bindUpdateCheck,ya as openProcessorAbout,Pa as openSettings};
