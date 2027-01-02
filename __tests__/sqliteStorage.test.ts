import type { SQLInputValue } from 'node:sqlite';

import { documentsDriver } from '../src/core/storage/documentsDriver.native';
import { pdfFilesDriver } from '../src/core/storage/pdfFilesDriver.native';
import { placesDriver } from '../src/core/storage/placesDriver.native';
import { snapsDriver } from '../src/core/storage/snapsDriver.native';
import type { DocumentsStorageDriver } from '../src/core/storage/types';
import type { SavedPdf } from '../src/features/pdfreader/types';
import type { SavedPlace } from '../src/features/places/types';
import type { ScannedDocument } from '../src/features/scanner/types';
import type { SavedSnap } from '../src/features/snaps/types';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const mockDatabase = new DatabaseSync(':memory:');

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => mockDatabase.exec(sql),
    getAllAsync: async (sql: string) => mockDatabase.prepare(sql).all(),
    getFirstAsync: async (sql: string) => mockDatabase.prepare(sql).get() ?? null,
    runAsync: async (sql: string, ...args: SQLInputValue[]) => mockDatabase.prepare(sql).run(...args),
    withTransactionAsync: async (work: () => Promise<void>) => {
      mockDatabase.exec('BEGIN');
      try {
        await work();
        mockDatabase.exec('COMMIT');
      } catch (error) {
        mockDatabase.exec('ROLLBACK');
        throw error;
      }
    },
  }),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async () => JSON.stringify({ places: JSON.stringify({
    items: [
      { id: 'legacy-place', name: 'Old library', latitude: 13, longitude: 80 },
      { id: 'bad-place', name: 'No coordinates' },
    ],
  }) }),
}));

const older = '2026-01-01T00:00:00.000Z';
const newer = '2026-01-02T00:00:00.000Z';
const dates = { createdAt: older, updatedAt: older, isFavorite: true };

interface StorageDriver<Item> {
  loadAll(): Promise<Item[]>;
  upsert(item: Item): Promise<void>;
  upsertMany(items: Item[]): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

async function verifyCrud<T extends { id: string; createdAt: string; updatedAt: string }>(
  driver: StorageDriver<T>, original: T, changed: T, second: T,
) {
  await driver.clear();
  await driver.upsert(original);
  expect(await driver.loadAll()).toEqual([original]);
  await driver.upsertMany([changed, second]);
  expect(await driver.loadAll()).toEqual([second, changed]);
  await driver.remove(second.id);
  expect(await driver.loadAll()).toEqual([changed]);
  await driver.clear();
  expect(await driver.loadAll()).toEqual([]);
}

// Simulate a pre-1.3 documents table before the shared database initializes.
mockDatabase.exec(`
  CREATE TABLE documents (
    id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL,
    notes TEXT, pages_json TEXT NOT NULL, is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
`);
mockDatabase.prepare('INSERT INTO documents VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  .run('legacy-doc', 'Old document', 'work', null, '{bad json', 0, older, older);

afterAll(() => mockDatabase.close());

it('migrates valid legacy places and round-trips photos and visit history', async () => {
  expect(await placesDriver.loadAll()).toMatchObject([{
    id: 'legacy-place', name: 'Old library', category: 'other', visitCount: 0,
  }]);
  expect(mockDatabase.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 2 });
  const original: SavedPlace = {
    ...dates, id: 'place', name: 'Library', address: 'Main Road', category: 'other',
    latitude: 13, longitude: 80, visitCount: 3, lastVisitedAt: older,
    notes: 'Blue door', photoUri: 'file:///place-photos/door.jpg', accuracyMeters: 12,
  };
  await verifyCrud(placesDriver, original, { ...original, visitCount: 4 }, {
    ...original, id: 'place-2', createdAt: newer, updatedAt: newer,
  });
});

it('upgrades older document tables and round-trips pages and OCR text', async () => {
  expect(await documentsDriver.loadAll()).toMatchObject([{
    id: 'legacy-doc', layout: 'standard', ocrText: undefined, pages: [],
  }]);
  const original: ScannedDocument = {
    ...dates, id: 'doc', title: 'Passport', layout: 'idCard', category: 'ids',
    notes: 'Personal', ocrText: 'Name', ocrStale: true, pages: [{
      id: 'page', uri: 'file:///scanned-docs/page.jpg', rotation: 90, filter: 'bw', addedAt: older,
    }],
  };
  await verifyCrud(documentsDriver, original, { ...original, ocrText: 'Updated', ocrStale: false }, {
    ...original, id: 'doc-2', ocrStale: true, createdAt: newer, updatedAt: newer,
  });
});

it('rolls back a partial document import when SQLite rejects a row', async () => {
  const original: ScannedDocument = {
    ...dates, id: 'doc', title: 'Original', category: 'work', layout: 'standard', pages: [],
  };
  const invalid = { ...original, id: 'invalid', title: null };
  await documentsDriver.upsert(original);
  await expect(documentsDriver.upsertMany([
    { ...original, title: 'Changed' },
    invalid as unknown as Parameters<DocumentsStorageDriver['upsert']>[0],
  ])).rejects.toThrow(/NOT NULL constraint failed/);
  expect(await documentsDriver.loadAll()).toEqual([original]);
  await documentsDriver.clear();
});

it('round-trips snap tags, captions, OCR text, and favorite state', async () => {
  const original: SavedSnap = {
    ...dates, id: 'snap', title: 'Train ticket', imageUri: 'file:///snap-vault/ticket.jpg',
    collection: 'tickets', tags: ['trip', 'train'], caption: 'December', ocrText: 'Seat 14',
  };
  await verifyCrud(snapsDriver, original, { ...original, tags: ['travel'] }, {
    ...original, id: 'snap-2', createdAt: newer, updatedAt: newer,
  });
});

it('round-trips PDF bookmarks, notes, and last-opened order', async () => {
  const original: SavedPdf = {
    ...dates, id: 'pdf', title: 'Guide', category: 'work',
    fileName: 'guide.pdf', fileUri: 'file:///pdf-library/guide.pdf', fileSizeBytes: 400,
    pageCount: 8, lastPage: 5, lastOpenedAt: older, extractedPreview: 'Introduction',
    bookmarks: [{ id: 'bookmark', page: 5, label: 'Chapter 2', createdAt: older }],
    annotations: [{ id: 'note', page: 5, kind: 'note', text: 'Read later', color: '#123456', createdAt: older }],
  };
  await verifyCrud(pdfFilesDriver, original, { ...original, lastPage: 6 }, {
    ...original, id: 'pdf-2', sourceScanUpdatedAt: older, updatedAt: newer, lastOpenedAt: newer,
  });
});
