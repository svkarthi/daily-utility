import * as ImageManipulator from 'expo-image-manipulator';
import { Image, NativeModules, Platform } from 'react-native';

import type {
  CanvasExpandAspect,
  OcrTextBox,
  PageAnnotation,
  PageRotation,
  RestoreOptions,
  ScanFilter,
  ToneRecipe,
} from '../types';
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
  deshadowImage?: (fileUri: string, strength: number) => Promise<string>;
  extractInkStamp?: (fileUri: string, threshold: number) => Promise<string>;
  splitSpreadImage?: (
    fileUri: string,
    orientation: string,
    splitRatio: number,
    deshadowGutter: boolean,
  ) => Promise<{ firstUri: string; secondUri: string }>;
  computeHistogram?: (
    fileUri: string,
  ) => Promise<{ bins: number[]; clipLowPct: number; clipHighPct: number }>;
  applyToneRecipe?: (fileUri: string, recipeJson: string) => Promise<string>;
  restoreDocumentImage?: (fileUri: string, optionsJson: string) => Promise<string>;
  expandCanvasImage?: (
    fileUri: string,
    targetAspect: string,
    offsetX: number,
    offsetY: number,
    scale: number,
  ) => Promise<string>;
  recognizeTextBlocks?: (fileUri: string) => Promise<OcrTextBox[]>;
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

export function isNativeDeshadowAvailable(): boolean {
  return Platform.OS === 'web' || Boolean(getNativeTransform()?.deshadowImage);
}

export function isNativeExtractInkStampAvailable(): boolean {
  return Platform.OS === 'web' || Boolean(getNativeTransform()?.extractInkStamp);
}

export function isNativeSplitSpreadAvailable(): boolean {
  return true;
}

export function isNativeToneLabAvailable(): boolean {
  return Platform.OS === 'web' || Boolean(getNativeTransform()?.applyToneRecipe);
}

export function isNativeRestoreAvailable(): boolean {
  return Platform.OS === 'web' || Boolean(getNativeTransform()?.restoreDocumentImage);
}

export function isNativeCanvasExpandAvailable(): boolean {
  return Platform.OS === 'web' || Boolean(getNativeTransform()?.expandCanvasImage);
}

export function isNativeOcrBoxesAvailable(): boolean {
  return Platform.OS === 'web' || Boolean(getNativeTransform()?.recognizeTextBlocks);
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

function boxBlurRgba(data: Uint8ClampedArray, w: number, h: number, radius: number): Uint8ClampedArray {
  const tmp = new Uint8ClampedArray(data.length);
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let cnt = 0;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      for (let kx = x0; kx <= x1; kx++) {
        const idx = (y * w + kx) * 4;
        r += data[idx];
        g += data[idx + 1];
        b += data[idx + 2];
        cnt++;
      }
      const o = (y * w + x) * 4;
      tmp[o] = Math.round(r / cnt);
      tmp[o + 1] = Math.round(g / cnt);
      tmp[o + 2] = Math.round(b / cnt);
      tmp[o + 3] = 255;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let cnt = 0;
      for (let ky = y0; ky <= y1; ky++) {
        const idx = (ky * w + x) * 4;
        r += tmp[idx];
        g += tmp[idx + 1];
        b += tmp[idx + 2];
        cnt++;
      }
      const o = (y * w + x) * 4;
      out[o] = Math.round(r / cnt);
      out[o + 1] = Math.round(g / cnt);
      out[o + 2] = Math.round(b / cnt);
      out[o + 3] = 255;
    }
  }
  return out;
}

function dilate3x3Rgba(data: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(w - 1, x + 1);
      let mr = 0;
      let mg = 0;
      let mb = 0;
      for (let ky = y0; ky <= y1; ky++) {
        for (let kx = x0; kx <= x1; kx++) {
          const idx = (ky * w + kx) * 4;
          if (data[idx] > mr) mr = data[idx];
          if (data[idx + 1] > mg) mg = data[idx + 1];
          if (data[idx + 2] > mb) mb = data[idx + 2];
        }
      }
      const o = (y * w + x) * 4;
      out[o] = mr;
      out[o + 1] = mg;
      out[o + 2] = mb;
      out[o + 3] = 255;
    }
  }
  return out;
}

