import { Image, NativeModules, Platform } from 'react-native';

import {
  buildLocalBackupJson,
  pickLocalBackupJson,
  restoreEmbeddedLocalMedia,
  shareLocalBackupFile,
} from '../src/core/backup/localBackup';
import {
  applyImageAdjustments,
  applyPerspectiveCropAndStraighten,
  DEFAULT_QUAD_CORNERS,
  detectDocumentCorners,
  FULL_QUAD_CORNERS,
  isNativeAdjustAvailable,
  isNativePageRenderAvailable,
  isNativePerspectiveAvailable,
  renderEditedPageNative,
} from '../src/features/scanner/services/imageTransformService';

const mockReadLocal = jest.fn();
const mockWriteRestored = jest.fn();
const mockCanShare = jest.fn(async () => true);
const mockShareAsync = jest.fn(async (..._args: unknown[]) => undefined);
const mockGetDocumentAsync = jest.fn();
const mockFileWrite = jest.fn(async (_data?: unknown) => undefined);
const mockFileText = jest.fn(async () => '{"app":"daily-utility"}');
const mockManipulateAsync = jest.fn(async (..._args: unknown[]) => ({ uri: 'file:///cache/cropped.jpg' }));

jest.mock('../src/core/backup/mediaFileIo', () => ({
  readLocalFileAsBase64: (...args: unknown[]) => mockReadLocal(...args),
  writeRestoredMediaFile: (...args: unknown[]) => mockWriteRestored(...args),
}));
jest.mock('../src/core/backup/fileAvailability', () => ({
  isBackupFileAvailable: () => false,
}));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: () => mockCanShare(),
  shareAsync: (...args: unknown[]) => mockShareAsync(...args),
}));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: (...args: unknown[]) => mockGetDocumentAsync(...args),
}));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  File: jest.fn().mockImplementation((a: string, b?: string) => ({
    uri: b ? `${a}/${b}` : a,
    write: (data: unknown) => mockFileWrite(data),
    text: () => mockFileText(),
  })),
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  manipulateAsync: (...args: unknown[]) => mockManipulateAsync(...args),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockCanShare.mockResolvedValue(true);
});

