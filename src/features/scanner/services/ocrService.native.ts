import type { ScannedPage } from '../types';

export type OcrProgressCallback = (percent: number, status: string) => void;

export function isOnDeviceOcrAvailable(): boolean {
  try {
    const mod = require('expo-text-extractor') as typeof import('expo-text-extractor');
    return Boolean(mod.isSupported);
  } catch {
    return false;
  }
}

export async function extractTextFromPages(
  pages: ScannedPage[],
  onProgress?: OcrProgressCallback,
): Promise<string> {
  if (pages.length === 0) return '';

  const mod = require('expo-text-extractor') as typeof import('expo-text-extractor');
  if (!mod.isSupported) {
    throw new Error(
      'On-device OCR requires a native Android APK / iOS build (Google ML Kit / Apple Vision).',
    );
  }

  const sections: string[] = [];

  for (let i = 0; i < pages.length; i++) {
    onProgress?.(Math.round((i / pages.length) * 100), `Reading page ${i + 1} of ${pages.length}...`);
    const lines = await mod.extractTextFromImage(pages[i].uri);
    const cleaned = lines
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n');
    if (cleaned) {
      sections.push(pages.length > 1 ? `--- Page ${i + 1} ---\n${cleaned}` : cleaned);
    }
  }

  onProgress?.(100, 'Done');
  return sections.join('\n\n').trim();
}
