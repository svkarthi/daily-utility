import type { SavedPlace } from '../../features/places/types';
import type { PlacesStorageDriver } from './types';

const STORAGE_KEY = 'daily_utility_places_v2';
const memoryFallback = new Map<string, SavedPlace>();

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function readAllSync(): SavedPlace[] {
  if (!hasLocalStorage()) {
    return Array.from(memoryFallback.values());
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedPlace[]) : [];
  } catch {
    return [];
  }
}

function writeAllSync(places: SavedPlace[]): void {
  if (!hasLocalStorage()) {
    memoryFallback.clear();
    for (const p of places) memoryFallback.set(p.id, p);
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(places));
  } catch {
    // Quota exceeded or private mode; silently degrade.
  }
}

export const placesDriver: PlacesStorageDriver = {
  engine: hasLocalStorage() ? 'localStorage' : 'memory',

  async loadAll(): Promise<SavedPlace[]> {
    return readAllSync().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async upsert(place: SavedPlace): Promise<void> {
    const list = readAllSync().filter((p) => p.id !== place.id);
    list.unshift(place);
    writeAllSync(list);
  },

  async upsertMany(places: SavedPlace[]): Promise<void> {
    const map = new Map<string, SavedPlace>();
    for (const existing of readAllSync()) map.set(existing.id, existing);
    for (const incoming of places) map.set(incoming.id, incoming);
    const merged = Array.from(map.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    writeAllSync(merged);
  },

  async remove(id: string): Promise<void> {
    writeAllSync(readAllSync().filter((p) => p.id !== id));
  },

  async clear(): Promise<void> {
    writeAllSync([]);
  },
};
