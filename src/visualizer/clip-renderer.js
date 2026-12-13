/**
 * Clip Scenes: draws the clip playing now (clip-decks.js deck A) as a
 * stylized full-screen picture, in the Visualizer's own WebGL context (no
 * second context, no library). It draws where a scene would: straight to the
 * screen, or into the FX chain's framebuffer, so post effects, Color travel,
 * overlays and the warp dissolve apply to clips as to scenes.
 *
 * The video is uploaded only when it has a new decoded frame (the decks'
 * frameVersion). The previous frame stays in a second texture (the two are
 * swapped, nothing is copied) for the Motion Glow look.
 *
 * The soft luma ceiling (createLumaCeiling) keeps small flicker (an old
 * projector's shimmer) as it is and damps only large sudden jumps in
 * brightness, so a strobing clip is softened without dulling the rest.
 *
 * Show upgrade phase 4: the Frame-Diff Neon look (only what moves lights
 * up), Blend's silhouette mask (u_mask_mode: the clip's light, movement or
 * shadows cut the scene out, with a soft glowing rim) and the Channel Surf
 * tuning static (u_static: TV snow and sync tears over a cut, never brighter
 * than STATIC_LUMA_MAX, fading out over STATIC_S).
 */

export const CLIP_STYLES = Object.freeze({
  vivid: Object.freeze({ index: 0, label: 'Vivid Color' }),
  neon_edge: Object.freeze({ index: 1, label: 'Neon Edge' }),
  thermal: Object.freeze({ index: 2, label: 'Thermal' }),
  diff_glow: Object.freeze({ index: 3, label: 'Motion Glow' }),
  poster_crt: Object.freeze({ index: 4, label: 'Poster CRT' }),
  kaleido: Object.freeze({ index: 5, label: 'Kaleido Mirror' }),
  frame_diff: Object.freeze({ index: 6, label: 'Frame-Diff Neon' }),
});
/** Blend's silhouette mask (u_mask_mode 0..3). */
export const CLIP_MASKS = Object.freeze({
  off: Object.freeze({ index: 0, label: 'Off' }),
  luma: Object.freeze({ index: 1, label: 'Luma silhouette' }),
  motion: Object.freeze({ index: 2, label: 'Motion silhouette' }),
  invert: Object.freeze({ index: 3, label: 'Inverted silhouette' }),
});
/** How long a burst of tuning static lasts (s), and the brightest its snow gets. */
export const STATIC_S = 0.22;
export const STATIC_LUMA_MAX = 0.52;
/** Blend mode's layer blend modes (u_blend_mode 1..8), as a video editor
 *  composites a layer over the one below: the scene (drawn into a backing
 *  texture first) is the base, the styled clip the layer. */
export const CLIP_BLENDS = Object.freeze({
  screen: Object.freeze({ index: 1, label: 'Screen' }),
  add: Object.freeze({ index: 2, label: 'Add (Linear Dodge)' }),
  overlay: Object.freeze({ index: 3, label: 'Overlay' }),
  multiply: Object.freeze({ index: 4, label: 'Multiply' }),
  difference: Object.freeze({ index: 5, label: 'Difference' }),
  lighten: Object.freeze({ index: 6, label: 'Lighten' }),
  darken: Object.freeze({ index: 7, label: 'Darken' }),
  normal: Object.freeze({ index: 8, label: 'Normal (Opacity)' }),
});
/** The order the panel lists them in. */
export const CLIP_BLEND_ORDER = Object.freeze(['screen', 'add', 'overlay', 'multiply', 'difference', 'lighten', 'darken', 'normal']);
/** u_blend_mode of the plain copy of the scene (the fallback). */
const SCENE_COPY_MODE = 8;
/** Framing (u_fit_mode 0..2): Fill the window, Mirror fill (the whole clip
 *  centered, the outer area mirrored) or Fit the whole clip. */
