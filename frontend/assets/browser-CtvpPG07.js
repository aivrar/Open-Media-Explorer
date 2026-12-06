import{$a as Re,Oi as at,P as Me,Ui as rt,Vn as ot,W as Be,Zi as st,_ as Le,_i as Ze,bi as Qe,ci as nt,eo as _e,o as Pe,qi as lt,vi as Je}from"./state-CvEXisZy.js";import{C as it,Ct as ct,Et as Fe,Ot as dt,St as Xe,Tt as he,_t as ut,bt as Ie,gt as pt,kt as bt,ot as vt,tt as Ue,vt as ft,wt as ht,xt as Ee,yt as Ne}from"./index-ChGEQ78S.js";import{A as He,D as De,E as We,L as pe,M as mt,N as wt,O as Oe,R as et,S as Ge,b as tt,c as K,d as ze,g as E,k as $e,m as yt,p as gt}from"./sources-K9lq4xym.js";var je="worldmedia.browser.dashboard.view",Ve="worldmedia.browser.dashboard.sort",kt=["web-youtube","web-soundcloud","web-bandcamp","web-mixcloud","web-twitch","web-somafm","web-radioparadise","web-pluto","web-tubi"];function g(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function me(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function Ce(r){return et(r)}function Ke(r,B,f){try{const F=globalThis.localStorage?.getItem?.(r);return f.includes(F)?F:B}catch{return B}}function Ye(r,B){try{globalThis.localStorage?.setItem?.(r,B)}catch{}}function St(r,{onNavigate:B,onReturnToPage:f,onOpenAddUrl:F,onPinUrl:k,onUnpinBookmark:$,onRestoreDefaults:H,onOpenLibraryFavorites:J,getBookmarks:Y,getBrowserState:ve}){let m="",z="",te=Ke(Ve,"order",["order","az","site"]),D=Ke(je,"cards",["cards","compact"]),P=!1;const t=new Set;let U=null,N="",le="",R=!1;r.innerHTML=`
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
  `;const l={returnBar:r.querySelector('[data-role="dash-return"]'),returnText:r.querySelector('[data-role="dash-return-text"]'),pinned:r.querySelector('[data-role="dash-pinned"]'),restoreBtn:r.querySelector('[data-dash-act="restore-defaults"]'),chips:r.querySelector('[data-role="dash-chips"]'),listNew:r.querySelector('[data-dash-act="list-new"]'),listRename:r.querySelector('[data-dash-act="list-rename"]'),listDelete:r.querySelector('[data-dash-act="list-delete"]'),listForm:r.querySelector('[data-role="dash-list-form"]'),listInput:r.querySelector('[data-role="dash-list-input"]'),listSubmit:r.querySelector('[data-role="dash-list-submit"]'),search:r.querySelector('[data-role="dash-search"]'),sort:r.querySelector('[data-role="dash-sort"]'),viewCards:r.querySelector('[data-dash-view="cards"]'),viewCompact:r.querySelector('[data-dash-view="compact"]'),selectBtn:r.querySelector('[data-dash-act="toggle-select"]'),bulkBar:r.querySelector('[data-role="dash-bulk"]'),bulkCount:r.querySelector('[data-role="dash-bulk-count"]'),bulkGroup:r.querySelector('[data-role="dash-bulk-group"]'),feedback:r.querySelector('[data-role="dash-feedback"]'),items:r.querySelector('[data-role="dash-items"]'),favsSub:r.querySelector('[data-role="dash-favs-sub"]')};l.sort.value=te;function O(n){le=String(n||"").trim(),l.feedback.textContent=le,l.feedback.hidden=!le}function X(){const n=Le(),{names:c}=rt();return ot(n.favorites,{...n.settings,favoritesSort:"manual"}).filter(d=>d?.id&&tt(d)&&pe(d)).map(d=>lt(d,c))}function j(n,c){let d=n;m===":none"?d=d.filter(u=>c.groupsOf(u.id).length===0):m&&c.has(m)&&(d=d.filter(u=>c.inGroup(u.id,m)));const w=z.trim().toLowerCase();return w&&(d=d.filter(u=>{const e=c.namesOf(u.id).join(" ");return`${u.title} ${u.originalTitle||""} ${pe(u)} ${e}`.toLowerCase().includes(w)})),te==="az"?d=[...d].sort((u,e)=>String(u.title||"").localeCompare(String(e.title||""),void 0,{sensitivity:"base",numeric:!0})):te==="site"&&(d=[...d].sort((u,e)=>{const a=me(pe(u)).localeCompare(me(pe(e)),void 0,{sensitivity:"base"});return a!==0?a:String(u.title||"").localeCompare(String(e.title||""),void 0,{sensitivity:"base",numeric:!0})})),d}function ie(){const n=ve(),c=!!n?.url;if(l.returnBar.hidden=!c,!c)return;const d=n.media_title||n.title||me(n.url),w=n.playing_audio?"Playing in background: ":"Open page: ";l.returnText.textContent=`${w}${d}`,l.returnBar.classList.toggle("is-playing",!!n.playing_audio)}let ae=null,ce="",de=null;const Z=new Map;function V(n,c,d,w=""){const u=document.createElement("img");u.alt="",u.decoding="async",u.referrerPolicy="no-referrer",n.appendChild(u),Je(u,c,{priority:40,signal:d}).then(()=>{!R&&!d?.aborted&&u.isConnected&&n.classList.add("has-img")}).catch(()=>{w&&Z.get(w)===c&&Z.delete(w),u.remove()})}function M(n,{id:c,url:d,rawArt:w,item:u=null},e){if(!n?.isConnected||e?.aborted)return;const a=u?nt(u):"";if(a&&at(a)){V(n,a,e);return}const o=`${c||""}\0${d||""}\0${w||""}`,s=Z.get(o);if(s){V(n,s,e,o);return}const i={id:c||`browser-dash:${d||w}`,source:"browser",stream_url:d||"",source_url:d||"",thumbnail:w||""};Qe(i,{priority:40,signal:e}).then(()=>{if(R||e?.aborted||!n?.isConnected)return;const b=Ze(i.thumbnail)?i.thumbnail.trim():"";b&&(Z.size>=400&&Z.delete(Z.keys().next().value),Z.set(o,b),V(n,b,e,o))}).catch(()=>{})}function ye(){const n=Y()||[],c=new Set(n.map(e=>e.id)),d=kt.some(e=>!c.has(e));l.restoreBtn.hidden=!d;const w=n.map(e=>`${e.id}	${e.title}	${e.url}	${e.artwork||""}	${e.category||""}`).join(`
`);if(w===ce&&l.pinned.children.length>0)return;if(ce=w,ae?.abort(),ae=null,!n.length){l.pinned.innerHTML='<p class="browser-dash-empty-inline">No pinned shortcuts yet. Click <strong>Restore starter sites</strong> or pin any favorite below.</p>';return}l.pinned.innerHTML=n.map(e=>`
      <div class="browser-pinned-tile" data-bm-id="${g(e.id)}">
        <button class="browser-pinned-open" type="button" data-bm-url="${g(e.url)}" title="${g(e.url)}">
          <span class="browser-pinned-badge" style="--ph-hue:${_e(e.title||e.url)}"><span class="browser-pinned-initials">${g(Re(e.title||me(e.url)))}</span></span>
          <span class="browser-pinned-meta">
            <span class="browser-pinned-title">${g(e.title)}</span>
            <span class="browser-pinned-host">${g(e.category||me(e.url))}</span>
          </span>
        </button>
        <button class="browser-pinned-unpin" type="button" data-bm-remove="${g(e.id)}" aria-label="Unpin ${g(e.title)}" title="Unpin from top bar">×</button>
      </div>
    `).join("");const u=new AbortController;ae=u;for(let e=0;e<n.length;e+=1){const a=n[e],o=l.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape?CSS.escape(a.id):a.id}"] .browser-pinned-badge`);!o||!a.url||M(o,{id:`browser-pin:${a.id}`,url:a.url,rawArt:Oe(a.artwork)},u.signal)}}function ge(n,c){const{counts:d,none:w}=ht(n);m&&m!==":none"&&!c.has(m)&&(m=""),m===":none"&&(c.groups.length===0||w===0)&&(m="");const u=o=>o>0?` <span class="category-chip-count">${o}</span>`:"",e=[`<button class="chip category-chip${m===""?" is-active":""}" type="button" data-dash-cat="" aria-pressed="${m===""}">All Web${u(n.length)}</button>`,...c.groups.map(o=>{const s=d.get(o.id)||0,i=m===o.id;return`<button class="chip category-chip${i?" is-active":""}${s===0?" is-empty":""}" type="button" data-dash-cat="${g(o.id)}" aria-pressed="${i}" title="${g(o.name)}">${g(o.name)}${u(s)}</button>`})];if(c.groups.length>0&&(w>0||m===":none")){const o=m===Ne;e.push(`<button class="chip category-chip${o?" is-active":""}${w===0?" is-empty":""}" type="button" data-dash-cat="${Ne}" aria-pressed="${o}">Uncategorized${u(w)}</button>`)}l.chips.innerHTML=e.join("");const a=!!(m&&m!==":none"&&c.has(m));l.listRename.hidden=!a,l.listDelete.hidden=!a,l.listNew.disabled=c.groups.length>=50||c.locked}function ke(n,c){const d=new Set(n.map(u=>u.id));for(const u of[...t])d.has(u)||t.delete(u);if(l.selectBtn.setAttribute("aria-pressed",P?"true":"false"),l.selectBtn.classList.toggle("is-on",P),l.bulkBar.hidden=!P,!P)return;l.bulkCount.textContent=`${t.size} selected`;const w=l.bulkGroup.value;c.groups.length===0?l.bulkGroup.innerHTML='<option value="">(Create a category first)</option>':(l.bulkGroup.innerHTML=c.groups.map(u=>`<option value="${g(u.id)}">${g(u.name)}</option>`).join(""),c.groups.some(u=>u.id===w)&&(l.bulkGroup.value=w))}function Se(n,c){U?.abort(),U=null,de?.disconnect(),de=null;const d=Y()||[],w=new Map(d.map(a=>[Ce(a.url),a]));if(l.viewCards.setAttribute("aria-pressed",D==="cards"?"true":"false"),l.viewCompact.setAttribute("aria-pressed",D==="compact"?"true":"false"),l.viewCards.classList.toggle("is-on",D==="cards"),l.viewCompact.classList.toggle("is-on",D==="compact"),l.items.className=`browser-dash-items ${D==="compact"?"is-compact":"is-cards"}`,n.length===0){const[a,o]=z.trim()?["No saved web pages match your search","Try a different word or domain, or choose another category."]:m?["No saved web pages in this category yet","Use the Categories button on any favorite or Scan page while browsing."]:["No saved web favorites yet","Open a site above and click Favorite (or Scan page on a playlist/channel) to build your dashboard."];l.items.innerHTML=`<div class="browser-dash-empty"><strong class="browser-dash-empty-title">${g(a)}</strong><span class="browser-dash-empty-text">${g(o)}</span></div>`;return}const u=document.createDocumentFragment(),e=[];for(const a of n){const o=pe(a),s=me(o),i=c.namesOf(a.id),b=w.get(Ce(o)),h=t.has(a.id),v=Oe(a._extra?.artworkUrl||a.thumbnail),p=document.createElement("article");p.className=`browser-fav-card${h?" is-selected":""}`,p.dataset.favId=a.id;const S=i.length?i.map(q=>`<span class="browser-fav-tag">${g(q)}</span>`).join(""):'<span class="browser-fav-tag is-none">Uncategorized</span>';p.innerHTML=`
        ${P?`<label class="browser-fav-check"><input type="checkbox" data-fav-select="${g(a.id)}"${h?" checked":""} aria-label="Select ${g(a.title)}" /></label>`:""}
        <button class="browser-fav-open" type="button" data-fav-open="${g(o)}" title="${g(o)}">
          <span class="browser-fav-thumb" style="--ph-hue:${_e(a.title||s)}">
            <span class="browser-fav-initials">${g(Re(a.title||s))}</span>
          </span>
          <span class="browser-fav-body">
            <span class="browser-fav-title">${g(a.title||s)}</span>
            <span class="browser-fav-host">${g(s)}</span>
            <span class="browser-fav-tags">${S}</span>
          </span>
        </button>
        <div class="browser-fav-actions">
          <button class="browser-fav-act" type="button" data-fav-lists="${g(a.id)}" aria-haspopup="menu" aria-expanded="false" title="${i.length?g(`Categories: ${i.join(", ")}`):"Add to Favorites categories"}">Categories</button>
          <button class="browser-fav-act${b?" is-pinned":""}" type="button" data-fav-pin="${g(a.id)}" aria-pressed="${!!b}" title="${b?"Unpin from top shortcuts bar":"Pin to top shortcuts bar"}">${b?"Pinned":"Pin"}</button>
          <button class="browser-fav-act" type="button" data-fav-rename="${g(a.id)}" title="Rename">Rename</button>
          <button class="browser-fav-act is-remove" type="button" data-fav-remove="${g(a.id)}" aria-label="Remove ${g(a.title)} from Favorites" title="Remove from Favorites">×</button>
        </div>
      `,(v||o)&&e.push({card:p,thumbEl:p.querySelector(".browser-fav-thumb"),id:a.id,url:o,rawArt:v,item:a}),u.appendChild(p)}if(l.items.replaceChildren(u),e.length>0){const a=new AbortController;U=a;const o=Math.min(e.length,24);for(let s=0;s<o;s+=1)M(e[s].thumbEl,e[s],a.signal);if(e.length>o)if(typeof IntersectionObserver=="function"){const s=new IntersectionObserver(i=>{for(const b of i){if(!b.isIntersecting)continue;s.unobserve(b.target);const h=b.target.__dashArtSpec;delete b.target.__dashArtSpec,h&&!a.signal.aborted&&M(h.thumbEl,h,a.signal)}},{rootMargin:"800px 0px"});de=s;for(let i=o;i<e.length;i+=1)e[i].card.__dashArtSpec=e[i],s.observe(e[i].card)}else for(let s=o;s<e.length;s+=1)M(e[s].thumbEl,e[s],a.signal)}}function L(){if(R)return;ie(),ye();const n=he(),c=X(),d=j(c,n);l.favsSub.textContent=c.length?`${c.length} saved web page${c.length===1?"":"s"} across ${n.groups.length} ${n.groups.length===1?"category":"categories"} · shared with Library and Tuner.`:"Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.",ge(c,n),ke(d,n),Se(d,n)}function ee(n){const c=he();N=n,l.listForm.hidden=!1,l.listSubmit.textContent=n==="rename"?"Save":"Add",l.listInput.value=n==="rename"?c.nameOf(m):"",l.listInput.focus(),l.listInput.select()}function ue(){N="",l.listForm.hidden=!0,l.listInput.value=""}return l.listForm.addEventListener("submit",n=>{if(n.preventDefault(),N==="rename"){const d=bt(m,l.listInput.value);if(!d.ok){O(d.error);return}ue(),O("List renamed."),L();return}const c=Xe(l.listInput.value);if(!c.ok){O(c.error);return}m=c.group.id,ue(),O(`Created list "${c.group.name}".`),L()}),l.search.addEventListener("input",()=>{z=l.search.value,L()}),l.sort.addEventListener("change",()=>{te=l.sort.value,Ye(Ve,te),L()}),r.addEventListener("click",async n=>{const c=n.target.closest("[data-dash-view]");if(c){D=c.dataset.dashView==="compact"?"compact":"cards",Ye(je,D),L();return}const d=n.target.closest("[data-dash-cat]");if(d){m=d.dataset.dashCat||"",ue(),O(""),L();return}const w=n.target.closest("[data-bm-url]");if(w){B?.(w.dataset.bmUrl);return}const u=n.target.closest("[data-bm-remove]");if(u){await $?.(u.dataset.bmRemove),L();return}const e=n.target.closest("[data-fav-open]");if(e){if(P){const v=e.closest("[data-fav-id]")?.dataset.favId;v&&(t.has(v)?t.delete(v):t.add(v),L());return}B?.(e.dataset.favOpen);return}const a=n.target.closest("[data-fav-lists]");if(a){n.stopPropagation();const v=a.dataset.favLists,p=X().find(S=>S.id===v);p&&ut(a,null,p);return}const o=n.target.closest("[data-fav-pin]");if(o){n.stopPropagation();const v=o.dataset.favPin,p=X().find(I=>I.id===v);if(!p)return;const S=pe(p),q=(Y()||[]).find(I=>Ce(I.url)===Ce(S));q?(await $?.(q.id),O(`Unpinned "${p.title}" from the top bar.`)):(await k?.({title:p.title,url:S,artwork:p._extra?.artworkUrl||p.thumbnail||"",category:"Web"}),O(`Pinned "${p.title}" to the top bar.`)),L();return}const s=n.target.closest("[data-fav-rename]");if(s){n.stopPropagation();const v=s.dataset.favRename,p=X().find(I=>I.id===v);if(!p||typeof globalThis.prompt!="function")return;const S=globalThis.prompt("Rename favorite:",p.title||"");if(S==null)return;const q=it(p.id,S);q.ok?O("Favorite renamed."):O(q.error||"Could not rename favorite."),L();return}const i=n.target.closest("[data-fav-remove]");if(i){n.stopPropagation();const v=i.dataset.favRemove;Me(v),t.delete(v),O("Removed from Favorites."),L();return}const b=n.target.closest("[data-dash-act]");if(!b)return;const h=b.dataset.dashAct;if(h==="return-page"){f?.();return}if(h==="add-url"){F?.(b);return}if(h==="restore-defaults"){await H?.(),O("Starter shortcuts restored."),L();return}if(h==="open-library-favs"){J?.(m);return}if(h==="list-new"){ee("create");return}if(h==="list-rename"){ee("rename");return}if(h==="list-cancel"){ue();return}if(h==="list-delete"){const v=he().nameOf(m);if(!v||typeof globalThis.confirm=="function"&&!globalThis.confirm(`Delete the category "${v}"? Its saved web pages will stay in All Web Favorites.`))return;const p=ct(m);p.ok?(m="",O(`Deleted category "${v}". Its favorites were kept.`)):O(p.error),L();return}if(h==="toggle-select"){P=!P,P||t.clear(),O(""),L();return}if(h==="bulk-all"){const v=he();for(const p of j(X(),v))t.add(p.id);L();return}if(h==="bulk-clear"){t.clear(),L();return}if(h==="bulk-add"){const v=l.bulkGroup.value;if(!v||t.size===0)return;let p=0;for(const q of t){const I=Ie(q,v);I.ok&&I.changed!==!1&&(p+=1)}const S=he().nameOf(v);O(p?`Added ${p} item${p===1?"":"s"} to "${S}".`:`Selected items are already in "${S}".`),L();return}if(h==="bulk-remove-group"){const v=l.bulkGroup.value;if(!v||t.size===0)return;let p=0;for(const q of t){const I=dt(q,v);I.ok&&I.changed!==!1&&(p+=1)}const S=he().nameOf(v);O(`Removed ${p} item${p===1?"":"s"} from "${S}".`),L();return}if(h==="bulk-delete"){if(t.size===0)return;const v=t.size;if(typeof globalThis.confirm=="function"&&!globalThis.confirm(`Remove ${v} selected web favorite${v===1?"":"s"} from Favorites?`))return;for(const p of[...t])Me(p);t.clear(),O(`Removed ${v} favorite${v===1?"":"s"}.`),L()}}),r.addEventListener("change",n=>{const c=n.target.closest("[data-fav-select]");if(!c)return;const d=c.dataset.favSelect;c.checked?t.add(d):t.delete(d),L();for(const w of r.querySelectorAll("[data-fav-select]"))if(w.dataset.favSelect===d){w.focus({preventScroll:!0});break}}),{render:L,refreshReturnBar:ie,destroy(){R=!0,pt({restoreFocus:!1}),U?.abort(),U=null,de?.disconnect(),de=null,ae?.abort(),ae=null}}}var qe=null,Te=null,be=!0,we="__new__";Be(vt,()=>{be=!0,Te?.()});function A(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function ne(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function Q(r){return et(r)}function $t(r){if(!r)return!1;if(r.querySelector(".modal-backdrop, .category-menu")||r.getElementById?.("app")?.classList?.contains("has-video")||r.querySelector(".drop-hint:not([hidden]), .persistence-notice:not([hidden]), .favorite-undo-toast:not([hidden])"))return!0;try{if(r.querySelector("[popover]:popover-open"))return!0}catch{}return!1}function Ae(r=""){const B=Fe();return[`<option value=""${r===""?" selected":""}>All Favorites (uncategorized)</option>`,...B.map(f=>`<option value="${A(f.id)}"${r===f.id?" selected":""}>${A(f.name)}</option>`),`<option value="${we}"${r===we?" selected":""}>+ New category...</option>`].join("")}function Ct(r,B){if(!r)return{ok:!0,groupId:"",groupName:""};if(r!==we){const $=Fe().find(H=>H.id===r);return $?{ok:!0,groupId:$.id,groupName:$.name}:{ok:!0,groupId:"",groupName:""}}const f=Ee(B||"").slice(0,40);if(!f)return{ok:!1,error:"Enter a name for the new category."};const F=Fe().find($=>$.name.toLowerCase()===f.toLowerCase());if(F)return{ok:!0,groupId:F.id,groupName:F.name};const k=Xe(f);return!k?.ok||!k.group?.id?{ok:!1,error:k?.error||"Could not create category."}:{ok:!0,groupId:k.group.id,groupName:k.group.name}}function Bt(r){const B=Q(r);return B?Le().favorites.some(f=>tt(f)&&Q(pe(f))===B):!1}function At(r,B={}){qe?.();let f=!1,F=[],k=!B?.url&&(be||!E().url),$="",H=!1,J=0,Y=null,ve=null,m=!1,z="",te="",D=null,P=null;r.innerHTML=`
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
  `;const t={back:r.querySelector('[data-act="back"]'),forward:r.querySelector('[data-act="forward"]'),reload:r.querySelector('[data-act="reload"]'),home:r.querySelector('[data-act="home"]'),addressForm:r.querySelector('[data-role="address-form"]'),addressInput:r.querySelector('[data-role="address-input"]'),adblock:r.querySelector('[data-act="adblock"]'),shieldLabel:r.querySelector('[data-role="shield-label"]'),collectOpen:r.querySelector('[data-act="collect-open"]'),saveOpen:r.querySelector('[data-act="save-open"]'),favBtnLabel:r.querySelector('[data-role="fav-btn-label"]'),moreOpen:r.querySelector('[data-act="more-open"]'),bookmarksBar:r.querySelector('[data-role="bookmarks-bar"]'),statusLine:r.querySelector('[data-role="status-line"]'),viewport:r.querySelector('[data-role="viewport"]'),startScreen:r.querySelector('[data-role="start-screen"]'),previewLayer:r.querySelector('[data-role="preview-layer"]'),previewImg:r.querySelector('[data-role="preview-img"]'),previewCaption:r.querySelector('[data-role="preview-caption"]'),panelOverlay:r.querySelector('[data-role="panel-overlay"]'),panelCard:r.querySelector('[data-role="panel-card"]'),panelTitle:r.querySelector('[data-role="panel-title"]'),panelBody:r.querySelector('[data-role="panel-body"]'),panelClose:r.querySelector('[data-act="panel-close"]')};function U(e,a=!1){const o=String(e||"").trim();t.statusLine.textContent=o,t.statusLine.classList.toggle("is-error",!!(a&&o)),t.statusLine.hidden=!o,l()}function N(){const e=F.map(o=>`
      <span class="browser-bm-chip" data-bm-id="${A(o.id)}">
        <button class="browser-bm-open" type="button" data-bm-url="${A(o.url)}" title="${A(o.url)}">${A(o.title)}</button>
        <button class="browser-bm-del" type="button" data-bm-remove="${A(o.id)}" aria-label="Unpin ${A(o.title)}" title="Unpin shortcut">×</button>
      </span>
    `).join(""),a=k||!E().url?"Add a shortcut to the top bar":"Pin the current page to the top shortcuts bar";t.bookmarksBar.innerHTML=`${e}<button class="browser-bm-add" type="button" data-act="pin-current" title="${A(a)}" aria-label="${A(a)}">+ Pin</button>`,M.render()}function le(e=E()){const a=!k&&!!e?.url&&Bt(e.url);t.favBtnLabel.textContent=a?"★ Favorited":"☆ Favorite",t.saveOpen.classList.toggle("is-fav",a),t.saveOpen.setAttribute("aria-pressed",a?"true":"false"),t.collectOpen.disabled=k||!e?.url,t.home.classList.toggle("is-active",k),t.home.setAttribute("aria-pressed",k?"true":"false")}function R(e){if(f||!e)return;t.back.disabled=!e.can_go_back,t.forward.disabled=!e.can_go_forward,t.reload.title=e.loading?"Stop loading":"Reload",t.reload.setAttribute("aria-label",e.loading?"Stop loading":"Reload"),document.activeElement!==t.addressInput&&(t.addressInput.value=k?"":e.url||"");const a=e.adblock!==!1;t.adblock.classList.toggle("is-on",a),t.adblock.setAttribute("aria-pressed",a?"true":"false");const o=Number(e.blocked_count)||0;t.shieldLabel.textContent=a&&o>0?`Shield (${o})`:"Shield",le(e),e.error?U(e.error,!0):e.available?t.statusLine.textContent&&!t.statusLine.classList.contains("is-error")&&U(""):U("Embedded Browser runs inside the Windows desktop app window.",!1);const s=k||!e.url&&!$;t.startScreen.hidden=!s,s&&M.refreshReturnBar();const i=!s&&(m||!!$);t.previewLayer.hidden=!i,i&&z&&t.previewImg.getAttribute("src")!==z?(t.previewImg.src=z,t.previewImg.hidden=!1):z||(t.previewImg.hidden=!0),t.previewCaption.textContent=e.playing_audio?"Browser audio keeps playing behind this dialog":"Browser paused behind overlay"}function l(e=!1){if(f)return;const a=E(),o=!!a.available&&!k&&!!a.url&&!m&&!$,s=t.viewport.getBoundingClientRect(),i=Math.max(1,Math.round(window.innerWidth||document.documentElement.clientWidth||1)),b=Math.max(1,Math.round(window.innerHeight||document.documentElement.clientHeight||1)),h={action:"bounds",left:Math.max(0,Math.round(s.left)),top:Math.max(0,Math.round(s.top)),width:Math.max(0,Math.round(s.width)),height:Math.max(0,Math.round(s.height)),viewport_w:i,viewport_h:b,visible:o&&s.width>40&&s.height>40},v=`${h.left},${h.top},${h.width},${h.height},${h.viewport_w},${h.viewport_h},${h.visible}`;!e&&v===te||(te=v,K(h).catch(()=>{}))}async function O(){const e=E();if(e.available&&e.ready&&e.url&&!k)try{const a=await K({action:"capture_preview"});!f&&(m||$)&&a?.preview&&(z=a.preview)}catch{}R(E()),l(!0)}function X(){if(f)return;const e=$t(document);e!==m&&(m=e,m?O():($||(z="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),R(E()),l(!0)))}function j({restoreFocus:e=!0}={}){if(!$)return;J+=1,Y?.abort(),Y=null,$="",H=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide"),m||(z="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),R(E()),l(!0);const a=ve;if(ve=null,e&&a?.isConnected)try{a.focus()}catch{}}async function ie(e){const a=String(e||"").trim();if(a){U(""),Le().currentItem&&Ue(),be=!1,k=!1,$="",H=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide");try{R(await K({action:"navigate",url:a})||E()),l(!0)}catch(o){U(o?.message||"Could not open that web address.",!0)}}}function ae(e,a=""){const o=e.querySelector('[data-role="fav-group-select"]'),s=e.querySelector('[data-role="fav-group-new"]'),i=()=>{if(!o||!s)return;const b=o.value===we;s.hidden=!b,b&&!s.value&&a&&(s.value=Ee(a).slice(0,40)),b&&s.focus()};return o?.addEventListener("change",i),i(),{resolve:()=>Ct(o?.value||"",s?.value||""),refreshOptions:(b="")=>{o&&(o.innerHTML=Ae(b),s&&(s.value="",s.hidden=!0))}}}function ce(){const e=E(),a=H?{url:"",title:"",artwork:"",streams:[]}:D||{url:e.url,title:e.title,artwork:e.artwork||e.favicon,streams:[]},o=Array.isArray(a.streams)?a.streams:[],s="";t.panelTitle.textContent=H?"Add Web URL to Favorites":"Save to Favorites",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
      <form class="browser-save-form" data-role="save-form">
        <label class="browser-field">
          <span>Name</span>
          <input type="text" data-role="save-title" value="${A(a.title||ne(a.url))}" placeholder="Site or channel name" maxlength="160" required />
        </label>
        <label class="browser-field">
          <span>Address</span>
          <input type="text" data-role="save-url" value="${A(a.url)}" placeholder="https://example.com/" maxlength="2048" required />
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
          <input type="checkbox" data-role="save-bookmark"${s} />
          <span>Pin to top shortcuts bar</span>
        </label>
        <div class="browser-save-actions">
          <button class="btn btn-primary" type="submit">Save</button>
          <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
        </div>
      </form>
      ${o.length?`
        <div class="browser-detected-streams">
          <h4>Direct stream found on this page</h4>
          <p class="browser-detected-hint">Direct streams play in the native player with full EQ, Recorder, and Tuner support.</p>
          <div class="browser-stream-list">
            ${o.map((p,S)=>`
              <div class="browser-stream-row">
                <span class="browser-stream-url" title="${A(p.url)}">${A(p.url)}</span>
                <button class="btn" type="button" data-act="save-stream" data-stream-index="${S}">Add to My Playlists</button>
              </div>
            `).join("")}
          </div>
        </div>
      `:""}
      <div class="browser-save-feedback" data-role="save-feedback" role="status" aria-live="polite"></div>
    `;const i=t.panelBody.querySelector('[data-role="save-form"]'),b=t.panelBody.querySelector('[data-role="save-feedback"]'),h=ae(t.panelBody,ne(a.url));let v="";i.addEventListener("submit",async p=>{p.preventDefault();const S=i.querySelector('[data-role="save-title"]').value.trim(),q=i.querySelector('[data-role="save-url"]').value.trim(),I=i.querySelector('[data-role="save-category"]').value,re=i.querySelector('[data-role="save-favorite"]').checked,fe=i.querySelector('[data-role="save-bookmark"]').checked;if(!re&&!fe){b.textContent="Select at least one destination (Favorites or top shortcuts bar).";return}if(!q){b.textContent="Enter a web address first.";return}const W=ze(q);if(!W){b.textContent="Enter a public http:// or https:// web address.";return}try{let x="";if(re){if(!S){b.textContent="Enter a name first.";return}const y=h.resolve();if(!y.ok){b.textContent=y.error;return}const _=!!a.url&&Q(W)===Q(a.url),C=!!e.url&&Q(W)===Q(e.url),G=_?a.artwork||(C?e.artwork:"")||"":C&&e.artwork||"",T=Ge({title:S,url:W,artwork:G,category:I});if(!T){b.textContent="Enter a public http:// or https:// web address.";return}Pe(T),y.groupId?(Ie(T.id,y.groupId),h.refreshOptions(y.groupId),v=y.groupId,x=` in "${y.groupName}"`):v=""}if(fe){const y=!!a.url&&Q(W)===Q(a.url),_=!!e.url&&Q(W)===Q(e.url),C=y?a.artwork||(_?e.artwork:"")||"":_&&e.artwork||"",G=await $e({title:S,url:W,artwork:C,category:I});Array.isArray(G?.bookmarks)&&(F=G.bookmarks,N())}le(),M.render(),b.textContent=re&&fe?`Saved to Favorites${x} and pinned to top bar.`:re?`Saved to Favorites${x}.`:"Pinned to top shortcuts bar."}catch(x){b.textContent=x?.message||"Could not save."}}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{j(),B.openFavorites?.(v)});for(const p of t.panelBody.querySelectorAll('[data-act="save-stream"]'))p.addEventListener("click",async()=>{const S=Number(p.dataset.streamIndex),q=o[S];if(q){p.disabled=!0;try{const I=q.kind==="audio"?"radio":"tv";await st({url:q.url,name:a.title||ne(q.url),kind:"stream",defaultType:I}),b.textContent="Direct stream added to Library > My Playlists."}catch(I){b.textContent=I?.message||"Could not add stream."}finally{p.disabled=!1}}})}function de(){t.panelTitle.textContent="Browser Options",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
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
    `;const e=t.panelBody.querySelector('[data-role="more-feedback"]');t.panelBody.querySelector('[data-more-act="add-custom"]')?.addEventListener("click",()=>{H=!0,$="save",ce(),t.panelBody.querySelector("input, select, button")?.focus?.()}),t.panelBody.querySelector('[data-more-act="restore-defaults"]')?.addEventListener("click",async()=>{try{F=await De(),N(),e.textContent="Starter shortcuts restored."}catch(a){e.textContent=a?.message||"Could not restore starter shortcuts."}}),t.panelBody.querySelector('[data-more-act="open-library"]')?.addEventListener("click",()=>{j(),B.openFavorites?.("")}),t.panelBody.querySelector('[data-act="clear-cookies"]')?.addEventListener("click",async()=>{if(!(typeof globalThis.confirm=="function"&&!globalThis.confirm("Clear all browser cookies and sign out of websites in the Browser tab?")))try{await K({action:"clear_cookies"}),e.textContent="Browser cookies and logins cleared."}catch(a){e.textContent=a?.message||"Could not clear cookies."}})}function Z(){const e=P||{page:{},items:[]},a=Array.isArray(e.items)?e.items:[],o=e.page?.title||E().title||ne(e.page?.url||E().url);if(t.panelTitle.textContent="Scan Page for Links",t.panelCard.classList.add("is-wide"),!a.length){t.panelBody.innerHTML=`
        <p class="browser-save-loading">No video, playlist, or channel links were detected on this page yet. Scroll the page so thumbnails load, or use <strong>☆ Favorite</strong> to save the current page.</p>
        <div class="browser-save-actions">
          <button class="btn" type="button" data-act="collect-retry">Scan again</button>
          <button class="btn btn-primary" type="button" data-act="switch-to-save">Save current page</button>
        </div>
      `,t.panelBody.querySelector('[data-act="collect-retry"]')?.addEventListener("click",()=>{$="",V("collect")}),t.panelBody.querySelector('[data-act="switch-to-save"]')?.addEventListener("click",()=>{$="",V("save")});return}const s=new Set(a.slice(0,12).map(x=>x.url));let i="",b="";t.panelBody.innerHTML=`
      <div class="browser-collect-bar">
        <input class="browser-inline-input" type="search" data-role="collect-filter" placeholder="Filter ${a.length} links found on this page..." aria-label="Filter page links" />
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
            <input class="browser-inline-input" type="text" data-role="fav-group-new" value="${A(Ee(o).slice(0,40))}" placeholder="Category name..." maxlength="40" />
          </label>
        </div>
        <div class="browser-collect-footer">
          <label class="browser-check-row">
            <input type="checkbox" data-role="collect-bookmarks" />
            <span>Also pin selected to top shortcuts bar</span>
          </label>
          <div class="browser-collect-btns">
            <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
            <button class="btn btn-primary" type="button" data-act="collect-save">Save selected (${s.size})</button>
          </div>
        </div>
        <div class="browser-save-feedback" data-role="collect-feedback" role="status" aria-live="polite"></div>
      </div>
    `;const h=t.panelBody.querySelector('[data-role="collect-filter"]'),v=t.panelBody.querySelector('[data-role="collect-grid"]'),p=t.panelBody.querySelector('[data-role="collect-count"]'),S=t.panelBody.querySelector('[data-act="collect-save"]'),q=t.panelBody.querySelector('[data-role="collect-feedback"]'),I=ae(t.panelBody,o),re=()=>{const x=i.trim().toLowerCase();return x?a.filter(y=>String(y.title||"").toLowerCase().includes(x)||y.channel&&String(y.channel).toLowerCase().includes(x)||String(y.url||"").toLowerCase().includes(x)):a},fe=()=>{p.textContent=`${s.size} selected`,S.textContent=`Save selected (${s.size})`,S.disabled=s.size===0},W=()=>{Y?.abort();const x=typeof AbortController=="function"?new AbortController:null;Y=x;const y=re();v.innerHTML=y.map((C,G)=>{const T=s.has(C.url),oe=Oe(C.artwork),se=[C.channel,C.duration].filter(Boolean).join(" · ")||ne(C.url);return`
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
        `}).join(""),fe();const _=x?.signal;for(const C of v.querySelectorAll("img[data-relay-art]")){const G=C.getAttribute("data-relay-art");if(!G)continue;const T={id:`browser-link:${mt(G)}`,source:"browser",thumbnail:G};Qe(T,{priority:40,signal:_}).then(()=>{if(f||_?.aborted||!C.isConnected)return;const oe=Ze(T.thumbnail)?T.thumbnail.trim():"";if(oe)return Je(C,oe,{priority:40,signal:_}).then(()=>{if(f||_?.aborted||!C.isConnected)return;C.hidden=!1;const se=C.parentElement?.querySelector(".browser-collect-thumb-ph");se&&(se.hidden=!0)})}).catch(()=>{})}};v.addEventListener("change",x=>{const y=x.target.closest("[data-collect-check]");if(!y)return;const _=y.dataset.collectCheck;y.checked?s.add(_):s.delete(_),y.closest(".browser-collect-item")?.classList.toggle("is-selected",y.checked),fe()}),h.addEventListener("input",()=>{i=h.value,W()}),t.panelBody.querySelector('[data-act="collect-all"]').addEventListener("click",()=>{for(const x of re())s.add(x.url);W()}),t.panelBody.querySelector('[data-act="collect-none"]').addEventListener("click",()=>{for(const x of re())s.delete(x.url);W()}),S.addEventListener("click",async()=>{const x=a.filter(T=>s.has(T.url));if(!x.length)return;const y=I.resolve();if(!y.ok){q.textContent=y.error;return}S.disabled=!0;const _=!!t.panelBody.querySelector('[data-role="collect-bookmarks"]')?.checked;let C=0;for(const T of x){if(f)break;const oe=T.kind==="audio"?"Music":"Video",se=Ge({title:T.title,url:T.url,artwork:T.artwork||"",category:oe});if(se){if(Pe(se),y.groupId&&Ie(se.id,y.groupId),_)try{const xe=await $e({title:T.title,url:T.url,artwork:T.artwork||"",category:oe});Array.isArray(xe?.bookmarks)&&(F=xe.bookmarks)}catch{}C+=1}}if(f)return;_&&N(),M.render(),y.groupId?(I.refreshOptions(y.groupId),b=y.groupId):b="",S.disabled=!1;const G=y.groupName?` into "${y.groupName}"`:"";q.textContent=`Saved ${C} item${C===1?"":"s"} to Favorites${G}.`}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{j(),B.openFavorites?.(b)}),W()}async function V(e,{custom:a=!1,trigger:o=null}={}){if($===e&&!a){j();return}const s=++J;if(ve=o||(e==="collect"?t.collectOpen:e==="more"?t.moreOpen:t.saveOpen),$=e,H=e==="save"&&!!a,await O(),!(f||s!==J||$!==e)){if(t.panelOverlay.hidden=!1,t.panelCard.classList.toggle("is-wide",e==="collect"),e==="more"){de(),t.panelBody.querySelector("button")?.focus?.();return}if(H){D=null,ce(),t.panelBody.querySelector("input, select, button")?.focus?.();return}t.panelTitle.textContent=e==="collect"?"Scan Page for Links":"Save to Favorites",t.panelBody.innerHTML=`<p class="browser-save-loading">${e==="collect"?"Scanning page links and thumbnails...":"Reading page details..."}</p>`;try{t.panelClose.focus()}catch{}try{e==="collect"?(P=(await K({action:"collect"}))?.collected||null,!f&&s===J&&$==="collect"&&(Z(),t.panelBody.querySelector("input, select, button")?.focus?.())):(D=(await K({action:"inspect"}))?.page||null,!f&&s===J&&$==="save"&&(ce(),t.panelBody.querySelector("input, select, button")?.focus?.()))}catch{!f&&s===J&&$===e&&(e==="collect"?(P=null,Z()):(D=null,ce()))}}}const M=St(t.startScreen,{onNavigate:e=>{ie(e)},onReturnToPage:()=>{E().url&&(Le().currentItem&&Ue(),be=!1,k=!1,R(E()),l(!0))},onOpenAddUrl:e=>{V("save",{custom:!0,trigger:e})},onPinUrl:async e=>{const a=await $e(e);!f&&Array.isArray(a?.bookmarks)&&(F=a.bookmarks,N())},onUnpinBookmark:async e=>{const a=await We(e);f||(F=a,N())},onRestoreDefaults:async()=>{const e=await De();f||(F=e,N())},onOpenLibraryFavorites:e=>{B.openFavorites?.(e||"")},getBookmarks:()=>F,getBrowserState:E});t.back.addEventListener("click",()=>{K({action:"back"}).catch(()=>{})}),t.forward.addEventListener("click",()=>{K({action:"forward"}).catch(()=>{})}),t.reload.addEventListener("click",()=>{const e=E().loading?"stop":"reload";K({action:e}).catch(()=>{})});function ye(){f||(j({restoreFocus:!1}),be=!0,k=!0,M.render(),R(E()),l(!0))}Te=ye,t.home.addEventListener("click",ye),t.addressForm.addEventListener("submit",e=>{e.preventDefault(),ie(t.addressInput.value)}),t.adblock.addEventListener("click",()=>{const e=E().adblock===!1;K({action:"adblock",enabled:e}).catch(()=>{})}),t.collectOpen.addEventListener("click",()=>{V("collect")}),t.saveOpen.addEventListener("click",()=>{const e=E();V("save",{custom:k||!e.url})}),t.moreOpen.addEventListener("click",()=>{V("more")}),t.panelClose.addEventListener("click",j),t.panelOverlay.addEventListener("click",e=>{e.target===t.panelOverlay&&j()});const ge=async e=>{if(f)return;const a=e.target.closest('[data-act="pin-current"]');if(a){const i=E();if(k||!i.url){V("save",{custom:!0,trigger:a});return}const b=ze(i.url);if(!b)return;try{const h=await $e({title:i.title||ne(b),url:b,artwork:i.artwork||i.favicon||"",category:"Web"});!f&&Array.isArray(h?.bookmarks)&&(F=h.bookmarks,N(),U(`Pinned "${h.bookmark?.title||ne(b)}" to top shortcuts bar.`))}catch(h){U(h?.message||"Could not pin page.",!0)}return}const o=e.target.closest("[data-bm-url]");if(o){ie(o.dataset.bmUrl);return}const s=e.target.closest("[data-bm-remove]");if(s){const i=s.dataset.bmRemove;We(i).then(b=>{f||(F=b,N())}).catch(()=>{})}};t.bookmarksBar.addEventListener("click",ge);const ke=e=>{f||!$||e.key==="Escape"&&(e.preventDefault(),j())};document.addEventListener("keydown",ke);const Se=()=>l();window.addEventListener("resize",Se);let L=null;typeof ResizeObserver=="function"&&(L=new ResizeObserver(()=>l()),L.observe(t.viewport));let ee=null;if(typeof MutationObserver=="function"&&document.body){const e=new WeakSet,a=()=>{for(const i of document.body.children||[])e.has(i)||i.matches?.(".drop-hint, .persistence-notice, .favorite-undo-toast, .category-menu")&&(e.add(i),ee.observe(i,{attributes:!0,attributeFilter:["hidden"]}))};ee=new MutationObserver(()=>{a(),X()}),ee.observe(document.body,{childList:!0});const o=document.getElementById("modal-host");o&&ee.observe(o,{childList:!0});const s=document.getElementById("app");s&&ee.observe(s,{attributes:!0,attributeFilter:["class"]}),a()}const ue=()=>X();document.addEventListener("toggle",ue,!0);const n=wt(e=>R(e)),c=Be("favorites-change",()=>{f||(le(),k&&M.render())}),d=Be(ft,()=>{f||k&&M.render()}),w=Be("mode-change",e=>{e!=="browser"&&u()});function u(){f||(f=!0,J+=1,Y?.abort(),Y=null,ve=null,qe=null,Te=null,M.destroy(),He(!1),n(),c(),d(),w(),t.bookmarksBar.removeEventListener("click",ge),document.removeEventListener("keydown",ke),window.removeEventListener("resize",Se),document.removeEventListener("toggle",ue,!0),L?.disconnect(),ee?.disconnect(),K({action:"bounds",left:0,top:0,width:0,height:0,viewport_w:0,viewport_h:0,visible:!1}).catch(()=>{}))}qe=u,He(!0),X(),gt().then(e=>{f||(F=e,N())}).catch(()=>{}),yt().then(e=>{f||(B?.url?(be=!1,k=!1,R(e),ie(B.url)):e.url&&!be?(k=!1,R(e),l(!0)):(k=!0,M.render(),R(e),l(!0)))}).catch(()=>{f||(k=!0,M.render(),R(E()),l(!0))})}export{At as renderBrowser};
