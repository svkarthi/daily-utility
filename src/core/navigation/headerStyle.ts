import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

import { colors } from '../theme';

export const headerStyle: NativeStackNavigationOptions = {
  headerStyle: { backgroundColor: colors.heroBg },
  headerTintColor: colors.heroText,
  headerTitleStyle: { fontWeight: '700', fontSize: 18 },
  headerShadowVisible: false,
};
