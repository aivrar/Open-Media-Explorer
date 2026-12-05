/**
 * The GPU overlays' passes (overhaul phase 4A) for fx-chain.js: each active
 * GPU overlay (shader-overlay-layer.js activeLayers) is one pass of the
 * blended overlay's shader (overlay-blend-glsl.js overlayBlendSource) with
 * its own evalShaderOverlay (shader-overlays.js) where the sheet was read,
 * so it takes every blend-in, mask, tint, hue turn and fade the canvas sheet
 * takes. Under the effects when its blend says so, else over them.
 *
 * Programs: made through fx-chain.js's program helper (compiled without
 * blocking where the context can), one per overlay and blend choice
 * (gpuOverlayKey: id, mode, mask, tint, bend), only on the first frame that
 * draws it: none at all while no GPU overlay is on. Those of the overlays on
 * now and at most GPU_OVERLAY_SPARE_PROGRAMS others (most recently used) are
 * kept; free() deletes every one.
 */

import { OVERLAY_BEND_MAX, overlayBlendSource } from './overlay-blend-glsl.js';
import { shaderOverlayGlsl, shaderOverlayRow } from './shader-overlays.js';

/** Programs kept for GPU overlays no longer on (most recently used). */
export const GPU_OVERLAY_SPARE_PROGRAMS = 4;

/** The program key of GPU overlay `id` with `blend` ({ mode, mask, tint, bend }). */
export function gpuOverlayKey(id, blend) {
  const b = blend || {};
  return `gpu:${id}:${b.mode || 'add'}:${b.mask || 'none'}:${b.tint ? 't' : '-'}:${b.bend ? 'n' : '-'}`;
}

/** The fragment text of GPU overlay `id` with `blend`, or null (not one).
 *  One that refracts (shader-overlays.js `refract`) reads the scene through
 *  its glass (overlayBlendSource `lens`; u_refract, set in draw). */
export function gpuOverlaySource(id, blend) {
  const glsl = shaderOverlayGlsl(id);
  if (!glsl) return null;
  const b = blend || {};
  return overlayBlendSource({
    gpu: {
      glsl, mode: b.mode || 'add', mask: b.mask || 'none', tint: b.tint === true, refract: b.bend === true,
      lens: shaderOverlayRow(id).refract === true,
    },
  });
}

const clamp01 = (value) => (value > 1 ? 1 : (value > 0 ? value : 0));

/**
 * @param {object} chain  fx-chain.js's helpers:
 *   program(key, src)  the ready program for `key` (compiled from `src` the
 *                      first time), or null while it links or when it failed
 *   drop(key, complete)  delete that program (wait for its link on free)
 *   location(made, name), set1f(made, name, v), set1i(made, name, v)
 *   drawQuad(made), gl() the context, width(), height() the targets' size
 */
export function createOverlayPasses(chain) {
  const used = new Map(); // key -> the tick it was last asked for
  const sources = new Map(); // key -> its fragment text (made once)
  let tick = 0;
  let lastCount = 0;
  let retryEviction = false;
  const stats = {
    draws: 0, prepared: 0, programsDeleted: 0,
  };

  function uniform4(made, name, v) {
    const at = chain.location(made, name);
    if (at !== null && at !== undefined) chain.gl().uniform4f(at, v[0], v[1], v[2], v[3]);
  }
  /** Keep the programs in use and the most recent spare ones. */
  function evict(inUse) {
    if (used.size <= inUse + GPU_OVERLAY_SPARE_PROGRAMS) return;
    const spare = [];
    for (const [key, at] of used) if (at !== tick) spare.push([key, at]);
    spare.sort((a, b) => b[1] - a[1]);
    for (const [key] of spare.slice(GPU_OVERLAY_SPARE_PROGRAMS)) {
      if (chain.drop(key)) {
        used.delete(key);
        sources.delete(key);
        stats.programsDeleted += 1;
      }
    }
  }

  function clear(layers) {
    for (const layer of layers) layer.made = null;
    used.clear();
    sources.clear();
    lastCount = 0;
    retryEviction = false;
    passes.under = 0;
    passes.over = 0;
  }

  const passes = {
    stats,
    /** Ready passes under and over the effects after the last prepare(). */
    under: 0,
    over: 0,
    /** Program keys held now. */
    get keys() { return [...used.keys()]; },
    linksChanged() { retryEviction = true; },
    /** Each of `layers` gets its program (`layer.made`: ready, or null);
     *  their programs start compiling here. Returns how many are ready.
     *  Nothing at all for no layers. */
    prepare(layers) {
      passes.under = 0;
      passes.over = 0;
      const count = layers?.length ?? 0;
      if (!count && !lastCount && !retryEviction) return 0;
      tick += 1;
      if (count) stats.prepared += 1;
      let prune = retryEviction || count < lastCount;
      lastCount = count;
      retryEviction = false;
      for (let i = 0; i < count; i += 1) {
        const layer = layers[i];
        if (!layer.key) layer.key = gpuOverlayKey(layer.id, layer.blend);
        const { key } = layer;
        if (!used.has(key)) prune = true;
        used.set(key, tick);
        let src = sources.get(key);
        if (src === undefined) { src = gpuOverlaySource(layer.id, layer.blend); sources.set(key, src); }
        layer.made = src ? chain.program(key, src) : null;
        if (!layer.made) continue;
        if (layer.under) passes.under += 1; else passes.over += 1;
      }
      if (prune) evict(count);
      return passes.under + passes.over;
    },
    /** One pass: `layer` on `readTex` into `writeFb` (null: the screen). */
    draw(layer, readTex, writeFb) {
      const g = chain.gl();
      const made = layer.made;
      const w = chain.width();
      const h = chain.height();
      g.bindFramebuffer(g.FRAMEBUFFER, writeFb);
      g.viewport(0, 0, w, h);
      g.useProgram(made.program);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, readTex);
      chain.set1i(made, 'u_tex', 0);
      const res = chain.location(made, 'u_res');
      if (res !== null && res !== undefined) g.uniform2f(res, w, h);
      uniform4(made, 'u_ov_phase', layer.phase);
      uniform4(made, 'u_ov_trip', layer.trip);
      uniform4(made, 'u_ov_p0', layer.p0);
      chain.set1f(made, 'u_tintsat', 0);
      const gain = clamp01(Number(layer.gain));
      chain.set1f(made, 'u_bend', layer.blend?.bend ? OVERLAY_BEND_MAX * gain : 0);
      chain.set1f(made, 'u_gain', gain);
      // The bend through a refracting overlay's glass: faded with it, none
      // on a calm scene (layer.refract 0: shader-overlay-layer.js).
      chain.set1f(made, 'u_refract', gain * clamp01(Number(layer.refract)));
      chain.set1f(made, 'u_ovhue', Number.isFinite(layer.ovHue) ? layer.ovHue : 0);
      chain.drawQuad(made);
      stats.draws += 1;
    },
    /** Every program deleted (made again when drawn next). */
    free(layers = []) {
      for (const key of used.keys()) if (chain.drop(key, true)) stats.programsDeleted += 1;
      clear(layers);
    },
    /** The context went with every program. */
    lost(layers = []) { clear(layers); },
  };
  return passes;
}
