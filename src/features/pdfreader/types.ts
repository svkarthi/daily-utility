import type { IconName } from '@core/components/ui';

export type PdfCategory = 'work' | 'bills' | 'books' | 'study' | 'personal' | 'other';

export type PdfReadingTheme = 'light' | 'sepia' | 'dark';

export type PdfViewMode = 'continuous' | 'single';

export type PdfSortMode = 'recent' | 'name' | 'size' | 'progress';

export type PdfBookmark = {
  id: string;
  page: number;
  label: string;
  createdAt: string;
};

export type PdfAnnotation = {
  id: string;
  page: number;
  kind: 'note' | 'highlight';
  text: string;
  color: string;
  createdAt: string;
};

export type SavedPdf = {
  id: string;
  title: string;
  fileName: string;
  fileUri: string;
  fileSizeBytes: number;
  pageCount: number;
  lastPage: number;
  category: PdfCategory;
  bookmarks: PdfBookmark[];
  annotations: PdfAnnotation[];
  extractedPreview?: string;
  isFavorite: boolean;
  lastOpenedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type PdfCategoryMeta = {
  id: PdfCategory;
  label: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  darkTintBg: string;
};

export const PDF_CATEGORIES: PdfCategoryMeta[] = [
  {
    id: 'work',
    label: 'Work',
    icon: 'briefcase-outline',
    tint: '#2563EB',
    tintBg: '#DBEAFE',
    darkTintBg: '#172554',
  },
  {
    id: 'bills',
    label: 'Bills & Bank',
    icon: 'receipt-text-outline',
    tint: '#059669',
    tintBg: '#D1FAE5',
    darkTintBg: '#064E3B',
  },
  {
    id: 'books',
    label: 'Books',
    icon: 'book-open-page-variant-outline',
    tint: '#7C3AED',
    tintBg: '#EDE9FE',
    darkTintBg: '#2E1065',
  },
  {
    id: 'study',
    label: 'Study',
    icon: 'school-outline',
    tint: '#D97706',
    tintBg: '#FEF3C7',
    darkTintBg: '#451A03',
  },
  {
    id: 'personal',
    label: 'Personal',
    icon: 'account-outline',
    tint: '#DC2626',
    tintBg: '#FEE2E2',
    darkTintBg: '#450A0A',
  },
  {
    id: 'other',
    label: 'Other',
    icon: 'file-pdf-box',
    tint: '#475569',
    tintBg: '#F1F5F9',
    darkTintBg: '#1E293B',
  },
];

export const ANNOTATION_COLORS = [
  { id: 'yellow', hex: '#FDE047', label: 'Yellow' },
  { id: 'green', hex: '#86EFAC', label: 'Green' },
  { id: 'blue', hex: '#93C5FD', label: 'Blue' },
  { id: 'pink', hex: '#F9A8D4', label: 'Pink' },
] as const;

export function getPdfCategoryMeta(id: PdfCategory): PdfCategoryMeta {
  return PDF_CATEGORIES.find((c) => c.id === id) ?? PDF_CATEGORIES[PDF_CATEGORIES.length - 1];
}
