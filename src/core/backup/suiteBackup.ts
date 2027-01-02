import type { PdfCategory, SavedPdf } from '../../features/pdfreader/types';
import type { SavedPlace } from '../../features/places/types';
import { parsePlacesBackup } from '../../features/places/utils/backup';
import type {
  DocCategory,
  DocLayout,
  SavedEditPreset,
  ScanFilter,
  ScannedDocument,
  ScannedPage,
  ToneCurvePreset,
  ToneRecipe,
} from '../../features/scanner/types';
import { normalizeTags } from '../../features/snaps/store/snapsSlice';
import type { SavedSnap, SnapCollection } from '../../features/snaps/types';
import type { ManagedFolder } from '../storage/fileCleanup';

export type DriveAssetRef = {
  fileId: string;
  name: string;
  folder: ManagedFolder;
  mimeType: string;
  /** Deterministic content fingerprint (size + FNV-1a hex) so unchanged files survive cross-device restores while replaced files never reuse stale blobs */
  contentHash?: string;
  /** Exact local file URI that generated this Drive blob (prevents attaching an old image to a replaced/removed item) */
  sourceUri?: string;
  /** For linked scanner PDFs (`scan_pdf_*`), binds the Drive blob to the exact scan content revision */
  sourceScanUpdatedAt?: string;
};

export type EmbeddedAssetRef = {
  name: string;
  folder: ManagedFolder;
  mimeType: string;
  base64: string;
};

export type BackupSettings = {
  savedSignatureSvg?: string | null;
  savedInkStampUri?: string | null;
  savedEditPresets?: SavedEditPreset[];
};

export type SuiteBackupPayload = {
  app: 'daily-utility';
  version: 3;
  exportedAt: string;
  places: SavedPlace[];
  documents: ScannedDocument[];
  snaps: SavedSnap[];
  pdfFiles?: SavedPdf[];
  settings?: BackupSettings;
  driveFiles?: Record<string, DriveAssetRef>;
  embeddedFiles?: Record<string, EmbeddedAssetRef>;
};

export type ParsedSuiteBackup = {
  places: SavedPlace[];
  documents: ScannedDocument[];
  snaps: SavedSnap[];
  pdfFiles: SavedPdf[];
  settings?: BackupSettings;
  driveFiles: Record<string, DriveAssetRef>;
  embeddedFiles: Record<string, EmbeddedAssetRef>;
  skippedCount: number;
};

const VALID_PDF_CATEGORIES = new Set<PdfCategory>([
  'work',
  'bills',
  'books',
  'study',
  'personal',
  'other',
]);

const VALID_DOC_CATEGORIES = new Set<DocCategory>([
  'personal',
  'ids',
  'receipts',
  'bills',
  'medical',
  'work',
  'other',
]);

const VALID_SNAP_COLLECTIONS = new Set<SnapCollection>([
  'personal',
  'work',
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
  pdfFiles?: SavedPdf[];
  settings?: BackupSettings;
  driveFiles?: Record<string, DriveAssetRef>;
  embeddedFiles?: Record<string, EmbeddedAssetRef>;
}): string {
  const payload: SuiteBackupPayload = {
    app: 'daily-utility',
    version: 3,
    exportedAt: new Date().toISOString(),
    places: data.places,
    documents: data.documents,
    snaps: data.snaps,
    pdfFiles: data.pdfFiles ?? [],
    ...(data.settings ? { settings: data.settings } : {}),
    ...(data.driveFiles && Object.keys(data.driveFiles).length > 0
      ? { driveFiles: data.driveFiles }
      : {}),
    ...(data.embeddedFiles && Object.keys(data.embeddedFiles).length > 0
      ? { embeddedFiles: data.embeddedFiles }
      : {}),
  };
  return JSON.stringify(payload, null, 2);
}

const VALID_SCAN_FILTERS = new Set<ScanFilter>(['original', 'document', 'bw']);
const VALID_CURVE_PRESETS = new Set<ToneCurvePreset>([
  'none',
  'sCurve',
  'liftShadows',
  'crispInk',
]);

