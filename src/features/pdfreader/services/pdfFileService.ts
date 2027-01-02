import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { degrees, PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';
import { Platform } from 'react-native';

import type { SavedPdf } from '../types';
import { guessPdfCategory, stripPdfExtension } from '../utils/pdfUtils';

export type PickedPdfFile = {
  title: string;
  fileName: string;
  fileUri: string;
  fileSizeBytes: number;
  pageCount: number;
  category: SavedPdf['category'];
};

function sanitizeFileName(name: string): string {
  const base = name.replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9._ -]+/g, '').trim() || 'document';
  return `${base.replace(/\s+/g, '_').slice(0, 64)}.pdf`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

async function readWebBlobAsDataUrl(uri: string): Promise<{ dataUrl: string; size: number }> {
  if (uri.startsWith('data:')) {
    const b64 = uri.split(',')[1] || '';
    return { dataUrl: uri, size: Math.floor((b64.length * 3) / 4) };
  }
  const resp = await fetch(uri);
  const blob = await resp.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read PDF file in browser.'));
    reader.readAsDataURL(blob);
  });
  return { dataUrl, size: blob.size };
}

async function getPageCountSafe(base64OrDataUrl: string): Promise<number> {
  try {
    const bytes = base64ToBytes(base64OrDataUrl);
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    return doc.getPageCount();
  } catch {
    return 0;
  }
}

export async function readPdfAsBase64(uri: string): Promise<string> {
  if (uri.startsWith('data:')) {
    return uri.includes(',') ? uri.split(',')[1] : uri;
  }
  if (Platform.OS === 'web') {
    const { dataUrl } = await readWebBlobAsDataUrl(uri);
    return dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  }
  const file = new File(uri);
  return await file.base64();
}

async function writePdfBytesToLibrary(
  bytes: Uint8Array,
  rawFileName: string,
): Promise<{ fileUri: string; fileName: string; fileSizeBytes: number }> {
  const fileName = sanitizeFileName(rawFileName);
  const b64 = bytesToBase64(bytes);

  if (Platform.OS === 'web') {
    return {
      fileUri: `data:application/pdf;base64,${b64}`,
      fileName,
      fileSizeBytes: bytes.byteLength,
    };
  }

  const libDir = new Directory(Paths.document, 'pdf-library');
  if (!libDir.exists) {
    libDir.create({ intermediates: true });
  }
  const dest = new File(
    libDir,
    `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${fileName}`,
  );
  dest.create({ overwrite: true });
  await dest.write(bytes);
  return {
    fileUri: dest.uri,
    fileName,
    fileSizeBytes: bytes.byteLength,
  };
}

export async function persistExternalPdfUri(
  sourceUri: string,
  rawName?: string,
): Promise<PickedPdfFile> {
  const fallbackName =
    rawName?.trim() ||
    decodeURIComponent(sourceUri.split('/').pop()?.split('?')[0] || 'Document.pdf');
  const fileName = sanitizeFileName(fallbackName);
  const title = stripPdfExtension(fallbackName);

  if (Platform.OS === 'web') {
    const { dataUrl, size } = await readWebBlobAsDataUrl(sourceUri);
    const pageCount = await getPageCountSafe(dataUrl);
    return {
      title,
      fileName,
      fileUri: dataUrl,
      fileSizeBytes: size,
      pageCount,
      category: guessPdfCategory(title),
    };
  }

  let storedUri = sourceUri;
  let sizeBytes = 0;

  try {
    if (!sourceUri.includes('/pdf-library/')) {
      const libDir = new Directory(Paths.document, 'pdf-library');
      if (!libDir.exists) {
        libDir.create({ intermediates: true });
      }
      const dest = new File(
        libDir,
        `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${fileName}`,
      );
      try {
        const src = new File(sourceUri);
        await src.copy(dest);
        storedUri = dest.uri;
        sizeBytes = dest.size ?? 0;
      } catch (copyErr) {
        try {
          if (dest.exists) dest.delete();
        } catch {
          // ignore cleanup failure
        }
        throw new Error(
          copyErr instanceof Error && copyErr.message
            ? `Could not save PDF to app storage: ${copyErr.message}`
            : 'Could not save PDF to app storage. Check available storage space and try again.',
        );
      }
    } else {
      const f = new File(sourceUri);
      sizeBytes = f.size ?? 0;
    }
  } catch (err) {
    throw err instanceof Error ? err : new Error('Could not save PDF to app storage.');
  }

  let pageCount = 0;
  try {
    const b64 = await readPdfAsBase64(storedUri);
    pageCount = await getPageCountSafe(b64);
    if (!sizeBytes) {
      sizeBytes = Math.floor((b64.length * 3) / 4);
    }
  } catch {
    pageCount = 0;
  }

  return {
    title,
    fileName,
    fileUri: storedUri,
    fileSizeBytes: sizeBytes,
    pageCount,
    category: guessPdfCategory(title),
  };
}

