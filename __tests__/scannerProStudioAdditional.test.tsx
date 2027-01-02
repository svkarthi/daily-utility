import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import fs from 'fs';
import path from 'path';
import { NativeModules, Platform } from 'react-native';

import settingsReducer, {
  deleteEditPreset,
  saveEditPreset,
} from '../src/core/store/settingsSlice';
import AutoRedactModal from '../src/features/scanner/components/AutoRedactModal';
import PageMarkupModal from '../src/features/scanner/components/PageMarkupModal';
import RestoreAndExpandModal from '../src/features/scanner/components/RestoreAndExpandModal';
import SplitSpreadModal from '../src/features/scanner/components/SplitSpreadModal';
import ToneLabModal from '../src/features/scanner/components/ToneLabModal';
import {
  applyToneRecipe,
  computeHistogram,
  expandCanvasImage,
  recognizeTextBlocks,
  restoreDocumentImage,
} from '../src/features/scanner/services/imageTransformService';
import {
  detectPiiCandidates,
  piiCandidatesToRedactions,
} from '../src/features/scanner/services/piiRedactionService';
import {
  DEFAULT_TONE_RECIPE,
  type ScannedDocument,
  type ScannedPage,
} from '../src/features/scanner/types';
import { buildPdfHtml } from '../src/features/scanner/utils/docUtils';
import { rotateAnnotations90Cw } from '../src/features/scanner/utils/imageGeometry';

const mockToast = jest.fn();
const mockRenderPageForExport = jest.fn();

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
      primaryBg: '#ede9fe',
      primaryDark: '#4c1d95',
      inputBg: '#f9fafb',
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
    Chip: ({
      label,
      onPress,
    }: {
      label: string;
      onPress: () => void;
    }) =>
      React.createElement(
        Pressable,
        { accessibilityRole: 'button', onPress },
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
  return {
    __esModule: true,
    default: Mock,
    Path: Mock,
    Rect: Mock,
    Ellipse: Mock,
    Line: Mock,
    SvgXml: Mock,
  };
});
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
}));
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    exists: true,
    base64: async () => 'QUJDRA==',
  })),
  Paths: { cache: 'file:///cache', document: 'file:///docs' },
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  manipulateAsync: jest.fn(async (uri: string) => ({ uri: `${uri}_manip.jpg` })),
}));
jest.mock('../src/features/scanner/services/pageRenderService', () => ({
  renderPageForExport: (...args: unknown[]) => mockRenderPageForExport(...args),
}));

const samplePage: ScannedPage = {
  id: 'p1',
  uri: 'file:///scanned-docs/p1.jpg',
  rotation: 0,
  filter: 'original',
  addedAt: '2027-01-02T00:00:00.000Z',
};

const originalOS = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  NativeModules.ImageTransform = {
    computeHistogram: jest.fn(async () => ({
      bins: new Array(64).fill(0.5),
      clipLowPct: 1.2,
      clipHighPct: 3.4,
    })),
    applyToneRecipe: jest.fn(async (uri: string) => `${uri}_toned.jpg`),
    restoreDocumentImage: jest.fn(async (uri: string) => `${uri}_restored.jpg`),
    expandCanvasImage: jest.fn(async (uri: string) => `${uri}_expanded.jpg`),
    recognizeTextBlocks: jest.fn(async () => [
      { text: 'Email: alice@example.com', x: 0.1, y: 0.15, width: 0.4, height: 0.04 },
      { text: 'PAN: ABCDE1234F', x: 0.1, y: 0.25, width: 0.3, height: 0.04 },
      { text: 'Invoice Total: $42.00', x: 0.1, y: 0.4, width: 0.35, height: 0.04 },
    ]),
  };
  mockRenderPageForExport.mockResolvedValue({
    uri: 'file:///cache/sanitized_redacted.jpg',
    burnedIn: true,
  });
});

afterAll(() => {
  Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
});

