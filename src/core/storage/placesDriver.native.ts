import type * as SQLite from 'expo-sqlite';

import type { PlaceCategory, SavedPlace } from '../../features/places/types';
import { getDatabase } from './database.native';
import type { PlacesStorageDriver } from './types';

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
    const db = await getDatabase();
    const rows = await db.getAllAsync<PlaceRow>('SELECT * FROM places ORDER BY created_at DESC');
    return rows.map(rowToPlace);
  },

  async upsert(place: SavedPlace): Promise<void> {
    const db = await getDatabase();
    await upsertRow(db, place);
  },

  async upsertMany(places: SavedPlace[]): Promise<void> {
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
      for (const place of places) {
        await upsertRow(db, place);
      }
    });
  },

  async remove(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM places WHERE id = ?', id);
  },

  async clear(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM places');
  },
};
