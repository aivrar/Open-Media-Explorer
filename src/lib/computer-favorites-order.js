/**
 * Display order for Computer favorites (starred local files).
 * The saved list is settings.computerFavoritesOrder: computer: ids.
 * This module does not import state.js.
 */

export function normalizeComputerFavoritesOrder(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const value of raw) {
    if (typeof value !== 'string' || !value.startsWith('computer:') || value.length <= 9 || value.length > 240) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/** Known ids keep the saved order. Ids that are not saved yet append after them. */
export function arrangeComputerFavorites(favorites, order, idOf, compare) {
  const list = Array.isArray(favorites) ? [...favorites] : [];
  const rank = new Map();
  normalizeComputerFavoritesOrder(order).forEach((id, index) => {
    if (!rank.has(id)) rank.set(id, index);
  });
  if (!rank.size) {
    if (typeof compare === 'function') list.sort(compare);
    return list;
  }
  const known = [];
  const fresh = [];
  for (const item of list) {
    const id = idOf(item);
    if (rank.has(id)) known.push(item);
    else fresh.push(item);
  }
  known.sort((a, b) => rank.get(idOf(a)) - rank.get(idOf(b)));
  if (fresh.length > 1 && typeof compare === 'function') fresh.sort(compare);
  return [...known, ...fresh];
}