describe('localBackup extra paths', () => {
  it('accounts for too_large, budget exhaustion, and unreadable files in buildLocalBackupJson', async () => {
    const now = '2027-01-02T00:00:00.000Z';
    mockReadLocal
      .mockResolvedValueOnce({ ok: false, reason: 'too_large' })
      .mockResolvedValueOnce({ ok: false, reason: 'unreadable' })
      .mockResolvedValueOnce({ ok: true, base64: 'QUJDRA==', sizeBytes: 12 * 1024 * 1024 }); // > 10MB file cap

    const built = await buildLocalBackupJson(
      {
        places: [
          {
            id: 'pl1',
            name: 'A',
            address: '1',
            category: 'personal',
            latitude: 1,
            longitude: 2,
            photoUri: 'file:///place-photos/huge.jpg',
            isFavorite: false,
            visitCount: 0,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'pl2',
            name: 'B',
            address: '2',
            category: 'personal',
            latitude: 1,
            longitude: 2,
            photoUri: 'file:///place-photos/broken.jpg',
            isFavorite: false,
            visitCount: 0,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'pl3',
            name: 'C',
            address: '3',
            category: 'personal',
            latitude: 1,
            longitude: 2,
            photoUri: 'file:///place-photos/over10mb.jpg',
            isFavorite: false,
            visitCount: 0,
            createdAt: now,
            updatedAt: now,
          },
        ],
        documents: [],
        snaps: [],
        pdfFiles: [],
      },
      { placePhotos: true, scans: false, snaps: false, pdfs: false },
    );
    expect(built.skippedTooLargeCount).toBe(2);
    expect(built.failedCount).toBe(1);
    expect(built.embeddedCount).toBe(0);
  });

  it('restores native embedded media and counts write failures', async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      const now = '2027-01-02T00:00:00.000Z';
      const rawJson = JSON.stringify({
        app: 'daily-utility',
        version: 3,
        exportedAt: now,
        places: [],
        documents: [],
        snaps: [
          {
            id: 's1',
            title: 'OK',
            collection: 'personal',
            imageUri: 'file:///snap-vault/s1.jpg',
            tags: [],
            isFavorite: false,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 's2',
            title: 'Fail',
            collection: 'personal',
            imageUri: 'file:///snap-vault/s2.jpg',
            tags: [],
            isFavorite: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
        pdfFiles: [],
        embeddedFiles: {
          'snap:s1': { name: 's1.jpg', folder: 'snap-vault', mimeType: 'image/jpeg', base64: 'VEVTVA==' },
          'snap:s2': { name: 's2.jpg', folder: 'snap-vault', mimeType: 'image/jpeg', base64: 'VEVTVA==' },
        },
      });

      mockWriteRestored
        .mockResolvedValueOnce('file:///documents/snap-vault/r_s1.jpg')
        .mockResolvedValueOnce(null);

      const res = await restoreEmbeddedLocalMedia(rawJson, {
        placePhotos: true,
        scans: true,
        snaps: true,
        pdfs: true,
      });
      expect(res.restoredFilesCount).toBe(1);
      expect(res.failedCount).toBe(1);
      expect(res.createdUris).toEqual(['file:///documents/snap-vault/r_s1.jpg']);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });

  it('shares and picks local backup JSON on native and handles unavailable sharing & cancel', async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      await shareLocalBackupFile('{"ok":true}');
      expect(mockFileWrite).toHaveBeenCalledWith('{"ok":true}');
      expect(mockShareAsync).toHaveBeenCalled();

      mockCanShare.mockResolvedValueOnce(false);
      await expect(shareLocalBackupFile('{}')).rejects.toThrow(/sharing is not available/i);

      mockGetDocumentAsync.mockResolvedValueOnce({ canceled: true, assets: [] });
      expect(await pickLocalBackupJson()).toBeNull();

      mockGetDocumentAsync.mockResolvedValueOnce({
        canceled: false,
        assets: [{ uri: 'file:///cache/backup.json' }],
      });
      expect(await pickLocalBackupJson()).toBe('{"app":"daily-utility"}');
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });
});

