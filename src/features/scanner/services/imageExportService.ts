import { File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { PdfQuality, ScannedDocument, ScannedPage } from '../types';
import { renderPageForExport } from './pageRenderService';

export type ImageExportFormat = 'jpeg' | 'png';

export type ImageExportOptions = {
  format?: ImageExportFormat;
  quality?: PdfQuality;
};

export function sanitizeImageBaseName(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[^a-zA-Z0-9 _-]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 48);
  return cleaned || 'Scanned_Doc';
}

function triggerWebDownload(dataUrl: string, filename: string): void {
  if (typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Renders a scanned page with all edits (filters, rotation, redactions, whiteout,
 * highlights, signatures) burned into the output pixels, and copies it into cache
 * under the requested filename. Awaits Expo SDK 58 async `File.copy()`.
 */
export async function renderNativeImageFile(
  page: ScannedPage,
  filename: string,
  format: ImageExportFormat,
  quality: PdfQuality,
): Promise<string> {
  const rendered = await renderPageForExport(page, { format, quality });

  try {
    const namedFile = new File(Paths.cache, filename);
    if (namedFile.exists) {
      namedFile.delete();
    }
    const srcFile = new File(rendered.uri);
    await srcFile.copy(namedFile);
    return namedFile.uri;
  } catch {
    return rendered.uri;
  }
}

export async function exportPageAsImage(
  docTitle: string,
  page: ScannedPage,
  pageIndex: number,
  options: ImageExportOptions = {},
): Promise<void> {
  const format: ImageExportFormat = options.format ?? 'jpeg';
  const quality: PdfQuality = options.quality ?? 'high';
  const ext = format === 'png' ? 'png' : 'jpg';
  const filename = `${sanitizeImageBaseName(docTitle)}_p${pageIndex + 1}.${ext}`;

  if (Platform.OS === 'web') {
    const rendered = await renderPageForExport(page, { format, quality });
    triggerWebDownload(rendered.uri, filename);
    return;
  }

  const fileUri = await renderNativeImageFile(page, filename, format, quality);
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('Sharing is not available on this device.');
  }

  await Sharing.shareAsync(fileUri, {
    mimeType: format === 'png' ? 'image/png' : 'image/jpeg',
    dialogTitle: `Share ${filename}`,
    UTI: format === 'png' ? 'public.png' : 'public.jpeg',
  });
}

export async function saveDocumentImagesToGallery(
  doc: ScannedDocument,
  options: ImageExportOptions & { pageIndex?: number } = {},
): Promise<number> {
  if (doc.pages.length === 0) {
    throw new Error('Add at least one page before saving.');
  }

  const format: ImageExportFormat = options.format ?? 'jpeg';
  const quality: PdfQuality = options.quality ?? 'high';
  const ext = format === 'png' ? 'png' : 'jpg';
  const baseName = sanitizeImageBaseName(doc.title);

  const targets =
    typeof options.pageIndex === 'number' && doc.pages[options.pageIndex]
      ? [{ page: doc.pages[options.pageIndex], index: options.pageIndex }]
      : doc.pages.map((page, index) => ({ page, index }));

  if (Platform.OS === 'web') {
    for (const { page, index } of targets) {
      const rendered = await renderPageForExport(page, { format, quality });
      triggerWebDownload(rendered.uri, `${baseName}_p${index + 1}.${ext}`);
    }
    return targets.length;
  }

  const perm = await MediaLibrary.requestPermissionsAsync(true);
  if (!perm.granted) {
    throw new Error('Photo library permission is required to save images to Gallery.');
  }

  let savedCount = 0;
  for (const { page, index } of targets) {
    const filename = `${baseName}_p${index + 1}.${ext}`;
    const fileUri = await renderNativeImageFile(page, filename, format, quality);
    await MediaLibrary.saveToLibraryAsync(fileUri);
    savedCount += 1;
  }

  return savedCount;
}
