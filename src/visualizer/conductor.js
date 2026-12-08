/**
 * The Conductor (show upgrade phase 4, docs/VISUALIZER_SHOW_IDEAS.md 1.2):
 * every chosen layer - Scenes, Clip Scenes, Overlays, Effects and 3D
 * Overlays - plays the song's build-ups and drops together, on the music's
 * own clock and drop detector (reactor.js music()).
 *
 *   During a build-up  the tension rises (scaled down in Subtle); the clips
 *                      lean in a little (clipTension), the 3D model draws
 *                      back (model3dPullback), and the clip and 3D model
 *                      changes by the bar wait for the drop (deferLayer).
 *   On the drop        the layers that are both chosen and on change
 *                      together, on that frame, and the 3D model springs
 *                      back.
 *
 * Safety: the layers' own limits are not enough for changes made together,
 * so every drop is first weighed by the combined flash guard
 * (createCombinedFlashGuard): at most 3 combined changes and 3.0 weight
 * units in any rolling second, and on one frame no more than the mode's
 * frame cap. When a drop would pass it Scenes and Clip Scenes change on the
 * drop and Effects, Overlays and 3D Overlays follow CONDUCTOR_STAGGER_S
 * later; a burst of clip static is damped. While the page's flash budget
 * (flash-limiter.js room()) is full nothing changes on the drop: every layer
 * follows later, or not at all if there is still no room. Each layer's change still goes
 * through its own guarded path (the cross-fade charges the page's flash
 * budget as before), so the guard only ever takes changes away.
 *
 * Light by design: no timer of its own. vj-controls.js makes it once,
 * mounts its panel as a subsection of "Stage & VJ Controls" and ticks it
 * after each frame drawn. Off (the default), held, in the background,
 * before the notice is accepted, with reduced motion or without live music
 * it does nothing at all and keeps nothing waiting.
 */

import {
  VISUALIZER_CONDUCTOR_LAYERS, VISUALIZER_CONDUCTOR_MODES, normalizeVisualizerConductorLayers,
  normalizeVisualizerConductorMode,
} from '../lib/visualizer-settings.js';

/** How much each layer's change weighs in a combined flash (a scene change: 1). */
export const CONDUCTOR_LAYER_WEIGHTS = Object.freeze({
  scenes: 1.0, clips: 0.9, fx: 0.55, overlays: 0.45, model3d: 0.35, staticBurst: 0.45,
});
/** Changed on the drop itself; the others may be staggered. */
export const CONDUCTOR_PRIMARY_LAYERS = Object.freeze(['scenes', 'clips']);
export const CONDUCTOR_SECONDARY_LAYERS = Object.freeze(['fx', 'overlays', 'model3d']);
/** The combined flash guard's limits. */
export const COMBINED_FLASH_LIMITS = Object.freeze({
  windowSeconds: 1,
  maxEvents: 3,
  maxWeight: 3.0,
  frameWeight: Object.freeze({ subtle: 1.6, full: 2.2 }),
  minStaggerSeconds: 0.38,
  staticMax: 0.5, // a damped static burst: at most half its strength
});
/** How long after the drop the staggered layers follow (s). */
export const CONDUCTOR_STAGGER_S = 0.42;
/** One drop never fires twice: the next one waits at least this long (s). */
export const CONDUCTOR_DROP_COOLDOWN_S = 1.5;
/** From this tension (or once the music is armed) the bar-timed changes wait. */
export const CONDUCTOR_DEFER_TENSION = 0.45;
/** A build-up that never drops holds the changes back no longer than this (s). */
export const CONDUCTOR_DEFER_MAX_S = 12;
/** The tension's scale per mode. */
export const CONDUCTOR_MODE_SCALE = Object.freeze({ off: 0, subtle: 0.55, full: 1 });
/** The 3D model draws back by at most this share during a build-up. */
export const CONDUCTOR_PULLBACK_MAX = 0.35;
/** A damped static burst applies to the clip change of the drop only (s). */
export const CONDUCTOR_STATIC_HOLD_S = 1;

const ORDER = Object.freeze([...CONDUCTOR_PRIMARY_LAYERS, ...CONDUCTOR_SECONDARY_LAYERS]);
const PRIMARY = new Set(CONDUCTOR_PRIMARY_LAYERS);
const EPSILON = 1e-9;
const clamp01 = (value) => {
  const number = Number(value);
  return number > 1 ? 1 : (number > 0 ? number : 0); // NaN -> 0
};
/** `value` eased toward `target` over `tau` seconds in `dt`. */
const ease = (value, target, dt, tau) => (dt > 0 ? value + (target - value) * (1 - Math.exp(-dt / tau)) : value);

