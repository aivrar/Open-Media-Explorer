/**
 * One reusable Web Audio equalizer for the app's audio and video elements.
 * MediaElementSource nodes are permanent by platform contract, so this module
 * owns their complete lifetime and never creates a second node for an element.
 */

import {
  cloneEqCurve, DE_ESSER_MAX_HZ, DE_ESSER_MIN_HZ, DEFAULT_EQ_PASS_SLOPE, EQ_DEFAULT_Q, EQ_FILTER_Q, EQ_HPF_MIN_HZ, EQ_LPF_MAX_HZ,
  EQ_MAX_DB, EQ_MIN_DB, EQ_PASS_BUTTERWORTH_Q, EQ_PASS_BUTTERWORTH_Q_DB, EQ_PASS_FILTER_Q,
  EQ_PASS_FILTER_Q_DB, EQ_PASS_SLOPES, EQ_PASS_STAGE_COUNT,
  EQ_PREAMP_MAX_DB, EQ_PREAMP_MIN_DB, normalizeEqCurve,
} from './eq-curve.js';

export {
  DEFAULT_EQ_PASS_SLOPE, EQ_FILTER_Q, EQ_PASS_BUTTERWORTH_Q, EQ_PASS_BUTTERWORTH_Q_DB,
  EQ_PASS_FILTER_Q, EQ_PASS_FILTER_Q_DB, EQ_PASS_SLOPES, EQ_PASS_STAGE_COUNT,
} from './eq-curve.js';

export const EQ_FREQUENCIES = Object.freeze([31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
export const EQ_FILTER_TYPES = Object.freeze([
  'lowshelf', 'peaking', 'peaking', 'peaking', 'peaking',
  'peaking', 'peaking', 'peaking', 'peaking', 'highshelf',
]);
const COMPRESSOR_LOOKAHEAD_SECONDS = 0.006;
const IDLE_SUSPEND_MS = 3000;
const ACTIVE_MEDIA_EVENTS = ['play', 'playing'];
const IDLE_MEDIA_EVENTS = ['pause', 'ended', 'emptied'];
const SHELF_BANDS = [0, EQ_FREQUENCIES.length - 1];
export const EQ_SMOOTHING_SECONDS = 0.015;
export const EQ_SIGNAL_RMS_FLOOR = 1e-5;

/* The visual side tap (audio-signal.js reads it). A second AnalyserNode fed
   from the same point as the EQ analyser and connected to nothing, so it never
   changes what is heard or what verifySignal() measures. maxDecibels sits well
   above the default -30 so loud mastered music does not pin every bin at the
   top; minDecibels is low enough that quiet speech still registers. Smoothing
   is off here: consumers smooth over real time (dt), not per read. */
export const VISUAL_ANALYSER_SETTINGS = Object.freeze({
  fftSize: 2048,
  minDecibels: -85,
  maxDecibels: -15,
  smoothingTimeConstant: 0,
});

/* Where the visual tap listens (setVisualTapMode):
     'pre'   the graph's input, before the preamp, the pass filters and the EQ
             bands, so the user's EQ never colors the visuals (the default)
     'post'  the dry + wet sum, exactly what the EQ analyser hears
   The EQ analyser itself (graph.analyser: verifySignal, getAnalyserData) is
   always post-EQ, whichever is chosen. */
export const VISUAL_TAP_MODES = Object.freeze(['pre', 'post']);
export const DEFAULT_VISUAL_TAP_MODE = 'pre';

export function normalizeVisualTapMode(value) {
  return VISUAL_TAP_MODES.includes(value) ? value : DEFAULT_VISUAL_TAP_MODE;
}

function clamp(value, minimum, maximum) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(minimum, Math.min(maximum, number));
}

export function dbToGain(db) { return 10 ** (Number(db) / 20); }

function setImmediate(param, value, now = 0) {
  if (!param) return;
  if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(now);
  if (typeof param.setValueAtTime === 'function') param.setValueAtTime(value, now);
  else param.value = value;
}

function setSmooth(param, value, now = 0, seconds = EQ_SMOOTHING_SECONDS) {
  if (!param) return;
  if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(now);
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(value, now, seconds);
  } else {
    param.value = value;
  }
}

