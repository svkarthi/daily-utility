import * as ImageManipulator from 'expo-image-manipulator';
import { Image, NativeModules, Platform } from 'react-native';

import {
  applyImageAdjustments,
  applyPerspectiveCropAndStraighten,
  DEFAULT_QUAD_CORNERS,
  detectDocumentCorners,
  FULL_QUAD_CORNERS,
  isNativeAdjustAvailable,
  isNativePerspectiveAvailable,
} from '../src/features/scanner/services/imageTransformService';
import {
  computeContainedRect,
  isConvexQuad,
  rotateAnnotations90Cw,
} from '../src/features/scanner/utils/imageGeometry';

const withAndroidImageTransform = require('../plugins/withAndroidImageTransform');

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));

describe('imageTransformService, geometry utils & Android native plugin', () => {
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

  it('computes exact contained photo rects for landscape, portrait & rotated images', () => {
    // 2:1 landscape card inside 300x300 square canvas -> starts at y=75, height=150
    expect(computeContainedRect(300, 300, 2000, 1000, 0)).toEqual({
      x: 0,
      y: 75,
      width: 300,
      height: 150,
    });
    // Rotated 90 deg -> becomes 1:2 portrait -> starts at x=75, width=150
    expect(computeContainedRect(300, 300, 2000, 1000, 90)).toEqual({
      x: 75,
      y: 0,
      width: 150,
      height: 300,
    });
  });

  it('rejects concave / self-intersecting quads when a corner crosses the opposite diagonal', async () => {
    const concave = {
      tl: { x: 0.8, y: 0.8 },
      tr: { x: 1, y: 0 },
      br: { x: 1, y: 1 },
      bl: { x: 0, y: 1 },
    };
    expect(isConvexQuad(concave)).toBe(false);
    await expect(
      applyPerspectiveCropAndStraighten('file:///scanned-docs/raw.jpg', concave, 0),
    ).rejects.toThrow(/convex/i);
  });

  it('rotates normalized annotation coordinates 90 degrees clockwise accurately', () => {
    const rotated = rotateAnnotations90Cw([
      { id: 'a1', type: 'redact', x: 0.1, y: 0.05, width: 0.4, height: 0.1 },
    ]);
    expect(rotated?.[0].x).toBeCloseTo(0.85);
    expect(rotated?.[0].y).toBeCloseTo(0.1);
    expect(rotated?.[0].width).toBeCloseTo(0.1);
    expect(rotated?.[0].height).toBeCloseTo(0.4);
  });

  it('uses native Android Matrix.setPolyToPoly module when available and clamps inputs', async () => {
    const nativePerspective = jest.fn().mockResolvedValue('file:///scanned-docs/warped.jpg');
    const nativeAdjust = jest.fn().mockResolvedValue('file:///scanned-docs/adjusted.jpg');
    NativeModules.ImageTransform = {
      perspectiveCropAndStraighten: nativePerspective,
      adjustImage: nativeAdjust,
    };

    expect(isNativePerspectiveAvailable()).toBe(true);
    expect(isNativeAdjustAvailable()).toBe(true);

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
    expect(adj).toEqual({ status: 'applied', uri: 'file:///scanned-docs/adjusted.jpg' });
    expect(nativeAdjust).toHaveBeenCalledWith('file:///scanned-docs/raw.jpg', 0.4, 0.6);
  });

  it('reports explicit unchanged and unavailable statuses for adjustImage instead of faking success', async () => {
    const nativeAdjust = jest.fn();
    NativeModules.ImageTransform = { adjustImage: nativeAdjust };

    const unchanged = await applyImageAdjustments('file:///scanned-docs/raw.jpg', 0, 1);
    expect(unchanged).toEqual({ status: 'unchanged', uri: 'file:///scanned-docs/raw.jpg' });
    expect(nativeAdjust).not.toHaveBeenCalled();

    // Remove native module -> must report unavailable, never applied
    NativeModules.ImageTransform = undefined;
    expect(isNativeAdjustAvailable()).toBe(false);
    const unavailable = await applyImageAdjustments('file:///scanned-docs/raw.jpg', 0.15, 1.3);
    expect(unavailable.status).toBe('unavailable');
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
      { compress: 0.96, format: 'jpeg' },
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

  it('returns honest detected/not-detected results so manual corners are never overwritten on failure', async () => {
    const noMod = await detectDocumentCorners('file:///scanned-docs/raw.jpg');
    expect(noMod.detected).toBe(false);

    const nativeDetect = jest
      .fn()
      .mockResolvedValueOnce({ detected: false })
      .mockResolvedValueOnce({
        detected: true,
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

    const blank = await detectDocumentCorners('file:///scanned-docs/blank.jpg');
    expect(blank.detected).toBe(false);

    const detected = await detectDocumentCorners('file:///scanned-docs/raw.jpg');
    expect(detected).toEqual({
      detected: true,
      corners: {
        tl: { x: 0.1, y: 0.12 },
        tr: { x: 0.91, y: 0.08 },
        br: { x: 0.94, y: 0.89 },
        bl: { x: 0.07, y: 0.92 },
      },
    });
  });
});
