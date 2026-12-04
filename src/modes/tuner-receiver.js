// The player bar carries the station and song for native live playback.
const NORMAL = /^(live|playing|paused|stopped|muted)$/i;
const BUSY = /^(loading|connecting|buffering)/i;

export function receiverLine({
  currentItem = null, web = null, selected = null, message = '', status = '', program = '',
} = {}) {
  const busy = BUSY.test(status);
  const problem = !busy && !NORMAL.test(status) ? status : '';
  if (currentItem?.delivery === 'live') {
    return { statusText: busy ? status : '', stationText: '', detailText: problem || message };
  }
  const stationText = currentItem?.title || web?.title || selected?.title || '';
  const mediaTitle = program || web?.media_title || '';
  const detailText = message || (mediaTitle !== stationText ? mediaTitle : '');
  const statusText = stationText || detailText || web || busy || problem ? status : '';
  return { statusText, stationText, detailText };
}
