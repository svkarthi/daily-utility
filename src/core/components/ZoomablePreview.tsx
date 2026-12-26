import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, useAnimatedStyle, useSharedValue, withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { radius } from '../theme';
import { MAX_ZOOM, anchoredOffset } from './ZoomSurface';
import { AppText } from './ui';

export type PreviewZoom = {
  scale: number;
  x: number;
  y: number;
};

const FIT: PreviewZoom = { scale: 1, x: 0.5, y: 0.5 };
const SPRING_BACK = { damping: 18, stiffness: 220, mass: 0.6 };

export function ZoomablePreview({
  children,
  onOpen,
  label,
  compact = false,
  style,
}: {
  children: ReactNode;
  onOpen: (zoom: PreviewZoom) => void;
  label: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const width = useSharedValue(0);
  const height = useSharedValue(0);
  const start = useSharedValue({ scale: 1, x: 0, y: 0, focalX: 0, focalY: 0 });
  const lastFocal = useSharedValue({ x: 0, y: 0 });
  const pinchActive = useSharedValue(false);
  const pinchEndedAt = useSharedValue(0);

  // Live preview: the content follows the fingers while pinching and hands the
  // final scale / focal point off to the full-screen viewer on release.
  const pinch = Gesture.Pinch()
    .onStart((event) => {
      cancelAnimation(scale);
      cancelAnimation(x);
      cancelAnimation(y);
      pinchActive.value = true;
      start.value = {
        scale: scale.value, x: x.value, y: y.value,
        focalX: event.focalX, focalY: event.focalY,
      };
      lastFocal.value = { x: event.focalX, y: event.focalY };
    })
    .onUpdate((event) => {
      const viewW = width.value;
      const viewH = height.value;
      if (viewW <= 0 || viewH <= 0) return;
      const origin = start.value;
      const next = Math.max(1, Math.min(MAX_ZOOM, origin.scale * event.scale));
      lastFocal.value = { x: event.focalX, y: event.focalY };
      x.value = anchoredOffset(origin.x, origin.focalX, event.focalX, viewW, origin.scale, next, viewW);
      y.value = anchoredOffset(origin.y, origin.focalY, event.focalY, viewH, origin.scale, next, viewH);
      scale.value = next;
    })
    .onFinalize((_event, success) => {
      if (!pinchActive.value) return;
      pinchActive.value = false;
      pinchEndedAt.value = Date.now();
      const viewW = width.value;
      const viewH = height.value;
      const currentScale = scale.value;
      if (success && viewW > 0 && viewH > 0 && currentScale > 1.08) {
        const focal = lastFocal.value;
        const contentX = (focal.x - viewW / 2 - x.value) / currentScale + viewW / 2;
        const contentY = (focal.y - viewH / 2 - y.value) / currentScale + viewH / 2;
        const zoom: PreviewZoom = {
          scale: Math.round(currentScale * 100) / 100,
          x: Math.max(0, Math.min(1, contentX / viewW)),
          y: Math.max(0, Math.min(1, contentY / viewH)),
        };
        scheduleOnRN(onOpen, zoom);
        scale.value = 1;
        x.value = 0;
        y.value = 0;
      } else {
        scale.value = withSpring(1, SPRING_BACK);
        x.value = withSpring(0, SPRING_BACK);
        y.value = withSpring(0, SPRING_BACK);
      }
    });

  const tap = Gesture.Tap().onEnd((_event, success) => {
    if (!success) return;
    if (Date.now() - pinchEndedAt.value < 300) return;
    scheduleOnRN(onOpen, FIT);
  });

  const contentStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, tap)}>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="You can also spread two fingers over the preview to enlarge it."
        onLayout={({ nativeEvent }) => {
          width.value = nativeEvent.layout.width;
          height.value = nativeEvent.layout.height;
        }}
        style={[style, styles.preview]}
      >
        <Animated.View testID="zoom-preview-content" style={[styles.content, contentStyle]}>
          {children}
        </Animated.View>
        <View pointerEvents="none" style={styles.badge}>
          <MaterialCommunityIcons name="magnify-plus-outline" size={14} color="#FFFFFF" />
          {!compact && <AppText size={11} semibold color="#FFFFFF">Tap or pinch to zoom</AppText>}
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  preview: { overflow: 'hidden' },
  content: { flexGrow: 1 },
  badge: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
});
