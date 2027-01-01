import * as ImageManipulator from 'expo-image-manipulator';
import { Image, NativeModules, Platform } from 'react-native';

export type NormalizedPoint = {
  /** 0..1 relative to image width */
  x: number;
  /** 0..1 relative to image height */
  y: number;
};

export type QuadCorners = {
  tl: NormalizedPoint;
  tr: NormalizedPoint;
  br: NormalizedPoint;
  bl: NormalizedPoint;
};

export const DEFAULT_QUAD_CORNERS: QuadCorners = {
  tl: { x: 0.04, y: 0.04 },
  tr: { x: 0.96, y: 0.04 },
  br: { x: 0.96, y: 0.96 },
  bl: { x: 0.04, y: 0.96 },
};

export const FULL_QUAD_CORNERS: QuadCorners = {
  tl: { x: 0, y: 0 },
  tr: { x: 1, y: 0 },
  br: { x: 1, y: 1 },
  bl: { x: 0, y: 1 },
};

type NativeImageTransformModule = {
  perspectiveCropAndStraighten?: (
    fileUri: string,
    tlX: number,
    tlY: number,
    trX: number,
    trY: number,
    brX: number,
    brY: number,
    blX: number,
    blY: number,
    tiltDegrees: number,
  ) => Promise<string>;
  adjustImage?: (
    fileUri: string,
    brightness: number,
    contrast: number,
  ) => Promise<string>;
  detectDocumentCorners?: (fileUri: string) => Promise<{
    tlX: number;
    tlY: number;
    trX: number;
    trY: number;
    brX: number;
    brY: number;
    blX: number;
    blY: number;
  }>;
};

function getNativeTransform(): NativeImageTransformModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = NativeModules.ImageTransform as NativeImageTransformModule | undefined;
  return mod ?? null;
}

export function isNativePerspectiveAvailable(): boolean {
  return Boolean(getNativeTransform()?.perspectiveCropAndStraighten);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function getImageSize(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    Image.getSize(
      uri,
      (width, height) => resolve({ width, height }),
      (err) => reject(err),
    );
  });
}

/**
 * Applies 4-corner perspective warp & fine-angle straighten (100% offline).
 * Uses native Android `Matrix.setPolyToPoly` homography when available, falling back
 * to bounding-box crop + fine rotation via `expo-image-manipulator` on iOS/Web/tests.
 */
export async function applyPerspectiveCropAndStraighten(
  uri: string,
  corners: QuadCorners,
  tiltDegrees: number = 0,
): Promise<string> {
  const safeTilt = Math.max(-15, Math.min(15, tiltDegrees));
  const c: QuadCorners = {
    tl: { x: clamp01(corners.tl.x), y: clamp01(corners.tl.y) },
    tr: { x: clamp01(corners.tr.x), y: clamp01(corners.tr.y) },
    br: { x: clamp01(corners.br.x), y: clamp01(corners.br.y) },
    bl: { x: clamp01(corners.bl.x), y: clamp01(corners.bl.y) },
  };

  const native = getNativeTransform();
  if (native?.perspectiveCropAndStraighten) {
    return await native.perspectiveCropAndStraighten(
      uri,
      c.tl.x,
      c.tl.y,
      c.tr.x,
      c.tr.y,
      c.br.x,
      c.br.y,
      c.bl.x,
      c.bl.y,
      safeTilt,
    );
  }

  // Cross-platform fallback: rectangular bounding-box crop + fine rotation
  const minX = Math.min(c.tl.x, c.bl.x);
  const maxX = Math.max(c.tr.x, c.br.x);
  const minY = Math.min(c.tl.y, c.tr.y);
  const maxY = Math.max(c.bl.y, c.br.y);

  const actions: ImageManipulator.Action[] = [];
  if (minX > 0.005 || minY > 0.005 || maxX < 0.995 || maxY < 0.995) {
    try {
      const { width, height } = await getImageSize(uri);
      const cropW = Math.max(32, Math.round((maxX - minX) * width));
      const cropH = Math.max(32, Math.round((maxY - minY) * height));
      const originX = Math.max(0, Math.min(width - cropW, Math.round(minX * width)));
      const originY = Math.max(0, Math.min(height - cropH, Math.round(minY * height)));
      actions.push({ crop: { originX, originY, width: cropW, height: cropH } });
    } catch {
      // If dimensions are unavailable, skip crop and still apply tilt.
    }
  }
  if (Math.abs(safeTilt) >= 0.25) {
    actions.push({ rotate: safeTilt });
  }
  if (actions.length === 0) return uri;

  const result = await ImageManipulator.manipulateAsync(uri, actions, {
    compress: 0.92,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  return result.uri;
}

/**
 * Applies brightness (-0.4..+0.4) and contrast (0.6..1.6) adjustments offline.
 * Uses native Android ColorMatrix when available.
 */
export async function applyImageAdjustments(
  uri: string,
  brightness: number,
  contrast: number,
): Promise<string> {
  const safeB = Math.max(-0.4, Math.min(0.4, brightness));
  const safeC = Math.max(0.6, Math.min(1.6, contrast));
  if (Math.abs(safeB) < 0.01 && Math.abs(safeC - 1) < 0.01) {
    return uri;
  }

  const native = getNativeTransform();
  if (native?.adjustImage) {
    return await native.adjustImage(uri, safeB, safeC);
  }

  return uri;
}

/**
 * Offline paper-edge corner detection (native Android border-contrast detector).
 * Falls back to a clean inset frame when unavailable (iOS/Web/tests).
 */
export async function detectDocumentCorners(uri: string): Promise<QuadCorners> {
  const native = getNativeTransform();
  if (native?.detectDocumentCorners) {
    try {
      const detected = await native.detectDocumentCorners(uri);
      return {
        tl: { x: clamp01(detected.tlX), y: clamp01(detected.tlY) },
        tr: { x: clamp01(detected.trX), y: clamp01(detected.trY) },
        br: { x: clamp01(detected.brX), y: clamp01(detected.brY) },
        bl: { x: clamp01(detected.blX), y: clamp01(detected.blY) },
      };
    } catch {
      return DEFAULT_QUAD_CORNERS;
    }
  }
  return DEFAULT_QUAD_CORNERS;
}
