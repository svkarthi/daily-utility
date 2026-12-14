import type { SavedPdf } from '../../features/pdfreader/types';
import type { PdfFilesStorageDriver } from './types';

const STORAGE_KEY = 'daily_utility_pdf_files_v1';
const memoryFallback = new Map<string, SavedPdf>();

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function readAllSync(): SavedPdf[] {
  if (!hasLocalStorage()) {
    return Array.from(memoryFallback.values());
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedPdf[]) : [];
  } catch {
    return [];
  }
}

function writeAllSync(pdfs: SavedPdf[]): void {
  if (!hasLocalStorage()) {
    memoryFallback.clear();
    for (const p of pdfs) memoryFallback.set(p.id, p);
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pdfs));
  } catch {
    // Quota exceeded (e.g. large base64 PDFs on web); keep in-memory fallback cleanly.
    memoryFallback.clear();
    for (const p of pdfs) memoryFallback.set(p.id, p);
  }
}

export const pdfFilesDriver: PdfFilesStorageDriver = {
  engine: hasLocalStorage() ? 'localStorage' : 'memory',

  async loadAll(): Promise<SavedPdf[]> {
    return readAllSync().sort((a, b) =>
      (b.lastOpenedAt || b.updatedAt).localeCompare(a.lastOpenedAt || a.updatedAt),
    );
  },

  async upsert(pdf: SavedPdf): Promise<void> {
    const list = readAllSync().filter((p) => p.id !== pdf.id);
    list.unshift(pdf);
    writeAllSync(list);
  },

  async upsertMany(pdfs: SavedPdf[]): Promise<void> {
    const map = new Map<string, SavedPdf>();
    for (const existing of readAllSync()) map.set(existing.id, existing);
    for (const incoming of pdfs) map.set(incoming.id, incoming);
    const merged = Array.from(map.values()).sort((a, b) =>
      (b.lastOpenedAt || b.updatedAt).localeCompare(a.lastOpenedAt || a.updatedAt),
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