async function applyWebCanvasDeshadow(uri: string, strength: number): Promise<string> {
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
        const origData = ctx.getImageData(0, 0, w, h);

        // Downscale to ~1/16 to estimate illumination map B(x,y)
        const sw = Math.max(24, Math.min(160, Math.round(w / 16)));
        const sh = Math.max(24, Math.min(160, Math.round(h / 16)));
        const smallCanvas = document.createElement('canvas');
        smallCanvas.width = sw;
        smallCanvas.height = sh;
        const sCtx = smallCanvas.getContext('2d');
        if (!sCtx) {
          reject(new Error('Could not initialize illumination canvas.'));
          return;
        }
        sCtx.drawImage(img, 0, 0, sw, sh);
        const sImg = sCtx.getImageData(0, 0, sw, sh);
        let px = dilate3x3Rgba(sImg.data, sw, sh);
        px = boxBlurRgba(px, sw, sh, 3);
        px = boxBlurRgba(px, sw, sh, 3);
        sImg.data.set(px);
        sCtx.putImageData(sImg, 0, 0);

        // Upscale smoothly with bilinear filtering
        const bgCanvas = document.createElement('canvas');
        bgCanvas.width = w;
        bgCanvas.height = h;
        const bCtx = bgCanvas.getContext('2d');
        if (!bCtx) {
          reject(new Error('Could not initialize background canvas.'));
          return;
        }
        bCtx.imageSmoothingEnabled = true;
        bCtx.drawImage(smallCanvas, 0, 0, w, h);
        const bgData = bCtx.getImageData(0, 0, w, h).data;

        const d = origData.data;
        const s = clamp01(strength);
        const invS = 1 - s;
        for (let i = 0; i < d.length; i += 4) {
          const br = Math.max(1, bgData[i]);
          const bg = Math.max(1, bgData[i + 1]);
          const bb = Math.max(1, bgData[i + 2]);
          const nr = Math.min(255, Math.round((d[i] * 255) / br));
          const ng = Math.min(255, Math.round((d[i + 1] * 255) / bg));
          const nb = Math.min(255, Math.round((d[i + 2] * 255) / bb));
          d[i] = Math.max(0, Math.min(255, Math.round(d[i] * invS + nr * s)));
          d[i + 1] = Math.max(0, Math.min(255, Math.round(d[i + 1] * invS + ng * s)));
          d[i + 2] = Math.max(0, Math.min(255, Math.round(d[i + 2] * invS + nb * s)));
        }
        ctx.putImageData(origData, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.96));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to remove shadows.'));
      }
    };
    img.onerror = () => reject(new Error('Could not load image for shadow removal.'));
    img.src = uri;
  });
}

/**
 * 100% offline Shadow & Uneven Lighting Removal ("De-Shadow" / Flat Paper).
 * `strength` is 0..1 (0 = unchanged, 1 = full illumination flattening).
 */
export async function deshadowImage(
  uri: string,
  strength: number,
): Promise<AdjustImageResult> {
  const safeStrength = clamp01(strength);
  if (safeStrength < 0.01) {
    return { status: 'unchanged', uri };
  }

  const native = getNativeTransform();
  if (native?.deshadowImage) {
    const outUri = await native.deshadowImage(uri, safeStrength);
    return { status: 'applied', uri: outUri };
  }

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const outUri = await applyWebCanvasDeshadow(uri, safeStrength);
    return { status: 'applied', uri: outUri };
  }

  return {
    status: 'unavailable',
    message: 'Offline De-Shadow requires the native Android app build.',
  };
}