// Web Audio low/high-pass Q is in dB. Two Butterworth sections per
// branch give LR4 with matching phase and unity summed magnitude.
function connectDeEsser(context, source, output, now) {
  const dry = context.createGain();
  const wet = context.createGain();
  const compensation = context.createGain();
  const lowDelay = context.createDelay();
  const highDelay = context.createDelay();
  const compressor = context.createDynamicsCompressor();
  const branch = (type) => {
    const filters = [context.createBiquadFilter(), context.createBiquadFilter()];
    for (const filter of filters) {
      filter.type = type;
      configureParam(filter.Q, EQ_PASS_FILTER_Q_DB, now);
    }
    source.connect(filters[0]);
    filters[0].connect(filters[1]);
    return filters;
  };
  const low = branch('lowpass');
  const high = branch('highpass');
  // Match Blink's float-to-whole-sample lookahead and delay buffer limit.
  const rate = context.sampleRate;
  const frames = Math.min(1023, Math.floor(Math.fround(Math.fround(COMPRESSOR_LOOKAHEAD_SECONDS) * rate)));
  configureParam(lowDelay.delayTime, frames / rate, now);
  configureParam(highDelay.delayTime, frames / rate, now);
  configureParam(compressor.knee, 0, now);
  configureParam(compressor.attack, 0.002, now);
  configureParam(compressor.release, 0.05, now);
  // Recombine the same LR4 bands at every strength. A full-band dry signal
  // would cancel the phase-shifted wet signal during the gain transition.
  low[1].connect(lowDelay);
  high[1].connect(highDelay);
  high[1].connect(compressor);
  lowDelay.connect(output);
  highDelay.connect(dry);
  dry.connect(output);
  compressor.connect(compensation);
  compensation.connect(wet);
  wet.connect(output);
  return { dry, wet, low, high, lowDelay, highDelay, compressor, compensation };
}

// For a hard knee, the native compressor maps full scale to
// threshold * (1 - 1 / ratio) dB and applies its inverse gain ^ 0.6.
function inverseMakeupGain(threshold, ratio) {
  return dbToGain(0.6 * threshold * (1 - 1 / ratio));
}

function applyDeEsser(nodes, curve, sampleRate, now, setter) {
  if (!nodes) return;
  const maxFrequency = Math.min(DE_ESSER_MAX_HZ, sampleRate * 0.45);
  const active = curve.deEsser > 0 && !curve.bypassed && maxFrequency >= DE_ESSER_MIN_HZ;
  // A context below the supported frequency range uses unity recombination.
  const frequency = Math.min(curve.deEsserFreq, maxFrequency);
  // The same smoothing moves both high-band gains in lockstep.
  const amount = Math.max(1, curve.deEsser);
  const threshold = amount <= 50 ? -12 - 14 * (amount - 1) / 49 : -26 - 16 * (amount - 50) / 50;
  const ratio = amount <= 50 ? 3 + 5 * (amount - 1) / 49 : 8 + 6 * (amount - 50) / 50;
  for (const filter of [...nodes.low, ...nodes.high]) setter(filter.frequency, frequency, now);
  // These compressor parameters are k-rate. Update the corresponding
  // makeup gain at the same boundary to avoid transient high-band boosts.
  if ((active || nodes.amount == null) && nodes.amount !== amount) {
    nodes.amount = amount;
    setImmediate(nodes.compressor.threshold, clamp(threshold, -100, 0), now);
    setImmediate(nodes.compressor.ratio, clamp(ratio, 1, 20), now);
    setImmediate(nodes.compensation.gain, inverseMakeupGain(threshold, ratio), now);
  }
  setter(nodes.dry.gain, active ? 0 : 1, now);
  setter(nodes.wet.gain, active ? 1 : 0, now);
  nodes.active = active;
}

function defaultContextFactory() {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Context) {
    const error = new Error('Web Audio is unavailable in this Windows WebView.');
    error.code = 'AUDIO_CONTEXT_UNAVAILABLE';
    throw error;
  }
  return new Context({ latencyHint: 'interactive' });
}

function configureParam(param, value, now) {
  if (param) setImmediate(param, value, now);
}

function applyPassStages(stages, activeType, hz, slope, defaultHz, now, setter) {
  if (!Array.isArray(stages)) return;
  const qList = hz > 0
    ? (EQ_PASS_BUTTERWORTH_Q_DB[slope] || EQ_PASS_BUTTERWORTH_Q_DB[DEFAULT_EQ_PASS_SLOPE])
    : [];
  for (let index = 0; index < stages.length; index++) {
    const filter = stages[index];
    if (!filter) continue;
    if (index < qList.length) {
      const qDb = qList[index];
      if (filter.type !== activeType) {
        setImmediate(filter.frequency, hz, now);
        setImmediate(filter.Q, qDb, now);
        setImmediate(filter.gain, 0, now);
        filter.type = activeType;
      } else {
        setter(filter.frequency, hz, now);
        setter(filter.Q, qDb, now);
      }
    } else {
      if (filter.type !== 'peaking') filter.type = 'peaking';
      setImmediate(filter.gain, 0, now);
      setImmediate(filter.Q, 1, now);
      setImmediate(filter.frequency, defaultHz, now);
    }
  }
}

