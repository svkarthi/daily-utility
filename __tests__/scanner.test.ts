import documentsReducer, {
  addDocument,
  clearAllDocuments,
  deleteDocument,
  toggleDocumentFavorite,
  updateDocument,
} from '../src/features/scanner/store/documentsSlice';
import type { ScannedPage } from '../src/features/scanner/types';
import {
  buildPdfHtml,
  filterDocuments,
  getCssFilter,
  movePage,
  nextRotation,
  sanitizePdfFilename,
} from '../src/features/scanner/utils/docUtils';

const samplePages: ScannedPage[] = [
  {
    id: 'pg1',
    uri: 'file:///scans/page1.jpg',
    rotation: 0,
    filter: 'document',
    addedAt: '2026-12-13T08:00:00.000Z',
  },
  {
    id: 'pg2',
    uri: 'file:///scans/page2.jpg',
    rotation: 90,
    filter: 'bw',
    addedAt: '2026-12-13T08:01:00.000Z',
  },
];

describe('documentsSlice', () => {
  it('adds, updates, favorites, deletes, and clears scanned documents', () => {
    let state = documentsReducer(
      undefined,
      addDocument({
        id: 'd1',
        title: '  Car Insurance 2026  ',
        category: 'bills',
        notes: '  Policy #9988  ',
        pages: samplePages,
      }),
    );

    expect(state.items).toHaveLength(1);
    expect(state.items[0].title).toBe('Car Insurance 2026');
    expect(state.items[0].pages).toHaveLength(2);

    state = documentsReducer(state, toggleDocumentFavorite('d1'));
    expect(state.items[0].isFavorite).toBe(true);

    state = documentsReducer(
      state,
      updateDocument({
        id: 'd1',
        title: 'Car Insurance Renewed',
        category: 'work',
        pages: [samplePages[0]],
      }),
    );
    expect(state.items[0].title).toBe('Car Insurance Renewed');
    expect(state.items[0].pages).toHaveLength(1);

    state = documentsReducer(state, deleteDocument('d1'));
    expect(state.items).toHaveLength(0);

    state = documentsReducer(
      state,
      addDocument({ id: 'd2', title: 'Receipt', category: 'receipts', pages: samplePages }),
    );
    state = documentsReducer(state, clearAllDocuments());
    expect(state.items).toHaveLength(0);
  });
});

describe('docUtils', () => {
  it('rotates, reorders pages, and sanitizes PDF filenames', () => {
    expect(nextRotation(0)).toBe(90);
    expect(nextRotation(270)).toBe(0);
    expect(movePage(['a', 'b', 'c'], 1, 'left')).toEqual(['b', 'a', 'c']);
    expect(movePage(['a', 'b', 'c'], 1, 'right')).toEqual(['a', 'c', 'b']);
    expect(movePage(['a', 'b'], 0, 'left')).toEqual(['a', 'b']);

    expect(sanitizePdfFilename('Car Insurance (2026)!')).toBe('Car_Insurance_2026.pdf');
    expect(sanitizePdfFilename('   ')).toBe('Scanned_Document.pdf');
  });

  it('builds watermark-free multi-page A4 PDF HTML with filters & rotations', () => {
    const html = buildPdfHtml(
      {
        id: 'd1',
        title: 'PAN & Aadhaar',
        category: 'ids',
        pages: samplePages,
        isFavorite: false,
        createdAt: '2026-12-13T08:00:00.000Z',
        updatedAt: '2026-12-13T08:00:00.000Z',
      },
      [
        { page: samplePages[0], dataUri: 'data:image/jpeg;base64,AAA' },
        { page: samplePages[1], dataUri: 'data:image/jpeg;base64,BBB' },
      ],
    );

    expect(html).toContain('PAN &amp; Aadhaar');
    expect(html).toContain(getCssFilter('document'));
    expect(html).toContain(getCssFilter('bw'));
    expect(html).toContain('rotate(90deg)');
    expect(html).toContain('data:image/jpeg;base64,AAA');
    expect(html).toContain('data:image/jpeg;base64,BBB');
  });

  it('filters documents by query, category, and favorites', () => {
    const docs = [
      {
        id: 'd1',
        title: 'Car Insurance',
        category: 'bills' as const,
        notes: 'Policy 123',
        pages: samplePages,
        isFavorite: true,
        createdAt: '2026-12-13T08:00:00.000Z',
        updatedAt: '2026-12-13T08:00:00.000Z',
      },
      {
        id: 'd2',
        title: 'Apollo Prescription',
        category: 'medical' as const,
        pages: [samplePages[0]],
        isFavorite: false,
        createdAt: '2026-12-12T08:00:00.000Z',
        updatedAt: '2026-12-12T08:00:00.000Z',
      },
    ];

    expect(filterDocuments(docs, 'policy', 'all', false)).toHaveLength(1);
    expect(filterDocuments(docs, '', 'medical', false)).toHaveLength(1);
    expect(filterDocuments(docs, '', 'all', true)).toHaveLength(1);
  });
});