async function extractWebCanvasInkStamp(uri: string, threshold: number): Promise<string> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('Browser canvas unavailable.');
  }
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxSide = 1200;
        const scale = Math.min(1, maxSide / Math.max(1, img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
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

        const t = Math.max(0.4, Math.min(0.95, threshold));
        const softStart = Math.max(0.15, t - 0.14);
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const r = d[idx];
            const g = d[idx + 1];
            const b = d[idx + 2];
            const origAlpha = d[idx + 3];
            const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;

            let alpha = origAlpha;
            if (origAlpha < 16 || (lum >= t && sat < 0.3)) {
              alpha = 0;
            } else if (lum > softStart && sat < 0.3) {
              const frac = Math.max(0, Math.min(1, (t - lum) / (t - softStart)));
              alpha = Math.max(0, Math.min(255, Math.round(origAlpha * frac)));
            }
            d[idx + 3] = alpha;
            if (alpha > 12) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        ctx.putImageData(imgData, 0, 0);

        if (maxX < minX || maxY < minY) {
          reject(new Error('No ink or stamp detected. Try photographing darker ink on bright paper.'));
          return;
        }
        const pad = 4;
        const cx = Math.max(0, minX - pad);
        const cy = Math.max(0, minY - pad);
        const cw = Math.max(1, Math.min(w - cx, maxX - minX + 1 + pad * 2));
        const ch = Math.max(1, Math.min(h - cy, maxY - minY + 1 + pad * 2));
        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = cw;
        cropCanvas.height = ch;
        const cCtx = cropCanvas.getContext('2d');
        if (cCtx) {
          cCtx.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);
          resolve(cropCanvas.toDataURL('image/png'));
          return;
        }
        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to extract ink stamp.'));
      }
    };
    img.onerror = () => reject(new Error('Could not load photo for ink extraction.'));
    img.src = uri;
  });
}

/**
 * 100% offline Real Ink Signature & Rubber Stamp Extractor.
 * Converts white paper background to transparent PNG and auto-crops padding.
 */
export async function extractInkStamp(
  uri: string,
  threshold: number = 0.78,
): Promise<string> {
  const safeThreshold = Math.max(0.4, Math.min(0.95, threshold));
  const native = getNativeTransform();
  if (native?.extractInkStamp) {
    return await native.extractInkStamp(uri, safeThreshold);
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    return await extractWebCanvasInkStamp(uri, safeThreshold);
  }
  throw new Error('Offline ink signature extraction requires the native Android app build.');
}

export type SplitSpreadOptions = {
  orientation: 'vertical' | 'horizontal';
  splitRatio: number;
  deshadowGutter?: boolean;
};

/**
 * 100% offline Book Spread Auto-Split (2-in-1 -> 2 Clean Pages).
 */
