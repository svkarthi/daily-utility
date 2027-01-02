import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Image, PanResponder, Platform } from 'react-native';

import AdjustPageModal from '../src/features/scanner/components/AdjustPageModal';
import CropStraightenModal from '../src/features/scanner/components/CropStraightenModal';
import { renderPageForExport } from '../src/features/scanner/services/pageRenderService';
import type { ScannedPage } from '../src/features/scanner/types';

const mockToast = jest.fn();
const mockDetectCorners = jest.fn();
const mockApplyCrop = jest.fn();
const mockApplyAdjust = jest.fn();
const mockIsAdjustAvailable = jest.fn(() => true);
const mockRenderEditedNative = jest.fn();
const mockManipulateAsync = jest.fn();
const mockFileExists = jest.fn(() => true);
const mockFileBase64 = jest.fn(async () => 'QUJDRA==');

let capturedPanConfig: Parameters<typeof PanResponder.create>[0] | null = null;

jest.mock('@core/components/ToastProvider', () => ({
  useToast: () => ({ showToast: mockToast }),
}));
jest.mock('@core/theme', () => ({
  useTheme: () => ({
    colors: {
      bg: '#fff',
      card: '#fff',
      surface: '#f5f5f5',
      border: '#ddd',
      text: '#111',
      muted: '#666',
      primary: '#6d28d9',
      primaryDark: '#4c1d95',
      danger: '#dc2626',
    },
    isDark: false,
  }),
  spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
  radius: { sm: 6, md: 10, lg: 16, pill: 30 },
}));
jest.mock('@core/components/BottomSheetModal', () => {
  const React = require('react');
  const { View, Text } = require('react-native');
  return {
    BottomSheetModal: ({
      visible,
      title,
      children,
    }: {
      visible: boolean;
      title: string;
      children: React.ReactNode;
    }) =>
      visible
        ? React.createElement(View, { testID: `sheet-${title}` }, React.createElement(Text, null, title), children)
        : null,
  };
});
jest.mock('@core/components/ui', () => {
  const React = require('react');
  const { Pressable, Text } = require('react-native');
  return {
    AppText: ({ children }: { children: React.ReactNode }) => React.createElement(Text, null, children),
    AppButton: ({
      label,
      onPress,
      disabled,
    }: {
      label: string;
      onPress: () => void;
      disabled?: boolean;
    }) =>
      React.createElement(
        Pressable,
        { accessibilityRole: 'button', disabled, onPress: disabled ? undefined : onPress },
        React.createElement(Text, null, label),
      ),
  };
});
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('react-native-svg', () => {
  const React = require('react');
  const { View } = require('react-native');
  const Mock = (props: Record<string, unknown>) => React.createElement(View, props);
  return { __esModule: true, default: Mock, Path: Mock, Polygon: Mock, Line: Mock };
});
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    get exists() {
      return mockFileExists();
    },
    base64: () => mockFileBase64(),
  })),
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  manipulateAsync: (...args: unknown[]) => mockManipulateAsync(...args),
}));
jest.mock('../src/features/scanner/services/imageTransformService', () => {
  const actual = jest.requireActual('../src/features/scanner/services/imageTransformService');
  return {
    ...actual,
    detectDocumentCorners: (...args: unknown[]) => mockDetectCorners(...args),
    applyPerspectiveCropAndStraighten: (...args: unknown[]) => mockApplyCrop(...args),
    applyImageAdjustments: (...args: unknown[]) => mockApplyAdjust(...args),
    isNativeAdjustAvailable: () => mockIsAdjustAvailable(),
    renderEditedPageNative: (...args: unknown[]) => mockRenderEditedNative(...args),
  };
});

