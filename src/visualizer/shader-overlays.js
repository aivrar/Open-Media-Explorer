/**
 * GPU shader overlays (overhaul phase 4A): ornaments drawn by the graphics
 * card in a pass of their own (overlay-passes.js), no canvas and no upload.
 * Each is a GLSL ES 1.00 function
 *
 *   vec4 evalShaderOverlay(vec2 uv)
 *
 * giving its colour at `uv` (0..1, bottom up), premultiplied, mostly
 * transparent so the scene shows through. overlay-passes.js splices it into
 * the blended overlay's pass (overlay-blend-glsl.js overlayBlendSource), so a
 * GPU overlay takes every blend-in, mask, "Scene colors" tint, hue turn and
 * fade the canvas sheet takes. fx-chain.js fxFragment turns the text into
 * WebGL 1 or WebGL 2.
 *
 * The rules each text keeps (tests/visualizer-overlay-phase4.test.js lints
 * them; tests/helpers/visualizer-compile-check.py --overlays compiles them):
 *   - no screen-space derivatives: one pixel is `1.0 / max(1.0, u_res.y)`
 *   - no round, tanh, asinh, acosh, atanh, no array constructors, no integer
 *     modulo or bit operations, loops with constant bounds only
 *   - none of the words WebGL 2 reserves or fx-chain.js rewrites (see
 *     SHADER_OVERLAY_FORBIDDEN), not even inside a longer name
 *   - no clock of its own: every motion comes from the uniforms below,
 *     wrapped by shader-overlay-layer.js (no drift in long runs)
 *   - the beat moves the geometry and the hue, never the alpha or how much
 *     is covered at once (flash-safe)
 *   - one marked `refract` (phase 4B) also defines
 *       vec2 evalOverlayRefract(vec2 uv)
 *     the uv shift of the scene seen through it, clamped to its own bound
 *     (at most OVERLAY_REFRACT_MAX each way, overlay-blend-glsl.js), and
 *     changing smoothly in time (no jump on the beat)
 *
 *   u_res       the picture's size in pixels
 *   u_ov_phase  x the main turn (0..1), y the counter-turn (0..1), z the beat
 *               ratchet (0..1 turns), w the slow morph (0..1)
 *   u_ov_trip   x hue travel (turns), y gentle scale (0..1), z the bass,
 *               smoothed (0..1), w detail for the quality (0.5..1)
 *   u_ov_p0     the overlay's seeded settings: x symmetry or variant, y
 *               detail (0.6..1), z crispness (0.5..1), w base hue (turns)
 */

/** The overlays' uniforms and helpers, ahead of each one's own text. */
export const SHADER_OVERLAY_PRELUDE = `uniform vec2 u_res;
uniform vec4 u_ov_phase;
uniform vec4 u_ov_trip;
uniform vec4 u_ov_p0;
float so_ease(float a, float b, float x) {
    float t = clamp((x - a) / (b - a), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}
float so_angle(vec2 p) {
    if (p.x == 0.0) return sign(p.y) * 1.57079632679;
    return atan(p.y, p.x);
}
vec3 so_hue(float h) {
    return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
}
vec2 so_frame(vec2 uv) {
    vec2 p = uv * 2.0 - 1.0;
    p.x *= u_res.x / max(1.0, u_res.y);
    return p;
}
float so_ink(float d, float w, float aa) {
    return 1.0 - so_ease(w - aa, w + aa, d);
}
vec4 so_over(vec4 acc, vec3 c, float a) {
    return vec4(c * a + acc.rgb * (1.0 - a), a + acc.a * (1.0 - a));
}`;

/* ---- Rose Window: a Gothic rose, its outer and inner tiers turning
   against each other and clicking a quarter-notch on the beat ---- */
