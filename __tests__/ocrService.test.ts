import * as ImageManipulator from 'expo-image-manipulator';

import {
  buildVerticalSlices,
  extractTextFromPages,
  mergeSliceBlocks,
  normalizeUriForMlKit,
} from '../src/features/scanner/services/ocrService.native';
import type { ScannedPage } from '../src/features/scanner/types';

const mlKitPlugin = require('../plugins/withMlKitOcr');

// Mock expo-text-extractor (native module — only available on real device)
jest.mock('expo-text-extractor', () => ({
  isSupported: true,
  extractTextFromImage: jest.fn(),
}));

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation(() => ({ delete: jest.fn() })),
}));

const mod = require('expo-text-extractor') as typeof import('expo-text-extractor');
const manipulateMock = ImageManipulator.manipulateAsync as jest.Mock;

const samplePages: ScannedPage[] = [
  {
    id: 'pg1',
    uri: 'file:///scans/page1.jpg',
    rotation: 0,
    filter: 'document',
    annotations: [],
    addedAt: '2026-12-13T08:00:00.000Z',
  },
  {
    id: 'pg2',
    uri: 'file:///scans/page2.jpg',
    rotation: 0,
    filter: 'document',
    annotations: [],
    addedAt: '2026-12-13T08:01:00.000Z',
  },
];

describe('extractTextFromPages (OCR)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default: pass-through normalized image of standard aspect ratio (no vertical slicing)
    manipulateMock.mockImplementation(async (uri: string) => ({
      uri,
      width: 1600,
      height: 1600,
    }));
  });

  it('returns empty string for no pages', async () => {
    const result = await extractTextFromPages([]);
    expect(result).toBe('');
    expect(mod.extractTextFromImage).not.toHaveBeenCalled();
  });

  it('extracts and joins text from multiple pages with page separators', async () => {
    (mod.extractTextFromImage as jest.Mock)
      .mockResolvedValueOnce(['ABCDE1234F', 'INCOME TAX DEPARTMENT'])
      .mockResolvedValueOnce(['PAN Card', 'Government of India']);

    const onProgress = jest.fn();
    const result = await extractTextFromPages(samplePages, onProgress);

    expect(mod.extractTextFromImage).toHaveBeenCalledTimes(2);
    expect(result).toContain('ABCDE1234F');
    expect(result).toContain('INCOME TAX DEPARTMENT');
    expect(result).toContain('--- Page 1 ---');
    expect(result).toContain('--- Page 2 ---');
    expect(onProgress).toHaveBeenLastCalledWith(100, 'Done');
  });

  it('trims and filters blank lines from OCR output', async () => {
    (mod.extractTextFromImage as jest.Mock).mockResolvedValueOnce([
      '  ',
      '',
      'Real Text',
      '   ',
    ]);

    const result = await extractTextFromPages([samplePages[0]]);
    expect(result).toBe('Real Text');
    expect(result).not.toContain('  ');
  });

  it('throws when on-device OCR is not supported', async () => {
    (mod as any).isSupported = false;
    await expect(extractTextFromPages(samplePages)).rejects.toThrow(
      'On-device OCR requires a native Android APK / iOS build',
    );
    (mod as any).isSupported = true;
  });

  it('decodes percent-encoded file:// URIs for ML Kit', () => {
    expect(normalizeUriForMlKit('file:///storage/My%20Scan%201.jpg')).toBe(
      'file:///storage/My Scan 1.jpg',
    );
    expect(normalizeUriForMlKit('content://media/external/images/42')).toBe(
      'content://media/external/images/42',
    );
  });

  it('slices tall screenshots/receipts into overlapping vertical bands and deduplicates seams', async () => {
    expect(buildVerticalSlices(1600, 1600)).toEqual([]);

    const slices = buildVerticalSlices(1600, 3600);
    expect(slices.length).toBeGreaterThanOrEqual(2);
    expect(slices[0].originY).toBe(0);
    const last = slices[slices.length - 1];
    expect(last.originY + last.height).toBe(3600);

    // Overlap deduplication keeps all unique lines without repeating boundary text
    const merged = mergeSliceBlocks([
      ['Header\nLine 1\nLine 2\nLine 3'],
      ['Line 2\nLine 3\nLine 4\nFooter'],
    ]);
    expect(merged).toBe('Header\nLine 1\nLine 2\nLine 3\nLine 4\nFooter');

    // End-to-end tall image extraction invokes ML Kit on each slice
    manipulateMock
      .mockResolvedValueOnce({ uri: 'file:///tmp/norm.jpg', width: 1600, height: 3400 })
      .mockResolvedValueOnce({ uri: 'file:///tmp/s1.jpg', width: 1600, height: 1840 })
      .mockResolvedValueOnce({ uri: 'file:///tmp/s2.jpg', width: 1600, height: 1836 });
    (mod.extractTextFromImage as jest.Mock)
      .mockResolvedValueOnce(['UPI Receipt\nPaid to Temple Street'])
      .mockResolvedValueOnce(['Paid to Temple Street\nAmount Rs. 450']);

    const out = await extractTextFromPages([{ ...samplePages[0], rotation: 90 }]);
    expect(manipulateMock).toHaveBeenCalledWith(
      'file:///scans/page1.jpg',
      [{ rotate: 90 }],
      expect.any(Object),
    );
    expect(mod.extractTextFromImage).toHaveBeenCalledTimes(2);
    expect(out).toBe('UPI Receipt\nPaid to Temple Street\nAmount Rs. 450');
  });

  it('adds ML Kit OCR dependency meta-data to AndroidManifest idempotently', () => {
    const manifest = { manifest: { application: [{}] } };
    mlKitPlugin.addMlKitOcrMetaData(manifest);
    mlKitPlugin.addMlKitOcrMetaData(manifest);
    const entries = (manifest.manifest.application[0] as any)['meta-data'];
    expect(entries).toHaveLength(1);
    expect(entries[0].$['android:name']).toBe('com.google.mlkit.vision.DEPENDENCIES');
    expect(entries[0].$['android:value']).toBe('ocr');
  });
});
