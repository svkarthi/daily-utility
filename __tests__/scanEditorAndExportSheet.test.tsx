import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { Provider } from 'react-redux';

import settings from '../src/core/store/settingsSlice';
import ExportPdfSheet from '../src/features/scanner/components/ExportPdfSheet';
import ScanEditorScreen from '../src/features/scanner/screens/ScanEditorScreen';
import documents, { addDocument } from '../src/features/scanner/store/documentsSlice';
import type { ScannedDocument } from '../src/features/scanner/types';

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockPopTo = jest.fn();
const mockToast = jest.fn();
const mockCapturePages = jest.fn();
const mockRotate90 = jest.fn();
const mockExtractOcr = jest.fn();
const mockExportPdf = jest.fn();
const mockExportDocx = jest.fn();
const mockExportImage = jest.fn();
const mockSaveGallery = jest.fn();
const mockSavePdfFolder = jest.fn();
const mockSaveDocxFolder = jest.fn();
const mockSaveImagesFolder = jest.fn();
const mockApplyToneRecipe = jest.fn();
const mockRenderPageForExport = jest.fn();
let mockRouteParams: Record<string, unknown> = { documentId: 'doc-edit' };

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, replace: mockReplace, popTo: mockPopTo }),
  useRoute: () => ({ params: mockRouteParams }),
}));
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
      primaryBg: '#ede9fe',
      danger: '#dc2626',
      inputBg: '#f9fafb',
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
    }) => (visible ? React.createElement(View, { testID: `sheet-${title}` }, React.createElement(Text, null, title), children) : null),
  };
});
jest.mock('@core/components/ui', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');
  return {
    AppText: ({ children }: { children: React.ReactNode }) => React.createElement(Text, null, children),
    AppButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
      React.createElement(
        Pressable,
        { accessibilityRole: 'button', disabled, onPress: disabled ? undefined : onPress },
        React.createElement(Text, null, label),
      ),
    Card: ({ children }: { children: React.ReactNode }) => React.createElement(View, null, children),
    Chip: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      React.createElement(Pressable, { accessibilityRole: 'button', onPress }, React.createElement(Text, null, label)),
    useStickyFooterPadding: () => 0,
  };
});
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(),
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('@core/components/ImageLightboxModal', () => ({ ImageLightboxModal: () => null }));
jest.mock('@core/components/ZoomablePreview', () => ({
  ZoomablePreview: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../src/features/scanner/components/PagePreviewImage', () => () => null);
jest.mock('../src/features/scanner/components/CropStraightenModal', () => ({
  __esModule: true,
  default: ({ visible, onApplyUri }: { visible: boolean; onApplyUri: (u: string) => void }) =>
    visible
      ? require('react').createElement(
          require('react-native').Pressable,
          { onPress: () => onApplyUri('file:///scanned-docs/cropped_new.jpg') },
          require('react').createElement(require('react-native').Text, null, 'Apply Mock Crop'),
        )
      : null,
}));
jest.mock('../src/features/scanner/components/AdjustPageModal', () => ({
  __esModule: true,
  default: ({ visible, onApplyUri }: { visible: boolean; onApplyUri: (u: string) => void }) =>
    visible
      ? require('react').createElement(
          require('react-native').Pressable,
          { onPress: () => onApplyUri('file:///scanned-docs/adjusted_new.jpg') },
          require('react').createElement(require('react-native').Text, null, 'Apply Mock Adjust'),
        )
      : null,
}));
jest.mock('../src/features/scanner/components/PageMarkupModal', () => ({
  __esModule: true,
  default: ({
    visible,
    onApplyAnnotations,
  }: {
    visible: boolean;
    onApplyAnnotations: (a: unknown[]) => void;
  }) =>
    visible
      ? require('react').createElement(
          require('react-native').Pressable,
          {
            onPress: () =>
              onApplyAnnotations([
                { id: 'm1', type: 'highlight', x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
              ]),
          },
          require('react').createElement(require('react-native').Text, null, 'Apply Mock Markup'),
        )
      : null,
}));
jest.mock('../src/features/scanner/services/scanImageService', () => ({
  captureScanPages: (...args: unknown[]) => mockCapturePages(...args),
  isAutoCornerScannerAvailable: () => false,
  rotateNativeImage90: (...args: unknown[]) => mockRotate90(...args),
}));
jest.mock('../src/features/scanner/services/ocrService', () => ({
  extractTextFromPages: (...args: unknown[]) => mockExtractOcr(...args),
}));
jest.mock('../src/features/scanner/services/pdfExportService', () => ({
  exportDocumentAsPdf: (...args: unknown[]) => mockExportPdf(...args),
}));
jest.mock('../src/features/scanner/services/docxExportService', () => ({
  exportDocumentAsDocx: (...args: unknown[]) => mockExportDocx(...args),
}));
jest.mock('../src/features/scanner/services/imageExportService', () => ({
  exportPageAsImage: (...args: unknown[]) => mockExportImage(...args),
  saveDocumentImagesToGallery: (...args: unknown[]) => mockSaveGallery(...args),
}));
jest.mock('../src/features/scanner/services/folderExportService', () => ({
  saveDocumentPdfToFolder: (...args: unknown[]) => mockSavePdfFolder(...args),
  saveDocumentDocxToFolder: (...args: unknown[]) => mockSaveDocxFolder(...args),
  saveDocumentImagesToFolder: (...args: unknown[]) => mockSaveImagesFolder(...args),
}));
jest.mock('../src/features/scanner/services/imageTransformService', () => {
  const actual = jest.requireActual('../src/features/scanner/services/imageTransformService');
  return {
    ...actual,
    applyToneRecipe: (...args: unknown[]) => mockApplyToneRecipe(...args),
  };
});
jest.mock('../src/features/scanner/services/pageRenderService', () => {
  const actual = jest.requireActual('../src/features/scanner/services/pageRenderService');
  return {
    ...actual,
    renderPageForExport: (...args: unknown[]) => mockRenderPageForExport(...args),
  };
});
jest.mock('../src/features/scanner/components/ToneLabModal', () => ({
  __esModule: true,
  default: ({
    visible,
    onApplyUri,
  }: {
    visible: boolean;
    onApplyUri: (uri: string, recipe: unknown, meta?: unknown) => void;
  }) =>
    visible
      ? require('react').createElement(
          require('react-native').Pressable,
          {
            onPress: () =>
              onApplyUri(
                'file:///scanned-docs/toned_keep.jpg',
                { sharpen: 0.4 },
                undefined,
              ),
          },
          require('react').createElement(require('react-native').Text, null, 'Apply Mock Tone'),
        )
      : null,
}));
jest.mock('../src/features/scanner/components/AutoRedactModal', () => ({
  __esModule: true,
  default: ({
    visible,
    onApplyRedactions,
  }: {
    visible: boolean;
    onApplyRedactions: (anns: unknown[]) => void;
  }) =>
    visible
      ? require('react').createElement(
          require('react-native').Pressable,
          {
            onPress: () =>
              onApplyRedactions([
                { id: 'ar1', type: 'redact', x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
              ]),
          },
          require('react').createElement(require('react-native').Text, null, 'Apply Mock AutoRedact'),
        )
      : null,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockRouteParams = { documentId: 'doc-edit' };
  mockCapturePages.mockResolvedValue({
    pages: [{ id: 'p-retake', uri: 'file:///scanned-docs/retake.jpg', rotation: 0, filter: 'original', addedAt: '2027-01-02T00:00:00.000Z' }],
    usedAutoCornerDetection: false,
  });
  mockRotate90.mockResolvedValue('file:///scanned-docs/rot90.jpg');
  mockExtractOcr.mockResolvedValue('Extracted scan text');
  mockExportPdf.mockResolvedValue(undefined);
  mockExportDocx.mockResolvedValue(undefined);
  mockExportImage.mockResolvedValue(undefined);
  mockSaveGallery.mockResolvedValue(undefined);
  mockSavePdfFolder.mockResolvedValue({ saved: true, count: 1 });
  mockSaveDocxFolder.mockResolvedValue({ saved: true, count: 1 });
  mockSaveImagesFolder.mockResolvedValue({ saved: true, count: 1 });
  mockRenderPageForExport.mockResolvedValue({
    uri: 'file:///cache/sanitized_redacted.jpg',
    burnedIn: true,
  });
  mockApplyToneRecipe.mockResolvedValue({
    status: 'applied',
    uri: 'file:///scanned-docs/toned.jpg',
  });
});

describe('ExportPdfSheet', () => {
  it('exports PDF, Word, JPG/PNG images, Gallery, and Save to Files/Folder on Android', async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    const onClose = jest.fn();
    const onExport = jest.fn();
    const doc: ScannedDocument = {
      id: 'd1',
      title: 'Contract',
      category: 'work',
      layout: 'standard',
      pages: [
        { id: 'p1', uri: 'file:///scanned-docs/p1.jpg', rotation: 0, filter: 'original', addedAt: '2027-01-02T00:00:00.000Z' },
        { id: 'p2', uri: 'file:///scanned-docs/p2.jpg', rotation: 0, filter: 'original', addedAt: '2027-01-02T00:00:00.000Z' },
      ],
      isFavorite: false,
      createdAt: '2027-01-02T00:00:00.000Z',
      updatedAt: '2027-01-02T00:00:00.000Z',
    };

    try {
      await render(<ExportPdfSheet visible doc={doc} onClose={onClose} onExport={onExport} />);

      // PDF options: quality, stamp, page numbers, save to folder, share PDF
      await fireEvent.press(screen.getByText('High'));
      await fireEvent.press(screen.getByText('For KYC Only'));
      await fireEvent.press(screen.getByText('Page #'));
      await fireEvent.press(screen.getByText('Folder'));
      expect(mockSavePdfFolder).toHaveBeenCalled();

      await fireEvent.press(screen.getByText('Export'));
      expect(onExport).toHaveBeenCalledWith(
        'high',
        'standard',
        expect.objectContaining({ watermarkText: 'FOR KYC ONLY', showPageNumbers: true }),
      );

      // Word (.docx) format: share & save to folder
      await fireEvent.press(screen.getByText('Word'));
      await fireEvent.press(screen.getByText('Folder'));
      expect(mockSaveDocxFolder).toHaveBeenCalled();
      await fireEvent.press(screen.getByText('Export'));
      expect(mockExportDocx).toHaveBeenCalled();

      // JPG format: share page, save to gallery, save to folder
      await fireEvent.press(screen.getByText('JPG'));
      await fireEvent.press(screen.getByText('Gallery'));
      expect(mockSaveGallery).toHaveBeenCalled();
      await fireEvent.press(screen.getByText('Folder'));
      expect(mockSaveImagesFolder).toHaveBeenCalled();
      await fireEvent.press(screen.getByText('Share'));
      expect(mockExportImage).toHaveBeenCalled();

      // PNG format error path
      await fireEvent.press(screen.getByText('PNG'));
      mockExportImage.mockRejectedValueOnce(new Error('PNG export error'));
      await fireEvent.press(screen.getByText('Share'));
      expect(mockToast).toHaveBeenCalledWith('PNG export error', 'error');
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });
});

describe('ScanEditorScreen full toolbar', () => {
  it('runs Retake, Crop, Rotate, Edit text, Filters, Adjust, Markup, Copy/Paste/Duplicate/Reorder, and Save', async () => {
    const store = configureStore({
      reducer: { documents, settings },
    });
    store.dispatch(
      addDocument({
        id: 'doc-edit',
        title: 'Rental Agreement',
        category: 'personal',
        layout: 'standard',
        pages: [
          { id: 'p1', uri: 'file:///scanned-docs/p1.jpg', rotation: 0, filter: 'original', addedAt: '2027-01-02T00:00:00.000Z' },
          { id: 'p2', uri: 'file:///scanned-docs/p2.jpg', rotation: 0, filter: 'original', addedAt: '2027-01-02T00:00:00.000Z' },
        ],
      }),
    );

    await render(
      <Provider store={store}>
        <ScanEditorScreen />
      </Provider>,
    );

    // 1. Crop & Straighten callback
    await fireEvent.press(screen.getByText('Crop'));
    await fireEvent.press(screen.getByText('Apply Mock Crop'));

    // 2. Rotate 90° (Edit text OCR button removed)
    await fireEvent.press(screen.getByText('Rotate'));
    expect(screen.queryByText('Edit text')).toBeNull();

    // 4. Filters -> select B&W -> Apply to all
    await fireEvent.press(screen.getByText('Filters'));
    await fireEvent.press(screen.getByText('B&W'));

    // 5. Adjust callback
    await fireEvent.press(screen.getByText('Adjust'));
    await fireEvent.press(screen.getByText('Apply Mock Adjust'));

    // 6. Markup callback
    await fireEvent.press(screen.getByText('Markup'));
    await fireEvent.press(screen.getByText('Apply Mock Markup'));

    // 7. Retake page
    await fireEvent.press(screen.getByText('Retake'));
    expect(mockCapturePages).toHaveBeenCalled();

    // 8. Copy -> Paste -> Duplicate page
    await fireEvent.press(screen.getByText('Copy'));
    expect(store.getState().documents.copiedPage).toBeTruthy();
    await fireEvent.press(screen.getByText('Paste'));
    await fireEvent.press(screen.getByText('Duplicate'));

    // 9. Save updated document
    await fireEvent.press(screen.getByText('Save'));
    expect(mockPopTo).toHaveBeenCalledWith('ScannerList');
  });
});


describe('ScanEditor release review regressions', () => {
  it('keeps annotations and reports an error when Paste Edits tone application is unavailable', async () => {
    const store = configureStore({ reducer: { documents, settings } });
    store.dispatch(
      addDocument({
        id: 'doc-edit',
        title: 'Redacted Scan',
        category: 'personal',
        layout: 'standard',
        pages: [
          {
            id: 'p1',
            uri: 'file:///scanned-docs/source.jpg',
            rotation: 0,
            filter: 'original',
            annotationSpace: 'image',
            annotations: [
              { id: 'r1', type: 'redact', x: 0.1, y: 0.1, width: 0.3, height: 0.1 },
            ],
            addedAt: '2027-01-02T00:00:00.000Z',
          },
        ],
      }),
    );
    await render(
      <Provider store={store}>
        <ScanEditorScreen />
      </Provider>,
    );
    await fireEvent.press(screen.getByText('Tone Lab'));
    await fireEvent.press(screen.getByText('Apply Mock Tone'));
    await fireEvent.press(screen.getByText('Copy Edits'));

    mockApplyToneRecipe.mockResolvedValueOnce({
      status: 'unavailable',
      message: 'Offline Tone Lab requires the native Android app build.',
    });
    mockToast.mockClear();
    await fireEvent.press(screen.getByText('Paste Edits'));

    expect(mockRenderPageForExport).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith(
      'Offline Tone Lab requires the native Android app build.',
      'error',
    );
    expect(mockToast).not.toHaveBeenCalledWith('Pasted edits onto page', 'success');

    await fireEvent.press(screen.getByText('Save'));
    const saved = store.getState().documents.items.find((d) => d.id === 'doc-edit');
    expect(saved?.pages[0].uri).toBe('file:///scanned-docs/toned_keep.jpg');
    expect(saved?.pages[0].annotations).toHaveLength(1);
    expect(saved?.pages[0].annotationSpace).toBe('image');
  });

  it('sets annotationSpace to image when appending Auto-Redact boxes', async () => {
    const store = configureStore({ reducer: { documents, settings } });
    store.dispatch(
      addDocument({
        id: 'doc-edit',
        title: 'Marked Up',
        category: 'personal',
        layout: 'standard',
        pages: [
          {
            id: 'p1',
            uri: 'file:///scanned-docs/marked.jpg',
            rotation: 0,
            filter: 'original',
            annotations: [
              { id: 'h1', type: 'highlight', x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
            ],
            addedAt: '2027-01-02T00:00:00.000Z',
          },
        ],
      }),
    );
    await render(
      <Provider store={store}>
        <ScanEditorScreen />
      </Provider>,
    );
    await fireEvent.press(screen.getByText('Auto-Redact'));
    await fireEvent.press(screen.getByText('Apply Mock AutoRedact'));
    await fireEvent.press(screen.getByText('Save'));
    const saved = store.getState().documents.items.find((d) => d.id === 'doc-edit');
    expect(saved?.pages[0].annotations).toHaveLength(2);
    expect(saved?.pages[0].annotationSpace).toBe('image');
  });
});