export async function splitSpreadImage(
  uri: string,
  options: SplitSpreadOptions,
): Promise<{ firstUri: string; secondUri: string }> {
  const ratio = Math.max(0.2, Math.min(0.8, options.splitRatio));
  const deshadowGutter = options.deshadowGutter ?? true;

  const native = getNativeTransform();
  if (native?.splitSpreadImage) {
    return await native.splitSpreadImage(uri, options.orientation, ratio, deshadowGutter);
  }

  if (Platform.OS === 'web' && typeof document !== 'undefined' && typeof window !== 'undefined') {
    const splitOnCanvas = (): Promise<{ firstUri: string; secondUri: string }> =>
      new Promise((resolve, reject) => {
        const img = new window.Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          try {
            const w = Math.max(2, img.naturalWidth);
            const h = Math.max(2, img.naturalHeight);
            const isH = options.orientation === 'horizontal';
            const sx = isH ? w : Math.max(1, Math.round(w * ratio));
            const sy = isH ? Math.max(1, Math.round(h * ratio)) : h;

            const c1 = document.createElement('canvas');
            c1.width = isH ? w : sx;
            c1.height = isH ? sy : h;
            c1.getContext('2d')?.drawImage(img, 0, 0, c1.width, c1.height, 0, 0, c1.width, c1.height);

            const c2 = document.createElement('canvas');
            c2.width = isH ? w : Math.max(1, w - sx);
            c2.height = isH ? Math.max(1, h - sy) : h;
            c2
              .getContext('2d')
              ?.drawImage(
                img,
                isH ? 0 : sx,
                isH ? sy : 0,
                c2.width,
                c2.height,
                0,
                0,
                c2.width,
                c2.height,
              );

            resolve({
              firstUri: c1.toDataURL('image/jpeg', 0.96),
              secondUri: c2.toDataURL('image/jpeg', 0.96),
            });
          } catch (err) {
            reject(err instanceof Error ? err : new Error('Failed to split spread.'));
          }
        };
        img.onerror = () => reject(new Error('Could not load image to split spread.'));
        img.src = uri;
      });

    const halves = await splitOnCanvas();
    if (!deshadowGutter) return halves;
    const [d1, d2] = await Promise.all([
      deshadowImage(halves.firstUri, 0.65),
      deshadowImage(halves.secondUri, 0.65),
    ]);
    return {
      firstUri: d1.status === 'applied' ? d1.uri : halves.firstUri,
      secondUri: d2.status === 'applied' ? d2.uri : halves.secondUri,
    };
  }

  // Fallback via ImageManipulator crop
  const { width, height } = await getImageSize(uri);
  const isH = options.orientation === 'horizontal';
  const minSliceX = Math.min(32, Math.max(1, Math.floor(width / 4)));
  const minSliceY = Math.min(32, Math.max(1, Math.floor(height / 4)));
  const splitX = Math.max(minSliceX, Math.min(width - minSliceX, Math.round(width * ratio)));
  const splitY = Math.max(minSliceY, Math.min(height - minSliceY, Math.round(height * ratio)));

  const firstCrop = isH
    ? { originX: 0, originY: 0, width, height: splitY }
    : { originX: 0, originY: 0, width: splitX, height };
  const secondCrop = isH
    ? { originX: 0, originY: splitY, width, height: height - splitY }
    : { originX: splitX, originY: 0, width: width - splitX, height };

  const [r1, r2] = await Promise.all([
    ImageManipulator.manipulateAsync(uri, [{ crop: firstCrop }], {
      compress: 0.96,
      format: ImageManipulator.SaveFormat.JPEG,
    }),
    ImageManipulator.manipulateAsync(uri, [{ crop: secondCrop }], {
      compress: 0.96,
      format: ImageManipulator.SaveFormat.JPEG,
    }),
  ]);
  return { firstUri: r1.uri, secondUri: r2.uri };
}

export type HistogramResult = {
  bins: number[];
  clipLowPct: number;
  clipHighPct: number;
};

/**
 * Computes a 64-bin luminance histogram + shadow/highlight clipping warnings offline.
 */
