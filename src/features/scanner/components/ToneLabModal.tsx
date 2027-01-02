import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ViewStyle } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  applyToneRecipe,
  computeHistogram,
  isNativeToneLabAvailable,
  type HistogramResult,
} from '../services/imageTransformService';
import { renderPageForExport } from '../services/pageRenderService';
import {
  DEFAULT_TONE_RECIPE,
  type SavedEditPreset,
  type ScanFilter,
  type ScannedPage,
  type ToneCurvePreset,
  type ToneRecipe,
} from '../types';
import { hasSensitiveMarkup } from '../utils/imageGeometry';
import BeforeAfterCompare from './BeforeAfterCompare';
import PagePreviewImage from './PagePreviewImage';

type ToneLabModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  savedPresets?: SavedEditPreset[];
  onSavePreset?: (preset: SavedEditPreset) => void;
  onDeletePreset?: (presetId: string) => void;
  onApplyUri: (
    newUri: string,
    recipe: ToneRecipe,
    meta?: { burnedMarkup?: boolean; filter?: ScanFilter },
  ) => void;
  onClose: () => void;
};

const CURVE_PRESETS: { id: ToneCurvePreset; label: string }[] = [
  { id: 'none', label: 'Linear' },
  { id: 'sCurve', label: 'S-Curve' },
  { id: 'liftShadows', label: 'Lift Shadows' },
  { id: 'crispInk', label: 'Crisp Ink' },
];

const AUTO_ENHANCE_RECIPE: ToneRecipe = {
  blackPoint: 12,
  whitePoint: 242,
  gamma: 1.05,
  curvePreset: 'crispInk',
  temperature: 0,
  tint: 0,
  autoWhiteBalance: true,
  saturation: 1.05,
  sharpen: 0.35,
  deshadow: 0.5,
};

function getLivePreviewStyle(r: ToneRecipe): ViewStyle | undefined {
  const spanFactor = 255 / Math.max(40, r.whitePoint - r.blackPoint);
  const contrast = Math.max(0.6, Math.min(2.2, spanFactor * (r.curvePreset === 'sCurve' ? 1.12 : 1)));
  const brightness = Math.max(
    0.5,
    Math.min(1.8, (1 + (r.gamma - 1) * 0.25 + r.deshadow * 0.12 - r.blackPoint / 500)),
  );
  const saturate = Math.max(0, Math.min(2, r.saturation));
  if (Math.abs(contrast - 1) < 0.02 && Math.abs(brightness - 1) < 0.02 && Math.abs(saturate - 1) < 0.02) {
    return undefined;
  }
  if (Platform.OS === 'web') {
    return {
      filter: `contrast(${contrast.toFixed(2)}) brightness(${brightness.toFixed(2)}) saturate(${saturate.toFixed(2)})`,
    } as ViewStyle;
  }
  return {
    filter: [{ contrast }, { brightness }, { saturate }],
  };
}

