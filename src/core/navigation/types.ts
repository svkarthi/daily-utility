import type { NavigatorScreenParams } from '@react-navigation/native';

import type { PlacesStackParamList } from '../../features/places/navigation/types';
import type { ScannerStackParamList } from '../../features/scanner/navigation/types';
import type { SnapsStackParamList } from '../../features/snaps/navigation/types';

export type RootStackParamList = {
  Home: undefined;
  Settings: undefined;
  Places: NavigatorScreenParams<PlacesStackParamList> | undefined;
  Scanner: NavigatorScreenParams<ScannerStackParamList> | undefined;
  Snaps: NavigatorScreenParams<SnapsStackParamList> | undefined;
};
