import type { ScannedDocument } from '../../features/scanner/types';
import type { DocumentsStorageDriver } from './types';

const STORAGE_KEY = 'daily_utility_documents_v1';
const memoryFallback = new Map<string, ScannedDocument>();

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function readAllSync(): ScannedDocument[] {
  if (!hasLocalStorage()) {
    return Array.from(memoryFallback.values());
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ScannedDocument[]) : [];
  } catch {
    return [];
  }
}

function writeAllSync(docs: ScannedDocument[]): void {
  if (!hasLocalStorage()) {
    memoryFallback.clear();
    for (const d of docs) memoryFallback.set(d.id, d);
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(docs));
  } catch {
    // Quota exceeded or private mode; degrade cleanly.
  }
}

export const documentsDriver: DocumentsStorageDriver = {
  engine: hasLocalStorage() ? 'localStorage' : 'memory',

  async loadAll(): Promise<ScannedDocument[]> {
    return readAllSync().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async upsert(doc: ScannedDocument): Promise<void> {
    const list = readAllSync().filter((d) => d.id !== doc.id);
    list.unshift(doc);
    writeAllSync(list);
  },

  async upsertMany(docs: ScannedDocument[]): Promise<void> {
    const map = new Map<string, ScannedDocument>();
    for (const existing of readAllSync()) map.set(existing.id, existing);
    for (const incoming of docs) map.set(incoming.id, incoming);
    const merged = Array.from(map.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    writeAllSync(merged);
  },

  async remove(id: string): Promise<void> {
    writeAllSync(readAllSync().filter((d) => d.id !== id));
  },

  async clear(): Promise<void> {
    writeAllSync([]);
  },
};
