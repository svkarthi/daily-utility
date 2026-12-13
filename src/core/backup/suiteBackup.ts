import type { SavedPlace } from '../../features/places/types';
import { parsePlacesBackup } from '../../features/places/utils/backup';
import type { DocCategory, DocLayout, ScannedDocument, ScannedPage } from '../../features/scanner/types';
import { normalizeTags } from '../../features/snaps/store/snapsSlice';
import type { SavedSnap, SnapCollection } from '../../features/snaps/types';

export type SuiteBackupPayload = {
  app: 'daily-utility';
  version: 3;
  exportedAt: string;
  places: SavedPlace[];
  documents: ScannedDocument[];
  snaps: SavedSnap[];
};

export type ParsedSuiteBackup = {
  places: SavedPlace[];
  documents: ScannedDocument[];
  snaps: SavedSnap[];
  skippedCount: number;
};

const VALID_DOC_CATEGORIES = new Set<DocCategory>([
  'ids',
  'receipts',
  'bills',
  'medical',
  'work',
  'other',
]);

const VALID_SNAP_COLLECTIONS = new Set<SnapCollection>([
  'payments',
  'tickets',
  'ideas',
  'shopping',
  'info',
  'memories',
  'other',
]);

export function serializeSuiteBackup(data: {
  places: SavedPlace[];
  documents: ScannedDocument[];
  snaps: SavedSnap[];
}): string {
  const payload: SuiteBackupPayload = {
    app: 'daily-utility',
    version: 3,
    exportedAt: new Date().toISOString(),
    places: data.places,
    documents: data.documents,
    snaps: data.snaps,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseSuiteBackup(rawJson: string): ParsedSuiteBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    throw new Error('Invalid JSON format. Please paste a valid Daily Utility backup JSON.');
  }

  // Legacy array-only places backup
  if (Array.isArray(parsed)) {
    const legacy = parsePlacesBackup(rawJson);
    return {
      places: legacy.places,
      documents: [],
      snaps: [],
      skippedCount: legacy.skippedCount,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup JSON must be an object containing suite data.');
  }

  const obj = parsed as Record<string, unknown>;
  const hasAnySection =
    Array.isArray(obj.places) || Array.isArray(obj.documents) || Array.isArray(obj.snaps);

  if (!hasAnySection) {
    throw new Error('Backup JSON must contain at least one of "places", "documents", or "snaps".');
  }

  let places: SavedPlace[] = [];
  let skippedCount = 0;

  if (Array.isArray(obj.places)) {
    const pRes = parsePlacesBackup(JSON.stringify({ places: obj.places }));
    places = pRes.places;
    skippedCount += pRes.skippedCount;
  }

  const documents: ScannedDocument[] = [];
  if (Array.isArray(obj.documents)) {
    for (const item of obj.documents) {
      if (!item || typeof item !== 'object') {
        skippedCount++;
        continue;
      }
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      const rawPages = Array.isArray(rec.pages) ? (rec.pages as ScannedPage[]) : [];
      if (!title) {
        skippedCount++;
        continue;
      }
      const rawCat = typeof rec.category === 'string' ? (rec.category as DocCategory) : 'other';
      const now = new Date().toISOString();
      documents.push({
        id:
          typeof rec.id === 'string' && rec.id.trim()
            ? rec.id.trim()
            : `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title,
        category: VALID_DOC_CATEGORIES.has(rawCat) ? rawCat : 'other',
        layout: (rec.layout === 'idCard' ? 'idCard' : 'standard') as DocLayout,
        notes: typeof rec.notes === 'string' && rec.notes.trim() ? rec.notes.trim() : undefined,
        ocrText: typeof rec.ocrText === 'string' && rec.ocrText.trim() ? rec.ocrText.trim() : undefined,
        pages: rawPages.filter((p) => p && typeof p.uri === 'string'),
        isFavorite: Boolean(rec.isFavorite),
        createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : now,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : now,
      });
    }
  }

  const snaps: SavedSnap[] = [];
  if (Array.isArray(obj.snaps)) {
    for (const item of obj.snaps) {
      if (!item || typeof item !== 'object') {
        skippedCount++;
        continue;
      }
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      const imageUri = typeof rec.imageUri === 'string' ? rec.imageUri.trim() : '';
      if (!title || !imageUri) {
        skippedCount++;
        continue;
      }
      const rawCol =
        typeof rec.collection === 'string' ? (rec.collection as SnapCollection) : 'other';
      const now = new Date().toISOString();
      snaps.push({
        id:
          typeof rec.id === 'string' && rec.id.trim()
            ? rec.id.trim()
            : `snap_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title,
        collection: VALID_SNAP_COLLECTIONS.has(rawCol) ? rawCol : 'other',
        imageUri,
        caption:
          typeof rec.caption === 'string' && rec.caption.trim() ? rec.caption.trim() : undefined,
        tags: Array.isArray(rec.tags)
          ? normalizeTags(rec.tags.filter((t): t is string => typeof t === 'string'))
          : [],
        ocrText: typeof rec.ocrText === 'string' && rec.ocrText.trim() ? rec.ocrText.trim() : undefined,
        isFavorite: Boolean(rec.isFavorite),
        createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : now,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : now,
      });
    }
  }

  return { places, documents, snaps, skippedCount };
}
