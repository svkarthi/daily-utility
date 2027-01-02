import { configureStore } from '@reduxjs/toolkit';

import { isBackupFileAvailable } from '../src/core/backup/fileAvailability.native';
import { isBackupFileAvailable as isWebBackupFileAvailable } from '../src/core/backup/fileAvailability.web';
import { SECURE_GOOGLE_TOKEN_KEY, SECURE_PIN_KEY } from '../src/core/security/secureKeys';
import { restoreSecureSession } from '../src/core/security/secureSession';
import { secureSessionMiddleware } from '../src/core/security/secureSessionMiddleware';
import {
  deleteSecureItem,
  getSecureItem,
  setSecureItem,
} from '../src/core/security/secureStorage';
import {
  deleteSecureItem as deleteWebSecureItem,
  getSecureItem as getWebSecureItem,
  setSecureItem as setWebSecureItem,
} from '../src/core/security/secureStorage.web';
import settings, {
  clearGoogleDriveSession,
  hydrateSecureSession,
  setAppLock,
  setGoogleDriveSession,
} from '../src/core/store/settingsSlice';
import pdfFiles from '../src/features/pdfreader/store/pdfFilesSlice';
import places from '../src/features/places/store/placesSlice';
import documents from '../src/features/scanner/store/documentsSlice';
import snaps from '../src/features/snaps/store/snapsSlice';

const mockCaptureError = jest.fn();
jest.mock('../src/core/monitoring/sentry', () => ({
  captureError: (...args: unknown[]) => mockCaptureError(...args),
}));

const mockSecureGet = jest.fn(async (_key: string): Promise<string | null> => 'native-val');
const mockSecureSet = jest.fn(async (_key: string, _val: string) => undefined);
const mockSecureDelete = jest.fn(async (_key: string) => undefined);

jest.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => mockSecureGet(key),
  setItemAsync: (key: string, val: string) => mockSecureSet(key, val),
  deleteItemAsync: (key: string) => mockSecureDelete(key),
}));

const mockFileExists = jest.fn(() => true);

jest.mock('expo-file-system', () => ({
  File: class MockFile {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    get exists() {
      return mockFileExists();
    }
  },
}));

const mockStore = new Map<string, string>();
jest.mock('../src/core/security/secureStorage', () => ({
  getSecureItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setSecureItem: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
  deleteSecureItem: jest.fn(async (key: string) => {
    mockStore.delete(key);
  }),
}));

const makeStore = () =>
  configureStore({
    reducer: { settings, places, documents, snaps, pdfFiles },
    middleware: (getDefault) => getDefault().prepend(secureSessionMiddleware.middleware),
  });

beforeEach(() => {
  mockStore.clear();
  jest.clearAllMocks();
  mockFileExists.mockReturnValue(true);
});

describe('secureSession & secureSessionMiddleware', () => {
  it('clears any in-memory secrets when secure storage is empty', async () => {
    const store = makeStore();
    store.dispatch(hydrateSecureSession({ fallbackPin: '2468', googleAccessToken: 'old-tok' }));

    await restoreSecureSession(() => store.getState(), store.dispatch);

    expect(getSecureItem).toHaveBeenCalledWith(SECURE_PIN_KEY);
    expect(getSecureItem).toHaveBeenCalledWith(SECURE_GOOGLE_TOKEN_KEY);
    expect(store.getState().settings.security.fallbackPin).toBeNull();
    expect(store.getState().settings.googleDrive.accessToken).toBeNull();
  });

  it('prefers values from secure storage on hydration', async () => {
    const store = makeStore();
    mockStore.set(SECURE_PIN_KEY, '9999');
    mockStore.set(SECURE_GOOGLE_TOKEN_KEY, 'secure-tok');

    await restoreSecureSession(() => store.getState(), store.dispatch);

    expect(getSecureItem).toHaveBeenCalledWith(SECURE_PIN_KEY);
    expect(getSecureItem).toHaveBeenCalledWith(SECURE_GOOGLE_TOKEN_KEY);
    expect(store.getState().settings.security.fallbackPin).toBe('9999');
    expect(store.getState().settings.googleDrive.accessToken).toBe('secure-tok');
  });

  it('writes and deletes PIN and Google token via middleware', async () => {
    const store = makeStore();

    store.dispatch(setAppLock({ lockEnabled: true, fallbackPin: '1357' }));
    await Promise.resolve();
    expect(setSecureItem).toHaveBeenCalledWith(SECURE_PIN_KEY, '1357');

    store.dispatch(setAppLock({ lockEnabled: false, fallbackPin: null }));
    await Promise.resolve();
    expect(deleteSecureItem).toHaveBeenCalledWith(SECURE_PIN_KEY);

    store.dispatch(setGoogleDriveSession({ accessToken: 'tok-1', userEmail: 'u@x.com' }));
    await Promise.resolve();
    expect(setSecureItem).toHaveBeenCalledWith(SECURE_GOOGLE_TOKEN_KEY, 'tok-1');

    store.dispatch(clearGoogleDriveSession());
    await Promise.resolve();
    expect(deleteSecureItem).toHaveBeenCalledWith(SECURE_GOOGLE_TOKEN_KEY);
  });
});

