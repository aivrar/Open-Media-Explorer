/**
 * The effect programs of the post effects stage (moved out of fx-chain.js).
 * Compiled without waiting where the context can (KHR_parallel_shader_
 * compile, as scene-renderer.js): the link is only looked at once the driver
 * says it has finished, polled once a frame, and a pass joins the chain when
 * its program is ready; the picture is drawn without it meanwhile. Without
 * the extension the status is read at once (a driver without it compiles
 * before returning anyway). The chain's programs and at most
 * FX_PROGRAM_CACHE others (most recently used) are kept; the rest are
 * deleted with their shaders, never one in use or still linking. Its names
 * are exported by fx-chain.js as before.
 */

/** Compiled effect programs kept for effects no longer in the chain (most
 *  recently used first), so switching one off and on again does not compile
 *  it again; the rest are deleted with their shaders. */
export const FX_PROGRAM_CACHE = 6;

/** Vertex shader of every pass (post-process.js getVertexSrc). */
export function fxVertex(mode) {
  return mode === 'webgl2'
    ? '#version 300 es\nin vec2 a_position;\nout vec2 v_uv;\nvoid main(){v_uv=a_position*0.5+0.5;gl_Position=vec4(a_position,0.0,1.0);}'
    : 'attribute vec2 a_position;\nvarying vec2 v_uv;\nvoid main(){v_uv=a_position*0.5+0.5;gl_Position=vec4(a_position,0.0,1.0);}';
}

/** A pass's fragment shader for the context (post-process.js adaptFrag). */
export function fxFragment(src, mode) {
  if (mode === 'webgl2') {
    const text = src.replace(/\btexture2D\b/g, 'texture').replace(/\bgl_FragColor\b/g, 'fragColor');
    return `#version 300 es\nprecision highp float;\nin vec2 v_uv;\nout vec4 fragColor;\n${text}`;
  }
  return `precision highp float;\nvarying vec2 v_uv;\n${src}`;
}

/**
 * The programs by key. `gl()`: the context now; `mode`: 'webgl2' or not;
 * `alive()`: the context can be used; `stats`: the chain's (compiles,
 * failed, programs, programsDeleted, polls); `internal(key)`: a helper
 * program of the chain's own (never counted or evicted); `changed()`: a
 * program was asked for (the chain lists its drawn passes again);
 * `linked(entry)`: a link finished while polling, before the next one is
 * looked at.
 */
