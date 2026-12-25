import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
} from 'react-native';
import {
  GestureHandlerRootView,
  LegacyScrollView as ScrollView,
  PinchGestureHandler,
  State,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, spacing } from '../theme';
import { AppText } from './ui';
import type { PreviewZoom } from './ZoomablePreview';

export type LightboxImageItem = {
  uri: string;
  label?: string;
};

type ImageLightboxModalProps = {
  visible: boolean;
  images: LightboxImageItem[];
  initialIndex?: number;
  initialZoom?: PreviewZoom;
  keepZoomBetweenImages?: boolean;
  title?: string;
  renderImage?: (index: number, size: { width: number; height: number }) => ReactNode;
  onClose: () => void;
};

const ZOOM_STEPS = [1, 2, 3] as const;
const MAX_ZOOM = 5;

export function ImageLightboxModal({
  visible,
  images,
  initialIndex = 0,
  initialZoom,
  keepZoomBetweenImages = false,
  title,
  renderImage,
  onClose,
}: ImageLightboxModalProps) {
  const { top, bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [selectedIndex, setIndex] = useState(initialIndex);
  const [camera, setCamera] = useState({ scale: 1, x: 0, y: 0 });
  const zoom = camera.scale;
  const [viewport, setViewport] = useState<{ width: number; height: number }>();
  const offset = useRef({ x: 0, y: 0 });
  const pinchStart = useRef<{
    scale: number;
    x: number;
    y: number;
    focalX: number;
    focalY: number;
  } | null>(null);
  const pinchLast = useRef<{ scale: number; focalX: number; focalY: number } | null>(null);
  const pinchScaleAnim = useRef(new Animated.Value(1)).current;
  const pinchTxAnim = useRef(new Animated.Value(0)).current;
  const pinchTyAnim = useRef(new Animated.Value(0)).current;
  const pinchRef = useRef<PinchGestureHandler>(null);
  const horizontalScroll = useRef<ScrollView>(null);
  const verticalScroll = useRef<ScrollView>(null);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    if (visible) {
      lastTapRef.current = 0;
      setIndex(initialIndex);
      const scale = initialZoom?.scale ?? 1;
      setCamera({
        scale,
        x: (initialZoom?.x ?? 0.5) * scale - 0.5,
        y: (initialZoom?.y ?? 0.5) * scale - 0.5,
      });
    }
  }, [visible, initialIndex, initialZoom, images.length]);

  useLayoutEffect(() => {
    if (!visible || !viewport) return;
    const scroll = {
      x: Math.max(0, Math.min(camera.x * viewport.width, viewport.width * (zoom - 1))),
      y: Math.max(0, Math.min(camera.y * viewport.height, viewport.height * (zoom - 1))),
    };
    const frame = requestAnimationFrame(() => {
      offset.current = scroll;
      horizontalScroll.current?.scrollTo({ x: scroll.x, animated: false });
      verticalScroll.current?.scrollTo({ y: scroll.y, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [camera, viewport, visible, zoom]);

  if (images.length === 0) return null;
  const index = Math.max(0, Math.min(selectedIndex, images.length - 1));
  const current = images[index];

  const imageSize = {
    width: (viewport?.width ?? width) * zoom,
    height: Math.max(1, viewport?.height ?? height - 180) * zoom,
  };
  const zoomAt = (
    scale: number,
    x: number,
    y: number,
    startScale = zoom,
    sourceX = x + offset.current.x,
    sourceY = y + offset.current.y,
  ) => {
    const nextScale = Math.max(1, Math.min(MAX_ZOOM, scale));
    const baseWidth = viewport?.width ?? width;
    const baseHeight = Math.max(1, viewport?.height ?? height - 180);
    const zoomRatio = nextScale / startScale;
    setCamera({
      scale: nextScale,
      x: (sourceX * zoomRatio - x) / baseWidth,
      y: (sourceY * zoomRatio - y) / baseHeight,
    });
  };

  const zoomFromCenter = (scale: number) => {
    zoomAt(scale, (viewport?.width ?? width) / 2, (viewport?.height ?? height - 180) / 2);
  };

  const handleImagePress = (event: GestureResponderEvent) => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      const { locationX, locationY } = event.nativeEvent;
      zoomAt(zoom > 1 ? 1 : 2, locationX - offset.current.x, locationY - offset.current.y);
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  const changeImage = (next: number) => {
    setIndex(next);
    lastTapRef.current = 0;
    if (!keepZoomBetweenImages) zoomFromCenter(1);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <GestureHandlerRootView
        style={[
          styles.backdrop,
          { paddingTop: Math.max(top, spacing.md), paddingBottom: Math.max(bottom, spacing.md) },
        ]}
      >
        {/* Top Toolbar */}
        <View style={styles.topBar}>
          <View style={styles.flex}>
            {title ? (
              <AppText bold size={15} color="#F8FAFC" numberOfLines={1}>
                {title}
              </AppText>
            ) : null}
            <AppText size={12} color="#94A3B8">
              {current.label ?? (images.length > 1
                ? `Image ${index + 1} of ${images.length}`
                : Platform.OS === 'web'
                  ? 'Double-tap or use zoom controls'
                  : 'Pinch or double-tap to zoom')}
            </AppText>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close full-screen viewer"
            onPress={onClose}
            style={styles.closeBtn}
          >
            <MaterialCommunityIcons name="close" size={22} color="#FFFFFF" />
          </Pressable>
        </View>

        <View style={styles.zoomBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom out"
            disabled={zoom <= 1}
            onPress={() => zoomFromCenter(zoom - 0.5)}
            style={[styles.zoomChip, zoom <= 1 && styles.disabled]}
          >
            <MaterialCommunityIcons name="magnify-minus-outline" size={20} color="#FFFFFF" />
          </Pressable>
          {ZOOM_STEPS.map((z) => (
            <Pressable
              key={z}
              accessibilityRole="button"
              accessibilityLabel={z === 1 ? 'Reset zoom to fit' : `Zoom to ${z} times`}
              accessibilityState={{ selected: zoom === z }}
              onPress={() => zoomFromCenter(z)}
              style={[
                styles.zoomChip,
                zoom === z && styles.zoomChipActive,
              ]}
            >
              <AppText size={12} bold color="#FFFFFF">
                {z}×
              </AppText>
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom in"
            disabled={zoom >= MAX_ZOOM}
            onPress={() => zoomFromCenter(zoom + 0.5)}
            style={[styles.zoomChip, zoom >= MAX_ZOOM && styles.disabled]}
          >
            <MaterialCommunityIcons name="magnify-plus-outline" size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        <PinchGestureHandler
          ref={pinchRef}
          enabled={Platform.OS !== 'web'}
          simultaneousHandlers={[horizontalScroll, verticalScroll]}
          onHandlerStateChange={({ nativeEvent }) => {
            if (nativeEvent.state === State.BEGAN || nativeEvent.state === State.ACTIVE) {
              lastTapRef.current = 0;
              pinchStart.current = null;
              pinchLast.current = null;
            } else if (
              nativeEvent.state === State.END ||
              nativeEvent.state === State.CANCELLED ||
              nativeEvent.state === State.FAILED
            ) {
              const start = pinchStart.current;
              const last = pinchLast.current;
              pinchStart.current = null;
              pinchLast.current = null;
              pinchScaleAnim.setValue(1);
              pinchTxAnim.setValue(0);
              pinchTyAnim.setValue(0);
              if (nativeEvent.state === State.END && start && last) {
                zoomAt(last.scale, last.focalX, last.focalY, start.scale, start.x, start.y);
              }
            }
          }}
          onGestureEvent={({ nativeEvent }) => {
            const { focalX, focalY, scale } = nativeEvent;
            const start = pinchStart.current ?? {
              scale: zoom,
              x: offset.current.x + focalX,
              y: offset.current.y + focalY,
              focalX,
              focalY,
            };
            pinchStart.current = start;
            const nextScale = Math.max(1, Math.min(MAX_ZOOM, start.scale * scale));
            pinchLast.current = { scale: nextScale, focalX, focalY };

            // Drive live pinch purely via GPU Animated transform (no React re-render
            // or ScrollView reflow per frame) so two-finger zoom is smooth & gradual.
            const rel = nextScale / start.scale;
            const cx = imageSize.width / 2 - offset.current.x;
            const cy = imageSize.height / 2 - offset.current.y;
            const tx = focalX - start.focalX + (1 - rel) * (start.focalX - cx);
            const ty = focalY - start.focalY + (1 - rel) * (start.focalY - cy);
            pinchScaleAnim.setValue(rel);
            pinchTxAnim.setValue(tx);
            pinchTyAnim.setValue(ty);
          }}
        >
          <View
            style={styles.flex}
            collapsable={false}
            onLayout={({ nativeEvent }) => {
              const { width, height } = nativeEvent.layout;
              if (width > 0 && height > 0) setViewport({ width, height });
            }}
          >
            <ScrollView
              ref={horizontalScroll}
              horizontal
              onScroll={({ nativeEvent }) => { offset.current.x = nativeEvent.contentOffset.x; }}
              scrollEventThrottle={16}
              scrollEnabled={zoom > 1}
              showsHorizontalScrollIndicator={zoom > 1}
              simultaneousHandlers={pinchRef}
              style={styles.flex}
            >
              <ScrollView
                ref={verticalScroll}
                onScroll={({ nativeEvent }) => { offset.current.y = nativeEvent.contentOffset.y; }}
                scrollEventThrottle={16}
                nestedScrollEnabled
                scrollEnabled={zoom > 1}
                showsVerticalScrollIndicator={zoom > 1}
                simultaneousHandlers={pinchRef}
              >
                <Animated.View
                  style={{
                    transform: [
                      { translateX: pinchTxAnim },
                      { translateY: pinchTyAnim },
                      { scale: pinchScaleAnim },
                    ],
                  }}
                >
                  <Pressable onPress={handleImagePress}>
                    {renderImage ? renderImage(index, imageSize) : (
                      <Image source={{ uri: current.uri }} resizeMode="contain" style={imageSize} />
                    )}
                  </Pressable>
                </Animated.View>
              </ScrollView>
            </ScrollView>
          </View>
        </PinchGestureHandler>

        {/* Multi-page Footer Navigation */}
        {images.length > 1 ? (
          <View style={styles.footerBar}>
            <Pressable
              disabled={index === 0}
              onPress={() => changeImage(index - 1)}
              style={[styles.navBtn, index === 0 && styles.disabled]}
            >
              <MaterialCommunityIcons name="chevron-left" size={20} color="#FFFFFF" />
              <AppText size={13} semibold color="#FFFFFF">
                Previous
              </AppText>
            </Pressable>

            <AppText size={13} bold color="#E2E8F0">
              {index + 1} / {images.length}
            </AppText>

            <Pressable
              disabled={index >= images.length - 1}
              onPress={() => changeImage(index + 1)}
              style={[styles.navBtn, index >= images.length - 1 && styles.disabled]}
            >
              <AppText size={13} semibold color="#FFFFFF">
                Next
              </AppText>
              <MaterialCommunityIcons name="chevron-right" size={20} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(5, 9, 18, 0.96)',
  },
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  zoomBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    borderRadius: radius.pill,
    alignSelf: 'center',
    marginBottom: spacing.sm,
    padding: 3,
    gap: 2,
  },
  zoomChip: {
    paddingHorizontal: 9,
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radius.pill,
  },
  zoomChipActive: {
    backgroundColor: '#2563EB',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  disabled: { opacity: 0.35 },
});
