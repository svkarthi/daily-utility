import type { SnapMediaSource } from '../services/snapMediaService';

export type SnapsStackParamList = {
  SnapsGrid: undefined;
  SaveSnap:
    | {
        snapId?: string;
        initialSource?: SnapMediaSource;
        /** Single pre-loaded image URI (e.g., from Quick Settings Screenshot or Recent strip) */
        uri?: string;
        /** Comma-separated pre-loaded image URIs (e.g., from Android Share sheet) */
        uris?: string;
      }
    | undefined;
  SnapDetail: { snapId: string };
};