describe('Additional Pro Studio — Native Bridges, Plugins & Presets', () => {
  it('calls computeHistogram, applyToneRecipe, restoreDocumentImage, expandCanvasImage, and recognizeTextBlocks', async () => {
    const hist = await computeHistogram('file:///a.jpg');
    expect(hist?.bins.length).toBe(64);

    const toned = await applyToneRecipe('file:///a.jpg', { ...DEFAULT_TONE_RECIPE, sharpen: 0.4 });
    expect(toned).toEqual({ status: 'applied', uri: 'file:///a.jpg_toned.jpg' });

    const restored = await restoreDocumentImage('file:///a.jpg', {
      removeBleedThrough: true,
      despeckle: true,
      preserveWarmPaper: false,
      strength: 0.8,
    });
    expect(restored).toEqual({ status: 'applied', uri: 'file:///a.jpg_restored.jpg' });

    const expanded = await expandCanvasImage('file:///a.jpg', 'a4', 0, 0, 0.85);
    expect(expanded).toEqual({ status: 'applied', uri: 'file:///a.jpg_expanded.jpg' });

    const blocks = await recognizeTextBlocks('file:///a.jpg');
    expect(blocks.length).toBe(3);
  });

  it('saves and deletes user edit presets in settingsSlice', () => {
    const preset = {
      id: 'preset_receipt',
      name: 'Receipt',
      filter: 'document' as const,
      toneRecipe: { ...DEFAULT_TONE_RECIPE, sharpen: 0.3 },
    };
    const s1 = settingsReducer(undefined, saveEditPreset(preset));
    expect(s1.savedEditPresets).toHaveLength(1);
    expect(s1.savedEditPresets?.[0].name).toBe('Receipt');

    const s2 = settingsReducer(s1, deleteEditPreset('preset_receipt'));
    expect(s2.savedEditPresets).toHaveLength(0);
  });

  it('registers all Additional Pro Studio Kotlin methods and ML Kit Gradle dep', () => {
    const imgPlugin = fs.readFileSync(
      path.join(__dirname, '../plugins/withAndroidImageTransform.js'),
      'utf8',
    );
    expect(imgPlugin).toContain('fun computeHistogram(');
    expect(imgPlugin).toContain('fun applyToneRecipe(');
    expect(imgPlugin).toContain('fun restoreDocumentImage(');
    expect(imgPlugin).toContain('fun expandCanvasImage(');
    expect(imgPlugin).toContain('fun recognizeTextBlocks(');
    expect(imgPlugin).toContain('"path" ->');
    expect(imgPlugin).toContain('"shape" ->');
    expect(imgPlugin).toContain('"text" ->');

    const mlKitPlugin = require('../plugins/withMlKitOcr.js');
    const updatedGradle = mlKitPlugin.addMlKitGradleDependency('dependencies {\n}');
    expect(updatedGradle).toContain('com.google.android.gms:play-services-mlkit-text-recognition:19.0.1');
  });
});

