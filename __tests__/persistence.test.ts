import { configureStore } from '@reduxjs/toolkit';

import { captureError } from '../src/core/monitoring/sentry';
import { documentsDriver } from '../src/core/storage/documentsDriver.web';
import { clearManagedFolder, deleteManagedFile } from '../src/core/storage/fileCleanup';
import { pdfFilesDriver } from '../src/core/storage/pdfFilesDriver.web';
import { placesDriver } from '../src/core/storage/placesDriver.web';
import { snapsDriver } from '../src/core/storage/snapsDriver.web';
import { persistenceMiddleware } from '../src/core/store/persistenceMiddleware';
import settings from '../src/core/store/settingsSlice';
import pdfFiles, {
  addPdfFile, clearAllPdfFiles, deletePdfFile, importPdfFiles, updatePdfMeta,
} from '../src/features/pdfreader/store/pdfFilesSlice';
import places, {
  addPlace, clearAllPlaces, deletePlace, importPlaces, updatePlace,
} from '../src/features/places/store/placesSlice';
import documents, {
  addDocument, clearAllDocuments, deleteDocument, importDocuments, updateDocument,
} from '../src/features/scanner/store/documentsSlice';
import snaps, {
  addSnap, clearAllSnaps, deleteSnap, importSnaps, updateSnap,
} from '../src/features/snaps/store/snapsSlice';

jest.mock('../src/core/storage/placesDriver', () => require('../src/core/storage/placesDriver.web'));
jest.mock('../src/core/storage/documentsDriver', () => require('../src/core/storage/documentsDriver.web'));
jest.mock('../src/core/storage/snapsDriver', () => require('../src/core/storage/snapsDriver.web'));
jest.mock('../src/core/storage/pdfFilesDriver', () => require('../src/core/storage/pdfFilesDriver.web'));
jest.mock('../src/core/storage/fileCleanup', () => ({
  clearManagedFolder: jest.fn(),
  deleteManagedFile: jest.fn(),
}));
jest.mock('../src/core/monitoring/sentry', () => ({ captureError: jest.fn() }));

const createStore = () => configureStore({
  reducer: { places, documents, snaps, pdfFiles, settings },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().prepend(persistenceMiddleware.middleware),
});

const place = {
  id: 'place', name: 'Library', address: 'Main Street', category: 'other' as const, latitude: 13, longitude: 80,
  photoUri: 'file:///place-photos/library.jpg',
};
const page = {
  id: 'page', uri: 'file:///scanned-docs/page.jpg', rotation: 0 as const,
  filter: 'original' as const, addedAt: '2026-12-01T00:00:00.000Z',
};
const doc = { id: 'document', title: 'Receipt', category: 'receipts' as const, pages: [page] };
const snap = {
  id: 'snap', title: 'Ticket', collection: 'tickets' as const, tags: [],
  imageUri: 'file:///snap-vault/ticket.jpg',
};
const pdf = {
  id: 'pdf', title: 'Guide', category: 'other' as const, fileName: 'guide.pdf',
  fileSizeBytes: 128, fileUri: 'file:///pdf-library/guide.pdf',
};

beforeEach(async () => {
  jest.clearAllMocks();
  await Promise.all([placesDriver.clear(), documentsDriver.clear(), snapsDriver.clear(), pdfFilesDriver.clear()]);
});

it('persists place edits, merges imports, and records deletions for sync', async () => {
  const store = createStore();
  store.dispatch(addPlace(place));
  const original = (await placesDriver.loadAll())[0];
  store.dispatch(updatePlace({ ...place, photoUri: 'file:///place-photos/replacement.jpg' }));
  expect(deleteManagedFile).toHaveBeenCalledWith(place.photoUri);
  expect(await placesDriver.loadAll()).toMatchObject([{ photoUri: 'file:///place-photos/replacement.jpg' }]);
  store.dispatch(importPlaces([{ ...original, id: 'other', name: 'Museum' }]));
  expect((await placesDriver.loadAll()).map((item) => item.id).sort()).toEqual(['other', 'place']);
  store.dispatch(deletePlace('other'));
  expect(deleteManagedFile).toHaveBeenCalledWith(original.photoUri);
  expect(await placesDriver.loadAll()).toHaveLength(1);
  store.dispatch(clearAllPlaces());
  expect(clearManagedFolder).toHaveBeenCalledWith('place-photos');
  expect(await placesDriver.loadAll()).toEqual([]);
  expect(store.getState().settings.cloudSync.pendingDeletedPlaceIds).toEqual(['other', 'place']);
});

