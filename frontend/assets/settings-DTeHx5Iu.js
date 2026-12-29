import{A as Vt,Ac as Ot,Ai as zt,Bi as Bt,Cc as at,Cr as De,Dc as jt,Ea as Ht,Ec as Wt,En as Gt,Ja as Kt,Ji as Yt,K as Zt,Ka as Pe,Li as ht,Mi as Qt,Oc as Xt,Qr as Jt,Sr as ea,Tc as ta,V as Y,Y as ve,Ya as mt,Z as aa,_ as ie,ai as na,bc as sa,d as Ve,fa as bt,fn as ra,ii as ia,jc as oa,kc as la,mn as ca,n as da,o as pa,p as ua,pn as fa,q as ha,qa as ma,r as ba,s as ga,t as va,ta as ya,va as Oe,wc as ka,wr as wa,x as Sa,xc as Ca,za as _a}from"./state-BXvIqdSM.js";import{Cn as gt,En as vt,Sn as xa,Tn as La,_ as Ea,b as yt,d as kt,f as Ne,g as Ta,h as wt,i as Pa,m as St,p as Ct,v as qa,wn as Ma,x as ze,xn as $a,y as Aa}from"./index-CoaUSPp5.js";import{a as Ia,i as Fa,m as _t,p as Na,r as Ua,u as Ra}from"./layout-config-DeVmysjg.js";import{b as nt,d as Da,n as st,u as Va,x as Oa,y as rt}from"./tuner-background-BVFn9568.js";import{n as xt}from"./sources-DJzwxVmu.js";import{C as it,b as ot,y as lt}from"./stream-quality-BCS7UeAR.js";import{_ as za,g as Ba,j as ja,m as Ha,o as Wa,t as Ga,u as Ka,z as ct}from"./mpv-client-Cl5McNIW.js";import{t as Ya}from"./shader-packs-panel-CG79pHF-.js";import{r as pe}from"./capture-client-BPw1htjK.js";import{t as Za}from"./item-model-CIm2N40l.js";import{Cn as Qa,en as Xa,sn as Ja}from"./visualizer-settings-Qh3tC7KL.js";function en(){return{appearance:`
        <section>
          <h3>Appearance</h3>
          <div class="row">
            <div>
              <label for="settings-theme">Theme</label>
              <span class="description">Updates immediately. System follows Windows dark/light mode.</span>
            </div>
            <select id="settings-theme" data-field="theme">
              ${Gt.map(({id:e,label:a})=>`<option value="${e}">${a}</option>`).join("")}
            </select>
          </div>
          <fieldset class="settings-tabs-shown">
            <legend>Layout &amp; Tabs</legend>
            <div class="row settings-layout-row">
              <label for="settings-layout-preset">Layout preset</label>
              <select id="settings-layout-preset">
                ${Object.entries(Ua).map(([e,a])=>`<option value="${e}">${a.label}</option>`).join("")}
                <option value="custom" disabled hidden>Custom</option>
              </select>
              <button class="btn" type="button" data-act="edit-layout" aria-keyshortcuts="Control+Shift+L">Edit Layout…</button>
            </div>
          </fieldset>
          <div class="row">
            <div>
              <label for="settings-default-mode">Default mode on launch</label>
              <span class="description">If the chosen tab is hidden, World Media opens the first visible tab.</span>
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
              ${da.map(e=>`<option value="${e}">${ba[e]}</option>`).join("")}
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
              ${ra.map(e=>`<option value="${e}">${fa[e]}</option>`).join("")}
            </select>
          </div>
          ${`<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${st.label}</label>
              <span class="description">${st.description}</span>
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
            ${Object.entries(Na).map(([e,a])=>`
              <div class="row">
                <label for="settings-tab-${e}">${a}</label>
                <input id="settings-tab-${e}" type="checkbox" role="switch" class="switch" data-show-tab="${e}"${e==="library"?" disabled":""} />
              </div>
            `).join("")}
          </fieldset>
        </section>`}}function tn(e,a,n){const t=e.querySelector('select[data-field="theme"]');t.value=a.settings.theme,t.addEventListener("change",()=>Y({theme:t.value}));const r=e.querySelector('select[data-field="defaultMode"]');r.addEventListener("change",()=>Y({defaultMode:r.value}));const l=e.querySelector("#settings-layout-preset");l.addEventListener("change",()=>Y({uiLayout:Ia(l.value,ie().settings.uiLayout)})),e.querySelector('[data-act="edit-layout"]').addEventListener("click",()=>{n(),Ve("edit-layout")});const i=e.querySelector('select[data-field="libraryCardSize"]');i.value=Vt(a.settings.libraryCardSize),i.addEventListener("change",()=>Y({libraryCardSize:i.value}));const o=e.querySelector('input[data-field="hideFavoriteMoveButtons"]');o.checked=a.settings.hideFavoriteMoveButtons===!0,o.addEventListener("change",()=>Y({hideFavoriteMoveButtons:o.checked}));const d=e.querySelector('select[data-field="tunerCardSize"]');d.value=ca(a.settings.tunerCardSize),d.addEventListener("change",()=>Y({tunerCardSize:d.value}));const c=e.querySelectorAll("input[data-show-tab]"),m=e.querySelector('[data-act="processor-about"]');let u;function g(S){const C=S.uiLayout,P=Fa(S),x=C.customized?P:["library","tuner","computer"];!x.includes(S.defaultMode)&&P.includes(S.defaultMode)&&x.push(S.defaultMode),u!==x.join()&&(r.replaceChildren(...x.map($=>{const F=e.ownerDocument.createElement("option");return F.value=$,F.textContent=Ra($),F})),u=x.join()),r.value=x.includes(S.defaultMode)?S.defaultMode:x[0],l.querySelector('option[value="custom"]').hidden=C.preset!=="custom",l.value=C.preset;for(const $ of c){const F=$.dataset.showTab;$.checked=P.includes(F),$.disabled=C.customized?$.checked&&P.length===1:F==="library"}m.hidden=!_t("about",S)}g(a.settings);for(const S of c)S.addEventListener("change",()=>Y({tabsShown:{...ie().settings.tabsShown,[S.dataset.showTab]:S.checked}}));const k=ve("settings-change",g),q=e.querySelector('input[data-field="tunerVisualizerBackground"]');let N=null;q&&(q.checked=a.settings.tunerVisualizerBackground===!0,q.addEventListener("change",()=>Y({tunerVisualizerBackground:q.checked})),N=ve("settings-change",S=>{q.checked=S.tunerVisualizerBackground===!0}));const w=e.querySelector('input[data-field="soundMeter"]');w.checked=a.settings.soundMeter!==!1,w.addEventListener("change",()=>Y({soundMeter:w.checked}));const v=e.querySelector('input[data-field="showTechnicalDetails"]');return v.checked=a.settings.showTechnicalDetails===!0,v.addEventListener("change",()=>Y({showTechnicalDetails:v.checked})),{unsubscribeTunerVisualizer:N,unsubscribeTabControls:k}}var an="Low keeps the app easy on the computer and is the default. Balanced and High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.",nn="The limit is from 2% to 80%.",sn=5e3,rn=Object.freeze({light:"Used at Balanced and High. Low steers by smoothness only, as always.",balanced:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap.",high:"The app steers the Visualizer to stay under this share; it is a target, not a hard cap. High can make the fans louder and the battery last less."});function on(e,a,{save:n=Y,openAbout:t=ln,setTimer:r=(i,o)=>setTimeout(i,o),clearTimer:l=i=>clearTimeout(i)}={}){const i=e.querySelector('select[data-field="processorUse"]'),o=e.querySelector('input[data-field="processorLimit"]'),d=e.querySelector("[data-processor-limit-hint]"),c=e.querySelector("[data-processor-limit-hints]"),m=e.querySelector("[data-processor-limit-note]");let u=null;const g=()=>{u!==null&&l(u),u=null,c?.classList?.remove("is-noting"),m&&(m.textContent="")},k=()=>{m&&(u!==null&&l(u),c?.classList?.add("is-noting"),m.textContent=nn,u=r(()=>{u=null,g()},sn))};if(!i||!o)return;let q={processorUse:nt(a?.processorUse),processorLimit:rt(a?.processorLimit)};const N=()=>{const w=Oa(q);i.value=w.level,o.value=String(w.limit),o.disabled=!w.readsUse,d&&(d.textContent=rn[w.level])};N(),i.addEventListener("change",()=>{q={processorUse:nt(i.value),processorLimit:null},g(),n(q),N()}),o.addEventListener("change",()=>{const w=String(o.value??"").trim()===""?NaN:Number(o.value);Number.isFinite(w)&&(w<2||w>80)?k():g(),q={...q,processorLimit:rt(o.value)},n({processorLimit:q.processorLimit}),N()}),e.querySelector('[data-act="processor-about"]')?.addEventListener("click",w=>{w.preventDefault(),t(e)})}function ln(e){_t("about",ie().settings)&&((e.closest?.("[data-settings-modal]")||e).querySelector?.('[data-act="close"]')?.click(),document.querySelector('.mode-btn[data-mode="about"]')?.click(),cn())}function dt(e){e?.scrollIntoView?.({block:"start"}),e?.focus?.({preventScroll:!0})}function cn(){const e=document.getElementById("about-processor-use");if(e){dt(e);return}const a=document.getElementById("view-host");if(!a||typeof MutationObserver!="function")return;let n=0;const t=new MutationObserver(()=>{const l=document.getElementById("about-processor-use");l&&(r(),dt(l))});function r(){t.disconnect(),clearTimeout(n)}t.observe(a,{childList:!0,subtree:!0}),n=setTimeout(r,3e3)}function dn(){return{playback:`
        <section>
          <h3>Playback</h3>
          <div class="row">
            <div>
              <label for="settings-skip-buttons">10-second skip buttons in player bar</label>
              <span class="description" id="settings-skip-buttons-hint">Show -10s and +10s together after Stop for seekable audio, video, and Browser media.</span>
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
              ${Object.entries(Jt).map(([e,a])=>`<option value="${e}">${a}</option>`).join("")}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({length:25},(e,a)=>{const n=-12+a;return`<option value="${n}">${n>0?"+":""}${n} dB</option>`}).join("")}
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
        </section>`,processor:`
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${an}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${Da.map(e=>`<option value="${e}">${Va[e]}</option>`).join("")}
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
        </section>`}}function pn(e,a){const n=e.querySelector('[data-field="browserVideoFullscreen"]');n?.addEventListener("change",()=>Y({browserVideoFullscreen:n.value}));const t=e.querySelector('input[data-field="showSkipButtons"]');t?.addEventListener("change",()=>Y({showSkipButtons:t.checked}));const r=e.querySelector('input[data-field="showVideoFlipButton"]');r?.addEventListener("change",()=>Y({showVideoFlipButton:r.checked}));const l=e.querySelector('input[data-field="keepMonitorAwake"]');l?.addEventListener("change",()=>Y({keepMonitorAwake:l.checked}));const i=e.querySelector('input[data-field="sleepTimerTurnOffMonitor"]');i?.addEventListener("change",()=>Y({sleepTimerTurnOffMonitor:i.checked}));const o=e.querySelector('[data-field="volumeLevelling"]'),d=e.querySelector('[data-field="levellingPreamp"]'),c=e.querySelector("[data-levelling-preamp]"),m=e.querySelector("#night-mode"),u=e.querySelector("#night-schedule"),g=e.querySelector("#night-start"),k=e.querySelector("#night-end");m.addEventListener("change",()=>Y(Ca(ie().settings,m.checked))),u.addEventListener("change",()=>Y({loudnessScheduleEnabled:u.checked,loudnessOverrideUntil:0}));for(const[v,S]of[[g,"loudnessScheduleStart"],[k,"loudnessScheduleEnd"]])v.addEventListener("change",()=>Y({[S]:v.value,loudnessOverrideUntil:0}));const q=ve("loudness-change",v=>{m.checked=v});function N(v){n&&(n.value=v.browserVideoFullscreen),l&&(l.checked=v.keepMonitorAwake!==!1),t&&(t.checked=v.showSkipButtons!==!1),r&&(r.checked=v.showVideoFlipButton!==!1),i&&(i.checked=v.sleepTimerTurnOffMonitor===!0),m.checked=sa(v).enabled,u.checked=v.loudnessScheduleEnabled,g.value=v.loudnessScheduleStart,k.value=v.loudnessScheduleEnd,g.disabled=k.disabled=!u.checked,o.value=ia(v),d.value=String(na(v)),c.hidden=o.value==="off"}N(a.settings);const w=ve("settings-change",N);return o.addEventListener("change",()=>Y({volumeLevelling:o.value})),d.addEventListener("change",()=>Y({levellingPreamp:Number(d.value)})),on(e,a.settings),{unsubscribePlayback:w,unsubscribeNight:q}}function un(e){let a=!1;const n=e.querySelector("[data-computer-lock-status]"),t=e.querySelector('[data-act="computer-lock-set"]'),r=e.querySelector('[data-act="computer-lock-now"]'),l=e.querySelector('[data-act="computer-lock-unlock"]'),i=e.querySelector('[data-act="computer-lock-change"]'),o=e.querySelector('[data-act="computer-lock-remove"]'),d=e.querySelector("[data-computer-lock-form]"),c=d?.querySelector('[data-role="lock-current"]'),m=d?.querySelector('[data-role="lock-next"]'),u=d?.querySelector('[data-role="lock-confirm"]'),g=d?.querySelector('[data-role="lock-feedback"]'),k=d?.querySelector('[data-role="lock-save"]'),q=d?.querySelector('[data-act="computer-lock-cancel"]');let N="",w=0;const v={set:"Save lock",change:"Update lock",remove:"Remove lock",unlock:"Unlock"};function S(){w++,k&&(k.disabled=!1),N="",d&&(d.hidden=!0,c&&(c.value=""),m&&(m.value=""),u&&(u.value=""),g&&(g.textContent=""))}function C(F){if(!d||k?.disabled)return;w++,N=F,d.hidden=!1,c&&(c.value="",c.hidden=F==="set");const L=F==="set"||F==="change";m&&(m.value="",m.hidden=!L),u&&(u.value="",u.hidden=!L),k&&(k.textContent=v[F]),g&&(g.textContent=""),(F==="set"?m:c)?.focus?.()}function P(F=ie().settings){if(!n)return;const L=ta(F),T=Wt(F);n.textContent=L?T?"Enabled (Locked). Unlock here or in the Computer tab.":"Enabled (Unlocked for this session).":"Off. Require a PIN or password to open or play files in the Computer tab.",t&&(t.hidden=L),r&&(r.hidden=!L||T),l&&(l.hidden=!L||!T),i&&(i.hidden=!L),o&&(o.hidden=!L)}t?.addEventListener("click",()=>C("set")),l?.addEventListener("click",()=>C("unlock")),i?.addEventListener("click",()=>C("change")),o?.addEventListener("click",()=>C("remove")),q?.addEventListener("click",S),r?.addEventListener("click",()=>{S(),jt()}),d?.addEventListener("submit",async F=>{if(F.preventDefault(),a||!N||!k||k.disabled)return;k.disabled=!0;const L=N,T=w,j=ie().settings.computerMediaLock,K=j?.hash,h=()=>a||T!==w||K!==ie().settings.computerMediaLock?.hash;if(L==="set"&&K){S();return}g&&(g.textContent="");try{if(L!=="set"){const A=c?.value||"",z=L==="unlock"?await la(A,()=>ie().settings,{shouldCommit:()=>!a&&N==="unlock"&&T===w}):await oa(A,j);if(h())return;if(!z){g&&(g.textContent=L==="unlock"?"Incorrect PIN or password.":"Current PIN or password is incorrect."),c?.focus?.();return}if(L==="unlock"){S();return}}let M=null;if(L!=="remove"){const A=m?.value||"",z=Ot(A);if(z){g&&(g.textContent=z),m?.focus?.();return}if(A!==(u?.value||"")){g&&(g.textContent="Entries do not match."),u?.focus?.();return}if(M=await ka(A),h())return}Xt(M,{silent:!0}),Y({computerMediaLock:M}),Ve(at,{locked:!1}),S()}catch(M){!h()&&g&&(g.textContent=M?.message||"Could not save PIN or password.")}finally{!a&&T===w&&(k.disabled=!1)}}),P();const x=ve(at,({locked:F}={})=>{F&&N&&S(),P()}),$=ve("settings-change",F=>P(F));return()=>{a=!0,w++,x(),$()}}var fn={listed:"starts with the best listed stream and tries the next if it fails or is slow to start.",auto:"does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.",off:"tries the first two listed streams together and plays whichever answers first."};function hn(){return{content:`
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
                  ${lt.map(e=>`<li><strong>${ot[e]}</strong>: ${fn[e]}</li>`).join("")}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${lt.map(e=>`<option value="${e}">${ot[e]}</option>`).join("")}
            </select>
          </div>
        </section>`,sources:`
        <section>
          <h3>Sources</h3>
          ${xt.map(e=>`
            <div class="row">
              <div>
                <label for="src-${e.id}">${e.displayName}</label>
                <span class="description">${e.description} ${e.capabilities.join(" · ")}.</span>
              </div>
              <input id="src-${e.id}" type="checkbox" class="switch" data-source="${e.id}" />
            </div>
          `).join("")}
        </section>`}}function mn(e,a){const n=e.querySelector('select[data-field="bestStreamMode"]');n.value=it(a.settings),n.addEventListener("change",()=>Y({bestStreamMode:it({bestStreamMode:n.value})}));const t=e.querySelector('input[data-field="showExplicitContent"]');t.checked=a.settings.showExplicitContent===!0,t.addEventListener("change",()=>Zt(t.checked));const r=un(e);for(const l of e.querySelectorAll("input[data-source]"))l.checked=a.settings.enabledSources[l.dataset.source]!==!1,l.addEventListener("change",()=>ha(l.dataset.source,l.checked));return r}var bn="Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.",gn="Embedded MPV activates in the Windows desktop app.";function vn(){return`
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
            <span class="description" data-mpv-note hidden>${gn}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${bn}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`}function re(e){return e?.installing===!0||e?.state==="installing"}function Lt(e,a,n,t){e&&(e.hidden=!n,e.setAttribute("aria-valuenow",String(t))),a&&(a.style.width=t+"%")}function Et(e,a,n,t,r,l){const i=()=>re(t())||["ready","checking"].includes(t()?.state);a.addEventListener("click",()=>{!a.disabled&&!i()&&r()},l);function o(d=!1){a.textContent=t()?.state==="ready"?e+" installed":"Install "+e,a.disabled=d||i(),n&&(n.disabled=a.disabled)}return o(!0),o}function yn(e,{isDisposed:a=()=>!1,onStatus:n}={}){const t=new AbortController,r=()=>t.signal.aborted||a(),l=e.querySelector("[data-mpv-summary]"),i=e.querySelector("[data-mpv-state]"),o=e.querySelector("[data-mpv-detail]"),d=e.querySelector("[data-mpv-progress]"),c=e.querySelector("[data-mpv-progress-bar]"),m=e.querySelector("[data-mpv-destination]"),u=e.querySelector('[data-act="mpv-install"]'),g=e.querySelector('[data-act="mpv-cancel"]'),k=e.querySelector('[data-act="mpv-remove"]'),q=e.querySelector("[data-mpv-note]"),N=e.querySelector('input[data-field="useMpvForLocalVideo"]');if(!i||!u||!N)return{destroy(){}};let w=0,v=null,S=0,C=!1;function P(h){return Math.max(0,Math.min(100,Math.round((Number(h?.progress)||0)*100)))}function x(h){if(r())return;v=h,n?.(h);const M=re(h),A=h?.cancel_requested===!0,z=h?.state==="error";let b="MPV not installed",V="missing";if(h?.state==="ready"?(b=h.version?`MPV installed (${h.version})`:"MPV installed",V="ready"):M?(b=A?"Cancelling MPV installation...":`Installing MPV (${P(h)}%)...`,V="installing"):h?.state==="cancelled"?(b="MPV installation cancelled",V="cancelled"):z&&(b=h.error?.message||h.actionable_reason||"MPV could not be installed.",V="error"),i.textContent!==b&&(i.textContent=b),i.dataset.state=V,l){const E=A?"Cancelling MPV installation...":M?"Downloading the official Windows x86_64 build.":h?.state==="ready"?"MPV is ready for local video.":b;l.textContent!==E&&(l.textContent=E)}o&&(o.textContent=[h?.version,h?.mpv_path].filter(Boolean).join(" | ")),Lt(d,c,M,P(h)),$(),q&&(q.hidden=h?.embedded_supported!==!1),M&&!C&&T()}function $(){const h=re(v);K(C),g&&(g.hidden=!h,g.disabled=C||v?.cancel_requested===!0),k&&(k.disabled=C||h||v?.managed!==!0||v?.state!=="ready"),m&&v?.state==="ready"&&v.managed&&["portable","user"].includes(v.source)&&(m.value=v.source)}function F(h){if(r())return;$(),re(v)&&!C&&T();const M=h?.message||"MPV status could not be checked.";l&&(l.textContent=M),v?.state!=="ready"&&(i.textContent=M,i.dataset.state="error")}async function L(h=!1){if(C&&!h)return;const M=++S;clearTimeout(w),w=0;try{const A=await Ka();!r()&&M===S&&x(A)}catch(A){const z=Wa();!r()&&M===S&&(!v&&z&&!h?x(z):F(A))}}function T(){clearTimeout(w),r()||(w=setTimeout(L,750))}async function j(h){if(!(C||r())){C=!0,++S,clearTimeout(w),$();try{const M=await h();M&&x({embedded_supported:v?.embedded_supported,...M}),await L(!0)}catch(M){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(M?.code)?await L(!0):F(M)}finally{C=!1,r()||($(),re(v)&&T())}}}N.checked=ie().settings.useMpvForLocalVideo!==!1,N.addEventListener("change",()=>Y({useMpvForLocalVideo:N.checked}),{signal:t.signal});const K=Et("MPV",u,m,()=>v,()=>{const h=m?.value==="user"?"user":"portable";j(()=>Ha(h))},{signal:t.signal});return g?.addEventListener("click",()=>{re(v)&&!g.disabled&&j(()=>Ga())},{signal:t.signal}),k?.addEventListener("click",()=>{k.disabled||v?.managed!==!0||v.state!=="ready"||j(async()=>{const h=await Ba(v.source);return Ve("mpv-removed"),h})},{signal:t.signal}),L(),{refresh:L,destroy(){t.abort(),clearTimeout(w),w=0}}}function kn(){return{server:`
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
              Managed install: <strong>${Ct}</strong> from
              <a href="https://github.com/${Ne}" target="_blank" rel="noreferrer">${Ne}</a>
              (${kt}). This GPL build is downloaded only after confirmation, verified against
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
        ${vn()}`}}function wn(e,a){const n=e.querySelector('input[data-field="recordingEnabled"]');n.checked=a.settings.recordingEnabled!==!1;const t=e.querySelector('select[data-field="recordingQuality"]');t.value=a.settings.recordingQuality,t.disabled=!n.checked,n.addEventListener("change",()=>{t.disabled=!n.checked,Y({recordingEnabled:n.checked})}),t.addEventListener("change",()=>Y({recordingQuality:t.value}));const r=e.querySelector("[data-ffmpeg-destination]"),l=e.querySelector("[data-ffmpeg-summary]"),i=e.querySelector("[data-ffmpeg-state]"),o=e.querySelector("[data-ffmpeg-detail]"),d=e.querySelector("[data-ffmpeg-progress]"),c=e.querySelector("[data-ffmpeg-progress-bar]"),m=e.querySelector('[data-act="ffmpeg-install"]'),u=e.querySelector('[data-act="ffmpeg-repair"]'),g=e.querySelector('[data-act="ffmpeg-cancel"]'),k=e.querySelector('[data-act="ffmpeg-remove"]'),q=e.querySelector("[data-ffmpeg-destination-note]"),N=e.querySelector("[data-runtime-portable]"),w=e.querySelector("[data-runtime-downloads]"),v=e.querySelector("[data-runtime-tools]"),S=e.querySelector("[data-runtime-writable]"),C=e.querySelector('[data-act="open-downloads"]'),P=e.querySelector("#settings-server-port"),x=e.querySelector('[data-act="save-server-port"]'),$=e.querySelector("[data-server-port-status]");let F=0,L=0,T=null,j=!1,K=null,h=!1;const M=yn(e,{isDisposed:()=>h,onStatus:p=>K?.setMpvStatus(p)});function A(){return r.value}function z(p){const R=A()==="portable"?"the tools folder next to World Media":"your LocalAppData WorldMediaWindows tools folder";return`${p} ${Ct} from ${Ne}?

Download size: ${kt}.
Destination: ${R}.
License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.`}function b(p){if(h)return;window.clearTimeout(F),T=p;const R=re(p),_=p.cancel_requested===!0,U=_&&p.state!=="ready"?"Cancelling":p.state.charAt(0).toUpperCase()+p.state.slice(1);i.textContent!==U&&(i.textContent=U),i.dataset.state=p.state,l.textContent=_?"Cancelling FFmpeg installation...":R&&p.state==="ready"?"Downloading a managed FFmpeg replacement.":p.state==="ready"?`${p.source} toolchain is ready for recording.`:p.error?.message||p.actionable_reason||"A capable FFmpeg toolchain is not available.",o.textContent=[p.version,p.ffmpeg_path].filter(Boolean).join(" | "),Lt(d,c,R,Math.round((p.progress||0)*100)),V(),K?.setFfmpegStatus(p),R&&!j&&G()}function V(){const p=T,R=re(p);H(j),u.hidden=R||!["error","cancelled"].includes(p?.state),u.disabled=j||u.hidden,g.hidden=!R,g.disabled=j||p?.cancel_requested===!0,k.hidden=p?.state!=="ready"||!p.managed||!["portable","LocalAppData"].includes(p.source),k.disabled=j||R||k.hidden,k.hidden||(r.value=p.source)}function E(p){h||(V(),re(T)&&!j&&G(),T?.state!=="ready"&&(i.textContent="Unavailable",i.dataset.state="error"),l.textContent=p?.message||"FFmpeg status could not be checked.")}async function I(p=!1){if(j&&!p)return;const R=++L;window.clearTimeout(F);try{const _=await wt();!h&&R===L&&b(_)}catch(_){!h&&R===L&&E(_)}}function G(){window.clearTimeout(F),h||(F=window.setTimeout(I,750))}async function W(p){if(!(j||h)){j=!0,++L,window.clearTimeout(F),V();try{const R=await p();h||b(R)}catch(R){["NO_ACTIVE_INSTALL","INSTALL_ACTIVE"].includes(R?.code)?await I(!0):h||E(R)}finally{j=!1,h||(V(),re(T)&&G())}}}const H=Et("FFmpeg",m,r,()=>T,()=>{confirm(z("Install"))&&W(()=>yt(A()))});return u.addEventListener("click",()=>{u.disabled||u.hidden||confirm(z("Repair"))&&W(()=>qa(A()))}),g.addEventListener("click",()=>{re(T)&&!g.disabled&&W(()=>St())}),k.addEventListener("click",()=>{const p=T?.source;!k.disabled&&!k.hidden&&confirm(`Remove only the managed FFmpeg copy from ${p}?`)&&(r.value=p,W(()=>Ea(p)))}),x.addEventListener("click",async()=>{const p=Number(P.value);if(!Number.isInteger(p)||p<1024||p>65535){$.textContent="Enter a whole port number from 1024 through 65535.",$.dataset.state="error",P.focus();return}x.disabled=!0,$.textContent="Saving your profile and local server port…",$.dataset.state="checking";const R=mt();try{await ma();const _=await Aa(p),U=Number(_?.next_launch_port);P.value=Number.isInteger(U)?String(U):String(p),$.textContent=`Saved port ${P.value}. Restart World Media to use it.`,$.dataset.state="ready"}catch(_){$.textContent=_?.message||"Local server port could not be saved.",$.dataset.state="error"}finally{R(),h||(x.disabled=!1)}}),Ta().then(p=>{if(h)return;N.textContent=p.portable_root,w.textContent=p.downloads_root,v.textContent=p.tools_root,S.textContent=p.portable_writable?"Portable writable":"Portable read-only",S.dataset.state=p.portable_writable?"ready":"error";const R=Number.isInteger(p.server_port)?p.server_port:null,_=Number.isInteger(p.next_launch_port)?p.next_launch_port:null;_&&(P.value=String(_)),R&&_?($.textContent=R===_?`Using local port ${R}.`:`Using local port ${R}; port ${_} is saved for next launch.`,$.dataset.state="ready"):($.textContent="Local server port unavailable.",$.dataset.state="error"),p.portable_writable?q.textContent="Portable is writable. You may explicitly choose LocalAppData instead.":(T?.state!=="ready"&&!j&&!re(T)&&(r.value="LocalAppData"),q.textContent="The portable location may be read-only. LocalAppData is available.")}).catch(()=>{h||(N.textContent="Unavailable",w.textContent="Unavailable",v.textContent="Unavailable",S.textContent="Runtime status unavailable",S.dataset.state="error",q.textContent="Choose a destination; writability is verified before download.",$.textContent="Local server port unavailable.",$.dataset.state="error")}),C.addEventListener("click",async()=>{C.disabled=!0;try{if(await ze(),h)return;S.textContent="Downloads folder opened",S.dataset.state="ready"}catch(p){if(h)return;S.textContent=p?.message||"Downloads folder could not be opened",S.dataset.state="error"}finally{h||(C.disabled=!1)}}),I(),{selectedDestination:A,refreshToolStatus:I,refreshMpv:()=>M.refresh?.(),connectPrecache(p){K=p,T&&K.setFfmpegStatus(T)},destroy(){h=!0,window.clearTimeout(F),M.destroy()}}}async function Tt(e,{ensurePlaylists:a=!1}={}){return a&&await Oe(e),!ie().favorites.length&&!bt().length?{}:(Yt().loaded||await ht({request:e}),Bt())}async function Sn(e,a=pe){const n=e.include_images!==!1&&await Tt(a,{ensurePlaylists:e.playlist_ids?.length!==0});return a("/api/v1/packs/export",{method:"POST",body:n&&Object.keys(n).length?{...e,picture_keys:n}:e})}function Cn(e){const a=e.needs_url===!0,n=a?"":new URL(e.stream_url).pathname.toLowerCase(),t=["radio","audio"].includes(e.type);return{id:e.id,title:e.title,source:e.source,type:e.type,stream_url:e.stream_url,content_rating:e.content_rating,stream_kind:a?"":Za(n,t?"audio":"video"),delivery:e.delivery||(["radio","tv"].includes(e.type)?"live":"on-demand"),...a&&{needsUrl:!0,streamUrl:""},_extra:{artworkUrl:e.artwork_url,playlistName:e.playlist_name,backupStreamUrls:e.backup_urls}}}function pt(e){if(!e.ok)throw new Error(e.error);return e}function _n(e,a){const n=new Set(ie().favorites.map(c=>c.id)),t=[],r=[],l=[];for(const c of e.favorites){const m=c.destination_id;if(!m)throw new Error("The pack is missing a destination favorite ID.");n.has(m)||(t.push(Cn({...c,id:m})),n.add(m)),r.push([m,c.categories]),l.push([m,e.favorite_names?.[c.id]||c.custom_name])}const i=pa(t,{allOrNothing:!0});if(i.failed||i.leftOut||i.refused)throw new Error("Could not add the pack favorites. Check available storage and the favorite limit, then retry.");a.favorites=i.added,a.placeholders=t.filter(c=>c.needsUrl).length,a.favorites_skipped=e.favorites.length-i.added;const o=new Set(e.categories);for(const[,c]of r)for(const m of c)o.add(m);const d=pt(ja(o,r));a.categories=d.added,a.categories_skipped=d.skipped,a.names_skipped=pt(za(l)).skipped}async function xn(e,a=pe){if(!e||!/\.zip$/i.test(e.name))throw new Error("Choose a media pack .zip file.");if(!e.size)throw new Error("The chosen ZIP file is empty.");if(e.size>33554432)throw new Error("Choose a ZIP up to 32 MiB.");if(!ua())throw new Error("Your saved favorites must finish loading before importing a pack.");const[n,t]=await Promise.all([Pa(e),Tt(a)]),{names:r}=ya(),l=ie().favorites.filter(c=>!Sa(c)).map(c=>({id:c.id,title:c.title,stream_url:c.stream_url||c.streamUrl,effective_main:_a(c).main,custom_name:r.get(c.id)||c.custom_name||""}));let i,o;const d=[];try{i=await a("/api/v1/packs/import",{method:"POST",body:{data:n,local_favorites:l,picture_keys:t,favorite_room:Math.max(0,va-l.length)}}),o={...i.summary,favorites:0,placeholders:0,categories:0},_n(i,o)}catch(c){d.push(c?.message||"Media pack import failed.")}finally{const[c,m]=await Promise.allSettled([Oe(a,{refresh:!0}),ht({request:a,afterCurrent:!0})]);c.status==="rejected"&&d.push("Could not refresh playlists."),m.status==="rejected"?d.push("Could not refresh station images."):m.value?.problem&&d.push("Could not refresh station images: "+m.value.problem),o&&Kt()}if(d.length){const c=o?qt({...i,summary:o}).replace(/\.?$/,". "):"";throw new Error(c+d.join(" "))}return{...i,placeholders:o.placeholders,summary:o}}var ne=(e,a,n=a+"s")=>e+" "+(e===1?a:n);function Pt(e,a=!1){if(!e)return"";const n=[[e.playlists,"playlist"],[e.favorites,"favorite"],[e.categories,"category","categories"],[e.images,"image"]].filter(([t])=>t>0).map(t=>ne(...t));return n.length?(a?" Added ":" Included ")+n.join(", ")+".":a?" No new items were added.":" No items were included."}function qt({name:e,summary:a}){return'Imported "'+e+'".'+Pt(a,!0)}function Ln(e,a){return a?"Private transfer only. Do not share this pack.":e.token_streams?'For a backup on your own devices, select "Include stream links with access tokens".':""}function En(e,a,n){const{summary:t={},playlist_results:r=[]}=a,l=[];function i(u,g){const k=document.createElement("li");k.className="is-"+u,k.textContent=g,l.push(k)}const o=t.placeholders??a.placeholders??0,d=t.favorites-o;if(d>0&&i("ok",ne(d,"favorite")+" ready to play"),o){const u=(a.placeholder_names||[]).slice(0,3),g=o-u.length,k=u.length?" - "+u.join(", ")+(g>0?" and "+g+" more":""):"";i("warn",ne(o,"favorite needs a stream URL","favorites need stream URLs")+k)}const c=n?" added":" included";t.categories&&i("ok",ne(t.categories,"category","categories")+c),t.images&&i("ok",ne(t.images,"station image")+c),a.local_favorites&&i("skipped",ne(a.local_favorites,"local file favorite")+" skipped (on this computer only)"),a.skipped_unsupported_favorites&&i("skipped",ne(a.skipped_unsupported_favorites,"favorite")+" skipped (unsupported links)");const m=(a.skipped_images||0)+(a.withheld_images||0);m&&i("skipped",ne(m,"image")+" skipped"),a.omitted_logos&&i("skipped",ne(a.omitted_logos,"station logo")+" skipped"),t.categories_skipped&&i("skipped",ne(t.categories_skipped,"category","categories")+" skipped (limit reached)"),t.names_skipped&&i("skipped",ne(t.names_skipped,"favorite name")+" skipped (limit reached)"),t.favorites_skipped&&i("skipped",ne(t.favorites_skipped,"favorite")+" skipped (already saved)"),r.length||(t.playlists&&i("ok",ne(t.playlists,"playlist")+c),t.playlists_skipped&&i("skipped",ne(t.playlists_skipped,"playlist")+" skipped (already saved)"));for(const{name:u,status:g,added:k,skipped:q,duplicate:N}of r){const w=u+" - ";g==="added"?i("ok",w+ne(k,"channel")+c):g==="partial"?i("warn",w+k+c+", "+q+" skipped (private or unsupported links)"):N?i("skipped",w+"skipped (already saved)"):i("skipped",w+(q?ne(q,"channel")+" skipped (private or unsupported links)":"skipped (no matching channels)"))}e.replaceChildren(...l),e.scrollTop=0}function Tn(e,{list:a=Oe,flush:n=Pe,create:t=Sn,importFile:r=xn,openFolder:l=ze}={}){const i=e.querySelector("[data-media-packs]"),o=i.querySelector("dialog"),d=o.querySelector("form"),c=i.querySelector('[role="status"]'),m=c.querySelector("[data-pack-title]"),u=c.querySelector("[data-pack-details]"),g=c.querySelector("[data-pack-checklist]"),k=c.querySelector("[data-pack-notice]"),q=i.querySelector("[data-pack-folder]"),N=i.querySelector('input[type="file"]'),w=i.querySelector("[data-pack-export]"),v=i.querySelector("[data-pack-import]"),S=d.querySelector(".pack-dialog-error"),C=d.querySelector(".pack-dialog-fields"),P=d.querySelector("[data-pack-progress]"),x=P.querySelector("[data-pack-elapsed]"),$=d.querySelector('[type="submit"]'),F=o.querySelector("[data-pack-cancel]");let L=!1,T=!1,j=!1,K=null,h,M;function A(){if(T)return!1;for(const _ of[e,i,o]){if(_.isConnected===!1||_.closest?.("[hidden]"))return!1;for(let U=_;U;U=U.parentElement)if(U.hidden)return!1}return!0}function z(){K!==null&&clearInterval(K),K=null,P.hidden=!0,x.textContent=""}function b(){delete c.dataset.state,m.textContent=u.textContent=k.textContent="",g.replaceChildren()}function V(){c.dataset.state==="busy"&&b()}function E(){o.isConnected&&i.isConnected||(z(),V(),o.open&&o.close())}function I(){const _=performance.now();P.hidden=!1,x.textContent="(0s)",K=setInterval(()=>{if(!o.isConnected||!i.isConnected)return E();if(!o.open)return z();x.textContent="("+Math.floor((performance.now()-_)/1e3)+"s)"},1e3),typeof MutationObserver=="function"&&o.ownerDocument&&(h=new MutationObserver(E),h.observe(o.ownerDocument,{childList:!0,subtree:!0})),P.focus({preventScroll:!0})}function G(){j=!1,z(),h?.disconnect(),h=void 0}function W(_,U,J="",te="",ae,oe=!1){T||!i.isConnected||(c.dataset.state=_,m.textContent=U,u.textContent=J,k.textContent=te,ae?En(g,ae,oe):g.replaceChildren(),!o.open&&(_==="success"||_==="error")&&c.scrollIntoView?.({block:"nearest"}))}function H(){M?.removeAttribute("aria-invalid"),M?.removeAttribute("aria-describedby"),M=void 0,S.textContent=""}function p(_,U){if(!T){if(!o.open||!o.isConnected)return W("error","Media Pack error",_);H(),S.textContent=_,U?(M=U,U.setAttribute("aria-invalid","true"),U.setAttribute("aria-describedby",S.id),U.focus()):S.scrollIntoView?.({block:"nearest"})}}async function R(_){if(L||T)return;L=!0;const U=w.disabled,J=v.disabled;w.disabled=v.disabled=!0,q.hidden=!0,b(),H();try{await _()}catch(te){p(te?.message||"Media pack operation failed.")}finally{w.disabled=U,v.disabled=J,L=!1,V(),!T&&i.isConnected&&i.ownerDocument?.activeElement===c&&(q.hidden?w:q).focus({preventScroll:!0})}}return w.addEventListener("click",()=>!o.open&&R(async()=>{W("busy","Loading playlists...");const _=await a();if(!A())return;const U=d.querySelector("[data-pack-playlists]"),J=new Map([...U.querySelectorAll("input")].map(ae=>[ae.value,ae])),te=[];U.parentElement.hidden=!_.length;for(const ae of _){const oe=document.createElement("label"),ee=document.createElement("input");ee.type="checkbox",ee.name="playlist",ee.value=ae.id;const se=J.get(ae.id);ee.checked=se?.checked??!0,ee.disabled=se?.disabled??!1,oe.append(ee,document.createTextNode(ae.name)),te.push(oe)}U.replaceChildren(...te),d.elements.packName.value.trim()||(d.elements.packName.value=_.length===1&&_[0].name?.trim()||"My Media Pack"),V(),A()&&(o.showModal(),d.elements.packName.focus())})),o.addEventListener("close",()=>{o.open||T||!i.isConnected||!o.isConnected||(z(),H(),j?(W("busy","Exporting media pack..."),c.focus({preventScroll:!0})):L||(q.hidden?w:q).focus({preventScroll:!0}))}),o.addEventListener("cancel",_=>{$.disabled&&_.preventDefault()}),F.addEventListener("click",()=>{F.disabled||o.close()}),d.addEventListener("input",({target:_})=>{M&&_.name===M.name&&H()}),d.addEventListener("submit",_=>{if(_.preventDefault(),L||T||$.disabled||!o.open)return;const U=new FormData(d),J=String(U.get("packName")||"").trim();if(!J)return p("Enter a pack name.",d.elements.packName);const te=U.getAll("type");if(!te.length)return p("Choose at least one media type.",d.querySelector('[name="type"]'));R(async()=>{const ae=Array.from(d.elements).filter(ee=>!ee.disabled),oe=U.has("include_tokens");try{C.setAttribute("aria-busy","true");for(const me of ae)me.disabled=!0;j=!0,I();const ee=await n();if(!ee?.saved)throw new Error(ee?.error?.message||"Could not save your latest profile before exporting.");const se=await t({name:J,description:U.get("description"),media_types:te,include_tokens:oe,playlist_ids:U.getAll("playlist"),include_favorites:U.has("favorites"),include_images:U.has("images")});if(!se?.filename||!se.path)throw new Error("The app did not confirm where the pack was saved.");if(T||!i.isConnected)return;j=!1,o.open&&o.isConnected&&o.close(),q.hidden=!1,W("success","Media Pack exported","Saved "+se.filename+" in Downloads."+Pt(se.summary),Ln(se,oe),se)}finally{G();for(const ee of ae)ee.disabled=!1;C.removeAttribute("aria-busy"),!T&&o.open&&o.isConnected&&$.focus({preventScroll:!0})}})}),v.addEventListener("click",()=>N.click()),N.addEventListener("change",()=>{const _=N.files[0];N.value="",_&&!o.open&&R(async()=>{W("busy","Importing media pack...");const U=await r(_);W("success","Media Pack imported",qt(U),"",U,!0)})}),q.addEventListener("click",async()=>{try{await l()}catch(_){!L&&!o.open&&!q.hidden&&p(_?.message||"Could not open the downloads folder.")}}),()=>{T=!0,G(),V(),H(),o.open&&o.close()}}var Pn="/api/v1/backup/create",qn="Back up my data",Mn="Creating backup…",$n="Backup not made: your latest favorites and settings could not be saved first, so the backup would have been out of date. Try again in a moment.",An="Backup failed: the backup could not be created.";function Mt(e={}){return pe(Pn,{...e,method:"POST",body:{}})}function Ae(e){const a=Number(e);return Number.isInteger(a)&&a>0?a:0}function Ie(e,a,n){return`${e} ${e===1?a:n}`}function In(e){const a=typeof e?.name=="string"&&e.name?e.name:"backup file",n=e?.summary||{};let t=`Backup saved: ${a} (${Ie(Ae(n.favorites),"favorite","favorites")}, ${Ie(Ae(n.playlists),"playlist","playlists")})`;const r=Ae(n.favorites_skipped);return r&&(t+=`. ${Ie(r,"favorite has","favorites have")} no direct link, so the .m3u8 files leave ${r===1?"it":"them"} out`),t}var Ue=class extends Error{constructor(e){super($n),this.name="BackupFlushError",this.cause=e}};async function Fn({flush:e=Pe,create:a=Mt,suspend:n=mt}={}){const t=n();try{let r;try{r=await e()}catch(l){throw new Ue(l)}if(r?.saved!==!0)throw new Ue(null);return await a()}finally{t()}}function Nn(e){if(e instanceof Ue)return e.message;const a=typeof e?.message=="string"?e.message.trim():"";return a?`Backup failed: ${a}`:An}function Un({button:e,status:a,openButton:n,flush:t=Pe,create:r=Mt,openFolder:l=ze,isDisposed:i=()=>!1}){let o=!1;n.hidden=!0;function d(u,g){a.textContent=u,a.dataset.state=g}async function c(){if(!o){o=!0,e.disabled=!0,e.textContent=Mn,n.hidden=!0,d("","checking");try{const u=await Fn({flush:t,create:r});if(i())return;d(In(u),"ready"),n.hidden=!1}catch(u){if(i())return;d(Nn(u),"error")}finally{o=!1,i()||(e.disabled=!1,e.textContent=qn)}}}async function m(){n.disabled=!0;try{await l()}catch(u){if(i())return;d(`The folder could not be opened: ${typeof u?.message=="string"&&u.message.trim()?u.message.trim():"it is not available."}`,"error")}finally{i()||(n.disabled=!1)}}return e.addEventListener("click",()=>{c()}),n.addEventListener("click",()=>{m()}),{backUp:c,open:m}}var ut='Enable "Save caches on disk" above before preparing your library.',ps=750;function ft(e){if(!e||typeof e!="object")return"";const a=e.phase||"idle";if(a==="scanning"){const n=Math.max(0,Number(e.scan_folders_done||0)),t=Math.max(0,Number(e.scan_folders_total||0)),r=Math.max(0,Number(e.scan_items_found||0)),l=typeof e.scan_current_folder=="string"?e.scan_current_folder.trim():"",i=typeof e.scan_phase=="string"?e.scan_phase:"",o=Math.max(0,Number(e.scan_files_read||0)),d=Math.max(0,Number(e.scan_files_to_read||0));if(i==="reading"&&d>0)return t>1?`Reading tags (${o.toLocaleString("en-US")} / ${d.toLocaleString("en-US")} files across ${t.toLocaleString("en-US")} folders)...`:`Reading tags (${o.toLocaleString("en-US")} / ${d.toLocaleString("en-US")} files)...`;const c=r===1?"item":"items";if(t>1){if(l&&n<t){const u=n+1;return r>0?`Scanning folder ${u.toLocaleString("en-US")} of ${t.toLocaleString("en-US")} (${l}) - ${r.toLocaleString("en-US")} ${c} found...`:`Scanning folder ${u.toLocaleString("en-US")} of ${t.toLocaleString("en-US")} (${l})...`}const m=Math.min(n,t);return r>0?`Scanning local folders (${m.toLocaleString("en-US")} / ${t.toLocaleString("en-US")} folders, ${r.toLocaleString("en-US")} ${c})...`:`Scanning local folders (${m.toLocaleString("en-US")} / ${t.toLocaleString("en-US")} folders)...`}if(t===1){if(l)return r>0?`Scanning local folders (${l}, ${r.toLocaleString("en-US")} ${c} found)...`:`Scanning local folders (${l})...`;if(r>0)return`Scanning local folders (${r.toLocaleString("en-US")} ${c} found)...`}else if(r>0)return`Scanning local folders (${r.toLocaleString("en-US")} ${c} found)...`;return typeof e.message=="string"&&e.message.trim()?e.message.trim():"Scanning local folders..."}if(a==="artwork"){const n=Number(e.art_total||0),t=Number(e.art_done||0);return n>0?`Caching artwork (${t.toLocaleString("en-US")} / ${n.toLocaleString("en-US")})...`:"Caching artwork..."}if(a==="waveforms"){const n=Number(e.waveforms_total||0),t=Number(e.waveforms_done||0);return n>0?`Building waveforms (${t.toLocaleString("en-US")} / ${n.toLocaleString("en-US")})...`:"Building waveforms..."}if(a==="done"){if((Number(e.art_total||0)+Number(e.waveforms_total||0)===0||e.art_failed||e.waveforms_failed)&&e.message)return e.message;const n=Number(e.art_cached||0),t=Number(e.waveforms_cached||0),r=Number(e.art_skipped||0)+Number(e.waveforms_skipped||0),l=n===1?"thumbnail":"thumbnails",i=t===1?"waveform":"waveforms";let o=`Ready -- cached ${n.toLocaleString("en-US")} ${l} and ${t.toLocaleString("en-US")} ${i}`;if(r>0&&(o+=` (${r.toLocaleString("en-US")} already cached)`),o+=".",typeof e.message=="string"&&/ffmpeg/i.test(e.message)&&!e.message.startsWith("Ready --"))o+=` ${e.message}`;else if(typeof e.message=="string"&&e.message.includes("FFmpeg is not installed"))return e.message;return o}return a==="cancelled"?e.scan_completed&&e.artwork_completed&&e.waveforms_completed&&e.mpv_ready!==!1?"Library preparation cancelled. Completed steps are saved.":typeof e.message=="string"&&e.message.trim()?e.message.trim():e.scan_completed||e.artwork_completed||e.waveforms_completed?"Library preparation cancelled. Completed steps are saved -- click Resume to continue.":"Library preparation cancelled.":a==="idle"?e.scan_completed&&(!e.artwork_completed||!e.waveforms_completed)?"Completed steps are saved -- click Resume to continue.":typeof e.message=="string"&&e.message.trim()?e.message.trim():"":a==="error"?e.error||e.message||"Library preparation failed.":e.message||""}function Ce(e,a){if(!e)return;const n=!!a;n?e.setAttribute?.("hidden",""):e.removeAttribute?.("hidden"),e.hidden=n}function Rn({startButton:e,cancelButton:a,progress:n,statusEl:t,metaEl:r=null,ffmpegBadge:l=null,ffmpegCheckEl:i=null,ffmpegLabelEl:o=null,mpvBadge:d=null,mpvCheckEl:c=null,mpvLabelEl:m=null,onMpvChange:u=null,doneScanBadge:g=null,doneArtworkBadge:k=null,doneWaveformsBadge:q=null,scanCheckEl:N=null,artworkCheckEl:w=null,waveformsCheckEl:v=null,stepEl:S=null,isSaveCachesEnabled:C=()=>!0,getDestination:P=()=>"portable",getFfmpegStatus:x=wt,startFfmpegInstall:$=yt,cancelFfmpegInstall:F=St,getPrecacheStatus:L=Ja,startPrecache:T=Qa,cancelPrecache:j=Xa,onFfmpegStatus:K=null,onFinished:h=null,pollMs:M=750,ffmpegPollMs:A=750,setTimer:z=(E,I)=>typeof window<"u"?window.setTimeout(E,I):setTimeout(E,I),clearTimer:b=E=>typeof window<"u"?window.clearTimeout(E):clearTimeout(E),isDisposed:V=()=>!1}={}){if(!e||!t)return{start:async()=>{},cancel:async()=>{},refresh:async()=>{},syncSaveCachesState:()=>{},setFfmpegStatus:()=>{},setMpvStatus:()=>{},destroy:()=>{}};let E=!1,I=!1,G=!1,W=!1,H=!1,p=0,R=null,_=null,U=null,J=null,te=null;const ae=i||l?.querySelector?.("[data-precache-ffmpeg-check]")||null,oe=o||l?.querySelector?.("[data-precache-ffmpeg-label]")||null,ee=g||r?.querySelector?.("[data-precache-done-scan]")||null,se=k||r?.querySelector?.("[data-precache-done-artwork]")||null,me=q||r?.querySelector?.("[data-precache-done-waveforms]")||null,qe=N||ee?.querySelector?.("[data-precache-scan-check]")||null,ye=w||se?.querySelector?.("[data-precache-artwork-check]")||null,xe=v||me?.querySelector?.("[data-precache-waveforms-check]")||null,Me=e.textContent||"Prepare library";let be=null,f,B=!1;const D=()=>E||V();function fe(){r&&Ce(r,!1)}function It(s){if(!s||typeof s!="object")return!1;const y=Number(s.art_total||0),O=Number(s.waveforms_total||0),Q=Number(s.scan_folders_total||0),Z=typeof s.message=="string"?s.message:"";return y===0&&O===0&&Q===0&&/no saved local folders/i.test(Z)}function je(s){if(!s||typeof s!="object")return{scan:!1,artwork:!1,waveforms:!1};if(It(s))return{scan:!1,artwork:!1,waveforms:!1};const y=s.phase||"idle";if(["scan_completed","artwork_completed","waveforms_completed"].some(O=>typeof s[O]=="boolean"))return{scan:!!s.scan_completed,artwork:!!s.artwork_completed,waveforms:!!s.waveforms_completed};if(y==="artwork")return{scan:!0,artwork:!1,waveforms:!1};if(y==="waveforms")return{scan:!0,artwork:!0,waveforms:!1};if(y==="done"){const O=Number(s.waveforms_total||0),Q=typeof s.message=="string"?s.message:"";return{scan:!0,artwork:!0,waveforms:!(/skipped uncached audio waveforms/i.test(Q)||O>0&&s.ffmpeg_ready===!1)}}return{scan:!1,artwork:!1,waveforms:!1}}function Ft(s,y){return y?"active":s?"ready":"pending"}function $e(s,y,O,Q){if(!s)return;const Z=Ft(O,Q);s.dataset.state=Z,Ce(s,!1),y&&Ce(y,Z!=="ready")}function he(s){if(D())return;if(s&&typeof s=="object"){!W&&typeof s.ffmpeg_ready=="boolean"&&!_&&(s.ffmpeg_ready?de({state:"ready"}):_e("missing"));const Z=be;if(be=s,typeof s.mpv_ready=="boolean"){const ue=s.running&&s.phase==="mpv";s.mpv_ready?B||ke({state:"ready"},!1):f!=="ready"&&(ue?ke({state:"installing",progress:s.mpv_progress,cancel_requested:H},!1):Z?.phase==="mpv"&&s.phase==="cancelled"?ke({state:"cancelled"},!1):s.mpv_error&&f!=="cancelled"?ke({state:"error"},!1):f||ke({state:"missing"},!1)),(Z?.phase!==s.phase&&(ue||Z?.phase==="mpv")||Z?.mpv_ready===!1&&s.mpv_ready)&&u?.()}}const y=s&&typeof s=="object"?s:be,O=je(y),Q=y&&typeof y=="object"&&y.phase||"";$e(ee,qe,O.scan,Q==="scanning"),$e(se,ye,O.artwork,Q==="artwork"),$e(me,xe,O.waveforms,Q==="waveforms"),fe(),He(y)}function He(s){if(D()||!e)return;const y=je(s);!(s&&s.running)&&y.scan&&(!y.artwork||!y.waveforms||f&&f!=="ready")?e.textContent="Resume":e.textContent=Me}function ke(s,y=!0){D()||!s||(y&&(B=!0),f=s.state,We("MPV",d,c,m,f==="installing"&&s.cancel_requested?"cancelling":f,s.progress),He(be))}function _e(s,y){We("FFmpeg",l,ae,oe,s,y)}function We(s,y,O,Q,Z,ue=0){if(D()||!y)return;let X="pending",ce=s,et=!1;if(Z==="ready")X="ready",ce=s,et=!0;else if(Z==="installing"){const tt=Math.round((Number(ue)||0)*100);X="active",ce=tt>0?`Installing ${s} (${tt}%)...`:`Installing ${s}...`}else Z==="cancelling"?(X="active",ce="Cancelling "+s+" installation..."):Z==="checking"?(X="active",ce=`Checking ${s}...`):Z==="cancelled"?ce=s+" installation cancelled":Z==="error"&&(X="error",ce=`${s} install failed`);y.dataset.state=X,Ce(y,!1),Ce(O,!et),Q?Q.textContent=ce:y.textContent=ce,fe()}function de(s){D()||!s||typeof s!="object"||(_=s.state,_e(s.state==="installing"&&s.cancel_requested?"cancelling":s.state||"missing",s.progress))}function ge(){U!==null&&(b(U),U=null)}function Ge(){if(J!==null&&(b(J),J=null),te){const s=te;te=null,s()}}function Ke(s){return new Promise(y=>{te=y,J=z(()=>{J=null,te=null,y()},s)})}function we(){n&&(n.hidden=!1,n.max=1,n.removeAttribute("value"))}function Se(s,y){if(!n)return;n.hidden=!1;const O=Math.max(1,Number(y)||1),Q=Math.max(0,Math.min(Number(s)||0,O));n.max=O,n.value=Q,n.setAttribute("value",String(Q))}function Nt(){n&&(n.hidden=!0)}function Le(){if(D()||I)return;const s=!!C();e.disabled=!s,s?t.textContent==='Enable "Save caches on disk" above before preparing your library.'&&(t.textContent="",delete t.dataset.state):(t.textContent=ut,delete t.dataset.state)}function le(s){D()||(s?(e.disabled=!0,a&&(a.hidden=!1,a.disabled=H)):(H=!1,e.disabled=!C(),a&&(a.hidden=!0,a.disabled=!1),Nt()))}function Ee(s){if(D()||!s)return;const y=!!s.running;I=y,he(s),t.textContent=ft(f==="ready"?{...s,mpv_ready:!0}:s),s.phase==="error"?t.dataset.state="error":delete t.dataset.state,y?(le(!0),s.phase==="mpv"&&s.mpv_progress>0?Se(Math.round(s.mpv_progress*100),100):s.phase==="scanning"?s.scan_phase==="reading"&&Number(s.scan_files_to_read)>0?Se(s.scan_files_read,s.scan_files_to_read):Number(s.scan_folders_total)>0&&Number(s.scan_folders_done)>0?Se(s.scan_folders_done,s.scan_folders_total):Number(s.total)>0&&Number(s.done)>0?Se(s.done,s.total):we():(s.phase==="artwork"||s.phase==="waveforms")&&Number(s.total)>0?Se(s.done,s.total):we(),Ye()):(ge(),le(!1),!C()&&s.phase==="idle"&&Le(),(s.phase==="done"||s.phase==="cancelled"||s.phase==="error")&&h?.(s))}function Ye(){ge(),!D()&&(U=z(()=>{U=null,Ut()},M))}async function Ut(){if(D())return;const s=p;try{const y=await L();if(D()||s!==p)return;Ee(y)}catch(y){if(D()||s!==p)return;I=!1,ge(),he(null),le(!1),t.textContent=y?.message||"Could not read library preparation status.",t.dataset.state="error"}}async function Rt(){if(D()||(Le(),I))return;const s=++p;try{const y=await L();if(D()||s!==p||!y)return;y.running?Ee(y):(he(y),t.textContent=ft(f==="ready"?{...y,mpv_ready:!0}:y),y.phase==="error"?t.dataset.state="error":delete t.dataset.state,Le())}catch{}}async function Ze(){if(I||D())return;if(!C()){e.disabled=!0,t.textContent=ut,t.dataset.state="error";return}const s=++p,y=()=>D()||s!==p;I=!0,H=!1,W=!1,ge(),le(!0),we(),delete t.dataset.state,he(null),_!=="ready"&&_e("checking"),t.textContent="Checking FFmpeg...";try{G=!0;let O=await x();if(y())return;if(G=!1,O&&(de(O),K?.(O)),H){I=!1,le(!1),t.textContent="Library preparation cancelled.";return}if(O?.state!=="ready"){if(W=!0,O?.state!=="installing"){if(t.textContent="Installing FFmpeg...",_e("installing",0),R=$(P()).catch(Z=>{if(Z?.code==="INSTALL_ACTIVE")return x();throw Z}),O=await R,R=null,y())return;O&&(de(O),K?.(O))}for(;!D()&&!H&&O?.state==="installing";){const Z=Math.round((Number(O.progress)||0)*100);if(de(O),Z>0?(Se(Z,100),t.textContent=`Installing FFmpeg (${Z}%)...`):(we(),t.textContent="Installing FFmpeg..."),await Ke(A),D()||H)break;if(O=await x(),y())return;O&&(de(O),K?.(O))}if(y())return;if(W=!1,H||O?.state==="cancelled"){I=!1,le(!1),t.textContent="Library preparation cancelled.";return}if(O?.state!=="ready"){I=!1,le(!1),de({state:"error"}),t.textContent=O?.error?.message||O?.actionable_reason||"FFmpeg installation failed.",t.dataset.state="error";return}}if(H){I=!1,le(!1),t.textContent="Library preparation cancelled.";return}we(),t.textContent="Preparing library...",R=T();const Q=await R;if(R=null,y())return;Ee(Q)}catch(O){if(y())return;R=null,(G||W)&&_!=="ready"&&de({state:"error"}),G=!1,W=!1,I=!1,ge(),he(null),le(!1),t.textContent=O?.message||"Library preparation could not start.",t.dataset.state="error"}}async function Qe(){if(!I||D()||H)return;const s=++p;H=!0,ge(),Ge(),a&&(a.disabled=!0),t.textContent="Cancelling...";try{if(G){G=!1,I=!1,_e(_||"pending"),le(!1),t.textContent="Library preparation cancelled.";return}const y=W,O=R?await R:null,Q=()=>D()||s!==p;if(s!==p)return;if(y){let X=O;if(X?.state!=="ready"||re(X))try{X=await F()}catch(ce){if(ce?.code!=="NO_ACTIVE_INSTALL")throw ce;X=null}if(Q())return;for((!X||re(X)&&!X.cancel_requested)&&(X=await x());!Q()&&X&&(de(X),K?.(X),!!re(X));){if(await Ke(A),Q())return;X=await x()}if(!X&&!Q())throw new Error("Could not read FFmpeg installation status.");if(Q())return;I=!1,he(null),le(!1),t.textContent="Library preparation cancelled.";return}const Z=await j();if(Q())return;Z?.running?Ye():Ee(Z||{running:!1,phase:"cancelled",message:"Library preparation cancelled."});const ue=await Promise.allSettled([x(),u?.()]);!Q()&&ue[0].status==="fulfilled"&&ue[0].value&&(de(ue[0].value),K?.(ue[0].value))}catch(y){if(D()||s!==p)return;I=!1,he(null),le(!1),t.textContent=y?.message||"Could not cancel library preparation.",t.dataset.state="error"}finally{s===p&&(R=null,W=!1)}}function Dt(){E=!0,e.removeEventListener?.("click",Xe),a?.removeEventListener?.("click",Je),ge(),Ge()}Ce(S,!0),he(null);function Xe(){Ze()}function Je(){Qe()}return e.addEventListener("click",Xe),a?.addEventListener("click",Je),{start:Ze,cancel:Qe,refresh:Rt,syncSaveCachesState:Le,setFfmpegStatus:de,setMpvStatus:ke,destroy:Dt}}var $t="Could not purge disposable cache.";async function Dn({status:e,isCurrent:a=()=>!0,onPurged:n}){e&&(e.textContent="Purging disposable cache...");try{const t=await Vn();if(!a())return;n(t),t.recentPlaysCleared===!1&&e&&(e.textContent=ea)}catch(t){a()&&e&&(e.textContent=t instanceof De?t.message:$t)}}async function Vn(){aa();const e=wa();try{return{...await pe("/api/v1/cache/purge",{method:"POST",body:{}}),recentPlaysCleared:e}}catch(a){throw e?a:new De($t,{cause:a})}}var On="Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.";function zn({button:e,status:a,confirmClear:n,clear:t,onDone:r,isDisposed:l=()=>!1}){const i=e.textContent;let o=!1;async function d(){if(!(o||!n())){o=!0,e.disabled=!0,e.textContent="Clearing…",a.hidden=!0,a.textContent="";try{await t(),l()||r()}catch(c){if(l())return;a.textContent=c instanceof De?c.message:On,a.dataset.state="error",a.hidden=!1}finally{o=!1,l()||(e.disabled=!1,e.textContent=i)}}}return e.addEventListener("click",()=>{d()}),{run:d}}function Bn(){return{data:`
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
                    ${[["radio","Radio"],["tv","TV"],["audio","Audio"],["video","Video"]].map(([e,a])=>`<label><input type="checkbox" name="type" value="${e}" checked /> ${a}</label>`).join("")}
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
              <span id="settings-station-images-note" class="description">${zt}</span>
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
        </section>`}}function jn(e,{tools:a,close:n}){let t=!1;const r=Tn(e),l=Ya(e,document);Un({button:e.querySelector('[data-act="create-backup"]'),status:e.querySelector("[data-backup-status]"),openButton:e.querySelector('[data-act="backup-open-folder"]'),isDisposed:()=>t}),Qt({path:e.querySelector("[data-station-images-path]"),status:e.querySelector("[data-station-images-status]"),openButton:e.querySelector('[data-act="station-images-open"]'),refreshButton:e.querySelector('[data-act="station-images-refresh"]'),rule:e.querySelector("[data-station-images-rule]"),problems:e.querySelector("[data-station-images-problems]"),knownTitles:()=>Ht()?[...ie().favorites,...bt()].map(C=>C?.title):null,isDisposed:()=>t}),zn({button:e.querySelector('[data-act="clear-cache"]'),status:e.querySelector("[data-clear-cache-status]"),confirmClear:()=>confirm("Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, Recently Played history, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept."),clear:ga,onDone:()=>n(),isDisposed:()=>t});const i=e.querySelector("[data-cache-save]"),o=e.querySelector("[data-cache-refresh]"),d=e.querySelector("[data-cache-age]"),c=e.querySelector("[data-cache-size]"),m=e.querySelector("[data-cache-status]"),u=e.querySelector('[data-act="purge-cache"]'),g=[i,o,d,c].filter(Boolean);for(const C of g)C.disabled=!0;let k=0;const q=C=>{const P=Number(C)||0;return P<1024?`${P} B`:P<1048576?`${(P/1024).toFixed(1)} KB`:`${(P/1048576).toFixed(1)} MB`},N=(C,P="")=>{if(t||!C)return;const x=C.policy||{};i&&typeof x.save_caches=="boolean"&&(i.checked=x.save_caches),o&&x.catalog_refresh_hours!=null&&(o.value=String(x.catalog_refresh_hours)),o&&typeof x.save_caches=="boolean"&&(o.disabled=!x.save_caches),d&&x.max_age_days!=null&&(d.value=String(x.max_age_days)),c&&x.max_size_mb!=null&&(c.value=String(x.max_size_mb));const $=`${q(C.total_bytes)} cached (App & artwork: ${q(C.app_cache_bytes)} · Browser: ${q(C.browser_cache_bytes)}).`;m&&(m.textContent=P?`${P} ${$}`:$),S.syncSaveCachesState()},w=async()=>{const C=++k;try{const P=await pe("/api/v1/cache/status");if(t||C!==k)return;for(const x of g)x.disabled=!1;N(P)}catch{!t&&C===k&&m&&(m.textContent="Cache status unavailable.")}},v=async()=>{const C=++k;try{const P=await pe("/api/v1/cache/policy",{method:"POST",body:{save_caches:!!i?.checked,catalog_refresh_hours:Number(o?.value??6),max_age_days:Number(d?.value||0),max_size_mb:Number(c?.value||0)}});if(t||C!==k)return;i?.checked||ct();const x=P?.removed_files>0?`Pruned ${P.removed_files} files (${q(P.freed_bytes)}).`:"Policy saved.";N(P?.stats,x),S.refresh()}catch{!t&&C===k&&m&&(m.textContent="Could not update cache settings.")}};i?.addEventListener("change",v),o?.addEventListener("change",v),d?.addEventListener("change",v),c?.addEventListener("change",v),u?.addEventListener("click",async()=>{if(!u||u.disabled)return;const C=++k;u.disabled=!0;try{await Dn({status:m,isCurrent:()=>!t&&C===k,onPurged(P){ct(),S.refresh(),N(P?.stats,`Purged ${P?.removed_files||0} files (${q(P?.freed_bytes||0)}).`)}})}finally{t||(u.disabled=!1)}});const S=Rn({startButton:e.querySelector('[data-act="precache-start"]'),cancelButton:e.querySelector('[data-act="precache-cancel"]'),progress:e.querySelector("[data-precache-progress]"),statusEl:e.querySelector("[data-precache-status]"),metaEl:e.querySelector("[data-precache-meta]"),ffmpegBadge:e.querySelector("[data-precache-ffmpeg-badge]"),ffmpegCheckEl:e.querySelector("[data-precache-ffmpeg-check]"),ffmpegLabelEl:e.querySelector("[data-precache-ffmpeg-label]"),mpvBadge:e.querySelector("[data-precache-mpv-badge]"),mpvCheckEl:e.querySelector("[data-precache-mpv-check]"),mpvLabelEl:e.querySelector("[data-precache-mpv-label]"),onMpvChange:a.refreshMpv,doneScanBadge:e.querySelector("[data-precache-done-scan]"),doneArtworkBadge:e.querySelector("[data-precache-done-artwork]"),doneWaveformsBadge:e.querySelector("[data-precache-done-waveforms]"),scanCheckEl:e.querySelector("[data-precache-scan-check]"),artworkCheckEl:e.querySelector("[data-precache-artwork-check]"),waveformsCheckEl:e.querySelector("[data-precache-waveforms-check]"),stepEl:e.querySelector("[data-precache-step]"),isSaveCachesEnabled:()=>i?!!i.checked:!0,getDestination:a.selectedDestination,onFfmpegStatus:()=>{t||a.refreshToolStatus()},onFinished:()=>{t||w()},isDisposed:()=>t});return a.connectPrecache(S),w(),S.refresh(),{stopPackControls:r,stopShaderPacks:l,destroy(){t=!0,S.destroy()}}}function Hn(e){return{about:`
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
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${e} — A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${xt.map(a=>`<li>${a.displayName} — ${a.description}</li>`).join("")}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>`}}function Wn(e,a,{bindUpdateCheck:n,isDisposed:t,onRefreshed:r}){const l=e.querySelector("#setting-check-updates-startup");l.checked=a.settings.checkUpdatesOnStartup===!0,l.addEventListener("change",()=>Y({checkUpdatesOnStartup:l.checked}));const i=ve("settings-change",c=>{l.checked=c.checkUpdatesOnStartup===!0}),o=e.querySelector('[data-act="check-updates"]'),d=n({initialCheck:gt()?.result||null,onCheckError:xa,subscribeCheck:vt,button:o,status:e.querySelector("[data-update-status]"),link:e.querySelector("[data-update-link]"),installButton:e.querySelector("#setting-update-install"),cancelButton:e.querySelector("#setting-update-cancel"),progress:e.querySelector("#setting-update-progress"),getStatus:()=>pe("/api/v1/updates/status",{method:"GET"}),startDownload:()=>pe("/api/v1/updates/download",{method:"POST",body:{}}),cancelDownload:()=>pe("/api/v1/updates/cancel",{method:"POST",body:{}}),flushProfile:Pe,applyUpdate:()=>pe("/api/v1/updates/apply",{method:"POST",body:{}}),isDisposed:t});return d.refresh().then(r),{checkUpdates:o,unsubscribeStartupToggle:i,updateCheck:d}}var Gn="Could not check for updates right now. Try again later.";function Kn(e,a){const n=(Number(e)||0)/1048576,t=(Number(a)||0)/1048576;return t>0?`${n.toFixed(1)} / ${t.toFixed(1)} MB`:`${n.toFixed(1)} MB`}function Yn(e,a){function n(l){if(typeof l!="string")return null;const i=/^[vV]?(\d+(?:\.\d+){1,3})(?:[-+].*)?$/.exec(l.trim());return i?i[1].split(".").map(BigInt):null}const t=n(e),r=n(a);if(!t||!r)return!1;for(let l=0;l<Math.max(t.length,r.length);l++){const i=t[l]??0n,o=r[l]??0n;if(i!==o)return i>o}return!1}function Zn({button:e,status:a,link:n,installButton:t=null,cancelButton:r=null,progress:l=null,check:i,initialCheck:o=null,onCheckResult:d=null,onCheckError:c=null,subscribeCheck:m=null,getStatus:u=null,startDownload:g=null,cancelDownload:k=null,flushProfile:q=null,applyUpdate:N=null,pollMs:w=400,setTimer:v=(x,$)=>typeof window<"u"?window.setTimeout(x,$):setTimeout(x,$),clearTimer:S=x=>typeof window<"u"?window.clearTimeout(x):clearTimeout(x),isDisposed:C=()=>!1},P){if(!e||!a)return{run:async()=>{},refresh:async()=>{},hydrate:()=>{},download:async()=>{},cancelDownload:async()=>{},apply:async()=>{},cancel:()=>{},destroy:()=>{}};const x=e.textContent;let $=!1,F=!1,L=!1,T=!1,j=null,K=null,h="",M="",A="",z=!1,b=!!(o&&typeof u=="function"),V=!1;const E=()=>$||C();function I(){K!==null&&(S(K),K=null)}function G(){l&&(l.hidden=!0)}function W(){l&&(l.hidden=!1,l.max=1,l.removeAttribute("value"))}function H(f,B){if(!l)return;const D=Number(B)||0;if(D<=0){W();return}const fe=Math.max(0,Math.min(Number(f)||0,D));l.hidden=!1,l.max=D,l.value=fe,l.setAttribute("value",String(fe))}function p(f){!t||!f||(t.textContent=`Update to v${f}`,t.hidden=V,t.disabled=b||V)}function R(){a.textContent=`${A==="latest"?"The update":`v${A}`} is verified and ready. Your favorites and data folder stay untouched.`,a.dataset.state="ok",t&&(t.textContent=`Restart & install v${A}`,t.hidden=!1,t.disabled=!1)}function _(){I(),!(E()||typeof u!="function")&&(K=v(()=>{K=null,te()},w))}const U=["checking","downloading","verifying","extracting"];function J(f){if(E()||!f||typeof f!="object")return;const B=String(f.phase||"idle");f.version&&(M=String(f.version));const D=M||h;if(A="",f.running&&B!=="applying"||U.includes(B)){L=!0,e.disabled=!0,t&&(t.hidden=!0),r&&(r.hidden=!1,r.disabled=!1),delete a.dataset.state,B==="downloading"?(a.textContent=`${D?`Downloading v${D}`:"Downloading update"} (${Kn(f.downloaded_bytes,f.total_bytes)})...`,Number(f.total_bytes)>0?H(f.downloaded_bytes,f.total_bytes):W()):B==="verifying"?(a.textContent=D&&D!==h?`Verifying SHA-256 checksum for v${D}...`:"Verifying SHA-256 checksum...",W()):B==="extracting"?(a.textContent=D?`Extracting v${D}...`:"Extracting update...",W()):(a.textContent=f.message||"Checking release metadata...",W()),_();return}if(L=!1,I(),G(),r&&(r.hidden=!0,r.disabled=!1),B==="ready"||f.ready&&!["applying","error","cancelled"].includes(B)){e.disabled=!1,M=D,A=D||"latest",R();return}if(B==="applying"){T=!0,e.disabled=!0,t&&(t.disabled=!0),r&&(r.disabled=!0),delete a.dataset.state,a.textContent=D?`Restarting to install v${D}...`:"Restarting to install update...";return}if(B==="cancelled"){e.disabled=!1,delete a.dataset.state,a.textContent=f.message||"Update download cancelled.",z&&p(h||M);return}B==="error"&&(e.disabled=!1,a.textContent=f.error||f.message||"Automatic update failed.",a.dataset.state="error",z&&p(h||M))}async function te(){if(!(E()||typeof u!="function"))try{const f=await u();if(E())return;J(f)}catch(f){if(E())return;L=!1,I(),G(),e.disabled=!1,r&&(r.hidden=!0),a.textContent=f?.message||"Could not read update status.",a.dataset.state="error"}}async function ae(){if(E()||V||typeof u!="function")return;V=!0,t&&(t.hidden=!0);let f;try{f=await u()}catch{}finally{V=!1,b=!1}E()||(f&&(f.running||f.ready||U.includes(f.phase)||["ready","applying","error","cancelled"].includes(f.phase))?J(f):!F&&!L&&!T&&(f&&(A="",M=""),A?R():z&&p(h||M)))}async function oe(){if(E()||b||V||F||L||T||typeof g!="function")return;const f=h||M;A="",M="",L=!0,I(),e.disabled=!0,t&&(t.hidden=!0),r&&(r.hidden=!1,r.disabled=!1),W(),delete a.dataset.state,a.textContent=f?`Starting download for v${f}...`:"Starting update download...";try{const B=await g(f);if(E())return;J(B)}catch(B){if(E())return;L=!1,I(),G(),e.disabled=!1,r&&(r.hidden=!0),a.textContent=B?.message||"Could not start the update download.",a.dataset.state="error",z&&p(f)}}async function ee(){if(!(E()||!L||T||typeof k!="function")){I(),r&&(r.disabled=!0),a.textContent="Cancelling update...";try{const f=await k();if(E())return;J(f||{running:!1,phase:"cancelled",message:"Update download cancelled."})}catch(f){if(E())return;L=!1,G(),e.disabled=!1,r&&(r.hidden=!0),a.textContent=f?.message||"Could not cancel the update download.",a.dataset.state="error"}}}async function se(){if(E()||T||typeof N!="function")return;T=!0,I(),e.disabled=!0,t&&(t.disabled=!0),r&&(r.hidden=!0,r.disabled=!0),G(),delete a.dataset.state;const f=M||h;a.textContent=f?`Restarting to install v${f}...`:"Restarting to install update...";try{typeof q=="function"&&await Promise.resolve().then(()=>q()).catch(()=>{});const B=await N();if(E())return;A="",B&&J({...B,phase:"applying"})}catch(B){if(E())return;T=!1,e.disabled=!1,t&&(t.disabled=!1),a.textContent=B?.message||"Could not install the update.",a.dataset.state="error"}}function me(){I(),j?.abort(),j=null}function qe(){$=!0,Me?.(),me()}function ye(f){n&&(n.hidden=!0);const B=f?.current_version||P,D=typeof f?.latest_version=="string"?f.latest_version.trim():"";if(h=f?.update_available?D:"",z=!!h&&f?.can_self_update===!0,A&&(!z||!Yn(D,A))){R();return}if(A="",h){const fe=`Update available: v${D} (you have v${B}).`;a.textContent=!z&&f.update_disabled_reason?`${fe} ${f.update_disabled_reason}`:fe,a.dataset.state="ok",n&&(n.href=typeof f.release_url=="string"&&f.release_url.startsWith("https://github.com/aivrar/Open-Media-Explorer/releases/")?f.release_url:"https://github.com/aivrar/Open-Media-Explorer/releases/latest",n.hidden=!1),t&&(z?p(D):t.hidden=!0)}else D?(a.textContent=`You are up to date (v${B}).`,a.dataset.state="ok",t&&(t.hidden=!0)):(t&&(t.hidden=!0),a.textContent=Gn,a.dataset.state="error")}function xe(f){f&&!E()&&!F&&!L&&!T&&!A&&ye(f)}o&&ye(o);const Me=m?.(f=>xe(f?.result));async function be(){if(F||L||T||E())return;F=!0,j=new AbortController;const{signal:f}=j;e.disabled=!0,e.textContent="Checking...",A||(a.textContent="Checking GitHub for the latest release...",delete a.dataset.state,t&&(t.hidden=!0)),n&&(n.hidden=!0),r&&(r.hidden=!0),G();try{const B=await La({check:i,signal:f});if(E()||f.aborted)return;!L&&!T&&ye(B),B?d?.(B):c?.()}catch(B){if(E()||f.aborted||B?.name==="AbortError")return;!L&&!T&&ye(null),c?.()}finally{F=!1,j=null,E()||(!L&&!T&&(e.disabled=!1),e.textContent=x)}}return e.addEventListener("click",()=>{be()}),t?.addEventListener("click",()=>{A?se():oe()}),r?.addEventListener("click",()=>{ee()}),{run:be,refresh:ae,hydrate:xe,download:oe,cancelDownload:ee,apply:se,cancel:me,destroy:qe}}var At="0.3.3";function Qn(e){return Zn(e,At)}var Fe=[{id:"appearance",label:"Appearance",sections:["appearance"]},{id:"playback",label:"Playback",sections:["playback","processor"]},{id:"content",label:"Content",sections:["content","sources"]},{id:"tools",label:"Tools",sections:["mpv","ffmpeg","capture","server"]},{id:"storage",label:"Storage",sections:["data","storage"]},{id:"about",label:"About",sections:["about"]}],Be="appearance";function us(){Be="appearance"}function Xn(){const e=ie(),a=document.activeElement,n=document.createElement("div");n.className="modal-backdrop",n.dataset.settingsModal="true";const t={...en(),...dn(),...hn(),...kn(),...Bn(),...Hn(At)};n.innerHTML=`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" aria-describedby="settings-description">
      <div class="modal-header">
        <div><h2 id="settings-title">Settings</h2><span id="settings-description" class="sr-only">World Media preferences, capture storage, and recording tools.</span></div>
        <button class="icon-btn" type="button" data-act="close" aria-label="Close Settings">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="settings-tablist" role="tablist" aria-label="Settings sections">
        ${Fe.map(({id:b,label:V},E)=>`
          <button id="settings-tab-btn-${b}" class="settings-tab" type="button" role="tab" data-settings-tab="${b}"
            aria-selected="${E===0}" aria-controls="settings-panel-${b}" tabindex="${E===0?0:-1}">${V}${b==="about"?'<span class="settings-tab-dot" data-settings-update-dot aria-hidden="true" hidden></span>':""}</button>`).join("")}
      </div>
      <div class="modal-body">
        ${Fe.map(({id:b,sections:V},E)=>`
          <div class="settings-panel" id="settings-panel-${b}" role="tabpanel" tabindex="0" data-settings-panel="${b}"
            aria-labelledby="settings-tab-btn-${b}"${E===0?"":" hidden"}>
            ${V.map(I=>t[I]).join("")}
          </div>`).join("")}
      </div>
    </div>
  `;const r=n.querySelector(".modal-body"),l=[...n.querySelectorAll("[data-settings-tab]")],i=n.querySelectorAll("[data-settings-panel]");let o=!0,d=!1,c=null;function m(b){d&&b.target!==c&&(d=!1)}document.addEventListener("focusin",m,!0),document.addEventListener("pointerdown",m,!0),document.addEventListener("click",m,!0);function u(b,{focus:V=!1,remember:E=!0,focusUpdates:I=!1}={}){const G=Fe.some(H=>H.id===b)?b:"appearance";d=!1;const W=l.find(H=>H.dataset.settingsTab===G);for(const H of l)H.setAttribute("aria-selected",String(H===W)),H.setAttribute("tabindex",H===W?"0":"-1");for(const H of i)H.hidden=H.dataset.settingsPanel!==G;r.scrollTop=0,E&&(Be=G),V&&W.focus(),W.scrollIntoView?.({block:"nearest",inline:"nearest"}),I&&G==="about"&&(c=Re(n),d=o&&c===T)}n._selectTab=u;for(const b of l)b.addEventListener("click",()=>u(b.dataset.settingsTab));n.querySelector(".settings-tablist").addEventListener("keydown",b=>{const V=l.indexOf(b.target);if(V<0)return;const E=l.length;let I;switch(b.key){case"ArrowRight":I=(V+1)%E;break;case"ArrowLeft":I=(V+E-1)%E;break;case"Home":I=0;break;case"End":I=E-1;break;default:return}b.preventDefault(),u(l[I].dataset.settingsTab,{focus:!0})});const g=n.querySelector("[data-settings-update-dot]");function k(b){g.hidden=!Ma(b),g.parentElement.setAttribute("aria-label",g.hidden?"About":"About, update available")}k(gt());const q=vt(k);let N=!1;const{unsubscribeTunerVisualizer:w,unsubscribeTabControls:v}=tn(n,e,A),{unsubscribePlayback:S,unsubscribeNight:C}=pn(n,e),P=mn(n,e),x=wn(n,e),$=jn(n,{tools:x,close:A}),{stopPackControls:F,stopShaderPacks:L}=$,{checkUpdates:T,unsubscribeStartupToggle:j,updateCheck:K}=Wn(n,e,{bindUpdateCheck:Qn,isDisposed:()=>N,onRefreshed:h});function h(){o=!1;const b=d&&!N&&document.activeElement===c;d=!1,b&&Te(n.querySelector("#settings-panel-about"))&&(T.disabled||Te(n.querySelector("#setting-update-install")))&&Re(n)}const M=b=>{if(n.querySelector(".pack-dialog[open]"))return;if(b.key==="Escape"){b.preventDefault(),A();return}if(b.key!=="Tab")return;const V=[...n.querySelectorAll("button, select, input, a[href], [tabindex]")].filter(G=>!G.disabled&&G.tabIndex>=0&&!G.closest("[hidden]")&&G.getClientRects().length>0);if(!V.length)return;const E=V[0],I=V[V.length-1];b.shiftKey&&document.activeElement===E?(b.preventDefault(),I.focus()):!b.shiftKey&&document.activeElement===I&&(b.preventDefault(),E.focus())};function A(){if(N)return;N=!0,F(),L(),j(),q(),K.destroy(),$.destroy(),x.destroy(),w?.(),v(),S(),C(),P();const b=document.getElementById("app");b&&(b.inert=!1),n.remove(),document.removeEventListener("keydown",M),document.removeEventListener("focusin",m,!0),document.removeEventListener("pointerdown",m,!0),document.removeEventListener("click",m,!0),Jn(a)}$a(n,A),n.querySelector('[data-act="close"]').addEventListener("click",A);let z=!1;return n.addEventListener("pointerdown",b=>{z=b.target!==n}),n.addEventListener("mousedown",b=>{z=b.target!==n}),n.addEventListener("click",b=>{const V=z;z=!1,b.target===n&&!V&&A()}),document.addEventListener("keydown",M),n._activate=()=>{const b=document.getElementById("app");b&&(b.inert=!0),n.querySelector('[data-act="close"]')?.focus()},n}function Te(e){if(typeof e?.focus!="function"||e.isConnected===!1||e.disabled||e.closest?.("[hidden]"))return!1;const a=e.ownerDocument?.defaultView,n=typeof a?.getComputedStyle=="function"?a:globalThis;for(let t=e;t;t=t.parentElement){if(t.hidden)return!1;const r=n.getComputedStyle?.(t);if(r?.display==="none"||r?.visibility==="hidden")return!1;if(t===e.ownerDocument?.body)break}return!0}function Jn(e){(Te(e)?e:document.getElementById("settings-btn"))?.focus()}function Re(e){e.querySelector("[data-settings-updates]")?.scrollIntoView?.({block:"center"});for(const a of["#setting-update-install",'[data-act="check-updates"]',"#setting-update-cancel","[data-update-link]","#setting-check-updates-startup",'[data-act="close"]']){const n=e.querySelector(a);if(Te(n))return n.focus({preventScroll:!0}),n}return null}function fs(e={}){const a=document.getElementById("modal-host")||document.body,n=a.querySelector?.("[data-settings-modal]"),t=n||Xn();n||(a.appendChild(t),t._activate?.()),e.focusUpdates===!0?t._selectTab?t._selectTab("about",{remember:!1,focusUpdates:!0}):Re(t):e.tab?t._selectTab(e.tab,{focus:!0}):n?t.querySelector?.('[data-act="close"]')?.focus():t._selectTab(Be)}export{On as CLEAR_CACHE_FAILED,gn as MPV_DESKTOP_NOTE,bn as MPV_LOCAL_VIDEO_HINT,ut as PRECACHE_CACHE_DISABLED_NOTE,ps as PRECACHE_POLL_MS,rn as PROCESSOR_LIMIT_HINTS,sn as PROCESSOR_LIMIT_NOTE_MS,nn as PROCESSOR_LIMIT_RANGE_TEXT,an as PROCESSOR_USE_HINT,Fe as SETTINGS_TABS,Gn as UPDATE_CHECK_FAILED,zn as bindClearCache,un as bindComputerLockControls,Rn as bindLibraryPrecache,yn as bindMpvSection,on as bindProcessorUse,Et as bindToolInstall,Qn as bindUpdateCheck,ft as formatPrecacheStatus,vn as mpvSettingsSectionHtml,ln as openProcessorAbout,fs as openSettings,Vn as purgeDisposableCache,us as resetSettingsTabForTests,Jn as restoreSettingsFocus,Dn as runCachePurge};
