import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { StorageEngine } from '@core/storage/types';
import type { SavedSnap, SnapCollection } from '../types';

export type SnapsState = {
  items: SavedSnap[];
  hydrated: boolean;
  storageEngine: StorageEngine;
};

const initialState: SnapsState = {
  items: [],
  hydrated: false,
  storageEngine: 'sqlite',
};

export type AddSnapInput = {
  id?: string;
  title: string;
  collection: SnapCollection;
  imageUri: string;
  caption?: string;
  tags?: string[];
  ocrText?: string;
  isFavorite?: boolean;
};

export type UpdateSnapInput = {
  id: string;
  title: string;
  collection: SnapCollection;
  imageUri: string;
  caption?: string;
  tags?: string[];
  ocrText?: string;
};

function generateSnapId(): string {
  return `snap_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeTags(tags?: string[]): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of tags) {
    const trimmed = raw.replace(/^#+/, '').trim().toLowerCase();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      clean.push(trimmed);
    }
  }
  return clean;
}

const snapsSlice = createSlice({
  name: 'snaps',
  initialState,
  reducers: {
    hydrateSnaps(
      state,
      action: PayloadAction<{ items: SavedSnap[]; engine: StorageEngine }>,
    ) {
      state.items = action.payload.items;
      state.storageEngine = action.payload.engine;
      state.hydrated = true;
    },
    addSnap(state, action: PayloadAction<AddSnapInput>) {
      const now = new Date().toISOString();
      const input = action.payload;
      const existing = state.items.find(
        (s) =>
          (input.id && s.id === input.id) ||
          (input.imageUri && s.imageUri === input.imageUri),
      );
      if (existing) {
        existing.title = input.title.trim() || existing.title;
        existing.collection = input.collection;
        if (input.caption?.trim()) existing.caption = input.caption.trim();
        if (input.tags?.length) existing.tags = normalizeTags(input.tags);
        if (input.ocrText?.trim()) existing.ocrText = input.ocrText.trim();
        existing.updatedAt = now;
        return;
      }
      const snap: SavedSnap = {
        id: input.id ?? generateSnapId(),
        title: input.title.trim(),
        collection: input.collection,
        imageUri: input.imageUri,
        caption: input.caption?.trim() || undefined,
        tags: normalizeTags(input.tags),
        ocrText: input.ocrText?.trim() || undefined,
        isFavorite: input.isFavorite ?? false,
        createdAt: now,
        updatedAt: now,
      };
      state.items.unshift(snap);
    },
    addManySnaps(state, action: PayloadAction<AddSnapInput[]>) {
      const now = new Date().toISOString();
      const seenUris = new Set(state.items.map((s) => s.imageUri).filter(Boolean));
      const seenIds = new Set(state.items.map((s) => s.id));
      const created: SavedSnap[] = [];
      action.payload.forEach((input, idx) => {
        if (input.id && seenIds.has(input.id)) return;
        if (input.imageUri && seenUris.has(input.imageUri)) return;
        const id =
          input.id ?? `snap_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        seenIds.add(id);
        if (input.imageUri) seenUris.add(input.imageUri);
        created.push({
          id,
          title: input.title.trim(),
          collection: input.collection,
          imageUri: input.imageUri,
          caption: input.caption?.trim() || undefined,
          tags: normalizeTags(input.tags),
          ocrText: input.ocrText?.trim() || undefined,
          isFavorite: input.isFavorite ?? false,
          createdAt: now,
          updatedAt: now,
        });
      });
      if (created.length > 0) {
        state.items = [...created, ...state.items];
      }
    },
    updateSnap(state, action: PayloadAction<UpdateSnapInput>) {
      const idx = state.items.findIndex((s) => s.id === action.payload.id);
      if (idx === -1) return;
      const existing = state.items[idx];
      state.items[idx] = {
        ...existing,
        title: action.payload.title.trim(),
        collection: action.payload.collection,
        imageUri: action.payload.imageUri,
        caption: action.payload.caption?.trim() || undefined,
        tags: normalizeTags(action.payload.tags),
        ocrText:
          action.payload.ocrText !== undefined
            ? action.payload.ocrText.trim() || undefined
            : existing.ocrText,
        updatedAt: new Date().toISOString(),
      };
    },
    setSnapOcrText(state, action: PayloadAction<{ id: string; ocrText: string }>) {
      const snap = state.items.find((s) => s.id === action.payload.id);
      if (snap) {
        snap.ocrText = action.payload.ocrText.trim() || undefined;
        snap.updatedAt = new Date().toISOString();
      }
    },
    deleteSnap(state, action: PayloadAction<string>) {
      state.items = state.items.filter((s) => s.id !== action.payload);
    },
    toggleSnapFavorite(state, action: PayloadAction<string>) {
      const snap = state.items.find((s) => s.id === action.payload);
      if (snap) {
        snap.isFavorite = !snap.isFavorite;
        snap.updatedAt = new Date().toISOString();
      }
    },
    importSnaps(state, action: PayloadAction<SavedSnap[]>) {
      const byId = new Map(state.items.map((s) => [s.id, s]));
      for (const incoming of action.payload) {
        const existing = byId.get(incoming.id);
        if (!existing || incoming.updatedAt >= existing.updatedAt) {
          byId.set(incoming.id, incoming);
        }
      }
      state.items = Array.from(byId.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
    },
    clearAllSnaps(state) {
      state.items = [];
    },
  },
});

export const {
  hydrateSnaps,
  addSnap,
  addManySnaps,
  updateSnap,
  setSnapOcrText,
  deleteSnap,
  toggleSnapFavorite,
  importSnaps,
  clearAllSnaps,
} = snapsSlice.actions;
export default snapsSlice.reducer;
