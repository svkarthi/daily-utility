import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import fs from 'fs';
import path from 'path';
import { NativeModules, Platform } from 'react-native';

import settingsReducer, { setSavedInkStampUri } from '../src/core/store/settingsSlice';
import AdjustPageModal from '../src/features/scanner/components/AdjustPageModal';
import BeforeAfterCompare from '../src/features/scanner/components/BeforeAfterCompare';
import ExportPdfSheet from '../src/features/scanner/components/ExportPdfSheet';
import InkStampExtractorModal from '../src/features/scanner/components/InkStampExtractorModal';
import PageMarkupModal from '../src/features/scanner/components/PageMarkupModal';
import SplitSpreadModal from '../src/features/scanner/components/SplitSpreadModal';
import {
  deshadowImage,
  extractInkStamp,
  splitSpreadImage,
} from '../src/features/scanner/services/imageTransformService';
import type { ScannedDocument, ScannedPage } from '../src/features/scanner/types';
import { buildPdfHtml } from '../src/features/scanner/utils/docUtils';
import { hasSensitiveMarkup } from '../src/features/scanner/utils/imageGeometry';

const mockToast = jest.fn();
const mockLaunchLibrary = jest.fn();
const mockLaunchCamera = jest.fn();
const mockRequestCameraPerm = jest.fn();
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
  return { __esModule: true, default: Mock, Path: Mock, Polygon: Mock, Line: Mock, SvgXml: Mock };
});
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: (...args: unknown[]) => mockLaunchLibrary(...args),
  launchCameraAsync: (...args: unknown[]) => mockLaunchCamera(...args),
  requestCameraPermissionsAsync: (...args: unknown[]) => mockRequestCameraPerm(...args),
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
jest.mock('../src/features/scanner/services/docxExportService', () => ({
  exportDocumentAsDocx: jest.fn(),
}));
jest.mock('../src/features/scanner/services/folderExportService', () => ({
  saveDocumentDocxToFolder: jest.fn(),
  saveDocumentImagesToFolder: jest.fn(),
  saveDocumentPdfToFolder: jest.fn(),
}));
jest.mock('../src/features/scanner/services/imageExportService', () => ({
  exportPageAsImage: jest.fn(),
  saveDocumentImagesToGallery: jest.fn(),
}));

const samplePage: ScannedPage = {
  id: 'p1',
  uri: 'file:///scanned-docs/p1.jpg',
  rotation: 0,
  filter: 'original',
  addedAt: '2027-01-02T00:00:00.000Z',
};

const sampleDoc: ScannedDocument = {
  id: 'd1',
  title: 'Passport & ID',
  category: 'personal',
  layout: 'standard',
  pages: [
    samplePage,
    {
      ...samplePage,
      id: 'p2',
      uri: 'file:///scanned-docs/p2.jpg',
    },
  ],
  isFavorite: false,
  createdAt: '2027-01-02T00:00:00.000Z',
  updatedAt: '2027-01-02T00:00:00.000Z',
};

const originalOS = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  NativeModules.ImageTransform = {
    adjustImage: jest.fn(async (uri: string) => `${uri}_adjusted.jpg`),
    deshadowImage: jest.fn(async (uri: string) => `${uri}_deshadowed.jpg`),
    extractInkStamp: jest.fn(async (uri: string) => `${uri}_stamp.png`),
    splitSpreadImage: jest.fn(async () => ({
      firstUri: 'file:///scanned-docs/split_a.jpg',
      secondUri: 'file:///scanned-docs/split_b.jpg',
    })),
    renderEditedPage: jest.fn(async () => 'file:///cache/rendered.jpg'),
  };
  mockRenderPageForExport.mockResolvedValue({
    uri: 'file:///cache/sanitized_redacted.jpg',
    burnedIn: true,
  });
});

afterAll(() => {
  Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
});