export class AudioEngine {
  constructor({ contextFactory = defaultContextFactory, onStatus = null, isPlaybackPending = () => false, getActiveElement = null } = {}) {
    this.contextFactory = contextFactory;
    this.isPlaybackPending = isPlaybackPending;
    this.getActiveElement = getActiveElement;
    this.onStatus = typeof onStatus === 'function' ? onStatus : null;
    this.context = null;
    this.graph = null;
    this.loudnessEnabled = false;
    this.sourceNodes = new Map();
    this.levellingNodes = new Map();
    this.visualTapMode = DEFAULT_VISUAL_TAP_MODE;
    this.curve = normalizeEqCurve(null);
    this.bypassed = this.curve.bypassed;
    this.state = 'idle';
    this.error = null;
    this.fatal = false;
    this.externalReason = '';
    this.idleTimer = null;
    this.suspending = null;
    this.resuming = null;
    this.onMediaIdle = () => this.updateIdle();
    this._report();
  }

  get loudnessAvailable() {
    return Boolean(this.graph?.night && !this.externalReason && this.state !== 'error'
      && (!this.getActiveElement || this.sourceNodes.get(this.getActiveElement())?.processed));
  }

  get loudnessEffective() {
    return this.loudnessEnabled && this.loudnessAvailable && this.isRunning() && this.sourceNodes.size > 0;
  }

  getStatus() {
    const external = Boolean(this.externalReason);
    return {
      state: external ? 'unavailable' : this.state,
      reason: external ? this.externalReason : (this.error?.message || ''),
      loudnessEnabled: this.loudnessEnabled,
      loudnessAvailable: this.loudnessAvailable,
      loudnessEffective: this.loudnessEffective,
      bypassed: this.bypassed,
      sourceCount: this.sourceNodes.size,
      contextState: this.context?.state || 'none',
      curve: cloneEqCurve(this.curve),
    };
  }

  _report() {
    const status = this.getStatus();
    try { this.onStatus?.(status); } catch (_) {}
    return status;
  }

  setExternalUnavailable(reason) {
    this.externalReason = String(reason || 'Equalizer processing is unavailable.');
    return this._report();
  }

  clearExternalUnavailable() {
    if (!this.externalReason) return this.getStatus();
    this.externalReason = '';
    return this._report();
  }

  isAttached(element) { return this.sourceNodes.has(element); }

