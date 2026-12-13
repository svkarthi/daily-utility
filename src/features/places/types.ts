import type { IconName } from '@core/components/ui';

export type PlaceCategory = 'friends' | 'work' | 'food' | 'parking' | 'errands' | 'other';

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
    id: 'friends',
    label: 'Friends & Family',
    icon: 'home-heart',
    tint: '#3B82F6',
    tintBg: '#DBEAFE',
    darkTintBg: '#1E3A5F',
  },
  {
    id: 'work',
    label: 'Work',
    icon: 'briefcase-outline',
    tint: '#6366F1',
    tintBg: '#E0E7FF',
    darkTintBg: '#27295E',
  },
  {
    id: 'food',
    label: 'Food & Cafe',
    icon: 'silverware-fork-knife',
    tint: '#F59E0B',
    tintBg: '#FEF3C7',
    darkTintBg: '#422F10',
  },
  {
    id: 'parking',
    label: 'Parking',
    icon: 'car-outline',
    tint: '#14B8A6',
    tintBg: '#CCFBF1',
    darkTintBg: '#123A38',
  },
  {
    id: 'errands',
    label: 'Shops & Errands',
    icon: 'storefront-outline',
    tint: '#A855F7',
    tintBg: '#F3E8FF',
    darkTintBg: '#361F52',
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
  return PLACE_CATEGORIES.find((c) => c.id === category) ?? PLACE_CATEGORIES[PLACE_CATEGORIES.length - 1];
}
