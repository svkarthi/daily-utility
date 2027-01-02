import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { PDFArray, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { configureStore } from '@reduxjs/toolkit';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';
import { Provider } from 'react-redux';

import {
  filterBackupForAvailableFiles,
  parseSuiteBackup,
  serializeSuiteBackup,
} from '../src/core/backup/suiteBackup';
import SettingsScreen from '../src/core/screens/SettingsScreen';
import { AppLockGate } from '../src/core/security/AppLockGate';
import {
  cleanupUnreferencedScanUris,
  isActiveScanUriRetained,
  releaseActiveScanUris,
  retainActiveScanUris,
} from '../src/core/storage/activeScanUris';
import settings, { setAppLock } from '../src/core/store/settingsSlice';
import { parsePageRange } from '../src/features/pdfreader/utils/pdfUtils';
import SavePlaceScreen from '../src/features/places/screens/SavePlaceScreen';
import places from '../src/features/places/store/placesSlice';
import AutoRedactModal from '../src/features/scanner/components/AutoRedactModal';
import ExportPdfSheet from '../src/features/scanner/components/ExportPdfSheet';
import InkStampExtractorModal from '../src/features/scanner/components/InkStampExtractorModal';
import RestoreAndExpandModal from '../src/features/scanner/components/RestoreAndExpandModal';
import ScanEditorScreen from '../src/features/scanner/screens/ScanEditorScreen';
import {
  buildDirectPdfDocument,
  exportDocumentAsPdf,
  generatePdfBytes,
} from '../src/features/scanner/services/pdfExportService';
import { detectPiiCandidates } from '../src/features/scanner/services/piiRedactionService';
import documents, { addDocument, importDocuments } from '../src/features/scanner/store/documentsSlice';
import type { ScannedDocument, ScannedPage } from '../src/features/scanner/types';

const mockNavigate = jest.fn();
const mockPopTo = jest.fn();
const mockToast = jest.fn();
const mockShareAsync = jest.fn();
const mockIsSharingAvailable = jest.fn();
const mockPrintAsync = jest.fn();
const mockPrintToFileAsync = jest.fn();
const mockRenderPageForExport = jest.fn();
const mockApplyToneRecipe = jest.fn();
const mockExpandCanvasImage = jest.fn();
const mockRestoreDocumentImage = jest.fn();
const mockExtractInkStamp = jest.fn();
const mockRecognizeTextBlocks = jest.fn();
const mockCapturePages = jest.fn();
const mockRotate90 = jest.fn();
const mockSetSecureItem = jest.fn();
const mockReadSecureItem = jest.fn();
const mockCanUseBiometric = jest.fn();
const mockPromptBiometric = jest.fn();
const mockCanUseDeviceRecovery = jest.fn();
const mockPromptDeviceRecovery = jest.fn();
const mockDeleteManagedFile = jest.fn();

const mockFiles = new Map<string, Uint8Array>();
let mockFailNextFileWrite = false;
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, popTo: mockPopTo, replace: jest.fn() }),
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
      heroBg: '#1A0B3E',
      heroSurface: '#2D1B69',
      heroText: '#FFFFFF',
      heroMuted: '#C4B5FD',
      heroAccent: '#A78BFA',
      success: '#16A34A',
    },
    isDark: false,
  }),
  spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
  radius: { sm: 6, md: 10, lg: 16, xl: 20, pill: 30 },
}));
jest.mock('@core/components/BottomSheetModal', () => {
  const React = require('react');
  const { View, Text, Pressable } = require('react-native');
  return {
    BottomSheetModal: ({
      visible,
      title,
      onClose,
      children,
    }: {
      visible: boolean;
      title: string;
      onClose: () => void;
      children: React.ReactNode;
    }) =>
      visible
        ? React.createElement(
            View,
            { testID: `sheet-${title}` },
            React.createElement(Text, null, title),
            React.createElement(
              Pressable,
              { accessibilityRole: 'button', onPress: onClose },
              React.createElement(Text, null, `Close ${title}`),
            ),
            children,
          )
        : null,
  };
});
jest.mock('@core/components/GoogleDriveBackupCard', () => ({
  GoogleDriveBackupCard: () => null,
}));
jest.mock('@core/components/ImageLightboxModal', () => ({ ImageLightboxModal: () => null }));
jest.mock('@core/components/ZoomablePreview', () => ({
  ZoomablePreview: ({ children }: { children: React.ReactNode }) => children,
}));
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
    IconBadge: () => null,
    useBottomInset: () => 0,
    useStickyFooterPadding: () => 0,
  };
});
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '2.4.2' } },
}));
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(),
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: (...args: unknown[]) => mockIsSharingAvailable(...args),
  shareAsync: (...args: unknown[]) => mockShareAsync(...args),
}));
jest.mock('expo-print', () => ({
  printAsync: (...args: unknown[]) => mockPrintAsync(...args),
  printToFileAsync: (...args: unknown[]) => mockPrintToFileAsync(...args),
}));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache', document: 'file:///documents' },
  Directory: class {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    exists = true;
    create() {}
    delete() {}
  },
  File: class {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    create() {
      mockFiles.set(this.uri, new Uint8Array());
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    async write(content: Uint8Array | string) {
      if (mockFailNextFileWrite) {
        mockFailNextFileWrite = false;
        throw new Error('ENOSPC: no space left on device');
      }
      const bytes =
        typeof content === 'string'
          ? new Uint8Array(Buffer.from(content, 'utf8'))
          : new Uint8Array(content);
      mockFiles.set(this.uri, bytes);
    }
    async base64() {
      const data = mockFiles.get(this.uri);
      if (!data) throw new Error('Missing file');
      return Buffer.from(data).toString('base64');
    }
    async copy(dest: { uri: string }) {
      const data = mockFiles.get(this.uri);
      if (!data) throw new Error('Missing file');
      mockFiles.set(dest.uri, data.slice());
    }
  },
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
  launchImageLibraryAsync: jest.fn(async () => ({
    canceled: false,
    assets: [{ uri: 'file:///picked/stamp.jpg' }],
  })),
}));
jest.mock('../src/core/storage/fileCleanup', () => ({
  deleteManagedFile: (...args: unknown[]) => mockDeleteManagedFile(...args),
  isManagedLocalFile: (uri?: string) => Boolean(uri?.includes('/scanned-docs/') || uri?.includes('/signatures/')),
  clearManagedFolder: jest.fn(),
}));
jest.mock('../src/core/security/secureStorage', () => ({
  getSecureItem: jest.fn(async () => null),
  readSecureItem: (...args: unknown[]) => mockReadSecureItem(...args),
  setSecureItem: (...args: unknown[]) => mockSetSecureItem(...args),
  deleteSecureItem: jest.fn(async () => undefined),
}));
jest.mock('../src/core/security/biometricAuth', () => ({
  canUseBiometricAuth: (...args: unknown[]) => mockCanUseBiometric(...args),
  promptBiometricUnlock: (...args: unknown[]) => mockPromptBiometric(...args),
  canUseDeviceCredentialRecovery: (...args: unknown[]) => mockCanUseDeviceRecovery(...args),
  promptDeviceCredentialRecovery: (...args: unknown[]) => mockPromptDeviceRecovery(...args),
}));
jest.mock('../src/features/places/services/locationService', () => ({
  captureCurrentLocation: jest.fn(async () => {
    throw new Error('GPS off');
  }),
  reverseGeocodeCoords: jest.fn(async () => null),
}));
jest.mock('../src/features/places/services/photoService', () => ({
  pickPlacePhoto: jest.fn(async () => null),
}));
jest.mock('../src/features/places/components/MapPinPreview', () => ({
  MapPinPreview: () => null,
}));
jest.mock('../src/features/scanner/components/PagePreviewImage', () => () => null);
jest.mock('../src/features/scanner/components/CropStraightenModal', () => () => null);
jest.mock('../src/features/scanner/components/AdjustPageModal', () => () => null);
jest.mock('../src/features/scanner/components/SplitSpreadModal', () => () => null);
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
                { id: 'r-new', type: 'redact', x: 0.1, y: 0.1, width: 0.3, height: 0.1 },
              ]),
          },
          require('react').createElement(require('react-native').Text, null, 'Apply Test Redaction'),
        )
      : null,
}));
jest.mock('../src/features/scanner/components/ToneLabModal', () => ({
  __esModule: true,
  default: ({
    visible,
    onApplyUri,
  }: {
    visible: boolean;
    onApplyUri: (uri: string, recipe: unknown) => void;
  }) =>
    visible
      ? require('react').createElement(
          require('react-native').Pressable,
          {
            onPress: () =>
              onApplyUri('file:///scanned-docs/sharpened.jpg', {
                blackPoint: 0,
                whitePoint: 255,
                gamma: 1,
                curvePreset: 'none',
                temperature: 0,
                tint: 0,
                autoWhiteBalance: false,
                saturation: 1,
                sharpen: 0.4,
                deshadow: 0,
              }),
          },
          require('react').createElement(require('react-native').Text, null, 'Apply Sharpen Tone'),
        )
      : null,
}));
jest.mock('../src/features/scanner/services/scanImageService', () => ({
  captureScanPages: (...args: unknown[]) => mockCapturePages(...args),
  isAutoCornerScannerAvailable: () => false,
  rotateNativeImage90: (...args: unknown[]) => mockRotate90(...args),
}));
jest.mock('../src/features/scanner/services/pageRenderService', () => ({
  renderPageForExport: (...args: unknown[]) => mockRenderPageForExport(...args),
  pageHasVisualEdits: () => false,
  documentHasSensitiveMarkup: () => false,
}));
jest.mock('../src/features/scanner/services/imageTransformService', () => {
  const actual = jest.requireActual('../src/features/scanner/services/imageTransformService');
  return {
    ...actual,
    isNativeOcrBoxesAvailable: () => true,
    isNativeRestoreAvailable: () => true,
    isNativeCanvasExpandAvailable: () => true,
    isNativeExtractInkStampAvailable: () => true,
    applyToneRecipe: (...args: unknown[]) => mockApplyToneRecipe(...args),
    expandCanvasImage: (...args: unknown[]) => mockExpandCanvasImage(...args),
    restoreDocumentImage: (...args: unknown[]) => mockRestoreDocumentImage(...args),
    extractInkStamp: (...args: unknown[]) => mockExtractInkStamp(...args),
    recognizeTextBlocks: (...args: unknown[]) => mockRecognizeTextBlocks(...args),
  };
});