describe('Additional Pro Studio — PII Detection & New Annotation Geometry/HTML', () => {
  it('detects emails, phones, PAN, 12-digit IDs, DOB, and custom keywords', () => {
    const boxes = [
      { text: 'Contact: john.doe@acme.org', x: 0.1, y: 0.1, width: 0.4, height: 0.03 },
      { text: 'Phone: +91 98765 43210', x: 0.1, y: 0.2, width: 0.3, height: 0.03 },
      { text: 'PAN ABCDE1234F', x: 0.1, y: 0.3, width: 0.25, height: 0.03 },
      { text: 'ID 1234 5678 9012', x: 0.1, y: 0.4, width: 0.3, height: 0.03 },
      { text: 'DOB: 14/08/1992', x: 0.1, y: 0.5, width: 0.25, height: 0.03 },
      { text: 'Secret Project Phoenix', x: 0.1, y: 0.6, width: 0.35, height: 0.03 },
      { text: 'Ordinary line of text', x: 0.1, y: 0.7, width: 0.3, height: 0.03 },
    ];
    const found = detectPiiCandidates(boxes, ['phoenix']);
    expect(found.map((c) => c.category)).toEqual([
      'email',
      'phone',
      'pan',
      'aadhaar',
      'dob',
      'keyword',
    ]);

    const redactions = piiCandidatesToRedactions(found);
    expect(redactions).toHaveLength(6);
    expect(redactions.every((r) => r.type === 'redact')).toBe(true);
  });

  it('rotates freehand path annotation points 90° clockwise and renders path/shape/text in PDF HTML', () => {
    const anns = [
      {
        id: 'p1',
        type: 'path' as const,
        x: 0.1,
        y: 0.2,
        width: 0.3,
        height: 0.1,
        points: [
          [0.1, 0.2],
          [0.4, 0.3],
        ] as [number, number][],
        color: '#1D4ED8',
        strokeWidth: 0.007,
      },
      {
        id: 's1',
        type: 'shape' as const,
        shape: 'arrow' as const,
        x: 0.2,
        y: 0.4,
        width: 0.2,
        height: 0.1,
        color: '#DC2626',
        strokeWidth: 0.007,
      },
      {
        id: 't1',
        type: 'text' as const,
        text: 'APPROVED',
        x: 0.5,
        y: 0.5,
        width: 0.25,
        height: 0.06,
        color: '#15803D',
      },
    ];
    const rotated = rotateAnnotations90Cw(anns);
    expect(rotated?.[0].type === 'path' && rotated[0].points[0]).toEqual([0.8, 0.1]);

    const doc: ScannedDocument = {
      id: 'd1',
      title: 'Annotated',
      category: 'work',
      layout: 'standard',
      pages: [{ ...samplePage, annotations: anns }],
      isFavorite: false,
      createdAt: '2027-01-02T00:00:00.000Z',
      updatedAt: '2027-01-02T00:00:00.000Z',
    };
    const html = buildPdfHtml(doc, [
      { page: doc.pages[0], dataUri: 'data:image/jpeg;base64,QUJD', burnedIn: false },
    ]);
    expect(html).toContain('APPROVED');
    expect(html).toContain('#DC2626');
    expect(html).toContain('#1D4ED8');
  });
});

