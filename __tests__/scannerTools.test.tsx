import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PanResponder, type GestureResponderEvent, type PanResponderGestureState } from 'react-native';

import ExportPdfSheet from '../src/features/scanner/components/ExportPdfSheet';
import PageMarkupModal from '../src/features/scanner/components/PageMarkupModal';
import SignaturePadModal from '../src/features/scanner/components/SignaturePadModal';
import type { ScannedDocument } from '../src/features/scanner/types';
import { buildPdfHtml } from '../src/features/scanner/utils/docUtils';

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
const pinchTouch = (
  a: [number, number],
  b: [number, number],
) => ({
  nativeEvent: {
    locationX: (a[0] + b[0]) / 2,
    locationY: (a[1] + b[1]) / 2,
    touches: [
      { locationX: a[0], locationY: a[1] },
      { locationX: b[0], locationY: b[1] },
    ],
  },
}) as unknown as GestureResponderEvent;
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
  await fireEvent.press(screen.getByText('Lock'));
  await fireEvent.press(screen.getByText('Export'));
  expect(onExport).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByPlaceholderText('PDF password'), ' test-password ');
  await fireEvent.press(screen.getByText('Export'));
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
  await fireEvent.press(screen.getByText('Share'));
  expect(mockShareImage).toHaveBeenCalledWith(scan.title, scan.pages[1], 1, { format: 'png', quality: 'medium' });
  await fireEvent.press(screen.getByText('Gallery'));
  expect(mockSaveImages).toHaveBeenCalledWith(scan, { format: 'png', quality: 'medium', pageIndex: undefined });
  await fireEvent.press(screen.getByText('Word'));
  await fireEvent.press(screen.getByText('Export'));
  expect(mockWord).toHaveBeenCalledWith(scan);
  expect(onClose).toHaveBeenCalledTimes(3);
});

it('reports a failed export and lets the user retry', async () => {
  const onClose = jest.fn();
  mockWord.mockRejectedValueOnce(new Error('Share unavailable')).mockResolvedValueOnce(undefined);
  await render(<ExportPdfSheet visible doc={scan} onClose={onClose} onExport={jest.fn()} />);
  await fireEvent.press(screen.getByText('Word'));
  await fireEvent.press(screen.getByText('Export'));
  expect(mockToast).toHaveBeenCalledWith('Share unavailable', 'error');
  expect(onClose).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Export'));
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
  await fireEvent.press(screen.getByText('Sign'));
  await fireEvent.press(screen.getByText('Small'));
  await act(async () => { canvas.onPanResponderGrant?.(touch(305, 365), gestureState); });
  await act(async () => { canvas.onPanResponderRelease?.(touch(305, 365), gestureState); });
  await fireEvent.press(screen.getByText('Apply (2)'));
  const [redaction, stamp] = onApplyAnnotations.mock.calls[0][0];
  expect(redaction).toMatchObject({ type: 'redact', x: 0.1, y: 0.1 });
  expect(redaction.width).toBeCloseTo(0.2);
  expect(redaction.height).toBeCloseTo(0.2);
  expect(stamp).toMatchObject({ type: 'signature', x: 0.76, y: 0.89, svgMarkup: signature });
  expect(onClose).toHaveBeenCalled();
});

