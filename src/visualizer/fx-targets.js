/**
 * Render targets of the post effects stage (moved out of fx-chain.js): the
 * framebuffer and texture pairs the chain draws through (its scene capture,
 * ping-pong and feedback targets, made at the drawing buffer's size), the
 * one quad every pass draws, and the palette look-up textures of the
 * palette passes (Palette Map). The chain keeps which targets it holds;
 * these make and free them. Its names are exported by fx-chain.js as before.
 */

/** The texture unit a palette pass (Palette Map) reads its look-up texture
 *  from (u_lut), as Psychedelia's post-process.js binds it. */
export const FX_LUT_UNIT = 2;

/**
 * `gl()`: the context now; `width()` and `height()`: the chain's size;
 * `alive()`: the context can be used; `stats`: the chain's (targetsMade,
 * targetsFreed, lutsMade, draws).
 */
export function createFxTargets({
  gl, width, height, alive, stats,
}) {
  // Palette look-up textures (256 x 1) of the palette passes, by palette.
  const luts = new Map();
  let quad = null;

  /** A framebuffer with its texture, at the chain's size. */
  function makeTarget() {
    const g = gl();
    const tex = g.createTexture();
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, tex);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, width(), height(), 0, g.RGBA, g.UNSIGNED_BYTE, null);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    const fb = g.createFramebuffer();
    g.bindFramebuffer(g.FRAMEBUFFER, fb);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tex, 0);
    g.bindTexture(g.TEXTURE_2D, null);
    stats.targetsMade += 1;
    return { fb, tex };
  }
  /** Free `target` (none: nothing); returns null, for `x = freeTarget(x)`. */
  function freeTarget(target) {
    if (!target) return null;
    stats.targetsFreed += 1;
    if (alive()) {
      try { gl().deleteFramebuffer(target.fb); } catch (_) {}
      try { gl().deleteTexture(target.tex); } catch (_) {}
    }
    return null;
  }

  return {
    makeTarget,
    freeTarget,
    /** A feedback pass's two frames. */
    freeHistory(pass) {
      if (!pass.hist) return;
      pass.hist.targets.forEach(freeTarget);
      pass.hist = null;
    },
    /** Palette look-up textures held now. */
    get lutCount() { return luts.size; },
    freeLuts() {
      if (alive()) for (const tex of luts.values()) { try { gl().deleteTexture(tex); } catch (_) {} }
      luts.clear();
    },
    /** Pass `pass`'s palette (its `palette` value) bound to FX_LUT_UNIT,
     *  made once per palette from the catalog row's lut(index). */
    bindLut(pass, values) {
      const g = gl();
      const index = Math.max(0, Math.round(Number(values.palette) || 0));
      const key = `${pass.id}:${index}`;
      let tex = luts.get(key);
      g.activeTexture(g.TEXTURE0 + FX_LUT_UNIT);
      if (!tex) {
        tex = g.createTexture();
        g.bindTexture(g.TEXTURE_2D, tex);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 256, 1, 0, g.RGBA, g.UNSIGNED_BYTE, pass.fx.lut(index));
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.REPEAT);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
        luts.set(key, tex);
        stats.lutsMade += 1;
      } else g.bindTexture(g.TEXTURE_2D, tex);
      g.activeTexture(g.TEXTURE0);
    },
    /** The quad every pass draws, drawn with program `made`. */
    drawQuad(made) {
      const g = gl();
      if (!quad) {
        quad = g.createBuffer();
        g.bindBuffer(g.ARRAY_BUFFER, quad);
        g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
      }
      g.bindBuffer(g.ARRAY_BUFFER, quad);
      if (made.position >= 0) {
        g.enableVertexAttribArray(made.position);
        g.vertexAttribPointer(made.position, 2, g.FLOAT, false, 0, 0);
      }
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
      stats.draws += 1;
    },
    freeQuad() {
      if (quad && alive()) { try { gl().deleteBuffer(quad); } catch (_) {} }
      quad = null;
    },
    /** The context was lost: the quad and the palettes went with it. */
    lost() {
      quad = null;
      luts.clear();
    },
  };
}