const ROSE_WINDOW = `float rw_lancet(vec2 p, float len, float wid) {
    p = abs(p);
    float r = 0.5 * (len * len / wid + wid);
    float d = r - wid;
    if ((p.y - len) * d > p.x * len) return length(p - vec2(0.0, len));
    return length(p + vec2(d, 0.0)) - r;
}
vec4 evalShaderOverlay(vec2 uv) {
    float px = 1.0 / max(1.0, u_res.y);
    float zoom = 0.86 * (1.0 + 0.035 * u_ov_trip.y);
    vec2 p = so_frame(uv) / zoom;
    float r = length(p);
    if (r > 1.1) return vec4(0.0);
    float aa = 2.0 * px / zoom * mix(1.6, 0.8, u_ov_p0.z);
    float n = u_ov_p0.x;
    float sector = 6.28318530718 / n;
    float notch = u_ov_phase.z * 6.28318530718 * (16.0 / n);
    float base = so_angle(p);
    float glow = 0.92 + 0.08 * u_ov_trip.z;
    float hue0 = u_ov_p0.w + u_ov_trip.x;
    float detail = clamp(u_ov_trip.w * u_ov_p0.y, 0.3, 1.0);
    vec3 lead = mix(vec3(1.0, 0.97, 0.9), so_hue(hue0 + 0.08), 0.3) * glow;
    vec4 acc = vec4(0.0);
    float dmin = 1.0;

    // The outer tier: one pointed petal per sector, two lancet lights and
    // an oculus in it, mullions between.
    float ao = base - 6.28318530718 * u_ov_phase.x - notch;
    float idx = floor(ao / sector + 0.5);
    float fo = ao - idx * sector;
    float k = mod(idx, n);
    vec2 q = r * vec2(cos(fo), sin(fo));
    float halfW = 0.69 * sin(0.5 * sector) * 0.86;
    float dPet = rw_lancet(vec2(q.y, q.x - 0.69), 0.235, halfW);
    float dLan = rw_lancet(vec2(abs(q.y) - halfW * 0.42, q.x - 0.635), 0.125, halfW * 0.34);
    float dOc = length(vec2(q.y, q.x - 0.84)) - halfW * 0.3;
    float two = mod(k, 2.0);
    // Four panes per tint cycle. A ratchet wrap moves exactly sixteen panes.
    float glass = 0.88 + 0.12 * sin(q.x * 47.0 + q.y * 29.0 + 1.57079632679 * mod(k, 4.0));
    if (dPet < 0.0) {
        float h = hue0 + 0.07 * two + 0.25 * (r - 0.46);
        acc = so_over(acc, so_hue(h) * glass, 0.15);
    }
    if (dLan < 0.0) acc = so_over(acc, so_hue(hue0 + 0.33 + 0.05 * two) * glass, 0.22);
    if (dOc < 0.0) acc = so_over(acc, so_hue(hue0 + 0.6), 0.26);
    float mull = r * sin(0.5 * sector - abs(fo));
    float mullOn = so_ease(0.43, 0.46, r) * (1.0 - so_ease(0.94, 0.97, r));

    // The inner tier, turning the other way: a ring of round foils, a small
    // rosette of petals and the hub.
    float ai = base + 6.28318530718 * u_ov_phase.y + notch;
    float idx2 = floor(ai / sector + 0.5);
    float fi = ai - idx2 * sector;
    vec2 q2 = r * vec2(cos(fi), sin(fi));
    float rf = 0.335 * sin(0.5 * sector) * 0.9;
    float dFoil = length(q2 - vec2(0.335, 0.0)) - rf;
    float dRos = rw_lancet(vec2(q2.y, q2.x - 0.175), 0.07, 0.175 * sin(0.5 * sector) * 0.8);
    if (dFoil < 0.0) acc = so_over(acc, so_hue(hue0 + 0.5 + 0.06 * mod(idx2, 2.0)) * glass, 0.18);
    if (dRos < 0.0) acc = so_over(acc, so_hue(hue0 + 0.15), 0.2);
    if (r < 0.085) acc = so_over(acc, min(so_hue(hue0 + 0.75) * 1.1, vec3(1.0)), 0.32);

    // The bevelled rim: lit from the upper left, with beads.
    float bevel = 0.55 + 0.45 * dot(p / max(r, 1e-4), vec2(-0.6, 0.8));
    float band = so_ease(0.952, 0.958, r) * (1.0 - so_ease(0.994, 1.0, r));
    acc = so_over(acc, mix(vec3(0.9, 0.85, 0.7), vec3(1.0), bevel) * glow, 0.2 * band * (0.6 + 0.4 * bevel));
    float fb = ao * 2.0 / sector;
    float bead = length(vec2(r - 0.976, r * sin(0.5 * sector * (fb - floor(fb + 0.5)))));

    // The tracery: every line, then its soft glow under them.
    float ink = 0.0;
    float d;
    d = abs(dPet); dmin = min(dmin, d); ink = max(ink, so_ink(d, 0.0045, aa));
    d = abs(dPet + 0.022); ink = max(ink, 0.7 * so_ink(d, 0.0022, aa) * detail);
    d = abs(dLan); dmin = min(dmin, d); ink = max(ink, 0.85 * so_ink(d, 0.003, aa));
    d = abs(dOc); ink = max(ink, 0.85 * so_ink(d, 0.0028, aa));
    d = mull + (1.0 - mullOn); dmin = min(dmin, d); ink = max(ink, so_ink(d, 0.004, aa) * mullOn);
    d = abs(dFoil); dmin = min(dmin, d); ink = max(ink, 0.85 * so_ink(d, 0.0032, aa));
    d = abs(dRos); ink = max(ink, 0.8 * so_ink(d, 0.0026, aa));
    d = abs(r - 0.085); ink = max(ink, so_ink(d, 0.004, aa));
    d = abs(r - 0.44); dmin = min(dmin, d); ink = max(ink, so_ink(d, 0.0045, aa));
    d = abs(r - 0.26); ink = max(ink, 0.6 * so_ink(d, 0.0018, aa) * detail);
    d = abs(r - 0.955); dmin = min(dmin, d); ink = max(ink, so_ink(d, 0.005, aa));
    d = abs(r - 0.998); ink = max(ink, so_ink(d, 0.0035, aa) * (0.7 + 0.3 * bevel));
    ink = max(ink, 0.9 * so_ink(bead, 0.0075, aa));
    float halo = 0.16 * exp(-dmin * 70.0) * glow;
    acc = so_over(acc, so_hue(hue0 + 0.1) * 0.9 + 0.1, halo);
    acc = so_over(acc, lead, 0.88 * ink);
    return acc * (1.0 - so_ease(1.0, 1.08, r));
}`;

/* ---- Guilloche Weave: a banknote's braided wreath of rosette strands,
   their harmonic phase ratcheting round on the beat (moire ripples) ---- */
