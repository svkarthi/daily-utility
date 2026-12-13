import type { IconName } from '@core/components/ui';

export type DocCategory = 'ids' | 'receipts' | 'bills' | 'medical' | 'work' | 'other';

export type ScanFilter = 'original' | 'document' | 'bw';

export type PageRotation = 0 | 90 | 180 | 270;

export type ScannedPage = {
  id: string;
  uri: string;
  rotation: PageRotation;
  filter: ScanFilter;
  addedAt: string;
};

export type ScannedDocument = {
  id: string;
  title: string;
  category: DocCategory;
  notes?: string;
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

export function getDocCategoryMeta(category: DocCategory): DocCategoryMeta {
  return DOC_CATEGORIES.find((c) => c.id === category) ?? DOC_CATEGORIES[DOC_CATEGORIES.length - 1];
}
