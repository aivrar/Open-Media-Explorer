// Only generic metadata identifiers can cross the settings boundary.
const audio = ['track', 'title', 'artist', 'album', 'genre', 'year', 'length', 'format', 'size', 'bitrate'];
const videos = ['title', 'year', 'length', 'size', 'quality', 'format'];
const groups = {
  audio, tracks: audio, panel: audio, favorites: audio, playlist: [...audio, 'start'],
  videos, episodes: [...videos, 'episode'],
};

export function normalizeComputerTableColumns(value) {
  const result = {};
  for (const [group, allowed] of Object.entries(groups)) {
    if (!value || !Object.hasOwn(value, group)) continue;
    const ids = value[group];
    if (!Array.isArray(ids)) continue;
    const selected = new Set(ids.filter(id => typeof id === 'string'));
    result[group] = allowed.filter(id => id === 'title' || selected.has(id));
  }
  return result;
}
