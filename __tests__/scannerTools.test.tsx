import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PanResponder, type GestureResponderEvent, type PanResponderGestureState } from 'react-native';

import ExportPdfSheet from '../src/features/scanner/components/ExportPdfSheet';
import PageMarkupModal from '../src/features/scanner/components/PageMarkupModal';
import SignaturePadModal from '../src/features/scanner/components/SignaturePadModal';
import type { ScannedDocument } from '../src/features/scanner/types';

const mockShareImage = jest.fn();
const mockSaveImages = jest.fn();
const mockWord = jest.fn();
const mockToast = jest.fn();

jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('@core/theme', () => ({
  useTheme: () => ({ colors: {} }), fonts: {},
  radius: { md: 10, lg: 16, pill: 30 }, spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
}));
jest.mock('@core/components/ToastProvider', () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock('@core/components/BottomSheetModal', () => ({
  BottomSheetModal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? children : null,
}));
jest.mock('../src/features/scanner/services/imageExportService', () => ({
  exportPageAsImage: (...args: unknown[]) => mockShareImage(...args),
  saveDocumentImagesToGallery: (...args: unknown[]) => mockSaveImages(...args),
}));
jest.mock('../src/features/scanner/services/docxExportService', () => ({
  exportDocumentAsDocx: (...args: unknown[]) => mockWord(...args),
}));

const page = {
  id: 'page', uri: 'file:///scanned-docs/page.jpg', rotation: 0 as const, filter: 'original' as const,
  addedAt: '2026-12-01T00:00:00.000Z',
};
const scan: ScannedDocument = {
  id: 'doc', title: 'Example form', category: 'work', layout: 'standard',
  pages: [page, { ...page, id: 'second' }], isFavorite: false,
  createdAt: page.addedAt, updatedAt: page.addedAt,
};

const touch = (locationX: number, locationY: number) =>
  ({ nativeEvent: { locationX, locationY } }) as GestureResponderEvent;
const gestureState = {} as PanResponderGestureState;

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

it('passes layout, page numbering, a custom stamp, and a password to PDF export', async () => {
  const onExport = jest.fn();
  await render(<ExportPdfSheet visible doc={scan} onClose={jest.fn()} onExport={onExport} />);
  await fireEvent.press(screen.getByText('Letter'));
  await fireEvent.press(screen.getByText('ID Card 2-in-1'));
  await fireEvent.press(screen.getByText('Page #'));
  await fireEvent.press(screen.getByText('Custom'));
  await fireEvent.changeText(screen.getByPlaceholderText('Stamp text'), ' Internal ');
  await fireEvent.press(screen.getByText('Lock PDF'));
  await fireEvent.press(screen.getByText('Generate & Share PDF'));
  expect(onExport).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByPlaceholderText('PDF password'), ' test-password ');
  await fireEvent.press(screen.getByText('Generate Password-Protected PDF'));
  expect(onExport).toHaveBeenCalledWith('medium', 'idCard', {
    pageSize: 'letter', showPageNumbers: true, watermarkText: 'Internal', password: 'test-password',
  });
});

it('shares the selected scan page, saves all pages, and offers a Word export', async () => {
  const onClose = jest.fn();
  mockSaveImages.mockResolvedValueOnce(2);
  await render(<ExportPdfSheet visible doc={scan} onClose={onClose} onExport={jest.fn()} />);
  await fireEvent.press(screen.getByText('PNG'));
  await fireEvent.press(screen.getByText('Page 2'));
  await fireEvent.press(screen.getByText('Share Page 2 as PNG'));
  expect(mockShareImage).toHaveBeenCalledWith(scan.title, scan.pages[1], 1, { format: 'png', quality: 'medium' });
  await fireEvent.press(screen.getByText('Save All 2 Pages to Gallery (PNG)'));
  expect(mockSaveImages).toHaveBeenCalledWith(scan, { format: 'png', quality: 'medium', pageIndex: undefined });
  await fireEvent.press(screen.getByText('Word (.docx)'));
  await fireEvent.press(screen.getByText('Generate & Share Word (.docx)'));
  expect(mockWord).toHaveBeenCalledWith(scan);
  expect(onClose).toHaveBeenCalledTimes(3);
});

it('reports a failed export and lets the user retry', async () => {
  const onClose = jest.fn();
  mockWord.mockRejectedValueOnce(new Error('Share unavailable')).mockResolvedValueOnce(undefined);
  await render(<ExportPdfSheet visible doc={scan} onClose={onClose} onExport={jest.fn()} />);
  await fireEvent.press(screen.getByText('Word (.docx)'));
  await fireEvent.press(screen.getByText('Generate & Share Word (.docx)'));
  expect(mockToast).toHaveBeenCalledWith('Share unavailable', 'error');
  expect(onClose).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Generate & Share Word (.docx)'));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('stores a normalized redaction rectangle and clamps a signature stamp inside the page', async () => {
  const responders = jest.spyOn(PanResponder, 'create');
  const onApplyAnnotations = jest.fn();
  const onClose = jest.fn();
  const signature = '<svg viewBox="0 0 320 170"><path d="M 10 10 L 20 30" stroke="#123456"/></svg>';
  await render(<PageMarkupModal visible page={page} savedSignatureSvg={signature}
    onSaveSignatureTemplate={jest.fn()} onClose={onClose} onApplyAnnotations={onApplyAnnotations} />);
  const canvas = responders.mock.calls[0][0];
  await act(async () => { canvas.onPanResponderGrant?.(touch(30, 36), gestureState); });
  await act(async () => { canvas.onPanResponderMove?.(touch(90, 108), gestureState); });
  await act(async () => { canvas.onPanResponderRelease?.(touch(90, 108), gestureState); });
  await fireEvent.press(screen.getByText('Stamp Signature'));
  await fireEvent.press(screen.getByText('Small'));
  await act(async () => { canvas.onPanResponderGrant?.(touch(305, 365), gestureState); });
  await fireEvent.press(screen.getByText('Apply Markup (2)'));
  const [redaction, stamp] = onApplyAnnotations.mock.calls[0][0];
  expect(redaction).toMatchObject({ type: 'redact', x: 0.1, y: 0.1 });
  expect(redaction.width).toBeCloseTo(0.2);
  expect(redaction.height).toBeCloseTo(0.2);
  expect(stamp).toMatchObject({ type: 'signature', x: 0.76, y: 0.89, svgMarkup: signature });
  expect(onClose).toHaveBeenCalled();
});

it('exports a drawn signature as SVG and clears the signature pad after saving', async () => {
  const responders = jest.spyOn(PanResponder, 'create');
  const save = jest.fn();
  await render(<SignaturePadModal visible onClose={jest.fn()} onSaveSignature={save} />);
  await fireEvent.press(screen.getByText('Save & Use Signature'));
  expect(save).not.toHaveBeenCalled();
  const pad = responders.mock.calls[0][0];
  await fireEvent.press(screen.getByText('Navy'));
  await act(async () => { pad.onPanResponderGrant?.(touch(10, 10), gestureState); });
  await act(async () => { pad.onPanResponderMove?.(touch(45, 38), gestureState); });
  await fireEvent.press(screen.getByText('Save & Use Signature'));
  expect(save).toHaveBeenCalledWith(expect.stringMatching(/viewBox="0 0 320 170".*stroke="#1E3A5F"/s));
  expect(screen.getByText('Sign here with your finger or mouse')).toBeTruthy();
});
