import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import {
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

import { colors, radius, spacing } from '../theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function useBottomInset(extra = spacing.lg) {
  const { bottom } = useSafeAreaInsets();
  return Math.max(bottom, spacing.md) + extra;
}

type AppTextProps = TextProps & {
  size?: number;
  bold?: boolean;
  semibold?: boolean;
  color?: string;
  children: ReactNode;
};

export function AppText({
  size = 14,
  bold,
  semibold,
  color = colors.text,
  style,
  children,
  ...rest
}: AppTextProps) {
  const weight: TextStyle['fontWeight'] = bold ? '700' : semibold ? '600' : '400';
  return (
    <Text style={[{ fontSize: size, fontWeight: weight, color }, style]} {...rest}>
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
  return <View style={[styles.card, variant === 'hero' && styles.heroCard, style]}>{children}</View>;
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

export function Chip({
  label,
  color = colors.neutral,
  bg = colors.surface,
  icon,
  active,
  onPress,
}: ChipProps) {
  const fg = active ? '#FFFFFF' : color;
  const backgroundColor = active ? colors.primary : bg;
  const content = (
    <View style={[styles.chip, { backgroundColor }]}>
      {icon ? <MaterialCommunityIcons name={icon} size={14} color={fg} /> : null}
      <AppText size={12} semibold color={fg}>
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
  const palette = {
    primary: { bg: colors.primary, fg: '#FFFFFF', border: colors.primary },
    secondary: { bg: colors.surface, fg: colors.primaryDark, border: colors.border },
    danger: { bg: colors.dangerBg, fg: colors.danger, border: '#FECACA' },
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
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  heroCard: {
    backgroundColor: colors.heroBg,
    borderColor: colors.heroBg,
  },
  iconBadge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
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