  _ensureGraph() {
    if (this.graph) return true;
    if (this.fatal) return false;
    try {
      const context = this.contextFactory();
      if (!context) throw new Error('Web Audio context creation returned no context.');
      this.context = context;
      const now = context.currentTime || 0;
      const input = context.createGain();
      const dry = context.createGain();
      const preamp = context.createGain();
      // Peaking at 0 dB is a bit-transparent identity filter (0 dB, 0 deg phase)
      // while HPF/LPF stages are parked Off, switching to cascaded Butterworth
      // highpass/lowpass stages (12, 24, or 48 dB/oct brickwall) when active.
      const makePassStage = (defaultHz) => {
        const filter = context.createBiquadFilter();
        filter.type = 'peaking';
        configureParam(filter.frequency, defaultHz, now);
        configureParam(filter.Q, 1, now);
        configureParam(filter.gain, 0, now);
        return filter;
      };
      const highPassStages = Array.from({ length: EQ_PASS_STAGE_COUNT }, () => makePassStage(EQ_HPF_MIN_HZ));
      const lowPassStages = Array.from({ length: EQ_PASS_STAGE_COUNT }, () => makePassStage(EQ_LPF_MAX_HZ));
      const bands = EQ_FREQUENCIES.map((frequency, index) => {
        const filter = context.createBiquadFilter();
        filter.type = EQ_FILTER_TYPES[index];
        configureParam(filter.frequency, frequency, now);
        configureParam(filter.Q, EQ_DEFAULT_Q[index], now);
        configureParam(filter.gain, 0, now);
        return filter;
      });
      // Native shelves ignore Q. A bell at each shelf corner adds adjustable
      // resonance in the wet path, with unity gain at the original Q of 1.
      const shelfResonances = SHELF_BANDS.map((index) => {
        const filter = context.createBiquadFilter();
        filter.type = 'peaking';
        configureParam(filter.frequency, EQ_FREQUENCIES[index], now);
        return filter;
      });
      const compressor = context.createDynamicsCompressor?.();
      configureParam(compressor?.threshold, -3, now);
      configureParam(compressor?.knee, 0, now);
      configureParam(compressor?.ratio, 20, now);
      configureParam(compressor?.attack, 0.003, now);
      configureParam(compressor?.release, 0.25, now);
      const wet = context.createGain();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.1;

      input.connect(dry);
      input.connect(preamp);
      let previous = preamp;
      for (const filter of [...highPassStages, ...lowPassStages, ...bands, ...shelfResonances]) {
        previous.connect(filter);
        previous = filter;
      }
      const deEsser = compressor && context.createDelay
        ? connectDeEsser(context, previous, compressor, now) : null;
      if (compressor && !deEsser) previous.connect(compressor);
      (compressor || previous).connect(wet);
      dry.connect(analyser);
      wet.connect(analyser);
      let night;
      if (compressor && context.createDelay) {
        const nightCompressor = context.createDynamicsCompressor();
        for (const [key, value] of Object.entries({ threshold: -24, knee: 18, ratio: 4, attack: 0.008, release: 0.22 })) {
          configureParam(nightCompressor[key], value, now);
        }
        // Both branches stay primed. Apply their gain envelopes after the
        // matched delays so they also change at the same output sample.
        const delay = context.createDelay();
        configureParam(delay.delayTime, COMPRESSOR_LOOKAHEAD_SECONDS, now);
        night = { dry: context.createGain(), wet: context.createGain(), compressor: nightCompressor, delay };
        analyser.connect(delay);
        delay.connect(night.dry);
        analyser.connect(nightCompressor);
        nightCompressor.connect(night.wet);
        night.dry.connect(context.destination);
        night.wet.connect(context.destination);
      } else {
        analyser.connect(context.destination);
      }

      this.graph = {
        input,
        dry,
        preamp,
        highPass: highPassStages[0],
        lowPass: lowPassStages[0],
        highPassStages,
        lowPassStages,
        bands,
        shelfResonances,
        deEsser,
        compressor,
        wet,
        analyser,
        night,
      };
      this.state = context.state === 'running' ? 'ready' : 'suspended';
      this.error = null;
      this._applyParameters(true);
      this.setLoudnessEnabled(this.loudnessEnabled, { immediate: true });
      this._report();
      return true;
    } catch (error) {
      this.error = error instanceof Error ? error : new Error(String(error));
      this.state = error?.code === 'AUDIO_CONTEXT_UNAVAILABLE' ? 'unavailable' : 'error';
      this.fatal = true;
      this._report();
      return false;
    }
  }

  isRunning() { return this.context?.state === 'running' && !this.suspending; }

  _canSuspend() {
    if (!this.isRunning() || this.resuming || this.isPlaybackPending()) return false;
    // Waiting for data leaves paused false. It still counts as playback.
    for (const element of this.sourceNodes.keys()) {
      if (!element.paused && !element.ended) return false;
    }
    return true;
  }

