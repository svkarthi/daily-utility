export type ThemeMode = 'system' | 'light' | 'dark';

export type ThemePalette = {
  isDark: boolean;
  bg: string;
  card: string;
  elevated: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  primary: string;
  primaryDark: string;
  primaryBg: string;
  heroBg: string;
  heroSurface: string;
  heroText: string;
  heroMuted: string;
  heroAccent: string;
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  danger: string;
  dangerBg: string;
  neutral: string;
  neutralBg: string;
  overlay: string;
  inputBg: string;
  webCanvas: string;
};

export const lightPalette: ThemePalette = {
  isDark: false,
  bg: '#F7F5FC',
  card: '#FFFFFF',
  elevated: '#FFFFFF',
  surface: '#F1ECFA',
  border: '#ECE7F8',
  text: '#141024',
  muted: '#6B6382',
  primary: '#7C3AED',
  primaryDark: '#1E1038',
  primaryBg: '#F3E8FF',
  heroBg: '#6D28D9',
  heroSurface: '#7E22CE',
  heroText: '#FFFFFF',
  heroMuted: '#EDE9FE',
  heroAccent: '#E9D5FF',
  success: '#15803D',
  successBg: '#DCFCE7',
  warning: '#B45309',
  warningBg: '#FEF3C7',
  danger: '#DC2626',
  dangerBg: '#FEE2E2',
  neutral: '#4B4563',
  neutralBg: '#EDE9FE',
  overlay: 'rgba(20, 16, 36, 0.5)',
  inputBg: '#FAF8FF',
  webCanvas: '#EFEBF8',
};

export const darkPalette: ThemePalette = {
  isDark: true,
  bg: '#0B0A12',
  card: '#171524',
  elevated: '#201C33',
  surface: '#221E36',
  border: '#2B2544',
  text: '#F7F5FF',
  muted: '#A39BBF',
  primary: '#9333EA',
  primaryDark: '#F5F3FF',
  primaryBg: '#2E1065',
  heroBg: '#25114A',
  heroSurface: '#3B1975',
  heroText: '#FAF5FF',
  heroMuted: '#D8B4FE',
  heroAccent: '#C084FC',
  success: '#4ADE80',
  successBg: '#143524',
  warning: '#FBBF24',
  warningBg: '#3B2B10',
  danger: '#F87171',
  dangerBg: '#3D1920',
  neutral: '#CBD5E1',
  neutralBg: '#221E36',
  overlay: 'rgba(7, 5, 16, 0.78)',
  inputBg: '#12101E',
  webCanvas: '#06050A',
};

/** Default light colors export for backwards compatibility & static references. */
export const colors = lightPalette;

export const fonts = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
};
