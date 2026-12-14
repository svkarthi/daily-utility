import * as SQLite from 'expo-sqlite';

import type {
  PdfAnnotation,
  PdfBookmark,
  PdfCategory,
  SavedPdf,
} from '../../features/pdfreader/types';
import type { PdfFilesStorageDriver } from './types';

const DB_NAME = 'daily_utility.db';

type PdfRow = {
  id: string;
  title: string;
  file_name: string;
  file_uri: string;
  file_size_bytes: number;
  page_count: number;
  last_page: number;
  category: string;
  bookmarks_json: string;
  annotations_json: string;
  extracted_preview: string | null;
  is_favorite: number;
  last_opened_at: string;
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
    CREATE TABLE IF NOT EXISTS pdf_files (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_uri TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      page_count INTEGER NOT NULL DEFAULT 0,
      last_page INTEGER NOT NULL DEFAULT 1,
      category TEXT NOT NULL DEFAULT 'other',
      bookmarks_json TEXT NOT NULL DEFAULT '[]',
      annotations_json TEXT NOT NULL DEFAULT '[]',
      extracted_preview TEXT,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      last_opened_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pdf_files_category ON pdf_files(category);
    CREATE INDEX IF NOT EXISTS idx_pdf_files_favorite ON pdf_files(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_pdf_files_opened ON pdf_files(last_opened_at DESC);
  `);
  return db;
}

function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function rowToPdf(row: PdfRow): SavedPdf {
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    fileUri: row.file_uri,
    fileSizeBytes: row.file_size_bytes ?? 0,
    pageCount: row.page_count ?? 0,
    lastPage: Math.max(1, row.last_page ?? 1),
    category: (row.category as PdfCategory) || 'other',
    bookmarks: parseJsonArray<PdfBookmark>(row.bookmarks_json),
    annotations: parseJsonArray<PdfAnnotation>(row.annotations_json),
    extractedPreview: row.extracted_preview ?? undefined,
    isFavorite: row.is_favorite === 1,
    lastOpenedAt: row.last_opened_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function upsertRow(db: SQLite.SQLiteDatabase, pdf: SavedPdf): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO pdf_files (
      id, title, file_name, file_uri, file_size_bytes, page_count, last_page,
      category, bookmarks_json, annotations_json, extracted_preview,
      is_favorite, last_opened_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    pdf.id,
    pdf.title,
    pdf.fileName,
    pdf.fileUri,
    pdf.fileSizeBytes ?? 0,
    pdf.pageCount ?? 0,
    pdf.lastPage ?? 1,
    pdf.category,
    JSON.stringify(pdf.bookmarks ?? []),
    JSON.stringify(pdf.annotations ?? []),
    pdf.extractedPreview ?? null,
    pdf.isFavorite ? 1 : 0,
    pdf.lastOpenedAt,
    pdf.createdAt,
    pdf.updatedAt,
  );
}

export const pdfFilesDriver: PdfFilesStorageDriver = {
  engine: 'sqlite',

  async loadAll(): Promise<SavedPdf[]> {
    const db = await getDb();
    const rows = await db.getAllAsync<PdfRow>(
      'SELECT * FROM pdf_files ORDER BY last_opened_at DESC',
    );
    return rows.map(rowToPdf);
  },

  async upsert(pdf: SavedPdf): Promise<void> {
    const db = await getDb();
    await upsertRow(db, pdf);
  },

  async upsertMany(pdfs: SavedPdf[]): Promise<void> {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      for (const pdf of pdfs) {
        await upsertRow(db, pdf);
      }
    });
  },

  async remove(id: string): Promise<void> {
    const db = await getDb();
    await db.runAsync('DELETE FROM pdf_files WHERE id = ?', id);
  },

  async clear(): Promise<void> {
    const db = await getDb();
    await db.runAsync('DELETE FROM pdf_files');
  },
};
