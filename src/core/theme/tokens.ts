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
  bg: '#F4F6FA',
  card: '#FFFFFF',
  elevated: '#FFFFFF',
  surface: '#EEF2F8',
  border: '#E2E8F0',
  text: '#0F172A',
  muted: '#64748B',
  primary: '#2563EB',
  primaryDark: '#1E3A5F',
  primaryBg: '#DBEAFE',
  heroBg: '#162D4C',
  heroSurface: '#22426E',
  heroText: '#FFFFFF',
  heroMuted: '#CBD5E1',
  heroAccent: '#93C5FD',
  success: '#15803D',
  successBg: '#DCFCE7',
  warning: '#B45309',
  warningBg: '#FEF3C7',
  danger: '#DC2626',
  dangerBg: '#FEE2E2',
  neutral: '#475569',
  neutralBg: '#E2E8F0',
  overlay: 'rgba(15, 23, 42, 0.5)',
  inputBg: '#F8FAFC',
  webCanvas: '#E5ECF5',
};

export const darkPalette: ThemePalette = {
  isDark: true,
  bg: '#0B1220',
  card: '#131D31',
  elevated: '#1B2842',
  surface: '#1C2A44',
  border: '#263656',
  text: '#F1F5F9',
  muted: '#94A3B8',
  primary: '#3B82F6',
  primaryDark: '#E2E8F0',
  primaryBg: '#1E3A5F',
  heroBg: '#0F223D',
  heroSurface: '#1B365D',
  heroText: '#F8FAFC',
  heroMuted: '#94A3B8',
  heroAccent: '#60A5FA',
  success: '#4ADE80',
  successBg: '#143524',
  warning: '#FBBF24',
  warningBg: '#3B2B10',
  danger: '#F87171',
  dangerBg: '#3D1920',
  neutral: '#CBD5E1',
  neutralBg: '#1E293B',
  overlay: 'rgba(2, 6, 23, 0.72)',
  inputBg: '#0E1729',
  webCanvas: '#060B14',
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
