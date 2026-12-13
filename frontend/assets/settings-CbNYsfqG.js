import{$i as je,Ci as gt,H as $t,Ht as Pt,Ii as Mt,Jr as vt,L as z,O as qt,Rt as Tt,U as At,Ur as Ft,Ut as Nt,Vr as It,W as Ve,Wt as Rt,Zr as Ut,_ as be,_r as Dt,ai as Ot,b as zt,c as Vt,cs as jt,ea as Bt,en as Ht,f as Wt,fi as Gt,gr as Kt,ki as Ye,m as Yt,n as Zt,na as bt,qi as Qt,r as Xt,s as Jt,ss as ea,t as ta,ta as aa,ur as na,zt as Ge}from"./state-DnbbKS56.js";import{n as tt}from"./sources-DXiiA-jq.js";import{Gt as sa,I as at,Kt as ra,Nt as ia,S as oa,Ut as la,Wt as ca,_ as da,b as yt,d as nt,f as Be,g as pa,h as wt,i as ua,m as kt,p as st,qt as fa,v as ha,x as Ze,y as ma}from"./index-CtDyKNF-.js";import{r as ce}from"./capture-client-CrJE-g6o.js";import{Sn as ga,en as va,on as ba}from"./visualizer-settings-BuX2XPhe.js";import{n as rt}from"./tuner-background-DAnFWA5I.js";import{C as it,b as ot,y as lt}from"./stream-quality-BCS7UeAR.js";import{d as ct,f as dt,n as ya,p as wa,r as ka}from"./processor-budget-CxltLoGI.js";async function St(e,{ensurePlaylists:n=!1}={}){return n&&await Ye(e),!be().favorites.length&&!gt().length?{}:(Ot().loaded||await vt({request:e}),Ut())}async function Sa(e,n=ce){const t=e.include_images!==!1&&await St(n,{ensurePlaylists:e.playlist_ids?.length!==0});return n("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function Ca(e){const n=new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:n.endsWith(".m3u8")?"hls":n.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(e.type)?"live":"on-demand",_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function pt(e){if(!e.ok)throw new Error(e.error);return e}function _a(e,n){const t=new Set(be().favorites.map(c=>c.id)),s=[],i=[],p=[];for(const c of e.favorites){const g=c.destination_id;if(!g)throw new Error("The pack is missing a destination favorite ID.");t.has(g)||(s.push(Ca({...c,id:g})),t.add(g)),i.push([g,c.categories]),p.push([g,e.favorite_names?.[c.id]||c.custom_name])}const l=Jt(s,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");n.favorites=l.added,n.favorites_skipped=e.favorites.length-l.added;const o=new Set(e.categories);for(const[,c]of i)for(const g of c)o.add(g);const h=pt(ia(o,i));n.categories=h.added,n.categories_skipped=h.skipped,n.names_skipped=pt(oa(p)).skipped}async function xa(e,n=ce){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Yt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,s]=await Promise.all([ua(e),St(n)]),{names:i}=Gt(),p=be().favorites.filter(c=>!zt(c)).map(c=>({id:c.id,title:c.title,stream_url:c.stream_url,effective_main:Qt(c).main,custom_name:i.get(c.id)||c.custom_name||""}));let l,o;const h=[];try{l=await n("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:p,picture_keys:s,favorite_room:Math.max(0,ta-p.length)}}),o={...l.summary,favorites:0,categories:0},_a(l,o)}catch(c){h.push(c?.message||"Media pack import failed.")}finally{const[c,g]=await Promise.allSettled([Ye(n,{refresh:!0}),vt({request:n,afterCurrent:!0})]);c.status==="rejected"&&h.push("Could not refresh playlists."),g.status==="rejected"?h.push("Could not refresh station images."):g.value?.problem&&h.push("Could not refresh station images: "+g.value.problem),o&&aa()}if(h.length){const c=o?_t({...l,summary:o}).replace(/\.?$/,". "):"";throw new Error(c+h.join(" "))}return{...l,summary:o}}var Ne=["other reason","other reasons"],La=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,n])=>e.map(t=>[t,n]))),Ie=(e,[n,t])=>e+" "+(e===1?n:t);function Ea(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const n=new Map;for(const[l,o]of Object.entries(e)){const h=Number(o);if(!Number.isInteger(h)||h<=0)continue;const c=La.get(l)??Ne;n.set(c,(n.get(c)||0)+h)}const t=[...n].sort((l,o)=>(l[0]===Ne)-(o[0]===Ne)||o[1]-l[1]),s=t.slice(0,2).filter(([l])=>l!==Ne),i=t.reduce((l,[,o])=>l+o,0)-s.reduce((l,[,o])=>l+o,0),p=s.map(([l,o])=>Ie(o,l));return i&&p.push(Ie(i,Ne)),p.length?" ("+p.join(", ")+")":""}function Ct({omitted_urls:e,omitted_streams:n,promoted_backups:t,skipped_images:s,local_favorites:i,withheld_reasons:p,skipped_unsupported_favorites:l,withheld_images:o,omitted_logos:h}){const c=[];return i&&c.push(i+" local-file "+(i===1?"favorite":"favorites")+" left out"),l>0&&c.push(Ie(l,["unsupported favorite","unsupported favorites"])+" left out"),s&&c.push(s+" skipped "+(s===1?"image":"images")),o>0&&c.push(Ie(o,["withheld image","withheld images"])),h>0&&c.push(Ie(h,["omitted logo","omitted logos"])),e&&c.push(e+" withheld "+(e===1?"address":"addresses")+Ea(p)),n&&c.push(n+" omitted "+(n===1?"entry":"entries")),t&&c.push(t+" promoted "+(t===1?"backup":"backups")),c.length?" "+c.join(", ")+".":""}function $a(e){if(!e)return"";const n=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"image","images"]].filter(([t])=>t>0).map(([t,s,i])=>t+" "+(t===1?s:i));return n.length?" Included "+n.join(", ")+".":""}function _t({name:e,summary:n,...t}){const s=[[n.playlists,"playlist","playlists"],[n.favorites,"favorite","favorites"],[n.categories,"category","categories"],[n.images,"image","images"]].map(([l,o,h])=>"+"+l+" "+(l===1?o:h)).join(", "),i=(n.playlists_skipped||0)+(n.favorites_skipped||0),p=[];return n.categories_skipped&&p.push(n.categories_skipped+(n.categories_skipped===1?" category":" categories")+" skipped at the limit"),n.names_skipped&&p.push(n.names_skipped+(n.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+s+(i?" ("+i+" duplicate"+(i===1?"":"s")+" skipped)":"")+(p.length?" ("+p.join(", ")+")":"")+Ct(t)}function Pa(e,{list:n=Ye,flush:t=je,create:s=Sa,importFile:i=xa,openFolder:p=Ze}={}){const l=e.querySelector("[data-media-packs]"),o=l.querySelector("dialog"),h=o.querySelector("form"),c=l.querySelector('[role="status"]'),g=l.querySelector("[data-pack-folder]"),y=l.querySelector('input[type="file"]'),L=l.querySelector("[data-pack-export]"),R=l.querySelector("[data-pack-import]"),A=h.querySelector(".pack-dialog-error"),T=h.querySelector('[type="submit"]'),w=o.querySelector("[data-pack-cancel]"),U=T.textContent;function V(k,x){c.dataset.state="error",c.textContent=k,o.open?(A.textContent=k,A.hidden=!1,x?x.focus():A.scrollIntoView?.({block:"nearest"})):c.scrollIntoView?.({block:"nearest"})}async function E(k){if(!L.disabled){L.disabled=R.disabled=!0,g.hidden=!0,delete c.dataset.state,A.hidden=!0;try{await k()}catch(x){V(x?.message||"Media pack operation failed.")}finally{L.disabled=R.disabled=!1}}}L.addEventListener("click",()=>E(async()=>{c.textContent="Loading playlists...";const k=await n();if(!l.isConnected)return;const x=h.querySelector("[data-pack-playlists]");x.replaceChildren(),x.parentElement.hidden=!k.length;for(const F of k){const q=document.createElement("label"),$=document.createElement("input");$.type="checkbox",$.name="playlist",$.value=F.id,$.checked=!0,q.append($,document.createTextNode(F.name)),x.append(q)}h.elements.packName.value.trim()||(h.elements.packName.value=k.length===1&&k[0].name?.trim()||"My Media Pack"),c.textContent="",o.showModal(),h.elements.packName.focus()})),o.addEventListener("close",()=>(g.hidden?L:g).focus()),o.addEventListener("cancel",k=>{T.disabled&&k.preventDefault()}),w.addEventListener("click",()=>{w.disabled||o.close()}),h.addEventListener("submit",k=>{if(k.preventDefault(),T.disabled||!o.open)return;const x=new FormData(h),F=String(x.get("packName")||"").trim();if(!F)return V("Enter a pack name.",h.elements.packName);const q=x.getAll("type");if(!q.length)return V("Choose at least one media type.",h.querySelector('[name="type"]'));E(async()=>{w.disabled=T.disabled=!0,T.textContent=c.textContent="Exporting media pack...";try{const $=await t();if(!$?.saved)throw new Error($?.error?.message||"Could not save your latest profile before exporting.");const v=await s({name:F,description:x.get("description"),media_types:q,playlist_ids:x.getAll("playlist"),include_favorites:x.has("favorites"),include_images:x.has("images")});if(!v?.filename||!v.path)throw new Error("The app did not confirm where the pack was saved.");c.textContent="Saved "+v.filename+" in app downloads ("+v.path+")."+$a(v.summary)+Ct(v),g.hidden=!1,o.close(),c.scrollIntoView?.({block:"nearest"})}finally{w.disabled=T.disabled=!1,T.textContent=U}})}),R.addEventListener("click",()=>y.click()),y.addEventListener("change",()=>{const k=y.files[0];y.value="",k&&E(async()=>{c.textContent="Importing media pack...",c.textContent=_t(await i(k))})}),g.addEventListener("click",async()=>{try{await p()}catch(k){V(k?.message||"Could not open the downloads folder.")}})}var Ma="/api/v1/backup/create",qa="Back up my data",Ta="Creating backup…",Aa="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Fa="Backup failed: the backup could not be created.";function xt(e={}){return ce(Ma,{...e,method:"POST",body:{}})}function He(e){const n=Number(e);return Number.isInteger(n)&&n>0?n:0}function We(e,n,t){return`${e} ${e===1?n:t}`}function Na(e){const n=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let s=`Backup saved: ${n} (${We(He(t.favorites),"favorite","favorites")}, ${We(He(t.playlists),"playlist","playlists")})`;const i=He(t.favorites_skipped);return i&&(s+=`. ${We(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),s}var Ke=class extends Error{constructor(e){super(Aa),this.name="BackupFlushError",this.cause=e}};async function Ia({flush:e=je,create:n=xt,suspend:t=bt}={}){const s=t();try{let i;try{i=await e()}catch(p){throw new Ke(p)}if(i?.saved!==!0)throw new Ke(null);return await n()}finally{s()}}function Ra(e){if(e instanceof Ke)return e.message;const n=typeof e?.message=="string"?e.message.trim():"";return n?`Backup failed: ${n}`:Fa}function Ua({button:e,status:n,openButton:t,flush:s=je,create:i=xt,openFolder:p=Ze,isDisposed:l=()=>!1}){let o=!1;t.hidden=!0;function h(y,L){n.textContent=y,n.dataset.state=L}async function c(){if(!o){o=!0,e.disabled=!0,e.textContent=Ta,t.hidden=!0,h("","checking");try{const y=await Ia({flush:s,create:i});if(l())return;h(Na(y),"ready"),t.hidden=!1}catch(y){if(l())return;h(Ra(y),"error")}finally{o=!1,l()||(e.disabled=!1,e.textContent=qa)}}}async function g(){t.disabled=!0;try{await p()}catch(y){if(l())return;h(`The folder could not be opened: ${typeof y?.message=="string"&&y.message.trim()?y.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{c()}),t.addEventListener("click",()=>{g()}),{backUp:c,open:g}}var Da={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Lt="0.2.54",Oa="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",za="Embedded MPV activates in the Windows desktop app.";function Va(){return`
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
            <span class="description" data-mpv-note hidden>${za}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${Oa}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function ja(e,{isDisposed:n=()=>!1,onStatus:t}={}){const s=new AbortController,i=()=>s.signal.aborted||n(),p=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),o=e.querySelector("[data-mpv-detail]"),h=e.querySelector("[data-mpv-progress]"),c=e.querySelector("[data-mpv-progress-bar]"),g=e.querySelector("[data-mpv-destination]"),y=e.querySelector('[data-act="mpv-install"]'),L=e.querySelector('[data-act="mpv-cancel"]'),R=e.querySelector('[data-act="mpv-remove"]'),A=e.querySelector("[data-mpv-note]"),T=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!y||!T)return{destroy(){}};let w=0,U=null,V=0;function E(v){return Math.max(0,Math.min(100,Math.round((Number(v?.progress)||0)*100)))}function k(v){if(i())return;U=v,t?.(v);const m=v?.state==="installing",N=v?.state==="error";let D="MPV not installed",O="missing";m?(D=`Installing MPV (${E(v)}%)...`,O="installing"):v?.state==="ready"?(D=v.version?`MPV installed (${v.version})`:"MPV installed",O="ready"):N&&(D=v.error?.message||v.actionable_reason||"MPV could not be installed.",O="error"),l.textContent=D,l.dataset.state=O,p&&(p.textContent=v?.state==="ready"?"MPV is ready for local video.":m?"Downloading the official Windows x86_64 build.":D),o&&(o.textContent=[v?.version,v?.mpv_path].filter(Boolean).join(" | ")),h&&(h.hidden=!m),c&&(c.style.width=`${E(v)}%`),y.disabled=m,g&&(g.disabled=m),L&&(L.hidden=!m),R&&(R.disabled=m||v?.managed!==!0||v?.state!=="ready"),A&&(A.hidden=v?.embedded_supported!==!1),m&&q()}function x(v){i()||(l.textContent=v?.message||"MPV status could not be checked.",l.dataset.state="error",p&&(p.textContent=l.textContent),h&&(h.hidden=!0))}async function F(){const v=++V;clearTimeout(w),w=0;try{const m=await sa();!i()&&v===V&&k(m)}catch(m){const N=ca();!i()&&v===V&&(N?k(N):x(m))}}function q(){clearTimeout(w),i()||(w=setTimeout(F,750))}async function $(v){y.disabled=!0,L&&(L.disabled=!0),R&&(R.disabled=!0);try{await v(),await F()}catch(m){i()||x(m)}finally{if(i())return;const m=U?.state==="installing";y.disabled=m,g&&(g.disabled=m),L&&(L.disabled=!1),R&&(R.disabled=m||U?.managed!==!0||U?.state!=="ready")}}return T.checked=be().settings.useMpvForLocalVideo!==!1,T.addEventListener("change",()=>z({useMpvForLocalVideo:T.checked}),{signal:s.signal}),y.addEventListener("click",()=>{const v=g?.value==="user"?"user":"portable";$(()=>ra(v))},{signal:s.signal}),L?.addEventListener("click",()=>$(()=>la()),{signal:s.signal}),R?.addEventListener("click",()=>{U?.managed===!0&&$(async()=>{await fa(U.source),Wt("mpv-removed")})},{signal:s.signal}),F(),{refresh:F,destroy(){s.abort(),clearTimeout(w),w=0}}}function Ba(){const e=be(),n=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${Ht.map(({id:a,label:d})=>`<option value="${a}">${d}</option>`).join("")}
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
              ${Zt.map(a=>`<option value="${a}">${Xt[a]}</option>`).join("")}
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
              ${Pt.map(a=>`<option value="${a}">${Nt[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${rt.label}</label>
              <span class="description">${rt.description}</span>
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
              ${Object.entries(na).map(([a,d])=>`<option value="${a}">${d}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,d)=>{const C=-12+d;return`<option value="${C}">${C>0?"+":""}${C} dB</option>`}).join("")}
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
                  ${lt.map(a=>`<li><strong>${ot[a]}</strong>: ${Da[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${lt.map(a=>`<option value="${a}">${ot[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${Za}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${ka.map(a=>`<option value="${a}">${ya[a]}</option>`).join("")}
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
              Managed install: <strong>${st}</strong> from
              <a href="https://github.com/${Be}" target="_blank" rel="noreferrer">${Be}</a>
              (${nt}). This GPL build is downloaded only after confirmation, verified against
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
        ${Va()}
        <section>
          <h3>Sources</h3>
          ${tt.map(a=>`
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
              <span id="settings-station-images-note" class="description">${It}</span>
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
              <span id="settings-precache-note" class="description">Installs FFmpeg and MPV if needed, scans your saved folders, and pre-caches embedded artwork and audio waveforms so browsing and playback stay instant.</span>
              <progress data-precache-progress max="1" value="0" style="width:100%; max-width:360px; margin-top:6px;" hidden></progress>
              <div class="precache-meta" data-precache-meta>
                <span class="precache-badge" data-precache-ffmpeg-badge data-state="pending">
                  <svg class="precache-check-icon" data-precache-ffmpeg-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-ffmpeg-label>FFmpeg</span>
                </span>
                <span class="precache-badge" data-precache-mpv-badge data-state="pending">
                  <svg class="precache-check-icon" data-precache-mpv-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-mpv-label>MPV</span>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${Lt} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${tt.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const s=t.querySelector('select[data-field="theme"]');s.value=e.settings.theme,s.addEventListener("change",()=>z({theme:s.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>z({defaultMode:i.value}));const p=t.querySelector('select[data-field="libraryCardSize"]');p.value=qt(e.settings.libraryCardSize),p.addEventListener("change",()=>z({libraryCardSize:p.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=e.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>z({hideFavoriteMoveButtons:l.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=Rt(e.settings.tunerCardSize),o.addEventListener("change",()=>z({tunerCardSize:o.value}));const h=t.querySelectorAll("input[data-show-tab]"),c=t.querySelector('[data-act="processor-about"]');function g(a){for(const d of h)d.checked=Ge(d.dataset.showTab,a);c.hidden=!Ge("about",a)}g(e.settings);for(const a of h)a.disabled||a.addEventListener("change",()=>z({tabsShown:{...be().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const y=Ve("settings-change",g),L=t.querySelector('input[data-field="tunerVisualizerBackground"]');let R=null;L&&(L.checked=e.settings.tunerVisualizerBackground===!0,L.addEventListener("change",()=>z({tunerVisualizerBackground:L.checked})),R=Ve("settings-change",a=>{L.checked=a.tunerVisualizerBackground===!0}));const A=t.querySelector('input[data-field="soundMeter"]');A.checked=e.settings.soundMeter!==!1,A.addEventListener("change",()=>z({soundMeter:A.checked}));const T=t.querySelector('select[data-field="bestStreamMode"]');T.value=it(e.settings),T.addEventListener("change",()=>z({bestStreamMode:it({bestStreamMode:T.value})}));const w=t.querySelector('[data-field="volumeLevelling"]'),U=t.querySelector('[data-field="levellingPreamp"]'),V=t.querySelector("[data-levelling-preamp]"),E=t.querySelector("#night-mode"),k=t.querySelector("#night-schedule"),x=t.querySelector("#night-start"),F=t.querySelector("#night-end");E.addEventListener("change",()=>z(jt(be().settings,E.checked))),k.addEventListener("change",()=>z({loudnessScheduleEnabled:k.checked,loudnessOverrideUntil:0}));for(const[a,d]of[[x,"loudnessScheduleStart"],[F,"loudnessScheduleEnd"]])a.addEventListener("change",()=>z({[d]:a.value,loudnessOverrideUntil:0}));const q=Ve("loudness-change",a=>{E.checked=a});function $(a){E.checked=ea(a).enabled,k.checked=a.loudnessScheduleEnabled,x.value=a.loudnessScheduleStart,F.value=a.loudnessScheduleEnd,x.disabled=F.disabled=!k.checked,w.value=Kt(a),U.value=String(Dt(a)),V.hidden=w.value==="off"}$(e.settings);const v=Ve("settings-change",$);w.addEventListener("change",()=>z({volumeLevelling:w.value})),U.addEventListener("change",()=>z({levellingPreamp:Number(U.value)})),en(t,e.settings);const m=t.querySelector('input[data-field="showTechnicalDetails"]');m.checked=e.settings.showTechnicalDetails===!0,m.addEventListener("change",()=>z({showTechnicalDetails:m.checked}));const N=t.querySelector('input[data-field="showExplicitContent"]');N.checked=e.settings.showExplicitContent===!0,N.addEventListener("change",()=>$t(N.checked));const D=t.querySelector('input[data-field="recordingEnabled"]');D.checked=e.settings.recordingEnabled!==!1;const O=t.querySelector('select[data-field="recordingQuality"]');O.value=e.settings.recordingQuality,O.disabled=!D.checked,D.addEventListener("change",()=>{O.disabled=!D.checked,z({recordingEnabled:D.checked})}),O.addEventListener("change",()=>z({recordingQuality:O.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>At(a.dataset.source,a.checked));const me=t.querySelector("[data-ffmpeg-destination]"),de=t.querySelector("[data-ffmpeg-summary]"),pe=t.querySelector("[data-ffmpeg-state]"),Te=t.querySelector("[data-ffmpeg-detail]"),Z=t.querySelector("[data-ffmpeg-progress]"),I=t.querySelector("[data-ffmpeg-progress-bar]"),ee=t.querySelector('[data-act="ffmpeg-install"]'),Q=t.querySelector('[data-act="ffmpeg-repair"]'),j=t.querySelector('[data-act="ffmpeg-cancel"]'),X=t.querySelector('[data-act="ffmpeg-remove"]'),B=t.querySelector("[data-ffmpeg-destination-note]"),ye=t.querySelector("[data-runtime-portable]"),ie=t.querySelector("[data-runtime-downloads]"),u=t.querySelector("[data-runtime-tools]"),S=t.querySelector("[data-runtime-writable]"),P=t.querySelector('[data-act="open-downloads"]'),te=t.querySelector("#settings-server-port"),Le=t.querySelector('[data-act="save-server-port"]'),H=t.querySelector("[data-server-port-status]");let ke=0,Se=null,oe=null,_=!1;const Re=ja(t,{isDisposed:()=>_,onStatus:a=>oe?.setMpvStatus(a)});function ne(){return me.value}function Ce(a){const d=ne()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${st} from ${Be}?

Download size: ${nt}.
Destination: ${d}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function M(a){if(_)return;Se=a;const d=a.state==="installing",C=a.state.charAt(0).toUpperCase()+a.state.slice(1);pe.textContent!==C&&(pe.textContent=C),pe.dataset.state=a.state,de.textContent=a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.actionable_reason||a.error?.message||"A capable FFmpeg toolchain is not available.",Te.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),Z.hidden=!d,I.style.width=`${Math.round((a.progress||0)*100)}%`,ee.disabled=d,me.disabled=d,Q.hidden=d||!["error","cancelled"].includes(a.state),j.hidden=!d,X.hidden=!(a.managed&&["portable","LocalAppData"].includes(a.source))||d,oe?.setFfmpegStatus(a),d&&De()}function Ae(a){_||(pe.textContent="Unavailable",pe.dataset.state="error",de.textContent=a?.message||"FFmpeg status could not be checked.")}async function Ue(){window.clearTimeout(ke);try{const a=await wt();_||M(a)}catch(a){_||Ae(a)}}function De(){window.clearTimeout(ke),_||(ke=window.setTimeout(Ue,750))}async function Ee(a){for(const d of[ee,Q,j,X])d.disabled=!0;try{const d=await a();_||M(d)}catch(d){_||Ae(d)}finally{if(_)return;const d=Se?.state==="installing";ee.disabled=d,me.disabled=d,Q.disabled=!1,j.disabled=!1,X.disabled=!1}}ee.addEventListener("click",()=>{confirm(Ce("Install"))&&Ee(()=>yt(ne()))}),Q.addEventListener("click",()=>{confirm(Ce("Repair"))&&Ee(()=>ha(ne()))}),j.addEventListener("click",()=>Ee(()=>kt())),X.addEventListener("click",()=>{const a=Se?.source;["portable","LocalAppData"].includes(a)&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(me.value=a,Ee(()=>da(a)))}),Le.addEventListener("click",async()=>{const a=Number(te.value);if(!Number.isInteger(a)||a<1024||a>65535){H.textContent="Enter a whole port number from 1024 through 65535.",H.dataset.state="error",te.focus();return}Le.disabled=!0,H.textContent="Saving your profile and local server port…",H.dataset.state="checking";const d=bt();try{await Bt();const C=await ma(a),le=Number(C?.next_launch_port);te.value=Number.isInteger(le)?String(le):String(a),H.textContent=`Saved port ${te.value}. Restart World Media to use it.`,H.dataset.state="ready"}catch(C){H.textContent=C?.message||"Local server port could not be saved.",H.dataset.state="error"}finally{d(),_||(Le.disabled=!1)}}),pa().then(a=>{if(_)return;ye.textContent=a.portable_root,ie.textContent=a.downloads_root,u.textContent=a.tools_root,S.textContent=a.portable_writable?"Portable writable":"Portable read-only",S.dataset.state=a.portable_writable?"ready":"error";const d=Number.isInteger(a.server_port)?a.server_port:null,C=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;C&&(te.value=String(C)),d&&C?(H.textContent=d===C?`Using local port ${d}.`:`Using local port ${d}; port ${C} is saved for next launch.`,H.dataset.state="ready"):(H.textContent="Local server port unavailable.",H.dataset.state="error"),a.portable_writable?B.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(me.value="LocalAppData",B.textContent="The portable location is not writable; LocalAppData is selected explicitly.")}).catch(()=>{_||(ye.textContent="Unavailable",ie.textContent="Unavailable",u.textContent="Unavailable",S.textContent="Runtime status unavailable",S.dataset.state="error",B.textContent="Choose a destination; writability is verified before download.",H.textContent="Local server port unavailable.",H.dataset.state="error")}),P.addEventListener("click",async()=>{P.disabled=!0;try{if(await Ze(),_)return;S.textContent="Downloads folder opened",S.dataset.state="ready"}catch(a){if(_)return;S.textContent=a?.message||"Downloads folder could not be opened",S.dataset.state="error"}finally{_||(P.disabled=!1)}}),Pa(t),Ua({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>_}),Ft({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Mt()?[...be().favorites,...gt()].map(a=>a?.title):null,isDisposed:()=>_}),Ue();const $e=Ka({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>ce("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>ce("/api/v1/updates/status",{method:"GET"}),startDownload:()=>ce("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>ce("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:je,applyUpdate:()=>ce("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>_});$e.refresh(),Ya({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:Vt,onDone:()=>G(),isDisposed:()=>_});const W=t.querySelector("[data-cache-save]"),ue=t.querySelector("[data-cache-refresh]"),we=t.querySelector("[data-cache-age]"),se=t.querySelector("[data-cache-size]"),ae=t.querySelector("[data-cache-status]"),J=t.querySelector('[data-act="purge-cache"]'),fe=[W,ue,we,se].filter(Boolean);for(const a of fe)a.disabled=!0;let re=0;const _e=a=>{const d=Number(a)||0;return d<1024?`${d} B`:d<1048576?`${(d/1024).toFixed(1)} KB`:`${(d/1048576).toFixed(1)} MB`},he=(a,d="")=>{if(_||!a)return;const C=a.policy||{};W&&typeof C.save_caches=="boolean"&&(W.checked=C.save_caches),ue&&C.catalog_refresh_hours!=null&&(ue.value=String(C.catalog_refresh_hours)),ue&&typeof C.save_caches=="boolean"&&(ue.disabled=!C.save_caches),we&&C.max_age_days!=null&&(we.value=String(C.max_age_days)),se&&C.max_size_mb!=null&&(se.value=String(C.max_size_mb));const le=`${_e(a.total_bytes)} cached (App & artwork: ${_e(a.app_cache_bytes)} · Browser: ${_e(a.browser_cache_bytes)}).`;ae&&(ae.textContent=d?`${d} ${le}`:le),oe.syncSaveCachesState()},ge=async()=>{const a=++re;try{const d=await ce("/api/v1/cache/status");if(_||a!==re)return;for(const C of fe)C.disabled=!1;he(d)}catch{!_&&a===re&&ae&&(ae.textContent="Cache status unavailable.")}},Pe=async()=>{const a=++re;try{const d=await ce("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!W?.checked,catalog_refresh_hours:Number(ue?.value??6),max_age_days:Number(we?.value||0),max_size_mb:Number(se?.value||0)}});if(_||a!==re)return;W?.checked||at();const C=d?.removed_files>0?`Pruned ${d.removed_files} files (${_e(d.freed_bytes)}).`:"Policy saved.";he(d?.stats,C),oe.refresh()}catch{!_&&a===re&&ae&&(ae.textContent="Could not update cache settings.")}};W?.addEventListener("change",Pe),ue?.addEventListener("change",Pe),we?.addEventListener("change",Pe),se?.addEventListener("change",Pe),J?.addEventListener("click",async()=>{if(!J||J.disabled)return;const a=++re;J.disabled=!0,ae&&(ae.textContent="Purging disposable cache...");try{const d=await ce("/api/v1/cache/purge",{method:"POST",body:{}});if(_||a!==re)return;at(),oe.refresh(),he(d?.stats,`Purged ${d?.removed_files||0} files (${_e(d?.freed_bytes||0)}).`)}catch{!_&&a===re&&ae&&(ae.textContent="Could not purge disposable cache.")}finally{_||(J.disabled=!1)}}),oe=Wa({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>{Re.refresh?.()},doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>W?!!W.checked:!0,getDestination:()=>ne(),onFfmpegStatus:a=>{!_&&a&&M(a)},onFinished:()=>{_||ge()},isDisposed:()=>_}),Se&&oe.setFfmpegStatus(Se),ge(),oe.refresh();const xe=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),G();return}if(a.key!=="Tab")return;const d=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(Oe=>Oe.getClientRects().length>0);if(!d.length)return;const C=d[0],le=d[d.length-1];a.shiftKey&&document.activeElement===C?(a.preventDefault(),le.focus()):!a.shiftKey&&document.activeElement===le&&(a.preventDefault(),C.focus())};function G(){if(_)return;_=!0,$e.destroy(),oe.destroy(),window.clearTimeout(ke),Re.destroy(),R?.(),y(),v(),q();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",xe),n?.focus&&n.focus()}t.querySelector('[data-act="close"]').addEventListener("click",G);let ve=!1;return t.addEventListener("pointerdown",a=>{ve=a.target!==t}),t.addEventListener("mousedown",a=>{ve=a.target!==t}),t.addEventListener("click",a=>{const d=ve;ve=!1,a.target===t&&!d&&G()}),document.addEventListener("keydown",xe),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Ha="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",ut="Could not check for updates right now. Try again later.",ft='Enable "Save caches on disk" above before preparing your library.',un=750;function ht(e){if(!e||typeof e!="object")return"";const n=e.phase||"idle";if(n==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),s=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),p=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),h=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&h>0)return s>1?`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files across ${s.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files)...`;const c=i===1?"item":"items";if(s>1){if(p&&t<s){const y=t+1;return i>0?`Scanning folder ${y.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${p}) - ${i.toLocaleString("en-US")} ${c} found...`:`Scanning folder ${y.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${p})...`}const g=Math.min(t,s);return i>0?`Scanning local folders (${g.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${c})...`:`Scanning local folders (${g.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders)...`}if(s===1){if(p)return i>0?`Scanning local folders (${p}, ${i.toLocaleString("en-US")} ${c} found)...`:`Scanning local folders (${p})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${c} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${c} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(n==="artwork"){const t=Number(e.art_total||0),s=Number(e.art_done||0);return t>0?`Caching artwork (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(n==="waveforms"){const t=Number(e.waveforms_total||0),s=Number(e.waveforms_done||0);return t>0?`Building waveforms (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(n==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),s=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),p=t===1?"thumbnail":"thumbnails",l=s===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${p} and ${s.toLocaleString("en-US")} ${l}`;if(i>0&&(o+=` (${i.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return n==="cancelled"?typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":n==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":n==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function qe(e,n){if(!e)return;const t=!!n;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function Wa({startButton:e,cancelButton:n,progress:t,statusEl:s,metaEl:i=null,ffmpegBadge:p=null,ffmpegCheckEl:l=null,ffmpegLabelEl:o=null,mpvBadge:h=null,mpvCheckEl:c=null,mpvLabelEl:g=null,onMpvChange:y=null,doneScanBadge:L=null,doneArtworkBadge:R=null,doneWaveformsBadge:A=null,scanCheckEl:T=null,artworkCheckEl:w=null,waveformsCheckEl:U=null,stepEl:V=null,isSaveCachesEnabled:E=()=>!0,getDestination:k=()=>"portable",getFfmpegStatus:x=wt,startFfmpegInstall:F=yt,cancelFfmpegInstall:q=kt,getPrecacheStatus:$=ba,startPrecache:v=ga,cancelPrecache:m=va,onFfmpegStatus:N=null,onFinished:D=null,pollMs:O=750,ffmpegPollMs:me=750,setTimer:de=(Z,I)=>typeof window<"u"?window.setTimeout(Z,I):setTimeout(Z,I),clearTimer:pe=Z=>typeof window<"u"?window.clearTimeout(Z):clearTimeout(Z),isDisposed:Te=()=>!1}={}){if(!e||!s)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let Z=!1,I=!1,ee=!1,Q=!1,j=!1,X=0,B=null,ye=null,ie=null,u=null,S=null;const P=l||p?.querySelector?.("[data-precache-ffmpeg-check]")||null,te=o||p?.querySelector?.("[data-precache-ffmpeg-label]")||null,Le=L||i?.querySelector?.("[data-precache-done-scan]")||null,H=R||i?.querySelector?.("[data-precache-done-artwork]")||null,ke=A||i?.querySelector?.("[data-precache-done-waveforms]")||null,Se=T||Le?.querySelector?.("[data-precache-scan-check]")||null,oe=w||H?.querySelector?.("[data-precache-artwork-check]")||null,_=U||ke?.querySelector?.("[data-precache-waveforms-check]")||null,Re=e.textContent||"Prepare library";let ne=null,Ce;const M=()=>Z||Te();function Ae(){i&&qe(i,!1)}function Ue(r){if(!r||typeof r!="object")return!1;const f=Number(r.art_total||0),b=Number(r.waveforms_total||0),K=Number(r.scan_folders_total||0),Y=typeof r.message=="string"?r.message:"";return f===0&&b===0&&K===0&&/no saved local folders/i.test(Y)}function De(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(Ue(r))return{scan:!1,artwork:!1,waveforms:!1};const f=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(b=>typeof r[b]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(f==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(f==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(f==="done"){const b=Number(r.waveforms_total||0),K=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(K)||b>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function Ee(r,f){return f?"active":r?"ready":"pending"}function $e(r,f,b,K){if(!r)return;const Y=Ee(b,K);r.dataset.state=Y,qe(r,!1),f&&qe(f,Y!=="ready")}function W(r){if(M())return;if(r&&typeof r=="object"){const Y=ne;if(ne=r,typeof r.mpv_ready=="boolean"){const ze=r.running&&r.phase==="mpv";we({state:r.mpv_ready?"ready":ze?"installing":r.mpv_error?"error":"missing",progress:r.mpv_progress}),(Y?.phase!==r.phase&&(ze||Y?.phase==="mpv")||Y?.mpv_ready===!1&&r.mpv_ready)&&y?.()}}const f=r&&typeof r=="object"?r:ne,b=De(f),K=f&&typeof f=="object"&&f.phase||"";$e(Le,Se,b.scan,K==="scanning"),$e(H,oe,b.artwork,K==="artwork"),$e(ke,_,b.waveforms,K==="waveforms"),Ae(),ue(f)}function ue(r){if(M()||!e)return;const f=De(r);!(r&&r.running)&&f.scan&&(!f.artwork||!f.waveforms||Ce&&Ce!=="ready")?e.textContent="Resume":e.textContent=Re}function we(r){M()||!r||(Ce=r.state,ae("MPV",h,c,g,Ce,r.progress),ue(ne))}function se(r,f){ae("FFmpeg",p,P,te,r,f)}function ae(r,f,b,K,Y,ze=0){if(M()||!f)return;let Fe="pending",Me=r,Je=!1;if(Y==="ready")Fe="ready",Me=r,Je=!0;else if(Y==="installing"){const et=Math.round((Number(ze)||0)*100);Fe="active",Me=et>0?`Installing ${r} (${et}%)...`:`Installing ${r}...`}else Y==="checking"?(Fe="active",Me=`Checking ${r}...`):Y==="error"&&(Fe="error",Me=`${r} install failed`);f.dataset.state=Fe,qe(f,!1),qe(b,!Je),K?K.textContent=Me:f.textContent=Me,Ae()}function J(r){M()||!r||typeof r!="object"||(ye=r.state,se(r.state||"missing",r.progress))}function fe(){ie!==null&&(pe(ie),ie=null)}function re(){if(u!==null&&(pe(u),u=null),S){const r=S;S=null,r()}}function _e(r){return new Promise(f=>{S=f,u=de(()=>{u=null,S=null,f()},r)})}function he(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function ge(r,f){if(!t)return;t.hidden=!1;const b=Math.max(1,Number(f)||1),K=Math.max(0,Math.min(Number(r)||0,b));t.max=b,t.value=K,t.setAttribute("value",String(K))}function Pe(){t&&(t.hidden=!0)}function xe(){if(M()||I)return;const r=!!E();e.disabled=!r,r?s.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(s.textContent="",delete s.dataset.state):(s.textContent=ft,delete s.dataset.state)}function G(r){M()||(r?(e.disabled=!0,n&&(n.hidden=!1,n.disabled=j)):(e.disabled=!E(),n&&(n.hidden=!0,n.disabled=!1),Pe()))}function ve(r){if(M()||!r)return;const f=!!r.running;I=f,typeof r.ffmpeg_ready=="boolean"&&!Q&&se(r.ffmpeg_ready?"ready":"missing"),W(r),s.textContent=ht(r),r.phase==="error"?s.dataset.state="error":delete s.dataset.state,f?(G(!0),r.phase==="mpv"&&r.mpv_progress>0?ge(Math.round(r.mpv_progress*100),100):r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?ge(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?ge(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?ge(r.done,r.total):he():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?ge(r.done,r.total):he(),a()):(fe(),G(!1),!E()&&r.phase==="idle"&&xe(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&D?.(r))}function a(){fe(),!M()&&(ie=de(()=>{ie=null,d()},O))}async function d(){if(M())return;const r=X;try{const f=await $();if(M()||r!==X)return;ve(f)}catch(f){if(M()||r!==X)return;I=!1,fe(),W(null),G(!1),s.textContent=f?.message||"Could not read library preparation status.",s.dataset.state="error"}}async function C(){if(M()||(xe(),I))return;const r=++X;try{const f=await $();if(M()||r!==X||!f)return;f.running?ve(f):(typeof f.ffmpeg_ready=="boolean"&&!["error","installing"].includes(ye)&&se(f.ffmpeg_ready?"ready":"missing"),W(f),s.textContent=ht(f),f.phase==="error"?s.dataset.state="error":delete s.dataset.state,xe())}catch{}}async function le(){if(I||M())return;if(!E()){e.disabled=!0,s.textContent=ft,s.dataset.state="error";return}const r=++X,f=()=>M()||r!==X;I=!0,j=!1,Q=!1,fe(),G(!0),he(),delete s.dataset.state,W(ne),se("checking"),s.textContent="Checking FFmpeg...";try{ee=!0;let b=await x();if(f())return;if(ee=!1,b&&(J(b),N?.(b)),j){I=!1,G(!1),s.textContent="Library preparation cancelled.";return}if(b?.state!=="ready"){if(Q=!0,b?.state!=="installing"){if(s.textContent="Installing FFmpeg...",se("installing",0),B=F(k()),b=await B,B=null,f())return;b&&(J(b),N?.(b))}for(;!M()&&!j&&b?.state==="installing";){const Y=Math.round((Number(b.progress)||0)*100);if(J(b),Y>0?(ge(Y,100),s.textContent=`Installing FFmpeg (${Y}%)...`):(he(),s.textContent="Installing FFmpeg..."),await _e(me),M()||j)break;if(b=await x(),f())return;b&&(J(b),N?.(b))}if(f())return;if(Q=!1,j||b?.state==="cancelled"){I=!1,G(!1),s.textContent="Library preparation cancelled.";return}if(b?.state!=="ready"){I=!1,G(!1),J({state:"error"}),s.textContent=b?.error?.message||b?.actionable_reason||"FFmpeg installation failed.",s.dataset.state="error";return}}if(j){I=!1,G(!1),s.textContent="Library preparation cancelled.";return}he(),s.textContent="Preparing library...",B=v();const K=await B;if(B=null,f())return;ve(K)}catch(b){if(f())return;B=null,(ee||Q)&&J({state:"error"}),ee=!1,Q=!1,I=!1,fe(),W(null),G(!1),s.textContent=b?.message||"Library preparation could not start.",s.dataset.state="error"}}async function Oe(){if(!(!I||M()||j)){X++,j=!0,fe(),re(),n&&(n.disabled=!0),s.textContent="Cancelling...";try{if(ee){ee=!1,I=!1,se(ye||(ne?.ffmpeg_ready?"ready":"pending")),G(!1),s.textContent="Library preparation cancelled.";return}if(B&&await B,B=null,Q){const f=await q();if(!M()&&f&&(J(f),N?.(f)),Q=!1,M())return;I=!1,W(ne),G(!1),s.textContent="Library preparation cancelled.";return}const r=await m();if(M())return;r?.running?a():ve(r||{running:!1,phase:"cancelled",message:"Library preparation cancelled."})}catch(r){if(M())return;I=!1,W(null),G(!1),s.textContent=r?.message||"Could not cancel library preparation.",s.dataset.state="error"}}}function Et(){Z=!0,e.removeEventListener?.("click",Qe),n?.removeEventListener?.("click",Xe),fe(),re()}qe(V,!0),W(null);function Qe(){le()}function Xe(){Oe()}return e.addEventListener("click",Qe),n?.addEventListener("click",Xe),{start:le,cancel:Oe,refresh:C,syncSaveCachesState:xe,setFfmpegStatus:J,setMpvStatus:we,destroy:Et}}function Ga(e,n){const t=(Number(e)||0)/1048576,s=(Number(n)||0)/1048576;return s>0?`${t.toFixed(1)} / ${s.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Ka({button:e,status:n,link:t,installButton:s=null,cancelButton:i=null,progress:p=null,check:l,getStatus:o=null,startDownload:h=null,cancelDownload:c=null,flushProfile:g=null,applyUpdate:y=null,pollMs:L=400,setTimer:R=(w,U)=>typeof window<"u"?window.setTimeout(w,U):setTimeout(w,U),clearTimer:A=w=>typeof window<"u"?window.clearTimeout(w):clearTimeout(w),isDisposed:T=()=>!1}){if(!e||!n)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const w=e.textContent;let U=!1,V=!1,E=!1,k=!1,x=null,F=null,q="",$=!1,v="download";const m=()=>U||T();function N(){F!==null&&(A(F),F=null)}function D(){p&&(p.hidden=!0)}function O(){p&&(p.hidden=!1,p.max=1,p.removeAttribute("value"))}function me(u,S){if(!p)return;const P=Number(S)||0;if(P<=0){O();return}const te=Math.max(0,Math.min(Number(u)||0,P));p.hidden=!1,p.max=P,p.value=te,p.setAttribute("value",String(te))}function de(u){!s||!u||(v="download",s.textContent=`Update to v${u}`,s.hidden=!1,s.disabled=!1)}function pe(u){!s||!u||(v="apply",s.textContent=`Restart & install v${u}`,s.hidden=!1,s.disabled=!1)}function Te(){N(),!(m()||typeof o!="function")&&(F=R(()=>{F=null,I()},L))}function Z(u){if(m()||!u||typeof u!="object")return;const S=String(u.phase||"idle"),P=String(u.version||q||"");if(P&&(q=P),u.running||S==="checking"||S==="downloading"||S==="verifying"||S==="extracting"){E=!0,e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete n.dataset.state,S==="downloading"?(n.textContent=`${P?`Downloading v${P}`:"Downloading update"} (${Ga(u.downloaded_bytes,u.total_bytes)})...`,Number(u.total_bytes)>0?me(u.downloaded_bytes,u.total_bytes):O()):S==="verifying"?(n.textContent="Verifying SHA-256 checksum...",O()):S==="extracting"?(n.textContent=P?`Extracting v${P}...`:"Extracting update...",O()):(n.textContent=u.message||"Checking release metadata...",O()),Te();return}if(E=!1,N(),D(),i&&(i.hidden=!0,i.disabled=!1),S==="ready"||u.ready){e.disabled=!1,n.textContent=`${P?`v${P}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,n.dataset.state="ok",pe(P||"latest");return}if(S==="applying"){k=!0,e.disabled=!0,s&&(s.disabled=!0),i&&(i.disabled=!0),delete n.dataset.state,n.textContent=P?`Restarting to install v${P}...`:"Restarting to install update...";return}if(S==="cancelled"){e.disabled=!1,delete n.dataset.state,n.textContent=u.message||"Update download cancelled.",q&&$&&de(q);return}S==="error"&&(e.disabled=!1,n.textContent=u.error||u.message||"Automatic update failed.",n.dataset.state="error",q&&$&&de(q))}async function I(){if(!(m()||typeof o!="function"))try{const u=await o();if(m())return;Z(u)}catch(u){if(m())return;E=!1,N(),D(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=u?.message||"Could not read update status.",n.dataset.state="error"}}async function ee(){if(!(m()||typeof o!="function"))try{const u=await o();if(m()||!u)return;(u.running||u.ready||u.phase==="ready"||u.phase==="applying")&&Z(u)}catch{}}async function Q(){if(!(m()||V||E||k||typeof h!="function")){E=!0,N(),e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),O(),delete n.dataset.state,n.textContent=q?`Starting download for v${q}...`:"Starting update download...";try{const u=await h();if(m())return;Z(u)}catch(u){if(m())return;E=!1,N(),D(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=u?.message||"Could not start the update download.",n.dataset.state="error",q&&$&&de(q)}}}async function j(){if(!(m()||!E||k||typeof c!="function")){N(),i&&(i.disabled=!0),n.textContent="Cancelling update...";try{const u=await c();if(m())return;Z(u||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(u){if(m())return;E=!1,D(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=u?.message||"Could not cancel the update download.",n.dataset.state="error"}}}async function X(){if(m()||k||typeof y!="function")return;k=!0,N(),e.disabled=!0,s&&(s.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),D(),delete n.dataset.state;const u=q;n.textContent=u?`Restarting to install v${u}...`:"Restarting to install update...";try{typeof g=="function"&&await Promise.resolve().then(()=>g()).catch(()=>{});const S=await y();if(m())return;S&&Z({...S,phase:"applying"})}catch(S){if(m())return;k=!1,e.disabled=!1,s&&(s.disabled=!1),n.textContent=S?.message||"Could not install the update.",n.dataset.state="error"}}function B(){N(),x?.abort(),x=null}function ye(){U=!0,B()}async function ie(){if(!(V||E||k||m())){V=!0,x=new AbortController,e.disabled=!0,e.textContent="Checking...",n.textContent="Checking GitHub for the latest release...",delete n.dataset.state,t&&(t.hidden=!0),s&&(s.hidden=!0),i&&(i.hidden=!0),D();try{const u=await l({signal:x.signal});if(m()||x?.signal.aborted)return;const S=u?.current_version||Lt,P=u?.latest_version||"";if(u?.update_available&&P){q=P,$=u.can_self_update===!0;const te=`Update available: v${P} (you have v${S}).`;n.textContent=!$&&u.update_disabled_reason?`${te} ${u.update_disabled_reason}`:te,n.dataset.state="ok",t&&(t.href=typeof u.release_url=="string"&&u.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?u.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),s&&($?de(P):s.hidden=!0)}else P?(q="",$=!1,n.textContent=`You are up to date (v${S}).`,n.dataset.state="ok",s&&(s.hidden=!0)):(q="",$=!1,n.textContent=ut,n.dataset.state="error")}catch{if(m()||x?.signal.aborted)return;n.textContent=ut,n.dataset.state="error"}finally{V=!1,x=null,m()||(!E&&!k&&(e.disabled=!1),e.textContent=w)}}}return e.addEventListener("click",()=>{ie()}),s?.addEventListener("click",()=>{v==="apply"?X():Q()}),i?.addEventListener("click",()=>{j()}),{run:ie,refresh:ee,download:Q,cancelDownload:j,apply:X,cancel:B,destroy:ye}}function Ya({button:e,status:n,confirmClear:t,clear:s,onDone:i,isDisposed:p=()=>!1}){const l=e.textContent;let o=!1;async function h(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",n.hidden=!0,n.textContent="";try{await s(),p()||i()}catch{if(p())return;n.textContent=Ha,n.dataset.state="error",n.hidden=!1}finally{o=!1,p()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{h()}),{run:h}}var Za="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",Qa="The limit is from 2% to 80%.",Xa=5e3,Ja=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function en(e,n,{save:t=z,openAbout:s=tn,setTimer:i=(l,o)=>setTimeout(l,o),clearTimer:p=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),h=e.querySelector("[data-processor-limit-hint]"),c=e.querySelector("[data-processor-limit-hints]"),g=e.querySelector("[data-processor-limit-note]");let y=null;const L=()=>{y!==null&&p(y),y=null,c?.classList?.remove("is-noting"),g&&(g.textContent="")},R=()=>{g&&(y!==null&&p(y),c?.classList?.add("is-noting"),g.textContent=Qa,y=i(()=>{y=null,L()},Xa))};if(!l||!o)return;let A={processorUse:dt(n?.processorUse),processorLimit:ct(n?.processorLimit)};const T=()=>{const w=wa(A);l.value=w.level,o.value=String(w.limit),o.disabled=!w.readsUse,h&&(h.textContent=Ja[w.level])};T(),l.addEventListener("change",()=>{A={processorUse:dt(l.value),processorLimit:null},L(),t(A),T()}),o.addEventListener("change",()=>{const w=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(w)&&(w<2||w>80)?R():L(),A={...A,processorLimit:ct(o.value)},t({processorLimit:A.processorLimit}),T()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",w=>{w.preventDefault(),s(e)})}function tn(e){Ge("about",be().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),an())}function mt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function an(){const e=document.getElementById("about-processor-use");if(e){mt(e);return}const n=document.getElementById("view-host");if(!n||typeof MutationObserver!="function")return;let t=0;const s=new MutationObserver(()=>{const p=document.getElementById("about-processor-use");p&&(i(),mt(p))});function i(){s.disconnect(),clearTimeout(t)}s.observe(n,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function fn(){const e=document.getElementById("modal-host")||document.body,n=e.querySelector?.("[data-settings-modal]");if(n){n.querySelector?.('[data-act="close"]')?.focus();return}const t=Ba();e.appendChild(t),t._activate?.()}export{Ha as CLEAR_CACHE_FAILED,za as MPV_DESKTOP_NOTE,Oa as MPV_LOCAL_VIDEO_HINT,ft as PRECACHE_CACHE_DISABLED_NOTE,un as PRECACHE_POLL_MS,Ja as PROCESSOR_LIMIT_HINTS,Xa as PROCESSOR_LIMIT_NOTE_MS,Qa as PROCESSOR_LIMIT_RANGE_TEXT,Za as PROCESSOR_USE_HINT,ut as UPDATE_CHECK_FAILED,Ya as bindClearCache,Wa as bindLibraryPrecache,ja as bindMpvSection,en as bindProcessorUse,Ka as bindUpdateCheck,ht as formatPrecacheStatus,Va as mpvSettingsSectionHtml,tn as openProcessorAbout,fn as openSettings};