describe('imageTransformService native & fallback paths', () => {
  const origOs = Platform.OS;
  const origNative = NativeModules.ImageTransform;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    NativeModules.ImageTransform = origNative;
  });

  it('uses Android native ImageTransform module when installed', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    NativeModules.ImageTransform = {
      perspectiveCropAndStraighten: jest.fn(async () => 'file:///scanned-docs/warped.jpg'),
      adjustImage: jest.fn(async () => 'file:///scanned-docs/adjusted.jpg'),
      detectDocumentCorners: jest.fn(async () => ({
        detected: true,
        tlX: 0.1,
        tlY: 0.1,
        trX: 0.9,
        trY: 0.1,
        brX: 0.9,
        brY: 0.9,
        blX: 0.1,
        blY: 0.9,
      })),
      renderEditedPage: jest.fn(async () => 'file:///scanned-docs/rendered.jpg'),
    };

    expect(isNativePerspectiveAvailable()).toBe(true);
    expect(isNativeAdjustAvailable()).toBe(true);
    expect(isNativePageRenderAvailable()).toBe(true);

    expect(await applyPerspectiveCropAndStraighten('file:///in.jpg', DEFAULT_QUAD_CORNERS, 3)).toBe(
      'file:///scanned-docs/warped.jpg',
    );
    expect(await applyImageAdjustments('file:///in.jpg', 0.1, 1.2)).toEqual({
      status: 'applied',
      uri: 'file:///scanned-docs/adjusted.jpg',
    });
    expect(await applyImageAdjustments('file:///in.jpg', 0, 1)).toEqual({
      status: 'unchanged',
      uri: 'file:///in.jpg',
    });
    expect(await detectDocumentCorners('file:///in.jpg')).toEqual({
      detected: true,
      corners: {
        tl: { x: 0.1, y: 0.1 },
        tr: { x: 0.9, y: 0.1 },
        br: { x: 0.9, y: 0.9 },
        bl: { x: 0.1, y: 0.9 },
      },
    });
    expect(
      await renderEditedPageNative({
        uri: 'file:///in.jpg',
        rotation: 90,
        filter: 'bw',
        annotations: [],
        maxWidth: 1600,
        format: 'jpeg',
        jpegQuality: 0.9,
      }),
    ).toBe('file:///scanned-docs/rendered.jpg');
  });

  it('handles non-Android fallbacks, convex validation, and web canvas adjust', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    NativeModules.ImageTransform = undefined;

    expect(isNativePerspectiveAvailable()).toBe(false);
    expect(isNativeAdjustAvailable()).toBe(false);
    expect(isNativePageRenderAvailable()).toBe(false);

    // Self-intersecting quad rejected
    await expect(
      applyPerspectiveCropAndStraighten('file:///in.jpg', {
        tl: { x: 0.9, y: 0.1 },
        tr: { x: 0.1, y: 0.1 },
        br: { x: 0.9, y: 0.9 },
        bl: { x: 0.1, y: 0.9 },
      }),
    ).rejects.toThrow(/convex/i);

    // Full frame with 0 tilt returns original URI
    expect(await applyPerspectiveCropAndStraighten('file:///in.jpg', FULL_QUAD_CORNERS, 0)).toBe(
      'file:///in.jpg',
    );

    // Fallback bounding-box crop + tilt
    const getSizeSpy = jest.spyOn(Image, 'getSize').mockImplementation((_u, ok) => ok(1000, 1000));
    expect(await applyPerspectiveCropAndStraighten('file:///in.jpg', DEFAULT_QUAD_CORNERS, 2)).toBe(
      'file:///cache/cropped.jpg',
    );
    getSizeSpy.mockRestore();

    // Unavailable adjust on iOS
    const adjIos = await applyImageAdjustments('file:///in.jpg', 0.2, 1.1);
    expect(adjIos.status).toBe('unavailable');

    // Unavailable detect corners on iOS
    const detIos = await detectDocumentCorners('file:///in.jpg');
    expect(detIos.detected).toBe(false);

    // renderEditedPageNative returns null on iOS
    expect(
      await renderEditedPageNative({
        uri: 'file:///in.jpg',
        rotation: 0,
        filter: 'original',
        maxWidth: 0,
        format: 'jpeg',
        jpegQuality: 0.95,
      }),
    ).toBeNull();

    // Web canvas brightness/contrast adjustment path
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const mockCtx = {
      filter: '',
      drawImage: jest.fn(),
      getImageData: jest.fn(() => ({ data: new Uint8ClampedArray([100, 120, 140, 255]) })),
      putImageData: jest.fn(),
    };
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => mockCtx,
        toDataURL: () => 'data:image/jpeg;base64,QURKVVNURUQ=',
      }),
    };
    (globalThis as Record<string, unknown>).window = {
      Image: class {
        crossOrigin = '';
        naturalWidth = 400;
        naturalHeight = 600;
        onload: (() => void) | null = null;
        set src(_v: string) {
          setTimeout(() => this.onload?.(), 0);
        }
      },
    };
    try {
      const adjWeb = await applyImageAdjustments('data:image/jpeg;base64,SU4=', 0.15, 1.25);
      expect(adjWeb).toEqual({ status: 'applied', uri: 'data:image/jpeg;base64,QURKVVNURUQ=' });
      expect(mockCtx.drawImage).toHaveBeenCalled();
    } finally {
      (globalThis as Record<string, unknown>).document = origDoc;
      (globalThis as Record<string, unknown>).window = origWin;
    }
  });
});
