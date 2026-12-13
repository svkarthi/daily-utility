import type { IconName } from '@core/components/ui';

export type PlaceCategory = 'friends' | 'work' | 'food' | 'parking' | 'errands' | 'other';

export type SavedPlace = {
  id: string;
  name: string;
  category: PlaceCategory;
  person?: string;
  address: string;
  notes?: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CategoryMeta = {
  id: PlaceCategory;
  label: string;
  icon: IconName;
  tint: string;
  tintBg: string;
};

export const PLACE_CATEGORIES: CategoryMeta[] = [
  {
    id: 'friends',
    label: 'Friends & Family',
    icon: 'home-heart',
    tint: '#2563EB',
    tintBg: '#DBEAFE',
  },
  {
    id: 'work',
    label: 'Work',
    icon: 'briefcase-outline',
    tint: '#4F46E5',
    tintBg: '#E0E7FF',
  },
  {
    id: 'food',
    label: 'Food & Cafe',
    icon: 'silverware-fork-knife',
    tint: '#D97706',
    tintBg: '#FEF3C7',
  },
  {
    id: 'parking',
    label: 'Parking',
    icon: 'car-outline',
    tint: '#0F766E',
    tintBg: '#CCFBF1',
  },
  {
    id: 'errands',
    label: 'Shops & Errands',
    icon: 'storefront-outline',
    tint: '#9333EA',
    tintBg: '#F3E8FF',
  },
  {
    id: 'other',
    label: 'Other',
    icon: 'map-marker-outline',
    tint: '#475569',
    tintBg: '#E2E8F0',
  },
];

export function getCategoryMeta(category: PlaceCategory): CategoryMeta {
  return PLACE_CATEGORIES.find((c) => c.id === category) ?? PLACE_CATEGORIES[PLACE_CATEGORIES.length - 1];
}
