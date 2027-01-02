import { createSelector } from '@reduxjs/toolkit';

import type { RootState } from '@core/store';
import { getDocumentContentRevision } from '../../scanner/types';
import { getSafeDocumentOcrText } from '../../scanner/utils/docUtils';

// Opening, bookmarking, or starring a scan/PDF changes its own timestamp. Only the
// content revision captured at generation says which scan bytes the linked PDF represents.
export const selectCurrentPdfs = createSelector(
  [(state: RootState) => state.pdfFiles.items, (state: RootState) => state.documents.items],
  (pdfs, docs) => {
    const sources = new Map(docs.map((doc) => [`scan_pdf_${doc.id}`, doc]));
    return pdfs.filter((pdf) => {
      if (!pdf.id.startsWith('scan_pdf_')) return true;
      const doc = sources.get(pdf.id);
      if (
        !doc ||
        !pdf.sourceScanUpdatedAt ||
        pdf.sourceScanUpdatedAt !== getDocumentContentRevision(doc)
      ) {
        return false;
      }
      return !pdf.extractedPreview || pdf.extractedPreview === getSafeDocumentOcrText(doc)?.slice(0, 1200).trim();
    });
  },
);
