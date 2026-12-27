import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, radius, spacing } from '../theme';
import { useTheme } from '../theme/ThemeProvider';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function useBottomInset(extra = spacing.lg) {
  const { bottom } = useSafeAreaInsets();
  return Math.max(bottom, spacing.md) + extra;
}

/**
 * Bottom padding for sticky action bars inside NativeStack screens.
 * On Android 15+ edge-to-edge with `adjustResize`, React Navigation offsets
 * screen content below the native header, so when the soft keyboard opens the
 * bottom of the screen extends below the IME by roughly `top + 56`.
 */
export function useStickyFooterPadding(closedExtra = spacing.sm) {
  const { top, bottom } = useSafeAreaInsets();
  const [androidKeyboardOpen, setAndroidKeyboardOpen] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android' || typeof Keyboard?.addListener !== 'function') {
      return;
    }
    const showSub = Keyboard.addListener('keyboardDidShow', () => setAndroidKeyboardOpen(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setAndroidKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  if (androidKeyboardOpen) {
    return Math.max(top, 24) + 56 + spacing.sm;
  }
  return Math.max(bottom, spacing.md) + closedExtra;
}

type AppTextProps = TextProps & {
  size?: number;
  bold?: boolean;
  semibold?: boolean;
  medium?: boolean;
  color?: string;
  children: ReactNode;
};

export function AppText({
  size = 14,
  bold,
  semibold,
  medium,
  color,
  style,
  children,
  ...rest
}: AppTextProps) {
  const { colors } = useTheme();
  const fontFamily = bold
    ? fonts.bold
    : semibold
      ? fonts.semibold
      : medium
        ? fonts.medium
        : fonts.regular;
  const weight: TextStyle['fontWeight'] = bold
    ? '700'
    : semibold
      ? '600'
      : medium
        ? '500'
        : '400';

  return (
    <Text
      style={[
        { fontSize: size, fontFamily, fontWeight: weight, color: color ?? colors.text },
        style,
      ]}
      {...rest}
    >
      {children}
    </Text>
  );
}

type CardProps = {
  variant?: 'default' | 'hero';
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

export function Card({ variant = 'default', style, children }: CardProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: variant === 'hero' ? colors.heroBg : colors.card,
          borderColor: variant === 'hero' ? colors.heroBg : colors.border,
          shadowColor: '#000000',
          shadowOpacity: colors.isDark ? 0.2 : 0.05,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 3 },
          elevation: colors.isDark ? 2 : 1,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

type IconBadgeProps = {
  icon: IconName;
  color: string;
  bg: string;
  size?: number;
};

export function IconBadge({ icon, color, bg, size = 44 }: IconBadgeProps) {
  return (
    <View
      style={[
        styles.iconBadge,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.28),
          backgroundColor: bg,
        },
      ]}
    >
      <MaterialCommunityIcons name={icon} size={Math.round(size * 0.54)} color={color} />
    </View>
  );
}

type ChipProps = {
  label: string;
  color?: string;
  bg?: string;
  icon?: IconName;
  active?: boolean;
  onPress?: () => void;
};

export function Chip({ label, color, bg, icon, active, onPress }: ChipProps) {
  const { colors } = useTheme();
  const fg = active ? '#FFFFFF' : (color ?? colors.neutral);
  const backgroundColor = active ? colors.primary : (bg ?? colors.surface);
  const content = (
    <View style={[styles.chip, { backgroundColor }]}>
      {icon ? <MaterialCommunityIcons name={icon} size={14} color={fg} /> : null}
      <AppText size={12} semibold color={fg} numberOfLines={1} ellipsizeMode="tail" style={{ maxWidth: 200 }}>
        {label}
      </AppText>
    </View>
  );

  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => pressed && styles.pressed}>
      {content}
    </Pressable>
  );
}

type ButtonProps = Omit<PressableProps, 'style'> & {
  label: string;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  style?: StyleProp<ViewStyle>;
};

export function AppButton({
  label,
  icon,
  variant = 'primary',
  disabled,
  style,
  ...rest
}: ButtonProps) {
  const { colors } = useTheme();
  const palette = {
    primary: { bg: colors.primary, fg: '#FFFFFF', border: colors.primary },
    secondary: { bg: colors.surface, fg: colors.primaryDark, border: colors.border },
    danger: {
      bg: colors.dangerBg,
      fg: colors.danger,
      border: colors.isDark ? '#7F1D1D' : '#FECACA',
    },
    ghost: { bg: 'transparent', fg: colors.primary, border: 'transparent' },
  }[variant];

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
        style,
      ]}
      {...rest}
    >
      {icon ? <MaterialCommunityIcons name={icon} size={18} color={palette.fg} /> : null}
      <AppText size={14} bold color={palette.fg}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
  },
  iconBadge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  pressed: { opacity: 0.8 },
});
