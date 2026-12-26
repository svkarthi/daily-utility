import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, useAnimatedStyle, useSharedValue, withDecay, withSpring, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { PreviewZoom } from './ZoomablePreview';

export const MAX_ZOOM = 5;

const SPRING_BACK = { damping: 18, stiffness: 220, mass: 0.6 };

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

/**
 * Diminishing resistance past a boundary, so gestures feel elastic instead of
 * hitting a hard wall like a ScrollView. Asymptotically bounded by `dimension`.
 */
export function rubberBand(value: number, dimension: number, constant = 0.55) {
  'worklet';
  if (dimension <= 0 || value === 0) return 0;
  const sign = value < 0 ? -1 : 1;
  const distance = Math.abs(value);
  return sign * (1 - 1 / ((distance * constant) / dimension + 1)) * dimension;
}

export function elasticOffset(value: number, size: number, scale: number, content = size) {
  'worklet';
  const limit = Math.max(0, (content * scale - size) / 2);
  if (value > limit) return limit + rubberBand(value - limit, size);
  if (value < -limit) return -limit - rubberBand(-limit - value, size);
  return value;
}

/**
 * Chooses whether a horizontal drag / fling switches gallery items.
 * Returns 1 for next, -1 for previous, and 0 to snap back to the current item.
 */
export function resolveSwipe(
  offsetX: number, velocityX: number, width: number, canPrev: boolean, canNext: boolean,
) {
  'worklet';
  const threshold = Math.min(96, Math.max(48, width * 0.2));
  const flick = 600;
  if (offsetX <= -threshold || velocityX <= -flick) return canNext ? 1 : 0;
  if (offsetX >= threshold || velocityX >= flick) return canPrev ? -1 : 0;
  return 0;
}

/** Fits an image inside a viewport, accounting for 90°/270° page rotation. */
export function fitContent(width: number, height: number, aspect: number | undefined, rotation = 0) {
  if (!aspect || aspect <= 0 || width <= 0 || height <= 0) {
    return { width, height };
  }
  const sideways = Math.abs(rotation % 180) === 90;
  const displayAspect = sideways ? 1 / aspect : aspect;
  return {
    width: Math.min(width, height * displayAspect),
    height: Math.min(height, width / displayAspect),
  };
}

type Props = {
  uri: string;
  width: number;
  height: number;
  rotation?: number;
  initialZoom?: PreviewZoom;
  request: { scale: number } | null;
  onZoom: (scale: number) => void;
  /** Optional gallery mode: dragged horizontally at fit scale to switch images. */
  swipeOffset?: SharedValue<number>;
  canSwipePrev?: boolean;
  canSwipeNext?: boolean;
  onSwipe?: (direction: -1 | 1) => void;
  children: ReactNode;
};

