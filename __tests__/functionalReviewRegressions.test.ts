import { Platform } from 'react-native';

import {
  mergePreservedDriveFiles,
  pdfAssetKey,
  restoreSelectedDriveMedia,
} from '../src/core/backup/driveMediaSync';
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
});
