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
import { getShapeLineRotation } from './imageGeometry';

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
 * Suppresses text when `ocrStale === true` (pages were retaken, removed, cropped, or redacted after OCR).
 */
export function getSafeDocumentOcrText(doc: ScannedDocument): string | undefined {
  const trimmed = doc.ocrText?.trim();
  if (!trimmed) return undefined;
  if (doc.ocrStale === true) return undefined;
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
  if (ann.type === 'heal') {
    // Preview uses a neutral marker; the paper tone is sampled from surrounding pixels on export.
    return `<div style="position:absolute;left:${left};top:${top};width:${width};height:${height};background:rgba(148,163,184,0.35);border:1px dashed rgba(100,116,139,0.7);border-radius:3px;"></div>`;
  }
  if (ann.type === 'highlight') {
    return `<div style="position:absolute;left:${left};top:${top};width:${width};height:${height};background:rgba(250,204,21,0.38);border-radius:2px;"></div>`;
  }
  if (ann.type === 'stamp') {
    return `<img src="${escapeHtml(ann.imageUri)}" style="position:absolute;left:${left};top:${top};width:${width};height:${height};object-fit:contain;pointer-events:none;opacity:${ann.opacity ?? 1};" />`;
  }
  if (ann.type === 'text') {
    const bg = ann.bgColor ? `background:${escapeHtml(ann.bgColor)};` : '';
    // Match native/web: 58% of box height, shrinking to fit ~92% of box width.
    const widthFitCqw = (92 / (0.58 * Math.max(1, ann.text.length))).toFixed(2);
    return `<div style="position:absolute;left:${left};top:${top};width:${width};height:${height};${bg}color:${escapeHtml(ann.color)};opacity:${ann.opacity ?? 1};display:flex;align-items:center;justify-content:center;border-radius:4px;text-align:center;container-type:size;overflow:hidden;"><span style="font-weight:700;font-size:max(12px,min(58cqh,${widthFitCqw}cqw));line-height:1;white-space:nowrap;">${escapeHtml(ann.text)}</span></div>`;
  }
  if (ann.type === 'shape') {
    const color = escapeHtml(ann.color);
    const sw = `max(2px,${(ann.strokeWidth * 100).toFixed(2)}cqmin)`;
    const strokeAttrs = `stroke="${color}" stroke-width="${sw}" vector-effect="non-scaling-stroke"`;
    const lineDir = getShapeLineRotation(ann);
    const lineCoords =
      lineDir === 90
        ? 'x1="4" y1="4" x2="96" y2="96"'
        : lineDir === 180
          ? 'x1="96" y1="4" x2="4" y2="96"'
          : lineDir === 270
            ? 'x1="96" y1="96" x2="4" y2="4"'
            : 'x1="4" y1="96" x2="96" y2="4"';
    const arrowCoords =
      lineDir === 90
        ? 'x1="6" y1="6" x2="94" y2="94"'
        : lineDir === 180
          ? 'x1="94" y1="6" x2="6" y2="94"'
          : lineDir === 270
            ? 'x1="94" y1="94" x2="6" y2="6"'
            : 'x1="6" y1="94" x2="94" y2="6"';
    const arrowHead =
      lineDir === 90
        ? 'M 68 94 L 94 94 L 94 68'
        : lineDir === 180
          ? 'M 32 94 L 6 94 L 6 68'
          : lineDir === 270
            ? 'M 32 6 L 6 6 L 6 32'
            : 'M 68 6 L 94 6 L 94 32';
    const shapeSvg =
      ann.shape === 'ellipse'
        ? `<ellipse cx="50" cy="50" rx="46" ry="46" ${strokeAttrs} fill="none" />`
        : ann.shape === 'line'
          ? `<line ${lineCoords} ${strokeAttrs} stroke-linecap="round" />`
          : ann.shape === 'arrow'
            ? `<line ${arrowCoords} ${strokeAttrs} stroke-linecap="round" /><path d="${arrowHead}" ${strokeAttrs} stroke-linecap="round" stroke-linejoin="round" fill="none" />`
            : `<rect x="4" y="4" width="92" height="92" ${strokeAttrs} fill="none" />`;
    return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;left:${left};top:${top};width:${width};height:${height};opacity:${ann.opacity ?? 1};pointer-events:none;">${shapeSvg}</svg>`;
  }
  if (ann.type === 'path') {
    const d =
      ann.points.length === 1
        ? `M ${(ann.points[0][0] * 1000).toFixed(1)} ${(ann.points[0][1] * 1000).toFixed(1)} L ${(ann.points[0][0] * 1000 + 0.5).toFixed(1)} ${(ann.points[0][1] * 1000 + 0.5).toFixed(1)}`
        : ann.points
            .map(([px, py], i) => `${i === 0 ? 'M' : 'L'} ${(px * 1000).toFixed(1)} ${(py * 1000).toFixed(1)}`)
            .join(' ');
    const sw = `max(2px,${(ann.strokeWidth * 100).toFixed(2)}cqmin)`;
    return `<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;opacity:${ann.opacity ?? 1};pointer-events:none;"><path d="${d}" stroke="${escapeHtml(ann.color)}" stroke-width="${sw}" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round" fill="none" /></svg>`;
  }

  const encodedSvg = encodeURIComponent(ann.svgMarkup);
  return `<img src="data:image/svg+xml;utf8,${encodedSvg}" style="position:absolute;left:${left};top:${top};width:${width};height:${height};object-fit:contain;pointer-events:none;" />`;
}

