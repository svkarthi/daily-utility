import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { PDFDocument, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib';
import { Platform } from 'react-native';

import {
  persistExternalPdfUri,
  type PickedPdfFile,
} from '../../pdfreader/services/pdfFileService';
import {
  PDF_QUALITY_PRESETS,
  type DocLayout,
  type PdfExtraOptions,
  type PdfQuality,
  type ScannedDocument,
  type ScannedPage,
} from '../types';
import { buildPdfHtml, sanitizePdfFilename } from '../utils/docUtils';
import { renderPageForExport } from './pageRenderService';

export type PdfExportOptions = {
  quality?: PdfQuality;
  layout?: DocLayout;
} & PdfExtraOptions;

async function resolveExportedPage(
  page: ScannedPage,
  quality: PdfQuality,
): Promise<{ page: ScannedPage; dataUri: string; burnedIn: boolean; rotationBaked?: boolean }> {
  const preset = PDF_QUALITY_PRESETS[quality];
  const rendered = await renderPageForExport(page, {
    format: 'jpeg',
    quality,
    maxWidthOverride: preset.maxWidth,
    includeBase64: true,
  });

  if (rendered.uri.startsWith('data:')) {
    return {
      page,
      dataUri: rendered.uri,
      burnedIn: rendered.burnedIn,
      rotationBaked: rendered.rotationBaked,
    };
  }
  if (rendered.base64) {
    return {
      page,
      dataUri: `data:image/jpeg;base64,${rendered.base64}`,
      burnedIn: rendered.burnedIn,
      rotationBaked: rendered.rotationBaked,
    };
  }
  const f = new File(rendered.uri);
  const b64 = await f.base64();
  return {
    page,
    dataUri: `data:image/jpeg;base64,${b64}`,
    burnedIn: rendered.burnedIn,
    rotationBaked: rendered.rotationBaked,
  };
}

function getPrintPageDimensions(pageSize?: PdfExtraOptions['pageSize']): { width?: number; height?: number } {
  if (pageSize === 'letter') return { width: 612, height: 792 };
  if (pageSize === 'fit') return {};
  return { width: 595, height: 842 };
}

function deleteTempPdfSafe(uri?: string | null): void {
  if (!uri || Platform.OS === 'web' || uri.startsWith('data:')) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Ignore best-effort temp cleanup failures
  }
}

