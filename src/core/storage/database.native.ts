import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';

import type { PlaceCategory, SavedPlace } from '../../features/places/types';

const DB_NAME = 'daily_utility.db';
const LEGACY_PERSIST_KEY = 'persist:daily-utility-root';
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

  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentVersion = versionRow?.user_version ?? 0;

  await ensureSchema(db);

  if (currentVersion < 1) {
    await migrateLegacyAsyncStorage(db);
  }

  if (currentVersion < SCHEMA_VERSION) {
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }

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

  const pdfCols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(pdf_files)');
  if (!pdfCols.some((column) => column.name === 'source_scan_updated_at')) {
    await db.execAsync('ALTER TABLE pdf_files ADD COLUMN source_scan_updated_at TEXT');
  }

  // Non-destructive column migration for pre-1.3 databases
  const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(documents)');
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('layout')) {
    await db.execAsync("ALTER TABLE documents ADD COLUMN layout TEXT NOT NULL DEFAULT 'standard'");
  }
  if (!names.has('ocr_text')) {
    await db.execAsync('ALTER TABLE documents ADD COLUMN ocr_text TEXT');
  }
  if (!names.has('ocr_stale')) {
    await db.execAsync('ALTER TABLE documents ADD COLUMN ocr_stale INTEGER NOT NULL DEFAULT 0');
  }
  if (!names.has('content_updated_at')) {
    await db.execAsync('ALTER TABLE documents ADD COLUMN content_updated_at TEXT');
  }
}

async function migrateLegacyAsyncStorage(db: SQLite.SQLiteDatabase): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(LEGACY_PERSIST_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { places?: string };
    if (!parsed.places) return;
    const legacyPlacesState = JSON.parse(parsed.places) as { items?: Partial<SavedPlace>[] };
    const items = legacyPlacesState.items ?? [];
    for (const item of items) {
      if (!item.id || !item.name || typeof item.latitude !== 'number' || typeof item.longitude !== 'number') {
        continue;
      }
      await db.runAsync(
        `INSERT OR REPLACE INTO places (
          id, name, category, person, address, notes, photo_uri,
          latitude, longitude, accuracy_meters, is_favorite,
          visit_count, last_visited_at, created_at, updated_at, synced_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        item.id,
        item.name,
        (item.category as PlaceCategory) ?? 'other',
        item.person ?? null,
        item.address ?? '',
        item.notes ?? null,
        item.photoUri ?? null,
        item.latitude,
        item.longitude,
        item.accuracyMeters ?? null,
        item.isFavorite ? 1 : 0,
        typeof item.visitCount === 'number' ? item.visitCount : 0,
        item.lastVisitedAt ?? null,
        item.createdAt ?? new Date().toISOString(),
        item.updatedAt ?? new Date().toISOString(),
        item.syncedAt ?? null,
      );
    }
  } catch {
    // Non-fatal: ignore malformed legacy state.
  }
}