export async function pickPdfDocuments(): Promise<PickedPdfFile[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    multiple: true,
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return [];
  }

  const imported: PickedPdfFile[] = [];
  for (const asset of result.assets) {
    const item = await persistExternalPdfUri(asset.uri, asset.name);
    if (asset.size && asset.size > 0 && !item.fileSizeBytes) {
      item.fileSizeBytes = asset.size;
    }
    imported.push(item);
  }
  return imported;
}

/**
 * Matches an incoming PDF against existing library entries by ID, exact URI, or
 * (when filename and byte size match) full byte-for-byte content equality.
 * Prevents two distinct PDFs that happen to share a filename & byte count from aliasing.
 */
export async function findMatchingPdfByContent(
  items: SavedPdf[],
  candidate: {
    id?: string;
    fileUri: string;
    fileName?: string;
    fileSizeBytes?: number;
  },
): Promise<SavedPdf | undefined> {
  const cleanId = candidate.id?.trim();
  if (cleanId) {
    const byId = items.find((p) => p.id === cleanId);
    if (byId) return byId;
    if (cleanId.startsWith('scan_pdf_')) return undefined;
  }

  const userItems = items.filter((p) => !p.id.startsWith('scan_pdf_'));
  const cleanUri = candidate.fileUri.trim();
  if (cleanUri) {
    const byUri = userItems.find((p) => p.fileUri === cleanUri);
    if (byUri) return byUri;
  }

  const cleanName = candidate.fileName?.trim().toLowerCase();
  const size = candidate.fileSizeBytes ?? 0;
  if (!cleanName || size <= 0) return undefined;

  const narrowed = userItems.filter(
    (p) => p.fileName.trim().toLowerCase() === cleanName && p.fileSizeBytes === size,
  );
  if (narrowed.length === 0) return undefined;

  let candidateB64: string;
  try {
    candidateB64 = await readPdfAsBase64(cleanUri);
  } catch {
    return undefined;
  }
  if (!candidateB64) return undefined;

  for (const existing of narrowed) {
    try {
      const existingB64 = await readPdfAsBase64(existing.fileUri);
      if (existingB64 === candidateB64) {
        return existing;
      }
    } catch {
      // Unreadable existing file cannot match
    }
  }
  return undefined;
}

export async function sharePdfFile(pdf: SavedPdf): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') return;
    const b64 = await readPdfAsBase64(pdf.fileUri);
    const a = document.createElement('a');
    a.href = `data:application/pdf;base64,${b64}`;
    a.download = sanitizeFileName(pdf.fileName || pdf.title);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('Sharing is not available on this device.');
  }

  const filename = sanitizeFileName(pdf.fileName || pdf.title);
  let shareUri = pdf.fileUri;
  try {
    const cacheCopy = new File(Paths.cache, filename);
    if (cacheCopy.exists) {
      cacheCopy.delete();
    }
    const src = new File(pdf.fileUri);
    await src.copy(cacheCopy);
    shareUri = cacheCopy.uri;
  } catch {
    shareUri = pdf.fileUri;
  }

  await Sharing.shareAsync(shareUri, {
    mimeType: 'application/pdf',
    dialogTitle: `Share ${filename}`,
    UTI: 'com.adobe.pdf',
  });
}

