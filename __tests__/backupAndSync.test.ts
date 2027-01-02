import {
  filterBackupForAvailableFiles,
  parseSuiteBackup,
  serializeSuiteBackup,
} from '../src/core/backup/suiteBackup';
import settingsReducer, { setAppLock } from '../src/core/store/settingsSlice';
import type { SavedPdf } from '../src/features/pdfreader/types';
import type { SavedPlace } from '../src/features/places/types';
import { parsePlacesBackup, serializePlacesBackup } from '../src/features/places/utils/backup';
import type { ScannedDocument } from '../src/features/scanner/types';
import type { SavedSnap } from '../src/features/snaps/types';

const basePlace: SavedPlace = {
  id: 'p1',
  name: 'Office Gate',
  category: 'work',
  address: 'OMR, Chennai',
  latitude: 12.92,
  longitude: 80.23,
  isFavorite: true,
  visitCount: 4,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
};

const baseDoc: ScannedDocument = {
  id: 'd1',
  title: 'PAN Card',
  category: 'ids',
  layout: 'idCard',
  ocrText: 'ABCDE1234F',
  pages: [
    {
      id: 'pg1',
      uri: 'file:///scanned-docs/p1.jpg',
      rotation: 0,
      filter: 'original',
      addedAt: '2026-12-10T10:00:00.000Z',
    },
  ],
  isFavorite: true,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
};

const baseSnap: SavedSnap = {
  id: 's1',
  title: 'UPI Rent Receipt',
  collection: 'payments',
  imageUri: 'file:///snap-vault/s1.jpg',
  tags: ['rent', 'upi'],
  ocrText: 'UTR 112233',
  isFavorite: false,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
};

const basePdf: SavedPdf = {
  id: 'pdf1',
  title: 'Guide',
  fileName: 'guide.pdf',
  fileUri: 'file:///pdf-library/guide.pdf',
  fileSizeBytes: 400,
  pageCount: 8,
  lastPage: 1,
  category: 'work',
  bookmarks: [],
  annotations: [],
  isFavorite: false,
  lastOpenedAt: '2026-12-11T10:00:00.000Z',
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
};

describe('JSON backup export & restore (full suite)', () => {
  it('round-trips v2 places-only backups and skips corrupted entries', () => {
    const json = serializePlacesBackup([basePlace]);
    const parsed = parsePlacesBackup(json);
    expect(parsed.places).toHaveLength(1);
    expect(parsed.skippedCount).toBe(0);

    // v3 suite parser also accepts v2 places-only backups
    const suiteFromV2 = parseSuiteBackup(json);
    expect(suiteFromV2.places).toHaveLength(1);
    expect(suiteFromV2.documents).toHaveLength(0);
    expect(suiteFromV2.snaps).toHaveLength(0);
  });

  it('round-trips full v3 suite backups across places, documents, and snaps', () => {
    const json = serializeSuiteBackup({
      places: [basePlace],
      documents: [baseDoc],
      snaps: [baseSnap],
    });
    const parsed = parseSuiteBackup(json);
    expect(parsed.places).toHaveLength(1);
    expect(parsed.documents).toHaveLength(1);
    expect(parsed.documents[0].layout).toBe('idCard');
    expect(parsed.snaps).toHaveLength(1);
    expect(parsed.snaps[0].tags).toEqual(['rent', 'upi']);
    expect(parsed.skippedCount).toBe(0);
  });

  it('throws readable errors on invalid JSON', () => {
    expect(() => parseSuiteBackup('{broken')).toThrow('Invalid JSON');
    expect(() => parseSuiteBackup('{"foo":1}')).toThrow('at least one of');
  });
});

describe('Metadata backup restore filtering', () => {
  const parsed = () =>
    parseSuiteBackup(
      serializeSuiteBackup({
        places: [{ ...basePlace, photoUri: 'file:///place-photos/p1.jpg' }],
        documents: [baseDoc],
        snaps: [baseSnap],
        pdfFiles: [basePdf],
      }),
    );

  it('keeps every item when local files are still present', () => {
    const result = filterBackupForAvailableFiles(parsed(), () => true);
    expect(result.places).toHaveLength(1);
    expect(result.places[0].photoUri).toBe('file:///place-photos/p1.jpg');
    expect(result.documents).toHaveLength(1);
    expect(result.snaps).toHaveLength(1);
    expect(result.pdfFiles).toHaveLength(1);
    expect(result.skippedCount).toBe(0);
  });

  it('skips items whose required files are missing but keeps place metadata without a broken photo', () => {
    const result = filterBackupForAvailableFiles(parsed(), () => false);
    expect(result.places).toHaveLength(1);
    expect(result.places[0].photoUri).toBeUndefined();
    expect(result.documents).toEqual([]);
    expect(result.snaps).toEqual([]);
    expect(result.pdfFiles).toEqual([]);
    expect(result.skippedCount).toBe(3);
  });
});

describe('Settings security reducers', () => {
  it('toggles biometric/PIN app lock', () => {
    const state = settingsReducer(undefined, setAppLock({ lockEnabled: true, fallbackPin: '2580' }));
    expect(state.security).toEqual({ lockEnabled: true, fallbackPin: '2580' });
  });
});

describe('Backup settings & stamp availability', () => {

  it('skips incomplete scans with missing stamp images while clearing unavailable saved ink stamp and keeping presets', () => {
    const stampDoc: ScannedDocument = {
      ...baseDoc,
      pages: [
        {
          ...baseDoc.pages[0],
          annotations: [
            { id: 'r1', type: 'redact', x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
            {
              id: 'st1',
              type: 'stamp',
              x: 0.2,
              y: 0.2,
              width: 0.2,
              height: 0.1,
              imageUri: 'file:///signatures/missing_stamp.png',
            },
          ],
        },
      ],
    };
    const parsed = parseSuiteBackup(
      serializeSuiteBackup({
        places: [],
        documents: [stampDoc],
        snaps: [],
        pdfFiles: [],
        settings: {
          savedInkStampUri: 'file:///signatures/missing_saved_stamp.png',
          savedEditPresets: [{ id: 'p1', name: 'Contract', filter: 'bw' }],
        },
      }),
    );
    const result = filterBackupForAvailableFiles(
      parsed,
      (uri) => uri === 'file:///scanned-docs/p1.jpg',
    );
    // Partial scan with missing stamp is skipped so it cannot overwrite a complete local copy.
    expect(result.documents).toHaveLength(0);
    expect(result.skippedCount).toBe(1);
    expect(result.settings?.savedInkStampUri).toBeNull();
    expect(result.settings?.savedEditPresets).toEqual([
      { id: 'p1', name: 'Contract', filter: 'bw' },
    ]);
  });

});