// Valid 1x1 PNG pixel (also embeddable by pdf-lib)
const PNG_1X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG_1X1_DATA_URI = `data:image/png;base64,${PNG_1X1_B64}`;

const sampleDoc: ScannedDocument = {
  id: 'doc-1',
  title: 'Passport ID',
  category: 'ids',
  layout: 'standard',
  pages: [
    {
      id: 'p1',
      uri: PNG_1X1_DATA_URI,
      rotation: 0,
      filter: 'original',
      addedAt: '2027-01-02T00:00:00.000Z',
    },
  ],
  isFavorite: false,
  createdAt: '2027-01-02T00:00:00.000Z',
  updatedAt: '2027-01-02T00:00:00.000Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockFailNextFileWrite = false;
  mockRouteParams = {};
  mockIsSharingAvailable.mockResolvedValue(true);
  mockShareAsync.mockResolvedValue(undefined);
  mockPrintAsync.mockResolvedValue(undefined);
  mockRenderPageForExport.mockImplementation(async (page: ScannedPage) => ({
    uri: page.uri.startsWith('data:') ? page.uri : PNG_1X1_DATA_URI,
    burnedIn: true,
  }));
  mockApplyToneRecipe.mockResolvedValue({
    status: 'applied',
    uri: 'file:///scanned-docs/pasted.jpg',
  });
  mockExpandCanvasImage.mockResolvedValue({
    status: 'applied',
    uri: 'file:///scanned-docs/expanded.jpg',
  });
  mockRestoreDocumentImage.mockResolvedValue({
    status: 'applied',
    uri: 'file:///scanned-docs/restored.jpg',
  });
  mockSetSecureItem.mockResolvedValue(true);
  mockReadSecureItem.mockResolvedValue({ status: 'ok', value: null });
  mockCanUseBiometric.mockResolvedValue(false);
  mockPromptBiometric.mockResolvedValue(false);
  mockCanUseDeviceRecovery.mockResolvedValue(false);
  mockPromptDeviceRecovery.mockResolvedValue(false);
  mockCapturePages.mockResolvedValue({
    pages: [
      {
        id: 'p-new',
        uri: 'file:///scanned-docs/new_scan.jpg',
        rotation: 0,
        filter: 'original',
        addedAt: '2027-01-02T00:00:00.000Z',
      },
    ],
    usedAutoCornerDetection: false,
  });
  mockRotate90.mockResolvedValue('file:///scanned-docs/rot90.jpg');
});

