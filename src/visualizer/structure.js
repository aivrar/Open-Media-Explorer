/**
 * Song structure: notices a build-up (the level rising over several bars)
 * and a drop (the sudden full return after a build or a break), on the bar
 * mood tracker's tempo clock (4 beats a bar).
 * A pure detector: fed one frame at a time with the beat clock and the
 * sound's level in dB (before the reactor's auto-gain, which would flatten a
 * build); no timers, nothing allocated per frame.
 *
 * Per bar it keeps the mean level (the last STRUCTURE_BARS bars, a ring).
 *   Build   the last BUILD_BARS bar means each no more than BUILD_SLACK_DB
 *           below the one before, and rising by BUILD_RISE_DB in all.
 *           `building` while it holds; `buildAmount` 0..1 how far (the rise
 *           over BUILD_FULL_DB). When it stops, a drop may follow for
 *           AFTER_BUILD_BARS bars.
 *   Break   a bar BREAK_DB or more below the mean of the BREAK_BARS before
 *           it: a drop may follow for BREAK_WAIT_BARS bars, back to that
 *           mean.
 *   Drop    at a bar line, confirmed just after the first quarter beat.
 *           Its mean and the confirming level must both reach the reference
 *           less DROP_FULL_DB (the level before the break, or the top of the
 *           build) and DROP_JUMP_DB over the previous bar and its tail.
 *           step() returns 'drop' once, then waits DROP_COOLDOWN_BARS.
 * A beat clock that goes back (a new track) or no sure tempo (step with a
 * non-finite clock) starts it afresh.
 *
 * Through a build the drift deepens a little (structureDriftScale, never past the most the flash
 * check measured); a drop brings the shuffle's next change forward
 * (shuffle.js createShuffleTimer bringForward: only when it has shown the
 * scene for its minimum time).
 */

/** Whether song structure steers drift and the shuffle. */
export const SONG_STRUCTURE_RELEASED = true;
export const STRUCTURE_BARS = 16;
export const BUILD_BARS = 4;
export const BUILD_SLACK_DB = 0.5;
export const BUILD_RISE_DB = 3;
export const BUILD_FULL_DB = 9;
export const AFTER_BUILD_BARS = 2;
export const BREAK_BARS = 4;
export const BREAK_DB = 6;
export const BREAK_WAIT_BARS = 16;
export const DROP_FULL_DB = 2;
export const DROP_JUMP_DB = 3;
export const DROP_COOLDOWN_BARS = 8;
const DROP_SAMPLE_BEATS = 0.25;
const DROP_START_BEATS = 0.2;
const DROP_LATEST_BEAT = 0.4;
/** The quietest level counted (dB): silence reads this. */
export const STRUCTURE_FLOOR_DB = -90;
/** How much a full build deepens the drift (a share; PROPOSED). */
export const BUILD_DRIFT_BOOST = 0.25;

/** The drift scale through a build: `scale` deepened by up to
 *  BUILD_DRIFT_BOOST x `buildAmount`, never above `most` (the largest the
 *  flash check measured). */
export function structureDriftScale(scale, buildAmount, most) {
  const deeper = scale * (1 + BUILD_DRIFT_BOOST * Math.max(0, Math.min(1, buildAmount || 0)));
  return Math.max(scale, Math.min(deeper, Number.isFinite(most) ? Math.max(scale, most) : scale));
}

/** A drop may replace the next shuffle change while the scene can move. */
export function bringDropForward(timer, { shuffleOn, reducedMotion }) {
  return shuffleOn && !reducedMotion && timer.bringForward();
}

