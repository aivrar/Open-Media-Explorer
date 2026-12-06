/**
 * Our own overlay patterns (written for this app; not from Psychedelia or
 * anywhere else). Each draws onto the overlay canvas the same way
 * Psychedelia's overlays do (overlay-layer.js calls them after Psychedelia's,
 * on the same canvas), with two settings the shuffle varies (Strobe has its
 * own: size, style, sync and color):
 *
 *   size   how much of the picture it takes (or how dense it is), 0..1-ish
 *   speed  how fast it moves (1 = as designed)
 *
 * Rules every one keeps (the overlays' rules, overlay-catalog.js):
 *   - Real time, not frames: every motion is `time` (seconds) times a rate,
 *     or eased with exp(-dt / tau); the same at 15, 30 or 60 fps. A rate
 *     set by `speed` goes through overlay-phase.js advancePhase (exactly
 *     time x speed while the speed holds; no jump when it creeps).
 *   - Cheap: no shadow blur (a canvas shadow is drawn again per shape);
 *     shapes batched into as few paths as the look needs; counts scaled by
 *     the quality (`env.detail`: 1 High, 0.75 Medium, 0.5 Low).
 *   - The music only through the shared reactor values (`env.sources`: the
 *     flash limiter's output) and the flash gate (`env.trigger`: a hit only
 *     when the limiter's one rolling second has room), and only as motion
 *     (size, spread, swing); light never pulses with it except through the
 *     gate (Triangle Grid's cells).
 *   - Nothing full-screen flashes: no fill covers more than a small share of
 *     the picture at once (Strobe's pulse is soft-edged, coloured, capped in
 *     strength and rises over several frames, through the gate).
 *
 * Each: { params: { size, speed } ({ min, max, default }), create(), draw(ctx,
 * state, env) }. env: { w, h (the sheet), ph (the picture's height), time, dt,
 * values, sources, trigger(type), detail, hue, drive, trip } (trip: null, or
 * overlay-trip.js patternTrip's turn, breath and ornament cross-fade).
 */

import { advancePhase } from './overlay-phase.js';

const TAU = Math.PI * 2;
/** The overlay trip's turn and breath (overlay-trip.js patternTrip, in
 *  env.trip) on a pattern, about (cx, cy). Its hue is in env.hue already
 *  (overlay-layer.js). Nothing without a trip or while it is at rest; a
 *  turn and a scale of a few per cent move light, they add none. */
export function tripFrame(ctx, env, cx, cy) {
  const trip = env.trip;
  if (!trip) return;
  const turn = trip.spin + trip.twist;
  if (turn === 0 && trip.bloom === 1) return;
  ctx.translate(cx, cy);
  if (turn !== 0) ctx.rotate(turn);
  if (trip.bloom !== 1) ctx.scale(trip.bloom, trip.bloom);
  ctx.translate(-cx, -cy);
}
const clamp = (value, lo, hi) => (value < lo ? lo : (value > hi ? hi : value));
/** How fast an overlay's size follows the thump (s): crisp, on the beat. */
export const THUMP_EASE_S = 0.16;
/** The thump an overlay's size breathes with (0..1): the limiter's motion-only
 *  thump (flash-limiter.js), else `fallback` (the bass or the kick) where
 *  none is given. Size only: never light. */
export function thumpOf(sources, fallback = 'bass') {
  const value = Number.isFinite(sources?.thump) ? sources.thump : sources?.[fallback];
  return Number.isFinite(value) ? clamp(value, 0, 1) : 0;
}
/** Eased towards `target` with time constant `tau` (s) over `dt` (s). */
const ease = (value, target, dt, tau) => value + (target - value) * (1 - Math.exp(-Math.max(0, dt) / tau));
const hsl = (hue, light, alpha) => `hsla(${(((hue % 360) + 360) % 360).toFixed(1)},90%,${light}%,${alpha.toFixed(3)})`;
/** A line's width unit on the sheet: 1 pixel per 720 lines of the picture
 *  (at least 1 at the picture's own size), as a share of the sheet, which may
 *  be drawn smaller than the picture (overlay-catalog.js OVERLAY_TOP_MAX_PIXELS).
 *  Lines look the same on the picture whatever the sheet's size; on a
 *  smaller sheet they are thinner in its pixels, and much cheaper to draw. */
const lineScale = (env) => env.h / Math.min(720, env.ph || env.h);

const SIZE = Object.freeze({ min: 0.2, max: 1.2, default: 0.75 });
const SPEED = Object.freeze({ min: 0, max: 2, default: 1 });
const PARAMS = Object.freeze({ size: SIZE, speed: SPEED });

/** Petal Mandala: rings of petals turning in opposite directions; the petals
 *  open a little with the bass. */
const petals = {
  params: PARAMS,
  create: () => ({ open: 0 }),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    st.open = ease(st.open, thumpOf(env.sources), env.dt, THUMP_EASE_S);
    const cx = w / 2;
    const cy = h / 2;
    const R = Math.min(w, h) * 0.46 * values.size;
    const rings = env.detail < 0.6 ? 2 : 3;
    const t = advancePhase(st, 't', time, env.dt, values.speed);
    tripFrame(ctx, env, cx, cy);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    for (let ring = 0; ring < rings; ring += 1) {
      const count = 6 + ring * 4;
      const inner = R * (0.12 + ring * 0.24);
      const outer = R * (0.38 + ring * 0.3) * (1 + 0.08 * st.open);
      const turn = (ring % 2 ? -1 : 1) * t * (0.12 + ring * 0.05);
      const bulge = (outer - inner) * (0.32 + 0.1 * Math.sin(t * 0.6 + ring));
      ctx.beginPath();
      for (let k = 0; k < count; k += 1) {
        const a = turn + (k / count) * TAU;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const x0 = cx + ca * inner;
        const y0 = cy + sa * inner;
        const x1 = cx + ca * outer;
        const y1 = cy + sa * outer;
        const mx = (x0 + x1) / 2;
        const my = (y0 + y1) / 2;
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(mx - sa * bulge, my + ca * bulge, x1, y1);
        ctx.quadraticCurveTo(mx + sa * bulge, my - ca * bulge, x0, y0);
      }
      const hue = env.hue + time * 12 + ring * 50;
      // A faint fill for body (a wide soft stroke around them cost 2 ms a
      // frame on Medium: a wide line is outlined on the processor).
      ctx.fillStyle = hsl(hue, 55, 0.06);
      ctx.fill();
      ctx.lineWidth = Math.min(1, lineScale(env) * 1.6);
      ctx.strokeStyle = hsl(hue, 65, 0.7);
      ctx.stroke();
    }
  },
};

/** Ribbons: bands of three lines flowing across, their swing following the
 *  mids. */
