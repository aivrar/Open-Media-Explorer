import{$i as Tt,Bt as Xe,D as At,Di as yt,G as Ge,Gr as It,Gt as Ft,Ni as et,Qr as wt,R as Y,U as Nt,Ut as Rt,Vi as Ut,W as Dt,Wt as Ot,aa as Ke,br as Vt,ca as kt,d as zt,g as Ee,gi as jt,li as Bt,mr as Ht,ms as Wt,n as Gt,o as Kt,oa as Yt,p as Qt,ps as Zt,qr as Xt,r as Jt,s as ea,sa as ta,t as aa,ti as na,tn as sa,xr as ra,y as ia,zt as oa}from"./state-DrO9SooC.js";import{n as st}from"./sources-CkCjBsTN.js";import{Gt as la,I as rt,Kt as ca,Nt as da,S as pa,Ut as ua,Wt as fa,_ as ha,b as St,d as it,f as Ye,g as ma,h as Ct,i as ga,m as _t,p as ot,qt as va,v as ba,x as tt,y as ya}from"./index-DkFMf8XG.js";import{t as wa}from"./shader-packs-panel-Ce85y9rX.js";import{r as ye}from"./capture-client-DGJM5_jQ.js";import{t as ka}from"./item-model-CIm2N40l.js";import{Sn as Sa,en as Ca,on as _a}from"./visualizer-settings-BjLdQCcx.js";import{n as lt}from"./tuner-background-DAnFWA5I.js";import{C as ct,b as dt,y as pt}from"./stream-quality-BCS7UeAR.js";import{d as ut,f as ft,n as xa,p as La,r as Ea}from"./processor-budget-CxltLoGI.js";async function xt(e,{ensurePlaylists:n=!1}={}){return n&&await et(e),!Ee().favorites.length&&!yt().length?{}:(Bt().loaded||await wt({request:e}),na())}async function Pa(e,n=ye){const t=e.include_images!==!1&&await xt(n,{ensurePlaylists:e.playlist_ids?.length!==0});return n("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function $a(e){const n=e.needs_url===!0,t=n?"":new URL(e.stream_url).pathname.toLowerCase(),s=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:n?"":ka(t,s?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...n&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function ht(e){if(!e.ok)throw new Error(e.error);return e}function qa(e,n){const t=new Set(Ee().favorites.map(c=>c.id)),s=[],i=[],d=[];for(const c of e.favorites){const v=c.destination_id;if(!v)throw new Error("The pack is missing a destination favorite ID.");t.has(v)||(s.push($a({...c,id:v})),t.add(v)),i.push([v,c.categories]),d.push([v,e.favorite_names?.[c.id]||c.custom_name])}const l=Kt(s,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");n.favorites=l.added,n.placeholders=s.filter(c=>c.needsUrl).length,n.favorites_skipped=e.favorites.length-l.added;const o=new Set(e.categories);for(const[,c]of i)for(const v of c)o.add(v);const h=ht(da(o,i));n.categories=h.added,n.categories_skipped=h.skipped,n.names_skipped=ht(pa(d)).skipped}async function Ma(e,n=ye){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!Qt())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,s]=await Promise.all([ga(e),xt(n)]),{names:i}=jt(),d=Ee().favorites.filter(c=>!ia(c)).map(c=>({id:c.id,title:c.title,stream_url:c.stream_url||c.streamUrl,effective_main:Tt(c).main,custom_name:i.get(c.id)||c.custom_name||""}));let l,o;const h=[];try{l=await n("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:d,picture_keys:s,favorite_room:Math.max(0,aa-d.length)}}),o={...l.summary,favorites:0,placeholders:0,categories:0},qa(l,o)}catch(c){h.push(c?.message||"Media pack import failed.")}finally{const[c,v]=await Promise.allSettled([et(n,{refresh:!0}),wt({request:n,afterCurrent:!0})]);c.status==="rejected"&&h.push("Could not refresh playlists."),v.status==="rejected"?h.push("Could not refresh station images."):v.value?.problem&&h.push("Could not refresh station images: "+v.value.problem),o&&ta()}if(h.length){const c=o?Et({...l,summary:o}).replace(/\.?$/,". "):"";throw new Error(c+h.join(" "))}return{...l,placeholders:o.placeholders,summary:o}}var Be=["other reason","other reasons"],Ta=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,n])=>e.map(t=>[t,n]))),Ce=(e,[n,t])=>e+" "+(e===1?n:t);function Aa(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const n=new Map;for(const[l,o]of Object.entries(e)){const h=Number(o);if(!Number.isInteger(h)||h<=0)continue;const c=Ta.get(l)??Be;n.set(c,(n.get(c)||0)+h)}const t=[...n].sort((l,o)=>(l[0]===Be)-(o[0]===Be)||o[1]-l[1]),s=t.slice(0,2).filter(([l])=>l!==Be),i=t.reduce((l,[,o])=>l+o,0)-s.reduce((l,[,o])=>l+o,0),d=s.map(([l,o])=>Ce(o,l));return i&&d.push(Ce(i,Be)),d.length?" ("+d.join(", ")+")":""}function Lt({omitted_urls:e,omitted_streams:n,promoted_backups:t,skipped_images:s,local_favorites:i,withheld_reasons:d,skipped_unsupported_favorites:l,withheld_images:o,omitted_logos:h}){const c=[];return i&&c.push(i+" local-file "+(i===1?"favorite":"favorites")+" left out"),l>0&&c.push(Ce(l,["unsupported favorite","unsupported favorites"])+" left out"),s&&c.push(s+" skipped "+(s===1?"image":"images")),o>0&&c.push(Ce(o,["withheld image","withheld images"])),h>0&&c.push(Ce(h,["omitted logo","omitted logos"])),e&&c.push(e+" withheld "+(e===1?"address":"addresses")+Aa(d)),n&&c.push(Ce(n,["withheld stream","withheld streams"])),t&&c.push(t+" promoted "+(t===1?"backup":"backups")),c.length?" "+c.join(", ")+".":""}function Ia(e,n){const t=[],s=e.withheld_names,i=e.summary?.placeholders??e.placeholders;if(i){const d=e.placeholder_names||s||[];t.push(Ce(i,["placeholder needs a stream URL","placeholders need stream URLs"])+(d.length?" ("+d.join(", ")+(d.length<i?", ...":"")+")":"")+".")}else if(Array.isArray(s)&&s.length){const d=e.omitted_streams>s.length?"Omitted channels include ":"Left out ";t.push(d+s.join(", ")+".")}return n?t.push("Private transfer only. Do not share this pack."):e.token_streams&&t.push(Ce(e.token_streams,["entry needs","entries need"])+' an access token. For a private backup, select "Include stream links with access tokens".'),t.join(`
`)}function Fa(e){if(!e)return"";const n=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"station image","station images"]].filter(([t])=>t>0).map(([t,s,i])=>t+" "+(t===1?s:i));return n.length?" Included "+n.join(", ")+".":" No items were included."}function Et({name:e,summary:n,...t}){const s=[[n.playlists,"playlist","playlists"],[n.favorites,"favorite","favorites"],[n.categories,"category","categories"],[n.images,"station image","station images"]],i=n.placeholders??t.placeholders,d=s.some(([h])=>h>0)?s.map(([h=0,c,v])=>{const C=c==="favorite"&&i?" ("+Ce(i,["needs a stream URL","need stream URLs"])+")":"";return"+"+Ce(h,[c,v])+C}).join(", "):"No new items were added",l=(n.playlists_skipped||0)+(n.favorites_skipped||0),o=[];return n.categories_skipped&&o.push(n.categories_skipped+(n.categories_skipped===1?" category":" categories")+" skipped at the limit"),n.names_skipped&&o.push(n.names_skipped+(n.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+d+(l?" ("+l+" duplicate"+(l===1?"":"s")+" skipped)":"")+(o.length?" ("+o.join(", ")+")":"")+"."+Lt(t)}function Na(e,{list:n=et,flush:t=Ke,create:s=Pa,importFile:i=Ma,openFolder:d=tt}={}){const l=e.querySelector("[data-media-packs]"),o=l.querySelector("dialog"),h=o.querySelector("form"),c=l.querySelector('[role="status"]'),v=c.querySelector("[data-pack-title]"),C=c.querySelector("[data-pack-details]"),N=c.querySelector("[data-pack-notice]"),W=l.querySelector("[data-pack-folder]"),D=l.querySelector('input[type="file"]'),O=l.querySelector("[data-pack-export]"),S=l.querySelector("[data-pack-import]"),_=h.querySelector(".pack-dialog-error"),V=h.querySelector('[type="submit"]'),L=o.querySelector("[data-pack-cancel]"),H=V.textContent;function $(g,P,w="",q=""){l.isConnected&&(c.dataset.state=g,v.textContent=P,C.textContent=w,N.textContent=q,!o.open&&(g==="success"||g==="error")&&c.scrollIntoView?.({block:"nearest"}))}function j(g,P){$("error","Media Pack error",g),o.open&&(_.textContent=g,_.hidden=!1,P?P.focus():_.scrollIntoView?.({block:"nearest"}))}async function A(g){if(!O.disabled){O.disabled=S.disabled=!0,W.hidden=!0,v.textContent=C.textContent=N.textContent="",delete c.dataset.state,_.hidden=!0;try{await g()}catch(P){j(P?.message||"Media pack operation failed.")}finally{O.disabled=S.disabled=!1}}}O.addEventListener("click",()=>A(async()=>{$("busy","Loading playlists...");const g=await n();if(!l.isConnected)return;const P=h.querySelector("[data-pack-playlists]");P.replaceChildren(),P.parentElement.hidden=!g.length;for(const w of g){const q=document.createElement("label"),m=document.createElement("input");m.type="checkbox",m.name="playlist",m.value=w.id,m.checked=!0,q.append(m,document.createTextNode(w.name)),P.append(q)}h.elements.packName.value.trim()||(h.elements.packName.value=g.length===1&&g[0].name?.trim()||"My Media Pack"),h.elements.include_tokens.checked=!1,v.textContent="",delete c.dataset.state,o.showModal(),h.elements.packName.focus()})),o.addEventListener("close",()=>(W.hidden?O:W).focus({preventScroll:!0})),o.addEventListener("cancel",g=>{V.disabled&&g.preventDefault()}),L.addEventListener("click",()=>{L.disabled||o.close()}),h.addEventListener("submit",g=>{if(g.preventDefault(),V.disabled||!o.open)return;const P=new FormData(h),w=String(P.get("packName")||"").trim();if(!w)return j("Enter a pack name.",h.elements.packName);const q=P.getAll("type");if(!q.length)return j("Choose at least one media type.",h.querySelector('[name="type"]'));A(async()=>{L.disabled=V.disabled=!0,V.textContent="Exporting media pack...",$("busy",V.textContent);const m=P.has("include_tokens");try{const E=await t();if(!E?.saved)throw new Error(E?.error?.message||"Could not save your latest profile before exporting.");const I=await s({name:w,description:P.get("description"),media_types:q,include_tokens:m,playlist_ids:P.getAll("playlist"),include_favorites:P.has("favorites"),include_images:P.has("images")});if(!I?.filename||!I.path)throw new Error("The app did not confirm where the pack was saved.");W.hidden=!1,o.close(),$("success","Media Pack exported","Saved "+I.filename+" in app downloads ("+I.path+")."+Fa(I.summary)+Lt(I),Ia(I,m))}finally{L.disabled=V.disabled=!1,V.textContent=H}})}),S.addEventListener("click",()=>D.click()),D.addEventListener("change",()=>{const g=D.files[0];D.value="",g&&A(async()=>{$("busy","Importing media pack..."),$("success","Media Pack imported",Et(await i(g)))})}),W.addEventListener("click",async()=>{try{await d()}catch(g){j(g?.message||"Could not open the downloads folder.")}})}var Ra="/api/v1/backup/create",Ua="Back up my data",Da="Creating backup…",Oa="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Va="Backup failed: the backup could not be created.";function Pt(e={}){return ye(Ra,{...e,method:"POST",body:{}})}function Qe(e){const n=Number(e);return Number.isInteger(n)&&n>0?n:0}function Ze(e,n,t){return`${e} ${e===1?n:t}`}function za(e){const n=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let s=`Backup saved: ${n} (${Ze(Qe(t.favorites),"favorite","favorites")}, ${Ze(Qe(t.playlists),"playlist","playlists")})`;const i=Qe(t.favorites_skipped);return i&&(s+=`. ${Ze(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),s}var Je=class extends Error{constructor(e){super(Oa),this.name="BackupFlushError",this.cause=e}};async function ja({flush:e=Ke,create:n=Pt,suspend:t=kt}={}){const s=t();try{let i;try{i=await e()}catch(d){throw new Je(d)}if(i?.saved!==!0)throw new Je(null);return await n()}finally{s()}}function Ba(e){if(e instanceof Je)return e.message;const n=typeof e?.message=="string"?e.message.trim():"";return n?`Backup failed: ${n}`:Va}function Ha({button:e,status:n,openButton:t,flush:s=Ke,create:i=Pt,openFolder:d=tt,isDisposed:l=()=>!1}){let o=!1;t.hidden=!0;function h(C,N){n.textContent=C,n.dataset.state=N}async function c(){if(!o){o=!0,e.disabled=!0,e.textContent=Da,t.hidden=!0,h("","checking");try{const C=await ja({flush:s,create:i});if(l())return;h(za(C),"ready"),t.hidden=!1}catch(C){if(l())return;h(Ba(C),"error")}finally{o=!1,l()||(e.disabled=!1,e.textContent=Ua)}}}async function v(){t.disabled=!0;try{await d()}catch(C){if(l())return;h(`The folder could not be opened: ${typeof C?.message=="string"&&C.message.trim()?C.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{c()}),t.addEventListener("click",()=>{v()}),{backUp:c,open:v}}var Wa={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},$t="0.2.65",Ga="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",Ka="Embedded MPV activates in the Windows desktop app.";function Ya(){return`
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
            <span class="description" data-mpv-note hidden>${Ka}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${Ga}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function ne(e){return e?.installing===!0||e?.state==="installing"}function qt(e,n,t,s){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(s))),n&&(n.style.width=s+"%")}function Mt(e,n,t,s,i,d){const l=()=>ne(s())||["ready","checking"].includes(s()?.state);n.addEventListener("click",()=>{!n.disabled&&!l()&&i()},d);function o(h=!1){n.textContent=s()?.state==="ready"?e+" installed":"Install "+e,n.disabled=h||l(),t&&(t.disabled=n.disabled)}return o(!0),o}function Qa(e,{isDisposed:n=()=>!1,onStatus:t}={}){const s=new AbortController,i=()=>s.signal.aborted||n(),d=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),o=e.querySelector("[data-mpv-detail]"),h=e.querySelector("[data-mpv-progress]"),c=e.querySelector("[data-mpv-progress-bar]"),v=e.querySelector("[data-mpv-destination]"),C=e.querySelector('[data-act="mpv-install"]'),N=e.querySelector('[data-act="mpv-cancel"]'),W=e.querySelector('[data-act="mpv-remove"]'),D=e.querySelector("[data-mpv-note]"),O=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!C||!O)return{destroy(){}};let S=0,_=null,V=0,L=!1;function H(m){return Math.max(0,Math.min(100,Math.round((Number(m?.progress)||0)*100)))}function $(m){if(i())return;_=m,t?.(m);const E=ne(m),I=m?.cancel_requested===!0,ae=m?.state==="error";let Q="MPV not installed",fe="missing";if(m?.state==="ready"?(Q=m.version?`MPV installed (${m.version})`:"MPV installed",fe="ready"):E?(Q=I?"Cancelling MPV installation...":`Installing MPV (${H(m)}%)...`,fe="installing"):m?.state==="cancelled"?(Q="MPV installation cancelled",fe="cancelled"):ae&&(Q=m.error?.message||m.actionable_reason||"MPV could not be installed.",fe="error"),l.textContent!==Q&&(l.textContent=Q),l.dataset.state=fe,d){const G=I?"Cancelling MPV installation...":E?"Downloading the official Windows x86_64 build.":m?.state==="ready"?"MPV is ready for local video.":Q;d.textContent!==G&&(d.textContent=G)}o&&(o.textContent=[m?.version,m?.mpv_path].filter(Boolean).join(" | ")),qt(h,c,E,H(m)),j(),D&&(D.hidden=m?.embedded_supported!==!1),E&&!L&&P()}function j(){const m=ne(_);q(L),N&&(N.hidden=!m,N.disabled=L||_?.cancel_requested===!0),W&&(W.disabled=L||m||_?.managed!==!0||_?.state!=="ready"),v&&_?.state==="ready"&&_.managed&&["portable","user"].includes(_.source)&&(v.value=_.source)}function A(m){if(i())return;j(),ne(_)&&!L&&P();const E=m?.message||"MPV status could not be checked.";d&&(d.textContent=E),_?.state!=="ready"&&(l.textContent=E,l.dataset.state="error")}async function g(m=!1){if(L&&!m)return;const E=++V;clearTimeout(S),S=0;try{const I=await la();!i()&&E===V&&$(I)}catch(I){const ae=fa();!i()&&E===V&&(!_&&ae&&!m?$(ae):A(I))}}function P(){clearTimeout(S),i()||(S=setTimeout(g,750))}async function w(m){if(!(L||i())){L=!0,++V,clearTimeout(S),j();try{const E=await m();E&&$({embedded_supported:_?.embedded_supported,...E}),await g(!0)}catch(E){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(E?.code)?await g(!0):A(E)}finally{L=!1,i()||(j(),ne(_)&&P())}}}O.checked=Ee().settings.useMpvForLocalVideo!==!1,O.addEventListener("change",()=>Y({useMpvForLocalVideo:O.checked}),{signal:s.signal});const q=Mt("MPV",C,v,()=>_,()=>{const m=v?.value==="user"?"user":"portable";w(()=>ca(m))},{signal:s.signal});return N?.addEventListener("click",()=>{ne(_)&&!N.disabled&&w(()=>ua())},{signal:s.signal}),W?.addEventListener("click",()=>{W.disabled||_?.managed!==!0||_.state!=="ready"||w(async()=>{const m=await va(_.source);return zt("mpv-removed"),m})},{signal:s.signal}),g(),{refresh:g,destroy(){s.abort(),clearTimeout(S),S=0}}}function Za(){const e=Ee(),n=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${sa.map(({id:a,label:p})=>`<option value="${a}">${p}</option>`).join("")}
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
              ${Gt.map(a=>`<option value="${a}">${Jt[a]}</option>`).join("")}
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
              ${Rt.map(a=>`<option value="${a}">${Ot[a]}</option>`).join("")}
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
            ${Object.entries(oa).map(([a,p])=>`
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
              <label for="settings-volume-levelling">Volume levelling</label>
              <span class="description" id="settings-volume-levelling-hint">Evens out loudness between songs from your computer. Album keeps the loudness differences inside an album.</span>
            </div>
            <select id="settings-volume-levelling" data-field="volumeLevelling" aria-describedby="settings-volume-levelling-hint">
              ${Object.entries(Ht).map(([a,p])=>`<option value="${a}">${p}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,p)=>{const b=-12+p;return`<option value="${b}">${b>0?"+":""}${b} dB</option>`}).join("")}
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
                  ${pt.map(a=>`<li><strong>${dt[a]}</strong>: ${Wa[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${pt.map(a=>`<option value="${a}">${dt[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${nn}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Ea.map(a=>`<option value="${a}">${xa[a]}</option>`).join("")}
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
              Managed install: <strong>${ot}</strong> from
              <a href="https://github.com/${Ye}" target="_blank" rel="noreferrer">${Ye}</a>
              (${it}). This GPL build is downloaded only after confirmation, verified against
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
        ${Ya()}
        <section>
          <h3>Sources</h3>
          ${st.map(a=>`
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
              <button type="button" class="btn" data-pack-folder aria-describedby="pack-settings-status" hidden>Open folder</button>
            </div>
            <div id="pack-settings-status" role="status" aria-live="polite" aria-atomic="true">
              <strong data-pack-title></strong>
              <span data-pack-details></span>
              <span data-pack-notice></span>
            </div>
            <dialog class="pack-dialog" aria-labelledby="pack-dialog-title">
              <form novalidate>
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${$t} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${st.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const s=t.querySelector('select[data-field="theme"]');s.value=e.settings.theme,s.addEventListener("change",()=>Y({theme:s.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>Y({defaultMode:i.value}));const d=t.querySelector('select[data-field="libraryCardSize"]');d.value=At(e.settings.libraryCardSize),d.addEventListener("change",()=>Y({libraryCardSize:d.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=e.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>Y({hideFavoriteMoveButtons:l.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=Ft(e.settings.tunerCardSize),o.addEventListener("change",()=>Y({tunerCardSize:o.value}));const h=t.querySelectorAll("input[data-show-tab]"),c=t.querySelector('[data-act="processor-about"]');function v(a){for(const p of h)p.checked=Xe(p.dataset.showTab,a);c.hidden=!Xe("about",a)}v(e.settings);for(const a of h)a.disabled||a.addEventListener("change",()=>Y({tabsShown:{...Ee().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const C=Ge("settings-change",v),N=t.querySelector('input[data-field="tunerVisualizerBackground"]');let W=null;N&&(N.checked=e.settings.tunerVisualizerBackground===!0,N.addEventListener("change",()=>Y({tunerVisualizerBackground:N.checked})),W=Ge("settings-change",a=>{N.checked=a.tunerVisualizerBackground===!0}));const D=t.querySelector('input[data-field="soundMeter"]');D.checked=e.settings.soundMeter!==!1,D.addEventListener("change",()=>Y({soundMeter:D.checked}));const O=t.querySelector('select[data-field="bestStreamMode"]');O.value=ct(e.settings),O.addEventListener("change",()=>Y({bestStreamMode:ct({bestStreamMode:O.value})}));const S=t.querySelector('[data-field="volumeLevelling"]'),_=t.querySelector('[data-field="levellingPreamp"]'),V=t.querySelector("[data-levelling-preamp]"),L=t.querySelector("#night-mode"),H=t.querySelector("#night-schedule"),$=t.querySelector("#night-start"),j=t.querySelector("#night-end");L.addEventListener("change",()=>Y(Wt(Ee().settings,L.checked))),H.addEventListener("change",()=>Y({loudnessScheduleEnabled:H.checked,loudnessOverrideUntil:0}));for(const[a,p]of[[$,"loudnessScheduleStart"],[j,"loudnessScheduleEnd"]])a.addEventListener("change",()=>Y({[p]:a.value,loudnessOverrideUntil:0}));const A=Ge("loudness-change",a=>{L.checked=a});function g(a){L.checked=Zt(a).enabled,H.checked=a.loudnessScheduleEnabled,$.value=a.loudnessScheduleStart,j.value=a.loudnessScheduleEnd,$.disabled=j.disabled=!H.checked,S.value=Vt(a),_.value=String(ra(a)),V.hidden=S.value==="off"}g(e.settings);const P=Ge("settings-change",g);S.addEventListener("change",()=>Y({volumeLevelling:S.value})),_.addEventListener("change",()=>Y({levellingPreamp:Number(_.value)})),ln(t,e.settings);const w=t.querySelector('input[data-field="showTechnicalDetails"]');w.checked=e.settings.showTechnicalDetails===!0,w.addEventListener("change",()=>Y({showTechnicalDetails:w.checked}));const q=t.querySelector('input[data-field="showExplicitContent"]');q.checked=e.settings.showExplicitContent===!0,q.addEventListener("change",()=>Nt(q.checked));const m=t.querySelector('input[data-field="recordingEnabled"]');m.checked=e.settings.recordingEnabled!==!1;const E=t.querySelector('select[data-field="recordingQuality"]');E.value=e.settings.recordingQuality,E.disabled=!m.checked,m.addEventListener("change",()=>{E.disabled=!m.checked,Y({recordingEnabled:m.checked})}),E.addEventListener("change",()=>Y({recordingQuality:E.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>Dt(a.dataset.source,a.checked));const I=t.querySelector("[data-ffmpeg-destination]"),ae=t.querySelector("[data-ffmpeg-summary]"),Q=t.querySelector("[data-ffmpeg-state]"),fe=t.querySelector("[data-ffmpeg-detail]"),G=t.querySelector("[data-ffmpeg-progress]"),z=t.querySelector("[data-ffmpeg-progress-bar]"),we=t.querySelector('[data-act="ffmpeg-install"]'),Z=t.querySelector('[data-act="ffmpeg-repair"]'),K=t.querySelector('[data-act="ffmpeg-cancel"]'),U=t.querySelector('[data-act="ffmpeg-remove"]'),J=t.querySelector("[data-ffmpeg-destination-note]"),ke=t.querySelector("[data-runtime-portable]"),he=t.querySelector("[data-runtime-downloads]"),u=t.querySelector("[data-runtime-tools]"),x=t.querySelector("[data-runtime-writable]"),M=t.querySelector('[data-act="open-downloads"]'),ie=t.querySelector("#settings-server-port"),Ne=t.querySelector('[data-act="save-server-port"]'),ee=t.querySelector("[data-server-port-status]");let _e=0,Re=0,se=null,oe=!1,me=null,k=!1;const le=Qa(t,{isDisposed:()=>k,onStatus:a=>me?.setMpvStatus(a)});function Me(){return I.value}function R(a){const p=Me()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${ot} from ${Ye}?

Download size: ${it}.
Destination: ${p}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function ze(a){if(k)return;window.clearTimeout(_e),se=a;const p=ne(a),b=a.cancel_requested===!0,re=b&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);Q.textContent!==re&&(Q.textContent=re),Q.dataset.state=a.state,ae.textContent=b?"Cancelling FFmpeg installation...":p&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",fe.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),qt(G,z,p,Math.round((a.progress||0)*100)),Ue(),me?.setFfmpegStatus(a),p&&!oe&&Te()}function Ue(){const a=se,p=ne(a);He(oe),Z.hidden=p||!["error","cancelled"].includes(a?.state),Z.disabled=oe||Z.hidden,K.hidden=!p,K.disabled=oe||a?.cancel_requested===!0,U.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),U.disabled=oe||p||U.hidden,U.hidden||(I.value=a.source)}function je(a){k||(Ue(),ne(se)&&!oe&&Te(),se?.state!=="ready"&&(Q.textContent="Unavailable",Q.dataset.state="error"),ae.textContent=a?.message||"FFmpeg status could not be checked.")}async function De(a=!1){if(oe&&!a)return;const p=++Re;window.clearTimeout(_e);try{const b=await Ct();!k&&p===Re&&ze(b)}catch(b){!k&&p===Re&&je(b)}}function Te(){window.clearTimeout(_e),k||(_e=window.setTimeout(De,750))}async function ce(a){if(!(oe||k)){oe=!0,++Re,window.clearTimeout(_e),Ue();try{const p=await a();k||ze(p)}catch(p){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(p?.code)?await De(!0):k||je(p)}finally{oe=!1,k||(Ue(),ne(se)&&Te())}}}const He=Mt("FFmpeg",we,I,()=>se,()=>{confirm(R("Install"))&&ce(()=>St(Me()))});Z.addEventListener("click",()=>{Z.disabled||Z.hidden||confirm(R("Repair"))&&ce(()=>ba(Me()))}),K.addEventListener("click",()=>{ne(se)&&!K.disabled&&ce(()=>_t())}),U.addEventListener("click",()=>{const a=se?.source;!U.disabled&&!U.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(I.value=a,ce(()=>ha(a)))}),Ne.addEventListener("click",async()=>{const a=Number(ie.value);if(!Number.isInteger(a)||a<1024||a>65535){ee.textContent="Enter a whole port number from 1024 through 65535.",ee.dataset.state="error",ie.focus();return}Ne.disabled=!0,ee.textContent="Saving your profile and local server port…",ee.dataset.state="checking";const p=kt();try{await Yt();const b=await ya(a),re=Number(b?.next_launch_port);ie.value=Number.isInteger(re)?String(re):String(a),ee.textContent=`Saved port ${ie.value}. Restart World Media to use it.`,ee.dataset.state="ready"}catch(b){ee.textContent=b?.message||"Local server port could not be saved.",ee.dataset.state="error"}finally{p(),k||(Ne.disabled=!1)}}),ma().then(a=>{if(k)return;ke.textContent=a.portable_root,he.textContent=a.downloads_root,u.textContent=a.tools_root,x.textContent=a.portable_writable?"Portable writable":"Portable read-only",x.dataset.state=a.portable_writable?"ready":"error";const p=Number.isInteger(a.server_port)?a.server_port:null,b=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;b&&(ie.value=String(b)),p&&b?(ee.textContent=p===b?`Using local port ${p}.`:`Using local port ${p}; port ${b} is saved for next launch.`,ee.dataset.state="ready"):(ee.textContent="Local server port unavailable.",ee.dataset.state="error"),a.portable_writable?J.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(se?.state!=="ready"&&!oe&&!ne(se)&&(I.value="LocalAppData"),J.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{k||(ke.textContent="Unavailable",he.textContent="Unavailable",u.textContent="Unavailable",x.textContent="Runtime status unavailable",x.dataset.state="error",J.textContent="Choose a destination; writability is verified before download.",ee.textContent="Local server port unavailable.",ee.dataset.state="error")}),M.addEventListener("click",async()=>{M.disabled=!0;try{if(await tt(),k)return;x.textContent="Downloads folder opened",x.dataset.state="ready"}catch(a){if(k)return;x.textContent=a?.message||"Downloads folder could not be opened",x.dataset.state="error"}finally{k||(M.disabled=!1)}}),Na(t);const Pe=wa(t,document);Ha({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>k}),Xt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Ut()?[...Ee().favorites,...yt()].map(a=>a?.title):null,isDisposed:()=>k}),De();const $e=tn({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>ye("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>ye("/api/v1/updates/status",{method:"GET"}),startDownload:()=>ye("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>ye("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ke,applyUpdate:()=>ye("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>k});$e.refresh(),an({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:ea,onDone:()=>Oe(),isDisposed:()=>k});const ge=t.querySelector("[data-cache-save]"),X=t.querySelector("[data-cache-refresh]"),de=t.querySelector("[data-cache-age]"),qe=t.querySelector("[data-cache-size]"),pe=t.querySelector("[data-cache-status]"),ue=t.querySelector('[data-act="purge-cache"]'),xe=[ge,X,de,qe].filter(Boolean);for(const a of xe)a.disabled=!0;let ve=0;const Se=a=>{const p=Number(a)||0;return p<1024?`${p} B`:p<1048576?`${(p/1024).toFixed(1)} KB`:`${(p/1048576).toFixed(1)} MB`},te=(a,p="")=>{if(k||!a)return;const b=a.policy||{};ge&&typeof b.save_caches=="boolean"&&(ge.checked=b.save_caches),X&&b.catalog_refresh_hours!=null&&(X.value=String(b.catalog_refresh_hours)),X&&typeof b.save_caches=="boolean"&&(X.disabled=!b.save_caches),de&&b.max_age_days!=null&&(de.value=String(b.max_age_days)),qe&&b.max_size_mb!=null&&(qe.value=String(b.max_size_mb));const re=`${Se(a.total_bytes)} cached (App & artwork: ${Se(a.app_cache_bytes)} · Browser: ${Se(a.browser_cache_bytes)}).`;pe&&(pe.textContent=p?`${p} ${re}`:re),me.syncSaveCachesState()},Ae=async()=>{const a=++ve;try{const p=await ye("/api/v1/cache/status");if(k||a!==ve)return;for(const b of xe)b.disabled=!1;te(p)}catch{!k&&a===ve&&pe&&(pe.textContent="Cache status unavailable.")}},Ie=async()=>{const a=++ve;try{const p=await ye("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!ge?.checked,catalog_refresh_hours:Number(X?.value??6),max_age_days:Number(de?.value||0),max_size_mb:Number(qe?.value||0)}});if(k||a!==ve)return;ge?.checked||rt();const b=p?.removed_files>0?`Pruned ${p.removed_files} files (${Se(p.freed_bytes)}).`:"Policy saved.";te(p?.stats,b),me.refresh()}catch{!k&&a===ve&&pe&&(pe.textContent="Could not update cache settings.")}};ge?.addEventListener("change",Ie),X?.addEventListener("change",Ie),de?.addEventListener("change",Ie),qe?.addEventListener("change",Ie),ue?.addEventListener("click",async()=>{if(!ue||ue.disabled)return;const a=++ve;ue.disabled=!0,pe&&(pe.textContent="Purging disposable cache...");try{const p=await ye("/api/v1/cache/purge",{method:"POST",body:{}});if(k||a!==ve)return;rt(),me.refresh(),te(p?.stats,`Purged ${p?.removed_files||0} files (${Se(p?.freed_bytes||0)}).`)}catch{!k&&a===ve&&pe&&(pe.textContent="Could not purge disposable cache.")}finally{k||(ue.disabled=!1)}}),me=Ja({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>le.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>ge?!!ge.checked:!0,getDestination:()=>Me(),onFfmpegStatus:()=>{k||De()},onFinished:()=>{k||Ae()},isDisposed:()=>k}),se&&me.setFfmpegStatus(se),Ae(),me.refresh();const We=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),Oe();return}if(a.key!=="Tab")return;const p=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(r=>r.getClientRects().length>0);if(!p.length)return;const b=p[0],re=p[p.length-1];a.shiftKey&&document.activeElement===b?(a.preventDefault(),re.focus()):!a.shiftKey&&document.activeElement===re&&(a.preventDefault(),b.focus())};function Oe(){if(k)return;k=!0,Pe(),$e.destroy(),me.destroy(),window.clearTimeout(_e),le.destroy(),W?.(),C(),P(),A();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",We),n?.focus&&n.focus()}t.querySelector('[data-act="close"]').addEventListener("click",Oe);let Fe=!1;return t.addEventListener("pointerdown",a=>{Fe=a.target!==t}),t.addEventListener("mousedown",a=>{Fe=a.target!==t}),t.addEventListener("click",a=>{const p=Fe;Fe=!1,a.target===t&&!p&&Oe()}),document.addEventListener("keydown",We),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Xa="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",mt="Could not check for updates right now. Try again later.",gt='Enable "Save caches on disk" above before preparing your library.',kn=750;function vt(e){if(!e||typeof e!="object")return"";const n=e.phase||"idle";if(n==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),s=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),d=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),h=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&h>0)return s>1?`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files across ${s.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files)...`;const c=i===1?"item":"items";if(s>1){if(d&&t<s){const C=t+1;return i>0?`Scanning folder ${C.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${d}) - ${i.toLocaleString("en-US")} ${c} found...`:`Scanning folder ${C.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${d})...`}const v=Math.min(t,s);return i>0?`Scanning local folders (${v.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${c})...`:`Scanning local folders (${v.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders)...`}if(s===1){if(d)return i>0?`Scanning local folders (${d}, ${i.toLocaleString("en-US")} ${c} found)...`:`Scanning local folders (${d})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${c} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${c} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(n==="artwork"){const t=Number(e.art_total||0),s=Number(e.art_done||0);return t>0?`Caching artwork (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(n==="waveforms"){const t=Number(e.waveforms_total||0),s=Number(e.waveforms_done||0);return t>0?`Building waveforms (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(n==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),s=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),d=t===1?"thumbnail":"thumbnails",l=s===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${d} and ${s.toLocaleString("en-US")} ${l}`;if(i>0&&(o+=` (${i.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return n==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":n==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":n==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function Ve(e,n){if(!e)return;const t=!!n;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function Ja({startButton:e,cancelButton:n,progress:t,statusEl:s,metaEl:i=null,ffmpegBadge:d=null,ffmpegCheckEl:l=null,ffmpegLabelEl:o=null,mpvBadge:h=null,mpvCheckEl:c=null,mpvLabelEl:v=null,onMpvChange:C=null,doneScanBadge:N=null,doneArtworkBadge:W=null,doneWaveformsBadge:D=null,scanCheckEl:O=null,artworkCheckEl:S=null,waveformsCheckEl:_=null,stepEl:V=null,isSaveCachesEnabled:L=()=>!0,getDestination:H=()=>"portable",getFfmpegStatus:$=Ct,startFfmpegInstall:j=St,cancelFfmpegInstall:A=_t,getPrecacheStatus:g=_a,startPrecache:P=Sa,cancelPrecache:w=Ca,onFfmpegStatus:q=null,onFinished:m=null,pollMs:E=750,ffmpegPollMs:I=750,setTimer:ae=(G,z)=>typeof window<"u"?window.setTimeout(G,z):setTimeout(G,z),clearTimer:Q=G=>typeof window<"u"?window.clearTimeout(G):clearTimeout(G),isDisposed:fe=()=>!1}={}){if(!e||!s)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let G=!1,z=!1,we=!1,Z=!1,K=!1,U=0,J=null,ke=null,he=null,u=null,x=null;const M=l||d?.querySelector?.("[data-precache-ffmpeg-check]")||null,ie=o||d?.querySelector?.("[data-precache-ffmpeg-label]")||null,Ne=N||i?.querySelector?.("[data-precache-done-scan]")||null,ee=W||i?.querySelector?.("[data-precache-done-artwork]")||null,_e=D||i?.querySelector?.("[data-precache-done-waveforms]")||null,Re=O||Ne?.querySelector?.("[data-precache-scan-check]")||null,se=S||ee?.querySelector?.("[data-precache-artwork-check]")||null,oe=_||_e?.querySelector?.("[data-precache-waveforms-check]")||null,me=e.textContent||"Prepare library";let k=null,le,Me=!1;const R=()=>G||fe();function ze(){i&&Ve(i,!1)}function Ue(r){if(!r||typeof r!="object")return!1;const f=Number(r.art_total||0),y=Number(r.waveforms_total||0),F=Number(r.scan_folders_total||0),T=typeof r.message=="string"?r.message:"";return f===0&&y===0&&F===0&&/no saved local folders/i.test(T)}function je(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(Ue(r))return{scan:!1,artwork:!1,waveforms:!1};const f=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(y=>typeof r[y]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(f==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(f==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(f==="done"){const y=Number(r.waveforms_total||0),F=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(F)||y>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function De(r,f){return f?"active":r?"ready":"pending"}function Te(r,f,y,F){if(!r)return;const T=De(y,F);r.dataset.state=T,Ve(r,!1),f&&Ve(f,T!=="ready")}function ce(r){if(R())return;if(r&&typeof r=="object"){!Z&&typeof r.ffmpeg_ready=="boolean"&&!ke&&(r.ffmpeg_ready?X({state:"ready"}):$e("missing"));const T=k;if(k=r,typeof r.mpv_ready=="boolean"){const Le=r.running&&r.phase==="mpv";r.mpv_ready?Me||Pe({state:"ready"},!1):le!=="ready"&&(Le?Pe({state:"installing",progress:r.mpv_progress,cancel_requested:K},!1):T?.phase==="mpv"&&r.phase==="cancelled"?Pe({state:"cancelled"},!1):r.mpv_error&&le!=="cancelled"?Pe({state:"error"},!1):le||Pe({state:"missing"},!1)),(T?.phase!==r.phase&&(Le||T?.phase==="mpv")||T?.mpv_ready===!1&&r.mpv_ready)&&C?.()}}const f=r&&typeof r=="object"?r:k,y=je(f),F=f&&typeof f=="object"&&f.phase||"";Te(Ne,Re,y.scan,F==="scanning"),Te(ee,se,y.artwork,F==="artwork"),Te(_e,oe,y.waveforms,F==="waveforms"),ze(),He(f)}function He(r){if(R()||!e)return;const f=je(r);!(r&&r.running)&&f.scan&&(!f.artwork||!f.waveforms||le&&le!=="ready")?e.textContent="Resume":e.textContent=me}function Pe(r,f=!0){R()||!r||(f&&(Me=!0),le=r.state,ge("MPV",h,c,v,le==="installing"&&r.cancel_requested?"cancelling":le,r.progress),He(k))}function $e(r,f){ge("FFmpeg",d,M,ie,r,f)}function ge(r,f,y,F,T,Le=0){if(R()||!f)return;let B="pending",be=r,at=!1;if(T==="ready")B="ready",be=r,at=!0;else if(T==="installing"){const nt=Math.round((Number(Le)||0)*100);B="active",be=nt>0?`Installing ${r} (${nt}%)...`:`Installing ${r}...`}else T==="cancelling"?(B="active",be="Cancelling "+r+" installation..."):T==="checking"?(B="active",be=`Checking ${r}...`):T==="cancelled"?be=r+" installation cancelled":T==="error"&&(B="error",be=`${r} install failed`);f.dataset.state=B,Ve(f,!1),Ve(y,!at),F?F.textContent=be:f.textContent=be,ze()}function X(r){R()||!r||typeof r!="object"||(ke=r.state,$e(r.state==="installing"&&r.cancel_requested?"cancelling":r.state||"missing",r.progress))}function de(){he!==null&&(Q(he),he=null)}function qe(){if(u!==null&&(Q(u),u=null),x){const r=x;x=null,r()}}function pe(r){return new Promise(f=>{x=f,u=ae(()=>{u=null,x=null,f()},r)})}function ue(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function xe(r,f){if(!t)return;t.hidden=!1;const y=Math.max(1,Number(f)||1),F=Math.max(0,Math.min(Number(r)||0,y));t.max=y,t.value=F,t.setAttribute("value",String(F))}function ve(){t&&(t.hidden=!0)}function Se(){if(R()||z)return;const r=!!L();e.disabled=!r,r?s.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(s.textContent="",delete s.dataset.state):(s.textContent=gt,delete s.dataset.state)}function te(r){R()||(r?(e.disabled=!0,n&&(n.hidden=!1,n.disabled=K)):(K=!1,e.disabled=!L(),n&&(n.hidden=!0,n.disabled=!1),ve()))}function Ae(r){if(R()||!r)return;const f=!!r.running;z=f,ce(r),s.textContent=vt(le==="ready"?{...r,mpv_ready:!0}:r),r.phase==="error"?s.dataset.state="error":delete s.dataset.state,f?(te(!0),r.phase==="mpv"&&r.mpv_progress>0?xe(Math.round(r.mpv_progress*100),100):r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?xe(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?xe(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?xe(r.done,r.total):ue():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?xe(r.done,r.total):ue(),Ie()):(de(),te(!1),!L()&&r.phase==="idle"&&Se(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&m?.(r))}function Ie(){de(),!R()&&(he=ae(()=>{he=null,We()},E))}async function We(){if(R())return;const r=U;try{const f=await g();if(R()||r!==U)return;Ae(f)}catch(f){if(R()||r!==U)return;z=!1,de(),ce(null),te(!1),s.textContent=f?.message||"Could not read library preparation status.",s.dataset.state="error"}}async function Oe(){if(R()||(Se(),z))return;const r=++U;try{const f=await g();if(R()||r!==U||!f)return;f.running?Ae(f):(ce(f),s.textContent=vt(le==="ready"?{...f,mpv_ready:!0}:f),f.phase==="error"?s.dataset.state="error":delete s.dataset.state,Se())}catch{}}async function Fe(){if(z||R())return;if(!L()){e.disabled=!0,s.textContent=gt,s.dataset.state="error";return}const r=++U,f=()=>R()||r!==U;z=!0,K=!1,Z=!1,de(),te(!0),ue(),delete s.dataset.state,ce(null),ke!=="ready"&&$e("checking"),s.textContent="Checking FFmpeg...";try{we=!0;let y=await $();if(f())return;if(we=!1,y&&(X(y),q?.(y)),K){z=!1,te(!1),s.textContent="Library preparation cancelled.";return}if(y?.state!=="ready"){if(Z=!0,y?.state!=="installing"){if(s.textContent="Installing FFmpeg...",$e("installing",0),J=j(H()).catch(T=>{if(T?.code==="INSTALL_ACTIVE")return $();throw T}),y=await J,J=null,f())return;y&&(X(y),q?.(y))}for(;!R()&&!K&&y?.state==="installing";){const T=Math.round((Number(y.progress)||0)*100);if(X(y),T>0?(xe(T,100),s.textContent=`Installing FFmpeg (${T}%)...`):(ue(),s.textContent="Installing FFmpeg..."),await pe(I),R()||K)break;if(y=await $(),f())return;y&&(X(y),q?.(y))}if(f())return;if(Z=!1,K||y?.state==="cancelled"){z=!1,te(!1),s.textContent="Library preparation cancelled.";return}if(y?.state!=="ready"){z=!1,te(!1),X({state:"error"}),s.textContent=y?.error?.message||y?.actionable_reason||"FFmpeg installation failed.",s.dataset.state="error";return}}if(K){z=!1,te(!1),s.textContent="Library preparation cancelled.";return}ue(),s.textContent="Preparing library...",J=P();const F=await J;if(J=null,f())return;Ae(F)}catch(y){if(f())return;J=null,(we||Z)&&ke!=="ready"&&X({state:"error"}),we=!1,Z=!1,z=!1,de(),ce(null),te(!1),s.textContent=y?.message||"Library preparation could not start.",s.dataset.state="error"}}async function a(){if(!z||R()||K)return;const r=++U;K=!0,de(),qe(),n&&(n.disabled=!0),s.textContent="Cancelling...";try{if(we){we=!1,z=!1,$e(ke||"pending"),te(!1),s.textContent="Library preparation cancelled.";return}const f=Z,y=J?await J:null,F=()=>R()||r!==U;if(r!==U)return;if(f){let B=y;if(B?.state!=="ready"||ne(B))try{B=await A()}catch(be){if(be?.code!=="NO_ACTIVE_INSTALL")throw be;B=null}if(F())return;for((!B||ne(B)&&!B.cancel_requested)&&(B=await $());!F()&&B&&(X(B),q?.(B),!!ne(B));){if(await pe(I),F())return;B=await $()}if(!B&&!F())throw new Error("Could not read FFmpeg installation status.");if(F())return;z=!1,ce(null),te(!1),s.textContent="Library preparation cancelled.";return}const T=await w();if(F())return;T?.running?Ie():Ae(T||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const Le=await Promise.allSettled([$(),C?.()]);!F()&&Le[0].status==="fulfilled"&&Le[0].value&&(X(Le[0].value),q?.(Le[0].value))}catch(f){if(R()||r!==U)return;z=!1,ce(null),te(!1),s.textContent=f?.message||"Could not cancel library preparation.",s.dataset.state="error"}finally{r===U&&(J=null,Z=!1)}}function p(){G=!0,e.removeEventListener?.("click",b),n?.removeEventListener?.("click",re),de(),qe()}Ve(V,!0),ce(null);function b(){Fe()}function re(){a()}return e.addEventListener("click",b),n?.addEventListener("click",re),{start:Fe,cancel:a,refresh:Oe,syncSaveCachesState:Se,setFfmpegStatus:X,setMpvStatus:Pe,destroy:p}}function en(e,n){const t=(Number(e)||0)/1048576,s=(Number(n)||0)/1048576;return s>0?`${t.toFixed(1)} / ${s.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function tn({button:e,status:n,link:t,installButton:s=null,cancelButton:i=null,progress:d=null,check:l,getStatus:o=null,startDownload:h=null,cancelDownload:c=null,flushProfile:v=null,applyUpdate:C=null,pollMs:N=400,setTimer:W=(S,_)=>typeof window<"u"?window.setTimeout(S,_):setTimeout(S,_),clearTimer:D=S=>typeof window<"u"?window.clearTimeout(S):clearTimeout(S),isDisposed:O=()=>!1}){if(!e||!n)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const S=e.textContent;let _=!1,V=!1,L=!1,H=!1,$=null,j=null,A="",g=!1,P="download";const w=()=>_||O();function q(){j!==null&&(D(j),j=null)}function m(){d&&(d.hidden=!0)}function E(){d&&(d.hidden=!1,d.max=1,d.removeAttribute("value"))}function I(u,x){if(!d)return;const M=Number(x)||0;if(M<=0){E();return}const ie=Math.max(0,Math.min(Number(u)||0,M));d.hidden=!1,d.max=M,d.value=ie,d.setAttribute("value",String(ie))}function ae(u){!s||!u||(P="download",s.textContent=`Update to v${u}`,s.hidden=!1,s.disabled=!1)}function Q(u){!s||!u||(P="apply",s.textContent=`Restart & install v${u}`,s.hidden=!1,s.disabled=!1)}function fe(){q(),!(w()||typeof o!="function")&&(j=W(()=>{j=null,z()},N))}function G(u){if(w()||!u||typeof u!="object")return;const x=String(u.phase||"idle"),M=String(u.version||A||"");if(M&&(A=M),u.running||x==="checking"||x==="downloading"||x==="verifying"||x==="extracting"){L=!0,e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete n.dataset.state,x==="downloading"?(n.textContent=`${M?`Downloading v${M}`:"Downloading update"} (${en(u.downloaded_bytes,u.total_bytes)})...`,Number(u.total_bytes)>0?I(u.downloaded_bytes,u.total_bytes):E()):x==="verifying"?(n.textContent="Verifying SHA-256 checksum...",E()):x==="extracting"?(n.textContent=M?`Extracting v${M}...`:"Extracting update...",E()):(n.textContent=u.message||"Checking release metadata...",E()),fe();return}if(L=!1,q(),m(),i&&(i.hidden=!0,i.disabled=!1),x==="ready"||u.ready){e.disabled=!1,n.textContent=`${M?`v${M}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,n.dataset.state="ok",Q(M||"latest");return}if(x==="applying"){H=!0,e.disabled=!0,s&&(s.disabled=!0),i&&(i.disabled=!0),delete n.dataset.state,n.textContent=M?`Restarting to install v${M}...`:"Restarting to install update...";return}if(x==="cancelled"){e.disabled=!1,delete n.dataset.state,n.textContent=u.message||"Update download cancelled.",A&&g&&ae(A);return}x==="error"&&(e.disabled=!1,n.textContent=u.error||u.message||"Automatic update failed.",n.dataset.state="error",A&&g&&ae(A))}async function z(){if(!(w()||typeof o!="function"))try{const u=await o();if(w())return;G(u)}catch(u){if(w())return;L=!1,q(),m(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=u?.message||"Could not read update status.",n.dataset.state="error"}}async function we(){if(!(w()||typeof o!="function"))try{const u=await o();if(w()||!u)return;(u.running||u.ready||u.phase==="ready"||u.phase==="applying")&&G(u)}catch{}}async function Z(){if(!(w()||V||L||H||typeof h!="function")){L=!0,q(),e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),E(),delete n.dataset.state,n.textContent=A?`Starting download for v${A}...`:"Starting update download...";try{const u=await h();if(w())return;G(u)}catch(u){if(w())return;L=!1,q(),m(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=u?.message||"Could not start the update download.",n.dataset.state="error",A&&g&&ae(A)}}}async function K(){if(!(w()||!L||H||typeof c!="function")){q(),i&&(i.disabled=!0),n.textContent="Cancelling update...";try{const u=await c();if(w())return;G(u||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(u){if(w())return;L=!1,m(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=u?.message||"Could not cancel the update download.",n.dataset.state="error"}}}async function U(){if(w()||H||typeof C!="function")return;H=!0,q(),e.disabled=!0,s&&(s.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),m(),delete n.dataset.state;const u=A;n.textContent=u?`Restarting to install v${u}...`:"Restarting to install update...";try{typeof v=="function"&&await Promise.resolve().then(()=>v()).catch(()=>{});const x=await C();if(w())return;x&&G({...x,phase:"applying"})}catch(x){if(w())return;H=!1,e.disabled=!1,s&&(s.disabled=!1),n.textContent=x?.message||"Could not install the update.",n.dataset.state="error"}}function J(){q(),$?.abort(),$=null}function ke(){_=!0,J()}async function he(){if(!(V||L||H||w())){V=!0,$=new AbortController,e.disabled=!0,e.textContent="Checking...",n.textContent="Checking GitHub for the latest release...",delete n.dataset.state,t&&(t.hidden=!0),s&&(s.hidden=!0),i&&(i.hidden=!0),m();try{const u=await l({signal:$.signal});if(w()||$?.signal.aborted)return;const x=u?.current_version||$t,M=u?.latest_version||"";if(u?.update_available&&M){A=M,g=u.can_self_update===!0;const ie=`Update available: v${M} (you have v${x}).`;n.textContent=!g&&u.update_disabled_reason?`${ie} ${u.update_disabled_reason}`:ie,n.dataset.state="ok",t&&(t.href=typeof u.release_url=="string"&&u.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?u.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),s&&(g?ae(M):s.hidden=!0)}else M?(A="",g=!1,n.textContent=`You are up to date (v${x}).`,n.dataset.state="ok",s&&(s.hidden=!0)):(A="",g=!1,n.textContent=mt,n.dataset.state="error")}catch{if(w()||$?.signal.aborted)return;n.textContent=mt,n.dataset.state="error"}finally{V=!1,$=null,w()||(!L&&!H&&(e.disabled=!1),e.textContent=S)}}}return e.addEventListener("click",()=>{he()}),s?.addEventListener("click",()=>{P==="apply"?U():Z()}),i?.addEventListener("click",()=>{K()}),{run:he,refresh:we,download:Z,cancelDownload:K,apply:U,cancel:J,destroy:ke}}function an({button:e,status:n,confirmClear:t,clear:s,onDone:i,isDisposed:d=()=>!1}){const l=e.textContent;let o=!1;async function h(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",n.hidden=!0,n.textContent="";try{await s(),d()||i()}catch{if(d())return;n.textContent=Xa,n.dataset.state="error",n.hidden=!1}finally{o=!1,d()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{h()}),{run:h}}var nn="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",sn="The limit is from 2% to 80%.",rn=5e3,on=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function ln(e,n,{save:t=Y,openAbout:s=cn,setTimer:i=(l,o)=>setTimeout(l,o),clearTimer:d=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),h=e.querySelector("[data-processor-limit-hint]"),c=e.querySelector("[data-processor-limit-hints]"),v=e.querySelector("[data-processor-limit-note]");let C=null;const N=()=>{C!==null&&d(C),C=null,c?.classList?.remove("is-noting"),v&&(v.textContent="")},W=()=>{v&&(C!==null&&d(C),c?.classList?.add("is-noting"),v.textContent=sn,C=i(()=>{C=null,N()},rn))};if(!l||!o)return;let D={processorUse:ft(n?.processorUse),processorLimit:ut(n?.processorLimit)};const O=()=>{const S=La(D);l.value=S.level,o.value=String(S.limit),o.disabled=!S.readsUse,h&&(h.textContent=on[S.level])};O(),l.addEventListener("change",()=>{D={processorUse:ft(l.value),processorLimit:null},N(),t(D),O()}),o.addEventListener("change",()=>{const S=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(S)&&(S<2||S>80)?W():N(),D={...D,processorLimit:ut(o.value)},t({processorLimit:D.processorLimit}),O()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",S=>{S.preventDefault(),s(e)})}function cn(e){Xe("about",Ee().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),dn())}function bt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function dn(){const e=document.getElementById("about-processor-use");if(e){bt(e);return}const n=document.getElementById("view-host");if(!n||typeof MutationObserver!="function")return;let t=0;const s=new MutationObserver(()=>{const d=document.getElementById("about-processor-use");d&&(i(),bt(d))});function i(){s.disconnect(),clearTimeout(t)}s.observe(n,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function Sn(){const e=document.getElementById("modal-host")||document.body,n=e.querySelector?.("[data-settings-modal]");if(n){n.querySelector?.('[data-act="close"]')?.focus();return}const t=Za();e.appendChild(t),t._activate?.()}export{Xa as CLEAR_CACHE_FAILED,Ka as MPV_DESKTOP_NOTE,Ga as MPV_LOCAL_VIDEO_HINT,gt as PRECACHE_CACHE_DISABLED_NOTE,kn as PRECACHE_POLL_MS,on as PROCESSOR_LIMIT_HINTS,rn as PROCESSOR_LIMIT_NOTE_MS,sn as PROCESSOR_LIMIT_RANGE_TEXT,nn as PROCESSOR_USE_HINT,mt as UPDATE_CHECK_FAILED,an as bindClearCache,Ja as bindLibraryPrecache,Qa as bindMpvSection,ln as bindProcessorUse,Mt as bindToolInstall,tn as bindUpdateCheck,vt as formatPrecacheStatus,Ya as mpvSettingsSectionHtml,cn as openProcessorAbout,Sn as openSettings};
