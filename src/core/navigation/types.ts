import type { NavigatorScreenParams } from '@react-navigation/native';

import type { PlacesStackParamList } from '../../features/places/navigation/types';

export type RootStackParamList = {
  Home: undefined;
  Settings: undefined;
  Places: NavigatorScreenParams<PlacesStackParamList> | undefined;
};
