import { Platform } from 'react-native';

import {
  contentFingerprint,
  mergePreservedDriveFiles,
  pdfAssetKey,
  placePhotoAssetKey,
  resolvePreservedDriveFiles,
  restoreSelectedDriveMedia,
  scanPageAssetKey,
  snapAssetKey,
} from '../src/core/backup/driveMediaSync';
import { buildPdfViewerHtml } from '../src/features/pdfreader/components/pdfViewerHtml';
import {
  buildLocalBackupJson,
  restoreEmbeddedLocalMedia,
} from '../src/core/backup/localBackup';
import {
  filterBackupForAvailableFiles,
  parseSuiteBackup,
  serializeSuiteBackup,
  type DriveAssetRef,
  type ParsedSuiteBackup,
} from '../src/core/backup/suiteBackup';
import {
  parsePlacesBackup,
  serializePlacesBackup,
} from '../src/features/places/utils/backup';
import { selectCurrentPdfs } from '../src/features/pdfreader/store/currentPdfs';
import pdfFilesReducer, { addPdfFile } from '../src/features/pdfreader/store/pdfFilesSlice';
import documentsReducer, {
  addDocument,
  toggleDocumentFavorite,
  updateDocument,
} from '../src/features/scanner/store/documentsSlice';
import { getDocumentContentRevision } from '../src/features/scanner/types';

jest.mock('../src/core/sync/googleDriveBackup', () => ({
  downloadDriveBinaryFile: jest.fn(),
  listDriveAppDataFiles: jest.fn(),
  uploadDriveBinaryFile: jest.fn(),
  deleteDriveFileById: jest.fn(),
}));

jest.mock('../src/core/backup/mediaFileIo', () => ({
  readLocalFileAsBase64: jest.fn(async (uri: string) => {
    if (!uri.startsWith('data:')) return { ok: false, reason: 'missing' };
    const base64 = uri.slice(uri.indexOf(',') + 1);
    return { ok: true, base64, sizeBytes: Math.floor((base64.length * 3) / 4) };
  }),
  writeRestoredMediaFile: jest.fn(async () => null),
}));

jest.mock('../src/core/backup/fileAvailability', () => ({
  isBackupFileAvailable: () => false,
}));