/**
 * The combined flash guard: one rolling window over the changes the
 * Conductor makes together. planCut(nowSec, layers, { staticBurst, mode,
 * retry }) says which of `layers` change now (fireNow), which follow later
 * (stagger), how strong a burst of clip static may be (staticScale 0..1)
 * and whether it was damped or everything was blocked. Only what changes is
 * charged to the window. `flashLedger`: the page's flash budget (anything
 * with room(nowSec), a function of nowSec, or a flash-limiter.js ledger);
 * when it has no room the drop is "tight". `retry`: the staggered layers'
 * second chance - whatever cannot change then is dropped, never staggered
 * again.
 */
export function createCombinedFlashGuard({ flashLedger = null, limits: given = {} } = {}) {
  const limits = { ...COMBINED_FLASH_LIMITS, ...given };
  const times = [];
  const weights = [];
  const stats = { admitted: 0, staggered: 0, damped: 0, blocked: 0, events: 0 };

  function prune(now) {
    if (times.length && now < times[times.length - 1]) { times.length = 0; weights.length = 0; }
    while (times.length && now - times[0] >= limits.windowSeconds) { times.shift(); weights.shift(); }
  }
  function windowWeight() {
    let sum = 0;
    for (const weight of weights) sum += weight;
    return sum;
  }
  /** The page's flash budget has room now (none given: it has). */
  function ledgerRoom(now) {
    try {
      if (typeof flashLedger === 'function') return flashLedger(now) !== false;
      if (flashLedger && typeof flashLedger.room === 'function') return flashLedger.room(now) !== false;
      if (flashLedger && typeof flashLedger.total === 'number') {
        flashLedger.prune?.(now);
        return flashLedger.total < limits.maxEvents;
      }
    } catch (_) {
      return false;
    }
    return true;
  }
  const frameCap = (mode) => limits.frameWeight[mode] ?? limits.frameWeight.full;

  function planCut(nowSec, requested = [], { staticBurst = false, mode = 'full', retry = false } = {}) {
    const now = Number.isFinite(nowSec) ? nowSec : 0;
    prune(now);
    const list = Array.isArray(requested) ? requested : [];
    const wanted = ORDER.filter((id) => list.includes(id));
    const plan = {
      fireNow: [], stagger: [], dropped: [], staticScale: 0, damped: false, blocked: false, tight: false, weight: 0,
    };
    if (!wanted.length) return plan;
    const eventsLeft = limits.maxEvents - times.length;
    const weightLeft = limits.maxWeight - windowWeight();
    if (eventsLeft <= 0 || weightLeft < CONDUCTOR_LAYER_WEIGHTS.model3d - EPSILON) {
      // The rolling second is full: nothing changes together now.
      plan.blocked = true;
      plan.dropped = wanted.slice();
      plan.damped = Boolean(staticBurst);
      stats.blocked += wanted.length;
      if (plan.damped) stats.damped += 1;
      return plan;
    }
    const cap = Math.min(frameCap(mode), weightLeft);
    const room = ledgerRoom(now);
    let asked = 0;
    for (const id of wanted) asked += CONDUCTOR_LAYER_WEIGHTS[id];
    if (staticBurst && wanted.includes('clips')) asked += CONDUCTOR_LAYER_WEIGHTS.staticBurst;
    // Too much for one frame, or the budget is nearly spent: the primary
    // layers change on the drop, the secondary ones later.
    const tight = !room || eventsLeft <= 1 || asked > cap + EPSILON;
    // A staggered secondary batch (no primaries left) may still land what fits
    // in the remaining cap while the page budget and rolling window have room.
    const canFillSecondary = retry && room && eventsLeft > 1 && !wanted.some((id) => PRIMARY.has(id));
    plan.tight = tight;
    let total = 0;
    for (const id of wanted) {
      const weight = CONDUCTOR_LAYER_WEIGHTS[id];
      // The page's flash budget full: nothing changes now, the primary
      // layers included (they follow later, or go on the second chance).
      const fits = room && total + weight <= cap + EPSILON;
      if (fits && (PRIMARY.has(id) || !tight || canFillSecondary)) {
        plan.fireNow.push(id);
        total += weight;
      } else if (retry) plan.dropped.push(id);
      else plan.stagger.push(id);
    }
    if (staticBurst && plan.fireNow.includes('clips')) {
      const left = cap - total;
      const full = CONDUCTOR_LAYER_WEIGHTS.staticBurst;
      if (!tight && left >= full - EPSILON) plan.staticScale = 1;
      else {
        plan.staticScale = Math.max(0, Math.min(limits.staticMax, (left / full) * limits.staticMax));
        plan.damped = true;
      }
      total += full * plan.staticScale;
    }
    if (!plan.fireNow.length && !plan.stagger.length && plan.dropped.length) {
      plan.blocked = true;
      if (staticBurst && wanted.includes('clips')) plan.damped = true;
    }
    if (!room && staticBurst && wanted.includes('clips')) plan.damped = true;
    plan.weight = total;
    if (plan.fireNow.length) {
      times.push(now);
      weights.push(total);
      stats.events += 1;
    }
    stats.admitted += plan.fireNow.length;
    stats.staggered += plan.stagger.length;
    stats.blocked += plan.dropped.length;
    if (plan.damped) stats.damped += 1;
    return plan;
  }

  return {
    planCut,
    /** Combined changes in the rolling second now. */
    count(nowSec) { prune(Number.isFinite(nowSec) ? nowSec : 0); return times.length; },
    /** Their weight together. */
    weight(nowSec) { prune(Number.isFinite(nowSec) ? nowSec : 0); return windowWeight(); },
    reset() { times.length = 0; weights.length = 0; },
    limits: Object.freeze(limits),
    stats,
  };
}

