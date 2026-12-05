import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import loadOverlays from '../src/visualizer/vendor/psychedelia/engine/overlays.js';
import {
  OVERLAY_QUALITY_LIMITS, PLAIN_BLEND, overlayRow, overlaySizedParams,
} from '../src/visualizer/overlay-catalog.js';
import { OVERLAY_PATTERNS, tripFrame } from '../src/visualizer/overlay-patterns.js';
import { advancePhase, phaseOf } from '../src/visualizer/overlay-phase.js';
import {
  OVERLAY_TRIP_FORBIDDEN, OVERLAY_TRIP_LEFT_OUT, OVERLAY_TRIP_PROFILES, UNSAFE_OVERLAY_PARAMS,
} from '../src/visualizer/overlay-trip-profiles.js';
import {
  OVERLAY_TRIP_HUE_MAX, OVERLAY_TRIP_STYLE_FADE_S, createOverlayTrip, overlayTripDef, overlayTripParams,
} from '../src/visualizer/overlay-trip.js';
import { OVERLAY_BLEND_SRC, overlayBlendSource, overlayHueTurn } from '../src/visualizer/overlay-blend-glsl.js';
import { createFlashGate, createOverlayLayer } from '../src/visualizer/overlay-layer.js';
import { FakeNodeEl, settle } from './helpers/visualizer-fakes.js';

const has = (object, name) => Object.prototype.hasOwnProperty.call(object || {}, name);
const VENDOR = readFileSync(new URL('../src/visualizer/vendor/psychedelia/engine/overlays.js', import.meta.url), 'utf8');
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ---------------- The profiles' audit ---------------- */

test('every param the overlay trip creeps is audited: float range, not pinned, not limited, not unsafe, not a count or light', () => {
  const words = /count|opacity|alpha|intensity|glow|strength/i;
  assert.ok(Object.keys(OVERLAY_TRIP_PROFILES).length > 20);
  for (const [id, profile] of Object.entries(OVERLAY_TRIP_PROFILES)) {
    const row = overlayRow(id);
    assert.ok(row, `${id} is in the catalog`);
    const names = Object.keys(profile.params);
    assert.ok(names.length || profile.style, `${id} creeps something`);
    for (const name of names) {
      const at = `${id}.${name}`;
      const range = row.ranges?.[name];
      assert.ok(Array.isArray(range) && range.length >= 2, `${at} has a [lo, hi] range`);
      assert.notEqual(range[2], 'int', `${at} is a float`);
      assert.ok(Number.isFinite(range[0]) && range[1] > range[0], `${at} range is ordered`);
      assert.ok(!UNSAFE_OVERLAY_PARAMS.has(name), `${at} is not unsafe`);
      assert.ok(!has(row.pins, name), `${at} is not pinned`);
      assert.ok(!has(OVERLAY_QUALITY_LIMITS[id], name), `${at} has no quality limit`);
      assert.ok(!overlaySizedParams(id).includes(name), `${at} is not a pixel size the layer scales`);
      assert.ok(!words.test(name) && !OVERLAY_TRIP_FORBIDDEN.test(name), `${at} is not a count, opacity or strength`);
      assert.ok(profile.params[name].depth > 0 && profile.params[name].depth <= 0.2, `${at} creeps a little`);
      if (row.source === 'ours') assert.ok(['size', 'speed'].includes(name), `${at}: ours creep size and speed only`);
    }
    if (profile.style) {
      assert.equal(row.source, 'ours', `${id}: styles morph on our ornaments only`);
      assert.ok(row.styles?.length > 1 && Array.isArray(row.ranges.style?.pick), `${id} has styles`);
      assert.equal(OVERLAY_PATTERNS[id].params.style.max, row.styles.length - 1);
      assert.equal(overlayTripDef(id).styleCount, row.styles.length);
    }
    assert.deepEqual(overlayTripParams(id), names, `${id}: every listed param survives the runtime check`);
    // Turning only for centred motifs.
    if (overlayTripDef(id).spin) assert.ok(row.role === 'motif' && !row.anchored, `${id} may turn`);
  }
});

