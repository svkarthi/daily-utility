import * as ImageManipulator from 'expo-image-manipulator';
import { Image, NativeModules, Platform } from 'react-native';

import {
  applyImageAdjustments,
  applyPerspectiveCropAndStraighten,
  applyToneRecipe,
  computeHistogram,
  DEFAULT_QUAD_CORNERS,
  deshadowImage,
  detectDocumentCorners,
  expandCanvasImage,
  extractInkStamp,
  FULL_QUAD_CORNERS,
  isNativeAdjustAvailable,
  isNativeCanvasExpandAvailable,
  isNativeDeshadowAvailable,
  isNativeExtractInkStampAvailable,
  isNativeOcrBoxesAvailable,
  isNativePageRenderAvailable,
  isNativePerspectiveAvailable,
  isNativeRestoreAvailable,
  isNativeSplitSpreadAvailable,
  isNativeToneLabAvailable,
  renderEditedPageNative,
  restoreDocumentImage,
  splitSpreadImage,
} from '../src/features/scanner/services/imageTransformService';
import { renderPageForExport } from '../src/features/scanner/services/pageRenderService';
import { DEFAULT_TONE_RECIPE, type PageAnnotation, type ScannedPage } from '../src/features/scanner/types';

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(async (uri: string) => ({ uri: `${uri}_manip.jpg` })),
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));

jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    exists = false;
    async base64() {
      return 'AAAA';
    }
  },
}));

/**
 * Installs a lightweight in-memory 2D Canvas + Image environment so every pixel loop
 * in imageTransformService.ts and pageRenderService.ts executes genuinely in Node/Jest.
 */
function installMockWebCanvas(opts: {
  width?: number;
  height?: number;
  pixelMode?: 'document' | 'blank' | 'dark-specks' | 'transparent-edge';
  imageError?: boolean;
  nullContext?: boolean;
} = {}) {
  const width = opts.width ?? 36;
  const height = opts.height ?? 36;
  const mode = opts.pixelMode ?? 'document';

  const makePixels = (w: number, h: number): Uint8ClampedArray => {
    const arr = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (mode === 'blank') {
          arr[idx] = 252;
          arr[idx + 1] = 252;
          arr[idx + 2] = 252;
          arr[idx + 3] = 255;
        } else if (mode === 'transparent-edge' && (x < 2 || y < 2)) {
          arr[idx] = 0;
          arr[idx + 1] = 0;
          arr[idx + 2] = 0;
          arr[idx + 3] = 0;
        } else if (mode === 'dark-specks' && x === 10 && y === 10) {
          arr[idx] = 40;
          arr[idx + 1] = 40;
          arr[idx + 2] = 40;
          arr[idx + 3] = 255;
        } else if (x >= 8 && x <= 14 && y >= 8 && y <= 14) {
          arr[idx] = 20;
          arr[idx + 1] = 40;
          arr[idx + 2] = 140;
          arr[idx + 3] = 255;
        } else if (x === 15 && y >= 8 && y <= 14) {
          arr[idx] = 180;
          arr[idx + 1] = 180;
          arr[idx + 2] = 180;
          arr[idx + 3] = 255;
        } else if (x >= 20 && x <= 25 && y >= 20 && y <= 25) {
          arr[idx] = 200;
          arr[idx + 1] = 202;
          arr[idx + 2] = 198;
          arr[idx + 3] = 255;
        } else {
          const shade = Math.min(255, 225 + Math.floor((x / Math.max(1, w)) * 25));
          arr[idx] = shade;
          arr[idx + 1] = Math.max(0, shade - 4);
          arr[idx + 2] = Math.max(0, shade - 10);
          arr[idx + 3] = 255;
        }
      }
    }
    return arr;
  };

  const origDoc = (globalThis as Record<string, unknown>).document;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origOs = Platform.OS;

  Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });

  const createCanvas = () => ({
    width,
    height,
    getContext: jest.fn(() => {
      if (opts.nullContext) return null;
      return {
        filter: 'none',
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        font: '12px sans-serif',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        imageSmoothingEnabled: true,
        save: jest.fn(),
        restore: jest.fn(),
        translate: jest.fn(),
        rotate: jest.fn(),
        scale: jest.fn(),
        fillRect: jest.fn(),
        strokeRect: jest.fn(),
        drawImage: jest.fn(),
        beginPath: jest.fn(),
        moveTo: jest.fn(),
        lineTo: jest.fn(),
        ellipse: jest.fn(),
        stroke: jest.fn(),
        fillText: jest.fn(),
        getImageData: jest.fn((_x: number, _y: number, sw: number, sh: number) => ({
          width: sw,
          height: sh,
          data: makePixels(sw, sh),
        })),
        putImageData: jest.fn(),
      };
    }),
    toDataURL: jest.fn((mime: string = 'image/jpeg') => `data:${mime};base64,MOCKED`),
  });

  (globalThis as Record<string, unknown>).document = {
    createElement: jest.fn((tag: string) => (tag === 'canvas' ? createCanvas() : {})),
  };

  (globalThis as Record<string, unknown>).window = {
    Image: class MockWebImage {
      naturalWidth = width;
      naturalHeight = height;
      crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        if (opts.imageError) {
          queueMicrotask(() => this.onerror?.());
        } else {
          queueMicrotask(() => this.onload?.());
        }
      }
    },
  };

  return () => {
    Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    (globalThis as Record<string, unknown>).document = origDoc;
    (globalThis as Record<string, unknown>).window = origWin;
  };
}