const ribbons = {
  params: PARAMS,
  create: () => ({ swing: 0.3 }),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    st.swing = ease(st.swing, 0.25 + 0.75 * clamp(env.sources.mid || 0, 0, 1), env.dt, 0.6);
    const count = env.detail < 0.8 ? 3 : 4;
    const steps = Math.max(24, Math.round(64 * env.detail));
    const t = advancePhase(st, 't', time, env.dt, values.speed);
    const amp = h * 0.16 * values.size * st.swing;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let r = 0; r < count; r += 1) {
      const base = h * (0.2 + (0.6 * r) / Math.max(1, count - 1));
      const k1 = 1.5 + r * 0.7;
      const k2 = 3.1 + r * 0.4;
      const hue = env.hue + r * 70 + time * 8;
      for (let strand = 0; strand < 3; strand += 1) {
        const offset = (strand - 1) * h * 0.012 * (1 + values.size);
        ctx.beginPath();
        for (let i = 0; i <= steps; i += 1) {
          const u = i / steps;
          const y = base + offset
            + amp * Math.sin(u * k1 * TAU + t * (0.7 + r * 0.15) + r)
            + amp * 0.45 * Math.sin(u * k2 * TAU - t * 1.1 + strand * 0.4);
          if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(u * w, y);
        }
        ctx.lineWidth = lineScale(env) * (strand === 1 ? 2 : 1);
        ctx.strokeStyle = hsl(hue + strand * 12, 62, strand === 1 ? 0.6 : 0.3);
        ctx.stroke();
      }
    }
  },
};

/** Dot Spiral: dots at the golden angle, turning; the kick pushes the spiral
 *  out a little (motion only). */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const dotSpiral = {
  params: PARAMS,
  create: () => ({ push: 0 }),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    st.push = ease(st.push, thumpOf(env.sources, 'kick'), env.dt, THUMP_EASE_S);
    const n = Math.max(40, Math.round(160 * env.detail));
    const R = Math.min(w, h) * 0.48 * values.size * (1 + 0.06 * st.push);
    const spin = advancePhase(st, 't', time, env.dt, values.speed) * 0.25;
    const bands = 4;
    tripFrame(ctx, env, w / 2, h / 2);
    ctx.globalCompositeOperation = 'lighter';
    for (let band = 0; band < bands; band += 1) {
      ctx.beginPath();
      for (let i = band; i < n; i += bands) {
        const f = Math.sqrt((i + 0.5) / n);
        const a = i * GOLDEN + spin;
        const x = w / 2 + Math.cos(a) * R * f;
        const y = h / 2 + Math.sin(a) * R * f;
        const r = lineScale(env) * (1 + 3 * f);
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, TAU);
      }
      ctx.fillStyle = hsl(env.hue + band * 30 + time * 15, 65, 0.65);
      ctx.fill();
    }
  },
};

/** Contour Lines' strength (it was 0.42 as thin lines alone): with their
 *  halo (overlay-catalog.js OVERLAY_HALO_IDS) they read as glowing lines. */
export const CONTOUR_ALPHA = 0.6;
/** Contour Lines: rows of slow wavy lines, like a map's height lines. */
const contours = {
  params: PARAMS,
  create: () => ({}),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    const rows = Math.max(6, Math.round((8 + 12 * values.size) * env.detail));
    const steps = Math.max(24, Math.round(56 * env.detail));
    const t = advancePhase(st, 't', time, env.dt, values.speed) * 0.35;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = Math.min(1, lineScale(env) * 1.2); // up to a pixel: drawn directly
    for (let group = 0; group < 2; group += 1) {
      ctx.beginPath();
      for (let j = group; j < rows; j += 2) {
        const base = ((j + 0.5) / rows) * h;
        for (let i = 0; i <= steps; i += 1) {
          const u = i / steps;
          const y = base
            + h * 0.035 * Math.sin(u * 5.3 + t + j * 0.45)
            + h * 0.02 * Math.sin(u * 11.7 - t * 1.3 + j * 0.9)
            + h * 0.012 * Math.sin(u * 2.1 + t * 0.6 + Math.sin(j * 1.7 + t));
          if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(u * w, y);
        }
      }
      ctx.strokeStyle = hsl(env.hue + group * 40 + time * 6, 60, CONTOUR_ALPHA);
      ctx.stroke();
    }
  },
};

/** Starburst: slow rays from the centre, fading outwards; their reach
 *  breathes with the bass. One fill for all the rays. */
const starburst = {
  params: PARAMS,
  create: () => ({ reach: 0 }),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    st.reach = ease(st.reach, thumpOf(env.sources), env.dt, THUMP_EASE_S);
    const rays = env.detail < 0.6 ? 16 : 24;
    const R = Math.hypot(w, h) * 0.5 * (0.45 + 0.55 * values.size) * (0.9 + 0.1 * st.reach);
    const phase = advancePhase(st, 't', time, env.dt, values.speed);
    const turn = phase * 0.05;
    const cx = w / 2;
    const cy = h / 2;
    tripFrame(ctx, env, cx, cy);
    const hue = env.hue + time * 5;
    const fill = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    fill.addColorStop(0, hsl(hue, 75, 0.32));
    fill.addColorStop(0.35, hsl(hue + 30, 60, 0.14));
    fill.addColorStop(1, hsl(hue + 60, 50, 0));
    ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath();
    for (let k = 0; k < rays; k += 1) {
      const a = turn + (k / rays) * TAU;
      const reach = R * (0.55 + 0.45 * (0.5 + 0.5 * Math.sin(phase * 0.4 + k * 2.3)));
      const half = (TAU / rays) * 0.18;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a - half) * reach, cy + Math.sin(a - half) * reach);
      ctx.lineTo(cx + Math.cos(a + half) * reach, cy + Math.sin(a + half) * reach);
      ctx.closePath();
    }
    ctx.fillStyle = fill;
    ctx.fill();
  },
};

/** Triangle Grid: a faint grid of triangles; on a beat the flash gate lets
 *  through, a short walk of cells lights and fades (time-based); without
 *  sound one dim cell wanders. */
