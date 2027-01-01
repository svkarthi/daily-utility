import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';

import type { ScannedPage } from '../types';
import { hasSensitiveMarkup } from '../utils/imageGeometry';

export type OcrProgressCallback = (percent: number, status: string) => void;

export type VerticalSlice = {
  originX: number;
  originY: number;
  width: number;
  height: number;
};

const MIN_READABLE_WIDTH = 1400;
const MAX_READABLE_WIDTH = 2000;
const TALL_ASPECT_THRESHOLD = 1.35;
const SLICE_ASPECT_RATIO = 1.15;
const SLICE_OVERLAP_RATIO = 0.15;

export function isOnDeviceOcrAvailable(): boolean {
  try {
    const mod = require('expo-text-extractor') as typeof import('expo-text-extractor');
    return Boolean(mod.isSupported);
  } catch {
    return false;
  }
}

/**
 * Decodes percent-encoded file:// URIs so expo-text-extractor's Java File()
 * lookup doesn't fail on paths containing spaces or special characters.
 */
export function normalizeUriForMlKit(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  try {
    return `file://${decodeURIComponent(uri.slice('file://'.length))}`;
  } catch {
    return uri;
  }
}

/**
 * Computes overlapping vertical crop strips for tall screenshots, receipts,
 * and dense A4 scans so ML Kit doesn't downscale the full height and skip
 * fine-print lines.
 */
export function buildVerticalSlices(width: number, height: number): VerticalSlice[] {
  if (width <= 0 || height <= 0 || height <= Math.round(width * TALL_ASPECT_THRESHOLD)) {
    return [];
  }

  const sliceHeight = Math.max(400, Math.round(width * SLICE_ASPECT_RATIO));
  const overlap = Math.round(sliceHeight * SLICE_OVERLAP_RATIO);
  const step = Math.max(200, sliceHeight - overlap);
  const slices: VerticalSlice[] = [];

  for (let y = 0; y < height; y += step) {
    const remaining = height - y;
    const h = Math.min(sliceHeight, remaining);
    slices.push({ originX: 0, originY: y, width, height: h });
    if (y + h >= height) break;
  }

  return slices;
}

/**
 * Splits ML Kit text blocks into individual trimmed non-empty lines and merges
 * overlapping vertical slices without duplicating boundary lines.
 */
export function mergeSliceBlocks(sliceBlocks: string[][]): string {
  const merged: string[] = [];

  for (const blocks of sliceBlocks) {
    const sliceLines = blocks
      .flatMap((block) => block.split(/\r?\n/))
      .map((line) => line.trim())
      .filter(Boolean);

    if (sliceLines.length === 0) continue;

    if (merged.length === 0) {
      merged.push(...sliceLines);
      continue;
    }

    // Check if the leading lines of this slice overlap with the trailing lines
    // of the previous slice (caused by the 15% overlap band).
    const maxOverlapCheck = Math.min(8, merged.length, sliceLines.length);
    let overlapLen = 0;
    for (let k = maxOverlapCheck; k >= 1; k--) {
      let matches = true;
      for (let j = 0; j < k; j++) {
        const prevLine = merged[merged.length - k + j].toLowerCase().replace(/\s+/g, ' ');
        const nextLine = sliceLines[j].toLowerCase().replace(/\s+/g, ' ');
        if (prevLine !== nextLine) {
          matches = false;
          break;
        }
      }
      if (matches) {
        overlapLen = k;
        break;
      }
    }

    // Also skip a single leading line if it matches any of the last 4 lines
    // (handles slight ML Kit block reordering inside the overlap zone).
    let startIdx = overlapLen;
    if (startIdx === 0) {
      const recentTail = new Set(
        merged.slice(-4).map((l) => l.toLowerCase().replace(/\s+/g, ' ')),
      );
      while (
        startIdx < Math.min(3, sliceLines.length) &&
        recentTail.has(sliceLines[startIdx].toLowerCase().replace(/\s+/g, ' '))
      ) {
        startIdx += 1;
      }
    }

    merged.push(...sliceLines.slice(startIdx));
  }

  return merged.join('\n');
}

function safeDeleteTempFile(uri: string): void {
  try {
    if (uri.startsWith('file://')) {
      new File(uri).delete();
    }
  } catch {
    // Best-effort temp cleanup
  }
}

