import { createListenerMiddleware } from '@reduxjs/toolkit';

import {
  clearGoogleDriveSession,
  setAppLock,
  setGoogleDriveSession,
} from '../store/settingsSlice';
import { SECURE_GOOGLE_TOKEN_KEY, SECURE_PIN_KEY } from './secureKeys';
import { deleteSecureItem, setSecureItem } from './secureStorage';

export const secureSessionMiddleware = createListenerMiddleware();

secureSessionMiddleware.startListening({
  actionCreator: setAppLock,
  effect: async (action) => {
    if (action.payload.fallbackPin) {
      await setSecureItem(SECURE_PIN_KEY, action.payload.fallbackPin);
    } else {
      await deleteSecureItem(SECURE_PIN_KEY);
    }
  },
});

secureSessionMiddleware.startListening({
  actionCreator: setGoogleDriveSession,
  effect: async (action) => {
    await setSecureItem(SECURE_GOOGLE_TOKEN_KEY, action.payload.accessToken);
  },
});

secureSessionMiddleware.startListening({
  actionCreator: clearGoogleDriveSession,
  effect: async () => {
    await deleteSecureItem(SECURE_GOOGLE_TOKEN_KEY);
  },
});
