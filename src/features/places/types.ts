import type { IconName } from '@core/components/ui';

export type PlaceCategory = 'personal' | 'work' | 'other' | 'friends' | 'food' | 'parking' | 'errands';

export type PlaceSortMode = 'recent' | 'nearest' | 'mostVisited' | 'name';

export type SavedPlace = {
  id: string;
  name: string;
  category: PlaceCategory;
  person?: string;
  address: string;
  notes?: string;
  photoUri?: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  isFavorite: boolean;
  visitCount: number;
  lastVisitedAt?: string;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
};

export type CategoryMeta = {
  id: PlaceCategory;
  label: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  darkTintBg: string;
};

export const PLACE_CATEGORIES: CategoryMeta[] = [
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
    icon: 'map-marker-outline',
    tint: '#64748B',
    tintBg: '#E2E8F0',
    darkTintBg: '#1E293B',
  },
];

export function getCategoryMeta(category: PlaceCategory): CategoryMeta {
  const normalized: PlaceCategory =
    category === 'work' ? 'work' : category === 'other' ? 'other' : 'personal';
  return PLACE_CATEGORIES.find((c) => c.id === normalized) ?? PLACE_CATEGORIES[PLACE_CATEGORIES.length - 1];
}