export const CLIP_FITS = Object.freeze({
  fill: Object.freeze({ index: 0, label: 'Fill window' }),
  mirror: Object.freeze({ index: 1, label: 'Mirror fill' }),
  fit: Object.freeze({ index: 2, label: 'Fit whole clip' }),
});
/** The order the panel lists them in. */
export const CLIP_STYLE_ORDER = Object.freeze(['neon_edge', 'vivid', 'thermal', 'diff_glow', 'poster_crt', 'kaleido', 'frame_diff']);

/** Brightness changes up to this pass untouched. */
export const LUMA_SHIMMER = 0.08;
/** Changes beyond this are damped fully. */
export const LUMA_JUMP = 0.12;
/** How long the Motion Glow is held back after a cut (s). */
export const CUT_SUPPRESS_S = 0.35;

/**
 * The soft luma ceiling: step(sample, dt) with the clip's mean brightness
 * (0..1, NaN for none) gives the gain to draw with (0.45..1).
 */
export function createLumaCeiling() {
  let smooth = Number.NaN;
  let gain = 1;
  return {
    get gain() { return gain; },
    reset() { smooth = Number.NaN; gain = 1; },
    step(sample, dt = 1 / 30) {
      const step = Math.max(0, Math.min(0.5, Number(dt) || 0));
      let target = 1;
      if (Number.isFinite(sample)) {
        if (!Number.isFinite(smooth)) smooth = sample;
        const delta = sample - smooth;
        const size = Math.abs(delta);
        if (delta > LUMA_SHIMMER && sample > 0) {
          // Brighter by more than a shimmer: drawn as if it had risen by a
          // shimmer only, fully so past LUMA_JUMP.
          const share = Math.min(1, (size - LUMA_SHIMMER) / (LUMA_JUMP - LUMA_SHIMMER));
          const capped = Math.min(1, (smooth + LUMA_SHIMMER) / sample);
          target = Math.max(0.45, 1 - share * (1 - capped));
        }
        // The reference follows the picture over about a quarter second.
        smooth += delta * (1 - Math.exp(-step / 0.25));
      }
      // Down at once (a flash is damped on its first frame), back up slowly.
      if (target < gain) gain = target;
      else gain += (target - gain) * (1 - Math.exp(-step / 0.4));
      return gain;
    },
  };
}