describe('imageTransformService — Web Canvas & cross-platform fallback engines', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    NativeModules.ImageTransform = undefined;
  });

  it('reports availability accurately across web and iOS platforms', () => {
    const origOs = Platform.OS;
    try {
      Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
      expect(isNativePerspectiveAvailable()).toBe(false);
      expect(isNativeAdjustAvailable()).toBe(true);
      expect(isNativeDeshadowAvailable()).toBe(true);
      expect(isNativeExtractInkStampAvailable()).toBe(true);
      expect(isNativeSplitSpreadAvailable()).toBe(true);
      expect(isNativeToneLabAvailable()).toBe(true);
      expect(isNativeRestoreAvailable()).toBe(true);
      expect(isNativeCanvasExpandAvailable()).toBe(true);
      expect(isNativeOcrBoxesAvailable()).toBe(true);
      expect(isNativePageRenderAvailable()).toBe(false);

      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      expect(isNativeAdjustAvailable()).toBe(false);
      expect(isNativeDeshadowAvailable()).toBe(false);
      expect(isNativeExtractInkStampAvailable()).toBe(false);
      expect(isNativeToneLabAvailable()).toBe(false);
      expect(isNativeRestoreAvailable()).toBe(false);
      expect(isNativeCanvasExpandAvailable()).toBe(false);
      expect(isNativeOcrBoxesAvailable()).toBe(false);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });

  it('executes Web Canvas adjustments, De-Shadow, Ink Stamp extraction, and blank-paper rejection', async () => {
    const cleanup = installMockWebCanvas({ width: 32, height: 32, pixelMode: 'document' });
    try {
      expect(await applyImageAdjustments('data:image/jpeg;base64,a', 0, 1)).toEqual({
        status: 'unchanged',
        uri: 'data:image/jpeg;base64,a',
      });
      const adj = await applyImageAdjustments('data:image/jpeg;base64,a', 0.2, 1.25);
      expect(adj).toEqual({ status: 'applied', uri: 'data:image/jpeg;base64,MOCKED' });

      expect(await deshadowImage('data:image/jpeg;base64,a', 0)).toEqual({
        status: 'unchanged',
        uri: 'data:image/jpeg;base64,a',
      });
      const ds = await deshadowImage('data:image/jpeg;base64,a', 0.75);
      expect(ds).toEqual({ status: 'applied', uri: 'data:image/jpeg;base64,MOCKED' });

      const stamp = await extractInkStamp('data:image/jpeg;base64,a', 0.78);
      expect(stamp).toBe('data:image/png;base64,MOCKED');
    } finally {
      cleanup();
    }

    const cleanupBlank = installMockWebCanvas({ width: 24, height: 24, pixelMode: 'blank' });
    try {
      await expect(extractInkStamp('data:image/jpeg;base64,blank', 0.78)).rejects.toThrow(
        /No ink or stamp detected/i,
      );
    } finally {
      cleanupBlank();
    }

    const cleanupTrans = installMockWebCanvas({ width: 24, height: 24, pixelMode: 'transparent-edge' });
    try {
      const png = await extractInkStamp('data:image/png;base64,t', 0.78);
      expect(png).toBe('data:image/png;base64,MOCKED');
    } finally {
      cleanupTrans();
    }
  });

  it('executes Web Canvas Split Spread (vertical/horizontal, with/without deshadow) and iOS fallback', async () => {
    const cleanup = installMockWebCanvas({ width: 40, height: 30 });
    try {
      const vRes = await splitSpreadImage('data:image/jpeg;base64,book', {
        orientation: 'vertical',
        splitRatio: 0.5,
        deshadowGutter: true,
      });
      expect(vRes.firstUri).toContain('data:image/jpeg');
      expect(vRes.secondUri).toContain('data:image/jpeg');

      const hRes = await splitSpreadImage('data:image/jpeg;base64,book', {
        orientation: 'horizontal',
        splitRatio: 0.45,
        deshadowGutter: false,
      });
      expect(hRes.firstUri).toContain('data:image/jpeg');
    } finally {
      cleanup();
    }

    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    const sizeSpy = jest.spyOn(Image, 'getSize').mockImplementation((_u, ok) => ok(40, 40));
    try {
      const fb = await splitSpreadImage('file:///small.jpg', {
        orientation: 'vertical',
        splitRatio: 0.5,
      });
      expect(fb.firstUri).toBe('file:///small.jpg_manip.jpg');
      expect(ImageManipulator.manipulateAsync).toHaveBeenCalledTimes(2);
    } finally {
      sizeSpy.mockRestore();
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });

  it('executes Web Canvas Histogram, Tone Lab (all curves + sharpen + WB + deshadow), Restore, and Expand Canvas', async () => {
    const cleanup = installMockWebCanvas({ width: 32, height: 32, pixelMode: 'dark-specks' });
    try {
      const hist = await computeHistogram('data:image/jpeg;base64,h');
      expect(hist).not.toBeNull();
      expect(hist!.bins).toHaveLength(64);
      expect(hist!.clipLowPct).toBeGreaterThanOrEqual(0);
      expect(hist!.clipHighPct).toBeGreaterThanOrEqual(0);

      for (const curvePreset of ['none', 'sCurve', 'liftShadows', 'crispInk'] as const) {
        const res = await applyToneRecipe('data:image/jpeg;base64,t', {
          ...DEFAULT_TONE_RECIPE,
          blackPoint: 10,
          whitePoint: 240,
          gamma: 1.15,
          curvePreset,
          temperature: 12,
          tint: -6,
          autoWhiteBalance: true,
          saturation: 1.2,
          sharpen: curvePreset === 'crispInk' ? 0.45 : 0,
          deshadow: curvePreset === 'sCurve' ? 0.4 : 0,
        });
        expect(res).toEqual({ status: 'applied', uri: 'data:image/jpeg;base64,MOCKED' });
      }

      const restoredAll = await restoreDocumentImage('data:image/jpeg;base64,r', {
        strength: 0.65,
        removeBleedThrough: true,
        despeckle: true,
        preserveWarmPaper: true,
      });
      expect(restoredAll).toEqual({ status: 'applied', uri: 'data:image/jpeg;base64,MOCKED' });

      const restoredFast = await restoreDocumentImage('data:image/jpeg;base64,r', {
        strength: 0.5,
        removeBleedThrough: false,
        despeckle: false,
        preserveWarmPaper: false,
      });
      expect(restoredFast.status).toBe('applied');

      for (const aspect of ['a4', 'letter', 'square'] as const) {
        const exp = await expandCanvasImage('data:image/jpeg;base64,e', aspect, 0.1, -0.1, 0.8);
        expect(exp).toEqual({ status: 'applied', uri: 'data:image/jpeg;base64,MOCKED' });
      }
    } finally {
      cleanup();
    }

    const cleanupHuge = installMockWebCanvas({ width: 2400, height: 2400 });
    try {
      const exp = await expandCanvasImage('data:image/jpeg;base64,big', 'a4', 0, 0, 0.5);
      expect(exp.status).toBe('applied');
    } finally {
      cleanupHuge();
    }
  });

  it('handles iOS unavailable statuses, perspective fallback, and canvas error rejections cleanly', async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    try {
      expect((await applyImageAdjustments('file:///a.jpg', 0.2, 1.1)).status).toBe('unavailable');
      expect((await deshadowImage('file:///a.jpg', 0.5)).status).toBe('unavailable');
      await expect(extractInkStamp('file:///a.jpg', 0.78)).rejects.toThrow(/Android/i);
      expect((await applyToneRecipe('file:///a.jpg', DEFAULT_TONE_RECIPE)).status).toBe('unavailable');
      expect(
        (
          await restoreDocumentImage('file:///a.jpg', {
            strength: 0.5,
            removeBleedThrough: true,
            despeckle: false,
            preserveWarmPaper: false,
          })
        ).status,
      ).toBe('unavailable');
      expect((await expandCanvasImage('file:///a.jpg', 'a4', 0, 0, 0.85)).status).toBe('unavailable');
      expect(await computeHistogram('file:///a.jpg')).toBeNull();
      expect(await detectDocumentCorners('file:///a.jpg')).toMatchObject({ detected: false });
      expect(
        await renderEditedPageNative({
          uri: 'file:///a.jpg',
          rotation: 0,
          filter: 'original',
          maxWidth: 0,
          format: 'jpeg',
          jpegQuality: 0.9,
        }),
      ).toBeNull();

      const sizeSpy = jest.spyOn(Image, 'getSize').mockImplementation((_u, ok) => ok(1000, 1400));
      const cropped = await applyPerspectiveCropAndStraighten(
        'file:///p.jpg',
        DEFAULT_QUAD_CORNERS,
        3.5,
      );
      expect(cropped).toBe('file:///p.jpg_manip.jpg');
      expect(await applyPerspectiveCropAndStraighten('file:///p.jpg', FULL_QUAD_CORNERS, 0)).toBe(
        'file:///p.jpg',
      );
      await expect(
        applyPerspectiveCropAndStraighten('file:///p.jpg', {
          tl: { x: 0.9, y: 0.1 },
          tr: { x: 0.1, y: 0.1 },
          br: { x: 0.9, y: 0.9 },
          bl: { x: 0.1, y: 0.9 },
        }),
      ).rejects.toThrow(/convex/i);
      sizeSpy.mockRestore();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }

    const cleanupErr = installMockWebCanvas({ imageError: true });
    try {
      await expect(applyImageAdjustments('data:image/jpeg;base64,bad', 0.2, 1.2)).rejects.toThrow();
      await expect(deshadowImage('data:image/jpeg;base64,bad', 0.5)).rejects.toThrow();
      await expect(extractInkStamp('data:image/jpeg;base64,bad', 0.78)).rejects.toThrow();
      await expect(applyToneRecipe('data:image/jpeg;base64,bad', DEFAULT_TONE_RECIPE)).rejects.toThrow();
      await expect(expandCanvasImage('data:image/jpeg;base64,bad', 'a4', 0, 0, 0.8)).rejects.toThrow();
    } finally {
      cleanupErr();
    }

    const cleanupNull = installMockWebCanvas({ nullContext: true });
    try {
      await expect(applyImageAdjustments('data:image/jpeg;base64,n', 0.2, 1.2)).rejects.toThrow(/context/i);
      await expect(deshadowImage('data:image/jpeg;base64,n', 0.5)).rejects.toThrow(/context/i);
      await expect(extractInkStamp('data:image/jpeg;base64,n', 0.78)).rejects.toThrow(/context/i);
      await expect(applyToneRecipe('data:image/jpeg;base64,n', DEFAULT_TONE_RECIPE)).rejects.toThrow(/context/i);
      await expect(expandCanvasImage('data:image/jpeg;base64,n', 'a4', 0, 0, 0.8)).rejects.toThrow(/context/i);
    } finally {
      cleanupNull();
    }
  });
});

