import{Bi as Je,Bt as Tt,Ci as Mt,Dr as At,G as It,Gt as Ft,Ji as Nt,K as We,Kt as Rt,Ns as Ut,O as Dt,Or as Ot,Pi as bt,Ps as Vt,Qr as zt,Vt as Ze,W as Bt,Wt as jt,ai as yt,b as Ht,ci as Wt,d as Gt,ei as Kt,fa as Ge,g as Ce,gi as Yt,ha as kt,ma as Qt,n as Zt,nn as Xt,o as Jt,oa as ea,p as ta,pa as aa,r as na,s as sa,t as ra,xr as ia,z as te}from"./state-BLuVEtKg.js";import{n as nt}from"./sources-DWoxLpWl.js";import{C as oa,D as et,E as wt,H as st,Jt as la,O as ca,S as da,T as pa,_ as rt,an as ua,b as St,cn as fa,i as ha,in as ma,on as ga,sn as va,v as Ke,w as ba,x as Ct,y as it}from"./index-D7gs2e4n.js";import{t as ya}from"./shader-packs-panel-Ce85y9rX.js";import{r as ke}from"./capture-client-DGJM5_jQ.js";import{t as ka}from"./item-model-CIm2N40l.js";import{Sn as wa,en as Sa,on as Ca}from"./visualizer-settings-4Qk3AWDR.js";import{n as ot}from"./tuner-background-DAnFWA5I.js";import{C as lt,b as ct,y as dt}from"./stream-quality-BCS7UeAR.js";import{d as pt,f as ut,n as _a,p as xa,r as La}from"./processor-budget-CxltLoGI.js";async function _t(e,{ensurePlaylists:n=!1}={}){return n&&await Je(e),!Ce().favorites.length&&!bt().length?{}:(Yt().loaded||await yt({request:e}),Wt())}async function Ea(e,n=ke){const t=e.include_images!==!1&&await _t(n,{ensurePlaylists:e.playlist_ids?.length!==0});return n("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function Pa(e){const n=e.needs_url===!0,t=n?"":new URL(e.stream_url).pathname.toLowerCase(),s=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:n?"":ka(t,s?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...n&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function ft(e){if(!e.ok)throw new Error(e.error);return e}function qa(e,n){const t=new Set(Ce().favorites.map(p=>p.id)),s=[],i=[],f=[];for(const p of e.favorites){const v=p.destination_id;if(!v)throw new Error("The pack is missing a destination favorite ID.");t.has(v)||(s.push(Pa({...p,id:v})),t.add(v)),i.push([v,p.categories]),f.push([v,e.favorite_names?.[p.id]||p.custom_name])}const l=Jt(s,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");n.favorites=l.added,n.placeholders=s.filter(p=>p.needsUrl).length,n.favorites_skipped=e.favorites.length-l.added;const o=new Set(e.categories);for(const[,p]of i)for(const v of p)o.add(v);const m=ft(la(o,i));n.categories=m.added,n.categories_skipped=m.skipped,n.names_skipped=ft(ca(f)).skipped}async function $a(e,n=ke){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!ta())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,s]=await Promise.all([ha(e),_t(n)]),{names:i}=Mt(),f=Ce().favorites.filter(p=>!Ht(p)).map(p=>({id:p.id,title:p.title,stream_url:p.stream_url||p.streamUrl,effective_main:ea(p).main,custom_name:i.get(p.id)||p.custom_name||""}));let l,o;const m=[];try{l=await n("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:f,picture_keys:s,favorite_room:Math.max(0,ra-f.length)}}),o={...l.summary,favorites:0,placeholders:0,categories:0},qa(l,o)}catch(p){m.push(p?.message||"Media pack import failed.")}finally{const[p,v]=await Promise.allSettled([Je(n,{refresh:!0}),yt({request:n,afterCurrent:!0})]);p.status==="rejected"&&m.push("Could not refresh playlists."),v.status==="rejected"?m.push("Could not refresh station images."):v.value?.problem&&m.push("Could not refresh station images: "+v.value.problem),o&&Qt()}if(m.length){const p=o?Lt({...l,summary:o}).replace(/\.?$/,". "):"";throw new Error(p+m.join(" "))}return{...l,placeholders:o.placeholders,summary:o}}var ie=(e,n,t=n+"s")=>e+" "+(e===1?n:t);function xt(e,n=!1){if(!e)return"";const t=[[e.playlists,"playlist"],[e.favorites,"favorite"],[e.categories,"category","categories"],[e.images,"image"]].filter(([s])=>s>0).map(s=>ie(...s));return t.length?(n?" Added ":" Included ")+t.join(", ")+".":n?" No new items were added.":" No items were included."}function Lt({name:e,summary:n}){return'Imported "'+e+'".'+xt(n,!0)}function Ta(e,n){return n?"Private transfer only. Do not share this pack.":e.token_streams?'For a backup on your own devices, select "Include stream links with access tokens".':""}function Ma(e,n,t){const{summary:s={},playlist_results:i=[]}=n,f=[];function l(b,$){const D=document.createElement("li");D.className="is-"+b,D.textContent=$,f.push(D)}const o=s.placeholders??n.placeholders??0,m=s.favorites-o;if(m>0&&l("ok",ie(m,"favorite")+" ready to play"),o){const b=(n.placeholder_names||[]).slice(0,3),$=o-b.length,D=b.length?" - "+b.join(", ")+($>0?" and "+$+" more":""):"";l("warn",ie(o,"favorite needs a stream URL","favorites need stream URLs")+D)}const p=t?" added":" included";s.categories&&l("ok",ie(s.categories,"category","categories")+p),s.images&&l("ok",ie(s.images,"station image")+p),n.local_favorites&&l("skipped",ie(n.local_favorites,"local file favorite")+" skipped (on this computer only)"),n.skipped_unsupported_favorites&&l("skipped",ie(n.skipped_unsupported_favorites,"favorite")+" skipped (unsupported links)");const v=(n.skipped_images||0)+(n.withheld_images||0);v&&l("skipped",ie(v,"image")+" skipped"),n.omitted_logos&&l("skipped",ie(n.omitted_logos,"station logo")+" skipped"),s.categories_skipped&&l("skipped",ie(s.categories_skipped,"category","categories")+" skipped (limit reached)"),s.names_skipped&&l("skipped",ie(s.names_skipped,"favorite name")+" skipped (limit reached)"),s.favorites_skipped&&l("skipped",ie(s.favorites_skipped,"favorite")+" skipped (already saved)"),i.length||(s.playlists&&l("ok",ie(s.playlists,"playlist")+p),s.playlists_skipped&&l("skipped",ie(s.playlists_skipped,"playlist")+" skipped (already saved)"));for(const{name:b,status:$,added:D,skipped:A,duplicate:W}of i){const g=b+" - ";$==="added"?l("ok",g+ie(D,"channel")+p):$==="partial"?l("warn",g+D+p+", "+A+" skipped (private or unsupported links)"):W?l("skipped",g+"skipped (already saved)"):l("skipped",g+(A?ie(A,"channel")+" skipped (private or unsupported links)":"skipped (no matching channels)"))}e.replaceChildren(...f),e.scrollTop=0}function Aa(e,{list:n=Je,flush:t=Ge,create:s=Ea,importFile:i=$a,openFolder:f=et}={}){const l=e.querySelector("[data-media-packs]"),o=l.querySelector("dialog"),m=o.querySelector("form"),p=l.querySelector('[role="status"]'),v=p.querySelector("[data-pack-title]"),b=p.querySelector("[data-pack-details]"),$=p.querySelector("[data-pack-checklist]"),D=p.querySelector("[data-pack-notice]"),A=l.querySelector("[data-pack-folder]"),W=l.querySelector('input[type="file"]'),g=l.querySelector("[data-pack-export]"),_=l.querySelector("[data-pack-import]"),ae=m.querySelector(".pack-dialog-error"),P=m.querySelector(".pack-dialog-fields"),G=m.querySelector("[data-pack-progress]"),R=G.querySelector("[data-pack-elapsed]"),Q=m.querySelector('[type="submit"]'),z=o.querySelector("[data-pack-cancel]");let B=!1,J=!1,E=null,O;function h(){E!==null&&clearInterval(E),E=null,O?.disconnect(),O=void 0,G.hidden=!0,R.textContent=""}function q(){const x=performance.now();G.hidden=!1,R.textContent="(0s)",E=setInterval(()=>{if(!o.open||!o.isConnected)return h();R.textContent="("+Math.floor((performance.now()-x)/1e3)+"s)"},1e3),typeof MutationObserver=="function"&&o.ownerDocument&&(O=new MutationObserver(()=>{o.isConnected||h()}),O.observe(o.ownerDocument,{childList:!0,subtree:!0})),G.focus({preventScroll:!0})}function j(x,y,T="",X="",M,I=!1){J||!l.isConnected||(p.dataset.state=x,v.textContent=y,b.textContent=T,D.textContent=X,M?Ma($,M,I):$.replaceChildren(),!o.open&&(x==="success"||x==="error")&&p.scrollIntoView?.({block:"nearest"}))}function Z(x,y){j("error","Media Pack error",x),!J&&o.open&&o.isConnected&&(ae.textContent=x,ae.hidden=!1,y?y.focus():ae.scrollIntoView?.({block:"nearest"}))}async function K(x){if(B||J)return;B=!0;const y=g.disabled,T=_.disabled;g.disabled=_.disabled=!0,A.hidden=!0,v.textContent=b.textContent=D.textContent="",delete p.dataset.state,ae.hidden=!0;try{await x()}catch(X){Z(X?.message||"Media pack operation failed.")}finally{g.disabled=y,_.disabled=T,B=!1}}return g.addEventListener("click",()=>K(async()=>{j("busy","Loading playlists...");const x=await n();if(J||!l.isConnected)return;const y=m.querySelector("[data-pack-playlists]"),T=new Map([...y.querySelectorAll("input")].map(M=>[M.value,M])),X=[];y.parentElement.hidden=!x.length;for(const M of x){const I=document.createElement("label"),C=document.createElement("input");C.type="checkbox",C.name="playlist",C.value=M.id;const F=T.get(M.id);C.checked=F?.checked??!0,C.disabled=F?.disabled??!1,I.append(C,document.createTextNode(M.name)),X.push(I)}y.replaceChildren(...X),m.elements.packName.value.trim()||(m.elements.packName.value=x.length===1&&x[0].name?.trim()||"My Media Pack"),v.textContent="",delete p.dataset.state,o.showModal(),m.elements.packName.focus()})),o.addEventListener("close",()=>{o.open||(h(),!J&&l.isConnected&&(A.hidden?g:A).focus({preventScroll:!0}))}),o.addEventListener("cancel",x=>{Q.disabled&&x.preventDefault()}),z.addEventListener("click",()=>{z.disabled||o.close()}),m.addEventListener("submit",x=>{if(x.preventDefault(),Q.disabled||!o.open)return;const y=new FormData(m),T=String(y.get("packName")||"").trim();if(!T)return Z("Enter a pack name.",m.elements.packName);const X=y.getAll("type");if(!X.length)return Z("Choose at least one media type.",m.querySelector('[name="type"]'));K(async()=>{const M=Array.from(m.elements).filter(C=>!C.disabled),I=y.has("include_tokens");try{P.setAttribute("aria-busy","true");for(const me of M)me.disabled=!0;q(),j("busy","Exporting media pack...");const C=await t();if(!C?.saved)throw new Error(C?.error?.message||"Could not save your latest profile before exporting.");const F=await s({name:T,description:y.get("description"),media_types:X,include_tokens:I,playlist_ids:y.getAll("playlist"),include_favorites:y.has("favorites"),include_images:y.has("images")});if(!F?.filename||!F.path)throw new Error("The app did not confirm where the pack was saved.");A.hidden=!1,o.open&&o.isConnected&&o.close(),j("success","Media Pack exported","Saved "+F.filename+" in Downloads."+xt(F.summary),Ta(F,I),F)}finally{h();for(const C of M)C.disabled=!1;P.removeAttribute("aria-busy"),!J&&o.open&&o.isConnected&&Q.focus({preventScroll:!0})}})}),_.addEventListener("click",()=>W.click()),W.addEventListener("change",()=>{const x=W.files[0];W.value="",x&&K(async()=>{j("busy","Importing media pack...");const y=await i(x);j("success","Media Pack imported",Lt(y),"",y,!0)})}),A.addEventListener("click",async()=>{try{await f()}catch(x){Z(x?.message||"Could not open the downloads folder.")}}),()=>{J=!0,h(),o.open&&o.close()}}var Ia="/api/v1/backup/create",Fa="Back up my data",Na="Creating backup…",Ra="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Ua="Backup failed: the backup could not be created.";function Et(e={}){return ke(Ia,{...e,method:"POST",body:{}})}function Ye(e){const n=Number(e);return Number.isInteger(n)&&n>0?n:0}function Qe(e,n,t){return`${e} ${e===1?n:t}`}function Da(e){const n=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let s=`Backup saved: ${n} (${Qe(Ye(t.favorites),"favorite","favorites")}, ${Qe(Ye(t.playlists),"playlist","playlists")})`;const i=Ye(t.favorites_skipped);return i&&(s+=`. ${Qe(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),s}var Xe=class extends Error{constructor(e){super(Ra),this.name="BackupFlushError",this.cause=e}};async function Oa({flush:e=Ge,create:n=Et,suspend:t=kt}={}){const s=t();try{let i;try{i=await e()}catch(f){throw new Xe(f)}if(i?.saved!==!0)throw new Xe(null);return await n()}finally{s()}}function Va(e){if(e instanceof Xe)return e.message;const n=typeof e?.message=="string"?e.message.trim():"";return n?`Backup failed: ${n}`:Ua}function za({button:e,status:n,openButton:t,flush:s=Ge,create:i=Et,openFolder:f=et,isDisposed:l=()=>!1}){let o=!1;t.hidden=!0;function m(b,$){n.textContent=b,n.dataset.state=$}async function p(){if(!o){o=!0,e.disabled=!0,e.textContent=Na,t.hidden=!0,m("","checking");try{const b=await Oa({flush:s,create:i});if(l())return;m(Da(b),"ready"),t.hidden=!1}catch(b){if(l())return;m(Va(b),"error")}finally{o=!1,l()||(e.disabled=!1,e.textContent=Fa)}}}async function v(){t.disabled=!0;try{await f()}catch(b){if(l())return;m(`The folder could not be opened: ${typeof b?.message=="string"&&b.message.trim()?b.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{p()}),t.addEventListener("click",()=>{v()}),{backUp:p,open:v}}var Ba={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Pt="0.2.76",ja="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",Ha="Embedded MPV activates in the Windows desktop app.";function Wa(){return`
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
        </section>`}function le(e){return e?.installing===!0||e?.state==="installing"}function qt(e,n,t,s){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(s))),n&&(n.style.width=s+"%")}function $t(e,n,t,s,i,f){const l=()=>le(s())||["ready","checking"].includes(s()?.state);n.addEventListener("click",()=>{!n.disabled&&!l()&&i()},f);function o(m=!1){n.textContent=s()?.state==="ready"?e+" installed":"Install "+e,n.disabled=m||l(),t&&(t.disabled=n.disabled)}return o(!0),o}function Ga(e,{isDisposed:n=()=>!1,onStatus:t}={}){const s=new AbortController,i=()=>s.signal.aborted||n(),f=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),o=e.querySelector("[data-mpv-detail]"),m=e.querySelector("[data-mpv-progress]"),p=e.querySelector("[data-mpv-progress-bar]"),v=e.querySelector("[data-mpv-destination]"),b=e.querySelector('[data-act="mpv-install"]'),$=e.querySelector('[data-act="mpv-cancel"]'),D=e.querySelector('[data-act="mpv-remove"]'),A=e.querySelector("[data-mpv-note]"),W=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!b||!W)return{destroy(){}};let g=0,_=null,ae=0,P=!1;function G(h){return Math.max(0,Math.min(100,Math.round((Number(h?.progress)||0)*100)))}function R(h){if(i())return;_=h,t?.(h);const q=le(h),j=h?.cancel_requested===!0,Z=h?.state==="error";let K="MPV not installed",x="missing";if(h?.state==="ready"?(K=h.version?`MPV installed (${h.version})`:"MPV installed",x="ready"):q?(K=j?"Cancelling MPV installation...":`Installing MPV (${G(h)}%)...`,x="installing"):h?.state==="cancelled"?(K="MPV installation cancelled",x="cancelled"):Z&&(K=h.error?.message||h.actionable_reason||"MPV could not be installed.",x="error"),l.textContent!==K&&(l.textContent=K),l.dataset.state=x,f){const y=j?"Cancelling MPV installation...":q?"Downloading the official Windows x86_64 build.":h?.state==="ready"?"MPV is ready for local video.":K;f.textContent!==y&&(f.textContent=y)}o&&(o.textContent=[h?.version,h?.mpv_path].filter(Boolean).join(" | ")),qt(m,p,q,G(h)),Q(),A&&(A.hidden=h?.embedded_supported!==!1),q&&!P&&J()}function Q(){const h=le(_);O(P),$&&($.hidden=!h,$.disabled=P||_?.cancel_requested===!0),D&&(D.disabled=P||h||_?.managed!==!0||_?.state!=="ready"),v&&_?.state==="ready"&&_.managed&&["portable","user"].includes(_.source)&&(v.value=_.source)}function z(h){if(i())return;Q(),le(_)&&!P&&J();const q=h?.message||"MPV status could not be checked.";f&&(f.textContent=q),_?.state!=="ready"&&(l.textContent=q,l.dataset.state="error")}async function B(h=!1){if(P&&!h)return;const q=++ae;clearTimeout(g),g=0;try{const j=await ga();!i()&&q===ae&&R(j)}catch(j){const Z=ua();!i()&&q===ae&&(!_&&Z&&!h?R(Z):z(j))}}function J(){clearTimeout(g),i()||(g=setTimeout(B,750))}async function E(h){if(!(P||i())){P=!0,++ae,clearTimeout(g),Q();try{const q=await h();q&&R({embedded_supported:_?.embedded_supported,...q}),await B(!0)}catch(q){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(q?.code)?await B(!0):z(q)}finally{P=!1,i()||(Q(),le(_)&&J())}}}W.checked=Ce().settings.useMpvForLocalVideo!==!1,W.addEventListener("change",()=>te({useMpvForLocalVideo:W.checked}),{signal:s.signal});const O=$t("MPV",b,v,()=>_,()=>{const h=v?.value==="user"?"user":"portable";E(()=>va(h))},{signal:s.signal});return $?.addEventListener("click",()=>{le(_)&&!$.disabled&&E(()=>ma())},{signal:s.signal}),D?.addEventListener("click",()=>{D.disabled||_?.managed!==!0||_.state!=="ready"||E(async()=>{const h=await fa(_.source);return Gt("mpv-removed"),h})},{signal:s.signal}),B(),{refresh:B,destroy(){s.abort(),clearTimeout(g),g=0}}}function Ka(){const e=Ce(),n=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${Xt.map(({id:a,label:c})=>`<option value="${a}">${c}</option>`).join("")}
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
              ${Zt.map(a=>`<option value="${a}">${na[a]}</option>`).join("")}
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
              ${jt.map(a=>`<option value="${a}">${Ft[a]}</option>`).join("")}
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
            ${Object.entries(Tt).map(([a,c])=>`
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
              ${Object.entries(ia).map(([a,c])=>`<option value="${a}">${c}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,c)=>{const k=-12+c;return`<option value="${k}">${k>0?"+":""}${k} dB</option>`}).join("")}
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
              ${La.map(a=>`<option value="${a}">${_a[a]}</option>`).join("")}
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
              <strong class="pack-progress-heading">
                <i class="pack-spinner" aria-hidden="true"></i>
                <span id="pack-busy-title" data-pack-title></span>
              </strong>
              <div class="pack-progress-track" role="progressbar" aria-labelledby="pack-busy-title"></div>
              <span id="pack-settings-details" data-pack-details></span>
              <ul data-pack-checklist aria-label="Media pack results" aria-live="off" tabindex="0"></ul>
              <span data-pack-notice></span>
            </div>
            <dialog class="pack-dialog" aria-labelledby="pack-dialog-title">
              <form novalidate>
                <div class="pack-dialog-fields">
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
                </div>
                <div class="pack-dialog-footer">
                  <div class="pack-dialog-feedback">
                    <p class="pack-dialog-error" role="alert" hidden></p>
                    <div data-pack-progress role="group" aria-labelledby="pack-progress-title" tabindex="-1" hidden>
                      <div class="pack-progress-heading">
                        <i class="pack-spinner" aria-hidden="true"></i>
                        <strong id="pack-progress-title">Exporting media pack...</strong>
                        <span role="timer" data-pack-elapsed></span>
                      </div>
                      <div class="pack-progress-track" role="progressbar" aria-labelledby="pack-progress-title"></div>
                    </div>
                  </div>
                  <div class="backup-actions">
                    <button type="button" class="btn" data-pack-cancel>Cancel</button>
                    <button type="submit" class="btn">Export pack</button>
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
              <span id="settings-station-images-note" class="description">${zt}</span>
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
  `;const s=t.querySelector('select[data-field="theme"]');s.value=e.settings.theme,s.addEventListener("change",()=>te({theme:s.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>te({defaultMode:i.value}));const f=t.querySelector('select[data-field="libraryCardSize"]');f.value=Dt(e.settings.libraryCardSize),f.addEventListener("change",()=>te({libraryCardSize:f.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=e.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>te({hideFavoriteMoveButtons:l.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=Rt(e.settings.tunerCardSize),o.addEventListener("change",()=>te({tunerCardSize:o.value}));const m=t.querySelectorAll("input[data-show-tab]"),p=t.querySelector('[data-act="processor-about"]');function v(a){for(const c of m)c.checked=Ze(c.dataset.showTab,a);p.hidden=!Ze("about",a)}v(e.settings);for(const a of m)a.disabled||a.addEventListener("change",()=>te({tabsShown:{...Ce().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const b=We("settings-change",v),$=t.querySelector('input[data-field="tunerVisualizerBackground"]');let D=null;$&&($.checked=e.settings.tunerVisualizerBackground===!0,$.addEventListener("change",()=>te({tunerVisualizerBackground:$.checked})),D=We("settings-change",a=>{$.checked=a.tunerVisualizerBackground===!0}));const A=t.querySelector('input[data-field="soundMeter"]');A.checked=e.settings.soundMeter!==!1,A.addEventListener("change",()=>te({soundMeter:A.checked}));const W=t.querySelector('select[data-field="bestStreamMode"]');W.value=lt(e.settings),W.addEventListener("change",()=>te({bestStreamMode:lt({bestStreamMode:W.value})}));const g=t.querySelector('[data-field="volumeLevelling"]'),_=t.querySelector('[data-field="levellingPreamp"]'),ae=t.querySelector("[data-levelling-preamp]"),P=t.querySelector("#night-mode"),G=t.querySelector("#night-schedule"),R=t.querySelector("#night-start"),Q=t.querySelector("#night-end");P.addEventListener("change",()=>te(Vt(Ce().settings,P.checked))),G.addEventListener("change",()=>te({loudnessScheduleEnabled:G.checked,loudnessOverrideUntil:0}));for(const[a,c]of[[R,"loudnessScheduleStart"],[Q,"loudnessScheduleEnd"]])a.addEventListener("change",()=>te({[c]:a.value,loudnessOverrideUntil:0}));const z=We("loudness-change",a=>{P.checked=a});function B(a){P.checked=Ut(a).enabled,G.checked=a.loudnessScheduleEnabled,R.value=a.loudnessScheduleStart,Q.value=a.loudnessScheduleEnd,R.disabled=Q.disabled=!G.checked,g.value=At(a),_.value=String(Ot(a)),ae.hidden=g.value==="off"}B(e.settings);const J=We("settings-change",B);g.addEventListener("change",()=>te({volumeLevelling:g.value})),_.addEventListener("change",()=>te({levellingPreamp:Number(_.value)})),sn(t,e.settings);const E=t.querySelector('input[data-field="showTechnicalDetails"]');E.checked=e.settings.showTechnicalDetails===!0,E.addEventListener("change",()=>te({showTechnicalDetails:E.checked}));const O=t.querySelector('input[data-field="showExplicitContent"]');O.checked=e.settings.showExplicitContent===!0,O.addEventListener("change",()=>Bt(O.checked));const h=t.querySelector('input[data-field="recordingEnabled"]');h.checked=e.settings.recordingEnabled!==!1;const q=t.querySelector('select[data-field="recordingQuality"]');q.value=e.settings.recordingQuality,q.disabled=!h.checked,h.addEventListener("change",()=>{q.disabled=!h.checked,te({recordingEnabled:h.checked})}),q.addEventListener("change",()=>te({recordingQuality:q.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>It(a.dataset.source,a.checked));const j=t.querySelector("[data-ffmpeg-destination]"),Z=t.querySelector("[data-ffmpeg-summary]"),K=t.querySelector("[data-ffmpeg-state]"),x=t.querySelector("[data-ffmpeg-detail]"),y=t.querySelector("[data-ffmpeg-progress]"),T=t.querySelector("[data-ffmpeg-progress-bar]"),X=t.querySelector('[data-act="ffmpeg-install"]'),M=t.querySelector('[data-act="ffmpeg-repair"]'),I=t.querySelector('[data-act="ffmpeg-cancel"]'),C=t.querySelector('[data-act="ffmpeg-remove"]'),F=t.querySelector("[data-ffmpeg-destination-note]"),me=t.querySelector("[data-runtime-portable]"),ve=t.querySelector("[data-runtime-downloads]"),d=t.querySelector("[data-runtime-tools]"),L=t.querySelector("[data-runtime-writable]"),N=t.querySelector('[data-act="open-downloads"]'),pe=t.querySelector("#settings-server-port"),Ae=t.querySelector('[data-act="save-server-port"]'),se=t.querySelector("[data-server-port-status]");let we=0,Ie=0,ce=null,ue=!1,be=null,S=!1;const fe=Ga(t,{isDisposed:()=>S,onStatus:a=>be?.setMpvStatus(a)});function Pe(){return j.value}function H(a){const c=Pe()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${it} from ${Ke}?

Download size: ${rt}.
Destination: ${c}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function De(a){if(S)return;window.clearTimeout(we),ce=a;const c=le(a),k=a.cancel_requested===!0,r=k&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);K.textContent!==r&&(K.textContent=r),K.dataset.state=a.state,Z.textContent=k?"Cancelling FFmpeg installation...":c&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",x.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),qt(y,T,c,Math.round((a.progress||0)*100)),Fe(),be?.setFfmpegStatus(a),c&&!ue&&qe()}function Fe(){const a=ce,c=le(a);Be(ue),M.hidden=c||!["error","cancelled"].includes(a?.state),M.disabled=ue||M.hidden,I.hidden=!c,I.disabled=ue||a?.cancel_requested===!0,C.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),C.disabled=ue||c||C.hidden,C.hidden||(j.value=a.source)}function Oe(a){S||(Fe(),le(ce)&&!ue&&qe(),ce?.state!=="ready"&&(K.textContent="Unavailable",K.dataset.state="error"),Z.textContent=a?.message||"FFmpeg status could not be checked.")}async function Ne(a=!1){if(ue&&!a)return;const c=++Ie;window.clearTimeout(we);try{const k=await Ct();!S&&c===Ie&&De(k)}catch(k){!S&&c===Ie&&Oe(k)}}function qe(){window.clearTimeout(we),S||(we=window.setTimeout(Ne,750))}async function he(a){if(!(ue||S)){ue=!0,++Ie,window.clearTimeout(we),Fe();try{const c=await a();S||De(c)}catch(c){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(c?.code)?await Ne(!0):S||Oe(c)}finally{ue=!1,S||(Fe(),le(ce)&&qe())}}}const Be=$t("FFmpeg",X,j,()=>ce,()=>{confirm(H("Install"))&&he(()=>wt(Pe()))});M.addEventListener("click",()=>{M.disabled||M.hidden||confirm(H("Repair"))&&he(()=>ba(Pe()))}),I.addEventListener("click",()=>{le(ce)&&!I.disabled&&he(()=>St())}),C.addEventListener("click",()=>{const a=ce?.source;!C.disabled&&!C.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(j.value=a,he(()=>oa(a)))}),Ae.addEventListener("click",async()=>{const a=Number(pe.value);if(!Number.isInteger(a)||a<1024||a>65535){se.textContent="Enter a whole port number from 1024 through 65535.",se.dataset.state="error",pe.focus();return}Ae.disabled=!0,se.textContent="Saving your profile and local server port…",se.dataset.state="checking";const c=kt();try{await aa();const k=await pa(a),r=Number(k?.next_launch_port);pe.value=Number.isInteger(r)?String(r):String(a),se.textContent=`Saved port ${pe.value}. Restart World Media to use it.`,se.dataset.state="ready"}catch(k){se.textContent=k?.message||"Local server port could not be saved.",se.dataset.state="error"}finally{c(),S||(Ae.disabled=!1)}}),da().then(a=>{if(S)return;me.textContent=a.portable_root,ve.textContent=a.downloads_root,d.textContent=a.tools_root,L.textContent=a.portable_writable?"Portable writable":"Portable read-only",L.dataset.state=a.portable_writable?"ready":"error";const c=Number.isInteger(a.server_port)?a.server_port:null,k=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;k&&(pe.value=String(k)),c&&k?(se.textContent=c===k?`Using local port ${c}.`:`Using local port ${c}; port ${k} is saved for next launch.`,se.dataset.state="ready"):(se.textContent="Local server port unavailable.",se.dataset.state="error"),a.portable_writable?F.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(ce?.state!=="ready"&&!ue&&!le(ce)&&(j.value="LocalAppData"),F.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{S||(me.textContent="Unavailable",ve.textContent="Unavailable",d.textContent="Unavailable",L.textContent="Runtime status unavailable",L.dataset.state="error",F.textContent="Choose a destination; writability is verified before download.",se.textContent="Local server port unavailable.",se.dataset.state="error")}),N.addEventListener("click",async()=>{N.disabled=!0;try{if(await et(),S)return;L.textContent="Downloads folder opened",L.dataset.state="ready"}catch(a){if(S)return;L.textContent=a?.message||"Downloads folder could not be opened",L.dataset.state="error"}finally{S||(N.disabled=!1)}});const _e=Aa(t),$e=ya(t,document);za({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>S}),Kt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Nt()?[...Ce().favorites,...bt()].map(a=>a?.title):null,isDisposed:()=>S}),Ne();const Ve=Xa({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>ke("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>ke("/api/v1/updates/status",{method:"GET"}),startDownload:()=>ke("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>ke("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ge,applyUpdate:()=>ke("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>S});Ve.refresh(),Ja({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:sa,onDone:()=>Te(),isDisposed:()=>S});const ee=t.querySelector("[data-cache-save]"),oe=t.querySelector("[data-cache-refresh]"),xe=t.querySelector("[data-cache-age]"),Le=t.querySelector("[data-cache-size]"),re=t.querySelector("[data-cache-status]"),ge=t.querySelector('[data-act="purge-cache"]'),je=[ee,oe,xe,Le].filter(Boolean);for(const a of je)a.disabled=!0;let de=0;const ne=a=>{const c=Number(a)||0;return c<1024?`${c} B`:c<1048576?`${(c/1024).toFixed(1)} KB`:`${(c/1048576).toFixed(1)} MB`},Ee=(a,c="")=>{if(S||!a)return;const k=a.policy||{};ee&&typeof k.save_caches=="boolean"&&(ee.checked=k.save_caches),oe&&k.catalog_refresh_hours!=null&&(oe.value=String(k.catalog_refresh_hours)),oe&&typeof k.save_caches=="boolean"&&(oe.disabled=!k.save_caches),xe&&k.max_age_days!=null&&(xe.value=String(k.max_age_days)),Le&&k.max_size_mb!=null&&(Le.value=String(k.max_size_mb));const r=`${ne(a.total_bytes)} cached (App & artwork: ${ne(a.app_cache_bytes)} · Browser: ${ne(a.browser_cache_bytes)}).`;re&&(re.textContent=c?`${c} ${r}`:r),be.syncSaveCachesState()},ze=async()=>{const a=++de;try{const c=await ke("/api/v1/cache/status");if(S||a!==de)return;for(const k of je)k.disabled=!1;Ee(c)}catch{!S&&a===de&&re&&(re.textContent="Cache status unavailable.")}},Re=async()=>{const a=++de;try{const c=await ke("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!ee?.checked,catalog_refresh_hours:Number(oe?.value??6),max_age_days:Number(xe?.value||0),max_size_mb:Number(Le?.value||0)}});if(S||a!==de)return;ee?.checked||st();const k=c?.removed_files>0?`Pruned ${c.removed_files} files (${ne(c.freed_bytes)}).`:"Policy saved.";Ee(c?.stats,k),be.refresh()}catch{!S&&a===de&&re&&(re.textContent="Could not update cache settings.")}};ee?.addEventListener("change",Re),oe?.addEventListener("change",Re),xe?.addEventListener("change",Re),Le?.addEventListener("change",Re),ge?.addEventListener("click",async()=>{if(!ge||ge.disabled)return;const a=++de;ge.disabled=!0,re&&(re.textContent="Purging disposable cache...");try{const c=await ke("/api/v1/cache/purge",{method:"POST",body:{}});if(S||a!==de)return;st(),be.refresh(),Ee(c?.stats,`Purged ${c?.removed_files||0} files (${ne(c?.freed_bytes||0)}).`)}catch{!S&&a===de&&re&&(re.textContent="Could not purge disposable cache.")}finally{S||(ge.disabled=!1)}}),be=Qa({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>fe.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>ee?!!ee.checked:!0,getDestination:()=>Pe(),onFfmpegStatus:()=>{S||Ne()},onFinished:()=>{S||ze()},isDisposed:()=>S}),ce&&be.setFfmpegStatus(ce),ze(),be.refresh();const He=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),Te();return}if(a.key!=="Tab")return;const c=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(u=>u.getClientRects().length>0);if(!c.length)return;const k=c[0],r=c[c.length-1];a.shiftKey&&document.activeElement===k?(a.preventDefault(),r.focus()):!a.shiftKey&&document.activeElement===r&&(a.preventDefault(),k.focus())};function Te(){if(S)return;S=!0,_e(),$e(),Ve.destroy(),be.destroy(),window.clearTimeout(we),fe.destroy(),D?.(),b(),J(),z();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",He),n?.focus&&n.focus()}t.querySelector('[data-act="close"]').addEventListener("click",Te);let Me=!1;return t.addEventListener("pointerdown",a=>{Me=a.target!==t}),t.addEventListener("mousedown",a=>{Me=a.target!==t}),t.addEventListener("click",a=>{const c=Me;Me=!1,a.target===t&&!c&&Te()}),document.addEventListener("keydown",He),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Ya="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",ht="Could not check for updates right now. Try again later.",mt='Enable "Save caches on disk" above before preparing your library.',bn=750;function gt(e){if(!e||typeof e!="object")return"";const n=e.phase||"idle";if(n==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),s=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),f=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),m=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&m>0)return s>1?`Reading tags (${o.toLocaleString("en-US")} / ${m.toLocaleString("en-US")} files across ${s.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${m.toLocaleString("en-US")} files)...`;const p=i===1?"item":"items";if(s>1){if(f&&t<s){const b=t+1;return i>0?`Scanning folder ${b.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${f}) - ${i.toLocaleString("en-US")} ${p} found...`:`Scanning folder ${b.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${f})...`}const v=Math.min(t,s);return i>0?`Scanning local folders (${v.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${p})...`:`Scanning local folders (${v.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders)...`}if(s===1){if(f)return i>0?`Scanning local folders (${f}, ${i.toLocaleString("en-US")} ${p} found)...`:`Scanning local folders (${f})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${p} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${p} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(n==="artwork"){const t=Number(e.art_total||0),s=Number(e.art_done||0);return t>0?`Caching artwork (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(n==="waveforms"){const t=Number(e.waveforms_total||0),s=Number(e.waveforms_done||0);return t>0?`Building waveforms (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(n==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),s=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),f=t===1?"thumbnail":"thumbnails",l=s===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${f} and ${s.toLocaleString("en-US")} ${l}`;if(i>0&&(o+=` (${i.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return n==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":n==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":n==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function Ue(e,n){if(!e)return;const t=!!n;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function Qa({startButton:e,cancelButton:n,progress:t,statusEl:s,metaEl:i=null,ffmpegBadge:f=null,ffmpegCheckEl:l=null,ffmpegLabelEl:o=null,mpvBadge:m=null,mpvCheckEl:p=null,mpvLabelEl:v=null,onMpvChange:b=null,doneScanBadge:$=null,doneArtworkBadge:D=null,doneWaveformsBadge:A=null,scanCheckEl:W=null,artworkCheckEl:g=null,waveformsCheckEl:_=null,stepEl:ae=null,isSaveCachesEnabled:P=()=>!0,getDestination:G=()=>"portable",getFfmpegStatus:R=Ct,startFfmpegInstall:Q=wt,cancelFfmpegInstall:z=St,getPrecacheStatus:B=Ca,startPrecache:J=wa,cancelPrecache:E=Sa,onFfmpegStatus:O=null,onFinished:h=null,pollMs:q=750,ffmpegPollMs:j=750,setTimer:Z=(y,T)=>typeof window<"u"?window.setTimeout(y,T):setTimeout(y,T),clearTimer:K=y=>typeof window<"u"?window.clearTimeout(y):clearTimeout(y),isDisposed:x=()=>!1}={}){if(!e||!s)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let y=!1,T=!1,X=!1,M=!1,I=!1,C=0,F=null,me=null,ve=null,d=null,L=null;const N=l||f?.querySelector?.("[data-precache-ffmpeg-check]")||null,pe=o||f?.querySelector?.("[data-precache-ffmpeg-label]")||null,Ae=$||i?.querySelector?.("[data-precache-done-scan]")||null,se=D||i?.querySelector?.("[data-precache-done-artwork]")||null,we=A||i?.querySelector?.("[data-precache-done-waveforms]")||null,Ie=W||Ae?.querySelector?.("[data-precache-scan-check]")||null,ce=g||se?.querySelector?.("[data-precache-artwork-check]")||null,ue=_||we?.querySelector?.("[data-precache-waveforms-check]")||null,be=e.textContent||"Prepare library";let S=null,fe,Pe=!1;const H=()=>y||x();function De(){i&&Ue(i,!1)}function Fe(r){if(!r||typeof r!="object")return!1;const u=Number(r.art_total||0),w=Number(r.waveforms_total||0),V=Number(r.scan_folders_total||0),U=typeof r.message=="string"?r.message:"";return u===0&&w===0&&V===0&&/no saved local folders/i.test(U)}function Oe(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(Fe(r))return{scan:!1,artwork:!1,waveforms:!1};const u=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(w=>typeof r[w]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(u==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(u==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(u==="done"){const w=Number(r.waveforms_total||0),V=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(V)||w>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function Ne(r,u){return u?"active":r?"ready":"pending"}function qe(r,u,w,V){if(!r)return;const U=Ne(w,V);r.dataset.state=U,Ue(r,!1),u&&Ue(u,U!=="ready")}function he(r){if(H())return;if(r&&typeof r=="object"){!M&&typeof r.ffmpeg_ready=="boolean"&&!me&&(r.ffmpeg_ready?ee({state:"ready"}):$e("missing"));const U=S;if(S=r,typeof r.mpv_ready=="boolean"){const Se=r.running&&r.phase==="mpv";r.mpv_ready?Pe||_e({state:"ready"},!1):fe!=="ready"&&(Se?_e({state:"installing",progress:r.mpv_progress,cancel_requested:I},!1):U?.phase==="mpv"&&r.phase==="cancelled"?_e({state:"cancelled"},!1):r.mpv_error&&fe!=="cancelled"?_e({state:"error"},!1):fe||_e({state:"missing"},!1)),(U?.phase!==r.phase&&(Se||U?.phase==="mpv")||U?.mpv_ready===!1&&r.mpv_ready)&&b?.()}}const u=r&&typeof r=="object"?r:S,w=Oe(u),V=u&&typeof u=="object"&&u.phase||"";qe(Ae,Ie,w.scan,V==="scanning"),qe(se,ce,w.artwork,V==="artwork"),qe(we,ue,w.waveforms,V==="waveforms"),De(),Be(u)}function Be(r){if(H()||!e)return;const u=Oe(r);!(r&&r.running)&&u.scan&&(!u.artwork||!u.waveforms||fe&&fe!=="ready")?e.textContent="Resume":e.textContent=be}function _e(r,u=!0){H()||!r||(u&&(Pe=!0),fe=r.state,Ve("MPV",m,p,v,fe==="installing"&&r.cancel_requested?"cancelling":fe,r.progress),Be(S))}function $e(r,u){Ve("FFmpeg",f,N,pe,r,u)}function Ve(r,u,w,V,U,Se=0){if(H()||!u)return;let Y="pending",ye=r,tt=!1;if(U==="ready")Y="ready",ye=r,tt=!0;else if(U==="installing"){const at=Math.round((Number(Se)||0)*100);Y="active",ye=at>0?`Installing ${r} (${at}%)...`:`Installing ${r}...`}else U==="cancelling"?(Y="active",ye="Cancelling "+r+" installation..."):U==="checking"?(Y="active",ye=`Checking ${r}...`):U==="cancelled"?ye=r+" installation cancelled":U==="error"&&(Y="error",ye=`${r} install failed`);u.dataset.state=Y,Ue(u,!1),Ue(w,!tt),V?V.textContent=ye:u.textContent=ye,De()}function ee(r){H()||!r||typeof r!="object"||(me=r.state,$e(r.state==="installing"&&r.cancel_requested?"cancelling":r.state||"missing",r.progress))}function oe(){ve!==null&&(K(ve),ve=null)}function xe(){if(d!==null&&(K(d),d=null),L){const r=L;L=null,r()}}function Le(r){return new Promise(u=>{L=u,d=Z(()=>{d=null,L=null,u()},r)})}function re(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function ge(r,u){if(!t)return;t.hidden=!1;const w=Math.max(1,Number(u)||1),V=Math.max(0,Math.min(Number(r)||0,w));t.max=w,t.value=V,t.setAttribute("value",String(V))}function je(){t&&(t.hidden=!0)}function de(){if(H()||T)return;const r=!!P();e.disabled=!r,r?s.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(s.textContent="",delete s.dataset.state):(s.textContent=mt,delete s.dataset.state)}function ne(r){H()||(r?(e.disabled=!0,n&&(n.hidden=!1,n.disabled=I)):(I=!1,e.disabled=!P(),n&&(n.hidden=!0,n.disabled=!1),je()))}function Ee(r){if(H()||!r)return;const u=!!r.running;T=u,he(r),s.textContent=gt(fe==="ready"?{...r,mpv_ready:!0}:r),r.phase==="error"?s.dataset.state="error":delete s.dataset.state,u?(ne(!0),r.phase==="mpv"&&r.mpv_progress>0?ge(Math.round(r.mpv_progress*100),100):r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?ge(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?ge(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?ge(r.done,r.total):re():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?ge(r.done,r.total):re(),ze()):(oe(),ne(!1),!P()&&r.phase==="idle"&&de(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&h?.(r))}function ze(){oe(),!H()&&(ve=Z(()=>{ve=null,Re()},q))}async function Re(){if(H())return;const r=C;try{const u=await B();if(H()||r!==C)return;Ee(u)}catch(u){if(H()||r!==C)return;T=!1,oe(),he(null),ne(!1),s.textContent=u?.message||"Could not read library preparation status.",s.dataset.state="error"}}async function He(){if(H()||(de(),T))return;const r=++C;try{const u=await B();if(H()||r!==C||!u)return;u.running?Ee(u):(he(u),s.textContent=gt(fe==="ready"?{...u,mpv_ready:!0}:u),u.phase==="error"?s.dataset.state="error":delete s.dataset.state,de())}catch{}}async function Te(){if(T||H())return;if(!P()){e.disabled=!0,s.textContent=mt,s.dataset.state="error";return}const r=++C,u=()=>H()||r!==C;T=!0,I=!1,M=!1,oe(),ne(!0),re(),delete s.dataset.state,he(null),me!=="ready"&&$e("checking"),s.textContent="Checking FFmpeg...";try{X=!0;let w=await R();if(u())return;if(X=!1,w&&(ee(w),O?.(w)),I){T=!1,ne(!1),s.textContent="Library preparation cancelled.";return}if(w?.state!=="ready"){if(M=!0,w?.state!=="installing"){if(s.textContent="Installing FFmpeg...",$e("installing",0),F=Q(G()).catch(U=>{if(U?.code==="INSTALL_ACTIVE")return R();throw U}),w=await F,F=null,u())return;w&&(ee(w),O?.(w))}for(;!H()&&!I&&w?.state==="installing";){const U=Math.round((Number(w.progress)||0)*100);if(ee(w),U>0?(ge(U,100),s.textContent=`Installing FFmpeg (${U}%)...`):(re(),s.textContent="Installing FFmpeg..."),await Le(j),H()||I)break;if(w=await R(),u())return;w&&(ee(w),O?.(w))}if(u())return;if(M=!1,I||w?.state==="cancelled"){T=!1,ne(!1),s.textContent="Library preparation cancelled.";return}if(w?.state!=="ready"){T=!1,ne(!1),ee({state:"error"}),s.textContent=w?.error?.message||w?.actionable_reason||"FFmpeg installation failed.",s.dataset.state="error";return}}if(I){T=!1,ne(!1),s.textContent="Library preparation cancelled.";return}re(),s.textContent="Preparing library...",F=J();const V=await F;if(F=null,u())return;Ee(V)}catch(w){if(u())return;F=null,(X||M)&&me!=="ready"&&ee({state:"error"}),X=!1,M=!1,T=!1,oe(),he(null),ne(!1),s.textContent=w?.message||"Library preparation could not start.",s.dataset.state="error"}}async function Me(){if(!T||H()||I)return;const r=++C;I=!0,oe(),xe(),n&&(n.disabled=!0),s.textContent="Cancelling...";try{if(X){X=!1,T=!1,$e(me||"pending"),ne(!1),s.textContent="Library preparation cancelled.";return}const u=M,w=F?await F:null,V=()=>H()||r!==C;if(r!==C)return;if(u){let Y=w;if(Y?.state!=="ready"||le(Y))try{Y=await z()}catch(ye){if(ye?.code!=="NO_ACTIVE_INSTALL")throw ye;Y=null}if(V())return;for((!Y||le(Y)&&!Y.cancel_requested)&&(Y=await R());!V()&&Y&&(ee(Y),O?.(Y),!!le(Y));){if(await Le(j),V())return;Y=await R()}if(!Y&&!V())throw new Error("Could not read FFmpeg installation status.");if(V())return;T=!1,he(null),ne(!1),s.textContent="Library preparation cancelled.";return}const U=await E();if(V())return;U?.running?ze():Ee(U||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const Se=await Promise.allSettled([R(),b?.()]);!V()&&Se[0].status==="fulfilled"&&Se[0].value&&(ee(Se[0].value),O?.(Se[0].value))}catch(u){if(H()||r!==C)return;T=!1,he(null),ne(!1),s.textContent=u?.message||"Could not cancel library preparation.",s.dataset.state="error"}finally{r===C&&(F=null,M=!1)}}function a(){y=!0,e.removeEventListener?.("click",c),n?.removeEventListener?.("click",k),oe(),xe()}Ue(ae,!0),he(null);function c(){Te()}function k(){Me()}return e.addEventListener("click",c),n?.addEventListener("click",k),{start:Te,cancel:Me,refresh:He,syncSaveCachesState:de,setFfmpegStatus:ee,setMpvStatus:_e,destroy:a}}function Za(e,n){const t=(Number(e)||0)/1048576,s=(Number(n)||0)/1048576;return s>0?`${t.toFixed(1)} / ${s.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Xa({button:e,status:n,link:t,installButton:s=null,cancelButton:i=null,progress:f=null,check:l,getStatus:o=null,startDownload:m=null,cancelDownload:p=null,flushProfile:v=null,applyUpdate:b=null,pollMs:$=400,setTimer:D=(g,_)=>typeof window<"u"?window.setTimeout(g,_):setTimeout(g,_),clearTimer:A=g=>typeof window<"u"?window.clearTimeout(g):clearTimeout(g),isDisposed:W=()=>!1}){if(!e||!n)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const g=e.textContent;let _=!1,ae=!1,P=!1,G=!1,R=null,Q=null,z="",B=!1,J="download";const E=()=>_||W();function O(){Q!==null&&(A(Q),Q=null)}function h(){f&&(f.hidden=!0)}function q(){f&&(f.hidden=!1,f.max=1,f.removeAttribute("value"))}function j(d,L){if(!f)return;const N=Number(L)||0;if(N<=0){q();return}const pe=Math.max(0,Math.min(Number(d)||0,N));f.hidden=!1,f.max=N,f.value=pe,f.setAttribute("value",String(pe))}function Z(d){!s||!d||(J="download",s.textContent=`Update to v${d}`,s.hidden=!1,s.disabled=!1)}function K(d){!s||!d||(J="apply",s.textContent=`Restart & install v${d}`,s.hidden=!1,s.disabled=!1)}function x(){O(),!(E()||typeof o!="function")&&(Q=D(()=>{Q=null,T()},$))}function y(d){if(E()||!d||typeof d!="object")return;const L=String(d.phase||"idle"),N=String(d.version||z||"");if(N&&(z=N),d.running||L==="checking"||L==="downloading"||L==="verifying"||L==="extracting"){P=!0,e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete n.dataset.state,L==="downloading"?(n.textContent=`${N?`Downloading v${N}`:"Downloading update"} (${Za(d.downloaded_bytes,d.total_bytes)})...`,Number(d.total_bytes)>0?j(d.downloaded_bytes,d.total_bytes):q()):L==="verifying"?(n.textContent="Verifying SHA-256 checksum...",q()):L==="extracting"?(n.textContent=N?`Extracting v${N}...`:"Extracting update...",q()):(n.textContent=d.message||"Checking release metadata...",q()),x();return}if(P=!1,O(),h(),i&&(i.hidden=!0,i.disabled=!1),L==="ready"||d.ready){e.disabled=!1,n.textContent=`${N?`v${N}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,n.dataset.state="ok",K(N||"latest");return}if(L==="applying"){G=!0,e.disabled=!0,s&&(s.disabled=!0),i&&(i.disabled=!0),delete n.dataset.state,n.textContent=N?`Restarting to install v${N}...`:"Restarting to install update...";return}if(L==="cancelled"){e.disabled=!1,delete n.dataset.state,n.textContent=d.message||"Update download cancelled.",z&&B&&Z(z);return}L==="error"&&(e.disabled=!1,n.textContent=d.error||d.message||"Automatic update failed.",n.dataset.state="error",z&&B&&Z(z))}async function T(){if(!(E()||typeof o!="function"))try{const d=await o();if(E())return;y(d)}catch(d){if(E())return;P=!1,O(),h(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=d?.message||"Could not read update status.",n.dataset.state="error"}}async function X(){if(!(E()||typeof o!="function"))try{const d=await o();if(E()||!d)return;(d.running||d.ready||d.phase==="ready"||d.phase==="applying")&&y(d)}catch{}}async function M(){if(!(E()||ae||P||G||typeof m!="function")){P=!0,O(),e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),q(),delete n.dataset.state,n.textContent=z?`Starting download for v${z}...`:"Starting update download...";try{const d=await m();if(E())return;y(d)}catch(d){if(E())return;P=!1,O(),h(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=d?.message||"Could not start the update download.",n.dataset.state="error",z&&B&&Z(z)}}}async function I(){if(!(E()||!P||G||typeof p!="function")){O(),i&&(i.disabled=!0),n.textContent="Cancelling update...";try{const d=await p();if(E())return;y(d||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(d){if(E())return;P=!1,h(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=d?.message||"Could not cancel the update download.",n.dataset.state="error"}}}async function C(){if(E()||G||typeof b!="function")return;G=!0,O(),e.disabled=!0,s&&(s.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),h(),delete n.dataset.state;const d=z;n.textContent=d?`Restarting to install v${d}...`:"Restarting to install update...";try{typeof v=="function"&&await Promise.resolve().then(()=>v()).catch(()=>{});const L=await b();if(E())return;L&&y({...L,phase:"applying"})}catch(L){if(E())return;G=!1,e.disabled=!1,s&&(s.disabled=!1),n.textContent=L?.message||"Could not install the update.",n.dataset.state="error"}}function F(){O(),R?.abort(),R=null}function me(){_=!0,F()}async function ve(){if(!(ae||P||G||E())){ae=!0,R=new AbortController,e.disabled=!0,e.textContent="Checking...",n.textContent="Checking GitHub for the latest release...",delete n.dataset.state,t&&(t.hidden=!0),s&&(s.hidden=!0),i&&(i.hidden=!0),h();try{const d=await l({signal:R.signal});if(E()||R?.signal.aborted)return;const L=d?.current_version||Pt,N=d?.latest_version||"";if(d?.update_available&&N){z=N,B=d.can_self_update===!0;const pe=`Update available: v${N} (you have v${L}).`;n.textContent=!B&&d.update_disabled_reason?`${pe} ${d.update_disabled_reason}`:pe,n.dataset.state="ok",t&&(t.href=typeof d.release_url=="string"&&d.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?d.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),s&&(B?Z(N):s.hidden=!0)}else N?(z="",B=!1,n.textContent=`You are up to date (v${L}).`,n.dataset.state="ok",s&&(s.hidden=!0)):(z="",B=!1,n.textContent=ht,n.dataset.state="error")}catch{if(E()||R?.signal.aborted)return;n.textContent=ht,n.dataset.state="error"}finally{ae=!1,R=null,E()||(!P&&!G&&(e.disabled=!1),e.textContent=g)}}}return e.addEventListener("click",()=>{ve()}),s?.addEventListener("click",()=>{J==="apply"?C():M()}),i?.addEventListener("click",()=>{I()}),{run:ve,refresh:X,download:M,cancelDownload:I,apply:C,cancel:F,destroy:me}}function Ja({button:e,status:n,confirmClear:t,clear:s,onDone:i,isDisposed:f=()=>!1}){const l=e.textContent;let o=!1;async function m(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",n.hidden=!0,n.textContent="";try{await s(),f()||i()}catch{if(f())return;n.textContent=Ya,n.dataset.state="error",n.hidden=!1}finally{o=!1,f()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{m()}),{run:m}}var en="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",tn="The limit is from 2% to 80%.",an=5e3,nn=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function sn(e,n,{save:t=te,openAbout:s=rn,setTimer:i=(l,o)=>setTimeout(l,o),clearTimer:f=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),m=e.querySelector("[data-processor-limit-hint]"),p=e.querySelector("[data-processor-limit-hints]"),v=e.querySelector("[data-processor-limit-note]");let b=null;const $=()=>{b!==null&&f(b),b=null,p?.classList?.remove("is-noting"),v&&(v.textContent="")},D=()=>{v&&(b!==null&&f(b),p?.classList?.add("is-noting"),v.textContent=tn,b=i(()=>{b=null,$()},an))};if(!l||!o)return;let A={processorUse:ut(n?.processorUse),processorLimit:pt(n?.processorLimit)};const W=()=>{const g=xa(A);l.value=g.level,o.value=String(g.limit),o.disabled=!g.readsUse,m&&(m.textContent=nn[g.level])};W(),l.addEventListener("change",()=>{A={processorUse:ut(l.value),processorLimit:null},$(),t(A),W()}),o.addEventListener("change",()=>{const g=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(g)&&(g<2||g>80)?D():$(),A={...A,processorLimit:pt(o.value)},t({processorLimit:A.processorLimit}),W()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",g=>{g.preventDefault(),s(e)})}function rn(e){Ze("about",Ce().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),on())}function vt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function on(){const e=document.getElementById("about-processor-use");if(e){vt(e);return}const n=document.getElementById("view-host");if(!n||typeof MutationObserver!="function")return;let t=0;const s=new MutationObserver(()=>{const f=document.getElementById("about-processor-use");f&&(i(),vt(f))});function i(){s.disconnect(),clearTimeout(t)}s.observe(n,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function yn(){const e=document.getElementById("modal-host")||document.body,n=e.querySelector?.("[data-settings-modal]");if(n){n.querySelector?.('[data-act="close"]')?.focus();return}const t=Ka();e.appendChild(t),t._activate?.()}export{Ya as CLEAR_CACHE_FAILED,Ha as MPV_DESKTOP_NOTE,ja as MPV_LOCAL_VIDEO_HINT,mt as PRECACHE_CACHE_DISABLED_NOTE,bn as PRECACHE_POLL_MS,nn as PROCESSOR_LIMIT_HINTS,an as PROCESSOR_LIMIT_NOTE_MS,tn as PROCESSOR_LIMIT_RANGE_TEXT,en as PROCESSOR_USE_HINT,ht as UPDATE_CHECK_FAILED,Ja as bindClearCache,Qa as bindLibraryPrecache,Ga as bindMpvSection,sn as bindProcessorUse,$t as bindToolInstall,Xa as bindUpdateCheck,gt as formatPrecacheStatus,Wa as mpvSettingsSectionHtml,rn as openProcessorAbout,yn as openSettings};
