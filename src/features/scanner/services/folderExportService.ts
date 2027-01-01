import { Directory, File } from 'expo-file-system';
import { Platform } from 'react-native';

import type { PdfQuality, ScannedDocument } from '../types';
import { buildDocxBytes, exportDocumentAsDocx } from './docxExportService';
import {
  renderNativeImageFile,
  sanitizeImageBaseName,
  saveDocumentImagesToGallery,
  type ImageExportFormat,
} from './imageExportService';
import {
  exportDocumentAsPdf,
  generatePdfBytes,
  type PdfExportOptions,
} from './pdfExportService';

export type FolderExportResult =
  | { cancelled: true }
  | { cancelled: false; savedCount: number; folderName: string };

function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

function getReadableFolderName(dir: Directory): string {
  try {
    const raw = dir.name || dir.uri;
    const decoded = decodeURIComponent(raw);
    const parts = decoded.split(/[/:]/).filter(Boolean);
    return parts[parts.length - 1] || 'selected folder';
  } catch {
    return 'selected folder';
  }
}

async function pickTargetDirectory(): Promise<Directory | null> {
  if (typeof Directory.pickDirectoryAsync !== 'function') {
    throw new Error('Folder picker is not available on this device.');
  }
  try {
    const picked = await Directory.pickDirectoryAsync();
    return picked ?? null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // User backed out of Android My Files / Files picker — treat as clean cancel
    if (/cancel|dismiss|abort|no directory/i.test(msg)) {
      return null;
    }
    throw err;
  }
}

async function writeFileToDirectory(
  dir: Directory,
  filename: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<void> {
  const dest = dir.createFile(filename, mimeType);
  await dest.write(bytes);
}

/**
 * Opens the native Android "My Files" / "Files" (or iOS Files) folder picker
 * and saves the exported PDF directly into the user's chosen folder.
 */
export async function saveDocumentPdfToFolder(
  doc: ScannedDocument,
  options: PdfExportOptions = {},
): Promise<FolderExportResult> {
  if (Platform.OS === 'web') {
    await exportDocumentAsPdf(doc, options);
    return { cancelled: false, savedCount: 1, folderName: 'Downloads' };
  }

  const dir = await pickTargetDirectory();
  if (!dir) return { cancelled: true };

  const { filename, bytes } = await generatePdfBytes(doc, options);
  await writeFileToDirectory(dir, filename, 'application/pdf', bytes);
  return { cancelled: false, savedCount: 1, folderName: getReadableFolderName(dir) };
}

/**
 * Opens the native folder picker and saves the exported Word (.docx) directly there.
 */
export async function saveDocumentDocxToFolder(
  doc: ScannedDocument,
): Promise<FolderExportResult> {
  if (doc.pages.length === 0 && !doc.ocrText?.trim()) {
    throw new Error('Add at least one page before exporting Word (.docx).');
  }
  if (Platform.OS === 'web') {
    await exportDocumentAsDocx(doc);
    return { cancelled: false, savedCount: 1, folderName: 'Downloads' };
  }

  const dir = await pickTargetDirectory();
  if (!dir) return { cancelled: true };

  const bytes = await buildDocxBytes(doc);
  const cleanTitle = sanitizeImageBaseName(doc.title);
  await writeFileToDirectory(
    dir,
    `${cleanTitle}.docx`,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes,
  );
  return { cancelled: false, savedCount: 1, folderName: getReadableFolderName(dir) };
}

/**
 * Opens the native folder picker and saves all (or a selected) scan page(s)
 * as full-quality JPG or PNG directly into the user's chosen folder.
 */
export async function saveDocumentImagesToFolder(
  doc: ScannedDocument,
  options: { format?: ImageExportFormat; quality?: PdfQuality; pageIndex?: number } = {},
): Promise<FolderExportResult> {
  if (doc.pages.length === 0) {
    throw new Error('Add at least one page before saving.');
  }

  const format: ImageExportFormat = options.format ?? 'jpeg';
  const quality: PdfQuality = options.quality ?? 'high';
  const ext = format === 'png' ? 'png' : 'jpg';
  const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';

  if (Platform.OS === 'web') {
    const count = await saveDocumentImagesToGallery(doc, options);
    return { cancelled: false, savedCount: count, folderName: 'Downloads' };
  }

  const dir = await pickTargetDirectory();
  if (!dir) return { cancelled: true };

  const baseName = sanitizeImageBaseName(doc.title);
  const targets =
    typeof options.pageIndex === 'number' && doc.pages[options.pageIndex]
      ? [{ page: doc.pages[options.pageIndex], index: options.pageIndex }]
      : doc.pages.map((page, index) => ({ page, index }));

  for (const { page, index } of targets) {
    const filename = `${baseName}_p${index + 1}.${ext}`;
    const renderedUri = await renderNativeImageFile(page, filename, format, quality);
    const srcFile = new File(renderedUri);
    const b64 = await srcFile.base64();
    await writeFileToDirectory(dir, filename, mimeType, base64ToUint8Array(b64));
  }

  return {
    cancelled: false,
    savedCount: targets.length,
    folderName: getReadableFolderName(dir),
  };
}
