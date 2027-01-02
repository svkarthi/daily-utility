import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { DocCategory, DocLayout, ScannedDocument, ScannedPage } from '../types';

export type DocumentsState = {
  items: ScannedDocument[];
  hydrated: boolean;
  storageEngine: 'sqlite' | 'localStorage' | 'memory';
  /** Transient in-memory page clipboard for Copy / Paste across scans */
  copiedPage?: ScannedPage | null;
};

const initialState: DocumentsState = {
  items: [],
  hydrated: false,
  storageEngine: 'sqlite',
  copiedPage: null,
};

export type AddDocumentInput = {
  id?: string;
  title: string;
  category: DocCategory;
  layout?: DocLayout;
  notes?: string;
  ocrText?: string;
  ocrStale?: boolean;
  pages: ScannedPage[];
  isFavorite?: boolean;
};

export type UpdateDocumentInput = {
  id: string;
  title: string;
  category: DocCategory;
  layout?: DocLayout;
  notes?: string;
  ocrText?: string;
  ocrStale?: boolean;
  pages: ScannedPage[];
};

// Linked PDFs compare this revision even if two edits land in the same millisecond.
function nextDocumentTimestamp(previous: string): string {
  const last = Date.parse(previous);
  return new Date(last >= Date.now() && last < 8640000000000000 ? last + 1 : Date.now()).toISOString();
}

function generateDocId(): string {
  return `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function cloneScannedPage(page: ScannedPage): ScannedPage {
  return {
    ...page,
    id: `page_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    annotations: page.annotations
      ? page.annotations.map((ann) => ({
          ...ann,
          id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        }))
      : undefined,
    addedAt: new Date().toISOString(),
  };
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
      state.items = action.payload.items.map((d) => ({
        ...d,
        layout: d.layout === 'idCard' ? 'idCard' : 'standard',
      }));
      state.storageEngine = action.payload.engine;
      state.hydrated = true;
    },
    addDocument(state, action: PayloadAction<AddDocumentInput>) {
      const now = new Date().toISOString();
      const input = action.payload;
      if (input.id) {
        const existingIdx = state.items.findIndex((d) => d.id === input.id);
        if (existingIdx !== -1) {
          state.items[existingIdx] = {
            ...state.items[existingIdx],
            title: input.title.trim(),
            category: input.category,
            layout: input.layout ?? state.items[existingIdx].layout ?? 'standard',
            notes: input.notes?.trim() || undefined,
            ocrText:
              input.ocrText !== undefined
                ? input.ocrText.trim() || undefined
                : state.items[existingIdx].ocrText,
            ocrStale:
              input.ocrStale !== undefined
                ? input.ocrStale
                : state.items[existingIdx].ocrStale,
            pages: input.pages,
            contentUpdatedAt: nextDocumentTimestamp(
              state.items[existingIdx].contentUpdatedAt ?? state.items[existingIdx].updatedAt,
            ),
            updatedAt: nextDocumentTimestamp(state.items[existingIdx].updatedAt),
          };
          return;
        }
      }
      const doc: ScannedDocument = {
        id: input.id ?? generateDocId(),
        title: input.title.trim(),
        category: input.category,
        layout: input.layout ?? 'standard',
        notes: input.notes?.trim() || undefined,
        ocrText: input.ocrText?.trim() || undefined,
        ocrStale: input.ocrStale,
        contentUpdatedAt: now,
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
      const nextTs = nextDocumentTimestamp(existing.updatedAt);
      state.items[idx] = {
        ...existing,
        title: action.payload.title.trim(),
        category: action.payload.category,
        layout: action.payload.layout ?? existing.layout ?? 'standard',
        notes: action.payload.notes?.trim() || undefined,
        ocrText:
          action.payload.ocrText !== undefined
            ? action.payload.ocrText.trim() || undefined
            : existing.ocrText,
        ocrStale:
          action.payload.ocrStale !== undefined
            ? action.payload.ocrStale
            : existing.ocrStale,
        contentUpdatedAt: nextTs,
        pages: action.payload.pages,
        updatedAt: nextTs,
      };
    },
    setDocumentOcrText(state, action: PayloadAction<{ id: string; ocrText: string }>) {
      const doc = state.items.find((d) => d.id === action.payload.id);
      if (doc) {
        const nextTs = nextDocumentTimestamp(doc.updatedAt);
        const cleaned = action.payload.ocrText.trim() || undefined;
        doc.ocrText = cleaned;
        doc.ocrStale = cleaned ? false : undefined;
        doc.contentUpdatedAt = nextTs;
        doc.updatedAt = nextTs;
      }
    },
    renameDocument(state, action: PayloadAction<{ id: string; title: string }>) {
      const nextTitle = action.payload.title.trim();
      if (!nextTitle) return;
      const doc = state.items.find((d) => d.id === action.payload.id);
      if (doc) {
        const nextTs = nextDocumentTimestamp(doc.updatedAt);
        doc.title = nextTitle;
        doc.contentUpdatedAt = nextTs;
        doc.updatedAt = nextTs;
      }
    },
    duplicateDocument(
      state,
      action: PayloadAction<{ id: string; newId?: string } | string>,
    ) {
      const sourceId = typeof action.payload === 'string' ? action.payload : action.payload.id;
      const newId =
        typeof action.payload === 'string' ? generateDocId() : action.payload.newId ?? generateDocId();
      const idx = state.items.findIndex((d) => d.id === sourceId);
      if (idx === -1) return;
      const src = state.items[idx];
      const now = new Date().toISOString();
      const copy: ScannedDocument = {
        ...src,
        id: newId,
        title: `${src.title} (Copy)`,
        pages: src.pages.map(cloneScannedPage),
        isFavorite: false,
        contentUpdatedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      state.items.splice(idx + 1, 0, copy);
    },
    copyPageToClipboard(state, action: PayloadAction<ScannedPage>) {
      state.copiedPage = cloneScannedPage(action.payload);
    },
    clearCopiedPage(state) {
      state.copiedPage = null;
    },
    deleteDocument(state, action: PayloadAction<string>) {
      state.items = state.items.filter((d) => d.id !== action.payload);
    },
    toggleDocumentFavorite(state, action: PayloadAction<string>) {
      const doc = state.items.find((d) => d.id === action.payload);
      if (doc) {
        // Lock contentUpdatedAt so starring/unstarring never invalidates linked PDFs
        if (!doc.contentUpdatedAt) {
          doc.contentUpdatedAt = doc.updatedAt;
        }
        doc.isFavorite = !doc.isFavorite;
        doc.updatedAt = nextDocumentTimestamp(doc.updatedAt);
      }
    },
    importDocuments(state, action: PayloadAction<ScannedDocument[]>) {
      const byId = new Map(state.items.map((d) => [d.id, d]));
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
    clearAllDocuments(state) {
      state.items = [];
      state.copiedPage = null;
    },
  },
});

export const {
  hydrateDocuments,
  addDocument,
  updateDocument,
  setDocumentOcrText,
  renameDocument,
  duplicateDocument,
  copyPageToClipboard,
  clearCopiedPage,
  deleteDocument,
  toggleDocumentFavorite,
  importDocuments,
  clearAllDocuments,
} = documentsSlice.actions;
export default documentsSlice.reducer;
