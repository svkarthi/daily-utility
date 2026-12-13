import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { ScannedDocument, ScannedPage } from '../types';
import { buildPdfHtml, sanitizePdfFilename } from '../utils/docUtils';

async function resolvePageDataUri(page: ScannedPage): Promise<string> {
  if (page.uri.startsWith('data:') || page.uri.startsWith('http://') || page.uri.startsWith('https://')) {
    return page.uri;
  }

  if (Platform.OS === 'web') {
    return page.uri;
  }

  const file = new File(page.uri);
  const base64 = await file.base64();
  const lower = page.uri.toLowerCase();
  const mime = lower.endsWith('.png') ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${base64}`;
}

export async function exportDocumentAsPdf(doc: ScannedDocument): Promise<void> {
  if (doc.pages.length === 0) {
    throw new Error('Add at least one page before exporting PDF.');
  }

  const resolvedPages = await Promise.all(
    doc.pages.map(async (page) => ({
      page,
      dataUri: await resolvePageDataUri(page),
    })),
  );

  const html = buildPdfHtml(doc, resolvedPages);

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