describe('Additional Pro Studio — Modals & Safety Gates', () => {
  it('ToneLabModal renders histogram, supports Auto Enhance, and burns redactions before applying', async () => {
    const onApplyUri = jest.fn();
    const onClose = jest.fn();
    const redactedPage: ScannedPage = {
      ...samplePage,
      annotationSpace: 'image',
      annotations: [{ id: 'r1', type: 'redact', x: 0.1, y: 0.1, width: 0.2, height: 0.1 }],
    };

    await render(
      <ToneLabModal visible page={redactedPage} onApplyUri={onApplyUri} onClose={onClose} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('tone-lab-histogram')).toBeTruthy();
    });

    await fireEvent.press(screen.getByText('Auto Enhance'));
    await act(async () => {
      fireEvent.press(screen.getByText('Apply Tone Lab'));
    });

    await waitFor(() => {
      expect(mockRenderPageForExport).toHaveBeenCalledTimes(1);
      expect(NativeModules.ImageTransform.applyToneRecipe).toHaveBeenCalled();
      expect(onApplyUri).toHaveBeenCalledWith(
        'file:///cache/sanitized_redacted.jpg_toned.jpg',
        expect.objectContaining({ autoWhiteBalance: true, sharpen: 0.35 }),
        { burnedMarkup: true },
      );
    });
  });

  it('RestoreAndExpandModal switches between Restore & Expand Canvas and burns redactions first', async () => {
    const onApplyUri = jest.fn();
    const onClose = jest.fn();
    const redactedPage: ScannedPage = {
      ...samplePage,
      annotationSpace: 'image',
      annotations: [{ id: 'r1', type: 'whiteout', x: 0.1, y: 0.1, width: 0.2, height: 0.1 }],
    };

    await render(
      <RestoreAndExpandModal visible page={redactedPage} onApplyUri={onApplyUri} onClose={onClose} />,
    );

    await fireEvent.press(screen.getByText('Expand Canvas'));
    await fireEvent.press(screen.getByText('Letter'));
    const buttons = screen.getAllByText('Expand Canvas');
    await act(async () => {
      fireEvent.press(buttons[buttons.length - 1]);
    });

    await waitFor(() => {
      expect(mockRenderPageForExport).toHaveBeenCalled();
      expect(NativeModules.ImageTransform.expandCanvasImage).toHaveBeenCalledWith(
        'file:///cache/sanitized_redacted.jpg',
        'letter',
        0,
        0,
        0.86,
      );
      expect(onApplyUri).toHaveBeenCalledWith(
        'file:///cache/sanitized_redacted.jpg_expanded.jpg',
        { burnedMarkup: true },
      );
    });
  });

  it('AutoRedactModal scans PII offline, burns existing redactions first, and returns redact annotations', async () => {
    const onApplyRedactions = jest.fn();
    const onClose = jest.fn();
    const redactedPage: ScannedPage = {
      ...samplePage,
      annotationSpace: 'image',
      annotations: [{ id: 'r0', type: 'redact', x: 0, y: 0, width: 0.1, height: 0.05 }],
    };

    await render(
      <AutoRedactModal
        visible
        page={redactedPage}
        onApplyRedactions={onApplyRedactions}
        onClose={onClose}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Email: alice@example.com')).toBeTruthy();
      expect(screen.getByText('PAN: ABCDE1234F')).toBeTruthy();
    });

    expect(mockRenderPageForExport).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByText('Redact Selected (2)'));

    expect(onApplyRedactions).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ type: 'redact' }),
        expect.objectContaining({ type: 'redact' }),
      ]),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('PageMarkupModal exposes Select, Pen, Shapes, and Text tools', async () => {
    await render(
      <PageMarkupModal
        visible
        page={samplePage}
        savedSignatureSvg={null}
        onSaveSignatureTemplate={jest.fn()}
        onApplyAnnotations={jest.fn()}
        onClose={jest.fn()}
      />,
    );

    expect(screen.getByText('Select')).toBeTruthy();
    expect(screen.getByText('Pen')).toBeTruthy();
    expect(screen.getByText('Shapes')).toBeTruthy();
    expect(screen.getByText('Text')).toBeTruthy();

    await fireEvent.press(screen.getByText('Text'));
    expect(screen.getByText('APPROVED')).toBeTruthy();
  });
});


