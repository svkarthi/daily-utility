import { configureStore } from '@reduxjs/toolkit';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { Provider } from 'react-redux';

import PdfLibraryScreen from '../src/features/pdfreader/screens/PdfLibraryScreen';
import HomeScreen from '../src/core/screens/HomeScreen';
import PlaceDetailScreen from '../src/features/places/screens/PlaceDetailScreen';
import SnapDetailScreen from '../src/features/snaps/screens/SnapDetailScreen';
import DocumentDetailScreen from '../src/features/scanner/screens/DocumentDetailScreen';
import SavePlaceScreen from '../src/features/places/screens/SavePlaceScreen';
import SaveSnapScreen from '../src/features/snaps/screens/SaveSnapScreen';
import ScanEditorScreen from '../src/features/scanner/screens/ScanEditorScreen';
import PlacesListScreen from '../src/features/places/screens/PlacesListScreen';
import ScannerListScreen from '../src/features/scanner/screens/ScannerListScreen';
import SnapsGridScreen from '../src/features/snaps/screens/SnapsGridScreen';
import places, { addPlace, hydratePlaces } from '../src/features/places/store/placesSlice';
import snaps, { addSnap, hydrateSnaps } from '../src/features/snaps/store/snapsSlice';
import settings from '../src/core/store/settingsSlice';
import pdfFiles, { addPdfFile, hydratePdfFiles, togglePdfFavorite } from '../src/features/pdfreader/store/pdfFilesSlice';
import { getSafeDocumentOcrText } from '../src/features/scanner/utils/docUtils';
import documents, { addDocument, hydrateDocuments } from '../src/features/scanner/store/documentsSlice';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockPopTo = jest.fn();
let mockRouteParams: Record<string, unknown> = {};
const mockPickPhoto = jest.fn();
const mockPickSnaps = jest.fn();
const mockPersistSnap = jest.fn();
const mockSnapOcr = jest.fn();
const mockCapturePages = jest.fn();
const mockExtractPages = jest.fn();
const mockScreenshotRequest = jest.fn();
const mockRecentScreenshots = jest.fn();
const mockClipboard = jest.fn();
const mockPageShare = jest.fn();
const mockGallerySave = jest.fn();
const mockParentNavigate = jest.fn();
const mockExternalUrl = jest.fn();
const mockToast = jest.fn();
const mockPick = jest.fn();
const mockMerge = jest.fn();
const mockShare = jest.fn();
const mockPrint = jest.fn();
const mockExportScan = jest.fn();
const mockCaptureLocation = jest.fn();
const mockScanExport = jest.fn();
const mockScreenshotsPermission = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
    popTo: mockPopTo,
    getParent: () => ({ navigate: mockParentNavigate }),
  }),
  useRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('@core/components/ToastProvider', () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock('@core/components/BottomSheetModal', () => {
  const React = require('react');
  const { Text, View } = require('react-native');
  return {
    BottomSheetModal: ({ visible, title, children }: {
      visible: boolean; title: string; children: React.ReactNode;
    }) => visible ? React.createElement(View, { testID: title }, children) : null,
    ConfirmSheet: ({ visible, title, confirmLabel, onConfirm }: {
      visible: boolean; title: string; confirmLabel: string; onConfirm: () => void;
    }) => visible ? React.createElement(View, { testID: title },
      React.createElement(Text, { onPress: onConfirm }, confirmLabel)) : null,
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('@core/theme', () => ({
  useTheme: () => ({ colors: {}, isDark: false }),
  fonts: {},
  spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
  radius: { sm: 6, md: 10, lg: 16, pill: 30 },
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockClipboard(text) }));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => fn(...args),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: require('react-native').View, createAnimatedComponent: (view: unknown) => view },
  useSharedValue: (value: unknown) => require('react').useRef({ value }).current,
  useAnimatedStyle: (getStyle: () => object) => getStyle(),
  withTiming: (value: number) => value,
  withSpring: (value: number) => value,
  withDecay: (value: number) => value,
  cancelAnimation: jest.fn(),
}));
jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native');
  const createGesture = () => {
    const gesture: Record<string, unknown> = {};
    const chain = () => () => gesture;
    gesture.onStart = chain();
    gesture.onBegin = chain();
    gesture.onEnd = chain();
    gesture.onUpdate = chain();
    gesture.onFinalize = chain();
    gesture.averageTouches = chain();
    gesture.numberOfTaps = chain();
    gesture.maxDelay = chain();
    gesture.enabled = chain();
    gesture.simultaneousWithExternalGesture = chain();
    return gesture;
  };
  return {
    GestureHandlerRootView: View,
    Gesture: { Pan: createGesture, Pinch: createGesture, Tap: createGesture, Simultaneous: (...gestures: unknown[]) => gestures },
    GestureDetector: View,
    PinchGestureHandler: View,
    State: { BEGAN: 2, ACTIVE: 4, END: 5 },
  };
});
jest.mock('../src/core/components/ImageLightboxModal', () => ({ ImageLightboxModal: () => null }));
jest.mock('../src/features/scanner/services/imageExportService', () => ({
  exportPageAsImage: (...args: unknown[]) => mockPageShare(...args),
  saveDocumentImagesToGallery: (...args: unknown[]) => mockGallerySave(...args),
}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../src/features/scanner/services/pdfExportService', () => ({
  saveScannedDocToPdfReader: (doc: unknown) => mockExportScan(doc),
  exportDocumentAsPdf: (...args: unknown[]) => mockScanExport(...args),
}));
jest.mock('../src/features/pdfreader/services/pdfFileService', () => ({
  pickPdfDocuments: () => mockPick(),
  mergePdfDocuments: (...args: unknown[]) => mockMerge(...args),
  sharePdfFile: (pdf: unknown) => mockShare(pdf),
  printPdfFile: (pdf: unknown) => mockPrint(pdf),
  findMatchingPdfByContent: async (
    items: Array<{ id: string; fileUri: string; fileName: string; fileSizeBytes: number }>,
    candidate: { id?: string; fileUri: string; fileName: string; fileSizeBytes: number },
  ) =>
    items.find(
      (p) =>
        (candidate.id && p.id === candidate.id) ||
        p.fileUri === candidate.fileUri ||
        (p.fileName.toLowerCase() === candidate.fileName.toLowerCase() &&
          p.fileSizeBytes === candidate.fileSizeBytes),
    ),
}));

