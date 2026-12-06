import{Aa as Pe,Fn as ut,H as pt,In as ft,L as S,Li as ht,Ln as mt,Ma as gt,Mi as bt,Mn as Le,Na as Qe,O as vt,Si as yt,U as kt,Ui as wt,W as be,Yr as St,_ as H,b as Ct,c as xt,ea as Xe,ja as _t,jn as Lt,ki as Je,m as Et,n as Pt,ni as qt,no as Tt,oa as qe,pa as $t,qn as Mt,r as At,s as It,t as Ft,ti as Rt,to as Nt,wa as Bt,wi as Ot}from"./state-CvEXisZy.js";import{n as Ne}from"./sources-K9lq4xym.js";import{Dt as zt,I as Be,S as Ut,_ as Dt,b as et,d as Oe,f as Ce,g as jt,h as tt,i as Ht,m as at,p as ze,v as Vt,x as Te,y as Wt}from"./index-ChGEQ78S.js";import{n as Z}from"./capture-client-Taj5-GIm.js";import{Nt as Gt,_t as Kt,dt as Yt}from"./visualizer-settings-hn8AqK75.js";import{n as Ue}from"./tuner-background-DAnFWA5I.js";import{C as De,b as je,y as He}from"./stream-quality-BCS7UeAR.js";import{d as Ve,f as We,n as Zt,p as Qt,r as Xt}from"./processor-budget-CxltLoGI.js";async function st(e,{ensurePlaylists:s=!1}={}){return s&&await qe(e),!H().favorites.length&&!Xe().length?{}:(ht().loaded||await Je({request:e}),bt())}async function Jt(e,s=Z){const t=e.include_images!==!1&&await st(s,{ensurePlaylists:e.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function ea(e){const s=new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:s.endsWith(".m3u8")?"hls":s.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(e.type)?"live":"on-demand",_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function Ge(e){if(!e.ok)throw new Error(e.error);return e}function ta(e,s){const t=new Set(H().favorites.map(l=>l.id)),i=[],d=[],p=[];for(const l of e.favorites){const h=l.destination_id;if(!h)throw new Error("The pack is missing a destination favorite ID.");t.has(h)||(i.push(ea({...l,id:h})),t.add(h)),d.push([h,l.categories]),p.push([h,e.favorite_names?.[l.id]||l.custom_name])}const o=It(i,{allOrNothing:!0});if(o.failed||o.leftOut||o.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=o.added,s.favorites_skipped=e.favorites.length-o.added;const n=new Set(e.categories);for(const[,l]of d)for(const h of l)n.add(h);const u=Ge(zt(n,d));s.categories=u.added,s.categories_skipped=u.skipped,s.names_skipped=Ge(Ut(p)).skipped}async function aa(e,s=Z){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Et())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,i]=await Promise.all([Ht(e),st(s)]),{names:d}=wt(),p=H().favorites.filter(l=>!Ct(l)).map(l=>({id:l.id,title:l.title,stream_url:l.stream_url,effective_main:Bt(l).main,custom_name:d.get(l.id)||l.custom_name||""}));let o,n;const u=[];try{o=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:p,picture_keys:i,favorite_room:Math.max(0,Ft-p.length)}}),n={...o.summary,favorites:0,categories:0},ta(o,n)}catch(l){u.push(l?.message||"Media pack import failed.")}finally{const[l,h]=await Promise.allSettled([qe(s,{refresh:!0}),Je({request:s,afterCurrent:!0})]);l.status==="rejected"&&u.push("Could not refresh playlists."),h.status==="rejected"?u.push("Could not refresh station images."):h.value?.problem&&u.push("Could not refresh station images: "+h.value.problem),n&&gt()}if(u.length){const l=n?nt({...o,summary:n}).replace(/\.?$/,". "):"";throw new Error(l+u.join(" "))}return{...o,summary:n}}var ce=["other reason","other reasons"],sa=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,s])=>e.map(t=>[t,s]))),de=(e,[s,t])=>e+" "+(e===1?s:t);function ia(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const s=new Map;for(const[o,n]of Object.entries(e)){const u=Number(n);if(!Number.isInteger(u)||u<=0)continue;const l=sa.get(o)??ce;s.set(l,(s.get(l)||0)+u)}const t=[...s].sort((o,n)=>(o[0]===ce)-(n[0]===ce)||n[1]-o[1]),i=t.slice(0,2).filter(([o])=>o!==ce),d=t.reduce((o,[,n])=>o+n,0)-i.reduce((o,[,n])=>o+n,0),p=i.map(([o,n])=>de(n,o));return d&&p.push(de(d,ce)),p.length?" ("+p.join(", ")+")":""}function it({omitted_urls:e,omitted_streams:s,promoted_backups:t,skipped_images:i,local_favorites:d,withheld_reasons:p,skipped_unsupported_favorites:o,withheld_images:n,omitted_logos:u}){const l=[];return d&&l.push(d+" local-file "+(d===1?"favorite":"favorites")+" left out"),o>0&&l.push(de(o,["unsupported favorite","unsupported favorites"])+" left out"),i&&l.push(i+" skipped "+(i===1?"image":"images")),n>0&&l.push(de(n,["withheld image","withheld images"])),u>0&&l.push(de(u,["omitted logo","omitted logos"])),e&&l.push(e+" withheld "+(e===1?"address":"addresses")+ia(p)),s&&l.push(s+" omitted "+(s===1?"entry":"entries")),t&&l.push(t+" promoted "+(t===1?"backup":"backups")),l.length?" "+l.join(", ")+".":""}function na(e){if(!e)return"";const s=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"image","images"]].filter(([t])=>t>0).map(([t,i,d])=>t+" "+(t===1?i:d));return s.length?" Included "+s.join(", ")+".":""}function nt({name:e,summary:s,...t}){const i=[[s.playlists,"playlist","playlists"],[s.favorites,"favorite","favorites"],[s.categories,"category","categories"],[s.images,"image","images"]].map(([o,n,u])=>"+"+o+" "+(o===1?n:u)).join(", "),d=(s.playlists_skipped||0)+(s.favorites_skipped||0),p=[];return s.categories_skipped&&p.push(s.categories_skipped+(s.categories_skipped===1?" category":" categories")+" skipped at the limit"),s.names_skipped&&p.push(s.names_skipped+(s.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+i+(d?" ("+d+" duplicate"+(d===1?"":"s")+" skipped)":"")+(p.length?" ("+p.join(", ")+")":"")+it(t)}function oa(e,{list:s=qe,flush:t=Pe,create:i=Jt,importFile:d=aa,openFolder:p=Te}={}){const o=e.querySelector("[data-media-packs]"),n=o.querySelector("dialog"),u=n.querySelector("form"),l=o.querySelector('[role="status"]'),h=o.querySelector("[data-pack-folder]"),b=o.querySelector('input[type="file"]'),y=o.querySelector("[data-pack-export]"),F=o.querySelector("[data-pack-import]"),C=u.querySelector(".pack-dialog-error"),x=u.querySelector('[type="submit"]'),w=n.querySelector("[data-pack-cancel]"),O=x.textContent;function z(f,k){l.dataset.state="error",l.textContent=f,n.open?(C.textContent=f,C.hidden=!1,k?k.focus():C.scrollIntoView?.({block:"nearest"})):l.scrollIntoView?.({block:"nearest"})}async function _(f){if(!y.disabled){y.disabled=F.disabled=!0,h.hidden=!0,delete l.dataset.state,C.hidden=!0;try{await f()}catch(k){z(k?.message||"Media pack operation failed.")}finally{y.disabled=F.disabled=!1}}}y.addEventListener("click",()=>_(async()=>{l.textContent="Loading playlists...";const f=await s();if(!o.isConnected)return;const k=u.querySelector("[data-pack-playlists]");k.replaceChildren(),k.parentElement.hidden=!f.length;for(const L of f){const M=document.createElement("label"),E=document.createElement("input");E.type="checkbox",E.name="playlist",E.value=L.id,E.checked=!0,M.append(E,document.createTextNode(L.name)),k.append(M)}u.elements.packName.value.trim()||(u.elements.packName.value=f.length===1&&f[0].name?.trim()||"My Media Pack"),l.textContent="",n.showModal(),u.elements.packName.focus()})),n.addEventListener("close",()=>(h.hidden?y:h).focus()),n.addEventListener("cancel",f=>{x.disabled&&f.preventDefault()}),w.addEventListener("click",()=>{w.disabled||n.close()}),u.addEventListener("submit",f=>{if(f.preventDefault(),x.disabled||!n.open)return;const k=new FormData(u),L=String(k.get("packName")||"").trim();if(!L)return z("Enter a pack name.",u.elements.packName);const M=k.getAll("type");if(!M.length)return z("Choose at least one media type.",u.querySelector('[name="type"]'));_(async()=>{w.disabled=x.disabled=!0,x.textContent=l.textContent="Exporting media pack...";try{const E=await t();if(!E?.saved)throw new Error(E?.error?.message||"Could not save your latest profile before exporting.");const T=await i({name:L,description:k.get("description"),media_types:M,playlist_ids:k.getAll("playlist"),include_favorites:k.has("favorites"),include_images:k.has("images")});if(!T?.filename||!T.path)throw new Error("The app did not confirm where the pack was saved.");l.textContent="Saved "+T.filename+" in app downloads ("+T.path+")."+na(T.summary)+it(T),h.hidden=!1,n.close(),l.scrollIntoView?.({block:"nearest"})}finally{w.disabled=x.disabled=!1,x.textContent=O}})}),F.addEventListener("click",()=>b.click()),b.addEventListener("change",()=>{const f=b.files[0];b.value="",f&&_(async()=>{l.textContent="Importing media pack...",l.textContent=nt(await d(f))})}),h.addEventListener("click",async()=>{try{await p()}catch(f){z(f?.message||"Could not open the downloads folder.")}})}var ra="/api/v1/backup/create",la="Back up my data",ca="Creating backup…",da="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",ua="Backup failed: the backup could not be created.";function ot(e={}){return Z(ra,{...e,method:"POST",body:{}})}function xe(e){const s=Number(e);return Number.isInteger(s)&&s>0?s:0}function _e(e,s,t){return`${e} ${e===1?s:t}`}function pa(e){const s=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let i=`Backup saved: ${s} (${_e(xe(t.favorites),"favorite","favorites")}, ${_e(xe(t.playlists),"playlist","playlists")})`;const d=xe(t.favorites_skipped);return d&&(i+=`. ${_e(d,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${d===1?"it":"them"} out`),i}var Ee=class extends Error{constructor(e){super(da),this.name="BackupFlushError",this.cause=e}};async function fa({flush:e=Pe,create:s=ot,suspend:t=Qe}={}){const i=t();try{let d;try{d=await e()}catch(p){throw new Ee(p)}if(d?.saved!==!0)throw new Ee(null);return await s()}finally{i()}}function ha(e){if(e instanceof Ee)return e.message;const s=typeof e?.message=="string"?e.message.trim():"";return s?`Backup failed: ${s}`:ua}function ma({button:e,status:s,openButton:t,flush:i=Pe,create:d=ot,openFolder:p=Te,isDisposed:o=()=>!1}){let n=!1;t.hidden=!0;function u(b,y){s.textContent=b,s.dataset.state=y}async function l(){if(!n){n=!0,e.disabled=!0,e.textContent=ca,t.hidden=!0,u("","checking");try{const b=await fa({flush:i,create:d});if(o())return;u(pa(b),"ready"),t.hidden=!1}catch(b){if(o())return;u(ha(b),"error")}finally{n=!1,o()||(e.disabled=!1,e.textContent=la)}}}async function h(){t.disabled=!0;try{await p()}catch(b){if(o())return;u(`The folder could not be opened: ${typeof b?.message=="string"&&b.message.trim()?b.message.trim():"it is not available."}`,"error")}finally{o()||(t.disabled=!1)}}return e.addEventListener("click",()=>{l()}),t.addEventListener("click",()=>{h()}),{backUp:l,open:h}}var ga={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},rt="0.2.22";function ba(){const e=H(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${Mt.map(({id:a,label:r})=>`<option value="${a}">${r}</option>`).join("")}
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
              ${Pt.map(a=>`<option value="${a}">${At[a]}</option>`).join("")}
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
              ${ut.map(a=>`<option value="${a}">${ft[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${Ue.label}</label>
              <span class="description">${Ue.description}</span>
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
            ${Object.entries(Lt).map(([a,r])=>`
              <div class="row">
                <label for="settings-tab-${a}">${r}</label>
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
              ${Object.entries(St).map(([a,r])=>`<option value="${a}">${r}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,r)=>{const m=-12+r;return`<option value="${m}">${m>0?"+":""}${m} dB</option>`}).join("")}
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
                  ${He.map(a=>`<li><strong>${je[a]}</strong>: ${ga[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${He.map(a=>`<option value="${a}">${je[a]}</option>`).join("")}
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
              (${Oe}). This GPL build is downloaded only after confirmation, verified against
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
          ${Ne.map(a=>`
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
                  ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([a,r])=>`<label><input type="checkbox" name="type" value="${a}" checked /> ${r}</label>`).join("")}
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
              <span id="settings-station-images-note" class="description">${yt}</span>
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
              <span class="description backup-status" data-update-status role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="check-updates">Check for updates</button>
              <a class="btn btn-primary" data-update-link href="https://github.com/aivrar/Open-Media-Explorer/releases/latest" target="_blank" rel="noreferrer" hidden>View release</a>
            </div>
          </div>
          <div style="font-size: 13px; color: var(--text-dim); line-height: 1.55;">
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${rt} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${Ne.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const i=t.querySelector('select[data-field="theme"]');i.value=e.settings.theme,i.addEventListener("change",()=>S({theme:i.value}));const d=t.querySelector('select[data-field="defaultMode"]');d.value=e.settings.defaultMode,d.addEventListener("change",()=>S({defaultMode:d.value}));const p=t.querySelector('select[data-field="libraryCardSize"]');p.value=vt(e.settings.libraryCardSize),p.addEventListener("change",()=>S({libraryCardSize:p.value}));const o=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');o.checked=e.settings.hideFavoriteMoveButtons===!0,o.addEventListener("change",()=>S({hideFavoriteMoveButtons:o.checked}));const n=t.querySelector('select[data-field="tunerCardSize"]');n.value=mt(e.settings.tunerCardSize),n.addEventListener("change",()=>S({tunerCardSize:n.value}));const u=t.querySelectorAll("input[data-show-tab]"),l=t.querySelector('[data-act="processor-about"]');function h(a){for(const r of u)r.checked=Le(r.dataset.showTab,a);l.hidden=!Le("about",a)}h(e.settings);for(const a of u)a.disabled||a.addEventListener("change",()=>S({tabsShown:{...H().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const b=be("settings-change",h),y=t.querySelector('input[data-field="tunerVisualizerBackground"]');let F=null;y&&(y.checked=e.settings.tunerVisualizerBackground===!0,y.addEventListener("change",()=>S({tunerVisualizerBackground:y.checked})),F=be("settings-change",a=>{y.checked=a.tunerVisualizerBackground===!0}));const C=t.querySelector('input[data-field="soundMeter"]');C.checked=e.settings.soundMeter!==!1,C.addEventListener("change",()=>S({soundMeter:C.checked}));const x=t.querySelector('select[data-field="bestStreamMode"]');x.value=De(e.settings),x.addEventListener("change",()=>S({bestStreamMode:De({bestStreamMode:x.value})}));const w=t.querySelector('[data-field="volumeLevelling"]'),O=t.querySelector('[data-field="levellingPreamp"]'),z=t.querySelector("[data-levelling-preamp]"),_=t.querySelector("#night-mode"),f=t.querySelector("#night-schedule"),k=t.querySelector("#night-start"),L=t.querySelector("#night-end");_.addEventListener("change",()=>S(Tt(H().settings,_.checked))),f.addEventListener("change",()=>S({loudnessScheduleEnabled:f.checked,loudnessOverrideUntil:0}));for(const[a,r]of[[k,"loudnessScheduleStart"],[L,"loudnessScheduleEnd"]])a.addEventListener("change",()=>S({[r]:a.value,loudnessOverrideUntil:0}));const M=be("loudness-change",a=>{_.checked=a});function E(a){_.checked=Nt(a).enabled,f.checked=a.loudnessScheduleEnabled,k.value=a.loudnessScheduleStart,L.value=a.loudnessScheduleEnd,k.disabled=L.disabled=!f.checked,w.value=Rt(a),O.value=String(qt(a)),z.hidden=w.value==="off"}E(e.settings);const T=be("settings-change",E);w.addEventListener("change",()=>S({volumeLevelling:w.value})),O.addEventListener("change",()=>S({levellingPreamp:Number(O.value)})),Pa(t,e.settings);const v=t.querySelector('input[data-field="showTechnicalDetails"]');v.checked=e.settings.showTechnicalDetails===!0,v.addEventListener("change",()=>S({showTechnicalDetails:v.checked}));const I=t.querySelector('input[data-field="showExplicitContent"]');I.checked=e.settings.showExplicitContent===!0,I.addEventListener("change",()=>pt(I.checked));const U=t.querySelector('input[data-field="recordingEnabled"]');U.checked=e.settings.recordingEnabled!==!1;const V=t.querySelector('select[data-field="recordingQuality"]');V.value=e.settings.recordingQuality,V.disabled=!U.checked,U.addEventListener("change",()=>{V.disabled=!U.checked,S({recordingEnabled:U.checked})}),V.addEventListener("change",()=>S({recordingQuality:V.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>kt(a.dataset.source,a.checked));const R=t.querySelector("[data-ffmpeg-destination]"),se=t.querySelector("[data-ffmpeg-summary]"),W=t.querySelector("[data-ffmpeg-state]"),Q=t.querySelector("[data-ffmpeg-detail]"),A=t.querySelector("[data-ffmpeg-progress]"),X=t.querySelector("[data-ffmpeg-progress-bar]"),G=t.querySelector('[data-act="ffmpeg-install"]'),J=t.querySelector('[data-act="ffmpeg-repair"]'),ee=t.querySelector('[data-act="ffmpeg-cancel"]'),K=t.querySelector('[data-act="ffmpeg-remove"]'),te=t.querySelector("[data-ffmpeg-destination-note]"),ue=t.querySelector("[data-runtime-portable]"),c=t.querySelector("[data-runtime-downloads]"),P=t.querySelector("[data-runtime-tools]"),q=t.querySelector("[data-runtime-writable]"),ae=t.querySelector('[data-act="open-downloads"]'),ie=t.querySelector("#settings-server-port"),ve=t.querySelector('[data-act="save-server-port"]'),$=t.querySelector("[data-server-port-status]");let pe=0,ye=null,g=!1;function fe(){return R.value}function $e(a){const r=fe()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${ze} from ${Ce}?

Download size: ${Oe}.
Destination: ${r}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function ke(a){if(g)return;ye=a;const r=a.state==="installing",m=a.state.charAt(0).toUpperCase()+a.state.slice(1);W.textContent!==m&&(W.textContent=m),W.dataset.state=a.state,se.textContent=a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.actionable_reason||a.error?.message||"A capable FFmpeg toolchain is not available.",Q.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),A.hidden=!r,X.style.width=`${Math.round((a.progress||0)*100)}%`,G.disabled=r,R.disabled=r,J.hidden=r||!["error","cancelled"].includes(a.state),ee.hidden=!r,K.hidden=!(a.managed&&["portable","LocalAppData"].includes(a.source))||r,r&&lt()}function Me(a){g||(W.textContent="Unavailable",W.dataset.state="error",se.textContent=a?.message||"FFmpeg status could not be checked.")}async function Ae(){window.clearTimeout(pe);try{const a=await tt();g||ke(a)}catch(a){g||Me(a)}}function lt(){window.clearTimeout(pe),g||(pe=window.setTimeout(Ae,750))}async function he(a){for(const r of[G,J,ee,K])r.disabled=!0;try{const r=await a();g||ke(r)}catch(r){g||Me(r)}finally{if(g)return;const r=ye?.state==="installing";G.disabled=r,R.disabled=r,J.disabled=!1,ee.disabled=!1,K.disabled=!1}}G.addEventListener("click",()=>{confirm($e("Install"))&&he(()=>et(fe()))}),J.addEventListener("click",()=>{confirm($e("Repair"))&&he(()=>Vt(fe()))}),ee.addEventListener("click",()=>he(()=>at())),K.addEventListener("click",()=>{const a=ye?.source;["portable","LocalAppData"].includes(a)&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(R.value=a,he(()=>Dt(a)))}),ve.addEventListener("click",async()=>{const a=Number(ie.value);if(!Number.isInteger(a)||a<1024||a>65535){$.textContent="Enter a whole port number from 1024 through 65535.",$.dataset.state="error",ie.focus();return}ve.disabled=!0,$.textContent="Saving your profile and local server port…",$.dataset.state="checking";const r=Qe();try{await _t();const m=await Wt(a),j=Number(m?.next_launch_port);ie.value=Number.isInteger(j)?String(j):String(a),$.textContent=`Saved port ${ie.value}. Restart World Media to use it.`,$.dataset.state="ready"}catch(m){$.textContent=m?.message||"Local server port could not be saved.",$.dataset.state="error"}finally{r(),g||(ve.disabled=!1)}}),jt().then(a=>{if(g)return;ue.textContent=a.portable_root,c.textContent=a.downloads_root,P.textContent=a.tools_root,q.textContent=a.portable_writable?"Portable writable":"Portable read-only",q.dataset.state=a.portable_writable?"ready":"error";const r=Number.isInteger(a.server_port)?a.server_port:null,m=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;m&&(ie.value=String(m)),r&&m?($.textContent=r===m?`Using local port ${r}.`:`Using local port ${r}; port ${m} is saved for next launch.`,$.dataset.state="ready"):($.textContent="Local server port unavailable.",$.dataset.state="error"),a.portable_writable?te.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(R.value="LocalAppData",te.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{g||(ue.textContent="Unavailable",c.textContent="Unavailable",P.textContent="Unavailable",q.textContent="Runtime status unavailable",q.dataset.state="error",te.textContent="Choose a destination; writability is verified before download.",$.textContent="Local server port unavailable.",$.dataset.state="error")}),ae.addEventListener("click",async()=>{ae.disabled=!0;try{if(await Te(),g)return;q.textContent="Downloads folder opened",q.dataset.state="ready"}catch(a){if(g)return;q.textContent=a?.message||"Downloads folder could not be opened",q.dataset.state="error"}finally{g||(ae.disabled=!1)}}),oa(t),ma({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>g}),Ot({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>$t()?[...H().favorites,...Xe()].map(a=>a?.title):null,isDisposed:()=>g}),Ae();const ct=Sa({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),check:({signal:a})=>Z("/api/v1/updates/check",{method:"GET",signal:a}),isDisposed:()=>g});Ca({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:xt,onDone:()=>ge(),isDisposed:()=>g});const D=t.querySelector("[data-cache-save]"),Y=t.querySelector("[data-cache-refresh]"),ne=t.querySelector("[data-cache-age]"),oe=t.querySelector("[data-cache-size]"),N=t.querySelector("[data-cache-status]"),re=t.querySelector('[data-act="purge-cache"]'),Ie=[D,Y,ne,oe].filter(Boolean);for(const a of Ie)a.disabled=!0;let B=0;const le=a=>{const r=Number(a)||0;return r<1024?`${r} B`:r<1048576?`${(r/1024).toFixed(1)} KB`:`${(r/1048576).toFixed(1)} MB`},we=(a,r="")=>{if(g||!a)return;const m=a.policy||{};D&&typeof m.save_caches=="boolean"&&(D.checked=m.save_caches),Y&&m.catalog_refresh_hours!=null&&(Y.value=String(m.catalog_refresh_hours)),Y&&typeof m.save_caches=="boolean"&&(Y.disabled=!m.save_caches),ne&&m.max_age_days!=null&&(ne.value=String(m.max_age_days)),oe&&m.max_size_mb!=null&&(oe.value=String(m.max_size_mb));const j=`${le(a.total_bytes)} cached (App & artwork: ${le(a.app_cache_bytes)} · Browser: ${le(a.browser_cache_bytes)}).`;N&&(N.textContent=r?`${r} ${j}`:j),Se.syncSaveCachesState()},Fe=async()=>{const a=++B;try{const r=await Z("/api/v1/cache/status");if(g||a!==B)return;for(const m of Ie)m.disabled=!1;we(r)}catch{!g&&a===B&&N&&(N.textContent="Cache status unavailable.")}},me=async()=>{const a=++B;try{const r=await Z("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!D?.checked,catalog_refresh_hours:Number(Y?.value??6),max_age_days:Number(ne?.value||0),max_size_mb:Number(oe?.value||0)}});if(g||a!==B)return;D?.checked||Be();const m=r?.removed_files>0?`Pruned ${r.removed_files} files (${le(r.freed_bytes)}).`:"Policy saved.";we(r?.stats,m)}catch{!g&&a===B&&N&&(N.textContent="Could not update cache settings.")}};D?.addEventListener("change",me),Y?.addEventListener("change",me),ne?.addEventListener("change",me),oe?.addEventListener("change",me),re?.addEventListener("click",async()=>{if(!re||re.disabled)return;const a=++B;re.disabled=!0,N&&(N.textContent="Purging disposable cache...");try{const r=await Z("/api/v1/cache/purge",{method:"POST",body:{}});if(g||a!==B)return;Be(),we(r?.stats,`Purged ${r?.removed_files||0} files (${le(r?.freed_bytes||0)}).`)}catch{!g&&a===B&&N&&(N.textContent="Could not purge disposable cache.")}finally{g||(re.disabled=!1)}});const Se=wa({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),isSaveCachesEnabled:()=>D?!!D.checked:!0,getDestination:()=>fe(),onFfmpegStatus:a=>{!g&&a&&ke(a)},onFinished:()=>{g||Fe()},isDisposed:()=>g});Fe(),Se.refresh();const Re=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),ge();return}if(a.key!=="Tab")return;const r=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(dt=>dt.getClientRects().length>0);if(!r.length)return;const m=r[0],j=r[r.length-1];a.shiftKey&&document.activeElement===m?(a.preventDefault(),j.focus()):!a.shiftKey&&document.activeElement===j&&(a.preventDefault(),m.focus())};function ge(){if(g)return;g=!0,ct.cancel(),Se.destroy(),window.clearTimeout(pe),F?.(),b(),T(),M();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",Re),s?.focus&&s.focus()}return t.querySelector('[data-act="close"]').addEventListener("click",ge),t.addEventListener("click",a=>{a.target===t&&ge()}),document.addEventListener("keydown",Re),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var va="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Ke="Could not check for updates right now. Try again later.",Ye='Enable "Save caches on disk" above before preparing your library.',ya=1500;function ka(e){if(!e||typeof e!="object")return"";const s=e.phase||"idle";if(s==="scanning")return"Scanning local folders...";if(s==="artwork"){const t=Number(e.art_total||0),i=Number(e.art_done||0);return t>0?`Caching artwork (${i.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(s==="waveforms"){const t=Number(e.waveforms_total||0),i=Number(e.waveforms_done||0);return t>0?`Building waveforms (${i.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(s==="done"){if(Number(e.art_total||0)+Number(e.waveforms_total||0)===0&&e.message)return e.message;const t=Number(e.art_cached||0),i=Number(e.waveforms_cached||0),d=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),p=t===1?"thumbnail":"thumbnails",o=i===1?"waveform":"waveforms";let n=`Ready -- cached ${t.toLocaleString("en-US")} ${p} and ${i.toLocaleString("en-US")} ${o}`;if(d>0&&(n+=` (${d.toLocaleString("en-US")} already cached)`),n+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))n+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return n}return s==="cancelled"?e.message||"Library preparation cancelled.":s==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function wa({startButton:e,cancelButton:s,progress:t,statusEl:i,isSaveCachesEnabled:d=()=>!0,getDestination:p=()=>"portable",getFfmpegStatus:o=tt,startFfmpegInstall:n=et,cancelFfmpegInstall:u=at,getPrecacheStatus:l=Kt,startPrecache:h=Gt,cancelPrecache:b=Yt,onFfmpegStatus:y=null,onFinished:F=null,pollMs:C=ya,ffmpegPollMs:x=750,setTimer:w=(_,f)=>typeof window<"u"?window.setTimeout(_,f):setTimeout(_,f),clearTimer:O=_=>typeof window<"u"?window.clearTimeout(_):clearTimeout(_),isDisposed:z=()=>!1}={}){if(!e||!i)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},destroy:()=>{}};let _=!1,f=!1,k=!1,L=!1,M=null,E=null,T=null;const v=()=>_||z();function I(){M!==null&&(O(M),M=null)}function U(){if(E!==null&&(O(E),E=null),T){const c=T;T=null,c()}}function V(c){return new Promise(P=>{T=P,E=w(()=>{E=null,T=null,P()},c)})}function R(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function se(c,P){if(!t)return;t.hidden=!1;const q=Math.max(1,Number(P)||1),ae=Math.max(0,Math.min(Number(c)||0,q));t.max=q,t.value=ae,t.setAttribute("value",String(ae))}function W(){t&&(t.hidden=!0)}function Q(){if(v()||f)return;const c=!!d();e.disabled=!c,c?i.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(i.textContent="",delete i.dataset.state):(i.textContent=Ye,delete i.dataset.state)}function A(c){v()||(c?(e.disabled=!0,s&&(s.hidden=!1,s.disabled=!1)):(e.disabled=!d(),s&&(s.hidden=!0,s.disabled=!1),W()))}function X(c){if(v()||!c)return;const P=!!c.running;f=P,i.textContent=ka(c),c.phase==="error"?i.dataset.state="error":delete i.dataset.state,P?(A(!0),(c.phase==="artwork"||c.phase==="waveforms")&&Number(c.total)>0?se(c.done,c.total):R(),G()):(I(),A(!1),!d()&&c.phase==="idle"&&Q(),(c.phase==="done"||c.phase==="cancelled"||c.phase==="error")&&F?.(c))}function G(){I(),!v()&&(M=w(()=>{M=null,J()},C))}async function J(){if(!v())try{const c=await l();if(v())return;X(c)}catch(c){if(v())return;f=!1,I(),A(!1),i.textContent=c?.message||"Could not read library preparation status.",i.dataset.state="error"}}async function ee(){if(!v()){Q();try{const c=await l();if(v()||!c)return;c.running?X(c):Q()}catch{}}}async function K(){if(!(f||v())){if(!d()){e.disabled=!0,i.textContent=Ye,i.dataset.state="error";return}f=!0,L=!1,k=!1,I(),A(!0),R(),delete i.dataset.state,i.textContent="Checking FFmpeg...";try{let c=await o();if(v())return;if(c&&y?.(c),L){f=!1,A(!1),i.textContent="Library preparation cancelled.";return}if(c?.state!=="ready"){if(k=!0,c?.state!=="installing"){if(i.textContent="Installing FFmpeg...",c=await n(p()),v())return;c&&y?.(c)}for(;!v()&&!L&&c?.state==="installing";){const q=Math.round((Number(c.progress)||0)*100);if(q>0?(se(q,100),i.textContent=`Installing FFmpeg (${q}%)...`):(R(),i.textContent="Installing FFmpeg..."),await V(x),v()||L)break;if(c=await o(),v())return;c&&y?.(c)}if(k=!1,v())return;if(L||c?.state==="cancelled"){f=!1,A(!1),i.textContent="Library preparation cancelled.";return}if(c?.state!=="ready"){f=!1,A(!1),i.textContent=c?.error?.message||c?.actionable_reason||"FFmpeg installation failed.",i.dataset.state="error";return}}if(L){f=!1,A(!1),i.textContent="Library preparation cancelled.";return}R(),i.textContent="Scanning local folders...";const P=await h();if(v())return;X(P)}catch(c){if(k=!1,v())return;f=!1,I(),A(!1),i.textContent=c?.message||"Library preparation could not start.",i.dataset.state="error"}}}async function te(){if(!(!f||v())){L=!0,I(),U(),s&&(s.disabled=!0),i.textContent="Cancelling...";try{if(k){const P=await u();if(!v()&&P&&y?.(P),k=!1,v())return;f=!1,A(!1),i.textContent="Library preparation cancelled.";return}const c=await b();if(v())return;c?.running?G():X(c||{running:!1,phase:"cancelled",message:"Library preparation cancelled."})}catch(c){if(v())return;f=!1,A(!1),i.textContent=c?.message||"Could not cancel library preparation.",i.dataset.state="error"}}}function ue(){_=!0,I(),U()}return e.addEventListener("click",()=>{K()}),s?.addEventListener("click",()=>{te()}),{start:K,cancel:te,refresh:ee,syncSaveCachesState:Q,destroy:ue}}function Sa({button:e,status:s,link:t,check:i,isDisposed:d=()=>!1}){if(!e||!s)return{run:async()=>{},cancel:()=>{}};const p=e.textContent;let o=!1,n=null;function u(){n?.abort(),n=null}async function l(){if(!o){o=!0,n=new AbortController,e.disabled=!0,e.textContent="Checking…",s.textContent="Checking GitHub for the latest release…",delete s.dataset.state,t&&(t.hidden=!0);try{const h=await i({signal:n.signal});if(d()||n?.signal.aborted)return;const b=h?.current_version||rt,y=h?.latest_version||"";h?.update_available&&y?(s.textContent=`Update available: v${y} (you have v${b}).`,s.dataset.state="ok",t&&(t.href=typeof h.release_url=="string"&&h.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?h.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1)):y?(s.textContent=`You are up to date (v${b}).`,s.dataset.state="ok"):(s.textContent=Ke,s.dataset.state="error")}catch{if(d()||n?.signal.aborted)return;s.textContent=Ke,s.dataset.state="error"}finally{o=!1,n=null,d()||(e.disabled=!1,e.textContent=p)}}}return e.addEventListener("click",()=>{l()}),{run:l,cancel:u}}function Ca({button:e,status:s,confirmClear:t,clear:i,onDone:d,isDisposed:p=()=>!1}){const o=e.textContent;let n=!1;async function u(){if(!(n||!t())){n=!0,e.disabled=!0,e.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await i(),p()||d()}catch{if(p())return;s.textContent=va,s.dataset.state="error",s.hidden=!1}finally{n=!1,p()||(e.disabled=!1,e.textContent=o)}}}return e.addEventListener("click",()=>{u()}),{run:u}}var xa="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",_a="The limit is from 2% to 80%.",La=5e3,Ea=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function Pa(e,s,{save:t=S,openAbout:i=qa,setTimer:d=(o,n)=>setTimeout(o,n),clearTimer:p=o=>clearTimeout(o)}={}){const o=e.querySelector('select[data-field="processorUse"]'),n=e.querySelector('input[data-field="processorLimit"]'),u=e.querySelector("[data-processor-limit-hint]"),l=e.querySelector("[data-processor-limit-hints]"),h=e.querySelector("[data-processor-limit-note]");let b=null;const y=()=>{b!==null&&p(b),b=null,l?.classList?.remove("is-noting"),h&&(h.textContent="")},F=()=>{h&&(b!==null&&p(b),l?.classList?.add("is-noting"),h.textContent=_a,b=d(()=>{b=null,y()},La))};if(!o||!n)return;let C={processorUse:We(s?.processorUse),processorLimit:Ve(s?.processorLimit)};const x=()=>{const w=Qt(C);o.value=w.level,n.value=String(w.limit),n.disabled=!w.readsUse,u&&(u.textContent=Ea[w.level])};x(),o.addEventListener("change",()=>{C={processorUse:We(o.value),processorLimit:null},y(),t(C),x()}),n.addEventListener("change",()=>{const w=String(n.value??"").trim()===""?NaN:Number(n.value);Number.isFinite(w)&&(w<2||w>80)?F():y(),C={...C,processorLimit:Ve(n.value)},t({processorLimit:C.processorLimit}),x()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",w=>{w.preventDefault(),i(e)})}function qa(e){Le("about",H().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),Ta())}function Ze(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function Ta(){const e=document.getElementById("about-processor-use");if(e){Ze(e);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const i=new MutationObserver(()=>{const p=document.getElementById("about-processor-use");p&&(d(),Ze(p))});function d(){i.disconnect(),clearTimeout(t)}i.observe(s,{childList:!0,subtree:!0}),t=setTimeout(d,3e3)}function Oa(){const e=document.getElementById("modal-host")||document.body,s=e.querySelector?.("[data-settings-modal]");if(s){s.querySelector?.('[data-act="close"]')?.focus();return}const t=ba();e.appendChild(t),t._activate?.()}export{va as CLEAR_CACHE_FAILED,Ye as PRECACHE_CACHE_DISABLED_NOTE,ya as PRECACHE_POLL_MS,Ea as PROCESSOR_LIMIT_HINTS,La as PROCESSOR_LIMIT_NOTE_MS,_a as PROCESSOR_LIMIT_RANGE_TEXT,xa as PROCESSOR_USE_HINT,Ke as UPDATE_CHECK_FAILED,Ca as bindClearCache,wa as bindLibraryPrecache,Pa as bindProcessorUse,Sa as bindUpdateCheck,ka as formatPrecacheStatus,qa as openProcessorAbout,Oa as openSettings};
