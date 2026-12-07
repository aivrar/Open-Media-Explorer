import{Ba as pt,Fn as ft,H as ht,Ha as et,In as gt,Ki as mt,L as U,Ln as bt,Mn as Me,Na as vt,Ni as yt,O as St,Qi as wt,Ri as tt,Sa as kt,U as Ct,Va as _t,Vi as xt,W as Le,_ as oe,b as Lt,c as Et,do as $t,ha as Ae,ji as Pt,jn as Tt,la as at,li as qt,m as Mt,n as Ft,qn as At,r as Nt,ri as It,s as Rt,t as Ut,ui as Ot,uo as Dt,za as Ee}from"./state-D-swp86w.js";import{n as De}from"./sources-C7Cagomm.js";import{Dt as zt,I as ze,S as jt,_ as Vt,b as st,d as je,f as Pe,g as Ht,h as nt,i as Bt,m as it,p as Ve,v as Wt,x as Ne,y as Gt}from"./index-Bb-m6-9a.js";import{n as X}from"./capture-client-Taj5-GIm.js";import{It as Kt,bt as Yt,mt as Qt}from"./visualizer-settings-B_5WiAy-.js";import{n as He}from"./tuner-background-DAnFWA5I.js";import{C as Be,b as We,y as Ge}from"./stream-quality-BCS7UeAR.js";import{d as Ke,f as Ye,n as Zt,p as Xt,r as Jt}from"./processor-budget-CxltLoGI.js";async function rt(e,{ensurePlaylists:s=!1}={}){return s&&await Ae(e),!oe().favorites.length&&!at().length?{}:(mt().loaded||await tt({request:e}),xt())}async function ea(e,s=X){const t=e.include_images!==!1&&await rt(s,{ensurePlaylists:e.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function ta(e){const s=new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:s.endsWith(".m3u8")?"hls":s.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(e.type)?"live":"on-demand",_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function Qe(e){if(!e.ok)throw new Error(e.error);return e}function aa(e,s){const t=new Set(oe().favorites.map(l=>l.id)),n=[],r=[],p=[];for(const l of e.favorites){const h=l.destination_id;if(!h)throw new Error("The pack is missing a destination favorite ID.");t.has(h)||(n.push(ta({...l,id:h})),t.add(h)),r.push([h,l.categories]),p.push([h,e.favorite_names?.[l.id]||l.custom_name])}const c=Rt(n,{allOrNothing:!0});if(c.failed||c.leftOut||c.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=c.added,s.favorites_skipped=e.favorites.length-c.added;const o=new Set(e.categories);for(const[,l]of r)for(const h of l)o.add(h);const f=Qe(zt(o,r));s.categories=f.added,s.categories_skipped=f.skipped,s.names_skipped=Qe(jt(p)).skipped}async function sa(e,s=X){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Mt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,n]=await Promise.all([Bt(e),rt(s)]),{names:r}=wt(),p=oe().favorites.filter(l=>!Lt(l)).map(l=>({id:l.id,title:l.title,stream_url:l.stream_url,effective_main:vt(l).main,custom_name:r.get(l.id)||l.custom_name||""}));let c,o;const f=[];try{c=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:p,picture_keys:n,favorite_room:Math.max(0,Ut-p.length)}}),o={...c.summary,favorites:0,categories:0},aa(c,o)}catch(l){f.push(l?.message||"Media pack import failed.")}finally{const[l,h]=await Promise.allSettled([Ae(s,{refresh:!0}),tt({request:s,afterCurrent:!0})]);l.status==="rejected"&&f.push("Could not refresh playlists."),h.status==="rejected"?f.push("Could not refresh station images."):h.value?.problem&&f.push("Could not refresh station images: "+h.value.problem),o&&_t()}if(f.length){const l=o?lt({...c,summary:o}).replace(/\.?$/,". "):"";throw new Error(l+f.join(" "))}return{...c,summary:o}}var Se=["other reason","other reasons"],na=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,s])=>e.map(t=>[t,s]))),we=(e,[s,t])=>e+" "+(e===1?s:t);function ia(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const s=new Map;for(const[c,o]of Object.entries(e)){const f=Number(o);if(!Number.isInteger(f)||f<=0)continue;const l=na.get(c)??Se;s.set(l,(s.get(l)||0)+f)}const t=[...s].sort((c,o)=>(c[0]===Se)-(o[0]===Se)||o[1]-c[1]),n=t.slice(0,2).filter(([c])=>c!==Se),r=t.reduce((c,[,o])=>c+o,0)-n.reduce((c,[,o])=>c+o,0),p=n.map(([c,o])=>we(o,c));return r&&p.push(we(r,Se)),p.length?" ("+p.join(", ")+")":""}function ot({omitted_urls:e,omitted_streams:s,promoted_backups:t,skipped_images:n,local_favorites:r,withheld_reasons:p,skipped_unsupported_favorites:c,withheld_images:o,omitted_logos:f}){const l=[];return r&&l.push(r+" local-file "+(r===1?"favorite":"favorites")+" left out"),c>0&&l.push(we(c,["unsupported favorite","unsupported favorites"])+" left out"),n&&l.push(n+" skipped "+(n===1?"image":"images")),o>0&&l.push(we(o,["withheld image","withheld images"])),f>0&&l.push(we(f,["omitted logo","omitted logos"])),e&&l.push(e+" withheld "+(e===1?"address":"addresses")+ia(p)),s&&l.push(s+" omitted "+(s===1?"entry":"entries")),t&&l.push(t+" promoted "+(t===1?"backup":"backups")),l.length?" "+l.join(", ")+".":""}function ra(e){if(!e)return"";const s=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"image","images"]].filter(([t])=>t>0).map(([t,n,r])=>t+" "+(t===1?n:r));return s.length?" Included "+s.join(", ")+".":""}function lt({name:e,summary:s,...t}){const n=[[s.playlists,"playlist","playlists"],[s.favorites,"favorite","favorites"],[s.categories,"category","categories"],[s.images,"image","images"]].map(([c,o,f])=>"+"+c+" "+(c===1?o:f)).join(", "),r=(s.playlists_skipped||0)+(s.favorites_skipped||0),p=[];return s.categories_skipped&&p.push(s.categories_skipped+(s.categories_skipped===1?" category":" categories")+" skipped at the limit"),s.names_skipped&&p.push(s.names_skipped+(s.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+n+(r?" ("+r+" duplicate"+(r===1?"":"s")+" skipped)":"")+(p.length?" ("+p.join(", ")+")":"")+ot(t)}function oa(e,{list:s=Ae,flush:t=Ee,create:n=ea,importFile:r=sa,openFolder:p=Ne}={}){const c=e.querySelector("[data-media-packs]"),o=c.querySelector("dialog"),f=o.querySelector("form"),l=c.querySelector('[role="status"]'),h=c.querySelector("[data-pack-folder]"),y=c.querySelector('input[type="file"]'),T=c.querySelector("[data-pack-export]"),Y=c.querySelector("[data-pack-import]"),F=f.querySelector(".pack-dialog-error"),N=f.querySelector('[type="submit"]'),k=o.querySelector("[data-pack-cancel]"),D=N.textContent;function B(g,C){l.dataset.state="error",l.textContent=g,o.open?(F.textContent=g,F.hidden=!1,C?C.focus():F.scrollIntoView?.({block:"nearest"})):l.scrollIntoView?.({block:"nearest"})}async function q(g){if(!T.disabled){T.disabled=Y.disabled=!0,h.hidden=!0,delete l.dataset.state,F.hidden=!0;try{await g()}catch(C){B(C?.message||"Media pack operation failed.")}finally{T.disabled=Y.disabled=!1}}}T.addEventListener("click",()=>q(async()=>{l.textContent="Loading playlists...";const g=await s();if(!c.isConnected)return;const C=f.querySelector("[data-pack-playlists]");C.replaceChildren(),C.parentElement.hidden=!g.length;for(const I of g){const E=document.createElement("label"),x=document.createElement("input");x.type="checkbox",x.name="playlist",x.value=I.id,x.checked=!0,E.append(x,document.createTextNode(I.name)),C.append(E)}f.elements.packName.value.trim()||(f.elements.packName.value=g.length===1&&g[0].name?.trim()||"My Media Pack"),l.textContent="",o.showModal(),f.elements.packName.focus()})),o.addEventListener("close",()=>(h.hidden?T:h).focus()),o.addEventListener("cancel",g=>{N.disabled&&g.preventDefault()}),k.addEventListener("click",()=>{k.disabled||o.close()}),f.addEventListener("submit",g=>{if(g.preventDefault(),N.disabled||!o.open)return;const C=new FormData(f),I=String(C.get("packName")||"").trim();if(!I)return B("Enter a pack name.",f.elements.packName);const E=C.getAll("type");if(!E.length)return B("Choose at least one media type.",f.querySelector('[name="type"]'));q(async()=>{k.disabled=N.disabled=!0,N.textContent=l.textContent="Exporting media pack...";try{const x=await t();if(!x?.saved)throw new Error(x?.error?.message||"Could not save your latest profile before exporting.");const L=await n({name:I,description:C.get("description"),media_types:E,playlist_ids:C.getAll("playlist"),include_favorites:C.has("favorites"),include_images:C.has("images")});if(!L?.filename||!L.path)throw new Error("The app did not confirm where the pack was saved.");l.textContent="Saved "+L.filename+" in app downloads ("+L.path+")."+ra(L.summary)+ot(L),h.hidden=!1,o.close(),l.scrollIntoView?.({block:"nearest"})}finally{k.disabled=N.disabled=!1,N.textContent=D}})}),Y.addEventListener("click",()=>y.click()),y.addEventListener("change",()=>{const g=y.files[0];y.value="",g&&q(async()=>{l.textContent="Importing media pack...",l.textContent=lt(await r(g))})}),h.addEventListener("click",async()=>{try{await p()}catch(g){B(g?.message||"Could not open the downloads folder.")}})}var la="/api/v1/backup/create",da="Back up my data",ca="Creating backup…",ua="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",pa="Backup failed: the backup could not be created.";function dt(e={}){return X(la,{...e,method:"POST",body:{}})}function Te(e){const s=Number(e);return Number.isInteger(s)&&s>0?s:0}function qe(e,s,t){return`${e} ${e===1?s:t}`}function fa(e){const s=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let n=`Backup saved: ${s} (${qe(Te(t.favorites),"favorite","favorites")}, ${qe(Te(t.playlists),"playlist","playlists")})`;const r=Te(t.favorites_skipped);return r&&(n+=`. ${qe(r,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${r===1?"it":"them"} out`),n}var Fe=class extends Error{constructor(e){super(ua),this.name="BackupFlushError",this.cause=e}};async function ha({flush:e=Ee,create:s=dt,suspend:t=et}={}){const n=t();try{let r;try{r=await e()}catch(p){throw new Fe(p)}if(r?.saved!==!0)throw new Fe(null);return await s()}finally{n()}}function ga(e){if(e instanceof Fe)return e.message;const s=typeof e?.message=="string"?e.message.trim():"";return s?`Backup failed: ${s}`:pa}function ma({button:e,status:s,openButton:t,flush:n=Ee,create:r=dt,openFolder:p=Ne,isDisposed:c=()=>!1}){let o=!1;t.hidden=!0;function f(y,T){s.textContent=y,s.dataset.state=T}async function l(){if(!o){o=!0,e.disabled=!0,e.textContent=ca,t.hidden=!0,f("","checking");try{const y=await ha({flush:n,create:r});if(c())return;f(fa(y),"ready"),t.hidden=!1}catch(y){if(c())return;f(ga(y),"error")}finally{o=!1,c()||(e.disabled=!1,e.textContent=da)}}}async function h(){t.disabled=!0;try{await p()}catch(y){if(c())return;f(`The folder could not be opened: ${typeof y?.message=="string"&&y.message.trim()?y.message.trim():"it is not available."}`,"error")}finally{c()||(t.disabled=!1)}}return e.addEventListener("click",()=>{l()}),t.addEventListener("click",()=>{h()}),{backUp:l,open:h}}var ba={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},ct="0.2.27";function va(){const e=oe(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${Array.from({length:25},(a,d)=>{const v=-12+d;return`<option value="${v}">${v>0?"+":""}${v} dB</option>`}).join("")}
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
              <a href="https://github.com/${Pe}" target="_blank" rel="noreferrer">${Pe}</a>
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
  `;const n=t.querySelector('select[data-field="theme"]');n.value=e.settings.theme,n.addEventListener("change",()=>U({theme:n.value}));const r=t.querySelector('select[data-field="defaultMode"]');r.value=e.settings.defaultMode,r.addEventListener("change",()=>U({defaultMode:r.value}));const p=t.querySelector('select[data-field="libraryCardSize"]');p.value=St(e.settings.libraryCardSize),p.addEventListener("change",()=>U({libraryCardSize:p.value}));const c=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');c.checked=e.settings.hideFavoriteMoveButtons===!0,c.addEventListener("change",()=>U({hideFavoriteMoveButtons:c.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=bt(e.settings.tunerCardSize),o.addEventListener("change",()=>U({tunerCardSize:o.value}));const f=t.querySelectorAll("input[data-show-tab]"),l=t.querySelector('[data-act="processor-about"]');function h(a){for(const d of f)d.checked=Me(d.dataset.showTab,a);l.hidden=!Me("about",a)}h(e.settings);for(const a of f)a.disabled||a.addEventListener("change",()=>U({tabsShown:{...oe().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const y=Le("settings-change",h),T=t.querySelector('input[data-field="tunerVisualizerBackground"]');let Y=null;T&&(T.checked=e.settings.tunerVisualizerBackground===!0,T.addEventListener("change",()=>U({tunerVisualizerBackground:T.checked})),Y=Le("settings-change",a=>{T.checked=a.tunerVisualizerBackground===!0}));const F=t.querySelector('input[data-field="soundMeter"]');F.checked=e.settings.soundMeter!==!1,F.addEventListener("change",()=>U({soundMeter:F.checked}));const N=t.querySelector('select[data-field="bestStreamMode"]');N.value=Be(e.settings),N.addEventListener("change",()=>U({bestStreamMode:Be({bestStreamMode:N.value})}));const k=t.querySelector('[data-field="volumeLevelling"]'),D=t.querySelector('[data-field="levellingPreamp"]'),B=t.querySelector("[data-levelling-preamp]"),q=t.querySelector("#night-mode"),g=t.querySelector("#night-schedule"),C=t.querySelector("#night-start"),I=t.querySelector("#night-end");q.addEventListener("change",()=>U($t(oe().settings,q.checked))),g.addEventListener("change",()=>U({loudnessScheduleEnabled:g.checked,loudnessOverrideUntil:0}));for(const[a,d]of[[C,"loudnessScheduleStart"],[I,"loudnessScheduleEnd"]])a.addEventListener("change",()=>U({[d]:a.value,loudnessOverrideUntil:0}));const E=Le("loudness-change",a=>{q.checked=a});function x(a){q.checked=Dt(a).enabled,g.checked=a.loudnessScheduleEnabled,C.value=a.loudnessScheduleStart,I.value=a.loudnessScheduleEnd,C.disabled=I.disabled=!g.checked,k.value=qt(a),D.value=String(Ot(a)),B.hidden=k.value==="off"}x(e.settings);const L=Le("settings-change",x);k.addEventListener("change",()=>U({volumeLevelling:k.value})),D.addEventListener("change",()=>U({levellingPreamp:Number(D.value)})),Pa(t,e.settings);const S=t.querySelector('input[data-field="showTechnicalDetails"]');S.checked=e.settings.showTechnicalDetails===!0,S.addEventListener("change",()=>U({showTechnicalDetails:S.checked}));const A=t.querySelector('input[data-field="showExplicitContent"]');A.checked=e.settings.showExplicitContent===!0,A.addEventListener("change",()=>ht(A.checked));const z=t.querySelector('input[data-field="recordingEnabled"]');z.checked=e.settings.recordingEnabled!==!1;const R=t.querySelector('select[data-field="recordingQuality"]');R.value=e.settings.recordingQuality,R.disabled=!z.checked,z.addEventListener("change",()=>{R.disabled=!z.checked,U({recordingEnabled:z.checked})}),R.addEventListener("change",()=>U({recordingQuality:R.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>Ct(a.dataset.source,a.checked));const W=t.querySelector("[data-ffmpeg-destination]"),G=t.querySelector("[data-ffmpeg-summary]"),J=t.querySelector("[data-ffmpeg-state]"),ue=t.querySelector("[data-ffmpeg-detail]"),m=t.querySelector("[data-ffmpeg-progress]"),pe=t.querySelector("[data-ffmpeg-progress-bar]"),Q=t.querySelector('[data-act="ffmpeg-install"]'),H=t.querySelector('[data-act="ffmpeg-repair"]'),$=t.querySelector('[data-act="ffmpeg-cancel"]'),j=t.querySelector('[data-act="ffmpeg-remove"]'),te=t.querySelector("[data-ffmpeg-destination-note]"),fe=t.querySelector("[data-runtime-portable]"),K=t.querySelector("[data-runtime-downloads]"),u=t.querySelector("[data-runtime-tools]"),w=t.querySelector("[data-runtime-writable]"),_=t.querySelector('[data-act="open-downloads"]'),P=t.querySelector("#settings-server-port"),ne=t.querySelector('[data-act="save-server-port"]'),O=t.querySelector("[data-server-port-status]");let he=0,le=null,ae=null,b=!1;function ge(){return W.value}function i(a){const d=ge()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${Ve} from ${Pe}?

Download size: ${je}.
Destination: ${d}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function M(a){if(b)return;le=a;const d=a.state==="installing",v=a.state.charAt(0).toUpperCase()+a.state.slice(1);J.textContent!==v&&(J.textContent=v),J.dataset.state=a.state,G.textContent=a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.actionable_reason||a.error?.message||"A capable FFmpeg toolchain is not available.",ue.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),m.hidden=!d,pe.style.width=`${Math.round((a.progress||0)*100)}%`,Q.disabled=d,W.disabled=d,H.hidden=d||!["error","cancelled"].includes(a.state),$.hidden=!d,j.hidden=!(a.managed&&["portable","LocalAppData"].includes(a.source))||d,ae?.setFfmpegStatus(a),d&&ke()}function V(a){b||(J.textContent="Unavailable",J.dataset.state="error",G.textContent=a?.message||"FFmpeg status could not be checked.")}async function Z(){window.clearTimeout(he);try{const a=await nt();b||M(a)}catch(a){b||V(a)}}function ke(){window.clearTimeout(he),b||(he=window.setTimeout(Z,750))}async function de(a){for(const d of[Q,H,$,j])d.disabled=!0;try{const d=await a();b||M(d)}catch(d){b||V(d)}finally{if(b)return;const d=le?.state==="installing";Q.disabled=d,W.disabled=d,H.disabled=!1,$.disabled=!1,j.disabled=!1}}Q.addEventListener("click",()=>{confirm(i("Install"))&&de(()=>st(ge()))}),H.addEventListener("click",()=>{confirm(i("Repair"))&&de(()=>Wt(ge()))}),$.addEventListener("click",()=>de(()=>it())),j.addEventListener("click",()=>{const a=le?.source;["portable","LocalAppData"].includes(a)&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(W.value=a,de(()=>Vt(a)))}),ne.addEventListener("click",async()=>{const a=Number(P.value);if(!Number.isInteger(a)||a<1024||a>65535){O.textContent="Enter a whole port number from 1024 through 65535.",O.dataset.state="error",P.focus();return}ne.disabled=!0,O.textContent="Saving your profile and local server port…",O.dataset.state="checking";const d=et();try{await pt();const v=await Gt(a),re=Number(v?.next_launch_port);P.value=Number.isInteger(re)?String(re):String(a),O.textContent=`Saved port ${P.value}. Restart World Media to use it.`,O.dataset.state="ready"}catch(v){O.textContent=v?.message||"Local server port could not be saved.",O.dataset.state="error"}finally{d(),b||(ne.disabled=!1)}}),Ht().then(a=>{if(b)return;fe.textContent=a.portable_root,K.textContent=a.downloads_root,u.textContent=a.tools_root,w.textContent=a.portable_writable?"Portable writable":"Portable read-only",w.dataset.state=a.portable_writable?"ready":"error";const d=Number.isInteger(a.server_port)?a.server_port:null,v=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;v&&(P.value=String(v)),d&&v?(O.textContent=d===v?`Using local port ${d}.`:`Using local port ${d}; port ${v} is saved for next launch.`,O.dataset.state="ready"):(O.textContent="Local server port unavailable.",O.dataset.state="error"),a.portable_writable?te.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(W.value="LocalAppData",te.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{b||(fe.textContent="Unavailable",K.textContent="Unavailable",u.textContent="Unavailable",w.textContent="Runtime status unavailable",w.dataset.state="error",te.textContent="Choose a destination; writability is verified before download.",O.textContent="Local server port unavailable.",O.dataset.state="error")}),_.addEventListener("click",async()=>{_.disabled=!0;try{if(await Ne(),b)return;w.textContent="Downloads folder opened",w.dataset.state="ready"}catch(a){if(b)return;w.textContent=a?.message||"Downloads folder could not be opened",w.dataset.state="error"}finally{b||(_.disabled=!1)}}),oa(t),ma({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>b}),yt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>kt()?[...oe().favorites,...at()].map(a=>a?.title):null,isDisposed:()=>b}),Z();const Ie=Ca({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>X("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>X("/api/v1/updates/status",{method:"GET"}),startDownload:()=>X("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>X("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ee,applyUpdate:()=>X("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>b});Ie.refresh(),_a({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:Et,onDone:()=>_e(),isDisposed:()=>b});const ie=t.querySelector("[data-cache-save]"),ce=t.querySelector("[data-cache-refresh]"),me=t.querySelector("[data-cache-age]"),be=t.querySelector("[data-cache-size]"),ee=t.querySelector("[data-cache-status]"),ve=t.querySelector('[data-act="purge-cache"]'),Re=[ie,ce,me,be].filter(Boolean);for(const a of Re)a.disabled=!0;let se=0;const ye=a=>{const d=Number(a)||0;return d<1024?`${d} B`:d<1048576?`${(d/1024).toFixed(1)} KB`:`${(d/1048576).toFixed(1)} MB`},$e=(a,d="")=>{if(b||!a)return;const v=a.policy||{};ie&&typeof v.save_caches=="boolean"&&(ie.checked=v.save_caches),ce&&v.catalog_refresh_hours!=null&&(ce.value=String(v.catalog_refresh_hours)),ce&&typeof v.save_caches=="boolean"&&(ce.disabled=!v.save_caches),me&&v.max_age_days!=null&&(me.value=String(v.max_age_days)),be&&v.max_size_mb!=null&&(be.value=String(v.max_size_mb));const re=`${ye(a.total_bytes)} cached (App & artwork: ${ye(a.app_cache_bytes)} · Browser: ${ye(a.browser_cache_bytes)}).`;ee&&(ee.textContent=d?`${d} ${re}`:re),ae.syncSaveCachesState()},Ue=async()=>{const a=++se;try{const d=await X("/api/v1/cache/status");if(b||a!==se)return;for(const v of Re)v.disabled=!1;$e(d)}catch{!b&&a===se&&ee&&(ee.textContent="Cache status unavailable.")}},Ce=async()=>{const a=++se;try{const d=await X("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!ie?.checked,catalog_refresh_hours:Number(ce?.value??6),max_age_days:Number(me?.value||0),max_size_mb:Number(be?.value||0)}});if(b||a!==se)return;ie?.checked||ze();const v=d?.removed_files>0?`Pruned ${d.removed_files} files (${ye(d.freed_bytes)}).`:"Policy saved.";$e(d?.stats,v)}catch{!b&&a===se&&ee&&(ee.textContent="Could not update cache settings.")}};ie?.addEventListener("change",Ce),ce?.addEventListener("change",Ce),me?.addEventListener("change",Ce),be?.addEventListener("change",Ce),ve?.addEventListener("click",async()=>{if(!ve||ve.disabled)return;const a=++se;ve.disabled=!0,ee&&(ee.textContent="Purging disposable cache...");try{const d=await X("/api/v1/cache/purge",{method:"POST",body:{}});if(b||a!==se)return;ze(),$e(d?.stats,`Purged ${d?.removed_files||0} files (${ye(d?.freed_bytes||0)}).`)}catch{!b&&a===se&&ee&&(ee.textContent="Could not purge disposable cache.")}finally{b||(ve.disabled=!1)}}),ae=wa({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>ie?!!ie.checked:!0,getDestination:()=>ge(),onFfmpegStatus:a=>{!b&&a&&M(a)},onFinished:()=>{b||Ue()},isDisposed:()=>b}),le&&ae.setFfmpegStatus(le),Ue(),ae.refresh();const Oe=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),_e();return}if(a.key!=="Tab")return;const d=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(ut=>ut.getClientRects().length>0);if(!d.length)return;const v=d[0],re=d[d.length-1];a.shiftKey&&document.activeElement===v?(a.preventDefault(),re.focus()):!a.shiftKey&&document.activeElement===re&&(a.preventDefault(),v.focus())};function _e(){if(b)return;b=!0,Ie.destroy(),ae.destroy(),window.clearTimeout(he),Y?.(),y(),L(),E();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",Oe),s?.focus&&s.focus()}t.querySelector('[data-act="close"]').addEventListener("click",_e);let xe=!1;return t.addEventListener("pointerdown",a=>{xe=a.target!==t}),t.addEventListener("mousedown",a=>{xe=a.target!==t}),t.addEventListener("click",a=>{const d=xe;xe=!1,a.target===t&&!d&&_e()}),document.addEventListener("keydown",Oe),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var ya="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Ze="Could not check for updates right now. Try again later.",Xe='Enable "Save caches on disk" above before preparing your library.',Da=750;function Sa(e){if(!e||typeof e!="object")return"";const s=e.phase||"idle";if(s==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),n=Math.max(0,Number(e.scan_folders_total||0)),r=Math.max(0,Number(e.scan_items_found||0)),p=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",c=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),f=Math.max(0,Number(e.scan_files_to_read||0));if(c==="reading"&&f>0)return n>1?`Reading tags (${o.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files across ${n.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files)...`;const l=r===1?"item":"items";if(n>1){if(p&&t<n){const y=t+1;return r>0?`Scanning folder ${y.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${p}) - ${r.toLocaleString("en-US")} ${l} found...`:`Scanning folder ${y.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${p})...`}const h=Math.min(t,n);return r>0?`Scanning local folders (${h.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders, ${r.toLocaleString("en-US")} ${l})...`:`Scanning local folders (${h.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders)...`}if(n===1){if(p)return r>0?`Scanning local folders (${p}, ${r.toLocaleString("en-US")} ${l} found)...`:`Scanning local folders (${p})...`;if(r>0)return`Scanning local folders (${r.toLocaleString("en-US")} ${l} found)...`}else if(r>0)return`Scanning local folders (${r.toLocaleString("en-US")} ${l} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(s==="artwork"){const t=Number(e.art_total||0),n=Number(e.art_done||0);return t>0?`Caching artwork (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(s==="waveforms"){const t=Number(e.waveforms_total||0),n=Number(e.waveforms_done||0);return t>0?`Building waveforms (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(s==="done"){if(Number(e.art_total||0)+Number(e.waveforms_total||0)===0&&e.message)return e.message;const t=Number(e.art_cached||0),n=Number(e.waveforms_cached||0),r=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),p=t===1?"thumbnail":"thumbnails",c=n===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${p} and ${n.toLocaleString("en-US")} ${c}`;if(r>0&&(o+=` (${r.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return s==="cancelled"?e.message||"Library preparation cancelled.":s==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function wa({startButton:e,cancelButton:s,progress:t,statusEl:n,metaEl:r=null,ffmpegBadge:p=null,ffmpegCheckEl:c=null,ffmpegLabelEl:o=null,stepEl:f=null,isSaveCachesEnabled:l=()=>!0,getDestination:h=()=>"portable",getFfmpegStatus:y=nt,startFfmpegInstall:T=st,cancelFfmpegInstall:Y=it,getPrecacheStatus:F=Yt,startPrecache:N=Kt,cancelPrecache:k=Qt,onFfmpegStatus:D=null,onFinished:B=null,pollMs:q=750,ffmpegPollMs:g=750,setTimer:C=(x,L)=>typeof window<"u"?window.setTimeout(x,L):setTimeout(x,L),clearTimer:I=x=>typeof window<"u"?window.clearTimeout(x):clearTimeout(x),isDisposed:E=()=>!1}={}){if(!e||!n)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},destroy:()=>{}};let x=!1,L=!1,S=!1,A=!1,z=!1,R=null,W=null,G=null;const J=c||p?.querySelector?.("[data-precache-ffmpeg-check]")||null,ue=o||p?.querySelector?.("[data-precache-ffmpeg-label]")||null,m=()=>x||E();function pe(){if(!r)return;const i=!!(p&&!p.hidden),M=!!(f&&!f.hidden);r.hidden=!(i||M)}function Q(i,M=0){if(m()||!p)return;let V="missing",Z="FFmpeg not installed",ke=!1;if(i==="ready")V="ready",Z="FFmpeg installed",ke=!0;else if(i==="installing"){const de=Math.round((Number(M)||0)*100);V="installing",Z=de>0?`Installing FFmpeg (${de}%)...`:"Installing FFmpeg..."}else i==="checking"?(V="checking",Z="Checking FFmpeg..."):i==="error"&&(V="error",Z="FFmpeg install failed");z=!0,p.dataset.state=V,p.hidden=!1,J&&(J.hidden=!ke),ue?ue.textContent=Z:p.textContent=Z,pe()}function H(i){m()||!i||typeof i!="object"||Q(i.state||"missing",i.progress)}function $(i){m()||!f||(i?(f.textContent=i,f.hidden=!1):(f.textContent="",f.hidden=!0),pe())}function j(){R!==null&&(I(R),R=null)}function te(){if(W!==null&&(I(W),W=null),G){const i=G;G=null,i()}}function fe(i){return new Promise(M=>{G=M,W=C(()=>{W=null,G=null,M()},i)})}function K(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function u(i,M){if(!t)return;t.hidden=!1;const V=Math.max(1,Number(M)||1),Z=Math.max(0,Math.min(Number(i)||0,V));t.max=V,t.value=Z,t.setAttribute("value",String(Z))}function w(){t&&(t.hidden=!0)}function _(){if(m()||L)return;const i=!!l();e.disabled=!i,i?n.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(n.textContent="",delete n.dataset.state):(n.textContent=Xe,delete n.dataset.state)}function P(i){m()||(i?(e.disabled=!0,s&&(s.hidden=!1,s.disabled=!1)):(e.disabled=!l(),s&&(s.hidden=!0,s.disabled=!1),w()))}function ne(i){if(m()||!i)return;const M=!!i.running;L=M,typeof i.ffmpeg_ready=="boolean"&&!S&&Q(i.ffmpeg_ready?"ready":"missing"),n.textContent=Sa(i),i.phase==="error"?n.dataset.state="error":delete n.dataset.state,M?(P(!0),i.phase==="scanning"?($(i.scan_phase==="reading"?"Step 1/3: Reading tags":"Step 1/3: Scanning"),i.scan_phase==="reading"&&Number(i.scan_files_to_read)>0?u(i.scan_files_read,i.scan_files_to_read):Number(i.scan_folders_total)>0&&Number(i.scan_folders_done)>0?u(i.scan_folders_done,i.scan_folders_total):Number(i.total)>0&&Number(i.done)>0?u(i.done,i.total):K()):i.phase==="artwork"?($("Step 2/3: Artwork"),Number(i.total)>0?u(i.done,i.total):K()):i.phase==="waveforms"?($("Step 3/3: Waveforms"),Number(i.total)>0?u(i.done,i.total):K()):($(""),K()),O()):(j(),$(""),P(!1),!l()&&i.phase==="idle"&&_(),(i.phase==="done"||i.phase==="cancelled"||i.phase==="error")&&B?.(i))}function O(){j(),!m()&&(R=C(()=>{R=null,he()},q))}async function he(){if(!m())try{const i=await F();if(m())return;ne(i)}catch(i){if(m())return;L=!1,j(),$(""),P(!1),n.textContent=i?.message||"Could not read library preparation status.",n.dataset.state="error"}}async function le(){if(!m()){_();try{const i=await F();if(m()||!i)return;i.running?ne(i):(typeof i.ffmpeg_ready=="boolean"&&!z&&Q(i.ffmpeg_ready?"ready":"missing"),_())}catch{}}}async function ae(){if(!(L||m())){if(!l()){e.disabled=!0,n.textContent=Xe,n.dataset.state="error";return}L=!0,A=!1,S=!1,j(),P(!0),K(),delete n.dataset.state,Q("checking"),$("Checking FFmpeg"),n.textContent="Checking FFmpeg...";try{let i=await y();if(m())return;if(i&&(H(i),D?.(i)),A){L=!1,$(""),P(!1),n.textContent="Library preparation cancelled.";return}if(i?.state!=="ready"){if(S=!0,$("Installing FFmpeg"),i?.state!=="installing"){if(n.textContent="Installing FFmpeg...",Q("installing",0),i=await T(h()),m())return;i&&(H(i),D?.(i))}for(;!m()&&!A&&i?.state==="installing";){const V=Math.round((Number(i.progress)||0)*100);if(H(i),V>0?(u(V,100),n.textContent=`Installing FFmpeg (${V}%)...`):(K(),n.textContent="Installing FFmpeg..."),await fe(g),m()||A)break;if(i=await y(),m())return;i&&(H(i),D?.(i))}if(S=!1,m())return;if(A||i?.state==="cancelled"){L=!1,$(""),P(!1),n.textContent="Library preparation cancelled.";return}if(i?.state!=="ready"){L=!1,$(""),P(!1),n.textContent=i?.error?.message||i?.actionable_reason||"FFmpeg installation failed.",n.dataset.state="error";return}}if(A){L=!1,$(""),P(!1),n.textContent="Library preparation cancelled.";return}K(),$("Step 1/3: Scanning"),n.textContent="Scanning local folders...";const M=await N();if(m())return;ne(M)}catch(i){if(S=!1,m())return;L=!1,j(),$(""),P(!1),n.textContent=i?.message||"Library preparation could not start.",n.dataset.state="error"}}}async function b(){if(!(!L||m())){A=!0,j(),te(),s&&(s.disabled=!0),n.textContent="Cancelling...";try{if(S){const M=await Y();if(!m()&&M&&(H(M),D?.(M)),S=!1,m())return;L=!1,$(""),P(!1),n.textContent="Library preparation cancelled.";return}const i=await k();if(m())return;i?.running?O():ne(i||{running:!1,phase:"cancelled",message:"Library preparation cancelled."})}catch(i){if(m())return;L=!1,$(""),P(!1),n.textContent=i?.message||"Could not cancel library preparation.",n.dataset.state="error"}}}function ge(){x=!0,j(),te()}return e.addEventListener("click",()=>{ae()}),s?.addEventListener("click",()=>{b()}),{start:ae,cancel:b,refresh:le,syncSaveCachesState:_,setFfmpegStatus:H,destroy:ge}}function ka(e,s){const t=(Number(e)||0)/1048576,n=(Number(s)||0)/1048576;return n>0?`${t.toFixed(1)} / ${n.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Ca({button:e,status:s,link:t,installButton:n=null,cancelButton:r=null,progress:p=null,check:c,getStatus:o=null,startDownload:f=null,cancelDownload:l=null,flushProfile:h=null,applyUpdate:y=null,pollMs:T=400,setTimer:Y=(k,D)=>typeof window<"u"?window.setTimeout(k,D):setTimeout(k,D),clearTimer:F=k=>typeof window<"u"?window.clearTimeout(k):clearTimeout(k),isDisposed:N=()=>!1}){if(!e||!s)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const k=e.textContent;let D=!1,B=!1,q=!1,g=!1,C=null,I=null,E="",x=!1,L="download";const S=()=>D||N();function A(){I!==null&&(F(I),I=null)}function z(){p&&(p.hidden=!0)}function R(){p&&(p.hidden=!1,p.max=1,p.removeAttribute("value"))}function W(u,w){if(!p)return;const _=Number(w)||0;if(_<=0){R();return}const P=Math.max(0,Math.min(Number(u)||0,_));p.hidden=!1,p.max=_,p.value=P,p.setAttribute("value",String(P))}function G(u){!n||!u||(L="download",n.textContent=`Update to v${u}`,n.hidden=!1,n.disabled=!1)}function J(u){!n||!u||(L="apply",n.textContent=`Restart & install v${u}`,n.hidden=!1,n.disabled=!1)}function ue(){A(),!(S()||typeof o!="function")&&(I=Y(()=>{I=null,pe()},T))}function m(u){if(S()||!u||typeof u!="object")return;const w=String(u.phase||"idle"),_=String(u.version||E||"");if(_&&(E=_),u.running||w==="checking"||w==="downloading"||w==="verifying"||w==="extracting"){q=!0,e.disabled=!0,n&&(n.hidden=!0),r&&(r.hidden=!1,r.disabled=!1),delete s.dataset.state,w==="downloading"?(s.textContent=`${_?`Downloading v${_}`:"Downloading update"} (${ka(u.downloaded_bytes,u.total_bytes)})...`,Number(u.total_bytes)>0?W(u.downloaded_bytes,u.total_bytes):R()):w==="verifying"?(s.textContent="Verifying SHA-256 checksum...",R()):w==="extracting"?(s.textContent=_?`Extracting v${_}...`:"Extracting update...",R()):(s.textContent=u.message||"Checking release metadata...",R()),ue();return}if(q=!1,A(),z(),r&&(r.hidden=!0,r.disabled=!1),w==="ready"||u.ready){e.disabled=!1,s.textContent=`${_?`v${_}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,s.dataset.state="ok",J(_||"latest");return}if(w==="applying"){g=!0,e.disabled=!0,n&&(n.disabled=!0),r&&(r.disabled=!0),delete s.dataset.state,s.textContent=_?`Restarting to install v${_}...`:"Restarting to install update...";return}if(w==="cancelled"){e.disabled=!1,delete s.dataset.state,s.textContent=u.message||"Update download cancelled.",E&&x&&G(E);return}w==="error"&&(e.disabled=!1,s.textContent=u.error||u.message||"Automatic update failed.",s.dataset.state="error",E&&x&&G(E))}async function pe(){if(!(S()||typeof o!="function"))try{const u=await o();if(S())return;m(u)}catch(u){if(S())return;q=!1,A(),z(),e.disabled=!1,r&&(r.hidden=!0),s.textContent=u?.message||"Could not read update status.",s.dataset.state="error"}}async function Q(){if(!(S()||typeof o!="function"))try{const u=await o();if(S()||!u)return;(u.running||u.ready||u.phase==="ready"||u.phase==="applying")&&m(u)}catch{}}async function H(){if(!(S()||B||q||g||typeof f!="function")){q=!0,A(),e.disabled=!0,n&&(n.hidden=!0),r&&(r.hidden=!1,r.disabled=!1),R(),delete s.dataset.state,s.textContent=E?`Starting download for v${E}...`:"Starting update download...";try{const u=await f();if(S())return;m(u)}catch(u){if(S())return;q=!1,A(),z(),e.disabled=!1,r&&(r.hidden=!0),s.textContent=u?.message||"Could not start the update download.",s.dataset.state="error",E&&x&&G(E)}}}async function $(){if(!(S()||!q||g||typeof l!="function")){A(),r&&(r.disabled=!0),s.textContent="Cancelling update...";try{const u=await l();if(S())return;m(u||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(u){if(S())return;q=!1,z(),e.disabled=!1,r&&(r.hidden=!0),s.textContent=u?.message||"Could not cancel the update download.",s.dataset.state="error"}}}async function j(){if(S()||g||typeof y!="function")return;g=!0,A(),e.disabled=!0,n&&(n.disabled=!0),r&&(r.hidden=!0,r.disabled=!0),z(),delete s.dataset.state;const u=E;s.textContent=u?`Restarting to install v${u}...`:"Restarting to install update...";try{typeof h=="function"&&await Promise.resolve().then(()=>h()).catch(()=>{});const w=await y();if(S())return;w&&m({...w,phase:"applying"})}catch(w){if(S())return;g=!1,e.disabled=!1,n&&(n.disabled=!1),s.textContent=w?.message||"Could not install the update.",s.dataset.state="error"}}function te(){A(),C?.abort(),C=null}function fe(){D=!0,te()}async function K(){if(!(B||q||g||S())){B=!0,C=new AbortController,e.disabled=!0,e.textContent="Checking...",s.textContent="Checking GitHub for the latest release...",delete s.dataset.state,t&&(t.hidden=!0),n&&(n.hidden=!0),r&&(r.hidden=!0),z();try{const u=await c({signal:C.signal});if(S()||C?.signal.aborted)return;const w=u?.current_version||ct,_=u?.latest_version||"";if(u?.update_available&&_){E=_,x=u.can_self_update===!0;const P=`Update available: v${_} (you have v${w}).`;s.textContent=!x&&u.update_disabled_reason?`${P} ${u.update_disabled_reason}`:P,s.dataset.state="ok",t&&(t.href=typeof u.release_url=="string"&&u.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?u.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),n&&(x?G(_):n.hidden=!0)}else _?(E="",x=!1,s.textContent=`You are up to date (v${w}).`,s.dataset.state="ok",n&&(n.hidden=!0)):(E="",x=!1,s.textContent=Ze,s.dataset.state="error")}catch{if(S()||C?.signal.aborted)return;s.textContent=Ze,s.dataset.state="error"}finally{B=!1,C=null,S()||(!q&&!g&&(e.disabled=!1),e.textContent=k)}}}return e.addEventListener("click",()=>{K()}),n?.addEventListener("click",()=>{L==="apply"?j():H()}),r?.addEventListener("click",()=>{$()}),{run:K,refresh:Q,download:H,cancelDownload:$,apply:j,cancel:te,destroy:fe}}function _a({button:e,status:s,confirmClear:t,clear:n,onDone:r,isDisposed:p=()=>!1}){const c=e.textContent;let o=!1;async function f(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await n(),p()||r()}catch{if(p())return;s.textContent=ya,s.dataset.state="error",s.hidden=!1}finally{o=!1,p()||(e.disabled=!1,e.textContent=c)}}}return e.addEventListener("click",()=>{f()}),{run:f}}var xa="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",La="The limit is from 2% to 80%.",Ea=5e3,$a=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function Pa(e,s,{save:t=U,openAbout:n=Ta,setTimer:r=(c,o)=>setTimeout(c,o),clearTimer:p=c=>clearTimeout(c)}={}){const c=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),f=e.querySelector("[data-processor-limit-hint]"),l=e.querySelector("[data-processor-limit-hints]"),h=e.querySelector("[data-processor-limit-note]");let y=null;const T=()=>{y!==null&&p(y),y=null,l?.classList?.remove("is-noting"),h&&(h.textContent="")},Y=()=>{h&&(y!==null&&p(y),l?.classList?.add("is-noting"),h.textContent=La,y=r(()=>{y=null,T()},Ea))};if(!c||!o)return;let F={processorUse:Ye(s?.processorUse),processorLimit:Ke(s?.processorLimit)};const N=()=>{const k=Xt(F);c.value=k.level,o.value=String(k.limit),o.disabled=!k.readsUse,f&&(f.textContent=$a[k.level])};N(),c.addEventListener("change",()=>{F={processorUse:Ye(c.value),processorLimit:null},T(),t(F),N()}),o.addEventListener("change",()=>{const k=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(k)&&(k<2||k>80)?Y():T(),F={...F,processorLimit:Ke(o.value)},t({processorLimit:F.processorLimit}),N()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",k=>{k.preventDefault(),n(e)})}function Ta(e){Me("about",oe().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),qa())}function Je(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function qa(){const e=document.getElementById("about-processor-use");if(e){Je(e);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const n=new MutationObserver(()=>{const p=document.getElementById("about-processor-use");p&&(r(),Je(p))});function r(){n.disconnect(),clearTimeout(t)}n.observe(s,{childList:!0,subtree:!0}),t=setTimeout(r,3e3)}function za(){const e=document.getElementById("modal-host")||document.body,s=e.querySelector?.("[data-settings-modal]");if(s){s.querySelector?.('[data-act="close"]')?.focus();return}const t=va();e.appendChild(t),t._activate?.()}export{ya as CLEAR_CACHE_FAILED,Xe as PRECACHE_CACHE_DISABLED_NOTE,Da as PRECACHE_POLL_MS,$a as PROCESSOR_LIMIT_HINTS,Ea as PROCESSOR_LIMIT_NOTE_MS,La as PROCESSOR_LIMIT_RANGE_TEXT,xa as PROCESSOR_USE_HINT,Ze as UPDATE_CHECK_FAILED,_a as bindClearCache,wa as bindLibraryPrecache,Pa as bindProcessorUse,Ca as bindUpdateCheck,Sa as formatPrecacheStatus,Ta as openProcessorAbout,za as openSettings};