export function ZoomSurface({
  uri,
  width,
  height,
  rotation = 0,
  initialZoom,
  request,
  onZoom,
  swipeOffset,
  canSwipePrev = false,
  canSwipeNext = false,
  onSwipe,
  children,
}: Props) {
  const [aspectState, setAspectState] = useState<{ uri: string; aspect: number } | null>(null);
  useEffect(() => {
    let active = true;
    try {
      Image.getSize(uri, (w, h) => {
        if (active && w > 0 && h > 0) setAspectState({ uri, aspect: w / h });
      }, () => { if (active) setAspectState(null); });
    } catch {
      setAspectState(null);
    }
    return () => { active = false; };
  }, [uri]);
  const aspect = aspectState?.uri === uri ? aspectState.aspect : undefined;
  const content = fitContent(width, height, aspect, rotation);
  const photoWidth = content.width;
  const photoHeight = content.height;
  const scale = useSharedValue(initialZoom?.scale ?? 1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const start = useSharedValue({ scale: 1, x: 0, y: 0, focalX: 0, focalY: 0 });
  const rawPos = useSharedValue({ x: 0, y: 0 });
  const canFling = useSharedValue(false);
  const pinching = useSharedValue(false);
  const lastDrag = useSharedValue({ x: 0, y: 0 });
  const axis = useSharedValue<'none' | 'x' | 'y'>('none');
  const swipeRaw = useSharedValue(0);

  useLayoutEffect(() => {
    const initial = initialZoom?.scale ?? 1;
    scale.value = initial;
    x.value = limitOffset((0.5 - (initialZoom?.x ?? 0.5)) * width * initial, width, initial, photoWidth);
    y.value = limitOffset((0.5 - (initialZoom?.y ?? 0.5)) * height * initial, height, initial, photoHeight);
    rawPos.value = { x: x.value, y: y.value };
  }, [initialZoom, width, height, scale, x, y, rawPos]);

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
    rawPos.value = { x: x.value, y: y.value };
  }, [width, height, photoWidth, photoHeight, scale, x, y, rawPos]);

  const pinch = Gesture.Pinch()
    .onStart((event) => {
      cancelAnimation(x);
      cancelAnimation(y);
      cancelAnimation(scale);
      if (swipeOffset) {
        cancelAnimation(swipeOffset);
        swipeOffset.value = 0;
      }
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
      rawPos.value = { x: x.value, y: y.value };
      scheduleOnRN(onZoom, scale.value);
    });

  // Keep the drag active through pointer changes. Translation is cumulative,
  // so consume only the latest delta when one finger remains.
  const pan = Gesture.Pan().averageTouches(true)
    .onBegin(() => {
      cancelAnimation(x);
      cancelAnimation(y);
      if (swipeOffset) cancelAnimation(swipeOffset);
      canFling.value = false;
      lastDrag.value = { x: 0, y: 0 };
      rawPos.value = { x: x.value, y: y.value };
      axis.value = 'none';
      swipeRaw.value = 0;
    })
    .onUpdate((event) => {
      const previous = lastDrag.value;
      lastDrag.value = { x: event.translationX, y: event.translationY };
      if (pinching.value || event.numberOfPointers !== 1) return;
      const dx = event.translationX - previous.x;
      const dy = event.translationY - previous.y;

      if (scale.value > 1.001) {
        canFling.value = true;
        rawPos.value = { x: rawPos.value.x + dx, y: rawPos.value.y + dy };
        x.value = elasticOffset(rawPos.value.x, width, scale.value, photoWidth);
        y.value = elasticOffset(rawPos.value.y, height, scale.value, photoHeight);
        return;
      }

      // At fit scale a horizontal drag hands off to the gallery when present;
      // otherwise both axes resist elastically and spring back on release.
      if (axis.value === 'none') {
        if (Math.abs(event.translationX) + Math.abs(event.translationY) < 6) return;
        axis.value = Math.abs(event.translationX) >= Math.abs(event.translationY) ? 'x' : 'y';
      }

      const galleryEnabled = Boolean(swipeOffset && onSwipe);
      if (axis.value === 'x' && galleryEnabled && swipeOffset) {
        swipeRaw.value += dx;
        const blockedAtStart = swipeRaw.value > 0 && !canSwipePrev;
        const blockedAtEnd = swipeRaw.value < 0 && !canSwipeNext;
        swipeOffset.value = blockedAtStart || blockedAtEnd
          ? rubberBand(swipeRaw.value, width)
          : swipeRaw.value;
      } else if (axis.value === 'x') {
        rawPos.value = { x: rawPos.value.x + dx, y: rawPos.value.y };
        x.value = rubberBand(rawPos.value.x, width);
      } else if (axis.value === 'y') {
        rawPos.value = { x: rawPos.value.x, y: rawPos.value.y + dy };
        y.value = rubberBand(rawPos.value.y, height);
      }
    })
    .onEnd((event) => {
      if (pinching.value || event.numberOfPointers > 1) return;

      if (scale.value <= 1.001) {
        if (swipeOffset && onSwipe && axis.value === 'x') {
          const direction = resolveSwipe(
            swipeRaw.value, event.velocityX, width, canSwipePrev, canSwipeNext,
          );
          if (direction !== 0) {
            scheduleOnRN(onSwipe, direction);
          } else {
            swipeOffset.value = withSpring(0, SPRING_BACK);
          }
        } else {
          if (swipeOffset) swipeOffset.value = withSpring(0, SPRING_BACK);
          x.value = withSpring(0, SPRING_BACK);
          y.value = withSpring(0, SPRING_BACK);
        }
        canFling.value = false;
        return;
      }

      if (!canFling.value) return;
      const maxX = Math.max(0, (photoWidth * scale.value - width) / 2);
      const maxY = Math.max(0, (photoHeight * scale.value - height) / 2);
      if (Math.abs(x.value) > maxX + 0.5) {
        x.value = withSpring(limitOffset(x.value, width, scale.value, photoWidth), SPRING_BACK);
      } else {
        x.value = withDecay({ velocity: event.velocityX, clamp: [-maxX, maxX] });
      }
      if (Math.abs(y.value) > maxY + 0.5) {
        y.value = withSpring(limitOffset(y.value, height, scale.value, photoHeight), SPRING_BACK);
      } else {
        y.value = withDecay({ velocity: event.velocityY, clamp: [-maxY, maxY] });
      }
    });

  const doubleTap = Gesture.Tap().numberOfTaps(2).maxDelay(300).onEnd((event, success) => {
    if (!success) return;
    cancelAnimation(x);
    cancelAnimation(y);
    cancelAnimation(scale);
    if (swipeOffset) {
      cancelAnimation(swipeOffset);
      swipeOffset.value = 0;
    }
    const next = scale.value > 1 ? 1 : 2;
    x.value = withTiming(anchoredOffset(x.value, event.x, event.x, width, scale.value, next, photoWidth), { duration: 200 });
    y.value = withTiming(anchoredOffset(y.value, event.y, event.y, height, scale.value, next, photoHeight), { duration: 200 });
    scale.value = withTiming(next, { duration: 200 });
    scheduleOnRN(onZoom, next);
  });

  const transform = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scale: scale.value },
    ],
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