it('pinch-zooms and two-finger pans the markup canvas without stamping, mapping redactions back to page coordinates', async () => {
  const responders = jest.spyOn(PanResponder, 'create');
  const onApplyAnnotations = jest.fn();
  const signature = '<svg viewBox="0 0 320 170"><path d="M 10 10 L 20 30" stroke="#123456"/></svg>';
  await render(<PageMarkupModal visible page={page} savedSignatureSvg={signature}
    onSaveSignatureTemplate={jest.fn()} onClose={jest.fn()} onApplyAnnotations={onApplyAnnotations} />);
  const canvas = responders.mock.calls[0][0];
  await fireEvent.press(screen.getByText('Sign'));

  // Pinch out from 100px to 200px separation => 2x zoom around canvas centre.
  await act(async () => {
    canvas.onPanResponderGrant?.(pinchTouch([100, 180], [200, 180]), gestureState);
    canvas.onPanResponderMove?.(pinchTouch([50, 180], [250, 180]), gestureState);
    canvas.onPanResponderRelease?.(pinchTouch([50, 180], [250, 180]), gestureState);
  });
  expect(screen.getByText('200%')).toBeTruthy();
  expect(screen.getByText('Apply (0)')).toBeTruthy();

  // Two-finger drag of the same span pans the zoomed canvas 30px right.
  await act(async () => {
    canvas.onPanResponderGrant?.(pinchTouch([50, 180], [250, 180]), gestureState);
    canvas.onPanResponderMove?.(pinchTouch([80, 180], [280, 180]), gestureState);
    canvas.onPanResponderRelease?.(pinchTouch([80, 180], [280, 180]), gestureState);
  });
  expect(screen.getByText('Apply (0)')).toBeTruthy();

  await fireEvent.press(screen.getByText('Redact'));
  await act(async () => {
    canvas.onPanResponderGrant?.(touch(180, 180), gestureState);
    canvas.onPanResponderMove?.(touch(240, 216), gestureState);
    canvas.onPanResponderRelease?.(touch(240, 216), gestureState);
  });
  await fireEvent.press(screen.getByText('Apply (1)'));
  const [redaction] = onApplyAnnotations.mock.calls[0][0];
  expect(redaction).toMatchObject({ type: 'redact', x: 0.5, y: 0.5 });
  expect(redaction.width).toBeCloseTo(0.1);
  expect(redaction.height).toBeCloseTo(0.05);
});

it('exports a drawn signature as SVG and clears the signature pad after saving', async () => {
  const responders = jest.spyOn(PanResponder, 'create');
  const save = jest.fn();
  await render(<SignaturePadModal visible onClose={jest.fn()} onSaveSignature={save} />);
  await fireEvent.press(screen.getByText('Save'));
  expect(save).not.toHaveBeenCalled();
  const pad = responders.mock.calls[0][0];
  await fireEvent.press(screen.getByText('Navy'));
  await act(async () => { pad.onPanResponderGrant?.(touch(10, 10), gestureState); });
  await act(async () => { pad.onPanResponderMove?.(touch(45, 38), gestureState); });
  await fireEvent.press(screen.getByText('Save'));
  expect(save).toHaveBeenCalledWith(expect.stringMatching(/viewBox="0 0 320 170".*stroke="#1E3A5F"/s));
  expect(screen.getByText('Sign here with your finger or mouse')).toBeTruthy();
});

it('supports whiteout and highlight markup boxes and bakes them into PDF HTML', async () => {
  const responders = jest.spyOn(PanResponder, 'create');
  const onApplyAnnotations = jest.fn();
  await render(
    <PageMarkupModal
      visible
      page={page}
      savedSignatureSvg={null}
      onSaveSignatureTemplate={jest.fn()}
      onClose={jest.fn()}
      onApplyAnnotations={onApplyAnnotations}
    />,
  );
  const canvas = responders.mock.calls[0][0];

  await fireEvent.press(screen.getByText('Whiteout'));
  await act(async () => {
    canvas.onPanResponderGrant?.(touch(30, 36), gestureState);
    canvas.onPanResponderMove?.(touch(120, 72), gestureState);
    canvas.onPanResponderRelease?.(touch(120, 72), gestureState);
  });

  await fireEvent.press(screen.getByText('Highlight'));
  await act(async () => {
    canvas.onPanResponderGrant?.(touch(60, 144), gestureState);
    canvas.onPanResponderMove?.(touch(210, 180), gestureState);
    canvas.onPanResponderRelease?.(touch(210, 180), gestureState);
  });

  await fireEvent.press(screen.getByText('Apply (2)'));
  const annotations = onApplyAnnotations.mock.calls[0][0];
  expect(annotations[0]).toMatchObject({ type: 'whiteout', x: 0.1, y: 0.1 });
  expect(annotations[1]).toMatchObject({ type: 'highlight', x: 0.2, y: 0.4 });

  const html = buildPdfHtml(scan, [
    { page: { ...page, annotations }, dataUri: 'data:image/jpeg;base64,AAA' },
  ]);
  expect(html).toContain('background:#ffffff');
  expect(html).toContain('background:rgba(250,204,21,0.38)');
});
