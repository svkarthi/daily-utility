import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { Image, NativeModules, Platform } from 'react-native';

import { parseSuiteBackup, serializeSuiteBackup } from '../src/core/backup/suiteBackup';
import pdfFilesReducer, { addPdfFile } from '../src/features/pdfreader/store/pdfFilesSlice';
import { filterAndSortPdfs } from '../src/features/pdfreader/utils/pdfUtils';
import { buildDocxBytes } from '../src/features/scanner/services/docxExportService';
import {
  documentHasSensitiveMarkup,
  renderPageForExport,
} from '../src/features/scanner/services/pageRenderService';
import documentsReducer, {
  addDocument,
  setDocumentOcrText,
} from '../src/features/scanner/store/documentsSlice';
import type { ScannedDocument, ScannedPage } from '../src/features/scanner/types';
import { buildPdfHtml, filterDocuments, getSafeDocumentOcrText } from '../src/features/scanner/utils/docUtils';

function readDocxXml(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  // Locate End of Central Directory (PK\x05\x06) to read exact entry offsets & sizes
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error('Invalid ZIP/DOCX buffer');
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const cdEntries = buf.readUInt16LE(eocd + 10);
  let pos = cdOffset;
  for (let n = 0; n < cdEntries; n++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    if (name === 'word/document.xml') {
      const lNameLen = buf.readUInt16LE(localOffset + 26);
      const lExtraLen = buf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const slice = buf.subarray(dataStart, dataStart + compSize);
      return (method === 8 ? zlib.inflateRawSync(slice) : slice).toString('utf8');
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('word/document.xml missing in generated docx');
}

const mockFiles = new Map<string, Uint8Array>();

jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache', document: 'file:///documents' },
  File: class {
    uri: string;
    constructor(parent: string | { uri: string }, name?: string) {
      const root = typeof parent === 'string' ? parent : parent.uri;
      this.uri = name ? `${root}/${name}` : root;
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    async base64() {
      const bytes = mockFiles.get(this.uri) ?? new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
      return Buffer.from(bytes).toString('base64');
    }
    create() {
      mockFiles.set(this.uri, new Uint8Array());
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    async write(bytes: Uint8Array) {
      mockFiles.set(this.uri, bytes);
    }
    async copy(dest: { uri: string }) {
      const data = mockFiles.get(this.uri);
      if (!data) throw new Error('Missing file');
      mockFiles.set(dest.uri, data.slice());
    }
  },
}));

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn().mockResolvedValue({
    uri: 'file:///cache/manipulated.jpg',
    base64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64'),
  }),
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));

const redactedPage: ScannedPage = {
  id: 'p-redacted',
  uri: 'file:///scanned-docs/secret.jpg',
  rotation: 0,
  filter: 'document',
  annotationSpace: 'image',
  annotations: [
    { id: 'r1', type: 'redact', x: 0.1, y: 0.1, width: 0.5, height: 0.08 },
    {
      id: 's1',
      type: 'signature',
      x: 0.5,
      y: 0.75,
      width: 0.3,
      height: 0.15,
      svgMarkup: '<svg viewBox="0 0 320 170"><path d="M 10 10 L 80 40" stroke="#111827" /></svg>',
    },
  ],
  addedAt: '2027-01-01T00:00:00.000Z',
};

const redactedDoc: ScannedDocument = {
  id: 'doc-secret',
  title: 'Bank Statement',
  category: 'work',
  layout: 'standard',
  ocrText: 'Account Number: ACCT-9999-8888-7777',
  pages: [redactedPage],
  isFavorite: false,
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
};