const GUILLOCHE = `vec4 evalShaderOverlay(vec2 uv) {
    float px = 1.0 / max(1.0, u_res.y);
    float zoom = 0.9 * (1.0 + 0.03 * u_ov_trip.y);
    vec2 p = so_frame(uv) / zoom;
    float r = length(p);
    float rm = 0.66;
    if (abs(r - rm) > 0.3) return vec4(0.0);
    float aa = 2.0 * px / zoom * mix(1.5, 0.75, u_ov_p0.z);
    float a = so_angle(p) - 6.28318530718 * u_ov_phase.x;
    float count = u_ov_p0.x;
    float detail = clamp(u_ov_trip.w * u_ov_p0.y, 0.3, 1.0);
    float lobes = floor(5.0 + 4.0 * u_ov_p0.y + 0.5);
    float lobes2 = lobes * 2.0 + 1.0;
    float amp1 = 0.08 + 0.025 * u_ov_phase.w;
    float amp2 = 0.03 * (0.5 + detail);
    float rip = 6.28318530718 * (u_ov_phase.z + u_ov_phase.y);
    float w = 2.0 * px / zoom * (0.55 + 0.35 * (1.0 - u_ov_p0.z));
    float hue0 = u_ov_p0.w + u_ov_trip.x;
    float iris = 0.12 * sin(3.0 * a + 6.28318530718 * u_ov_trip.x);
    vec3 col = vec3(0.0);
    float cov = 0.0;
    float halo = 0.0;
    for (int i = 0; i < 32; i++) {
        float fi = float(i);
        if (fi >= count) break;
        float ph = 6.28318530718 * fi / count;
        float s1 = lobes * a + ph;
        float s2 = lobes2 * a - 2.0 * ph + rip;
        float f = rm + amp1 * sin(s1) + amp2 * sin(s2);
        float df = amp1 * lobes * cos(s1) + amp2 * lobes2 * cos(s2);
        float d = abs(r - f) / sqrt(1.0 + df * df / max(r * r, 1e-4));
        halo += exp(-d * 80.0);
        float ink = so_ink(d, w, aa);
        if (ink <= 0.0) continue;
        col += so_hue(hue0 + 0.35 * fi / count + iris) * ink;
        cov += ink;
    }
    // The frame: a fine wave on each side of the wreath.
    float wave = 0.006 * sin(count * 2.0 * a + rip);
    float edge = min(abs(r - (rm + 0.195 + wave)), abs(r - (rm - 0.195 - wave)));
    float frameInk = 0.8 * so_ink(edge, w * 1.3, aa);
    vec3 tone = cov > 1e-4 ? col / cov : so_hue(hue0);
    tone = mix(tone, vec3(1.0), 0.18 * min(cov, 1.0));
    vec4 acc = vec4(0.0);
    acc = so_over(acc, so_hue(hue0 + 0.2 + iris), min(0.22, halo * 0.03) * (0.92 + 0.08 * u_ov_trip.z));
    acc = so_over(acc, mix(vec3(1.0), so_hue(hue0 + 0.5), 0.4), frameInk);
    acc = so_over(acc, tone, 0.85 * min(cov, 1.0));
    return acc * (1.0 - so_ease(0.25, 0.3, abs(r - rm)));
}`;

/* ---- Neon Wire: a turning neon wireframe in perspective: a star of an
   octahedron and a cube, a torus knot's tube, or a tesseract in 4D ---- */