  _cancelIdleSuspend() {
    if (this.idleTimer === null) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  updateIdle() {
    if (typeof this.context?.suspend !== 'function' || !this._canSuspend()) {
      this._cancelIdleSuspend();
      return;
    }
    if (this.idleTimer === null) {
      this.idleTimer = setTimeout(() => {
        this.idleTimer = null;
        if (this._canSuspend()) void this._suspend();
      }, IDLE_SUSPEND_MS);
    }
  }

  async _suspend() {
    const context = this.context;
    try {
      this.suspending = context.suspend();
      await this.suspending;
      if (this.context === context && context.state === 'suspended') {
        this.state = 'suspended';
        this.releaseVisualTap();
        this._report();
      }
    } catch (_) {
      // A refused suspension leaves playback available.
    } finally {
      if (this.context === context) this.suspending = null;
    }
  }

  async resume({ create = false } = {}) {
    if (!this.context && create && !this._ensureGraph()) return false;
    if (!this.context) return true;
    if (this.isRunning() && !this.resuming) {
      this.updateIdle();
      if (this.state !== 'ready' || this.error) {
        this.state = 'ready';
        this.error = null;
        this._report();
      }
      return true;
    }
    this._cancelIdleSuspend();
    const operation = this.resuming ??= this._resume(this.context);
    try {
      return await operation;
    } finally {
      if (this.resuming === operation) {
        this.resuming = null;
        this.updateIdle();
      }
    }
  }

  async _resume(context) {
    // A Play at the idle deadline must win over an in-flight suspension.
    if (this.suspending) {
      try { await this.suspending; } catch (_) {}
    }
    if (this.context !== context) return false;
    if (context.state === 'closed') {
      this.error = new Error('The Web Audio context is closed. Restart World Media to use EQ.');
      this.state = 'error';
      this.fatal = true;
      this._report();
      return false;
    }
    try {
      if (context.state !== 'running' && typeof context.resume === 'function') {
        // currentTime stopped with any unfinished automation. Commit its
        // targets before the graph renders again.
        this._applyParameters(true);
        this.setLoudnessEnabled(this.loudnessEnabled, { immediate: true });
        for (const { gain, target } of this.levellingNodes.values()) {
          setImmediate(gain, target, context.currentTime || 0);
        }
        await context.resume();
      }
      if (this.context !== context) return false;
      if (context.state !== 'running') {
        throw new Error('Windows did not allow the equalizer audio context to resume.');
      }
      this.state = 'ready';
      this.error = null;
      this._report();
      return true;
    } catch (error) {
      if (this.context !== context) return false;
      this.error = error instanceof Error ? error : new Error(String(error));
      this.state = 'suspended';
      this._report();
      return false;
    }
  }

  applyCurve(value, { immediate = false } = {}) {
    this.curve = normalizeEqCurve(value);
    this.bypassed = this.curve.bypassed;
    if (this.graph) this._applyParameters(immediate);
    this._report();
    return this.getStatus();
  }

  setBypassed(value, { immediate = false } = {}) {
    this.bypassed = Boolean(value);
    this.curve = { ...this.curve, bypassed: this.bypassed };
    if (this.graph) this._applyParameters(immediate);
    this._report();
    return this.getStatus();
  }

  _applyParameters(immediate = false) {
    if (!this.graph || !this.context) return;
    const setter = immediate || !this.isRunning() ? setImmediate : setSmooth;
    const now = this.context.currentTime || 0;
    const preampDb = clamp(this.curve.preamp, EQ_PREAMP_MIN_DB, EQ_PREAMP_MAX_DB);
    setter(this.graph.preamp.gain, dbToGain(preampDb), now);
    applyPassStages(this.graph.highPassStages, 'highpass', this.curve.highPassHz, this.curve.passSlope, EQ_HPF_MIN_HZ, now, setter);
    applyPassStages(this.graph.lowPassStages, 'lowpass', this.curve.lowPassHz, this.curve.passSlope, EQ_LPF_MAX_HZ, now, setter);
    this.graph.bands.forEach((filter, index) => {
      setter(filter.gain, clamp(this.curve.bands[index], EQ_MIN_DB, EQ_MAX_DB), now);
      if (EQ_FILTER_TYPES[index] === 'peaking') setter(filter.Q, this.curve.q[index], now);
    });
    this.graph.shelfResonances.forEach((filter, shelf) => {
      const index = SHELF_BANDS[shelf];
      const q = this.curve.q[index];
      setter(filter.Q, q, now);
      setter(filter.gain, shelfResonanceGain(this.curve.bands[index], q), now);
    });
    applyDeEsser(this.graph.deEsser, this.curve, this.context.sampleRate, now, setter);
    setter(this.graph.dry.gain, this.bypassed ? 1 : 0, now);
    setter(this.graph.wet.gain, this.bypassed ? 0 : 1, now);
  }

  getDeEsserReductionDb() {
    if (!this.curve.deEsser || this.bypassed || this.externalReason || !this.isRunning()) return 0;
    const nodes = this.graph?.deEsser;
    const reduction = nodes?.compressor.reduction;
    return nodes?.active && Number.isFinite(reduction) ? Math.max(0, -reduction) : 0;
  }

  setLoudnessEnabled(enabled, { immediate = false } = {}) {
    this.loudnessEnabled = Boolean(enabled);
    const { graph, context } = this;
    if (!graph?.night) return this._report();
    const now = context.currentTime;
    const set = immediate || !this.isRunning() ? setImmediate : setSmooth;
    set(graph.night.dry.gain, enabled ? 0 : 1, now);
    set(graph.night.wet.gain, enabled ? dbToGain(3) : 0, now);
    return this._report();
  }

  setLevellingGain(element, value, { rampSeconds = 0 } = {}) {
    const level = this.levellingNodes.get(element);
    if (!level) return;
    level.target = value;
    const param = level.gain;
    const now = this.context.currentTime || 0;
    if (!rampSeconds || !this.isRunning() || typeof param.linearRampToValueAtTime !== 'function') {
      setImmediate(param, value, now);
      return;
    }
    // Read the current gain before cancelling an in-progress ramp.
    setImmediate(param, param.value, now);
    param.linearRampToValueAtTime(value, now + rampSeconds);
  }

  async attachElement(element, { curve = this.curve, levelledInput = false } = {}) {
    if (!element) return { processed: false, attached: false, reason: 'No media element was provided.' };
    this.clearExternalUnavailable();
    this.applyCurve(curve, { immediate: !this.graph });
    if (!this._ensureGraph()) {
      return { processed: false, attached: false, reason: this.getStatus().reason };
    }
    if (!await this.resume()) {
      return { processed: false, attached: false, reason: this.getStatus().reason };
    }
    return this.connectElement(element, levelledInput);
  }

  _trackElement(element, source, processed = true) {
    const onActive = () => {
      if (element.paused || element.ended) return;
      this._cancelIdleSuspend();
      if (!this.isRunning()) {
        const context = this.context;
        this.resume().then((ready) => {
          if (!ready && this.context === context && !this.isRunning() && !element.paused && !element.ended) {
            element.pause();
          }
        });
      }
    };
    this.sourceNodes.set(element, { source, onActive, processed });
    for (const name of ACTIVE_MEDIA_EVENTS) element.addEventListener?.(name, onActive);
    for (const name of IDLE_MEDIA_EVENTS) element.addEventListener?.(name, this.onMediaIdle);
    this.updateIdle();
  }

  // Standby preparation uses the running graph without changing the sounding track's EQ.
  connectElement(element, levelledInput) {
    const existing = this.sourceNodes.get(element);
    if (existing) {
      if (!existing.processed) return { processed: false, attached: true, sourceCreated: false };
      this.error = null;
      this.state = 'ready';
      this._report();
      return { processed: true, attached: true, sourceCreated: false };
    }
    let source = null;
    try {
      source = this.context.createMediaElementSource(element);
      if (levelledInput) {
        const gain = this.context.createGain();
        gain.connect(this.graph.input);
        source.connect(gain);
        this.levellingNodes.set(element, { gain: gain.gain, target: 1 });
      } else source.connect(this.graph.input);
      this._trackElement(element, source);
      this.error = null;
      this.state = 'ready';
      this._report();
      return { processed: true, attached: true, sourceCreated: true };
    } catch (error) {
      // If node creation succeeded but graph connection failed, keep the media
      // audible through the context destination rather than leaving it silent.
      if (source) {
        try {
          source.connect(this.context.destination);
          this._trackElement(element, source, false);
        } catch (_) {}
      }
      this.error = error instanceof Error ? error : new Error(String(error));
      this.state = 'error';
      this._report();
      return {
        processed: false, attached: Boolean(source), sourceCreated: Boolean(source),
        reason: this.error.message,
      };
    }
  }

  getAnalyserData(target = null) {
    if (!this.graph?.analyser) return null;
    const data = target || new Float32Array(this.graph.analyser.fftSize || 2048);
    if (this.isRunning()) this.graph.analyser.getFloatTimeDomainData(data);
    else data.fill(0);
    return data;
  }

  signalRms() {
    const data = this.getAnalyserData();
    if (!data?.length) return 0;
    let sum = 0;
    for (const sample of data) sum += sample * sample;
    return Math.sqrt(sum / data.length);
  }

  async verifySignal(element, {
    isCurrent = () => true,
    attempts = 24,
    intervalMs = 250,
    minimumRms = EQ_SIGNAL_RMS_FLOOR,
    sleepImpl = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  } = {}) {
    if (!this.isAttached(element) || !this.graph?.analyser) return null;
    if (!isCurrent() || element.paused || element.ended || element.muted || Number(element.volume) === 0) return null;
    // A live stream can spend long enough buffering for Windows/WebView2 to
    // suspend an otherwise valid context. Resume at the point media is really
    // playing so buffering is not misreported as a broken EQ signal.
    if (!await this.resume()) return null;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (!isCurrent() || element.paused || element.ended) return null;
      if (element.muted || Number(element.volume) === 0) return null;
      if (this.context?.state !== 'running' && !await this.resume()) return null;
      if (this.signalRms() >= minimumRms) return true;
      if (attempt + 1 < attempts) await sleepImpl(intervalMs);
    }
    // Silence is media evidence, not an equalizer-engine failure. Live HLS can
    // legitimately begin with silent segments, switch audio renditions late,
    // or carry no audio track at all. Keep the attached/running graph ready and
    // let the player decide whether silence is actionable for that media kind.
    return false;
  }

