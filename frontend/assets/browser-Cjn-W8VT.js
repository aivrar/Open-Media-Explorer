import{F as _e,Ir as nt,Jr as Xe,Ni as lt,Qr as et,Qt as it,Ti as ct,Ua as Pe,Wa as Ue,a as Ne,g as ce,ki as dt,oi as ut,q as Se,qr as tt,z as pt}from"./state-B0hkyGj3.js";import{$t as at,Ct as bt,Jt as vt,Qt as Ee,St as ft,Xt as He,Yt as ht,Zt as Oe,an as mt,en as wt,it as De,nn as ge,on as yt,rn as Te,tn as gt,ut as kt}from"./index-DBGbLO2r.js";import{A as Re,F as St,H as rt,I as $t,N as We,O as Ge,R as ze,S as ot,V as ve,_ as E,c as Q,f as Ve,h as Bt,j as xe,k as je,m as Ct,w as Ke}from"./sources-BVN0osww.js";var Qe="worldmedia.browser.dashboard.view",Ye="worldmedia.browser.dashboard.sort",Lt=["web-youtube","web-soundcloud","web-bandcamp","web-mixcloud","web-twitch","web-somafm","web-radioparadise","web-pluto","web-tubi"];function $(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function ke(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function qe(r){return rt(r)}function Ze(r,y,v){try{const F=globalThis.localStorage?.getItem?.(r);return v.includes(F)?F:y}catch{return y}}function Je(r,y){try{globalThis.localStorage?.setItem?.(r,y)}catch{}}function xt(r,{onNavigate:y,onReturnToPage:v,onOpenAddUrl:F,onPinUrl:g,onUnpinBookmark:k,onRestoreDefaults:H,onOpenLibraryFavorites:ee,getBookmarks:Y,getBrowserState:he}){let m="",z="",re=Ze(Ye,"order",["order","az","site"]),D=Ze(Qe,"cards",["cards","compact"]),P=!1;const t=new Set;let U=null,N="",de="",R=!1;r.innerHTML=`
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
  `;const i={returnBar:r.querySelector('[data-role="dash-return"]'),returnText:r.querySelector('[data-role="dash-return-text"]'),pinned:r.querySelector('[data-role="dash-pinned"]'),restoreBtn:r.querySelector('[data-dash-act="restore-defaults"]'),chips:r.querySelector('[data-role="dash-chips"]'),listNew:r.querySelector('[data-dash-act="list-new"]'),listRename:r.querySelector('[data-dash-act="list-rename"]'),listDelete:r.querySelector('[data-dash-act="list-delete"]'),listForm:r.querySelector('[data-role="dash-list-form"]'),listInput:r.querySelector('[data-role="dash-list-input"]'),listSubmit:r.querySelector('[data-role="dash-list-submit"]'),search:r.querySelector('[data-role="dash-search"]'),sort:r.querySelector('[data-role="dash-sort"]'),viewCards:r.querySelector('[data-dash-view="cards"]'),viewCompact:r.querySelector('[data-dash-view="compact"]'),selectBtn:r.querySelector('[data-dash-act="toggle-select"]'),bulkBar:r.querySelector('[data-role="dash-bulk"]'),bulkCount:r.querySelector('[data-role="dash-bulk-count"]'),bulkGroup:r.querySelector('[data-role="dash-bulk-group"]'),feedback:r.querySelector('[data-role="dash-feedback"]'),items:r.querySelector('[data-role="dash-items"]'),favsSub:r.querySelector('[data-role="dash-favs-sub"]')};i.sort.value=re;function O(o){de=String(o||"").trim(),i.feedback.textContent=de,i.feedback.hidden=!de}function te(){const o=ce(),{names:p}=ct();return it(o.favorites,{...o.settings,favoritesSort:"manual"}).filter(f=>f?.id&&ot(f)&&ve(f)).map(f=>dt(f,p))}function V(o,p){let f=o;m===":none"?f=f.filter(h=>p.groupsOf(h.id).length===0):m&&p.has(m)&&(f=f.filter(h=>p.inGroup(h.id,m)));const w=z.trim().toLowerCase();return w&&(f=f.filter(h=>{const n=p.namesOf(h.id).join(" ");return`${h.title} ${h.originalTitle||""} ${ve(h)} ${n}`.toLowerCase().includes(w)})),re==="az"?f=[...f].sort((h,n)=>String(h.title||"").localeCompare(String(n.title||""),void 0,{sensitivity:"base",numeric:!0})):re==="site"&&(f=[...f].sort((h,n)=>{const b=ke(ve(h)).localeCompare(ke(ve(n)),void 0,{sensitivity:"base"});return b!==0?b:String(h.title||"").localeCompare(String(n.title||""),void 0,{sensitivity:"base",numeric:!0})})),f}function ue(){const o=he(),p=!!o?.url;if(i.returnBar.hidden=!p,!p)return;const f=o.media_title||o.title||ke(o.url),w=o.playing_audio?"Playing in background: ":"Open page: ";i.returnText.textContent=`${w}${f}`,i.returnBar.classList.toggle("is-playing",!!o.playing_audio)}let oe=null,pe="",be=null;const Z=new Map;function j(o,p,f,w=""){const h=document.createElement("img");h.alt="",h.decoding="async",h.referrerPolicy="no-referrer",o.appendChild(h),Xe(h,p,{priority:40,signal:f}).then(()=>{!R&&!f?.aborted&&h.isConnected&&o.classList.add("has-img")}).catch(()=>{w&&Z.get(w)===p&&Z.delete(w),h.remove()})}function M(o,{id:p,url:f,rawArt:w,item:h=null},n){if(!o?.isConnected||n?.aborted)return;const b=h?nt(h):"";if(b&&ut(b)){j(o,b,n);return}const e=`${p||""}\0${f||""}\0${w||""}`,a=Z.get(e);if(a){j(o,a,n,e);return}const l={id:p||`browser-dash:${f||w}`,source:"browser",stream_url:f||"",source_url:f||"",thumbnail:w||""};et(l,{priority:40,signal:n}).then(()=>{if(R||n?.aborted||!o?.isConnected)return;const c=tt(l.thumbnail)?l.thumbnail.trim():"";c&&(Z.size>=400&&Z.delete(Z.keys().next().value),Z.set(e,c),j(o,c,n,e))}).catch(()=>{})}function Be(){const o=Y()||[],p=new Set(o.map(n=>n.id)),f=Lt.some(n=>!p.has(n));i.restoreBtn.hidden=!f;const w=o.map(n=>`${n.id}	${n.title}	${n.url}	${n.artwork||""}	${n.category||""}`).join(`
`);if(w===pe&&i.pinned.children.length>0)return;if(pe=w,oe?.abort(),oe=null,!o.length){i.pinned.innerHTML='<p class="browser-dash-empty-inline">No pinned shortcuts yet. Click <strong>Restore starter sites</strong> or pin any favorite below.</p>';return}i.pinned.innerHTML=o.map(n=>`
      <div class="browser-pinned-tile" data-bm-id="${$(n.id)}">
        <button class="browser-pinned-open" type="button" data-bm-url="${$(n.url)}" title="${$(n.url)}">
          <span class="browser-pinned-badge" style="--ph-hue:${Ue(n.title||n.url)}"><span class="browser-pinned-initials">${$(Pe(n.title||ke(n.url)))}</span></span>
          <span class="browser-pinned-meta">
            <span class="browser-pinned-title">${$(n.title)}</span>
            <span class="browser-pinned-host">${$(n.category||ke(n.url))}</span>
          </span>
        </button>
        <button class="browser-pinned-unpin" type="button" data-bm-remove="${$(n.id)}" aria-label="Unpin ${$(n.title)}" title="Unpin from top bar">×</button>
      </div>
    `).join("");const h=new AbortController;oe=h;for(let n=0;n<o.length;n+=1){const b=o[n],e=i.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape?CSS.escape(b.id):b.id}"] .browser-pinned-badge`);!e||!b.url||M(e,{id:`browser-pin:${b.id}`,url:b.url,rawArt:Re(b.artwork)},h.signal)}}function me(o,p){const{counts:f,none:w}=gt(o);m&&m!==":none"&&!p.has(m)&&(m=""),m===":none"&&(p.groups.length===0||w===0)&&(m="");const h=e=>e>0?` <span class="category-chip-count">${e}</span>`:"",n=[`<button class="chip category-chip${m===""?" is-active":""}" type="button" data-dash-cat="" aria-pressed="${m===""}">All Web${h(o.length)}</button>`,...p.groups.map(e=>{const a=f.get(e.id)||0,l=m===e.id;return`<button class="chip category-chip${l?" is-active":""}${a===0?" is-empty":""}" type="button" data-dash-cat="${$(e.id)}" aria-pressed="${l}" title="${$(e.name)}">${$(e.name)}${h(a)}</button>`})];if(p.groups.length>0&&(w>0||m===":none")){const e=m===He;n.push(`<button class="chip category-chip${e?" is-active":""}${w===0?" is-empty":""}" type="button" data-dash-cat="${He}" aria-pressed="${e}">Uncategorized${h(w)}</button>`)}i.chips.innerHTML=n.join("");const b=!!(m&&m!==":none"&&p.has(m));i.listRename.hidden=!b,i.listDelete.hidden=!b,i.listNew.disabled=p.groups.length>=50||p.locked}function Ce(o,p){const f=new Set(o.map(h=>h.id));for(const h of[...t])f.has(h)||t.delete(h);if(i.selectBtn.setAttribute("aria-pressed",P?"true":"false"),i.selectBtn.classList.toggle("is-on",P),i.bulkBar.hidden=!P,!P)return;i.bulkCount.textContent=`${t.size} selected`;const w=i.bulkGroup.value;p.groups.length===0?i.bulkGroup.innerHTML='<option value="">(Create a category first)</option>':(i.bulkGroup.innerHTML=p.groups.map(h=>`<option value="${$(h.id)}">${$(h.name)}</option>`).join(""),p.groups.some(h=>h.id===w)&&(i.bulkGroup.value=w))}function Le(o,p){U?.abort(),U=null,be?.disconnect(),be=null;const f=Y()||[],w=new Map(f.map(b=>[qe(b.url),b]));if(i.viewCards.setAttribute("aria-pressed",D==="cards"?"true":"false"),i.viewCompact.setAttribute("aria-pressed",D==="compact"?"true":"false"),i.viewCards.classList.toggle("is-on",D==="cards"),i.viewCompact.classList.toggle("is-on",D==="compact"),i.items.className=`browser-dash-items ${D==="compact"?"is-compact":"is-cards"}`,o.length===0){const[b,e]=z.trim()?["No saved web pages match your search","Try a different word or domain, or choose another category."]:m?["No saved web pages in this category yet","Use the Categories button on any favorite or Scan page while browsing."]:["No saved web favorites yet","Open a site above and click Favorite (or Scan page on a playlist/channel) to build your dashboard."];i.items.innerHTML=`<div class="browser-dash-empty"><strong class="browser-dash-empty-title">${$(b)}</strong><span class="browser-dash-empty-text">${$(e)}</span></div>`;return}const h=document.createDocumentFragment(),n=[];for(const b of o){const e=ve(b),a=ke(e),l=p.namesOf(b.id),c=w.get(qe(e)),u=t.has(b.id),s=Re(b._extra?.artworkUrl||b.thumbnail),d=document.createElement("article");d.className=`browser-fav-card${u?" is-selected":""}`,d.dataset.favId=b.id;const C=l.length?l.map(A=>`<span class="browser-fav-tag">${$(A)}</span>`).join(""):'<span class="browser-fav-tag is-none">Uncategorized</span>';d.innerHTML=`
        ${P?`<label class="browser-fav-check"><input type="checkbox" data-fav-select="${$(b.id)}"${u?" checked":""} aria-label="Select ${$(b.title)}" /></label>`:""}
        <button class="browser-fav-open" type="button" data-fav-open="${$(e)}" title="${$(e)}">
          <span class="browser-fav-thumb" style="--ph-hue:${Ue(b.title||a)}">
            <span class="browser-fav-initials">${$(Pe(b.title||a))}</span>
          </span>
          <span class="browser-fav-body">
            <span class="browser-fav-title">${$(b.title||a)}</span>
            <span class="browser-fav-host">${$(a)}</span>
            <span class="browser-fav-tags">${C}</span>
          </span>
        </button>
        <div class="browser-fav-actions">
          <button class="browser-fav-act" type="button" data-fav-lists="${$(b.id)}" aria-haspopup="menu" aria-expanded="false" title="${l.length?$(`Categories: ${l.join(", ")}`):"Add to Favorites categories"}">Categories</button>
          <button class="browser-fav-act${c?" is-pinned":""}" type="button" data-fav-pin="${$(b.id)}" aria-pressed="${!!c}" title="${c?"Unpin from top shortcuts bar":"Pin to top shortcuts bar"}">${c?"Pinned":"Pin"}</button>
          <button class="browser-fav-act" type="button" data-fav-rename="${$(b.id)}" title="Rename">Rename</button>
          <button class="browser-fav-act is-remove" type="button" data-fav-remove="${$(b.id)}" aria-label="Remove ${$(b.title)} from Favorites" title="Remove from Favorites">×</button>
        </div>
      `,(s||e)&&n.push({card:d,thumbEl:d.querySelector(".browser-fav-thumb"),id:b.id,url:e,rawArt:s,item:b}),h.appendChild(d)}if(i.items.replaceChildren(h),n.length>0){const b=new AbortController;U=b;const e=Math.min(n.length,24);for(let a=0;a<e;a+=1)M(n[a].thumbEl,n[a],b.signal);if(n.length>e)if(typeof IntersectionObserver=="function"){const a=new IntersectionObserver(l=>{for(const c of l){if(!c.isIntersecting)continue;a.unobserve(c.target);const u=c.target.__dashArtSpec;delete c.target.__dashArtSpec,u&&!b.signal.aborted&&M(u.thumbEl,u,b.signal)}},{rootMargin:"800px 0px"});be=a;for(let l=e;l<n.length;l+=1)n[l].card.__dashArtSpec=n[l],a.observe(n[l].card)}else for(let a=e;a<n.length;a+=1)M(n[a].thumbEl,n[a],b.signal)}}function x(){if(R)return;ue(),Be();const o=ge(),p=te(),f=V(p,o);i.favsSub.textContent=p.length?`${p.length} saved web page${p.length===1?"":"s"} across ${o.groups.length} ${o.groups.length===1?"category":"categories"} · shared with Library and Tuner.`:"Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.",me(p,o),Ce(f,o),Le(f,o)}function we(o){const p=ge();N=o,i.listForm.hidden=!1,i.listSubmit.textContent=o==="rename"?"Save":"Add",i.listInput.value=o==="rename"?p.nameOf(m):"",i.listInput.focus(),i.listInput.select()}function K(){N="",i.listForm.hidden=!0,i.listInput.value=""}return i.listForm.addEventListener("submit",o=>{if(o.preventDefault(),N==="rename"){const f=yt(m,i.listInput.value);if(!f.ok){O(f.error);return}K(),O("List renamed."),x();return}const p=at(i.listInput.value);if(!p.ok){O(p.error);return}m=p.group.id,K(),O(`Created list "${p.group.name}".`),x()}),i.search.addEventListener("input",()=>{z=i.search.value,x()}),i.sort.addEventListener("change",()=>{re=i.sort.value,Je(Ye,re),x()}),r.addEventListener("click",async o=>{const p=o.target.closest("[data-dash-view]");if(p){D=p.dataset.dashView==="compact"?"compact":"cards",Je(Qe,D),x();return}const f=o.target.closest("[data-dash-cat]");if(f){m=f.dataset.dashCat||"",K(),O(""),x();return}const w=o.target.closest("[data-bm-url]");if(w){y?.(w.dataset.bmUrl);return}const h=o.target.closest("[data-bm-remove]");if(h){await k?.(h.dataset.bmRemove),x();return}const n=o.target.closest("[data-fav-open]");if(n){if(P){const s=n.closest("[data-fav-id]")?.dataset.favId;s&&(t.has(s)?t.delete(s):t.add(s),x());return}y?.(n.dataset.favOpen);return}const b=o.target.closest("[data-fav-lists]");if(b){o.stopPropagation();const s=b.dataset.favLists,d=te().find(C=>C.id===s);d&&bt(b,null,d);return}const e=o.target.closest("[data-fav-pin]");if(e){o.stopPropagation();const s=e.dataset.favPin,d=te().find(L=>L.id===s);if(!d)return;const C=ve(d),A=(Y()||[]).find(L=>qe(L.url)===qe(C));A?(await k?.(A.id),O(`Unpinned "${d.title}" from the top bar.`)):(await g?.({title:d.title,url:C,artwork:d._extra?.artworkUrl||d.thumbnail||"",category:"Web"}),O(`Pinned "${d.title}" to the top bar.`)),x();return}const a=o.target.closest("[data-fav-rename]");if(a){o.stopPropagation();const s=a.dataset.favRename,d=te().find(L=>L.id===s);if(!d||typeof globalThis.prompt!="function")return;const C=globalThis.prompt("Rename favorite:",d.title||"");if(C==null)return;const A=vt(d.id,C);A.ok?O("Favorite renamed."):O(A.error||"Could not rename favorite."),x();return}const l=o.target.closest("[data-fav-remove]");if(l){o.stopPropagation();const s=l.dataset.favRemove;_e(s),t.delete(s),O("Removed from Favorites."),x();return}const c=o.target.closest("[data-dash-act]");if(!c)return;const u=c.dataset.dashAct;if(u==="return-page"){v?.();return}if(u==="add-url"){F?.(c);return}if(u==="restore-defaults"){await H?.(),O("Starter shortcuts restored."),x();return}if(u==="open-library-favs"){ee?.(m);return}if(u==="list-new"){we("create");return}if(u==="list-rename"){we("rename");return}if(u==="list-cancel"){K();return}if(u==="list-delete"){const s=ge().nameOf(m);if(!s||typeof globalThis.confirm=="function"&&!globalThis.confirm(`Delete the category "${s}"? Its saved web pages will stay in All Web Favorites.`))return;const d=wt(m);d.ok?(m="",O(`Deleted category "${s}". Its favorites were kept.`)):O(d.error),x();return}if(u==="toggle-select"){P=!P,P||t.clear(),O(""),x();return}if(u==="bulk-all"){const s=ge();for(const d of V(te(),s))t.add(d.id);x();return}if(u==="bulk-clear"){t.clear(),x();return}if(u==="bulk-add"){const s=i.bulkGroup.value;if(!s||t.size===0)return;let d=0;for(const A of t){const L=Oe(A,s);L.ok&&L.changed!==!1&&(d+=1)}const C=ge().nameOf(s);O(d?`Added ${d} item${d===1?"":"s"} to "${C}".`:`Selected items are already in "${C}".`),x();return}if(u==="bulk-remove-group"){const s=i.bulkGroup.value;if(!s||t.size===0)return;let d=0;for(const A of t){const L=mt(A,s);L.ok&&L.changed!==!1&&(d+=1)}const C=ge().nameOf(s);O(`Removed ${d} item${d===1?"":"s"} from "${C}".`),x();return}if(u==="bulk-delete"){if(t.size===0)return;const s=t.size;if(typeof globalThis.confirm=="function"&&!globalThis.confirm(`Remove ${s} selected web favorite${s===1?"":"s"} from Favorites?`))return;for(const d of[...t])_e(d);t.clear(),O(`Removed ${s} favorite${s===1?"":"s"}.`),x()}}),r.addEventListener("change",o=>{const p=o.target.closest("[data-fav-select]");if(!p)return;const f=p.dataset.favSelect;p.checked?t.add(f):t.delete(f),x();for(const w of r.querySelectorAll("[data-fav-select]"))if(w.dataset.favSelect===f){w.focus({preventScroll:!0});break}}),{render:x,refreshReturnBar:ue,destroy(){R=!0,ft({restoreFocus:!1}),U?.abort(),U=null,be?.disconnect(),be=null,oe?.abort(),oe=null}}}var Ae=null,Me=null,fe=!0,$e="__new__";Se(kt,()=>{fe=!0,Me?.()});function st(r,y){for(const v of r.querySelectorAll("[data-fullscreen-mode]"))v.setAttribute("aria-pressed",String(v.dataset.fullscreenMode===y))}function qt(r){const y=g=>st(r,g.browserVideoFullscreen),v=g=>{const k=g.target.dataset?.fullscreenMode;k&&(k===ce().settings.browserVideoFullscreen?ze(k):pt({browserVideoFullscreen:k}))};r.addEventListener("click",v);const F=Se("settings-change",y);return y(ce().settings),ze(ce().settings.browserVideoFullscreen),()=>{r.removeEventListener("click",v),F()}}function I(r){return String(r??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function ie(r){try{return new URL(r).hostname.replace(/^www\./,"")}catch{return String(r||"")}}function X(r){return rt(r)}function Ft(r){if(!r)return!1;if(r.querySelector(".modal-backdrop, .category-menu"))return!0;const y=r.getElementById?.("app");if(y?.classList?.contains("has-video")&&!y.classList.contains("is-mpv")||r.querySelector(".drop-hint:not([hidden]), .persistence-notice:not([hidden]), .favorite-undo-toast:not([hidden])"))return!0;try{if(r.querySelector("[popover]:popover-open"))return!0}catch{}return!1}function Ie(r=""){const y=Te();return[`<option value=""${r===""?" selected":""}>All Favorites (uncategorized)</option>`,...y.map(v=>`<option value="${I(v.id)}"${r===v.id?" selected":""}>${I(v.name)}</option>`),`<option value="${$e}"${r===$e?" selected":""}>+ New category...</option>`].join("")}function At(r,y){if(!r)return{ok:!0,groupId:"",groupName:""};if(r!==$e){const k=Te().find(H=>H.id===r);return k?{ok:!0,groupId:k.id,groupName:k.name}:{ok:!0,groupId:"",groupName:""}}const v=Ee(y||"").slice(0,40);if(!v)return{ok:!1,error:"Enter a name for the new category."};const F=Te().find(k=>k.name.toLowerCase()===v.toLowerCase());if(F)return{ok:!0,groupId:F.id,groupName:F.name};const g=at(v);return!g?.ok||!g.group?.id?{ok:!1,error:g?.error||"Could not create category."}:{ok:!0,groupId:g.group.id,groupName:g.group.name}}function It(r){const y=X(r);return y?ce().favorites.some(v=>ot(v)&&X(ve(v))===y):!1}function Rt(r,y={}){Ae?.();let v=!1,F=[],g=!y?.url&&(fe||!E().url),k="",H=!1,ee=0,Y=null,he=null,m=!1,z="",re="",D=null,P=null;r.innerHTML=`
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
  `;const t={back:r.querySelector('[data-act="back"]'),forward:r.querySelector('[data-act="forward"]'),reload:r.querySelector('[data-act="reload"]'),home:r.querySelector('[data-act="home"]'),addressForm:r.querySelector('[data-role="address-form"]'),addressInput:r.querySelector('[data-role="address-input"]'),adblock:r.querySelector('[data-act="adblock"]'),shieldLabel:r.querySelector('[data-role="shield-label"]'),collectOpen:r.querySelector('[data-act="collect-open"]'),saveOpen:r.querySelector('[data-act="save-open"]'),favBtnLabel:r.querySelector('[data-role="fav-btn-label"]'),moreOpen:r.querySelector('[data-act="more-open"]'),bookmarksBar:r.querySelector('[data-role="bookmarks-bar"]'),statusLine:r.querySelector('[data-role="status-line"]'),viewport:r.querySelector('[data-role="viewport"]'),startScreen:r.querySelector('[data-role="start-screen"]'),previewLayer:r.querySelector('[data-role="preview-layer"]'),previewImg:r.querySelector('[data-role="preview-img"]'),previewCaption:r.querySelector('[data-role="preview-caption"]'),panelOverlay:r.querySelector('[data-role="panel-overlay"]'),panelCard:r.querySelector('[data-role="panel-card"]'),panelTitle:r.querySelector('[data-role="panel-title"]'),panelBody:r.querySelector('[data-role="panel-body"]'),panelClose:r.querySelector('[data-act="panel-close"]')};function U(e,a=!1){const l=String(e||"").trim();t.statusLine.textContent=l,t.statusLine.classList.toggle("is-error",!!(a&&l)),t.statusLine.hidden=!l,i()}function N(){const e=F.map(l=>`
      <span class="browser-bm-chip" data-bm-id="${I(l.id)}">
        <button class="browser-bm-open" type="button" data-bm-url="${I(l.url)}" title="${I(l.url)}">${I(l.title)}</button>
        <button class="browser-bm-del" type="button" data-bm-remove="${I(l.id)}" aria-label="Unpin ${I(l.title)}" title="Unpin shortcut">×</button>
      </span>
    `).join(""),a=g||!E().url?"Add a shortcut to the top bar":"Pin the current page to the top shortcuts bar";t.bookmarksBar.innerHTML=`${e}<button class="browser-bm-add" type="button" data-act="pin-current" title="${I(a)}" aria-label="${I(a)}">+ Pin</button>`,M.render()}function de(e=E()){const a=!g&&!!e?.url&&It(e.url);t.favBtnLabel.textContent=a?"★ Favorited":"☆ Favorite",t.saveOpen.classList.toggle("is-fav",a),t.saveOpen.setAttribute("aria-pressed",a?"true":"false"),t.collectOpen.disabled=g||!e?.url,t.home.classList.toggle("is-active",g),t.home.setAttribute("aria-pressed",g?"true":"false")}function R(e){if(v||!e)return;t.back.disabled=!e.can_go_back,t.forward.disabled=!e.can_go_forward,t.reload.title=e.loading?"Stop loading":"Reload",t.reload.setAttribute("aria-label",e.loading?"Stop loading":"Reload"),document.activeElement!==t.addressInput&&(t.addressInput.value=g?"":e.url||"");const a=e.adblock!==!1;t.adblock.classList.toggle("is-on",a),t.adblock.setAttribute("aria-pressed",a?"true":"false");const l=Number(e.blocked_count)||0;t.shieldLabel.textContent=a&&l>0?`Shield (${l})`:"Shield",de(e),e.error?U(e.error,!0):e.available?t.statusLine.textContent&&!t.statusLine.classList.contains("is-error")&&U(""):U("Embedded Browser runs inside the Windows desktop app window.",!1);const c=g||!e.url&&!k;t.startScreen.hidden=!c,c&&M.refreshReturnBar();const u=!c&&(m||!!k);t.previewLayer.hidden=!u,u&&z&&t.previewImg.getAttribute("src")!==z?(t.previewImg.src=z,t.previewImg.hidden=!1):z||(t.previewImg.hidden=!0),t.previewCaption.textContent=e.playing_audio?"Browser audio keeps playing behind this dialog":"Browser paused behind overlay"}function i(e=!1){if(v)return;const a=E(),l=!!a.available&&!g&&!!a.url&&!m&&!k,c=t.viewport.getBoundingClientRect(),u=Math.max(1,Math.round(window.innerWidth||document.documentElement.clientWidth||1)),s=Math.max(1,Math.round(window.innerHeight||document.documentElement.clientHeight||1)),d={action:"bounds",left:Math.max(0,Math.round(c.left)),top:Math.max(0,Math.round(c.top)),width:Math.max(0,Math.round(c.width)),height:Math.max(0,Math.round(c.height)),viewport_w:u,viewport_h:s,visible:l},C=`${d.left},${d.top},${d.width},${d.height},${d.viewport_w},${d.viewport_h},${d.visible}`;!e&&C===re||(re=C,Q(d).catch(()=>{}))}async function O(){const e=E();if(e.available&&e.ready&&e.url&&!g)try{const a=await Q({action:"capture_preview"});!v&&(m||k)&&a?.preview&&(z=a.preview)}catch{}R(E()),i(!0)}function te(){if(v)return;const e=Ft(document);e!==m&&(m=e,m?O():(k||(z="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),R(E()),i(!0)))}function V({restoreFocus:e=!0}={}){if(!k)return;ee+=1,Y?.abort(),Y=null,k="",H=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide"),m||(z="",t.previewImg.removeAttribute("src"),t.previewImg.hidden=!0),R(E()),i(!0);const a=he;if(he=null,e&&a?.isConnected)try{a.focus()}catch{}}async function ue(e){const a=String(e||"").trim();if(a){U(""),ce().currentItem&&De(),fe=!1,g=!1,k="",H=!1,t.panelOverlay.hidden=!0,t.panelCard.classList.remove("is-wide");try{R(await Q({action:"navigate",url:a})||E()),i(!0)}catch(l){U(l?.message||"Could not open that web address.",!0)}}}function oe(e,a=""){const l=e.querySelector('[data-role="fav-group-select"]'),c=e.querySelector('[data-role="fav-group-new"]'),u=()=>{if(!l||!c)return;const s=l.value===$e;c.hidden=!s,s&&!c.value&&a&&(c.value=Ee(a).slice(0,40)),s&&c.focus()};return l?.addEventListener("change",u),u(),{resolve:()=>At(l?.value||"",c?.value||""),refreshOptions:(s="")=>{l&&(l.innerHTML=Ie(s),c&&(c.value="",c.hidden=!0))}}}function pe(){const e=E(),a=H?{url:"",title:"",artwork:"",streams:[]}:D||{url:e.url,title:e.title,artwork:e.artwork||e.favicon,streams:[]},l=Array.isArray(a.streams)?a.streams:[],c="";t.panelTitle.textContent=H?"Add Web URL to Favorites":"Save to Favorites",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
      <form class="browser-save-form" data-role="save-form">
        <label class="browser-field">
          <span>Name</span>
          <input type="text" data-role="save-title" value="${I(a.title||ie(a.url))}" placeholder="Site or channel name" maxlength="160" required />
        </label>
        <label class="browser-field">
          <span>Address</span>
          <input type="text" data-role="save-url" value="${I(a.url)}" placeholder="https://example.com/" maxlength="2048" required />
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
            <select data-role="fav-group-select">${Ie("")}</select>
          </label>
        </div>
        <input class="browser-inline-input" type="text" data-role="fav-group-new" placeholder="New category name (e.g. Rap, News, Study)..." maxlength="40" hidden />
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-favorite" checked />
          <span>Save to Web Favorites (also available in Library &amp; Tuner)</span>
        </label>
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-bookmark"${c} />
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
            ${l.map((A,L)=>`
              <div class="browser-stream-row">
                <span class="browser-stream-url" title="${I(A.url)}">${I(A.url)}</span>
                <button class="btn" type="button" data-act="save-stream" data-stream-index="${L}">Add to My Playlists</button>
              </div>
            `).join("")}
          </div>
        </div>
      `:""}
      <div class="browser-save-feedback" data-role="save-feedback" role="status" aria-live="polite"></div>
    `;const u=t.panelBody.querySelector('[data-role="save-form"]'),s=t.panelBody.querySelector('[data-role="save-feedback"]'),d=oe(t.panelBody,ie(a.url));let C="";u.addEventListener("submit",async A=>{A.preventDefault();const L=u.querySelector('[data-role="save-title"]').value.trim(),J=u.querySelector('[data-role="save-url"]').value.trim(),ae=u.querySelector('[data-role="save-category"]').value,se=u.querySelector('[data-role="save-favorite"]').checked,ye=u.querySelector('[data-role="save-bookmark"]').checked;if(!se&&!ye){s.textContent="Select at least one destination (Favorites or top shortcuts bar).";return}if(!J){s.textContent="Enter a web address first.";return}const W=Ve(J);if(!W){s.textContent="Enter a public http:// or https:// web address.";return}try{let q="";if(se){if(!L){s.textContent="Enter a name first.";return}const S=d.resolve();if(!S.ok){s.textContent=S.error;return}const _=!!a.url&&X(W)===X(a.url),B=!!e.url&&X(W)===X(e.url),G=_?a.artwork||(B?e.artwork:"")||"":B&&e.artwork||"",T=Ke({title:L,url:W,artwork:G,category:ae});if(!T){s.textContent="Enter a public http:// or https:// web address.";return}Ne(T),S.groupId?(Oe(T.id,S.groupId),d.refreshOptions(S.groupId),C=S.groupId,q=` in "${S.groupName}"`):C=""}if(ye){const S=!!a.url&&X(W)===X(a.url),_=!!e.url&&X(W)===X(e.url),B=S?a.artwork||(_?e.artwork:"")||"":_&&e.artwork||"",G=await xe({title:L,url:W,artwork:B,category:ae});Array.isArray(G?.bookmarks)&&(F=G.bookmarks,N())}de(),M.render(),s.textContent=se&&ye?`Saved to Favorites${q} and pinned to top bar.`:se?`Saved to Favorites${q}.`:"Pinned to top shortcuts bar."}catch(q){s.textContent=q?.message||"Could not save."}}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{V(),y.openFavorites?.(C)});for(const A of t.panelBody.querySelectorAll('[data-act="save-stream"]'))A.addEventListener("click",async()=>{const L=Number(A.dataset.streamIndex),J=l[L];if(J){A.disabled=!0;try{const ae=J.kind==="audio"?"radio":"tv";await lt({url:J.url,name:a.title||ie(J.url),kind:"stream",defaultType:ae}),s.textContent="Direct stream added to Library > My Playlists."}catch(ae){s.textContent=ae?.message||"Could not add stream."}finally{A.disabled=!1}}})}function be(){t.panelTitle.textContent="Browser Options",t.panelCard.classList.remove("is-wide"),t.panelBody.innerHTML=`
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
    `,st(t.panelBody,ce().settings.browserVideoFullscreen);const e=t.panelBody.querySelector('[data-role="more-feedback"]');t.panelBody.querySelector('[data-more-act="add-custom"]')?.addEventListener("click",()=>{H=!0,k="save",pe(),t.panelBody.querySelector("input, select, button")?.focus?.()}),t.panelBody.querySelector('[data-more-act="restore-defaults"]')?.addEventListener("click",async()=>{try{F=await je(),N(),e.textContent="Starter shortcuts restored."}catch(a){e.textContent=a?.message||"Could not restore starter shortcuts."}}),t.panelBody.querySelector('[data-more-act="open-library"]')?.addEventListener("click",()=>{V(),y.openFavorites?.("")}),t.panelBody.querySelector('[data-act="clear-cookies"]')?.addEventListener("click",async()=>{if(!(typeof globalThis.confirm=="function"&&!globalThis.confirm("Clear all browser cookies and sign out of websites in the Browser tab?")))try{await Q({action:"clear_cookies"}),e.textContent="Browser cookies and logins cleared."}catch(a){e.textContent=a?.message||"Could not clear cookies."}})}function Z(){const e=P||{page:{},items:[]},a=Array.isArray(e.items)?e.items:[],l=e.page?.title||E().title||ie(e.page?.url||E().url);if(t.panelTitle.textContent="Scan Page for Links",t.panelCard.classList.add("is-wide"),!a.length){t.panelBody.innerHTML=`
        <p class="browser-save-loading">No video, playlist, or channel links were detected on this page yet. Scroll the page so thumbnails load, or use <strong>☆ Favorite</strong> to save the current page.</p>
        <div class="browser-save-actions">
          <button class="btn" type="button" data-act="collect-retry">Scan again</button>
          <button class="btn btn-primary" type="button" data-act="switch-to-save">Save current page</button>
        </div>
      `,t.panelBody.querySelector('[data-act="collect-retry"]')?.addEventListener("click",()=>{k="",j("collect")}),t.panelBody.querySelector('[data-act="switch-to-save"]')?.addEventListener("click",()=>{k="",j("save")});return}const c=new Set(a.slice(0,12).map(q=>q.url));let u="",s="";t.panelBody.innerHTML=`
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
            <select data-role="fav-group-select">${Ie($e)}</select>
          </label>
          <label class="browser-field">
            <span>New category name</span>
            <input class="browser-inline-input" type="text" data-role="fav-group-new" value="${I(Ee(l).slice(0,40))}" placeholder="Category name..." maxlength="40" />
          </label>
        </div>
        <div class="browser-collect-footer">
          <label class="browser-check-row">
            <input type="checkbox" data-role="collect-bookmarks" />
            <span>Also pin selected to top shortcuts bar</span>
          </label>
          <div class="browser-collect-btns">
            <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
            <button class="btn btn-primary" type="button" data-act="collect-save">Save selected (${c.size})</button>
          </div>
        </div>
        <div class="browser-save-feedback" data-role="collect-feedback" role="status" aria-live="polite"></div>
      </div>
    `;const d=t.panelBody.querySelector('[data-role="collect-filter"]'),C=t.panelBody.querySelector('[data-role="collect-grid"]'),A=t.panelBody.querySelector('[data-role="collect-count"]'),L=t.panelBody.querySelector('[data-act="collect-save"]'),J=t.panelBody.querySelector('[data-role="collect-feedback"]'),ae=oe(t.panelBody,l),se=()=>{const q=u.trim().toLowerCase();return q?a.filter(S=>String(S.title||"").toLowerCase().includes(q)||S.channel&&String(S.channel).toLowerCase().includes(q)||String(S.url||"").toLowerCase().includes(q)):a},ye=()=>{A.textContent=`${c.size} selected`,L.textContent=`Save selected (${c.size})`,L.disabled=c.size===0},W=()=>{Y?.abort();const q=typeof AbortController=="function"?new AbortController:null;Y=q;const S=se();C.innerHTML=S.map((B,G)=>{const T=c.has(B.url),ne=Re(B.artwork),le=[B.channel,B.duration].filter(Boolean).join(" · ")||ie(B.url);return`
          <label class="browser-collect-item${T?" is-selected":""}" data-item-url="${I(B.url)}">
            <input type="checkbox" data-collect-check="${I(B.url)}"${T?" checked":""} />
            <div class="browser-collect-thumb" data-thumb-idx="${G}">
              ${ne?`<img data-relay-art="${I(ne)}" alt="" hidden />`:""}
              <span class="browser-collect-thumb-ph">${I(ie(B.url).slice(0,2).toUpperCase())}</span>
            </div>
            <div class="browser-collect-meta">
              <span class="browser-collect-title" title="${I(B.title)}">${I(B.title)}</span>
              <span class="browser-collect-sub">${I(le)}</span>
            </div>
          </label>
        `}).join(""),ye();const _=q?.signal;for(const B of C.querySelectorAll("img[data-relay-art]")){const G=B.getAttribute("data-relay-art");if(!G)continue;const T={id:`browser-link:${St(G)}`,source:"browser",thumbnail:G};et(T,{priority:40,signal:_}).then(()=>{if(v||_?.aborted||!B.isConnected)return;const ne=tt(T.thumbnail)?T.thumbnail.trim():"";if(ne)return Xe(B,ne,{priority:40,signal:_}).then(()=>{if(v||_?.aborted||!B.isConnected)return;B.hidden=!1;const le=B.parentElement?.querySelector(".browser-collect-thumb-ph");le&&(le.hidden=!0)})}).catch(()=>{})}};C.addEventListener("change",q=>{const S=q.target.closest("[data-collect-check]");if(!S)return;const _=S.dataset.collectCheck;S.checked?c.add(_):c.delete(_),S.closest(".browser-collect-item")?.classList.toggle("is-selected",S.checked),ye()}),d.addEventListener("input",()=>{u=d.value,W()}),t.panelBody.querySelector('[data-act="collect-all"]').addEventListener("click",()=>{for(const q of se())c.add(q.url);W()}),t.panelBody.querySelector('[data-act="collect-none"]').addEventListener("click",()=>{for(const q of se())c.delete(q.url);W()}),L.addEventListener("click",async()=>{const q=a.filter(T=>c.has(T.url));if(!q.length)return;const S=ae.resolve();if(!S.ok){J.textContent=S.error;return}L.disabled=!0;const _=!!t.panelBody.querySelector('[data-role="collect-bookmarks"]')?.checked;let B=0;for(const T of q){if(v)break;const ne=T.kind==="audio"?"Music":"Video",le=Ke({title:T.title,url:T.url,artwork:T.artwork||"",category:ne});if(le){if(Ne(le),S.groupId&&Oe(le.id,S.groupId),_)try{const Fe=await xe({title:T.title,url:T.url,artwork:T.artwork||"",category:ne});Array.isArray(Fe?.bookmarks)&&(F=Fe.bookmarks)}catch{}B+=1}}if(v)return;_&&N(),M.render(),S.groupId?(ae.refreshOptions(S.groupId),s=S.groupId):s="",L.disabled=!1;const G=S.groupName?` into "${S.groupName}"`:"";J.textContent=`Saved ${B} item${B===1?"":"s"} to Favorites${G}.`}),t.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener("click",()=>{V(),y.openFavorites?.(s)}),W()}async function j(e,{custom:a=!1,trigger:l=null}={}){if(k===e&&!a){V();return}const c=++ee;if(he=l||(e==="collect"?t.collectOpen:e==="more"?t.moreOpen:t.saveOpen),k=e,H=e==="save"&&!!a,await O(),!(v||c!==ee||k!==e)){if(t.panelOverlay.hidden=!1,t.panelCard.classList.toggle("is-wide",e==="collect"),e==="more"){be(),t.panelBody.querySelector("button")?.focus?.();return}if(H){D=null,pe(),t.panelBody.querySelector("input, select, button")?.focus?.();return}t.panelTitle.textContent=e==="collect"?"Scan Page for Links":"Save to Favorites",t.panelBody.innerHTML=`<p class="browser-save-loading">${e==="collect"?"Scanning page links and thumbnails...":"Reading page details..."}</p>`;try{t.panelClose.focus()}catch{}try{e==="collect"?(P=(await Q({action:"collect"}))?.collected||null,!v&&c===ee&&k==="collect"&&(Z(),t.panelBody.querySelector("input, select, button")?.focus?.())):(D=(await Q({action:"inspect"}))?.page||null,!v&&c===ee&&k==="save"&&(pe(),t.panelBody.querySelector("input, select, button")?.focus?.()))}catch{!v&&c===ee&&k===e&&(e==="collect"?(P=null,Z()):(D=null,pe()))}}}const M=xt(t.startScreen,{onNavigate:e=>{ue(e)},onReturnToPage:()=>{E().url&&(ce().currentItem&&De(),fe=!1,g=!1,R(E()),i(!0))},onOpenAddUrl:e=>{j("save",{custom:!0,trigger:e})},onPinUrl:async e=>{const a=await xe(e);!v&&Array.isArray(a?.bookmarks)&&(F=a.bookmarks,N())},onUnpinBookmark:async e=>{const a=await Ge(e);v||(F=a,N())},onRestoreDefaults:async()=>{const e=await je();v||(F=e,N())},onOpenLibraryFavorites:e=>{y.openFavorites?.(e||"")},getBookmarks:()=>F,getBrowserState:E});t.back.addEventListener("click",()=>{Q({action:"back"}).catch(()=>{})}),t.forward.addEventListener("click",()=>{Q({action:"forward"}).catch(()=>{})}),t.reload.addEventListener("click",()=>{const e=E().loading?"stop":"reload";Q({action:e}).catch(()=>{})});function Be(){v||(V({restoreFocus:!1}),fe=!0,g=!0,M.render(),R(E()),i(!0))}Me=Be,t.home.addEventListener("click",Be),t.addressForm.addEventListener("submit",e=>{e.preventDefault(),ue(t.addressInput.value)}),t.adblock.addEventListener("click",()=>{const e=E().adblock===!1;Q({action:"adblock",enabled:e}).catch(()=>{})}),t.collectOpen.addEventListener("click",()=>{j("collect")}),t.saveOpen.addEventListener("click",()=>{const e=E();j("save",{custom:g||!e.url})}),t.moreOpen.addEventListener("click",()=>{j("more")}),t.panelClose.addEventListener("click",V);let me=!1;t.panelOverlay.addEventListener("pointerdown",e=>{me=e.target!==t.panelOverlay}),t.panelOverlay.addEventListener("mousedown",e=>{me=e.target!==t.panelOverlay}),t.panelOverlay.addEventListener("click",e=>{const a=me;me=!1,e.target===t.panelOverlay&&!a&&V()});const Ce=async e=>{if(v)return;const a=e.target.closest('[data-act="pin-current"]');if(a){const u=E();if(g||!u.url){j("save",{custom:!0,trigger:a});return}const s=Ve(u.url);if(!s)return;try{const d=await xe({title:u.title||ie(s),url:s,artwork:u.artwork||u.favicon||"",category:"Web"});!v&&Array.isArray(d?.bookmarks)&&(F=d.bookmarks,N(),U(`Pinned "${d.bookmark?.title||ie(s)}" to top shortcuts bar.`))}catch(d){U(d?.message||"Could not pin page.",!0)}return}const l=e.target.closest("[data-bm-url]");if(l){ue(l.dataset.bmUrl);return}const c=e.target.closest("[data-bm-remove]");if(c){const u=c.dataset.bmRemove;Ge(u).then(s=>{v||(F=s,N())}).catch(()=>{})}};t.bookmarksBar.addEventListener("click",Ce);const Le=e=>{v||!k||e.key==="Escape"&&(e.preventDefault(),V())};document.addEventListener("keydown",Le);const x=()=>i();window.addEventListener("resize",x);let we=null;typeof ResizeObserver=="function"&&(we=new ResizeObserver(()=>i()),we.observe(t.viewport));let K=null;if(typeof MutationObserver=="function"&&document.body){const e=new WeakSet,a=()=>{for(const u of document.body.children||[])e.has(u)||u.matches?.(".drop-hint, .persistence-notice, .favorite-undo-toast, .category-menu")&&(e.add(u),K.observe(u,{attributes:!0,attributeFilter:["hidden"]}))};K=new MutationObserver(()=>{a(),te()}),K.observe(document.body,{childList:!0});const l=document.getElementById("modal-host");l&&K.observe(l,{childList:!0});const c=document.getElementById("app");c&&K.observe(c,{attributes:!0,attributeFilter:["class"]}),a()}const o=()=>te();document.addEventListener("toggle",o,!0);const p=qt(t.panelBody),f=$t(e=>R(e)),w=Se("favorites-change",()=>{v||(de(),g&&M.render())}),h=Se(ht,()=>{v||g&&M.render()}),n=Se("mode-change",e=>{e!=="browser"&&b()});function b(){v||(v=!0,ee+=1,Y?.abort(),Y=null,he=null,Ae=null,Me=null,M.destroy(),We(!1),p(),f(),w(),h(),n(),t.bookmarksBar.removeEventListener("click",Ce),document.removeEventListener("keydown",Le),window.removeEventListener("resize",x),document.removeEventListener("toggle",o,!0),we?.disconnect(),K?.disconnect(),Q({action:"bounds",left:0,top:0,width:0,height:0,viewport_w:0,viewport_h:0,visible:!1}).catch(()=>{}))}Ae=b,We(!0),te(),Ct().then(e=>{v||(F=e,N())}).catch(()=>{}),Bt().then(e=>{v||(y?.url?(fe=!1,g=!1,R(e),ue(y.url)):e.url&&!fe?(g=!1,R(e),i(!0)):(g=!0,M.render(),R(e),i(!0)))}).catch(()=>{v||(g=!0,M.render(),R(E()),i(!0))})}export{qt as bindFullscreenButtons,Rt as renderBrowser};
