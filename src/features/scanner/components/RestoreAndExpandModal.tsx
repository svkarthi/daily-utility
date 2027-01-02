import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  expandCanvasImage,
  isNativeCanvasExpandAvailable,
  isNativeRestoreAvailable,
  restoreDocumentImage,
} from '../services/imageTransformService';
import { renderPageForExport } from '../services/pageRenderService';
import type { CanvasExpandAspect, ScannedPage } from '../types';
import { hasSensitiveMarkup } from '../utils/imageGeometry';
import PagePreviewImage from './PagePreviewImage';

type Mode = 'restore' | 'expand';

type RestoreAndExpandModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  initialMode?: Mode;
  onApplyUri: (newUri: string, meta?: { burnedMarkup?: boolean }) => void;
  onClose: () => void;
};

export default function RestoreAndExpandModal({
  visible,
  page,
  initialMode = 'restore',
  onApplyUri,
  onClose,
}: RestoreAndExpandModalProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [removeBleedThrough, setRemoveBleedThrough] = useState(true);
  const [despeckle, setDespeckle] = useState(true);
  const [preserveWarmPaper, setPreserveWarmPaper] = useState(false);
  const [strength, setStrength] = useState(0.75);

  const [aspect, setAspect] = useState<CanvasExpandAspect>('a4');
  const [scale, setScale] = useState(0.86);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);

  const [busy, setBusy] = useState(false);
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    if (visible) {
      setMode(initialMode);
      setRemoveBleedThrough(true);
      setDespeckle(true);
      setPreserveWarmPaper(false);
      setStrength(0.75);
      setAspect('a4');
      setScale(0.86);
      setOffsetX(0);
      setOffsetY(0);
      setBusy(false);
    }
  }, [visible, initialMode, page?.id]);

  const supported =
    mode === 'restore' ? isNativeRestoreAvailable() : isNativeCanvasExpandAvailable();

  const handleApply = async () => {
    if (!page || busy) return;
    const sid = sessionRef.current;
    setBusy(true);
    try {
      let sourceUri = page.uri;
      let burnedMarkup = false;

      // Safety invariant:
      // - For Restore: burn sensitive markup (redactions/whiteout/heal) BEFORE pixel processing.
      // - For Expand Canvas: geometry/aspect changes, so burn rotation and ALL annotations
      //   so signatures, stamps, highlights, and redactions never shift off target.
      const hasAnyAnnotations = Boolean(page.annotations && page.annotations.length > 0);
      const hasRotation = Boolean(page.rotation && page.rotation % 360 !== 0);
      const shouldBurn =
        hasSensitiveMarkup(page.annotations) ||
        (mode === 'expand' && (hasAnyAnnotations || hasRotation));
      if (shouldBurn) {
        const sanitized = await renderPageForExport(
          { ...page, filter: 'original' },
          { format: 'jpeg', quality: 'high' },
        );
        sourceUri = sanitized.uri;
        burnedMarkup = true;
      }

      const res =
        mode === 'restore'
          ? await restoreDocumentImage(sourceUri, {
              removeBleedThrough,
              despeckle,
              preserveWarmPaper,
              strength,
            })
          : await expandCanvasImage(sourceUri, aspect, offsetX, offsetY, scale);

      if (sessionRef.current !== sid) return;
      if (res.status === 'applied') {
        onApplyUri(res.uri, burnedMarkup ? { burnedMarkup: true } : undefined);
        onClose();
      } else if (res.status !== 'unchanged') {
        showToast(res.message, 'error');
      } else {
        onClose();
      }
    } catch (err) {
      if (sessionRef.current !== sid) return;
      showToast(
        err instanceof Error ? err.message : 'Could not process page',
        'error',
      );
    } finally {
      if (sessionRef.current === sid) setBusy(false);
    }
  };

  if (!page) return null;

  return (
    <BottomSheetModal
      visible={visible}
      title={mode === 'restore' ? 'Restore Document' : 'Expand Page Canvas'}
      subtitle={
        mode === 'restore'
          ? 'Remove bleed-through, dust specks, and shadows 100% offline.'
          : 'Extend cut-off margins to A4, Letter, or Square using matched paper tone.'
      }
      onClose={onClose}
    >
      <View style={styles.chipRow}>
        <Chip
          label="Restore"
          icon="broom"
          active={mode === 'restore'}
          onPress={() => setMode('restore')}
        />
        <Chip
          label="Expand Canvas"
          icon="arrow-expand-all"
          active={mode === 'expand'}
          onPress={() => setMode('expand')}
        />
      </View>

      <View style={styles.previewWrap}>
        <View
          style={[
            styles.previewFilterWrap,
            mode === 'expand'
              ? {
                  transform: [
                    { scale },
                    { translateX: offsetX * 60 },
                    { translateY: offsetY * 60 },
                  ],
                }
              : undefined,
          ]}
        >
          <PagePreviewImage
            uri={page.uri}
            filter={page.filter}
            rotation={page.rotation}
            annotations={page.annotations}
            height={180}
            frameStyle={styles.previewFrame}
          />
        </View>
      </View>
      <AppText size={10} color={colors.muted}>
        Approximate preview — saved output uses the full offline restoration pipeline.
      </AppText>

      {mode === 'restore' ? (
        <View style={styles.section}>
          <View style={styles.chipRow}>
            <Chip
              label="Bleed-Through"
              icon="layers-remove"
              active={removeBleedThrough}
              onPress={() => setRemoveBleedThrough((v) => !v)}
            />
            <Chip
              label="Despeckle"
              icon="auto-fix"
              active={despeckle}
              onPress={() => setDespeckle((v) => !v)}
            />
            <Chip
              label="Warm Paper"
              icon="palette-outline"
              active={preserveWarmPaper}
              onPress={() => setPreserveWarmPaper((v) => !v)}
            />
          </View>

          <View style={[styles.controlRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <AppText size={12} semibold color={colors.text}>
              De-Shadow Strength
            </AppText>
            <View style={styles.stepper}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease restore strength"
                hitSlop={6}
                onPress={() => setStrength((v) => Math.max(0, Math.round((v - 0.1) * 100) / 100))}
                style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <MaterialCommunityIcons name="minus" size={15} color={colors.text} />
              </Pressable>
              <AppText size={12} bold color={colors.primary} style={styles.val}>
                {Math.round(strength * 100)}%
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase restore strength"
                hitSlop={6}
                onPress={() => setStrength((v) => Math.min(1, Math.round((v + 0.1) * 100) / 100))}
                style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <MaterialCommunityIcons name="plus" size={15} color={colors.text} />
              </Pressable>
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.section}>
          <View style={styles.chipRow}>
            <Chip label="A4" active={aspect === 'a4'} onPress={() => setAspect('a4')} />
            <Chip label="Letter" active={aspect === 'letter'} onPress={() => setAspect('letter')} />
            <Chip label="Square" active={aspect === 'square'} onPress={() => setAspect('square')} />
          </View>

          <View style={[styles.controlRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <AppText size={12} semibold color={colors.text}>
              Content Scale
            </AppText>
            <View style={styles.stepper}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Shrink content on expanded page"
                hitSlop={6}
                onPress={() => setScale((v) => Math.max(0.55, Math.round((v - 0.05) * 100) / 100))}
                style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <MaterialCommunityIcons name="minus" size={15} color={colors.text} />
              </Pressable>
              <AppText size={12} bold color={colors.primary} style={styles.val}>
                {Math.round(scale * 100)}%
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Grow content on expanded page"
                hitSlop={6}
                onPress={() => setScale((v) => Math.min(0.98, Math.round((v + 0.05) * 100) / 100))}
                style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <MaterialCommunityIcons name="plus" size={15} color={colors.text} />
              </Pressable>
            </View>
          </View>

          <View style={styles.chipRow}>
            <Chip label="Left" active={offsetX < -0.1} onPress={() => setOffsetX(-0.25)} />
            <Chip label="Center" active={offsetX === 0 && offsetY === 0} onPress={() => { setOffsetX(0); setOffsetY(0); }} />
            <Chip label="Right" active={offsetX > 0.1} onPress={() => setOffsetX(0.25)} />
            <Chip label="Top" active={offsetY < -0.1} onPress={() => setOffsetY(-0.25)} />
            <Chip label="Bottom" active={offsetY > 0.1} onPress={() => setOffsetY(0.25)} />
          </View>
        </View>
      )}

      <View style={styles.actionRow}>
        <AppButton label="Cancel" variant="secondary" onPress={onClose} style={styles.flex} />
        <AppButton
          label={busy ? 'Applying…' : mode === 'restore' ? 'Restore Page' : 'Expand Canvas'}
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
  section: { gap: spacing.sm },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  previewWrap: {
    width: '100%',
    height: 180,
    borderRadius: radius.md,
    backgroundColor: '#F8F7F4',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewFilterWrap: {
    width: '100%',
    height: '100%',
  },
  previewFrame: {
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: 'transparent',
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