export async function computeHistogram(uri: string): Promise<HistogramResult | null> {
  const native = getNativeTransform();
  if (native?.computeHistogram) {
    return await native.computeHistogram(uri);
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined' && typeof window !== 'undefined') {
    return new Promise((resolve) => {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const maxSide = 320;
          const s = Math.min(1, maxSide / Math.max(1, img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.round(img.naturalWidth * s));
          const h = Math.max(1, Math.round(img.naturalHeight * s));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const d = ctx.getImageData(0, 0, w, h).data;
          const counts = new Array<number>(64).fill(0);
          let clipLow = 0;
          let clipHigh = 0;
          const total = Math.max(1, w * h);
          for (let i = 0; i < d.length; i += 4) {
            const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
            counts[Math.min(63, Math.max(0, Math.floor(lum / 4)))]++;
            if (lum <= 4) clipLow++;
            if (lum >= 251) clipHigh++;
          }
          const maxBin = Math.max(1, ...counts);
          resolve({
            bins: counts.map((v) => v / maxBin),
            clipLowPct: (clipLow / total) * 100,
            clipHighPct: (clipHigh / total) * 100,
          });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = uri;
    });
  }
  return null;
}

async function applyWebToneRecipe(uri: string, recipe: ToneRecipe): Promise<string> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('Browser canvas unavailable.');
  }
  let working = uri;
  if (recipe.deshadow >= 0.01) {
    working = await applyWebCanvasDeshadow(working, recipe.deshadow);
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

        const blackPt = Math.max(0, Math.min(100, recipe.blackPoint));
        const whitePt = Math.max(blackPt + 16, Math.min(255, recipe.whitePoint));
        const gamma = Math.max(0.4, Math.min(2.5, recipe.gamma));
        const span = Math.max(1, whitePt - blackPt);
        const invGamma = 1 / gamma;
        const lut = new Uint8Array(256);
        for (let i = 0; i < 256; i++) {
          let t = Math.max(0, Math.min(1, (i - blackPt) / span));
          t = Math.pow(t, invGamma);
          if (recipe.curvePreset === 'sCurve') {
            t = t * t * (3 - 2 * t);
          } else if (recipe.curvePreset === 'liftShadows') {
            t = Math.pow(t, 0.78);
          } else if (recipe.curvePreset === 'crispInk') {
            t =
              t < 0.35
                ? t * 0.72
                : t <= 0.72
                  ? 0.252 + ((t - 0.35) / 0.37) * (0.72 - 0.252)
                  : Math.min(1, 0.72 + (t - 0.72) * 1.45);
          }
          lut[i] = Math.max(0, Math.min(255, Math.round(t * 255)));
        }

        let wbR = 1;
        let wbG = 1;
        let wbB = 1;
        if (recipe.autoWhiteBalance) {
          let sR = 0;
          let sG = 0;
          let sB = 0;
          let cnt = 0;
          for (let i = 0; i < d.length; i += 16) {
            sR += d[i];
            sG += d[i + 1];
            sB += d[i + 2];
            cnt++;
          }
          const aR = Math.max(1, sR / Math.max(1, cnt));
          const aG = Math.max(1, sG / Math.max(1, cnt));
          const aB = Math.max(1, sB / Math.max(1, cnt));
          const gray = (aR + aG + aB) / 3;
          wbR = Math.max(0.75, Math.min(1.35, gray / aR));
          wbG = Math.max(0.75, Math.min(1.35, gray / aG));
          wbB = Math.max(0.75, Math.min(1.35, gray / aB));
        }

        const rShift = recipe.temperature * 0.9;
        const bShift = -recipe.temperature * 0.9;
        const gShift = recipe.tint * 0.7;

        for (let i = 0; i < d.length; i += 4) {
          let r = lut[Math.max(0, Math.min(255, Math.round(d[i] * wbR + rShift)))];
          let g = lut[Math.max(0, Math.min(255, Math.round(d[i + 1] * wbG + gShift)))];
          let b = lut[Math.max(0, Math.min(255, Math.round(d[i + 2] * wbB + bShift)))];
          if (Math.abs(recipe.saturation - 1) > 0.01) {
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            r = Math.max(0, Math.min(255, Math.round(lum + (r - lum) * recipe.saturation)));
            g = Math.max(0, Math.min(255, Math.round(lum + (g - lum) * recipe.saturation)));
            b = Math.max(0, Math.min(255, Math.round(lum + (b - lum) * recipe.saturation)));
          }
          d[i] = r;
          d[i + 1] = g;
          d[i + 2] = b;
        }
        const sharpen = Math.max(0, Math.min(1, recipe.sharpen));
        if (sharpen >= 0.02 && d.length >= w * h * 4) {
          const blurred = boxBlurRgba(d, w, h, 1);
          const amt = sharpen * 1.35;
          for (let i = 0; i < d.length; i += 4) {
            d[i] = Math.max(0, Math.min(255, Math.round(d[i] + (d[i] - blurred[i]) * amt)));
            d[i + 1] = Math.max(0, Math.min(255, Math.round(d[i + 1] + (d[i + 1] - blurred[i + 1]) * amt)));
            d[i + 2] = Math.max(0, Math.min(255, Math.round(d[i + 2] + (d[i + 2] - blurred[i + 2]) * amt)));
          }
        }
        ctx.putImageData(imgData, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.96));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to apply Tone Lab recipe.'));
      }
    };
    img.onerror = () => reject(new Error('Could not load image for Tone Lab.'));
    img.src = working;
  });
}

/**
 * 100% offline Tone Lab recipe applier (Levels, Curves, White Balance, Saturation, Sharpen, De-Shadow).
 */
