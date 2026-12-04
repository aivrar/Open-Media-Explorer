import{$i as it,Ba as ot,Bi as nt,Ca as rt,Gi as je,H as lt,Ji as ct,L as k,Ma as dt,Mn as ut,Nn as pt,O as ht,On as ft,Pn as vt,Ra as ge,Ri as mt,U as gt,Va as Ve,W as se,Wn as bt,_ as A,_a as be,_i as yt,aa as kt,b as St,c as wt,di as Ct,kn as ve,lo as Et,m as _t,n as xt,pa as He,r as Lt,s as Tt,t as qt,uo as Pt,vi as $t,za as Mt}from"./state-VeYPu3GP.js";import{n as Pe}from"./sources-BMms9Fd1.js";import{C as At,L as $e,S as ye,Tt as Bt,_ as It,b as Rt,f as Me,g as zt,h as Ft,i as Ot,m as Ae,p as pe,v as Nt,x as Ut,y as Dt}from"./index-B9rFzE9i.js";import{n as R}from"./capture-client-Taj5-GIm.js";import{n as Be}from"./tuner-background-EOGP5WUB.js";import{C as Ie,b as Re,y as ze}from"./stream-quality-BCS7UeAR.js";import{d as Fe,f as Oe,n as jt,p as Vt,r as Ht}from"./processor-budget-CxltLoGI.js";async function We(a,{ensurePlaylists:s=!1}={}){return s&&await be(a),!A().favorites.length&&!He().length?{}:(it().loaded||await je({request:a}),ct())}async function Wt(a,s=R){const t=a.include_images!==!1&&await We(s,{ensurePlaylists:a.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...a,picture_keys:t}:a})}function Gt(a){const s=new URL(a.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(a.type);return{id:a.id,title:a.title,source:a.source,type:a.type,stream_url:a.stream_url,content_rating:a.content_rating,stream_kind:s.endsWith(".m3u8")?"hls":s.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(a.type)?"live":"on-demand",_extra:{artworkUrl:a.artwork_url,playlistName:a.playlist_name,backupStreamUrls:a.backup_urls}}}function Ne(a){if(!a.ok)throw new Error(a.error);return a}function Kt(a,s){const t=new Set(A().favorites.map(n=>n.id)),p=[],l=[],c=[];for(const n of a.favorites){const u=n.destination_id;if(!u)throw new Error("The pack is missing a destination favorite ID.");t.has(u)||(p.push(Gt({...n,id:u})),t.add(u)),l.push([u,n.categories]),c.push([u,a.favorite_names?.[n.id]||n.custom_name])}const r=Tt(p,{allOrNothing:!0});if(r.failed||r.leftOut||r.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=r.added,s.favorites_skipped=a.favorites.length-r.added;const o=new Set(a.categories);for(const[,n]of l)for(const u of n)o.add(u);const d=Ne(Bt(o,l));s.categories=d.added,s.categories_skipped=d.skipped,s.names_skipped=Ne(At(c)).skipped}async function Yt(a,s=R){if(!a||!/\.zip$/i.test(a.name))throw new Error("Choose a media pack .zip file.");if(!a.size)throw new Error("The chosen ZIP file is empty.");if(a.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!_t())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,p]=await Promise.all([Ot(a),We(s)]),{names:l}=kt(),c=A().favorites.filter(n=>!St(n)).map(n=>({id:n.id,title:n.title,stream_url:n.stream_url,effective_main:dt(n).main,custom_name:l.get(n.id)||n.custom_name||""}));let r,o;const d=[];try{r=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:c,picture_keys:p,favorite_room:Math.max(0,qt-c.length)}}),o={...r.summary,favorites:0,categories:0},Kt(r,o)}catch(n){d.push(n?.message||"Media pack import failed.")}finally{const[n,u]=await Promise.allSettled([be(s,{refresh:!0}),je({request:s,afterCurrent:!0})]);n.status==="rejected"&&d.push("Could not refresh playlists."),u.status==="rejected"?d.push("Could not refresh station images."):u.value?.problem&&d.push("Could not refresh station images: "+u.value.problem),o&&ot()}if(d.length){const n=o?Ke({...r,summary:o}).replace(/\.?$/,". "):"";throw new Error(n+d.join(" "))}return{...r,summary:o}}function Ge({omitted_urls:a,omitted_streams:s,promoted_backups:t,skipped_images:p,local_favorites:l}){const c=[];return l&&c.push(l+" local-file "+(l===1?"favorite":"favorites")+" left out"),p&&c.push(p+" skipped "+(p===1?"image":"images")),a&&c.push(a+" withheld "+(a===1?"address":"addresses")),s&&c.push(s+" omitted "+(s===1?"entry":"entries")),t&&c.push(t+" promoted "+(t===1?"backup":"backups")),c.length?" "+c.join(", ")+".":""}function Zt(a){if(!a)return"";const s=[[a.playlists,"playlist","playlists"],[a.favorites,"favorite","favorites"],[a.categories,"category","categories"],[a.images,"image","images"]].filter(([t])=>t>0).map(([t,p,l])=>t+" "+(t===1?p:l));return s.length?" Included "+s.join(", ")+".":""}function Ke({name:a,summary:s,...t}){const p=[[s.playlists,"playlist","playlists"],[s.favorites,"favorite","favorites"],[s.categories,"category","categories"],[s.images,"image","images"]].map(([r,o,d])=>"+"+r+" "+(r===1?o:d)).join(", "),l=(s.playlists_skipped||0)+(s.favorites_skipped||0),c=[];return s.categories_skipped&&c.push(s.categories_skipped+(s.categories_skipped===1?" category":" categories")+" skipped at the limit"),s.names_skipped&&c.push(s.names_skipped+(s.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+a+'": '+p+(l?" ("+l+" duplicate"+(l===1?"":"s")+" skipped)":"")+(c.length?" ("+c.join(", ")+")":"")+Ge(t)}function Qt(a,{list:s=be,flush:t=ge,create:p=Wt,importFile:l=Yt,openFolder:c=ye}={}){const r=a.querySelector("[data-media-packs]"),o=r.querySelector("dialog"),d=o.querySelector("form"),n=r.querySelector('[role="status"]'),u=r.querySelector("[data-pack-folder]"),v=r.querySelector('input[type="file"]'),g=r.querySelector("[data-pack-export]"),T=r.querySelector("[data-pack-import]"),S=d.querySelector(".pack-dialog-error"),w=d.querySelector('[type="submit"]'),b=o.querySelector("[data-pack-cancel]"),O=w.textContent;function z(m,y){n.dataset.state="error",n.textContent=m,o.open?(S.textContent=m,S.hidden=!1,y?y.focus():S.scrollIntoView?.({block:"nearest"})):n.scrollIntoView?.({block:"nearest"})}async function q(m){if(!g.disabled){g.disabled=T.disabled=!0,u.hidden=!0,delete n.dataset.state,S.hidden=!0;try{await m()}catch(y){z(y?.message||"Media pack operation failed.")}finally{g.disabled=T.disabled=!1}}}g.addEventListener("click",()=>q(async()=>{n.textContent="Loading playlists...";const m=await s();if(!r.isConnected)return;const y=d.querySelector("[data-pack-playlists]");y.replaceChildren(),y.parentElement.hidden=!m.length;for(const x of m){const B=document.createElement("label"),E=document.createElement("input");E.type="checkbox",E.name="playlist",E.value=x.id,E.checked=!0,B.append(E,document.createTextNode(x.name)),y.append(B)}d.elements.packName.value.trim()||(d.elements.packName.value=m.length===1&&m[0].name?.trim()||"My Media Pack"),n.textContent="",o.showModal(),d.elements.packName.focus()})),o.addEventListener("close",()=>(u.hidden?g:u).focus()),o.addEventListener("cancel",m=>{w.disabled&&m.preventDefault()}),b.addEventListener("click",()=>{b.disabled||o.close()}),d.addEventListener("submit",m=>{if(m.preventDefault(),w.disabled||!o.open)return;const y=new FormData(d),x=String(y.get("packName")||"").trim();if(!x)return z("Enter a pack name.",d.elements.packName);const B=y.getAll("type");if(!B.length)return z("Choose at least one media type.",d.querySelector('[name="type"]'));q(async()=>{b.disabled=w.disabled=!0,w.textContent=n.textContent="Exporting media pack...";try{const E=await t();if(!E?.saved)throw new Error(E?.error?.message||"Could not save your latest profile before exporting.");const P=await p({name:x,description:y.get("description"),media_types:B,playlist_ids:y.getAll("playlist"),include_favorites:y.has("favorites"),include_images:y.has("images")});if(!P?.filename||!P.path)throw new Error("The app did not confirm where the pack was saved.");n.textContent="Saved "+P.filename+" in app downloads ("+P.path+")."+Zt(P.summary)+Ge(P),u.hidden=!1,o.close(),n.scrollIntoView?.({block:"nearest"})}finally{b.disabled=w.disabled=!1,w.textContent=O}})}),T.addEventListener("click",()=>v.click()),v.addEventListener("change",()=>{const m=v.files[0];v.value="",m&&q(async()=>{n.textContent="Importing media pack...",n.textContent=Ke(await l(m))})}),u.addEventListener("click",async()=>{try{await c()}catch(m){z(m?.message||"Could not open the downloads folder.")}})}var Xt="/api/v1/backup/create",Jt="Back up my data",ea="Creating backup…",ta="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",aa="Backup failed: the backup could not be created.";function Ye(a={}){return R(Xt,{...a,method:"POST",body:{}})}function he(a){const s=Number(a);return Number.isInteger(s)&&s>0?s:0}function fe(a,s,t){return`${a} ${a===1?s:t}`}function sa(a){const s=typeof a?.name=="string"&&a.name?a.name:"backup file",t=a?.summary||{};let p=`Backup saved: ${s} (${fe(he(t.favorites),"favorite","favorites")}, ${fe(he(t.playlists),"playlist","playlists")})`;const l=he(t.favorites_skipped);return l&&(p+=`. ${fe(l,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${l===1?"it":"them"} out`),p}var me=class extends Error{constructor(a){super(ta),this.name="BackupFlushError",this.cause=a}};async function ia({flush:a=ge,create:s=Ye,suspend:t=Ve}={}){const p=t();try{let l;try{l=await a()}catch(c){throw new me(c)}if(l?.saved!==!0)throw new me(null);return await s()}finally{p()}}function oa(a){if(a instanceof me)return a.message;const s=typeof a?.message=="string"?a.message.trim():"";return s?`Backup failed: ${s}`:aa}function na({button:a,status:s,openButton:t,flush:p=ge,create:l=Ye,openFolder:c=ye,isDisposed:r=()=>!1}){let o=!1;t.hidden=!0;function d(v,g){s.textContent=v,s.dataset.state=g}async function n(){if(!o){o=!0,a.disabled=!0,a.textContent=ea,t.hidden=!0,d("","checking");try{const v=await ia({flush:p,create:l});if(r())return;d(sa(v),"ready"),t.hidden=!1}catch(v){if(r())return;d(oa(v),"error")}finally{o=!1,r()||(a.disabled=!1,a.textContent=Jt)}}}async function u(){t.disabled=!0;try{await c()}catch(v){if(r())return;d(`The folder could not be opened: ${typeof v?.message=="string"&&v.message.trim()?v.message.trim():"it is not available."}`,"error")}finally{r()||(t.disabled=!1)}}return a.addEventListener("click",()=>{n()}),t.addEventListener("click",()=>{u()}),{backUp:n,open:u}}var ra={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Ze="0.2.11";function la(){const a=A(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${bt.map(({id:e,label:i})=>`<option value="${e}">${i}</option>`).join("")}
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
              ${xt.map(e=>`<option value="${e}">${Lt[e]}</option>`).join("")}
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
              ${ut.map(e=>`<option value="${e}">${pt[e]}</option>`).join("")}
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
            ${Object.entries(ft).map(([e,i])=>`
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
              ${Object.entries(Ct).map(([e,i])=>`<option value="${e}">${i}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(e,i)=>{const h=-12+i;return`<option value="${h}">${h>0?"+":""}${h} dB</option>`}).join("")}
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
                  ${ze.map(e=>`<li><strong>${Re[e]}</strong>: ${ra[e]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${ze.map(e=>`<option value="${e}">${Re[e]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${pa}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Ht.map(e=>`<option value="${e}">${jt[e]}</option>`).join("")}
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
              Managed install: <strong>${Ae}</strong> from
              <a href="https://github.com/${pe}" target="_blank" rel="noreferrer">${pe}</a>
              (${Me}). This GPL build is downloaded only after confirmation, verified against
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
              <span id="pack-settings-status" class="description backup-status" role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button type="button" class="btn" data-pack-export>Export Pack...</button>
              <button type="button" class="btn" data-pack-import>Import Pack...</button>
              <input type="file" accept=".zip" aria-label="Choose media pack" hidden />
              <button type="button" class="btn" data-pack-folder aria-describedby="pack-settings-status" hidden>Open folder</button>
            </div>
            <dialog class="pack-dialog" aria-labelledby="pack-dialog-title">
              <form novalidate>
                <h2 id="pack-dialog-title">Export media pack</h2>
                <label>Pack name<input name="packName" required maxlength="80" /></label>
                <label>Description (optional)<input name="description" maxlength="240" /></label>
                <p class="description">Public radio and IPTV stream parameters are kept. Addresses with credentials, opaque tokens, private hosts, or fragments are omitted.</p>
                <fieldset><legend>Media types</legend>
                  ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([e,i])=>`<label><input type="checkbox" name="type" value="${e}" checked /> ${i}</label>`).join("")}
                </fieldset>
                <fieldset><legend>Playlists</legend><div data-pack-playlists></div></fieldset>
                <label><input type="checkbox" name="favorites" checked /> Include favorites &amp; chips</label>
                <label><input type="checkbox" name="images" checked /> Include custom images</label>
                <div class="pack-dialog-footer">
                  <p class="pack-dialog-error" role="alert" hidden></p>
                  <div class="backup-actions">
                    <button type="button" class="btn" data-pack-cancel>Cancel</button>
                    <button type="submit" class="btn" aria-live="polite">Export pack</button>
                  </div>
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
              <span id="settings-station-images-note" class="description">${mt}</span>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${Ze} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${Pe.map(e=>`<li>${e.displayName} — ${e.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const p=t.querySelector('select[data-field="theme"]');p.value=a.settings.theme,p.addEventListener("change",()=>k({theme:p.value}));const l=t.querySelector('select[data-field="defaultMode"]');l.value=a.settings.defaultMode,l.addEventListener("change",()=>k({defaultMode:l.value}));const c=t.querySelector('select[data-field="libraryCardSize"]');c.value=ht(a.settings.libraryCardSize),c.addEventListener("change",()=>k({libraryCardSize:c.value}));const r=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');r.checked=a.settings.hideFavoriteMoveButtons===!0,r.addEventListener("change",()=>k({hideFavoriteMoveButtons:r.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=vt(a.settings.tunerCardSize),o.addEventListener("change",()=>k({tunerCardSize:o.value}));const d=t.querySelectorAll("input[data-show-tab]"),n=t.querySelector('[data-act="processor-about"]');function u(e){for(const i of d)i.checked=ve(i.dataset.showTab,e);n.hidden=!ve("about",e)}u(a.settings);for(const e of d)e.disabled||e.addEventListener("change",()=>k({tabsShown:{...A().settings.tabsShown,[e.dataset.showTab]:e.checked}}));const v=se("settings-change",u),g=t.querySelector('input[data-field="tunerVisualizerBackground"]');let T=null;g&&(g.checked=a.settings.tunerVisualizerBackground===!0,g.addEventListener("change",()=>k({tunerVisualizerBackground:g.checked})),T=se("settings-change",e=>{g.checked=e.tunerVisualizerBackground===!0}));const S=t.querySelector('input[data-field="soundMeter"]');S.checked=a.settings.soundMeter!==!1,S.addEventListener("change",()=>k({soundMeter:S.checked}));const w=t.querySelector('select[data-field="bestStreamMode"]');w.value=Ie(a.settings),w.addEventListener("change",()=>k({bestStreamMode:Ie({bestStreamMode:w.value})}));const b=t.querySelector('[data-field="volumeLevelling"]'),O=t.querySelector('[data-field="levellingPreamp"]'),z=t.querySelector("[data-levelling-preamp]"),q=t.querySelector("#night-mode"),m=t.querySelector("#night-schedule"),y=t.querySelector("#night-start"),x=t.querySelector("#night-end");q.addEventListener("change",()=>k(Pt(A().settings,q.checked))),m.addEventListener("change",()=>k({loudnessScheduleEnabled:m.checked,loudnessOverrideUntil:0}));for(const[e,i]of[[y,"loudnessScheduleStart"],[x,"loudnessScheduleEnd"]])e.addEventListener("change",()=>k({[i]:e.value,loudnessOverrideUntil:0}));const B=se("loudness-change",e=>{q.checked=e});function E(e){q.checked=Et(e).enabled,m.checked=e.loudnessScheduleEnabled,y.value=e.loudnessScheduleStart,x.value=e.loudnessScheduleEnd,y.disabled=x.disabled=!m.checked,b.value=yt(e),O.value=String($t(e)),z.hidden=b.value==="off"}E(a.settings);const P=se("settings-change",E);b.addEventListener("change",()=>k({volumeLevelling:b.value})),O.addEventListener("change",()=>k({levellingPreamp:Number(O.value)})),ma(t,a.settings);const ie=t.querySelector('input[data-field="showTechnicalDetails"]');ie.checked=a.settings.showTechnicalDetails===!0,ie.addEventListener("change",()=>k({showTechnicalDetails:ie.checked}));const oe=t.querySelector('input[data-field="showExplicitContent"]');oe.checked=a.settings.showExplicitContent===!0,oe.addEventListener("change",()=>lt(oe.checked));const N=t.querySelector('input[data-field="recordingEnabled"]');N.checked=a.settings.recordingEnabled!==!1;const U=t.querySelector('select[data-field="recordingQuality"]');U.value=a.settings.recordingQuality,U.disabled=!N.checked,N.addEventListener("change",()=>{U.disabled=!N.checked,k({recordingEnabled:N.checked})}),U.addEventListener("change",()=>k({recordingQuality:U.value}));for(const e of t.querySelectorAll("input[data-source]"))e.checked=a.settings.enabledSources[e.dataset.source]!==!1,e.addEventListener("change",()=>gt(e.dataset.source,e.checked));const D=t.querySelector("[data-ffmpeg-destination]"),ke=t.querySelector("[data-ffmpeg-summary]"),j=t.querySelector("[data-ffmpeg-state]"),Qe=t.querySelector("[data-ffmpeg-detail]"),Xe=t.querySelector("[data-ffmpeg-progress]"),Je=t.querySelector("[data-ffmpeg-progress-bar]"),Y=t.querySelector('[data-act="ffmpeg-install"]'),Z=t.querySelector('[data-act="ffmpeg-repair"]'),Q=t.querySelector('[data-act="ffmpeg-cancel"]'),X=t.querySelector('[data-act="ffmpeg-remove"]'),ne=t.querySelector("[data-ffmpeg-destination-note]"),Se=t.querySelector("[data-runtime-portable]"),we=t.querySelector("[data-runtime-downloads]"),Ce=t.querySelector("[data-runtime-tools]"),$=t.querySelector("[data-runtime-writable]"),re=t.querySelector('[data-act="open-downloads"]'),V=t.querySelector("#settings-server-port"),le=t.querySelector('[data-act="save-server-port"]'),C=t.querySelector("[data-server-port-status]");let J=0,ce=null,f=!1;function de(){return D.value}function Ee(e){const i=de()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${e} ${Ae} from ${pe}?

Download size: ${Me}.
Destination: ${i}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function _e(e){if(f)return;ce=e;const i=e.state==="installing",h=e.state.charAt(0).toUpperCase()+e.state.slice(1);j.textContent!==h&&(j.textContent=h),j.dataset.state=e.state,ke.textContent=e.state==="ready"?`${e.source} toolchain is ready for recording.`:e.actionable_reason||e.error?.message||"A capable FFmpeg toolchain is not available.",Qe.textContent=[e.version,e.ffmpeg_path].filter(Boolean).join(" | "),Xe.hidden=!i,Je.style.width=`${Math.round((e.progress||0)*100)}%`,Y.disabled=i,D.disabled=i,Z.hidden=i||!["error","cancelled"].includes(e.state),Q.hidden=!i,X.hidden=!(e.managed&&["portable","LocalAppData"].includes(e.source))||i,i&&et()}function xe(e){f||(j.textContent="Unavailable",j.dataset.state="error",ke.textContent=e?.message||"FFmpeg status could not be checked.")}async function Le(){window.clearTimeout(J);try{const e=await zt();f||_e(e)}catch(e){f||xe(e)}}function et(){window.clearTimeout(J),f||(J=window.setTimeout(Le,750))}async function ee(e){for(const i of[Y,Z,Q,X])i.disabled=!0;try{const i=await e();f||_e(i)}catch(i){f||xe(i)}finally{if(f)return;const i=ce?.state==="installing";Y.disabled=i,D.disabled=i,Z.disabled=!1,Q.disabled=!1,X.disabled=!1}}Y.addEventListener("click",()=>{confirm(Ee("Install"))&&ee(()=>Ut(de()))}),Z.addEventListener("click",()=>{confirm(Ee("Repair"))&&ee(()=>Dt(de()))}),Q.addEventListener("click",()=>ee(()=>Ft())),X.addEventListener("click",()=>{const e=ce?.source;["portable","LocalAppData"].includes(e)&&confirm(`Remove only the managed FFmpeg copy from ${e}?`)&&(D.value=e,ee(()=>Nt(e)))}),le.addEventListener("click",async()=>{const e=Number(V.value);if(!Number.isInteger(e)||e<1024||e>65535){C.textContent="Enter a whole port number from 1024 through 65535.",C.dataset.state="error",V.focus();return}le.disabled=!0,C.textContent="Saving your profile and local server port…",C.dataset.state="checking";const i=Ve();try{await Mt();const h=await Rt(e),M=Number(h?.next_launch_port);V.value=Number.isInteger(M)?String(M):String(e),C.textContent=`Saved port ${V.value}. Restart World Media to use it.`,C.dataset.state="ready"}catch(h){C.textContent=h?.message||"Local server port could not be saved.",C.dataset.state="error"}finally{i(),f||(le.disabled=!1)}}),It().then(e=>{if(f)return;Se.textContent=e.portable_root,we.textContent=e.downloads_root,Ce.textContent=e.tools_root,$.textContent=e.portable_writable?"Portable writable":"Portable read-only",$.dataset.state=e.portable_writable?"ready":"error";const i=Number.isInteger(e.server_port)?e.server_port:null,h=Number.isInteger(e.next_launch_port)?e.next_launch_port:null;h&&(V.value=String(h)),i&&h?(C.textContent=i===h?`Using local port ${i}.`:`Using local port ${i}; port ${h} is saved for next launch.`,C.dataset.state="ready"):(C.textContent="Local server port unavailable.",C.dataset.state="error"),e.portable_writable?ne.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(D.value="LocalAppData",ne.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{f||(Se.textContent="Unavailable",we.textContent="Unavailable",Ce.textContent="Unavailable",$.textContent="Runtime status unavailable",$.dataset.state="error",ne.textContent="Choose a destination; writability is verified before download.",C.textContent="Local server port unavailable.",C.dataset.state="error")}),re.addEventListener("click",async()=>{re.disabled=!0;try{if(await ye(),f)return;$.textContent="Downloads folder opened",$.dataset.state="ready"}catch(e){if(f)return;$.textContent=e?.message||"Downloads folder could not be opened",$.dataset.state="error"}finally{f||(re.disabled=!1)}}),Qt(t),na({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>f}),nt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>rt()?[...A().favorites,...He()].map(e=>e?.title):null,isDisposed:()=>f}),Le();const tt=da({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),check:({signal:e})=>R("/api/v1/updates/check",{method:"GET",signal:e}),isDisposed:()=>f});ua({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:wt,onDone:()=>ae(),isDisposed:()=>f});const F=t.querySelector("[data-cache-save]"),I=t.querySelector("[data-cache-refresh]"),H=t.querySelector("[data-cache-age]"),W=t.querySelector("[data-cache-size]"),_=t.querySelector("[data-cache-status]"),G=t.querySelector('[data-act="purge-cache"]'),Te=[F,I,H,W].filter(Boolean);for(const e of Te)e.disabled=!0;let L=0;const K=e=>{const i=Number(e)||0;return i<1024?`${i} B`:i<1048576?`${(i/1024).toFixed(1)} KB`:`${(i/1048576).toFixed(1)} MB`},ue=(e,i="")=>{if(f||!e)return;const h=e.policy||{};F&&typeof h.save_caches=="boolean"&&(F.checked=h.save_caches),I&&h.catalog_refresh_hours!=null&&(I.value=String(h.catalog_refresh_hours)),I&&typeof h.save_caches=="boolean"&&(I.disabled=!h.save_caches),H&&h.max_age_days!=null&&(H.value=String(h.max_age_days)),W&&h.max_size_mb!=null&&(W.value=String(h.max_size_mb));const M=`${K(e.total_bytes)} cached (App & artwork: ${K(e.app_cache_bytes)} · Browser: ${K(e.browser_cache_bytes)}).`;_&&(_.textContent=i?`${i} ${M}`:M)},at=async()=>{const e=++L;try{const i=await R("/api/v1/cache/status");if(f||e!==L)return;for(const h of Te)h.disabled=!1;ue(i)}catch{!f&&e===L&&_&&(_.textContent="Cache status unavailable.")}},te=async()=>{const e=++L;try{const i=await R("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!F?.checked,catalog_refresh_hours:Number(I?.value??6),max_age_days:Number(H?.value||0),max_size_mb:Number(W?.value||0)}});if(f||e!==L)return;F?.checked||$e();const h=i?.removed_files>0?`Pruned ${i.removed_files} files (${K(i.freed_bytes)}).`:"Policy saved.";ue(i?.stats,h)}catch{!f&&e===L&&_&&(_.textContent="Could not update cache settings.")}};F?.addEventListener("change",te),I?.addEventListener("change",te),H?.addEventListener("change",te),W?.addEventListener("change",te),G?.addEventListener("click",async()=>{if(!G||G.disabled)return;const e=++L;G.disabled=!0,_&&(_.textContent="Purging disposable cache...");try{const i=await R("/api/v1/cache/purge",{method:"POST",body:{}});if(f||e!==L)return;$e(),ue(i?.stats,`Purged ${i?.removed_files||0} files (${K(i?.freed_bytes||0)}).`)}catch{!f&&e===L&&_&&(_.textContent="Could not purge disposable cache.")}finally{f||(G.disabled=!1)}}),at();const qe=e=>{if(t.querySelector(".pack-dialog[open]"))return;if(e.key==="Escape"){e.preventDefault(),ae();return}if(e.key!=="Tab")return;const i=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(st=>st.getClientRects().length>0);if(!i.length)return;const h=i[0],M=i[i.length-1];e.shiftKey&&document.activeElement===h?(e.preventDefault(),M.focus()):!e.shiftKey&&document.activeElement===M&&(e.preventDefault(),h.focus())};function ae(){if(f)return;f=!0,tt.cancel(),window.clearTimeout(J),T?.(),v(),P(),B();const e=document.getElementById("app");e&&(e.inert=!1),t.remove(),document.removeEventListener("keydown",qe),s?.focus&&s.focus()}return t.querySelector('[data-act="close"]').addEventListener("click",ae),t.addEventListener("click",e=>{e.target===t&&ae()}),document.addEventListener("keydown",qe),t._activate=()=>{const e=document.getElementById("app");e&&(e.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var ca="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Ue="Could not check for updates right now. Try again later.";function da({button:a,status:s,link:t,check:p,isDisposed:l=()=>!1}){if(!a||!s)return{run:async()=>{},cancel:()=>{}};const c=a.textContent;let r=!1,o=null;function d(){o?.abort(),o=null}async function n(){if(!r){r=!0,o=new AbortController,a.disabled=!0,a.textContent="Checking…",s.textContent="Checking GitHub for the latest release…",delete s.dataset.state,t&&(t.hidden=!0);try{const u=await p({signal:o.signal});if(l()||o?.signal.aborted)return;const v=u?.current_version||Ze,g=u?.latest_version||"";u?.update_available&&g?(s.textContent=`Update available: v${g} (you have v${v}).`,s.dataset.state="ok",t&&(t.href=typeof u.release_url=="string"&&u.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?u.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1)):g?(s.textContent=`You are up to date (v${v}).`,s.dataset.state="ok"):(s.textContent=Ue,s.dataset.state="error")}catch{if(l()||o?.signal.aborted)return;s.textContent=Ue,s.dataset.state="error"}finally{r=!1,o=null,l()||(a.disabled=!1,a.textContent=c)}}}return a.addEventListener("click",()=>{n()}),{run:n,cancel:d}}function ua({button:a,status:s,confirmClear:t,clear:p,onDone:l,isDisposed:c=()=>!1}){const r=a.textContent;let o=!1;async function d(){if(!(o||!t())){o=!0,a.disabled=!0,a.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await p(),c()||l()}catch{if(c())return;s.textContent=ca,s.dataset.state="error",s.hidden=!1}finally{o=!1,c()||(a.disabled=!1,a.textContent=r)}}}return a.addEventListener("click",()=>{d()}),{run:d}}var pa="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",ha="The limit is from 2% to 80%.",fa=5e3,va=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function ma(a,s,{save:t=k,openAbout:p=ga,setTimer:l=(r,o)=>setTimeout(r,o),clearTimer:c=r=>clearTimeout(r)}={}){const r=a.querySelector('select[data-field="processorUse"]'),o=a.querySelector('input[data-field="processorLimit"]'),d=a.querySelector("[data-processor-limit-hint]"),n=a.querySelector("[data-processor-limit-hints]"),u=a.querySelector("[data-processor-limit-note]");let v=null;const g=()=>{v!==null&&c(v),v=null,n?.classList?.remove("is-noting"),u&&(u.textContent="")},T=()=>{u&&(v!==null&&c(v),n?.classList?.add("is-noting"),u.textContent=ha,v=l(()=>{v=null,g()},fa))};if(!r||!o)return;let S={processorUse:Oe(s?.processorUse),processorLimit:Fe(s?.processorLimit)};const w=()=>{const b=Vt(S);r.value=b.level,o.value=String(b.limit),o.disabled=!b.readsUse,d&&(d.textContent=va[b.level])};w(),r.addEventListener("change",()=>{S={processorUse:Oe(r.value),processorLimit:null},g(),t(S),w()}),o.addEventListener("change",()=>{const b=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(b)&&(b<2||b>80)?T():g(),S={...S,processorLimit:Fe(o.value)},t({processorLimit:S.processorLimit}),w()}),a.querySelector('[data-act="processor-about"]')?.addEventListener("click",b=>{b.preventDefault(),p(a)})}function ga(a){ve("about",A().settings)&&((a.closest?.("[data-settings-modal]")||a).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),ba())}function De(a){a?.scrollIntoView?.({block:"start"}),a?.focus?.({preventScroll:!0})}function ba(){const a=document.getElementById("about-processor-use");if(a){De(a);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const p=new MutationObserver(()=>{const c=document.getElementById("about-processor-use");c&&(l(),De(c))});function l(){p.disconnect(),clearTimeout(t)}p.observe(s,{childList:!0,subtree:!0}),t=setTimeout(l,3e3)}function xa(){const a=document.getElementById("modal-host")||document.body,s=a.querySelector?.("[data-settings-modal]");if(s){s.querySelector?.('[data-act="close"]')?.focus();return}const t=la();a.appendChild(t),t._activate?.()}export{ca as CLEAR_CACHE_FAILED,va as PROCESSOR_LIMIT_HINTS,fa as PROCESSOR_LIMIT_NOTE_MS,ha as PROCESSOR_LIMIT_RANGE_TEXT,pa as PROCESSOR_USE_HINT,Ue as UPDATE_CHECK_FAILED,ua as bindClearCache,ma as bindProcessorUse,da as bindUpdateCheck,ga as openProcessorAbout,xa as openSettings};
