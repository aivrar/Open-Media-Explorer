import{a as Ge,i as Xe,n as Ie,r as We}from"./now-playing-art-DMJpG0_q.js";import{_ as $e,s as je,t as qe}from"./fx-programs-Cyjta2P-.js";import He from"./post-fx-library-D0_JhiRH.js";var Ye=[...He({}).PostFxLibrary.list(),...$e],Ce=`
float hash(float n) {
  vec3 p = fract(vec3(n) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}`,Qe={cyber_glitch:`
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
  `};function Ve(n){return`
uniform sampler2D u_tex;
uniform float u_time;
uniform float u_drive;
${Ce}
vec3 tap(vec2 uv) { return texture2D(u_tex, uv).rgb; }
vec3 splitRGB(vec2 uv, float shift) {
  vec2 dx = vec2(shift, 0.0);
  return vec3(tap(uv + dx).r, tap(uv).g, tap(uv - dx).b);
}
void main() {
  vec2 uv = v_uv;
  float drive = u_drive;
  ${Qe[n]}
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`}function Te(n,l){if(typeof l=="number")return l;if(!l)return n;if(l.pick)return l.pick.includes(n)?n:l.pick[0];const[u,p,c]=l.strength||l;return Math.max(u,Math.min(p,c==="int"?Math.round(n):n))}function Ke(n,l=60){if(!Object.hasOwn(Ie,n)||n==="off")return null;const{extreme:u}=We(n),p=Number.isFinite(l)?Math.min(1,Math.max(0,l/100)):.6,c=u?{src:Ve(n),params:{}}:Ye.find(i=>i.name===n),D=u?{ranges:{}}:je[n];if(!D||!c||c.options?.lut||c.options?.trigger||/\bu_(prev|age|lut)\b/.test(c.src))return null;const M={};for(const[i,_]of Object.entries(c.params))M[i]=Te(_.default,D.ranges[i]);function b(i,_){const m=D.ranges[i],[E,C]=m.strength||m;M[i]=Te(E+(C-E)*_,m)}if(n==="crt"&&(b("curvature",0),b("scan_intensity",.65+.35*p),b("mask",.65+.35*p)),n==="glitch"&&(b("intensity",.4+.6*p),b("speed",.25+.75*p),b("static",.4*p),b("rgb_shift",.45+.55*p),b("blocks",.3+.7*p)),n==="grain"&&(M.fps=24),n==="vhs"){for(const i of["jitter","tracking","bleed"])b(i,.35+.65*p);b("noise",.45*p)}const $=Object.hasOwn(M,"mix"),a=n==="glitch"?`
vec4 glitchSample(sampler2D tex, vec2 uv) {
  float strip = floor(uv.y * 27.0);
  float phase = sin(strip * 8.43 + u_time * 9.0);
  uv.x += u_artMix * 0.061 * smoothstep(0.61, 1.0, abs(phase)) * phase;
  vec2 dx = vec2((0.011 + 0.012 * abs(phase)) * u_artMix, 0.0);
  vec4 c = artSample(tex, uv);
  c.r = artSample(tex, uv + dx).r;
  c.b = artSample(tex, uv - dx).b;
  return c;
}`:"",e=c.src.replace(/\btexture2D\b/g,a?"glitchSample":"artSample").replace(/\bv_uv\b/g,"artUv").replace(/\bgl_FragCoord\b/g,"artCoord").replace(/\bgl_FragColor\b/g,"artResult").replace("void main()","void artPass()");return{id:n,src:`
uniform vec2 u_artCrop;
uniform float u_artPulse;
uniform vec2 u_artSize;
${$?"":"uniform float u_artMix;"}
vec2 artUv;
vec4 artCoord;
vec4 artResult;
vec4 artSample(sampler2D tex, vec2 uv) {
  return texture2D(tex, (uv - 0.5) * u_artCrop + 0.5);
}
${a?"vec4 glitchSample(sampler2D tex, vec2 uv);":""}
${e}
${a}
void main() {
  artUv = v_uv;
  artCoord = gl_FragCoord;
  if (u_artPulse > 0.0) {
    // A radial twist preserves area. Warp the finished effect's coordinates,
    // including screen-space patterns, without pulsing its color or exposure.
    vec2 p = v_uv - 0.5;
    float falloff = max(0.0, 1.0 - 4.0 * dot(p, p));
    float angle = u_artPulse * falloff * falloff;
    float c = cos(angle);
    float s = sin(angle);
    artUv = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
    artCoord.xy += (artUv - v_uv) * u_artSize;
  }
  artPass();
  vec4 original = artSample(u_tex, artUv);
  gl_FragColor = vec4(${$?"artResult.rgb":"mix(original.rgb, artResult.rgb, u_artMix)"}, original.a);
}`,values:M,nativeMix:$,extreme:u,timed:Xe(n),fps:D.cost==="heavy"?15:24}}var Se=new Set(["glitch","vhs","crt","cyber_glitch","signal_tear","crt_overdrive"]),Je=`
uniform sampler2D u_tex;
uniform vec4 u_artRect;
uniform float u_time;
uniform float u_drive;
uniform float u_spillPulse;
uniform vec2 u_paneSize;
uniform float u_radius;
uniform float u_glitch;
uniform float u_light;
${Ce}
void main() {
  vec2 size = (u_artRect.zw - u_artRect.xy) * u_paneSize;
  vec2 pos = (v_uv - u_artRect.xy) * u_paneSize;
  vec2 uv = pos / size;
  // Signed distance in CSS pixels, independent of canvas resolution.
  float shortSide = min(size.x, size.y);
  float radius = min(u_radius, shortSide * 0.5);
  vec2 q = abs(pos - size * 0.5) - size * 0.5 + radius;
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
  float coverMask = 1.0 - smoothstep(-0.65, 0.65, sd);
  vec4 cover = texture2D(u_tex, clamp(uv, 0.0, 1.0));
  if (sd < -0.65) {
    gl_FragColor = cover;
    return;
  }
  float limit = min(32.0, shortSide * 0.11);
  if (sd >= limit) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float d = max(sd, 0.0);
  float beat = floor(u_time * 6.0);
  float row = floor(pos.y);
  float fine = hash(row + beat * 107.0);
  float coarse = hash(floor(row * 0.23) + beat * 47.0);
  float rip = max(fine - 0.56, 0.0) * (0.32 + 0.58 * coarse);
  float reach = limit * min(1.0, (0.56 + rip * u_glitch) * (0.65 + 0.45 * u_drive));
  float feather = exp(-2.8 * d / limit) * (1.0 - smoothstep(0.0, limit, d));
  float hair = (1.0 - smoothstep(0.02, 0.12, abs(fract((pos.y + u_time * 17.0) / 11.0) - 0.5))) * feather;
  float trail = (1.0 - smoothstep(0.0, reach, d)) * feather;
  float alpha = (0.62 * trail + u_glitch * 0.24 * hair) * min(1.0, u_drive);
  alpha *= (1.0 - coverMask) * mix(1.0, 0.48, u_light);

  // Reflect nearby edge pixels. Only analog and glitch modes split channels.
  vec2 p = 1.0 - abs(mod(uv, 2.0) - 1.0);
  p = mix(p, vec2(0.5), 0.035 + 0.12 * u_spillPulse + 0.08 * d / limit);
  vec4 sampleColor = texture2D(u_tex, p);
  vec3 rgb = sampleColor.rgb;
  if (u_glitch > 0.5) {
    vec2 dx = vec2(0.012 + rip * 0.05, 0.0);
    rgb = vec3(texture2D(u_tex, p + dx).r, rgb.g, texture2D(u_tex, p - dx).b);
    vec3 tint = mix(vec3(0.0, 0.92, 1.0), vec3(1.0, 0.04, 0.47), step(0.51, fine));
    rgb = mix(rgb, tint, (0.14 + 0.25 * coarse) * (1.0 - 0.5 * u_light));
  }
  float artAlpha = coverMask * cover.a;
  alpha *= sampleColor.a;
  float total = artAlpha + alpha;
  gl_FragColor = vec4((cover.rgb * artAlpha + rgb * alpha) / max(0.0001, total), total);
}`;function rt({art:n,hero:l,image:u,doc:p,win:c,signal:D,reducedMotion:M,isPlaying:b,isSilent:$}){let a,e,i,_,m,E,C,h,d,s,y,A,v=!1,ie="system",j;const Pe=()=>ie==="light"||ie==="system"&&j?.matches;let q=null,T=null,oe=null,J=!1,Z=!1,z=!1,F=!1,H=!1,w=null,le,g,ee=0,P=null,R=0,O=0,S=0,N=0,ne=0,se=0;const he=()=>p.hidden||p.visibilityState==="hidden",ve=()=>b?.()&&!$?.();function ue(){O=R=S=N=ne=se=0}function ke(){w!==null&&c.cancelAnimationFrame(w),w=null,P=null,le?.(),le=null,ue()}function k(){ke(),a&&(a.hidden=!0),v&&(l.removeAttribute("data-art-bleed"),l.removeAttribute("data-art-fx-glitch")),u.classList?.remove("has-art-fx")}function ce(){s&&(e.bindFramebuffer(e.FRAMEBUFFER,null),e.useProgram(null),A&&e.deleteFramebuffer(A),y&&e.deleteTexture(y),s&&i.drop(s.key),A=y=s=null)}function pe(){k(),E?.disconnect(),C?.removeEventListener?.("change",te),C=null,j?.removeEventListener?.("change",L),j=null,c.removeEventListener?.("resize",L),p.removeEventListener("visibilitychange",Q),J=!1,a&&(a.removeEventListener("webglcontextlost",me),a.removeEventListener("webglcontextrestored",ge),a.remove()),e&&!F&&!e.isContextLost?.()&&(e.useProgram(null),ce(),i?.destroy(),m&&e.deleteTexture(m),_&&e.deleteBuffer(_),e.getExtension?.("WEBGL_lose_context")?.loseContext()),A=y=s=null,T=q=a=E=e=i=h=m=_=null,F=!1,ee=0}function me(r){r.preventDefault(),k(),F=!0,i?.lost(),A=y=s=null,q=h=m=_=null}function ge(){F=!1,Q()}function te(){C?.removeEventListener?.("change",te),C=c.matchMedia?.(`(resolution: ${c.devicePixelRatio||1}dppx)`),C?.addEventListener?.("change",te),L()}function xe(){a.style.width=a.style.height=a.style.borderRadius="",a.style.background=a.style.filter="",(v?l:n).appendChild(a)}function Le(){a=p.createElement("canvas"),a.className="np-art-fx-canvas",a.setAttribute("aria-hidden","true"),a.hidden=!0;const r={alpha:!0,premultipliedAlpha:!1,antialias:!1,depth:!1,stencil:!1};e=a.getContext("webgl2",r);const t=e?"webgl2":"webgl";if(e||=a.getContext("webgl",r),!!e){if(i=qe({gl:()=>e,mode:t,alive:()=>!F,internal:()=>!1,changed(){},stats:{compiles:0,failed:0,programsDeleted:0}}),a.addEventListener("webglcontextlost",me),a.addEventListener("webglcontextrestored",ge),j=c.matchMedia?.("(prefers-color-scheme: light)"),j?.addEventListener?.("change",L),c.addEventListener?.("resize",L),xe(),c.ResizeObserver&&(E=new c.ResizeObserver(L),E.observe(u),l)){E.observe(l),E.observe(n);const o=l.querySelector?.(".np-info");o&&E.observe(o)}te()}}function Be(){if(_=e.createBuffer(),m=e.createTexture(),!_||!m)throw new Error("Artwork texture unavailable");e.bindBuffer(e.ARRAY_BUFFER,_),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!0),be(m)}function be(r){e.bindTexture(e.TEXTURE_2D,r);for(const t of[e.TEXTURE_WRAP_S,e.TEXTURE_WRAP_T])e.texParameteri(e.TEXTURE_2D,t,e.CLAMP_TO_EDGE);for(const t of[e.TEXTURE_MIN_FILTER,e.TEXTURE_MAG_FILTER])e.texParameteri(e.TEXTURE_2D,t,e.LINEAR)}function Ue(r,t,o,f,x,B){if(!s){if(s=i.start("art_bleed",Je,!0),s.state!=="ready")throw new Error("Artwork composite unavailable");if(A=e.createFramebuffer(),y=e.createTexture(),!A||!y)throw new Error("Artwork framebuffer unavailable");be(y)}if(s.width!==r||s.height!==t){e.bindTexture(e.TEXTURE_2D,y),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,r,t,0,e.RGBA,e.UNSIGNED_BYTE,null),e.bindFramebuffer(e.FRAMEBUFFER,A),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,y,0);const X=e.checkFramebufferStatus(e.FRAMEBUFFER);if(e.bindFramebuffer(e.FRAMEBUFFER,null),X!==e.FRAMEBUFFER_COMPLETE)throw new Error("Incomplete artwork framebuffer");s.width=r,s.height=t}e.useProgram(s.program),i.set1i(s,"u_tex",0);const U=c.getComputedStyle(u),G=parseFloat(U.borderTopLeftRadius)||parseFloat(c.getComputedStyle(n).borderTopLeftRadius)||0;e.uniform2f(i.location(s,"u_paneSize"),T.outerWidth,T.outerHeight),i.set1f(s,"u_radius",G),i.set1f(s,"u_glitch",Se.has(d.id)?1:0),i.set1f(s,"u_light",T.light?1:0),l.style?.setProperty&&(l.style.setProperty("--np-fx-inset",[f,1-o-x,1-f-B,o].map(X=>X*100+"%").join(" ")),l.style.setProperty("--np-fx-radius",G+"px"),l.style.setProperty("--np-fx-background",U.background)),e.uniform4f(i.location(s,"u_artRect"),o,1-f-B,o+x,1-f)}function fe(r,t,o,f){e.useProgram(r.program),e.viewport(0,0,o,f),e.bindTexture(e.TEXTURE_2D,t),e.enableVertexAttribArray(r.position),e.vertexAttribPointer(r.position,2,e.FLOAT,!1,0,0)}function _e(){e.useProgram(h.program);for(const[t,o]of Object.entries(d.values))i.set1f(h,"u_"+t,o);const r=g.nowPlayingArtFxStrength/100;i.set1f(h,d.nativeMix?"u_mix":"u_artMix",d.extreme?1-(1-r)**2:r)}function re(r=!0){const t=g.nowPlayingArtFxStrength/100,o=z?0:ee;r&&(v&&(e.bindFramebuffer(e.FRAMEBUFFER,A),fe(h,m,s.width,s.height)),i.set1f(h,"u_time",d.timed?o:0),i.set1f(h,"u_artPulse",R*t),d.extreme&&i.set1f(h,"u_drive",.46+.84*t),e.drawArrays(e.TRIANGLES,0,3)),v&&(e.bindFramebuffer(e.FRAMEBUFFER,null),fe(s,y,a.width,a.height),i.set1f(s,"u_time",o),i.set1f(s,"u_drive",Math.sqrt(t)*(d.extreme?1.45:1)),i.set1f(s,"u_spillPulse",R*Math.sqrt(t)),e.drawArrays(e.TRIANGLES,0,3))}function Y(){w===null&&(w=c.requestAnimationFrame(De))}function De(r){if(w=null,H||F||!a||a.hidden||z)return;if(!ae()||e.isContextLost?.())return k();if(!Number.isFinite(r))return Y();const t=1e3/d.fps,o=P===null||r<P?t:r-P;if(o<t)return Y();P=r;const f=Math.min(.1,o/1e3),x=R;ve()?(S=ye(S,N,f,8),R=Math.max(O,S,ye(R,S,f,13)),O=0):ue(),(d.timed||v)&&(ee+=f*.55),re(d.timed||x!==R),d.timed||v||R!==S||S!==N?Y():P=null}function ye(r,t,o,f){const x=(r-t)*Math.exp(-o*f);return Math.abs(x)<.003?t:t+x}function Ee(){const r=R>0;ue(),r&&!a?.hidden&&ae()&&!e?.isContextLost?.()&&re(),!d?.timed&&!v&&w!==null&&(c.cancelAnimationFrame(w),w=P=null)}function ze(r){if(z||!g.nowPlayingArtFxReactive)return;if(!r.active||!ve())return Ee();const t=Number.isFinite(r.bass)?Math.max(0,Math.min(1,r.bass)):0,o=Number.isFinite(r.level)?Math.max(0,Math.min(1,r.level)):0,f=2.4*Math.max(0,t-ne)+1.2*Math.max(0,o-se);ne=t,se=o,N=.32*t+.12*o,f>=.045&&(O=Math.max(O,Math.min(1,N+f))),(O>R||N!==S)&&Y()}function Fe(){const r=u.getBoundingClientRect(),t=v?l.getBoundingClientRect():r;return{width:r.width,height:r.height,dpr:c.devicePixelRatio,outerWidth:t.width,outerHeight:t.height,light:v&&!!Pe(),left:v?r.left-t.left:0,top:v?r.top-t.top:0}}function L(){if(!T||H||F||Z||he())return;const r=Fe();Object.keys(r).some(t=>r[t]!==T[t])&&Q()}function ae(){return!Z&&!he()&&!l?.hidden&&!n.hidden&&!u.hidden&&u.complete&&u.naturalWidth>0&&u.naturalHeight>0&&(u.currentSrc||u.src)}function Q(){if(H||!d||F||(k(),!ae()))return;const r=u.currentSrc||u.src;if(r!==oe)try{if(a||Le(),!e)return;T=Fe();const t=T,{outerWidth:o,outerHeight:f,left:x,top:B}=t;if(!t.width||!t.height||!o||!f)return;const U=c.getComputedStyle(u),G=u.naturalWidth/u.naturalHeight,X=U.objectFit==="contain",I=X?Math.min(t.width,t.height*G):t.width,W=X?Math.min(t.height,t.width/G):t.height,de=Math.min(c.devicePixelRatio||1,2048/Math.max(I,W)),V=Math.max(1,Math.round(I*de)),K=Math.max(1,Math.round(W*de)),Re=Math.min(de,3072/Math.max(o,f)),Ae=v?Math.max(1,Math.round(o*Re)):V,we=v?Math.max(1,Math.round(f*Re)):K;if(v||(a.style.width=I+"px",a.style.height=W+"px",a.style.borderRadius=U.borderRadius,a.style.background=U.background,a.style.filter=U.filter),a.width!==Ae&&(a.width=Ae),a.height!==we&&(a.height=we),m||Be(),h?.key!==d.id&&(h&&(e.useProgram(null),i.drop(h.key)),h=i.start(d.id,d.src,!0)),h.state!=="ready")return;if(e.bindTexture(e.TEXTURE_2D,m),q!==r){if(e.texImage2D(e.TEXTURE_2D,0,e.RGBA,e.RGBA,e.UNSIGNED_BYTE,u),e.getError()!==e.NO_ERROR)return;q=r}v&&Ue(V,K,(x+(t.width-I)/2)/o,(B+(t.height-W)/2)/f,I/o,W/f),fe(h,m,V,K),i.set1i(h,"u_tex",0),e.uniform2f(i.location(h,"u_resolution"),V,K),e.uniform2f(i.location(h,"u_artSize"),V,K);const Me=I/W/G;if(e.uniform2f(i.location(h,"u_artCrop"),Math.min(1,Me),Math.min(1,1/Me)),_e(),z=M(),re(),e.getError()!==e.NO_ERROR||e.isContextLost?.()||(a.hidden=!1,v&&(l.setAttribute("data-art-bleed","on"),Se.has(d.id)&&l.setAttribute("data-art-fx-glitch","true")),u.classList?.add("has-art-fx"),z))return;g.nowPlayingArtFxReactive&&(le=D?.subscribe(ze,{fps:30})),(d.timed||v)&&Y()}catch(t){t?.name==="SecurityError"&&(oe=r),k(),e&&!F&&ce()}}function Oe(r){if(H)return;Z=!1;const t=g;if(ie=r.theme||p.documentElement?.dataset?.theme||"system",g=Ge(r),!g.nowPlayingArtFxStrength||g.nowPlayingArtFx==="off"){d=null,oe=null,J&&pe();return}const o=!!(l&&g.nowPlayingArtFxBleed),f=v!==o;f&&(k(),e&&!F&&ce(),v=o,e&&xe());const x=d?.id!==g.nowPlayingArtFx,B=t?.nowPlayingArtFxStrength!==g.nowPlayingArtFxStrength;if(x&&(ee=0),(x||B)&&(d=Ke(g.nowPlayingArtFx,g.nowPlayingArtFxStrength)),J||(p.addEventListener("visibilitychange",Q),J=!0),!x&&!f&&a&&!a.hidden&&ae()&&q===(u.currentSrc||u.src)&&z===M()&&t.nowPlayingArtFxReactive===g.nowPlayingArtFxReactive){B&&(_e(),re()),L();return}Q()}function Ne(){H=!0,pe()}return{update:Oe,resetAudio:Ee,hide(){Z=!0,k()},destroy:Ne}}export{rt as createArtFx};
