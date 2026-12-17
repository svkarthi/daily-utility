import pdfFiles, { addPdfFile } from '../src/features/pdfreader/store/pdfFilesSlice';
import places, { addPlace } from '../src/features/places/store/placesSlice';
import documents, { addDocument } from '../src/features/scanner/store/documentsSlice';
import snaps, { addSnap } from '../src/features/snaps/store/snapsSlice';

const mockStorage = new Map<string, string>();
const mockWrite = jest.fn((key: string, value: string) => mockStorage.set(key, value));

const place = places(undefined, addPlace({
  id: 'one', name: 'Library', address: 'Main Road', category: 'other', latitude: 13, longitude: 80,
})).items[0];
const pdf = pdfFiles(undefined, addPdfFile({
  id: 'one', title: 'Guide', fileName: 'guide.pdf', fileUri: 'data:application/pdf;base64,AA==',
  category: 'work', fileSizeBytes: 1,
})).items[0];
const scan = documents(undefined, addDocument({
  id: 'one', title: 'Receipt', category: 'receipts', pages: [],
})).items[0];
const snap = snaps(undefined, addSnap({
  id: 'one', title: 'Ticket', collection: 'tickets', tags: [], imageUri: 'data:image/png;base64,AA==',
})).items[0];

const cases = [
  ['Saved Places', 'daily_utility_places_v2', place,
    () => require('../src/core/storage/placesDriver.web').placesDriver],
  ['PDF Reader', 'daily_utility_pdf_files_v1', pdf,
    () => require('../src/core/storage/pdfFilesDriver.web').pdfFilesDriver],
  ['Doc Scanner', 'daily_utility_documents_v1', scan,
    () => require('../src/core/storage/documentsDriver.web').documentsDriver],
  ['Snap Vault', 'daily_utility_snaps_v1', snap,
    () => require('../src/core/storage/snapsDriver.web').snapsDriver],
] as const;

const originalStorage = Object.getOwnPropertyDescriptor(window, 'localStorage');

beforeEach(() => {
  mockStorage.clear();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => mockStorage.get(key) ?? null, setItem: mockWrite },
  });
});

afterEach(() => {
  if (originalStorage) Object.defineProperty(window, 'localStorage', originalStorage);
  else Reflect.deleteProperty(window, 'localStorage');
});

it.each(cases)('%s survives a new browser session and can recover from invalid storage', async (_name, key, record, getDriver) => {
  const store = getDriver();
  expect(store.engine).toBe('localStorage');
  expect(await store.loadAll()).toEqual([]);
  await store.upsert(record);
  expect(JSON.parse(mockStorage.get(key)!)).toEqual([record]);

  await jest.isolateModulesAsync(async () => {
    expect(await getDriver().loadAll()).toEqual([record]);
  });

  mockWrite.mockImplementationOnce(() => { throw new Error('Quota exceeded'); });
  await expect(store.upsert({ ...record, id: 'over-quota' })).resolves.toBeUndefined();
  expect(await store.loadAll()).toEqual([record]);

  mockStorage.set(key, '{"wrong":"shape"}');
  expect(await store.loadAll()).toEqual([]);
  mockStorage.set(key, '{broken JSON');
  expect(await store.loadAll()).toEqual([]);
  await store.upsert(record);
  expect(await store.loadAll()).toEqual([record]);
});