const NEON_WIRE = `vec3 nw_turn(vec3 v, float a, float b) {
    float ca = cos(a);
    float sa = sin(a);
    v = vec3(ca * v.x + sa * v.z, v.y, ca * v.z - sa * v.x);
    float cb = cos(b);
    float sb = sin(b);
    return vec3(v.x, cb * v.y - sb * v.z, sb * v.y + cb * v.z);
}
vec3 nw_view(mat3 m, vec3 v) {
    vec3 t = m * v;
    float k = 3.2 / (3.2 + t.z);
    return vec3(t.xy * k, t.z);
}
vec3 nw_knot(float t, float off) {
    float tube = 0.27 + off;
    float rr = 0.62 + tube * cos(3.0 * t);
    return vec3(rr * cos(2.0 * t), rr * sin(2.0 * t), 1.2 * tube * sin(3.0 * t));
}
vec3 nw_hyper(vec4 v, float c1, float s1, float c2, float s2) {
    v = vec4(c1 * v.x - s1 * v.w, v.y, v.z, s1 * v.x + c1 * v.w);
    v = vec4(v.x, v.y, c2 * v.z - s2 * v.w, s2 * v.z + c2 * v.w);
    return v.xyz * (1.45 / (2.6 - v.w));
}
void nw_seg(vec2 p, vec3 a, vec3 b, float w, float aa, float tube, inout vec4 col, inout float core, inout float halo) {
    vec2 pa = p - a.xy;
    vec2 ba = b.xy - a.xy;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    float d = length(pa - ba * h);
    if (d > 0.12 + tube) return;
    // A tube: its two bright walls and a faint glass core between them.
    float fill = tube > 0.0 ? 0.22 * so_ink(d, tube, aa) : 0.0;
    d = abs(d - tube);
    float t = clamp(mix(a.z, b.z, h) * 0.6 + 0.5, 0.0, 1.0);
    vec3 c = t < 0.5 ? mix(vec3(0.1, 0.95, 1.0), vec3(1.0, 0.2, 0.85), t * 2.0)
        : mix(vec3(1.0, 0.2, 0.85), vec3(1.0, 0.78, 0.25), t * 2.0 - 1.0);
    float near = 1.0 - 0.45 * t;
    float k = max(so_ink(d, w, aa), fill) * near;
    float g = exp(-d * 48.0) * near;
    // The colours weighted; the cover the strongest one's (no beads where
    // pieces meet).
    col += vec4(c * (k + 0.35 * g), k + 0.35 * g);
    core = max(core, k);
    halo = max(halo, g);
}
vec4 evalShaderOverlay(vec2 uv) {
    float px = 1.0 / max(1.0, u_res.y);
    float zoom = 0.78 * (1.0 + 0.04 * u_ov_trip.y);
    vec2 p = so_frame(uv) / zoom;
    if (length(p) > 1.75) return vec4(0.0);
    float aa = 2.0 * px / zoom * mix(1.4, 0.7, u_ov_p0.z);
    float w = 2.0 * px / zoom * (0.7 + 0.5 * (1.0 - u_ov_p0.z));
    float yaw = 6.28318530718 * (u_ov_phase.x + u_ov_phase.z);
    float variant = u_ov_p0.x;
    // The knot only rocks (seen edge-on its loops would fold into lines).
    float pitch = variant > 0.5 && variant < 1.5 ? 0.55 + 0.4 * sin(6.28318530718 * u_ov_phase.y) : 6.28318530718 * u_ov_phase.y;
    float twist = 0.35 * sin(6.28318530718 * u_ov_phase.x) + 0.25 * (u_ov_phase.w - 0.5);
    mat3 m = mat3(nw_turn(vec3(1.0, 0.0, 0.0), yaw, pitch + twist),
        nw_turn(vec3(0.0, 1.0, 0.0), yaw, pitch + twist),
        nw_turn(vec3(0.0, 0.0, 1.0), yaw, pitch + twist));
    vec4 col = vec4(0.0);
    float core = 0.0;
    float halo = 0.0;
    if (variant < 0.5) {
        for (int e = 0; e < 12; e++) {
            float fe = float(e);
            float ax = floor(fe / 4.0);
            float kk = fe - ax * 4.0;
            float s1 = kk < 1.5 ? -1.0 : 1.0;
            float s2 = mod(kk, 2.0) < 0.5 ? -1.0 : 1.0;
            vec3 a0 = vec3(-1.0, s1, s2);
            vec3 b0 = vec3(1.0, s1, s2);
            vec3 c0 = vec3(s1, 0.0, 0.0);
            vec3 d0 = vec3(0.0, s2, 0.0);
            if (ax > 1.5) {
                a0 = vec3(s1, s2, -1.0); b0 = vec3(s1, s2, 1.0);
                c0 = vec3(0.0, s1, 0.0); d0 = vec3(0.0, 0.0, s2);
            } else if (ax > 0.5) {
                a0 = vec3(s1, -1.0, s2); b0 = vec3(s1, 1.0, s2);
                d0 = vec3(0.0, 0.0, s2);
            }
            nw_seg(p, nw_view(m, a0 * 0.5), nw_view(m, b0 * 0.5), w, aa, 0.0, col, core, halo);
            nw_seg(p, nw_view(m, c0), nw_view(m, d0), w, aa, 0.0, col, core, halo);
        }
    } else if (variant < 1.5) {
        vec3 k0 = nw_view(m, nw_knot(0.0, 0.0));
        float tube = 0.035;
        for (int i = 1; i < 65; i++) {
            float t = 6.28318530718 * float(i) / 64.0;
            vec3 k1 = nw_view(m, nw_knot(t, 0.0));
            nw_seg(p, k0, k1, w, aa, tube, col, core, halo);
            k0 = k1;
        }
    } else {
        float h1 = 6.28318530718 * u_ov_phase.x;
        float h2 = 6.28318530718 * (u_ov_phase.y + u_ov_phase.z);
        float c1 = cos(h1);
        float sn1 = sin(h1);
        float c2 = cos(h2);
        float sn2 = sin(h2);
        for (int e = 0; e < 32; e++) {
            float fe = float(e);
            float ax = floor(fe / 8.0);
            float kk = fe - ax * 8.0;
            float s0 = mod(kk, 2.0) < 0.5 ? -1.0 : 1.0;
            float s1 = mod(floor(kk / 2.0), 2.0) < 0.5 ? -1.0 : 1.0;
            float s2 = kk < 3.5 ? -1.0 : 1.0;
            vec4 a4 = vec4(-1.0, s0, s1, s2);
            vec4 b4 = vec4(1.0, s0, s1, s2);
            if (ax > 2.5) { a4 = vec4(s0, s1, s2, -1.0); b4 = vec4(s0, s1, s2, 1.0); }
            else if (ax > 1.5) { a4 = vec4(s0, s1, -1.0, s2); b4 = vec4(s0, s1, 1.0, s2); }
            else if (ax > 0.5) { a4 = vec4(s0, -1.0, s1, s2); b4 = vec4(s0, 1.0, s1, s2); }
            vec3 a3 = nw_view(m, nw_hyper(a4 * 0.62, c1, sn1, c2, sn2));
            vec3 b3 = nw_view(m, nw_hyper(b4 * 0.62, c1, sn1, c2, sn2));
            nw_seg(p, a3, b3, w, aa, 0.0, col, core, halo);
        }
    }
    if (col.a < 1e-4) return vec4(0.0);
    vec3 tint = col.rgb / col.a;
    float hueSpin = u_ov_p0.w + u_ov_trip.x;
    tint = mix(tint, so_hue(hueSpin) * max(tint.r, max(tint.g, tint.b)), 0.25);
    tint = mix(tint, vec3(1.0), 0.45 * min(core, 1.0));
    float alpha = clamp(min(core, 1.0) * 0.9 + 0.3 * halo * (0.92 + 0.08 * u_ov_trip.z), 0.0, 0.9);
    return vec4(tint * alpha, alpha);
}`;

/* ---- Phyllotaxis Bloom: a sunflower's golden-angle seeds, each pixel's
   nearest one found on its local lattice of parastichies (13, 21, 34) ---- */
