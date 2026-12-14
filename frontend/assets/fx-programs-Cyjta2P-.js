import{n as G,t as U}from"./shader-math-CCtUS5qX.js";var D=Object.freeze([["watercolours","watercolors"],["watercolour","watercolor"],["colouring","coloring"],["coloured","colored"],["colours","colors"],["colour","color"],["favourites","favorites"],["favourite","favorite"],["centred","centered"],["centres","centers"],["centre","center"],["greyed","grayed"],["greys","grays"],["grey","gray"],["licences","licenses"],["licence","license"]]),$=new Map(D),q=new RegExp(`\\b(${D.map(([e])=>e).join("|")})\\b`,"gi");function T(e){return typeof e!="string"||!e?e:e.replace(q,t=>{const a=$.get(t.toLowerCase());return a?t===t.toUpperCase()?a.toUpperCase():t[0]===t[0].toUpperCase()?a[0].toUpperCase()+a.slice(1):a:t})}var l=(e,t,a,i,g=.01)=>({label:e,min:t,max:a,default:i,step:g}),C=e=>({label:"Mode",type:"select",options:e,min:0,max:e.length-1,default:0,step:1}),W=l("Mix",0,1,1);function m(e,t,a,i,g,u={}){const b={...i,mix:W};return{name:e,label:t,category:a,params:b,src:["uniform sampler2D u_tex;","uniform vec2 u_resolution;","uniform float u_time;",...Object.keys(b).map(h=>"uniform float u_"+h+";"),u.history?`uniform sampler2D u_prev;
uniform float u_fstep;`:"",g].join(`
`),options:u}}var y=U+`
vec3 sampleLinear(vec2 uv) { return srgbToLinear(texture2D(u_tex, uv).rgb); }
vec3 atLuminance(vec3 pigment, float y) { return fitChroma(pigment - dot(pigment, w), y); }
`,O=`
vec3 sampleLinearBilinear(vec2 uv) {
    vec2 pixel = uv * u_resolution - 0.5;
    vec2 centre = floor(pixel) + 0.5;
    vec2 weight = fract(pixel);
    vec3 a = sampleLinear(centre / u_resolution);
    vec3 b = sampleLinear((centre + vec2(1.0, 0.0)) / u_resolution);
    vec3 c = sampleLinear((centre + vec2(0.0, 1.0)) / u_resolution);
    vec3 d = sampleLinear((centre + vec2(1.0, 1.0)) / u_resolution);
    return mix(mix(a, b, weight.x), mix(c, d, weight.x), weight.y);
}
`,d=G+`
float aspect() { return u_resolution.x / max(1.0, u_resolution.y); }
vec2 texPoint(vec2 p) {
    vec2 uv = 0.5 + p / vec2(aspect(), 1.0);
    return abs(mod(uv + 1.0, 2.0) - 1.0);
}
vec2 screenPoint() { return (v_uv-0.5) * vec2(aspect(), 1.0); }
mat2 rotateBy(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
`,f=y+`
vec4 compositePigment(vec3 base, vec3 pigment, float coverage) {
    vec3 fitted = atLuminance(pigment, dot(base,w));
    return vec4(linearToSrgb(mix(base, fitted, u_mix*coverage)), 1.0);
}
`,_=d+f+O+`
vec3 refractedInk(vec3 base, vec3 tap) {
    float contrast = dot(tap-base,w);
    return tap + contrast*vec3(0.21,-0.08,0.34);
}
`,K=Object.freeze([m("chroma_ghost","Chroma Ghost","Feedback",{decay:l("Persistence",.45,.9,.78),drift:l("Drift",-.018,.018,.008,.001),shift:l("Hue turn",-.025,.025,.012,.001)},d+y+`
vec3 ghostTap(vec2 p, float spread) {
    // 1.0 + drift*spread stays in 0.97..1.03: never zero or negative.
    float grow = pow(1.0 + u_drift*spread, u_fstep);
    vec2 at = rotateBy(0.35*u_drift*u_fstep)*p / grow;
    return srgbToLinear(texture2D(u_prev, texPoint(at)).rgb);
}
void main() {
    vec2 p = screenPoint();
    vec3 rgb = sampleLinear(v_uv);
    float y = dot(rgb, w);
    vec3 ghost = vec3(ghostTap(p, 1.35).r, ghostTap(p, 1.0).g, ghostTap(p, 0.65).b);
    ghost = rotateChroma(ghost, 6.283185*u_shift*u_fstep);
    ghost = atLuminance(ghost, y);
    float k = pow(clamp(u_decay*u_mix, 0.0, 0.94), max(u_fstep, 0.001));
    gl_FragColor = vec4(linearToSrgb(mix(rgb, ghost, k)), 1.0);
}`,{history:!0}),m("tempo_ripple","Tempo Ripple","Distort",{rings:l("Rings",2,8,4.5),depth:l("Ripple depth",.003,.028,.014,.001),spread:l("Prism spread",0,.018,.008,.001)},_+`
void main() {
    vec2 p = screenPoint();
    float r = length(p);
    vec2 outward = p / max(r, 0.0001);
    float phase = 6.283185*r*u_rings - 1.7*u_time;
    float envelope = smoothstep(0.0, 0.14, r)*(1.0 - smoothstep(0.62, 1.05, r));
    vec2 bend = outward*(u_depth*sin(phase)*envelope);
    vec2 side = outward*(u_spread*cos(phase)*envelope);
    vec3 tap = sampleLinearBilinear(texPoint(p + bend));
    vec3 prism = vec3(sampleLinear(texPoint(p + bend + side)).r, tap.g, sampleLinear(texPoint(p + bend - side)).b);
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, refractedInk(base, prism), 0.9);
}`)]),Z=Object.freeze([m("hue_wave","Beat Hue Wave","Colour",{mode:C(["Radial","Spiral","Diagonal"]),amount:l("Amount",0,1,.55),waves:l("Waves",1,8,3),speed:l("Speed",-1.5,1.5,.48),shift:l("Shift",0,1,.25)},d+y+`
void main() {
    vec2 p = screenPoint();
    float wave = length(p)*u_waves;
    if (u_mode > 1.5) wave = dot(p,vec2(0.8,0.6))*u_waves;
    else if (u_mode > 0.5) wave += safeAtan(p)/6.283185;
    float phase = 6.283185*(wave+u_shift) - u_time*u_speed;
    vec3 rgb = sampleLinear(v_uv);
    vec3 rotated = rotateChroma(rgb, 2.9*u_amount*sin(phase));
    // A grey source has no hue to rotate. Give its midtones a little of
    // the wave's pigment, at the same luminance (black and white stay exact).
    float span = max(rgb.r,max(rgb.g,rgb.b)) - min(rgb.r,min(rgb.g,rgb.b));
    float neutral = 1.0 - smoothstep(0.0,0.16,span);
    vec3 dye = 0.5 + 0.5*cos(phase + vec3(0.0,2.1,4.2));
    rotated = mix(rotated,atLuminance(dye,dot(rgb,w)),0.55*neutral*u_amount);
    gl_FragColor = vec4(linearToSrgb(mix(rgb, rotated, u_mix)), 1.0);
}`),m("prism_split","Prism Split","Colour",{mode:C(["Radial","Swirl","Linear"]),amount:l("Spread",0,.06,.02,.001),angle:l("Angle",0,1,.12)},d+y+`
vec3 tap(vec2 p) { return sampleLinear(texPoint(p)); }
void main() {
    vec2 p = screenPoint();
    float a = 6.283185*u_angle;
    vec2 direction = p / (0.35 + length(p));
    if (u_mode > 1.5) direction = vec2(1.0,0.0);
    else if (u_mode > 0.5) a += 1.2 + length(p);
    vec2 delta = rotateBy(a)*direction*u_amount;
    // Six spectral bands, with each channel's weights summing to one.
    vec3 bands = tap(p-delta)*vec3(0.45,0.00,0.00)
               + tap(p-0.6*delta)*vec3(0.32,0.14,0.00)
               + tap(p-0.2*delta)*vec3(0.17,0.29,0.00)
               + tap(p+0.2*delta)*vec3(0.00,0.40,0.07)
               + tap(p+0.6*delta)*vec3(0.00,0.17,0.43)
               + tap(p+delta)*vec3(0.06,0.00,0.50);
    vec3 rgb = sampleLinear(v_uv);
    gl_FragColor = vec4(linearToSrgb(mix(rgb, atLuminance(bands,dot(rgb,w)), u_mix)), 1.0);
}`),m("kaleido_spin","Kaleido Spin","Distort",{segments:{...l("Segments",3,12,7,1),type:"int"},spin:l("Spin",-.4,.4,.12),twist:l("Twist",-1.5,1.5,.43),zoom:l("Zoom",.7,1.6,1.08)},d+`
void main() {
    vec2 p = screenPoint();
    float r = length(p);
    float span = 6.283185/u_segments;
    float a = safeAtan(p) + u_time*u_spin + u_twist*r;
    a = abs(mod(a + 0.5*span, span) - 0.5*span);
    r *= (1.0+0.015*sin(u_time*0.47))/u_zoom;
    vec2 sampleAt = texPoint(r*vec2(cos(a), sin(a)));
    gl_FragColor = mix(texture2D(u_tex,v_uv), texture2D(u_tex,sampleAt), u_mix);
}`),m("hyperbolic_warp","Hyperbolic Warp","Distort",{amount:l("Curvature",.1,1.2,.56),spin:l("Spin",-.3,.3,.045),zoom:l("Zoom",.7,1.5,1)},d+`
void main() {
    vec2 p = screenPoint()*2.0;
    float r = length(p);
    // Invert the outer annulus into the disk. The log quotient measures
    // hyperbolic radial distance, with a finite rim to limit minification.
    float disk = min(r,1.0/max(r,0.00001));
    float k = 0.5 + 0.34*u_amount;
    float kr = k*disk;
    float distanceH = 0.5*log((1.0+kr)/(1.0-kr))/k;
    vec2 curved = rotateBy(u_spin*u_time)*p*(0.5*distanceH/(max(r,0.00001)*u_zoom));
    gl_FragColor = mix(texture2D(u_tex,v_uv),texture2D(u_tex,texPoint(curved)),u_mix);
}`),m("oil_slick","Oil Slick","Stylize",{amount:l("Amount",.1,.9,.55),scale:l("Film scale",1,6,3),speed:l("Flow speed",-1,1,.28)},y+`
void main() {
    vec3 rgb = sampleLinear(v_uv);
    float y = dot(rgb,w);
    vec2 px = 2.0/max(u_resolution,vec2(1.0));
    vec2 slope = vec2(dot(sampleLinear(v_uv+vec2(px.x,0.0)),w)-y,
                      dot(sampleLinear(v_uv+vec2(0.0,px.y)),w)-y);
    float phase = u_scale*(1.3*y + dot(v_uv,vec2(0.7,-0.43))) + dot(slope,vec2(2.7,1.4));
    vec3 film = 0.5+0.5*cos(vec3(0.0,2.25,4.37) + 6.283185*phase + u_time*u_speed);
    float contour = 0.28 + 0.72*smoothstep(0.0,0.16,length(slope));
    gl_FragColor = vec4(linearToSrgb(mix(rgb,atLuminance(film,y),u_mix*u_amount*contour)), 1.0);
}`),m("spiral_echo","Spiral Echo","Feedback",{amount:l("Persistence",.4,.9,.77),zoom:l("Zoom",.985,1.02,1.009,.001),twist:l("Twist",-.03,.03,.013,.001),hue:l("Hue turn",-.02,.02,.009,.001)},d+y+`
void main() {
    vec2 p = screenPoint();
    float angle = u_twist*u_fstep*(1.0+0.6*length(p));
    vec2 at = texPoint(rotateBy(angle)*p / pow(u_zoom,u_fstep));
    vec3 echo = rotateChroma(srgbToLinear(texture2D(u_prev,at).rgb),6.283185*u_hue*u_fstep);
    vec3 rgb = sampleLinear(v_uv);
    echo = atLuminance(echo, dot(rgb, w));
    float k = pow(clamp(u_amount * u_mix, 0.0, 0.96), max(u_fstep, 0.001));
    gl_FragColor = vec4(linearToSrgb(mix(rgb, echo, k)), 1.0);
}`,{history:!0}),m("crystal_facets","Crystal Facets","Stylize",{scale:l("Facet size",.04,.16,.085,.001)},_+`
vec2 jewelSite(vec2 cell) {
    // Keep each site in its central third for a bounded neighbourhood search.
    vec2 hash = fract(sin(vec2(dot(cell,vec2(17.1,61.7)),dot(cell,vec2(47.3,29.9))))*4375.31);
    return 0.5 + 0.17*sin(6.283185*hash + 0.18*u_time);
}
void main() {
    vec2 p = screenPoint();
    vec2 grid = p/u_scale, local = fract(grid);
    float first = 9.0, second = 9.0;
    vec2 normal = vec2(0.0);
    for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
            vec2 cell = vec2(float(i),float(j));
            vec2 offset = cell + jewelSite(floor(grid)+cell) - local;
            float d = dot(offset,offset);
            if (d < first) {
                second = first;
                first = d;
                normal = offset;
            } else {
                second = min(second,d);
            }
        }
    }
    float bevel = 1.0-smoothstep(0.0,0.16,second-first);
    vec3 tap = sampleLinearBilinear(texPoint(p + 0.72*u_scale*normal));
    vec3 prism = 0.5+0.5*cos(vec3(0.0,2.1,4.2)+4.0*normal.x+0.27*u_time);
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, mix(refractedInk(base,tap),prism,0.35*bevel), 0.92);
}`),m("liquid_glass","Liquid Glass","Distort",{strength:l("Refraction",.002,.055,.027,.001)},_+`
void main() {
    vec2 p = screenPoint();
    vec2 ripple = vec2(sin(10.0*p.y+0.31*u_time),cos(8.0*p.x-0.26*u_time));
    vec2 curl = ripple + 0.42*sin(17.0*p.yx+1.6*ripple.yx);
    vec3 glass = sampleLinearBilinear(texPoint(p+u_strength*curl));
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, refractedInk(base,glass), 1.0);
}`),m("neon_contour","Neon Contour","Stylize",{density:l("Band density",3,12,7)},f+`
void main() {
    vec3 base = sampleLinear(v_uv);
    float y = dot(base,w);
    float bands = sqrt(y)*u_density;
    float line = 1.0-smoothstep(0.025,0.20,abs(fract(bands)-0.5));
    vec3 dye = 0.5+0.5*cos(vec3(0.0,2.1,4.2)+bands*1.5+0.27*u_time);
    gl_FragColor = compositePigment(base, dye, 0.74*line);
}`),m("fractal_mirror","Fractal Mirror","Distort",{angle:l("Fold angle",-.78,.78,.32)},_+`
void main() {
    vec2 p = rotateBy(u_angle)*screenPoint();
    for (int i = 0; i < 2; i++) {
        p = abs(p);
        if (p.y > p.x) p = p.yx;
        p = rotateBy(0.785398)*(2.0*p-vec2(0.48,0.18));
    }
    vec3 folded = sampleLinearBilinear(texPoint(p*0.72));
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, refractedInk(base,folded), 1.0);
}`),m("starburst_glint","Starburst Glint","Glow & Blur",{mode:C(["4 points","6 points","8 points"]),radius:l("Ray length",.008,.045,.025,.001)},d+f+O+`
void main() {
    vec3 base = sampleLinear(v_uv);
    float y = dot(base,w), peak = 0.0;
    vec3 spectrum = vec3(0.0);
    float axes = u_mode+2.0;
    for (int i = 0; i < 4; i++) {
        if (float(i) >= axes) break;
        float a = 3.141593*float(i)/axes + 0.12*sin(0.20*u_time);
        vec2 ray = u_radius*vec2(cos(a)/aspect(),sin(a));
        float arm = 0.0;
        for (int j = 1; j <= 3; j++) {
            float d = float(j)/3.0;
            float hot = max(dot(sampleLinearBilinear(v_uv+d*ray),w),dot(sampleLinearBilinear(v_uv-d*ray),w));
            arm = max(arm, smoothstep(0.48,0.90,hot)*smoothstep(0.02,0.42,hot-y)*(1.0-0.59*d));
        }
        spectrum += arm*(0.5+0.5*cos(vec3(0.0,2.1,4.2)+2.0*a+0.18*u_time));
        peak = max(peak,arm);
    }
    gl_FragColor = compositePigment(base, spectrum/max(axes*peak,0.001), 0.68*peak);
}`),m("velvet_duotone","Velvet Duotone","Colour",{amount:l("Amount",0,1,.58),shift:l("Hue shift",0,1,.22)},f+`
void main() {
    vec3 base = sampleLinear(v_uv);
    float y = dot(base,w);
    vec3 violet = srgbToLinear(vec3(0.39,0.08,0.67));
    vec3 orchid = srgbToLinear(vec3(0.98,0.18,0.61));
    vec3 amber = srgbToLinear(vec3(1.0,0.78,0.30));
    vec3 ink = mix(violet,orchid,smoothstep(0.01,0.35,y));
    ink = mix(ink,amber,smoothstep(0.35,0.90,y));
    ink = rotateChroma(ink, 6.283185*u_shift + 0.35*sin(u_time*0.12));
    gl_FragColor = compositePigment(base, ink, u_amount);
}`),m("filigree_emboss","Filigree Emboss","Stylize",{bevel:l("Bevel depth",.15,1,.62)},f+`
void main() {
    vec3 base = sampleLinear(v_uv);
    vec2 dx = vec2(1.0/u_resolution.x, 0.0), dy = vec2(0.0, 1.0/u_resolution.y);
    vec2 slope = vec2(dot(sampleLinear(v_uv+dx)-sampleLinear(v_uv-dx),w),
                      dot(sampleLinear(v_uv+dy)-sampleLinear(v_uv-dy),w));
    float cut = dot(slope,vec2(0.8,0.6));
    vec3 edge = 0.5+0.5*cos(vec3(0.0,2.1,4.2)+7.0*cut+0.18*u_time);
    gl_FragColor = compositePigment(base, edge, 0.54*u_bevel*smoothstep(0.003,0.16,length(slope)));
}`),m("mercury_sheen","Mercury Sheen","Colour",{polish:l("Polish",.15,1,.68)},d+f+`
void main() {
    vec3 base = sampleLinear(v_uv);
    float y = dot(base,w);
    vec2 slope = vec2(dot(sampleLinear(v_uv+vec2(1.0/u_resolution.x,0.0)),w)-y,
                      dot(sampleLinear(v_uv+vec2(0.0,1.0/u_resolution.y)),w)-y);
    vec3 normal = normalize(vec3(-7.0*slope,1.0));
    float fresnel = pow(1.0-normal.z, 2.0);
    float reflection = dot(normal.xy+screenPoint(),vec2(3.4,-1.8))-0.21*u_time;
    vec3 chrome = mix(vec3(0.28,0.56,0.78),vec3(0.96,0.71,0.45),0.5+0.5*cos(reflection));
    gl_FragColor = compositePigment(base, chrome, u_polish*(0.22+0.64*fresnel)*smoothstep(0.045,0.48,y));
}`),m("spiral_current","Spiral Current","Distort",{pitch:l("Spiral pitch",.18,1.2,.64)},_+`
void main() {
    vec2 p = screenPoint();
    // Constant angular velocity at every radius. The softened logarithm
    // winds inner streamlines more tightly and stays finite at the centre.
    float angle = 0.105*u_time + u_pitch*log(0.035+length(p));
    vec3 tap = sampleLinearBilinear(texPoint(rotateBy(angle)*p));
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, refractedInk(base,tap), 0.78);
}`),m("cathedral_bloom","Cathedral Bloom","Glow & Blur",{radius:l("Glow radius",.003,.04,.017,.001)},d+f+O+`
void main() {
    vec3 base = sampleLinear(v_uv), halo = vec3(0.0);
    float coverage = 0.0;
    for (int i = 0; i < 8; i++) {
        float k = float(i), r = sqrt((k+0.5)/8.0);
        vec2 offset = vec2(cos(2.39996*k)/aspect(),sin(2.39996*k));
        vec3 glass = sampleLinearBilinear(v_uv+u_radius*r*offset);
        float peak = max(glass.r,max(glass.g,glass.b));
        float span = peak-min(glass.r,min(glass.g,glass.b));
        float weight = (1.0-0.52*r)*smoothstep(0.26,0.86,peak)*smoothstep(0.04,0.45,span);
        halo += weight*glass;
        coverage += weight;
    }
    float open = smoothstep(0.015,0.16,dot(base,w));
    gl_FragColor = compositePigment(base, halo/max(coverage,0.0001), open*coverage/8.0);
}`),m("inversion_halo","Inversion Halo","Distort",{rim:l("Rim width",.08,.38,.22)},_+`
void main() {
    vec2 p = screenPoint();
    float edge = 2.0*max(abs(v_uv.x-0.5),abs(v_uv.y-0.5));
    // Circle inversion in isotropic coordinates. Only the outer frame is visible.
    vec2 inner = p*(0.19/max(dot(p,p),0.02));
    vec3 base = sampleLinear(v_uv), echo = sampleLinearBilinear(texPoint(inner));
    gl_FragColor = compositePigment(base, refractedInk(base,echo), 0.68*smoothstep(1.0-u_rim,1.0,edge));
}`),m("silk_refract","Silk Refract","Distort",{depth:l("Glass depth",.001,.015,.007,.001)},_+`
void main() {
    vec2 p = screenPoint() - vec2(0.015,0.010)*u_time;
    vec2 grain = vec2(dot(p,vec2(19.0,8.0)),dot(p,vec2(-11.0,22.0)));
    vec2 slope = sin(grain) + 0.37*sin(2.13*grain.yx+0.72*cos(grain));
    vec3 base = sampleLinear(v_uv);
    vec3 tap = sampleLinearBilinear(texPoint(screenPoint()+u_depth*slope));
    vec3 enamel = refractedInk(base,tap) + 0.035*dot(slope,vec2(0.6,0.4))*vec3(0.6,0.9,1.4);
    gl_FragColor = compositePigment(base, enamel, 0.82);
}`),...K]),V=Object.freeze({}),ne=Object.freeze({color_grade:"Invert pinned at 0 (it would invert the whole picture); brightness, contrast and gamma held near neutral",vision:"X-Ray mode left out (it inverts the picture); gain held near 1",crt:"Flicker pinned at 0 (a 30 Hz brightness flicker); brightness held near 1",dither:"1-Bit mode left out (full black and white patterns); brightness held at 0",led_wall:"Brightness held near 1",glitch:"Colour swaps pinned at 0 and static lines held low (line strobing)",shockwave:"Ring glow held low; fires on the beat or bar only",datamosh:"Refreshes on the bar only, with live bleed kept up so the snap back is small",palette_map:"Bands pinned at 0 (they flip many pixels at once); its offset never moves with the beat; its mix held under full and its colour cycling slow"}),le=Object.freeze(["light","medium","heavy"]),ce=Object.freeze({light:1,medium:2,heavy:4});var c=1,ge=.25,pe=Object.freeze(["hue_wave.speed","kaleido_spin.spin","hyperbolic_warp.spin","oil_slick.speed","mirror.spin","droste.spin","color_wash.speed","palette_map.cycle","chroma_ghost.drift","chroma_ghost.shift"]),F=Object.freeze({free:0,beat:3,bar:4}),Y=Object.freeze(["warp","optic","echo","finish"]),J=Object.freeze({warp:0,optic:1,echo:2,finish:3}),Q=Object.freeze({warp:["kaleido_spin","hyperbolic_warp","fractal_mirror","mirror","droste","swirl","wave","fisheye","heat_haze","liquid_glass","silk_refract","spiral_current","crystal_facets","inversion_halo","shockwave","slit_scan","tilt_shift","prism_split","relief","filigree_emboss","tempo_ripple"],optic:["hue_wave","oil_slick","color_grade","palette_map","velvet_duotone","mercury_sheen","color_wash","holo_foil","stained_glass","watercolour","oil_paint","posterize","pixelate","pixel_sort","chromatic","edge_glow","neon_contour","vision","glitch","datamosh","rgb_echo"],echo:["spiral_echo","chroma_ghost","trails","zoom_blur","bloom","cathedral_bloom","anamorphic","god_rays","starburst_glint","sharpen"],finish:["crt","vhs","grain","halftone","led_wall","ascii","dither"]}),B={hue_wave:{character:"organic",cost:"light",weight:.5,tags:["calm","lively"],groups:[],ranges:{mode:{pick:[0,1,2]},amount:{strength:[.25,.8]},waves:[1,8],speed:[-1.5,1.5,"signed"],shift:[0,1],mix:c},links:{shift:"size"}},prism_split:{character:"geometric",cost:"light",weight:.5,tags:["lively"],groups:[],ranges:{mode:{pick:[0,1,2]},amount:{strength:[.008,.032]},angle:[0,1],mix:c},links:{amount:"punch"}},kaleido_spin:{character:"geometric",cost:"light",weight:.8,tags:["lively","calm"],groups:["geometry"],ranges:{segments:[3,12,"int"],spin:[-.4,.4,"signed"],twist:{strength:[.15,.9]},zoom:[.7,1.6],mix:c},links:{twist:"punch"}},hyperbolic_warp:{character:"geometric",cost:"light",weight:.6,tags:["calm","lively"],groups:["geometry"],ranges:{amount:{strength:[.25,.85]},spin:[-.3,.3,"signed"],zoom:[.7,1.5],mix:c},links:{amount:"size"}},oil_slick:{character:"organic",cost:"light",weight:.6,tags:["calm","lively"],groups:[],ranges:{amount:{strength:[.25,.7]},scale:[1,6],speed:[-1,1,"signed"],mix:c},links:{scale:"size"}},spiral_echo:{character:"organic",cost:"light",weight:.7,tags:["calm","lively"],groups:["feedback"],ranges:{amount:{strength:[.55,.86]},zoom:[.985,1.02],twist:[-.03,.03],hue:[-.02,.02],mix:c},links:{zoom:"punch"}},crystal_facets:{character:"geometric",cost:"medium",weight:.7,tags:["calm","lively"],groups:["replace"],ranges:{scale:[.04,.16],mix:c},links:{scale:"size"}},liquid_glass:{character:"organic",cost:"light",weight:.6,tags:["calm"],groups:["geometry"],ranges:{strength:{strength:[.008,.045]},mix:c},links:{strength:"size"}},neon_contour:{character:"geometric",cost:"light",weight:.7,tags:["lively","calm"],groups:[],ranges:{density:[3,12],mix:c},links:{density:"detail"}},fractal_mirror:{character:"geometric",cost:"light",weight:.8,tags:["lively"],groups:["geometry"],ranges:{angle:[-.78,.78],mix:c},links:{angle:"punch"}},starburst_glint:{character:"geometric",cost:"medium",weight:.5,tags:["calm","lively"],groups:["glow"],ranges:{mode:{pick:[0,1,2]},radius:[.008,.045],mix:c},links:{radius:"size"}},velvet_duotone:{character:"organic",cost:"light",weight:.6,tags:["calm","lively"],groups:[],ranges:{amount:{strength:[.3,.75]},shift:[0,1],mix:c},links:{shift:"size"}},filigree_emboss:{character:"geometric",cost:"light",weight:.5,tags:["calm","lively"],groups:[],ranges:{bevel:[.25,.85],mix:c},links:{bevel:"detail"}},mercury_sheen:{character:"organic",cost:"light",weight:.5,tags:["calm"],groups:[],ranges:{polish:[.3,.85],mix:c},links:{polish:"size"}},spiral_current:{character:"organic",cost:"light",weight:.8,tags:["lively"],groups:["geometry"],ranges:{pitch:[.25,.95],mix:c}},cathedral_bloom:{character:"geometric",cost:"medium",weight:.6,tags:["calm"],groups:["glow"],ranges:{radius:[.008,.032],mix:c},links:{radius:"size"}},inversion_halo:{character:"geometric",cost:"light",weight:.6,tags:["calm","lively"],groups:["geometry"],ranges:{rim:[.12,.32],mix:c},links:{rim:"size"}},silk_refract:{character:"organic",cost:"light",weight:.5,tags:["calm"],groups:["geometry"],ranges:{depth:[.003,.012],mix:c}},chroma_ghost:{character:"organic",cost:"light",weight:.7,tags:["calm","lively"],groups:["feedback"],ranges:{decay:{strength:[.55,.86]},drift:[-.014,.014,"signed"],shift:[-.02,.02,"signed"],mix:c}},tempo_ripple:{character:"organic",cost:"light",weight:.6,tags:["calm","lively"],groups:["geometry"],ranges:{rings:[2.5,7],depth:{strength:[.005,.022]},spread:[.003,.014],mix:c},links:{spread:"size"}},mirror:{character:"geometric",cost:"light",weight:.8,tags:["calm","lively"],groups:["geometry"],ranges:{mode:{pick:[0,1,2,3,4]},segments:[3,10,"int"],rotation:[0,1],spin:[-.06,.06,"signed"],zoom:[.8,1.6]}},droste:{character:"geometric",cost:"light",weight:.9,tags:["calm"],groups:["geometry"],ranges:{zoom_speed:[.12,.45],scale:[2.2,5],twist:{pick:[-1,0,1]},spin:[-.05,.05,"signed"],mix:c},links:{scale:"punch"}},swirl:{character:"organic",cost:"light",weight:.6,tags:["calm"],groups:["geometry"],ranges:{strength:{strength:[.35,1.2]},radius:[.45,1.1],wobble:[.1,.5],speed:[.3,1.2]},links:{strength:"size"}},wave:{character:"organic",cost:"light",weight:.4,tags:["calm"],groups:["geometry"],ranges:{mode:{pick:[0,1,2,3]},amplitude:{strength:[.006,.03]},frequency:[4,18],speed:[.4,1.6],turbulence:[.1,.5]},links:{amplitude:"size"}},fisheye:{cost:"light",weight:.5,tags:["lively"],groups:["geometry"],ranges:{strength:{strength:[.2,.6]},radius:[.5,1.1]},links:{strength:"punch"}},shockwave:{character:"geometric",cost:"light",weight:.4,tags:["lively"],groups:[],ranges:{sync:{pick:[F.beat,F.bar]},interval:[1,2.5],strength:{strength:[.03,.08]},width:[.04,.1],speed:[.7,1.4],glow:[0,.2],chroma:[.1,.5]}},zoom_blur:{cost:"medium",weight:.5,tags:["lively"],groups:[],ranges:{mode:{pick:[0,1]},strength:{strength:[.05,.16]},quality:{pick:[0,1]},glow:[0,.2]},links:{strength:"punch"}},pixelate:{character:"geometric",cost:"light",weight:.7,tags:["lively"],groups:["replace"],ranges:{size:[3,10,"int"],shape:{pick:[0,1,2]},gap:[0,.3]}},heat_haze:{character:"organic",cost:"light",weight:.5,tags:["calm"],groups:["geometry"],ranges:{mode:0,strength:{strength:[.3,1.2]},scale:[1,4],speed:[.4,1.4],mix:c},links:{strength:"size"}},trails:{character:"organic",cost:"light",weight:.7,tags:["calm"],groups:["feedback"],ranges:{amount:{strength:[.55,.88]},zoom:[.996,1.012],rotate:[-.006,.006],hue:[-.004,.004],blend:{pick:[0,2]},drift_x:[-.002,.002],drift_y:[-.002,.002]},links:{zoom:"punch"}},rgb_echo:{character:"geometric",cost:"light",weight:.6,tags:["lively"],groups:["feedback"],ranges:{mode:{pick:[0,1,2,3]},lag1:[.4,.75],lag2:[.6,.9],drift:[-.006,.008],twist:[-.008,.008],mix:c}},slit_scan:{character:"geometric",cost:"light",weight:.9,tags:["lively"],groups:["feedback","geometry"],ranges:{mode:{pick:[0,1,2,3]},speed:[1,4],slit:[.3,.7],width:[2,12],mix:c}},datamosh:{cost:"light",weight:1,tags:["lively"],groups:["feedback","replace"],ranges:{sync:F.bar,interval:[2,4],smear:{strength:[.4,1.4]},block:[8,32,"int"],bleed:[.2,.4],jitter:[.1,.4],mix:c},links:{smear:"size"}},color_grade:{cost:"light",weight:.4,tags:["calm","lively"],groups:[],ranges:{brightness:[-.04,.04],contrast:[.95,1.2],saturation:[.9,1.7],hue_shift:[0,1],gamma:[.9,1.1],temperature:[-.4,.4],tint:[-.3,.3],vibrance:[0,.6],invert:0},links:{saturation:"size"}},color_wash:{cost:"light",weight:.6,tags:["calm","lively"],groups:[],ranges:{mode:{pick:[0,1,2,3]},amount:{strength:[.25,.6]},scale:[1,5],speed:[-1,1,"signed"],saturation:[.9,1.4]}},posterize:{cost:"light",weight:.6,tags:["lively"],groups:["replace"],ranges:{levels:[3,8,"int"],gamma:[.9,1.15],ink:[.2,.7],ink_threshold:[.08,.2],mix:c}},palette_map:{cost:"light",weight:.8,tags:["calm","lively"],groups:["replace"],ranges:{palette:[0,70,"int"],mix:{strength:[.35,.7]},spread:[.6,1.6],cycle:[-.03,.03,"signed"],source:{pick:[0,1,2]},offset:[0,1],posterize:0},links:{spread:"size"}},vision:{cost:"light",weight:.9,tags:["lively"],groups:["replace"],ranges:{mode:{pick:[0,1,3]},gain:[.95,1.25],noise:[.05,.25],scanlines:[.1,.4],vignette:[.2,.6],mix:c}},edge_glow:{cost:"medium",weight:.8,tags:["lively"],groups:["glow"],ranges:{intensity:{strength:[.5,1.3]},threshold:[.06,.2],color_speed:[.2,1.5],mode:0,width:[.8,2],color_mode:{pick:[0,1]}}},halftone:{character:"geometric",cost:"light",weight:1,tags:["calm","lively"],groups:["replace"],ranges:{size:[5,14],angle:[0,.25],mode:{pick:[0,1,2]},contrast:[1,1.4],mix:c},links:{size:"size"}},led_wall:{character:"geometric",cost:"light",weight:.9,tags:["lively"],groups:["replace","glow"],ranges:{cell:[6,14],roundness:[.3,1],gap:[.06,.2],glow:[.2,.5],brightness:[1,1.2]}},sharpen:{cost:"light",weight:.3,tags:["lively"],groups:[],ranges:{amount:{strength:[.5,1.6]},radius:[.8,2]},links:{radius:"detail"}},oil_paint:{character:"organic",cost:"heavy",weight:.8,tags:["calm"],groups:["replace"],ranges:{radius:[2,5,"int"],spacing:[1,2,"int"],saturation:[1,1.3],canvas:[.15,.45],mix:c}},relief:{character:"organic",cost:"light",weight:.8,tags:["calm"],groups:["replace"],ranges:{material:{pick:[0,1,2,3]},height:{strength:[1.2,4]},angle:[0,1],elevation:[.3,.6],shine:[.2,.5],spread:[1,2.5],mix:c},links:{height:"punch"}},holo_foil:{cost:"light",weight:.6,tags:["calm"],groups:[],ranges:{amount:{strength:[.3,.7]},scale:[1.5,4],tilt:[.2,.8],shimmer:[.2,.6],sparkle:[.1,.4],mix:c},links:{scale:"size"}},pixel_sort:{character:"geometric",cost:"heavy",weight:.9,tags:["lively"],groups:["replace"],ranges:{direction:{pick:[0,1,2,3]},mode:{pick:[0,1,2]},low:[.25,.5],high:[.85,1],length:[60,220,"int"],mix:c},links:{length:"punch"}},stained_glass:{cost:"medium",weight:1,tags:["calm"],groups:["replace"],ranges:{cell:[24,70],jitter:[.6,1],lead:[.25,.5],saturation:[1,1.5],glow:[.2,.6],ripple:[.1,.5],mix:c},links:{cell:"size"}},watercolour:{character:"organic",cost:"medium",weight:.8,tags:["calm"],groups:["replace"],ranges:{bleed:{strength:[1.2,3.5]},levels:[4,9,"int"],edges:[.4,.9],paper:[.2,.6],granulation:[.2,.5],mix:c},links:{bleed:"size"}},bloom:{character:"organic",cost:"medium",weight:.5,tags:["calm"],groups:["glow"],ranges:{intensity:{strength:[.3,.8]},threshold:[.45,.75],radius:[2,5],softness:[.4,.8],tint_hue:[0,1],tint:[0,.4],blend:1}},tilt_shift:{cost:"medium",weight:.4,tags:["calm"],groups:[],ranges:{mode:{pick:[0,1]},focus:[.35,.65],width:[.2,.45],blur:{strength:[2,7]},saturation:[1,1.35]},links:{blur:"size"}},god_rays:{character:"organic",cost:"heavy",weight:.6,tags:["calm"],groups:["glow"],ranges:{light_x:[.3,.7],light_y:[.35,.7],length:[.4,.9],decay:[.95,.98],threshold:[.45,.75],intensity:{strength:[.35,.8]},tint_hue:[0,1],tint:[.1,.4]},links:{length:"punch"}},anamorphic:{cost:"heavy",weight:.5,tags:["lively"],groups:["glow"],ranges:{threshold:[.55,.8],length:[.25,.6],intensity:{strength:[.3,.8]},tint_hue:[0,1],ghosts:[.1,.4]}},chromatic:{cost:"light",weight:.4,tags:["lively"],groups:[],ranges:{amount:{strength:[2,9]},falloff:[1,2],mode:{pick:[0,1]},angle:[0,1]},links:{amount:"punch"}},glitch:{character:"geometric",cost:"light",weight:.7,tags:["lively"],groups:["retro"],ranges:{intensity:{strength:[.3,.9]},speed:[.3,1.2],block_size:[15,50,"int"],rgb_shift:[.4,1.2],static:[0,.12],blocks:[0,.3],color_swap:0}},vhs:{cost:"light",weight:.6,tags:["lively","calm"],groups:["retro"],ranges:{wobble:[.2,.6],jitter:[.1,.4],tracking:[.1,.35],bleed:[.3,.7],noise:[.1,.35],saturation:[.75,1.1]},links:{wobble:"size"}},crt:{cost:"light",weight:.6,tags:["calm","lively"],groups:["retro"],ranges:{curvature:[.6,2],scan_intensity:[.12,.35],vignette:[.4,.8],mask:[.1,.35],flicker:0,brightness:[1,1.15]},links:{curvature:"punch"}},ascii:{character:"geometric",cost:"light",weight:1,tags:["lively"],groups:["replace"],ranges:{size:[7,14],mode:{pick:[0,1,2,3,4]},contrast:[1,1.5],background:[.04,.12],mix:c}},dither:{character:"geometric",cost:"light",weight:.9,tags:["lively"],groups:["replace"],ranges:{mode:{pick:[1,2,3,4,5]},pixel:[1,3,"int"],levels:[3,6,"int"],dither:[.6,1.2],contrast:[1,1.3],brightness:0,mix:c}},grain:{cost:"light",weight:.3,tags:["calm","lively"],groups:[],ranges:{intensity:{strength:[.04,.12]},size:[1,2.5],colored:[0,.6],shadows:[0,.6],fps:{pick:[24,30]}},links:{size:"detail"}}};for(const[e,t]of Object.entries(Q))for(const a of t)B[a].role=e;var L=Object.freeze(B);function ee(e){const t=Object.hasOwn(L,e)?L[e].role:null;return t?J[t]:Y.length}function te(e){return e.map((t,a)=>[t,ee(t.id),a]).sort((t,a)=>t[1]-a[1]||t[2]-a[2]).map(([t])=>t)}var I=Object.freeze(new Set(["spiral_current","inversion_halo","tempo_ripple","crystal_facets","liquid_glass","neon_contour","fractal_mirror","starburst_glint","anamorphic","color_wash","datamosh","dither","droste","edge_glow","glitch","god_rays","grain","hyperbolic_warp","kaleido_spin","mirror","palette_map","posterize","stained_glass","swirl","vhs"]));function X(e,t){const a=Array.isArray(t)?t:[];if(e?.fxNone)return[];const i=e?.fxLeftOut,g=i?.length?a.filter(u=>!i.includes(u)):a.slice();return e?.fxCalm?g.filter(u=>!I.has(u)):g}function me(e,t){const a=X(e,t),i=N(a),g=i.length?a.filter(u=>!i.includes(u)):a;return e?.fxCalm?g.slice(0,2):g}function ue(e,t){return N(X(e,t))}function he(e){return new Set(e.map(t=>t.id).filter(t=>!I.has(t)))}function ve(e,t,a){const i=e?.fxLeftOut||[];if(!e?.fxCalm&&!i.length)return null;const g=e?.fxCalm?[...a]:t.map(u=>u.id);return i.length?new Set(g.filter(u=>!i.includes(u))):a}var re=Object.freeze([["spiral_current","swirl"],["spiral_current","kaleido_spin"],["spiral_current","droste"],["spiral_current","hyperbolic_warp"],["spiral_current","fractal_mirror"],["spiral_current","inversion_halo"],["spiral_current","spiral_echo"],["spiral_current","mirror"],["sharpen","grain"],["sharpen","glitch"],["posterize","dither"],["posterize","halftone"],["crt","vision"],["color_wash","vision"],["color_grade","vision"],["chromatic","rgb_echo"],["prism_split","chromatic"],["spiral_echo","rgb_echo"],["spiral_echo","trails"],["kaleido_spin","mirror"],["kaleido_spin","droste"],["kaleido_spin","hyperbolic_warp"],["fractal_mirror","mirror"],["fractal_mirror","kaleido_spin"],["fractal_mirror","droste"],["fractal_mirror","hyperbolic_warp"],["hyperbolic_warp","fisheye"],["zoom_blur","tilt_shift"],["zoom_blur","trails"],["edge_glow","posterize"],["bloom","led_wall"],["mirror","shockwave"],["palette_map","halftone"],["palette_map","fisheye"],["tempo_ripple","shockwave"],["spiral_current","chroma_ghost"]]),M=new Set(re.flatMap(([e,t])=>[`${e}|${t}`,`${t}|${e}`]));function de(e,t){return e===t||M.has(`${e}|${t}`)}function N(e){const t=[],a=[];for(const i of e)t.some(g=>g!==i&&M.has(`${g}|${i}`))?a.push(i):t.push(i);return a}function ae(e,t){const a=new Uint8Array(1024);for(let i=0;i<256;i+=1){const g=e.sample(t,i/256);a[i*4]=Math.round(g[0]*255),a[i*4+1]=Math.round(g[1]*255),a[i*4+2]=Math.round(g[2]*255),a[i*4+3]=255}return a}var H=Object.freeze({heat_haze:"Heat Haze"});function fe(e,t=null){const a=[];z.clear();for(const i of[...e?.list?.()||[],...Z]){const g=L[i.name];if(!g||V[i.name])continue;const u=i.options?.lut?typeof t?.sample=="function"?b=>ae(t,b):null:void 0;u!==null&&(a.push(Object.freeze({id:i.name,label:H[i.name]||T(i.label),category:T(i.category),cost:g.cost,weight:g.weight,tags:g.tags,character:g.character,groups:g.groups,role:g.role,ranges:g.ranges,links:g.links||{},def:i,...u?{lut:u}:{}})),z.set(i.name,a[a.length-1]))}return a}var z=new Map;function _e(e){if(z.has(e))return z.get(e);if(!Object.hasOwn(L,e))return null;const t=e.split("_").map(a=>a.charAt(0).toUpperCase()+a.slice(1)).join(" ");return{id:e,label:H[e]||T(t)}}function be(e,t){const a=new Set(t||[]);return te(e.filter(i=>a.has(i.id))).map(i=>i.id)}function ie(e){return e==="webgl2"?`#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main(){v_uv=a_position*0.5+0.5;gl_Position=vec4(a_position,0.0,1.0);}`:`attribute vec2 a_position;
varying vec2 v_uv;
void main(){v_uv=a_position*0.5+0.5;gl_Position=vec4(a_position,0.0,1.0);}`}function se(e,t){return t==="webgl2"?`#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
${e.replace(/\btexture2D\b/g,"texture").replace(/\bgl_FragColor\b/g,"fragColor")}`:`precision highp float;
varying vec2 v_uv;
${e}`}function we({gl:e,mode:t,alive:a,stats:i,internal:g,changed:u,linked:b}){const h=new Map,v=[];let S=0,x;function A(){if(x===void 0)try{x=e().getExtension("KHR_parallel_shader_compile")||null}catch{x=null}return x}function k(){let r=0;for(const o of h.values())!g(o.key)&&o.state!=="failed"&&(r+=1);i.programs=r}function w(r,o=a()){if(o){const s=e();try{r.program&&s.deleteProgram(r.program)}catch{}try{r.vs&&s.deleteShader(r.vs)}catch{}try{r.fs&&s.deleteShader(r.fs)}catch{}}r.program=null,r.vs=null,r.fs=null,r.locations?.clear(),r.locations=null}function E(r,o){const s=e();if(s.getShaderParameter(o.vs,s.COMPILE_STATUS)&&s.getShaderParameter(o.fs,s.COMPILE_STATUS)&&s.getProgramParameter(o.program,s.LINK_STATUS)){o.state="ready",o.position=s.getAttribLocation(o.program,"a_position"),o.locations=new Map;return}s.isContextLost?.()||console.error(`visualizer: FX ${r} did not compile:`,s.getShaderInfoLog(o.fs)||s.getProgramInfoLog(o.program)),w(o),o.state="failed",i.failed+=1}function R(r,o,s=!1){if(h.has(r))return h.get(r);const n=e();i.compiles+=1;const p={key:r,state:"linking",program:null,vs:null,fs:null,position:-1,locations:null,used:S};h.set(r,p),u();try{p.vs=n.createShader(n.VERTEX_SHADER),n.shaderSource(p.vs,ie(t)),n.compileShader(p.vs),p.fs=n.createShader(n.FRAGMENT_SHADER),n.shaderSource(p.fs,se(o,t)),n.compileShader(p.fs),p.program=n.createProgram(),n.attachShader(p.program,p.vs),n.attachShader(p.program,p.fs),n.linkProgram(p.program),s||!A()?E(r,p):v.push(p)}catch(j){console.error(`visualizer: FX ${r} did not compile:`,j),w(p),p.state="failed",i.failed+=1}return k(),p}function P(r,o){return r.locations.has(o)||r.locations.set(o,e().getUniformLocation(r.program,o)),r.locations.get(o)}return{programs:h,linking:v,start:R,location:P,nextTick(){return S+=1,S},get linkingCount(){let r=0;for(const o of v)!g(o.key)&&o.state==="linking"&&(r+=1);return r},pollLinks(){if(!v.length)return!1;const r=A();if(!r||!a())return!1;i.polls+=1;let o=!1;for(let s=v.length-1;s>=0;s-=1){const n=v[s];if(n.state!=="linking"){v.splice(s,1);continue}let p=!0;try{p=e().getProgramParameter(n.program,r.COMPLETION_STATUS_KHR)!==!1}catch{}p&&(v.splice(s,1),E(n.key,n),b(n),o=!0)}return o},evict(r){const o=[];for(const[s,n]of h)g(s)||r.has(s)||n.state==="linking"||n.state!=="failed"&&o.push([s,n]);o.sort((s,n)=>n[1].used-s[1].used);for(const[s,n]of o.slice(6))w(n),h.delete(s),i.programsDeleted+=1;k()},countPrograms:k,ready(r,o){const s=R(r,o);return s.state==="ready"?s:null},drop(r,o=!1){const s=h.get(r);if(!s)return!1;if(s.state==="linking"){if(!o)return!1;a()&&e().getProgramParameter(s.program,e().LINK_STATUS);const n=v.indexOf(s);n>=0&&v.splice(n,1)}return w(s),h.delete(r),!0},set1f(r,o,s){const n=P(r,o);n!=null&&e().uniform1f(n,s)},set1i(r,o,s){const n=P(r,o);n!=null&&e().uniform1i(n,s)},lost(){for(const r of h.values())w(r,!1);h.clear(),v.length=0,x=void 0,k()},destroy(){for(const r of h.values())r.state!=="linking"&&((r.program||r.vs||r.fs)&&(i.programsDeleted+=1),w(r));h.clear(),v.length=0,k()}}}export{Z as _,ge as a,he as c,de as d,ue as f,ve as g,_e as h,I as i,fe as l,be as m,le as n,F as o,me as p,ce as r,L as s,we as t,te as u,T as v};
