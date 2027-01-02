import { PDFDocument, PDFName } from '@cantoo/pdf-lib';

import { exportDocumentAsDocx } from '../src/features/scanner/services/docxExportService';
import { exportPageAsImage, saveDocumentImagesToGallery } from '../src/features/scanner/services/imageExportService';
import { exportDocumentAsPdf, saveScannedDocToPdfReader } from '../src/features/scanner/services/pdfExportService';
import { PDF_QUALITY_PRESETS, type ScannedDocument } from '../src/features/scanner/types';

import { addPdfFile, default as reducer } from '../src/features/pdfreader/store/pdfFilesSlice';
import {
  extractPdfPageRange, mergePdfDocuments, persistExternalPdfUri, pickPdfDocuments,
  printPdfFile, readPdfAsBase64, sharePdfFile, signOrStampExistingPdf,
} from '../src/features/pdfreader/services/pdfFileService';

function savedPdf(fileUri: string) {
  return reducer(undefined, addPdfFile({
    id: 'pdf', title: 'Guide', category: 'work', fileName: 'Guide.pdf',
    fileUri, fileSizeBytes: 100,
  })).items[0];
}

const mockGetDocument = jest.fn();
const mockShare = jest.fn();
const mockPrint = jest.fn();
const mockPrintToFile = jest.fn();
const mockManipulate = jest.fn();
const mockMediaPermission = jest.fn();
const mockSaveToGallery = jest.fn();
const mockCanShare = jest.fn();
const mockFiles = new Map<string, Uint8Array>();
const mockDirectories = new Set<string>();
let mockPlatform = 'web';

jest.mock('react-native', () => ({ Platform: { get OS() { return mockPlatform; } } }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (...args: unknown[]) => mockGetDocument(...args) }));
jest.mock('expo-sharing', () => ({
  shareAsync: (...args: unknown[]) => mockShare(...args),
  isAvailableAsync: () => mockCanShare(),
}));
jest.mock('expo-print', () => ({
  printAsync: (...args: unknown[]) => mockPrint(...args),
  printToFileAsync: (...args: unknown[]) => mockPrintToFile(...args),
}));
jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: (...args: unknown[]) => mockManipulate(...args),
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));
jest.mock('expo-media-library/legacy', () => ({
  requestPermissionsAsync: (...args: unknown[]) => mockMediaPermission(...args),
  saveToLibraryAsync: (...args: unknown[]) => mockSaveToGallery(...args),
}));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'file:///documents', cache: 'file:///cache' },
  Directory: class {
    uri: string;
    constructor(root: string, folder: string) { this.uri = `${root}/${folder}`; }
    get exists() { return mockDirectories.has(this.uri); }
    create() { mockDirectories.add(this.uri); }
  },
  File: class {
    uri: string;
    constructor(parent: string | { uri: string }, filename?: string) {
      const root = typeof parent === 'string' ? parent : parent.uri;
      this.uri = filename ? `${root}/${filename}` : root;
    }
    get exists() { return mockFiles.has(this.uri); }
    get size() { return mockFiles.get(this.uri)?.length; }
    async base64() {
      const data = mockFiles.get(this.uri);
      if (!data) throw new Error('Missing file');
      return Buffer.from(data).toString('base64');
    }
    create() { mockFiles.set(this.uri, new Uint8Array()); }
    delete() { mockFiles.delete(this.uri); }
    write(bytes: Uint8Array) { mockFiles.set(this.uri, bytes); }
    copy(destination: { uri: string }) {
      const data = mockFiles.get(this.uri);
      if (!data) throw new Error('Missing file');
      mockFiles.set(destination.uri, data.slice());
    }
  },
}));

async function createPages(...widths: number[]) {
  const doc = await PDFDocument.create();
  for (const width of widths) doc.addPage([width, 600]);
  return doc;
}

