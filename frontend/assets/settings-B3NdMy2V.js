import{Bi as Tt,D as At,Ei as yt,H as It,Ht as Ft,Kr as Nt,L as Y,Mi as et,Rt,U as Ut,Ut as Dt,W as Ge,Wr as Ot,Wt as Vt,Zi as zt,Zr as wt,aa as jt,br as Bt,ci as Ht,d as Wt,ds as Gt,ei as Kt,en as Yt,fs as Zt,g as Le,hi as Qt,ia as Xt,n as Jt,o as ea,oa as kt,p as ta,pr as aa,r as na,ra as Ke,s as sa,t as ra,y as ia,yr as oa,zt as Xe}from"./state-Id2CAHj5.js";import{n as st}from"./sources-C6-_5kfX.js";import{Gt as la,I as rt,Kt as ca,Nt as da,S as pa,Ut as ua,Wt as fa,_ as ha,b as St,d as it,f as Ye,g as ma,h as Ct,i as ga,m as _t,p as ot,qt as va,v as ba,x as tt,y as ya}from"./index-DSUQavOa.js";import{t as wa}from"./shader-packs-panel-Ce85y9rX.js";import{r as ye}from"./capture-client-DGJM5_jQ.js";import{Sn as ka,en as Sa,on as Ca}from"./visualizer-settings-BjLdQCcx.js";import{n as lt}from"./tuner-background-DAnFWA5I.js";import{C as ct,b as dt,y as pt}from"./stream-quality-BCS7UeAR.js";import{d as ut,f as ft,n as _a,p as xa,r as La}from"./processor-budget-CxltLoGI.js";async function xt(e,{ensurePlaylists:n=!1}={}){return n&&await et(e),!Le().favorites.length&&!yt().length?{}:(Ht().loaded||await wt({request:e}),Kt())}async function Ea(e,n=ye){const t=e.include_images!==!1&&await xt(n,{ensurePlaylists:e.playlist_ids?.length!==0});return n("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function Pa(e){const n=new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:n.endsWith(".m3u8")?"hls":n.endsWith(".mpd")?"dash":t?"audio":"video",delivery:["radio","tv"].includes(e.type)?"live":"on-demand",_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function ht(e){if(!e.ok)throw new Error(e.error);return e}function $a(e,n){const t=new Set(Le().favorites.map(d=>d.id)),s=[],i=[],p=[];for(const d of e.favorites){const y=d.destination_id;if(!y)throw new Error("The pack is missing a destination favorite ID.");t.has(y)||(s.push(Pa({...d,id:y})),t.add(y)),i.push([y,d.categories]),p.push([y,e.favorite_names?.[d.id]||d.custom_name])}const l=ea(s,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");n.favorites=l.added,n.favorites_skipped=e.favorites.length-l.added;const o=new Set(e.categories);for(const[,d]of i)for(const y of d)o.add(y);const h=ht(da(o,i));n.categories=h.added,n.categories_skipped=h.skipped,n.names_skipped=ht(pa(p)).skipped}async function Ma(e,n=ye){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!ta())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,s]=await Promise.all([ga(e),xt(n)]),{names:i}=Qt(),p=Le().favorites.filter(d=>!ia(d)).map(d=>({id:d.id,title:d.title,stream_url:d.stream_url,effective_main:zt(d).main,custom_name:i.get(d.id)||d.custom_name||""}));let l,o;const h=[];try{l=await n("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:p,picture_keys:s,favorite_room:Math.max(0,ra-p.length)}}),o={...l.summary,favorites:0,categories:0},$a(l,o)}catch(d){h.push(d?.message||"Media pack import failed.")}finally{const[d,y]=await Promise.allSettled([et(n,{refresh:!0}),wt({request:n,afterCurrent:!0})]);d.status==="rejected"&&h.push("Could not refresh playlists."),y.status==="rejected"?h.push("Could not refresh station images."):y.value?.problem&&h.push("Could not refresh station images: "+y.value.problem),o&&jt()}if(h.length){const d=o?Et({...l,summary:o}).replace(/\.?$/,". "):"";throw new Error(d+h.join(" "))}return{...l,summary:o}}var Be=["other reason","other reasons"],qa=new Map([[["credential","credential_path"],["private credential","private credentials"]],[["opaque_token"],["access token","access tokens"]],[["not_public_address"],["local address","local addresses"]],[["nested_address"],["address inside an address","addresses inside addresses"]],[["unsafe_value","unsafe_path"],["unsafe address","unsafe addresses"]]].flatMap(([e,n])=>e.map(t=>[t,n]))),Ve=(e,[n,t])=>e+" "+(e===1?n:t);function Ta(e){if(!e||typeof e!="object"||Array.isArray(e))return"";const n=new Map;for(const[l,o]of Object.entries(e)){const h=Number(o);if(!Number.isInteger(h)||h<=0)continue;const d=qa.get(l)??Be;n.set(d,(n.get(d)||0)+h)}const t=[...n].sort((l,o)=>(l[0]===Be)-(o[0]===Be)||o[1]-l[1]),s=t.slice(0,2).filter(([l])=>l!==Be),i=t.reduce((l,[,o])=>l+o,0)-s.reduce((l,[,o])=>l+o,0),p=s.map(([l,o])=>Ve(o,l));return i&&p.push(Ve(i,Be)),p.length?" ("+p.join(", ")+")":""}function Lt({omitted_urls:e,omitted_streams:n,promoted_backups:t,skipped_images:s,local_favorites:i,withheld_reasons:p,skipped_unsupported_favorites:l,withheld_images:o,omitted_logos:h}){const d=[];return i&&d.push(i+" local-file "+(i===1?"favorite":"favorites")+" left out"),l>0&&d.push(Ve(l,["unsupported favorite","unsupported favorites"])+" left out"),s&&d.push(s+" skipped "+(s===1?"image":"images")),o>0&&d.push(Ve(o,["withheld image","withheld images"])),h>0&&d.push(Ve(h,["omitted logo","omitted logos"])),e&&d.push(e+" withheld "+(e===1?"address":"addresses")+Ta(p)),n&&d.push(n+" omitted "+(n===1?"entry":"entries")),t&&d.push(t+" promoted "+(t===1?"backup":"backups")),d.length?" "+d.join(", ")+".":""}function Aa(e,n){const t=[],s=e.withheld_names;if(Array.isArray(s)&&s.length){const i=e.omitted_streams>s.length?"Omitted channels include ":"Left out ";t.push(i+s.join(", ")+".")}return n?t.push("Private transfer only. Do not share this pack."):e.token_streams&&t.push(Ve(e.token_streams,["entry needs","entries need"])+' an access token. For a private backup, select "Include stream links with access tokens".'),t.join(`
`)}function Ia(e){if(!e)return"";const n=[[e.playlists,"playlist","playlists"],[e.favorites,"favorite","favorites"],[e.categories,"category","categories"],[e.images,"station image","station images"]].filter(([t])=>t>0).map(([t,s,i])=>t+" "+(t===1?s:i));return n.length?" Included "+n.join(", ")+".":" No items were included."}function Et({name:e,summary:n,...t}){const s=[[n.playlists,"playlist","playlists"],[n.favorites,"favorite","favorites"],[n.categories,"category","categories"],[n.images,"station image","station images"]],i=s.some(([o])=>o>0)?s.map(([o=0,h,d])=>"+"+o+" "+(o===1?h:d)).join(", "):"No new items were added",p=(n.playlists_skipped||0)+(n.favorites_skipped||0),l=[];return n.categories_skipped&&l.push(n.categories_skipped+(n.categories_skipped===1?" category":" categories")+" skipped at the limit"),n.names_skipped&&l.push(n.names_skipped+(n.names_skipped===1?" favorite name":" favorite names")+" skipped at the limit"),'Imported "'+e+'": '+i+(p?" ("+p+" duplicate"+(p===1?"":"s")+" skipped)":"")+(l.length?" ("+l.join(", ")+")":"")+"."+Lt(t)}function Fa(e,{list:n=et,flush:t=Ke,create:s=Ea,importFile:i=Ma,openFolder:p=tt}={}){const l=e.querySelector("[data-media-packs]"),o=l.querySelector("dialog"),h=o.querySelector("form"),d=l.querySelector('[role="status"]'),y=d.querySelector("[data-pack-title]"),L=d.querySelector("[data-pack-details]"),N=d.querySelector("[data-pack-notice]"),W=l.querySelector("[data-pack-folder]"),D=l.querySelector('input[type="file"]'),O=l.querySelector("[data-pack-export]"),S=l.querySelector("[data-pack-import]"),C=h.querySelector(".pack-dialog-error"),V=h.querySelector('[type="submit"]'),x=o.querySelector("[data-pack-cancel]"),H=V.textContent;function $(g,P,w="",M=""){l.isConnected&&(d.dataset.state=g,y.textContent=P,L.textContent=w,N.textContent=M,!o.open&&(g==="success"||g==="error")&&d.scrollIntoView?.({block:"nearest"}))}function j(g,P){$("error","Media Pack error",g),o.open&&(C.textContent=g,C.hidden=!1,P?P.focus():C.scrollIntoView?.({block:"nearest"}))}async function A(g){if(!O.disabled){O.disabled=S.disabled=!0,W.hidden=!0,y.textContent=L.textContent=N.textContent="",delete d.dataset.state,C.hidden=!0;try{await g()}catch(P){j(P?.message||"Media pack operation failed.")}finally{O.disabled=S.disabled=!1}}}O.addEventListener("click",()=>A(async()=>{$("busy","Loading playlists...");const g=await n();if(!l.isConnected)return;const P=h.querySelector("[data-pack-playlists]");P.replaceChildren(),P.parentElement.hidden=!g.length;for(const w of g){const M=document.createElement("label"),m=document.createElement("input");m.type="checkbox",m.name="playlist",m.value=w.id,m.checked=!0,M.append(m,document.createTextNode(w.name)),P.append(M)}h.elements.packName.value.trim()||(h.elements.packName.value=g.length===1&&g[0].name?.trim()||"My Media Pack"),h.elements.include_tokens.checked=!1,y.textContent="",delete d.dataset.state,o.showModal(),h.elements.packName.focus()})),o.addEventListener("close",()=>(W.hidden?O:W).focus({preventScroll:!0})),o.addEventListener("cancel",g=>{V.disabled&&g.preventDefault()}),x.addEventListener("click",()=>{x.disabled||o.close()}),h.addEventListener("submit",g=>{if(g.preventDefault(),V.disabled||!o.open)return;const P=new FormData(h),w=String(P.get("packName")||"").trim();if(!w)return j("Enter a pack name.",h.elements.packName);const M=P.getAll("type");if(!M.length)return j("Choose at least one media type.",h.querySelector('[name="type"]'));A(async()=>{x.disabled=V.disabled=!0,V.textContent="Exporting media pack...",$("busy",V.textContent);const m=P.has("include_tokens");try{const E=await t();if(!E?.saved)throw new Error(E?.error?.message||"Could not save your latest profile before exporting.");const I=await s({name:w,description:P.get("description"),media_types:M,include_tokens:m,playlist_ids:P.getAll("playlist"),include_favorites:P.has("favorites"),include_images:P.has("images")});if(!I?.filename||!I.path)throw new Error("The app did not confirm where the pack was saved.");W.hidden=!1,o.close(),$("success","Media Pack exported","Saved "+I.filename+" in app downloads ("+I.path+")."+Ia(I.summary)+Lt(I),Aa(I,m))}finally{x.disabled=V.disabled=!1,V.textContent=H}})}),S.addEventListener("click",()=>D.click()),D.addEventListener("change",()=>{const g=D.files[0];D.value="",g&&A(async()=>{$("busy","Importing media pack..."),$("success","Media Pack imported",Et(await i(g)))})}),W.addEventListener("click",async()=>{try{await p()}catch(g){j(g?.message||"Could not open the downloads folder.")}})}var Na="/api/v1/backup/create",Ra="Back up my data",Ua="Creating backup…",Da="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Oa="Backup failed: the backup could not be created.";function Pt(e={}){return ye(Na,{...e,method:"POST",body:{}})}function Ze(e){const n=Number(e);return Number.isInteger(n)&&n>0?n:0}function Qe(e,n,t){return`${e} ${e===1?n:t}`}function Va(e){const n=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let s=`Backup saved: ${n} (${Qe(Ze(t.favorites),"favorite","favorites")}, ${Qe(Ze(t.playlists),"playlist","playlists")})`;const i=Ze(t.favorites_skipped);return i&&(s+=`. ${Qe(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),s}var Je=class extends Error{constructor(e){super(Da),this.name="BackupFlushError",this.cause=e}};async function za({flush:e=Ke,create:n=Pt,suspend:t=kt}={}){const s=t();try{let i;try{i=await e()}catch(p){throw new Je(p)}if(i?.saved!==!0)throw new Je(null);return await n()}finally{s()}}function ja(e){if(e instanceof Je)return e.message;const n=typeof e?.message=="string"?e.message.trim():"";return n?`Backup failed: ${n}`:Oa}function Ba({button:e,status:n,openButton:t,flush:s=Ke,create:i=Pt,openFolder:p=tt,isDisposed:l=()=>!1}){let o=!1;t.hidden=!0;function h(L,N){n.textContent=L,n.dataset.state=N}async function d(){if(!o){o=!0,e.disabled=!0,e.textContent=Ua,t.hidden=!0,h("","checking");try{const L=await za({flush:s,create:i});if(l())return;h(Va(L),"ready"),t.hidden=!1}catch(L){if(l())return;h(ja(L),"error")}finally{o=!1,l()||(e.disabled=!1,e.textContent=Ra)}}}async function y(){t.disabled=!0;try{await p()}catch(L){if(l())return;h(`The folder could not be opened: ${typeof L?.message=="string"&&L.message.trim()?L.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{d()}),t.addEventListener("click",()=>{y()}),{backUp:d,open:y}}var Ha={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},$t="0.2.64",Wa="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",Ga="Embedded MPV activates in the Windows desktop app.";function Ka(){return`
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
            <span class="description" data-mpv-note hidden>${Ga}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${Wa}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function ne(e){return e?.installing===!0||e?.state==="installing"}function Mt(e,n,t,s){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(s))),n&&(n.style.width=s+"%")}function qt(e,n,t,s,i,p){const l=()=>ne(s())||["ready","checking"].includes(s()?.state);n.addEventListener("click",()=>{!n.disabled&&!l()&&i()},p);function o(h=!1){n.textContent=s()?.state==="ready"?e+" installed":"Install "+e,n.disabled=h||l(),t&&(t.disabled=n.disabled)}return o(!0),o}function Ya(e,{isDisposed:n=()=>!1,onStatus:t}={}){const s=new AbortController,i=()=>s.signal.aborted||n(),p=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),o=e.querySelector("[data-mpv-detail]"),h=e.querySelector("[data-mpv-progress]"),d=e.querySelector("[data-mpv-progress-bar]"),y=e.querySelector("[data-mpv-destination]"),L=e.querySelector('[data-act="mpv-install"]'),N=e.querySelector('[data-act="mpv-cancel"]'),W=e.querySelector('[data-act="mpv-remove"]'),D=e.querySelector("[data-mpv-note]"),O=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!L||!O)return{destroy(){}};let S=0,C=null,V=0,x=!1;function H(m){return Math.max(0,Math.min(100,Math.round((Number(m?.progress)||0)*100)))}function $(m){if(i())return;C=m,t?.(m);const E=ne(m),I=m?.cancel_requested===!0,ae=m?.state==="error";let Z="MPV not installed",fe="missing";if(m?.state==="ready"?(Z=m.version?`MPV installed (${m.version})`:"MPV installed",fe="ready"):E?(Z=I?"Cancelling MPV installation...":`Installing MPV (${H(m)}%)...`,fe="installing"):m?.state==="cancelled"?(Z="MPV installation cancelled",fe="cancelled"):ae&&(Z=m.error?.message||m.actionable_reason||"MPV could not be installed.",fe="error"),l.textContent!==Z&&(l.textContent=Z),l.dataset.state=fe,p){const G=I?"Cancelling MPV installation...":E?"Downloading the official Windows x86_64 build.":m?.state==="ready"?"MPV is ready for local video.":Z;p.textContent!==G&&(p.textContent=G)}o&&(o.textContent=[m?.version,m?.mpv_path].filter(Boolean).join(" | ")),Mt(h,d,E,H(m)),j(),D&&(D.hidden=m?.embedded_supported!==!1),E&&!x&&P()}function j(){const m=ne(C);M(x),N&&(N.hidden=!m,N.disabled=x||C?.cancel_requested===!0),W&&(W.disabled=x||m||C?.managed!==!0||C?.state!=="ready"),y&&C?.state==="ready"&&C.managed&&["portable","user"].includes(C.source)&&(y.value=C.source)}function A(m){if(i())return;j(),ne(C)&&!x&&P();const E=m?.message||"MPV status could not be checked.";p&&(p.textContent=E),C?.state!=="ready"&&(l.textContent=E,l.dataset.state="error")}async function g(m=!1){if(x&&!m)return;const E=++V;clearTimeout(S),S=0;try{const I=await la();!i()&&E===V&&$(I)}catch(I){const ae=fa();!i()&&E===V&&(!C&&ae&&!m?$(ae):A(I))}}function P(){clearTimeout(S),i()||(S=setTimeout(g,750))}async function w(m){if(!(x||i())){x=!0,++V,clearTimeout(S),j();try{const E=await m();E&&$({embedded_supported:C?.embedded_supported,...E}),await g(!0)}catch(E){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(E?.code)?await g(!0):A(E)}finally{x=!1,i()||(j(),ne(C)&&P())}}}O.checked=Le().settings.useMpvForLocalVideo!==!1,O.addEventListener("change",()=>Y({useMpvForLocalVideo:O.checked}),{signal:s.signal});const M=qt("MPV",L,y,()=>C,()=>{const m=y?.value==="user"?"user":"portable";w(()=>ca(m))},{signal:s.signal});return N?.addEventListener("click",()=>{ne(C)&&!N.disabled&&w(()=>ua())},{signal:s.signal}),W?.addEventListener("click",()=>{W.disabled||C?.managed!==!0||C.state!=="ready"||w(async()=>{const m=await va(C.source);return Wt("mpv-removed"),m})},{signal:s.signal}),g(),{refresh:g,destroy(){s.abort(),clearTimeout(S),S=0}}}function Za(){const e=Le(),n=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${Yt.map(({id:a,label:c})=>`<option value="${a}">${c}</option>`).join("")}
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
              ${Jt.map(a=>`<option value="${a}">${na[a]}</option>`).join("")}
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
              ${Ft.map(a=>`<option value="${a}">${Dt[a]}</option>`).join("")}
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
            ${Object.entries(Rt).map(([a,c])=>`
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
              ${Object.entries(aa).map(([a,c])=>`<option value="${a}">${c}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,c)=>{const v=-12+c;return`<option value="${v}">${v>0?"+":""}${v} dB</option>`}).join("")}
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
                  ${pt.map(a=>`<li><strong>${dt[a]}</strong>: ${Ha[a]}</li>`).join("")}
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
              <span class="description" id="settings-processor-use-hint">${an}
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
        ${Ka()}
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
              <span id="settings-station-images-note" class="description">${Ot}</span>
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
  `;const s=t.querySelector('select[data-field="theme"]');s.value=e.settings.theme,s.addEventListener("change",()=>Y({theme:s.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>Y({defaultMode:i.value}));const p=t.querySelector('select[data-field="libraryCardSize"]');p.value=At(e.settings.libraryCardSize),p.addEventListener("change",()=>Y({libraryCardSize:p.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=e.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>Y({hideFavoriteMoveButtons:l.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=Vt(e.settings.tunerCardSize),o.addEventListener("change",()=>Y({tunerCardSize:o.value}));const h=t.querySelectorAll("input[data-show-tab]"),d=t.querySelector('[data-act="processor-about"]');function y(a){for(const c of h)c.checked=Xe(c.dataset.showTab,a);d.hidden=!Xe("about",a)}y(e.settings);for(const a of h)a.disabled||a.addEventListener("change",()=>Y({tabsShown:{...Le().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const L=Ge("settings-change",y),N=t.querySelector('input[data-field="tunerVisualizerBackground"]');let W=null;N&&(N.checked=e.settings.tunerVisualizerBackground===!0,N.addEventListener("change",()=>Y({tunerVisualizerBackground:N.checked})),W=Ge("settings-change",a=>{N.checked=a.tunerVisualizerBackground===!0}));const D=t.querySelector('input[data-field="soundMeter"]');D.checked=e.settings.soundMeter!==!1,D.addEventListener("change",()=>Y({soundMeter:D.checked}));const O=t.querySelector('select[data-field="bestStreamMode"]');O.value=ct(e.settings),O.addEventListener("change",()=>Y({bestStreamMode:ct({bestStreamMode:O.value})}));const S=t.querySelector('[data-field="volumeLevelling"]'),C=t.querySelector('[data-field="levellingPreamp"]'),V=t.querySelector("[data-levelling-preamp]"),x=t.querySelector("#night-mode"),H=t.querySelector("#night-schedule"),$=t.querySelector("#night-start"),j=t.querySelector("#night-end");x.addEventListener("change",()=>Y(Zt(Le().settings,x.checked))),H.addEventListener("change",()=>Y({loudnessScheduleEnabled:H.checked,loudnessOverrideUntil:0}));for(const[a,c]of[[$,"loudnessScheduleStart"],[j,"loudnessScheduleEnd"]])a.addEventListener("change",()=>Y({[c]:a.value,loudnessOverrideUntil:0}));const A=Ge("loudness-change",a=>{x.checked=a});function g(a){x.checked=Gt(a).enabled,H.checked=a.loudnessScheduleEnabled,$.value=a.loudnessScheduleStart,j.value=a.loudnessScheduleEnd,$.disabled=j.disabled=!H.checked,S.value=oa(a),C.value=String(Bt(a)),V.hidden=S.value==="off"}g(e.settings);const P=Ge("settings-change",g);S.addEventListener("change",()=>Y({volumeLevelling:S.value})),C.addEventListener("change",()=>Y({levellingPreamp:Number(C.value)})),on(t,e.settings);const w=t.querySelector('input[data-field="showTechnicalDetails"]');w.checked=e.settings.showTechnicalDetails===!0,w.addEventListener("change",()=>Y({showTechnicalDetails:w.checked}));const M=t.querySelector('input[data-field="showExplicitContent"]');M.checked=e.settings.showExplicitContent===!0,M.addEventListener("change",()=>It(M.checked));const m=t.querySelector('input[data-field="recordingEnabled"]');m.checked=e.settings.recordingEnabled!==!1;const E=t.querySelector('select[data-field="recordingQuality"]');E.value=e.settings.recordingQuality,E.disabled=!m.checked,m.addEventListener("change",()=>{E.disabled=!m.checked,Y({recordingEnabled:m.checked})}),E.addEventListener("change",()=>Y({recordingQuality:E.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>Ut(a.dataset.source,a.checked));const I=t.querySelector("[data-ffmpeg-destination]"),ae=t.querySelector("[data-ffmpeg-summary]"),Z=t.querySelector("[data-ffmpeg-state]"),fe=t.querySelector("[data-ffmpeg-detail]"),G=t.querySelector("[data-ffmpeg-progress]"),z=t.querySelector("[data-ffmpeg-progress-bar]"),we=t.querySelector('[data-act="ffmpeg-install"]'),Q=t.querySelector('[data-act="ffmpeg-repair"]'),K=t.querySelector('[data-act="ffmpeg-cancel"]'),U=t.querySelector('[data-act="ffmpeg-remove"]'),J=t.querySelector("[data-ffmpeg-destination-note]"),ke=t.querySelector("[data-runtime-portable]"),he=t.querySelector("[data-runtime-downloads]"),u=t.querySelector("[data-runtime-tools]"),_=t.querySelector("[data-runtime-writable]"),q=t.querySelector('[data-act="open-downloads"]'),ie=t.querySelector("#settings-server-port"),Fe=t.querySelector('[data-act="save-server-port"]'),ee=t.querySelector("[data-server-port-status]");let Ce=0,Ne=0,se=null,oe=!1,me=null,k=!1;const le=Ya(t,{isDisposed:()=>k,onStatus:a=>me?.setMpvStatus(a)});function Me(){return I.value}function R(a){const c=Me()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${ot} from ${Ye}?

Download size: ${it}.
Destination: ${c}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function ze(a){if(k)return;window.clearTimeout(Ce),se=a;const c=ne(a),v=a.cancel_requested===!0,re=v&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);Z.textContent!==re&&(Z.textContent=re),Z.dataset.state=a.state,ae.textContent=v?"Cancelling FFmpeg installation...":c&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",fe.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),Mt(G,z,c,Math.round((a.progress||0)*100)),Re(),me?.setFfmpegStatus(a),c&&!oe&&qe()}function Re(){const a=se,c=ne(a);He(oe),Q.hidden=c||!["error","cancelled"].includes(a?.state),Q.disabled=oe||Q.hidden,K.hidden=!c,K.disabled=oe||a?.cancel_requested===!0,U.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),U.disabled=oe||c||U.hidden,U.hidden||(I.value=a.source)}function je(a){k||(Re(),ne(se)&&!oe&&qe(),se?.state!=="ready"&&(Z.textContent="Unavailable",Z.dataset.state="error"),ae.textContent=a?.message||"FFmpeg status could not be checked.")}async function Ue(a=!1){if(oe&&!a)return;const c=++Ne;window.clearTimeout(Ce);try{const v=await Ct();!k&&c===Ne&&ze(v)}catch(v){!k&&c===Ne&&je(v)}}function qe(){window.clearTimeout(Ce),k||(Ce=window.setTimeout(Ue,750))}async function ce(a){if(!(oe||k)){oe=!0,++Ne,window.clearTimeout(Ce),Re();try{const c=await a();k||ze(c)}catch(c){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(c?.code)?await Ue(!0):k||je(c)}finally{oe=!1,k||(Re(),ne(se)&&qe())}}}const He=qt("FFmpeg",we,I,()=>se,()=>{confirm(R("Install"))&&ce(()=>St(Me()))});Q.addEventListener("click",()=>{Q.disabled||Q.hidden||confirm(R("Repair"))&&ce(()=>ba(Me()))}),K.addEventListener("click",()=>{ne(se)&&!K.disabled&&ce(()=>_t())}),U.addEventListener("click",()=>{const a=se?.source;!U.disabled&&!U.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(I.value=a,ce(()=>ha(a)))}),Fe.addEventListener("click",async()=>{const a=Number(ie.value);if(!Number.isInteger(a)||a<1024||a>65535){ee.textContent="Enter a whole port number from 1024 through 65535.",ee.dataset.state="error",ie.focus();return}Fe.disabled=!0,ee.textContent="Saving your profile and local server port…",ee.dataset.state="checking";const c=kt();try{await Xt();const v=await ya(a),re=Number(v?.next_launch_port);ie.value=Number.isInteger(re)?String(re):String(a),ee.textContent=`Saved port ${ie.value}. Restart World Media to use it.`,ee.dataset.state="ready"}catch(v){ee.textContent=v?.message||"Local server port could not be saved.",ee.dataset.state="error"}finally{c(),k||(Fe.disabled=!1)}}),ma().then(a=>{if(k)return;ke.textContent=a.portable_root,he.textContent=a.downloads_root,u.textContent=a.tools_root,_.textContent=a.portable_writable?"Portable writable":"Portable read-only",_.dataset.state=a.portable_writable?"ready":"error";const c=Number.isInteger(a.server_port)?a.server_port:null,v=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;v&&(ie.value=String(v)),c&&v?(ee.textContent=c===v?`Using local port ${c}.`:`Using local port ${c}; port ${v} is saved for next launch.`,ee.dataset.state="ready"):(ee.textContent="Local server port unavailable.",ee.dataset.state="error"),a.portable_writable?J.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(se?.state!=="ready"&&!oe&&!ne(se)&&(I.value="LocalAppData"),J.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{k||(ke.textContent="Unavailable",he.textContent="Unavailable",u.textContent="Unavailable",_.textContent="Runtime status unavailable",_.dataset.state="error",J.textContent="Choose a destination; writability is verified before download.",ee.textContent="Local server port unavailable.",ee.dataset.state="error")}),q.addEventListener("click",async()=>{q.disabled=!0;try{if(await tt(),k)return;_.textContent="Downloads folder opened",_.dataset.state="ready"}catch(a){if(k)return;_.textContent=a?.message||"Downloads folder could not be opened",_.dataset.state="error"}finally{k||(q.disabled=!1)}}),Fa(t);const Ee=wa(t,document);Ba({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>k}),Nt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Tt()?[...Le().favorites,...yt()].map(a=>a?.title):null,isDisposed:()=>k}),Ue();const Pe=en({button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),check:({signal:a})=>ye("/api/v1/updates/check",{method:"GET",signal:a}),getStatus:()=>ye("/api/v1/updates/status",{method:"GET"}),startDownload:()=>ye("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>ye("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ke,applyUpdate:()=>ye("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>k});Pe.refresh(),tn({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:sa,onDone:()=>De(),isDisposed:()=>k});const ge=t.querySelector("[data-cache-save]"),X=t.querySelector("[data-cache-refresh]"),de=t.querySelector("[data-cache-age]"),$e=t.querySelector("[data-cache-size]"),pe=t.querySelector("[data-cache-status]"),ue=t.querySelector('[data-act="purge-cache"]'),_e=[ge,X,de,$e].filter(Boolean);for(const a of _e)a.disabled=!0;let ve=0;const Se=a=>{const c=Number(a)||0;return c<1024?`${c} B`:c<1048576?`${(c/1024).toFixed(1)} KB`:`${(c/1048576).toFixed(1)} MB`},te=(a,c="")=>{if(k||!a)return;const v=a.policy||{};ge&&typeof v.save_caches=="boolean"&&(ge.checked=v.save_caches),X&&v.catalog_refresh_hours!=null&&(X.value=String(v.catalog_refresh_hours)),X&&typeof v.save_caches=="boolean"&&(X.disabled=!v.save_caches),de&&v.max_age_days!=null&&(de.value=String(v.max_age_days)),$e&&v.max_size_mb!=null&&($e.value=String(v.max_size_mb));const re=`${Se(a.total_bytes)} cached (App & artwork: ${Se(a.app_cache_bytes)} · Browser: ${Se(a.browser_cache_bytes)}).`;pe&&(pe.textContent=c?`${c} ${re}`:re),me.syncSaveCachesState()},Te=async()=>{const a=++ve;try{const c=await ye("/api/v1/cache/status");if(k||a!==ve)return;for(const v of _e)v.disabled=!1;te(c)}catch{!k&&a===ve&&pe&&(pe.textContent="Cache status unavailable.")}},Ae=async()=>{const a=++ve;try{const c=await ye("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!ge?.checked,catalog_refresh_hours:Number(X?.value??6),max_age_days:Number(de?.value||0),max_size_mb:Number($e?.value||0)}});if(k||a!==ve)return;ge?.checked||rt();const v=c?.removed_files>0?`Pruned ${c.removed_files} files (${Se(c.freed_bytes)}).`:"Policy saved.";te(c?.stats,v),me.refresh()}catch{!k&&a===ve&&pe&&(pe.textContent="Could not update cache settings.")}};ge?.addEventListener("change",Ae),X?.addEventListener("change",Ae),de?.addEventListener("change",Ae),$e?.addEventListener("change",Ae),ue?.addEventListener("click",async()=>{if(!ue||ue.disabled)return;const a=++ve;ue.disabled=!0,pe&&(pe.textContent="Purging disposable cache...");try{const c=await ye("/api/v1/cache/purge",{method:"POST",body:{}});if(k||a!==ve)return;rt(),me.refresh(),te(c?.stats,`Purged ${c?.removed_files||0} files (${Se(c?.freed_bytes||0)}).`)}catch{!k&&a===ve&&pe&&(pe.textContent="Could not purge disposable cache.")}finally{k||(ue.disabled=!1)}}),me=Xa({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>le.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>ge?!!ge.checked:!0,getDestination:()=>Me(),onFfmpegStatus:()=>{k||Ue()},onFinished:()=>{k||Te()},isDisposed:()=>k}),se&&me.setFfmpegStatus(se),Te(),me.refresh();const We=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),De();return}if(a.key!=="Tab")return;const c=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(r=>r.getClientRects().length>0);if(!c.length)return;const v=c[0],re=c[c.length-1];a.shiftKey&&document.activeElement===v?(a.preventDefault(),re.focus()):!a.shiftKey&&document.activeElement===re&&(a.preventDefault(),v.focus())};function De(){if(k)return;k=!0,Ee(),Pe.destroy(),me.destroy(),window.clearTimeout(Ce),le.destroy(),W?.(),L(),P(),A();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",We),n?.focus&&n.focus()}t.querySelector('[data-act="close"]').addEventListener("click",De);let Ie=!1;return t.addEventListener("pointerdown",a=>{Ie=a.target!==t}),t.addEventListener("mousedown",a=>{Ie=a.target!==t}),t.addEventListener("click",a=>{const c=Ie;Ie=!1,a.target===t&&!c&&De()}),document.addEventListener("keydown",We),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var Qa="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",mt="Could not check for updates right now. Try again later.",gt='Enable "Save caches on disk" above before preparing your library.',yn=750;function vt(e){if(!e||typeof e!="object")return"";const n=e.phase||"idle";if(n==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),s=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),p=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),h=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&h>0)return s>1?`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files across ${s.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files)...`;const d=i===1?"item":"items";if(s>1){if(p&&t<s){const L=t+1;return i>0?`Scanning folder ${L.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${p}) - ${i.toLocaleString("en-US")} ${d} found...`:`Scanning folder ${L.toLocaleString("en-US")} of ${s.toLocaleString("en-US")} (${p})...`}const y=Math.min(t,s);return i>0?`Scanning local folders (${y.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${d})...`:`Scanning local folders (${y.toLocaleString("en-US")} / ${s.toLocaleString("en-US")} folders)...`}if(s===1){if(p)return i>0?`Scanning local folders (${p}, ${i.toLocaleString("en-US")} ${d} found)...`:`Scanning local folders (${p})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${d} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${d} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(n==="artwork"){const t=Number(e.art_total||0),s=Number(e.art_done||0);return t>0?`Caching artwork (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(n==="waveforms"){const t=Number(e.waveforms_total||0),s=Number(e.waveforms_done||0);return t>0?`Building waveforms (${s.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(n==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),s=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),p=t===1?"thumbnail":"thumbnails",l=s===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${p} and ${s.toLocaleString("en-US")} ${l}`;if(i>0&&(o+=` (${i.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return n==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":n==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":n==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function Oe(e,n){if(!e)return;const t=!!n;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function Xa({startButton:e,cancelButton:n,progress:t,statusEl:s,metaEl:i=null,ffmpegBadge:p=null,ffmpegCheckEl:l=null,ffmpegLabelEl:o=null,mpvBadge:h=null,mpvCheckEl:d=null,mpvLabelEl:y=null,onMpvChange:L=null,doneScanBadge:N=null,doneArtworkBadge:W=null,doneWaveformsBadge:D=null,scanCheckEl:O=null,artworkCheckEl:S=null,waveformsCheckEl:C=null,stepEl:V=null,isSaveCachesEnabled:x=()=>!0,getDestination:H=()=>"portable",getFfmpegStatus:$=Ct,startFfmpegInstall:j=St,cancelFfmpegInstall:A=_t,getPrecacheStatus:g=Ca,startPrecache:P=ka,cancelPrecache:w=Sa,onFfmpegStatus:M=null,onFinished:m=null,pollMs:E=750,ffmpegPollMs:I=750,setTimer:ae=(G,z)=>typeof window<"u"?window.setTimeout(G,z):setTimeout(G,z),clearTimer:Z=G=>typeof window<"u"?window.clearTimeout(G):clearTimeout(G),isDisposed:fe=()=>!1}={}){if(!e||!s)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let G=!1,z=!1,we=!1,Q=!1,K=!1,U=0,J=null,ke=null,he=null,u=null,_=null;const q=l||p?.querySelector?.("[data-precache-ffmpeg-check]")||null,ie=o||p?.querySelector?.("[data-precache-ffmpeg-label]")||null,Fe=N||i?.querySelector?.("[data-precache-done-scan]")||null,ee=W||i?.querySelector?.("[data-precache-done-artwork]")||null,Ce=D||i?.querySelector?.("[data-precache-done-waveforms]")||null,Ne=O||Fe?.querySelector?.("[data-precache-scan-check]")||null,se=S||ee?.querySelector?.("[data-precache-artwork-check]")||null,oe=C||Ce?.querySelector?.("[data-precache-waveforms-check]")||null,me=e.textContent||"Prepare library";let k=null,le,Me=!1;const R=()=>G||fe();function ze(){i&&Oe(i,!1)}function Re(r){if(!r||typeof r!="object")return!1;const f=Number(r.art_total||0),b=Number(r.waveforms_total||0),F=Number(r.scan_folders_total||0),T=typeof r.message=="string"?r.message:"";return f===0&&b===0&&F===0&&/no saved local folders/i.test(T)}function je(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(Re(r))return{scan:!1,artwork:!1,waveforms:!1};const f=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(b=>typeof r[b]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(f==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(f==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(f==="done"){const b=Number(r.waveforms_total||0),F=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(F)||b>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function Ue(r,f){return f?"active":r?"ready":"pending"}function qe(r,f,b,F){if(!r)return;const T=Ue(b,F);r.dataset.state=T,Oe(r,!1),f&&Oe(f,T!=="ready")}function ce(r){if(R())return;if(r&&typeof r=="object"){!Q&&typeof r.ffmpeg_ready=="boolean"&&!ke&&(r.ffmpeg_ready?X({state:"ready"}):Pe("missing"));const T=k;if(k=r,typeof r.mpv_ready=="boolean"){const xe=r.running&&r.phase==="mpv";r.mpv_ready?Me||Ee({state:"ready"},!1):le!=="ready"&&(xe?Ee({state:"installing",progress:r.mpv_progress,cancel_requested:K},!1):T?.phase==="mpv"&&r.phase==="cancelled"?Ee({state:"cancelled"},!1):r.mpv_error&&le!=="cancelled"?Ee({state:"error"},!1):le||Ee({state:"missing"},!1)),(T?.phase!==r.phase&&(xe||T?.phase==="mpv")||T?.mpv_ready===!1&&r.mpv_ready)&&L?.()}}const f=r&&typeof r=="object"?r:k,b=je(f),F=f&&typeof f=="object"&&f.phase||"";qe(Fe,Ne,b.scan,F==="scanning"),qe(ee,se,b.artwork,F==="artwork"),qe(Ce,oe,b.waveforms,F==="waveforms"),ze(),He(f)}function He(r){if(R()||!e)return;const f=je(r);!(r&&r.running)&&f.scan&&(!f.artwork||!f.waveforms||le&&le!=="ready")?e.textContent="Resume":e.textContent=me}function Ee(r,f=!0){R()||!r||(f&&(Me=!0),le=r.state,ge("MPV",h,d,y,le==="installing"&&r.cancel_requested?"cancelling":le,r.progress),He(k))}function Pe(r,f){ge("FFmpeg",p,q,ie,r,f)}function ge(r,f,b,F,T,xe=0){if(R()||!f)return;let B="pending",be=r,at=!1;if(T==="ready")B="ready",be=r,at=!0;else if(T==="installing"){const nt=Math.round((Number(xe)||0)*100);B="active",be=nt>0?`Installing ${r} (${nt}%)...`:`Installing ${r}...`}else T==="cancelling"?(B="active",be="Cancelling "+r+" installation..."):T==="checking"?(B="active",be=`Checking ${r}...`):T==="cancelled"?be=r+" installation cancelled":T==="error"&&(B="error",be=`${r} install failed`);f.dataset.state=B,Oe(f,!1),Oe(b,!at),F?F.textContent=be:f.textContent=be,ze()}function X(r){R()||!r||typeof r!="object"||(ke=r.state,Pe(r.state==="installing"&&r.cancel_requested?"cancelling":r.state||"missing",r.progress))}function de(){he!==null&&(Z(he),he=null)}function $e(){if(u!==null&&(Z(u),u=null),_){const r=_;_=null,r()}}function pe(r){return new Promise(f=>{_=f,u=ae(()=>{u=null,_=null,f()},r)})}function ue(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function _e(r,f){if(!t)return;t.hidden=!1;const b=Math.max(1,Number(f)||1),F=Math.max(0,Math.min(Number(r)||0,b));t.max=b,t.value=F,t.setAttribute("value",String(F))}function ve(){t&&(t.hidden=!0)}function Se(){if(R()||z)return;const r=!!x();e.disabled=!r,r?s.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(s.textContent="",delete s.dataset.state):(s.textContent=gt,delete s.dataset.state)}function te(r){R()||(r?(e.disabled=!0,n&&(n.hidden=!1,n.disabled=K)):(K=!1,e.disabled=!x(),n&&(n.hidden=!0,n.disabled=!1),ve()))}function Te(r){if(R()||!r)return;const f=!!r.running;z=f,ce(r),s.textContent=vt(le==="ready"?{...r,mpv_ready:!0}:r),r.phase==="error"?s.dataset.state="error":delete s.dataset.state,f?(te(!0),r.phase==="mpv"&&r.mpv_progress>0?_e(Math.round(r.mpv_progress*100),100):r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?_e(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?_e(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?_e(r.done,r.total):ue():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?_e(r.done,r.total):ue(),Ae()):(de(),te(!1),!x()&&r.phase==="idle"&&Se(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&m?.(r))}function Ae(){de(),!R()&&(he=ae(()=>{he=null,We()},E))}async function We(){if(R())return;const r=U;try{const f=await g();if(R()||r!==U)return;Te(f)}catch(f){if(R()||r!==U)return;z=!1,de(),ce(null),te(!1),s.textContent=f?.message||"Could not read library preparation status.",s.dataset.state="error"}}async function De(){if(R()||(Se(),z))return;const r=++U;try{const f=await g();if(R()||r!==U||!f)return;f.running?Te(f):(ce(f),s.textContent=vt(le==="ready"?{...f,mpv_ready:!0}:f),f.phase==="error"?s.dataset.state="error":delete s.dataset.state,Se())}catch{}}async function Ie(){if(z||R())return;if(!x()){e.disabled=!0,s.textContent=gt,s.dataset.state="error";return}const r=++U,f=()=>R()||r!==U;z=!0,K=!1,Q=!1,de(),te(!0),ue(),delete s.dataset.state,ce(null),ke!=="ready"&&Pe("checking"),s.textContent="Checking FFmpeg...";try{we=!0;let b=await $();if(f())return;if(we=!1,b&&(X(b),M?.(b)),K){z=!1,te(!1),s.textContent="Library preparation cancelled.";return}if(b?.state!=="ready"){if(Q=!0,b?.state!=="installing"){if(s.textContent="Installing FFmpeg...",Pe("installing",0),J=j(H()).catch(T=>{if(T?.code==="INSTALL_ACTIVE")return $();throw T}),b=await J,J=null,f())return;b&&(X(b),M?.(b))}for(;!R()&&!K&&b?.state==="installing";){const T=Math.round((Number(b.progress)||0)*100);if(X(b),T>0?(_e(T,100),s.textContent=`Installing FFmpeg (${T}%)...`):(ue(),s.textContent="Installing FFmpeg..."),await pe(I),R()||K)break;if(b=await $(),f())return;b&&(X(b),M?.(b))}if(f())return;if(Q=!1,K||b?.state==="cancelled"){z=!1,te(!1),s.textContent="Library preparation cancelled.";return}if(b?.state!=="ready"){z=!1,te(!1),X({state:"error"}),s.textContent=b?.error?.message||b?.actionable_reason||"FFmpeg installation failed.",s.dataset.state="error";return}}if(K){z=!1,te(!1),s.textContent="Library preparation cancelled.";return}ue(),s.textContent="Preparing library...",J=P();const F=await J;if(J=null,f())return;Te(F)}catch(b){if(f())return;J=null,(we||Q)&&ke!=="ready"&&X({state:"error"}),we=!1,Q=!1,z=!1,de(),ce(null),te(!1),s.textContent=b?.message||"Library preparation could not start.",s.dataset.state="error"}}async function a(){if(!z||R()||K)return;const r=++U;K=!0,de(),$e(),n&&(n.disabled=!0),s.textContent="Cancelling...";try{if(we){we=!1,z=!1,Pe(ke||"pending"),te(!1),s.textContent="Library preparation cancelled.";return}const f=Q,b=J?await J:null,F=()=>R()||r!==U;if(r!==U)return;if(f){let B=b;if(B?.state!=="ready"||ne(B))try{B=await A()}catch(be){if(be?.code!=="NO_ACTIVE_INSTALL")throw be;B=null}if(F())return;for((!B||ne(B)&&!B.cancel_requested)&&(B=await $());!F()&&B&&(X(B),M?.(B),!!ne(B));){if(await pe(I),F())return;B=await $()}if(!B&&!F())throw new Error("Could not read FFmpeg installation status.");if(F())return;z=!1,ce(null),te(!1),s.textContent="Library preparation cancelled.";return}const T=await w();if(F())return;T?.running?Ae():Te(T||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const xe=await Promise.allSettled([$(),L?.()]);!F()&&xe[0].status==="fulfilled"&&xe[0].value&&(X(xe[0].value),M?.(xe[0].value))}catch(f){if(R()||r!==U)return;z=!1,ce(null),te(!1),s.textContent=f?.message||"Could not cancel library preparation.",s.dataset.state="error"}finally{r===U&&(J=null,Q=!1)}}function c(){G=!0,e.removeEventListener?.("click",v),n?.removeEventListener?.("click",re),de(),$e()}Oe(V,!0),ce(null);function v(){Ie()}function re(){a()}return e.addEventListener("click",v),n?.addEventListener("click",re),{start:Ie,cancel:a,refresh:De,syncSaveCachesState:Se,setFfmpegStatus:X,setMpvStatus:Ee,destroy:c}}function Ja(e,n){const t=(Number(e)||0)/1048576,s=(Number(n)||0)/1048576;return s>0?`${t.toFixed(1)} / ${s.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function en({button:e,status:n,link:t,installButton:s=null,cancelButton:i=null,progress:p=null,check:l,getStatus:o=null,startDownload:h=null,cancelDownload:d=null,flushProfile:y=null,applyUpdate:L=null,pollMs:N=400,setTimer:W=(S,C)=>typeof window<"u"?window.setTimeout(S,C):setTimeout(S,C),clearTimer:D=S=>typeof window<"u"?window.clearTimeout(S):clearTimeout(S),isDisposed:O=()=>!1}){if(!e||!n)return{run:async()=>{},refresh:async()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const S=e.textContent;let C=!1,V=!1,x=!1,H=!1,$=null,j=null,A="",g=!1,P="download";const w=()=>C||O();function M(){j!==null&&(D(j),j=null)}function m(){p&&(p.hidden=!0)}function E(){p&&(p.hidden=!1,p.max=1,p.removeAttribute("value"))}function I(u,_){if(!p)return;const q=Number(_)||0;if(q<=0){E();return}const ie=Math.max(0,Math.min(Number(u)||0,q));p.hidden=!1,p.max=q,p.value=ie,p.setAttribute("value",String(ie))}function ae(u){!s||!u||(P="download",s.textContent=`Update to v${u}`,s.hidden=!1,s.disabled=!1)}function Z(u){!s||!u||(P="apply",s.textContent=`Restart & install v${u}`,s.hidden=!1,s.disabled=!1)}function fe(){M(),!(w()||typeof o!="function")&&(j=W(()=>{j=null,z()},N))}function G(u){if(w()||!u||typeof u!="object")return;const _=String(u.phase||"idle"),q=String(u.version||A||"");if(q&&(A=q),u.running||_==="checking"||_==="downloading"||_==="verifying"||_==="extracting"){x=!0,e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete n.dataset.state,_==="downloading"?(n.textContent=`${q?`Downloading v${q}`:"Downloading update"} (${Ja(u.downloaded_bytes,u.total_bytes)})...`,Number(u.total_bytes)>0?I(u.downloaded_bytes,u.total_bytes):E()):_==="verifying"?(n.textContent="Verifying SHA-256 checksum...",E()):_==="extracting"?(n.textContent=q?`Extracting v${q}...`:"Extracting update...",E()):(n.textContent=u.message||"Checking release metadata...",E()),fe();return}if(x=!1,M(),m(),i&&(i.hidden=!0,i.disabled=!1),_==="ready"||u.ready){e.disabled=!1,n.textContent=`${q?`v${q}`:"The update"} is verified and ready. Your favorites and data folder stay untouched.`,n.dataset.state="ok",Z(q||"latest");return}if(_==="applying"){H=!0,e.disabled=!0,s&&(s.disabled=!0),i&&(i.disabled=!0),delete n.dataset.state,n.textContent=q?`Restarting to install v${q}...`:"Restarting to install update...";return}if(_==="cancelled"){e.disabled=!1,delete n.dataset.state,n.textContent=u.message||"Update download cancelled.",A&&g&&ae(A);return}_==="error"&&(e.disabled=!1,n.textContent=u.error||u.message||"Automatic update failed.",n.dataset.state="error",A&&g&&ae(A))}async function z(){if(!(w()||typeof o!="function"))try{const u=await o();if(w())return;G(u)}catch(u){if(w())return;x=!1,M(),m(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=u?.message||"Could not read update status.",n.dataset.state="error"}}async function we(){if(!(w()||typeof o!="function"))try{const u=await o();if(w()||!u)return;(u.running||u.ready||u.phase==="ready"||u.phase==="applying")&&G(u)}catch{}}async function Q(){if(!(w()||V||x||H||typeof h!="function")){x=!0,M(),e.disabled=!0,s&&(s.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),E(),delete n.dataset.state,n.textContent=A?`Starting download for v${A}...`:"Starting update download...";try{const u=await h();if(w())return;G(u)}catch(u){if(w())return;x=!1,M(),m(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=u?.message||"Could not start the update download.",n.dataset.state="error",A&&g&&ae(A)}}}async function K(){if(!(w()||!x||H||typeof d!="function")){M(),i&&(i.disabled=!0),n.textContent="Cancelling update...";try{const u=await d();if(w())return;G(u||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(u){if(w())return;x=!1,m(),e.disabled=!1,i&&(i.hidden=!0),n.textContent=u?.message||"Could not cancel the update download.",n.dataset.state="error"}}}async function U(){if(w()||H||typeof L!="function")return;H=!0,M(),e.disabled=!0,s&&(s.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),m(),delete n.dataset.state;const u=A;n.textContent=u?`Restarting to install v${u}...`:"Restarting to install update...";try{typeof y=="function"&&await Promise.resolve().then(()=>y()).catch(()=>{});const _=await L();if(w())return;_&&G({..._,phase:"applying"})}catch(_){if(w())return;H=!1,e.disabled=!1,s&&(s.disabled=!1),n.textContent=_?.message||"Could not install the update.",n.dataset.state="error"}}function J(){M(),$?.abort(),$=null}function ke(){C=!0,J()}async function he(){if(!(V||x||H||w())){V=!0,$=new AbortController,e.disabled=!0,e.textContent="Checking...",n.textContent="Checking GitHub for the latest release...",delete n.dataset.state,t&&(t.hidden=!0),s&&(s.hidden=!0),i&&(i.hidden=!0),m();try{const u=await l({signal:$.signal});if(w()||$?.signal.aborted)return;const _=u?.current_version||$t,q=u?.latest_version||"";if(u?.update_available&&q){A=q,g=u.can_self_update===!0;const ie=`Update available: v${q} (you have v${_}).`;n.textContent=!g&&u.update_disabled_reason?`${ie} ${u.update_disabled_reason}`:ie,n.dataset.state="ok",t&&(t.href=typeof u.release_url=="string"&&u.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?u.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),s&&(g?ae(q):s.hidden=!0)}else q?(A="",g=!1,n.textContent=`You are up to date (v${_}).`,n.dataset.state="ok",s&&(s.hidden=!0)):(A="",g=!1,n.textContent=mt,n.dataset.state="error")}catch{if(w()||$?.signal.aborted)return;n.textContent=mt,n.dataset.state="error"}finally{V=!1,$=null,w()||(!x&&!H&&(e.disabled=!1),e.textContent=S)}}}return e.addEventListener("click",()=>{he()}),s?.addEventListener("click",()=>{P==="apply"?U():Q()}),i?.addEventListener("click",()=>{K()}),{run:he,refresh:we,download:Q,cancelDownload:K,apply:U,cancel:J,destroy:ke}}function tn({button:e,status:n,confirmClear:t,clear:s,onDone:i,isDisposed:p=()=>!1}){const l=e.textContent;let o=!1;async function h(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",n.hidden=!0,n.textContent="";try{await s(),p()||i()}catch{if(p())return;n.textContent=Qa,n.dataset.state="error",n.hidden=!1}finally{o=!1,p()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{h()}),{run:h}}var an="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",nn="The limit is from 2% to 80%.",sn=5e3,rn=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function on(e,n,{save:t=Y,openAbout:s=ln,setTimer:i=(l,o)=>setTimeout(l,o),clearTimer:p=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),h=e.querySelector("[data-processor-limit-hint]"),d=e.querySelector("[data-processor-limit-hints]"),y=e.querySelector("[data-processor-limit-note]");let L=null;const N=()=>{L!==null&&p(L),L=null,d?.classList?.remove("is-noting"),y&&(y.textContent="")},W=()=>{y&&(L!==null&&p(L),d?.classList?.add("is-noting"),y.textContent=nn,L=i(()=>{L=null,N()},sn))};if(!l||!o)return;let D={processorUse:ft(n?.processorUse),processorLimit:ut(n?.processorLimit)};const O=()=>{const S=xa(D);l.value=S.level,o.value=String(S.limit),o.disabled=!S.readsUse,h&&(h.textContent=rn[S.level])};O(),l.addEventListener("change",()=>{D={processorUse:ft(l.value),processorLimit:null},N(),t(D),O()}),o.addEventListener("change",()=>{const S=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(S)&&(S<2||S>80)?W():N(),D={...D,processorLimit:ut(o.value)},t({processorLimit:D.processorLimit}),O()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",S=>{S.preventDefault(),s(e)})}function ln(e){Xe("about",Le().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),cn())}function bt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function cn(){const e=document.getElementById("about-processor-use");if(e){bt(e);return}const n=document.getElementById("view-host");if(!n||typeof MutationObserver!="function")return;let t=0;const s=new MutationObserver(()=>{const p=document.getElementById("about-processor-use");p&&(i(),bt(p))});function i(){s.disconnect(),clearTimeout(t)}s.observe(n,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function wn(){const e=document.getElementById("modal-host")||document.body,n=e.querySelector?.("[data-settings-modal]");if(n){n.querySelector?.('[data-act="close"]')?.focus();return}const t=Za();e.appendChild(t),t._activate?.()}export{Qa as CLEAR_CACHE_FAILED,Ga as MPV_DESKTOP_NOTE,Wa as MPV_LOCAL_VIDEO_HINT,gt as PRECACHE_CACHE_DISABLED_NOTE,yn as PRECACHE_POLL_MS,rn as PROCESSOR_LIMIT_HINTS,sn as PROCESSOR_LIMIT_NOTE_MS,nn as PROCESSOR_LIMIT_RANGE_TEXT,an as PROCESSOR_USE_HINT,mt as UPDATE_CHECK_FAILED,tn as bindClearCache,Xa as bindLibraryPrecache,Ya as bindMpvSection,on as bindProcessorUse,qt as bindToolInstall,en as bindUpdateCheck,vt as formatPrecacheStatus,Ka as mpvSettingsSectionHtml,ln as openProcessorAbout,wn as openSettings};