export function createStructureDetector() {
  const means = new Float64Array(STRUCTURE_BARS);
  let filled = 0; // bars closed (up to STRUCTURE_BARS kept)
  let head = 0; // where the next bar mean goes
  let bar = Number.NaN;
  let barSum = 0;
  let barCount = 0;
  let tailSum = 0;
  let tailCount = 0;
  let previousTail = Number.NaN;
  let beatSum = 0;
  let beatCount = 0;
  let firstBeatJudged = false;
  let nearBarLine = false;
  let lastBeats = Number.NaN;
  let building = false;
  let buildAmount = 0;
  let buildTop = Number.NaN;
  let afterBuildUntil = -1;
  let breakRef = Number.NaN;
  let breakUntil = -1;
  let quietUntil = -1;
  const stats = { builds: 0, breaks: 0, drops: 0, bars: 0 };

  /** The mean `back` bars ago (1: the last closed bar). */
  const meanAgo = (back) => means[(head - back + STRUCTURE_BARS * 2) % STRUCTURE_BARS];

  function reset() {
    filled = 0;
    head = 0;
    bar = Number.NaN;
    barSum = 0;
    barCount = 0;
    tailSum = 0;
    tailCount = 0;
    previousTail = Number.NaN;
    beatSum = 0;
    beatCount = 0;
    firstBeatJudged = false;
    nearBarLine = false;
    lastBeats = Number.NaN;
    building = false;
    buildAmount = 0;
    buildTop = Number.NaN;
    afterBuildUntil = -1;
    breakRef = Number.NaN;
    breakUntil = -1;
    quietUntil = -1;
  }

  function closeBar(closed) {
    if (!barCount) return;
    const mean = barSum / barCount;
    // A break: well under the bars before it.
    if (filled >= BREAK_BARS) {
      let before = 0;
      for (let back = 1; back <= BREAK_BARS; back += 1) before += meanAgo(back);
      before /= BREAK_BARS;
      // (Within a break the bars before are quiet too, so only its first
      // bar starts one: the reference is the level before it.)
      if (mean <= before - BREAK_DB && closed > breakUntil) {
        stats.breaks += 1;
        breakRef = before;
        breakUntil = closed + BREAK_WAIT_BARS;
      }
    }
    means[head] = mean;
    head = (head + 1) % STRUCTURE_BARS;
    filled = Math.min(STRUCTURE_BARS, filled + 1);
    stats.bars += 1;
    // A build: rising, bar on bar.
    let rising = filled >= BUILD_BARS;
    for (let back = 1; rising && back < BUILD_BARS; back += 1) {
      if (meanAgo(back) < meanAgo(back + 1) - BUILD_SLACK_DB) rising = false;
    }
    const rise = filled >= BUILD_BARS ? meanAgo(1) - meanAgo(BUILD_BARS) : 0;
    const was = building;
    // (Not in the cool-down after a drop: the drop's own bars are not a
    // new build.)
    building = rising && rise >= BUILD_RISE_DB && closed > quietUntil;
    if (building) {
      if (!was) stats.builds += 1;
      buildAmount = Math.min(1, rise / BUILD_FULL_DB);
      buildTop = meanAgo(1);
    } else {
      buildAmount = 0;
      if (was) afterBuildUntil = closed + 1 + AFTER_BUILD_BARS;
    }
  }

  return {
    get building() { return building; },
    get buildAmount() { return buildAmount; },
    /** A drop may come now (after a build or in a break). */
    get armed() {
      return Number.isFinite(bar) && bar > quietUntil && (building || bar <= afterBuildUntil || bar <= breakUntil);
    },
    stats,
    reset,
    /**
     * One frame: the beat clock (beats, counting up; not finite without a
     * sure tempo) and the level in dB. Returns 'drop' on the frame a drop
     * is noticed, else null.
     */
    step(beats, levelDb) {
      if (!Number.isFinite(beats)) { if (Number.isFinite(bar)) reset(); return null; }
      const level = Number.isFinite(levelDb) ? Math.max(STRUCTURE_FLOOR_DB, levelDb) : STRUCTURE_FLOOR_DB;
      const now = Math.floor(beats / 4);
      if (Number.isFinite(lastBeats) && (beats < lastBeats || beats - lastBeats > 1)) reset();
      lastBeats = beats;
      if (!Number.isFinite(bar)) bar = now;
      if (now > bar) {
        closeBar(bar);
        bar = now;
        barSum = 0;
        barCount = 0;
        previousTail = tailCount ? tailSum / tailCount : Number.NaN;
        tailSum = 0;
        tailCount = 0;
        beatSum = 0;
        beatCount = 0;
        firstBeatJudged = false;
        nearBarLine = false;
      }
      barSum += level;
      barCount += 1;
      const inBar = beats - now * 4;
      if (inBar >= 3) {
        tailSum += level;
        tailCount += 1;
      }
      if (firstBeatJudged) return null;
      if (inBar < DROP_START_BEATS) nearBarLine = true;
      if (inBar > DROP_LATEST_BEAT || !nearBarLine) {
        firstBeatJudged = true;
        return null;
      }
      if (inBar <= DROP_SAMPLE_BEATS) {
        beatSum += level;
        beatCount += 1;
        return null;
      }
      firstBeatJudged = true;
      const canDrop = (building || bar <= afterBuildUntil || bar <= breakUntil) && bar > quietUntil && filled >= 1;
      if (!canDrop) return null;
      const first = beatSum / beatCount;
      const inBreak = bar <= breakUntil;
      const reference = inBreak ? breakRef : buildTop;
      if (!Number.isFinite(reference)) return null;
      const threshold = Math.max(reference - DROP_FULL_DB, meanAgo(1) + DROP_JUMP_DB, previousTail + DROP_JUMP_DB);
      if (first >= threshold && level >= threshold) {
        stats.drops += 1;
        building = false;
        buildAmount = 0;
        afterBuildUntil = -1;
        breakUntil = -1;
        breakRef = Number.NaN;
        quietUntil = bar + DROP_COOLDOWN_BARS;
        return 'drop';
      }
      return null;
    },
  };
}

/* ---------------- Song structure on the musical clock ---------------- */

