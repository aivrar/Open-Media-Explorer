export const DROP_MIN_DWELL_S = 10;
export const SECTION_MIN_DWELL_S = 16;
export const DROP_LATCH_S = 0.6;
const CUE_EXPIRES_S = 5;
export const PRESTAGE_COOLDOWN_S = 8;

export function choreoDriftScale(baseScale, music, driftMost) {
  const boost = 1 + 0.25 * (music?.buildAmount ?? 0) + 0.25 * (music?.dropGlow ?? 0);
  return Math.min(driftMost, baseScale * boost) * (music?.sectionState === 'breakdown' ? 0.7 : 1);
}

export function choreoStrength(moodStrength, music) {
  const gain = 1 + 0.1 * (music?.dropGlow ?? 0) - (music?.sectionState === 'breakdown' ? 0.15 : 0);
  return Math.max(0.72, Math.min(1.22, moodStrength * gain));
}

/** One decision per listening tick. Consume the returned plan before the next tick. */
export function createChoreography() {
  const v = {
    previousSection: null, phraseCount: 0, dropUntil: -Infinity, dropTarget: null,
    sectionUntil: -Infinity, breakdownUntil: -Infinity, lastPrestage: -Infinity,
  };
  const plan = {
    action: null, intent: null, style: 'normal', charged: false, allowUncharged: false,
    prestageIntent: null, breakdownFx: false, flipColour: false, nudgeColour: false,
    rerollFx: false, rerollOverlay: false, deferRegular: false, waitingDrop: false,
  };

  function clearDrop() {
    v.dropUntil = -Infinity;
    v.dropTarget = null;
  }

  function reset() {
    v.previousSection = null;
    v.phraseCount = 0;
    clearDrop();
    v.sectionUntil = v.breakdownUntil = v.lastPrestage = -Infinity;
  }

  function planStep({ nowSec, music, structureEvent, shuffleOn, reducedMotion, canSwitch,
    canPrestage = canSwitch, stagedReady, hasRoom, dwell, dropEligible = true, dropTarget = null }) {
    const section = music?.sectionState;
    const entering = section !== v.previousSection;
    const phraseCrossed = structureEvent === 'phrase' || music?.phraseCrossed
      || (music?.phraseCount ?? 0) > v.phraseCount;
    v.previousSection = section;
    v.phraseCount = music?.phraseCount ?? 0;
    plan.action = plan.intent = plan.prestageIntent = null;
    plan.style = 'normal';
    plan.charged = plan.allowUncharged = plan.waitingDrop = false;
    plan.rerollFx = plan.rerollOverlay = plan.nudgeColour = plan.breakdownFx = false;
    plan.deferRegular = Boolean(music?.armed);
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
        plan.rerollFx = plan.rerollOverlay = plan.nudgeColour = true;
        clearDrop();
      } else plan.waitingDrop = true;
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
  return { planStep, reset, clearDrop };
}
