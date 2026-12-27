import { canonicalArtworkUrl, pendingProviderArtwork } from './artwork.js';
import { isComputerMediaLocked } from './computer-lock.js';
import { isExplicitItem } from './content-rating.js';
import { cueTimingFields } from './cue-sheet.js';
import { detectStreamKind, isComputerItem, makeItem, safeExternalUrl, sanitizeCaptureHeaders } from './item-model.js';
import { hasPartsSource } from './media-parts.js';
import { getState, normalizeFavoriteItem } from './state.js';
import { loadRecentPlays, MAX_RECENT_PLAYS, recentPlayKey, saveRecentPlays } from './recent-plays-store.js';

export {
  clearRecentPlays, MAX_RECENT_PLAYS, onRecentPlaysChange, RECENT_PLAYS_CLEAR_FAILED, RECENT_PLAYS_KEY,
  recentPlayKey, resetRecentPlaysForTests,
} from './recent-plays-store.js';

const text = (value, max = 256) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const duration = value => Number.isFinite(value) && value >= 0 ? value : null;
const normalizeId = id => typeof id === 'string' ? id.trim() : '';

const list = (values, limit) => Array.isArray(values) ? values.slice(0, limit) : [];
const urls = values => list(values, 8).map(safeExternalUrl).filter(Boolean);

function playbackHeaders(value) {
  const headers = value?.headers || value?.capture_headers;
  return sanitizeCaptureHeaders({
    referer: safeExternalUrl(headers?.referer || value?.http_referrer || value?.referrer),
    userAgent: headers?.userAgent || value?.user_agent,
  });
}

function streamCandidate(value) {
  const url = safeExternalUrl(typeof value === 'string' ? value : value?.url || value?.stream_url);
  if (!url) return null;
  const candidate = { url, headers: playbackHeaders(value) };
  const kind = value.kind || value.stream_kind;
  if (['audio', 'video', 'hls', 'dash'].includes(kind)) candidate.kind = kind;
  if (value.quality) candidate.quality = text(value.quality, 32);
  if (value.codec) candidate.codec = text(value.codec, 12);
  const bitrate = typeof value.bitrate === 'string' ? Number(value.bitrate) : value.bitrate;
  if (Number.isFinite(bitrate) && bitrate > 0) candidate.bitrate = bitrate;
  if (value.requireHttps === true) candidate.requireHttps = true;
  if (value.http_referrer) candidate.http_referrer = candidate.headers.referer;
  if (value.user_agent) candidate.user_agent = candidate.headers.userAgent;
  return candidate;
}

function compactPart(part) {
  const url = safeExternalUrl(part?.url || part?.stream_url);
  if (!url) return null;
  const result = { url, title: text(part.title, 512) };
  const key = text(part.key, 4096);
  if (key) result.key = /^[a-z][\w+.-]*:/i.test(key) ? safeExternalUrl(key) : key;
  if (part.downloadName) result.downloadName = text(part.downloadName, 512);
  if (part.duration != null) result.duration = duration(part.duration);
  return result;
}

