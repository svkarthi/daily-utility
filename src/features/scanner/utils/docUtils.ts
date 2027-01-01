import {
  PDF_QUALITY_PRESETS,
  type DocLayout,
  type PageAnnotation,
  type PageRotation,
  type PdfExtraOptions,
  type PdfQuality,
  type ScanFilter,
  type ScannedDocument,
  type ScannedPage,
} from '../types';
import { hasSensitiveMarkup } from './imageGeometry';

export type SignatureStroke = {
  color: string;
  points: { x: number; y: number }[];
};

export function strokeToSvgPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.5).toFixed(1)} ${(p.y + 0.5).toFixed(1)}`;
  }
  return points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
}

export function buildSignatureSvg(
  strokes: SignatureStroke[],
  width: number,
  height: number,
): string {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const paths = strokes
    .filter((s) => s.points.length > 0)
    .map((s) => {
      const d = strokeToSvgPath(s.points);
      return `<path d="${d}" stroke="${s.color}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none" />`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${safeW} ${safeH}">${paths}</svg>`;
}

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
  return ((current + 90) % 360) as PageRotation;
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

export function estimatePdfSizeLabel(pageCount: number, quality: PdfQuality): string {
  const preset = PDF_QUALITY_PRESETS[quality];
  const totalKb = Math.max(40, pageCount * preset.approxKbPerPage);
  if (totalKb >= 1024) {
    return `~${(totalKb / 1024).toFixed(1)} MB`;
  }
  return `~${totalKb} KB`;
}

/**
 * Returns OCR text that is safe to search, display, copy, share, or export.
 * Suppresses text when:
 * - `ocrStale === true` (pages were retaken, removed, cropped, or redacted after OCR), OR
 * - `ocrStale === undefined` (legacy pre-v2.3 scan) AND any page has sensitive redaction/whiteout.
 * Explicit `ocrStale === false` means OCR was freshly run on sanitized pixels or manually reviewed.
 */
