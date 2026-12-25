import type { IconName } from '@core/components/ui';

export type SnapCollection =
  | 'personal'
  | 'work'
  | 'other'
  | 'payments'
  | 'tickets'
  | 'ideas'
  | 'shopping'
  | 'info'
  | 'memories';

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
    icon: 'image-multiple-outline',
    tint: '#64748B',
    tintBg: '#E2E8F0',
    darkTintBg: '#1E293B',
  },
];

export function getSnapCollectionMeta(collection: SnapCollection): SnapCollectionMeta {
  const normalized: SnapCollection =
    collection === 'work' ? 'work' : collection === 'other' ? 'other' : 'personal';
  return (
    SNAP_COLLECTIONS.find((c) => c.id === normalized) ??
    SNAP_COLLECTIONS[SNAP_COLLECTIONS.length - 1]
  );
}
