import documentsReducer, {
  addDocument,
  clearAllDocuments,
  clearCopiedPage,
  copyPageToClipboard,
  deleteDocument,
  duplicateDocument,
  renameDocument,
  setDocumentOcrText,
  toggleDocumentFavorite,
  updateDocument,
} from '../src/features/scanner/store/documentsSlice';
import type { ScannedPage } from '../src/features/scanner/types';
import {
  buildPdfHtml,
  buildSignatureSvg,
  estimatePdfSizeLabel,
  filterDocuments,
  getCssFilter,
  movePage,
  nextRotation,
  sanitizePdfFilename,
  strokeToSvgPath,
} from '../src/features/scanner/utils/docUtils';

const sampleSigSvg = buildSignatureSvg(
  [{ color: '#1D4ED8', points: [{ x: 10, y: 20 }, { x: 80, y: 45 }] }],
  320,
  150,
);

const samplePages: ScannedPage[] = [
  {
    id: 'pg1',
    uri: 'file:///scans/page1.jpg',
    rotation: 0,
    filter: 'document',
    annotations: [
      { id: 'r1', type: 'redact', x: 0.1, y: 0.2, width: 0.3, height: 0.05 },
      { id: 's1', type: 'signature', x: 0.55, y: 0.78, width: 0.3, height: 0.12, svgMarkup: sampleSigSvg },
    ],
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
  it('adds, updates, attaches OCR text, favorites, deletes, and clears scanned documents', () => {
    let state = documentsReducer(
      undefined,
      addDocument({
        id: 'd1',
        title: '  PAN Card  ',
        category: 'ids',
        layout: 'idCard',
        notes: '  Personal ID  ',
        pages: samplePages,
      }),
    );

    expect(state.items).toHaveLength(1);
    expect(state.items[0].title).toBe('PAN Card');
    expect(state.items[0].layout).toBe('idCard');
    expect(state.items[0].pages).toHaveLength(2);

    state = documentsReducer(
      state,
      setDocumentOcrText({ id: 'd1', ocrText: 'ABCDE1234F INCOME TAX DEPARTMENT' }),
    );
    expect(state.items[0].ocrText).toContain('ABCDE1234F');

    state = documentsReducer(state, toggleDocumentFavorite('d1'));
    expect(state.items[0].isFavorite).toBe(true);

    state = documentsReducer(
      state,
      updateDocument({
        id: 'd1',
        title: 'PAN Card Updated',
        category: 'work',
        pages: [samplePages[0]],
      }),
    );
    expect(state.items[0].title).toBe('PAN Card Updated');
    expect(state.items[0].layout).toBe('idCard');
    expect(state.items[0].ocrText).toContain('ABCDE1234F');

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

describe('docUtils & signature SVG', () => {
  it('rotates, reorders pages, estimates PDF sizes, and builds signature SVG paths', () => {
    expect(nextRotation(0)).toBe(90);
    expect(nextRotation(270)).toBe(0);
    expect(movePage(['a', 'b', 'c'], 1, 'left')).toEqual(['b', 'a', 'c']);
    expect(movePage(['a', 'b', 'c'], 1, 'right')).toEqual(['a', 'c', 'b']);

    expect(sanitizePdfFilename('Car Insurance (2026)!')).toBe('Car_Insurance_2026.pdf');
    expect(estimatePdfSizeLabel(2, 'small')).toBe('~240 KB');
    expect(estimatePdfSizeLabel(2, 'high')).toBe('~1.2 MB');

    expect(strokeToSvgPath([{ x: 5, y: 10 }, { x: 25, y: 30 }])).toBe('M 5.0 10.0 L 25.0 30.0');
    expect(sampleSigSvg).toContain('<svg');
    expect(sampleSigSvg).toContain('#1D4ED8');
  });

  it('builds Standard and ID Card 2-in-1 PDF HTML with baked redactions & signatures', () => {
    const doc = {
      id: 'd1',
      title: 'PAN & Aadhaar',
      category: 'ids' as const,
      layout: 'standard' as const,
      pages: samplePages,
      isFavorite: false,
      createdAt: '2026-12-13T08:00:00.000Z',
      updatedAt: '2026-12-13T08:00:00.000Z',
    };
    const resolved = [
      { page: samplePages[0], dataUri: 'data:image/jpeg;base64,AAA' },
      { page: samplePages[1], dataUri: 'data:image/jpeg;base64,BBB' },
    ];

    const standardHtml = buildPdfHtml(doc, resolved);
    expect(standardHtml).toContain('PAN &amp; Aadhaar');
    expect(standardHtml).toContain(getCssFilter('document'));
    expect(standardHtml).toContain(getCssFilter('bw'));
    expect(standardHtml).toContain('background:#000000');
    expect(standardHtml).toContain('data:image/svg+xml;utf8,');

    const idCardHtml = buildPdfHtml(doc, resolved, 'idCard');
    expect(idCardHtml).toContain('class="page id-sheet"');
    expect(idCardHtml).toContain('>FRONT<');
    expect(idCardHtml).toContain('>BACK<');
    // Both front and back combined into 1 single <section> sheet!
    expect(idCardHtml.match(/<section /g)).toHaveLength(1);

    const stampedHtml = buildPdfHtml(doc, resolved, 'standard', {
      pageSize: 'letter',
      showPageNumbers: true,
      watermarkText: 'FOR KYC ONLY',
    });
    expect(stampedHtml).toContain('size: letter;');
    expect(stampedHtml).toContain('FOR KYC ONLY');
    expect(stampedHtml).toContain('Page 1 of 2');
    expect(stampedHtml).toContain('Page 2 of 2');
  });

  it('filters documents by title, notes, AND extracted OCR text', () => {
    const docs = [
      {
        id: 'd1',
        title: 'Car Insurance',
        category: 'bills' as const,
        layout: 'standard' as const,
        notes: 'Renew next year',
        ocrText: 'Policy Number POL-884422 Tata AIG',
        ocrStale: false,
        pages: samplePages,
        isFavorite: true,
        createdAt: '2026-12-13T08:00:00.000Z',
        updatedAt: '2026-12-13T08:00:00.000Z',
      },
      {
        id: 'd2',
        title: 'Apollo Prescription',
        category: 'medical' as const,
        layout: 'standard' as const,
        pages: [samplePages[0]],
        isFavorite: false,
        createdAt: '2026-12-12T08:00:00.000Z',
        updatedAt: '2026-12-12T08:00:00.000Z',
      },
    ];

    expect(filterDocuments(docs, 'POL-884422', 'all', false)).toHaveLength(1);
    expect(filterDocuments(docs, 'tata aig', 'bills', false)).toHaveLength(1);
    expect(filterDocuments(docs, '', 'medical', false)).toHaveLength(1);
    expect(filterDocuments(docs, '', 'all', true)).toHaveLength(1);
  });

  it('renames, duplicates documents with fresh page IDs, and manages page clipboard', () => {
    let state = documentsReducer(
      undefined,
      addDocument({
        id: 'doc-1',
        title: 'Lease Agreement',
        category: 'personal',
        pages: samplePages,
        isFavorite: true,
      }),
    );

    state = documentsReducer(state, renameDocument({ id: 'doc-1', title: '  Lease 2027  ' }));
    expect(state.items[0].title).toBe('Lease 2027');

    // Empty rename is ignored
    state = documentsReducer(state, renameDocument({ id: 'doc-1', title: '   ' }));
    expect(state.items[0].title).toBe('Lease 2027');

    state = documentsReducer(state, duplicateDocument({ id: 'doc-1', newId: 'doc-copy' }));
    expect(state.items).toHaveLength(2);
    expect(state.items[1]).toMatchObject({
      id: 'doc-copy',
      title: 'Lease 2027 (Copy)',
      isFavorite: false,
    });
    expect(state.items[1].pages).toHaveLength(samplePages.length);
    expect(state.items[1].pages[0].id).not.toBe(samplePages[0].id);

    state = documentsReducer(state, copyPageToClipboard(samplePages[0]));
    expect(state.copiedPage?.uri).toBe(samplePages[0].uri);
    expect(state.copiedPage?.id).not.toBe(samplePages[0].id);

    state = documentsReducer(state, clearCopiedPage());
    expect(state.copiedPage).toBeNull();
  });
});
