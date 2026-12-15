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
  bg: '#F6F4FB',
  card: '#FFFFFF',
  elevated: '#FFFFFF',
  surface: '#EFEBF8',
  border: '#E4DDF4',
  text: '#141024',
  muted: '#645D7A',
  primary: '#6D28D9',
  primaryDark: '#2E1065',
  primaryBg: '#EDE9FE',
  heroBg: '#3B0764',
  heroSurface: '#581C87',
  heroText: '#FFFFFF',
  heroMuted: '#DDD6FE',
  heroAccent: '#C4B5FD',
  success: '#15803D',
  successBg: '#DCFCE7',
  warning: '#B45309',
  warningBg: '#FEF3C7',
  danger: '#DC2626',
  dangerBg: '#FEE2E2',
  neutral: '#4B4563',
  neutralBg: '#E4DDF4',
  overlay: 'rgba(20, 16, 36, 0.5)',
  inputBg: '#FAF8FF',
  webCanvas: '#EAE5F7',
};

export const darkPalette: ThemePalette = {
  isDark: true,
  bg: '#0D0A1A',
  card: '#17122B',
  elevated: '#211A3D',
  surface: '#241D42',
  border: '#322859',
  text: '#F5F3FF',
  muted: '#A59EC0',
  primary: '#8B5CF6',
  primaryDark: '#F3E8FF',
  primaryBg: '#2E1065',
  heroBg: '#1E0B3B',
  heroSurface: '#311461',
  heroText: '#FAF5FF',
  heroMuted: '#C4B5FD',
  heroAccent: '#A78BFA',
  success: '#4ADE80',
  successBg: '#143524',
  warning: '#FBBF24',
  warningBg: '#3B2B10',
  danger: '#F87171',
  dangerBg: '#3D1920',
  neutral: '#CBD5E1',
  neutralBg: '#241D42',
  overlay: 'rgba(7, 5, 16, 0.75)',
  inputBg: '#120E24',
  webCanvas: '#070510',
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
