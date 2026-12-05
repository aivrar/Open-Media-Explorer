/**
 * The post effects stage: scene -> framebuffer -> FX passes -> screen.
 *
 * The passes are Psychedelia's (engine/post-fx-library.js, unchanged); this
 * runs them the way its post-process.js does, without its Renderer:
 *
 *   - Bypass: with no passes needed, begin() returns null and the scene draws
 *     straight to the screen as before: no framebuffer, no texture, no extra
 *     draw call, nothing bound. The global reactions ride on the chain, so
 *     they are off then too.
 *   - Lazily made, freed when done: the scene's framebuffer and the two
 *     ping-pong targets are made on the first frame that needs them, at the
 *     drawing buffer's size (so the quality setting sizes them), and only as
 *     many as the passes need (one FX: just the scene's; the last pass draws
 *     to the screen itself). release() frees them when no passes are needed.
 *   - Programs (fx-programs.js): compiled without blocking a frame where the
 *     context offers KHR_parallel_shader_compile (a pass joins when its
 *     program is ready); at most FX_PROGRAM_CACHE spare ones are kept.
 *   - Feedback passes (history: trails, RGB echo, slit scan, datamosh) keep
 *     their own two frames, and get u_fstep (fxFrameStep: the frame's length
 *     in 60 fps frames), so they look the same at 15, 30 or 60 fps. A draw
 *     at the time of the last one (a held picture, the cross-fade's picture
 *     of the outgoing scene, a redraw after a resize) is a redraw: it shows
 *     that frame again, from the same two frames and step, and moves no
 *     history (it draws through a spare target). They start from the picture coming in, never
 *     from black, and start again cleanly on resetHistory() (a new scene), a
 *     new size and after a lost context. A pass that stays on across a change
 *     of FX keeps its history.
 *   - Trigger passes (shockwave, datamosh) get u_age, the seconds since they
 *     last fired (fx-triggers.js): on the downbeat grid's beat or bar (the
 *     limited beat clock's without a live tempo), or every `interval`
 *     seconds, each firing charged to the flash
 *     limiter's rolling second (`charge`, shared with the envelope pulses,
 *     the scene's clock wraps and scene changes); all of them together at
 *     most once every FX_TRIGGER_GAP_S (the share the tab keeps free while
 *     one draws: usesClock).
 *   - Param links (fx-shuffle.js) push params from the limiter's output
 *     (state.sources), as the scenes' links do (reactor.js applyLinks).
 *   - Slow drift (drift.js): up to two params of each pass marked linkable
 *     wander inside the range the shuffle draws them from, on the drift
 *     clock (state.drift: { bars, scale }); a link pushes on top. A pass that
 *     stays on keeps its waves. The trip (fx-trip.js, setDrive) creeps other
 *     float params of each pass over the bars, never `pass.values`.
 *   - The global reactions pass (fx-reactions.js; Psychedelia's audio pass,
 *     fx-reaction-pass.js) follows the chosen effects. Color travel uses one pass after
 *     effects and blended overlays. A dissolve, when active, composites the
 *     frozen outgoing picture over the finished incoming one.
 *   - A lost context: every object went with it; nothing is deleted, all is
 *     made again on the next frame after restore().
 */

import { applyLinks } from './reactor.js';
import { applyDrift } from './drift.js';
import { fxDriftFor } from './fx-shuffle.js';
import {
  OVERLAY_BEND_MAX, OVERLAY_BLEND_SRC, OVERLAY_MODE_INDEX, OVERLAY_MODE_STRENGTH,
} from './overlay-blend-glsl.js';
import { COLOUR_DANCE_COUNTER, COLOUR_TRAVEL_GLSL } from './colour-travel.js';
import { WARP_AMOUNT, WARP_DISSOLVE_SHADER, WARP_FEATHER, WARP_LAYER_MIX, WARP_SWIRL } from './warp-dissolve.js';
import { createOverlayPasses } from './overlay-passes.js';
import { createFxPrograms } from './fx-programs.js';
import { FX_LUT_UNIT, createFxTargets } from './fx-targets.js';
import { createFxTriggers } from './fx-triggers.js';
import { REACTION_SRC, drawReactionPass, reactionsIdle } from './fx-reaction-pass.js';
import { fxPassTime } from './fx-clock.js';

const BLIT_SRC = 'uniform sampler2D u_tex;\nvoid main() { gl_FragColor = texture2D(u_tex, v_uv); }';

