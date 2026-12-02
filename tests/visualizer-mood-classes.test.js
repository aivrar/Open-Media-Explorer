import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MOOD_CALM_BELOW, MOOD_ENERGETIC_ABOVE, MOOD_ENERGETIC_LEAVE, moodEnergy, rhythmCharacter,
} from '../src/visualizer/mood.js';

import { CLASSES } from './helpers/measured-mood-classes.js';

const word = (energy) => {
  if (energy < MOOD_CALM_BELOW) return 'calm';
  return energy > MOOD_ENERGETIC_ABOVE ? 'energetic' : 'steady';
};

/** The calm classes' 10th and 90th percentiles of each reading. */
const CALM_RANGES = [
  ['ambient drone', {
    onset: [0.86, 1.16], busy: [0.14, 1.36], pulse: [0, 0.12], bright: [-66.57, -55.53], sway: [2.94, 8.33],
  }],
  ['orchestral classical', {
    onset: [1.08, 1.58], busy: [0.14, 2.17], pulse: [0.05, 0.56], bright: [-56.71, -50.12], sway: [3.36, 8.33],
  }],
];

test('the streams the rule was chosen on read their class\'s word at their median reading', () => {
  for (const [name, expected, reading] of CLASSES) {
    const energy = moodEnergy(reading);
    assert.equal(word(energy), expected, `${name}: energy ${energy.toFixed(2)}`);
  }
});

test('calm music is never energetic anywhere in its usual range', () => {
  for (const [name, ranges] of CALM_RANGES) {
    const keys = Object.keys(ranges);
    // Every corner of the ranges (each reading at its low or its high end).
    for (let corner = 0; corner < 2 ** keys.length; corner += 1) {
      const reading = {};
      keys.forEach((key, index) => { reading[key] = ranges[key][(corner >> index) & 1]; });
      const energy = moodEnergy(reading);
      if (energy < MOOD_CALM_BELOW) assert.equal(rhythmCharacter(reading, true), 'neutral', name);
      assert.ok(energy < MOOD_ENERGETIC_LEAVE, `${name} ${JSON.stringify(reading)}: ${energy.toFixed(2)}`);
    }
  }
});

test('those streams keep their order: calm under steady under energetic', () => {
  const by = { calm: [], steady: [], energetic: [] };
  for (const [, expected, reading] of CLASSES) by[expected].push(moodEnergy(reading));
  assert.ok(Math.max(...by.calm) < Math.min(...by.steady));
  assert.ok(Math.max(...by.steady) < Math.min(...by.energetic));
});
