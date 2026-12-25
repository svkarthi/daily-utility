import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

import { fonts, type ThemePalette } from '../theme';

export function buildHeaderOptions(colors: ThemePalette): NativeStackNavigationOptions {
  return {
    headerStyle: { backgroundColor: colors.heroBg },
    headerTintColor: colors.heroText,
    headerTitleStyle: {
      fontFamily: fonts.bold,
      fontWeight: '700',
      fontSize: 18,
    },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: colors.bg },
    animation: 'slide_from_right',
    animationDuration: 220,
    animationMatchesGesture: true,
    gestureEnabled: true,
  };
}