test('the Psychedelia params are exactly the audited ones, and each speed is integrated with dt in the vendor', () => {
  const psy = Object.entries(OVERLAY_TRIP_PROFILES).filter(([id]) => overlayRow(id).source === 'psychedelia');
  assert.deepEqual(Object.fromEntries(psy.map(([id, profile]) => [id, Object.keys(profile.params).sort()])), {
    lasers: ['laser_speed', 'laser_thickness'],
    spotlights: ['spot_speed'],
    figures: ['figure_rotation', 'figure_size'],
    plexus: ['px_distance', 'px_speed'],
    frame: ['frame_chase_speed'],
    fireworks: ['fw_size'],
    sacred: ['sg_size'],
    spectrum: ['spectrum_height'],
  });
  for (const [, profile] of psy) {
    for (const name of Object.keys(profile.params)) {
      const p = escape(name);
      assert.ok(!new RegExp(`\\b(time|age)\\s*\\*\\s*P\\.${p}\\b`).test(VENDOR), `${name} is never time * or age *`);
      if (/speed|rotation/.test(name)) assert.ok(new RegExp(`st\\.dt\\s*\\*\\s*P\\.${p}\\b`).test(VENDOR), `${name} is integrated with dt`);
    }
  }
  // The unsafe ones are what the vendor multiplies time or age by.
  for (const name of ['hx_scroll', 'sg_rotation', 'ring_speed', 'lr_speed', 'scanline_speed']) {
    assert.ok(UNSAFE_OVERLAY_PARAMS.has(name), `${name} is unsafe`);
    assert.ok(new RegExp(`\\b(time|age)\\s*\\*\\s*P\\.${escape(name)}\\b`).test(VENDOR), `${name}: time or age multiplier in the vendor`);
  }
  assert.ok(Object.isFrozen(UNSAFE_OVERLAY_PARAMS));
  assert.equal(OVERLAY_TRIP_PROFILES.laser_room, undefined, 'laser_room: lr_speed is also time * lr_speed');
  assert.ok(OVERLAY_TRIP_LEFT_OUT.laser_room);
  assert.ok(!('sg_rotation' in OVERLAY_TRIP_PROFILES.sacred.params));
});

/* ---------------- advancePhase ---------------- */

test('advancePhase: exactly time x rate while the rate holds (any frame rate, any clock)', () => {
  for (const fps of [15, 30, 60]) {
    const state = {};
    for (let frame = 0; frame <= fps * 20; frame += 1) {
      const time = 1234.5 + frame / fps;
      assert.equal(advancePhase(state, 't', time, 1 / fps, 0.8), time * 0.8);
    }
  }
  // A test that jumps the clock gets time x rate too.
  const state = {};
  for (const time of [0, 5, 9.25, 400, 400.5]) assert.equal(advancePhase(state, 't', time, 1 / 60, 1.3), time * 1.3);
  // Keys are separate; the clock going back starts again.
  assert.equal(advancePhase(state, 'u', 400.5, 1 / 60, 0.5), 400.5 * 0.5);
  assert.equal(advancePhase(state, 't', 3, 1 / 60, 1.3), 3 * 1.3);
});

test('advancePhase: a creeping or surging rate never jumps the phase', () => {
  const state = {};
  const dt = 1 / 60;
  let time = 900;
  let rate = 0.4;
  let previous = advancePhase(state, 't', time, dt, rate);
  let naiveWorst = 0;
  for (let frame = 1; frame <= 1200; frame += 1) {
    time += dt;
    const next = 0.9 + 0.5 * Math.sin(frame / 40) + (frame % 97 === 0 ? 0.3 : 0); // creep plus surges
    const phase = advancePhase(state, 't', time, dt, next);
    const step = phase - previous;
    assert.ok(step >= -1e-9 && step <= Math.max(rate, next) * dt + 1e-9, `frame ${frame}: step ${step}`);
    naiveWorst = Math.max(naiveWorst, Math.abs(time * next - (time - dt) * rate));
    previous = phase;
    rate = next;
  }
  assert.ok(naiveWorst > 50, 'time x rate would have jumped');
  assert.ok(Math.abs(phaseOf(state, 't') - previous) < 1e-6);
});

