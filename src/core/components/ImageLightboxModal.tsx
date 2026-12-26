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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, spacing } from '../theme';
import { MAX_ZOOM, ZoomSurface } from './ZoomSurface';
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

  useEffect(() => {
    setIndex(initialIndex);
    setZoom(initialZoom?.scale ?? 1);
    setRequest(null);
  }, [visible, initialIndex, initialZoom]);

  if (!visible || !images.length) return null;
  const index = Math.max(0, Math.min(selectedIndex, images.length - 1));
  const current = images[index];
  const imageSize = viewport ?? { width, height: Math.max(1, height - 180) };
  const zoomFromCenter = (target: number) => {
    const scale = Math.max(1, Math.min(MAX_ZOOM, target));
    setRequest({ scale });
    setZoom(scale);
  };

  const changeImage = (next: number) => {
    setIndex(next);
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

        <View
          style={styles.flex}
          onLayout={({ nativeEvent }) => {
            const { width, height } = nativeEvent.layout;
            if (width > 0 && height > 0) setViewport({ width, height });
          }}
        >
          <ZoomSurface
            uri={current.uri}
            {...imageSize}
            initialZoom={initialZoom}
            request={request}
            onZoom={setZoom}
          >
            {renderImage ? renderImage(index, imageSize) : (
              <Image source={{ uri: current.uri }} resizeMode="contain" style={imageSize} />
            )}
          </ZoomSurface>
        </View>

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
