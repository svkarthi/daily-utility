import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import { splitSpreadImage } from '../services/imageTransformService';
import { renderPageForExport } from '../services/pageRenderService';
import type { ScannedPage } from '../types';
import { computeContainedRect, type ContainedRect } from '../utils/imageGeometry';
import PagePreviewImage from './PagePreviewImage';

type SplitSpreadModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  onApplySplit: (firstUri: string, secondUri: string) => void;
  onClose: () => void;
};

export default function SplitSpreadModal({
  visible,
  page,
  onApplySplit,
  onClose,
}: SplitSpreadModalProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [orientation, setOrientation] = useState<'vertical' | 'horizontal'>('vertical');
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [deshadowGutter, setDeshadowGutter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 300, height: 220 });
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const stageRef = useRef(stageSize);
  stageRef.current = stageSize;
  const orientationRef = useRef(orientation);
  orientationRef.current = orientation;
  const sessionRef = useRef(0);
  const imageRectRef = useRef<ContainedRect | null>(null);

  useEffect(() => {
    sessionRef.current += 1;
    if (visible) {
      setOrientation('vertical');
      setSplitRatio(0.5);
      setDeshadowGutter(true);
      setBusy(false);
      setNaturalSize(null);
    }
  }, [visible, page?.id]);

  const containedRect: ContainedRect =
    page && naturalSize
      ? computeContainedRect(
          stageSize.width,
          stageSize.height,
          naturalSize.width,
          naturalSize.height,
          page.rotation,
        )
      : { x: 0, y: 0, width: stageSize.width, height: stageSize.height };
  imageRectRef.current = containedRect;

  const updateFromTouch = (x: number, y: number) => {
    const { width, height } = stageRef.current;
    const rect = imageRectRef.current ?? { x: 0, y: 0, width, height };
    if (orientationRef.current === 'horizontal') {
      if (rect.height <= 0) return;
      const ratio = (y - rect.y) / rect.height;
      setSplitRatio(Math.max(0.2, Math.min(0.8, Math.round(ratio * 100) / 100)));
    } else {
      if (rect.width <= 0) return;
      const ratio = (x - rect.x) / rect.width;
      setSplitRatio(Math.max(0.2, Math.min(0.8, Math.round(ratio * 100) / 100)));
    }
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          updateFromTouch(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
        },
        onPanResponderMove: (evt) => {
          updateFromTouch(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
        },
      }),
    [],
  );

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      const next = { width, height };
      stageRef.current = next;
      setStageSize(next);
    }
  };

  const handleApply = async () => {
    if (!page || busy) return;
    const sid = sessionRef.current;
    setBusy(true);
    try {
      let sourceUri = page.uri;
      // Burn rotation and ALL annotations (sensitive and decorative) into the split source
      // pixels so the preview and both output halves are always consistent. Page filter stays
      // on the resulting pages (matching the live preview).
      const hasMarkupOrRotation = Boolean(
        (page.rotation && page.rotation % 360 !== 0) ||
          (page.annotations && page.annotations.length > 0),
      );
      if (hasMarkupOrRotation) {
        const rendered = await renderPageForExport(
          { ...page, filter: 'original' },
          { format: 'jpeg', quality: 'high' },
        );
        sourceUri = rendered.uri;
      }

      const { firstUri, secondUri } = await splitSpreadImage(sourceUri, {
        orientation,
        splitRatio,
        deshadowGutter,
      });
      if (sessionRef.current !== sid) return;
      onApplySplit(firstUri, secondUri);
      onClose();
    } catch (err) {
      if (sessionRef.current !== sid) return;
      showToast(err instanceof Error ? err.message : 'Could not split book spread', 'error');
    } finally {
      if (sessionRef.current === sid) setBusy(false);
    }
  };

  if (!page) return null;

  const pct = Math.round(splitRatio * 100);
  const verticalLineX = containedRect.x + containedRect.width * splitRatio;
  const horizontalLineY = containedRect.y + containedRect.height * splitRatio;

  return (
    <BottomSheetModal
      visible={visible}
      title="Split Book Spread"
      subtitle="Drag the line to split a 2-page spread into 2 clean pages 100% offline."
      onClose={onClose}
    >
      <View style={styles.chipRow}>
        <Chip
          label="Left / Right"
          icon="book-open-page-variant-outline"
          active={orientation === 'vertical'}
          onPress={() => setOrientation('vertical')}
        />
        <Chip
          label="Top / Bottom"
          icon="view-agenda-outline"
          active={orientation === 'horizontal'}
          onPress={() => setOrientation('horizontal')}
        />
        <Chip
          label="De-Shadow Spine"
          icon="white-balance-sunny"
          active={deshadowGutter}
          onPress={() => setDeshadowGutter((v) => !v)}
        />
      </View>

      {/* Interactive Split Stage */}
      <View
        testID="split-spread-stage"
        onLayout={handleLayout}
        {...panResponder.panHandlers}
        style={styles.stage}
      >
        <PagePreviewImage
          uri={page.uri}
          filter={page.filter}
          rotation={page.rotation}
          annotations={page.annotations}
          height={stageSize.height}
          frameWidth={stageSize.width}
          frameStyle={styles.stagePreview}
          onImageDimensions={setNaturalSize}
        />

        {/* Page 1 / Page 2 Badges */}
        <View
          pointerEvents="none"
          style={[styles.pageTag, { top: 8, left: 8 }]}
        >
          <AppText size={10} bold color="#FFFFFF">
            Page 1
          </AppText>
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.pageTag,
            orientation === 'vertical' ? { top: 8, right: 8 } : { bottom: 8, left: 8 },
          ]}
        >
          <AppText size={10} bold color="#FFFFFF">
            Page 2
          </AppText>
        </View>

        {/* Draggable Split Line */}
        {orientation === 'vertical' ? (
          <View
            pointerEvents="none"
            style={[
              styles.vLine,
              {
                left: verticalLineX,
                top: containedRect.y,
                height: containedRect.height,
              },
            ]}
          >
            <View style={styles.lineHandle}>
              <MaterialCommunityIcons name="arrow-left-right" size={14} color="#FFFFFF" />
            </View>
          </View>
        ) : (
          <View
            pointerEvents="none"
            style={[
              styles.hLine,
              {
                top: horizontalLineY,
                left: containedRect.x,
                width: containedRect.width,
              },
            ]}
          >
            <View style={styles.lineHandle}>
              <MaterialCommunityIcons name="arrow-up-down" size={14} color="#FFFFFF" />
            </View>
          </View>
        )}
      </View>

      {/* Fine Position Controls */}
      <View style={[styles.controlRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <AppText size={13} semibold color={colors.text}>
          Split Position
        </AppText>
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Move split line earlier"
            hitSlop={8}
            onPress={() => setSplitRatio((v) => Math.max(0.2, Math.round((v - 0.05) * 100) / 100))}
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
          </Pressable>
          <Pressable onPress={() => setSplitRatio(0.5)} hitSlop={6}>
            <AppText size={13} bold color={colors.primary} style={styles.val}>
              {pct}%
            </AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Move split line later"
            hitSlop={8}
            onPress={() => setSplitRatio((v) => Math.min(0.8, Math.round((v + 0.05) * 100) / 100))}
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="plus" size={16} color={colors.text} />
          </Pressable>
        </View>
      </View>

      <View style={styles.actionRow}>
        <AppButton label="Cancel" variant="secondary" onPress={onClose} style={styles.flex} />
        <AppButton
          label={busy ? 'Splitting…' : 'Split Into 2 Pages'}
          icon="content-cut"
          disabled={busy}
          onPress={() => void handleApply()}
          style={styles.flex}
        />
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  stage: {
    width: '100%',
    height: 220,
    borderRadius: radius.md,
    backgroundColor: '#0F172A',
    overflow: 'hidden',
    position: 'relative',
  },
  stagePreview: {
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: '#0F172A',
  },
  pageTag: {
    position: 'absolute',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
  },
  vLine: {
    position: 'absolute',
    width: 2,
    marginLeft: -1,
    backgroundColor: '#A78BFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hLine: {
    position: 'absolute',
    height: 2,
    marginTop: -1,
    backgroundColor: '#A78BFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lineHandle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#7C3AED',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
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
