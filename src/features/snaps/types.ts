import type { IconName } from '@core/components/ui';

export type SnapCollection =
  | 'payments'
  | 'tickets'
  | 'ideas'
  | 'shopping'
  | 'info'
  | 'memories'
  | 'other';

export type SavedSnap = {
  id: string;
  title: string;
  collection: SnapCollection;
  imageUri: string;
  caption?: string;
  tags: string[];
  ocrText?: string;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
};

export type SnapCollectionMeta = {
  id: SnapCollection;
  label: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  darkTintBg: string;
};

export const SNAP_COLLECTIONS: SnapCollectionMeta[] = [
  {
    id: 'payments',
    label: 'Payments & UPI',
    icon: 'cash-check',
    tint: '#15803D',
    tintBg: '#DCFCE7',
    darkTintBg: '#143524',
  },
  {
    id: 'tickets',
    label: 'Tickets & Travel',
    icon: 'ticket-confirmation-outline',
    tint: '#2563EB',
    tintBg: '#DBEAFE',
    darkTintBg: '#1E3A5F',
  },
  {
    id: 'ideas',
    label: 'Ideas & Inspo',
    icon: 'lightbulb-outline',
    tint: '#D97706',
    tintBg: '#FEF3C7',
    darkTintBg: '#422F10',
  },
  {
    id: 'shopping',
    label: 'Shopping',
    icon: 'shopping-outline',
    tint: '#DB2777',
    tintBg: '#FCE7F3',
    darkTintBg: '#4A1933',
  },
  {
    id: 'info',
    label: 'Info & Codes',
    icon: 'key-outline',
    tint: '#7C3AED',
    tintBg: '#EDE9FE',
    darkTintBg: '#322059',
  },
  {
    id: 'memories',
    label: 'Photos',
    icon: 'image-outline',
    tint: '#0F766E',
    tintBg: '#CCFBF1',
    darkTintBg: '#123A38',
  },
  {
    id: 'other',
    label: 'Other',
    icon: 'image-multiple-outline',
    tint: '#64748B',
    tintBg: '#E2E8F0',
    darkTintBg: '#1E293B',
  },
];

export function getSnapCollectionMeta(collection: SnapCollection): SnapCollectionMeta {
  return (
    SNAP_COLLECTIONS.find((c) => c.id === collection) ??
    SNAP_COLLECTIONS[SNAP_COLLECTIONS.length - 1]
  );
}
