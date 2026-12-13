import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';

import type { PlaceCategory, SavedPlace } from '../../features/places/types';
import type { PlacesStorageDriver } from './types';

const DB_NAME = 'daily_utility.db';
const LEGACY_PERSIST_KEY = 'persist:daily-utility-root';

type PlaceRow = {
  id: string;
  name: string;
  category: string;
  person: string | null;
  address: string;
  notes: string | null;
  photo_uri: string | null;
  latitude: number;
  longitude: number;
  accuracy_meters: number | null;
  is_favorite: number;
  visit_count: number;
  last_visited_at: string | null;
  created_at: string;
  updated_at: string;
  synced_at: string | null;
};

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = initDatabase();
  }
  return dbPromise;
}

async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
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
  `);

  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentVersion = versionRow?.user_version ?? 0;

  if (currentVersion < 1) {
    await migrateLegacyAsyncStorage(db);
    await db.execAsync('PRAGMA user_version = 1');
  }

  return db;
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
      await upsertRow(db, {
        id: item.id,
        name: item.name,
        category: (item.category as PlaceCategory) ?? 'other',
        person: item.person,
        address: item.address ?? '',
        notes: item.notes,
        photoUri: item.photoUri,
        latitude: item.latitude,
        longitude: item.longitude,
        accuracyMeters: item.accuracyMeters,
        isFavorite: Boolean(item.isFavorite),
        visitCount: typeof item.visitCount === 'number' ? item.visitCount : 0,
        lastVisitedAt: item.lastVisitedAt,
        createdAt: item.createdAt ?? new Date().toISOString(),
        updatedAt: item.updatedAt ?? new Date().toISOString(),
        syncedAt: item.syncedAt,
      });
    }
  } catch {
    // Non-fatal: ignore malformed legacy state.
  }
}

function rowToPlace(row: PlaceRow): SavedPlace {
  return {
    id: row.id,
    name: row.name,
    category: row.category as PlaceCategory,
    person: row.person ?? undefined,
    address: row.address,
    notes: row.notes ?? undefined,
    photoUri: row.photo_uri ?? undefined,
    latitude: row.latitude,
    longitude: row.longitude,
    accuracyMeters: row.accuracy_meters ?? undefined,
    isFavorite: row.is_favorite === 1,
    visitCount: row.visit_count ?? 0,
    lastVisitedAt: row.last_visited_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncedAt: row.synced_at ?? undefined,
  };
}

async function upsertRow(db: SQLite.SQLiteDatabase, place: SavedPlace): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO places (
      id, name, category, person, address, notes, photo_uri,
      latitude, longitude, accuracy_meters, is_favorite,
      visit_count, last_visited_at, created_at, updated_at, synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    place.id,
    place.name,
    place.category,
    place.person ?? null,
    place.address,
    place.notes ?? null,
    place.photoUri ?? null,
    place.latitude,
    place.longitude,
    place.accuracyMeters ?? null,
    place.isFavorite ? 1 : 0,
    place.visitCount ?? 0,
    place.lastVisitedAt ?? null,
    place.createdAt,
    place.updatedAt,
    place.syncedAt ?? null,
  );
}

export const placesDriver: PlacesStorageDriver = {
  engine: 'sqlite',

  async loadAll(): Promise<SavedPlace[]> {
    const db = await getDb();
    const rows = await db.getAllAsync<PlaceRow>('SELECT * FROM places ORDER BY created_at DESC');
    return rows.map(rowToPlace);
  },

  async upsert(place: SavedPlace): Promise<void> {
    const db = await getDb();
    await upsertRow(db, place);
  },

  async upsertMany(places: SavedPlace[]): Promise<void> {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      for (const place of places) {
        await upsertRow(db, place);
      }
    });
  },

  async remove(id: string): Promise<void> {
    const db = await getDb();
    await db.runAsync('DELETE FROM places WHERE id = ?', id);
  },

  async clear(): Promise<void> {
    const db = await getDb();
    await db.runAsync('DELETE FROM places');
  },
};