const TRI_LIFE_S = 1.2;
const triGrid = {
  params: PARAMS,
  create: () => ({
    lit: [], count: -1, walk: 0, walkAt: 0, seed: 1,
  }),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    const side = Math.max(24, Math.min(w, h) * (0.06 + 0.1 * (1.2 - values.size)) / Math.max(0.5, env.detail));
    const rowH = side * Math.sqrt(3) / 2;
    const cols = Math.ceil(w / (side / 2)) + 2;
    const rows = Math.ceil(h / rowH) + 1;
    const random = () => { st.seed = (st.seed * 16807) % 2147483647; return st.seed / 2147483647; };
    const tr = env.trigger('beat');
    if (tr && tr.count !== st.count) {
      if (st.count >= 0) {
        let col = Math.floor(random() * cols);
        let row = Math.floor(random() * rows);
        for (let k = 0; k < 9; k += 1) {
          st.lit.push({ col, row, at: time });
          col = clamp(col + Math.floor(random() * 3) - 1, 0, cols - 1);
          row = clamp(row + Math.floor(random() * 3) - 1, 0, rows - 1);
        }
      }
      st.count = tr.count;
    }
    // Without the music, one dim cell wanders (twice a second at speed 1).
    // Stepped on real time (the same steps at any frame rate); after a gap
    // (hidden, paused) it starts again from now instead of catching up.
    const period = 0.5 / Math.max(0.1, values.speed);
    if (time < st.walkAt || time - st.walkAt > period * 8) st.walkAt = time;
    while (time - st.walkAt >= period) {
      st.walkAt += period;
      st.walk = (st.walk + 1 + Math.floor(random() * 3)) % (cols * rows);
    }
    st.lit = st.lit.filter((cell) => time - cell.at < TRI_LIFE_S && time >= cell.at);
    const corner = (col, row) => {
      const x = (col * side) / 2 - side / 2;
      const y = row * rowH;
      const up = (col + row) % 2 === 0;
      return up
        ? [x, y + rowH, x + side / 2, y, x + side, y + rowH]
        : [x, y, x + side, y, x + side / 2, y + rowH];
    };
    const tri = (col, row) => {
      const p = corner(col, row);
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(p[2], p[3]);
      ctx.lineTo(p[4], p[5]);
      ctx.closePath();
    };
    const hue = env.hue + time * 10;
    ctx.globalCompositeOperation = 'lighter';
    // The grid: two families of parallel lines and the rows, one stroke.
    ctx.beginPath();
    for (let row = 0; row <= rows; row += 1) { ctx.moveTo(0, row * rowH); ctx.lineTo(w, row * rowH); }
    const slope = rowH / (side / 2);
    for (let k = -rows; k <= cols; k += 1) {
      const x = k * side;
      ctx.moveTo(x, 0); ctx.lineTo(x + (rows * rowH) / slope, rows * rowH);
      ctx.moveTo(x + side, 0); ctx.lineTo(x + side - (rows * rowH) / slope, rows * rowH);
    }
    ctx.lineWidth = lineScale(env);
    ctx.strokeStyle = hsl(hue, 60, 0.13);
    ctx.stroke();
    ctx.beginPath();
    tri(st.walk % cols, Math.floor(st.walk / cols));
    ctx.fillStyle = hsl(hue + 40, 60, 0.12);
    ctx.fill();
    // Lit cells in three steps of brightness (three fills, not one per cell).
    for (let level = 0; level < 3; level += 1) {
      ctx.beginPath();
      let any = false;
      for (const cell of st.lit) {
        const k = 1 - (time - cell.at) / TRI_LIFE_S;
        if (Math.min(2, Math.floor(k * 3)) !== level) continue;
        tri(cell.col, cell.row);
        any = true;
      }
      if (!any) continue;
      ctx.fillStyle = hsl(hue + 60, 60, 0.12 + level * 0.12);
      ctx.fill();
    }
  },
};

/** Harmonograph: one long curve of two slowly drifting pendulums. */
const harmonograph = {
  params: PARAMS,
  create: () => ({}),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    // A long self-crossing stroke is the cost: fewer points on lower
    // qualities, and kept to a pixel wide (a wider line is outlined on the
    // processor first: 5 to 7 ms a frame on High with a soft halo).
    const points = Math.max(120, Math.round(360 * env.detail));
    const t = advancePhase(st, 't', time, env.dt, values.speed) * 0.08;
    const A = Math.min(w, h) * 0.42 * values.size;
    tripFrame(ctx, env, w / 2, h / 2);
    const f1 = 2 + 0.02 * Math.sin(t);
    const f2 = 3 + 0.015 * Math.cos(t * 0.7);
    const p1 = t * 1.3;
    const p2 = t * 0.9;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'bevel';
    ctx.beginPath();
    for (let i = 0; i <= points; i += 1) {
      const u = (i / points) * TAU * 6;
      const decay = Math.exp(-u * 0.035);
      const x = w / 2 + A * decay * (Math.sin(u * f1 + p1) * 0.75 + Math.sin(u * 1.01 + p2) * 0.25) * (w > h ? 1.3 : 1);
      const y = h / 2 + A * decay * (Math.sin(u * f2) * 0.75 + Math.sin(u * 0.99 + p1 * 0.5) * 0.25);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    const hue = env.hue + time * 9;
    ctx.lineWidth = Math.min(1, lineScale(env) * 1.3);
    ctx.strokeStyle = hsl(hue + 25, 68, 0.62);
    ctx.stroke();
  },
};

/** Strobe: a soft pulse of coloured light on a hit the flash gate lets
 *  through, never a white flicker of the whole picture. Each pulse rises
 *  over STROBE_RISE_S (at least 3 frames at 30 a second) and falls over
 *  STROBE_FALL_S; a hit during a pulse rises again from where it is (no
 *  jump). Its peak strength is STROBE_PEAK (an alpha, of a colour from
 *  STROBE_HUES at STROBE_LIGHT % lightness: no white), on part of the
 *  picture with soft edges, in one of four styles:
 *    0  a bloom from the centre
 *    1  light from the edges inward (the centre left dark)
 *    2  a soft band sweeping across (the other way on the next hit)
 *    3  two colour halves answering each other on alternate hits
 *  Fire on: its `sync` (Psychedelia's numbers: 1 kick, 2 snare, 4 beat, 5
 *  bar). One gradient fill a frame while a pulse shows, nothing otherwise. */
export const STROBE_RISE_S = 0.12;
export const STROBE_FALL_S = 0.36;
export const STROBE_PEAK = 0.4;
export const STROBE_LIGHT = 55;
export const STROBE_SATURATION = 85;
/** Its colours (hues): pink, cyan, violet, amber, green, blue. */
export const STROBE_HUES = Object.freeze([330, 188, 272, 34, 140, 222]);
export const STROBE_SYNCS = Object.freeze({ 1: 'kick', 2: 'snare', 4: 'beat', 5: 'bar' });
/** Below this level the pulse is dark: nothing drawn, and the next hit
 *  starts a new pulse (the other side). */
export const STROBE_DARK = 0.002;

/** The pulse's level (0..1) `age` seconds after a hit, rising from `from`
 *  (the level when the hit came). */
export function strobeLevel(age, from = 0) {
  if (!(age >= 0)) return 0;
  const start = from > 0 ? (from < 1 ? from : 1) : 0;
  if (age < STROBE_RISE_S) return start + (1 - start) * (age / STROBE_RISE_S);
  const u = (age - STROBE_RISE_S) / STROBE_FALL_S;
  return u >= 1 ? 0 : 0.5 * (1 + Math.cos(Math.PI * u));
}

/** The colour of strobe colour `index` (the second of a pair: `other`), at
 *  `alpha`: never white (STROBE_LIGHT, STROBE_SATURATION). */
export function strobeColor(index, alpha, other = false) {
  const hues = STROBE_HUES;
  const at = ((Math.round(Number(index) || 0) % hues.length) + hues.length) % hues.length;
  const hue = hues[at] + (other ? 150 : 0);
  return `hsla(${hue % 360},${STROBE_SATURATION}%,${STROBE_LIGHT}%,${Math.max(0, Math.min(STROBE_PEAK, alpha)).toFixed(3)})`;
}