async function pagesIn(uri: string) {
  const contents = await readPdfAsBase64(uri);
  const doc = await PDFDocument.load(new Uint8Array(Buffer.from(contents, 'base64')));
  return doc.getPages();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockDirectories.clear();
  mockPlatform = 'web';
  mockCanShare.mockResolvedValue(true);
});

it('merges real PDFs in input order and extracts specified pages in requested order', async () => {
  const first = await createPages(200, 300);
  const second = await createPages(400);
  const input = savedPdf(await first.saveAsBase64({ dataUri: true }));
  const other = savedPdf(await second.saveAsBase64({ dataUri: true }));
  const merged = await mergePdfDocuments([input, other], 'Combined / Statement');
  expect(merged).toMatchObject({ pageCount: 3, fileName: 'Combined_Statement.pdf' });
  expect((await pagesIn(merged.fileUri)).map((page) => page.getWidth())).toEqual([200, 300, 400]);

  const extracted = await extractPdfPageRange({ ...input, ...merged }, [3, 1, 99], '');
  expect(extracted.title).toBe('Combined / Statement (Extracted)');
  expect((await pagesIn(extracted.fileUri)).map((page) => page.getWidth())).toEqual([400, 200]);
  await expect(mergePdfDocuments([input], '')).rejects.toThrow('at least 2 PDFs');
  await expect(extractPdfPageRange(input, [], '')).rejects.toThrow('at least one');
  await expect(extractPdfPageRange(input, [99], '')).rejects.toThrow('No valid pages');
});

it('adds a vector signature and watermark to the output PDF', async () => {
  const document = await createPages(400, 500);
  const input = savedPdf(await document.saveAsBase64({ dataUri: true }));
  const out = await signOrStampExistingPdf(input, {
    page1Based: 2, stampText: ' Internal ',
    signatureSvg: '<svg viewBox="0 0 320 160"><path d="M 10 10 L 90 40" stroke="#123456"/></svg>',
  });
  const [first, second] = await pagesIn(out.fileUri);
  expect(out).toMatchObject({ pageCount: 2, title: 'Guide (Signed)' });
  expect(first.node.get(PDFName.of('Contents'))).toBeDefined();
  expect(second.node.get(PDFName.of('Contents'))).toBeDefined();
});

it('identifies a web PDF from its bytes and handles invalid content without crashing', async () => {
  const doc = await createPages(230, 240);
  const fileUri = await doc.saveAsBase64({ dataUri: true });
  const imported = await persistExternalPdfUri(fileUri, ' Rent Receipt!.pdf ');
  expect(imported).toMatchObject({ fileUri, fileName: 'Rent_Receipt.pdf', pageCount: 2 });
  await expect(persistExternalPdfUri('data:application/pdf;base64,eA==', 'Invalid.pdf'))
    .resolves.toMatchObject({ pageCount: 0 });
});