// The blended overlay's pass lives in overlay-blend-glsl.js; its names are
// exported from here as before.
export {
  OVERLAY_BEND_MAX, OVERLAY_BLEND_SRC, OVERLAY_MASK_EDGES, OVERLAY_MODE_INDEX, OVERLAY_MODE_STRENGTH,
  overlayBlendSource, overlayColourBlend, overlayTint,
} from './overlay-blend-glsl.js';
// So do the programs (fx-programs.js), the targets and palettes
// (fx-targets.js), the triggers (fx-triggers.js) and the reactions pass
// (fx-reaction-pass.js).
export { FX_PROGRAM_CACHE, fxFragment, fxVertex } from './fx-programs.js';
export { FX_LUT_UNIT } from './fx-targets.js';
export { FX_TRIGGER_GAP_S, TRIGGER_IDLE_AGE, fxFrameStep } from './fx-triggers.js';
export { REACTION_SRC, reactionsIdle } from './fx-reaction-pass.js';

const COLOUR_TRAVEL_SRC = [
  'uniform sampler2D u_tex;',
  'uniform float u_angle;',
  'uniform vec3 u_dance;',
  COLOUR_TRAVEL_GLSL,
  'void main() { gl_FragColor = vec4(colourDance(texture2D(u_tex, v_uv).rgb, u_angle, u_dance), 1.0); }',
].join('\n');
const WARP_SRC = WARP_DISSOLVE_SHADER.replace(/\bFRAG_OUT\b/g, 'gl_FragColor');

const INTERNAL = new Set(['colour-travel', 'warp-dissolve', 'reactions', 'blit', 'overlay']);
const internal = (key) => INTERNAL.has(key) || key.startsWith('gpu:'); // and the GPU overlays' (overlay-passes.js)

/**
 * `charge`: asks the flash budget for a trigger firing (reactor.js charge:
 * true when the rolling second has room, and it is charged); none: no
 * budget (tests). `onChange`: called when a pass becomes drawable or fails
 * after setPasses() returned (a link finished), so the tab can show what is
 * drawn. `arbiter` (overlay-sync.js createFlashArbiter, shared with the
 * trigger overlays) and `music` (reactor.js music(): the downbeat grid): see
 * fx-triggers.js. setDrive() gives the tempo clock and the links' sources
 * (fx-clock.js, fx-drive.js).
 */
