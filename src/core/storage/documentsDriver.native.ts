import * as SQLite from 'expo-sqlite';

import type { DocCategory, ScannedDocument, ScannedPage } from '../../features/scanner/types';
import type { DocumentsStorageDriver } from './types';

const DB_NAME = 'daily_utility.db';

type DocumentRow = {
  id: string;
  title: string;
  category: string;
  notes: string | null;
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
      notes TEXT,
      pages_json TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);
    CREATE INDEX IF NOT EXISTS idx_documents_favorite ON documents(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_documents_updated ON documents(updated_at DESC);
  `);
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
    notes: row.notes ?? undefined,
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
        id, title, category, notes, pages_json, is_favorite, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      doc.id,
      doc.title,
      doc.category,
      doc.notes ?? null,
      JSON.stringify(doc.pages),
      doc.isFavorite ? 1 : 0,
      doc.createdAt,
      doc.updatedAt,
    );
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