it('imports Android files into the library, preserves existing library URIs, and shares a named cache copy', async () => {
  mockPlatform = 'android';
  const document = await createPages(250);
  const bytes = await document.save();
  const source = 'file:///external/Tax%20Receipt.pdf';
  mockFiles.set(source, bytes);
  mockGetDocument.mockResolvedValueOnce({ canceled: true, assets: null });
  await expect(pickPdfDocuments()).resolves.toEqual([]);
  mockGetDocument.mockResolvedValueOnce({
    canceled: false, assets: [{ uri: source, name: 'Tax Receipt.pdf', size: bytes.length }],
  });
  const [imported] = await pickPdfDocuments();
  expect(imported).toMatchObject({ fileName: 'Tax_Receipt.pdf', pageCount: 1, fileSizeBytes: bytes.length });
  expect(imported.fileUri).toMatch(/^file:\/\/\/documents\/pdf-library\//);
  expect(mockFiles.get(imported.fileUri)).toEqual(bytes);
  await expect(persistExternalPdfUri(imported.fileUri, imported.fileName)).resolves.toMatchObject({
    fileUri: imported.fileUri, pageCount: 1,
  });
  const pdf = { ...savedPdf(imported.fileUri), ...imported };
  mockFiles.set('file:///cache/Tax_Receipt.pdf', new Uint8Array([5]));
  await sharePdfFile(pdf);
  expect(mockFiles.get('file:///cache/Tax_Receipt.pdf')).toEqual(bytes);
  expect(mockShare).toHaveBeenCalledWith('file:///cache/Tax_Receipt.pdf', expect.objectContaining({
    mimeType: 'application/pdf',
  }));
  await printPdfFile(pdf);
  expect(mockPrint).toHaveBeenCalledWith({ uri: imported.fileUri });
  mockCanShare.mockResolvedValueOnce(false);
  await expect(sharePdfFile(pdf)).rejects.toThrow('Sharing is not available');

  const output = await extractPdfPageRange(pdf, [1], 'Page');
  expect(output.fileUri).toMatch(/^file:\/\/\/documents\/pdf-library\//);
  expect((await pagesIn(output.fileUri))[0].getWidth()).toBe(250);
});

it('rejects a failed Android import instead of returning a temporary picker URI', async () => {
  mockPlatform = 'android';
  const uri = 'file:///external/Missing%20File.pdf';
  mockGetDocument.mockResolvedValueOnce({ canceled: false, assets: [{ uri, size: 100 }] });
  await expect(pickPdfDocuments()).rejects.toThrow(/Could not save PDF to app storage/);
  await expect(readPdfAsBase64(uri)).rejects.toThrow('Missing file');
});

it('separates different PDFs that share the same filename and exact byte size while matching identical bytes', async () => {
  mockPlatform = 'android';
  const { findMatchingPdfByContent } = require('../src/features/pdfreader/services/pdfFileService');
  const blueBytes = new TextEncoder().encode('%PDF-1.4\nBLUE_CONTENT_0001\n%%EOF');
  const goldBytes = new TextEncoder().encode('%PDF-1.4\nGOLD_CONTENT_0001\n%%EOF');
  expect(blueBytes.length).toBe(goldBytes.length);

  const blueUri = 'file:///documents/pdf-library/blue_report.pdf';
  const goldUri = 'file:///documents/pdf-library/gold_report.pdf';
  const blueCopyUri = 'file:///documents/pdf-library/blue_copy_report.pdf';
  mockFiles.set(blueUri, blueBytes);
  mockFiles.set(goldUri, goldBytes);
  mockFiles.set(blueCopyUri, new Uint8Array(blueBytes));

  const existing = [
    {
      id: 'pdf-blue',
      title: 'report',
      fileName: 'report.pdf',
      fileUri: blueUri,
      fileSizeBytes: blueBytes.length,
      pageCount: 1,
      lastPage: 1,
      category: 'other',
      bookmarks: [],
      annotations: [],
      isFavorite: false,
      lastOpenedAt: '2027-01-02T00:00:00.000Z',
      createdAt: '2027-01-02T00:00:00.000Z',
      updatedAt: '2027-01-02T00:00:00.000Z',
    },
  ];

  const differentMatch = await findMatchingPdfByContent(existing, {
    fileName: 'report.pdf',
    fileUri: goldUri,
    fileSizeBytes: goldBytes.length,
  });
  expect(differentMatch).toBeUndefined();

  const identicalMatch = await findMatchingPdfByContent(existing, {
    fileName: 'report.pdf',
    fileUri: blueCopyUri,
    fileSizeBytes: blueBytes.length,
  });
  expect(identicalMatch?.id).toBe('pdf-blue');
});

const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=';
const scan: ScannedDocument = {
  id: 'scan', title: 'Travel Receipt', category: 'bills', layout: 'standard',
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  ocrText: 'Booking reference\nABC123', isFavorite: false,
  pages: [{
    id: 'page', uri: 'file:///camera/receipt.jpg', rotation: 90,
    filter: 'document', addedAt: '2026-12-01T00:00:00.000Z',
  }],
};

it('converts web scans into a readable PDF with one page per image', async () => {
  const page = { ...scan.pages[0], uri: `data:image/png;base64,${pixel}` };
  const pdf = await saveScannedDocToPdfReader(
    { ...scan, pages: [page, { ...page, id: 'page-2' }] }, { quality: 'high' },
  );
  expect(pdf).toMatchObject({ fileName: 'Travel_Receipt.pdf', pageCount: 2, category: 'bills' });
  expect((await pagesIn(pdf.fileUri)).map((page) => page.getWidth())).toEqual([595.28, 595.28]);
  await expect(exportDocumentAsPdf({ ...scan, pages: [] })).rejects.toThrow('Add at least one page');
  await expect(saveScannedDocToPdfReader({ ...scan, pages: [] })).rejects.toThrow('Add at least one page');
});

it('prepares native scan PDFs for sharing, printing, and the PDF Reader library', async () => {
  mockPlatform = 'android';
  const doc = await createPages(230);
  const bytes = await doc.save();
  const uri = 'file:///cache/print-result.pdf';
  mockFiles.set(uri, bytes);
  mockPrintToFile.mockResolvedValue({ uri });
  mockManipulate.mockResolvedValue({ uri: 'file:///cache/image.jpg', base64: pixel });

  await exportDocumentAsPdf(scan, { watermarkText: 'INTERNAL' });
  expect(mockPrintToFile).toHaveBeenCalledWith(
    expect.objectContaining({
      html: expect.stringMatching(/INTERNAL/),
      width: 595,
      height: 842,
    }),
  );
  expect(mockShare).toHaveBeenCalledWith('file:///cache/Travel_Receipt.pdf', expect.objectContaining({
    mimeType: 'application/pdf',
  }));
  expect(mockFiles.get('file:///cache/Travel_Receipt.pdf')).toEqual(bytes);
  // Print.printToFileAsync creates a fresh temp file on each call
  mockFiles.set(uri, bytes);
  const imported = await saveScannedDocToPdfReader(scan);
  expect(imported).toMatchObject({ title: scan.title, category: 'bills', pageCount: 1 });
  expect(imported.fileUri).toMatch(/\/pdf-library\//);

  mockCanShare.mockResolvedValueOnce(false);
  await exportDocumentAsPdf(scan);
  expect(mockPrint).toHaveBeenCalledWith({ html: expect.stringContaining('Travel Receipt') });
});

it('exports an editable Word package and reports unavailable native sharing', async () => {
  mockPlatform = 'android';
  mockManipulate.mockResolvedValue({ uri: 'file:///cache/image.jpg', base64: pixel });
  await exportDocumentAsDocx(scan);

  const uri = 'file:///cache/Travel_Receipt.docx';
  const output = Buffer.from(mockFiles.get(uri) ?? []);
  expect(output.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 3, 4]));
  expect(output.includes(Buffer.from('word/document.xml'))).toBe(true);
  expect(output.includes(Buffer.from('word/media/'))).toBe(true);
  expect(mockShare).toHaveBeenCalledWith(uri, expect.objectContaining({
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }));
  mockCanShare.mockResolvedValueOnce(false);
  await expect(exportDocumentAsDocx(scan)).rejects.toThrow('Sharing is not available');
  await expect(exportDocumentAsDocx({ ...scan, pages: [], ocrText: '' }))
    .rejects.toThrow('Add at least one page');
});

it('rotates and exports a selected scan image and respects gallery permissions', async () => {
  mockPlatform = 'android';
  const processedUri = 'file:///cache/image.png';
  mockFiles.set(processedUri, new Uint8Array([1, 2, 3]));
  mockManipulate.mockResolvedValue({ uri: processedUri });
  await exportPageAsImage(scan.title, scan.pages[0], 0, { format: 'png', quality: 'medium' });
  expect(mockManipulate).toHaveBeenCalledWith(scan.pages[0].uri,
    [{ rotate: 90 }, { resize: { width: PDF_QUALITY_PRESETS.medium.maxWidth } }],
    { compress: 1, format: 'png' },
  );
  expect(mockShare).toHaveBeenCalledWith('file:///cache/Travel_Receipt_p1.png', expect.objectContaining({
    mimeType: 'image/png',
  }));

  mockMediaPermission.mockResolvedValueOnce({ granted: false });
  await expect(saveDocumentImagesToGallery(scan)).rejects.toThrow('Photo library permission');
  expect(mockSaveToGallery).not.toHaveBeenCalled();
  mockMediaPermission.mockResolvedValueOnce({ granted: true });
  const pages = [scan.pages[0], { ...scan.pages[0], id: 'page-2', rotation: 0 as const }];
  await expect(saveDocumentImagesToGallery({ ...scan, pages }, { pageIndex: 1 })).resolves.toBe(1);
  expect(mockSaveToGallery).toHaveBeenCalledWith('file:///cache/Travel_Receipt_p2.jpg');
});

const browserGlobals = new Map<string, PropertyDescriptor | undefined>();

function setBrowserGlobal(name: string, value: unknown) {
  browserGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, value });
}