export function createFxPrograms({
  gl, mode, alive, stats, internal, changed, linked,
}) {
  // key -> { state: 'linking' | 'ready' | 'failed', program, vs, fs,
  //          position, locations, used }
  const programs = new Map();
  const linking = []; // entries still linking (each has its key)
  let useTick = 0;
  let parallel; // KHR_parallel_shader_compile of the context (null: none); undefined: not asked yet

  function parallelExtension() {
    if (parallel === undefined) {
      try { parallel = gl().getExtension('KHR_parallel_shader_compile') || null; } catch (_) { parallel = null; }
    }
    return parallel;
  }
  function countPrograms() {
    let held = 0;
    for (const entry of programs.values()) if (!internal(entry.key) && entry.state !== 'failed') held += 1;
    stats.programs = held;
  }
  function dropEntry(entry, deleteObjects = alive()) {
    if (deleteObjects) {
      const context = gl();
      try { if (entry.program) context.deleteProgram(entry.program); } catch (_) {}
      try { if (entry.vs) context.deleteShader(entry.vs); } catch (_) {}
      try { if (entry.fs) context.deleteShader(entry.fs); } catch (_) {}
    }
    entry.program = null;
    entry.vs = null;
    entry.fs = null;
    entry.locations?.clear();
    entry.locations = null;
  }
  /** Read a finished link: ready, or failed (and deleted). */
  function settle(key, entry) {
    const g = gl();
    const ok = g.getShaderParameter(entry.vs, g.COMPILE_STATUS) && g.getShaderParameter(entry.fs, g.COMPILE_STATUS)
      && g.getProgramParameter(entry.program, g.LINK_STATUS);
    if (ok) {
      entry.state = 'ready';
      entry.position = g.getAttribLocation(entry.program, 'a_position');
      entry.locations = new Map();
      return;
    }
    if (!g.isContextLost?.()) console.error(`visualizer: FX ${key} did not compile:`, g.getShaderInfoLog(entry.fs) || g.getProgramInfoLog(entry.program));
    dropEntry(entry);
    entry.state = 'failed';
    stats.failed += 1;
  }
  /** Start compiling `src` under `key` (once); returns its entry. */
  function start(key, src, completeNow = false) {
    if (programs.has(key)) return programs.get(key);
    const g = gl();
    stats.compiles += 1;
    const entry = {
      key, state: 'linking', program: null, vs: null, fs: null, position: -1, locations: null, used: useTick,
    };
    programs.set(key, entry);
    changed();
    try {
      entry.vs = g.createShader(g.VERTEX_SHADER);
      g.shaderSource(entry.vs, fxVertex(mode));
      g.compileShader(entry.vs);
      entry.fs = g.createShader(g.FRAGMENT_SHADER);
      g.shaderSource(entry.fs, fxFragment(src, mode));
      g.compileShader(entry.fs);
      entry.program = g.createProgram();
      g.attachShader(entry.program, entry.vs);
      g.attachShader(entry.program, entry.fs);
      g.linkProgram(entry.program);
      if (completeNow || !parallelExtension()) settle(key, entry);
      else linking.push(entry);
    } catch (error) {
      console.error(`visualizer: FX ${key} did not compile:`, error);
      dropEntry(entry);
      entry.state = 'failed';
      stats.failed += 1;
    }
    countPrograms();
    return entry;
  }
  function location(made, name) {
    if (!made.locations.has(name)) made.locations.set(name, gl().getUniformLocation(made.program, name));
    return made.locations.get(name);
  }

  return {
    programs,
    linking,
    start,
    location,
    /** A new round of passes asked for: the tick their programs are marked with. */
    nextTick() { useTick += 1; return useTick; },
    /** Effect programs still linking. */
    get linkingCount() {
      let count = 0;
      for (const entry of linking) if (!internal(entry.key) && entry.state === 'linking') count += 1;
      return count;
    },
    /** Look at the programs still linking (cheap: one query each); true
     *  when one finished. */
    pollLinks() {
      if (!linking.length) return false;
      const ext = parallelExtension();
      if (!ext || !alive()) return false;
      stats.polls += 1;
      let done = false;
      for (let index = linking.length - 1; index >= 0; index -= 1) {
        const entry = linking[index];
        if (entry.state !== 'linking') { linking.splice(index, 1); continue; }
        let finished = true;
        try { finished = gl().getProgramParameter(entry.program, ext.COMPLETION_STATUS_KHR) !== false; } catch (_) {}
        if (!finished) continue;
        linking.splice(index, 1);
        settle(entry.key, entry);
        linked(entry);
        done = true;
      }
      return done;
    },
    /** Keep the chain's programs (`inChain`: their keys) and at most
     *  FX_PROGRAM_CACHE others (most recently used); delete the rest.
     *  Never one in use or still linking. */
    evict(inChain) {
      const spare = [];
      for (const [key, entry] of programs) {
        if (internal(key) || inChain.has(key) || entry.state === 'linking') continue;
        if (entry.state === 'failed') continue; // nothing held; kept so it is not tried again
        spare.push([key, entry]);
      }
      spare.sort((a, b) => b[1].used - a[1].used);
      for (const [key, entry] of spare.slice(FX_PROGRAM_CACHE)) {
        dropEntry(entry);
        programs.delete(key);
        stats.programsDeleted += 1;
      }
      countPrograms();
    },
    countPrograms,
    /** The ready program for `key`, or null (still linking, or failed). */
    ready(key, src) {
      const entry = start(key, src);
      return entry.state === 'ready' ? entry : null;
    },
    /** Eviction skips pending links. Explicit free waits for a GPU overlay's
     *  link status before deleting it, since the context may stay in use. */
    drop(key, complete = false) {
      const entry = programs.get(key);
      if (!entry) return false;
      if (entry.state === 'linking') {
        if (!complete) return false;
        if (alive()) gl().getProgramParameter(entry.program, gl().LINK_STATUS);
        const index = linking.indexOf(entry);
        if (index >= 0) linking.splice(index, 1);
      }
      dropEntry(entry); programs.delete(key); return true;
    },
    set1f(made, name, value) {
      const at = location(made, name);
      if (at !== null && at !== undefined) gl().uniform1f(at, value);
    },
    set1i(made, name, value) {
      const at = location(made, name);
      if (at !== null && at !== undefined) gl().uniform1i(at, value);
    },
    /** The context was lost: every program went with it (nothing deleted). */
    lost() {
      for (const entry of programs.values()) dropEntry(entry, false);
      programs.clear();
      linking.length = 0;
      parallel = undefined;
      countPrograms();
    },
    /** Every program that is not still linking deleted (counted when it
     *  held something); pending links are released with the context. */
    destroy() {
      for (const entry of programs.values()) {
        if (entry.state === 'linking') continue;
        if (entry.program || entry.vs || entry.fs) stats.programsDeleted += 1;
        dropEntry(entry);
      }
      programs.clear();
      linking.length = 0;
      countPrograms();
    },
  };
}
