import type { IconName } from '@core/components/ui';
import type { RootStackParamList } from '@core/navigation/types';
import { colors } from '@core/theme';

export type SubAppTile = {
  id: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  title: string;
  description: string;
  /** Root route to open, or `null` while the sub-app is not built yet. */
  route: Exclude<keyof RootStackParamList, 'Home' | 'Settings'> | null;
};

/**
 * All utility sub-apps shown on the Daily Utility home launcher.
 * To add a new sub-app:
 * 1. Create its folder under `src/features/<app-name>/`
 * 2. Register its navigator in `src/core/navigation/RootNavigator.tsx`
 * 3. Add its tile entry here.
 */
export const SUB_APPS: SubAppTile[] = [
  {
    id: 'places',
    icon: 'map-marker-star-outline',
    tint: colors.primary,
    tintBg: colors.primaryBg,
    title: 'Saved Places',
    description: 'Pin your current GPS location with notes & navigate back in 1 tap',
    route: 'Places',
  },
  {
    id: 'quick-notes',
    icon: 'note-text-outline',
    tint: '#7C3AED',
    tintBg: '#EDE9FE',
    title: 'Quick Notes',
    description: 'Fast offline notes, checklists & daily reminders',
    route: null,
  },
  {
    id: 'expenses',
    icon: 'wallet-outline',
    tint: '#0F766E',
    tintBg: '#CCFBF1',
    title: 'Daily Tracker',
    description: 'Track quick errands, parking timers & daily expenses',
    route: null,
  },
];
