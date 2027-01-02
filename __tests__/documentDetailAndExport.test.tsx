import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Share } from 'react-native';
import { Provider } from 'react-redux';

import settings from '../src/core/store/settingsSlice';
import pdfFiles from '../src/features/pdfreader/store/pdfFilesSlice';
import DocumentDetailScreen from '../src/features/scanner/screens/DocumentDetailScreen';
import documents, { addDocument } from '../src/features/scanner/store/documentsSlice';

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockPopTo = jest.fn();
const mockParentNavigate = jest.fn();
const mockToast = jest.fn();
const mockClipboard = jest.fn(async (..._args: unknown[]) => undefined);
const mockExtractOcr = jest.fn();
const mockExportPdf = jest.fn();
const mockSaveToPdfReader = jest.fn();
const mockExportPageImage = jest.fn();
const mockSaveGallery = jest.fn();
let mockDocId = 'doc-1';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    replace: mockReplace,
    popTo: mockPopTo,
    getParent: () => ({ navigate: mockParentNavigate }),
  }),
  useRoute: () => ({ params: { documentId: mockDocId } }),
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
    },
    isDark: false,
  }),
  spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
  radius: { sm: 6, md: 10, lg: 16, pill: 30 },
}));
jest.mock('@core/components/BottomSheetModal', () => {
  const React = require('react');
  const { View, Text, Pressable } = require('react-native');
  return {
    BottomSheetModal: ({
      visible,
      title,
      children,
    }: {
      visible: boolean;
      title: string;
      children: React.ReactNode;
    }) => (visible ? React.createElement(View, { testID: title }, React.createElement(Text, null, title), children) : null),
    ConfirmSheet: ({
      visible,
      title,
      confirmLabel,
      onConfirm,
    }: {
      visible: boolean;
      title: string;
      confirmLabel: string;
      onConfirm: () => void;
    }) =>
      visible
        ? React.createElement(
            View,
            { testID: title },
            React.createElement(Pressable, { onPress: onConfirm }, React.createElement(Text, null, confirmLabel)),
          )
        : null,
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
    IconBadge: ({ icon }: { icon: string }) => React.createElement(Text, null, icon),
    SectionHeader: ({ title }: { title: string }) => React.createElement(Text, null, title),
    useBottomInset: () => 0,
  };
});
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('expo-clipboard', () => ({
  setStringAsync: (...args: unknown[]) => mockClipboard(...args),
}));
jest.mock('@core/components/ImageLightboxModal', () => ({ ImageLightboxModal: () => null }));
jest.mock('@core/components/ZoomablePreview', () => ({
  ZoomablePreview: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../src/features/scanner/components/PagePreviewImage', () => () => null);
jest.mock('../src/features/scanner/components/ExportPdfSheet', () => ({
  __esModule: true,
  default: ({ visible, onExport }: { visible: boolean; onExport: (q: string, l: string) => void }) =>
    visible
      ? require('react').createElement(
          require('react-native').Pressable,
          { onPress: () => onExport('high', 'standard') },
          require('react').createElement(require('react-native').Text, null, 'Trigger Export PDF'),
        )
      : null,
}));
jest.mock('../src/features/scanner/services/ocrService', () => ({
  extractTextFromPages: (...args: unknown[]) => mockExtractOcr(...args),
}));
jest.mock('../src/features/scanner/services/pdfExportService', () => ({
  exportDocumentAsPdf: (...args: unknown[]) => mockExportPdf(...args),
  saveScannedDocToPdfReader: (...args: unknown[]) => mockSaveToPdfReader(...args),
}));
jest.mock('../src/features/scanner/services/imageExportService', () => ({
  exportPageAsImage: (...args: unknown[]) => mockExportPageImage(...args),
  saveDocumentImagesToGallery: (...args: unknown[]) => mockSaveGallery(...args),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockDocId = 'doc-1';
  mockExportPdf.mockResolvedValue(undefined);
  mockExportPageImage.mockResolvedValue(undefined);
  mockSaveGallery.mockResolvedValue(undefined);
  mockSaveToPdfReader.mockResolvedValue({
    title: 'Receipt',
    fileName: 'Receipt.pdf',
    fileUri: 'file:///pdf-library/Receipt.pdf',
    fileSizeBytes: 500,
    pageCount: 1,
    category: 'bills',
  });
});

describe('DocumentDetailScreen actions', () => {
  it('supports rename, duplicate, copy page, OCR extract/copy/share, gallery/image/PDF export, and delete', async () => {
    const store = configureStore({
      reducer: { documents, pdfFiles, settings },
    });
    store.dispatch(
      addDocument({
        id: 'doc-1',
        title: 'Electricity Bill',
        category: 'bills',
        layout: 'idCard',
        pages: [
          {
            id: 'p1',
            uri: 'file:///scanned-docs/p1.jpg',
            rotation: 0,
            filter: 'original',
            addedAt: '2027-01-02T00:00:00.000Z',
          },
        ],
      }),
    );

    const shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);

    await render(
      <Provider store={store}>
        <DocumentDetailScreen />
      </Provider>,
    );

    // 1. Rename (empty validation + valid rename)
    await fireEvent.press(screen.getByText('Rename'));
    const renameInput = screen.getByDisplayValue('Electricity Bill');
    await fireEvent.changeText(renameInput, '   ');
    await fireEvent.press(screen.getByText('Save'));
    expect(mockToast).toHaveBeenCalledWith('Enter a document name', 'error');
    await fireEvent.changeText(renameInput, 'Power Bill Jan');
    await fireEvent.press(screen.getByText('Save'));
    expect(store.getState().documents.items[0].title).toBe('Power Bill Jan');

    // 2. Duplicate document
    await fireEvent.press(screen.getByText('Duplicate'));
    expect(store.getState().documents.items).toHaveLength(2);
    expect(mockReplace).toHaveBeenCalledWith('DocumentDetail', { documentId: expect.any(String) });

    // 3. Copy page
    await fireEvent.press(screen.getByText('Copy'));
    expect(store.getState().documents.copiedPage?.uri).toBe('file:///scanned-docs/p1.jpg');

    // 4. Quick Share JPG & Gallery Save (success + failure)
    await fireEvent.press(screen.getByText('Share'));
    expect(mockExportPageImage).toHaveBeenCalled();
    mockExportPageImage.mockRejectedValueOnce(new Error('Share failed'));
    await fireEvent.press(screen.getByText('Share'));
    expect(mockToast).toHaveBeenCalledWith('Share failed', 'error');

    await fireEvent.press(screen.getByText('Gallery'));
    expect(mockSaveGallery).toHaveBeenCalled();
    mockSaveGallery.mockRejectedValueOnce(new Error('Gallery denied'));
    await fireEvent.press(screen.getByText('Gallery'));
    expect(mockToast).toHaveBeenCalledWith('Gallery denied', 'error');

    // 5. Extract OCR -> Copy OCR -> Share OCR -> Empty OCR clears old text
    mockExtractOcr.mockResolvedValueOnce('Amount due: $42');
    await fireEvent.press(screen.getByText('Extract'));
    expect(store.getState().documents.items[0].ocrText).toBe('Amount due: $42');

    await fireEvent.press(screen.getByLabelText('Copy extracted text'));
    expect(mockClipboard).toHaveBeenCalledWith('Amount due: $42');

    await fireEvent.press(screen.getByLabelText('Share extracted text'));
    expect(shareSpy).toHaveBeenCalledWith({ title: 'Power Bill Jan', message: 'Amount due: $42' });

    mockExtractOcr.mockResolvedValueOnce('');
    await fireEvent.press(screen.getByLabelText('Extract'));
    expect(store.getState().documents.items[0].ocrText).toBeUndefined();

    // 6. Export PDF via ExportPdfSheet + Favorite + Edit
    await fireEvent.press(screen.getByLabelText('Add favorite'));
    await fireEvent.press(screen.getByLabelText('Edit'));
    expect(mockNavigate).toHaveBeenCalledWith('ScanEditor', { documentId: 'doc-1' });
    await fireEvent.press(screen.getByText('Export'));
    await fireEvent.press(screen.getByText('Trigger Export PDF'));
    expect(mockExportPdf).toHaveBeenCalled();

    // 7. Open in PDF Reader
    await fireEvent.press(screen.getByLabelText('PDF Reader'));
    await waitFor(() => expect(mockSaveToPdfReader).toHaveBeenCalled());
    await waitFor(() =>
      expect(mockParentNavigate).toHaveBeenCalledWith('PdfReader', expect.any(Object)),
    );

    // 8. Delete confirmation
    await fireEvent.press(screen.getByLabelText('Delete'));
    const deleteBtns = screen.getAllByText('Delete');
    await fireEvent.press(deleteBtns[deleteBtns.length - 1]);
    expect(mockPopTo).toHaveBeenCalledWith('ScannerList');

    shareSpy.mockRestore();
  });
});
