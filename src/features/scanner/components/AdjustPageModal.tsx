import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { AppButton, AppText } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import { applyImageAdjustments } from '../services/imageTransformService';
import type { ScannedPage } from '../types';

type AdjustPageModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  onApplyUri: (newUri: string) => void;
  onClose: () => void;
};

export default function AdjustPageModal({
  visible,
  page,
  onApplyUri,
  onClose,
}: AdjustPageModalProps) {
  const { colors } = useTheme();
  const [brightness, setBrightness] = useState(0); // -0.4 .. +0.4
  const [contrast, setContrast] = useState(1); // 0.6 .. 1.6
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) {
      setBrightness(0);
      setContrast(1);
      setBusy(false);
    }
  }, [visible, page?.id]);

  const handleApply = async () => {
    if (!page) return;
    setBusy(true);
    try {
      const nextUri = await applyImageAdjustments(page.uri, brightness, contrast);
      onApplyUri(nextUri);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  if (!page) return null;

  const brightnessPct = Math.round(brightness * 100);
  const contrastPct = Math.round((contrast - 1) * 100);
  const overlayAlpha = Math.min(0.35, Math.abs(brightness) * 0.75);

  return (
    <BottomSheetModal
      visible={visible}
      title="Adjust Light & Contrast"
      subtitle="Fine-tune brightness and contrast 100% offline."
      onClose={onClose}
    >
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

      {/* Preview with live brightness visual cue */}
      <View style={styles.previewWrap}>
        <Image source={{ uri: page.uri }} resizeMode="contain" style={styles.previewImg} />
        {overlayAlpha > 0.01 ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor:
                  brightness > 0
                    ? `rgba(255,255,255,${overlayAlpha})`
                    : `rgba(0,0,0,${overlayAlpha})`,
              },
            ]}
          />
        ) : null}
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
          disabled={busy}
          onPress={() => void handleApply()}
          style={styles.flex}
        />
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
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
