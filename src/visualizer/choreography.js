export const DROP_MIN_DWELL_S = 10;
export const SECTION_MIN_DWELL_S = 16;
export const DROP_LATCH_S = 0.6;
const CUE_EXPIRES_S = 5;
export const PRESTAGE_COOLDOWN_S = 8;
/** A build-up holds the automatic Effects and Overlay re-rolls back no longer than this (s). */
export const BUILD_DEFER_MAX_S = 12;
/** The roll a bar timer or Wild re-roll asks for: automatic, no intent. */
export const AUTOMATIC_ROLL = Object.freeze({ automatic: true, intent: null });
/** The Conductor's drop scene (index.js conductorDropScene): the drop's
 *  transition and tone, its Effects and Overlays rolled for the drop, and
 *  not saved as the scene chosen. */
export const CONDUCTOR_DROP_PLAN = Object.freeze({
  action: 'drop', intent: 'drop', style: 'drop', charged: true, allowUncharged: false,
  rerollFx: true, rerollOverlay: true, nudgeColour: true, noSave: true,
});

/**
 * While a build-up is armed (or the Conductor's tension holds changes back)
 * the automatic Effects and Overlay re-rolls wait for the drop, as the scene
 * timer does. Bounded: a build that never drops holds them no longer than
 * `maxS`; step(nowSec, building) says whether they wait now.
 */
export function createBuildHold(maxS = BUILD_DEFER_MAX_S) {
  let since = Number.NaN;
  return {
    step(nowSec, building) {
      if (!building || !Number.isFinite(nowSec)) { since = Number.NaN; return false; }
      if (!Number.isFinite(since) || nowSec < since) since = nowSec;
      return nowSec - since < maxS;
    },
    reset() { since = Number.NaN; },
  };
}

export function choreoDriftScale(baseScale, music, driftMost) {
  const boost = 1 + 0.25 * (music?.buildAmount ?? 0) + 0.25 * (music?.dropGlow ?? 0);
  return Math.min(driftMost, baseScale * boost) * (music?.sectionState === 'breakdown' ? 0.7 : 1);
}

export function choreoStrength(moodStrength, music) {
  const gain = 1 + 0.1 * (music?.dropGlow ?? 0) - (music?.sectionState === 'breakdown' ? 0.15 : 0);
  return Math.max(0.72, Math.min(1.22, moodStrength * gain));
}

/** One decision per listening tick. Consume the returned plan before the next tick.
 *  `dropLedger` (conductor.js createDropLedger): the drop scene staged or
 *  installed claims its drop, so the Conductor leaves that drop's scene,
 *  Effects and Overlays alone (and a layer the Conductor already changed is
 *  not rolled again); `building()`: the Conductor holds changes back now. */
