import type { PdfCategory, PdfSortMode, SavedPdf } from '../types';

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
}

export function getReadingProgress(pdf: Pick<SavedPdf, 'lastPage' | 'pageCount'>): number {
  if (!pdf.pageCount || pdf.pageCount <= 0) return 0;
  const clamped = Math.max(1, Math.min(pdf.lastPage || 1, pdf.pageCount));
  if (pdf.pageCount === 1) return 100;
  return Math.round((clamped / pdf.pageCount) * 100);
}

export function stripPdfExtension(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '').trim() || 'Untitled PDF';
}

export function guessPdfCategory(titleOrName: string): PdfCategory {
  const lower = titleOrName.toLowerCase();
  if (/statement|invoice|bill|receipt|tax|gst|salary|payslip|bank|insurance/.test(lower)) {
    return 'bills';
  }
  if (/book|novel|ebook|chapter|story|guide/.test(lower)) {
    return 'books';
  }
  if (/notes|lecture|exam|syllabus|assignment|course|study|thesis|paper/.test(lower)) {
    return 'study';
  }
  if (/resume|cv|contract|proposal|report|presentation|deck|memo|offer/.test(lower)) {
    return 'work';
  }
  if (/ticket|boarding|passport|aadhaar|pan|id|license|medical|prescription/.test(lower)) {
    return 'personal';
  }
  return 'other';
}

export function filterAndSortPdfs(
  items: SavedPdf[],
  opts: {
    query?: string;
    category?: PdfCategory | 'all' | 'favorites';
    sortBy?: PdfSortMode;
  },
): SavedPdf[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  const cat = opts.category ?? 'all';
  const sortBy = opts.sortBy ?? 'recent';

  const filtered = items.filter((pdf) => {
    if (cat === 'favorites' && !pdf.isFavorite) return false;
    if (cat !== 'all' && cat !== 'favorites' && pdf.category !== cat) return false;
    if (!q) return true;

    const haystacks = [
      pdf.title,
      pdf.fileName,
      pdf.category,
      pdf.extractedPreview ?? '',
      ...pdf.bookmarks.map((b) => b.label),
      ...pdf.annotations.map((a) => a.text),
    ];
    return haystacks.some((h) => h.toLowerCase().includes(q));
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === 'name') {
      return a.title.localeCompare(b.title);
    }
    if (sortBy === 'size') {
      return (b.fileSizeBytes || 0) - (a.fileSizeBytes || 0);
    }
    if (sortBy === 'progress') {
      return getReadingProgress(b) - getReadingProgress(a);
    }
    return (b.lastOpenedAt || b.updatedAt).localeCompare(a.lastOpenedAt || a.updatedAt);
  });
}

/**
 * Parses a human page-range expression like "1-3, 5, 8-10" into sorted, unique 1-based page numbers.
 */
export function parsePageRange(input: string, maxPages: number): number[] {
  if (!input.trim() || maxPages <= 0) return [];
  const pages = new Set<number>();
  const parts = input.split(',');

  for (const raw of parts) {
    const token = raw.trim();
    if (!token) continue;
    const rangeMatch = token.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const rawA = parseInt(rangeMatch[1], 10);
      const rawB = parseInt(rangeMatch[2], 10);
      const rawLo = Math.min(rawA, rawB);
      const rawHi = Math.max(rawA, rawB);
      // Reject wholly out-of-bounds ranges (e.g. "0-0" or "8-10" on a 3-page PDF)
      if (rawHi < 1 || rawLo > maxPages) continue;
      const lo = Math.max(1, rawLo);
      const hi = Math.min(maxPages, rawHi);
      for (let p = lo; p <= hi; p++) {
        pages.add(p);
      }
    } else if (/^\d+$/.test(token)) {
      const p = parseInt(token, 10);
      if (p >= 1 && p <= maxPages) {
        pages.add(p);
      }
    }
  }

  return Array.from(pages).sort((a, b) => a - b);
}
