import { createListenerMiddleware, isAnyOf } from '@reduxjs/toolkit';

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
  setDocumentOcrText,
  toggleDocumentFavorite,
  updateDocument,
} from '../../features/scanner/store/documentsSlice';
import { captureError } from '../monitoring/sentry';
import { documentsDriver } from '../storage/documentsDriver';
import { placesDriver } from '../storage/placesDriver';
import type { RootState } from './index';

export const persistenceMiddleware = createListenerMiddleware();

// --- Saved Places write-through ---
persistenceMiddleware.startListening({
  matcher: isAnyOf(addPlace, updatePlace, toggleFavorite, recordVisit),
  effect: async (action, api) => {
    try {
      const state = api.getState() as RootState;
      const payload = 'payload' in action ? action.payload : undefined;
      const targetId =
        typeof payload === 'string'
          ? payload
          : typeof payload === 'object' && payload !== null && 'id' in payload
            ? (payload as { id?: string }).id
            : undefined;
      const item = targetId
        ? state.places.items.find((p) => p.id === targetId)
        : state.places.items[0];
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
  effect: async (action) => {
    try {
      await placesDriver.remove(action.payload);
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

// --- Doc Scanner write-through ---
persistenceMiddleware.startListening({
  matcher: isAnyOf(addDocument, updateDocument, toggleDocumentFavorite, setDocumentOcrText),
  effect: async (action, api) => {
    try {
      const state = api.getState() as RootState;
      const payload = 'payload' in action ? action.payload : undefined;
      const targetId =
        typeof payload === 'string'
          ? payload
          : typeof payload === 'object' && payload !== null && 'id' in payload
            ? (payload as { id?: string }).id
            : undefined;
      const doc = targetId
        ? state.documents.items.find((d) => d.id === targetId)
        : state.documents.items[0];
      if (doc) {
        await documentsDriver.upsert(doc);
      }
    } catch (err) {
      captureError(err, 'sqlite.documents.upsert');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: deleteDocument,
  effect: async (action) => {
    try {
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
      await documentsDriver.clear();
    } catch (err) {
      captureError(err, 'sqlite.documents.clear');
    }
  },
});
