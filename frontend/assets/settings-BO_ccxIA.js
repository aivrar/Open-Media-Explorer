import{$s as Wt,Di as Ht,G as Gt,Gt as dt,Js as Kt,Jt as Yt,Ks as Zt,Mr as Qt,O as Xt,Qi as Jt,Ri as $t,Tr as ea,Us as ta,W as aa,Wi as ut,Ws as na,Wt as ra,Xs as sa,Xt as oa,Ys as ia,Yt as la,Zs as gt,_a as st,b as ca,ba as It,bi as da,d as pa,da as ua,ec as fa,fi as ha,g as we,ii as ma,jr as ga,li as At,n as va,ni as ba,o as ya,on as ka,p as wa,q as Be,qs as Sa,r as Ca,s as _a,t as xa,va as La,ya as Ea,z as G}from"./state-6BZ0LDAG.js";import{Ft as Pa,I as vt,Mt as Ma,Nt as qa,Pt as Ta,Wn as $a,_ as Ia,b as Ft,d as bt,f as it,g as Aa,h as Nt,i as Fa,in as Na,jt as Ra,m as Rt,p as yt,qt as Ua,v as Da,x as ft,y as Oa}from"./index-CRhDYEdD.js";import{n as kt}from"./sources-_OeYY_iY.js";import{t as Va}from"./shader-packs-panel-Ce85y9rX.js";import{r as ke}from"./capture-client-DGJM5_jQ.js";import{t as za}from"./item-model-CIm2N40l.js";import{Cn as Ba,en as ja,sn as Wa}from"./visualizer-settings-IKChv7at.js";import{b as wt,d as Ha,n as St,u as Ga,x as Ka,y as Ct}from"./tuner-background-BVFn9568.js";import{C as _t,b as xt,y as Lt}from"./stream-quality-BCS7UeAR.js";async function Ut(e,{ensurePlaylists:n=!1}={}){return n&&await ut(e),!we().favorites.length&&!$t().length?{}:(da().loaded||await At({request:e}),ha())}async function Ya(e,n=ke){const t=e.include_images!==!1&&await Ut(n,{ensurePlaylists:e.playlist_ids?.length!==0});return n("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function Za(e){const n=e.needs_url===!0,t=n?"":new URL(e.stream_url).pathname.toLowerCase(),r=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:n?"":za(t,r?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...n&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function Et(e){if(!e.ok)throw new Error(e.error);return e}function Qa(e,n){const t=new Set(we().favorites.map(p=>p.id)),r=[],i=[],f=[];for(const p of e.favorites){const w=p.destination_id;if(!w)throw new Error("The pack is missing a destination favorite ID.");t.has(w)||(r.push(Za({...p,id:w})),t.add(w)),i.push([w,p.categories]),f.push([w,e.favorite_names?.[p.id]||p.custom_name])}const l=ya(r,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");n.favorites=l.added,n.placeholders=r.filter(p=>p.needsUrl).length,n.favorites_skipped=e.favorites.length-l.added;const o=new Set(e.categories);for(const[,p]of i)for(const w of p)o.add(w);const m=Et(Na(o,i));n.categories=m.added,n.categories_skipped=m.skipped,n.names_skipped=Et(Ua(f)).skipped}async function Xa(e,n=ke){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!wa())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,r]=await Promise.all([Fa(e),Ut(n)]),{names:i}=Ht(),f=we().favorites.filter(p=>!ca(p)).map(p=>({id:p.id,title:p.title,stream_url:p.stream_url||p.streamUrl,effective_main:ua(p).main,custom_name:i.get(p.id)||p.custom_name||""}));let l,o;const m=[];try{l=await n("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:f,picture_keys:r,favorite_room:Math.max(0,xa-f.length)}}),o={...l.summary,favorites:0,placeholders:0,categories:0},Qa(l,o)}catch(p){m.push(p?.message||"Media pack import failed.")}finally{const[p,w]=await Promise.allSettled([ut(n,{refresh:!0}),At({request:n,afterCurrent:!0})]);p.status==="rejected"&&m.push("Could not refresh playlists."),w.status==="rejected"?m.push("Could not refresh station images."):w.value?.problem&&m.push("Could not refresh station images: "+w.value.problem),o&&Ea()}if(m.length){const p=o?Ot({...l,summary:o}).replace(/\.?$/,". "):"";throw new Error(p+m.join(" "))}return{...l,placeholders:o.placeholders,summary:o}}var ce=(e,n,t=n+"s")=>e+" "+(e===1?n:t);function Dt(e,n=!1){if(!e)return"";const t=[[e.playlists,"playlist"],[e.favorites,"favorite"],[e.categories,"category","categories"],[e.images,"image"]].filter(([r])=>r>0).map(r=>ce(...r));return t.length?(n?" Added ":" Included ")+t.join(", ")+".":n?" No new items were added.":" No items were included."}function Ot({name:e,summary:n}){return'Imported "'+e+'".'+Dt(n,!0)}function Ja(e,n){return n?"Private transfer only. Do not share this pack.":e.token_streams?'For a backup on your own devices, select "Include stream links with access tokens".':""}function en(e,n,t){const{summary:r={},playlist_results:i=[]}=n,f=[];function l(S,q){const B=document.createElement("li");B.className="is-"+S,B.textContent=q,f.push(B)}const o=r.placeholders??n.placeholders??0,m=r.favorites-o;if(m>0&&l("ok",ce(m,"favorite")+" ready to play"),o){const S=(n.placeholder_names||[]).slice(0,3),q=o-S.length,B=S.length?" - "+S.join(", ")+(q>0?" and "+q+" more":""):"";l("warn",ce(o,"favorite needs a stream URL","favorites need stream URLs")+B)}const p=t?" added":" included";r.categories&&l("ok",ce(r.categories,"category","categories")+p),r.images&&l("ok",ce(r.images,"station image")+p),n.local_favorites&&l("skipped",ce(n.local_favorites,"local file favorite")+" skipped (on this computer only)"),n.skipped_unsupported_favorites&&l("skipped",ce(n.skipped_unsupported_favorites,"favorite")+" skipped (unsupported links)");const w=(n.skipped_images||0)+(n.withheld_images||0);w&&l("skipped",ce(w,"image")+" skipped"),n.omitted_logos&&l("skipped",ce(n.omitted_logos,"station logo")+" skipped"),r.categories_skipped&&l("skipped",ce(r.categories_skipped,"category","categories")+" skipped (limit reached)"),r.names_skipped&&l("skipped",ce(r.names_skipped,"favorite name")+" skipped (limit reached)"),r.favorites_skipped&&l("skipped",ce(r.favorites_skipped,"favorite")+" skipped (already saved)"),i.length||(r.playlists&&l("ok",ce(r.playlists,"playlist")+p),r.playlists_skipped&&l("skipped",ce(r.playlists_skipped,"playlist")+" skipped (already saved)"));for(const{name:S,status:q,added:B,skipped:I,duplicate:K}of i){const v=S+" - ";q==="added"?l("ok",v+ce(B,"channel")+p):q==="partial"?l("warn",v+B+p+", "+I+" skipped (private or unsupported links)"):K?l("skipped",v+"skipped (already saved)"):l("skipped",v+(I?ce(I,"channel")+" skipped (private or unsupported links)":"skipped (no matching channels)"))}e.replaceChildren(...f),e.scrollTop=0}function tn(e,{list:n=ut,flush:t=st,create:r=Ya,importFile:i=Xa,openFolder:f=ft}={}){const l=e.querySelector("[data-media-packs]"),o=l.querySelector("dialog"),m=o.querySelector("form"),p=l.querySelector('[role="status"]'),w=p.querySelector("[data-pack-title]"),S=p.querySelector("[data-pack-details]"),q=p.querySelector("[data-pack-checklist]"),B=p.querySelector("[data-pack-notice]"),I=l.querySelector("[data-pack-folder]"),K=l.querySelector('input[type="file"]'),v=l.querySelector("[data-pack-export]"),x=l.querySelector("[data-pack-import]"),ee=m.querySelector(".pack-dialog-error"),T=m.querySelector(".pack-dialog-fields"),Q=m.querySelector("[data-pack-progress]"),j=Q.querySelector("[data-pack-elapsed]"),te=m.querySelector('[type="submit"]'),R=o.querySelector("[data-pack-cancel]");let A=!1,W=!1,$=!1,H=null,g,L;function ne(){H!==null&&clearInterval(H),H=null,Q.hidden=!0,j.textContent=""}function oe(){delete p.dataset.state,w.textContent=S.textContent=B.textContent="",q.replaceChildren()}function ae(){p.dataset.state==="busy"&&oe()}function le(){o.isConnected&&l.isConnected||(ne(),ae(),o.open&&o.close())}function Y(){const h=performance.now();Q.hidden=!1,j.textContent="(0s)",H=setInterval(()=>{if(!o.isConnected||!l.isConnected)return le();if(!o.open)return ne();j.textContent="("+Math.floor((performance.now()-h)/1e3)+"s)"},1e3),typeof MutationObserver=="function"&&o.ownerDocument&&(g=new MutationObserver(le),g.observe(o.ownerDocument,{childList:!0,subtree:!0})),Q.focus({preventScroll:!0})}function U(){$=!1,ne(),g?.disconnect(),g=void 0}function D(h,C,re="",c="",b,E=!1){W||!l.isConnected||(p.dataset.state=h,w.textContent=C,S.textContent=re,B.textContent=c,b?en(q,b,E):q.replaceChildren(),!o.open&&(h==="success"||h==="error")&&p.scrollIntoView?.({block:"nearest"}))}function z(){L?.removeAttribute("aria-invalid"),L?.removeAttribute("aria-describedby"),L=void 0,ee.textContent=""}function F(h,C){if(!W){if(!o.open||!o.isConnected)return D("error","Media Pack error",h);z(),ee.textContent=h,C?(L=C,C.setAttribute("aria-invalid","true"),C.setAttribute("aria-describedby",ee.id),C.focus()):ee.scrollIntoView?.({block:"nearest"})}}async function O(h){if(A||W)return;A=!0;const C=v.disabled,re=x.disabled;v.disabled=x.disabled=!0,I.hidden=!0,oe(),z();try{await h()}catch(c){F(c?.message||"Media pack operation failed.")}finally{v.disabled=C,x.disabled=re,A=!1,ae(),!W&&l.isConnected&&l.ownerDocument?.activeElement===p&&(I.hidden?v:I).focus({preventScroll:!0})}}return v.addEventListener("click",()=>!o.open&&O(async()=>{D("busy","Loading playlists...");const h=await n();if(W||!l.isConnected||!o.isConnected)return;const C=m.querySelector("[data-pack-playlists]"),re=new Map([...C.querySelectorAll("input")].map(b=>[b.value,b])),c=[];C.parentElement.hidden=!h.length;for(const b of h){const E=document.createElement("label"),N=document.createElement("input");N.type="checkbox",N.name="playlist",N.value=b.id;const he=re.get(b.id);N.checked=he?.checked??!0,N.disabled=he?.disabled??!1,E.append(N,document.createTextNode(b.name)),c.push(E)}C.replaceChildren(...c),m.elements.packName.value.trim()||(m.elements.packName.value=h.length===1&&h[0].name?.trim()||"My Media Pack"),ae(),o.showModal(),m.elements.packName.focus()})),o.addEventListener("close",()=>{o.open||W||!l.isConnected||!o.isConnected||(ne(),z(),$?(D("busy","Exporting media pack..."),p.focus({preventScroll:!0})):A||(I.hidden?v:I).focus({preventScroll:!0}))}),o.addEventListener("cancel",h=>{te.disabled&&h.preventDefault()}),R.addEventListener("click",()=>{R.disabled||o.close()}),m.addEventListener("input",({target:h})=>{L&&h.name===L.name&&z()}),m.addEventListener("submit",h=>{if(h.preventDefault(),A||W||te.disabled||!o.open)return;const C=new FormData(m),re=String(C.get("packName")||"").trim();if(!re)return F("Enter a pack name.",m.elements.packName);const c=C.getAll("type");if(!c.length)return F("Choose at least one media type.",m.querySelector('[name="type"]'));O(async()=>{const b=Array.from(m.elements).filter(N=>!N.disabled),E=C.has("include_tokens");try{T.setAttribute("aria-busy","true");for(const Re of b)Re.disabled=!0;$=!0,Y();const N=await t();if(!N?.saved)throw new Error(N?.error?.message||"Could not save your latest profile before exporting.");const he=await r({name:re,description:C.get("description"),media_types:c,include_tokens:E,playlist_ids:C.getAll("playlist"),include_favorites:C.has("favorites"),include_images:C.has("images")});if(!he?.filename||!he.path)throw new Error("The app did not confirm where the pack was saved.");if(W||!l.isConnected)return;$=!1,o.open&&o.isConnected&&o.close(),I.hidden=!1,D("success","Media Pack exported","Saved "+he.filename+" in Downloads."+Dt(he.summary),Ja(he,E),he)}finally{U();for(const N of b)N.disabled=!1;T.removeAttribute("aria-busy"),!W&&o.open&&o.isConnected&&te.focus({preventScroll:!0})}})}),x.addEventListener("click",()=>K.click()),K.addEventListener("change",()=>{const h=K.files[0];K.value="",h&&!o.open&&O(async()=>{D("busy","Importing media pack...");const C=await i(h);D("success","Media Pack imported",Ot(C),"",C,!0)})}),I.addEventListener("click",async()=>{try{await f()}catch(h){!A&&!o.open&&!I.hidden&&F(h?.message||"Could not open the downloads folder.")}}),()=>{W=!0,U(),ae(),z(),o.open&&o.close()}}var an="/api/v1/backup/create",nn="Back up my data",rn="Creating backup…",sn="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",on="Backup failed: the backup could not be created.";function Vt(e={}){return ke(an,{...e,method:"POST",body:{}})}function lt(e){const n=Number(e);return Number.isInteger(n)&&n>0?n:0}function ct(e,n,t){return`${e} ${e===1?n:t}`}function ln(e){const n=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let r=`Backup saved: ${n} (${ct(lt(t.favorites),"favorite","favorites")}, ${ct(lt(t.playlists),"playlist","playlists")})`;const i=lt(t.favorites_skipped);return i&&(r+=`. ${ct(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),r}var pt=class extends Error{constructor(e){super(sn),this.name="BackupFlushError",this.cause=e}};async function cn({flush:e=st,create:n=Vt,suspend:t=It}={}){const r=t();try{let i;try{i=await e()}catch(f){throw new pt(f)}if(i?.saved!==!0)throw new pt(null);return await n()}finally{r()}}function dn(e){if(e instanceof pt)return e.message;const n=typeof e?.message=="string"?e.message.trim():"";return n?`Backup failed: ${n}`:on}function pn({button:e,status:n,openButton:t,flush:r=st,create:i=Vt,openFolder:f=ft,isDisposed:l=()=>!1}){let o=!1;t.hidden=!0;function m(S,q){n.textContent=S,n.dataset.state=q}async function p(){if(!o){o=!0,e.disabled=!0,e.textContent=rn,t.hidden=!0,m("","checking");try{const S=await cn({flush:r,create:i});if(l())return;m(ln(S),"ready"),t.hidden=!1}catch(S){if(l())return;m(dn(S),"error")}finally{o=!1,l()||(e.disabled=!1,e.textContent=nn)}}}async function w(){t.disabled=!0;try{await f()}catch(S){if(l())return;m(`The folder could not be opened: ${typeof S?.message=="string"&&S.message.trim()?S.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{p()}),t.addEventListener("click",()=>{w()}),{backUp:p,open:w}}var un={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},zt="0.2.94",fn="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",hn="Embedded MPV activates in the Windows desktop app.";function mn(){return`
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
            <span class="description" data-mpv-note hidden>${hn}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${fn}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function fe(e){return e?.installing===!0||e?.state==="installing"}function Bt(e,n,t,r){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(r))),n&&(n.style.width=r+"%")}function jt(e,n,t,r,i,f){const l=()=>fe(r())||["ready","checking"].includes(r()?.state);n.addEventListener("click",()=>{!n.disabled&&!l()&&i()},f);function o(m=!1){n.textContent=r()?.state==="ready"?e+" installed":"Install "+e,n.disabled=m||l(),t&&(t.disabled=n.disabled)}return o(!0),o}function gn(e,{isDisposed:n=()=>!1,onStatus:t}={}){const r=new AbortController,i=()=>r.signal.aborted||n(),f=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),o=e.querySelector("[data-mpv-detail]"),m=e.querySelector("[data-mpv-progress]"),p=e.querySelector("[data-mpv-progress-bar]"),w=e.querySelector("[data-mpv-destination]"),S=e.querySelector('[data-act="mpv-install"]'),q=e.querySelector('[data-act="mpv-cancel"]'),B=e.querySelector('[data-act="mpv-remove"]'),I=e.querySelector("[data-mpv-note]"),K=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!S||!K)return{destroy(){}};let v=0,x=null,ee=0,T=!1;function Q(g){return Math.max(0,Math.min(100,Math.round((Number(g?.progress)||0)*100)))}function j(g){if(i())return;x=g,t?.(g);const L=fe(g),ne=g?.cancel_requested===!0,oe=g?.state==="error";let ae="MPV not installed",le="missing";if(g?.state==="ready"?(ae=g.version?`MPV installed (${g.version})`:"MPV installed",le="ready"):L?(ae=ne?"Cancelling MPV installation...":`Installing MPV (${Q(g)}%)...`,le="installing"):g?.state==="cancelled"?(ae="MPV installation cancelled",le="cancelled"):oe&&(ae=g.error?.message||g.actionable_reason||"MPV could not be installed.",le="error"),l.textContent!==ae&&(l.textContent=ae),l.dataset.state=le,f){const Y=ne?"Cancelling MPV installation...":L?"Downloading the official Windows x86_64 build.":g?.state==="ready"?"MPV is ready for local video.":ae;f.textContent!==Y&&(f.textContent=Y)}o&&(o.textContent=[g?.version,g?.mpv_path].filter(Boolean).join(" | ")),Bt(m,p,L,Q(g)),te(),I&&(I.hidden=g?.embedded_supported!==!1),L&&!T&&W()}function te(){const g=fe(x);H(T),q&&(q.hidden=!g,q.disabled=T||x?.cancel_requested===!0),B&&(B.disabled=T||g||x?.managed!==!0||x?.state!=="ready"),w&&x?.state==="ready"&&x.managed&&["portable","user"].includes(x.source)&&(w.value=x.source)}function R(g){if(i())return;te(),fe(x)&&!T&&W();const L=g?.message||"MPV status could not be checked.";f&&(f.textContent=L),x?.state!=="ready"&&(l.textContent=L,l.dataset.state="error")}async function A(g=!1){if(T&&!g)return;const L=++ee;clearTimeout(v),v=0;try{const ne=await qa();!i()&&L===ee&&j(ne)}catch(ne){const oe=Ma();!i()&&L===ee&&(!x&&oe&&!g?j(oe):R(ne))}}function W(){clearTimeout(v),i()||(v=setTimeout(A,750))}async function $(g){if(!(T||i())){T=!0,++ee,clearTimeout(v),te();try{const L=await g();L&&j({embedded_supported:x?.embedded_supported,...L}),await A(!0)}catch(L){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(L?.code)?await A(!0):R(L)}finally{T=!1,i()||(te(),fe(x)&&W())}}}K.checked=we().settings.useMpvForLocalVideo!==!1,K.addEventListener("change",()=>G({useMpvForLocalVideo:K.checked}),{signal:r.signal});const H=jt("MPV",S,w,()=>x,()=>{const g=w?.value==="user"?"user":"portable";$(()=>Ta(g))},{signal:r.signal});return q?.addEventListener("click",()=>{fe(x)&&!q.disabled&&$(()=>Ra())},{signal:r.signal}),B?.addEventListener("click",()=>{B.disabled||x?.managed!==!0||x.state!=="ready"||$(async()=>{const g=await Pa(x.source);return pa("mpv-removed"),g})},{signal:r.signal}),A(),{refresh:A,destroy(){r.abort(),clearTimeout(v),v=0}}}function vn(){const e=we(),n=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${ka.map(({id:a,label:d})=>`<option value="${a}">${d}</option>`).join("")}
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
              ${va.map(a=>`<option value="${a}">${Ca[a]}</option>`).join("")}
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
              ${Yt.map(a=>`<option value="${a}">${la[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${St.label}</label>
              <span class="description">${St.description}</span>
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
            ${Object.entries(ra).map(([a,d])=>`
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
              <label for="settings-keep-awake">Keep monitor awake during playback</label>
              <span class="description" id="settings-keep-awake-hint">Keep your screen from sleeping while media or the Visualizer plays. Turn off to follow Windows display sleep (pair with the Sleep timer in the top bar for bedtime TV).</span>
            </div>
            <input id="settings-keep-awake" type="checkbox" class="switch" data-field="keepMonitorAwake" aria-describedby="settings-keep-awake-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-sleep-monitor-off">Turn off monitor when Sleep timer ends</label>
              <span class="description" id="settings-sleep-monitor-off-hint">After the Sleep timer fades out and pauses playback, immediately put the monitor to sleep.</span>
            </div>
            <input id="settings-sleep-monitor-off" type="checkbox" class="switch" data-field="sleepTimerTurnOffMonitor" aria-describedby="settings-sleep-monitor-off-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-volume-levelling">Volume levelling</label>
              <span class="description" id="settings-volume-levelling-hint">Evens out loudness between songs from your computer. Album keeps the loudness differences inside an album.</span>
            </div>
            <select id="settings-volume-levelling" data-field="volumeLevelling" aria-describedby="settings-volume-levelling-hint">
              ${Object.entries(ea).map(([a,d])=>`<option value="${a}">${d}</option>`).join("")}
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
          <div class="row" data-computer-lock-row>
            <div>
              <label>Computer media lock (PIN / password)</label>
              <span class="description" data-computer-lock-status>Off. Require a PIN or password to open or play files in the Computer tab.</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
              <button class="btn" type="button" data-act="computer-lock-set">Set PIN / password</button>
              <button class="btn" type="button" data-act="computer-lock-now" hidden>Lock now</button>
              <button class="btn" type="button" data-act="computer-lock-change" hidden>Change</button>
              <button class="btn" type="button" data-act="computer-lock-remove" hidden>Remove</button>
            </div>
          </div>
          <form class="row" data-computer-lock-form hidden novalidate style="flex-direction:column; align-items:stretch; gap:8px;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <input type="password" data-role="lock-current" autocomplete="off" placeholder="Current PIN or password" aria-label="Current PIN or password" hidden />
              <input type="password" data-role="lock-next" autocomplete="off" placeholder="New PIN or password (4+ chars)" aria-label="New PIN or password" />
              <input type="password" data-role="lock-confirm" autocomplete="off" placeholder="Confirm PIN or password" aria-label="Confirm PIN or password" />
            </div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
              <span class="description" data-role="lock-feedback" role="status" aria-live="polite"></span>
              <div style="display:flex; gap:6px;">
                <button class="btn" type="button" data-act="computer-lock-cancel">Cancel</button>
                <button class="btn btn-primary" type="submit" data-role="lock-save">Save lock</button>
              </div>
            </div>
          </form>
          <div class="row">
            <div>
              <label for="settings-best-stream">Pick the best stream</label>
              <div class="description" id="settings-best-stream-hint">
                When a station or channel lists several streams:
                <ul>
                  ${Lt.map(a=>`<li><strong>${xt[a]}</strong>: ${un[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Lt.map(a=>`<option value="${a}">${xt[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${Cn}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Ha.map(a=>`<option value="${a}">${Ga[a]}</option>`).join("")}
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
              Managed install: <strong>${yt}</strong> from
              <a href="https://github.com/${it}" target="_blank" rel="noreferrer">${it}</a>
              (${bt}). This GPL build is downloaded only after confirmation, verified against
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
        ${mn()}
        <section>
          <h3>Sources</h3>
          ${kt.map(a=>`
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
                    ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([a,d])=>`<label><input type="checkbox" name="type" value="${a}" checked /> ${d}</label>`).join("")}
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
              <span id="settings-station-images-note" class="description">${ba}</span>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${zt} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${kt.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const r=t.querySelector('select[data-field="theme"]');r.value=e.settings.theme,r.addEventListener("change",()=>G({theme:r.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>G({defaultMode:i.value}));const f=t.querySelector('select[data-field="libraryCardSize"]');f.value=Xt(e.settings.libraryCardSize),f.addEventListener("change",()=>G({libraryCardSize:f.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=e.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>G({hideFavoriteMoveButtons:l.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=oa(e.settings.tunerCardSize),o.addEventListener("change",()=>G({tunerCardSize:o.value}));const m=t.querySelectorAll("input[data-show-tab]"),p=t.querySelector('[data-act="processor-about"]');function w(a){for(const d of m)d.checked=dt(d.dataset.showTab,a);p.hidden=!dt("about",a)}w(e.settings);for(const a of m)a.disabled||a.addEventListener("change",()=>G({tabsShown:{...we().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const S=Be("settings-change",w),q=t.querySelector('input[data-field="tunerVisualizerBackground"]');let B=null;q&&(q.checked=e.settings.tunerVisualizerBackground===!0,q.addEventListener("change",()=>G({tunerVisualizerBackground:q.checked})),B=Be("settings-change",a=>{q.checked=a.tunerVisualizerBackground===!0}));const I=t.querySelector('input[data-field="soundMeter"]');I.checked=e.settings.soundMeter!==!1,I.addEventListener("change",()=>G({soundMeter:I.checked}));const K=t.querySelector('select[data-field="bestStreamMode"]');K.value=_t(e.settings),K.addEventListener("change",()=>G({bestStreamMode:_t({bestStreamMode:K.value})}));const v=t.querySelector('[data-field="browserVideoFullscreen"]');v?.addEventListener("change",()=>G({browserVideoFullscreen:v.value}));const x=t.querySelector('input[data-field="keepMonitorAwake"]');x?.addEventListener("change",()=>G({keepMonitorAwake:x.checked}));const ee=t.querySelector('input[data-field="sleepTimerTurnOffMonitor"]');ee?.addEventListener("change",()=>G({sleepTimerTurnOffMonitor:ee.checked}));const T=t.querySelector('[data-field="volumeLevelling"]'),Q=t.querySelector('[data-field="levellingPreamp"]'),j=t.querySelector("[data-levelling-preamp]"),te=t.querySelector("#night-mode"),R=t.querySelector("#night-schedule"),A=t.querySelector("#night-start"),W=t.querySelector("#night-end");te.addEventListener("change",()=>G(na(we().settings,te.checked))),R.addEventListener("change",()=>G({loudnessScheduleEnabled:R.checked,loudnessOverrideUntil:0}));for(const[a,d]of[[A,"loudnessScheduleStart"],[W,"loudnessScheduleEnd"]])a.addEventListener("change",()=>G({[d]:a.value,loudnessOverrideUntil:0}));const $=Be("loudness-change",a=>{te.checked=a});function H(a){v&&(v.value=a.browserVideoFullscreen),x&&(x.checked=a.keepMonitorAwake!==!1),ee&&(ee.checked=a.sleepTimerTurnOffMonitor===!0),te.checked=ta(a).enabled,R.checked=a.loudnessScheduleEnabled,A.value=a.loudnessScheduleStart,W.value=a.loudnessScheduleEnd,A.disabled=W.disabled=!R.checked,T.value=ga(a),Q.value=String(Qt(a)),j.hidden=T.value==="off"}H(e.settings);const g=Be("settings-change",H);T.addEventListener("change",()=>G({volumeLevelling:T.value})),Q.addEventListener("change",()=>G({levellingPreamp:Number(Q.value)})),En(t,e.settings);const L=t.querySelector('input[data-field="showTechnicalDetails"]');L.checked=e.settings.showTechnicalDetails===!0,L.addEventListener("change",()=>G({showTechnicalDetails:L.checked}));const ne=t.querySelector('input[data-field="showExplicitContent"]');ne.checked=e.settings.showExplicitContent===!0,ne.addEventListener("change",()=>aa(ne.checked));const oe=t.querySelector("[data-computer-lock-status]"),ae=t.querySelector('[data-act="computer-lock-set"]'),le=t.querySelector('[data-act="computer-lock-now"]'),Y=t.querySelector('[data-act="computer-lock-change"]'),U=t.querySelector('[data-act="computer-lock-remove"]'),D=t.querySelector("[data-computer-lock-form]"),z=D?.querySelector('[data-role="lock-current"]'),F=D?.querySelector('[data-role="lock-next"]'),O=D?.querySelector('[data-role="lock-confirm"]'),h=D?.querySelector('[data-role="lock-feedback"]'),C=D?.querySelector('[data-role="lock-save"]'),re=D?.querySelector('[data-act="computer-lock-cancel"]');let c="";function b(){c="",D&&(D.hidden=!0,z&&(z.value=""),F&&(F.value=""),O&&(O.value=""),h&&(h.textContent=""))}function E(a){if(!D)return;c=a,D.hidden=!1,z&&(z.value="",z.hidden=a==="set");const d=a==="set"||a==="change";F&&(F.value="",F.hidden=!d),O&&(O.value="",O.hidden=!d),C&&(C.textContent=a==="remove"?"Remove lock":a==="change"?"Update lock":"Save lock"),h&&(h.textContent=""),(a==="set"?F:z)?.focus?.()}function N(a=we().settings){if(!oe)return;const d=Kt(a),y=ia(a);oe.textContent=d?y?"Enabled (Locked). Enter your PIN or password in the Computer tab to unlock.":"Enabled (Unlocked for this session).":"Off. Require a PIN or password to open or play files in the Computer tab.",ae&&(ae.hidden=d),le&&(le.hidden=!d||y),Y&&(Y.hidden=!d),U&&(U.hidden=!d)}ae?.addEventListener("click",()=>E("set")),Y?.addEventListener("click",()=>E("change")),U?.addEventListener("click",()=>E("remove")),re?.addEventListener("click",b),le?.addEventListener("click",()=>{b(),sa(),N()}),D?.addEventListener("submit",async a=>{if(a.preventDefault(),!c||!C||C.disabled)return;const d=we().settings;if(h&&(h.textContent=""),(c==="change"||c==="remove")&&!await fa(z?.value||"",d.computerMediaLock)){h&&(h.textContent="Current PIN or password is incorrect."),z?.focus?.();return}if(c==="remove"){C.disabled=!0;try{G({computerMediaLock:null}),gt(null),b(),N()}finally{C.disabled=!1}return}const y=F?.value||"",ge=Wt(y);if(ge){h&&(h.textContent=ge),F?.focus?.();return}if(y!==(O?.value||"")){h&&(h.textContent="Entries do not match."),O?.focus?.();return}C.disabled=!0;try{const ze=await Sa(y);G({computerMediaLock:ze}),gt(ze),b(),N()}catch(ze){h&&(h.textContent=ze?.message||"Could not save PIN or password.")}finally{C.disabled=!1}}),N(e.settings);const he=Be(Zt,()=>N()),Re=Be("settings-change",a=>N(a)),Pe=t.querySelector('input[data-field="recordingEnabled"]');Pe.checked=e.settings.recordingEnabled!==!1;const Te=t.querySelector('select[data-field="recordingQuality"]');Te.value=e.settings.recordingQuality,Te.disabled=!Pe.checked,Pe.addEventListener("change",()=>{Te.disabled=!Pe.checked,G({recordingEnabled:Pe.checked})}),Te.addEventListener("change",()=>G({recordingQuality:Te.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>Gt(a.dataset.source,a.checked));const $e=t.querySelector("[data-ffmpeg-destination]"),Je=t.querySelector("[data-ffmpeg-summary]"),Ie=t.querySelector("[data-ffmpeg-state]"),Ue=t.querySelector("[data-ffmpeg-detail]"),ve=t.querySelector("[data-ffmpeg-progress]"),et=t.querySelector("[data-ffmpeg-progress-bar]"),Z=t.querySelector('[data-act="ffmpeg-install"]'),Ce=t.querySelector('[data-act="ffmpeg-repair"]'),De=t.querySelector('[data-act="ffmpeg-cancel"]'),Se=t.querySelector('[data-act="ffmpeg-remove"]'),We=t.querySelector("[data-ffmpeg-destination-note]"),Oe=t.querySelector("[data-runtime-portable]"),be=t.querySelector("[data-runtime-downloads]"),He=t.querySelector("[data-runtime-tools]"),de=t.querySelector("[data-runtime-writable]"),_e=t.querySelector('[data-act="open-downloads"]'),Me=t.querySelector("#settings-server-port"),me=t.querySelector('[data-act="save-server-port"]'),X=t.querySelector("[data-server-port-status]");let xe=0,Ae=0,se=null,ie=!1,ye=null,_=!1;const pe=gn(t,{isDisposed:()=>_,onStatus:a=>ye?.setMpvStatus(a)});function Le(){return $e.value}function Ge(a){const d=Le()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${yt} from ${it}?

Download size: ${bt}.
Destination: ${d}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function tt(a){if(_)return;window.clearTimeout(xe),se=a;const d=fe(a),y=a.cancel_requested===!0,ge=y&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);Ie.textContent!==ge&&(Ie.textContent=ge),Ie.dataset.state=a.state,Je.textContent=y?"Cancelling FFmpeg installation...":d&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",Ue.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),Bt(ve,et,d,Math.round((a.progress||0)*100)),Ve(),ye?.setFfmpegStatus(a),d&&!ie&&Ye()}function Ve(){const a=se,d=fe(a);at(ie),Ce.hidden=d||!["error","cancelled"].includes(a?.state),Ce.disabled=ie||Ce.hidden,De.hidden=!d,De.disabled=ie||a?.cancel_requested===!0,Se.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),Se.disabled=ie||d||Se.hidden,Se.hidden||($e.value=a.source)}function Ke(a){_||(Ve(),fe(se)&&!ie&&Ye(),se?.state!=="ready"&&(Ie.textContent="Unavailable",Ie.dataset.state="error"),Je.textContent=a?.message||"FFmpeg status could not be checked.")}async function Fe(a=!1){if(ie&&!a)return;const d=++Ae;window.clearTimeout(xe);try{const y=await Nt();!_&&d===Ae&&tt(y)}catch(y){!_&&d===Ae&&Ke(y)}}function Ye(){window.clearTimeout(xe),_||(xe=window.setTimeout(Fe,750))}async function Ne(a){if(!(ie||_)){ie=!0,++Ae,window.clearTimeout(xe),Ve();try{const d=await a();_||tt(d)}catch(d){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(d?.code)?await Fe(!0):_||Ke(d)}finally{ie=!1,_||(Ve(),fe(se)&&Ye())}}}const at=jt("FFmpeg",Z,$e,()=>se,()=>{confirm(Ge("Install"))&&Ne(()=>Ft(Le()))});Ce.addEventListener("click",()=>{Ce.disabled||Ce.hidden||confirm(Ge("Repair"))&&Ne(()=>Da(Le()))}),De.addEventListener("click",()=>{fe(se)&&!De.disabled&&Ne(()=>Rt())}),Se.addEventListener("click",()=>{const a=se?.source;!Se.disabled&&!Se.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&($e.value=a,Ne(()=>Ia(a)))}),me.addEventListener("click",async()=>{const a=Number(Me.value);if(!Number.isInteger(a)||a<1024||a>65535){X.textContent="Enter a whole port number from 1024 through 65535.",X.dataset.state="error",Me.focus();return}me.disabled=!0,X.textContent="Saving your profile and local server port…",X.dataset.state="checking";const d=It();try{await La();const y=await Oa(a),ge=Number(y?.next_launch_port);Me.value=Number.isInteger(ge)?String(ge):String(a),X.textContent=`Saved port ${Me.value}. Restart World Media to use it.`,X.dataset.state="ready"}catch(y){X.textContent=y?.message||"Local server port could not be saved.",X.dataset.state="error"}finally{d(),_||(me.disabled=!1)}}),Aa().then(a=>{if(_)return;Oe.textContent=a.portable_root,be.textContent=a.downloads_root,He.textContent=a.tools_root,de.textContent=a.portable_writable?"Portable writable":"Portable read-only",de.dataset.state=a.portable_writable?"ready":"error";const d=Number.isInteger(a.server_port)?a.server_port:null,y=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;y&&(Me.value=String(y)),d&&y?(X.textContent=d===y?`Using local port ${d}.`:`Using local port ${d}; port ${y} is saved for next launch.`,X.dataset.state="ready"):(X.textContent="Local server port unavailable.",X.dataset.state="error"),a.portable_writable?We.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(se?.state!=="ready"&&!ie&&!fe(se)&&($e.value="LocalAppData"),We.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{_||(Oe.textContent="Unavailable",be.textContent="Unavailable",He.textContent="Unavailable",de.textContent="Runtime status unavailable",de.dataset.state="error",We.textContent="Choose a destination; writability is verified before download.",X.textContent="Local server port unavailable.",X.dataset.state="error")}),_e.addEventListener("click",async()=>{_e.disabled=!0;try{if(await ft(),_)return;de.textContent="Downloads folder opened",de.dataset.state="ready"}catch(a){if(_)return;de.textContent=a?.message||"Downloads folder could not be opened",de.dataset.state="error"}finally{_||(_e.disabled=!1)}});const s=tn(t),u=Va(t,document);pn({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>_}),ma({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Jt()?[...we().favorites,...$t()].map(a=>a?.title):null,isDisposed:()=>_}),Fe();const k=wn({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>ke("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>ke("/api/v1/updates/status",{method:"GET"}),startDownload:()=>ke("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>ke("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:st,applyUpdate:()=>ke("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>_});k.refresh(),Sn({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:_a,onDone:()=>Xe(),isDisposed:()=>_});const P=t.querySelector("[data-cache-save]"),M=t.querySelector("[data-cache-refresh]"),ue=t.querySelector("[data-cache-age]"),V=t.querySelector("[data-cache-size]"),J=t.querySelector("[data-cache-status]"),qe=t.querySelector('[data-act="purge-cache"]'),Ze=[P,M,ue,V].filter(Boolean);for(const a of Ze)a.disabled=!0;let Ee=0;const Qe=a=>{const d=Number(a)||0;return d<1024?`${d} B`:d<1048576?`${(d/1024).toFixed(1)} KB`:`${(d/1048576).toFixed(1)} MB`},ot=(a,d="")=>{if(_||!a)return;const y=a.policy||{};P&&typeof y.save_caches=="boolean"&&(P.checked=y.save_caches),M&&y.catalog_refresh_hours!=null&&(M.value=String(y.catalog_refresh_hours)),M&&typeof y.save_caches=="boolean"&&(M.disabled=!y.save_caches),ue&&y.max_age_days!=null&&(ue.value=String(y.max_age_days)),V&&y.max_size_mb!=null&&(V.value=String(y.max_size_mb));const ge=`${Qe(a.total_bytes)} cached (App & artwork: ${Qe(a.app_cache_bytes)} · Browser: ${Qe(a.browser_cache_bytes)}).`;J&&(J.textContent=d?`${d} ${ge}`:ge),ye.syncSaveCachesState()},ht=async()=>{const a=++Ee;try{const d=await ke("/api/v1/cache/status");if(_||a!==Ee)return;for(const y of Ze)y.disabled=!1;ot(d)}catch{!_&&a===Ee&&J&&(J.textContent="Cache status unavailable.")}},nt=async()=>{const a=++Ee;try{const d=await ke("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!P?.checked,catalog_refresh_hours:Number(M?.value??6),max_age_days:Number(ue?.value||0),max_size_mb:Number(V?.value||0)}});if(_||a!==Ee)return;P?.checked||vt();const y=d?.removed_files>0?`Pruned ${d.removed_files} files (${Qe(d.freed_bytes)}).`:"Policy saved.";ot(d?.stats,y),ye.refresh()}catch{!_&&a===Ee&&J&&(J.textContent="Could not update cache settings.")}};P?.addEventListener("change",nt),M?.addEventListener("change",nt),ue?.addEventListener("change",nt),V?.addEventListener("change",nt),qe?.addEventListener("click",async()=>{if(!qe||qe.disabled)return;const a=++Ee;qe.disabled=!0,J&&(J.textContent="Purging disposable cache...");try{const d=await ke("/api/v1/cache/purge",{method:"POST",body:{}});if(_||a!==Ee)return;vt(),ye.refresh(),ot(d?.stats,`Purged ${d?.removed_files||0} files (${Qe(d?.freed_bytes||0)}).`)}catch{!_&&a===Ee&&J&&(J.textContent="Could not purge disposable cache.")}finally{_||(qe.disabled=!1)}}),ye=yn({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>pe.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>P?!!P.checked:!0,getDestination:()=>Le(),onFfmpegStatus:()=>{_||Fe()},onFinished:()=>{_||ht()},isDisposed:()=>_}),se&&ye.setFfmpegStatus(se),ht(),ye.refresh();const mt=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),Xe();return}if(a.key!=="Tab")return;const d=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(ze=>ze.getClientRects().length>0);if(!d.length)return;const y=d[0],ge=d[d.length-1];a.shiftKey&&document.activeElement===y?(a.preventDefault(),ge.focus()):!a.shiftKey&&document.activeElement===ge&&(a.preventDefault(),y.focus())};function Xe(){if(_)return;_=!0,s(),u(),k.destroy(),ye.destroy(),window.clearTimeout(xe),pe.destroy(),B?.(),S(),g(),$(),he(),Re();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",mt),n?.focus&&n.focus()}$a(t,Xe),t.querySelector('[data-act="close"]').addEventListener("click",Xe);let rt=!1;return t.addEventListener("pointerdown",a=>{rt=a.target!==t}),t.addEventListener("mousedown",a=>{rt=a.target!==t}),t.addEventListener("click",a=>{const d=rt;rt=!1,a.target===t&&!d&&Xe()}),document.addEventListener("keydown",mt),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var bn="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Pt="Could not check for updates right now. Try again later.",Mt='Enable "Save caches on disk" above before preparing your library.',Dn=750;function qt(e){if(!e||typeof e!="object")return"";const n=e.phase||"idle";if(n==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),r=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),f=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),m=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&m>0)return r>1?`Reading tags (${o.toLocaleString("en-US")} / ${m.toLocaleString("en-US")} files across ${r.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${m.toLocaleString("en-US")} files)...`;const p=i===1?"item":"items";if(r>1){if(f&&t<r){const S=t+1;return i>0?`Scanning folder ${S.toLocaleString("en-US")} of ${r.toLocaleString("en-US")} (${f}) - ${i.toLocaleString("en-US")} ${p} found...`:`Scanning folder ${S.toLocaleString("en-US")} of ${r.toLocaleString("en-US")} (${f})...`}const w=Math.min(t,r);return i>0?`Scanning local folders (${w.toLocaleString("en-US")} / ${r.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${p})...`:`Scanning local folders (${w.toLocaleString("en-US")} / ${r.toLocaleString("en-US")} folders)...`}if(r===1){if(f)return i>0?`Scanning local folders (${f}, ${i.toLocaleString("en-US")} ${p} found)...`:`Scanning local folders (${f})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${p} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${p} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(n==="artwork"){const t=Number(e.art_total||0),r=Number(e.art_done||0);return t>0?`Caching artwork (${r.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(n==="waveforms"){const t=Number(e.waveforms_total||0),r=Number(e.waveforms_done||0);return t>0?`Building waveforms (${r.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(n==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),r=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),f=t===1?"thumbnail":"thumbnails",l=r===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${f} and ${r.toLocaleString("en-US")} ${l}`;if(i>0&&(o+=` (${i.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return n==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":n==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":n==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function je(e,n){if(!e)return;const t=!!n;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function yn({startButton:e,cancelButton:n,progress:t,statusEl:r,metaEl:i=null,ffmpegBadge:f=null,ffmpegCheckEl:l=null,ffmpegLabelEl:o=null,mpvBadge:m=null,mpvCheckEl:p=null,mpvLabelEl:w=null,onMpvChange:S=null,doneScanBadge:q=null,doneArtworkBadge:B=null,doneWaveformsBadge:I=null,scanCheckEl:K=null,artworkCheckEl:v=null,waveformsCheckEl:x=null,stepEl:ee=null,isSaveCachesEnabled:T=()=>!0,getDestination:Q=()=>"portable",getFfmpegStatus:j=Nt,startFfmpegInstall:te=Ft,cancelFfmpegInstall:R=Rt,getPrecacheStatus:A=Wa,startPrecache:W=Ba,cancelPrecache:$=ja,onFfmpegStatus:H=null,onFinished:g=null,pollMs:L=750,ffmpegPollMs:ne=750,setTimer:oe=(Y,U)=>typeof window<"u"?window.setTimeout(Y,U):setTimeout(Y,U),clearTimer:ae=Y=>typeof window<"u"?window.clearTimeout(Y):clearTimeout(Y),isDisposed:le=()=>!1}={}){if(!e||!r)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let Y=!1,U=!1,D=!1,z=!1,F=!1,O=0,h=null,C=null,re=null,c=null,b=null;const E=l||f?.querySelector?.("[data-precache-ffmpeg-check]")||null,N=o||f?.querySelector?.("[data-precache-ffmpeg-label]")||null,he=q||i?.querySelector?.("[data-precache-done-scan]")||null,Re=B||i?.querySelector?.("[data-precache-done-artwork]")||null,Pe=I||i?.querySelector?.("[data-precache-done-waveforms]")||null,Te=K||he?.querySelector?.("[data-precache-scan-check]")||null,$e=v||Re?.querySelector?.("[data-precache-artwork-check]")||null,Je=x||Pe?.querySelector?.("[data-precache-waveforms-check]")||null,Ie=e.textContent||"Prepare library";let Ue=null,ve,et=!1;const Z=()=>Y||le();function Ce(){i&&je(i,!1)}function De(s){if(!s||typeof s!="object")return!1;const u=Number(s.art_total||0),k=Number(s.waveforms_total||0),P=Number(s.scan_folders_total||0),M=typeof s.message=="string"?s.message:"";return u===0&&k===0&&P===0&&/no saved local folders/i.test(M)}function Se(s){if(!s||typeof s!="object")return{scan:!1,artwork:!1,waveforms:!1};if(De(s))return{scan:!1,artwork:!1,waveforms:!1};const u=s.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(k=>typeof s[k]=="boolean"))return{scan:!!s.scan_completed,artwork:!!s.artwork_completed,waveforms:!!s.waveforms_completed};if(u==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(u==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(u==="done"){const k=Number(s.waveforms_total||0),P=typeof s.message=="string"?s.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(P)||k>0&&s.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function We(s,u){return u?"active":s?"ready":"pending"}function Oe(s,u,k,P){if(!s)return;const M=We(k,P);s.dataset.state=M,je(s,!1),u&&je(u,M!=="ready")}function be(s){if(Z())return;if(s&&typeof s=="object"){!z&&typeof s.ffmpeg_ready=="boolean"&&!C&&(s.ffmpeg_ready?me({state:"ready"}):_e("missing"));const M=Ue;if(Ue=s,typeof s.mpv_ready=="boolean"){const ue=s.running&&s.phase==="mpv";s.mpv_ready?et||de({state:"ready"},!1):ve!=="ready"&&(ue?de({state:"installing",progress:s.mpv_progress,cancel_requested:F},!1):M?.phase==="mpv"&&s.phase==="cancelled"?de({state:"cancelled"},!1):s.mpv_error&&ve!=="cancelled"?de({state:"error"},!1):ve||de({state:"missing"},!1)),(M?.phase!==s.phase&&(ue||M?.phase==="mpv")||M?.mpv_ready===!1&&s.mpv_ready)&&S?.()}}const u=s&&typeof s=="object"?s:Ue,k=Se(u),P=u&&typeof u=="object"&&u.phase||"";Oe(he,Te,k.scan,P==="scanning"),Oe(Re,$e,k.artwork,P==="artwork"),Oe(Pe,Je,k.waveforms,P==="waveforms"),Ce(),He(u)}function He(s){if(Z()||!e)return;const u=Se(s);!(s&&s.running)&&u.scan&&(!u.artwork||!u.waveforms||ve&&ve!=="ready")?e.textContent="Resume":e.textContent=Ie}function de(s,u=!0){Z()||!s||(u&&(et=!0),ve=s.state,Me("MPV",m,p,w,ve==="installing"&&s.cancel_requested?"cancelling":ve,s.progress),He(Ue))}function _e(s,u){Me("FFmpeg",f,E,N,s,u)}function Me(s,u,k,P,M,ue=0){if(Z()||!u)return;let V="pending",J=s,qe=!1;if(M==="ready")V="ready",J=s,qe=!0;else if(M==="installing"){const Ze=Math.round((Number(ue)||0)*100);V="active",J=Ze>0?`Installing ${s} (${Ze}%)...`:`Installing ${s}...`}else M==="cancelling"?(V="active",J="Cancelling "+s+" installation..."):M==="checking"?(V="active",J=`Checking ${s}...`):M==="cancelled"?J=s+" installation cancelled":M==="error"&&(V="error",J=`${s} install failed`);u.dataset.state=V,je(u,!1),je(k,!qe),P?P.textContent=J:u.textContent=J,Ce()}function me(s){Z()||!s||typeof s!="object"||(C=s.state,_e(s.state==="installing"&&s.cancel_requested?"cancelling":s.state||"missing",s.progress))}function X(){re!==null&&(ae(re),re=null)}function xe(){if(c!==null&&(ae(c),c=null),b){const s=b;b=null,s()}}function Ae(s){return new Promise(u=>{b=u,c=oe(()=>{c=null,b=null,u()},s)})}function se(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function ie(s,u){if(!t)return;t.hidden=!1;const k=Math.max(1,Number(u)||1),P=Math.max(0,Math.min(Number(s)||0,k));t.max=k,t.value=P,t.setAttribute("value",String(P))}function ye(){t&&(t.hidden=!0)}function _(){if(Z()||U)return;const s=!!T();e.disabled=!s,s?r.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(r.textContent="",delete r.dataset.state):(r.textContent=Mt,delete r.dataset.state)}function pe(s){Z()||(s?(e.disabled=!0,n&&(n.hidden=!1,n.disabled=F)):(F=!1,e.disabled=!T(),n&&(n.hidden=!0,n.disabled=!1),ye()))}function Le(s){if(Z()||!s)return;const u=!!s.running;U=u,be(s),r.textContent=qt(ve==="ready"?{...s,mpv_ready:!0}:s),s.phase==="error"?r.dataset.state="error":delete r.dataset.state,u?(pe(!0),s.phase==="mpv"&&s.mpv_progress>0?ie(Math.round(s.mpv_progress*100),100):s.phase==="scanning"?s.scan_phase==="reading"&&Number(s.scan_files_to_read)>0?ie(s.scan_files_read,s.scan_files_to_read):Number(s.scan_folders_total)>0&&Number(s.scan_folders_done)>0?ie(s.scan_folders_done,s.scan_folders_total):Number(s.total)>0&&Number(s.done)>0?ie(s.done,s.total):se():(s.phase==="artwork"||s.phase==="waveforms")&&Number(s.total)>0?ie(s.done,s.total):se(),Ge()):(X(),pe(!1),!T()&&s.phase==="idle"&&_(),(s.phase==="done"||s.phase==="cancelled"||s.phase==="error")&&g?.(s))}function Ge(){X(),!Z()&&(re=oe(()=>{re=null,tt()},L))}async function tt(){if(Z())return;const s=O;try{const u=await A();if(Z()||s!==O)return;Le(u)}catch(u){if(Z()||s!==O)return;U=!1,X(),be(null),pe(!1),r.textContent=u?.message||"Could not read library preparation status.",r.dataset.state="error"}}async function Ve(){if(Z()||(_(),U))return;const s=++O;try{const u=await A();if(Z()||s!==O||!u)return;u.running?Le(u):(be(u),r.textContent=qt(ve==="ready"?{...u,mpv_ready:!0}:u),u.phase==="error"?r.dataset.state="error":delete r.dataset.state,_())}catch{}}async function Ke(){if(U||Z())return;if(!T()){e.disabled=!0,r.textContent=Mt,r.dataset.state="error";return}const s=++O,u=()=>Z()||s!==O;U=!0,F=!1,z=!1,X(),pe(!0),se(),delete r.dataset.state,be(null),C!=="ready"&&_e("checking"),r.textContent="Checking FFmpeg...";try{D=!0;let k=await j();if(u())return;if(D=!1,k&&(me(k),H?.(k)),F){U=!1,pe(!1),r.textContent="Library preparation cancelled.";return}if(k?.state!=="ready"){if(z=!0,k?.state!=="installing"){if(r.textContent="Installing FFmpeg...",_e("installing",0),h=te(Q()).catch(M=>{if(M?.code==="INSTALL_ACTIVE")return j();throw M}),k=await h,h=null,u())return;k&&(me(k),H?.(k))}for(;!Z()&&!F&&k?.state==="installing";){const M=Math.round((Number(k.progress)||0)*100);if(me(k),M>0?(ie(M,100),r.textContent=`Installing FFmpeg (${M}%)...`):(se(),r.textContent="Installing FFmpeg..."),await Ae(ne),Z()||F)break;if(k=await j(),u())return;k&&(me(k),H?.(k))}if(u())return;if(z=!1,F||k?.state==="cancelled"){U=!1,pe(!1),r.textContent="Library preparation cancelled.";return}if(k?.state!=="ready"){U=!1,pe(!1),me({state:"error"}),r.textContent=k?.error?.message||k?.actionable_reason||"FFmpeg installation failed.",r.dataset.state="error";return}}if(F){U=!1,pe(!1),r.textContent="Library preparation cancelled.";return}se(),r.textContent="Preparing library...",h=W();const P=await h;if(h=null,u())return;Le(P)}catch(k){if(u())return;h=null,(D||z)&&C!=="ready"&&me({state:"error"}),D=!1,z=!1,U=!1,X(),be(null),pe(!1),r.textContent=k?.message||"Library preparation could not start.",r.dataset.state="error"}}async function Fe(){if(!U||Z()||F)return;const s=++O;F=!0,X(),xe(),n&&(n.disabled=!0),r.textContent="Cancelling...";try{if(D){D=!1,U=!1,_e(C||"pending"),pe(!1),r.textContent="Library preparation cancelled.";return}const u=z,k=h?await h:null,P=()=>Z()||s!==O;if(s!==O)return;if(u){let V=k;if(V?.state!=="ready"||fe(V))try{V=await R()}catch(J){if(J?.code!=="NO_ACTIVE_INSTALL")throw J;V=null}if(P())return;for((!V||fe(V)&&!V.cancel_requested)&&(V=await j());!P()&&V&&(me(V),H?.(V),!!fe(V));){if(await Ae(ne),P())return;V=await j()}if(!V&&!P())throw new Error("Could not read FFmpeg installation status.");if(P())return;U=!1,be(null),pe(!1),r.textContent="Library preparation cancelled.";return}const M=await $();if(P())return;M?.running?Ge():Le(M||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const ue=await Promise.allSettled([j(),S?.()]);!P()&&ue[0].status==="fulfilled"&&ue[0].value&&(me(ue[0].value),H?.(ue[0].value))}catch(u){if(Z()||s!==O)return;U=!1,be(null),pe(!1),r.textContent=u?.message||"Could not cancel library preparation.",r.dataset.state="error"}finally{s===O&&(h=null,z=!1)}}function Ye(){Y=!0,e.removeEventListener?.("click",Ne),n?.removeEventListener?.("click",at),X(),xe()}je(ee,!0),be(null);function Ne(){Ke()}function at(){Fe()}return e.addEventListener("click",Ne),n?.addEventListener("click",at),{start:Ke,cancel:Fe,refresh:Ve,syncSaveCachesState:_,setFfmpegStatus:me,setMpvStatus:de,destroy:Ye}}function kn(e,n){const t=(Number(e)||0)/1048576,r=(Number(n)||0)/1048576;return r>0?`${t.toFixed(1)} / ${r.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function wn({button:e,status:n,link:t,installButton:r=null,cancelButton:i=null,progress:f=null,check:l,getStatus:o=null,startDownload:m=null,cancelDownload:p=null,flushProfile:w=null,applyUpdate:S=null,pollMs:q=400,setTimer:B=(v,x)=>typeof window<"u"?window.setTimeout(v,x):setTimeout(v,x),clearTimer:I=v=>typeof window<"u"?window.clearTimeout(v):clearTimeout(v),isDisposed:K=()=>!1}){if(!e||!n)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const v=e.textContent;let x=!1,ee=!1,T=!1,Q=!1,j=null,te=null,R="",A=!1,W="download";const $=()=>x||K();function H(){te!==null&&(I(te),te=null)}function g(){f&&(f.hidden=!0)}function L(){f&&(f.hidden=!1,f.max=1,f.removeAttribute("value"))}function ne(c,b){if(!f)return;const E=Number(b)||0;if(E<=0){L();return}const N=Math.max(0,Math.min(Number(c)||0,E));f.hidden=!1,f.max=E,f.value=N,f.setAttribute("value",String(N))}function oe(c){!r||!c||(W="download",r.textContent=`Update to v${c}`,r.hidden=!1,r.disabled=!1)}function ae(c){!r||!c||(W="apply",r.textContent=`Restart & install v${c}`,r.hidden=!1,r.disabled=!1)}function le(){H(),!($()||typeof o!="function")&&(te=B(()=>{te=null,U()},q))}function Y(c){if($()||!c||typeof c!="object")return;const b=String(c.phase||"idle"),E=String(c.version||R||"");if(E&&(R=E),c.running||b==="checking"||b==="downloading"||b==="verifying"||b==="extracting"){T=!0,e.disabled=!0,r&&(r.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete n.dataset.state,b==="downloading"?(n.textContent=`${E?`Downloading v${E}`:"Downloading update"} (${kn(c.downloaded_bytes,c.total_bytes)})...`,Number(c.total_bytes)>0?ne(c.downloaded_bytes,c.total_bytes):L()):b==="verifying"?(n.textContent="Verifying SHA-256 checksum...",L()):b==="extracting"?(n.textContent=E?`Extracting v${E}...`:"Extracting update...",L()):(n.textContent=c.message||"Checking release metadata...",L()),le();return}if(T=!1,H(),g(),i&&(i.hidden=!0,i.disabled=!1),b==="ready"||c.ready){e.disabled=!1,n.textContent=`${E?`v${E}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,n.dataset.state="ok",ae(E||"latest");return}if(b==="applying"){Q=!0,e.disabled=!0,r&&(r.disabled=!0),i&&(i.disabled=!0),delete n.dataset.state,n.textContent=E?`Restarting to install v${E}...`:"Restarting to install update...";return}if(b==="cancelled"){e.disabled=!1,delete n.dataset.state,n.textContent=c.message||"Update download cancelled.",R&&A&&oe(R);return}b==="error"&&(e.disabled=!1,n.textContent=c.error||c.message||"Automatic update failed.",n.dataset.state="error",R&&A&&oe(R))}async function U(){if(!($()||typeof o!="function"))try{const c=await o();if($())return;Y(c)}catch(c){if($())return;T=!1,H(),g(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=c?.message||"Could not read update status.",n.dataset.state="error"}}async function D(){if(!($()||typeof o!="function"))try{const c=await o();if($()||!c)return;(c.running||c.ready||c.phase==="ready"||c.phase==="applying")&&Y(c)}catch{}}async function z(){if(!($()||ee||T||Q||typeof m!="function")){T=!0,H(),e.disabled=!0,r&&(r.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),L(),delete n.dataset.state,n.textContent=R?`Starting download for v${R}...`:"Starting update download...";try{const c=await m();if($())return;Y(c)}catch(c){if($())return;T=!1,H(),g(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=c?.message||"Could not start the update download.",n.dataset.state="error",R&&A&&oe(R)}}}async function F(){if(!($()||!T||Q||typeof p!="function")){H(),i&&(i.disabled=!0),n.textContent="Cancelling update...";try{const c=await p();if($())return;Y(c||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(c){if($())return;T=!1,g(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=c?.message||"Could not cancel the update download.",n.dataset.state="error"}}}async function O(){if($()||Q||typeof S!="function")return;Q=!0,H(),e.disabled=!0,r&&(r.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),g(),delete n.dataset.state;const c=R;n.textContent=c?`Restarting to install v${c}...`:"Restarting to install update...";try{typeof w=="function"&&await Promise.resolve().then(()=>w()).catch(()=>{});const b=await S();if($())return;b&&Y({...b,phase:"applying"})}catch(b){if($())return;Q=!1,e.disabled=!1,r&&(r.disabled=!1),n.textContent=b?.message||"Could not install the update.",n.dataset.state="error"}}function h(){H(),j?.abort(),j=null}function C(){x=!0,h()}async function re(){if(!(ee||T||Q||$())){ee=!0,j=new AbortController,e.disabled=!0,e.textContent="Checking...",n.textContent="Checking GitHub for the latest release...",delete n.dataset.state,t&&(t.hidden=!0),r&&(r.hidden=!0),i&&(i.hidden=!0),g();try{const c=await l({signal:j.signal});if($()||j?.signal.aborted)return;const b=c?.current_version||zt,E=c?.latest_version||"";if(c?.update_available&&E){R=E,A=c.can_self_update===!0;const N=`Update available: v${E} (you have v${b}).`;n.textContent=!A&&c.update_disabled_reason?`${N} ${c.update_disabled_reason}`:N,n.dataset.state="ok",t&&(t.href=typeof c.release_url=="string"&&c.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?c.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),r&&(A?oe(E):r.hidden=!0)}else E?(R="",A=!1,n.textContent=`You are up to date (v${b}).`,n.dataset.state="ok",r&&(r.hidden=!0)):(R="",A=!1,n.textContent=Pt,n.dataset.state="error")}catch{if($()||j?.signal.aborted)return;n.textContent=Pt,n.dataset.state="error"}finally{ee=!1,j=null,$()||(!T&&!Q&&(e.disabled=!1),e.textContent=v)}}}return e.addEventListener("click",()=>{re()}),r?.addEventListener("click",()=>{W==="apply"?O():z()}),i?.addEventListener("click",()=>{F()}),{run:re,refresh:D,download:z,cancelDownload:F,apply:O,cancel:h,destroy:C}}function Sn({button:e,status:n,confirmClear:t,clear:r,onDone:i,isDisposed:f=()=>!1}){const l=e.textContent;let o=!1;async function m(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",n.hidden=!0,n.textContent="";try{await r(),f()||i()}catch{if(f())return;n.textContent=bn,n.dataset.state="error",n.hidden=!1}finally{o=!1,f()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{m()}),{run:m}}var Cn="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",_n="The limit is from 2% to 80%.",xn=5e3,Ln=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function En(e,n,{save:t=G,openAbout:r=Pn,setTimer:i=(l,o)=>setTimeout(l,o),clearTimer:f=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),m=e.querySelector("[data-processor-limit-hint]"),p=e.querySelector("[data-processor-limit-hints]"),w=e.querySelector("[data-processor-limit-note]");let S=null;const q=()=>{S!==null&&f(S),S=null,p?.classList?.remove("is-noting"),w&&(w.textContent="")},B=()=>{w&&(S!==null&&f(S),p?.classList?.add("is-noting"),w.textContent=_n,S=i(()=>{S=null,q()},xn))};if(!l||!o)return;let I={processorUse:wt(n?.processorUse),processorLimit:Ct(n?.processorLimit)};const K=()=>{const v=Ka(I);l.value=v.level,o.value=String(v.limit),o.disabled=!v.readsUse,m&&(m.textContent=Ln[v.level])};K(),l.addEventListener("change",()=>{I={processorUse:wt(l.value),processorLimit:null},q(),t(I),K()}),o.addEventListener("change",()=>{const v=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(v)&&(v<2||v>80)?B():q(),I={...I,processorLimit:Ct(o.value)},t({processorLimit:I.processorLimit}),K()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",v=>{v.preventDefault(),r(e)})}function Pn(e){dt("about",we().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),Mn())}function Tt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function Mn(){const e=document.getElementById("about-processor-use");if(e){Tt(e);return}const n=document.getElementById("view-host");if(!n||typeof MutationObserver!="function")return;let t=0;const r=new MutationObserver(()=>{const f=document.getElementById("about-processor-use");f&&(i(),Tt(f))});function i(){r.disconnect(),clearTimeout(t)}r.observe(n,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function On(){const e=document.getElementById("modal-host")||document.body,n=e.querySelector?.("[data-settings-modal]");if(n){n.querySelector?.('[data-act="close"]')?.focus();return}const t=vn();e.appendChild(t),t._activate?.()}export{bn as CLEAR_CACHE_FAILED,hn as MPV_DESKTOP_NOTE,fn as MPV_LOCAL_VIDEO_HINT,Mt as PRECACHE_CACHE_DISABLED_NOTE,Dn as PRECACHE_POLL_MS,Ln as PROCESSOR_LIMIT_HINTS,xn as PROCESSOR_LIMIT_NOTE_MS,_n as PROCESSOR_LIMIT_RANGE_TEXT,Cn as PROCESSOR_USE_HINT,Pt as UPDATE_CHECK_FAILED,Sn as bindClearCache,yn as bindLibraryPrecache,gn as bindMpvSection,En as bindProcessorUse,jt as bindToolInstall,wn as bindUpdateCheck,qt as formatPrecacheStatus,mn as mpvSettingsSectionHtml,Pn as openProcessorAbout,On as openSettings};
