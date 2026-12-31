import {
  cleanupOrphanedDriveMedia,
  cleanupUnusedRestoredUris,
  contentFingerprint,
  detectMissingBackupRecords,
  mergePreservedDriveFiles,
  pdfAssetKey,
  placePhotoAssetKey,
  restoreSelectedDriveMedia,
  scanPageAssetKey,
  snapAssetKey,
  uploadSelectedDriveMedia,
} from '../src/core/backup/driveMediaSync';
import { parseSuiteBackup, serializeSuiteBackup } from '../src/core/backup/suiteBackup';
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
    base64: Buffer.from(`content:${uri}`).toString('base64'),
    sizeBytes: 32,
  })),
  writeRestoredMediaFile: jest.fn(async (folder: string, fileName: string) => {
    return `file:///restored/${folder}/${fileName}`;
  }),
}));

const samplePlace: SavedPlace = {
  id: 'place_1',
  name: 'Office Gate',
  category: 'work',
  latitude: 12.97,
  longitude: 77.59,
  address: 'MG Road, Bengaluru',
  visitCount: 1,
  photoUri: 'file:///old/place-photos/p1.jpg',
  isFavorite: false,
  createdAt: '2026-12-30T10:00:00.000Z',
  updatedAt: '2026-12-30T10:00:00.000Z',
};

const sampleDoc: ScannedDocument = {
  id: 'doc_1',
  title: 'ID Card',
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
  title: 'Rent Receipt',
  collection: 'payments',
  imageUri: 'file:///old/snap-vault/s1.png',
  tags: ['rent'],
  isFavorite: false,
  createdAt: '2026-12-30T10:00:00.000Z',
  updatedAt: '2026-12-30T10:00:00.000Z',
};

const samplePdf: SavedPdf = {
  id: 'pdf_1',
  title: 'Lease Agreement',
  fileName: 'lease.pdf',
  fileUri: 'file:///old/pdf-library/lease.pdf',
  fileSizeBytes: 1024,
  pageCount: 4,
  lastPage: 2,
  category: 'personal',
  bookmarks: [],
  annotations: [],
  isFavorite: false,
  lastOpenedAt: '2026-12-30T10:00:00.000Z',
  createdAt: '2026-12-30T10:00:00.000Z',
  updatedAt: '2026-12-30T10:00:00.000Z',
};

