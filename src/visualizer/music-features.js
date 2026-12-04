/**
 * Music features: one pass over the analyser's float dB spectrum a frame,
 * for the musical clock (musical-clock.js) and the song structure
 * (structure.js createSongStructure).
 *
 * Per frame, from the bins up to MAX_HZ (dB to power through a lookup table
 * of 481 entries, 0.25 dB steps over -120..0 dB):
 *   - four bands, each the mean power of its bins in dB, floored
 *     BAND_FLOOR_DB under the loudest: sub 30-120 Hz, body 150-900 Hz,
 *     mid 900-3000 Hz, air 3000-12000 Hz;
 *   - flux per band: how far the band rose over its follower (time based:
 *     80 ms sub, 60 ms body, 45 ms mid, 30 ms air), never below 0 and capped
 *     at FLUX_CAP_DB;
 *   - the onset function: 0.5 sub + 0.3 body + 0.2 air flux, each divided by
 *     its own running mean over ONSET_MEAN_S (so it does not depend on how
 *     loud the music is);
 *   - the centroid (log2 Hz), subRatio (sub dB less the mean dB of all the
 *     bins read), a 12-band log spectrum (`spec12`, dB under its loudest band,
 *     for spectral novelty) and the loudest bin in 40-250 Hz (`bassBin`,
 *     `bassHz`, `bassNote` as a MIDI note number) as a bass-note proxy.
 * The onset function and the sub, body and air flux are also drawn onto a
 * fixed GRID_HZ grid as straight lines between frames, into rings of
 * RING_CELLS cells (12 s), so the clock reads the same whatever the frame
 * rate. A frame's values are placed half a frame back (the change happened
 * somewhere in the time since the last frame).
 *
 * Nothing is allocated per frame: one output object, typed arrays made at
 * creation (the per-bin tables again only when the FFT size changes).
 */

export const MAX_HZ = 12000;
export const GRID_HZ = 60;
const GRID_GAP_S = 0.2;
export const RING_CELLS = 720;
export const FLUX_CAP_DB = 24;
export const BAND_FLOOR_DB = 60;
export const ONSET_MEAN_S = 4;
/** The smallest running mean an onset part is divided by (dB): a quiet
 *  passage with tiny wobbles does not read as strong onsets. */
export const ONSET_MEAN_FLOOR_DB = 1;
export const FOLLOW_S = Object.freeze({ sub: 0.08, body: 0.06, mid: 0.045, air: 0.03 });
export const ONSET_WEIGHTS = Object.freeze({ sub: 0.5, body: 0.3, air: 0.2 });
export const BANDS = Object.freeze({
  sub: [30, 120], body: [150, 900], mid: [900, 3000], air: [3000, 12000],
});
export const BASS_HZ = Object.freeze([40, 250]);
export const SPEC_BANDS = 12;
const SPEC_LOW_HZ = 30;
/** The quietest level read (dB): silence reads this. */
export const FEATURE_FLOOR_DB = -120;

const LUT_SIZE = 481;
const DB_TO_POWER = new Float64Array(LUT_SIZE);
for (let index = 0; index < LUT_SIZE; index += 1) DB_TO_POWER[index] = 10 ** ((-120 + index * 0.25) / 10);

/** Power of a dB value through the table (clamped to -120..0 dB). */
export function dbToPower(db) {
  if (!(db > -120) || !Number.isFinite(db)) return DB_TO_POWER[0];
  if (db >= 0) return DB_TO_POWER[LUT_SIZE - 1];
  return DB_TO_POWER[Math.round((db + 120) * 4)];
}

const toDb = (power) => (power > 1e-12 ? 10 * Math.log10(power) : FEATURE_FLOOR_DB);
const BAND_NONE = 0;
const BAND_SUB = 1;
const BAND_BODY = 2;
const BAND_MID = 3;
const BAND_AIR = 4;

