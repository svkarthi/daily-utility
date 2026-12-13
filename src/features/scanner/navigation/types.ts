import type { ScanSource } from '../services/scanImageService';
import type { DocLayout } from '../types';

export type ScannerStackParamList = {
  ScannerList: undefined;
  ScanEditor:
    | { documentId?: string; initialSource?: ScanSource; initialLayout?: DocLayout }
    | undefined;
  DocumentDetail: { documentId: string };
};
