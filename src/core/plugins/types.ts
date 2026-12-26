import type { IconName } from '@core/components/ui';
import type { RootStackParamList } from '@core/navigation/types';
import type { RootState } from '@core/store';

export type PluginRootRoute = Exclude<keyof RootStackParamList, 'Home'>;

export type PluginRouteTarget = {
  [K in PluginRootRoute]: { route: K; params?: RootStackParamList[K] };
}[PluginRootRoute];

export type PluginQuickAction = {
  id: string;
  label: string;
  icon: IconName;
  primary?: boolean;
  target: PluginRouteTarget;
};

export type PluginActivityItem = {
  id: string;
  pluginId: string;
  pluginTitle: string;
  title: string;
  subtitle: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  darkTintBg: string;
  /** Optional local image preview (snap image, place photo, first scan page). */
  thumbnailUri?: string;
  timestamp: string;
  target: PluginRouteTarget;
};

export type PluginSearchHit = {
  id: string;
  pluginId: string;
  pluginTitle: string;
  title: string;
  subtitle: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  darkTintBg: string;
  /** Optional local image preview (snap image, place photo, first scan page). */
  thumbnailUri?: string;
  target: PluginRouteTarget;
};

export type SubAppPlugin = {
  id: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  darkTintBg: string;
  title: string;
  /** Compact 1-word label for tight layouts or scaled system fonts. */
  shortTitle?: string;
  /** Singular/plural item unit shown under the Home dock icon (e.g. "place"/"places"). */
  itemUnit?: { one: string; many: string };
  description: string;
  /** Root route to open, or `null` while the sub-app is not built yet. */
  route: Exclude<keyof RootStackParamList, 'Home' | 'Settings'> | null;
  getCount?: (state: RootState) => number;
  getSummaryBadge?: (state: RootState) => string | null;
  getQuickActions?: () => PluginQuickAction[];
  getRecentActivity?: (state: RootState, limit: number) => PluginActivityItem[];
  search?: (state: RootState, query: string) => PluginSearchHit[];
};
