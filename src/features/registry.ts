import type {
  PluginActivityItem,
  PluginQuickAction,
  PluginSearchHit,
  SubAppPlugin,
} from '@core/plugins/types';
import type { RootState } from '@core/store';
import { placesPlugin } from './places/plugin';

/**
 * All utility sub-apps registered in the Daily Utility suite.
 * Adding a new sub-app automatically lights up Home launcher tiles,
 * Universal Search, Quick Actions, and Recent Activity without editing HomeScreen.
 */
export const SUB_APPS: SubAppPlugin[] = [
  placesPlugin,
  {
    id: 'quick-notes',
    icon: 'note-text-outline',
    tint: '#7C3AED',
    tintBg: '#EDE9FE',
    darkTintBg: '#322059',
    title: 'Quick Notes',
    description: 'Fast offline notes, checklists & daily reminders',
    route: null,
  },
  {
    id: 'daily-tracker',
    icon: 'wallet-outline',
    tint: '#0F766E',
    tintBg: '#CCFBF1',
    darkTintBg: '#123A38',
    title: 'Daily Tracker',
    description: 'Track quick errands, parking timers & daily expenses',
    route: null,
  },
];

export function collectQuickActions(): PluginQuickAction[] {
  return SUB_APPS.flatMap((plugin) => plugin.getQuickActions?.() ?? []);
}

export function collectRecentActivity(state: RootState, limit = 5): PluginActivityItem[] {
  return SUB_APPS.flatMap((plugin) => plugin.getRecentActivity?.(state, limit) ?? [])
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, limit);
}

export function runUniversalSearch(state: RootState, query: string): PluginSearchHit[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  return SUB_APPS.flatMap((plugin) => plugin.search?.(state, trimmed) ?? []);
}
