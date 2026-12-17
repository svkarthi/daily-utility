import { captureError } from '../src/core/monitoring/sentry';
import { documentsDriver } from '../src/core/storage/documentsDriver';
import { pdfFilesDriver } from '../src/core/storage/pdfFilesDriver';
import { placesDriver } from '../src/core/storage/placesDriver';
import { snapsDriver } from '../src/core/storage/snapsDriver';
import { setThemeMode } from '../src/core/store/settingsSlice';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../src/core/monitoring/sentry', () => ({ captureError: jest.fn() }));
jest.mock('../src/core/storage/documentsDriver', () => ({
  documentsDriver: { engine: 'sqlite', loadAll: jest.fn() },
}));
jest.mock('../src/core/storage/pdfFilesDriver', () => ({
  pdfFilesDriver: { engine: 'sqlite', loadAll: jest.fn() },
}));
jest.mock('../src/core/storage/placesDriver', () => ({
  placesDriver: { engine: 'sqlite', loadAll: jest.fn() },
}));
jest.mock('../src/core/storage/snapsDriver', () => ({
  snapsDriver: { engine: 'sqlite', loadAll: jest.fn() },
}));

const read = (date: string) => ({ createdAt: date, updatedAt: date, isFavorite: false });

let appStore: typeof import('../src/core/store');

beforeAll(() => {
  jest.useFakeTimers();
  appStore = require('../src/core/store');
});

afterAll(async () => {
  const { persistor } = appStore;
  await persistor.flush();
  persistor.pause();
  jest.clearAllTimers();
  jest.useRealTimers();
});

it('hydrates every library from its driver without overwriting settings', async () => {
  const { store, bootstrapLocalDatabases } = appStore;
  const dates = read('2026-12-01T00:00:00.000Z');
  const place = {
    ...dates, id: 'place', name: 'Library', address: 'Main St', category: 'other' as const,
    latitude: 13, longitude: 80, visitCount: 0,
  };
  const doc = { ...dates, id: 'scan', title: 'Scan', category: 'work' as const, layout: 'standard' as const, pages: [] };
  const snap = { ...dates, id: 'snap', title: 'Snap', collection: 'tickets' as const, tags: [], imageUri: 'file:///snap.jpg' };
  const pdf = {
    ...dates, id: 'pdf', title: 'PDF', category: 'work' as const, fileName: 'pdf.pdf', fileUri: 'file:///pdf.pdf',
    fileSizeBytes: 203, lastOpenedAt: dates.updatedAt, pageCount: 2, lastPage: 1, bookmarks: [], annotations: [],
  };
  jest.mocked(placesDriver.loadAll).mockResolvedValueOnce([place]);
  jest.mocked(documentsDriver.loadAll).mockResolvedValueOnce([doc]);
  jest.mocked(snapsDriver.loadAll).mockResolvedValueOnce([snap]);
  jest.mocked(pdfFilesDriver.loadAll).mockResolvedValueOnce([pdf]);
  await bootstrapLocalDatabases();
  store.dispatch(setThemeMode('dark'));
  expect(store.getState()).toMatchObject({
    settings: { themeMode: 'dark' },
    places: { items: [place], storageEngine: 'sqlite' },
    documents: { items: [doc], storageEngine: 'sqlite' },
    snaps: { items: [snap], storageEngine: 'sqlite' },
    pdfFiles: { items: [pdf], storageEngine: 'sqlite' },
  });
});

it('recovers from unavailable libraries and logs the error for each failed hydration', async () => {
  const { store, bootstrapLocalDatabases } = appStore;
  const error = new Error('Database unavailable');
  for (const driver of [placesDriver, documentsDriver, snapsDriver, pdfFilesDriver]) {
    jest.mocked(driver.loadAll).mockRejectedValueOnce(error);
  }
  await bootstrapLocalDatabases();
  expect(store.getState()).toMatchObject({
    places: { items: [] }, documents: { items: [] }, snaps: { items: [] }, pdfFiles: { items: [] },
  });
  expect(jest.mocked(captureError).mock.calls).toEqual([
    [error, 'storage.places.bootstrap'], [error, 'storage.documents.bootstrap'],
    [error, 'storage.snaps.bootstrap'], [error, 'storage.pdfFiles.bootstrap'],
  ]);
});