async function extractTextFromSinglePage(
  mod: typeof import('expo-text-extractor'),
  page: ScannedPage,
): Promise<string> {
  const tempUris: string[] = [];

  try {
    // 1. If the page has redactions/whiteout, burn them into pixels BEFORE OCR
    //    so hidden numbers can never re-enter extracted text.
    let workingUri = normalizeUriForMlKit(page.uri);
    let alreadyRotated = false;
    if (hasSensitiveMarkup(page.annotations)) {
      const { renderPageForExport } = require('./pageRenderService') as typeof import('./pageRenderService');
      const sanitized = await renderPageForExport(page, { format: 'jpeg', quality: 'high' });
      workingUri = normalizeUriForMlKit(sanitized.uri);
      if (sanitized.uri !== page.uri) {
        tempUris.push(sanitized.uri);
      }
      alreadyRotated = sanitized.burnedIn;
    }

    // 2. Normalize orientation (apply page.rotation + bake EXIF) and ensure
    //    readable pixel dimensions so fine print isn't blurred or skipped.
    let width = 0;
    let height = 0;

    if (typeof ImageManipulator?.manipulateAsync === 'function') {
      try {
        const actions: ImageManipulator.Action[] = [];
        if (!alreadyRotated && page.rotation && page.rotation % 360 !== 0) {
          actions.push({ rotate: page.rotation });
        }
        const normalized = await ImageManipulator.manipulateAsync(workingUri, actions, {
          compress: 0.95,
          format: ImageManipulator.SaveFormat.JPEG,
        });
        if (normalized?.uri) {
          workingUri = normalizeUriForMlKit(normalized.uri);
          tempUris.push(normalized.uri);
          width = normalized.width ?? 0;
          height = normalized.height ?? 0;
        }

        // Upscale small images or gently cap giant camera photos to ML Kit's sweet spot.
        if (width > 0 && (width < MIN_READABLE_WIDTH || width > MAX_READABLE_WIDTH)) {
          const targetWidth =
            width < MIN_READABLE_WIDTH
              ? Math.min(1800, Math.round(width * 1.5))
              : MAX_READABLE_WIDTH;
          const resized = await ImageManipulator.manipulateAsync(
            workingUri,
            [{ resize: { width: targetWidth } }],
            { compress: 0.95, format: ImageManipulator.SaveFormat.JPEG },
          );
          if (resized?.uri) {
            workingUri = normalizeUriForMlKit(resized.uri);
            tempUris.push(resized.uri);
            width = resized.width ?? width;
            height = resized.height ?? height;
          }
        }
      } catch {
        // Fall back to original URI if ImageManipulator fails (e.g. unsupported format)
      }
    }

    // 2. For tall screenshots, receipts, and dense A4 pages, slice vertically with
    //    15% overlap so ML Kit reads every band at full legibility.
    const slices = buildVerticalSlices(width, height);
    if (slices.length > 1 && typeof ImageManipulator?.manipulateAsync === 'function') {
      const sliceBlocks: string[][] = [];
      for (const crop of slices) {
        const cropped = await ImageManipulator.manipulateAsync(workingUri, [{ crop }], {
          compress: 0.95,
          format: ImageManipulator.SaveFormat.JPEG,
        });
        if (cropped?.uri) {
          tempUris.push(cropped.uri);
          const blocks = await mod.extractTextFromImage(normalizeUriForMlKit(cropped.uri));
          sliceBlocks.push(blocks);
        }
      }
      const merged = mergeSliceBlocks(sliceBlocks);
      if (merged) return merged;
    }

    // 3. Standard single-pass extraction for normal aspect-ratio images.
    const lines = await mod.extractTextFromImage(workingUri);
    return mergeSliceBlocks([lines]);
  } finally {
    for (const uri of tempUris) {
      safeDeleteTempFile(uri);
    }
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
    onProgress?.(
      Math.round((i / pages.length) * 100),
      `Reading page ${i + 1} of ${pages.length}...`,
    );
    const cleaned = await extractTextFromSinglePage(mod, pages[i]);
    if (cleaned) {
      sections.push(pages.length > 1 ? `--- Page ${i + 1} ---\n${cleaned}` : cleaned);
    }
  }

  onProgress?.(100, 'Done');
  return sections.join('\n\n').trim();
}
