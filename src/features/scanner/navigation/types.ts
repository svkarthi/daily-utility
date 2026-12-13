import type { ScanSource } from '../services/scanImageService';

export type ScannerStackParamList = {
  ScannerList: undefined;
  ScanEditor: { documentId?: string; initialSource?: ScanSource } | undefined;
  DocumentDetail: { documentId: string };
};
