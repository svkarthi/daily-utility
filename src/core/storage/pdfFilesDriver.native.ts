import type * as SQLite from 'expo-sqlite';

import { getDatabase } from './database.native';
import type {
  PdfAnnotation,
  PdfBookmark,
  PdfCategory,
  SavedPdf,
} from '../../features/pdfreader/types';
import type { PdfFilesStorageDriver } from './types';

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
  source_scan_updated_at: string | null;
  is_favorite: number;
  last_opened_at: string;
  created_at: string;
  updated_at: string;
};

function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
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
    sourceScanUpdatedAt: row.source_scan_updated_at ?? undefined,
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
      category, bookmarks_json, annotations_json, extracted_preview, source_scan_updated_at,
      is_favorite, last_opened_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    pdf.sourceScanUpdatedAt ?? null,
    pdf.isFavorite ? 1 : 0,
    pdf.lastOpenedAt,
    pdf.createdAt,
    pdf.updatedAt,
  );
}

export const pdfFilesDriver: PdfFilesStorageDriver = {
  engine: 'sqlite',

  async loadAll(): Promise<SavedPdf[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<PdfRow>(
      'SELECT * FROM pdf_files ORDER BY last_opened_at DESC',
    );
    return rows.map(rowToPdf);
  },

  async upsert(pdf: SavedPdf): Promise<void> {
    const db = await getDatabase();
    await upsertRow(db, pdf);
  },

  async upsertMany(pdfs: SavedPdf[]): Promise<void> {
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
      for (const pdf of pdfs) {
        await upsertRow(db, pdf);
      }
    });
  },

  async remove(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM pdf_files WHERE id = ?', id);
  },

  async clear(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM pdf_files');
  },
};