export async function printPdfFile(pdf: SavedPdf): Promise<void> {
  if (Platform.OS === 'web') {
    const b64 = await readPdfAsBase64(pdf.fileUri);
    const bytes = base64ToBytes(b64);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (win) {
      win.focus();
      setTimeout(() => {
        try {
          win.print();
        } catch {
          // User can print directly from opened PDF tab
        }
      }, 400);
    }
    return;
  }
  await Print.printAsync({ uri: pdf.fileUri });
}

/**
 * Offline PDF Merge (Acrobat-style tool) powered by pdf-lib.
 */
export async function mergePdfDocuments(
  pdfs: SavedPdf[],
  outputTitle: string,
): Promise<PickedPdfFile> {
  if (pdfs.length < 2) {
    throw new Error('Select at least 2 PDFs to merge.');
  }
  const merged = await PDFDocument.create();
  for (const pdf of pdfs) {
    const b64 = await readPdfAsBase64(pdf.fileUri);
    const srcDoc = await PDFDocument.load(base64ToBytes(b64), { ignoreEncryption: true });
    const copied = await merged.copyPages(srcDoc, srcDoc.getPageIndices());
    for (const page of copied) {
      merged.addPage(page);
    }
  }
  const savedBytes = await merged.save();
  const title = outputTitle.trim() || `Merged (${pdfs.length} PDFs)`;
  const written = await writePdfBytesToLibrary(savedBytes, `${title}.pdf`);

  return {
    title,
    fileName: written.fileName,
    fileUri: written.fileUri,
    fileSizeBytes: written.fileSizeBytes,
    pageCount: merged.getPageCount(),
    category: pdfs[0]?.category ?? 'work',
  };
}

/**
 * Offline PDF Split / Extract Page Range (Acrobat-style tool) powered by pdf-lib.
 */
export async function extractPdfPageRange(
  pdf: SavedPdf,
  pages1Based: number[],
  outputTitle: string,
): Promise<PickedPdfFile> {
  if (pages1Based.length === 0) {
    throw new Error('Enter at least one valid page number or range (e.g., 1-3, 5).');
  }
  const b64 = await readPdfAsBase64(pdf.fileUri);
  const srcDoc = await PDFDocument.load(base64ToBytes(b64), { ignoreEncryption: true });
  const total = srcDoc.getPageCount();
  const indices = pages1Based
    .filter((p) => p >= 1 && p <= total)
    .map((p) => p - 1);

  if (indices.length === 0) {
    throw new Error(`No valid pages in range (this PDF has ${total} pages).`);
  }

  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(srcDoc, indices);
  for (const page of copied) {
    outDoc.addPage(page);
  }
  const savedBytes = await outDoc.save();
  const title = outputTitle.trim() || `${pdf.title} (Extracted)`;
  const written = await writePdfBytesToLibrary(savedBytes, `${title}.pdf`);

  return {
    title,
    fileName: written.fileName,
    fileUri: written.fileUri,
    fileSizeBytes: written.fileSizeBytes,
    pageCount: outDoc.getPageCount(),
    category: pdf.category,
  };
}

function hexToPdfRgb(hex: string) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(
    Number.isFinite(r) ? r : 0.11,
    Number.isFinite(g) ? g : 0.3,
    Number.isFinite(b) ? b : 0.85,
  );
}

/**
 * Stamps a vector E-Signature (from SignaturePadModal SVG) and/or Anti-Theft diagonal
 * watermark and/or Password encryption onto any existing PDF offline.
 */
