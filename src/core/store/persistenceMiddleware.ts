import { createListenerMiddleware, isAnyOf } from '@reduxjs/toolkit';

import {
  addPdfAnnotation,
  addPdfBookmark,
  addPdfFile,
  clearAllPdfFiles,
  deletePdfFile,
  importPdfFiles,
  recordPdfOpened,
  removePdfAnnotation,
  removePdfBookmark,
  togglePdfFavorite,
  updatePdfMeta,
} from '../../features/pdfreader/store/pdfFilesSlice';
import {
  addPlace,
  clearAllPlaces,
  deletePlace,
  importPlaces,
  recordVisit,
  replaceAllPlaces,
  toggleFavorite,
  updatePlace,
} from '../../features/places/store/placesSlice';
import {
  addDocument,
  clearAllDocuments,
  deleteDocument,
  duplicateDocument,
  renameDocument,
  importDocuments,
  setDocumentOcrText,
  toggleDocumentFavorite,
  updateDocument,
} from '../../features/scanner/store/documentsSlice';
import {
  addManySnaps,
  addSnap,
  clearAllSnaps,
  deleteSnap,
  importSnaps,
  setSnapOcrText,
  toggleSnapFavorite,
  updateSnap,
} from '../../features/snaps/store/snapsSlice';
import { captureError } from '../monitoring/sentry';
import { documentsDriver } from '../storage/documentsDriver';
import { clearManagedFolder, deleteManagedFile } from '../storage/fileCleanup';
import { pdfFilesDriver } from '../storage/pdfFilesDriver';
import { placesDriver } from '../storage/placesDriver';
import { snapsDriver } from '../storage/snapsDriver';
import type { RootState } from './index';

export const persistenceMiddleware = createListenerMiddleware();

function extractTargetId(action: unknown): string | undefined {
  if (!action || typeof action !== 'object' || !('payload' in action)) return undefined;
  const payload = (action as { payload?: unknown }).payload;
  if (typeof payload === 'string') return payload;
  if (typeof payload === 'object' && payload !== null && 'id' in payload) {
    return (payload as { id?: string }).id;
  }
  return undefined;
}

function cleanupPlacePhotos(state: RootState, candidates: (string | undefined)[]) {
  const unused = new Set(candidates.filter((u): u is string => Boolean(u)));
  if (unused.size === 0) return;
  for (const place of state.places.items) {
    if (place.photoUri) unused.delete(place.photoUri);
  }
  for (const uri of unused) deleteManagedFile(uri);
}

