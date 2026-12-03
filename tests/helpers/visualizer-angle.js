import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyDrift, DRIFT_BPM_RANGE, DRIFT_MAX_STRENGTH, DRIFT_WRAP_BARS, driftScale, sceneDriftPlan } from '../../src/visualizer/drift.js';

// Sample contiguous four-frame bursts across two complete drift cycles. Only
// adjacent frames within each burst count towards the displayed luma step.
export function temporalBursts(entry, def, values) {
  const plan = sceneDriftPlan(def, { override: entry.drift });
  const barsPerSecond = DRIFT_BPM_RANGE[1] / 240;
  const scale = driftScale(1, DRIFT_MAX_STRENGTH);
  const framesPerCycle = DRIFT_WRAP_BARS * 30 / barsPerSecond;
  return Array.from({ length: 96 }, (_, burst) => Array.from({ length: 4 }, (_, step) => {
    const seconds = (Math.floor(burst * 2 * framesPerCycle / 96) + step) / 30;
    const drifted = applyDrift(values, plan, seconds * barsPerSecond, scale, {});
    return { time: seconds * entry.maxSpeed, scale: drifted.scale };
  }));
}

export function checkAngle(cases, t, { helper = './visualizer-wave2-angle.py', timeout = 120000, required = false } = {}) {
  let dir;
  try {
    dir = mkdtempSync(join(tmpdir(), 'visualizer-angle-'));
    const input = join(dir, 'sources.json'), log = join(dir, 'angle.log');
    writeFileSync(input, JSON.stringify(cases));
    const fd = openSync(log, 'w');
    let run;
    try {
      const script = fileURLToPath(new URL(helper, import.meta.url));
      run = spawnSync('python', [script, input], { stdio: ['ignore', fd, fd], windowsHide: true, timeout });
    } finally {
      closeSync(fd);
    }
    const report = readFileSync(log, 'utf8').trim();
    if (!required && run.error?.code === 'ENOENT') return t.skip('Python is unavailable');
    if (run.error) throw run.error;
    if (!required && process.platform === 'win32' && run.status === 9009) return t.skip('Python is unavailable');
    if (!required && run.status === 77) return t.skip(report);
    assert.equal(run.status, 0, report);
    t.diagnostic(report.split(/\r?\n/).filter(line => !line.startsWith('RESULT ')).join('\n'));
    return report;
  } catch (error) {
    if (!required && ['EPERM', 'EACCES', 'EROFS'].includes(error.code)) return t.skip(error.message);
    throw error;
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}
