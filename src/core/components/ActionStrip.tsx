import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { radius, spacing, useTheme } from '../theme';
import { AppText, type IconName } from './ui';

export type ActionStripItem = {
  id: string;
  label: string;
  icon: IconName;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
};

type ActionStripProps = {
  items: ActionStripItem[];
};

/**
 * Compact horizontal icon-circle action bar (Google Maps / iOS Photos style)
 * that replaces stacks of heavy full-width secondary buttons on detail screens.
 */
export function ActionStrip({ items }: ActionStripProps) {
  const { colors } = useTheme();

  return (
    <View style={styles.row}>
      {items.map((item) => {
        const tint = item.danger ? colors.danger : colors.primary;
        const circleBg = item.danger ? colors.dangerBg : colors.primaryBg;

        return (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            disabled={item.disabled}
            onPress={() => {
              if (Platform.OS !== 'web') {
                void Haptics.selectionAsync();
              }
              item.onPress();
            }}
            style={({ pressed }) => [
              styles.item,
              pressed && styles.pressed,
              item.disabled && styles.disabled,
            ]}
          >
            <View style={[styles.circle, { backgroundColor: circleBg }]}>
              <MaterialCommunityIcons name={item.icon} size={20} color={tint} />
            </View>
            <AppText
              size={11}
              semibold
              color={item.danger ? colors.danger : colors.primaryDark}
              numberOfLines={1}
            >
              {item.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    borderRadius: radius.md,
  },
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.78, transform: [{ scale: 0.95 }] },
  disabled: { opacity: 0.45 },
});
