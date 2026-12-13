import type { SavedPlace } from '../../features/places/types';
import type { ScannedDocument } from '../../features/scanner/types';

export type StorageEngine = 'sqlite' | 'localStorage' | 'memory';

export type PlacesStorageDriver = {
  readonly engine: StorageEngine;
  loadAll(): Promise<SavedPlace[]>;
  upsert(place: SavedPlace): Promise<void>;
  upsertMany(places: SavedPlace[]): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
};

export type DocumentsStorageDriver = {
  readonly engine: StorageEngine;
  loadAll(): Promise<ScannedDocument[]>;
  upsert(doc: ScannedDocument): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
};
