import{$i as Ne,Ci as it,H as bt,Ht as vt,Ii as yt,Jr as ot,L as N,O as wt,Rt as kt,U as St,Ur as Ct,Ut as _t,Vr as xt,W as Ae,Wt as Lt,Zr as Et,_ as he,_r as $t,ai as qt,b as Pt,c as Tt,cs as Mt,ea as Ft,en as At,fi as Nt,gr as It,ki as je,m as Rt,n as Ut,na as lt,qi as Ot,r as Dt,s as zt,ss as jt,t as Ht,ta as Vt,ur as Bt,zt as De}from"./state-Dw8kzD2Y.js";import{n as Be}from"./sources-DV_d-hWb.js";import{I as We,S as Wt,_ as Gt,b as ct,d as Ge,f as Re,g as Kt,h as dt,i as Yt,jt as Zt,m as pt,p as Ke,v as Qt,x as He,y as Xt}from"./index-CJrNNVhy.js";import{r as de}from"./capture-client-CrJE-g6o.js";import{$t as Jt,an as ea,xn as ta}from"./visualizer-settings-CSzt7nuY.js";import{n as Ye}from"./tuner-background-DAnFWA5I.js";import{C as Ze,b as Qe,y as Xe}from"./stream-quality-BCS7UeAR.js";import{d as Je,f as et,n as aa,p as na,r as ra}from"./processor-budget-CxltLoGI.js";async function ut(e,{ensurePlaylists:n=!1}={}){return n&&await je(e),!he().favorites.length&&!it().length?{}:(qt().loaded||await ot({request:e}),Et())}async function sa(e,n=de){const t=e.include_images!==!1&&await ut(n,{ensurePlaylists:e.playlist_ids?.length!==0});return n("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function ia(e){const n=new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:n.endsWith(".m3u8")?"hls":n.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(e.type)?"live":"on-demand",_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function tt(e){if(!e.ok)throw new Error(e.error);return e}function oa(e,n){const t=new Set(he().favorites.map(c=>c.id)),s=[],i=[],p=[];for(const c of e.favorites){const g=c.destination_id;if(!g)throw new Error("The pack is missing a destination favorite ID.");t.has(g)||(s.push(ia({...c,id:g})),t.add(g)),i.push([g,c.categories]),p.push([g,e.favorite_names?.[c.id]||c.custom_name])}const d=zt(s,{allOrNothing:!0});if(d.failed||d.leftOut||d.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");n.favorites=d.added,n.favorites_skipped=e.favorites.length-d.added;const o=new Set(e.categories);for(const[,c]of i)for(const g of c)o.add(g);const h=tt(Zt(o,i));n.categories=h.added,n.categories_skipped=h.skipped,n.names_skipped=tt(Wt(p)).skipped}async function la(e,n=de){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Rt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,s]=await Promise.all([Yt(e),ut(n)]),{names:i}=Nt(),p=he().favorites.filter(c=>!Pt(c)).map(c=>({id:c.id,title:c.title,stream_url:c.stream_url,effective_main:Ot(c).main,custom_name:i.get(c.id)||c.custom_name||""}));let d,o;const h=[];try{d=await n("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:p,picture_keys:s,favorite_room:Math.max(0,Ht-p.length)}}),o={...d.summary,favorites:0,categories:0},oa(d,o)}catch(c){h.push(c?.message||"Media pack import failed.")}finally{const[c,g]=await Promise.allSettled([je(n,{refresh:!0}),ot({request:n,afterCurrent:!0})]);c.status==="rejected"&&h.push("Could not refresh playlists."),g.status==="rejected"?h.push("Could not refresh station images."):g.value?.problem&&h.push("Could not refresh station images: "+g.value.problem),o&&Vt()}if(h.length){const c=o?ht({...d,summary:o}).replace(/\.?$/,". "):"";throw new Error(c+h.join(" "))}return{...d,summary:o}}var Te=["other reason","other reasons"],ca=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,n])=>e.map(t=>[t,n]))),Me=(e,[n,t])=>e+" "+(e===1?n:t);function da(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const n=new Map;for(const[d,o]of Object.entries(e)){const h=Number(o);if(!Number.isInteger(h)||h<=0)continue;const c=ca.get(d)??Te;n.set(c,(n.get(c)||0)+h)}const t=[...n].sort((d,o)=>(d[0]===Te)-(o[0]===Te)||o[1]-d[1]),s=t.slice(0,2).filter(([d])=>d!==Te),i=t.reduce((d,[,o])=>d+o,0)-s.reduce((d,[,o])=>d+o,0),p=s.map(([d,o])=>Me(o,d));return i&&p.push(Me(i,Te)),p.length?" ("+p.join(", ")+")":""}function ft({omitted_urls:e,omitted_streams:n,promoted_backups:t,skipped_images:s,local_favorites:i,withheld_reasons:p,skipped_unsupported_favorites:d,withheld_images:o,omitted_logos:h}){const c=[];return i&&c.push(i+" local-file "+(i===1?"favorite":"favorites")+" left out"),d>0&&c.push(Me(d,["unsupported favorite","unsupported favorites"])+" left out"),s&&c.push(s+" skipped "+(s===1?"image":"images")),o>0&&c.push(Me(o,["withheld image","withheld images"])),h>0&&c.push(Me(h,["omitted logo","omitted logos"])),e&&c.push(e+" withheld "+(e===1?"address":"addresses")+da(p)),n&&c.push(n+" omitted "+(n===1?"entry":"entries")),t&&c.push(t+" promoted "+(t===1?"backup":"backups")),c.length?" "+c.join(", ")+".":""}function pa(e){if(!e)return"";const n=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"image","images"]].filter(([t])=>t>0).map(([t,s,i])=>t+" "+(t===1?s:i));return n.length?" Included "+n.join(", ")+".":""}function ht({name:e,summary:n,...t}){const s=[[n.playlists,"playlist","playlists"],[n.favorites,"favorite","favorites"],[n.categories,"category","categories"],[n.images,"image","images"]].map(([d,o,h])=>"+"+d+" "+(d===1?o:h)).join(", "),i=(n.playlists_skipped||0)+(n.favorites_skipped||0),p=[];return n.categories_skipped&&p.push(n.categories_skipped+(n.categories_skipped===1?" category":" categories")+" skipped at the limit"),n.names_skipped&&p.push(n.names_skipped+(n.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+s+(i?" ("+i+" duplicate"+(i===1?"":"s")+" skipped)":"")+(p.length?" ("+p.join(", ")+")":"")+ft(t)}function ua(e,{list:n=je,flush:t=Ne,create:s=sa,importFile:i=la,openFolder:p=He}={}){const d=e.querySelector("[data-media-packs]"),o=d.querySelector("dialog"),h=o.querySelector("form"),c=d.querySelector('[role="status"]'),g=d.querySelector("[data-pack-folder]"),w=d.querySelector('input[type="file"]'),T=d.querySelector("[data-pack-export]"),J=d.querySelector("[data-pack-import]"),A=h.querySelector(".pack-dialog-error"),$=h.querySelector('[type="submit"]'),S=o.querySelector("[data-pack-cancel]"),B=$.textContent;function Y(b,C){c.dataset.state="error",c.textContent=b,o.open?(A.textContent=b,A.hidden=!1,C?C.focus():A.scrollIntoView?.({block:"nearest"})):c.scrollIntoView?.({block:"nearest"})}async function M(b){if(!T.disabled){T.disabled=J.disabled=!0,g.hidden=!0,delete c.dataset.state,A.hidden=!0;try{await b()}catch(C){Y(C?.message||"Media pack operation failed.")}finally{T.disabled=J.disabled=!1}}}T.addEventListener("click",()=>M(async()=>{c.textContent="Loading playlists...";const b=await n();if(!d.isConnected)return;const C=h.querySelector("[data-pack-playlists]");C.replaceChildren(),C.parentElement.hidden=!b.length;for(const I of b){const x=document.createElement("label"),q=document.createElement("input");q.type="checkbox",q.name="playlist",q.value=I.id,q.checked=!0,x.append(q,document.createTextNode(I.name)),C.append(x)}h.elements.packName.value.trim()||(h.elements.packName.value=b.length===1&&b[0].name?.trim()||"My Media Pack"),c.textContent="",o.showModal(),h.elements.packName.focus()})),o.addEventListener("close",()=>(g.hidden?T:g).focus()),o.addEventListener("cancel",b=>{$.disabled&&b.preventDefault()}),S.addEventListener("click",()=>{S.disabled||o.close()}),h.addEventListener("submit",b=>{if(b.preventDefault(),$.disabled||!o.open)return;const C=new FormData(h),I=String(C.get("packName")||"").trim();if(!I)return Y("Enter a pack name.",h.elements.packName);const x=C.getAll("type");if(!x.length)return Y("Choose at least one media type.",h.querySelector('[name="type"]'));M(async()=>{S.disabled=$.disabled=!0,$.textContent=c.textContent="Exporting media pack...";try{const q=await t();if(!q?.saved)throw new Error(q?.error?.message||"Could not save your latest profile before exporting.");const W=await s({name:I,description:C.get("description"),media_types:x,playlist_ids:C.getAll("playlist"),include_favorites:C.has("favorites"),include_images:C.has("images")});if(!W?.filename||!W.path)throw new Error("The app did not confirm where the pack was saved.");c.textContent="Saved "+W.filename+" in app downloads ("+W.path+")."+pa(W.summary)+ft(W),g.hidden=!1,o.close(),c.scrollIntoView?.({block:"nearest"})}finally{S.disabled=$.disabled=!1,$.textContent=B}})}),J.addEventListener("click",()=>w.click()),w.addEventListener("change",()=>{const b=w.files[0];w.value="",b&&M(async()=>{c.textContent="Importing media pack...",c.textContent=ht(await i(b))})}),g.addEventListener("click",async()=>{try{await p()}catch(b){Y(b?.message||"Could not open the downloads folder.")}})}var fa="/api/v1/backup/create",ha="Back up my data",ma="Creating backup…",ga="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",ba="Backup failed: the backup could not be created.";function mt(e={}){return de(fa,{...e,method:"POST",body:{}})}function Ue(e){const n=Number(e);return Number.isInteger(n)&&n>0?n:0}function Oe(e,n,t){return`${e} ${e===1?n:t}`}function va(e){const n=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let s=`Backup saved: ${n} (${Oe(Ue(t.favorites),"favorite","favorites")}, ${Oe(Ue(t.playlists),"playlist","playlists")})`;const i=Ue(t.favorites_skipped);return i&&(s+=`. ${Oe(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),s}var ze=class extends Error{constructor(e){super(ga),this.name="BackupFlushError",this.cause=e}};async function ya({flush:e=Ne,create:n=mt,suspend:t=lt}={}){const s=t();try{let i;try{i=await e()}catch(p){throw new ze(p)}if(i?.saved!==!0)throw new ze(null);return await n()}finally{s()}}function wa(e){if(e instanceof ze)return e.message;const n=typeof e?.message=="string"?e.message.trim():"";return n?`Backup failed: ${n}`:ba}function ka({button:e,status:n,openButton:t,flush:s=Ne,create:i=mt,openFolder:p=He,isDisposed:d=()=>!1}){let o=!1;t.hidden=!0;function h(w,T){n.textContent=w,n.dataset.state=T}async function c(){if(!o){o=!0,e.disabled=!0,e.textContent=ma,t.hidden=!0,h("","checking");try{const w=await ya({flush:s,create:i});if(d())return;h(va(w),"ready"),t.hidden=!1}catch(w){if(d())return;h(wa(w),"error")}finally{o=!1,d()||(e.disabled=!1,e.textContent=ha)}}}async function g(){t.disabled=!0;try{await p()}catch(w){if(d())return;h(`The folder could not be opened: ${typeof w?.message=="string"&&w.message.trim()?w.message.trim():"it is not available."}`,"error")}finally{d()||(t.disabled=!1)}}return e.addEventListener("click",()=>{c()}),t.addEventListener("click",()=>{g()}),{backUp:c,open:g}}var Sa={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},gt="0.2.49";function Ca(){const e=he(),n=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${At.map(({id:a,label:l})=>`<option value="${a}">${l}</option>`).join("")}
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
              ${Ut.map(a=>`<option value="${a}">${Dt[a]}</option>`).join("")}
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
              ${vt.map(a=>`<option value="${a}">${_t[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${Ye.label}</label>
              <span class="description">${Ye.description}</span>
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
            ${Object.entries(kt).map(([a,l])=>`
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
              ${Object.entries(Bt).map(([a,l])=>`<option value="${a}">${l}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,l)=>{const r=-12+l;return`<option value="${r}">${r>0?"+":""}${r} dB</option>`}).join("")}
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
                  ${Xe.map(a=>`<li><strong>${Qe[a]}</strong>: ${Sa[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Xe.map(a=>`<option value="${a}">${Qe[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${qa}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${ra.map(a=>`<option value="${a}">${aa[a]}</option>`).join("")}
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
              Managed install: <strong>${Ke}</strong> from
              <a href="https://github.com/${Re}" target="_blank" rel="noreferrer">${Re}</a>
              (${Ge}). This GPL build is downloaded only after confirmation, verified against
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
          ${Be.map(a=>`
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
              <span id="settings-station-images-note" class="description">${xt}</span>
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
              <div class="precache-meta" data-precache-meta>
                <span class="precache-badge" data-precache-ffmpeg-badge data-state="pending">
                  <svg class="precache-check-icon" data-precache-ffmpeg-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-ffmpeg-label>FFmpeg</span>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${gt} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${Be.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const s=t.querySelector('select[data-field="theme"]');s.value=e.settings.theme,s.addEventListener("change",()=>N({theme:s.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>N({defaultMode:i.value}));const p=t.querySelector('select[data-field="libraryCardSize"]');p.value=wt(e.settings.libraryCardSize),p.addEventListener("change",()=>N({libraryCardSize:p.value}));const d=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');d.checked=e.settings.hideFavoriteMoveButtons===!0,d.addEventListener("change",()=>N({hideFavoriteMoveButtons:d.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=Lt(e.settings.tunerCardSize),o.addEventListener("change",()=>N({tunerCardSize:o.value}));const h=t.querySelectorAll("input[data-show-tab]"),c=t.querySelector('[data-act="processor-about"]');function g(a){for(const l of h)l.checked=De(l.dataset.showTab,a);c.hidden=!De("about",a)}g(e.settings);for(const a of h)a.disabled||a.addEventListener("change",()=>N({tabsShown:{...he().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const w=Ae("settings-change",g),T=t.querySelector('input[data-field="tunerVisualizerBackground"]');let J=null;T&&(T.checked=e.settings.tunerVisualizerBackground===!0,T.addEventListener("change",()=>N({tunerVisualizerBackground:T.checked})),J=Ae("settings-change",a=>{T.checked=a.tunerVisualizerBackground===!0}));const A=t.querySelector('input[data-field="soundMeter"]');A.checked=e.settings.soundMeter!==!1,A.addEventListener("change",()=>N({soundMeter:A.checked}));const $=t.querySelector('select[data-field="bestStreamMode"]');$.value=Ze(e.settings),$.addEventListener("change",()=>N({bestStreamMode:Ze({bestStreamMode:$.value})}));const S=t.querySelector('[data-field="volumeLevelling"]'),B=t.querySelector('[data-field="levellingPreamp"]'),Y=t.querySelector("[data-levelling-preamp]"),M=t.querySelector("#night-mode"),b=t.querySelector("#night-schedule"),C=t.querySelector("#night-start"),I=t.querySelector("#night-end");M.addEventListener("change",()=>N(Mt(he().settings,M.checked))),b.addEventListener("change",()=>N({loudnessScheduleEnabled:b.checked,loudnessOverrideUntil:0}));for(const[a,l]of[[C,"loudnessScheduleStart"],[I,"loudnessScheduleEnd"]])a.addEventListener("change",()=>N({[l]:a.value,loudnessOverrideUntil:0}));const x=Ae("loudness-change",a=>{M.checked=a});function q(a){M.checked=jt(a).enabled,b.checked=a.loudnessScheduleEnabled,C.value=a.loudnessScheduleStart,I.value=a.loudnessScheduleEnd,C.disabled=I.disabled=!b.checked,S.value=It(a),B.value=String($t(a)),Y.hidden=S.value==="off"}q(e.settings);const W=Ae("settings-change",q);S.addEventListener("change",()=>N({volumeLevelling:S.value})),B.addEventListener("change",()=>N({levellingPreamp:Number(B.value)})),Fa(t,e.settings);const L=t.querySelector('input[data-field="showTechnicalDetails"]');L.checked=e.settings.showTechnicalDetails===!0,L.addEventListener("change",()=>N({showTechnicalDetails:L.checked}));const H=t.querySelector('input[data-field="showExplicitContent"]');H.checked=e.settings.showExplicitContent===!0,H.addEventListener("change",()=>bt(H.checked));const V=t.querySelector('input[data-field="recordingEnabled"]');V.checked=e.settings.recordingEnabled!==!1;const G=t.querySelector('select[data-field="recordingQuality"]');G.value=e.settings.recordingQuality,G.disabled=!V.checked,V.addEventListener("change",()=>{G.disabled=!V.checked,N({recordingEnabled:V.checked})}),G.addEventListener("change",()=>N({recordingQuality:G.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>St(a.dataset.source,a.checked));const O=t.querySelector("[data-ffmpeg-destination]"),E=t.querySelector("[data-ffmpeg-summary]"),K=t.querySelector("[data-ffmpeg-state]"),ee=t.querySelector("[data-ffmpeg-detail]"),R=t.querySelector("[data-ffmpeg-progress]"),te=t.querySelector("[data-ffmpeg-progress-bar]"),U=t.querySelector('[data-act="ffmpeg-install"]'),re=t.querySelector('[data-act="ffmpeg-repair"]'),Z=t.querySelector('[data-act="ffmpeg-cancel"]'),Q=t.querySelector('[data-act="ffmpeg-remove"]'),ae=t.querySelector("[data-ffmpeg-destination-note]"),ye=t.querySelector("[data-runtime-portable]"),fe=t.querySelector("[data-runtime-downloads]"),f=t.querySelector("[data-runtime-tools]"),y=t.querySelector("[data-runtime-writable]"),_=t.querySelector('[data-act="open-downloads"]'),X=t.querySelector("#settings-server-port"),Ee=t.querySelector('[data-act="save-server-port"]'),D=t.querySelector("[data-server-port-status]");let we=0,se=null,k=null,v=!1;function ke(){return O.value}function $e(a){const l=ke()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${Ke} from ${Re}?

Download size: ${Ge}.
Destination: ${l}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function qe(a){if(v)return;se=a;const l=a.state==="installing",r=a.state.charAt(0).toUpperCase()+a.state.slice(1);K.textContent!==r&&(K.textContent=r),K.dataset.state=a.state,E.textContent=a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.actionable_reason||a.error?.message||"A capable FFmpeg toolchain is not available.",ee.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),R.hidden=!l,te.style.width=`${Math.round((a.progress||0)*100)}%`,U.disabled=l,O.disabled=l,re.hidden=l||!["error","cancelled"].includes(a.state),Z.hidden=!l,Q.hidden=!(a.managed&&["portable","LocalAppData"].includes(a.source))||l,k?.setFfmpegStatus(a),l&&Ie()}function Se(a){v||(K.textContent="Unavailable",K.dataset.state="error",E.textContent=a?.message||"FFmpeg status could not be checked.")}async function ie(){window.clearTimeout(we);try{const a=await dt();v||qe(a)}catch(a){v||Se(a)}}function Ie(){window.clearTimeout(we),v||(we=window.setTimeout(ie,750))}async function oe(a){for(const l of[U,re,Z,Q])l.disabled=!0;try{const l=await a();v||qe(l)}catch(l){v||Se(l)}finally{if(v)return;const l=se?.state==="installing";U.disabled=l,O.disabled=l,re.disabled=!1,Z.disabled=!1,Q.disabled=!1}}U.addEventListener("click",()=>{confirm($e("Install"))&&oe(()=>ct(ke()))}),re.addEventListener("click",()=>{confirm($e("Repair"))&&oe(()=>Qt(ke()))}),Z.addEventListener("click",()=>oe(()=>pt())),Q.addEventListener("click",()=>{const a=se?.source;["portable","LocalAppData"].includes(a)&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(O.value=a,oe(()=>Gt(a)))}),Ee.addEventListener("click",async()=>{const a=Number(X.value);if(!Number.isInteger(a)||a<1024||a>65535){D.textContent="Enter a whole port number from 1024 through 65535.",D.dataset.state="error",X.focus();return}Ee.disabled=!0,D.textContent="Saving your profile and local server port…",D.dataset.state="checking";const l=lt();try{await Ft();const r=await Xt(a),u=Number(r?.next_launch_port);X.value=Number.isInteger(u)?String(u):String(a),D.textContent=`Saved port ${X.value}. Restart World Media to use it.`,D.dataset.state="ready"}catch(r){D.textContent=r?.message||"Local server port could not be saved.",D.dataset.state="error"}finally{l(),v||(Ee.disabled=!1)}}),Kt().then(a=>{if(v)return;ye.textContent=a.portable_root,fe.textContent=a.downloads_root,f.textContent=a.tools_root,y.textContent=a.portable_writable?"Portable writable":"Portable read-only",y.dataset.state=a.portable_writable?"ready":"error";const l=Number.isInteger(a.server_port)?a.server_port:null,r=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;r&&(X.value=String(r)),l&&r?(D.textContent=l===r?`Using local port ${l}.`:`Using local port ${l}; port ${r} is saved for next launch.`,D.dataset.state="ready"):(D.textContent="Local server port unavailable.",D.dataset.state="error"),a.portable_writable?ae.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(O.value="LocalAppData",ae.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{v||(ye.textContent="Unavailable",fe.textContent="Unavailable",f.textContent="Unavailable",y.textContent="Runtime status unavailable",y.dataset.state="error",ae.textContent="Choose a destination; writability is verified before download.",D.textContent="Local server port unavailable.",D.dataset.state="error")}),_.addEventListener("click",async()=>{_.disabled=!0;try{if(await He(),v)return;y.textContent="Downloads folder opened",y.dataset.state="ready"}catch(a){if(v)return;y.textContent=a?.message||"Downloads folder could not be opened",y.dataset.state="error"}finally{v||(_.disabled=!1)}}),ua(t),ka({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>v}),Ct({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>yt()?[...he().favorites,...it()].map(a=>a?.title):null,isDisposed:()=>v}),ie();const le=Ea({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>de("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>de("/api/v1/updates/status",{method:"GET"}),startDownload:()=>de("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>de("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ne,applyUpdate:()=>de("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>v});le.refresh(),$a({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:Tt,onDone:()=>ve(),isDisposed:()=>v});const z=t.querySelector("[data-cache-save]"),pe=t.querySelector("[data-cache-refresh]"),me=t.querySelector("[data-cache-age]"),ne=t.querySelector("[data-cache-size]"),j=t.querySelector("[data-cache-status]"),ge=t.querySelector('[data-act="purge-cache"]'),be=[z,pe,me,ne].filter(Boolean);for(const a of be)a.disabled=!0;let P=0;const ue=a=>{const l=Number(a)||0;return l<1024?`${l} B`:l<1048576?`${(l/1024).toFixed(1)} KB`:`${(l/1048576).toFixed(1)} MB`},Ce=(a,l="")=>{if(v||!a)return;const r=a.policy||{};z&&typeof r.save_caches=="boolean"&&(z.checked=r.save_caches),pe&&r.catalog_refresh_hours!=null&&(pe.value=String(r.catalog_refresh_hours)),pe&&typeof r.save_caches=="boolean"&&(pe.disabled=!r.save_caches),me&&r.max_age_days!=null&&(me.value=String(r.max_age_days)),ne&&r.max_size_mb!=null&&(ne.value=String(r.max_size_mb));const u=`${ue(a.total_bytes)} cached (App & artwork: ${ue(a.app_cache_bytes)} · Browser: ${ue(a.browser_cache_bytes)}).`;j&&(j.textContent=l?`${l} ${u}`:u),k.syncSaveCachesState()},Fe=async()=>{const a=++P;try{const l=await de("/api/v1/cache/status");if(v||a!==P)return;for(const r of be)r.disabled=!1;Ce(l)}catch{!v&&a===P&&j&&(j.textContent="Cache status unavailable.")}},_e=async()=>{const a=++P;try{const l=await de("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!z?.checked,catalog_refresh_hours:Number(pe?.value??6),max_age_days:Number(me?.value||0),max_size_mb:Number(ne?.value||0)}});if(v||a!==P)return;z?.checked||We();const r=l?.removed_files>0?`Pruned ${l.removed_files} files (${ue(l.freed_bytes)}).`:"Policy saved.";Ce(l?.stats,r),k.refresh()}catch{!v&&a===P&&j&&(j.textContent="Could not update cache settings.")}};z?.addEventListener("change",_e),pe?.addEventListener("change",_e),me?.addEventListener("change",_e),ne?.addEventListener("change",_e),ge?.addEventListener("click",async()=>{if(!ge||ge.disabled)return;const a=++P;ge.disabled=!0,j&&(j.textContent="Purging disposable cache...");try{const l=await de("/api/v1/cache/purge",{method:"POST",body:{}});if(v||a!==P)return;We(),k.refresh(),Ce(l?.stats,`Purged ${l?.removed_files||0} files (${ue(l?.freed_bytes||0)}).`)}catch{!v&&a===P&&j&&(j.textContent="Could not purge disposable cache.")}finally{v||(ge.disabled=!1)}}),k=xa({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>z?!!z.checked:!0,getDestination:()=>ke(),onFfmpegStatus:a=>{!v&&a&&qe(a)},onFinished:()=>{v||Fe()},isDisposed:()=>v}),se&&k.setFfmpegStatus(se),Fe(),k.refresh();const Pe=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),ve();return}if(a.key!=="Tab")return;const l=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(m=>m.getClientRects().length>0);if(!l.length)return;const r=l[0],u=l[l.length-1];a.shiftKey&&document.activeElement===r?(a.preventDefault(),u.focus()):!a.shiftKey&&document.activeElement===u&&(a.preventDefault(),r.focus())};function ve(){if(v)return;v=!0,le.destroy(),k.destroy(),window.clearTimeout(we),J?.(),w(),W(),x();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",Pe),n?.focus&&n.focus()}t.querySelector('[data-act="close"]').addEventListener("click",ve);let xe=!1;return t.addEventListener("pointerdown",a=>{xe=a.target!==t}),t.addEventListener("mousedown",a=>{xe=a.target!==t}),t.addEventListener("click",a=>{const l=xe;xe=!1,a.target===t&&!l&&ve()}),document.addEventListener("keydown",Pe),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var _a="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",at="Could not check for updates right now. Try again later.",nt='Enable "Save caches on disk" above before preparing your library.',Va=750;function rt(e){if(!e||typeof e!="object")return"";const n=e.phase||"idle";if(n==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),s=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),p=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",d=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),h=Math.max(0,Number(e.scan_files_to_read||0));if(d==="reading"&&h>0)return s>1?`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files across ${s.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files)...`;const c=i===1?"item":"items";if(s>1){if(p&&t<s){const w=t+1;return i>0?`Scanning folder ${w.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${p}) - ${i.toLocaleString("en-US")} ${c} found...`:`Scanning folder ${w.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${p})...`}const g=Math.min(t,s);return i>0?`Scanning local folders (${g.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${c})...`:`Scanning local folders (${g.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders)...`}if(s===1){if(p)return i>0?`Scanning local folders (${p}, ${i.toLocaleString("en-US")} ${c} found)...`:`Scanning local folders (${p})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${c} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${c} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(n==="artwork"){const t=Number(e.art_total||0),s=Number(e.art_done||0);return t>0?`Caching artwork (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(n==="waveforms"){const t=Number(e.waveforms_total||0),s=Number(e.waveforms_done||0);return t>0?`Building waveforms (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(n==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),s=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),p=t===1?"thumbnail":"thumbnails",d=s===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${p} and ${s.toLocaleString("en-US")} ${d}`;if(i>0&&(o+=` (${i.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return n==="cancelled"?typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":n==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":n==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function Le(e,n){if(!e)return;const t=!!n;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function xa({startButton:e,cancelButton:n,progress:t,statusEl:s,metaEl:i=null,ffmpegBadge:p=null,ffmpegCheckEl:d=null,ffmpegLabelEl:o=null,doneScanBadge:h=null,doneArtworkBadge:c=null,doneWaveformsBadge:g=null,scanCheckEl:w=null,artworkCheckEl:T=null,waveformsCheckEl:J=null,stepEl:A=null,isSaveCachesEnabled:$=()=>!0,getDestination:S=()=>"portable",getFfmpegStatus:B=dt,startFfmpegInstall:Y=ct,cancelFfmpegInstall:M=pt,getPrecacheStatus:b=ea,startPrecache:C=ta,cancelPrecache:I=Jt,onFfmpegStatus:x=null,onFinished:q=null,pollMs:W=750,ffmpegPollMs:L=750,setTimer:H=(O,E)=>typeof window<"u"?window.setTimeout(O,E):setTimeout(O,E),clearTimer:V=O=>typeof window<"u"?window.clearTimeout(O):clearTimeout(O),isDisposed:G=()=>!1}={}){if(!e||!s)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},destroy:()=>{}};let O=!1,E=!1,K=!1,ee=!1,R=!1,te=0,U=null,re=null,Z=null,Q=null,ae=null;const ye=d||p?.querySelector?.("[data-precache-ffmpeg-check]")||null,fe=o||p?.querySelector?.("[data-precache-ffmpeg-label]")||null,f=h||i?.querySelector?.("[data-precache-done-scan]")||null,y=c||i?.querySelector?.("[data-precache-done-artwork]")||null,_=g||i?.querySelector?.("[data-precache-done-waveforms]")||null,X=w||f?.querySelector?.("[data-precache-scan-check]")||null,Ee=T||y?.querySelector?.("[data-precache-artwork-check]")||null,D=J||_?.querySelector?.("[data-precache-waveforms-check]")||null,we=e.textContent||"Prepare library";let se=null;const k=()=>O||G();function v(){i&&Le(i,!1)}function ke(r){if(!r||typeof r!="object")return!1;const u=Number(r.art_total||0),m=Number(r.waveforms_total||0),F=Number(r.scan_folders_total||0),ce=typeof r.message=="string"?r.message:"";return u===0&&m===0&&F===0&&/no saved local folders/i.test(ce)}function $e(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(ke(r))return{scan:!1,artwork:!1,waveforms:!1};const u=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(m=>typeof r[m]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(u==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(u==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(u==="done"){const m=Number(r.waveforms_total||0),F=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(F)||m>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function qe(r,u){return u?"active":r?"ready":"pending"}function Se(r,u,m,F){if(!r)return;const ce=qe(m,F);r.dataset.state=ce,Le(r,!1),u&&Le(u,ce!=="ready")}function ie(r){if(k())return;r&&typeof r=="object"&&(se=r);const u=r&&typeof r=="object"?r:se,m=$e(u),F=u&&typeof u=="object"&&u.phase||"";Se(f,X,m.scan,F==="scanning"),Se(y,Ee,m.artwork,F==="artwork"),Se(_,D,m.waveforms,F==="waveforms"),v(),Ie(u)}function Ie(r){if(k()||!e)return;const u=$e(r);!(r&&r.running)&&u.scan&&(!u.artwork||!u.waveforms)?e.textContent="Resume":e.textContent=we}function oe(r,u=0){if(k()||!p)return;let m="pending",F="FFmpeg",ce=!1;if(r==="ready")m="ready",F="FFmpeg",ce=!0;else if(r==="installing"){const Ve=Math.round((Number(u)||0)*100);m="active",F=Ve>0?`Installing FFmpeg (${Ve}%)...`:"Installing FFmpeg..."}else r==="checking"?(m="active",F="Checking FFmpeg..."):r==="error"&&(m="error",F="FFmpeg install failed");p.dataset.state=m,Le(p,!1),Le(ye,!ce),fe?fe.textContent=F:p.textContent=F,v()}function le(r){k()||!r||typeof r!="object"||(re=r.state,oe(r.state||"missing",r.progress))}function z(){Z!==null&&(V(Z),Z=null)}function pe(){if(Q!==null&&(V(Q),Q=null),ae){const r=ae;ae=null,r()}}function me(r){return new Promise(u=>{ae=u,Q=H(()=>{Q=null,ae=null,u()},r)})}function ne(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function j(r,u){if(!t)return;t.hidden=!1;const m=Math.max(1,Number(u)||1),F=Math.max(0,Math.min(Number(r)||0,m));t.max=m,t.value=F,t.setAttribute("value",String(F))}function ge(){t&&(t.hidden=!0)}function be(){if(k()||E)return;const r=!!$();e.disabled=!r,r?s.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(s.textContent="",delete s.dataset.state):(s.textContent=nt,delete s.dataset.state)}function P(r){k()||(r?(e.disabled=!0,n&&(n.hidden=!1,n.disabled=R)):(e.disabled=!$(),n&&(n.hidden=!0,n.disabled=!1),ge()))}function ue(r){if(k()||!r)return;const u=!!r.running;E=u,typeof r.ffmpeg_ready=="boolean"&&!ee&&oe(r.ffmpeg_ready?"ready":"missing"),ie(r),s.textContent=rt(r),r.phase==="error"?s.dataset.state="error":delete s.dataset.state,u?(P(!0),r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?j(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?j(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?j(r.done,r.total):ne():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?j(r.done,r.total):ne(),Ce()):(z(),P(!1),!$()&&r.phase==="idle"&&be(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&q?.(r))}function Ce(){z(),!k()&&(Z=H(()=>{Z=null,Fe()},W))}async function Fe(){if(k())return;const r=te;try{const u=await b();if(k()||r!==te)return;ue(u)}catch(u){if(k()||r!==te)return;E=!1,z(),ie(null),P(!1),s.textContent=u?.message||"Could not read library preparation status.",s.dataset.state="error"}}async function _e(){if(k()||(be(),E))return;const r=++te;try{const u=await b();if(k()||r!==te||!u)return;u.running?ue(u):(typeof u.ffmpeg_ready=="boolean"&&!["error","installing"].includes(re)&&oe(u.ffmpeg_ready?"ready":"missing"),ie(u),s.textContent=rt(u),u.phase==="error"?s.dataset.state="error":delete s.dataset.state,be())}catch{}}async function Pe(){if(E||k())return;if(!$()){e.disabled=!0,s.textContent=nt,s.dataset.state="error";return}const r=++te,u=()=>k()||r!==te;E=!0,R=!1,ee=!1,z(),P(!0),ne(),delete s.dataset.state,ie(se),oe("checking"),s.textContent="Checking FFmpeg...";try{K=!0;let m=await B();if(u())return;if(K=!1,m&&(le(m),x?.(m)),R){E=!1,P(!1),s.textContent="Library preparation cancelled.";return}if(m?.state!=="ready"){if(ee=!0,m?.state!=="installing"){if(s.textContent="Installing FFmpeg...",oe("installing",0),U=Y(S()),m=await U,U=null,u())return;m&&(le(m),x?.(m))}for(;!k()&&!R&&m?.state==="installing";){const ce=Math.round((Number(m.progress)||0)*100);if(le(m),ce>0?(j(ce,100),s.textContent=`Installing FFmpeg (${ce}%)...`):(ne(),s.textContent="Installing FFmpeg..."),await me(L),k()||R)break;if(m=await B(),u())return;m&&(le(m),x?.(m))}if(u())return;if(ee=!1,R||m?.state==="cancelled"){E=!1,P(!1),s.textContent="Library preparation cancelled.";return}if(m?.state!=="ready"){E=!1,P(!1),le({state:"error"}),s.textContent=m?.error?.message||m?.actionable_reason||"FFmpeg installation failed.",s.dataset.state="error";return}}if(R){E=!1,P(!1),s.textContent="Library preparation cancelled.";return}ne(),s.textContent="Preparing library...",U=C();const F=await U;if(U=null,u())return;ue(F)}catch(m){if(u())return;U=null,(K||ee)&&le({state:"error"}),K=!1,ee=!1,E=!1,z(),ie(null),P(!1),s.textContent=m?.message||"Library preparation could not start.",s.dataset.state="error"}}async function ve(){if(!(!E||k()||R)){te++,R=!0,z(),pe(),n&&(n.disabled=!0),s.textContent="Cancelling...";try{if(K){K=!1,E=!1,oe(re||(se?.ffmpeg_ready?"ready":"pending")),P(!1),s.textContent="Library preparation cancelled.";return}if(U&&await U,U=null,ee){const u=await M();if(!k()&&u&&(le(u),x?.(u)),ee=!1,k())return;E=!1,ie(se),P(!1),s.textContent="Library preparation cancelled.";return}const r=await I();if(k())return;r?.running?Ce():ue(r||{running:!1,phase:"cancelled",message:"Library preparation cancelled."})}catch(r){if(k())return;E=!1,ie(null),P(!1),s.textContent=r?.message||"Could not cancel library preparation.",s.dataset.state="error"}}}function xe(){O=!0,e.removeEventListener?.("click",a),n?.removeEventListener?.("click",l),z(),pe()}Le(A,!0),ie(null);function a(){Pe()}function l(){ve()}return e.addEventListener("click",a),n?.addEventListener("click",l),{start:Pe,cancel:ve,refresh:_e,syncSaveCachesState:be,setFfmpegStatus:le,destroy:xe}}function La(e,n){const t=(Number(e)||0)/1048576,s=(Number(n)||0)/1048576;return s>0?`${t.toFixed(1)} / ${s.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Ea({button:e,status:n,link:t,installButton:s=null,cancelButton:i=null,progress:p=null,check:d,getStatus:o=null,startDownload:h=null,cancelDownload:c=null,flushProfile:g=null,applyUpdate:w=null,pollMs:T=400,setTimer:J=(S,B)=>typeof window<"u"?window.setTimeout(S,B):setTimeout(S,B),clearTimer:A=S=>typeof window<"u"?window.clearTimeout(S):clearTimeout(S),isDisposed:$=()=>!1}){if(!e||!n)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const S=e.textContent;let B=!1,Y=!1,M=!1,b=!1,C=null,I=null,x="",q=!1,W="download";const L=()=>B||$();function H(){I!==null&&(A(I),I=null)}function V(){p&&(p.hidden=!0)}function G(){p&&(p.hidden=!1,p.max=1,p.removeAttribute("value"))}function O(f,y){if(!p)return;const _=Number(y)||0;if(_<=0){G();return}const X=Math.max(0,Math.min(Number(f)||0,_));p.hidden=!1,p.max=_,p.value=X,p.setAttribute("value",String(X))}function E(f){!s||!f||(W="download",s.textContent=`Update to v${f}`,s.hidden=!1,s.disabled=!1)}function K(f){!s||!f||(W="apply",s.textContent=`Restart & install v${f}`,s.hidden=!1,s.disabled=!1)}function ee(){H(),!(L()||typeof o!="function")&&(I=J(()=>{I=null,te()},T))}function R(f){if(L()||!f||typeof f!="object")return;const y=String(f.phase||"idle"),_=String(f.version||x||"");if(_&&(x=_),f.running||y==="checking"||y==="downloading"||y==="verifying"||y==="extracting"){M=!0,e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete n.dataset.state,y==="downloading"?(n.textContent=`${_?`Downloading v${_}`:"Downloading update"} (${La(f.downloaded_bytes,f.total_bytes)})...`,Number(f.total_bytes)>0?O(f.downloaded_bytes,f.total_bytes):G()):y==="verifying"?(n.textContent="Verifying SHA-256 checksum...",G()):y==="extracting"?(n.textContent=_?`Extracting v${_}...`:"Extracting update...",G()):(n.textContent=f.message||"Checking release metadata...",G()),ee();return}if(M=!1,H(),V(),i&&(i.hidden=!0,i.disabled=!1),y==="ready"||f.ready){e.disabled=!1,n.textContent=`${_?`v${_}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,n.dataset.state="ok",K(_||"latest");return}if(y==="applying"){b=!0,e.disabled=!0,s&&(s.disabled=!0),i&&(i.disabled=!0),delete n.dataset.state,n.textContent=_?`Restarting to install v${_}...`:"Restarting to install update...";return}if(y==="cancelled"){e.disabled=!1,delete n.dataset.state,n.textContent=f.message||"Update download cancelled.",x&&q&&E(x);return}y==="error"&&(e.disabled=!1,n.textContent=f.error||f.message||"Automatic update failed.",n.dataset.state="error",x&&q&&E(x))}async function te(){if(!(L()||typeof o!="function"))try{const f=await o();if(L())return;R(f)}catch(f){if(L())return;M=!1,H(),V(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=f?.message||"Could not read update status.",n.dataset.state="error"}}async function U(){if(!(L()||typeof o!="function"))try{const f=await o();if(L()||!f)return;(f.running||f.ready||f.phase==="ready"||f.phase==="applying")&&R(f)}catch{}}async function re(){if(!(L()||Y||M||b||typeof h!="function")){M=!0,H(),e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),G(),delete n.dataset.state,n.textContent=x?`Starting download for v${x}...`:"Starting update download...";try{const f=await h();if(L())return;R(f)}catch(f){if(L())return;M=!1,H(),V(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=f?.message||"Could not start the update download.",n.dataset.state="error",x&&q&&E(x)}}}async function Z(){if(!(L()||!M||b||typeof c!="function")){H(),i&&(i.disabled=!0),n.textContent="Cancelling update...";try{const f=await c();if(L())return;R(f||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(f){if(L())return;M=!1,V(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=f?.message||"Could not cancel the update download.",n.dataset.state="error"}}}async function Q(){if(L()||b||typeof w!="function")return;b=!0,H(),e.disabled=!0,s&&(s.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),V(),delete n.dataset.state;const f=x;n.textContent=f?`Restarting to install v${f}...`:"Restarting to install update...";try{typeof g=="function"&&await Promise.resolve().then(()=>g()).catch(()=>{});const y=await w();if(L())return;y&&R({...y,phase:"applying"})}catch(y){if(L())return;b=!1,e.disabled=!1,s&&(s.disabled=!1),n.textContent=y?.message||"Could not install the update.",n.dataset.state="error"}}function ae(){H(),C?.abort(),C=null}function ye(){B=!0,ae()}async function fe(){if(!(Y||M||b||L())){Y=!0,C=new AbortController,e.disabled=!0,e.textContent="Checking...",n.textContent="Checking GitHub for the latest release...",delete n.dataset.state,t&&(t.hidden=!0),s&&(s.hidden=!0),i&&(i.hidden=!0),V();try{const f=await d({signal:C.signal});if(L()||C?.signal.aborted)return;const y=f?.current_version||gt,_=f?.latest_version||"";if(f?.update_available&&_){x=_,q=f.can_self_update===!0;const X=`Update available: v${_} (you have v${y}).`;n.textContent=!q&&f.update_disabled_reason?`${X} ${f.update_disabled_reason}`:X,n.dataset.state="ok",t&&(t.href=typeof f.release_url=="string"&&f.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?f.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),s&&(q?E(_):s.hidden=!0)}else _?(x="",q=!1,n.textContent=`You are up to date (v${y}).`,n.dataset.state="ok",s&&(s.hidden=!0)):(x="",q=!1,n.textContent=at,n.dataset.state="error")}catch{if(L()||C?.signal.aborted)return;n.textContent=at,n.dataset.state="error"}finally{Y=!1,C=null,L()||(!M&&!b&&(e.disabled=!1),e.textContent=S)}}}return e.addEventListener("click",()=>{fe()}),s?.addEventListener("click",()=>{W==="apply"?Q():re()}),i?.addEventListener("click",()=>{Z()}),{run:fe,refresh:U,download:re,cancelDownload:Z,apply:Q,cancel:ae,destroy:ye}}function $a({button:e,status:n,confirmClear:t,clear:s,onDone:i,isDisposed:p=()=>!1}){const d=e.textContent;let o=!1;async function h(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",n.hidden=!0,n.textContent="";try{await s(),p()||i()}catch{if(p())return;n.textContent=_a,n.dataset.state="error",n.hidden=!1}finally{o=!1,p()||(e.disabled=!1,e.textContent=d)}}}return e.addEventListener("click",()=>{h()}),{run:h}}var qa="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",Pa="The limit is from 2% to 80%.",Ta=5e3,Ma=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function Fa(e,n,{save:t=N,openAbout:s=Aa,setTimer:i=(d,o)=>setTimeout(d,o),clearTimer:p=d=>clearTimeout(d)}={}){const d=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),h=e.querySelector("[data-processor-limit-hint]"),c=e.querySelector("[data-processor-limit-hints]"),g=e.querySelector("[data-processor-limit-note]");let w=null;const T=()=>{w!==null&&p(w),w=null,c?.classList?.remove("is-noting"),g&&(g.textContent="")},J=()=>{g&&(w!==null&&p(w),c?.classList?.add("is-noting"),g.textContent=Pa,w=i(()=>{w=null,T()},Ta))};if(!d||!o)return;let A={processorUse:et(n?.processorUse),processorLimit:Je(n?.processorLimit)};const $=()=>{const S=na(A);d.value=S.level,o.value=String(S.limit),o.disabled=!S.readsUse,h&&(h.textContent=Ma[S.level])};$(),d.addEventListener("change",()=>{A={processorUse:et(d.value),processorLimit:null},T(),t(A),$()}),o.addEventListener("change",()=>{const S=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(S)&&(S<2||S>80)?J():T(),A={...A,processorLimit:Je(o.value)},t({processorLimit:A.processorLimit}),$()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",S=>{S.preventDefault(),s(e)})}function Aa(e){De("about",he().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),Na())}function st(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function Na(){const e=document.getElementById("about-processor-use");if(e){st(e);return}const n=document.getElementById("view-host");if(!n||typeof MutationObserver!="function")return;let t=0;const s=new MutationObserver(()=>{const p=document.getElementById("about-processor-use");p&&(i(),st(p))});function i(){s.disconnect(),clearTimeout(t)}s.observe(n,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function Ba(){const e=document.getElementById("modal-host")||document.body,n=e.querySelector?.("[data-settings-modal]");if(n){n.querySelector?.('[data-act="close"]')?.focus();return}const t=Ca();e.appendChild(t),t._activate?.()}export{_a as CLEAR_CACHE_FAILED,nt as PRECACHE_CACHE_DISABLED_NOTE,Va as PRECACHE_POLL_MS,Ma as PROCESSOR_LIMIT_HINTS,Ta as PROCESSOR_LIMIT_NOTE_MS,Pa as PROCESSOR_LIMIT_RANGE_TEXT,qa as PROCESSOR_USE_HINT,at as UPDATE_CHECK_FAILED,$a as bindClearCache,xa as bindLibraryPrecache,Fa as bindProcessorUse,Ea as bindUpdateCheck,rt as formatPrecacheStatus,Aa as openProcessorAbout,Ba as openSettings};