describe('v2.4.2 Critical: Protected PDF export fails closed (never hands off plaintext)', () => {
  it('rejects on write error, encryption failure, or unavailable sharing when password is set', async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      const basePdf = await PDFDocument.create();
      basePdf.addPage([595.28, 841.89]);
      const rawPdfBytes = await basePdf.save();

      // 1. Storage-full write failure must throw and never share unencrypted temp PDF
      mockFiles.set('file:///cache/tmp1.pdf', rawPdfBytes);
      mockPrintToFileAsync.mockResolvedValueOnce({ uri: 'file:///cache/tmp1.pdf' });
      mockFailNextFileWrite = true;
      await expect(
        exportDocumentAsPdf(sampleDoc, { password: 'secret' }),
      ).rejects.toThrow(/password-protected PDF/i);
      expect(mockShareAsync).not.toHaveBeenCalled();
      expect(mockPrintAsync).not.toHaveBeenCalled();

      // 2. Corrupt/unreadable temp PDF during encryption must throw and never share temp PDF
      mockFiles.set('file:///cache/tmp2.pdf', new Uint8Array([1, 2, 3]));
      mockPrintToFileAsync.mockResolvedValueOnce({ uri: 'file:///cache/tmp2.pdf' });
      await expect(
        exportDocumentAsPdf(sampleDoc, { password: 'secret' }),
      ).rejects.toThrow(/password-protected PDF/i);
      expect(mockShareAsync).not.toHaveBeenCalled();

      // 3. Unavailable sharing must reject and never call Print.printAsync with plaintext HTML
      mockIsSharingAvailable.mockResolvedValueOnce(false);
      await expect(
        exportDocumentAsPdf(sampleDoc, { password: 'secret' }),
      ).rejects.toThrow(/sharing is unavailable/i);
      expect(mockPrintAsync).not.toHaveBeenCalled();
      expect(mockShareAsync).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });
});