export function createChoreography({ dropLedger = null, building = null } = {}) {
  const v = {
    previousSection: null, phraseCount: 0, dropUntil: -Infinity, dropTarget: null,
    sectionUntil: -Infinity, breakdownUntil: -Infinity, lastPrestage: -Infinity,
    claimed: Number.NaN, deferRolls: false,
  };
  const buildHold = createBuildHold();
  const conductorBuilding = () => {
    try { return typeof building === 'function' && Boolean(building()); } catch (_) { return false; }
  };
  const plan = {
    action: null, intent: null, style: 'normal', charged: false, allowUncharged: false,
    prestageIntent: null, breakdownFx: false, flipColour: false, nudgeColour: false,
    rerollFx: false, rerollOverlay: false, deferRegular: false, deferRolls: false, waitingDrop: false,
  };

  /** A drop let go before its scene was shown: the Conductor may have it again. */
  function clearDrop() {
    v.dropUntil = -Infinity;
    v.dropTarget = null;
    if (Number.isFinite(v.claimed)) dropLedger?.release(v.claimed, 'choreography');
    v.claimed = Number.NaN;
  }

  function reset() {
    v.previousSection = null;
    // Unknown until the next step reads it: a count kept through a soft
    // reset (the song structure's) is not a new phrase.
    v.phraseCount = Number.NaN;
    clearDrop();
    v.sectionUntil = v.breakdownUntil = v.lastPrestage = -Infinity;
    buildHold.reset();
    v.deferRolls = false;
  }

  function planStep({ nowSec, music, structureEvent, shuffleOn, reducedMotion, canSwitch,
    canPrestage = canSwitch, stagedReady, hasRoom, dwell, dropEligible = true, dropTarget = null }) {
    const section = music?.sectionState;
    const entering = section !== v.previousSection;
    // A searching clock's free-running 4-bar crossings are no phrase: they
    // never flip the colour travel (nor does a level left from before a reset).
    const searching = music?.clockState === 'searching';
    const count = Number.isFinite(music?.phraseCount) ? music.phraseCount : Number.NaN;
    const phraseCrossed = !searching && (structureEvent === 'phrase' || music?.phraseCrossed
      || (Number.isFinite(v.phraseCount) && Number.isFinite(count) && count > v.phraseCount));
    v.previousSection = section;
    if (Number.isFinite(count)) v.phraseCount = count;
    plan.action = plan.intent = plan.prestageIntent = null;
    plan.style = 'normal';
    plan.charged = plan.allowUncharged = plan.waitingDrop = false;
    plan.rerollFx = plan.rerollOverlay = plan.nudgeColour = plan.breakdownFx = false;
    plan.deferRegular = Boolean(music?.armed);
    plan.deferRolls = v.deferRolls = buildHold.step(nowSec, Boolean(music?.armed) || conductorBuilding());
    const dropCount = Number(music?.dropCount);
    plan.flipColour = !reducedMotion && Boolean(phraseCrossed && music?.lastPhraseLevel === 16);
    if (!shuffleOn || reducedMotion) {
      clearDrop();
      v.sectionUntil = v.breakdownUntil = -Infinity;
      return plan;
    }
    if (entering && (section === 'build' || section === 'breakdown')) {
      if (section === 'breakdown') v.breakdownUntil = nowSec + CUE_EXPIRES_S;
      if (canPrestage && nowSec - v.lastPrestage >= PRESTAGE_COOLDOWN_S) {
        plan.prestageIntent = 'drop';
        v.lastPrestage = nowSec;
      }
    }
    if (section !== 'breakdown') v.breakdownUntil = -Infinity;
    if (structureEvent === 'section') v.sectionUntil = nowSec + CUE_EXPIRES_S;
    if (!dropEligible || (v.dropTarget && v.dropTarget !== dropTarget) || nowSec > v.dropUntil + CUE_EXPIRES_S) clearDrop();
    if (dropEligible && structureEvent === 'drop' && v.dropUntil === -Infinity) {
      v.dropUntil = nowSec + DROP_LATCH_S;
      v.dropTarget = dropTarget;
      v.sectionUntil = v.breakdownUntil = -Infinity;
    }
    if (v.dropUntil !== -Infinity) {
      if (!v.dropTarget) v.dropTarget = dropTarget;
      const expired = nowSec >= v.dropUntil;
      if (canSwitch && stagedReady && dwell >= DROP_MIN_DWELL_S && (hasRoom || expired)) {
        plan.action = plan.intent = plan.style = 'drop';
        plan.charged = !expired && Boolean(hasRoom);
        plan.allowUncharged = expired;
        // A layer the Conductor already changed on this drop is not rolled again.
        plan.rerollFx = !dropLedger?.noted(dropCount, 'fx');
        plan.rerollOverlay = !dropLedger?.noted(dropCount, 'overlays');
        plan.nudgeColour = true;
        dropLedger?.claim(dropCount, 'choreography');
        v.claimed = Number.NaN; // shown now: the claim stays
        clearDrop();
      } else {
        plan.waitingDrop = true;
        // Staged for this drop: the Conductor's scene, Effects and Overlays stay out.
        if (dropLedger?.claim(dropCount, 'choreography') === 'choreography' && Number.isFinite(dropCount)) v.claimed = dropCount;
      }
      plan.prestageIntent = null;
      return plan;
    }
    if (!canSwitch) return plan;
    if (nowSec <= v.sectionUntil) {
      plan.intent = 'section';
      plan.action = dwell >= SECTION_MIN_DWELL_S ? 'scene' : 'fx-overlay';
      v.sectionUntil = v.breakdownUntil = -Infinity;
    } else if (nowSec <= v.breakdownUntil) {
      plan.breakdownFx = true;
      v.breakdownUntil = -Infinity;
    }
    return plan;
  }
  return {
    planStep, reset, clearDrop,
    /** The automatic Effects and Overlay re-rolls wait (a build-up; the last step's). */
    get deferRolls() { return v.deferRolls; },
  };
}
