import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { PlaceCategory, SavedPlace } from '../types';

export type PlacesState = {
  items: SavedPlace[];
  hydrated: boolean;
  storageEngine: 'sqlite' | 'localStorage' | 'memory';
};

const initialState: PlacesState = {
  items: [],
  hydrated: false,
  storageEngine: 'sqlite',
};

export type AddPlaceInput = {
  id?: string;
  name: string;
  category: PlaceCategory;
  person?: string;
  address: string;
  notes?: string;
  photoUri?: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  isFavorite?: boolean;
};

export type UpdatePlaceInput = {
  id: string;
  name: string;
  category: PlaceCategory;
  person?: string;
  address: string;
  notes?: string;
  photoUri?: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
};

function generateId(): string {
  return `place_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

const placesSlice = createSlice({
  name: 'places',
  initialState,
  reducers: {
    hydratePlaces(
      state,
      action: PayloadAction<{
        items: SavedPlace[];
        engine: 'sqlite' | 'localStorage' | 'memory';
      }>,
    ) {
      state.items = action.payload.items;
      state.storageEngine = action.payload.engine;
      state.hydrated = true;
    },
    addPlace(state, action: PayloadAction<AddPlaceInput>) {
      const now = new Date().toISOString();
      const input = action.payload;
      if (input.id) {
        const existingIdx = state.items.findIndex((p) => p.id === input.id);
        if (existingIdx !== -1) {
          state.items[existingIdx] = {
            ...state.items[existingIdx],
            name: input.name.trim(),
            category: input.category,
            person: input.person?.trim() || undefined,
            address: input.address.trim(),
            notes: input.notes?.trim() || undefined,
            photoUri: input.photoUri || undefined,
            latitude: input.latitude,
            longitude: input.longitude,
            accuracyMeters: input.accuracyMeters,
            updatedAt: now,
          };
          return;
        }
      }
      const newPlace: SavedPlace = {
        id: input.id ?? generateId(),
        name: input.name.trim(),
        category: input.category,
        person: input.person?.trim() || undefined,
        address: input.address.trim(),
        notes: input.notes?.trim() || undefined,
        photoUri: input.photoUri || undefined,
        latitude: input.latitude,
        longitude: input.longitude,
        accuracyMeters: input.accuracyMeters,
        isFavorite: input.isFavorite ?? false,
        visitCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      state.items.unshift(newPlace);
    },
    updatePlace(state, action: PayloadAction<UpdatePlaceInput>) {
      const idx = state.items.findIndex((p) => p.id === action.payload.id);
      if (idx === -1) return;
      const existing = state.items[idx];
      state.items[idx] = {
        ...existing,
        name: action.payload.name.trim(),
        category: action.payload.category,
        person: action.payload.person?.trim() || undefined,
        address: action.payload.address.trim(),
        notes: action.payload.notes?.trim() || undefined,
        photoUri: action.payload.photoUri,
        latitude: action.payload.latitude,
        longitude: action.payload.longitude,
        accuracyMeters: action.payload.accuracyMeters,
        updatedAt: new Date().toISOString(),
      };
    },
    deletePlace(state, action: PayloadAction<string>) {
      state.items = state.items.filter((p) => p.id !== action.payload);
    },
    toggleFavorite(state, action: PayloadAction<string>) {
      const place = state.items.find((p) => p.id === action.payload);
      if (place) {
        place.isFavorite = !place.isFavorite;
        place.updatedAt = new Date().toISOString();
      }
    },
    recordVisit(state, action: PayloadAction<string>) {
      const place = state.items.find((p) => p.id === action.payload);
      if (place) {
        place.visitCount = (place.visitCount ?? 0) + 1;
        place.lastVisitedAt = new Date().toISOString();
        place.updatedAt = place.lastVisitedAt;
      }
    },
    importPlaces(state, action: PayloadAction<SavedPlace[]>) {
      const byId = new Map(state.items.map((p) => [p.id, p]));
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
    replaceAllPlaces(state, action: PayloadAction<SavedPlace[]>) {
      state.items = [...action.payload].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
    },
    clearAllPlaces(state) {
      state.items = [];
    },
  },
});

export const {
  hydratePlaces,
  addPlace,
  updatePlace,
  deletePlace,
  toggleFavorite,
  recordVisit,
  importPlaces,
  replaceAllPlaces,
  clearAllPlaces,
} = placesSlice.actions;
export default placesSlice.reducer;