/**
 * createSongStructure: build, breakdown, drop, section change and phrase
 * accents, on the musical clock's bars (musical-clock.js) and the music
 * features (music-features.js). Fed once a frame with advance(now, clock,
 * features) after the clock has stepped; step() then hands out the most
 * important event since the last call ('drop' > 'section' > 'phrase', or
 * null) and clears it.
 *
 * Per bar it keeps level, sub, subRatio, centroid, kick presence (the share
 * of its beats with a kick), onset density and the 12-band spectrum (the
 * last SONG_BARS bars). The reference is the median of the last REF_BARS
 * groove bars, frozen through a build and a breakdown.
 *   Tension  0.30 centroidRise (over 4 bars, / 0.5 oct) + 0.25 densityAccel
 *            (1-bar / 8-bar onset density - 1) + 0.20 lowThin ((ref subRatio
 *            - subRatio) / 9 dB) + 0.25 levelRise (over 4 bars, / 6 dB);
 *            attack 1 bar, release 2. `building` from BUILD_ON, until under
 *            BUILD_OFF (entered only with some density or level rise in
 *            it: a change of colour alone is not a build).
 *   Breakdown  a bar with no kick (presence < 0.25 where the reference
 *            has >= 0.6), or sub REF - 8 dB, or level REF - 5 dB. Held up
 *            to BREAKDOWN_MAX_BARS bars (also while the clock coasts), then
 *            it is the new groove.
 *   Drop     armed in a breakdown, in a build or for AFTER_BUILD_BARS after
 *            it. Looked for on every beat (and, with no clock, on any strong
 *            sub onset DROP_ONSET_GAP_S apart), confirmed half a beat later
 *            (120-300 ms): a sub onset (z >= 2 over the last beats) with the
 *            sub back (>= ref - 3 dB, or >= the bar before + 6 dB), or the
 *            level up 3 dB on the bar before and within 2 dB of the
 *            reference. Then DROP_COOLDOWN_BARS bars without another; the
 *            clock's Beat 1 and phrase are moved to it.
 *   Section  at a 4-bar boundary (any bar when the phrase is unsure), the
 *            bar after it against the same bar 4 bars before: 0.5 |dL| / 3 dB + 0.5
 *            spectral distance + 0.4 |dCentroid| / 0.35 oct + 0.4 |dKick|
 *            >= 1. `lift` +1 when the level rose 1.5 dB or the centroid
 *            rose, else -1. SECTION_COOLDOWN_BARS between them; a major one
 *            moves the clock's phrase to it.
 *   Phrase   each phrase start the clock crosses (level 4, 8 or 16).
 * Nothing is allocated per frame.
 */

export const SONG_BARS = 16;
export const REF_BARS = 8;
export const SONG_KICK_HIT_DB = 6;
export const TENSION_WEIGHTS = Object.freeze({ centroid: 0.3, density: 0.25, lowThin: 0.2, level: 0.25 });
export const BUILD_ON = 0.45;
export const BUILD_OFF = 0.3;
export const BUILD_ENERGY_MIN = 0.2;
export const SONG_AFTER_BUILD_BARS = 2;
export const BREAKDOWN_KICK = 0.25;
export const BREAKDOWN_REF_KICK = 0.6;
export const BREAKDOWN_SUB_DB = 8;
export const BREAKDOWN_LEVEL_DB = 5;
export const BREAKDOWN_MAX_BARS = 32;
export const DROP_Z = 2;
export const DROP_SUB_DB = 3;
export const DROP_SUB_JUMP_DB = 6;
export const DROP_LEVEL_JUMP_DB = 3;
export const DROP_LEVEL_REF_DB = 2;
export const DROP_ONSET_GAP_S = 0.25;
export const DROP_CONFIRM_BEATS = 0.5;
export const DROP_CONFIRM_MIN_S = 0.12;
export const DROP_CONFIRM_MAX_S = 0.3;
export const SONG_DROP_COOLDOWN_BARS = 8;
export const DROP_GLOW_BARS = 8;
export const DROP_STATE_BARS = 4;
export const SECTION_SCORE = 1;
export const SECTION_MAJOR = 1.5;
export const SECTION_COOLDOWN_BARS = 4;
export const SECTION_SURE_PHRASE = 0.35;
export const SECTION_LIFT_DB = 1.5;
/** A new section is taken as the groove (its own reference) when its sub is
 *  within REBASE_SUB_DB and its kick presence within REBASE_KICK of the old. */
export const REBASE_SUB_DB = 4;
export const REBASE_KICK = 0.25;
const SONG_SPEC = 12;
const SUB_FLUX_BEATS = 8;
const SUB_FLUX_SD_FLOOR = 1.5;
const LEVEL_BEATS = 4;
const SONG_FLOOR_DB = -120;

const clampUnit = (value) => (value > 0 ? (value < 1 ? value : 1) : 0);

/** The median of the first `n` values of `values`, sorted in `scratch`. */
function medianOf(values, n, scratch) {
  if (!n) return Number.NaN;
  for (let i = 0; i < n; i += 1) {
    const value = values[i];
    let j = i - 1;
    while (j >= 0 && scratch[j] > value) { scratch[j + 1] = scratch[j]; j -= 1; }
    scratch[j + 1] = value;
  }
  return n % 2 ? scratch[(n - 1) / 2] : 0.5 * (scratch[n / 2 - 1] + scratch[n / 2]);
}