function renderAnnotatedPageBlock(
  page: ScannedPage,
  dataUri: string,
  cardMode: boolean,
  burnedIn = false,
  rotationBaked = false,
): string {
  // When pixels are already sanitized & burned-in by renderPageForExport, emit the
  // flat sanitized raster directly without double-applying CSS filters, rotation, or overlays.
  if (burnedIn) {
    return `<div class="${cardMode ? 'card-slot' : 'page-frame'}">
    <img src="${dataUri}" style="width: 100%; height: 100%; object-fit: contain;" />
  </div>`;
  }

  const cssFilter = getCssFilter(page.filter);
  const effectiveRotation = rotationBaked ? 0 : page.rotation;
  const transform = effectiveRotation ? `rotate(${effectiveRotation}deg)` : 'none';
  const rotatedSideways = effectiveRotation === 90 || effectiveRotation === 270;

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
  resolvedPages: { page: ScannedPage; dataUri: string; burnedIn?: boolean; rotationBaked?: boolean }[],
  overrideLayout?: DocLayout,
  extra: PdfExtraOptions = {},
): string {
  const layout: DocLayout = overrideLayout ?? doc.layout ?? 'standard';
  const pageSize = extra.pageSize ?? 'a4';
  const exactPrint = extra.exactPrint ?? 'none';
  const showPageNumbers = Boolean(extra.showPageNumbers);
  const watermarkText = (extra.watermarkText ?? '').trim();

  const pageCssSize =
    exactPrint !== 'none'
      ? pageSize === 'letter'
        ? 'letter'
        : 'A4'
      : pageSize === 'letter'
        ? 'letter'
        : pageSize === 'fit'
          ? 'auto'
          : 'A4';
  const pageCssMargin = exactPrint !== 'none' ? '10mm' : pageSize === 'fit' ? '4mm' : '10mm';

  const watermarkHtml = watermarkText
    ? `<div class="watermark-overlay"><span>${escapeHtml(watermarkText)}</span></div>`
    : '';

  const buildFooter = (sheetIndex: number, totalSheets: number) =>
    showPageNumbers
      ? `<div class="page-number">Page ${sheetIndex + 1} of ${totalSheets}</div>`
      : '';

  const renderCutMarkCell = (
    page: ScannedPage,
    dataUri: string,
    burnedIn: boolean,
    cellClass: string,
    label?: string,
    rotationBaked = false,
  ) => {
    const inner = renderAnnotatedPageBlock(page, dataUri, true, burnedIn, rotationBaked);
    return `<div class="cut-cell-wrap">
      ${label ? `<div class="id-label">${label}</div>` : ''}
      <div class="cut-cell ${cellClass}">
        <span class="cm tl"></span><span class="cm tr"></span>
        <span class="cm bl"></span><span class="cm br"></span>
        ${inner}
      </div>
    </div>`;
  };

  let sectionsHtml = '';

  if (exactPrint === 'idCardCr80') {
    // CR80 exact physical size: 85.6 mm x 54.0 mm (242.6 x 153.1 pt) centered on A4/Letter
    const sheets: string[] = [];
    const totalSheets = Math.ceil(resolvedPages.length / 2);
    for (let i = 0; i < resolvedPages.length; i += 2) {
      const sheetIdx = Math.floor(i / 2);
      const front = resolvedPages[i];
      const back = resolvedPages[i + 1];
      sheets.push(
        `<section class="page exact-sheet">
          ${renderCutMarkCell(front.page, front.dataUri, Boolean(front.burnedIn), 'cr80-cell', 'FRONT · 85.6 × 54.0 mm', Boolean(front.rotationBaked))}
          ${back ? renderCutMarkCell(back.page, back.dataUri, Boolean(back.burnedIn), 'cr80-cell', 'BACK · 85.6 × 54.0 mm', Boolean(back.rotationBaked)) : ''}
          ${watermarkHtml}
          ${buildFooter(sheetIdx, totalSheets)}
        </section>`,
      );
    }
    sectionsHtml = sheets.join('\n');
  } else if (
    exactPrint === 'passport4Eu' ||
    exactPrint === 'passport8Eu' ||
    exactPrint === 'passport4Us'
  ) {
    const isUs = exactPrint === 'passport4Us';
    const count = exactPrint === 'passport8Eu' ? 8 : 4;
    const cellClass = isUs ? 'passport-us-cell' : 'passport-eu-cell';
    const gridClass = exactPrint === 'passport8Eu' ? 'passport-grid-8' : 'passport-grid-4';
    const totalSheets = resolvedPages.length;
    sectionsHtml = resolvedPages
      .map(({ page, dataUri, burnedIn, rotationBaked }, idx) => {
        const cells = Array.from({ length: count })
          .map(() =>
            renderCutMarkCell(
              page,
              dataUri,
              Boolean(burnedIn),
              cellClass,
              undefined,
              Boolean(rotationBaked),
            ),
          )
          .join('');
        return `<section class="page exact-sheet">
          <div class="id-label">${isUs ? 'US PASSPORT · 2 × 2 in (50.8 × 50.8 mm)' : 'PASSPORT · 35 × 45 mm'}</div>
          <div class="${gridClass}">${cells}</div>
          ${watermarkHtml}
          ${buildFooter(idx, totalSheets)}
        </section>`;
      })
      .join('\n');
  } else if (layout === 'idCard') {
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
        Boolean(front.rotationBaked),
      );
      const backHtml = back
        ? renderAnnotatedPageBlock(
            back.page,
            back.dataUri,
            true,
            Boolean(back.burnedIn),
            Boolean(back.rotationBaked),
          )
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
        ({ page, dataUri, burnedIn, rotationBaked }, idx) =>
          `<section class="page">${renderAnnotatedPageBlock(page, dataUri, false, Boolean(burnedIn), Boolean(rotationBaked))}${watermarkHtml}${buildFooter(idx, totalSheets)}</section>`,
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
      container-type: size;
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
      container-type: size;
    }
    .exact-sheet {
      gap: 10mm;
      padding: 8mm;
    }
    .cut-cell-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2.5mm;
    }
    .cut-cell {
      position: relative;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .cut-cell .card-slot {
      width: 100%;
      height: 100%;
      border: none;
      border-radius: 0;
      padding: 0;
    }
    .cr80-cell {
      width: 85.6mm;
      height: 54.0mm;
    }
    .passport-eu-cell {
      width: 35mm;
      height: 45mm;
    }
    .passport-us-cell {
      width: 50.8mm;
      height: 50.8mm;
    }
    .passport-grid-4 {
      display: grid;
      grid-template-columns: repeat(2, auto);
      gap: 6mm;
      justify-content: center;
      align-content: center;
    }
    .passport-grid-8 {
      display: grid;
      grid-template-columns: repeat(2, auto);
      gap: 5mm 8mm;
      justify-content: center;
      align-content: center;
    }
    .cm {
      position: absolute;
      width: 4mm;
      height: 4mm;
      border-color: rgba(100, 116, 139, 0.55);
      border-style: solid;
      border-width: 0;
      pointer-events: none;
      z-index: 5;
    }
    .cm.tl { top: -1.5mm; left: -1.5mm; border-top-width: 0.4pt; border-left-width: 0.4pt; }
    .cm.tr { top: -1.5mm; right: -1.5mm; border-top-width: 0.4pt; border-right-width: 0.4pt; }
    .cm.bl { bottom: -1.5mm; left: -1.5mm; border-bottom-width: 0.4pt; border-left-width: 0.4pt; }
    .cm.br { bottom: -1.5mm; right: -1.5mm; border-bottom-width: 0.4pt; border-right-width: 0.4pt; }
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
