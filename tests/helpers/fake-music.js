const sections = {
  groove: {},
  build: { sectionState: 'build', armed: true, buildAmount: 0.7, tension: 0.62 },
  breakdown: { sectionState: 'breakdown', armed: true },
  drop: { sectionState: 'drop', dropGlow: 1, dropCount: 1 },
  section: { lift: 1, sectionCount: 1 },
  phrase: { phraseCount: 1, lastPhraseLevel: 16 },
};

/** A writable bridge reading. Tests can advance it in place, like the reactor. */
export function fakeMusic(section = 'groove', overrides = {}) {
  return {
    live: true, beats: 0, bpm: 120, confidence: 1, clockState: 'locked',
    beatPhase: 0, beatInBar: 1, bar: 0, barInPhrase: 1, phaseConfidence: 0.82,
    phraseConfidence: 0.75, nextPhraseIn: 8, nextPhraseLevel: 4,
    sectionState: 'groove', tension: 0, buildAmount: 0, armed: false, dropGlow: 0,
    lift: 0, dropCount: 0, sectionCount: 0, phraseCount: 0, lastPhraseLevel: 0,
    ...sections[section], ...overrides,
  };
}
