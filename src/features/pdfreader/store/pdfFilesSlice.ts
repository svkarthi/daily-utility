import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { StorageEngine } from '@core/storage/types';
import type {
  PdfAnnotation,
  PdfBookmark,
  PdfCategory,
  SavedPdf,
} from '../types';

export type PdfFilesState = {
  items: SavedPdf[];
  hydrated: boolean;
  storageEngine: StorageEngine | 'pending';
};

const initialState: PdfFilesState = {
  items: [],
  hydrated: false,
  storageEngine: 'pending',
};

export type AddPdfPayload = {
  id?: string;
  title: string;
  fileName: string;
  fileUri: string;
  fileSizeBytes: number;
  pageCount?: number;
  category: PdfCategory;
  extractedPreview?: string;
  sourceScanUpdatedAt?: string;
  /** True for freshly generated outputs (Merge, Split, Sign) so they never alias an existing file by name+size */
  allowDuplicate?: boolean;
};

export type UpdatePdfMetaPayload = {
  id: string;
  title?: string;
  category?: PdfCategory;
  pageCount?: number;
  lastPage?: number;
  extractedPreview?: string;
};

export function findMatchingPdf(
  items: SavedPdf[],
  candidate: {
    id?: string;
    fileUri?: string;
    fileName?: string;
    fileSizeBytes?: number;
    allowDuplicate?: boolean;
  },
): SavedPdf | undefined {
  const cleanId = candidate.id?.trim();
  if (cleanId) {
    const byId = items.find((p) => p.id === cleanId);
    if (byId) return byId;
    if (cleanId.startsWith('scan_pdf_')) return undefined;
  }
  // A user import must never alias a scanner-managed copy by name or size.
  items = items.filter((pdf) => !pdf.id.startsWith('scan_pdf_'));
  const cleanUri = candidate.fileUri?.trim();
  if (cleanUri) {
    const byUri = items.find((p) => p.fileUri === cleanUri);
    if (byUri) return byUri;
  }
  if (candidate.allowDuplicate) return undefined;
  const cleanName = candidate.fileName?.trim().toLowerCase();
  const size = candidate.fileSizeBytes ?? 0;
  if (cleanName && size > 0) {
    return items.find(
      (p) => p.fileName.trim().toLowerCase() === cleanName && p.fileSizeBytes === size,
    );
  }
  return undefined;
}