describe('isBackupFileAvailable & secureStorage.web', () => {
  it('accepts inline/remote URIs and checks local files safely', () => {
    expect(isBackupFileAvailable('')).toBe(false);
    expect(isBackupFileAvailable('data:image/png;base64,abc')).toBe(true);
    expect(isBackupFileAvailable('https://example.com/a.pdf')).toBe(true);
    expect(isBackupFileAvailable('http://example.com/a.pdf')).toBe(true);

    mockFileExists.mockReturnValueOnce(true);
    expect(isBackupFileAvailable('file:///doc.pdf')).toBe(true);

    mockFileExists.mockReturnValueOnce(false);
    expect(isBackupFileAvailable('file:///missing.pdf')).toBe(false);

    mockFileExists.mockImplementationOnce(() => {
      throw new Error('fs error');
    });
    expect(isBackupFileAvailable('file:///error.pdf')).toBe(false);

    expect(isWebBackupFileAvailable('')).toBe(false);
    expect(isWebBackupFileAvailable('data:image/png;base64,abc')).toBe(true);
  });

  it('stores, reads, and deletes PIN and token in web fallback storage', async () => {
    await setWebSecureItem(SECURE_PIN_KEY, '4321');
    expect(await getWebSecureItem(SECURE_PIN_KEY)).toBe('4321');
    await deleteWebSecureItem(SECURE_PIN_KEY);
    expect(await getWebSecureItem(SECURE_PIN_KEY)).toBeNull();

    await setWebSecureItem(SECURE_GOOGLE_TOKEN_KEY, 'web-tok');
    expect(await getWebSecureItem(SECURE_GOOGLE_TOKEN_KEY)).toBe('web-tok');
    await deleteWebSecureItem(SECURE_GOOGLE_TOKEN_KEY);
    expect(await getWebSecureItem(SECURE_GOOGLE_TOKEN_KEY)).toBeNull();
  });

  it('delegates native secure storage to expo-secure-store and catches errors', async () => {
    const actualNative = jest.requireActual<typeof import('../src/core/security/secureStorage.native')>(
      '../src/core/security/secureStorage.native',
    );
    mockSecureGet.mockResolvedValueOnce('native-val');
    expect(await actualNative.getSecureItem(SECURE_PIN_KEY)).toBe('native-val');
    expect(await actualNative.setSecureItem(SECURE_PIN_KEY, '1111')).toBe(true);
    await actualNative.deleteSecureItem(SECURE_PIN_KEY);
    expect(mockSecureSet).toHaveBeenCalledWith(SECURE_PIN_KEY, '1111');
    expect(mockSecureDelete).toHaveBeenCalledWith(SECURE_PIN_KEY);

    mockSecureGet.mockRejectedValueOnce(new Error('read fail'));
    expect(await actualNative.readSecureItem(SECURE_PIN_KEY)).toEqual({ status: 'error' });
    mockSecureGet.mockRejectedValueOnce(new Error('read fail'));
    expect(await actualNative.getSecureItem(SECURE_PIN_KEY)).toBeNull();
    mockSecureSet.mockRejectedValueOnce(new Error('write fail'));
    await expect(actualNative.setSecureItem(SECURE_PIN_KEY, '2222')).resolves.toBe(false);
    mockSecureDelete.mockRejectedValueOnce(new Error('delete fail'));
    await expect(actualNative.deleteSecureItem(SECURE_PIN_KEY)).resolves.toBeUndefined();
  });
});
