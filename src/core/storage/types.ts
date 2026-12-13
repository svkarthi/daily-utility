import type { SavedPlace } from '../../features/places/types';

export type PlacesStorageDriver = {
  readonly engine: 'sqlite' | 'localStorage' | 'memory';
  loadAll(): Promise<SavedPlace[]>;
  upsert(place: SavedPlace): Promise<void>;
  upsertMany(places: SavedPlace[]): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
};