  getFrequencyResponse(frequencies) {
    return computeEqResponseDb(this.curve, frequencies, this.context?.sampleRate || 48000);
  }

  /** The visual side tap for `element`, or null. Only an existing graph with a
   *  running context and this element attached qualifies: this never creates
   *  the context or the graph and never resumes a suspended context (that stays
   *  tied to the user's Play gesture). The tap is made on first use and stays
   *  until releaseVisualTap(). */
  visualTapFor(element) {
    if (!element || !this.graph || !this.context || this.fatal || this.externalReason) return null;
    if (this.state !== 'ready' || !this.isRunning() || !this.isAttached(element)) return null;
    if (this.graph.visual) return this.graph.visual;
    let tap = null;
    const connected = [];
    try {
      tap = this.context.createAnalyser();
      tap.fftSize = VISUAL_ANALYSER_SETTINGS.fftSize;
      // min first: each assignment must keep min < max (defaults -100 / -30).
      tap.minDecibels = VISUAL_ANALYSER_SETTINGS.minDecibels;
      tap.maxDecibels = VISUAL_ANALYSER_SETTINGS.maxDecibels;
      tap.smoothingTimeConstant = VISUAL_ANALYSER_SETTINGS.smoothingTimeConstant;
      // Pre-EQ: the input; post-EQ: fed exactly like the EQ analyser (dry +
      // wet sum). No output connection either way.
      const from = this.visualTapMode === 'post' ? [this.graph.dry, this.graph.wet] : [this.graph.input];
      for (const node of from) {
        node.connect(tap);
        connected.push(node);
      }
      this.graph.visual = tap;
      this.graph.visualFrom = from;
      return tap;
    } catch (_) {
      if (tap) {
        for (const node of connected) {
          try { node.disconnect(tap); } catch (__) {}
        }
      }
      return null;
    }
  }

