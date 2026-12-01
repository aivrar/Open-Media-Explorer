import{Fr as at,P as Re,Sr as rt,Ti as Me,Vr as ot,W as Be,_ as Le,dr as Qe,fr as Ze,mr as Je,nr as st,o as _e,wi as Pe,xt as nt,zr as lt}from"./state-C1AenXsd.js";import{S as it,W as Ue,Y as ct,at as dt,ct as Fe,dt as ut,ft as he,ht as pt,it as bt,lt as Xe,mt as vt,ot as Ne,pt as Ie,rt as ft,st as Ee,ut as ht}from"./index-Dy7x6Psa.js";import{D as Te,E as He,I as ue,L as et,M as mt,O as $e,T as De,f as wt,h as E,j as yt,k as We,p as gt,s as K,u as Ge,x as ze,y as tt}from"./sources-CGRct-Vk.js";var je="worldmedia.browser.dashboard.view",Ve="worldmedia.browser.dashboard.sort",kt=["web-youtube","web-soundcloud","web-bandcamp","web-mixcloud","web-twitch","web-somafm","web-radioparadise","web-pluto","web-tubi"];function g(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function me(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function Ce(r){return et(r)}function Ke(r,B,f){try{const F=globalThis.localStorage?.getItem?.(r);return f.includes(F)?F:B}catch{return B}}function Ye(r,B){try{globalThis.localStorage?.setItem?.(r,B)}catch{}}function St(r,{onNavigate:B,onReturnToPage:f,onOpenAddUrl:F,onPinUrl:k,onUnpinBookmark:$,onRestoreDefaults:H,onOpenLibraryFavorites:J,getBookmarks:Y,getBrowserState:be}){let m="",z="",ee=Ke(Ve,"order",["order","az","site"]),D=Ke(je,"cards",["cards","compact"]),P=!1;const t=new Set;let U=null,N="",ne="",R=!1;r.innerHTML=`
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
  `;const l={returnBar:r.querySelector('[data-role="dash-return"]'),returnText:r.querySelector('[data-role="dash-return-text"]'),pinned:r.querySelector('[data-role="dash-pinned"]'),restoreBtn:r.querySelector('[data-dash-act="restore-defaults"]'),chips:r.querySelector('[data-role="dash-chips"]'),listNew:r.querySelector('[data-dash-act="list-new"]'),listRename:r.querySelector('[data-dash-act="list-rename"]'),listDelete:r.querySelector('[data-dash-act="list-delete"]'),listForm:r.querySelector('[data-role="dash-list-form"]'),listInput:r.querySelector('[data-role="dash-list-input"]'),listSubmit:r.querySelector('[data-role="dash-list-submit"]'),search:r.querySelector('[data-role="dash-search"]'),sort:r.querySelector('[data-role="dash-sort"]'),viewCards:r.querySelector('[data-dash-view="cards"]'),viewCompact:r.querySelector('[data-dash-view="compact"]'),selectBtn:r.querySelector('[data-dash-act="toggle-select"]'),bulkBar:r.querySelector('[data-role="dash-bulk"]'),bulkCount:r.querySelector('[data-role="dash-bulk-count"]'),bulkGroup:r.querySelector('[data-role="dash-bulk-group"]'),feedback:r.querySelector('[data-role="dash-feedback"]'),items:r.querySelector('[data-role="dash-items"]'),favsSub:r.querySelector('[data-role="dash-favs-sub"]')};l.sort.value=ee;function T(o){ne=String(o||"").trim(),l.feedback.textContent=ne,l.feedback.hidden=!ne}function X(){const o=Le(),{names:i}=at();return nt(o.favorites,{...o.settings,favoritesSort:"manual"}).filter(c=>c?.id&&tt(c)&&ue(c)).map(c=>lt(c,i))}function j(o,i){let c=o;m===":none"?c=c.filter(d=>i.groupsOf(d.id).length===0):m&&i.has(m)&&(c=c.filter(d=>i.inGroup(d.id,m)));const w=z.trim().toLowerCase();return w&&(c=c.filter(d=>{const e=i.namesOf(d.id).join(" ");return`${d.title} ${d.originalTitle||""} ${ue(d)} ${e}`.toLowerCase().includes(w)})),ee==="az"?c=[...c].sort((d,e)=>String(d.title||"").localeCompare(String(e.title||""),void 0,{sensitivity:"base",numeric:!0})):ee==="site"&&(c=[...c].sort((d,e)=>{const a=me(ue(d)).localeCompare(me(ue(e)),void 0,{sensitivity:"base"});return a!==0?a:String(d.title||"").localeCompare(String(e.title||""),void 0,{sensitivity:"base",numeric:!0})})),c}function le(){const o=be(),i=!!o?.url;if(l.returnBar.hidden=!i,!i)return;const c=o.media_title||o.title||me(o.url),w=o.playing_audio?"Playing in background: ":"Open page: ";l.returnText.textContent=`${w}${c}`,l.returnBar.classList.toggle("is-playing",!!o.playing_audio)}let te=null,ie="",ce=null;const Q=new Map;function V(o,i,c,w=""){const d=document.createElement("img");d.alt="",d.decoding="async",d.referrerPolicy="no-referrer",o.appendChild(d),Ze(d,i,{priority:40,signal:c}).then(()=>{!R&&!c?.aborted&&d.isConnected&&o.classList.add("has-img")}).catch(()=>{w&&Q.get(w)===i&&Q.delete(w),d.remove()})}function M(o,{id:i,url:c,rawArt:w,item:d=null},e){if(!o?.isConnected||e?.aborted)return;const a=d?st(d):"";if(a&&rt(a)){V(o,a,e);return}const n=`${i||""}\0${c||""}\0${w||""}`,s=Q.get(n);if(s){V(o,s,e,n);return}const p={id:i||`browser-dash:${c||w}`,source:"browser",stream_url:c||"",source_url:c||"",thumbnail:w||""};Je(p,{priority:40,signal:e}).then(()=>{if(R||e?.aborted||!o?.isConnected)return;const b=Qe(p.thumbnail)?p.thumbnail.trim():"";b&&(Q.size>=400&&Q.delete(Q.keys().next().value),Q.set(n,b),V(o,b,e,n))}).catch(()=>{})}function ye(){const o=Y()||[],i=new Set(o.map(e=>e.id)),c=kt.some(e=>!i.has(e));l.restoreBtn.hidden=!c;const w=o.map(e=>`${e.id}	${e.title}	${e.url}	${e.artwork||""}	${e.category||""}`).join(`
`);if(w===ie&&l.pinned.children.length>0)return;if(ie=w,te?.abort(),te=null,!o.length){l.pinned.innerHTML='<p class="browser-dash-empty-inline">No pinned shortcuts yet. Click <strong>Restore starter sites</strong> or pin any favorite below.</p>';return}l.pinned.innerHTML=o.map(e=>`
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
    `).join("");const d=new AbortController;te=d;for(let e=0;e<o.length;e+=1){const a=o[e],n=l.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape?CSS.escape(a.id):a.id}"] .browser-pinned-badge`);!n||!a.url||M(n,{id:`browser-pin:${a.id}`,url:a.url,rawArt:Te(a.artwork)},d.signal)}}function ge(o,i){const{counts:c,none:w}=ut(o);m&&m!==":none"&&!i.has(m)&&(m=""),m===":none"&&(i.groups.length===0||w===0)&&(m="");const d=[`<button class="chip category-chip${m===""?" is-active":""}" type="button" data-dash-cat="" aria-pressed="${m===""}">All Web <span class="category-chip-count">${o.length}</span></button>`,...i.groups.map(a=>{const n=c.get(a.id)||0,s=m===a.id;return`<button class="chip category-chip${s?" is-active":""}${n===0?" is-empty":""}" type="button" data-dash-cat="${g(a.id)}" aria-pressed="${s}" title="${g(a.name)}">${g(a.name)} <span class="category-chip-count">${n}</span></button>`})];if(i.groups.length>0){const a=m===Ne;d.push(`<button class="chip category-chip${a?" is-active":""}${w===0?" is-empty":""}" type="button" data-dash-cat="${Ne}" aria-pressed="${a}">Uncategorized <span class="category-chip-count">${w}</span></button>`)}l.chips.innerHTML=d.join("");const e=!!(m&&m!==":none"&&i.has(m));l.listRename.hidden=!e,l.listDelete.hidden=!e,l.listNew.disabled=i.groups.length>=50||i.locked}function ke(o,i){const c=new Set(o.map(d=>d.id));for(const d of[...t])c.has(d)||t.delete(d);if(l.selectBtn.setAttribute("aria-pressed",P?"true":"false"),l.selectBtn.classList.toggle("is-on",P),l.bulkBar.hidden=!P,!P)return;l.bulkCount.textContent=`${t.size} selected`;const w=l.bulkGroup.value;i.groups.length===0?l.bulkGroup.innerHTML='<option value="">(Create a category first)</option>':(l.bulkGroup.innerHTML=i.groups.map(d=>`<option value="${g(d.id)}">${g(d.name)}</option>`).join(""),i.groups.some(d=>d.id===w)&&(l.bulkGroup.value=w))}function Se(o,i){U?.abort(),U=null,ce?.disconnect(),ce=null;const c=Y()||[],w=new Map(c.map(a=>[Ce(a.url),a]));if(l.viewCards.setAttribute("aria-pressed",D==="cards"?"true":"false"),l.viewCompact.setAttribute("aria-pressed",D==="compact"?"true":"false"),l.viewCards.classList.toggle("is-on",D==="cards"),l.viewCompact.classList.toggle("is-on",D==="compact"),l.items.className=`browser-dash-items ${D==="compact"?"is-compact":"is-cards"}`,o.length===0){const[a,n]=z.trim()?["No saved web pages match your search","Try a different word or domain, or choose another category."]:m?["No saved web pages in this category yet","Use the Categories button on any favorite or Scan page while browsing."]:["No saved web favorites yet","Open a site above and click Favorite (or Scan page on a playlist/channel) to build your dashboard."];l.items.innerHTML=`<div class="browser-dash-empty"><strong class="browser-dash-empty-title">${g(a)}</strong><span class="browser-dash-empty-text">${g(n)}</span></div>`;return}const d=document.createDocumentFragment(),e=[];for(const a of o){const n=ue(a),s=me(n),p=i.namesOf(a.id),b=w.get(Ce(n)),h=t.has(a.id),v=Te(a._extra?.artworkUrl||a.thumbnail),u=document.createElement("article");u.className=`browser-fav-card${h?" is-selected":""}`,u.dataset.favId=a.id;const S=p.length?p.map(q=>`<span class="browser-fav-tag">${g(q)}</span>`).join(""):'<span class="browser-fav-tag is-none">Uncategorized</span>';u.innerHTML=`
        ${P?`<label class="browser-fav-check"><input type="checkbox" data-fav-select="${g(a.id)}"${h?" checked":""} aria-label="Select ${g(a.title)}" /></label>`:""}
        <button class="browser-fav-open" type="button" data-fav-open="${g(n)}" title="${g(n)}">
          <span class="browser-fav-thumb" style="--ph-hue:${Me(a.title||s)}">
            <span class="browser-fav-initials">${g(Pe(a.title||s))}</span>
          </span>
          <span class="browser-fav-body">
            <span class="browser-fav-title">${g(a.title||s)}</span>
            <span class="browser-fav-host">${g(s)}</span>
            <span class="browser-fav-tags">${S}</span>
          </span>
        </button>
        <div class="browser-fav-actions">
          <button class="browser-fav-act" type="button" data-fav-lists="${g(a.id)}" aria-haspopup="menu" aria-expanded="false" title="${p.length?g(`Categories: ${p.join(", ")}`):"Add to Favorites categories"}">Categories</button>
          <button class="browser-fav-act${b?" is-pinned":""}" type="button" data-fav-pin="${g(a.id)}" aria-pressed="${!!b}" title="${b?"Unpin from top shortcuts bar":"Pin to top shortcuts bar"}">${b?"Pinned":"Pin"}</button>
          <button class="browser-fav-act" type="button" data-fav-rename="${g(a.id)}" title="Rename">Rename</button>
          <button class="browser-fav-act is-remove" type="button" data-fav-remove="${g(a.id)}" aria-label="Remove ${g(a.title)} from Favorites" title="Remove from Favorites">×</button>
        </div>
      `,(v||n)&&e.push({card:u,thumbEl:u.querySelector(".browser-fav-thumb"),id:a.id,url:n,rawArt:v,item:a}),d.appendChild(u)}if(l.items.replaceChildren(d),e.length>0){const a=new AbortController;U=a;const n=Math.min(e.length,24);for(let s=0;s<n;s+=1)M(e[s].thumbEl,e[s],a.signal);if(e.length>n)if(typeof IntersectionObserver=="function"){const s=new IntersectionObserver(p=>{for(const b of p){if(!b.isIntersecting)continue;s.unobserve(b.target);const h=b.target.__dashArtSpec;delete b.target.__dashArtSpec,h&&!a.signal.aborted&&M(h.thumbEl,h,a.signal)}},{rootMargin:"800px 0px"});ce=s;for(let p=n;p<e.length;p+=1)e[p].card.__dashArtSpec=e[p],s.observe(e[p].card)}else for(let s=n;s<e.length;s+=1)M(e[s].thumbEl,e[s],a.signal)}}function L(){if(R)return;le(),ye();const o=he(),i=X(),c=j(i,o);l.favsSub.textContent=i.length?`${i.length} saved web page${i.length===1?"":"s"} across ${o.groups.length} ${o.groups.length===1?"category":"categories"} · shared with Library and Tuner.`:"Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.",ge(i,o),ke(c,o),Se(c,o)}function ve(o){const i=he();N=o,l.listForm.hidden=!1,l.listSubmit.textContent=o==="rename"?"Save":"Add",l.listInput.value=o==="rename"?i.nameOf(m):"",l.listInput.focus(),l.listInput.select()}function de(){N="",l.listForm.hidden=!0,l.listInput.value=""}return l.listForm.addEventListener("submit",o=>{if(o.preventDefault(),N==="rename"){const c=pt(m,l.listInput.value);if(!c.ok){T(c.error);return}de(),T("List renamed."),L();return}const i=Xe(l.listInput.value);if(!i.ok){T(i.error);return}m=i.group.id,de(),T(`Created list "${i.group.name}".`),L()}),l.search.addEventListener("input",()=>{z=l.search.value,L()}),l.sort.addEventListener("change",()=>{ee=l.sort.value,Ye(Ve,ee),L()}),r.addEventListener("click",async o=>{const i=o.target.closest("[data-dash-view]");if(i){D=i.dataset.dashView==="compact"?"compact":"cards",Ye(je,D),L();return}const c=o.target.closest("[data-dash-cat]");if(c){m=c.dataset.dashCat||"",de(),T(""),L();return}const w=o.target.closest("[data-bm-url]");if(w){B?.(w.dataset.bmUrl);return}const d=o.target.closest("[data-bm-remove]");if(d){await $?.(d.dataset.bmRemove),L();return}const e=o.target.closest("[data-fav-open]");if(e){if(P){const v=e.closest("[data-fav-id]")?.dataset.favId;v&&(t.has(v)?t.delete(v):t.add(v),L());return}B?.(e.dataset.favOpen);return}const a=o.target.closest("[data-fav-lists]");if(a){o.stopPropagation();const v=a.dataset.favLists,u=X().find(S=>S.id===v);u&&bt(a,null,u);return}const n=o.target.closest("[data-fav-pin]");if(n){o.stopPropagation();const v=n.dataset.favPin,u=X().find(I=>I.id===v);if(!u)return;const S=ue(u),q=(Y()||[]).find(I=>Ce(I.url)===Ce(S));q?(await $?.(q.id),T(`Unpinned "${u.title}" from the top bar.`)):(await k?.({title:u.title,url:S,artwork:u._extra?.artworkUrl||u.thumbnail||"",category:"Web"}),T(`Pinned "${u.title}" to the top bar.`)),L();return}const s=o.target.closest("[data-fav-rename]");if(s){o.stopPropagation();const v=s.dataset.favRename,u=X().find(I=>I.id===v);if(!u||typeof globalThis.prompt!="function")return;const S=globalThis.prompt("Rename favorite:",u.title||"");if(S==null)return;const q=it(u.id,S);q.ok?T("Favorite renamed."):T(q.error||"Could not rename favorite."),L();return}const p=o.target.closest("[data-fav-remove]");if(p){o.stopPropagation();const v=p.dataset.favRemove;Re(v),t.delete(v),T("Removed from Favorites."),L();return}const b=o.target.closest("[data-dash-act]");if(!b)return;const h=b.dataset.dashAct;if(h==="return-page"){f?.();return}if(h==="add-url"){F?.(b);return}if(h==="restore-defaults"){await H?.(),T("Starter shortcuts restored."),L();return}if(h==="open-library-favs"){J?.(m);return}if(h==="list-new"){ve("create");return}if(h==="list-rename"){ve("rename");return}if(h==="list-cancel"){de();return}if(h==="list-delete"){const v=he().nameOf(m);if(!v||typeof globalThis.confirm=="function"&&!globalThis.confirm(`Delete the category "${v}"? Its saved web pages will stay in All Web Favorites.`))return;const u=ht(m);u.ok?(m="",T(`Deleted category "${v}". Its favorites were kept.`)):T(u.error),L();return}if(h==="toggle-select"){P=!P,P||t.clear(),T(""),L();return}if(h==="bulk-all"){const v=he();for(const u of j(X(),v))t.add(u.id);L();return}if(h==="bulk-clear"){t.clear(),L();return}if(h==="bulk-add"){const v=l.bulkGroup.value;if(!v||t.size===0)return;let u=0;for(const q of t){const I=Ee(q,v);I.ok&&I.changed!==!1&&(u+=1)}const S=he().nameOf(v);T(u?`Added ${u} item${u===1?"":"s"} to "${S}".`:`Selected items are already in "${S}".`),L();return}if(h==="bulk-remove-group"){const v=l.bulkGroup.value;if(!v||t.size===0)return;let u=0;for(const q of t){const I=vt(q,v);I.ok&&I.changed!==!1&&(u+=1)}const S=he().nameOf(v);T(`Removed ${u} item${u===1?"":"s"} from "${S}".`),L();return}if(h==="bulk-delete"){if(t.size===0)return;const v=t.size;if(typeof globalThis.confirm=="function"&&!globalThis.confirm(`Remove ${v} selected web favorite${v===1?"":"s"} from Favorites?`))return;for(const u of[...t])Re(u);t.clear(),T(`Removed ${v} favorite${v===1?"":"s"}.`),L()}}),r.addEventListener("change",o=>{const i=o.target.closest("[data-fav-select]");if(!i)return;const c=i.dataset.favSelect;i.checked?t.add(c):t.delete(c),L();for(const w of r.querySelectorAll("[data-fav-select]"))if(w.dataset.favSelect===c){w.focus({preventScroll:!0});break}}),{render:L,refreshReturnBar:le,destroy(){R=!0,ft({restoreFocus:!1}),U?.abort(),U=null,ce?.disconnect(),ce=null,te?.abort(),te=null}}}var qe=null,Oe=null,pe=!0,we="__new__";Be(ct,()=>{pe=!0,Oe?.()});function A(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function se(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function Z(r){return et(r)}function $t(r){if(!r)return!1;if(r.querySelector(".modal-backdrop, .category-menu")||r.getElementById?.("app")?.classList?.contains("has-video")||r.querySelector(".drop-hint:not([hidden]), .persistence-notice:not([hidden]), .favorite-undo-toast:not([hidden])"))return!0;try{if(r.querySelector("[popover]:popover-open"))return!0}catch{}return!1}function Ae(r=""){const B=Ie();return[`<option value=""${r===""?" selected":""}>All Favorites (uncategorized)</option>`,...B.map(f=>`<option value="${A(f.id)}"${r===f.id?" selected":""}>${A(f.name)}</option>`),`<option value="${we}"${r===we?" selected":""}>+ New category...</option>`].join("")}function Ct(r,B){if(!r)return{ok:!0,groupId:"",groupName:""};if(r!==we){const $=Ie().find(H=>H.id===r);return $?{ok:!0,groupId:$.id,groupName:$.name}:{ok:!0,groupId:"",groupName:""}}const f=Fe(B||"").slice(0,40);if(!f)return{ok:!1,error:"Enter a name for the new category."};const F=Ie().find($=>$.name.toLowerCase()===f.toLowerCase());if(F)return{ok:!0,groupId:F.id,groupName:F.name};const k=Xe(f);return!k?.ok||!k.group?.id?{ok:!1,error:k?.error||"Could not create category."}:{ok:!0,groupId:k.group.id,groupName:k.group.name}}function Bt(r){const B=Z(r);return B?Le().favorites.some(f=>tt(f)&&Z(ue(f))===B):!1}function At(r,B={}){qe?.();let f=!1,F=[],k=!B?.url&&(pe||!E().url),$="",H=!1,J=0,Y=null,be=null,m=!1,z="",ee="",D=null,P=null;r.innerHTML=`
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
  `;const t={back:r.querySelector('[data-act="back"]'),forward:r.querySelector('[data-act="forward"]'),reload:r.querySelector('[data-act="reload"]'),home:r.querySelector('[data-act="home"]'),addressForm:r.querySelector('[data-role="address-form"]'),addressInput:r.querySelector('[data-role="address-input"]'),adblock:r.querySelector('[data-act="adblock"]'),shieldLabel:r.querySelector('[data-role="shield-label"]'),collectOpen:r.querySelector('[data-act="collect-open"]'),saveOpen:r.querySelector('[data-act="save-open"]'),favBtnLabel:r.querySelector('[data-role="fav-btn-label"]'),moreOpen:r.querySelector('[data-act="more-open"]'),bookmarksBar:r.querySelector('[data-role="bookmarks-bar"]'),statusLine:r.querySelector('[data-role="status-line"]'),viewport:r.querySelector('[data-role="viewport"]'),startScreen:r.querySelector('[data-role="start-screen"]'),previewLayer:r.querySelector('[data-role="preview-layer"]'),previewImg:r.querySelector('[data-role="preview-img"]'),previewCaption:r.querySelector('[data-role="preview-caption"]'),panelOverlay:r.querySelector('[data-role="panel-overlay"]'),panelCard:r.querySelector('[data-role="panel-card"]'),panelTitle:r.querySelector('[data-role="panel-title"]'),panelBody:r.querySelector('[data-role="panel-body"]'),panelClose:r.querySelector('[data-act="panel-close"]')};function U(e,a=!1){const n=String(e||"").trim();t.statusLine.textContent=n,t.statusLine.classList.toggle("is-error",!!(a&&n)),t.statusLine.hidden=!n,l()}function N(){const e=F.map(n=>`
      <span class="browser-bm-chip" data-bm-id="${A(n.id)}">
        <button class="browser-bm-open" type="button" data-bm-url="${A(n.url)}" title="${A(n.url)}">${A(n.title)}</button>
        <button class="browser-bm-del" type="button" data-bm-remove="${A(n.id)}" aria-label="Unpin ${A(n.title)}" title="Unpin shortcut">×</button>
      </span>
    `).join(""),a=k||!E().url?"Add a shortcut to the top bar":"Pin the current page to the top shortcuts bar";t.bookmarksBar.innerHTML=`${e}<button class="browser-bm-add" type="button" data-act="pin-current" title="${A(a)}" aria-label="${A(a)}">+ Pin</button>`,M.render()}function ne(e=E()){const a=!k&&!!e?.url&&Bt(e.url);t.favBtnLabel.textContent=a?"★ Favorited":"☆ Favorite",t.saveOpen.classList.toggle("is-fav",a),t.saveOpen.setAttribute("aria-pressed",a?"true":"false"),t.collectOpen.disabled=k||!e?.url,t.home.classList.toggle("is-active",k),t.home.setAttribute("aria-pressed",k?"true":"false")}function R(e){if(f||!e)return;t.back.disabled=!e.can_go_back,t.forward.disabled=!e.can_go_forward,t.reload.title=e.loading?"Stop loading":"Reload",t.reload.setAttribute("aria-label",e.loading?"Stop loading":"Reload"),document.activeElement!==t.addressInput&&(t.addressInput.value=k?"":e.url||"");const a=e.adblock!==!1;t.adblock.classList.toggle("is-on",a),t.adblock.setAttribute("aria-pressed",a?"true":"false");const n=Number(e.blocked_count)||0;t.shieldLabel.textContent=a&&n>0?`Shield (${n})`:"Shield",ne(e),e.error?U(e.error,!0):e.available?t.statusLine.textContent&&!t.statusLine.classList.contains("is-error")&&U(""):U("Embedded Browser runs inside the Windows desktop app window.",!1);const s=k||!e.url&&!$;t.startScreen.hidden=!s,s&&M.refreshReturnBar();const p=!s&&(m||!!$);t.previewLayer.hidden=!p,p&&z&&t.previewImg.getAttribute("src")!==z?(t.previewImg.src=z,t.previewImg.hidden=!1):z||(t.previewImg.hidden=!0),t.previewCaption.textContent=e.playing_audio?"Browser audio keeps playing behind this dialog":"Browser paused behind overlay"}function l(e=!1){if(f)return;const a=E(),n=!!a.available&&!k&&!!a.url&&!m&&!$,s=t.viewport.getBoundingClientRect(),p=Math.max(1,Math.round(window.innerWidth||document.documentElement.clientWidth||1)),b=Math.max(1,Math.round(window.innerHeight||document.documentElement.clientHeight||1)),h={action:"bounds",left:Math.max(0,Math.round(s.left)),top:Math.max(0,Math.round(s.top)),width:Math.max(0,Math.round(s.width)),height:Math.max(0,Math.round(s.height)),viewport_w:p,viewport_h:b,visible:n&&s.width>40&&s.height>40},v=`${h.left},${h.top},${h.width},${h.height},${h.viewport_w},${h.viewport_h},${h.visible}`;!e&&v===ee||(ee=v,K(h).catch(()=>{}))}async function T(){const e=E();if(e.available&&e.ready&&e.url&&!k)try{const a=await K({action:"capture_preview"});!f&&a?.preview&&(z=a.preview)}catch{}R(E()),l(!0)}function X(){if(f)return;const e=$t(document);e!==m&&(m=e,m?T():($||(z="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),R(E()),l(!0)))}function j({restoreFocus:e=!0}={}){if(!$)return;J+=1,Y?.abort(),Y=null,$="",H=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide"),m||(z="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),R(E()),l(!0);const a=be;if(be=null,e&&a?.isConnected)try{a.focus()}catch{}}async function le(e){const a=String(e||"").trim();if(a){U(""),Le().currentItem&&Ue(),pe=!1,k=!1,$="",H=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide");try{R(await K({action:"navigate",url:a})||E()),l(!0)}catch(n){U(n?.message||"Could not open that web address.",!0)}}}function te(e,a=""){const n=e.querySelector('[data-role="fav-group-select"]'),s=e.querySelector('[data-role="fav-group-new"]'),p=()=>{if(!n||!s)return;const b=n.value===we;s.hidden=!b,b&&!s.value&&a&&(s.value=Fe(a).slice(0,40)),b&&s.focus()};return n?.addEventListener("change",p),p(),{resolve:()=>Ct(n?.value||"",s?.value||""),refreshOptions:(b="")=>{n&&(n.innerHTML=Ae(b),s&&(s.value="",s.hidden=!0))}}}function ie(){const e=E(),a=H?{url:"",title:"",artwork:"",streams:[]}:D||{url:e.url,title:e.title,artwork:e.artwork||e.favicon,streams:[]},n=Array.isArray(a.streams)?a.streams:[],s="";t.panelTitle.textContent=H?"Add Web URL to Favorites":"Save to Favorites",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
      <form class="browser-save-form" data-role="save-form">
        <label class="browser-field">
          <span>Name</span>
          <input type="text" data-role="save-title" value="${A(a.title||se(a.url))}" placeholder="Site or channel name" maxlength="160" required />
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
      ${n.length?`
        <div class="browser-detected-streams">
          <h4>Direct stream found on this page</h4>
          <p class="browser-detected-hint">Direct streams play in the native player with full EQ, Recorder, and Tuner support.</p>
          <div class="browser-stream-list">
            ${n.map((u,S)=>`
              <div class="browser-stream-row">
                <span class="browser-stream-url" title="${A(u.url)}">${A(u.url)}</span>
                <button class="btn" type="button" data-act="save-stream" data-stream-index="${S}">Add to My Playlists</button>
              </div>
            `).join("")}
          </div>
        </div>
      `:""}
      <div class="browser-save-feedback" data-role="save-feedback" role="status" aria-live="polite"></div>
    `;const p=t.panelBody.querySelector('[data-role="save-form"]'),b=t.panelBody.querySelector('[data-role="save-feedback"]'),h=te(t.panelBody,se(a.url));let v="";p.addEventListener("submit",async u=>{u.preventDefault();const S=p.querySelector('[data-role="save-title"]').value.trim(),q=p.querySelector('[data-role="save-url"]').value.trim(),I=p.querySelector('[data-role="save-category"]').value,ae=p.querySelector('[data-role="save-favorite"]').checked,fe=p.querySelector('[data-role="save-bookmark"]').checked;if(!ae&&!fe){b.textContent="Select at least one destination (Favorites or top shortcuts bar).";return}if(!q){b.textContent="Enter a web address first.";return}const W=Ge(q);if(!W){b.textContent="Enter a public http:// or https:// web address.";return}try{let x="";if(ae){if(!S){b.textContent="Enter a name first.";return}const y=h.resolve();if(!y.ok){b.textContent=y.error;return}const _=!!a.url&&Z(W)===Z(a.url),C=!!e.url&&Z(W)===Z(e.url),G=_?a.artwork||(C?e.artwork:"")||"":C&&e.artwork||"",O=ze({title:S,url:W,artwork:G,category:I});if(!O){b.textContent="Enter a public http:// or https:// web address.";return}_e(O),y.groupId?(Ee(O.id,y.groupId),h.refreshOptions(y.groupId),v=y.groupId,x=` in "${y.groupName}"`):v=""}if(fe){const y=!!a.url&&Z(W)===Z(a.url),_=!!e.url&&Z(W)===Z(e.url),C=y?a.artwork||(_?e.artwork:"")||"":_&&e.artwork||"",G=await $e({title:S,url:W,artwork:C,category:I});Array.isArray(G?.bookmarks)&&(F=G.bookmarks,N())}ne(),M.render(),b.textContent=ae&&fe?`Saved to Favorites${x} and pinned to top bar.`:ae?`Saved to Favorites${x}.`:"Pinned to top shortcuts bar."}catch(x){b.textContent=x?.message||"Could not save."}}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{j(),B.openFavorites?.(v)});for(const u of t.panelBody.querySelectorAll('[data-act="save-stream"]'))u.addEventListener("click",async()=>{const S=Number(u.dataset.streamIndex),q=n[S];if(q){u.disabled=!0;try{const I=q.kind==="audio"?"radio":"tv";await ot({url:q.url,name:a.title||se(q.url),kind:"stream",defaultType:I}),b.textContent="Direct stream added to Library > My Playlists."}catch(I){b.textContent=I?.message||"Could not add stream."}finally{u.disabled=!1}}})}function ce(){t.panelTitle.textContent="Browser Options",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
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
    `;const e=t.panelBody.querySelector('[data-role="more-feedback"]');t.panelBody.querySelector('[data-more-act="add-custom"]')?.addEventListener("click",()=>{H=!0,$="save",ie(),t.panelBody.querySelector("input, select, button")?.focus?.()}),t.panelBody.querySelector('[data-more-act="restore-defaults"]')?.addEventListener("click",async()=>{try{F=await He(),N(),e.textContent="Starter shortcuts restored."}catch(a){e.textContent=a?.message||"Could not restore starter shortcuts."}}),t.panelBody.querySelector('[data-more-act="open-library"]')?.addEventListener("click",()=>{j(),B.openFavorites?.("")}),t.panelBody.querySelector('[data-act="clear-cookies"]')?.addEventListener("click",async()=>{if(!(typeof globalThis.confirm=="function"&&!globalThis.confirm("Clear all browser cookies and sign out of websites in the Browser tab?")))try{await K({action:"clear_cookies"}),e.textContent="Browser cookies and logins cleared."}catch(a){e.textContent=a?.message||"Could not clear cookies."}})}function Q(){const e=P||{page:{},items:[]},a=Array.isArray(e.items)?e.items:[],n=e.page?.title||E().title||se(e.page?.url||E().url);if(t.panelTitle.textContent="Scan Page for Links",t.panelCard.classList.add("is-wide"),!a.length){t.panelBody.innerHTML=`
        <p class="browser-save-loading">No video, playlist, or channel links were detected on this page yet. Scroll the page so thumbnails load, or use <strong>☆ Favorite</strong> to save the current page.</p>
        <div class="browser-save-actions">
          <button class="btn" type="button" data-act="collect-retry">Scan again</button>
          <button class="btn btn-primary" type="button" data-act="switch-to-save">Save current page</button>
        </div>
      `,t.panelBody.querySelector('[data-act="collect-retry"]')?.addEventListener("click",()=>{$="",V("collect")}),t.panelBody.querySelector('[data-act="switch-to-save"]')?.addEventListener("click",()=>{$="",V("save")});return}const s=new Set(a.slice(0,12).map(x=>x.url));let p="",b="";t.panelBody.innerHTML=`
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
            <button class="btn btn-primary" type="button" data-act="collect-save">Save selected (${s.size})</button>
          </div>
        </div>
        <div class="browser-save-feedback" data-role="collect-feedback" role="status" aria-live="polite"></div>
      </div>
    `;const h=t.panelBody.querySelector('[data-role="collect-filter"]'),v=t.panelBody.querySelector('[data-role="collect-grid"]'),u=t.panelBody.querySelector('[data-role="collect-count"]'),S=t.panelBody.querySelector('[data-act="collect-save"]'),q=t.panelBody.querySelector('[data-role="collect-feedback"]'),I=te(t.panelBody,n),ae=()=>{const x=p.trim().toLowerCase();return x?a.filter(y=>String(y.title||"").toLowerCase().includes(x)||y.channel&&String(y.channel).toLowerCase().includes(x)||String(y.url||"").toLowerCase().includes(x)):a},fe=()=>{u.textContent=`${s.size} selected`,S.textContent=`Save selected (${s.size})`,S.disabled=s.size===0},W=()=>{Y?.abort();const x=typeof AbortController=="function"?new AbortController:null;Y=x;const y=ae();v.innerHTML=y.map((C,G)=>{const O=s.has(C.url),re=Te(C.artwork),oe=[C.channel,C.duration].filter(Boolean).join(" · ")||se(C.url);return`
          <label class="browser-collect-item${O?" is-selected":""}" data-item-url="${A(C.url)}">
            <input type="checkbox" data-collect-check="${A(C.url)}"${O?" checked":""} />
            <div class="browser-collect-thumb" data-thumb-idx="${G}">
              ${re?`<img data-relay-art="${A(re)}" alt="" hidden />`:""}
              <span class="browser-collect-thumb-ph">${A(se(C.url).slice(0,2).toUpperCase())}</span>
            </div>
            <div class="browser-collect-meta">
              <span class="browser-collect-title" title="${A(C.title)}">${A(C.title)}</span>
              <span class="browser-collect-sub">${A(oe)}</span>
            </div>
          </label>
        `}).join(""),fe();const _=x?.signal;for(const C of v.querySelectorAll("img[data-relay-art]")){const G=C.getAttribute("data-relay-art");if(!G)continue;const O={id:`browser-link:${yt(G)}`,source:"browser",thumbnail:G};Je(O,{priority:40,signal:_}).then(()=>{if(f||_?.aborted||!C.isConnected)return;const re=Qe(O.thumbnail)?O.thumbnail.trim():"";if(re)return Ze(C,re,{priority:40,signal:_}).then(()=>{if(f||_?.aborted||!C.isConnected)return;C.hidden=!1;const oe=C.parentElement?.querySelector(".browser-collect-thumb-ph");oe&&(oe.hidden=!0)})}).catch(()=>{})}};v.addEventListener("change",x=>{const y=x.target.closest("[data-collect-check]");if(!y)return;const _=y.dataset.collectCheck;y.checked?s.add(_):s.delete(_),y.closest(".browser-collect-item")?.classList.toggle("is-selected",y.checked),fe()}),h.addEventListener("input",()=>{p=h.value,W()}),t.panelBody.querySelector('[data-act="collect-all"]').addEventListener("click",()=>{for(const x of ae())s.add(x.url);W()}),t.panelBody.querySelector('[data-act="collect-none"]').addEventListener("click",()=>{for(const x of ae())s.delete(x.url);W()}),S.addEventListener("click",async()=>{const x=a.filter(O=>s.has(O.url));if(!x.length)return;const y=I.resolve();if(!y.ok){q.textContent=y.error;return}S.disabled=!0;const _=!!t.panelBody.querySelector('[data-role="collect-bookmarks"]')?.checked;let C=0;for(const O of x){if(f)break;const re=O.kind==="audio"?"Music":"Video",oe=ze({title:O.title,url:O.url,artwork:O.artwork||"",category:re});if(oe){if(_e(oe),y.groupId&&Ee(oe.id,y.groupId),_)try{const xe=await $e({title:O.title,url:O.url,artwork:O.artwork||"",category:re});Array.isArray(xe?.bookmarks)&&(F=xe.bookmarks)}catch{}C+=1}}if(f)return;_&&N(),M.render(),y.groupId?(I.refreshOptions(y.groupId),b=y.groupId):b="",S.disabled=!1;const G=y.groupName?` into "${y.groupName}"`:"";q.textContent=`Saved ${C} item${C===1?"":"s"} to Favorites${G}.`}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{j(),B.openFavorites?.(b)}),W()}async function V(e,{custom:a=!1,trigger:n=null}={}){if($===e&&!a){j();return}const s=++J;if(be=n||(e==="collect"?t.collectOpen:e==="more"?t.moreOpen:t.saveOpen),$=e,H=e==="save"&&!!a,await T(),!(f||s!==J||$!==e)){if(t.panelOverlay.hidden=!1,t.panelCard.classList.toggle("is-wide",e==="collect"),e==="more"){ce(),t.panelBody.querySelector("button")?.focus?.();return}if(H){D=null,ie(),t.panelBody.querySelector("input, select, button")?.focus?.();return}t.panelTitle.textContent=e==="collect"?"Scan Page for Links":"Save to Favorites",t.panelBody.innerHTML=`<p class="browser-save-loading">${e==="collect"?"Scanning page links and thumbnails...":"Reading page details..."}</p>`;try{t.panelClose.focus()}catch{}try{e==="collect"?(P=(await K({action:"collect"}))?.collected||null,!f&&s===J&&$==="collect"&&(Q(),t.panelBody.querySelector("input, select, button")?.focus?.())):(D=(await K({action:"inspect"}))?.page||null,!f&&s===J&&$==="save"&&(ie(),t.panelBody.querySelector("input, select, button")?.focus?.()))}catch{!f&&s===J&&$===e&&(e==="collect"?(P=null,Q()):(D=null,ie()))}}}const M=St(t.startScreen,{onNavigate:e=>{le(e)},onReturnToPage:()=>{E().url&&(Le().currentItem&&Ue(),pe=!1,k=!1,R(E()),l(!0))},onOpenAddUrl:e=>{V("save",{custom:!0,trigger:e})},onPinUrl:async e=>{const a=await $e(e);!f&&Array.isArray(a?.bookmarks)&&(F=a.bookmarks,N())},onUnpinBookmark:async e=>{const a=await De(e);f||(F=a,N())},onRestoreDefaults:async()=>{const e=await He();f||(F=e,N())},onOpenLibraryFavorites:e=>{B.openFavorites?.(e||"")},getBookmarks:()=>F,getBrowserState:E});t.back.addEventListener("click",()=>{K({action:"back"}).catch(()=>{})}),t.forward.addEventListener("click",()=>{K({action:"forward"}).catch(()=>{})}),t.reload.addEventListener("click",()=>{const e=E().loading?"stop":"reload";K({action:e}).catch(()=>{})});function ye(){f||(j({restoreFocus:!1}),pe=!0,k=!0,M.render(),R(E()),l(!0))}Oe=ye,t.home.addEventListener("click",ye),t.addressForm.addEventListener("submit",e=>{e.preventDefault(),le(t.addressInput.value)}),t.adblock.addEventListener("click",()=>{const e=E().adblock===!1;K({action:"adblock",enabled:e}).catch(()=>{})}),t.collectOpen.addEventListener("click",()=>{V("collect")}),t.saveOpen.addEventListener("click",()=>{const e=E();V("save",{custom:k||!e.url})}),t.moreOpen.addEventListener("click",()=>{V("more")}),t.panelClose.addEventListener("click",j),t.panelOverlay.addEventListener("click",e=>{e.target===t.panelOverlay&&j()});const ge=async e=>{if(f)return;const a=e.target.closest('[data-act="pin-current"]');if(a){const p=E();if(k||!p.url){V("save",{custom:!0,trigger:a});return}const b=Ge(p.url);if(!b)return;try{const h=await $e({title:p.title||se(b),url:b,artwork:p.artwork||p.favicon||"",category:"Web"});!f&&Array.isArray(h?.bookmarks)&&(F=h.bookmarks,N(),U(`Pinned "${h.bookmark?.title||se(b)}" to top shortcuts bar.`))}catch(h){U(h?.message||"Could not pin page.",!0)}return}const n=e.target.closest("[data-bm-url]");if(n){le(n.dataset.bmUrl);return}const s=e.target.closest("[data-bm-remove]");if(s){const p=s.dataset.bmRemove;De(p).then(b=>{f||(F=b,N())}).catch(()=>{})}};t.bookmarksBar.addEventListener("click",ge);const ke=e=>{f||!$||e.key==="Escape"&&(e.preventDefault(),j())};document.addEventListener("keydown",ke);const Se=()=>l();window.addEventListener("resize",Se);let L=null;typeof ResizeObserver=="function"&&(L=new ResizeObserver(()=>l()),L.observe(t.viewport));let ve=null;typeof MutationObserver=="function"&&document.body&&(ve=new MutationObserver(()=>X()),ve.observe(document.body,{childList:!0,subtree:!0,attributes:!0,attributeFilter:["hidden","class"]}));const de=()=>X();document.addEventListener("toggle",de,!0);const o=mt(e=>R(e)),i=Be("favorites-change",()=>{f||(ne(),k&&M.render())}),c=Be(dt,()=>{f||k&&M.render()}),w=Be("mode-change",e=>{e!=="browser"&&d()});function d(){f||(f=!0,J+=1,Y?.abort(),Y=null,be=null,qe=null,Oe=null,M.destroy(),We(!1),o(),i(),c(),w(),t.bookmarksBar.removeEventListener("click",ge),document.removeEventListener("keydown",ke),window.removeEventListener("resize",Se),document.removeEventListener("toggle",de,!0),L?.disconnect(),ve?.disconnect(),K({action:"bounds",left:0,top:0,width:0,height:0,viewport_w:0,viewport_h:0,visible:!1}).catch(()=>{}))}qe=d,We(!0),X(),wt().then(e=>{f||(F=e,N())}).catch(()=>{}),gt().then(e=>{f||(B?.url?(pe=!1,k=!1,R(e),le(B.url)):e.url&&!pe?(k=!1,R(e),l(!0)):(k=!0,M.render(),R(e),l(!0)))}).catch(()=>{f||(k=!0,M.render(),R(E()),l(!0))})}export{At as renderBrowser};
