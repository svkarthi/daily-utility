import { Directory } from 'expo-file-system';

import {
  saveDocumentDocxToFolder,
  saveDocumentImagesToFolder,
  saveDocumentPdfToFolder,
} from '../src/features/scanner/services/folderExportService';
import type { ScannedDocument } from '../src/features/scanner/types';

const mockCreatedFiles: { name: string; mimeType: string | null; bytes?: Uint8Array }[] = [];
const mockPickDirectory = jest.fn();
const mockGeneratePdf = jest.fn();
const mockBuildDocx = jest.fn();
const mockRenderImage = jest.fn();
const mockSourceFiles = new Map<string, Uint8Array>();
let mockPlatform = 'android';

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPlatform;
    },
  },
}));

jest.mock('expo-file-system', () => ({
  Directory: {
    pickDirectoryAsync: (...args: unknown[]) => mockPickDirectory(...args),
  },
  File: class {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    async base64() {
      const data = mockSourceFiles.get(this.uri) ?? new Uint8Array([9, 8, 7]);
      return Buffer.from(data).toString('base64');
    }
  },
}));

jest.mock('../src/features/scanner/services/pdfExportService', () => ({
  exportDocumentAsPdf: jest.fn(),
  generatePdfBytes: (...args: unknown[]) => mockGeneratePdf(...args),
}));

jest.mock('../src/features/scanner/services/docxExportService', () => ({
  exportDocumentAsDocx: jest.fn(),
  buildDocxBytes: (...args: unknown[]) => mockBuildDocx(...args),
}));

jest.mock('../src/features/scanner/services/imageExportService', () => ({
  sanitizeImageBaseName: (t: string) => t.replace(/\s+/g, '_'),
  renderNativeImageFile: (...args: unknown[]) => mockRenderImage(...args),
  saveDocumentImagesToGallery: jest.fn(),
}));

const sampleDoc: ScannedDocument = {
  id: 'doc1',
  title: 'Tax Form',
  category: 'work',
  layout: 'standard',
  isFavorite: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  pages: [
    {
      id: 'p1',
      uri: 'file:///scanned-docs/p1.jpg',
      rotation: 0,
      filter: 'original',
      addedAt: '2026-12-01T00:00:00.000Z',
    },
  ],
};

function makePickedDir(name: string) {
  return {
    name,
    uri: `content://com.android.externalstorage.documents/tree/primary%3A${name}`,
    createFile(filename: string, mimeType: string | null) {
      const rec: { name: string; mimeType: string | null; bytes?: Uint8Array } = {
        name: filename,
        mimeType,
      };
      mockCreatedFiles.push(rec);
      return {
        write(bytes: Uint8Array) {
          rec.bytes = bytes;
        },
      };
    },
  } as unknown as Directory;
}

describe('folderExportService (My Files / Files folder picker)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreatedFiles.length = 0;
    mockSourceFiles.clear();
    mockPlatform = 'android';
  });

  it('saves PDF, Word (.docx), and PNG images into the user-picked folder', async () => {
    mockPickDirectory.mockResolvedValue(makePickedDir('Documents'));
    mockGeneratePdf.mockResolvedValue({ filename: 'Tax_Form.pdf', bytes: new Uint8Array([1, 2]) });
    mockBuildDocx.mockResolvedValue(new Uint8Array([3, 4]));
    mockRenderImage.mockResolvedValue('file:///cache/Tax_Form_p1.png');
    mockSourceFiles.set('file:///cache/Tax_Form_p1.png', new Uint8Array([5, 6]));

    const pdfRes = await saveDocumentPdfToFolder(sampleDoc, { quality: 'high' });
    expect(pdfRes).toEqual({ cancelled: false, savedCount: 1, folderName: 'Documents' });

    const docxRes = await saveDocumentDocxToFolder(sampleDoc);
    expect(docxRes).toEqual({ cancelled: false, savedCount: 1, folderName: 'Documents' });

    const imgRes = await saveDocumentImagesToFolder(sampleDoc, { format: 'png', quality: 'high' });
    expect(imgRes).toEqual({ cancelled: false, savedCount: 1, folderName: 'Documents' });

    expect(mockCreatedFiles.map((f) => [f.name, f.mimeType])).toEqual([
      ['Tax_Form.pdf', 'application/pdf'],
      ['Tax_Form.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['Tax_Form_p1.png', 'image/png'],
    ]);
  });

  it('returns cancelled cleanly when user backs out of the folder picker', async () => {
    mockPickDirectory.mockRejectedValueOnce(new Error('Directory picker was cancelled'));
    const res = await saveDocumentPdfToFolder(sampleDoc);
    expect(res).toEqual({ cancelled: true });
    expect(mockGeneratePdf).not.toHaveBeenCalled();
  });
});