jest.mock('../src/features/places/services/locationService', () => ({
  getSilentCurrentCoords: async () => null,
  captureCurrentLocation: () => mockCaptureLocation(),
}));
jest.mock('../src/features/scanner/components/ExportPdfSheet', () => ({
  __esModule: true,
  default: ({ visible, onExport }: { visible: boolean; onExport: (...args: unknown[]) => void }) =>
    visible ? require('react').createElement(require('react-native').Text, {
      onPress: () => onExport('high', 'standard', {}),
    }, 'Confirm scan export') : null,
}));
jest.mock('../src/features/snaps/services/recentScreenshotsService', () => ({
  hasScreenshotsPermission: () => mockScreenshotsPermission(),
  fetchRecentDeviceScreenshots: (limit: number) => mockRecentScreenshots(limit),
  requestScreenshotsPermission: () => mockScreenshotRequest(),
}));

jest.mock('../src/features/places/components/MapPinPreview', () => () => null);
jest.mock('../src/features/places/services/photoService', () => ({
  pickPlacePhoto: (source: string) => mockPickPhoto(source),
}));
jest.mock('../src/features/snaps/services/snapMediaService', () => ({
  pickSnapImages: (...args: unknown[]) => mockPickSnaps(...args),
  persistSnapToVaultIfNeeded: (uri: string) => mockPersistSnap(uri),
  shareSnapImage: async () => undefined,
  extractTextFromSnap: (...args: unknown[]) => mockSnapOcr(...args),
}));
jest.mock('../src/features/scanner/components/PageMarkupModal', () => ({
  __esModule: true,
  default: ({ visible, onApplyAnnotations, onClose }: {
    visible: boolean; onApplyAnnotations: (annotations: unknown[]) => void; onClose: () => void;
  }) => visible ? require('react').createElement(require('react-native').Text, {
    onPress: () => {
      onApplyAnnotations([{ id: 'redact', type: 'redact', x: 0.1, y: 0.2, width: 0.3, height: 0.1 }]);
      onClose();
    },
  }, 'Apply test redaction') : null,
}));
jest.mock('../src/features/scanner/services/scanImageService', () => ({
  captureScanPages: (source: string) => mockCapturePages(source),
  isAutoCornerScannerAvailable: () => false,
  rotateNativeImage90: async () => null,
}));
jest.mock('../src/features/scanner/services/ocrService', () => ({
  extractTextFromPages: (...args: unknown[]) => mockExtractPages(...args),
}));

const first = {
  id: 'first', title: 'Guide', category: 'work' as const,
  fileName: 'guide.pdf', fileUri: 'file:///guide.pdf', fileSizeBytes: 100, pageCount: 5,
};
const second = {
  ...first, id: 'second', title: 'Invoice', fileName: 'invoice.pdf', fileUri: 'file:///invoice.pdf',
};
const storeForLibrary = () => {
  const store = configureStore({ reducer: { pdfFiles, documents, places, snaps, settings } });
  // Simulate completed cold-start hydration so empty states render instead of skeletons.
  store.dispatch(hydratePdfFiles({ items: [], engine: 'sqlite' }));
  store.dispatch(hydrateDocuments({ items: [], engine: 'sqlite' }));
  store.dispatch(hydratePlaces({ items: [], engine: 'sqlite' }));
  store.dispatch(hydrateSnaps({ items: [], engine: 'sqlite' }));
  return store;
};

