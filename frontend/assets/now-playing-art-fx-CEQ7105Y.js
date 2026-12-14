import{a as De,i as Ne,n as Oe,r as ze}from"./now-playing-art-DMJpG0_q.js";import{_ as Ge,s as Xe,t as Ie}from"./fx-programs-Cyjta2P-.js";import We from"./post-fx-library-D0_JhiRH.js";var $e=[...We({}).PostFxLibrary.list(),...Ge],Me=`
float hash(float n) {
  vec3 p = fract(vec3(n) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}`,je={cyber_glitch:`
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
  `};function He(n){return`
uniform sampler2D u_tex;
uniform float u_time;
uniform float u_drive;
${Me}
vec3 tap(vec2 uv) { return texture2D(u_tex, uv).rgb; }
vec3 splitRGB(vec2 uv, float shift) {
  vec2 dx = vec2(shift, 0.0);
  return vec3(tap(uv + dx).r, tap(uv).g, tap(uv - dx).b);
}
void main() {
  vec2 uv = v_uv;
  float drive = u_drive;
  ${je[n]}
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`}function Ae(n,f){if(typeof f=="number")return f;if(!f)return n;if(f.pick)return f.pick.includes(n)?n:f.pick[0];const[l,p,c]=f.strength||f;return Math.max(l,Math.min(p,c==="int"?Math.round(n):n))}function Ye(n,f=60){if(!Object.hasOwn(Oe,n)||n==="off")return null;const{extreme:l}=ze(n),p=Number.isFinite(f)?Math.min(1,Math.max(0,f/100)):.6,c=l?{src:He(n),params:{}}:$e.find(i=>i.name===n),S=l?{ranges:{}}:Xe[n];if(!S||!c||c.options?.lut||c.options?.trigger||/\bu_(prev|age|lut)\b/.test(c.src))return null;const M={};for(const[i,_]of Object.entries(c.params))M[i]=Ae(_.default,S.ranges[i]);function x(i,_){const m=S.ranges[i],[R,C]=m.strength||m;M[i]=Ae(R+(C-R)*_,m)}if(n==="crt"&&(x("curvature",0),x("scan_intensity",.65+.35*p),x("mask",.65+.35*p)),n==="glitch"&&(x("intensity",.4+.6*p),x("speed",.25+.75*p),x("static",.4*p),x("rgb_shift",.45+.55*p),x("blocks",.3+.7*p)),n==="grain"&&(M.fps=24),n==="vhs"){for(const i of["jitter","tracking","bleed"])x(i,.35+.65*p);x("noise",.45*p)}const X=Object.hasOwn(M,"mix"),a=n==="glitch"?`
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
${X?"":"uniform float u_artMix;"}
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
  gl_FragColor = vec4(${X?"artResult.rgb":"mix(original.rgb, artResult.rgb, u_artMix)"}, original.a);
}`,values:M,nativeMix:X,extreme:l,timed:Ne(n),fps:S.cost==="heavy"?15:24}}var qe=`
uniform sampler2D u_tex;
uniform vec4 u_artRect;
uniform float u_time;
uniform float u_drive;
uniform float u_spillPulse;
uniform float u_height;
${Me}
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
  vec2 sampleUv = uv + u_spillPulse * vec2((fine - 0.5) * 0.26, (coarse - 0.5) * 0.16);
  vec2 p = 1.0 - abs(mod(sampleUv, 2.0) - 1.0);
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
}`;function Je({art:n,hero:f,image:l,doc:p,win:c,signal:S,reducedMotion:M,isPlaying:x,isSilent:X}){let a,e,i,_,m,R,C,d,h,s,F,w,v=!1,I=null,B=null,te=null,V=!1,K=!1,U=!1,y=!1,W=!1,A=null,re,g,Q=0,P=null,E=0,L=0,T=0,D=0,ae=0,ie=0;const fe=()=>p.hidden||p.visibilityState==="hidden",ce=()=>x?.()&&!X?.();function oe(){L=E=T=D=ae=ie=0}function Te(){A!==null&&c.cancelAnimationFrame(A),A=null,P=null,re?.(),re=null,oe()}function k(){Te(),a&&(a.hidden=!0),v&&f.removeAttribute("data-art-bleed"),l.classList?.remove("has-art-fx")}function ne(){s&&(e.bindFramebuffer(e.FRAMEBUFFER,null),e.useProgram(null),w&&e.deleteFramebuffer(w),F&&e.deleteTexture(F),s&&i.drop(s.key),w=F=s=null)}function de(){k(),R?.disconnect(),C?.removeEventListener?.("change",J),C=null,c.removeEventListener?.("resize",j),p.removeEventListener("visibilitychange",H),V=!1,a&&(a.removeEventListener("webglcontextlost",he),a.removeEventListener("webglcontextrestored",ve),a.remove()),e&&!y&&!e.isContextLost?.()&&(e.useProgram(null),ne(),i?.destroy(),m&&e.deleteTexture(m),_&&e.deleteBuffer(_),e.getExtension?.("WEBGL_lose_context")?.loseContext()),w=F=s=null,B=I=a=R=e=i=d=m=_=null,y=!1,Q=0}function he(r){r.preventDefault(),k(),y=!0,i?.lost(),w=F=s=null,I=d=m=_=null}function ve(){y=!1,H()}function J(){C?.removeEventListener?.("change",J),C=c.matchMedia?.(`(resolution: ${c.devicePixelRatio||1}dppx)`),C?.addEventListener?.("change",J),j()}function pe(){a.style.width=a.style.height=a.style.borderRadius="",a.style.background=a.style.filter="",(v?f:n).appendChild(a)}function Ce(){a=p.createElement("canvas"),a.className="np-art-fx-canvas",a.setAttribute("aria-hidden","true"),a.hidden=!0;const r={alpha:!0,premultipliedAlpha:!1,antialias:!1,depth:!1,stencil:!1};e=a.getContext("webgl2",r);const t=e?"webgl2":"webgl";if(e||=a.getContext("webgl",r),!!e){if(i=Ie({gl:()=>e,mode:t,alive:()=>!y,internal:()=>!1,changed(){},stats:{compiles:0,failed:0,programsDeleted:0}}),a.addEventListener("webglcontextlost",he),a.addEventListener("webglcontextrestored",ve),c.addEventListener?.("resize",j),pe(),c.ResizeObserver&&(R=new c.ResizeObserver(j),R.observe(l),f)){R.observe(f),R.observe(n);const o=f.querySelector?.(".np-info");o&&R.observe(o)}J()}}function Pe(){if(_=e.createBuffer(),m=e.createTexture(),!_||!m)throw new Error("Artwork texture unavailable");e.bindBuffer(e.ARRAY_BUFFER,_),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!0),me(m)}function me(r){e.bindTexture(e.TEXTURE_2D,r);for(const t of[e.TEXTURE_WRAP_S,e.TEXTURE_WRAP_T])e.texParameteri(e.TEXTURE_2D,t,e.CLAMP_TO_EDGE);for(const t of[e.TEXTURE_MIN_FILTER,e.TEXTURE_MAG_FILTER])e.texParameteri(e.TEXTURE_2D,t,e.LINEAR)}function ke(r,t,o,u,b,N){if(!s){if(s=i.start("art_bleed",qe,!0),s.state!=="ready")throw new Error("Artwork composite unavailable");if(w=e.createFramebuffer(),F=e.createTexture(),!w||!F)throw new Error("Artwork framebuffer unavailable");me(F)}if(s.width!==r||s.height!==t){e.bindTexture(e.TEXTURE_2D,F),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,r,t,0,e.RGBA,e.UNSIGNED_BYTE,null),e.bindFramebuffer(e.FRAMEBUFFER,w),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,F,0);const O=e.checkFramebufferStatus(e.FRAMEBUFFER);if(e.bindFramebuffer(e.FRAMEBUFFER,null),O!==e.FRAMEBUFFER_COMPLETE)throw new Error("Incomplete artwork framebuffer");s.width=r,s.height=t}e.useProgram(s.program),i.set1i(s,"u_tex",0),i.set1f(s,"u_height",B.outerHeight),e.uniform4f(i.location(s,"u_artRect"),o,1-u-N,o+b,1-u)}function le(r,t,o,u){e.useProgram(r.program),e.viewport(0,0,o,u),e.bindTexture(e.TEXTURE_2D,t),e.enableVertexAttribArray(r.position),e.vertexAttribPointer(r.position,2,e.FLOAT,!1,0,0)}function ge(){e.useProgram(d.program);for(const[t,o]of Object.entries(h.values))i.set1f(d,"u_"+t,o);const r=g.nowPlayingArtFxStrength/100;i.set1f(d,h.nativeMix?"u_mix":"u_artMix",h.extreme?1-(1-r)**2:r)}function Z(r=!0){const t=g.nowPlayingArtFxStrength/100,o=U?0:Q;r&&(v&&(e.bindFramebuffer(e.FRAMEBUFFER,w),le(d,m,s.width,s.height)),i.set1f(d,"u_time",h.timed?o:0),i.set1f(d,"u_artPulse",E*t),h.extreme&&i.set1f(d,"u_drive",.46+.84*t),e.drawArrays(e.TRIANGLES,0,3)),v&&(e.bindFramebuffer(e.FRAMEBUFFER,null),le(s,F,a.width,a.height),i.set1f(s,"u_time",o),i.set1f(s,"u_drive",Math.sqrt(t)*(h.extreme?1.45:1)),i.set1f(s,"u_spillPulse",E*Math.sqrt(t)),e.drawArrays(e.TRIANGLES,0,3))}function $(){A===null&&(A=c.requestAnimationFrame(Se))}function Se(r){if(A=null,W||y||!a||a.hidden||U)return;if(!ee()||e.isContextLost?.())return k();if(!Number.isFinite(r))return $();const t=1e3/h.fps,o=P===null||r<P?t:r-P;if(o<t)return $();P=r;const u=Math.min(.1,o/1e3),b=E;ce()?(T=xe(T,D,u,8),E=Math.max(L,T,xe(E,T,u,13)),L=0):oe(),(h.timed||v)&&(Q+=u*.55),Z(h.timed||b!==E),h.timed||v||E!==T||T!==D?$():P=null}function xe(r,t,o,u){const b=(r-t)*Math.exp(-o*u);return Math.abs(b)<.003?t:t+b}function be(){const r=E>0;oe(),r&&!a?.hidden&&ee()&&!e?.isContextLost?.()&&Z(),!h?.timed&&!v&&A!==null&&(c.cancelAnimationFrame(A),A=P=null)}function Be(r){if(U||!g.nowPlayingArtFxReactive)return;if(!r.active||!ce())return be();const t=Number.isFinite(r.bass)?Math.max(0,Math.min(1,r.bass)):0,o=Number.isFinite(r.level)?Math.max(0,Math.min(1,r.level)):0,u=2.4*Math.max(0,t-ae)+1.2*Math.max(0,o-ie);ae=t,ie=o,D=.32*t+.12*o,u>=.045&&(L=Math.max(L,Math.min(1,D+u))),(L>E||D!==T)&&$()}function _e(){const r=l.getBoundingClientRect(),t=v?f.getBoundingClientRect():r;return{width:r.width,height:r.height,dpr:c.devicePixelRatio,outerWidth:t.width,outerHeight:t.height,left:v?r.left-t.left:0,top:v?r.top-t.top:0}}function j(){if(!B||W||y||K||fe())return;const r=_e();Object.keys(r).some(t=>r[t]!==B[t])&&H()}function ee(){return!K&&!fe()&&!f?.hidden&&!n.hidden&&!l.hidden&&l.complete&&l.naturalWidth>0&&l.naturalHeight>0&&(l.currentSrc||l.src)}function H(){if(W||!h||y||(k(),!ee()))return;const r=l.currentSrc||l.src;if(r!==te)try{if(a||Ce(),!e)return;B=_e();const t=B,{outerWidth:o,outerHeight:u,left:b,top:N}=t;if(!t.width||!t.height||!o||!u)return;const O=c.getComputedStyle(l),se=l.naturalWidth/l.naturalHeight,Fe=O.objectFit==="contain",z=Fe?Math.min(t.width,t.height*se):t.width,G=Fe?Math.min(t.height,t.width/se):t.height,ue=Math.min(c.devicePixelRatio||1,2048/Math.max(z,G)),Y=Math.max(1,Math.round(z*ue)),q=Math.max(1,Math.round(G*ue)),Re=Math.min(ue,3072/Math.max(o,u)),ye=v?Math.max(1,Math.round(o*Re)):Y,Ee=v?Math.max(1,Math.round(u*Re)):q;if(v||(a.style.width=z+"px",a.style.height=G+"px",a.style.borderRadius=O.borderRadius,a.style.background=O.background,a.style.filter=O.filter),a.width!==ye&&(a.width=ye),a.height!==Ee&&(a.height=Ee),m||Pe(),d?.key!==h.id&&(d&&(e.useProgram(null),i.drop(d.key)),d=i.start(h.id,h.src,!0)),d.state!=="ready")return;if(e.bindTexture(e.TEXTURE_2D,m),I!==r){if(e.texImage2D(e.TEXTURE_2D,0,e.RGBA,e.RGBA,e.UNSIGNED_BYTE,l),e.getError()!==e.NO_ERROR)return;I=r}v&&ke(Y,q,(b+(t.width-z)/2)/o,(N+(t.height-G)/2)/u,z/o,G/u),le(d,m,Y,q),i.set1i(d,"u_tex",0),e.uniform2f(i.location(d,"u_resolution"),Y,q),e.uniform2f(i.location(d,"u_artSize"),Y,q);const we=z/G/se;if(e.uniform2f(i.location(d,"u_artCrop"),Math.min(1,we),Math.min(1,1/we)),ge(),U=M(),Z(),e.getError()!==e.NO_ERROR||e.isContextLost?.()||(a.hidden=!1,v&&f.setAttribute("data-art-bleed","on"),l.classList?.add("has-art-fx"),U))return;g.nowPlayingArtFxReactive&&(re=S?.subscribe(Be,{fps:30})),(h.timed||v)&&$()}catch(t){t?.name==="SecurityError"&&(te=r),k(),e&&!y&&ne()}}function Ue(r){if(W)return;K=!1;const t=g;if(g=De(r),!g.nowPlayingArtFxStrength||g.nowPlayingArtFx==="off"){h=null,te=null,V&&de();return}const o=!!(f&&g.nowPlayingArtFxBleed),u=v!==o;u&&(k(),e&&!y&&ne(),v=o,e&&pe());const b=h?.id!==g.nowPlayingArtFx,N=t?.nowPlayingArtFxStrength!==g.nowPlayingArtFxStrength;if(b&&(Q=0),(b||N)&&(h=Ye(g.nowPlayingArtFx,g.nowPlayingArtFxStrength)),V||(p.addEventListener("visibilitychange",H),V=!0),!b&&!u&&a&&!a.hidden&&ee()&&I===(l.currentSrc||l.src)&&U===M()&&t.nowPlayingArtFxReactive===g.nowPlayingArtFxReactive){N&&(ge(),Z()),j();return}H()}function Le(){W=!0,de()}return{update:Ue,resetAudio:be,hide(){K=!0,k()},destroy:Le}}export{Je as createArtFx};
