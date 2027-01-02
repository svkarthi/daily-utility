import type { PlaceCategory, SavedPlace } from '../types';

export type PlacesBackupPayload = {
  app: 'daily-utility';
  version: 2;
  exportedAt: string;
  places: SavedPlace[];
};

const VALID_CATEGORIES = new Set<PlaceCategory>([
  'personal',
  'friends',
  'work',
  'food',
  'parking',
  'errands',
  'other',
]);

export function serializePlacesBackup(places: SavedPlace[]): string {
  const payload: PlacesBackupPayload = {
    app: 'daily-utility',
    version: 2,
    exportedAt: new Date().toISOString(),
    places,
  };
  return JSON.stringify(payload, null, 2);
}

export type ParseBackupResult = {
  places: SavedPlace[];
  skippedCount: number;
};

export function parsePlacesBackup(rawJson: string): ParseBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    throw new Error('Invalid JSON format. Please paste a valid Daily Utility backup JSON.');
  }

  let candidateList: unknown[];
  if (Array.isArray(parsed)) {
    candidateList = parsed;
  } else if (
    parsed &&
    typeof parsed === 'object' &&
    'places' in parsed &&
    Array.isArray((parsed as { places: unknown }).places)
  ) {
    candidateList = (parsed as { places: unknown[] }).places;
  } else {
    throw new Error('Backup JSON must contain a "places" array.');
  }

  const valid: SavedPlace[] = [];
  let skippedCount = 0;

  for (const item of candidateList) {
    if (!item || typeof item !== 'object') {
      skippedCount++;
      continue;
    }
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const latitude = typeof rec.latitude === 'number' ? rec.latitude : Number(rec.latitude);
    const longitude = typeof rec.longitude === 'number' ? rec.longitude : Number(rec.longitude);

    if (
      !name ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      skippedCount++;
      continue;
    }

    const rawCategory = typeof rec.category === 'string' ? (rec.category as PlaceCategory) : 'other';
    const category: PlaceCategory = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'other';
    const now = new Date().toISOString();

    valid.push({
      id:
        typeof rec.id === 'string' && rec.id.trim().length > 0
          ? rec.id.trim()
          : `place_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      category,
      person: typeof rec.person === 'string' && rec.person.trim() ? rec.person.trim() : undefined,
      address: typeof rec.address === 'string' ? rec.address.trim() : '',
      notes: typeof rec.notes === 'string' && rec.notes.trim() ? rec.notes.trim() : undefined,
      photoUri: typeof rec.photoUri === 'string' && rec.photoUri.trim() ? rec.photoUri.trim() : undefined,
      latitude,
      longitude,
      accuracyMeters: typeof rec.accuracyMeters === 'number' ? rec.accuracyMeters : undefined,
      isFavorite: Boolean(rec.isFavorite),
      visitCount: typeof rec.visitCount === 'number' && rec.visitCount >= 0 ? rec.visitCount : 0,
      lastVisitedAt: typeof rec.lastVisitedAt === 'string' ? rec.lastVisitedAt : undefined,
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : now,
      updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : now,
      syncedAt: typeof rec.syncedAt === 'string' ? rec.syncedAt : undefined,
    });
  }

  return { places: valid, skippedCount };
}