export async function exportDocumentAsPdf(
  doc: ScannedDocument,
  options: PdfExportOptions = {},
): Promise<void> {
  if (doc.pages.length === 0) {
    throw new Error('Add at least one page before exporting PDF.');
  }

  const quality: PdfQuality = options.quality ?? 'medium';
  const layout: DocLayout = options.layout ?? doc.layout ?? 'standard';
  const exactPrint = options.exactPrint ?? 'none';

  const resolvedPages = await Promise.all(
    doc.pages.map((page) => resolveExportedPage(page, quality)),
  );

  const html = buildPdfHtml(doc, resolvedPages, layout, {
    pageSize: options.pageSize,
    showPageNumbers: options.showPageNumbers,
    watermarkText: options.watermarkText,
    exactPrint,
  });

  const password = (options.password ?? '').trim();
  const filename = sanitizePdfFilename(doc.title);

  if (Platform.OS === 'web') {
    if (password || exactPrint !== 'none') {
      const pdfDoc = await buildDirectPdfDocument(resolvedPages, { ...options, layout });
      if (password) {
        pdfDoc.encrypt({
          userPassword: password,
          ownerPassword: password,
          permissions: {
            printing: 'highResolution',
            modifying: false,
            copying: true,
          },
        });
      }
      const pdfBytes = await pdfDoc.save();
      if (typeof document !== 'undefined') {
        const a = document.createElement('a');
        a.href = `data:application/pdf;base64,${bytesToBase64(pdfBytes)}`;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      return;
    }

    if (typeof window !== 'undefined') {
      const printWin = window.open('', '_blank');
      if (printWin) {
        printWin.document.open();
        printWin.document.write(html);
        printWin.document.close();
        printWin.focus();
        setTimeout(() => {
          printWin.print();
        }, 350);
        return;
      }
    }
    await Print.printAsync({ html });
    return;
  }

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare && password) {
    throw new Error(
      'Cannot export password-protected PDF because file sharing is unavailable on this device.',
    );
  }

  // Generate Exact Size Print presets directly in PDF points so Android/iOS print scaling
  // never distorts true 1:1 physical mm dimensions (e.g. 85.6 x 54.0 mm CR80, 35 x 45 mm passport).
  if (exactPrint !== 'none') {
    const pdfDoc = await buildDirectPdfDocument(resolvedPages, { ...options, layout });
    if (password) {
      pdfDoc.encrypt({
        userPassword: password,
        ownerPassword: password,
        permissions: {
          printing: 'highResolution',
          modifying: false,
          copying: true,
        },
      });
    }
    const bytes = await pdfDoc.save();
    const namedFile = new File(Paths.cache, filename);
    if (namedFile.exists) {
      namedFile.delete();
    }
    namedFile.create({ overwrite: true });
    await namedFile.write(bytes);
    if (!canShare) {
      await Print.printAsync({ uri: namedFile.uri });
      return;
    }
    await Sharing.shareAsync(namedFile.uri, {
      mimeType: 'application/pdf',
      dialogTitle: `Share ${filename}`,
      UTI: 'com.adobe.pdf',
    });
    return;
  }

  if (!canShare) {
    await Print.printAsync({ html });
    return;
  }

  const { uri: tempPdfUri } = await Print.printToFileAsync({
    html,
    ...getPrintPageDimensions(options.pageSize),
  });

  if (password) {
    // Fail closed for password-protected PDFs: never fall back to unencrypted output.
    const namedFile = new File(Paths.cache, filename);
    try {
      if (namedFile.exists) {
        namedFile.delete();
      }
      const tempFile = new File(tempPdfUri);
      const rawB64 = await tempFile.base64();
      const rawBytes = dataUrlToBytes(rawB64);
      const pdfDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
      pdfDoc.encrypt({
        userPassword: password,
        ownerPassword: password,
        permissions: {
          printing: 'highResolution',
          modifying: false,
          copying: true,
        },
      });
      const encryptedBytes = await pdfDoc.save();
      namedFile.create({ overwrite: true });
      await namedFile.write(encryptedBytes);
    } catch (err) {
      deleteTempPdfSafe(namedFile.uri);
      throw new Error(
        err instanceof Error
          ? `Could not create password-protected PDF: ${err.message}`
          : 'Could not create password-protected PDF. Please try again.',
      );
    } finally {
      deleteTempPdfSafe(tempPdfUri);
    }

    await Sharing.shareAsync(namedFile.uri, {
      mimeType: 'application/pdf',
      dialogTitle: `Share ${filename}`,
      UTI: 'com.adobe.pdf',
    });
    return;
  }

  let shareUri = tempPdfUri;
  let copiedNamed = false;
  try {
    const namedFile = new File(Paths.cache, filename);
    if (namedFile.exists) {
      namedFile.delete();
    }
    const tempFile = new File(tempPdfUri);
    await tempFile.copy(namedFile);
    shareUri = namedFile.uri;
    copiedNamed = true;
  } catch {
    shareUri = tempPdfUri;
  } finally {
    if (copiedNamed) deleteTempPdfSafe(tempPdfUri);
  }

  await Sharing.shareAsync(shareUri, {
    mimeType: 'application/pdf',
    dialogTitle: `Share ${filename}`,
    UTI: 'com.adobe.pdf',
  });
}

/**
 * Generates raw PDF bytes (with layout, quality, page numbers, watermark & optional password)
 * so callers can save directly into a user-chosen folder via the system Files / My Files UI.
 */
export async function generatePdfBytes(
  doc: ScannedDocument,
  options: PdfExportOptions = {},
): Promise<{ filename: string; bytes: Uint8Array }> {
  if (doc.pages.length === 0) {
    throw new Error('Add at least one page before exporting PDF.');
  }

  const quality: PdfQuality = options.quality ?? 'medium';
  const layout: DocLayout = options.layout ?? doc.layout ?? 'standard';
  const exactPrint = options.exactPrint ?? 'none';
  const filename = sanitizePdfFilename(doc.title);
  const password = (options.password ?? '').trim();

  const resolvedPages = await Promise.all(
    doc.pages.map((page) => resolveExportedPage(page, quality)),
  );

  if (Platform.OS === 'web' || exactPrint !== 'none') {
    const pdfDoc = await buildDirectPdfDocument(resolvedPages, { ...options, layout });
    if (password) {
      pdfDoc.encrypt({
        userPassword: password,
        ownerPassword: password,
        permissions: { printing: 'highResolution', modifying: false, copying: true },
      });
    }
    return { filename, bytes: await pdfDoc.save() };
  }

  const html = buildPdfHtml(doc, resolvedPages, layout, {
    pageSize: options.pageSize,
    showPageNumbers: options.showPageNumbers,
    watermarkText: options.watermarkText,
    exactPrint,
  });

  const { uri: tempPdfUri } = await Print.printToFileAsync({
    html,
    ...getPrintPageDimensions(options.pageSize),
  });
  try {
    const tempFile = new File(tempPdfUri);
    const rawB64 = await tempFile.base64();
    const rawBytes = dataUrlToBytes(rawB64);

    if (password) {
      const pdfDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
      pdfDoc.encrypt({
        userPassword: password,
        ownerPassword: password,
        permissions: { printing: 'highResolution', modifying: false, copying: true },
      });
      return { filename, bytes: await pdfDoc.save() };
    }

    return { filename, bytes: rawBytes };
  } finally {
    deleteTempPdfSafe(tempPdfUri);
  }
}