function StepperRow({
  label,
  valueLabel,
  onDec,
  onInc,
}: {
  label: string;
  valueLabel: string;
  onDec: () => void;
  onInc: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.controlRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <AppText size={12} semibold color={colors.text}>
        {label}
      </AppText>
      <View style={styles.stepper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          hitSlop={6}
          onPress={onDec}
          style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
        >
          <MaterialCommunityIcons name="minus" size={15} color={colors.text} />
        </Pressable>
        <AppText size={12} bold color={colors.primary} style={styles.val}>
          {valueLabel}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          hitSlop={6}
          onPress={onInc}
          style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
        >
          <MaterialCommunityIcons name="plus" size={15} color={colors.text} />
        </Pressable>
      </View>
    </View>
  );
}

export default function ToneLabModal({
  visible,
  page,
  savedPresets = [],
  onSavePreset,
  onDeletePreset,
  onApplyUri,
  onClose,
}: ToneLabModalProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [recipe, setRecipe] = useState<ToneRecipe>(DEFAULT_TONE_RECIPE);
  const [histogram, setHistogram] = useState<HistogramResult | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [presetFilter, setPresetFilter] = useState<ScanFilter | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    const sid = sessionRef.current;
    if (visible && page) {
      setRecipe(DEFAULT_TONE_RECIPE);
      setPresetFilter(null);
      setActivePresetId(null);
      setCompareMode(false);
      setSavingPreset(false);
      setPresetName('');
      setBusy(false);
      void computeHistogram(page.uri)
        .then((hist) => {
          if (sessionRef.current === sid) setHistogram(hist);
        })
        .catch(() => {
          if (sessionRef.current === sid) setHistogram(null);
        });
    }
  }, [visible, page?.id, page?.uri]);

  const supported = isNativeToneLabAvailable();

  const updateRecipe = (patch: Partial<ToneRecipe>) => {
    setRecipe((prev) => ({ ...prev, ...patch }));
  };

  const handleApply = async () => {
    if (!page || busy) return;
    const sid = sessionRef.current;
    setBusy(true);
    try {
      let sourceUri = page.uri;
      let burnedMarkup = false;

      // Safety invariant: burn redactions/whiteout/heal BEFORE pixel-reading Tone Lab pass
      if (hasSensitiveMarkup(page.annotations)) {
        const sanitized = await renderPageForExport(
          { ...page, filter: 'original' },
          { format: 'jpeg', quality: 'high' },
        );
        sourceUri = sanitized.uri;
        burnedMarkup = true;
      }

      const res = await applyToneRecipe(sourceUri, recipe);
      if (sessionRef.current !== sid) return;
      if (res.status === 'applied') {
        const meta: { burnedMarkup?: boolean; filter?: ScanFilter } = {};
        if (burnedMarkup) meta.burnedMarkup = true;
        if (presetFilter) meta.filter = presetFilter;
        onApplyUri(res.uri, recipe, Object.keys(meta).length > 0 ? meta : undefined);
        onClose();
      } else if (res.status !== 'unchanged') {
        showToast(res.message, 'error');
      } else {
        onClose();
      }
    } catch (err) {
      if (sessionRef.current !== sid) return;
      showToast(err instanceof Error ? err.message : 'Tone Lab failed', 'error');
    } finally {
      if (sessionRef.current === sid) setBusy(false);
    }
  };

  const handleSavePreset = () => {
    if (!page || !onSavePreset) return;
    const clean = presetName.trim();
    if (!clean) return;
    onSavePreset({
      id: `preset_${Date.now()}`,
      name: clean,
      filter: page.filter,
      toneRecipe: recipe,
    });
    setPresetName('');
    setSavingPreset(false);
    showToast(`Saved preset “${clean}”`, 'success');
  };

  if (!page) return null;

  const previewStyle = getLivePreviewStyle(recipe);
  const rawImg = (
    <PagePreviewImage
      uri={page.uri}
      filter={page.filter}
      rotation={page.rotation}
      annotations={page.annotations}
      height={175}
      frameStyle={styles.previewFrame}
    />
  );
  const editedImg = <View style={[styles.previewFilterWrap, previewStyle]}>{rawImg}</View>;

  return (
    <BottomSheetModal
      visible={visible}
      title="Tone Lab"
      subtitle="Histogram, Levels, Curves, White Balance & Sharpen — 100% offline."
      onClose={onClose}
    >
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {/* Quick Actions: Auto Enhance, Reset, Compare, User Presets */}
        <View style={styles.chipRow}>
          <Chip
            label="Auto Enhance"
            icon="auto-fix"
            active={false}
            onPress={() => setRecipe(AUTO_ENHANCE_RECIPE)}
          />
          <Chip
            label="Reset"
            icon="restore"
            active={false}
            onPress={() => setRecipe(DEFAULT_TONE_RECIPE)}
          />
          <Chip
            label="Compare"
            icon="compare"
            active={compareMode}
            onPress={() => setCompareMode((v) => !v)}
          />
          {onSavePreset ? (
            <Chip
              label="Save Preset"
              icon="bookmark-plus-outline"
              active={savingPreset}
              onPress={() => setSavingPreset((v) => !v)}
            />
          ) : null}
        </View>

        {savingPreset ? (
          <View style={styles.presetSaveRow}>
            <TextInput
              value={presetName}
              onChangeText={setPresetName}
              placeholder="Preset name (e.g. Receipt, Contract)"
              placeholderTextColor={colors.muted}
              style={[
                styles.presetInput,
                { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
              ]}
            />
            <AppButton label="Save" onPress={handleSavePreset} disabled={!presetName.trim()} />
          </View>
        ) : null}

        {savedPresets.length > 0 ? (
          <View style={styles.chipRow}>
            {savedPresets.map((p) => (
              <View key={p.id} style={styles.presetItem}>
                <Chip
                  label={p.name}
                  icon="bookmark-outline"
                  active={activePresetId === p.id}
                  onPress={() => {
                    if (p.toneRecipe) setRecipe(p.toneRecipe);
                    setPresetFilter(p.filter);
                    setActivePresetId(p.id);
                  }}
                />
                {onDeletePreset ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete preset ${p.name}`}
                    hitSlop={6}
                    onPress={() => {
                      if (activePresetId === p.id) setActivePresetId(null);
                      onDeletePreset(p.id);
                    }}
                    style={styles.presetDeleteBtn}
                  >
                    <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.muted} />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        <AppText size={10} color={colors.muted}>
          Approximate live preview — saved output uses the full offline tone pipeline.
        </AppText>

        {/* Preview + Compare */}
        <View style={styles.previewWrap}>
          {compareMode ? (
            <BeforeAfterCompare
              before={rawImg}
              after={editedImg}
              height={175}
              beforeLabel="Before"
              afterLabel="Tone Lab"
            />
          ) : (
            editedImg
          )}
        </View>

        {/* Live Luminance Histogram */}
        {histogram ? (
          <View
            testID="tone-lab-histogram"
            style={[styles.histCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <View style={styles.histHeader}>
              <AppText size={11} bold color={colors.muted}>
                LUMINANCE HISTOGRAM
              </AppText>
              <AppText size={10} color={colors.muted}>
                Shadows {histogram.clipLowPct.toFixed(1)}% · Highlights {histogram.clipHighPct.toFixed(1)}%
              </AppText>
            </View>
            <View style={styles.histBars}>
              {histogram.bins.map((val, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.histBar,
                    {
                      height: Math.max(2, Math.round(val * 36)),
                      backgroundColor:
                        idx < 3 && histogram.clipLowPct > 5
                          ? '#EF4444'
                          : idx > 60 && histogram.clipHighPct > 10
                            ? '#F59E0B'
                            : colors.primary,
                    },
                  ]}
                />
              ))}
            </View>
          </View>
        ) : null}

        {/* Curve Presets */}
        <View style={styles.chipRow}>
          <AppText size={11} bold color={colors.muted}>
            CURVE:
          </AppText>
          {CURVE_PRESETS.map((c) => (
            <Chip
              key={c.id}
              label={c.label}
              active={recipe.curvePreset === c.id}
              onPress={() => updateRecipe({ curvePreset: c.id })}
            />
          ))}
        </View>

        {/* Levels */}
        <StepperRow
          label="Black Point"
          valueLabel={`${recipe.blackPoint}`}
          onDec={() => updateRecipe({ blackPoint: Math.max(0, recipe.blackPoint - 5) })}
          onInc={() =>
            updateRecipe({ blackPoint: Math.min(recipe.whitePoint - 20, Math.min(80, recipe.blackPoint + 5)) })
          }
        />
        <StepperRow
          label="Midtone Gamma"
          valueLabel={recipe.gamma.toFixed(2)}
          onDec={() => updateRecipe({ gamma: Math.max(0.5, Math.round((recipe.gamma - 0.1) * 100) / 100) })}
          onInc={() => updateRecipe({ gamma: Math.min(2.0, Math.round((recipe.gamma + 0.1) * 100) / 100) })}
        />
        <StepperRow
          label="White Point"
          valueLabel={`${recipe.whitePoint}`}
          onDec={() =>
            updateRecipe({ whitePoint: Math.max(recipe.blackPoint + 20, Math.max(175, recipe.whitePoint - 5)) })
          }
          onInc={() => updateRecipe({ whitePoint: Math.min(255, recipe.whitePoint + 5) })}
        />

        {/* White Balance */}
        <View style={styles.chipRow}>
          <Chip
            label="Auto White Balance"
            icon="white-balance-auto"
            active={recipe.autoWhiteBalance}
            onPress={() => updateRecipe({ autoWhiteBalance: !recipe.autoWhiteBalance })}
          />
        </View>
        <StepperRow
          label="Temperature"
          valueLabel={recipe.temperature > 0 ? `+${recipe.temperature}` : `${recipe.temperature}`}
          onDec={() => updateRecipe({ temperature: Math.max(-40, recipe.temperature - 5) })}
          onInc={() => updateRecipe({ temperature: Math.min(40, recipe.temperature + 5) })}
        />
        <StepperRow
          label="Tint"
          valueLabel={recipe.tint > 0 ? `+${recipe.tint}` : `${recipe.tint}`}
          onDec={() => updateRecipe({ tint: Math.max(-40, recipe.tint - 5) })}
          onInc={() => updateRecipe({ tint: Math.min(40, recipe.tint + 5) })}
        />

        {/* Colour & Detail */}
        <StepperRow
          label="Saturation"
          valueLabel={`${Math.round(recipe.saturation * 100)}%`}
          onDec={() =>
            updateRecipe({ saturation: Math.max(0, Math.round((recipe.saturation - 0.1) * 100) / 100) })
          }
          onInc={() =>
            updateRecipe({ saturation: Math.min(1.8, Math.round((recipe.saturation + 0.1) * 100) / 100) })
          }
        />
        <StepperRow
          label="Sharpen"
          valueLabel={`${Math.round(recipe.sharpen * 100)}%`}
          onDec={() =>
            updateRecipe({ sharpen: Math.max(0, Math.round((recipe.sharpen - 0.1) * 100) / 100) })
          }
          onInc={() =>
            updateRecipe({ sharpen: Math.min(1, Math.round((recipe.sharpen + 0.1) * 100) / 100) })
          }
        />
        <StepperRow
          label="De-Shadow"
          valueLabel={`${Math.round(recipe.deshadow * 100)}%`}
          onDec={() =>
            updateRecipe({ deshadow: Math.max(0, Math.round((recipe.deshadow - 0.1) * 100) / 100) })
          }
          onInc={() =>
            updateRecipe({ deshadow: Math.min(1, Math.round((recipe.deshadow + 0.1) * 100) / 100) })
          }
        />
      </ScrollView>

      <View style={styles.actionRow}>
        <AppButton label="Cancel" variant="secondary" onPress={onClose} style={styles.flex} />
        <AppButton
          label={busy ? 'Applying…' : 'Apply Tone Lab'}
          icon="check"
          disabled={busy || !supported}
          onPress={() => void handleApply()}
          style={styles.flex}
        />
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 440 },
  scrollContent: { gap: spacing.sm, paddingBottom: spacing.xs },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  presetSaveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  presetInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
  },
  previewWrap: {
    width: '100%',
    height: 175,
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
  presetItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  presetDeleteBtn: {
    padding: 2,
    marginLeft: -2,
  },
  histCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 8,
    gap: 6,
  },
  histHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  histBars: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 1,
  },
  histBar: {
    flex: 1,
    borderTopLeftRadius: 1,
    borderTopRightRadius: 1,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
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
