import type { ScannedPage } from '../types';
import { hasSensitiveMarkup } from '../utils/imageGeometry';

export type OcrProgressCallback = (percent: number, status: string) => void;

export function isOnDeviceOcrAvailable(): boolean {
  return true;
}

export async function extractTextFromPages(
  pages: ScannedPage[],
  onProgress?: OcrProgressCallback,
): Promise<string> {
  if (pages.length === 0) return '';

  const Tesseract = await import('tesseract.js');
  onProgress?.(5, 'Loading offline OCR engine...');
  const worker = await Tesseract.createWorker('eng', 1, {
    logger: (m: { status?: string; progress?: number }) => {
      if (typeof m.progress === 'number') {
        onProgress?.(Math.round(m.progress * 100), m.status ?? 'Recognizing text...');
      }
    },
  });

  const sections: string[] = [];
  try {
    for (let i = 0; i < pages.length; i++) {
      onProgress?.(
        Math.round((i / pages.length) * 100),
        `Reading page ${i + 1} of ${pages.length}...`,
      );
      let ocrSourceUri = pages[i].uri;
      if (hasSensitiveMarkup(pages[i].annotations)) {
        const { renderPageForExport } = require('./pageRenderService') as typeof import('./pageRenderService');
        const sanitized = await renderPageForExport(pages[i], { format: 'jpeg', quality: 'high' });
        ocrSourceUri = sanitized.uri;
      }
      const {
        data: { text },
      } = await worker.recognize(ocrSourceUri);
      const cleaned = text.trim();
      if (cleaned) {
        sections.push(pages.length > 1 ? `--- Page ${i + 1} ---\n${cleaned}` : cleaned);
      }
    }
  } finally {
    await worker.terminate();
  }

  onProgress?.(100, 'Done');
  return sections.join('\n\n').trim();
}