export function getSafeDocumentOcrText(doc: ScannedDocument): string | undefined {
  const trimmed = doc.ocrText?.trim();
  if (!trimmed) return undefined;
  if (doc.ocrStale === true) return undefined;
  if (doc.ocrStale !== false && doc.pages.some((p) => hasSensitiveMarkup(p.annotations))) {
    return undefined;
  }
  return trimmed;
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

    const searchableOcr = getSafeDocumentOcrText(doc) ?? '';
    const haystack = [doc.title, doc.notes ?? '', searchableOcr, doc.category]
      .join(' ')
      .toLowerCase();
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

function renderAnnotationHtml(ann: PageAnnotation): string {
  const left = `${(ann.x * 100).toFixed(2)}%`;
  const top = `${(ann.y * 100).toFixed(2)}%`;
  const width = `${(ann.width * 100).toFixed(2)}%`;
  const height = `${(ann.height * 100).toFixed(2)}%`;

  if (ann.type === 'redact') {
    return `<div style="position:absolute;left:${left};top:${top};width:${width};height:${height};background:#000000;border-radius:2px;"></div>`;
  }
  if (ann.type === 'whiteout') {
    return `<div style="position:absolute;left:${left};top:${top};width:${width};height:${height};background:#ffffff;border-radius:2px;"></div>`;
  }
  if (ann.type === 'highlight') {
    return `<div style="position:absolute;left:${left};top:${top};width:${width};height:${height};background:rgba(250,204,21,0.38);border-radius:2px;"></div>`;
  }

  const encodedSvg = encodeURIComponent(ann.svgMarkup);
  return `<img src="data:image/svg+xml;utf8,${encodedSvg}" style="position:absolute;left:${left};top:${top};width:${width};height:${height};object-fit:contain;pointer-events:none;" />`;
}

function renderAnnotatedPageBlock(
  page: ScannedPage,
  dataUri: string,
  cardMode: boolean,
  burnedIn = false,
): string {
  // When pixels are already sanitized & burned-in by renderPageForExport, emit the
  // flat sanitized raster directly without double-applying CSS filters, rotation, or overlays.
  if (burnedIn) {
    return `<div class="${cardMode ? 'card-slot' : 'page-frame'}">
    <img src="${dataUri}" style="width: 100%; height: 100%; object-fit: contain;" />
  </div>`;
  }

  const cssFilter = getCssFilter(page.filter);
  const transform = page.rotation ? `rotate(${page.rotation}deg)` : 'none';
  const rotatedSideways = page.rotation === 90 || page.rotation === 270;

  const imgStyle = [
    cardMode
      ? 'width: 100%; height: 100%; object-fit: contain;'
      : rotatedSideways
        ? 'max-width: 92vh; max-height: 92vw; object-fit: contain;'
        : 'width: 100%; height: 100%; object-fit: contain;',
    cssFilter !== 'none' ? `filter: ${cssFilter}; -webkit-filter: ${cssFilter};` : '',
    transform !== 'none' ? `transform: ${transform};` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const annotationsHtml = (page.annotations ?? []).map(renderAnnotationHtml).join('');

  return `<div class="${cardMode ? 'card-slot' : 'page-frame'}">
    <img src="${dataUri}" style="${imgStyle}" />
    ${annotationsHtml}
  </div>`;
}

/**
 * Generates clean, watermark-free A4 HTML for expo-print PDF export.
 * Supports Standard (1 page/sheet) and ID Card Mode (Front + Back stacked on 1 A4 sheet),
 * with burned-in redactions, vector e-signatures, rotations, and enhance filters.
 */
export function buildPdfHtml(
  doc: ScannedDocument,
  resolvedPages: { page: ScannedPage; dataUri: string; burnedIn?: boolean }[],
  overrideLayout?: DocLayout,
  extra: PdfExtraOptions = {},
): string {
  const layout: DocLayout = overrideLayout ?? doc.layout ?? 'standard';
  const pageSize = extra.pageSize ?? 'a4';
  const showPageNumbers = Boolean(extra.showPageNumbers);
  const watermarkText = (extra.watermarkText ?? '').trim();

  const pageCssSize =
    pageSize === 'letter' ? 'letter' : pageSize === 'fit' ? 'auto' : 'A4';
  const pageCssMargin = pageSize === 'fit' ? '4mm' : '10mm';

  const watermarkHtml = watermarkText
    ? `<div class="watermark-overlay"><span>${escapeHtml(watermarkText)}</span></div>`
    : '';

  const buildFooter = (sheetIndex: number, totalSheets: number) =>
    showPageNumbers
      ? `<div class="page-number">Page ${sheetIndex + 1} of ${totalSheets}</div>`
      : '';

  let sectionsHtml = '';

  if (layout === 'idCard') {
    const sheets: string[] = [];
    const totalSheets = Math.ceil(resolvedPages.length / 2);
    for (let i = 0; i < resolvedPages.length; i += 2) {
      const sheetIdx = Math.floor(i / 2);
      const front = resolvedPages[i];
      const back = resolvedPages[i + 1];
      const frontHtml = renderAnnotatedPageBlock(
        front.page,
        front.dataUri,
        true,
        Boolean(front.burnedIn),
      );
      const backHtml = back
        ? renderAnnotatedPageBlock(back.page, back.dataUri, true, Boolean(back.burnedIn))
        : '';
      sheets.push(
        `<section class="page id-sheet">
          <div class="id-label">FRONT</div>
          ${frontHtml}
          ${back ? `<div class="id-label">BACK</div>${backHtml}` : ''}
          ${watermarkHtml}
          ${buildFooter(sheetIdx, totalSheets)}
        </section>`,
      );
    }
    sectionsHtml = sheets.join('\n');
  } else {
    const totalSheets = resolvedPages.length;
    sectionsHtml = resolvedPages
      .map(
        ({ page, dataUri, burnedIn }, idx) =>
          `<section class="page">${renderAnnotatedPageBlock(page, dataUri, false, Boolean(burnedIn))}${watermarkHtml}${buildFooter(idx, totalSheets)}</section>`,
      )
      .join('\n');
  }

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.title)}</title>
  <style>
    @page { size: ${pageCssSize}; margin: ${pageCssMargin}; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #ffffff; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
    .page {
      position: relative;
      width: 100%;
      height: 100vh;
      display: flex;
      flex-direction: column;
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
    .page-frame {
      position: relative;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .id-sheet {
      gap: 10px;
      padding: 16px 24px;
    }
    .id-label {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 1.2px;
      color: #64748b;
    }
    .card-slot {
      position: relative;
      width: 82%;
      height: 41vh;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 6px;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .watermark-overlay {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 10;
    }
    .watermark-overlay span {
      transform: rotate(-30deg);
      font-size: 36px;
      font-weight: 800;
      letter-spacing: 3px;
      text-transform: uppercase;
      color: rgba(109, 40, 217, 0.22);
      border: 3px solid rgba(109, 40, 217, 0.22);
      padding: 10px 24px;
      border-radius: 10px;
      text-align: center;
      max-width: 85%;
    }
    .page-number {
      position: absolute;
      bottom: 6px;
      right: 12px;
      font-size: 11px;
      font-weight: 600;
      color: #64748b;
      z-index: 12;
    }
  </style>
</head>
<body>
${sectionsHtml}
</body>
</html>`;
}
