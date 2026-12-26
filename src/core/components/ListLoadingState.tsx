import { StyleSheet, View } from 'react-native';

import { radius, spacing, useTheme } from '../theme';
import { Skeleton } from './Skeleton';

type ListLoadingStateProps = {
  rows?: number;
};

/**
 * Placeholder cards shown while the local database hydrates on cold start,
 * preventing a false "No items yet" flash before persisted records load.
 */
export function ListLoadingState({ rows = 3 }: ListLoadingStateProps) {
  const { colors } = useTheme();

  return (
    <View
      accessibilityLabel="Loading your saved items"
      accessibilityRole="progressbar"
      style={styles.wrap}
    >
      {Array.from({ length: rows }).map((_, index) => (
        <View
          key={index}
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Skeleton height={52} width={52} borderRadius={radius.md} />
          <View style={styles.lines}>
            <Skeleton height={14} width="62%" />
            <Skeleton height={11} width="40%" />
            <Skeleton height={9} width="82%" />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm + 2 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.sm + 4,
  },
  lines: { flex: 1, gap: 8 },
});