const pdfFilesSlice = createSlice({
  name: 'pdfFiles',
  initialState,
  reducers: {
    hydratePdfFiles(
      state,
      action: PayloadAction<{ items: SavedPdf[]; engine: StorageEngine }>,
    ) {
      state.items = action.payload.items;
      state.hydrated = true;
      state.storageEngine = action.payload.engine;
    },

    addPdfFile(state, action: PayloadAction<AddPdfPayload>) {
      const now = new Date().toISOString();
      const existing = findMatchingPdf(state.items, action.payload);
      if (existing) {
        if (action.payload.title?.trim()) existing.title = action.payload.title.trim();
        if (action.payload.fileName?.trim()) existing.fileName = action.payload.fileName.trim();
        if (existing.id.startsWith('scan_pdf_')) {
          existing.sourceScanUpdatedAt = action.payload.sourceScanUpdatedAt;
        }
        if (action.payload.fileUri) existing.fileUri = action.payload.fileUri;
        if (action.payload.fileSizeBytes > 0) existing.fileSizeBytes = action.payload.fileSizeBytes;
        if (action.payload.pageCount && action.payload.pageCount > 0) {
          existing.pageCount = action.payload.pageCount;
        }
        // Explicitly allow clearing obsolete extractedPreview when caller passes extractedPreview: undefined
        if ('extractedPreview' in action.payload) {
          existing.extractedPreview = action.payload.extractedPreview?.trim() || undefined;
        }
        existing.lastOpenedAt = now;
        existing.updatedAt = now;
        const idx = state.items.findIndex((p) => p.id === existing.id);
        if (idx > 0) {
          const [moved] = state.items.splice(idx, 1);
          state.items.unshift(moved);
        }
        return;
      }

      const pdf: SavedPdf = {
        id:
          action.payload.id?.trim() ||
          `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title: action.payload.title.trim() || 'Untitled PDF',
        fileName: action.payload.fileName.trim() || 'document.pdf',
        fileUri: action.payload.fileUri,
        fileSizeBytes: action.payload.fileSizeBytes || 0,
        pageCount: Math.max(0, action.payload.pageCount ?? 0),
        lastPage: 1,
        category: action.payload.category,
        bookmarks: [],
        annotations: [],
        sourceScanUpdatedAt: action.payload.sourceScanUpdatedAt,
        extractedPreview: action.payload.extractedPreview?.trim() || undefined,
        isFavorite: false,
        lastOpenedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      state.items.unshift(pdf);
    },

    updatePdfMeta(state, action: PayloadAction<UpdatePdfMetaPayload>) {
      const target = state.items.find((p) => p.id === action.payload.id);
      if (!target) return;
      const now = new Date().toISOString();
      if (action.payload.title !== undefined) {
        target.title = action.payload.title.trim() || target.title;
      }
      if (action.payload.category !== undefined) {
        target.category = action.payload.category;
      }
      if (action.payload.pageCount !== undefined && action.payload.pageCount > 0) {
        target.pageCount = action.payload.pageCount;
      }
      if (action.payload.lastPage !== undefined && action.payload.lastPage >= 1) {
        target.lastPage = action.payload.lastPage;
        target.lastOpenedAt = now;
      }
      if (action.payload.extractedPreview !== undefined) {
        target.extractedPreview = action.payload.extractedPreview.trim() || undefined;
      }
      target.updatedAt = now;
    },

    recordPdfOpened(state, action: PayloadAction<string>) {
      const target = state.items.find((p) => p.id === action.payload);
      if (!target) return;
      const now = new Date().toISOString();
      target.lastOpenedAt = now;
      target.updatedAt = now;
    },

    togglePdfFavorite(state, action: PayloadAction<string>) {
      const target = state.items.find((p) => p.id === action.payload);
      if (!target) return;
      target.isFavorite = !target.isFavorite;
      target.updatedAt = new Date().toISOString();
    },

    addPdfBookmark(
      state,
      action: PayloadAction<{ id: string; page: number; label: string }>,
    ) {
      const target = state.items.find((p) => p.id === action.payload.id);
      if (!target) return;
      const existingIdx = target.bookmarks.findIndex((b) => b.page === action.payload.page);
      const now = new Date().toISOString();
      const bm: PdfBookmark = {
        id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        page: action.payload.page,
        label: action.payload.label.trim() || `Page ${action.payload.page}`,
        createdAt: now,
      };
      if (existingIdx >= 0) {
        target.bookmarks[existingIdx] = bm;
      } else {
        target.bookmarks.push(bm);
        target.bookmarks.sort((a, b) => a.page - b.page);
      }
      target.updatedAt = now;
    },

    removePdfBookmark(
      state,
      action: PayloadAction<{ id: string; bookmarkId: string }>,
    ) {
      const target = state.items.find((p) => p.id === action.payload.id);
      if (!target) return;
      target.bookmarks = target.bookmarks.filter((b) => b.id !== action.payload.bookmarkId);
      target.updatedAt = new Date().toISOString();
    },

    addPdfAnnotation(
      state,
      action: PayloadAction<{
        id: string;
        page: number;
        kind: 'note' | 'highlight';
        text: string;
        color: string;
      }>,
    ) {
      const target = state.items.find((p) => p.id === action.payload.id);
      if (!target) return;
      const text = action.payload.text.trim();
      if (!text) return;
      const now = new Date().toISOString();
      const ann: PdfAnnotation = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        page: action.payload.page,
        kind: action.payload.kind,
        text,
        color: action.payload.color,
        createdAt: now,
      };
      target.annotations.unshift(ann);
      target.updatedAt = now;
    },

    removePdfAnnotation(
      state,
      action: PayloadAction<{ id: string; annotationId: string }>,
    ) {
      const target = state.items.find((p) => p.id === action.payload.id);
      if (!target) return;
      target.annotations = target.annotations.filter(
        (a) => a.id !== action.payload.annotationId,
      );
      target.updatedAt = new Date().toISOString();
    },

    deletePdfFile(state, action: PayloadAction<string>) {
      state.items = state.items.filter((p) => p.id !== action.payload);
    },

    importPdfFiles(state, action: PayloadAction<SavedPdf[]>) {
      const byId = new Map<string, SavedPdf>();
      for (const existing of state.items) {
        byId.set(existing.id, existing);
      }
      for (const incoming of action.payload) {
        const existing = byId.get(incoming.id);
        if (!existing) {
          byId.set(incoming.id, incoming);
          continue;
        }
        // Preserve newer local edits (reading progress, bookmarks, annotations) when importing an older backup.
        const existingTime = existing.updatedAt || existing.lastOpenedAt || '';
        const incomingTime = incoming.updatedAt || incoming.lastOpenedAt || '';
        const newer = existingTime >= incomingTime ? existing : incoming;
        const older = newer === existing ? incoming : existing;

        const bookmarkPages = new Set(newer.bookmarks.map((b) => b.page));
        const mergedBookmarks = [
          ...newer.bookmarks,
          ...older.bookmarks.filter((b) => !bookmarkPages.has(b.page)),
        ].sort((a, b) => a.page - b.page);

        const annotationIds = new Set(newer.annotations.map((a) => a.id));
        const mergedAnnotations = [
          ...newer.annotations,
          ...older.annotations.filter((a) => !annotationIds.has(a.id)),
        ];

        byId.set(incoming.id, {
          ...newer,
          bookmarks: mergedBookmarks,
          annotations: mergedAnnotations,
        });
      }
      state.items = Array.from(byId.values()).sort((a, b) =>
        (b.lastOpenedAt || b.updatedAt).localeCompare(a.lastOpenedAt || a.updatedAt),
      );
    },

    clearAllPdfFiles(state) {
      state.items = [];
    },
  },
});

export const {
  hydratePdfFiles,
  addPdfFile,
  updatePdfMeta,
  recordPdfOpened,
  togglePdfFavorite,
  addPdfBookmark,
  removePdfBookmark,
  addPdfAnnotation,
  removePdfAnnotation,
  deletePdfFile,
  importPdfFiles,
  clearAllPdfFiles,
} = pdfFilesSlice.actions;

export default pdfFilesSlice.reducer;