describe('v2.4.2 High: Exact Size Print generates exact PDF point dimensions on Android', () => {
  it('generates exact A4 and Letter PDF pages with true 1:1 CR80 & EU Passport cell dimensions', async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      const a4Cr80 = await generatePdfBytes(sampleDoc, {
        exactPrint: 'idCardCr80',
        pageSize: 'a4',
      });
      // Direct pdf-lib generation bypasses Android Print WebView distortion completely
      expect(mockPrintToFileAsync).not.toHaveBeenCalled();
      const parsedA4 = await PDFDocument.load(a4Cr80.bytes);
      const pA4 = parsedA4.getPages()[0];
      expect(pA4.getWidth()).toBeCloseTo(595.28, 1);
      expect(pA4.getHeight()).toBeCloseTo(841.89, 1);

      const extractGuideSegments = (pdfDoc: PDFDocument) => {
        const page = pdfDoc.getPages()[0];
        const contentsObj = pdfDoc.context.lookup(page.node.get(PDFName.of('Contents')));
        const streams =
          contentsObj instanceof PDFArray
            ? contentsObj.asArray().map((ref) => pdfDoc.context.lookup(ref))
            : [contentsObj];
        const raw = streams
          .map((stream) => {
            if (!(stream instanceof PDFRawStream)) return '';
            try {
              return zlib.inflateSync(Buffer.from(stream.contents)).toString('latin1');
            } catch {
              return Buffer.from(stream.contents).toString('latin1');
            }
          })
          .join('\n');
        const horizY: number[] = [];
        const vertX: number[] = [];
        const lineRe = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+m\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+l/g;
        let m: RegExpExecArray | null;
        while ((m = lineRe.exec(raw)) !== null) {
          const x1 = Number(m[1]);
          const y1 = Number(m[2]);
          const x2 = Number(m[3]);
          const y2 = Number(m[4]);
          if (Math.abs(y1 - y2) < 0.01 && Math.abs(x2 - x1) > 1) horizY.push(y1);
          if (Math.abs(x1 - x2) < 0.01 && Math.abs(y2 - y1) > 1) vertX.push(x1);
        }
        const uniqueSorted = (vals: number[]) =>
          vals
            .slice()
            .sort((a, b) => a - b)
            .filter((v, i, arr) => i === 0 || Math.abs(v - arr[i - 1]) > 0.2);
        return { horizY: uniqueSorted(horizY), vertX: uniqueSorted(vertX) };
      };

      const PT_TO_MM = 25.4 / 72;
      const cr80Guides = extractGuideSegments(parsedA4);
      expect(cr80Guides.vertX).toHaveLength(2);
      expect(cr80Guides.horizY).toHaveLength(2);
      expect((cr80Guides.vertX[1] - cr80Guides.vertX[0]) * PT_TO_MM).toBeCloseTo(85.6, 2);
      expect((cr80Guides.horizY[1] - cr80Guides.horizY[0]) * PT_TO_MM).toBeCloseTo(54.0, 2);

      const letterPassport = await generatePdfBytes(sampleDoc, {
        exactPrint: 'passport8Eu',
        pageSize: 'letter',
        watermarkText: 'FOR KYC ONLY',
        showPageNumbers: true,
      });
      const parsedLetter = await PDFDocument.load(letterPassport.bytes);
      const pLetter = parsedLetter.getPages()[0];
      expect(pLetter.getWidth()).toBeCloseTo(612, 1);
      expect(pLetter.getHeight()).toBeCloseTo(792, 1);
      expect(pLetter.node.get(PDFName.of('Contents'))).toBeDefined();

      // Verify exact 35.0 x 45.0 mm cell guides on 8-up EU passport sheet (2 cols x 4 rows)
      const euGuides = extractGuideSegments(parsedLetter);
      expect(euGuides.vertX).toHaveLength(4); // 2 columns x 2 edges
      expect(euGuides.horizY).toHaveLength(8); // 4 rows x 2 edges
      expect((euGuides.vertX[1] - euGuides.vertX[0]) * PT_TO_MM).toBeCloseTo(35.0, 2);
      expect((euGuides.horizY[1] - euGuides.horizY[0]) * PT_TO_MM).toBeCloseTo(45.0, 2);

      // Share-unavailable fallback for unencrypted Exact Print prints the generated PDF URI, not HTML
      mockIsSharingAvailable.mockResolvedValueOnce(false);
      await exportDocumentAsPdf(sampleDoc, { exactPrint: 'idCardCr80', pageSize: 'a4' });
      expect(mockPrintAsync).toHaveBeenCalledWith({ uri: 'file:///cache/Passport_ID.pdf' });
      expect(mockPrintToFileAsync).not.toHaveBeenCalled();

      // Web/direct PDF honors layout: 'idCard', pageSize: 'fit', watermark, and page numbers
      const twoPageDoc = await buildDirectPdfDocument(
        [
          { page: sampleDoc.pages[0], dataUri: PNG_1X1_DATA_URI, burnedIn: true },
          { page: sampleDoc.pages[0], dataUri: PNG_1X1_DATA_URI, burnedIn: true },
        ],
        { layout: 'idCard', watermarkText: 'SELF ATTESTED', showPageNumbers: true },
      );
      expect(twoPageDoc.getPageCount()).toBe(1);

      const fitDoc = await buildDirectPdfDocument(
        [{ page: sampleDoc.pages[0], dataUri: PNG_1X1_DATA_URI, burnedIn: true }],
        { pageSize: 'fit' },
      );
      // 1x1 square image on 'fit' creates a square 595.28 x 595.28 page
      expect(fitDoc.getPages()[0].getWidth()).toBeCloseTo(595.28, 1);
      expect(fitDoc.getPages()[0].getHeight()).toBeCloseTo(595.28, 1);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });
});

