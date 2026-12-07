import{Ba as pt,Fn as ft,H as ht,Ha as et,In as gt,Ki as mt,L as R,Ln as bt,Mn as qe,Na as vt,Ni as yt,O as St,Qi as wt,Ri as tt,Sa as kt,U as Ct,Va as _t,Vi as xt,W as Le,_ as le,b as Lt,c as Et,do as $t,ha as Fe,ji as Pt,jn as Tt,la as at,li as qt,m as Mt,n as Ft,qn as At,r as Nt,ri as It,s as Rt,t as Ut,ui as Ot,uo as Dt,za as Ae}from"./state-BaOMKk_u.js";import{n as De}from"./sources-BXwJF5py.js";import{Dt as zt,I as ze,S as jt,_ as Vt,b as st,d as je,f as $e,g as Ht,h as nt,i as Bt,m as it,p as Ve,v as Wt,x as Ne,y as Gt}from"./index-C0_P3xMQ.js";import{n as Z}from"./capture-client-Taj5-GIm.js";import{It as Kt,bt as Yt,mt as Qt}from"./visualizer-settings-B_5WiAy-.js";import{n as He}from"./tuner-background-DAnFWA5I.js";import{C as Be,b as We,y as Ge}from"./stream-quality-BCS7UeAR.js";import{d as Ke,f as Ye,n as Zt,p as Xt,r as Jt}from"./processor-budget-CxltLoGI.js";async function rt(e,{ensurePlaylists:s=!1}={}){return s&&await Fe(e),!le().favorites.length&&!at().length?{}:(mt().loaded||await tt({request:e}),xt())}async function ea(e,s=Z){const t=e.include_images!==!1&&await rt(s,{ensurePlaylists:e.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function ta(e){const s=new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:s.endsWith(".m3u8")?"hls":s.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(e.type)?"live":"on-demand",_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function Qe(e){if(!e.ok)throw new Error(e.error);return e}function aa(e,s){const t=new Set(le().favorites.map(l=>l.id)),n=[],r=[],p=[];for(const l of e.favorites){const g=l.destination_id;if(!g)throw new Error("The pack is missing a destination favorite ID.");t.has(g)||(n.push(ta({...l,id:g})),t.add(g)),r.push([g,l.categories]),p.push([g,e.favorite_names?.[l.id]||l.custom_name])}const u=Rt(n,{allOrNothing:!0});if(u.failed||u.leftOut||u.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=u.added,s.favorites_skipped=e.favorites.length-u.added;const o=new Set(e.categories);for(const[,l]of r)for(const g of l)o.add(g);const f=Qe(zt(o,r));s.categories=f.added,s.categories_skipped=f.skipped,s.names_skipped=Qe(jt(p)).skipped}async function sa(e,s=Z){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Mt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,n]=await Promise.all([Bt(e),rt(s)]),{names:r}=wt(),p=le().favorites.filter(l=>!Lt(l)).map(l=>({id:l.id,title:l.title,stream_url:l.stream_url,effective_main:vt(l).main,custom_name:r.get(l.id)||l.custom_name||""}));let u,o;const f=[];try{u=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:p,picture_keys:n,favorite_room:Math.max(0,Ut-p.length)}}),o={...u.summary,favorites:0,categories:0},aa(u,o)}catch(l){f.push(l?.message||"Media pack import failed.")}finally{const[l,g]=await Promise.allSettled([Fe(s,{refresh:!0}),tt({request:s,afterCurrent:!0})]);l.status==="rejected"&&f.push("Could not refresh playlists."),g.status==="rejected"?f.push("Could not refresh station images."):g.value?.problem&&f.push("Could not refresh station images: "+g.value.problem),o&&_t()}if(f.length){const l=o?lt({...u,summary:o}).replace(/\.?$/,". "):"";throw new Error(l+f.join(" "))}return{...u,summary:o}}var Se=["other reason","other reasons"],na=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,s])=>e.map(t=>[t,s]))),we=(e,[s,t])=>e+" "+(e===1?s:t);function ia(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const s=new Map;for(const[u,o]of Object.entries(e)){const f=Number(o);if(!Number.isInteger(f)||f<=0)continue;const l=na.get(u)??Se;s.set(l,(s.get(l)||0)+f)}const t=[...s].sort((u,o)=>(u[0]===Se)-(o[0]===Se)||o[1]-u[1]),n=t.slice(0,2).filter(([u])=>u!==Se),r=t.reduce((u,[,o])=>u+o,0)-n.reduce((u,[,o])=>u+o,0),p=n.map(([u,o])=>we(o,u));return r&&p.push(we(r,Se)),p.length?" ("+p.join(", ")+")":""}function ot({omitted_urls:e,omitted_streams:s,promoted_backups:t,skipped_images:n,local_favorites:r,withheld_reasons:p,skipped_unsupported_favorites:u,withheld_images:o,omitted_logos:f}){const l=[];return r&&l.push(r+" local-file "+(r===1?"favorite":"favorites")+" left out"),u>0&&l.push(we(u,["unsupported favorite","unsupported favorites"])+" left out"),n&&l.push(n+" skipped "+(n===1?"image":"images")),o>0&&l.push(we(o,["withheld image","withheld images"])),f>0&&l.push(we(f,["omitted logo","omitted logos"])),e&&l.push(e+" withheld "+(e===1?"address":"addresses")+ia(p)),s&&l.push(s+" omitted "+(s===1?"entry":"entries")),t&&l.push(t+" promoted "+(t===1?"backup":"backups")),l.length?" "+l.join(", ")+".":""}function ra(e){if(!e)return"";const s=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"image","images"]].filter(([t])=>t>0).map(([t,n,r])=>t+" "+(t===1?n:r));return s.length?" Included "+s.join(", ")+".":""}function lt({name:e,summary:s,...t}){const n=[[s.playlists,"playlist","playlists"],[s.favorites,"favorite","favorites"],[s.categories,"category","categories"],[s.images,"image","images"]].map(([u,o,f])=>"+"+u+" "+(u===1?o:f)).join(", "),r=(s.playlists_skipped||0)+(s.favorites_skipped||0),p=[];return s.categories_skipped&&p.push(s.categories_skipped+(s.categories_skipped===1?" category":" categories")+" skipped at the limit"),s.names_skipped&&p.push(s.names_skipped+(s.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+n+(r?" ("+r+" duplicate"+(r===1?"":"s")+" skipped)":"")+(p.length?" ("+p.join(", ")+")":"")+ot(t)}function oa(e,{list:s=Fe,flush:t=Ae,create:n=ea,importFile:r=sa,openFolder:p=Ne}={}){const u=e.querySelector("[data-media-packs]"),o=u.querySelector("dialog"),f=o.querySelector("form"),l=u.querySelector('[role="status"]'),g=u.querySelector("[data-pack-folder]"),y=u.querySelector('input[type="file"]'),P=u.querySelector("[data-pack-export]"),Y=u.querySelector("[data-pack-import]"),q=f.querySelector(".pack-dialog-error"),L=f.querySelector('[type="submit"]'),C=o.querySelector("[data-pack-cancel]"),z=L.textContent;function F(v,_){l.dataset.state="error",l.textContent=v,o.open?(q.textContent=v,q.hidden=!1,_?_.focus():q.scrollIntoView?.({block:"nearest"})):l.scrollIntoView?.({block:"nearest"})}async function A(v){if(!P.disabled){P.disabled=Y.disabled=!0,g.hidden=!0,delete l.dataset.state,q.hidden=!0;try{await v()}catch(_){F(_?.message||"Media pack operation failed.")}finally{P.disabled=Y.disabled=!1}}}P.addEventListener("click",()=>A(async()=>{l.textContent="Loading playlists...";const v=await s();if(!u.isConnected)return;const _=f.querySelector("[data-pack-playlists]");_.replaceChildren(),_.parentElement.hidden=!v.length;for(const x of v){const N=document.createElement("label"),E=document.createElement("input");E.type="checkbox",E.name="playlist",E.value=x.id,E.checked=!0,N.append(E,document.createTextNode(x.name)),_.append(N)}f.elements.packName.value.trim()||(f.elements.packName.value=v.length===1&&v[0].name?.trim()||"My Media Pack"),l.textContent="",o.showModal(),f.elements.packName.focus()})),o.addEventListener("close",()=>(g.hidden?P:g).focus()),o.addEventListener("cancel",v=>{L.disabled&&v.preventDefault()}),C.addEventListener("click",()=>{C.disabled||o.close()}),f.addEventListener("submit",v=>{if(v.preventDefault(),L.disabled||!o.open)return;const _=new FormData(f),x=String(_.get("packName")||"").trim();if(!x)return F("Enter a pack name.",f.elements.packName);const N=_.getAll("type");if(!N.length)return F("Choose at least one media type.",f.querySelector('[name="type"]'));A(async()=>{C.disabled=L.disabled=!0,L.textContent=l.textContent="Exporting media pack...";try{const E=await t();if(!E?.saved)throw new Error(E?.error?.message||"Could not save your latest profile before exporting.");const h=await n({name:x,description:_.get("description"),media_types:N,playlist_ids:_.getAll("playlist"),include_favorites:_.has("favorites"),include_images:_.has("images")});if(!h?.filename||!h.path)throw new Error("The app did not confirm where the pack was saved.");l.textContent="Saved "+h.filename+" in app downloads ("+h.path+")."+ra(h.summary)+ot(h),g.hidden=!1,o.close(),l.scrollIntoView?.({block:"nearest"})}finally{C.disabled=L.disabled=!1,L.textContent=z}})}),Y.addEventListener("click",()=>y.click()),y.addEventListener("change",()=>{const v=y.files[0];y.value="",v&&A(async()=>{l.textContent="Importing media pack...",l.textContent=lt(await r(v))})}),g.addEventListener("click",async()=>{try{await p()}catch(v){F(v?.message||"Could not open the downloads folder.")}})}var la="/api/v1/backup/create",da="Back up my data",ca="Creating backup…",ua="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",pa="Backup failed: the backup could not be created.";function dt(e={}){return Z(la,{...e,method:"POST",body:{}})}function Pe(e){const s=Number(e);return Number.isInteger(s)&&s>0?s:0}function Te(e,s,t){return`${e} ${e===1?s:t}`}function fa(e){const s=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let n=`Backup saved: ${s} (${Te(Pe(t.favorites),"favorite","favorites")}, ${Te(Pe(t.playlists),"playlist","playlists")})`;const r=Pe(t.favorites_skipped);return r&&(n+=`. ${Te(r,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${r===1?"it":"them"} out`),n}var Me=class extends Error{constructor(e){super(ua),this.name="BackupFlushError",this.cause=e}};async function ha({flush:e=Ae,create:s=dt,suspend:t=et}={}){const n=t();try{let r;try{r=await e()}catch(p){throw new Me(p)}if(r?.saved!==!0)throw new Me(null);return await s()}finally{n()}}function ga(e){if(e instanceof Me)return e.message;const s=typeof e?.message=="string"?e.message.trim():"";return s?`Backup failed: ${s}`:pa}function ma({button:e,status:s,openButton:t,flush:n=Ae,create:r=dt,openFolder:p=Ne,isDisposed:u=()=>!1}){let o=!1;t.hidden=!0;function f(y,P){s.textContent=y,s.dataset.state=P}async function l(){if(!o){o=!0,e.disabled=!0,e.textContent=ca,t.hidden=!0,f("","checking");try{const y=await ha({flush:n,create:r});if(u())return;f(fa(y),"ready"),t.hidden=!1}catch(y){if(u())return;f(ga(y),"error")}finally{o=!1,u()||(e.disabled=!1,e.textContent=da)}}}async function g(){t.disabled=!0;try{await p()}catch(y){if(u())return;f(`The folder could not be opened: ${typeof y?.message=="string"&&y.message.trim()?y.message.trim():"it is not available."}`,"error")}finally{u()||(t.disabled=!1)}}return e.addEventListener("click",()=>{l()}),t.addEventListener("click",()=>{g()}),{backUp:l,open:g}}var ba={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},ct="0.2.26";function va(){const e=le(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${At.map(({id:a,label:d})=>`<option value="${a}">${d}</option>`).join("")}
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
              ${Ft.map(a=>`<option value="${a}">${Nt[a]}</option>`).join("")}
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
              ${ft.map(a=>`<option value="${a}">${gt[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${He.label}</label>
              <span class="description">${He.description}</span>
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
            ${Object.entries(Tt).map(([a,d])=>`
              <div class="row">
                <label for="settings-tab-${a}">${d}</label>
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
              ${Object.entries(It).map(([a,d])=>`<option value="${a}">${d}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,d)=>{const b=-12+d;return`<option value="${b}">${b>0?"+":""}${b} dB</option>`}).join("")}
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
                  ${Ge.map(a=>`<li><strong>${We[a]}</strong>: ${ba[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Ge.map(a=>`<option value="${a}">${We[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${xa}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Jt.map(a=>`<option value="${a}">${Zt[a]}</option>`).join("")}
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-processor-limit">Limit (% of the whole processor)</label>
              <span class="processor-limit-hints" data-processor-limit-hints><span class="description" id="settings-processor-limit-hint" data-processor-limit-hint></span><span class="description processor-limit-note" role="status" data-processor-limit-note></span></span>
            </div>
            <input id="settings-processor-limit" type="number" data-field="processorLimit" aria-describedby="settings-processor-limit-hint"
              min="2" max="80" step="1" inputmode="numeric" autocomplete="off" />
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
              <input id="settings-server-port" type="number" min="1024" max="65535" step="1" inputmode="numeric" autocomplete="off" aria-describedby="settings-server-port-status" />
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
              Managed install: <strong>${Ve}</strong> from
              <a href="https://github.com/${$e}" target="_blank" rel="noreferrer">${$e}</a>
              (${je}). This GPL build is downloaded only after confirmation, verified against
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
          ${De.map(a=>`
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
                <label>Pack name<input name="packName" required maxlength="80" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" /></label>
                <label>Description (optional)<input name="description" maxlength="240" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" /></label>
                <p class="description">Public radio and IPTV stream parameters are kept. Addresses with credentials, opaque tokens, private hosts, or fragments are omitted.</p>
                <fieldset><legend>Media types</legend>
                  ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([a,d])=>`<label><input type="checkbox" name="type" value="${a}" checked /> ${d}</label>`).join("")}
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
              <span id="settings-station-images-note" class="description">${Pt}</span>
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
              <div class="precache-meta" data-precache-meta hidden>
                <span class="precache-badge" data-precache-ffmpeg-badge hidden>
                  <svg class="precache-check-icon" data-precache-ffmpeg-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-ffmpeg-label></span>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${ct} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${De.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const n=t.querySelector('select[data-field="theme"]');n.value=e.settings.theme,n.addEventListener("change",()=>R({theme:n.value}));const r=t.querySelector('select[data-field="defaultMode"]');r.value=e.settings.defaultMode,r.addEventListener("change",()=>R({defaultMode:r.value}));const p=t.querySelector('select[data-field="libraryCardSize"]');p.value=St(e.settings.libraryCardSize),p.addEventListener("change",()=>R({libraryCardSize:p.value}));const u=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');u.checked=e.settings.hideFavoriteMoveButtons===!0,u.addEventListener("change",()=>R({hideFavoriteMoveButtons:u.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=bt(e.settings.tunerCardSize),o.addEventListener("change",()=>R({tunerCardSize:o.value}));const f=t.querySelectorAll("input[data-show-tab]"),l=t.querySelector('[data-act="processor-about"]');function g(a){for(const d of f)d.checked=qe(d.dataset.showTab,a);l.hidden=!qe("about",a)}g(e.settings);for(const a of f)a.disabled||a.addEventListener("change",()=>R({tabsShown:{...le().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const y=Le("settings-change",g),P=t.querySelector('input[data-field="tunerVisualizerBackground"]');let Y=null;P&&(P.checked=e.settings.tunerVisualizerBackground===!0,P.addEventListener("change",()=>R({tunerVisualizerBackground:P.checked})),Y=Le("settings-change",a=>{P.checked=a.tunerVisualizerBackground===!0}));const q=t.querySelector('input[data-field="soundMeter"]');q.checked=e.settings.soundMeter!==!1,q.addEventListener("change",()=>R({soundMeter:q.checked}));const L=t.querySelector('select[data-field="bestStreamMode"]');L.value=Be(e.settings),L.addEventListener("change",()=>R({bestStreamMode:Be({bestStreamMode:L.value})}));const C=t.querySelector('[data-field="volumeLevelling"]'),z=t.querySelector('[data-field="levellingPreamp"]'),F=t.querySelector("[data-levelling-preamp]"),A=t.querySelector("#night-mode"),v=t.querySelector("#night-schedule"),_=t.querySelector("#night-start"),x=t.querySelector("#night-end");A.addEventListener("change",()=>R($t(le().settings,A.checked))),v.addEventListener("change",()=>R({loudnessScheduleEnabled:v.checked,loudnessOverrideUntil:0}));for(const[a,d]of[[_,"loudnessScheduleStart"],[x,"loudnessScheduleEnd"]])a.addEventListener("change",()=>R({[d]:a.value,loudnessOverrideUntil:0}));const N=Le("loudness-change",a=>{A.checked=a});function E(a){A.checked=Dt(a).enabled,v.checked=a.loudnessScheduleEnabled,_.value=a.loudnessScheduleStart,x.value=a.loudnessScheduleEnd,_.disabled=x.disabled=!v.checked,C.value=qt(a),z.value=String(Ot(a)),F.hidden=C.value==="off"}E(e.settings);const h=Le("settings-change",E);C.addEventListener("change",()=>R({volumeLevelling:C.value})),z.addEventListener("change",()=>R({levellingPreamp:Number(z.value)})),Pa(t,e.settings);const M=t.querySelector('input[data-field="showTechnicalDetails"]');M.checked=e.settings.showTechnicalDetails===!0,M.addEventListener("change",()=>R({showTechnicalDetails:M.checked}));const I=t.querySelector('input[data-field="showExplicitContent"]');I.checked=e.settings.showExplicitContent===!0,I.addEventListener("change",()=>ht(I.checked));const j=t.querySelector('input[data-field="recordingEnabled"]');j.checked=e.settings.recordingEnabled!==!1;const G=t.querySelector('select[data-field="recordingQuality"]');G.value=e.settings.recordingQuality,G.disabled=!j.checked,j.addEventListener("change",()=>{G.disabled=!j.checked,R({recordingEnabled:j.checked})}),G.addEventListener("change",()=>R({recordingQuality:G.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>Ct(a.dataset.source,a.checked));const D=t.querySelector("[data-ffmpeg-destination]"),X=t.querySelector("[data-ffmpeg-summary]"),J=t.querySelector("[data-ffmpeg-state]"),ee=t.querySelector("[data-ffmpeg-detail]"),k=t.querySelector("[data-ffmpeg-progress]"),fe=t.querySelector("[data-ffmpeg-progress-bar]"),K=t.querySelector('[data-act="ffmpeg-install"]'),B=t.querySelector('[data-act="ffmpeg-repair"]'),$=t.querySelector('[data-act="ffmpeg-cancel"]'),V=t.querySelector('[data-act="ffmpeg-remove"]'),ne=t.querySelector("[data-ffmpeg-destination-note]"),de=t.querySelector("[data-runtime-portable]"),c=t.querySelector("[data-runtime-downloads]"),w=t.querySelector("[data-runtime-tools]"),S=t.querySelector("[data-runtime-writable]"),W=t.querySelector('[data-act="open-downloads"]'),U=t.querySelector("#settings-server-port"),ie=t.querySelector('[data-act="save-server-port"]'),O=t.querySelector("[data-server-port-status]");let he=0,ce=null,ae=null,m=!1;function ge(){return D.value}function i(a){const d=ge()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${Ve} from ${$e}?

Download size: ${je}.
Destination: ${d}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function T(a){if(m)return;ce=a;const d=a.state==="installing",b=a.state.charAt(0).toUpperCase()+a.state.slice(1);J.textContent!==b&&(J.textContent=b),J.dataset.state=a.state,X.textContent=a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.actionable_reason||a.error?.message||"A capable FFmpeg toolchain is not available.",ee.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),k.hidden=!d,fe.style.width=`${Math.round((a.progress||0)*100)}%`,K.disabled=d,D.disabled=d,B.hidden=d||!["error","cancelled"].includes(a.state),$.hidden=!d,V.hidden=!(a.managed&&["portable","LocalAppData"].includes(a.source))||d,ae?.setFfmpegStatus(a),d&&ke()}function H(a){m||(J.textContent="Unavailable",J.dataset.state="error",X.textContent=a?.message||"FFmpeg status could not be checked.")}async function Q(){window.clearTimeout(he);try{const a=await nt();m||T(a)}catch(a){m||H(a)}}function ke(){window.clearTimeout(he),m||(he=window.setTimeout(Q,750))}async function ue(a){for(const d of[K,B,$,V])d.disabled=!0;try{const d=await a();m||T(d)}catch(d){m||H(d)}finally{if(m)return;const d=ce?.state==="installing";K.disabled=d,D.disabled=d,B.disabled=!1,$.disabled=!1,V.disabled=!1}}K.addEventListener("click",()=>{confirm(i("Install"))&&ue(()=>st(ge()))}),B.addEventListener("click",()=>{confirm(i("Repair"))&&ue(()=>Wt(ge()))}),$.addEventListener("click",()=>ue(()=>it())),V.addEventListener("click",()=>{const a=ce?.source;["portable","LocalAppData"].includes(a)&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(D.value=a,ue(()=>Vt(a)))}),ie.addEventListener("click",async()=>{const a=Number(U.value);if(!Number.isInteger(a)||a<1024||a>65535){O.textContent="Enter a whole port number from 1024 through 65535.",O.dataset.state="error",U.focus();return}ie.disabled=!0,O.textContent="Saving your profile and local server port…",O.dataset.state="checking";const d=et();try{await pt();const b=await Gt(a),oe=Number(b?.next_launch_port);U.value=Number.isInteger(oe)?String(oe):String(a),O.textContent=`Saved port ${U.value}. Restart World Media to use it.`,O.dataset.state="ready"}catch(b){O.textContent=b?.message||"Local server port could not be saved.",O.dataset.state="error"}finally{d(),m||(ie.disabled=!1)}}),Ht().then(a=>{if(m)return;de.textContent=a.portable_root,c.textContent=a.downloads_root,w.textContent=a.tools_root,S.textContent=a.portable_writable?"Portable writable":"Portable read-only",S.dataset.state=a.portable_writable?"ready":"error";const d=Number.isInteger(a.server_port)?a.server_port:null,b=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;b&&(U.value=String(b)),d&&b?(O.textContent=d===b?`Using local port ${d}.`:`Using local port ${d}; port ${b} is saved for next launch.`,O.dataset.state="ready"):(O.textContent="Local server port unavailable.",O.dataset.state="error"),a.portable_writable?ne.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(D.value="LocalAppData",ne.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{m||(de.textContent="Unavailable",c.textContent="Unavailable",w.textContent="Unavailable",S.textContent="Runtime status unavailable",S.dataset.state="error",ne.textContent="Choose a destination; writability is verified before download.",O.textContent="Local server port unavailable.",O.dataset.state="error")}),W.addEventListener("click",async()=>{W.disabled=!0;try{if(await Ne(),m)return;S.textContent="Downloads folder opened",S.dataset.state="ready"}catch(a){if(m)return;S.textContent=a?.message||"Downloads folder could not be opened",S.dataset.state="error"}finally{m||(W.disabled=!1)}}),oa(t),ma({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>m}),yt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>kt()?[...le().favorites,...at()].map(a=>a?.title):null,isDisposed:()=>m}),Q();const Ie=Ca({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>Z("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>Z("/api/v1/updates/status",{method:"GET"}),startDownload:()=>Z("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>Z("/api/v1/updates/cancel",{method:"POST",body:{}}),applyUpdate:()=>Z("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>m});Ie.refresh(),_a({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:Et,onDone:()=>_e(),isDisposed:()=>m});const re=t.querySelector("[data-cache-save]"),pe=t.querySelector("[data-cache-refresh]"),me=t.querySelector("[data-cache-age]"),be=t.querySelector("[data-cache-size]"),te=t.querySelector("[data-cache-status]"),ve=t.querySelector('[data-act="purge-cache"]'),Re=[re,pe,me,be].filter(Boolean);for(const a of Re)a.disabled=!0;let se=0;const ye=a=>{const d=Number(a)||0;return d<1024?`${d} B`:d<1048576?`${(d/1024).toFixed(1)} KB`:`${(d/1048576).toFixed(1)} MB`},Ee=(a,d="")=>{if(m||!a)return;const b=a.policy||{};re&&typeof b.save_caches=="boolean"&&(re.checked=b.save_caches),pe&&b.catalog_refresh_hours!=null&&(pe.value=String(b.catalog_refresh_hours)),pe&&typeof b.save_caches=="boolean"&&(pe.disabled=!b.save_caches),me&&b.max_age_days!=null&&(me.value=String(b.max_age_days)),be&&b.max_size_mb!=null&&(be.value=String(b.max_size_mb));const oe=`${ye(a.total_bytes)} cached (App & artwork: ${ye(a.app_cache_bytes)} · Browser: ${ye(a.browser_cache_bytes)}).`;te&&(te.textContent=d?`${d} ${oe}`:oe),ae.syncSaveCachesState()},Ue=async()=>{const a=++se;try{const d=await Z("/api/v1/cache/status");if(m||a!==se)return;for(const b of Re)b.disabled=!1;Ee(d)}catch{!m&&a===se&&te&&(te.textContent="Cache status unavailable.")}},Ce=async()=>{const a=++se;try{const d=await Z("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!re?.checked,catalog_refresh_hours:Number(pe?.value??6),max_age_days:Number(me?.value||0),max_size_mb:Number(be?.value||0)}});if(m||a!==se)return;re?.checked||ze();const b=d?.removed_files>0?`Pruned ${d.removed_files} files (${ye(d.freed_bytes)}).`:"Policy saved.";Ee(d?.stats,b)}catch{!m&&a===se&&te&&(te.textContent="Could not update cache settings.")}};re?.addEventListener("change",Ce),pe?.addEventListener("change",Ce),me?.addEventListener("change",Ce),be?.addEventListener("change",Ce),ve?.addEventListener("click",async()=>{if(!ve||ve.disabled)return;const a=++se;ve.disabled=!0,te&&(te.textContent="Purging disposable cache...");try{const d=await Z("/api/v1/cache/purge",{method:"POST",body:{}});if(m||a!==se)return;ze(),Ee(d?.stats,`Purged ${d?.removed_files||0} files (${ye(d?.freed_bytes||0)}).`)}catch{!m&&a===se&&te&&(te.textContent="Could not purge disposable cache.")}finally{m||(ve.disabled=!1)}}),ae=wa({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>re?!!re.checked:!0,getDestination:()=>ge(),onFfmpegStatus:a=>{!m&&a&&T(a)},onFinished:()=>{m||Ue()},isDisposed:()=>m}),ce&&ae.setFfmpegStatus(ce),Ue(),ae.refresh();const Oe=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),_e();return}if(a.key!=="Tab")return;const d=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(ut=>ut.getClientRects().length>0);if(!d.length)return;const b=d[0],oe=d[d.length-1];a.shiftKey&&document.activeElement===b?(a.preventDefault(),oe.focus()):!a.shiftKey&&document.activeElement===oe&&(a.preventDefault(),b.focus())};function _e(){if(m)return;m=!0,Ie.destroy(),ae.destroy(),window.clearTimeout(he),Y?.(),y(),h(),N();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",Oe),s?.focus&&s.focus()}t.querySelector('[data-act="close"]').addEventListener("click",_e);let xe=!1;return t.addEventListener("pointerdown",a=>{xe=a.target!==t}),t.addEventListener("mousedown",a=>{xe=a.target!==t}),t.addEventListener("click",a=>{const d=xe;xe=!1,a.target===t&&!d&&_e()}),document.addEventListener("keydown",Oe),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var ya="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Ze="Could not check for updates right now. Try again later.",Xe='Enable "Save caches on disk" above before preparing your library.',Da=750;function Sa(e){if(!e||typeof e!="object")return"";const s=e.phase||"idle";if(s==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),n=Math.max(0,Number(e.scan_folders_total||0)),r=Math.max(0,Number(e.scan_items_found||0)),p=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",u=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),f=Math.max(0,Number(e.scan_files_to_read||0));if(u==="reading"&&f>0)return n>1?`Reading tags (${o.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files across ${n.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files)...`;const l=r===1?"item":"items";if(n>1){if(p&&t<n){const y=t+1;return r>0?`Scanning folder ${y.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${p}) - ${r.toLocaleString("en-US")} ${l} found...`:`Scanning folder ${y.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${p})...`}const g=Math.min(t,n);return r>0?`Scanning local folders (${g.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders, ${r.toLocaleString("en-US")} ${l})...`:`Scanning local folders (${g.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders)...`}if(n===1){if(p)return r>0?`Scanning local folders (${p}, ${r.toLocaleString("en-US")} ${l} found)...`:`Scanning local folders (${p})...`;if(r>0)return`Scanning local folders (${r.toLocaleString("en-US")} ${l} found)...`}else if(r>0)return`Scanning local folders (${r.toLocaleString("en-US")} ${l} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(s==="artwork"){const t=Number(e.art_total||0),n=Number(e.art_done||0);return t>0?`Caching artwork (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(s==="waveforms"){const t=Number(e.waveforms_total||0),n=Number(e.waveforms_done||0);return t>0?`Building waveforms (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(s==="done"){if(Number(e.art_total||0)+Number(e.waveforms_total||0)===0&&e.message)return e.message;const t=Number(e.art_cached||0),n=Number(e.waveforms_cached||0),r=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),p=t===1?"thumbnail":"thumbnails",u=n===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${p} and ${n.toLocaleString("en-US")} ${u}`;if(r>0&&(o+=` (${r.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return s==="cancelled"?e.message||"Library preparation cancelled.":s==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function wa({startButton:e,cancelButton:s,progress:t,statusEl:n,metaEl:r=null,ffmpegBadge:p=null,ffmpegCheckEl:u=null,ffmpegLabelEl:o=null,stepEl:f=null,isSaveCachesEnabled:l=()=>!0,getDestination:g=()=>"portable",getFfmpegStatus:y=nt,startFfmpegInstall:P=st,cancelFfmpegInstall:Y=it,getPrecacheStatus:q=Yt,startPrecache:L=Kt,cancelPrecache:C=Qt,onFfmpegStatus:z=null,onFinished:F=null,pollMs:A=750,ffmpegPollMs:v=750,setTimer:_=(E,h)=>typeof window<"u"?window.setTimeout(E,h):setTimeout(E,h),clearTimer:x=E=>typeof window<"u"?window.clearTimeout(E):clearTimeout(E),isDisposed:N=()=>!1}={}){if(!e||!n)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},destroy:()=>{}};let E=!1,h=!1,M=!1,I=!1,j=!1,G=null,D=null,X=null;const J=u||p?.querySelector?.("[data-precache-ffmpeg-check]")||null,ee=o||p?.querySelector?.("[data-precache-ffmpeg-label]")||null,k=()=>E||N();function fe(){if(!r)return;const i=!!(p&&!p.hidden),T=!!(f&&!f.hidden);r.hidden=!(i||T)}function K(i,T=0){if(k()||!p)return;let H="missing",Q="FFmpeg not installed",ke=!1;if(i==="ready")H="ready",Q="FFmpeg installed",ke=!0;else if(i==="installing"){const ue=Math.round((Number(T)||0)*100);H="installing",Q=ue>0?`Installing FFmpeg (${ue}%)...`:"Installing FFmpeg..."}else i==="checking"?(H="checking",Q="Checking FFmpeg..."):i==="error"&&(H="error",Q="FFmpeg install failed");j=!0,p.dataset.state=H,p.hidden=!1,J&&(J.hidden=!ke),ee?ee.textContent=Q:p.textContent=Q,fe()}function B(i){k()||!i||typeof i!="object"||K(i.state||"missing",i.progress)}function $(i){k()||!f||(i?(f.textContent=i,f.hidden=!1):(f.textContent="",f.hidden=!0),fe())}function V(){G!==null&&(x(G),G=null)}function ne(){if(D!==null&&(x(D),D=null),X){const i=X;X=null,i()}}function de(i){return new Promise(T=>{X=T,D=_(()=>{D=null,X=null,T()},i)})}function c(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function w(i,T){if(!t)return;t.hidden=!1;const H=Math.max(1,Number(T)||1),Q=Math.max(0,Math.min(Number(i)||0,H));t.max=H,t.value=Q,t.setAttribute("value",String(Q))}function S(){t&&(t.hidden=!0)}function W(){if(k()||h)return;const i=!!l();e.disabled=!i,i?n.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(n.textContent="",delete n.dataset.state):(n.textContent=Xe,delete n.dataset.state)}function U(i){k()||(i?(e.disabled=!0,s&&(s.hidden=!1,s.disabled=!1)):(e.disabled=!l(),s&&(s.hidden=!0,s.disabled=!1),S()))}function ie(i){if(k()||!i)return;const T=!!i.running;h=T,typeof i.ffmpeg_ready=="boolean"&&!M&&K(i.ffmpeg_ready?"ready":"missing"),n.textContent=Sa(i),i.phase==="error"?n.dataset.state="error":delete n.dataset.state,T?(U(!0),i.phase==="scanning"?($(i.scan_phase==="reading"?"Step 1/3: Reading tags":"Step 1/3: Scanning"),i.scan_phase==="reading"&&Number(i.scan_files_to_read)>0?w(i.scan_files_read,i.scan_files_to_read):Number(i.scan_folders_total)>0&&Number(i.scan_folders_done)>0?w(i.scan_folders_done,i.scan_folders_total):Number(i.total)>0&&Number(i.done)>0?w(i.done,i.total):c()):i.phase==="artwork"?($("Step 2/3: Artwork"),Number(i.total)>0?w(i.done,i.total):c()):i.phase==="waveforms"?($("Step 3/3: Waveforms"),Number(i.total)>0?w(i.done,i.total):c()):($(""),c()),O()):(V(),$(""),U(!1),!l()&&i.phase==="idle"&&W(),(i.phase==="done"||i.phase==="cancelled"||i.phase==="error")&&F?.(i))}function O(){V(),!k()&&(G=_(()=>{G=null,he()},A))}async function he(){if(!k())try{const i=await q();if(k())return;ie(i)}catch(i){if(k())return;h=!1,V(),$(""),U(!1),n.textContent=i?.message||"Could not read library preparation status.",n.dataset.state="error"}}async function ce(){if(!k()){W();try{const i=await q();if(k()||!i)return;i.running?ie(i):(typeof i.ffmpeg_ready=="boolean"&&!j&&K(i.ffmpeg_ready?"ready":"missing"),W())}catch{}}}async function ae(){if(!(h||k())){if(!l()){e.disabled=!0,n.textContent=Xe,n.dataset.state="error";return}h=!0,I=!1,M=!1,V(),U(!0),c(),delete n.dataset.state,K("checking"),$("Checking FFmpeg"),n.textContent="Checking FFmpeg...";try{let i=await y();if(k())return;if(i&&(B(i),z?.(i)),I){h=!1,$(""),U(!1),n.textContent="Library preparation cancelled.";return}if(i?.state!=="ready"){if(M=!0,$("Installing FFmpeg"),i?.state!=="installing"){if(n.textContent="Installing FFmpeg...",K("installing",0),i=await P(g()),k())return;i&&(B(i),z?.(i))}for(;!k()&&!I&&i?.state==="installing";){const H=Math.round((Number(i.progress)||0)*100);if(B(i),H>0?(w(H,100),n.textContent=`Installing FFmpeg (${H}%)...`):(c(),n.textContent="Installing FFmpeg..."),await de(v),k()||I)break;if(i=await y(),k())return;i&&(B(i),z?.(i))}if(M=!1,k())return;if(I||i?.state==="cancelled"){h=!1,$(""),U(!1),n.textContent="Library preparation cancelled.";return}if(i?.state!=="ready"){h=!1,$(""),U(!1),n.textContent=i?.error?.message||i?.actionable_reason||"FFmpeg installation failed.",n.dataset.state="error";return}}if(I){h=!1,$(""),U(!1),n.textContent="Library preparation cancelled.";return}c(),$("Step 1/3: Scanning"),n.textContent="Scanning local folders...";const T=await L();if(k())return;ie(T)}catch(i){if(M=!1,k())return;h=!1,V(),$(""),U(!1),n.textContent=i?.message||"Library preparation could not start.",n.dataset.state="error"}}}async function m(){if(!(!h||k())){I=!0,V(),ne(),s&&(s.disabled=!0),n.textContent="Cancelling...";try{if(M){const T=await Y();if(!k()&&T&&(B(T),z?.(T)),M=!1,k())return;h=!1,$(""),U(!1),n.textContent="Library preparation cancelled.";return}const i=await C();if(k())return;i?.running?O():ie(i||{running:!1,phase:"cancelled",message:"Library preparation cancelled."})}catch(i){if(k())return;h=!1,$(""),U(!1),n.textContent=i?.message||"Could not cancel library preparation.",n.dataset.state="error"}}}function ge(){E=!0,V(),ne()}return e.addEventListener("click",()=>{ae()}),s?.addEventListener("click",()=>{m()}),{start:ae,cancel:m,refresh:ce,syncSaveCachesState:W,setFfmpegStatus:B,destroy:ge}}function ka(e,s){const t=(Number(e)||0)/1048576,n=(Number(s)||0)/1048576;return n>0?`${t.toFixed(1)} / ${n.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Ca({button:e,status:s,link:t,installButton:n=null,cancelButton:r=null,progress:p=null,check:u,getStatus:o=null,startDownload:f=null,cancelDownload:l=null,applyUpdate:g=null,pollMs:y=400,setTimer:P=(L,C)=>typeof window<"u"?window.setTimeout(L,C):setTimeout(L,C),clearTimer:Y=L=>typeof window<"u"?window.clearTimeout(L):clearTimeout(L),isDisposed:q=()=>!1}){if(!e||!s)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const L=e.textContent;let C=!1,z=!1,F=!1,A=!1,v=null,_=null,x="",N=!1,E="download";const h=()=>C||q();function M(){_!==null&&(Y(_),_=null)}function I(){p&&(p.hidden=!0)}function j(){p&&(p.hidden=!1,p.max=1,p.removeAttribute("value"))}function G(c,w){if(!p)return;const S=Number(w)||0;if(S<=0){j();return}const W=Math.max(0,Math.min(Number(c)||0,S));p.hidden=!1,p.max=S,p.value=W,p.setAttribute("value",String(W))}function D(c){!n||!c||(E="download",n.textContent=`Update to v${c}`,n.hidden=!1,n.disabled=!1)}function X(c){!n||!c||(E="apply",n.textContent=`Restart & install v${c}`,n.hidden=!1,n.disabled=!1)}function J(){M(),!(h()||typeof o!="function")&&(_=P(()=>{_=null,k()},y))}function ee(c){if(h()||!c||typeof c!="object")return;const w=String(c.phase||"idle"),S=String(c.version||x||"");if(S&&(x=S),c.running||w==="checking"||w==="downloading"||w==="verifying"||w==="extracting"){F=!0,e.disabled=!0,n&&(n.hidden=!0),r&&(r.hidden=!1,r.disabled=!1),delete s.dataset.state,w==="downloading"?(s.textContent=`${S?`Downloading v${S}`:"Downloading update"} (${ka(c.downloaded_bytes,c.total_bytes)})...`,Number(c.total_bytes)>0?G(c.downloaded_bytes,c.total_bytes):j()):w==="verifying"?(s.textContent="Verifying SHA-256 checksum...",j()):w==="extracting"?(s.textContent=S?`Extracting v${S}...`:"Extracting update...",j()):(s.textContent=c.message||"Checking release metadata...",j()),J();return}if(F=!1,M(),I(),r&&(r.hidden=!0,r.disabled=!1),w==="ready"||c.ready){e.disabled=!1,s.textContent=`${S?`v${S}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,s.dataset.state="ok",X(S||"latest");return}if(w==="applying"){A=!0,e.disabled=!0,n&&(n.disabled=!0),r&&(r.disabled=!0),delete s.dataset.state,s.textContent=S?`Restarting to install v${S}...`:"Restarting to install update...";return}if(w==="cancelled"){e.disabled=!1,delete s.dataset.state,s.textContent=c.message||"Update download cancelled.",x&&N&&D(x);return}w==="error"&&(e.disabled=!1,s.textContent=c.error||c.message||"Automatic update failed.",s.dataset.state="error",x&&N&&D(x))}async function k(){if(!(h()||typeof o!="function"))try{const c=await o();if(h())return;ee(c)}catch(c){if(h())return;F=!1,M(),I(),e.disabled=!1,r&&(r.hidden=!0),s.textContent=c?.message||"Could not read update status.",s.dataset.state="error"}}async function fe(){if(!(h()||typeof o!="function"))try{const c=await o();if(h()||!c)return;(c.running||c.ready||c.phase==="ready"||c.phase==="applying")&&ee(c)}catch{}}async function K(){if(!(h()||z||F||A||typeof f!="function")){F=!0,M(),e.disabled=!0,n&&(n.hidden=!0),r&&(r.hidden=!1,r.disabled=!1),j(),delete s.dataset.state,s.textContent=x?`Starting download for v${x}...`:"Starting update download...";try{const c=await f();if(h())return;ee(c)}catch(c){if(h())return;F=!1,M(),I(),e.disabled=!1,r&&(r.hidden=!0),s.textContent=c?.message||"Could not start the update download.",s.dataset.state="error",x&&N&&D(x)}}}async function B(){if(!(h()||!F||A||typeof l!="function")){M(),r&&(r.disabled=!0),s.textContent="Cancelling update...";try{const c=await l();if(h())return;ee(c||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(c){if(h())return;F=!1,I(),e.disabled=!1,r&&(r.hidden=!0),s.textContent=c?.message||"Could not cancel the update download.",s.dataset.state="error"}}}async function $(){if(h()||A||typeof g!="function")return;A=!0,M(),e.disabled=!0,n&&(n.disabled=!0),r&&(r.hidden=!0,r.disabled=!0),I(),delete s.dataset.state;const c=x;s.textContent=c?`Restarting to install v${c}...`:"Restarting to install update...";try{const w=await g();if(h())return;w&&ee({...w,phase:"applying"})}catch(w){if(h())return;A=!1,e.disabled=!1,n&&(n.disabled=!1),s.textContent=w?.message||"Could not install the update.",s.dataset.state="error"}}function V(){M(),v?.abort(),v=null}function ne(){C=!0,V()}async function de(){if(!(z||F||A||h())){z=!0,v=new AbortController,e.disabled=!0,e.textContent="Checking...",s.textContent="Checking GitHub for the latest release...",delete s.dataset.state,t&&(t.hidden=!0),n&&(n.hidden=!0),r&&(r.hidden=!0),I();try{const c=await u({signal:v.signal});if(h()||v?.signal.aborted)return;const w=c?.current_version||ct,S=c?.latest_version||"";if(c?.update_available&&S){x=S,N=c.can_self_update===!0;const W=`Update available: v${S} (you have v${w}).`;s.textContent=!N&&c.update_disabled_reason?`${W} ${c.update_disabled_reason}`:W,s.dataset.state="ok",t&&(t.href=typeof c.release_url=="string"&&c.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?c.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),n&&(N?D(S):n.hidden=!0)}else S?(x="",N=!1,s.textContent=`You are up to date (v${w}).`,s.dataset.state="ok",n&&(n.hidden=!0)):(x="",N=!1,s.textContent=Ze,s.dataset.state="error")}catch{if(h()||v?.signal.aborted)return;s.textContent=Ze,s.dataset.state="error"}finally{z=!1,v=null,h()||(!F&&!A&&(e.disabled=!1),e.textContent=L)}}}return e.addEventListener("click",()=>{de()}),n?.addEventListener("click",()=>{E==="apply"?$():K()}),r?.addEventListener("click",()=>{B()}),{run:de,refresh:fe,download:K,cancelDownload:B,apply:$,cancel:V,destroy:ne}}function _a({button:e,status:s,confirmClear:t,clear:n,onDone:r,isDisposed:p=()=>!1}){const u=e.textContent;let o=!1;async function f(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await n(),p()||r()}catch{if(p())return;s.textContent=ya,s.dataset.state="error",s.hidden=!1}finally{o=!1,p()||(e.disabled=!1,e.textContent=u)}}}return e.addEventListener("click",()=>{f()}),{run:f}}var xa="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",La="The limit is from 2% to 80%.",Ea=5e3,$a=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function Pa(e,s,{save:t=R,openAbout:n=Ta,setTimer:r=(u,o)=>setTimeout(u,o),clearTimer:p=u=>clearTimeout(u)}={}){const u=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),f=e.querySelector("[data-processor-limit-hint]"),l=e.querySelector("[data-processor-limit-hints]"),g=e.querySelector("[data-processor-limit-note]");let y=null;const P=()=>{y!==null&&p(y),y=null,l?.classList?.remove("is-noting"),g&&(g.textContent="")},Y=()=>{g&&(y!==null&&p(y),l?.classList?.add("is-noting"),g.textContent=La,y=r(()=>{y=null,P()},Ea))};if(!u||!o)return;let q={processorUse:Ye(s?.processorUse),processorLimit:Ke(s?.processorLimit)};const L=()=>{const C=Xt(q);u.value=C.level,o.value=String(C.limit),o.disabled=!C.readsUse,f&&(f.textContent=$a[C.level])};L(),u.addEventListener("change",()=>{q={processorUse:Ye(u.value),processorLimit:null},P(),t(q),L()}),o.addEventListener("change",()=>{const C=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(C)&&(C<2||C>80)?Y():P(),q={...q,processorLimit:Ke(o.value)},t({processorLimit:q.processorLimit}),L()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",C=>{C.preventDefault(),n(e)})}function Ta(e){qe("about",le().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),qa())}function Je(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function qa(){const e=document.getElementById("about-processor-use");if(e){Je(e);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const n=new MutationObserver(()=>{const p=document.getElementById("about-processor-use");p&&(r(),Je(p))});function r(){n.disconnect(),clearTimeout(t)}n.observe(s,{childList:!0,subtree:!0}),t=setTimeout(r,3e3)}function za(){const e=document.getElementById("modal-host")||document.body,s=e.querySelector?.("[data-settings-modal]");if(s){s.querySelector?.('[data-act="close"]')?.focus();return}const t=va();e.appendChild(t),t._activate?.()}export{ya as CLEAR_CACHE_FAILED,Xe as PRECACHE_CACHE_DISABLED_NOTE,Da as PRECACHE_POLL_MS,$a as PROCESSOR_LIMIT_HINTS,Ea as PROCESSOR_LIMIT_NOTE_MS,La as PROCESSOR_LIMIT_RANGE_TEXT,xa as PROCESSOR_USE_HINT,Ze as UPDATE_CHECK_FAILED,_a as bindClearCache,wa as bindLibraryPrecache,Pa as bindProcessorUse,Ca as bindUpdateCheck,Sa as formatPrecacheStatus,Ta as openProcessorAbout,za as openSettings};