const MM_TO_PT = 72 / 25.4;

function drawCornerCutMarks(
  page: ReturnType<PDFDocument['addPage']>,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const len = 5;
  const gap = 2;
  const color = rgb(0.45, 0.5, 0.58);
  const opts = { thickness: 0.5, color };
  // Align each trim guide directly with the intended edge (x, x + w, y, y + h) and
  // keep the gap strictly along the outward extension so opposing guides measure exact w x h.
  // Bottom-left trim corner (x, y)
  page.drawLine({ start: { x: x - gap - len, y }, end: { x: x - gap, y }, ...opts });
  page.drawLine({ start: { x, y: y - gap - len }, end: { x, y: y - gap }, ...opts });
  // Bottom-right trim corner (x + w, y)
  page.drawLine({ start: { x: x + w + gap, y }, end: { x: x + w + gap + len, y }, ...opts });
  page.drawLine({ start: { x: x + w, y: y - gap - len }, end: { x: x + w, y: y - gap }, ...opts });
  // Top-left trim corner (x, y + h)
  page.drawLine({ start: { x: x - gap - len, y: y + h }, end: { x: x - gap, y: y + h }, ...opts });
  page.drawLine({ start: { x, y: y + h + gap }, end: { x, y: y + h + gap + len }, ...opts });
  // Top-right trim corner (x + w, y + h)
  page.drawLine({ start: { x: x + w + gap, y: y + h }, end: { x: x + w + gap + len, y: y + h }, ...opts });
  page.drawLine({ start: { x: x + w, y: y + h + gap }, end: { x: x + w, y: y + h + gap + len }, ...opts });
}