/**
 * Who changed what on one drop (one music().dropCount), so a drop never
 * rolls a layer twice. The choreography (index.js, choreography.js) claims
 * the drop when it stages or installs its drop scene, which rolls Effects and
 * Overlays itself; the Conductor's own scene change claims it the same way.
 * note(count, layer) records a layer the Conductor changed, so a drop scene
 * installed later for the same drop leaves that layer as it is. A new count
 * starts afresh; reset() on another item or song.
 */
export function createDropLedger() {
  let count = Number.NaN;
  let owner = null;
  const layers = new Set();
  const num = (value) => (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : Number.NaN);
  const same = (value) => {
    const next = num(value);
    return Number.isFinite(next) && next === count;
  };
  function at(value) {
    const next = num(value);
    if (!Number.isFinite(next)) return false;
    if (next !== count) {
      count = next;
      owner = null;
      layers.clear();
    }
    return true;
  }
  return {
    /** Drop `value`'s scene (with its Effects and Overlays) is `who`'s. The first claim stays. */
    claim(value, who = 'choreography') {
      if (!at(value)) return null;
      if (!owner) owner = who;
      return owner;
    },
    /** `who` let drop `value` go before its scene was shown (nothing was rolled). */
    release(value, who = 'choreography') {
      if (same(value) && owner === who) owner = null;
    },
    owned(value) { return same(value) && owner !== null; },
    ownerOf(value) { return same(value) ? owner : null; },
    note(value, layer) { if (at(value)) layers.add(layer); },
    noted(value, layer) { return same(value) && layers.has(layer); },
    reset() {
      count = Number.NaN;
      owner = null;
      layers.clear();
    },
    get count() { return count; },
  };
}

/**
 * The Conductor itself. tick(music, { nowSec, live, held, background,
 * started, reducedMotion }) once a frame drawn.
 *
 * @param {object} [options]
 *   mode ('off' | 'subtle' | 'full'), layers (the chosen ones),
 *   fire: { scenes, clips, overlays, fx, model3d } (each changes its layer;
 *   called with the drop: { dropCount, staticScale, intent: 'drop',
 *   automatic: true }; false back: it did not change), isActive(id, drop)
 *   (the layer is on now, for that drop), staticBurst() (the next clip change
 *   is a burst of static), flashLedger (createCombinedFlashGuard), guard (a
 *   guard of its own, tests), onDrop(plan)
 */
