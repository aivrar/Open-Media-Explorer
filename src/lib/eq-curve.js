export const EQ_BAND_COUNT = 10;
export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;
export const EQ_PREAMP_MIN_DB = -12;
export const EQ_PREAMP_MAX_DB = 6;
export const EQ_GAIN_STEP_DB = 0.5;

export function roundEqDb(value) {
  return Math.round(value / EQ_GAIN_STEP_DB) * EQ_GAIN_STEP_DB || 0;
}

function clampDb(value, minimum = EQ_MIN_DB, maximum = EQ_MAX_DB) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(minimum, Math.min(maximum, number));
}

export const DE_ESSER_DEFAULT_HZ = 6000;
export const DE_ESSER_MIN_HZ = 4000;
export const DE_ESSER_MAX_HZ = 10000;

// The audio graph cancels makeup gain, leaving the hard-knee reduction
// at full scale. Use the same settings for the graph and its preview.
export function deEsserSettings(curve, sampleRate) {
  const maxFrequency = Math.min(DE_ESSER_MAX_HZ, sampleRate * 0.45);
  const active = curve.deEsser > 0 && !curve.bypassed && maxFrequency >= DE_ESSER_MIN_HZ;
  // A context below the supported frequency range uses unity recombination.
  const frequency = Math.min(curve.deEsserFreq, maxFrequency);
  const amount = Math.max(1, curve.deEsser);
  const threshold = amount <= 50 ? -12 - 14 * (amount - 1) / 49 : -26 - 16 * (amount - 50) / 50;
  const ratio = amount <= 50 ? 3 + 5 * (amount - 1) / 49 : 8 + 6 * (amount - 50) / 50;
  const maxReduction = active ? -threshold * (1 - 1 / ratio) : 0;
  return { active, frequency, amount, threshold, ratio, maxReduction };
}

// Two cascaded Butterworth high passes give r^4 / (1 + r^4) in amplitude.
// Web Audio's digital biquads use the bilinear frequency ratio.
export function deEsserHighBand(hz, crossover, sampleRate) {
  const angle = Math.PI / sampleRate;
  const ratio = Math.tan(Math.min(hz, 0.499 * sampleRate) * angle) / Math.tan(crossover * angle);
  const power = ratio ** 4;
  return power / (1 + power);
}

function boundedInteger(value, minimum, maximum, fallback) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, Math.round(number))) : fallback;
}

export const EQ_MIN_Q = 0.25;
export const EQ_MAX_Q = 8;
export const EQ_FILTER_Q = Math.SQRT2;
export const EQ_DEFAULT_Q = Object.freeze([1, ...Array(EQ_BAND_COUNT - 2).fill(EQ_FILTER_Q), 1]);
export const EQ_HPF_MIN_HZ = 20;
export const EQ_HPF_MAX_HZ = 600;
export const EQ_LPF_MIN_HZ = 1000;
export const EQ_LPF_MAX_HZ = 20000;
export const EQ_PASS_FILTER_Q = Math.SQRT1_2;
export const EQ_PASS_FILTER_Q_DB = 20 * Math.log10(EQ_PASS_FILTER_Q);
export const EQ_PASS_SLOPES = Object.freeze([12, 24, 48]);
export const DEFAULT_EQ_PASS_SLOPE = 12;
export const EQ_PASS_STAGE_COUNT = 4;
export const EQ_PASS_BUTTERWORTH_Q = Object.freeze({
  12: Object.freeze([Math.SQRT1_2]),
  24: Object.freeze([0.54119610, 1.30656296]),
  48: Object.freeze([0.50979558, 0.60134489, 0.89997622, 2.56291545]),
});
export const EQ_PASS_BUTTERWORTH_Q_DB = Object.freeze({
  12: Object.freeze(EQ_PASS_BUTTERWORTH_Q[12].map((q) => 20 * Math.log10(q))),
  24: Object.freeze(EQ_PASS_BUTTERWORTH_Q[24].map((q) => 20 * Math.log10(q))),
  48: Object.freeze(EQ_PASS_BUTTERWORTH_Q[48].map((q) => 20 * Math.log10(q))),
});

export function normalizeEqPassSlope(value) {
  if (typeof value === 'boolean') return DEFAULT_EQ_PASS_SLOPE;
  const number = Number(value);
  return EQ_PASS_SLOPES.includes(number) ? number : DEFAULT_EQ_PASS_SLOPE;
}

function clampCutoffHz(value, minimum, maximum) {
  if (typeof value === 'boolean') return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.round(Math.max(minimum, Math.min(maximum, number)));
}

export function normalizeEqCurve(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const bands = Array.from({ length: EQ_BAND_COUNT }, (_, index) => clampDb(source.bands?.[index]));
  const presetId = typeof source.presetId === 'string' && source.presetId.trim()
    ? source.presetId.trim().slice(0, 128)
    : 'flat';
  return {
    ...source,
    preamp: clampDb(source.preamp, EQ_PREAMP_MIN_DB, EQ_PREAMP_MAX_DB),
    bands,
    q: EQ_DEFAULT_Q.map((fallback, index) => {
      const q = Number(source.q?.[index]);
      return q > 0 && Number.isFinite(q) ? Math.max(EQ_MIN_Q, Math.min(EQ_MAX_Q, q)) : fallback;
    }),
    highPassHz: clampCutoffHz(source.highPassHz, EQ_HPF_MIN_HZ, EQ_HPF_MAX_HZ),
    lowPassHz: clampCutoffHz(source.lowPassHz, EQ_LPF_MIN_HZ, EQ_LPF_MAX_HZ),
    passSlope: normalizeEqPassSlope(source.passSlope),
    deEsser: boundedInteger(source.deEsser, 0, 100, 0),
    deEsserFreq: boundedInteger(source.deEsserFreq, DE_ESSER_MIN_HZ, DE_ESSER_MAX_HZ, DE_ESSER_DEFAULT_HZ),
    presetId,
    bypassed: source.bypassed === true,
  };
}

export function cloneEqCurve(value) {
  return normalizeEqCurve(value);
}