const PHYLLOTAXIS = `vec4 evalShaderOverlay(vec2 uv) {
    float px = 1.0 / max(1.0, u_res.y);
    float zoom = 0.92 * (1.0 + 0.03 * u_ov_trip.y);
    vec2 p = so_frame(uv) / zoom;
    float r = length(p);
    if (r > 1.06) return vec4(0.0);
    float aa = 2.0 * px / zoom * mix(1.5, 0.75, u_ov_p0.z);
    float total = floor(140.0 + 220.0 * u_ov_trip.w * u_ov_p0.y);
    float cc = 1.0 / sqrt(total);
    float gold = 0.38196601125;
    float fam = u_ov_p0.x;
    float conv = fam < 17.0 ? 5.0 / 13.0 : (fam < 27.0 ? 8.0 / 21.0 : 13.0 / 34.0);
    float g = gold + (conv - gold) * 0.45 * u_ov_phase.w;
    float ang = so_angle(p) + 6.28318530718 * (u_ov_phase.z - u_ov_phase.x);
    vec2 q = r * vec2(cos(ang), sin(ang));
    float ne = (r / cc) * (r / cc);
    float want = 2.37 * sqrt(max(ne, 1.0));
    float fa = 1.0;
    float fb = 2.0;
    for (int i = 0; i < 12; i++) {
        if (fb >= want) break;
        float t = fa + fb;
        fa = fb;
        fb = t;
    }
    float ka = floor(fa * gold + 0.5);
    float kb = floor(fb * gold + 0.5);
    float ta = fa * g - ka;
    float tb = fb * g - kb;
    // The g terms cancel. Consecutive Fibonacci convergents give +/-1.
    float det = fb * ka - fa * kb;
    float tt = ang / 6.28318530718;
    float i0 = floor((ne * tb - fb * tt) / det + 0.5);
    float j0 = floor((fa * tt - ne * ta) / det + 0.5);
    float best = 1e5;
    float bestN = -1.0;
    for (int di = -1; di <= 1; di++) {
        for (int dj = -1; dj <= 1; dj++) {
            float nn = (i0 + float(di)) * fa + (j0 + float(dj)) * fb;
            if (nn < 1.0 || nn > total) continue;
            float th = 6.28318530718 * fract(nn * g);
            vec2 sp = cc * sqrt(nn) * vec2(cos(th), sin(th));
            float d = length(q - sp);
            if (d < best) {
                best = d;
                bestN = nn;
            }
        }
    }
    if (bestN < 0.0) return vec4(0.0);
    float at = sqrt(bestN / total);
    float sr = cc * (0.3 + 0.1 * at) * (1.0 + 0.04 * u_ov_trip.z);
    float hue = u_ov_p0.w + u_ov_trip.x + 0.55 * at + 0.06 * sin(6.28318530718 * u_ov_phase.y + at * 9.0);
    vec3 seedCol = so_hue(hue);
    float disk = so_ink(best, sr * 0.55, aa);
    float ring = so_ink(abs(best - sr * 0.85), 1.6 * px / zoom, aa);
    float halo = exp(-best / max(sr * 0.7, 1e-4));
    vec4 acc = vec4(0.0);
    acc = so_over(acc, seedCol, 0.22 * halo);
    acc = so_over(acc, mix(seedCol, vec3(1.0), 0.35), 0.6 * ring);
    acc = so_over(acc, mix(seedCol, vec3(1.0), 0.45 * (1.0 - so_ease(0.0, sr * 0.5, best))), 0.85 * disk);
    return acc * (1.0 - so_ease(0.95, 1.05, r));
}`;

/* ---- Poincare Lace: the hyperbolic {7,3} (or {8,3}) tiling of the
   Poincare disk, each point folded into one triangle (two straight mirrors
   and an inversion in the third one's circle). The fold's scale is kept, so
   the lines fade out (and soften) as the tiles shrink toward the rim. The
   disk glides along an axis turning with the main turn, further on the
   beat ---- */
