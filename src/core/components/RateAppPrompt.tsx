import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { radius, spacing, useTheme } from '../theme';
import { AppButton, AppText } from './ui';

type RateAppPromptProps = {
  visible: boolean;
  onRate: () => void;
  onLater: () => void;
  onNever: () => void;
};

export function RateAppPrompt({ visible, onRate, onLater, onNever }: RateAppPromptProps) {
  const { colors, isDark } = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onLater}
    >
      <View style={styles.backdrop}>
        <View
          accessibilityRole="alert"
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: isDark ? '#33294E' : '#F3EFFF' },
            ]}
          >
            <MaterialCommunityIcons name="star" size={32} color="#F59E0B" />
          </View>

          <AppText bold size={18} color={colors.text} style={styles.title}>
            Enjoying Daily Utility?
          </AppText>
          <AppText size={13.5} color={colors.muted} style={styles.body}>
            A quick rating on Google Play helps others discover the app and supports ongoing updates.
          </AppText>

          <View style={styles.actions}>
            <AppButton label="Rate" icon="star-outline" onPress={onRate} />
            <AppButton label="Later" variant="secondary" onPress={onLater} />
            <Pressable
              accessibilityRole="button"
              onPress={onNever}
              hitSlop={8}
              style={({ pressed }) => [styles.neverBtn, pressed && styles.pressed]}
            >
              <AppText size={12.5} semibold color={colors.muted}>
                No thanks
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 6, 22, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.lg,
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  title: {
    textAlign: 'center',
  },
  body: {
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 4,
  },
  actions: {
    width: '100%',
    gap: 8,
    marginTop: 4,
  },
  neverBtn: {
    alignSelf: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  pressed: {
    opacity: 0.65,
  },
});
