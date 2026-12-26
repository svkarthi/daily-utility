import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, useAnimatedStyle, useSharedValue, withDecay, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { PreviewZoom } from './ZoomablePreview';

export const MAX_ZOOM = 5;

export function limitOffset(value: number, size: number, scale: number, content = size) {
  'worklet';
  const limit = Math.max(0, (content * scale - size) / 2);
  return Math.max(-limit, Math.min(limit, value));
}

export function anchoredOffset(
  offset: number, from: number, to: number, size: number, oldScale: number, scale: number, content = size,
) {
  'worklet';
  const center = size / 2;
  return limitOffset(to - center - (from - center - offset) * scale / oldScale, size, scale, content);
}

type Props = {
  uri: string;
  width: number;
  height: number;
  initialZoom?: PreviewZoom;
  request: { scale: number } | null;
  onZoom: (scale: number) => void;
  children: ReactNode;
};

export function ZoomSurface({ uri, width, height, initialZoom, request, onZoom, children }: Props) {
  const [aspect, setAspect] = useState<number>();
  useEffect(() => {
    let active = true;
    Image.getSize(uri, (w, h) => {
      if (active && w > 0 && h > 0) setAspect(w / h);
    }, () => { if (active) setAspect(undefined); });
    return () => { active = false; };
  }, [uri]);
  const photoWidth = aspect ? Math.min(width, height * aspect) : width;
  const photoHeight = aspect ? Math.min(height, width / aspect) : height;
  const scale = useSharedValue(initialZoom?.scale ?? 1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const start = useSharedValue({ scale: 1, x: 0, y: 0, focalX: 0, focalY: 0 });
  const canFling = useSharedValue(false);
  const pinching = useSharedValue(false);
  const lastDrag = useSharedValue({ x: 0, y: 0 });

  useLayoutEffect(() => {
    const initial = initialZoom?.scale ?? 1;
    scale.value = initial;
    x.value = limitOffset((0.5 - (initialZoom?.x ?? 0.5)) * width * initial, width, initial);
    y.value = limitOffset((0.5 - (initialZoom?.y ?? 0.5)) * height * initial, height, initial);
  }, [initialZoom, width, height, scale, x, y]);

  const appliedRequest = useRef<Props['request']>(null);
  useLayoutEffect(() => {
    if (!request || appliedRequest.current === request) return;
    appliedRequest.current = request;
    const ratio = request.scale / scale.value;
    x.value = withTiming(limitOffset(x.value * ratio, width, request.scale, photoWidth), { duration: 180 });
    y.value = withTiming(limitOffset(y.value * ratio, height, request.scale, photoHeight), { duration: 180 });
    scale.value = withTiming(request.scale, { duration: 180 });
  }, [request, width, height, photoWidth, photoHeight, appliedRequest, scale, x, y]);

  // Images can leave letterboxing when fitted. Keep blank margins out of the pan range.
  useLayoutEffect(() => {
    x.value = limitOffset(x.value, width, scale.value, photoWidth);
    y.value = limitOffset(y.value, height, scale.value, photoHeight);
  }, [width, height, photoWidth, photoHeight, scale, x, y]);

  const pinch = Gesture.Pinch()
    .onStart((event) => {
      cancelAnimation(x);
      cancelAnimation(y);
      cancelAnimation(scale);
      pinching.value = true;
      canFling.value = false;
      start.value = {
        x: x.value, y: y.value, scale: scale.value,
        focalX: event.focalX, focalY: event.focalY,
      };
    })
    .onUpdate((event) => {
      if (event.numberOfPointers !== 2) return;
      const origin = start.value;
      const next = Math.max(1, Math.min(MAX_ZOOM, origin.scale * event.scale));
      x.value = anchoredOffset(origin.x, origin.focalX, event.focalX, width, origin.scale, next, photoWidth);
      y.value = anchoredOffset(origin.y, origin.focalY, event.focalY, height, origin.scale, next, photoHeight);
      scale.value = next;
    })
    .onFinalize(() => {
      if (!pinching.value) return;
      pinching.value = false;
      scheduleOnRN(onZoom, scale.value);
    });

  // Keep the drag active through pointer changes. Translation is cumulative,
  // so consume only the latest delta when one finger remains.
  const pan = Gesture.Pan().averageTouches(true)
    .onBegin(() => {
      cancelAnimation(x);
      cancelAnimation(y);
      canFling.value = false;
      lastDrag.value = { x: 0, y: 0 };
    })
    .onUpdate((event) => {
      const previous = lastDrag.value;
      lastDrag.value = { x: event.translationX, y: event.translationY };
      if (pinching.value || event.numberOfPointers !== 1) return;
      canFling.value = true;
      x.value = limitOffset(x.value + event.translationX - previous.x, width, scale.value, photoWidth);
      y.value = limitOffset(y.value + event.translationY - previous.y, height, scale.value, photoHeight);
    })
    .onEnd((event) => {
      if (!canFling.value || pinching.value || scale.value <= 1 || event.numberOfPointers > 1) return;
      const maxX = Math.max(0, (photoWidth * scale.value - width) / 2);
      const maxY = Math.max(0, (photoHeight * scale.value - height) / 2);
      x.value = withDecay({ velocity: event.velocityX, clamp: [-maxX, maxX] });
      y.value = withDecay({ velocity: event.velocityY, clamp: [-maxY, maxY] });
    });

  const doubleTap = Gesture.Tap().numberOfTaps(2).maxDelay(300).onEnd((event, success) => {
    if (!success) return;
    const next = scale.value > 1 ? 1 : 2;
    x.value = withTiming(anchoredOffset(x.value, event.x, event.x, width, scale.value, next, photoWidth), { duration: 200 });
    y.value = withTiming(anchoredOffset(y.value, event.y, event.y, height, scale.value, next, photoHeight), { duration: 200 });
    scale.value = withTiming(next, { duration: 200 });
    scheduleOnRN(onZoom, next);
  });

  const transform = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
      <View style={styles.viewport} collapsable={false}>
        <Animated.View testID="zoom-content" style={[StyleSheet.absoluteFill, transform]} pointerEvents="none">
          {children}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({ viewport: { flex: 1, overflow: 'hidden' } });
