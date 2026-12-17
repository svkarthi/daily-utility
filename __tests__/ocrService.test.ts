import { extractTextFromPages } from '../src/features/scanner/services/ocrService';
import type { ScannedPage } from '../src/features/scanner/types';

// Mock expo-text-extractor (native module — only available on real device)
jest.mock('expo-text-extractor', () => ({
  isSupported: true,
  extractTextFromImage: jest.fn(),
}));

const mod = require('expo-text-extractor') as typeof import('expo-text-extractor');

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
});
