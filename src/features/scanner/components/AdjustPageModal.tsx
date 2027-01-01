import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  applyImageAdjustments,
  isNativeAdjustAvailable,
} from '../services/imageTransformService';
import type { ScannedPage } from '../types';

type AdjustPageModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  onApplyUri: (newUri: string) => void;
  onClose: () => void;
};

function getLiveAdjustFilterStyle(brightness: number, contrast: number): ViewStyle | undefined {
  if (Math.abs(brightness) < 0.01 && Math.abs(contrast - 1) < 0.01) {
    return undefined;
  }
  const bFactor = Math.max(0.4, 1 + brightness);
  if (Platform.OS === 'web') {
    return { filter: `contrast(${contrast}) brightness(${bFactor})` } as ViewStyle;
  }
  return {
    filter: [{ contrast }, { brightness: bFactor }],
  };
}

export default function AdjustPageModal({
  visible,
  page,
  onApplyUri,
  onClose,
}: AdjustPageModalProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [brightness, setBrightness] = useState(0); // -0.4 .. +0.4
  const [contrast, setContrast] = useState(1); // 0.6 .. 1.6
  const [busy, setBusy] = useState(false);
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    if (visible) {
      setBrightness(0);
      setContrast(1);
      setBusy(false);
    }
  }, [visible, page?.id]);

  const supported = isNativeAdjustAvailable();
  const hasChanges = Math.abs(brightness) >= 0.01 || Math.abs(contrast - 1) >= 0.01;

  const handleApply = async () => {
    if (!page || busy) return;
    if (!hasChanges) {
      onClose();
      return;
    }
    const sid = sessionRef.current;
    setBusy(true);
    try {
      const result = await applyImageAdjustments(page.uri, brightness, contrast);
      if (sessionRef.current !== sid) return;
      if (result.status === 'applied') {
        onApplyUri(result.uri);
        onClose();
      } else if (result.status === 'unchanged') {
        onClose();
      } else {
        showToast(result.message, 'error');
      }
    } catch (err) {
      if (sessionRef.current !== sid) return;
      showToast(
        err instanceof Error ? err.message : 'Could not apply brightness & contrast',
        'error',
      );
    } finally {
      if (sessionRef.current === sid) setBusy(false);
    }
  };

  if (!page) return null;

  const brightnessPct = Math.round(brightness * 100);
  const contrastPct = Math.round((contrast - 1) * 100);
  const liveFilterStyle = getLiveAdjustFilterStyle(brightness, contrast);

  return (
    <BottomSheetModal
      visible={visible}
      title="Adjust Light & Contrast"
      subtitle="Fine-tune brightness and contrast 100% offline."
      onClose={onClose}
    >
      {!supported ? (
        <View style={[styles.warnBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <MaterialCommunityIcons name="alert-circle-outline" size={16} color="#F59E0B" />
          <AppText size={12} color={colors.muted} style={styles.flex}>
            Saving light &amp; contrast edits requires the native Android app build.
          </AppText>
        </View>
      ) : null}

      {/* Quick Presets */}
      <View style={styles.presetRow}>
        {(
          [
            { label: 'Reset', b: 0, c: 1 },
            { label: 'Bright', b: 0.15, c: 1.1 },
            { label: 'Crisp Text', b: 0.08, c: 1.35 },
            { label: 'Soft', b: 0.05, c: 0.9 },
          ] as const
        ).map((p) => (
          <Pressable
            key={p.label}
            accessibilityRole="button"
            onPress={() => {
              setBrightness(p.b);
              setContrast(p.c);
            }}
            style={[
              styles.presetChip,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <AppText size={12} semibold color={colors.text}>
              {p.label}
            </AppText>
          </Pressable>
        ))}
      </View>

      {/* Live Preview using exact brightness + contrast filter math */}
      <View style={styles.previewWrap}>
        <View style={[styles.previewFilterWrap, liveFilterStyle]}>
          <Image
            source={{ uri: page.uri }}
            resizeMode="contain"
            style={[
              styles.previewImg,
              page.rotation ? { transform: [{ rotate: `${page.rotation}deg` }] } : undefined,
            ]}
          />
        </View>
      </View>

      {/* Brightness Stepper */}
      <View style={[styles.controlRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.labelRow}>
          <MaterialCommunityIcons name="brightness-6" size={16} color={colors.primary} />
          <AppText size={13} semibold color={colors.text}>
            Brightness
          </AppText>
        </View>
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Decrease brightness"
            hitSlop={8}
            onPress={() => setBrightness((v) => Math.max(-0.4, Math.round((v - 0.05) * 100) / 100))}
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
          </Pressable>
          <AppText size={13} bold color={brightnessPct === 0 ? colors.muted : colors.primary} style={styles.val}>
            {brightnessPct > 0 ? `+${brightnessPct}%` : `${brightnessPct}%`}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Increase brightness"
            hitSlop={8}
            onPress={() => setBrightness((v) => Math.min(0.4, Math.round((v + 0.05) * 100) / 100))}
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="plus" size={16} color={colors.text} />
          </Pressable>
        </View>
      </View>

      {/* Contrast Stepper */}
      <View style={[styles.controlRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.labelRow}>
          <MaterialCommunityIcons name="contrast-box" size={16} color={colors.primary} />
          <AppText size={13} semibold color={colors.text}>
            Contrast
          </AppText>
        </View>
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Decrease contrast"
            hitSlop={8}
            onPress={() => setContrast((v) => Math.max(0.6, Math.round((v - 0.1) * 100) / 100))}
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
          </Pressable>
          <AppText size={13} bold color={contrastPct === 0 ? colors.muted : colors.primary} style={styles.val}>
            {contrastPct > 0 ? `+${contrastPct}%` : `${contrastPct}%`}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Increase contrast"
            hitSlop={8}
            onPress={() => setContrast((v) => Math.min(1.6, Math.round((v + 0.1) * 100) / 100))}
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="plus" size={16} color={colors.text} />
          </Pressable>
        </View>
      </View>

      <View style={styles.actionRow}>
        <AppButton label="Cancel" variant="secondary" onPress={onClose} style={styles.flex} />
        <AppButton
          label={busy ? 'Applying…' : 'Apply'}
          icon="check"
          disabled={busy || !supported || !hasChanges}
          onPress={() => void handleApply()}
          style={styles.flex}
        />
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  previewWrap: {
    width: '100%',
    height: 210,
    borderRadius: radius.md,
    backgroundColor: '#0F172A',
    overflow: 'hidden',
  },
  previewFilterWrap: {
    width: '100%',
    height: '100%',
  },
  previewImg: {
    width: '100%',
    height: '100%',
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  val: {
    minWidth: 44,
    textAlign: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  flex: { flex: 1 },
});
