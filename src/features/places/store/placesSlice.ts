import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { PlaceCategory, SavedPlace } from '../types';

export type PlacesState = {
  items: SavedPlace[];
};

const initialState: PlacesState = {
  items: [],
};

export type AddPlaceInput = {
  id?: string;
  name: string;
  category: PlaceCategory;
  person?: string;
  address: string;
  notes?: string;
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
    addPlace(state, action: PayloadAction<AddPlaceInput>) {
      const now = new Date().toISOString();
      const input = action.payload;
      const newPlace: SavedPlace = {
        id: input.id ?? generateId(),
        name: input.name.trim(),
        category: input.category,
        person: input.person?.trim() || undefined,
        address: input.address.trim(),
        notes: input.notes?.trim() || undefined,
        latitude: input.latitude,
        longitude: input.longitude,
        accuracyMeters: input.accuracyMeters,
        isFavorite: input.isFavorite ?? false,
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
    clearAllPlaces(state) {
      state.items = [];
    },
  },
});

export const { addPlace, updatePlace, deletePlace, toggleFavorite, clearAllPlaces } = placesSlice.actions;
export default placesSlice.reducer;
