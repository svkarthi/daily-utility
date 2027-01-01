import * as ImageManipulator from 'expo-image-manipulator';
import { Image, NativeModules, Platform } from 'react-native';

import {
  applyImageAdjustments,
  applyPerspectiveCropAndStraighten,
  DEFAULT_QUAD_CORNERS,
  detectDocumentCorners,
  FULL_QUAD_CORNERS,
  isNativePerspectiveAvailable,
} from '../src/features/scanner/services/imageTransformService';

const withAndroidImageTransform = require('../plugins/withAndroidImageTransform');

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));

describe('imageTransformService & Android native plugin', () => {
  const originalPlatform = Platform.OS;
  const originalNativeMod = NativeModules.ImageTransform;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    NativeModules.ImageTransform = undefined;
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: originalPlatform, configurable: true });
    NativeModules.ImageTransform = originalNativeMod;
  });

  it('registers ImageTransformPackage in MainApplication.kt idempotently', () => {
    const sample = `
      override fun getPackages(): List<ReactPackage> =
        PackageList(this).packages.apply {
          add(RichSharePackage())
        }
    `;
    const once = withAndroidImageTransform.addImageTransformPackage(sample);
    expect(once).toContain('add(ImageTransformPackage())');
    const twice = withAndroidImageTransform.addImageTransformPackage(once);
    expect(twice).toBe(once);
  });

  it('uses native Android Matrix.setPolyToPoly module when available and clamps inputs', async () => {
    const nativePerspective = jest.fn().mockResolvedValue('file:///scanned-docs/warped.jpg');
    const nativeAdjust = jest.fn().mockResolvedValue('file:///scanned-docs/adjusted.jpg');
    NativeModules.ImageTransform = {
      perspectiveCropAndStraighten: nativePerspective,
      adjustImage: nativeAdjust,
    };

    expect(isNativePerspectiveAvailable()).toBe(true);

    const out = await applyPerspectiveCropAndStraighten(
      'file:///scanned-docs/raw.jpg',
      {
        tl: { x: -0.2, y: 0.1 },
        tr: { x: 1.4, y: 0.05 },
        br: { x: 0.95, y: 1.2 },
        bl: { x: 0.05, y: 0.9 },
      },
      25,
    );

    expect(out).toBe('file:///scanned-docs/warped.jpg');
    expect(nativePerspective).toHaveBeenCalledWith(
      'file:///scanned-docs/raw.jpg',
      0,
      0.1,
      1,
      0.05,
      0.95,
      1,
      0.05,
      0.9,
      15,
    );

    const adj = await applyImageAdjustments('file:///scanned-docs/raw.jpg', 0.9, 0.2);
    expect(adj).toBe('file:///scanned-docs/adjusted.jpg');
    expect(nativeAdjust).toHaveBeenCalledWith('file:///scanned-docs/raw.jpg', 0.4, 0.6);
  });

  it('returns the original URI without calling native when adjustments are neutral', async () => {
    const nativeAdjust = jest.fn();
    NativeModules.ImageTransform = { adjustImage: nativeAdjust };

    const out = await applyImageAdjustments('file:///scanned-docs/raw.jpg', 0, 1);
    expect(out).toBe('file:///scanned-docs/raw.jpg');
    expect(nativeAdjust).not.toHaveBeenCalled();
  });

  it('falls back to expo-image-manipulator bounding crop + tilt when native module is absent', async () => {
    expect(isNativePerspectiveAvailable()).toBe(false);
    jest.spyOn(Image, 'getSize').mockImplementation((_uri, onSuccess) => {
      onSuccess(1000, 2000);
    });
    (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValueOnce({
      uri: 'file:///scanned-docs/fallback.jpg',
    });

    const out = await applyPerspectiveCropAndStraighten(
      'file:///scanned-docs/raw.jpg',
      DEFAULT_QUAD_CORNERS,
      -4.5,
    );

    expect(out).toBe('file:///scanned-docs/fallback.jpg');
    expect(ImageManipulator.manipulateAsync).toHaveBeenCalledWith(
      'file:///scanned-docs/raw.jpg',
      [
        { crop: { originX: 40, originY: 80, width: 920, height: 1840 } },
        { rotate: -4.5 },
      ],
      { compress: 0.92, format: 'jpeg' },
    );
  });

  it('skips manipulation in fallback mode when full frame and zero tilt', async () => {
    const out = await applyPerspectiveCropAndStraighten(
      'file:///scanned-docs/raw.jpg',
      FULL_QUAD_CORNERS,
      0,
    );
    expect(out).toBe('file:///scanned-docs/raw.jpg');
    expect(ImageManipulator.manipulateAsync).not.toHaveBeenCalled();
  });

  it('detects document corners natively on Android and falls back cleanly when unavailable', async () => {
    await expect(detectDocumentCorners('file:///scanned-docs/raw.jpg')).resolves.toEqual(
      DEFAULT_QUAD_CORNERS,
    );

    const nativeDetect = jest.fn().mockResolvedValue({
      tlX: 0.1,
      tlY: 0.12,
      trX: 0.91,
      trY: 0.08,
      brX: 0.94,
      brY: 0.89,
      blX: 0.07,
      blY: 0.92,
    });
    NativeModules.ImageTransform = { detectDocumentCorners: nativeDetect };

    const detected = await detectDocumentCorners('file:///scanned-docs/raw.jpg');
    expect(detected).toEqual({
      tl: { x: 0.1, y: 0.12 },
      tr: { x: 0.91, y: 0.08 },
      br: { x: 0.94, y: 0.89 },
      bl: { x: 0.07, y: 0.92 },
    });
  });
});
