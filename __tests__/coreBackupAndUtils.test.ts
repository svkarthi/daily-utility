import { Alert, Linking, NativeModules, Platform, Share } from 'react-native';
import { openNavigation, shareOnWhatsApp, sharePlace } from '../src/features/places/utils/maps';

import {
  deleteRestoredMediaFile,
  MAX_DRIVE_MEDIA_BYTES,
  readLocalFileAsBase64,
  writeRestoredMediaFile,
} from '../src/core/backup/mediaFileIo.native';
import {
  dismissReviewPromptForever,
  loadReviewState,
  openStoreReview,
  recordLaunchAndShouldPrompt,
  snoozeReviewPrompt,
} from '../src/core/utils/reviewPrompt';
import {
  extractTextFromPages,
  isOnDeviceOcrAvailable,
} from '../src/features/scanner/services/ocrService.web';

const mockFiles = new Map<string, { exists: boolean; size: number; base64: string; throwOnRead?: boolean }>();
const mockWrite = jest.fn(async (_bytes?: Uint8Array) => undefined);
const mockDelete = jest.fn();
const mockDirCreate = jest.fn();
const mockStorage = new Map<string, string>();
const mockRecognize = jest.fn();
const mockTerminate = jest.fn(async () => undefined);
const mockRenderForExport = jest.fn();

jest.mock('expo-file-system', () => ({
  Paths: { document: 'file:///documents' },
  Directory: jest.fn().mockImplementation((base: string, folder: string) => ({
    uri: `${base}/${folder}`,
    create: (...args: unknown[]) => mockDirCreate(...args),
  })),
  File: jest.fn().mockImplementation((first: string | { uri: string }, name?: string) => {
    const uri = typeof first === 'string' ? first : `${first.uri}/${name}`;
    return {
      uri,
      get exists() {
        return mockFiles.get(uri)?.exists ?? false;
      },
      get size() {
        return mockFiles.get(uri)?.size ?? 0;
      },
      base64: async () => {
        const entry = mockFiles.get(uri);
        if (entry?.throwOnRead) throw new Error('disk io error');
        return entry?.base64 ?? '';
      },
      write: (bytes: Uint8Array) => mockWrite(bytes),
      delete: () => mockDelete(uri),
    };
  }),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockStorage.set(k, v);
    }),
  },
}));

jest.mock('tesseract.js', () => ({
  createWorker: jest.fn(async (_lang: string, _oem: number, opts?: { logger?: (m: { status?: string; progress?: number }) => void }) => {
    opts?.logger?.({ status: 'recognizing text', progress: 0.5 });
    return {
      recognize: (...args: unknown[]) => mockRecognize(...args),
      terminate: () => mockTerminate(),
    };
  }),
}));

jest.mock('../src/features/scanner/services/pageRenderService', () => ({
  renderPageForExport: (...args: unknown[]) => mockRenderForExport(...args),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockStorage.clear();
});

describe('mediaFileIo.native', () => {
  it('reads data URIs and native files while enforcing size caps and error handling', async () => {
    expect(await readLocalFileAsBase64('')).toEqual({ ok: false, reason: 'missing' });
    expect(await readLocalFileAsBase64('data:image/jpeg')).toEqual({ ok: false, reason: 'unreadable' });
    expect(await readLocalFileAsBase64('data:image/jpeg;base64,QUJDRA==', 2)).toEqual({
      ok: false,
      reason: 'too_large',
    });
    expect(await readLocalFileAsBase64('data:image/jpeg;base64,QUJDRA==', 100)).toEqual({
      ok: true,
      base64: 'QUJDRA==',
      sizeBytes: 6,
    });

    // Native file missing / too_large / valid / read failure
    expect(await readLocalFileAsBase64('file:///documents/missing.jpg')).toEqual({
      ok: false,
      reason: 'missing',
    });

    mockFiles.set('file:///documents/huge.jpg', {
      exists: true,
      size: MAX_DRIVE_MEDIA_BYTES + 1,
      base64: '',
    });
    expect(await readLocalFileAsBase64('file:///documents/huge.jpg')).toEqual({
      ok: false,
      reason: 'too_large',
    });

    mockFiles.set('file:///documents/ok.jpg', { exists: true, size: 4, base64: 'VEVTVA==' });
    expect(await readLocalFileAsBase64('file:///documents/ok.jpg')).toEqual({
      ok: true,
      base64: 'VEVTVA==',
      sizeBytes: 4,
    });

    mockFiles.set('file:///documents/bad.jpg', {
      exists: true,
      size: 4,
      base64: '',
      throwOnRead: true,
    });
    expect(await readLocalFileAsBase64('file:///documents/bad.jpg')).toEqual({
      ok: false,
      reason: 'unreadable',
    });
  });

  it('writes restored media files and cleans up only managed file URIs', async () => {
    const uri = await writeRestoredMediaFile('snap-vault', 'photo 1.jpg', new Uint8Array([1, 2, 3]));
    expect(uri).toMatch(/^file:\/\/\/documents\/snap-vault\/r_.*_photo_1\.jpg$/);
    expect(mockDirCreate).toHaveBeenCalledWith({ intermediates: true, idempotent: true });
    expect(mockWrite).toHaveBeenCalled();

    mockWrite.mockRejectedValueOnce(new Error('ENOSPC'));
    expect(await writeRestoredMediaFile('snap-vault', 'fail.jpg', new Uint8Array([1]))).toBeNull();

    // Cleanup skips data:/http: URIs and deletes existing native files
    deleteRestoredMediaFile('');
    deleteRestoredMediaFile('data:image/jpeg;base64,AA==');
    deleteRestoredMediaFile('https://example.com/a.jpg');
    expect(mockDelete).not.toHaveBeenCalled();

    mockFiles.set('file:///documents/snap-vault/temp.jpg', { exists: true, size: 1, base64: '' });
    deleteRestoredMediaFile('file:///documents/snap-vault/temp.jpg');
    expect(mockDelete).toHaveBeenCalledWith('file:///documents/snap-vault/temp.jpg');
  });
});

describe('reviewPrompt', () => {
  it('gates prompts by platform, launch threshold, snooze cooldown, and dismissal', async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    expect(await recordLaunchAndShouldPrompt(1000)).toBe(false);

    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      // Corrupt JSON falls back to default state
      mockStorage.set('daily_utility_review_prompt_v1', '{broken');
      expect(await loadReviewState()).toEqual({
        launchCount: 0,
        lastPromptAt: null,
        dismissedForever: false,
      });

      mockStorage.clear();
      const baseTime = 1_700_000_000_000;
      for (let i = 0; i < 4; i++) {
        expect(await recordLaunchAndShouldPrompt(baseTime)).toBe(false);
      }
      // 5th launch triggers prompt
      expect(await recordLaunchAndShouldPrompt(baseTime)).toBe(true);

      // Snooze blocks for 30 days, then allows again
      await snoozeReviewPrompt(baseTime);
      expect(await recordLaunchAndShouldPrompt(baseTime + 1000)).toBe(false);
      expect(await recordLaunchAndShouldPrompt(baseTime + 31 * 24 * 60 * 60 * 1000)).toBe(true);

      // Dismiss forever permanently disables
      await dismissReviewPromptForever();
      expect(await recordLaunchAndShouldPrompt(baseTime + 90 * 24 * 60 * 60 * 1000)).toBe(false);

      // openStoreReview opens market:// when supported, else HTTPS fallback
      const canOpenSpy = jest.spyOn(Linking, 'canOpenURL').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      await openStoreReview();
      expect(openSpy).toHaveBeenCalledWith('market://details?id=com.svkarthi.dailyutility');
      await openStoreReview();
      expect(openSpy).toHaveBeenCalledWith('https://play.google.com/store/apps/details?id=com.svkarthi.dailyutility');
      canOpenSpy.mockRestore();
      openSpy.mockRestore();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });
});

