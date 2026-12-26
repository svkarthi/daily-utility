import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, spacing } from '../theme';
import { MAX_ZOOM, ZoomSurface } from './ZoomSurface';
import { AppText } from './ui';
import type { PreviewZoom } from './ZoomablePreview';

export type LightboxImageItem = {
  uri: string;
  label?: string;
  /** Page rotation in degrees (90/270 swaps the fitted content bounds). */
  rotation?: number;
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
  const [zoom, setZoom] = useState(initialZoom?.scale ?? 1);
  const [request, setRequest] = useState<{ scale: number } | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number }>();
  const swipeOffset = useSharedValue(0);

  useEffect(() => {
    setIndex(initialIndex);
    setZoom(initialZoom?.scale ?? 1);
    setRequest(null);
    swipeOffset.value = 0;
  }, [visible, initialIndex, initialZoom, swipeOffset]);

  const layoutSize = viewport ?? { width, height: Math.max(1, height - 180) };
  const swipeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeOffset.value }],
  }));
  const prevStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeOffset.value - layoutSize.width }],
  }));
  const nextStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeOffset.value + layoutSize.width }],
  }));

  if (!visible || !images.length) return null;
  const index = Math.max(0, Math.min(selectedIndex, images.length - 1));
  const current = images[index];
  const imageSize = layoutSize;
  const zoomFromCenter = (target: number) => {
    const scale = Math.max(1, Math.min(MAX_ZOOM, target));
    setRequest({ scale });
    setZoom(scale);
  };

  const changeImage = (next: number) => {
    swipeOffset.value = 0;
    setIndex(next);
    if (!keepZoomBetweenImages) zoomFromCenter(1);
  };
  const handleSwipe = (direction: -1 | 1) => {
    const next = index + direction;
    if (next < 0 || next >= images.length) {
      swipeOffset.value = 0;
      return;
    }
    changeImage(next);
  };

  const renderSlide = (slideIndex: number, size: { width: number; height: number }) => {
    const item = images[slideIndex];
    if (!item) return null;
    if (renderImage) {
      return <View style={[styles.slide, size]}>{renderImage(slideIndex, size)}</View>;
    }
    const rotation = item.rotation ?? 0;
    const sideways = Math.abs(rotation % 180) === 90;
    const box = sideways
      ? { width: size.height, height: size.width }
      : { width: size.width, height: size.height };
    return (
      <View style={[styles.slide, size]}>
        <Image
          source={{ uri: item.uri }}
          resizeMode="contain"
          resizeMethod="resize"
          style={[
            box,
            rotation ? { transform: [{ rotate: `${rotation}deg` }] } : undefined,
          ]}
        />
      </View>
    );
  };
  const multiple = images.length > 1;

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
              {current.label ?? (multiple
                ? `Image ${index + 1} of ${images.length}`
                : Platform.OS === 'web'
                  ? 'Double-tap, pinch or use zoom controls'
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

        <View
          style={styles.flex}
          onLayout={({ nativeEvent }) => {
            const { width: nextWidth, height: nextHeight } = nativeEvent.layout;
            if (nextWidth > 0 && nextHeight > 0) {
              setViewport({ width: nextWidth, height: nextHeight });
            }
          }}
        >
          {multiple && index > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, prevStyle]}
            >
              {renderSlide(index - 1, imageSize)}
            </Animated.View>
          ) : null}
          {multiple && index < images.length - 1 ? (
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, nextStyle]}
            >
              {renderSlide(index + 1, imageSize)}
            </Animated.View>
          ) : null}
          <Animated.View style={[StyleSheet.absoluteFill, swipeStyle]}>
            <ZoomSurface
              uri={current.uri}
              {...imageSize}
              rotation={current.rotation}
              initialZoom={initialZoom}
              request={request}
              onZoom={setZoom}
              swipeOffset={multiple ? swipeOffset : undefined}
              canSwipePrev={index > 0}
              canSwipeNext={index < images.length - 1}
              onSwipe={multiple ? handleSwipe : undefined}
            >
              {renderSlide(index, imageSize)}
            </ZoomSurface>
          </Animated.View>
        </View>

        {/* Multi-page Footer Navigation */}
        {multiple ? (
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
  slide: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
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