describe('v2.4.2 High: ScanEditorScreen export cancellation, Undo tone recipe, and retained URIs', () => {
  it('cancelling Export on a new scan leaves no unredacted copy and Save persists only the single redacted doc', async () => {
    const store = configureStore({ reducer: { documents, settings } });
    mockRouteParams = {};

    await render(
      <Provider store={store}>
        <ScanEditorScreen />
      </Provider>,
    );

    await fireEvent.press(screen.getByText('Gallery'));
    expect(store.getState().documents.items).toHaveLength(0);

    // Open Export sheet, then cancel without exporting
    await fireEvent.press(screen.getByText('Export'));
    expect(screen.getByTestId('sheet-Export & Share Document')).toBeTruthy();
    expect(store.getState().documents.items).toHaveLength(0);
    await fireEvent.press(screen.getByText('Close Export & Share Document'));
    expect(store.getState().documents.items).toHaveLength(0);

    // Now redact and Save -> exactly ONE document exists, and it has the redaction
    await fireEvent.press(screen.getByText('Markup'));
    await fireEvent.press(screen.getByText('Apply Test Redaction'));
    await fireEvent.press(screen.getByText('Save'));

    expect(store.getState().documents.items).toHaveLength(1);
    expect(store.getState().documents.items[0].pages[0].annotations).toEqual([
      expect.objectContaining({ type: 'redact' }),
    ]);
  });

  it('retrying a failed password-protected export on a new scan preserves Lock and shares an encrypted PDF', async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      const basePdf = await PDFDocument.create();
      basePdf.addPage([595.28, 841.89]);
      const rawPdfBytes = await basePdf.save();

      const store = configureStore({ reducer: { documents, settings } });
      mockRouteParams = {};

      await render(
        <Provider store={store}>
          <ScanEditorScreen />
        </Provider>,
      );

      await fireEvent.press(screen.getByText('Gallery'));
      await fireEvent.press(screen.getByText('Export'));
      await fireEvent.press(screen.getByText('Lock'));
      await fireEvent.changeText(screen.getByPlaceholderText('PDF password'), 'retry-secret');

      // First export attempt fails inside printToFileAsync; Lock & password must stay armed
      mockPrintToFileAsync.mockRejectedValueOnce(new Error('Print service unavailable'));
      const exportButtons1 = screen.getAllByText('Export');
      await fireEvent.press(exportButtons1[exportButtons1.length - 1]);
      expect(mockShareAsync).not.toHaveBeenCalled();
      expect(screen.getByDisplayValue('retry-secret')).toBeTruthy();

      // Second attempt succeeds -> shared file MUST be encrypted (not plaintext rawPdfBytes)
      mockFiles.set('file:///cache/retry_tmp.pdf', rawPdfBytes);
      mockPrintToFileAsync.mockResolvedValueOnce({ uri: 'file:///cache/retry_tmp.pdf' });
      const exportButtons2 = screen.getAllByText('Export');
      await fireEvent.press(exportButtons2[exportButtons2.length - 1]);

      expect(mockShareAsync).toHaveBeenCalledTimes(1);
      const sharedUri = mockShareAsync.mock.calls[0][0] as string;
      const sharedBytes = mockFiles.get(sharedUri);
      expect(sharedBytes).toBeDefined();
      expect(Buffer.from(sharedBytes!).equals(Buffer.from(rawPdfBytes))).toBe(false);
      expect(Buffer.from(sharedBytes!).toString('latin1')).toContain('/Encrypt');
      expect(store.getState().documents.items).toHaveLength(1);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
    }
  });

  it('Undo reverts the last Tone Lab recipe so Copy/Paste Edits does not apply undone sharpening', async () => {
    const store = configureStore({ reducer: { documents, settings } });
    store.dispatch(
      addDocument({
        id: 'doc-tone',
        title: 'Tone Doc',
        category: 'work',
        layout: 'standard',
        pages: [
          {
            id: 'p1',
            uri: 'file:///scanned-docs/orig.jpg',
            rotation: 0,
            filter: 'original',
            addedAt: '2027-01-02T00:00:00.000Z',
          },
        ],
      }),
    );
    mockRouteParams = { documentId: 'doc-tone' };

    await render(
      <Provider store={store}>
        <ScanEditorScreen />
      </Provider>,
    );

    await fireEvent.press(screen.getByText('Tone Lab'));
    await fireEvent.press(screen.getByText('Apply Sharpen Tone'));
    await fireEvent.press(screen.getByText('Undo'));
    await fireEvent.press(screen.getByText('Copy Edits'));
    await fireEvent.press(screen.getByText('Paste Edits'));

    // Because sharpening was undone before Copy Edits, applyToneRecipe must NOT be called
    expect(mockApplyToneRecipe).not.toHaveBeenCalled();
  });

  it('protects URIs retained by an open editor session from disk cleanup until released', () => {
    const store = configureStore({ reducer: { documents, settings } });
    const oldUri = 'file:///scanned-docs/old_history.jpg';
    retainActiveScanUris('editor-1', [oldUri]);
    expect(isActiveScanUriRetained(oldUri)).toBe(true);

    cleanupUnreferencedScanUris(store.getState(), [oldUri]);
    expect(mockDeleteManagedFile).not.toHaveBeenCalled();

    releaseActiveScanUris('editor-1');
    cleanupUnreferencedScanUris(store.getState(), [oldUri]);
    expect(mockDeleteManagedFile).toHaveBeenCalledWith(oldUri);
  });
});