export async function applyToneRecipe(
  uri: string,
  recipe: ToneRecipe,
): Promise<AdjustImageResult> {
  const native = getNativeTransform();
  if (native?.applyToneRecipe) {
    const outUri = await native.applyToneRecipe(uri, JSON.stringify(recipe));
    return { status: 'applied', uri: outUri };
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const outUri = await applyWebToneRecipe(uri, recipe);
    return { status: 'applied', uri: outUri };
  }
  return {
    status: 'unavailable',
    message: 'Offline Tone Lab requires the native Android app build.',
  };
}

function medianHistogram(hist: Int32Array, total: number): number {
  if (total <= 0) return 255;
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= half) return i;
  }
  return 255;
}

async function applyWebCanvasRestore(uri: string, options: RestoreOptions): Promise<string> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('Browser canvas unavailable.');
  }
  const strength = clamp01(options.strength);
  const deshadowed = strength >= 0.01 ? await applyWebCanvasDeshadow(uri, strength) : uri;
  if (!options.removeBleedThrough && !options.despeckle && !options.preserveWarmPaper) {
    return deshadowed;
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
        const hasFullPixels = d.length >= w * h * 4;

        let warmR = 255;
        let warmG = 255;
        let warmB = 255;
        if (options.preserveWarmPaper && hasFullPixels) {
          const rHist = new Int32Array(256);
          const gHist = new Int32Array(256);
          const bHist = new Int32Array(256);
          let cnt = 0;
          const step = Math.max(1, Math.floor(Math.min(w, h) / 40));
          const topY = Math.min(h - 1, 6);
          const botY = Math.max(0, h - 7);
          for (let x = 0; x < w; x += step) {
            const idxTop = (topY * w + x) * 4;
            const idxBot = (botY * w + x) * 4;
            rHist[d[idxTop]]++;
            gHist[d[idxTop + 1]]++;
            bHist[d[idxTop + 2]]++;
            rHist[d[idxBot]]++;
            gHist[d[idxBot + 1]]++;
            bHist[d[idxBot + 2]]++;
            cnt += 2;
          }
          warmR = Math.max(210, medianHistogram(rHist, cnt));
          warmG = Math.max(205, medianHistogram(gHist, cnt));
          warmB = Math.max(195, medianHistogram(bHist, cnt));
        }

        if (options.removeBleedThrough && hasFullPixels) {
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const sat = Math.max(r, g, b) - Math.min(r, g, b);
            if (lum > 182 && sat < 28) {
              const lift = Math.max(0, Math.min(1, (lum - 182) / 73));
              d[i] = Math.round(r + (255 - r) * lift);
              d[i + 1] = Math.round(g + (255 - g) * lift);
              d[i + 2] = Math.round(b + (255 - b) * lift);
            }
          }
        }

        if (options.despeckle && w > 4 && h > 4 && hasFullPixels) {
          const copy = new Uint8ClampedArray(d);
          for (let y = 1; y < h - 1; y++) {
            const row = y * w;
            for (let x = 1; x < w - 1; x++) {
              const c = (row + x) * 4;
              const lum = (copy[c] + copy[c + 1] + copy[c + 2]) / 3;
              if (lum < 170) {
                const n1 = (row + x - 1) * 4;
                const n2 = (row + x + 1) * 4;
                const n3 = (row - w + x) * 4;
                const n4 = (row + w + x) * 4;
                let brightN = 0;
                if ((copy[n1] + copy[n1 + 1] + copy[n1 + 2]) / 3 > 215) brightN++;
                if ((copy[n2] + copy[n2 + 1] + copy[n2 + 2]) / 3 > 215) brightN++;
                if ((copy[n3] + copy[n3 + 1] + copy[n3 + 2]) / 3 > 215) brightN++;
                if ((copy[n4] + copy[n4 + 1] + copy[n4 + 2]) / 3 > 215) brightN++;
                if (brightN >= 3) {
                  d[c] = (copy[n1] + copy[n2] + copy[n3] + copy[n4]) / 4;
                  d[c + 1] = (copy[n1 + 1] + copy[n2 + 1] + copy[n3 + 1] + copy[n4 + 1]) / 4;
                  d[c + 2] = (copy[n1 + 2] + copy[n2 + 2] + copy[n3 + 2] + copy[n4 + 2]) / 4;
                }
              }
            }
          }
        }

        if (options.preserveWarmPaper && hasFullPixels) {
          const tr = warmR / 255;
          const tg = warmG / 255;
          const tb = warmB / 255;
          for (let i = 0; i < d.length; i += 4) {
            d[i] = Math.max(0, Math.min(255, Math.round(d[i] * tr)));
            d[i + 1] = Math.max(0, Math.min(255, Math.round(d[i + 1] * tg)));
            d[i + 2] = Math.max(0, Math.min(255, Math.round(d[i + 2] * tb)));
          }
        }

        ctx.putImageData(imgData, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.96));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to restore document.'));
      }
    };
    img.onerror = () => reject(new Error('Could not load image for document restoration.'));
    img.src = deshadowed;
  });
}

