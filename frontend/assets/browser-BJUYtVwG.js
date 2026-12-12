import{Ca as Me,Cr as rt,Fr as Ze,Jt as ot,P as _e,Pr as Je,Sa as Pe,W as Le,_ as xe,bi as st,fi as nt,gi as lt,o as Ne,qr as it,zr as Xe}from"./state-DuB3dCaE.js";import{At as Ie,C as ct,Ct as Ue,Dt as dt,Et as et,Mt as ut,Nt as pt,Ot as bt,St as vt,Tt as Ee,bt as ft,it as He,kt as we,ut as ht,wt as Oe,xt as mt}from"./index-BskJWz65.js";import{A as Te,B as pe,F as wt,I as yt,N as De,O as We,S as tt,V as at,_ as E,c as Y,f as Ge,h as gt,j as Ce,k as ze,m as kt,w as je}from"./sources-CeJCeB1o.js";var Ve="worldmedia.browser.dashboard.view",Ke="worldmedia.browser.dashboard.sort",St=["web-youtube","web-soundcloud","web-bandcamp","web-mixcloud","web-twitch","web-somafm","web-radioparadise","web-pluto","web-tubi"];function g(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function ye(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function Be(r){return at(r)}function Ye(r,S,h){try{const I=globalThis.localStorage?.getItem?.(r);return h.includes(I)?I:S}catch{return S}}function Qe(r,S){try{globalThis.localStorage?.setItem?.(r,S)}catch{}}function $t(r,{onNavigate:S,onReturnToPage:h,onOpenAddUrl:I,onPinUrl:k,onUnpinBookmark:$,onRestoreDefaults:H,onOpenLibraryFavorites:X,getBookmarks:Q,getBrowserState:ve}){let m="",z="",ae=Ye(Ke,"order",["order","az","site"]),D=Ye(Ve,"cards",["cards","compact"]),P=!1;const t=new Set;let N=null,U="",ie="",R=!1;r.innerHTML=`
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
  `;const i={returnBar:r.querySelector('[data-role="dash-return"]'),returnText:r.querySelector('[data-role="dash-return-text"]'),pinned:r.querySelector('[data-role="dash-pinned"]'),restoreBtn:r.querySelector('[data-dash-act="restore-defaults"]'),chips:r.querySelector('[data-role="dash-chips"]'),listNew:r.querySelector('[data-dash-act="list-new"]'),listRename:r.querySelector('[data-dash-act="list-rename"]'),listDelete:r.querySelector('[data-dash-act="list-delete"]'),listForm:r.querySelector('[data-role="dash-list-form"]'),listInput:r.querySelector('[data-role="dash-list-input"]'),listSubmit:r.querySelector('[data-role="dash-list-submit"]'),search:r.querySelector('[data-role="dash-search"]'),sort:r.querySelector('[data-role="dash-sort"]'),viewCards:r.querySelector('[data-dash-view="cards"]'),viewCompact:r.querySelector('[data-dash-view="compact"]'),selectBtn:r.querySelector('[data-dash-act="toggle-select"]'),bulkBar:r.querySelector('[data-role="dash-bulk"]'),bulkCount:r.querySelector('[data-role="dash-bulk-count"]'),bulkGroup:r.querySelector('[data-role="dash-bulk-group"]'),feedback:r.querySelector('[data-role="dash-feedback"]'),items:r.querySelector('[data-role="dash-items"]'),favsSub:r.querySelector('[data-role="dash-favs-sub"]')};i.sort.value=ae;function O(o){ie=String(o||"").trim(),i.feedback.textContent=ie,i.feedback.hidden=!ie}function ee(){const o=xe(),{names:d}=nt();return ot(o.favorites,{...o.settings,favoritesSort:"manual"}).filter(p=>p?.id&&tt(p)&&pe(p)).map(p=>lt(p,d))}function j(o,d){let p=o;m===":none"?p=p.filter(v=>d.groupsOf(v.id).length===0):m&&d.has(m)&&(p=p.filter(v=>d.inGroup(v.id,m)));const w=z.trim().toLowerCase();return w&&(p=p.filter(v=>{const l=d.namesOf(v.id).join(" ");return`${v.title} ${v.originalTitle||""} ${pe(v)} ${l}`.toLowerCase().includes(w)})),ae==="az"?p=[...p].sort((v,l)=>String(v.title||"").localeCompare(String(l.title||""),void 0,{sensitivity:"base",numeric:!0})):ae==="site"&&(p=[...p].sort((v,l)=>{const e=ye(pe(v)).localeCompare(ye(pe(l)),void 0,{sensitivity:"base"});return e!==0?e:String(v.title||"").localeCompare(String(l.title||""),void 0,{sensitivity:"base",numeric:!0})})),p}function ce(){const o=ve(),d=!!o?.url;if(i.returnBar.hidden=!d,!d)return;const p=o.media_title||o.title||ye(o.url),w=o.playing_audio?"Playing in background: ":"Open page: ";i.returnText.textContent=`${w}${p}`,i.returnBar.classList.toggle("is-playing",!!o.playing_audio)}let re=null,de="",ue=null;const Z=new Map;function V(o,d,p,w=""){const v=document.createElement("img");v.alt="",v.decoding="async",v.referrerPolicy="no-referrer",o.appendChild(v),Ze(v,d,{priority:40,signal:p}).then(()=>{!R&&!p?.aborted&&v.isConnected&&o.classList.add("has-img")}).catch(()=>{w&&Z.get(w)===d&&Z.delete(w),v.remove()})}function M(o,{id:d,url:p,rawArt:w,item:v=null},l){if(!o?.isConnected||l?.aborted)return;const e=v?rt(v):"";if(e&&it(e)){V(o,e,l);return}const a=`${d||""}\0${p||""}\0${w||""}`,s=Z.get(a);if(s){V(o,s,l,a);return}const n={id:d||`browser-dash:${p||w}`,source:"browser",stream_url:p||"",source_url:p||"",thumbnail:w||""};Xe(n,{priority:40,signal:l}).then(()=>{if(R||l?.aborted||!o?.isConnected)return;const b=Je(n.thumbnail)?n.thumbnail.trim():"";b&&(Z.size>=400&&Z.delete(Z.keys().next().value),Z.set(a,b),V(o,b,l,a))}).catch(()=>{})}function ke(){const o=Q()||[],d=new Set(o.map(l=>l.id)),p=St.some(l=>!d.has(l));i.restoreBtn.hidden=!p;const w=o.map(l=>`${l.id}	${l.title}	${l.url}	${l.artwork||""}	${l.category||""}`).join(`
`);if(w===de&&i.pinned.children.length>0)return;if(de=w,re?.abort(),re=null,!o.length){i.pinned.innerHTML='<p class="browser-dash-empty-inline">No pinned shortcuts yet. Click <strong>Restore starter sites</strong> or pin any favorite below.</p>';return}i.pinned.innerHTML=o.map(l=>`
      <div class="browser-pinned-tile" data-bm-id="${g(l.id)}">
        <button class="browser-pinned-open" type="button" data-bm-url="${g(l.url)}" title="${g(l.url)}">
          <span class="browser-pinned-badge" style="--ph-hue:${Me(l.title||l.url)}"><span class="browser-pinned-initials">${g(Pe(l.title||ye(l.url)))}</span></span>
          <span class="browser-pinned-meta">
            <span class="browser-pinned-title">${g(l.title)}</span>
            <span class="browser-pinned-host">${g(l.category||ye(l.url))}</span>
          </span>
        </button>
        <button class="browser-pinned-unpin" type="button" data-bm-remove="${g(l.id)}" aria-label="Unpin ${g(l.title)}" title="Unpin from top bar">×</button>
      </div>
    `).join("");const v=new AbortController;re=v;for(let l=0;l<o.length;l+=1){const e=o[l],a=i.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape?CSS.escape(e.id):e.id}"] .browser-pinned-badge`);!a||!e.url||M(a,{id:`browser-pin:${e.id}`,url:e.url,rawArt:Te(e.artwork)},v.signal)}}function fe(o,d){const{counts:p,none:w}=bt(o);m&&m!==":none"&&!d.has(m)&&(m=""),m===":none"&&(d.groups.length===0||w===0)&&(m="");const v=a=>a>0?` <span class="category-chip-count">${a}</span>`:"",l=[`<button class="chip category-chip${m===""?" is-active":""}" type="button" data-dash-cat="" aria-pressed="${m===""}">All Web${v(o.length)}</button>`,...d.groups.map(a=>{const s=p.get(a.id)||0,n=m===a.id;return`<button class="chip category-chip${n?" is-active":""}${s===0?" is-empty":""}" type="button" data-dash-cat="${g(a.id)}" aria-pressed="${n}" title="${g(a.name)}">${g(a.name)}${v(s)}</button>`})];if(d.groups.length>0&&(w>0||m===":none")){const a=m===Ue;l.push(`<button class="chip category-chip${a?" is-active":""}${w===0?" is-empty":""}" type="button" data-dash-cat="${Ue}" aria-pressed="${a}">Uncategorized${v(w)}</button>`)}i.chips.innerHTML=l.join("");const e=!!(m&&m!==":none"&&d.has(m));i.listRename.hidden=!e,i.listDelete.hidden=!e,i.listNew.disabled=d.groups.length>=50||d.locked}function Se(o,d){const p=new Set(o.map(v=>v.id));for(const v of[...t])p.has(v)||t.delete(v);if(i.selectBtn.setAttribute("aria-pressed",P?"true":"false"),i.selectBtn.classList.toggle("is-on",P),i.bulkBar.hidden=!P,!P)return;i.bulkCount.textContent=`${t.size} selected`;const w=i.bulkGroup.value;d.groups.length===0?i.bulkGroup.innerHTML='<option value="">(Create a category first)</option>':(i.bulkGroup.innerHTML=d.groups.map(v=>`<option value="${g(v.id)}">${g(v.name)}</option>`).join(""),d.groups.some(v=>v.id===w)&&(i.bulkGroup.value=w))}function $e(o,d){N?.abort(),N=null,ue?.disconnect(),ue=null;const p=Q()||[],w=new Map(p.map(e=>[Be(e.url),e]));if(i.viewCards.setAttribute("aria-pressed",D==="cards"?"true":"false"),i.viewCompact.setAttribute("aria-pressed",D==="compact"?"true":"false"),i.viewCards.classList.toggle("is-on",D==="cards"),i.viewCompact.classList.toggle("is-on",D==="compact"),i.items.className=`browser-dash-items ${D==="compact"?"is-compact":"is-cards"}`,o.length===0){const[e,a]=z.trim()?["No saved web pages match your search","Try a different word or domain, or choose another category."]:m?["No saved web pages in this category yet","Use the Categories button on any favorite or Scan page while browsing."]:["No saved web favorites yet","Open a site above and click Favorite (or Scan page on a playlist/channel) to build your dashboard."];i.items.innerHTML=`<div class="browser-dash-empty"><strong class="browser-dash-empty-title">${g(e)}</strong><span class="browser-dash-empty-text">${g(a)}</span></div>`;return}const v=document.createDocumentFragment(),l=[];for(const e of o){const a=pe(e),s=ye(a),n=d.namesOf(e.id),b=w.get(Be(a)),u=t.has(e.id),c=Te(e._extra?.artworkUrl||e.thumbnail),f=document.createElement("article");f.className=`browser-fav-card${u?" is-selected":""}`,f.dataset.favId=e.id;const C=n.length?n.map(L=>`<span class="browser-fav-tag">${g(L)}</span>`).join(""):'<span class="browser-fav-tag is-none">Uncategorized</span>';f.innerHTML=`
        ${P?`<label class="browser-fav-check"><input type="checkbox" data-fav-select="${g(e.id)}"${u?" checked":""} aria-label="Select ${g(e.title)}" /></label>`:""}
        <button class="browser-fav-open" type="button" data-fav-open="${g(a)}" title="${g(a)}">
          <span class="browser-fav-thumb" style="--ph-hue:${Me(e.title||s)}">
            <span class="browser-fav-initials">${g(Pe(e.title||s))}</span>
          </span>
          <span class="browser-fav-body">
            <span class="browser-fav-title">${g(e.title||s)}</span>
            <span class="browser-fav-host">${g(s)}</span>
            <span class="browser-fav-tags">${C}</span>
          </span>
        </button>
        <div class="browser-fav-actions">
          <button class="browser-fav-act" type="button" data-fav-lists="${g(e.id)}" aria-haspopup="menu" aria-expanded="false" title="${n.length?g(`Categories: ${n.join(", ")}`):"Add to Favorites categories"}">Categories</button>
          <button class="browser-fav-act${b?" is-pinned":""}" type="button" data-fav-pin="${g(e.id)}" aria-pressed="${!!b}" title="${b?"Unpin from top shortcuts bar":"Pin to top shortcuts bar"}">${b?"Pinned":"Pin"}</button>
          <button class="browser-fav-act" type="button" data-fav-rename="${g(e.id)}" title="Rename">Rename</button>
          <button class="browser-fav-act is-remove" type="button" data-fav-remove="${g(e.id)}" aria-label="Remove ${g(e.title)} from Favorites" title="Remove from Favorites">×</button>
        </div>
      `,(c||a)&&l.push({card:f,thumbEl:f.querySelector(".browser-fav-thumb"),id:e.id,url:a,rawArt:c,item:e}),v.appendChild(f)}if(i.items.replaceChildren(v),l.length>0){const e=new AbortController;N=e;const a=Math.min(l.length,24);for(let s=0;s<a;s+=1)M(l[s].thumbEl,l[s],e.signal);if(l.length>a)if(typeof IntersectionObserver=="function"){const s=new IntersectionObserver(n=>{for(const b of n){if(!b.isIntersecting)continue;s.unobserve(b.target);const u=b.target.__dashArtSpec;delete b.target.__dashArtSpec,u&&!e.signal.aborted&&M(u.thumbEl,u,e.signal)}},{rootMargin:"800px 0px"});ue=s;for(let n=a;n<l.length;n+=1)l[n].card.__dashArtSpec=l[n],s.observe(l[n].card)}else for(let s=a;s<l.length;s+=1)M(l[s].thumbEl,l[s],e.signal)}}function x(){if(R)return;ce(),ke();const o=we(),d=ee(),p=j(d,o);i.favsSub.textContent=d.length?`${d.length} saved web page${d.length===1?"":"s"} across ${o.groups.length} ${o.groups.length===1?"category":"categories"} · shared with Library and Tuner.`:"Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.",fe(d,o),Se(p,o),$e(p,o)}function he(o){const d=we();U=o,i.listForm.hidden=!1,i.listSubmit.textContent=o==="rename"?"Save":"Add",i.listInput.value=o==="rename"?d.nameOf(m):"",i.listInput.focus(),i.listInput.select()}function K(){U="",i.listForm.hidden=!0,i.listInput.value=""}return i.listForm.addEventListener("submit",o=>{if(o.preventDefault(),U==="rename"){const p=pt(m,i.listInput.value);if(!p.ok){O(p.error);return}K(),O("List renamed."),x();return}const d=et(i.listInput.value);if(!d.ok){O(d.error);return}m=d.group.id,K(),O(`Created list "${d.group.name}".`),x()}),i.search.addEventListener("input",()=>{z=i.search.value,x()}),i.sort.addEventListener("change",()=>{ae=i.sort.value,Qe(Ke,ae),x()}),r.addEventListener("click",async o=>{const d=o.target.closest("[data-dash-view]");if(d){D=d.dataset.dashView==="compact"?"compact":"cards",Qe(Ve,D),x();return}const p=o.target.closest("[data-dash-cat]");if(p){m=p.dataset.dashCat||"",K(),O(""),x();return}const w=o.target.closest("[data-bm-url]");if(w){S?.(w.dataset.bmUrl);return}const v=o.target.closest("[data-bm-remove]");if(v){await $?.(v.dataset.bmRemove),x();return}const l=o.target.closest("[data-fav-open]");if(l){if(P){const c=l.closest("[data-fav-id]")?.dataset.favId;c&&(t.has(c)?t.delete(c):t.add(c),x());return}S?.(l.dataset.favOpen);return}const e=o.target.closest("[data-fav-lists]");if(e){o.stopPropagation();const c=e.dataset.favLists,f=ee().find(C=>C.id===c);f&&mt(e,null,f);return}const a=o.target.closest("[data-fav-pin]");if(a){o.stopPropagation();const c=a.dataset.favPin,f=ee().find(A=>A.id===c);if(!f)return;const C=pe(f),L=(Q()||[]).find(A=>Be(A.url)===Be(C));L?(await $?.(L.id),O(`Unpinned "${f.title}" from the top bar.`)):(await k?.({title:f.title,url:C,artwork:f._extra?.artworkUrl||f.thumbnail||"",category:"Web"}),O(`Pinned "${f.title}" to the top bar.`)),x();return}const s=o.target.closest("[data-fav-rename]");if(s){o.stopPropagation();const c=s.dataset.favRename,f=ee().find(A=>A.id===c);if(!f||typeof globalThis.prompt!="function")return;const C=globalThis.prompt("Rename favorite:",f.title||"");if(C==null)return;const L=ct(f.id,C);L.ok?O("Favorite renamed."):O(L.error||"Could not rename favorite."),x();return}const n=o.target.closest("[data-fav-remove]");if(n){o.stopPropagation();const c=n.dataset.favRemove;_e(c),t.delete(c),O("Removed from Favorites."),x();return}const b=o.target.closest("[data-dash-act]");if(!b)return;const u=b.dataset.dashAct;if(u==="return-page"){h?.();return}if(u==="add-url"){I?.(b);return}if(u==="restore-defaults"){await H?.(),O("Starter shortcuts restored."),x();return}if(u==="open-library-favs"){X?.(m);return}if(u==="list-new"){he("create");return}if(u==="list-rename"){he("rename");return}if(u==="list-cancel"){K();return}if(u==="list-delete"){const c=we().nameOf(m);if(!c||typeof globalThis.confirm=="function"&&!globalThis.confirm(`Delete the category "${c}"? Its saved web pages will stay in All Web Favorites.`))return;const f=dt(m);f.ok?(m="",O(`Deleted category "${c}". Its favorites were kept.`)):O(f.error),x();return}if(u==="toggle-select"){P=!P,P||t.clear(),O(""),x();return}if(u==="bulk-all"){const c=we();for(const f of j(ee(),c))t.add(f.id);x();return}if(u==="bulk-clear"){t.clear(),x();return}if(u==="bulk-add"){const c=i.bulkGroup.value;if(!c||t.size===0)return;let f=0;for(const L of t){const A=Oe(L,c);A.ok&&A.changed!==!1&&(f+=1)}const C=we().nameOf(c);O(f?`Added ${f} item${f===1?"":"s"} to "${C}".`:`Selected items are already in "${C}".`),x();return}if(u==="bulk-remove-group"){const c=i.bulkGroup.value;if(!c||t.size===0)return;let f=0;for(const L of t){const A=ut(L,c);A.ok&&A.changed!==!1&&(f+=1)}const C=we().nameOf(c);O(`Removed ${f} item${f===1?"":"s"} from "${C}".`),x();return}if(u==="bulk-delete"){if(t.size===0)return;const c=t.size;if(typeof globalThis.confirm=="function"&&!globalThis.confirm(`Remove ${c} selected web favorite${c===1?"":"s"} from Favorites?`))return;for(const f of[...t])_e(f);t.clear(),O(`Removed ${c} favorite${c===1?"":"s"}.`),x()}}),r.addEventListener("change",o=>{const d=o.target.closest("[data-fav-select]");if(!d)return;const p=d.dataset.favSelect;d.checked?t.add(p):t.delete(p),x();for(const w of r.querySelectorAll("[data-fav-select]"))if(w.dataset.favSelect===p){w.focus({preventScroll:!0});break}}),{render:x,refreshReturnBar:ce,destroy(){R=!0,ft({restoreFocus:!1}),N?.abort(),N=null,ue?.disconnect(),ue=null,re?.abort(),re=null}}}var Ae=null,Re=null,be=!0,ge="__new__";Le(ht,()=>{be=!0,Re?.()});function F(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function le(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function J(r){return at(r)}function Ct(r){if(!r)return!1;if(r.querySelector(".modal-backdrop, .category-menu"))return!0;const S=r.getElementById?.("app");if(S?.classList?.contains("has-video")&&!S.classList.contains("is-mpv")||r.querySelector(".drop-hint:not([hidden]), .persistence-notice:not([hidden]), .favorite-undo-toast:not([hidden])"))return!0;try{if(r.querySelector("[popover]:popover-open"))return!0}catch{}return!1}function Fe(r=""){const S=Ie();return[`<option value=""${r===""?" selected":""}>All Favorites (uncategorized)</option>`,...S.map(h=>`<option value="${F(h.id)}"${r===h.id?" selected":""}>${F(h.name)}</option>`),`<option value="${ge}"${r===ge?" selected":""}>+ New category...</option>`].join("")}function Bt(r,S){if(!r)return{ok:!0,groupId:"",groupName:""};if(r!==ge){const $=Ie().find(H=>H.id===r);return $?{ok:!0,groupId:$.id,groupName:$.name}:{ok:!0,groupId:"",groupName:""}}const h=Ee(S||"").slice(0,40);if(!h)return{ok:!1,error:"Enter a name for the new category."};const I=Ie().find($=>$.name.toLowerCase()===h.toLowerCase());if(I)return{ok:!0,groupId:I.id,groupName:I.name};const k=et(h);return!k?.ok||!k.group?.id?{ok:!1,error:k?.error||"Could not create category."}:{ok:!0,groupId:k.group.id,groupName:k.group.name}}function Lt(r){const S=J(r);return S?xe().favorites.some(h=>tt(h)&&J(pe(h))===S):!1}function Ft(r,S={}){Ae?.();let h=!1,I=[],k=!S?.url&&(be||!E().url),$="",H=!1,X=0,Q=null,ve=null,m=!1,z="",ae="",D=null,P=null;r.innerHTML=`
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
  `;const t={back:r.querySelector('[data-act="back"]'),forward:r.querySelector('[data-act="forward"]'),reload:r.querySelector('[data-act="reload"]'),home:r.querySelector('[data-act="home"]'),addressForm:r.querySelector('[data-role="address-form"]'),addressInput:r.querySelector('[data-role="address-input"]'),adblock:r.querySelector('[data-act="adblock"]'),shieldLabel:r.querySelector('[data-role="shield-label"]'),collectOpen:r.querySelector('[data-act="collect-open"]'),saveOpen:r.querySelector('[data-act="save-open"]'),favBtnLabel:r.querySelector('[data-role="fav-btn-label"]'),moreOpen:r.querySelector('[data-act="more-open"]'),bookmarksBar:r.querySelector('[data-role="bookmarks-bar"]'),statusLine:r.querySelector('[data-role="status-line"]'),viewport:r.querySelector('[data-role="viewport"]'),startScreen:r.querySelector('[data-role="start-screen"]'),previewLayer:r.querySelector('[data-role="preview-layer"]'),previewImg:r.querySelector('[data-role="preview-img"]'),previewCaption:r.querySelector('[data-role="preview-caption"]'),panelOverlay:r.querySelector('[data-role="panel-overlay"]'),panelCard:r.querySelector('[data-role="panel-card"]'),panelTitle:r.querySelector('[data-role="panel-title"]'),panelBody:r.querySelector('[data-role="panel-body"]'),panelClose:r.querySelector('[data-act="panel-close"]')};function N(e,a=!1){const s=String(e||"").trim();t.statusLine.textContent=s,t.statusLine.classList.toggle("is-error",!!(a&&s)),t.statusLine.hidden=!s,i()}function U(){const e=I.map(s=>`
      <span class="browser-bm-chip" data-bm-id="${F(s.id)}">
        <button class="browser-bm-open" type="button" data-bm-url="${F(s.url)}" title="${F(s.url)}">${F(s.title)}</button>
        <button class="browser-bm-del" type="button" data-bm-remove="${F(s.id)}" aria-label="Unpin ${F(s.title)}" title="Unpin shortcut">×</button>
      </span>
    `).join(""),a=k||!E().url?"Add a shortcut to the top bar":"Pin the current page to the top shortcuts bar";t.bookmarksBar.innerHTML=`${e}<button class="browser-bm-add" type="button" data-act="pin-current" title="${F(a)}" aria-label="${F(a)}">+ Pin</button>`,M.render()}function ie(e=E()){const a=!k&&!!e?.url&&Lt(e.url);t.favBtnLabel.textContent=a?"★ Favorited":"☆ Favorite",t.saveOpen.classList.toggle("is-fav",a),t.saveOpen.setAttribute("aria-pressed",a?"true":"false"),t.collectOpen.disabled=k||!e?.url,t.home.classList.toggle("is-active",k),t.home.setAttribute("aria-pressed",k?"true":"false")}function R(e){if(h||!e)return;t.back.disabled=!e.can_go_back,t.forward.disabled=!e.can_go_forward,t.reload.title=e.loading?"Stop loading":"Reload",t.reload.setAttribute("aria-label",e.loading?"Stop loading":"Reload"),document.activeElement!==t.addressInput&&(t.addressInput.value=k?"":e.url||"");const a=e.adblock!==!1;t.adblock.classList.toggle("is-on",a),t.adblock.setAttribute("aria-pressed",a?"true":"false");const s=Number(e.blocked_count)||0;t.shieldLabel.textContent=a&&s>0?`Shield (${s})`:"Shield",ie(e),e.error?N(e.error,!0):e.available?t.statusLine.textContent&&!t.statusLine.classList.contains("is-error")&&N(""):N("Embedded Browser runs inside the Windows desktop app window.",!1);const n=k||!e.url&&!$;t.startScreen.hidden=!n,n&&M.refreshReturnBar();const b=!n&&(m||!!$);t.previewLayer.hidden=!b,b&&z&&t.previewImg.getAttribute("src")!==z?(t.previewImg.src=z,t.previewImg.hidden=!1):z||(t.previewImg.hidden=!0),t.previewCaption.textContent=e.playing_audio?"Browser audio keeps playing behind this dialog":"Browser paused behind overlay"}function i(e=!1){if(h)return;const a=E(),s=!!a.available&&!k&&!!a.url&&!m&&!$,n=t.viewport.getBoundingClientRect(),b=Math.max(1,Math.round(window.innerWidth||document.documentElement.clientWidth||1)),u=Math.max(1,Math.round(window.innerHeight||document.documentElement.clientHeight||1)),c={action:"bounds",left:Math.max(0,Math.round(n.left)),top:Math.max(0,Math.round(n.top)),width:Math.max(0,Math.round(n.width)),height:Math.max(0,Math.round(n.height)),viewport_w:b,viewport_h:u,visible:s&&n.width>40&&n.height>40},f=`${c.left},${c.top},${c.width},${c.height},${c.viewport_w},${c.viewport_h},${c.visible}`;!e&&f===ae||(ae=f,Y(c).catch(()=>{}))}async function O(){const e=E();if(e.available&&e.ready&&e.url&&!k)try{const a=await Y({action:"capture_preview"});!h&&(m||$)&&a?.preview&&(z=a.preview)}catch{}R(E()),i(!0)}function ee(){if(h)return;const e=Ct(document);e!==m&&(m=e,m?O():($||(z="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),R(E()),i(!0)))}function j({restoreFocus:e=!0}={}){if(!$)return;X+=1,Q?.abort(),Q=null,$="",H=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide"),m||(z="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),R(E()),i(!0);const a=ve;if(ve=null,e&&a?.isConnected)try{a.focus()}catch{}}async function ce(e){const a=String(e||"").trim();if(a){N(""),xe().currentItem&&He(),be=!1,k=!1,$="",H=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide");try{R(await Y({action:"navigate",url:a})||E()),i(!0)}catch(s){N(s?.message||"Could not open that web address.",!0)}}}function re(e,a=""){const s=e.querySelector('[data-role="fav-group-select"]'),n=e.querySelector('[data-role="fav-group-new"]'),b=()=>{if(!s||!n)return;const u=s.value===ge;n.hidden=!u,u&&!n.value&&a&&(n.value=Ee(a).slice(0,40)),u&&n.focus()};return s?.addEventListener("change",b),b(),{resolve:()=>Bt(s?.value||"",n?.value||""),refreshOptions:(u="")=>{s&&(s.innerHTML=Fe(u),n&&(n.value="",n.hidden=!0))}}}function de(){const e=E(),a=H?{url:"",title:"",artwork:"",streams:[]}:D||{url:e.url,title:e.title,artwork:e.artwork||e.favicon,streams:[]},s=Array.isArray(a.streams)?a.streams:[],n="";t.panelTitle.textContent=H?"Add Web URL to Favorites":"Save to Favorites",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
      <form class="browser-save-form" data-role="save-form">
        <label class="browser-field">
          <span>Name</span>
          <input type="text" data-role="save-title" value="${F(a.title||le(a.url))}" placeholder="Site or channel name" maxlength="160" required />
        </label>
        <label class="browser-field">
          <span>Address</span>
          <input type="text" data-role="save-url" value="${F(a.url)}" placeholder="https://example.com/" maxlength="2048" required />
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
            <select data-role="fav-group-select">${Fe("")}</select>
          </label>
        </div>
        <input class="browser-inline-input" type="text" data-role="fav-group-new" placeholder="New category name (e.g. Rap, News, Study)..." maxlength="40" hidden />
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-favorite" checked />
          <span>Save to Web Favorites (also available in Library &amp; Tuner)</span>
        </label>
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-bookmark"${n} />
          <span>Pin to top shortcuts bar</span>
        </label>
        <div class="browser-save-actions">
          <button class="btn btn-primary" type="submit">Save</button>
          <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
        </div>
      </form>
      ${s.length?`
        <div class="browser-detected-streams">
          <h4>Direct stream found on this page</h4>
          <p class="browser-detected-hint">Direct streams play in the native player with full EQ, Recorder, and Tuner support.</p>
          <div class="browser-stream-list">
            ${s.map((C,L)=>`
              <div class="browser-stream-row">
                <span class="browser-stream-url" title="${F(C.url)}">${F(C.url)}</span>
                <button class="btn" type="button" data-act="save-stream" data-stream-index="${L}">Add to My Playlists</button>
              </div>
            `).join("")}
          </div>
        </div>
      `:""}
      <div class="browser-save-feedback" data-role="save-feedback" role="status" aria-live="polite"></div>
    `;const b=t.panelBody.querySelector('[data-role="save-form"]'),u=t.panelBody.querySelector('[data-role="save-feedback"]'),c=re(t.panelBody,le(a.url));let f="";b.addEventListener("submit",async C=>{C.preventDefault();const L=b.querySelector('[data-role="save-title"]').value.trim(),A=b.querySelector('[data-role="save-url"]').value.trim(),te=b.querySelector('[data-role="save-category"]').value,oe=b.querySelector('[data-role="save-favorite"]').checked,me=b.querySelector('[data-role="save-bookmark"]').checked;if(!oe&&!me){u.textContent="Select at least one destination (Favorites or top shortcuts bar).";return}if(!A){u.textContent="Enter a web address first.";return}const W=Ge(A);if(!W){u.textContent="Enter a public http:// or https:// web address.";return}try{let q="";if(oe){if(!L){u.textContent="Enter a name first.";return}const y=c.resolve();if(!y.ok){u.textContent=y.error;return}const _=!!a.url&&J(W)===J(a.url),B=!!e.url&&J(W)===J(e.url),G=_?a.artwork||(B?e.artwork:"")||"":B&&e.artwork||"",T=je({title:L,url:W,artwork:G,category:te});if(!T){u.textContent="Enter a public http:// or https:// web address.";return}Ne(T),y.groupId?(Oe(T.id,y.groupId),c.refreshOptions(y.groupId),f=y.groupId,q=` in "${y.groupName}"`):f=""}if(me){const y=!!a.url&&J(W)===J(a.url),_=!!e.url&&J(W)===J(e.url),B=y?a.artwork||(_?e.artwork:"")||"":_&&e.artwork||"",G=await Ce({title:L,url:W,artwork:B,category:te});Array.isArray(G?.bookmarks)&&(I=G.bookmarks,U())}ie(),M.render(),u.textContent=oe&&me?`Saved to Favorites${q} and pinned to top bar.`:oe?`Saved to Favorites${q}.`:"Pinned to top shortcuts bar."}catch(q){u.textContent=q?.message||"Could not save."}}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{j(),S.openFavorites?.(f)});for(const C of t.panelBody.querySelectorAll('[data-act="save-stream"]'))C.addEventListener("click",async()=>{const L=Number(C.dataset.streamIndex),A=s[L];if(A){C.disabled=!0;try{const te=A.kind==="audio"?"radio":"tv";await st({url:A.url,name:a.title||le(A.url),kind:"stream",defaultType:te}),u.textContent="Direct stream added to Library > My Playlists."}catch(te){u.textContent=te?.message||"Could not add stream."}finally{C.disabled=!1}}})}function ue(){t.panelTitle.textContent="Browser Options",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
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
    `;const e=t.panelBody.querySelector('[data-role="more-feedback"]');t.panelBody.querySelector('[data-more-act="add-custom"]')?.addEventListener("click",()=>{H=!0,$="save",de(),t.panelBody.querySelector("input, select, button")?.focus?.()}),t.panelBody.querySelector('[data-more-act="restore-defaults"]')?.addEventListener("click",async()=>{try{I=await ze(),U(),e.textContent="Starter shortcuts restored."}catch(a){e.textContent=a?.message||"Could not restore starter shortcuts."}}),t.panelBody.querySelector('[data-more-act="open-library"]')?.addEventListener("click",()=>{j(),S.openFavorites?.("")}),t.panelBody.querySelector('[data-act="clear-cookies"]')?.addEventListener("click",async()=>{if(!(typeof globalThis.confirm=="function"&&!globalThis.confirm("Clear all browser cookies and sign out of websites in the Browser tab?")))try{await Y({action:"clear_cookies"}),e.textContent="Browser cookies and logins cleared."}catch(a){e.textContent=a?.message||"Could not clear cookies."}})}function Z(){const e=P||{page:{},items:[]},a=Array.isArray(e.items)?e.items:[],s=e.page?.title||E().title||le(e.page?.url||E().url);if(t.panelTitle.textContent="Scan Page for Links",t.panelCard.classList.add("is-wide"),!a.length){t.panelBody.innerHTML=`
        <p class="browser-save-loading">No video, playlist, or channel links were detected on this page yet. Scroll the page so thumbnails load, or use <strong>☆ Favorite</strong> to save the current page.</p>
        <div class="browser-save-actions">
          <button class="btn" type="button" data-act="collect-retry">Scan again</button>
          <button class="btn btn-primary" type="button" data-act="switch-to-save">Save current page</button>
        </div>
      `,t.panelBody.querySelector('[data-act="collect-retry"]')?.addEventListener("click",()=>{$="",V("collect")}),t.panelBody.querySelector('[data-act="switch-to-save"]')?.addEventListener("click",()=>{$="",V("save")});return}const n=new Set(a.slice(0,12).map(q=>q.url));let b="",u="";t.panelBody.innerHTML=`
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
            <select data-role="fav-group-select">${Fe(ge)}</select>
          </label>
          <label class="browser-field">
            <span>New category name</span>
            <input class="browser-inline-input" type="text" data-role="fav-group-new" value="${F(Ee(s).slice(0,40))}" placeholder="Category name..." maxlength="40" />
          </label>
        </div>
        <div class="browser-collect-footer">
          <label class="browser-check-row">
            <input type="checkbox" data-role="collect-bookmarks" />
            <span>Also pin selected to top shortcuts bar</span>
          </label>
          <div class="browser-collect-btns">
            <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
            <button class="btn btn-primary" type="button" data-act="collect-save">Save selected (${n.size})</button>
          </div>
        </div>
        <div class="browser-save-feedback" data-role="collect-feedback" role="status" aria-live="polite"></div>
      </div>
    `;const c=t.panelBody.querySelector('[data-role="collect-filter"]'),f=t.panelBody.querySelector('[data-role="collect-grid"]'),C=t.panelBody.querySelector('[data-role="collect-count"]'),L=t.panelBody.querySelector('[data-act="collect-save"]'),A=t.panelBody.querySelector('[data-role="collect-feedback"]'),te=re(t.panelBody,s),oe=()=>{const q=b.trim().toLowerCase();return q?a.filter(y=>String(y.title||"").toLowerCase().includes(q)||y.channel&&String(y.channel).toLowerCase().includes(q)||String(y.url||"").toLowerCase().includes(q)):a},me=()=>{C.textContent=`${n.size} selected`,L.textContent=`Save selected (${n.size})`,L.disabled=n.size===0},W=()=>{Q?.abort();const q=typeof AbortController=="function"?new AbortController:null;Q=q;const y=oe();f.innerHTML=y.map((B,G)=>{const T=n.has(B.url),se=Te(B.artwork),ne=[B.channel,B.duration].filter(Boolean).join(" · ")||le(B.url);return`
          <label class="browser-collect-item${T?" is-selected":""}" data-item-url="${F(B.url)}">
            <input type="checkbox" data-collect-check="${F(B.url)}"${T?" checked":""} />
            <div class="browser-collect-thumb" data-thumb-idx="${G}">
              ${se?`<img data-relay-art="${F(se)}" alt="" hidden />`:""}
              <span class="browser-collect-thumb-ph">${F(le(B.url).slice(0,2).toUpperCase())}</span>
            </div>
            <div class="browser-collect-meta">
              <span class="browser-collect-title" title="${F(B.title)}">${F(B.title)}</span>
              <span class="browser-collect-sub">${F(ne)}</span>
            </div>
          </label>
        `}).join(""),me();const _=q?.signal;for(const B of f.querySelectorAll("img[data-relay-art]")){const G=B.getAttribute("data-relay-art");if(!G)continue;const T={id:`browser-link:${wt(G)}`,source:"browser",thumbnail:G};Xe(T,{priority:40,signal:_}).then(()=>{if(h||_?.aborted||!B.isConnected)return;const se=Je(T.thumbnail)?T.thumbnail.trim():"";if(se)return Ze(B,se,{priority:40,signal:_}).then(()=>{if(h||_?.aborted||!B.isConnected)return;B.hidden=!1;const ne=B.parentElement?.querySelector(".browser-collect-thumb-ph");ne&&(ne.hidden=!0)})}).catch(()=>{})}};f.addEventListener("change",q=>{const y=q.target.closest("[data-collect-check]");if(!y)return;const _=y.dataset.collectCheck;y.checked?n.add(_):n.delete(_),y.closest(".browser-collect-item")?.classList.toggle("is-selected",y.checked),me()}),c.addEventListener("input",()=>{b=c.value,W()}),t.panelBody.querySelector('[data-act="collect-all"]').addEventListener("click",()=>{for(const q of oe())n.add(q.url);W()}),t.panelBody.querySelector('[data-act="collect-none"]').addEventListener("click",()=>{for(const q of oe())n.delete(q.url);W()}),L.addEventListener("click",async()=>{const q=a.filter(T=>n.has(T.url));if(!q.length)return;const y=te.resolve();if(!y.ok){A.textContent=y.error;return}L.disabled=!0;const _=!!t.panelBody.querySelector('[data-role="collect-bookmarks"]')?.checked;let B=0;for(const T of q){if(h)break;const se=T.kind==="audio"?"Music":"Video",ne=je({title:T.title,url:T.url,artwork:T.artwork||"",category:se});if(ne){if(Ne(ne),y.groupId&&Oe(ne.id,y.groupId),_)try{const qe=await Ce({title:T.title,url:T.url,artwork:T.artwork||"",category:se});Array.isArray(qe?.bookmarks)&&(I=qe.bookmarks)}catch{}B+=1}}if(h)return;_&&U(),M.render(),y.groupId?(te.refreshOptions(y.groupId),u=y.groupId):u="",L.disabled=!1;const G=y.groupName?` into "${y.groupName}"`:"";A.textContent=`Saved ${B} item${B===1?"":"s"} to Favorites${G}.`}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{j(),S.openFavorites?.(u)}),W()}async function V(e,{custom:a=!1,trigger:s=null}={}){if($===e&&!a){j();return}const n=++X;if(ve=s||(e==="collect"?t.collectOpen:e==="more"?t.moreOpen:t.saveOpen),$=e,H=e==="save"&&!!a,await O(),!(h||n!==X||$!==e)){if(t.panelOverlay.hidden=!1,t.panelCard.classList.toggle("is-wide",e==="collect"),e==="more"){ue(),t.panelBody.querySelector("button")?.focus?.();return}if(H){D=null,de(),t.panelBody.querySelector("input, select, button")?.focus?.();return}t.panelTitle.textContent=e==="collect"?"Scan Page for Links":"Save to Favorites",t.panelBody.innerHTML=`<p class="browser-save-loading">${e==="collect"?"Scanning page links and thumbnails...":"Reading page details..."}</p>`;try{t.panelClose.focus()}catch{}try{e==="collect"?(P=(await Y({action:"collect"}))?.collected||null,!h&&n===X&&$==="collect"&&(Z(),t.panelBody.querySelector("input, select, button")?.focus?.())):(D=(await Y({action:"inspect"}))?.page||null,!h&&n===X&&$==="save"&&(de(),t.panelBody.querySelector("input, select, button")?.focus?.()))}catch{!h&&n===X&&$===e&&(e==="collect"?(P=null,Z()):(D=null,de()))}}}const M=$t(t.startScreen,{onNavigate:e=>{ce(e)},onReturnToPage:()=>{E().url&&(xe().currentItem&&He(),be=!1,k=!1,R(E()),i(!0))},onOpenAddUrl:e=>{V("save",{custom:!0,trigger:e})},onPinUrl:async e=>{const a=await Ce(e);!h&&Array.isArray(a?.bookmarks)&&(I=a.bookmarks,U())},onUnpinBookmark:async e=>{const a=await We(e);h||(I=a,U())},onRestoreDefaults:async()=>{const e=await ze();h||(I=e,U())},onOpenLibraryFavorites:e=>{S.openFavorites?.(e||"")},getBookmarks:()=>I,getBrowserState:E});t.back.addEventListener("click",()=>{Y({action:"back"}).catch(()=>{})}),t.forward.addEventListener("click",()=>{Y({action:"forward"}).catch(()=>{})}),t.reload.addEventListener("click",()=>{const e=E().loading?"stop":"reload";Y({action:e}).catch(()=>{})});function ke(){h||(j({restoreFocus:!1}),be=!0,k=!0,M.render(),R(E()),i(!0))}Re=ke,t.home.addEventListener("click",ke),t.addressForm.addEventListener("submit",e=>{e.preventDefault(),ce(t.addressInput.value)}),t.adblock.addEventListener("click",()=>{const e=E().adblock===!1;Y({action:"adblock",enabled:e}).catch(()=>{})}),t.collectOpen.addEventListener("click",()=>{V("collect")}),t.saveOpen.addEventListener("click",()=>{const e=E();V("save",{custom:k||!e.url})}),t.moreOpen.addEventListener("click",()=>{V("more")}),t.panelClose.addEventListener("click",j);let fe=!1;t.panelOverlay.addEventListener("pointerdown",e=>{fe=e.target!==t.panelOverlay}),t.panelOverlay.addEventListener("mousedown",e=>{fe=e.target!==t.panelOverlay}),t.panelOverlay.addEventListener("click",e=>{const a=fe;fe=!1,e.target===t.panelOverlay&&!a&&j()});const Se=async e=>{if(h)return;const a=e.target.closest('[data-act="pin-current"]');if(a){const b=E();if(k||!b.url){V("save",{custom:!0,trigger:a});return}const u=Ge(b.url);if(!u)return;try{const c=await Ce({title:b.title||le(u),url:u,artwork:b.artwork||b.favicon||"",category:"Web"});!h&&Array.isArray(c?.bookmarks)&&(I=c.bookmarks,U(),N(`Pinned "${c.bookmark?.title||le(u)}" to top shortcuts bar.`))}catch(c){N(c?.message||"Could not pin page.",!0)}return}const s=e.target.closest("[data-bm-url]");if(s){ce(s.dataset.bmUrl);return}const n=e.target.closest("[data-bm-remove]");if(n){const b=n.dataset.bmRemove;We(b).then(u=>{h||(I=u,U())}).catch(()=>{})}};t.bookmarksBar.addEventListener("click",Se);const $e=e=>{h||!$||e.key==="Escape"&&(e.preventDefault(),j())};document.addEventListener("keydown",$e);const x=()=>i();window.addEventListener("resize",x);let he=null;typeof ResizeObserver=="function"&&(he=new ResizeObserver(()=>i()),he.observe(t.viewport));let K=null;if(typeof MutationObserver=="function"&&document.body){const e=new WeakSet,a=()=>{for(const b of document.body.children||[])e.has(b)||b.matches?.(".drop-hint, .persistence-notice, .favorite-undo-toast, .category-menu")&&(e.add(b),K.observe(b,{attributes:!0,attributeFilter:["hidden"]}))};K=new MutationObserver(()=>{a(),ee()}),K.observe(document.body,{childList:!0});const s=document.getElementById("modal-host");s&&K.observe(s,{childList:!0});const n=document.getElementById("app");n&&K.observe(n,{attributes:!0,attributeFilter:["class"]}),a()}const o=()=>ee();document.addEventListener("toggle",o,!0);const d=yt(e=>R(e)),p=Le("favorites-change",()=>{h||(ie(),k&&M.render())}),w=Le(vt,()=>{h||k&&M.render()}),v=Le("mode-change",e=>{e!=="browser"&&l()});function l(){h||(h=!0,X+=1,Q?.abort(),Q=null,ve=null,Ae=null,Re=null,M.destroy(),De(!1),d(),p(),w(),v(),t.bookmarksBar.removeEventListener("click",Se),document.removeEventListener("keydown",$e),window.removeEventListener("resize",x),document.removeEventListener("toggle",o,!0),he?.disconnect(),K?.disconnect(),Y({action:"bounds",left:0,top:0,width:0,height:0,viewport_w:0,viewport_h:0,visible:!1}).catch(()=>{}))}Ae=l,De(!0),ee(),kt().then(e=>{h||(I=e,U())}).catch(()=>{}),gt().then(e=>{h||(S?.url?(be=!1,k=!1,R(e),ce(S.url)):e.url&&!be?(k=!1,R(e),i(!0)):(k=!0,M.render(),R(e),i(!0)))}).catch(()=>{h||(k=!0,M.render(),R(E()),i(!0))})}export{Ft as renderBrowser};