export function createConductor({
  mode: givenMode = 'off', layers: givenLayers, fire = {}, isActive = () => true, staticBurst = () => false,
  flashLedger = null, guard = null, onDrop = null,
} = {}) {
  let mode = normalizeVisualizerConductorMode(givenMode);
  let layers = normalizeVisualizerConductorLayers(givenLayers);
  const flashGuard = guard || createCombinedFlashGuard({ flashLedger });
  let destroyed = false;
  let quiet = true; // nothing tracked (off, held, hidden...)
  let tension = 0;
  let pullback = 0;
  let staticScale = 1;
  let staticAt = -Infinity;
  let lastTickAt = Number.NaN;
  let lastDropCount = Number.NaN;
  let lastSection = null;
  let lastGlow = 0;
  let lastDropAt = -Infinity;
  let springUntil = -Infinity;
  let deferSince = Number.NaN;
  let deferring = false;
  let pendingDrop = Number.NaN; // the dropCount the staggered layers belong to
  const pending = []; // { id, at }: staggered layers
  const stats = {
    ticks: 0, drops: 0, fired: 0, staggerFired: 0, staggerDropped: 0, staggerCancelled: 0, cooldownSkips: 0, emptyDrops: 0,
  };

  const participates = (id) => layers.includes(id);
  function activeNow(id, info) {
    try { return Boolean(isActive(id, info)); } catch (_) { return false; }
  }
  /** The drop handed to each layer: its count, and the static it may have. */
  const dropInfo = (dropCount, scale) => ({
    dropCount, staticScale: scale, intent: 'drop', automatic: true,
  });
  function run(id, info) {
    const fn = fire[id];
    if (typeof fn !== 'function') return false;
    try { return fn(info) !== false; } catch (_) { return false; }
  }
  function cancelPending() {
    if (pending.length) stats.staggerCancelled += pending.length;
    pending.length = 0;
    pendingDrop = Number.NaN;
  }
  /** Everything let go: no tension, nothing waiting, no drop half-seen. */
  function calm() {
    cancelPending();
    tension = 0;
    pullback = 0;
    staticScale = 1;
    staticAt = -Infinity;
    lastTickAt = Number.NaN;
    lastDropCount = Number.NaN;
    lastSection = null;
    lastGlow = 0;
    springUntil = -Infinity;
    deferSince = Number.NaN;
    deferring = false;
    quiet = true;
  }

  function fireStaggered(now) {
    if (!pending.length) return;
    const due = [];
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      if (pending[index].at <= now) {
        due.push(pending[index].id);
        pending.splice(index, 1);
      }
    }
    if (!due.length) return;
    const count = pendingDrop;
    const asked = due.filter((id) => participates(id) && activeNow(id, dropInfo(count, 1)));
    stats.staggerDropped += due.length - asked.length;
    if (!asked.length) return;
    const wantsStatic = asked.includes('clips') && Boolean(staticBurst());
    const plan = flashGuard.planCut(now, asked, {
      mode, retry: true, staticBurst: wantsStatic,
    });
    const scale = wantsStatic && plan.fireNow.includes('clips') ? plan.staticScale : 1;
    if (wantsStatic && plan.fireNow.includes('clips')) { staticScale = scale; staticAt = now; }
    fireAll(plan.fireNow, count, scale, 'staggerFired');
    stats.staggerDropped += plan.dropped.length;
  }
  /** Changes `ids` for drop `count`; a layer another one's change already
   *  covers (the drop scene rolls Effects and Overlays) is skipped. */
  function fireAll(ids, count, scale, counter) {
    ids.forEach((id, index) => {
      const info = dropInfo(count, id === 'clips' ? scale : 1);
      if (index > 0 && !activeNow(id, info)) return;
      if (run(id, info)) stats[counter] += 1;
    });
  }

  function drop(now, count) {
    cancelPending();
    lastDropAt = now;
    springUntil = now + 0.4;
    tension = 0;
    deferSince = Number.NaN;
    deferring = false;
    stats.drops += 1;
    pendingDrop = count;
    const asked = layers.filter((id) => activeNow(id, dropInfo(count, 1)));
    if (!asked.length) {
      stats.emptyDrops += 1;
      return null;
    }
    const wantsStatic = asked.includes('clips') && Boolean(staticBurst());
    const plan = flashGuard.planCut(now, asked, {
      mode, staticBurst: wantsStatic,
    });
    const scale = wantsStatic && plan.fireNow.includes('clips') ? plan.staticScale : 1;
    if (wantsStatic && plan.fireNow.includes('clips')) { staticScale = scale; staticAt = now; }
    fireAll(plan.fireNow, count, scale, 'fired');
    const at = now + Math.max(CONDUCTOR_STAGGER_S, flashGuard.limits?.minStaggerSeconds ?? 0);
    for (const id of plan.stagger) pending.push({ id, at });
    try { onDrop?.(plan); } catch (_) {}
    return plan;
  }

  function tick(music, {
    nowSec, live = true, held = false, background = false, started = true, reducedMotion = false,
  } = {}) {
    if (destroyed) return false;
    if (mode === 'off' || held || background || !started || reducedMotion || !live || !music) {
      if (!quiet) calm();
      return false;
    }
    const now = Number.isFinite(nowSec) ? nowSec : 0;
    stats.ticks += 1;
    if (Number.isFinite(lastTickAt) && now < lastTickAt) {
      // Clock jumped back (new clock / reset): clear time-anchored state so
      // cooldowns, staggers and deferrals never stay stuck.
      cancelPending();
      lastDropAt = -Infinity;
      staticAt = -Infinity;
      staticScale = 1;
      springUntil = -Infinity;
      deferSince = Number.NaN;
      deferring = false;
      flashGuard.reset?.();
    }
    const dt = Number.isFinite(lastTickAt) && now > lastTickAt ? Math.min(0.25, now - lastTickAt) : 0;
    lastTickAt = now;
    quiet = false;
    if (now - staticAt > CONDUCTOR_STATIC_HOLD_S) staticScale = 1;
    // Build-up: how far along it is (0..1), scaled by the mode.
    const section = typeof music.sectionState === 'string' ? music.sectionState : 'idle';
    const armed = music.armed === true;
    const build = clamp01(music.buildAmount);
    let raw = 0;
    if (section === 'build' || armed) raw = Math.max(build, clamp01(music.tension), armed ? 0.6 : 0);
    else if (section !== 'drop') raw = 0.5 * build;
    const target = raw * (CONDUCTOR_MODE_SCALE[mode] ?? 0);
    // The drop: a new drop counted, the drop section entered, or the drop glow rising.
    const count = Number(music.dropCount);
    const glow = clamp01(music.dropGlow);
    const seen = lastSection !== null;
    const counted = Number.isFinite(count) && Number.isFinite(lastDropCount) && count > lastDropCount;
    const entered = seen && section === 'drop' && lastSection !== 'drop';
    const glowRise = seen && glow >= 0.5 && lastGlow < 0.5;
    lastDropCount = Number.isFinite(count) ? count : Number.NaN;
    lastSection = section;
    lastGlow = glow;
    const isDrop = counted || entered || glowRise;
    if (isDrop && now - lastDropAt >= CONDUCTOR_DROP_COOLDOWN_S) {
      drop(now, Number.isFinite(count) ? count : Number.NaN);
    } else {
      fireStaggered(now);
      if (isDrop) stats.cooldownSkips += 1;
      else {
        tension = ease(tension, target, dt, target > tension ? 0.6 : 0.35);
        if (tension < 0.001) tension = 0;
      }
    }
    // The 3D model draws back with the tension and springs back on the drop.
    const pullTarget = participates('model3d') ? CONDUCTOR_PULLBACK_MAX * tension : 0;
    pullback = ease(pullback, pullTarget, dt, now < springUntil ? 0.08 : (pullTarget > pullback ? 0.5 : 0.25));
    if (pullback < 0.001) pullback = 0;
    // The bar-timed changes wait during a build-up (never right after a
    // drop, never longer than CONDUCTOR_DEFER_MAX_S).
    const wants = now - lastDropAt >= CONDUCTOR_DROP_COOLDOWN_S && (tension >= CONDUCTOR_DEFER_TENSION || armed);
    if (wants) {
      if (!Number.isFinite(deferSince)) deferSince = now;
    } else deferSince = Number.NaN;
    deferring = wants && now - deferSince < CONDUCTOR_DEFER_MAX_S;
    return true;
  }

  return {
    tick,
    /** The bar-timed changes of `layerId` wait for the drop now. */
    deferLayer(layerId) {
      return !destroyed && !quiet && mode !== 'off' && deferring && participates(layerId);
    },
    /** Off, a mode change, Hold, the background, suspend: nothing waits. */
    cancel() { calm(); },
    reset() { calm(); flashGuard.reset?.(); lastDropAt = -Infinity; },
    setMode(next) {
      const value = normalizeVisualizerConductorMode(next);
      if (value === mode) return false;
      mode = value;
      if (mode === 'off') calm();
      return true;
    },
    setLayers(list) {
      layers = normalizeVisualizerConductorLayers(list);
      if (!participates('model3d')) pullback = 0;
      for (let index = pending.length - 1; index >= 0; index -= 1) {
        if (!participates(pending[index].id)) {
          pending.splice(index, 1);
          stats.staggerCancelled += 1;
        }
      }
      return layers.slice();
    },
    destroy() {
      if (destroyed) return;
      calm();
      destroyed = true;
    },
    get mode() { return mode; },
    get layers() { return layers.slice(); },
    get tension() { return quiet ? 0 : tension; },
    get model3dPullback() { return quiet || !participates('model3d') ? 0 : pullback; },
    get clipTension() { return quiet || !participates('clips') ? 0 : tension; },
    /** How strong a clip's static burst may be (1 unless a drop damped it). */
    get staticScale() { return quiet ? 1 : staticScale; },
    get deferring() { return !quiet && deferring; },
    get pending() { return pending.map((entry) => entry.id); },
    get destroyed() { return destroyed; },
    guard: flashGuard,
    stats,
  };
}