  /** Disconnect the visual tap (meter off, paused, window hidden), so the audio
   *  thread no longer feeds it. A later visualTapFor() makes a new one. */
  releaseVisualTap() {
    const tap = this.graph?.visual;
    if (!tap) return;
    const from = this.graph.visualFrom || [this.graph.dry, this.graph.wet];
    this.graph.visual = null;
    this.graph.visualFrom = null;
    for (const node of from) {
      try { node.disconnect(tap); } catch (_) {}
    }
  }

  /** Where the visual tap listens: 'pre' (before the preamp and EQ, the
   *  default) or 'post' (after them, like the EQ analyser). A change lets go
   *  of the current tap; the next visualTapFor() makes one at the new point
   *  (a new node, so audio-signal.js counts a gap: tapVersion). */
  setVisualTapMode(mode) {
    const next = normalizeVisualTapMode(mode);
    if (next === this.visualTapMode) return next;
    this.visualTapMode = next;
    this.releaseVisualTap();
    return next;
  }

  getVisualTapMode() { return this.visualTapMode; }

  async destroy() {
    this._cancelIdleSuspend();
    this.releaseVisualTap();
    for (const [element, { source, onActive }] of this.sourceNodes) {
      for (const name of ACTIVE_MEDIA_EVENTS) element.removeEventListener?.(name, onActive);
      for (const name of IDLE_MEDIA_EVENTS) element.removeEventListener?.(name, this.onMediaIdle);
      try { source.disconnect(); } catch (_) {}
    }
    this.sourceNodes.clear();
    this.levellingNodes.clear();
    const context = this.context;
    this.context = null;
    this.graph = null;
    this.suspending = this.resuming = null;
    if (context && context.state !== 'closed' && typeof context.close === 'function') {
      try { await context.close(); } catch (_) {}
    }
    this.state = 'idle';
    this.error = null;
    this.fatal = false;
    this.externalReason = '';
    this._report();
  }
}

export function createAudioEngine(options) { return new AudioEngine(options); }

function shelfResonanceGain(gain, q) {
  return q === 1 ? 0 : gain * (q - 1) / (q + 1);
}

