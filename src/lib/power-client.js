/**
 * Client wrapper for Windows display wake-lock and monitor sleep actions.
 */

import { controlRequest } from './capture-client.js';

let lastAwake = null;

export function resetPowerClientForTests() {
  lastAwake = null;
}

export async function syncKeepMonitorAwake(active, requestImpl = controlRequest) {
  const next = Boolean(active);
  if (lastAwake === next) return null;
  lastAwake = next;
  try {
    return await requestImpl('/api/v1/system/power', {
      method: 'POST',
      body: { action: 'keep_awake', active: next },
    });
  } catch (_) {
    if (lastAwake === next) lastAwake = null;
    return null;
  }
}

export async function turnOffMonitorNow(requestImpl = controlRequest) {
  lastAwake = false;
  try {
    return await requestImpl('/api/v1/system/power', {
      method: 'POST',
      body: { action: 'monitor_off' },
    });
  } catch (_) {
    return null;
  }
}