// Favorites retain unknown adapter fields for migration. History only keeps
// bounded, replayable fields, including the identities needed after restart.
function providerFields(extra) {
  const result = {};
  for (const key of ['rssUrl', 'rss', 'url_rss', 'zipUrl', 'feedUrl', 'resolvedFeedUrl', 'feedIdentityUrl',
    'enclosureUrl', 'manifestUrl', 'instanceUrl', 'watchUrl', 'origin', 'detailUrl', 'artworkUrl', 'previewUrl']) {
    const url = safeExternalUrl(extra[key]);
    if (url) result[key] = url;
  }
  for (const key of ['identifier', 'stationuuid', 'uuid', 'nasa_id', 'guid', 'slug', 'mediatype', 'mediaType',
    'mime', 'feed', 'quality', 'codec', 'playlistName', 'showTitle', 'liveStatus', 'start', 'end', 'published',
    'originalLanguage', 'conferenceSlug', 'roomSlug', 'languageKey', 'resolutionStatus']) {
    if (typeof extra[key] === 'string') result[key] = text(extra[key], 512);
  }
  if (typeof extra.instance === 'string') {
    result.instance = safeExternalUrl(extra.instance) || (/^[\w.-]+$/.test(extra.instance) ? text(extra.instance) : '');
  }
  for (const key of ['needsResolve', 'restartResolve', 'snapshotItem', 'needsArtwork', 'downloadResolved',
    'live', 'hls', 'hasChannel', 'nsfw']) {
    if (typeof extra[key] === 'boolean') result[key] = extra[key];
  }
  for (const key of ['schemaVersion', 'duration', 'bitrate', 'clickcount']) {
    if (Number.isFinite(extra[key])) result[key] = extra[key];
  }
  for (const key of ['backupStreamUrls', 'feedAliases', 'thumbnails']) {
    if (Array.isArray(extra[key])) result[key] = urls(extra[key]);
  }
  for (const key of ['streamCandidates', 'streams']) {
    const candidates = list(extra[key], 8).map(streamCandidate).filter(Boolean);
    if (candidates.length) result[key] = candidates;
  }
  // Long books can be fetched in full from their feed. Never persist a huge
  // chapter list or arbitrary objects attached to individual chapters.
  if (Array.isArray(extra.parts) && extra.parts.length <= 256) {
    const parts = extra.parts.map(compactPart).filter(Boolean);
    if (JSON.stringify(parts).length <= 65536) result.parts = parts;
  }
  return result;
}

function compactOnlineItem(item, result, options) {
  const headers = playbackHeaders(item);
  const extra = providerFields(item._extra || {});
  if (result.source === 'librivox' && !extra.rssUrl) extra.rssUrl = extra.rss || extra.url_rss || extra.feedUrl;
  const backups = urls(item.backup_urls || item.stream_urls);
  const candidates = extra.streamCandidates || extra.streams;
  result.stream_url = safeExternalUrl(item.stream_url) || candidates?.[0].url || backups[0] || '';
  if (backups.length) result.backup_urls = backups;
  const primary = candidates?.find(candidate => candidate.url === result.stream_url);
  result.capture_headers = { ...primary?.headers, ...headers };
  if (item.http_referrer) result.http_referrer = headers.referer;
  if (item.user_agent) result.user_agent = headers.userAgent;
  result.source_url = result.webpage_url = safeExternalUrl(item.source_url) || safeExternalUrl(item.webpage_url);
  result.thumbnail = canonicalArtworkUrl(item.thumbnail) || canonicalArtworkUrl(pendingProviderArtwork(item))
    || extra.artworkUrl || '';
  result.delivery = item.delivery;
  result.content_rating = result.isExplicit ? 'explicit' : item.content_rating;
  result.mime = text(item.mime, 128);
  result.description = text(item.description, 1024);
  result.license = text(item.license);
  result.tags = list(item.tags, 32).map(tag => text(tag, 128)).filter(Boolean);
  result.download_url = safeExternalUrl(item.download_url);
  result.download_name = text(item.download_name, 512);
  result.stream_kind = ['audio', 'video', 'hls', 'dash'].includes(item.stream_kind) ? item.stream_kind
    : primary?.kind || detectStreamKind(result.stream_url, ['video', 'tv'].includes(result.type) ? 'video' : 'audio');
  result._extra = extra;
  const normalized = normalizeFavoriteItem(result, options);
  const main = safeExternalUrl(item._extra?.recentMainStreamUrl);
  if (main) normalized._extra.recentMainStreamUrl = main;
  if (!normalized.stream_url && !normalized._extra.needsResolve && !extra.backupStreamUrls?.length && !hasPartsSource(normalized)) return null;
  if (!Object.keys(normalized.capture_headers).length) delete normalized.capture_headers;
  return normalized;
}

