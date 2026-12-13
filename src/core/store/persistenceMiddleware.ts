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
import { captureError } from '../monitoring/sentry';
import { placesDriver } from '../storage/placesDriver';
import type { RootState } from './index';

export const persistenceMiddleware = createListenerMiddleware();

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
      captureError(err, 'sqlite.upsert');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: deletePlace,
  effect: async (action) => {
    try {
      await placesDriver.remove(action.payload);
    } catch (err) {
      captureError(err, 'sqlite.remove');
    }
  },
});

persistenceMiddleware.startListening({
  actionCreator: clearAllPlaces,
  effect: async () => {
    try {
      await placesDriver.clear();
    } catch (err) {
      captureError(err, 'sqlite.clear');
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
      captureError(err, 'sqlite.upsertMany');
    }
  },
});
