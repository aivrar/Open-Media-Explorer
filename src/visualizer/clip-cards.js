export const CLIP_QUICK_CHIPS = Object.freeze(['Cartoons', 'Dance', 'Space', 'Retro', 'Sci-Fi', 'Noir', 'Nature', 'Abstract']);
export const CLIP_SOURCE_CHOICES = Object.freeze([
  ['all', 'All sources'], ['internet-archive', 'Internet Archive'], ['nasa', 'NASA'], ['wikimedia', 'Wikimedia'],
  ['peertube', 'PeerTube'], ['computer', 'Computer'], ['builtin', 'Built-in'], ['folder', 'My Clips Folder'],
]);
export const CLIP_SOURCE_LABELS = Object.freeze(Object.fromEntries(CLIP_SOURCE_CHOICES));

/** The card without its adapter item: what My Clips saves. */
export function compactClip(clip) {
  return {
    id: clip.id, source: clip.source, title: clip.title, url: clip.url || '', identifier: clip.identifier || '', thumb: clip.thumb || '',
  };
}
