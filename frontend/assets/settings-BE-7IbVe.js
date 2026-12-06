import{$r as ut,Di as pt,Fa as Pe,Fn as ft,H as ht,Hi as mt,Ia as gt,In as bt,Ji as vt,L as A,La as yt,Li as wt,Ln as kt,Mn as Le,O as St,Pi as Xe,Ra as Je,U as Ct,W as be,_ as te,aa as et,ai as xt,b as _t,c as Lt,da as $e,jn as Et,ka as Pt,ki as $t,m as Tt,n as qt,oi as Mt,oo as At,qn as It,r as Ft,s as Rt,so as Nt,t as Ot,va as Dt}from"./state-mu9Yop1v.js";import{n as Oe}from"./sources-D3BfLC_6.js";import{Dt as Ut,I as De,S as zt,_ as jt,b as tt,d as Ue,f as Ce,g as Ht,h as at,i as Vt,m as st,p as ze,v as Bt,x as Te,y as Wt}from"./index-OzmByfc9.js";import{n as j}from"./capture-client-Taj5-GIm.js";import{Nt as Gt,_t as Kt,dt as Yt}from"./visualizer-settings-hn8AqK75.js";import{n as je}from"./tuner-background-DAnFWA5I.js";import{C as He,b as Ve,y as Be}from"./stream-quality-BCS7UeAR.js";import{d as We,f as Ge,n as Zt,p as Qt,r as Xt}from"./processor-budget-CxltLoGI.js";async function it(e,{ensurePlaylists:s=!1}={}){return s&&await $e(e),!te().favorites.length&&!et().length?{}:(mt().loaded||await Xe({request:e}),wt())}async function Jt(e,s=j){const t=e.include_images!==!1&&await it(s,{ensurePlaylists:e.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function ea(e){const s=new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:s.endsWith(".m3u8")?"hls":s.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(e.type)?"live":"on-demand",_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function Ke(e){if(!e.ok)throw new Error(e.error);return e}function ta(e,s){const t=new Set(te().favorites.map(c=>c.id)),n=[],r=[],u=[];for(const c of e.favorites){const v=c.destination_id;if(!v)throw new Error("The pack is missing a destination favorite ID.");t.has(v)||(n.push(ea({...c,id:v})),t.add(v)),r.push([v,c.categories]),u.push([v,e.favorite_names?.[c.id]||c.custom_name])}const d=Rt(n,{allOrNothing:!0});if(d.failed||d.leftOut||d.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=d.added,s.favorites_skipped=e.favorites.length-d.added;const o=new Set(e.categories);for(const[,c]of r)for(const v of c)o.add(v);const p=Ke(Ut(o,r));s.categories=p.added,s.categories_skipped=p.skipped,s.names_skipped=Ke(zt(u)).skipped}async function aa(e,s=j){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Tt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,n]=await Promise.all([Vt(e),it(s)]),{names:r}=vt(),u=te().favorites.filter(c=>!_t(c)).map(c=>({id:c.id,title:c.title,stream_url:c.stream_url,effective_main:Pt(c).main,custom_name:r.get(c.id)||c.custom_name||""}));let d,o;const p=[];try{d=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:u,picture_keys:n,favorite_room:Math.max(0,Ot-u.length)}}),o={...d.summary,favorites:0,categories:0},ta(d,o)}catch(c){p.push(c?.message||"Media pack import failed.")}finally{const[c,v]=await Promise.allSettled([$e(s,{refresh:!0}),Xe({request:s,afterCurrent:!0})]);c.status==="rejected"&&p.push("Could not refresh playlists."),v.status==="rejected"?p.push("Could not refresh station images."):v.value?.problem&&p.push("Could not refresh station images: "+v.value.problem),o&&yt()}if(p.length){const c=o?rt({...d,summary:o}).replace(/\.?$/,". "):"";throw new Error(c+p.join(" "))}return{...d,summary:o}}var ce=["other reason","other reasons"],sa=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,s])=>e.map(t=>[t,s]))),ue=(e,[s,t])=>e+" "+(e===1?s:t);function ia(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const s=new Map;for(const[d,o]of Object.entries(e)){const p=Number(o);if(!Number.isInteger(p)||p<=0)continue;const c=sa.get(d)??ce;s.set(c,(s.get(c)||0)+p)}const t=[...s].sort((d,o)=>(d[0]===ce)-(o[0]===ce)||o[1]-d[1]),n=t.slice(0,2).filter(([d])=>d!==ce),r=t.reduce((d,[,o])=>d+o,0)-n.reduce((d,[,o])=>d+o,0),u=n.map(([d,o])=>ue(o,d));return r&&u.push(ue(r,ce)),u.length?" ("+u.join(", ")+")":""}function nt({omitted_urls:e,omitted_streams:s,promoted_backups:t,skipped_images:n,local_favorites:r,withheld_reasons:u,skipped_unsupported_favorites:d,withheld_images:o,omitted_logos:p}){const c=[];return r&&c.push(r+" local-file "+(r===1?"favorite":"favorites")+" left out"),d>0&&c.push(ue(d,["unsupported favorite","unsupported favorites"])+" left out"),n&&c.push(n+" skipped "+(n===1?"image":"images")),o>0&&c.push(ue(o,["withheld image","withheld images"])),p>0&&c.push(ue(p,["omitted logo","omitted logos"])),e&&c.push(e+" withheld "+(e===1?"address":"addresses")+ia(u)),s&&c.push(s+" omitted "+(s===1?"entry":"entries")),t&&c.push(t+" promoted "+(t===1?"backup":"backups")),c.length?" "+c.join(", ")+".":""}function na(e){if(!e)return"";const s=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"image","images"]].filter(([t])=>t>0).map(([t,n,r])=>t+" "+(t===1?n:r));return s.length?" Included "+s.join(", ")+".":""}function rt({name:e,summary:s,...t}){const n=[[s.playlists,"playlist","playlists"],[s.favorites,"favorite","favorites"],[s.categories,"category","categories"],[s.images,"image","images"]].map(([d,o,p])=>"+"+d+" "+(d===1?o:p)).join(", "),r=(s.playlists_skipped||0)+(s.favorites_skipped||0),u=[];return s.categories_skipped&&u.push(s.categories_skipped+(s.categories_skipped===1?" category":" categories")+" skipped at the limit"),s.names_skipped&&u.push(s.names_skipped+(s.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+n+(r?" ("+r+" duplicate"+(r===1?"":"s")+" skipped)":"")+(u.length?" ("+u.join(", ")+")":"")+nt(t)}function ra(e,{list:s=$e,flush:t=Pe,create:n=Jt,importFile:r=aa,openFolder:u=Te}={}){const d=e.querySelector("[data-media-packs]"),o=d.querySelector("dialog"),p=o.querySelector("form"),c=d.querySelector('[role="status"]'),v=d.querySelector("[data-pack-folder]"),x=d.querySelector('input[type="file"]'),E=d.querySelector("[data-pack-export]"),D=d.querySelector("[data-pack-import]"),T=p.querySelector(".pack-dialog-error"),L=p.querySelector('[type="submit"]'),C=o.querySelector("[data-pack-cancel]"),O=L.textContent;function q(f,w){c.dataset.state="error",c.textContent=f,o.open?(T.textContent=f,T.hidden=!1,w?w.focus():T.scrollIntoView?.({block:"nearest"})):c.scrollIntoView?.({block:"nearest"})}async function _(f){if(!E.disabled){E.disabled=D.disabled=!0,v.hidden=!0,delete c.dataset.state,T.hidden=!0;try{await f()}catch(w){q(w?.message||"Media pack operation failed.")}finally{E.disabled=D.disabled=!1}}}E.addEventListener("click",()=>_(async()=>{c.textContent="Loading playlists...";const f=await s();if(!d.isConnected)return;const w=p.querySelector("[data-pack-playlists]");w.replaceChildren(),w.parentElement.hidden=!f.length;for(const k of f){const P=document.createElement("label"),$=document.createElement("input");$.type="checkbox",$.name="playlist",$.value=k.id,$.checked=!0,P.append($,document.createTextNode(k.name)),w.append(P)}p.elements.packName.value.trim()||(p.elements.packName.value=f.length===1&&f[0].name?.trim()||"My Media Pack"),c.textContent="",o.showModal(),p.elements.packName.focus()})),o.addEventListener("close",()=>(v.hidden?E:v).focus()),o.addEventListener("cancel",f=>{L.disabled&&f.preventDefault()}),C.addEventListener("click",()=>{C.disabled||o.close()}),p.addEventListener("submit",f=>{if(f.preventDefault(),L.disabled||!o.open)return;const w=new FormData(p),k=String(w.get("packName")||"").trim();if(!k)return q("Enter a pack name.",p.elements.packName);const P=w.getAll("type");if(!P.length)return q("Choose at least one media type.",p.querySelector('[name="type"]'));_(async()=>{C.disabled=L.disabled=!0,L.textContent=c.textContent="Exporting media pack...";try{const $=await t();if(!$?.saved)throw new Error($?.error?.message||"Could not save your latest profile before exporting.");const b=await n({name:k,description:w.get("description"),media_types:P,playlist_ids:w.getAll("playlist"),include_favorites:w.has("favorites"),include_images:w.has("images")});if(!b?.filename||!b.path)throw new Error("The app did not confirm where the pack was saved.");c.textContent="Saved "+b.filename+" in app downloads ("+b.path+")."+na(b.summary)+nt(b),v.hidden=!1,o.close(),c.scrollIntoView?.({block:"nearest"})}finally{C.disabled=L.disabled=!1,L.textContent=O}})}),D.addEventListener("click",()=>x.click()),x.addEventListener("change",()=>{const f=x.files[0];x.value="",f&&_(async()=>{c.textContent="Importing media pack...",c.textContent=rt(await r(f))})}),v.addEventListener("click",async()=>{try{await u()}catch(f){q(f?.message||"Could not open the downloads folder.")}})}var oa="/api/v1/backup/create",la="Back up my data",da="Creating backup…",ca="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",ua="Backup failed: the backup could not be created.";function ot(e={}){return j(oa,{...e,method:"POST",body:{}})}function xe(e){const s=Number(e);return Number.isInteger(s)&&s>0?s:0}function _e(e,s,t){return`${e} ${e===1?s:t}`}function pa(e){const s=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let n=`Backup saved: ${s} (${_e(xe(t.favorites),"favorite","favorites")}, ${_e(xe(t.playlists),"playlist","playlists")})`;const r=xe(t.favorites_skipped);return r&&(n+=`. ${_e(r,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${r===1?"it":"them"} out`),n}var Ee=class extends Error{constructor(e){super(ca),this.name="BackupFlushError",this.cause=e}};async function fa({flush:e=Pe,create:s=ot,suspend:t=Je}={}){const n=t();try{let r;try{r=await e()}catch(u){throw new Ee(u)}if(r?.saved!==!0)throw new Ee(null);return await s()}finally{n()}}function ha(e){if(e instanceof Ee)return e.message;const s=typeof e?.message=="string"?e.message.trim():"";return s?`Backup failed: ${s}`:ua}function ma({button:e,status:s,openButton:t,flush:n=Pe,create:r=ot,openFolder:u=Te,isDisposed:d=()=>!1}){let o=!1;t.hidden=!0;function p(x,E){s.textContent=x,s.dataset.state=E}async function c(){if(!o){o=!0,e.disabled=!0,e.textContent=da,t.hidden=!0,p("","checking");try{const x=await fa({flush:n,create:r});if(d())return;p(pa(x),"ready"),t.hidden=!1}catch(x){if(d())return;p(ha(x),"error")}finally{o=!1,d()||(e.disabled=!1,e.textContent=la)}}}async function v(){t.disabled=!0;try{await u()}catch(x){if(d())return;p(`The folder could not be opened: ${typeof x?.message=="string"&&x.message.trim()?x.message.trim():"it is not available."}`,"error")}finally{d()||(t.disabled=!1)}}return e.addEventListener("click",()=>{c()}),t.addEventListener("click",()=>{v()}),{backUp:c,open:v}}var ga={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},lt="0.2.23";function ba(){const e=te(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${It.map(({id:a,label:l})=>`<option value="${a}">${l}</option>`).join("")}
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
              ${qt.map(a=>`<option value="${a}">${Ft[a]}</option>`).join("")}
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
              ${ft.map(a=>`<option value="${a}">${bt[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${je.label}</label>
              <span class="description">${je.description}</span>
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
            ${Object.entries(Et).map(([a,l])=>`
              <div class="row">
                <label for="settings-tab-${a}">${l}</label>
                <input id="settings-tab-${a}" type="checkbox" role="switch" class="switch" data-show-tab="${a}"${a==="library"?" disabled":""} />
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
              ${Object.entries(ut).map(([a,l])=>`<option value="${a}">${l}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,l)=>{const y=-12+l;return`<option value="${y}">${y>0?"+":""}${y} dB</option>`}).join("")}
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
                  ${Be.map(a=>`<li><strong>${Ve[a]}</strong>: ${ga[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Be.map(a=>`<option value="${a}">${Ve[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${_a}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Xt.map(a=>`<option value="${a}">${Zt[a]}</option>`).join("")}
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
              Managed install: <strong>${ze}</strong> from
              <a href="https://github.com/${Ce}" target="_blank" rel="noreferrer">${Ce}</a>
              (${Ue}). This GPL build is downloaded only after confirmation, verified against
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
          ${Oe.map(a=>`
            <div class="row">
              <div>
                <label for="src-${a.id}">${a.displayName}</label>
                <span class="description">${a.description} ${a.capabilities.join(" · ")}.</span>
              </div>
              <input id="src-${a.id}" type="checkbox" class="switch" data-source="${a.id}" />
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
                  ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([a,l])=>`<label><input type="checkbox" name="type" value="${a}" checked /> ${l}</label>`).join("")}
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
          <div class="row backup-row" data-library-precache>
            <div>
              <label>Prepare library (one-touch setup)</label>
              <span id="settings-precache-note" class="description">Installs FFmpeg if needed, scans your saved folders, and pre-caches embedded artwork and audio waveforms so browsing and playback stay instant.</span>
              <progress data-precache-progress max="1" value="0" style="width:100%; max-width:360px; margin-top:6px;" hidden></progress>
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
          <div style="font-size: 13px; color: var(--text-dim); line-height: 1.55;">
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${lt} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${Oe.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const n=t.querySelector('select[data-field="theme"]');n.value=e.settings.theme,n.addEventListener("change",()=>A({theme:n.value}));const r=t.querySelector('select[data-field="defaultMode"]');r.value=e.settings.defaultMode,r.addEventListener("change",()=>A({defaultMode:r.value}));const u=t.querySelector('select[data-field="libraryCardSize"]');u.value=St(e.settings.libraryCardSize),u.addEventListener("change",()=>A({libraryCardSize:u.value}));const d=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');d.checked=e.settings.hideFavoriteMoveButtons===!0,d.addEventListener("change",()=>A({hideFavoriteMoveButtons:d.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=kt(e.settings.tunerCardSize),o.addEventListener("change",()=>A({tunerCardSize:o.value}));const p=t.querySelectorAll("input[data-show-tab]"),c=t.querySelector('[data-act="processor-about"]');function v(a){for(const l of p)l.checked=Le(l.dataset.showTab,a);c.hidden=!Le("about",a)}v(e.settings);for(const a of p)a.disabled||a.addEventListener("change",()=>A({tabsShown:{...te().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const x=be("settings-change",v),E=t.querySelector('input[data-field="tunerVisualizerBackground"]');let D=null;E&&(E.checked=e.settings.tunerVisualizerBackground===!0,E.addEventListener("change",()=>A({tunerVisualizerBackground:E.checked})),D=be("settings-change",a=>{E.checked=a.tunerVisualizerBackground===!0}));const T=t.querySelector('input[data-field="soundMeter"]');T.checked=e.settings.soundMeter!==!1,T.addEventListener("change",()=>A({soundMeter:T.checked}));const L=t.querySelector('select[data-field="bestStreamMode"]');L.value=He(e.settings),L.addEventListener("change",()=>A({bestStreamMode:He({bestStreamMode:L.value})}));const C=t.querySelector('[data-field="volumeLevelling"]'),O=t.querySelector('[data-field="levellingPreamp"]'),q=t.querySelector("[data-levelling-preamp]"),_=t.querySelector("#night-mode"),f=t.querySelector("#night-schedule"),w=t.querySelector("#night-start"),k=t.querySelector("#night-end");_.addEventListener("change",()=>A(Nt(te().settings,_.checked))),f.addEventListener("change",()=>A({loudnessScheduleEnabled:f.checked,loudnessOverrideUntil:0}));for(const[a,l]of[[w,"loudnessScheduleStart"],[k,"loudnessScheduleEnd"]])a.addEventListener("change",()=>A({[l]:a.value,loudnessOverrideUntil:0}));const P=be("loudness-change",a=>{_.checked=a});function $(a){_.checked=At(a).enabled,f.checked=a.loudnessScheduleEnabled,w.value=a.loudnessScheduleStart,k.value=a.loudnessScheduleEnd,w.disabled=k.disabled=!f.checked,C.value=xt(a),O.value=String(Mt(a)),q.hidden=C.value==="off"}$(e.settings);const b=be("settings-change",$);C.addEventListener("change",()=>A({volumeLevelling:C.value})),O.addEventListener("change",()=>A({levellingPreamp:Number(O.value)})),$a(t,e.settings);const g=t.querySelector('input[data-field="showTechnicalDetails"]');g.checked=e.settings.showTechnicalDetails===!0,g.addEventListener("change",()=>A({showTechnicalDetails:g.checked}));const M=t.querySelector('input[data-field="showExplicitContent"]');M.checked=e.settings.showExplicitContent===!0,M.addEventListener("change",()=>ht(M.checked));const I=t.querySelector('input[data-field="recordingEnabled"]');I.checked=e.settings.recordingEnabled!==!1;const W=t.querySelector('select[data-field="recordingQuality"]');W.value=e.settings.recordingQuality,W.disabled=!I.checked,I.addEventListener("change",()=>{W.disabled=!I.checked,A({recordingEnabled:I.checked})}),W.addEventListener("change",()=>A({recordingQuality:W.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>Ct(a.dataset.source,a.checked));const F=t.querySelector("[data-ffmpeg-destination]"),ae=t.querySelector("[data-ffmpeg-summary]"),G=t.querySelector("[data-ffmpeg-state]"),U=t.querySelector("[data-ffmpeg-detail]"),R=t.querySelector("[data-ffmpeg-progress]"),Q=t.querySelector("[data-ffmpeg-progress-bar]"),H=t.querySelector('[data-act="ffmpeg-install"]'),K=t.querySelector('[data-act="ffmpeg-repair"]'),Y=t.querySelector('[data-act="ffmpeg-cancel"]'),V=t.querySelector('[data-act="ffmpeg-remove"]'),X=t.querySelector("[data-ffmpeg-destination-note]"),se=t.querySelector("[data-runtime-portable]"),i=t.querySelector("[data-runtime-downloads]"),h=t.querySelector("[data-runtime-tools]"),m=t.querySelector("[data-runtime-writable]"),z=t.querySelector('[data-act="open-downloads"]'),ne=t.querySelector("#settings-server-port"),ve=t.querySelector('[data-act="save-server-port"]'),N=t.querySelector("[data-server-port-status]");let pe=0,ye=null,S=!1;function fe(){return F.value}function qe(a){const l=fe()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${ze} from ${Ce}?

Download size: ${Ue}.
Destination: ${l}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function we(a){if(S)return;ye=a;const l=a.state==="installing",y=a.state.charAt(0).toUpperCase()+a.state.slice(1);G.textContent!==y&&(G.textContent=y),G.dataset.state=a.state,ae.textContent=a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.actionable_reason||a.error?.message||"A capable FFmpeg toolchain is not available.",U.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),R.hidden=!l,Q.style.width=`${Math.round((a.progress||0)*100)}%`,H.disabled=l,F.disabled=l,K.hidden=l||!["error","cancelled"].includes(a.state),Y.hidden=!l,V.hidden=!(a.managed&&["portable","LocalAppData"].includes(a.source))||l,l&&dt()}function Me(a){S||(G.textContent="Unavailable",G.dataset.state="error",ae.textContent=a?.message||"FFmpeg status could not be checked.")}async function Ae(){window.clearTimeout(pe);try{const a=await at();S||we(a)}catch(a){S||Me(a)}}function dt(){window.clearTimeout(pe),S||(pe=window.setTimeout(Ae,750))}async function he(a){for(const l of[H,K,Y,V])l.disabled=!0;try{const l=await a();S||we(l)}catch(l){S||Me(l)}finally{if(S)return;const l=ye?.state==="installing";H.disabled=l,F.disabled=l,K.disabled=!1,Y.disabled=!1,V.disabled=!1}}H.addEventListener("click",()=>{confirm(qe("Install"))&&he(()=>tt(fe()))}),K.addEventListener("click",()=>{confirm(qe("Repair"))&&he(()=>Bt(fe()))}),Y.addEventListener("click",()=>he(()=>st())),V.addEventListener("click",()=>{const a=ye?.source;["portable","LocalAppData"].includes(a)&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(F.value=a,he(()=>jt(a)))}),ve.addEventListener("click",async()=>{const a=Number(ne.value);if(!Number.isInteger(a)||a<1024||a>65535){N.textContent="Enter a whole port number from 1024 through 65535.",N.dataset.state="error",ne.focus();return}ve.disabled=!0,N.textContent="Saving your profile and local server port…",N.dataset.state="checking";const l=Je();try{await gt();const y=await Wt(a),ee=Number(y?.next_launch_port);ne.value=Number.isInteger(ee)?String(ee):String(a),N.textContent=`Saved port ${ne.value}. Restart World Media to use it.`,N.dataset.state="ready"}catch(y){N.textContent=y?.message||"Local server port could not be saved.",N.dataset.state="error"}finally{l(),S||(ve.disabled=!1)}}),Ht().then(a=>{if(S)return;se.textContent=a.portable_root,i.textContent=a.downloads_root,h.textContent=a.tools_root,m.textContent=a.portable_writable?"Portable writable":"Portable read-only",m.dataset.state=a.portable_writable?"ready":"error";const l=Number.isInteger(a.server_port)?a.server_port:null,y=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;y&&(ne.value=String(y)),l&&y?(N.textContent=l===y?`Using local port ${l}.`:`Using local port ${l}; port ${y} is saved for next launch.`,N.dataset.state="ready"):(N.textContent="Local server port unavailable.",N.dataset.state="error"),a.portable_writable?X.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(F.value="LocalAppData",X.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{S||(se.textContent="Unavailable",i.textContent="Unavailable",h.textContent="Unavailable",m.textContent="Runtime status unavailable",m.dataset.state="error",X.textContent="Choose a destination; writability is verified before download.",N.textContent="Local server port unavailable.",N.dataset.state="error")}),z.addEventListener("click",async()=>{z.disabled=!0;try{if(await Te(),S)return;m.textContent="Downloads folder opened",m.dataset.state="ready"}catch(a){if(S)return;m.textContent=a?.message||"Downloads folder could not be opened",m.dataset.state="error"}finally{S||(z.disabled=!1)}}),ra(t),ma({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>S}),$t({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Dt()?[...te().favorites,...et()].map(a=>a?.title):null,isDisposed:()=>S}),Ae();const Ie=Ca({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>j("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>j("/api/v1/updates/status",{method:"GET"}),startDownload:()=>j("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>j("/api/v1/updates/cancel",{method:"POST",body:{}}),applyUpdate:()=>j("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>S});Ie.refresh(),xa({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:Lt,onDone:()=>ge(),isDisposed:()=>S});const J=t.querySelector("[data-cache-save]"),ie=t.querySelector("[data-cache-refresh]"),re=t.querySelector("[data-cache-age]"),oe=t.querySelector("[data-cache-size]"),B=t.querySelector("[data-cache-status]"),le=t.querySelector('[data-act="purge-cache"]'),Fe=[J,ie,re,oe].filter(Boolean);for(const a of Fe)a.disabled=!0;let Z=0;const de=a=>{const l=Number(a)||0;return l<1024?`${l} B`:l<1048576?`${(l/1024).toFixed(1)} KB`:`${(l/1048576).toFixed(1)} MB`},ke=(a,l="")=>{if(S||!a)return;const y=a.policy||{};J&&typeof y.save_caches=="boolean"&&(J.checked=y.save_caches),ie&&y.catalog_refresh_hours!=null&&(ie.value=String(y.catalog_refresh_hours)),ie&&typeof y.save_caches=="boolean"&&(ie.disabled=!y.save_caches),re&&y.max_age_days!=null&&(re.value=String(y.max_age_days)),oe&&y.max_size_mb!=null&&(oe.value=String(y.max_size_mb));const ee=`${de(a.total_bytes)} cached (App & artwork: ${de(a.app_cache_bytes)} · Browser: ${de(a.browser_cache_bytes)}).`;B&&(B.textContent=l?`${l} ${ee}`:ee),Se.syncSaveCachesState()},Re=async()=>{const a=++Z;try{const l=await j("/api/v1/cache/status");if(S||a!==Z)return;for(const y of Fe)y.disabled=!1;ke(l)}catch{!S&&a===Z&&B&&(B.textContent="Cache status unavailable.")}},me=async()=>{const a=++Z;try{const l=await j("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!J?.checked,catalog_refresh_hours:Number(ie?.value??6),max_age_days:Number(re?.value||0),max_size_mb:Number(oe?.value||0)}});if(S||a!==Z)return;J?.checked||De();const y=l?.removed_files>0?`Pruned ${l.removed_files} files (${de(l.freed_bytes)}).`:"Policy saved.";ke(l?.stats,y)}catch{!S&&a===Z&&B&&(B.textContent="Could not update cache settings.")}};J?.addEventListener("change",me),ie?.addEventListener("change",me),re?.addEventListener("change",me),oe?.addEventListener("change",me),le?.addEventListener("click",async()=>{if(!le||le.disabled)return;const a=++Z;le.disabled=!0,B&&(B.textContent="Purging disposable cache...");try{const l=await j("/api/v1/cache/purge",{method:"POST",body:{}});if(S||a!==Z)return;De(),ke(l?.stats,`Purged ${l?.removed_files||0} files (${de(l?.freed_bytes||0)}).`)}catch{!S&&a===Z&&B&&(B.textContent="Could not purge disposable cache.")}finally{S||(le.disabled=!1)}});const Se=ka({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),isSaveCachesEnabled:()=>J?!!J.checked:!0,getDestination:()=>fe(),onFfmpegStatus:a=>{!S&&a&&we(a)},onFinished:()=>{S||Re()},isDisposed:()=>S});Re(),Se.refresh();const Ne=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),ge();return}if(a.key!=="Tab")return;const l=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(ct=>ct.getClientRects().length>0);if(!l.length)return;const y=l[0],ee=l[l.length-1];a.shiftKey&&document.activeElement===y?(a.preventDefault(),ee.focus()):!a.shiftKey&&document.activeElement===ee&&(a.preventDefault(),y.focus())};function ge(){if(S)return;S=!0,Ie.destroy(),Se.destroy(),window.clearTimeout(pe),D?.(),x(),b(),P();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",Ne),s?.focus&&s.focus()}return t.querySelector('[data-act="close"]').addEventListener("click",ge),t.addEventListener("click",a=>{a.target===t&&ge()}),document.addEventListener("keydown",Ne),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var va="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Ye="Could not check for updates right now. Try again later.",Ze='Enable "Save caches on disk" above before preparing your library.',ya=1500;function wa(e){if(!e||typeof e!="object")return"";const s=e.phase||"idle";if(s==="scanning")return"Scanning local folders...";if(s==="artwork"){const t=Number(e.art_total||0),n=Number(e.art_done||0);return t>0?`Caching artwork (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(s==="waveforms"){const t=Number(e.waveforms_total||0),n=Number(e.waveforms_done||0);return t>0?`Building waveforms (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(s==="done"){if(Number(e.art_total||0)+Number(e.waveforms_total||0)===0&&e.message)return e.message;const t=Number(e.art_cached||0),n=Number(e.waveforms_cached||0),r=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),u=t===1?"thumbnail":"thumbnails",d=n===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${u} and ${n.toLocaleString("en-US")} ${d}`;if(r>0&&(o+=` (${r.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return s==="cancelled"?e.message||"Library preparation cancelled.":s==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function ka({startButton:e,cancelButton:s,progress:t,statusEl:n,isSaveCachesEnabled:r=()=>!0,getDestination:u=()=>"portable",getFfmpegStatus:d=at,startFfmpegInstall:o=tt,cancelFfmpegInstall:p=st,getPrecacheStatus:c=Kt,startPrecache:v=Gt,cancelPrecache:x=Yt,onFfmpegStatus:E=null,onFinished:D=null,pollMs:T=ya,ffmpegPollMs:L=750,setTimer:C=(_,f)=>typeof window<"u"?window.setTimeout(_,f):setTimeout(_,f),clearTimer:O=_=>typeof window<"u"?window.clearTimeout(_):clearTimeout(_),isDisposed:q=()=>!1}={}){if(!e||!n)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},destroy:()=>{}};let _=!1,f=!1,w=!1,k=!1,P=null,$=null,b=null;const g=()=>_||q();function M(){P!==null&&(O(P),P=null)}function I(){if($!==null&&(O($),$=null),b){const i=b;b=null,i()}}function W(i){return new Promise(h=>{b=h,$=C(()=>{$=null,b=null,h()},i)})}function F(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function ae(i,h){if(!t)return;t.hidden=!1;const m=Math.max(1,Number(h)||1),z=Math.max(0,Math.min(Number(i)||0,m));t.max=m,t.value=z,t.setAttribute("value",String(z))}function G(){t&&(t.hidden=!0)}function U(){if(g()||f)return;const i=!!r();e.disabled=!i,i?n.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(n.textContent="",delete n.dataset.state):(n.textContent=Ze,delete n.dataset.state)}function R(i){g()||(i?(e.disabled=!0,s&&(s.hidden=!1,s.disabled=!1)):(e.disabled=!r(),s&&(s.hidden=!0,s.disabled=!1),G()))}function Q(i){if(g()||!i)return;const h=!!i.running;f=h,n.textContent=wa(i),i.phase==="error"?n.dataset.state="error":delete n.dataset.state,h?(R(!0),(i.phase==="artwork"||i.phase==="waveforms")&&Number(i.total)>0?ae(i.done,i.total):F(),H()):(M(),R(!1),!r()&&i.phase==="idle"&&U(),(i.phase==="done"||i.phase==="cancelled"||i.phase==="error")&&D?.(i))}function H(){M(),!g()&&(P=C(()=>{P=null,K()},T))}async function K(){if(!g())try{const i=await c();if(g())return;Q(i)}catch(i){if(g())return;f=!1,M(),R(!1),n.textContent=i?.message||"Could not read library preparation status.",n.dataset.state="error"}}async function Y(){if(!g()){U();try{const i=await c();if(g()||!i)return;i.running?Q(i):U()}catch{}}}async function V(){if(!(f||g())){if(!r()){e.disabled=!0,n.textContent=Ze,n.dataset.state="error";return}f=!0,k=!1,w=!1,M(),R(!0),F(),delete n.dataset.state,n.textContent="Checking FFmpeg...";try{let i=await d();if(g())return;if(i&&E?.(i),k){f=!1,R(!1),n.textContent="Library preparation cancelled.";return}if(i?.state!=="ready"){if(w=!0,i?.state!=="installing"){if(n.textContent="Installing FFmpeg...",i=await o(u()),g())return;i&&E?.(i)}for(;!g()&&!k&&i?.state==="installing";){const m=Math.round((Number(i.progress)||0)*100);if(m>0?(ae(m,100),n.textContent=`Installing FFmpeg (${m}%)...`):(F(),n.textContent="Installing FFmpeg..."),await W(L),g()||k)break;if(i=await d(),g())return;i&&E?.(i)}if(w=!1,g())return;if(k||i?.state==="cancelled"){f=!1,R(!1),n.textContent="Library preparation cancelled.";return}if(i?.state!=="ready"){f=!1,R(!1),n.textContent=i?.error?.message||i?.actionable_reason||"FFmpeg installation failed.",n.dataset.state="error";return}}if(k){f=!1,R(!1),n.textContent="Library preparation cancelled.";return}F(),n.textContent="Scanning local folders...";const h=await v();if(g())return;Q(h)}catch(i){if(w=!1,g())return;f=!1,M(),R(!1),n.textContent=i?.message||"Library preparation could not start.",n.dataset.state="error"}}}async function X(){if(!(!f||g())){k=!0,M(),I(),s&&(s.disabled=!0),n.textContent="Cancelling...";try{if(w){const h=await p();if(!g()&&h&&E?.(h),w=!1,g())return;f=!1,R(!1),n.textContent="Library preparation cancelled.";return}const i=await x();if(g())return;i?.running?H():Q(i||{running:!1,phase:"cancelled",message:"Library preparation cancelled."})}catch(i){if(g())return;f=!1,R(!1),n.textContent=i?.message||"Could not cancel library preparation.",n.dataset.state="error"}}}function se(){_=!0,M(),I()}return e.addEventListener("click",()=>{V()}),s?.addEventListener("click",()=>{X()}),{start:V,cancel:X,refresh:Y,syncSaveCachesState:U,destroy:se}}function Sa(e,s){const t=(Number(e)||0)/1048576,n=(Number(s)||0)/1048576;return n>0?`${t.toFixed(1)} / ${n.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Ca({button:e,status:s,link:t,installButton:n=null,cancelButton:r=null,progress:u=null,check:d,getStatus:o=null,startDownload:p=null,cancelDownload:c=null,applyUpdate:v=null,pollMs:x=400,setTimer:E=(L,C)=>typeof window<"u"?window.setTimeout(L,C):setTimeout(L,C),clearTimer:D=L=>typeof window<"u"?window.clearTimeout(L):clearTimeout(L),isDisposed:T=()=>!1}){if(!e||!s)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const L=e.textContent;let C=!1,O=!1,q=!1,_=!1,f=null,w=null,k="",P=!1,$="download";const b=()=>C||T();function g(){w!==null&&(D(w),w=null)}function M(){u&&(u.hidden=!0)}function I(){u&&(u.hidden=!1,u.max=1,u.removeAttribute("value"))}function W(i,h){if(!u)return;const m=Number(h)||0;if(m<=0){I();return}const z=Math.max(0,Math.min(Number(i)||0,m));u.hidden=!1,u.max=m,u.value=z,u.setAttribute("value",String(z))}function F(i){!n||!i||($="download",n.textContent=`Update to v${i}`,n.hidden=!1,n.disabled=!1)}function ae(i){!n||!i||($="apply",n.textContent=`Restart & install v${i}`,n.hidden=!1,n.disabled=!1)}function G(){g(),!(b()||typeof o!="function")&&(w=E(()=>{w=null,R()},x))}function U(i){if(b()||!i||typeof i!="object")return;const h=String(i.phase||"idle"),m=String(i.version||k||"");if(m&&(k=m),i.running||h==="checking"||h==="downloading"||h==="verifying"||h==="extracting"){q=!0,e.disabled=!0,n&&(n.hidden=!0),r&&(r.hidden=!1,r.disabled=!1),delete s.dataset.state,h==="downloading"?(s.textContent=`${m?`Downloading v${m}`:"Downloading update"} (${Sa(i.downloaded_bytes,i.total_bytes)})...`,Number(i.total_bytes)>0?W(i.downloaded_bytes,i.total_bytes):I()):h==="verifying"?(s.textContent="Verifying SHA-256 checksum...",I()):h==="extracting"?(s.textContent=m?`Extracting v${m}...`:"Extracting update...",I()):(s.textContent=i.message||"Checking release metadata...",I()),G();return}if(q=!1,g(),M(),r&&(r.hidden=!0,r.disabled=!1),h==="ready"||i.ready){e.disabled=!1,s.textContent=`${m?`v${m}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,s.dataset.state="ok",ae(m||"latest");return}if(h==="applying"){_=!0,e.disabled=!0,n&&(n.disabled=!0),r&&(r.disabled=!0),delete s.dataset.state,s.textContent=m?`Restarting to install v${m}...`:"Restarting to install update...";return}if(h==="cancelled"){e.disabled=!1,delete s.dataset.state,s.textContent=i.message||"Update download cancelled.",k&&P&&F(k);return}h==="error"&&(e.disabled=!1,s.textContent=i.error||i.message||"Automatic update failed.",s.dataset.state="error",k&&P&&F(k))}async function R(){if(!(b()||typeof o!="function"))try{const i=await o();if(b())return;U(i)}catch(i){if(b())return;q=!1,g(),M(),e.disabled=!1,r&&(r.hidden=!0),s.textContent=i?.message||"Could not read update status.",s.dataset.state="error"}}async function Q(){if(!(b()||typeof o!="function"))try{const i=await o();if(b()||!i)return;(i.running||i.ready||i.phase==="ready"||i.phase==="applying")&&U(i)}catch{}}async function H(){if(!(b()||O||q||_||typeof p!="function")){q=!0,g(),e.disabled=!0,n&&(n.hidden=!0),r&&(r.hidden=!1,r.disabled=!1),I(),delete s.dataset.state,s.textContent=k?`Starting download for v${k}...`:"Starting update download...";try{const i=await p();if(b())return;U(i)}catch(i){if(b())return;q=!1,g(),M(),e.disabled=!1,r&&(r.hidden=!0),s.textContent=i?.message||"Could not start the update download.",s.dataset.state="error",k&&P&&F(k)}}}async function K(){if(!(b()||!q||_||typeof c!="function")){g(),r&&(r.disabled=!0),s.textContent="Cancelling update...";try{const i=await c();if(b())return;U(i||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(i){if(b())return;q=!1,M(),e.disabled=!1,r&&(r.hidden=!0),s.textContent=i?.message||"Could not cancel the update download.",s.dataset.state="error"}}}async function Y(){if(b()||_||typeof v!="function")return;_=!0,g(),e.disabled=!0,n&&(n.disabled=!0),r&&(r.hidden=!0,r.disabled=!0),M(),delete s.dataset.state;const i=k;s.textContent=i?`Restarting to install v${i}...`:"Restarting to install update...";try{const h=await v();if(b())return;h&&U({...h,phase:"applying"})}catch(h){if(b())return;_=!1,e.disabled=!1,n&&(n.disabled=!1),s.textContent=h?.message||"Could not install the update.",s.dataset.state="error"}}function V(){g(),f?.abort(),f=null}function X(){C=!0,V()}async function se(){if(!(O||q||_||b())){O=!0,f=new AbortController,e.disabled=!0,e.textContent="Checking...",s.textContent="Checking GitHub for the latest release...",delete s.dataset.state,t&&(t.hidden=!0),n&&(n.hidden=!0),r&&(r.hidden=!0),M();try{const i=await d({signal:f.signal});if(b()||f?.signal.aborted)return;const h=i?.current_version||lt,m=i?.latest_version||"";if(i?.update_available&&m){k=m,P=i.can_self_update===!0;const z=`Update available: v${m} (you have v${h}).`;s.textContent=!P&&i.update_disabled_reason?`${z} ${i.update_disabled_reason}`:z,s.dataset.state="ok",t&&(t.href=typeof i.release_url=="string"&&i.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?i.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),n&&(P?F(m):n.hidden=!0)}else m?(k="",P=!1,s.textContent=`You are up to date (v${h}).`,s.dataset.state="ok",n&&(n.hidden=!0)):(k="",P=!1,s.textContent=Ye,s.dataset.state="error")}catch{if(b()||f?.signal.aborted)return;s.textContent=Ye,s.dataset.state="error"}finally{O=!1,f=null,b()||(!q&&!_&&(e.disabled=!1),e.textContent=L)}}}return e.addEventListener("click",()=>{se()}),n?.addEventListener("click",()=>{$==="apply"?Y():H()}),r?.addEventListener("click",()=>{K()}),{run:se,refresh:Q,download:H,cancelDownload:K,apply:Y,cancel:V,destroy:X}}function xa({button:e,status:s,confirmClear:t,clear:n,onDone:r,isDisposed:u=()=>!1}){const d=e.textContent;let o=!1;async function p(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await n(),u()||r()}catch{if(u())return;s.textContent=va,s.dataset.state="error",s.hidden=!1}finally{o=!1,u()||(e.disabled=!1,e.textContent=d)}}}return e.addEventListener("click",()=>{p()}),{run:p}}var _a="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",La="The limit is from 2% to 80%.",Ea=5e3,Pa=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function $a(e,s,{save:t=A,openAbout:n=Ta,setTimer:r=(d,o)=>setTimeout(d,o),clearTimer:u=d=>clearTimeout(d)}={}){const d=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),p=e.querySelector("[data-processor-limit-hint]"),c=e.querySelector("[data-processor-limit-hints]"),v=e.querySelector("[data-processor-limit-note]");let x=null;const E=()=>{x!==null&&u(x),x=null,c?.classList?.remove("is-noting"),v&&(v.textContent="")},D=()=>{v&&(x!==null&&u(x),c?.classList?.add("is-noting"),v.textContent=La,x=r(()=>{x=null,E()},Ea))};if(!d||!o)return;let T={processorUse:Ge(s?.processorUse),processorLimit:We(s?.processorLimit)};const L=()=>{const C=Qt(T);d.value=C.level,o.value=String(C.limit),o.disabled=!C.readsUse,p&&(p.textContent=Pa[C.level])};L(),d.addEventListener("change",()=>{T={processorUse:Ge(d.value),processorLimit:null},E(),t(T),L()}),o.addEventListener("change",()=>{const C=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(C)&&(C<2||C>80)?D():E(),T={...T,processorLimit:We(o.value)},t({processorLimit:T.processorLimit}),L()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",C=>{C.preventDefault(),n(e)})}function Ta(e){Le("about",te().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),qa())}function Qe(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function qa(){const e=document.getElementById("about-processor-use");if(e){Qe(e);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const n=new MutationObserver(()=>{const u=document.getElementById("about-processor-use");u&&(r(),Qe(u))});function r(){n.disconnect(),clearTimeout(t)}n.observe(s,{childList:!0,subtree:!0}),t=setTimeout(r,3e3)}function Ua(){const e=document.getElementById("modal-host")||document.body,s=e.querySelector?.("[data-settings-modal]");if(s){s.querySelector?.('[data-act="close"]')?.focus();return}const t=ba();e.appendChild(t),t._activate?.()}export{va as CLEAR_CACHE_FAILED,Ze as PRECACHE_CACHE_DISABLED_NOTE,ya as PRECACHE_POLL_MS,Pa as PROCESSOR_LIMIT_HINTS,Ea as PROCESSOR_LIMIT_NOTE_MS,La as PROCESSOR_LIMIT_RANGE_TEXT,_a as PROCESSOR_USE_HINT,Ye as UPDATE_CHECK_FAILED,xa as bindClearCache,ka as bindLibraryPrecache,$a as bindProcessorUse,Ca as bindUpdateCheck,wa as formatPrecacheStatus,Ta as openProcessorAbout,Ua as openSettings};
