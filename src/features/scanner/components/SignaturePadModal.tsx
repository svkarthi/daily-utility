import { useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { AppButton, AppText } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  buildSignatureSvg,
  strokeToSvgPath,
  type SignatureStroke,
} from '../utils/docUtils';

type Stroke = SignatureStroke;

const INK_COLORS = [
  { id: 'black', label: 'Black', hex: '#0F172A' },
  { id: 'blue', label: 'Blue Ink', hex: '#1D4ED8' },
  { id: 'navy', label: 'Navy', hex: '#1E3A5F' },
];

type SignaturePadModalProps = {
  visible: boolean;
  onClose: () => void;
  onSaveSignature: (svgMarkup: string) => void;
};

export default function SignaturePadModal({
  visible,
  onClose,
  onSaveSignature,
}: SignaturePadModalProps) {
  const { colors } = useTheme();
  const [inkColor, setInkColor] = useState(INK_COLORS[1].hex);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [padSize, setPadSize] = useState({ width: 320, height: 170 });

  const inkRef = useRef(inkColor);
  inkRef.current = inkColor;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          setStrokes((prev) => [
            ...prev,
            { color: inkRef.current, points: [{ x: locationX, y: locationY }] },
          ]);
        },
        onPanResponderMove: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          setStrokes((prev) => {
            if (prev.length === 0) return prev;
            const last = prev[prev.length - 1];
            const updated: Stroke = {
              ...last,
              points: [...last.points, { x: locationX, y: locationY }],
            };
            return [...prev.slice(0, -1), updated];
          });
        },
      }),
    [],
  );

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setPadSize({ width, height });
    }
  };

  const handleSave = () => {
    if (strokes.length === 0) return;
    const svg = buildSignatureSvg(strokes, padSize.width, padSize.height);
    onSaveSignature(svg);
    setStrokes([]);
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="Draw Your Signature"
      subtitle="Saved once on your device so you can stamp it on any scanned form."
      onClose={onClose}
    >
      <View style={styles.inkRow}>
        <AppText size={12} bold color={colors.muted}>
          INK:
        </AppText>
        {INK_COLORS.map((ink) => (
          <Pressable
            key={ink.id}
            onPress={() => setInkColor(ink.hex)}
            style={[
              styles.inkPill,
              {
                borderColor: inkColor === ink.hex ? colors.primary : colors.border,
                backgroundColor: colors.surface,
              },
            ]}
          >
            <View style={[styles.inkDot, { backgroundColor: ink.hex }]} />
            <AppText size={12} semibold color={colors.text}>
              {ink.label}
            </AppText>
          </Pressable>
        ))}
      </View>

      <View
        onLayout={handleLayout}
        {...panResponder.panHandlers}
        style={[
          styles.pad,
          { borderColor: colors.border, backgroundColor: '#FFFFFF' },
        ]}
      >
        <Svg width="100%" height="100%">
          {strokes.map((s, idx) => (
            <Path
              key={idx}
              d={strokeToSvgPath(s.points)}
              stroke={s.color}
              strokeWidth={3.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          ))}
        </Svg>
        {strokes.length === 0 ? (
          <View pointerEvents="none" style={styles.placeholderWrap}>
            <AppText size={13} color="#94A3B8">
              Sign here with your finger or mouse
            </AppText>
          </View>
        ) : null}
        <View pointerEvents="none" style={styles.signLine} />
      </View>

      <View style={styles.btnRow}>
        <AppButton
          label="Undo"
          icon="undo"
          variant="secondary"
          disabled={strokes.length === 0}
          onPress={() => setStrokes((prev) => prev.slice(0, -1))}
          style={styles.flex}
        />
        <AppButton
          label="Clear"
          icon="eraser"
          variant="secondary"
          disabled={strokes.length === 0}
          onPress={() => setStrokes([])}
          style={styles.flex}
        />
      </View>

      <AppButton
        label="Save & Use Signature"
        icon="check"
        disabled={strokes.length === 0}
        onPress={handleSave}
      />
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  inkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  inkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1.5,
  },
  inkDot: { width: 12, height: 12, borderRadius: 6 },
  pad: {
    width: '100%',
    height: 175,
    borderRadius: radius.md,
    borderWidth: 1.5,
    overflow: 'hidden',
    position: 'relative',
  },
  placeholderWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signLine: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 34,
    height: 1,
    backgroundColor: '#E2E8F0',
  },
  btnRow: { flexDirection: 'row', gap: spacing.sm },
});
