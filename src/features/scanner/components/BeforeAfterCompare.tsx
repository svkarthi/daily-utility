import { MaterialCommunityIcons } from '@expo/vector-icons';
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { AppText } from '@core/components/ui';
import { radius } from '@core/theme';

type BeforeAfterCompareProps = {
  before: ReactNode;
  after: ReactNode;
  height: number;
  initialSplit?: number;
  beforeLabel?: string;
  afterLabel?: string;
};

/**
 * Interactive split-screen Before | After compare slider.
 * Left of the draggable vertical divider shows `before` (original);
 * right of the divider shows `after` (edited).
 */
export default function BeforeAfterCompare({
  before,
  after,
  height,
  initialSplit = 0.5,
  beforeLabel = 'Before',
  afterLabel = 'After',
}: BeforeAfterCompareProps) {
  const [split, setSplit] = useState(Math.max(0.08, Math.min(0.92, initialSplit)));
  const [width, setWidth] = useState(300);
  const widthRef = useRef(width);
  widthRef.current = width;

  const updateFromX = (x: number) => {
    const w = Math.max(1, widthRef.current);
    setSplit(Math.max(0.08, Math.min(0.92, x / w)));
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          updateFromX(evt.nativeEvent.locationX);
        },
        onPanResponderMove: (evt) => {
          updateFromX(evt.nativeEvent.locationX);
        },
      }),
    [],
  );

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && w !== width) {
      widthRef.current = w;
      setWidth(w);
    }
  };

  const splitPx = Math.round(split * width);

  return (
    <View
      testID="before-after-compare"
      onLayout={handleLayout}
      {...panResponder.panHandlers}
      style={[styles.container, { height }]}
    >
      {/* Right / full layer: After (edited) */}
      <View pointerEvents="none" style={[styles.layer, { width, height }]}>
        {after}
      </View>

      {/* Left clipped layer: Before (original) */}
      <View
        pointerEvents="none"
        style={[styles.clipLeft, { width: splitPx, height }]}
      >
        <View style={[styles.layer, { width, height }]}>{before}</View>
      </View>

      {/* Labels */}
      <View pointerEvents="none" style={[styles.pill, styles.pillLeft]}>
        <AppText size={10} bold color="#FFFFFF">
          {beforeLabel}
        </AppText>
      </View>
      <View pointerEvents="none" style={[styles.pill, styles.pillRight]}>
        <AppText size={10} bold color="#FFFFFF">
          {afterLabel}
        </AppText>
      </View>

      {/* Draggable Vertical Divider + Handle */}
      <View pointerEvents="none" style={[styles.dividerWrap, { left: splitPx - 14 }]}>
        <View style={styles.dividerLine} />
        <View style={styles.handle}>
          <MaterialCommunityIcons name="unfold-more-vertical" size={16} color="#0F172A" />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: radius.md,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#0F172A',
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  clipLeft: {
    position: 'absolute',
    top: 0,
    left: 0,
    overflow: 'hidden',
  },
  pill: {
    position: 'absolute',
    top: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
  },
  pillLeft: {
    left: 8,
  },
  pillRight: {
    right: 8,
  },
  dividerWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dividerLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 3,
    elevation: 3,
  },
  handle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
});
