import { act, render } from '@testing-library/react-native';
import { createRef } from 'react';

import PdfJsCanvasViewer, { type PdfViewerHandle } from '../src/features/pdfreader/components/PdfJsCanvasViewer';
import { buildPdfViewerHtml } from '../src/features/pdfreader/components/pdfViewerHtml';

const mockInject = jest.fn();
let mockReceive: (event: { nativeEvent: { data: string } }) => void;

jest.mock('react-native-webview', () => ({
  WebView: require('react').forwardRef((props: {
    onMessage: typeof mockReceive;
  }, ref: React.Ref<{ injectJavaScript: typeof mockInject }>) => {
    require('react').useImperativeHandle(ref, () => ({ injectJavaScript: mockInject }));
    mockReceive = props.onMessage;
    return null;
  }),
}));

async function receive(message: unknown) {
  await act(async () => {
    mockReceive({ nativeEvent: { data: JSON.stringify(message) } });
  });
}

function sentCommands() {
  return mockInject.mock.calls.map(([script]) => JSON.parse(
    script.slice(script.indexOf('__(') + 3, script.lastIndexOf('); true;')),
  ));
}

beforeEach(() => mockInject.mockClear());

it('waits for the PDF engine, then loads the saved page and sends reader controls', async () => {
  const ref = createRef<PdfViewerHandle>();
  const props = { base64: 'first-pdf', initialPage: 4, theme: 'dark', viewMode: 'single', zoom: 1 } as const;
  const view = await render(<PdfJsCanvasViewer ref={ref} {...props} />);
  expect(mockInject).not.toHaveBeenCalled();

  await receive({ type: 'engineReady' });
  expect(sentCommands()).toEqual([
    { type: 'theme', theme: 'dark' },
    { type: 'viewMode', mode: 'single' },
    { type: 'load', base64: 'first-pdf', initialPage: 4 },
  ]);
  mockInject.mockClear();

  await view.rerender(<PdfJsCanvasViewer ref={ref} {...props} theme="sepia" zoom={1.2} initialPage={3} />);
  expect(sentCommands()).toEqual([{ type: 'theme', theme: 'sepia' }, { type: 'zoom', scale: 1.2 }]);
  await view.rerender(<PdfJsCanvasViewer ref={ref} {...props} theme="sepia" zoom={1.2} base64="second-pdf" />);
  expect(sentCommands().at(-1)).toEqual({ type: 'load', base64: 'second-pdf', initialPage: 4 });

  mockInject.mockClear();
  ref.current?.gotoPage(6);
  ref.current?.search('booking');
  ref.current?.searchNext();
  ref.current?.searchPrev();
  ref.current?.extractPageText(6);
  ref.current?.submitPassword('test-password');
  expect(sentCommands()).toEqual([
    { type: 'goto', page: 6 },
    { type: 'search', query: 'booking' },
    { type: 'searchNext' },
    { type: 'searchPrev' },
    { type: 'extractPageText', page: 6 },
    { type: 'password', password: 'test-password', initialPage: 4 },
  ]);
});

it('exposes page, zoom, search, password, and error messages from the renderer', async () => {
  const onLoaded = jest.fn();
  const onPageChanged = jest.fn();
  const onZoomChanged = jest.fn();
  const onSearchResult = jest.fn();
  const onPageText = jest.fn();
  const onPasswordRequired = jest.fn();
  const onError = jest.fn();
  await render(
    <PdfJsCanvasViewer
      base64="pdf" theme="light" viewMode="continuous" zoom={1}
      onLoaded={onLoaded} onPageChanged={onPageChanged} onZoomChanged={onZoomChanged} onSearchResult={onSearchResult}
      onPageText={onPageText} onPasswordRequired={onPasswordRequired} onError={onError}
    />,
  );
  await act(async () => { mockReceive({ nativeEvent: { data: 'malformed JSON' } }); });
  await receive(null);
  const outline = [{ title: 'Start', page: 2, depth: 0 }];
  await receive({ type: 'loaded', totalPages: 10, page: 2, outline, extractedPreview: 'Preview' });
  await receive({ type: 'pageChanged', page: 4, totalPages: 10 });
  await receive({ type: 'zoomChanged', scale: 4.75 });
  await receive({ type: 'zoomChanged', scale: 99 });
  await receive({ type: 'searchResult', totalMatches: 2, currentIndex: 1, pages: [3, 6] });
  await receive({ type: 'pageText', page: 3, text: 'Booking reference' });
  await receive({ type: 'passwordRequired', incorrect: true });
  await receive({ type: 'error', message: 'Invalid PDF' });
  expect(onLoaded).toHaveBeenCalledWith({ totalPages: 10, page: 2, outline, extractedPreview: 'Preview' });
  expect(onPageChanged).toHaveBeenCalledWith(4, 10);
  expect(onZoomChanged).toHaveBeenCalledTimes(1);
  expect(onZoomChanged).toHaveBeenCalledWith(4.75);
  expect(onSearchResult).toHaveBeenCalledWith({ totalMatches: 2, currentIndex: 1, pages: [3, 6] });
  expect(onPageText).toHaveBeenCalledWith(3, 'Booking reference');
  expect(onPasswordRequired).toHaveBeenCalledWith(true);
  expect(onError).toHaveBeenCalledWith('Invalid PDF');
});

it('includes pinch, double-tap, and desktop wheel zoom handlers in the viewer HTML', () => {
  const html = buildPdfViewerHtml();
  expect(html).toContain("viewer.addEventListener('touchstart'");
  expect(html).toContain("viewer.addEventListener('touchend'");
  expect(html).toContain("viewer.addEventListener('dblclick'");
  expect(html).toContain("viewer.addEventListener('wheel'");
  expect(html).toContain('function zoomAtPoint(x, y)');
  expect(html).toContain("post({ type: 'zoomChanged', scale: zoomScale })");
  expect(html).toContain('event.ctrlKey');
});

it('streams large PDFs to the viewer in chunks instead of one giant injected script', async () => {
  const chunkSize = 256 * 1024;
  const large = 'a'.repeat(chunkSize * 2 + 7);
  await render(
    <PdfJsCanvasViewer base64={large} initialPage={2} theme="light" viewMode="continuous" zoom={1} />,
  );
  await receive({ type: 'engineReady' });
  const commands = sentCommands();
  expect(commands.slice(0, 3)).toEqual([
    { type: 'theme', theme: 'light' },
    { type: 'viewMode', mode: 'continuous' },
    { type: 'loadBegin', totalLength: large.length, initialPage: 2 },
  ]);
  const chunkCommands = commands.filter((cmd) => cmd.type === 'loadChunk');
  expect(chunkCommands.length).toBe(3);
  expect(chunkCommands.map((cmd) => cmd.chunk).join('')).toBe(large);
  expect(commands.at(-1)).toEqual({ type: 'loadEnd', initialPage: 2 });
});

it('bundles the PDF.js engine and worker inline with no CDN dependency', () => {
  const html = buildPdfViewerHtml();
  expect(html).not.toContain('cdnjs.cloudflare.com');
  expect(html).not.toContain('cdn.jsdelivr.net');
  expect(html).toContain('window.pdfjsLib');
  expect(html).toContain('window.__PDFJS_WORKER_SOURCE__');
  expect(html).toContain('function bootEngine');
  expect(html).toContain("case 'loadChunk'");
});
