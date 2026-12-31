import{Ci as bt,Ii as St,L as Qe,Oi as ft,Si as vt,So as Xe,V as $t,Y as Oe,_ as ye,a as Ze,aa as Lt,di as Bt,la as Ct,ta as xt,vn as At,xo as Je}from"./state-CA0utI-U.js";import{$ as et,nt as qt,rt as Et,ut as Ft}from"./index-BSsdo5yR.js";import{A as Ge,D as It,E as Tt,N as Ot,O as Ee,P as Rt,S as ze,T as mt,b as Mt,v as Pt,w as Ve,x as tt}from"./mpv-client-3pOTEGyD.js";import{A as rt,B as _t,C as ht,D as gt,F as _e,K as Le,L as at,M as Dt,N as ot,P as je,T as st,U as nt,V as Ut,c as ce,g as Ht,h as Nt,j as wt,p as lt,q as yt,u as Re,v as N}from"./sources-CduauUfE.js";var it="worldmedia.browser.dashboard.view",ct="worldmedia.browser.dashboard.sort",Wt=["web-youtube","web-soundcloud","web-bandcamp","web-mixcloud","web-twitch","web-somafm","web-radioparadise","web-pluto","web-tubi"];function F(a){return String(a??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function Fe(a){try{return new URL(a).hostname.replace(/^www\./,"")}catch{return String(a||"")}}function De(a){return yt(a)}function dt(a,h,u){try{const m=globalThis.localStorage?.getItem?.(a);return u.includes(m)?m:h}catch{return h}}function ut(a,h){try{globalThis.localStorage?.setItem?.(a,h)}catch{}}function Gt(a,{onNavigate:h,onReturnToPage:u,onOpenAddUrl:m,onPinUrl:y,onUnpinBookmark:$,onReorderBookmarks:z,onRestoreDefaults:V,onOpenLibraryFavorites:J,getBookmarks:H,getBrowserState:X}){let L="",j="",b=dt(ct,"order",["order","az","site"]),q=dt(it,"cards",["cards","compact"]),t=!1;const C=new Set;let _=null,Y="",oe="",O=!1;a.innerHTML=`
    <div class="browser-dash" data-role="dash">
      <div class="browser-dash-return" data-role="dash-return" hidden>
        <div class="browser-dash-return-info">
          <span class="browser-dash-return-dot" aria-hidden="true"></span>
          <span class="browser-dash-return-text" data-role="dash-return-text"></span>
        </div>
        <button class="btn btn-primary" type="button" data-dash-act="return-page">Return to open page</button>
      </div>

      <section class="browser-dash-section browser-dash-pinned" aria-labelledby="browser-pinned-heading">
        <div class="browser-dash-section-head">
          <div>
            <h2 id="browser-pinned-heading">Pinned Shortcuts</h2>
            <p class="browser-dash-sub">Quick-launch sites shown on the top bar. Pin any favorite below or restore starter sites anytime.</p>
          </div>
          <div class="browser-dash-section-actions">
            <button class="btn" type="button" data-dash-act="add-url">+ Add URL</button>
            <button class="btn" type="button" data-dash-act="restore-defaults" hidden>Restore starter sites</button>
          </div>
        </div>
        <div class="browser-pinned-strip" data-role="dash-pinned"></div>
      </section>

      <section class="browser-dash-section browser-dash-favorites" aria-labelledby="browser-favs-heading">
        <div class="browser-dash-section-head">
          <div>
            <h2 id="browser-favs-heading">Web Favorites</h2>
            <p class="browser-dash-sub" data-role="dash-favs-sub">Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.</p>
          </div>
          <div class="browser-dash-section-actions">
            <button class="btn" type="button" data-dash-act="open-library-favs">Open in Library</button>
          </div>
        </div>

        <div class="browser-dash-lists-row">
          <div class="browser-dash-chips" data-role="dash-chips" role="group" aria-label="Filter Web Favorites by category"></div>
          <div class="browser-dash-list-tools">
            <button class="chip" type="button" data-dash-act="list-new">+ New category</button>
            <button class="chip" type="button" data-dash-act="list-rename" hidden>Rename</button>
            <button class="chip" type="button" data-dash-act="list-delete" hidden>Delete</button>
          </div>
        </div>

        <form class="browser-dash-list-form" data-role="dash-list-form" hidden>
          <input class="browser-inline-input" type="text" data-role="dash-list-input" maxlength="40" placeholder="Category name (e.g. Rap, Study, News)..." aria-label="Favorites category name" />
          <button class="btn btn-primary" type="submit" data-role="dash-list-submit">Add</button>
          <button class="btn" type="button" data-dash-act="list-cancel">Cancel</button>
        </form>

        <div class="browser-dash-controls">
          <input class="browser-inline-input browser-dash-search" type="search" data-role="dash-search" placeholder="Search saved web pages, domains, or categories..." aria-label="Search Web Favorites" />
          <select class="browser-dash-select" data-role="dash-sort" aria-label="Sort Web Favorites">
            <option value="order">My order</option>
            <option value="az">Name (A-Z)</option>
            <option value="site">Site (domain)</option>
          </select>
          <div class="browser-dash-view-toggle" role="group" aria-label="Dashboard layout">
            <button class="btn" type="button" data-dash-view="cards" aria-pressed="true">Cards</button>
            <button class="btn" type="button" data-dash-view="compact" aria-pressed="false">Compact</button>
          </div>
          <button class="btn" type="button" data-dash-act="toggle-select" aria-pressed="false">Select</button>
        </div>

        <div class="browser-dash-bulk" data-role="dash-bulk" hidden>
          <span class="browser-dash-bulk-count" data-role="dash-bulk-count">0 selected</span>
          <button class="btn" type="button" data-dash-act="bulk-all">Select all shown</button>
          <button class="btn" type="button" data-dash-act="bulk-clear">Clear</button>
          <select class="browser-dash-select" data-role="dash-bulk-group" aria-label="Choose category for selected items"></select>
          <button class="btn" type="button" data-dash-act="bulk-add">Add to category</button>
          <button class="btn" type="button" data-dash-act="bulk-remove-group">Remove from category</button>
          <button class="btn browser-dash-danger" type="button" data-dash-act="bulk-delete">Remove selected</button>
          <button class="btn" type="button" data-dash-act="toggle-select">Done</button>
        </div>

        <div class="browser-dash-feedback" data-role="dash-feedback" role="status" aria-live="polite" hidden></div>
        <div class="browser-dash-items" data-role="dash-items"></div>
      </section>
    </div>
  `;const l={returnBar:a.querySelector('[data-role="dash-return"]'),returnText:a.querySelector('[data-role="dash-return-text"]'),pinned:a.querySelector('[data-role="dash-pinned"]'),restoreBtn:a.querySelector('[data-dash-act="restore-defaults"]'),chips:a.querySelector('[data-role="dash-chips"]'),listNew:a.querySelector('[data-dash-act="list-new"]'),listRename:a.querySelector('[data-dash-act="list-rename"]'),listDelete:a.querySelector('[data-dash-act="list-delete"]'),listForm:a.querySelector('[data-role="dash-list-form"]'),listInput:a.querySelector('[data-role="dash-list-input"]'),listSubmit:a.querySelector('[data-role="dash-list-submit"]'),search:a.querySelector('[data-role="dash-search"]'),sort:a.querySelector('[data-role="dash-sort"]'),viewCards:a.querySelector('[data-dash-view="cards"]'),viewCompact:a.querySelector('[data-dash-view="compact"]'),selectBtn:a.querySelector('[data-dash-act="toggle-select"]'),bulkBar:a.querySelector('[data-role="dash-bulk"]'),bulkCount:a.querySelector('[data-role="dash-bulk-count"]'),bulkGroup:a.querySelector('[data-role="dash-bulk-group"]'),feedback:a.querySelector('[data-role="dash-feedback"]'),items:a.querySelector('[data-role="dash-items"]'),favsSub:a.querySelector('[data-role="dash-favs-sub"]')};l.sort.value=b;function A(o){oe=String(o||"").trim(),l.feedback.textContent=oe,l.feedback.hidden=!oe}function fe(){const o=ye(),{names:s}=xt();return At(o.favorites,{...o.settings,favoritesSort:"manual"}).filter(d=>d?.id&&ht(d)&&Le(d)).map(d=>Lt(d,s))}function Ce(o,s){let d=o;L===":none"?d=d.filter(c=>s.groupsOf(c.id).length===0):L&&s.has(L)&&(d=d.filter(c=>s.inGroup(c.id,L)));const g=j.trim().toLowerCase();return g&&(d=d.filter(c=>{const i=s.namesOf(c.id).join(" ");return`${c.title} ${c.originalTitle||""} ${Le(c)} ${i}`.toLowerCase().includes(g)})),b==="az"?d=[...d].sort((c,i)=>String(c.title||"").localeCompare(String(i.title||""),void 0,{sensitivity:"base",numeric:!0})):b==="site"&&(d=[...d].sort((c,i)=>{const p=Fe(Le(c)).localeCompare(Fe(Le(i)),void 0,{sensitivity:"base"});return p!==0?p:String(c.title||"").localeCompare(String(i.title||""),void 0,{sensitivity:"base",numeric:!0})})),d}function xe(){const o=X(),s=!!o?.url;if(l.returnBar.hidden=!s,!s)return;const d=o.media_title||o.title||Fe(o.url),g=o.playing_audio?"Playing in background: ":"Open page: ";l.returnText.textContent=`${g}${d}`,l.returnBar.classList.toggle("is-playing",!!o.playing_audio)}let Q=null,ke="",ve=null;const ee=new Map;function Ie(o,s,d,g=""){const c=document.createElement("img");c.alt="",c.decoding="async",c.referrerPolicy="no-referrer",o.appendChild(c),bt(c,s,{priority:40,signal:d}).then(()=>{!O&&!d?.aborted&&c.isConnected&&o.classList.add("has-img")}).catch(()=>{g&&ee.get(g)===s&&ee.delete(g),c.remove()})}function Se(o,{id:s,url:d,rawArt:g,item:c=null},i){if(!o?.isConnected||i?.aborted)return;const p=c?Bt(c):"";if(p&&St(p)){Ie(o,p,i);return}const S=`${s||""}\0${d||""}\0${g||""}`,E=ee.get(S);if(E){Ie(o,E,i,S);return}const M={id:s||`browser-dash:${d||g}`,source:"browser",stream_url:d||"",source_url:d||"",thumbnail:g||""};ft(M,{priority:40,signal:i}).then(()=>{if(O||i?.aborted||!o?.isConnected)return;const G=vt(M.thumbnail)?M.thumbnail.trim():"";G&&(ee.size>=400&&ee.delete(ee.keys().next().value),ee.set(S,G),Ie(o,G,i,S))}).catch(()=>{})}function se(){const o=H()||[],s=new Set(o.map(i=>i.id)),d=Wt.some(i=>!s.has(i));l.restoreBtn.hidden=!d;const g=o.map(i=>`${i.id}	${i.title}	${i.url}	${i.artwork||""}	${i.category||""}`).join(`
`);if(g===ke&&l.pinned.children.length>0)return;if(ke=g,Q?.abort(),Q=null,!o.length){l.pinned.innerHTML='<p class="browser-dash-empty-inline">No pinned shortcuts yet. Click <strong>Restore starter sites</strong> or pin any favorite below.</p>';return}l.pinned.innerHTML=o.map(i=>`
      <div class="browser-pinned-tile" data-bm-id="${F(i.id)}" draggable="true">
        <button class="browser-pinned-open" type="button" data-bm-url="${F(i.url)}" title="${F(i.url)} (drag or Alt+Left/Right to reorder)">
          <span class="browser-pinned-badge" style="--ph-hue:${Xe(i.title||i.url)}"><span class="browser-pinned-initials">${F(Je(i.title||Fe(i.url)))}</span></span>
          <span class="browser-pinned-meta">
            <span class="browser-pinned-title">${F(i.title)}</span>
            <span class="browser-pinned-host">${F(i.category||Fe(i.url))}</span>
          </span>
        </button>
        <button class="browser-pinned-unpin" type="button" data-bm-remove="${F(i.id)}" aria-label="Unpin ${F(i.title)}" title="Unpin from top bar">×</button>
      </div>
    `).join("");const c=new AbortController;Q=c;for(let i=0;i<o.length;i+=1){const p=o[i],S=l.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape?CSS.escape(p.id):p.id}"] .browser-pinned-badge`);!S||!p.url||Se(S,{id:`browser-pin:${p.id}`,url:p.url,rawArt:je(p.artwork)},c.signal)}}function te(o,s){const{counts:d,none:g}=It(o);L&&L!==":none"&&!s.has(L)&&(L=""),L===":none"&&(s.groups.length===0||g===0)&&(L="");const c=S=>S>0?` <span class="category-chip-count">${S}</span>`:"",i=[`<button class="chip category-chip${L===""?" is-active":""}" type="button" data-dash-cat="" aria-pressed="${L===""}">All Web${c(o.length)}</button>`,...s.groups.map(S=>{const E=d.get(S.id)||0,M=L===S.id;return`<button class="chip category-chip${M?" is-active":""}${E===0?" is-empty":""}" type="button" data-dash-cat="${F(S.id)}" aria-pressed="${M}" title="${F(S.name)}">${F(S.name)}${c(E)}</button>`})];if(s.groups.length>0&&(g>0||L===":none")){const S=L===tt;i.push(`<button class="chip category-chip${S?" is-active":""}${g===0?" is-empty":""}" type="button" data-dash-cat="${tt}" aria-pressed="${S}">Uncategorized${c(g)}</button>`)}l.chips.innerHTML=i.join("");const p=!!(L&&L!==":none"&&s.has(L));l.listRename.hidden=!p,l.listDelete.hidden=!p,l.listNew.disabled=s.groups.length>=50||s.locked}function Pe(o,s){const d=new Set(o.map(c=>c.id));for(const c of[...C])d.has(c)||C.delete(c);if(l.selectBtn.setAttribute("aria-pressed",t?"true":"false"),l.selectBtn.classList.toggle("is-on",t),l.bulkBar.hidden=!t,!t)return;l.bulkCount.textContent=`${C.size} selected`;const g=l.bulkGroup.value;s.groups.length===0?l.bulkGroup.innerHTML='<option value="">(Create a category first)</option>':(l.bulkGroup.innerHTML=s.groups.map(c=>`<option value="${F(c.id)}">${F(c.name)}</option>`).join(""),s.groups.some(c=>c.id===g)&&(l.bulkGroup.value=g))}function Ae(o,s){_?.abort(),_=null,ve?.disconnect(),ve=null;const d=H()||[],g=new Map(d.map(p=>[De(p.url),p]));if(l.viewCards.setAttribute("aria-pressed",q==="cards"?"true":"false"),l.viewCompact.setAttribute("aria-pressed",q==="compact"?"true":"false"),l.viewCards.classList.toggle("is-on",q==="cards"),l.viewCompact.classList.toggle("is-on",q==="compact"),l.items.className=`browser-dash-items ${q==="compact"?"is-compact":"is-cards"}`,o.length===0){const[p,S]=j.trim()?["No saved web pages match your search","Try a different word or domain, or choose another category."]:L?["No saved web pages in this category yet","Use the Categories button on any favorite or Scan page while browsing."]:["No saved web favorites yet","Open a site above and click Favorite (or Scan page on a playlist/channel) to build your dashboard."];l.items.innerHTML=`<div class="browser-dash-empty"><strong class="browser-dash-empty-title">${F(p)}</strong><span class="browser-dash-empty-text">${F(S)}</span></div>`;return}const c=document.createDocumentFragment(),i=[];for(const p of o){const S=Le(p),E=Fe(S),M=s.namesOf(p.id),G=g.get(De(S)),D=C.has(p.id),B=je(p._extra?.artworkUrl||p.thumbnail),k=document.createElement("article");k.className=`browser-fav-card${D?" is-selected":""}`,k.dataset.favId=p.id;const e=M.length?M.map(r=>`<span class="browser-fav-tag">${F(r)}</span>`).join(""):'<span class="browser-fav-tag is-none">Uncategorized</span>';k.innerHTML=`
        ${t?`<label class="browser-fav-check"><input type="checkbox" data-fav-select="${F(p.id)}"${D?" checked":""} aria-label="Select ${F(p.title)}" /></label>`:""}
        <button class="browser-fav-open" type="button" data-fav-open="${F(S)}" title="${F(S)}">
          <span class="browser-fav-thumb" style="--ph-hue:${Xe(p.title||E)}">
            <span class="browser-fav-initials">${F(Je(p.title||E))}</span>
          </span>
          <span class="browser-fav-body">
            <span class="browser-fav-title">${F(p.title||E)}</span>
            <span class="browser-fav-host">${F(E)}</span>
            <span class="browser-fav-tags">${e}</span>
          </span>
        </button>
        <div class="browser-fav-actions">
          <button class="browser-fav-act" type="button" data-fav-lists="${F(p.id)}" aria-haspopup="menu" aria-expanded="false" title="${M.length?F(`Categories: ${M.join(", ")}`):"Add to Favorites categories"}">Categories</button>
          <button class="browser-fav-act${G?" is-pinned":""}" type="button" data-fav-pin="${F(p.id)}" aria-pressed="${!!G}" title="${G?"Unpin from top shortcuts bar":"Pin to top shortcuts bar"}">${G?"Pinned":"Pin"}</button>
          <button class="browser-fav-act" type="button" data-fav-rename="${F(p.id)}" title="Rename">Rename</button>
          <button class="browser-fav-act is-remove" type="button" data-fav-remove="${F(p.id)}" aria-label="Remove ${F(p.title)} from Favorites" title="Remove from Favorites">×</button>
        </div>
      `,(B||S)&&i.push({card:k,thumbEl:k.querySelector(".browser-fav-thumb"),id:p.id,url:S,rawArt:B,item:p}),c.appendChild(k)}if(l.items.replaceChildren(c),i.length>0){const p=new AbortController;_=p;const S=Math.min(i.length,24);for(let E=0;E<S;E+=1)Se(i[E].thumbEl,i[E],p.signal);if(i.length>S)if(typeof IntersectionObserver=="function"){const E=new IntersectionObserver(M=>{for(const G of M){if(!G.isIntersecting)continue;E.unobserve(G.target);const D=G.target.__dashArtSpec;delete G.target.__dashArtSpec,D&&!p.signal.aborted&&Se(D.thumbEl,D,p.signal)}},{rootMargin:"800px 0px"});ve=E;for(let M=S;M<i.length;M+=1)i[M].card.__dashArtSpec=i[M],E.observe(i[M].card)}else for(let E=S;E<i.length;E+=1)Se(i[E].thumbEl,i[E],p.signal)}}function R(){if(O)return;xe(),se();const o=Ee(),s=fe(),d=Ce(s,o);l.favsSub.textContent=s.length?`${s.length} saved web page${s.length===1?"":"s"} across ${o.groups.length} ${o.groups.length===1?"category":"categories"} · shared with Library and Tuner.`:"Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.",te(s,o),Pe(d,o),Ae(d,o)}function ne(o){const s=Ee();Y=o,l.listForm.hidden=!1,l.listSubmit.textContent=o==="rename"?"Save":"Add",l.listInput.value=o==="rename"?s.nameOf(L):"",l.listInput.focus(),l.listInput.select()}function $e(){Y="",l.listForm.hidden=!0,l.listInput.value=""}l.listForm.addEventListener("submit",o=>{if(o.preventDefault(),Y==="rename"){const d=Rt(L,l.listInput.value);if(!d.ok){A(d.error);return}$e(),A("List renamed."),R();return}const s=mt(l.listInput.value);if(!s.ok){A(s.error);return}L=s.group.id,$e(),A(`Created list "${s.group.name}".`),R()}),l.search.addEventListener("input",()=>{j=l.search.value,R()}),l.sort.addEventListener("change",()=>{b=l.sort.value,ut(ct,b),R()}),a.addEventListener("click",async o=>{const s=o.target.closest("[data-dash-view]");if(s){q=s.dataset.dashView==="compact"?"compact":"cards",ut(it,q),R();return}const d=o.target.closest("[data-dash-cat]");if(d){L=d.dataset.dashCat||"",$e(),A(""),R();return}const g=o.target.closest("[data-bm-url]");if(g){h?.(g.dataset.bmUrl);return}const c=o.target.closest("[data-bm-remove]");if(c){await $?.(c.dataset.bmRemove),R();return}const i=o.target.closest("[data-fav-open]");if(i){if(t){const B=i.closest("[data-fav-id]")?.dataset.favId;B&&(C.has(B)?C.delete(B):C.add(B),R());return}h?.(i.dataset.favOpen);return}const p=o.target.closest("[data-fav-lists]");if(p){o.stopPropagation();const B=p.dataset.favLists,k=fe().find(e=>e.id===B);k&&Et(p,null,k);return}const S=o.target.closest("[data-fav-pin]");if(S){o.stopPropagation();const B=S.dataset.favPin,k=fe().find(n=>n.id===B);if(!k)return;const e=Le(k),r=(H()||[]).find(n=>De(n.url)===De(e));r?(await $?.(r.id),A(`Unpinned "${k.title}" from the top bar.`)):(await y?.({title:k.title,url:e,artwork:k._extra?.artworkUrl||k.thumbnail||"",category:"Web"}),A(`Pinned "${k.title}" to the top bar.`)),R();return}const E=o.target.closest("[data-fav-rename]");if(E){o.stopPropagation();const B=E.dataset.favRename,k=fe().find(n=>n.id===B);if(!k||typeof globalThis.prompt!="function")return;const e=globalThis.prompt("Rename favorite:",k.title||"");if(e==null)return;const r=Pt(k.id,e);r.ok?A("Favorite renamed."):A(r.error||"Could not rename favorite."),R();return}const M=o.target.closest("[data-fav-remove]");if(M){o.stopPropagation();const B=M.dataset.favRemove;Qe(B),C.delete(B),A("Removed from Favorites."),R();return}const G=o.target.closest("[data-dash-act]");if(!G)return;const D=G.dataset.dashAct;if(D==="return-page"){u?.();return}if(D==="add-url"){m?.(G);return}if(D==="restore-defaults"){await V?.(),A("Starter shortcuts restored."),R();return}if(D==="open-library-favs"){J?.(L);return}if(D==="list-new"){ne("create");return}if(D==="list-rename"){ne("rename");return}if(D==="list-cancel"){$e();return}if(D==="list-delete"){const B=Ee().nameOf(L);if(!B||typeof globalThis.confirm=="function"&&!globalThis.confirm(`Delete the category "${B}"? Its saved web pages will stay in All Web Favorites.`))return;const k=Tt(L);k.ok?(L="",A(`Deleted category "${B}". Its favorites were kept.`)):A(k.error),R();return}if(D==="toggle-select"){t=!t,t||C.clear(),A(""),R();return}if(D==="bulk-all"){const B=Ee();for(const k of Ce(fe(),B))C.add(k.id);R();return}if(D==="bulk-clear"){C.clear(),R();return}if(D==="bulk-add"){const B=l.bulkGroup.value;if(!B||C.size===0)return;let k=0;for(const r of C){const n=ze(r,B);n.ok&&n.changed!==!1&&(k+=1)}const e=Ee().nameOf(B);A(k?`Added ${k} item${k===1?"":"s"} to "${e}".`:`Selected items are already in "${e}".`),R();return}if(D==="bulk-remove-group"){const B=l.bulkGroup.value;if(!B||C.size===0)return;let k=0;for(const r of C){const n=Ot(r,B);n.ok&&n.changed!==!1&&(k+=1)}const e=Ee().nameOf(B);A(`Removed ${k} item${k===1?"":"s"} from "${e}".`),R();return}if(D==="bulk-delete"){if(C.size===0)return;const B=C.size;if(typeof globalThis.confirm=="function"&&!globalThis.confirm(`Remove ${B} selected web favorite${B===1?"":"s"} from Favorites?`))return;for(const k of[...C])Qe(k);C.clear(),A(`Removed ${B} favorite${B===1?"":"s"}.`),R()}}),a.addEventListener("change",o=>{const s=o.target.closest("[data-fav-select]");if(!s)return;const d=s.dataset.favSelect;s.checked?C.add(d):C.delete(d),R();for(const g of a.querySelectorAll("[data-fav-select]"))if(g.dataset.favSelect===d){g.focus({preventScroll:!0});break}});let le="";const Te=()=>{for(const o of l.pinned.querySelectorAll(".browser-pinned-tile.is-dragging, .browser-pinned-tile.is-drop-before, .browser-pinned-tile.is-drop-after"))o.classList.remove("is-dragging","is-drop-before","is-drop-after")};return l.pinned.addEventListener("dragstart",o=>{const s=o.target.closest(".browser-pinned-tile[data-bm-id]");if(!s||o.target.closest("[data-bm-remove]")){o.preventDefault();return}le=s.dataset.bmId||"",s.classList.add("is-dragging"),o.dataTransfer&&(o.dataTransfer.effectAllowed="move",o.dataTransfer.setData("text/plain",le))}),l.pinned.addEventListener("dragover",o=>{if(!le)return;const s=o.target.closest(".browser-pinned-tile[data-bm-id]");if(!s||s.dataset.bmId===le)return;o.preventDefault(),o.dataTransfer&&(o.dataTransfer.dropEffect="move");const d=s.getBoundingClientRect(),g=o.clientX-d.left>d.width/2;for(const c of l.pinned.querySelectorAll(".browser-pinned-tile.is-drop-before, .browser-pinned-tile.is-drop-after"))c!==s&&c.classList.remove("is-drop-before","is-drop-after");s.classList.toggle("is-drop-before",!g),s.classList.toggle("is-drop-after",g)}),l.pinned.addEventListener("drop",o=>{if(!le)return;const s=o.target.closest(".browser-pinned-tile[data-bm-id]"),d=le;le="";const g=!!s?.classList.contains("is-drop-after");if(Te(),!s||s.dataset.bmId===d)return;o.preventDefault();const c=wt(H()||[],d,s.dataset.bmId,{after:g});c&&z?.(c)}),l.pinned.addEventListener("dragend",()=>{le="",Te()}),l.pinned.addEventListener("keydown",o=>{if(!o.altKey||o.key!=="ArrowLeft"&&o.key!=="ArrowRight")return;const s=o.target.closest(".browser-pinned-tile[data-bm-id]");if(!s)return;const d=s.dataset.bmId,g=o.key==="ArrowRight"?1:-1,c=gt(H()||[],d,g);if(!c)return;o.preventDefault();const i=c.list[c.index];A(`Moved "${i.title}" to position ${c.index+1} of ${c.list.length}.`),Promise.resolve(z?.(c.list)).finally(()=>{l.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape?CSS.escape(d):d}"] .browser-pinned-open`)?.focus?.({preventScroll:!0})})}),{render:R,refreshReturnBar:xe,destroy(){O=!0,qt({restoreFocus:!1}),_?.abort(),_=null,ve?.disconnect(),ve=null,Q?.abort(),Q=null}}}var Ne=null,Ke=null,Ue=null,Be=!0,Me="__new__";Oe(Ft,()=>{Be=!0,Ke?.()});function kt(a,h){for(const u of a.querySelectorAll("[data-fullscreen-mode]"))u.setAttribute("aria-pressed",String(u.dataset.fullscreenMode===h))}function zt(a){const h=y=>kt(a,y.browserVideoFullscreen),u=y=>{const $=y.target.dataset?.fullscreenMode;$&&($===ye().settings.browserVideoFullscreen?nt($):$t({browserVideoFullscreen:$}))};a.addEventListener("click",u);const m=Oe("settings-change",h);return h(ye().settings),nt(ye().settings.browserVideoFullscreen),()=>{a.removeEventListener("click",u),m()}}function I(a){return String(a??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function we(a){try{return new URL(a).hostname.replace(/^www\./,"")}catch{return String(a||"")}}function pe(a){return yt(a)}function Vt(a){if(!a)return!1;if(a.querySelector(".modal-backdrop, .category-menu, .layout-popover"))return!0;const h=a.getElementById?.("app");if(h?.classList?.contains("has-video")&&!h.classList.contains("is-mpv")||a.querySelector(".drop-hint:not([hidden]), .persistence-notice:not([hidden]), .favorite-undo-toast:not([hidden])"))return!0;try{if(a.querySelector("[popover]:popover-open"))return!0}catch{}return!1}function We(a=""){const h=Ge();return[`<option value=""${a===""?" selected":""}>All Favorites (uncategorized)</option>`,...h.map(u=>`<option value="${I(u.id)}"${a===u.id?" selected":""}>${I(u.name)}</option>`),`<option value="${Me}"${a===Me?" selected":""}>+ New category...</option>`].join("")}function jt(a,h){if(!a)return{ok:!0,groupId:"",groupName:""};if(a!==Me){const $=Ge().find(z=>z.id===a);return $?{ok:!0,groupId:$.id,groupName:$.name}:{ok:!0,groupId:"",groupName:""}}const u=Ve(h||"").slice(0,40);if(!u)return{ok:!1,error:"Enter a name for the new category."};const m=Ge().find($=>$.name.toLowerCase()===u.toLowerCase());if(m)return{ok:!0,groupId:m.id,groupName:m.name};const y=mt(u);return!y?.ok||!y.group?.id?{ok:!1,error:y?.error||"Could not create category."}:{ok:!0,groupId:y.group.id,groupName:y.group.name}}function Kt(a){const h=pe(a);return h?ye().favorites.some(u=>ht(u)&&pe(Le(u))===h):!1}var Ye="Click to toggle Shield · Right-click for ABP filter lists";function Yt({filter_list_count:a=0,active_rule_count:h=0}){return!a&&!h?Ye:`${Ye}
${a} ${a===1?"list":"lists"} · ${h.toLocaleString()} active rules`}function pt({network_rules:a,cosmetic_rules:h,ignored_rules:u}){const m=u?` · ${u.toLocaleString()} ignored`:"";return`${a.toLocaleString()} network · ${h.toLocaleString()} cosmetic${m}`}async function Qt(a){if(a.size>5242880)throw new Error("Filter lists cannot exceed 5 MiB.");try{const h=new TextDecoder("utf-8",{fatal:!0}).decode(await a.arrayBuffer());return{title:a.name,content:h}}catch{throw new Error("Choose a UTF-8 plain text filter file.")}}function Xt(a,h,u){a.innerHTML=`
    <div class="browser-filters">
      <div class="browser-filter-summary">
        <div><h4>Active ABP rules</h4><span data-filter="counts"></span></div>
        <label class="browser-check-row"><input type="checkbox" data-filter="builtin">Built-in ad &amp; tracker list</label>
      </div>
      <form data-filter="add">
        <label for="browser-filter-url">Add public ABP list URL</label>
        <div class="browser-filter-actions">
          <input class="browser-inline-input" type="text" inputmode="url" autocomplete="off" spellcheck="false"
            id="browser-filter-url" data-filter="url" placeholder="https://example.org/filters.txt"
            aria-describedby="browser-filter-hint" required>
          <button type="submit" class="btn btn-primary">Add list</button>
          <button type="button" class="btn" data-filter="import">Import .txt file</button>
          <input type="file" data-filter="file" aria-label="Filter file" accept=".txt,.list,text/plain" hidden>
        </div>
        <small id="browser-filter-hint">Use a direct link, a GitHub file link or FutaGuard/LowTechFilter. Up to 5 MiB per list.</small>
      </form>
      <section>
        <h4>Quick-add starter lists</h4>
        <div class="browser-filter-actions" data-filter="presets"></div>
      </section>
      <section>
        <div class="browser-filter-actions">
          <h4>Subscribed lists</h4>
          <button type="button" class="btn" data-filter="all">Update all lists</button>
        </div>
        <div data-filter="lists"></div>
      </section>
      <section>
        <label for="browser-filter-custom">Custom ABP rules</label>
        <textarea id="browser-filter-custom" data-filter="custom" rows="5" spellcheck="false" autocapitalize="off"
          placeholder="||ads.example.com^&#10;@@||allowed.example.com^&#10;example.com##.ad-slot"></textarea>
        <div class="browser-filter-actions">
          <small>One rule per line, up to 64 KiB.</small>
          <button type="button" class="btn btn-primary" data-filter="save">Save rules</button>
        </div>
      </section>
      <div class="browser-save-feedback" id="browser-filter-feedback" data-filter="feedback" role="status"></div>
    </div>
  `;const m=b=>a.querySelector(`[data-filter="${b}"]`),y=m("url"),$=m("file"),z=m("custom"),V=m("feedback"),J=m("builtin");let H=h,X=!1;function L(){m("counts").textContent=pt(H.totals),J.checked=H.builtin_enabled,m("all").disabled=!H.lists.some(b=>b.enabled&&b.url),m("presets").innerHTML=H.presets.map(b=>{const q=H.lists.some(t=>t.url===b.url);return`<button class="btn" type="button" data-preset="${I(b.id)}" title="${I(b.url)}"
        ${q?"disabled":""}>${I(b.title)}${q?" · Added":""}</button>`}).join(""),m("lists").innerHTML=H.lists.map(b=>{const q=I(b.title),t=I(b.id),C=b.updated_at?new Date(b.updated_at).toLocaleString():"",_=b.missing?b.url?"Refresh to download this list.":"File missing. Import it again.":`${pt(b)} · Updated ${C}`;return`<div class="browser-filter-row">
        <div>
          <label class="browser-check-row"><input type="checkbox" data-toggle="${t}" ${b.enabled?"checked":""}>
            <strong>${q}</strong></label>
          <small>${I(b.url||"Local file")}</small><small>${I(_)}</small>
        </div>
        <div class="browser-filter-actions">
          ${b.url?`<button class="btn" type="button" data-refresh="${t}" aria-label="Refresh ${q}">Refresh</button>`:""}
          <button class="btn" type="button" data-remove="${t}" aria-label="Remove ${q}">Remove</button>
        </div>
      </div>`}).join("")||"<small>No lists added yet.</small>";for(const b of a.querySelectorAll("[data-preset]")){const q=H.presets.find(t=>t.id===b.dataset.preset);b.addEventListener("click",()=>j("add-url",{url:q.url,title:q.title}))}for(const b of a.querySelectorAll("[data-toggle]"))b.addEventListener("change",()=>j("toggle",{id:b.dataset.toggle,enabled:b.checked}));for(const b of["refresh","remove"])for(const q of a.querySelectorAll(`[data-${b}]`))q.addEventListener("click",()=>j(b,{id:q.dataset[b]}))}async function j(b,q,t=null){if(X)return;X=!0;const C=document.activeElement,_=[...a.querySelectorAll("input, button, textarea")].filter(O=>!O.disabled);for(const O of _)O.disabled=!0;V.classList.remove("is-error"),V.textContent=b==="refresh"?"Updating lists…":"Saving…";const Y=b==="custom"?z:b==="add-url"&&!q.title?y:null;for(const O of[y,z])O.removeAttribute("aria-invalid"),O.removeAttribute("aria-errormessage");const oe=t?Qt(t).then(O=>Re(b,O)):Re(b,q);Ue=oe;try{if(H=await oe,!u())return;Y===y&&(y.value=""),V.textContent=b==="custom"?"Custom rules saved.":"Shield filters updated."}catch(O){if(!u())return;if(V.textContent=O.message||"Could not update Shield filters.",V.classList.add("is-error"),Y?.setAttribute("aria-invalid","true"),Y?.setAttribute("aria-errormessage","browser-filter-feedback"),b==="refresh"&&!q.id)try{H=await Re()}catch{}}finally{if(Ue===oe&&(Ue=null),X=!1,u()){for(const O of _)O.disabled=!1;if(L(),document.activeElement===document.body||!document.activeElement){const O=q.id,l=O&&a.querySelector(`[data-${b}="${O}"]`);(Y?.hasAttribute("aria-invalid")&&Y||l||C?.isConnected&&C||Y||y).focus()}}}}m("add").addEventListener("submit",b=>{b.preventDefault(),j("add-url",{url:y.value.trim()})}),m("import").addEventListener("click",()=>$.click()),$.addEventListener("change",()=>{const b=$.files?.[0];$.value="",b&&j("import-text",{},b)}),J.addEventListener("change",()=>j("toggle",{builtin_enabled:J.checked})),m("all").addEventListener("click",()=>j("refresh",{})),m("save").addEventListener("click",()=>j("custom",{content:z.value})),z.value=H.custom_rules,L(),y.focus()}function rr(a,h={}){Ne?.();let u=!1,m=[],y=!h?.url&&(Be||!N().url),$="",z=!1,V=0,J=null,H=null,X=!1,L="",j="",b=null,q=null;a.innerHTML=`
    <section class="browser-shell" aria-label="Web Browser">
      <div class="browser-toolbar">
        <div class="browser-nav-group">
          <button class="browser-tool-btn" type="button" data-act="back" aria-label="Back" title="Back" disabled>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <button class="browser-tool-btn" type="button" data-act="forward" aria-label="Forward" title="Forward" disabled>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
          <button class="browser-tool-btn" type="button" data-act="reload" aria-label="Reload" title="Reload">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
          </button>
          <button class="browser-tool-btn" type="button" data-act="home" aria-label="Web Favorites Dashboard (Home)" title="Web Favorites Dashboard (Home)" aria-pressed="false">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v10h14V10"/></svg>
          </button>
        </div>

        <form class="browser-address-form" data-role="address-form">
          <input
            class="browser-address-input"
            type="text"
            data-role="address-input"
            placeholder="Enter a web address (youtube.com, somafm.com, pluto.tv, ...)"
            autocomplete="off"
            spellcheck="false"
            aria-label="Web address"
          />
          <button class="browser-go-btn" type="submit">Go</button>
        </form>

        <div class="browser-action-group">
          <button class="browser-pill-btn is-on" type="button" data-act="adblock" aria-pressed="true" title="${Ye}">
            <span data-role="shield-label">Shield</span>
          </button>
          <button class="browser-pill-btn" type="button" data-act="collect-open" title="Scan this webpage for video, audio, and playlist links to save to Favorites">
            Scan page
          </button>
          <button class="browser-pill-btn browser-save-btn" type="button" data-act="save-open" title="Save this page to Web Favorites or pin to the top shortcuts bar">
            <span data-role="fav-btn-label">☆ Favorite</span>
          </button>
          <button class="browser-tool-btn" type="button" data-act="more-open" aria-label="Browser options" title="Browser options (Shield filters, cookies, shortcuts, custom URL)" aria-haspopup="dialog">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
          </button>
        </div>
      </div>

      <div class="browser-bookmarks-bar" data-role="bookmarks-bar" aria-label="Pinned shortcuts"></div>

      <div class="browser-status-line" data-role="status-line" role="status" aria-live="polite" hidden></div>

      <div class="browser-viewport" id="browser-viewport" data-role="viewport">
        <div class="browser-start" data-role="start-screen"></div>

        <div class="browser-preview-layer" data-role="preview-layer" hidden>
          <img class="browser-preview-img" data-role="preview-img" alt="" />
          <div class="browser-preview-scrim">
            <span data-role="preview-caption">Browser keeps playing behind overlay</span>
          </div>
        </div>

        <div class="browser-save-overlay" data-role="panel-overlay" hidden>
          <div class="browser-save-card" data-role="panel-card" role="dialog" aria-modal="true" aria-labelledby="browser-panel-title">
            <div class="browser-save-head">
              <h3 id="browser-panel-title" data-role="panel-title">Save to Favorites</h3>
              <button class="icon-btn" type="button" data-act="panel-close" aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div class="browser-save-body" data-role="panel-body"></div>
          </div>
        </div>
      </div>
    </section>
  `;const t={back:a.querySelector('[data-act="back"]'),forward:a.querySelector('[data-act="forward"]'),reload:a.querySelector('[data-act="reload"]'),home:a.querySelector('[data-act="home"]'),addressForm:a.querySelector('[data-role="address-form"]'),addressInput:a.querySelector('[data-role="address-input"]'),adblock:a.querySelector('[data-act="adblock"]'),shieldLabel:a.querySelector('[data-role="shield-label"]'),collectOpen:a.querySelector('[data-act="collect-open"]'),saveOpen:a.querySelector('[data-act="save-open"]'),favBtnLabel:a.querySelector('[data-role="fav-btn-label"]'),moreOpen:a.querySelector('[data-act="more-open"]'),bookmarksBar:a.querySelector('[data-role="bookmarks-bar"]'),statusLine:a.querySelector('[data-role="status-line"]'),viewport:a.querySelector('[data-role="viewport"]'),startScreen:a.querySelector('[data-role="start-screen"]'),previewLayer:a.querySelector('[data-role="preview-layer"]'),previewImg:a.querySelector('[data-role="preview-img"]'),previewCaption:a.querySelector('[data-role="preview-caption"]'),panelOverlay:a.querySelector('[data-role="panel-overlay"]'),panelCard:a.querySelector('[data-role="panel-card"]'),panelTitle:a.querySelector('[data-role="panel-title"]'),panelBody:a.querySelector('[data-role="panel-body"]'),panelClose:a.querySelector('[data-act="panel-close"]')};function C(e,r=!1){const n=String(e||"").trim();t.statusLine.textContent=n,t.statusLine.classList.toggle("is-error",!!(r&&n)),t.statusLine.hidden=!n,A()}function _(){const e=m.map(n=>`
      <span class="browser-bm-chip" data-bm-id="${I(n.id)}" draggable="true">
        <button class="browser-bm-open" type="button" data-bm-url="${I(n.url)}" title="${I(n.url)} (drag or Alt+Left/Right to reorder)">${I(n.title)}</button>
        <button class="browser-bm-del" type="button" data-bm-remove="${I(n.id)}" aria-label="Unpin ${I(n.title)}" title="Unpin shortcut">×</button>
      </span>
    `).join(""),r=y||!N().url?"Add a shortcut to the top bar":"Pin the current page to the top shortcuts bar";t.bookmarksBar.innerHTML=`${e}<button class="browser-bm-add" type="button" data-act="pin-current" title="${I(r)}" aria-label="${I(r)}">+ Pin</button>`,te.render()}let Y=0;async function oe(e,{focusSelector:r="",movedId:n=""}={}){if(!Array.isArray(e)||!e.length)return;const v=m,f=++Y;m=e,_(),r&&n&&t.bookmarksBar.querySelector(`[data-bm-id="${CSS?.escape?CSS.escape(n):n}"] ${r}`)?.focus?.({preventScroll:!0});try{const w=await Dt(e.map(U=>U.id));!u&&f===Y&&Array.isArray(w)&&w.length&&(m=w,_(),r&&n&&t.bookmarksBar.querySelector(`[data-bm-id="${CSS?.escape?CSS.escape(n):n}"] ${r}`)?.focus?.({preventScroll:!0}))}catch(w){!u&&f===Y&&(m=v,_(),C(w?.message||"Could not save pin order.",!0))}}function O(e=N()){const r=!y&&!!e?.url&&Kt(e.url);t.favBtnLabel.textContent=r?"★ Favorited":"☆ Favorite",t.saveOpen.classList.toggle("is-fav",r),t.saveOpen.setAttribute("aria-pressed",r?"true":"false"),t.collectOpen.disabled=y||!e?.url,t.home.classList.toggle("is-active",y),t.home.setAttribute("aria-pressed",y?"true":"false")}function l(e){if(u||!e)return;t.back.disabled=!e.can_go_back,t.forward.disabled=!e.can_go_forward,t.reload.title=e.loading?"Stop loading":"Reload",t.reload.setAttribute("aria-label",e.loading?"Stop loading":"Reload"),document.activeElement!==t.addressInput&&(t.addressInput.value=y?"":e.url||"");const r=e.adblock!==!1;t.adblock.classList.toggle("is-on",r),t.adblock.setAttribute("aria-pressed",r?"true":"false"),t.adblock.title=Yt(e);const n=Number(e.blocked_count)||0;t.shieldLabel.textContent=r&&n>0?`Shield (${n})`:"Shield",O(e),e.error?C(e.error,!0):e.available?t.statusLine.textContent&&!t.statusLine.classList.contains("is-error")&&C(""):C("Embedded Browser runs inside the Windows desktop app window.",!1);const v=y||!e.url&&!$;t.startScreen.hidden=!v,v&&te.refreshReturnBar();const f=!v&&(X||!!$);t.previewLayer.hidden=!f,f&&L&&t.previewImg.getAttribute("src")!==L?(t.previewImg.src=L,t.previewImg.hidden=!1):L||(t.previewImg.hidden=!0),t.previewCaption.textContent=e.playing_audio?"Browser audio keeps playing behind this dialog":"Browser paused behind overlay"}function A(e=!1){if(u)return;const r=N(),n=!!r.available&&!y&&!!r.url&&!X&&!$,v=t.viewport.getBoundingClientRect(),f=Math.max(1,Math.round(window.innerWidth||document.documentElement.clientWidth||1)),w=Math.max(1,Math.round(window.innerHeight||document.documentElement.clientHeight||1)),U={action:"bounds",left:Math.max(0,Math.round(v.left)),top:Math.max(0,Math.round(v.top)),width:Math.max(0,Math.round(v.width)),height:Math.max(0,Math.round(v.height)),viewport_w:f,viewport_h:w,visible:n},de=`${U.left},${U.top},${U.width},${U.height},${U.viewport_w},${U.viewport_h},${U.visible}`;!e&&de===j||(j=de,ce(U).catch(()=>{}))}async function fe(){const e=N();if(e.available&&e.ready&&e.url&&!y)try{const r=await ce({action:"capture_preview"});!u&&(X||$)&&r?.preview&&(L=r.preview)}catch{}l(N()),A(!0)}function Ce(){if(u)return;const e=Vt(document);e!==X&&(X=e,X?fe():($||(L="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),l(N()),A(!0)))}function xe(e){t.panelOverlay.hidden=!e;for(const r of[a.querySelector(".browser-toolbar"),t.bookmarksBar,t.startScreen])r&&(r.inert=e)}function Q({restoreFocus:e=!0}={}){if(!$)return;V+=1,J?.abort(),J=null,$="",z=!1,xe(!1),t.panelCard.classList.remove("is-wide"),X||(L="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),l(N()),A(!0);const r=H;if(H=null,e&&r?.isConnected)try{r.focus()}catch{}}async function ke(e){const r=String(e||"").trim();if(r){C(""),ye().currentItem&&et(),Be=!1,y=!1,$="",z=!1,xe(!1),t.panelCard.classList.remove("is-wide");try{l(await ce({action:"navigate",url:r})||N()),A(!0)}catch(n){C(n?.message||"Could not open that web address.",!0)}}}function ve(e,r=""){const n=e.querySelector('[data-role="fav-group-select"]'),v=e.querySelector('[data-role="fav-group-new"]'),f=()=>{if(!n||!v)return;const w=n.value===Me;v.hidden=!w,w&&!v.value&&r&&(v.value=Ve(r).slice(0,40)),w&&v.focus()};return n?.addEventListener("change",f),f(),{resolve:()=>jt(n?.value||"",v?.value||""),refreshOptions:(w="")=>{n&&(n.innerHTML=We(w),v&&(v.value="",v.hidden=!0))}}}function ee(){const e=N(),r=z?{url:"",title:"",artwork:"",streams:[]}:b||{url:e.url,title:e.title,artwork:e.artwork||e.favicon,streams:[]},n=Array.isArray(r.streams)?r.streams:[],v="";t.panelTitle.textContent=z?"Add Web URL to Favorites":"Save to Favorites",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
      <form class="browser-save-form" data-role="save-form">
        <label class="browser-field">
          <span>Name</span>
          <input type="text" data-role="save-title" value="${I(r.title||we(r.url))}" placeholder="Site or channel name" maxlength="160" required />
        </label>
        <label class="browser-field">
          <span>Address</span>
          <input type="text" data-role="save-url" value="${I(r.url)}" placeholder="https://example.com/" maxlength="2048" required />
        </label>
        <div class="browser-field-row">
          <label class="browser-field">
            <span>Type</span>
            <select data-role="save-category">
              <option value="Video" selected>Video</option>
              <option value="Music">Music</option>
              <option value="Radio">Radio</option>
              <option value="TV">TV</option>
              <option value="Web">Web page</option>
            </select>
          </label>
          <label class="browser-field">
            <span>Category</span>
            <select data-role="fav-group-select">${We("")}</select>
          </label>
        </div>
        <input class="browser-inline-input" type="text" data-role="fav-group-new" placeholder="New category name (e.g. Rap, News, Study)..." maxlength="40" hidden />
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-favorite" checked />
          <span>Save to Web Favorites (also available in Library &amp; Tuner)</span>
        </label>
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-bookmark"${v} />
          <span>Pin to top shortcuts bar</span>
        </label>
        <div class="browser-save-actions">
          <button class="btn btn-primary" type="submit">Save</button>
          <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
        </div>
      </form>
      ${n.length?`
        <div class="browser-detected-streams">
          <h4>Direct stream found on this page</h4>
          <p class="browser-detected-hint">Direct streams play in the native player with full EQ, Recorder, and Tuner support.</p>
          <div class="browser-stream-list">
            ${n.map((ie,Z)=>`
              <div class="browser-stream-row">
                <span class="browser-stream-url" title="${I(ie.url)}">${I(ie.url)}</span>
                <button class="btn" type="button" data-act="save-stream" data-stream-index="${Z}">Add to My Playlists</button>
              </div>
            `).join("")}
          </div>
        </div>
      `:""}
      <div class="browser-save-feedback" data-role="save-feedback" role="status" aria-live="polite"></div>
    `;const f=t.panelBody.querySelector('[data-role="save-form"]'),w=t.panelBody.querySelector('[data-role="save-feedback"]'),U=ve(t.panelBody,we(r.url));let de="";f.addEventListener("submit",async ie=>{ie.preventDefault();const Z=f.querySelector('[data-role="save-title"]').value.trim(),ue=f.querySelector('[data-role="save-url"]').value.trim(),be=f.querySelector('[data-role="save-category"]').value,me=f.querySelector('[data-role="save-favorite"]').checked,qe=f.querySelector('[data-role="save-bookmark"]').checked;if(!me&&!qe){w.textContent="Select at least one destination (Favorites or top shortcuts bar).";return}if(!ue){w.textContent="Enter a web address first.";return}const re=lt(ue);if(!re){w.textContent="Enter a public http:// or https:// web address.";return}try{let P="";if(me){if(!Z){w.textContent="Enter a name first.";return}const x=U.resolve();if(!x.ok){w.textContent=x.error;return}const K=!!r.url&&pe(re)===pe(r.url),T=!!e.url&&pe(re)===pe(e.url),ae=K?r.artwork||(T?e.artwork:"")||"":T&&e.artwork||"",W=st({title:Z,url:re,artwork:ae,category:be});if(!W){w.textContent="Enter a public http:// or https:// web address.";return}Ze(W),x.groupId?(ze(W.id,x.groupId),U.refreshOptions(x.groupId),de=x.groupId,P=` in "${x.groupName}"`):de=""}if(qe){const x=!!r.url&&pe(re)===pe(r.url),K=!!e.url&&pe(re)===pe(e.url),T=x?r.artwork||(K?e.artwork:"")||"":K&&e.artwork||"",ae=await _e({title:Z,url:re,artwork:T,category:be});Array.isArray(ae?.bookmarks)&&(m=ae.bookmarks,_())}O(),te.render(),w.textContent=me&&qe?`Saved to Favorites${P} and pinned to top bar.`:me?`Saved to Favorites${P}.`:"Pinned to top shortcuts bar."}catch(P){w.textContent=P?.message||"Could not save."}}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{Q(),h.openFavorites?.(de)});for(const ie of t.panelBody.querySelectorAll('[data-act="save-stream"]'))ie.addEventListener("click",async()=>{const Z=Number(ie.dataset.streamIndex),ue=n[Z];if(ue){ie.disabled=!0;try{const be=ue.kind==="audio"?"radio":"tv";await Ct({url:ue.url,name:r.title||we(ue.url),kind:"stream",defaultType:be}),w.textContent="Direct stream added to Library > My Playlists."}catch(be){w.textContent=be?.message||"Could not add stream."}finally{ie.disabled=!1}}})}function Ie(){t.panelTitle.textContent="Browser Options",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
      <div class="browser-more-list">
        <button class="browser-more-item" type="button" data-more-act="filters">
          <strong>Shield filters (ABP)…</strong>
          <span>Manage public lists, import a file or write custom rules.</span>
        </button>
        <div class="browser-video-fullscreen">
          <strong>Video full screen</strong>
          <div role="group" aria-label="Video full screen" aria-describedby="browser-fullscreen-hint">
            <button class="btn" type="button" data-fullscreen-mode="in-app">In app</button>
            <button class="btn" type="button" data-fullscreen-mode="whole-screen">Whole screen</button>
          </div>
          <span id="browser-fullscreen-hint">In app fills the Browser tab. Whole screen fills your monitor. Press Esc to exit.</span>
        </div>
        <button class="browser-more-item" type="button" data-more-act="add-custom">
          <strong>Add custom URL to Favorites…</strong>
          <span>Save any webpage or media link directly without visiting it first.</span>
        </button>
        <button class="browser-more-item" type="button" data-more-act="restore-defaults">
          <strong>Restore starter shortcuts</strong>
          <span>Bring back any removed starter sites (YouTube, SomaFM, Pluto TV, etc.) without removing your own.</span>
        </button>
        <button class="browser-more-item" type="button" data-more-act="open-library">
          <strong>Open Library → Favorites</strong>
          <span>View all Favorites across Radio, TV, Computer, and Web together.</span>
        </button>
        <button class="browser-more-item is-danger" type="button" data-act="clear-cookies">
          <strong>Clear browser cookies &amp; site data…</strong>
          <span>Sign out of websites and clear cookies/storage in the Browser tab profile.</span>
        </button>
      </div>
      <div class="browser-save-feedback" data-role="more-feedback" role="status" aria-live="polite"></div>
    `,kt(t.panelBody,ye().settings.browserVideoFullscreen);const e=t.panelBody.querySelector('[data-role="more-feedback"]');t.panelBody.querySelector('[data-more-act="filters"]').addEventListener("click",()=>{se("filters",{trigger:t.moreOpen})}),t.panelBody.querySelector('[data-more-act="add-custom"]')?.addEventListener("click",()=>{z=!0,$="save",ee(),t.panelBody.querySelector("input, select, button")?.focus?.()}),t.panelBody.querySelector('[data-more-act="restore-defaults"]')?.addEventListener("click",async()=>{try{m=await ot(),_(),e.textContent="Starter shortcuts restored."}catch(r){e.textContent=r?.message||"Could not restore starter shortcuts."}}),t.panelBody.querySelector('[data-more-act="open-library"]')?.addEventListener("click",()=>{Q(),h.openFavorites?.("")}),t.panelBody.querySelector('[data-act="clear-cookies"]')?.addEventListener("click",async()=>{if(!(typeof globalThis.confirm=="function"&&!globalThis.confirm("Clear all browser cookies and sign out of websites in the Browser tab?")))try{await ce({action:"clear_cookies"}),e.textContent="Browser cookies and logins cleared."}catch(r){e.textContent=r?.message||"Could not clear cookies."}})}function Se(){const e=q||{page:{},items:[]},r=Array.isArray(e.items)?e.items:[],n=e.page?.title||N().title||we(e.page?.url||N().url);if(t.panelTitle.textContent="Scan Page for Links",t.panelCard.classList.add("is-wide"),!r.length){t.panelBody.innerHTML=`
        <p class="browser-save-loading">No video, playlist, or channel links were detected on this page yet. Scroll the page so thumbnails load, or use <strong>☆ Favorite</strong> to save the current page.</p>
        <div class="browser-save-actions">
          <button class="btn" type="button" data-act="collect-retry">Scan again</button>
          <button class="btn btn-primary" type="button" data-act="switch-to-save">Save current page</button>
        </div>
      `,t.panelBody.querySelector('[data-act="collect-retry"]')?.addEventListener("click",()=>{$="",se("collect")}),t.panelBody.querySelector('[data-act="switch-to-save"]')?.addEventListener("click",()=>{$="",se("save")});return}const v=new Set(r.slice(0,12).map(P=>P.url));let f="",w="";t.panelBody.innerHTML=`
      <div class="browser-collect-bar">
        <input class="browser-inline-input" type="search" data-role="collect-filter" placeholder="Filter ${r.length} links found on this page..." aria-label="Filter page links" />
        <button class="btn" type="button" data-act="collect-all">Select all</button>
        <button class="btn" type="button" data-act="collect-none">Clear</button>
        <span class="browser-collect-count" data-role="collect-count"></span>
      </div>
      <div class="browser-collect-grid" data-role="collect-grid"></div>
      <div class="browser-collect-dest">
        <div class="browser-field-row">
          <label class="browser-field">
            <span>Save into category</span>
            <select data-role="fav-group-select">${We(Me)}</select>
          </label>
          <label class="browser-field">
            <span>New category name</span>
            <input class="browser-inline-input" type="text" data-role="fav-group-new" value="${I(Ve(n).slice(0,40))}" placeholder="Category name..." maxlength="40" />
          </label>
        </div>
        <div class="browser-collect-footer">
          <label class="browser-check-row">
            <input type="checkbox" data-role="collect-bookmarks" />
            <span>Also pin selected to top shortcuts bar</span>
          </label>
          <div class="browser-collect-btns">
            <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
            <button class="btn btn-primary" type="button" data-act="collect-save">Save selected (${v.size})</button>
          </div>
        </div>
        <div class="browser-save-feedback" data-role="collect-feedback" role="status" aria-live="polite"></div>
      </div>
    `;const U=t.panelBody.querySelector('[data-role="collect-filter"]'),de=t.panelBody.querySelector('[data-role="collect-grid"]'),ie=t.panelBody.querySelector('[data-role="collect-count"]'),Z=t.panelBody.querySelector('[data-act="collect-save"]'),ue=t.panelBody.querySelector('[data-role="collect-feedback"]'),be=ve(t.panelBody,n),me=()=>{const P=f.trim().toLowerCase();return P?r.filter(x=>String(x.title||"").toLowerCase().includes(P)||x.channel&&String(x.channel).toLowerCase().includes(P)||String(x.url||"").toLowerCase().includes(P)):r},qe=()=>{ie.textContent=`${v.size} selected`,Z.textContent=`Save selected (${v.size})`,Z.disabled=v.size===0},re=()=>{J?.abort();const P=typeof AbortController=="function"?new AbortController:null;J=P;const x=me();de.innerHTML=x.map((T,ae)=>{const W=v.has(T.url),he=je(T.artwork),ge=[T.channel,T.duration].filter(Boolean).join(" · ")||we(T.url);return`
          <label class="browser-collect-item${W?" is-selected":""}" data-item-url="${I(T.url)}">
            <input type="checkbox" data-collect-check="${I(T.url)}"${W?" checked":""} />
            <div class="browser-collect-thumb" data-thumb-idx="${ae}">
              ${he?`<img data-relay-art="${I(he)}" alt="" hidden />`:""}
              <span class="browser-collect-thumb-ph">${I(we(T.url).slice(0,2).toUpperCase())}</span>
            </div>
            <div class="browser-collect-meta">
              <span class="browser-collect-title" title="${I(T.title)}">${I(T.title)}</span>
              <span class="browser-collect-sub">${I(ge)}</span>
            </div>
          </label>
        `}).join(""),qe();const K=P?.signal;for(const T of de.querySelectorAll("img[data-relay-art]")){const ae=T.getAttribute("data-relay-art");if(!ae)continue;const W={id:`browser-link:${_t(ae)}`,source:"browser",thumbnail:ae};ft(W,{priority:40,signal:K}).then(()=>{if(u||K?.aborted||!T.isConnected)return;const he=vt(W.thumbnail)?W.thumbnail.trim():"";if(he)return bt(T,he,{priority:40,signal:K}).then(()=>{if(u||K?.aborted||!T.isConnected)return;T.hidden=!1;const ge=T.parentElement?.querySelector(".browser-collect-thumb-ph");ge&&(ge.hidden=!0)})}).catch(()=>{})}};de.addEventListener("change",P=>{const x=P.target.closest("[data-collect-check]");if(!x)return;const K=x.dataset.collectCheck;x.checked?v.add(K):v.delete(K),x.closest(".browser-collect-item")?.classList.toggle("is-selected",x.checked),qe()}),U.addEventListener("input",()=>{f=U.value,re()}),t.panelBody.querySelector('[data-act="collect-all"]').addEventListener("click",()=>{for(const P of me())v.add(P.url);re()}),t.panelBody.querySelector('[data-act="collect-none"]').addEventListener("click",()=>{for(const P of me())v.delete(P.url);re()}),Z.addEventListener("click",async()=>{const P=r.filter(W=>v.has(W.url));if(!P.length)return;const x=be.resolve();if(!x.ok){ue.textContent=x.error;return}Z.disabled=!0;const K=!!t.panelBody.querySelector('[data-role="collect-bookmarks"]')?.checked;let T=0;for(const W of P){if(u)break;const he=W.kind==="audio"?"Music":"Video",ge=st({title:W.title,url:W.url,artwork:W.artwork||"",category:he});if(ge){if(Ze(ge),x.groupId&&ze(ge.id,x.groupId),K)try{const He=await _e({title:W.title,url:W.url,artwork:W.artwork||"",category:he});Array.isArray(He?.bookmarks)&&(m=He.bookmarks)}catch{}T+=1}}if(u)return;K&&_(),te.render(),x.groupId?(be.refreshOptions(x.groupId),w=x.groupId):w="",Z.disabled=!1;const ae=x.groupName?` into "${x.groupName}"`:"";ue.textContent=`Saved ${T} item${T===1?"":"s"} to Favorites${ae}.`}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{Q(),h.openFavorites?.(w)}),re()}async function se(e,{custom:r=!1,trigger:n=null}={}){if($===e&&!r){Q();return}const v=++V;if(H=n||(e==="collect"?t.collectOpen:e==="more"?t.moreOpen:t.saveOpen),$=e,z=e==="save"&&!!r,t.panelOverlay.hidden&&await fe(),!(u||v!==V||$!==e)){if(xe(!0),t.panelCard.classList.toggle("is-wide",e==="collect"||e==="filters"),e==="filters"){t.panelTitle.textContent="Shield Filters",t.panelBody.innerHTML='<p class="browser-save-loading" role="status">Loading filters…</p>',t.panelClose.focus();const f=()=>!u&&v===V&&$==="filters";try{const w=await(Ue?.catch(()=>Re())??Re());f()&&Xt(t.panelBody,w,f)}catch(w){f()&&(t.panelBody.querySelector('[role="status"]').textContent=w.message)}return}if(e==="more"){Ie(),t.panelBody.querySelector("button")?.focus?.();return}if(z){b=null,ee(),t.panelBody.querySelector("input, select, button")?.focus?.();return}t.panelTitle.textContent=e==="collect"?"Scan Page for Links":"Save to Favorites",t.panelBody.innerHTML=`<p class="browser-save-loading">${e==="collect"?"Scanning page links and thumbnails...":"Reading page details..."}</p>`;try{t.panelClose.focus()}catch{}try{e==="collect"?(q=(await ce({action:"collect"}))?.collected||null,!u&&v===V&&$==="collect"&&(Se(),t.panelBody.querySelector("input, select, button")?.focus?.())):(b=(await ce({action:"inspect"}))?.page||null,!u&&v===V&&$==="save"&&(ee(),t.panelBody.querySelector("input, select, button")?.focus?.()))}catch{!u&&v===V&&$===e&&(e==="collect"?(q=null,Se()):(b=null,ee()))}}}const te=Gt(t.startScreen,{onNavigate:e=>{ke(e)},onReturnToPage:()=>{N().url&&(ye().currentItem&&et(),Be=!1,y=!1,l(N()),A(!0))},onOpenAddUrl:e=>{se("save",{custom:!0,trigger:e})},onPinUrl:async e=>{const r=await _e(e);!u&&Array.isArray(r?.bookmarks)&&(m=r.bookmarks,_())},onUnpinBookmark:async e=>{const r=await rt(e);u||(m=r,_())},onReorderBookmarks:async e=>{await oe(e)},onRestoreDefaults:async()=>{const e=await ot();u||(m=e,_())},onOpenLibraryFavorites:e=>{h.openFavorites?.(e||"")},getBookmarks:()=>m,getBrowserState:N});t.back.addEventListener("click",()=>{ce({action:"back"}).catch(()=>{})}),t.forward.addEventListener("click",()=>{ce({action:"forward"}).catch(()=>{})}),t.reload.addEventListener("click",()=>{const e=N().loading?"stop":"reload";ce({action:e}).catch(()=>{})});function Pe(){u||(Q({restoreFocus:!1}),Be=!0,y=!0,te.render(),l(N()),A(!0))}Ke=Pe,t.home.addEventListener("click",Pe),t.addressForm.addEventListener("submit",e=>{e.preventDefault(),ke(t.addressInput.value)}),t.adblock.addEventListener("click",()=>{const e=N().adblock===!1;ce({action:"adblock",enabled:e}).catch(()=>{})}),t.adblock.addEventListener("contextmenu",e=>{e.preventDefault(),se("filters",{trigger:t.adblock})}),t.collectOpen.addEventListener("click",()=>{se("collect")}),t.saveOpen.addEventListener("click",()=>{const e=N();se("save",{custom:y||!e.url})}),t.moreOpen.addEventListener("click",()=>{se("more")}),t.panelClose.addEventListener("click",Q);let Ae=!1;t.panelOverlay.addEventListener("pointerdown",e=>{Ae=e.target!==t.panelOverlay}),t.panelOverlay.addEventListener("mousedown",e=>{Ae=e.target!==t.panelOverlay}),t.panelOverlay.addEventListener("click",e=>{const r=Ae;Ae=!1,e.target===t.panelOverlay&&!r&&Q()});const R=async e=>{if(u)return;const r=e.target.closest('[data-act="pin-current"]');if(r){const f=N();if(y||!f.url){se("save",{custom:!0,trigger:r});return}const w=lt(f.url);if(!w)return;try{const U=await _e({title:f.title||we(w),url:w,artwork:f.artwork||f.favicon||"",category:"Web"});!u&&Array.isArray(U?.bookmarks)&&(m=U.bookmarks,_(),C(`Pinned "${U.bookmark?.title||we(w)}" to top shortcuts bar.`))}catch(U){C(U?.message||"Could not pin page.",!0)}return}const n=e.target.closest("[data-bm-url]");if(n){ke(n.dataset.bmUrl);return}const v=e.target.closest("[data-bm-remove]");if(v){const f=v.dataset.bmRemove;rt(f).then(w=>{u||(m=w,_())}).catch(()=>{})}};t.bookmarksBar.addEventListener("click",R);let ne="";const $e=()=>{for(const e of t.bookmarksBar.querySelectorAll(".browser-bm-chip.is-dragging, .browser-bm-chip.is-drop-before, .browser-bm-chip.is-drop-after"))e.classList.remove("is-dragging","is-drop-before","is-drop-after")},le=e=>{const r=e.target.closest(".browser-bm-chip[data-bm-id]");if(!r||e.target.closest("[data-bm-remove]")){e.preventDefault();return}ne=r.dataset.bmId||"",r.classList.add("is-dragging"),e.dataTransfer&&(e.dataTransfer.effectAllowed="move",e.dataTransfer.setData("text/plain",ne))},Te=e=>{if(!ne)return;const r=e.target.closest(".browser-bm-chip[data-bm-id]");if(!r||r.dataset.bmId===ne)return;e.preventDefault(),e.dataTransfer&&(e.dataTransfer.dropEffect="move");const n=r.getBoundingClientRect(),v=e.clientX-n.left>n.width/2;for(const f of t.bookmarksBar.querySelectorAll(".browser-bm-chip.is-drop-before, .browser-bm-chip.is-drop-after"))f!==r&&f.classList.remove("is-drop-before","is-drop-after");r.classList.toggle("is-drop-before",!v),r.classList.toggle("is-drop-after",v)},o=e=>{if(!ne)return;const r=e.target.closest(".browser-bm-chip[data-bm-id]"),n=ne;ne="";const v=!!r?.classList.contains("is-drop-after");if($e(),!r||r.dataset.bmId===n)return;e.preventDefault();const f=wt(m,n,r.dataset.bmId,{after:v});f&&oe(f)},s=()=>{ne="",$e()},d=e=>{if(!e.altKey||e.key!=="ArrowLeft"&&e.key!=="ArrowRight")return;const r=e.target.closest(".browser-bm-chip[data-bm-id]");if(!r)return;const n=r.dataset.bmId,v=e.key==="ArrowRight"?1:-1,f=gt(m,n,v);if(!f)return;e.preventDefault();const w=f.list[f.index];C(`Moved "${w.title}" to position ${f.index+1} of ${f.list.length}.`),oe(f.list,{focusSelector:".browser-bm-open",movedId:n})};t.bookmarksBar.addEventListener("dragstart",le),t.bookmarksBar.addEventListener("dragover",Te),t.bookmarksBar.addEventListener("drop",o),t.bookmarksBar.addEventListener("dragend",s),t.bookmarksBar.addEventListener("keydown",d);const g=e=>{if(!(u||!$)){if(e.key==="Escape")e.preventDefault(),Q();else if(e.key==="Tab"&&!t.panelOverlay.hidden){const r=[...t.panelCard.querySelectorAll("button, input, textarea, select, a[href]")].filter(f=>!f.disabled&&!f.hidden&&f.getClientRects().length),n=r[0],v=r.at(-1);(!r.includes(document.activeElement)||document.activeElement===(e.shiftKey?n:v))&&(e.preventDefault(),(e.shiftKey?v:n)?.focus())}}};document.addEventListener("keydown",g);const c=()=>A();window.addEventListener("resize",c);let i=null;typeof ResizeObserver=="function"&&(i=new ResizeObserver(()=>A()),i.observe(t.viewport));let p=null;if(typeof MutationObserver=="function"&&document.body){const e=new WeakSet,r=()=>{for(const f of document.body.children||[])e.has(f)||f.matches?.(".drop-hint, .persistence-notice, .favorite-undo-toast, .category-menu")&&(e.add(f),p.observe(f,{attributes:!0,attributeFilter:["hidden"]}))};p=new MutationObserver(()=>{r(),Ce()}),p.observe(document.body,{childList:!0});const n=document.getElementById("modal-host");n&&p.observe(n,{childList:!0});const v=document.getElementById("app");v&&p.observe(v,{childList:!0,attributes:!0,attributeFilter:["class"]}),r()}const S=()=>Ce();document.addEventListener("toggle",S,!0);const E=zt(t.panelBody),M=Ut(e=>l(e)),G=Oe("favorites-change",()=>{u||(O(),y&&te.render())}),D=Oe(Mt,()=>{u||y&&te.render()}),B=Oe("mode-change",e=>{e!=="browser"&&k()});function k(){u||(u=!0,V+=1,J?.abort(),J=null,H=null,Ne=null,Ke=null,te.destroy(),at(!1),E(),M(),G(),D(),B(),t.bookmarksBar.removeEventListener("click",R),t.bookmarksBar.removeEventListener("dragstart",le),t.bookmarksBar.removeEventListener("dragover",Te),t.bookmarksBar.removeEventListener("drop",o),t.bookmarksBar.removeEventListener("dragend",s),t.bookmarksBar.removeEventListener("keydown",d),document.removeEventListener("keydown",g),window.removeEventListener("resize",c),document.removeEventListener("toggle",S,!0),i?.disconnect(),p?.disconnect(),ce({action:"bounds",left:0,top:0,width:0,height:0,viewport_w:0,viewport_h:0,visible:!1}).catch(()=>{}))}Ne=k,at(!0),Ce(),Nt().then(e=>{u||(m=e,_())}).catch(()=>{}),Ht().then(e=>{u||(h?.url?(Be=!1,y=!1,l(e),ke(h.url)):e.url&&!Be?(y=!1,l(e),A(!0)):(y=!0,te.render(),l(e),A(!0)))}).catch(()=>{u||(y=!0,te.render(),l(N()),A(!0))})}export{zt as bindFullscreenButtons,rr as renderBrowser};