const strobe = {
  params: Object.freeze({
    size: Object.freeze({ min: 0.3, max: 1, default: 0.7 }),
    style: Object.freeze({ min: 0, max: 3, default: 0 }),
    sync: Object.freeze({ min: 1, max: 5, default: 1 }),
    color: Object.freeze({ min: 0, max: STROBE_HUES.length - 1, default: 0 }),
  }),
  // side: the half (style 3) or the band's direction (style 2) of the pulse
  // showing; bandAt: when its band set off. Both change only when a hit
  // starts a pulse from dark: a hit during a pulse raises the light where it
  // already is, in its colour (no jump of place or colour).
  create: () => ({
    count: -1, at: Number.NEGATIVE_INFINITY, from: 0, hits: 0, level: 0, side: 0, bandAt: Number.NEGATIVE_INFINITY,
  }),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    const tr = env.trigger(STROBE_SYNCS[Math.round(values.sync)] || 'kick');
    if (time < st.at) { st.at = Number.NEGATIVE_INFINITY; st.bandAt = Number.NEGATIVE_INFINITY; st.level = 0; }
    if (tr && tr.count !== st.count) {
      if (st.count >= 0) {
        const now = strobeLevel(time - st.at, st.from);
        if (!(now > STROBE_DARK)) {
          // A new pulse: the other half, the band the other way, from its start.
          st.side = 1 - st.side;
          st.bandAt = time;
        }
        st.from = now;
        st.at = time;
        st.hits += 1;
      }
      st.count = tr.count;
    }
    const level = strobeLevel(time - st.at, st.from);
    st.level = level;
    if (!(level > STROBE_DARK)) return;
    const alpha = STROBE_PEAK * level;
    const style = Math.round(values.style);
    const size = values.size;
    const color = Math.round(values.color);
    const cx = w / 2;
    const cy = h / 2;
    const reach = Math.hypot(w, h) / 2;
    let fill;
    if (style === 1) {
      // From the edges inward: dark in the middle, the colour at the rim.
      fill = ctx.createRadialGradient(cx, cy, reach * (0.95 - 0.55 * size), cx, cy, reach);
      fill.addColorStop(0, strobeColor(color, 0));
      fill.addColorStop(1, strobeColor(color, alpha));
    } else if (style === 2) {
      // A band across, moving with the pulse; the other way each hit.
      const half = w * (0.12 + 0.16 * size);
      // Across once per pulse; a pulse kept lit by another hit waits at the end.
      const along = Math.min(1, Math.max(0, (time - st.bandAt) / (STROBE_RISE_S + STROBE_FALL_S)));
      const x = st.side ? w * (0.85 - 0.7 * along) : w * (0.15 + 0.7 * along);
      fill = ctx.createLinearGradient(x - half, 0, x + half, 0);
      fill.addColorStop(0, strobeColor(color, 0));
      fill.addColorStop(0.5, strobeColor(color, alpha));
      fill.addColorStop(1, strobeColor(color, 0));
    } else if (style === 3) {
      // Two halves answering: the left on one hit, the right (the other
      // colour) on the next, fading to nothing at the middle.
      const right = st.side === 1;
      const edge = right ? w : 0;
      const inner = right ? w * (1 - 0.5 * size) : w * 0.5 * size;
      fill = ctx.createLinearGradient(edge, 0, inner, 0);
      fill.addColorStop(0, strobeColor(color, alpha, right));
      fill.addColorStop(1, strobeColor(color, 0, right));
    } else {
      // A bloom from the centre.
      fill = ctx.createRadialGradient(cx, cy, 0, cx, cy, reach * (0.35 + 0.55 * size));
      fill.addColorStop(0, strobeColor(color, alpha));
      fill.addColorStop(0.45, strobeColor(color, alpha * 0.45));
      fill.addColorStop(1, strobeColor(color, 0));
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, w, h);
  },
};

/* ---- Three more of ours: Ripples, Fireflies, Orbits ----
   Calm by design: steady (nothing fires on a hit), thin lines up to a pixel
   and small dots, no fill wider than a dot; the music moves them only
   (spacing, sway), never their light. Each adds less light on average than
   the brightest of ours above (tests/visualizer-overlay-additions.test.js
   measures it the same way for all).
   Measured (tests/helpers/visualizer-fx-check.py on the test machine's
   graphics card, 1504 x 797 at Medium, 10 s each, at their strongest: size
   1, speed 1.4). Without effects (90 runs: plain and with every blend-in
   they allow, on top and set to go under the effects with none drawn, on
   Voronoi (bright), Starfield (dark) and Plasma (calm)): the largest step
   of the frame mean 0.0670 (Plasma's own 0.0669), at most 0.0001 above the
   scene's own, the mean moved by at most 0.0007, no 3 Hz oscillation (most
   0.043 peak to peak, the scene's own). Under Mirror and Swirl at Strong
   (Voronoi and Starfield, 30 runs), against the scene with the same
   effects: the largest step 0.0953, the effects' own on Voronoi, at most
   0.0001 above theirs; the mean moved by 0.0244 at most (Fireflies, Color,
   on Voronoi); no 3 Hz oscillation. Cost in overlay-catalog.js. */
export const OVERLAY_NEW_PATTERNS_RELEASED = true;

/** Ripples: thin rings rising from the centre and fading as they spread;
 *  the bass widens their spacing a little. */
const ripples = {
  params: PARAMS,
  create: () => ({ swell: 0 }),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    st.swell = ease(st.swell, thumpOf(env.sources), env.dt, THUMP_EASE_S);
    const rings = env.detail < 0.6 ? 4 : 6;
    const R = Math.hypot(w, h) * 0.5 * (0.5 + 0.5 * values.size) * (1 + 0.06 * st.swell);
    const flow = advancePhase(st, 't', time, env.dt, values.speed) * 0.05;
    const cx = w / 2;
    const cy = h / 2;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = Math.min(1, lineScale(env) * 1.2);
    for (let k = 0; k < rings; k += 1) {
      const f = (flow + k / rings) % 1;
      const alpha = 0.5 * Math.sin(Math.PI * f) * (1 - f);
      if (alpha < 0.01) continue;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1, R * f), 0, TAU);
      ctx.strokeStyle = hsl(env.hue + time * 6 + k * 24, 62, alpha);
      ctx.stroke();
    }
  },
};

/** Fireflies: small dots wandering on slow paths, each glowing up and down
 *  on its own slow cycle (8 s or longer), in three batches. */
const FIREFLY_LEVELS = Object.freeze([0.22, 0.4, 0.58]);
const fireflies = {
  params: PARAMS,
  create: () => ({}),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    const count = Math.max(16, Math.round(48 * env.detail));
    const t = advancePhase(st, 't', time, env.dt, values.speed);
    const r = lineScale(env) * (2 + 3 * values.size);
    ctx.globalCompositeOperation = 'lighter';
    for (let level = 0; level < FIREFLY_LEVELS.length; level += 1) {
      ctx.beginPath();
      for (let i = 0; i < count; i += 1) {
        // Fixed per dot (no random): its paths' rates and phases.
        const a = 0.031 + 0.017 * ((i * 7) % 11) / 11;
        const b = 0.027 + 0.019 * ((i * 5) % 13) / 13;
        const glow = 0.5 + 0.5 * Math.sin(t * (0.25 + 0.3 * ((i * 3) % 7) / 7) * 0.5 + i * 2.1);
        if (Math.min(FIREFLY_LEVELS.length - 1, Math.floor(glow * FIREFLY_LEVELS.length)) !== level) continue;
        const x = w * (0.5 + 0.45 * Math.sin(t * a * TAU + i * 1.7));
        const y = h * (0.5 + 0.42 * Math.sin(t * b * TAU + i * 2.9));
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, TAU);
      }
      ctx.fillStyle = hsl(env.hue + level * 25 + time * 4, 66, FIREFLY_LEVELS[level]);
      ctx.fill();
    }
  },
};

/** Orbits: a few thin tilted ellipses turning slowly, a small dot riding
 *  each; the mids open them a little. */
