import{Ar as $t,Cr as Mt,G as At,Hi as Je,Ht as It,Ii as bt,Jt as Ft,Kt as Nt,O as Rt,Rs as Ut,Ti as Dt,Ut as Qe,W as Ot,Xi as Vt,_a as zt,b as Bt,d as jt,ei as Ht,g as _e,ga as Wt,ha as Ge,in as Gt,kr as Kt,la as Yt,n as Zt,ni as Qt,o as Xt,p as Jt,q as We,qt as ea,r as ta,s as aa,si as yt,t as na,ui as sa,va as kt,vi as ra,z as ae,zs as ia}from"./state-l4EtHNVq.js";import{n as nt}from"./sources-D-GTK74K.js";import{C as oa,D as et,E as wt,O as la,S as ca,T as da,W as st,Xt as pa,_ as rt,b as St,cn as ua,i as fa,ln as ha,on as ma,sn as ga,un as va,v as Ke,w as ba,x as Ct,y as it}from"./index-jAiZlW0w.js";import{t as ya}from"./shader-packs-panel-Ce85y9rX.js";import{r as we}from"./capture-client-DGJM5_jQ.js";import{t as ka}from"./item-model-CIm2N40l.js";import{Sn as wa,en as Sa,on as Ca}from"./visualizer-settings-4Qk3AWDR.js";import{n as ot}from"./tuner-background-DAnFWA5I.js";import{C as lt,b as ct,y as dt}from"./stream-quality-BCS7UeAR.js";import{d as pt,f as ut,n as _a,p as xa,r as La}from"./processor-budget-CxltLoGI.js";async function _t(e,{ensurePlaylists:n=!1}={}){return n&&await Je(e),!_e().favorites.length&&!bt().length?{}:(ra().loaded||await yt({request:e}),sa())}async function Ea(e,n=we){const t=e.include_images!==!1&&await _t(n,{ensurePlaylists:e.playlist_ids?.length!==0});return n("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function Pa(e){const n=e.needs_url===!0,t=n?"":new URL(e.stream_url).pathname.toLowerCase(),s=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:n?"":ka(t,s?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...n&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function ft(e){if(!e.ok)throw new Error(e.error);return e}function qa(e,n){const t=new Set(_e().favorites.map(p=>p.id)),s=[],o=[],f=[];for(const p of e.favorites){const y=p.destination_id;if(!y)throw new Error("The pack is missing a destination favorite ID.");t.has(y)||(s.push(Pa({...p,id:y})),t.add(y)),o.push([y,p.categories]),f.push([y,e.favorite_names?.[p.id]||p.custom_name])}const l=Xt(s,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");n.favorites=l.added,n.placeholders=s.filter(p=>p.needsUrl).length,n.favorites_skipped=e.favorites.length-l.added;const i=new Set(e.categories);for(const[,p]of o)for(const y of p)i.add(y);const h=ft(pa(i,o));n.categories=h.added,n.categories_skipped=h.skipped,n.names_skipped=ft(la(f)).skipped}async function Ta(e,n=we){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Jt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,s]=await Promise.all([fa(e),_t(n)]),{names:o}=Dt(),f=_e().favorites.filter(p=>!Bt(p)).map(p=>({id:p.id,title:p.title,stream_url:p.stream_url||p.streamUrl,effective_main:Yt(p).main,custom_name:o.get(p.id)||p.custom_name||""}));let l,i;const h=[];try{l=await n("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:f,picture_keys:s,favorite_room:Math.max(0,na-f.length)}}),i={...l.summary,favorites:0,placeholders:0,categories:0},qa(l,i)}catch(p){h.push(p?.message||"Media pack import failed.")}finally{const[p,y]=await Promise.allSettled([Je(n,{refresh:!0}),yt({request:n,afterCurrent:!0})]);p.status==="rejected"&&h.push("Could not refresh playlists."),y.status==="rejected"?h.push("Could not refresh station images."):y.value?.problem&&h.push("Could not refresh station images: "+y.value.problem),i&&zt()}if(h.length){const p=i?Lt({...l,summary:i}).replace(/\.?$/,". "):"";throw new Error(p+h.join(" "))}return{...l,placeholders:i.placeholders,summary:i}}var ce=(e,n,t=n+"s")=>e+" "+(e===1?n:t);function xt(e,n=!1){if(!e)return"";const t=[[e.playlists,"playlist"],[e.favorites,"favorite"],[e.categories,"category","categories"],[e.images,"image"]].filter(([s])=>s>0).map(s=>ce(...s));return t.length?(n?" Added ":" Included ")+t.join(", ")+".":n?" No new items were added.":" No items were included."}function Lt({name:e,summary:n}){return'Imported "'+e+'".'+xt(n,!0)}function $a(e,n){return n?"Private transfer only. Do not share this pack.":e.token_streams?'For a backup on your own devices, select "Include stream links with access tokens".':""}function Ma(e,n,t){const{summary:s={},playlist_results:o=[]}=n,f=[];function l(k,q){const R=document.createElement("li");R.className="is-"+k,R.textContent=q,f.push(R)}const i=s.placeholders??n.placeholders??0,h=s.favorites-i;if(h>0&&l("ok",ce(h,"favorite")+" ready to play"),i){const k=(n.placeholder_names||[]).slice(0,3),q=i-k.length,R=k.length?" - "+k.join(", ")+(q>0?" and "+q+" more":""):"";l("warn",ce(i,"favorite needs a stream URL","favorites need stream URLs")+R)}const p=t?" added":" included";s.categories&&l("ok",ce(s.categories,"category","categories")+p),s.images&&l("ok",ce(s.images,"station image")+p),n.local_favorites&&l("skipped",ce(n.local_favorites,"local file favorite")+" skipped (on this computer only)"),n.skipped_unsupported_favorites&&l("skipped",ce(n.skipped_unsupported_favorites,"favorite")+" skipped (unsupported links)");const y=(n.skipped_images||0)+(n.withheld_images||0);y&&l("skipped",ce(y,"image")+" skipped"),n.omitted_logos&&l("skipped",ce(n.omitted_logos,"station logo")+" skipped"),s.categories_skipped&&l("skipped",ce(s.categories_skipped,"category","categories")+" skipped (limit reached)"),s.names_skipped&&l("skipped",ce(s.names_skipped,"favorite name")+" skipped (limit reached)"),s.favorites_skipped&&l("skipped",ce(s.favorites_skipped,"favorite")+" skipped (already saved)"),o.length||(s.playlists&&l("ok",ce(s.playlists,"playlist")+p),s.playlists_skipped&&l("skipped",ce(s.playlists_skipped,"playlist")+" skipped (already saved)"));for(const{name:k,status:q,added:R,skipped:$,duplicate:H}of o){const v=k+" - ";q==="added"?l("ok",v+ce(R,"channel")+p):q==="partial"?l("warn",v+R+p+", "+$+" skipped (private or unsupported links)"):H?l("skipped",v+"skipped (already saved)"):l("skipped",v+($?ce($,"channel")+" skipped (private or unsupported links)":"skipped (no matching channels)"))}e.replaceChildren(...f),e.scrollTop=0}function Aa(e,{list:n=Je,flush:t=Ge,create:s=Ea,importFile:o=Ta,openFolder:f=et}={}){const l=e.querySelector("[data-media-packs]"),i=l.querySelector("dialog"),h=i.querySelector("form"),p=l.querySelector('[role="status"]'),y=p.querySelector("[data-pack-title]"),k=p.querySelector("[data-pack-details]"),q=p.querySelector("[data-pack-checklist]"),R=p.querySelector("[data-pack-notice]"),$=l.querySelector("[data-pack-folder]"),H=l.querySelector('input[type="file"]'),v=l.querySelector("[data-pack-export]"),x=l.querySelector("[data-pack-import]"),ne=h.querySelector(".pack-dialog-error"),T=h.querySelector(".pack-dialog-fields"),W=h.querySelector("[data-pack-progress]"),F=W.querySelector("[data-pack-elapsed]"),X=h.querySelector('[type="submit"]'),V=i.querySelector("[data-pack-cancel]");let M=!1,K=!1,L=!1,U=null,m,C;function Y(){U!==null&&clearInterval(U),U=null,W.hidden=!0,F.textContent=""}function se(){delete p.dataset.state,y.textContent=k.textContent=R.textContent="",q.replaceChildren()}function G(){p.dataset.state==="busy"&&se()}function ue(){i.isConnected&&l.isConnected||(Y(),G(),i.open&&i.close())}function Z(){const b=performance.now();W.hidden=!1,F.textContent="(0s)",U=setInterval(()=>{if(!i.isConnected||!l.isConnected)return ue();if(!i.open)return Y();F.textContent="("+Math.floor((performance.now()-b)/1e3)+"s)"},1e3),typeof MutationObserver=="function"&&i.ownerDocument&&(m=new MutationObserver(ue),m.observe(i.ownerDocument,{childList:!0,subtree:!0})),W.focus({preventScroll:!0})}function D(){L=!1,Y(),m?.disconnect(),m=void 0}function ie(b,E,J="",c="",g,P=!1){K||!l.isConnected||(p.dataset.state=b,y.textContent=E,k.textContent=J,R.textContent=c,g?Ma(q,g,P):q.replaceChildren(),!i.open&&(b==="success"||b==="error")&&p.scrollIntoView?.({block:"nearest"}))}function z(){C?.removeAttribute("aria-invalid"),C?.removeAttribute("aria-describedby"),C=void 0,ne.textContent=""}function B(b,E){if(!K){if(!i.open||!i.isConnected)return ie("error","Media Pack error",b);z(),ne.textContent=b,E?(C=E,E.setAttribute("aria-invalid","true"),E.setAttribute("aria-describedby",ne.id),E.focus()):ne.scrollIntoView?.({block:"nearest"})}}async function A(b){if(M||K)return;M=!0;const E=v.disabled,J=x.disabled;v.disabled=x.disabled=!0,$.hidden=!0,se(),z();try{await b()}catch(c){B(c?.message||"Media pack operation failed.")}finally{v.disabled=E,x.disabled=J,M=!1,G(),!K&&l.isConnected&&l.ownerDocument?.activeElement===p&&($.hidden?v:$).focus({preventScroll:!0})}}return v.addEventListener("click",()=>!i.open&&A(async()=>{ie("busy","Loading playlists...");const b=await n();if(K||!l.isConnected||!i.isConnected)return;const E=h.querySelector("[data-pack-playlists]"),J=new Map([...E.querySelectorAll("input")].map(g=>[g.value,g])),c=[];E.parentElement.hidden=!b.length;for(const g of b){const P=document.createElement("label"),I=document.createElement("input");I.type="checkbox",I.name="playlist",I.value=g.id;const le=J.get(g.id);I.checked=le?.checked??!0,I.disabled=le?.disabled??!1,P.append(I,document.createTextNode(g.name)),c.push(P)}E.replaceChildren(...c),h.elements.packName.value.trim()||(h.elements.packName.value=b.length===1&&b[0].name?.trim()||"My Media Pack"),G(),i.showModal(),h.elements.packName.focus()})),i.addEventListener("close",()=>{i.open||K||!l.isConnected||!i.isConnected||(Y(),z(),L?(ie("busy","Exporting media pack..."),p.focus({preventScroll:!0})):M||($.hidden?v:$).focus({preventScroll:!0}))}),i.addEventListener("cancel",b=>{X.disabled&&b.preventDefault()}),V.addEventListener("click",()=>{V.disabled||i.close()}),h.addEventListener("input",({target:b})=>{C&&b.name===C.name&&z()}),h.addEventListener("submit",b=>{if(b.preventDefault(),M||K||X.disabled||!i.open)return;const E=new FormData(h),J=String(E.get("packName")||"").trim();if(!J)return B("Enter a pack name.",h.elements.packName);const c=E.getAll("type");if(!c.length)return B("Choose at least one media type.",h.querySelector('[name="type"]'));A(async()=>{const g=Array.from(h.elements).filter(I=>!I.disabled),P=E.has("include_tokens");try{T.setAttribute("aria-busy","true");for(const ee of g)ee.disabled=!0;L=!0,Z();const I=await t();if(!I?.saved)throw new Error(I?.error?.message||"Could not save your latest profile before exporting.");const le=await s({name:J,description:E.get("description"),media_types:c,include_tokens:P,playlist_ids:E.getAll("playlist"),include_favorites:E.has("favorites"),include_images:E.has("images")});if(!le?.filename||!le.path)throw new Error("The app did not confirm where the pack was saved.");if(K||!l.isConnected)return;L=!1,i.open&&i.isConnected&&i.close(),$.hidden=!1,ie("success","Media Pack exported","Saved "+le.filename+" in Downloads."+xt(le.summary),$a(le,P),le)}finally{D();for(const I of g)I.disabled=!1;T.removeAttribute("aria-busy"),!K&&i.open&&i.isConnected&&X.focus({preventScroll:!0})}})}),x.addEventListener("click",()=>H.click()),H.addEventListener("change",()=>{const b=H.files[0];H.value="",b&&!i.open&&A(async()=>{ie("busy","Importing media pack...");const E=await o(b);ie("success","Media Pack imported",Lt(E),"",E,!0)})}),$.addEventListener("click",async()=>{try{await f()}catch(b){!M&&!i.open&&!$.hidden&&B(b?.message||"Could not open the downloads folder.")}}),()=>{K=!0,D(),G(),z(),i.open&&i.close()}}var Ia="/api/v1/backup/create",Fa="Back up my data",Na="Creating backup…",Ra="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Ua="Backup failed: the backup could not be created.";function Et(e={}){return we(Ia,{...e,method:"POST",body:{}})}function Ye(e){const n=Number(e);return Number.isInteger(n)&&n>0?n:0}function Ze(e,n,t){return`${e} ${e===1?n:t}`}function Da(e){const n=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let s=`Backup saved: ${n} (${Ze(Ye(t.favorites),"favorite","favorites")}, ${Ze(Ye(t.playlists),"playlist","playlists")})`;const o=Ye(t.favorites_skipped);return o&&(s+=`. ${Ze(o,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${o===1?"it":"them"} out`),s}var Xe=class extends Error{constructor(e){super(Ra),this.name="BackupFlushError",this.cause=e}};async function Oa({flush:e=Ge,create:n=Et,suspend:t=kt}={}){const s=t();try{let o;try{o=await e()}catch(f){throw new Xe(f)}if(o?.saved!==!0)throw new Xe(null);return await n()}finally{s()}}function Va(e){if(e instanceof Xe)return e.message;const n=typeof e?.message=="string"?e.message.trim():"";return n?`Backup failed: ${n}`:Ua}function za({button:e,status:n,openButton:t,flush:s=Ge,create:o=Et,openFolder:f=et,isDisposed:l=()=>!1}){let i=!1;t.hidden=!0;function h(k,q){n.textContent=k,n.dataset.state=q}async function p(){if(!i){i=!0,e.disabled=!0,e.textContent=Na,t.hidden=!0,h("","checking");try{const k=await Oa({flush:s,create:o});if(l())return;h(Da(k),"ready"),t.hidden=!1}catch(k){if(l())return;h(Va(k),"error")}finally{i=!1,l()||(e.disabled=!1,e.textContent=Fa)}}}async function y(){t.disabled=!0;try{await f()}catch(k){if(l())return;h(`The folder could not be opened: ${typeof k?.message=="string"&&k.message.trim()?k.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{p()}),t.addEventListener("click",()=>{y()}),{backUp:p,open:y}}var Ba={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Pt="0.2.84",ja="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",Ha="Embedded MPV activates in the Windows desktop app.";function Wa(){return`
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
        </section>`}function pe(e){return e?.installing===!0||e?.state==="installing"}function qt(e,n,t,s){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(s))),n&&(n.style.width=s+"%")}function Tt(e,n,t,s,o,f){const l=()=>pe(s())||["ready","checking"].includes(s()?.state);n.addEventListener("click",()=>{!n.disabled&&!l()&&o()},f);function i(h=!1){n.textContent=s()?.state==="ready"?e+" installed":"Install "+e,n.disabled=h||l(),t&&(t.disabled=n.disabled)}return i(!0),i}function Ga(e,{isDisposed:n=()=>!1,onStatus:t}={}){const s=new AbortController,o=()=>s.signal.aborted||n(),f=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),i=e.querySelector("[data-mpv-detail]"),h=e.querySelector("[data-mpv-progress]"),p=e.querySelector("[data-mpv-progress-bar]"),y=e.querySelector("[data-mpv-destination]"),k=e.querySelector('[data-act="mpv-install"]'),q=e.querySelector('[data-act="mpv-cancel"]'),R=e.querySelector('[data-act="mpv-remove"]'),$=e.querySelector("[data-mpv-note]"),H=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!k||!H)return{destroy(){}};let v=0,x=null,ne=0,T=!1;function W(m){return Math.max(0,Math.min(100,Math.round((Number(m?.progress)||0)*100)))}function F(m){if(o())return;x=m,t?.(m);const C=pe(m),Y=m?.cancel_requested===!0,se=m?.state==="error";let G="MPV not installed",ue="missing";if(m?.state==="ready"?(G=m.version?`MPV installed (${m.version})`:"MPV installed",ue="ready"):C?(G=Y?"Cancelling MPV installation...":`Installing MPV (${W(m)}%)...`,ue="installing"):m?.state==="cancelled"?(G="MPV installation cancelled",ue="cancelled"):se&&(G=m.error?.message||m.actionable_reason||"MPV could not be installed.",ue="error"),l.textContent!==G&&(l.textContent=G),l.dataset.state=ue,f){const Z=Y?"Cancelling MPV installation...":C?"Downloading the official Windows x86_64 build.":m?.state==="ready"?"MPV is ready for local video.":G;f.textContent!==Z&&(f.textContent=Z)}i&&(i.textContent=[m?.version,m?.mpv_path].filter(Boolean).join(" | ")),qt(h,p,C,W(m)),X(),$&&($.hidden=m?.embedded_supported!==!1),C&&!T&&K()}function X(){const m=pe(x);U(T),q&&(q.hidden=!m,q.disabled=T||x?.cancel_requested===!0),R&&(R.disabled=T||m||x?.managed!==!0||x?.state!=="ready"),y&&x?.state==="ready"&&x.managed&&["portable","user"].includes(x.source)&&(y.value=x.source)}function V(m){if(o())return;X(),pe(x)&&!T&&K();const C=m?.message||"MPV status could not be checked.";f&&(f.textContent=C),x?.state!=="ready"&&(l.textContent=C,l.dataset.state="error")}async function M(m=!1){if(T&&!m)return;const C=++ne;clearTimeout(v),v=0;try{const Y=await ua();!o()&&C===ne&&F(Y)}catch(Y){const se=ga();!o()&&C===ne&&(!x&&se&&!m?F(se):V(Y))}}function K(){clearTimeout(v),o()||(v=setTimeout(M,750))}async function L(m){if(!(T||o())){T=!0,++ne,clearTimeout(v),X();try{const C=await m();C&&F({embedded_supported:x?.embedded_supported,...C}),await M(!0)}catch(C){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(C?.code)?await M(!0):V(C)}finally{T=!1,o()||(X(),pe(x)&&K())}}}H.checked=_e().settings.useMpvForLocalVideo!==!1,H.addEventListener("change",()=>ae({useMpvForLocalVideo:H.checked}),{signal:s.signal});const U=Tt("MPV",k,y,()=>x,()=>{const m=y?.value==="user"?"user":"portable";L(()=>ha(m))},{signal:s.signal});return q?.addEventListener("click",()=>{pe(x)&&!q.disabled&&L(()=>ma())},{signal:s.signal}),R?.addEventListener("click",()=>{R.disabled||x?.managed!==!0||x.state!=="ready"||L(async()=>{const m=await va(x.source);return jt("mpv-removed"),m})},{signal:s.signal}),M(),{refresh:M,destroy(){s.abort(),clearTimeout(v),v=0}}}function Ka(){const e=_e(),n=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${Gt.map(({id:a,label:d})=>`<option value="${a}">${d}</option>`).join("")}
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
              ${Zt.map(a=>`<option value="${a}">${ta[a]}</option>`).join("")}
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
              ${Nt.map(a=>`<option value="${a}">${ea[a]}</option>`).join("")}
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
            ${Object.entries(It).map(([a,d])=>`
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
              ${Object.entries(Mt).map(([a,d])=>`<option value="${a}">${d}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,d)=>{const w=-12+d;return`<option value="${w}">${w>0?"+":""}${w} dB</option>`}).join("")}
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
              <span id="settings-station-images-note" class="description">${Ht}</span>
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
  `;const s=t.querySelector('select[data-field="theme"]');s.value=e.settings.theme,s.addEventListener("change",()=>ae({theme:s.value}));const o=t.querySelector('select[data-field="defaultMode"]');o.value=e.settings.defaultMode,o.addEventListener("change",()=>ae({defaultMode:o.value}));const f=t.querySelector('select[data-field="libraryCardSize"]');f.value=Rt(e.settings.libraryCardSize),f.addEventListener("change",()=>ae({libraryCardSize:f.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=e.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>ae({hideFavoriteMoveButtons:l.checked}));const i=t.querySelector('select[data-field="tunerCardSize"]');i.value=Ft(e.settings.tunerCardSize),i.addEventListener("change",()=>ae({tunerCardSize:i.value}));const h=t.querySelectorAll("input[data-show-tab]"),p=t.querySelector('[data-act="processor-about"]');function y(a){for(const d of h)d.checked=Qe(d.dataset.showTab,a);p.hidden=!Qe("about",a)}y(e.settings);for(const a of h)a.disabled||a.addEventListener("change",()=>ae({tabsShown:{..._e().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const k=We("settings-change",y),q=t.querySelector('input[data-field="tunerVisualizerBackground"]');let R=null;q&&(q.checked=e.settings.tunerVisualizerBackground===!0,q.addEventListener("change",()=>ae({tunerVisualizerBackground:q.checked})),R=We("settings-change",a=>{q.checked=a.tunerVisualizerBackground===!0}));const $=t.querySelector('input[data-field="soundMeter"]');$.checked=e.settings.soundMeter!==!1,$.addEventListener("change",()=>ae({soundMeter:$.checked}));const H=t.querySelector('select[data-field="bestStreamMode"]');H.value=lt(e.settings),H.addEventListener("change",()=>ae({bestStreamMode:lt({bestStreamMode:H.value})}));const v=t.querySelector('[data-field="volumeLevelling"]'),x=t.querySelector('[data-field="levellingPreamp"]'),ne=t.querySelector("[data-levelling-preamp]"),T=t.querySelector("#night-mode"),W=t.querySelector("#night-schedule"),F=t.querySelector("#night-start"),X=t.querySelector("#night-end");T.addEventListener("change",()=>ae(ia(_e().settings,T.checked))),W.addEventListener("change",()=>ae({loudnessScheduleEnabled:W.checked,loudnessOverrideUntil:0}));for(const[a,d]of[[F,"loudnessScheduleStart"],[X,"loudnessScheduleEnd"]])a.addEventListener("change",()=>ae({[d]:a.value,loudnessOverrideUntil:0}));const V=We("loudness-change",a=>{T.checked=a});function M(a){T.checked=Ut(a).enabled,W.checked=a.loudnessScheduleEnabled,F.value=a.loudnessScheduleStart,X.value=a.loudnessScheduleEnd,F.disabled=X.disabled=!W.checked,v.value=Kt(a),x.value=String($t(a)),ne.hidden=v.value==="off"}M(e.settings);const K=We("settings-change",M);v.addEventListener("change",()=>ae({volumeLevelling:v.value})),x.addEventListener("change",()=>ae({levellingPreamp:Number(x.value)})),sn(t,e.settings);const L=t.querySelector('input[data-field="showTechnicalDetails"]');L.checked=e.settings.showTechnicalDetails===!0,L.addEventListener("change",()=>ae({showTechnicalDetails:L.checked}));const U=t.querySelector('input[data-field="showExplicitContent"]');U.checked=e.settings.showExplicitContent===!0,U.addEventListener("change",()=>Ot(U.checked));const m=t.querySelector('input[data-field="recordingEnabled"]');m.checked=e.settings.recordingEnabled!==!1;const C=t.querySelector('select[data-field="recordingQuality"]');C.value=e.settings.recordingQuality,C.disabled=!m.checked,m.addEventListener("change",()=>{C.disabled=!m.checked,ae({recordingEnabled:m.checked})}),C.addEventListener("change",()=>ae({recordingQuality:C.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>At(a.dataset.source,a.checked));const Y=t.querySelector("[data-ffmpeg-destination]"),se=t.querySelector("[data-ffmpeg-summary]"),G=t.querySelector("[data-ffmpeg-state]"),ue=t.querySelector("[data-ffmpeg-detail]"),Z=t.querySelector("[data-ffmpeg-progress]"),D=t.querySelector("[data-ffmpeg-progress-bar]"),ie=t.querySelector('[data-act="ffmpeg-install"]'),z=t.querySelector('[data-act="ffmpeg-repair"]'),B=t.querySelector('[data-act="ffmpeg-cancel"]'),A=t.querySelector('[data-act="ffmpeg-remove"]'),b=t.querySelector("[data-ffmpeg-destination-note]"),E=t.querySelector("[data-runtime-portable]"),J=t.querySelector("[data-runtime-downloads]"),c=t.querySelector("[data-runtime-tools]"),g=t.querySelector("[data-runtime-writable]"),P=t.querySelector('[data-act="open-downloads"]'),I=t.querySelector("#settings-server-port"),le=t.querySelector('[data-act="save-server-port"]'),ee=t.querySelector("[data-server-port-status]");let Se=0,Ie=0,fe=null,me=!1,ye=null,_=!1;const ge=Ga(t,{isDisposed:()=>_,onStatus:a=>ye?.setMpvStatus(a)});function qe(){return Y.value}function j(a){const d=qe()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${it} from ${Ke}?

Download size: ${rt}.
Destination: ${d}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function De(a){if(_)return;window.clearTimeout(Se),fe=a;const d=pe(a),w=a.cancel_requested===!0,r=w&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);G.textContent!==r&&(G.textContent=r),G.dataset.state=a.state,se.textContent=w?"Cancelling FFmpeg installation...":d&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",ue.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),qt(Z,D,d,Math.round((a.progress||0)*100)),Fe(),ye?.setFfmpegStatus(a),d&&!me&&Te()}function Fe(){const a=fe,d=pe(a);Be(me),z.hidden=d||!["error","cancelled"].includes(a?.state),z.disabled=me||z.hidden,B.hidden=!d,B.disabled=me||a?.cancel_requested===!0,A.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),A.disabled=me||d||A.hidden,A.hidden||(Y.value=a.source)}function Oe(a){_||(Fe(),pe(fe)&&!me&&Te(),fe?.state!=="ready"&&(G.textContent="Unavailable",G.dataset.state="error"),se.textContent=a?.message||"FFmpeg status could not be checked.")}async function Ne(a=!1){if(me&&!a)return;const d=++Ie;window.clearTimeout(Se);try{const w=await Ct();!_&&d===Ie&&De(w)}catch(w){!_&&d===Ie&&Oe(w)}}function Te(){window.clearTimeout(Se),_||(Se=window.setTimeout(Ne,750))}async function ve(a){if(!(me||_)){me=!0,++Ie,window.clearTimeout(Se),Fe();try{const d=await a();_||De(d)}catch(d){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(d?.code)?await Ne(!0):_||Oe(d)}finally{me=!1,_||(Fe(),pe(fe)&&Te())}}}const Be=Tt("FFmpeg",ie,Y,()=>fe,()=>{confirm(j("Install"))&&ve(()=>wt(qe()))});z.addEventListener("click",()=>{z.disabled||z.hidden||confirm(j("Repair"))&&ve(()=>ba(qe()))}),B.addEventListener("click",()=>{pe(fe)&&!B.disabled&&ve(()=>St())}),A.addEventListener("click",()=>{const a=fe?.source;!A.disabled&&!A.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(Y.value=a,ve(()=>oa(a)))}),le.addEventListener("click",async()=>{const a=Number(I.value);if(!Number.isInteger(a)||a<1024||a>65535){ee.textContent="Enter a whole port number from 1024 through 65535.",ee.dataset.state="error",I.focus();return}le.disabled=!0,ee.textContent="Saving your profile and local server port…",ee.dataset.state="checking";const d=kt();try{await Wt();const w=await da(a),r=Number(w?.next_launch_port);I.value=Number.isInteger(r)?String(r):String(a),ee.textContent=`Saved port ${I.value}. Restart World Media to use it.`,ee.dataset.state="ready"}catch(w){ee.textContent=w?.message||"Local server port could not be saved.",ee.dataset.state="error"}finally{d(),_||(le.disabled=!1)}}),ca().then(a=>{if(_)return;E.textContent=a.portable_root,J.textContent=a.downloads_root,c.textContent=a.tools_root,g.textContent=a.portable_writable?"Portable writable":"Portable read-only",g.dataset.state=a.portable_writable?"ready":"error";const d=Number.isInteger(a.server_port)?a.server_port:null,w=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;w&&(I.value=String(w)),d&&w?(ee.textContent=d===w?`Using local port ${d}.`:`Using local port ${d}; port ${w} is saved for next launch.`,ee.dataset.state="ready"):(ee.textContent="Local server port unavailable.",ee.dataset.state="error"),a.portable_writable?b.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(fe?.state!=="ready"&&!me&&!pe(fe)&&(Y.value="LocalAppData"),b.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{_||(E.textContent="Unavailable",J.textContent="Unavailable",c.textContent="Unavailable",g.textContent="Runtime status unavailable",g.dataset.state="error",b.textContent="Choose a destination; writability is verified before download.",ee.textContent="Local server port unavailable.",ee.dataset.state="error")}),P.addEventListener("click",async()=>{P.disabled=!0;try{if(await et(),_)return;g.textContent="Downloads folder opened",g.dataset.state="ready"}catch(a){if(_)return;g.textContent=a?.message||"Downloads folder could not be opened",g.dataset.state="error"}finally{_||(P.disabled=!1)}});const xe=Aa(t),$e=ya(t,document);za({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>_}),Qt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Vt()?[..._e().favorites,...bt()].map(a=>a?.title):null,isDisposed:()=>_}),Ne();const Ve=Xa({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>we("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>we("/api/v1/updates/status",{method:"GET"}),startDownload:()=>we("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>we("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ge,applyUpdate:()=>we("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>_});Ve.refresh(),Ja({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:aa,onDone:()=>Me(),isDisposed:()=>_});const te=t.querySelector("[data-cache-save]"),de=t.querySelector("[data-cache-refresh]"),Le=t.querySelector("[data-cache-age]"),Ee=t.querySelector("[data-cache-size]"),oe=t.querySelector("[data-cache-status]"),be=t.querySelector('[data-act="purge-cache"]'),je=[te,de,Le,Ee].filter(Boolean);for(const a of je)a.disabled=!0;let he=0;const re=a=>{const d=Number(a)||0;return d<1024?`${d} B`:d<1048576?`${(d/1024).toFixed(1)} KB`:`${(d/1048576).toFixed(1)} MB`},Pe=(a,d="")=>{if(_||!a)return;const w=a.policy||{};te&&typeof w.save_caches=="boolean"&&(te.checked=w.save_caches),de&&w.catalog_refresh_hours!=null&&(de.value=String(w.catalog_refresh_hours)),de&&typeof w.save_caches=="boolean"&&(de.disabled=!w.save_caches),Le&&w.max_age_days!=null&&(Le.value=String(w.max_age_days)),Ee&&w.max_size_mb!=null&&(Ee.value=String(w.max_size_mb));const r=`${re(a.total_bytes)} cached (App & artwork: ${re(a.app_cache_bytes)} · Browser: ${re(a.browser_cache_bytes)}).`;oe&&(oe.textContent=d?`${d} ${r}`:r),ye.syncSaveCachesState()},ze=async()=>{const a=++he;try{const d=await we("/api/v1/cache/status");if(_||a!==he)return;for(const w of je)w.disabled=!1;Pe(d)}catch{!_&&a===he&&oe&&(oe.textContent="Cache status unavailable.")}},Re=async()=>{const a=++he;try{const d=await we("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!te?.checked,catalog_refresh_hours:Number(de?.value??6),max_age_days:Number(Le?.value||0),max_size_mb:Number(Ee?.value||0)}});if(_||a!==he)return;te?.checked||st();const w=d?.removed_files>0?`Pruned ${d.removed_files} files (${re(d.freed_bytes)}).`:"Policy saved.";Pe(d?.stats,w),ye.refresh()}catch{!_&&a===he&&oe&&(oe.textContent="Could not update cache settings.")}};te?.addEventListener("change",Re),de?.addEventListener("change",Re),Le?.addEventListener("change",Re),Ee?.addEventListener("change",Re),be?.addEventListener("click",async()=>{if(!be||be.disabled)return;const a=++he;be.disabled=!0,oe&&(oe.textContent="Purging disposable cache...");try{const d=await we("/api/v1/cache/purge",{method:"POST",body:{}});if(_||a!==he)return;st(),ye.refresh(),Pe(d?.stats,`Purged ${d?.removed_files||0} files (${re(d?.freed_bytes||0)}).`)}catch{!_&&a===he&&oe&&(oe.textContent="Could not purge disposable cache.")}finally{_||(be.disabled=!1)}}),ye=Za({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>ge.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>te?!!te.checked:!0,getDestination:()=>qe(),onFfmpegStatus:()=>{_||Ne()},onFinished:()=>{_||ze()},isDisposed:()=>_}),fe&&ye.setFfmpegStatus(fe),ze(),ye.refresh();const He=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),Me();return}if(a.key!=="Tab")return;const d=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(u=>u.getClientRects().length>0);if(!d.length)return;const w=d[0],r=d[d.length-1];a.shiftKey&&document.activeElement===w?(a.preventDefault(),r.focus()):!a.shiftKey&&document.activeElement===r&&(a.preventDefault(),w.focus())};function Me(){if(_)return;_=!0,xe(),$e(),Ve.destroy(),ye.destroy(),window.clearTimeout(Se),ge.destroy(),R?.(),k(),K(),V();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",He),n?.focus&&n.focus()}t.querySelector('[data-act="close"]').addEventListener("click",Me);let Ae=!1;return t.addEventListener("pointerdown",a=>{Ae=a.target!==t}),t.addEventListener("mousedown",a=>{Ae=a.target!==t}),t.addEventListener("click",a=>{const d=Ae;Ae=!1,a.target===t&&!d&&Me()}),document.addEventListener("keydown",He),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Ya="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",ht="Could not check for updates right now. Try again later.",mt='Enable "Save caches on disk" above before preparing your library.',bn=750;function gt(e){if(!e||typeof e!="object")return"";const n=e.phase||"idle";if(n==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),s=Math.max(0,Number(e.scan_folders_total||0)),o=Math.max(0,Number(e.scan_items_found||0)),f=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",i=Math.max(0,Number(e.scan_files_read||0)),h=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&h>0)return s>1?`Reading tags (${i.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files across ${s.toLocaleString("en-US")} folders)...`:`Reading tags (${i.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files)...`;const p=o===1?"item":"items";if(s>1){if(f&&t<s){const k=t+1;return o>0?`Scanning folder ${k.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${f}) - ${o.toLocaleString("en-US")} ${p} found...`:`Scanning folder ${k.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${f})...`}const y=Math.min(t,s);return o>0?`Scanning local folders (${y.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders, ${o.toLocaleString("en-US")} ${p})...`:`Scanning local folders (${y.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders)...`}if(s===1){if(f)return o>0?`Scanning local folders (${f}, ${o.toLocaleString("en-US")} ${p} found)...`:`Scanning local folders (${f})...`;if(o>0)return`Scanning local folders (${o.toLocaleString("en-US")} ${p} found)...`}else if(o>0)return`Scanning local folders (${o.toLocaleString("en-US")} ${p} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(n==="artwork"){const t=Number(e.art_total||0),s=Number(e.art_done||0);return t>0?`Caching artwork (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(n==="waveforms"){const t=Number(e.waveforms_total||0),s=Number(e.waveforms_done||0);return t>0?`Building waveforms (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(n==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),s=Number(e.waveforms_cached||0),o=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),f=t===1?"thumbnail":"thumbnails",l=s===1?"waveform":"waveforms";let i=`Ready -- cached ${t.toLocaleString("en-US")} ${f} and ${s.toLocaleString("en-US")} ${l}`;if(o>0&&(i+=` (${o.toLocaleString("en-US")} already cached)`),i+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))i+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return i}return n==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":n==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":n==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function Ue(e,n){if(!e)return;const t=!!n;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function Za({startButton:e,cancelButton:n,progress:t,statusEl:s,metaEl:o=null,ffmpegBadge:f=null,ffmpegCheckEl:l=null,ffmpegLabelEl:i=null,mpvBadge:h=null,mpvCheckEl:p=null,mpvLabelEl:y=null,onMpvChange:k=null,doneScanBadge:q=null,doneArtworkBadge:R=null,doneWaveformsBadge:$=null,scanCheckEl:H=null,artworkCheckEl:v=null,waveformsCheckEl:x=null,stepEl:ne=null,isSaveCachesEnabled:T=()=>!0,getDestination:W=()=>"portable",getFfmpegStatus:F=Ct,startFfmpegInstall:X=wt,cancelFfmpegInstall:V=St,getPrecacheStatus:M=Ca,startPrecache:K=wa,cancelPrecache:L=Sa,onFfmpegStatus:U=null,onFinished:m=null,pollMs:C=750,ffmpegPollMs:Y=750,setTimer:se=(Z,D)=>typeof window<"u"?window.setTimeout(Z,D):setTimeout(Z,D),clearTimer:G=Z=>typeof window<"u"?window.clearTimeout(Z):clearTimeout(Z),isDisposed:ue=()=>!1}={}){if(!e||!s)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let Z=!1,D=!1,ie=!1,z=!1,B=!1,A=0,b=null,E=null,J=null,c=null,g=null;const P=l||f?.querySelector?.("[data-precache-ffmpeg-check]")||null,I=i||f?.querySelector?.("[data-precache-ffmpeg-label]")||null,le=q||o?.querySelector?.("[data-precache-done-scan]")||null,ee=R||o?.querySelector?.("[data-precache-done-artwork]")||null,Se=$||o?.querySelector?.("[data-precache-done-waveforms]")||null,Ie=H||le?.querySelector?.("[data-precache-scan-check]")||null,fe=v||ee?.querySelector?.("[data-precache-artwork-check]")||null,me=x||Se?.querySelector?.("[data-precache-waveforms-check]")||null,ye=e.textContent||"Prepare library";let _=null,ge,qe=!1;const j=()=>Z||ue();function De(){o&&Ue(o,!1)}function Fe(r){if(!r||typeof r!="object")return!1;const u=Number(r.art_total||0),S=Number(r.waveforms_total||0),O=Number(r.scan_folders_total||0),N=typeof r.message=="string"?r.message:"";return u===0&&S===0&&O===0&&/no saved local folders/i.test(N)}function Oe(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(Fe(r))return{scan:!1,artwork:!1,waveforms:!1};const u=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(S=>typeof r[S]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(u==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(u==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(u==="done"){const S=Number(r.waveforms_total||0),O=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(O)||S>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function Ne(r,u){return u?"active":r?"ready":"pending"}function Te(r,u,S,O){if(!r)return;const N=Ne(S,O);r.dataset.state=N,Ue(r,!1),u&&Ue(u,N!=="ready")}function ve(r){if(j())return;if(r&&typeof r=="object"){!z&&typeof r.ffmpeg_ready=="boolean"&&!E&&(r.ffmpeg_ready?te({state:"ready"}):$e("missing"));const N=_;if(_=r,typeof r.mpv_ready=="boolean"){const Ce=r.running&&r.phase==="mpv";r.mpv_ready?qe||xe({state:"ready"},!1):ge!=="ready"&&(Ce?xe({state:"installing",progress:r.mpv_progress,cancel_requested:B},!1):N?.phase==="mpv"&&r.phase==="cancelled"?xe({state:"cancelled"},!1):r.mpv_error&&ge!=="cancelled"?xe({state:"error"},!1):ge||xe({state:"missing"},!1)),(N?.phase!==r.phase&&(Ce||N?.phase==="mpv")||N?.mpv_ready===!1&&r.mpv_ready)&&k?.()}}const u=r&&typeof r=="object"?r:_,S=Oe(u),O=u&&typeof u=="object"&&u.phase||"";Te(le,Ie,S.scan,O==="scanning"),Te(ee,fe,S.artwork,O==="artwork"),Te(Se,me,S.waveforms,O==="waveforms"),De(),Be(u)}function Be(r){if(j()||!e)return;const u=Oe(r);!(r&&r.running)&&u.scan&&(!u.artwork||!u.waveforms||ge&&ge!=="ready")?e.textContent="Resume":e.textContent=ye}function xe(r,u=!0){j()||!r||(u&&(qe=!0),ge=r.state,Ve("MPV",h,p,y,ge==="installing"&&r.cancel_requested?"cancelling":ge,r.progress),Be(_))}function $e(r,u){Ve("FFmpeg",f,P,I,r,u)}function Ve(r,u,S,O,N,Ce=0){if(j()||!u)return;let Q="pending",ke=r,tt=!1;if(N==="ready")Q="ready",ke=r,tt=!0;else if(N==="installing"){const at=Math.round((Number(Ce)||0)*100);Q="active",ke=at>0?`Installing ${r} (${at}%)...`:`Installing ${r}...`}else N==="cancelling"?(Q="active",ke="Cancelling "+r+" installation..."):N==="checking"?(Q="active",ke=`Checking ${r}...`):N==="cancelled"?ke=r+" installation cancelled":N==="error"&&(Q="error",ke=`${r} install failed`);u.dataset.state=Q,Ue(u,!1),Ue(S,!tt),O?O.textContent=ke:u.textContent=ke,De()}function te(r){j()||!r||typeof r!="object"||(E=r.state,$e(r.state==="installing"&&r.cancel_requested?"cancelling":r.state||"missing",r.progress))}function de(){J!==null&&(G(J),J=null)}function Le(){if(c!==null&&(G(c),c=null),g){const r=g;g=null,r()}}function Ee(r){return new Promise(u=>{g=u,c=se(()=>{c=null,g=null,u()},r)})}function oe(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function be(r,u){if(!t)return;t.hidden=!1;const S=Math.max(1,Number(u)||1),O=Math.max(0,Math.min(Number(r)||0,S));t.max=S,t.value=O,t.setAttribute("value",String(O))}function je(){t&&(t.hidden=!0)}function he(){if(j()||D)return;const r=!!T();e.disabled=!r,r?s.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(s.textContent="",delete s.dataset.state):(s.textContent=mt,delete s.dataset.state)}function re(r){j()||(r?(e.disabled=!0,n&&(n.hidden=!1,n.disabled=B)):(B=!1,e.disabled=!T(),n&&(n.hidden=!0,n.disabled=!1),je()))}function Pe(r){if(j()||!r)return;const u=!!r.running;D=u,ve(r),s.textContent=gt(ge==="ready"?{...r,mpv_ready:!0}:r),r.phase==="error"?s.dataset.state="error":delete s.dataset.state,u?(re(!0),r.phase==="mpv"&&r.mpv_progress>0?be(Math.round(r.mpv_progress*100),100):r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?be(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?be(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?be(r.done,r.total):oe():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?be(r.done,r.total):oe(),ze()):(de(),re(!1),!T()&&r.phase==="idle"&&he(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&m?.(r))}function ze(){de(),!j()&&(J=se(()=>{J=null,Re()},C))}async function Re(){if(j())return;const r=A;try{const u=await M();if(j()||r!==A)return;Pe(u)}catch(u){if(j()||r!==A)return;D=!1,de(),ve(null),re(!1),s.textContent=u?.message||"Could not read library preparation status.",s.dataset.state="error"}}async function He(){if(j()||(he(),D))return;const r=++A;try{const u=await M();if(j()||r!==A||!u)return;u.running?Pe(u):(ve(u),s.textContent=gt(ge==="ready"?{...u,mpv_ready:!0}:u),u.phase==="error"?s.dataset.state="error":delete s.dataset.state,he())}catch{}}async function Me(){if(D||j())return;if(!T()){e.disabled=!0,s.textContent=mt,s.dataset.state="error";return}const r=++A,u=()=>j()||r!==A;D=!0,B=!1,z=!1,de(),re(!0),oe(),delete s.dataset.state,ve(null),E!=="ready"&&$e("checking"),s.textContent="Checking FFmpeg...";try{ie=!0;let S=await F();if(u())return;if(ie=!1,S&&(te(S),U?.(S)),B){D=!1,re(!1),s.textContent="Library preparation cancelled.";return}if(S?.state!=="ready"){if(z=!0,S?.state!=="installing"){if(s.textContent="Installing FFmpeg...",$e("installing",0),b=X(W()).catch(N=>{if(N?.code==="INSTALL_ACTIVE")return F();throw N}),S=await b,b=null,u())return;S&&(te(S),U?.(S))}for(;!j()&&!B&&S?.state==="installing";){const N=Math.round((Number(S.progress)||0)*100);if(te(S),N>0?(be(N,100),s.textContent=`Installing FFmpeg (${N}%)...`):(oe(),s.textContent="Installing FFmpeg..."),await Ee(Y),j()||B)break;if(S=await F(),u())return;S&&(te(S),U?.(S))}if(u())return;if(z=!1,B||S?.state==="cancelled"){D=!1,re(!1),s.textContent="Library preparation cancelled.";return}if(S?.state!=="ready"){D=!1,re(!1),te({state:"error"}),s.textContent=S?.error?.message||S?.actionable_reason||"FFmpeg installation failed.",s.dataset.state="error";return}}if(B){D=!1,re(!1),s.textContent="Library preparation cancelled.";return}oe(),s.textContent="Preparing library...",b=K();const O=await b;if(b=null,u())return;Pe(O)}catch(S){if(u())return;b=null,(ie||z)&&E!=="ready"&&te({state:"error"}),ie=!1,z=!1,D=!1,de(),ve(null),re(!1),s.textContent=S?.message||"Library preparation could not start.",s.dataset.state="error"}}async function Ae(){if(!D||j()||B)return;const r=++A;B=!0,de(),Le(),n&&(n.disabled=!0),s.textContent="Cancelling...";try{if(ie){ie=!1,D=!1,$e(E||"pending"),re(!1),s.textContent="Library preparation cancelled.";return}const u=z,S=b?await b:null,O=()=>j()||r!==A;if(r!==A)return;if(u){let Q=S;if(Q?.state!=="ready"||pe(Q))try{Q=await V()}catch(ke){if(ke?.code!=="NO_ACTIVE_INSTALL")throw ke;Q=null}if(O())return;for((!Q||pe(Q)&&!Q.cancel_requested)&&(Q=await F());!O()&&Q&&(te(Q),U?.(Q),!!pe(Q));){if(await Ee(Y),O())return;Q=await F()}if(!Q&&!O())throw new Error("Could not read FFmpeg installation status.");if(O())return;D=!1,ve(null),re(!1),s.textContent="Library preparation cancelled.";return}const N=await L();if(O())return;N?.running?ze():Pe(N||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const Ce=await Promise.allSettled([F(),k?.()]);!O()&&Ce[0].status==="fulfilled"&&Ce[0].value&&(te(Ce[0].value),U?.(Ce[0].value))}catch(u){if(j()||r!==A)return;D=!1,ve(null),re(!1),s.textContent=u?.message||"Could not cancel library preparation.",s.dataset.state="error"}finally{r===A&&(b=null,z=!1)}}function a(){Z=!0,e.removeEventListener?.("click",d),n?.removeEventListener?.("click",w),de(),Le()}Ue(ne,!0),ve(null);function d(){Me()}function w(){Ae()}return e.addEventListener("click",d),n?.addEventListener("click",w),{start:Me,cancel:Ae,refresh:He,syncSaveCachesState:he,setFfmpegStatus:te,setMpvStatus:xe,destroy:a}}function Qa(e,n){const t=(Number(e)||0)/1048576,s=(Number(n)||0)/1048576;return s>0?`${t.toFixed(1)} / ${s.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function Xa({button:e,status:n,link:t,installButton:s=null,cancelButton:o=null,progress:f=null,check:l,getStatus:i=null,startDownload:h=null,cancelDownload:p=null,flushProfile:y=null,applyUpdate:k=null,pollMs:q=400,setTimer:R=(v,x)=>typeof window<"u"?window.setTimeout(v,x):setTimeout(v,x),clearTimer:$=v=>typeof window<"u"?window.clearTimeout(v):clearTimeout(v),isDisposed:H=()=>!1}){if(!e||!n)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const v=e.textContent;let x=!1,ne=!1,T=!1,W=!1,F=null,X=null,V="",M=!1,K="download";const L=()=>x||H();function U(){X!==null&&($(X),X=null)}function m(){f&&(f.hidden=!0)}function C(){f&&(f.hidden=!1,f.max=1,f.removeAttribute("value"))}function Y(c,g){if(!f)return;const P=Number(g)||0;if(P<=0){C();return}const I=Math.max(0,Math.min(Number(c)||0,P));f.hidden=!1,f.max=P,f.value=I,f.setAttribute("value",String(I))}function se(c){!s||!c||(K="download",s.textContent=`Update to v${c}`,s.hidden=!1,s.disabled=!1)}function G(c){!s||!c||(K="apply",s.textContent=`Restart & install v${c}`,s.hidden=!1,s.disabled=!1)}function ue(){U(),!(L()||typeof i!="function")&&(X=R(()=>{X=null,D()},q))}function Z(c){if(L()||!c||typeof c!="object")return;const g=String(c.phase||"idle"),P=String(c.version||V||"");if(P&&(V=P),c.running||g==="checking"||g==="downloading"||g==="verifying"||g==="extracting"){T=!0,e.disabled=!0,s&&(s.hidden=!0),o&&(o.hidden=!1,o.disabled=!1),delete n.dataset.state,g==="downloading"?(n.textContent=`${P?`Downloading v${P}`:"Downloading update"} (${Qa(c.downloaded_bytes,c.total_bytes)})...`,Number(c.total_bytes)>0?Y(c.downloaded_bytes,c.total_bytes):C()):g==="verifying"?(n.textContent="Verifying SHA-256 checksum...",C()):g==="extracting"?(n.textContent=P?`Extracting v${P}...`:"Extracting update...",C()):(n.textContent=c.message||"Checking release metadata...",C()),ue();return}if(T=!1,U(),m(),o&&(o.hidden=!0,o.disabled=!1),g==="ready"||c.ready){e.disabled=!1,n.textContent=`${P?`v${P}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,n.dataset.state="ok",G(P||"latest");return}if(g==="applying"){W=!0,e.disabled=!0,s&&(s.disabled=!0),o&&(o.disabled=!0),delete n.dataset.state,n.textContent=P?`Restarting to install v${P}...`:"Restarting to install update...";return}if(g==="cancelled"){e.disabled=!1,delete n.dataset.state,n.textContent=c.message||"Update download cancelled.",V&&M&&se(V);return}g==="error"&&(e.disabled=!1,n.textContent=c.error||c.message||"Automatic update failed.",n.dataset.state="error",V&&M&&se(V))}async function D(){if(!(L()||typeof i!="function"))try{const c=await i();if(L())return;Z(c)}catch(c){if(L())return;T=!1,U(),m(),e.disabled=!1,o&&(o.hidden=!0),n.textContent=c?.message||"Could not read update status.",n.dataset.state="error"}}async function ie(){if(!(L()||typeof i!="function"))try{const c=await i();if(L()||!c)return;(c.running||c.ready||c.phase==="ready"||c.phase==="applying")&&Z(c)}catch{}}async function z(){if(!(L()||ne||T||W||typeof h!="function")){T=!0,U(),e.disabled=!0,s&&(s.hidden=!0),o&&(o.hidden=!1,o.disabled=!1),C(),delete n.dataset.state,n.textContent=V?`Starting download for v${V}...`:"Starting update download...";try{const c=await h();if(L())return;Z(c)}catch(c){if(L())return;T=!1,U(),m(),e.disabled=!1,o&&(o.hidden=!0),n.textContent=c?.message||"Could not start the update download.",n.dataset.state="error",V&&M&&se(V)}}}async function B(){if(!(L()||!T||W||typeof p!="function")){U(),o&&(o.disabled=!0),n.textContent="Cancelling update...";try{const c=await p();if(L())return;Z(c||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(c){if(L())return;T=!1,m(),e.disabled=!1,o&&(o.hidden=!0),n.textContent=c?.message||"Could not cancel the update download.",n.dataset.state="error"}}}async function A(){if(L()||W||typeof k!="function")return;W=!0,U(),e.disabled=!0,s&&(s.disabled=!0),o&&(o.hidden=!0,o.disabled=!0),m(),delete n.dataset.state;const c=V;n.textContent=c?`Restarting to install v${c}...`:"Restarting to install update...";try{typeof y=="function"&&await Promise.resolve().then(()=>y()).catch(()=>{});const g=await k();if(L())return;g&&Z({...g,phase:"applying"})}catch(g){if(L())return;W=!1,e.disabled=!1,s&&(s.disabled=!1),n.textContent=g?.message||"Could not install the update.",n.dataset.state="error"}}function b(){U(),F?.abort(),F=null}function E(){x=!0,b()}async function J(){if(!(ne||T||W||L())){ne=!0,F=new AbortController,e.disabled=!0,e.textContent="Checking...",n.textContent="Checking GitHub for the latest release...",delete n.dataset.state,t&&(t.hidden=!0),s&&(s.hidden=!0),o&&(o.hidden=!0),m();try{const c=await l({signal:F.signal});if(L()||F?.signal.aborted)return;const g=c?.current_version||Pt,P=c?.latest_version||"";if(c?.update_available&&P){V=P,M=c.can_self_update===!0;const I=`Update available: v${P} (you have v${g}).`;n.textContent=!M&&c.update_disabled_reason?`${I} ${c.update_disabled_reason}`:I,n.dataset.state="ok",t&&(t.href=typeof c.release_url=="string"&&c.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?c.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),s&&(M?se(P):s.hidden=!0)}else P?(V="",M=!1,n.textContent=`You are up to date (v${g}).`,n.dataset.state="ok",s&&(s.hidden=!0)):(V="",M=!1,n.textContent=ht,n.dataset.state="error")}catch{if(L()||F?.signal.aborted)return;n.textContent=ht,n.dataset.state="error"}finally{ne=!1,F=null,L()||(!T&&!W&&(e.disabled=!1),e.textContent=v)}}}return e.addEventListener("click",()=>{J()}),s?.addEventListener("click",()=>{K==="apply"?A():z()}),o?.addEventListener("click",()=>{B()}),{run:J,refresh:ie,download:z,cancelDownload:B,apply:A,cancel:b,destroy:E}}function Ja({button:e,status:n,confirmClear:t,clear:s,onDone:o,isDisposed:f=()=>!1}){const l=e.textContent;let i=!1;async function h(){if(!(i||!t())){i=!0,e.disabled=!0,e.textContent="Clearing…",n.hidden=!0,n.textContent="";try{await s(),f()||o()}catch{if(f())return;n.textContent=Ya,n.dataset.state="error",n.hidden=!1}finally{i=!1,f()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{h()}),{run:h}}var en="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",tn="The limit is from 2% to 80%.",an=5e3,nn=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function sn(e,n,{save:t=ae,openAbout:s=rn,setTimer:o=(l,i)=>setTimeout(l,i),clearTimer:f=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),i=e.querySelector('input[data-field="processorLimit"]'),h=e.querySelector("[data-processor-limit-hint]"),p=e.querySelector("[data-processor-limit-hints]"),y=e.querySelector("[data-processor-limit-note]");let k=null;const q=()=>{k!==null&&f(k),k=null,p?.classList?.remove("is-noting"),y&&(y.textContent="")},R=()=>{y&&(k!==null&&f(k),p?.classList?.add("is-noting"),y.textContent=tn,k=o(()=>{k=null,q()},an))};if(!l||!i)return;let $={processorUse:ut(n?.processorUse),processorLimit:pt(n?.processorLimit)};const H=()=>{const v=xa($);l.value=v.level,i.value=String(v.limit),i.disabled=!v.readsUse,h&&(h.textContent=nn[v.level])};H(),l.addEventListener("change",()=>{$={processorUse:ut(l.value),processorLimit:null},q(),t($),H()}),i.addEventListener("change",()=>{const v=String(i.value??"").trim()===""?NaN:Number(i.value);Number.isFinite(v)&&(v<2||v>80)?R():q(),$={...$,processorLimit:pt(i.value)},t({processorLimit:$.processorLimit}),H()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",v=>{v.preventDefault(),s(e)})}function rn(e){Qe("about",_e().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),on())}function vt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function on(){const e=document.getElementById("about-processor-use");if(e){vt(e);return}const n=document.getElementById("view-host");if(!n||typeof MutationObserver!="function")return;let t=0;const s=new MutationObserver(()=>{const f=document.getElementById("about-processor-use");f&&(o(),vt(f))});function o(){s.disconnect(),clearTimeout(t)}s.observe(n,{childList:!0,subtree:!0}),t=setTimeout(o,3e3)}function yn(){const e=document.getElementById("modal-host")||document.body,n=e.querySelector?.("[data-settings-modal]");if(n){n.querySelector?.('[data-act="close"]')?.focus();return}const t=Ka();e.appendChild(t),t._activate?.()}export{Ya as CLEAR_CACHE_FAILED,Ha as MPV_DESKTOP_NOTE,ja as MPV_LOCAL_VIDEO_HINT,mt as PRECACHE_CACHE_DISABLED_NOTE,bn as PRECACHE_POLL_MS,nn as PROCESSOR_LIMIT_HINTS,an as PROCESSOR_LIMIT_NOTE_MS,tn as PROCESSOR_LIMIT_RANGE_TEXT,en as PROCESSOR_USE_HINT,ht as UPDATE_CHECK_FAILED,Ja as bindClearCache,Za as bindLibraryPrecache,Ga as bindMpvSection,sn as bindProcessorUse,Tt as bindToolInstall,Xa as bindUpdateCheck,gt as formatPrecacheStatus,Wa as mpvSettingsSectionHtml,rn as openProcessorAbout,yn as openSettings};