export function createFxChain({
  gl, mode, charge = null, onChange = null, arbiter = null, music = null,
}) {
  let context = gl;
  let width = 0;
  let height = 0;
  let capture = null; // { fb, tex }
  let ping = null;
  let pong = null;
  let passes = []; // { id, fx, values, links, drawValues, drift, driftValues, hist, beat, firedAt }
  let colourAngle = 0;
  // The colour dance in the colour pass: (hue phase, amount, counter).
  const colourDanceVec = [0, 0, COLOUR_DANCE_COUNTER];
  /** The colour pass is wanted: a travel angle or some dance. */
  const travelOn = () => Boolean(colourAngle) || colourDanceVec[1] > 0;
  let warpTexture = null;
  let warpInput = null;
  let warpProgress = 0;
  let warpScale = 1;
  let reactions = null; // this frame's global reaction values, or null
  let tempoTime = Number.NaN; // u_time of smooth passes (fx-clock.js; NaN: the loop's)
  let linkSources = null; // what links read (fx-drive.js; null: the limiter's)
  let fxTrip = null; // the effects' trip (fx-trip.js; null: none, values as drawn)
  // The blended overlay (overlay-layer.js blendSheet getter: () => sheet or
  // null), its texture (one, reused) and the sheet version last uploaded.
  let overlay = null;
  let overlayTex = null;
  let overlayVersion = -1;
  let overlayW = 0;
  let overlayH = 0;
  let overlayFailed = false;
  // The GPU overlays (shader-overlay-layer.js activeLayers; none: nothing compiled) and their passes.
  let gpuLayers = [];
  // The passes drawn now (ready, and the copy to the screen a feedback pass
  // needs ready too): rebuilt only when passes or program states change.
  const drawList = [];
  let drawDirty = true;
  let failedAsked = []; // ids asked for whose programs failed
  const stats = {
    frames: 0,
    draws: 0,
    targetsMade: 0,
    targetsFreed: 0,
    compiles: 0,
    failed: 0,
    resets: 0,
    historyKept: 0,
    historySteps: 0, // feedback frames written (a pass's history moved on)
    redraws: 0, // draws at the time of the last one (no history moved)
    programs: 0, // effect programs held now (in the chain, cached or linking)
    programsDeleted: 0,
    lutsMade: 0, // palette look-up textures made (Palette Map)
    waitedLink: 0, // frames drawn without a pass whose program was still linking
    triggers: 0, // trigger firings (passes firing on the same frame count once)
    triggersHeld: 0, // firings skipped: less than FX_TRIGGER_GAP_S since the last
    triggersRefused: 0, // firings the flash budget had no room for
    triggersShared: 0, // firings sharing a trigger overlay's charge (same frame)
    polls: 0, // looks at programs still linking (none while nothing links)
    drawListBuilds: 0, // the drawn passes listed again (after a change only)
    overlayUploads: 0, // the blended overlay's canvas uploaded (frames it was drawn)
    overlaySkipped: 0, // frames its upload was skipped (not drawn again)
    overlayDraws: 0, // its blend pass drawn
  };

  const alive = () => Boolean(context) && context.isContextLost?.() !== true;

  /* ---- Programs (fx-programs.js), targets (fx-targets.js), triggers
     (fx-triggers.js) ---- */
  const progs = createFxPrograms({
    gl: () => context,
    mode,
    alive,
    stats,
    internal,
    changed: () => { drawDirty = true; },
    linked: (entry) => { if (entry.key.startsWith('gpu:')) gpuPasses.linksChanged(); },
  });
  const { programs, start, ready, location, set1f, set1i } = progs;
  const dropProgram = progs.drop;
  const targets = createFxTargets({
    gl: () => context, width: () => width, height: () => height, alive, stats,
  });
  const { makeTarget, freeTarget, freeHistory, drawQuad } = targets;
  const triggers = createFxTriggers({
    charge, stats, arbiter, music,
  });
  // What the reactions pass draws with (fx-reaction-pass.js).
  const uniforms = { set1i, set1f, location, drawQuad };
  const gpuPasses = createOverlayPasses({
    program: ready, drop: dropProgram, location, set1f, set1i, drawQuad, gl: () => context, width: () => width, height: () => height,
  });

  function prepareColourTravel() {
    if (!travelOn() || !alive()) return;
    // The first guarded frame must already have the color pass.
    if (start('colour-travel', COLOUR_TRAVEL_SRC, true).state === 'failed') {
      colourAngle = 0;
      colourDanceVec[1] = 0;
    }
  }

  /** Look at the programs still linking (cheap: one query each). */
  function poll() {
    if (!progs.pollLinks()) return false;
    // A pass whose program failed leaves the chain (and is reported).
    const gone = passes.filter((pass) => programs.get(pass.id)?.state === 'failed');
    if (overlay && programs.get('overlay')?.state === 'failed') overlayFailed = true;
    if (gone.length) {
      for (const pass of gone) { freeHistory(pass); if (!failedAsked.includes(pass.id)) failedAsked.push(pass.id); }
      passes = passes.filter((pass) => !gone.includes(pass));
    }
    if (!chain.active) freeTargets();
    drawDirty = true;
    evict();
    return true;
  }
  /** Keep the chain's programs and at most FX_PROGRAM_CACHE others (most
   *  recently used); delete the rest. Never one in use or still linking. */
  function evict() {
    progs.evict(new Set(passes.map((pass) => pass.id)));
    drawDirty = true;
  }

  /* ---- Targets ---- */
  function spare(usePing) {
    if (usePing) return ping ??= makeTarget();
    return pong ??= makeTarget();
  }
  // Capture the incoming picture only if it would have gone to the
  // screen. Feedback already has a texture.
  function pictureTarget(warpMade) {
    if (!warpMade) return null;
    return warpInput ??= makeTarget();
  }
  /** Every framebuffer and texture (the passes stay chosen). */
  function freeTargets() {
    capture = freeTarget(capture);
    ping = freeTarget(ping);
    pong = freeTarget(pong);
    warpInput = freeTarget(warpInput);
    freeOverlayTexture();
    targets.freeLuts();
    for (const pass of passes) freeHistory(pass);
    targets.freeQuad();
  }

  /* ---- The blended overlay ---- */
  const overlaySheet = () => (overlay && !overlayFailed ? overlay() : null);
  const overlayOn = () => Boolean(overlaySheet());
  const overlayReady = () => overlayOn() && programs.get('overlay')?.state === 'ready';
  function freeOverlayTexture() {
    if (overlayTex && alive()) { try { context.deleteTexture(overlayTex); } catch (_) {} }
    overlayTex = null;
    overlayVersion = -1;
    overlayW = 0;
    overlayH = 0;
  }
  /** The sheet's canvas into the one texture, only when it was drawn since
   *  the last upload (premultiplied, as the canvas holds it). */
  function uploadOverlay(sheet) {
    const g = context;
    const canvas = sheet.canvas;
    if (!overlayTex) {
      overlayTex = g.createTexture();
      g.bindTexture(g.TEXTURE_2D, overlayTex);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      overlayVersion = -1;
    } else g.bindTexture(g.TEXTURE_2D, overlayTex);
    if (sheet.version === overlayVersion && canvas.width === overlayW && canvas.height === overlayH) {
      stats.overlaySkipped += 1;
      return;
    }
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, canvas);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    overlayVersion = sheet.version;
    overlayW = canvas.width;
    overlayH = canvas.height;
    stats.overlayUploads += 1;
  }
  /** The blend pass: the overlay on `readTex`, into `writeFb` (null: the screen). */
  function drawOverlay(made, sheet, readTex, writeFb) {
    const g = context;
    g.bindFramebuffer(g.FRAMEBUFFER, writeFb);
    g.viewport(0, 0, width, height);
    g.useProgram(made.program);
    g.activeTexture(g.TEXTURE1);
    uploadOverlay(sheet);
    set1i(made, 'u_ov', 1);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, readTex);
    set1i(made, 'u_tex', 0);
    const size = location(made, 'u_ovsize');
    if (size !== null && size !== undefined) g.uniform2f(size, sheet.canvas.width, sheet.canvas.height);
    const blend = sheet.blend || {};
    set1f(made, 'u_mode', OVERLAY_MODE_INDEX[blend.mode] ?? 0);
    set1f(made, 'u_strength', OVERLAY_MODE_STRENGTH[blend.mode] ?? 1);
    set1f(made, 'u_mask', blend.mask === 'bright' ? 1 : (blend.mask === 'dark' ? 2 : 0));
    set1f(made, 'u_tint', blend.tint ? 1 : 0);
    set1f(made, 'u_tintsat', Math.max(0, Math.min(1, Number(sheet.tintFloor) || 0)));
    set1f(made, 'u_bend', blend.bend ? OVERLAY_BEND_MAX : 0);
    set1f(made, 'u_gain', Math.max(0, Math.min(1, Number(sheet.gain ?? 1))));
    // The overlay trip's hue turn (overlay-trip.js; 0: none, exactly as before).
    set1f(made, 'u_ovhue', Number.isFinite(sheet.ovHue) ? sheet.ovHue : 0);
    // Its motion: the sheet turned, scaled and moved (none: as it is).
    const move = sheet.move;
    set1f(made, 'u_ovmove', move ? 1 : 0);
    if (move) {
      const m = location(made, 'u_ovm');
      if (m !== null && m !== undefined) g.uniform4f(m, move.m[0], move.m[1], move.m[2], move.m[3]);
      const off = location(made, 'u_ovoff');
      if (off !== null && off !== undefined) g.uniform2f(off, move.off[0], move.off[1]);
    }
    drawQuad(made);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, null);
    g.activeTexture(g.TEXTURE0);
    stats.overlayDraws += 1;
  }

  function drawFinalPass(made, readTex, target, warp) {
    const g = context;
    g.bindFramebuffer(g.FRAMEBUFFER, target?.fb || null);
    g.viewport(0, 0, width, height);
    g.useProgram(made.program);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, readTex);
    if (warp) {
      set1i(made, 'u_to', 0);
      g.activeTexture(g.TEXTURE1);
      g.bindTexture(g.TEXTURE_2D, warpTexture);
      set1i(made, 'u_from', 1);
      set1f(made, 'u_progress', warpProgress);
      set1f(made, 'u_amount', WARP_AMOUNT * warpScale);
      set1f(made, 'u_swirl', WARP_SWIRL * warpScale);
      set1f(made, 'u_feather', WARP_FEATHER);
      set1f(made, 'u_layer_mix', WARP_LAYER_MIX);
    } else {
      set1i(made, 'u_tex', 0);
      set1f(made, 'u_angle', colourAngle);
      const danceAt = location(made, 'u_dance');
      if (danceAt !== null && danceAt !== undefined) context.uniform3f(danceAt, colourDanceVec[0], colourDanceVec[1], colourDanceVec[2]);
    }
    drawQuad(made);
    if (warp) {
      g.bindTexture(g.TEXTURE_2D, null);
      g.activeTexture(g.TEXTURE0);
    }
  }

  /** One GPU overlay's pass from `readTex` (`last`: to the picture's target); its target, or null (the screen). */
  function gpuPass(layer, readTex, usePing, last, warpMade) {
    const target = last ? pictureTarget(warpMade) : spare(usePing);
    gpuPasses.draw(layer, readTex, target ? target.fb : null);
    return target;
  }

  /** The passes whose programs are ready (the others wait for theirs); a
   *  feedback pass also needs the plain copy to the screen ready. The same
   *  array, rebuilt only after a change. */
  function drawable() {
    if (!drawDirty) return drawList;
    drawDirty = false;
    stats.drawListBuilds += 1;
    drawList.length = 0;
    const blitReady = programs.get('blit')?.state === 'ready';
    for (const pass of passes) {
      if (programs.get(pass.id)?.state !== 'ready' || (pass.fx.def.options?.history && !blitReady)) continue;
      drawList.push(pass);
    }
    return drawList;
  }

  const chain = {
    stats,
    /** FX passes asked for now (0: the chain is bypassed); some may still be
     *  linking (drawnIds: those drawn). */
    get count() { return passes.length; },
    /** Whether any pass needs the scene capture. */
    get active() { return passes.length > 0 || overlayOn() || travelOn() || Boolean(warpTexture) || gpuLayers.length > 0; },
    /** A blended overlay is set and its pass can draw. */
    get overlayOn() { return overlayReady(); },
    get overlayFailed() { return overlayFailed; },
    /** Targets or the overlay's texture are held while nothing draws
     *  through the chain (a blended overlay just went): release() frees them. */
    get holding() { return Boolean(capture || ping || pong || overlayTex); },
    /** The blended overlay's texture is held. */
    get overlayHeld() { return Boolean(overlayTex); },
    release() {
      if (!chain.active) {
        gpuPasses.prepare(gpuLayers);
        freeTargets();
      }
    },
    get ids() { return passes.map((pass) => pass.id); },
    get drawnIds() { return drawable().map((pass) => pass.id); },
    get hasDrawnEffects() { return drawable().length > 0; },
    /** Ids asked for whose programs failed (setPasses or a later link). */
    get failedIds() { return failedAsked.slice(); },
    get passes() { return passes; },
    /** A pass fires on the beat clock or its own interval: the tab then
     *  reserves the clock's share of the flash budget (flash-limiter.js). */
    get usesClock() { return drawable().some((pass) => Boolean(pass.fx.def.options?.trigger)); },
    /** Effect programs still linking. */
    get linking() { return progs.linkingCount; },
    /** Framebuffers and textures held now. */
    /** Palette look-up textures held now. */
    get luts() { return targets.lutCount; },
    get targets() {
      return (capture ? 1 : 0) + (ping ? 1 : 0) + (pong ? 1 : 0) + (warpInput ? 1 : 0)
        + passes.reduce((sum, pass) => sum + (pass.hist ? 2 : 0), 0);
    },
    get size() { return { width, height }; },

    /** The FX to draw, in chain order: [{ id, fx (catalog row), values,
     *  links }]. A pass already on keeps its history. Their programs start
     *  compiling now; a pass whose program fails leaves the chain
     *  (stats.failed). Returns the ids asked for and not failed. */
    setPasses(list) {
      const before = new Map(passes.map((pass) => [pass.id, pass]));
      const next = [];
      const tick = progs.nextTick();
      failedAsked = [];
      drawDirty = true;
      for (const item of list || []) {
        if (!item?.fx?.def?.src) continue;
        if (alive()) {
          const entry = start(item.id, item.fx.def.src);
          if (entry.state === 'failed') { failedAsked.push(item.id); continue; }
          entry.used = tick;
        }
        const kept = before.get(item.id);
        before.delete(item.id);
        const sameTrigger = kept && kept.values.sync === item.values?.sync && kept.values.interval === item.values?.interval;
        if (kept?.hist) stats.historyKept += 1;
        next.push({
          id: item.id,
          fx: item.fx,
          values: { ...item.values },
          links: item.links || [],
          drawValues: {},
          // Its waves (the same ones while it stays on, so nothing jumps).
          drift: kept && kept.fx === item.fx ? kept.drift : fxDriftFor(item.fx),
          driftValues: {},
          hist: kept ? kept.hist : null,
          beat: sameTrigger ? kept.beat : null,
          firedAt: sameTrigger ? kept.firedAt : 0,
          tried: sameTrigger ? kept.tried : null,
          triggerMode: sameTrigger ? kept.triggerMode : null,
          nextFireAt: sameTrigger ? kept.nextFireAt : 0,
        });
      }
      for (const gone of before.values()) freeHistory(gone);
      passes = next;
      if (!chain.active) freeTargets();
      else if (passes.length && alive()) {
        // The helpers, ahead of their first use.
        start('reactions', REACTION_SRC);
        start('blit', BLIT_SRC);
      }
      if (alive()) evict();
      return chain.ids;
    },

    /** Look at programs still linking now (also done by begin()). */
    poll() { if (poll()) onChange?.(); },

    /** The blended overlay: `sheet` is a getter (overlay-layer.js
     *  blendSheet: { canvas, version, blend, gain } or null), read each frame;
     *  null: none (its texture is freed). Its program starts compiling now. */
    setOverlay(sheet) {
      overlay = typeof sheet === 'function' ? sheet : null;
      overlayFailed = false;
      if (overlay && alive()) {
        const entry = start('overlay', OVERLAY_BLEND_SRC);
        if (entry.state === 'failed') overlayFailed = true;
        start('blit', BLIT_SRC);
      }
      if (!overlay) {
        freeOverlayTexture();
        chain.release();
      }
    },

    /** The GPU overlays (shader-overlay-layer.js activeLayers, read each frame; null: none). */
    setGpuOverlays(layers) {
      if (layers === gpuLayers) return;
      for (const layer of gpuLayers) layer.made = null;
      gpuLayers = Array.isArray(layers) ? layers : [];
      chain.release();
    },
    get gpuPasses() { return gpuPasses; },

    /** No blended overlay on the picture now (the getter gives null): its
     *  texture is freed at once, whether effects stay on or not. */
    freeOverlay() {
      if (overlayTex && !overlayOn()) freeOverlayTexture();
    },

    /** The colour pass: the travel `angle` (radians) and the colour dance
     *  (`trip`: color-dance.js u_trip, or null for none). Bypassed when both
     *  are neutral. */
    setColourTravel(angle, trip = null) {
      colourAngle = Number.isFinite(angle) ? angle : 0;
      const hue = trip?.[1];
      const beat = trip?.[2];
      const amount = trip?.[3];
      colourDanceVec[0] = Number.isFinite(hue) ? hue : 0;
      // Warp amplitude follows drift depth, which is positive at rest too.
      const dancing = colourDanceVec[0] !== 0 || beat > 0;
      colourDanceVec[1] = dancing && amount > 0 ? Math.min(1, amount) : 0;
      prepareColourTravel();
    },

    /** Copy the outgoing screen once. Returns true or the reason it failed. */
    captureWarp(w, h, drawOld, dropStyle = 1) {
      if (!alive() || !w || !h || typeof context.copyTexImage2D !== 'function') return 'snapshot-unavailable';
      // The small shader is compiled on the first eligible scene change,
      // so no work is queued ahead of the transition.
      if (start('warp-dissolve', WARP_SRC, true).state !== 'ready') return 'shader-compile';
      const g = context;
      if ((g.drawingBufferWidth !== undefined && g.drawingBufferWidth !== w)
        || (g.drawingBufferHeight !== undefined && g.drawingBufferHeight !== h)) return 'snapshot-size';
      try {
        if (!drawOld()) return 'no-outgoing-frame';
        g.bindFramebuffer(g.FRAMEBUFFER, null);
        g.activeTexture(g.TEXTURE0);
        warpTexture = g.createTexture();
        if (!warpTexture) return 'snapshot-allocation';
        g.bindTexture(g.TEXTURE_2D, warpTexture);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
        // The window's opaque default framebuffer has no alpha to copy.
        g.copyTexImage2D(g.TEXTURE_2D, 0, g.RGB, 0, 0, w, h, 0);
        g.bindTexture(g.TEXTURE_2D, null);
        // GL reports a failed copy via its error flag, without throwing.
        if (g.getError && g.getError() !== g.NO_ERROR) {
          chain.endWarp();
          return 'snapshot-copy';
        }
        warpScale = dropStyle;
        warpProgress = 0;
        return true;
      } catch (_) {
        chain.endWarp();
        return 'snapshot-copy';
      }
    },

    setWarpProgress(progress) { warpProgress = progress; },
    endWarp() {
      if (!warpTexture) return;
      if (alive()) context.deleteTexture(warpTexture);
      warpTexture = null;
      warpInput = freeTarget(warpInput);
      chain.release();
    },

    /** After begin() sized the targets, restore the old picture if the
     *  first incoming frame is still unavailable after a scene resize. */
    drawFrozenWarp() {
      const made = programs.get('warp-dissolve');
      if (!warpTexture || made?.state !== 'ready' || !alive()) return false;
      drawFinalPass(made, warpTexture, null, true);
      context.bindTexture(context.TEXTURE_2D, null);
      return true;
    },

    /** This frame's global reaction values (fx-reactions.js), or null. */
    setReactions(values) { reactions = values || null; },

    /** This frame's tempo clock (fx-clock.js: u_time of the smooth passes;
     *  NaN: the loop's time) and link sources (fx-drive.js; null: the
     *  limiter's, state.sources) and the effects' trip (fx-trip.js). */
    setDrive(time, sources = null, trip = null) {
      tempoTime = Number.isFinite(time) ? time : Number.NaN;
      linkSources = sources || null;
      fxTrip = trip || null;
    },

    /** Feedback passes start again from the picture coming in (a new scene). */
    resetHistory() {
      let any = false;
      for (const pass of passes) {
        if (pass.hist) { pass.hist.fresh = true; pass.hist.written = 0; any = true; }
        pass.beat = null;
        pass.tried = null;
      }
      if (any) stats.resets += 1;
    },

    /** Before the scene draws: the framebuffer it should draw into, at
     *  `w` x `h`, or null to draw to the screen (no FX, or none ready yet:
     *  bypassed). */
    begin(w, h) {
      // A blended overlay just went while effects stay on: its texture goes.
      if (overlayTex && !overlayOn()) freeOverlayTexture();
      if (!chain.active || !alive() || !(w > 0 && h > 0)) return null;
      if (poll()) onChange?.();
      if (!chain.active) return null;
      const list = drawable();
      if (list.length < passes.length) stats.waitedLink += 1;
      const travelReady = travelOn() && programs.get('colour-travel')?.state === 'ready';
      const gpuReady = gpuPasses.prepare(gpuLayers);
      if (!list.length && !overlayReady() && !travelReady && !warpTexture && !gpuReady) return null;
      if (w !== width || h !== height) {
        const had = capture || passes.some((pass) => pass.hist);
        freeTargets();
        width = w;
        height = h;
        if (had) stats.resets += 1;
      }
      if (!capture) capture = makeTarget();
      return capture.fb;
    },

    /** After the scene drew into begin()'s framebuffer: every ready pass,
     *  the last one to the screen. `state` is the loop's. */
    finish(state) {
      if (!capture || !alive()) return false;
      const g = context;
      // The wall clock for trigger firing, once per frame; drawn already at
      // this time: the same frame again, history kept (fx-triggers.js).
      const repeat = triggers.advance(state);
      const list = drawable();
      const sheet = overlayReady() ? overlaySheet() : null;
      const overlayMade = sheet ? programs.get('overlay') : null;
      const travelMade = travelOn() && programs.get('colour-travel')?.state === 'ready'
        ? programs.get('colour-travel') : null;
      const warpMade = warpTexture ? programs.get('warp-dissolve') : null;
      const gpuReady = gpuPasses.under + gpuPasses.over;
      if (!list.length && !overlayMade && !travelMade && !warpMade && !gpuReady) return false;
      const under = Boolean(overlayMade && sheet.blend?.under);
      const over = Boolean(overlayMade && !under);
      const reactionsMade = list.length && reactions && !reactionsIdle(reactions) ? ready('reactions', REACTION_SRC) : null;
      const total = gpuReady + list.length + Number(Boolean(overlayMade)) + Number(Boolean(reactionsMade)) + Number(Boolean(travelMade));
      let readTex = capture.tex;
      let usePing = true;
      let onScreen = false;
      let step = 0; // steps drawn so far (the last one draws to the screen)
      const fstep = triggers.step;
      stats.frames += 1;
      if (under) {
        // Under the effects: blended into the scene before the first pass.
        const last = step === total - 1;
        const target = last ? pictureTarget(warpMade) : spare(usePing);
        drawOverlay(overlayMade, sheet, readTex, target ? target.fb : null);
        step += 1;
        if (target) { readTex = target.tex; usePing = !usePing; } else onScreen = true;
      }
      for (let i = 0; i < gpuLayers.length; i += 1) {
        if (!gpuLayers[i].made || !gpuLayers[i].under) continue;
        const target = gpuPass(gpuLayers[i], readTex, usePing, step === total - 1, warpMade);
        step += 1;
        if (target) { readTex = target.tex; usePing = !usePing; } else onScreen = true;
      }
      for (let index = 0; index < list.length; index += 1) {
        const pass = list[index];
        const made = programs.get(pass.id);
        const last = step === total - 1;
        step += 1;
        let writeFb = null;
        let writeTex = null;
        let prevTex = null;
        const history = Boolean(pass.fx.def.options?.history);
        const feeds = history && !repeat && !state?.still;
        if (feeds) {
          const hist = pass.hist ??= { targets: [makeTarget(), makeTarget()], index: 0, fresh: true, written: 0 };
          writeFb = hist.targets[hist.index].fb;
          writeTex = hist.targets[hist.index].tex;
          // A fresh history starts from the picture coming in.
          prevTex = hist.fresh ? readTex : hist.targets[1 - hist.index].tex;
        } else if (history) {
          // For a held frame, reuse the previous input without writing history.
          const { hist } = pass;
          prevTex = hist?.written >= 2 ? hist.targets[hist.index].tex : readTex;
        }
        if (!feeds) {
          const target = last ? pictureTarget(warpMade) : spare(usePing);
          writeFb = target?.fb || null;
          writeTex = target?.tex || null;
        }
        g.bindFramebuffer(g.FRAMEBUFFER, writeFb);
        g.viewport(0, 0, width, height);
        g.useProgram(made.program);
        g.activeTexture(g.TEXTURE0);
        g.bindTexture(g.TEXTURE_2D, readTex);
        set1i(made, 'u_tex', 0);
        if (prevTex) {
          g.activeTexture(g.TEXTURE1);
          g.bindTexture(g.TEXTURE_2D, prevTex);
          set1i(made, 'u_prev', 1);
          g.activeTexture(g.TEXTURE0);
        }
        const res = location(made, 'u_resolution');
        if (res !== null && res !== undefined) g.uniform2f(res, width, height);
        // Stepped passes keep the loop's time (fx-clock.js FX_STEPPED_TIME_IDS).
        set1f(made, 'u_time', fxPassTime(pass.id, Number(state?.time) || 0, tempoTime));
        set1f(made, 'u_fstep', fstep);
        if (pass.fx.def.options?.trigger) set1f(made, 'u_age', triggers.age(pass, state || {}));
        const drift = state?.drift;
        const base = drift && drift.scale > 0 && pass.drift.length
          ? applyDrift(pass.values, pass.drift, drift.bars, drift.scale, pass.driftValues)
          : pass.values;
        const linked = pass.links.length ? applyLinks(base, pass.links, linkSources || state?.sources, pass.drawValues) : base;
        // The trip's creep (fx-trip.js) on params nothing else moves; at rest: `linked` itself.
        const values = fxTrip ? fxTrip.values(pass.id, linked) : linked;
        for (const name in values) set1f(made, `u_${name}`, values[name]);
        const lut = typeof pass.fx.lut === 'function';
        if (lut) { targets.bindLut(pass, values); set1i(made, 'u_lut', FX_LUT_UNIT); }
        drawQuad(made);
        if (lut) {
          g.activeTexture(g.TEXTURE0 + FX_LUT_UNIT);
          g.bindTexture(g.TEXTURE_2D, null);
          g.activeTexture(g.TEXTURE0);
        }
        if (prevTex) {
          g.activeTexture(g.TEXTURE1);
          g.bindTexture(g.TEXTURE_2D, null);
          g.activeTexture(g.TEXTURE0);
        }
        if (feeds) {
          pass.hist.fresh = false;
          pass.hist.written = Math.min(2, pass.hist.written + 1);
          pass.hist.index = 1 - pass.hist.index;
          stats.historySteps += 1;
          readTex = writeTex;
        } else if (writeFb) {
          readTex = writeTex;
          usePing = !usePing;
        } else {
          onScreen = true;
        }
      }
      if (reactionsMade) {
        const target = step === total - 1 ? pictureTarget(warpMade) : spare(usePing);
        drawReactionPass(g, reactionsMade, {
          readTex, fb: target ? target.fb : null, width, height, values: reactions,
        }, uniforms);
        step += 1;
        if (target) { readTex = target.tex; usePing = !usePing; } else onScreen = true;
      }
      if (over) {
        // Blend over the effects before the final colour and scene passes.
        const target = step === total - 1 ? pictureTarget(warpMade) : spare(usePing);
        drawOverlay(overlayMade, sheet, readTex, target?.fb || null);
        step += 1;
        if (target) { readTex = target.tex; usePing = !usePing; } else onScreen = true;
      }
      for (let i = 0; i < gpuLayers.length; i += 1) {
        if (!gpuLayers[i].made || gpuLayers[i].under) continue;
        const target = gpuPass(gpuLayers[i], readTex, usePing, step === total - 1, warpMade);
        step += 1;
        if (target) { readTex = target.tex; usePing = !usePing; } else onScreen = true;
      }
      if (travelMade) {
        const target = pictureTarget(warpMade);
        drawFinalPass(travelMade, readTex, target, false);
        if (target) readTex = target.tex;
        else onScreen = true;
      }
      if (warpMade) {
        drawFinalPass(warpMade, readTex, null, true);
        onScreen = true;
      }
      if (!onScreen) {
        // The last pass was a feedback pass (it draws into its own frames).
        const made = programs.get('blit');
        g.bindFramebuffer(g.FRAMEBUFFER, null);
        g.viewport(0, 0, width, height);
        if (made?.state === 'ready') {
          g.useProgram(made.program);
          g.activeTexture(g.TEXTURE0);
          g.bindTexture(g.TEXTURE_2D, readTex);
          set1i(made, 'u_tex', 0);
          drawQuad(made);
          onScreen = true;
        }
      }
      g.bindTexture(g.TEXTURE_2D, null);
      return onScreen;
    },

    /** Free targets and GPU overlay programs (remade when needed). */
    free() {
      freeTargets();
      if (alive()) context.useProgram(null);
      gpuPasses.free(gpuLayers);
    },

    /** The context was lost: everything went with it. */
    contextLost() {
      warpTexture = null;
      warpInput = null;
      capture = null;
      ping = null;
      pong = null;
      targets.lost(); // the quad and the palettes
      overlayTex = null;
      overlayVersion = -1;
      overlayW = 0;
      overlayH = 0;
      for (const pass of passes) { pass.hist = null; pass.beat = null; }
      gpuPasses.lost(gpuLayers);
      progs.lost();
      drawDirty = true;
      width = 0;
      height = 0;
    },

    /** After the context came back (`next`: the context, if a new object):
     *  the passes' programs compile again. */
    restore(next = context) {
      context = next;
      chain.contextLost();
      stats.resets += 1;
      if (passes.length && alive()) chain.setPasses(passes.map((pass) => ({ ...pass })));
      if (overlay && alive()) chain.setOverlay(overlay);
      prepareColourTravel();
    },

    /** Pending FX links are released with the renderer's context. GPU
     *  overlay links are completed and freed by the overlay cache. */
    destroy() {
      chain.endWarp();
      chain.free();
      poll(); // links finished by now are deleted below
      gpuLayers = [];
      progs.destroy();
      passes = [];
      overlay = null;
      drawList.length = 0;
      context = null;
    },
  };
  return chain;
}
