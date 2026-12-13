import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { DocCategory, ScannedDocument, ScannedPage } from '../types';

export type DocumentsState = {
  items: ScannedDocument[];
  hydrated: boolean;
  storageEngine: 'sqlite' | 'localStorage' | 'memory';
};

const initialState: DocumentsState = {
  items: [],
  hydrated: false,
  storageEngine: 'sqlite',
};

export type AddDocumentInput = {
  id?: string;
  title: string;
  category: DocCategory;
  notes?: string;
  pages: ScannedPage[];
  isFavorite?: boolean;
};

export type UpdateDocumentInput = {
  id: string;
  title: string;
  category: DocCategory;
  notes?: string;
  pages: ScannedPage[];
};

function generateDocId(): string {
  return `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

const documentsSlice = createSlice({
  name: 'documents',
  initialState,
  reducers: {
    hydrateDocuments(
      state,
      action: PayloadAction<{
        items: ScannedDocument[];
        engine: 'sqlite' | 'localStorage' | 'memory';
      }>,
    ) {
      state.items = action.payload.items;
      state.storageEngine = action.payload.engine;
      state.hydrated = true;
    },
    addDocument(state, action: PayloadAction<AddDocumentInput>) {
      const now = new Date().toISOString();
      const input = action.payload;
      const doc: ScannedDocument = {
        id: input.id ?? generateDocId(),
        title: input.title.trim(),
        category: input.category,
        notes: input.notes?.trim() || undefined,
        pages: input.pages,
        isFavorite: input.isFavorite ?? false,
        createdAt: now,
        updatedAt: now,
      };
      state.items.unshift(doc);
    },
    updateDocument(state, action: PayloadAction<UpdateDocumentInput>) {
      const idx = state.items.findIndex((d) => d.id === action.payload.id);
      if (idx === -1) return;
      const existing = state.items[idx];
      state.items[idx] = {
        ...existing,
        title: action.payload.title.trim(),
        category: action.payload.category,
        notes: action.payload.notes?.trim() || undefined,
        pages: action.payload.pages,
        updatedAt: new Date().toISOString(),
      };
    },
    deleteDocument(state, action: PayloadAction<string>) {
      state.items = state.items.filter((d) => d.id !== action.payload);
    },
    toggleDocumentFavorite(state, action: PayloadAction<string>) {
      const doc = state.items.find((d) => d.id === action.payload);
      if (doc) {
        doc.isFavorite = !doc.isFavorite;
        doc.updatedAt = new Date().toISOString();
      }
    },
    clearAllDocuments(state) {
      state.items = [];
    },
  },
});

export const {
  hydrateDocuments,
  addDocument,
  updateDocument,
  deleteDocument,
  toggleDocumentFavorite,
  clearAllDocuments,
} = documentsSlice.actions;
export default documentsSlice.reducer;
