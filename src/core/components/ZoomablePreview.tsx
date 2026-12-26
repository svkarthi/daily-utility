import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRef, type ReactNode } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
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
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const translate = useRef(new Animated.ValueXY()).current;
  const reset = () => {
    scaleAnim.setValue(1);
    translate.setValue({ x: 0, y: 0 });
  };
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
          const scale = Math.min(5, nativeEvent.scale);
          skipTapUntil.current = Date.now() + 300;
          if (scale > 1.08) onOpen({ ...anchor.current, scale });
          reset();
        } else if (nativeEvent.state === State.CANCELLED || nativeEvent.state === State.FAILED) {
          reset();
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
        const scale = Math.max(1, Math.min(5, nativeEvent.scale));
        const shift = (size: number, fraction: number, focal: number) => {
          const limit = size * (scale - 1) / 2;
          const value = focal - size / 2 - (fraction - 0.5) * size * scale;
          return Math.max(-limit, Math.min(limit, value));
        };
        scaleAnim.setValue(scale);
        translate.setValue({
          x: shift(width, anchor.current.x, nativeEvent.focalX),
          y: shift(height, anchor.current.y, nativeEvent.focalY),
        });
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
        <Animated.View style={[styles.content, {
          transform: [...translate.getTranslateTransform(), { scale: scaleAnim }],
        }]}>
          {children}
        </Animated.View>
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
