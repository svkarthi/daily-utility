import {
  buildLocalBackupJson,
  decodeBase64ToBytes,
  restoreEmbeddedLocalMedia,
} from '../src/core/backup/localBackup';
import pdfFilesReducer, { importPdfFiles } from '../src/features/pdfreader/store/pdfFilesSlice';
import {
  pdfAssetKey,
  placePhotoAssetKey,
  scanPageAssetKey,
  snapAssetKey,
} from '../src/core/backup/driveMediaSync';
import { parseSuiteBackup } from '../src/core/backup/suiteBackup';
import type { SavedPdf } from '../src/features/pdfreader/types';
import type { SavedPlace } from '../src/features/places/types';
import type { ScannedDocument } from '../src/features/scanner/types';
import type { SavedSnap } from '../src/features/snaps/types';

jest.mock('../src/core/backup/fileAvailability', () => ({
  isBackupFileAvailable: jest.fn(() => false),
}));

jest.mock('../src/core/backup/mediaFileIo', () => ({
  readLocalFileAsBase64: jest.fn(async (uri: string) => ({
    ok: true,
    base64: Buffer.from(`bytes:${uri}`).toString('base64'),
    sizeBytes: 24,
  })),
  writeRestoredMediaFile: jest.fn(async (folder: string, fileName: string) => {
    return `file:///restored/${folder}/${fileName}`;
  }),
}));

const samplePlace: SavedPlace = {
  id: 'place_1',
  name: 'Home Gate',
  category: 'personal',
  latitude: 12.97,
  longitude: 77.59,
  address: 'Indiranagar',
  visitCount: 2,
  photoUri: 'file:///old/place-photos/p1.jpg',
  isFavorite: true,
  createdAt: '2026-12-30T10:00:00.000Z',
  updatedAt: '2026-12-30T10:00:00.000Z',
};

const sampleDoc: ScannedDocument = {
  id: 'doc_1',
  title: 'Passport',
  category: 'ids',
  layout: 'standard',
  pages: [
    {
      id: 'pg_1',
      uri: 'file:///old/scanned-docs/d1.jpg',
      filter: 'original',
      rotation: 0,
      addedAt: '2026-12-30T10:00:00.000Z',
    },
  ],
  isFavorite: false,
  createdAt: '2026-12-30T10:00:00.000Z',
  updatedAt: '2026-12-30T10:00:00.000Z',
};

const sampleSnap: SavedSnap = {
  id: 'snap_1',
  title: 'Flight Ticket',
  collection: 'tickets',
  imageUri: 'file:///old/snap-vault/s1.png',
  tags: ['travel'],
  isFavorite: false,
  createdAt: '2026-12-30T10:00:00.000Z',
  updatedAt: '2026-12-30T10:00:00.000Z',
};

const samplePdf: SavedPdf = {
  id: 'pdf_1',
  title: 'Invoice',
  fileName: 'invoice.pdf',
  fileUri: 'file:///old/pdf-library/invoice.pdf',
  fileSizeBytes: 512,
  pageCount: 2,
  lastPage: 1,
  category: 'bills',
  bookmarks: [],
  annotations: [],
  isFavorite: false,
  lastOpenedAt: '2026-12-30T10:00:00.000Z',
  createdAt: '2026-12-30T10:00:00.000Z',
  updatedAt: '2026-12-30T10:00:00.000Z',
};