describe('Android functional review regressions (2027-01-02)', () => {
  it('P0: omits stale linked-PDF Drive refs when scan revision advances during partial or failed backup', () => {
    const oldRef: DriveAssetRef = {
      fileId: 'drive-old-unredacted',
      name: 'media__pdf-library__scan_pdf_doc1__old.pdf',
      folder: 'pdf-library',
      mimeType: 'application/pdf',
      sourceScanUpdatedAt: '2027-01-01T10:00:00.000Z',
    };
    const previousDriveFiles = { [pdfAssetKey('scan_pdf_doc1')]: oldRef };
    const currentRevisions = new Map<string, string | undefined>([
      ['scan_pdf_doc1', '2027-01-01T11:00:00.000Z'],
    ]);

    // Case 1: PDFs deselected during backup after scan was redacted
    const mergedDisabled = mergePreservedDriveFiles(
      previousDriveFiles,
      {},
      { placePhotos: true, scans: true, snaps: true, pdfs: false },
      new Set(),
      currentRevisions,
    );
    expect(mergedDisabled[pdfAssetKey('scan_pdf_doc1')]).toBeUndefined();

    // Case 2: PDF upload failed during backup
    const mergedFailed = mergePreservedDriveFiles(
      previousDriveFiles,
      {},
      { placePhotos: true, scans: true, snaps: true, pdfs: true },
      new Set([pdfAssetKey('scan_pdf_doc1')]),
      currentRevisions,
    );
    expect(mergedFailed[pdfAssetKey('scan_pdf_doc1')]).toBeUndefined();

    // Case 3: Matching revision IS safely preserved when PDFs are deselected
    const sameRevisions = new Map<string, string | undefined>([
      ['scan_pdf_doc1', '2027-01-01T10:00:00.000Z'],
    ]);
    const mergedMatching = mergePreservedDriveFiles(
      previousDriveFiles,
      {},
      { placePhotos: true, scans: true, snaps: true, pdfs: false },
      new Set(),
      sameRevisions,
    );
    expect(mergedMatching[pdfAssetKey('scan_pdf_doc1')]).toEqual(oldRef);
  });

  it('P0: drops mismatched linked-PDF Drive refs during restore so old bytes are never attached to a new revision', async () => {
    const parsed: ParsedSuiteBackup = {
      places: [],
      documents: [],
      snaps: [],
      pdfFiles: [
        {
          id: 'scan_pdf_doc1',
          title: 'Statement',
          fileName: 'Statement.pdf',
          fileUri: 'file:///pdf-library/missing.pdf',
          fileSizeBytes: 1200,
          pageCount: 1,
          lastPage: 1,
          category: 'work',
          bookmarks: [],
          annotations: [],
          sourceScanUpdatedAt: '2027-01-01T11:00:00.000Z',
          isFavorite: false,
          lastOpenedAt: '2027-01-01T11:00:00.000Z',
          createdAt: '2027-01-01T10:00:00.000Z',
          updatedAt: '2027-01-01T11:00:00.000Z',
        },
      ],
      driveFiles: {
        [pdfAssetKey('scan_pdf_doc1')]: {
          fileId: 'drive-old-unredacted',
          name: 'media__pdf-library__scan_pdf_doc1__old.pdf',
          folder: 'pdf-library',
          mimeType: 'application/pdf',
          sourceScanUpdatedAt: '2027-01-01T10:00:00.000Z',
        },
      },
      embeddedFiles: {},
      skippedCount: 0,
    };

    const res = await restoreSelectedDriveMedia('token', parsed, {
      placePhotos: true,
      scans: true,
      snaps: true,
      pdfs: true,
    });
    expect(res.downloadedCount).toBe(0);
    expect(res.backup.pdfFiles).toHaveLength(0);
  });

  it('P1: keeps distinct IDs for generated PDF outputs even when filename and byte size match', () => {
    let state = pdfFilesReducer(
      undefined,
      addPdfFile({
        id: 'pdf_split_1',
        title: 'Report (p.1)',
        fileName: 'Report_p1.pdf',
        fileUri: 'file:///pdf-library/split_1.pdf',
        fileSizeBytes: 2048,
        pageCount: 1,
        category: 'work',
        allowDuplicate: true,
      }),
    );
    state = pdfFilesReducer(
      state,
      addPdfFile({
        id: 'pdf_split_2',
        title: 'Report (p.1)',
        fileName: 'Report_p1.pdf',
        fileUri: 'file:///pdf-library/split_2.pdf',
        fileSizeBytes: 2048,
        pageCount: 1,
        category: 'work',
        allowDuplicate: true,
      }),
    );
    expect(state.items.map((p) => p.id)).toEqual(['pdf_split_2', 'pdf_split_1']);
  });

  it('P2: starring a scan preserves its linked PDF, while editing content invalidates it', () => {
    let docsState = documentsReducer(
      undefined,
      addDocument({
        id: 'doc1',
        title: 'ID Card',
        category: 'ids',
        pages: [
          {
            id: 'p1',
            uri: 'file:///scanned-docs/p1.jpg',
            rotation: 0,
            filter: 'original',
            addedAt: '2027-01-01T10:00:00.000Z',
          },
        ],
      }),
    );
    const rev = getDocumentContentRevision(docsState.items[0]);
    const pdfsState = pdfFilesReducer(
      undefined,
      addPdfFile({
        id: 'scan_pdf_doc1',
        title: 'ID Card',
        fileName: 'ID_Card.pdf',
        fileUri: 'file:///pdf-library/id.pdf',
        fileSizeBytes: 1000,
        pageCount: 1,
        category: 'other',
        sourceScanUpdatedAt: rev,
      }),
    );

    // Starring the scan must NOT hide the linked PDF
    docsState = documentsReducer(docsState, toggleDocumentFavorite('doc1'));
    expect(docsState.items[0].isFavorite).toBe(true);
    const afterStar = selectCurrentPdfs({
      documents: docsState,
      pdfFiles: pdfsState,
    } as never);
    expect(afterStar).toHaveLength(1);

    // Editing content MUST invalidate the old linked PDF
    docsState = documentsReducer(
      docsState,
      updateDocument({
        id: 'doc1',
        title: 'ID Card',
        category: 'ids',
        pages: [
          {
            ...docsState.items[0].pages[0],
            annotations: [{ id: 'r1', type: 'redact', x: 0.1, y: 0.1, width: 0.2, height: 0.1 }],
            annotationSpace: 'image',
          },
        ],
      }),
    );
    const afterEdit = selectCurrentPdfs({
      documents: docsState,
      pdfFiles: pdfsState,
    } as never);
    expect(afterEdit).toHaveLength(0);
  });

  it('preserves personal & work categories across Places and Suite backup round-trips', () => {
    const now = '2027-01-02T00:00:00.000Z';
    const placeRes = parsePlacesBackup(
      serializePlacesBackup([
        {
          id: 'pl1',
          name: 'Home',
          address: 'Main Street',
          category: 'personal',
          latitude: 13.0,
          longitude: 80.2,
          isFavorite: false,
          visitCount: 0,
          createdAt: now,
          updatedAt: now,
        },
      ]),
    );
    expect(placeRes.places[0].category).toBe('personal');

    const suiteRes = parseSuiteBackup(
      serializeSuiteBackup({
        places: placeRes.places,
        documents: [
          {
            id: 'd1',
            title: 'ID',
            category: 'personal',
            layout: 'standard',
            pages: [{ id: 'p1', uri: 'file:///scanned-docs/p1.jpg', rotation: 0, filter: 'original', addedAt: now }],
            isFavorite: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
        snaps: [
          {
            id: 's1',
            title: 'Receipt',
            collection: 'personal',
            imageUri: 'file:///snap-vault/s1.jpg',
            tags: [],
            isFavorite: false,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 's2',
            title: 'Badge',
            collection: 'work',
            imageUri: 'file:///snap-vault/s2.jpg',
            tags: [],
            isFavorite: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
        pdfFiles: [],
      }),
    );
    expect(suiteRes.documents[0].category).toBe('personal');
    expect(suiteRes.snaps.map((s) => s.collection)).toEqual(['personal', 'work']);
  });

  it('restores embedded local backup media as data URIs on web without losing items', async () => {
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    try {
      const now = '2027-01-02T00:00:00.000Z';
      const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=';
      const tinyPdf = 'data:application/pdf;base64,JVBERi0xLjQK';
      const built = await buildLocalBackupJson(
        {
          places: [
            {
              id: 'pl1',
              name: 'Home',
              address: 'Main Street',
              category: 'personal',
              latitude: 13.0,
              longitude: 80.2,
              photoUri: tinyPng,
              isFavorite: false,
              visitCount: 0,
              createdAt: now,
              updatedAt: now,
            },
          ],
          documents: [
            {
              id: 'd1',
              title: 'Scan',
              category: 'personal',
              layout: 'standard',
              pages: [{ id: 'p1', uri: tinyPng, rotation: 0, filter: 'original', addedAt: now }],
              isFavorite: false,
              createdAt: now,
              updatedAt: now,
            },
          ],
          snaps: [
            {
              id: 's1',
              title: 'Snap',
              collection: 'personal',
              imageUri: tinyPng,
              tags: [],
              isFavorite: false,
              createdAt: now,
              updatedAt: now,
            },
          ],
          pdfFiles: [
            {
              id: 'pdf1',
              title: 'Doc',
              fileName: 'doc.pdf',
              fileUri: tinyPdf,
              fileSizeBytes: 9,
              pageCount: 1,
              lastPage: 1,
              category: 'work',
              bookmarks: [],
              annotations: [],
              isFavorite: false,
              lastOpenedAt: now,
              createdAt: now,
              updatedAt: now,
            },
          ],
        },
        { placePhotos: true, scans: true, snaps: true, pdfs: true },
      );

      const restored = await restoreEmbeddedLocalMedia(built.json, {
        placePhotos: true,
        scans: true,
        snaps: true,
        pdfs: true,
      });
      expect(restored.restoredFilesCount).toBe(4);
      const filtered = filterBackupForAvailableFiles(restored.backup, (uri) => Boolean(uri));
      expect(filtered.places[0].photoUri).toMatch(/^data:image\/png;base64,/);
      expect(filtered.documents).toHaveLength(1);
      expect(filtered.snaps).toHaveLength(1);
      expect(filtered.pdfFiles).toHaveLength(1);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });

  it('drops stale Drive refs for replaced place/scan/snap/pdf media during partial backup and never resurrects removed place photos', async () => {
    const now = '2027-01-02T00:00:00.000Z';
    const prevPlaceRef: DriveAssetRef = {
      fileId: 'drive-place-old',
      name: 'media__place-photos__place_pl1__old.jpg',
      folder: 'place-photos',
      mimeType: 'image/jpeg',
      sourceUri: 'file:///documents/place-photos/old.jpg',
    };
    const prevScanRef: DriveAssetRef = {
      fileId: 'drive-scan-old',
      name: 'media__scanned-docs__scan_d1_p1__old.jpg',
      folder: 'scanned-docs',
      mimeType: 'image/jpeg',
      sourceUri: 'file:///documents/scanned-docs/old.jpg',
    };
    const prevSnapRef: DriveAssetRef = {
      fileId: 'drive-snap-old',
      name: 'media__snap-vault__snap_s1__old.jpg',
      folder: 'snap-vault',
      mimeType: 'image/jpeg',
      sourceUri: 'file:///documents/snap-vault/old.jpg',
    };
    const prevPdfRef: DriveAssetRef = {
      fileId: 'drive-pdf-old',
      name: 'media__pdf-library__pdf_p1__old.pdf',
      folder: 'pdf-library',
      mimeType: 'application/pdf',
      sourceUri: 'file:///documents/pdf-library/old.pdf',
    };

    const previousRefs: Record<string, DriveAssetRef> = {
      [placePhotoAssetKey('pl1')]: prevPlaceRef,
      [scanPageAssetKey('d1', 'p1')]: prevScanRef,
      [snapAssetKey('s1')]: prevSnapRef,
      [pdfAssetKey('p1')]: prevPdfRef,
    };

    // Place photo was replaced, scan page was retaken, snap was replaced, pdf was replaced —
    // and the user ran a metadata-only / partial backup (none of those categories selected).
    const merged = mergePreservedDriveFiles(
      previousRefs,
      {},
      { placePhotos: false, scans: false, snaps: false, pdfs: false },
      new Set<string>(),
      {
        places: [
          {
            id: 'pl1',
            name: 'Office',
            address: 'Road 1',
            category: 'work',
            latitude: 13.0,
            longitude: 80.2,
            photoUri: 'file:///documents/place-photos/new.jpg',
            isFavorite: false,
            visitCount: 0,
            createdAt: now,
            updatedAt: now,
          },
        ],
        documents: [
          {
            id: 'd1',
            title: 'Bill',
            category: 'bills',
            layout: 'standard',
            pages: [
              {
                id: 'p1',
                uri: 'file:///documents/scanned-docs/new.jpg',
                rotation: 0,
                filter: 'original',
                addedAt: now,
              },
            ],
            isFavorite: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
        snaps: [
          {
            id: 's1',
            title: 'Ticket',
            collection: 'personal',
            imageUri: 'file:///documents/snap-vault/new.jpg',
            tags: [],
            isFavorite: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
        pdfFiles: [
          {
            id: 'p1',
            title: 'Statement',
            fileName: 'statement.pdf',
            fileUri: 'file:///documents/pdf-library/new.pdf',
            fileSizeBytes: 512,
            pageCount: 1,
            lastPage: 1,
            category: 'work',
            bookmarks: [],
            annotations: [],
            isFavorite: false,
            lastOpenedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        ],
      },
    );

    expect(merged[placePhotoAssetKey('pl1')]).toBeUndefined();
    expect(merged[scanPageAssetKey('d1', 'p1')]).toBeUndefined();
    expect(merged[snapAssetKey('s1')]).toBeUndefined();
    expect(merged[pdfAssetKey('p1')]).toBeUndefined();

    // Even if an older manifest still carries mismatched sourceUri refs or a removed place photo,
    // restoreSelectedDriveMedia must NEVER download or attach the wrong asset.
    const { downloadDriveBinaryFile } = require('../src/core/sync/googleDriveBackup');
    (downloadDriveBinaryFile as jest.Mock).mockClear();

    const backup: ParsedSuiteBackup = {
      places: [
        {
          id: 'pl1',
          name: 'Office',
          address: 'Road 1',
          category: 'work',
          latitude: 13.0,
          longitude: 80.2,
          // photoUri removed by user!
          isFavorite: false,
          visitCount: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      documents: [
        {
          id: 'd1',
          title: 'Bill',
          category: 'bills',
          layout: 'standard',
          pages: [
            {
              id: 'p1',
              uri: 'file:///documents/scanned-docs/new.jpg',
              rotation: 0,
              filter: 'original',
              addedAt: now,
            },
          ],
          isFavorite: false,
          createdAt: now,
          updatedAt: now,
        },
      ],
      snaps: [
        {
          id: 's1',
          title: 'Ticket',
          collection: 'personal',
          imageUri: 'file:///documents/snap-vault/new.jpg',
          tags: [],
          isFavorite: false,
          createdAt: now,
          updatedAt: now,
        },
      ],
      pdfFiles: [],
      driveFiles: previousRefs,
      embeddedFiles: {},
      skippedCount: 0,
    };

    const res = await restoreSelectedDriveMedia('token', backup, {
      placePhotos: true,
      scans: true,
      snaps: true,
      pdfs: true,
    });
    expect(downloadDriveBinaryFile).not.toHaveBeenCalled();
    expect(res.downloadedCount).toBe(0);
    expect(res.backup.places[0].photoUri).toBeUndefined();
  });

  it('guards PDF viewer initial scroll so reopening at a saved page does not jump to the next page', () => {
    const html = buildPdfViewerHtml();
    const scrollIntoViewIdx = html.indexOf('pageWraps[startPage - 1].scrollIntoView');
    const guardIdx = html.indexOf('programmaticScrollUntil = Date.now() + 700');
    expect(guardIdx).toBeGreaterThan(-1);
    expect(scrollIntoViewIdx).toBeGreaterThan(guardIdx);
    // Must not contain the old unconditional bottom jump
    expect(html).not.toContain('if (totalPages > 1 && scrollY + vh >= scrollH - 20) bestPage = totalPages');
  });

  it('preserves unchanged media across restore -> partial/failed backup -> second restore, while still dropping replaced media', async () => {
    const now = '2027-01-02T00:00:00.000Z';
    const { downloadDriveBinaryFile } = require('../src/core/sync/googleDriveBackup');
    const { readLocalFileAsBase64, writeRestoredMediaFile } = require('../src/core/backup/mediaFileIo');

    const imgPlace = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const imgScan = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const imgSnap = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
    const pdfBytes = 'JVBERi0xLjQKJcOkw7zDtsOfCjEgMCBvYmoKPDw+PgplbmRvYmoK';
    const replacedSnap = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg==';

    const sizeOf = (b64: string) => Math.floor((b64.length * 3) / 4);
    const virtualDisk = new Map<string, string>([
      ['file:///deviceB/place-photos/restored_pl1.jpg', imgPlace],
      ['file:///deviceB/scanned-docs/restored_d1_p1.jpg', imgScan],
      ['file:///deviceB/snap-vault/restored_s1.jpg', imgSnap],
      ['file:///deviceB/pdf-library/restored_pdf1.pdf', pdfBytes],
      ['file:///deviceB/snap-vault/replaced_s1.jpg', replacedSnap],
    ]);

    const origReadImpl = (readLocalFileAsBase64 as jest.Mock).getMockImplementation();
    const origWriteImpl = (writeRestoredMediaFile as jest.Mock).getMockImplementation();
    let restoreCounter = 0;

    (readLocalFileAsBase64 as jest.Mock).mockImplementation(async (uri: string) => {
      const b64 = virtualDisk.get(uri);
      if (!b64) return { ok: false, reason: 'missing' };
      return { ok: true, base64: b64, sizeBytes: sizeOf(b64) };
    });
    (downloadDriveBinaryFile as jest.Mock).mockImplementation(async (_token: string, fileId: string) => {
      if (fileId === 'drv-place') return imgPlace;
      if (fileId === 'drv-scan') return imgScan;
      if (fileId === 'drv-snap') return imgSnap;
      if (fileId === 'drv-pdf') return pdfBytes;
      return null;
    });
    (writeRestoredMediaFile as jest.Mock).mockImplementation(async (folder: string, name: string, base64: string) => {
      restoreCounter++;
      const uri = `file:///deviceC/${folder}/restored_${restoreCounter}_${name}`;
      virtualDisk.set(uri, base64);
      return uri;
    });

    try {
      // Manifest originally created on Device A (different local filenames)
      const deviceADriveFiles: Record<string, DriveAssetRef> = {
        [placePhotoAssetKey('pl1')]: {
          fileId: 'drv-place',
          name: 'media__place-photos__place_pl1.jpg',
          folder: 'place-photos',
          mimeType: 'image/jpeg',
          contentHash: contentFingerprint(imgPlace, sizeOf(imgPlace)),
          sourceUri: 'file:///deviceA/place-photos/orig_pl1.jpg',
        },
        [scanPageAssetKey('d1', 'p1')]: {
          fileId: 'drv-scan',
          name: 'media__scanned-docs__scan_d1_p1.jpg',
          folder: 'scanned-docs',
          mimeType: 'image/jpeg',
          contentHash: contentFingerprint(imgScan, sizeOf(imgScan)),
          sourceUri: 'file:///deviceA/scanned-docs/orig_p1.jpg',
        },
        [snapAssetKey('s1')]: {
          fileId: 'drv-snap',
          name: 'media__snap-vault__snap_s1.jpg',
          folder: 'snap-vault',
          mimeType: 'image/jpeg',
          contentHash: contentFingerprint(imgSnap, sizeOf(imgSnap)),
          sourceUri: 'file:///deviceA/snap-vault/orig_s1.jpg',
        },
        [pdfAssetKey('pdf1')]: {
          fileId: 'drv-pdf',
          name: 'media__pdf-library__pdf_pdf1.pdf',
          folder: 'pdf-library',
          mimeType: 'application/pdf',
          contentHash: contentFingerprint(pdfBytes, sizeOf(pdfBytes)),
          sourceUri: 'file:///deviceA/pdf-library/orig_pdf1.pdf',
        },
      };

      // Device B has the restored files (new local filenames, IDENTICAL bytes)
      const deviceBState = {
        places: [
          {
            id: 'pl1',
            name: 'Home',
            address: 'Road 1',
            category: 'personal' as const,
            latitude: 13.0,
            longitude: 80.2,
            photoUri: 'file:///deviceB/place-photos/restored_pl1.jpg',
            isFavorite: false,
            visitCount: 0,
            createdAt: now,
            updatedAt: now,
          },
        ],
        documents: [
          {
            id: 'd1',
            title: 'Receipt',
            category: 'bills' as const,
            layout: 'standard' as const,
            pages: [
              {
                id: 'p1',
                uri: 'file:///deviceB/scanned-docs/restored_d1_p1.jpg',
                rotation: 0 as const,
                filter: 'original' as const,
                addedAt: now,
              },
            ],
            isFavorite: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
        snaps: [
          {
            id: 's1',
            title: 'Ticket',
            collection: 'personal' as const,
            imageUri: 'file:///deviceB/snap-vault/restored_s1.jpg',
            tags: [],
            isFavorite: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
        pdfFiles: [
          {
            id: 'pdf1',
            title: 'Manual',
            fileName: 'manual.pdf',
            fileUri: 'file:///deviceB/pdf-library/restored_pdf1.pdf',
            fileSizeBytes: sizeOf(pdfBytes),
            pageCount: 1,
            lastPage: 1,
            category: 'work' as const,
            bookmarks: [],
            annotations: [],
            isFavorite: false,
            lastOpenedAt: now,
            createdAt: now,
            updatedAt: now,
          },
        ],
      };

      // Case 1: Device B runs a partial backup with all media categories DESELECTED
      const preservedDeselected = await resolvePreservedDriveFiles(
        deviceADriveFiles,
        {},
        { placePhotos: false, scans: false, snaps: false, pdfs: false },
        new Set(),
        deviceBState,
      );
      expect(Object.keys(preservedDeselected)).toHaveLength(4);
      expect(preservedDeselected[snapAssetKey('s1')].sourceUri).toBe(
        'file:///deviceB/snap-vault/restored_s1.jpg',
      );

      // Restore on empty Device C from Device B's manifest must download ALL 4 files
      const secondRestore = await restoreSelectedDriveMedia(
        'token',
        {
          ...deviceBState,
          driveFiles: preservedDeselected,
          embeddedFiles: {},
          skippedCount: 0,
        },
        { placePhotos: true, scans: true, snaps: true, pdfs: true },
      );
      expect(secondRestore.downloadedCount).toBe(4);
      expect(secondRestore.failedCount).toBe(0);

      // Case 2: Device B runs a full backup where all 4 unchanged uploads FAIL
      const preservedAfterFailure = await resolvePreservedDriveFiles(
        deviceADriveFiles,
        {},
        { placePhotos: true, scans: true, snaps: true, pdfs: true },
        new Set(Object.keys(deviceADriveFiles)),
        deviceBState,
      );
      expect(Object.keys(preservedAfterFailure)).toHaveLength(4);

      // Case 3 (Control): Snap image WAS replaced on Device B -> must NOT preserve old Drive ref
      const deviceBReplaced = {
        ...deviceBState,
        snaps: [
          {
            ...deviceBState.snaps[0],
            imageUri: 'file:///deviceB/snap-vault/replaced_s1.jpg',
          },
        ],
      };
      const afterReplace = await resolvePreservedDriveFiles(
        deviceADriveFiles,
        {},
        { placePhotos: false, scans: false, snaps: false, pdfs: false },
        new Set(),
        deviceBReplaced,
      );
      expect(afterReplace[snapAssetKey('s1')]).toBeUndefined();
      // Other 3 unchanged categories are still preserved
      expect(Object.keys(afterReplace)).toHaveLength(3);

      // Case 4: Transient local read error on a deselected restored file aborts instead of dropping the Drive ref
      const deviceBUnreadable = {
        ...deviceBState,
        snaps: [
          {
            ...deviceBState.snaps[0],
            imageUri: 'file:///deviceB/snap-vault/temporarily_unreadable_s1.jpg',
          },
        ],
      };
      await expect(
        resolvePreservedDriveFiles(
          deviceADriveFiles,
          {},
          { placePhotos: false, scans: false, snaps: false, pdfs: false },
          new Set(),
          deviceBUnreadable,
        ),
      ).rejects.toThrow(/Could not verify 1 local file/);
    } finally {
      if (origReadImpl) (readLocalFileAsBase64 as jest.Mock).mockImplementation(origReadImpl);
      if (origWriteImpl) (writeRestoredMediaFile as jest.Mock).mockImplementation(origWriteImpl);
    }
  });

  it('computes identical decoded byte size on web for padded Base64 data URIs', async () => {
    const { readLocalFileAsBase64: readWeb } = require('../src/core/backup/mediaFileIo.web');
    // 4 raw bytes ("TEST") -> Base64 "VEVTVA==" (8 chars with "==" padding)
    const res = await readWeb('data:application/octet-stream;base64,VEVTVA==');
    expect(res).toEqual({ ok: true, base64: 'VEVTVA==', sizeBytes: 4 });
    // 5 raw bytes ("TESTS") -> Base64 "VEVTVFM=" (8 chars with "=" padding)
    const res2 = await readWeb('data:application/octet-stream;base64,VEVTVFM=');
    expect(res2).toEqual({ ok: true, base64: 'VEVTVFM=', sizeBytes: 5 });
  });
});
