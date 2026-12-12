import{$i as Ie,Ci as it,H as vt,Ht as bt,Ii as yt,Jr as ot,L as I,O as wt,Rt as kt,U as St,Ur as Ct,Ut as _t,Vr as xt,W as Ae,Wt as Lt,Zr as Et,_ as he,_r as $t,ai as Pt,b as qt,c as Mt,cs as Tt,ea as Ft,en as At,f as It,fi as Nt,gr as Rt,ki as Ve,m as Ut,n as Dt,na as lt,qi as Ot,r as zt,s as Vt,ss as jt,t as Bt,ta as Ht,ur as Wt,zt as Oe}from"./state-DuB3dCaE.js";import{n as He}from"./sources-CeJCeB1o.js";import{Bt as Gt,I as We,It as Kt,Lt as Yt,Rt as Zt,S as Qt,_ as Xt,b as ct,d as Ge,f as Re,g as Jt,h as dt,i as ea,jt as ta,m as pt,p as Ke,v as aa,x as je,y as na,zt as sa}from"./index-BskJWz65.js";import{r as de}from"./capture-client-CrJE-g6o.js";import{$t as ra,an as ia,xn as oa}from"./visualizer-settings-CSzt7nuY.js";import{n as Ye}from"./tuner-background-DAnFWA5I.js";import{C as Ze,b as Qe,y as Xe}from"./stream-quality-BCS7UeAR.js";import{d as Je,f as et,n as la,p as ca,r as da}from"./processor-budget-CxltLoGI.js";async function ut(e,{ensurePlaylists:s=!1}={}){return s&&await Ve(e),!he().favorites.length&&!it().length?{}:(Pt().loaded||await ot({request:e}),Et())}async function pa(e,s=de){const t=e.include_images!==!1&&await ut(s,{ensurePlaylists:e.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function ua(e){const s=new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:s.endsWith(".m3u8")?"hls":s.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(e.type)?"live":"on-demand",_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function tt(e){if(!e.ok)throw new Error(e.error);return e}function fa(e,s){const t=new Set(he().favorites.map(c=>c.id)),r=[],i=[],d=[];for(const c of e.favorites){const g=c.destination_id;if(!g)throw new Error("The pack is missing a destination favorite ID.");t.has(g)||(r.push(ua({...c,id:g})),t.add(g)),i.push([g,c.categories]),d.push([g,e.favorite_names?.[c.id]||c.custom_name])}const p=Vt(r,{allOrNothing:!0});if(p.failed||p.leftOut||p.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=p.added,s.favorites_skipped=e.favorites.length-p.added;const l=new Set(e.categories);for(const[,c]of i)for(const g of c)l.add(g);const h=tt(ta(l,i));s.categories=h.added,s.categories_skipped=h.skipped,s.names_skipped=tt(Qt(d)).skipped}async function ha(e,s=de){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Ut())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,r]=await Promise.all([ea(e),ut(s)]),{names:i}=Nt(),d=he().favorites.filter(c=>!qt(c)).map(c=>({id:c.id,title:c.title,stream_url:c.stream_url,effective_main:Ot(c).main,custom_name:i.get(c.id)||c.custom_name||""}));let p,l;const h=[];try{p=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:d,picture_keys:r,favorite_room:Math.max(0,Bt-d.length)}}),l={...p.summary,favorites:0,categories:0},fa(p,l)}catch(c){h.push(c?.message||"Media pack import failed.")}finally{const[c,g]=await Promise.allSettled([Ve(s,{refresh:!0}),ot({request:s,afterCurrent:!0})]);c.status==="rejected"&&h.push("Could not refresh playlists."),g.status==="rejected"?h.push("Could not refresh station images."):g.value?.problem&&h.push("Could not refresh station images: "+g.value.problem),l&&Ht()}if(h.length){const c=l?ht({...p,summary:l}).replace(/\.?$/,". "):"";throw new Error(c+h.join(" "))}return{...p,summary:l}}var Pe=["other reason","other reasons"],ma=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,s])=>e.map(t=>[t,s]))),qe=(e,[s,t])=>e+" "+(e===1?s:t);function ga(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const s=new Map;for(const[p,l]of Object.entries(e)){const h=Number(l);if(!Number.isInteger(h)||h<=0)continue;const c=ma.get(p)??Pe;s.set(c,(s.get(c)||0)+h)}const t=[...s].sort((p,l)=>(p[0]===Pe)-(l[0]===Pe)||l[1]-p[1]),r=t.slice(0,2).filter(([p])=>p!==Pe),i=t.reduce((p,[,l])=>p+l,0)-r.reduce((p,[,l])=>p+l,0),d=r.map(([p,l])=>qe(l,p));return i&&d.push(qe(i,Pe)),d.length?" ("+d.join(", ")+")":""}function ft({omitted_urls:e,omitted_streams:s,promoted_backups:t,skipped_images:r,local_favorites:i,withheld_reasons:d,skipped_unsupported_favorites:p,withheld_images:l,omitted_logos:h}){const c=[];return i&&c.push(i+" local-file "+(i===1?"favorite":"favorites")+" left out"),p>0&&c.push(qe(p,["unsupported favorite","unsupported favorites"])+" left out"),r&&c.push(r+" skipped "+(r===1?"image":"images")),l>0&&c.push(qe(l,["withheld image","withheld images"])),h>0&&c.push(qe(h,["omitted logo","omitted logos"])),e&&c.push(e+" withheld "+(e===1?"address":"addresses")+ga(d)),s&&c.push(s+" omitted "+(s===1?"entry":"entries")),t&&c.push(t+" promoted "+(t===1?"backup":"backups")),c.length?" "+c.join(", ")+".":""}function va(e){if(!e)return"";const s=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"image","images"]].filter(([t])=>t>0).map(([t,r,i])=>t+" "+(t===1?r:i));return s.length?" Included "+s.join(", ")+".":""}function ht({name:e,summary:s,...t}){const r=[[s.playlists,"playlist","playlists"],[s.favorites,"favorite","favorites"],[s.categories,"category","categories"],[s.images,"image","images"]].map(([p,l,h])=>"+"+p+" "+(p===1?l:h)).join(", "),i=(s.playlists_skipped||0)+(s.favorites_skipped||0),d=[];return s.categories_skipped&&d.push(s.categories_skipped+(s.categories_skipped===1?" category":" categories")+" skipped at the limit"),s.names_skipped&&d.push(s.names_skipped+(s.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+r+(i?" ("+i+" duplicate"+(i===1?"":"s")+" skipped)":"")+(d.length?" ("+d.join(", ")+")":"")+ft(t)}function ba(e,{list:s=Ve,flush:t=Ie,create:r=pa,importFile:i=ha,openFolder:d=je}={}){const p=e.querySelector("[data-media-packs]"),l=p.querySelector("dialog"),h=l.querySelector("form"),c=p.querySelector('[role="status"]'),g=p.querySelector("[data-pack-folder]"),v=p.querySelector('input[type="file"]'),L=p.querySelector("[data-pack-export]"),j=p.querySelector("[data-pack-import]"),q=h.querySelector(".pack-dialog-error"),E=h.querySelector('[type="submit"]'),w=l.querySelector("[data-pack-cancel]"),N=E.textContent;function D(y,_){c.dataset.state="error",c.textContent=y,l.open?(q.textContent=y,q.hidden=!1,_?_.focus():q.scrollIntoView?.({block:"nearest"})):c.scrollIntoView?.({block:"nearest"})}async function M(y){if(!L.disabled){L.disabled=j.disabled=!0,g.hidden=!0,delete c.dataset.state,q.hidden=!0;try{await y()}catch(_){D(_?.message||"Media pack operation failed.")}finally{L.disabled=j.disabled=!1}}}L.addEventListener("click",()=>M(async()=>{c.textContent="Loading playlists...";const y=await s();if(!p.isConnected)return;const _=h.querySelector("[data-pack-playlists]");_.replaceChildren(),_.parentElement.hidden=!y.length;for(const F of y){const f=document.createElement("label"),b=document.createElement("input");b.type="checkbox",b.name="playlist",b.value=F.id,b.checked=!0,f.append(b,document.createTextNode(F.name)),_.append(f)}h.elements.packName.value.trim()||(h.elements.packName.value=y.length===1&&y[0].name?.trim()||"My Media Pack"),c.textContent="",l.showModal(),h.elements.packName.focus()})),l.addEventListener("close",()=>(g.hidden?L:g).focus()),l.addEventListener("cancel",y=>{E.disabled&&y.preventDefault()}),w.addEventListener("click",()=>{w.disabled||l.close()}),h.addEventListener("submit",y=>{if(y.preventDefault(),E.disabled||!l.open)return;const _=new FormData(h),F=String(_.get("packName")||"").trim();if(!F)return D("Enter a pack name.",h.elements.packName);const f=_.getAll("type");if(!f.length)return D("Choose at least one media type.",h.querySelector('[name="type"]'));M(async()=>{w.disabled=E.disabled=!0,E.textContent=c.textContent="Exporting media pack...";try{const b=await t();if(!b?.saved)throw new Error(b?.error?.message||"Could not save your latest profile before exporting.");const O=await r({name:F,description:_.get("description"),media_types:f,playlist_ids:_.getAll("playlist"),include_favorites:_.has("favorites"),include_images:_.has("images")});if(!O?.filename||!O.path)throw new Error("The app did not confirm where the pack was saved.");c.textContent="Saved "+O.filename+" in app downloads ("+O.path+")."+va(O.summary)+ft(O),g.hidden=!1,l.close(),c.scrollIntoView?.({block:"nearest"})}finally{w.disabled=E.disabled=!1,E.textContent=N}})}),j.addEventListener("click",()=>v.click()),v.addEventListener("change",()=>{const y=v.files[0];v.value="",y&&M(async()=>{c.textContent="Importing media pack...",c.textContent=ht(await i(y))})}),g.addEventListener("click",async()=>{try{await d()}catch(y){D(y?.message||"Could not open the downloads folder.")}})}var ya="/api/v1/backup/create",wa="Back up my data",ka="Creating backup…",Sa="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Ca="Backup failed: the backup could not be created.";function mt(e={}){return de(ya,{...e,method:"POST",body:{}})}function Ue(e){const s=Number(e);return Number.isInteger(s)&&s>0?s:0}function De(e,s,t){return`${e} ${e===1?s:t}`}function _a(e){const s=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let r=`Backup saved: ${s} (${De(Ue(t.favorites),"favorite","favorites")}, ${De(Ue(t.playlists),"playlist","playlists")})`;const i=Ue(t.favorites_skipped);return i&&(r+=`. ${De(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),r}var ze=class extends Error{constructor(e){super(Sa),this.name="BackupFlushError",this.cause=e}};async function xa({flush:e=Ie,create:s=mt,suspend:t=lt}={}){const r=t();try{let i;try{i=await e()}catch(d){throw new ze(d)}if(i?.saved!==!0)throw new ze(null);return await s()}finally{r()}}function La(e){if(e instanceof ze)return e.message;const s=typeof e?.message=="string"?e.message.trim():"";return s?`Backup failed: ${s}`:Ca}function Ea({button:e,status:s,openButton:t,flush:r=Ie,create:i=mt,openFolder:d=je,isDisposed:p=()=>!1}){let l=!1;t.hidden=!0;function h(v,L){s.textContent=v,s.dataset.state=L}async function c(){if(!l){l=!0,e.disabled=!0,e.textContent=ka,t.hidden=!0,h("","checking");try{const v=await xa({flush:r,create:i});if(p())return;h(_a(v),"ready"),t.hidden=!1}catch(v){if(p())return;h(La(v),"error")}finally{l=!1,p()||(e.disabled=!1,e.textContent=wa)}}}async function g(){t.disabled=!0;try{await d()}catch(v){if(p())return;h(`The folder could not be opened: ${typeof v?.message=="string"&&v.message.trim()?v.message.trim():"it is not available."}`,"error")}finally{p()||(t.disabled=!1)}}return e.addEventListener("click",()=>{c()}),t.addEventListener("click",()=>{g()}),{backUp:c,open:g}}var $a={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},gt="0.2.51",Pa="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",qa="Embedded MPV activates in the Windows desktop app.";function Ma(){return`
        <section data-mpv-section>
          <h3>MPV video engine (optional add-on)</h3>
          <div class="tool-card">
            <div class="tool-card-head">
              <div>
                <label>MPV video engine</label>
                <span class="description" data-mpv-summary>Checking for MPV...</span>
              </div>
              <span class="tool-status" data-mpv-state role="status" aria-live="polite">Checking</span>
            </div>
            <div class="tool-detail" data-mpv-detail></div>
            <div class="tool-progress" data-mpv-progress hidden>
              <span data-mpv-progress-bar></span>
            </div>
            <p class="tool-disclosure">
              Install downloads the official Windows x86_64 mpv build
              (shinchiro/mpv-winbuild-cmake) into the selected destination.
              Remove only deletes a copy this app installed.
            </p>
            <div class="tool-actions">
              <select data-mpv-destination aria-label="MPV installation destination">
                <option value="portable">Portable - next to this app</option>
                <option value="user">User folder</option>
              </select>
              <button class="btn btn-primary" type="button" data-act="mpv-install">Install MPV</button>
              <button class="btn" type="button" data-act="mpv-cancel" hidden>Cancel</button>
              <button class="btn btn-danger" type="button" data-act="mpv-remove">Remove</button>
            </div>
            <span class="description" data-mpv-note hidden>${qa}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${Pa}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function Ta(e,{isDisposed:s=()=>!1}={}){const t=new AbortController,r=()=>t.signal.aborted||s(),i=e.querySelector("[data-mpv-summary]"),d=e.querySelector("[data-mpv-state]"),p=e.querySelector("[data-mpv-detail]"),l=e.querySelector("[data-mpv-progress]"),h=e.querySelector("[data-mpv-progress-bar]"),c=e.querySelector("[data-mpv-destination]"),g=e.querySelector('[data-act="mpv-install"]'),v=e.querySelector('[data-act="mpv-cancel"]'),L=e.querySelector('[data-act="mpv-remove"]'),j=e.querySelector("[data-mpv-note]"),q=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!d||!g||!q)return{destroy(){}};let E=0,w=null;function N(f){return Math.max(0,Math.min(100,Math.round((Number(f?.progress)||0)*100)))}function D(f){if(r())return;w=f;const b=f?.state==="installing",O=f?.state==="error";let C="MPV not installed",A="missing";b?(C=`Installing MPV (${N(f)}%)...`,A="installing"):f?.state==="ready"?(C=f.version?`MPV installed (${f.version})`:"MPV installed",A="ready"):O&&(C=f.error?.message||f.actionable_reason||"MPV could not be installed.",A="error"),d.textContent=C,d.dataset.state=A,i&&(i.textContent=f?.state==="ready"?"MPV is ready for local video.":b?"Downloading the official Windows x86_64 build.":C),p&&(p.textContent=[f?.version,f?.mpv_path].filter(Boolean).join(" | ")),l&&(l.hidden=!b),h&&(h.style.width=`${N(f)}%`),g.disabled=b,c&&(c.disabled=b),v&&(v.hidden=!b),L&&(L.disabled=b||f?.managed!==!0||f?.state!=="ready"),j&&(j.hidden=f?.embedded_supported!==!1),b&&_()}function M(f){r()||(d.textContent=f?.message||"MPV status could not be checked.",d.dataset.state="error",i&&(i.textContent=d.textContent),l&&(l.hidden=!0))}async function y(){clearTimeout(E),E=0;try{const f=await Zt();r()||D(f)}catch(f){const b=Yt();r()||(b?D(b):M(f))}}function _(){clearTimeout(E),r()||(E=setTimeout(y,750))}async function F(f){g.disabled=!0,v&&(v.disabled=!0),L&&(L.disabled=!0);try{await f(),await y()}catch(b){r()||M(b)}finally{if(r())return;const b=w?.state==="installing";g.disabled=b,c&&(c.disabled=b),v&&(v.disabled=!1),L&&(L.disabled=b||w?.managed!==!0||w?.state!=="ready")}}return q.checked=he().settings.useMpvForLocalVideo!==!1,q.addEventListener("change",()=>I({useMpvForLocalVideo:q.checked}),{signal:t.signal}),g.addEventListener("click",()=>{const f=c?.value==="user"?"user":"portable";F(()=>sa(f))},{signal:t.signal}),v?.addEventListener("click",()=>F(()=>Kt()),{signal:t.signal}),L?.addEventListener("click",()=>{w?.managed===!0&&F(async()=>{await Gt(w.source),It("mpv-removed")})},{signal:t.signal}),y(),{destroy(){t.abort(),clearTimeout(E),E=0}}}function Fa(){const e=he(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${At.map(({id:n,label:a})=>`<option value="${n}">${a}</option>`).join("")}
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
              ${Dt.map(n=>`<option value="${n}">${zt[n]}</option>`).join("")}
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
              ${bt.map(n=>`<option value="${n}">${_t[n]}</option>`).join("")}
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
            ${Object.entries(kt).map(([n,a])=>`
              <div class="row">
                <label for="settings-tab-${n}">${a}</label>
                <input id="settings-tab-${n}" type="checkbox" role="switch" class="switch" data-show-tab="${n}"${n==="library"?" disabled":""} />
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
              ${Object.entries(Wt).map(([n,a])=>`<option value="${n}">${a}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(n,a)=>{const o=-12+a;return`<option value="${o}">${o>0?"+":""}${o} dB</option>`}).join("")}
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
                  ${Xe.map(n=>`<li><strong>${Qe[n]}</strong>: ${$a[n]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Xe.map(n=>`<option value="${n}">${Qe[n]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${Da}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${da.map(n=>`<option value="${n}">${la[n]}</option>`).join("")}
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
        ${Ma()}
        <section>
          <h3>Sources</h3>
          ${He.map(n=>`
            <div class="row">
              <div>
                <label for="src-${n.id}">${n.displayName}</label>
                <span class="description">${n.description} ${n.capabilities.join(" · ")}.</span>
              </div>
              <input id="src-${n.id}" type="checkbox" class="switch" data-source="${n.id}" />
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
                  ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([n,a])=>`<label><input type="checkbox" name="type" value="${n}" checked /> ${a}</label>`).join("")}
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
              ${He.map(n=>`<li>${n.displayName} — ${n.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const r=t.querySelector('select[data-field="theme"]');r.value=e.settings.theme,r.addEventListener("change",()=>I({theme:r.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>I({defaultMode:i.value}));const d=t.querySelector('select[data-field="libraryCardSize"]');d.value=wt(e.settings.libraryCardSize),d.addEventListener("change",()=>I({libraryCardSize:d.value}));const p=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');p.checked=e.settings.hideFavoriteMoveButtons===!0,p.addEventListener("change",()=>I({hideFavoriteMoveButtons:p.checked}));const l=t.querySelector('select[data-field="tunerCardSize"]');l.value=Lt(e.settings.tunerCardSize),l.addEventListener("change",()=>I({tunerCardSize:l.value}));const h=t.querySelectorAll("input[data-show-tab]"),c=t.querySelector('[data-act="processor-about"]');function g(n){for(const a of h)a.checked=Oe(a.dataset.showTab,n);c.hidden=!Oe("about",n)}g(e.settings);for(const n of h)n.disabled||n.addEventListener("change",()=>I({tabsShown:{...he().settings.tabsShown,[n.dataset.showTab]:n.checked}}));const v=Ae("settings-change",g),L=t.querySelector('input[data-field="tunerVisualizerBackground"]');let j=null;L&&(L.checked=e.settings.tunerVisualizerBackground===!0,L.addEventListener("change",()=>I({tunerVisualizerBackground:L.checked})),j=Ae("settings-change",n=>{L.checked=n.tunerVisualizerBackground===!0}));const q=t.querySelector('input[data-field="soundMeter"]');q.checked=e.settings.soundMeter!==!1,q.addEventListener("change",()=>I({soundMeter:q.checked}));const E=t.querySelector('select[data-field="bestStreamMode"]');E.value=Ze(e.settings),E.addEventListener("change",()=>I({bestStreamMode:Ze({bestStreamMode:E.value})}));const w=t.querySelector('[data-field="volumeLevelling"]'),N=t.querySelector('[data-field="levellingPreamp"]'),D=t.querySelector("[data-levelling-preamp]"),M=t.querySelector("#night-mode"),y=t.querySelector("#night-schedule"),_=t.querySelector("#night-start"),F=t.querySelector("#night-end");M.addEventListener("change",()=>I(Tt(he().settings,M.checked))),y.addEventListener("change",()=>I({loudnessScheduleEnabled:y.checked,loudnessOverrideUntil:0}));for(const[n,a]of[[_,"loudnessScheduleStart"],[F,"loudnessScheduleEnd"]])n.addEventListener("change",()=>I({[a]:n.value,loudnessOverrideUntil:0}));const f=Ae("loudness-change",n=>{M.checked=n});function b(n){M.checked=jt(n).enabled,y.checked=n.loudnessScheduleEnabled,_.value=n.loudnessScheduleStart,F.value=n.loudnessScheduleEnd,_.disabled=F.disabled=!y.checked,w.value=Rt(n),N.value=String($t(n)),D.hidden=w.value==="off"}b(e.settings);const O=Ae("settings-change",b);w.addEventListener("change",()=>I({volumeLevelling:w.value})),N.addEventListener("change",()=>I({levellingPreamp:Number(N.value)})),ja(t,e.settings);const C=t.querySelector('input[data-field="showTechnicalDetails"]');C.checked=e.settings.showTechnicalDetails===!0,C.addEventListener("change",()=>I({showTechnicalDetails:C.checked}));const A=t.querySelector('input[data-field="showExplicitContent"]');A.checked=e.settings.showExplicitContent===!0,A.addEventListener("change",()=>vt(A.checked));const B=t.querySelector('input[data-field="recordingEnabled"]');B.checked=e.settings.recordingEnabled!==!1;const W=t.querySelector('select[data-field="recordingQuality"]');W.value=e.settings.recordingQuality,W.disabled=!B.checked,B.addEventListener("change",()=>{W.disabled=!B.checked,I({recordingEnabled:B.checked})}),W.addEventListener("change",()=>I({recordingQuality:W.value}));for(const n of t.querySelectorAll("input[data-source]"))n.checked=e.settings.enabledSources[n.dataset.source]!==!1,n.addEventListener("change",()=>St(n.dataset.source,n.checked));const z=t.querySelector("[data-ffmpeg-destination]"),P=t.querySelector("[data-ffmpeg-summary]"),G=t.querySelector("[data-ffmpeg-state]"),J=t.querySelector("[data-ffmpeg-detail]"),R=t.querySelector("[data-ffmpeg-progress]"),ee=t.querySelector("[data-ffmpeg-progress-bar]"),U=t.querySelector('[data-act="ffmpeg-install"]'),se=t.querySelector('[data-act="ffmpeg-repair"]'),Y=t.querySelector('[data-act="ffmpeg-cancel"]'),Z=t.querySelector('[data-act="ffmpeg-remove"]'),te=t.querySelector("[data-ffmpeg-destination-note]"),Se=t.querySelector("[data-runtime-portable]"),me=t.querySelector("[data-runtime-downloads]"),u=t.querySelector("[data-runtime-tools]"),S=t.querySelector("[data-runtime-writable]"),$=t.querySelector('[data-act="open-downloads"]'),Q=t.querySelector("#settings-server-port"),Le=t.querySelector('[data-act="save-server-port"]'),V=t.querySelector("[data-server-port-status]");let Ce=0,re=null,x=null,k=!1;const Ne=Ta(t,{isDisposed:()=>k});function be(){return z.value}function Me(n){const a=be()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${n} ${Ke} from ${Re}?

Download size: ${Ge}.
Destination: ${a}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function ye(n){if(k)return;re=n;const a=n.state==="installing",o=n.state.charAt(0).toUpperCase()+n.state.slice(1);G.textContent!==o&&(G.textContent=o),G.dataset.state=n.state,P.textContent=n.state==="ready"?`${n.source} toolchain is ready for recording.`:n.actionable_reason||n.error?.message||"A capable FFmpeg toolchain is not available.",J.textContent=[n.version,n.ffmpeg_path].filter(Boolean).join(" | "),R.hidden=!a,ee.style.width=`${Math.round((n.progress||0)*100)}%`,U.disabled=a,z.disabled=a,se.hidden=a||!["error","cancelled"].includes(n.state),Y.hidden=!a,Z.hidden=!(n.managed&&["portable","LocalAppData"].includes(n.source))||a,x?.setFfmpegStatus(n),a&&ge()}function ie(n){k||(G.textContent="Unavailable",G.dataset.state="error",P.textContent=n?.message||"FFmpeg status could not be checked.")}async function Te(){window.clearTimeout(Ce);try{const n=await dt();k||ye(n)}catch(n){k||ie(n)}}function ge(){window.clearTimeout(Ce),k||(Ce=window.setTimeout(Te,750))}async function X(n){for(const a of[U,se,Y,Z])a.disabled=!0;try{const a=await n();k||ye(a)}catch(a){k||ie(a)}finally{if(k)return;const a=re?.state==="installing";U.disabled=a,z.disabled=a,se.disabled=!1,Y.disabled=!1,Z.disabled=!1}}U.addEventListener("click",()=>{confirm(Me("Install"))&&X(()=>ct(be()))}),se.addEventListener("click",()=>{confirm(Me("Repair"))&&X(()=>aa(be()))}),Y.addEventListener("click",()=>X(()=>pt())),Z.addEventListener("click",()=>{const n=re?.source;["portable","LocalAppData"].includes(n)&&confirm(`Remove only the managed FFmpeg copy from ${n}?`)&&(z.value=n,X(()=>Xt(n)))}),Le.addEventListener("click",async()=>{const n=Number(Q.value);if(!Number.isInteger(n)||n<1024||n>65535){V.textContent="Enter a whole port number from 1024 through 65535.",V.dataset.state="error",Q.focus();return}Le.disabled=!0,V.textContent="Saving your profile and local server port…",V.dataset.state="checking";const a=lt();try{await Ft();const o=await na(n),m=Number(o?.next_launch_port);Q.value=Number.isInteger(m)?String(m):String(n),V.textContent=`Saved port ${Q.value}. Restart World Media to use it.`,V.dataset.state="ready"}catch(o){V.textContent=o?.message||"Local server port could not be saved.",V.dataset.state="error"}finally{a(),k||(Le.disabled=!1)}}),Jt().then(n=>{if(k)return;Se.textContent=n.portable_root,me.textContent=n.downloads_root,u.textContent=n.tools_root,S.textContent=n.portable_writable?"Portable writable":"Portable read-only",S.dataset.state=n.portable_writable?"ready":"error";const a=Number.isInteger(n.server_port)?n.server_port:null,o=Number.isInteger(n.next_launch_port)?n.next_launch_port:null;o&&(Q.value=String(o)),a&&o?(V.textContent=a===o?`Using local port ${a}.`:`Using local port ${a}; port ${o} is saved for next launch.`,V.dataset.state="ready"):(V.textContent="Local server port unavailable.",V.dataset.state="error"),n.portable_writable?te.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(z.value="LocalAppData",te.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{k||(Se.textContent="Unavailable",me.textContent="Unavailable",u.textContent="Unavailable",S.textContent="Runtime status unavailable",S.dataset.state="error",te.textContent="Choose a destination; writability is verified before download.",V.textContent="Local server port unavailable.",V.dataset.state="error")}),$.addEventListener("click",async()=>{$.disabled=!0;try{if(await je(),k)return;S.textContent="Downloads folder opened",S.dataset.state="ready"}catch(n){if(k)return;S.textContent=n?.message||"Downloads folder could not be opened",S.dataset.state="error"}finally{k||($.disabled=!1)}}),ba(t),Ea({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>k}),Ct({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>yt()?[...he().favorites,...it()].map(n=>n?.title):null,isDisposed:()=>k}),Te();const pe=Ra({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:n})=>de("/api/v1/updates/check",{method:"GET",signal:n}),getStatus:()=>de("/api/v1/updates/status",{method:"GET"}),startDownload:()=>de("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>de("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ie,applyUpdate:()=>de("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>k});pe.refresh(),Ua({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:Mt,onDone:()=>_e(),isDisposed:()=>k});const oe=t.querySelector("[data-cache-save]"),fe=t.querySelector("[data-cache-refresh]"),ae=t.querySelector("[data-cache-age]"),le=t.querySelector("[data-cache-size]"),ne=t.querySelector("[data-cache-status]"),ue=t.querySelector('[data-act="purge-cache"]'),H=[oe,fe,ae,le].filter(Boolean);for(const n of H)n.disabled=!0;let K=0;const ve=n=>{const a=Number(n)||0;return a<1024?`${a} B`:a<1048576?`${(a/1024).toFixed(1)} KB`:`${(a/1048576).toFixed(1)} MB`},Ee=(n,a="")=>{if(k||!n)return;const o=n.policy||{};oe&&typeof o.save_caches=="boolean"&&(oe.checked=o.save_caches),fe&&o.catalog_refresh_hours!=null&&(fe.value=String(o.catalog_refresh_hours)),fe&&typeof o.save_caches=="boolean"&&(fe.disabled=!o.save_caches),ae&&o.max_age_days!=null&&(ae.value=String(o.max_age_days)),le&&o.max_size_mb!=null&&(le.value=String(o.max_size_mb));const m=`${ve(n.total_bytes)} cached (App & artwork: ${ve(n.app_cache_bytes)} · Browser: ${ve(n.browser_cache_bytes)}).`;ne&&(ne.textContent=a?`${a} ${m}`:m),x.syncSaveCachesState()},Fe=async()=>{const n=++K;try{const a=await de("/api/v1/cache/status");if(k||n!==K)return;for(const o of H)o.disabled=!1;Ee(a)}catch{!k&&n===K&&ne&&(ne.textContent="Cache status unavailable.")}},we=async()=>{const n=++K;try{const a=await de("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!oe?.checked,catalog_refresh_hours:Number(fe?.value??6),max_age_days:Number(ae?.value||0),max_size_mb:Number(le?.value||0)}});if(k||n!==K)return;oe?.checked||We();const o=a?.removed_files>0?`Pruned ${a.removed_files} files (${ve(a.freed_bytes)}).`:"Policy saved.";Ee(a?.stats,o),x.refresh()}catch{!k&&n===K&&ne&&(ne.textContent="Could not update cache settings.")}};oe?.addEventListener("change",we),fe?.addEventListener("change",we),ae?.addEventListener("change",we),le?.addEventListener("change",we),ue?.addEventListener("click",async()=>{if(!ue||ue.disabled)return;const n=++K;ue.disabled=!0,ne&&(ne.textContent="Purging disposable cache...");try{const a=await de("/api/v1/cache/purge",{method:"POST",body:{}});if(k||n!==K)return;We(),x.refresh(),Ee(a?.stats,`Purged ${a?.removed_files||0} files (${ve(a?.freed_bytes||0)}).`)}catch{!k&&n===K&&ne&&(ne.textContent="Could not purge disposable cache.")}finally{k||(ue.disabled=!1)}}),x=Ia({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>oe?!!oe.checked:!0,getDestination:()=>be(),onFfmpegStatus:n=>{!k&&n&&ye(n)},onFinished:()=>{k||Fe()},isDisposed:()=>k}),re&&x.setFfmpegStatus(re),Fe(),x.refresh();const $e=n=>{if(t.querySelector(".pack-dialog[open]"))return;if(n.key==="Escape"){n.preventDefault(),_e();return}if(n.key!=="Tab")return;const a=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(T=>T.getClientRects().length>0);if(!a.length)return;const o=a[0],m=a[a.length-1];n.shiftKey&&document.activeElement===o?(n.preventDefault(),m.focus()):!n.shiftKey&&document.activeElement===m&&(n.preventDefault(),o.focus())};function _e(){if(k)return;k=!0,pe.destroy(),x.destroy(),window.clearTimeout(Ce),Ne.destroy(),j?.(),v(),O(),f();const n=document.getElementById("app");n&&(n.inert=!1),t.remove(),document.removeEventListener("keydown",$e),s?.focus&&s.focus()}t.querySelector('[data-act="close"]').addEventListener("click",_e);let ke=!1;return t.addEventListener("pointerdown",n=>{ke=n.target!==t}),t.addEventListener("mousedown",n=>{ke=n.target!==t}),t.addEventListener("click",n=>{const a=ke;ke=!1,n.target===t&&!a&&_e()}),document.addEventListener("keydown",$e),t._activate=()=>{const n=document.getElementById("app");n&&(n.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Aa="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",at="Could not check for updates right now. Try again later.",nt='Enable "Save caches on disk" above before preparing your library.',en=750;function st(e){if(!e||typeof e!="object")return"";const s=e.phase||"idle";if(s==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),r=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),d=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",p=typeof e.scan_phase=="string"?e.scan_phase:"",l=Math.max(0,Number(e.scan_files_read||0)),h=Math.max(0,Number(e.scan_files_to_read||0));if(p==="reading"&&h>0)return r>1?`Reading tags (${l.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files across ${r.toLocaleString("en-US")} folders)...`:`Reading tags (${l.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files)...`;const c=i===1?"item":"items";if(r>1){if(d&&t<r){const v=t+1;return i>0?`Scanning folder ${v.toLocaleString("en-US")} of ${r.toLocaleString("en-US")} (${d}) - ${i.toLocaleString("en-US")} ${c} found...`:`Scanning folder ${v.toLocaleString("en-US")} of ${r.toLocaleString("en-US")} (${d})...`}const g=Math.min(t,r);return i>0?`Scanning local folders (${g.toLocaleString("en-US")} / ${r.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${c})...`:`Scanning local folders (${g.toLocaleString("en-US")} / ${r.toLocaleString("en-US")} folders)...`}if(r===1){if(d)return i>0?`Scanning local folders (${d}, ${i.toLocaleString("en-US")} ${c} found)...`:`Scanning local folders (${d})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${c} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${c} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(s==="artwork"){const t=Number(e.art_total||0),r=Number(e.art_done||0);return t>0?`Caching artwork (${r.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(s==="waveforms"){const t=Number(e.waveforms_total||0),r=Number(e.waveforms_done||0);return t>0?`Building waveforms (${r.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(s==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),r=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),d=t===1?"thumbnail":"thumbnails",p=r===1?"waveform":"waveforms";let l=`Ready -- cached ${t.toLocaleString("en-US")} ${d} and ${r.toLocaleString("en-US")} ${p}`;if(i>0&&(l+=` (${i.toLocaleString("en-US")} already cached)`),l+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))l+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return l}return s==="cancelled"?typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":s==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":s==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function xe(e,s){if(!e)return;const t=!!s;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function Ia({startButton:e,cancelButton:s,progress:t,statusEl:r,metaEl:i=null,ffmpegBadge:d=null,ffmpegCheckEl:p=null,ffmpegLabelEl:l=null,doneScanBadge:h=null,doneArtworkBadge:c=null,doneWaveformsBadge:g=null,scanCheckEl:v=null,artworkCheckEl:L=null,waveformsCheckEl:j=null,stepEl:q=null,isSaveCachesEnabled:E=()=>!0,getDestination:w=()=>"portable",getFfmpegStatus:N=dt,startFfmpegInstall:D=ct,cancelFfmpegInstall:M=pt,getPrecacheStatus:y=ia,startPrecache:_=oa,cancelPrecache:F=ra,onFfmpegStatus:f=null,onFinished:b=null,pollMs:O=750,ffmpegPollMs:C=750,setTimer:A=(z,P)=>typeof window<"u"?window.setTimeout(z,P):setTimeout(z,P),clearTimer:B=z=>typeof window<"u"?window.clearTimeout(z):clearTimeout(z),isDisposed:W=()=>!1}={}){if(!e||!r)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},destroy:()=>{}};let z=!1,P=!1,G=!1,J=!1,R=!1,ee=0,U=null,se=null,Y=null,Z=null,te=null;const Se=p||d?.querySelector?.("[data-precache-ffmpeg-check]")||null,me=l||d?.querySelector?.("[data-precache-ffmpeg-label]")||null,u=h||i?.querySelector?.("[data-precache-done-scan]")||null,S=c||i?.querySelector?.("[data-precache-done-artwork]")||null,$=g||i?.querySelector?.("[data-precache-done-waveforms]")||null,Q=v||u?.querySelector?.("[data-precache-scan-check]")||null,Le=L||S?.querySelector?.("[data-precache-artwork-check]")||null,V=j||$?.querySelector?.("[data-precache-waveforms-check]")||null,Ce=e.textContent||"Prepare library";let re=null;const x=()=>z||W();function k(){i&&xe(i,!1)}function Ne(a){if(!a||typeof a!="object")return!1;const o=Number(a.art_total||0),m=Number(a.waveforms_total||0),T=Number(a.scan_folders_total||0),ce=typeof a.message=="string"?a.message:"";return o===0&&m===0&&T===0&&/no saved local folders/i.test(ce)}function be(a){if(!a||typeof a!="object")return{scan:!1,artwork:!1,waveforms:!1};if(Ne(a))return{scan:!1,artwork:!1,waveforms:!1};const o=a.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(m=>typeof a[m]=="boolean"))return{scan:!!a.scan_completed,artwork:!!a.artwork_completed,waveforms:!!a.waveforms_completed};if(o==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(o==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(o==="done"){const m=Number(a.waveforms_total||0),T=typeof a.message=="string"?a.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(T)||m>0&&a.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function Me(a,o){return o?"active":a?"ready":"pending"}function ye(a,o,m,T){if(!a)return;const ce=Me(m,T);a.dataset.state=ce,xe(a,!1),o&&xe(o,ce!=="ready")}function ie(a){if(x())return;a&&typeof a=="object"&&(re=a);const o=a&&typeof a=="object"?a:re,m=be(o),T=o&&typeof o=="object"&&o.phase||"";ye(u,Q,m.scan,T==="scanning"),ye(S,Le,m.artwork,T==="artwork"),ye($,V,m.waveforms,T==="waveforms"),k(),Te(o)}function Te(a){if(x()||!e)return;const o=be(a);!(a&&a.running)&&o.scan&&(!o.artwork||!o.waveforms)?e.textContent="Resume":e.textContent=Ce}function ge(a,o=0){if(x()||!d)return;let m="pending",T="FFmpeg",ce=!1;if(a==="ready")m="ready",T="FFmpeg",ce=!0;else if(a==="installing"){const Be=Math.round((Number(o)||0)*100);m="active",T=Be>0?`Installing FFmpeg (${Be}%)...`:"Installing FFmpeg..."}else a==="checking"?(m="active",T="Checking FFmpeg..."):a==="error"&&(m="error",T="FFmpeg install failed");d.dataset.state=m,xe(d,!1),xe(Se,!ce),me?me.textContent=T:d.textContent=T,k()}function X(a){x()||!a||typeof a!="object"||(se=a.state,ge(a.state||"missing",a.progress))}function pe(){Y!==null&&(B(Y),Y=null)}function oe(){if(Z!==null&&(B(Z),Z=null),te){const a=te;te=null,a()}}function fe(a){return new Promise(o=>{te=o,Z=A(()=>{Z=null,te=null,o()},a)})}function ae(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function le(a,o){if(!t)return;t.hidden=!1;const m=Math.max(1,Number(o)||1),T=Math.max(0,Math.min(Number(a)||0,m));t.max=m,t.value=T,t.setAttribute("value",String(T))}function ne(){t&&(t.hidden=!0)}function ue(){if(x()||P)return;const a=!!E();e.disabled=!a,a?r.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(r.textContent="",delete r.dataset.state):(r.textContent=nt,delete r.dataset.state)}function H(a){x()||(a?(e.disabled=!0,s&&(s.hidden=!1,s.disabled=R)):(e.disabled=!E(),s&&(s.hidden=!0,s.disabled=!1),ne()))}function K(a){if(x()||!a)return;const o=!!a.running;P=o,typeof a.ffmpeg_ready=="boolean"&&!J&&ge(a.ffmpeg_ready?"ready":"missing"),ie(a),r.textContent=st(a),a.phase==="error"?r.dataset.state="error":delete r.dataset.state,o?(H(!0),a.phase==="scanning"?a.scan_phase==="reading"&&Number(a.scan_files_to_read)>0?le(a.scan_files_read,a.scan_files_to_read):Number(a.scan_folders_total)>0&&Number(a.scan_folders_done)>0?le(a.scan_folders_done,a.scan_folders_total):Number(a.total)>0&&Number(a.done)>0?le(a.done,a.total):ae():(a.phase==="artwork"||a.phase==="waveforms")&&Number(a.total)>0?le(a.done,a.total):ae(),ve()):(pe(),H(!1),!E()&&a.phase==="idle"&&ue(),(a.phase==="done"||a.phase==="cancelled"||a.phase==="error")&&b?.(a))}function ve(){pe(),!x()&&(Y=A(()=>{Y=null,Ee()},O))}async function Ee(){if(x())return;const a=ee;try{const o=await y();if(x()||a!==ee)return;K(o)}catch(o){if(x()||a!==ee)return;P=!1,pe(),ie(null),H(!1),r.textContent=o?.message||"Could not read library preparation status.",r.dataset.state="error"}}async function Fe(){if(x()||(ue(),P))return;const a=++ee;try{const o=await y();if(x()||a!==ee||!o)return;o.running?K(o):(typeof o.ffmpeg_ready=="boolean"&&!["error","installing"].includes(se)&&ge(o.ffmpeg_ready?"ready":"missing"),ie(o),r.textContent=st(o),o.phase==="error"?r.dataset.state="error":delete r.dataset.state,ue())}catch{}}async function we(){if(P||x())return;if(!E()){e.disabled=!0,r.textContent=nt,r.dataset.state="error";return}const a=++ee,o=()=>x()||a!==ee;P=!0,R=!1,J=!1,pe(),H(!0),ae(),delete r.dataset.state,ie(re),ge("checking"),r.textContent="Checking FFmpeg...";try{G=!0;let m=await N();if(o())return;if(G=!1,m&&(X(m),f?.(m)),R){P=!1,H(!1),r.textContent="Library preparation cancelled.";return}if(m?.state!=="ready"){if(J=!0,m?.state!=="installing"){if(r.textContent="Installing FFmpeg...",ge("installing",0),U=D(w()),m=await U,U=null,o())return;m&&(X(m),f?.(m))}for(;!x()&&!R&&m?.state==="installing";){const ce=Math.round((Number(m.progress)||0)*100);if(X(m),ce>0?(le(ce,100),r.textContent=`Installing FFmpeg (${ce}%)...`):(ae(),r.textContent="Installing FFmpeg..."),await fe(C),x()||R)break;if(m=await N(),o())return;m&&(X(m),f?.(m))}if(o())return;if(J=!1,R||m?.state==="cancelled"){P=!1,H(!1),r.textContent="Library preparation cancelled.";return}if(m?.state!=="ready"){P=!1,H(!1),X({state:"error"}),r.textContent=m?.error?.message||m?.actionable_reason||"FFmpeg installation failed.",r.dataset.state="error";return}}if(R){P=!1,H(!1),r.textContent="Library preparation cancelled.";return}ae(),r.textContent="Preparing library...",U=_();const T=await U;if(U=null,o())return;K(T)}catch(m){if(o())return;U=null,(G||J)&&X({state:"error"}),G=!1,J=!1,P=!1,pe(),ie(null),H(!1),r.textContent=m?.message||"Library preparation could not start.",r.dataset.state="error"}}async function $e(){if(!(!P||x()||R)){ee++,R=!0,pe(),oe(),s&&(s.disabled=!0),r.textContent="Cancelling...";try{if(G){G=!1,P=!1,ge(se||(re?.ffmpeg_ready?"ready":"pending")),H(!1),r.textContent="Library preparation cancelled.";return}if(U&&await U,U=null,J){const o=await M();if(!x()&&o&&(X(o),f?.(o)),J=!1,x())return;P=!1,ie(re),H(!1),r.textContent="Library preparation cancelled.";return}const a=await F();if(x())return;a?.running?ve():K(a||{running:!1,phase:"cancelled",message:"Library preparation cancelled."})}catch(a){if(x())return;P=!1,ie(null),H(!1),r.textContent=a?.message||"Could not cancel library preparation.",r.dataset.state="error"}}}function _e(){z=!0,e.removeEventListener?.("click",ke),s?.removeEventListener?.("click",n),pe(),oe()}xe(q,!0),ie(null);function ke(){we()}function n(){$e()}return e.addEventListener("click",ke),s?.addEventListener("click",n),{start:we,cancel:$e,refresh:Fe,syncSaveCachesState:ue,setFfmpegStatus:X,destroy:_e}}function Na(e,s){const t=(Number(e)||0)/1048576,r=(Number(s)||0)/1048576;return r>0?`${t.toFixed(1)} / ${r.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Ra({button:e,status:s,link:t,installButton:r=null,cancelButton:i=null,progress:d=null,check:p,getStatus:l=null,startDownload:h=null,cancelDownload:c=null,flushProfile:g=null,applyUpdate:v=null,pollMs:L=400,setTimer:j=(w,N)=>typeof window<"u"?window.setTimeout(w,N):setTimeout(w,N),clearTimer:q=w=>typeof window<"u"?window.clearTimeout(w):clearTimeout(w),isDisposed:E=()=>!1}){if(!e||!s)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const w=e.textContent;let N=!1,D=!1,M=!1,y=!1,_=null,F=null,f="",b=!1,O="download";const C=()=>N||E();function A(){F!==null&&(q(F),F=null)}function B(){d&&(d.hidden=!0)}function W(){d&&(d.hidden=!1,d.max=1,d.removeAttribute("value"))}function z(u,S){if(!d)return;const $=Number(S)||0;if($<=0){W();return}const Q=Math.max(0,Math.min(Number(u)||0,$));d.hidden=!1,d.max=$,d.value=Q,d.setAttribute("value",String(Q))}function P(u){!r||!u||(O="download",r.textContent=`Update to v${u}`,r.hidden=!1,r.disabled=!1)}function G(u){!r||!u||(O="apply",r.textContent=`Restart & install v${u}`,r.hidden=!1,r.disabled=!1)}function J(){A(),!(C()||typeof l!="function")&&(F=j(()=>{F=null,ee()},L))}function R(u){if(C()||!u||typeof u!="object")return;const S=String(u.phase||"idle"),$=String(u.version||f||"");if($&&(f=$),u.running||S==="checking"||S==="downloading"||S==="verifying"||S==="extracting"){M=!0,e.disabled=!0,r&&(r.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete s.dataset.state,S==="downloading"?(s.textContent=`${$?`Downloading v${$}`:"Downloading update"} (${Na(u.downloaded_bytes,u.total_bytes)})...`,Number(u.total_bytes)>0?z(u.downloaded_bytes,u.total_bytes):W()):S==="verifying"?(s.textContent="Verifying SHA-256 checksum...",W()):S==="extracting"?(s.textContent=$?`Extracting v${$}...`:"Extracting update...",W()):(s.textContent=u.message||"Checking release metadata...",W()),J();return}if(M=!1,A(),B(),i&&(i.hidden=!0,i.disabled=!1),S==="ready"||u.ready){e.disabled=!1,s.textContent=`${$?`v${$}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,s.dataset.state="ok",G($||"latest");return}if(S==="applying"){y=!0,e.disabled=!0,r&&(r.disabled=!0),i&&(i.disabled=!0),delete s.dataset.state,s.textContent=$?`Restarting to install v${$}...`:"Restarting to install update...";return}if(S==="cancelled"){e.disabled=!1,delete s.dataset.state,s.textContent=u.message||"Update download cancelled.",f&&b&&P(f);return}S==="error"&&(e.disabled=!1,s.textContent=u.error||u.message||"Automatic update failed.",s.dataset.state="error",f&&b&&P(f))}async function ee(){if(!(C()||typeof l!="function"))try{const u=await l();if(C())return;R(u)}catch(u){if(C())return;M=!1,A(),B(),e.disabled=!1,i&&(i.hidden=!0),s.textContent=u?.message||"Could not read update status.",s.dataset.state="error"}}async function U(){if(!(C()||typeof l!="function"))try{const u=await l();if(C()||!u)return;(u.running||u.ready||u.phase==="ready"||u.phase==="applying")&&R(u)}catch{}}async function se(){if(!(C()||D||M||y||typeof h!="function")){M=!0,A(),e.disabled=!0,r&&(r.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),W(),delete s.dataset.state,s.textContent=f?`Starting download for v${f}...`:"Starting update download...";try{const u=await h();if(C())return;R(u)}catch(u){if(C())return;M=!1,A(),B(),e.disabled=!1,i&&(i.hidden=!0),s.textContent=u?.message||"Could not start the update download.",s.dataset.state="error",f&&b&&P(f)}}}async function Y(){if(!(C()||!M||y||typeof c!="function")){A(),i&&(i.disabled=!0),s.textContent="Cancelling update...";try{const u=await c();if(C())return;R(u||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(u){if(C())return;M=!1,B(),e.disabled=!1,i&&(i.hidden=!0),s.textContent=u?.message||"Could not cancel the update download.",s.dataset.state="error"}}}async function Z(){if(C()||y||typeof v!="function")return;y=!0,A(),e.disabled=!0,r&&(r.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),B(),delete s.dataset.state;const u=f;s.textContent=u?`Restarting to install v${u}...`:"Restarting to install update...";try{typeof g=="function"&&await Promise.resolve().then(()=>g()).catch(()=>{});const S=await v();if(C())return;S&&R({...S,phase:"applying"})}catch(S){if(C())return;y=!1,e.disabled=!1,r&&(r.disabled=!1),s.textContent=S?.message||"Could not install the update.",s.dataset.state="error"}}function te(){A(),_?.abort(),_=null}function Se(){N=!0,te()}async function me(){if(!(D||M||y||C())){D=!0,_=new AbortController,e.disabled=!0,e.textContent="Checking...",s.textContent="Checking GitHub for the latest release...",delete s.dataset.state,t&&(t.hidden=!0),r&&(r.hidden=!0),i&&(i.hidden=!0),B();try{const u=await p({signal:_.signal});if(C()||_?.signal.aborted)return;const S=u?.current_version||gt,$=u?.latest_version||"";if(u?.update_available&&$){f=$,b=u.can_self_update===!0;const Q=`Update available: v${$} (you have v${S}).`;s.textContent=!b&&u.update_disabled_reason?`${Q} ${u.update_disabled_reason}`:Q,s.dataset.state="ok",t&&(t.href=typeof u.release_url=="string"&&u.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?u.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),r&&(b?P($):r.hidden=!0)}else $?(f="",b=!1,s.textContent=`You are up to date (v${S}).`,s.dataset.state="ok",r&&(r.hidden=!0)):(f="",b=!1,s.textContent=at,s.dataset.state="error")}catch{if(C()||_?.signal.aborted)return;s.textContent=at,s.dataset.state="error"}finally{D=!1,_=null,C()||(!M&&!y&&(e.disabled=!1),e.textContent=w)}}}return e.addEventListener("click",()=>{me()}),r?.addEventListener("click",()=>{O==="apply"?Z():se()}),i?.addEventListener("click",()=>{Y()}),{run:me,refresh:U,download:se,cancelDownload:Y,apply:Z,cancel:te,destroy:Se}}function Ua({button:e,status:s,confirmClear:t,clear:r,onDone:i,isDisposed:d=()=>!1}){const p=e.textContent;let l=!1;async function h(){if(!(l||!t())){l=!0,e.disabled=!0,e.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await r(),d()||i()}catch{if(d())return;s.textContent=Aa,s.dataset.state="error",s.hidden=!1}finally{l=!1,d()||(e.disabled=!1,e.textContent=p)}}}return e.addEventListener("click",()=>{h()}),{run:h}}var Da="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",Oa="The limit is from 2% to 80%.",za=5e3,Va=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function ja(e,s,{save:t=I,openAbout:r=Ba,setTimer:i=(p,l)=>setTimeout(p,l),clearTimer:d=p=>clearTimeout(p)}={}){const p=e.querySelector('select[data-field="processorUse"]'),l=e.querySelector('input[data-field="processorLimit"]'),h=e.querySelector("[data-processor-limit-hint]"),c=e.querySelector("[data-processor-limit-hints]"),g=e.querySelector("[data-processor-limit-note]");let v=null;const L=()=>{v!==null&&d(v),v=null,c?.classList?.remove("is-noting"),g&&(g.textContent="")},j=()=>{g&&(v!==null&&d(v),c?.classList?.add("is-noting"),g.textContent=Oa,v=i(()=>{v=null,L()},za))};if(!p||!l)return;let q={processorUse:et(s?.processorUse),processorLimit:Je(s?.processorLimit)};const E=()=>{const w=ca(q);p.value=w.level,l.value=String(w.limit),l.disabled=!w.readsUse,h&&(h.textContent=Va[w.level])};E(),p.addEventListener("change",()=>{q={processorUse:et(p.value),processorLimit:null},L(),t(q),E()}),l.addEventListener("change",()=>{const w=String(l.value??"").trim()===""?NaN:Number(l.value);Number.isFinite(w)&&(w<2||w>80)?j():L(),q={...q,processorLimit:Je(l.value)},t({processorLimit:q.processorLimit}),E()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",w=>{w.preventDefault(),r(e)})}function Ba(e){Oe("about",he().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),Ha())}function rt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function Ha(){const e=document.getElementById("about-processor-use");if(e){rt(e);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const r=new MutationObserver(()=>{const d=document.getElementById("about-processor-use");d&&(i(),rt(d))});function i(){r.disconnect(),clearTimeout(t)}r.observe(s,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function tn(){const e=document.getElementById("modal-host")||document.body,s=e.querySelector?.("[data-settings-modal]");if(s){s.querySelector?.('[data-act="close"]')?.focus();return}const t=Fa();e.appendChild(t),t._activate?.()}export{Aa as CLEAR_CACHE_FAILED,qa as MPV_DESKTOP_NOTE,Pa as MPV_LOCAL_VIDEO_HINT,nt as PRECACHE_CACHE_DISABLED_NOTE,en as PRECACHE_POLL_MS,Va as PROCESSOR_LIMIT_HINTS,za as PROCESSOR_LIMIT_NOTE_MS,Oa as PROCESSOR_LIMIT_RANGE_TEXT,Da as PROCESSOR_USE_HINT,at as UPDATE_CHECK_FAILED,Ua as bindClearCache,Ia as bindLibraryPrecache,Ta as bindMpvSection,ja as bindProcessorUse,Ra as bindUpdateCheck,st as formatPrecacheStatus,Ma as mpvSettingsSectionHtml,Ba as openProcessorAbout,tn as openSettings};
