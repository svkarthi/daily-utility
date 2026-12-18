import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radius } from '../theme';
import { AppText } from './ui';

export function ZoomablePreview({
  children,
  onPress,
  label,
  compact = false,
  style,
}: {
  children: ReactNode;
  onPress: () => void;
  label: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={style}>
      {children}
      <View pointerEvents="none" style={styles.badge}>
        <MaterialCommunityIcons name="magnify-plus-outline" size={14} color="#FFFFFF" />
        {!compact && <AppText size={11} semibold color="#FFFFFF">Tap to zoom</AppText>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
});
