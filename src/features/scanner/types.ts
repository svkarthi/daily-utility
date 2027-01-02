import type { IconName } from '@core/components/ui';

export type DocCategory = 'personal' | 'work' | 'other' | 'ids' | 'receipts' | 'bills' | 'medical';

export type ScanFilter = 'original' | 'document' | 'bw';

export type PageRotation = 0 | 90 | 180 | 270;

export type DocLayout = 'standard' | 'idCard';

export type PdfQuality = 'small' | 'medium' | 'high';

export type PdfPageSize = 'a4' | 'letter' | 'fit';

export type PdfExtraOptions = {
  pageSize?: PdfPageSize;
  showPageNumbers?: boolean;
  watermarkText?: string;
  password?: string;
};

type BoxAnnotationBase = {
  id: string;
  /** Normalized coordinates (0..1) relative to page frame */
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PageAnnotation =
  | (BoxAnnotationBase & { type: 'redact' })
  | (BoxAnnotationBase & { type: 'whiteout' })
  | (BoxAnnotationBase & { type: 'highlight' })
  | (BoxAnnotationBase & {
      type: 'signature';
      /** Self-contained SVG markup for vector rendering in preview & PDF */
      svgMarkup: string;
    });

export type ScannedPage = {
  id: string;
  uri: string;
  rotation: PageRotation;
  filter: ScanFilter;
  annotations?: PageAnnotation[];
  /**
   * 'image' means annotation coordinates are normalized to the rendered image bounds (v2.3+).
   * Undefined on older marked scans whose coordinates were relative to the outer canvas frame.
   */
  annotationSpace?: 'image';
  addedAt: string;
};

export type ScannedDocument = {
  id: string;
  title: string;
  category: DocCategory;
  layout: DocLayout;
  notes?: string;
  ocrText?: string;
  /** True when pages were replaced, removed, cropped, or redacted after OCR ran */
  ocrStale?: boolean;
  /** Timestamp of the last content edit (excludes favorite toggling) so starring never invalidates linked PDFs */
  contentUpdatedAt?: string;
  pages: ScannedPage[];
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
};

export function getDocumentContentRevision(doc: ScannedDocument): string {
  return doc.contentUpdatedAt ?? doc.updatedAt;
}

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
    id: 'personal',
    label: 'Personal',
    icon: 'account-outline',
    tint: '#7C3AED',
    tintBg: '#EDE9FE',
    darkTintBg: '#322059',
  },
  {
    id: 'work',
    label: 'Work',
    icon: 'briefcase-outline',
    tint: '#2563EB',
    tintBg: '#DBEAFE',
    darkTintBg: '#1E3A5F',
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
  { id: 'document', label: 'Enhance', icon: 'auto-fix' },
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