describe('driveMediaSync', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('uploads only selected categories and reuses already-uploaded Drive files by content fingerprint', async () => {
    const scanBase64 = Buffer.from(`content:${sampleDoc.pages[0].uri}`).toString('base64');
    const scanFp = contentFingerprint(scanBase64, 32);
    const scanDriveName = `media__scanned-docs__doc_1_pg_1__${scanFp}.jpg`;

    const fetchMock = jest
      .fn()
      // 1. listDriveAppDataFiles -> unchanged scan + 1 orphan scan (enabled) + 1 place photo (disabled!)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          files: [
            { id: 'drive_scan_existing', name: scanDriveName },
            { id: 'drive_orphan_scan', name: 'media__scanned-docs__deleted_doc_p1__10_deadbeef.jpg' },
            { id: 'drive_deselected_place', name: 'media__place-photos__place_1__10_12345678.jpg' },
            { id: 'drive_json_keep', name: 'daily-utility-backup.json' },
          ],
        }),
      })
      // 2. uploadDriveBinaryFile -> PDF gets uploaded
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: 'drive_pdf_new',
          name: 'media__pdf-library__pdf_1__32_abcd1234.pdf',
        }),
      })
      // 3. cleanupOrphanedDriveMedia -> DELETE only the orphan inside enabled category (`scans`)
      .mockResolvedValueOnce({
        ok: true,
        status: 204,
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const selection = { placePhotos: false, scans: true, snaps: false, pdfs: true };
    const result = await uploadSelectedDriveMedia(
      'tok_123',
      {
        places: [samplePlace],
        documents: [sampleDoc],
        snaps: [sampleSnap],
        pdfFiles: [samplePdf],
      },
      selection,
    );

    expect(result.reusedCount).toBe(1);
    expect(result.uploadedCount).toBe(1);
    expect(result.driveFiles[scanPageAssetKey('doc_1', 'pg_1')]?.fileId).toBe('drive_scan_existing');
    expect(result.driveFiles[pdfAssetKey('pdf_1')]?.fileId).toBe('drive_pdf_new');
    expect(result.driveFiles[placePhotoAssetKey('place_1')]).toBeUndefined();
    expect(result.driveFiles[snapAssetKey('snap_1')]).toBeUndefined();

    // Cleanup deletes ONLY the orphaned scan (enabled), never the deselected place photo or backup JSON
    const deleted = await cleanupOrphanedDriveMedia(
      'tok_123',
      result.existingByName,
      result.driveFiles,
      selection,
    );
    expect(deleted).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toContain('drive_orphan_scan');
    expect(fetchMock.mock.calls[2][1].method).toBe('DELETE');

    // mergePreservedDriveFiles keeps deselected categories & failed keys from previous manifest
    const preserved = mergePreservedDriveFiles(
      {
        [placePhotoAssetKey('place_1')]: {
          fileId: 'drive_deselected_place',
          name: 'media__place-photos__place_1__10_12345678.jpg',
          folder: 'place-photos',
          mimeType: 'image/jpeg',
        },
        [scanPageAssetKey('doc_2', 'pg_1')]: {
          fileId: 'drive_failed_prev_scan',
          name: 'media__scanned-docs__doc_2_pg_1__10_cafebabe.jpg',
          folder: 'scanned-docs',
          mimeType: 'image/jpeg',
        },
      },
      result.driveFiles,
      selection,
      new Set([scanPageAssetKey('doc_2', 'pg_1')]),
    );
    expect(preserved[placePhotoAssetKey('place_1')]?.fileId).toBe('drive_deselected_place');
    expect(preserved[scanPageAssetKey('doc_2', 'pg_1')]?.fileId).toBe('drive_failed_prev_scan');
  });

  it('uploads a fresh file when a place photo is replaced (different content fingerprint)', async () => {
    const oldFp = contentFingerprint(Buffer.from('old-photo-bytes').toString('base64'), 15);
    const oldDriveName = `media__place-photos__place_1__${oldFp}.jpg`;

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          files: [{ id: 'drv_old_photo', name: oldDriveName }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'drv_new_photo', name: 'media__place-photos__place_1__new.jpg' }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await uploadSelectedDriveMedia(
      'tok_123',
      { places: [samplePlace], documents: [], snaps: [], pdfFiles: [] },
      { placePhotos: true, scans: false, snaps: false, pdfs: false },
    );

    expect(result.reusedCount).toBe(0);
    expect(result.uploadedCount).toBe(1);
    expect(result.driveFiles[placePhotoAssetKey('place_1')]?.fileId).toBe('drv_new_photo');
  });

  it('uploads no binary files when all categories are deselected', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ files: [] }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await uploadSelectedDriveMedia(
      'tok_123',
      {
        places: [samplePlace],
        documents: [sampleDoc],
        snaps: [sampleSnap],
        pdfFiles: [samplePdf],
      },
      { placePhotos: false, scans: false, snaps: false, pdfs: false },
    );

    expect(result.uploadedCount).toBe(0);
    expect(result.driveFiles).toEqual({});
    expect(fetchMock).toHaveBeenCalledTimes(1); // Only lists existing files for orphan cleanup
  });

  it('restores selected files onto a new phone and rewrites URIs while skipping excluded categories', async () => {
    const rawJson = serializeSuiteBackup({
      places: [samplePlace],
      documents: [sampleDoc],
      snaps: [sampleSnap],
      pdfFiles: [samplePdf],
      driveFiles: {
        [placePhotoAssetKey('place_1')]: {
          fileId: 'drv_p1',
          name: 'media__place-photos__place_1.jpg',
          folder: 'place-photos',
          mimeType: 'image/jpeg',
        },
        [scanPageAssetKey('doc_1', 'pg_1')]: {
          fileId: 'drv_d1',
          name: 'media__scanned-docs__doc_1_pg_1.jpg',
          folder: 'scanned-docs',
          mimeType: 'image/jpeg',
        },
        [snapAssetKey('snap_1')]: {
          fileId: 'drv_s1',
          name: 'media__snap-vault__snap_1.png',
          folder: 'snap-vault',
          mimeType: 'image/png',
        },
        [pdfAssetKey('pdf_1')]: {
          fileId: 'drv_pdf1',
          name: 'media__pdf-library__pdf_1.pdf',
          folder: 'pdf-library',
          mimeType: 'application/pdf',
        },
      },
    });

    const parsed = parseSuiteBackup(rawJson);
    expect(Object.keys(parsed.driveFiles)).toHaveLength(4);

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    // Restore only Photos & PDFs; exclude Scans & Snaps
    const restored = await restoreSelectedDriveMedia('tok_123', parsed, {
      placePhotos: true,
      scans: false,
      snaps: false,
      pdfs: true,
    });

    expect(restored.downloadedCount).toBe(2);
    expect(restored.backup.places[0].photoUri).toBe(
      'file:///restored/place-photos/media__place-photos__place_1.jpg',
    );
    expect(restored.backup.pdfFiles[0].fileUri).toBe(
      'file:///restored/pdf-library/media__pdf-library__pdf_1.pdf',
    );
    // Excluded categories retain old missing URIs (and will be cleanly filtered out downstream)
    expect(restored.backup.documents[0].pages[0].uri).toBe('file:///old/scanned-docs/d1.jpg');
    expect(restored.backup.snaps[0].imageUri).toBe('file:///old/snap-vault/s1.png');
  });

  it('detects 1 or 2 missing PDFs, equal counts with different IDs, missing scan pages, and empty phone', () => {
    const pdf2: SavedPdf = { ...samplePdf, id: 'pdf_2', title: 'Tax Form' };
    const pdf3: SavedPdf = { ...samplePdf, id: 'pdf_3', title: 'Other PDF' };
    const docTwoPages: ScannedDocument = {
      ...sampleDoc,
      pages: [
        ...sampleDoc.pages,
        {
          id: 'pg_2',
          uri: 'file:///old/scanned-docs/d2.jpg',
          filter: 'original',
          rotation: 0,
          addedAt: '2026-12-30T10:00:00.000Z',
        },
      ],
    };

    const remote = {
      places: [samplePlace],
      documents: [docTwoPages],
      snaps: [sampleSnap],
      pdfFiles: [samplePdf, pdf2],
    };

    // 1 missing PDF
    const oneMissingPdf = detectMissingBackupRecords(remote, {
      places: [samplePlace],
      documents: [docTwoPages],
      snaps: [sampleSnap],
      pdfFiles: [samplePdf],
    });
    expect(oneMissingPdf.missingPdfIds).toEqual(['pdf_2']);
    expect(oneMissingPdf.summaryText).toBe('1 PDF');

    // Equal PDF count (2 vs 2) but different ID (pdf_2 replaced by pdf_3)
    const equalCountDiffId = detectMissingBackupRecords(remote, {
      places: [samplePlace],
      documents: [docTwoPages],
      snaps: [sampleSnap],
      pdfFiles: [samplePdf, pdf3],
    });
    expect(equalCountDiffId.missingPdfIds).toEqual(['pdf_2']);
    expect(equalCountDiffId.totalMissing).toBe(1);

    // 1 missing scan page within an existing document
    const missingPage = detectMissingBackupRecords(remote, {
      places: [samplePlace],
      documents: [sampleDoc], // only pg_1, missing pg_2
      snaps: [sampleSnap],
      pdfFiles: [samplePdf, pdf2],
    });
    expect(missingPage.missingScanPageCount).toBe(1);
    expect(missingPage.summaryText).toBe('1 scan page');

    // Empty phone detects all remote records
    const emptyLocal = detectMissingBackupRecords(remote, {
      places: [],
      documents: [],
      snaps: [],
      pdfFiles: [],
    });
    expect(emptyLocal.totalMissing).toBe(5);
    expect(emptyLocal.missingPdfIds).toEqual(['pdf_1', 'pdf_2']);

    // Place restored without its photo (e.g. Photos disabled or download failed) triggers warning
    const { photoUri: _removed, ...placeWithoutPhoto } = samplePlace;
    const missingPhoto = detectMissingBackupRecords(remote, {
      places: [placeWithoutPhoto],
      documents: [docTwoPages],
      snaps: [sampleSnap],
      pdfFiles: [samplePdf, pdf2],
    });
    expect(missingPhoto.missingPlacePhotoIds).toEqual(['place_1']);
    expect(missingPhoto.totalMissing).toBe(1);
    expect(missingPhoto.summaryText).toBe('1 place photo');
  });

  it('deletes only unused files created during restore and never touches pre-existing files', () => {
    const deleted: string[] = [];
    const createdUris = [
      'file:///restored/pdf-library/r_1_unused.pdf',
      'file:///restored/pdf-library/r_2_kept.pdf',
    ];
    const retainedUris = new Set([
      'file:///existing/newer-local.pdf',
      'file:///restored/pdf-library/r_2_kept.pdf',
    ]);

    // Pre-existing file referenced by an older backup (not in createdUris) must NEVER be deleted
    const count = cleanupUnusedRestoredUris(createdUris, retainedUris, (uri) => deleted.push(uri));
    expect(count).toBe(1);
    expect(deleted).toEqual(['file:///restored/pdf-library/r_1_unused.pdf']);
    expect(deleted).not.toContain('file:///existing/preexisting-old.pdf');
    expect(deleted).not.toContain('file:///restored/pdf-library/r_2_kept.pdf');
  });
});