function biquadCoefficients(type, frequency, gainDb, sampleRate, q = EQ_FILTER_Q) {
  const nyquistSafe = Math.max(1, Math.min(sampleRate * 0.499, frequency));
  const w0 = 2 * Math.PI * nyquistSafe / sampleRate;
  const cosine = Math.cos(w0);
  const sine = Math.sin(w0);
  const A = 10 ** (gainDb / 40);
  let b0; let b1; let b2; let a0; let a1; let a2;
  if (type === 'highpass' || type === 'lowpass') {
    const alpha = sine / (2 * q);
    if (type === 'highpass') {
      b0 = (1 + cosine) / 2; b1 = -(1 + cosine); b2 = (1 + cosine) / 2;
    } else {
      b0 = (1 - cosine) / 2; b1 = 1 - cosine; b2 = (1 - cosine) / 2;
    }
    a0 = 1 + alpha; a1 = -2 * cosine; a2 = 1 - alpha;
  } else if (type === 'peaking') {
    const alpha = sine / (2 * q);
    b0 = 1 + alpha * A; b1 = -2 * cosine; b2 = 1 - alpha * A;
    a0 = 1 + alpha / A; a1 = -2 * cosine; a2 = 1 - alpha / A;
  } else {
    const alpha = sine / 2 * Math.sqrt(2);
    const beta = 2 * Math.sqrt(A) * alpha;
    if (type === 'lowshelf') {
      b0 = A * ((A + 1) - (A - 1) * cosine + beta);
      b1 = 2 * A * ((A - 1) - (A + 1) * cosine);
      b2 = A * ((A + 1) - (A - 1) * cosine - beta);
      a0 = (A + 1) + (A - 1) * cosine + beta;
      a1 = -2 * ((A - 1) + (A + 1) * cosine);
      a2 = (A + 1) + (A - 1) * cosine - beta;
    } else {
      b0 = A * ((A + 1) + (A - 1) * cosine + beta);
      b1 = -2 * A * ((A - 1) + (A + 1) * cosine);
      b2 = A * ((A + 1) + (A - 1) * cosine - beta);
      a0 = (A + 1) - (A - 1) * cosine + beta;
      a1 = 2 * ((A - 1) - (A + 1) * cosine);
      a2 = (A + 1) - (A - 1) * cosine - beta;
    }
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function coefficientMagnitude(coefficients, frequency, sampleRate) {
  const w = 2 * Math.PI * Math.max(0, Math.min(sampleRate * 0.499, frequency)) / sampleRate;
  const c1 = Math.cos(w); const s1 = -Math.sin(w);
  const c2 = Math.cos(2 * w); const s2 = -Math.sin(2 * w);
  const nr = coefficients.b0 + coefficients.b1 * c1 + coefficients.b2 * c2;
  const ni = coefficients.b1 * s1 + coefficients.b2 * s2;
  const dr = 1 + coefficients.a1 * c1 + coefficients.a2 * c2;
  const di = coefficients.a1 * s1 + coefficients.a2 * s2;
  return Math.sqrt((nr * nr + ni * ni) / Math.max(1e-24, dr * dr + di * di));
}

export function computeEqResponseDb(value, frequencies, sampleRate = 48000) {
  const curve = normalizeEqCurve(value);
  const targets = Array.from(frequencies || [], (frequency) => Number(frequency));
  if (curve.bypassed) return Float32Array.from(targets, () => 0);
  const filters = [];
  const passQList = EQ_PASS_BUTTERWORTH_Q[curve.passSlope] || EQ_PASS_BUTTERWORTH_Q[DEFAULT_EQ_PASS_SLOPE];
  if (curve.highPassHz > 0) {
    for (const q of passQList) {
      filters.push(biquadCoefficients('highpass', curve.highPassHz, 0, sampleRate, q));
    }
  }
  if (curve.lowPassHz > 0) {
    for (const q of passQList) {
      filters.push(biquadCoefficients('lowpass', curve.lowPassHz, 0, sampleRate, q));
    }
  }
  for (let index = 0; index < EQ_FREQUENCIES.length; index++) {
    filters.push(biquadCoefficients(
      EQ_FILTER_TYPES[index], EQ_FREQUENCIES[index], curve.bands[index], sampleRate, curve.q[index],
    ));
  }
  for (const index of SHELF_BANDS) {
    const gain = shelfResonanceGain(curve.bands[index], curve.q[index]);
    if (gain) filters.push(biquadCoefficients('peaking', EQ_FREQUENCIES[index], gain, sampleRate, curve.q[index]));
  }
  const preamp = dbToGain(curve.preamp);
  return Float32Array.from(targets, (target) => {
    let magnitude = preamp;
    for (const filter of filters) magnitude *= coefficientMagnitude(filter, target, sampleRate);
    return 20 * Math.log10(Math.max(1e-12, magnitude));
  });
}