// --- Saved Places write-through + disk file cleanup ---
persistenceMiddleware.startListening({
  matcher: isAnyOf(addPlace, updatePlace, toggleFavorite, recordVisit),
  effect: async (action, api) => {
    try {
      const prev = api.getOriginalState() as RootState;
      const state = api.getState() as RootState;
      const targetId = extractTargetId(action);
      const item = targetId
        ? state.places.items.find((p) => p.id === targetId)
        : state.places.items[0];

      if (item) {
        await placesDriver.upsert(item);
      }

      // Unlink replaced/removed landmark photo ONLY after DB upsert succeeds and no other place shares it
      if (targetId) {
        const oldPhoto = prev.places.items.find((p) => p.id === targetId)?.photoUri;
        if (oldPhoto && oldPhoto !== item?.photoUri) {
          cleanupPlacePhotos(api.getState() as RootState, [oldPhoto]);
        }
      }
    } catch (err) {
      captureError(err, 'sqlite.places.upsert');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: deletePlace,
  effect: async (action, api) => {
    try {
      const prev = api.getOriginalState() as RootState;
      const deleted = prev.places.items.find((p) => p.id === action.payload);
      await placesDriver.remove(action.payload);
      if (deleted?.photoUri) {
        cleanupPlacePhotos(api.getState() as RootState, [deleted.photoUri]);
      }
    } catch (err) {
      captureError(err, 'sqlite.places.remove');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: clearAllPlaces,
  effect: async () => {
    try {
      await placesDriver.clear();
      clearManagedFolder('place-photos');
    } catch (err) {
      captureError(err, 'sqlite.places.clear');
    }
  },
});

persistenceMiddleware.startListening({
  matcher: isAnyOf(importPlaces, replaceAllPlaces),
  effect: async (_action, api) => {
    try {
      const state = api.getState() as RootState;
      await placesDriver.upsertMany(state.places.items);
    } catch (err) {
      captureError(err, 'sqlite.places.upsertMany');
    }
  },
});

// --- Doc Scanner write-through + disk file cleanup ---
function cleanupScanPages(state: RootState, candidates: string[]) {
  if (!candidates.length) return;
  const unused = new Set(candidates);
  for (const doc of state.documents.items) {
    for (const page of doc.pages) unused.delete(page.uri);
  }
  const clipboard = state.documents.copiedPage;
  if (clipboard) unused.delete(clipboard.uri);
  for (const uri of unused) deleteManagedFile(uri);
}

persistenceMiddleware.startListening({
  matcher: isAnyOf(
    addDocument, updateDocument, duplicateDocument, renameDocument,
    toggleDocumentFavorite, setDocumentOcrText,
  ),
  effect: async (action, api) => {
    try {
      const prev = (api.getOriginalState() as RootState).documents.items;
      const current = (api.getState() as RootState).documents.items;
      // Duplicate inserts a new ID, whereas its payload identifies the source.
      const targetId = extractTargetId(action);
      const doc = duplicateDocument.match(action)
        ? current.find((item, index) => item.id !== prev[index]?.id)
        : targetId ? current.find((item) => item.id === targetId) : current[0];
      if (!doc) return;
      const old = prev.find((item) => item.id === doc.id);
      await documentsDriver.upsert(doc);
      if (old && old.pages !== doc.pages) {
        cleanupScanPages(api.getState() as RootState, old.pages.map((page) => page.uri));
      }
    } catch (err) {
      captureError(err, 'sqlite.documents.upsert');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: importDocuments,
  effect: async (_action, api) => {
    try {
      const state = api.getState() as RootState;
      await documentsDriver.upsertMany(state.documents.items);
    } catch (err) {
      captureError(err, 'sqlite.documents.upsertMany');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: deleteDocument,
  effect: async (action, api) => {
    try {
      const prev = api.getOriginalState() as RootState;
      const deleted = prev.documents.items.find((d) => d.id === action.payload);
      await documentsDriver.remove(action.payload);
      if (deleted) {
        cleanupScanPages(api.getState() as RootState, deleted.pages.map((page) => page.uri));
      }
    } catch (err) {
      captureError(err, 'sqlite.documents.remove');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: clearAllDocuments,
  effect: async () => {
    try {
      await documentsDriver.clear();
      clearManagedFolder('scanned-docs');
    } catch (err) {
      captureError(err, 'sqlite.documents.clear');
    }
  },
});

function cleanupSnapImages(state: RootState, candidates: (string | undefined)[]) {
  const unused = new Set(candidates.filter((u): u is string => Boolean(u)));
  if (unused.size === 0) return;
  for (const snap of state.snaps.items) {
    if (snap.imageUri) unused.delete(snap.imageUri);
  }
  for (const uri of unused) deleteManagedFile(uri);
}

// --- Snap Vault write-through + disk file cleanup ---
persistenceMiddleware.startListening({
  matcher: isAnyOf(addSnap, updateSnap, toggleSnapFavorite, setSnapOcrText),
  effect: async (action, api) => {
    try {
      const prev = api.getOriginalState() as RootState;
      const state = api.getState() as RootState;
      const targetId = extractTargetId(action);
      const snap = targetId
        ? state.snaps.items.find((s) => s.id === targetId)
        : state.snaps.items[0];

      if (snap) {
        await snapsDriver.upsert(snap);
      }

      if (targetId) {
        const oldUri = prev.snaps.items.find((s) => s.id === targetId)?.imageUri;
        if (oldUri && oldUri !== snap?.imageUri) {
          cleanupSnapImages(api.getState() as RootState, [oldUri]);
        }
      }
    } catch (err) {
      captureError(err, 'sqlite.snaps.upsert');
    }
  },
});

persistenceMiddleware.startListening({
  matcher: isAnyOf(addManySnaps, importSnaps),
  effect: async (_action, api) => {
    try {
      const state = api.getState() as RootState;
      await snapsDriver.upsertMany(state.snaps.items);
    } catch (err) {
      captureError(err, 'sqlite.snaps.upsertMany');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: deleteSnap,
  effect: async (action, api) => {
    try {
      const prev = api.getOriginalState() as RootState;
      const deleted = prev.snaps.items.find((s) => s.id === action.payload);
      await snapsDriver.remove(action.payload);
      if (deleted?.imageUri) {
        cleanupSnapImages(api.getState() as RootState, [deleted.imageUri]);
      }
    } catch (err) {
      captureError(err, 'sqlite.snaps.remove');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: clearAllSnaps,
  effect: async () => {
    try {
      await snapsDriver.clear();
      clearManagedFolder('snap-vault');
    } catch (err) {
      captureError(err, 'sqlite.snaps.clear');
    }
  },
});

function cleanupPdfFiles(state: RootState, candidates: (string | undefined)[]) {
  const unused = new Set(candidates.filter((u): u is string => Boolean(u)));
  if (unused.size === 0) return;
  for (const pdf of state.pdfFiles.items) {
    if (pdf.fileUri) unused.delete(pdf.fileUri);
  }
  for (const uri of unused) deleteManagedFile(uri);
}

// --- PDF Reader write-through + disk file cleanup ---
persistenceMiddleware.startListening({
  matcher: isAnyOf(
    addPdfFile,
    updatePdfMeta,
    recordPdfOpened,
    togglePdfFavorite,
    addPdfBookmark,
    removePdfBookmark,
    addPdfAnnotation,
    removePdfAnnotation,
  ),
  effect: async (action, api) => {
    try {
      const prev = api.getOriginalState() as RootState;
      const state = api.getState() as RootState;
      const targetId = extractTargetId(action);
      const pdf = targetId
        ? state.pdfFiles.items.find((p) => p.id === targetId)
        : state.pdfFiles.items[0];
      if (pdf) {
        await pdfFilesDriver.upsert(pdf);
        const oldUri = prev.pdfFiles.items.find((p) => p.id === pdf.id)?.fileUri;
        if (oldUri && oldUri !== pdf.fileUri) {
          cleanupPdfFiles(api.getState() as RootState, [oldUri]);
        }
      }
    } catch (err) {
      captureError(err, 'sqlite.pdfFiles.upsert');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: importPdfFiles,
  effect: async (_action, api) => {
    try {
      const state = api.getState() as RootState;
      await pdfFilesDriver.upsertMany(state.pdfFiles.items);
    } catch (err) {
      captureError(err, 'sqlite.pdfFiles.upsertMany');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: deletePdfFile,
  effect: async (action, api) => {
    try {
      const prev = api.getOriginalState() as RootState;
      const deleted = prev.pdfFiles.items.find((p) => p.id === action.payload);
      await pdfFilesDriver.remove(action.payload);
      if (deleted?.fileUri) {
        cleanupPdfFiles(api.getState() as RootState, [deleted.fileUri]);
      }
    } catch (err) {
      captureError(err, 'sqlite.pdfFiles.remove');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: clearAllPdfFiles,
  effect: async () => {
    try {
      await pdfFilesDriver.clear();
      clearManagedFolder('pdf-library');
    } catch (err) {
      captureError(err, 'sqlite.pdfFiles.clear');
    }
  },
});