/* ---------------- Our patterns with the trip ---------------- */

/** A 2D context that takes any call (and records transforms). */
function anyContext() {
  const gradient = { addColorStop() {} };
  const target = { globalAlpha: 1, calls: [], canvas: { width: 640, height: 360 } };
  for (const name of ['translate', 'rotate', 'scale']) target[name] = (...args) => { target.calls.push([name, ...args]); };
  return new Proxy(target, {
    get(t, prop) {
      if (!(prop in t)) t[prop] = () => gradient;
      return t[prop];
    },
  });
}
const envFor = (time, dt, values, trip = null) => ({
  w: 640, h: 360, ph: 360, time, dt, values, sources: { bass: 0.4, mid: 0.4, high: 0.4, kick: 0.2 },
  trigger: () => ({ live: true, count: 0, age: 9 }), detail: 1, hue: 0, trip,
  drive: {
    twist: 0, phase: 0, hue: 0, punch: 0, energy: 0, active: false,
  },
});

test('our patterns: speed goes through advancePhase, so a creeping speed is jump-free', () => {
  const phased = [];
  for (const [id, pattern] of Object.entries(OVERLAY_PATTERNS)) {
    if (!pattern.params.speed) continue;
    const state = pattern.create();
    const ctx = anyContext();
    const dt = 1 / 30;
    let previous = Number.NaN;
    for (let frame = 0; frame < 300; frame += 1) {
      const time = 2000 + frame * dt;
      const speed = 0.4 + frame / 300; // 0.4 up to 1.4
      const values = { size: 0.8, speed, style: 1 };
      pattern.draw(ctx, state, envFor(time, dt, values));
      const phase = phaseOf(state, 't');
      if (Number.isFinite(previous)) assert.ok(phase - previous <= 1.4 * dt + 1e-9 && phase >= previous - 1e-9, `${id} frame ${frame}`);
      previous = phase;
    }
    if (Number.isFinite(previous)) phased.push(id);
  }
  for (const id of Object.keys(OVERLAY_TRIP_PROFILES)) {
    if (overlayRow(id).source === 'ours' && OVERLAY_TRIP_PROFILES[id].params.speed) assert.ok(phased.includes(id), `${id} is phased`);
  }
});

test('tripFrame: nothing without a trip or at rest; a turn and a bloom about the centre otherwise', () => {
  const ctx = anyContext();
  tripFrame(ctx, { trip: null }, 10, 20);
  tripFrame(ctx, { trip: { spin: 0, twist: 0, bloom: 1 } }, 10, 20);
  assert.deepEqual(ctx.calls, []);
  tripFrame(ctx, { trip: { spin: 0.1, twist: 0.02, bloom: 1.02 } }, 10, 20);
  assert.deepEqual(ctx.calls.map((call) => call[0]), ['translate', 'rotate', 'scale', 'translate']);
  assert.ok(Math.abs(ctx.calls[1][1] - 0.12) < 1e-12);
});

test('an ornament cross-fades two styles with alphas summing to one', () => {
  const pattern = OVERLAY_PATTERNS.gothic_rosette;
  const alphas = [];
  const ctx = anyContext();
  const stroke = ctx.stroke;
  ctx.stroke = () => { alphas.push(ctx.globalAlpha); stroke(); };
  const trip = {
    spin: 0, twist: 0, bloom: 1, hue: 0, styleA: 0, styleB: 1, styleMix: 0.25,
  };
  pattern.draw(ctx, pattern.create(), envFor(10, 1 / 30, { size: 0.8, speed: 1, style: 0 }, trip));
  const seen = [...new Set(alphas.map((a) => a.toFixed(4)))].sort();
  assert.deepEqual(seen, ['0.2500', '0.7500']);
});

