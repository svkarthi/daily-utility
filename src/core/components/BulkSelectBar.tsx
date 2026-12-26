import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { radius, spacing, useTheme } from '../theme';
import { AppText } from './ui';

type BulkSelectBarProps = {
  totalCount: number;
  selectedCount: number;
  selecting: boolean;
  onEnterSelect: () => void;
  onToggleSelectAll: () => void;
  onDeleteSelected: () => void;
  onCancelSelect: () => void;
};

export function BulkSelectBar({
  totalCount,
  selectedCount,
  selecting,
  onEnterSelect,
  onToggleSelectAll,
  onDeleteSelected,
  onCancelSelect,
}: BulkSelectBarProps) {
  const { colors } = useTheme();

  if (totalCount === 0) return null;

  if (!selecting) {
    return (
      <View style={styles.idleRow}>
        <AppText size={12} bold color={colors.muted}>
          {totalCount} {totalCount === 1 ? 'ITEM' : 'ITEMS'}
        </AppText>
        <Pressable
          accessibilityRole="button"
          onPress={onEnterSelect}
          style={[styles.pill, { backgroundColor: colors.surface }]}
        >
          <MaterialCommunityIcons
            name="checkbox-multiple-marked-outline"
            size={15}
            color={colors.primary}
          />
          <AppText size={12} bold color={colors.primary}>
            Select
          </AppText>
        </Pressable>
      </View>
    );
  }

  const allSelected = selectedCount > 0 && selectedCount >= totalCount;

  return (
    <View
      style={[
        styles.activeBar,
        { backgroundColor: colors.primaryBg, borderColor: colors.primary },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={allSelected ? 'Deselect all' : 'Select all'}
        onPress={onToggleSelectAll}
        style={[styles.pill, { backgroundColor: colors.card }]}
      >
        <MaterialCommunityIcons
          name={allSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
          size={16}
          color={colors.primary}
        />
        <AppText size={12} bold color={colors.primaryDark}>
          {allSelected ? 'None' : 'All'}
        </AppText>
      </Pressable>

      <View style={styles.rightBtns}>
        <Pressable
          accessibilityRole="button"
          disabled={selectedCount === 0}
          onPress={onDeleteSelected}
          style={[
            styles.pill,
            {
              backgroundColor: selectedCount > 0 ? colors.danger : colors.surface,
              opacity: selectedCount > 0 ? 1 : 0.5,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="trash-can-outline"
            size={15}
            color={selectedCount > 0 ? '#FFFFFF' : colors.muted}
          />
          <AppText size={12} bold color={selectedCount > 0 ? '#FFFFFF' : colors.muted}>
            Delete{selectedCount > 0 ? ` (${selectedCount})` : ''}
          </AppText>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={onCancelSelect}
          style={[styles.pill, { backgroundColor: colors.card }]}
        >
          <AppText size={12} semibold color={colors.primaryDark}>
            Cancel
          </AppText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  idleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  activeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs + 2,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    flexWrap: 'wrap',
  },
  rightBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
});
