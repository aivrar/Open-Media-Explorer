/**
 * The band the Tuner dial is on, for code that must not load the Tuner to ask
 * (a playlist dropped on the window picks the band of new channels). The Tuner
 * registers its own reader when its module loads; before that there is no
 * band to report, and the answer is an empty string.
 */

let reader = () => '';

export function setTunerBandReader(fn) {
  reader = typeof fn === 'function' ? fn : () => '';
}

/** The band the Tuner is on ('radio' or 'tv'), or '' when it is not loaded or on a band that takes no dropped channels. */
export function tunerBand() {
  return reader();
}