async function showLibrary(store: ReturnType<typeof storeForLibrary>) {
  return render(<Provider store={store}><PdfLibraryScreen /></Provider>);
}

afterEach(() => jest.restoreAllMocks());

beforeEach(() => {
  jest.resetAllMocks();
  mockRouteParams = {};
  mockScreenshotsPermission.mockResolvedValue(false);
});

it('imports and reopens a PDF without duplicating the library entry', async () => {
  const store = storeForLibrary();
  mockPick.mockResolvedValue([first]);
  await showLibrary(store);
  expect(screen.getByText('No PDFs yet')).toBeTruthy();
  await fireEvent.press(screen.getByText('Open'));
  expect(await screen.findByText('Guide')).toBeTruthy();
  const stored = store.getState().pdfFiles.items[0];
  expect(mockNavigate).toHaveBeenLastCalledWith('PdfViewer', { pdfId: stored.id });

  await fireEvent.press(screen.getByText('Open'));
  expect(store.getState().pdfFiles.items).toHaveLength(1);
  expect(mockNavigate).toHaveBeenLastCalledWith('PdfViewer', { pdfId: stored.id });
  expect(mockToast).toHaveBeenLastCalledWith('Opened existing “Guide”', 'info');
});

it('filters the library, favorites a file, and deletes it after confirmation', async () => {
  const store = storeForLibrary();
  store.dispatch(addPdfFile(first));
  store.dispatch(addPdfFile(second));
  await showLibrary(store);
  await fireEvent.changeText(screen.getByPlaceholderText('Search PDFs...'), 'invoice');
  expect(screen.queryByText('Guide')).toBeNull();
  await fireEvent.press(screen.getByText('star-outline'));
  expect(store.getState().pdfFiles.items.find((file) => file.id === second.id)?.isFavorite).toBe(true);
  await fireEvent.press(screen.getByText('Invoice'));
  expect(mockNavigate).toHaveBeenLastCalledWith('PdfViewer', { pdfId: second.id });
  await fireEvent.press(screen.getByText('trash-can-outline'));
  await fireEvent.press(within(screen.getByTestId('Delete PDF from library?')).getByText('Delete'));
  expect(screen.getByText('No matching PDFs')).toBeTruthy();
  expect(store.getState().pdfFiles.items.map((file) => file.id)).toEqual([first.id]);
});

it('merges selected library files and opens the new PDF', async () => {
  const store = storeForLibrary();
  store.dispatch(addPdfFile(first));
  store.dispatch(addPdfFile(second));
  mockMerge.mockResolvedValue({ ...first, title: 'Bundle', fileUri: 'file:///bundle.pdf', fileName: 'bundle.pdf' });
  await showLibrary(store);
  await fireEvent.press(screen.getByLabelText('Merge PDFs'));
  const sheet = within(screen.getByTestId('Merge PDFs'));
  await fireEvent.changeText(sheet.getByPlaceholderText('Merged title'), 'Bundle');
  await fireEvent.press(sheet.getByText('Invoice'));
  await fireEvent.press(sheet.getByText('Guide'));
  await fireEvent.press(sheet.getByText('Merge 2 Selected PDFs'));
  expect(mockMerge).toHaveBeenCalledWith([
    expect.objectContaining({ id: second.id }), expect.objectContaining({ id: first.id }),
  ], 'Bundle');
  expect(screen.getByText('Bundle')).toBeTruthy();
  expect(mockNavigate).toHaveBeenLastCalledWith('PdfViewer', {
    pdfId: store.getState().pdfFiles.items.find((file) => file.title === 'Bundle')?.id,
  });
});

it('converts a saved scan once and reuses its linked PDF on subsequent opens', async () => {
  const store = storeForLibrary();
  store.dispatch(addDocument({ id: 'scan', title: 'Signed receipt', category: 'receipts', pages: [] }));
  mockExportScan.mockResolvedValue(first);
  await showLibrary(store);
  await fireEvent.press(screen.getByText('Signed receipt'));
  await fireEvent.press(screen.getByText('Signed receipt'));
  expect(mockExportScan).toHaveBeenCalledTimes(1);
  expect(store.getState().pdfFiles.items).toMatchObject([{ id: 'scan_pdf_scan' }]);
  expect(mockNavigate).toHaveBeenLastCalledWith('PdfViewer', { pdfId: 'scan_pdf_scan' });
});