describe('v2.4.2 High: ExportPdfSheet password reset, RestoreAndExpand burn-in, and AutoRedact', () => {
  it('resets lock/password/watermark when opening another document and validates custom stamp', async () => {
    const onExport = jest.fn();
    const docA = { ...sampleDoc, id: 'doc-a', title: 'Doc A' };
    const docB = { ...sampleDoc, id: 'doc-b', title: 'Doc B' };

    const view = await render(
      <ExportPdfSheet visible doc={docA} onClose={jest.fn()} onExport={onExport} />,
    );
    await fireEvent.press(screen.getByText('Lock'));
    await fireEvent.changeText(screen.getByPlaceholderText('PDF password'), 'top-secret');
    await fireEvent.press(screen.getByText('For KYC Only'));

    // Close and open for a different document
    await view.rerender(
      <ExportPdfSheet visible={false} doc={docA} onClose={jest.fn()} onExport={onExport} />,
    );
    await view.rerender(
      <ExportPdfSheet visible doc={docB} onClose={jest.fn()} onExport={onExport} />,
    );
    expect(screen.queryByPlaceholderText('PDF password')).toBeNull();
    await fireEvent.press(screen.getByText('Export'));
    expect(onExport).toHaveBeenCalledWith(
      'medium',
      'standard',
      expect.objectContaining({ password: undefined, watermarkText: undefined }),
    );
  });

  it('RestoreAndExpandModal burns non-sensitive annotations and rotation in expand mode', async () => {
    const onApplyUri = jest.fn();
    const markedRotatedPage: ScannedPage = {
      id: 'p-rot',
      uri: 'file:///scanned-docs/p_rot.jpg',
      rotation: 90,
      filter: 'original',
      annotations: [{ id: 'h1', type: 'highlight', x: 0.1, y: 0.1, width: 0.3, height: 0.1 }],
      addedAt: '2027-01-02T00:00:00.000Z',
    };

    await render(
      <RestoreAndExpandModal
        visible
        page={markedRotatedPage}
        initialMode="expand"
        onApplyUri={onApplyUri}
        onClose={jest.fn()}
      />,
    );
    const expandButtons = screen.getAllByText('Expand Canvas');
    await fireEvent.press(expandButtons[expandButtons.length - 1]);
    await waitFor(() => {
      expect(mockRenderPageForExport).toHaveBeenCalledTimes(1);
      expect(mockExpandCanvasImage).toHaveBeenCalled();
      expect(onApplyUri).toHaveBeenCalledWith('file:///scanned-docs/expanded.jpg', {
        burnedMarkup: true,
      });
    });
  });

  it('AutoRedactModal ignores stale keywords on reopen and preserves user unchecks on keyword edit', async () => {
    mockRecognizeTextBlocks.mockResolvedValue([
      { text: 'Email: alice@example.com  Phone: 9876543210', x: 0.1, y: 0.1, width: 0.6, height: 0.04 },
      { text: 'Confidential Project Apollo', x: 0.1, y: 0.2, width: 0.5, height: 0.04 },
    ]);

    const view = await render(
      <AutoRedactModal
        visible
        page={sampleDoc.pages[0]}
        onApplyRedactions={jest.fn()}
        onClose={jest.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Email')).toBeTruthy();
      expect(screen.getByText('Phone')).toBeTruthy();
    });

    // Uncheck Email, then type custom keyword -> Email stays unchecked while Keyword is added
    await fireEvent.press(screen.getByText('Email'));
    await fireEvent.changeText(
      screen.getByPlaceholderText('Custom keywords (comma-separated)'),
      'Apollo',
    );
    expect(screen.getByText('Keyword: apollo')).toBeTruthy();
    expect(screen.getByText('Redact Selected (2)')).toBeTruthy();

    // Close and reopen -> previous "Apollo" keyword must NOT leak into fresh scan
    await view.rerender(
      <AutoRedactModal
        visible={false}
        page={sampleDoc.pages[0]}
        onApplyRedactions={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    await view.rerender(
      <AutoRedactModal
        visible
        page={{ ...sampleDoc.pages[0], id: 'p2' }}
        onApplyRedactions={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByText('Keyword: apollo')).toBeNull();
      expect(screen.getByText('Redact Selected (2)')).toBeTruthy();
    });
  });

  it('InkStampExtractorModal guards threshold extraction while busy and ignores stale completions', async () => {
    let resolveFirst: ((uri: string) => void) | undefined;
    mockExtractInkStamp.mockImplementationOnce(
      () =>
        new Promise<string>((r) => {
          resolveFirst = r;
        }),
    );
    const onSave = jest.fn();

    await render(
      <InkStampExtractorModal visible onSaveStamp={onSave} onClose={jest.fn()} />,
    );
    const pressPromise = fireEvent.press(screen.getByText('Pick Photo'));
    await waitFor(() => {
      expect(resolveFirst).toBeDefined();
    });
    // Pressing another cleanup chip while busy must be ignored so no out-of-order race occurs
    await fireEvent.press(screen.getByText('Strong Clean'));
    expect(mockExtractInkStamp).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst!('file:///signatures/first.png');
      await pressPromise;
    });
    await waitFor(() => {
      expect(screen.getByText('Save & Use')).toBeTruthy();
    });
  });

  it('extractTesseractLineBoxes reads Tesseract v7 blocks -> paragraphs -> lines', () => {
    const { extractTesseractLineBoxes } = jest.requireActual<
      typeof import('../src/features/scanner/services/imageTransformService')
    >('../src/features/scanner/services/imageTransformService');
    const boxes = extractTesseractLineBoxes(
      {
        blocks: [
          {
            paragraphs: [
              {
                lines: [
                  { text: 'Email: test@example.com', bbox: { x0: 100, y0: 200, x1: 500, y1: 240 } },
                ],
              },
            ],
          },
        ],
      },
      1000,
      1000,
    );
    expect(boxes).toHaveLength(1);
    expect(boxes[0].text).toBe('Email: test@example.com');
    expect(boxes[0].x).toBeCloseTo(0.1, 5);
    expect(boxes[0].y).toBeCloseTo(0.2, 5);
    expect(boxes[0].width).toBeCloseTo(0.4, 5);
    expect(boxes[0].height).toBeCloseTo(0.04, 5);
  });
});

