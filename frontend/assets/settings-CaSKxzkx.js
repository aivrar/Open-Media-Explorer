import{Ca as nt,Fn as rt,H as lt,In as ct,Ja as dt,L as k,Li as ut,Ln as pt,Mi as ht,Mn as ge,O as ft,Sa as ye,Si as vt,Ta as Ve,U as mt,Ui as gt,W as oe,Yr as bt,Zi as We,_ as A,b as yt,c as kt,ga as St,jn as wt,ki as Ge,m as Et,n as Ct,ni as _t,qa as xt,qn as Lt,r as qt,s as Tt,sa as Pt,t as $t,ta as ke,ti as Mt,wa as At,wi as Bt}from"./state-CWgVggxm.js";import{n as Me}from"./sources-1x-FhCnu.js";import{Ct as It,I as Ae,S as Rt,_ as Ft,b as zt,d as Be,f as fe,g as Ot,h as Nt,i as Ut,m as Dt,p as Ie,v as jt,x as Se,y as Ht}from"./index-Cb93MCHI.js";import{n as R}from"./capture-client-Taj5-GIm.js";import{n as Re}from"./tuner-background-DAnFWA5I.js";import{C as Fe,b as ze,y as Oe}from"./stream-quality-BCS7UeAR.js";import{d as Ne,f as Ue,n as Vt,p as Wt,r as Gt}from"./processor-budget-CxltLoGI.js";async function Ke(t,{ensurePlaylists:s=!1}={}){return s&&await ke(t),!A().favorites.length&&!We().length?{}:(ut().loaded||await Ge({request:t}),ht())}async function Kt(t,s=R){const a=t.include_images!==!1&&await Ke(s,{ensurePlaylists:t.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:a&&Object.keys(a).length?{...t,picture_keys:a}:t})}function Yt(t){const s=new URL(t.stream_url).pathname.toLowerCase(),a=["radio","audio"].includes(t.type);return{id:t.id,title:t.title,source:t.source,type:t.type,stream_url:t.stream_url,content_rating:t.content_rating,stream_kind:s.endsWith(".m3u8")?"hls":s.endsWith(".mpd")?"dash":a?"audio":"video",delivery:["radio","tv"].includes(t.type)?"live":"on-demand",_extra:{artworkUrl:t.artwork_url,playlistName:t.playlist_name,backupStreamUrls:t.backup_urls}}}function De(t){if(!t.ok)throw new Error(t.error);return t}function Zt(t,s){const a=new Set(A().favorites.map(r=>r.id)),u=[],c=[],d=[];for(const r of t.favorites){const p=r.destination_id;if(!p)throw new Error("The pack is missing a destination favorite ID.");a.has(p)||(u.push(Yt({...r,id:p})),a.add(p)),c.push([p,r.categories]),d.push([p,t.favorite_names?.[r.id]||r.custom_name])}const n=Tt(u,{allOrNothing:!0});if(n.failed||n.leftOut||n.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=n.added,s.favorites_skipped=t.favorites.length-n.added;const o=new Set(t.categories);for(const[,r]of c)for(const p of r)o.add(p);const l=De(It(o,c));s.categories=l.added,s.categories_skipped=l.skipped,s.names_skipped=De(Rt(d)).skipped}async function Qt(t,s=R){if(!t||!/\.zip$/i.test(t.name))throw new Error("Choose a media pack .zip file.");if(!t.size)throw new Error("The chosen ZIP file is empty.");if(t.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Et())throw new Error("Your saved favorites must finish loading before importing a pack.");const[a,u]=await Promise.all([Ut(t),Ke(s)]),{names:c}=gt(),d=A().favorites.filter(r=>!yt(r)).map(r=>({id:r.id,title:r.title,stream_url:r.stream_url,effective_main:St(r).main,custom_name:c.get(r.id)||r.custom_name||""}));let n,o;const l=[];try{n=await s("/api/v1/packs/import",{method:"POST",body:{data:a,local_favorites:d,picture_keys:u,favorite_room:Math.max(0,$t-d.length)}}),o={...n.summary,favorites:0,categories:0},Zt(n,o)}catch(r){l.push(r?.message||"Media pack import failed.")}finally{const[r,p]=await Promise.allSettled([ke(s,{refresh:!0}),Ge({request:s,afterCurrent:!0})]);r.status==="rejected"&&l.push("Could not refresh playlists."),p.status==="rejected"?l.push("Could not refresh station images."):p.value?.problem&&l.push("Could not refresh station images: "+p.value.problem),o&&At()}if(l.length){const r=o?Ze({...n,summary:o}).replace(/\.?$/,". "):"";throw new Error(r+l.join(" "))}return{...n,summary:o}}var Y=["other reason","other reasons"],Xt=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([t,s])=>t.map(a=>[a,s]))),Z=(t,[s,a])=>t+" "+(t===1?s:a);function Jt(t){if(!t||typeof t!="object"||Array.isArray(t))return"";const s=new Map;for(const[n,o]of Object.entries(t)){const l=Number(o);if(!Number.isInteger(l)||l<=0)continue;const r=Xt.get(n)??Y;s.set(r,(s.get(r)||0)+l)}const a=[...s].sort((n,o)=>(n[0]===Y)-(o[0]===Y)||o[1]-n[1]),u=a.slice(0,2).filter(([n])=>n!==Y),c=a.reduce((n,[,o])=>n+o,0)-u.reduce((n,[,o])=>n+o,0),d=u.map(([n,o])=>Z(o,n));return c&&d.push(Z(c,Y)),d.length?" ("+d.join(", ")+")":""}function Ye({omitted_urls:t,omitted_streams:s,promoted_backups:a,skipped_images:u,local_favorites:c,withheld_reasons:d,skipped_unsupported_favorites:n,withheld_images:o,omitted_logos:l}){const r=[];return c&&r.push(c+" local-file "+(c===1?"favorite":"favorites")+" left out"),n>0&&r.push(Z(n,["unsupported favorite","unsupported favorites"])+" left out"),u&&r.push(u+" skipped "+(u===1?"image":"images")),o>0&&r.push(Z(o,["withheld image","withheld images"])),l>0&&r.push(Z(l,["omitted logo","omitted logos"])),t&&r.push(t+" withheld "+(t===1?"address":"addresses")+Jt(d)),s&&r.push(s+" omitted "+(s===1?"entry":"entries")),a&&r.push(a+" promoted "+(a===1?"backup":"backups")),r.length?" "+r.join(", ")+".":""}function ea(t){if(!t)return"";const s=[[t.playlists,"playlist","playlists"],[t.favorites,"favorite","favorites"],[t.categories,"category","categories"],[t.images,"image","images"]].filter(([a])=>a>0).map(([a,u,c])=>a+" "+(a===1?u:c));return s.length?" Included "+s.join(", ")+".":""}function Ze({name:t,summary:s,...a}){const u=[[s.playlists,"playlist","playlists"],[s.favorites,"favorite","favorites"],[s.categories,"category","categories"],[s.images,"image","images"]].map(([n,o,l])=>"+"+n+" "+(n===1?o:l)).join(", "),c=(s.playlists_skipped||0)+(s.favorites_skipped||0),d=[];return s.categories_skipped&&d.push(s.categories_skipped+(s.categories_skipped===1?" category":" categories")+" skipped at the limit"),s.names_skipped&&d.push(s.names_skipped+(s.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+t+'": '+u+(c?" ("+c+" duplicate"+(c===1?"":"s")+" skipped)":"")+(d.length?" ("+d.join(", ")+")":"")+Ye(a)}function ta(t,{list:s=ke,flush:a=ye,create:u=Kt,importFile:c=Qt,openFolder:d=Se}={}){const n=t.querySelector("[data-media-packs]"),o=n.querySelector("dialog"),l=o.querySelector("form"),r=n.querySelector('[role="status"]'),p=n.querySelector("[data-pack-folder]"),v=n.querySelector('input[type="file"]'),g=n.querySelector("[data-pack-export]"),q=n.querySelector("[data-pack-import]"),S=l.querySelector(".pack-dialog-error"),w=l.querySelector('[type="submit"]'),b=o.querySelector("[data-pack-cancel]"),O=w.textContent;function F(m,y){r.dataset.state="error",r.textContent=m,o.open?(S.textContent=m,S.hidden=!1,y?y.focus():S.scrollIntoView?.({block:"nearest"})):r.scrollIntoView?.({block:"nearest"})}async function T(m){if(!g.disabled){g.disabled=q.disabled=!0,p.hidden=!0,delete r.dataset.state,S.hidden=!0;try{await m()}catch(y){F(y?.message||"Media pack operation failed.")}finally{g.disabled=q.disabled=!1}}}g.addEventListener("click",()=>T(async()=>{r.textContent="Loading playlists...";const m=await s();if(!n.isConnected)return;const y=l.querySelector("[data-pack-playlists]");y.replaceChildren(),y.parentElement.hidden=!m.length;for(const x of m){const B=document.createElement("label"),C=document.createElement("input");C.type="checkbox",C.name="playlist",C.value=x.id,C.checked=!0,B.append(C,document.createTextNode(x.name)),y.append(B)}l.elements.packName.value.trim()||(l.elements.packName.value=m.length===1&&m[0].name?.trim()||"My Media Pack"),r.textContent="",o.showModal(),l.elements.packName.focus()})),o.addEventListener("close",()=>(p.hidden?g:p).focus()),o.addEventListener("cancel",m=>{w.disabled&&m.preventDefault()}),b.addEventListener("click",()=>{b.disabled||o.close()}),l.addEventListener("submit",m=>{if(m.preventDefault(),w.disabled||!o.open)return;const y=new FormData(l),x=String(y.get("packName")||"").trim();if(!x)return F("Enter a pack name.",l.elements.packName);const B=y.getAll("type");if(!B.length)return F("Choose at least one media type.",l.querySelector('[name="type"]'));T(async()=>{b.disabled=w.disabled=!0,w.textContent=r.textContent="Exporting media pack...";try{const C=await a();if(!C?.saved)throw new Error(C?.error?.message||"Could not save your latest profile before exporting.");const P=await u({name:x,description:y.get("description"),media_types:B,playlist_ids:y.getAll("playlist"),include_favorites:y.has("favorites"),include_images:y.has("images")});if(!P?.filename||!P.path)throw new Error("The app did not confirm where the pack was saved.");r.textContent="Saved "+P.filename+" in app downloads ("+P.path+")."+ea(P.summary)+Ye(P),p.hidden=!1,o.close(),r.scrollIntoView?.({block:"nearest"})}finally{b.disabled=w.disabled=!1,w.textContent=O}})}),q.addEventListener("click",()=>v.click()),v.addEventListener("change",()=>{const m=v.files[0];v.value="",m&&T(async()=>{r.textContent="Importing media pack...",r.textContent=Ze(await c(m))})}),p.addEventListener("click",async()=>{try{await d()}catch(m){F(m?.message||"Could not open the downloads folder.")}})}var aa="/api/v1/backup/create",sa="Back up my data",ia="Creating backup…",oa="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",na="Backup failed: the backup could not be created.";function Qe(t={}){return R(aa,{...t,method:"POST",body:{}})}function ve(t){const s=Number(t);return Number.isInteger(s)&&s>0?s:0}function me(t,s,a){return`${t} ${t===1?s:a}`}function ra(t){const s=typeof t?.name=="string"&&t.name?t.name:"backup file",a=t?.summary||{};let u=`Backup saved: ${s} (${me(ve(a.favorites),"favorite","favorites")}, ${me(ve(a.playlists),"playlist","playlists")})`;const c=ve(a.favorites_skipped);return c&&(u+=`. ${me(c,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${c===1?"it":"them"} out`),u}var be=class extends Error{constructor(t){super(oa),this.name="BackupFlushError",this.cause=t}};async function la({flush:t=ye,create:s=Qe,suspend:a=Ve}={}){const u=a();try{let c;try{c=await t()}catch(d){throw new be(d)}if(c?.saved!==!0)throw new be(null);return await s()}finally{u()}}function ca(t){if(t instanceof be)return t.message;const s=typeof t?.message=="string"?t.message.trim():"";return s?`Backup failed: ${s}`:na}function da({button:t,status:s,openButton:a,flush:u=ye,create:c=Qe,openFolder:d=Se,isDisposed:n=()=>!1}){let o=!1;a.hidden=!0;function l(v,g){s.textContent=v,s.dataset.state=g}async function r(){if(!o){o=!0,t.disabled=!0,t.textContent=ia,a.hidden=!0,l("","checking");try{const v=await la({flush:u,create:c});if(n())return;l(ra(v),"ready"),a.hidden=!1}catch(v){if(n())return;l(ca(v),"error")}finally{o=!1,n()||(t.disabled=!1,t.textContent=sa)}}}async function p(){a.disabled=!0;try{await d()}catch(v){if(n())return;l(`The folder could not be opened: ${typeof v?.message=="string"&&v.message.trim()?v.message.trim():"it is not available."}`,"error")}finally{n()||(a.disabled=!1)}}return t.addEventListener("click",()=>{r()}),a.addEventListener("click",()=>{p()}),{backUp:r,open:p}}var ua={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Xe="0.2.17";function pa(){const t=A(),s=document.activeElement,a=document.createElement("div");a.className="modal-backdrop",a.dataset.settingsModal="true",a.innerHTML=`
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
              ${Lt.map(({id:e,label:i})=>`<option value="${e}">${i}</option>`).join("")}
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
              ${Ct.map(e=>`<option value="${e}">${qt[e]}</option>`).join("")}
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
              ${rt.map(e=>`<option value="${e}">${ct[e]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${Re.label}</label>
              <span class="description">${Re.description}</span>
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
              ${Object.entries(bt).map(([e,i])=>`<option value="${e}">${i}</option>`).join("")}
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
                  ${Oe.map(e=>`<li><strong>${ze[e]}</strong>: ${ua[e]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Oe.map(e=>`<option value="${e}">${ze[e]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${ma}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Gt.map(e=>`<option value="${e}">${Vt[e]}</option>`).join("")}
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
              Managed install: <strong>${Ie}</strong> from
              <a href="https://github.com/${fe}" target="_blank" rel="noreferrer">${fe}</a>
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
          ${Me.map(e=>`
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
              <span id="settings-station-images-note" class="description">${vt}</span>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${Xe} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${Me.map(e=>`<li>${e.displayName} — ${e.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const u=a.querySelector('select[data-field="theme"]');u.value=t.settings.theme,u.addEventListener("change",()=>k({theme:u.value}));const c=a.querySelector('select[data-field="defaultMode"]');c.value=t.settings.defaultMode,c.addEventListener("change",()=>k({defaultMode:c.value}));const d=a.querySelector('select[data-field="libraryCardSize"]');d.value=ft(t.settings.libraryCardSize),d.addEventListener("change",()=>k({libraryCardSize:d.value}));const n=a.querySelector('input[data-field="hideFavoriteMoveButtons"]');n.checked=t.settings.hideFavoriteMoveButtons===!0,n.addEventListener("change",()=>k({hideFavoriteMoveButtons:n.checked}));const o=a.querySelector('select[data-field="tunerCardSize"]');o.value=pt(t.settings.tunerCardSize),o.addEventListener("change",()=>k({tunerCardSize:o.value}));const l=a.querySelectorAll("input[data-show-tab]"),r=a.querySelector('[data-act="processor-about"]');function p(e){for(const i of l)i.checked=ge(i.dataset.showTab,e);r.hidden=!ge("about",e)}p(t.settings);for(const e of l)e.disabled||e.addEventListener("change",()=>k({tabsShown:{...A().settings.tabsShown,[e.dataset.showTab]:e.checked}}));const v=oe("settings-change",p),g=a.querySelector('input[data-field="tunerVisualizerBackground"]');let q=null;g&&(g.checked=t.settings.tunerVisualizerBackground===!0,g.addEventListener("change",()=>k({tunerVisualizerBackground:g.checked})),q=oe("settings-change",e=>{g.checked=e.tunerVisualizerBackground===!0}));const S=a.querySelector('input[data-field="soundMeter"]');S.checked=t.settings.soundMeter!==!1,S.addEventListener("change",()=>k({soundMeter:S.checked}));const w=a.querySelector('select[data-field="bestStreamMode"]');w.value=Fe(t.settings),w.addEventListener("change",()=>k({bestStreamMode:Fe({bestStreamMode:w.value})}));const b=a.querySelector('[data-field="volumeLevelling"]'),O=a.querySelector('[data-field="levellingPreamp"]'),F=a.querySelector("[data-levelling-preamp]"),T=a.querySelector("#night-mode"),m=a.querySelector("#night-schedule"),y=a.querySelector("#night-start"),x=a.querySelector("#night-end");T.addEventListener("change",()=>k(dt(A().settings,T.checked))),m.addEventListener("change",()=>k({loudnessScheduleEnabled:m.checked,loudnessOverrideUntil:0}));for(const[e,i]of[[y,"loudnessScheduleStart"],[x,"loudnessScheduleEnd"]])e.addEventListener("change",()=>k({[i]:e.value,loudnessOverrideUntil:0}));const B=oe("loudness-change",e=>{T.checked=e});function C(e){T.checked=xt(e).enabled,m.checked=e.loudnessScheduleEnabled,y.value=e.loudnessScheduleStart,x.value=e.loudnessScheduleEnd,y.disabled=x.disabled=!m.checked,b.value=Mt(e),O.value=String(_t(e)),F.hidden=b.value==="off"}C(t.settings);const P=oe("settings-change",C);b.addEventListener("change",()=>k({volumeLevelling:b.value})),O.addEventListener("change",()=>k({levellingPreamp:Number(O.value)})),ka(a,t.settings);const ne=a.querySelector('input[data-field="showTechnicalDetails"]');ne.checked=t.settings.showTechnicalDetails===!0,ne.addEventListener("change",()=>k({showTechnicalDetails:ne.checked}));const re=a.querySelector('input[data-field="showExplicitContent"]');re.checked=t.settings.showExplicitContent===!0,re.addEventListener("change",()=>lt(re.checked));const N=a.querySelector('input[data-field="recordingEnabled"]');N.checked=t.settings.recordingEnabled!==!1;const U=a.querySelector('select[data-field="recordingQuality"]');U.value=t.settings.recordingQuality,U.disabled=!N.checked,N.addEventListener("change",()=>{U.disabled=!N.checked,k({recordingEnabled:N.checked})}),U.addEventListener("change",()=>k({recordingQuality:U.value}));for(const e of a.querySelectorAll("input[data-source]"))e.checked=t.settings.enabledSources[e.dataset.source]!==!1,e.addEventListener("change",()=>mt(e.dataset.source,e.checked));const D=a.querySelector("[data-ffmpeg-destination]"),we=a.querySelector("[data-ffmpeg-summary]"),j=a.querySelector("[data-ffmpeg-state]"),Je=a.querySelector("[data-ffmpeg-detail]"),et=a.querySelector("[data-ffmpeg-progress]"),tt=a.querySelector("[data-ffmpeg-progress-bar]"),Q=a.querySelector('[data-act="ffmpeg-install"]'),X=a.querySelector('[data-act="ffmpeg-repair"]'),J=a.querySelector('[data-act="ffmpeg-cancel"]'),ee=a.querySelector('[data-act="ffmpeg-remove"]'),le=a.querySelector("[data-ffmpeg-destination-note]"),Ee=a.querySelector("[data-runtime-portable]"),Ce=a.querySelector("[data-runtime-downloads]"),_e=a.querySelector("[data-runtime-tools]"),$=a.querySelector("[data-runtime-writable]"),ce=a.querySelector('[data-act="open-downloads"]'),H=a.querySelector("#settings-server-port"),de=a.querySelector('[data-act="save-server-port"]'),E=a.querySelector("[data-server-port-status]");let te=0,ue=null,f=!1;function pe(){return D.value}function xe(e){const i=pe()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${e} ${Ie} from ${fe}?

Download size: ${Be}.
Destination: ${i}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function Le(e){if(f)return;ue=e;const i=e.state==="installing",h=e.state.charAt(0).toUpperCase()+e.state.slice(1);j.textContent!==h&&(j.textContent=h),j.dataset.state=e.state,we.textContent=e.state==="ready"?`${e.source} toolchain is ready for recording.`:e.actionable_reason||e.error?.message||"A capable FFmpeg toolchain is not available.",Je.textContent=[e.version,e.ffmpeg_path].filter(Boolean).join(" | "),et.hidden=!i,tt.style.width=`${Math.round((e.progress||0)*100)}%`,Q.disabled=i,D.disabled=i,X.hidden=i||!["error","cancelled"].includes(e.state),J.hidden=!i,ee.hidden=!(e.managed&&["portable","LocalAppData"].includes(e.source))||i,i&&at()}function qe(e){f||(j.textContent="Unavailable",j.dataset.state="error",we.textContent=e?.message||"FFmpeg status could not be checked.")}async function Te(){window.clearTimeout(te);try{const e=await Nt();f||Le(e)}catch(e){f||qe(e)}}function at(){window.clearTimeout(te),f||(te=window.setTimeout(Te,750))}async function ae(e){for(const i of[Q,X,J,ee])i.disabled=!0;try{const i=await e();f||Le(i)}catch(i){f||qe(i)}finally{if(f)return;const i=ue?.state==="installing";Q.disabled=i,D.disabled=i,X.disabled=!1,J.disabled=!1,ee.disabled=!1}}Q.addEventListener("click",()=>{confirm(xe("Install"))&&ae(()=>zt(pe()))}),X.addEventListener("click",()=>{confirm(xe("Repair"))&&ae(()=>jt(pe()))}),J.addEventListener("click",()=>ae(()=>Dt())),ee.addEventListener("click",()=>{const e=ue?.source;["portable","LocalAppData"].includes(e)&&confirm(`Remove only the managed FFmpeg copy from ${e}?`)&&(D.value=e,ae(()=>Ft(e)))}),de.addEventListener("click",async()=>{const e=Number(H.value);if(!Number.isInteger(e)||e<1024||e>65535){E.textContent="Enter a whole port number from 1024 through 65535.",E.dataset.state="error",H.focus();return}de.disabled=!0,E.textContent="Saving your profile and local server port…",E.dataset.state="checking";const i=Ve();try{await nt();const h=await Ht(e),M=Number(h?.next_launch_port);H.value=Number.isInteger(M)?String(M):String(e),E.textContent=`Saved port ${H.value}. Restart World Media to use it.`,E.dataset.state="ready"}catch(h){E.textContent=h?.message||"Local server port could not be saved.",E.dataset.state="error"}finally{i(),f||(de.disabled=!1)}}),Ot().then(e=>{if(f)return;Ee.textContent=e.portable_root,Ce.textContent=e.downloads_root,_e.textContent=e.tools_root,$.textContent=e.portable_writable?"Portable writable":"Portable read-only",$.dataset.state=e.portable_writable?"ready":"error";const i=Number.isInteger(e.server_port)?e.server_port:null,h=Number.isInteger(e.next_launch_port)?e.next_launch_port:null;h&&(H.value=String(h)),i&&h?(E.textContent=i===h?`Using local port ${i}.`:`Using local port ${i}; port ${h} is saved for next launch.`,E.dataset.state="ready"):(E.textContent="Local server port unavailable.",E.dataset.state="error"),e.portable_writable?le.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(D.value="LocalAppData",le.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{f||(Ee.textContent="Unavailable",Ce.textContent="Unavailable",_e.textContent="Unavailable",$.textContent="Runtime status unavailable",$.dataset.state="error",le.textContent="Choose a destination; writability is verified before download.",E.textContent="Local server port unavailable.",E.dataset.state="error")}),ce.addEventListener("click",async()=>{ce.disabled=!0;try{if(await Se(),f)return;$.textContent="Downloads folder opened",$.dataset.state="ready"}catch(e){if(f)return;$.textContent=e?.message||"Downloads folder could not be opened",$.dataset.state="error"}finally{f||(ce.disabled=!1)}}),ta(a),da({button:a.querySelector('[data-act="create-backup"]'),status:a.querySelector("[data-backup-status]"),openButton:a.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>f}),Bt({path:a.querySelector("[data-station-images-path]"),status:a.querySelector("[data-station-images-status]"),openButton:a.querySelector('[data-act="station-images-open"]'),refreshButton:a.querySelector('[data-act="station-images-refresh"]'),rule:a.querySelector("[data-station-images-rule]"),problems:a.querySelector("[data-station-images-problems]"),knownTitles:()=>Pt()?[...A().favorites,...We()].map(e=>e?.title):null,isDisposed:()=>f}),Te();const st=fa({button:a.querySelector('[data-act="check-updates"]'),status:a.querySelector("[data-update-status]"),link:a.querySelector("[data-update-link]"),check:({signal:e})=>R("/api/v1/updates/check",{method:"GET",signal:e}),isDisposed:()=>f});va({button:a.querySelector('[data-act="clear-cache"]'),status:a.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:kt,onDone:()=>ie(),isDisposed:()=>f});const z=a.querySelector("[data-cache-save]"),I=a.querySelector("[data-cache-refresh]"),V=a.querySelector("[data-cache-age]"),W=a.querySelector("[data-cache-size]"),_=a.querySelector("[data-cache-status]"),G=a.querySelector('[data-act="purge-cache"]'),Pe=[z,I,V,W].filter(Boolean);for(const e of Pe)e.disabled=!0;let L=0;const K=e=>{const i=Number(e)||0;return i<1024?`${i} B`:i<1048576?`${(i/1024).toFixed(1)} KB`:`${(i/1048576).toFixed(1)} MB`},he=(e,i="")=>{if(f||!e)return;const h=e.policy||{};z&&typeof h.save_caches=="boolean"&&(z.checked=h.save_caches),I&&h.catalog_refresh_hours!=null&&(I.value=String(h.catalog_refresh_hours)),I&&typeof h.save_caches=="boolean"&&(I.disabled=!h.save_caches),V&&h.max_age_days!=null&&(V.value=String(h.max_age_days)),W&&h.max_size_mb!=null&&(W.value=String(h.max_size_mb));const M=`${K(e.total_bytes)} cached (App & artwork: ${K(e.app_cache_bytes)} · Browser: ${K(e.browser_cache_bytes)}).`;_&&(_.textContent=i?`${i} ${M}`:M)},it=async()=>{const e=++L;try{const i=await R("/api/v1/cache/status");if(f||e!==L)return;for(const h of Pe)h.disabled=!1;he(i)}catch{!f&&e===L&&_&&(_.textContent="Cache status unavailable.")}},se=async()=>{const e=++L;try{const i=await R("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!z?.checked,catalog_refresh_hours:Number(I?.value??6),max_age_days:Number(V?.value||0),max_size_mb:Number(W?.value||0)}});if(f||e!==L)return;z?.checked||Ae();const h=i?.removed_files>0?`Pruned ${i.removed_files} files (${K(i.freed_bytes)}).`:"Policy saved.";he(i?.stats,h)}catch{!f&&e===L&&_&&(_.textContent="Could not update cache settings.")}};z?.addEventListener("change",se),I?.addEventListener("change",se),V?.addEventListener("change",se),W?.addEventListener("change",se),G?.addEventListener("click",async()=>{if(!G||G.disabled)return;const e=++L;G.disabled=!0,_&&(_.textContent="Purging disposable cache...");try{const i=await R("/api/v1/cache/purge",{method:"POST",body:{}});if(f||e!==L)return;Ae(),he(i?.stats,`Purged ${i?.removed_files||0} files (${K(i?.freed_bytes||0)}).`)}catch{!f&&e===L&&_&&(_.textContent="Could not purge disposable cache.")}finally{f||(G.disabled=!1)}}),it();const $e=e=>{if(a.querySelector(".pack-dialog[open]"))return;if(e.key==="Escape"){e.preventDefault(),ie();return}if(e.key!=="Tab")return;const i=[...a.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(ot=>ot.getClientRects().length>0);if(!i.length)return;const h=i[0],M=i[i.length-1];e.shiftKey&&document.activeElement===h?(e.preventDefault(),M.focus()):!e.shiftKey&&document.activeElement===M&&(e.preventDefault(),h.focus())};function ie(){if(f)return;f=!0,st.cancel(),window.clearTimeout(te),q?.(),v(),P(),B();const e=document.getElementById("app");e&&(e.inert=!1),a.remove(),document.removeEventListener("keydown",$e),s?.focus&&s.focus()}return a.querySelector('[data-act="close"]').addEventListener("click",ie),a.addEventListener("click",e=>{e.target===a&&ie()}),document.addEventListener("keydown",$e),a._activate=()=>{const e=document.getElementById("app");e&&(e.inert=!0),a.querySelector('[data-act="close"]')?.focus()},a}var ha="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",je="Could not check for updates right now. Try again later.";function fa({button:t,status:s,link:a,check:u,isDisposed:c=()=>!1}){if(!t||!s)return{run:async()=>{},cancel:()=>{}};const d=t.textContent;let n=!1,o=null;function l(){o?.abort(),o=null}async function r(){if(!n){n=!0,o=new AbortController,t.disabled=!0,t.textContent="Checking…",s.textContent="Checking GitHub for the latest release…",delete s.dataset.state,a&&(a.hidden=!0);try{const p=await u({signal:o.signal});if(c()||o?.signal.aborted)return;const v=p?.current_version||Xe,g=p?.latest_version||"";p?.update_available&&g?(s.textContent=`Update available: v${g} (you have v${v}).`,s.dataset.state="ok",a&&(a.href=typeof p.release_url=="string"&&p.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?p.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",a.hidden=!1)):g?(s.textContent=`You are up to date (v${v}).`,s.dataset.state="ok"):(s.textContent=je,s.dataset.state="error")}catch{if(c()||o?.signal.aborted)return;s.textContent=je,s.dataset.state="error"}finally{n=!1,o=null,c()||(t.disabled=!1,t.textContent=d)}}}return t.addEventListener("click",()=>{r()}),{run:r,cancel:l}}function va({button:t,status:s,confirmClear:a,clear:u,onDone:c,isDisposed:d=()=>!1}){const n=t.textContent;let o=!1;async function l(){if(!(o||!a())){o=!0,t.disabled=!0,t.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await u(),d()||c()}catch{if(d())return;s.textContent=ha,s.dataset.state="error",s.hidden=!1}finally{o=!1,d()||(t.disabled=!1,t.textContent=n)}}}return t.addEventListener("click",()=>{l()}),{run:l}}var ma="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",ga="The limit is from 2% to 80%.",ba=5e3,ya=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function ka(t,s,{save:a=k,openAbout:u=Sa,setTimer:c=(n,o)=>setTimeout(n,o),clearTimer:d=n=>clearTimeout(n)}={}){const n=t.querySelector('select[data-field="processorUse"]'),o=t.querySelector('input[data-field="processorLimit"]'),l=t.querySelector("[data-processor-limit-hint]"),r=t.querySelector("[data-processor-limit-hints]"),p=t.querySelector("[data-processor-limit-note]");let v=null;const g=()=>{v!==null&&d(v),v=null,r?.classList?.remove("is-noting"),p&&(p.textContent="")},q=()=>{p&&(v!==null&&d(v),r?.classList?.add("is-noting"),p.textContent=ga,v=c(()=>{v=null,g()},ba))};if(!n||!o)return;let S={processorUse:Ue(s?.processorUse),processorLimit:Ne(s?.processorLimit)};const w=()=>{const b=Wt(S);n.value=b.level,o.value=String(b.limit),o.disabled=!b.readsUse,l&&(l.textContent=ya[b.level])};w(),n.addEventListener("change",()=>{S={processorUse:Ue(n.value),processorLimit:null},g(),a(S),w()}),o.addEventListener("change",()=>{const b=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(b)&&(b<2||b>80)?q():g(),S={...S,processorLimit:Ne(o.value)},a({processorLimit:S.processorLimit}),w()}),t.querySelector('[data-act="processor-about"]')?.addEventListener("click",b=>{b.preventDefault(),u(t)})}function Sa(t){ge("about",A().settings)&&((t.closest?.("[data-settings-modal]")||t).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),wa())}function He(t){t?.scrollIntoView?.({block:"start"}),t?.focus?.({preventScroll:!0})}function wa(){const t=document.getElementById("about-processor-use");if(t){He(t);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let a=0;const u=new MutationObserver(()=>{const d=document.getElementById("about-processor-use");d&&(c(),He(d))});function c(){u.disconnect(),clearTimeout(a)}u.observe(s,{childList:!0,subtree:!0}),a=setTimeout(c,3e3)}function Pa(){const t=document.getElementById("modal-host")||document.body,s=t.querySelector?.("[data-settings-modal]");if(s){s.querySelector?.('[data-act="close"]')?.focus();return}const a=pa();t.appendChild(a),a._activate?.()}export{ha as CLEAR_CACHE_FAILED,ya as PROCESSOR_LIMIT_HINTS,ba as PROCESSOR_LIMIT_NOTE_MS,ga as PROCESSOR_LIMIT_RANGE_TEXT,ma as PROCESSOR_USE_HINT,je as UPDATE_CHECK_FAILED,va as bindClearCache,ka as bindProcessorUse,fa as bindUpdateCheck,Sa as openProcessorAbout,Pa as openSettings};