const POINCARE_LACE = `vec2 pl_mul(vec2 a, vec2 b) {
    return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}
vec2 pl_div(vec2 a, vec2 b) {
    return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / max(dot(b, b), 1e-8);
}
vec4 evalShaderOverlay(vec2 uv) {
    float px = 1.0 / max(1.0, u_res.y);
    float zoom = 0.9 * (1.0 + 0.03 * u_ov_trip.y);
    vec2 w = so_frame(uv) / zoom;
    float rw = length(w);
    if (rw > 1.04) return vec4(0.0);
    float pw = 2.0 * px / zoom;
    float aa = pw * mix(1.5, 0.75, u_ov_p0.z);
    float n = clamp(u_ov_p0.x, 7.0, 9.0);
    float sector = 6.28318530718 / n;
    float sn = sin(0.5 * sector);
    // The third mirror: a circle about (cx, 0) at right angles to the rim,
    // meeting the line at pi / n at pi / 3.
    float cx = 0.5 / sqrt(0.25 - sn * sn);
    float r2 = cx * cx - 1.0;
    float rr = sqrt(r2);
    vec2 cc = vec2(cx, 0.0);
    float inr = cx - rr;
    float hue0 = u_ov_p0.w + u_ov_trip.x;
    float detail = clamp(u_ov_trip.w * u_ov_p0.y, 0.3, 1.0);
    // The glide: a Mobius translation (a at most 0.28 long, well inside)
    // along an axis turning with x; then the tiling turns the other way.
    float ax = 6.28318530718 * u_ov_phase.x;
    vec2 a = 0.28 * sin(6.28318530718 * (4.0 * u_ov_phase.z + u_ov_phase.y)) * vec2(cos(ax), sin(ax));
    vec2 den = vec2(1.0, 0.0) + pl_mul(vec2(a.x, -a.y), w);
    vec2 z = pl_div(w + a, den);
    z = pl_mul(z, vec2(cos(ax), -sin(ax)));
    float jac = (1.0 - dot(a, a)) / max(dot(den, den), 1e-6);
    // The folds: into the wedge 0..pi / n, then out of the circle, again
    // until it is out; jac keeps the scale (an inversion's is r2 / dd).
    float flips = 0.0;
    float done = 0.0;
    float an = 0.0;
    for (int i = 0; i < 16; i++) {
        an = so_angle(z);
        an = an - sector * floor(an / sector);
        an = 0.5 * sector - abs(an - 0.5 * sector);
        z = length(z) * vec2(cos(an), sin(an));
        vec2 dc = z - cc;
        float dd = dot(dc, dc);
        if (dd >= r2) {
            done = 1.0;
            break;
        }
        float k = r2 / max(dd, 1e-8);
        z = cc + dc * k;
        jac *= k;
        flips += 1.0;
    }
    // A tile's size on the screen (pixels): the lines fade out below a few,
    // their edges softening first, so the rim never glitters.
    float tilePx = inr / max(jac * pw, 1e-6);
    float lod = done * so_ease(2.5, 9.0, tilePx);
    float fine = done * so_ease(9.0, 24.0, tilePx);
    float aw = aa * (1.0 + 1.5 * (1.0 - lod));
    float lw = pw * (0.6 + 0.4 * (1.0 - u_ov_p0.z));
    float rz = length(z);
    float dc0 = length(z - cc);
    float dEdge = max(dc0 - rr, 0.0) / jac;
    float dLace = abs(dc0 - rr - 0.12 * inr) / jac;
    float dSpoke = rz * sin(max(0.5 * sector - an, 0.0)) / jac;
    float dHub = abs(rz - inr * (0.28 + 0.1 * cos(n * an))) / jac;
    float ink = so_ink(dEdge, lw, aw) * lod;
    ink = max(ink, 0.6 * so_ink(dLace, lw * 0.6, aw) * fine * detail);
    ink = max(ink, 0.35 * so_ink(dSpoke, lw * 0.5, aw) * fine * detail);
    ink = max(ink, 0.7 * so_ink(dHub, lw * 0.6, aw) * fine);
    float halo = 0.14 * exp(-dEdge / max(pw * 3.0, 1e-5)) * lod;
    // Stained glass: each ring of tiles its own hue (the alpha the same).
    float par = mod(flips, 2.0);
    vec3 glassC = so_hue(hue0 + 0.12 * par + 0.05 * mod(flips, 3.0) + 0.08 * rz / inr);
    float inside = 1.0 - so_ease(0.97, 1.0, rw);
    vec3 lace = mix(vec3(1.0, 0.97, 0.9), so_hue(hue0 + 0.05 + 0.1 * par), 0.35) * (0.92 + 0.08 * u_ov_trip.z);
    float rim = so_ink(abs(rw - 1.0), lw * 1.2, aa);
    vec4 acc = vec4(0.0);
    acc = so_over(acc, glassC, 0.07 * lod * inside);
    acc = so_over(acc, so_hue(hue0 + 0.1) * 0.9 + 0.1, halo * inside);
    acc = so_over(acc, lace, 0.85 * ink * inside);
    acc = so_over(acc, mix(vec3(1.0), so_hue(hue0 + 0.5), 0.3), 0.55 * rim);
    return acc * (1.0 - so_ease(1.0, 1.04, rw));
}`;

/* ---- Prism Veil: a veil of triangular crystal facets over the whole
   picture, each tilted its own way (bending the scene behind it), the tilts
   turning over on the beat, a glint travelling across the bevels ---- */
const PRISM_VEIL = `vec2 pv_hash(vec3 c) {
    vec2 h = vec2(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)));
    return fract(sin(h) * 43758.5453) * 2.0 - 1.0;
}
// The facet at uv: x the distance to its nearest edge (frame units), y
// where the travelling glint is on it (turns), zw its tilt (-1..1).
vec4 pv_facet(vec2 uv) {
    vec2 p = so_frame(uv);
    float scale = 5.0 + 1.5 * u_ov_p0.x;
    float th = 6.28318530718 * u_ov_phase.x;
    float cs = cos(th);
    float sn = sin(th);
    vec2 q = vec2(cs * p.x + sn * p.y, cs * p.y - sn * p.x) * scale;
    vec2 s = vec2(q.x - q.y * 0.57735026919, q.y * 1.15470053838);
    vec2 ci = floor(s);
    vec2 f = s - ci;
    float up = step(1.0, f.x + f.y);
    vec3 b = up > 0.5 ? vec3(f.x + f.y - 1.0, 1.0 - f.y, 1.0 - f.x) : vec3(1.0 - f.x - f.y, f.x, f.y);
    float edge = min(b.x, min(b.y, b.z)) * 0.86602540378 / scale;
    // One set of tilts per beat notch (1/64 turn), eased from one to the
    // next as the ratchet slews (never a jump; 63 wraps to 0).
    float kz = fract(u_ov_phase.z) * 64.0;
    float k0 = floor(kz);
    float k1 = k0 > 62.5 ? 0.0 : k0 + 1.0;
    float e = so_ease(0.0, 1.0, kz - k0);
    vec3 id = vec3(ci, up * 0.53);
    vec2 tilt = mix(pv_hash(id + vec3(0.0, 0.0, 1.31 * k0)), pv_hash(id + vec3(0.0, 0.0, 1.31 * k1)), e);
    float glint = dot(p, vec2(0.6, 0.8)) * 1.3 - 2.0 * u_ov_phase.y;
    return vec4(edge, glint, tilt);
}
// The scene's shift: the facet's tilt, none at its edges (the bevel eases
// it), so a moving edge never jumps the scene.
vec2 evalOverlayRefract(vec2 uv) {
    vec4 f = pv_facet(uv);
    return clamp(f.zw * 0.014 * so_ease(0.0, 0.018, f.x), vec2(-0.014), vec2(0.014));
}
vec4 evalShaderOverlay(vec2 uv) {
    float px = 1.0 / max(1.0, u_res.y);
    vec4 f = pv_facet(uv);
    float aa = 2.0 * px * mix(1.5, 0.75, u_ov_p0.z);
    float w = 2.0 * px * (0.5 + 0.4 * (1.0 - u_ov_p0.z));
    float detail = clamp(u_ov_trip.w * u_ov_p0.y, 0.3, 1.0);
    float hue0 = u_ov_p0.w + u_ov_trip.x;
    float la = 6.28318530718 * u_ov_phase.y;
    float lit = 0.5 + 0.5 * clamp(dot(f.zw, vec2(cos(la), sin(la))), -1.0, 1.0);
    float glint = 0.5 + 0.5 * sin(6.28318530718 * f.y);
    glint = glint * glint * glint * glint;
    float bev = 1.0 - so_ease(0.0, 0.018, f.x);
    vec3 face = so_hue(hue0 + 0.12 * f.z + 0.08 * f.w);
    vec3 shine = mix(face, vec3(1.0), 0.35 + 0.4 * lit);
    // Both facets meet at the same color and glint at a shared edge.
    vec3 edgeColor = mix(so_hue(hue0), vec3(1.0), 0.55);
    face = mix(face, edgeColor, bev);
    shine = mix(shine, edgeColor, bev);
    vec4 acc = vec4(0.0);
    acc = so_over(acc, mix(face, shine, 0.5), 0.07);
    acc = so_over(acc, shine, 0.14 * bev * detail);
    float ink = so_ink(f.x, w, aa);
    acc = so_over(acc, mix(shine, vec3(1.0), glint), ink * (0.35 + 0.25 * glint));
    return acc;
}`;

