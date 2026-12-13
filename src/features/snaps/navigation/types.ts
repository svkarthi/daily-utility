import type { SnapMediaSource } from '../services/snapMediaService';

export type SnapsStackParamList = {
  SnapsGrid: undefined;
  SaveSnap: { snapId?: string; initialSource?: SnapMediaSource } | undefined;
  SnapDetail: { snapId: string };
};
