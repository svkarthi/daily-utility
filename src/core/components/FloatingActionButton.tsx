import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet } from 'react-native';

import { radius, spacing, useTheme } from '../theme';
import { AppText, type IconName, useBottomInset } from './ui';

type FloatingActionButtonProps = {
  label: string;
  icon: IconName;
  onPress: () => void;
  disabled?: boolean;
};

/**
 * Thumb-friendly Royal Violet Floating Action Button pinned at bottom-right.
 */
export function FloatingActionButton({
  label,
  icon,
  onPress,
  disabled = false,
}: FloatingActionButtonProps) {
  const { colors } = useTheme();
  const bottomInset = useBottomInset();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => {
        if (Platform.OS !== 'web') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
        onPress();
      }}
      style={({ pressed }) => [
        styles.fab,
        {
          backgroundColor: colors.primary,
          bottom: Math.max(bottomInset, spacing.md) + 72,
        },
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <MaterialCommunityIcons name={icon} size={20} color="#FFFFFF" />
      <AppText bold size={14} color="#FFFFFF">
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: radius.pill,
    shadowColor: '#2E1065',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.96 }] },
  disabled: { opacity: 0.5 },
});