/* ---- Liquid Glass Ribbons: ribbons of glass flowing one way across the
   picture, a thin film's colours on them, bending the scene behind ---- */
const LIQUID_RIBBONS = `// The ribbons at uv: xy the slope of their glass (-1..1 each, for the
// bend), z the glass's thickness (0..1), w the distance to the nearest rim
// from inside (frame units).
vec4 lr_glass(vec2 uv) {
    vec2 p = so_frame(uv);
    float tilt = u_ov_p0.x > 0.5 ? -0.42 : 0.0;
    float ct = cos(tilt);
    float st = sin(tilt);
    p = vec2(ct * p.x - st * p.y, st * p.x + ct * p.y);
    // One way only: both turns only move forward (whole turns: no seam).
    float flow = 6.28318530718 * (2.0 * u_ov_phase.x + 4.0 * u_ov_phase.z);
    float wid = 0.075 + 0.03 * u_ov_p0.y;
    vec2 slope = vec2(0.0);
    float thick = 0.0;
    float rimD = 1.0;
    for (int i = 0; i < 5; i++) {
        float fi = float(i);
        float y0 = -0.8 + 0.4 * fi + 0.05 * sin(fi * 2.3);
        float k1 = 1.6 + 0.35 * fi;
        float k2 = 3.1 - 0.25 * fi;
        float ph = fi * 1.7;
        float yc = y0 + 0.16 * sin(k1 * p.x - flow + ph) + 0.05 * sin(k2 * p.x - 2.0 * flow + 2.0 * ph);
        float dy = 0.16 * k1 * cos(k1 * p.x - flow + ph) + 0.05 * k2 * cos(k2 * p.x - 2.0 * flow + 2.0 * ph);
        float nl = inversesqrt(1.0 + dy * dy);
        float s = (p.y - yc) * nl / wid;
        if (abs(s) >= 1.0) continue;
        float u = 1.0 - s * s;
        thick = max(thick, u * u);
        // The slope of u * u across it: none at the rims, at most 1.54 at
        // s = 1 / sqrt(3) (scaled to 1).
        slope += -4.0 * s * u * 0.6495 * vec2(-dy, 1.0) * nl;
        rimD = min(rimD, (1.0 - abs(s)) * wid);
    }
    slope = vec2(ct * slope.x + st * slope.y, ct * slope.y - st * slope.x);
    return vec4(slope, thick, rimD);
}
vec2 evalOverlayRefract(vec2 uv) {
    vec4 g = lr_glass(uv);
    return clamp(g.xy * 0.012, vec2(-0.012), vec2(0.012));
}
vec4 evalShaderOverlay(vec2 uv) {
    float px = 1.0 / max(1.0, u_res.y);
    vec4 g = lr_glass(uv);
    if (g.z <= 0.0) return vec4(0.0);
    float aa = 2.0 * px * mix(1.5, 0.75, u_ov_p0.z);
    float hue0 = u_ov_p0.w + u_ov_trip.x;
    // The thin film: its thickness (breathing a little with the bass) gives
    // its colours; the alpha never follows the bass.
    float film = (0.35 + 0.65 * g.z) * (1.0 + 0.12 * u_ov_trip.z) * mix(1.6, 2.6, u_ov_p0.y);
    vec3 sheen = 0.5 + 0.5 * cos(6.28318530718 * (film / vec3(1.0, 0.84, 0.7) + hue0));
    float spec = clamp(dot(g.xy, vec2(-0.6, 0.8)), 0.0, 1.0);
    spec = spec * spec * spec;
    float body = so_ease(0.0, aa, g.w);
    float rim = so_ink(g.w, 1.6 * px, aa);
    vec4 acc = vec4(0.0);
    acc = so_over(acc, mix(sheen, vec3(1.0), 0.25), (0.1 + 0.12 * g.z) * body);
    acc = so_over(acc, mix(sheen, vec3(1.0), 0.6), 0.45 * spec * body);
    acc = so_over(acc, mix(sheen, vec3(1.0), 0.7), 0.5 * rim);
    return acc;
}`;