describe('Scanner Pro Studio — Native Bridges & Safety Invariants', () => {
  it('deshadowImage short-circuits when strength is 0 and invokes native module with clamped strength', async () => {
    const unchanged = await deshadowImage('file:///a.jpg', 0);
    expect(unchanged).toEqual({ status: 'unchanged', uri: 'file:///a.jpg' });
    expect(NativeModules.ImageTransform.deshadowImage).not.toHaveBeenCalled();

    const applied = await deshadowImage('file:///a.jpg', 1.5);
    expect(NativeModules.ImageTransform.deshadowImage).toHaveBeenCalledWith('file:///a.jpg', 1);
    expect(applied).toEqual({ status: 'applied', uri: 'file:///a.jpg_deshadowed.jpg' });
  });

  it('extractInkStamp invokes native module with clamped threshold', async () => {
    const out = await extractInkStamp('file:///sig.jpg', 0.78);
    expect(NativeModules.ImageTransform.extractInkStamp).toHaveBeenCalledWith('file:///sig.jpg', 0.78);
    expect(out).toBe('file:///sig.jpg_stamp.png');
  });

  it('splitSpreadImage invokes native module with clamped ratio and deshadowGutter flag', async () => {
    const out = await splitSpreadImage('file:///book.jpg', {
      orientation: 'vertical',
      splitRatio: 0.95,
      deshadowGutter: true,
    });
    expect(NativeModules.ImageTransform.splitSpreadImage).toHaveBeenCalledWith(
      'file:///book.jpg',
      'vertical',
      0.8,
      true,
    );
    expect(out).toEqual({
      firstUri: 'file:///scanned-docs/split_a.jpg',
      secondUri: 'file:///scanned-docs/split_b.jpg',
    });
  });

  it('treats heal (Magic Eraser) as sensitive markup for burn-in safety gates', () => {
    expect(
      hasSensitiveMarkup([{ id: 'h1', type: 'heal', x: 0.1, y: 0.1, width: 0.2, height: 0.1 }]),
    ).toBe(true);
    expect(
      hasSensitiveMarkup([{ id: 's1', type: 'stamp', x: 0.1, y: 0.1, width: 0.2, height: 0.1, imageUri: 'file:///s.png' }]),
    ).toBe(false);
  });

  it('persists savedInkStampUri in settingsSlice', () => {
    const next = settingsReducer(undefined, setSavedInkStampUri('file:///signatures/ink_1.png'));
    expect(next.savedInkStampUri).toBe('file:///signatures/ink_1.png');
  });

  it('includes all Pro Studio Kotlin methods in plugins/withAndroidImageTransform.js', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '../plugins/withAndroidImageTransform.js'),
      'utf8',
    );
    expect(src).toContain('fun deshadowImage(');
    expect(src).toContain('fun extractInkStamp(');
    expect(src).toContain('fun splitSpreadImage(');
    expect(src).toContain('"heal" ->');
    expect(src).toContain('"stamp" ->');
  });
});

describe('Scanner Pro Studio — UI Modals & Compare Slider', () => {
  it('BeforeAfterCompare renders Before & After labels', async () => {
    const React = require('react');
    const { View } = require('react-native');
    await render(
      <BeforeAfterCompare
        height={200}
        before={React.createElement(View, { testID: 'before-node' })}
        after={React.createElement(View, { testID: 'after-node' })}
      />,
    );
    expect(screen.getByTestId('before-after-compare')).toBeTruthy();
    expect(screen.getByText('Before')).toBeTruthy();
    expect(screen.getByText('After')).toBeTruthy();
  });

  it('AdjustPageModal supports De-Shadow toggle, Compare slider, and burns redactions before De-Shadow', async () => {
    const onApplyUri = jest.fn();
    const onClose = jest.fn();
    const redactedPage: ScannedPage = {
      ...samplePage,
      annotationSpace: 'image',
      annotations: [{ id: 'r1', type: 'redact', x: 0.1, y: 0.1, width: 0.3, height: 0.1 }],
    };

    await render(
      <AdjustPageModal visible page={redactedPage} onApplyUri={onApplyUri} onClose={onClose} />,
    );

    // Toggle Compare mode
    await fireEvent.press(screen.getByLabelText('Compare before and after'));
    expect(screen.getByTestId('before-after-compare')).toBeTruthy();

    // Toggle De-Shadow (defaults to 75%)
    await fireEvent.press(screen.getByLabelText('Toggle De-Shadow'));
    expect(screen.getByText('75%')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText('Apply'));
    });

    await waitFor(() => {
      expect(mockRenderPageForExport).toHaveBeenCalledTimes(1);
      expect(NativeModules.ImageTransform.deshadowImage).toHaveBeenCalledWith(
        'file:///cache/sanitized_redacted.jpg',
        0.75,
      );
      expect(onApplyUri).toHaveBeenCalledWith(
        'file:///cache/sanitized_redacted.jpg_deshadowed.jpg',
        { burnedMarkup: true },
      );
    });
  });

  it('InkStampExtractorModal picks photo, extracts transparent PNG, and saves', async () => {
    mockLaunchLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///photos/my_sig.jpg' }],
    });
    const onSaveStamp = jest.fn();
    const onClose = jest.fn();

    await render(
      <InkStampExtractorModal visible onSaveStamp={onSaveStamp} onClose={onClose} />,
    );

    await act(async () => {
      fireEvent.press(screen.getByText('Pick Photo'));
    });

    await waitFor(() => {
      expect(NativeModules.ImageTransform.extractInkStamp).toHaveBeenCalledWith(
        'file:///photos/my_sig.jpg',
        0.78,
      );
    });

    await fireEvent.press(screen.getByText('Save & Use'));
    expect(onSaveStamp).toHaveBeenCalledWith('file:///photos/my_sig.jpg_stamp.png');
    expect(onClose).toHaveBeenCalled();
  });

  it('SplitSpreadModal switches orientation, toggles gutter de-shadow, and burns redactions before splitting', async () => {
    const onApplySplit = jest.fn();
    const onClose = jest.fn();
    const redactedPage: ScannedPage = {
      ...samplePage,
      annotationSpace: 'image',
      annotations: [{ id: 'h1', type: 'heal', x: 0.2, y: 0.2, width: 0.2, height: 0.1 }],
    };

    await render(
      <SplitSpreadModal visible page={redactedPage} onApplySplit={onApplySplit} onClose={onClose} />,
    );

    await fireEvent.press(screen.getByText('Top / Bottom'));
    await fireEvent.press(screen.getByLabelText('Move split line later'));
    expect(screen.getByText('55%')).toBeTruthy();
    await fireEvent.press(screen.getByText('De-Shadow Spine'));

    await act(async () => {
      fireEvent.press(screen.getByText('Split Into 2 Pages'));
    });

    await waitFor(() => {
      expect(mockRenderPageForExport).toHaveBeenCalledTimes(1);
      expect(NativeModules.ImageTransform.splitSpreadImage).toHaveBeenCalledWith(
        'file:///cache/sanitized_redacted.jpg',
        'horizontal',
        0.55,
        false,
      );
      expect(onApplySplit).toHaveBeenCalledWith(
        'file:///scanned-docs/split_a.jpg',
        'file:///scanned-docs/split_b.jpg',
      );
    });
  });

  it('PageMarkupModal exposes Magic Eraser and Ink Stamp tools', async () => {
    await render(
      <PageMarkupModal
        visible
        page={samplePage}
        savedSignatureSvg={null}
        savedInkStampUri="file:///signatures/ink.png"
        onSaveSignatureTemplate={jest.fn()}
        onSaveInkStampUri={jest.fn()}
        onApplyAnnotations={jest.fn()}
        onClose={jest.fn()}
      />,
    );

    expect(screen.getByText('Magic Eraser')).toBeTruthy();
    expect(screen.getByText('Ink Stamp')).toBeTruthy();
    await fireEvent.press(screen.getByText('Ink Stamp'));
    expect(screen.getByText('Change Ink Stamp')).toBeTruthy();
  });
});

