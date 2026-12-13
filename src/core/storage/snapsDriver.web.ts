import type { SavedSnap } from '../../features/snaps/types';
import type { SnapsStorageDriver } from './types';

const STORAGE_KEY = 'daily_utility_snaps_v1';
const memoryFallback = new Map<string, SavedSnap>();

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function readAllSync(): SavedSnap[] {
  if (!hasLocalStorage()) {
    return Array.from(memoryFallback.values());
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedSnap[]) : [];
  } catch {
    return [];
  }
}

function writeAllSync(snaps: SavedSnap[]): void {
  if (!hasLocalStorage()) {
    memoryFallback.clear();
    for (const s of snaps) memoryFallback.set(s.id, s);
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snaps));
  } catch {
    // Quota exceeded or private mode; degrade cleanly.
  }
}

export const snapsDriver: SnapsStorageDriver = {
  engine: hasLocalStorage() ? 'localStorage' : 'memory',

  async loadAll(): Promise<SavedSnap[]> {
    return readAllSync().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async upsert(snap: SavedSnap): Promise<void> {
    const list = readAllSync().filter((s) => s.id !== snap.id);
    list.unshift(snap);
    writeAllSync(list);
  },

  async upsertMany(snaps: SavedSnap[]): Promise<void> {
    const map = new Map<string, SavedSnap>();
    for (const existing of readAllSync()) map.set(existing.id, existing);
    for (const incoming of snaps) map.set(incoming.id, incoming);
    const merged = Array.from(map.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    writeAllSync(merged);
  },

  async remove(id: string): Promise<void> {
    writeAllSync(readAllSync().filter((s) => s.id !== id));
  },

  async clear(): Promise<void> {
    writeAllSync([]);
  },
};
