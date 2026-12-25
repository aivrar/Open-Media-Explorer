import{Di as Tt,G as $t,Gt as Ze,Jt as At,Mr as Ft,O as It,Qi as Nt,Ri as bt,Tr as Rt,Us as Ut,W as Dt,Wi as Je,Ws as Vt,Wt as Ot,Xt as zt,Yt as Bt,_a as Ge,b as jt,ba as yt,bi as Wt,d as Ht,da as Gt,fi as Kt,g as Se,ii as Yt,jr as Qt,li as kt,n as Zt,ni as Xt,o as Jt,on as ea,p as ta,q as He,r as aa,s as na,t as sa,va as ra,ya as ia,z as te}from"./state-BZRXMgtH.js";import{Ft as oa,I as nt,Mt as la,Nt as ca,Pt as da,Wn as pa,_ as ua,b as wt,d as st,f as Ke,g as fa,h as St,i as ha,in as ma,jt as ga,m as Ct,p as rt,qt as va,v as ba,x as et,y as ya}from"./index-CZEIqFrr.js";import{n as it}from"./sources-BiPJUV4I.js";import{t as ka}from"./shader-packs-panel-Ce85y9rX.js";import{r as be}from"./capture-client-DGJM5_jQ.js";import{t as wa}from"./item-model-CIm2N40l.js";import{Cn as Sa,en as Ca,sn as _a}from"./visualizer-settings-IKChv7at.js";import{b as ot,d as xa,n as lt,u as La,x as Ea,y as ct}from"./tuner-background-BVFn9568.js";import{C as dt,b as pt,y as ut}from"./stream-quality-BCS7UeAR.js";async function _t(e,{ensurePlaylists:s=!1}={}){return s&&await Je(e),!Se().favorites.length&&!bt().length?{}:(Wt().loaded||await kt({request:e}),Kt())}async function Pa(e,s=be){const t=e.include_images!==!1&&await _t(s,{ensurePlaylists:e.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function qa(e){const s=e.needs_url===!0,t=s?"":new URL(e.stream_url).pathname.toLowerCase(),r=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:s?"":wa(t,r?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...s&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function ft(e){if(!e.ok)throw new Error(e.error);return e}function Ma(e,s){const t=new Set(Se().favorites.map(u=>u.id)),r=[],o=[],f=[];for(const u of e.favorites){const w=u.destination_id;if(!w)throw new Error("The pack is missing a destination favorite ID.");t.has(w)||(r.push(qa({...u,id:w})),t.add(w)),o.push([w,u.categories]),f.push([w,e.favorite_names?.[u.id]||u.custom_name])}const l=Jt(r,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=l.added,s.placeholders=r.filter(u=>u.needsUrl).length,s.favorites_skipped=e.favorites.length-l.added;const i=new Set(e.categories);for(const[,u]of o)for(const w of u)i.add(w);const h=ft(ma(i,o));s.categories=h.added,s.categories_skipped=h.skipped,s.names_skipped=ft(va(f)).skipped}async function Ta(e,s=be){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!ta())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,r]=await Promise.all([ha(e),_t(s)]),{names:o}=Tt(),f=Se().favorites.filter(u=>!jt(u)).map(u=>({id:u.id,title:u.title,stream_url:u.stream_url||u.streamUrl,effective_main:Gt(u).main,custom_name:o.get(u.id)||u.custom_name||""}));let l,i;const h=[];try{l=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:f,picture_keys:r,favorite_room:Math.max(0,sa-f.length)}}),i={...l.summary,favorites:0,placeholders:0,categories:0},Ma(l,i)}catch(u){h.push(u?.message||"Media pack import failed.")}finally{const[u,w]=await Promise.allSettled([Je(s,{refresh:!0}),kt({request:s,afterCurrent:!0})]);u.status==="rejected"&&h.push("Could not refresh playlists."),w.status==="rejected"?h.push("Could not refresh station images."):w.value?.problem&&h.push("Could not refresh station images: "+w.value.problem),i&&ia()}if(h.length){const u=i?Lt({...l,summary:i}).replace(/\.?$/,". "):"";throw new Error(u+h.join(" "))}return{...l,placeholders:i.placeholders,summary:i}}var ce=(e,s,t=s+"s")=>e+" "+(e===1?s:t);function xt(e,s=!1){if(!e)return"";const t=[[e.playlists,"playlist"],[e.favorites,"favorite"],[e.categories,"category","categories"],[e.images,"image"]].filter(([r])=>r>0).map(r=>ce(...r));return t.length?(s?" Added ":" Included ")+t.join(", ")+".":s?" No new items were added.":" No items were included."}function Lt({name:e,summary:s}){return'Imported "'+e+'".'+xt(s,!0)}function $a(e,s){return s?"Private transfer only. Do not share this pack.":e.token_streams?'For a backup on your own devices, select "Include stream links with access tokens".':""}function Aa(e,s,t){const{summary:r={},playlist_results:o=[]}=s,f=[];function l(S,E){const R=document.createElement("li");R.className="is-"+S,R.textContent=E,f.push(R)}const i=r.placeholders??s.placeholders??0,h=r.favorites-i;if(h>0&&l("ok",ce(h,"favorite")+" ready to play"),i){const S=(s.placeholder_names||[]).slice(0,3),E=i-S.length,R=S.length?" - "+S.join(", ")+(E>0?" and "+E+" more":""):"";l("warn",ce(i,"favorite needs a stream URL","favorites need stream URLs")+R)}const u=t?" added":" included";r.categories&&l("ok",ce(r.categories,"category","categories")+u),r.images&&l("ok",ce(r.images,"station image")+u),s.local_favorites&&l("skipped",ce(s.local_favorites,"local file favorite")+" skipped (on this computer only)"),s.skipped_unsupported_favorites&&l("skipped",ce(s.skipped_unsupported_favorites,"favorite")+" skipped (unsupported links)");const w=(s.skipped_images||0)+(s.withheld_images||0);w&&l("skipped",ce(w,"image")+" skipped"),s.omitted_logos&&l("skipped",ce(s.omitted_logos,"station logo")+" skipped"),r.categories_skipped&&l("skipped",ce(r.categories_skipped,"category","categories")+" skipped (limit reached)"),r.names_skipped&&l("skipped",ce(r.names_skipped,"favorite name")+" skipped (limit reached)"),r.favorites_skipped&&l("skipped",ce(r.favorites_skipped,"favorite")+" skipped (already saved)"),o.length||(r.playlists&&l("ok",ce(r.playlists,"playlist")+u),r.playlists_skipped&&l("skipped",ce(r.playlists_skipped,"playlist")+" skipped (already saved)"));for(const{name:S,status:E,added:R,skipped:q,duplicate:B}of o){const v=S+" - ";E==="added"?l("ok",v+ce(R,"channel")+u):E==="partial"?l("warn",v+R+u+", "+q+" skipped (private or unsupported links)"):B?l("skipped",v+"skipped (already saved)"):l("skipped",v+(q?ce(q,"channel")+" skipped (private or unsupported links)":"skipped (no matching channels)"))}e.replaceChildren(...f),e.scrollTop=0}function Fa(e,{list:s=Je,flush:t=Ge,create:r=Pa,importFile:o=Ta,openFolder:f=et}={}){const l=e.querySelector("[data-media-packs]"),i=l.querySelector("dialog"),h=i.querySelector("form"),u=l.querySelector('[role="status"]'),w=u.querySelector("[data-pack-title]"),S=u.querySelector("[data-pack-details]"),E=u.querySelector("[data-pack-checklist]"),R=u.querySelector("[data-pack-notice]"),q=l.querySelector("[data-pack-folder]"),B=l.querySelector('input[type="file"]'),v=l.querySelector("[data-pack-export]"),x=l.querySelector("[data-pack-import]"),Z=h.querySelector(".pack-dialog-error"),M=h.querySelector(".pack-dialog-fields"),j=h.querySelector("[data-pack-progress]"),T=j.querySelector("[data-pack-elapsed]"),X=h.querySelector('[type="submit"]'),$=i.querySelector("[data-pack-cancel]");let A=!1,W=!1,P=!1,U=null,m,_;function H(){U!==null&&clearInterval(U),U=null,j.hidden=!0,T.textContent=""}function K(){delete u.dataset.state,w.textContent=S.textContent=R.textContent="",E.replaceChildren()}function J(){u.dataset.state==="busy"&&K()}function ne(){i.isConnected&&l.isConnected||(H(),J(),i.open&&i.close())}function Y(){const g=performance.now();j.hidden=!1,T.textContent="(0s)",U=setInterval(()=>{if(!i.isConnected||!l.isConnected)return ne();if(!i.open)return H();T.textContent="("+Math.floor((performance.now()-g)/1e3)+"s)"},1e3),typeof MutationObserver=="function"&&i.ownerDocument&&(m=new MutationObserver(ne),m.observe(i.ownerDocument,{childList:!0,subtree:!0})),j.focus({preventScroll:!0})}function D(){P=!1,H(),m?.disconnect(),m=void 0}function re(g,L,ee="",c="",y,C=!1){W||!l.isConnected||(u.dataset.state=g,w.textContent=L,S.textContent=ee,R.textContent=c,y?Aa(E,y,C):E.replaceChildren(),!i.open&&(g==="success"||g==="error")&&u.scrollIntoView?.({block:"nearest"}))}function ae(){_?.removeAttribute("aria-invalid"),_?.removeAttribute("aria-describedby"),_=void 0,Z.textContent=""}function F(g,L){if(!W){if(!i.open||!i.isConnected)return re("error","Media Pack error",g);ae(),Z.textContent=g,L?(_=L,L.setAttribute("aria-invalid","true"),L.setAttribute("aria-describedby",Z.id),L.focus()):Z.scrollIntoView?.({block:"nearest"})}}async function z(g){if(A||W)return;A=!0;const L=v.disabled,ee=x.disabled;v.disabled=x.disabled=!0,q.hidden=!0,K(),ae();try{await g()}catch(c){F(c?.message||"Media pack operation failed.")}finally{v.disabled=L,x.disabled=ee,A=!1,J(),!W&&l.isConnected&&l.ownerDocument?.activeElement===u&&(q.hidden?v:q).focus({preventScroll:!0})}}return v.addEventListener("click",()=>!i.open&&z(async()=>{re("busy","Loading playlists...");const g=await s();if(W||!l.isConnected||!i.isConnected)return;const L=h.querySelector("[data-pack-playlists]"),ee=new Map([...L.querySelectorAll("input")].map(y=>[y.value,y])),c=[];L.parentElement.hidden=!g.length;for(const y of g){const C=document.createElement("label"),V=document.createElement("input");V.type="checkbox",V.name="playlist",V.value=y.id;const se=ee.get(y.id);V.checked=se?.checked??!0,V.disabled=se?.disabled??!1,C.append(V,document.createTextNode(y.name)),c.push(C)}L.replaceChildren(...c),h.elements.packName.value.trim()||(h.elements.packName.value=g.length===1&&g[0].name?.trim()||"My Media Pack"),J(),i.showModal(),h.elements.packName.focus()})),i.addEventListener("close",()=>{i.open||W||!l.isConnected||!i.isConnected||(H(),ae(),P?(re("busy","Exporting media pack..."),u.focus({preventScroll:!0})):A||(q.hidden?v:q).focus({preventScroll:!0}))}),i.addEventListener("cancel",g=>{X.disabled&&g.preventDefault()}),$.addEventListener("click",()=>{$.disabled||i.close()}),h.addEventListener("input",({target:g})=>{_&&g.name===_.name&&ae()}),h.addEventListener("submit",g=>{if(g.preventDefault(),A||W||X.disabled||!i.open)return;const L=new FormData(h),ee=String(L.get("packName")||"").trim();if(!ee)return F("Enter a pack name.",h.elements.packName);const c=L.getAll("type");if(!c.length)return F("Choose at least one media type.",h.querySelector('[name="type"]'));z(async()=>{const y=Array.from(h.elements).filter(V=>!V.disabled),C=L.has("include_tokens");try{M.setAttribute("aria-busy","true");for(const Ce of y)Ce.disabled=!0;P=!0,Y();const V=await t();if(!V?.saved)throw new Error(V?.error?.message||"Could not save your latest profile before exporting.");const se=await r({name:ee,description:L.get("description"),media_types:c,include_tokens:C,playlist_ids:L.getAll("playlist"),include_favorites:L.has("favorites"),include_images:L.has("images")});if(!se?.filename||!se.path)throw new Error("The app did not confirm where the pack was saved.");if(W||!l.isConnected)return;P=!1,i.open&&i.isConnected&&i.close(),q.hidden=!1,re("success","Media Pack exported","Saved "+se.filename+" in Downloads."+xt(se.summary),$a(se,C),se)}finally{D();for(const V of y)V.disabled=!1;M.removeAttribute("aria-busy"),!W&&i.open&&i.isConnected&&X.focus({preventScroll:!0})}})}),x.addEventListener("click",()=>B.click()),B.addEventListener("change",()=>{const g=B.files[0];B.value="",g&&!i.open&&z(async()=>{re("busy","Importing media pack...");const L=await o(g);re("success","Media Pack imported",Lt(L),"",L,!0)})}),q.addEventListener("click",async()=>{try{await f()}catch(g){!A&&!i.open&&!q.hidden&&F(g?.message||"Could not open the downloads folder.")}}),()=>{W=!0,D(),J(),ae(),i.open&&i.close()}}var Ia="/api/v1/backup/create",Na="Back up my data",Ra="Creating backup…",Ua="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Da="Backup failed: the backup could not be created.";function Et(e={}){return be(Ia,{...e,method:"POST",body:{}})}function Ye(e){const s=Number(e);return Number.isInteger(s)&&s>0?s:0}function Qe(e,s,t){return`${e} ${e===1?s:t}`}function Va(e){const s=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let r=`Backup saved: ${s} (${Qe(Ye(t.favorites),"favorite","favorites")}, ${Qe(Ye(t.playlists),"playlist","playlists")})`;const o=Ye(t.favorites_skipped);return o&&(r+=`. ${Qe(o,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${o===1?"it":"them"} out`),r}var Xe=class extends Error{constructor(e){super(Ua),this.name="BackupFlushError",this.cause=e}};async function Oa({flush:e=Ge,create:s=Et,suspend:t=yt}={}){const r=t();try{let o;try{o=await e()}catch(f){throw new Xe(f)}if(o?.saved!==!0)throw new Xe(null);return await s()}finally{r()}}function za(e){if(e instanceof Xe)return e.message;const s=typeof e?.message=="string"?e.message.trim():"";return s?`Backup failed: ${s}`:Da}function Ba({button:e,status:s,openButton:t,flush:r=Ge,create:o=Et,openFolder:f=et,isDisposed:l=()=>!1}){let i=!1;t.hidden=!0;function h(S,E){s.textContent=S,s.dataset.state=E}async function u(){if(!i){i=!0,e.disabled=!0,e.textContent=Ra,t.hidden=!0,h("","checking");try{const S=await Oa({flush:r,create:o});if(l())return;h(Va(S),"ready"),t.hidden=!1}catch(S){if(l())return;h(za(S),"error")}finally{i=!1,l()||(e.disabled=!1,e.textContent=Na)}}}async function w(){t.disabled=!0;try{await f()}catch(S){if(l())return;h(`The folder could not be opened: ${typeof S?.message=="string"&&S.message.trim()?S.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{u()}),t.addEventListener("click",()=>{w()}),{backUp:u,open:w}}var ja={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Pt="0.2.93",Wa="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",Ha="Embedded MPV activates in the Windows desktop app.";function Ga(){return`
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
              <span class="description">${Wa}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function de(e){return e?.installing===!0||e?.state==="installing"}function qt(e,s,t,r){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(r))),s&&(s.style.width=r+"%")}function Mt(e,s,t,r,o,f){const l=()=>de(r())||["ready","checking"].includes(r()?.state);s.addEventListener("click",()=>{!s.disabled&&!l()&&o()},f);function i(h=!1){s.textContent=r()?.state==="ready"?e+" installed":"Install "+e,s.disabled=h||l(),t&&(t.disabled=s.disabled)}return i(!0),i}function Ka(e,{isDisposed:s=()=>!1,onStatus:t}={}){const r=new AbortController,o=()=>r.signal.aborted||s(),f=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),i=e.querySelector("[data-mpv-detail]"),h=e.querySelector("[data-mpv-progress]"),u=e.querySelector("[data-mpv-progress-bar]"),w=e.querySelector("[data-mpv-destination]"),S=e.querySelector('[data-act="mpv-install"]'),E=e.querySelector('[data-act="mpv-cancel"]'),R=e.querySelector('[data-act="mpv-remove"]'),q=e.querySelector("[data-mpv-note]"),B=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!S||!B)return{destroy(){}};let v=0,x=null,Z=0,M=!1;function j(m){return Math.max(0,Math.min(100,Math.round((Number(m?.progress)||0)*100)))}function T(m){if(o())return;x=m,t?.(m);const _=de(m),H=m?.cancel_requested===!0,K=m?.state==="error";let J="MPV not installed",ne="missing";if(m?.state==="ready"?(J=m.version?`MPV installed (${m.version})`:"MPV installed",ne="ready"):_?(J=H?"Cancelling MPV installation...":`Installing MPV (${j(m)}%)...`,ne="installing"):m?.state==="cancelled"?(J="MPV installation cancelled",ne="cancelled"):K&&(J=m.error?.message||m.actionable_reason||"MPV could not be installed.",ne="error"),l.textContent!==J&&(l.textContent=J),l.dataset.state=ne,f){const Y=H?"Cancelling MPV installation...":_?"Downloading the official Windows x86_64 build.":m?.state==="ready"?"MPV is ready for local video.":J;f.textContent!==Y&&(f.textContent=Y)}i&&(i.textContent=[m?.version,m?.mpv_path].filter(Boolean).join(" | ")),qt(h,u,_,j(m)),X(),q&&(q.hidden=m?.embedded_supported!==!1),_&&!M&&W()}function X(){const m=de(x);U(M),E&&(E.hidden=!m,E.disabled=M||x?.cancel_requested===!0),R&&(R.disabled=M||m||x?.managed!==!0||x?.state!=="ready"),w&&x?.state==="ready"&&x.managed&&["portable","user"].includes(x.source)&&(w.value=x.source)}function $(m){if(o())return;X(),de(x)&&!M&&W();const _=m?.message||"MPV status could not be checked.";f&&(f.textContent=_),x?.state!=="ready"&&(l.textContent=_,l.dataset.state="error")}async function A(m=!1){if(M&&!m)return;const _=++Z;clearTimeout(v),v=0;try{const H=await ca();!o()&&_===Z&&T(H)}catch(H){const K=la();!o()&&_===Z&&(!x&&K&&!m?T(K):$(H))}}function W(){clearTimeout(v),o()||(v=setTimeout(A,750))}async function P(m){if(!(M||o())){M=!0,++Z,clearTimeout(v),X();try{const _=await m();_&&T({embedded_supported:x?.embedded_supported,..._}),await A(!0)}catch(_){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(_?.code)?await A(!0):$(_)}finally{M=!1,o()||(X(),de(x)&&W())}}}B.checked=Se().settings.useMpvForLocalVideo!==!1,B.addEventListener("change",()=>te({useMpvForLocalVideo:B.checked}),{signal:r.signal});const U=Mt("MPV",S,w,()=>x,()=>{const m=w?.value==="user"?"user":"portable";P(()=>da(m))},{signal:r.signal});return E?.addEventListener("click",()=>{de(x)&&!E.disabled&&P(()=>ga())},{signal:r.signal}),R?.addEventListener("click",()=>{R.disabled||x?.managed!==!0||x.state!=="ready"||P(async()=>{const m=await oa(x.source);return Ht("mpv-removed"),m})},{signal:r.signal}),A(),{refresh:A,destroy(){r.abort(),clearTimeout(v),v=0}}}function Ya(){const e=Se(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${ea.map(({id:a,label:p})=>`<option value="${a}">${p}</option>`).join("")}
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
              ${Zt.map(a=>`<option value="${a}">${aa[a]}</option>`).join("")}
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
              ${At.map(a=>`<option value="${a}">${Bt[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${lt.label}</label>
              <span class="description">${lt.description}</span>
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
            ${Object.entries(Ot).map(([a,p])=>`
              <div class="row">
                <label for="settings-tab-${a}">${p}</label>
                <input id="settings-tab-${a}" type="checkbox" role="switch" class="switch" data-show-tab="${a}"${a==="library"?" disabled":""} />
              </div>
            `).join("")}
          </fieldset>
        </section>
        <section>
          <h3>Playback</h3>
          <div class="row">
            <div>
              <label for="settings-browser-fullscreen">Browser video full screen</label>
              <span class="description" id="settings-browser-fullscreen-hint">Fill the Browser tab or the entire monitor. Press Esc to exit.</span>
            </div>
            <select id="settings-browser-fullscreen" data-field="browserVideoFullscreen" aria-describedby="settings-browser-fullscreen-hint">
              <option value="in-app">In app</option>
              <option value="whole-screen">Whole screen</option>
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-volume-levelling">Volume levelling</label>
              <span class="description" id="settings-volume-levelling-hint">Evens out loudness between songs from your computer. Album keeps the loudness differences inside an album.</span>
            </div>
            <select id="settings-volume-levelling" data-field="volumeLevelling" aria-describedby="settings-volume-levelling-hint">
              ${Object.entries(Rt).map(([a,p])=>`<option value="${a}">${p}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,p)=>{const n=-12+p;return`<option value="${n}">${n>0?"+":""}${n} dB</option>`}).join("")}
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
                  ${ut.map(a=>`<li><strong>${pt[a]}</strong>: ${ja[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${ut.map(a=>`<option value="${a}">${pt[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${tn}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${xa.map(a=>`<option value="${a}">${La[a]}</option>`).join("")}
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
              Managed install: <strong>${rt}</strong> from
              <a href="https://github.com/${Ke}" target="_blank" rel="noreferrer">${Ke}</a>
              (${st}). This GPL build is downloaded only after confirmation, verified against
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
        ${Ga()}
        <section>
          <h3>Sources</h3>
          ${it.map(a=>`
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
            <div id="pack-settings-status" role="status" aria-live="polite" aria-atomic="true" tabindex="-1">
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
                    ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([a,p])=>`<label><input type="checkbox" name="type" value="${a}" checked /> ${p}</label>`).join("")}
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
                    <p id="pack-dialog-error" class="pack-dialog-error" role="alert"></p>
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
              <span id="settings-station-images-note" class="description">${Xt}</span>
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
          <div class="row">
            <span>Get to know Open Media Explorer</span>
            <button class="btn" type="button" data-act="guided-tour">Guided tour</button>
          </div>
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
              ${it.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const r=t.querySelector('select[data-field="theme"]');r.value=e.settings.theme,r.addEventListener("change",()=>te({theme:r.value}));const o=t.querySelector('select[data-field="defaultMode"]');o.value=e.settings.defaultMode,o.addEventListener("change",()=>te({defaultMode:o.value}));const f=t.querySelector('select[data-field="libraryCardSize"]');f.value=It(e.settings.libraryCardSize),f.addEventListener("change",()=>te({libraryCardSize:f.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=e.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>te({hideFavoriteMoveButtons:l.checked}));const i=t.querySelector('select[data-field="tunerCardSize"]');i.value=zt(e.settings.tunerCardSize),i.addEventListener("change",()=>te({tunerCardSize:i.value}));const h=t.querySelectorAll("input[data-show-tab]"),u=t.querySelector('[data-act="processor-about"]');function w(a){for(const p of h)p.checked=Ze(p.dataset.showTab,a);u.hidden=!Ze("about",a)}w(e.settings);for(const a of h)a.disabled||a.addEventListener("change",()=>te({tabsShown:{...Se().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const S=He("settings-change",w),E=t.querySelector('input[data-field="tunerVisualizerBackground"]');let R=null;E&&(E.checked=e.settings.tunerVisualizerBackground===!0,E.addEventListener("change",()=>te({tunerVisualizerBackground:E.checked})),R=He("settings-change",a=>{E.checked=a.tunerVisualizerBackground===!0}));const q=t.querySelector('input[data-field="soundMeter"]');q.checked=e.settings.soundMeter!==!1,q.addEventListener("change",()=>te({soundMeter:q.checked}));const B=t.querySelector('select[data-field="bestStreamMode"]');B.value=dt(e.settings),B.addEventListener("change",()=>te({bestStreamMode:dt({bestStreamMode:B.value})}));const v=t.querySelector('[data-field="browserVideoFullscreen"]');v?.addEventListener("change",()=>te({browserVideoFullscreen:v.value}));const x=t.querySelector('[data-field="volumeLevelling"]'),Z=t.querySelector('[data-field="levellingPreamp"]'),M=t.querySelector("[data-levelling-preamp]"),j=t.querySelector("#night-mode"),T=t.querySelector("#night-schedule"),X=t.querySelector("#night-start"),$=t.querySelector("#night-end");j.addEventListener("change",()=>te(Vt(Se().settings,j.checked))),T.addEventListener("change",()=>te({loudnessScheduleEnabled:T.checked,loudnessOverrideUntil:0}));for(const[a,p]of[[X,"loudnessScheduleStart"],[$,"loudnessScheduleEnd"]])a.addEventListener("change",()=>te({[p]:a.value,loudnessOverrideUntil:0}));const A=He("loudness-change",a=>{j.checked=a});function W(a){v&&(v.value=a.browserVideoFullscreen),j.checked=Ut(a).enabled,T.checked=a.loudnessScheduleEnabled,X.value=a.loudnessScheduleStart,$.value=a.loudnessScheduleEnd,X.disabled=$.disabled=!T.checked,x.value=Qt(a),Z.value=String(Ft(a)),M.hidden=x.value==="off"}W(e.settings);const P=He("settings-change",W);x.addEventListener("change",()=>te({volumeLevelling:x.value})),Z.addEventListener("change",()=>te({levellingPreamp:Number(Z.value)})),rn(t,e.settings);const U=t.querySelector('input[data-field="showTechnicalDetails"]');U.checked=e.settings.showTechnicalDetails===!0,U.addEventListener("change",()=>te({showTechnicalDetails:U.checked}));const m=t.querySelector('input[data-field="showExplicitContent"]');m.checked=e.settings.showExplicitContent===!0,m.addEventListener("change",()=>Dt(m.checked));const _=t.querySelector('input[data-field="recordingEnabled"]');_.checked=e.settings.recordingEnabled!==!1;const H=t.querySelector('select[data-field="recordingQuality"]');H.value=e.settings.recordingQuality,H.disabled=!_.checked,_.addEventListener("change",()=>{H.disabled=!_.checked,te({recordingEnabled:_.checked})}),H.addEventListener("change",()=>te({recordingQuality:H.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>$t(a.dataset.source,a.checked));const K=t.querySelector("[data-ffmpeg-destination]"),J=t.querySelector("[data-ffmpeg-summary]"),ne=t.querySelector("[data-ffmpeg-state]"),Y=t.querySelector("[data-ffmpeg-detail]"),D=t.querySelector("[data-ffmpeg-progress]"),re=t.querySelector("[data-ffmpeg-progress-bar]"),ae=t.querySelector('[data-act="ffmpeg-install"]'),F=t.querySelector('[data-act="ffmpeg-repair"]'),z=t.querySelector('[data-act="ffmpeg-cancel"]'),g=t.querySelector('[data-act="ffmpeg-remove"]'),L=t.querySelector("[data-ffmpeg-destination-note]"),ee=t.querySelector("[data-runtime-portable]"),c=t.querySelector("[data-runtime-downloads]"),y=t.querySelector("[data-runtime-tools]"),C=t.querySelector("[data-runtime-writable]"),V=t.querySelector('[data-act="open-downloads"]'),se=t.querySelector("#settings-server-port"),Ce=t.querySelector('[data-act="save-server-port"]'),ie=t.querySelector("[data-server-port-status]");let _e=0,Fe=0,pe=null,fe=!1,ue=null,b=!1;const De=Ka(t,{isDisposed:()=>b,onStatus:a=>ue?.setMpvStatus(a)});function I(){return K.value}function Ve(a){const p=I()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${rt} from ${Ke}?

Download size: ${st}.
Destination: ${p}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function ze(a){if(b)return;window.clearTimeout(_e),pe=a;const p=de(a),n=a.cancel_requested===!0,d=n&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);ne.textContent!==d&&(ne.textContent=d),ne.dataset.state=a.state,J.textContent=n?"Cancelling FFmpeg installation...":p&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",Y.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),qt(D,re,p,Math.round((a.progress||0)*100)),qe(),ue?.setFfmpegStatus(a),p&&!fe&&me()}function qe(){const a=pe,p=de(a);Le(fe),F.hidden=p||!["error","cancelled"].includes(a?.state),F.disabled=fe||F.hidden,z.hidden=!p,z.disabled=fe||a?.cancel_requested===!0,g.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),g.disabled=fe||p||g.hidden,g.hidden||(K.value=a.source)}function Be(a){b||(qe(),de(pe)&&!fe&&me(),pe?.state!=="ready"&&(ne.textContent="Unavailable",ne.dataset.state="error"),J.textContent=a?.message||"FFmpeg status could not be checked.")}async function xe(a=!1){if(fe&&!a)return;const p=++Fe;window.clearTimeout(_e);try{const n=await St();!b&&p===Fe&&ze(n)}catch(n){!b&&p===Fe&&Be(n)}}function me(){window.clearTimeout(_e),b||(_e=window.setTimeout(xe,750))}async function Me(a){if(!(fe||b)){fe=!0,++Fe,window.clearTimeout(_e),qe();try{const p=await a();b||ze(p)}catch(p){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(p?.code)?await xe(!0):b||Be(p)}finally{fe=!1,b||(qe(),de(pe)&&me())}}}const Le=Mt("FFmpeg",ae,K,()=>pe,()=>{confirm(Ve("Install"))&&Me(()=>wt(I()))});F.addEventListener("click",()=>{F.disabled||F.hidden||confirm(Ve("Repair"))&&Me(()=>ba(I()))}),z.addEventListener("click",()=>{de(pe)&&!z.disabled&&Me(()=>Ct())}),g.addEventListener("click",()=>{const a=pe?.source;!g.disabled&&!g.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(K.value=a,Me(()=>ua(a)))}),Ce.addEventListener("click",async()=>{const a=Number(se.value);if(!Number.isInteger(a)||a<1024||a>65535){ie.textContent="Enter a whole port number from 1024 through 65535.",ie.dataset.state="error",se.focus();return}Ce.disabled=!0,ie.textContent="Saving your profile and local server port…",ie.dataset.state="checking";const p=yt();try{await ra();const n=await ya(a),d=Number(n?.next_launch_port);se.value=Number.isInteger(d)?String(d):String(a),ie.textContent=`Saved port ${se.value}. Restart World Media to use it.`,ie.dataset.state="ready"}catch(n){ie.textContent=n?.message||"Local server port could not be saved.",ie.dataset.state="error"}finally{p(),b||(Ce.disabled=!1)}}),fa().then(a=>{if(b)return;ee.textContent=a.portable_root,c.textContent=a.downloads_root,y.textContent=a.tools_root,C.textContent=a.portable_writable?"Portable writable":"Portable read-only",C.dataset.state=a.portable_writable?"ready":"error";const p=Number.isInteger(a.server_port)?a.server_port:null,n=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;n&&(se.value=String(n)),p&&n?(ie.textContent=p===n?`Using local port ${p}.`:`Using local port ${p}; port ${n} is saved for next launch.`,ie.dataset.state="ready"):(ie.textContent="Local server port unavailable.",ie.dataset.state="error"),a.portable_writable?L.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(pe?.state!=="ready"&&!fe&&!de(pe)&&(K.value="LocalAppData"),L.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{b||(ee.textContent="Unavailable",c.textContent="Unavailable",y.textContent="Unavailable",C.textContent="Runtime status unavailable",C.dataset.state="error",L.textContent="Choose a destination; writability is verified before download.",ie.textContent="Local server port unavailable.",ie.dataset.state="error")}),V.addEventListener("click",async()=>{V.disabled=!0;try{if(await et(),b)return;C.textContent="Downloads folder opened",C.dataset.state="ready"}catch(a){if(b)return;C.textContent=a?.message||"Downloads folder could not be opened",C.dataset.state="error"}finally{b||(V.disabled=!1)}});const Te=Fa(t),je=ka(t,document);Ba({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>b}),Yt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Nt()?[...Se().favorites,...bt()].map(a=>a?.title):null,isDisposed:()=>b}),xe();const he=Ja({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>be("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>be("/api/v1/updates/status",{method:"GET"}),startDownload:()=>be("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>be("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ge,applyUpdate:()=>be("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>b});he.refresh(),en({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:na,onDone:()=>Pe(),isDisposed:()=>b});const le=t.querySelector("[data-cache-save]"),ye=t.querySelector("[data-cache-refresh]"),Ee=t.querySelector("[data-cache-age]"),ge=t.querySelector("[data-cache-size]"),oe=t.querySelector("[data-cache-status]"),$e=t.querySelector('[data-act="purge-cache"]'),Ae=[le,ye,Ee,ge].filter(Boolean);for(const a of Ae)a.disabled=!0;let G=0;const ke=a=>{const p=Number(a)||0;return p<1024?`${p} B`:p<1048576?`${(p/1024).toFixed(1)} KB`:`${(p/1048576).toFixed(1)} MB`},Ie=(a,p="")=>{if(b||!a)return;const n=a.policy||{};le&&typeof n.save_caches=="boolean"&&(le.checked=n.save_caches),ye&&n.catalog_refresh_hours!=null&&(ye.value=String(n.catalog_refresh_hours)),ye&&typeof n.save_caches=="boolean"&&(ye.disabled=!n.save_caches),Ee&&n.max_age_days!=null&&(Ee.value=String(n.max_age_days)),ge&&n.max_size_mb!=null&&(ge.value=String(n.max_size_mb));const d=`${ke(a.total_bytes)} cached (App & artwork: ${ke(a.app_cache_bytes)} · Browser: ${ke(a.browser_cache_bytes)}).`;oe&&(oe.textContent=p?`${p} ${d}`:d),ue.syncSaveCachesState()},We=async()=>{const a=++G;try{const p=await be("/api/v1/cache/status");if(b||a!==G)return;for(const n of Ae)n.disabled=!1;Ie(p)}catch{!b&&a===G&&oe&&(oe.textContent="Cache status unavailable.")}},Ne=async()=>{const a=++G;try{const p=await be("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!le?.checked,catalog_refresh_hours:Number(ye?.value??6),max_age_days:Number(Ee?.value||0),max_size_mb:Number(ge?.value||0)}});if(b||a!==G)return;le?.checked||nt();const n=p?.removed_files>0?`Pruned ${p.removed_files} files (${ke(p.freed_bytes)}).`:"Policy saved.";Ie(p?.stats,n),ue.refresh()}catch{!b&&a===G&&oe&&(oe.textContent="Could not update cache settings.")}};le?.addEventListener("change",Ne),ye?.addEventListener("change",Ne),Ee?.addEventListener("change",Ne),ge?.addEventListener("change",Ne),$e?.addEventListener("click",async()=>{if(!$e||$e.disabled)return;const a=++G;$e.disabled=!0,oe&&(oe.textContent="Purging disposable cache...");try{const p=await be("/api/v1/cache/purge",{method:"POST",body:{}});if(b||a!==G)return;nt(),ue.refresh(),Ie(p?.stats,`Purged ${p?.removed_files||0} files (${ke(p?.freed_bytes||0)}).`)}catch{!b&&a===G&&oe&&(oe.textContent="Could not purge disposable cache.")}finally{b||($e.disabled=!1)}}),ue=Za({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>De.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>le?!!le.checked:!0,getDestination:()=>I(),onFfmpegStatus:()=>{b||xe()},onFinished:()=>{b||We()},isDisposed:()=>b}),pe&&ue.setFfmpegStatus(pe),We(),ue.refresh();const Oe=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),Pe();return}if(a.key!=="Tab")return;const p=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(k=>k.getClientRects().length>0);if(!p.length)return;const n=p[0],d=p[p.length-1];a.shiftKey&&document.activeElement===n?(a.preventDefault(),d.focus()):!a.shiftKey&&document.activeElement===d&&(a.preventDefault(),n.focus())};function Pe(){if(b)return;b=!0,Te(),je(),he.destroy(),ue.destroy(),window.clearTimeout(_e),De.destroy(),R?.(),S(),P(),A();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",Oe),s?.focus&&s.focus()}pa(t,Pe),t.querySelector('[data-act="close"]').addEventListener("click",Pe);let Re=!1;return t.addEventListener("pointerdown",a=>{Re=a.target!==t}),t.addEventListener("mousedown",a=>{Re=a.target!==t}),t.addEventListener("click",a=>{const p=Re;Re=!1,a.target===t&&!p&&Pe()}),document.addEventListener("keydown",Oe),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Qa="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",ht="Could not check for updates right now. Try again later.",mt='Enable "Save caches on disk" above before preparing your library.',bn=750;function gt(e){if(!e||typeof e!="object")return"";const s=e.phase||"idle";if(s==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),r=Math.max(0,Number(e.scan_folders_total||0)),o=Math.max(0,Number(e.scan_items_found||0)),f=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",i=Math.max(0,Number(e.scan_files_read||0)),h=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&h>0)return r>1?`Reading tags (${i.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files across ${r.toLocaleString("en-US")} folders)...`:`Reading tags (${i.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files)...`;const u=o===1?"item":"items";if(r>1){if(f&&t<r){const S=t+1;return o>0?`Scanning folder ${S.toLocaleString("en-US")} of ${r.toLocaleString("en-US")} (${f}) - ${o.toLocaleString("en-US")} ${u} found...`:`Scanning folder ${S.toLocaleString("en-US")} of ${r.toLocaleString("en-US")} (${f})...`}const w=Math.min(t,r);return o>0?`Scanning local folders (${w.toLocaleString("en-US")} / ${r.toLocaleString("en-US")} folders, ${o.toLocaleString("en-US")} ${u})...`:`Scanning local folders (${w.toLocaleString("en-US")} / ${r.toLocaleString("en-US")} folders)...`}if(r===1){if(f)return o>0?`Scanning local folders (${f}, ${o.toLocaleString("en-US")} ${u} found)...`:`Scanning local folders (${f})...`;if(o>0)return`Scanning local folders (${o.toLocaleString("en-US")} ${u} found)...`}else if(o>0)return`Scanning local folders (${o.toLocaleString("en-US")} ${u} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(s==="artwork"){const t=Number(e.art_total||0),r=Number(e.art_done||0);return t>0?`Caching artwork (${r.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(s==="waveforms"){const t=Number(e.waveforms_total||0),r=Number(e.waveforms_done||0);return t>0?`Building waveforms (${r.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(s==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),r=Number(e.waveforms_cached||0),o=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),f=t===1?"thumbnail":"thumbnails",l=r===1?"waveform":"waveforms";let i=`Ready -- cached ${t.toLocaleString("en-US")} ${f} and ${r.toLocaleString("en-US")} ${l}`;if(o>0&&(i+=` (${o.toLocaleString("en-US")} already cached)`),i+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))i+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return i}return s==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":s==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":s==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function Ue(e,s){if(!e)return;const t=!!s;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function Za({startButton:e,cancelButton:s,progress:t,statusEl:r,metaEl:o=null,ffmpegBadge:f=null,ffmpegCheckEl:l=null,ffmpegLabelEl:i=null,mpvBadge:h=null,mpvCheckEl:u=null,mpvLabelEl:w=null,onMpvChange:S=null,doneScanBadge:E=null,doneArtworkBadge:R=null,doneWaveformsBadge:q=null,scanCheckEl:B=null,artworkCheckEl:v=null,waveformsCheckEl:x=null,stepEl:Z=null,isSaveCachesEnabled:M=()=>!0,getDestination:j=()=>"portable",getFfmpegStatus:T=St,startFfmpegInstall:X=wt,cancelFfmpegInstall:$=Ct,getPrecacheStatus:A=_a,startPrecache:W=Sa,cancelPrecache:P=Ca,onFfmpegStatus:U=null,onFinished:m=null,pollMs:_=750,ffmpegPollMs:H=750,setTimer:K=(Y,D)=>typeof window<"u"?window.setTimeout(Y,D):setTimeout(Y,D),clearTimer:J=Y=>typeof window<"u"?window.clearTimeout(Y):clearTimeout(Y),isDisposed:ne=()=>!1}={}){if(!e||!r)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let Y=!1,D=!1,re=!1,ae=!1,F=!1,z=0,g=null,L=null,ee=null,c=null,y=null;const C=l||f?.querySelector?.("[data-precache-ffmpeg-check]")||null,V=i||f?.querySelector?.("[data-precache-ffmpeg-label]")||null,se=E||o?.querySelector?.("[data-precache-done-scan]")||null,Ce=R||o?.querySelector?.("[data-precache-done-artwork]")||null,ie=q||o?.querySelector?.("[data-precache-done-waveforms]")||null,_e=B||se?.querySelector?.("[data-precache-scan-check]")||null,Fe=v||Ce?.querySelector?.("[data-precache-artwork-check]")||null,pe=x||ie?.querySelector?.("[data-precache-waveforms-check]")||null,fe=e.textContent||"Prepare library";let ue=null,b,De=!1;const I=()=>Y||ne();function Ve(){o&&Ue(o,!1)}function ze(n){if(!n||typeof n!="object")return!1;const d=Number(n.art_total||0),k=Number(n.waveforms_total||0),O=Number(n.scan_folders_total||0),N=typeof n.message=="string"?n.message:"";return d===0&&k===0&&O===0&&/no saved local folders/i.test(N)}function qe(n){if(!n||typeof n!="object")return{scan:!1,artwork:!1,waveforms:!1};if(ze(n))return{scan:!1,artwork:!1,waveforms:!1};const d=n.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(k=>typeof n[k]=="boolean"))return{scan:!!n.scan_completed,artwork:!!n.artwork_completed,waveforms:!!n.waveforms_completed};if(d==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(d==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(d==="done"){const k=Number(n.waveforms_total||0),O=typeof n.message=="string"?n.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(O)||k>0&&n.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function Be(n,d){return d?"active":n?"ready":"pending"}function xe(n,d,k,O){if(!n)return;const N=Be(k,O);n.dataset.state=N,Ue(n,!1),d&&Ue(d,N!=="ready")}function me(n){if(I())return;if(n&&typeof n=="object"){!ae&&typeof n.ffmpeg_ready=="boolean"&&!L&&(n.ffmpeg_ready?he({state:"ready"}):Te("missing"));const N=ue;if(ue=n,typeof n.mpv_ready=="boolean"){const we=n.running&&n.phase==="mpv";n.mpv_ready?De||Le({state:"ready"},!1):b!=="ready"&&(we?Le({state:"installing",progress:n.mpv_progress,cancel_requested:F},!1):N?.phase==="mpv"&&n.phase==="cancelled"?Le({state:"cancelled"},!1):n.mpv_error&&b!=="cancelled"?Le({state:"error"},!1):b||Le({state:"missing"},!1)),(N?.phase!==n.phase&&(we||N?.phase==="mpv")||N?.mpv_ready===!1&&n.mpv_ready)&&S?.()}}const d=n&&typeof n=="object"?n:ue,k=qe(d),O=d&&typeof d=="object"&&d.phase||"";xe(se,_e,k.scan,O==="scanning"),xe(Ce,Fe,k.artwork,O==="artwork"),xe(ie,pe,k.waveforms,O==="waveforms"),Ve(),Me(d)}function Me(n){if(I()||!e)return;const d=qe(n);!(n&&n.running)&&d.scan&&(!d.artwork||!d.waveforms||b&&b!=="ready")?e.textContent="Resume":e.textContent=fe}function Le(n,d=!0){I()||!n||(d&&(De=!0),b=n.state,je("MPV",h,u,w,b==="installing"&&n.cancel_requested?"cancelling":b,n.progress),Me(ue))}function Te(n,d){je("FFmpeg",f,C,V,n,d)}function je(n,d,k,O,N,we=0){if(I()||!d)return;let Q="pending",ve=n,tt=!1;if(N==="ready")Q="ready",ve=n,tt=!0;else if(N==="installing"){const at=Math.round((Number(we)||0)*100);Q="active",ve=at>0?`Installing ${n} (${at}%)...`:`Installing ${n}...`}else N==="cancelling"?(Q="active",ve="Cancelling "+n+" installation..."):N==="checking"?(Q="active",ve=`Checking ${n}...`):N==="cancelled"?ve=n+" installation cancelled":N==="error"&&(Q="error",ve=`${n} install failed`);d.dataset.state=Q,Ue(d,!1),Ue(k,!tt),O?O.textContent=ve:d.textContent=ve,Ve()}function he(n){I()||!n||typeof n!="object"||(L=n.state,Te(n.state==="installing"&&n.cancel_requested?"cancelling":n.state||"missing",n.progress))}function le(){ee!==null&&(J(ee),ee=null)}function ye(){if(c!==null&&(J(c),c=null),y){const n=y;y=null,n()}}function Ee(n){return new Promise(d=>{y=d,c=K(()=>{c=null,y=null,d()},n)})}function ge(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function oe(n,d){if(!t)return;t.hidden=!1;const k=Math.max(1,Number(d)||1),O=Math.max(0,Math.min(Number(n)||0,k));t.max=k,t.value=O,t.setAttribute("value",String(O))}function $e(){t&&(t.hidden=!0)}function Ae(){if(I()||D)return;const n=!!M();e.disabled=!n,n?r.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(r.textContent="",delete r.dataset.state):(r.textContent=mt,delete r.dataset.state)}function G(n){I()||(n?(e.disabled=!0,s&&(s.hidden=!1,s.disabled=F)):(F=!1,e.disabled=!M(),s&&(s.hidden=!0,s.disabled=!1),$e()))}function ke(n){if(I()||!n)return;const d=!!n.running;D=d,me(n),r.textContent=gt(b==="ready"?{...n,mpv_ready:!0}:n),n.phase==="error"?r.dataset.state="error":delete r.dataset.state,d?(G(!0),n.phase==="mpv"&&n.mpv_progress>0?oe(Math.round(n.mpv_progress*100),100):n.phase==="scanning"?n.scan_phase==="reading"&&Number(n.scan_files_to_read)>0?oe(n.scan_files_read,n.scan_files_to_read):Number(n.scan_folders_total)>0&&Number(n.scan_folders_done)>0?oe(n.scan_folders_done,n.scan_folders_total):Number(n.total)>0&&Number(n.done)>0?oe(n.done,n.total):ge():(n.phase==="artwork"||n.phase==="waveforms")&&Number(n.total)>0?oe(n.done,n.total):ge(),Ie()):(le(),G(!1),!M()&&n.phase==="idle"&&Ae(),(n.phase==="done"||n.phase==="cancelled"||n.phase==="error")&&m?.(n))}function Ie(){le(),!I()&&(ee=K(()=>{ee=null,We()},_))}async function We(){if(I())return;const n=z;try{const d=await A();if(I()||n!==z)return;ke(d)}catch(d){if(I()||n!==z)return;D=!1,le(),me(null),G(!1),r.textContent=d?.message||"Could not read library preparation status.",r.dataset.state="error"}}async function Ne(){if(I()||(Ae(),D))return;const n=++z;try{const d=await A();if(I()||n!==z||!d)return;d.running?ke(d):(me(d),r.textContent=gt(b==="ready"?{...d,mpv_ready:!0}:d),d.phase==="error"?r.dataset.state="error":delete r.dataset.state,Ae())}catch{}}async function Oe(){if(D||I())return;if(!M()){e.disabled=!0,r.textContent=mt,r.dataset.state="error";return}const n=++z,d=()=>I()||n!==z;D=!0,F=!1,ae=!1,le(),G(!0),ge(),delete r.dataset.state,me(null),L!=="ready"&&Te("checking"),r.textContent="Checking FFmpeg...";try{re=!0;let k=await T();if(d())return;if(re=!1,k&&(he(k),U?.(k)),F){D=!1,G(!1),r.textContent="Library preparation cancelled.";return}if(k?.state!=="ready"){if(ae=!0,k?.state!=="installing"){if(r.textContent="Installing FFmpeg...",Te("installing",0),g=X(j()).catch(N=>{if(N?.code==="INSTALL_ACTIVE")return T();throw N}),k=await g,g=null,d())return;k&&(he(k),U?.(k))}for(;!I()&&!F&&k?.state==="installing";){const N=Math.round((Number(k.progress)||0)*100);if(he(k),N>0?(oe(N,100),r.textContent=`Installing FFmpeg (${N}%)...`):(ge(),r.textContent="Installing FFmpeg..."),await Ee(H),I()||F)break;if(k=await T(),d())return;k&&(he(k),U?.(k))}if(d())return;if(ae=!1,F||k?.state==="cancelled"){D=!1,G(!1),r.textContent="Library preparation cancelled.";return}if(k?.state!=="ready"){D=!1,G(!1),he({state:"error"}),r.textContent=k?.error?.message||k?.actionable_reason||"FFmpeg installation failed.",r.dataset.state="error";return}}if(F){D=!1,G(!1),r.textContent="Library preparation cancelled.";return}ge(),r.textContent="Preparing library...",g=W();const O=await g;if(g=null,d())return;ke(O)}catch(k){if(d())return;g=null,(re||ae)&&L!=="ready"&&he({state:"error"}),re=!1,ae=!1,D=!1,le(),me(null),G(!1),r.textContent=k?.message||"Library preparation could not start.",r.dataset.state="error"}}async function Pe(){if(!D||I()||F)return;const n=++z;F=!0,le(),ye(),s&&(s.disabled=!0),r.textContent="Cancelling...";try{if(re){re=!1,D=!1,Te(L||"pending"),G(!1),r.textContent="Library preparation cancelled.";return}const d=ae,k=g?await g:null,O=()=>I()||n!==z;if(n!==z)return;if(d){let Q=k;if(Q?.state!=="ready"||de(Q))try{Q=await $()}catch(ve){if(ve?.code!=="NO_ACTIVE_INSTALL")throw ve;Q=null}if(O())return;for((!Q||de(Q)&&!Q.cancel_requested)&&(Q=await T());!O()&&Q&&(he(Q),U?.(Q),!!de(Q));){if(await Ee(H),O())return;Q=await T()}if(!Q&&!O())throw new Error("Could not read FFmpeg installation status.");if(O())return;D=!1,me(null),G(!1),r.textContent="Library preparation cancelled.";return}const N=await P();if(O())return;N?.running?Ie():ke(N||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const we=await Promise.allSettled([T(),S?.()]);!O()&&we[0].status==="fulfilled"&&we[0].value&&(he(we[0].value),U?.(we[0].value))}catch(d){if(I()||n!==z)return;D=!1,me(null),G(!1),r.textContent=d?.message||"Could not cancel library preparation.",r.dataset.state="error"}finally{n===z&&(g=null,ae=!1)}}function Re(){Y=!0,e.removeEventListener?.("click",a),s?.removeEventListener?.("click",p),le(),ye()}Ue(Z,!0),me(null);function a(){Oe()}function p(){Pe()}return e.addEventListener("click",a),s?.addEventListener("click",p),{start:Oe,cancel:Pe,refresh:Ne,syncSaveCachesState:Ae,setFfmpegStatus:he,setMpvStatus:Le,destroy:Re}}function Xa(e,s){const t=(Number(e)||0)/1048576,r=(Number(s)||0)/1048576;return r>0?`${t.toFixed(1)} / ${r.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Ja({button:e,status:s,link:t,installButton:r=null,cancelButton:o=null,progress:f=null,check:l,getStatus:i=null,startDownload:h=null,cancelDownload:u=null,flushProfile:w=null,applyUpdate:S=null,pollMs:E=400,setTimer:R=(v,x)=>typeof window<"u"?window.setTimeout(v,x):setTimeout(v,x),clearTimer:q=v=>typeof window<"u"?window.clearTimeout(v):clearTimeout(v),isDisposed:B=()=>!1}){if(!e||!s)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const v=e.textContent;let x=!1,Z=!1,M=!1,j=!1,T=null,X=null,$="",A=!1,W="download";const P=()=>x||B();function U(){X!==null&&(q(X),X=null)}function m(){f&&(f.hidden=!0)}function _(){f&&(f.hidden=!1,f.max=1,f.removeAttribute("value"))}function H(c,y){if(!f)return;const C=Number(y)||0;if(C<=0){_();return}const V=Math.max(0,Math.min(Number(c)||0,C));f.hidden=!1,f.max=C,f.value=V,f.setAttribute("value",String(V))}function K(c){!r||!c||(W="download",r.textContent=`Update to v${c}`,r.hidden=!1,r.disabled=!1)}function J(c){!r||!c||(W="apply",r.textContent=`Restart & install v${c}`,r.hidden=!1,r.disabled=!1)}function ne(){U(),!(P()||typeof i!="function")&&(X=R(()=>{X=null,D()},E))}function Y(c){if(P()||!c||typeof c!="object")return;const y=String(c.phase||"idle"),C=String(c.version||$||"");if(C&&($=C),c.running||y==="checking"||y==="downloading"||y==="verifying"||y==="extracting"){M=!0,e.disabled=!0,r&&(r.hidden=!0),o&&(o.hidden=!1,o.disabled=!1),delete s.dataset.state,y==="downloading"?(s.textContent=`${C?`Downloading v${C}`:"Downloading update"} (${Xa(c.downloaded_bytes,c.total_bytes)})...`,Number(c.total_bytes)>0?H(c.downloaded_bytes,c.total_bytes):_()):y==="verifying"?(s.textContent="Verifying SHA-256 checksum...",_()):y==="extracting"?(s.textContent=C?`Extracting v${C}...`:"Extracting update...",_()):(s.textContent=c.message||"Checking release metadata...",_()),ne();return}if(M=!1,U(),m(),o&&(o.hidden=!0,o.disabled=!1),y==="ready"||c.ready){e.disabled=!1,s.textContent=`${C?`v${C}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,s.dataset.state="ok",J(C||"latest");return}if(y==="applying"){j=!0,e.disabled=!0,r&&(r.disabled=!0),o&&(o.disabled=!0),delete s.dataset.state,s.textContent=C?`Restarting to install v${C}...`:"Restarting to install update...";return}if(y==="cancelled"){e.disabled=!1,delete s.dataset.state,s.textContent=c.message||"Update download cancelled.",$&&A&&K($);return}y==="error"&&(e.disabled=!1,s.textContent=c.error||c.message||"Automatic update failed.",s.dataset.state="error",$&&A&&K($))}async function D(){if(!(P()||typeof i!="function"))try{const c=await i();if(P())return;Y(c)}catch(c){if(P())return;M=!1,U(),m(),e.disabled=!1,o&&(o.hidden=!0),s.textContent=c?.message||"Could not read update status.",s.dataset.state="error"}}async function re(){if(!(P()||typeof i!="function"))try{const c=await i();if(P()||!c)return;(c.running||c.ready||c.phase==="ready"||c.phase==="applying")&&Y(c)}catch{}}async function ae(){if(!(P()||Z||M||j||typeof h!="function")){M=!0,U(),e.disabled=!0,r&&(r.hidden=!0),o&&(o.hidden=!1,o.disabled=!1),_(),delete s.dataset.state,s.textContent=$?`Starting download for v${$}...`:"Starting update download...";try{const c=await h();if(P())return;Y(c)}catch(c){if(P())return;M=!1,U(),m(),e.disabled=!1,o&&(o.hidden=!0),s.textContent=c?.message||"Could not start the update download.",s.dataset.state="error",$&&A&&K($)}}}async function F(){if(!(P()||!M||j||typeof u!="function")){U(),o&&(o.disabled=!0),s.textContent="Cancelling update...";try{const c=await u();if(P())return;Y(c||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(c){if(P())return;M=!1,m(),e.disabled=!1,o&&(o.hidden=!0),s.textContent=c?.message||"Could not cancel the update download.",s.dataset.state="error"}}}async function z(){if(P()||j||typeof S!="function")return;j=!0,U(),e.disabled=!0,r&&(r.disabled=!0),o&&(o.hidden=!0,o.disabled=!0),m(),delete s.dataset.state;const c=$;s.textContent=c?`Restarting to install v${c}...`:"Restarting to install update...";try{typeof w=="function"&&await Promise.resolve().then(()=>w()).catch(()=>{});const y=await S();if(P())return;y&&Y({...y,phase:"applying"})}catch(y){if(P())return;j=!1,e.disabled=!1,r&&(r.disabled=!1),s.textContent=y?.message||"Could not install the update.",s.dataset.state="error"}}function g(){U(),T?.abort(),T=null}function L(){x=!0,g()}async function ee(){if(!(Z||M||j||P())){Z=!0,T=new AbortController,e.disabled=!0,e.textContent="Checking...",s.textContent="Checking GitHub for the latest release...",delete s.dataset.state,t&&(t.hidden=!0),r&&(r.hidden=!0),o&&(o.hidden=!0),m();try{const c=await l({signal:T.signal});if(P()||T?.signal.aborted)return;const y=c?.current_version||Pt,C=c?.latest_version||"";if(c?.update_available&&C){$=C,A=c.can_self_update===!0;const V=`Update available: v${C} (you have v${y}).`;s.textContent=!A&&c.update_disabled_reason?`${V} ${c.update_disabled_reason}`:V,s.dataset.state="ok",t&&(t.href=typeof c.release_url=="string"&&c.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?c.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),r&&(A?K(C):r.hidden=!0)}else C?($="",A=!1,s.textContent=`You are up to date (v${y}).`,s.dataset.state="ok",r&&(r.hidden=!0)):($="",A=!1,s.textContent=ht,s.dataset.state="error")}catch{if(P()||T?.signal.aborted)return;s.textContent=ht,s.dataset.state="error"}finally{Z=!1,T=null,P()||(!M&&!j&&(e.disabled=!1),e.textContent=v)}}}return e.addEventListener("click",()=>{ee()}),r?.addEventListener("click",()=>{W==="apply"?z():ae()}),o?.addEventListener("click",()=>{F()}),{run:ee,refresh:re,download:ae,cancelDownload:F,apply:z,cancel:g,destroy:L}}function en({button:e,status:s,confirmClear:t,clear:r,onDone:o,isDisposed:f=()=>!1}){const l=e.textContent;let i=!1;async function h(){if(!(i||!t())){i=!0,e.disabled=!0,e.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await r(),f()||o()}catch{if(f())return;s.textContent=Qa,s.dataset.state="error",s.hidden=!1}finally{i=!1,f()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{h()}),{run:h}}var tn="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",an="The limit is from 2% to 80%.",nn=5e3,sn=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function rn(e,s,{save:t=te,openAbout:r=on,setTimer:o=(l,i)=>setTimeout(l,i),clearTimer:f=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),i=e.querySelector('input[data-field="processorLimit"]'),h=e.querySelector("[data-processor-limit-hint]"),u=e.querySelector("[data-processor-limit-hints]"),w=e.querySelector("[data-processor-limit-note]");let S=null;const E=()=>{S!==null&&f(S),S=null,u?.classList?.remove("is-noting"),w&&(w.textContent="")},R=()=>{w&&(S!==null&&f(S),u?.classList?.add("is-noting"),w.textContent=an,S=o(()=>{S=null,E()},nn))};if(!l||!i)return;let q={processorUse:ot(s?.processorUse),processorLimit:ct(s?.processorLimit)};const B=()=>{const v=Ea(q);l.value=v.level,i.value=String(v.limit),i.disabled=!v.readsUse,h&&(h.textContent=sn[v.level])};B(),l.addEventListener("change",()=>{q={processorUse:ot(l.value),processorLimit:null},E(),t(q),B()}),i.addEventListener("change",()=>{const v=String(i.value??"").trim()===""?NaN:Number(i.value);Number.isFinite(v)&&(v<2||v>80)?R():E(),q={...q,processorLimit:ct(i.value)},t({processorLimit:q.processorLimit}),B()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",v=>{v.preventDefault(),r(e)})}function on(e){Ze("about",Se().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),ln())}function vt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function ln(){const e=document.getElementById("about-processor-use");if(e){vt(e);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const r=new MutationObserver(()=>{const f=document.getElementById("about-processor-use");f&&(o(),vt(f))});function o(){r.disconnect(),clearTimeout(t)}r.observe(s,{childList:!0,subtree:!0}),t=setTimeout(o,3e3)}function yn(){const e=document.getElementById("modal-host")||document.body,s=e.querySelector?.("[data-settings-modal]");if(s){s.querySelector?.('[data-act="close"]')?.focus();return}const t=Ya();e.appendChild(t),t._activate?.()}export{Qa as CLEAR_CACHE_FAILED,Ha as MPV_DESKTOP_NOTE,Wa as MPV_LOCAL_VIDEO_HINT,mt as PRECACHE_CACHE_DISABLED_NOTE,bn as PRECACHE_POLL_MS,sn as PROCESSOR_LIMIT_HINTS,nn as PROCESSOR_LIMIT_NOTE_MS,an as PROCESSOR_LIMIT_RANGE_TEXT,tn as PROCESSOR_USE_HINT,ht as UPDATE_CHECK_FAILED,en as bindClearCache,Za as bindLibraryPrecache,Ka as bindMpvSection,rn as bindProcessorUse,Mt as bindToolInstall,Ja as bindUpdateCheck,gt as formatPrecacheStatus,Ga as mpvSettingsSectionHtml,on as openProcessorAbout,yn as openSettings};
