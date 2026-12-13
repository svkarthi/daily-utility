import { File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import {
  PDF_QUALITY_PRESETS,
  type DocLayout,
  type PdfQuality,
  type ScannedDocument,
  type ScannedPage,
} from '../types';
import { buildPdfHtml, sanitizePdfFilename } from '../utils/docUtils';

export type PdfExportOptions = {
  quality?: PdfQuality;
  layout?: DocLayout;
};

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

  const html = buildPdfHtml(doc, resolvedPages, layout);

  if (Platform.OS === 'web') {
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
    tempFile.copy(namedFile);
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