it('sorts Saved Places using current coordinates, filters them, and deletes a selection', async () => {
  const store = storeForLibrary();
  store.dispatch(addPlace({
    id: 'clinic', name: 'Clinic', address: 'Main Road', category: 'errands', latitude: 13, longitude: 80,
  }));
  store.dispatch(addPlace({
    id: 'park', name: 'Park', address: 'West Street', category: 'other', latitude: 13.1, longitude: 80.1,
  }));
  mockCaptureLocation.mockResolvedValue({ latitude: 13, longitude: 80 });
  await render(<Provider store={store}><PlacesListScreen /></Provider>);
  await fireEvent.press(screen.getByText('Nearest'));
  expect(mockToast).toHaveBeenCalledWith('Sorted by nearest to you', 'info');
  await fireEvent.changeText(screen.getByPlaceholderText('Search places...'), 'Main Road');
  expect(screen.queryByText('Park')).toBeNull();
  await fireEvent.press(screen.getByText('Clinic'));
  expect(mockNavigate).toHaveBeenCalledWith('PlaceDetail', { placeId: 'clinic' });
  await fireEvent.press(screen.getByLabelText('Mark as favorite'));
  expect(store.getState().places.items.find((p) => p.id === 'clinic')?.isFavorite).toBe(true);
  await fireEvent.press(screen.getByText('Select'));
  await fireEvent.press(screen.getByLabelText('Select all'));
  await fireEvent.press(screen.getByText('Delete (1)'));
  await fireEvent.press(screen.getByText('Delete'));
  expect(store.getState().places.items.map((p) => p.id)).toEqual(['park']);
});

