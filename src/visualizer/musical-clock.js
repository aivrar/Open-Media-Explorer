/**
 * The musical clock: tempo, beat phase, downbeat (Beat 1 of 4) and phrase
 * (bar 1 of 4, 8 and 16), from the music features (music-features.js),
 * one frame at a time.
 *
 * Tempo, every EVAL_S (offset EVAL_OFFSET_S): the combined onset, sub and
 * body flux rings (60 Hz grid) are autocorrelated up to MAX_LAG cells; a comb
 * score over MIN_BPM..MAX_BPM in BPM_STEP steps, sum w_m acf(m P) with
 * COMB_WEIGHTS; the octave is picked among {T/2, T, 2T, 2T/3, 3T/2} (of
 * the comb's two best peaks) by
 *   prior(T) (comb(T) + SUB_TERM acfSub(P)
 *     + BACKBEAT_TERM (acfSnare(2P) - BACKBEAT_SUB acfSnare(P)))
 * with a log-Gaussian prior at PRIOR_BPM (PRIOR_OCTAVES wide). The snare
 * signal is body flux beyond the kick's sub flux where the air rises with it.
 * (Tuned from the starting values comb prior + 0.35 acfSub + 0.25 (acfBody(2P)
 * - 0.5 acfBody(P)), sigma 0.55: see PRIOR_OCTAVES.) The estimate is then
 * refined to a fraction of a cell from the autocorrelation's peaks. Locking
 * needs ACQUIRE_EVALS agreeing evaluations and a pulse: the onsets must fold
 * sharply at the tempo (FOLD_MIN; speech and pads do not). A tempo at a
 * related ratio must win by OCTAVE_WIN for OCTAVE_EVALS evaluations to take
 * over (in the first SETTLE_S after a lock, just win for SETTLE_EVALS); an
 * unrelated one needs NEW_TEMPO_EVALS agreeing evaluations.
 *
 * Phase: the last FOLD_S of sub, snare and air flux (weights FOLD_WEIGHTS)
 * folded at the period, the peak found by parabolic interpolation, moved
 * back by ANALYSER_LATENCY_S. A phase-locked loop moves `beats` on by
 * dt bpm / 60 plus a correction of at most PLL_MAX_SHARE of that step, and
 * trims the period by at most TRIM_MAX an evaluation (towards the estimate
 * when it is off by more than HOLD_SHARE, else from the phase error's pace,
 * FREQ_GAIN): `beats` never goes back (the flash limiter's beat clock relies
 * on that).
 *
 * Downbeat: at each beat's close, z-scores over the last CUE_BEATS beats
 * (clipped 0..3) of kick, snare, spectral novelty and a bass-note change
 * feed four leaky accumulators (one per possible Beat 1; half-life
 * DOWNBEAT_HALF_LIFE_BARS) by the cue table. Beat 1 moves only when another
 * accumulator beats SWITCH_FACTOR x the current + SWITCH_MARGIN for
 * SWITCH_BARS bars running, never while coasting (for the first ACQUIRE_BARS
 * bars after a lock it follows the best at once); a move relabels the beats,
 * it never moves the clock. The snare cue is the snare signal above.
 *
 * Phrase: each bar's novelty (12-band distance, level change, kick presence
 * change) accumulates into H4, H8 and H16 by bar (half-life
 * PHRASE_HALF_LIFE_BARS); nested pick with PHRASE_WIN hysteresis.
 *
 * States: 'searching' (no tempo yet), 'locked', 'coasting' (the pulse has
 * gone, as in a drumless breakdown: tempo and phase run on, the downbeat and
 * phrase accumulators are frozen, for up to COAST_BARS bars).
 *
 * Manual tempo (Tap, /2, x2: setManualTempo): the tempo is the one given
 * (MANUAL_MIN_BPM..MANUAL_MAX_BPM), the clock is locked on it and no tempo
 * evaluation runs until clearManualTempo() (Auto); a soft or hard reset
 * keeps it. alignBeat() pulls the phase to a beat now (a tap), forward at
 * once or back gently (MANUAL_PLL_SHARE: `beats` still never goes back);
 * snapDownbeat() also makes that beat Beat 1 and holds it there.
 *
 * Output delay (setOutputDelay): the speakers play the sound this long after
 * the analyser hears it (the audio output's own latency and the user's
 * offset for Bluetooth or a far speaker), so the beat grid is placed that
 * much later. 0 (the default) keeps ANALYSER_LATENCY_S alone.
 *
 * Nothing is allocated per frame.
 */

import {
  GRID_HZ, SPEC_BANDS, readRing,
} from './music-features.js';

export const EVAL_S = 0.5;
export const EVAL_OFFSET_S = 0.25;
export const MAX_LAG = 288;
export const ACF_CELLS = 480;
export const MIN_CELLS = 300;
/** After the first lock, for this long an octave change needs only to win
 *  (SETTLE_EVALS evaluations running): the first estimate had little to go on. */
export const SETTLE_S = 8;
export const SETTLE_EVALS = 2;
export const MIN_BPM = 55;
export const MAX_BPM = 215;
export const BPM_STEP = 0.5;
export const COMB_WEIGHTS = Object.freeze([1, 0.8, 0.6, 0.5]);
export const PRIOR_BPM = 125;
/** (Fable's starting value was 0.55: on the synthetic grooves it halved or
 *  doubled 72 of 168 tempos from 60 to 200 BPM; 0.8 with the backbeat term
 *  below misses 2, both at 193 BPM and over.) */
export const PRIOR_OCTAVES = 0.8;
export const SUB_TERM = 0.35;
/** The backbeat term: BACKBEAT_TERM (acfSnare(2P) - BACKBEAT_SUB acfSnare(P)),
 *  a snare every second beat. (Starting values 0.25 and 0.5 on body flux;
 *  body flux carries the kick's body, so the snare signal is used, and the
 *  full subtraction keeps the half tempo from scoring the same.) */
export const BACKBEAT_TERM = 1.5;
export const BACKBEAT_SUB = 1;
/** How much of the sub flux is taken off the body flux for the snare signal. */
export const SNARE_KICK_SHARE = 0.6;
export const OCTAVE_WIN = 1.25;
export const OCTAVE_EVALS = 6;
export const NEW_TEMPO_EVALS = 4;
export const ACQUIRE_EVALS = 3;
export const SAME_TEMPO = 0.03;
export const FOLD_S = 8;
export const FOLD_BINS = 48;
export const FOLD_WEIGHTS = Object.freeze({ sub: 0.6, body: 0.25, air: 0.15 });
export const ANALYSER_LATENCY_S = 0.035;
/** The most output delay (s) the beat grid is moved later by: the user's
 *  300 ms offset and an output latency of at most 500 ms. */
export const MAX_OUTPUT_DELAY_S = 0.8;
/** A manual tempo's bounds (BPM). */
export const MANUAL_MIN_BPM = 50;
export const MANUAL_MAX_BPM = 210;
/** In manual tempo a tapped beat pulls the phase back by at most this share
 *  of each frame's move (faster than the PLL's, still never backwards). */
