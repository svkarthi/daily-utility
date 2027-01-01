import * as ImageManipulator from 'expo-image-manipulator';
import { Image, NativeModules, Platform } from 'react-native';

import type { PageAnnotation, PageRotation, ScanFilter } from '../types';
import {
  isConvexQuad,
  type NormalizedPoint,
  type QuadCorners,
} from '../utils/imageGeometry';

export type { NormalizedPoint, QuadCorners };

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

export type AdjustImageResult =
  | { status: 'applied'; uri: string }
  | { status: 'unchanged'; uri: string }
  | { status: 'unavailable'; message: string };

export type DetectCornersResult =
  | { detected: true; corners: QuadCorners }
  | { detected: false; reason: string };

type NativeDetectPayload = {
  detected?: boolean;
  tlX?: number;
  tlY?: number;
  trX?: number;
  trY?: number;
  brX?: number;
  brY?: number;
  blX?: number;
  blY?: number;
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
  detectDocumentCorners?: (fileUri: string) => Promise<NativeDetectPayload>;
  renderEditedPage?: (
    fileUri: string,
    rotationDegrees: number,
    filter: string,
    annotationsJson: string,
    maxWidth: number,
    format: string,
    jpegQuality: number,
  ) => Promise<string>;
};

function getNativeTransform(): NativeImageTransformModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = NativeModules?.ImageTransform as NativeImageTransformModule | undefined;
  return mod ?? null;
}

export function isNativePerspectiveAvailable(): boolean {
  return Boolean(getNativeTransform()?.perspectiveCropAndStraighten);
}

export function isNativeAdjustAvailable(): boolean {
  return Platform.OS === 'web' || Boolean(getNativeTransform()?.adjustImage);
}

export function isNativePageRenderAvailable(): boolean {
  return Boolean(getNativeTransform()?.renderEditedPage);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function getImageSize(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    if (typeof Image?.getSize !== 'function') {
      reject(new Error('Image.getSize unavailable'));
      return;
    }
    Image.getSize(
      uri,
      (width, height) => resolve({ width, height }),
      (err) => reject(err),
    );
  });
}

/**
 * Applies 4-corner perspective warp & fine-angle straighten (100% offline).
 * Rejects non-convex or degenerate quads before invoking native homography.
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

  if (!isConvexQuad(c)) {
    throw new Error('Selected corners must form a valid convex rectangle without crossing edges.');
  }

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
    compress: 0.96,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  return result.uri;
}

async function applyWebCanvasAdjustments(
  uri: string,
  brightness: number,
  contrast: number,
): Promise<string> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('Browser canvas unavailable.');
  }
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = Math.max(1, img.naturalWidth);
        const h = Math.max(1, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not initialize canvas context.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        const bFactor = Math.max(0.4, 1 + brightness);
        const scale = bFactor * contrast;
        const translate = bFactor * ((-0.5 * contrast + 0.5) * 255);
        for (let i = 0; i < d.length; i += 4) {
          d[i] = Math.max(0, Math.min(255, Math.round(d[i] * scale + translate)));
          d[i + 1] = Math.max(0, Math.min(255, Math.round(d[i + 1] * scale + translate)));
          d[i + 2] = Math.max(0, Math.min(255, Math.round(d[i + 2] * scale + translate)));
        }
        ctx.putImageData(imgData, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.96));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to adjust image.'));
      }
    };
    img.onerror = () => reject(new Error('Could not load image for adjustment.'));
    img.src = uri;
  });
}

/**
 * Applies brightness (-0.4..+0.4) and contrast (0.6..1.6) adjustments offline.
 * Returns an explicit status so the UI never reports false success when unavailable.
 */
export async function applyImageAdjustments(
  uri: string,
  brightness: number,
  contrast: number,
): Promise<AdjustImageResult> {
  const safeB = Math.max(-0.4, Math.min(0.4, brightness));
  const safeC = Math.max(0.6, Math.min(1.6, contrast));
  if (Math.abs(safeB) < 0.01 && Math.abs(safeC - 1) < 0.01) {
    return { status: 'unchanged', uri };
  }

  const native = getNativeTransform();
  if (native?.adjustImage) {
    const outUri = await native.adjustImage(uri, safeB, safeC);
    return { status: 'applied', uri: outUri };
  }

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const outUri = await applyWebCanvasAdjustments(uri, safeB, safeC);
    return { status: 'applied', uri: outUri };
  }

  return {
    status: 'unavailable',
    message: 'Offline brightness & contrast adjustment requires the native Android app build.',
  };
}

/**
 * Offline paper-edge corner detection. Returns `{ detected: false }` instead of
 * overwriting manual user corners when borders are not reliably found.
 */
export async function detectDocumentCorners(uri: string): Promise<DetectCornersResult> {
  const native = getNativeTransform();
  if (!native?.detectDocumentCorners) {
    return {
      detected: false,
      reason: 'Auto-detect is available in the Android app build — drag corners manually.',
    };
  }

  const detected = await native.detectDocumentCorners(uri);
  if (
    detected?.detected === false ||
    typeof detected?.tlX !== 'number' ||
    typeof detected?.tlY !== 'number' ||
    typeof detected?.trX !== 'number' ||
    typeof detected?.trY !== 'number' ||
    typeof detected?.brX !== 'number' ||
    typeof detected?.brY !== 'number' ||
    typeof detected?.blX !== 'number' ||
    typeof detected?.blY !== 'number'
  ) {
    return {
      detected: false,
      reason: 'No clear page edges found — adjust the corners manually.',
    };
  }

  const corners: QuadCorners = {
    tl: { x: clamp01(detected.tlX), y: clamp01(detected.tlY) },
    tr: { x: clamp01(detected.trX), y: clamp01(detected.trY) },
    br: { x: clamp01(detected.brX), y: clamp01(detected.brY) },
    bl: { x: clamp01(detected.blX), y: clamp01(detected.blY) },
  };
  if (!isConvexQuad(corners)) {
    return {
      detected: false,
      reason: 'Detected edges were unclear — adjust the corners manually.',
    };
  }
  return { detected: true, corners };
}

/**
 * Invokes Android's native offline rasterizer to permanently burn rotation, color filter,
 * opaque redactions, whiteout, highlights, and vector signatures into output pixels.
 */
export async function renderEditedPageNative(params: {
  uri: string;
  rotation: PageRotation;
  filter: ScanFilter;
  annotations?: PageAnnotation[];
  maxWidth: number;
  format: 'jpeg' | 'png';
  jpegQuality: number;
}): Promise<string | null> {
  const native = getNativeTransform();
  if (!native?.renderEditedPage) return null;
  const qInt = Math.max(40, Math.min(100, Math.round(params.jpegQuality * 100)));
  return await native.renderEditedPage(
    params.uri,
    params.rotation || 0,
    params.filter,
    JSON.stringify(params.annotations ?? []),
    Math.max(0, Math.round(params.maxWidth)),
    params.format,
    qInt,
  );
}