describe('Scanner Pro Studio — Exact Size ID Card & Passport Print Sheets', () => {
  const resolved = sampleDoc.pages.map((p) => ({
    page: p,
    dataUri: 'data:image/jpeg;base64,QUJDRA==',
    burnedIn: true,
  }));

  it('generates CR80 exact physical 85.6 × 54.0 mm HTML with corner cut-marks', () => {
    const html = buildPdfHtml(sampleDoc, resolved, 'standard', { exactPrint: 'idCardCr80' });
    expect(html).toContain('width: 85.6mm;');
    expect(html).toContain('height: 54.0mm;');
    expect(html).toContain('FRONT · 85.6 × 54.0 mm');
    expect(html).toContain('BACK · 85.6 × 54.0 mm');
    expect(html).toContain('class="cm tl"');
  });

  it('generates EU 35 × 45 mm 8-up passport sheet and US 2 × 2 in 4-up sheet', () => {
    const euHtml = buildPdfHtml(sampleDoc, [resolved[0]], 'standard', {
      exactPrint: 'passport8Eu',
    });
    expect(euHtml).toContain('width: 35mm;');
    expect(euHtml).toContain('height: 45mm;');
    expect((euHtml.match(/class="cut-cell passport-eu-cell"/g) ?? []).length).toBe(8);

    const usHtml = buildPdfHtml(sampleDoc, [resolved[0]], 'standard', {
      exactPrint: 'passport4Us',
    });
    expect(usHtml).toContain('width: 50.8mm;');
    expect(usHtml).toContain('height: 50.8mm;');
    expect((usHtml.match(/class="cut-cell passport-us-cell"/g) ?? []).length).toBe(4);
  });

  it('ExportPdfSheet passes exactPrint preset to onExport', async () => {
    const onExport = jest.fn();
    await render(
      <ExportPdfSheet visible doc={sampleDoc} onClose={jest.fn()} onExport={onExport} />,
    );

    await fireEvent.press(screen.getByText('ID Card (CR80)'));
    await fireEvent.press(screen.getByText('Export'));

    expect(onExport).toHaveBeenCalledWith(
      'medium',
      'standard',
      expect.objectContaining({ exactPrint: 'idCardCr80' }),
    );
  });
  it('ExportPdfSheet resets exactPrint preset when a different document opens', async () => {
    const onExport = jest.fn();
    const view = await render(
      <ExportPdfSheet visible doc={sampleDoc} onClose={jest.fn()} onExport={onExport} />,
    );
    await fireEvent.press(screen.getByText('ID Card (CR80)'));
    const otherDoc: ScannedDocument = { ...sampleDoc, id: 'd2', title: 'Other' };
    await view.rerender(
      <ExportPdfSheet visible doc={otherDoc} onClose={jest.fn()} onExport={onExport} />,
    );
    await fireEvent.press(screen.getByText('Export'));
    expect(onExport).toHaveBeenCalledWith(
      'medium',
      'standard',
      expect.objectContaining({ exactPrint: undefined }),
    );
  });

});