/* ---------------- The panel's part ---------------- */

export const CONDUCTOR_TEXT = Object.freeze({
  heading: 'The Conductor',
  mode: 'Conductor',
  modeTitle: 'Build-ups and drops played by every chosen layer together: Subtle leans in gently, Full goes all the way',
  layers: 'Sync layers',
  note: 'Only layers that are turned on respond. A combined flash limiter spaces out the changes on a drop, so they never stack into a bright flash.',
});
export const CONDUCTOR_MODE_CHOICES = Object.freeze([['off', 'Off'], ['subtle', 'Subtle'], ['full', 'Full']]);
export const CONDUCTOR_LAYER_LABELS = Object.freeze({
  scenes: 'Scenes', clips: 'Clip Scenes', overlays: 'Overlays', fx: 'Effects', model3d: '3D Overlays',
});

/**
 * "The Conductor" subsection (vj-controls.js mounts `node`): the mode and
 * the five layer boxes, disabled while it is off. `save(partial)` keeps a
 * choice; render() shows the conductor's state.
 */
export function createConductorPanel({
  el, selectField, checkField, listen, conductor, save = () => {},
}) {
  const node = el('div', 'viz-conductor', { role: 'group', 'aria-label': CONDUCTOR_TEXT.heading });
  const heading = el('h3', 'viz-conductor-heading', {}, CONDUCTOR_TEXT.heading);
  const modeField = selectField(CONDUCTOR_TEXT.mode, 'viz-conductor-mode', CONDUCTOR_MODE_CHOICES);
  modeField.select.title = CONDUCTOR_TEXT.modeTitle;
  const group = el('div', 'viz-conductor-layers', { role: 'group', 'aria-label': CONDUCTOR_TEXT.layers });
  const groupLabel = el('span', 'viz-label viz-conductor-layers-label', { 'aria-hidden': 'true' }, CONDUCTOR_TEXT.layers);
  const list = el('div', 'viz-conductor-layer-list');
  const boxes = {};
  for (const id of VISUALIZER_CONDUCTOR_LAYERS) {
    const field = checkField(CONDUCTOR_LAYER_LABELS[id], `viz-conductor-layer viz-conductor-layer-${id}`);
    field.box.setAttribute('data-layer', id);
    boxes[id] = field.box;
    list.append(field.field);
  }
  group.append(groupLabel, list);
  const note = el('p', 'viz-conductor-note', {}, CONDUCTOR_TEXT.note);
  node.append(heading, modeField.field, group, note);

  function render() {
    modeField.select.value = conductor.mode;
    const off = conductor.mode === 'off';
    const chosen = conductor.layers;
    for (const id of VISUALIZER_CONDUCTOR_LAYERS) {
      boxes[id].checked = chosen.includes(id);
      boxes[id].disabled = off;
    }
    group.setAttribute('aria-disabled', off ? 'true' : 'false');
  }
  listen(modeField.select, 'change', () => {
    const value = VISUALIZER_CONDUCTOR_MODES.includes(modeField.select.value) ? modeField.select.value : 'off';
    conductor.setMode(value);
    render();
    save({ visualizerConductorMode: conductor.mode });
  });
  for (const id of VISUALIZER_CONDUCTOR_LAYERS) {
    listen(boxes[id], 'change', () => {
      const next = VISUALIZER_CONDUCTOR_LAYERS.filter((layer) => (layer === id ? boxes[id].checked === true : conductor.layers.includes(layer)));
      conductor.setLayers(next);
      render();
      save({ visualizerConductorLayers: conductor.layers });
    });
  }
  render();
  return {
    node, heading, mode: modeField.select, layers: boxes, note, render,
  };
}