const orbits = {
  params: PARAMS,
  create: () => ({ open: 0 }),
  draw(ctx, st, env) {
    const { w, h, time, values } = env;
    st.open = ease(st.open, clamp(env.sources.mid || 0, 0, 1), env.dt, 0.7);
    const count = env.detail < 0.6 ? 2 : 3;
    const t = advancePhase(st, 't', time, env.dt, values.speed);
    const R = Math.min(w, h) * 0.44 * values.size;
    const cx = w / 2;
    const cy = h / 2;
    tripFrame(ctx, env, cx, cy);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = Math.min(1, lineScale(env) * 1.2);
    for (let k = 0; k < count; k += 1) {
      const rx = R * (0.55 + 0.2 * k);
      const ry = rx * (0.28 + 0.1 * k) * (1 + 0.15 * st.open);
      const tilt = t * (k % 2 ? -0.04 : 0.05) + k * 1.1;
      const hue = env.hue + k * 60 + time * 5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, tilt, 0, TAU);
      ctx.strokeStyle = hsl(hue, 60, 0.36);
      ctx.stroke();
      const along = t * (0.25 + 0.07 * k) + k * 2;
      const ca = Math.cos(tilt);
      const sa = Math.sin(tilt);
      const ex = Math.cos(along) * rx;
      const ey = Math.sin(along) * ry;
      const dot = lineScale(env) * 2.5;
      ctx.beginPath();
      ctx.arc(cx + ex * ca - ey * sa, cy + ex * sa + ey * ca, dot, 0, TAU);
      ctx.fillStyle = hsl(hue + 20, 70, 0.7);
      ctx.fill();
    }
  },
};

/** The three added patterns (in OVERLAY_PATTERNS while released; the name
 *  is kept from before their release). */
export const HELD_OVERLAY_PATTERNS = Object.freeze({ ripples, fireflies, orbits });

// Thin, chromatic strokes share the same real-time sound envelope. Drawing in
// centered sheet pixels keeps both stroke widths and the cost independent of zoom.
function filigree(draw) {
  return {
    params: PARAMS,
    create: () => ({ bass: 0, mid: 0, high: 0, thump: 0 }),
    draw(ctx, st, env) {
      const { sources, dt } = env;
      st.bass = ease(st.bass, sources?.bass || 0, dt, 0.65);
      st.thump = ease(st.thump, thumpOf(sources), dt, THUMP_EASE_S);
      st.mid = ease(st.mid, sources?.mid || 0, dt, 0.48);
      st.high = ease(st.high, sources?.high || 0, dt, 0.40);
      const radius = Math.min(env.w, env.h) * 0.45 * env.values.size;
      ctx.save();
      ctx.translate(env.w / 2, env.h / 2);
      tripFrame(ctx, env, 0, 0);
      ctx.lineWidth = Math.min(1, lineScale(env));
      draw(ctx, st, env, radius, advancePhase(st, 't', env.time, env.dt, env.values.speed));
      ctx.restore();
    },
  };
}

const chromaMandala = filigree((ctx, st, env, r, t) => {
  const rings = Math.round(2 + 2 * env.detail);
  for (let k = 0; k < rings; k += 1) {
    const petals = 8 + 4*k;
    const turn = (k % 2 ? -1 : 1) * (t*0.075 + 0.12*st.mid);
    const inner = r*(k+0.4)/(rings+1);
    const outer = r*(k+1.6)/(rings+1)*(1+0.045*st.thump);
    ctx.save();
    ctx.rotate(turn);
    ctx.beginPath();
    for (let i = 0; i < petals; i += 1) {
      const width = outer * Math.sin(Math.PI/petals) * (0.8 + 0.14*st.mid);
      ctx.moveTo(inner, 0);
      ctx.bezierCurveTo(outer, -width, outer*1.03, -width*0.6, outer, 0);
      ctx.bezierCurveTo(outer*1.03, width*0.6, outer, width, inner, 0);
      ctx.moveTo(outer*0.94, 0);
      ctx.lineTo(inner, 0);
      ctx.rotate(TAU/petals);
    }
    ctx.moveTo(inner, 0);
    ctx.arc(0, 0, inner, 0, TAU);
    ctx.strokeStyle = hsl(env.hue + t*6 + k*71 + st.mid*19, 64, 0.42);
    ctx.stroke();
    ctx.restore();
  }
});

const flowerOfLife = filigree((ctx, st, env, r, t) => {
  const shells = Math.round(1 + 2*env.detail);
  const unit = r/(shells+1)*(0.93 + 0.07*st.thump);
  ctx.rotate(t*0.035);
  for (let shell = 0; shell <= shells; shell += 1) {
    ctx.beginPath();
    // Axial coordinates place circle centers on the triangular lattice.
    for (let q = -shell; q <= shell; q += 1) {
      for (let s = Math.max(-shell, -q-shell); s <= Math.min(shell, -q+shell); s += 1) {
        if (Math.max(Math.abs(q), Math.abs(s), Math.abs(q+s)) !== shell) continue;
        const x = unit*(q+s/2), y = unit*s*Math.sqrt(3)/2;
        ctx.moveTo(x+unit, y);
        ctx.arc(x, y, unit, 0, TAU);
      }
    }
    ctx.strokeStyle = hsl(env.hue+t*7+shell*47, 67, 0.36);
    ctx.stroke();
  }
});