/* ---------------- The overlay trip ---------------- */

const LOUD = Object.freeze({
  kick: 0, bass: 0.7, mid: 0.6, high: 0.6, energy: 0.8,
});
function runTrip(trip, seconds, {
  fps = 60, depth = 1.2, bpm = 128, drive = { active: true, twist: 0, punch: 0 }, each = null, start = 0,
} = {}) {
  const dt = 1 / fps;
  const sources = { ...LOUD };
  for (let frame = 0; frame < seconds * fps; frame += 1) {
    const t = start + frame * dt;
    const bars = ((t * bpm) / 240) % 32;
    sources.kick = (t * bpm / 60) % 1 < 0.15 ? 0.6 : 0;
    drive.twist = (t * 0.7) % (Math.PI * 2);
    drive.punch = sources.kick;
    trip.step(bars, dt, sources, drive, depth);
    each?.(t, dt, bars);
  }
}

test('overlay trip: the hue turns only forward, never faster than 0.14 turns a second, and holds when drift is off', () => {
  const trip = createOverlayTrip();
  let previous = trip.hueOffset;
  let turned = 0;
  runTrip(trip, 40, {
    each: (t, dt) => {
      const step = (trip.hueOffset - previous + 1) % 1;
      assert.ok(step <= OVERLAY_TRIP_HUE_MAX * dt + 1e-9, `${step} at ${t}`);
      turned += step;
      previous = trip.hueOffset;
    },
  });
  assert.equal(OVERLAY_TRIP_HUE_MAX, 0.14);
  assert.ok(turned > 0.2, `it turned (${turned})`);
  const held = trip.hueOffset;
  runTrip(trip, 5, { depth: 0, start: 40 });
  assert.equal(trip.hueOffset, held, 'drift off: the hue holds (no jump back)');
});

test('overlay trip: silence freezes the hue, the creep and the style morph where they are', () => {
  const trip = createOverlayTrip();
  const values = Object.freeze({ size: 0.75, speed: 0.9, style: 0 });
  const out = {};
  const tripOut = {};
  runTrip(trip, 30, { each: () => { trip.patternValues('gothic_rosette', values, out); trip.patternTrip('gothic_rosette', tripOut); } });
  const hue = trip.hueOffset;
  const creep = { ...out };
  const look = { ...tripOut };
  const drive = { active: false, twist: 1, punch: 0.5 };
  runTrip(trip, 10, {
    drive, start: 30,
    each: () => { trip.patternValues('gothic_rosette', values, out); trip.patternTrip('gothic_rosette', tripOut); },
  });
  assert.equal(trip.hueOffset, hue);
  assert.deepEqual(out, creep);
  assert.equal(tripOut.styleMix, look.styleMix);
  assert.equal(tripOut.styleA, look.styleA);
  assert.equal(tripOut.spin, look.spin);
});

test('overlay trip: our values creep inside their range, the values given are never touched', () => {
  const trip = createOverlayTrip({ salt: 3 });
  const values = Object.freeze({ size: 0.75, speed: 0.9 });
  const out = {};
  let moved = 0;
  runTrip(trip, 60, {
    each: () => {
      const got = trip.patternValues('hypno_spirals', values, out);
      assert.equal(got, out);
      assert.ok(got.size >= 0.5 && got.size <= 1 && got.speed >= 0.4 && got.speed <= 1.4);
      moved = Math.max(moved, Math.abs(got.speed - 0.9), Math.abs(got.size - 0.75));
    },
  });
  assert.ok(moved > 0.01, `it crept (${moved})`);
  assert.deepEqual(values, { size: 0.75, speed: 0.9 });
  // No profile: the values themselves, nothing made.
  const plain = { size: 1 };
  assert.equal(trip.patternValues('tri_grid', plain, {}), plain);
  assert.equal(trip.patternTrip('tri_grid', {}), null);
});

