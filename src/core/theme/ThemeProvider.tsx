import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { useAppSelector } from '../store/hooks';
import { darkPalette, lightPalette, type ThemeMode, type ThemePalette } from './tokens';

type ThemeContextValue = {
  colors: ThemePalette;
  mode: ThemeMode;
  isDark: boolean;
};

const ThemeContext = createContext<ThemeContextValue>({
  colors: lightPalette,
  mode: 'system',
  isDark: false,
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const mode = useAppSelector((s) => s.settings.themeMode);

  const value = useMemo<ThemeContextValue>(() => {
    const isDark = mode === 'dark' || (mode === 'system' && systemScheme === 'dark');
    return {
      colors: isDark ? darkPalette : lightPalette,
      mode,
      isDark,
    };
  }, [mode, systemScheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
