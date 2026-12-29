import{Ci as it,Ii as ht,L as Ve,Oi as ct,Si as dt,So as je,V as wt,Y as Fe,_ as me,a as Ke,aa as gt,di as yt,la as kt,ta as St,vn as $t,xo as Ye}from"./state-BzzsMhdm.js";import{$ as Qe,nt as Bt,rt as Lt,ut as Ct}from"./index-CjePGI_E.js";import{A as Ue,D as At,E as xt,N as qt,O as Ae,P as Et,S as He,T as ut,b as It,v as Ft,w as We,x as Xe}from"./mpv-client-UwLnGmO5.js";import{A as pt,B as Tt,E as bt,G as ye,H as Ze,I as Je,K as ft,M as et,N as Ge,P as Me,S as vt,_ as M,c as X,f as tt,h as Ot,j as Rt,k as rt,m as Mt,w as at,z as Pt}from"./sources-DSKfbgLr.js";var ot="worldmedia.browser.dashboard.view",st="worldmedia.browser.dashboard.sort",_t=["web-youtube","web-soundcloud","web-bandcamp","web-mixcloud","web-twitch","web-somafm","web-radioparadise","web-pluto","web-tubi"];function q(o){return String(o??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function xe(o){try{return new URL(o).hostname.replace(/^www\./,"")}catch{return String(o||"")}}function Pe(o){return ft(o)}function nt(o,y,b){try{const A=globalThis.localStorage?.getItem?.(o);return b.includes(A)?A:y}catch{return y}}function lt(o,y){try{globalThis.localStorage?.setItem?.(o,y)}catch{}}function Dt(o,{onNavigate:y,onReturnToPage:b,onOpenAddUrl:A,onPinUrl:k,onUnpinBookmark:S,onReorderBookmarks:U,onRestoreDefaults:se,onOpenLibraryFavorites:ce,getBookmarks:Z,getBrowserState:ne}){let g="",Se="",J=nt(st,"order",["order","az","site"]),j=nt(ot,"cards",["cards","compact"]),t=!1;const B=new Set;let D=null,he="",we="",de=!1;o.innerHTML=`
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
  `;const i={returnBar:o.querySelector('[data-role="dash-return"]'),returnText:o.querySelector('[data-role="dash-return-text"]'),pinned:o.querySelector('[data-role="dash-pinned"]'),restoreBtn:o.querySelector('[data-dash-act="restore-defaults"]'),chips:o.querySelector('[data-role="dash-chips"]'),listNew:o.querySelector('[data-dash-act="list-new"]'),listRename:o.querySelector('[data-dash-act="list-rename"]'),listDelete:o.querySelector('[data-dash-act="list-delete"]'),listForm:o.querySelector('[data-role="dash-list-form"]'),listInput:o.querySelector('[data-role="dash-list-input"]'),listSubmit:o.querySelector('[data-role="dash-list-submit"]'),search:o.querySelector('[data-role="dash-search"]'),sort:o.querySelector('[data-role="dash-sort"]'),viewCards:o.querySelector('[data-dash-view="cards"]'),viewCompact:o.querySelector('[data-dash-view="compact"]'),selectBtn:o.querySelector('[data-dash-act="toggle-select"]'),bulkBar:o.querySelector('[data-role="dash-bulk"]'),bulkCount:o.querySelector('[data-role="dash-bulk-count"]'),bulkGroup:o.querySelector('[data-role="dash-bulk-group"]'),feedback:o.querySelector('[data-role="dash-feedback"]'),items:o.querySelector('[data-role="dash-items"]'),favsSub:o.querySelector('[data-role="dash-favs-sub"]')};i.sort.value=J;function L(a){we=String(a||"").trim(),i.feedback.textContent=we,i.feedback.hidden=!we}function ue(){const a=me(),{names:s}=St();return $t(a.favorites,{...a.settings,favoritesSort:"manual"}).filter(u=>u?.id&&vt(u)&&ye(u)).map(u=>gt(u,s))}function $e(a,s){let u=a;g===":none"?u=u.filter(c=>s.groupsOf(c.id).length===0):g&&s.has(g)&&(u=u.filter(c=>s.inGroup(c.id,g)));const v=Se.trim().toLowerCase();return v&&(u=u.filter(c=>{const n=s.namesOf(c.id).join(" ");return`${c.title} ${c.originalTitle||""} ${ye(c)} ${n}`.toLowerCase().includes(v)})),J==="az"?u=[...u].sort((c,n)=>String(c.title||"").localeCompare(String(n.title||""),void 0,{sensitivity:"base",numeric:!0})):J==="site"&&(u=[...u].sort((c,n)=>{const p=xe(ye(c)).localeCompare(xe(ye(n)),void 0,{sensitivity:"base"});return p!==0?p:String(c.title||"").localeCompare(String(n.title||""),void 0,{sensitivity:"base",numeric:!0})})),u}function K(){const a=ne(),s=!!a?.url;if(i.returnBar.hidden=!s,!s)return;const u=a.media_title||a.title||xe(a.url),v=a.playing_audio?"Playing in background: ":"Open page: ";i.returnText.textContent=`${v}${u}`,i.returnBar.classList.toggle("is-playing",!!a.playing_audio)}let ee=null,qe="",te=null;const le=new Map;function Be(a,s,u,v=""){const c=document.createElement("img");c.alt="",c.decoding="async",c.referrerPolicy="no-referrer",a.appendChild(c),it(c,s,{priority:40,signal:u}).then(()=>{!de&&!u?.aborted&&c.isConnected&&a.classList.add("has-img")}).catch(()=>{v&&le.get(v)===s&&le.delete(v),c.remove()})}function W(a,{id:s,url:u,rawArt:v,item:c=null},n){if(!a?.isConnected||n?.aborted)return;const p=c?yt(c):"";if(p&&ht(p)){Be(a,p,n);return}const m=`${s||""}\0${u||""}\0${v||""}`,x=le.get(m);if(x){Be(a,x,n,m);return}const I={id:s||`browser-dash:${u||v}`,source:"browser",stream_url:u||"",source_url:u||"",thumbnail:v||""};ct(I,{priority:40,signal:n}).then(()=>{if(de||n?.aborted||!a?.isConnected)return;const _=dt(I.thumbnail)?I.thumbnail.trim():"";_&&(le.size>=400&&le.delete(le.keys().next().value),le.set(m,_),Be(a,_,n,m))}).catch(()=>{})}function G(){const a=Z()||[],s=new Set(a.map(n=>n.id)),u=_t.some(n=>!s.has(n));i.restoreBtn.hidden=!u;const v=a.map(n=>`${n.id}	${n.title}	${n.url}	${n.artwork||""}	${n.category||""}`).join(`
`);if(v===qe&&i.pinned.children.length>0)return;if(qe=v,ee?.abort(),ee=null,!a.length){i.pinned.innerHTML='<p class="browser-dash-empty-inline">No pinned shortcuts yet. Click <strong>Restore starter sites</strong> or pin any favorite below.</p>';return}i.pinned.innerHTML=a.map(n=>`
      <div class="browser-pinned-tile" data-bm-id="${q(n.id)}" draggable="true">
        <button class="browser-pinned-open" type="button" data-bm-url="${q(n.url)}" title="${q(n.url)} (drag or Alt+Left/Right to reorder)">
          <span class="browser-pinned-badge" style="--ph-hue:${je(n.title||n.url)}"><span class="browser-pinned-initials">${q(Ye(n.title||xe(n.url)))}</span></span>
          <span class="browser-pinned-meta">
            <span class="browser-pinned-title">${q(n.title)}</span>
            <span class="browser-pinned-host">${q(n.category||xe(n.url))}</span>
          </span>
        </button>
        <button class="browser-pinned-unpin" type="button" data-bm-remove="${q(n.id)}" aria-label="Unpin ${q(n.title)}" title="Unpin from top bar">×</button>
      </div>
    `).join("");const c=new AbortController;ee=c;for(let n=0;n<a.length;n+=1){const p=a[n],m=i.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape?CSS.escape(p.id):p.id}"] .browser-pinned-badge`);!m||!p.url||W(m,{id:`browser-pin:${p.id}`,url:p.url,rawArt:Ge(p.artwork)},c.signal)}}function Oe(a,s){const{counts:u,none:v}=At(a);g&&g!==":none"&&!s.has(g)&&(g=""),g===":none"&&(s.groups.length===0||v===0)&&(g="");const c=m=>m>0?` <span class="category-chip-count">${m}</span>`:"",n=[`<button class="chip category-chip${g===""?" is-active":""}" type="button" data-dash-cat="" aria-pressed="${g===""}">All Web${c(a.length)}</button>`,...s.groups.map(m=>{const x=u.get(m.id)||0,I=g===m.id;return`<button class="chip category-chip${I?" is-active":""}${x===0?" is-empty":""}" type="button" data-dash-cat="${q(m.id)}" aria-pressed="${I}" title="${q(m.name)}">${q(m.name)}${c(x)}</button>`})];if(s.groups.length>0&&(v>0||g===":none")){const m=g===Xe;n.push(`<button class="chip category-chip${m?" is-active":""}${v===0?" is-empty":""}" type="button" data-dash-cat="${Xe}" aria-pressed="${m}">Uncategorized${c(v)}</button>`)}i.chips.innerHTML=n.join("");const p=!!(g&&g!==":none"&&s.has(g));i.listRename.hidden=!p,i.listDelete.hidden=!p,i.listNew.disabled=s.groups.length>=50||s.locked}function Le(a,s){const u=new Set(a.map(c=>c.id));for(const c of[...B])u.has(c)||B.delete(c);if(i.selectBtn.setAttribute("aria-pressed",t?"true":"false"),i.selectBtn.classList.toggle("is-on",t),i.bulkBar.hidden=!t,!t)return;i.bulkCount.textContent=`${B.size} selected`;const v=i.bulkGroup.value;s.groups.length===0?i.bulkGroup.innerHTML='<option value="">(Create a category first)</option>':(i.bulkGroup.innerHTML=s.groups.map(c=>`<option value="${q(c.id)}">${q(c.name)}</option>`).join(""),s.groups.some(c=>c.id===v)&&(i.bulkGroup.value=v))}function Re(a,s){D?.abort(),D=null,te?.disconnect(),te=null;const u=Z()||[],v=new Map(u.map(p=>[Pe(p.url),p]));if(i.viewCards.setAttribute("aria-pressed",j==="cards"?"true":"false"),i.viewCompact.setAttribute("aria-pressed",j==="compact"?"true":"false"),i.viewCards.classList.toggle("is-on",j==="cards"),i.viewCompact.classList.toggle("is-on",j==="compact"),i.items.className=`browser-dash-items ${j==="compact"?"is-compact":"is-cards"}`,a.length===0){const[p,m]=Se.trim()?["No saved web pages match your search","Try a different word or domain, or choose another category."]:g?["No saved web pages in this category yet","Use the Categories button on any favorite or Scan page while browsing."]:["No saved web favorites yet","Open a site above and click Favorite (or Scan page on a playlist/channel) to build your dashboard."];i.items.innerHTML=`<div class="browser-dash-empty"><strong class="browser-dash-empty-title">${q(p)}</strong><span class="browser-dash-empty-text">${q(m)}</span></div>`;return}const c=document.createDocumentFragment(),n=[];for(const p of a){const m=ye(p),x=xe(m),I=s.namesOf(p.id),_=v.get(Pe(m)),T=B.has(p.id),h=Ge(p._extra?.artworkUrl||p.thumbnail),e=document.createElement("article");e.className=`browser-fav-card${T?" is-selected":""}`,e.dataset.favId=p.id;const r=I.length?I.map(l=>`<span class="browser-fav-tag">${q(l)}</span>`).join(""):'<span class="browser-fav-tag is-none">Uncategorized</span>';e.innerHTML=`
        ${t?`<label class="browser-fav-check"><input type="checkbox" data-fav-select="${q(p.id)}"${T?" checked":""} aria-label="Select ${q(p.title)}" /></label>`:""}
        <button class="browser-fav-open" type="button" data-fav-open="${q(m)}" title="${q(m)}">
          <span class="browser-fav-thumb" style="--ph-hue:${je(p.title||x)}">
            <span class="browser-fav-initials">${q(Ye(p.title||x))}</span>
          </span>
          <span class="browser-fav-body">
            <span class="browser-fav-title">${q(p.title||x)}</span>
            <span class="browser-fav-host">${q(x)}</span>
            <span class="browser-fav-tags">${r}</span>
          </span>
        </button>
        <div class="browser-fav-actions">
          <button class="browser-fav-act" type="button" data-fav-lists="${q(p.id)}" aria-haspopup="menu" aria-expanded="false" title="${I.length?q(`Categories: ${I.join(", ")}`):"Add to Favorites categories"}">Categories</button>
          <button class="browser-fav-act${_?" is-pinned":""}" type="button" data-fav-pin="${q(p.id)}" aria-pressed="${!!_}" title="${_?"Unpin from top shortcuts bar":"Pin to top shortcuts bar"}">${_?"Pinned":"Pin"}</button>
          <button class="browser-fav-act" type="button" data-fav-rename="${q(p.id)}" title="Rename">Rename</button>
          <button class="browser-fav-act is-remove" type="button" data-fav-remove="${q(p.id)}" aria-label="Remove ${q(p.title)} from Favorites" title="Remove from Favorites">×</button>
        </div>
      `,(h||m)&&n.push({card:e,thumbEl:e.querySelector(".browser-fav-thumb"),id:p.id,url:m,rawArt:h,item:p}),c.appendChild(e)}if(i.items.replaceChildren(c),n.length>0){const p=new AbortController;D=p;const m=Math.min(n.length,24);for(let x=0;x<m;x+=1)W(n[x].thumbEl,n[x],p.signal);if(n.length>m)if(typeof IntersectionObserver=="function"){const x=new IntersectionObserver(I=>{for(const _ of I){if(!_.isIntersecting)continue;x.unobserve(_.target);const T=_.target.__dashArtSpec;delete _.target.__dashArtSpec,T&&!p.signal.aborted&&W(T.thumbEl,T,p.signal)}},{rootMargin:"800px 0px"});te=x;for(let I=m;I<n.length;I+=1)n[I].card.__dashArtSpec=n[I],x.observe(n[I].card)}else for(let x=m;x<n.length;x+=1)W(n[x].thumbEl,n[x],p.signal)}}function C(){if(de)return;K(),G();const a=Ae(),s=ue(),u=$e(s,a);i.favsSub.textContent=s.length?`${s.length} saved web page${s.length===1?"":"s"} across ${a.groups.length} ${a.groups.length===1?"category":"categories"} · shared with Library and Tuner.`:"Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.",Oe(s,a),Le(u,a),Re(u,a)}function Ee(a){const s=Ae();he=a,i.listForm.hidden=!1,i.listSubmit.textContent=a==="rename"?"Save":"Add",i.listInput.value=a==="rename"?s.nameOf(g):"",i.listInput.focus(),i.listInput.select()}function ge(){he="",i.listForm.hidden=!0,i.listInput.value=""}i.listForm.addEventListener("submit",a=>{if(a.preventDefault(),he==="rename"){const u=Et(g,i.listInput.value);if(!u.ok){L(u.error);return}ge(),L("List renamed."),C();return}const s=ut(i.listInput.value);if(!s.ok){L(s.error);return}g=s.group.id,ge(),L(`Created list "${s.group.name}".`),C()}),i.search.addEventListener("input",()=>{Se=i.search.value,C()}),i.sort.addEventListener("change",()=>{J=i.sort.value,lt(st,J),C()}),o.addEventListener("click",async a=>{const s=a.target.closest("[data-dash-view]");if(s){j=s.dataset.dashView==="compact"?"compact":"cards",lt(ot,j),C();return}const u=a.target.closest("[data-dash-cat]");if(u){g=u.dataset.dashCat||"",ge(),L(""),C();return}const v=a.target.closest("[data-bm-url]");if(v){y?.(v.dataset.bmUrl);return}const c=a.target.closest("[data-bm-remove]");if(c){await S?.(c.dataset.bmRemove),C();return}const n=a.target.closest("[data-fav-open]");if(n){if(t){const h=n.closest("[data-fav-id]")?.dataset.favId;h&&(B.has(h)?B.delete(h):B.add(h),C());return}y?.(n.dataset.favOpen);return}const p=a.target.closest("[data-fav-lists]");if(p){a.stopPropagation();const h=p.dataset.favLists,e=ue().find(r=>r.id===h);e&&Lt(p,null,e);return}const m=a.target.closest("[data-fav-pin]");if(m){a.stopPropagation();const h=m.dataset.favPin,e=ue().find(d=>d.id===h);if(!e)return;const r=ye(e),l=(Z()||[]).find(d=>Pe(d.url)===Pe(r));l?(await S?.(l.id),L(`Unpinned "${e.title}" from the top bar.`)):(await k?.({title:e.title,url:r,artwork:e._extra?.artworkUrl||e.thumbnail||"",category:"Web"}),L(`Pinned "${e.title}" to the top bar.`)),C();return}const x=a.target.closest("[data-fav-rename]");if(x){a.stopPropagation();const h=x.dataset.favRename,e=ue().find(d=>d.id===h);if(!e||typeof globalThis.prompt!="function")return;const r=globalThis.prompt("Rename favorite:",e.title||"");if(r==null)return;const l=Ft(e.id,r);l.ok?L("Favorite renamed."):L(l.error||"Could not rename favorite."),C();return}const I=a.target.closest("[data-fav-remove]");if(I){a.stopPropagation();const h=I.dataset.favRemove;Ve(h),B.delete(h),L("Removed from Favorites."),C();return}const _=a.target.closest("[data-dash-act]");if(!_)return;const T=_.dataset.dashAct;if(T==="return-page"){b?.();return}if(T==="add-url"){A?.(_);return}if(T==="restore-defaults"){await se?.(),L("Starter shortcuts restored."),C();return}if(T==="open-library-favs"){ce?.(g);return}if(T==="list-new"){Ee("create");return}if(T==="list-rename"){Ee("rename");return}if(T==="list-cancel"){ge();return}if(T==="list-delete"){const h=Ae().nameOf(g);if(!h||typeof globalThis.confirm=="function"&&!globalThis.confirm(`Delete the category "${h}"? Its saved web pages will stay in All Web Favorites.`))return;const e=xt(g);e.ok?(g="",L(`Deleted category "${h}". Its favorites were kept.`)):L(e.error),C();return}if(T==="toggle-select"){t=!t,t||B.clear(),L(""),C();return}if(T==="bulk-all"){const h=Ae();for(const e of $e(ue(),h))B.add(e.id);C();return}if(T==="bulk-clear"){B.clear(),C();return}if(T==="bulk-add"){const h=i.bulkGroup.value;if(!h||B.size===0)return;let e=0;for(const l of B){const d=He(l,h);d.ok&&d.changed!==!1&&(e+=1)}const r=Ae().nameOf(h);L(e?`Added ${e} item${e===1?"":"s"} to "${r}".`:`Selected items are already in "${r}".`),C();return}if(T==="bulk-remove-group"){const h=i.bulkGroup.value;if(!h||B.size===0)return;let e=0;for(const l of B){const d=qt(l,h);d.ok&&d.changed!==!1&&(e+=1)}const r=Ae().nameOf(h);L(`Removed ${e} item${e===1?"":"s"} from "${r}".`),C();return}if(T==="bulk-delete"){if(B.size===0)return;const h=B.size;if(typeof globalThis.confirm=="function"&&!globalThis.confirm(`Remove ${h} selected web favorite${h===1?"":"s"} from Favorites?`))return;for(const e of[...B])Ve(e);B.clear(),L(`Removed ${h} favorite${h===1?"":"s"}.`),C()}}),o.addEventListener("change",a=>{const s=a.target.closest("[data-fav-select]");if(!s)return;const u=s.dataset.favSelect;s.checked?B.add(u):B.delete(u),C();for(const v of o.querySelectorAll("[data-fav-select]"))if(v.dataset.favSelect===u){v.focus({preventScroll:!0});break}});let Y="";const Ie=()=>{for(const a of i.pinned.querySelectorAll(".browser-pinned-tile.is-dragging, .browser-pinned-tile.is-drop-before, .browser-pinned-tile.is-drop-after"))a.classList.remove("is-dragging","is-drop-before","is-drop-after")};return i.pinned.addEventListener("dragstart",a=>{const s=a.target.closest(".browser-pinned-tile[data-bm-id]");if(!s||a.target.closest("[data-bm-remove]")){a.preventDefault();return}Y=s.dataset.bmId||"",s.classList.add("is-dragging"),a.dataTransfer&&(a.dataTransfer.effectAllowed="move",a.dataTransfer.setData("text/plain",Y))}),i.pinned.addEventListener("dragover",a=>{if(!Y)return;const s=a.target.closest(".browser-pinned-tile[data-bm-id]");if(!s||s.dataset.bmId===Y)return;a.preventDefault(),a.dataTransfer&&(a.dataTransfer.dropEffect="move");const u=s.getBoundingClientRect(),v=a.clientX-u.left>u.width/2;for(const c of i.pinned.querySelectorAll(".browser-pinned-tile.is-drop-before, .browser-pinned-tile.is-drop-after"))c!==s&&c.classList.remove("is-drop-before","is-drop-after");s.classList.toggle("is-drop-before",!v),s.classList.toggle("is-drop-after",v)}),i.pinned.addEventListener("drop",a=>{if(!Y)return;const s=a.target.closest(".browser-pinned-tile[data-bm-id]"),u=Y;Y="";const v=!!s?.classList.contains("is-drop-after");if(Ie(),!s||s.dataset.bmId===u)return;a.preventDefault();const c=pt(Z()||[],u,s.dataset.bmId,{after:v});c&&U?.(c)}),i.pinned.addEventListener("dragend",()=>{Y="",Ie()}),i.pinned.addEventListener("keydown",a=>{if(!a.altKey||a.key!=="ArrowLeft"&&a.key!=="ArrowRight")return;const s=a.target.closest(".browser-pinned-tile[data-bm-id]");if(!s)return;const u=s.dataset.bmId,v=a.key==="ArrowRight"?1:-1,c=bt(Z()||[],u,v);if(!c)return;a.preventDefault();const n=c.list[c.index];L(`Moved "${n.title}" to position ${c.index+1} of ${c.list.length}.`),Promise.resolve(U?.(c.list)).finally(()=>{i.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape?CSS.escape(u):u}"] .browser-pinned-open`)?.focus?.({preventScroll:!0})})}),{render:C,refreshReturnBar:K,destroy(){de=!0,Bt({restoreFocus:!1}),D?.abort(),D=null,te?.disconnect(),te=null,ee?.abort(),ee=null}}}var De=null,ze=null,ke=!0,Te="__new__";Fe(Ct,()=>{ke=!0,ze?.()});function mt(o,y){for(const b of o.querySelectorAll("[data-fullscreen-mode]"))b.setAttribute("aria-pressed",String(b.dataset.fullscreenMode===y))}function Nt(o){const y=k=>mt(o,k.browserVideoFullscreen),b=k=>{const S=k.target.dataset?.fullscreenMode;S&&(S===me().settings.browserVideoFullscreen?Ze(S):wt({browserVideoFullscreen:S}))};o.addEventListener("click",b);const A=Fe("settings-change",y);return y(me().settings),Ze(me().settings.browserVideoFullscreen),()=>{o.removeEventListener("click",b),A()}}function R(o){return String(o??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function ve(o){try{return new URL(o).hostname.replace(/^www\./,"")}catch{return String(o||"")}}function oe(o){return ft(o)}function Ut(o){if(!o)return!1;if(o.querySelector(".modal-backdrop, .category-menu, .layout-popover"))return!0;const y=o.getElementById?.("app");if(y?.classList?.contains("has-video")&&!y.classList.contains("is-mpv")||o.querySelector(".drop-hint:not([hidden]), .persistence-notice:not([hidden]), .favorite-undo-toast:not([hidden])"))return!0;try{if(o.querySelector("[popover]:popover-open"))return!0}catch{}return!1}function Ne(o=""){const y=Ue();return[`<option value=""${o===""?" selected":""}>All Favorites (uncategorized)</option>`,...y.map(b=>`<option value="${R(b.id)}"${o===b.id?" selected":""}>${R(b.name)}</option>`),`<option value="${Te}"${o===Te?" selected":""}>+ New category...</option>`].join("")}function Ht(o,y){if(!o)return{ok:!0,groupId:"",groupName:""};if(o!==Te){const S=Ue().find(U=>U.id===o);return S?{ok:!0,groupId:S.id,groupName:S.name}:{ok:!0,groupId:"",groupName:""}}const b=We(y||"").slice(0,40);if(!b)return{ok:!1,error:"Enter a name for the new category."};const A=Ue().find(S=>S.name.toLowerCase()===b.toLowerCase());if(A)return{ok:!0,groupId:A.id,groupName:A.name};const k=ut(b);return!k?.ok||!k.group?.id?{ok:!1,error:k?.error||"Could not create category."}:{ok:!0,groupId:k.group.id,groupName:k.group.name}}function Wt(o){const y=oe(o);return y?me().favorites.some(b=>vt(b)&&oe(ye(b))===y):!1}function Kt(o,y={}){De?.();let b=!1,A=[],k=!y?.url&&(ke||!M().url),S="",U=!1,se=0,ce=null,Z=null,ne=!1,g="",Se="",J=null,j=null;o.innerHTML=`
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
          <button class="browser-pill-btn is-on" type="button" data-act="adblock" aria-pressed="true" title="Block third-party ad networks, trackers, and spam popups">
            <span data-role="shield-label">Shield</span>
          </button>
          <button class="browser-pill-btn" type="button" data-act="collect-open" title="Scan this webpage for video, audio, and playlist links to save to Favorites">
            Scan page
          </button>
          <button class="browser-pill-btn browser-save-btn" type="button" data-act="save-open" title="Save this page to Web Favorites or pin to the top shortcuts bar">
            <span data-role="fav-btn-label">☆ Favorite</span>
          </button>
          <button class="browser-tool-btn" type="button" data-act="more-open" aria-label="Browser options" title="Browser options (cookies, starter shortcuts, custom URL)" aria-haspopup="dialog">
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
  `;const t={back:o.querySelector('[data-act="back"]'),forward:o.querySelector('[data-act="forward"]'),reload:o.querySelector('[data-act="reload"]'),home:o.querySelector('[data-act="home"]'),addressForm:o.querySelector('[data-role="address-form"]'),addressInput:o.querySelector('[data-role="address-input"]'),adblock:o.querySelector('[data-act="adblock"]'),shieldLabel:o.querySelector('[data-role="shield-label"]'),collectOpen:o.querySelector('[data-act="collect-open"]'),saveOpen:o.querySelector('[data-act="save-open"]'),favBtnLabel:o.querySelector('[data-role="fav-btn-label"]'),moreOpen:o.querySelector('[data-act="more-open"]'),bookmarksBar:o.querySelector('[data-role="bookmarks-bar"]'),statusLine:o.querySelector('[data-role="status-line"]'),viewport:o.querySelector('[data-role="viewport"]'),startScreen:o.querySelector('[data-role="start-screen"]'),previewLayer:o.querySelector('[data-role="preview-layer"]'),previewImg:o.querySelector('[data-role="preview-img"]'),previewCaption:o.querySelector('[data-role="preview-caption"]'),panelOverlay:o.querySelector('[data-role="panel-overlay"]'),panelCard:o.querySelector('[data-role="panel-card"]'),panelTitle:o.querySelector('[data-role="panel-title"]'),panelBody:o.querySelector('[data-role="panel-body"]'),panelClose:o.querySelector('[data-act="panel-close"]')};function B(e,r=!1){const l=String(e||"").trim();t.statusLine.textContent=l,t.statusLine.classList.toggle("is-error",!!(r&&l)),t.statusLine.hidden=!l,L()}function D(){const e=A.map(l=>`
      <span class="browser-bm-chip" data-bm-id="${R(l.id)}" draggable="true">
        <button class="browser-bm-open" type="button" data-bm-url="${R(l.url)}" title="${R(l.url)} (drag or Alt+Left/Right to reorder)">${R(l.title)}</button>
        <button class="browser-bm-del" type="button" data-bm-remove="${R(l.id)}" aria-label="Unpin ${R(l.title)}" title="Unpin shortcut">×</button>
      </span>
    `).join(""),r=k||!M().url?"Add a shortcut to the top bar":"Pin the current page to the top shortcuts bar";t.bookmarksBar.innerHTML=`${e}<button class="browser-bm-add" type="button" data-act="pin-current" title="${R(r)}" aria-label="${R(r)}">+ Pin</button>`,G.render()}let he=0;async function we(e,{focusSelector:r="",movedId:l=""}={}){if(!Array.isArray(e)||!e.length)return;const d=A,f=++he;A=e,D(),r&&l&&t.bookmarksBar.querySelector(`[data-bm-id="${CSS?.escape?CSS.escape(l):l}"] ${r}`)?.focus?.({preventScroll:!0});try{const w=await Rt(e.map(O=>O.id));!b&&f===he&&Array.isArray(w)&&w.length&&(A=w,D(),r&&l&&t.bookmarksBar.querySelector(`[data-bm-id="${CSS?.escape?CSS.escape(l):l}"] ${r}`)?.focus?.({preventScroll:!0}))}catch(w){!b&&f===he&&(A=d,D(),B(w?.message||"Could not save pin order.",!0))}}function de(e=M()){const r=!k&&!!e?.url&&Wt(e.url);t.favBtnLabel.textContent=r?"★ Favorited":"☆ Favorite",t.saveOpen.classList.toggle("is-fav",r),t.saveOpen.setAttribute("aria-pressed",r?"true":"false"),t.collectOpen.disabled=k||!e?.url,t.home.classList.toggle("is-active",k),t.home.setAttribute("aria-pressed",k?"true":"false")}function i(e){if(b||!e)return;t.back.disabled=!e.can_go_back,t.forward.disabled=!e.can_go_forward,t.reload.title=e.loading?"Stop loading":"Reload",t.reload.setAttribute("aria-label",e.loading?"Stop loading":"Reload"),document.activeElement!==t.addressInput&&(t.addressInput.value=k?"":e.url||"");const r=e.adblock!==!1;t.adblock.classList.toggle("is-on",r),t.adblock.setAttribute("aria-pressed",r?"true":"false");const l=Number(e.blocked_count)||0;t.shieldLabel.textContent=r&&l>0?`Shield (${l})`:"Shield",de(e),e.error?B(e.error,!0):e.available?t.statusLine.textContent&&!t.statusLine.classList.contains("is-error")&&B(""):B("Embedded Browser runs inside the Windows desktop app window.",!1);const d=k||!e.url&&!S;t.startScreen.hidden=!d,d&&G.refreshReturnBar();const f=!d&&(ne||!!S);t.previewLayer.hidden=!f,f&&g&&t.previewImg.getAttribute("src")!==g?(t.previewImg.src=g,t.previewImg.hidden=!1):g||(t.previewImg.hidden=!0),t.previewCaption.textContent=e.playing_audio?"Browser audio keeps playing behind this dialog":"Browser paused behind overlay"}function L(e=!1){if(b)return;const r=M(),l=!!r.available&&!k&&!!r.url&&!ne&&!S,d=t.viewport.getBoundingClientRect(),f=Math.max(1,Math.round(window.innerWidth||document.documentElement.clientWidth||1)),w=Math.max(1,Math.round(window.innerHeight||document.documentElement.clientHeight||1)),O={action:"bounds",left:Math.max(0,Math.round(d.left)),top:Math.max(0,Math.round(d.top)),width:Math.max(0,Math.round(d.width)),height:Math.max(0,Math.round(d.height)),viewport_w:f,viewport_h:w,visible:l},re=`${O.left},${O.top},${O.width},${O.height},${O.viewport_w},${O.viewport_h},${O.visible}`;!e&&re===Se||(Se=re,X(O).catch(()=>{}))}async function ue(){const e=M();if(e.available&&e.ready&&e.url&&!k)try{const r=await X({action:"capture_preview"});!b&&(ne||S)&&r?.preview&&(g=r.preview)}catch{}i(M()),L(!0)}function $e(){if(b)return;const e=Ut(document);e!==ne&&(ne=e,ne?ue():(S||(g="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),i(M()),L(!0)))}function K({restoreFocus:e=!0}={}){if(!S)return;se+=1,ce?.abort(),ce=null,S="",U=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide"),ne||(g="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),i(M()),L(!0);const r=Z;if(Z=null,e&&r?.isConnected)try{r.focus()}catch{}}async function ee(e){const r=String(e||"").trim();if(r){B(""),me().currentItem&&Qe(),ke=!1,k=!1,S="",U=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide");try{i(await X({action:"navigate",url:r})||M()),L(!0)}catch(l){B(l?.message||"Could not open that web address.",!0)}}}function qe(e,r=""){const l=e.querySelector('[data-role="fav-group-select"]'),d=e.querySelector('[data-role="fav-group-new"]'),f=()=>{if(!l||!d)return;const w=l.value===Te;d.hidden=!w,w&&!d.value&&r&&(d.value=We(r).slice(0,40)),w&&d.focus()};return l?.addEventListener("change",f),f(),{resolve:()=>Ht(l?.value||"",d?.value||""),refreshOptions:(w="")=>{l&&(l.innerHTML=Ne(w),d&&(d.value="",d.hidden=!0))}}}function te(){const e=M(),r=U?{url:"",title:"",artwork:"",streams:[]}:J||{url:e.url,title:e.title,artwork:e.artwork||e.favicon,streams:[]},l=Array.isArray(r.streams)?r.streams:[],d="";t.panelTitle.textContent=U?"Add Web URL to Favorites":"Save to Favorites",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
      <form class="browser-save-form" data-role="save-form">
        <label class="browser-field">
          <span>Name</span>
          <input type="text" data-role="save-title" value="${R(r.title||ve(r.url))}" placeholder="Site or channel name" maxlength="160" required />
        </label>
        <label class="browser-field">
          <span>Address</span>
          <input type="text" data-role="save-url" value="${R(r.url)}" placeholder="https://example.com/" maxlength="2048" required />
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
            <select data-role="fav-group-select">${Ne("")}</select>
          </label>
        </div>
        <input class="browser-inline-input" type="text" data-role="fav-group-new" placeholder="New category name (e.g. Rap, News, Study)..." maxlength="40" hidden />
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-favorite" checked />
          <span>Save to Web Favorites (also available in Library &amp; Tuner)</span>
        </label>
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-bookmark"${d} />
          <span>Pin to top shortcuts bar</span>
        </label>
        <div class="browser-save-actions">
          <button class="btn btn-primary" type="submit">Save</button>
          <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
        </div>
      </form>
      ${l.length?`
        <div class="browser-detected-streams">
          <h4>Direct stream found on this page</h4>
          <p class="browser-detected-hint">Direct streams play in the native player with full EQ, Recorder, and Tuner support.</p>
          <div class="browser-stream-list">
            ${l.map((Q,H)=>`
              <div class="browser-stream-row">
                <span class="browser-stream-url" title="${R(Q.url)}">${R(Q.url)}</span>
                <button class="btn" type="button" data-act="save-stream" data-stream-index="${H}">Add to My Playlists</button>
              </div>
            `).join("")}
          </div>
        </div>
      `:""}
      <div class="browser-save-feedback" data-role="save-feedback" role="status" aria-live="polite"></div>
    `;const f=t.panelBody.querySelector('[data-role="save-form"]'),w=t.panelBody.querySelector('[data-role="save-feedback"]'),O=qe(t.panelBody,ve(r.url));let re="";f.addEventListener("submit",async Q=>{Q.preventDefault();const H=f.querySelector('[data-role="save-title"]').value.trim(),ae=f.querySelector('[data-role="save-url"]').value.trim(),ie=f.querySelector('[data-role="save-category"]').value,pe=f.querySelector('[data-role="save-favorite"]').checked,Ce=f.querySelector('[data-role="save-bookmark"]').checked;if(!pe&&!Ce){w.textContent="Select at least one destination (Favorites or top shortcuts bar).";return}if(!ae){w.textContent="Enter a web address first.";return}const z=tt(ae);if(!z){w.textContent="Enter a public http:// or https:// web address.";return}try{let F="";if(pe){if(!H){w.textContent="Enter a name first.";return}const $=O.resolve();if(!$.ok){w.textContent=$.error;return}const N=!!r.url&&oe(z)===oe(r.url),E=!!e.url&&oe(z)===oe(e.url),V=N?r.artwork||(E?e.artwork:"")||"":E&&e.artwork||"",P=at({title:H,url:z,artwork:V,category:ie});if(!P){w.textContent="Enter a public http:// or https:// web address.";return}Ke(P),$.groupId?(He(P.id,$.groupId),O.refreshOptions($.groupId),re=$.groupId,F=` in "${$.groupName}"`):re=""}if(Ce){const $=!!r.url&&oe(z)===oe(r.url),N=!!e.url&&oe(z)===oe(e.url),E=$?r.artwork||(N?e.artwork:"")||"":N&&e.artwork||"",V=await Me({title:H,url:z,artwork:E,category:ie});Array.isArray(V?.bookmarks)&&(A=V.bookmarks,D())}de(),G.render(),w.textContent=pe&&Ce?`Saved to Favorites${F} and pinned to top bar.`:pe?`Saved to Favorites${F}.`:"Pinned to top shortcuts bar."}catch(F){w.textContent=F?.message||"Could not save."}}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{K(),y.openFavorites?.(re)});for(const Q of t.panelBody.querySelectorAll('[data-act="save-stream"]'))Q.addEventListener("click",async()=>{const H=Number(Q.dataset.streamIndex),ae=l[H];if(ae){Q.disabled=!0;try{const ie=ae.kind==="audio"?"radio":"tv";await kt({url:ae.url,name:r.title||ve(ae.url),kind:"stream",defaultType:ie}),w.textContent="Direct stream added to Library > My Playlists."}catch(ie){w.textContent=ie?.message||"Could not add stream."}finally{Q.disabled=!1}}})}function le(){t.panelTitle.textContent="Browser Options",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
      <div class="browser-more-list">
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
    `,mt(t.panelBody,me().settings.browserVideoFullscreen);const e=t.panelBody.querySelector('[data-role="more-feedback"]');t.panelBody.querySelector('[data-more-act="add-custom"]')?.addEventListener("click",()=>{U=!0,S="save",te(),t.panelBody.querySelector("input, select, button")?.focus?.()}),t.panelBody.querySelector('[data-more-act="restore-defaults"]')?.addEventListener("click",async()=>{try{A=await et(),D(),e.textContent="Starter shortcuts restored."}catch(r){e.textContent=r?.message||"Could not restore starter shortcuts."}}),t.panelBody.querySelector('[data-more-act="open-library"]')?.addEventListener("click",()=>{K(),y.openFavorites?.("")}),t.panelBody.querySelector('[data-act="clear-cookies"]')?.addEventListener("click",async()=>{if(!(typeof globalThis.confirm=="function"&&!globalThis.confirm("Clear all browser cookies and sign out of websites in the Browser tab?")))try{await X({action:"clear_cookies"}),e.textContent="Browser cookies and logins cleared."}catch(r){e.textContent=r?.message||"Could not clear cookies."}})}function Be(){const e=j||{page:{},items:[]},r=Array.isArray(e.items)?e.items:[],l=e.page?.title||M().title||ve(e.page?.url||M().url);if(t.panelTitle.textContent="Scan Page for Links",t.panelCard.classList.add("is-wide"),!r.length){t.panelBody.innerHTML=`
        <p class="browser-save-loading">No video, playlist, or channel links were detected on this page yet. Scroll the page so thumbnails load, or use <strong>☆ Favorite</strong> to save the current page.</p>
        <div class="browser-save-actions">
          <button class="btn" type="button" data-act="collect-retry">Scan again</button>
          <button class="btn btn-primary" type="button" data-act="switch-to-save">Save current page</button>
        </div>
      `,t.panelBody.querySelector('[data-act="collect-retry"]')?.addEventListener("click",()=>{S="",W("collect")}),t.panelBody.querySelector('[data-act="switch-to-save"]')?.addEventListener("click",()=>{S="",W("save")});return}const d=new Set(r.slice(0,12).map(F=>F.url));let f="",w="";t.panelBody.innerHTML=`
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
            <select data-role="fav-group-select">${Ne(Te)}</select>
          </label>
          <label class="browser-field">
            <span>New category name</span>
            <input class="browser-inline-input" type="text" data-role="fav-group-new" value="${R(We(l).slice(0,40))}" placeholder="Category name..." maxlength="40" />
          </label>
        </div>
        <div class="browser-collect-footer">
          <label class="browser-check-row">
            <input type="checkbox" data-role="collect-bookmarks" />
            <span>Also pin selected to top shortcuts bar</span>
          </label>
          <div class="browser-collect-btns">
            <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
            <button class="btn btn-primary" type="button" data-act="collect-save">Save selected (${d.size})</button>
          </div>
        </div>
        <div class="browser-save-feedback" data-role="collect-feedback" role="status" aria-live="polite"></div>
      </div>
    `;const O=t.panelBody.querySelector('[data-role="collect-filter"]'),re=t.panelBody.querySelector('[data-role="collect-grid"]'),Q=t.panelBody.querySelector('[data-role="collect-count"]'),H=t.panelBody.querySelector('[data-act="collect-save"]'),ae=t.panelBody.querySelector('[data-role="collect-feedback"]'),ie=qe(t.panelBody,l),pe=()=>{const F=f.trim().toLowerCase();return F?r.filter($=>String($.title||"").toLowerCase().includes(F)||$.channel&&String($.channel).toLowerCase().includes(F)||String($.url||"").toLowerCase().includes(F)):r},Ce=()=>{Q.textContent=`${d.size} selected`,H.textContent=`Save selected (${d.size})`,H.disabled=d.size===0},z=()=>{ce?.abort();const F=typeof AbortController=="function"?new AbortController:null;ce=F;const $=pe();re.innerHTML=$.map((E,V)=>{const P=d.has(E.url),be=Ge(E.artwork),fe=[E.channel,E.duration].filter(Boolean).join(" · ")||ve(E.url);return`
          <label class="browser-collect-item${P?" is-selected":""}" data-item-url="${R(E.url)}">
            <input type="checkbox" data-collect-check="${R(E.url)}"${P?" checked":""} />
            <div class="browser-collect-thumb" data-thumb-idx="${V}">
              ${be?`<img data-relay-art="${R(be)}" alt="" hidden />`:""}
              <span class="browser-collect-thumb-ph">${R(ve(E.url).slice(0,2).toUpperCase())}</span>
            </div>
            <div class="browser-collect-meta">
              <span class="browser-collect-title" title="${R(E.title)}">${R(E.title)}</span>
              <span class="browser-collect-sub">${R(fe)}</span>
            </div>
          </label>
        `}).join(""),Ce();const N=F?.signal;for(const E of re.querySelectorAll("img[data-relay-art]")){const V=E.getAttribute("data-relay-art");if(!V)continue;const P={id:`browser-link:${Pt(V)}`,source:"browser",thumbnail:V};ct(P,{priority:40,signal:N}).then(()=>{if(b||N?.aborted||!E.isConnected)return;const be=dt(P.thumbnail)?P.thumbnail.trim():"";if(be)return it(E,be,{priority:40,signal:N}).then(()=>{if(b||N?.aborted||!E.isConnected)return;E.hidden=!1;const fe=E.parentElement?.querySelector(".browser-collect-thumb-ph");fe&&(fe.hidden=!0)})}).catch(()=>{})}};re.addEventListener("change",F=>{const $=F.target.closest("[data-collect-check]");if(!$)return;const N=$.dataset.collectCheck;$.checked?d.add(N):d.delete(N),$.closest(".browser-collect-item")?.classList.toggle("is-selected",$.checked),Ce()}),O.addEventListener("input",()=>{f=O.value,z()}),t.panelBody.querySelector('[data-act="collect-all"]').addEventListener("click",()=>{for(const F of pe())d.add(F.url);z()}),t.panelBody.querySelector('[data-act="collect-none"]').addEventListener("click",()=>{for(const F of pe())d.delete(F.url);z()}),H.addEventListener("click",async()=>{const F=r.filter(P=>d.has(P.url));if(!F.length)return;const $=ie.resolve();if(!$.ok){ae.textContent=$.error;return}H.disabled=!0;const N=!!t.panelBody.querySelector('[data-role="collect-bookmarks"]')?.checked;let E=0;for(const P of F){if(b)break;const be=P.kind==="audio"?"Music":"Video",fe=at({title:P.title,url:P.url,artwork:P.artwork||"",category:be});if(fe){if(Ke(fe),$.groupId&&He(fe.id,$.groupId),N)try{const _e=await Me({title:P.title,url:P.url,artwork:P.artwork||"",category:be});Array.isArray(_e?.bookmarks)&&(A=_e.bookmarks)}catch{}E+=1}}if(b)return;N&&D(),G.render(),$.groupId?(ie.refreshOptions($.groupId),w=$.groupId):w="",H.disabled=!1;const V=$.groupName?` into "${$.groupName}"`:"";ae.textContent=`Saved ${E} item${E===1?"":"s"} to Favorites${V}.`}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{K(),y.openFavorites?.(w)}),z()}async function W(e,{custom:r=!1,trigger:l=null}={}){if(S===e&&!r){K();return}const d=++se;if(Z=l||(e==="collect"?t.collectOpen:e==="more"?t.moreOpen:t.saveOpen),S=e,U=e==="save"&&!!r,await ue(),!(b||d!==se||S!==e)){if(t.panelOverlay.hidden=!1,t.panelCard.classList.toggle("is-wide",e==="collect"),e==="more"){le(),t.panelBody.querySelector("button")?.focus?.();return}if(U){J=null,te(),t.panelBody.querySelector("input, select, button")?.focus?.();return}t.panelTitle.textContent=e==="collect"?"Scan Page for Links":"Save to Favorites",t.panelBody.innerHTML=`<p class="browser-save-loading">${e==="collect"?"Scanning page links and thumbnails...":"Reading page details..."}</p>`;try{t.panelClose.focus()}catch{}try{e==="collect"?(j=(await X({action:"collect"}))?.collected||null,!b&&d===se&&S==="collect"&&(Be(),t.panelBody.querySelector("input, select, button")?.focus?.())):(J=(await X({action:"inspect"}))?.page||null,!b&&d===se&&S==="save"&&(te(),t.panelBody.querySelector("input, select, button")?.focus?.()))}catch{!b&&d===se&&S===e&&(e==="collect"?(j=null,Be()):(J=null,te()))}}}const G=Dt(t.startScreen,{onNavigate:e=>{ee(e)},onReturnToPage:()=>{M().url&&(me().currentItem&&Qe(),ke=!1,k=!1,i(M()),L(!0))},onOpenAddUrl:e=>{W("save",{custom:!0,trigger:e})},onPinUrl:async e=>{const r=await Me(e);!b&&Array.isArray(r?.bookmarks)&&(A=r.bookmarks,D())},onUnpinBookmark:async e=>{const r=await rt(e);b||(A=r,D())},onReorderBookmarks:async e=>{await we(e)},onRestoreDefaults:async()=>{const e=await et();b||(A=e,D())},onOpenLibraryFavorites:e=>{y.openFavorites?.(e||"")},getBookmarks:()=>A,getBrowserState:M});t.back.addEventListener("click",()=>{X({action:"back"}).catch(()=>{})}),t.forward.addEventListener("click",()=>{X({action:"forward"}).catch(()=>{})}),t.reload.addEventListener("click",()=>{const e=M().loading?"stop":"reload";X({action:e}).catch(()=>{})});function Oe(){b||(K({restoreFocus:!1}),ke=!0,k=!0,G.render(),i(M()),L(!0))}ze=Oe,t.home.addEventListener("click",Oe),t.addressForm.addEventListener("submit",e=>{e.preventDefault(),ee(t.addressInput.value)}),t.adblock.addEventListener("click",()=>{const e=M().adblock===!1;X({action:"adblock",enabled:e}).catch(()=>{})}),t.collectOpen.addEventListener("click",()=>{W("collect")}),t.saveOpen.addEventListener("click",()=>{const e=M();W("save",{custom:k||!e.url})}),t.moreOpen.addEventListener("click",()=>{W("more")}),t.panelClose.addEventListener("click",K);let Le=!1;t.panelOverlay.addEventListener("pointerdown",e=>{Le=e.target!==t.panelOverlay}),t.panelOverlay.addEventListener("mousedown",e=>{Le=e.target!==t.panelOverlay}),t.panelOverlay.addEventListener("click",e=>{const r=Le;Le=!1,e.target===t.panelOverlay&&!r&&K()});const Re=async e=>{if(b)return;const r=e.target.closest('[data-act="pin-current"]');if(r){const f=M();if(k||!f.url){W("save",{custom:!0,trigger:r});return}const w=tt(f.url);if(!w)return;try{const O=await Me({title:f.title||ve(w),url:w,artwork:f.artwork||f.favicon||"",category:"Web"});!b&&Array.isArray(O?.bookmarks)&&(A=O.bookmarks,D(),B(`Pinned "${O.bookmark?.title||ve(w)}" to top shortcuts bar.`))}catch(O){B(O?.message||"Could not pin page.",!0)}return}const l=e.target.closest("[data-bm-url]");if(l){ee(l.dataset.bmUrl);return}const d=e.target.closest("[data-bm-remove]");if(d){const f=d.dataset.bmRemove;rt(f).then(w=>{b||(A=w,D())}).catch(()=>{})}};t.bookmarksBar.addEventListener("click",Re);let C="";const Ee=()=>{for(const e of t.bookmarksBar.querySelectorAll(".browser-bm-chip.is-dragging, .browser-bm-chip.is-drop-before, .browser-bm-chip.is-drop-after"))e.classList.remove("is-dragging","is-drop-before","is-drop-after")},ge=e=>{const r=e.target.closest(".browser-bm-chip[data-bm-id]");if(!r||e.target.closest("[data-bm-remove]")){e.preventDefault();return}C=r.dataset.bmId||"",r.classList.add("is-dragging"),e.dataTransfer&&(e.dataTransfer.effectAllowed="move",e.dataTransfer.setData("text/plain",C))},Y=e=>{if(!C)return;const r=e.target.closest(".browser-bm-chip[data-bm-id]");if(!r||r.dataset.bmId===C)return;e.preventDefault(),e.dataTransfer&&(e.dataTransfer.dropEffect="move");const l=r.getBoundingClientRect(),d=e.clientX-l.left>l.width/2;for(const f of t.bookmarksBar.querySelectorAll(".browser-bm-chip.is-drop-before, .browser-bm-chip.is-drop-after"))f!==r&&f.classList.remove("is-drop-before","is-drop-after");r.classList.toggle("is-drop-before",!d),r.classList.toggle("is-drop-after",d)},Ie=e=>{if(!C)return;const r=e.target.closest(".browser-bm-chip[data-bm-id]"),l=C;C="";const d=!!r?.classList.contains("is-drop-after");if(Ee(),!r||r.dataset.bmId===l)return;e.preventDefault();const f=pt(A,l,r.dataset.bmId,{after:d});f&&we(f)},a=()=>{C="",Ee()},s=e=>{if(!e.altKey||e.key!=="ArrowLeft"&&e.key!=="ArrowRight")return;const r=e.target.closest(".browser-bm-chip[data-bm-id]");if(!r)return;const l=r.dataset.bmId,d=e.key==="ArrowRight"?1:-1,f=bt(A,l,d);if(!f)return;e.preventDefault();const w=f.list[f.index];B(`Moved "${w.title}" to position ${f.index+1} of ${f.list.length}.`),we(f.list,{focusSelector:".browser-bm-open",movedId:l})};t.bookmarksBar.addEventListener("dragstart",ge),t.bookmarksBar.addEventListener("dragover",Y),t.bookmarksBar.addEventListener("drop",Ie),t.bookmarksBar.addEventListener("dragend",a),t.bookmarksBar.addEventListener("keydown",s);const u=e=>{b||!S||e.key==="Escape"&&(e.preventDefault(),K())};document.addEventListener("keydown",u);const v=()=>L();window.addEventListener("resize",v);let c=null;typeof ResizeObserver=="function"&&(c=new ResizeObserver(()=>L()),c.observe(t.viewport));let n=null;if(typeof MutationObserver=="function"&&document.body){const e=new WeakSet,r=()=>{for(const f of document.body.children||[])e.has(f)||f.matches?.(".drop-hint, .persistence-notice, .favorite-undo-toast, .category-menu")&&(e.add(f),n.observe(f,{attributes:!0,attributeFilter:["hidden"]}))};n=new MutationObserver(()=>{r(),$e()}),n.observe(document.body,{childList:!0});const l=document.getElementById("modal-host");l&&n.observe(l,{childList:!0});const d=document.getElementById("app");d&&n.observe(d,{childList:!0,attributes:!0,attributeFilter:["class"]}),r()}const p=()=>$e();document.addEventListener("toggle",p,!0);const m=Nt(t.panelBody),x=Tt(e=>i(e)),I=Fe("favorites-change",()=>{b||(de(),k&&G.render())}),_=Fe(It,()=>{b||k&&G.render()}),T=Fe("mode-change",e=>{e!=="browser"&&h()});function h(){b||(b=!0,se+=1,ce?.abort(),ce=null,Z=null,De=null,ze=null,G.destroy(),Je(!1),m(),x(),I(),_(),T(),t.bookmarksBar.removeEventListener("click",Re),t.bookmarksBar.removeEventListener("dragstart",ge),t.bookmarksBar.removeEventListener("dragover",Y),t.bookmarksBar.removeEventListener("drop",Ie),t.bookmarksBar.removeEventListener("dragend",a),t.bookmarksBar.removeEventListener("keydown",s),document.removeEventListener("keydown",u),window.removeEventListener("resize",v),document.removeEventListener("toggle",p,!0),c?.disconnect(),n?.disconnect(),X({action:"bounds",left:0,top:0,width:0,height:0,viewport_w:0,viewport_h:0,visible:!1}).catch(()=>{}))}De=h,Je(!0),$e(),Mt().then(e=>{b||(A=e,D())}).catch(()=>{}),Ot().then(e=>{b||(y?.url?(ke=!1,k=!1,i(e),ee(y.url)):e.url&&!ke?(k=!1,i(e),L(!0)):(k=!0,G.render(),i(e),L(!0)))}).catch(()=>{b||(k=!0,G.render(),i(M()),L(!0))})}export{Nt as bindFullscreenButtons,Kt as renderBrowser};