describe('ocrService.web', () => {
  it('reports availability and returns empty string for empty pages', async () => {
    expect(isOnDeviceOcrAvailable()).toBe(true);
    expect(await extractTextFromPages([])).toBe('');
  });
});

describe('places maps navigation & sharing helpers', () => {
  const samplePlace = {
    id: 'p1',
    name: 'Home Gate',
    person: 'Alex',
    address: '123 Main St',
    notes: 'Ring bell twice',
    category: 'personal' as const,
    latitude: 13.0827,
    longitude: 80.2707,
    photoUri: 'file:///documents/place-photos/gate.jpg',
    isFavorite: false,
    visitCount: 0,
    createdAt: '2027-01-02T00:00:00.000Z',
    updatedAt: '2027-01-02T00:00:00.000Z',
  };

  it('opens navigation with fallback and alert on failure, shares on WhatsApp, and uses Android RichShare / iOS Share', async () => {
    const canOpenSpy = jest.spyOn(Linking, 'canOpenURL');
    const openSpy = jest.spyOn(Linking, 'openURL');
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    const origOs = Platform.OS;
    const origRichShare = NativeModules.RichShare;

    try {
      // openNavigation: primary supported, fallback on error, alert on double error
      canOpenSpy.mockResolvedValueOnce(true);
      openSpy.mockResolvedValueOnce(undefined);
      await openNavigation(samplePlace, 'google');
      expect(openSpy).toHaveBeenCalledWith(expect.stringContaining('maps/dir'));

      canOpenSpy.mockRejectedValueOnce(new Error('no maps'));
      openSpy.mockRejectedValueOnce(new Error('no browser'));
      await openNavigation(samplePlace, 'system');
      expect(alertSpy).toHaveBeenCalledWith('Unable to open Maps', expect.any(String));

      // shareOnWhatsApp falls back to sharePlace on error
      openSpy.mockRejectedValueOnce(new Error('no whatsapp'));
      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      await shareOnWhatsApp(samplePlace);
      expect(shareSpy).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Home Gate', url: samplePlace.photoUri }),
      );

      // Android RichShare success and fallback on error
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      const mockRichShare = jest.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('missing file'));
      NativeModules.RichShare = { shareFileWithText: mockRichShare };
      await sharePlace(samplePlace);
      expect(mockRichShare).toHaveBeenCalledTimes(1);

      await sharePlace(samplePlace);
      expect(shareSpy).toHaveBeenCalledWith(expect.objectContaining({ title: 'Home Gate' }));

      // Share failure shows alert
      shareSpy.mockRejectedValueOnce(new Error('share failed'));
      await sharePlace({ ...samplePlace, photoUri: undefined });
      expect(alertSpy).toHaveBeenCalledWith('Share unavailable', expect.any(String));
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
      NativeModules.RichShare = origRichShare;
      canOpenSpy.mockRestore();
      openSpy.mockRestore();
      alertSpy.mockRestore();
      shareSpy.mockRestore();
    }
  });
});
