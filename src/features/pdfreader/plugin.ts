import { selectCurrentPdfs } from './store/currentPdfs';
import type { SubAppPlugin } from '@core/plugins/types';
import { getPdfCategoryMeta } from './types';
import { filterAndSortPdfs, formatFileSize } from './utils/pdfUtils';

export const pdfReaderPlugin: SubAppPlugin = {
  id: 'pdfreader',
  icon: 'file-document-outline',
  tint: '#DC2626',
  tintBg: '#FEE2E2',
  darkTintBg: '#450A0A',
  title: 'PDF Reader',
  shortTitle: 'PDFs',
  itemUnit: { one: 'PDF', many: 'PDFs' },
  description: 'Read PDFs with Dark/Sepia mode, search, bookmarks, notes, merge & split',
  route: 'PdfReader',

  getCount(state) {
    return selectCurrentPdfs(state).length;
  },

  getSummaryBadge(state) {
    const items = selectCurrentPdfs(state);
    if (items.length === 0) return 'Open any PDF';
    const favs = items.filter((p) => p.isFavorite).length;
    return `${items.length} ${items.length === 1 ? 'PDF' : 'PDFs'}${favs > 0 ? ` · ${favs} ★` : ''}`;
  },

  getQuickActions() {
    return [
      {
        id: 'pdf-open',
        label: 'Open PDF',
        icon: 'file-pdf-box',
        primary: false,
        target: { route: 'PdfReader', params: { screen: 'PdfLibrary', params: { autoImport: true } } },
      },
    ];
  },

  getRecentActivity(state, limit) {
    return [...selectCurrentPdfs(state)]
      .sort((a, b) => (b.lastOpenedAt || b.updatedAt).localeCompare(a.lastOpenedAt || a.updatedAt))
      .slice(0, limit)
      .map((pdf) => {
        const cat = getPdfCategoryMeta(pdf.category);
        return {
          id: `pdf-${pdf.id}`,
          pluginId: 'pdfreader',
          pluginTitle: 'PDF Reader',
          title: pdf.title,
          subtitle: [
            pdf.pageCount > 0 ? `${pdf.pageCount} ${pdf.pageCount === 1 ? 'page' : 'pages'}` : formatFileSize(pdf.fileSizeBytes),
            cat.label,
          ]
            .filter(Boolean)
            .join(' · '),
          icon: 'file-document-outline',
          tint: '#DC2626',
          tintBg: '#FEE2E2',
          darkTintBg: '#450A0A',
          timestamp: pdf.lastOpenedAt || pdf.updatedAt,
          target: {
            route: 'PdfReader',
            params: { screen: 'PdfViewer', params: { pdfId: pdf.id } },
          },
        };
      });
  },

  search(state, query) {
    return filterAndSortPdfs(selectCurrentPdfs(state), { query, category: 'all', sortBy: 'recent' })
      .slice(0, 8)
      .map((pdf) => {
        const cat = getPdfCategoryMeta(pdf.category);
        return {
          id: `pdf-${pdf.id}`,
          pluginId: 'pdfreader',
          pluginTitle: 'PDF Reader',
          title: pdf.title,
          subtitle: [
            cat.label,
            pdf.pageCount > 0 ? `${pdf.pageCount} pages` : formatFileSize(pdf.fileSizeBytes),
            pdf.bookmarks.length > 0 ? `${pdf.bookmarks.length} bookmarks` : '',
          ]
            .filter(Boolean)
            .join(' · '),
          icon: 'file-document-outline',
          tint: '#DC2626',
          tintBg: '#FEE2E2',
          darkTintBg: '#450A0A',
          target: {
            route: 'PdfReader',
            params: { screen: 'PdfViewer', params: { pdfId: pdf.id } },
          },
        };
      });
  },
};