it('finds scans by OCR text, favorites a result, and opens its details', async () => {
  const store = storeForLibrary();
  store.dispatch(addDocument({ id: 'receipt', title: 'Receipt scan', category: 'receipts', pages: [], ocrText: 'Booking ABC123' }));
  store.dispatch(addDocument({ id: 'card', title: 'ID scan', category: 'ids', pages: [] }));
  await render(<Provider store={store}><ScannerListScreen /></Provider>);
  await fireEvent.changeText(screen.getByPlaceholderText('Search scans...'), 'ABC123');
  expect(screen.queryByText('ID scan')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Mark favorite'));
  expect(store.getState().documents.items.find((d) => d.id === 'receipt')?.isFavorite).toBe(true);
  await fireEvent.press(screen.getByText('Receipt scan'));
  expect(mockNavigate).toHaveBeenCalledWith('DocumentDetail', { documentId: 'receipt' });
  await fireEvent.press(screen.getByText('Export'));
  await fireEvent.press(screen.getByText('Confirm scan export'));
  expect(mockScanExport).toHaveBeenCalledWith(expect.objectContaining({ id: 'receipt' }), {
    quality: 'high', layout: 'standard',
  });
  await fireEvent.press(screen.getByLabelText('Delete Receipt scan'));
  await fireEvent.press(screen.getByText('Delete'));
  expect(store.getState().documents.items.map((d) => d.id)).toEqual(['card']);
});

it('filters saved snaps by tag and deletes a snap after confirmation', async () => {
  const store = storeForLibrary();
  store.dispatch(addSnap({
    id: 'ticket', title: 'Rail ticket', collection: 'tickets', imageUri: 'file:///ticket.jpg', tags: ['trip'],
    ocrText: 'Seat 14',
  }));
  store.dispatch(addSnap({
    id: 'other', title: 'Store receipt', collection: 'payments', imageUri: 'file:///receipt.jpg', tags: ['shop'],
  }));
  await render(<Provider store={store}><SnapsGridScreen /></Provider>);
  await fireEvent.press(screen.getAllByText('#trip')[0]);
  expect(screen.queryByText('Store receipt')).toBeNull();
  await fireEvent.press(screen.getByText('Rail ticket'));
  expect(mockNavigate).toHaveBeenCalledWith('SnapDetail', { snapId: 'ticket' });
  await fireEvent.press(screen.getByLabelText('Switch to list view'));
  await fireEvent.press(screen.getByLabelText('Delete Rail ticket'));
  await fireEvent.press(screen.getByText('Delete'));
  expect(store.getState().snaps.items.map((s) => s.id)).toEqual(['other']);
});

it('captures GPS for a new place and saves the named location with its chosen photo', async () => {
  const store = storeForLibrary();
  mockCaptureLocation.mockResolvedValue({
    latitude: 13.123456, longitude: 80.123456, accuracyMeters: 10, address: 'Main Street',
  });
  mockPickPhoto.mockResolvedValue('file:///place-photos/gate.jpg');
  await render(<Provider store={store}><SavePlaceScreen /></Provider>);
  expect(await screen.findByText('Location Locked')).toBeTruthy();
  await fireEvent.press(screen.getByText('Save'));
  expect(mockToast).toHaveBeenLastCalledWith('Enter a recognizable place name first', 'error');
  await fireEvent.changeText(screen.getAllByDisplayValue('')[0], 'Library');
  await fireEvent.press(screen.getByText('Gallery'));
  expect(mockPickPhoto).toHaveBeenCalledWith('library');
  await fireEvent.press(screen.getByText('Save'));
  expect(store.getState().places.items).toMatchObject([{
    name: 'Library', latitude: 13.123456, longitude: 80.123456,
    address: 'Main Street', photoUri: 'file:///place-photos/gate.jpg',
  }]);
  expect(mockPopTo).toHaveBeenCalledWith('PlacesList');
});

it('stores extracted screenshot text and copies the selected image into Snap Vault', async () => {
  const store = storeForLibrary();
  mockRouteParams = { initialSource: 'library' };
  mockPickSnaps.mockResolvedValue(['file:///cache/ticket.jpg']);
  mockPersistSnap.mockResolvedValue('file:///snap-vault/saved-ticket.jpg');
  mockSnapOcr.mockResolvedValue('Booking ABC123');
  await render(<Provider store={store}><SaveSnapScreen /></Provider>);
  await fireEvent.changeText(screen.getAllByDisplayValue('')[0], 'Rail booking');
  await fireEvent.press(await screen.findByText('Extract'));
  expect(screen.getByDisplayValue('Booking ABC123')).toBeTruthy();
  await fireEvent.press(screen.getByText('Save'));
  expect(mockPickSnaps).toHaveBeenCalledWith('library', true);
  expect(mockPersistSnap).toHaveBeenCalledWith('file:///cache/ticket.jpg');
  expect(store.getState().snaps.items).toMatchObject([{
    title: 'Rail booking', imageUri: 'file:///snap-vault/saved-ticket.jpg', ocrText: 'Booking ABC123',
  }]);
  expect(mockPopTo).toHaveBeenCalledWith('SnapsGrid');
});

it('imports scan pages and saves an ID card with the selected layout', async () => {
  const store = storeForLibrary();
  mockRouteParams = { initialLayout: 'idCard' };
  const page = {
    id: 'page', uri: 'file:///scanned-docs/card.jpg', rotation: 0, filter: 'original',
    addedAt: '2026-12-01T00:00:00.000Z',
  };
  mockCapturePages.mockResolvedValue({ pages: [page], usedAutoCornerDetection: false });
  await render(<Provider store={store}><ScanEditorScreen /></Provider>);
  await fireEvent.press(screen.getByText('Gallery'));
  await fireEvent.changeText(screen.getAllByDisplayValue('')[0], 'Member card');
  await fireEvent.press(screen.getByText('Save'));
  expect(mockCapturePages).toHaveBeenCalledWith('library');
  expect(store.getState().documents.items).toMatchObject([{
    title: 'Member card', layout: 'idCard', category: 'personal', pages: [page],
  }]);
});

it('copies saved coordinates and records a visit when navigating to the place', async () => {
  const store = storeForLibrary();
  mockRouteParams = { placeId: 'place' };
  store.dispatch(addPlace({
    id: 'place', name: 'Library', address: 'Main Street', latitude: 13, longitude: 80,
    category: 'other', person: 'Pat', notes: 'Side entrance', accuracyMeters: 10,
  }));
  jest.spyOn(Linking, 'openURL').mockImplementation(async (url) => mockExternalUrl(url));
  await render(<Provider store={store}><PlaceDetailScreen /></Provider>);
  await fireEvent.press(screen.getByLabelText('Copy coordinates'));
  expect(mockClipboard).toHaveBeenCalledWith(expect.stringMatching(/13\.0+.*80\.0+/));
  await fireEvent.press(screen.getByText('Navigate'));
  expect(store.getState().places.items[0].visitCount).toBe(1);
  expect(mockExternalUrl).toHaveBeenCalledWith(expect.stringMatching(/google.*maps|geo:/));
  await fireEvent.press(screen.getByText('Edit'));
  expect(mockNavigate).toHaveBeenCalledWith('SavePlace', { placeId: 'place' });
});

it('updates OCR text on an existing snap and copies it from the details screen', async () => {
  const store = storeForLibrary();
  mockRouteParams = { snapId: 'snap' };
  mockSnapOcr.mockResolvedValue('Confirmation 123');
  store.dispatch(addSnap({
    id: 'snap', title: 'Booking', imageUri: 'file:///snap-vault/booking.jpg',
    collection: 'tickets', tags: ['trip'], caption: 'Train booking',
  }));
  await render(<Provider store={store}><SnapDetailScreen /></Provider>);
  await fireEvent.press(screen.getByText('Extract'));
  expect(store.getState().snaps.items[0].ocrText).toBe('Confirmation 123');
  await fireEvent.press(screen.getByLabelText('Copy extracted text'));
  expect(mockClipboard).toHaveBeenCalledWith('Confirmation 123');
  await fireEvent.press(screen.getByText('Edit'));
  expect(mockNavigate).toHaveBeenCalledWith('SaveSnap', { snapId: 'snap' });
  await fireEvent.press(screen.getByText('Delete'));
  await fireEvent.press(within(screen.getByTestId('Delete screenshot / photo?')).getByText('Delete'));
  expect(store.getState().snaps.items).toEqual([]);
});

it('shares a scan page and opens the scan in the PDF Reader', async () => {
  const store = storeForLibrary();
  mockRouteParams = { documentId: 'scan' };
  const page = {
    id: 'page', uri: 'file:///scanned-docs/card.jpg', rotation: 0 as const, filter: 'original' as const,
    addedAt: '2026-12-01T00:00:00.000Z',
  };
  store.dispatch(addDocument({
    id: 'scan', title: 'Member card', category: 'ids', layout: 'idCard',
    pages: [page], ocrText: 'Member 123',
  }));
  mockExportScan.mockResolvedValue(first);
  mockGallerySave.mockResolvedValue(1);
  await render(<Provider store={store}><DocumentDetailScreen /></Provider>);
  await fireEvent.press(screen.getByLabelText('Share page 1 as JPG'));
  expect(mockPageShare).toHaveBeenCalledWith('Member card', page, 0, { format: 'jpeg', quality: 'high' });
  await fireEvent.press(screen.getByText('Gallery'));
  expect(mockGallerySave).toHaveBeenCalledWith(expect.objectContaining({ id: 'scan' }), expect.objectContaining({ pageIndex: 0 }));
  await fireEvent.press(screen.getByText('PDF Reader'));
  expect(mockParentNavigate).toHaveBeenCalledWith('PdfReader', expect.objectContaining({ screen: 'PdfViewer' }));
  expect(store.getState().pdfFiles.items).toMatchObject([{ id: 'scan_pdf_scan', extractedPreview: 'Member 123' }]);
});

it('searches across all four libraries from Home and navigates to the matching records', async () => {
  const store = storeForLibrary();
  store.dispatch(addPdfFile({ ...first, title: 'Guide for Paris' }));
  store.dispatch(addDocument({ id: 'scan', title: 'Boarding pass', category: 'other', pages: [], ocrText: 'PARIS' }));
  store.dispatch(addSnap({
    id: 'snap', title: 'Reservation', collection: 'tickets', imageUri: 'file:///ticket.jpg', tags: ['paris'],
  }));
  store.dispatch(addPlace({
    id: 'place', name: 'Hotel', category: 'other', address: 'Paris', latitude: 48.8, longitude: 2.3,
  }));
  await render(<Provider store={store}><HomeScreen /></Provider>);
  await fireEvent.press(screen.getByRole('button', { name: /Saved Places/ }));
  expect(mockNavigate).toHaveBeenCalledWith('Places');

  const search = screen.getByPlaceholderText('Search your saved items...');
  await fireEvent.changeText(search, 'paris');
  expect(screen.getByText('RESULTS (4)')).toBeTruthy();
  for (const [title, route, params] of [
    ['Guide for Paris', 'PdfReader', { screen: 'PdfViewer', params: { pdfId: 'first' } }],
    ['Boarding pass', 'Scanner', { screen: 'DocumentDetail', params: { documentId: 'scan' } }],
    ['Reservation', 'Snaps', { screen: 'SnapDetail', params: { snapId: 'snap' } }],
    ['Hotel', 'Places', { screen: 'PlaceDetail', params: { placeId: 'place' } }],
  ] as const) {
    await fireEvent.press(screen.getByText(title));
    expect(mockNavigate).toHaveBeenLastCalledWith(route, params);
  }
  await fireEvent.changeText(search, 'no search results');
  expect(screen.getByText(/No matches for/)).toBeTruthy();
  await fireEvent.press(screen.getByText('close-circle'));
  expect(screen.queryByText(/No matches for/)).toBeNull();
});

it('edits scan page order, rotation, filters and redaction, and retries an export failure', async () => {
  const store = storeForLibrary();
  mockRouteParams = { documentId: 'existing' };
  const page = {
    id: 'front', uri: 'file:///scanned-docs/front.jpg', rotation: 0 as const, filter: 'original' as const,
    addedAt: '2026-12-01T00:00:00.000Z',
  };
  store.dispatch(addDocument({
    id: 'existing', title: 'Three pages', category: 'work', pages: [
      page, { ...page, id: 'middle', uri: 'file:///scanned-docs/middle.jpg' },
      { ...page, id: 'back', uri: 'file:///scanned-docs/back.jpg' },
    ],
  }));
  mockExtractPages.mockResolvedValue('Account reference');
  mockScanExport.mockRejectedValueOnce(new Error('Export unavailable')).mockResolvedValueOnce(undefined);
  await render(<Provider store={store}><ScanEditorScreen /></Provider>);
  await fireEvent.press(screen.getByText('Filters'));
  await fireEvent.press(screen.getByText('B&W'));
  await fireEvent.press(screen.getByText('Apply to all pages'));
  await fireEvent.press(screen.getByText('Rotate'));
  await fireEvent.press(screen.getByText('Markup'));
  await fireEvent.press(screen.getByText('Apply test redaction'));
  await fireEvent.press(screen.getByText('arrow-right'));
  await fireEvent.press(screen.getByText('3'));
  await fireEvent.press(screen.getByLabelText('Delete Page'));
  await fireEvent.press(screen.getByText('Edit text'));
  expect(screen.getByDisplayValue('Account reference')).toBeTruthy();
  await fireEvent.press(screen.getByText('Export'));
  expect(store.getState().documents.items).toMatchObject([{
    id: 'existing', ocrText: 'Account reference',
    pages: [{ id: 'middle', filter: 'bw' }, { id: 'front', filter: 'bw', rotation: 90, annotations: [{ type: 'redact' }] }],
  }]);
  await fireEvent.press(screen.getByText('Confirm scan export'));
  expect(mockToast).toHaveBeenLastCalledWith('Export unavailable', 'error');
  expect(mockPopTo).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Confirm scan export'));
  expect(mockToast).toHaveBeenLastCalledWith('Saved & exported PDF', 'success');
  expect(mockPopTo).toHaveBeenCalledWith('ScannerList');
});

it('updates PDF metadata, shows share and print failures, and deletes the selected PDFs', async () => {
  const store = storeForLibrary();
  store.dispatch(addPdfFile(first));
  store.dispatch(addPdfFile(second));
  mockShare.mockRejectedValueOnce(new Error('Sharing unavailable'));
  mockPrint.mockRejectedValueOnce(new Error('Printer unavailable'));
  await showLibrary(store);
  await fireEvent.press(screen.getAllByText('share-variant-outline')[0]);
  expect(mockToast).toHaveBeenLastCalledWith('Sharing unavailable', 'error');
  await fireEvent.press(screen.getAllByText('printer-outline')[0]);
  expect(mockToast).toHaveBeenLastCalledWith('Printer unavailable', 'error');
  await fireEvent.press(screen.getAllByText('pencil-outline')[0]);
  const sheet = within(screen.getByTestId('Edit PDF Details'));
  await fireEvent.changeText(sheet.getByDisplayValue(/Guide|Invoice/), ' Updated PDF ');
  await fireEvent.press(sheet.getByText('Save'));
  expect(screen.getByText('Updated PDF')).toBeTruthy();
  await fireEvent.press(screen.getByText('Select'));
  await fireEvent.press(screen.getByLabelText('Select all'));
  await fireEvent.press(screen.getByLabelText('Deselect all'));
  await fireEvent.press(screen.getByLabelText('Select all'));
  await fireEvent.press(screen.getByText('Delete (2)'));
  await fireEvent.press(within(screen.getByTestId('Delete 2 PDFs?')).getByText('Delete'));
  expect(store.getState().pdfFiles.items).toEqual([]);
});

it('requests screenshot access and opens the selected device screenshot', async () => {
  const store = storeForLibrary();
  mockScreenshotRequest.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  mockRecentScreenshots.mockResolvedValue([{ id: 'asset', uri: 'content://screenshots/1', creationTime: 1 }]);
  await render(<Provider store={store}><SnapsGridScreen /></Provider>);
  await fireEvent.press(screen.getByText('Recent Screenshots'));
  expect(mockToast).toHaveBeenCalledWith('Allow photo access to show recent screenshots', 'info');
  await fireEvent.press(screen.getByText('Recent Screenshots'));
  expect(mockRecentScreenshots).toHaveBeenCalledWith(12);
  expect(screen.getByText('RECENT SCREENSHOTS')).toBeTruthy();
  await fireEvent.press(screen.getByText('plus'));
  expect(mockNavigate).toHaveBeenCalledWith('SaveSnap', { uri: 'content://screenshots/1' });
});

it('keeps existing OCR text through recognition failure and updates it on a retry', async () => {
  const store = storeForLibrary();
  mockRouteParams = { documentId: 'scan' };
  store.dispatch(addDocument({
    id: 'scan', title: 'Member card', category: 'ids', ocrText: 'Previously saved',
    pages: [{
      id: 'page', uri: 'file:///scanned-docs/card.jpg', rotation: 0, filter: 'original',
      addedAt: '2026-12-01T00:00:00.000Z',
    }],
  }));
  mockExtractPages.mockRejectedValueOnce(new Error('OCR engine unavailable'))
    .mockResolvedValueOnce('Updated member number');
  await render(<Provider store={store}><DocumentDetailScreen /></Provider>);
  await fireEvent.press(screen.getByText('Extract'));
  expect(mockToast).toHaveBeenLastCalledWith('OCR engine unavailable', 'error');
  expect(screen.getByText('Previously saved')).toBeTruthy();
  await fireEvent.press(screen.getByText('Extract'));
  expect(store.getState().documents.items[0].ocrText).toBe('Updated member number');
  await fireEvent.press(screen.getByLabelText('Copy extracted text'));
  expect(mockClipboard).toHaveBeenCalledWith('Updated member number');
  await fireEvent.press(screen.getByText('Delete'));
  await fireEvent.press(within(screen.getByTestId('Delete scanned document?')).getByText('Delete'));
  expect(store.getState().documents.items).toEqual([]);
  expect(mockPopTo).toHaveBeenCalledWith('ScannerList');
});

const markedScan = {
  layout: 'standard' as const,
  id: 'scan', title: 'Signed receipt', category: 'work' as const,
  createdAt: '2025-01-01', updatedAt: '2026-01-01', isFavorite: false,
  pages: [{
    id: 'page', uri: 'file:///scan.jpg', rotation: 0 as const, filter: 'original' as const,
    addedAt: '2025-01-01',
    annotations: [{ id: 'r', type: 'redact' as const, x: 0.1, y: 0.1, width: 0.3, height: 0.1 }],
  }],
};

it('keeps legacy OCR hidden when saving without reviewing the text', async () => {
  const store = storeForLibrary();
  mockRouteParams = { documentId: 'scan' };
  store.dispatch(hydrateDocuments({
    items: [{ ...markedScan, ocrText: 'SECRET987' }], engine: 'sqlite',
  }));
  await render(<Provider store={store}><ScanEditorScreen /></Provider>);
  await fireEvent.press(screen.getByText('Save'));
  expect(getSafeDocumentOcrText(store.getState().documents.items[0])).toBeUndefined();
});

it('discards OCR completed after a redaction was added', async () => {
  const store = storeForLibrary();
  mockRouteParams = { documentId: 'scan' };
  store.dispatch(addDocument({
    ...markedScan, pages: [{ ...markedScan.pages[0], annotations: [] }],
  }));
  let finish!: (text: string) => void;
  mockExtractPages.mockImplementation(() => new Promise<string>((resolve) => { finish = resolve; }));
  await render(<Provider store={store}><ScanEditorScreen /></Provider>);
  await fireEvent.press(screen.getByText('Edit text'));
  await fireEvent.press(screen.getByText('Markup'));
  await fireEvent.press(screen.getByText('Apply test redaction'));
  await act(async () => { finish('PREMASK987'); });
  await fireEvent.press(screen.getByText('Save'));
  const saved = store.getState().documents.items[0];
  expect(saved.pages[0].annotations?.[0].type).toBe('redact');
  expect(saved.ocrText).toBeUndefined();
});

it('hides a stale linked PDF and regenerates it even after it was starred', async () => {
  const store = storeForLibrary();
  store.dispatch(hydrateDocuments({ items: [markedScan], engine: 'sqlite' }));
  store.dispatch(addPdfFile({
    ...first, id: 'scan_pdf_scan', sourceScanUpdatedAt: '2025-01-01',
  }));
  store.dispatch(togglePdfFavorite('scan_pdf_scan'));
  mockExportScan.mockResolvedValue({ ...first, fileUri: 'file:///redacted.pdf' });
  await showLibrary(store);
  expect(screen.queryByText(first.title)).toBeNull();
  await fireEvent.press(screen.getByText('Signed receipt'));
  expect(mockExportScan).toHaveBeenCalledTimes(1);
  expect(store.getState().pdfFiles.items).toMatchObject([{
    fileUri: 'file:///redacted.pdf', sourceScanUpdatedAt: markedScan.updatedAt, isFavorite: true,
  }]);
});

it('does not open a legacy PDF when generating the current scan fails', async () => {
  const store = storeForLibrary();
  store.dispatch(hydrateDocuments({ items: [markedScan], engine: 'sqlite' }));
  store.dispatch(addPdfFile({ ...first, id: 'scan_pdf_scan' }));
  mockExportScan.mockRejectedValueOnce(new Error('No space'));
  await showLibrary(store);
  expect(screen.queryByText(first.title)).toBeNull();
  await fireEvent.press(screen.getByText('Signed receipt'));
  expect(mockExportScan).toHaveBeenCalledTimes(1);
  expect(mockNavigate).not.toHaveBeenCalled();
});

it.each([false, true])('requires explicit OCR review after typing (confirmed=%s)', async (confirmed) => {
  const store = storeForLibrary();
  mockRouteParams = { documentId: 'scan' };
  store.dispatch(hydrateDocuments({
    items: [{ ...markedScan, ocrText: 'Old draft' }], engine: 'sqlite',
  }));
  await render(<Provider store={store}><ScanEditorScreen /></Provider>);
  await fireEvent.changeText(screen.getByDisplayValue('Old draft'), 'Edited draft');
  if (confirmed) await fireEvent.press(screen.getByText('Confirm reviewed text'));
  await fireEvent.press(screen.getByText('Save'));
  expect(getSafeDocumentOcrText(store.getState().documents.items[0]))
    .toBe(confirmed ? 'Edited draft' : undefined);
});