test('overlay trip: an ornament morphs to its next style on a phrase, the cross-fade within [0, 1] and about a second long', () => {
  const trip = createOverlayTrip({ salt: 7 });
  const values = Object.freeze({ size: 0.8, speed: 1, style: 1 });
  const out = {};
  const tripOut = {};
  const fades = [];
  let fadeFrom = null;
  let last = null;
  runTrip(trip, 120, {
    each: (t) => {
      trip.patternValues('mobius_ribbons', values, out);
      const look = trip.patternTrip('mobius_ribbons', tripOut);
      assert.ok(look.styleMix >= 0 && look.styleMix <= 1, `mix ${look.styleMix}`);
      assert.ok([look.styleA, look.styleB].every((style) => Number.isInteger(style) && style >= 0 && style < 3));
      if (look.styleMix > 0 && fadeFrom === null) {
        fadeFrom = t;
        assert.equal(look.styleB, (look.styleA + 1) % 3, 'to the next style');
        if (last) assert.ok(look.styleMix <= 1 / 60 / OVERLAY_TRIP_STYLE_FADE_S + 1e-9, 'it starts from 0');
      }
      if (look.styleMix === 0 && fadeFrom !== null) {
        fades.push({ took: t - fadeFrom, now: look.styleA });
        fadeFrom = null;
      }
      if (last && look.styleMix > 0 && last.styleMix > 0) assert.ok(look.styleMix - last.styleMix <= 1 / 60 + 1e-9, 'smooth');
      last = { ...look };
    },
  });
  assert.ok(fades.length >= 1, 'it morphed');
  for (const fade of fades) assert.ok(Math.abs(fade.took - OVERLAY_TRIP_STYLE_FADE_S) < 0.05, `${fade.took} s`);
  assert.notEqual(fades[0].now, 1, 'a new style shows after the fade');
  assert.equal(values.style, 1, 'the style chosen is untouched');
});

/* ---------------- The layer: Psychedelia by setParam, item.values never touched ---------------- */

function layerRig() {
  const top = new FakeNodeEl('canvas');
  top.width = 0;
  top.height = 0;
  const gate = createFlashGate({ reactor: () => null, charge: () => true, sources: () => ({}) });
  const layer = createOverlayLayer({
    topCanvas: top, makeCanvas: () => new FakeNodeEl('canvas'), loadModule: async () => ({ default: loadOverlays }), gate,
  });
  layer.resize(800, 450, 'medium');
  return { top, layer };
}
const item = (id, blend, values) => Object.freeze({ id, blend: { ...PLAIN_BLEND, ...blend }, values: Object.freeze(values) });

test('overlay trip on the layer: Psychedelia params creep through setParam inside their range, item.values never mutated, never reset', async () => {
  const { layer } = layerRig();
  const figures = item('figures', {}, {
    figure_type: 1, figure_count: 3, figure_size: 0.3, figure_rotation: 1, figure_layout: 0,
  });
  const plexus = item('plexus', {}, { px_count: 50, px_distance: 0.18, px_speed: 0.6 });
  const ours = item('gothic_rosette', {}, { size: 0.8, speed: 1, style: 2 });
  const copy = JSON.stringify([figures.values, plexus.values, ours.values]);
  layer.set([figures, plexus, ours], { now: true });
  await settle(() => !layer.loading);
  const psy = layer.top.psy;
  assert.ok(psy, 'the module is in');
  let resets = 0;
  const reset = psy.resetOverlay;
  psy.resetOverlay = (...args) => { resets += 1; return reset(...args); };
  const trip = createOverlayTrip({ salt: 1 });
  const seen = { figure_size: new Set(), px_speed: new Set() };
  let now = 0;
  runTrip(trip, 40, {
    fps: 30,
    each: (t, dt, bars) => {
      now = t;
      layer.render(t, dt, LOUD);
      layer.drift(bars, 1.2);
      layer.trip(trip, bars, 1.2);
      const size = psy.getParam('figure_size');
      const speed = psy.getParam('px_speed');
      assert.ok(size >= 0.15 - 1e-9 && size <= 0.4 + 1e-9, `figure_size ${size}`);
      assert.ok(speed >= 0.3 - 1e-9 && speed <= 1.2 + 1e-9, `px_speed ${speed}`);
      seen.figure_size.add(size.toFixed(4));
      seen.px_speed.add(speed.toFixed(4));
    },
  });
  assert.equal(JSON.stringify([figures.values, plexus.values, ours.values]), copy, 'item.values untouched');
  assert.equal(resets, 0, 'no overlay was set up again');
  assert.ok(seen.figure_size.size > 5 && seen.px_speed.size > 5, 'both crept');
  assert.deepEqual(layer.failedIds, [], 'nothing threw while drawing');
  assert.ok(now > 39);
});

