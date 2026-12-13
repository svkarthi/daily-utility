import type { SavedSnap } from '../types';

export function parseTagInput(raw: string): string[] {
  return raw
    .split(/[,\s]+/)
    .map((t) => t.replace(/^#+/, '').trim().toLowerCase())
    .filter(Boolean);
}

export function formatTagInput(tags: string[]): string {
  return tags.map((t) => `#${t}`).join(' ');
}

export function collectPopularTags(snaps: SavedSnap[], limit = 10): string[] {
  const counts = new Map<string, number>();
  for (const snap of snaps) {
    for (const tag of snap.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag]) => tag);
}

export function filterSnaps(
  snaps: SavedSnap[],
  query: string,
  collectionFilter: string,
  favoritesOnly: boolean,
  activeTag?: string | null,
): SavedSnap[] {
  const normalized = query.trim().toLowerCase();
  const tagFilter = activeTag ? activeTag.toLowerCase() : null;

  return snaps.filter((snap) => {
    if (favoritesOnly && !snap.isFavorite) return false;
    if (collectionFilter !== 'all' && snap.collection !== collectionFilter) return false;
    if (tagFilter && !snap.tags.includes(tagFilter)) return false;
    if (!normalized) return true;

    const haystack = [
      snap.title,
      snap.caption ?? '',
      snap.ocrText ?? '',
      snap.collection,
      snap.tags.join(' '),
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalized);
  });
}
