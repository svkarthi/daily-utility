export type PdfReaderStackParamList = {
  PdfLibrary: { autoImport?: boolean } | undefined;
  PdfViewer: {
    pdfId?: string;
    uri?: string;
    name?: string;
  };
};