function parseToneRecipe(raw: unknown): ToneRecipe | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const num = (key: string, fallback: number, min: number, max: number): number => {
    const v = typeof r[key] === 'number' && Number.isFinite(r[key]) ? (r[key] as number) : fallback;
    return Math.max(min, Math.min(max, v));
  };
  const curvePreset = VALID_CURVE_PRESETS.has(r.curvePreset as ToneCurvePreset)
    ? (r.curvePreset as ToneCurvePreset)
    : 'none';
  return {
    blackPoint: num('blackPoint', 0, 0, 100),
    whitePoint: num('whitePoint', 255, 150, 255),
    gamma: num('gamma', 1, 0.4, 2.5),
    curvePreset,
    temperature: num('temperature', 0, -50, 50),
    tint: num('tint', 0, -50, 50),
    autoWhiteBalance: Boolean(r.autoWhiteBalance),
    saturation: num('saturation', 1, 0, 2),
    sharpen: num('sharpen', 0, 0, 1),
    deshadow: num('deshadow', 0, 0, 1),
  };
}

function parseBackupSettings(raw: unknown): BackupSettings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const savedEditPresets: SavedEditPreset[] = [];
  if (Array.isArray(r.savedEditPresets)) {
    for (const item of r.savedEditPresets) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const p = item as Record<string, unknown>;
      const id = typeof p.id === 'string' ? p.id.trim() : '';
      const name = typeof p.name === 'string' ? p.name.trim() : '';
      if (!id || !name) continue;
      const filter = VALID_SCAN_FILTERS.has(p.filter as ScanFilter)
        ? (p.filter as ScanFilter)
        : 'original';
      const toneRecipe = parseToneRecipe(p.toneRecipe);
      savedEditPresets.push({
        id,
        name,
        filter,
        ...(toneRecipe ? { toneRecipe } : {}),
      });
    }
  }
  return {
    savedSignatureSvg: typeof r.savedSignatureSvg === 'string' ? r.savedSignatureSvg : null,
    savedInkStampUri:
      typeof r.savedInkStampUri === 'string' && r.savedInkStampUri.trim()
        ? r.savedInkStampUri.trim()
        : null,
    savedEditPresets,
  };
}

