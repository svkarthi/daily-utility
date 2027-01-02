import type { IconName } from '@core/components/ui';

export type DocCategory = 'personal' | 'work' | 'other' | 'ids' | 'receipts' | 'bills' | 'medical';

export type ScanFilter = 'original' | 'document' | 'bw';

export type PageRotation = 0 | 90 | 180 | 270;

export type DocLayout = 'standard' | 'idCard';

export type PdfQuality = 'small' | 'medium' | 'high';

export type PdfPageSize = 'a4' | 'letter' | 'fit';

export type ExactPrintPreset =
  | 'none'
  | 'idCardCr80'
  | 'passport4Eu'
  | 'passport8Eu'
  | 'passport4Us';

export type PdfExtraOptions = {
  pageSize?: PdfPageSize;
  showPageNumbers?: boolean;
  watermarkText?: string;
  password?: string;
  exactPrint?: ExactPrintPreset;
};

export type ToneCurvePreset = 'none' | 'sCurve' | 'liftShadows' | 'crispInk';

export type ToneRecipe = {
  blackPoint: number; // 0..100
  whitePoint: number; // 150..255
  gamma: number; // 0.4..2.5
  curvePreset: ToneCurvePreset;
  temperature: number; // -50..50
  tint: number; // -50..50
  autoWhiteBalance: boolean;
  saturation: number; // 0..2
  sharpen: number; // 0..1
  deshadow: number; // 0..1
};

export const DEFAULT_TONE_RECIPE: ToneRecipe = {
  blackPoint: 0,
  whitePoint: 255,
  gamma: 1,
  curvePreset: 'none',
  temperature: 0,
  tint: 0,
  autoWhiteBalance: false,
  saturation: 1,
  sharpen: 0,
  deshadow: 0,
};

export type SavedEditPreset = {
  id: string;
  name: string;
  filter: ScanFilter;
  toneRecipe?: ToneRecipe;
};

export type RestoreOptions = {
  removeBleedThrough: boolean;
  despeckle: boolean;
  preserveWarmPaper: boolean;
  strength: number; // 0..1
};

export type CanvasExpandAspect = 'a4' | 'letter' | 'square';

export type OcrTextBox = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow';

type BoxAnnotationBase = {
  id: string;
  /** Normalized coordinates (0..1) relative to page frame */
  x: number;
  y: number;
  width: number;
  height: number;
  opacity?: number;
};

export type PageAnnotation =
  | (BoxAnnotationBase & { type: 'redact' })
  | (BoxAnnotationBase & { type: 'whiteout' })
  | (BoxAnnotationBase & { type: 'heal' })
  | (BoxAnnotationBase & { type: 'highlight' })
  | (BoxAnnotationBase & {
      type: 'signature';
      /** Self-contained SVG markup for vector rendering in preview & PDF */
      svgMarkup: string;
    })
  | (BoxAnnotationBase & {
      type: 'stamp';
      /** Transparent PNG file URI or data:image/png URL extracted from real ink/stamp photo */
      imageUri: string;
    })
  | (BoxAnnotationBase & {
      type: 'path';
      /** Normalized [x, y] stroke points in [0..1] image space */
      points: [number, number][];
      color: string;
      strokeWidth: number;
    })
  | (BoxAnnotationBase & {
      type: 'shape';
      shape: ShapeKind;
      color: string;
      strokeWidth: number;
      /** Clockwise rotation of a line/arrow within its box (0 = bottom-left → top-right) */
      lineRotation?: PageRotation;
    })
  | (BoxAnnotationBase & {
      type: 'text';
      text: string;
      color: string;
      bgColor?: string;
    });

export type ScannedPage = {
  id: string;
  uri: string;
  rotation: PageRotation;
  filter: ScanFilter;
  annotations?: PageAnnotation[];
  /** Annotation coordinates are normalized to the rendered image bounds. */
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
