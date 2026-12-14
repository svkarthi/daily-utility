import AsyncStorage from '@react-native-async-storage/async-storage';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import {
  FLUSH,
  PAUSE,
  PERSIST,
  persistReducer,
  persistStore,
  PURGE,
  REGISTER,
  REHYDRATE,
} from 'redux-persist';

import pdfFiles, { hydratePdfFiles } from '../../features/pdfreader/store/pdfFilesSlice';
import places, { hydratePlaces } from '../../features/places/store/placesSlice';
import documents, { hydrateDocuments } from '../../features/scanner/store/documentsSlice';
import snaps, { hydrateSnaps } from '../../features/snaps/store/snapsSlice';
import { captureError } from '../monitoring/sentry';
import { documentsDriver } from '../storage/documentsDriver';
import { pdfFilesDriver } from '../storage/pdfFilesDriver';
import { placesDriver } from '../storage/placesDriver';
import { snapsDriver } from '../storage/snapsDriver';
import { persistenceMiddleware } from './persistenceMiddleware';
import settings from './settingsSlice';

export const rootReducer = combineReducers({
  settings,
  places,
  documents,
  snaps,
  pdfFiles,
});

const persistedReducer = persistReducer(
  {
    key: 'daily-utility-settings',
    version: 2,
    storage: AsyncStorage,
    whitelist: ['settings'],
  },
  rootReducer,
);

export const store = configureStore({
  reducer: persistedReducer,
  middleware: (getDefault) =>
    getDefault({
      serializableCheck: {
        ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER],
      },
    }).prepend(persistenceMiddleware.middleware),
});

export const persistor = persistStore(store);

export async function bootstrapLocalDatabases(): Promise<void> {
  await Promise.all([
    placesDriver
      .loadAll()
      .then((items) => store.dispatch(hydratePlaces({ items, engine: placesDriver.engine })))
      .catch((err) => {
        captureError(err, 'storage.places.bootstrap');
        store.dispatch(hydratePlaces({ items: [], engine: placesDriver.engine }));
      }),
    documentsDriver
      .loadAll()
      .then((items) =>
        store.dispatch(hydrateDocuments({ items, engine: documentsDriver.engine })),
      )
      .catch((err) => {
        captureError(err, 'storage.documents.bootstrap');
        store.dispatch(hydrateDocuments({ items: [], engine: documentsDriver.engine }));
      }),
    snapsDriver
      .loadAll()
      .then((items) => store.dispatch(hydrateSnaps({ items, engine: snapsDriver.engine })))
      .catch((err) => {
        captureError(err, 'storage.snaps.bootstrap');
        store.dispatch(hydrateSnaps({ items: [], engine: snapsDriver.engine }));
      }),
    pdfFilesDriver
      .loadAll()
      .then((items) =>
        store.dispatch(hydratePdfFiles({ items, engine: pdfFilesDriver.engine })),
      )
      .catch((err) => {
        captureError(err, 'storage.pdfFiles.bootstrap');
        store.dispatch(hydratePdfFiles({ items: [], engine: pdfFilesDriver.engine }));
      }),
  ]);
}

export type RootState = ReturnType<typeof rootReducer>;
export type AppDispatch = typeof store.dispatch;
