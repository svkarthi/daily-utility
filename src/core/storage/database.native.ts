import * as SQLite from 'expo-sqlite';

const DB_NAME = 'daily_utility.db';
const SCHEMA_VERSION = 2;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = initDatabase();
  }
  return dbPromise;
}

async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL;');

  await ensureSchema(db);
  await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  return db;
}

async function ensureSchema(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS places (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      person TEXT,
      address TEXT NOT NULL,
      notes TEXT,
      photo_uri TEXT,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      accuracy_meters REAL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      visit_count INTEGER NOT NULL DEFAULT 0,
      last_visited_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      synced_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_places_category ON places(category);
    CREATE INDEX IF NOT EXISTS idx_places_favorite ON places(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_places_updated ON places(updated_at DESC);

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      layout TEXT NOT NULL DEFAULT 'standard',
      notes TEXT,
      ocr_text TEXT,
      ocr_stale INTEGER NOT NULL DEFAULT 0,
      content_updated_at TEXT,
      pages_json TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);
    CREATE INDEX IF NOT EXISTS idx_documents_favorite ON documents(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_documents_updated ON documents(updated_at DESC);

    CREATE TABLE IF NOT EXISTS snaps (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      collection TEXT NOT NULL,
      image_uri TEXT NOT NULL,
      caption TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      ocr_text TEXT,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_snaps_collection ON snaps(collection);
    CREATE INDEX IF NOT EXISTS idx_snaps_favorite ON snaps(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_snaps_updated ON snaps(updated_at DESC);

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
      source_scan_updated_at TEXT,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      last_opened_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pdf_files_category ON pdf_files(category);
    CREATE INDEX IF NOT EXISTS idx_pdf_files_favorite ON pdf_files(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_pdf_files_opened ON pdf_files(last_opened_at DESC);
  `);

}