describe('localBackup', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('embeds only selected file categories during offline export', async () => {
    const built = await buildLocalBackupJson(
      {
        places: [samplePlace],
        documents: [sampleDoc],
        snaps: [sampleSnap],
        pdfFiles: [samplePdf],
      },
      { placePhotos: true, scans: false, snaps: true, pdfs: false },
    );

    expect(built.embeddedCount).toBe(2);
    const parsed = parseSuiteBackup(built.json);
    expect(parsed.embeddedFiles[placePhotoAssetKey('place_1')]).toBeDefined();
    expect(parsed.embeddedFiles[snapAssetKey('snap_1')]).toBeDefined();
    expect(parsed.embeddedFiles[scanPageAssetKey('doc_1', 'pg_1')]).toBeUndefined();
    expect(parsed.embeddedFiles[pdfAssetKey('pdf_1')]).toBeUndefined();
  });

  it('exports metadata-only JSON when all categories are deselected', async () => {
    const built = await buildLocalBackupJson(
      {
        places: [samplePlace],
        documents: [sampleDoc],
        snaps: [sampleSnap],
        pdfFiles: [samplePdf],
      },
      { placePhotos: false, scans: false, snaps: false, pdfs: false },
    );

    expect(built.embeddedCount).toBe(0);
    const parsed = parseSuiteBackup(built.json);
    expect(parsed.embeddedFiles).toEqual({});
    expect(parsed.places).toHaveLength(1);
  });

  it('restores selected embedded files onto a new phone and rewrites URIs', async () => {
    const built = await buildLocalBackupJson(
      {
        places: [samplePlace],
        documents: [sampleDoc],
        snaps: [sampleSnap],
        pdfFiles: [samplePdf],
      },
      { placePhotos: true, scans: true, snaps: true, pdfs: true },
    );

    const restored = await restoreEmbeddedLocalMedia(built.json, {
      placePhotos: false,
      scans: true,
      snaps: false,
      pdfs: true,
    });

    expect(restored.restoredFilesCount).toBe(2);
    expect(restored.backup.documents[0].pages[0].uri).toBe(
      'file:///restored/scanned-docs/local__scanned-docs__doc_1_pg_1.jpg',
    );
    expect(restored.backup.pdfFiles[0].fileUri).toBe(
      'file:///restored/pdf-library/local__pdf-library__pdf_1.pdf',
    );
    expect(restored.backup.places[0].photoUri).toBe('file:///old/place-photos/p1.jpg');
    expect(restored.backup.snaps[0].imageUri).toBe('file:///old/snap-vault/s1.png');
  });

  it('strips inline web data: URIs for deselected categories and enforces the 25MB bundle budget', async () => {
    const webPdf: SavedPdf = {
      ...samplePdf,
      fileUri: 'data:application/pdf;base64,JVBERi0xLjQ=',
    };
    const metaOnly = await buildLocalBackupJson(
      { places: [], documents: [], snaps: [], pdfFiles: [webPdf] },
      { placePhotos: false, scans: false, snaps: false, pdfs: false },
    );
    expect(metaOnly.json).not.toContain('JVBERi0xLjQ=');

    const mediaIo = jest.requireMock('../src/core/backup/mediaFileIo') as {
      readLocalFileAsBase64: jest.Mock;
    };
    mediaIo.readLocalFileAsBase64.mockResolvedValue({
      ok: true,
      base64: 'AAAA',
      sizeBytes: 9 * 1024 * 1024, // 9MB each -> 3rd file hits 25MB total budget
    });

    const threePdfs: SavedPdf[] = [
      { ...samplePdf, id: 'p1' },
      { ...samplePdf, id: 'p2' },
      { ...samplePdf, id: 'p3' },
    ];
    const budgeted = await buildLocalBackupJson(
      { places: [], documents: [], snaps: [], pdfFiles: threePdfs },
      { placePhotos: false, scans: false, snaps: false, pdfs: true },
    );
    expect(budgeted.embeddedCount).toBe(2);
    expect(budgeted.skippedBudgetCount).toBe(1);
  });

  it('restores web data: URI PDFs and snaps cleanly after stripping inline data from metadata', async () => {
    const mediaIo = jest.requireMock('../src/core/backup/mediaFileIo') as {
      readLocalFileAsBase64: jest.Mock;
    };
    mediaIo.readLocalFileAsBase64.mockResolvedValue({
      ok: true,
      base64: Buffer.from('pdf-bytes').toString('base64'),
      sizeBytes: 9,
    });

    const webPdf: SavedPdf = { ...samplePdf, fileUri: 'data:application/pdf;base64,cGRm' };
    const webSnap: SavedSnap = { ...sampleSnap, imageUri: 'data:image/png;base64,aW1n' };

    const exported = await buildLocalBackupJson(
      { places: [], documents: [], snaps: [webSnap], pdfFiles: [webPdf] },
      { placePhotos: false, scans: false, snaps: true, pdfs: true },
    );

    const restored = await restoreEmbeddedLocalMedia(exported.json, {
      placePhotos: false,
      scans: false,
      snaps: true,
      pdfs: true,
    });
    expect(restored.restoredFilesCount).toBe(2);
    expect(restored.backup.pdfFiles).toHaveLength(1);
    expect(restored.backup.pdfFiles[0].fileUri).toContain('file:///restored/pdf-library/');
    expect(restored.backup.snaps).toHaveLength(1);
    expect(restored.backup.snaps[0].imageUri).toContain('file:///restored/snap-vault/');
  });

  it('decodes Base64 cleanly in an isolated runtime without globalThis.atob', () => {
    const originalAtob = globalThis.atob;
    // Simulate Android Hermes runtime without globalThis.atob
    (globalThis as { atob?: unknown }).atob = undefined;
    try {
      const payload = 'Daily Utility Offline PDF ✓ 12345';
      const b64 = Buffer.from(payload, 'utf8').toString('base64');
      const decoded = decodeBase64ToBytes(b64);
      expect(Buffer.from(decoded).toString('utf8')).toBe(payload);
    } finally {
      (globalThis as { atob?: unknown }).atob = originalAtob;
    }
  });

  it('preserves newer local PDF edits and merges bookmarks/annotations when importing an older backup', () => {
    const newerLocal: SavedPdf = {
      ...samplePdf,
      lastPage: 5,
      updatedAt: '2026-12-31T08:00:00.000Z',
      bookmarks: [{ id: 'bm_5', page: 5, label: 'Ch 5', createdAt: '2026-12-31T08:00:00.000Z' }],
      annotations: [
        { id: 'a_new', page: 5, kind: 'note', text: 'Latest note', color: '#FACC15', createdAt: '2026-12-31T08:00:00.000Z' },
      ],
    };
    const olderBackup: SavedPdf = {
      ...samplePdf,
      lastPage: 2,
      updatedAt: '2026-12-20T08:00:00.000Z',
      bookmarks: [{ id: 'bm_2', page: 2, label: 'Ch 2', createdAt: '2026-12-20T08:00:00.000Z' }],
      annotations: [
        { id: 'a_old', page: 2, kind: 'note', text: 'Old note', color: '#FACC15', createdAt: '2026-12-20T08:00:00.000Z' },
      ],
    };

    const initial = { items: [newerLocal], hydrated: true, storageEngine: 'sqlite' as const };
    const next = pdfFilesReducer(initial, importPdfFiles([olderBackup]));
    expect(next.items[0].lastPage).toBe(5);
    expect(next.items[0].bookmarks.map((b) => b.page)).toEqual([2, 5]);
    expect(next.items[0].annotations.map((a) => a.id).sort()).toEqual(['a_new', 'a_old']);
  });
  it('backs up and restores ink stamp annotations and scanner settings', async () => {
    const stampUri = 'data:image/png;base64,c3RhbXA=';
    const stampDoc: ScannedDocument = {
      ...sampleDoc,
      pages: [
        {
          ...sampleDoc.pages[0],
          annotations: [
            { id: 'st1', type: 'stamp', x: 0.1, y: 0.1, width: 0.2, height: 0.1, imageUri: stampUri },
          ],
        },
      ],
    };
    const settings = {
      savedInkStampUri: 'file:///signatures/ink_stamp_1.png',
      savedSignatureSvg: '<svg />',
      savedEditPresets: [
        {
          id: 'preset_1',
          name: 'Receipt',
          filter: 'document' as const,
          toneRecipe: {
            blackPoint: 10,
            whitePoint: 240,
            gamma: 1,
            curvePreset: 'crispInk' as const,
            temperature: 0,
            tint: 0,
            autoWhiteBalance: false,
            saturation: 1,
            sharpen: 0.4,
            deshadow: 0,
          },
        },
      ],
    };
    const built = await buildLocalBackupJson(
      { places: [], documents: [stampDoc], snaps: [], pdfFiles: [], settings },
      { placePhotos: false, scans: true, snaps: false, pdfs: false },
    );
    expect(built.embeddedCount).toBe(3);
    const rawParsed = parseSuiteBackup(built.json);
    expect(rawParsed.documents[0].pages[0].annotations?.[0].type === 'stamp' && rawParsed.documents[0].pages[0].annotations?.[0].imageUri).toBe('');
    expect(rawParsed.settings?.savedEditPresets?.[0].name).toBe('Receipt');

    const restored = await restoreEmbeddedLocalMedia(built.json, {
      placePhotos: false,
      scans: true,
      snaps: false,
      pdfs: false,
    });
    expect(restored.restoredFilesCount).toBe(3);
    const stamp = restored.backup.documents[0].pages[0].annotations?.[0];
    expect(stamp?.type).toBe('stamp');
    expect(stamp && stamp.type === 'stamp' ? stamp.imageUri : '').toContain('/scanned-docs/');
    expect(restored.backup.settings?.savedInkStampUri).toContain('/scanned-docs/');
    expect(restored.backup.settings?.savedEditPresets?.[0]).toMatchObject({
      id: 'preset_1',
      name: 'Receipt',
      filter: 'document',
    });
  });

});