export async function buildDirectPdfDocument(
  resolvedPages: { page: ScannedPage; dataUri: string; burnedIn: boolean }[],
  options: PdfExportOptions,
): Promise<PDFDocument> {
  const pdfDoc = await PDFDocument.create();
  const isLetter = options.pageSize === 'letter';
  const isFit = options.pageSize === 'fit';
  const PAGE_W = isLetter ? 612 : 595.28; // Letter 8.5x11in or A4 210x297mm
  const PAGE_H = isLetter ? 792 : 841.89;
  const MARGIN = 28;
  const exactPrint = options.exactPrint ?? 'none';
  const layout: DocLayout = options.layout ?? 'standard';
  const watermarkText = (options.watermarkText ?? '').trim();
  const showPageNumbers = Boolean(options.showPageNumbers);
  const needsFont =
    Boolean(watermarkText) || showPageNumbers || exactPrint !== 'none';
  const font = needsFont ? await pdfDoc.embedFont(StandardFonts.HelveticaBold) : null;

  const embedItem = async (dataUri: string) => {
    const bytes = dataUrlToBytes(dataUri);
    return dataUri.startsWith('data:image/png')
      ? pdfDoc.embedPng(bytes)
      : pdfDoc.embedJpg(bytes);
  };

  const applyOverlays = () => {
    const allPages = pdfDoc.getPages();
    const total = allPages.length;
    allPages.forEach((p, idx) => {
      const { width, height } = p.getSize();
      if (watermarkText && font) {
        const fontSize = Math.max(18, Math.min(34, width * 0.055));
        const textWidth = font.widthOfTextAtSize(watermarkText, fontSize);
        const rad = (36 * Math.PI) / 180;
        const cx = width / 2;
        const cy = height / 2;
        p.drawText(watermarkText, {
          x: cx - (textWidth / 2) * Math.cos(rad),
          y: cy - (textWidth / 2) * Math.sin(rad),
          size: fontSize,
          font,
          color: rgb(0.39, 0.45, 0.55),
          opacity: 0.16,
          rotate: degrees(36),
        });
      }
      if (showPageNumbers && font) {
        const label = `${idx + 1} / ${total}`;
        const size = 9;
        const tw = font.widthOfTextAtSize(label, size);
        p.drawText(label, {
          x: width - tw - 18,
          y: 12,
          size,
          font,
          color: rgb(0.39, 0.45, 0.55),
        });
      }
    });
  };

  if (exactPrint === 'idCardCr80') {
    const cardW = 85.6 * MM_TO_PT;
    const cardH = 54.0 * MM_TO_PT;
    const gapY = 14 * MM_TO_PT;
    for (let i = 0; i < resolvedPages.length; i += 2) {
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      const front = await embedItem(resolvedPages[i].dataUri);
      const back = resolvedPages[i + 1] ? await embedItem(resolvedPages[i + 1].dataUri) : null;
      const totalH = back ? cardH * 2 + gapY : cardH;
      const startY = (PAGE_H - totalH) / 2;
      const cardX = (PAGE_W - cardW) / 2;

      const drawSlot = (
        img: Awaited<ReturnType<typeof embedItem>>,
        slotY: number,
        label: string,
      ) => {
        if (font) {
          page.drawText(label, {
            x: cardX,
            y: slotY + cardH + 6,
            size: 7.5,
            font,
            color: rgb(0.39, 0.45, 0.55),
          });
        }
        // Auto-orient portrait ID captures into the landscape 85.6 x 54.0 mm CR80 slot
        if (img.height > img.width * 1.1) {
          const s = Math.min(cardW / img.height, cardH / img.width);
          const dw = img.width * s;
          const dh = img.height * s;
          const vx = cardX + (cardW - dh) / 2;
          const vy = slotY + (cardH - dw) / 2;
          page.drawImage(img, {
            x: vx + dh,
            y: vy,
            width: dw,
            height: dh,
            rotate: degrees(90),
          });
        } else {
          const s = Math.min(cardW / img.width, cardH / img.height);
          const dw = img.width * s;
          const dh = img.height * s;
          page.drawImage(img, {
            x: cardX + (cardW - dw) / 2,
            y: slotY + (cardH - dh) / 2,
            width: dw,
            height: dh,
          });
        }
        drawCornerCutMarks(page, cardX, slotY, cardW, cardH);
      };

      if (back) {
        drawSlot(front, startY + cardH + gapY, 'FRONT · 85.6 × 54.0 mm');
        drawSlot(back, startY, 'BACK · 85.6 × 54.0 mm');
      } else {
        drawSlot(front, startY, 'FRONT · 85.6 × 54.0 mm');
      }
    }
    applyOverlays();
    return pdfDoc;
  }

  if (
    exactPrint === 'passport4Eu' ||
    exactPrint === 'passport8Eu' ||
    exactPrint === 'passport4Us'
  ) {
    const isUs = exactPrint === 'passport4Us';
    const cellW = (isUs ? 50.8 : 35) * MM_TO_PT;
    const cellH = (isUs ? 50.8 : 45) * MM_TO_PT;
    const cols = 2;
    const rows = exactPrint === 'passport8Eu' ? 4 : 2;
    const gapX = (exactPrint === 'passport8Eu' ? 8 : 6) * MM_TO_PT;
    const gapY = (exactPrint === 'passport8Eu' ? 5 : 6) * MM_TO_PT;
    const gridW = cols * cellW + (cols - 1) * gapX;
    const gridH = rows * cellH + (rows - 1) * gapY;
    const startX = (PAGE_W - gridW) / 2;
    const startY = (PAGE_H - gridH) / 2;
    const header = isUs
      ? 'US PASSPORT · 50.8 × 50.8 mm (2 × 2 in)'
      : 'PASSPORT · 35 × 45 mm';

    for (const item of resolvedPages) {
      const img = await embedItem(item.dataUri);
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      if (font) {
        const hw = font.widthOfTextAtSize(header, 8);
        page.drawText(header, {
          x: (PAGE_W - hw) / 2,
          y: startY + gridH + 10,
          size: 8,
          font,
          color: rgb(0.39, 0.45, 0.55),
        });
      }
      const s = Math.min(cellW / img.width, cellH / img.height);
      const dw = img.width * s;
      const dh = img.height * s;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cx = startX + c * (cellW + gapX);
          const cy = startY + r * (cellH + gapY);
          page.drawImage(img, {
            x: cx + (cellW - dw) / 2,
            y: cy + (cellH - dh) / 2,
            width: dw,
            height: dh,
          });
          drawCornerCutMarks(page, cx, cy, cellW, cellH);
        }
      }
    }
    applyOverlays();
    return pdfDoc;
  }

  if (layout === 'idCard') {
    const slotW = PAGE_W - MARGIN * 2;
    const slotGap = 24;
    const slotH = (PAGE_H - MARGIN * 2 - slotGap) / 2;
    for (let i = 0; i < resolvedPages.length; i += 2) {
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      const front = await embedItem(resolvedPages[i].dataUri);
      const back = resolvedPages[i + 1] ? await embedItem(resolvedPages[i + 1].dataUri) : null;
      const drawHalf = (img: Awaited<ReturnType<typeof embedItem>>, slotY: number) => {
        const scale = Math.min(slotW / img.width, slotH / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        page.drawImage(img, {
          x: MARGIN + (slotW - dw) / 2,
          y: slotY + (slotH - dh) / 2,
          width: dw,
          height: dh,
        });
      };
      drawHalf(front, MARGIN + slotH + slotGap);
      if (back) drawHalf(back, MARGIN);
    }
    applyOverlays();
    return pdfDoc;
  }

  for (const item of resolvedPages) {
    const img = await embedItem(item.dataUri);
    if (isFit) {
      const aspect = img.height / Math.max(1, img.width);
      const fitW = PAGE_W;
      const fitH = Math.max(200, Math.min(1684, fitW * aspect));
      const page = pdfDoc.addPage([fitW, fitH]);
      const scale = Math.min(fitW / img.width, fitH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      page.drawImage(img, {
        x: (fitW - drawW) / 2,
        y: (fitH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    } else {
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      const scale = Math.min(
        (PAGE_W - MARGIN * 2) / img.width,
        (PAGE_H - MARGIN * 2) / img.height,
      );
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      page.drawImage(img, {
        x: (PAGE_W - drawW) / 2,
        y: (PAGE_H - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }
  applyOverlays();
  return pdfDoc;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/**
 * Generates a real watermark-free PDF from a ScannedDocument and stores it in
 * the PDF Reader library so it can be opened directly in PdfViewerScreen.
 */
export async function saveScannedDocToPdfReader(
  doc: ScannedDocument,
  options: PdfExportOptions = {},
): Promise<PickedPdfFile> {
  if (doc.pages.length === 0) {
    throw new Error('Add at least one page before opening in PDF Reader.');
  }

  const quality: PdfQuality = options.quality ?? 'medium';
  const layout: DocLayout = options.layout ?? doc.layout ?? 'standard';
  const exactPrint = options.exactPrint ?? 'none';
  const filename = sanitizePdfFilename(doc.title);

  const resolvedPages = await Promise.all(
    doc.pages.map((page) => resolveExportedPage(page, quality)),
  );

  if (Platform.OS === 'web') {
    const pdfDoc = await buildDirectPdfDocument(resolvedPages, { ...options, layout });

    const pdfBytes = await pdfDoc.save();
    return {
      title: doc.title,
      fileName: filename,
      fileUri: `data:application/pdf;base64,${bytesToBase64(pdfBytes)}`,
      fileSizeBytes: pdfBytes.byteLength,
      pageCount: pdfDoc.getPageCount(),
      category: doc.category === 'work' ? 'work' : doc.category === 'bills' ? 'bills' : 'other',
    };
  }

  const expectedPages =
    exactPrint === 'idCardCr80' || (exactPrint === 'none' && layout === 'idCard')
      ? Math.ceil(doc.pages.length / 2)
      : doc.pages.length;

  if (exactPrint !== 'none') {
    const pdfDoc = await buildDirectPdfDocument(resolvedPages, { ...options, layout });
    const bytes = await pdfDoc.save();
    const tempFile = new File(Paths.cache, `exact_${Date.now()}_${filename}`);
    tempFile.create({ overwrite: true });
    await tempFile.write(bytes);
    try {
      const persisted = await persistExternalPdfUri(tempFile.uri, filename);
      return {
        ...persisted,
        title: doc.title,
        pageCount: persisted.pageCount || pdfDoc.getPageCount(),
        category: doc.category === 'work' ? 'work' : doc.category === 'bills' ? 'bills' : 'other',
      };
    } finally {
      deleteTempPdfSafe(tempFile.uri);
    }
  }

  const html = buildPdfHtml(doc, resolvedPages, layout, {
    pageSize: options.pageSize,
    showPageNumbers: options.showPageNumbers,
    watermarkText: options.watermarkText,
    exactPrint,
  });
  const { uri: tempPdfUri } = await Print.printToFileAsync({
    html,
    ...getPrintPageDimensions(options.pageSize),
  });
  try {
    const persisted = await persistExternalPdfUri(tempPdfUri, filename);
    return {
      ...persisted,
      title: doc.title,
      pageCount: persisted.pageCount || expectedPages,
      category: doc.category === 'work' ? 'work' : doc.category === 'bills' ? 'bills' : 'other',
    };
  } finally {
    deleteTempPdfSafe(tempPdfUri);
  }
}
