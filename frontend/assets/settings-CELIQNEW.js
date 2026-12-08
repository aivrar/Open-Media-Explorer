import{Aa as Re,Bn as Ne,Eo as ft,Gn as ht,H as gt,Hi as mt,Ja as bt,L as U,La as vt,O as yt,Qi as wt,To as St,U as kt,Un as Ct,W as $e,Wi as _t,Wn as xt,Yi as tt,_ as fe,_i as Lt,b as Et,c as $t,di as Tt,eo as Te,m as qt,n as Pt,no as Mt,oa as Ft,pa as At,r as Nt,ro as at,s as It,t as Rt,to as Ut,tr as Ot,vi as Dt,wa as nt,zn as zt}from"./state-RtEtNak4.js";import{n as ze}from"./sources-vefHEXjW.js";import{I as je,S as jt,_ as Bt,b as st,d as Be,f as Me,g as Ht,h as rt,i as Vt,jt as Wt,m as it,p as He,v as Gt,x as Ue,y as Kt}from"./index-C7WwZJRn.js";import{r as J}from"./capture-client-CrJE-g6o.js";import{$t as Yt,an as Qt,xn as Zt}from"./visualizer-settings-CCzcdaQu.js";import{n as Ve}from"./tuner-background-DAnFWA5I.js";import{C as We,b as Ge,y as Ke}from"./stream-quality-BCS7UeAR.js";import{d as Ye,f as Qe,n as Xt,p as Jt,r as ea}from"./processor-budget-CxltLoGI.js";async function ot(e,{ensurePlaylists:n=!1}={}){return n&&await Re(e),!fe().favorites.length&&!nt().length?{}:(Ft().loaded||await tt({request:e}),wt())}async function ta(e,n=J){const t=e.include_images!==!1&&await ot(n,{ensurePlaylists:e.playlist_ids?.length!==0});return n("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function aa(e){const n=new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:n.endsWith(".m3u8")?"hls":n.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(e.type)?"live":"on-demand",_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function Ze(e){if(!e.ok)throw new Error(e.error);return e}function na(e,n){const t=new Set(fe().favorites.map(l=>l.id)),r=[],i=[],u=[];for(const l of e.favorites){const h=l.destination_id;if(!h)throw new Error("The pack is missing a destination favorite ID.");t.has(h)||(r.push(aa({...l,id:h})),t.add(h)),i.push([h,l.categories]),u.push([h,e.favorite_names?.[l.id]||l.custom_name])}const p=It(r,{allOrNothing:!0});if(p.failed||p.leftOut||p.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");n.favorites=p.added,n.favorites_skipped=e.favorites.length-p.added;const o=new Set(e.categories);for(const[,l]of i)for(const h of l)o.add(h);const f=Ze(Wt(o,i));n.categories=f.added,n.categories_skipped=f.skipped,n.names_skipped=Ze(jt(u)).skipped}async function sa(e,n=J){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!qt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,r]=await Promise.all([Vt(e),ot(n)]),{names:i}=At(),u=fe().favorites.filter(l=>!Et(l)).map(l=>({id:l.id,title:l.title,stream_url:l.stream_url,effective_main:bt(l).main,custom_name:i.get(l.id)||l.custom_name||""}));let p,o;const f=[];try{p=await n("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:u,picture_keys:r,favorite_room:Math.max(0,Rt-u.length)}}),o={...p.summary,favorites:0,categories:0},na(p,o)}catch(l){f.push(l?.message||"Media pack import failed.")}finally{const[l,h]=await Promise.allSettled([Re(n,{refresh:!0}),tt({request:n,afterCurrent:!0})]);l.status==="rejected"&&f.push("Could not refresh playlists."),h.status==="rejected"?f.push("Could not refresh station images."):h.value?.problem&&f.push("Could not refresh station images: "+h.value.problem),o&&Mt()}if(f.length){const l=o?dt({...p,summary:o}).replace(/\.?$/,". "):"";throw new Error(l+f.join(" "))}return{...p,summary:o}}var ke=["other reason","other reasons"],ra=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,n])=>e.map(t=>[t,n]))),Ce=(e,[n,t])=>e+" "+(e===1?n:t);function ia(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const n=new Map;for(const[p,o]of Object.entries(e)){const f=Number(o);if(!Number.isInteger(f)||f<=0)continue;const l=ra.get(p)??ke;n.set(l,(n.get(l)||0)+f)}const t=[...n].sort((p,o)=>(p[0]===ke)-(o[0]===ke)||o[1]-p[1]),r=t.slice(0,2).filter(([p])=>p!==ke),i=t.reduce((p,[,o])=>p+o,0)-r.reduce((p,[,o])=>p+o,0),u=r.map(([p,o])=>Ce(o,p));return i&&u.push(Ce(i,ke)),u.length?" ("+u.join(", ")+")":""}function lt({omitted_urls:e,omitted_streams:n,promoted_backups:t,skipped_images:r,local_favorites:i,withheld_reasons:u,skipped_unsupported_favorites:p,withheld_images:o,omitted_logos:f}){const l=[];return i&&l.push(i+" local-file "+(i===1?"favorite":"favorites")+" left out"),p>0&&l.push(Ce(p,["unsupported favorite","unsupported favorites"])+" left out"),r&&l.push(r+" skipped "+(r===1?"image":"images")),o>0&&l.push(Ce(o,["withheld image","withheld images"])),f>0&&l.push(Ce(f,["omitted logo","omitted logos"])),e&&l.push(e+" withheld "+(e===1?"address":"addresses")+ia(u)),n&&l.push(n+" omitted "+(n===1?"entry":"entries")),t&&l.push(t+" promoted "+(t===1?"backup":"backups")),l.length?" "+l.join(", ")+".":""}function oa(e){if(!e)return"";const n=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"image","images"]].filter(([t])=>t>0).map(([t,r,i])=>t+" "+(t===1?r:i));return n.length?" Included "+n.join(", ")+".":""}function dt({name:e,summary:n,...t}){const r=[[n.playlists,"playlist","playlists"],[n.favorites,"favorite","favorites"],[n.categories,"category","categories"],[n.images,"image","images"]].map(([p,o,f])=>"+"+p+" "+(p===1?o:f)).join(", "),i=(n.playlists_skipped||0)+(n.favorites_skipped||0),u=[];return n.categories_skipped&&u.push(n.categories_skipped+(n.categories_skipped===1?" category":" categories")+" skipped at the limit"),n.names_skipped&&u.push(n.names_skipped+(n.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+r+(i?" ("+i+" duplicate"+(i===1?"":"s")+" skipped)":"")+(u.length?" ("+u.join(", ")+")":"")+lt(t)}function la(e,{list:n=Re,flush:t=Te,create:r=ta,importFile:i=sa,openFolder:u=Ue}={}){const p=e.querySelector("[data-media-packs]"),o=p.querySelector("dialog"),f=o.querySelector("form"),l=p.querySelector('[role="status"]'),h=p.querySelector("[data-pack-folder]"),g=p.querySelector('input[type="file"]'),T=p.querySelector("[data-pack-export]"),Q=p.querySelector("[data-pack-import]"),N=f.querySelector(".pack-dialog-error"),R=f.querySelector('[type="submit"]'),k=o.querySelector("[data-pack-cancel]"),B=R.textContent;function V(m,C){l.dataset.state="error",l.textContent=m,o.open?(N.textContent=m,N.hidden=!1,C?C.focus():N.scrollIntoView?.({block:"nearest"})):l.scrollIntoView?.({block:"nearest"})}async function F(m){if(!T.disabled){T.disabled=Q.disabled=!0,h.hidden=!0,delete l.dataset.state,N.hidden=!0;try{await m()}catch(C){V(C?.message||"Media pack operation failed.")}finally{T.disabled=Q.disabled=!1}}}T.addEventListener("click",()=>F(async()=>{l.textContent="Loading playlists...";const m=await n();if(!p.isConnected)return;const C=f.querySelector("[data-pack-playlists]");C.replaceChildren(),C.parentElement.hidden=!m.length;for(const O of m){const q=document.createElement("label"),P=document.createElement("input");P.type="checkbox",P.name="playlist",P.value=O.id,P.checked=!0,q.append(P,document.createTextNode(O.name)),C.append(q)}f.elements.packName.value.trim()||(f.elements.packName.value=m.length===1&&m[0].name?.trim()||"My Media Pack"),l.textContent="",o.showModal(),f.elements.packName.focus()})),o.addEventListener("close",()=>(h.hidden?T:h).focus()),o.addEventListener("cancel",m=>{R.disabled&&m.preventDefault()}),k.addEventListener("click",()=>{k.disabled||o.close()}),f.addEventListener("submit",m=>{if(m.preventDefault(),R.disabled||!o.open)return;const C=new FormData(f),O=String(C.get("packName")||"").trim();if(!O)return V("Enter a pack name.",f.elements.packName);const q=C.getAll("type");if(!q.length)return V("Choose at least one media type.",f.querySelector('[name="type"]'));F(async()=>{k.disabled=R.disabled=!0,R.textContent=l.textContent="Exporting media pack...";try{const P=await t();if(!P?.saved)throw new Error(P?.error?.message||"Could not save your latest profile before exporting.");const z=await r({name:O,description:C.get("description"),media_types:q,playlist_ids:C.getAll("playlist"),include_favorites:C.has("favorites"),include_images:C.has("images")});if(!z?.filename||!z.path)throw new Error("The app did not confirm where the pack was saved.");l.textContent="Saved "+z.filename+" in app downloads ("+z.path+")."+oa(z.summary)+lt(z),h.hidden=!1,o.close(),l.scrollIntoView?.({block:"nearest"})}finally{k.disabled=R.disabled=!1,R.textContent=B}})}),Q.addEventListener("click",()=>g.click()),g.addEventListener("change",()=>{const m=g.files[0];g.value="",m&&F(async()=>{l.textContent="Importing media pack...",l.textContent=dt(await i(m))})}),h.addEventListener("click",async()=>{try{await u()}catch(m){V(m?.message||"Could not open the downloads folder.")}})}var da="/api/v1/backup/create",ca="Back up my data",pa="Creating backup…",ua="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",fa="Backup failed: the backup could not be created.";function ct(e={}){return J(da,{...e,method:"POST",body:{}})}function Fe(e){const n=Number(e);return Number.isInteger(n)&&n>0?n:0}function Ae(e,n,t){return`${e} ${e===1?n:t}`}function ha(e){const n=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let r=`Backup saved: ${n} (${Ae(Fe(t.favorites),"favorite","favorites")}, ${Ae(Fe(t.playlists),"playlist","playlists")})`;const i=Fe(t.favorites_skipped);return i&&(r+=`. ${Ae(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),r}var Ie=class extends Error{constructor(e){super(ua),this.name="BackupFlushError",this.cause=e}};async function ga({flush:e=Te,create:n=ct,suspend:t=at}={}){const r=t();try{let i;try{i=await e()}catch(u){throw new Ie(u)}if(i?.saved!==!0)throw new Ie(null);return await n()}finally{r()}}function ma(e){if(e instanceof Ie)return e.message;const n=typeof e?.message=="string"?e.message.trim():"";return n?`Backup failed: ${n}`:fa}function ba({button:e,status:n,openButton:t,flush:r=Te,create:i=ct,openFolder:u=Ue,isDisposed:p=()=>!1}){let o=!1;t.hidden=!0;function f(g,T){n.textContent=g,n.dataset.state=T}async function l(){if(!o){o=!0,e.disabled=!0,e.textContent=pa,t.hidden=!0,f("","checking");try{const g=await ga({flush:r,create:i});if(p())return;f(ha(g),"ready"),t.hidden=!1}catch(g){if(p())return;f(ma(g),"error")}finally{o=!1,p()||(e.disabled=!1,e.textContent=ca)}}}async function h(){t.disabled=!0;try{await u()}catch(g){if(p())return;f(`The folder could not be opened: ${typeof g?.message=="string"&&g.message.trim()?g.message.trim():"it is not available."}`,"error")}finally{p()||(t.disabled=!1)}}return e.addEventListener("click",()=>{l()}),t.addEventListener("click",()=>{h()}),{backUp:l,open:h}}var va={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},pt="0.2.37";function ya(){const e=fe(),n=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${Ot.map(({id:a,label:d})=>`<option value="${a}">${d}</option>`).join("")}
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
              ${Pt.map(a=>`<option value="${a}">${Nt[a]}</option>`).join("")}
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
              ${Ct.map(a=>`<option value="${a}">${xt[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${Ve.label}</label>
              <span class="description">${Ve.description}</span>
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
            ${Object.entries(zt).map(([a,d])=>`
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
              ${Object.entries(Tt).map(([a,d])=>`<option value="${a}">${d}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,d)=>{const y=-12+d;return`<option value="${y}">${y>0?"+":""}${y} dB</option>`}).join("")}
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
                  ${Ke.map(a=>`<li><strong>${Ge[a]}</strong>: ${va[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Ke.map(a=>`<option value="${a}">${Ge[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${La}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${ea.map(a=>`<option value="${a}">${Xt[a]}</option>`).join("")}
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
              Managed install: <strong>${He}</strong> from
              <a href="https://github.com/${Me}" target="_blank" rel="noreferrer">${Me}</a>
              (${Be}). This GPL build is downloaded only after confirmation, verified against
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
          ${ze.map(a=>`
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
                <span class="precache-badge" data-precache-done-scan data-state="ready" hidden>
                  <svg class="precache-check-icon" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span>Folders scanned</span>
                </span>
                <span class="precache-badge" data-precache-done-artwork data-state="ready" hidden>
                  <svg class="precache-check-icon" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span>Artwork cached</span>
                </span>
                <span class="precache-badge" data-precache-done-waveforms data-state="ready" hidden>
                  <svg class="precache-check-icon" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span>Waveforms built</span>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${pt} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${ze.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const r=t.querySelector('select[data-field="theme"]');r.value=e.settings.theme,r.addEventListener("change",()=>U({theme:r.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>U({defaultMode:i.value}));const u=t.querySelector('select[data-field="libraryCardSize"]');u.value=yt(e.settings.libraryCardSize),u.addEventListener("change",()=>U({libraryCardSize:u.value}));const p=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');p.checked=e.settings.hideFavoriteMoveButtons===!0,p.addEventListener("change",()=>U({hideFavoriteMoveButtons:p.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=ht(e.settings.tunerCardSize),o.addEventListener("change",()=>U({tunerCardSize:o.value}));const f=t.querySelectorAll("input[data-show-tab]"),l=t.querySelector('[data-act="processor-about"]');function h(a){for(const d of f)d.checked=Ne(d.dataset.showTab,a);l.hidden=!Ne("about",a)}h(e.settings);for(const a of f)a.disabled||a.addEventListener("change",()=>U({tabsShown:{...fe().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const g=$e("settings-change",h),T=t.querySelector('input[data-field="tunerVisualizerBackground"]');let Q=null;T&&(T.checked=e.settings.tunerVisualizerBackground===!0,T.addEventListener("change",()=>U({tunerVisualizerBackground:T.checked})),Q=$e("settings-change",a=>{T.checked=a.tunerVisualizerBackground===!0}));const N=t.querySelector('input[data-field="soundMeter"]');N.checked=e.settings.soundMeter!==!1,N.addEventListener("change",()=>U({soundMeter:N.checked}));const R=t.querySelector('select[data-field="bestStreamMode"]');R.value=We(e.settings),R.addEventListener("change",()=>U({bestStreamMode:We({bestStreamMode:R.value})}));const k=t.querySelector('[data-field="volumeLevelling"]'),B=t.querySelector('[data-field="levellingPreamp"]'),V=t.querySelector("[data-levelling-preamp]"),F=t.querySelector("#night-mode"),m=t.querySelector("#night-schedule"),C=t.querySelector("#night-start"),O=t.querySelector("#night-end");F.addEventListener("change",()=>U(ft(fe().settings,F.checked))),m.addEventListener("change",()=>U({loudnessScheduleEnabled:m.checked,loudnessOverrideUntil:0}));for(const[a,d]of[[C,"loudnessScheduleStart"],[O,"loudnessScheduleEnd"]])a.addEventListener("change",()=>U({[d]:a.value,loudnessOverrideUntil:0}));const q=$e("loudness-change",a=>{F.checked=a});function P(a){F.checked=St(a).enabled,m.checked=a.loudnessScheduleEnabled,C.value=a.loudnessScheduleStart,O.value=a.loudnessScheduleEnd,C.disabled=O.disabled=!m.checked,k.value=Lt(a),B.value=String(Dt(a)),V.hidden=k.value==="off"}P(e.settings);const z=$e("settings-change",P);k.addEventListener("change",()=>U({volumeLevelling:k.value})),B.addEventListener("change",()=>U({levellingPreamp:Number(B.value)})),qa(t,e.settings);const $=t.querySelector('input[data-field="showTechnicalDetails"]');$.checked=e.settings.showTechnicalDetails===!0,$.addEventListener("change",()=>U({showTechnicalDetails:$.checked}));const A=t.querySelector('input[data-field="showExplicitContent"]');A.checked=e.settings.showExplicitContent===!0,A.addEventListener("change",()=>gt(A.checked));const _=t.querySelector('input[data-field="recordingEnabled"]');_.checked=e.settings.recordingEnabled!==!1;const I=t.querySelector('select[data-field="recordingQuality"]');I.value=e.settings.recordingQuality,I.disabled=!_.checked,_.addEventListener("change",()=>{I.disabled=!_.checked,U({recordingEnabled:_.checked})}),I.addEventListener("change",()=>U({recordingQuality:I.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>kt(a.dataset.source,a.checked));const j=t.querySelector("[data-ffmpeg-destination]"),ee=t.querySelector("[data-ffmpeg-summary]"),W=t.querySelector("[data-ffmpeg-state]"),re=t.querySelector("[data-ffmpeg-detail]"),G=t.querySelector("[data-ffmpeg-progress]"),ve=t.querySelector("[data-ffmpeg-progress-bar]"),ie=t.querySelector('[data-act="ffmpeg-install"]'),te=t.querySelector('[data-act="ffmpeg-repair"]'),ae=t.querySelector('[data-act="ffmpeg-cancel"]'),ne=t.querySelector('[data-act="ffmpeg-remove"]'),v=t.querySelector("[data-ffmpeg-destination-note]"),de=t.querySelector("[data-runtime-portable]"),he=t.querySelector("[data-runtime-downloads]"),c=t.querySelector("[data-runtime-tools]"),b=t.querySelector("[data-runtime-writable]"),S=t.querySelector('[data-act="open-downloads"]'),E=t.querySelector("#settings-server-port"),X=t.querySelector('[data-act="save-server-port"]'),D=t.querySelector("[data-server-port-status]");let be=0,K=null,Y=null,w=!1;function oe(){return j.value}function H(a){const d=oe()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${He} from ${Me}?

Download size: ${Be}.
Destination: ${d}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function ce(a){if(w)return;K=a;const d=a.state==="installing",y=a.state.charAt(0).toUpperCase()+a.state.slice(1);W.textContent!==y&&(W.textContent=y),W.dataset.state=a.state,ee.textContent=a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.actionable_reason||a.error?.message||"A capable FFmpeg toolchain is not available.",re.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),G.hidden=!d,ve.style.width=`${Math.round((a.progress||0)*100)}%`,ie.disabled=d,j.disabled=d,te.hidden=d||!["error","cancelled"].includes(a.state),ae.hidden=!d,ne.hidden=!(a.managed&&["portable","LocalAppData"].includes(a.source))||d,Y?.setFfmpegStatus(a),d&&qe()}function ye(a){w||(W.textContent="Unavailable",W.dataset.state="error",ee.textContent=a?.message||"FFmpeg status could not be checked.")}async function _e(){window.clearTimeout(be);try{const a=await rt();w||ce(a)}catch(a){w||ye(a)}}function qe(){window.clearTimeout(be),w||(be=window.setTimeout(_e,750))}async function ge(a){for(const d of[ie,te,ae,ne])d.disabled=!0;try{const d=await a();w||ce(d)}catch(d){w||ye(d)}finally{if(w)return;const d=K?.state==="installing";ie.disabled=d,j.disabled=d,te.disabled=!1,ae.disabled=!1,ne.disabled=!1}}ie.addEventListener("click",()=>{confirm(H("Install"))&&ge(()=>st(oe()))}),te.addEventListener("click",()=>{confirm(H("Repair"))&&ge(()=>Gt(oe()))}),ae.addEventListener("click",()=>ge(()=>it())),ne.addEventListener("click",()=>{const a=K?.source;["portable","LocalAppData"].includes(a)&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(j.value=a,ge(()=>Bt(a)))}),X.addEventListener("click",async()=>{const a=Number(E.value);if(!Number.isInteger(a)||a<1024||a>65535){D.textContent="Enter a whole port number from 1024 through 65535.",D.dataset.state="error",E.focus();return}X.disabled=!0,D.textContent="Saving your profile and local server port…",D.dataset.state="checking";const d=at();try{await Ut();const y=await Kt(a),ue=Number(y?.next_launch_port);E.value=Number.isInteger(ue)?String(ue):String(a),D.textContent=`Saved port ${E.value}. Restart World Media to use it.`,D.dataset.state="ready"}catch(y){D.textContent=y?.message||"Local server port could not be saved.",D.dataset.state="error"}finally{d(),w||(X.disabled=!1)}}),Ht().then(a=>{if(w)return;de.textContent=a.portable_root,he.textContent=a.downloads_root,c.textContent=a.tools_root,b.textContent=a.portable_writable?"Portable writable":"Portable read-only",b.dataset.state=a.portable_writable?"ready":"error";const d=Number.isInteger(a.server_port)?a.server_port:null,y=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;y&&(E.value=String(y)),d&&y?(D.textContent=d===y?`Using local port ${d}.`:`Using local port ${d}; port ${y} is saved for next launch.`,D.dataset.state="ready"):(D.textContent="Local server port unavailable.",D.dataset.state="error"),a.portable_writable?v.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(j.value="LocalAppData",v.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{w||(de.textContent="Unavailable",he.textContent="Unavailable",c.textContent="Unavailable",b.textContent="Runtime status unavailable",b.dataset.state="error",v.textContent="Choose a destination; writability is verified before download.",D.textContent="Local server port unavailable.",D.dataset.state="error")}),S.addEventListener("click",async()=>{S.disabled=!0;try{if(await Ue(),w)return;b.textContent="Downloads folder opened",b.dataset.state="ready"}catch(a){if(w)return;b.textContent=a?.message||"Downloads folder could not be opened",b.dataset.state="error"}finally{w||(S.disabled=!1)}}),la(t),ba({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>w}),_t({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>vt()?[...fe().favorites,...nt()].map(a=>a?.title):null,isDisposed:()=>w}),_e();const we=_a({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>J("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>J("/api/v1/updates/status",{method:"GET"}),startDownload:()=>J("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>J("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Te,applyUpdate:()=>J("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>w});we.refresh(),xa({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:$t,onDone:()=>Le(),isDisposed:()=>w});const se=t.querySelector("[data-cache-save]"),s=t.querySelector("[data-cache-refresh]"),x=t.querySelector("[data-cache-age]"),M=t.querySelector("[data-cache-size]"),L=t.querySelector("[data-cache-status]"),Z=t.querySelector('[data-act="purge-cache"]'),pe=[se,s,x,M].filter(Boolean);for(const a of pe)a.disabled=!0;let le=0;const Se=a=>{const d=Number(a)||0;return d<1024?`${d} B`:d<1048576?`${(d/1024).toFixed(1)} KB`:`${(d/1048576).toFixed(1)} MB`},Pe=(a,d="")=>{if(w||!a)return;const y=a.policy||{};se&&typeof y.save_caches=="boolean"&&(se.checked=y.save_caches),s&&y.catalog_refresh_hours!=null&&(s.value=String(y.catalog_refresh_hours)),s&&typeof y.save_caches=="boolean"&&(s.disabled=!y.save_caches),x&&y.max_age_days!=null&&(x.value=String(y.max_age_days)),M&&y.max_size_mb!=null&&(M.value=String(y.max_size_mb));const ue=`${Se(a.total_bytes)} cached (App & artwork: ${Se(a.app_cache_bytes)} · Browser: ${Se(a.browser_cache_bytes)}).`;L&&(L.textContent=d?`${d} ${ue}`:ue),Y.syncSaveCachesState()},Oe=async()=>{const a=++le;try{const d=await J("/api/v1/cache/status");if(w||a!==le)return;for(const y of pe)y.disabled=!1;Pe(d)}catch{!w&&a===le&&L&&(L.textContent="Cache status unavailable.")}},xe=async()=>{const a=++le;try{const d=await J("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!se?.checked,catalog_refresh_hours:Number(s?.value??6),max_age_days:Number(x?.value||0),max_size_mb:Number(M?.value||0)}});if(w||a!==le)return;se?.checked||je();const y=d?.removed_files>0?`Pruned ${d.removed_files} files (${Se(d.freed_bytes)}).`:"Policy saved.";Pe(d?.stats,y)}catch{!w&&a===le&&L&&(L.textContent="Could not update cache settings.")}};se?.addEventListener("change",xe),s?.addEventListener("change",xe),x?.addEventListener("change",xe),M?.addEventListener("change",xe),Z?.addEventListener("click",async()=>{if(!Z||Z.disabled)return;const a=++le;Z.disabled=!0,L&&(L.textContent="Purging disposable cache...");try{const d=await J("/api/v1/cache/purge",{method:"POST",body:{}});if(w||a!==le)return;je(),Pe(d?.stats,`Purged ${d?.removed_files||0} files (${Se(d?.freed_bytes||0)}).`)}catch{!w&&a===le&&L&&(L.textContent="Could not purge disposable cache.")}finally{w||(Z.disabled=!1)}}),Y=ka({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>se?!!se.checked:!0,getDestination:()=>oe(),onFfmpegStatus:a=>{!w&&a&&ce(a)},onFinished:()=>{w||Oe()},isDisposed:()=>w}),K&&Y.setFfmpegStatus(K),Oe(),Y.refresh();const De=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),Le();return}if(a.key!=="Tab")return;const d=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(ut=>ut.getClientRects().length>0);if(!d.length)return;const y=d[0],ue=d[d.length-1];a.shiftKey&&document.activeElement===y?(a.preventDefault(),ue.focus()):!a.shiftKey&&document.activeElement===ue&&(a.preventDefault(),y.focus())};function Le(){if(w)return;w=!0,we.destroy(),Y.destroy(),window.clearTimeout(be),Q?.(),g(),z(),q();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",De),n?.focus&&n.focus()}t.querySelector('[data-act="close"]').addEventListener("click",Le);let Ee=!1;return t.addEventListener("pointerdown",a=>{Ee=a.target!==t}),t.addEventListener("mousedown",a=>{Ee=a.target!==t}),t.addEventListener("click",a=>{const d=Ee;Ee=!1,a.target===t&&!d&&Le()}),document.addEventListener("keydown",De),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var wa="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Xe="Could not check for updates right now. Try again later.",Je='Enable "Save caches on disk" above before preparing your library.',za=750;function Sa(e){if(!e||typeof e!="object")return"";const n=e.phase||"idle";if(n==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),r=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),u=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",p=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),f=Math.max(0,Number(e.scan_files_to_read||0));if(p==="reading"&&f>0)return r>1?`Reading tags (${o.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files across ${r.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files)...`;const l=i===1?"item":"items";if(r>1){if(u&&t<r){const g=t+1;return i>0?`Scanning folder ${g.toLocaleString("en-US")} of ${r.toLocaleString("en-US")} (${u}) - ${i.toLocaleString("en-US")} ${l} found...`:`Scanning folder ${g.toLocaleString("en-US")} of ${r.toLocaleString("en-US")} (${u})...`}const h=Math.min(t,r);return i>0?`Scanning local folders (${h.toLocaleString("en-US")} / ${r.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${l})...`:`Scanning local folders (${h.toLocaleString("en-US")} / ${r.toLocaleString("en-US")} folders)...`}if(r===1){if(u)return i>0?`Scanning local folders (${u}, ${i.toLocaleString("en-US")} ${l} found)...`:`Scanning local folders (${u})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${l} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${l} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(n==="artwork"){const t=Number(e.art_total||0),r=Number(e.art_done||0);return t>0?`Caching artwork (${r.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(n==="waveforms"){const t=Number(e.waveforms_total||0),r=Number(e.waveforms_done||0);return t>0?`Building waveforms (${r.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(n==="done"){if(Number(e.art_total||0)+Number(e.waveforms_total||0)===0&&e.message)return e.message;const t=Number(e.art_cached||0),r=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),u=t===1?"thumbnail":"thumbnails",p=r===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${u} and ${r.toLocaleString("en-US")} ${p}`;if(i>0&&(o+=` (${i.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return n==="cancelled"?e.message||"Library preparation cancelled.":n==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function me(e,n){if(!e)return;const t=!!n;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function ka({startButton:e,cancelButton:n,progress:t,statusEl:r,metaEl:i=null,ffmpegBadge:u=null,ffmpegCheckEl:p=null,ffmpegLabelEl:o=null,doneScanBadge:f=null,doneArtworkBadge:l=null,doneWaveformsBadge:h=null,stepEl:g=null,isSaveCachesEnabled:T=()=>!0,getDestination:Q=()=>"portable",getFfmpegStatus:N=rt,startFfmpegInstall:R=st,cancelFfmpegInstall:k=it,getPrecacheStatus:B=Qt,startPrecache:V=Zt,cancelPrecache:F=Yt,onFfmpegStatus:m=null,onFinished:C=null,pollMs:O=750,ffmpegPollMs:q=750,setTimer:P=(A,_)=>typeof window<"u"?window.setTimeout(A,_):setTimeout(A,_),clearTimer:z=A=>typeof window<"u"?window.clearTimeout(A):clearTimeout(A),isDisposed:$=()=>!1}={}){if(!e||!r)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},destroy:()=>{}};let A=!1,_=!1,I=!1,j=!1,ee=!1,W=null,re=null,G=null;const ve=p||u?.querySelector?.("[data-precache-ffmpeg-check]")||null,ie=o||u?.querySelector?.("[data-precache-ffmpeg-label]")||null,te=f||i?.querySelector?.("[data-precache-done-scan]")||null,ae=l||i?.querySelector?.("[data-precache-done-artwork]")||null,ne=h||i?.querySelector?.("[data-precache-done-waveforms]")||null,v=()=>A||$();function de(){i&&me(i,![u,te,ae,ne,g].some(s=>!!(s&&!s.hidden)))}function he(s){if(!s||typeof s!="object")return{scan:!1,artwork:!1,waveforms:!1};const x=s.phase||"idle";if(x==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(x==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(x==="done"){const M=Number(s.art_total||0),L=Number(s.waveforms_total||0),Z=Number(s.scan_folders_total||0),pe=typeof s.message=="string"?s.message:"";return M===0&&L===0&&Z===0&&/no saved local folders/i.test(pe)?{scan:!1,artwork:!1,waveforms:!1}:{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(pe)||L>0&&s.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function c(s){if(v())return;const x=he(s),M=[[te,x.scan],[ae,x.artwork],[ne,x.waveforms]];for(const[L,Z]of M)L&&(Z?(L.dataset.state="ready",me(L,!1)):(delete L.dataset.state,me(L,!0)));de()}function b(s,x=0){if(v()||!u)return;let M="missing",L="FFmpeg not installed",Z=!1;if(s==="ready")M="ready",L="FFmpeg installed",Z=!0;else if(s==="installing"){const pe=Math.round((Number(x)||0)*100);M="installing",L=pe>0?`Installing FFmpeg (${pe}%)...`:"Installing FFmpeg..."}else s==="checking"?(M="checking",L="Checking FFmpeg..."):s==="error"&&(M="error",L="FFmpeg install failed");ee=!0,u.dataset.state=M,me(u,!1),me(ve,!Z),ie?ie.textContent=L:u.textContent=L,de()}function S(s){v()||!s||typeof s!="object"||b(s.state||"missing",s.progress)}function E(s){v()||!g||(s?(g.textContent=s,me(g,!1)):(g.textContent="",me(g,!0)),de())}function X(){W!==null&&(z(W),W=null)}function D(){if(re!==null&&(z(re),re=null),G){const s=G;G=null,s()}}function be(s){return new Promise(x=>{G=x,re=P(()=>{re=null,G=null,x()},s)})}function K(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function Y(s,x){if(!t)return;t.hidden=!1;const M=Math.max(1,Number(x)||1),L=Math.max(0,Math.min(Number(s)||0,M));t.max=M,t.value=L,t.setAttribute("value",String(L))}function w(){t&&(t.hidden=!0)}function oe(){if(v()||_)return;const s=!!T();e.disabled=!s,s?r.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(r.textContent="",delete r.dataset.state):(r.textContent=Je,delete r.dataset.state)}function H(s){v()||(s?(e.disabled=!0,n&&(n.hidden=!1,n.disabled=!1)):(e.disabled=!T(),n&&(n.hidden=!0,n.disabled=!1),w()))}function ce(s){if(v()||!s)return;const x=!!s.running;_=x,typeof s.ffmpeg_ready=="boolean"&&!I&&b(s.ffmpeg_ready?"ready":"missing"),c(s),r.textContent=Sa(s),s.phase==="error"?r.dataset.state="error":delete r.dataset.state,x?(H(!0),s.phase==="scanning"?(E(s.scan_phase==="reading"?"Step 1/3: Reading tags":"Step 1/3: Scanning"),s.scan_phase==="reading"&&Number(s.scan_files_to_read)>0?Y(s.scan_files_read,s.scan_files_to_read):Number(s.scan_folders_total)>0&&Number(s.scan_folders_done)>0?Y(s.scan_folders_done,s.scan_folders_total):Number(s.total)>0&&Number(s.done)>0?Y(s.done,s.total):K()):s.phase==="artwork"?(E("Step 2/3: Artwork"),Number(s.total)>0?Y(s.done,s.total):K()):s.phase==="waveforms"?(E("Step 3/3: Waveforms"),Number(s.total)>0?Y(s.done,s.total):K()):(E(""),K()),ye()):(X(),E(""),H(!1),!T()&&s.phase==="idle"&&oe(),(s.phase==="done"||s.phase==="cancelled"||s.phase==="error")&&C?.(s))}function ye(){X(),!v()&&(W=P(()=>{W=null,_e()},O))}async function _e(){if(!v())try{const s=await B();if(v())return;ce(s)}catch(s){if(v())return;_=!1,X(),c(null),E(""),H(!1),r.textContent=s?.message||"Could not read library preparation status.",r.dataset.state="error"}}async function qe(){if(!v()){oe();try{const s=await B();if(v()||!s)return;s.running?ce(s):(typeof s.ffmpeg_ready=="boolean"&&!ee&&b(s.ffmpeg_ready?"ready":"missing"),c(s.phase==="done"?s:null),oe())}catch{}}}async function ge(){if(!(_||v())){if(!T()){e.disabled=!0,r.textContent=Je,r.dataset.state="error";return}_=!0,j=!1,I=!1,X(),H(!0),K(),delete r.dataset.state,c(null),b("checking"),E("Checking FFmpeg"),r.textContent="Checking FFmpeg...";try{let s=await N();if(v())return;if(s&&(S(s),m?.(s)),j){_=!1,E(""),H(!1),r.textContent="Library preparation cancelled.";return}if(s?.state!=="ready"){if(I=!0,E("Installing FFmpeg"),s?.state!=="installing"){if(r.textContent="Installing FFmpeg...",b("installing",0),s=await R(Q()),v())return;s&&(S(s),m?.(s))}for(;!v()&&!j&&s?.state==="installing";){const M=Math.round((Number(s.progress)||0)*100);if(S(s),M>0?(Y(M,100),r.textContent=`Installing FFmpeg (${M}%)...`):(K(),r.textContent="Installing FFmpeg..."),await be(q),v()||j)break;if(s=await N(),v())return;s&&(S(s),m?.(s))}if(I=!1,v())return;if(j||s?.state==="cancelled"){_=!1,E(""),H(!1),r.textContent="Library preparation cancelled.";return}if(s?.state!=="ready"){_=!1,E(""),H(!1),r.textContent=s?.error?.message||s?.actionable_reason||"FFmpeg installation failed.",r.dataset.state="error";return}}if(j){_=!1,E(""),H(!1),r.textContent="Library preparation cancelled.";return}K(),E("Step 1/3: Scanning"),r.textContent="Scanning local folders...";const x=await V();if(v())return;ce(x)}catch(s){if(I=!1,v())return;_=!1,X(),c(null),E(""),H(!1),r.textContent=s?.message||"Library preparation could not start.",r.dataset.state="error"}}}async function we(){if(!(!_||v())){j=!0,X(),D(),n&&(n.disabled=!0),r.textContent="Cancelling...";try{if(I){const x=await k();if(!v()&&x&&(S(x),m?.(x)),I=!1,v())return;_=!1,c(null),E(""),H(!1),r.textContent="Library preparation cancelled.";return}const s=await F();if(v())return;s?.running?ye():ce(s||{running:!1,phase:"cancelled",message:"Library preparation cancelled."})}catch(s){if(v())return;_=!1,c(null),E(""),H(!1),r.textContent=s?.message||"Could not cancel library preparation.",r.dataset.state="error"}}}function se(){A=!0,X(),D()}return e.addEventListener("click",()=>{ge()}),n?.addEventListener("click",()=>{we()}),{start:ge,cancel:we,refresh:qe,syncSaveCachesState:oe,setFfmpegStatus:S,destroy:se}}function Ca(e,n){const t=(Number(e)||0)/1048576,r=(Number(n)||0)/1048576;return r>0?`${t.toFixed(1)} / ${r.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function _a({button:e,status:n,link:t,installButton:r=null,cancelButton:i=null,progress:u=null,check:p,getStatus:o=null,startDownload:f=null,cancelDownload:l=null,flushProfile:h=null,applyUpdate:g=null,pollMs:T=400,setTimer:Q=(k,B)=>typeof window<"u"?window.setTimeout(k,B):setTimeout(k,B),clearTimer:N=k=>typeof window<"u"?window.clearTimeout(k):clearTimeout(k),isDisposed:R=()=>!1}){if(!e||!n)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const k=e.textContent;let B=!1,V=!1,F=!1,m=!1,C=null,O=null,q="",P=!1,z="download";const $=()=>B||R();function A(){O!==null&&(N(O),O=null)}function _(){u&&(u.hidden=!0)}function I(){u&&(u.hidden=!1,u.max=1,u.removeAttribute("value"))}function j(c,b){if(!u)return;const S=Number(b)||0;if(S<=0){I();return}const E=Math.max(0,Math.min(Number(c)||0,S));u.hidden=!1,u.max=S,u.value=E,u.setAttribute("value",String(E))}function ee(c){!r||!c||(z="download",r.textContent=`Update to v${c}`,r.hidden=!1,r.disabled=!1)}function W(c){!r||!c||(z="apply",r.textContent=`Restart & install v${c}`,r.hidden=!1,r.disabled=!1)}function re(){A(),!($()||typeof o!="function")&&(O=Q(()=>{O=null,ve()},T))}function G(c){if($()||!c||typeof c!="object")return;const b=String(c.phase||"idle"),S=String(c.version||q||"");if(S&&(q=S),c.running||b==="checking"||b==="downloading"||b==="verifying"||b==="extracting"){F=!0,e.disabled=!0,r&&(r.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete n.dataset.state,b==="downloading"?(n.textContent=`${S?`Downloading v${S}`:"Downloading update"} (${Ca(c.downloaded_bytes,c.total_bytes)})...`,Number(c.total_bytes)>0?j(c.downloaded_bytes,c.total_bytes):I()):b==="verifying"?(n.textContent="Verifying SHA-256 checksum...",I()):b==="extracting"?(n.textContent=S?`Extracting v${S}...`:"Extracting update...",I()):(n.textContent=c.message||"Checking release metadata...",I()),re();return}if(F=!1,A(),_(),i&&(i.hidden=!0,i.disabled=!1),b==="ready"||c.ready){e.disabled=!1,n.textContent=`${S?`v${S}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,n.dataset.state="ok",W(S||"latest");return}if(b==="applying"){m=!0,e.disabled=!0,r&&(r.disabled=!0),i&&(i.disabled=!0),delete n.dataset.state,n.textContent=S?`Restarting to install v${S}...`:"Restarting to install update...";return}if(b==="cancelled"){e.disabled=!1,delete n.dataset.state,n.textContent=c.message||"Update download cancelled.",q&&P&&ee(q);return}b==="error"&&(e.disabled=!1,n.textContent=c.error||c.message||"Automatic update failed.",n.dataset.state="error",q&&P&&ee(q))}async function ve(){if(!($()||typeof o!="function"))try{const c=await o();if($())return;G(c)}catch(c){if($())return;F=!1,A(),_(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=c?.message||"Could not read update status.",n.dataset.state="error"}}async function ie(){if(!($()||typeof o!="function"))try{const c=await o();if($()||!c)return;(c.running||c.ready||c.phase==="ready"||c.phase==="applying")&&G(c)}catch{}}async function te(){if(!($()||V||F||m||typeof f!="function")){F=!0,A(),e.disabled=!0,r&&(r.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),I(),delete n.dataset.state,n.textContent=q?`Starting download for v${q}...`:"Starting update download...";try{const c=await f();if($())return;G(c)}catch(c){if($())return;F=!1,A(),_(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=c?.message||"Could not start the update download.",n.dataset.state="error",q&&P&&ee(q)}}}async function ae(){if(!($()||!F||m||typeof l!="function")){A(),i&&(i.disabled=!0),n.textContent="Cancelling update...";try{const c=await l();if($())return;G(c||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(c){if($())return;F=!1,_(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=c?.message||"Could not cancel the update download.",n.dataset.state="error"}}}async function ne(){if($()||m||typeof g!="function")return;m=!0,A(),e.disabled=!0,r&&(r.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),_(),delete n.dataset.state;const c=q;n.textContent=c?`Restarting to install v${c}...`:"Restarting to install update...";try{typeof h=="function"&&await Promise.resolve().then(()=>h()).catch(()=>{});const b=await g();if($())return;b&&G({...b,phase:"applying"})}catch(b){if($())return;m=!1,e.disabled=!1,r&&(r.disabled=!1),n.textContent=b?.message||"Could not install the update.",n.dataset.state="error"}}function v(){A(),C?.abort(),C=null}function de(){B=!0,v()}async function he(){if(!(V||F||m||$())){V=!0,C=new AbortController,e.disabled=!0,e.textContent="Checking...",n.textContent="Checking GitHub for the latest release...",delete n.dataset.state,t&&(t.hidden=!0),r&&(r.hidden=!0),i&&(i.hidden=!0),_();try{const c=await p({signal:C.signal});if($()||C?.signal.aborted)return;const b=c?.current_version||pt,S=c?.latest_version||"";if(c?.update_available&&S){q=S,P=c.can_self_update===!0;const E=`Update available: v${S} (you have v${b}).`;n.textContent=!P&&c.update_disabled_reason?`${E} ${c.update_disabled_reason}`:E,n.dataset.state="ok",t&&(t.href=typeof c.release_url=="string"&&c.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?c.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),r&&(P?ee(S):r.hidden=!0)}else S?(q="",P=!1,n.textContent=`You are up to date (v${b}).`,n.dataset.state="ok",r&&(r.hidden=!0)):(q="",P=!1,n.textContent=Xe,n.dataset.state="error")}catch{if($()||C?.signal.aborted)return;n.textContent=Xe,n.dataset.state="error"}finally{V=!1,C=null,$()||(!F&&!m&&(e.disabled=!1),e.textContent=k)}}}return e.addEventListener("click",()=>{he()}),r?.addEventListener("click",()=>{z==="apply"?ne():te()}),i?.addEventListener("click",()=>{ae()}),{run:he,refresh:ie,download:te,cancelDownload:ae,apply:ne,cancel:v,destroy:de}}function xa({button:e,status:n,confirmClear:t,clear:r,onDone:i,isDisposed:u=()=>!1}){const p=e.textContent;let o=!1;async function f(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",n.hidden=!0,n.textContent="";try{await r(),u()||i()}catch{if(u())return;n.textContent=wa,n.dataset.state="error",n.hidden=!1}finally{o=!1,u()||(e.disabled=!1,e.textContent=p)}}}return e.addEventListener("click",()=>{f()}),{run:f}}var La="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",Ea="The limit is from 2% to 80%.",$a=5e3,Ta=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function qa(e,n,{save:t=U,openAbout:r=Pa,setTimer:i=(p,o)=>setTimeout(p,o),clearTimer:u=p=>clearTimeout(p)}={}){const p=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),f=e.querySelector("[data-processor-limit-hint]"),l=e.querySelector("[data-processor-limit-hints]"),h=e.querySelector("[data-processor-limit-note]");let g=null;const T=()=>{g!==null&&u(g),g=null,l?.classList?.remove("is-noting"),h&&(h.textContent="")},Q=()=>{h&&(g!==null&&u(g),l?.classList?.add("is-noting"),h.textContent=Ea,g=i(()=>{g=null,T()},$a))};if(!p||!o)return;let N={processorUse:Qe(n?.processorUse),processorLimit:Ye(n?.processorLimit)};const R=()=>{const k=Jt(N);p.value=k.level,o.value=String(k.limit),o.disabled=!k.readsUse,f&&(f.textContent=Ta[k.level])};R(),p.addEventListener("change",()=>{N={processorUse:Qe(p.value),processorLimit:null},T(),t(N),R()}),o.addEventListener("change",()=>{const k=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(k)&&(k<2||k>80)?Q():T(),N={...N,processorLimit:Ye(o.value)},t({processorLimit:N.processorLimit}),R()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",k=>{k.preventDefault(),r(e)})}function Pa(e){Ne("about",fe().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),Ma())}function et(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function Ma(){const e=document.getElementById("about-processor-use");if(e){et(e);return}const n=document.getElementById("view-host");if(!n||typeof MutationObserver!="function")return;let t=0;const r=new MutationObserver(()=>{const u=document.getElementById("about-processor-use");u&&(i(),et(u))});function i(){r.disconnect(),clearTimeout(t)}r.observe(n,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function ja(){const e=document.getElementById("modal-host")||document.body,n=e.querySelector?.("[data-settings-modal]");if(n){n.querySelector?.('[data-act="close"]')?.focus();return}const t=ya();e.appendChild(t),t._activate?.()}export{wa as CLEAR_CACHE_FAILED,Je as PRECACHE_CACHE_DISABLED_NOTE,za as PRECACHE_POLL_MS,Ta as PROCESSOR_LIMIT_HINTS,$a as PROCESSOR_LIMIT_NOTE_MS,Ea as PROCESSOR_LIMIT_RANGE_TEXT,La as PROCESSOR_USE_HINT,Xe as UPDATE_CHECK_FAILED,xa as bindClearCache,ka as bindLibraryPrecache,qa as bindProcessorUse,_a as bindUpdateCheck,Sa as formatPrecacheStatus,Pa as openProcessorAbout,ja as openSettings};
