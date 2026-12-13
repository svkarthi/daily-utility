import * as SQLite from 'expo-sqlite';

import type {
  DocCategory,
  DocLayout,
  ScannedDocument,
  ScannedPage,
} from '../../features/scanner/types';
import type { DocumentsStorageDriver } from './types';

const DB_NAME = 'daily_utility.db';

type DocumentRow = {
  id: string;
  title: string;
  category: string;
  layout: string | null;
  notes: string | null;
  ocr_text: string | null;
  pages_json: string;
  is_favorite: number;
  created_at: string;
  updated_at: string;
};

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = initTable();
  }
  return dbPromise;
}

async function initTable(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      layout TEXT NOT NULL DEFAULT 'standard',
      notes TEXT,
      ocr_text TEXT,
      pages_json TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);
    CREATE INDEX IF NOT EXISTS idx_documents_favorite ON documents(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_documents_updated ON documents(updated_at DESC);
  `);

  // Non-destructive column migration for pre-1.3 databases
  const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(documents)');
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('layout')) {
    await db.execAsync("ALTER TABLE documents ADD COLUMN layout TEXT NOT NULL DEFAULT 'standard'");
  }
  if (!names.has('ocr_text')) {
    await db.execAsync('ALTER TABLE documents ADD COLUMN ocr_text TEXT');
  }

  return db;
}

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
    pages,
    isFavorite: row.is_favorite === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const documentsDriver: DocumentsStorageDriver = {
  engine: 'sqlite',

  async loadAll(): Promise<ScannedDocument[]> {
    const db = await getDb();
    const rows = await db.getAllAsync<DocumentRow>(
      'SELECT * FROM documents ORDER BY created_at DESC',
    );
    return rows.map(rowToDocument);
  },

  async upsert(doc: ScannedDocument): Promise<void> {
    const db = await getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO documents (
        id, title, category, layout, notes, ocr_text, pages_json, is_favorite, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      doc.id,
      doc.title,
      doc.category,
      doc.layout ?? 'standard',
      doc.notes ?? null,
      doc.ocrText ?? null,
      JSON.stringify(doc.pages),
      doc.isFavorite ? 1 : 0,
      doc.createdAt,
      doc.updatedAt,
    );
  },

  async upsertMany(docs: ScannedDocument[]): Promise<void> {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      for (const doc of docs) {
        await db.runAsync(
          `INSERT OR REPLACE INTO documents (
            id, title, category, layout, notes, ocr_text, pages_json, is_favorite, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          doc.id,
          doc.title,
          doc.category,
          doc.layout ?? 'standard',
          doc.notes ?? null,
          doc.ocrText ?? null,
          JSON.stringify(doc.pages),
          doc.isFavorite ? 1 : 0,
          doc.createdAt,
          doc.updatedAt,
        );
      }
    });
  },

  async remove(id: string): Promise<void> {
    const db = await getDb();
    await db.runAsync('DELETE FROM documents WHERE id = ?', id);
  },

  async clear(): Promise<void> {
    const db = await getDb();
    await db.runAsync('DELETE FROM documents');
  },
};
