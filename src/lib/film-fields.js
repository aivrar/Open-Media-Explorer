import { videoTitle } from './computer-catalog.js';
import { parseWikipediaTarget } from './wikipedia.js';

const text = (value, limit = 160) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
export const FILM_GENRE_PRESETS = Object.freeze([
  'Action', 'Adventure', 'Animation', 'Anime', 'Biography', 'Comedy', 'Crime', 'Documentary',
  'Drama', 'Family', 'Fantasy', 'Film Noir', 'History', 'Horror', 'Musical', 'Mystery', 'Romance',
  'Sci-Fi', 'Thriller', 'War', 'Western', 'Classics',
]);
const known = new Map(FILM_GENRE_PRESETS.map(name => [name.toLowerCase(), name]));
for (const [key, name] of Object.entries({
  comedies: 'Comedy', documentaries: 'Documentary', biographies: 'Biography', mysteries: 'Mystery',
  biopic: 'Biography', biographical: 'Biography', historical: 'History', animated: 'Animation',
  classic: 'Classics', noir: 'Film Noir', 'sci fi': 'Sci-Fi', scifi: 'Sci-Fi', 'science fiction': 'Sci-Fi',
  thrillers: 'Thriller', westerns: 'Western', dramas: 'Drama', musicals: 'Musical', adventures: 'Adventure',
  'comedy-drama': 'Comedy-Drama', 'film-noir': 'Film Noir', 'science-fiction': 'Sci-Fi',
})) known.set(key, name);

export function normalizeFilmGenre(value, folder = false) {
  const label = text(value, 80).toLowerCase().replace(/[._\s]+/g, ' ').replace(/ (films?|movies?)$/, '').trim();
  if (known.has(label)) return known.get(label);
  if (folder || !label) return '';
  return label.replace(/(^|[\s-])\p{L}/gu, c => c.toUpperCase());
}

const videoExtension = /\.(mp4|m4v|mkv|webm|avi|wmv|mov|mpg|mpeg|ts|m2ts|mts|vob|flv|ogv|3gp|divx|asf)$/i;

function hasFolderPrefix(rel, name, slash) {
  const parts = String(rel || '').split(/[\\/]/);
  const stem = normalize(parts.pop().replace(videoExtension, ''));
  const title = normalize(name);
  if (stem === title || stem.startsWith(title + ' ')) return false;
  const folder = name.slice(0, slash).trim().toLowerCase();
  return parts.some(part => part.trim().toLowerCase() === folder);
}

export function filmTitle(movie) {
  const entry = movie?.entry;
  const canonical = entry && videoTitle(entry, { titleSource: 'metadata' });
  const filename = !entry?.title && entry?.rel;
  const raw = filename || canonical || movie?.title;
  const name = typeof raw === 'string' ? raw.trim() : '';
  // Extract the basename before truncation. A single slash can be part of a title like Face/Off.
  const slash = name.lastIndexOf('/');
  const drive = /^[a-z]:/i;
  const pathLike = filename || name.includes('\\') || drive.test(name) || /^(?:~|\.\.?)?\//.test(name)
    || (slash >= 0 && (slash !== name.indexOf('/') || videoExtension.test(name)
      || hasFolderPrefix(entry?.rel, name, slash)));
  const basename = pathLike ? name.slice(Math.max(slash, name.lastIndexOf('\\')) + 1).replace(drive, '') : name;
  const title = text(basename, 512)
    .replace(videoExtension, '')
    .replace(/[._]+/g, ' ').replace(/\s+[\[(]?(?:2160p|1080p|720p|4k|blu-?ray|brrip|web-?dl|[xh]26[45])\b.*$/i, '')
    .replace(/\s+[\[(](?:18|19|20)\d\d[\])]$/, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const year = yearOf(movie);
  return year && title.endsWith(' ' + year) ? title.slice(0, -5).trim() : title;
}

export function yearOf(movie) {
  const year = Number(movie?.entry?.year ?? movie?.year);
  return Number.isInteger(year) && year >= 1888 && year <= 2100 ? year : 0;
}

export const normalize = title => title.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function filmMetadataCacheKey(movie) {
  const title = normalize(filmTitle(movie));
  const year = yearOf(movie);
  return title && year ? title + '::' + year : title;
}

// Don't let a pasted bare host/path or a malformed URL become a literal article query.
export function filmWikipediaTarget(input) {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (value.includes('\\') || /^https?:(?!\/\/)/i.test(value)) return null;
  if (/^(?:[\w-]+\.)+[a-z]{2,}\//i.test(value) && !/^(?:en|en\.m)\.wikipedia\.org\//i.test(value)) return null;
  try { return parseWikipediaTarget(value); } catch { return null; }
}

// Only the ID survives a paste. Never use a supplied address as an outbound link.
export function parseImdbInput(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || /^tt\d{5,12}$/.test(value)) return value;
  const match = /^(?:https:\/\/)?(?:www\.)?imdb\.com\/title\/(tt\d{5,12})(?:[/?#][^\s\\]*)?$/.exec(value);
  return match?.[1] ?? null;
}
