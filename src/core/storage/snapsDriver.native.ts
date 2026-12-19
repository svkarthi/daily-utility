import type * as SQLite from 'expo-sqlite';

import { getDatabase } from './database.native';
import type { SavedSnap, SnapCollection } from '../../features/snaps/types';
import type { SnapsStorageDriver } from './types';

type SnapRow = {
  id: string;
  title: string;
  collection: string;
  image_uri: string;
  caption: string | null;
  tags_json: string;
  ocr_text: string | null;
  is_favorite: number;
  created_at: string;
  updated_at: string;
};

function rowToSnap(row: SnapRow): SavedSnap {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags_json);
    if (Array.isArray(parsed)) tags = parsed as string[];
  } catch {
    tags = [];
  }

  return {
    id: row.id,
    title: row.title,
    collection: row.collection as SnapCollection,
    imageUri: row.image_uri,
    caption: row.caption ?? undefined,
    tags,
    ocrText: row.ocr_text ?? undefined,
    isFavorite: row.is_favorite === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function upsertRow(db: SQLite.SQLiteDatabase, snap: SavedSnap): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO snaps (
      id, title, collection, image_uri, caption, tags_json, ocr_text, is_favorite, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    snap.id,
    snap.title,
    snap.collection,
    snap.imageUri,
    snap.caption ?? null,
    JSON.stringify(snap.tags ?? []),
    snap.ocrText ?? null,
    snap.isFavorite ? 1 : 0,
    snap.createdAt,
    snap.updatedAt,
  );
}

export const snapsDriver: SnapsStorageDriver = {
  engine: 'sqlite',

  async loadAll(): Promise<SavedSnap[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<SnapRow>('SELECT * FROM snaps ORDER BY created_at DESC');
    return rows.map(rowToSnap);
  },

  async upsert(snap: SavedSnap): Promise<void> {
    const db = await getDatabase();
    await upsertRow(db, snap);
  },

  async upsertMany(snaps: SavedSnap[]): Promise<void> {
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
      for (const snap of snaps) {
        await upsertRow(db, snap);
      }
    });
  },

  async remove(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM snaps WHERE id = ?', id);
  },

  async clear(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM snaps');
  },
};