const VERTEX = `precision highp float;
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const CLIP_FRAGMENT = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_tex;
uniform sampler2D u_prev;
uniform sampler2D u_scene;
uniform vec2 u_resolution;
uniform vec2 u_video_res;
uniform float u_time;
uniform float u_style;
uniform float u_zoom;
uniform vec2 u_pan;
uniform vec4 u_audio;
uniform vec4 u_beat;
uniform float u_trip;
uniform float u_luma_gain;
uniform float u_cut_suppress;
uniform float u_blend_mode;
uniform float u_blend_alpha;
uniform float u_fit_mode;
uniform float u_mask_mode;
uniform float u_static;

const float TAU = 6.28318530718;

// Where the screen point uv lands on the clip when the whole clip is kept
// undistorted and centered (the "contain" scale), before any wrapping.
vec2 containP(vec2 uv) {
  float screen = max(u_resolution.x, 1.0) / max(u_resolution.y, 1.0);
  float video = max(u_video_res.x, 1.0) / max(u_video_res.y, 1.0);
  vec2 scale = vec2(1.0);
  if (screen > video) scale.x = screen / video; else scale.y = video / screen;
  return 0.5 + (uv - 0.5) * scale;
}
// 1 on the clip; outside it: 0.55 (Mirror fill) or 0 (Fit whole clip).
float fitEdge(vec2 uv) {
  if (u_fit_mode < 0.5) return 1.0;
  vec2 p = containP(uv);
  vec2 out2 = max(-p, p - 1.0);
  float outside = max(out2.x, out2.y);
  if (u_fit_mode < 1.5) return 1.0 - 0.45 * smoothstep(0.0, 0.03, outside);
  return 1.0 - smoothstep(0.0, 0.03, outside);
}

vec2 coverUV(vec2 uv) {
  float screen = max(u_resolution.x, 1.0) / max(u_resolution.y, 1.0);
  float video = max(u_video_res.x, 1.0) / max(u_video_res.y, 1.0);
  vec2 scale = vec2(1.0);
  if (screen > video) scale.y = video / screen; else scale.x = screen / video;
  vec2 shown = scale / max(u_zoom, 1.0);
  vec2 room = 0.5 - 0.5 * shown;
  vec2 p = 0.5 + (uv - 0.5) * shown + u_pan * room;
  return 1.0 - abs(1.0 - mod(p, 2.0));
}
// Video texels are premultiplied so linear filtering cannot pull hidden RGB
// into visible edges. Fill uncovered neighbors with the center color.
vec3 frame(sampler2D s, vec2 c, vec3 fallback) {
  vec4 sample4 = texture2D(s, vec2(c.x, 1.0 - c.y));
  return sample4.rgb + fallback * (1.0 - sample4.a);
}
float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}
float frameMotion(vec2 c, vec3 cur, float coverage) {
  vec4 prev = texture2D(u_prev, vec2(c.x, 1.0 - c.y));
  float colorMotion = luma(abs(cur * prev.a - prev.rgb));
  return max(colorMotion, coverage - prev.a) * (1.0 - u_cut_suppress);
}
vec3 palette(float t) {
  return 0.5 + 0.5 * cos(TAU * (t + vec3(0.0, 0.33, 0.67)));
}
vec3 saturate3(vec3 c, float amount) {
  return mix(vec3(luma(c)), c, amount);
}
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// Analog tuning snow with a few horizontal sync tears: never brighter than
// the cap (0.52), whatever the amount.
vec3 tuningStatic(vec2 px, float t) {
  float row = floor(px.y / 3.0);
  float tear = step(0.93, hash12(vec2(floor(t * 24.0), floor(px.y / 18.0))));
  float shift = tear * (hash12(vec2(row, floor(t * 30.0))) - 0.5) * 60.0;
  float snow = hash12(vec2(floor((px.x + shift) / 2.0), row) + fract(t * 7.13) * 91.7);
  float band = 0.75 + 0.25 * sin(px.y * 0.05 + t * 40.0);
  return vec3(min(0.52, snow * band * (0.46 + 0.06 * tear)));
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  // The scene's backing texture is a framebuffer texture (bottom-up like
  // gl_FragCoord): read unflipped, at the screen point before any mirror.
  vec2 suv = uv;
  float style = floor(u_style + 0.5);
  // Kaleido Mirror (5) only: Frame-Diff Neon (6) is not mirrored.
  if (style > 4.5 && style < 5.5) {
    float aspect = max(u_resolution.x, 1.0) / max(u_resolution.y, 1.0);
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
    float r = length(p);
    float seg = TAU / 6.0;
    float a = abs(p.x) < 0.00001 ? sign(p.y) * TAU * 0.25 : atan(p.y, p.x);
    a += u_time * 0.06 + u_beat.w * 0.2;
    a = mod(a, seg);
    a = abs(a - seg * 0.5);
    p = vec2(cos(a), sin(a)) * r;
    uv = p / vec2(aspect, 1.0) + 0.5;
  }
  vec2 c;
  if (u_fit_mode < 0.5) {
    c = coverUV(uv);
  } else if (u_fit_mode < 1.5) {
    vec2 p = containP(uv);
    c = 1.0 - abs(1.0 - mod(p, 2.0));
  } else {
    c = clamp(containP(uv), 0.0, 1.0);
  }
  float edge = fitEdge(uv);
  vec4 cur4 = texture2D(u_tex, vec2(c.x, 1.0 - c.y));
  float clipAlpha = clamp(cur4.a, 0.0, 1.0);
  vec3 cur = clamp(cur4.rgb / max(clipAlpha, 0.0001), 0.0, 1.0);
  // Style straight colors, then apply coverage to the compositing weight.
  edge *= clipAlpha;
  float l = luma(cur);
  vec3 col = cur;
  if (style < 0.5) {
    col = (cur - 0.5) * 1.22 + 0.5;
    col = saturate3(col, 1.45);
    col *= mix(vec3(1.0), palette(u_trip + l * 0.3), 0.16 + 0.1 * u_audio.x);
  } else if (style < 1.5) {
    vec2 px = 1.5 / max(u_video_res, vec2(1.0));
    float tl = luma(frame(u_tex, c + vec2(-px.x, px.y), cur));
    float tm = luma(frame(u_tex, c + vec2(0.0, px.y), cur));
    float tr = luma(frame(u_tex, c + vec2(px.x, px.y), cur));
    float ml = luma(frame(u_tex, c + vec2(-px.x, 0.0), cur));
    float mr = luma(frame(u_tex, c + vec2(px.x, 0.0), cur));
    float bl = luma(frame(u_tex, c + vec2(-px.x, -px.y), cur));
    float bm = luma(frame(u_tex, c + vec2(0.0, -px.y), cur));
    float br = luma(frame(u_tex, c + vec2(px.x, -px.y), cur));
    float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
    float gy = -tl - 2.0 * tm - tr + bl + 2.0 * bm + br;
    float e = smoothstep(0.08, 0.6, length(vec2(gx, gy)));
    vec3 glow = palette(u_trip + l * 0.5 + u_time * 0.03) * e * (1.6 + 1.2 * u_audio.y + 0.6 * u_beat.x);
    vec3 shadow = cur * 0.16 * palette(u_trip + 0.5);
    col = shadow + glow;
  } else if (style < 2.5) {
    col = palette(l * 0.9 + u_trip + u_audio.x * 0.15);
    col *= 0.15 + 0.85 * smoothstep(0.02, 0.25, l);
  } else if (style < 3.5) {
    float m = frameMotion(c, cur, clipAlpha) * 6.0;
    vec3 glow = palette(u_trip + m * 0.3 + u_time * 0.02) * clamp(m, 0.0, 1.5);
    vec3 shade = vec3(l * 0.2) * palette(u_trip + 0.6);
    col = shade + glow * (1.0 + 0.5 * u_audio.z);
  } else if (style < 4.5) {
    float split = 0.0015 + 0.004 * u_beat.x;
    vec3 rgb = vec3(frame(u_tex, c + vec2(split, 0.0), cur).r, cur.g, frame(u_tex, c - vec2(split, 0.0), cur).b);
    rgb = saturate3(rgb, 1.3);
    rgb = floor(rgb * 5.0 + 0.5) / 5.0;
    rgb *= mix(vec3(1.0), palette(u_trip + 0.2), 0.2);
    float scan = 0.82 + 0.18 * sin(gl_FragCoord.y * 3.14159);
    col = rgb * scan;
  } else if (style < 5.5) {
    col = saturate3((cur - 0.5) * 1.15 + 0.5, 1.4);
    col *= mix(vec3(1.0), palette(u_trip + length(uv - 0.5)), 0.22 + 0.1 * u_audio.x);
  } else {
    // Frame-Diff Neon: only what moves glows; still backgrounds, letterbox
    // bars and title cards go to black.
    float diff = frameMotion(c, cur, clipAlpha) * 3.0;
    float gate = smoothstep(0.05, 0.28, diff);
    vec3 neon = palette(u_trip + l * 0.4 + u_time * 0.025);
    col = neon * gate * (0.85 + 0.45 * u_audio.y + 0.35 * u_audio.z + 0.3 * u_beat.x);
  }
  col = clamp(col * u_luma_gain, 0.0, 1.0);
  if (u_static > 0.001) col = mix(col, tuningStatic(gl_FragCoord.xy, u_time), clamp(u_static, 0.0, 1.0));
  if (u_blend_mode < 0.5) {
    gl_FragColor = vec4(col * edge, 1.0);
  } else {
    vec3 base = texture2D(u_scene, suv).rgb;
    vec3 layer = col;
    // Outside a fitted clip (edge 0) only the scene shows.
    float a = clamp(u_blend_alpha, 0.0, 1.0) * edge;
    float m = floor(u_blend_mode + 0.5);
    vec3 blended = layer;
    if (m < 1.5) blended = 1.0 - (1.0 - base) * (1.0 - layer);
    else if (m < 2.5) blended = min(base + layer, vec3(1.0));
    else if (m < 3.5) blended = mix(2.0 * base * layer, 1.0 - 2.0 * (1.0 - base) * (1.0 - layer), step(0.5, base));
    else if (m < 4.5) blended = base * layer;
    else if (m < 5.5) blended = abs(base - layer);
    else if (m < 6.5) blended = max(base, layer);
    else if (m < 7.5) blended = min(base, layer);
    if (u_mask_mode > 0.5) {
      // Video as Silhouette Mask: the scene shows only inside the clip's
      // lit (1), moving (2) or dark (3) shapes, with a soft glowing rim.
      float lumaMask = smoothstep(0.18, 0.72, luma(cur));
      float mask = lumaMask;
      if (u_mask_mode > 1.5 && u_mask_mode < 2.5) {
        mask = smoothstep(0.05, 0.30, frameMotion(c, cur, clipAlpha) * 4.5);
      } else if (u_mask_mode > 2.5) {
        mask = 1.0 - lumaMask;
      }
      vec3 rim = mask * (1.0 - mask) * 4.0 * palette(u_trip + 0.15 + u_time * 0.02) * 0.6;
      blended = base * mask + rim;
    }
    gl_FragColor = vec4(clamp(mix(base, blended, a), 0.0, 1.0), 1.0);
  }
}
`;

