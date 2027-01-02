import type * as SQLite from 'expo-sqlite';

import { getDatabase } from './database.native';
import type {
  DocCategory,
  DocLayout,
  ScannedDocument,
  ScannedPage,
} from '../../features/scanner/types';
import type { DocumentsStorageDriver } from './types';

type DocumentRow = {
  id: string;
  title: string;
  category: string;
  layout: string | null;
  notes: string | null;
  ocr_text: string | null;
  ocr_stale?: number | null;
  content_updated_at?: string | null;
  pages_json: string;
  is_favorite: number;
  created_at: string;
  updated_at: string;
};

function rowToDocument(row: DocumentRow): ScannedDocument {
  let pages: ScannedPage[] = [];
  try {
    const parsed = JSON.parse(row.pages_json);
    if (Array.isArray(parsed)) pages = parsed as ScannedPage[];
  } catch {
    pages = [];
  }

  return {
    id: row.id,
    title: row.title,
    category: row.category as DocCategory,
    layout: (row.layout === 'idCard' ? 'idCard' : 'standard') as DocLayout,
    notes: row.notes ?? undefined,
    ocrText: row.ocr_text ?? undefined,
    ocrStale:
      row.ocr_stale === 1 ? true : row.ocr_stale === -1 ? false : undefined,
    contentUpdatedAt: row.content_updated_at ?? undefined,
    pages,
    isFavorite: row.is_favorite === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const documentsDriver: DocumentsStorageDriver = {
  engine: 'sqlite',

  async loadAll(): Promise<ScannedDocument[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<DocumentRow>(
      'SELECT * FROM documents ORDER BY created_at DESC',
    );
    return rows.map(rowToDocument);
  },

  async upsert(doc: ScannedDocument): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `INSERT OR REPLACE INTO documents (
        id, title, category, layout, notes, ocr_text, ocr_stale, content_updated_at, pages_json, is_favorite, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      doc.id,
      doc.title,
      doc.category,
      doc.layout ?? 'standard',
      doc.notes ?? null,
      doc.ocrText ?? null,
      doc.ocrStale === true ? 1 : doc.ocrStale === false ? -1 : 0,
      doc.contentUpdatedAt ?? null,
      JSON.stringify(doc.pages),
      doc.isFavorite ? 1 : 0,
      doc.createdAt,
      doc.updatedAt,
    );
  },

  async upsertMany(docs: ScannedDocument[]): Promise<void> {
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
      for (const doc of docs) {
        await db.runAsync(
          `INSERT OR REPLACE INTO documents (
            id, title, category, layout, notes, ocr_text, ocr_stale, content_updated_at, pages_json, is_favorite, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          doc.id,
          doc.title,
          doc.category,
          doc.layout ?? 'standard',
          doc.notes ?? null,
          doc.ocrText ?? null,
          doc.ocrStale === true ? 1 : doc.ocrStale === false ? -1 : 0,
          doc.contentUpdatedAt ?? null,
          JSON.stringify(doc.pages),
          doc.isFavorite ? 1 : 0,
          doc.createdAt,
          doc.updatedAt,
        );
      }
    });
  },

  async remove(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM documents WHERE id = ?', id);
  },

  async clear(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM documents');
  },
};
