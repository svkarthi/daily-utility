import type { IconName } from '@core/components/ui';
import type { RootStackParamList } from '@core/navigation/types';
import type { RootState } from '@core/store';

export type PluginRouteTarget =
  | { route: 'Places'; params?: RootStackParamList['Places'] }
  | { route: 'Scanner'; params?: RootStackParamList['Scanner'] }
  | { route: 'Snaps'; params?: RootStackParamList['Snaps'] }
  | { route: 'PdfReader'; params?: RootStackParamList['PdfReader'] }
  | { route: 'Settings' };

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
  target: PluginRouteTarget;
};

export type SubAppPlugin = {
  id: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  darkTintBg: string;
  title: string;
  description: string;
  /** Root route to open, or `null` while the sub-app is not built yet. */
  route: Exclude<keyof RootStackParamList, 'Home' | 'Settings'> | null;
  getSummaryBadge?: (state: RootState) => string | null;
  getQuickActions?: () => PluginQuickAction[];
  getRecentActivity?: (state: RootState, limit: number) => PluginActivityItem[];
  search?: (state: RootState, query: string) => PluginSearchHit[];
};
