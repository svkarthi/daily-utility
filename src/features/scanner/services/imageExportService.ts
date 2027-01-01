import { File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { Image, Platform } from 'react-native';

import {
  PDF_QUALITY_PRESETS,
  type PdfQuality,
  type ScannedDocument,
  type ScannedPage,
} from '../types';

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

async function renderWebImageDataUrl(
  uri: string,
  maxWidth: number | null,
  format: ImageExportFormat,
  jpegQuality: number,
): Promise<string> {
  if (typeof document === 'undefined') return uri;
  return new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const scale =
          maxWidth !== null && img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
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
        const mime = format === 'png' ? 'image/png' : 'image/jpeg';
        resolve(format === 'png' ? canvas.toDataURL(mime) : canvas.toDataURL(mime, jpegQuality));
      } catch {
        resolve(uri);
      }
    };
    img.onerror = () => resolve(uri);
    img.src = uri;
  });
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

async function getImageWidthSafe(uri: string): Promise<number | null> {
  if (typeof Image?.getSize !== 'function') return null;
  return new Promise((resolve) => {
    Image.getSize(
      uri,
      (width) => resolve(width),
      () => resolve(null),
    );
  });
}

export async function renderNativeImageFile(
  page: ScannedPage,
  filename: string,
  format: ImageExportFormat,
  quality: PdfQuality,
): Promise<string> {
  const preset = PDF_QUALITY_PRESETS[quality];
  const needsRotate = Boolean(page.rotation && page.rotation % 360 !== 0);

  // Zero-loss fast path: High quality + no rotation + source is already matching format
  if (quality === 'high' && !needsRotate) {
    const isMatchingExt =
      format === 'png'
        ? /\.png(\?.*)?$/i.test(page.uri)
        : /\.(jpe?g)(\?.*)?$/i.test(page.uri);
    if (isMatchingExt) {
      try {
        const srcFile = new File(page.uri);
        if (srcFile.exists) {
          const namedFile = new File(Paths.cache, filename);
          if (namedFile.exists) namedFile.delete();
          srcFile.copy(namedFile);
          return namedFile.uri;
        }
      } catch {
        // Fall through to manipulator if direct copy is unavailable (e.g. content:// URI)
      }
    }
  }

  const actions: ({ resize: { width: number } } | { rotate: number })[] = [];
  if (needsRotate) {
    actions.push({ rotate: page.rotation });
  }

  // Keep 100% original resolution on High; only downscale (never upscale) on Small / Medium
  if (quality !== 'high') {
    const naturalWidth = await getImageWidthSafe(page.uri);
    if (naturalWidth === null || naturalWidth > preset.maxWidth) {
      actions.push({ resize: { width: preset.maxWidth } });
    }
  }

  const jpegCompress = quality === 'high' ? 0.96 : preset.jpegQuality;
  const manipulated = await manipulateAsync(page.uri, actions, {
    compress: format === 'png' ? 1 : jpegCompress,
    format: format === 'png' ? SaveFormat.PNG : SaveFormat.JPEG,
  });

  try {
    const namedFile = new File(Paths.cache, filename);
    if (namedFile.exists) {
      namedFile.delete();
    }
    const srcFile = new File(manipulated.uri);
    srcFile.copy(namedFile);
    return namedFile.uri;
  } catch {
    return manipulated.uri;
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
    const preset = PDF_QUALITY_PRESETS[quality];
    const dataUrl = await renderWebImageDataUrl(
      page.uri,
      quality === 'high' ? null : preset.maxWidth,
      format,
      quality === 'high' ? 0.96 : preset.jpegQuality,
    );
    triggerWebDownload(dataUrl, filename);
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
    const preset = PDF_QUALITY_PRESETS[quality];
    for (const { page, index } of targets) {
      const dataUrl = await renderWebImageDataUrl(
        page.uri,
        quality === 'high' ? null : preset.maxWidth,
        format,
        quality === 'high' ? 0.96 : preset.jpegQuality,
      );
      triggerWebDownload(dataUrl, `${baseName}_p${index + 1}.${ext}`);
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
