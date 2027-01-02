import { SECURE_GOOGLE_TOKEN_KEY } from './secureKeys';

type WebStorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

const memory = new Map<string, string>();

function getStorage(key: string): WebStorageLike | null {
  try {
    const globals = globalThis as {
      sessionStorage?: WebStorageLike;
      localStorage?: WebStorageLike;
    };
    // Keep short-lived OAuth tokens scoped to the browser session; the PIN uses
    // localStorage because it must survive a reload for App Lock.
    return key === SECURE_GOOGLE_TOKEN_KEY
      ? globals.sessionStorage ?? memoryStorage
      : globals.localStorage ?? memoryStorage;
  } catch {
    return memoryStorage;
  }
}

const memoryStorage: WebStorageLike = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => {
    memory.set(key, value);
  },
  removeItem: (key) => {
    memory.delete(key);
  },
};

export type SecureReadResult =
  | { status: 'ok'; value: string | null }
  | { status: 'error' };

export async function readSecureItem(key: string): Promise<SecureReadResult> {
  try {
    const storage = getStorage(key);
    return { status: 'ok', value: storage?.getItem(key) ?? null };
  } catch {
    return { status: 'error' };
  }
}

export async function getSecureItem(key: string): Promise<string | null> {
  const res = await readSecureItem(key);
  if (res.status === 'ok') return res.value;
  return memory.get(key) ?? null;
}

export async function setSecureItem(key: string, value: string): Promise<boolean> {
  try {
    const storage = getStorage(key);
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    memory.set(key, value);
    return false;
  }
}

export async function deleteSecureItem(key: string): Promise<void> {
  try {
    getStorage(key)?.removeItem(key);
  } catch {
    memory.delete(key);
  }
}
