import { useEffect, useMemo, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Ellipse, Line, Path, Rect, SvgXml } from 'react-native-svg';

import { radius, useTheme } from '@core/theme';
import type { PageAnnotation, PageRotation, ScanFilter } from '../types';
import { getCssFilter } from '../utils/docUtils';
import { computeContainedRect, getShapeLineRotation } from '../utils/imageGeometry';

type PagePreviewImageProps = {
  uri: string;
  filter: ScanFilter;
  rotation: PageRotation;
  annotations?: PageAnnotation[];
  height?: number;
  frameWidth?: number;
  frameStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ImageStyle>;
  onImageDimensions?: (size: { width: number; height: number }) => void;
};

export function getNativeFilterStyle(filter: ScanFilter): ViewStyle | undefined {
  if (Platform.OS === 'web') {
    const cssFilter = getCssFilter(filter);
    return cssFilter !== 'none' ? ({ filter: cssFilter } as ViewStyle) : undefined;
  }
  if (filter === 'document') {
    return {
      filter: [{ contrast: 1.38 }, { brightness: 1.06 }, { saturate: 0.82 }],
    };
  }
  if (filter === 'bw') {
    return {
      filter: [{ grayscale: 1 }, { contrast: 1.65 }, { brightness: 1.1 }],
    };
  }
  return undefined;
}

export function SignatureOverlay({ svgMarkup }: { svgMarkup: string }) {
  if (Platform.OS === 'web') {
    const dataUri = `data:image/svg+xml;utf8,${encodeURIComponent(svgMarkup)}`;
    return <Image source={{ uri: dataUri }} resizeMode="contain" style={styles.sigImg} />;
  }
  return <SvgXml xml={svgMarkup} width="100%" height="100%" />;
}

