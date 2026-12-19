import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { PinchGestureHandler, State } from 'react-native-gesture-handler';

import { radius } from '../theme';
import { AppText } from './ui';

export type PreviewZoom = {
  scale: number;
  x: number;
  y: number;
};

const FIT: PreviewZoom = { scale: 1, x: 0.5, y: 0.5 };
const clampFraction = (value: number) => Math.max(0, Math.min(1, value));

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
  const [pinch, setPinch] = useState<PreviewZoom>(FIT);
  const dimensions = useRef({ width: 0, height: 0 });
  const anchor = useRef(FIT);
  const skipTapUntil = useRef(0);
  const native = Platform.OS !== 'web';

  return (
    <PinchGestureHandler
      enabled={native}
      onHandlerStateChange={({ nativeEvent }) => {
        if (nativeEvent.state === State.BEGAN) anchor.current = FIT;
        if (nativeEvent.state === State.END) {
          const scale = Math.min(3, nativeEvent.scale);
          skipTapUntil.current = Date.now() + 300;
          if (scale > 1.08) onOpen({ ...anchor.current, scale });
          setPinch(FIT);
        } else if (nativeEvent.state === State.CANCELLED || nativeEvent.state === State.FAILED) {
          setPinch(FIT);
        }
      }}
      onGestureEvent={({ nativeEvent }) => {
        const { width, height } = dimensions.current;
        if (width <= 0 || height <= 0) return;
        if (anchor.current === FIT) {
          anchor.current = {
            scale: 1,
            x: clampFraction(nativeEvent.focalX / width),
            y: clampFraction(nativeEvent.focalY / height),
          };
        }
        setPinch({ ...anchor.current, scale: Math.max(1, Math.min(3, nativeEvent.scale)) });
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={native ? 'You can also spread two fingers over the preview to enlarge it.' : undefined}
        onPress={() => {
          if (Date.now() >= skipTapUntil.current) onOpen(FIT);
        }}
        onLayout={({ nativeEvent }) => {
          dimensions.current = nativeEvent.layout;
        }}
        style={[style, styles.preview]}
      >
        <View style={[styles.content, pinch.scale > 1 ? {
          transform: [{ scale: pinch.scale }],
          transformOrigin: [`${pinch.x * 100}%`, `${pinch.y * 100}%`, 0],
        } : undefined]}>
          {children}
        </View>
        <View pointerEvents="none" style={styles.badge}>
          <MaterialCommunityIcons name="magnify-plus-outline" size={14} color="#FFFFFF" />
          {!compact && <AppText size={11} semibold color="#FFFFFF">{native ? 'Tap or pinch to zoom' : 'Tap to zoom'}</AppText>}
        </View>
      </Pressable>
    </PinchGestureHandler>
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
