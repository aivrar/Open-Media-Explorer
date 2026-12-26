import{$i as Jt,$s as ea,B as G,Er as ta,G as aa,Gi as gt,Gs as na,Gt as sa,J as Ve,Js as ra,K as oa,Kt as ht,Mr as ia,Nr as la,Oi as ca,Qs as da,Ws as pa,Xs as ua,Xt as fa,Ys as ha,Yt as ma,Zs as ba,Zt as ga,ai as va,b as ya,ba as ka,d as Vt,ec as wa,fa as Sa,g as ke,k as Ca,n as _a,o as xa,p as La,pi as Ea,qs as St,r as Pa,ri as Ta,s as qa,sn as Ma,t as $a,tc as Aa,ui as Ot,va as it,xa as Dt,xi as Ia,ya as Fa,zi as Bt}from"./state-Zt1CyaM1.js";import{Ft as Na,Gn as Ua,I as Ct,It as Ra,Jn as Va,Jt as Oa,Kn as Da,Mt as Ba,Nt as za,Pt as ja,Xn as _t,Yn as Ha,_ as Wa,an as Ga,b as zt,d as xt,f as dt,g as Ka,h as jt,i as Ya,m as Ht,p as Lt,qn as Et,v as Za,x as vt,y as Qa}from"./index-B1KX6pv1.js";import{n as Pt}from"./sources-DYpcCldj.js";import{t as Xa}from"./shader-packs-panel-Ce85y9rX.js";import{r as Ee}from"./capture-client-DGJM5_jQ.js";import{t as Ja}from"./item-model-CIm2N40l.js";import{Cn as en,en as tn,sn as an}from"./visualizer-settings-IKChv7at.js";import{b as Tt,d as nn,n as qt,u as sn,x as rn,y as Mt}from"./tuner-background-BVFn9568.js";import{C as $t,b as At,y as It}from"./stream-quality-BCS7UeAR.js";async function Wt(e,{ensurePlaylists:s=!1}={}){return s&&await gt(e),!ke().favorites.length&&!Bt().length?{}:(Ia().loaded||await Ot({request:e}),Ea())}async function on(e,s=Ee){const t=e.include_images!==!1&&await Wt(s,{ensurePlaylists:e.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function ln(e){const s=e.needs_url===!0,t=s?"":new URL(e.stream_url).pathname.toLowerCase(),n=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:s?"":Ja(t,n?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...s&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function Ft(e){if(!e.ok)throw new Error(e.error);return e}function cn(e,s){const t=new Set(ke().favorites.map(d=>d.id)),n=[],o=[],p=[];for(const d of e.favorites){const g=d.destination_id;if(!g)throw new Error("The pack is missing a destination favorite ID.");t.has(g)||(n.push(ln({...d,id:g})),t.add(g)),o.push([g,d.categories]),p.push([g,e.favorite_names?.[d.id]||d.custom_name])}const l=xa(n,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=l.added,s.placeholders=n.filter(d=>d.needsUrl).length,s.favorites_skipped=e.favorites.length-l.added;const i=new Set(e.categories);for(const[,d]of o)for(const g of d)i.add(g);const f=Ft(Ga(i,o));s.categories=f.added,s.categories_skipped=f.skipped,s.names_skipped=Ft(Oa(p)).skipped}async function dn(e,s=Ee){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!La())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,n]=await Promise.all([Ya(e),Wt(s)]),{names:o}=ca(),p=ke().favorites.filter(d=>!ya(d)).map(d=>({id:d.id,title:d.title,stream_url:d.stream_url||d.streamUrl,effective_main:Sa(d).main,custom_name:o.get(d.id)||d.custom_name||""}));let l,i;const f=[];try{l=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:p,picture_keys:n,favorite_room:Math.max(0,$a-p.length)}}),i={...l.summary,favorites:0,placeholders:0,categories:0},cn(l,i)}catch(d){f.push(d?.message||"Media pack import failed.")}finally{const[d,g]=await Promise.allSettled([gt(s,{refresh:!0}),Ot({request:s,afterCurrent:!0})]);d.status==="rejected"&&f.push("Could not refresh playlists."),g.status==="rejected"?f.push("Could not refresh station images."):g.value?.problem&&f.push("Could not refresh station images: "+g.value.problem),i&&ka()}if(f.length){const d=i?Kt({...l,summary:i}).replace(/\.?$/,". "):"";throw new Error(d+f.join(" "))}return{...l,placeholders:i.placeholders,summary:i}}var he=(e,s,t=s+"s")=>e+" "+(e===1?s:t);function Gt(e,s=!1){if(!e)return"";const t=[[e.playlists,"playlist"],[e.favorites,"favorite"],[e.categories,"category","categories"],[e.images,"image"]].filter(([n])=>n>0).map(n=>he(...n));return t.length?(s?" Added ":" Included ")+t.join(", ")+".":s?" No new items were added.":" No items were included."}function Kt({name:e,summary:s}){return'Imported "'+e+'".'+Gt(s,!0)}function pn(e,s){return s?"Private transfer only. Do not share this pack.":e.token_streams?'For a backup on your own devices, select "Include stream links with access tokens".':""}function un(e,s,t){const{summary:n={},playlist_results:o=[]}=s,p=[];function l(b,S){const q=document.createElement("li");q.className="is-"+b,q.textContent=S,p.push(q)}const i=n.placeholders??s.placeholders??0,f=n.favorites-i;if(f>0&&l("ok",he(f,"favorite")+" ready to play"),i){const b=(s.placeholder_names||[]).slice(0,3),S=i-b.length,q=b.length?" - "+b.join(", ")+(S>0?" and "+S+" more":""):"";l("warn",he(i,"favorite needs a stream URL","favorites need stream URLs")+q)}const d=t?" added":" included";n.categories&&l("ok",he(n.categories,"category","categories")+d),n.images&&l("ok",he(n.images,"station image")+d),s.local_favorites&&l("skipped",he(s.local_favorites,"local file favorite")+" skipped (on this computer only)"),s.skipped_unsupported_favorites&&l("skipped",he(s.skipped_unsupported_favorites,"favorite")+" skipped (unsupported links)");const g=(s.skipped_images||0)+(s.withheld_images||0);g&&l("skipped",he(g,"image")+" skipped"),s.omitted_logos&&l("skipped",he(s.omitted_logos,"station logo")+" skipped"),n.categories_skipped&&l("skipped",he(n.categories_skipped,"category","categories")+" skipped (limit reached)"),n.names_skipped&&l("skipped",he(n.names_skipped,"favorite name")+" skipped (limit reached)"),n.favorites_skipped&&l("skipped",he(n.favorites_skipped,"favorite")+" skipped (already saved)"),o.length||(n.playlists&&l("ok",he(n.playlists,"playlist")+d),n.playlists_skipped&&l("skipped",he(n.playlists_skipped,"playlist")+" skipped (already saved)"));for(const{name:b,status:S,added:q,skipped:U,duplicate:R}of o){const C=b+" - ";S==="added"?l("ok",C+he(q,"channel")+d):S==="partial"?l("warn",C+q+d+", "+U+" skipped (private or unsupported links)"):R?l("skipped",C+"skipped (already saved)"):l("skipped",C+(U?he(U,"channel")+" skipped (private or unsupported links)":"skipped (no matching channels)"))}e.replaceChildren(...p),e.scrollTop=0}function fn(e,{list:s=gt,flush:t=it,create:n=on,importFile:o=dn,openFolder:p=vt}={}){const l=e.querySelector("[data-media-packs]"),i=l.querySelector("dialog"),f=i.querySelector("form"),d=l.querySelector('[role="status"]'),g=d.querySelector("[data-pack-title]"),b=d.querySelector("[data-pack-details]"),S=d.querySelector("[data-pack-checklist]"),q=d.querySelector("[data-pack-notice]"),U=l.querySelector("[data-pack-folder]"),R=l.querySelector('input[type="file"]'),C=l.querySelector("[data-pack-export]"),$=l.querySelector("[data-pack-import]"),Q=f.querySelector(".pack-dialog-error"),B=f.querySelector(".pack-dialog-fields"),X=f.querySelector("[data-pack-progress]"),J=X.querySelector("[data-pack-elapsed]"),te=f.querySelector('[type="submit"]'),P=i.querySelector("[data-pack-cancel]");let y=!1,F=!1,ee=!1,V=null,m,v;function N(){if(F)return!1;for(const L of[e,l,i]){if(L.isConnected===!1||L.closest?.("[hidden]"))return!1;for(let x=L;x;x=x.parentElement)if(x.hidden)return!1}return!0}function W(){V!==null&&clearInterval(V),V=null,X.hidden=!0,J.textContent=""}function K(){delete d.dataset.state,g.textContent=b.textContent=q.textContent="",S.replaceChildren()}function T(){d.dataset.state==="busy"&&K()}function z(){i.isConnected&&l.isConnected||(W(),T(),i.open&&i.close())}function O(){const L=performance.now();X.hidden=!1,J.textContent="(0s)",V=setInterval(()=>{if(!i.isConnected||!l.isConnected)return z();if(!i.open)return W();J.textContent="("+Math.floor((performance.now()-L)/1e3)+"s)"},1e3),typeof MutationObserver=="function"&&i.ownerDocument&&(m=new MutationObserver(z),m.observe(i.ownerDocument,{childList:!0,subtree:!0})),X.focus({preventScroll:!0})}function se(){ee=!1,W(),m?.disconnect(),m=void 0}function ae(L,x,le="",re="",pe,fe=!1){F||!l.isConnected||(d.dataset.state=L,g.textContent=x,b.textContent=le,q.textContent=re,pe?un(S,pe,fe):S.replaceChildren(),!i.open&&(L==="success"||L==="error")&&d.scrollIntoView?.({block:"nearest"}))}function j(){v?.removeAttribute("aria-invalid"),v?.removeAttribute("aria-describedby"),v=void 0,Q.textContent=""}function Y(L,x){if(!F){if(!i.open||!i.isConnected)return ae("error","Media Pack error",L);j(),Q.textContent=L,x?(v=x,x.setAttribute("aria-invalid","true"),x.setAttribute("aria-describedby",Q.id),x.focus()):Q.scrollIntoView?.({block:"nearest"})}}async function ue(L){if(y||F)return;y=!0;const x=C.disabled,le=$.disabled;C.disabled=$.disabled=!0,U.hidden=!0,K(),j();try{await L()}catch(re){Y(re?.message||"Media pack operation failed.")}finally{C.disabled=x,$.disabled=le,y=!1,T(),!F&&l.isConnected&&l.ownerDocument?.activeElement===d&&(U.hidden?C:U).focus({preventScroll:!0})}}return C.addEventListener("click",()=>!i.open&&ue(async()=>{ae("busy","Loading playlists...");const L=await s();if(!N())return;const x=f.querySelector("[data-pack-playlists]"),le=new Map([...x.querySelectorAll("input")].map(pe=>[pe.value,pe])),re=[];x.parentElement.hidden=!L.length;for(const pe of L){const fe=document.createElement("label"),Z=document.createElement("input");Z.type="checkbox",Z.name="playlist",Z.value=pe.id;const oe=le.get(pe.id);Z.checked=oe?.checked??!0,Z.disabled=oe?.disabled??!1,fe.append(Z,document.createTextNode(pe.name)),re.push(fe)}x.replaceChildren(...re),f.elements.packName.value.trim()||(f.elements.packName.value=L.length===1&&L[0].name?.trim()||"My Media Pack"),T(),N()&&(i.showModal(),f.elements.packName.focus())})),i.addEventListener("close",()=>{i.open||F||!l.isConnected||!i.isConnected||(W(),j(),ee?(ae("busy","Exporting media pack..."),d.focus({preventScroll:!0})):y||(U.hidden?C:U).focus({preventScroll:!0}))}),i.addEventListener("cancel",L=>{te.disabled&&L.preventDefault()}),P.addEventListener("click",()=>{P.disabled||i.close()}),f.addEventListener("input",({target:L})=>{v&&L.name===v.name&&j()}),f.addEventListener("submit",L=>{if(L.preventDefault(),y||F||te.disabled||!i.open)return;const x=new FormData(f),le=String(x.get("packName")||"").trim();if(!le)return Y("Enter a pack name.",f.elements.packName);const re=x.getAll("type");if(!re.length)return Y("Choose at least one media type.",f.querySelector('[name="type"]'));ue(async()=>{const pe=Array.from(f.elements).filter(Z=>!Z.disabled),fe=x.has("include_tokens");try{B.setAttribute("aria-busy","true");for(const Pe of pe)Pe.disabled=!0;ee=!0,O();const Z=await t();if(!Z?.saved)throw new Error(Z?.error?.message||"Could not save your latest profile before exporting.");const oe=await n({name:le,description:x.get("description"),media_types:re,include_tokens:fe,playlist_ids:x.getAll("playlist"),include_favorites:x.has("favorites"),include_images:x.has("images")});if(!oe?.filename||!oe.path)throw new Error("The app did not confirm where the pack was saved.");if(F||!l.isConnected)return;ee=!1,i.open&&i.isConnected&&i.close(),U.hidden=!1,ae("success","Media Pack exported","Saved "+oe.filename+" in Downloads."+Gt(oe.summary),pn(oe,fe),oe)}finally{se();for(const Z of pe)Z.disabled=!1;B.removeAttribute("aria-busy"),!F&&i.open&&i.isConnected&&te.focus({preventScroll:!0})}})}),$.addEventListener("click",()=>R.click()),R.addEventListener("change",()=>{const L=R.files[0];R.value="",L&&!i.open&&ue(async()=>{ae("busy","Importing media pack...");const x=await o(L);ae("success","Media Pack imported",Kt(x),"",x,!0)})}),U.addEventListener("click",async()=>{try{await p()}catch(L){!y&&!i.open&&!U.hidden&&Y(L?.message||"Could not open the downloads folder.")}}),()=>{F=!0,se(),T(),j(),i.open&&i.close()}}var hn="/api/v1/backup/create",mn="Back up my data",bn="Creating backup…",gn="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",vn="Backup failed: the backup could not be created.";function Yt(e={}){return Ee(hn,{...e,method:"POST",body:{}})}function pt(e){const s=Number(e);return Number.isInteger(s)&&s>0?s:0}function ut(e,s,t){return`${e} ${e===1?s:t}`}function yn(e){const s=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let n=`Backup saved: ${s} (${ut(pt(t.favorites),"favorite","favorites")}, ${ut(pt(t.playlists),"playlist","playlists")})`;const o=pt(t.favorites_skipped);return o&&(n+=`. ${ut(o,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${o===1?"it":"them"} out`),n}var mt=class extends Error{constructor(e){super(gn),this.name="BackupFlushError",this.cause=e}};async function kn({flush:e=it,create:s=Yt,suspend:t=Dt}={}){const n=t();try{let o;try{o=await e()}catch(p){throw new mt(p)}if(o?.saved!==!0)throw new mt(null);return await s()}finally{n()}}function wn(e){if(e instanceof mt)return e.message;const s=typeof e?.message=="string"?e.message.trim():"";return s?`Backup failed: ${s}`:vn}function Sn({button:e,status:s,openButton:t,flush:n=it,create:o=Yt,openFolder:p=vt,isDisposed:l=()=>!1}){let i=!1;t.hidden=!0;function f(b,S){s.textContent=b,s.dataset.state=S}async function d(){if(!i){i=!0,e.disabled=!0,e.textContent=bn,t.hidden=!0,f("","checking");try{const b=await kn({flush:n,create:o});if(l())return;f(yn(b),"ready"),t.hidden=!1}catch(b){if(l())return;f(wn(b),"error")}finally{i=!1,l()||(e.disabled=!1,e.textContent=mn)}}}async function g(){t.disabled=!0;try{await p()}catch(b){if(l())return;f(`The folder could not be opened: ${typeof b?.message=="string"&&b.message.trim()?b.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{d()}),t.addEventListener("click",()=>{g()}),{backUp:d,open:g}}var Cn={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Zt="0.2.100",_n="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",xn="Embedded MPV activates in the Windows desktop app.";function Ln(){return`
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
            <span class="description" data-mpv-note hidden>${xn}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${_n}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function ve(e){return e?.installing===!0||e?.state==="installing"}function Qt(e,s,t,n){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(n))),s&&(s.style.width=n+"%")}function Xt(e,s,t,n,o,p){const l=()=>ve(n())||["ready","checking"].includes(n()?.state);s.addEventListener("click",()=>{!s.disabled&&!l()&&o()},p);function i(f=!1){s.textContent=n()?.state==="ready"?e+" installed":"Install "+e,s.disabled=f||l(),t&&(t.disabled=s.disabled)}return i(!0),i}function En(e,{isDisposed:s=()=>!1,onStatus:t}={}){const n=new AbortController,o=()=>n.signal.aborted||s(),p=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),i=e.querySelector("[data-mpv-detail]"),f=e.querySelector("[data-mpv-progress]"),d=e.querySelector("[data-mpv-progress-bar]"),g=e.querySelector("[data-mpv-destination]"),b=e.querySelector('[data-act="mpv-install"]'),S=e.querySelector('[data-act="mpv-cancel"]'),q=e.querySelector('[data-act="mpv-remove"]'),U=e.querySelector("[data-mpv-note]"),R=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!b||!R)return{destroy(){}};let C=0,$=null,Q=0,B=!1;function X(m){return Math.max(0,Math.min(100,Math.round((Number(m?.progress)||0)*100)))}function J(m){if(o())return;$=m,t?.(m);const v=ve(m),N=m?.cancel_requested===!0,W=m?.state==="error";let K="MPV not installed",T="missing";if(m?.state==="ready"?(K=m.version?`MPV installed (${m.version})`:"MPV installed",T="ready"):v?(K=N?"Cancelling MPV installation...":`Installing MPV (${X(m)}%)...`,T="installing"):m?.state==="cancelled"?(K="MPV installation cancelled",T="cancelled"):W&&(K=m.error?.message||m.actionable_reason||"MPV could not be installed.",T="error"),l.textContent!==K&&(l.textContent=K),l.dataset.state=T,p){const z=N?"Cancelling MPV installation...":v?"Downloading the official Windows x86_64 build.":m?.state==="ready"?"MPV is ready for local video.":K;p.textContent!==z&&(p.textContent=z)}i&&(i.textContent=[m?.version,m?.mpv_path].filter(Boolean).join(" | ")),Qt(f,d,v,X(m)),te(),U&&(U.hidden=m?.embedded_supported!==!1),v&&!B&&F()}function te(){const m=ve($);V(B),S&&(S.hidden=!m,S.disabled=B||$?.cancel_requested===!0),q&&(q.disabled=B||m||$?.managed!==!0||$?.state!=="ready"),g&&$?.state==="ready"&&$.managed&&["portable","user"].includes($.source)&&(g.value=$.source)}function P(m){if(o())return;te(),ve($)&&!B&&F();const v=m?.message||"MPV status could not be checked.";p&&(p.textContent=v),$?.state!=="ready"&&(l.textContent=v,l.dataset.state="error")}async function y(m=!1){if(B&&!m)return;const v=++Q;clearTimeout(C),C=0;try{const N=await ja();!o()&&v===Q&&J(N)}catch(N){const W=za();!o()&&v===Q&&(!$&&W&&!m?J(W):P(N))}}function F(){clearTimeout(C),o()||(C=setTimeout(y,750))}async function ee(m){if(!(B||o())){B=!0,++Q,clearTimeout(C),te();try{const v=await m();v&&J({embedded_supported:$?.embedded_supported,...v}),await y(!0)}catch(v){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(v?.code)?await y(!0):P(v)}finally{B=!1,o()||(te(),ve($)&&F())}}}R.checked=ke().settings.useMpvForLocalVideo!==!1,R.addEventListener("change",()=>G({useMpvForLocalVideo:R.checked}),{signal:n.signal});const V=Xt("MPV",b,g,()=>$,()=>{const m=g?.value==="user"?"user":"portable";ee(()=>Na(m))},{signal:n.signal});return S?.addEventListener("click",()=>{ve($)&&!S.disabled&&ee(()=>Ba())},{signal:n.signal}),q?.addEventListener("click",()=>{q.disabled||$?.managed!==!0||$.state!=="ready"||ee(async()=>{const m=await Ra($.source);return Vt("mpv-removed"),m})},{signal:n.signal}),y(),{refresh:y,destroy(){n.abort(),clearTimeout(C),C=0}}}function Pn(e){let s=!1;const t=e.querySelector("[data-computer-lock-status]"),n=e.querySelector('[data-act="computer-lock-set"]'),o=e.querySelector('[data-act="computer-lock-now"]'),p=e.querySelector('[data-act="computer-lock-unlock"]'),l=e.querySelector('[data-act="computer-lock-change"]'),i=e.querySelector('[data-act="computer-lock-remove"]'),f=e.querySelector("[data-computer-lock-form]"),d=f?.querySelector('[data-role="lock-current"]'),g=f?.querySelector('[data-role="lock-next"]'),b=f?.querySelector('[data-role="lock-confirm"]'),S=f?.querySelector('[data-role="lock-feedback"]'),q=f?.querySelector('[data-role="lock-save"]'),U=f?.querySelector('[data-act="computer-lock-cancel"]');let R="",C=0;const $={set:"Save lock",change:"Update lock",remove:"Remove lock",unlock:"Unlock"};function Q(){C++,q&&(q.disabled=!1),R="",f&&(f.hidden=!0,d&&(d.value=""),g&&(g.value=""),b&&(b.value=""),S&&(S.textContent=""))}function B(P){if(!f||q?.disabled)return;C++,R=P,f.hidden=!1,d&&(d.value="",d.hidden=P==="set");const y=P==="set"||P==="change";g&&(g.value="",g.hidden=!y),b&&(b.value="",b.hidden=!y),q&&(q.textContent=$[P]),S&&(S.textContent=""),(P==="set"?g:d)?.focus?.()}function X(P=ke().settings){if(!t)return;const y=ha(P),F=ua(P);t.textContent=y?F?"Enabled (Locked). Unlock here or in the Computer tab.":"Enabled (Unlocked for this session).":"Off. Require a PIN or password to open or play files in the Computer tab.",n&&(n.hidden=y),o&&(o.hidden=!y||F),p&&(p.hidden=!y||!F),l&&(l.hidden=!y),i&&(i.hidden=!y)}n?.addEventListener("click",()=>B("set")),p?.addEventListener("click",()=>B("unlock")),l?.addEventListener("click",()=>B("change")),i?.addEventListener("click",()=>B("remove")),U?.addEventListener("click",Q),o?.addEventListener("click",()=>{Q(),ba()}),f?.addEventListener("submit",async P=>{if(P.preventDefault(),s||!R||!q||q.disabled)return;q.disabled=!0;const y=R,F=C,ee=ke().settings.computerMediaLock,V=ee?.hash,m=()=>s||F!==C||V!==ke().settings.computerMediaLock?.hash;if(y==="set"&&V){Q();return}S&&(S.textContent="");try{if(y!=="set"){const N=d?.value||"",W=y==="unlock"?await ea(N,()=>ke().settings,{shouldCommit:()=>!s&&R==="unlock"&&F===C}):await Aa(N,ee);if(m())return;if(!W){S&&(S.textContent=y==="unlock"?"Incorrect PIN or password.":"Current PIN or password is incorrect."),d?.focus?.();return}if(y==="unlock"){Q();return}}let v=null;if(y!=="remove"){const N=g?.value||"",W=wa(N);if(W){S&&(S.textContent=W),g?.focus?.();return}if(N!==(b?.value||"")){S&&(S.textContent="Entries do not match."),b?.focus?.();return}if(v=await ra(N),m())return}da(v,{silent:!0}),G({computerMediaLock:v}),Vt(St,{locked:!1}),Q()}catch(v){!m()&&S&&(S.textContent=v?.message||"Could not save PIN or password.")}finally{!s&&F===C&&(q.disabled=!1)}}),X();const J=Ve(St,({locked:P}={})=>{P&&R&&Q(),X()}),te=Ve("settings-change",P=>X(P));return()=>{s=!0,C++,J(),te()}}var ft=[{id:"appearance",label:"Appearance",sections:["appearance"]},{id:"playback",label:"Playback",sections:["playback","processor"]},{id:"content",label:"Content",sections:["content","sources"]},{id:"tools",label:"Tools",sections:["mpv","ffmpeg","capture","server"]},{id:"storage",label:"Storage",sections:["data","storage"]},{id:"about",label:"About",sections:["about"]}],yt="appearance";function es(){yt="appearance"}function Tn(){const e=ke(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true";const n={appearance:`
        <section>
          <h3>Appearance</h3>
          <div class="row">
            <div>
              <label for="settings-theme">Theme</label>
              <span class="description">Updates immediately. System follows Windows dark/light mode.</span>
            </div>
            <select id="settings-theme" data-field="theme">
              ${Ma.map(({id:a,label:c})=>`<option value="${a}">${c}</option>`).join("")}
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
              ${_a.map(a=>`<option value="${a}">${Pa[a]}</option>`).join("")}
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
              ${ma.map(a=>`<option value="${a}">${fa[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${qt.label}</label>
              <span class="description">${qt.description}</span>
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
            ${Object.entries(sa).map(([a,c])=>`
              <div class="row">
                <label for="settings-tab-${a}">${c}</label>
                <input id="settings-tab-${a}" type="checkbox" role="switch" class="switch" data-show-tab="${a}"${a==="library"?" disabled":""} />
              </div>
            `).join("")}
          </fieldset>
        </section>`,playback:`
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
              ${Object.entries(ta).map(([a,c])=>`<option value="${a}">${c}</option>`).join("")}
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
        </section>`,content:`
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
                  ${It.map(a=>`<li><strong>${At[a]}</strong>: ${Cn[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${It.map(a=>`<option value="${a}">${At[a]}</option>`).join("")}
            </select>
          </div>
        </section>`,processor:`
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${Un}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${nn.map(a=>`<option value="${a}">${sn[a]}</option>`).join("")}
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
        </section>`,server:`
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
        </section>`,capture:`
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
        </section>`,ffmpeg:`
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
              Managed install: <strong>${Lt}</strong> from
              <a href="https://github.com/${dt}" target="_blank" rel="noreferrer">${dt}</a>
              (${xt}). This GPL build is downloaded only after confirmation, verified against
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
        </section>`,mpv:`
        ${Ln()}`,sources:`
        <section>
          <h3>Sources</h3>
          ${Pt.map(a=>`
            <div class="row">
              <div>
                <label for="src-${a.id}">${a.displayName}</label>
                <span class="description">${a.description} ${a.capabilities.join(" · ")}.</span>
              </div>
              <input id="src-${a.id}" type="checkbox" class="switch" data-source="${a.id}" />
            </div>
          `).join("")}
        </section>`,data:`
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
        </section>`,storage:`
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
              <span id="settings-station-images-note" class="description">${Ta}</span>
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
        </section>`,about:`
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${Zt} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${Pt.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>`};t.innerHTML=`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" aria-describedby="settings-description">
      <div class="modal-header">
        <div><h2 id="settings-title">Settings</h2><span id="settings-description" class="sr-only">World Media preferences, capture storage, and recording tools.</span></div>
        <button class="icon-btn" type="button" data-act="close" aria-label="Close Settings">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="settings-tablist" role="tablist" aria-label="Settings sections">
        ${ft.map(({id:a,label:c},k)=>`
          <button id="settings-tab-btn-${a}" class="settings-tab" type="button" role="tab" data-settings-tab="${a}"
            aria-selected="${k===0}" aria-controls="settings-panel-${a}" tabindex="${k===0?0:-1}">${c}${a==="about"?'<span class="settings-tab-dot" data-settings-update-dot aria-hidden="true" hidden></span>':""}</button>`).join("")}
      </div>
      <div class="modal-body">
        ${ft.map(({id:a,sections:c},k)=>`
          <div class="settings-panel" id="settings-panel-${a}" role="tabpanel" tabindex="0" data-settings-panel="${a}"
            aria-labelledby="settings-tab-btn-${a}"${k===0?"":" hidden"}>
            ${c.map(ie=>n[ie]).join("")}
          </div>`).join("")}
      </div>
    </div>
  `;const o=t.querySelector(".modal-body"),p=[...t.querySelectorAll("[data-settings-tab]")],l=t.querySelectorAll("[data-settings-panel]");let i=!0,f=!1,d=null;function g(a){f&&a.target!==d&&(f=!1)}document.addEventListener("focusin",g,!0),document.addEventListener("pointerdown",g,!0),document.addEventListener("click",g,!0);function b(a,{focus:c=!1,remember:k=!0,focusUpdates:ie=!1}={}){const Ae=ft.some(xe=>xe.id===a)?a:"appearance";f=!1;const rt=p.find(xe=>xe.dataset.settingsTab===Ae);for(const xe of p)xe.setAttribute("aria-selected",String(xe===rt)),xe.setAttribute("tabindex",xe===rt?"0":"-1");for(const xe of l)xe.hidden=xe.dataset.settingsPanel!==Ae;o.scrollTop=0,k&&(yt=Ae),c&&rt.focus(),rt.scrollIntoView?.({block:"nearest",inline:"nearest"}),ie&&Ae==="about"&&(d=bt(t),f=i&&d===h)}t._selectTab=b;for(const a of p)a.addEventListener("click",()=>b(a.dataset.settingsTab));t.querySelector(".settings-tablist").addEventListener("keydown",a=>{const c=p.indexOf(a.target);if(c<0)return;const k=p.length;let ie;switch(a.key){case"ArrowRight":ie=(c+1)%k;break;case"ArrowLeft":ie=(c+k-1)%k;break;case"Home":ie=0;break;case"End":ie=k-1;break;default:return}a.preventDefault(),b(p[ie].dataset.settingsTab,{focus:!0})});const S=t.querySelector("[data-settings-update-dot]");function q(a){S.hidden=!Va(a),S.parentElement.setAttribute("aria-label",S.hidden?"About":"About, update available")}q(Et());const U=_t(q),R=t.querySelector('select[data-field="theme"]');R.value=e.settings.theme,R.addEventListener("change",()=>G({theme:R.value}));const C=t.querySelector('select[data-field="defaultMode"]');C.value=e.settings.defaultMode,C.addEventListener("change",()=>G({defaultMode:C.value}));const $=t.querySelector('select[data-field="libraryCardSize"]');$.value=Ca(e.settings.libraryCardSize),$.addEventListener("change",()=>G({libraryCardSize:$.value}));const Q=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');Q.checked=e.settings.hideFavoriteMoveButtons===!0,Q.addEventListener("change",()=>G({hideFavoriteMoveButtons:Q.checked}));const B=t.querySelector('select[data-field="tunerCardSize"]');B.value=ga(e.settings.tunerCardSize),B.addEventListener("change",()=>G({tunerCardSize:B.value}));const X=t.querySelectorAll("input[data-show-tab]"),J=t.querySelector('[data-act="processor-about"]');function te(a){for(const c of X)c.checked=ht(c.dataset.showTab,a);J.hidden=!ht("about",a)}te(e.settings);for(const a of X)a.disabled||a.addEventListener("change",()=>G({tabsShown:{...ke().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const P=Ve("settings-change",te),y=t.querySelector('input[data-field="tunerVisualizerBackground"]');let F=null;y&&(y.checked=e.settings.tunerVisualizerBackground===!0,y.addEventListener("change",()=>G({tunerVisualizerBackground:y.checked})),F=Ve("settings-change",a=>{y.checked=a.tunerVisualizerBackground===!0}));const ee=t.querySelector('input[data-field="soundMeter"]');ee.checked=e.settings.soundMeter!==!1,ee.addEventListener("change",()=>G({soundMeter:ee.checked}));const V=t.querySelector('select[data-field="bestStreamMode"]');V.value=$t(e.settings),V.addEventListener("change",()=>G({bestStreamMode:$t({bestStreamMode:V.value})}));const m=t.querySelector('[data-field="browserVideoFullscreen"]');m?.addEventListener("change",()=>G({browserVideoFullscreen:m.value}));const v=t.querySelector('input[data-field="showSkipButtons"]');v?.addEventListener("change",()=>G({showSkipButtons:v.checked}));const N=t.querySelector('input[data-field="showVideoFlipButton"]');N?.addEventListener("change",()=>G({showVideoFlipButton:N.checked}));const W=t.querySelector('input[data-field="keepMonitorAwake"]');W?.addEventListener("change",()=>G({keepMonitorAwake:W.checked}));const K=t.querySelector('input[data-field="sleepTimerTurnOffMonitor"]');K?.addEventListener("change",()=>G({sleepTimerTurnOffMonitor:K.checked}));const T=t.querySelector('[data-field="volumeLevelling"]'),z=t.querySelector('[data-field="levellingPreamp"]'),O=t.querySelector("[data-levelling-preamp]"),se=t.querySelector("#night-mode"),ae=t.querySelector("#night-schedule"),j=t.querySelector("#night-start"),Y=t.querySelector("#night-end");se.addEventListener("change",()=>G(na(ke().settings,se.checked))),ae.addEventListener("change",()=>G({loudnessScheduleEnabled:ae.checked,loudnessOverrideUntil:0}));for(const[a,c]of[[j,"loudnessScheduleStart"],[Y,"loudnessScheduleEnd"]])a.addEventListener("change",()=>G({[c]:a.value,loudnessOverrideUntil:0}));const ue=Ve("loudness-change",a=>{se.checked=a});function L(a){m&&(m.value=a.browserVideoFullscreen),W&&(W.checked=a.keepMonitorAwake!==!1),v&&(v.checked=a.showSkipButtons!==!1),N&&(N.checked=a.showVideoFlipButton!==!1),K&&(K.checked=a.sleepTimerTurnOffMonitor===!0),se.checked=pa(a).enabled,ae.checked=a.loudnessScheduleEnabled,j.value=a.loudnessScheduleStart,Y.value=a.loudnessScheduleEnd,j.disabled=Y.disabled=!ae.checked,T.value=ia(a),z.value=String(la(a)),O.hidden=T.value==="off"}L(e.settings);const x=Ve("settings-change",L);T.addEventListener("change",()=>G({volumeLevelling:T.value})),z.addEventListener("change",()=>G({levellingPreamp:Number(z.value)})),Dn(t,e.settings);const le=t.querySelector('input[data-field="showTechnicalDetails"]');le.checked=e.settings.showTechnicalDetails===!0,le.addEventListener("change",()=>G({showTechnicalDetails:le.checked}));const re=t.querySelector('input[data-field="showExplicitContent"]');re.checked=e.settings.showExplicitContent===!0,re.addEventListener("change",()=>aa(re.checked));const pe=Pn(t),fe=t.querySelector('input[data-field="recordingEnabled"]');fe.checked=e.settings.recordingEnabled!==!1;const Z=t.querySelector('select[data-field="recordingQuality"]');Z.value=e.settings.recordingQuality,Z.disabled=!fe.checked,fe.addEventListener("change",()=>{Z.disabled=!fe.checked,G({recordingEnabled:fe.checked})}),Z.addEventListener("change",()=>G({recordingQuality:Z.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>oa(a.dataset.source,a.checked));const oe=t.querySelector("[data-ffmpeg-destination]"),Pe=t.querySelector("[data-ffmpeg-summary]"),we=t.querySelector("[data-ffmpeg-state]"),Oe=t.querySelector("[data-ffmpeg-detail]"),We=t.querySelector("[data-ffmpeg-progress]"),De=t.querySelector("[data-ffmpeg-progress-bar]"),u=t.querySelector('[data-act="ffmpeg-install"]'),w=t.querySelector('[data-act="ffmpeg-repair"]'),D=t.querySelector('[data-act="ffmpeg-cancel"]'),M=t.querySelector('[data-act="ffmpeg-remove"]'),Be=t.querySelector("[data-ffmpeg-destination-note]"),Je=t.querySelector("[data-runtime-portable]"),Ge=t.querySelector("[data-runtime-downloads]"),et=t.querySelector("[data-runtime-tools]"),Se=t.querySelector("[data-runtime-writable]"),Ce=t.querySelector('[data-act="open-downloads"]'),Ie=t.querySelector("#settings-server-port"),Le=t.querySelector('[data-act="save-server-port"]'),ce=t.querySelector("[data-server-port-status]");let Te=0,me=0,de=null,ye=!1,_e=null,E=!1;const qe=En(t,{isDisposed:()=>E,onStatus:a=>_e?.setMpvStatus(a)});function ze(){return oe.value}function Ne(a){const c=ze()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${Lt} from ${dt}?

Download size: ${xt}.
Destination: ${c}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function be(a){if(E)return;window.clearTimeout(Te),de=a;const c=ve(a),k=a.cancel_requested===!0,ie=k&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);we.textContent!==ie&&(we.textContent=ie),we.dataset.state=a.state,Pe.textContent=k?"Cancelling FFmpeg installation...":c&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",Oe.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),Qt(We,De,c,Math.round((a.progress||0)*100)),Me(),_e?.setFfmpegStatus(a),c&&!ye&&Ye()}function Me(){const a=de,c=ve(a);tt(ye),w.hidden=c||!["error","cancelled"].includes(a?.state),w.disabled=ye||w.hidden,D.hidden=!c,D.disabled=ye||a?.cancel_requested===!0,M.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),M.disabled=ye||c||M.hidden,M.hidden||(oe.value=a.source)}function Ke(a){E||(Me(),ve(de)&&!ye&&Ye(),de?.state!=="ready"&&(we.textContent="Unavailable",we.dataset.state="error"),Pe.textContent=a?.message||"FFmpeg status could not be checked.")}async function je(a=!1){if(ye&&!a)return;const c=++me;window.clearTimeout(Te);try{const k=await jt();!E&&c===me&&be(k)}catch(k){!E&&c===me&&Ke(k)}}function Ye(){window.clearTimeout(Te),E||(Te=window.setTimeout(je,750))}async function Ue(a){if(!(ye||E)){ye=!0,++me,window.clearTimeout(Te),Me();try{const c=await a();E||be(c)}catch(c){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(c?.code)?await je(!0):E||Ke(c)}finally{ye=!1,E||(Me(),ve(de)&&Ye())}}}const tt=Xt("FFmpeg",u,oe,()=>de,()=>{confirm(Ne("Install"))&&Ue(()=>zt(ze()))});w.addEventListener("click",()=>{w.disabled||w.hidden||confirm(Ne("Repair"))&&Ue(()=>Za(ze()))}),D.addEventListener("click",()=>{ve(de)&&!D.disabled&&Ue(()=>Ht())}),M.addEventListener("click",()=>{const a=de?.source;!M.disabled&&!M.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(oe.value=a,Ue(()=>Wa(a)))}),Le.addEventListener("click",async()=>{const a=Number(Ie.value);if(!Number.isInteger(a)||a<1024||a>65535){ce.textContent="Enter a whole port number from 1024 through 65535.",ce.dataset.state="error",Ie.focus();return}Le.disabled=!0,ce.textContent="Saving your profile and local server port…",ce.dataset.state="checking";const c=Dt();try{await Fa();const k=await Qa(a),ie=Number(k?.next_launch_port);Ie.value=Number.isInteger(ie)?String(ie):String(a),ce.textContent=`Saved port ${Ie.value}. Restart World Media to use it.`,ce.dataset.state="ready"}catch(k){ce.textContent=k?.message||"Local server port could not be saved.",ce.dataset.state="error"}finally{c(),E||(Le.disabled=!1)}}),Ka().then(a=>{if(E)return;Je.textContent=a.portable_root,Ge.textContent=a.downloads_root,et.textContent=a.tools_root,Se.textContent=a.portable_writable?"Portable writable":"Portable read-only",Se.dataset.state=a.portable_writable?"ready":"error";const c=Number.isInteger(a.server_port)?a.server_port:null,k=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;k&&(Ie.value=String(k)),c&&k?(ce.textContent=c===k?`Using local port ${c}.`:`Using local port ${c}; port ${k} is saved for next launch.`,ce.dataset.state="ready"):(ce.textContent="Local server port unavailable.",ce.dataset.state="error"),a.portable_writable?Be.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(de?.state!=="ready"&&!ye&&!ve(de)&&(oe.value="LocalAppData"),Be.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{E||(Je.textContent="Unavailable",Ge.textContent="Unavailable",et.textContent="Unavailable",Se.textContent="Runtime status unavailable",Se.dataset.state="error",Be.textContent="Choose a destination; writability is verified before download.",ce.textContent="Local server port unavailable.",ce.dataset.state="error")}),Ce.addEventListener("click",async()=>{Ce.disabled=!0;try{if(await vt(),E)return;Se.textContent="Downloads folder opened",Se.dataset.state="ready"}catch(a){if(E)return;Se.textContent=a?.message||"Downloads folder could not be opened",Se.dataset.state="error"}finally{E||(Ce.disabled=!1)}});const lt=fn(t),at=Xa(t,document);Sn({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>E}),va({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Jt()?[...ke().favorites,...Bt()].map(a=>a?.title):null,isDisposed:()=>E}),je();const Re=t.querySelector("#setting-check-updates-startup");Re.checked=e.settings.checkUpdatesOnStartup===!0,Re.addEventListener("change",()=>G({checkUpdatesOnStartup:Re.checked}));const r=Ve("settings-change",a=>{Re.checked=a.checkUpdatesOnStartup===!0}),h=t.querySelector('[data-act="check-updates"]'),_=Fn({initialCheck:Et()?.result||null,onCheckError:Da,subscribeCheck:_t,button:h,status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),getStatus:()=>Ee("/api/v1/updates/status",{method:"GET"}),startDownload:()=>Ee("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>Ee("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:it,applyUpdate:()=>Ee("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>E});_.refresh().then(()=>{i=!1;const a=f&&!E&&document.activeElement===d;f=!1,a&&ot(t.querySelector("#settings-panel-about"))&&(h.disabled||ot(t.querySelector("#setting-update-install")))&&bt(t)}),Nn({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:qa,onDone:()=>Xe(),isDisposed:()=>E});const A=t.querySelector("[data-cache-save]"),I=t.querySelector("[data-cache-refresh]"),ge=t.querySelector("[data-cache-age]"),H=t.querySelector("[data-cache-size]"),ne=t.querySelector("[data-cache-status]"),Fe=t.querySelector('[data-act="purge-cache"]'),Ze=[A,I,ge,H].filter(Boolean);for(const a of Ze)a.disabled=!0;let $e=0;const Qe=a=>{const c=Number(a)||0;return c<1024?`${c} B`:c<1048576?`${(c/1024).toFixed(1)} KB`:`${(c/1048576).toFixed(1)} MB`},ct=(a,c="")=>{if(E||!a)return;const k=a.policy||{};A&&typeof k.save_caches=="boolean"&&(A.checked=k.save_caches),I&&k.catalog_refresh_hours!=null&&(I.value=String(k.catalog_refresh_hours)),I&&typeof k.save_caches=="boolean"&&(I.disabled=!k.save_caches),ge&&k.max_age_days!=null&&(ge.value=String(k.max_age_days)),H&&k.max_size_mb!=null&&(H.value=String(k.max_size_mb));const ie=`${Qe(a.total_bytes)} cached (App & artwork: ${Qe(a.app_cache_bytes)} · Browser: ${Qe(a.browser_cache_bytes)}).`;ne&&(ne.textContent=c?`${c} ${ie}`:ie),_e.syncSaveCachesState()},kt=async()=>{const a=++$e;try{const c=await Ee("/api/v1/cache/status");if(E||a!==$e)return;for(const k of Ze)k.disabled=!1;ct(c)}catch{!E&&a===$e&&ne&&(ne.textContent="Cache status unavailable.")}},nt=async()=>{const a=++$e;try{const c=await Ee("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!A?.checked,catalog_refresh_hours:Number(I?.value??6),max_age_days:Number(ge?.value||0),max_size_mb:Number(H?.value||0)}});if(E||a!==$e)return;A?.checked||Ct();const k=c?.removed_files>0?`Pruned ${c.removed_files} files (${Qe(c.freed_bytes)}).`:"Policy saved.";ct(c?.stats,k),_e.refresh()}catch{!E&&a===$e&&ne&&(ne.textContent="Could not update cache settings.")}};A?.addEventListener("change",nt),I?.addEventListener("change",nt),ge?.addEventListener("change",nt),H?.addEventListener("change",nt),Fe?.addEventListener("click",async()=>{if(!Fe||Fe.disabled)return;const a=++$e;Fe.disabled=!0,ne&&(ne.textContent="Purging disposable cache...");try{const c=await Ee("/api/v1/cache/purge",{method:"POST",body:{}});if(E||a!==$e)return;Ct(),_e.refresh(),ct(c?.stats,`Purged ${c?.removed_files||0} files (${Qe(c?.freed_bytes||0)}).`)}catch{!E&&a===$e&&ne&&(ne.textContent="Could not purge disposable cache.")}finally{E||(Fe.disabled=!1)}}),_e=$n({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>qe.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>A?!!A.checked:!0,getDestination:()=>ze(),onFfmpegStatus:()=>{E||je()},onFinished:()=>{E||kt()},isDisposed:()=>E}),de&&_e.setFfmpegStatus(de),kt(),_e.refresh();const wt=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),Xe();return}if(a.key!=="Tab")return;const c=[...t.querySelectorAll("button, select, input, a[href], [tabindex]")].filter(Ae=>!Ae.disabled&&Ae.tabIndex>=0&&!Ae.closest("[hidden]")&&Ae.getClientRects().length>0);if(!c.length)return;const k=c[0],ie=c[c.length-1];a.shiftKey&&document.activeElement===k?(a.preventDefault(),ie.focus()):!a.shiftKey&&document.activeElement===ie&&(a.preventDefault(),k.focus())};function Xe(){if(E)return;E=!0,lt(),at(),r(),U(),_.destroy(),_e.destroy(),window.clearTimeout(Te),qe.destroy(),F?.(),P(),x(),ue(),pe();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",wt),document.removeEventListener("focusin",g,!0),document.removeEventListener("pointerdown",g,!0),document.removeEventListener("click",g,!0),jn(s)}Ua(t,Xe),t.querySelector('[data-act="close"]').addEventListener("click",Xe);let st=!1;return t.addEventListener("pointerdown",a=>{st=a.target!==t}),t.addEventListener("mousedown",a=>{st=a.target!==t}),t.addEventListener("click",a=>{const c=st;st=!1,a.target===t&&!c&&Xe()}),document.addEventListener("keydown",wt),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var qn="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Mn="Could not check for updates right now. Try again later.",Nt='Enable "Save caches on disk" above before preparing your library.',ts=750;function Ut(e){if(!e||typeof e!="object")return"";const s=e.phase||"idle";if(s==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),n=Math.max(0,Number(e.scan_folders_total||0)),o=Math.max(0,Number(e.scan_items_found||0)),p=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",i=Math.max(0,Number(e.scan_files_read||0)),f=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&f>0)return n>1?`Reading tags (${i.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files across ${n.toLocaleString("en-US")} folders)...`:`Reading tags (${i.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files)...`;const d=o===1?"item":"items";if(n>1){if(p&&t<n){const b=t+1;return o>0?`Scanning folder ${b.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${p}) - ${o.toLocaleString("en-US")} ${d} found...`:`Scanning folder ${b.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${p})...`}const g=Math.min(t,n);return o>0?`Scanning local folders (${g.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders, ${o.toLocaleString("en-US")} ${d})...`:`Scanning local folders (${g.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders)...`}if(n===1){if(p)return o>0?`Scanning local folders (${p}, ${o.toLocaleString("en-US")} ${d} found)...`:`Scanning local folders (${p})...`;if(o>0)return`Scanning local folders (${o.toLocaleString("en-US")} ${d} found)...`}else if(o>0)return`Scanning local folders (${o.toLocaleString("en-US")} ${d} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(s==="artwork"){const t=Number(e.art_total||0),n=Number(e.art_done||0);return t>0?`Caching artwork (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(s==="waveforms"){const t=Number(e.waveforms_total||0),n=Number(e.waveforms_done||0);return t>0?`Building waveforms (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(s==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),n=Number(e.waveforms_cached||0),o=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),p=t===1?"thumbnail":"thumbnails",l=n===1?"waveform":"waveforms";let i=`Ready -- cached ${t.toLocaleString("en-US")} ${p} and ${n.toLocaleString("en-US")} ${l}`;if(o>0&&(i+=` (${o.toLocaleString("en-US")} already cached)`),i+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))i+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return i}return s==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":s==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":s==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function He(e,s){if(!e)return;const t=!!s;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function $n({startButton:e,cancelButton:s,progress:t,statusEl:n,metaEl:o=null,ffmpegBadge:p=null,ffmpegCheckEl:l=null,ffmpegLabelEl:i=null,mpvBadge:f=null,mpvCheckEl:d=null,mpvLabelEl:g=null,onMpvChange:b=null,doneScanBadge:S=null,doneArtworkBadge:q=null,doneWaveformsBadge:U=null,scanCheckEl:R=null,artworkCheckEl:C=null,waveformsCheckEl:$=null,stepEl:Q=null,isSaveCachesEnabled:B=()=>!0,getDestination:X=()=>"portable",getFfmpegStatus:J=jt,startFfmpegInstall:te=zt,cancelFfmpegInstall:P=Ht,getPrecacheStatus:y=an,startPrecache:F=en,cancelPrecache:ee=tn,onFfmpegStatus:V=null,onFinished:m=null,pollMs:v=750,ffmpegPollMs:N=750,setTimer:W=(z,O)=>typeof window<"u"?window.setTimeout(z,O):setTimeout(z,O),clearTimer:K=z=>typeof window<"u"?window.clearTimeout(z):clearTimeout(z),isDisposed:T=()=>!1}={}){if(!e||!n)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let z=!1,O=!1,se=!1,ae=!1,j=!1,Y=0,ue=null,L=null,x=null,le=null,re=null;const pe=l||p?.querySelector?.("[data-precache-ffmpeg-check]")||null,fe=i||p?.querySelector?.("[data-precache-ffmpeg-label]")||null,Z=S||o?.querySelector?.("[data-precache-done-scan]")||null,oe=q||o?.querySelector?.("[data-precache-done-artwork]")||null,Pe=U||o?.querySelector?.("[data-precache-done-waveforms]")||null,we=R||Z?.querySelector?.("[data-precache-scan-check]")||null,Oe=C||oe?.querySelector?.("[data-precache-artwork-check]")||null,We=$||Pe?.querySelector?.("[data-precache-waveforms-check]")||null,De=e.textContent||"Prepare library";let u=null,w,D=!1;const M=()=>z||T();function Be(){o&&He(o,!1)}function Je(r){if(!r||typeof r!="object")return!1;const h=Number(r.art_total||0),_=Number(r.waveforms_total||0),A=Number(r.scan_folders_total||0),I=typeof r.message=="string"?r.message:"";return h===0&&_===0&&A===0&&/no saved local folders/i.test(I)}function Ge(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(Je(r))return{scan:!1,artwork:!1,waveforms:!1};const h=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(_=>typeof r[_]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(h==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(h==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(h==="done"){const _=Number(r.waveforms_total||0),A=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(A)||_>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function et(r,h){return h?"active":r?"ready":"pending"}function Se(r,h,_,A){if(!r)return;const I=et(_,A);r.dataset.state=I,He(r,!1),h&&He(h,I!=="ready")}function Ce(r){if(M())return;if(r&&typeof r=="object"){!ae&&typeof r.ffmpeg_ready=="boolean"&&!L&&(r.ffmpeg_ready?me({state:"ready"}):ce("missing"));const I=u;if(u=r,typeof r.mpv_ready=="boolean"){const ge=r.running&&r.phase==="mpv";r.mpv_ready?D||Le({state:"ready"},!1):w!=="ready"&&(ge?Le({state:"installing",progress:r.mpv_progress,cancel_requested:j},!1):I?.phase==="mpv"&&r.phase==="cancelled"?Le({state:"cancelled"},!1):r.mpv_error&&w!=="cancelled"?Le({state:"error"},!1):w||Le({state:"missing"},!1)),(I?.phase!==r.phase&&(ge||I?.phase==="mpv")||I?.mpv_ready===!1&&r.mpv_ready)&&b?.()}}const h=r&&typeof r=="object"?r:u,_=Ge(h),A=h&&typeof h=="object"&&h.phase||"";Se(Z,we,_.scan,A==="scanning"),Se(oe,Oe,_.artwork,A==="artwork"),Se(Pe,We,_.waveforms,A==="waveforms"),Be(),Ie(h)}function Ie(r){if(M()||!e)return;const h=Ge(r);!(r&&r.running)&&h.scan&&(!h.artwork||!h.waveforms||w&&w!=="ready")?e.textContent="Resume":e.textContent=De}function Le(r,h=!0){M()||!r||(h&&(D=!0),w=r.state,Te("MPV",f,d,g,w==="installing"&&r.cancel_requested?"cancelling":w,r.progress),Ie(u))}function ce(r,h){Te("FFmpeg",p,pe,fe,r,h)}function Te(r,h,_,A,I,ge=0){if(M()||!h)return;let H="pending",ne=r,Fe=!1;if(I==="ready")H="ready",ne=r,Fe=!0;else if(I==="installing"){const Ze=Math.round((Number(ge)||0)*100);H="active",ne=Ze>0?`Installing ${r} (${Ze}%)...`:`Installing ${r}...`}else I==="cancelling"?(H="active",ne="Cancelling "+r+" installation..."):I==="checking"?(H="active",ne=`Checking ${r}...`):I==="cancelled"?ne=r+" installation cancelled":I==="error"&&(H="error",ne=`${r} install failed`);h.dataset.state=H,He(h,!1),He(_,!Fe),A?A.textContent=ne:h.textContent=ne,Be()}function me(r){M()||!r||typeof r!="object"||(L=r.state,ce(r.state==="installing"&&r.cancel_requested?"cancelling":r.state||"missing",r.progress))}function de(){x!==null&&(K(x),x=null)}function ye(){if(le!==null&&(K(le),le=null),re){const r=re;re=null,r()}}function _e(r){return new Promise(h=>{re=h,le=W(()=>{le=null,re=null,h()},r)})}function E(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function qe(r,h){if(!t)return;t.hidden=!1;const _=Math.max(1,Number(h)||1),A=Math.max(0,Math.min(Number(r)||0,_));t.max=_,t.value=A,t.setAttribute("value",String(A))}function ze(){t&&(t.hidden=!0)}function Ne(){if(M()||O)return;const r=!!B();e.disabled=!r,r?n.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(n.textContent="",delete n.dataset.state):(n.textContent=Nt,delete n.dataset.state)}function be(r){M()||(r?(e.disabled=!0,s&&(s.hidden=!1,s.disabled=j)):(j=!1,e.disabled=!B(),s&&(s.hidden=!0,s.disabled=!1),ze()))}function Me(r){if(M()||!r)return;const h=!!r.running;O=h,Ce(r),n.textContent=Ut(w==="ready"?{...r,mpv_ready:!0}:r),r.phase==="error"?n.dataset.state="error":delete n.dataset.state,h?(be(!0),r.phase==="mpv"&&r.mpv_progress>0?qe(Math.round(r.mpv_progress*100),100):r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?qe(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?qe(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?qe(r.done,r.total):E():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?qe(r.done,r.total):E(),Ke()):(de(),be(!1),!B()&&r.phase==="idle"&&Ne(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&m?.(r))}function Ke(){de(),!M()&&(x=W(()=>{x=null,je()},v))}async function je(){if(M())return;const r=Y;try{const h=await y();if(M()||r!==Y)return;Me(h)}catch(h){if(M()||r!==Y)return;O=!1,de(),Ce(null),be(!1),n.textContent=h?.message||"Could not read library preparation status.",n.dataset.state="error"}}async function Ye(){if(M()||(Ne(),O))return;const r=++Y;try{const h=await y();if(M()||r!==Y||!h)return;h.running?Me(h):(Ce(h),n.textContent=Ut(w==="ready"?{...h,mpv_ready:!0}:h),h.phase==="error"?n.dataset.state="error":delete n.dataset.state,Ne())}catch{}}async function Ue(){if(O||M())return;if(!B()){e.disabled=!0,n.textContent=Nt,n.dataset.state="error";return}const r=++Y,h=()=>M()||r!==Y;O=!0,j=!1,ae=!1,de(),be(!0),E(),delete n.dataset.state,Ce(null),L!=="ready"&&ce("checking"),n.textContent="Checking FFmpeg...";try{se=!0;let _=await J();if(h())return;if(se=!1,_&&(me(_),V?.(_)),j){O=!1,be(!1),n.textContent="Library preparation cancelled.";return}if(_?.state!=="ready"){if(ae=!0,_?.state!=="installing"){if(n.textContent="Installing FFmpeg...",ce("installing",0),ue=te(X()).catch(I=>{if(I?.code==="INSTALL_ACTIVE")return J();throw I}),_=await ue,ue=null,h())return;_&&(me(_),V?.(_))}for(;!M()&&!j&&_?.state==="installing";){const I=Math.round((Number(_.progress)||0)*100);if(me(_),I>0?(qe(I,100),n.textContent=`Installing FFmpeg (${I}%)...`):(E(),n.textContent="Installing FFmpeg..."),await _e(N),M()||j)break;if(_=await J(),h())return;_&&(me(_),V?.(_))}if(h())return;if(ae=!1,j||_?.state==="cancelled"){O=!1,be(!1),n.textContent="Library preparation cancelled.";return}if(_?.state!=="ready"){O=!1,be(!1),me({state:"error"}),n.textContent=_?.error?.message||_?.actionable_reason||"FFmpeg installation failed.",n.dataset.state="error";return}}if(j){O=!1,be(!1),n.textContent="Library preparation cancelled.";return}E(),n.textContent="Preparing library...",ue=F();const A=await ue;if(ue=null,h())return;Me(A)}catch(_){if(h())return;ue=null,(se||ae)&&L!=="ready"&&me({state:"error"}),se=!1,ae=!1,O=!1,de(),Ce(null),be(!1),n.textContent=_?.message||"Library preparation could not start.",n.dataset.state="error"}}async function tt(){if(!O||M()||j)return;const r=++Y;j=!0,de(),ye(),s&&(s.disabled=!0),n.textContent="Cancelling...";try{if(se){se=!1,O=!1,ce(L||"pending"),be(!1),n.textContent="Library preparation cancelled.";return}const h=ae,_=ue?await ue:null,A=()=>M()||r!==Y;if(r!==Y)return;if(h){let H=_;if(H?.state!=="ready"||ve(H))try{H=await P()}catch(ne){if(ne?.code!=="NO_ACTIVE_INSTALL")throw ne;H=null}if(A())return;for((!H||ve(H)&&!H.cancel_requested)&&(H=await J());!A()&&H&&(me(H),V?.(H),!!ve(H));){if(await _e(N),A())return;H=await J()}if(!H&&!A())throw new Error("Could not read FFmpeg installation status.");if(A())return;O=!1,Ce(null),be(!1),n.textContent="Library preparation cancelled.";return}const I=await ee();if(A())return;I?.running?Ke():Me(I||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const ge=await Promise.allSettled([J(),b?.()]);!A()&&ge[0].status==="fulfilled"&&ge[0].value&&(me(ge[0].value),V?.(ge[0].value))}catch(h){if(M()||r!==Y)return;O=!1,Ce(null),be(!1),n.textContent=h?.message||"Could not cancel library preparation.",n.dataset.state="error"}finally{r===Y&&(ue=null,ae=!1)}}function lt(){z=!0,e.removeEventListener?.("click",at),s?.removeEventListener?.("click",Re),de(),ye()}He(Q,!0),Ce(null);function at(){Ue()}function Re(){tt()}return e.addEventListener("click",at),s?.addEventListener("click",Re),{start:Ue,cancel:tt,refresh:Ye,syncSaveCachesState:Ne,setFfmpegStatus:me,setMpvStatus:Le,destroy:lt}}function An(e,s){const t=(Number(e)||0)/1048576,n=(Number(s)||0)/1048576;return n>0?`${t.toFixed(1)} / ${n.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function In(e,s){function t(p){if(typeof p!="string")return null;const l=/^[vV]?(\d+(?:\.\d+){1,3})(?:[-+].*)?$/.exec(p.trim());return l?l[1].split(".").map(BigInt):null}const n=t(e),o=t(s);if(!n||!o)return!1;for(let p=0;p<Math.max(n.length,o.length);p++){const l=n[p]??0n,i=o[p]??0n;if(l!==i)return l>i}return!1}function Fn({button:e,status:s,link:t,installButton:n=null,cancelButton:o=null,progress:p=null,check:l,initialCheck:i=null,onCheckResult:f=null,onCheckError:d=null,subscribeCheck:g=null,getStatus:b=null,startDownload:S=null,cancelDownload:q=null,flushProfile:U=null,applyUpdate:R=null,pollMs:C=400,setTimer:$=(X,J)=>typeof window<"u"?window.setTimeout(X,J):setTimeout(X,J),clearTimer:Q=X=>typeof window<"u"?window.clearTimeout(X):clearTimeout(X),isDisposed:B=()=>!1}){if(!e||!s)return{run:async()=>{},refresh:async()=>{},hydrate:()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const X=e.textContent;let J=!1,te=!1,P=!1,y=!1,F=null,ee=null,V="",m="",v="",N=!1,W=!!(i&&typeof b=="function"),K=!1;const T=()=>J||B();function z(){ee!==null&&(Q(ee),ee=null)}function O(){p&&(p.hidden=!0)}function se(){p&&(p.hidden=!1,p.max=1,p.removeAttribute("value"))}function ae(u,w){if(!p)return;const D=Number(w)||0;if(D<=0){se();return}const M=Math.max(0,Math.min(Number(u)||0,D));p.hidden=!1,p.max=D,p.value=M,p.setAttribute("value",String(M))}function j(u){!n||!u||(n.textContent=`Update to v${u}`,n.hidden=K,n.disabled=W||K)}function Y(){s.textContent=`${v==="latest"?"The update":`v${v}`} is verified and ready. Your favorites and data folder stay untouched.`,s.dataset.state="ok",n&&(n.textContent=`Restart & install v${v}`,n.hidden=!1,n.disabled=!1)}function ue(){z(),!(T()||typeof b!="function")&&(ee=$(()=>{ee=null,le()},C))}const L=["checking","downloading","verifying","extracting"];function x(u){if(T()||!u||typeof u!="object")return;const w=String(u.phase||"idle");u.version&&(m=String(u.version));const D=m||V;if(v="",u.running&&w!=="applying"||L.includes(w)){P=!0,e.disabled=!0,n&&(n.hidden=!0),o&&(o.hidden=!1,o.disabled=!1),delete s.dataset.state,w==="downloading"?(s.textContent=`${D?`Downloading v${D}`:"Downloading update"} (${An(u.downloaded_bytes,u.total_bytes)})...`,Number(u.total_bytes)>0?ae(u.downloaded_bytes,u.total_bytes):se()):w==="verifying"?(s.textContent=D&&D!==V?`Verifying SHA-256 checksum for v${D}...`:"Verifying SHA-256 checksum...",se()):w==="extracting"?(s.textContent=D?`Extracting v${D}...`:"Extracting update...",se()):(s.textContent=u.message||"Checking release metadata...",se()),ue();return}if(P=!1,z(),O(),o&&(o.hidden=!0,o.disabled=!1),w==="ready"||u.ready&&!["applying","error","cancelled"].includes(w)){e.disabled=!1,m=D,v=D||"latest",Y();return}if(w==="applying"){y=!0,e.disabled=!0,n&&(n.disabled=!0),o&&(o.disabled=!0),delete s.dataset.state,s.textContent=D?`Restarting to install v${D}...`:"Restarting to install update...";return}if(w==="cancelled"){e.disabled=!1,delete s.dataset.state,s.textContent=u.message||"Update download cancelled.",N&&j(V||m);return}w==="error"&&(e.disabled=!1,s.textContent=u.error||u.message||"Automatic update failed.",s.dataset.state="error",N&&j(V||m))}async function le(){if(!(T()||typeof b!="function"))try{const u=await b();if(T())return;x(u)}catch(u){if(T())return;P=!1,z(),O(),e.disabled=!1,o&&(o.hidden=!0),s.textContent=u?.message||"Could not read update status.",s.dataset.state="error"}}async function re(){if(T()||K||typeof b!="function")return;K=!0,n&&(n.hidden=!0);let u;try{u=await b()}catch{}finally{K=!1,W=!1}T()||(u&&(u.running||u.ready||L.includes(u.phase)||["ready","applying","error","cancelled"].includes(u.phase))?x(u):!te&&!P&&!y&&(u&&(v="",m=""),v?Y():N&&j(V||m)))}async function pe(){if(T()||W||K||te||P||y||typeof S!="function")return;const u=V||m;v="",m="",P=!0,z(),e.disabled=!0,n&&(n.hidden=!0),o&&(o.hidden=!1,o.disabled=!1),se(),delete s.dataset.state,s.textContent=u?`Starting download for v${u}...`:"Starting update download...";try{const w=await S(u);if(T())return;x(w)}catch(w){if(T())return;P=!1,z(),O(),e.disabled=!1,o&&(o.hidden=!0),s.textContent=w?.message||"Could not start the update download.",s.dataset.state="error",N&&j(u)}}async function fe(){if(!(T()||!P||y||typeof q!="function")){z(),o&&(o.disabled=!0),s.textContent="Cancelling update...";try{const u=await q();if(T())return;x(u||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(u){if(T())return;P=!1,O(),e.disabled=!1,o&&(o.hidden=!0),s.textContent=u?.message||"Could not cancel the update download.",s.dataset.state="error"}}}async function Z(){if(T()||y||typeof R!="function")return;y=!0,z(),e.disabled=!0,n&&(n.disabled=!0),o&&(o.hidden=!0,o.disabled=!0),O(),delete s.dataset.state;const u=m||V;s.textContent=u?`Restarting to install v${u}...`:"Restarting to install update...";try{typeof U=="function"&&await Promise.resolve().then(()=>U()).catch(()=>{});const w=await R();if(T())return;v="",w&&x({...w,phase:"applying"})}catch(w){if(T())return;y=!1,e.disabled=!1,n&&(n.disabled=!1),s.textContent=w?.message||"Could not install the update.",s.dataset.state="error"}}function oe(){z(),F?.abort(),F=null}function Pe(){J=!0,We?.(),oe()}function we(u){t&&(t.hidden=!0);const w=u?.current_version||Zt,D=typeof u?.latest_version=="string"?u.latest_version.trim():"";if(V=u?.update_available?D:"",N=!!V&&u?.can_self_update===!0,v&&(!N||!In(D,v))){Y();return}if(v="",V){const M=`Update available: v${D} (you have v${w}).`;s.textContent=!N&&u.update_disabled_reason?`${M} ${u.update_disabled_reason}`:M,s.dataset.state="ok",t&&(t.href=typeof u.release_url=="string"&&u.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?u.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),n&&(N?j(D):n.hidden=!0)}else D?(s.textContent=`You are up to date (v${w}).`,s.dataset.state="ok",n&&(n.hidden=!0)):(n&&(n.hidden=!0),s.textContent=Mn,s.dataset.state="error")}function Oe(u){u&&!T()&&!te&&!P&&!y&&!v&&we(u)}i&&we(i);const We=g?.(u=>Oe(u?.result));async function De(){if(te||P||y||T())return;te=!0,F=new AbortController;const{signal:u}=F;e.disabled=!0,e.textContent="Checking...",v||(s.textContent="Checking GitHub for the latest release...",delete s.dataset.state,n&&(n.hidden=!0)),t&&(t.hidden=!0),o&&(o.hidden=!0),O();try{const w=await Ha({check:l,signal:u});if(T()||u.aborted)return;!P&&!y&&we(w),w?f?.(w):d?.()}catch(w){if(T()||u.aborted||w?.name==="AbortError")return;!P&&!y&&we(null),d?.()}finally{te=!1,F=null,T()||(!P&&!y&&(e.disabled=!1),e.textContent=X)}}return e.addEventListener("click",()=>{De()}),n?.addEventListener("click",()=>{v?Z():pe()}),o?.addEventListener("click",()=>{fe()}),{run:De,refresh:re,hydrate:Oe,download:pe,cancelDownload:fe,apply:Z,cancel:oe,destroy:Pe}}function Nn({button:e,status:s,confirmClear:t,clear:n,onDone:o,isDisposed:p=()=>!1}){const l=e.textContent;let i=!1;async function f(){if(!(i||!t())){i=!0,e.disabled=!0,e.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await n(),p()||o()}catch{if(p())return;s.textContent=qn,s.dataset.state="error",s.hidden=!1}finally{i=!1,p()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{f()}),{run:f}}var Un="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",Rn="The limit is from 2% to 80%.",Vn=5e3,On=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function Dn(e,s,{save:t=G,openAbout:n=Bn,setTimer:o=(l,i)=>setTimeout(l,i),clearTimer:p=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),i=e.querySelector('input[data-field="processorLimit"]'),f=e.querySelector("[data-processor-limit-hint]"),d=e.querySelector("[data-processor-limit-hints]"),g=e.querySelector("[data-processor-limit-note]");let b=null;const S=()=>{b!==null&&p(b),b=null,d?.classList?.remove("is-noting"),g&&(g.textContent="")},q=()=>{g&&(b!==null&&p(b),d?.classList?.add("is-noting"),g.textContent=Rn,b=o(()=>{b=null,S()},Vn))};if(!l||!i)return;let U={processorUse:Tt(s?.processorUse),processorLimit:Mt(s?.processorLimit)};const R=()=>{const C=rn(U);l.value=C.level,i.value=String(C.limit),i.disabled=!C.readsUse,f&&(f.textContent=On[C.level])};R(),l.addEventListener("change",()=>{U={processorUse:Tt(l.value),processorLimit:null},S(),t(U),R()}),i.addEventListener("change",()=>{const C=String(i.value??"").trim()===""?NaN:Number(i.value);Number.isFinite(C)&&(C<2||C>80)?q():S(),U={...U,processorLimit:Mt(i.value)},t({processorLimit:U.processorLimit}),R()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",C=>{C.preventDefault(),n(e)})}function Bn(e){ht("about",ke().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),zn())}function Rt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function zn(){const e=document.getElementById("about-processor-use");if(e){Rt(e);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const n=new MutationObserver(()=>{const p=document.getElementById("about-processor-use");p&&(o(),Rt(p))});function o(){n.disconnect(),clearTimeout(t)}n.observe(s,{childList:!0,subtree:!0}),t=setTimeout(o,3e3)}function ot(e){if(typeof e?.focus!="function"||e.isConnected===!1||e.disabled||e.closest?.("[hidden]"))return!1;const s=e.ownerDocument?.defaultView,t=typeof s?.getComputedStyle=="function"?s:globalThis;for(let n=e;n;n=n.parentElement){if(n.hidden)return!1;const o=t.getComputedStyle?.(n);if(o?.display==="none"||o?.visibility==="hidden")return!1;if(n===e.ownerDocument?.body)break}return!0}function jn(e){(ot(e)?e:document.getElementById("settings-btn"))?.focus()}function bt(e){e.querySelector("[data-settings-updates]")?.scrollIntoView?.({block:"center"});for(const s of["#setting-update-install",'[data-act="check-updates"]',"#setting-update-cancel","[data-update-link]","#setting-check-updates-startup",'[data-act="close"]']){const t=e.querySelector(s);if(ot(t))return t.focus({preventScroll:!0}),t}return null}function as(e={}){const s=document.getElementById("modal-host")||document.body,t=s.querySelector?.("[data-settings-modal]"),n=t||Tn();t||(s.appendChild(n),n._activate?.()),e.focusUpdates===!0?n._selectTab?n._selectTab("about",{remember:!1,focusUpdates:!0}):bt(n):e.tab?n._selectTab(e.tab,{focus:!0}):t?n.querySelector?.('[data-act="close"]')?.focus():n._selectTab(yt)}export{qn as CLEAR_CACHE_FAILED,xn as MPV_DESKTOP_NOTE,_n as MPV_LOCAL_VIDEO_HINT,Nt as PRECACHE_CACHE_DISABLED_NOTE,ts as PRECACHE_POLL_MS,On as PROCESSOR_LIMIT_HINTS,Vn as PROCESSOR_LIMIT_NOTE_MS,Rn as PROCESSOR_LIMIT_RANGE_TEXT,Un as PROCESSOR_USE_HINT,ft as SETTINGS_TABS,Mn as UPDATE_CHECK_FAILED,Nn as bindClearCache,Pn as bindComputerLockControls,$n as bindLibraryPrecache,En as bindMpvSection,Dn as bindProcessorUse,Xt as bindToolInstall,Fn as bindUpdateCheck,Ut as formatPrecacheStatus,Ln as mpvSettingsSectionHtml,Bn as openProcessorAbout,as as openSettings,es as resetSettingsTabForTests,jn as restoreSettingsFocus};
