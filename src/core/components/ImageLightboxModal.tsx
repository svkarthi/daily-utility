import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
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
  onClose: () => void;
};

const ZOOM_STEPS = [1, 2, 3] as const;

export function ImageLightboxModal({
  visible,
  images,
  initialIndex = 0,
  title,
  onClose,
}: ImageLightboxModalProps) {
  const { top, bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState<number>(1);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    if (visible) {
      setIndex(Math.max(0, Math.min(initialIndex, images.length - 1)));
      setZoom(1);
    }
  }, [visible, initialIndex, images.length]);

  if (images.length === 0) return null;
  const current = images[index] ?? images[0];

  const stageW = Math.max(280, width - spacing.md * 2);
  const stageH = Math.max(320, height - 180);

  const handleImagePress = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      setZoom((prev) => (prev > 1 ? 1 : 2));
    }
    lastTapRef.current = now;
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View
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
              {current.label ?? (images.length > 1 ? `Page ${index + 1} of ${images.length}` : 'Double-tap or use zoom controls')}
            </AppText>
          </View>

          <View style={styles.zoomBar}>
            {ZOOM_STEPS.map((z) => (
              <Pressable
                key={z}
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

        {/* Pannable / Zoomable Viewport */}
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollCenter}
          horizontal={zoom > 1}
          showsHorizontalScrollIndicator={zoom > 1}
          showsVerticalScrollIndicator={zoom > 1}
        >
          <ScrollView
            contentContainerStyle={styles.scrollCenter}
            showsVerticalScrollIndicator={zoom > 1}
          >
            <Pressable onPress={handleImagePress}>
              <Image
                source={{ uri: current.uri }}
                resizeMode="contain"
                style={{
                  width: stageW * zoom,
                  height: stageH * zoom,
                }}
              />
            </Pressable>
          </ScrollView>
        </ScrollView>

        {/* Multi-page Footer Navigation */}
        {images.length > 1 ? (
          <View style={styles.footerBar}>
            <Pressable
              disabled={index === 0}
              onPress={() => {
                setIndex((i) => Math.max(0, i - 1));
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
                setIndex((i) => Math.min(images.length - 1, i + 1));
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
      </View>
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
    padding: 3,
    gap: 2,
  },
  zoomChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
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
  scrollCenter: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.sm,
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
