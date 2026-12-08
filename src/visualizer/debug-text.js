/** The developer strip's line (Ctrl+Shift+D), moved out of index.js (which
 *  re-exports it). */

const two = (value) => (Number(value) || 0).toFixed(2);

/** The developer strip's line, from the reactor bridge's snapshot. */
export function debugText(snap) {
  // The tempo heard, then the beat clock the scene is given (after the
  // limiter's pace cap), in beats a second.
  const tempo = snap.bpm > 0 ? `${Math.round(snap.bpm)} bpm (${Math.round(snap.confidence * 100)}%)` : 'no tempo';
  const clock = Number.isFinite(snap.clock) ? `  |  clock ${two(snap.clock)}/s` : '';
  const mood = snap.mood ? `  |  ${snap.mood}` : '';
  const bar = Number.isFinite(snap.beatInBar) && Number.isFinite(snap.barInPhrase) && Number.isFinite(snap.phaseConfidence)
    ? `  |  ${snap.beatInBar}/4 - bar ${snap.barInPhrase}/16 (${Math.round(100 * snap.phaseConfidence)}%)` : '';
  const section = snap.sectionState && Number.isFinite(snap.tension) ? `  |  ${snap.sectionState} t${two(snap.tension)}` : '';
  const counts = Number.isFinite(snap.dropCount) && Number.isFinite(snap.sectionCount)
    ? `  |  drops ${snap.dropCount} sect ${snap.sectionCount}` : '';
  return `bass ${two(snap.bass)}  mid ${two(snap.mid)}  treble ${two(snap.treble)}`
    + `  |  kick ${two(snap.kick)}  snare ${two(snap.snare)}  hat ${two(snap.hat)}`
    + `  |  ${tempo}${clock}  |  held ${snap.held}${mood}${snap.active ? '' : '  |  no sound'}`
    + bar + section + counts;
}