export function createSongStructure() {
  // Closed bars, a ring of SONG_BARS.
  const barLevel = new Float64Array(SONG_BARS);
  const barSub = new Float64Array(SONG_BARS);
  const barRatio = new Float64Array(SONG_BARS);
  const barCentroid = new Float64Array(SONG_BARS);
  const barKick = new Float64Array(SONG_BARS);
  const barDensity = new Float64Array(SONG_BARS);
  const barSpec = new Float64Array(SONG_BARS * SONG_SPEC);
  // Groove bars for the reference, a ring of REF_BARS.
  const refLevelRing = new Float64Array(REF_BARS);
  const refSubRing = new Float64Array(REF_BARS);
  const refRatioRing = new Float64Array(REF_BARS);
  const refCentroidRing = new Float64Array(REF_BARS);
  const refKickRing = new Float64Array(REF_BARS);
  const refSpecRing = new Float64Array(REF_BARS * SONG_SPEC);
  const scratch = new Float64Array(REF_BARS);
  // The bar being heard.
  const specSum = new Float64Array(SONG_SPEC);
  const subFluxBeats = new Float64Array(SUB_FLUX_BEATS);
  const beatLevels = new Float64Array(LEVEL_BEATS);

  const state = {
    sectionState: 'idle',
    tension: 0,
    buildAmount: 0,
    armed: false,
    dropGlow: 0,
    lift: 0,
    dropCount: 0,
    sectionCount: 0,
    phraseCount: 0,
    lastPhraseLevel: 0,
  };
  const stats = { builds: 0, breaks: 0, drops: 0, sections: 0, phrases: 0, bars: 0 };
  const ref = { level: Number.NaN, sub: Number.NaN, subRatio: Number.NaN, centroid: Number.NaN, kick: Number.NaN };

  // Mutable numbers live on one object: a double in a closure variable
  // is boxed on every write (16 bytes a frame each), one in an object
  // field is not.
  const v = {
    filled: 0,
    head: 0,
    refFilled: 0,
    refHead: 0,
    frames: 0,
    levelSum: 0,
    subSum: 0,
    ratioSum: 0,
    centroidSum: 0,
    onsetSum: 0,
    beatsInBar: 0,
    kicksInBar: 0,
    beatSubMax: 0,
    subBeatsFilled: 0,
    subBeatsHead: 0,
    buildBars: 0,
    afterBuildUntil: -1,
    breakdownBars: 0,
    dropUntilBar: -1,
    quietUntilBar: -1,
    sectionQuietUntil: -1,
    rebaseAt: -1,
    barsClosed: 0,
    liveBars: 0,
    lastBarSeen: Number.NaN,
    closedBarInPhrase: 0,
    barInPhraseNow: 1,
    pending: 0, // 3 drop, 2 section, 1 phrase
    lastTime: Number.NaN,
    candidateUntil: 0,
    candidateBeats: 0,
    candidateBeatInBar: 1,
    candidateBar: 0,
    candidateFluxMax: 0,
    candidateSub: 0,
    candidateLevel: 0,
    candidateRatio: 0,
    candidateCentroid: 0,
    candidateFrames: 0,
    beatLevelSum: 0,
    beatLevelFrames: 0,
    beatLevelsFilled: 0,
    beatLevelsHead: 0,
    candidateLevelBefore: Number.NaN,
    recentFluxMax: 0,
    recentFluxAt: -Infinity,
    lastOnsetAt: -Infinity,
    lastBeatSeen: Number.NaN,
  };
  let building = false;
  let breakdown = false;
  // The drop candidate.
  let candidate = false;
  let skipBar = false;

  const ago = (back) => (v.head - back + SONG_BARS * 2) % SONG_BARS;

  function clearBarSums() {
    v.frames = 0;
    v.levelSum = 0;
    v.subSum = 0;
    v.ratioSum = 0;
    v.centroidSum = 0;
    v.onsetSum = 0;
    v.beatsInBar = 0;
    v.kicksInBar = 0;
    specSum.fill(0);
  }

  function reset({ hard = true } = {}) {
    v.filled = 0; v.head = 0;
    clearBarSums();
    v.beatSubMax = 0;
    v.subBeatsFilled = 0; v.subBeatsHead = 0;
    building = false; v.buildBars = 0; v.afterBuildUntil = -1;
    v.rebaseAt = -1;
    v.liveBars = 0;
    v.lastBarSeen = Number.NaN;
    v.closedBarInPhrase = 0;
    v.barInPhraseNow = 1;
    v.pending = 0;
    v.lastTime = Number.NaN;
    candidate = false;
    v.candidateUntil = 0;
    v.candidateFrames = 0;
    v.recentFluxMax = 0; v.recentFluxAt = -Infinity; v.lastOnsetAt = -Infinity;
    v.candidateLevelBefore = Number.NaN;
    v.beatLevelSum = 0; v.beatLevelFrames = 0; v.beatLevelsFilled = 0; v.beatLevelsHead = 0;
    v.lastBeatSeen = Number.NaN;
    state.buildAmount = 0;
    state.tension = 0;
    skipBar = !hard;
    // The last phrase level is from before the gap: none until the clock
    // crosses a phrase again (a stale 16 must not flip the colour travel).
    state.lastPhraseLevel = 0;
    if (!hard) {
      state.armed = breakdown;
      if (state.sectionState === 'build') state.sectionState = 'groove';
      return;
    }
    v.refFilled = 0; v.refHead = 0;
    breakdown = false; v.breakdownBars = 0;
    v.dropUntilBar = -1; v.quietUntilBar = -1; v.sectionQuietUntil = -1;
    v.barsClosed = 0;
    ref.level = Number.NaN; ref.sub = Number.NaN; ref.subRatio = Number.NaN; ref.centroid = Number.NaN; ref.kick = Number.NaN;
    state.sectionState = 'idle';
    state.armed = false;
    state.dropGlow = 0;
    state.lift = 0;
    state.dropCount = 0;
    state.sectionCount = 0;
    state.phraseCount = 0;
    state.lastPhraseLevel = 0;
    stats.builds = 0; stats.breaks = 0; stats.drops = 0; stats.sections = 0; stats.phrases = 0; stats.bars = 0;
  }

  function updateReference() {
    ref.level = medianOf(refLevelRing, v.refFilled, scratch);
    ref.sub = medianOf(refSubRing, v.refFilled, scratch);
    ref.subRatio = medianOf(refRatioRing, v.refFilled, scratch);
    ref.centroid = medianOf(refCentroidRing, v.refFilled, scratch);
    ref.kick = medianOf(refKickRing, v.refFilled, scratch);
  }

  function pushReference(slot) {
    refLevelRing[v.refHead] = barLevel[slot];
    refSubRing[v.refHead] = barSub[slot];
    refRatioRing[v.refHead] = barRatio[slot];
    refCentroidRing[v.refHead] = barCentroid[slot];
    refKickRing[v.refHead] = barKick[slot];
    for (let b = 0; b < SONG_SPEC; b += 1) refSpecRing[v.refHead * SONG_SPEC + b] = barSpec[slot * SONG_SPEC + b];
    v.refHead = (v.refHead + 1) % REF_BARS;
    if (v.refFilled < REF_BARS) v.refFilled += 1;
    updateReference();
  }

  /** Spectral distance (mean |dB| / 6) between ring slot `a` and the mean of
   *  the `count` slots from `back` bars ago on. */
  function specDistance(a, back, count) {
    let sum = 0;
    for (let b = 0; b < SONG_SPEC; b += 1) {
      let mean = 0;
      for (let k = 0; k < count; k += 1) mean += barSpec[ago(back + k) * SONG_SPEC + b];
      sum += Math.abs(barSpec[a * SONG_SPEC + b] - mean / count);
    }
    return sum / SONG_SPEC / 6;
  }

  function sectionDistance(last, back) {
    const before = ago(back);
    const dL = Math.abs(barLevel[last] - barLevel[before]);
    const dC = Math.abs(barCentroid[last] - barCentroid[before]);
    const dK = Math.abs(barKick[last] - barKick[before]);
    return 0.5 * dL / 3 + 0.5 * specDistance(last, back, 1) + 0.4 * dC / 0.35 + 0.4 * dK;
  }

  function closeBar(c, clock, live) {
    if (!v.frames) { clearBarSums(); return; }
    const slot = v.head;
    barLevel[slot] = v.levelSum / v.frames;
    barSub[slot] = v.subSum / v.frames;
    barRatio[slot] = v.ratioSum / v.frames;
    barCentroid[slot] = v.centroidSum / v.frames;
    barKick[slot] = v.beatsInBar ? v.kicksInBar / v.beatsInBar : 0;
    barDensity[slot] = v.onsetSum / v.frames;
    for (let b = 0; b < SONG_SPEC; b += 1) barSpec[slot * SONG_SPEC + b] = specSum[b] / v.frames;
    v.head = (v.head + 1) % SONG_BARS;
    if (v.filled < SONG_BARS) v.filled += 1;
    v.barsClosed += 1;
    // (Bars counted on a sure clock in a row: the ones before it are not
    // the music's bars.)
    v.liveBars = live ? v.liveBars + 1 : 0;
    stats.bars += 1;
    clearBarSums();
    const last = ago(1);
    const hasRef = v.refFilled >= 2;

    // Tension.
    let raw = 0;
    let energy = 0;
    if (v.filled >= 5 && hasRef) {
      // Rises that keep on rising (each of the last two bars up on the one
      // before, at the pace of the 4-bar scale): a one-bar step, as into a
      // chorus, is a section change, not a build.
      const centroidRise = clampUnit((4 * Math.min(barCentroid[last] - barCentroid[ago(2)], barCentroid[ago(2)] - barCentroid[ago(3)])) / 0.5);
      let density8 = 0;
      const count = Math.min(8, v.filled);
      for (let k = 1; k <= count; k += 1) density8 += barDensity[ago(k)];
      density8 /= count;
      const densityAccel = density8 > 1e-6 ? clampUnit(barDensity[last] / density8 - 1) : 0;
      const lowThin = clampUnit((ref.subRatio - barRatio[last]) / 9);
      const levelRise = clampUnit((4 * Math.min(barLevel[last] - barLevel[ago(2)], barLevel[ago(2)] - barLevel[ago(3)])) / 6);
      raw = TENSION_WEIGHTS.centroid * centroidRise + TENSION_WEIGHTS.density * densityAccel
        + TENSION_WEIGHTS.lowThin * lowThin + TENSION_WEIGHTS.level * levelRise;
      energy = densityAccel > levelRise ? densityAccel : levelRise;
    }
    const k = raw > state.tension ? 1 - Math.exp(-1) : 1 - Math.exp(-0.5);
    state.tension += (raw - state.tension) * k;
    const bar = c.bar;
    const wasBuilding = building;
    if (!building) {
      if (live && state.tension >= BUILD_ON && energy >= BUILD_ENERGY_MIN && bar > v.quietUntilBar) {
        building = true;
        v.buildBars = 0;
        stats.builds += 1;
      }
    } else if (state.tension < BUILD_OFF) {
      building = false;
    }
    if (building) v.buildBars += 1;
    if (wasBuilding && !building) v.afterBuildUntil = bar + SONG_AFTER_BUILD_BARS;
    state.buildAmount = building ? clampUnit((state.tension - 0.3) / 0.5) * Math.min(1, v.buildBars / 4) : 0;

    // Section change: the bar after a 4-bar boundary against the same bar of
    // the phrase before. (Judged before the breakdown: a quieter new section
    // with its kick and sub is a new groove, not a breakdown.)
    let majorNow = false;
    const sure = c.phraseConfidence >= SECTION_SURE_PHRASE;
    const atBoundary = (v.closedBarInPhrase - 1) % 4 === 0;
    if (live && v.liveBars >= 5 && (!sure || atBoundary) && bar >= v.sectionQuietUntil && bar > v.dropUntilBar) {
      // The same bar of the phrase before (4 bars back): what repeats every
      // phrase (a crash on its first bar, the chord turn) cancels out.
      const before = ago(5);
      const dL = barLevel[last] - barLevel[before];
      const dC = barCentroid[last] - barCentroid[before];
      const score = sectionDistance(last, 5);
      // Require a change on the current bar too. A mixed bar from a
      // previous transition can still differ from a steady bar four on.
      if (score >= (atBoundary ? SECTION_SCORE : SECTION_MAJOR) && sectionDistance(last, 2) >= 0.5 * SECTION_SCORE) {
        state.lift = dL >= SECTION_LIFT_DB || dC > 0 ? 1 : -1;
        state.sectionCount += 1;
        stats.sections += 1;
        v.sectionQuietUntil = bar + SECTION_COOLDOWN_BARS;
        if (v.pending < 2) v.pending = 2;
        if (score >= SECTION_MAJOR) {
          majorNow = true;
          if (live && clock && typeof clock.anchorPhrase === 'function') clock.anchorPhrase(bar - 1);
          // A new section may be the groove now: looked at again a bar on.
          if (!breakdown && !building) v.rebaseAt = bar + 1;
        }
      }
    }

    // After a section change: a full new section (no build, no breakdown,
    // kick and sub there) is the groove now, with its own reference (a verse
    // after a chorus is not a breakdown).
    if (v.rebaseAt >= 0 && bar >= v.rebaseAt) {
      v.rebaseAt = -1;
      if (!building && !breakdown && state.tension < BUILD_OFF && hasRef
        && barSub[last] >= ref.sub - REBASE_SUB_DB && barKick[last] >= ref.kick - REBASE_KICK) {
        v.refFilled = 0;
        v.refHead = 0;
        pushReference(ago(2));
      }
    }
    // Breakdown.
    // (One sub onset in four beats is a bass note, not a kick pattern.)
    const noKick = hasRef && ref.kick >= BREAKDOWN_REF_KICK && barKick[last] <= BREAKDOWN_KICK;
    const lowSub = hasRef && barSub[last] <= ref.sub - BREAKDOWN_SUB_DB;
    const lowLevel = hasRef && barLevel[last] <= ref.level - BREAKDOWN_LEVEL_DB;
    // (Entered only on a sure clock; held on through a coast or a loss of it.
    // A build thins the low end too: while one is on, it is not a breakdown.)
    // Uniform gain moves level and sub together while the relative spectrum
    // and kick rate stay put. Compare against the closest recent groove bar
    // so ordinary bass-note and chord changes do not look like lost drums.
    let gainOnly = false;
    if (!noKick && (lowSub || lowLevel) && barKick[last] >= ref.kick - REBASE_KICK) {
      for (let i = 0; i < v.refFilled; i += 1) {
        if (Math.abs(barRatio[last] - refRatioRing[i]) > 2 || Math.abs(barCentroid[last] - refCentroidRing[i]) > 0.25) continue;
        let distance = 0;
        for (let b = 0; b < SONG_SPEC; b += 1) distance += Math.abs(barSpec[last * SONG_SPEC + b] - refSpecRing[i * SONG_SPEC + b]);
        if (distance <= 3 * SONG_SPEC) { gainOnly = true; break; }
      }
    }
    const quiet = (noKick || lowSub || lowLevel) && !gainOnly && !building;
    const levelOnly = lowLevel && !noKick && !lowSub;
    if (quiet && live && !breakdown && !(levelOnly && majorNow)) {
      breakdown = true;
      v.breakdownBars = 0;
      stats.breaks += 1;
    }
    if (breakdown) {
      if (!quiet) breakdown = false;
      else {
        v.breakdownBars += 1;
        if (v.breakdownBars > BREAKDOWN_MAX_BARS) {
          // So long it is the groove now: a new reference from here.
          breakdown = false;
          v.refFilled = 0;
          v.refHead = 0;
        }
      }
    }

    // The reference follows the groove only.
    if (live && !building && !breakdown) pushReference(last);


  }

  function confirmDrop(c, clock, live) {
    candidate = false;
    if (!v.candidateFrames) return;
    const sub = v.candidateSub / v.candidateFrames;
    const level = v.candidateLevel / v.candidateFrames;
    const last = ago(1);
    const prevSub = v.filled ? barSub[last] : SONG_FLOOR_DB;
    const prevLevel = v.filled ? barLevel[last] : SONG_FLOOR_DB;
    let mean = 0;
    for (let i = 0; i < v.subBeatsFilled; i += 1) mean += subFluxBeats[i];
    mean = v.subBeatsFilled ? mean / v.subBeatsFilled : 0;
    let variance = 0;
    for (let i = 0; i < v.subBeatsFilled; i += 1) variance += (subFluxBeats[i] - mean) ** 2;
    const sd = Math.max(SUB_FLUX_SD_FLOOR, v.subBeatsFilled ? Math.sqrt(variance / v.subBeatsFilled) : 0);
    const z = (v.candidateFluxMax - mean) / sd;
    const hasRef = Number.isFinite(ref.sub);
    // (The jump over the bar before counts only after a high-passed build;
    // in a breakdown a bass note moving down can make that jump.)
    const afterBuild = building || v.candidateBar <= v.afterBuildUntil;
    const subBack = (hasRef && sub >= ref.sub - DROP_SUB_DB) || (afterBuild && sub >= prevSub + DROP_SUB_JUMP_DB);
    const kickDrop = z >= DROP_Z && subBack;
    const before = Number.isFinite(v.candidateLevelBefore) && v.candidateLevelBefore > prevLevel ? v.candidateLevelBefore : prevLevel;
    // (With the low end coming back, not thinning further: the loud top of a
    // build is not a drop.)
    const balanceChanged = v.filled && (Math.abs(v.candidateRatio / v.candidateFrames - barRatio[last]) > 2
      || Math.abs(v.candidateCentroid / v.candidateFrames - barCentroid[last]) > 0.25
      || barKick[last] <= BREAKDOWN_KICK);
    const levelDrop = (afterBuild || balanceChanged) && level >= before + DROP_LEVEL_JUMP_DB
      && (!Number.isFinite(ref.level) || level >= ref.level - DROP_LEVEL_REF_DB) && sub >= prevSub - 1;
    if (!kickDrop && !levelDrop) return;
    stats.drops += 1;
    state.dropCount += 1;
    state.dropGlow = 1;
    v.pending = 3;
    building = false;
    v.buildBars = 0;
    breakdown = false;
    v.breakdownBars = 0;
    v.afterBuildUntil = -1;
    state.buildAmount = 0;
    if (live && clock && typeof clock.anchorDownbeat === 'function' && v.candidateBeatInBar !== 1) clock.anchorDownbeat(v.candidateBeats);
    const bar = Number.isFinite(c.bar) ? c.bar : v.candidateBar;
    if (live && clock && typeof clock.anchorPhrase === 'function') clock.anchorPhrase(bar);
    v.quietUntilBar = bar + SONG_DROP_COOLDOWN_BARS;
    v.dropUntilBar = bar + DROP_STATE_BARS;
    v.sectionQuietUntil = Math.max(v.sectionQuietUntil, bar + SECTION_COOLDOWN_BARS);
  }

  /** One frame. `clock`: the musical clock (createMusicalClock: its state
   *  and anchors), `features`: the music features of this frame. */
  function advance(now, clock, features) {
    const c = clock && clock.state ? clock.state : clock;
    const time = Number(now);
    if (!c || !features || !Number.isFinite(time)) return state;
    const dt = Number.isFinite(v.lastTime) && time > v.lastTime ? time - v.lastTime : 0;
    v.lastTime = time;
    const live = c.clockState === 'locked' || c.clockState === 'coasting';
    const spb = 60 / (c.bpm > 0 ? c.bpm : 120);

    // Bars and beats from the clock.
    const beatIndex = Math.floor(c.beats);
    const newBeat = Number.isFinite(v.lastBeatSeen) && beatIndex > v.lastBeatSeen;
    if (newBeat) {
      v.beatsInBar += 1;
      if (v.beatSubMax >= SONG_KICK_HIT_DB) v.kicksInBar += 1;
      subFluxBeats[v.subBeatsHead] = v.beatSubMax;
      v.subBeatsHead = (v.subBeatsHead + 1) % SUB_FLUX_BEATS;
      if (v.subBeatsFilled < SUB_FLUX_BEATS) v.subBeatsFilled += 1;
      v.beatSubMax = 0;
      if (v.beatLevelFrames) {
        beatLevels[v.beatLevelsHead] = v.beatLevelSum / v.beatLevelFrames;
        v.beatLevelsHead = (v.beatLevelsHead + 1) % LEVEL_BEATS;
        if (v.beatLevelsFilled < LEVEL_BEATS) v.beatLevelsFilled += 1;
      }
      v.beatLevelSum = 0;
      v.beatLevelFrames = 0;
    }
    v.lastBeatSeen = beatIndex;
    if (!Number.isFinite(v.lastBarSeen)) v.lastBarSeen = c.bar;
    if (c.bar !== v.lastBarSeen) {
      v.closedBarInPhrase = c.barCrossed && Number.isInteger(c.barInPhrase)
        ? (c.barInPhrase === 1 ? 16 : c.barInPhrase - 1) : v.barInPhraseNow;
      if (skipBar || c.bar - v.lastBarSeen !== 1) clearBarSums();
      else closeBar(c, clock?.state ? clock : null, live);
      skipBar = false;
      v.lastBarSeen = c.bar;
    }
    v.barInPhraseNow = c.barInPhrase;

    // This frame into the bar.
    if (features.active) {
      v.frames += 1;
      v.levelSum += features.level;
      v.subSum += features.sub;
      v.ratioSum += features.subRatio;
      v.centroidSum += features.centroid;
      v.onsetSum += features.onset;
      for (let b = 0; b < SONG_SPEC; b += 1) specSum[b] += features.spec12[b];
    } else {
      v.frames += 1;
      v.levelSum += SONG_FLOOR_DB;
      v.subSum += SONG_FLOOR_DB;
      v.ratioSum += 0;
      v.centroidSum += 0;
      for (let b = 0; b < SONG_SPEC; b += 1) specSum[b] += -60;
    }
    const flux = features.active ? features.subFlux : 0;
    if (c.beats - Math.floor(c.beats) < DROP_CONFIRM_BEATS) {
      v.beatLevelSum += features.active ? features.level : SONG_FLOOR_DB;
      v.beatLevelFrames += 1;
    }
    if (flux > v.beatSubMax) v.beatSubMax = flux;

    // Phrase accents.
    if (live && c.phraseCrossed) {
      state.phraseCount += 1;
      stats.phrases += 1;
      state.lastPhraseLevel = c.crossedPhraseLevel;
      if (v.pending < 1) v.pending = 1;
    }

    // The glow fades over DROP_GLOW_BARS bars (1 on the drop's own frame).
    if (state.dropGlow > 0 && dt > 0) {
      state.dropGlow -= dt / (DROP_GLOW_BARS * 4 * spb);
      if (state.dropGlow < 0) state.dropGlow = 0;
    }

    // Drops.
    const bar = c.bar;
    const armed = bar > v.quietUntilBar && (breakdown || building || bar <= v.afterBuildUntil);
    state.armed = armed;
    if (flux >= v.recentFluxMax || time - v.recentFluxAt > 0.2 * spb) { v.recentFluxMax = flux; v.recentFluxAt = time; }
    if (!candidate && armed) {
      let open = false;
      if (live && newBeat) open = true;
      else if (!live && flux >= SONG_KICK_HIT_DB && time - v.lastOnsetAt >= DROP_ONSET_GAP_S) open = true;
      if (open) {
        candidate = true;
        const wait = DROP_CONFIRM_BEATS * spb;
        v.candidateUntil = time + (wait < DROP_CONFIRM_MIN_S ? DROP_CONFIRM_MIN_S : (wait > DROP_CONFIRM_MAX_S ? DROP_CONFIRM_MAX_S : wait));
        v.candidateBeats = live ? Math.round(c.beats) : c.beats;
        v.candidateBeatInBar = c.beatInBar;
        v.candidateBar = bar;
        v.candidateFluxMax = time - v.recentFluxAt <= 0.2 * spb ? v.recentFluxMax : 0;
        // The loudest of the last beats (their first halves, as the
        // candidate is measured): a level jump is over that, not over the
        // gaps between the kicks of a sparse pattern or a crescendo's start.
        let loudest = Number.NaN;
        for (let i = 0; i < v.beatLevelsFilled; i += 1) if (!(beatLevels[i] <= loudest)) loudest = beatLevels[i];
        v.candidateLevelBefore = loudest;
        v.candidateSub = 0;
        v.candidateLevel = 0;
        v.candidateRatio = 0;
        v.candidateCentroid = 0;
        v.candidateFrames = 0;
      }
    }
    if (flux >= SONG_KICK_HIT_DB) v.lastOnsetAt = time;
    if (candidate) {
      if (flux > v.candidateFluxMax) v.candidateFluxMax = flux;
      v.candidateSub += features.active ? features.sub : SONG_FLOOR_DB;
      v.candidateLevel += features.active ? features.level : SONG_FLOOR_DB;
      v.candidateRatio += features.active ? features.subRatio : 0;
      v.candidateCentroid += features.active ? features.centroid : 0;
      v.candidateFrames += 1;
      if (time >= v.candidateUntil) {
        confirmDrop(c, clock?.state ? clock : null, live);
        if (c.bar !== v.lastBarSeen) {
          // The drop relabelled the current beat as a new bar. Discard the
          // partial old bar instead of closing it as a full one next frame.
          clearBarSums();
          v.lastBarSeen = c.bar;
          v.barInPhraseNow = c.barInPhrase;
          skipBar = true;
        }
      }
    }

    state.sectionState = v.filled < 1 && !live && !breakdown ? 'idle'
      : (c.bar <= v.dropUntilBar && state.dropCount > 0 ? 'drop'
        : (breakdown ? 'breakdown' : (building ? 'build' : 'groove')));
    return state;
  }

  /** The most important event since the last call ('drop' > 'section' >
   *  'phrase'), or null; cleared once read. */
  function step() {
    const event = v.pending === 3 ? 'drop' : (v.pending === 2 ? 'section' : (v.pending === 1 ? 'phrase' : null));
    v.pending = 0;
    return event;
  }

  reset();
  return {
    advance,
    step,
    state,
    stats,
    reset,
    /** The reference (medians of the last groove bars; for checking). */
    reference: ref,
    get building() { return building; },
    get buildAmount() { return state.buildAmount; },
    get armed() { return state.armed; },
  };
}