it('removes scanned page files when replaced or when their document is deleted', async () => {
  const store = createStore();
  store.dispatch(addDocument(doc));
  const original = (await documentsDriver.loadAll())[0];
  const replacement = { ...page, uri: 'file:///scanned-docs/updated.jpg' };
  store.dispatch(updateDocument({ ...doc, pages: [replacement] }));
  expect(deleteManagedFile).toHaveBeenCalledWith(page.uri);
  expect(await documentsDriver.loadAll()).toMatchObject([{ pages: [replacement] }]);
  store.dispatch(importDocuments([{ ...original, id: 'other', title: 'Invoice' }]));
  expect(await documentsDriver.loadAll()).toHaveLength(2);
  store.dispatch(deleteDocument('document'));
  expect(deleteManagedFile).toHaveBeenCalledWith(replacement.uri);
  expect(await documentsDriver.loadAll()).toMatchObject([{ id: 'other' }]);
  store.dispatch(clearAllDocuments());
  expect(clearManagedFolder).toHaveBeenCalledWith('scanned-docs');
  expect(await documentsDriver.loadAll()).toEqual([]);
});

it('writes snap edits and cleans up files when snaps are replaced, deleted, or cleared', async () => {
  const store = createStore();
  store.dispatch(addSnap(snap));
  const original = (await snapsDriver.loadAll())[0];
  const imageUri = 'file:///snap-vault/replacement.jpg';
  store.dispatch(updateSnap({ ...snap, imageUri }));
  expect(deleteManagedFile).toHaveBeenCalledWith(snap.imageUri);
  expect(await snapsDriver.loadAll()).toMatchObject([{ imageUri }]);
  store.dispatch(importSnaps([{ ...original, id: 'other', imageUri: 'file:///snap-vault/other.jpg' }]));
  expect(await snapsDriver.loadAll()).toHaveLength(2);
  store.dispatch(deleteSnap('snap'));
  expect(deleteManagedFile).toHaveBeenCalledWith(imageUri);
  expect(await snapsDriver.loadAll()).toMatchObject([{ id: 'other' }]);
  store.dispatch(clearAllSnaps());
  expect(clearManagedFolder).toHaveBeenCalledWith('snap-vault');
  expect(await snapsDriver.loadAll()).toEqual([]);
});

it('saves PDF reading progress and cleans up deleted documents', async () => {
  const store = createStore();
  store.dispatch(addPdfFile(pdf));
  const original = (await pdfFilesDriver.loadAll())[0];
  store.dispatch(updatePdfMeta({ id: 'pdf', pageCount: 10, lastPage: 4 }));
  expect(await pdfFilesDriver.loadAll()).toMatchObject([{ pageCount: 10, lastPage: 4 }]);
  store.dispatch(importPdfFiles([{
    ...original, id: 'other', fileName: 'other.pdf', fileUri: 'file:///pdf-library/other.pdf',
  }]));
  expect(await pdfFilesDriver.loadAll()).toHaveLength(2);
  store.dispatch(deletePdfFile('pdf'));
  expect(deleteManagedFile).toHaveBeenCalledWith(pdf.fileUri);
  expect(await pdfFilesDriver.loadAll()).toMatchObject([{ id: 'other' }]);
  store.dispatch(clearAllPdfFiles());
  expect(clearManagedFolder).toHaveBeenCalledWith('pdf-library');
  expect(await pdfFilesDriver.loadAll()).toEqual([]);
});

it('reports persistence failures while preserving the in-memory record', async () => {
  const store = createStore();
  const error = new Error('Write failed');
  const write = jest.spyOn(placesDriver, 'upsert').mockRejectedValueOnce(error);
  try {
    store.dispatch(addPlace(place));
    await Promise.resolve();
    expect(captureError).toHaveBeenCalledWith(error, 'sqlite.places.upsert');
    expect(store.getState().places.items).toMatchObject([{ id: 'place' }]);
    expect(await placesDriver.loadAll()).toEqual([]);
  } finally {
    write.mockRestore();
  }
});