const UNIFORMS = Object.freeze([
  'u_tex', 'u_prev', 'u_scene', 'u_resolution', 'u_video_res', 'u_time', 'u_style', 'u_zoom', 'u_pan', 'u_audio', 'u_beat', 'u_trip',
  'u_luma_gain', 'u_cut_suppress', 'u_blend_mode', 'u_blend_alpha', 'u_fit_mode', 'u_mask_mode', 'u_static',
]);

/**
 * @param {{ gl: WebGLRenderingContext | WebGL2RenderingContext, mode?: string }} options
 * Throws when the program cannot be made (the controller then leaves clips off).
 */
export function createClipRenderer({ gl, mode = 'webgl' } = {}) {
  if (!gl) throw new Error('No graphics context for clips.');
  let program = null;
  let buffer = null;
  let curTex = null;
  let prevTex = null;
  let locations = new Map();
  let position = 0;
  let uploadedVersion = -1;
  let uploadedVideo = null;
  let hasFrame = false;
  let videoWidth = 1;
  let videoHeight = 1;
  let cutLeft = 0;
  let staticLeft = 0; // the tuning static still to show (s)
  let staticScale = 1;
  let gone = false;
  // Blend's scene backing: made the first time Blend draws, given back when
  // Blend is left (no memory held in the other modes).
  let sceneFb = null;
  let sceneTex = null;
  let sceneW = 0;
  let sceneH = 0;
  let sceneFresh = false; // a scene was drawn into it for this frame
  const ceiling = createLumaCeiling();
  const stats = { uploads: 0, draws: 0, failedUploads: 0, sceneCopies: 0, staticBursts: 0 };
  const unit2 = () => gl.TEXTURE2 ?? (gl.TEXTURE0 + 2);

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Clip shader failed: ${log}`);
    }
    return shader;
  }
  function texture() {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return made;
  }
  function build() {
    const vertex = compile(gl.VERTEX_SHADER, VERTEX);
    let fragment;
    try {
      fragment = compile(gl.FRAGMENT_SHADER, CLIP_FRAGMENT);
    } catch (error) {
      gl.deleteShader(vertex);
      throw error;
    }
    program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      program = null;
      throw new Error(`Clip program failed: ${log}`);
    }
    locations = new Map(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]));
    position = Math.max(0, gl.getAttribLocation(program, 'a_pos'));
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    curTex = texture();
    prevTex = texture();
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  build();

  const finite = (value, fallback = 0) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  };
  const at = (name) => locations.get(name) ?? null;
  const set1f = (name, value) => { const where = at(name); if (where !== null) gl.uniform1f(where, value); };
  const set2f = (name, a, b) => { const where = at(name); if (where !== null) gl.uniform2f(where, a, b); };
  const set4f = (name, a, b, c, d) => { const where = at(name); if (where !== null) gl.uniform4f(where, a, b, c, d); };

  /** The video's frame now, uploaded when `version` differs from the last
   *  upload (prev and cur swapped first). False when no frame could be read
   *  (the last one drawn stays). */
  function upload(video, version) {
    if (gone || !program || !video) return false;
    if (video === uploadedVideo && version === uploadedVersion) return hasFrame;
    if ((video.readyState ?? 4) < 2) return hasFrame && video === uploadedVideo;
    const swap = prevTex;
    prevTex = curTex;
    curTex = swap;
    gl.activeTexture(gl.TEXTURE0);
    // DOM uploads are top-down. The shader owns the single vertical flip.
    const flipped = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    const premultiplied = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
    try {
      gl.bindTexture(gl.TEXTURE_2D, curTex);
      if (flipped) gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      if (!premultiplied) gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    } catch (_) {
      // Swapped back: the last good frame stays current.
      curTex = prevTex;
      prevTex = swap;
      stats.failedUploads += 1;
      return hasFrame && video === uploadedVideo;
    } finally {
      if (!premultiplied) gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      if (flipped) gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    }
    if (video !== uploadedVideo) {
      // A cut: the Motion Glow waits for a frame of the new clip to compare.
      cutLeft = CUT_SUPPRESS_S;
      ceiling.reset();
    }
    uploadedVideo = video;
    uploadedVersion = version;
    videoWidth = Number(video.videoWidth) || videoWidth;
    videoHeight = Number(video.videoHeight) || videoHeight;
    hasFrame = true;
    stats.uploads += 1;
    return true;
  }

  /** Blend's scene backing (a texture and its framebuffer, `width` x
   *  `height`), made or resized as needed: the framebuffer the scene is to
   *  be drawn into this frame, or null (it cannot be made: the scene is then
   *  drawn straight to its target, without the clip). */
  function beginBlendScene(width, height) {
    if (gone || !program) return null;
    const w = Math.max(1, width | 0);
    const h = Math.max(1, height | 0);
    sceneFresh = false;
    if (!sceneFb || !sceneTex || w !== sceneW || h !== sceneH) {
      let ok = false;
      try {
        gl.activeTexture(gl.TEXTURE0);
        if (!sceneTex) {
          sceneTex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, sceneTex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        } else gl.bindTexture(gl.TEXTURE_2D, sceneTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        if (!sceneFb) sceneFb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0);
        ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      } catch (_) {
        ok = false;
      } finally {
        try {
          gl.bindTexture(gl.TEXTURE_2D, null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        } catch (_) {}
      }
      if (!ok) {
        releaseBlendScene();
        return null;
      }
      sceneW = w;
      sceneH = h;
    }
    sceneFresh = true;
    return sceneFb;
  }
  /** The scene backing given back (Blend left, the renderer destroyed). */
  function releaseBlendScene() {
    if (!gone) {
      try {
        if (sceneFb) gl.deleteFramebuffer(sceneFb);
        if (sceneTex) gl.deleteTexture(sceneTex);
      } catch (_) {}
    }
    sceneFb = null;
    sceneTex = null;
    sceneW = sceneH = 0;
    sceneFresh = false;
  }

  /** Unit 2 let go of the backing, so the next scene drawn into it never
   *  samples its own target; unit 0 active again. */
  function settle(blending) {
    if (blending) {
      try {
        gl.activeTexture(unit2());
        gl.bindTexture(gl.TEXTURE_2D, null);
      } catch (_) {}
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.BLEND);
  }
  /** The uniforms and state every draw shares; the quad drawn. */
  function drawQuad(target, width, height, blendIndex, alpha) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target || null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.disable(gl.BLEND);
    const scene = at('u_scene');
    if (blendIndex > 0) {
      gl.activeTexture(unit2());
      gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    }
    // Without a scene the sampler reads the clip's own texture (never one
    // that may be the target's attachment).
    if (scene !== null) gl.uniform1i(scene, blendIndex > 0 ? 2 : 0);
    set1f('u_blend_mode', blendIndex);
    set1f('u_blend_alpha', alpha);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  /** Blend's fallback: the scene backing copied to `target` as it is, so a
   *  frame is never left empty. False when there is no scene to copy. */
  function copyScene(target, width, height) {
    if (gone || !program || !sceneTex || !sceneFresh) return false;
    sceneFresh = false;
    const w = Math.max(1, width | 0);
    const h = Math.max(1, height | 0);
    try {
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, curTex);
      const tex = at('u_tex');
      if (tex !== null) gl.uniform1i(tex, 0);
      const prev = at('u_prev');
      if (prev !== null) gl.uniform1i(prev, 0);
      // A plain, known state: nothing left from an earlier draw (or a clip
      // with no size yet) can turn the copy into NaN.
      set2f('u_resolution', w, h);
      set2f('u_video_res', 1, 1);
      set1f('u_fit_mode', 0);
      set1f('u_style', 0);
      set1f('u_mask_mode', 0);
      set1f('u_static', 0);
      drawQuad(target, w, h, SCENE_COPY_MODE, 0);
    } catch (_) {
      return false;
    } finally {
      settle(true);
    }
    stats.sceneCopies += 1;
    return true;
  }

  /**
   * One frame into `target` (a framebuffer, or null for the screen).
   * `look`: { width, height, time, dt, style (0..6), zoom, pan: [x, y],
   * audio, beat, trip, luma (the clip's brightness, NaN for none), blend,
   * mask (0..3, Blend only) }.
   * `blend` ({ mode, amount 0..1 }, or none for the opaque clip) composites
   * the clip over the scene drawn into the backing this frame
   * (beginBlendScene); without one, nothing is drawn (false).
   */
  function draw(target, look) {
    if (gone || !program) return false;
    const blend = look.blend && CLIP_BLENDS[look.blend.mode] ? look.blend : null;
    if (blend && !(sceneTex && sceneFresh)) return false;
    if (!hasFrame) return blend ? copyScene(target, look.width, look.height) : false;
    const dt = Math.max(0, finite(look.dt, 0));
    cutLeft = Math.max(0, cutLeft - dt);
    const staticNow = staticAmount();
    staticLeft = Math.max(0, staticLeft - dt);
    const gain = ceiling.step(look.luma, dt);
    const width = Math.max(1, look.width | 0);
    const height = Math.max(1, look.height | 0);
    try {
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, prevTex);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, curTex);
      const tex = at('u_tex');
      if (tex !== null) gl.uniform1i(tex, 0);
      const prev = at('u_prev');
      if (prev !== null) gl.uniform1i(prev, 1);
      set2f('u_resolution', width, height);
      set2f('u_video_res', videoWidth, videoHeight);
      set1f('u_time', finite(look.time, 0));
      set1f('u_style', finite(look.style, 0));
      set1f('u_fit_mode', finite(look.fit ?? 0, 0));
      set1f('u_zoom', Math.max(1, finite(look.zoom, 1)));
      const pan = look.pan || [0, 0];
      set2f('u_pan', finite(pan[0], 0), finite(pan[1], 0));
      const audio = look.audio || {};
      set4f('u_audio', finite(audio.bass, 0), finite(audio.mid, 0), finite(audio.high, 0), finite(audio.level, 0));
      const beat = look.beat || {};
      set4f('u_beat', finite(beat.kick, 0), finite(beat.snare, 0), finite(beat.hat, 0), finite(beat.clock, 0));
      set1f('u_trip', finite(look.trip, 0));
      set1f('u_luma_gain', gain);
      set1f('u_cut_suppress', CUT_SUPPRESS_S > 0 ? cutLeft / CUT_SUPPRESS_S : 0);
      set1f('u_mask_mode', blend ? Math.min(3, Math.max(0, Math.round(finite(look.mask, 0)))) : 0);
      set1f('u_static', staticNow);
      // Blend: the shader composites the clip (layer) over the scene backing
      // (base) itself, opaque, so no fixed-function blending is used.
      if (blend) sceneFresh = false;
      drawQuad(target, width, height, blend ? CLIP_BLENDS[blend.mode].index : 0,
        blend ? Math.min(1, Math.max(0, finite(blend.amount, 0))) : 1);
    } catch (error) {
      // Blend that could not be drawn: the scene as it is, never an empty frame.
      if (!blend) throw error;
      sceneFresh = true;
      if (!copyScene(target, width, height)) throw error;
      return true;
    } finally {
      // Never leaks to the FX chain or the scenes.
      settle(Boolean(blend));
    }
    stats.draws += 1;
    return true;
  }

  /** The static to draw now (0..1): eased out over STATIC_S, scaled. */
  function staticAmount() {
    if (!(staticLeft > 0)) return 0;
    const left = Math.min(1, staticLeft / STATIC_S);
    return Math.min(1, Math.max(0, left * left * staticScale));
  }

  function forget() {
    program = null;
    buffer = null;
    curTex = null;
    prevTex = null;
    locations = new Map();
    hasFrame = false;
    uploadedVideo = null;
    uploadedVersion = -1;
    cutLeft = 0;
    staticLeft = 0;
    staticScale = 1;
    ceiling.reset();
  }

  return {
    mode,
    stats,
    upload,
    draw,
    beginBlendScene,
    releaseBlendScene,
    copyScene,
    get hasFrame() { return hasFrame; },
    get hasBlendScene() { return Boolean(sceneFb); },
    get lumaGain() { return ceiling.gain; },
    /** The next frame is a new clip's (the Motion Glow waits; any earlier static clears). */
    noteCut() { cutLeft = CUT_SUPPRESS_S; staticLeft = 0; staticScale = 1; uploadedVideo = null; },
    /** Drops any tuning static burst in flight (suspend, reduced motion, Scenes). */
    clearStatic() { staticLeft = 0; staticScale = 1; },
    /** A burst of tuning static over the next STATIC_S of drawn time,
     *  `scale` 0..1 (the Conductor damps it when the flash budget is tight). */
    staticBurst(scale = 1) {
      const amount = Math.min(1, Math.max(0, Number(scale)));
      if (!(amount > 0)) return false;
      staticLeft = STATIC_S;
      staticScale = amount;
      stats.staticBursts += 1;
      return true;
    },
    /** The static the next frame draws (0..1). */
    get staticLevel() { return staticAmount(); },
    /** The context went: its objects with it (nothing to delete). */
    contextLost() { gone = true; releaseBlendScene(); forget(); },
    destroy() {
      releaseBlendScene();
      if (!gone) {
        try {
          if (curTex) gl.deleteTexture(curTex);
          if (prevTex) gl.deleteTexture(prevTex);
          if (buffer) gl.deleteBuffer(buffer);
          if (program) gl.deleteProgram(program);
        } catch (_) {}
      }
      gone = true;
      forget();
    },
  };
}