function compactItem(item, options) {
  const id = normalizeId(item?.id);
  const source = text(item?.source, 80);
  const local = source === 'computer';
  const file = item?._extra?.computer;
  if (!id || id.length > 512 || !source || source === 'browser' || item.stream_kind === 'web' || item.__contentHidden
      || item.ephemeral || item._extra?.ephemeral || file?.ephemeral || /^(?:computer:)?dropped:/i.test(id)
      || local !== id.startsWith('computer:') || (file && !local)) return null;

  const type = item.type;
  const title = text(item.title, 512);
  if (!title || !['audio', 'video', 'radio', 'tv'].includes(type)) return null;
  const result = {
    id, source, type, title, subtitle: text(item.subtitle),
    country: text(item.country), language: text(item.language), genre: text(item.genre),
    year: Number.isInteger(item.year) ? item.year : null,
    duration: duration(item.duration ?? file?.duration),
    isExplicit: item.isExplicit === true || isExplicitItem(item),
  };
  if (!local) return compactOnlineItem(item, result, options);
  const fileId = normalizeId(file?.id);
  if (!/^[a-zA-Z0-9_-]+$/.test(fileId) || id !== 'computer:' + fileId) return null;
  result._extra = { computer: {
    id: fileId, folder: text(file.folder), rel: text(file.rel, 2048), ext: text(file.ext, 24),
    kind: text(file.kind), title: text(file.title, 512) || title,
    artist: text(file.artist), album: text(file.album), duration: duration(file.duration),
    ...cueTimingFields({
      cueStart: duration(file.cueStart), cueEnd: duration(file.cueEnd),
      cueTrack: Number.isInteger(file.cueTrack) ? file.cueTrack : text(file.cueTrack, 32),
      cueTitle: text(file.cueTitle, 512), cuePerformer: text(file.cuePerformer),
      cueAlbum: text(file.cueAlbum), cueArtist: text(file.cueArtist),
    }),
    has_cover: file.has_cover === true || file.hasCover === true,
  } };
  if (result._extra.computer.cueTitle) result.title = result._extra.computer.cueTitle;
  return result;
}

const load = () => loadRecentPlays(compactItem);

export function recordRecentPlay(item) {
  const entry = compactItem(item);
  if (!entry) return;
  const key = recentPlayKey(entry);
  saveRecentPlays([entry, ...load().filter(other => recentPlayKey(other) !== key)].slice(0, MAX_RECENT_PLAYS));
}

export function getRecentPlays({ limit = MAX_RECENT_PLAYS, settings = getState().settings } = {}) {
  const locked = isComputerMediaLocked(settings);
  return load().filter(item => !(locked && isComputerItem(item))
    && (!item.isExplicit || settings?.showExplicitContent === true))
    .slice(0, Math.max(0, limit)).map(entry => {
      // The player and adapters can change their item during resolution.
      const item = structuredClone(entry);
      if (isComputerItem(item)) {
        return Object.assign(item, makeItem({
          ...item, delivery: 'on-demand', stream_kind: item.type,
          content_rating: item.isExplicit ? 'explicit' : 'unrated',
        }));
      }
      // Even an unedited history entry is a lossy copy of the provider item.
      item.__recentPlay = true;
      item.capture_headers ||= {};
      // Translate older address lists to the candidates consumed by media failover.
      const extra = item._extra;
      const candidates = extra.streamCandidates || [];
      for (const stream of extra.streams || []) {
        if (!candidates.some(candidate => candidate.url === stream.url && candidate.kind === stream.kind
            && candidate.headers.referer === stream.headers.referer
            && candidate.headers.userAgent === stream.headers.userAgent)) candidates.push(stream);
      }
      if (item.backup_urls) {
        item.stream_urls = item.backup_urls;
        for (const url of item.backup_urls) {
          if (!candidates.some(candidate => candidate.url === url)) candidates.push({ url, headers: {} });
        }
      }
      if (candidates.length) extra.streamCandidates = candidates;
      return item;
    });
}

export function removeRecentPlay(id) {
  const key = normalizeId(id);
  const entries = load();
  const next = entries.filter(item => item.id !== key && recentPlayKey(item) !== key);
  if (next.length !== entries.length) saveRecentPlays(next);
}
