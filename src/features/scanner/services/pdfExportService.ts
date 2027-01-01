import { File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { PDFDocument } from '@cantoo/pdf-lib';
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

export type PdfExportOptions = {
  quality?: PdfQuality;
  layout?: DocLayout;
} & PdfExtraOptions;

async function compressWebDataUri(
  uri: string,
  maxWidth: number,
  jpegQuality: number,
): Promise<string> {
  if (typeof document === 'undefined') return uri;
  return new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(uri);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', jpegQuality));
      } catch {
        resolve(uri);
      }
    };
    img.onerror = () => resolve(uri);
    img.src = uri;
  });
}

async function resolveCompressedPageDataUri(
  page: ScannedPage,
  quality: PdfQuality,
): Promise<string> {
  const preset = PDF_QUALITY_PRESETS[quality];

  if (Platform.OS === 'web') {
    if (quality === 'high' && page.uri.startsWith('data:')) {
      return page.uri;
    }
    return compressWebDataUri(page.uri, preset.maxWidth, preset.jpegQuality);
  }

  // Native: compress & resize with expo-image-manipulator before encoding to base64
  try {
    const manipulated = await manipulateAsync(
      page.uri,
      [{ resize: { width: preset.maxWidth } }],
      {
        compress: preset.jpegQuality,
        format: SaveFormat.JPEG,
        base64: true,
      },
    );
    if (manipulated.base64) {
      return `data:image/jpeg;base64,${manipulated.base64}`;
    }
    const f = new File(manipulated.uri);
    const b64 = await f.base64();
    return `data:image/jpeg;base64,${b64}`;
  } catch {
    if (page.uri.startsWith('data:')) return page.uri;
    const f = new File(page.uri);
    const b64 = await f.base64();
    return `data:image/jpeg;base64,${b64}`;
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

  const resolvedPages = await Promise.all(
    doc.pages.map(async (page) => ({
      page,
      dataUri: await resolveCompressedPageDataUri(page, quality),
    })),
  );

  const html = buildPdfHtml(doc, resolvedPages, layout, {
    pageSize: options.pageSize,
    showPageNumbers: options.showPageNumbers,
    watermarkText: options.watermarkText,
  });

  const password = (options.password ?? '').trim();

  if (Platform.OS === 'web') {
    if (password) {
      const pdfDoc = await PDFDocument.create();
      const A4_W = 595.28;
      const A4_H = 841.89;
      const MARGIN = 28;

      for (const item of resolvedPages) {
        const bytes = dataUrlToBytes(item.dataUri);
        const isPng = item.dataUri.startsWith('data:image/png');
        const img = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
        const page = pdfDoc.addPage([A4_W, A4_H]);
        const scale = Math.min((A4_W - MARGIN * 2) / img.width, (A4_H - MARGIN * 2) / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        page.drawImage(img, {
          x: (A4_W - drawW) / 2,
          y: (A4_H - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }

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
      namedFile.write(encryptedBytes);
    } else {
      tempFile.copy(namedFile);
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
    doc.pages.map(async (page) => ({
      page,
      dataUri: await resolveCompressedPageDataUri(page, quality),
    })),
  );

  if (Platform.OS === 'web') {
    const pdfDoc = await PDFDocument.create();
    const A4_W = 595.28;
    const A4_H = 841.89;
    const MARGIN = 28;
    for (const item of resolvedPages) {
      const imgBytes = dataUrlToBytes(item.dataUri);
      const isPng = item.dataUri.startsWith('data:image/png');
      const img = isPng ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);
      const page = pdfDoc.addPage([A4_W, A4_H]);
      const scale = Math.min((A4_W - MARGIN * 2) / img.width, (A4_H - MARGIN * 2) / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      page.drawImage(img, {
        x: (A4_W - drawW) / 2,
        y: (A4_H - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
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
    doc.pages.map(async (page) => ({
      page,
      dataUri: await resolveCompressedPageDataUri(page, quality),
    })),
  );

  if (Platform.OS === 'web') {
    const pdfDoc = await PDFDocument.create();
    const A4_W = 595.28;
    const A4_H = 841.89;
    const MARGIN = 28;

    for (const item of resolvedPages) {
      const bytes = dataUrlToBytes(item.dataUri);
      const isPng = item.dataUri.startsWith('data:image/png');
      const img = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
      const page = pdfDoc.addPage([A4_W, A4_H]);
      const maxW = A4_W - MARGIN * 2;
      const maxH = A4_H - MARGIN * 2;
      const scale = Math.min(maxW / img.width, maxH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      page.drawImage(img, {
        x: (A4_W - drawW) / 2,
        y: (A4_H - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }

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
