import type { IconName } from '@core/components/ui';

export type DocCategory = 'ids' | 'receipts' | 'bills' | 'medical' | 'work' | 'other';

export type ScanFilter = 'original' | 'document' | 'bw';

export type PageRotation = 0 | 90 | 180 | 270;

export type DocLayout = 'standard' | 'idCard';

export type PdfQuality = 'small' | 'medium' | 'high';

export type PageAnnotation =
  | {
      id: string;
      type: 'redact';
      /** Normalized coordinates (0..1) relative to page frame */
      x: number;
      y: number;
      width: number;
      height: number;
    }
  | {
      id: string;
      type: 'signature';
      /** Normalized coordinates (0..1) relative to page frame */
      x: number;
      y: number;
      width: number;
      height: number;
      /** Self-contained SVG markup for vector rendering in preview & PDF */
      svgMarkup: string;
    };

export type ScannedPage = {
  id: string;
  uri: string;
  rotation: PageRotation;
  filter: ScanFilter;
  annotations?: PageAnnotation[];
  addedAt: string;
};

export type ScannedDocument = {
  id: string;
  title: string;
  category: DocCategory;
  layout: DocLayout;
  notes?: string;
  ocrText?: string;
  pages: ScannedPage[];
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
};

export type DocCategoryMeta = {
  id: DocCategory;
  label: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  darkTintBg: string;
};

export const DOC_CATEGORIES: DocCategoryMeta[] = [
  {
    id: 'ids',
    label: 'IDs & Cards',
    icon: 'card-account-details-outline',
    tint: '#2563EB',
    tintBg: '#DBEAFE',
    darkTintBg: '#1E3A5F',
  },
  {
    id: 'receipts',
    label: 'Receipts',
    icon: 'receipt-text-outline',
    tint: '#D97706',
    tintBg: '#FEF3C7',
    darkTintBg: '#422F10',
  },
  {
    id: 'bills',
    label: 'Bills & Tax',
    icon: 'file-document-outline',
    tint: '#0F766E',
    tintBg: '#CCFBF1',
    darkTintBg: '#123A38',
  },
  {
    id: 'medical',
    label: 'Medical',
    icon: 'medical-bag',
    tint: '#DC2626',
    tintBg: '#FEE2E2',
    darkTintBg: '#3D1920',
  },
  {
    id: 'work',
    label: 'Work',
    icon: 'briefcase-outline',
    tint: '#4F46E5',
    tintBg: '#E0E7FF',
    darkTintBg: '#27295E',
  },
  {
    id: 'other',
    label: 'Other',
    icon: 'folder-outline',
    tint: '#64748B',
    tintBg: '#E2E8F0',
    darkTintBg: '#1E293B',
  },
];

export const SCAN_FILTERS: { id: ScanFilter; label: string; icon: IconName }[] = [
  { id: 'original', label: 'Original', icon: 'image-outline' },
  { id: 'document', label: 'Crisp Doc', icon: 'auto-fix' },
  { id: 'bw', label: 'B&W', icon: 'contrast-circle' },
];

export const PDF_QUALITY_PRESETS: Record<
  PdfQuality,
  { label: string; subtitle: string; maxWidth: number; jpegQuality: number; approxKbPerPage: number }
> = {
  small: {
    label: 'Small',
    subtitle: 'Portal uploads (<500 KB)',
    maxWidth: 1000,
    jpegQuality: 0.45,
    approxKbPerPage: 120,
  },
  medium: {
    label: 'Medium',
    subtitle: 'Balanced (recommended)',
    maxWidth: 1600,
    jpegQuality: 0.72,
    approxKbPerPage: 280,
  },
  high: {
    label: 'High',
    subtitle: 'Print quality',
    maxWidth: 2400,
    jpegQuality: 0.92,
    approxKbPerPage: 620,
  },
};

export function getDocCategoryMeta(category: DocCategory): DocCategoryMeta {
  return DOC_CATEGORIES.find((c) => c.id === category) ?? DOC_CATEGORIES[DOC_CATEGORIES.length - 1];
}