describe('pageRenderService — full Web Canvas annotation burn-in pipeline', () => {
  it('renders every annotation type, rotation, filter, and resize on Web Canvas', async () => {
    const cleanup = installMockWebCanvas({ width: 400, height: 300 });
    try {
      const allAnnotations: PageAnnotation[] = [
        { id: 'r1', type: 'redact', x: 0.05, y: 0.05, width: 0.2, height: 0.1 },
        { id: 'w1', type: 'whiteout', x: 0.3, y: 0.05, width: 0.2, height: 0.1 },
        { id: 'he1', type: 'heal', x: 0.55, y: 0.05, width: 0.2, height: 0.1 },
        { id: 'hl1', type: 'highlight', x: 0.05, y: 0.2, width: 0.3, height: 0.08, opacity: 0.8 },
        {
          id: 'sig1',
          type: 'signature',
          x: 0.4,
          y: 0.2,
          width: 0.25,
          height: 0.12,
          svgMarkup: '<svg viewBox="0 0 320 160"><path d="M 10 20 L 80 60 L 140 30" stroke="#111827" stroke-width="4" /></svg>',
          opacity: 0.9,
        },
        {
          id: 'st1',
          type: 'stamp',
          x: 0.7,
          y: 0.2,
          width: 0.2,
          height: 0.15,
          imageUri: 'data:image/png;base64,STAMP',
          opacity: 0.85,
        },
        {
          id: 'p1',
          type: 'path',
          x: 0.1,
          y: 0.4,
          width: 0.3,
          height: 0.2,
          points: [[0.1, 0.4], [0.25, 0.5], [0.4, 0.6]],
          color: '#1D4ED8',
          strokeWidth: 0.007,
        },
        {
          id: 'p-dot',
          type: 'path',
          x: 0.5,
          y: 0.4,
          width: 0.02,
          height: 0.02,
          points: [[0.5, 0.4]],
          color: '#DC2626',
          strokeWidth: 0.007,
        },
        {
          id: 'sh-rect',
          type: 'shape',
          shape: 'rect',
          x: 0.1,
          y: 0.65,
          width: 0.15,
          height: 0.1,
          color: '#DC2626',
          strokeWidth: 0.007,
        },
        {
          id: 'sh-ell',
          type: 'shape',
          shape: 'ellipse',
          x: 0.3,
          y: 0.65,
          width: 0.15,
          height: 0.1,
          color: '#16A34A',
          strokeWidth: 0.007,
        },
        {
          id: 'sh-line',
          type: 'shape',
          shape: 'line',
          x: 0.5,
          y: 0.65,
          width: 0.15,
          height: 0.1,
          color: '#1D4ED8',
          strokeWidth: 0.007,
          lineRotation: 90,
        },
        {
          id: 'sh-arr',
          type: 'shape',
          shape: 'arrow',
          x: 0.7,
          y: 0.65,
          width: 0.15,
          height: 0.1,
          color: '#1D4ED8',
          strokeWidth: 0.007,
          lineRotation: 180,
        },
        {
          id: 'tx1',
          type: 'text',
          x: 0.1,
          y: 0.82,
          width: 0.3,
          height: 0.08,
          text: 'APPROVED',
          color: '#1D4ED8',
          bgColor: 'rgba(255,255,255,0.88)',
          opacity: 0.95,
        },
      ];

      const page: ScannedPage = {
        id: 'web-full',
        uri: 'data:image/jpeg;base64,SRC',
        rotation: 90,
        filter: 'document',
        annotationSpace: 'image',
        annotations: allAnnotations,
        addedAt: '2027-01-02T00:00:00.000Z',
      };

      const out = await renderPageForExport(page, {
        format: 'png',
        quality: 'medium',
        maxWidthOverride: 200,
      });
      expect(out.burnedIn).toBe(true);
      expect(out.uri).toBe('data:image/png;base64,MOCKED');

      const out180 = await renderPageForExport(
        { ...page, rotation: 180, filter: 'bw', annotations: undefined },
        { format: 'jpeg', quality: 'small', maxWidthOverride: 150 },
      );
      expect(out180.burnedIn).toBe(true);
    } finally {
      cleanup();
    }
  });
});
