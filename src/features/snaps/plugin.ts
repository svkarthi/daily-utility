import type { SubAppPlugin } from '@core/plugins/types';
import { getSnapCollectionMeta } from './types';
import { filterSnaps } from './utils/snapUtils';

export const snapsPlugin: SubAppPlugin = {
  id: 'snaps',
  icon: 'image-multiple-outline',
  tint: '#7C3AED',
  tintBg: '#EDE9FE',
  darkTintBg: '#322059',
  title: 'Snap Vault',
  shortTitle: 'Snaps',
  itemUnit: { one: 'snap', many: 'snaps' },
  description: 'Organize screenshots & photos in collections with #tags & offline OCR search',
  route: 'Snaps',

  getCount(state) {
    return state.snaps.items.length;
  },

  getSummaryBadge(state) {
    const items = state.snaps.items;
    if (items.length === 0) return 'Save screenshots';
    const favs = items.filter((s) => s.isFavorite).length;
    return `${items.length} ${items.length === 1 ? 'snap' : 'snaps'}${favs > 0 ? ` · ${favs} ★` : ''}`;
  },

  getQuickActions() {
    return [
      {
        id: 'snaps-import',
        label: 'Save Screenshot',
        icon: 'image-plus-outline',
        primary: false,
        target: { route: 'Snaps', params: { screen: 'SaveSnap', params: { initialSource: 'library' } } },
      },
    ];
  },

  getRecentActivity(state, limit) {
    return [...state.snaps.items]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((snap) => {
        const col = getSnapCollectionMeta(snap.collection);
        return {
          id: `snap-${snap.id}`,
          pluginId: 'snaps',
          pluginTitle: 'Snap Vault',
          title: snap.title,
          subtitle: [col.label, ...snap.tags.slice(0, 2).map((t) => `#${t}`)].join(' · '),
          icon: col.icon,
          tint: col.tint,
          tintBg: col.tintBg,
          darkTintBg: col.darkTintBg,
          thumbnailUri: snap.imageUri,
          timestamp: snap.updatedAt,
          target: {
            route: 'Snaps',
            params: { screen: 'SnapDetail', params: { snapId: snap.id } },
          },
        };
      });
  },

  search(state, query) {
    return filterSnaps(state.snaps.items, query, 'all', false)
      .slice(0, 8)
      .map((snap) => {
        const col = getSnapCollectionMeta(snap.collection);
        return {
          id: `snap-${snap.id}`,
          pluginId: 'snaps',
          pluginTitle: 'Snap Vault',
          title: snap.title,
          subtitle: [
            col.label,
            snap.caption || snap.tags.map((t) => `#${t}`).join(' ') || snap.ocrText?.slice(0, 50),
          ]
            .filter(Boolean)
            .join(' · '),
          icon: col.icon,
          tint: col.tint,
          tintBg: col.tintBg,
          darkTintBg: col.darkTintBg,
          thumbnailUri: snap.imageUri,
          target: {
            route: 'Snaps',
            params: { screen: 'SnapDetail', params: { snapId: snap.id } },
          },
        };
      });
  },
};
