import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from 'docx';
import { File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { ScannedDocument } from '../types';

function sanitizeDocxFilename(title: string): string {
  const clean = title
    .trim()
    .replace(/[^a-zA-Z0-9\s-_]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 60);
  return `${clean || 'Scanned_Document'}.docx`;
}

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

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  if (typeof btoa === 'function') {
    return btoa(bin);
  }
  return Buffer.from(bytes).toString('base64');
}

async function readPageImageBytes(uri: string): Promise<Uint8Array | null> {
  try {
    if (Platform.OS === 'web') {
      if (uri.startsWith('data:')) {
        return base64ToUint8Array(uri);
      }
      const res = await fetch(uri);
      const buf = await res.arrayBuffer();
      return new Uint8Array(buf);
    }
    const manipulated = await manipulateAsync(
      uri,
      [{ resize: { width: 1200 } }],
      { compress: 0.72, format: SaveFormat.JPEG, base64: true },
    );
    if (manipulated.base64) {
      return base64ToUint8Array(manipulated.base64);
    }
    const f = new File(manipulated.uri);
    const b64 = await f.base64();
    return base64ToUint8Array(b64);
  } catch {
    return null;
  }
}

/**
 * Generates a genuine Word (.docx) file containing the document title,
 * extracted OCR text paragraphs, and embedded scanned page images.
 */
export async function buildDocxBytes(doc: ScannedDocument): Promise<Uint8Array> {
  const children: Paragraph[] = [
    new Paragraph({
      text: doc.title,
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 200 },
    }),
  ];

  if (doc.ocrText && doc.ocrText.trim()) {
    const lines = doc.ocrText.trim().split(/\r?\n/);
    for (const line of lines) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: line, size: 22 })],
          spacing: { after: 120 },
        }),
      );
    }
  }

  for (let i = 0; i < doc.pages.length; i++) {
    const imgBytes = await readPageImageBytes(doc.pages[i].uri);
    if (imgBytes) {
      children.push(
        new Paragraph({
          children: [
            new ImageRun({
              type: 'jpg',
              data: imgBytes,
              transformation: { width: 540, height: 700 },
            }),
          ],
          spacing: { before: 160, after: 200 },
        }),
      );
    }
  }

  const wordDoc = new Document({
    sections: [{ children }],
  });

  const base64 = await Packer.toBase64String(wordDoc);
  return base64ToUint8Array(base64);
}

export async function exportDocumentAsDocx(doc: ScannedDocument): Promise<void> {
  if (doc.pages.length === 0 && !doc.ocrText?.trim()) {
    throw new Error('Add at least one page before exporting Word (.docx).');
  }

  const bytes = await buildDocxBytes(doc);
  const filename = sanitizeDocxFilename(doc.title);

  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') return;
    const a = document.createElement('a');
    a.href = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${bytesToBase64(bytes)}`;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }

  const outFile = new File(Paths.cache, filename);
  if (outFile.exists) {
    outFile.delete();
  }
  outFile.create({ overwrite: true });
  outFile.write(bytes);

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('Sharing is not available on this device.');
  }

  await Sharing.shareAsync(outFile.uri, {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    dialogTitle: `Share ${filename}`,
    UTI: 'org.openxmlformats.wordprocessingml.document',
  });
}