afterEach(() => {
  for (const [name, descriptor] of browserGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  browserGlobals.clear();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function mockBrowser() {
  const ctx = { fillStyle: '', fillRect: jest.fn(), drawImage: jest.fn() };
  const canvas = {
    width: 0, height: 0, getContext: jest.fn(() => ctx),
    toDataURL: jest.fn(() => `data:image/png;base64,${pixel}`),
  };
  const downloads: { href: string; download: string; click: jest.Mock }[] = [];
  const body = { appendChild: jest.fn(), removeChild: jest.fn() };
  const popup = { focus: jest.fn(), print: jest.fn(), document: { open: jest.fn(), write: jest.fn(), close: jest.fn() } };
  const open = jest.fn(() => popup);
  class BrowserImage {
    naturalWidth = 4000;
    naturalHeight = 2000;
    onload?: () => void;
    set src(_value: string) { this.onload?.(); }
  }
  setBrowserGlobal('document', {
    body,
    createElement: (tag: string) => {
      if (tag === 'canvas') return canvas;
      const anchor = { href: '', download: '', click: jest.fn() };
      downloads.push(anchor);
      return anchor;
    },
  });
  setBrowserGlobal('open', open);
  setBrowserGlobal('Image', BrowserImage);
  return { downloads, body, popup, open, canvas, ctx };
}

it('downloads the original PDF bytes and opens a printable PDF in the browser', async () => {
  jest.useFakeTimers();
  const browser = mockBrowser();
  const source = await createPages(220);
  const uri = await source.saveAsBase64({ dataUri: true });
  const pdf = savedPdf(uri);
  await sharePdfFile(pdf);
  expect(browser.downloads[0]).toMatchObject({ href: uri, download: 'Guide.pdf' });
  expect(browser.downloads[0].click).toHaveBeenCalledTimes(1);
  expect(browser.body.removeChild).toHaveBeenCalledWith(browser.downloads[0]);

  const makeUrl = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:printable-pdf');
  await printPdfFile(pdf);
  expect(makeUrl).toHaveBeenCalledWith(expect.objectContaining({ type: 'application/pdf' }));
  expect(browser.open).toHaveBeenCalledWith('blob:printable-pdf', '_blank');
  jest.advanceTimersByTime(400);
  expect(browser.popup.print).toHaveBeenCalledTimes(1);
});

it('reads a browser-picked blob and rejects a FileReader failure', async () => {
  const doc = await createPages(270);
  const dataUrl = await doc.saveAsBase64({ dataUri: true });
  const blob = { size: 1234 };
  const fetchFile = jest.fn().mockResolvedValue({ blob: async () => blob });
  const read = jest.fn();
  let fail = false;
  class BrowserReader {
    result = dataUrl;
    onloadend?: () => void;
    onerror?: () => void;
    readAsDataURL(value: unknown) {
      read(value);
      if (fail) this.onerror?.();
      else this.onloadend?.();
    }
  }
  setBrowserGlobal('fetch', fetchFile);
  setBrowserGlobal('FileReader', BrowserReader);
  await expect(persistExternalPdfUri('blob:picked-file', 'report.pdf')).resolves.toMatchObject({
    fileUri: dataUrl, fileSizeBytes: 1234, pageCount: 1,
  });
  expect(read).toHaveBeenCalledWith(blob);
  fail = true;
  await expect(readPdfAsBase64('blob:unreadable')).rejects.toThrow('Could not read PDF file in browser');
});

it('resizes browser scan exports, prints with page options, and downloads image and Word copies', async () => {
  jest.useFakeTimers();
  const browser = mockBrowser();
  await exportDocumentAsPdf(scan, { watermarkText: 'REVIEW', quality: 'medium' });
  const width = PDF_QUALITY_PRESETS.medium.maxWidth;
  expect(browser.ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, width, Math.round(width / 2));
  expect(browser.popup.document.write).toHaveBeenCalledWith(expect.stringContaining('REVIEW'));
  jest.advanceTimersByTime(350);
  expect(browser.popup.print).toHaveBeenCalledTimes(1);

  await exportPageAsImage(scan.title, scan.pages[0], 0, { format: 'png', quality: 'medium' });
  expect(browser.canvas.toDataURL).toHaveBeenCalledWith('image/png');
  expect(browser.downloads[0]).toMatchObject({ download: 'Travel_Receipt_p1.png', href: expect.stringMatching(/^data:image\/png/) });
  await expect(saveDocumentImagesToGallery(scan)).resolves.toBe(1);
  expect(browser.downloads[1].download).toBe('Travel_Receipt_p1.jpg');
  const webScan = { ...scan, pages: [{ ...scan.pages[0], uri: `data:image/png;base64,${pixel}` }] };
  await exportDocumentAsDocx(webScan);
  expect(browser.downloads[2]).toMatchObject({
    download: 'Travel_Receipt.docx',
    href: expect.stringMatching(/^data:application\/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,/),
  });
});

it('downloads an encrypted scan PDF on web and shares an encrypted copy on Android', async () => {
  const { downloads } = mockBrowser();
  const webScan = { ...scan, pages: [{ ...scan.pages[0], uri: `data:image/png;base64,${pixel}` }] };
  const password = 'test-password';
  await exportDocumentAsPdf(webScan, { quality: 'high', password });
  const bytes = Buffer.from(downloads[0].href.split(',')[1], 'base64');
  await expect(PDFDocument.load(new Uint8Array(bytes))).rejects.toThrow();
  expect((await PDFDocument.load(new Uint8Array(bytes), { password })).getPageCount()).toBe(1);

  mockPlatform = 'android';
  const source = await createPages(220);
  const uri = 'file:///cache/printed.pdf';
  mockFiles.set(uri, await source.save());
  mockPrintToFile.mockResolvedValueOnce({ uri });
  mockManipulate.mockResolvedValueOnce({ uri: 'file:///cache/manipulated.jpg', base64: pixel });
  await exportDocumentAsPdf(scan, { password });
  const output = mockFiles.get('file:///cache/Travel_Receipt.pdf');
  expect(output).toBeDefined();
  expect((await PDFDocument.load(output!, { password })).getPages()[0].getWidth()).toBe(220);
  expect(mockShare).toHaveBeenCalledWith('file:///cache/Travel_Receipt.pdf', expect.anything());
});
