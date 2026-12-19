/**
 * The Copy button's texts, shared by the Song log panel and the Now Playing
 * tab. They live here, not in song-log-panel.js, so the tab does not pull the
 * whole panel into its chunk and the panel can load on its first click.
 */

export const COPY_LABEL = 'Copy';
export const COPIED_LABEL = 'Copied';
export const COPY_SONG_LABEL = 'Copy song';
export const COPIED_SONG_LABEL = 'Copied song';
export const COPIED_MS = 1500;
export const COPY_FAILED = 'The song could not be copied: the clipboard is not available.';