/**
 * 100% offline Scanner Restoration Suite (bleed-through removal, despeckle, preserve warm paper).
 */
export async function restoreDocumentImage(
  uri: string,
  options: RestoreOptions,
): Promise<AdjustImageResult> {
  const native = getNativeTransform();
  if (native?.restoreDocumentImage) {
    const outUri = await native.restoreDocumentImage(uri, JSON.stringify(options));
    return { status: 'applied', uri: outUri };
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const outUri = await applyWebCanvasRestore(uri, options);
    return { status: 'applied', uri: outUri };
  }
  return {
    status: 'unavailable',
    message: 'Offline Document Restoration requires the native Android app build.',
  };
}

/**
 * 100% offline Canvas Expand / Paper Extension to A4, Letter, or Square.
 */
export async function expandCanvasImage(
  uri: string,
  targetAspect: CanvasExpandAspect,
  offsetX: number = 0,
  offsetY: number = 0,
  scale: number = 0.88,
): Promise<AdjustImageResult> {
  const safeOx = Math.max(-0.45, Math.min(0.45, offsetX));
  const safeOy = Math.max(-0.45, Math.min(0.45, offsetY));
  const safeScale = Math.max(0.5, Math.min(1, scale));
  const native = getNativeTransform();
  if (native?.expandCanvasImage) {
    const outUri = await native.expandCanvasImage(uri, targetAspect, safeOx, safeOy, safeScale);
    return { status: 'applied', uri: outUri };
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined' && typeof window !== 'undefined') {
    const outUri = await new Promise<string>((resolve, reject) => {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const sw = Math.max(1, img.naturalWidth);
          const sh = Math.max(1, img.naturalHeight);
          const ratio = targetAspect === 'letter' ? 8.5 / 11 : targetAspect === 'square' ? 1 : 210 / 297;
          let outW = Math.round(sw / safeScale);
          let outH = Math.round(outW / ratio);
          if (outH < Math.round(sh / safeScale)) {
            outH = Math.round(sh / safeScale);
            outW = Math.round(outH * ratio);
          }
          // Match Android native cap for consistent output resolution.
          const maxDim = 3200;
          if (Math.max(outW, outH) > maxDim) {
            const ds = maxDim / Math.max(outW, outH);
            outW = Math.max(64, Math.round(outW * ds));
            outH = Math.max(64, Math.round(outH * ds));
          }
          const canvas = document.createElement('canvas');
          canvas.width = outW;
          canvas.height = outH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable.'));
            return;
          }
          // Sample outer border median RGB like Android for seamless paper extension.
          let paperFill = '#F8F7F4';
          try {
            const sampleScale = Math.min(1, 256 / Math.max(1, sw, sh));
            const sW = Math.max(1, Math.round(sw * sampleScale));
            const sH = Math.max(1, Math.round(sh * sampleScale));
            const sampleCanvas = document.createElement('canvas');
            sampleCanvas.width = sW;
            sampleCanvas.height = sH;
            const sCtx = sampleCanvas.getContext('2d');
            if (sCtx) {
              sCtx.drawImage(img, 0, 0, sW, sH);
              const data = sCtx.getImageData(0, 0, sW, sH).data;
              const rHist = new Int32Array(256);
              const gHist = new Int32Array(256);
              const bHist = new Int32Array(256);
              let cnt = 0;
              const ring = Math.max(2, Math.round(Math.min(sW, sH) * 0.05));
              for (let y = 0; y < sH; y++) {
                for (let x = 0; x < sW; x++) {
                  if (x < ring || x >= sW - ring || y < ring || y >= sH - ring) {
                    const idx = (y * sW + x) * 4;
                    rHist[data[idx]]++;
                    gHist[data[idx + 1]]++;
                    bHist[data[idx + 2]]++;
                    cnt++;
                  }
                }
              }
              paperFill = `rgb(${medianHistogram(rHist, cnt)}, ${medianHistogram(gHist, cnt)}, ${medianHistogram(bHist, cnt)})`;
            }
          } catch {
            // Fall back to neutral paper tone if pixel sampling is unavailable.
          }
          ctx.fillStyle = paperFill;
          ctx.fillRect(0, 0, outW, outH);
          const drawScale = Math.min(outW / sw, outH / sh) * safeScale;
          const dw = sw * drawScale;
          const dh = sh * drawScale;
          const left = (outW - dw) / 2 + safeOx * (outW - dw);
          const top = (outH - dh) / 2 + safeOy * (outH - dh);
          ctx.drawImage(img, left, top, dw, dh);
          resolve(canvas.toDataURL('image/jpeg', 0.96));
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Failed to expand canvas.'));
        }
      };
      img.onerror = () => reject(new Error('Could not load image for canvas expansion.'));
      img.src = uri;
    });
    return { status: 'applied', uri: outUri };
  }
  return {
    status: 'unavailable',
    message: 'Offline Canvas Expand requires the native Android app build.',
  };
}

