import * as SecureStore from 'expo-secure-store';

import { captureError } from '../monitoring/sentry';

export type SecureReadResult =
  | { status: 'ok'; value: string | null }
  | { status: 'error' };

export async function readSecureItem(key: string): Promise<SecureReadResult> {
  try {
    const value = await SecureStore.getItemAsync(key);
    return { status: 'ok', value };
  } catch (err) {
    captureError(err, 'secureStorage.get');
    return { status: 'error' };
  }
}

export async function getSecureItem(key: string): Promise<string | null> {
  const res = await readSecureItem(key);
  return res.status === 'ok' ? res.value : null;
}

export async function setSecureItem(key: string, value: string): Promise<boolean> {
  try {
    await SecureStore.setItemAsync(key, value);
    return true;
  } catch (err) {
    captureError(err, 'secureStorage.set');
    return false;
  }
}

export async function deleteSecureItem(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch (err) {
    captureError(err, 'secureStorage.delete');
  }
}