export function parseSuiteBackup(rawJson: string): ParsedSuiteBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    throw new Error('Invalid JSON format. Please paste a valid Daily Utility backup JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup JSON must be an object containing suite data.');
  }

  const obj = parsed as Record<string, unknown>;
  const hasAnySection =
    Array.isArray(obj.places) ||
    Array.isArray(obj.documents) ||
    Array.isArray(obj.snaps) ||
    Array.isArray(obj.pdfFiles);

  if (!hasAnySection) {
    throw new Error(
      'Backup JSON must contain at least one of "places", "documents", "snaps", or "pdfFiles".',
    );
  }

  const validFolders = new Set<ManagedFolder>([
    'place-photos',
    'scanned-docs',
    'snap-vault',
    'pdf-library',
  ]);
  const driveFiles: Record<string, DriveAssetRef> = {};
  if (obj.driveFiles && typeof obj.driveFiles === 'object' && !Array.isArray(obj.driveFiles)) {
    for (const [key, rawRef] of Object.entries(obj.driveFiles as Record<string, unknown>)) {
      if (!rawRef || typeof rawRef !== 'object') continue;
      const r = rawRef as Record<string, unknown>;
      if (
        typeof r.fileId === 'string' &&
        typeof r.name === 'string' &&
        typeof r.folder === 'string' &&
        validFolders.has(r.folder as ManagedFolder) &&
        typeof r.mimeType === 'string'
      ) {
        driveFiles[key] = {
          fileId: r.fileId,
          name: r.name,
          folder: r.folder as ManagedFolder,
          mimeType: r.mimeType,
          ...(typeof r.contentHash === 'string' && r.contentHash.trim()
            ? { contentHash: r.contentHash.trim() }
            : {}),
          ...(typeof r.sourceUri === 'string' && r.sourceUri.trim()
            ? { sourceUri: r.sourceUri.trim() }
            : {}),
          ...(typeof r.sourceScanUpdatedAt === 'string' && r.sourceScanUpdatedAt.trim()
            ? { sourceScanUpdatedAt: r.sourceScanUpdatedAt.trim() }
            : {}),
        };
      }
    }
  }

  const settings = parseBackupSettings(obj.settings);

  const embeddedFiles: Record<string, EmbeddedAssetRef> = {};
  if (obj.embeddedFiles && typeof obj.embeddedFiles === 'object' && !Array.isArray(obj.embeddedFiles)) {
    for (const [key, rawRef] of Object.entries(obj.embeddedFiles as Record<string, unknown>)) {
      if (!rawRef || typeof rawRef !== 'object') continue;
      const r = rawRef as Record<string, unknown>;
      if (
        typeof r.name === 'string' &&
        typeof r.folder === 'string' &&
        validFolders.has(r.folder as ManagedFolder) &&
        typeof r.mimeType === 'string' &&
        typeof r.base64 === 'string' &&
        r.base64.length > 0
      ) {
        embeddedFiles[key] = {
          name: r.name,
          folder: r.folder as ManagedFolder,
          mimeType: r.mimeType,
          base64: r.base64,
        };
      }
    }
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
      const validPages = rawPages.filter((p) => p && typeof p.uri === 'string');
      const ocrText =
        typeof rec.ocrText === 'string' && rec.ocrText.trim() ? rec.ocrText.trim() : undefined;
      const ocrStale =
        rec.ocrStale === true ? true : rec.ocrStale === false ? false : undefined;
      documents.push({
        id:
          typeof rec.id === 'string' && rec.id.trim()
            ? rec.id.trim()
            : `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title,
        category: VALID_DOC_CATEGORIES.has(rawCat) ? rawCat : 'other',
        layout: (rec.layout === 'idCard' ? 'idCard' : 'standard') as DocLayout,
        notes: typeof rec.notes === 'string' && rec.notes.trim() ? rec.notes.trim() : undefined,
        ocrText,
        ocrStale,
        contentUpdatedAt:
          typeof rec.contentUpdatedAt === 'string' && rec.contentUpdatedAt.trim()
            ? rec.contentUpdatedAt.trim()
            : undefined,
        pages: validPages,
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
      const id =
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id.trim()
          : `snap_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      const imageUri = typeof rec.imageUri === 'string' ? rec.imageUri.trim() : '';
      const hasBackedUpAsset = Boolean(embeddedFiles[`snap:${id}`] || driveFiles[`snap:${id}`]);
      if (!title || (!imageUri && !hasBackedUpAsset)) {
        skippedCount++;
        continue;
      }
      const rawCol =
        typeof rec.collection === 'string' ? (rec.collection as SnapCollection) : 'other';
      const now = new Date().toISOString();
      snaps.push({
        id,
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

  const pdfFiles: SavedPdf[] = [];
  if (Array.isArray(obj.pdfFiles)) {
    for (const item of obj.pdfFiles) {
      if (!item || typeof item !== 'object') {
        skippedCount++;
        continue;
      }
      const rec = item as Record<string, unknown>;
      const id =
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id.trim()
          : `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      const fileUri = typeof rec.fileUri === 'string' ? rec.fileUri.trim() : '';
      const hasBackedUpAsset = Boolean(embeddedFiles[`pdf:${id}`] || driveFiles[`pdf:${id}`]);
      if (!title || (!fileUri && !hasBackedUpAsset)) {
        skippedCount++;
        continue;
      }
      const rawCat = typeof rec.category === 'string' ? (rec.category as PdfCategory) : 'other';
      const now = new Date().toISOString();
      pdfFiles.push({
        id,
        title,
        fileName:
          typeof rec.fileName === 'string' && rec.fileName.trim()
            ? rec.fileName.trim()
            : `${title}.pdf`,
        fileUri,
        fileSizeBytes: typeof rec.fileSizeBytes === 'number' ? rec.fileSizeBytes : 0,
        pageCount: typeof rec.pageCount === 'number' ? rec.pageCount : 0,
        lastPage: typeof rec.lastPage === 'number' && rec.lastPage >= 1 ? rec.lastPage : 1,
        category: VALID_PDF_CATEGORIES.has(rawCat) ? rawCat : 'other',
        bookmarks: Array.isArray(rec.bookmarks) ? rec.bookmarks : [],
        annotations: Array.isArray(rec.annotations) ? rec.annotations : [],
        sourceScanUpdatedAt:
          typeof rec.sourceScanUpdatedAt === 'string' ? rec.sourceScanUpdatedAt : undefined,
        extractedPreview:
          typeof rec.extractedPreview === 'string' && rec.extractedPreview.trim()
            ? rec.extractedPreview.trim()
            : undefined,
        isFavorite: Boolean(rec.isFavorite),
        lastOpenedAt: typeof rec.lastOpenedAt === 'string' ? rec.lastOpenedAt : now,
        createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : now,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : now,
      });
    }
  }

  return {
    places,
    documents,
    snaps,
    pdfFiles,
    ...(settings ? { settings } : {}),
    driveFiles,
    embeddedFiles,
    skippedCount,
  };
}

/**
 * Google Drive backups store library metadata and local file URIs, not the
 * binary scans/snaps/PDFs. Drop items whose required files are unavailable on
 * this device and strip missing optional photos so restored libraries never
 * show broken attachments.
 */
export function filterBackupForAvailableFiles(
  parsed: ParsedSuiteBackup,
  isAvailable: (uri: string) => boolean,
): ParsedSuiteBackup {
  let skippedCount = parsed.skippedCount;

  const places = parsed.places.map((place) => {
    if (!place.photoUri || isAvailable(place.photoUri)) return place;
    const { photoUri: _missingPhoto, ...rest } = place;
    return rest;
  });

  const documents = parsed.documents
    .filter((doc) => {
      const keep = doc.pages.every((page) => isAvailable(page.uri));
      if (!keep) skippedCount++;
      return keep;
    })
    .map((doc) => ({
      ...doc,
      pages: doc.pages.map((page) => {
        if (!page.annotations?.some((a) => a.type === 'stamp' && !isAvailable(a.imageUri))) {
          return page;
        }
        return {
          ...page,
          annotations: page.annotations.filter(
            (a) => a.type !== 'stamp' || isAvailable(a.imageUri),
          ),
        };
      }),
    }));

  const snaps = parsed.snaps.filter((snap) => {
    const keep = isAvailable(snap.imageUri);
    if (!keep) skippedCount++;
    return keep;
  });

  const pdfFiles = parsed.pdfFiles.filter((pdf) => {
    const keep = isAvailable(pdf.fileUri);
    if (!keep) skippedCount++;
    return keep;
  });

  const settings = parsed.settings
    ? {
        ...parsed.settings,
        savedInkStampUri:
          parsed.settings.savedInkStampUri &&
          !isAvailable(parsed.settings.savedInkStampUri)
            ? null
            : parsed.settings.savedInkStampUri ?? null,
      }
    : undefined;

  return {
    places,
    documents,
    snaps,
    pdfFiles,
    ...(settings ? { settings } : {}),
    driveFiles: parsed.driveFiles,
    embeddedFiles: parsed.embeddedFiles,
    skippedCount,
  };
}

/**
 * Removes inline `data:` base64 URIs (used on Web storage) from any category
 * the user deselected so metadata-only backups never leak binary payloads.
 */
export function stripDeselectedDataUris(
  data: {
    places: SavedPlace[];
    documents: ScannedDocument[];
    snaps: SavedSnap[];
    pdfFiles: SavedPdf[];
    settings?: BackupSettings;
  },
  selection: {
    placePhotos: boolean;
    scans: boolean;
    snaps: boolean;
    pdfs: boolean;
  },
): {
  places: SavedPlace[];
  documents: ScannedDocument[];
  snaps: SavedSnap[];
  pdfFiles: SavedPdf[];
  settings?: BackupSettings;
} {
  const places = selection.placePhotos
    ? data.places
    : data.places.map((p) => {
        if (!p.photoUri?.startsWith('data:')) return p;
        const { photoUri: _stripped, ...rest } = p;
        return rest;
      });

  const documents = selection.scans
    ? data.documents
    : data.documents.map((doc) => ({
        ...doc,
        pages: doc.pages.map((page) => {
          const hasDataStamp = page.annotations?.some(
            (a) => a.type === 'stamp' && a.imageUri.startsWith('data:'),
          );
          if (!page.uri.startsWith('data:') && !hasDataStamp) return page;
          return {
            ...page,
            ...(page.uri.startsWith('data:') ? { uri: '' } : {}),
            ...(hasDataStamp && page.annotations
              ? {
                  annotations: page.annotations.map((a) =>
                    a.type === 'stamp' && a.imageUri.startsWith('data:')
                      ? { ...a, imageUri: '' }
                      : a,
                  ),
                }
              : {}),
          };
        }),
      }));

  const snaps = selection.snaps
    ? data.snaps
    : data.snaps.map((snap) =>
        snap.imageUri.startsWith('data:') ? { ...snap, imageUri: '' } : snap,
      );

  const pdfFiles = selection.pdfs
    ? data.pdfFiles
    : data.pdfFiles.map((pdf) =>
        pdf.fileUri.startsWith('data:') ? { ...pdf, fileUri: '' } : pdf,
      );

  const settings = data.settings
    ? {
        ...data.settings,
        ...(selection.scans
          ? {}
          : {
              savedInkStampUri: data.settings.savedInkStampUri?.startsWith('data:')
                ? null
                : data.settings.savedInkStampUri ?? null,
            }),
      }
    : undefined;

  return { places, documents, snaps, pdfFiles, ...(settings ? { settings } : {}) };
}
