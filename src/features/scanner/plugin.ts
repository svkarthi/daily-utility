import type { SubAppPlugin } from '@core/plugins/types';
import { getDocCategoryMeta } from './types';
import { filterDocuments } from './utils/docUtils';

export const scannerPlugin: SubAppPlugin = {
  id: 'scanner',
  icon: 'line-scan',
  tint: '#0F766E',
  tintBg: '#CCFBF1',
  darkTintBg: '#123A38',
  title: 'Doc Scanner',
  shortTitle: 'Scanner',
  itemUnit: { one: 'doc', many: 'docs' },
  description: 'Multi-page scanner with enhance filters & watermark-free PDF export',
  route: 'Scanner',

  getCount(state) {
    return state.documents.items.length;
  },

  getSummaryBadge(state) {
    const docs = state.documents.items;
    if (docs.length === 0) return 'Scan & export PDF';
    const totalPages = docs.reduce((sum, d) => sum + d.pages.length, 0);
    return `${docs.length} ${docs.length === 1 ? 'doc' : 'docs'} · ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`;
  },

  getQuickActions() {
    return [
      {
        id: 'scanner-new',
        label: 'Scan Document',
        icon: 'file-document-plus-outline',
        primary: false,
        target: { route: 'Scanner', params: { screen: 'ScanEditor', params: {} } },
      },
    ];
  },

  getRecentActivity(state, limit) {
    return [...state.documents.items]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((doc) => {
        const cat = getDocCategoryMeta(doc.category);
        return {
          id: `doc-${doc.id}`,
          pluginId: 'scanner',
          pluginTitle: 'Doc Scanner',
          title: doc.title,
          subtitle: `${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'} · ${cat.label}`,
          icon: cat.icon,
          tint: cat.tint,
          tintBg: cat.tintBg,
          darkTintBg: cat.darkTintBg,
          thumbnailUri: doc.pages[0]?.uri,
          timestamp: doc.updatedAt,
          target: {
            route: 'Scanner',
            params: { screen: 'DocumentDetail', params: { documentId: doc.id } },
          },
        };
      });
  },

  search(state, query) {
    return filterDocuments(state.documents.items, query, 'all', false)
      .slice(0, 8)
      .map((doc) => {
        const cat = getDocCategoryMeta(doc.category);
        return {
          id: `doc-${doc.id}`,
          pluginId: 'scanner',
          pluginTitle: 'Doc Scanner',
          title: doc.title,
          subtitle: [
            `${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'}`,
            doc.notes || cat.label,
          ].join(' · '),
          icon: cat.icon,
          tint: cat.tint,
          tintBg: cat.tintBg,
          darkTintBg: cat.darkTintBg,
          thumbnailUri: doc.pages[0]?.uri,
          target: {
            route: 'Scanner',
            params: { screen: 'DocumentDetail', params: { documentId: doc.id } },
          },
        };
      });
  },
};