export const MANUAL_PLL_SHARE = 0.5;
const GRID_PEAK_DELAY_S = 0.001;
export const PLL_MAX_SHARE = 0.12;
export const TRIM_MAX = 0.01;
/** The share of the phase error's pace taken into the period each evaluation. */
export const FREQ_GAIN = 0.05;
/** Within this share of the estimate the phase loop alone sets the period
 *  (the estimate is only as fine as the frame times allow). */
export const HOLD_SHARE = 0.008;
export const COAST_BARS = 32;
export const PULSE_MIN = 0.2;
/** The folded onsets' peak over their mean, at the least, for a pulse
 *  (music folds at 3.5 and up, speech at 2.3 and under). */
export const FOLD_MIN = 3;
export const STRENGTH_MIN = 0.1;
export const CUE_BEATS = 16;
export const CUE_LEAD = 0.15;
export const CUE_WINDOW = 0.45;
export const KICK_HIT_DB = 6;
export const DOWNBEAT_HALF_LIFE_BARS = 8;
export const SWITCH_FACTOR = 1.3;
export const SWITCH_MARGIN = 2;
export const SWITCH_BARS = 2;
/** For the first bars after a lock Beat 1 simply follows the best
 *  accumulator (nothing is held yet to keep it from). */
export const ACQUIRE_BARS = 8;
export const PHRASE_HALF_LIFE_BARS = 32;
export const PHRASE_WIN = 1.25;
/** The downbeat cue table: weight, then the share for p = 0, 1, 2, 3
 *  (p: the beat's place in the bar under a hypothesis). */
export const CUE_TABLE = Object.freeze({
  kick: [1.0, 1, -0.25, 0.35, -0.25],
  snare: [0.8, -0.6, 1, -0.6, 1],
  novelty: [1.2, 1, -0.33, -0.33, -0.33],
  bass: [0.8, 1, -0.33, -0.33, -0.33],
});

const COMB_TOTAL = COMB_WEIGHTS.reduce((sum, weight) => sum + weight, 0);
const N_BPM = Math.round((MAX_BPM - MIN_BPM) / BPM_STEP) + 1;
const RELATED = [0.5, 2, 2 / 3, 1.5];
const CANDIDATES = [0.5, 1, 2, 2 / 3, 1.5];
const BEAT_DECAY = 0.5 ** (1 / (4 * DOWNBEAT_HALF_LIFE_BARS));
const BAR_DECAY = 0.5 ** (1 / PHRASE_HALF_LIFE_BARS);
const EPS = 1e-6;

const mod = (value, n) => ((value % n) + n) % n;
const clamp01 = (value) => (value > 0 ? (value < 1 ? value : 1) : 0);

/** A tempo held to the manual bounds (NaN for no number). */
export function clampManualBpm(bpm) {
  const value = Number(bpm);
  if (!Number.isFinite(value)) return Number.NaN;
  return Math.max(MANUAL_MIN_BPM, Math.min(MANUAL_MAX_BPM, value));
}

/** The log-Gaussian tempo prior (1 at PRIOR_BPM). */
export function tempoPrior(bpm) {
  const octaves = Math.log2(bpm / PRIOR_BPM) / PRIOR_OCTAVES;
  return Math.exp(-0.5 * octaves * octaves);
}

/** `a` is `b` at a related ratio (half, double, two thirds, ...). */
export function relatedTempo(a, b) {
  if (!(a > 0) || !(b > 0)) return false;
  const ratio = a / b;
  for (let index = 0; index < RELATED.length; index += 1) {
    if (Math.abs(ratio / RELATED[index] - 1) < SAME_TEMPO) return true;
  }
  return false;
}

