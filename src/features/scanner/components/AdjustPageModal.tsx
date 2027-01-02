import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  applyImageAdjustments,
  deshadowImage,
  isNativeAdjustAvailable,
  isNativeDeshadowAvailable,
} from '../services/imageTransformService';
import { renderPageForExport } from '../services/pageRenderService';
import type { ScannedPage } from '../types';
import { hasSensitiveMarkup } from '../utils/imageGeometry';
import BeforeAfterCompare from './BeforeAfterCompare';
import PagePreviewImage from './PagePreviewImage';

type AdjustPageModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  onApplyUri: (newUri: string, meta?: { burnedMarkup?: boolean }) => void;
  onClose: () => void;
};

function getLiveAdjustFilterStyle(
  brightness: number,
  contrast: number,
  deshadowStrength: number,
): ViewStyle | undefined {
  const hasBC = Math.abs(brightness) >= 0.01 || Math.abs(contrast - 1) >= 0.01;
  const hasDs = deshadowStrength >= 0.01;
  if (!hasBC && !hasDs) {
    return undefined;
  }
  // Approximate live De-Shadow lift in preview until native illumination pass runs on Apply
  const dsBoostB = hasDs ? 1 + deshadowStrength * 0.14 : 1;
  const dsBoostC = hasDs ? 1 + deshadowStrength * 0.12 : 1;
  const bFactor = Math.max(0.4, (1 + brightness) * dsBoostB);
  const cFactor = contrast * dsBoostC;
  if (Platform.OS === 'web') {
    return { filter: `contrast(${cFactor.toFixed(2)}) brightness(${bFactor.toFixed(2)})` } as ViewStyle;
  }
  return {
    filter: [{ contrast: cFactor }, { brightness: bFactor }],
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
  const [deshadowStrength, setDeshadowStrength] = useState(0); // 0 .. 1
  const [compareMode, setCompareMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    if (visible) {
      setBrightness(0);
      setContrast(1);
      setDeshadowStrength(0);
      setCompareMode(false);
      setBusy(false);
    }
  }, [visible, page?.id]);

  const adjustSupported = isNativeAdjustAvailable();
  const deshadowSupported = isNativeDeshadowAvailable();
  const supported = adjustSupported || deshadowSupported;
  const hasBCChanges = Math.abs(brightness) >= 0.01 || Math.abs(contrast - 1) >= 0.01;
  const hasDeshadow = deshadowStrength >= 0.01;
  const hasChanges = hasBCChanges || hasDeshadow;

  const handleApply = async () => {
    if (!page || busy) return;
    if (!hasChanges) {
      onClose();
      return;
    }
    const sid = sessionRef.current;
    setBusy(true);
    try {
      let workingUri = page.uri;
      let burnedMarkup = false;

      // Safety invariant: burn existing sensitive redactions/whiteout/heal BEFORE destructive De-Shadow
      if (hasDeshadow && hasSensitiveMarkup(page.annotations)) {
        const sanitized = await renderPageForExport(
          { ...page, filter: 'original' },
          { format: 'jpeg', quality: 'high' },
        );
        workingUri = sanitized.uri;
        burnedMarkup = true;
      }

      if (hasDeshadow) {
        const dsRes = await deshadowImage(workingUri, deshadowStrength);
        if (sessionRef.current !== sid) return;
        if (dsRes.status === 'applied') {
          workingUri = dsRes.uri;
        } else if (dsRes.status !== 'unchanged') {
          showToast(dsRes.message, 'error');
          return;
        }
      }

      if (hasBCChanges) {
        const adjRes = await applyImageAdjustments(workingUri, brightness, contrast);
        if (sessionRef.current !== sid) return;
        if (adjRes.status === 'applied') {
          workingUri = adjRes.uri;
        } else if (adjRes.status !== 'unchanged') {
          showToast(adjRes.message, 'error');
          return;
        }
      }

      if (workingUri !== page.uri) {
        if (burnedMarkup) {
          onApplyUri(workingUri, { burnedMarkup: true });
        } else {
          onApplyUri(workingUri);
        }
      }
      onClose();
    } catch (err) {
      if (sessionRef.current !== sid) return;
      showToast(
        err instanceof Error ? err.message : 'Could not apply light & shadow adjustments',
        'error',
      );
    } finally {
      if (sessionRef.current === sid) setBusy(false);
    }
  };

  if (!page) return null;

  const brightnessPct = Math.round(brightness * 100);
  const contrastPct = Math.round((contrast - 1) * 100);
  const deshadowPct = Math.round(deshadowStrength * 100);
  const liveFilterStyle = getLiveAdjustFilterStyle(brightness, contrast, deshadowStrength);

  const rawPreview = (
    <PagePreviewImage
      uri={page.uri}
      filter={page.filter}
      rotation={page.rotation}
      annotations={page.annotations}
      height={210}
      frameStyle={styles.previewFrame}
    />
  );

  const editedPreview = (
    <View style={[styles.previewFilterWrap, liveFilterStyle]}>{rawPreview}</View>
  );

  return (
    <BottomSheetModal
      visible={visible}
      title="Adjust Light & De-Shadow"
      subtitle="Flatten paper shadows and fine-tune light 100% offline."
      onClose={onClose}
    >
      {!supported ? (
        <View style={[styles.warnBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <MaterialCommunityIcons name="alert-circle-outline" size={16} color="#F59E0B" />
          <AppText size={12} color={colors.muted} style={styles.flex}>
            Saving light &amp; De-Shadow edits requires the native Android app build.
          </AppText>
        </View>
      ) : null}

      {/* Quick Presets + Compare Toggle */}
      <View style={styles.presetRow}>
        {(
          [
            { label: 'Reset', b: 0, c: 1, ds: 0 },
            { label: 'Flat Paper', b: 0, c: 1.05, ds: 0.8 },
            { label: 'Bright', b: 0.15, c: 1.1, ds: 0 },
            { label: 'Crisp Text', b: 0.08, c: 1.35, ds: 0.5 },
            { label: 'Soft', b: 0.05, c: 0.9, ds: 0 },
          ] as const
        ).map((p) => (
          <Pressable
            key={p.label}
            accessibilityRole="button"
            onPress={() => {
              setBrightness(p.b);
              setContrast(p.c);
              setDeshadowStrength(p.ds);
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Compare before and after"
          onPress={() => setCompareMode((v) => !v)}
          style={[
            styles.presetChip,
            styles.compareChip,
            {
              backgroundColor: compareMode ? colors.primary : colors.surface,
              borderColor: compareMode ? colors.primary : colors.border,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="compare"
            size={13}
            color={compareMode ? '#FFFFFF' : colors.text}
          />
          <AppText size={12} semibold color={compareMode ? '#FFFFFF' : colors.text}>
            Compare
          </AppText>
        </Pressable>
      </View>

      {/* Live Preview or Split-Screen Before / After Compare Slider */}
      <View style={styles.previewWrap}>
        {compareMode ? (
          <BeforeAfterCompare
            before={rawPreview}
            after={editedPreview}
            height={210}
            beforeLabel="Original"
            afterLabel="Adjusted"
          />
        ) : (
          editedPreview
        )}
      </View>
      <AppText size={10} color={colors.muted}>
        Approximate preview — saved output uses native illumination flattening.
      </AppText>

      {/* One-Tap De-Shadow Toggle + Strength Stepper */}
      <View style={[styles.controlRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle De-Shadow"
          onPress={() => setDeshadowStrength((v) => (v > 0 ? 0 : 0.75))}
          style={styles.labelRow}
        >
          <MaterialCommunityIcons
            name="white-balance-sunny"
            size={16}
            color={hasDeshadow ? colors.primary : colors.muted}
          />
          <AppText size={13} semibold color={colors.text}>
            De-Shadow
          </AppText>
        </Pressable>
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Decrease De-Shadow strength"
            hitSlop={8}
            onPress={() =>
              setDeshadowStrength((v) => Math.max(0, Math.round((v - 0.1) * 100) / 100))
            }
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
          </Pressable>
          <AppText
            size={13}
            bold
            color={deshadowPct === 0 ? colors.muted : colors.primary}
            style={styles.val}
          >
            {deshadowPct}%
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Increase De-Shadow strength"
            hitSlop={8}
            onPress={() =>
              setDeshadowStrength((v) => Math.min(1, Math.round((v + 0.1) * 100) / 100))
            }
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="plus" size={16} color={colors.text} />
          </Pressable>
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
    alignItems: 'center',
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  compareChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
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
  previewFrame: {
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: '#0F172A',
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
