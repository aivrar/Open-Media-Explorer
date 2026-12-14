import{a as Pe,i as Ce,n as Se,r as Be}from"./now-playing-art-DMJpG0_q.js";import{_ as De,s as Le,t as Ue}from"./fx-programs-Cyjta2P-.js";import Oe from"./post-fx-library-D0_JhiRH.js";var Ge=[...Oe({}).PostFxLibrary.list(),...De],be=`
float hash(float n) {
  vec3 p = fract(vec3(n) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}`,Ne={cyber_glitch:`
  float strip = floor(uv.y * 39.0);
  float beat = floor(u_time * 8.0 + hash(strip));
  float block = hash(strip + beat * 71.0);
  float fine = hash(floor(uv.y * 180.0) + beat * 29.0);
  float tear = smoothstep(0.68, 0.98, block);
  float edge = smoothstep(0.29, 0.5, abs(uv.x - 0.5));
  float streak = step(0.84, fine) * (0.4 + edge * 0.6);
  float slip = (hash(strip + beat * 19.0) - 0.5) * tear;
  uv.x += drive * (slip * 0.31 + streak * (fine - 0.91) * 1.7
    + 0.021 * edge * (fine - 0.5));
  float cell = 0.008 + 0.047 * max(tear, streak);
  uv.x = mix(uv.x, (floor(uv.x / cell) + 0.5) * cell, max(streak, tear));
  vec3 color = splitRGB(uv, drive * (0.013 + 0.044 * tear + 0.058 * streak));
  vec3 ink = mix(vec3(0.0, 0.85, 1.0), vec3(1.0, 0.02, 0.36), step(0.5, block));
  color += ink * (0.29 * streak + 0.11 * tear);
  vec2 grid = fract(gl_FragCoord.xy / vec2(3.0, 4.0)) - 0.5;
  float phosphor = 1.0 - smoothstep(0.22, 0.51, length(grid));
  color *= 0.32 + 1.08 * phosphor;
  `,signal_tear:`
  float roll = fract(uv.y + 0.27 * u_time);
  float bar = 1.0 - smoothstep(0.012, 0.117, abs(roll - 0.5));
  float drift = uv.y * 6.0 - u_time * 1.2;
  float shear = pow(fract(drift), 5.0) * (hash(floor(drift)) - 0.5);
  float line = hash(floor(gl_FragCoord.y / 2.0) + floor(u_time * 12.0));
  uv.x += drive * (0.28 * shear + bar * (0.11 + 0.046 * (line - 0.5))
    + 0.007 * sin(uv.y * 44.0 + u_time * 6.0));
  vec3 color = splitRGB(uv, drive * (0.009 + 0.036 * bar));
  vec3 echo = splitRGB(uv - vec2(0.058 * drive, 0.0), -0.027 * drive);
  color = mix(color, echo, vec3(0.29, 0.11, 0.32));
  color += vec3(0.68, 0.92, 1.0) * bar * line * 0.26;
  color *= 0.93 + 0.11 * sin(gl_FragCoord.y * 2.1);
  `,crt_overdrive:`
  float band = fract(uv.y * 0.86 - u_time * 0.29 + 0.3) - 0.5;
  float roll = exp(-band * band * 92.0);
  vec2 p = uv - 0.5;
  uv += drive * (p * dot(p, p) * 0.19 + vec2(0.031 * roll * sin(band * 30.0), 0.0));
  vec3 color = splitRGB(uv, drive * (0.008 + 0.03 * abs(p.x) + 0.023 * roll));
  vec2 d = vec2(0.006, 0.0);
  vec3 glow = (tap(uv + d) + tap(uv - d) + tap(uv + d.yx) + tap(uv - d.yx)) * 0.25;
  color += 0.59 * glow * glow + vec3(0.02, 0.14, 0.18) * roll;
  vec3 grille = 0.89 + 0.46 * cos(gl_FragCoord.x * 2.094395 + vec3(0.0, 2.094395, 4.18879));
  color *= grille * (0.88 + 0.31 * sin(gl_FragCoord.y * 1.571));
  `};function Xe(o){return`
uniform sampler2D u_tex;
uniform float u_time;
uniform float u_drive;
${be}
vec3 tap(vec2 uv) { return texture2D(u_tex, uv).rgb; }
vec3 splitRGB(vec2 uv, float shift) {
  vec2 dx = vec2(shift, 0.0);
  return vec3(tap(uv + dx).r, tap(uv).g, tap(uv - dx).b);
}
void main() {
  vec2 uv = v_uv;
  float drive = u_drive;
  ${Ne[o]}
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`}function ie(o,c){if(typeof c=="number")return c;if(!c)return o;if(c.pick)return c.pick.includes(o)?o:c.pick[0];const[s,h,d]=c.strength||c;return Math.max(s,Math.min(h,d==="int"?Math.round(o):o))}function ze(o,c=60){if(!Object.hasOwn(Se,o)||o==="off")return null;const{extreme:s}=Be(o),h=Number.isFinite(c)?Math.min(1,Math.max(0,c/100)):.6,d=s?{src:Xe(o),params:{}}:Ge.find(i=>i.name===o),T=s?{ranges:{}}:Le[o];if(!T||!d||d.options?.lut||d.options?.trigger||/\bu_(prev|age|lut)\b/.test(d.src))return null;const y={};for(const[i,n]of Object.entries(d.params))y[i]=ie(n.default,T.ranges[i]);function b(i,n){const l=T.ranges[i],[g,F]=l.strength||l;y[i]=ie(g+(F-g)*n,l)}if(o==="crt"&&(b("curvature",0),b("scan_intensity",.65+.35*h),b("mask",.65+.35*h)),o==="glitch"&&(b("intensity",.4+.6*h),b("speed",.25+.75*h),b("static",.4*h),b("rgb_shift",.45+.55*h),b("blocks",.3+.7*h)),o==="grain"&&(y.fps=24),o==="vhs"){for(const i of["jitter","tracking","bleed"])b(i,.35+.65*h);b("noise",.45*h)}const w=Object.keys(T.links||{})[0],r=T.ranges[w],e=r?.strength||r,u=o==="halftone"||o==="stained_glass",A=w?(e[1]-e[0])*(u?.01:.06):0,m=Object.hasOwn(y,"mix"),E=o==="glitch"?`
vec4 glitchSample(sampler2D tex, vec2 uv) {
  float strip = floor(uv.y * 27.0);
  float phase = sin(strip * 8.43 + u_time * 9.0);
  uv.x += u_artMix * 0.061 * smoothstep(0.61, 1.0, abs(phase)) * phase;
  vec2 dx = vec2((0.011 + 0.012 * abs(phase)) * u_artMix, 0.0);
  vec4 c = artSample(tex, uv);
  c.r = artSample(tex, uv + dx).r;
  c.b = artSample(tex, uv - dx).b;
  return c;
}`:"",P=d.src.replace(/\btexture2D\b/g,E?"glitchSample":"artSample").replace(/\bgl_FragColor\b/g,"artResult").replace("void main()","void artPass()");return{id:o,src:`
uniform vec2 u_artCrop;
${w?"":"uniform float u_artPulse;"}
${m?"":"uniform float u_artMix;"}
vec4 artResult;
vec4 artSample(sampler2D tex, vec2 uv) {
  vec2 p = uv - 0.5;
  ${w?"":"p *= 1.0 - u_artPulse * max(0.0, 1.0 - 4.0 * dot(p, p));"}
  return texture2D(tex, p * u_artCrop + 0.5);
}
${E?"vec4 glitchSample(sampler2D tex, vec2 uv);":""}
${P}
${E}
void main() {
  artPass();
  vec4 original = artSample(u_tex, v_uv);
  gl_FragColor = vec4(${m?"artResult.rgb":"mix(original.rgb, artResult.rgb, u_artMix)"}, original.a);
}`,values:y,nativeMix:m,link:w,extreme:s,timed:Ce(o),fps:T.cost==="heavy"?15:24,linkedValue:w?i=>ie(y[w]+A*i,r):null}}var Ie=`
uniform sampler2D u_tex;
uniform vec4 u_artRect;
uniform float u_time;
uniform float u_drive;
uniform float u_height;
${be}
void main() {
  vec2 size = u_artRect.zw - u_artRect.xy;
  vec2 uv = (v_uv - u_artRect.xy) / size;
  vec2 edge = abs(uv - 0.5) - 0.5;
  float beat = floor(u_time * 6.0);
  float y = uv.y * 160.0;
  float coarse = hash(floor(y * 0.23) + beat * 47.0);
  float fine = hash(floor(y) + beat * 107.0);
  float line = hash(floor(gl_FragCoord.y) + beat * 83.0);
  float strength = u_drive;
  float rip = (fine - 0.56) * (0.016 + 0.054 * coarse) * strength;
  float fragment = hash(floor(uv.x * 9.0 + fine * 4.0) + floor(y) * 11.0);
  if (edge.x < min(rip, 0.0) && edge.y < min(0.018 * strength * (fragment - 0.54), 0.0)) {
    uv.x += smoothstep(-0.07, 0.0, edge.x) * rip;
    vec4 cover = texture2D(u_tex, uv);
    gl_FragColor = cover.a > 0.0 ? cover : vec4(0.0);
    return;
  }

  // Thin, broken scanlines reach the info panel in either orientation.
  // Base their thickness on CSS pixels so the lines survive DPR changes.
  float track = (v_uv.y - u_artRect.y) * u_height + u_time * 17.0;
  float row = floor(track / 11.0);
  float center = mix(0.27, 0.73, hash(row + 3.0));
  float stripe = 1.0 - smoothstep(0.04, 0.12, abs(fract(track / 11.0) - center));
  float broken = mix(0.32, 1.0, hash(floor(v_uv.x * 15.0) + row * 13.0));
  float hair = stripe * broken * mix(0.09, 0.27, smoothstep(0.45, 0.85, hash(row)));
  float band = coarse * 0.53 + fine * 0.34 + line * 0.13;
  vec2 dist = max(edge, 0.0) * size;
  float reach = (0.036 + 0.53 * pow(band, 3.0)) * strength;
  float side = 1.0 - smoothstep(0.0, reach, dist.x);
  float end = 1.0 - smoothstep(0.0, reach * (0.1 + 0.43 * fragment), dist.y);
  float grain = hash(floor(gl_FragCoord.x / 5.0) + floor(gl_FragCoord.y) * 91.0);
  float trail = side * end * smoothstep(0.24, 0.74, band) * (0.54 + 0.46 * grain);
  float alpha = min(0.88, strength * (hair + trail * (0.37 + 0.51 * line)));
  if (alpha <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // Fold the adjacent image rows back into narrow, staggered horizontal
  // fragments. Pull the three guns from different points along each row.
  vec2 p = 1.0 - abs(mod(uv, 2.0) - 1.0);
  float inset = 0.04 + fine * 0.29;
  p.x = mix(p.x, 0.5, inset) + (line - 0.5) * 0.073;
  p.x = floor(p.x * 145.0) / 145.0;
  vec2 dx = vec2(0.013 + 0.081 * coarse, 0.0);
  vec4 mid = texture2D(u_tex, p);
  vec3 rgb = vec3(texture2D(u_tex, p + dx).r, mid.g, texture2D(u_tex, p - dx).b);
  vec3 tint = mix(vec3(0.0, 0.92, 1.0), vec3(1.0, 0.04, 0.47), step(0.51, line));
  float scan = 0.85 + 0.15 * sin(gl_FragCoord.y * 2.1);
  rgb = (rgb * 1.3 * mid.a + tint * (0.14 + 0.58 * grain)) * scan;
  if (hair > 0.0) rgb += mix(tint, vec3(1.0), hash(row + 1.0)) * 0.6;
  gl_FragColor = vec4(clamp(rgb, 0.0, 1.0), alpha);
}`;function He({art:o,hero:c,image:s,doc:h,win:d,signal:T,reducedMotion:y,isPlaying:b,isSilent:w}){let r,e,u,A,m,E,P,i,n,l,g,F,v=!1,O=null,S=null,K=null,$=!1,W=!1,G=!1,R=!1,N=!1,B=null,Q,x,j=0,X=null,_=0,M=0;const oe=()=>h.hidden||h.visibilityState==="hidden";function _e(){B!==null&&d.cancelAnimationFrame(B),B=null,X=null,Q?.(),Q=null,M=_=0}function C(){_e(),r&&(r.hidden=!0),v&&c.removeAttribute("data-art-bleed"),s.classList?.remove("has-art-fx")}function J(){l&&(e.bindFramebuffer(e.FRAMEBUFFER,null),e.useProgram(null),F&&e.deleteFramebuffer(F),g&&e.deleteTexture(g),l&&u.drop(l.key),F=g=l=null)}function ne(){C(),E?.disconnect(),P?.removeEventListener?.("change",H),P=null,d.removeEventListener?.("resize",z),h.removeEventListener("visibilitychange",I),$=!1,r&&(r.removeEventListener("webglcontextlost",le),r.removeEventListener("webglcontextrestored",se),r.remove()),e&&!R&&!e.isContextLost?.()&&(e.useProgram(null),J(),u?.destroy(),m&&e.deleteTexture(m),A&&e.deleteBuffer(A),e.getExtension?.("WEBGL_lose_context")?.loseContext()),F=g=l=null,S=O=r=E=e=u=i=m=A=null,R=!1,j=0}function le(a){a.preventDefault(),C(),R=!0,u?.lost(),F=g=l=null,O=i=m=A=null}function se(){R=!1,I()}function H(){P?.removeEventListener?.("change",H),P=d.matchMedia?.(`(resolution: ${d.devicePixelRatio||1}dppx)`),P?.addEventListener?.("change",H),z()}function ue(){r.style.width=r.style.height=r.style.borderRadius="",r.style.background=r.style.filter="",(v?c:o).appendChild(r)}function Ee(){r=h.createElement("canvas"),r.className="np-art-fx-canvas",r.setAttribute("aria-hidden","true"),r.hidden=!0;const a={alpha:!0,premultipliedAlpha:!1,antialias:!1,depth:!1,stencil:!1};e=r.getContext("webgl2",a);const t=e?"webgl2":"webgl";if(e||=r.getContext("webgl",a),!!e){if(u=Ue({gl:()=>e,mode:t,alive:()=>!R,internal:()=>!1,changed(){},stats:{compiles:0,failed:0,programsDeleted:0}}),r.addEventListener("webglcontextlost",le),r.addEventListener("webglcontextrestored",se),d.addEventListener?.("resize",z),ue(),d.ResizeObserver&&(E=new d.ResizeObserver(z),E.observe(s),c)){E.observe(c),E.observe(o);const f=c.querySelector?.(".np-info");f&&E.observe(f)}H()}}function Fe(){if(A=e.createBuffer(),m=e.createTexture(),!A||!m)throw new Error("Artwork texture unavailable");e.bindBuffer(e.ARRAY_BUFFER,A),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!0),fe(m)}function fe(a){e.bindTexture(e.TEXTURE_2D,a);for(const t of[e.TEXTURE_WRAP_S,e.TEXTURE_WRAP_T])e.texParameteri(e.TEXTURE_2D,t,e.CLAMP_TO_EDGE);for(const t of[e.TEXTURE_MIN_FILTER,e.TEXTURE_MAG_FILTER])e.texParameteri(e.TEXTURE_2D,t,e.LINEAR)}function Re(a,t,f,p,k,te){if(!l){if(l=u.start("art_bleed",Ie,!0),l.state!=="ready")throw new Error("Artwork composite unavailable");if(F=e.createFramebuffer(),g=e.createTexture(),!F||!g)throw new Error("Artwork framebuffer unavailable");fe(g)}if(l.width!==a||l.height!==t){e.bindTexture(e.TEXTURE_2D,g),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,a,t,0,e.RGBA,e.UNSIGNED_BYTE,null),e.bindFramebuffer(e.FRAMEBUFFER,F),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,g,0);const D=e.checkFramebufferStatus(e.FRAMEBUFFER);if(e.bindFramebuffer(e.FRAMEBUFFER,null),D!==e.FRAMEBUFFER_COMPLETE)throw new Error("Incomplete artwork framebuffer");l.width=a,l.height=t}e.useProgram(l.program),u.set1i(l,"u_tex",0),u.set1f(l,"u_height",S.outerHeight),e.uniform4f(u.location(l,"u_artRect"),f,1-p-te,f+k,1-p)}function Z(a,t,f,p){e.useProgram(a.program),e.viewport(0,0,f,p),e.bindTexture(e.TEXTURE_2D,t),e.enableVertexAttribArray(a.position),e.vertexAttribPointer(a.position,2,e.FLOAT,!1,0,0)}function ce(a=!0){const t=x.nowPlayingArtFxStrength/100,f=G?0:j;a&&(v&&(e.bindFramebuffer(e.FRAMEBUFFER,F),Z(i,m,l.width,l.height)),u.set1f(i,"u_time",n.timed?f:0),n.link?u.set1f(i,"u_"+n.link,n.linkedValue(_)):u.set1f(i,"u_artPulse",_*.016*t),n.extreme&&u.set1f(i,"u_drive",.46+.84*t+.22*_),e.drawArrays(e.TRIANGLES,0,3)),v&&(e.bindFramebuffer(e.FRAMEBUFFER,null),Z(l,g,r.width,r.height),u.set1f(l,"u_time",f),u.set1f(l,"u_drive",Math.sqrt(t)*(n.extreme?1.45:1)*(1+.14*_)),e.drawArrays(e.TRIANGLES,0,3))}function Y(){B===null&&(B=d.requestAnimationFrame(ye))}function ye(a){if(B=null,N||R||!r||r.hidden||G)return;if(!ee()||e.isContextLost?.())return C();const t=1e3/n.fps,f=X===null?t:a-X;if(f<t)return Y();X=a;const p=Math.min(.1,f/1e3);(n.timed||v)&&(j+=p*.55);const k=_;_+=(M-_)*(1-Math.exp(-p*6)),Math.abs(M-_)<.003&&(_=M),ce(n.timed||k!==_),n.timed||v||_!==M?Y():X=null}function we(a){const t=a.active&&b?.()&&!w?.()?Math.min(1,Math.max(0,.7*(a.bass||0)+.3*(a.level||0))):0;(Math.abs(M-t)>=.003||M!==0&&t===0)&&(M=t,Y())}function de(){const a=s.getBoundingClientRect(),t=v?c.getBoundingClientRect():a;return{width:a.width,height:a.height,dpr:d.devicePixelRatio,outerWidth:t.width,outerHeight:t.height,left:v?a.left-t.left:0,top:v?a.top-t.top:0}}function z(){if(!S||N||R||W||oe())return;const a=de();Object.keys(a).some(t=>a[t]!==S[t])&&I()}function ee(){return!W&&!oe()&&!c?.hidden&&!o.hidden&&!s.hidden&&s.complete&&s.naturalWidth>0&&s.naturalHeight>0&&(s.currentSrc||s.src)}function I(){if(N||!n||R||(C(),!ee()))return;const a=s.currentSrc||s.src;if(a!==K)try{if(r||Ee(),!e)return;S=de();const t=S,{outerWidth:f,outerHeight:p,left:k,top:te}=t;if(!t.width||!t.height||!f||!p)return;const D=d.getComputedStyle(s),re=s.naturalWidth/s.naturalHeight,he=D.objectFit==="contain",L=he?Math.min(t.width,t.height*re):t.width,U=he?Math.min(t.height,t.width/re):t.height,ae=Math.min(d.devicePixelRatio||1,2048/Math.max(L,U)),V=Math.max(1,Math.round(L*ae)),q=Math.max(1,Math.round(U*ae)),ve=Math.min(ae,3072/Math.max(f,p)),pe=v?Math.max(1,Math.round(f*ve)):V,me=v?Math.max(1,Math.round(p*ve)):q;if(v||(r.style.width=L+"px",r.style.height=U+"px",r.style.borderRadius=D.borderRadius,r.style.background=D.background,r.style.filter=D.filter),r.width!==pe&&(r.width=pe),r.height!==me&&(r.height=me),m||Fe(),i?.key!==n.id&&(i&&(e.useProgram(null),u.drop(i.key)),i=u.start(n.id,n.src,!0)),i.state!=="ready")return;if(e.bindTexture(e.TEXTURE_2D,m),O!==a){if(e.texImage2D(e.TEXTURE_2D,0,e.RGBA,e.RGBA,e.UNSIGNED_BYTE,s),e.getError()!==e.NO_ERROR)return;O=a}v&&Re(V,q,(k+(t.width-L)/2)/f,(te+(t.height-U)/2)/p,L/f,U/p),Z(i,m,V,q),u.set1i(i,"u_tex",0),e.uniform2f(u.location(i,"u_resolution"),V,q);const ge=L/U/re;e.uniform2f(u.location(i,"u_artCrop"),Math.min(1,ge),Math.min(1,1/ge));for(const[Me,ke]of Object.entries(n.values))u.set1f(i,"u_"+Me,ke);const xe=x.nowPlayingArtFxStrength/100;if(u.set1f(i,n.nativeMix?"u_mix":"u_artMix",n.extreme?1-(1-xe)**2:xe),G=y(),ce(),e.getError()!==e.NO_ERROR||e.isContextLost?.()||(r.hidden=!1,v&&c.setAttribute("data-art-bleed","on"),s.classList?.add("has-art-fx"),G))return;x.nowPlayingArtFxReactive&&(Q=T?.subscribe(we,{fps:n.fps})),(n.timed||v)&&Y()}catch(t){t?.name==="SecurityError"&&(K=a),C(),e&&!R&&J()}}function Ae(a){if(N)return;W=!1;const t=x;if(x=Pe(a),!x.nowPlayingArtFxStrength||x.nowPlayingArtFx==="off"){n=null,K=null,$&&ne();return}const f=!!(c&&x.nowPlayingArtFxBleed);v!==f&&(C(),e&&!R&&J(),v=f,e&&ue());const p=n?.id!==x.nowPlayingArtFx,k=t?.nowPlayingArtFxStrength!==x.nowPlayingArtFxStrength;if(p&&(j=0),(p||k)&&(n=ze(x.nowPlayingArtFx,x.nowPlayingArtFxStrength)),$||(h.addEventListener("visibilitychange",I),$=!0),!p&&!k&&!r?.hidden&&ee()&&O===(s.currentSrc||s.src)&&G===y()&&t.nowPlayingArtFxReactive===x.nowPlayingArtFxReactive){z();return}I()}function Te(){N=!0,ne()}return{update:Ae,hide(){W=!0,C()},destroy:Te}}export{He as createArtFx};