export function createMusicFeatures() {
  const spec12 = new Float32Array(SPEC_BANDS);
  const specSum = new Float64Array(SPEC_BANDS);
  const specCount = new Float64Array(SPEC_BANDS);
  const ring = {
    onset: new Float32Array(RING_CELLS),
    sub: new Float32Array(RING_CELLS),
    body: new Float32Array(RING_CELLS),
    air: new Float32Array(RING_CELLS),
    /** Where the next cell goes. */
    head: 0,
    /** Cells written since the reset (counting up). */
    count: 0,
    /** The time of the next cell (s). */
    nextAt: Number.NaN,
  };
  const features = {
    active: false,
    time: 0,
    dt: 0,
    level: FEATURE_FLOOR_DB,
    totalDb: FEATURE_FLOOR_DB,
    sub: FEATURE_FLOOR_DB,
    body: FEATURE_FLOOR_DB,
    mid: FEATURE_FLOOR_DB,
    air: FEATURE_FLOOR_DB,
    subFlux: 0,
    bodyFlux: 0,
    midFlux: 0,
    airFlux: 0,
    onset: 0,
    centroid: 0,
    subRatio: 0,
    spec12,
    bassBin: -1,
    bassHz: 0,
    bassNote: -1,
    ring,
    frames: 0,
  };

  // Per-bin tables for the current FFT layout.
  // Mutable numbers live on one object: a double in a closure variable
  // is boxed on every write (16 bytes a frame each), one in an object
  // field is not.
  const v = {
    layoutBins: 0,
    layoutHz: 0,
    lastBin: 0,
    bassFrom: 0,
    bassTo: -1,
    countSub: 0,
    countBody: 0,
    countMid: 0,
    countAir: 0,
    followSub: Number.NaN,
    followBody: Number.NaN,
    followMid: Number.NaN,
    followAir: Number.NaN,
    meanSub: ONSET_MEAN_FLOOR_DB,
    meanBody: ONSET_MEAN_FLOOR_DB,
    meanAir: ONSET_MEAN_FLOOR_DB,
    lastTime: Number.NaN,
    lastAt: Number.NaN,
    lastOnset: 0,
    lastSub: 0,
    lastBody: 0,
    lastAir: 0,
  };
  let bandOf = new Uint8Array(0);
  let specOf = new Int8Array(0);
  let logHz = new Float32Array(0);

  // Followers and onset means.

  function layout(bins, binHz) {
    v.layoutBins = bins;
    v.layoutHz = binHz;
    v.lastBin = Math.min(bins - 1, Math.floor(MAX_HZ / binHz));
    bandOf = new Uint8Array(v.lastBin + 1);
    specOf = new Int8Array(v.lastBin + 1);
    logHz = new Float32Array(v.lastBin + 1);
    v.countSub = 0; v.countBody = 0; v.countMid = 0; v.countAir = 0;
    specCount.fill(0);
    v.bassFrom = Math.max(1, Math.ceil(BASS_HZ[0] / binHz));
    v.bassTo = Math.min(v.lastBin, Math.floor(BASS_HZ[1] / binHz));
    const specSpan = Math.log2(MAX_HZ / SPEC_LOW_HZ);
    for (let bin = 0; bin <= v.lastBin; bin += 1) {
      const hz = bin * binHz;
      logHz[bin] = hz > 0 ? Math.log2(hz) : 0;
      let band = BAND_NONE;
      if (hz >= BANDS.sub[0] && hz < BANDS.sub[1]) { band = BAND_SUB; v.countSub += 1; }
      else if (hz >= BANDS.body[0] && hz < BANDS.body[1]) { band = BAND_BODY; v.countBody += 1; }
      else if (hz >= BANDS.mid[0] && hz < BANDS.mid[1]) { band = BAND_MID; v.countMid += 1; }
      else if (hz >= BANDS.air[0] && hz <= BANDS.air[1]) { band = BAND_AIR; v.countAir += 1; }
      bandOf[bin] = band;
      if (hz >= SPEC_LOW_HZ) {
        const spec = Math.min(SPEC_BANDS - 1, Math.floor((Math.log2(hz / SPEC_LOW_HZ) / specSpan) * SPEC_BANDS));
        specOf[bin] = spec;
        specCount[spec] += 1;
      } else {
        specOf[bin] = -1;
      }
    }
  }

  /** Draws the frame's values onto the grid, as lines from the last frame's,
   *  up to time `at`. */
  function drawGrid(at, onset, sub, body, air) {
    if (!Number.isFinite(ring.nextAt)) {
      ring.nextAt = at;
      v.lastAt = at - 1 / GRID_HZ;
    }
    const span = at - v.lastAt;
    const gap = span > GRID_GAP_S;
    // Start a fresh segment after a transport gap. Fill missed cells with
    // silence and keep the current reading as the first real sample.
    if (gap) ring.nextAt = at - Math.min(RING_CELLS - 1, Math.floor((at - ring.nextAt) * GRID_HZ) + 1) / GRID_HZ;
    for (let written = 0; written < RING_CELLS && ring.nextAt <= at + 1e-9; written += 1) {
      const share = span > 0 ? (ring.nextAt - v.lastAt) / span : 1;
      const k = Math.max(0, Math.min(1, share));
      const missed = gap && ring.nextAt < at - 1e-9;
      const head = ring.head;
      ring.onset[head] = missed ? 0 : v.lastOnset + (onset - v.lastOnset) * k;
      ring.sub[head] = missed ? 0 : v.lastSub + (sub - v.lastSub) * k;
      ring.body[head] = missed ? 0 : v.lastBody + (body - v.lastBody) * k;
      ring.air[head] = missed ? 0 : v.lastAir + (air - v.lastAir) * k;
      ring.head = head + 1 === RING_CELLS ? 0 : head + 1;
      ring.count += 1;
      ring.nextAt += 1 / GRID_HZ;
    }
    v.lastAt = at;
    v.lastOnset = onset;
    v.lastSub = sub;
    v.lastBody = body;
    v.lastAir = air;
  }

  function silent(now, dt, levelDb) {
    features.active = false;
    features.level = Number.isFinite(levelDb) ? Math.max(FEATURE_FLOOR_DB, levelDb) : FEATURE_FLOOR_DB;
    features.totalDb = FEATURE_FLOOR_DB;
    features.sub = FEATURE_FLOOR_DB;
    features.body = FEATURE_FLOOR_DB;
    features.mid = FEATURE_FLOOR_DB;
    features.air = FEATURE_FLOOR_DB;
    features.subFlux = 0;
    features.bodyFlux = 0;
    features.midFlux = 0;
    features.airFlux = 0;
    features.onset = 0;
    features.subRatio = 0;
    features.centroid = 0;
    features.bassBin = -1;
    features.bassHz = 0;
    features.bassNote = -1;
    for (let index = 0; index < SPEC_BANDS; index += 1) spec12[index] = -BAND_FLOOR_DB;
    v.followSub = Number.NaN;
    v.followBody = Number.NaN;
    v.followMid = Number.NaN;
    v.followAir = Number.NaN;
    drawGrid(now - (dt > 0 ? Math.min(dt, 0.1) / 2 : 0), 0, 0, 0, 0);
    return features;
  }

  /** The band's flux and its follower moved on. */
  function flux(db, follow, dt, tau) {
    if (!Number.isFinite(follow)) return 0;
    const rise = db - follow;
    return rise > 0 ? (rise < FLUX_CAP_DB ? rise : FLUX_CAP_DB) : 0;
  }
  const follow = (db, followed, dt, tau) => (Number.isFinite(followed)
    ? followed + (db - followed) * (1 - Math.exp(-(dt > 0 ? dt : 0) / tau))
    : db);

  function step(now, analysis, levelDb) {
    const time = Number(now);
    if (!Number.isFinite(time)) return features;
    const dt = Number.isFinite(v.lastTime) && time > v.lastTime ? time - v.lastTime : 0;
    if (!Number.isFinite(dt)) return features;
    if (time < v.lastTime) reset();
    v.lastTime = time;
    if (dt > GRID_GAP_S) {
      v.followSub = v.followBody = v.followMid = v.followAir = Number.NaN;
    }
    features.time = time;
    features.dt = dt;
    features.frames += 1;
    const db = analysis && analysis.active !== false ? analysis.spectrumDb : null;
    const sampleRate = analysis ? Number(analysis.sampleRate) : 0;
    const fftSize = analysis ? Number(analysis.fftSize) : 0;
    const binHz = sampleRate / fftSize;
    if (!db?.length || !(sampleRate > 0) || !(fftSize > 0)
      || !Number.isFinite(sampleRate) || !Number.isFinite(fftSize)
      || !Number.isFinite(binHz) || !(binHz > 0)) return silent(time, dt, levelDb);
    if (db.length !== v.layoutBins || binHz !== v.layoutHz) layout(db.length, binHz);

    let sumSub = 0; let sumBody = 0; let sumMid = 0; let sumAir = 0;
    let total = 0; let centroidSum = 0;
    let bassBin = -1; let bassDb = -Infinity;
    for (let index = 0; index < SPEC_BANDS; index += 1) specSum[index] = 0;
    for (let bin = 1; bin <= v.lastBin; bin += 1) {
      const value = Number.isFinite(db[bin]) ? db[bin] : FEATURE_FLOOR_DB;
      const power = !(value > -120) ? DB_TO_POWER[0] : (value >= 0 ? DB_TO_POWER[LUT_SIZE - 1] : DB_TO_POWER[Math.round((value + 120) * 4)]);
      total += power;
      centroidSum += power * logHz[bin];
      switch (bandOf[bin]) {
        case BAND_SUB: sumSub += power; break;
        case BAND_BODY: sumBody += power; break;
        case BAND_MID: sumMid += power; break;
        case BAND_AIR: sumAir += power; break;
        default: break;
      }
      const spec = specOf[bin];
      if (spec >= 0) specSum[spec] += power;
      if (bin >= v.bassFrom && bin <= v.bassTo && value > bassDb) { bassDb = value; bassBin = bin; }
    }
    if (!(total > DB_TO_POWER[0] * v.lastBin * 1.0001)) return silent(time, dt, levelDb);

    let sub = toDb(v.countSub ? sumSub / v.countSub : 0);
    let body = toDb(v.countBody ? sumBody / v.countBody : 0);
    let mid = toDb(v.countMid ? sumMid / v.countMid : 0);
    let air = toDb(v.countAir ? sumAir / v.countAir : 0);
    const loudest = Math.max(sub, body, mid, air);
    const floor = loudest - BAND_FLOOR_DB;
    if (sub < floor) sub = floor;
    if (body < floor) body = floor;
    if (mid < floor) mid = floor;
    if (air < floor) air = floor;
    const totalDb = toDb(total / v.lastBin);

    const subFlux = flux(sub, v.followSub, dt, FOLLOW_S.sub);
    const bodyFlux = flux(body, v.followBody, dt, FOLLOW_S.body);
    const midFlux = flux(mid, v.followMid, dt, FOLLOW_S.mid);
    const airFlux = flux(air, v.followAir, dt, FOLLOW_S.air);
    v.followSub = follow(sub, v.followSub, dt, FOLLOW_S.sub);
    v.followBody = follow(body, v.followBody, dt, FOLLOW_S.body);
    v.followMid = follow(mid, v.followMid, dt, FOLLOW_S.mid);
    v.followAir = follow(air, v.followAir, dt, FOLLOW_S.air);

    // Each onset part over its own running mean (the mean moved on after,
    // so an onset is measured against what came before it).
    const onset = ONSET_WEIGHTS.sub * (subFlux / v.meanSub)
      + ONSET_WEIGHTS.body * (bodyFlux / v.meanBody)
      + ONSET_WEIGHTS.air * (airFlux / v.meanAir);
    if (dt > 0) {
      const k = 1 - Math.exp(-dt / ONSET_MEAN_S);
      v.meanSub = Math.max(ONSET_MEAN_FLOOR_DB, v.meanSub + (subFlux - v.meanSub) * k);
      v.meanBody = Math.max(ONSET_MEAN_FLOOR_DB, v.meanBody + (bodyFlux - v.meanBody) * k);
      v.meanAir = Math.max(ONSET_MEAN_FLOOR_DB, v.meanAir + (airFlux - v.meanAir) * k);
    }

    let specTop = -Infinity;
    for (let index = 0; index < SPEC_BANDS; index += 1) {
      const value = toDb(specCount[index] ? specSum[index] / specCount[index] : 0);
      spec12[index] = value;
      if (value > specTop) specTop = value;
    }
    for (let index = 0; index < SPEC_BANDS; index += 1) {
      const value = spec12[index] - specTop;
      spec12[index] = value < -BAND_FLOOR_DB ? -BAND_FLOOR_DB : value;
    }

    features.active = true;
    features.level = Number.isFinite(levelDb) ? Math.max(FEATURE_FLOOR_DB, levelDb) : totalDb;
    features.totalDb = totalDb;
    features.sub = sub;
    features.body = body;
    features.mid = mid;
    features.air = air;
    features.subFlux = subFlux;
    features.bodyFlux = bodyFlux;
    features.midFlux = midFlux;
    features.airFlux = airFlux;
    features.onset = onset;
    features.centroid = centroidSum / total;
    features.subRatio = sub - totalDb;
    if (bassBin > 0 && bassDb > loudest - 40) {
      features.bassBin = bassBin;
      features.bassHz = bassBin * binHz;
      features.bassNote = Math.round(69 + 12 * Math.log2(features.bassHz / 440));
    } else {
      features.bassBin = -1;
      features.bassHz = 0;
      features.bassNote = -1;
    }
    drawGrid(time - (dt > 0 ? Math.min(dt, 0.1) / 2 : 0), onset, subFlux, bodyFlux, airFlux);
    return features;
  }

  function reset() {
    v.followSub = Number.NaN;
    v.followBody = Number.NaN;
    v.followMid = Number.NaN;
    v.followAir = Number.NaN;
    v.meanSub = ONSET_MEAN_FLOOR_DB;
    v.meanBody = ONSET_MEAN_FLOOR_DB;
    v.meanAir = ONSET_MEAN_FLOOR_DB;
    v.lastTime = Number.NaN;
    v.lastAt = Number.NaN;
    v.lastOnset = 0; v.lastSub = 0; v.lastBody = 0; v.lastAir = 0;
    ring.onset.fill(0);
    ring.sub.fill(0);
    ring.body.fill(0);
    ring.air.fill(0);
    ring.head = 0;
    ring.count = 0;
    ring.nextAt = Number.NaN;
    features.active = false;
    features.frames = 0;
    features.onset = 0;
    features.subFlux = 0;
    features.bodyFlux = 0;
    features.midFlux = 0;
    features.airFlux = 0;
  }

  return { step, reset, features, ring };
}

/** Copies the last `length` cells of a ring into `out` (oldest first).
 *  Returns how many were copied (fewer when fewer were written). */
export function readRing(ringArray, ring, length, out) {
  const n = Math.min(length, ring.count, RING_CELLS, out.length);
  let index = ring.head - n;
  if (index < 0) index += RING_CELLS;
  for (let k = 0; k < n; k += 1) {
    out[k] = ringArray[index];
    index += 1;
    if (index === RING_CELLS) index = 0;
  }
  return n;
}