type TesseractLineLike = {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
};

export function extractTesseractLineBoxes(
  data: {
    blocks?: { paragraphs?: { lines?: TesseractLineLike[] }[] }[] | null;
    lines?: TesseractLineLike[];
  },
  imageWidth: number,
  imageHeight: number,
): OcrTextBox[] {
  const w = Math.max(1, imageWidth);
  const h = Math.max(1, imageHeight);
  const rawLines: TesseractLineLike[] = [];
  if (Array.isArray(data.blocks)) {
    for (const block of data.blocks) {
      for (const para of block.paragraphs ?? []) {
        for (const line of para.lines ?? []) {
          if (line?.text && line?.bbox) rawLines.push(line);
        }
      }
    }
  } else if (Array.isArray(data.lines)) {
    for (const line of data.lines) {
      if (line?.text && line?.bbox) rawLines.push(line);
    }
  }
  return rawLines
    .map((line) => {
      const x0 = clamp01(line.bbox.x0 / w);
      const y0 = clamp01(line.bbox.y0 / h);
      const x1 = clamp01(line.bbox.x1 / w);
      const y1 = clamp01(line.bbox.y1 / h);
      return {
        text: line.text.trim(),
        x: x0,
        y: y0,
        width: clamp01(x1 - x0),
        height: clamp01(y1 - y0),
      };
    })
    .filter((b) => b.text.length > 0 && b.width > 0 && b.height > 0);
}

/**
 * On-device OCR returning normalized [0..1] text bounding boxes for Offline Auto-Redact.
 */
export async function recognizeTextBlocks(uri: string): Promise<OcrTextBox[]> {
  const native = getNativeTransform();
  if (native?.recognizeTextBlocks) {
    return await native.recognizeTextBlocks(uri);
  }
  if (Platform.OS === 'web') {
    const Tesseract = await import('tesseract.js');
    const worker = await Tesseract.createWorker('eng', 1);
    try {
      const res = await worker.recognize(uri, {}, { blocks: true });
      const data = res.data as unknown as Parameters<typeof extractTesseractLineBoxes>[0];
      const img = await new Promise<{ w: number; h: number }>((resolve) => {
        const el = new window.Image();
        el.onload = () =>
          resolve({ w: Math.max(1, el.naturalWidth), h: Math.max(1, el.naturalHeight) });
        el.onerror = () => resolve({ w: 1000, h: 1400 });
        el.src = uri;
      });
      return extractTesseractLineBoxes(data, img.w, img.h);
    } finally {
      await worker.terminate();
    }
  }
  throw new Error('Offline Auto-Redact requires the native Android app build.');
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
