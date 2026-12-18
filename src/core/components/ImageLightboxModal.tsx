import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  LegacyScrollView as ScrollView,
  PinchGestureHandler,
  State,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, spacing } from '../theme';
import { AppText } from './ui';

export type LightboxImageItem = {
  uri: string;
  label?: string;
};

type ImageLightboxModalProps = {
  visible: boolean;
  images: LightboxImageItem[];
  initialIndex?: number;
  title?: string;
  renderImage?: (index: number, size: { width: number; height: number }) => ReactNode;
  onClose: () => void;
};

const ZOOM_STEPS = [1, 2, 3] as const;

export function ImageLightboxModal({
  visible,
  images,
  initialIndex = 0,
  title,
  renderImage,
  onClose,
}: ImageLightboxModalProps) {
  const { top, bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [selectedIndex, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState<number>(1);
  const [viewport, setViewport] = useState<{ width: number; height: number }>();
  const pinchStartZoom = useRef(1);
  const pinchRef = useRef<PinchGestureHandler>(null);
  const horizontalScroll = useRef<ScrollView>(null);
  const verticalScroll = useRef<ScrollView>(null);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    if (visible) {
      lastTapRef.current = 0;
      setIndex(initialIndex);
      setZoom(1);
    }
  }, [visible, initialIndex, images.length]);

  if (images.length === 0) return null;
  const index = Math.max(0, Math.min(selectedIndex, images.length - 1));
  const current = images[index];

  const imageSize = {
    width: (viewport?.width ?? width) * zoom,
    height: Math.max(1, viewport?.height ?? height - 180) * zoom,
  };
  const adjustZoom = (delta: number) => {
    setZoom((value) => Math.max(1, Math.min(3, value + delta)));
  };

  const handleImagePress = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      setZoom((prev) => (prev > 1 ? 1 : 2));
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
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
            onPress={() => adjustZoom(-0.5)}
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
              onPress={() => setZoom(z)}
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
            disabled={zoom >= 3}
            onPress={() => adjustZoom(0.5)}
            style={[styles.zoomChip, zoom >= 3 && styles.disabled]}
          >
            <MaterialCommunityIcons name="magnify-plus-outline" size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        <PinchGestureHandler
          ref={pinchRef}
          enabled={Platform.OS !== 'web'}
          simultaneousHandlers={[horizontalScroll, verticalScroll]}
          onHandlerStateChange={({ nativeEvent }) => {
            if (nativeEvent.state === State.BEGAN) pinchStartZoom.current = zoom;
            if (nativeEvent.state === State.ACTIVE) lastTapRef.current = 0;
          }}
          onGestureEvent={({ nativeEvent }) => {
            setZoom(Math.max(1, Math.min(3, pinchStartZoom.current * nativeEvent.scale)));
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
              key={index}
              ref={horizontalScroll}
              horizontal
              scrollEnabled={zoom > 1}
              showsHorizontalScrollIndicator={zoom > 1}
              simultaneousHandlers={pinchRef}
              style={styles.flex}
            >
              <ScrollView
                ref={verticalScroll}
                nestedScrollEnabled
                scrollEnabled={zoom > 1}
                showsVerticalScrollIndicator={zoom > 1}
                simultaneousHandlers={pinchRef}
              >
                <Pressable onPress={handleImagePress}>
                  {renderImage ? renderImage(index, imageSize) : (
                    <Image source={{ uri: current.uri }} resizeMode="contain" style={imageSize} />
                  )}
                </Pressable>
              </ScrollView>
            </ScrollView>
          </View>
        </PinchGestureHandler>

        {/* Multi-page Footer Navigation */}
        {images.length > 1 ? (
          <View style={styles.footerBar}>
            <Pressable
              disabled={index === 0}
              onPress={() => {
                setIndex(index - 1);
                lastTapRef.current = 0;
                setZoom(1);
              }}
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
              onPress={() => {
                setIndex(index + 1);
                lastTapRef.current = 0;
                setZoom(1);
              }}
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