test('the blend sheet carries the trip hue for a Psychedelia overlay only; 0 without a trip', async () => {
  const { layer } = layerRig();
  layer.set([item('figures', { mode: 'screen' }, { figure_size: 0.3, figure_rotation: 1 })], { now: true });
  await settle(() => !layer.loading);
  assert.equal(layer.blendSheet.ovHue, 0);
  const trip = createOverlayTrip();
  runTrip(trip, 20, { each: (t, dt, bars) => { layer.render(t, dt, LOUD); layer.trip(trip, bars, 1); } });
  assert.ok(trip.hueOffset > 0);
  assert.equal(layer.blendSheet.ovHue, trip.hueOffset);
  layer.set([item('petals', { mode: 'screen' }, { size: 0.8, speed: 1 })], { now: true });
  assert.equal(layer.blendSheet.ovHue, 0, 'ours turn their own hue');
});

/* ---------------- The blend shader's hue turn ---------------- */

test('blend shader: u_ovhue is declared, hueTurn defined before use, 0 skips the turn, braces balanced', () => {
  for (const src of [OVERLAY_BLEND_SRC, overlayBlendSource({ extraBlends: false })]) {
    assert.match(src, /^uniform float u_ovhue;$/m);
    assert.match(src, /^ {4}if \(u_ovhue != 0\.0\) c = hueTurn\(c, u_ovhue\);$/m);
    const defined = src.indexOf('vec3 hueTurn(vec3 c, float turns) {');
    assert.ok(defined > src.indexOf('float luma(vec3 c)') && defined < src.indexOf('void main()'));
    assert.ok(src.indexOf('uniform float u_ovhue;') < src.indexOf('void main()'));
    assert.equal((src.match(/\{/g) || []).length, (src.match(/\}/g) || []).length);
    assert.equal((src.match(/\(/g) || []).length, (src.match(/\)/g) || []).length);
    assert.doesNotMatch(src, /[^\x09\x0a\x0d\x20-\x7e]/, 'ASCII only');
  }
  const chain = readFileSync(new URL('../src/visualizer/fx-chain.js', import.meta.url), 'utf8');
  assert.match(chain, /set1f\(made, 'u_ovhue', /);
});

test('the hue turn keeps luma exactly and stays in range; 0 turns is the colour itself', () => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 2000; i += 1) {
    const c = [random(), random(), random()];
    const turns = random();
    const out = overlayHueTurn(c, turns);
    assert.ok(Math.abs(luma(out) - luma(c)) < 1e-9, `luma kept for ${c} by ${turns}`);
    for (const v of out) assert.ok(v >= -1e-9 && v <= 1 + 1e-9);
    assert.deepEqual(overlayHueTurn(c, 0), c);
  }
  const red = overlayHueTurn([1, 0, 0], 1 / 3);
  assert.ok(red[1] > red[0], 'red turns toward green');
});