describe('Release review v2.4.0 regressions — Pro Studio', () => {
  it('AutoRedactModal renders rotated pages before OCR and resets scanning state after close', async () => {
    const onApplyRedactions = jest.fn();
    const onClose = jest.fn();
    const rotatedPage: ScannedPage = { ...samplePage, rotation: 90 };
    const recognize = NativeModules.ImageTransform.recognizeTextBlocks as jest.Mock;
    recognize.mockReset();
    let resolveFirst: ((boxes: unknown[]) => void) | null = null;
    recognize
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce([
        { text: 'Email: alice@example.com', x: 0.1, y: 0.1, width: 0.4, height: 0.04 },
      ]);

    const view = await render(
      <AutoRedactModal
        visible
        page={rotatedPage}
        onApplyRedactions={onApplyRedactions}
        onClose={onClose}
      />,
    );

    await waitFor(() => {
      expect(recognize).toHaveBeenCalledWith('file:///cache/sanitized_redacted.jpg');
      expect(mockRenderPageForExport).toHaveBeenCalledWith(
        expect.objectContaining({ rotation: 90 }),
        expect.any(Object),
      );
    });
    expect(screen.getByText('Scanning page offline for sensitive details…')).toBeTruthy();

    // Close while OCR is in flight, then reopen.
    await view.rerender(
      <AutoRedactModal
        visible={false}
        page={rotatedPage}
        onApplyRedactions={onApplyRedactions}
        onClose={onClose}
      />,
    );
    await view.rerender(
      <AutoRedactModal
        visible
        page={rotatedPage}
        onApplyRedactions={onApplyRedactions}
        onClose={onClose}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Email: alice@example.com')).toBeTruthy();
      expect(screen.getByText('Redact Selected (1)')).toBeTruthy();
    });
    await act(async () => {
      resolveFirst?.([]);
    });
  });

  it('SplitSpreadModal burns non-sensitive annotations and filters into split source pixels', async () => {
    const onApplySplit = jest.fn();
    const onClose = jest.fn();
    (NativeModules.ImageTransform as Record<string, unknown>).splitSpreadImage = jest.fn(
      async () => ({
        firstUri: 'file:///scanned-docs/split_a.jpg',
        secondUri: 'file:///scanned-docs/split_b.jpg',
      }),
    );
    const annotatedPage: ScannedPage = {
      ...samplePage,
      filter: 'document',
      annotationSpace: 'image',
      annotations: [
        { id: 'h1', type: 'highlight', x: 0.1, y: 0.1, width: 0.3, height: 0.1 },
        { id: 's1', type: 'signature', x: 0.4, y: 0.6, width: 0.3, height: 0.1, svgMarkup: '<svg />' },
      ],
    };

    await render(
      <SplitSpreadModal visible page={annotatedPage} onApplySplit={onApplySplit} onClose={onClose} />,
    );
    await act(async () => {
      fireEvent.press(screen.getByText('Split Into 2 Pages'));
    });
    await waitFor(() => {
      expect(mockRenderPageForExport).toHaveBeenCalledWith(
        expect.objectContaining({ filter: 'original', annotations: annotatedPage.annotations }),
        expect.any(Object),
      );
      expect(NativeModules.ImageTransform.splitSpreadImage).toHaveBeenCalledWith(
        'file:///cache/sanitized_redacted.jpg',
        'vertical',
        0.5,
        true,
      );
      expect(onApplySplit).toHaveBeenCalledWith(
        'file:///scanned-docs/split_a.jpg',
        'file:///scanned-docs/split_b.jpg',
      );
    });
  });

  it('ToneLabModal applies preset filter, supports deleting presets, and shows approximate label', async () => {
    const onApplyUri = jest.fn();
    const onClose = jest.fn();
    const onDeletePreset = jest.fn();
    const preset = {
      id: 'preset_receipt',
      name: 'Receipt',
      filter: 'document' as const,
      toneRecipe: { ...DEFAULT_TONE_RECIPE, sharpen: 0.4 },
    };
    await render(
      <ToneLabModal
        visible
        page={samplePage}
        savedPresets={[preset]}
        onSavePreset={jest.fn()}
        onDeletePreset={onDeletePreset}
        onApplyUri={onApplyUri}
        onClose={onClose}
      />,
    );
    expect(screen.getByText(/Approximate live preview/i)).toBeTruthy();
    await fireEvent.press(screen.getByText('Receipt'));
    await act(async () => {
      fireEvent.press(screen.getByText('Apply Tone Lab'));
    });
    await waitFor(() => {
      expect(onApplyUri).toHaveBeenCalledWith(
        expect.stringContaining('_toned.jpg'),
        expect.objectContaining({ sharpen: 0.4 }),
        expect.objectContaining({ filter: 'document' }),
      );
    });
    await fireEvent.press(screen.getByLabelText('Delete preset Receipt'));
    expect(onDeletePreset).toHaveBeenCalledWith('preset_receipt');
  });

  it('rotateAnnotations90Cw rotates line/arrow orientation through all four directions', () => {
    const arrow = {
      id: 'a1',
      type: 'shape' as const,
      shape: 'arrow' as const,
      x: 0.2,
      y: 0.2,
      width: 0.3,
      height: 0.1,
      color: '#DC2626',
      strokeWidth: 0.007,
    };
    const r1 = rotateAnnotations90Cw([arrow])?.[0];
    expect(r1?.type === 'shape' && r1.lineRotation).toBe(90);
    const r2 = rotateAnnotations90Cw([r1!])?.[0];
    expect(r2?.type === 'shape' && r2.lineRotation).toBe(180);
    const r3 = rotateAnnotations90Cw([r2!])?.[0];
    expect(r3?.type === 'shape' && r3.lineRotation).toBe(270);
    const r4 = rotateAnnotations90Cw([r3!])?.[0];
    expect(r4?.type === 'shape' && r4.lineRotation).toBe(0);
  });
});