const basePage: ScannedPage = {
  id: 'p1',
  uri: 'file:///scanned-docs/p1.jpg',
  rotation: 0,
  filter: 'original',
  addedAt: '2027-01-02T00:00:00.000Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRenderEditedNative.mockReset();
  mockApplyCrop.mockReset();
  mockDetectCorners.mockReset();
  mockApplyAdjust.mockReset();
  capturedPanConfig = null;
  mockIsAdjustAvailable.mockReturnValue(true);
  mockFileExists.mockReturnValue(true);
  mockFileBase64.mockResolvedValue('QUJDRA==');
  mockManipulateAsync.mockResolvedValue({ uri: 'file:///cache/manip.jpg', base64: 'TUFO' });
  jest.spyOn(PanResponder, 'create').mockImplementation((cfg) => {
    capturedPanConfig = cfg;
    return { panHandlers: {} as never, getInteractionHandle: () => undefined };
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('CropStraightenModal', () => {
  it('handles Auto-detect, Full frame, tilt controls, corner/edge drags, and Apply (with & without redactions)', async () => {
    const onApplyUri = jest.fn();
    const onClose = jest.fn();
    mockDetectCorners
      .mockResolvedValueOnce({
        detected: true,
        corners: {
          tl: { x: 0.1, y: 0.1 },
          tr: { x: 0.9, y: 0.1 },
          br: { x: 0.9, y: 0.9 },
          bl: { x: 0.1, y: 0.9 },
        },
      })
      .mockResolvedValueOnce({ detected: false, reason: 'No clear paper edges found' })
      .mockRejectedValueOnce(new Error('Detector crashed'));
    mockApplyCrop.mockResolvedValue('file:///scanned-docs/cropped.jpg');

    const view = await render(
      <CropStraightenModal visible page={basePage} onApplyUri={onApplyUri} onClose={onClose} />,
    );

    // Auto-detect: success, not detected, error
    await fireEvent.press(screen.getByText('Auto-detect'));
    expect(mockToast).toHaveBeenCalledWith('Document edges detected', 'success');

    await fireEvent.press(screen.getByText('Auto-detect'));
    expect(mockToast).toHaveBeenCalledWith('No clear paper edges found', 'info');

    await fireEvent.press(screen.getByText('Auto-detect'));
    expect(mockToast).toHaveBeenCalledWith('Detector crashed', 'error');

    // Full frame reset + tilt right/left/reset
    await fireEvent.press(screen.getByText('Full frame'));
    await fireEvent.press(screen.getByLabelText('Tilt right'));
    expect(screen.getByText('+1°')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Tilt left'));
    await fireEvent.press(screen.getByLabelText('Tilt left'));
    expect(screen.getByText('-1°')).toBeTruthy();
    await fireEvent.press(screen.getByText('-1°'));
    expect(screen.getByText('0°')).toBeTruthy();

    // Exercise PanResponder across corners (tl, tr, br, bl) and edges (top, right, bottom, left)
    expect(capturedPanConfig).toBeTruthy();
    const dragPoints = [
      { x: 0, y: 0, dx: 20, dy: 20 }, // tl
      { x: 300, y: 0, dx: -20, dy: 20 }, // tr
      { x: 300, y: 320, dx: -20, dy: -20 }, // br
      { x: 0, y: 320, dx: 20, dy: -20 }, // bl
      { x: 150, y: 20, dx: 0, dy: 15 }, // top edge
      { x: 280, y: 160, dx: -15, dy: 0 }, // right edge
      { x: 150, y: 300, dx: 0, dy: -15 }, // bottom edge
      { x: 20, y: 160, dx: 15, dy: 0 }, // left edge
    ];
    for (const pt of dragPoints) {
      await act(async () => {
        capturedPanConfig?.onPanResponderGrant?.(
          { nativeEvent: { locationX: pt.x, locationY: pt.y } } as never,
          {} as never,
        );
        capturedPanConfig?.onPanResponderMove?.(
          {} as never,
          { dx: pt.dx, dy: pt.dy } as never,
        );
        capturedPanConfig?.onPanResponderRelease?.({} as never, {} as never);
      });
    }
    await act(async () => {
      capturedPanConfig?.onPanResponderTerminate?.({} as never, {} as never);
    });

    // Apply normal page
    await fireEvent.press(screen.getByText('Apply'));
    expect(mockApplyCrop).toHaveBeenCalledWith(basePage.uri, expect.any(Object), 0);
    expect(onApplyUri).toHaveBeenCalledWith('file:///scanned-docs/cropped.jpg');
    expect(onClose).toHaveBeenCalled();

    // Apply with sensitive redaction burns markup first
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      mockRenderEditedNative.mockResolvedValueOnce('file:///scanned-docs/burned.jpg');
      mockApplyCrop.mockResolvedValueOnce('file:///scanned-docs/cropped_redacted.jpg');
      const redactedPage: ScannedPage = {
        ...basePage,
        id: 'p2',
        annotationSpace: 'image',
        annotations: [{ id: 'a1', type: 'redact', x: 0.1, y: 0.1, width: 0.2, height: 0.1 }],
      };
      await view.rerender(
        <CropStraightenModal visible page={redactedPage} onApplyUri={onApplyUri} onClose={onClose} />,
      );
      await fireEvent.press(screen.getByText('Apply'));
      await waitFor(() =>
        expect(mockApplyCrop).toHaveBeenLastCalledWith(
          'file:///scanned-docs/burned.jpg',
          expect.any(Object),
          0,
        ),
      );
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }

    // Apply error shows toast
    mockApplyCrop.mockRejectedValueOnce(new Error('Crop failed'));
    await view.rerender(
      <CropStraightenModal visible page={basePage} onApplyUri={onApplyUri} onClose={onClose} />,
    );
    await fireEvent.press(screen.getByText('Apply'));
    expect(mockToast).toHaveBeenCalledWith('Crop failed', 'error');

    // Undefined page renders null
    await view.rerender(
      <CropStraightenModal visible page={undefined} onApplyUri={onApplyUri} onClose={onClose} />,
    );
    expect(screen.queryByText('Crop & Straighten')).toBeNull();
  });
});

describe('AdjustPageModal', () => {
  it('supports presets, brightness/contrast steppers, unsupported banner, and Apply outcomes', async () => {
    const onApplyUri = jest.fn();
    const onClose = jest.fn();
    mockIsAdjustAvailable.mockReturnValue(false);

    const view = await render(
      <AdjustPageModal visible page={basePage} onApplyUri={onApplyUri} onClose={onClose} />,
    );
    expect(screen.getByText(/native Android app build/)).toBeTruthy();

    // Switch to supported and test presets & steppers
    mockIsAdjustAvailable.mockReturnValue(true);
    await view.rerender(
      <AdjustPageModal visible page={{ ...basePage, rotation: 90 }} onApplyUri={onApplyUri} onClose={onClose} />,
    );

    await fireEvent.press(screen.getByText('Bright'));
    expect(screen.getByText('+15%')).toBeTruthy();
    await fireEvent.press(screen.getByText('Crisp Text'));
    await fireEvent.press(screen.getByText('Soft'));
    await fireEvent.press(screen.getByText('Reset'));
    await fireEvent.press(screen.getByLabelText('Increase brightness'));
    await fireEvent.press(screen.getByLabelText('Decrease brightness'));
    await fireEvent.press(screen.getByLabelText('Decrease brightness'));
    await fireEvent.press(screen.getByLabelText('Increase contrast'));
    await fireEvent.press(screen.getByLabelText('Decrease contrast'));

    // Apply -> applied
    mockApplyAdjust.mockResolvedValueOnce({ status: 'applied', uri: 'file:///scanned-docs/adj.jpg' });
    await fireEvent.press(screen.getByText('Apply'));
    expect(onApplyUri).toHaveBeenCalledWith('file:///scanned-docs/adj.jpg');
    expect(onClose).toHaveBeenCalledTimes(1);

    // Apply -> unchanged
    mockApplyAdjust.mockResolvedValueOnce({ status: 'unchanged', uri: basePage.uri });
    await fireEvent.press(screen.getByText('Apply'));
    expect(onClose).toHaveBeenCalledTimes(2);

    // Apply -> unsupported message
    mockApplyAdjust.mockResolvedValueOnce({ status: 'unsupported', message: 'Native module missing' });
    await fireEvent.press(screen.getByText('Apply'));
    expect(mockToast).toHaveBeenCalledWith('Native module missing', 'error');

    // Apply -> thrown error
    mockApplyAdjust.mockRejectedValueOnce(new Error('OOM'));
    await fireEvent.press(screen.getByText('Apply'));
    expect(mockToast).toHaveBeenCalledWith('OOM', 'error');

    // Null page
    await view.rerender(
      <AdjustPageModal visible page={undefined} onApplyUri={onApplyUri} onClose={onClose} />,
    );
    expect(screen.queryByText('Adjust Light & Contrast')).toBeNull();
  });
});

describe('pageRenderService web canvas & native export paths', () => {
  it('renders rotated, filtered, redacted, highlighted, whiteout, and signed pages on web canvas', async () => {
    const origOs = Platform.OS;
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });

    const ctxCalls: string[] = [];
    const mockCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: '',
      lineJoin: '',
      filter: '',
      fillRect: jest.fn(() => ctxCalls.push('fillRect')),
      save: jest.fn(),
      restore: jest.fn(),
      translate: jest.fn(),
      rotate: jest.fn(),
      drawImage: jest.fn(),
      beginPath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      stroke: jest.fn(() => ctxCalls.push('stroke')),
    };

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: jest.fn(() => mockCtx),
      toDataURL: jest.fn(() => 'data:image/jpeg;base64,Q0FOVkFT'),
    };

    class MockWebImage {
      crossOrigin = '';
      naturalWidth = 800;
      naturalHeight = 1200;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(val: string) {
        setTimeout(() => {
          if (val.includes('broken')) this.onerror?.();
          else this.onload?.();
        }, 0);
      }
    }

    (globalThis as Record<string, unknown>).document = { createElement: () => mockCanvas };
    (globalThis as Record<string, unknown>).window = { Image: MockWebImage };

    try {
      // Untouched high-quality matching data URL returns fast-path
      const raw = await renderPageForExport(
        { ...basePage, uri: 'data:image/jpeg;base64,UkFX' },
        { format: 'jpeg', quality: 'high' },
      );
      expect(raw).toEqual({ uri: 'data:image/jpeg;base64,UkFX', base64: 'UkFX', burnedIn: false });

      // Rotated + filtered + all 4 annotation types
      const edited: ScannedPage = {
        ...basePage,
        uri: 'data:image/jpeg;base64,UkFX',
        rotation: 90,
        filter: 'bw',
        annotationSpace: 'image',
        annotations: [
          { id: 'r1', type: 'redact', x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
          { id: 'w1', type: 'whiteout', x: 0.3, y: 0.1, width: 0.2, height: 0.1 },
          { id: 'h1', type: 'highlight', x: 0.1, y: 0.3, width: 0.3, height: 0.08 },
          {
            id: 's1',
            type: 'signature',
            x: 0.5,
            y: 0.7,
            width: 0.3,
            height: 0.15,
            svgMarkup: '<svg viewBox="0 0 320 170"><path d="M 10 20 L 100 50 L 200 80" stroke="#111" stroke-width="3" /></svg>',
          },
        ],
      };
      const out = await renderPageForExport(edited, { format: 'png', quality: 'medium' });
      expect(out.burnedIn).toBe(true);
      expect(out.base64).toBe('Q0FOVkFT');
      expect(mockCtx.translate).toHaveBeenCalled();
      expect(mockCtx.rotate).toHaveBeenCalled();
      expect(mockCtx.stroke).toHaveBeenCalled();

      // Broken image with sensitive markup rejects
      await expect(
        renderPageForExport({ ...edited, uri: 'data:image/jpeg;base64,broken' }),
      ).rejects.toThrow(/safely burn redactions/);

      // Broken image without sensitive markup falls back
      const fallback = await renderPageForExport({
        ...basePage,
        uri: 'data:image/jpeg;base64,broken',
        filter: 'document',
      });
      expect(fallback.burnedIn).toBe(false);

      // Missing canvas context with sensitive markup rejects
      mockCanvas.getContext.mockReturnValueOnce(null as never);
      await expect(renderPageForExport(edited)).rejects.toThrow(/initialize canvas/);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
      (globalThis as Record<string, unknown>).document = origDoc;
      (globalThis as Record<string, unknown>).window = origWin;
    }
  });

  it('uses native renderer, zero-loss fast path, and manipulateAsync fallback on Android', async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      // Native edited page with includeBase64
      mockRenderEditedNative.mockResolvedValueOnce('file:///scanned-docs/native_out.jpg');
      const nativeOut = await renderPageForExport(
        { ...basePage, filter: 'document' },
        { format: 'jpeg', quality: 'high', includeBase64: true },
      );
      expect(nativeOut).toEqual({
        uri: 'file:///scanned-docs/native_out.jpg',
        base64: 'QUJDRA==',
        burnedIn: true,
      });

      // Zero-loss fast path for untouched high-quality JPEG with includeBase64
      const fastOut = await renderPageForExport(basePage, {
        format: 'jpeg',
        quality: 'high',
        includeBase64: true,
      });
      expect(fastOut).toEqual({ uri: basePage.uri, base64: 'QUJDRA==', burnedIn: false });

      // Fallback manipulateAsync with resize + rotation + PNG
      const getSizeSpy = jest.spyOn(Image, 'getSize').mockImplementation((_uri, success) => {
        success(2000, 3000);
      });
      mockRenderEditedNative.mockResolvedValueOnce(null);
      mockManipulateAsync.mockResolvedValueOnce({ uri: 'file:///cache/out.png' });
      const fallbackOut = await renderPageForExport(
        { ...basePage, rotation: 180 },
        { format: 'png', quality: 'small', maxWidthOverride: 900, includeBase64: true },
      );
      getSizeSpy.mockRestore();
      expect(mockManipulateAsync).toHaveBeenCalledWith(
        basePage.uri,
        expect.arrayContaining([{ rotate: 180 }, { resize: { width: 900 } }]),
        expect.objectContaining({ format: 'png', base64: true }),
      );
      expect(fallbackOut).toEqual({
        uri: 'file:///cache/out.png',
        base64: 'QUJDRA==',
        burnedIn: true,
        rotationBaked: true,
      });
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });
});
