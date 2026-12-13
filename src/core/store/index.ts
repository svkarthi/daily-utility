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

import places, { hydratePlaces } from '../../features/places/store/placesSlice';
import { captureError } from '../monitoring/sentry';
import { placesDriver } from '../storage/placesDriver';
import { persistenceMiddleware } from './persistenceMiddleware';
import settings from './settingsSlice';

export const rootReducer = combineReducers({
  settings,
  places,
});

/**
 * Only lightweight app settings stay in AsyncStorage.
 * Structured sub-app data (Saved Places, future Notes/Expenses) is stored in SQLite
 * on native devices and localStorage on Web via `persistenceMiddleware`.
 */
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
  try {
    const items = await placesDriver.loadAll();
    store.dispatch(hydratePlaces({ items, engine: placesDriver.engine }));
  } catch (err) {
    captureError(err, 'storage.bootstrap');
    store.dispatch(hydratePlaces({ items: [], engine: placesDriver.engine }));
  }
}

export type RootState = ReturnType<typeof rootReducer>;
export type AppDispatch = typeof store.dispatch;
