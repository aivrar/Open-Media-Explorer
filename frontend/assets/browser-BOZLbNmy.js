import{Fr as at,P as Re,Sr as rt,Ti as Me,Vr as ot,W as Be,_ as Le,dr as Qe,fr as Ze,mr as Je,nr as st,o as _e,wi as Pe,xt as nt,zr as lt}from"./state-rDxfJ5eZ.js";import{S as it,W as Ue,Y as ct,at as dt,ct as Fe,dt as ut,ft as he,ht as pt,it as bt,lt as Xe,mt as vt,ot as Ne,pt as Ie,rt as ft,st as Ee,ut as ht}from"./index-DdsoGpFb.js";import{D as Oe,E as He,I as pe,L as et,M as mt,O as $e,T as De,f as wt,h as E,j as yt,k as We,p as gt,s as K,u as Ge,x as ze,y as tt}from"./sources-Kbt5pS3g.js";var je="worldmedia.browser.dashboard.view",Ve="worldmedia.browser.dashboard.sort",kt=["web-youtube","web-soundcloud","web-bandcamp","web-mixcloud","web-twitch","web-somafm","web-radioparadise","web-pluto","web-tubi"];function g(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function me(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function Ce(r){return et(r)}function Ke(r,B,f){try{const F=globalThis.localStorage?.getItem?.(r);return f.includes(F)?F:B}catch{return B}}function Ye(r,B){try{globalThis.localStorage?.setItem?.(r,B)}catch{}}function St(r,{onNavigate:B,onReturnToPage:f,onOpenAddUrl:F,onPinUrl:k,onUnpinBookmark:$,onRestoreDefaults:H,onOpenLibraryFavorites:J,getBookmarks:Y,getBrowserState:ve}){let m="",z="",te=Ke(Ve,"order",["order","az","site"]),D=Ke(je,"cards",["cards","compact"]),P=!1;const a=new Set;let U=null,N="",le="",R=!1;r.innerHTML=`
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
  `;const l={returnBar:r.querySelector('[data-role="dash-return"]'),returnText:r.querySelector('[data-role="dash-return-text"]'),pinned:r.querySelector('[data-role="dash-pinned"]'),restoreBtn:r.querySelector('[data-dash-act="restore-defaults"]'),chips:r.querySelector('[data-role="dash-chips"]'),listNew:r.querySelector('[data-dash-act="list-new"]'),listRename:r.querySelector('[data-dash-act="list-rename"]'),listDelete:r.querySelector('[data-dash-act="list-delete"]'),listForm:r.querySelector('[data-role="dash-list-form"]'),listInput:r.querySelector('[data-role="dash-list-input"]'),listSubmit:r.querySelector('[data-role="dash-list-submit"]'),search:r.querySelector('[data-role="dash-search"]'),sort:r.querySelector('[data-role="dash-sort"]'),viewCards:r.querySelector('[data-dash-view="cards"]'),viewCompact:r.querySelector('[data-dash-view="compact"]'),selectBtn:r.querySelector('[data-dash-act="toggle-select"]'),bulkBar:r.querySelector('[data-role="dash-bulk"]'),bulkCount:r.querySelector('[data-role="dash-bulk-count"]'),bulkGroup:r.querySelector('[data-role="dash-bulk-group"]'),feedback:r.querySelector('[data-role="dash-feedback"]'),items:r.querySelector('[data-role="dash-items"]'),favsSub:r.querySelector('[data-role="dash-favs-sub"]')};l.sort.value=te;function O(s){le=String(s||"").trim(),l.feedback.textContent=le,l.feedback.hidden=!le}function X(){const s=Le(),{names:i}=at();return nt(s.favorites,{...s.settings,favoritesSort:"manual"}).filter(d=>d?.id&&tt(d)&&pe(d)).map(d=>lt(d,i))}function j(s,i){let d=s;m===":none"?d=d.filter(u=>i.groupsOf(u.id).length===0):m&&i.has(m)&&(d=d.filter(u=>i.inGroup(u.id,m)));const w=z.trim().toLowerCase();return w&&(d=d.filter(u=>{const e=i.namesOf(u.id).join(" ");return`${u.title} ${u.originalTitle||""} ${pe(u)} ${e}`.toLowerCase().includes(w)})),te==="az"?d=[...d].sort((u,e)=>String(u.title||"").localeCompare(String(e.title||""),void 0,{sensitivity:"base",numeric:!0})):te==="site"&&(d=[...d].sort((u,e)=>{const t=me(pe(u)).localeCompare(me(pe(e)),void 0,{sensitivity:"base"});return t!==0?t:String(u.title||"").localeCompare(String(e.title||""),void 0,{sensitivity:"base",numeric:!0})})),d}function ie(){const s=ve(),i=!!s?.url;if(l.returnBar.hidden=!i,!i)return;const d=s.media_title||s.title||me(s.url),w=s.playing_audio?"Playing in background: ":"Open page: ";l.returnText.textContent=`${w}${d}`,l.returnBar.classList.toggle("is-playing",!!s.playing_audio)}let ae=null,ce="",de=null;const Q=new Map;function V(s,i,d,w=""){const u=document.createElement("img");u.alt="",u.decoding="async",u.referrerPolicy="no-referrer",s.appendChild(u),Ze(u,i,{priority:40,signal:d}).then(()=>{!R&&!d?.aborted&&u.isConnected&&s.classList.add("has-img")}).catch(()=>{w&&Q.get(w)===i&&Q.delete(w),u.remove()})}function M(s,{id:i,url:d,rawArt:w,item:u=null},e){if(!s?.isConnected||e?.aborted)return;const t=u?st(u):"";if(t&&rt(t)){V(s,t,e);return}const n=`${i||""}\0${d||""}\0${w||""}`,o=Q.get(n);if(o){V(s,o,e,n);return}const c={id:i||`browser-dash:${d||w}`,source:"browser",stream_url:d||"",source_url:d||"",thumbnail:w||""};Je(c,{priority:40,signal:e}).then(()=>{if(R||e?.aborted||!s?.isConnected)return;const b=Qe(c.thumbnail)?c.thumbnail.trim():"";b&&(Q.size>=400&&Q.delete(Q.keys().next().value),Q.set(n,b),V(s,b,e,n))}).catch(()=>{})}function ye(){const s=Y()||[],i=new Set(s.map(e=>e.id)),d=kt.some(e=>!i.has(e));l.restoreBtn.hidden=!d;const w=s.map(e=>`${e.id}	${e.title}	${e.url}	${e.artwork||""}	${e.category||""}`).join(`
`);if(w===ce&&l.pinned.children.length>0)return;if(ce=w,ae?.abort(),ae=null,!s.length){l.pinned.innerHTML='<p class="browser-dash-empty-inline">No pinned shortcuts yet. Click <strong>Restore starter sites</strong> or pin any favorite below.</p>';return}l.pinned.innerHTML=s.map(e=>`
      <div class="browser-pinned-tile" data-bm-id="${g(e.id)}">
        <button class="browser-pinned-open" type="button" data-bm-url="${g(e.url)}" title="${g(e.url)}">
          <span class="browser-pinned-badge" style="--ph-hue:${Me(e.title||e.url)}"><span class="browser-pinned-initials">${g(Pe(e.title||me(e.url)))}</span></span>
          <span class="browser-pinned-meta">
            <span class="browser-pinned-title">${g(e.title)}</span>
            <span class="browser-pinned-host">${g(e.category||me(e.url))}</span>
          </span>
        </button>
        <button class="browser-pinned-unpin" type="button" data-bm-remove="${g(e.id)}" aria-label="Unpin ${g(e.title)}" title="Unpin from top bar">×</button>
      </div>
    `).join("");const u=new AbortController;ae=u;for(let e=0;e<s.length;e+=1){const t=s[e],n=l.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape?CSS.escape(t.id):t.id}"] .browser-pinned-badge`);!n||!t.url||M(n,{id:`browser-pin:${t.id}`,url:t.url,rawArt:Oe(t.artwork)},u.signal)}}function ge(s,i){const{counts:d,none:w}=ut(s);m&&m!==":none"&&!i.has(m)&&(m=""),m===":none"&&(i.groups.length===0||w===0)&&(m="");const u=[`<button class="chip category-chip${m===""?" is-active":""}" type="button" data-dash-cat="" aria-pressed="${m===""}">All Web <span class="category-chip-count">${s.length}</span></button>`,...i.groups.map(t=>{const n=d.get(t.id)||0,o=m===t.id;return`<button class="chip category-chip${o?" is-active":""}${n===0?" is-empty":""}" type="button" data-dash-cat="${g(t.id)}" aria-pressed="${o}" title="${g(t.name)}">${g(t.name)} <span class="category-chip-count">${n}</span></button>`})];if(i.groups.length>0){const t=m===Ne;u.push(`<button class="chip category-chip${t?" is-active":""}${w===0?" is-empty":""}" type="button" data-dash-cat="${Ne}" aria-pressed="${t}">Uncategorized <span class="category-chip-count">${w}</span></button>`)}l.chips.innerHTML=u.join("");const e=!!(m&&m!==":none"&&i.has(m));l.listRename.hidden=!e,l.listDelete.hidden=!e,l.listNew.disabled=i.groups.length>=50||i.locked}function ke(s,i){const d=new Set(s.map(u=>u.id));for(const u of[...a])d.has(u)||a.delete(u);if(l.selectBtn.setAttribute("aria-pressed",P?"true":"false"),l.selectBtn.classList.toggle("is-on",P),l.bulkBar.hidden=!P,!P)return;l.bulkCount.textContent=`${a.size} selected`;const w=l.bulkGroup.value;i.groups.length===0?l.bulkGroup.innerHTML='<option value="">(Create a category first)</option>':(l.bulkGroup.innerHTML=i.groups.map(u=>`<option value="${g(u.id)}">${g(u.name)}</option>`).join(""),i.groups.some(u=>u.id===w)&&(l.bulkGroup.value=w))}function Se(s,i){U?.abort(),U=null,de?.disconnect(),de=null;const d=Y()||[],w=new Map(d.map(t=>[Ce(t.url),t]));if(l.viewCards.setAttribute("aria-pressed",D==="cards"?"true":"false"),l.viewCompact.setAttribute("aria-pressed",D==="compact"?"true":"false"),l.viewCards.classList.toggle("is-on",D==="cards"),l.viewCompact.classList.toggle("is-on",D==="compact"),l.items.className=`browser-dash-items ${D==="compact"?"is-compact":"is-cards"}`,s.length===0){const[t,n]=z.trim()?["No saved web pages match your search","Try a different word or domain, or choose another category."]:m?["No saved web pages in this category yet","Use the Categories button on any favorite or Scan page while browsing."]:["No saved web favorites yet","Open a site above and click Favorite (or Scan page on a playlist/channel) to build your dashboard."];l.items.innerHTML=`<div class="browser-dash-empty"><strong class="browser-dash-empty-title">${g(t)}</strong><span class="browser-dash-empty-text">${g(n)}</span></div>`;return}const u=document.createDocumentFragment(),e=[];for(const t of s){const n=pe(t),o=me(n),c=i.namesOf(t.id),b=w.get(Ce(n)),h=a.has(t.id),v=Oe(t._extra?.artworkUrl||t.thumbnail),p=document.createElement("article");p.className=`browser-fav-card${h?" is-selected":""}`,p.dataset.favId=t.id;const S=c.length?c.map(q=>`<span class="browser-fav-tag">${g(q)}</span>`).join(""):'<span class="browser-fav-tag is-none">Uncategorized</span>';p.innerHTML=`
        ${P?`<label class="browser-fav-check"><input type="checkbox" data-fav-select="${g(t.id)}"${h?" checked":""} aria-label="Select ${g(t.title)}" /></label>`:""}
        <button class="browser-fav-open" type="button" data-fav-open="${g(n)}" title="${g(n)}">
          <span class="browser-fav-thumb" style="--ph-hue:${Me(t.title||o)}">
            <span class="browser-fav-initials">${g(Pe(t.title||o))}</span>
          </span>
          <span class="browser-fav-body">
            <span class="browser-fav-title">${g(t.title||o)}</span>
            <span class="browser-fav-host">${g(o)}</span>
            <span class="browser-fav-tags">${S}</span>
          </span>
        </button>
        <div class="browser-fav-actions">
          <button class="browser-fav-act" type="button" data-fav-lists="${g(t.id)}" aria-haspopup="menu" aria-expanded="false" title="${c.length?g(`Categories: ${c.join(", ")}`):"Add to Favorites categories"}">Categories</button>
          <button class="browser-fav-act${b?" is-pinned":""}" type="button" data-fav-pin="${g(t.id)}" aria-pressed="${!!b}" title="${b?"Unpin from top shortcuts bar":"Pin to top shortcuts bar"}">${b?"Pinned":"Pin"}</button>
          <button class="browser-fav-act" type="button" data-fav-rename="${g(t.id)}" title="Rename">Rename</button>
          <button class="browser-fav-act is-remove" type="button" data-fav-remove="${g(t.id)}" aria-label="Remove ${g(t.title)} from Favorites" title="Remove from Favorites">×</button>
        </div>
      `,(v||n)&&e.push({card:p,thumbEl:p.querySelector(".browser-fav-thumb"),id:t.id,url:n,rawArt:v,item:t}),u.appendChild(p)}if(l.items.replaceChildren(u),e.length>0){const t=new AbortController;U=t;const n=Math.min(e.length,24);for(let o=0;o<n;o+=1)M(e[o].thumbEl,e[o],t.signal);if(e.length>n)if(typeof IntersectionObserver=="function"){const o=new IntersectionObserver(c=>{for(const b of c){if(!b.isIntersecting)continue;o.unobserve(b.target);const h=b.target.__dashArtSpec;delete b.target.__dashArtSpec,h&&!t.signal.aborted&&M(h.thumbEl,h,t.signal)}},{rootMargin:"800px 0px"});de=o;for(let c=n;c<e.length;c+=1)e[c].card.__dashArtSpec=e[c],o.observe(e[c].card)}else for(let o=n;o<e.length;o+=1)M(e[o].thumbEl,e[o],t.signal)}}function L(){if(R)return;ie(),ye();const s=he(),i=X(),d=j(i,s);l.favsSub.textContent=i.length?`${i.length} saved web page${i.length===1?"":"s"} across ${s.groups.length} ${s.groups.length===1?"category":"categories"} · shared with Library and Tuner.`:"Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.",ge(i,s),ke(d,s),Se(d,s)}function ee(s){const i=he();N=s,l.listForm.hidden=!1,l.listSubmit.textContent=s==="rename"?"Save":"Add",l.listInput.value=s==="rename"?i.nameOf(m):"",l.listInput.focus(),l.listInput.select()}function ue(){N="",l.listForm.hidden=!0,l.listInput.value=""}return l.listForm.addEventListener("submit",s=>{if(s.preventDefault(),N==="rename"){const d=pt(m,l.listInput.value);if(!d.ok){O(d.error);return}ue(),O("List renamed."),L();return}const i=Xe(l.listInput.value);if(!i.ok){O(i.error);return}m=i.group.id,ue(),O(`Created list "${i.group.name}".`),L()}),l.search.addEventListener("input",()=>{z=l.search.value,L()}),l.sort.addEventListener("change",()=>{te=l.sort.value,Ye(Ve,te),L()}),r.addEventListener("click",async s=>{const i=s.target.closest("[data-dash-view]");if(i){D=i.dataset.dashView==="compact"?"compact":"cards",Ye(je,D),L();return}const d=s.target.closest("[data-dash-cat]");if(d){m=d.dataset.dashCat||"",ue(),O(""),L();return}const w=s.target.closest("[data-bm-url]");if(w){B?.(w.dataset.bmUrl);return}const u=s.target.closest("[data-bm-remove]");if(u){await $?.(u.dataset.bmRemove),L();return}const e=s.target.closest("[data-fav-open]");if(e){if(P){const v=e.closest("[data-fav-id]")?.dataset.favId;v&&(a.has(v)?a.delete(v):a.add(v),L());return}B?.(e.dataset.favOpen);return}const t=s.target.closest("[data-fav-lists]");if(t){s.stopPropagation();const v=t.dataset.favLists,p=X().find(S=>S.id===v);p&&bt(t,null,p);return}const n=s.target.closest("[data-fav-pin]");if(n){s.stopPropagation();const v=n.dataset.favPin,p=X().find(I=>I.id===v);if(!p)return;const S=pe(p),q=(Y()||[]).find(I=>Ce(I.url)===Ce(S));q?(await $?.(q.id),O(`Unpinned "${p.title}" from the top bar.`)):(await k?.({title:p.title,url:S,artwork:p._extra?.artworkUrl||p.thumbnail||"",category:"Web"}),O(`Pinned "${p.title}" to the top bar.`)),L();return}const o=s.target.closest("[data-fav-rename]");if(o){s.stopPropagation();const v=o.dataset.favRename,p=X().find(I=>I.id===v);if(!p||typeof globalThis.prompt!="function")return;const S=globalThis.prompt("Rename favorite:",p.title||"");if(S==null)return;const q=it(p.id,S);q.ok?O("Favorite renamed."):O(q.error||"Could not rename favorite."),L();return}const c=s.target.closest("[data-fav-remove]");if(c){s.stopPropagation();const v=c.dataset.favRemove;Re(v),a.delete(v),O("Removed from Favorites."),L();return}const b=s.target.closest("[data-dash-act]");if(!b)return;const h=b.dataset.dashAct;if(h==="return-page"){f?.();return}if(h==="add-url"){F?.(b);return}if(h==="restore-defaults"){await H?.(),O("Starter shortcuts restored."),L();return}if(h==="open-library-favs"){J?.(m);return}if(h==="list-new"){ee("create");return}if(h==="list-rename"){ee("rename");return}if(h==="list-cancel"){ue();return}if(h==="list-delete"){const v=he().nameOf(m);if(!v||typeof globalThis.confirm=="function"&&!globalThis.confirm(`Delete the category "${v}"? Its saved web pages will stay in All Web Favorites.`))return;const p=ht(m);p.ok?(m="",O(`Deleted category "${v}". Its favorites were kept.`)):O(p.error),L();return}if(h==="toggle-select"){P=!P,P||a.clear(),O(""),L();return}if(h==="bulk-all"){const v=he();for(const p of j(X(),v))a.add(p.id);L();return}if(h==="bulk-clear"){a.clear(),L();return}if(h==="bulk-add"){const v=l.bulkGroup.value;if(!v||a.size===0)return;let p=0;for(const q of a){const I=Ee(q,v);I.ok&&I.changed!==!1&&(p+=1)}const S=he().nameOf(v);O(p?`Added ${p} item${p===1?"":"s"} to "${S}".`:`Selected items are already in "${S}".`),L();return}if(h==="bulk-remove-group"){const v=l.bulkGroup.value;if(!v||a.size===0)return;let p=0;for(const q of a){const I=vt(q,v);I.ok&&I.changed!==!1&&(p+=1)}const S=he().nameOf(v);O(`Removed ${p} item${p===1?"":"s"} from "${S}".`),L();return}if(h==="bulk-delete"){if(a.size===0)return;const v=a.size;if(typeof globalThis.confirm=="function"&&!globalThis.confirm(`Remove ${v} selected web favorite${v===1?"":"s"} from Favorites?`))return;for(const p of[...a])Re(p);a.clear(),O(`Removed ${v} favorite${v===1?"":"s"}.`),L()}}),r.addEventListener("change",s=>{const i=s.target.closest("[data-fav-select]");if(!i)return;const d=i.dataset.favSelect;i.checked?a.add(d):a.delete(d),L();for(const w of r.querySelectorAll("[data-fav-select]"))if(w.dataset.favSelect===d){w.focus({preventScroll:!0});break}}),{render:L,refreshReturnBar:ie,destroy(){R=!0,ft({restoreFocus:!1}),U?.abort(),U=null,de?.disconnect(),de=null,ae?.abort(),ae=null}}}var qe=null,Te=null,be=!0,we="__new__";Be(ct,()=>{be=!0,Te?.()});function A(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function ne(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function Z(r){return et(r)}function $t(r){if(!r)return!1;if(r.querySelector(".modal-backdrop, .category-menu")||r.getElementById?.("app")?.classList?.contains("has-video")||r.querySelector(".drop-hint:not([hidden]), .persistence-notice:not([hidden]), .favorite-undo-toast:not([hidden])"))return!0;try{if(r.querySelector("[popover]:popover-open"))return!0}catch{}return!1}function Ae(r=""){const B=Ie();return[`<option value=""${r===""?" selected":""}>All Favorites (uncategorized)</option>`,...B.map(f=>`<option value="${A(f.id)}"${r===f.id?" selected":""}>${A(f.name)}</option>`),`<option value="${we}"${r===we?" selected":""}>+ New category...</option>`].join("")}function Ct(r,B){if(!r)return{ok:!0,groupId:"",groupName:""};if(r!==we){const $=Ie().find(H=>H.id===r);return $?{ok:!0,groupId:$.id,groupName:$.name}:{ok:!0,groupId:"",groupName:""}}const f=Fe(B||"").slice(0,40);if(!f)return{ok:!1,error:"Enter a name for the new category."};const F=Ie().find($=>$.name.toLowerCase()===f.toLowerCase());if(F)return{ok:!0,groupId:F.id,groupName:F.name};const k=Xe(f);return!k?.ok||!k.group?.id?{ok:!1,error:k?.error||"Could not create category."}:{ok:!0,groupId:k.group.id,groupName:k.group.name}}function Bt(r){const B=Z(r);return B?Le().favorites.some(f=>tt(f)&&Z(pe(f))===B):!1}function At(r,B={}){qe?.();let f=!1,F=[],k=!B?.url&&(be||!E().url),$="",H=!1,J=0,Y=null,ve=null,m=!1,z="",te="",D=null,P=null;r.innerHTML=`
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
  `;const a={back:r.querySelector('[data-act="back"]'),forward:r.querySelector('[data-act="forward"]'),reload:r.querySelector('[data-act="reload"]'),home:r.querySelector('[data-act="home"]'),addressForm:r.querySelector('[data-role="address-form"]'),addressInput:r.querySelector('[data-role="address-input"]'),adblock:r.querySelector('[data-act="adblock"]'),shieldLabel:r.querySelector('[data-role="shield-label"]'),collectOpen:r.querySelector('[data-act="collect-open"]'),saveOpen:r.querySelector('[data-act="save-open"]'),favBtnLabel:r.querySelector('[data-role="fav-btn-label"]'),moreOpen:r.querySelector('[data-act="more-open"]'),bookmarksBar:r.querySelector('[data-role="bookmarks-bar"]'),statusLine:r.querySelector('[data-role="status-line"]'),viewport:r.querySelector('[data-role="viewport"]'),startScreen:r.querySelector('[data-role="start-screen"]'),previewLayer:r.querySelector('[data-role="preview-layer"]'),previewImg:r.querySelector('[data-role="preview-img"]'),previewCaption:r.querySelector('[data-role="preview-caption"]'),panelOverlay:r.querySelector('[data-role="panel-overlay"]'),panelCard:r.querySelector('[data-role="panel-card"]'),panelTitle:r.querySelector('[data-role="panel-title"]'),panelBody:r.querySelector('[data-role="panel-body"]'),panelClose:r.querySelector('[data-act="panel-close"]')};function U(e,t=!1){const n=String(e||"").trim();a.statusLine.textContent=n,a.statusLine.classList.toggle("is-error",!!(t&&n)),a.statusLine.hidden=!n,l()}function N(){const e=F.map(n=>`
      <span class="browser-bm-chip" data-bm-id="${A(n.id)}">
        <button class="browser-bm-open" type="button" data-bm-url="${A(n.url)}" title="${A(n.url)}">${A(n.title)}</button>
        <button class="browser-bm-del" type="button" data-bm-remove="${A(n.id)}" aria-label="Unpin ${A(n.title)}" title="Unpin shortcut">×</button>
      </span>
    `).join(""),t=k||!E().url?"Add a shortcut to the top bar":"Pin the current page to the top shortcuts bar";a.bookmarksBar.innerHTML=`${e}<button class="browser-bm-add" type="button" data-act="pin-current" title="${A(t)}" aria-label="${A(t)}">+ Pin</button>`,M.render()}function le(e=E()){const t=!k&&!!e?.url&&Bt(e.url);a.favBtnLabel.textContent=t?"★ Favorited":"☆ Favorite",a.saveOpen.classList.toggle("is-fav",t),a.saveOpen.setAttribute("aria-pressed",t?"true":"false"),a.collectOpen.disabled=k||!e?.url,a.home.classList.toggle("is-active",k),a.home.setAttribute("aria-pressed",k?"true":"false")}function R(e){if(f||!e)return;a.back.disabled=!e.can_go_back,a.forward.disabled=!e.can_go_forward,a.reload.title=e.loading?"Stop loading":"Reload",a.reload.setAttribute("aria-label",e.loading?"Stop loading":"Reload"),document.activeElement!==a.addressInput&&(a.addressInput.value=k?"":e.url||"");const t=e.adblock!==!1;a.adblock.classList.toggle("is-on",t),a.adblock.setAttribute("aria-pressed",t?"true":"false");const n=Number(e.blocked_count)||0;a.shieldLabel.textContent=t&&n>0?`Shield (${n})`:"Shield",le(e),e.error?U(e.error,!0):e.available?a.statusLine.textContent&&!a.statusLine.classList.contains("is-error")&&U(""):U("Embedded Browser runs inside the Windows desktop app window.",!1);const o=k||!e.url&&!$;a.startScreen.hidden=!o,o&&M.refreshReturnBar();const c=!o&&(m||!!$);a.previewLayer.hidden=!c,c&&z&&a.previewImg.getAttribute("src")!==z?(a.previewImg.src=z,a.previewImg.hidden=!1):z||(a.previewImg.hidden=!0),a.previewCaption.textContent=e.playing_audio?"Browser audio keeps playing behind this dialog":"Browser paused behind overlay"}function l(e=!1){if(f)return;const t=E(),n=!!t.available&&!k&&!!t.url&&!m&&!$,o=a.viewport.getBoundingClientRect(),c=Math.max(1,Math.round(window.innerWidth||document.documentElement.clientWidth||1)),b=Math.max(1,Math.round(window.innerHeight||document.documentElement.clientHeight||1)),h={action:"bounds",left:Math.max(0,Math.round(o.left)),top:Math.max(0,Math.round(o.top)),width:Math.max(0,Math.round(o.width)),height:Math.max(0,Math.round(o.height)),viewport_w:c,viewport_h:b,visible:n&&o.width>40&&o.height>40},v=`${h.left},${h.top},${h.width},${h.height},${h.viewport_w},${h.viewport_h},${h.visible}`;!e&&v===te||(te=v,K(h).catch(()=>{}))}async function O(){const e=E();if(e.available&&e.ready&&e.url&&!k)try{const t=await K({action:"capture_preview"});!f&&(m||$)&&t?.preview&&(z=t.preview)}catch{}R(E()),l(!0)}function X(){if(f)return;const e=$t(document);e!==m&&(m=e,m?O():($||(z="",a.previewImg.removeAttribute("src"),a.previewImg.hidden=!0),R(E()),l(!0)))}function j({restoreFocus:e=!0}={}){if(!$)return;J+=1,Y?.abort(),Y=null,$="",H=!1,a.panelOverlay.hidden=!0,a.panelCard.classList.remove("is-wide"),m||(z="",a.previewImg.removeAttribute("src"),a.previewImg.hidden=!0),R(E()),l(!0);const t=ve;if(ve=null,e&&t?.isConnected)try{t.focus()}catch{}}async function ie(e){const t=String(e||"").trim();if(t){U(""),Le().currentItem&&Ue(),be=!1,k=!1,$="",H=!1,a.panelOverlay.hidden=!0,a.panelCard.classList.remove("is-wide");try{R(await K({action:"navigate",url:t})||E()),l(!0)}catch(n){U(n?.message||"Could not open that web address.",!0)}}}function ae(e,t=""){const n=e.querySelector('[data-role="fav-group-select"]'),o=e.querySelector('[data-role="fav-group-new"]'),c=()=>{if(!n||!o)return;const b=n.value===we;o.hidden=!b,b&&!o.value&&t&&(o.value=Fe(t).slice(0,40)),b&&o.focus()};return n?.addEventListener("change",c),c(),{resolve:()=>Ct(n?.value||"",o?.value||""),refreshOptions:(b="")=>{n&&(n.innerHTML=Ae(b),o&&(o.value="",o.hidden=!0))}}}function ce(){const e=E(),t=H?{url:"",title:"",artwork:"",streams:[]}:D||{url:e.url,title:e.title,artwork:e.artwork||e.favicon,streams:[]},n=Array.isArray(t.streams)?t.streams:[],o="";a.panelTitle.textContent=H?"Add Web URL to Favorites":"Save to Favorites",a.panelCard.classList.remove("is-wide"),a.panelBody.innerHTML=`
      <form class="browser-save-form" data-role="save-form">
        <label class="browser-field">
          <span>Name</span>
          <input type="text" data-role="save-title" value="${A(t.title||ne(t.url))}" placeholder="Site or channel name" maxlength="160" required />
        </label>
        <label class="browser-field">
          <span>Address</span>
          <input type="text" data-role="save-url" value="${A(t.url)}" placeholder="https://example.com/" maxlength="2048" required />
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
            <select data-role="fav-group-select">${Ae("")}</select>
          </label>
        </div>
        <input class="browser-inline-input" type="text" data-role="fav-group-new" placeholder="New category name (e.g. Rap, News, Study)..." maxlength="40" hidden />
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-favorite" checked />
          <span>Save to Web Favorites (also available in Library &amp; Tuner)</span>
        </label>
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-bookmark"${o} />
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
            ${n.map((p,S)=>`
              <div class="browser-stream-row">
                <span class="browser-stream-url" title="${A(p.url)}">${A(p.url)}</span>
                <button class="btn" type="button" data-act="save-stream" data-stream-index="${S}">Add to My Playlists</button>
              </div>
            `).join("")}
          </div>
        </div>
      `:""}
      <div class="browser-save-feedback" data-role="save-feedback" role="status" aria-live="polite"></div>
    `;const c=a.panelBody.querySelector('[data-role="save-form"]'),b=a.panelBody.querySelector('[data-role="save-feedback"]'),h=ae(a.panelBody,ne(t.url));let v="";c.addEventListener("submit",async p=>{p.preventDefault();const S=c.querySelector('[data-role="save-title"]').value.trim(),q=c.querySelector('[data-role="save-url"]').value.trim(),I=c.querySelector('[data-role="save-category"]').value,re=c.querySelector('[data-role="save-favorite"]').checked,fe=c.querySelector('[data-role="save-bookmark"]').checked;if(!re&&!fe){b.textContent="Select at least one destination (Favorites or top shortcuts bar).";return}if(!q){b.textContent="Enter a web address first.";return}const W=Ge(q);if(!W){b.textContent="Enter a public http:// or https:// web address.";return}try{let x="";if(re){if(!S){b.textContent="Enter a name first.";return}const y=h.resolve();if(!y.ok){b.textContent=y.error;return}const _=!!t.url&&Z(W)===Z(t.url),C=!!e.url&&Z(W)===Z(e.url),G=_?t.artwork||(C?e.artwork:"")||"":C&&e.artwork||"",T=ze({title:S,url:W,artwork:G,category:I});if(!T){b.textContent="Enter a public http:// or https:// web address.";return}_e(T),y.groupId?(Ee(T.id,y.groupId),h.refreshOptions(y.groupId),v=y.groupId,x=` in "${y.groupName}"`):v=""}if(fe){const y=!!t.url&&Z(W)===Z(t.url),_=!!e.url&&Z(W)===Z(e.url),C=y?t.artwork||(_?e.artwork:"")||"":_&&e.artwork||"",G=await $e({title:S,url:W,artwork:C,category:I});Array.isArray(G?.bookmarks)&&(F=G.bookmarks,N())}le(),M.render(),b.textContent=re&&fe?`Saved to Favorites${x} and pinned to top bar.`:re?`Saved to Favorites${x}.`:"Pinned to top shortcuts bar."}catch(x){b.textContent=x?.message||"Could not save."}}),a.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{j(),B.openFavorites?.(v)});for(const p of a.panelBody.querySelectorAll('[data-act="save-stream"]'))p.addEventListener("click",async()=>{const S=Number(p.dataset.streamIndex),q=n[S];if(q){p.disabled=!0;try{const I=q.kind==="audio"?"radio":"tv";await ot({url:q.url,name:t.title||ne(q.url),kind:"stream",defaultType:I}),b.textContent="Direct stream added to Library > My Playlists."}catch(I){b.textContent=I?.message||"Could not add stream."}finally{p.disabled=!1}}})}function de(){a.panelTitle.textContent="Browser Options",a.panelCard.classList.remove("is-wide"),a.panelBody.innerHTML=`
      <div class="browser-more-list">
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
    `;const e=a.panelBody.querySelector('[data-role="more-feedback"]');a.panelBody.querySelector('[data-more-act="add-custom"]')?.addEventListener("click",()=>{H=!0,$="save",ce(),a.panelBody.querySelector("input, select, button")?.focus?.()}),a.panelBody.querySelector('[data-more-act="restore-defaults"]')?.addEventListener("click",async()=>{try{F=await He(),N(),e.textContent="Starter shortcuts restored."}catch(t){e.textContent=t?.message||"Could not restore starter shortcuts."}}),a.panelBody.querySelector('[data-more-act="open-library"]')?.addEventListener("click",()=>{j(),B.openFavorites?.("")}),a.panelBody.querySelector('[data-act="clear-cookies"]')?.addEventListener("click",async()=>{if(!(typeof globalThis.confirm=="function"&&!globalThis.confirm("Clear all browser cookies and sign out of websites in the Browser tab?")))try{await K({action:"clear_cookies"}),e.textContent="Browser cookies and logins cleared."}catch(t){e.textContent=t?.message||"Could not clear cookies."}})}function Q(){const e=P||{page:{},items:[]},t=Array.isArray(e.items)?e.items:[],n=e.page?.title||E().title||ne(e.page?.url||E().url);if(a.panelTitle.textContent="Scan Page for Links",a.panelCard.classList.add("is-wide"),!t.length){a.panelBody.innerHTML=`
        <p class="browser-save-loading">No video, playlist, or channel links were detected on this page yet. Scroll the page so thumbnails load, or use <strong>☆ Favorite</strong> to save the current page.</p>
        <div class="browser-save-actions">
          <button class="btn" type="button" data-act="collect-retry">Scan again</button>
          <button class="btn btn-primary" type="button" data-act="switch-to-save">Save current page</button>
        </div>
      `,a.panelBody.querySelector('[data-act="collect-retry"]')?.addEventListener("click",()=>{$="",V("collect")}),a.panelBody.querySelector('[data-act="switch-to-save"]')?.addEventListener("click",()=>{$="",V("save")});return}const o=new Set(t.slice(0,12).map(x=>x.url));let c="",b="";a.panelBody.innerHTML=`
      <div class="browser-collect-bar">
        <input class="browser-inline-input" type="search" data-role="collect-filter" placeholder="Filter ${t.length} links found on this page..." aria-label="Filter page links" />
        <button class="btn" type="button" data-act="collect-all">Select all</button>
        <button class="btn" type="button" data-act="collect-none">Clear</button>
        <span class="browser-collect-count" data-role="collect-count"></span>
      </div>
      <div class="browser-collect-grid" data-role="collect-grid"></div>
      <div class="browser-collect-dest">
        <div class="browser-field-row">
          <label class="browser-field">
            <span>Save into category</span>
            <select data-role="fav-group-select">${Ae(we)}</select>
          </label>
          <label class="browser-field">
            <span>New category name</span>
            <input class="browser-inline-input" type="text" data-role="fav-group-new" value="${A(Fe(n).slice(0,40))}" placeholder="Category name..." maxlength="40" />
          </label>
        </div>
        <div class="browser-collect-footer">
          <label class="browser-check-row">
            <input type="checkbox" data-role="collect-bookmarks" />
            <span>Also pin selected to top shortcuts bar</span>
          </label>
          <div class="browser-collect-btns">
            <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
            <button class="btn btn-primary" type="button" data-act="collect-save">Save selected (${o.size})</button>
          </div>
        </div>
        <div class="browser-save-feedback" data-role="collect-feedback" role="status" aria-live="polite"></div>
      </div>
    `;const h=a.panelBody.querySelector('[data-role="collect-filter"]'),v=a.panelBody.querySelector('[data-role="collect-grid"]'),p=a.panelBody.querySelector('[data-role="collect-count"]'),S=a.panelBody.querySelector('[data-act="collect-save"]'),q=a.panelBody.querySelector('[data-role="collect-feedback"]'),I=ae(a.panelBody,n),re=()=>{const x=c.trim().toLowerCase();return x?t.filter(y=>String(y.title||"").toLowerCase().includes(x)||y.channel&&String(y.channel).toLowerCase().includes(x)||String(y.url||"").toLowerCase().includes(x)):t},fe=()=>{p.textContent=`${o.size} selected`,S.textContent=`Save selected (${o.size})`,S.disabled=o.size===0},W=()=>{Y?.abort();const x=typeof AbortController=="function"?new AbortController:null;Y=x;const y=re();v.innerHTML=y.map((C,G)=>{const T=o.has(C.url),oe=Oe(C.artwork),se=[C.channel,C.duration].filter(Boolean).join(" · ")||ne(C.url);return`
          <label class="browser-collect-item${T?" is-selected":""}" data-item-url="${A(C.url)}">
            <input type="checkbox" data-collect-check="${A(C.url)}"${T?" checked":""} />
            <div class="browser-collect-thumb" data-thumb-idx="${G}">
              ${oe?`<img data-relay-art="${A(oe)}" alt="" hidden />`:""}
              <span class="browser-collect-thumb-ph">${A(ne(C.url).slice(0,2).toUpperCase())}</span>
            </div>
            <div class="browser-collect-meta">
              <span class="browser-collect-title" title="${A(C.title)}">${A(C.title)}</span>
              <span class="browser-collect-sub">${A(se)}</span>
            </div>
          </label>
        `}).join(""),fe();const _=x?.signal;for(const C of v.querySelectorAll("img[data-relay-art]")){const G=C.getAttribute("data-relay-art");if(!G)continue;const T={id:`browser-link:${yt(G)}`,source:"browser",thumbnail:G};Je(T,{priority:40,signal:_}).then(()=>{if(f||_?.aborted||!C.isConnected)return;const oe=Qe(T.thumbnail)?T.thumbnail.trim():"";if(oe)return Ze(C,oe,{priority:40,signal:_}).then(()=>{if(f||_?.aborted||!C.isConnected)return;C.hidden=!1;const se=C.parentElement?.querySelector(".browser-collect-thumb-ph");se&&(se.hidden=!0)})}).catch(()=>{})}};v.addEventListener("change",x=>{const y=x.target.closest("[data-collect-check]");if(!y)return;const _=y.dataset.collectCheck;y.checked?o.add(_):o.delete(_),y.closest(".browser-collect-item")?.classList.toggle("is-selected",y.checked),fe()}),h.addEventListener("input",()=>{c=h.value,W()}),a.panelBody.querySelector('[data-act="collect-all"]').addEventListener("click",()=>{for(const x of re())o.add(x.url);W()}),a.panelBody.querySelector('[data-act="collect-none"]').addEventListener("click",()=>{for(const x of re())o.delete(x.url);W()}),S.addEventListener("click",async()=>{const x=t.filter(T=>o.has(T.url));if(!x.length)return;const y=I.resolve();if(!y.ok){q.textContent=y.error;return}S.disabled=!0;const _=!!a.panelBody.querySelector('[data-role="collect-bookmarks"]')?.checked;let C=0;for(const T of x){if(f)break;const oe=T.kind==="audio"?"Music":"Video",se=ze({title:T.title,url:T.url,artwork:T.artwork||"",category:oe});if(se){if(_e(se),y.groupId&&Ee(se.id,y.groupId),_)try{const xe=await $e({title:T.title,url:T.url,artwork:T.artwork||"",category:oe});Array.isArray(xe?.bookmarks)&&(F=xe.bookmarks)}catch{}C+=1}}if(f)return;_&&N(),M.render(),y.groupId?(I.refreshOptions(y.groupId),b=y.groupId):b="",S.disabled=!1;const G=y.groupName?` into "${y.groupName}"`:"";q.textContent=`Saved ${C} item${C===1?"":"s"} to Favorites${G}.`}),a.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{j(),B.openFavorites?.(b)}),W()}async function V(e,{custom:t=!1,trigger:n=null}={}){if($===e&&!t){j();return}const o=++J;if(ve=n||(e==="collect"?a.collectOpen:e==="more"?a.moreOpen:a.saveOpen),$=e,H=e==="save"&&!!t,await O(),!(f||o!==J||$!==e)){if(a.panelOverlay.hidden=!1,a.panelCard.classList.toggle("is-wide",e==="collect"),e==="more"){de(),a.panelBody.querySelector("button")?.focus?.();return}if(H){D=null,ce(),a.panelBody.querySelector("input, select, button")?.focus?.();return}a.panelTitle.textContent=e==="collect"?"Scan Page for Links":"Save to Favorites",a.panelBody.innerHTML=`<p class="browser-save-loading">${e==="collect"?"Scanning page links and thumbnails...":"Reading page details..."}</p>`;try{a.panelClose.focus()}catch{}try{e==="collect"?(P=(await K({action:"collect"}))?.collected||null,!f&&o===J&&$==="collect"&&(Q(),a.panelBody.querySelector("input, select, button")?.focus?.())):(D=(await K({action:"inspect"}))?.page||null,!f&&o===J&&$==="save"&&(ce(),a.panelBody.querySelector("input, select, button")?.focus?.()))}catch{!f&&o===J&&$===e&&(e==="collect"?(P=null,Q()):(D=null,ce()))}}}const M=St(a.startScreen,{onNavigate:e=>{ie(e)},onReturnToPage:()=>{E().url&&(Le().currentItem&&Ue(),be=!1,k=!1,R(E()),l(!0))},onOpenAddUrl:e=>{V("save",{custom:!0,trigger:e})},onPinUrl:async e=>{const t=await $e(e);!f&&Array.isArray(t?.bookmarks)&&(F=t.bookmarks,N())},onUnpinBookmark:async e=>{const t=await De(e);f||(F=t,N())},onRestoreDefaults:async()=>{const e=await He();f||(F=e,N())},onOpenLibraryFavorites:e=>{B.openFavorites?.(e||"")},getBookmarks:()=>F,getBrowserState:E});a.back.addEventListener("click",()=>{K({action:"back"}).catch(()=>{})}),a.forward.addEventListener("click",()=>{K({action:"forward"}).catch(()=>{})}),a.reload.addEventListener("click",()=>{const e=E().loading?"stop":"reload";K({action:e}).catch(()=>{})});function ye(){f||(j({restoreFocus:!1}),be=!0,k=!0,M.render(),R(E()),l(!0))}Te=ye,a.home.addEventListener("click",ye),a.addressForm.addEventListener("submit",e=>{e.preventDefault(),ie(a.addressInput.value)}),a.adblock.addEventListener("click",()=>{const e=E().adblock===!1;K({action:"adblock",enabled:e}).catch(()=>{})}),a.collectOpen.addEventListener("click",()=>{V("collect")}),a.saveOpen.addEventListener("click",()=>{const e=E();V("save",{custom:k||!e.url})}),a.moreOpen.addEventListener("click",()=>{V("more")}),a.panelClose.addEventListener("click",j),a.panelOverlay.addEventListener("click",e=>{e.target===a.panelOverlay&&j()});const ge=async e=>{if(f)return;const t=e.target.closest('[data-act="pin-current"]');if(t){const c=E();if(k||!c.url){V("save",{custom:!0,trigger:t});return}const b=Ge(c.url);if(!b)return;try{const h=await $e({title:c.title||ne(b),url:b,artwork:c.artwork||c.favicon||"",category:"Web"});!f&&Array.isArray(h?.bookmarks)&&(F=h.bookmarks,N(),U(`Pinned "${h.bookmark?.title||ne(b)}" to top shortcuts bar.`))}catch(h){U(h?.message||"Could not pin page.",!0)}return}const n=e.target.closest("[data-bm-url]");if(n){ie(n.dataset.bmUrl);return}const o=e.target.closest("[data-bm-remove]");if(o){const c=o.dataset.bmRemove;De(c).then(b=>{f||(F=b,N())}).catch(()=>{})}};a.bookmarksBar.addEventListener("click",ge);const ke=e=>{f||!$||e.key==="Escape"&&(e.preventDefault(),j())};document.addEventListener("keydown",ke);const Se=()=>l();window.addEventListener("resize",Se);let L=null;typeof ResizeObserver=="function"&&(L=new ResizeObserver(()=>l()),L.observe(a.viewport));let ee=null;if(typeof MutationObserver=="function"&&document.body){const e=new WeakSet,t=()=>{for(const c of document.body.children||[])e.has(c)||c.matches?.(".drop-hint, .persistence-notice, .favorite-undo-toast, .category-menu")&&(e.add(c),ee.observe(c,{attributes:!0,attributeFilter:["hidden"]}))};ee=new MutationObserver(()=>{t(),X()}),ee.observe(document.body,{childList:!0});const n=document.getElementById("modal-host");n&&ee.observe(n,{childList:!0});const o=document.getElementById("app");o&&ee.observe(o,{attributes:!0,attributeFilter:["class"]}),t()}const ue=()=>X();document.addEventListener("toggle",ue,!0);const s=mt(e=>R(e)),i=Be("favorites-change",()=>{f||(le(),k&&M.render())}),d=Be(dt,()=>{f||k&&M.render()}),w=Be("mode-change",e=>{e!=="browser"&&u()});function u(){f||(f=!0,J+=1,Y?.abort(),Y=null,ve=null,qe=null,Te=null,M.destroy(),We(!1),s(),i(),d(),w(),a.bookmarksBar.removeEventListener("click",ge),document.removeEventListener("keydown",ke),window.removeEventListener("resize",Se),document.removeEventListener("toggle",ue,!0),L?.disconnect(),ee?.disconnect(),K({action:"bounds",left:0,top:0,width:0,height:0,viewport_w:0,viewport_h:0,visible:!1}).catch(()=>{}))}qe=u,We(!0),X(),wt().then(e=>{f||(F=e,N())}).catch(()=>{}),gt().then(e=>{f||(B?.url?(be=!1,k=!1,R(e),ie(B.url)):e.url&&!be?(k=!1,R(e),l(!0)):(k=!0,M.render(),R(e),l(!0)))}).catch(()=>{f||(k=!0,M.render(),R(E()),l(!0))})}export{At as renderBrowser};
