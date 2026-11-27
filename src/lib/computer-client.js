import { controlRequest } from './capture-client.js';

const COMPUTER_ROUTE = '/api/v1/computer';
const FOLDERS_ROUTE = COMPUTER_ROUTE + '/folders';

export function listComputerFolders(options = {}) {
  return controlRequest(FOLDERS_ROUTE, options);
}

export function addComputerFolder(path, options = {}) {
  return controlRequest(FOLDERS_ROUTE + '/add', {
    ...options, method: 'POST', body: { path },
  });
}

export function removeComputerFolder(id, options = {}) {
  return controlRequest(FOLDERS_ROUTE + '/remove', {
    ...options, method: 'POST', body: { id },
  });
}

export function computerStatus(options = {}) {
  return controlRequest(COMPUTER_ROUTE + '/status', options);
}

export function startComputerScan(options = {}) {
  return controlRequest(COMPUTER_ROUTE + '/scan', {
    ...options, method: 'POST', body: { action: 'start' },
  });
}

export function cancelComputerScan(options = {}) {
  return controlRequest(COMPUTER_ROUTE + '/scan', {
    ...options, method: 'POST', body: { action: 'cancel' },
  });
}

export function loadComputerLibrary(sinceRevision, options = {}) {
  const query = sinceRevision == null ? '' : '?since=' + encodeURIComponent(sinceRevision);
  return controlRequest(COMPUTER_ROUTE + '/library' + query, options);
}

export function openComputerMedia(id, options = {}) {
  return controlRequest(COMPUTER_ROUTE + '/play', {
    ...options, method: 'POST', body: { id },
  });
}

export async function pickComputerFolder() {
  const api = globalThis.window?.pywebview?.api;
  if (typeof api?.pick_media_folder !== 'function') return { path: '', available: false };
  try {
    const result = await api.pick_media_folder();
    if (!result?.error) return { path: result?.path || '', available: true };
  } catch {
    // Use the manual path entry when the bridge rejects.
  }
  return { path: '', available: true, failed: true };
}