/** Moire Lens's numbers, shared by its text and the step cap
 *  (shader-overlay-layer.js): `rings` per frame unit at most (the frame is 2
 *  units high), the two centres `sepMid` +- `sepSwing` apart (with the beat
 *  ratchet, sin(2 pi z)), its colours all of luma `luma`, its alpha at most
 *  `alpha`. */
export const MOIRE_LENS = Object.freeze({
  rings: 16, sepMid: 0.24, sepSwing: 0.1, luma: 0.5, alpha: 0.38,
});
const glslNum = (value) => Number(value).toFixed(2);

/* ---- Moire Lens: two families of rings whose centres orbit each other,
   their interference sweeping wide fringes across the picture. Flash-safe
   by its make: every colour has the same luma (the fringes swing hue, not
   light), the alpha is capped and swings gently, and the fringes' phase
   moves at under 1 Hz anywhere (shader-overlay-layer.js caps its steps;
   nothing else here moves the rings) ---- */
const MOIRE_LENS_GLSL = `vec3 ml_tone(float h) {
    vec3 c = so_hue(h);
    float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
    if (y > ${glslNum(MOIRE_LENS.luma)}) return c * (${glslNum(MOIRE_LENS.luma)} / y);
    return mix(c, vec3(1.0), (${glslNum(MOIRE_LENS.luma)} - y) / (1.0 - y));
}
vec4 evalShaderOverlay(vec2 uv) {
    float px = 1.0 / max(1.0, u_res.y);
    vec2 p = so_frame(uv);
    float k = ${glslNum(MOIRE_LENS.rings)} * mix(0.8, 1.0, u_ov_p0.y);
    float sep = ${glslNum(MOIRE_LENS.sepMid)} + ${glslNum(MOIRE_LENS.sepSwing)} * sin(6.28318530718 * u_ov_phase.z);
    float th = 6.28318530718 * u_ov_phase.x;
    vec2 c = 0.5 * sep * vec2(cos(th), sin(th));
    float d1 = length(p - c);
    float d2 = length(p + c);
    // The fringes: where the two ring families fall in and out of step.
    float env = 0.5 + 0.5 * cos(6.28318530718 * k * (d1 - d2));
    // The rings themselves, faded out where they come near a pixel apart.
    float fineOn = so_ease(3.0, 8.0, 1.0 / max(k * 2.0 * px, 1e-5));
    float rings = 0.5 + 0.5 * cos(6.28318530718 * k * d1) * cos(6.28318530718 * k * d2);
    float t = clamp(mix(env, rings, 0.3 * fineOn * u_ov_p0.z), 0.0, 1.0);
    float hue0 = u_ov_p0.w + u_ov_trip.x;
    vec3 col = mix(ml_tone(hue0), ml_tone(hue0 + 0.33 + 0.11 * u_ov_p0.x), t);
    vec2 e = min(uv, 1.0 - uv);
    float edge = so_ease(0.0, 0.14, min(e.x, e.y));
    float alpha = min(${glslNum(MOIRE_LENS.alpha)}, ${glslNum(MOIRE_LENS.alpha)} * mix(0.6, 1.0, env) * edge);
    return vec4(col * alpha, alpha);
}`;

/** The GPU overlays: id -> { label, cost, glsl (its own text, without the
 *  prelude), refract (it bends the scene: evalOverlayRefract) }. The
 *  catalog rows are in overlay-catalog.js. */
export const SHADER_OVERLAYS = Object.freeze({
  rose_window: Object.freeze({ label: 'Rose Window', cost: 'light', glsl: ROSE_WINDOW }),
  guilloche: Object.freeze({ label: 'Guilloche Weave', cost: 'light', glsl: GUILLOCHE }),
  neon_wire: Object.freeze({ label: 'Neon Wire', cost: 'medium', glsl: NEON_WIRE }),
  phyllotaxis: Object.freeze({ label: 'Phyllotaxis Bloom', cost: 'light', glsl: PHYLLOTAXIS }),
  poincare_lace: Object.freeze({ label: 'Poincare Lace', cost: 'medium', glsl: POINCARE_LACE }),
  prism_veil: Object.freeze({
    label: 'Prism Veil', cost: 'light', glsl: PRISM_VEIL, refract: true,
  }),
  liquid_ribbons: Object.freeze({
    label: 'Liquid Glass Ribbons', cost: 'light', glsl: LIQUID_RIBBONS, refract: true,
  }),
  moire_lens: Object.freeze({ label: 'Moire Lens', cost: 'light', glsl: MOIRE_LENS_GLSL }),
});
export const SHADER_OVERLAY_IDS = Object.freeze(Object.keys(SHADER_OVERLAYS));

/** Words no overlay text may hold anywhere (WebGL 2 reserves them, or
 *  fx-chain.js fxFragment rewrites them). */
export const SHADER_OVERLAY_FORBIDDEN = Object.freeze(['texture', 'fragColor', 'sample', 'smooth', 'flat']);

/** Overlay `id`'s row (SHADER_OVERLAYS), or null. */
export const shaderOverlayRow = (id) => (Object.prototype.hasOwnProperty.call(SHADER_OVERLAYS, id) ? SHADER_OVERLAYS[id] : null);

/** Overlay `id`'s whole text (the prelude and its evalShaderOverlay), or
 *  null for an id that is not one. */
export function shaderOverlayGlsl(id) {
  const row = shaderOverlayRow(id);
  return row ? `${SHADER_OVERLAY_PRELUDE}\n${row.glsl}` : null;
}
