import { fireEvent, render, screen } from '@testing-library/react-native';

import { useState, type ReactNode } from 'react';

import PdfViewerScreen from '../src/features/pdfreader/screens/PdfViewerScreen';
import type { PdfReaderStackParamList } from '../src/features/pdfreader/navigation/types';
import type { SavedPdf } from '../src/features/pdfreader/types';

const mockSavedPdf = {
  id: 'saved-pdf',
  title: 'Receipt',
  fileName: 'receipt.pdf',
  fileSizeBytes: 100,
  fileUri: 'file:///pdf-library/receipt.pdf',
  lastPage: 3,
  pageCount: 4,
  bookmarks: [],
  annotations: [],
} as unknown as SavedPdf;
const mockState = { documents: { items: [] }, pdfFiles: { hydrated: true, items: [mockSavedPdf] }, settings: { savedSignatureSvg: null as string | null } };
let mockParams: PdfReaderStackParamList['PdfViewer'];
const mockNavigation = { setOptions: jest.fn(), replace: jest.fn(), goBack: jest.fn(), popTo: jest.fn() };
const mockGoto = jest.fn();
const mockSearch = jest.fn();
const mockPassword = jest.fn();
const mockExtract = jest.fn();
const mockToast = jest.fn();
const mockSplit = jest.fn();
const mockSign = jest.fn();
const mockCopy = jest.fn();
const mockShare = jest.fn();
const mockPrint = jest.fn();
const mockPersist = jest.fn();

function ViewerWithHeader() {
  const [header, setHeader] = useState<ReactNode>(null);
  mockNavigation.setOptions.mockImplementation(({ headerRight }: { headerRight: () => ReactNode }) => {
    setHeader(headerRight());
  });
  return <>{header}<PdfViewerScreen /></>;
}
const mockDispatch = jest.fn();
const mockRead = jest.fn(async (_uri: string) => 'JVBERg==');

jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: mockParams }),
  useNavigation: () => mockNavigation,
}));
jest.mock('@core/store/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) => selector(mockState),
}));
jest.mock('@core/components/ToastProvider', () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock('@core/components/BottomSheetModal', () => ({
  BottomSheetModal: ({ visible, children }: { visible: boolean; children: ReactNode }) =>
    visible ? children : null,
}));
jest.mock('@core/components/ui', () => ({
  AppButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    require('react').createElement(require('react-native').Text, { onPress: disabled ? undefined : onPress }, label),
  AppText: require('react-native').Text,
  Chip: ({ label, onPress }: { label: string; onPress: () => void }) =>
    require('react').createElement(require('react-native').Text, { onPress }, label),
  useBottomInset: () => 0,
}));
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('@core/theme', () => ({
  useTheme: () => ({ colors: {}, isDark: false }),
  radius: {},
  spacing: { sm: 8, md: 16, lg: 24, xs: 4 },
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('../src/features/scanner/components/SignaturePadModal', () => ({
  __esModule: true,
  default: ({ visible, onSaveSignature }: { visible: boolean; onSaveSignature: (svg: string) => void }) =>
    visible ? require('react').createElement(require('react-native').Text, {
      onPress: () => onSaveSignature('<svg>signature</svg>'),
    }, 'Use drawn signature') : null,
}));
jest.mock('../src/features/pdfreader/services/pdfFileService', () => ({
  persistExternalPdfUri: (uri: string) => mockPersist(uri),
  readPdfAsBase64: (uri: string) => mockRead(uri),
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
  extractPdfPageRange: (...args: unknown[]) => mockSplit(...args),
  signOrStampExistingPdf: (...args: unknown[]) => mockSign(...args),
  sharePdfFile: (...args: unknown[]) => mockShare(...args),
  printPdfFile: (...args: unknown[]) => mockPrint(...args),
}));
jest.mock('../src/features/pdfreader/components/PdfJsCanvasViewer', () => ({
  __esModule: true,
  default: require('react').forwardRef((
    { initialPage, onPasswordRequired, onSearchResult, onLoaded, onPageText, onPageChanged, onError }: {
      initialPage: number; onPasswordRequired: (bad: boolean) => void;
      onSearchResult: (input: { totalMatches: number; currentIndex: number }) => void;
      onLoaded: (input: { totalPages: number; page: number; outline: { title: string; page: number; depth: number }[] }) => void;
      onPageText: (page: number, text: string) => void;
      onPageChanged: (page: number, total: number) => void;
      onError: (message: string) => void;
    }, ref: React.Ref<unknown>,
  ) => {
    const React = require('react');
    const { Text } = require('react-native');
    React.useImperativeHandle(ref, () => ({
      gotoPage: mockGoto, search: mockSearch, submitPassword: mockPassword,
      extractPageText: mockExtract,
    }));
    return React.createElement(React.Fragment, null,
      React.createElement(Text, null, `PDF viewer on page ${initialPage}`),
      React.createElement(Text, { onPress: () => onPasswordRequired(false) }, 'Renderer needs password'),
      React.createElement(Text, { onPress: () => onSearchResult({ totalMatches: 2, currentIndex: 1 }) }, 'Renderer search results'),
      React.createElement(Text, { onPress: () => onLoaded({
        totalPages: 4, page: 3, outline: [{ title: 'Totals chapter', page: 4, depth: 1 }],
      }) }, 'Renderer loaded'),
      React.createElement(Text, { onPress: () => onPageText(3, 'Grand total') }, 'Renderer page text'),
      React.createElement(Text, { onPress: () => onPageChanged(2, 4) }, 'Renderer page changed'),
      React.createElement(Text, { onPress: () => onError('Malformed PDF') }, 'Renderer error'),
    );
  }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockState.settings.savedSignatureSvg = null;
  mockPersist.mockImplementation(async (uri) => ({ ...mockSavedPdf, id: undefined, fileUri: uri }));
});

it('opens the same library PDF again when Android supplies a new copy', async () => {
  mockParams = { uri: 'file:///pdf-library/open_1_receipt.pdf', name: 'receipt.pdf' };
  const view = await render(<PdfViewerScreen />);
  expect(await screen.findByText('PDF viewer on page 3')).toBeTruthy();

  mockParams = { uri: 'file:///pdf-library/open_2_receipt.pdf', name: 'receipt.pdf' };
  await view.rerender(<PdfViewerScreen />);

  expect(await screen.findByText('PDF viewer on page 3')).toBeTruthy();
  expect(mockRead.mock.calls).toEqual([[mockSavedPdf.fileUri], [mockSavedPdf.fileUri]]);
  expect(screen.queryByText('Opening PDF...')).toBeNull();
});

it('restores reading progress, jumps within the page range, zooms, and saves notes', async () => {
  mockParams = { pdfId: mockSavedPdf.id };
  await render(<ViewerWithHeader />);
  await fireEvent.press(await screen.findByText('Renderer loaded'));
  expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: 'pdfFiles/updatePdfMeta', payload: expect.objectContaining({ pageCount: 4, lastPage: 3 }),
  }));
  await fireEvent.press(screen.getByText('3 / 4'));
  await fireEvent.changeText(screen.getByPlaceholderText(/Enter page number/), '90');
  await fireEvent.press(screen.getByText('Jump'));
  expect(mockGoto).toHaveBeenCalledWith(4);
  await fireEvent.press(screen.getByText('magnify-plus-outline'));
  expect(screen.getByText('120%')).toBeTruthy();
  await fireEvent.press(screen.getByText('120%'));
  expect(screen.getByText('100%')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Notes and highlights'));
  await fireEvent.changeText(screen.getByPlaceholderText('Note'), 'Review this page');
  await fireEvent.press(screen.getByText('Save'));
  expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: 'pdfFiles/addPdfAnnotation',
    payload: expect.objectContaining({ id: mockSavedPdf.id, page: 4, text: 'Review this page' }),
  }));
});

it('submits a document password, sends search to the renderer, and saves a bookmark', async () => {
  mockParams = { pdfId: mockSavedPdf.id };
  await render(<ViewerWithHeader />);
  await fireEvent.press(await screen.findByText('Renderer needs password'));
  await fireEvent.changeText(screen.getByDisplayValue(''), 'test-password');
  await fireEvent.press(screen.getByText('Unlock'));
  expect(mockPassword).toHaveBeenCalledWith('test-password');

  await fireEvent.press(screen.getByLabelText('Search inside PDF'));
  await fireEvent.changeText(screen.getByPlaceholderText('Find text in PDF...'), 'receipt');
  await fireEvent.press(screen.getByText('Find'));
  expect(mockSearch).toHaveBeenCalledWith('receipt');
  await fireEvent.press(screen.getByText('Renderer search results'));
  expect(screen.getByText('1/2')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Bookmark page'));
  await fireEvent.changeText(screen.getByPlaceholderText('Bookmark label'), 'Total');
  await fireEvent.press(screen.getByText('Save'));
  expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: 'pdfFiles/addPdfBookmark', payload: { id: mockSavedPdf.id, page: 3, label: 'Total' },
  }));
});