export default function PagePreviewImage({
  uri,
  filter,
  rotation,
  annotations,
  height = 240,
  frameWidth,
  frameStyle,
  style,
  onImageDimensions,
}: PagePreviewImageProps) {
  const { colors } = useTheme();
  const filterStyle = getNativeFilterStyle(filter);
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const sideways = rotation === 90 || rotation === 270;
  const width = frameWidth ?? measuredWidth;

  useEffect(() => {
    setNaturalSize(null);
  }, [uri]);

  const annotationFrameRect = useMemo(() => {
    if (!naturalSize || width <= 0 || height <= 0) {
      return { x: 0, y: 0, width, height };
    }
    return computeContainedRect(width, height, naturalSize.width, naturalSize.height, rotation);
  }, [naturalSize, width, height, rotation]);

  const annotationFrameStyle = useMemo(
    () => ({
      position: 'absolute' as const,
      left: annotationFrameRect.x,
      top: annotationFrameRect.y,
      width: annotationFrameRect.width,
      height: annotationFrameRect.height,
    }),
    [annotationFrameRect],
  );

  const frameMinDim = Math.min(annotationFrameRect.width, annotationFrameRect.height);

  // A rotated photo is laid out in its unrotated, swapped box and then turned
  // around its centre. This keeps contain-fitting identical to the bounds the
  // zoom surface computes, even before the image's intrinsic size is known.
  const unrotatedBox: ImageStyle = sideways
    ? { width: height, height: width || height }
    : { width: '100%', height: '100%' };
  const rotateStyle: ImageStyle['transform'] = rotation
    ? [{ rotate: `${rotation}deg` }]
    : undefined;

  return (
    <View
      onLayout={
        frameWidth === undefined
          ? ({ nativeEvent }) => {
              const nextWidth = nativeEvent.layout.width;
              if (nextWidth > 0 && nextWidth !== measuredWidth) setMeasuredWidth(nextWidth);
            }
          : undefined
      }
      style={[
        styles.frame,
        frameWidth === undefined ? undefined : { width: frameWidth },
        { height, backgroundColor: colors.surface, borderColor: colors.border },
        frameStyle,
      ]}
    >
      <View style={[styles.imageWrap, filterStyle]}>
        <Image
          source={{ uri }}
          resizeMode="contain"
          resizeMethod="resize"
          onLoad={({ nativeEvent }) => {
            const w = nativeEvent?.source?.width;
            const h = nativeEvent?.source?.height;
            if (typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0) {
              setNaturalSize({ width: w, height: h });
              onImageDimensions?.({ width: w, height: h });
            }
          }}
          style={[
            styles.image,
            unrotatedBox,
            rotateStyle ? { transform: rotateStyle } : undefined,
            style,
          ]}
        />
      </View>

      {annotations && annotations.length > 0 ? (
        <View pointerEvents="none" style={annotationFrameStyle}>
          {annotations.map((ann) => {
            const boxStyle = {
              position: 'absolute' as const,
              left: `${ann.x * 100}%` as const,
              top: `${ann.y * 100}%` as const,
              width: `${ann.width * 100}%` as const,
              height: `${ann.height * 100}%` as const,
            };

            if (ann.type === 'redact') {
              return <View key={ann.id} style={[boxStyle, styles.redactBox]} />;
            }
            if (ann.type === 'whiteout') {
              return <View key={ann.id} style={[boxStyle, styles.whiteoutBox]} />;
            }
            if (ann.type === 'heal') {
              return <View key={ann.id} style={[boxStyle, styles.healBox]} />;
            }
            if (ann.type === 'highlight') {
              return <View key={ann.id} style={[boxStyle, styles.highlightBox]} />;
            }
            if (ann.type === 'stamp') {
              return (
                <View key={ann.id} style={[boxStyle, ann.opacity !== undefined ? { opacity: ann.opacity } : undefined]}>
                  <Image source={{ uri: ann.imageUri }} resizeMode="contain" style={styles.sigImg} />
                </View>
              );
            }
            if (ann.type === 'text') {
              return (
                <View
                  key={ann.id}
                  style={[
                    boxStyle,
                    styles.textAnnBox,
                    ann.bgColor ? { backgroundColor: ann.bgColor } : undefined,
                    ann.opacity !== undefined ? { opacity: ann.opacity } : undefined,
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.4}
                    style={[
                      styles.textAnnLabel,
                      {
                        color: ann.color,
                        fontSize: Math.max(12, Math.round(ann.height * annotationFrameRect.height * 0.58)),
                      },
                    ]}
                  >
                    {ann.text}
                  </Text>
                </View>
              );
            }
            if (ann.type === 'shape') {
              const strokePx = Math.max(2, ann.strokeWidth * frameMinDim);
              const lineDir = getShapeLineRotation(ann);
              const lineCoords =
                lineDir === 90
                  ? { x1: 4, y1: 4, x2: 96, y2: 96 }
                  : lineDir === 180
                    ? { x1: 96, y1: 4, x2: 4, y2: 96 }
                    : lineDir === 270
                      ? { x1: 96, y1: 96, x2: 4, y2: 4 }
                      : { x1: 4, y1: 96, x2: 96, y2: 4 };
              const arrowCoords =
                lineDir === 90
                  ? { x1: 6, y1: 6, x2: 94, y2: 94 }
                  : lineDir === 180
                    ? { x1: 94, y1: 6, x2: 6, y2: 94 }
                    : lineDir === 270
                      ? { x1: 94, y1: 94, x2: 6, y2: 6 }
                      : { x1: 6, y1: 94, x2: 94, y2: 6 };
              const arrowHead =
                lineDir === 90
                  ? 'M 68 94 L 94 94 L 94 68'
                  : lineDir === 180
                    ? 'M 32 94 L 6 94 L 6 68'
                    : lineDir === 270
                      ? 'M 32 6 L 6 6 L 6 32'
                      : 'M 68 6 L 94 6 L 94 32';
              return (
                <View key={ann.id} style={[boxStyle, ann.opacity !== undefined ? { opacity: ann.opacity } : undefined]}>
                  <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
                    {ann.shape === 'ellipse' ? (
                      <Ellipse
                        cx="50"
                        cy="50"
                        rx="46"
                        ry="46"
                        stroke={ann.color}
                        strokeWidth={strokePx}
                        vectorEffect="non-scaling-stroke"
                        fill="none"
                      />
                    ) : ann.shape === 'line' ? (
                      <Line
                        {...lineCoords}
                        stroke={ann.color}
                        strokeWidth={strokePx}
                        vectorEffect="non-scaling-stroke"
                        strokeLinecap="round"
                      />
                    ) : ann.shape === 'arrow' ? (
                      <>
                        <Line
                          {...arrowCoords}
                          stroke={ann.color}
                          strokeWidth={strokePx}
                          vectorEffect="non-scaling-stroke"
                          strokeLinecap="round"
                        />
                        <Path
                          d={arrowHead}
                          stroke={ann.color}
                          strokeWidth={strokePx}
                          vectorEffect="non-scaling-stroke"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          fill="none"
                        />
                      </>
                    ) : (
                      <Rect
                        x="4"
                        y="4"
                        width="92"
                        height="92"
                        stroke={ann.color}
                        strokeWidth={strokePx}
                        vectorEffect="non-scaling-stroke"
                        fill="none"
                      />
                    )}
                  </Svg>
                </View>
              );
            }
            if (ann.type === 'path') {
              const d =
                ann.points.length === 1
                  ? `M ${(ann.points[0][0] * 1000).toFixed(1)} ${(ann.points[0][1] * 1000).toFixed(1)} L ${(ann.points[0][0] * 1000 + 0.5).toFixed(1)} ${(ann.points[0][1] * 1000 + 0.5).toFixed(1)}`
                  : ann.points
                      .map(([px, py], i) => `${i === 0 ? 'M' : 'L'} ${(px * 1000).toFixed(1)} ${(py * 1000).toFixed(1)}`)
                      .join(' ');
              return (
                <View key={ann.id} style={[StyleSheet.absoluteFill, ann.opacity !== undefined ? { opacity: ann.opacity } : undefined]}>
                  <Svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none">
                    <Path
                      d={d}
                      stroke={ann.color}
                      strokeWidth={Math.max(2, ann.strokeWidth * frameMinDim)}
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  </Svg>
                </View>
              );
            }

            return (
              <View key={ann.id} style={boxStyle}>
                <SignatureOverlay svgMarkup={ann.svgMarkup} />
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  imageWrap: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    flexShrink: 0,
  },
  redactBox: {
    backgroundColor: '#000000',
    borderRadius: 2,
  },
  whiteoutBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 2,
  },
  healBox: {
    backgroundColor: 'rgba(148, 163, 184, 0.35)',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(100, 116, 139, 0.7)',
    borderRadius: 3,
  },
  highlightBox: {
    backgroundColor: 'rgba(250, 204, 21, 0.38)',
    borderRadius: 2,
  },
  sigImg: {
    width: '100%',
    height: '100%',
  },
  textAnnBox: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    paddingHorizontal: 4,
  },
  textAnnLabel: {
    fontWeight: '700',
    fontSize: 12,
    textAlign: 'center',
  },
});
