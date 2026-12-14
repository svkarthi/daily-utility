import type { SavedPdf } from '../../features/pdfreader/types';
import type { SavedPlace } from '../../features/places/types';
import type { ScannedDocument } from '../../features/scanner/types';
import type { SavedSnap } from '../../features/snaps/types';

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
  upsertMany(docs: ScannedDocument[]): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
};

export type SnapsStorageDriver = {
  readonly engine: StorageEngine;
  loadAll(): Promise<SavedSnap[]>;
  upsert(snap: SavedSnap): Promise<void>;
  upsertMany(snaps: SavedSnap[]): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
};

export type PdfFilesStorageDriver = {
  readonly engine: StorageEngine;
  loadAll(): Promise<SavedPdf[]>;
  upsert(pdf: SavedPdf): Promise<void>;
  upsertMany(pdfs: SavedPdf[]): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
};
