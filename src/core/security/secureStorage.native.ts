import * as SecureStore from 'expo-secure-store';

import { captureError } from '../monitoring/sentry';

export async function getSecureItem(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch (err) {
    captureError(err, 'secureStorage.get');
    return null;
  }
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value);
  } catch (err) {
    captureError(err, 'secureStorage.set');
  }
}

export async function deleteSecureItem(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch (err) {
    captureError(err, 'secureStorage.delete');
  }
}
