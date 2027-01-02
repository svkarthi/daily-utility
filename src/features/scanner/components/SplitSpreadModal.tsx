import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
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
import { hasSensitiveMarkup } from '../utils/imageGeometry';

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
  const stageRef = useRef(stageSize);
  stageRef.current = stageSize;
  const orientationRef = useRef(orientation);
  orientationRef.current = orientation;
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    if (visible) {
      setOrientation('vertical');
      setSplitRatio(0.5);
      setDeshadowGutter(true);
      setBusy(false);
    }
  }, [visible, page?.id]);

  const updateFromTouch = (x: number, y: number) => {
    const { width, height } = stageRef.current;
    if (orientationRef.current === 'horizontal') {
      if (height <= 0) return;
      setSplitRatio(Math.max(0.2, Math.min(0.8, Math.round((y / height) * 100) / 100)));
    } else {
      if (width <= 0) return;
      setSplitRatio(Math.max(0.2, Math.min(0.8, Math.round((x / width) * 100) / 100)));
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
      // Safety invariant: burn existing sensitive redactions/whiteout/heal into pixels BEFORE splitting
      if (hasSensitiveMarkup(page.annotations) || (page.rotation && page.rotation % 360 !== 0)) {
        const sanitized = await renderPageForExport(
          { ...page, filter: 'original' },
          { format: 'jpeg', quality: 'high' },
        );
        sourceUri = sanitized.uri;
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
        <Image
          source={{ uri: page.uri }}
          resizeMode="contain"
          style={[
            styles.stageImg,
            page.rotation ? { transform: [{ rotate: `${page.rotation}deg` }] } : undefined,
          ]}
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
            style={[styles.vLine, { left: `${pct}%` }]}
          >
            <View style={styles.lineHandle}>
              <MaterialCommunityIcons name="arrow-left-right" size={14} color="#FFFFFF" />
            </View>
          </View>
        ) : (
          <View
            pointerEvents="none"
            style={[styles.hLine, { top: `${pct}%` }]}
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
  stageImg: {
    width: '100%',
    height: '100%',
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
    top: 0,
    bottom: 0,
    width: 2,
    marginLeft: -1,
    backgroundColor: '#A78BFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hLine: {
    position: 'absolute',
    left: 0,
    right: 0,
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