const hypnoSpirals = filigree((ctx, st, env, r, t) => {
  const points = Math.round(24 + 18*env.detail);
  const arms = Math.round(3 + 3*env.detail);
  for (let arm = 0; arm < arms; arm += 1) {
    ctx.beginPath();
    for (let strand = 0; strand < 2; strand += 1) {
      for (let j = 0; j <= points; j += 1) {
        const u = j/points;
        const winding = (u-1)*9.2;
        const a = arm*TAU/arms + t*0.19 + winding + 0.32*st.mid*u + strand*0.075;
        const radius = r*Math.exp(0.30635*winding); // phi times wider per quarter-turn
        const x = radius*Math.cos(a), y = radius*Math.sin(a);
        if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    }
    ctx.strokeStyle = hsl(env.hue+t*9+arm*360/arms, 62, 0.43);
    ctx.stroke();
  }
});

const beatHalos = {
  params: PARAMS,
  create: () => ({ count: null, rings: [], swell: 0 }),
  draw(ctx, st, env) {
    const hit = env.trigger(1);
    const { time } = env;
    const life = 1.65;
    st.swell = ease(st.swell, thumpOf(env.sources), env.dt, THUMP_EASE_S);
    st.rings = st.rings.filter((at) => time >= at && time-at < life);
    if (hit) {
      if (st.count !== null && hit.count > st.count) st.rings.push(time);
      st.count = hit.count;
    }
    const bands = Math.round(1 + 2*env.detail);
    for (const at of st.rings) {
      const u = (time-at)/life;
      const alpha = 0.42*Math.sin(Math.PI*u)**2;
      if (alpha < 0.001) continue;
      for (let k = 0; k < bands; k += 1) {
        const radius = Math.min(env.w,env.h)*env.values.size*(0.06+0.02*k+u*(0.22+0.11*env.values.speed))*(1+0.04*st.swell);
        ctx.beginPath();
        ctx.arc(env.w/2, env.h/2, radius, 0, TAU);
        ctx.lineWidth = Math.min(1.4, 1.4*lineScale(env));
        ctx.strokeStyle = hsl(env.hue+at*9+k*53+u*34, 68, alpha);
        ctx.stroke();
      }
    }
  },
};

const dreamcatcher = filigree((ctx, st, env, r, t) => {
  const nodes = 14, rings = Math.round(3 + 3*env.detail);
  ctx.rotate(t*0.023);
  for (let k = 0; k < rings; k += 1) {
    const radius = r*Math.pow(0.74,k);
    const turn = k*Math.PI/nodes;
    ctx.beginPath();
    for (let j = 0; j < nodes; j += 1) {
      const a = j*TAU/nodes + turn;
      const b = a + 3*TAU/nodes;
      const tension = 0.58 + 0.04*Math.sin(t*0.8+j*2+k)*(0.35+st.mid);
      ctx.moveTo(radius*Math.cos(a), radius*Math.sin(a));
      ctx.quadraticCurveTo(radius*tension*Math.cos((a+b)/2), radius*tension*Math.sin((a+b)/2),
        radius*Math.cos(b), radius*Math.sin(b));
    }
    ctx.strokeStyle = hsl(env.hue+k*29+t*5, 70, 0.37);
    ctx.stroke();
    ctx.beginPath();
    const bead = lineScale(env)*(1.35+0.25*st.high);
    for (let j = 0; j < nodes; j += 2) {
      const a = j*TAU/nodes + turn;
      const x = radius*Math.cos(a), y = radius*Math.sin(a);
      ctx.moveTo(x+bead, y);
      ctx.arc(x, y, bead, 0, TAU);
    }
    ctx.fillStyle = hsl(env.hue+k*29+t*5+32, 74, 0.48);
    ctx.fill();
  }
});

const OCTAHEDRON = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
const CUBE = Array.from({ length: 8 }, (_, i) => [i&1 ? 1 : -1, i&2 ? 1 : -1, i&4 ? 1 : -1]);
function wireEdges(vertices, squaredLength) {
  return vertices.flatMap(([x,y,z], i) => vertices.flatMap(([a,b,c], j) =>
    j > i && (x-a)**2 + (y-b)**2 + (z-c)**2 === squaredLength ? [[i,j]] : []));
}
const OCT_EDGES = wireEdges(OCTAHEDRON, 2);
const CUBE_EDGES = wireEdges(CUBE, 4);

const floatingPrisms = filigree((ctx, st, env, r, t) => {
  const count = Math.round(4 + 6*env.detail);
  for (let i = 0; i < count; i += 1) {
    const cube = i%3 === 2;
    const a = i*2.40+t*0.13, b = i*1.43-t*0.10+0.17*st.mid;
    const x = Math.cos(i*2.40+t*0.046)*env.w*0.36;
    const y = Math.sin(i*4.19+t*0.055)*env.h*0.35;
    const size = r*(0.10+0.035*Math.sin(i+t*0.083));
    const points = (cube ? CUBE : OCTAHEDRON).map(([vx,vy,vz]) => {
      const xx = vx*Math.cos(a)-vz*Math.sin(a), zz = vx*Math.sin(a)+vz*Math.cos(a);
      const yy = vy*(i%3 === 1 ? 1.7 : 1);
      const perspective = size/(1-0.13*(zz*Math.cos(b)+yy*Math.sin(b)));
      return [x+xx*perspective, y+(yy*Math.cos(b)-zz*Math.sin(b))*perspective];
    });
    ctx.beginPath();
    for (const [start,end] of cube ? CUBE_EDGES : OCT_EDGES) {
      ctx.moveTo(...points[start]);
      ctx.lineTo(...points[end]);
    }
    ctx.strokeStyle = hsl(env.hue + t*7 + i*38, 64, 0.44);
    ctx.stroke();
  }
});

// Blend whole harmonics so the curves stay closed throughout a sound change.
const spiroLace = filigree((ctx, st, env, r, t) => {
  const steps = Math.round(96 + 112*env.detail);
  const morph = 0.15 + 0.62*st.bass + 0.10*Math.sin(0.23*t);
  ctx.rotate(0.045*t);
  for (let strand = 0; strand < 3; strand++) {
    const offset = strand*0.24 + 0.28*st.mid;
    ctx.beginPath();
    for (let j = 0; j <= steps; j++) {
      const a = TAU*j/steps;
      const x = 0.59*Math.cos(a) + 0.38*((1-morph)*Math.cos(4*a+offset) + morph*Math.cos(6*a-offset));
      const y = 0.59*Math.sin(a) - 0.38*((1-morph)*Math.sin(4*a+offset) + morph*Math.sin(6*a-offset));
      if (j === 0) ctx.moveTo(r*x,r*y); else ctx.lineTo(r*x,r*y);
    }
    ctx.strokeStyle = hsl(env.hue + 5*t + 49*strand, 68, 0.44);
    ctx.stroke();
  }
});

const auroraCurtains = filigree((ctx, st, env, r, t) => {
  const steps = Math.round(20+18*env.detail);
  for (let k = 0; k < 3; k++) {
    const hue = [147, 264, 184][k] + 13*Math.sin(0.14*t+k+env.hue/180);
    const top = -0.5*env.h;
    const depth = r*(0.34+0.13*k);
    const light = ctx.createLinearGradient(0,top,0,top+depth+0.22*env.h);
    light.addColorStop(0,hsl(hue,56,0));
    light.addColorStop(0.7,hsl(hue,63,0.08));
    light.addColorStop(1,hsl(hue+18,70,0.22));
    ctx.beginPath();
    for (let j = 0; j <= steps; j++) {
      const u = j/steps, x = env.w*(u-0.5);
      const wave = Math.sin(6*u+0.21*t+k) + 0.26*Math.sin(19*u-0.28*t+k);
      const y = top+env.h*0.10+depth*(0.76+0.22*wave+0.08*st.mid);
      if (j === 0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    }
    ctx.strokeStyle = hsl(hue,68,0.22);
    ctx.stroke();
    ctx.lineTo(env.w/2,top);
    ctx.lineTo(-env.w/2,top);
    ctx.closePath();
    ctx.fillStyle = light;
    ctx.fill();
  }
});

const fractalFerns = filigree((ctx, st, env, r, t) => {
  const depth = Math.min(4, Math.round(2+2*env.detail));
  const sway = 0.07*Math.sin(0.38*t) + 0.07*st.mid;
  // Short paired pinnae and a longer rachis; all three children lose a level.
  function frond(x, y, length, angle, level) {
    const endX = x+length*Math.cos(angle), endY = y+length*Math.sin(angle);
    ctx.moveTo(x,y);
    ctx.quadraticCurveTo(x+length*0.54*Math.cos(angle-0.10), y+length*0.54*Math.sin(angle-0.10), endX,endY);
    if (level === 0) return;
    frond(endX,endY,length*0.76,angle+sway,level-1);
    frond(endX,endY,length*0.56,angle-0.70+sway,level-1);
    frond(endX,endY,length*0.53,angle+0.74+sway,level-1);
  }
  for (let corner = 0; corner < 4; corner++) {
    ctx.save();
    ctx.scale(corner%2 ? -1 : 1, corner < 2 ? 1 : -1);
    ctx.beginPath();
    frond(-env.w/2,env.h/2,0.28*r,-0.81+0.055*Math.sin(0.27*t+corner),depth);
    ctx.strokeStyle = hsl(env.hue+corner*24+0.9*t, 67, 0.46);
    ctx.stroke();
    ctx.restore();
  }
});

const lissajousRings = filigree((ctx, st, env, r, t) => {
  const steps = Math.round(72+80*env.detail);
  const morph = 0.24+0.44*st.mid+0.15*Math.sin(0.18*t);
  const tilt = 0.37+0.21*Math.sin(0.11*t);
  for (let ring = 0; ring < 3; ring++) {
    const phase = ring*TAU/3+0.15*t;
    ctx.beginPath();
    for (let j = 0; j <= steps; j++) {
      const a = TAU*j/steps;
      const x = (1-morph)*Math.sin(2*a+phase) + morph*Math.sin(3*a+phase);
      const y = 0.72*Math.sin(3*a-phase), z = 0.64*Math.cos(a+phase);
      const depth = z*Math.cos(tilt)+y*Math.sin(tilt);
      const scale = r*0.83/(1-0.19*depth);
      const px = x*scale, py = (y*Math.cos(tilt)-z*Math.sin(tilt))*scale;
      if (j === 0) ctx.moveTo(px,py); else ctx.lineTo(px,py);
    }
    ctx.strokeStyle = hsl(env.hue + 83*ring + 6*t, 66, 0.43);
    ctx.stroke();
  }
});

const stardustTrails = filigree((ctx, st, env, r, t) => {
  const count = Math.round(3+4*env.detail);
  const unit = lineScale(env);
  for (let comet = 0; comet < count; comet++) {
    const head = comet*2.4 + t*(0.15+0.012*comet);
    const hue = env.hue+37*comet+3*t;
    const xAt = a => Math.cos(a)*env.w*0.36 + r*0.14*Math.cos(2*a+comet);
    const yAt = a => r*(0.76*Math.sin(a+comet)+0.16*Math.sin(3*a+0.09*t));
    const tail = head-0.71;
    const gradient = ctx.createLinearGradient(xAt(tail),yAt(tail),xAt(head),yAt(head));
    gradient.addColorStop(0,hsl(hue,75,0));
    gradient.addColorStop(0.6,hsl(hue+18,75,0.16));
    gradient.addColorStop(1,hsl(hue+35,75,0.43));
    ctx.beginPath();
    ctx.moveTo(xAt(tail),yAt(tail));
    for (let j = 1; j <= 12; j++) {
      const a = tail+0.71*j/12;
      ctx.lineTo(xAt(a),yAt(a));
    }
    ctx.strokeStyle = gradient;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(xAt(head),yAt(head),(1.4+0.5*st.high)*unit,0,TAU);
    ctx.fillStyle = hsl(hue+40,82,0.58);
    ctx.fill();
  }
});

const sonicFrame = filigree((ctx, st, env, r, t) => {
  const shells = Math.round(1+2*env.detail);
  const margin = Math.min(env.w,env.h)*0.025;
  for (let corner = 0; corner < 4; corner++) {
    ctx.save();
    ctx.scale(corner%2 ? -1 : 1, corner < 2 ? 1 : -1);
    ctx.translate(-env.w/2,-env.h/2);
    for (let k = 0; k < shells; k++) {
      const inset = margin*(1+0.52*k+0.10*st.thump);
      const cut = r*(0.10+0.030*k+0.015*st.high);
      const reach = 0.29+0.04*Math.sin(t*0.32+k)+0.045*st.thump;
      ctx.beginPath();
      ctx.moveTo(env.w*reach,inset);
      ctx.lineTo(inset+cut,inset);
      ctx.lineTo(inset,inset+cut);
      ctx.lineTo(inset,env.h*reach);
      ctx.moveTo(inset+cut*0.48,inset);
      ctx.lineTo(inset+cut*0.65,inset+cut*0.65);
      ctx.lineTo(inset,inset+cut*0.48);
      ctx.strokeStyle = hsl(env.hue + 23*k + 5*t + 12*st.high, 65, 0.36);
      ctx.stroke();
    }
    ctx.restore();
  }
});

// Three named variations of each motif share the filigree envelope and
// one-pixel stroke ceiling. Styles are discrete even for old saved values.
// On the overlay trip a style morphs into the next by a cross-fade: both
// drawn, their alphas summing to one (no more light than either alone).
const ornamentParams = Object.freeze({ ...PARAMS, style: Object.freeze({ min: 0, max: 2, default: 0 }) });
function ornament(draw) {
  const pattern = filigree((ctx, st, env, r, t) => {
    ctx.lineJoin = 'round';
    const trip = env.trip;
    const mix = trip ? clamp(Number(trip.styleMix) || 0, 0, 1) : 0;
    if (!(mix > 0)) {
      draw(ctx, st, env, r, t, trip ? trip.styleA : Math.round(env.values.style));
      return;
    }
    const alpha = ctx.globalAlpha;
    ctx.save();
    ctx.globalAlpha = alpha * (1 - mix);
    draw(ctx, st, env, r, t, trip.styleA);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = alpha * mix;
    draw(ctx, st, env, r, t, trip.styleB);
    ctx.restore();
  });
  return { ...pattern, params: ornamentParams };
}

const sacredFiligree = ornament((ctx, st, env, r, t, style) => {
  const rings = Math.round(2 + env.detail), petals = 6 + 2*style;
  for (let ring = 0; ring < rings; ring++) {
    const radius = r*(0.34 + 0.27*ring);
    const spin = (ring % 2 ? -1 : 1)*0.048*t;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    for (let j = 0; j < petals; j++) {
      const a = spin + TAU*j/petals, x = Math.cos(a), y = Math.sin(a);
      for (const hand of [-1, 1]) {
        for (let k = 0; k <= 24; k++) {
          const u = k/24, curl = u*(1.25 + 0.16*style)*TAU;
          const reach = r*(0.096 + 0.012*st.mid)*(1-u);
          const radial = radius + r*0.092 - reach*Math.cos(curl);
          const tangent = hand*(r*0.078*u + reach*Math.sin(curl));
          const px = x*radial-y*tangent, py = y*radial+x*tangent;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      }
    }
    ctx.strokeStyle = hsl(env.hue + 42*ring + 3*t, 71, 0.34);
    ctx.stroke();
  }
});

const gothicRosette = ornament((ctx, st, env, r, t, style) => {
  const petals = 6+2*style;
  ctx.rotate(0.036*t);
  for (let tier = 0; tier < Math.round(2+env.detail); tier++) {
    const outer = r*(0.98-0.29*tier), inner = 0.20*outer;
    const width = outer*(0.72+0.05*Math.sin(0.42*t)+0.05*st.thump)/petals;
    ctx.beginPath();
    ctx.arc(0, 0, outer, 0, TAU);
    for (let j = 0; j < petals; j++) {
      const angle = (j+tier*0.5)*TAU/petals;
      const x = Math.cos(angle), y = Math.sin(angle);
      const radial = (u, v) => [x*u-y*v, y*u+x*v];
      ctx.moveTo(inner*x, inner*y);
      ctx.bezierCurveTo(...radial(outer*0.52, -3.6*width), ...radial(outer*0.78, -2.4*width), outer*x, outer*y);
      ctx.bezierCurveTo(...radial(outer*0.78, 2.4*width), ...radial(outer*0.52, 3.6*width), inner*x, inner*y);
      const cx = outer*0.72*x, cy = outer*0.72*y;
      ctx.moveTo(cx+width, cy);
      ctx.arc(cx, cy, width, 0, TAU);
    }
    ctx.strokeStyle = hsl(env.hue + 57*tier + 2*t, 68, 0.32);
    ctx.stroke();
  }
});

const infinityScrolls = ornament((ctx, st, env, r, t, style) => {
  const arms = 2+style, steps = Math.round(48+24*env.detail);
  // A golden spiral grows by phi every quarter turn. Positive dash offset
  // transports the fine segments toward its origin without recycling paths.
  const pitch = Math.log((1+Math.sqrt(5))/2)/(Math.PI/2);
  for (let hub = -1; hub <= 1; hub++) {
    ctx.save();
    ctx.translate(hub*env.w*0.33, hub*r*0.19);
    for (let arm = 0; arm < arms; arm++) {
      ctx.beginPath();
      for (let k = 0; k <= steps; k++) {
        const a = 2.15*TAU*k/steps;
        const radius = 1.48*r*Math.exp(pitch*(a-2.15*TAU));
        const phi = a + arm*TAU/arms + hub*0.9 + t*0.045;
        const x = radius*Math.cos(phi), y = radius*Math.sin(phi);
        if (!k) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = hsl(env.hue + 23*hub, 64, 0.14);
      ctx.stroke();
      ctx.setLineDash([0.095*r, 0.14*r]);
      ctx.lineDashOffset = t*r*0.047;
      ctx.strokeStyle = hsl(env.hue + 23*hub + 32*arm + 8*st.high, 74, 0.28);
      ctx.stroke();
    }
    ctx.restore();
  }
});

const templeCoffer = ornament((ctx, st, env, r, t, style) => {
  const levels = Math.round(2+2*env.detail), bays = 5+2*style;
  const wx = env.w/2, hy = env.h/2;
  for (let j = 0; j < levels; j++) {
    const u = (j/levels + 0.023*t) % 1;
    const inset = (0.015 + 0.34*u)*r, depth = 0.052*r*(1.2-u);
    const x = wx-inset, y = hy-inset;
    const fade = Math.sin(Math.PI*u)**2;
    ctx.beginPath();
    ctx.rect(-x, -y, 2*x, 2*y);
    ctx.rect(-x+depth, -y+depth, 2*(x-depth), 2*(y-depth));
    for (const sign of [-1, 1]) {
      for (let bay = 1; bay < bays; bay++) {
        const along = 2*bay/bays-1;
        ctx.moveTo(along*x, sign*y);
        ctx.lineTo(along*(x-depth), sign*(y-depth));
        ctx.moveTo(sign*x, along*y);
        ctx.lineTo(sign*(x-depth), along*(y-depth));
      }
      for (const side of [-1, 1]) {
        const curl = depth*(1.8+0.25*st.mid);
        ctx.moveTo(side*(x-curl), sign*y);
        ctx.quadraticCurveTo(side*(x-2*curl), sign*(y-2*curl), side*x, sign*(y-curl));
      }
    }
    ctx.strokeStyle = hsl(env.hue + 31*u + 2*t, 68, 0.36*fade);
    ctx.stroke();
  }
});

const mobiusRibbons = ornament((ctx, st, env, r, t, style) => {
  const steps = Math.round(64+32*env.detail);
  ctx.rotate(0.031*t);
  for (let band = 0; band < 2+style; band++) {
    const shift = TAU*band/(2+style) + 0.087*t;
    ctx.beginPath();
    for (const rail of [-1, 1]) {
      for (let k = 0; k <= steps; k++) {
        const a = TAU*k/steps;
        const x = r*(1.2*Math.cos(a) + rail*0.035*Math.cos(2*a+shift));
        const y = r*((0.37+0.04*st.thump)*Math.sin(2*a) + 0.14*Math.sin(a+shift)
          + rail*0.055*Math.cos(a+shift));
        if (!k) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.strokeStyle = hsl(env.hue + 45*band + 3*t, 74, 0.32);
    ctx.stroke();
  }
});

const chromeCaustics = ornament((ctx, st, env, r, t, style) => {
  const pitch = Math.max(env.h*0.12, r*0.35)*(0.52-0.085*style)/0.35;
  const segments = Math.round(7+4*env.detail);
  const nx = Math.ceil(env.w/(2*pitch))+2, ny = Math.ceil(env.h/(2*pitch))+2;
  // Two crossing wave families share one diagonal advection. Moving by a
  // cell changes only the indices of the lines clipped outside the sheet.
  const drift = 0.19*t;
  for (const sense of [-1, 1]) {
    ctx.beginPath();
    const slide = (1-sense*0.46)*drift;
    const offset = slide-Math.floor(slide), limit = ny+Math.ceil(0.46*nx);
    for (let j = -limit; j <= limit; j++) {
      const row = j-Math.floor(slide);
      const n = 2*nx*segments;
      for (let k = 0; k <= n; k++) {
        const x = k/segments-nx, local = x-drift;
        const y = sense*0.46*x + j + offset
          + (0.30+0.035*st.high)*Math.sin(2.4*local+1.7*row+sense)
          + 0.12*Math.sin(4.8*local-0.71*row+sense*2.1);
        if (!k) ctx.moveTo(x*pitch, y*pitch);
        else ctx.lineTo(x*pitch, y*pitch);
      }
    }
    ctx.strokeStyle = hsl(env.hue + 42*sense + 3*t, 72, 0.26);
    ctx.stroke();
  }
});

export const OVERLAY_PATTERNS = Object.freeze({
  petals,
  ribbons,
  dot_spiral: dotSpiral,
  contours,
  starburst,
  tri_grid: triGrid,
  harmonograph,
  color_strobe: strobe,
  ...(OVERLAY_NEW_PATTERNS_RELEASED ? HELD_OVERLAY_PATTERNS : {}),
  chroma_mandala: chromaMandala,
  flower_of_life: flowerOfLife,
  hypno_spirals: hypnoSpirals,
  beat_halos: beatHalos,
  dreamcatcher,
  floating_prisms: floatingPrisms,
  spiro_lace: spiroLace,
  aurora_curtains: auroraCurtains,
  fractal_ferns: fractalFerns,
  lissajous_rings: lissajousRings,
  stardust_trails: stardustTrails,
  sonic_frame: sonicFrame,
  sacred_filigree: sacredFiligree,
  gothic_rosette: gothicRosette,
  infinity_scrolls: infinityScrolls,
  temple_coffer: templeCoffer,
  mobius_ribbons: mobiusRibbons,
  chrome_caustics: chromeCaustics,
});

/** The values a pattern draws with: `values` kept to its params' ranges,
 *  the rest their defaults. */
export function patternValues(id, values) {
  const pattern = OVERLAY_PATTERNS[id];
  const out = {};
  if (!pattern) return out;
  for (const [name, p] of Object.entries(pattern.params)) {
    const value = Number(values?.[name]);
    out[name] = Number.isFinite(value) ? clamp(value, p.min, p.max) : p.default;
  }
  return out;
}
