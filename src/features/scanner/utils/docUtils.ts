import type { PageRotation, ScanFilter, ScannedDocument, ScannedPage } from '../types';

export function getCssFilter(filter: ScanFilter): string {
  switch (filter) {
    case 'document':
      return 'contrast(1.38) brightness(1.06) saturate(0.82)';
    case 'bw':
      return 'grayscale(1) contrast(1.65) brightness(1.1)';
    default:
      return 'none';
  }
}

export function nextRotation(current: PageRotation): PageRotation {
  const next = ((current + 90) % 360) as PageRotation;
  return next;
}

export function movePage<T>(list: T[], index: number, direction: 'left' | 'right'): T[] {
  const target = direction === 'left' ? index - 1 : index + 1;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return list;
  }
  const copy = [...list];
  const [item] = copy.splice(index, 1);
  copy.splice(target, 0, item);
  return copy;
}

export function sanitizePdfFilename(title: string): string {
  const clean = title
    .trim()
    .replace(/[^a-zA-Z0-9\s-_]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 60);
  return `${clean || 'Scanned_Document'}.pdf`;
}

export function filterDocuments(
  docs: ScannedDocument[],
  query: string,
  categoryFilter: string,
  favoritesOnly: boolean,
): ScannedDocument[] {
  const normalized = query.trim().toLowerCase();
  return docs.filter((doc) => {
    if (favoritesOnly && !doc.isFavorite) return false;
    if (categoryFilter !== 'all' && doc.category !== categoryFilter) return false;
    if (!normalized) return true;

    const haystack = [doc.title, doc.notes ?? '', doc.category].join(' ').toLowerCase();
    return haystack.includes(normalized);
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates clean, watermark-free multi-page A4 HTML for expo-print PDF export.
 */
export function buildPdfHtml(
  doc: ScannedDocument,
  resolvedPages: { page: ScannedPage; dataUri: string }[],
): string {
  const pageBlocks = resolvedPages
    .map(({ page, dataUri }) => {
      const cssFilter = getCssFilter(page.filter);
      const transform = page.rotation ? `rotate(${page.rotation}deg)` : 'none';
      const rotatedSideways = page.rotation === 90 || page.rotation === 270;
      const imgStyle = [
        rotatedSideways ? 'max-width: 92vh; max-height: 92vw;' : 'max-width: 100%; max-height: 100%;',
        'object-fit: contain;',
        cssFilter !== 'none' ? `filter: ${cssFilter}; -webkit-filter: ${cssFilter};` : '',
        transform !== 'none' ? `transform: ${transform};` : '',
      ]
        .filter(Boolean)
        .join(' ');

      return `<section class="page"><img src="${dataUri}" style="${imgStyle}" /></section>`;
    })
    .join('\n');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.title)}</title>
  <style>
    @page { size: A4; margin: 10mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #ffffff; }
    .page {
      width: 100%;
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
    }
    .page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
  </style>
</head>
<body>
${pageBlocks}
</body>
</html>`;
}
