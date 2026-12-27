import{$i as ta,Ai as aa,B as G,Cc as na,Dc as sa,Ec as ra,Fi as Vt,G as oa,Ga as ia,J as De,K as la,Ka as ca,Ki as da,La as pa,Oc as ua,Oi as fa,Ri as ha,Sc as ma,Sr as ba,Tc as ga,Wa as it,X as va,Xr as ya,_c as ka,b as wa,bc as Ct,br as Sa,d as Ot,dn as Ca,fn as _a,g as ke,ga as gt,k as xa,n as La,ni as Ea,o as Pa,on as Ta,p as qa,qa as Bt,r as Ma,ri as $a,s as Aa,sn as ht,t as Ia,ua as zt,un as Fa,vc as Na,wa as Ua,wc as Ra,wn as Da,xc as Va,xr as vt}from"./state-CsDzglqo.js";import{$n as _t,Ft as Oa,I as xt,It as Ba,Jn as za,Lt as ja,Nt as Ha,Pt as Wa,Qn as Ga,Xn as Lt,Xt as Ka,Yn as Ya,Zn as Xa,_ as Za,b as jt,d as Et,f as dt,g as Qa,h as Ht,i as Ja,m as Wt,p as Pt,sn as en,v as tn,x as yt,y as an}from"./index-CZJyH1EB.js";import{n as Tt}from"./sources-Dy0LVNWg.js";import{t as nn}from"./shader-packs-panel-CG79pHF-.js";import{r as Ee}from"./capture-client-BPw1htjK.js";import{t as sn}from"./item-model-CIm2N40l.js";import{Cn as rn,en as on,sn as ln}from"./visualizer-settings-Qh3tC7KL.js";import{b as qt,d as cn,n as Mt,u as dn,x as pn,y as $t}from"./tuner-background-BVFn9568.js";import{C as At,b as It,y as Ft}from"./stream-quality-BCS7UeAR.js";async function Gt(e,{ensurePlaylists:s=!1}={}){return s&&await gt(e),!ke().favorites.length&&!zt().length?{}:(da().loaded||await Vt({request:e}),ha())}async function un(e,s=Ee){const t=e.include_images!==!1&&await Gt(s,{ensurePlaylists:e.playlist_ids?.length!==0});return s("/api/v1/packs/export",{method:"POST",body:t&&Object.keys(t).length?{...e,picture_keys:t}:e})}function fn(e){const s=e.needs_url===!0,t=s?"":new URL(e.stream_url).pathname.toLowerCase(),n=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:s?"":sn(t,n?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...s&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function Nt(e){if(!e.ok)throw new Error(e.error);return e}function hn(e,s){const t=new Set(ke().favorites.map(c=>c.id)),n=[],o=[],p=[];for(const c of e.favorites){const g=c.destination_id;if(!g)throw new Error("The pack is missing a destination favorite ID.");t.has(g)||(n.push(fn({...c,id:g})),t.add(g)),o.push([g,c.categories]),p.push([g,e.favorite_names?.[c.id]||c.custom_name])}const l=Pa(n,{allOrNothing:!0});if(l.failed||l.leftOut||l.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");s.favorites=l.added,s.placeholders=n.filter(c=>c.needsUrl).length,s.favorites_skipped=e.favorites.length-l.added;const i=new Set(e.categories);for(const[,c]of o)for(const g of c)i.add(g);const f=Nt(en(i,o));s.categories=f.added,s.categories_skipped=f.skipped,s.names_skipped=Nt(Ka(p)).skipped}async function mn(e,s=Ee){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!qa())throw new Error("Your saved favorites must finish loading before importing a pack.");const[t,n]=await Promise.all([Ja(e),Gt(s)]),{names:o}=ta(),p=ke().favorites.filter(c=>!wa(c)).map(c=>({id:c.id,title:c.title,stream_url:c.stream_url||c.streamUrl,effective_main:pa(c).main,custom_name:o.get(c.id)||c.custom_name||""}));let l,i;const f=[];try{l=await s("/api/v1/packs/import",{method:"POST",body:{data:t,local_favorites:p,picture_keys:n,favorite_room:Math.max(0,Ia-p.length)}}),i={...l.summary,favorites:0,placeholders:0,categories:0},hn(l,i)}catch(c){f.push(c?.message||"Media pack import failed.")}finally{const[c,g]=await Promise.allSettled([gt(s,{refresh:!0}),Vt({request:s,afterCurrent:!0})]);c.status==="rejected"&&f.push("Could not refresh playlists."),g.status==="rejected"?f.push("Could not refresh station images."):g.value?.problem&&f.push("Could not refresh station images: "+g.value.problem),i&&ca()}if(f.length){const c=i?Yt({...l,summary:i}).replace(/\.?$/,". "):"";throw new Error(c+f.join(" "))}return{...l,placeholders:i.placeholders,summary:i}}var he=(e,s,t=s+"s")=>e+" "+(e===1?s:t);function Kt(e,s=!1){if(!e)return"";const t=[[e.playlists,"playlist"],[e.favorites,"favorite"],[e.categories,"category","categories"],[e.images,"image"]].filter(([n])=>n>0).map(n=>he(...n));return t.length?(s?" Added ":" Included ")+t.join(", ")+".":s?" No new items were added.":" No items were included."}function Yt({name:e,summary:s}){return'Imported "'+e+'".'+Kt(s,!0)}function bn(e,s){return s?"Private transfer only. Do not share this pack.":e.token_streams?'For a backup on your own devices, select "Include stream links with access tokens".':""}function gn(e,s,t){const{summary:n={},playlist_results:o=[]}=s,p=[];function l(b,S){const q=document.createElement("li");q.className="is-"+b,q.textContent=S,p.push(q)}const i=n.placeholders??s.placeholders??0,f=n.favorites-i;if(f>0&&l("ok",he(f,"favorite")+" ready to play"),i){const b=(s.placeholder_names||[]).slice(0,3),S=i-b.length,q=b.length?" - "+b.join(", ")+(S>0?" and "+S+" more":""):"";l("warn",he(i,"favorite needs a stream URL","favorites need stream URLs")+q)}const c=t?" added":" included";n.categories&&l("ok",he(n.categories,"category","categories")+c),n.images&&l("ok",he(n.images,"station image")+c),s.local_favorites&&l("skipped",he(s.local_favorites,"local file favorite")+" skipped (on this computer only)"),s.skipped_unsupported_favorites&&l("skipped",he(s.skipped_unsupported_favorites,"favorite")+" skipped (unsupported links)");const g=(s.skipped_images||0)+(s.withheld_images||0);g&&l("skipped",he(g,"image")+" skipped"),s.omitted_logos&&l("skipped",he(s.omitted_logos,"station logo")+" skipped"),n.categories_skipped&&l("skipped",he(n.categories_skipped,"category","categories")+" skipped (limit reached)"),n.names_skipped&&l("skipped",he(n.names_skipped,"favorite name")+" skipped (limit reached)"),n.favorites_skipped&&l("skipped",he(n.favorites_skipped,"favorite")+" skipped (already saved)"),o.length||(n.playlists&&l("ok",he(n.playlists,"playlist")+c),n.playlists_skipped&&l("skipped",he(n.playlists_skipped,"playlist")+" skipped (already saved)"));for(const{name:b,status:S,added:q,skipped:U,duplicate:R}of o){const C=b+" - ";S==="added"?l("ok",C+he(q,"channel")+c):S==="partial"?l("warn",C+q+c+", "+U+" skipped (private or unsupported links)"):R?l("skipped",C+"skipped (already saved)"):l("skipped",C+(U?he(U,"channel")+" skipped (private or unsupported links)":"skipped (no matching channels)"))}e.replaceChildren(...p),e.scrollTop=0}function vn(e,{list:s=gt,flush:t=it,create:n=un,importFile:o=mn,openFolder:p=yt}={}){const l=e.querySelector("[data-media-packs]"),i=l.querySelector("dialog"),f=i.querySelector("form"),c=l.querySelector('[role="status"]'),g=c.querySelector("[data-pack-title]"),b=c.querySelector("[data-pack-details]"),S=c.querySelector("[data-pack-checklist]"),q=c.querySelector("[data-pack-notice]"),U=l.querySelector("[data-pack-folder]"),R=l.querySelector('input[type="file"]'),C=l.querySelector("[data-pack-export]"),$=l.querySelector("[data-pack-import]"),Z=f.querySelector(".pack-dialog-error"),B=f.querySelector(".pack-dialog-fields"),Q=f.querySelector("[data-pack-progress]"),J=Q.querySelector("[data-pack-elapsed]"),te=f.querySelector('[type="submit"]'),E=i.querySelector("[data-pack-cancel]");let y=!1,F=!1,ee=!1,D=null,m,v;function N(){if(F)return!1;for(const L of[e,l,i]){if(L.isConnected===!1||L.closest?.("[hidden]"))return!1;for(let x=L;x;x=x.parentElement)if(x.hidden)return!1}return!0}function W(){D!==null&&clearInterval(D),D=null,Q.hidden=!0,J.textContent=""}function K(){delete c.dataset.state,g.textContent=b.textContent=q.textContent="",S.replaceChildren()}function T(){c.dataset.state==="busy"&&K()}function z(){i.isConnected&&l.isConnected||(W(),T(),i.open&&i.close())}function V(){const L=performance.now();Q.hidden=!1,J.textContent="(0s)",D=setInterval(()=>{if(!i.isConnected||!l.isConnected)return z();if(!i.open)return W();J.textContent="("+Math.floor((performance.now()-L)/1e3)+"s)"},1e3),typeof MutationObserver=="function"&&i.ownerDocument&&(m=new MutationObserver(z),m.observe(i.ownerDocument,{childList:!0,subtree:!0})),Q.focus({preventScroll:!0})}function ne(){ee=!1,W(),m?.disconnect(),m=void 0}function ae(L,x,ie="",se="",de,fe=!1){F||!l.isConnected||(c.dataset.state=L,g.textContent=x,b.textContent=ie,q.textContent=se,de?gn(S,de,fe):S.replaceChildren(),!i.open&&(L==="success"||L==="error")&&c.scrollIntoView?.({block:"nearest"}))}function j(){v?.removeAttribute("aria-invalid"),v?.removeAttribute("aria-describedby"),v=void 0,Z.textContent=""}function Y(L,x){if(!F){if(!i.open||!i.isConnected)return ae("error","Media Pack error",L);j(),Z.textContent=L,x?(v=x,x.setAttribute("aria-invalid","true"),x.setAttribute("aria-describedby",Z.id),x.focus()):Z.scrollIntoView?.({block:"nearest"})}}async function ue(L){if(y||F)return;y=!0;const x=C.disabled,ie=$.disabled;C.disabled=$.disabled=!0,U.hidden=!0,K(),j();try{await L()}catch(se){Y(se?.message||"Media pack operation failed.")}finally{C.disabled=x,$.disabled=ie,y=!1,T(),!F&&l.isConnected&&l.ownerDocument?.activeElement===c&&(U.hidden?C:U).focus({preventScroll:!0})}}return C.addEventListener("click",()=>!i.open&&ue(async()=>{ae("busy","Loading playlists...");const L=await s();if(!N())return;const x=f.querySelector("[data-pack-playlists]"),ie=new Map([...x.querySelectorAll("input")].map(de=>[de.value,de])),se=[];x.parentElement.hidden=!L.length;for(const de of L){const fe=document.createElement("label"),X=document.createElement("input");X.type="checkbox",X.name="playlist",X.value=de.id;const re=ie.get(de.id);X.checked=re?.checked??!0,X.disabled=re?.disabled??!1,fe.append(X,document.createTextNode(de.name)),se.push(fe)}x.replaceChildren(...se),f.elements.packName.value.trim()||(f.elements.packName.value=L.length===1&&L[0].name?.trim()||"My Media Pack"),T(),N()&&(i.showModal(),f.elements.packName.focus())})),i.addEventListener("close",()=>{i.open||F||!l.isConnected||!i.isConnected||(W(),j(),ee?(ae("busy","Exporting media pack..."),c.focus({preventScroll:!0})):y||(U.hidden?C:U).focus({preventScroll:!0}))}),i.addEventListener("cancel",L=>{te.disabled&&L.preventDefault()}),E.addEventListener("click",()=>{E.disabled||i.close()}),f.addEventListener("input",({target:L})=>{v&&L.name===v.name&&j()}),f.addEventListener("submit",L=>{if(L.preventDefault(),y||F||te.disabled||!i.open)return;const x=new FormData(f),ie=String(x.get("packName")||"").trim();if(!ie)return Y("Enter a pack name.",f.elements.packName);const se=x.getAll("type");if(!se.length)return Y("Choose at least one media type.",f.querySelector('[name="type"]'));ue(async()=>{const de=Array.from(f.elements).filter(X=>!X.disabled),fe=x.has("include_tokens");try{B.setAttribute("aria-busy","true");for(const Pe of de)Pe.disabled=!0;ee=!0,V();const X=await t();if(!X?.saved)throw new Error(X?.error?.message||"Could not save your latest profile before exporting.");const re=await n({name:ie,description:x.get("description"),media_types:se,include_tokens:fe,playlist_ids:x.getAll("playlist"),include_favorites:x.has("favorites"),include_images:x.has("images")});if(!re?.filename||!re.path)throw new Error("The app did not confirm where the pack was saved.");if(F||!l.isConnected)return;ee=!1,i.open&&i.isConnected&&i.close(),U.hidden=!1,ae("success","Media Pack exported","Saved "+re.filename+" in Downloads."+Kt(re.summary),bn(re,fe),re)}finally{ne();for(const X of de)X.disabled=!1;B.removeAttribute("aria-busy"),!F&&i.open&&i.isConnected&&te.focus({preventScroll:!0})}})}),$.addEventListener("click",()=>R.click()),R.addEventListener("change",()=>{const L=R.files[0];R.value="",L&&!i.open&&ue(async()=>{ae("busy","Importing media pack...");const x=await o(L);ae("success","Media Pack imported",Yt(x),"",x,!0)})}),U.addEventListener("click",async()=>{try{await p()}catch(L){!y&&!i.open&&!U.hidden&&Y(L?.message||"Could not open the downloads folder.")}}),()=>{F=!0,ne(),T(),j(),i.open&&i.close()}}var yn="/api/v1/backup/create",kn="Back up my data",wn="Creating backup…",Sn="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",Cn="Backup failed: the backup could not be created.";function Xt(e={}){return Ee(yn,{...e,method:"POST",body:{}})}function pt(e){const s=Number(e);return Number.isInteger(s)&&s>0?s:0}function ut(e,s,t){return`${e} ${e===1?s:t}`}function _n(e){const s=typeof e?.name=="string"&&e.name?e.name:"backup file",t=e?.summary||{};let n=`Backup saved: ${s} (${ut(pt(t.favorites),"favorite","favorites")}, ${ut(pt(t.playlists),"playlist","playlists")})`;const o=pt(t.favorites_skipped);return o&&(n+=`. ${ut(o,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${o===1?"it":"them"} out`),n}var mt=class extends Error{constructor(e){super(Sn),this.name="BackupFlushError",this.cause=e}};async function xn({flush:e=it,create:s=Xt,suspend:t=Bt}={}){const n=t();try{let o;try{o=await e()}catch(p){throw new mt(p)}if(o?.saved!==!0)throw new mt(null);return await s()}finally{n()}}function Ln(e){if(e instanceof mt)return e.message;const s=typeof e?.message=="string"?e.message.trim():"";return s?`Backup failed: ${s}`:Cn}function En({button:e,status:s,openButton:t,flush:n=it,create:o=Xt,openFolder:p=yt,isDisposed:l=()=>!1}){let i=!1;t.hidden=!0;function f(b,S){s.textContent=b,s.dataset.state=S}async function c(){if(!i){i=!0,e.disabled=!0,e.textContent=wn,t.hidden=!0,f("","checking");try{const b=await xn({flush:n,create:o});if(l())return;f(_n(b),"ready"),t.hidden=!1}catch(b){if(l())return;f(Ln(b),"error")}finally{i=!1,l()||(e.disabled=!1,e.textContent=kn)}}}async function g(){t.disabled=!0;try{await p()}catch(b){if(l())return;f(`The folder could not be opened: ${typeof b?.message=="string"&&b.message.trim()?b.message.trim():"it is not available."}`,"error")}finally{l()||(t.disabled=!1)}}return e.addEventListener("click",()=>{c()}),t.addEventListener("click",()=>{g()}),{backUp:c,open:g}}var Pn={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."},Zt="0.2.106",Tn="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",qn="Embedded MPV activates in the Windows desktop app.";function Mn(){return`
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
            <span class="description" data-mpv-note hidden>${qn}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${Tn}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function ve(e){return e?.installing===!0||e?.state==="installing"}function Qt(e,s,t,n){e&&(e.hidden=!t,e.setAttribute("aria-valuenow",String(n))),s&&(s.style.width=n+"%")}function Jt(e,s,t,n,o,p){const l=()=>ve(n())||["ready","checking"].includes(n()?.state);s.addEventListener("click",()=>{!s.disabled&&!l()&&o()},p);function i(f=!1){s.textContent=n()?.state==="ready"?e+" installed":"Install "+e,s.disabled=f||l(),t&&(t.disabled=s.disabled)}return i(!0),i}function $n(e,{isDisposed:s=()=>!1,onStatus:t}={}){const n=new AbortController,o=()=>n.signal.aborted||s(),p=e.querySelector("[data-mpv-summary]"),l=e.querySelector("[data-mpv-state]"),i=e.querySelector("[data-mpv-detail]"),f=e.querySelector("[data-mpv-progress]"),c=e.querySelector("[data-mpv-progress-bar]"),g=e.querySelector("[data-mpv-destination]"),b=e.querySelector('[data-act="mpv-install"]'),S=e.querySelector('[data-act="mpv-cancel"]'),q=e.querySelector('[data-act="mpv-remove"]'),U=e.querySelector("[data-mpv-note]"),R=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!l||!b||!R)return{destroy(){}};let C=0,$=null,Z=0,B=!1;function Q(m){return Math.max(0,Math.min(100,Math.round((Number(m?.progress)||0)*100)))}function J(m){if(o())return;$=m,t?.(m);const v=ve(m),N=m?.cancel_requested===!0,W=m?.state==="error";let K="MPV not installed",T="missing";if(m?.state==="ready"?(K=m.version?`MPV installed (${m.version})`:"MPV installed",T="ready"):v?(K=N?"Cancelling MPV installation...":`Installing MPV (${Q(m)}%)...`,T="installing"):m?.state==="cancelled"?(K="MPV installation cancelled",T="cancelled"):W&&(K=m.error?.message||m.actionable_reason||"MPV could not be installed.",T="error"),l.textContent!==K&&(l.textContent=K),l.dataset.state=T,p){const z=N?"Cancelling MPV installation...":v?"Downloading the official Windows x86_64 build.":m?.state==="ready"?"MPV is ready for local video.":K;p.textContent!==z&&(p.textContent=z)}i&&(i.textContent=[m?.version,m?.mpv_path].filter(Boolean).join(" | ")),Qt(f,c,v,Q(m)),te(),U&&(U.hidden=m?.embedded_supported!==!1),v&&!B&&F()}function te(){const m=ve($);D(B),S&&(S.hidden=!m,S.disabled=B||$?.cancel_requested===!0),q&&(q.disabled=B||m||$?.managed!==!0||$?.state!=="ready"),g&&$?.state==="ready"&&$.managed&&["portable","user"].includes($.source)&&(g.value=$.source)}function E(m){if(o())return;te(),ve($)&&!B&&F();const v=m?.message||"MPV status could not be checked.";p&&(p.textContent=v),$?.state!=="ready"&&(l.textContent=v,l.dataset.state="error")}async function y(m=!1){if(B&&!m)return;const v=++Z;clearTimeout(C),C=0;try{const N=await Oa();!o()&&v===Z&&J(N)}catch(N){const W=Wa();!o()&&v===Z&&(!$&&W&&!m?J(W):E(N))}}function F(){clearTimeout(C),o()||(C=setTimeout(y,750))}async function ee(m){if(!(B||o())){B=!0,++Z,clearTimeout(C),te();try{const v=await m();v&&J({embedded_supported:$?.embedded_supported,...v}),await y(!0)}catch(v){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(v?.code)?await y(!0):E(v)}finally{B=!1,o()||(te(),ve($)&&F())}}}R.checked=ke().settings.useMpvForLocalVideo!==!1,R.addEventListener("change",()=>G({useMpvForLocalVideo:R.checked}),{signal:n.signal});const D=Jt("MPV",b,g,()=>$,()=>{const m=g?.value==="user"?"user":"portable";ee(()=>Ba(m))},{signal:n.signal});return S?.addEventListener("click",()=>{ve($)&&!S.disabled&&ee(()=>Ha())},{signal:n.signal}),q?.addEventListener("click",()=>{q.disabled||$?.managed!==!0||$.state!=="ready"||ee(async()=>{const m=await ja($.source);return Ot("mpv-removed"),m})},{signal:n.signal}),y(),{refresh:y,destroy(){n.abort(),clearTimeout(C),C=0}}}function An(e){let s=!1;const t=e.querySelector("[data-computer-lock-status]"),n=e.querySelector('[data-act="computer-lock-set"]'),o=e.querySelector('[data-act="computer-lock-now"]'),p=e.querySelector('[data-act="computer-lock-unlock"]'),l=e.querySelector('[data-act="computer-lock-change"]'),i=e.querySelector('[data-act="computer-lock-remove"]'),f=e.querySelector("[data-computer-lock-form]"),c=f?.querySelector('[data-role="lock-current"]'),g=f?.querySelector('[data-role="lock-next"]'),b=f?.querySelector('[data-role="lock-confirm"]'),S=f?.querySelector('[data-role="lock-feedback"]'),q=f?.querySelector('[data-role="lock-save"]'),U=f?.querySelector('[data-act="computer-lock-cancel"]');let R="",C=0;const $={set:"Save lock",change:"Update lock",remove:"Remove lock",unlock:"Unlock"};function Z(){C++,q&&(q.disabled=!1),R="",f&&(f.hidden=!0,c&&(c.value=""),g&&(g.value=""),b&&(b.value=""),S&&(S.textContent=""))}function B(E){if(!f||q?.disabled)return;C++,R=E,f.hidden=!1,c&&(c.value="",c.hidden=E==="set");const y=E==="set"||E==="change";g&&(g.value="",g.hidden=!y),b&&(b.value="",b.hidden=!y),q&&(q.textContent=$[E]),S&&(S.textContent=""),(E==="set"?g:c)?.focus?.()}function Q(E=ke().settings){if(!t)return;const y=ma(E),F=na(E);t.textContent=y?F?"Enabled (Locked). Unlock here or in the Computer tab.":"Enabled (Unlocked for this session).":"Off. Require a PIN or password to open or play files in the Computer tab.",n&&(n.hidden=y),o&&(o.hidden=!y||F),p&&(p.hidden=!y||!F),l&&(l.hidden=!y),i&&(i.hidden=!y)}n?.addEventListener("click",()=>B("set")),p?.addEventListener("click",()=>B("unlock")),l?.addEventListener("click",()=>B("change")),i?.addEventListener("click",()=>B("remove")),U?.addEventListener("click",Z),o?.addEventListener("click",()=>{Z(),Ra()}),f?.addEventListener("submit",async E=>{if(E.preventDefault(),s||!R||!q||q.disabled)return;q.disabled=!0;const y=R,F=C,ee=ke().settings.computerMediaLock,D=ee?.hash,m=()=>s||F!==C||D!==ke().settings.computerMediaLock?.hash;if(y==="set"&&D){Z();return}S&&(S.textContent="");try{if(y!=="set"){const N=c?.value||"",W=y==="unlock"?await ra(N,()=>ke().settings,{shouldCommit:()=>!s&&R==="unlock"&&F===C}):await ua(N,ee);if(m())return;if(!W){S&&(S.textContent=y==="unlock"?"Incorrect PIN or password.":"Current PIN or password is incorrect."),c?.focus?.();return}if(y==="unlock"){Z();return}}let v=null;if(y!=="remove"){const N=g?.value||"",W=sa(N);if(W){S&&(S.textContent=W),g?.focus?.();return}if(N!==(b?.value||"")){S&&(S.textContent="Entries do not match."),b?.focus?.();return}if(v=await Va(N),m())return}ga(v,{silent:!0}),G({computerMediaLock:v}),Ot(Ct,{locked:!1}),Z()}catch(v){!m()&&S&&(S.textContent=v?.message||"Could not save PIN or password.")}finally{!s&&F===C&&(q.disabled=!1)}}),Q();const J=De(Ct,({locked:E}={})=>{E&&R&&Z(),Q()}),te=De("settings-change",E=>Q(E));return()=>{s=!0,C++,J(),te()}}var ft=[{id:"appearance",label:"Appearance",sections:["appearance"]},{id:"playback",label:"Playback",sections:["playback","processor"]},{id:"content",label:"Content",sections:["content","sources"]},{id:"tools",label:"Tools",sections:["mpv","ffmpeg","capture","server"]},{id:"storage",label:"Storage",sections:["data","storage"]},{id:"about",label:"About",sections:["about"]}],kt="appearance";function is(){kt="appearance"}function In(){const e=ke(),s=document.activeElement,t=document.createElement("div");t.className="modal-backdrop",t.dataset.settingsModal="true";const n={appearance:`
        <section>
          <h3>Appearance</h3>
          <div class="row">
            <div>
              <label for="settings-theme">Theme</label>
              <span class="description">Updates immediately. System follows Windows dark/light mode.</span>
            </div>
            <select id="settings-theme" data-field="theme">
              ${Da.map(({id:a,label:d})=>`<option value="${a}">${d}</option>`).join("")}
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
              ${La.map(a=>`<option value="${a}">${Ma[a]}</option>`).join("")}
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
              ${Fa.map(a=>`<option value="${a}">${Ca[a]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${Mt.label}</label>
              <span class="description">${Mt.description}</span>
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
            ${Object.entries(Ta).map(([a,d])=>`
              <div class="row">
                <label for="settings-tab-${a}">${d}</label>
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
              ${Object.entries(ya).map(([a,d])=>`<option value="${a}">${d}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(a,d)=>{const k=-12+d;return`<option value="${k}">${k>0?"+":""}${k} dB</option>`}).join("")}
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
                  ${Ft.map(a=>`<li><strong>${It[a]}</strong>: ${Pn[a]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${Ft.map(a=>`<option value="${a}">${It[a]}</option>`).join("")}
            </select>
          </div>
        </section>`,processor:`
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${jn}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${cn.map(a=>`<option value="${a}">${dn[a]}</option>`).join("")}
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
              Managed install: <strong>${Pt}</strong> from
              <a href="https://github.com/${dt}" target="_blank" rel="noreferrer">${dt}</a>
              (${Et}). This GPL build is downloaded only after confirmation, verified against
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
        ${Mn()}`,sources:`
        <section>
          <h3>Sources</h3>
          ${Tt.map(a=>`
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
              <span id="settings-station-images-note" class="description">${fa}</span>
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
              <span class="description">Clears Recently Played history, catalog snapshots, cached thumbnails, and browser disk cache. Keeps favorites, playlists, settings, and saved logins.</span>
              <span class="description backup-status" data-cache-status role="status" aria-live="polite">Checking cache size...</span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="purge-cache">Purge cache</button>
            </div>
          </div>
          <div class="row">
            <div>
              <label>Reset saved profile &amp; favorites</label>
              <span class="description">Removes favorites, stream address edits, preferences, equalizer and picture settings, Recently Played history, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools are kept.</span>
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
              ${Tt.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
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
        ${ft.map(({id:a,label:d},k)=>`
          <button id="settings-tab-btn-${a}" class="settings-tab" type="button" role="tab" data-settings-tab="${a}"
            aria-selected="${k===0}" aria-controls="settings-panel-${a}" tabindex="${k===0?0:-1}">${d}${a==="about"?'<span class="settings-tab-dot" data-settings-update-dot aria-hidden="true" hidden></span>':""}</button>`).join("")}
      </div>
      <div class="modal-body">
        ${ft.map(({id:a,sections:d},k)=>`
          <div class="settings-panel" id="settings-panel-${a}" role="tabpanel" tabindex="0" data-settings-panel="${a}"
            aria-labelledby="settings-tab-btn-${a}"${k===0?"":" hidden"}>
            ${d.map(oe=>n[oe]).join("")}
          </div>`).join("")}
      </div>
    </div>
  `;const o=t.querySelector(".modal-body"),p=[...t.querySelectorAll("[data-settings-tab]")],l=t.querySelectorAll("[data-settings-panel]");let i=!0,f=!1,c=null;function g(a){f&&a.target!==c&&(f=!1)}document.addEventListener("focusin",g,!0),document.addEventListener("pointerdown",g,!0),document.addEventListener("click",g,!0);function b(a,{focus:d=!1,remember:k=!0,focusUpdates:oe=!1}={}){const $e=ft.some(xe=>xe.id===a)?a:"appearance";f=!1;const rt=p.find(xe=>xe.dataset.settingsTab===$e);for(const xe of p)xe.setAttribute("aria-selected",String(xe===rt)),xe.setAttribute("tabindex",xe===rt?"0":"-1");for(const xe of l)xe.hidden=xe.dataset.settingsPanel!==$e;o.scrollTop=0,k&&(kt=$e),d&&rt.focus(),rt.scrollIntoView?.({block:"nearest",inline:"nearest"}),oe&&$e==="about"&&(c=bt(t),f=i&&c===h)}t._selectTab=b;for(const a of p)a.addEventListener("click",()=>b(a.dataset.settingsTab));t.querySelector(".settings-tablist").addEventListener("keydown",a=>{const d=p.indexOf(a.target);if(d<0)return;const k=p.length;let oe;switch(a.key){case"ArrowRight":oe=(d+1)%k;break;case"ArrowLeft":oe=(d+k-1)%k;break;case"Home":oe=0;break;case"End":oe=k-1;break;default:return}a.preventDefault(),b(p[oe].dataset.settingsTab,{focus:!0})});const S=t.querySelector("[data-settings-update-dot]");function q(a){S.hidden=!Xa(a),S.parentElement.setAttribute("aria-label",S.hidden?"About":"About, update available")}q(Lt());const U=_t(q),R=t.querySelector('select[data-field="theme"]');R.value=e.settings.theme,R.addEventListener("change",()=>G({theme:R.value}));const C=t.querySelector('select[data-field="defaultMode"]');C.value=e.settings.defaultMode,C.addEventListener("change",()=>G({defaultMode:C.value}));const $=t.querySelector('select[data-field="libraryCardSize"]');$.value=xa(e.settings.libraryCardSize),$.addEventListener("change",()=>G({libraryCardSize:$.value}));const Z=t.querySelector('input[data-field="hideFavoriteMoveButtons"]');Z.checked=e.settings.hideFavoriteMoveButtons===!0,Z.addEventListener("change",()=>G({hideFavoriteMoveButtons:Z.checked}));const B=t.querySelector('select[data-field="tunerCardSize"]');B.value=_a(e.settings.tunerCardSize),B.addEventListener("change",()=>G({tunerCardSize:B.value}));const Q=t.querySelectorAll("input[data-show-tab]"),J=t.querySelector('[data-act="processor-about"]');function te(a){for(const d of Q)d.checked=ht(d.dataset.showTab,a);J.hidden=!ht("about",a)}te(e.settings);for(const a of Q)a.disabled||a.addEventListener("change",()=>G({tabsShown:{...ke().settings.tabsShown,[a.dataset.showTab]:a.checked}}));const E=De("settings-change",te),y=t.querySelector('input[data-field="tunerVisualizerBackground"]');let F=null;y&&(y.checked=e.settings.tunerVisualizerBackground===!0,y.addEventListener("change",()=>G({tunerVisualizerBackground:y.checked})),F=De("settings-change",a=>{y.checked=a.tunerVisualizerBackground===!0}));const ee=t.querySelector('input[data-field="soundMeter"]');ee.checked=e.settings.soundMeter!==!1,ee.addEventListener("change",()=>G({soundMeter:ee.checked}));const D=t.querySelector('select[data-field="bestStreamMode"]');D.value=At(e.settings),D.addEventListener("change",()=>G({bestStreamMode:At({bestStreamMode:D.value})}));const m=t.querySelector('[data-field="browserVideoFullscreen"]');m?.addEventListener("change",()=>G({browserVideoFullscreen:m.value}));const v=t.querySelector('input[data-field="showSkipButtons"]');v?.addEventListener("change",()=>G({showSkipButtons:v.checked}));const N=t.querySelector('input[data-field="showVideoFlipButton"]');N?.addEventListener("change",()=>G({showVideoFlipButton:N.checked}));const W=t.querySelector('input[data-field="keepMonitorAwake"]');W?.addEventListener("change",()=>G({keepMonitorAwake:W.checked}));const K=t.querySelector('input[data-field="sleepTimerTurnOffMonitor"]');K?.addEventListener("change",()=>G({sleepTimerTurnOffMonitor:K.checked}));const T=t.querySelector('[data-field="volumeLevelling"]'),z=t.querySelector('[data-field="levellingPreamp"]'),V=t.querySelector("[data-levelling-preamp]"),ne=t.querySelector("#night-mode"),ae=t.querySelector("#night-schedule"),j=t.querySelector("#night-start"),Y=t.querySelector("#night-end");ne.addEventListener("change",()=>G(Na(ke().settings,ne.checked))),ae.addEventListener("change",()=>G({loudnessScheduleEnabled:ae.checked,loudnessOverrideUntil:0}));for(const[a,d]of[[j,"loudnessScheduleStart"],[Y,"loudnessScheduleEnd"]])a.addEventListener("change",()=>G({[d]:a.value,loudnessOverrideUntil:0}));const ue=De("loudness-change",a=>{ne.checked=a});function L(a){m&&(m.value=a.browserVideoFullscreen),W&&(W.checked=a.keepMonitorAwake!==!1),v&&(v.checked=a.showSkipButtons!==!1),N&&(N.checked=a.showVideoFlipButton!==!1),K&&(K.checked=a.sleepTimerTurnOffMonitor===!0),ne.checked=ka(a).enabled,ae.checked=a.loudnessScheduleEnabled,j.value=a.loudnessScheduleStart,Y.value=a.loudnessScheduleEnd,j.disabled=Y.disabled=!ae.checked,T.value=Ea(a),z.value=String($a(a)),V.hidden=T.value==="off"}L(e.settings);const x=De("settings-change",L);T.addEventListener("change",()=>G({volumeLevelling:T.value})),z.addEventListener("change",()=>G({levellingPreamp:Number(z.value)})),Kn(t,e.settings);const ie=t.querySelector('input[data-field="showTechnicalDetails"]');ie.checked=e.settings.showTechnicalDetails===!0,ie.addEventListener("change",()=>G({showTechnicalDetails:ie.checked}));const se=t.querySelector('input[data-field="showExplicitContent"]');se.checked=e.settings.showExplicitContent===!0,se.addEventListener("change",()=>oa(se.checked));const de=An(t),fe=t.querySelector('input[data-field="recordingEnabled"]');fe.checked=e.settings.recordingEnabled!==!1;const X=t.querySelector('select[data-field="recordingQuality"]');X.value=e.settings.recordingQuality,X.disabled=!fe.checked,fe.addEventListener("change",()=>{X.disabled=!fe.checked,G({recordingEnabled:fe.checked})}),X.addEventListener("change",()=>G({recordingQuality:X.value}));for(const a of t.querySelectorAll("input[data-source]"))a.checked=e.settings.enabledSources[a.dataset.source]!==!1,a.addEventListener("change",()=>la(a.dataset.source,a.checked));const re=t.querySelector("[data-ffmpeg-destination]"),Pe=t.querySelector("[data-ffmpeg-summary]"),we=t.querySelector("[data-ffmpeg-state]"),Ve=t.querySelector("[data-ffmpeg-detail]"),We=t.querySelector("[data-ffmpeg-progress]"),Oe=t.querySelector("[data-ffmpeg-progress-bar]"),u=t.querySelector('[data-act="ffmpeg-install"]'),w=t.querySelector('[data-act="ffmpeg-repair"]'),O=t.querySelector('[data-act="ffmpeg-cancel"]'),M=t.querySelector('[data-act="ffmpeg-remove"]'),Be=t.querySelector("[data-ffmpeg-destination-note]"),Je=t.querySelector("[data-runtime-portable]"),Ge=t.querySelector("[data-runtime-downloads]"),et=t.querySelector("[data-runtime-tools]"),Se=t.querySelector("[data-runtime-writable]"),Ce=t.querySelector('[data-act="open-downloads"]'),Ae=t.querySelector("#settings-server-port"),Le=t.querySelector('[data-act="save-server-port"]'),le=t.querySelector("[data-server-port-status]");let Te=0,me=0,ce=null,ye=!1,_e=null,P=!1;const qe=$n(t,{isDisposed:()=>P,onStatus:a=>_e?.setMpvStatus(a)});function ze(){return re.value}function Ne(a){const d=ze()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${a} ${Pt} from ${dt}?

Download size: ${Et}.
Destination: ${d}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function be(a){if(P)return;window.clearTimeout(Te),ce=a;const d=ve(a),k=a.cancel_requested===!0,oe=k&&a.state!=="ready"?"Cancelling":a.state.charAt(0).toUpperCase()+a.state.slice(1);we.textContent!==oe&&(we.textContent=oe),we.dataset.state=a.state,Pe.textContent=k?"Cancelling FFmpeg installation...":d&&a.state==="ready"?"Downloading a managed FFmpeg replacement.":a.state==="ready"?`${a.source} toolchain is ready for recording.`:a.error?.message||a.actionable_reason||"A capable FFmpeg toolchain is not available.",Ve.textContent=[a.version,a.ffmpeg_path].filter(Boolean).join(" | "),Qt(We,Oe,d,Math.round((a.progress||0)*100)),Me(),_e?.setFfmpegStatus(a),d&&!ye&&Ye()}function Me(){const a=ce,d=ve(a);tt(ye),w.hidden=d||!["error","cancelled"].includes(a?.state),w.disabled=ye||w.hidden,O.hidden=!d,O.disabled=ye||a?.cancel_requested===!0,M.hidden=a?.state!=="ready"||!a.managed||!["portable","LocalAppData"].includes(a.source),M.disabled=ye||d||M.hidden,M.hidden||(re.value=a.source)}function Ke(a){P||(Me(),ve(ce)&&!ye&&Ye(),ce?.state!=="ready"&&(we.textContent="Unavailable",we.dataset.state="error"),Pe.textContent=a?.message||"FFmpeg status could not be checked.")}async function je(a=!1){if(ye&&!a)return;const d=++me;window.clearTimeout(Te);try{const k=await Ht();!P&&d===me&&be(k)}catch(k){!P&&d===me&&Ke(k)}}function Ye(){window.clearTimeout(Te),P||(Te=window.setTimeout(je,750))}async function Ue(a){if(!(ye||P)){ye=!0,++me,window.clearTimeout(Te),Me();try{const d=await a();P||be(d)}catch(d){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(d?.code)?await je(!0):P||Ke(d)}finally{ye=!1,P||(Me(),ve(ce)&&Ye())}}}const tt=Jt("FFmpeg",u,re,()=>ce,()=>{confirm(Ne("Install"))&&Ue(()=>jt(ze()))});w.addEventListener("click",()=>{w.disabled||w.hidden||confirm(Ne("Repair"))&&Ue(()=>tn(ze()))}),O.addEventListener("click",()=>{ve(ce)&&!O.disabled&&Ue(()=>Wt())}),M.addEventListener("click",()=>{const a=ce?.source;!M.disabled&&!M.hidden&&confirm(`Remove only the managed FFmpeg copy from ${a}?`)&&(re.value=a,Ue(()=>Za(a)))}),Le.addEventListener("click",async()=>{const a=Number(Ae.value);if(!Number.isInteger(a)||a<1024||a>65535){le.textContent="Enter a whole port number from 1024 through 65535.",le.dataset.state="error",Ae.focus();return}Le.disabled=!0,le.textContent="Saving your profile and local server port…",le.dataset.state="checking";const d=Bt();try{await ia();const k=await an(a),oe=Number(k?.next_launch_port);Ae.value=Number.isInteger(oe)?String(oe):String(a),le.textContent=`Saved port ${Ae.value}. Restart World Media to use it.`,le.dataset.state="ready"}catch(k){le.textContent=k?.message||"Local server port could not be saved.",le.dataset.state="error"}finally{d(),P||(Le.disabled=!1)}}),Qa().then(a=>{if(P)return;Je.textContent=a.portable_root,Ge.textContent=a.downloads_root,et.textContent=a.tools_root,Se.textContent=a.portable_writable?"Portable writable":"Portable read-only",Se.dataset.state=a.portable_writable?"ready":"error";const d=Number.isInteger(a.server_port)?a.server_port:null,k=Number.isInteger(a.next_launch_port)?a.next_launch_port:null;k&&(Ae.value=String(k)),d&&k?(le.textContent=d===k?`Using local port ${d}.`:`Using local port ${d}; port ${k} is saved for next launch.`,le.dataset.state="ready"):(le.textContent="Local server port unavailable.",le.dataset.state="error"),a.portable_writable?Be.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(ce?.state!=="ready"&&!ye&&!ve(ce)&&(re.value="LocalAppData"),Be.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{P||(Je.textContent="Unavailable",Ge.textContent="Unavailable",et.textContent="Unavailable",Se.textContent="Runtime status unavailable",Se.dataset.state="error",Be.textContent="Choose a destination; writability is verified before download.",le.textContent="Local server port unavailable.",le.dataset.state="error")}),Ce.addEventListener("click",async()=>{Ce.disabled=!0;try{if(await yt(),P)return;Se.textContent="Downloads folder opened",Se.dataset.state="ready"}catch(a){if(P)return;Se.textContent=a?.message||"Downloads folder could not be opened",Se.dataset.state="error"}finally{P||(Ce.disabled=!1)}});const lt=vn(t),at=nn(t,document);En({button:t.querySelector('[data-act="create-backup"]'),status:t.querySelector("[data-backup-status]"),openButton:t.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>P}),aa({path:t.querySelector("[data-station-images-path]"),status:t.querySelector("[data-station-images-status]"),openButton:t.querySelector('[data-act="station-images-open"]'),refreshButton:t.querySelector('[data-act="station-images-refresh"]'),rule:t.querySelector("[data-station-images-rule]"),problems:t.querySelector("[data-station-images-problems]"),knownTitles:()=>Ua()?[...ke().favorites,...zt()].map(a=>a?.title):null,isDisposed:()=>P}),je();const Re=t.querySelector("#setting-check-updates-startup");Re.checked=e.settings.checkUpdatesOnStartup===!0,Re.addEventListener("change",()=>G({checkUpdatesOnStartup:Re.checked}));const r=De("settings-change",a=>{Re.checked=a.checkUpdatesOnStartup===!0}),h=t.querySelector('[data-act="check-updates"]'),_=Bn({initialCheck:Lt()?.result||null,onCheckError:Ya,subscribeCheck:_t,button:h,status:t.querySelector("[data-update-status]"),link:t.querySelector("[data-update-link]"),installButton:t.querySelector("#setting-update-install"),cancelButton:t.querySelector("#setting-update-cancel"),progress:t.querySelector("#setting-update-progress"),getStatus:()=>Ee("/api/v1/updates/status",{method:"GET"}),startDownload:()=>Ee("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>Ee("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:it,applyUpdate:()=>Ee("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:()=>P});_.refresh().then(()=>{i=!1;const a=f&&!P&&document.activeElement===c;f=!1,a&&ot(t.querySelector("#settings-panel-about"))&&(h.disabled||ot(t.querySelector("#setting-update-install")))&&bt(t)}),zn({button:t.querySelector('[data-act="clear-cache"]'),status:t.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, Recently Played history, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:Aa,onDone:()=>Qe(),isDisposed:()=>P});const A=t.querySelector("[data-cache-save]"),I=t.querySelector("[data-cache-refresh]"),ge=t.querySelector("[data-cache-age]"),H=t.querySelector("[data-cache-size]"),pe=t.querySelector("[data-cache-status]"),Ie=t.querySelector('[data-act="purge-cache"]'),Xe=[A,I,ge,H].filter(Boolean);for(const a of Xe)a.disabled=!0;let Fe=0;const Ze=a=>{const d=Number(a)||0;return d<1024?`${d} B`:d<1048576?`${(d/1024).toFixed(1)} KB`:`${(d/1048576).toFixed(1)} MB`},ct=(a,d="")=>{if(P||!a)return;const k=a.policy||{};A&&typeof k.save_caches=="boolean"&&(A.checked=k.save_caches),I&&k.catalog_refresh_hours!=null&&(I.value=String(k.catalog_refresh_hours)),I&&typeof k.save_caches=="boolean"&&(I.disabled=!k.save_caches),ge&&k.max_age_days!=null&&(ge.value=String(k.max_age_days)),H&&k.max_size_mb!=null&&(H.value=String(k.max_size_mb));const oe=`${Ze(a.total_bytes)} cached (App & artwork: ${Ze(a.app_cache_bytes)} · Browser: ${Ze(a.browser_cache_bytes)}).`;pe&&(pe.textContent=d?`${d} ${oe}`:oe),_e.syncSaveCachesState()},wt=async()=>{const a=++Fe;try{const d=await Ee("/api/v1/cache/status");if(P||a!==Fe)return;for(const k of Xe)k.disabled=!1;ct(d)}catch{!P&&a===Fe&&pe&&(pe.textContent="Cache status unavailable.")}},nt=async()=>{const a=++Fe;try{const d=await Ee("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!A?.checked,catalog_refresh_hours:Number(I?.value??6),max_age_days:Number(ge?.value||0),max_size_mb:Number(H?.value||0)}});if(P||a!==Fe)return;A?.checked||xt();const k=d?.removed_files>0?`Pruned ${d.removed_files} files (${Ze(d.freed_bytes)}).`:"Policy saved.";ct(d?.stats,k),_e.refresh()}catch{!P&&a===Fe&&pe&&(pe.textContent="Could not update cache settings.")}};A?.addEventListener("change",nt),I?.addEventListener("change",nt),ge?.addEventListener("change",nt),H?.addEventListener("change",nt),Ie?.addEventListener("click",async()=>{if(!Ie||Ie.disabled)return;const a=++Fe;Ie.disabled=!0;try{await Fn({status:pe,isCurrent:()=>!P&&a===Fe,onPurged(d){xt(),_e.refresh(),ct(d?.stats,`Purged ${d?.removed_files||0} files (${Ze(d?.freed_bytes||0)}).`)}})}finally{P||(Ie.disabled=!1)}}),_e=Dn({startButton:t.querySelector('[data-act="precache-start"]'),cancelButton:t.querySelector('[data-act="precache-cancel"]'),progress:t.querySelector("[data-precache-progress]"),statusEl:t.querySelector("[data-precache-status]"),metaEl:t.querySelector("[data-precache-meta]"),ffmpegBadge:t.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:t.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:t.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:t.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:t.querySelector("[data-precache-mpv-check]"),mpvLabelEl:t.querySelector("[data-precache-mpv-label]"),onMpvChange:()=>qe.refresh?.(),doneScanBadge:t.querySelector("[data-precache-done-scan]"),doneArtworkBadge:t.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:t.querySelector("[data-precache-done-waveforms]"),scanCheckEl:t.querySelector("[data-precache-scan-check]"),artworkCheckEl:t.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:t.querySelector("[data-precache-waveforms-check]"),stepEl:t.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>A?!!A.checked:!0,getDestination:()=>ze(),onFfmpegStatus:()=>{P||je()},onFinished:()=>{P||wt()},isDisposed:()=>P}),ce&&_e.setFfmpegStatus(ce),wt(),_e.refresh();const St=a=>{if(t.querySelector(".pack-dialog[open]"))return;if(a.key==="Escape"){a.preventDefault(),Qe();return}if(a.key!=="Tab")return;const d=[...t.querySelectorAll("button, select, input, a[href], [tabindex]")].filter($e=>!$e.disabled&&$e.tabIndex>=0&&!$e.closest("[hidden]")&&$e.getClientRects().length>0);if(!d.length)return;const k=d[0],oe=d[d.length-1];a.shiftKey&&document.activeElement===k?(a.preventDefault(),oe.focus()):!a.shiftKey&&document.activeElement===oe&&(a.preventDefault(),k.focus())};function Qe(){if(P)return;P=!0,lt(),at(),r(),U(),_.destroy(),_e.destroy(),window.clearTimeout(Te),qe.destroy(),F?.(),E(),x(),ue(),de();const a=document.getElementById("app");a&&(a.inert=!1),t.remove(),document.removeEventListener("keydown",St),document.removeEventListener("focusin",g,!0),document.removeEventListener("pointerdown",g,!0),document.removeEventListener("click",g,!0),Zn(s)}za(t,Qe),t.querySelector('[data-act="close"]').addEventListener("click",Qe);let st=!1;return t.addEventListener("pointerdown",a=>{st=a.target!==t}),t.addEventListener("mousedown",a=>{st=a.target!==t}),t.addEventListener("click",a=>{const d=st;st=!1,a.target===t&&!d&&Qe()}),document.addEventListener("keydown",St),t._activate=()=>{const a=document.getElementById("app");a&&(a.inert=!0),t.querySelector('[data-act="close"]')?.focus()},t}var ea="Could not purge disposable cache.";async function Fn({status:e,isCurrent:s=()=>!0,onPurged:t}){e&&(e.textContent="Purging disposable cache...");try{const n=await Nn();if(!s())return;t(n),n.recentPlaysCleared===!1&&e&&(e.textContent=Sa)}catch(n){s()&&e&&(e.textContent=n instanceof vt?n.message:ea)}}async function Nn(){va();const e=ba();try{return{...await Ee("/api/v1/cache/purge",{method:"POST",body:{}}),recentPlaysCleared:e}}catch(s){throw e?s:new vt(ea,{cause:s})}}var Un="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.",Rn="Could not check for updates right now. Try again later.",Ut='Enable "Save caches on disk" above before preparing your library.',ls=750;function Rt(e){if(!e||typeof e!="object")return"";const s=e.phase||"idle";if(s==="scanning"){const t=Math.max(0,Number(e.scan_folders_done||0)),n=Math.max(0,Number(e.scan_folders_total||0)),o=Math.max(0,Number(e.scan_items_found||0)),p=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",l=typeof e.scan_phase=="string"?e.scan_phase:"",i=Math.max(0,Number(e.scan_files_read||0)),f=Math.max(0,Number(e.scan_files_to_read||0));if(l==="reading"&&f>0)return n>1?`Reading tags (${i.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files across ${n.toLocaleString("en-US")} folders)...`:`Reading tags (${i.toLocaleString("en-US")} / ${f.toLocaleString("en-US")} files)...`;const c=o===1?"item":"items";if(n>1){if(p&&t<n){const b=t+1;return o>0?`Scanning folder ${b.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${p}) - ${o.toLocaleString("en-US")} ${c} found...`:`Scanning folder ${b.toLocaleString("en-US")} of ${n.toLocaleString("en-US")} (${p})...`}const g=Math.min(t,n);return o>0?`Scanning local folders (${g.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders, ${o.toLocaleString("en-US")} ${c})...`:`Scanning local folders (${g.toLocaleString("en-US")} / ${n.toLocaleString("en-US")} folders)...`}if(n===1){if(p)return o>0?`Scanning local folders (${p}, ${o.toLocaleString("en-US")} ${c} found)...`:`Scanning local folders (${p})...`;if(o>0)return`Scanning local folders (${o.toLocaleString("en-US")} ${c} found)...`}else if(o>0)return`Scanning local folders (${o.toLocaleString("en-US")} ${c} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(s==="artwork"){const t=Number(e.art_total||0),n=Number(e.art_done||0);return t>0?`Caching artwork (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Caching artwork..."}if(s==="waveforms"){const t=Number(e.waveforms_total||0),n=Number(e.waveforms_done||0);return t>0?`Building waveforms (${n.toLocaleString("en-US")} / ${t.toLocaleString("en-US")})...`:"Building waveforms..."}if(s==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const t=Number(e.art_cached||0),n=Number(e.waveforms_cached||0),o=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),p=t===1?"thumbnail":"thumbnails",l=n===1?"waveform":"waveforms";let i=`Ready -- cached ${t.toLocaleString("en-US")} ${p} and ${n.toLocaleString("en-US")} ${l}`;if(o>0&&(i+=` (${o.toLocaleString("en-US")} already cached)`),i+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))i+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return i}return s==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":s==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":s==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function He(e,s){if(!e)return;const t=!!s;t?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=t}function Dn({startButton:e,cancelButton:s,progress:t,statusEl:n,metaEl:o=null,ffmpegBadge:p=null,ffmpegCheckEl:l=null,ffmpegLabelEl:i=null,mpvBadge:f=null,mpvCheckEl:c=null,mpvLabelEl:g=null,onMpvChange:b=null,doneScanBadge:S=null,doneArtworkBadge:q=null,doneWaveformsBadge:U=null,scanCheckEl:R=null,artworkCheckEl:C=null,waveformsCheckEl:$=null,stepEl:Z=null,isSaveCachesEnabled:B=()=>!0,getDestination:Q=()=>"portable",getFfmpegStatus:J=Ht,startFfmpegInstall:te=jt,cancelFfmpegInstall:E=Wt,getPrecacheStatus:y=ln,startPrecache:F=rn,cancelPrecache:ee=on,onFfmpegStatus:D=null,onFinished:m=null,pollMs:v=750,ffmpegPollMs:N=750,setTimer:W=(z,V)=>typeof window<"u"?window.setTimeout(z,V):setTimeout(z,V),clearTimer:K=z=>typeof window<"u"?window.clearTimeout(z):clearTimeout(z),isDisposed:T=()=>!1}={}){if(!e||!n)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let z=!1,V=!1,ne=!1,ae=!1,j=!1,Y=0,ue=null,L=null,x=null,ie=null,se=null;const de=l||p?.querySelector?.("[data-precache-ffmpeg-check]")||null,fe=i||p?.querySelector?.("[data-precache-ffmpeg-label]")||null,X=S||o?.querySelector?.("[data-precache-done-scan]")||null,re=q||o?.querySelector?.("[data-precache-done-artwork]")||null,Pe=U||o?.querySelector?.("[data-precache-done-waveforms]")||null,we=R||X?.querySelector?.("[data-precache-scan-check]")||null,Ve=C||re?.querySelector?.("[data-precache-artwork-check]")||null,We=$||Pe?.querySelector?.("[data-precache-waveforms-check]")||null,Oe=e.textContent||"Prepare library";let u=null,w,O=!1;const M=()=>z||T();function Be(){o&&He(o,!1)}function Je(r){if(!r||typeof r!="object")return!1;const h=Number(r.art_total||0),_=Number(r.waveforms_total||0),A=Number(r.scan_folders_total||0),I=typeof r.message=="string"?r.message:"";return h===0&&_===0&&A===0&&/no saved local folders/i.test(I)}function Ge(r){if(!r||typeof r!="object")return{scan:!1,artwork:!1,waveforms:!1};if(Je(r))return{scan:!1,artwork:!1,waveforms:!1};const h=r.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(_=>typeof r[_]=="boolean"))return{scan:!!r.scan_completed,artwork:!!r.artwork_completed,waveforms:!!r.waveforms_completed};if(h==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(h==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(h==="done"){const _=Number(r.waveforms_total||0),A=typeof r.message=="string"?r.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(A)||_>0&&r.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function et(r,h){return h?"active":r?"ready":"pending"}function Se(r,h,_,A){if(!r)return;const I=et(_,A);r.dataset.state=I,He(r,!1),h&&He(h,I!=="ready")}function Ce(r){if(M())return;if(r&&typeof r=="object"){!ae&&typeof r.ffmpeg_ready=="boolean"&&!L&&(r.ffmpeg_ready?me({state:"ready"}):le("missing"));const I=u;if(u=r,typeof r.mpv_ready=="boolean"){const ge=r.running&&r.phase==="mpv";r.mpv_ready?O||Le({state:"ready"},!1):w!=="ready"&&(ge?Le({state:"installing",progress:r.mpv_progress,cancel_requested:j},!1):I?.phase==="mpv"&&r.phase==="cancelled"?Le({state:"cancelled"},!1):r.mpv_error&&w!=="cancelled"?Le({state:"error"},!1):w||Le({state:"missing"},!1)),(I?.phase!==r.phase&&(ge||I?.phase==="mpv")||I?.mpv_ready===!1&&r.mpv_ready)&&b?.()}}const h=r&&typeof r=="object"?r:u,_=Ge(h),A=h&&typeof h=="object"&&h.phase||"";Se(X,we,_.scan,A==="scanning"),Se(re,Ve,_.artwork,A==="artwork"),Se(Pe,We,_.waveforms,A==="waveforms"),Be(),Ae(h)}function Ae(r){if(M()||!e)return;const h=Ge(r);!(r&&r.running)&&h.scan&&(!h.artwork||!h.waveforms||w&&w!=="ready")?e.textContent="Resume":e.textContent=Oe}function Le(r,h=!0){M()||!r||(h&&(O=!0),w=r.state,Te("MPV",f,c,g,w==="installing"&&r.cancel_requested?"cancelling":w,r.progress),Ae(u))}function le(r,h){Te("FFmpeg",p,de,fe,r,h)}function Te(r,h,_,A,I,ge=0){if(M()||!h)return;let H="pending",pe=r,Ie=!1;if(I==="ready")H="ready",pe=r,Ie=!0;else if(I==="installing"){const Xe=Math.round((Number(ge)||0)*100);H="active",pe=Xe>0?`Installing ${r} (${Xe}%)...`:`Installing ${r}...`}else I==="cancelling"?(H="active",pe="Cancelling "+r+" installation..."):I==="checking"?(H="active",pe=`Checking ${r}...`):I==="cancelled"?pe=r+" installation cancelled":I==="error"&&(H="error",pe=`${r} install failed`);h.dataset.state=H,He(h,!1),He(_,!Ie),A?A.textContent=pe:h.textContent=pe,Be()}function me(r){M()||!r||typeof r!="object"||(L=r.state,le(r.state==="installing"&&r.cancel_requested?"cancelling":r.state||"missing",r.progress))}function ce(){x!==null&&(K(x),x=null)}function ye(){if(ie!==null&&(K(ie),ie=null),se){const r=se;se=null,r()}}function _e(r){return new Promise(h=>{se=h,ie=W(()=>{ie=null,se=null,h()},r)})}function P(){t&&(t.hidden=!1,t.max=1,t.removeAttribute("value"))}function qe(r,h){if(!t)return;t.hidden=!1;const _=Math.max(1,Number(h)||1),A=Math.max(0,Math.min(Number(r)||0,_));t.max=_,t.value=A,t.setAttribute("value",String(A))}function ze(){t&&(t.hidden=!0)}function Ne(){if(M()||V)return;const r=!!B();e.disabled=!r,r?n.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(n.textContent="",delete n.dataset.state):(n.textContent=Ut,delete n.dataset.state)}function be(r){M()||(r?(e.disabled=!0,s&&(s.hidden=!1,s.disabled=j)):(j=!1,e.disabled=!B(),s&&(s.hidden=!0,s.disabled=!1),ze()))}function Me(r){if(M()||!r)return;const h=!!r.running;V=h,Ce(r),n.textContent=Rt(w==="ready"?{...r,mpv_ready:!0}:r),r.phase==="error"?n.dataset.state="error":delete n.dataset.state,h?(be(!0),r.phase==="mpv"&&r.mpv_progress>0?qe(Math.round(r.mpv_progress*100),100):r.phase==="scanning"?r.scan_phase==="reading"&&Number(r.scan_files_to_read)>0?qe(r.scan_files_read,r.scan_files_to_read):Number(r.scan_folders_total)>0&&Number(r.scan_folders_done)>0?qe(r.scan_folders_done,r.scan_folders_total):Number(r.total)>0&&Number(r.done)>0?qe(r.done,r.total):P():(r.phase==="artwork"||r.phase==="waveforms")&&Number(r.total)>0?qe(r.done,r.total):P(),Ke()):(ce(),be(!1),!B()&&r.phase==="idle"&&Ne(),(r.phase==="done"||r.phase==="cancelled"||r.phase==="error")&&m?.(r))}function Ke(){ce(),!M()&&(x=W(()=>{x=null,je()},v))}async function je(){if(M())return;const r=Y;try{const h=await y();if(M()||r!==Y)return;Me(h)}catch(h){if(M()||r!==Y)return;V=!1,ce(),Ce(null),be(!1),n.textContent=h?.message||"Could not read library preparation status.",n.dataset.state="error"}}async function Ye(){if(M()||(Ne(),V))return;const r=++Y;try{const h=await y();if(M()||r!==Y||!h)return;h.running?Me(h):(Ce(h),n.textContent=Rt(w==="ready"?{...h,mpv_ready:!0}:h),h.phase==="error"?n.dataset.state="error":delete n.dataset.state,Ne())}catch{}}async function Ue(){if(V||M())return;if(!B()){e.disabled=!0,n.textContent=Ut,n.dataset.state="error";return}const r=++Y,h=()=>M()||r!==Y;V=!0,j=!1,ae=!1,ce(),be(!0),P(),delete n.dataset.state,Ce(null),L!=="ready"&&le("checking"),n.textContent="Checking FFmpeg...";try{ne=!0;let _=await J();if(h())return;if(ne=!1,_&&(me(_),D?.(_)),j){V=!1,be(!1),n.textContent="Library preparation cancelled.";return}if(_?.state!=="ready"){if(ae=!0,_?.state!=="installing"){if(n.textContent="Installing FFmpeg...",le("installing",0),ue=te(Q()).catch(I=>{if(I?.code==="INSTALL_ACTIVE")return J();throw I}),_=await ue,ue=null,h())return;_&&(me(_),D?.(_))}for(;!M()&&!j&&_?.state==="installing";){const I=Math.round((Number(_.progress)||0)*100);if(me(_),I>0?(qe(I,100),n.textContent=`Installing FFmpeg (${I}%)...`):(P(),n.textContent="Installing FFmpeg..."),await _e(N),M()||j)break;if(_=await J(),h())return;_&&(me(_),D?.(_))}if(h())return;if(ae=!1,j||_?.state==="cancelled"){V=!1,be(!1),n.textContent="Library preparation cancelled.";return}if(_?.state!=="ready"){V=!1,be(!1),me({state:"error"}),n.textContent=_?.error?.message||_?.actionable_reason||"FFmpeg installation failed.",n.dataset.state="error";return}}if(j){V=!1,be(!1),n.textContent="Library preparation cancelled.";return}P(),n.textContent="Preparing library...",ue=F();const A=await ue;if(ue=null,h())return;Me(A)}catch(_){if(h())return;ue=null,(ne||ae)&&L!=="ready"&&me({state:"error"}),ne=!1,ae=!1,V=!1,ce(),Ce(null),be(!1),n.textContent=_?.message||"Library preparation could not start.",n.dataset.state="error"}}async function tt(){if(!V||M()||j)return;const r=++Y;j=!0,ce(),ye(),s&&(s.disabled=!0),n.textContent="Cancelling...";try{if(ne){ne=!1,V=!1,le(L||"pending"),be(!1),n.textContent="Library preparation cancelled.";return}const h=ae,_=ue?await ue:null,A=()=>M()||r!==Y;if(r!==Y)return;if(h){let H=_;if(H?.state!=="ready"||ve(H))try{H=await E()}catch(pe){if(pe?.code!=="NO_ACTIVE_INSTALL")throw pe;H=null}if(A())return;for((!H||ve(H)&&!H.cancel_requested)&&(H=await J());!A()&&H&&(me(H),D?.(H),!!ve(H));){if(await _e(N),A())return;H=await J()}if(!H&&!A())throw new Error("Could not read FFmpeg installation status.");if(A())return;V=!1,Ce(null),be(!1),n.textContent="Library preparation cancelled.";return}const I=await ee();if(A())return;I?.running?Ke():Me(I||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const ge=await Promise.allSettled([J(),b?.()]);!A()&&ge[0].status==="fulfilled"&&ge[0].value&&(me(ge[0].value),D?.(ge[0].value))}catch(h){if(M()||r!==Y)return;V=!1,Ce(null),be(!1),n.textContent=h?.message||"Could not cancel library preparation.",n.dataset.state="error"}finally{r===Y&&(ue=null,ae=!1)}}function lt(){z=!0,e.removeEventListener?.("click",at),s?.removeEventListener?.("click",Re),ce(),ye()}He(Z,!0),Ce(null);function at(){Ue()}function Re(){tt()}return e.addEventListener("click",at),s?.addEventListener("click",Re),{start:Ue,cancel:tt,refresh:Ye,syncSaveCachesState:Ne,setFfmpegStatus:me,setMpvStatus:Le,destroy:lt}}function Vn(e,s){const t=(Number(e)||0)/1048576,n=(Number(s)||0)/1048576;return n>0?`${t.toFixed(1)} / ${n.toFixed(1)} MB`:`${t.toFixed(1)} MB`}function On(e,s){function t(p){if(typeof p!="string")return null;const l=/^[vV]?(\d+(?:\.\d+){1,3})(?:[-+].*)?$/.exec(p.trim());return l?l[1].split(".").map(BigInt):null}const n=t(e),o=t(s);if(!n||!o)return!1;for(let p=0;p<Math.max(n.length,o.length);p++){const l=n[p]??0n,i=o[p]??0n;if(l!==i)return l>i}return!1}function Bn({button:e,status:s,link:t,installButton:n=null,cancelButton:o=null,progress:p=null,check:l,initialCheck:i=null,onCheckResult:f=null,onCheckError:c=null,subscribeCheck:g=null,getStatus:b=null,startDownload:S=null,cancelDownload:q=null,flushProfile:U=null,applyUpdate:R=null,pollMs:C=400,setTimer:$=(Q,J)=>typeof window<"u"?window.setTimeout(Q,J):setTimeout(Q,J),clearTimer:Z=Q=>typeof window<"u"?window.clearTimeout(Q):clearTimeout(Q),isDisposed:B=()=>!1}){if(!e||!s)return{run:async()=>{},refresh:async()=>{},hydrate:()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const Q=e.textContent;let J=!1,te=!1,E=!1,y=!1,F=null,ee=null,D="",m="",v="",N=!1,W=!!(i&&typeof b=="function"),K=!1;const T=()=>J||B();function z(){ee!==null&&(Z(ee),ee=null)}function V(){p&&(p.hidden=!0)}function ne(){p&&(p.hidden=!1,p.max=1,p.removeAttribute("value"))}function ae(u,w){if(!p)return;const O=Number(w)||0;if(O<=0){ne();return}const M=Math.max(0,Math.min(Number(u)||0,O));p.hidden=!1,p.max=O,p.value=M,p.setAttribute("value",String(M))}function j(u){!n||!u||(n.textContent=`Update to v${u}`,n.hidden=K,n.disabled=W||K)}function Y(){s.textContent=`${v==="latest"?"The update":`v${v}`} is verified and ready. Your favorites and data folder stay untouched.`,s.dataset.state="ok",n&&(n.textContent=`Restart & install v${v}`,n.hidden=!1,n.disabled=!1)}function ue(){z(),!(T()||typeof b!="function")&&(ee=$(()=>{ee=null,ie()},C))}const L=["checking","downloading","verifying","extracting"];function x(u){if(T()||!u||typeof u!="object")return;const w=String(u.phase||"idle");u.version&&(m=String(u.version));const O=m||D;if(v="",u.running&&w!=="applying"||L.includes(w)){E=!0,e.disabled=!0,n&&(n.hidden=!0),o&&(o.hidden=!1,o.disabled=!1),delete s.dataset.state,w==="downloading"?(s.textContent=`${O?`Downloading v${O}`:"Downloading update"} (${Vn(u.downloaded_bytes,u.total_bytes)})...`,Number(u.total_bytes)>0?ae(u.downloaded_bytes,u.total_bytes):ne()):w==="verifying"?(s.textContent=O&&O!==D?`Verifying SHA-256 checksum for v${O}...`:"Verifying SHA-256 checksum...",ne()):w==="extracting"?(s.textContent=O?`Extracting v${O}...`:"Extracting update...",ne()):(s.textContent=u.message||"Checking release metadata...",ne()),ue();return}if(E=!1,z(),V(),o&&(o.hidden=!0,o.disabled=!1),w==="ready"||u.ready&&!["applying","error","cancelled"].includes(w)){e.disabled=!1,m=O,v=O||"latest",Y();return}if(w==="applying"){y=!0,e.disabled=!0,n&&(n.disabled=!0),o&&(o.disabled=!0),delete s.dataset.state,s.textContent=O?`Restarting to install v${O}...`:"Restarting to install update...";return}if(w==="cancelled"){e.disabled=!1,delete s.dataset.state,s.textContent=u.message||"Update download cancelled.",N&&j(D||m);return}w==="error"&&(e.disabled=!1,s.textContent=u.error||u.message||"Automatic update failed.",s.dataset.state="error",N&&j(D||m))}async function ie(){if(!(T()||typeof b!="function"))try{const u=await b();if(T())return;x(u)}catch(u){if(T())return;E=!1,z(),V(),e.disabled=!1,o&&(o.hidden=!0),s.textContent=u?.message||"Could not read update status.",s.dataset.state="error"}}async function se(){if(T()||K||typeof b!="function")return;K=!0,n&&(n.hidden=!0);let u;try{u=await b()}catch{}finally{K=!1,W=!1}T()||(u&&(u.running||u.ready||L.includes(u.phase)||["ready","applying","error","cancelled"].includes(u.phase))?x(u):!te&&!E&&!y&&(u&&(v="",m=""),v?Y():N&&j(D||m)))}async function de(){if(T()||W||K||te||E||y||typeof S!="function")return;const u=D||m;v="",m="",E=!0,z(),e.disabled=!0,n&&(n.hidden=!0),o&&(o.hidden=!1,o.disabled=!1),ne(),delete s.dataset.state,s.textContent=u?`Starting download for v${u}...`:"Starting update download...";try{const w=await S(u);if(T())return;x(w)}catch(w){if(T())return;E=!1,z(),V(),e.disabled=!1,o&&(o.hidden=!0),s.textContent=w?.message||"Could not start the update download.",s.dataset.state="error",N&&j(u)}}async function fe(){if(!(T()||!E||y||typeof q!="function")){z(),o&&(o.disabled=!0),s.textContent="Cancelling update...";try{const u=await q();if(T())return;x(u||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(u){if(T())return;E=!1,V(),e.disabled=!1,o&&(o.hidden=!0),s.textContent=u?.message||"Could not cancel the update download.",s.dataset.state="error"}}}async function X(){if(T()||y||typeof R!="function")return;y=!0,z(),e.disabled=!0,n&&(n.disabled=!0),o&&(o.hidden=!0,o.disabled=!0),V(),delete s.dataset.state;const u=m||D;s.textContent=u?`Restarting to install v${u}...`:"Restarting to install update...";try{typeof U=="function"&&await Promise.resolve().then(()=>U()).catch(()=>{});const w=await R();if(T())return;v="",w&&x({...w,phase:"applying"})}catch(w){if(T())return;y=!1,e.disabled=!1,n&&(n.disabled=!1),s.textContent=w?.message||"Could not install the update.",s.dataset.state="error"}}function re(){z(),F?.abort(),F=null}function Pe(){J=!0,We?.(),re()}function we(u){t&&(t.hidden=!0);const w=u?.current_version||Zt,O=typeof u?.latest_version=="string"?u.latest_version.trim():"";if(D=u?.update_available?O:"",N=!!D&&u?.can_self_update===!0,v&&(!N||!On(O,v))){Y();return}if(v="",D){const M=`Update available: v${O} (you have v${w}).`;s.textContent=!N&&u.update_disabled_reason?`${M} ${u.update_disabled_reason}`:M,s.dataset.state="ok",t&&(t.href=typeof u.release_url=="string"&&u.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?u.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",t.hidden=!1),n&&(N?j(O):n.hidden=!0)}else O?(s.textContent=`You are up to date (v${w}).`,s.dataset.state="ok",n&&(n.hidden=!0)):(n&&(n.hidden=!0),s.textContent=Rn,s.dataset.state="error")}function Ve(u){u&&!T()&&!te&&!E&&!y&&!v&&we(u)}i&&we(i);const We=g?.(u=>Ve(u?.result));async function Oe(){if(te||E||y||T())return;te=!0,F=new AbortController;const{signal:u}=F;e.disabled=!0,e.textContent="Checking...",v||(s.textContent="Checking GitHub for the latest release...",delete s.dataset.state,n&&(n.hidden=!0)),t&&(t.hidden=!0),o&&(o.hidden=!0),V();try{const w=await Ga({check:l,signal:u});if(T()||u.aborted)return;!E&&!y&&we(w),w?f?.(w):c?.()}catch(w){if(T()||u.aborted||w?.name==="AbortError")return;!E&&!y&&we(null),c?.()}finally{te=!1,F=null,T()||(!E&&!y&&(e.disabled=!1),e.textContent=Q)}}return e.addEventListener("click",()=>{Oe()}),n?.addEventListener("click",()=>{v?X():de()}),o?.addEventListener("click",()=>{fe()}),{run:Oe,refresh:se,hydrate:Ve,download:de,cancelDownload:fe,apply:X,cancel:re,destroy:Pe}}function zn({button:e,status:s,confirmClear:t,clear:n,onDone:o,isDisposed:p=()=>!1}){const l=e.textContent;let i=!1;async function f(){if(!(i||!t())){i=!0,e.disabled=!0,e.textContent="Clearing…",s.hidden=!0,s.textContent="";try{await n(),p()||o()}catch(c){if(p())return;s.textContent=c instanceof vt?c.message:Un,s.dataset.state="error",s.hidden=!1}finally{i=!1,p()||(e.disabled=!1,e.textContent=l)}}}return e.addEventListener("click",()=>{f()}),{run:f}}var jn="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",Hn="The limit is from 2% to 80%.",Wn=5e3,Gn=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function Kn(e,s,{save:t=G,openAbout:n=Yn,setTimer:o=(l,i)=>setTimeout(l,i),clearTimer:p=l=>clearTimeout(l)}={}){const l=e.querySelector('select[data-field="processorUse"]'),i=e.querySelector('input[data-field="processorLimit"]'),f=e.querySelector("[data-processor-limit-hint]"),c=e.querySelector("[data-processor-limit-hints]"),g=e.querySelector("[data-processor-limit-note]");let b=null;const S=()=>{b!==null&&p(b),b=null,c?.classList?.remove("is-noting"),g&&(g.textContent="")},q=()=>{g&&(b!==null&&p(b),c?.classList?.add("is-noting"),g.textContent=Hn,b=o(()=>{b=null,S()},Wn))};if(!l||!i)return;let U={processorUse:qt(s?.processorUse),processorLimit:$t(s?.processorLimit)};const R=()=>{const C=pn(U);l.value=C.level,i.value=String(C.limit),i.disabled=!C.readsUse,f&&(f.textContent=Gn[C.level])};R(),l.addEventListener("change",()=>{U={processorUse:qt(l.value),processorLimit:null},S(),t(U),R()}),i.addEventListener("change",()=>{const C=String(i.value??"").trim()===""?NaN:Number(i.value);Number.isFinite(C)&&(C<2||C>80)?q():S(),U={...U,processorLimit:$t(i.value)},t({processorLimit:U.processorLimit}),R()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",C=>{C.preventDefault(),n(e)})}function Yn(e){ht("about",ke().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),Xn())}function Dt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function Xn(){const e=document.getElementById("about-processor-use");if(e){Dt(e);return}const s=document.getElementById("view-host");if(!s||typeof MutationObserver!="function")return;let t=0;const n=new MutationObserver(()=>{const p=document.getElementById("about-processor-use");p&&(o(),Dt(p))});function o(){n.disconnect(),clearTimeout(t)}n.observe(s,{childList:!0,subtree:!0}),t=setTimeout(o,3e3)}function ot(e){if(typeof e?.focus!="function"||e.isConnected===!1||e.disabled||e.closest?.("[hidden]"))return!1;const s=e.ownerDocument?.defaultView,t=typeof s?.getComputedStyle=="function"?s:globalThis;for(let n=e;n;n=n.parentElement){if(n.hidden)return!1;const o=t.getComputedStyle?.(n);if(o?.display==="none"||o?.visibility==="hidden")return!1;if(n===e.ownerDocument?.body)break}return!0}function Zn(e){(ot(e)?e:document.getElementById("settings-btn"))?.focus()}function bt(e){e.querySelector("[data-settings-updates]")?.scrollIntoView?.({block:"center"});for(const s of["#setting-update-install",'[data-act="check-updates"]',"#setting-update-cancel","[data-update-link]","#setting-check-updates-startup",'[data-act="close"]']){const t=e.querySelector(s);if(ot(t))return t.focus({preventScroll:!0}),t}return null}function cs(e={}){const s=document.getElementById("modal-host")||document.body,t=s.querySelector?.("[data-settings-modal]"),n=t||In();t||(s.appendChild(n),n._activate?.()),e.focusUpdates===!0?n._selectTab?n._selectTab("about",{remember:!1,focusUpdates:!0}):bt(n):e.tab?n._selectTab(e.tab,{focus:!0}):t?n.querySelector?.('[data-act="close"]')?.focus():n._selectTab(kt)}export{Un as CLEAR_CACHE_FAILED,qn as MPV_DESKTOP_NOTE,Tn as MPV_LOCAL_VIDEO_HINT,Ut as PRECACHE_CACHE_DISABLED_NOTE,ls as PRECACHE_POLL_MS,Gn as PROCESSOR_LIMIT_HINTS,Wn as PROCESSOR_LIMIT_NOTE_MS,Hn as PROCESSOR_LIMIT_RANGE_TEXT,jn as PROCESSOR_USE_HINT,ft as SETTINGS_TABS,Rn as UPDATE_CHECK_FAILED,zn as bindClearCache,An as bindComputerLockControls,Dn as bindLibraryPrecache,$n as bindMpvSection,Kn as bindProcessorUse,Jt as bindToolInstall,Bn as bindUpdateCheck,Rt as formatPrecacheStatus,Mn as mpvSettingsSectionHtml,Yn as openProcessorAbout,cs as openSettings,Nn as purgeDisposableCache,is as resetSettingsTabForTests,Zn as restoreSettingsFocus,Fn as runCachePurge};
