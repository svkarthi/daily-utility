import { parseSuiteBackup, serializeSuiteBackup } from '../src/core/backup/suiteBackup';
import {
  addPdfAnnotation,
  addPdfBookmark,
  addPdfFile,
  deletePdfFile,
  default as pdfFilesReducer,
  removePdfAnnotation,
  removePdfBookmark,
  togglePdfFavorite,
  updatePdfMeta,
} from '../src/features/pdfreader/store/pdfFilesSlice';
import {
  filterAndSortPdfs,
  formatFileSize,
  getReadingProgress,
  guessPdfCategory,
  parsePageRange,
} from '../src/features/pdfreader/utils/pdfUtils';

describe('PDF Reader utils & slice', () => {
  it('formats file sizes, guesses categories, and calculates reading progress', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3.00 MB');

    expect(guessPdfCategory('HDFC_Bank_Statement_Dec.pdf')).toBe('bills');
    expect(guessPdfCategory('Clean_Code_Book.pdf')).toBe('books');
    expect(guessPdfCategory('Physics_Exam_Notes.pdf')).toBe('study');
    expect(guessPdfCategory('Resume_2026.pdf')).toBe('work');

    expect(getReadingProgress({ lastPage: 5, pageCount: 20 })).toBe(25);
    expect(getReadingProgress({ lastPage: 1, pageCount: 1 })).toBe(100);
    expect(getReadingProgress({ lastPage: 1, pageCount: 0 })).toBe(0);
  });

  it('parses human page ranges cleanly for PDF Split / Extract', () => {
    expect(parsePageRange('1-3, 5, 8-9', 10)).toEqual([1, 2, 3, 5, 8, 9]);
    expect(parsePageRange('5-2, 2, 99', 6)).toEqual([2, 3, 4, 5]);
    expect(parsePageRange('', 10)).toEqual([]);
  });

  it('manages PDFs, bookmarks, notes, and filtering in Redux slice', () => {
    let state = pdfFilesReducer(undefined, { type: 'init' });
    state = pdfFilesReducer(
      state,
      addPdfFile({
        id: 'pdf-1',
        title: 'Home Loan Agreement',
        fileName: 'loan.pdf',
        fileUri: 'file:///pdf-library/loan.pdf',
        fileSizeBytes: 512000,
        pageCount: 24,
        category: 'bills',
        extractedPreview: 'Interest rate fixed at 8.5 percent per annum',
      }),
    );

    expect(state.items).toHaveLength(1);
    expect(state.items[0].lastPage).toBe(1);

    state = pdfFilesReducer(state, updatePdfMeta({ id: 'pdf-1', lastPage: 12 }));
    expect(state.items[0].lastPage).toBe(12);

    state = pdfFilesReducer(state, togglePdfFavorite('pdf-1'));
    expect(state.items[0].isFavorite).toBe(true);

    state = pdfFilesReducer(
      state,
      addPdfBookmark({ id: 'pdf-1', page: 12, label: 'Prepayment Clause' }),
    );
    expect(state.items[0].bookmarks).toHaveLength(1);

    state = pdfFilesReducer(
      state,
      addPdfAnnotation({
        id: 'pdf-1',
        page: 12,
        kind: 'highlight',
        text: 'Zero foreclosure penalty after 12 months',
        color: '#FDE047',
      }),
    );
    expect(state.items[0].annotations).toHaveLength(1);

    // Search matches bookmark, annotation, and extracted preview
    expect(filterAndSortPdfs(state.items, { query: 'prepayment' })).toHaveLength(1);
    expect(filterAndSortPdfs(state.items, { query: 'foreclosure' })).toHaveLength(1);
    expect(filterAndSortPdfs(state.items, { query: '8.5 percent' })).toHaveLength(1);
    expect(filterAndSortPdfs(state.items, { category: 'favorites' })).toHaveLength(1);
    expect(filterAndSortPdfs(state.items, { category: 'books' })).toHaveLength(0);

    // Backup round-trip includes pdfFiles
    const backupJson = serializeSuiteBackup({
      places: [],
      documents: [],
      snaps: [],
      pdfFiles: state.items,
    });
    const parsed = parseSuiteBackup(backupJson);
    expect(parsed.pdfFiles).toHaveLength(1);
    expect(parsed.pdfFiles[0].bookmarks[0].label).toBe('Prepayment Clause');

    state = pdfFilesReducer(
      state,
      removePdfBookmark({ id: 'pdf-1', bookmarkId: state.items[0].bookmarks[0].id }),
    );
    state = pdfFilesReducer(
      state,
      removePdfAnnotation({ id: 'pdf-1', annotationId: state.items[0].annotations[0].id }),
    );
    expect(state.items[0].bookmarks).toHaveLength(0);
    expect(state.items[0].annotations).toHaveLength(0);

    state = pdfFilesReducer(state, deletePdfFile('pdf-1'));
    expect(state.items).toHaveLength(0);
  });

  it('deduplicates repeated opens of the same PDF while preserving bookmarks and lastPage', () => {
    let state = pdfFilesReducer(undefined, { type: 'init' });
    state = pdfFilesReducer(
      state,
      addPdfFile({
        id: 'pdf-orig',
        title: 'Electricity Bill',
        fileName: 'EB_Dec.pdf',
        fileUri: 'file:///pdf-library/eb-1.pdf',
        fileSizeBytes: 128000,
        pageCount: 4,
        category: 'bills',
      }),
    );
    state = pdfFilesReducer(state, updatePdfMeta({ id: 'pdf-orig', lastPage: 3 }));
    state = pdfFilesReducer(
      state,
      addPdfBookmark({ id: 'pdf-orig', page: 3, label: 'Amount Due' }),
    );

    // Re-opening the same managed file URI preserves bookmarks and lastPage
    state = pdfFilesReducer(
      state,
      addPdfFile({
        id: 'pdf-dup',
        title: 'Electricity Bill',
        fileName: 'eb_dec.pdf',
        fileUri: 'file:///pdf-library/eb-1.pdf',
        fileSizeBytes: 128000,
        pageCount: 4,
        category: 'bills',
      }),
    );

    expect(state.items).toHaveLength(1);
    expect(state.items[0].id).toBe('pdf-orig');
    expect(state.items[0].lastPage).toBe(3);
    expect(state.items[0].bookmarks).toHaveLength(1);

    // A different fileUri with the same fileName and byte size is NOT blindly aliased by the slice
    state = pdfFilesReducer(
      state,
      addPdfFile({
        id: 'pdf-different-same-size',
        title: 'Electricity Bill',
        fileName: 'eb_dec.pdf',
        fileUri: 'file:///pdf-library/eb-2.pdf',
        fileSizeBytes: 128000,
        pageCount: 4,
        category: 'bills',
      }),
    );

    expect(state.items).toHaveLength(2);
  });
});