describe('v2.4.2 High: PII detection, backup stamp guard, PIN lock, PDF ranges & manual coords', () => {
  it('classifies 16-digit cards as account, detects 11-digit accounts & lowercase PAN, and ignores invoice IDs', () => {
    const candidates = detectPiiCandidates(
      [
        { text: 'Card: 4111 1111 1111 1111', x: 0.1, y: 0.1, width: 0.5, height: 0.03 },
        { text: 'Acct: 12345678901', x: 0.1, y: 0.2, width: 0.4, height: 0.03 },
        { text: 'PAN abcde1234f', x: 0.1, y: 0.3, width: 0.3, height: 0.03 },
        { text: 'INV-2027010299', x: 0.1, y: 0.4, width: 0.3, height: 0.03 },
        { text: 'Contact a@b.co Phone 9876543210', x: 0.1, y: 0.5, width: 0.6, height: 0.03 },
      ],
      ['contact'],
    );
    expect(candidates.find((c) => c.text.includes('4111'))?.category).toBe('account');
    expect(candidates.find((c) => c.text.includes('12345678901'))?.category).toBe('account');
    expect(candidates.find((c) => c.text.includes('abcde1234f'))?.category).toBe('pan');
    expect(candidates.find((c) => c.text.includes('INV-2027010299'))).toBeUndefined();
    const multiLineCats = candidates
      .filter((c) => c.text.includes('a@b.co'))
      .map((c) => c.category);
    expect(multiLineCats).toEqual(expect.arrayContaining(['email', 'phone', 'keyword']));
  });

  it('prevents a partial backup with a missing stamp from overwriting an equally-dated complete local scan', () => {
    const completeDoc: ScannedDocument = {
      ...sampleDoc,
      id: 'shared-doc',
      updatedAt: '2027-01-02T10:00:00.000Z',
      pages: [
        {
          id: 'p1',
          uri: 'file:///scanned-docs/p1.jpg',
          rotation: 0,
          filter: 'original',
          annotations: [
            {
              id: 'st1',
              type: 'stamp',
              x: 0.2,
              y: 0.2,
              width: 0.2,
              height: 0.1,
              imageUri: 'file:///signatures/stamp.png',
            },
          ],
          addedAt: '2027-01-02T10:00:00.000Z',
        },
      ],
    };

    const store = configureStore({ reducer: { documents, settings } });
    store.dispatch(addDocument(completeDoc));

    const parsed = parseSuiteBackup(
      serializeSuiteBackup({
        places: [],
        documents: [completeDoc],
        snaps: [],
        pdfFiles: [],
      }),
    );
    // Page is available, but stamp file is missing from backup
    const filtered = filterBackupForAvailableFiles(
      parsed,
      (uri) => uri === 'file:///scanned-docs/p1.jpg',
    );
    expect(filtered.documents).toHaveLength(0);
    expect(filtered.skippedCount).toBe(1);

    store.dispatch(importDocuments(filtered.documents));
    const localDoc = store.getState().documents.items.find((d) => d.id === 'shared-doc');
    expect(localDoc?.pages[0].annotations).toHaveLength(1);
  });

  it('keeps App Lock disabled when secure PIN write fails and requires authentication for unreadable/missing PIN recovery', async () => {
    const store = configureStore({ reducer: { documents, settings } });
    mockSetSecureItem.mockResolvedValueOnce(false);

    await render(
      <Provider store={store}>
        <SettingsScreen />
      </Provider>,
    );

    // Open App Lock setup and enter PIN
    await fireEvent.press(screen.getByText('App Lock'));
    await fireEvent.changeText(screen.getByLabelText('4-digit PIN'), '4321');
    await fireEvent.press(screen.getByText('Enable'));

    expect(store.getState().settings.security.lockEnabled).toBe(false);
    expect(mockToast).toHaveBeenCalledWith(
      expect.stringMatching(/Could not save PIN securely/i),
      'error',
    );

    // Case 1: Unreadable PIN without biometrics or device recovery -> fail closed (no unauth reset),
    // Retry restores PIN from secure storage and requires entering the real PIN to unlock.
    const errStore = configureStore({ reducer: { documents, settings } });
    errStore.dispatch(setAppLock({ lockEnabled: true, fallbackPin: null }));
    errStore.dispatch({
      type: 'settings/hydrateSecureSession',
      payload: { fallbackPin: null, pinStatus: 'error' },
    });
    mockCanUseBiometric.mockResolvedValue(false);
    mockCanUseDeviceRecovery.mockResolvedValue(false);

    await render(
      <Provider store={errStore}>
        <AppLockGate>
          <Text>Unlocked Content</Text>
        </AppLockGate>
      </Provider>,
    );
    await waitFor(() => {
      expect(screen.getByText(/Could not read your saved PIN/i)).toBeTruthy();
    });
    expect(screen.queryByText('Reset App Lock')).toBeNull();
    expect(screen.queryByText('Unlocked Content')).toBeNull();

    // Retry reads the PIN successfully -> keypad appears, still locked until PIN is entered
    mockReadSecureItem.mockResolvedValueOnce({ status: 'ok', value: '4321' });
    await fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => {
      expect(screen.getByText('Enter your PIN to unlock.')).toBeTruthy();
    });
    expect(screen.queryByText('Unlocked Content')).toBeNull();
    for (const d of ['4', '3', '2', '1']) {
      await fireEvent.press(screen.getByText(d));
    }
    expect(screen.getByText('Unlocked Content')).toBeTruthy();

    // Case 2: Missing PIN without biometrics or device passcode -> stays LOCKED (no unauth bypass)
    const missingNoAuthStore = configureStore({ reducer: { documents, settings } });
    missingNoAuthStore.dispatch(setAppLock({ lockEnabled: true, fallbackPin: null }));
    missingNoAuthStore.dispatch({
      type: 'settings/hydrateSecureSession',
      payload: { fallbackPin: null, pinStatus: 'missing' },
    });
    mockCanUseDeviceRecovery.mockResolvedValue(false);

    await render(
      <Provider store={missingNoAuthStore}>
        <AppLockGate>
          <Text>Missing No Auth Secret</Text>
        </AppLockGate>
      </Provider>,
    );
    await waitFor(() => {
      expect(screen.getByText(/Enable device security in OS settings/i)).toBeTruthy();
    });
    expect(screen.queryByText('Reset App Lock')).toBeNull();
    expect(screen.queryByText('Missing No Auth Secret')).toBeNull();

    // Case 3: Missing PIN with device passcode enrolled -> denied auth stays locked; verified auth recovers
    const missingAuthStore = configureStore({ reducer: { documents, settings } });
    missingAuthStore.dispatch(setAppLock({ lockEnabled: true, fallbackPin: null }));
    missingAuthStore.dispatch({
      type: 'settings/hydrateSecureSession',
      payload: { fallbackPin: null, pinStatus: 'missing' },
    });
    mockCanUseDeviceRecovery.mockResolvedValue(true);

    await render(
      <Provider store={missingAuthStore}>
        <AppLockGate>
          <Text>Recovered After Auth</Text>
        </AppLockGate>
      </Provider>,
    );
    await waitFor(() => {
      expect(screen.getByText('Recover with Device Passcode')).toBeTruthy();
    });
    mockPromptDeviceRecovery.mockResolvedValueOnce(false);
    await fireEvent.press(screen.getByText('Recover with Device Passcode'));
    expect(screen.queryByText('Recovered After Auth')).toBeNull();
    expect(missingAuthStore.getState().settings.security.lockEnabled).toBe(true);

    mockPromptDeviceRecovery.mockResolvedValueOnce(true);
    await fireEvent.press(screen.getByText('Recover with Device Passcode'));
    await waitFor(() => {
      expect(screen.getByText('Recovered After Auth')).toBeTruthy();
    });
    expect(missingAuthStore.getState().settings.security.lockEnabled).toBe(false);
  });

  it('rejects wholly invalid PDF split ranges and malformed manual coordinates', async () => {
    expect(parsePageRange('8-10', 3)).toEqual([]);
    expect(parsePageRange('0-0', 3)).toEqual([]);
    expect(parsePageRange('1-2', 3)).toEqual([1, 2]);

    const store = configureStore({ reducer: { places, settings } });
    await render(
      <Provider store={store}>
        <SavePlaceScreen />
      </Provider>,
    );

    await fireEvent.changeText(screen.getByPlaceholderText('Place name *'), 'Test Place');
    await fireEvent.press(screen.getByText('Enter coordinates manually'));
    await fireEvent.changeText(screen.getByPlaceholderText('13.082680'), '13,456');
    await fireEvent.changeText(screen.getByPlaceholderText('80.270718'), '80.2707');
    await fireEvent.press(screen.getByText('Save'));

    expect(store.getState().places.items).toHaveLength(0);
    expect(mockToast).toHaveBeenCalledWith(
      expect.stringMatching(/valid decimal coordinates/i),
      'error',
    );
  });

  it('verifies native Android Kotlin hardening & Play release versionCode bump', () => {
    const kotlinPlugin = fs.readFileSync(
      path.join(__dirname, '../plugins/withAndroidImageTransform.js'),
      'utf8',
    );
    expect(kotlinPlugin).toContain('Executors.newSingleThreadExecutor()');
    expect(kotlinPlugin).toContain('override fun invalidate()');
    expect(kotlinPlugin).toContain('if (small !== srcBmp)');
    expect(kotlinPlugin).toContain('.addOnCanceledListener(worker)');
    expect(kotlinPlugin).toContain('throw IOException("Failed to write compressed image")');
    expect(kotlinPlugin).toContain('NO_INK_DETECTED');

    const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8'));
    expect(appJson.expo.version).toBe('2.4.2');
    expect(appJson.expo.android.versionCode).toBe(57);
  });
});