it('extracts a valid range to a separate library file and opens it', async () => {
  mockParams = { pdfId: mockSavedPdf.id };
  mockSplit.mockResolvedValueOnce({
    title: 'Extract', fileName: 'extract.pdf', fileUri: 'file:///extract.pdf', pageCount: 2,
  });
  await render(<ViewerWithHeader />);
  await screen.findByText('PDF viewer on page 3');
  await fireEvent.press(screen.getByLabelText('Reading settings and PDF tools'));
  await fireEvent.press(screen.getByText('Split'));
  await fireEvent.changeText(screen.getByPlaceholderText(/Page range/), '2-3, 99');
  await fireEvent.changeText(screen.getByPlaceholderText('New PDF title (optional)'), 'Extract');
  await fireEvent.press(screen.getByText('Extract'));
  expect(mockSplit).toHaveBeenCalledWith(mockSavedPdf, [2, 3], 'Extract');
  expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: 'pdfFiles/addPdfFile', payload: expect.objectContaining({ title: 'Extract', pageCount: 2 }),
  }));
  expect(mockNavigation.replace).toHaveBeenCalledWith('PdfViewer', { pdfId: expect.any(String) });
});

it('shows an error instead of spinning on an empty PDF', async () => {
  mockParams = { pdfId: mockSavedPdf.id };
  mockRead.mockResolvedValueOnce('');
  await render(<PdfViewerScreen />);
  expect(await screen.findByText('This PDF file is empty.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Back to PDF Library'));
  expect(mockNavigation.popTo).toHaveBeenCalledWith('PdfLibrary');
});

it('navigates via the outline and uses extracted page text for copying and highlighting', async () => {
  mockParams = { pdfId: mockSavedPdf.id };
  await render(<ViewerWithHeader />);
  await fireEvent.press(await screen.findByText('Renderer loaded'));
  await fireEvent.press(screen.getByLabelText('Contents and bookmarks'));
  await fireEvent.press(screen.getByText('Totals chapter'));
  expect(mockGoto).toHaveBeenLastCalledWith(4);
  await fireEvent.press(screen.getByText('Renderer page changed'));
  expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: 'pdfFiles/updatePdfMeta', payload: expect.objectContaining({ lastPage: 2 }),
  }));

  await fireEvent.press(screen.getByLabelText('Reading settings and PDF tools'));
  await fireEvent.press(screen.getByText('Copy Text From Page 2'));
  await fireEvent.press(screen.getByText('Renderer page text'));
  expect(mockCopy).toHaveBeenCalledWith('Grand total');
  await fireEvent.press(screen.getByLabelText('Notes and highlights'));
  await fireEvent.press(screen.getByText('Extract'));
  await fireEvent.press(screen.getByText('Renderer page text'));
  expect(screen.getByDisplayValue('Grand total')).toBeTruthy();
  await fireEvent.press(screen.getByText('Save'));
  expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: 'pdfFiles/addPdfAnnotation',
    payload: expect.objectContaining({ kind: 'highlight', text: 'Grand total', page: 2 }),
  }));
});

it('reports viewer, share, print, and signing failures and lets the user retry signing', async () => {
  mockParams = { pdfId: mockSavedPdf.id };
  mockShare.mockRejectedValueOnce(new Error('Share unavailable'));
  mockPrint.mockRejectedValueOnce(new Error('Print unavailable'));
  mockSign.mockRejectedValueOnce(new Error('Signature could not be applied')).mockResolvedValueOnce({
    title: 'Receipt signed', fileUri: 'file:///receipt-signed.pdf', fileName: 'receipt-signed.pdf',
  });
  await render(<ViewerWithHeader />);
  await fireEvent.press(await screen.findByText('Renderer error'));
  expect(mockToast).toHaveBeenLastCalledWith('Malformed PDF', 'error');

  for (const [label, message] of [['Share', 'Share unavailable'], ['Print', 'Print unavailable']]) {
    await fireEvent.press(screen.getByLabelText('Reading settings and PDF tools'));
    await fireEvent.press(screen.getByText(label));
    expect(mockToast).toHaveBeenLastCalledWith(message, 'error');
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    await fireEvent.press(screen.getByLabelText('Reading settings and PDF tools'));
    await fireEvent.press(screen.getByText('Sign Page 3 (E-Signature)'));
    await fireEvent.press(screen.getByText('Use drawn signature'));
    if (attempt === 0) {
      expect(mockToast).toHaveBeenLastCalledWith('Signature could not be applied', 'error');
      expect(mockNavigation.replace).not.toHaveBeenCalled();
    }
  }
  expect(mockSign).toHaveBeenLastCalledWith(mockSavedPdf, { page1Based: 3, signatureSvg: '<svg>signature</svg>' });
  expect(mockNavigation.replace).toHaveBeenCalledWith('PdfViewer', { pdfId: expect.any(String) });
});

it('shows an external import failure and loads a subsequent request', async () => {
  mockParams = { uri: 'file:///failed.pdf' };
  mockPersist.mockRejectedValueOnce(new Error('Permission expired'));
  const view = await render(<PdfViewerScreen />);
  expect(await screen.findByText('Permission expired')).toBeTruthy();
  mockParams = { uri: 'file:///reopened.pdf' };
  await view.rerender(<PdfViewerScreen />);
  expect(await screen.findByText('PDF viewer on page 3')).toBeTruthy();
});