export async function signOrStampExistingPdf(
  pdf: SavedPdf,
  options: {
    page1Based: number;
    signatureSvg?: string;
    signatureImageUri?: string;
    stampText?: string;
    password?: string;
  },
): Promise<PickedPdfFile> {
  const b64 = await readPdfAsBase64(pdf.fileUri);
  const pdfDoc = await PDFDocument.load(base64ToBytes(b64), { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  if (pages.length === 0) {
    throw new Error('This PDF has no pages.');
  }

  const pageIdx = Math.max(0, Math.min(pages.length - 1, options.page1Based - 1));
  const targetPage = pages[pageIdx];
  const { width: pageW } = targetPage.getSize();

  if (options.signatureImageUri) {
    let pngBytes: Uint8Array;
    if (options.signatureImageUri.startsWith('data:')) {
      const b64Img = options.signatureImageUri.split(',')[1] ?? '';
      pngBytes = base64ToBytes(b64Img);
    } else {
      const f = new File(options.signatureImageUri);
      const b64Img = await f.base64();
      pngBytes = base64ToBytes(b64Img);
    }
    const pngImg = await pdfDoc.embedPng(pngBytes);
    const maxW = Math.min(180, pageW * 0.35);
    const maxH = 90;
    const scale = Math.min(maxW / Math.max(1, pngImg.width), maxH / Math.max(1, pngImg.height));
    const drawW = pngImg.width * scale;
    const drawH = pngImg.height * scale;
    targetPage.drawImage(pngImg, {
      x: pageW - drawW - 36,
      y: 44,
      width: drawW,
      height: drawH,
    });
  } else if (options.signatureSvg) {
    const vbMatch = options.signatureSvg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/);
    const svgW = vbMatch ? Math.max(1, parseFloat(vbMatch[1])) : 320;
    const svgH = vbMatch ? Math.max(1, parseFloat(vbMatch[2])) : 160;

    const targetW = Math.min(180, pageW * 0.35);
    const scale = targetW / svgW;
    const targetH = svgH * scale;
    const originX = pageW - targetW - 36;
    const originY = 44 + targetH;

    const pathRegex = /<path[^>]*d="([^"]+)"[^>]*stroke="([^"]+)"/g;
    let match: RegExpExecArray | null;
    while ((match = pathRegex.exec(options.signatureSvg)) !== null) {
      const d = match[1];
      const strokeHex = match[2];
      targetPage.drawSvgPath(d, {
        x: originX,
        y: originY,
        scale,
        borderColor: hexToPdfRgb(strokeHex),
        borderWidth: 2.2,
      });
    }
  }

  const stamp = (options.stampText ?? '').trim();
  if (stamp) {
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontSize = Math.max(22, Math.min(36, Math.round(pageW / 16)));
    const textWidth = font.widthOfTextAtSize(stamp.toUpperCase(), fontSize);
    for (const p of pages) {
      const { width: pw, height: ph } = p.getSize();
      p.drawText(stamp.toUpperCase(), {
        x: Math.max(24, (pw - textWidth * 0.85) / 2),
        y: ph * 0.45,
        size: fontSize,
        font,
        color: rgb(0.43, 0.16, 0.85),
        opacity: 0.22,
        rotate: degrees(30),
      });
    }
  }

  const pwd = (options.password ?? '').trim();
  if (pwd) {
    pdfDoc.encrypt({
      userPassword: pwd,
      ownerPassword: pwd,
      permissions: {
        printing: 'highResolution',
        modifying: false,
        copying: true,
      },
    });
  }

  const savedBytes = await pdfDoc.save();
  const suffix = options.signatureImageUri || options.signatureSvg ? 'Signed' : pwd ? 'Locked' : 'Stamped';
  const title = `${pdf.title} (${suffix})`;
  const written = await writePdfBytesToLibrary(savedBytes, `${title}.pdf`);

  return {
    title,
    fileName: written.fileName,
    fileUri: written.fileUri,
    fileSizeBytes: written.fileSizeBytes,
    pageCount: pdfDoc.getPageCount(),
    category: pdf.category,
  };
}
