import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { PDFDocument, rgb } from '@cantoo/pdf-lib';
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
): Promise<{ page: ScannedPage; dataUri: string; burnedIn: boolean }> {
  const preset = PDF_QUALITY_PRESETS[quality];
  const rendered = await renderPageForExport(page, {
    format: 'jpeg',
    quality,
    maxWidthOverride: preset.maxWidth,
    includeBase64: true,
  });

  if (rendered.uri.startsWith('data:')) {
    return { page, dataUri: rendered.uri, burnedIn: rendered.burnedIn };
  }
  if (rendered.base64) {
    return {
      page,
      dataUri: `data:image/jpeg;base64,${rendered.base64}`,
      burnedIn: rendered.burnedIn,
    };
  }
  const f = new File(rendered.uri);
  const b64 = await f.base64();
  return {
    page,
    dataUri: `data:image/jpeg;base64,${b64}`,
    burnedIn: rendered.burnedIn,
  };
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

  const resolvedPages = await Promise.all(
    doc.pages.map((page) => resolveExportedPage(page, quality)),
  );

  const html = buildPdfHtml(doc, resolvedPages, layout, {
    pageSize: options.pageSize,
    showPageNumbers: options.showPageNumbers,
    watermarkText: options.watermarkText,
    exactPrint: options.exactPrint,
  });

  const password = (options.password ?? '').trim();

  if (Platform.OS === 'web') {
    if (password) {
      const pdfDoc = await buildWebPdfDocument(resolvedPages, options);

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
      const filename = sanitizePdfFilename(doc.title);
      if (typeof document !== 'undefined') {
        const a = document.createElement('a');
        a.href = `data:application/pdf;base64,${bytesToBase64(encryptedBytes)}`;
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

  const { uri: tempPdfUri } = await Print.printToFileAsync({ html });
  const filename = sanitizePdfFilename(doc.title);

  let shareUri = tempPdfUri;
  try {
    const namedFile = new File(Paths.cache, filename);
    if (namedFile.exists) {
      namedFile.delete();
    }
    const tempFile = new File(tempPdfUri);
    if (password) {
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
    } else {
      await tempFile.copy(namedFile);
    }
    shareUri = namedFile.uri;
  } catch {
    shareUri = tempPdfUri;
  }

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    await Print.printAsync({ html });
    return;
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
  const filename = sanitizePdfFilename(doc.title);
  const password = (options.password ?? '').trim();

  const resolvedPages = await Promise.all(
    doc.pages.map((page) => resolveExportedPage(page, quality)),
  );

  if (Platform.OS === 'web') {
    const pdfDoc = await buildWebPdfDocument(resolvedPages, options);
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
    exactPrint: options.exactPrint,
  });

  const { uri: tempPdfUri } = await Print.printToFileAsync({ html });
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
}

const MM_TO_PT = 72 / 25.4;

function drawCornerCutMarks(
  page: ReturnType<PDFDocument['addPage']>,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const len = 8;
  const gap = 2;
  const color = rgb(0.45, 0.5, 0.58);
  const opts = { thickness: 0.5, color };
  // Bottom-left
  page.drawLine({ start: { x: x - gap, y: y - gap }, end: { x: x + len, y: y - gap }, ...opts });
  page.drawLine({ start: { x: x - gap, y: y - gap }, end: { x: x - gap, y: y + len }, ...opts });
  // Bottom-right
  page.drawLine({ start: { x: x + w + gap, y: y - gap }, end: { x: x + w - len, y: y - gap }, ...opts });
  page.drawLine({ start: { x: x + w + gap, y: y - gap }, end: { x: x + w + gap, y: y + len }, ...opts });
  // Top-left
  page.drawLine({ start: { x: x - gap, y: y + h + gap }, end: { x: x + len, y: y + h + gap }, ...opts });
  page.drawLine({ start: { x: x - gap, y: y + h + gap }, end: { x: x - gap, y: y + h - len }, ...opts });
  // Top-right
  page.drawLine({ start: { x: x + w + gap, y: y + h + gap }, end: { x: x + w - len, y: y + h + gap }, ...opts });
  page.drawLine({ start: { x: x + w + gap, y: y + h + gap }, end: { x: x + w + gap, y: y + h - len }, ...opts });
}

async function buildWebPdfDocument(
  resolvedPages: { page: ScannedPage; dataUri: string; burnedIn: boolean }[],
  options: PdfExportOptions,
): Promise<PDFDocument> {
  const pdfDoc = await PDFDocument.create();
  const isLetter = options.pageSize === 'letter';
  const PAGE_W = isLetter ? 612 : 595.28;
  const PAGE_H = isLetter ? 792 : 841.89;
  const MARGIN = 28;
  const exactPrint = options.exactPrint ?? 'none';

  const embedItem = async (dataUri: string) => {
    const bytes = dataUrlToBytes(dataUri);
    return dataUri.startsWith('data:image/png')
      ? pdfDoc.embedPng(bytes)
      : pdfDoc.embedJpg(bytes);
  };

  if (exactPrint === 'idCardCr80') {
    const cardW = 85.6 * MM_TO_PT;
    const cardH = 54.0 * MM_TO_PT;
    const gapY = 12 * MM_TO_PT;
    for (let i = 0; i < resolvedPages.length; i += 2) {
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      const front = await embedItem(resolvedPages[i].dataUri);
      const back = resolvedPages[i + 1] ? await embedItem(resolvedPages[i + 1].dataUri) : null;
      const totalH = back ? cardH * 2 + gapY : cardH;
      const startY = (PAGE_H - totalH) / 2;
      const cardX = (PAGE_W - cardW) / 2;

      const drawSlot = (img: Awaited<ReturnType<typeof embedItem>>, slotY: number) => {
        const s = Math.min(cardW / img.width, cardH / img.height);
        const dw = img.width * s;
        const dh = img.height * s;
        page.drawImage(img, {
          x: cardX + (cardW - dw) / 2,
          y: slotY + (cardH - dh) / 2,
          width: dw,
          height: dh,
        });
        drawCornerCutMarks(page, cardX, slotY, cardW, cardH);
      };

      if (back) {
        drawSlot(front, startY + cardH + gapY);
        drawSlot(back, startY);
      } else {
        drawSlot(front, startY);
      }
    }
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
    const gapX = 8 * MM_TO_PT;
    const gapY = 6 * MM_TO_PT;
    const gridW = cols * cellW + (cols - 1) * gapX;
    const gridH = rows * cellH + (rows - 1) * gapY;
    const startX = (PAGE_W - gridW) / 2;
    const startY = (PAGE_H - gridH) / 2;

    for (const item of resolvedPages) {
      const img = await embedItem(item.dataUri);
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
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
    return pdfDoc;
  }

  for (const item of resolvedPages) {
    const img = await embedItem(item.dataUri);
    const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    const scale = Math.min((PAGE_W - MARGIN * 2) / img.width, (PAGE_H - MARGIN * 2) / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    page.drawImage(img, {
      x: (PAGE_W - drawW) / 2,
      y: (PAGE_H - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }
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
  const filename = sanitizePdfFilename(doc.title);

  const resolvedPages = await Promise.all(
    doc.pages.map((page) => resolveExportedPage(page, quality)),
  );

  if (Platform.OS === 'web') {
    const pdfDoc = await buildWebPdfDocument(resolvedPages, options);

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

  const html = buildPdfHtml(doc, resolvedPages, layout, {
    pageSize: options.pageSize,
    showPageNumbers: options.showPageNumbers,
    watermarkText: options.watermarkText,
    exactPrint: options.exactPrint,
  });
  const { uri: tempPdfUri } = await Print.printToFileAsync({ html });
  const persisted = await persistExternalPdfUri(tempPdfUri, filename);
  return {
    ...persisted,
    title: doc.title,
    pageCount: persisted.pageCount || doc.pages.length,
    category: doc.category === 'work' ? 'work' : doc.category === 'bills' ? 'bills' : 'other',
  };
}
