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
import { recordDeletedPlaceId } from './settingsSlice';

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

// --- Saved Places write-through + disk file cleanup + cloud tombstone ---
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

      // Unlink replaced/removed landmark photo file
      if (targetId) {
        const oldPhoto = prev.places.items.find((p) => p.id === targetId)?.photoUri;
        if (oldPhoto && oldPhoto !== item?.photoUri) {
          deleteManagedFile(oldPhoto);
        }
      }

      if (item) {
        await placesDriver.upsert(item);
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
      if (deleted?.photoUri) {
        deleteManagedFile(deleted.photoUri);
      }
      api.dispatch(recordDeletedPlaceId(action.payload));
      await placesDriver.remove(action.payload);
    } catch (err) {
      captureError(err, 'sqlite.places.remove');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: clearAllPlaces,
  effect: async (_action, api) => {
    try {
      const prev = api.getOriginalState() as RootState;
      for (const p of prev.places.items) {
        api.dispatch(recordDeletedPlaceId(p.id));
      }
      clearManagedFolder('place-photos');
      await placesDriver.clear();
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
persistenceMiddleware.startListening({
  matcher: isAnyOf(addDocument, updateDocument, toggleDocumentFavorite, setDocumentOcrText),
  effect: async (action, api) => {
    try {
      const prev = api.getOriginalState() as RootState;
      const state = api.getState() as RootState;
      const targetId = extractTargetId(action);
      const doc = targetId
        ? state.documents.items.find((d) => d.id === targetId)
        : state.documents.items[0];

      // Unlink any page images removed during document editing/rotation
      if (targetId && doc) {
        const oldDoc = prev.documents.items.find((d) => d.id === targetId);
        if (oldDoc) {
          const keptUris = new Set(doc.pages.map((p) => p.uri));
          for (const oldPage of oldDoc.pages) {
            if (!keptUris.has(oldPage.uri)) {
              deleteManagedFile(oldPage.uri);
            }
          }
        }
      }

      if (doc) {
        await documentsDriver.upsert(doc);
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
      if (deleted) {
        for (const page of deleted.pages) {
          deleteManagedFile(page.uri);
        }
      }
      await documentsDriver.remove(action.payload);
    } catch (err) {
      captureError(err, 'sqlite.documents.remove');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: clearAllDocuments,
  effect: async () => {
    try {
      clearManagedFolder('scanned-docs');
      await documentsDriver.clear();
    } catch (err) {
      captureError(err, 'sqlite.documents.clear');
    }
  },
});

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

      if (targetId) {
        const oldUri = prev.snaps.items.find((s) => s.id === targetId)?.imageUri;
        if (oldUri && oldUri !== snap?.imageUri) {
          deleteManagedFile(oldUri);
        }
      }

      if (snap) {
        await snapsDriver.upsert(snap);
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
      if (deleted?.imageUri) {
        deleteManagedFile(deleted.imageUri);
      }
      await snapsDriver.remove(action.payload);
    } catch (err) {
      captureError(err, 'sqlite.snaps.remove');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: clearAllSnaps,
  effect: async () => {
    try {
      clearManagedFolder('snap-vault');
      await snapsDriver.clear();
    } catch (err) {
      captureError(err, 'sqlite.snaps.clear');
    }
  },
});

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
      const state = api.getState() as RootState;
      const targetId = extractTargetId(action);
      const pdf = targetId
        ? state.pdfFiles.items.find((p) => p.id === targetId)
        : state.pdfFiles.items[0];
      if (pdf) {
        await pdfFilesDriver.upsert(pdf);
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
      if (deleted?.fileUri) {
        deleteManagedFile(deleted.fileUri);
      }
      await pdfFilesDriver.remove(action.payload);
    } catch (err) {
      captureError(err, 'sqlite.pdfFiles.remove');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: clearAllPdfFiles,
  effect: async () => {
    try {
      clearManagedFolder('pdf-library');
      await pdfFilesDriver.clear();
    } catch (err) {
      captureError(err, 'sqlite.pdfFiles.clear');
    }
  },
});
