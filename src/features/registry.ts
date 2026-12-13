import type {
  PluginActivityItem,
  PluginQuickAction,
  PluginSearchHit,
  SubAppPlugin,
} from '@core/plugins/types';
import type { RootState } from '@core/store';
import { placesPlugin } from './places/plugin';
import { scannerPlugin } from './scanner/plugin';

/**
 * All utility sub-apps registered in the Daily Utility suite.
 * Adding a new sub-app automatically lights up Home launcher tiles,
 * Universal Search, Quick Actions, and Recent Activity without editing HomeScreen.
 */
export const SUB_APPS: SubAppPlugin[] = [
  placesPlugin,
  scannerPlugin,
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
    id: 'service-book',
    icon: 'account-wrench-outline',
    tint: '#D97706',
    tintBg: '#FEF3C7',
    darkTintBg: '#422F10',
    title: 'Service Book',
    description: 'Handyman, plumber, doctor & local service contacts directory',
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
