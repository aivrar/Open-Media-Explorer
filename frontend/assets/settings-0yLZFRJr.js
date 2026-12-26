import{$i as Ft,$s as At,B as Y,Er as Nt,G as Ut,Gi as tt,Gs as Rt,Gt as Vt,J as Ve,Js as Ot,K as Dt,Kt as Je,Mr as zt,Nr as Bt,Oi as jt,Qs as Ht,Ws as Wt,Xs as Gt,Xt as Kt,Ys as Yt,Yt as Zt,Zs as Qt,Zt as Xt,ai as Jt,b as ea,ba as ta,d as bt,ec as aa,fa as na,g as me,k as sa,n as ra,o as ia,p as oa,pi as la,qs as nt,r as ca,ri as da,s as pa,sn as ua,t as fa,tc as ha,ui as yt,va as Ke,xa as kt,xi as ma,ya as ga,zi as wt}from"./state-BSOnVCRA.js";import{Ft as va,Gn as ba,I as st,It as ya,Jn as ka,Jt as wa,Kn as Sa,Mt as Ca,Nt as _a,Pt as xa,Yn as La,_ as Ea,an as Pa,b as St,d as rt,f as Ze,g as qa,h as Ct,i as Ma,m as _t,p as it,qn as Ta,v as $a,x as at,y as Ia}from"./index-wIl1H_xL.js";import{n as ot}from"./sources-DQYZiR3Y.js";import{t as Fa}from"./shader-packs-panel-Ce85y9rX.js";import{r as xe}from"./capture-client-DGJM5_jQ.js";import{t as Aa}from"./item-model-CIm2N40l.js";import{Cn as Na,en as Ua,sn as Ra}from"./visualizer-settings-IKChv7at.js";import{b as lt,d as Va,n as ct,u as Oa,x as Da,y as dt}from"./tuner-background-BVFn9568.js";import{C as pt,b as ut,y as ft}from"./stream-quality-BCS7UeAR.js";async function xt(e,{ensurePlaylists:s=!1}={}){return s&&await tt(e),!me().favorites.length&&!wt().length?{}:(ma().loaded||await yt({request:e}),la())}async function za(e,s=xe){const t=e.include_images!==!1&&await xt(s,{ensurePlaylists:e.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function Ba(e){const s=e.needs_url===!0,t=s?"":new URL(e.stream_url).pathname.toLowerCase(),n=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:s?"":Aa(t,n?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...s&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function ht(e){if(!e.ok)throw new Error(e.error);return e}function ja(e,s){const t=new Set(me().favorites.map(p=>p.id)),n=[],i=[],u=[];for(const p of e.favorites){const b=p.destination_id;if(!b)throw new Error("The pack is missing a destination favorite ID.");t.has(b)||(n.push(Ba({...p,id:b})),t.add(b)),i.push([b,p.categories]),u.push([b,e.favorite_names?.[p.id]||p.custom_name])}const l=ia(n,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=l.added,s.placeholders=n.filter(p=>p.needsUrl).length,s.favorites_skipped=e.favorites.length-l.added;const o=new Set(e.categories);for(const[,p]of i)for(const b of p)o.add(b);const h=ht(Pa(o,i));s.categories=h.added,s.categories_skipped=h.skipped,s.names_skipped=ht(wa(u)).skipped}async function Ha(e,s=xe){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!oa())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,n]=await Promise.all([Ma(e),xt(s)]),{names:i}=jt(),u=me().favorites.filter(p=>!ea(p)).map(p=>({id:p.id,title:p.title,stream_url:p.stream_url||p.streamUrl,effective_main:na(p).main,custom_name:i.get(p.id)||p.custom_name||""}));let l,o;const h=[];try{l=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:u,picture_keys:n,favorite_room:Math.max(0,fa-u.length)}}),o={...l.summary,favorites:0,placeholders:0,categories:0},ja(l,o)}catch(p){h.push(p?.message||"Media pack import failed.")}finally{const[p,b]=await Promise.allSettled([tt(s,{refresh:!0}),yt({request:s,afterCurrent:!0})]);p.status==="rejected"&&h.push("Could not refresh playlists."),b.status==="rejected"?h.push("Could not refresh station images."):b.value?.problem&&h.push("Could not refresh station images: "+b.value.problem),o&&ta()}if(h.length){const p=o?Et({...l,summary:o}).replace(/\.?$/,". "):"";throw new Error(p+h.join(" "))}return{...l,placeholders:o.placeholders,summary:o}}var ce=(e,s,t=s+"s")=>e+" "+(e===1?s:t);function Lt(e,s=!1){if(!e)return"";const t=[[e.playlists,"playlist"],[e.favorites,"favorite"],[e.categories,"category","categories"],[e.images,"image"]].filter(([n])=>n>0).map(n=>ce(...n));return t.length?(s?" Added ":" Included ")+t.join(", ")+".":s?" No new items were added.":" No items were included."}function Et({name:e,summary:s}){return'Imported "'+e+'".'+Lt(s,!0)}function Wa(e,s){return s?"Private transfer only. Do not share this pack.":e.token_streams?'For a backup on your own devices, select "Include stream links with access tokens".':""}function Ga(e,s,t){const{summary:n={},playlist_results:i=[]}=s,u=[];function l(g,S){const P=document.createElement("li");P.className="is-"+g,P.textContent=S,u.push(P)}const o=n.placeholders??s.placeholders??0,h=n.favorites-o;if(h>0&&l("ok",ce(h,"favorite")+" ready to play"),o){const g=(s.placeholder_names||[]).slice(0,3),S=o-g.length,P=g.length?" - "+g.join(", ")+(S>0?" and "+S+" more":""):"";l("warn",ce(o,"favorite needs a stream URL","favorites need stream URLs")+P)}const p=t?" added":" included";n.categories&&l("ok",ce(n.categories,"category","categories")+p),n.images&&l("ok",ce(n.images,"station image")+p),s.local_favorites&&l("skipped",ce(s.local_favorites,"local file favorite")+" skipped (on this computer only)"),s.skipped_unsupported_favorites&&l("skipped",ce(s.skipped_unsupported_favorites,"favorite")+" skipped (unsupported links)");const b=(s.skipped_images||0)+(s.withheld_images||0);b&&l("skipped",ce(b,"image")+" skipped"),s.omitted_logos&&l("skipped",ce(s.omitted_logos,"station logo")+" skipped"),n.categories_skipped&&l("skipped",ce(n.categories_skipped,"category","categories")+" skipped (limit reached)"),n.names_skipped&&l("skipped",ce(n.names_skipped,"favorite name")+" skipped (limit reached)"),n.favorites_skipped&&l("skipped",ce(n.favorites_skipped,"favorite")+" skipped (already saved)"),i.length||(n.playlists&&l("ok",ce(n.playlists,"playlist")+p),n.playlists_skipped&&l("skipped",ce(n.playlists_skipped,"playlist")+" skipped (already saved)"));for(const{name:g,status:S,added:P,skipped:A,duplicate:U}of i){const C=g+" - ";S==="added"?l("ok",C+ce(P,"channel")+p):S==="partial"?l("warn",C+P+p+", "+A+" skipped (private or unsupported links)"):U?l("skipped",C+"skipped (already saved)"):l("skipped",C+(A?ce(A,"channel")+" skipped (private or unsupported links)":"skipped (no matching channels)"))}e.replaceChildren(...u),e.scrollTop=0}function Ka(e,{list:s=tt,flush:t=Ke,create:n=za,importFile:i=Ha,openFolder:u=at}={}){const l=e.querySelector("[data-media-packs]"),o=l.querySelector("dialog"),h=o.querySelector("form"),p=l.querySelector('[role="status"]'),b=p.querySelector("[data-pack-title]"),g=p.querySelector("[data-pack-details]"),S=p.querySelector("[data-pack-checklist]"),P=p.querySelector("[data-pack-notice]"),A=l.querySelector("[data-pack-folder]"),U=l.querySelector('input[type="file"]'),C=l.querySelector("[data-pack-export]"),M=l.querySelector("[data-pack-import]"),Z=h.querySelector(".pack-dialog-error"),D=h.querySelector(".pack-dialog-fields"),W=h.querySelector("[data-pack-progress]"),H=W.querySelector("[data-pack-elapsed]"),J=h.querySelector('[type="submit"]'),L=o.querySelector("[data-pack-cancel]");let y=!1,T=!1,ee=!1,O=null,m,k;function N(){O!==null&&clearInterval(O),O=null,W.hidden=!0,H.textContent=""}function te(){delete p.dataset.state,b.textContent=g.textContent=P.textContent="",S.replaceChildren()}function G(){p.dataset.state==="busy"&&te()}function I(){o.isConnected&&l.isConnected||(N(),G(),o.open&&o.close())}function B(){const x=performance.now();W.hidden=!1,H.textContent="(0s)",O=setInterval(()=>{if(!o.isConnected||!l.isConnected)return I();if(!o.open)return N();H.textContent="("+Math.floor((performance.now()-x)/1e3)+"s)"},1e3),typeof MutationObserver=="function"&&o.ownerDocument&&(m=new MutationObserver(I),m.observe(o.ownerDocument,{childList:!0,subtree:!0})),W.focus({preventScroll:!0})}function F(){ee=!1,N(),m?.disconnect(),m=void 0}function K(x,$,ne="",X="",Q,ie=!1){T||!l.isConnected||(p.dataset.state=x,b.textContent=$,g.textContent=ne,P.textContent=X,Q?Ga(S,Q,ie):S.replaceChildren(),!o.open&&(x==="success"||x==="error")&&p.scrollIntoView?.({block:"nearest"}))}function oe(){k?.removeAttribute("aria-invalid"),k?.removeAttribute("aria-describedby"),k=void 0,Z.textContent=""}function j(x,$){if(!T){if(!o.open||!o.isConnected)return K("error","Media Pack error",x);oe(),Z.textContent=x,$?(k=$,$.setAttribute("aria-invalid","true"),$.setAttribute("aria-describedby",Z.id),$.focus()):Z.scrollIntoView?.({block:"nearest"})}}async function ae(x){if(y||T)return;y=!0;const $=C.disabled,ne=M.disabled;C.disabled=M.disabled=!0,A.hidden=!0,te(),oe();try{await x()}catch(X){j(X?.message||"Media pack operation failed.")}finally{C.disabled=$,M.disabled=ne,y=!1,G(),!T&&l.isConnected&&l.ownerDocument?.activeElement===p&&(A.hidden?C:A).focus({preventScroll:!0})}}return C.addEventListener("click",()=>!o.open&&ae(async()=>{K("busy","Loading playlists...");const x=await s();if(T||!l.isConnected||!o.isConnected)return;const $=h.querySelector("[data-pack-playlists]"),ne=new Map([...$.querySelectorAll("input")].map(Q=>[Q.value,Q])),X=[];$.parentElement.hidden=!x.length;for(const Q of x){const ie=document.createElement("label"),se=document.createElement("input");se.type="checkbox",se.name="playlist",se.value=Q.id;const le=ne.get(Q.id);se.checked=le?.checked??!0,se.disabled=le?.disabled??!1,ie.append(se,document.createTextNode(Q.name)),X.push(ie)}$.replaceChildren(...X),h.elements.packName.value.trim()||(h.elements.packName.value=x.length===1&&x[0].name?.trim()||"My Media Pack"),G(),o.showModal(),h.elements.packName.focus()})),o.addEventListener("close",()=>{o.open||T||!l.isConnected||!o.isConnected||(N(),oe(),ee?(K("busy","Exporting media pack..."),p.focus({preventScroll:!0})):y||(A.hidden?C:A).focus({preventScroll:!0}))}),o.addEventListener("cancel",x=>{J.disabled&&x.preventDefault()}),L.addEventListener("click",()=>{L.disabled||o.close()}),h.addEventListener("input",({target:x})=>{k&&x.name===k.name&&oe()}),h.addEventListener("submit",x=>{if(x.preventDefault(),y||T||J.disabled||!o.open)return;const $=new FormData(h),ne=String($.get("packName")||"").trim();if(!ne)return j("Enter a pack name.",h.elements.packName);const X=$.getAll("type");if(!X.length)return j("Choose at least one media type.",h.querySelector('[name="type"]'));ae(async()=>{const Q=Array.from(h.elements).filter(se=>!se.disabled),ie=$.has("include_tokens");try{D.setAttribute("aria-busy","true");for(const _e of Q)_e.disabled=!0;ee=!0,B();const se=await t();if(!se?.saved)throw new Error(se?.error?.message||"Could not save your latest profile before exporting.");const le=await n({name:ne,description:$.get("description"),media_types:X,include_tokens:ie,playlist_ids:$.getAll("playlist"),include_favorites:$.has("favorites"),include_images:$.has("images")});if(!le?.filename||!le.path)throw new Error("The app did not confirm where the pack was saved.");if(T||!l.isConnected)return;ee=!1,o.open&&o.isConnected&&o.close(),A.hidden=!1,K("success","Media Pack exported","Saved "+le.filename+" in Downloads."+Lt(le.summary),Wa(le,ie),le)}finally{F();for(const se of Q)se.disabled=!1;D.removeAttribute("aria-busy"),!T&&o.open&&o.isConnected&&J.focus({preventScroll:!0})}})}),M.addEventListener("click",()=>U.click()),U.addEventListener("change",()=>{const x=U.files[0];U.value="",x&&!o.open&&ae(async()=>{K("busy","Importing media pack...");const $=await i(x);K("success","Media Pack imported",Et($),"",$,!0)})}),A.addEventListener("click",async()=>{try{await u()}catch(x){!y&&!o.open&&!A.hidden&&j(x?.message||"Could not open the downloads folder.")}}),()=>{T=!0,F(),G(),oe(),o.open&&o.close()}}var Ya="/api/v1/backup/create",Za="Back up my data",Qa="Creating backup…",Xa="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Ja="Backup failed: the backup could not be created.";function Pt(e={}){return xe(Ya,{...e,method:"POST",body:{}})}function Qe(e){const s=Number(e);return Number.isInteger(s)&&s>0?s:0}function Xe(e,s,t){return`${e} ${e===1?s:t}`}function en(e){const s=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let n=`Backup saved: ${s} (${Xe(Qe(t.favorites),"favorite","favorites")}, ${Xe(Qe(t.playlists),"playlist","playlists")})`;const i=Qe(t.favorites_skipped);return i&&(n+=`. ${Xe(i,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${i===1?"it":"them"} out`),n}var et=class extends Error{constructor(e){super(Xa),this.name="BackupFlushError",this.cause=e}};async function tn({flush:e=Ke,create:s=Pt,suspend:t=kt}={}){const n=t();try{let i;try{i=await e()}catch(u){throw new et(u)}if(i?.saved!==!0)throw new et(null);return await s()}finally{n()}}function an(e){if(e instanceof et)return e.message;const s=typeof e?.message=="string"?e.message.trim():"";return s?`Backup failed: ${s}`:Ja}function nn({button:e,status:s,openButton:t,flush:n=Ke,create:i=Pt,openFolder:u=at,isDisposed:l=()=>!1}){let o=!1;t.hidden=!0;function h(g,S){s.textContent=g,s.dataset.state=S}async function p(){if(!o){o=!0,e.disabled=!0,e.textContent=Qa,t.hidden=!0,h("","checking");try{const g=await tn({flush:n,create:i});if(l())return;h(en(g),"ready"),t.hidden=!1}catch(g){if(l())return;h(an(g),"error")}finally{o=!1,l()||(e.disabled=!1,e.textContent=Za)}}}async function b(){t.disabled=!0;try{await u()}catch(g){if(l())return;h(`The folder could not be opened: ${typeof g?.message=="string"&&g.message.trim()?g.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{p()}),t.addEventListener("click",()=>{b()}),{backUp:p,open:b}}var sn={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},qt="0.2.99",rn="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",on="Embedded MPV activates in the Windows desktop app.";function ln(){return`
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
            <span class="description" data-mpv-note hidden>${on}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${rn}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function pe(e){return e?.installing===!0||e?.state==="installing"}function Mt(e,s,t,n){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(n))),s&&(s.style.width=n+"%")}function Tt(e,s,t,n,i,u){const l=()=>pe(n())||["ready","checking"].includes(n()?.state);s.addEventListener("click",()=>{!s.disabled&&!l()&&i()},u);function o(h=!1){s.textContent=n()?.state==="ready"?e+" installed":"Install "+e,s.disabled=h||l(),t&&(t.disabled=s.disabled)}return o(!0),o}function cn(e,{isDisposed:s=()=>!1,onStatus:t}={}){const n=new AbortController,i=()=>n.signal.aborted||s(),u=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),o=e.querySelector("[data-mpv-detail]"),h=e.querySelector("[data-mpv-progress]"),p=e.querySelector("[data-mpv-progress-bar]"),b=e.querySelector("[data-mpv-destination]"),g=e.querySelector('[data-act="mpv-install"]'),S=e.querySelector('[data-act="mpv-cancel"]'),P=e.querySelector('[data-act="mpv-remove"]'),A=e.querySelector("[data-mpv-note]"),U=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!g||!U)return{destroy(){}};let C=0,M=null,Z=0,D=!1;function W(m){return Math.max(0,Math.min(100,Math.round((Number(m?.progress)||0)*100)))}function H(m){if(i())return;M=m,t?.(m);const k=pe(m),N=m?.cancel_requested===!0,te=m?.state==="error";let G="MPV not installed",I="missing";if(m?.state==="ready"?(G=m.version?`MPV installed (${m.version})`:"MPV installed",I="ready"):k?(G=N?"Cancelling MPV installation...":`Installing MPV (${W(m)}%)...`,I="installing"):m?.state==="cancelled"?(G="MPV installation cancelled",I="cancelled"):te&&(G=m.error?.message||m.actionable_reason||"MPV could not be installed.",I="error"),l.textContent!==G&&(l.textContent=G),l.dataset.state=I,u){const B=N?"Cancelling MPV installation...":k?"Downloading the official Windows x86_64 build.":m?.state==="ready"?"MPV is ready for local video.":G;u.textContent!==B&&(u.textContent=B)}o&&(o.textContent=[m?.version,m?.mpv_path].filter(Boolean).join(" | ")),Mt(h,p,k,W(m)),J(),A&&(A.hidden=m?.embedded_supported!==!1),k&&!D&&T()}function J(){const m=pe(M);O(D),S&&(S.hidden=!m,S.disabled=D||M?.cancel_requested===!0),P&&(P.disabled=D||m||M?.managed!==!0||M?.state!=="ready"),b&&M?.state==="ready"&&M.managed&&["portable","user"].includes(M.source)&&(b.value=M.source)}function L(m){if(i())return;J(),pe(M)&&!D&&T();const k=m?.message||"MPV status could not be checked.";u&&(u.textContent=k),M?.state!=="ready"&&(l.textContent=k,l.dataset.state="error")}async function y(m=!1){if(D&&!m)return;const k=++Z;clearTimeout(C),C=0;try{const N=await xa();!i()&&k===Z&&H(N)}catch(N){const te=_a();!i()&&k===Z&&(!M&&te&&!m?H(te):L(N))}}function T(){clearTimeout(C),i()||(C=setTimeout(y,750))}async function ee(m){if(!(D||i())){D=!0,++Z,clearTimeout(C),J();try{const k=await m();k&&H({embedded_supported:M?.embedded_supported,...k}),await y(!0)}catch(k){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(k?.code)?await y(!0):L(k)}finally{D=!1,i()||(J(),pe(M)&&T())}}}U.checked=me().settings.useMpvForLocalVideo!==!1,U.addEventListener("change",()=>Y({useMpvForLocalVideo:U.checked}),{signal:n.signal});const O=Tt("MPV",g,b,()=>M,()=>{const m=b?.value==="user"?"user":"portable";ee(()=>va(m))},{signal:n.signal});return S?.addEventListener("click",()=>{pe(M)&&!S.disabled&&ee(()=>Ca())},{signal:n.signal}),P?.addEventListener("click",()=>{P.disabled||M?.managed!==!0||M.state!=="ready"||ee(async()=>{const m=await ya(M.source);return bt("mpv-removed"),m})},{signal:n.signal}),y(),{refresh:y,destroy(){n.abort(),clearTimeout(C),C=0}}}function dn(e){let s=!1;const t=e.querySelector("[data-computer-lock-status]"),n=e.querySelector('[data-act="computer-lock-set"]'),i=e.querySelector('[data-act="computer-lock-now"]'),u=e.querySelector('[data-act="computer-lock-unlock"]'),l=e.querySelector('[data-act="computer-lock-change"]'),o=e.querySelector('[data-act="computer-lock-remove"]'),h=e.querySelector("[data-computer-lock-form]"),p=h?.querySelector('[data-role="lock-current"]'),b=h?.querySelector('[data-role="lock-next"]'),g=h?.querySelector('[data-role="lock-confirm"]'),S=h?.querySelector('[data-role="lock-feedback"]'),P=h?.querySelector('[data-role="lock-save"]'),A=h?.querySelector('[data-act="computer-lock-cancel"]');let U="",C=0;const M={set:"Save lock",change:"Update lock",remove:"Remove lock",unlock:"Unlock"};function Z(){C++,P&&(P.disabled=!1),U="",h&&(h.hidden=!0,p&&(p.value=""),b&&(b.value=""),g&&(g.value=""),S&&(S.textContent=""))}function D(L){if(!h||P?.disabled)return;C++,U=L,h.hidden=!1,p&&(p.value="",p.hidden=L==="set");const y=L==="set"||L==="change";b&&(b.value="",b.hidden=!y),g&&(g.value="",g.hidden=!y),P&&(P.textContent=M[L]),S&&(S.textContent=""),(L==="set"?b:p)?.focus?.()}function W(L=me().settings){if(!t)return;const y=Yt(L),T=Gt(L);t.textContent=y?T?"Enabled (Locked). Unlock here or in the Computer tab.":"Enabled (Unlocked for this session).":"Off. Require a PIN or password to open or play files in the Computer tab.",n&&(n.hidden=y),i&&(i.hidden=!y||T),u&&(u.hidden=!y||!T),l&&(l.hidden=!y),o&&(o.hidden=!y)}n?.addEventListener("click",()=>D("set")),u?.addEventListener("click",()=>D("unlock")),l?.addEventListener("click",()=>D("change")),o?.addEventListener("click",()=>D("remove")),A?.addEventListener("click",Z),i?.addEventListener("click",()=>{Z(),Qt()}),h?.addEventListener("submit",async L=>{if(L.preventDefault(),s||!U||!P||P.disabled)return;P.disabled=!0;const y=U,T=C,ee=me().settings.computerMediaLock,O=ee?.hash,m=()=>s||T!==C||O!==me().settings.computerMediaLock?.hash;if(y==="set"&&O){Z();return}S&&(S.textContent="");try{if(y!=="set"){const N=p?.value||"",te=y==="unlock"?await At(N,()=>me().settings,{shouldCommit:()=>!s&&U==="unlock"&&T===C}):await ha(N,ee);if(m())return;if(!te){S&&(S.textContent=y==="unlock"?"Incorrect PIN or password.":"Current PIN or password is incorrect."),p?.focus?.();return}if(y==="unlock"){Z();return}}let k=null;if(y!=="remove"){const N=b?.value||"",te=aa(N);if(te){S&&(S.textContent=te),b?.focus?.();return}if(N!==(g?.value||"")){S&&(S.textContent="Entries do not match."),g?.focus?.();return}if(k=await Ot(N),m())return}Ht(k,{silent:!0}),Y({computerMediaLock:k}),bt(nt,{locked:!1}),Z()}catch(k){!m()&&S&&(S.textContent=k?.message||"Could not save PIN or password.")}finally{!s&&T===C&&(P.disabled=!1)}}),W();const H=Ve(nt,({locked:L}={})=>{L&&U&&Z(),W()}),J=Ve("settings-change",L=>W(L));return()=>{s=!0,C++,H(),J()}}function pn(){const e=me(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true",t.innerHTML=`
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
              ${ua.map(({id:a,label:c})=>`<option value="${a}">${c}</option>`).join("")}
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
              ${ra.map(a=>`<option value="${a}">${ca[a]}</option>`).join("")}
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
              ${Zt.map(a=>`<option value="${a}">${Kt[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${ct.label}</label>
              <span class="description">${ct.description}</span>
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
            ${Object.entries(Vt).map(([a,c])=>`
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
              <label for="settings-skip-buttons">10-second skip buttons in player bar</label>
              <span class="description" id="settings-skip-buttons-hint">Show -10s and +10s jump buttons beside Play and Stop for seekable audio, video, and Browser media.</span>
            </div>
            <input id="settings-skip-buttons" type="checkbox" class="switch" data-field="showSkipButtons" aria-describedby="settings-skip-buttons-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-video-flip-button">Horizontal video flip button in player bar</label>
              <span class="description" id="settings-video-flip-button-hint">Show a mirror toggle beside the sound meter to flip video horizontally for local video, IPTV, and Browser video.</span>
            </div>
            <input id="settings-video-flip-button" type="checkbox" class="switch" data-field="showVideoFlipButton" aria-describedby="settings-video-flip-button-hint" />
          </div>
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
              ${Object.entries(Nt).map(([a,c])=>`<option value="${a}">${c}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,c)=>{const w=-12+c;return`<option value="${w}">${w>0?"+":""}${w} dB</option>`}).join("")}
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
              <button class="btn btn-primary" type="button" data-act="computer-lock-unlock" hidden>Unlock</button>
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
                  ${ft.map(a=>`<li><strong>${ut[a]}</strong>: ${sn[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${ft.map(a=>`<option value="${a}">${ut[a]}</option>`).join("")}
            </select>
          </div>
        </section>
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${yn}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Va.map(a=>`<option value="${a}">${Oa[a]}</option>`).join("")}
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
              <a href="https://github.com/${Ze}" target="_blank" rel="noreferrer">${Ze}</a>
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
        ${ln()}
        <section>
          <h3>Sources</h3>
          ${ot.map(a=>`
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
              <span id="settings-station-images-note" class="description">${da}</span>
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
          <div class="row backup-row" data-settings-updates>
            <div>
              <label>Updates</label>
              <span class="description">Checks GitHub for a newer release of Open Media Explorer. Runs on demand, or automatically when the app opens if enabled below.</span>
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
          <div class="row">
            <div>
              <label for="setting-check-updates-startup">Check for updates on open</label>
              <span class="description">Automatically check GitHub once when Open Media Explorer opens and show a topbar indicator when a newer release is available.</span>
            </div>
            <input id="setting-check-updates-startup" class="switch" type="checkbox" role="switch" data-field="checkUpdatesOnStartup" />
          </div>
          <div style="font-size: 13px; color: var(--text-dim); line-height: 1.55;">
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${qt} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${ot.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>
      </div>
    </div>
  `;const n=t.querySelector('select[data-field="theme"]');n.value=e.settings.theme,n.addEventListener("change",()=>Y({theme:n.value}));const i=t.querySelector('select[data-field="defaultMode"]');i.value=e.settings.defaultMode,i.addEventListener("change",()=>Y({defaultMode:i.value}));const u=t.querySelector('select[data-field="libraryCardSize"]');u.value=sa(e.settings.libraryCardSize),u.addEventListener("change",()=>Y({libraryCardSize:u.value}));const l=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');l.checked=e.settings.hideFavoriteMoveButtons===!0,l.addEventListener("change",()=>Y({hideFavoriteMoveButtons:l.checked}));const o=t.querySelector('select[data-field="tunerCardSize"]');o.value=Xt(e.settings.tunerCardSize),o.addEventListener("change",()=>Y({tunerCardSize:o.value}));const h=t.querySelectorAll("input[data-show-tab]"),p=t.querySelector('[data-act="processor-about"]');function b(a){for(const c of h)c.checked=Je(c.dataset.showTab,a);p.hidden=!Je("about",a)}b(e.settings);for(const a of h)a.disabled||a.addEventListener("change",()=>Y({tabsShown:{...me().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const g=Ve("settings-change",b),S=t.querySelector('input[data-field="tunerVisualizerBackground"]');let P=null;S&&(S.checked=e.settings.tunerVisualizerBackground===!0,S.addEventListener("change",()=>Y({tunerVisualizerBackground:S.checked})),P=Ve("settings-change",a=>{S.checked=a.tunerVisualizerBackground===!0}));const A=t.querySelector('input[data-field="soundMeter"]');A.checked=e.settings.soundMeter!==!1,A.addEventListener("change",()=>Y({soundMeter:A.checked}));const U=t.querySelector('select[data-field="bestStreamMode"]');U.value=pt(e.settings),U.addEventListener("change",()=>Y({bestStreamMode:pt({bestStreamMode:U.value})}));const C=t.querySelector('[data-field="browserVideoFullscreen"]');C?.addEventListener("change",()=>Y({browserVideoFullscreen:C.value}));const M=t.querySelector('input[data-field="showSkipButtons"]');M?.addEventListener("change",()=>Y({showSkipButtons:M.checked}));const Z=t.querySelector('input[data-field="showVideoFlipButton"]');Z?.addEventListener("change",()=>Y({showVideoFlipButton:Z.checked}));const D=t.querySelector('input[data-field="keepMonitorAwake"]');D?.addEventListener("change",()=>Y({keepMonitorAwake:D.checked}));const W=t.querySelector('input[data-field="sleepTimerTurnOffMonitor"]');W?.addEventListener("change",()=>Y({sleepTimerTurnOffMonitor:W.checked}));const H=t.querySelector('[data-field="volumeLevelling"]'),J=t.querySelector('[data-field="levellingPreamp"]'),L=t.querySelector("[data-levelling-preamp]"),y=t.querySelector("#night-mode"),T=t.querySelector("#night-schedule"),ee=t.querySelector("#night-start"),O=t.querySelector("#night-end");y.addEventListener("change",()=>Y(Rt(me().settings,y.checked))),T.addEventListener("change",()=>Y({loudnessScheduleEnabled:T.checked,loudnessOverrideUntil:0}));for(const[a,c]of[[ee,"loudnessScheduleStart"],[O,"loudnessScheduleEnd"]])a.addEventListener("change",()=>Y({[c]:a.value,loudnessOverrideUntil:0}));const m=Ve("loudness-change",a=>{y.checked=a});function k(a){C&&(C.value=a.browserVideoFullscreen),D&&(D.checked=a.keepMonitorAwake!==!1),M&&(M.checked=a.showSkipButtons!==!1),Z&&(Z.checked=a.showVideoFlipButton!==!1),W&&(W.checked=a.sleepTimerTurnOffMonitor===!0),y.checked=Wt(a).enabled,T.checked=a.loudnessScheduleEnabled,ee.value=a.loudnessScheduleStart,O.value=a.loudnessScheduleEnd,ee.disabled=O.disabled=!T.checked,H.value=zt(a),J.value=String(Bt(a)),L.hidden=H.value==="off"}k(e.settings);const N=Ve("settings-change",k);H.addEventListener("change",()=>Y({volumeLevelling:H.value})),J.addEventListener("change",()=>Y({levellingPreamp:Number(J.value)})),Cn(t,e.settings);const te=t.querySelector('input[data-field="showTechnicalDetails"]');te.checked=e.settings.showTechnicalDetails===!0,te.addEventListener("change",()=>Y({showTechnicalDetails:te.checked}));const G=t.querySelector('input[data-field="showExplicitContent"]');G.checked=e.settings.showExplicitContent===!0,G.addEventListener("change",()=>Ut(G.checked));const I=dn(t),B=t.querySelector('input[data-field="recordingEnabled"]');B.checked=e.settings.recordingEnabled!==!1;const F=t.querySelector('select[data-field="recordingQuality"]');F.value=e.settings.recordingQuality,F.disabled=!B.checked,B.addEventListener("change",()=>{F.disabled=!B.checked,Y({recordingEnabled:B.checked})}),F.addEventListener("change",()=>Y({recordingQuality:F.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>Dt(a.dataset.source,a.checked));const K=t.querySelector("[data-ffmpeg-destination]"),oe=t.querySelector("[data-ffmpeg-summary]"),j=t.querySelector("[data-ffmpeg-state]"),ae=t.querySelector("[data-ffmpeg-detail]"),x=t.querySelector("[data-ffmpeg-progress]"),$=t.querySelector("[data-ffmpeg-progress-bar]"),ne=t.querySelector('[data-act="ffmpeg-install"]'),X=t.querySelector('[data-act="ffmpeg-repair"]'),Q=t.querySelector('[data-act="ffmpeg-cancel"]'),ie=t.querySelector('[data-act="ffmpeg-remove"]'),se=t.querySelector("[data-ffmpeg-destination-note]"),le=t.querySelector("[data-runtime-portable]"),_e=t.querySelector("[data-runtime-downloads]"),Ae=t.querySelector("[data-runtime-tools]"),de=t.querySelector("[data-runtime-writable]"),Ee=t.querySelector('[data-act="open-downloads"]'),Le=t.querySelector("#settings-server-port"),Pe=t.querySelector('[data-act="save-server-port"]'),d=t.querySelector("[data-server-port-status]");let v=0,z=0,E=null,ue=!1,ye=null,q=!1;const je=cn(t,{isDisposed:()=>q,onStatus:a=>ye?.setMpvStatus(a)});function qe(){return K.value}function ke(a){const c=qe()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${it} from ${Ze}?

Download size: ${rt}.
Destination: ${c}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function ze(a){if(q)return;window.clearTimeout(v),E=a;const c=pe(a),w=a.cancel_requested===!0,he=w&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);j.textContent!==he&&(j.textContent=he),j.dataset.state=a.state,oe.textContent=w?"Cancelling FFmpeg installation...":c&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",ae.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),Mt(x,$,c,Math.round((a.progress||0)*100)),we(),ye?.setFfmpegStatus(a),c&&!ue&&fe()}function we(){const a=E,c=pe(a);He(ue),X.hidden=c||!["error","cancelled"].includes(a?.state),X.disabled=ue||X.hidden,Q.hidden=!c,Q.disabled=ue||a?.cancel_requested===!0,ie.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),ie.disabled=ue||c||ie.hidden,ie.hidden||(K.value=a.source)}function Me(a){q||(we(),pe(E)&&!ue&&fe(),E?.state!=="ready"&&(j.textContent="Unavailable",j.dataset.state="error"),oe.textContent=a?.message||"FFmpeg status could not be checked.")}async function Ne(a=!1){if(ue&&!a)return;const c=++z;window.clearTimeout(v);try{const w=await Ct();!q&&c===z&&ze(w)}catch(w){!q&&c===z&&Me(w)}}function fe(){window.clearTimeout(v),q||(v=window.setTimeout(Ne,750))}async function ge(a){if(!(ue||q)){ue=!0,++z,window.clearTimeout(v),we();try{const c=await a();q||ze(c)}catch(c){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(c?.code)?await Ne(!0):q||Me(c)}finally{ue=!1,q||(we(),pe(E)&&fe())}}}const He=Tt("FFmpeg",ne,K,()=>E,()=>{confirm(ke("Install"))&&ge(()=>St(qe()))});X.addEventListener("click",()=>{X.disabled||X.hidden||confirm(ke("Repair"))&&ge(()=>$a(qe()))}),Q.addEventListener("click",()=>{pe(E)&&!Q.disabled&&ge(()=>_t())}),ie.addEventListener("click",()=>{const a=E?.source;!ie.disabled&&!ie.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(K.value=a,ge(()=>Ea(a)))}),Pe.addEventListener("click",async()=>{const a=Number(Le.value);if(!Number.isInteger(a)||a<1024||a>65535){d.textContent="Enter a whole port number from 1024 through 65535.",d.dataset.state="error",Le.focus();return}Pe.disabled=!0,d.textContent="Saving your profile and local server port…",d.dataset.state="checking";const c=kt();try{await ga();const w=await Ia(a),he=Number(w?.next_launch_port);Le.value=Number.isInteger(he)?String(he):String(a),d.textContent=`Saved port ${Le.value}. Restart World Media to use it.`,d.dataset.state="ready"}catch(w){d.textContent=w?.message||"Local server port could not be saved.",d.dataset.state="error"}finally{c(),q||(Pe.disabled=!1)}}),qa().then(a=>{if(q)return;le.textContent=a.portable_root,_e.textContent=a.downloads_root,Ae.textContent=a.tools_root,de.textContent=a.portable_writable?"Portable writable":"Portable read-only",de.dataset.state=a.portable_writable?"ready":"error";const c=Number.isInteger(a.server_port)?a.server_port:null,w=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;w&&(Le.value=String(w)),c&&w?(d.textContent=c===w?`Using local port ${c}.`:`Using local port ${c}; port ${w} is saved for next launch.`,d.dataset.state="ready"):(d.textContent="Local server port unavailable.",d.dataset.state="error"),a.portable_writable?se.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(E?.state!=="ready"&&!ue&&!pe(E)&&(K.value="LocalAppData"),se.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{q||(le.textContent="Unavailable",_e.textContent="Unavailable",Ae.textContent="Unavailable",de.textContent="Runtime status unavailable",de.dataset.state="error",se.textContent="Choose a destination; writability is verified before download.",d.textContent="Local server port unavailable.",d.dataset.state="error")}),Ee.addEventListener("click",async()=>{Ee.disabled=!0;try{if(await at(),q)return;de.textContent="Downloads folder opened",de.dataset.state="ready"}catch(a){if(q)return;de.textContent=a?.message||"Downloads folder could not be opened",de.dataset.state="error"}finally{q||(Ee.disabled=!1)}});const We=Ka(t),Te=Fa(t,document);nn({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>q}),Jt({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Ft()?[...me().favorites,...wt()].map(a=>a?.title):null,isDisposed:()=>q}),Ne();const Se=t.querySelector("#setting-check-updates-startup");Se.checked=e.settings.checkUpdatesOnStartup===!0,Se.addEventListener("change",()=>Y({checkUpdatesOnStartup:Se.checked}));const Ye=Ve("settings-change",a=>{Se.checked=a.checkUpdatesOnStartup===!0}),Ue=vn({initialCheck:Ta()?.result||null,onCheckError:Sa,subscribeCheck:La,button:t.querySelector('[data-act="check-updates"]'),status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),getStatus:()=>xe("/api/v1/updates/status",{method:"GET"}),startDownload:()=>xe("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>xe("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Ke,applyUpdate:()=>xe("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>q});Ue.refresh(),bn({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:pa,onDone:()=>R(),isDisposed:()=>q});const re=t.querySelector("[data-cache-save]"),ve=t.querySelector("[data-cache-refresh]"),$e=t.querySelector("[data-cache-age]"),Re=t.querySelector("[data-cache-size]"),be=t.querySelector("[data-cache-status]"),Ie=t.querySelector('[data-act="purge-cache"]'),Be=[re,ve,$e,Re].filter(Boolean);for(const a of Be)a.disabled=!0;let Ce=0;const Fe=a=>{const c=Number(a)||0;return c<1024?`${c} B`:c<1048576?`${(c/1024).toFixed(1)} KB`:`${(c/1048576).toFixed(1)} MB`},Oe=(a,c="")=>{if(q||!a)return;const w=a.policy||{};re&&typeof w.save_caches=="boolean"&&(re.checked=w.save_caches),ve&&w.catalog_refresh_hours!=null&&(ve.value=String(w.catalog_refresh_hours)),ve&&typeof w.save_caches=="boolean"&&(ve.disabled=!w.save_caches),$e&&w.max_age_days!=null&&($e.value=String(w.max_age_days)),Re&&w.max_size_mb!=null&&(Re.value=String(w.max_size_mb));const he=`${Fe(a.total_bytes)} cached (App & artwork: ${Fe(a.app_cache_bytes)} · Browser: ${Fe(a.browser_cache_bytes)}).`;be&&(be.textContent=c?`${c} ${he}`:he),ye.syncSaveCachesState()},r=async()=>{const a=++Ce;try{const c=await xe("/api/v1/cache/status");if(q||a!==Ce)return;for(const w of Be)w.disabled=!1;Oe(c)}catch{!q&&a===Ce&&be&&(be.textContent="Cache status unavailable.")}},f=async()=>{const a=++Ce;try{const c=await xe("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!re?.checked,catalog_refresh_hours:Number(ve?.value??6),max_age_days:Number($e?.value||0),max_size_mb:Number(Re?.value||0)}});if(q||a!==Ce)return;re?.checked||st();const w=c?.removed_files>0?`Pruned ${c.removed_files} files (${Fe(c.freed_bytes)}).`:"Policy saved.";Oe(c?.stats,w),ye.refresh()}catch{!q&&a===Ce&&be&&(be.textContent="Could not update cache settings.")}};re?.addEventListener("change",f),ve?.addEventListener("change",f),$e?.addEventListener("change",f),Re?.addEventListener("change",f),Ie?.addEventListener("click",async()=>{if(!Ie||Ie.disabled)return;const a=++Ce;Ie.disabled=!0,be&&(be.textContent="Purging disposable cache...");try{const c=await xe("/api/v1/cache/purge",{method:"POST",body:{}});if(q||a!==Ce)return;st(),ye.refresh(),Oe(c?.stats,`Purged ${c?.removed_files||0} files (${Fe(c?.freed_bytes||0)}).`)}catch{!q&&a===Ce&&be&&(be.textContent="Could not purge disposable cache.")}finally{q||(Ie.disabled=!1)}}),ye=hn({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>je.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>re?!!re.checked:!0,getDestination:()=>qe(),onFfmpegStatus:()=>{q||Ne()},onFinished:()=>{q||r()},isDisposed:()=>q}),E&&ye.setFfmpegStatus(E),r(),ye.refresh();const _=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),R();return}if(a.key!=="Tab")return;const c=[...t.querySelectorAll("button:not([disabled]):not([hidden]), select:not([disabled]), input:not([disabled]), a[href]")].filter(Ge=>Ge.getClientRects().length>0);if(!c.length)return;const w=c[0],he=c[c.length-1];a.shiftKey&&document.activeElement===w?(a.preventDefault(),he.focus()):!a.shiftKey&&document.activeElement===he&&(a.preventDefault(),w.focus())};function R(){if(q)return;q=!0,We(),Te(),Ye(),Ue.destroy(),ye.destroy(),window.clearTimeout(v),je.destroy(),P?.(),g(),N(),m(),I();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",_),Ln(s)}ba(t,R),t.querySelector('[data-act="close"]').addEventListener("click",R);let V=!1;return t.addEventListener("pointerdown",a=>{V=a.target!==t}),t.addEventListener("mousedown",a=>{V=a.target!==t}),t.addEventListener("click",a=>{const c=V;V=!1,a.target===t&&!c&&R()}),document.addEventListener("keydown",_),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var un="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",fn="Could not check for updates right now. Try again later.",mt='Enable "Save caches on disk" above before preparing your library.',Nn=750;function gt(e){if(!e||typeof e!="object")return"";const s=e.phase||"idle";if(s==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),n=Math.max(0,Number(e.scan_folders_total||0)),i=Math.max(0,Number(e.scan_items_found||0)),u=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),h=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&h>0)return n>1?`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files across ${n.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${h.toLocaleString("en-US")} files)...`;const p=i===1?"item":"items";if(n>1){if(u&&t<n){const g=t+1;return i>0?`Scanning folder ${g.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${u}) - ${i.toLocaleString("en-US")} ${p} found...`:`Scanning folder ${g.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${u})...`}const b=Math.min(t,n);return i>0?`Scanning local folders (${b.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders, ${i.toLocaleString("en-US")} ${p})...`:`Scanning local folders (${b.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders)...`}if(n===1){if(u)return i>0?`Scanning local folders (${u}, ${i.toLocaleString("en-US")} ${p} found)...`:`Scanning local folders (${u})...`;if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${p} found)...`}else if(i>0)return`Scanning local folders (${i.toLocaleString("en-US")} ${p} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(s==="artwork"){const t=Number(e.art_total||0),n=Number(e.art_done||0);return t>0?`Caching artwork (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(s==="waveforms"){const t=Number(e.waveforms_total||0),n=Number(e.waveforms_done||0);return t>0?`Building waveforms (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(s==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),n=Number(e.waveforms_cached||0),i=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),u=t===1?"thumbnail":"thumbnails",l=n===1?"waveform":"waveforms";let o=`Ready -- cached ${t.toLocaleString("en-US")} ${u} and ${n.toLocaleString("en-US")} ${l}`;if(i>0&&(o+=` (${i.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return s==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":s==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":s==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function De(e,s){if(!e)return;const t=!!s;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function hn({startButton:e,cancelButton:s,progress:t,statusEl:n,metaEl:i=null,ffmpegBadge:u=null,ffmpegCheckEl:l=null,ffmpegLabelEl:o=null,mpvBadge:h=null,mpvCheckEl:p=null,mpvLabelEl:b=null,onMpvChange:g=null,doneScanBadge:S=null,doneArtworkBadge:P=null,doneWaveformsBadge:A=null,scanCheckEl:U=null,artworkCheckEl:C=null,waveformsCheckEl:M=null,stepEl:Z=null,isSaveCachesEnabled:D=()=>!0,getDestination:W=()=>"portable",getFfmpegStatus:H=Ct,startFfmpegInstall:J=St,cancelFfmpegInstall:L=_t,getPrecacheStatus:y=Ra,startPrecache:T=Na,cancelPrecache:ee=Ua,onFfmpegStatus:O=null,onFinished:m=null,pollMs:k=750,ffmpegPollMs:N=750,setTimer:te=(B,F)=>typeof window<"u"?window.setTimeout(B,F):setTimeout(B,F),clearTimer:G=B=>typeof window<"u"?window.clearTimeout(B):clearTimeout(B),isDisposed:I=()=>!1}={}){if(!e||!n)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let B=!1,F=!1,K=!1,oe=!1,j=!1,ae=0,x=null,$=null,ne=null,X=null,Q=null;const ie=l||u?.querySelector?.("[data-precache-ffmpeg-check]")||null,se=o||u?.querySelector?.("[data-precache-ffmpeg-label]")||null,le=S||i?.querySelector?.("[data-precache-done-scan]")||null,_e=P||i?.querySelector?.("[data-precache-done-artwork]")||null,Ae=A||i?.querySelector?.("[data-precache-done-waveforms]")||null,de=U||le?.querySelector?.("[data-precache-scan-check]")||null,Ee=C||_e?.querySelector?.("[data-precache-artwork-check]")||null,Le=M||Ae?.querySelector?.("[data-precache-waveforms-check]")||null,Pe=e.textContent||"Prepare library";let d=null,v,z=!1;const E=()=>B||I();function ue(){i&&De(i,!1)}function ye(r){if(!r||typeof r!="object")return!1;const f=Number(r.art_total||0),_=Number(r.waveforms_total||0),R=Number(r.scan_folders_total||0),V=typeof r.message=="string"?r.message:"";return f===0&&_===0&&R===0&&/no saved local folders/i.test(V)}function q(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(ye(r))return{scan:!1,artwork:!1,waveforms:!1};const f=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(_=>typeof r[_]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(f==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(f==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(f==="done"){const _=Number(r.waveforms_total||0),R=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(R)||_>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function je(r,f){return f?"active":r?"ready":"pending"}function qe(r,f,_,R){if(!r)return;const V=je(_,R);r.dataset.state=V,De(r,!1),f&&De(f,V!=="ready")}function ke(r){if(E())return;if(r&&typeof r=="object"){!oe&&typeof r.ffmpeg_ready=="boolean"&&!$&&(r.ffmpeg_ready?fe({state:"ready"}):Me("missing"));const V=d;if(d=r,typeof r.mpv_ready=="boolean"){const a=r.running&&r.phase==="mpv";r.mpv_ready?z||we({state:"ready"},!1):v!=="ready"&&(a?we({state:"installing",progress:r.mpv_progress,cancel_requested:j},!1):V?.phase==="mpv"&&r.phase==="cancelled"?we({state:"cancelled"},!1):r.mpv_error&&v!=="cancelled"?we({state:"error"},!1):v||we({state:"missing"},!1)),(V?.phase!==r.phase&&(a||V?.phase==="mpv")||V?.mpv_ready===!1&&r.mpv_ready)&&g?.()}}const f=r&&typeof r=="object"?r:d,_=q(f),R=f&&typeof f=="object"&&f.phase||"";qe(le,de,_.scan,R==="scanning"),qe(_e,Ee,_.artwork,R==="artwork"),qe(Ae,Le,_.waveforms,R==="waveforms"),ue(),ze(f)}function ze(r){if(E()||!e)return;const f=q(r);!(r&&r.running)&&f.scan&&(!f.artwork||!f.waveforms||v&&v!=="ready")?e.textContent="Resume":e.textContent=Pe}function we(r,f=!0){E()||!r||(f&&(z=!0),v=r.state,Ne("MPV",h,p,b,v==="installing"&&r.cancel_requested?"cancelling":v,r.progress),ze(d))}function Me(r,f){Ne("FFmpeg",u,ie,se,r,f)}function Ne(r,f,_,R,V,a=0){if(E()||!f)return;let c="pending",w=r,he=!1;if(V==="ready")c="ready",w=r,he=!0;else if(V==="installing"){const Ge=Math.round((Number(a)||0)*100);c="active",w=Ge>0?`Installing ${r} (${Ge}%)...`:`Installing ${r}...`}else V==="cancelling"?(c="active",w="Cancelling "+r+" installation..."):V==="checking"?(c="active",w=`Checking ${r}...`):V==="cancelled"?w=r+" installation cancelled":V==="error"&&(c="error",w=`${r} install failed`);f.dataset.state=c,De(f,!1),De(_,!he),R?R.textContent=w:f.textContent=w,ue()}function fe(r){E()||!r||typeof r!="object"||($=r.state,Me(r.state==="installing"&&r.cancel_requested?"cancelling":r.state||"missing",r.progress))}function ge(){ne!==null&&(G(ne),ne=null)}function He(){if(X!==null&&(G(X),X=null),Q){const r=Q;Q=null,r()}}function We(r){return new Promise(f=>{Q=f,X=te(()=>{X=null,Q=null,f()},r)})}function Te(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function Se(r,f){if(!t)return;t.hidden=!1;const _=Math.max(1,Number(f)||1),R=Math.max(0,Math.min(Number(r)||0,_));t.max=_,t.value=R,t.setAttribute("value",String(R))}function Ye(){t&&(t.hidden=!0)}function Ue(){if(E()||F)return;const r=!!D();e.disabled=!r,r?n.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(n.textContent="",delete n.dataset.state):(n.textContent=mt,delete n.dataset.state)}function re(r){E()||(r?(e.disabled=!0,s&&(s.hidden=!1,s.disabled=j)):(j=!1,e.disabled=!D(),s&&(s.hidden=!0,s.disabled=!1),Ye()))}function ve(r){if(E()||!r)return;const f=!!r.running;F=f,ke(r),n.textContent=gt(v==="ready"?{...r,mpv_ready:!0}:r),r.phase==="error"?n.dataset.state="error":delete n.dataset.state,f?(re(!0),r.phase==="mpv"&&r.mpv_progress>0?Se(Math.round(r.mpv_progress*100),100):r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?Se(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?Se(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?Se(r.done,r.total):Te():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?Se(r.done,r.total):Te(),$e()):(ge(),re(!1),!D()&&r.phase==="idle"&&Ue(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&m?.(r))}function $e(){ge(),!E()&&(ne=te(()=>{ne=null,Re()},k))}async function Re(){if(E())return;const r=ae;try{const f=await y();if(E()||r!==ae)return;ve(f)}catch(f){if(E()||r!==ae)return;F=!1,ge(),ke(null),re(!1),n.textContent=f?.message||"Could not read library preparation status.",n.dataset.state="error"}}async function be(){if(E()||(Ue(),F))return;const r=++ae;try{const f=await y();if(E()||r!==ae||!f)return;f.running?ve(f):(ke(f),n.textContent=gt(v==="ready"?{...f,mpv_ready:!0}:f),f.phase==="error"?n.dataset.state="error":delete n.dataset.state,Ue())}catch{}}async function Ie(){if(F||E())return;if(!D()){e.disabled=!0,n.textContent=mt,n.dataset.state="error";return}const r=++ae,f=()=>E()||r!==ae;F=!0,j=!1,oe=!1,ge(),re(!0),Te(),delete n.dataset.state,ke(null),$!=="ready"&&Me("checking"),n.textContent="Checking FFmpeg...";try{K=!0;let _=await H();if(f())return;if(K=!1,_&&(fe(_),O?.(_)),j){F=!1,re(!1),n.textContent="Library preparation cancelled.";return}if(_?.state!=="ready"){if(oe=!0,_?.state!=="installing"){if(n.textContent="Installing FFmpeg...",Me("installing",0),x=J(W()).catch(V=>{if(V?.code==="INSTALL_ACTIVE")return H();throw V}),_=await x,x=null,f())return;_&&(fe(_),O?.(_))}for(;!E()&&!j&&_?.state==="installing";){const V=Math.round((Number(_.progress)||0)*100);if(fe(_),V>0?(Se(V,100),n.textContent=`Installing FFmpeg (${V}%)...`):(Te(),n.textContent="Installing FFmpeg..."),await We(N),E()||j)break;if(_=await H(),f())return;_&&(fe(_),O?.(_))}if(f())return;if(oe=!1,j||_?.state==="cancelled"){F=!1,re(!1),n.textContent="Library preparation cancelled.";return}if(_?.state!=="ready"){F=!1,re(!1),fe({state:"error"}),n.textContent=_?.error?.message||_?.actionable_reason||"FFmpeg installation failed.",n.dataset.state="error";return}}if(j){F=!1,re(!1),n.textContent="Library preparation cancelled.";return}Te(),n.textContent="Preparing library...",x=T();const R=await x;if(x=null,f())return;ve(R)}catch(_){if(f())return;x=null,(K||oe)&&$!=="ready"&&fe({state:"error"}),K=!1,oe=!1,F=!1,ge(),ke(null),re(!1),n.textContent=_?.message||"Library preparation could not start.",n.dataset.state="error"}}async function Be(){if(!F||E()||j)return;const r=++ae;j=!0,ge(),He(),s&&(s.disabled=!0),n.textContent="Cancelling...";try{if(K){K=!1,F=!1,Me($||"pending"),re(!1),n.textContent="Library preparation cancelled.";return}const f=oe,_=x?await x:null,R=()=>E()||r!==ae;if(r!==ae)return;if(f){let c=_;if(c?.state!=="ready"||pe(c))try{c=await L()}catch(w){if(w?.code!=="NO_ACTIVE_INSTALL")throw w;c=null}if(R())return;for((!c||pe(c)&&!c.cancel_requested)&&(c=await H());!R()&&c&&(fe(c),O?.(c),!!pe(c));){if(await We(N),R())return;c=await H()}if(!c&&!R())throw new Error("Could not read FFmpeg installation status.");if(R())return;F=!1,ke(null),re(!1),n.textContent="Library preparation cancelled.";return}const V=await ee();if(R())return;V?.running?$e():ve(V||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const a=await Promise.allSettled([H(),g?.()]);!R()&&a[0].status==="fulfilled"&&a[0].value&&(fe(a[0].value),O?.(a[0].value))}catch(f){if(E()||r!==ae)return;F=!1,ke(null),re(!1),n.textContent=f?.message||"Could not cancel library preparation.",n.dataset.state="error"}finally{r===ae&&(x=null,oe=!1)}}function Ce(){B=!0,e.removeEventListener?.("click",Fe),s?.removeEventListener?.("click",Oe),ge(),He()}De(Z,!0),ke(null);function Fe(){Ie()}function Oe(){Be()}return e.addEventListener("click",Fe),s?.addEventListener("click",Oe),{start:Ie,cancel:Be,refresh:be,syncSaveCachesState:Ue,setFfmpegStatus:fe,setMpvStatus:we,destroy:Ce}}function mn(e,s){const t=(Number(e)||0)/1048576,n=(Number(s)||0)/1048576;return n>0?`${t.toFixed(1)} / ${n.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function gn(e,s){function t(u){if(typeof u!="string")return null;const l=/^[vV]?(\d+(?:\.\d+){1,3})(?:[-+].*)?$/.exec(u.trim());return l?l[1].split(".").map(BigInt):null}const n=t(e),i=t(s);if(!n||!i)return!1;for(let u=0;u<Math.max(n.length,i.length);u++){const l=n[u]??0n,o=i[u]??0n;if(l!==o)return l>o}return!1}function vn({button:e,status:s,link:t,installButton:n=null,cancelButton:i=null,progress:u=null,check:l,initialCheck:o=null,onCheckResult:h=null,onCheckError:p=null,subscribeCheck:b=null,getStatus:g=null,startDownload:S=null,cancelDownload:P=null,flushProfile:A=null,applyUpdate:U=null,pollMs:C=400,setTimer:M=(W,H)=>typeof window<"u"?window.setTimeout(W,H):setTimeout(W,H),clearTimer:Z=W=>typeof window<"u"?window.clearTimeout(W):clearTimeout(W),isDisposed:D=()=>!1}){if(!e||!s)return{run:async()=>{},refresh:async()=>{},hydrate:()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const W=e.textContent;let H=!1,J=!1,L=!1,y=!1,T=null,ee=null,O="",m="",k="",N=!1,te=!!(o&&typeof g=="function"),G=!1;const I=()=>H||D();function B(){ee!==null&&(Z(ee),ee=null)}function F(){u&&(u.hidden=!0)}function K(){u&&(u.hidden=!1,u.max=1,u.removeAttribute("value"))}function oe(d,v){if(!u)return;const z=Number(v)||0;if(z<=0){K();return}const E=Math.max(0,Math.min(Number(d)||0,z));u.hidden=!1,u.max=z,u.value=E,u.setAttribute("value",String(E))}function j(d){!n||!d||(n.textContent=`Update to v${d}`,n.hidden=G,n.disabled=te||G)}function ae(){s.textContent=`${k==="latest"?"The update":`v${k}`} is verified and ready. Your favorites and data folder stay untouched.`,s.dataset.state="ok",n&&(n.textContent=`Restart & install v${k}`,n.hidden=!1,n.disabled=!1)}function x(){B(),!(I()||typeof g!="function")&&(ee=M(()=>{ee=null,X()},C))}const $=["checking","downloading","verifying","extracting"];function ne(d){if(I()||!d||typeof d!="object")return;const v=String(d.phase||"idle");d.version&&(m=String(d.version));const z=m||O;if(k="",d.running&&v!=="applying"||$.includes(v)){L=!0,e.disabled=!0,n&&(n.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),delete s.dataset.state,v==="downloading"?(s.textContent=`${z?`Downloading v${z}`:"Downloading update"} (${mn(d.downloaded_bytes,d.total_bytes)})...`,Number(d.total_bytes)>0?oe(d.downloaded_bytes,d.total_bytes):K()):v==="verifying"?(s.textContent=z&&z!==O?`Verifying SHA-256 checksum for v${z}...`:"Verifying SHA-256 checksum...",K()):v==="extracting"?(s.textContent=z?`Extracting v${z}...`:"Extracting update...",K()):(s.textContent=d.message||"Checking release metadata...",K()),x();return}if(L=!1,B(),F(),i&&(i.hidden=!0,i.disabled=!1),v==="ready"||d.ready&&!["applying","error","cancelled"].includes(v)){e.disabled=!1,m=z,k=z||"latest",ae();return}if(v==="applying"){y=!0,e.disabled=!0,n&&(n.disabled=!0),i&&(i.disabled=!0),delete s.dataset.state,s.textContent=z?`Restarting to install v${z}...`:"Restarting to install update...";return}if(v==="cancelled"){e.disabled=!1,delete s.dataset.state,s.textContent=d.message||"Update download cancelled.",N&&j(O||m);return}v==="error"&&(e.disabled=!1,s.textContent=d.error||d.message||"Automatic update failed.",s.dataset.state="error",N&&j(O||m))}async function X(){if(!(I()||typeof g!="function"))try{const d=await g();if(I())return;ne(d)}catch(d){if(I())return;L=!1,B(),F(),e.disabled=!1,i&&(i.hidden=!0),s.textContent=d?.message||"Could not read update status.",s.dataset.state="error"}}async function Q(){if(I()||G||typeof g!="function")return;G=!0,n&&(n.hidden=!0);let d;try{d=await g()}catch{}finally{G=!1,te=!1}if(!I())if(d&&(d.running||d.ready||$.includes(d.phase)||["ready","applying","error","cancelled"].includes(d.phase))){const v=e.ownerDocument?.activeElement===e&&e.closest?.("[data-settings-modal]");ne(d),v&&e.disabled&&It(v)}else!J&&!L&&!y&&(d&&(k="",m=""),k?ae():N&&j(O||m))}async function ie(){if(I()||te||G||J||L||y||typeof S!="function")return;const d=O||m;k="",m="",L=!0,B(),e.disabled=!0,n&&(n.hidden=!0),i&&(i.hidden=!1,i.disabled=!1),K(),delete s.dataset.state,s.textContent=d?`Starting download for v${d}...`:"Starting update download...";try{const v=await S(d);if(I())return;ne(v)}catch(v){if(I())return;L=!1,B(),F(),e.disabled=!1,i&&(i.hidden=!0),s.textContent=v?.message||"Could not start the update download.",s.dataset.state="error",N&&j(d)}}async function se(){if(!(I()||!L||y||typeof P!="function")){B(),i&&(i.disabled=!0),s.textContent="Cancelling update...";try{const d=await P();if(I())return;ne(d||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(d){if(I())return;L=!1,F(),e.disabled=!1,i&&(i.hidden=!0),s.textContent=d?.message||"Could not cancel the update download.",s.dataset.state="error"}}}async function le(){if(I()||y||typeof U!="function")return;y=!0,B(),e.disabled=!0,n&&(n.disabled=!0),i&&(i.hidden=!0,i.disabled=!0),F(),delete s.dataset.state;const d=m||O;s.textContent=d?`Restarting to install v${d}...`:"Restarting to install update...";try{typeof A=="function"&&await Promise.resolve().then(()=>A()).catch(()=>{});const v=await U();if(I())return;k="",v&&ne({...v,phase:"applying"})}catch(v){if(I())return;y=!1,e.disabled=!1,n&&(n.disabled=!1),s.textContent=v?.message||"Could not install the update.",s.dataset.state="error"}}function _e(){B(),T?.abort(),T=null}function Ae(){H=!0,Le?.(),_e()}function de(d){t&&(t.hidden=!0);const v=d?.current_version||qt,z=typeof d?.latest_version=="string"?d.latest_version.trim():"";if(O=d?.update_available?z:"",N=!!O&&d?.can_self_update===!0,k&&(!N||!gn(z,k))){ae();return}if(k="",O){const E=`Update available: v${z} (you have v${v}).`;s.textContent=!N&&d.update_disabled_reason?`${E} ${d.update_disabled_reason}`:E,s.dataset.state="ok",t&&(t.href=typeof d.release_url=="string"&&d.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?d.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),n&&(N?j(z):n.hidden=!0)}else z?(s.textContent=`You are up to date (v${v}).`,s.dataset.state="ok",n&&(n.hidden=!0)):(n&&(n.hidden=!0),s.textContent=fn,s.dataset.state="error")}function Ee(d){d&&!I()&&!J&&!L&&!y&&!k&&de(d)}o&&de(o);const Le=b?.(d=>Ee(d?.result));async function Pe(){if(J||L||y||I())return;J=!0,T=new AbortController;const{signal:d}=T;e.disabled=!0,e.textContent="Checking...",k||(s.textContent="Checking GitHub for the latest release...",delete s.dataset.state,n&&(n.hidden=!0)),t&&(t.hidden=!0),i&&(i.hidden=!0),F();try{const v=await ka({check:l,signal:d});if(I()||d.aborted)return;!L&&!y&&de(v),v?h?.(v):p?.()}catch(v){if(I()||d.aborted||v?.name==="AbortError")return;!L&&!y&&de(null),p?.()}finally{J=!1,T=null,I()||(!L&&!y&&(e.disabled=!1),e.textContent=W)}}return e.addEventListener("click",()=>{Pe()}),n?.addEventListener("click",()=>{k?le():ie()}),i?.addEventListener("click",()=>{se()}),{run:Pe,refresh:Q,hydrate:Ee,download:ie,cancelDownload:se,apply:le,cancel:_e,destroy:Ae}}function bn({button:e,status:s,confirmClear:t,clear:n,onDone:i,isDisposed:u=()=>!1}){const l=e.textContent;let o=!1;async function h(){if(!(o||!t())){o=!0,e.disabled=!0,e.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await n(),u()||i()}catch{if(u())return;s.textContent=un,s.dataset.state="error",s.hidden=!1}finally{o=!1,u()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{h()}),{run:h}}var yn="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",kn="The limit is from 2% to 80%.",wn=5e3,Sn=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function Cn(e,s,{save:t=Y,openAbout:n=_n,setTimer:i=(l,o)=>setTimeout(l,o),clearTimer:u=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),h=e.querySelector("[data-processor-limit-hint]"),p=e.querySelector("[data-processor-limit-hints]"),b=e.querySelector("[data-processor-limit-note]");let g=null;const S=()=>{g!==null&&u(g),g=null,p?.classList?.remove("is-noting"),b&&(b.textContent="")},P=()=>{b&&(g!==null&&u(g),p?.classList?.add("is-noting"),b.textContent=kn,g=i(()=>{g=null,S()},wn))};if(!l||!o)return;let A={processorUse:lt(s?.processorUse),processorLimit:dt(s?.processorLimit)};const U=()=>{const C=Da(A);l.value=C.level,o.value=String(C.limit),o.disabled=!C.readsUse,h&&(h.textContent=Sn[C.level])};U(),l.addEventListener("change",()=>{A={processorUse:lt(l.value),processorLimit:null},S(),t(A),U()}),o.addEventListener("change",()=>{const C=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(C)&&(C<2||C>80)?P():S(),A={...A,processorLimit:dt(o.value)},t({processorLimit:A.processorLimit}),U()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",C=>{C.preventDefault(),n(e)})}function _n(e){Je("about",me().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),xn())}function vt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function xn(){const e=document.getElementById("about-processor-use");if(e){vt(e);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const n=new MutationObserver(()=>{const u=document.getElementById("about-processor-use");u&&(i(),vt(u))});function i(){n.disconnect(),clearTimeout(t)}n.observe(s,{childList:!0,subtree:!0}),t=setTimeout(i,3e3)}function $t(e){if(typeof e?.focus!="function"||e.isConnected===!1||e.disabled||e.closest?.("[hidden]"))return!1;const s=e.ownerDocument?.defaultView,t=typeof s?.getComputedStyle=="function"?s:globalThis;for(let n=e;n;n=n.parentElement){if(n.hidden)return!1;const i=t.getComputedStyle?.(n);if(i?.display==="none"||i?.visibility==="hidden")return!1;if(n===e.ownerDocument?.body)break}return!0}function Ln(e){($t(e)?e:document.getElementById("settings-btn"))?.focus()}function It(e){e.querySelector("[data-settings-updates]")?.scrollIntoView?.({block:"center"});for(const s of["#setting-update-install",'[data-act="check-updates"]',"#setting-update-cancel","[data-update-link]","#setting-check-updates-startup",'[data-act="close"]']){const t=e.querySelector(s);if($t(t)){t.focus({preventScroll:!0});return}}}function Un(e={}){const s=document.getElementById("modal-host")||document.body,t=s.querySelector?.("[data-settings-modal]"),n=t||pn();t||(s.appendChild(n),n._activate?.()),e.focusUpdates?It(n):t&&n.querySelector?.('[data-act="close"]')?.focus()}export{un as CLEAR_CACHE_FAILED,on as MPV_DESKTOP_NOTE,rn as MPV_LOCAL_VIDEO_HINT,mt as PRECACHE_CACHE_DISABLED_NOTE,Nn as PRECACHE_POLL_MS,Sn as PROCESSOR_LIMIT_HINTS,wn as PROCESSOR_LIMIT_NOTE_MS,kn as PROCESSOR_LIMIT_RANGE_TEXT,yn as PROCESSOR_USE_HINT,fn as UPDATE_CHECK_FAILED,bn as bindClearCache,dn as bindComputerLockControls,hn as bindLibraryPrecache,cn as bindMpvSection,Cn as bindProcessorUse,Tt as bindToolInstall,vn as bindUpdateCheck,gt as formatPrecacheStatus,ln as mpvSettingsSectionHtml,_n as openProcessorAbout,Un as openSettings,Ln as restoreSettingsFocus};
