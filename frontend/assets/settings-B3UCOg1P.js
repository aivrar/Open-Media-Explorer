import{Ai as bt,Bt as Qe,Cr as Tt,D as Mt,G as We,Gt as At,Ii as Je,Jr as It,R as Z,U as Ft,Ut as Nt,W as Rt,Wi as Ut,Wt as Dt,Xr as Vt,_r as Ot,_s as zt,ca as Ge,d as Bt,da as yt,fi as jt,g as Ee,gs as Ht,ii as Wt,la as Gt,n as Kt,na as Yt,o as Zt,p as Qt,r as Xt,s as Jt,t as ea,ti as kt,tn as ta,ua as aa,wr as na,y as sa,yi as ra,zt as ia}from"./state-BP-NmUXN.js";import{n as nt}from"./sources-ENPJWc_L.js";import{Gt as oa,I as st,Kt as la,Nt as ca,S as da,Ut as pa,Wt as ua,_ as fa,b as wt,d as rt,f as Ke,g as ha,h as St,i as ma,m as _t,p as it,qt as ga,v as va,x as et,y as ba}from"./index-Copwn5Iz.js";import{t as ya}from"./shader-packs-panel-Ce85y9rX.js";import{r as ke}from"./capture-client-DGJM5_jQ.js";import{t as ka}from"./item-model-CIm2N40l.js";import{Sn as wa,en as Sa,on as _a}from"./visualizer-settings-BjLdQCcx.js";import{n as ot}from"./tuner-background-DAnFWA5I.js";import{C as lt,b as ct,y as dt}from"./stream-quality-BCS7UeAR.js";import{d as pt,f as ut,n as Ca,p as xa,r as La}from"./processor-budget-CxltLoGI.js";async function Ct(e,{ensurePlaylists:n=!1}={}){return n&&await Je(e),!Ee().favorites.length&&!bt().length?{}:(jt().loaded||await kt({request:e}),Wt())}async function Ea(e,n=ke){const t=e.include_images!==!1&&await Ct(n,{ensurePlaylists:e.playlist_ids?.length!==0});return n("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function Pa(e){const n=e.needs_url===!0,t=n?"":new URL(e.stream_url).pathname.toLowerCase(),s=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:n?"":ka(t,s?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...n&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function ft(e){if(!e.ok)throw new Error(e.error);return e}function $a(e,n){const t=new Set(Ee().favorites.map(p=>p.id)),s=[],i=[],u=[];for(const p of e.favorites){const b=p.destination_id;if(!b)throw new Error("The pack is missing a destination favorite ID.");t.has(b)||(s.push(Pa({...p,id:b})),t.add(b)),i.push([b,p.categories]),u.push([b,e.favorite_names?.[p.id]||p.custom_name])}const o=Zt(s,{allOrNothing:!0});if(o.failed||o.leftOut||o.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");n.favorites=o.added,n.placeholders=s.filter(p=>p.needsUrl).length,n.favorites_skipped=e.favorites.length-o.added;const l=new Set(e.categories);for(const[,p]of i)for(const b of p)l.add(b);const m=ft(ca(l,i));n.categories=m.added,n.categories_skipped=m.skipped,n.names_skipped=ft(da(u)).skipped}async function qa(e,n=ke){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Qt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,s]=await Promise.all([ma(e),Ct(n)]),{names:i}=ra(),u=Ee().favorites.filter(p=>!sa(p)).map(p=>({id:p.id,title:p.title,stream_url:p.stream_url||p.streamUrl,effective_main:Yt(p).main,custom_name:i.get(p.id)||p.custom_name||""}));let o,l;const m=[];try{o=await n("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:u,picture_keys:s,favorite_room:Math.max(0,ea-u.length)}}),l={...o.summary,favorites:0,placeholders:0,categories:0},$a(o,l)}catch(p){m.push(p?.message||"Media pack import failed.")}finally{const[p,b]=await Promise.allSettled([Je(n,{refresh:!0}),kt({request:n,afterCurrent:!0})]);p.status==="rejected"&&m.push("Could not refresh playlists."),b.status==="rejected"?m.push("Could not refresh station images."):b.value?.problem&&m.push("Could not refresh station images: "+b.value.problem),l&&aa()}if(m.length){const p=l?Lt({...o,summary:l}).replace(/\.?$/,". "):"";throw new Error(p+m.join(" "))}return{...o,placeholders:l.placeholders,summary:l}}var ne=(e,n,t=n+"s")=>e+" "+(e===1?n:t);function xt(e,n=!1){if(!e)return"";const t=[[e.playlists,"playlist"],[e.favorites,"favorite"],[e.categories,"category","categories"],[e.images,"image"]].filter(([s])=>s>0).map(s=>ne(...s));return t.length?(n?" Added ":" Included ")+t.join(", ")+".":n?" No new items were added.":" No items were included."}function Lt({name:e,summary:n}){return'Imported "'+e+'".'+xt(n,!0)}function Ta(e,n){return n?"Private transfer only. Do not share this pack.":e.token_streams?'For a backup on your own devices, select "Include stream links with access tokens".':""}function Ma(e,n,t){const{summary:s={},playlist_results:i=[]}=n,u=[];function o(y,P){const N=document.createElement("li");N.className="is-"+y,N.textContent=P,u.push(N)}const l=s.placeholders??n.placeholders??0,m=s.favorites-l;if(m>0&&o("ok",ne(m,"favorite")+" ready to play"),l){const y=(n.placeholder_names||[]).slice(0,3),P=l-y.length,N=y.length?" - "+y.join(", ")+(P>0?" and "+P+" more":""):"";o("warn",ne(l,"favorite needs a stream URL","favorites need stream URLs")+N)}const p=t?" added":" included";s.categories&&o("ok",ne(s.categories,"category","categories")+p),s.images&&o("ok",ne(s.images,"station image")+p),n.local_favorites&&o("skipped",ne(n.local_favorites,"local file favorite")+" skipped (on this computer only)"),n.skipped_unsupported_favorites&&o("skipped",ne(n.skipped_unsupported_favorites,"favorite")+" skipped (unsupported links)");const b=(n.skipped_images||0)+(n.withheld_images||0);b&&o("skipped",ne(b,"image")+" skipped"),n.omitted_logos&&o("skipped",ne(n.omitted_logos,"station logo")+" skipped"),s.categories_skipped&&o("skipped",ne(s.categories_skipped,"category","categories")+" skipped (limit reached)"),s.names_skipped&&o("skipped",ne(s.names_skipped,"favorite name")+" skipped (limit reached)"),s.favorites_skipped&&o("skipped",ne(s.favorites_skipped,"favorite")+" skipped (already saved)"),i.length||(s.playlists&&o("ok",ne(s.playlists,"playlist")+p),s.playlists_skipped&&o("skipped",ne(s.playlists_skipped,"playlist")+" skipped (already saved)"));for(const{name:y,status:P,added:N,skipped:M,duplicate:z}of i){const v=y+" - ";P==="added"?o("ok",v+ne(N,"channel")+p):P==="partial"?o("warn",v+N+p+", "+M+" skipped (private or unsupported links)"):z?o("skipped",v+"skipped (already saved)"):o("skipped",v+(M?ne(M,"channel")+" skipped (private or unsupported links)":"skipped (no matching channels)"))}e.replaceChildren(...u),e.scrollTop=0}function Aa(e,{list:n=Je,flush:t=Ge,create:s=Ea,importFile:i=qa,openFolder:u=et}={}){const o=e.querySelector("[data-media-packs]"),l=o.querySelector("dialog"),m=l.querySelector("form"),p=o.querySelector('[role="status"]'),b=p.querySelector("[data-pack-title]"),y=p.querySelector("[data-pack-details]"),P=p.querySelector("[data-pack-checklist]"),N=p.querySelector("[data-pack-notice]"),M=o.querySelector("[data-pack-folder]"),z=o.querySelector('input[type="file"]'),v=o.querySelector("[data-pack-export]"),L=o.querySelector("[data-pack-import]"),Q=m.querySelector(".pack-dialog-error"),C=m.querySelector('[type="submit"]'),H=l.querySelector("[data-pack-cancel]"),D=C.textContent;let K=!1;function q(g,k,h="",w="",$,B=!1){o.isConnected&&(p.dataset.state=g,b.textContent=k,y.textContent=h,N.textContent=w,$?Ma(P,$,B):P.replaceChildren(),!l.open&&(g==="success"||g==="error")&&p.scrollIntoView?.({block:"nearest"}))}function R(g,k){q("error","Media Pack error",g),l.open&&(Q.textContent=g,Q.hidden=!1,k?k.focus():Q.scrollIntoView?.({block:"nearest"}))}async function se(g){if(K)return;K=!0;const k=v.disabled,h=L.disabled;v.disabled=L.disabled=!0,M.hidden=!0,b.textContent=y.textContent=N.textContent="",delete p.dataset.state,Q.hidden=!0;try{await g()}catch(w){R(w?.message||"Media pack operation failed.")}finally{v.disabled=k,L.disabled=h,K=!1}}v.addEventListener("click",()=>se(async()=>{q("busy","Loading playlists...");const g=await n();if(!o.isConnected)return;const k=m.querySelector("[data-pack-playlists]"),h=new Map([...k.querySelectorAll("input")].map($=>[$.value,$])),w=[];k.parentElement.hidden=!g.length;for(const $ of g){const B=document.createElement("label"),T=document.createElement("input");T.type="checkbox",T.name="playlist",T.value=$.id;const W=h.get($.id);T.checked=W?.checked??!0,T.disabled=W?.disabled??!1,B.append(T,document.createTextNode($.name)),w.push(B)}k.replaceChildren(...w),m.elements.packName.value.trim()||(m.elements.packName.value=g.length===1&&g[0].name?.trim()||"My Media Pack"),b.textContent="",delete p.dataset.state,l.showModal(),m.elements.packName.focus()})),l.addEventListener("close",()=>(M.hidden?v:M).focus({preventScroll:!0})),l.addEventListener("cancel",g=>{C.disabled&&g.preventDefault()}),H.addEventListener("click",()=>{H.disabled||l.close()}),m.addEventListener("submit",g=>{if(g.preventDefault(),C.disabled||!l.open)return;const k=new FormData(m),h=String(k.get("packName")||"").trim();if(!h)return R("Enter a pack name.",m.elements.packName);const w=k.getAll("type");if(!w.length)return R("Choose at least one media type.",m.querySelector('[name="type"]'));se(async()=>{const $=Array.from(m.elements).filter(W=>!W.disabled),B=m.getAttribute("aria-busy"),T=k.has("include_tokens");try{m.setAttribute("aria-busy","true");for(const V of $)V.disabled=!0;C.textContent="Exporting media pack...",q("busy",C.textContent);const W=await t();if(!W?.saved)throw new Error(W?.error?.message||"Could not save your latest profile before exporting.");const I=await s({name:h,description:k.get("description"),media_types:w,include_tokens:T,playlist_ids:k.getAll("playlist"),include_favorites:k.has("favorites"),include_images:k.has("images")});if(!I?.filename||!I.path)throw new Error("The app did not confirm where the pack was saved.");M.hidden=!1,l.close(),q("success","Media Pack exported","Saved "+I.filename+" in Downloads."+xt(I.summary),Ta(I,T),I)}finally{for(const W of $)W.disabled=!1;B===null?m.removeAttribute("aria-busy"):m.setAttribute("aria-busy",B),C.textContent=D,l.open&&C.focus({preventScroll:!0})}})}),L.addEventListener("click",()=>z.click()),z.addEventListener("change",()=>{const g=z.files[0];z.value="",g&&se(async()=>{q("busy","Importing media pack...");const k=await i(g);q("success","Media Pack imported",Lt(k),"",k,!0)})}),M.addEventListener("click",async()=>{try{await u()}catch(g){R(g?.message||"Could not open the downloads folder.")}})}var Ia="/api/v1/backup/create",Fa="Back up my data",Na="Creating backup…",Ra="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Ua="Backup failed: the backup could not be created.";function Et(e={}){return ke(Ia,{...e,method:"POST",body:{}})}function Ye(e){const n=Number(e);return Number.isInteger(n)&&n>0?n:0}function Ze(e,n,t){return`${e} ${e===1?n:t}`}function Da(e){const n=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let s=`Backup saved: ${n} (${Ze(Ye(t.favorites),"favorite","favorites")}, ${Ze(Ye(t.playlists),"playlist","playlists")})`;const i=Ye(t.favorites_skipped);return i&&(s+=`. ${Ze(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),s}var Xe=class extends Error{constructor(e){super(Ra),this.name="BackupFlushError",this.cause=e}};async function Va({flush:e=Ge,create:n=Et,suspend:t=yt}={}){const s=t();try{let i;try{i=await e()}catch(u){throw new Xe(u)}if(i?.saved!==!0)throw new Xe(null);return await n()}finally{s()}}function Oa(e){if(e instanceof Xe)return e.message;const n=typeof e?.message=="string"?e.message.trim():"";return n?`Backup failed: ${n}`:Ua}function za({button:e,status:n,openButton:t,flush:s=Ge,create:i=Et,openFolder:u=et,isDisposed:o=()=>!1}){let l=!1;t.hidden=!0;function m(y,P){n.textContent=y,n.dataset.state=P}async function p(){if(!l){l=!0,e.disabled=!0,e.textContent=Na,t.hidden=!0,m("","checking");try{const y=await Va({flush:s,create:i});if(o())return;m(Da(y),"ready"),t.hidden=!1}catch(y){if(o())return;m(Oa(y),"error")}finally{l=!1,o()||(e.disabled=!1,e.textContent=Fa)}}}async function b(){t.disabled=!0;try{await u()}catch(y){if(o())return;m(`The folder could not be opened: ${typeof y?.message=="string"&&y.message.trim()?y.message.trim():"it is not available."}`,"error")}finally{o()||(t.disabled=!1)}}return e.addEventListener("click",()=>{p()}),t.addEventListener("click",()=>{b()}),{backUp:p,open:b}}var Ba={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Pt="0.2.68",ja="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",Ha="Embedded MPV activates in the Windows desktop app.";function Wa(){return`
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
            <div class="tool-progress" data-mpv-progress role="progressbar" aria-label="MPV download progress" hidden>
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
              <button class="btn" type="button" data-act="mpv-cancel" aria-label="Cancel MPV installation" hidden>Cancel</button>
              <button class="btn btn-danger" type="button" data-act="mpv-remove" aria-label="Remove managed MPV">Remove</button>
            </div>
            <span class="description" data-mpv-note hidden>${Ha}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${ja}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function re(e){return e?.installing===!0||e?.state==="installing"}function $t(e,n,t,s){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(s))),n&&(n.style.width=s+"%")}function qt(e,n,t,s,i,u){const o=()=>re(s())||["ready","checking"].includes(s()?.state);n.addEventListener("click",()=>{!n.disabled&&!o()&&i()},u);function l(m=!1){n.textContent=s()?.state==="ready"?e+" installed":"Install "+e,n.disabled=m||o(),t&&(t.disabled=n.disabled)}return l(!0),l}function Ga(e,{isDisposed:n=()=>!1,onStatus:t}={}){const s=new AbortController,i=()=>s.signal.aborted||n(),u=e.querySelector("[data-mpv-summary]"),o=e.querySelector("[data-mpv-state]"),l=e.querySelector("[data-mpv-detail]"),m=e.querySelector("[data-mpv-progress]"),p=e.querySelector("[data-mpv-progress-bar]"),b=e.querySelector("[data-mpv-destination]"),y=e.querySelector('[data-act="mpv-install"]'),P=e.querySelector('[data-act="mpv-cancel"]'),N=e.querySelector('[data-act="mpv-remove"]'),M=e.querySelector("[data-mpv-note]"),z=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!o||!y||!z)return{destroy(){}};let v=0,L=null,Q=0,C=!1;function H(h){return Math.max(0,Math.min(100,Math.round((Number(h?.progress)||0)*100)))}function D(h){if(i())return;L=h,t?.(h);const w=re(h),$=h?.cancel_requested===!0,B=h?.state==="error";let T="MPV not installed",W="missing";if(h?.state==="ready"?(T=h.version?`MPV installed (${h.version})`:"MPV installed",W="ready"):w?(T=$?"Cancelling MPV installation...":`Installing MPV (${H(h)}%)...`,W="installing"):h?.state==="cancelled"?(T="MPV installation cancelled",W="cancelled"):B&&(T=h.error?.message||h.actionable_reason||"MPV could not be installed.",W="error"),o.textContent!==T&&(o.textContent=T),o.dataset.state=W,u){const I=$?"Cancelling MPV installation...":w?"Downloading the official Windows x86_64 build.":h?.state==="ready"?"MPV is ready for local video.":T;u.textContent!==I&&(u.textContent=I)}l&&(l.textContent=[h?.version,h?.mpv_path].filter(Boolean).join(" | ")),$t(m,p,w,H(h)),K(),M&&(M.hidden=h?.embedded_supported!==!1),w&&!C&&se()}function K(){const h=re(L);k(C),P&&(P.hidden=!h,P.disabled=C||L?.cancel_requested===!0),N&&(N.disabled=C||h||L?.managed!==!0||L?.state!=="ready"),b&&L?.state==="ready"&&L.managed&&["portable","user"].includes(L.source)&&(b.value=L.source)}function q(h){if(i())return;K(),re(L)&&!C&&se();const w=h?.message||"MPV status could not be checked.";u&&(u.textContent=w),L?.state!=="ready"&&(o.textContent=w,o.dataset.state="error")}async function R(h=!1){if(C&&!h)return;const w=++Q;clearTimeout(v),v=0;try{const $=await oa();!i()&&w===Q&&D($)}catch($){const B=ua();!i()&&w===Q&&(!L&&B&&!h?D(B):q($))}}function se(){clearTimeout(v),i()||(v=setTimeout(R,750))}async function g(h){if(!(C||i())){C=!0,++Q,clearTimeout(v),K();try{const w=await h();w&&D({embedded_supported:L?.embedded_supported,...w}),await R(!0)}catch(w){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(w?.code)?await R(!0):q(w)}finally{C=!1,i()||(K(),re(L)&&se())}}}z.checked=Ee().settings.useMpvForLocalVideo!==!1,z.addEventListener("change",()=>Z({useMpvForLocalVideo:z.checked}),{signal:s.signal});const k=qt("MPV",y,b,()=>L,()=>{const h=b?.value==="user"?"user":"portable";g(()=>la(h))},{signal:s.signal});return P?.addEventListener("click",()=>{re(L)&&!P.disabled&&g(()=>pa())},{signal:s.signal}),N?.addEventListener("click",()=>{N.disabled||L?.managed!==!0||L.state!=="ready"||g(async()=>{const h=await ga(L.source);return Bt("mpv-removed"),h})},{signal:s.signal}),R(),{refresh:R,destroy(){s.abort(),clearTimeout(v),v=0}}}function Ka(){const e=Ee(),n=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${ta.map(({id:a,label:c})=>`<option value="${a}">${c}</option>`).join("")}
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
              ${Kt.map(a=>`<option value="${a}">${Xt[a]}</option>`).join("")}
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
              ${Nt.map(a=>`<option value="${a}">${Dt[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${ot.label}</label>
              <span class="description">${ot.description}</span>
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
            ${Object.entries(ia).map(([a,c])=>`
              <div class="row">
                <label for="settings-tab-${a}">${c}</label>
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
              ${Object.entries(Ot).map(([a,c])=>`<option value="${a}">${c}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,c)=>{const S=-12+c;return`<option value="${S}">${S>0?"+":""}${S} dB</option>`}).join("")}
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
                  ${dt.map(a=>`<li><strong>${ct[a]}</strong>: ${Ba[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${dt.map(a=>`<option value="${a}">${ct[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${en}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${La.map(a=>`<option value="${a}">${Ca[a]}</option>`).join("")}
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
            Finite originals download beside the app. You can record multiple live streams at once.
            Select the red dot and count in the top bar to stop individual recordings.
            Each recording uses a separate connection and applies the EQ you hear when you press Record.
            Stop recording finalizes MP3 audio or H.264/AAC MP4 video.
            A read-only portable folder disables media downloads; choose LocalAppData explicitly for managed
            FFmpeg tools. Capture only content you have permission to save.
          </p>
          <div class="row">
            <div>
              <label for="settings-recording-enabled">Recorder</label>
              <span class="description">Turn off to prevent new recordings. Use the count in the top bar to stop recordings already in progress. Downloads remain available.</span>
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
            <div class="tool-progress" data-ffmpeg-progress role="progressbar" aria-label="FFmpeg download progress" hidden>
              <span data-ffmpeg-progress-bar></span>
            </div>
            <p class="tool-disclosure">
              Managed install: <strong>${it}</strong> from
              <a href="https://github.com/${Ke}" target="_blank" rel="noreferrer">${Ke}</a>
              (${rt}). This GPL build is downloaded only after confirmation, verified against
              GitHub's SHA-256 digest, and includes its license and source record.
              <a href="https://ffmpeg.org/legal.html" target="_blank" rel="noreferrer">FFmpeg legal information</a>.
            </p>
            <div class="tool-actions">
              <select data-ffmpeg-destination aria-label="FFmpeg installation destination">
                <option value="portable">Portable - next to this app</option>
                <option value="LocalAppData">LocalAppData - per-user fallback</option>
              </select>
              <button class="btn btn-primary" type="button" data-act="ffmpeg-install">Install FFmpeg</button>
              <button class="btn" type="button" data-act="ffmpeg-repair" aria-label="Repair FFmpeg" hidden>Repair</button>
              <button class="btn" type="button" data-act="ffmpeg-cancel" aria-label="Cancel FFmpeg installation" hidden>Cancel</button>
              <button class="btn btn-danger" type="button" data-act="ffmpeg-remove" hidden>Remove managed copy</button>
            </div>
            <span class="description" data-ffmpeg-destination-note></span>
          </div>
        </section>
        ${Wa()}
        <section>
          <h3>Sources</h3>
          ${nt.map(a=>`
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
            </div>
            <div class="backup-actions">
              <button type="button" class="btn" data-pack-export>Export Pack...</button>
              <button type="button" class="btn" data-pack-import>Import Pack...</button>
              <input type="file" accept=".zip" aria-label="Choose media pack" hidden />
              <button type="button" class="btn" data-pack-folder aria-describedby="pack-settings-details" hidden>Open folder</button>
            </div>
            <div id="pack-settings-status" role="status" aria-live="polite" aria-atomic="true">
              <strong data-pack-title></strong>
              <span id="pack-settings-details" data-pack-details></span>
              <ul data-pack-checklist aria-label="Media pack results" aria-live="off" tabindex="0"></ul>
              <span data-pack-notice></span>
            </div>
            <dialog class="pack-dialog" aria-labelledby="pack-dialog-title">
              <form novalidate>
                <h2 id="pack-dialog-title">Export media pack</h2>
                <label>Pack name<input name="packName" required maxlength="80" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" /></label>
                <label>Description (optional)<input name="description" maxlength="240" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" /></label>
                <p class="description">Public radio and IPTV links are included. Private hosts and embedded logins are always excluded. Links with access tokens are left out by default.</p>
                <fieldset><legend>Media types</legend>
                  ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([a,c])=>`<label><input type="checkbox" name="type" value="${a}" checked /> ${c}</label>`).join("")}
                </fieldset>
                <fieldset><legend>Playlists</legend><div data-pack-playlists></div></fieldset>
                <label><input type="checkbox" name="favorites" checked /> Include favorites &amp; chips</label>
                <label><input type="checkbox" name="images" checked /> Include custom images</label>
                <label class="pack-private"><input type="checkbox" name="include_tokens" aria-describedby="pack-token-warning" />
                  Include stream links with access tokens (private transfer only)</label>
                <span class="description" id="pack-token-warning">Transfer Plex X-Plex-Token or signed IPTV links between your own devices. Do not share packs exported with this checked.</span>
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
          <div class="row backup-row">
            <div>
              <label>Shader Packs</label>
              <span class="description" data-shader-count role="status">Checking installed shaders...</span>
              <span class="description">WebGL2 scenes for the Visualizer. Personal .glsl files go in WorldMediaWindows-data/shaders/.</span>
            </div>
            <div class="backup-actions" data-shader-actions></div>
          </div>
          <div data-shader-manager></div>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${Pt} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${nt.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const s=t.querySelector('select[data-field="theme"]');s.value=e.settings.theme,s.addEventListener("change",()=>Z({theme:s.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>Z({defaultMode:i.value}));const u=t.querySelector('select[data-field="libraryCardSize"]');u.value=Mt(e.settings.libraryCardSize),u.addEventListener("change",()=>Z({libraryCardSize:u.value}));const o=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');o.checked=e.settings.hideFavoriteMoveButtons===!0,o.addEventListener("change",()=>Z({hideFavoriteMoveButtons:o.checked}));const l=t.querySelector('select[data-field="tunerCardSize"]');l.value=At(e.settings.tunerCardSize),l.addEventListener("change",()=>Z({tunerCardSize:l.value}));const m=t.querySelectorAll("input[data-show-tab]"),p=t.querySelector('[data-act="processor-about"]');function b(a){for(const c of m)c.checked=Qe(c.dataset.showTab,a);p.hidden=!Qe("about",a)}b(e.settings);for(const a of m)a.disabled||a.addEventListener("change",()=>Z({tabsShown:{...Ee().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const y=We("settings-change",b),P=t.querySelector('input[data-field="tunerVisualizerBackground"]');let N=null;P&&(P.checked=e.settings.tunerVisualizerBackground===!0,P.addEventListener("change",()=>Z({tunerVisualizerBackground:P.checked})),N=We("settings-change",a=>{P.checked=a.tunerVisualizerBackground===!0}));const M=t.querySelector('input[data-field="soundMeter"]');M.checked=e.settings.soundMeter!==!1,M.addEventListener("change",()=>Z({soundMeter:M.checked}));const z=t.querySelector('select[data-field="bestStreamMode"]');z.value=lt(e.settings),z.addEventListener("change",()=>Z({bestStreamMode:lt({bestStreamMode:z.value})}));const v=t.querySelector('[data-field="volumeLevelling"]'),L=t.querySelector('[data-field="levellingPreamp"]'),Q=t.querySelector("[data-levelling-preamp]"),C=t.querySelector("#night-mode"),H=t.querySelector("#night-schedule"),D=t.querySelector("#night-start"),K=t.querySelector("#night-end");C.addEventListener("change",()=>Z(zt(Ee().settings,C.checked))),H.addEventListener("change",()=>Z({loudnessScheduleEnabled:H.checked,loudnessOverrideUntil:0}));for(const[a,c]of[[D,"loudnessScheduleStart"],[K,"loudnessScheduleEnd"]])a.addEventListener("change",()=>Z({[c]:a.value,loudnessOverrideUntil:0}));const q=We("loudness-change",a=>{C.checked=a});function R(a){C.checked=Ht(a).enabled,H.checked=a.loudnessScheduleEnabled,D.value=a.loudnessScheduleStart,K.value=a.loudnessScheduleEnd,D.disabled=K.disabled=!H.checked,v.value=Tt(a),L.value=String(na(a)),Q.hidden=v.value==="off"}R(e.settings);const se=We("settings-change",R);v.addEventListener("change",()=>Z({volumeLevelling:v.value})),L.addEventListener("change",()=>Z({levellingPreamp:Number(L.value)})),sn(t,e.settings);const g=t.querySelector('input[data-field="showTechnicalDetails"]');g.checked=e.settings.showTechnicalDetails===!0,g.addEventListener("change",()=>Z({showTechnicalDetails:g.checked}));const k=t.querySelector('input[data-field="showExplicitContent"]');k.checked=e.settings.showExplicitContent===!0,k.addEventListener("change",()=>Ft(k.checked));const h=t.querySelector('input[data-field="recordingEnabled"]');h.checked=e.settings.recordingEnabled!==!1;const w=t.querySelector('select[data-field="recordingQuality"]');w.value=e.settings.recordingQuality,w.disabled=!h.checked,h.addEventListener("change",()=>{w.disabled=!h.checked,Z({recordingEnabled:h.checked})}),w.addEventListener("change",()=>Z({recordingQuality:w.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>Rt(a.dataset.source,a.checked));const $=t.querySelector("[data-ffmpeg-destination]"),B=t.querySelector("[data-ffmpeg-summary]"),T=t.querySelector("[data-ffmpeg-state]"),W=t.querySelector("[data-ffmpeg-detail]"),I=t.querySelector("[data-ffmpeg-progress]"),V=t.querySelector("[data-ffmpeg-progress-bar]"),we=t.querySelector('[data-act="ffmpeg-install"]'),X=t.querySelector('[data-act="ffmpeg-repair"]'),Y=t.querySelector('[data-act="ffmpeg-cancel"]'),j=t.querySelector('[data-act="ffmpeg-remove"]'),ee=t.querySelector("[data-ffmpeg-destination-note]"),Se=t.querySelector("[data-runtime-portable]"),me=t.querySelector("[data-runtime-downloads]"),d=t.querySelector("[data-runtime-tools]"),E=t.querySelector("[data-runtime-writable]"),A=t.querySelector('[data-act="open-downloads"]'),le=t.querySelector("#settings-server-port"),Ne=t.querySelector('[data-act="save-server-port"]'),te=t.querySelector("[data-server-port-status]");let Ce=0,Re=0,ie=null,ce=!1,ge=null,x=!1;const de=Ga(t,{isDisposed:()=>x,onStatus:a=>ge?.setMpvStatus(a)});function Te(){return $.value}function O(a){const c=Te()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${it} from ${Ke}?

Download size: ${rt}.
Destination: ${c}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function ze(a){if(x)return;window.clearTimeout(Ce),ie=a;const c=re(a),S=a.cancel_requested===!0,oe=S&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);T.textContent!==oe&&(T.textContent=oe),T.dataset.state=a.state,B.textContent=S?"Cancelling FFmpeg installation...":c&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",W.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),$t(I,V,c,Math.round((a.progress||0)*100)),Ue(),ge?.setFfmpegStatus(a),c&&!ce&&Me()}function Ue(){const a=ie,c=re(a);je(ce),X.hidden=c||!["error","cancelled"].includes(a?.state),X.disabled=ce||X.hidden,Y.hidden=!c,Y.disabled=ce||a?.cancel_requested===!0,j.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),j.disabled=ce||c||j.hidden,j.hidden||($.value=a.source)}function Be(a){x||(Ue(),re(ie)&&!ce&&Me(),ie?.state!=="ready"&&(T.textContent="Unavailable",T.dataset.state="error"),B.textContent=a?.message||"FFmpeg status could not be checked.")}async function De(a=!1){if(ce&&!a)return;const c=++Re;window.clearTimeout(Ce);try{const S=await St();!x&&c===Re&&ze(S)}catch(S){!x&&c===Re&&Be(S)}}function Me(){window.clearTimeout(Ce),x||(Ce=window.setTimeout(De,750))}async function pe(a){if(!(ce||x)){ce=!0,++Re,window.clearTimeout(Ce),Ue();try{const c=await a();x||ze(c)}catch(c){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(c?.code)?await De(!0):x||Be(c)}finally{ce=!1,x||(Ue(),re(ie)&&Me())}}}const je=qt("FFmpeg",we,$,()=>ie,()=>{confirm(O("Install"))&&pe(()=>wt(Te()))});X.addEventListener("click",()=>{X.disabled||X.hidden||confirm(O("Repair"))&&pe(()=>va(Te()))}),Y.addEventListener("click",()=>{re(ie)&&!Y.disabled&&pe(()=>_t())}),j.addEventListener("click",()=>{const a=ie?.source;!j.disabled&&!j.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&($.value=a,pe(()=>fa(a)))}),Ne.addEventListener("click",async()=>{const a=Number(le.value);if(!Number.isInteger(a)||a<1024||a>65535){te.textContent="Enter a whole port number from 1024 through 65535.",te.dataset.state="error",le.focus();return}Ne.disabled=!0,te.textContent="Saving your profile and local server port…",te.dataset.state="checking";const c=yt();try{await Gt();const S=await ba(a),oe=Number(S?.next_launch_port);le.value=Number.isInteger(oe)?String(oe):String(a),te.textContent=`Saved port ${le.value}. Restart World Media to use it.`,te.dataset.state="ready"}catch(S){te.textContent=S?.message||"Local server port could not be saved.",te.dataset.state="error"}finally{c(),x||(Ne.disabled=!1)}}),ha().then(a=>{if(x)return;Se.textContent=a.portable_root,me.textContent=a.downloads_root,d.textContent=a.tools_root,E.textContent=a.portable_writable?"Portable writable":"Portable read-only",E.dataset.state=a.portable_writable?"ready":"error";const c=Number.isInteger(a.server_port)?a.server_port:null,S=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;S&&(le.value=String(S)),c&&S?(te.textContent=c===S?`Using local port ${c}.`:`Using local port ${c}; port ${S} is saved for next launch.`,te.dataset.state="ready"):(te.textContent="Local server port unavailable.",te.dataset.state="error"),a.portable_writable?ee.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(ie?.state!=="ready"&&!ce&&!re(ie)&&($.value="LocalAppData"),ee.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{x||(Se.textContent="Unavailable",me.textContent="Unavailable",d.textContent="Unavailable",E.textContent="Runtime status unavailable",E.dataset.state="error",ee.textContent="Choose a destination; writability is verified before download.",te.textContent="Local server port unavailable.",te.dataset.state="error")}),A.addEventListener("click",async()=>{A.disabled=!0;try{if(await et(),x)return;E.textContent="Downloads folder opened",E.dataset.state="ready"}catch(a){if(x)return;E.textContent=a?.message||"Downloads folder could not be opened",E.dataset.state="error"}finally{x||(A.disabled=!1)}}),Aa(t);const Pe=ya(t,document);za({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>x}),Vt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Ut()?[...Ee().favorites,...bt()].map(a=>a?.title):null,isDisposed:()=>x}),De();const $e=Xa({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>ke("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>ke("/api/v1/updates/status",{method:"GET"}),startDownload:()=>ke("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>ke("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ge,applyUpdate:()=>ke("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>x});$e.refresh(),Ja({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:Jt,onDone:()=>Ve(),isDisposed:()=>x});const ve=t.querySelector("[data-cache-save]"),J=t.querySelector("[data-cache-refresh]"),ue=t.querySelector("[data-cache-age]"),qe=t.querySelector("[data-cache-size]"),fe=t.querySelector("[data-cache-status]"),he=t.querySelector('[data-act="purge-cache"]'),xe=[ve,J,ue,qe].filter(Boolean);for(const a of xe)a.disabled=!0;let be=0;const _e=a=>{const c=Number(a)||0;return c<1024?`${c} B`:c<1048576?`${(c/1024).toFixed(1)} KB`:`${(c/1048576).toFixed(1)} MB`},ae=(a,c="")=>{if(x||!a)return;const S=a.policy||{};ve&&typeof S.save_caches=="boolean"&&(ve.checked=S.save_caches),J&&S.catalog_refresh_hours!=null&&(J.value=String(S.catalog_refresh_hours)),J&&typeof S.save_caches=="boolean"&&(J.disabled=!S.save_caches),ue&&S.max_age_days!=null&&(ue.value=String(S.max_age_days)),qe&&S.max_size_mb!=null&&(qe.value=String(S.max_size_mb));const oe=`${_e(a.total_bytes)} cached (App & artwork: ${_e(a.app_cache_bytes)} · Browser: ${_e(a.browser_cache_bytes)}).`;fe&&(fe.textContent=c?`${c} ${oe}`:oe),ge.syncSaveCachesState()},Ae=async()=>{const a=++be;try{const c=await ke("/api/v1/cache/status");if(x||a!==be)return;for(const S of xe)S.disabled=!1;ae(c)}catch{!x&&a===be&&fe&&(fe.textContent="Cache status unavailable.")}},Ie=async()=>{const a=++be;try{const c=await ke("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!ve?.checked,catalog_refresh_hours:Number(J?.value??6),max_age_days:Number(ue?.value||0),max_size_mb:Number(qe?.value||0)}});if(x||a!==be)return;ve?.checked||st();const S=c?.removed_files>0?`Pruned ${c.removed_files} files (${_e(c.freed_bytes)}).`:"Policy saved.";ae(c?.stats,S),ge.refresh()}catch{!x&&a===be&&fe&&(fe.textContent="Could not update cache settings.")}};ve?.addEventListener("change",Ie),J?.addEventListener("change",Ie),ue?.addEventListener("change",Ie),qe?.addEventListener("change",Ie),he?.addEventListener("click",async()=>{if(!he||he.disabled)return;const a=++be;he.disabled=!0,fe&&(fe.textContent="Purging disposable cache...");try{const c=await ke("/api/v1/cache/purge",{method:"POST",body:{}});if(x||a!==be)return;st(),ge.refresh(),ae(c?.stats,`Purged ${c?.removed_files||0} files (${_e(c?.freed_bytes||0)}).`)}catch{!x&&a===be&&fe&&(fe.textContent="Could not purge disposable cache.")}finally{x||(he.disabled=!1)}}),ge=Za({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>de.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>ve?!!ve.checked:!0,getDestination:()=>Te(),onFfmpegStatus:()=>{x||De()},onFinished:()=>{x||Ae()},isDisposed:()=>x}),ie&&ge.setFfmpegStatus(ie),Ae(),ge.refresh();const He=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),Ve();return}if(a.key!=="Tab")return;const c=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(r=>r.getClientRects().length>0);if(!c.length)return;const S=c[0],oe=c[c.length-1];a.shiftKey&&document.activeElement===S?(a.preventDefault(),oe.focus()):!a.shiftKey&&document.activeElement===oe&&(a.preventDefault(),S.focus())};function Ve(){if(x)return;x=!0,Pe(),$e.destroy(),ge.destroy(),window.clearTimeout(Ce),de.destroy(),N?.(),y(),se(),q();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",He),n?.focus&&n.focus()}t.querySelector('[data-act="close"]').addEventListener("click",Ve);let Fe=!1;return t.addEventListener("pointerdown",a=>{Fe=a.target!==t}),t.addEventListener("mousedown",a=>{Fe=a.target!==t}),t.addEventListener("click",a=>{const c=Fe;Fe=!1,a.target===t&&!c&&Ve()}),document.addEventListener("keydown",He),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Ya="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",ht="Could not check for updates right now. Try again later.",mt='Enable "Save caches on disk" above before preparing your library.',bn=750;function gt(e){if(!e||typeof e!="object")return"";const n=e.phase||"idle";if(n==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),s=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),u=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",o=typeof e.scan_phase=="string"?e.scan_phase:"",l=Math.max(0,Number(e.scan_files_read||0)),m=Math.max(0,Number(e.scan_files_to_read||0));if(o==="reading"&&m>0)return s>1?`Reading tags (${l.toLocaleString("en-US")} / ${m.toLocaleString("en-US")} files across ${s.toLocaleString("en-US")} folders)...`:`Reading tags (${l.toLocaleString("en-US")} / ${m.toLocaleString("en-US")} files)...`;const p=i===1?"item":"items";if(s>1){if(u&&t<s){const y=t+1;return i>0?`Scanning folder ${y.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${u}) - ${i.toLocaleString("en-US")} ${p} found...`:`Scanning folder ${y.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${u})...`}const b=Math.min(t,s);return i>0?`Scanning local folders (${b.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${p})...`:`Scanning local folders (${b.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders)...`}if(s===1){if(u)return i>0?`Scanning local folders (${u}, ${i.toLocaleString("en-US")} ${p} found)...`:`Scanning local folders (${u})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${p} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${p} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(n==="artwork"){const t=Number(e.art_total||0),s=Number(e.art_done||0);return t>0?`Caching artwork (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(n==="waveforms"){const t=Number(e.waveforms_total||0),s=Number(e.waveforms_done||0);return t>0?`Building waveforms (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(n==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),s=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),u=t===1?"thumbnail":"thumbnails",o=s===1?"waveform":"waveforms";let l=`Ready -- cached ${t.toLocaleString("en-US")} ${u} and ${s.toLocaleString("en-US")} ${o}`;if(i>0&&(l+=` (${i.toLocaleString("en-US")} already cached)`),l+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))l+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return l}return n==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":n==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":n==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function Oe(e,n){if(!e)return;const t=!!n;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function Za({startButton:e,cancelButton:n,progress:t,statusEl:s,metaEl:i=null,ffmpegBadge:u=null,ffmpegCheckEl:o=null,ffmpegLabelEl:l=null,mpvBadge:m=null,mpvCheckEl:p=null,mpvLabelEl:b=null,onMpvChange:y=null,doneScanBadge:P=null,doneArtworkBadge:N=null,doneWaveformsBadge:M=null,scanCheckEl:z=null,artworkCheckEl:v=null,waveformsCheckEl:L=null,stepEl:Q=null,isSaveCachesEnabled:C=()=>!0,getDestination:H=()=>"portable",getFfmpegStatus:D=St,startFfmpegInstall:K=wt,cancelFfmpegInstall:q=_t,getPrecacheStatus:R=_a,startPrecache:se=wa,cancelPrecache:g=Sa,onFfmpegStatus:k=null,onFinished:h=null,pollMs:w=750,ffmpegPollMs:$=750,setTimer:B=(I,V)=>typeof window<"u"?window.setTimeout(I,V):setTimeout(I,V),clearTimer:T=I=>typeof window<"u"?window.clearTimeout(I):clearTimeout(I),isDisposed:W=()=>!1}={}){if(!e||!s)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let I=!1,V=!1,we=!1,X=!1,Y=!1,j=0,ee=null,Se=null,me=null,d=null,E=null;const A=o||u?.querySelector?.("[data-precache-ffmpeg-check]")||null,le=l||u?.querySelector?.("[data-precache-ffmpeg-label]")||null,Ne=P||i?.querySelector?.("[data-precache-done-scan]")||null,te=N||i?.querySelector?.("[data-precache-done-artwork]")||null,Ce=M||i?.querySelector?.("[data-precache-done-waveforms]")||null,Re=z||Ne?.querySelector?.("[data-precache-scan-check]")||null,ie=v||te?.querySelector?.("[data-precache-artwork-check]")||null,ce=L||Ce?.querySelector?.("[data-precache-waveforms-check]")||null,ge=e.textContent||"Prepare library";let x=null,de,Te=!1;const O=()=>I||W();function ze(){i&&Oe(i,!1)}function Ue(r){if(!r||typeof r!="object")return!1;const f=Number(r.art_total||0),_=Number(r.waveforms_total||0),U=Number(r.scan_folders_total||0),F=typeof r.message=="string"?r.message:"";return f===0&&_===0&&U===0&&/no saved local folders/i.test(F)}function Be(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(Ue(r))return{scan:!1,artwork:!1,waveforms:!1};const f=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(_=>typeof r[_]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(f==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(f==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(f==="done"){const _=Number(r.waveforms_total||0),U=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(U)||_>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function De(r,f){return f?"active":r?"ready":"pending"}function Me(r,f,_,U){if(!r)return;const F=De(_,U);r.dataset.state=F,Oe(r,!1),f&&Oe(f,F!=="ready")}function pe(r){if(O())return;if(r&&typeof r=="object"){!X&&typeof r.ffmpeg_ready=="boolean"&&!Se&&(r.ffmpeg_ready?J({state:"ready"}):$e("missing"));const F=x;if(x=r,typeof r.mpv_ready=="boolean"){const Le=r.running&&r.phase==="mpv";r.mpv_ready?Te||Pe({state:"ready"},!1):de!=="ready"&&(Le?Pe({state:"installing",progress:r.mpv_progress,cancel_requested:Y},!1):F?.phase==="mpv"&&r.phase==="cancelled"?Pe({state:"cancelled"},!1):r.mpv_error&&de!=="cancelled"?Pe({state:"error"},!1):de||Pe({state:"missing"},!1)),(F?.phase!==r.phase&&(Le||F?.phase==="mpv")||F?.mpv_ready===!1&&r.mpv_ready)&&y?.()}}const f=r&&typeof r=="object"?r:x,_=Be(f),U=f&&typeof f=="object"&&f.phase||"";Me(Ne,Re,_.scan,U==="scanning"),Me(te,ie,_.artwork,U==="artwork"),Me(Ce,ce,_.waveforms,U==="waveforms"),ze(),je(f)}function je(r){if(O()||!e)return;const f=Be(r);!(r&&r.running)&&f.scan&&(!f.artwork||!f.waveforms||de&&de!=="ready")?e.textContent="Resume":e.textContent=ge}function Pe(r,f=!0){O()||!r||(f&&(Te=!0),de=r.state,ve("MPV",m,p,b,de==="installing"&&r.cancel_requested?"cancelling":de,r.progress),je(x))}function $e(r,f){ve("FFmpeg",u,A,le,r,f)}function ve(r,f,_,U,F,Le=0){if(O()||!f)return;let G="pending",ye=r,tt=!1;if(F==="ready")G="ready",ye=r,tt=!0;else if(F==="installing"){const at=Math.round((Number(Le)||0)*100);G="active",ye=at>0?`Installing ${r} (${at}%)...`:`Installing ${r}...`}else F==="cancelling"?(G="active",ye="Cancelling "+r+" installation..."):F==="checking"?(G="active",ye=`Checking ${r}...`):F==="cancelled"?ye=r+" installation cancelled":F==="error"&&(G="error",ye=`${r} install failed`);f.dataset.state=G,Oe(f,!1),Oe(_,!tt),U?U.textContent=ye:f.textContent=ye,ze()}function J(r){O()||!r||typeof r!="object"||(Se=r.state,$e(r.state==="installing"&&r.cancel_requested?"cancelling":r.state||"missing",r.progress))}function ue(){me!==null&&(T(me),me=null)}function qe(){if(d!==null&&(T(d),d=null),E){const r=E;E=null,r()}}function fe(r){return new Promise(f=>{E=f,d=B(()=>{d=null,E=null,f()},r)})}function he(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function xe(r,f){if(!t)return;t.hidden=!1;const _=Math.max(1,Number(f)||1),U=Math.max(0,Math.min(Number(r)||0,_));t.max=_,t.value=U,t.setAttribute("value",String(U))}function be(){t&&(t.hidden=!0)}function _e(){if(O()||V)return;const r=!!C();e.disabled=!r,r?s.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(s.textContent="",delete s.dataset.state):(s.textContent=mt,delete s.dataset.state)}function ae(r){O()||(r?(e.disabled=!0,n&&(n.hidden=!1,n.disabled=Y)):(Y=!1,e.disabled=!C(),n&&(n.hidden=!0,n.disabled=!1),be()))}function Ae(r){if(O()||!r)return;const f=!!r.running;V=f,pe(r),s.textContent=gt(de==="ready"?{...r,mpv_ready:!0}:r),r.phase==="error"?s.dataset.state="error":delete s.dataset.state,f?(ae(!0),r.phase==="mpv"&&r.mpv_progress>0?xe(Math.round(r.mpv_progress*100),100):r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?xe(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?xe(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?xe(r.done,r.total):he():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?xe(r.done,r.total):he(),Ie()):(ue(),ae(!1),!C()&&r.phase==="idle"&&_e(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&h?.(r))}function Ie(){ue(),!O()&&(me=B(()=>{me=null,He()},w))}async function He(){if(O())return;const r=j;try{const f=await R();if(O()||r!==j)return;Ae(f)}catch(f){if(O()||r!==j)return;V=!1,ue(),pe(null),ae(!1),s.textContent=f?.message||"Could not read library preparation status.",s.dataset.state="error"}}async function Ve(){if(O()||(_e(),V))return;const r=++j;try{const f=await R();if(O()||r!==j||!f)return;f.running?Ae(f):(pe(f),s.textContent=gt(de==="ready"?{...f,mpv_ready:!0}:f),f.phase==="error"?s.dataset.state="error":delete s.dataset.state,_e())}catch{}}async function Fe(){if(V||O())return;if(!C()){e.disabled=!0,s.textContent=mt,s.dataset.state="error";return}const r=++j,f=()=>O()||r!==j;V=!0,Y=!1,X=!1,ue(),ae(!0),he(),delete s.dataset.state,pe(null),Se!=="ready"&&$e("checking"),s.textContent="Checking FFmpeg...";try{we=!0;let _=await D();if(f())return;if(we=!1,_&&(J(_),k?.(_)),Y){V=!1,ae(!1),s.textContent="Library preparation cancelled.";return}if(_?.state!=="ready"){if(X=!0,_?.state!=="installing"){if(s.textContent="Installing FFmpeg...",$e("installing",0),ee=K(H()).catch(F=>{if(F?.code==="INSTALL_ACTIVE")return D();throw F}),_=await ee,ee=null,f())return;_&&(J(_),k?.(_))}for(;!O()&&!Y&&_?.state==="installing";){const F=Math.round((Number(_.progress)||0)*100);if(J(_),F>0?(xe(F,100),s.textContent=`Installing FFmpeg (${F}%)...`):(he(),s.textContent="Installing FFmpeg..."),await fe($),O()||Y)break;if(_=await D(),f())return;_&&(J(_),k?.(_))}if(f())return;if(X=!1,Y||_?.state==="cancelled"){V=!1,ae(!1),s.textContent="Library preparation cancelled.";return}if(_?.state!=="ready"){V=!1,ae(!1),J({state:"error"}),s.textContent=_?.error?.message||_?.actionable_reason||"FFmpeg installation failed.",s.dataset.state="error";return}}if(Y){V=!1,ae(!1),s.textContent="Library preparation cancelled.";return}he(),s.textContent="Preparing library...",ee=se();const U=await ee;if(ee=null,f())return;Ae(U)}catch(_){if(f())return;ee=null,(we||X)&&Se!=="ready"&&J({state:"error"}),we=!1,X=!1,V=!1,ue(),pe(null),ae(!1),s.textContent=_?.message||"Library preparation could not start.",s.dataset.state="error"}}async function a(){if(!V||O()||Y)return;const r=++j;Y=!0,ue(),qe(),n&&(n.disabled=!0),s.textContent="Cancelling...";try{if(we){we=!1,V=!1,$e(Se||"pending"),ae(!1),s.textContent="Library preparation cancelled.";return}const f=X,_=ee?await ee:null,U=()=>O()||r!==j;if(r!==j)return;if(f){let G=_;if(G?.state!=="ready"||re(G))try{G=await q()}catch(ye){if(ye?.code!=="NO_ACTIVE_INSTALL")throw ye;G=null}if(U())return;for((!G||re(G)&&!G.cancel_requested)&&(G=await D());!U()&&G&&(J(G),k?.(G),!!re(G));){if(await fe($),U())return;G=await D()}if(!G&&!U())throw new Error("Could not read FFmpeg installation status.");if(U())return;V=!1,pe(null),ae(!1),s.textContent="Library preparation cancelled.";return}const F=await g();if(U())return;F?.running?Ie():Ae(F||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const Le=await Promise.allSettled([D(),y?.()]);!U()&&Le[0].status==="fulfilled"&&Le[0].value&&(J(Le[0].value),k?.(Le[0].value))}catch(f){if(O()||r!==j)return;V=!1,pe(null),ae(!1),s.textContent=f?.message||"Could not cancel library preparation.",s.dataset.state="error"}finally{r===j&&(ee=null,X=!1)}}function c(){I=!0,e.removeEventListener?.("click",S),n?.removeEventListener?.("click",oe),ue(),qe()}Oe(Q,!0),pe(null);function S(){Fe()}function oe(){a()}return e.addEventListener("click",S),n?.addEventListener("click",oe),{start:Fe,cancel:a,refresh:Ve,syncSaveCachesState:_e,setFfmpegStatus:J,setMpvStatus:Pe,destroy:c}}function Qa(e,n){const t=(Number(e)||0)/1048576,s=(Number(n)||0)/1048576;return s>0?`${t.toFixed(1)} / ${s.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Xa({button:e,status:n,link:t,installButton:s=null,cancelButton:i=null,progress:u=null,check:o,getStatus:l=null,startDownload:m=null,cancelDownload:p=null,flushProfile:b=null,applyUpdate:y=null,pollMs:P=400,setTimer:N=(v,L)=>typeof window<"u"?window.setTimeout(v,L):setTimeout(v,L),clearTimer:M=v=>typeof window<"u"?window.clearTimeout(v):clearTimeout(v),isDisposed:z=()=>!1}){if(!e||!n)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const v=e.textContent;let L=!1,Q=!1,C=!1,H=!1,D=null,K=null,q="",R=!1,se="download";const g=()=>L||z();function k(){K!==null&&(M(K),K=null)}function h(){u&&(u.hidden=!0)}function w(){u&&(u.hidden=!1,u.max=1,u.removeAttribute("value"))}function $(d,E){if(!u)return;const A=Number(E)||0;if(A<=0){w();return}const le=Math.max(0,Math.min(Number(d)||0,A));u.hidden=!1,u.max=A,u.value=le,u.setAttribute("value",String(le))}function B(d){!s||!d||(se="download",s.textContent=`Update to v${d}`,s.hidden=!1,s.disabled=!1)}function T(d){!s||!d||(se="apply",s.textContent=`Restart & install v${d}`,s.hidden=!1,s.disabled=!1)}function W(){k(),!(g()||typeof l!="function")&&(K=N(()=>{K=null,V()},P))}function I(d){if(g()||!d||typeof d!="object")return;const E=String(d.phase||"idle"),A=String(d.version||q||"");if(A&&(q=A),d.running||E==="checking"||E==="downloading"||E==="verifying"||E==="extracting"){C=!0,e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete n.dataset.state,E==="downloading"?(n.textContent=`${A?`Downloading v${A}`:"Downloading update"} (${Qa(d.downloaded_bytes,d.total_bytes)})...`,Number(d.total_bytes)>0?$(d.downloaded_bytes,d.total_bytes):w()):E==="verifying"?(n.textContent="Verifying SHA-256 checksum...",w()):E==="extracting"?(n.textContent=A?`Extracting v${A}...`:"Extracting update...",w()):(n.textContent=d.message||"Checking release metadata...",w()),W();return}if(C=!1,k(),h(),i&&(i.hidden=!0,i.disabled=!1),E==="ready"||d.ready){e.disabled=!1,n.textContent=`${A?`v${A}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,n.dataset.state="ok",T(A||"latest");return}if(E==="applying"){H=!0,e.disabled=!0,s&&(s.disabled=!0),i&&(i.disabled=!0),delete n.dataset.state,n.textContent=A?`Restarting to install v${A}...`:"Restarting to install update...";return}if(E==="cancelled"){e.disabled=!1,delete n.dataset.state,n.textContent=d.message||"Update download cancelled.",q&&R&&B(q);return}E==="error"&&(e.disabled=!1,n.textContent=d.error||d.message||"Automatic update failed.",n.dataset.state="error",q&&R&&B(q))}async function V(){if(!(g()||typeof l!="function"))try{const d=await l();if(g())return;I(d)}catch(d){if(g())return;C=!1,k(),h(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=d?.message||"Could not read update status.",n.dataset.state="error"}}async function we(){if(!(g()||typeof l!="function"))try{const d=await l();if(g()||!d)return;(d.running||d.ready||d.phase==="ready"||d.phase==="applying")&&I(d)}catch{}}async function X(){if(!(g()||Q||C||H||typeof m!="function")){C=!0,k(),e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),w(),delete n.dataset.state,n.textContent=q?`Starting download for v${q}...`:"Starting update download...";try{const d=await m();if(g())return;I(d)}catch(d){if(g())return;C=!1,k(),h(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=d?.message||"Could not start the update download.",n.dataset.state="error",q&&R&&B(q)}}}async function Y(){if(!(g()||!C||H||typeof p!="function")){k(),i&&(i.disabled=!0),n.textContent="Cancelling update...";try{const d=await p();if(g())return;I(d||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(d){if(g())return;C=!1,h(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=d?.message||"Could not cancel the update download.",n.dataset.state="error"}}}async function j(){if(g()||H||typeof y!="function")return;H=!0,k(),e.disabled=!0,s&&(s.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),h(),delete n.dataset.state;const d=q;n.textContent=d?`Restarting to install v${d}...`:"Restarting to install update...";try{typeof b=="function"&&await Promise.resolve().then(()=>b()).catch(()=>{});const E=await y();if(g())return;E&&I({...E,phase:"applying"})}catch(E){if(g())return;H=!1,e.disabled=!1,s&&(s.disabled=!1),n.textContent=E?.message||"Could not install the update.",n.dataset.state="error"}}function ee(){k(),D?.abort(),D=null}function Se(){L=!0,ee()}async function me(){if(!(Q||C||H||g())){Q=!0,D=new AbortController,e.disabled=!0,e.textContent="Checking...",n.textContent="Checking GitHub for the latest release...",delete n.dataset.state,t&&(t.hidden=!0),s&&(s.hidden=!0),i&&(i.hidden=!0),h();try{const d=await o({signal:D.signal});if(g()||D?.signal.aborted)return;const E=d?.current_version||Pt,A=d?.latest_version||"";if(d?.update_available&&A){q=A,R=d.can_self_update===!0;const le=`Update available: v${A} (you have v${E}).`;n.textContent=!R&&d.update_disabled_reason?`${le} ${d.update_disabled_reason}`:le,n.dataset.state="ok",t&&(t.href=typeof d.release_url=="string"&&d.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?d.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),s&&(R?B(A):s.hidden=!0)}else A?(q="",R=!1,n.textContent=`You are up to date (v${E}).`,n.dataset.state="ok",s&&(s.hidden=!0)):(q="",R=!1,n.textContent=ht,n.dataset.state="error")}catch{if(g()||D?.signal.aborted)return;n.textContent=ht,n.dataset.state="error"}finally{Q=!1,D=null,g()||(!C&&!H&&(e.disabled=!1),e.textContent=v)}}}return e.addEventListener("click",()=>{me()}),s?.addEventListener("click",()=>{se==="apply"?j():X()}),i?.addEventListener("click",()=>{Y()}),{run:me,refresh:we,download:X,cancelDownload:Y,apply:j,cancel:ee,destroy:Se}}function Ja({button:e,status:n,confirmClear:t,clear:s,onDone:i,isDisposed:u=()=>!1}){const o=e.textContent;let l=!1;async function m(){if(!(l||!t())){l=!0,e.disabled=!0,e.textContent="Clearing…",n.hidden=!0,n.textContent="";try{await s(),u()||i()}catch{if(u())return;n.textContent=Ya,n.dataset.state="error",n.hidden=!1}finally{l=!1,u()||(e.disabled=!1,e.textContent=o)}}}return e.addEventListener("click",()=>{m()}),{run:m}}var en="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",tn="The limit is from 2% to 80%.",an=5e3,nn=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function sn(e,n,{save:t=Z,openAbout:s=rn,setTimer:i=(o,l)=>setTimeout(o,l),clearTimer:u=o=>clearTimeout(o)}={}){const o=e.querySelector('select[data-field="processorUse"]'),l=e.querySelector('input[data-field="processorLimit"]'),m=e.querySelector("[data-processor-limit-hint]"),p=e.querySelector("[data-processor-limit-hints]"),b=e.querySelector("[data-processor-limit-note]");let y=null;const P=()=>{y!==null&&u(y),y=null,p?.classList?.remove("is-noting"),b&&(b.textContent="")},N=()=>{b&&(y!==null&&u(y),p?.classList?.add("is-noting"),b.textContent=tn,y=i(()=>{y=null,P()},an))};if(!o||!l)return;let M={processorUse:ut(n?.processorUse),processorLimit:pt(n?.processorLimit)};const z=()=>{const v=xa(M);o.value=v.level,l.value=String(v.limit),l.disabled=!v.readsUse,m&&(m.textContent=nn[v.level])};z(),o.addEventListener("change",()=>{M={processorUse:ut(o.value),processorLimit:null},P(),t(M),z()}),l.addEventListener("change",()=>{const v=String(l.value??"").trim()===""?NaN:Number(l.value);Number.isFinite(v)&&(v<2||v>80)?N():P(),M={...M,processorLimit:pt(l.value)},t({processorLimit:M.processorLimit}),z()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",v=>{v.preventDefault(),s(e)})}function rn(e){Qe("about",Ee().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),on())}function vt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function on(){const e=document.getElementById("about-processor-use");if(e){vt(e);return}const n=document.getElementById("view-host");if(!n||typeof MutationObserver!="function")return;let t=0;const s=new MutationObserver(()=>{const u=document.getElementById("about-processor-use");u&&(i(),vt(u))});function i(){s.disconnect(),clearTimeout(t)}s.observe(n,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function yn(){const e=document.getElementById("modal-host")||document.body,n=e.querySelector?.("[data-settings-modal]");if(n){n.querySelector?.('[data-act="close"]')?.focus();return}const t=Ka();e.appendChild(t),t._activate?.()}export{Ya as CLEAR_CACHE_FAILED,Ha as MPV_DESKTOP_NOTE,ja as MPV_LOCAL_VIDEO_HINT,mt as PRECACHE_CACHE_DISABLED_NOTE,bn as PRECACHE_POLL_MS,nn as PROCESSOR_LIMIT_HINTS,an as PROCESSOR_LIMIT_NOTE_MS,tn as PROCESSOR_LIMIT_RANGE_TEXT,en as PROCESSOR_USE_HINT,ht as UPDATE_CHECK_FAILED,Ja as bindClearCache,Za as bindLibraryPrecache,Ga as bindMpvSection,sn as bindProcessorUse,qt as bindToolInstall,Xa as bindUpdateCheck,gt as formatPrecacheStatus,Wa as mpvSettingsSectionHtml,rn as openProcessorAbout,yn as openSettings};