export function createMusicalClock() {
  // Scratch for the evaluation (made once).
  const xOnset = new Float64Array(ACF_CELLS);
  const xSub = new Float64Array(ACF_CELLS);
  const kickFlux = new Float64Array(ACF_CELLS);
  const xBody = new Float64Array(ACF_CELLS);
  const xAir = new Float64Array(ACF_CELLS);
  const acf = new Float64Array(MAX_LAG + 1);
  const acfSub = new Float64Array(MAX_LAG + 1);
  const acfBody = new Float64Array(MAX_LAG + 1);
  const comb = new Float64Array(N_BPM);
  const fold = new Float64Array(FOLD_BINS);
  // Downbeat.
  const A = new Float64Array(4);
  const cueKick = new Float64Array(CUE_BEATS);
  const cueSnare = new Float64Array(CUE_BEATS);
  const cueNovelty = new Float64Array(CUE_BEATS);
  const cueBass = new Float64Array(CUE_BEATS);
  const beatSpec = new Float64Array(SPEC_BANDS);
  const prevBeatSpec = new Float64Array(SPEC_BANDS);
  // Phrase.
  const H4 = new Float64Array(4);
  const H8 = new Float64Array(8);
  const H16 = new Float64Array(16);
  const barSpec = new Float64Array(SPEC_BANDS);
  const prevBarSpec = new Float64Array(SPEC_BANDS);

  const out = {
    live: false,
    beats: 0,
    bpm: 0,
    confidence: 0,
    clockState: 'searching',
    beatPhase: 0,
    beatInBar: 1,
    bar: 0,
    barInPhrase: 1,
    phaseConfidence: 0,
    phraseConfidence: 0,
    phraseConfidence8: 0,
    phraseConfidence16: 0,
    nextBeatIn: 0,
    nextBarIn: 0,
    nextPhraseIn: 0,
    nextPhraseLevel: 4,
    beatCrossed: false,
    barCrossed: false,
    phraseCrossed: false,
    crossedPhraseLevel: 0,
    /** The beat that just closed was a kick (sub flux >= KICK_HIT_DB). */
    kickHit: false,
    /** A manual tempo holds the clock (setManualTempo). */
    manual: false,
    /** Readings for checking (not part of the contract). */
    estimate: 0,
    strength: 0,
    pulse: 0,
    downbeatSwitches: 0,
    tempoSwitches: 0,
    evaluations: 0,
  };

  let state = 'searching';
  // Mutable numbers live on one object: a double in a closure variable
  // is boxed on every write (16 bytes a frame each), one in an object
  // field is not.
  const v = {
    bpm: 0,
    priorBpm: 0,
    beats: 0,
    pendingCorr: 0,
    nextEvalAt: Number.NaN,
    agree: 0,
    candidate: 0,
    octaveCount: 0,
    octaveCandidate: 0,
    newCount: 0,
    newCandidate: 0,
    weakCount: 0,
    recoveryCount: 0,
    coastFrom: 0,
    strength: 0,
    settleUntil: -Infinity,
    lastK: Number.NaN,
    lastBarStart: -Infinity,
    barsCrossed: 0,
    cur: 0,
    challenger: -1,
    challengeBars: 0,
    bar: 0,
    o4: 0,
    o8: 0,
    o16: 0,
    barsSeen: 0,
    beatsSeen: 0,
    cueK: Number.NaN,
    cueFilled: 0,
    cueHead: 0,
    kickMax: 0,
    snareMax: 0,
    beatFrames: 0,
    bassLogSum: 0,
    bassFrames: 0,
    prevNote: -1,
    barFrames: 0,
    barLevelSum: 0,
    barKicks: 0,
    barBeats: 0,
    prevBarLevel: Number.NaN,
    prevBarKick: 0,
    maxLagNow: 0,
    kickCells: 0,
    foldQuality: 0,
    estimate: 0,
    estimateScore: 0,
    pulse: 0,
    // Manual tempo (0: none), the automatic one it replaced (the prior when
    // it ends), Beat 1 held where it was tapped, a tapped bar for the next
    // step's crossings, and the output delay (s).
    manualBpm: 0,
    autoBpm: 0,
    downbeatHeld: false,
    snapCrossed: false,
    outputDelay: 0,
  };
  // Labels.
  // Cue beat accumulation.
  let prevSpecValid = false;
  // Bar accumulation.
  let prevBarValid = false;

  /* ---------- tempo ---------- */

  function autocorrelate(x, n, maxLag, into) {
    let mean = 0;
    for (let i = 0; i < n; i += 1) mean += x[i];
    mean /= n;
    for (let i = 0; i < n; i += 1) x[i] -= mean;
    let zero = 0;
    for (let i = 0; i < n; i += 1) zero += x[i] * x[i];
    zero /= n;
    if (!(zero > 1e-12)) { into.fill(0); return false; }
    into[0] = 1;
    for (let lag = 1; lag <= maxLag; lag += 1) {
      let sum = 0;
      for (let i = lag; i < n; i += 1) sum += x[i] * x[i - lag];
      into[lag] = sum / (n - lag) / zero;
    }
    for (let lag = maxLag + 1; lag <= MAX_LAG; lag += 1) into[lag] = 0;
    return true;
  }

  function at(series, lag) {
    if (!(lag >= 0) || lag > v.maxLagNow) return 0;
    const low = Math.floor(lag);
    const share = lag - low;
    return low + 1 <= v.maxLagNow ? series[low] * (1 - share) + series[low + 1] * share : series[low];
  }

  function combAt(tempo) {
    const period = (60 * GRID_HZ) / tempo;
    let sum = 0;
    let used = 0;
    for (let m = 0; m < COMB_WEIGHTS.length; m += 1) {
      const lag = (m + 1) * period;
      if (lag > v.maxLagNow) break;
      sum += COMB_WEIGHTS[m] * at(acf, lag);
      used += COMB_WEIGHTS[m];
    }
    // (Early on the ring is short: the multiples it has stand for all.)
    return used > 0 ? (sum * COMB_TOTAL) / used : 0;
  }

  // A slower grid can repeat just as well while leaving a second train of
  // kicks between its beats. Compare phase concentration at both rates.
  function kickCoherence(tempo) {
    const radians = 2 * Math.PI * tempo / (60 * GRID_HZ);
    let x = 0; let y = 0; let total = 0;
    for (let i = 0; i < v.kickCells; i += 1) {
      const kick = kickFlux[i] - KICK_HIT_DB;
      if (!(kick > 0)) continue;
      x += kick * Math.cos(i * radians);
      y += kick * Math.sin(i * radians);
      total += kick;
    }
    return total > EPS ? Math.hypot(x, y) / total : 0;
  }

  function scoreOf(tempo) {
    const period = (60 * GRID_HZ) / tempo;
    const subOnce = at(acfSub, period);
    const bodyOnce = at(acfBody, period);
    const bodyTwice = at(acfBody, 2 * period);
    const backbeat = bodyTwice - BACKBEAT_SUB * bodyOnce;
    let snare = backbeat;
    let kickEvidence = 0;
    if (tempo / 2 >= MIN_BPM) {
      const slow = kickCoherence(tempo / 2);
      const fast = kickCoherence(tempo);
      if (fast > 0.7 && slow < 0.45 && subOnce > 0.35) {
        const fourBeat = at(acfBody, 4 * period) - Math.max(bodyOnce, bodyTwice);
        snare = Math.max(backbeat, 0.8 * fourBeat);
        kickEvidence = 2 * (fast - 0.45);
      } else if (slow > 0.75 && backbeat < 0.25 && subOnce < 0.3) {
        // A convincing slower kick grid and empty intervening beats. Hats
        // and bass articulation can still make the double-rate comb win.
        kickEvidence = -1.2 * Math.max(0, at(acfSub, 2 * period) - subOnce);
      }
    }
    return tempoPrior(tempo) * (combAt(tempo) + SUB_TERM * subOnce + BACKBEAT_TERM * snare) + kickEvidence;
  }

  /** The comb's best tempo within `share` of `tempo` (in BPM_STEP steps,
   *  with a parabolic refinement). */
  function refine(tempo, share) {
    let best = tempo;
    let bestValue = -Infinity;
    const from = Math.max(MIN_BPM, tempo * (1 - share));
    const to = Math.min(MAX_BPM, tempo * (1 + share));
    for (let value = from; value <= to + 1e-9; value += BPM_STEP / 2) {
      const c = combAt(value);
      if (c > bestValue) { bestValue = c; best = value; }
    }
    const h = BPM_STEP / 2;
    const left = combAt(best - h);
    const right = combAt(best + h);
    const curve = left - 2 * bestValue + right;
    if (curve < 0) {
      const shift = (0.5 * (left - right)) / curve;
      if (shift > -1 && shift < 1) best += shift * h;
    }
    return best;
  }

  /** The tempo from the autocorrelation's peaks near the multiples of its
   *  period, each found to a fraction of a cell (parabolic), the later
   *  multiples weighing more (they pin the period finer). */
  function refinePeriod(tempo) {
    const period = (60 * GRID_HZ) / tempo;
    let sumWeight = 0;
    let sumPeriod = 0;
    for (let m = 1; m <= COMB_WEIGHTS.length; m += 1) {
      const centre = m * period;
      if (centre + 3 > v.maxLagNow) break;
      let best = Math.round(centre);
      for (let lag = Math.round(centre) - 2; lag <= Math.round(centre) + 2; lag += 1) {
        if (lag > 0 && lag < v.maxLagNow && acf[lag] > acf[best]) best = lag;
      }
      if (best <= 0 || best >= v.maxLagNow) continue;
      const left = acf[best - 1];
      const middle = acf[best];
      const right = acf[best + 1];
      const curve = left - 2 * middle + right;
      if (!(curve < 0) || !(middle > 0)) continue;
      const shift = (0.5 * (left - right)) / curve;
      const peak = best + (shift > 0.5 ? 0.5 : (shift < -0.5 ? -0.5 : shift));
      const weight = COMB_WEIGHTS[m - 1] * middle * m;
      sumWeight += weight;
      sumPeriod += (weight * peak) / m;
    }
    if (!(sumWeight > 0)) return tempo;
    const refined = (60 * GRID_HZ) / (sumPeriod / sumWeight);
    return Math.abs(refined / tempo - 1) < 0.02 ? refined : tempo;
  }


  /** One tempo evaluation: fills estimate, estimateScore, strength, pulse;
   *  false when there is too little to go on. */
  function evaluate(features) {
    const ring = features.ring;
    const n = readRing(ring.onset, ring, ACF_CELLS, xOnset);
    if (n < MIN_CELLS) { v.pulse = 0; v.strength = 0; return false; }
    readRing(ring.sub, ring, ACF_CELLS, xSub);
    kickFlux.set(xSub);
    v.kickCells = n;
    readRing(ring.body, ring, ACF_CELLS, xBody);
    readRing(ring.air, ring, ACF_CELLS, xAir);
    // The backbeat signal: body flux beyond the sub flux (not a kick's body)
    // where the air rises with it (not a bass or chord change), as a
    // geometric mean: a snare or clap.
    for (let i = 0; i < n; i += 1) {
      const body = xBody[i] - SNARE_KICK_SHARE * xSub[i];
      const air = xAir[i];
      xBody[i] = body > 0 && air > 0 ? Math.sqrt(body * air) : 0;
    }
    // The pulse: the mean onset over the last 3 s.
    const recent = Math.min(n, 3 * GRID_HZ);
    let sum = 0;
    for (let i = n - recent; i < n; i += 1) sum += xOnset[i];
    v.pulse = sum / recent;
    v.maxLagNow = Math.min(MAX_LAG, n - 60);
    const okOnset = autocorrelate(xOnset, n, v.maxLagNow, acf);
    autocorrelate(xSub, n, v.maxLagNow, acfSub);
    autocorrelate(xBody, n, v.maxLagNow, acfBody);
    // (autocorrelate de-means the arrays in place: the fold reads them again
    // from the ring.)
    if (!okOnset) { v.strength = 0; return false; }
    // The comb's two best peaks (weighed by the prior): the octave choice is
    // made among the related tempos of each.
    let best = 0;
    let bestValue = -Infinity;
    let second = 0;
    let secondValue = -Infinity;
    for (let j = 0; j < N_BPM; j += 1) {
      const tempo = MIN_BPM + j * BPM_STEP;
      comb[j] = combAt(tempo) * tempoPrior(tempo);
    }
    for (let j = 1; j < N_BPM - 1; j += 1) {
      const value = comb[j];
      if (!(value >= comb[j - 1] && value >= comb[j + 1])) continue;
      const tempo = MIN_BPM + j * BPM_STEP;
      if (value > bestValue) {
        if (!(bestValue > -Infinity) || Math.abs(tempo / best - 1) > SAME_TEMPO) { second = best; secondValue = bestValue; }
        best = tempo; bestValue = value;
      } else if (value > secondValue && Math.abs(tempo / best - 1) > SAME_TEMPO) {
        second = tempo; secondValue = value;
      }
    }
    if (!(bestValue > -Infinity)) { v.strength = 0; return false; }
    let pick = 0;
    let pickScore = -Infinity;
    for (let root = 0; root < 2; root += 1) {
      const base = root === 0 ? best : second;
      if (!(base > 0)) continue;
      for (let index = 0; index < CANDIDATES.length; index += 1) {
        const raw = base * CANDIDATES[index];
        if (raw < MIN_BPM || raw > MAX_BPM) continue;
        const tempo = refine(raw, 0.015);
        const score = scoreOf(tempo);
        if (score > pickScore) { pickScore = score; pick = tempo; }
      }
    }
    v.estimate = refinePeriod(pick);
    v.estimateScore = pickScore;
    v.strength = combAt(pick) / 2.9;
    return true;
  }

  /** The phase error (beats, -0.5..0.5) of the clock against the onsets
   *  folded at the current tempo; NaN when the fold has no clear peak. */
  function phaseError(features, now, tempo = v.bpm) {
    if (!(tempo > 0)) return Number.NaN;
    const ring = features.ring;
    const n = readRing(ring.sub, ring, FOLD_S * GRID_HZ, xSub);
    readRing(ring.body, ring, FOLD_S * GRID_HZ, xBody);
    readRing(ring.air, ring, FOLD_S * GRID_HZ, xAir);
    if (n < GRID_HZ * 2) return Number.NaN;
    // The body part is the snare signal (as for the backbeat): a kick's body
    // must not pull the phase to an off-beat kick.
    for (let i = 0; i < n; i += 1) {
      const body = xBody[i] - SNARE_KICK_SHARE * xSub[i];
      xBody[i] = body > 0 && xAir[i] > 0 ? Math.sqrt(body * xAir[i]) : 0;
    }
    let ms = 0; let mb = 0; let ma = 0;
    for (let i = 0; i < n; i += 1) { ms += xSub[i]; mb += xBody[i]; ma += xAir[i]; }
    ms = ms > EPS ? n / ms : 0;
    mb = mb > EPS ? n / mb : 0;
    ma = ma > EPS ? n / ma : 0;
    fold.fill(0);
    const periodS = 60 / tempo;
    const lastCell = ring.nextAt - 1 / GRID_HZ;
    for (let i = 0; i < n; i += 1) {
      const t = lastCell - (n - 1 - i) / GRID_HZ;
      const value = FOLD_WEIGHTS.sub * xSub[i] * ms + FOLD_WEIGHTS.body * xBody[i] * mb + FOLD_WEIGHTS.air * xAir[i] * ma;
      if (!(value > 0)) continue;
      const weight = Math.exp(-(lastCell - t) / (FOLD_S / 2));
      let position = (t / periodS) % 1;
      if (position < 0) position += 1;
      const exact = position * FOLD_BINS;
      const low = Math.floor(exact);
      const share = exact - low;
      fold[low % FOLD_BINS] += value * weight * (1 - share);
      fold[(low + 1) % FOLD_BINS] += value * weight * share;
    }
    let peak = 0;
    let total = 0;
    for (let b = 0; b < FOLD_BINS; b += 1) {
      total += fold[b];
      if (fold[b] > fold[peak]) peak = b;
    }
    v.foldQuality = total > EPS ? (fold[peak] * FOLD_BINS) / total : 0;
    if (!(total > EPS) || fold[peak] < (2 * total) / FOLD_BINS) return Number.NaN;
    const left = fold[(peak + FOLD_BINS - 1) % FOLD_BINS];
    const right = fold[(peak + 1) % FOLD_BINS];
    const curve = left - 2 * fold[peak] + right;
    let offset = peak;
    if (curve < 0) offset += Math.max(-0.5, Math.min(0.5, (0.5 * (left - right)) / curve));
    // At slow tempos a fold bin spans more time. Bound the extra lead
    // used to place the beat at the attack rather than the envelope peak.
    const wideBinDelay = Math.min(1 / (4 * GRID_HZ), Math.max(0, periodS - 0.5) / FOLD_BINS);
    const onsetAt = (offset / FOLD_BINS) * periodS - ANALYSER_LATENCY_S + v.outputDelay - GRID_PEAK_DELAY_S - wideBinDelay;
    let target = ((now - onsetAt) / periodS) % 1;
    if (target < 0) target += 1;
    let error = target - (v.beats - Math.floor(v.beats));
    if (error >= 0.5) error -= 1;
    if (error < -0.5) error += 1;
    return error;
  }

  function clearMeter() {
    A.fill(0);
    H4.fill(0);
    H8.fill(0);
    H16.fill(0);
    v.cur = 0;
    v.challenger = -1;
    v.challengeBars = 0;
    v.o4 = 0; v.o8 = 0; v.o16 = 0;
    v.barsSeen = 0;
    v.beatsSeen = 0;
    v.cueFilled = 0;
    v.cueHead = 0;
    prevSpecValid = false;
    prevBarValid = false;
    v.prevNote = -1;
    v.cueK = Number.NaN;
    resetBeatCue();
    resetBarCue();
  }

  function lock(tempo, features, now) {
    v.bpm = tempo;
    state = 'locked';
    v.weakCount = 0;
    v.octaveCount = 0;
    v.newCount = 0;
    const error = phaseError(features, now);
    v.pendingCorr = Number.isFinite(error) ? error : 0;
  }

  function tempoStep(features, now) {
    out.evaluations += 1;
    const ok = evaluate(features);
    const pulse = ok && v.pulse >= PULSE_MIN && v.strength >= STRENGTH_MIN;
    const off = v.bpm > 0 ? v.estimate / v.bpm - 1 : Infinity;
    const same = Math.abs(off) < SAME_TEMPO;
    v.foldQuality = 0;
    const error = pulse ? phaseError(features, now, v.estimate) : Number.NaN;
    const estimatedStrong = pulse && v.foldQuality >= FOLD_MIN;
    if (state === 'searching') {
      if (!estimatedStrong) { v.agree = 0; return; }
      if (v.candidate > 0 && Math.abs(v.estimate / v.candidate - 1) < SAME_TEMPO) v.agree += 1;
      else { v.candidate = v.estimate; v.agree = 1; }
      const need = v.priorBpm > 0 && Math.abs(v.estimate / v.priorBpm - 1) < SAME_TEMPO ? 1 : ACQUIRE_EVALS;
      if (v.agree >= need) {
        if (!(v.priorBpm > 0)) v.settleUntil = now + SETTLE_S;
        lock(v.estimate, features, now);
      }
      return;
    }

    // Evidence at the estimate must be able to displace a weak held grid.
    // A nearby, strong pulse can sustain the held tempo through a diffuse fold.
    const heldError = pulse ? phaseError(features, now) : Number.NaN;
    const heldStrong = pulse && (same || (v.foldQuality >= FOLD_MIN && combAt(v.bpm) / COMB_TOTAL >= STRENGTH_MIN));
    if (estimatedStrong && !same) {
      if (relatedTempo(v.estimate, v.bpm)) {
        v.newCount = 0;
        const current = scoreOf(refine(v.bpm, 0.01));
        const settling = now < v.settleUntil;
        const wins = v.estimateScore >= (settling ? 1 : OCTAVE_WIN) * current;
        if (wins && Math.abs(v.estimate / (v.octaveCandidate || 1) - 1) < SAME_TEMPO) v.octaveCount += 1;
        else { v.octaveCandidate = v.estimate; v.octaveCount = wins ? 1 : 0; }
        if (v.octaveCount >= (settling ? SETTLE_EVALS : OCTAVE_EVALS)) {
          out.tempoSwitches += 1;
          clearMeter();
          lock(v.estimate, features, now);
          return;
        }
      } else {
        v.octaveCount = 0;
        if (unrelated(features, now)) return;
      }
    } else {
      v.octaveCount = 0;
      v.newCount = 0;
    }

    if (!heldStrong) {
      v.recoveryCount = 0;
      v.weakCount += 1;
      if (state === 'locked' && v.weakCount >= 2) {
        state = 'coasting';
        v.coastFrom = v.beats;
        v.pendingCorr = 0;
      } else if (state === 'coasting' && (v.beats - v.coastFrom) / 4 > COAST_BARS) {
        state = 'searching';
        v.priorBpm = v.bpm;
        v.agree = 0;
        v.candidate = 0;
      }
      return;
    }

    if (state === 'coasting') {
      // A lone bass or chord change in a breakdown can fold onto the old
      // grid. Let it pass before handing phase and frequency back to it.
      v.recoveryCount += 1;
      if (v.recoveryCount < 2) return;
    }
    state = 'locked';
    v.recoveryCount = 0;
    v.weakCount = 0;
    if (!same) return;
    const phase = Number.isFinite(heldError) ? heldError : error;
    if (Math.abs(heldError) <= PLL_MAX_SHARE && v.foldQuality >= FOLD_MIN) v.pendingCorr = heldError;
    // Estimate pull and phase integration are alternatives. A distant peak
    // can move phase gradually, but should never steer the frequency.
    let trim = 0;
    if (Math.abs(off) > HOLD_SHARE) trim = 0.5 * off;
    else if (Math.abs(phase) <= PLL_MAX_SHARE && v.foldQuality >= FOLD_MIN) trim = FREQ_GAIN * phase * 60 / (EVAL_S * v.bpm);
    v.bpm *= 1 + Math.max(-TRIM_MAX, Math.min(TRIM_MAX, trim));
  }

  /** An unrelated tempo: taken after NEW_TEMPO_EVALS agreeing evaluations. */
  function unrelated(features, now) {
    if (v.newCandidate > 0 && Math.abs(v.estimate / v.newCandidate - 1) < SAME_TEMPO) v.newCount += 1;
    else { v.newCandidate = v.estimate; v.newCount = 1; }
    if (v.newCount < NEW_TEMPO_EVALS) return false;
    out.tempoSwitches += 1;
    clearMeter();
    lock(v.estimate, features, now);
    return true;
  }

  /* ---------- downbeat ---------- */

  function resetBeatCue() {
    v.kickMax = 0;
    v.snareMax = 0;
    v.beatFrames = 0;
    v.bassLogSum = 0;
    v.bassFrames = 0;
    beatSpec.fill(0);
  }
  function resetBarCue() {
    v.barFrames = 0;
    v.barLevelSum = 0;
    v.barKicks = 0;
    v.barBeats = 0;
    barSpec.fill(0);
  }

  /** z of the newest value in a cue ring, clipped 0..3. */
  function zOf(ring, value, floor) {
    if (v.cueFilled < 6) return 0;
    let mean = 0;
    for (let i = 0; i < v.cueFilled; i += 1) mean += ring[i];
    mean /= v.cueFilled;
    let variance = 0;
    for (let i = 0; i < v.cueFilled; i += 1) variance += (ring[i] - mean) * (ring[i] - mean);
    const sd = Math.max(Math.sqrt(variance / v.cueFilled), floor, 0.1 * Math.abs(mean));
    const z = (value - mean) / sd;
    return z > 0 ? (z < 3 ? z : 3) : 0;
  }

  function closeCueBeat(k, updating) {
    if (!v.beatFrames) return;
    let novelty = 0;
    for (let b = 0; b < SPEC_BANDS; b += 1) {
      const mean = beatSpec[b] / v.beatFrames;
      if (prevSpecValid) novelty += Math.abs(mean - prevBeatSpec[b]);
      prevBeatSpec[b] = mean;
    }
    novelty = prevSpecValid ? novelty / SPEC_BANDS : 0;
    prevSpecValid = true;
    const note = v.bassFrames > v.beatFrames / 3 ? Math.round(12 * (v.bassLogSum / v.bassFrames)) : -1;
    const bassChange = v.prevNote >= 0 && note >= 0 && note !== v.prevNote ? 1 : 0;
    if (note >= 0) v.prevNote = note;
    out.kickHit = v.kickMax >= KICK_HIT_DB;
    v.barBeats += 1;
    if (out.kickHit) v.barKicks += 1;
    cueKick[v.cueHead] = v.kickMax;
    cueSnare[v.cueHead] = v.snareMax;
    cueNovelty[v.cueHead] = novelty;
    cueBass[v.cueHead] = bassChange;
    v.cueHead = (v.cueHead + 1) % CUE_BEATS;
    if (v.cueFilled < CUE_BEATS) v.cueFilled += 1;
    if (!updating) return;
    v.beatsSeen += 1;
    const zk = zOf(cueKick, v.kickMax, 0.5);
    const zs = zOf(cueSnare, v.snareMax, 0.5);
    const zn = zOf(cueNovelty, novelty, 0.3);
    const zb = zOf(cueBass, bassChange, 0.2);
    for (let h = 0; h < 4; h += 1) {
      const p = mod(k - h, 4) + 1;
      A[h] = A[h] * BEAT_DECAY
        + CUE_TABLE.kick[0] * CUE_TABLE.kick[p] * zk
        + CUE_TABLE.snare[0] * CUE_TABLE.snare[p] * zs
        + CUE_TABLE.novelty[0] * CUE_TABLE.novelty[p] * zn
        + CUE_TABLE.bass[0] * CUE_TABLE.bass[p] * zb;
    }
    // At the close of the current bar (its Beat 4), a challenger may take
    // over (never a Beat 1 tapped on a manual tempo).
    if (!v.downbeatHeld && mod(k - v.cur, 4) === 3) {
      let best = -1;
      for (let h = 0; h < 4; h += 1) if (h !== v.cur && (best < 0 || A[h] > A[best])) best = h;
      if (v.beatsSeen <= 4 * ACQUIRE_BARS) {
        // Still finding it: the best so far, at once.
        if (A[best] > A[v.cur]) { v.cur = best; out.downbeatSwitches += 1; }
        v.challenger = -1;
        v.challengeBars = 0;
      } else if (A[best] > SWITCH_FACTOR * A[v.cur] + SWITCH_MARGIN) {
        if (best === v.challenger) v.challengeBars += 1;
        else { v.challenger = best; v.challengeBars = 1; }
        if (v.challengeBars >= SWITCH_BARS) {
          v.cur = best;
          v.challenger = -1;
          v.challengeBars = 0;
          out.downbeatSwitches += 1;
        }
      } else {
        v.challenger = -1;
        v.challengeBars = 0;
      }
    }
  }

  function accumulateCue(features, updating) {
    const k = Math.floor(v.beats + CUE_LEAD);
    if (k !== v.cueK) {
      if (Number.isFinite(v.cueK)) closeCueBeat(v.cueK, updating);
      v.cueK = k;
      resetBeatCue();
    }
    if (!features.active) return;
    const into = v.beats + CUE_LEAD - k;
    if (into < CUE_WINDOW) {
      if (features.subFlux > v.kickMax) v.kickMax = features.subFlux;
      const body = features.bodyFlux - SNARE_KICK_SHARE * features.subFlux;
      const snare = body > 0 && features.airFlux > 0 ? Math.sqrt(body * features.airFlux) : 0;
      if (snare > v.snareMax) v.snareMax = snare;
    }
    const spec = features.spec12;
    for (let b = 0; b < SPEC_BANDS; b += 1) beatSpec[b] += spec[b];
    v.beatFrames += 1;
    if (features.bassHz > 0) { v.bassLogSum += Math.log2(features.bassHz / 27.5); v.bassFrames += 1; }
    for (let b = 0; b < SPEC_BANDS; b += 1) barSpec[b] += spec[b];
    v.barLevelSum += features.level;
    v.barFrames += 1;
  }

  /* ---------- phrase ---------- */

  function pickPhrase() {
    let best4 = v.o4;
    for (let i = 0; i < 4; i += 1) if (H4[i] > H4[best4]) best4 = i;
    if (best4 !== v.o4 && H4[best4] > PHRASE_WIN * H4[v.o4]) v.o4 = best4;
    const a8 = v.o4;
    const b8 = v.o4 + 4;
    if (v.o8 % 4 !== v.o4) v.o8 = H8[a8] >= H8[b8] ? a8 : b8;
    else {
      const other = v.o8 === a8 ? b8 : a8;
      if (H8[other] > PHRASE_WIN * H8[v.o8]) v.o8 = other;
    }
    const a16 = v.o8;
    const b16 = v.o8 + 8;
    if (v.o16 % 8 !== v.o8) v.o16 = H16[a16] >= H16[b16] ? a16 : b16;
    else {
      const other = v.o16 === a16 ? b16 : a16;
      if (H16[other] > PHRASE_WIN * H16[v.o16]) v.o16 = other;
    }
  }

  function closeBar(closed, updating) {
    if (!v.barFrames) { resetBarCue(); return; }
    const level = v.barLevelSum / v.barFrames;
    const kick = v.barBeats ? v.barKicks / v.barBeats : 0;
    let dist = 0;
    for (let b = 0; b < SPEC_BANDS; b += 1) {
      const mean = barSpec[b] / v.barFrames;
      if (prevBarValid) dist += Math.abs(mean - prevBarSpec[b]);
      prevBarSpec[b] = mean;
    }
    if (updating && prevBarValid) {
      const novelty = dist / SPEC_BANDS / 6 + Math.abs(level - v.prevBarLevel) / 3 + Math.abs(kick - v.prevBarKick);
      for (let i = 0; i < 4; i += 1) H4[i] *= BAR_DECAY;
      for (let i = 0; i < 8; i += 1) H8[i] *= BAR_DECAY;
      for (let i = 0; i < 16; i += 1) H16[i] *= BAR_DECAY;
      H4[mod(closed, 4)] += novelty;
      H8[mod(closed, 8)] += novelty;
      H16[mod(closed, 16)] += novelty;
      v.barsSeen += 1;
      pickPhrase();
    }
    v.prevBarLevel = level;
    v.prevBarKick = kick;
    prevBarValid = true;
    resetBarCue();
  }

  function phraseConfidenceNow(bins, offset, stride = 1) {
    const top = bins[offset];
    if (!(top > EPS)) return 0;
    let second = 0;
    for (let i = offset % stride; i < bins.length; i += stride) {
      if (i !== offset && bins[i] > second) second = bins[i];
    }
    return clamp01((top - second) / (top + EPS)) * Math.min(1, v.barsSeen / (2 * bins.length));
  }

  function phaseConfidenceNow() {
    if (v.downbeatHeld) return 1;
    let first = -Infinity;
    let second = -Infinity;
    for (let h = 0; h < 4; h += 1) {
      if (A[h] > first) { second = first; first = A[h]; } else if (A[h] > second) second = A[h];
    }
    if (!(first > EPS)) return 0;
    // Only for the Beat 1 in use.
    if (A[v.cur] < first) return 0;
    return clamp01((first - second) / (Math.abs(first) + EPS)) * Math.min(1, v.beatsSeen / 16);
  }

  /* ---------- frame ---------- */

  function clearCrossings() {
    out.beatCrossed = false;
    out.barCrossed = false;
    out.phraseCrossed = false;
    out.crossedPhraseLevel = 0;
    out.kickHit = false;
    v.barsCrossed = 0;
  }

  function step(now, dt, features) {
    const time = Number(now);
    const delta = dt > 0 && Number.isFinite(dt) ? dt : 0;
    const pace = v.bpm > 0 ? v.bpm : (v.priorBpm > 0 ? v.priorBpm : 120);
    const move = (delta * pace) / 60;
    clearCrossings();
    if (v.snapCrossed) {
      // A Beat 1 tapped since the last step (snapDownbeat): its bar counts here.
      v.snapCrossed = false;
      out.beatCrossed = true;
      out.barCrossed = true;
      v.barsCrossed = 1;
    }
    if (!Number.isFinite(v.lastK)) v.lastK = Math.floor(v.beats);
    let corr = 0;
    if (state === 'locked' && v.pendingCorr !== 0) {
      const most = (v.manualBpm > 0 ? MANUAL_PLL_SHARE : PLL_MAX_SHARE) * move;
      corr = Math.max(-most, Math.min(most, v.pendingCorr));
      v.pendingCorr -= corr;
    }
    v.beats += move + corr;

    if (features && Number.isFinite(time)) {
      if (!Number.isFinite(v.nextEvalAt)) v.nextEvalAt = (Math.floor((time - EVAL_OFFSET_S) / EVAL_S) + 1) * EVAL_S + EVAL_OFFSET_S;
      if (time >= v.nextEvalAt) {
        if (!(v.manualBpm > 0)) tempoStep(features, time);
        v.nextEvalAt += EVAL_S;
        if (v.nextEvalAt <= time) v.nextEvalAt = (Math.floor((time - EVAL_OFFSET_S) / EVAL_S) + 1) * EVAL_S + EVAL_OFFSET_S;
      }
    }
    const updating = state === 'locked';
    if (features) accumulateCue(features, updating);

    const k = Math.floor(v.beats);
    if (k > v.lastK) {
      out.beatCrossed = true;
      const barStart = k - mod(k - v.cur, 4);
      if (barStart > v.lastK) {
        v.barsCrossed = 1 + Math.floor((barStart - v.lastK - 1) / 4);
        closeBar(v.bar, updating);
        v.bar += v.barsCrossed;
        v.lastBarStart = barStart;
        out.barCrossed = true;
      }
      v.lastK = k;
    }
    return fill();
  }

  function fill() {
    const shown = v.bpm > 0 ? v.bpm : 0;
    const frac = v.beats - Math.floor(v.beats);
    const k = Math.floor(v.beats);
    const beatInBar = mod(k - v.cur, 4) + 1;
    const barInPhrase = mod(v.bar - v.o16, 16) + 1;
    out.live = state !== 'searching';
    out.beats = v.beats;
    out.bpm = shown;
    out.clockState = state;
    out.manual = v.manualBpm > 0;
    // A manual tempo is the user's own: as sure as it gets.
    out.confidence = out.manual ? 1 : (state === 'locked'
      ? 0.5 + 0.5 * clamp01(v.strength / 0.5)
      : (state === 'coasting' ? 0.5 : Math.min(0.45, 0.15 * v.agree)));
    out.beatPhase = frac;
    out.beatInBar = beatInBar;
    out.bar = v.bar;
    out.barInPhrase = barInPhrase;
    out.phaseConfidence = state === 'searching' ? 0 : phaseConfidenceNow();
    out.phraseConfidence = state === 'searching' ? 0 : phraseConfidenceNow(H4, v.o4);
    out.phraseConfidence8 = state === 'searching' ? 0 : Math.min(out.phraseConfidence, phraseConfidenceNow(H8, v.o8, 4));
    out.phraseConfidence16 = state === 'searching' ? 0 : Math.min(out.phraseConfidence8, phraseConfidenceNow(H16, v.o16, 8));
    const spb = 60 / (shown > 0 ? shown : (v.priorBpm > 0 ? v.priorBpm : 120));
    out.nextBeatIn = (1 - frac) * spb;
    out.nextBarIn = out.nextBeatIn + (4 - beatInBar) * spb;
    const into = (barInPhrase - 1) % 4;
    const barsTo = 4 - into; // the next 4-bar boundary, counted from this bar's start
    out.nextPhraseIn = out.nextBarIn + (barsTo - 1) * 4 * spb;
    const boundary = (barInPhrase - 1 + barsTo) % 16;
    out.nextPhraseLevel = boundary === 0 ? 16 : (boundary === 8 ? 8 : 4);
    out.crossedPhraseLevel = 0;
    if (v.barsCrossed > 0) {
      const position = barInPhrase - 1;
      if (position < v.barsCrossed) out.crossedPhraseLevel = 16;
      else if (position % 8 < v.barsCrossed) out.crossedPhraseLevel = 8;
      else if (position % 4 < v.barsCrossed) out.crossedPhraseLevel = 4;
    }
    out.phraseCrossed = out.crossedPhraseLevel > 0;
    out.estimate = v.estimate;
    out.strength = v.strength;
    out.pulse = v.pulse;
    out.foldQuality = v.foldQuality;
    return out;
  }

  /** Beat 1 is the beat at `atBeats` (default: the beat now): relabels the
   *  beats from there (the clock does not move). True when it changed. */
  function anchorDownbeat(atBeats = v.beats) {
    const k = Math.round(Number.isFinite(atBeats) ? atBeats : v.beats);
    const want = mod(k, 4);
    if (want === v.cur) return false;
    v.cur = want;
    let other = -Infinity;
    for (let h = 0; h < 4; h += 1) if (h !== v.cur && A[h] > other) other = A[h];
    A[v.cur] = Math.max(A[v.cur], SWITCH_FACTOR * Math.max(0, other) + SWITCH_MARGIN + 0.5);
    v.challenger = -1;
    v.challengeBars = 0;
    // An anchor at the current beat can declare a new bar. A future or
    // older anchor only relabels the grid.
    if (k === Math.floor(v.beats) && k > v.lastBarStart) {
      closeBar(v.bar, false);
      v.bar += 1;
      v.lastBarStart = k;
      v.barsCrossed += 1;
      out.barCrossed = true;
    }
    fill();
    return true;
  }

  function liftPhrase(bins, keep) {
    let other = 0;
    for (let i = 0; i < bins.length; i += 1) if (i !== keep && bins[i] > other) other = bins[i];
    bins[keep] = Math.max(bins[keep], PHRASE_WIN * other + 0.5);
  }

  /** The bar now (or bar `atBar`, a bar number as in `bar`) is bar 1 of a
   *  16-bar phrase. */
  function anchorPhrase(atBar = v.bar) {
    v.o16 = mod(Number.isFinite(atBar) ? Math.round(atBar) : v.bar, 16);
    v.o8 = v.o16 % 8;
    v.o4 = v.o16 % 4;
    liftPhrase(H4, v.o4);
    liftPhrase(H8, v.o8);
    liftPhrase(H16, v.o16);
    fill();
  }

  /** Starts afresh. `hard`: a new item (the tempo is forgotten); soft: a
   *  pause or a gap (the tempo is kept as a prior, the phase found again).
   *  `beats` never goes back either way. */
  function reset({ hard = true } = {}) {
    // A manual tempo stays (until Auto); on a soft reset so does its Beat 1.
    const manual = v.manualBpm > 0;
    const keepCur = manual && !hard ? v.cur : -1;
    if (!hard && v.bpm > 0) v.priorBpm = v.bpm;
    if (hard) v.priorBpm = 0;
    v.bpm = 0;
    state = 'searching';
    v.pendingCorr = 0;
    v.agree = 0;
    v.candidate = 0;
    v.octaveCount = 0;
    v.octaveCandidate = 0;
    v.newCount = 0;
    v.newCandidate = 0;
    v.weakCount = 0;
    v.recoveryCount = 0;
    v.strength = 0;
    v.pulse = 0;
    v.estimate = 0;
    v.estimateScore = 0;
    v.nextEvalAt = Number.NaN;
    if (hard) v.settleUntil = -Infinity;
    v.lastK = Number.NaN;
    v.lastBarStart = -Infinity;
    v.foldQuality = 0;
    clearCrossings();
    // (The bar count goes on through a soft reset, as the beats do: the song
    // structure's cool-downs are counted in it.)
    if (hard) v.bar = 0;
    v.prevBarLevel = Number.NaN;
    v.prevBarKick = 0;
    v.snapCrossed = false;
    clearMeter();
    if (manual) {
      v.bpm = v.manualBpm;
      state = 'locked';
      if (hard) v.autoBpm = 0;
      if (keepCur >= 0) v.cur = keepCur;
      else v.downbeatHeld = false;
    }
    fill();
  }

  /** The tempo is `bpm` (clampManualBpm) until clearManualTempo(): the clock
   *  is locked on it, its phase runs on. False for no number. */
  function setManualTempo(bpm) {
    const tempo = clampManualBpm(bpm);
    if (!(tempo > 0)) return false;
    if (!(v.manualBpm > 0)) v.autoBpm = state !== 'searching' && v.bpm > 0 ? v.bpm : v.priorBpm;
    v.manualBpm = tempo;
    v.bpm = tempo;
    state = 'locked';
    v.weakCount = 0;
    v.recoveryCount = 0;
    v.octaveCount = 0;
    v.newCount = 0;
    v.agree = 0;
    v.pendingCorr = 0;
    fill();
    return true;
  }

  /** Back to the automatic tempo (Auto): searching afresh, the automatic
   *  tempo from before (else the manual one) as the prior. */
  function clearManualTempo() {
    if (!(v.manualBpm > 0)) return false;
    const prior = v.autoBpm > 0 ? v.autoBpm : v.manualBpm;
    v.manualBpm = 0;
    v.autoBpm = 0;
    v.downbeatHeld = false;
    reset({ hard: false });
    v.priorBpm = prior;
    return true;
  }

  /** A manual tempo's beat is now (a tap): the phase is pulled to the
   *  nearest whole beat, forward at once, back over the next frames
   *  (MANUAL_PLL_SHARE). Returns that beat's number. */
  function alignBeat() {
    const k = Math.round(v.beats);
    const error = k - v.beats;
    if (error > 0) {
      v.beats = k;
      v.pendingCorr = 0;
    } else {
      v.pendingCorr = error;
    }
    fill();
    return k;
  }

  /** Beat 1 is now (a tap). On a manual tempo the beat is snapped to (as
   *  alignBeat), is Beat 1 of a new bar (counted on the next step) and is
   *  held there; else anchorDownbeat() relabels the automatic clock's beats. */
  function snapDownbeat() {
    if (!(v.manualBpm > 0)) {
      const before = v.bar;
      const moved = anchorDownbeat();
      if (moved && v.bar > before) v.snapCrossed = true;
      return moved;
    }
    const k = alignBeat();
    v.cur = mod(k, 4);
    v.downbeatHeld = true;
    let other = -Infinity;
    for (let h = 0; h < 4; h += 1) if (h !== v.cur && A[h] > other) other = A[h];
    A[v.cur] = Math.max(A[v.cur], SWITCH_FACTOR * Math.max(0, other) + SWITCH_MARGIN + 0.5);
    v.challenger = -1;
    v.challengeBars = 0;
    if (k > v.lastBarStart) {
      closeBar(v.bar, false);
      v.bar += 1;
      v.lastBarStart = k;
      v.snapCrossed = true;
      out.barCrossed = true;
    }
    if (!(v.lastK >= k)) v.lastK = k;
    fill();
    return true;
  }

  /** The speakers play the sound `seconds` after the analyser hears it
   *  (0..MAX_OUTPUT_DELAY_S): the beat grid moves that much later. A locked
   *  clock's phase follows at once (through the phase loop's correction). */
  function setOutputDelay(seconds) {
    const value = Number(seconds);
    const next = Number.isFinite(value) ? Math.max(0, Math.min(MAX_OUTPUT_DELAY_S, value)) : 0;
    const change = next - v.outputDelay;
    if (!change) return false;
    v.outputDelay = next;
    if (state === 'locked' && v.bpm > 0 && !(v.manualBpm > 0)) {
      let error = (v.pendingCorr - (change * v.bpm) / 60) % 1;
      if (error > 0.5) error -= 1;
      if (error < -0.5) error += 1;
      v.pendingCorr = error;
    }
    return true;
  }

  fill();
  return {
    step,
    reset,
    anchorDownbeat,
    anchorPhrase,
    setManualTempo,
    clearManualTempo,
    alignBeat,
    snapDownbeat,
    setOutputDelay,
    state: out,
    get clockState() { return state; },
    /** The manual tempo (0: automatic). */
    get manualBpm() { return v.manualBpm; },
    /** The output delay (s) the beat grid is placed later by. */
    get outputDelay() { return v.outputDelay; },
    /** The net lead the phase is placed with (s): ANALYSER_LATENCY_S less
     *  the output delay (ANALYSER_LATENCY_S with none). */
    get phaseLatency() { return ANALYSER_LATENCY_S - v.outputDelay; },
    /** The accumulators (for checking). */
    downbeat: A,
    phrase: { H4, H8, H16 },
  };
}