describe('P0 Redaction burn-in & export sanitization', () => {
  const originalPlatform = Platform.OS;
  const originalNative = NativeModules.ImageTransform;

  beforeEach(() => {
    jest.clearAllMocks();
    mockFiles.clear();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    NativeModules.ImageTransform = undefined;
    jest.spyOn(Image, 'getSize').mockImplementation((_uri, onSuccess) => {
      onSuccess(1000, 1400);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: originalPlatform, configurable: true });
    NativeModules.ImageTransform = originalNative;
  });

  it('burns redactions, filters, and signatures via Android native renderer instead of copying original bytes', async () => {
    const rawBytes = new Uint8Array([1, 2, 3, 4]);
    const sanitizedBytes = new Uint8Array([0xff, 0xd8, 0xaa, 0xbb]);
    mockFiles.set(redactedPage.uri, rawBytes);
    mockFiles.set('file:///cache/rendered_sanitized.jpg', sanitizedBytes);

    const mockRender = jest.fn().mockResolvedValue('file:///cache/rendered_sanitized.jpg');
    NativeModules.ImageTransform = { renderEditedPage: mockRender };

    const out = await renderPageForExport(redactedPage, { format: 'jpeg', quality: 'high' });
    expect(out.burnedIn).toBe(true);
    expect(out.uri).toBe('file:///cache/rendered_sanitized.jpg');
    expect(out.uri).not.toBe(redactedPage.uri);
    expect(mockRender).toHaveBeenCalledWith(
      redactedPage.uri,
      0,
      'document',
      JSON.stringify(redactedPage.annotations),
      0,
      'jpeg',
      96,
    );
  });

  it('blocks unsafe export when redaction/whiteout cannot be burned into pixels', async () => {
    mockFiles.set(redactedPage.uri, new Uint8Array([1, 2, 3]));
    NativeModules.ImageTransform = undefined;

    await expect(
      renderPageForExport(redactedPage, { format: 'jpeg', quality: 'high' }),
    ).rejects.toThrow(/redaction and whiteout must be burned/i);
  });

  it('omits stored OCR text from exported Word (.docx) when any page has redactions', async () => {
    expect(documentHasSensitiveMarkup(redactedDoc)).toBe(true);

    const sanitizedUri = 'file:///cache/rendered_word.jpg';
    mockFiles.set(sanitizedUri, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
    NativeModules.ImageTransform = {
      renderEditedPage: jest.fn().mockResolvedValue(sanitizedUri),
    };

    const docxBytes = await buildDocxBytes(redactedDoc);
    const docxXml = await readDocxXml(docxBytes);
    expect(docxXml).not.toContain('ACCT-9999-8888-7777');
    expect(NativeModules.ImageTransform.renderEditedPage).toHaveBeenCalledTimes(1);
  });

  it('emits flat burned-in image in PDF HTML without separate overlay boxes or duplicate CSS filters', () => {
    const html = buildPdfHtml(redactedDoc, [
      { page: redactedPage, dataUri: 'data:image/jpeg;base64,SANITIZED', burnedIn: true },
    ]);
    expect(html).toContain('data:image/jpeg;base64,SANITIZED');
    expect(html).not.toContain('background:#000000');
    expect(html).not.toContain('contrast(1.38)');
  });

  it('allows zero-loss direct file path ONLY for genuinely untouched High-quality pages', async () => {
    const untouched: ScannedPage = {
      id: 'p-clean',
      uri: 'file:///scanned-docs/clean.jpg',
      rotation: 0,
      filter: 'original',
      addedAt: '2027-01-01T00:00:00.000Z',
    };
    mockFiles.set(untouched.uri, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    const mockRender = jest.fn();
    NativeModules.ImageTransform = { renderEditedPage: mockRender };

    const out = await renderPageForExport(untouched, { format: 'jpeg', quality: 'high' });
    expect(out.uri).toBe(untouched.uri);
    expect(out.burnedIn).toBe(false);
    expect(mockRender).not.toHaveBeenCalled();
  });

  it('blocks export of legacy pre-v2.3 redacted pages until confirmed in Markup', async () => {
    const legacyRedacted: ScannedPage = {
      ...redactedPage,
      annotationSpace: undefined,
    };
    NativeModules.ImageTransform = {
      renderEditedPage: jest.fn().mockResolvedValue('file:///cache/should-not-run.jpg'),
    };

    await expect(
      renderPageForExport(legacyRedacted, { format: 'jpeg', quality: 'high' }),
    ).rejects.toThrow(/older redaction markup/i);
    expect(NativeModules.ImageTransform.renderEditedPage).not.toHaveBeenCalled();
  });

  it('persists ocrStale and suppresses stale OCR from search and Word export even after redactions are removed', async () => {
    const cleanPage: ScannedPage = {
      id: 'p-clean-after-retake',
      uri: 'file:///scanned-docs/blank.jpg',
      rotation: 0,
      filter: 'original',
      addedAt: '2027-01-01T00:00:00.000Z',
    };
    mockFiles.set(cleanPage.uri, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));

    let state = documentsReducer(
      undefined,
      addDocument({
        id: 'doc-stale',
        title: 'Retaken Form',
        category: 'work',
        ocrText: 'OLD-SECRET-554433',
        ocrStale: true,
        pages: [cleanPage],
      }),
    );
    expect(state.items[0].ocrStale).toBe(true);

    // Search must NOT match stale OCR text
    expect(filterDocuments(state.items, 'OLD-SECRET-554433', 'all', false)).toHaveLength(0);

    // Word export must NOT include stale OCR text in decompressed word/document.xml
    const staleDocxXml = await readDocxXml(await buildDocxBytes(state.items[0]));
    expect(staleDocxXml).not.toContain('OLD-SECRET-554433');

    // Suite backup round-trip must preserve ocrStale: true so restore never re-exposes stale OCR
    const backupJson = serializeSuiteBackup({
      places: [],
      documents: state.items,
      snaps: [],
      pdfFiles: [],
    });
    const restored = parseSuiteBackup(backupJson);
    expect(restored.documents[0].ocrStale).toBe(true);
    expect(filterDocuments(restored.documents, 'OLD-SECRET-554433', 'all', false)).toHaveLength(0);
    const restoredDocxXml = await readDocxXml(await buildDocxBytes(restored.documents[0]));
    expect(restoredDocxXml).not.toContain('OLD-SECRET-554433');

    // Positive control: refreshing OCR sets ocrStale: false and appears in search & decompressed DOCX XML
    state = documentsReducer(state, setDocumentOcrText({ id: 'doc-stale', ocrText: 'Fresh Public Text' }));
    expect(state.items[0].ocrStale).toBe(false);
    expect(filterDocuments(state.items, 'Fresh Public Text', 'all', false)).toHaveLength(1);
    const freshDocxXml = await readDocxXml(await buildDocxBytes(state.items[0]));
    expect(freshDocxXml).toContain('Fresh Public Text');
  });

  it('clears obsolete extractedPreview on linked PDFs and suppresses legacy redacted scan OCR in search', () => {
    // Legacy scan without ocrStale flag but containing a redact box must not leak OCR in search
    expect(getSafeDocumentOcrText(redactedDoc)).toBeUndefined();
    expect(filterDocuments([redactedDoc], 'ACCT-9999-8888-7777', 'all', false)).toHaveLength(0);

    // Replacing a linked PDF under the same ID with extractedPreview: undefined must clear old searchable text
    let pdfState = pdfFilesReducer(
      undefined,
      addPdfFile({
        id: 'scan_pdf_doc-secret',
        title: 'Bank Statement',
        fileName: 'Bank_Statement.pdf',
        fileUri: 'file:///pdf-library/v1.pdf',
        fileSizeBytes: 500,
        pageCount: 1,
        category: 'work',
        extractedPreview: 'ACCT-9999-8888-7777',
      }),
    );
    expect(filterAndSortPdfs(pdfState.items, { query: 'ACCT-9999-8888-7777' })).toHaveLength(1);

    pdfState = pdfFilesReducer(
      pdfState,
      addPdfFile({
        id: 'scan_pdf_doc-secret',
        title: 'Bank Statement',
        fileName: 'Bank_Statement.pdf',
        fileUri: 'file:///pdf-library/v2_redacted.pdf',
        fileSizeBytes: 520,
        pageCount: 1,
        category: 'work',
        extractedPreview: undefined,
      }),
    );
    expect(pdfState.items[0].fileUri).toBe('file:///pdf-library/v2_redacted.pdf');
    expect(pdfState.items[0].extractedPreview).toBeUndefined();
    expect(filterAndSortPdfs(pdfState.items, { query: 'ACCT-9999-8888-7777' })).toHaveLength(0);
  });

  it('emits valid Android Kotlin bounds-decoding (never short-circuiting on inJustDecodeBounds null) and multiplicative brightness math', () => {
    const pluginSrc = fs.readFileSync(
      path.join(__dirname, '../plugins/withAndroidImageTransform.js'),
      'utf8',
    );
    expect(pluginSrc).toContain('val boundsStream = openUriStream(fileUri) ?: return null');
    expect(pluginSrc).toContain('boundsStream.use { BitmapFactory.decodeStream(it, null, bounds) }');
    expect(pluginSrc).not.toContain(
      'openUriStream(fileUri)?.use { BitmapFactory.decodeStream(it, null, bounds) } ?: return null',
    );
    expect(pluginSrc).toContain('val scale = bFactor * c');
  });
});
