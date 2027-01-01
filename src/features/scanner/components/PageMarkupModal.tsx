import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import type { PageAnnotation, ScannedPage } from '../types';
import { computeContainedRect } from '../utils/imageGeometry';
import PagePreviewImage, { SignatureOverlay } from './PagePreviewImage';
import SignaturePadModal from './SignaturePadModal';

type MarkupTool = 'redact' | 'whiteout' | 'highlight' | 'signature';
type BoxTool = 'redact' | 'whiteout' | 'highlight';
type StampSize = 'small' | 'medium' | 'large';

function isBoxTool(t: MarkupTool): t is BoxTool {
  return t === 'redact' || t === 'whiteout' || t === 'highlight';
}

const STAMP_SIZES: Record<StampSize, { width: number; height: number; label: string }> = {
  small: { width: 0.24, height: 0.11, label: 'Small' },
  medium: { width: 0.34, height: 0.15, label: 'Medium' },
  large: { width: 0.46, height: 0.2, label: 'Large' },
};
const MAX_MARKUP_ZOOM = 5;
type TouchPoint = { locationX: number; locationY: number };

type PageMarkupModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  savedSignatureSvg: string | null;
  onSaveSignatureTemplate: (svgMarkup: string) => void;
  onApplyAnnotations: (annotations: PageAnnotation[]) => void;
  onClose: () => void;
};

export default function PageMarkupModal({
  visible,
  page,
  savedSignatureSvg,
  onSaveSignatureTemplate,
  onApplyAnnotations,
  onClose,
}: PageMarkupModalProps) {
  const { colors } = useTheme();
  const [tool, setTool] = useState<MarkupTool>('redact');
  const [stampSize, setStampSize] = useState<StampSize>('medium');
  const [annotations, setAnnotations] = useState<PageAnnotation[]>([]);
  const [sigPadOpen, setSigPadOpen] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(100);

  const [canvasSize, setCanvasSize] = useState({ width: 300, height: 360 });
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [draftRect, setDraftRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const draftRef = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  const imgRect = useMemo(
    () =>
      naturalSize && page
        ? computeContainedRect(
            canvasSize.width,
            canvasSize.height,
            naturalSize.width,
            naturalSize.height,
            page.rotation,
          )
        : { x: 0, y: 0, width: canvasSize.width, height: canvasSize.height },
    [canvasSize.width, canvasSize.height, naturalSize, page],
  );

  // Keep refs fresh for PanResponder callbacks
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const sigRef = useRef(savedSignatureSvg);
  sigRef.current = savedSignatureSvg;
  const sizeRef = useRef(stampSize);
  sizeRef.current = stampSize;
  const canvasRef = useRef(canvasSize);
  canvasRef.current = canvasSize;
  const imgRectRef = useRef(imgRect);
  imgRectRef.current = imgRect;
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const tapPointRef = useRef<{ x: number; y: number } | null>(null);

  // Canvas zoom / pan state. The transform maps viewport touches back into
  // page coordinates so redactions and signatures stay accurate while zoomed.
  const zoomScaleAnim = useRef(new Animated.Value(1)).current;
  const panAnim = useRef(new Animated.ValueXY()).current;
  const zoomRef = useRef({ scale: 1, x: 0, y: 0 });
  const pinchRef = useRef<{
    startDistance: number;
    startScale: number;
    startX: number;
    startY: number;
    midX: number;
    midY: number;
  } | null>(null);
  const gestureModeRef = useRef<'idle' | 'draw' | 'pinch' | 'ignore'>('idle');

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

  const applyZoomValues = (nextScale: number, nextX: number, nextY: number) => {
    zoomRef.current = { scale: nextScale, x: nextX, y: nextY };
    zoomScaleAnim.setValue(nextScale);
    panAnim.setValue({ x: nextX, y: nextY });
  };

  const toPagePoint = (locationX: number, locationY: number) => {
    const { width, height } = canvasRef.current;
    const rect = imgRectRef.current;
    if (width <= 0 || height <= 0 || rect.width <= 0 || rect.height <= 0) {
      return { x: 0.5, y: 0.5 };
    }
    const { scale, x, y } = zoomRef.current;
    const centerX = width / 2;
    const centerY = height / 2;
    const contentX = (locationX - centerX - x) / scale + centerX;
    const contentY = (locationY - centerY - y) / scale + centerY;
    return {
      x: clamp01((contentX - rect.x) / rect.width),
      y: clamp01((contentY - rect.y) / rect.height),
    };
  };

  const resetZoom = () => {
    pinchRef.current = null;
    gestureModeRef.current = 'idle';
    applyZoomValues(1, 0, 0);
    setZoomPercent(100);
  };

  const setZoomLevel = (target: number) => {
    const { width, height } = canvasRef.current;
    const current = zoomRef.current;
    const next = Math.max(1, Math.min(MAX_MARKUP_ZOOM, target));
    const ratio = next / current.scale;
    const limitX = Math.max(0, (width * next - width) / 2);
    const limitY = Math.max(0, (height * next - height) / 2);
    const nextX = Math.max(-limitX, Math.min(limitX, current.x * ratio));
    const nextY = Math.max(-limitY, Math.min(limitY, current.y * ratio));
    applyZoomValues(next, nextX, nextY);
    setZoomPercent(Math.round(next * 100));
  };

  const stepZoom = (delta: number) => {
    const current = zoomRef.current.scale;
    const next = Math.max(1, Math.min(MAX_MARKUP_ZOOM, Math.round((current + delta) * 2) / 2));
    if (next !== current) setZoomLevel(next);
  };

  const beginPinch = (touches: ReadonlyArray<TouchPoint>) => {
    const { width, height } = canvasRef.current;
    const [a, b] = touches;
    if (!a || !b || width <= 0 || height <= 0) return;
    const distance = Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY);
    if (distance <= 0) return;
    pinchRef.current = {
      startDistance: distance,
      startScale: zoomRef.current.scale,
      startX: zoomRef.current.x,
      startY: zoomRef.current.y,
      midX: (a.locationX + b.locationX) / 2,
      midY: (a.locationY + b.locationY) / 2,
    };
    gestureModeRef.current = 'pinch';
    dragStartRef.current = null;
    draftRef.current = null;
    setDraftRect(null);
  };

  const updatePinch = (touches: ReadonlyArray<TouchPoint>) => {
    const pinch = pinchRef.current;
    const [a, b] = touches;
    if (!pinch || !a || !b) return;
    const { width, height } = canvasRef.current;
    if (width <= 0 || height <= 0) return;
    const distance = Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY);
    if (distance <= 0) return;
    const midX = (a.locationX + b.locationX) / 2;
    const midY = (a.locationY + b.locationY) / 2;
    const nextScale = Math.max(
      1,
      Math.min(MAX_MARKUP_ZOOM, pinch.startScale * (distance / pinch.startDistance)),
    );
    const centerX = width / 2;
    const centerY = height / 2;
    const contentMidX = (pinch.midX - centerX - pinch.startX) / pinch.startScale + centerX;
    const contentMidY = (pinch.midY - centerY - pinch.startY) / pinch.startScale + centerY;
    const limitX = Math.max(0, (width * nextScale - width) / 2);
    const limitY = Math.max(0, (height * nextScale - height) / 2);
    const nextX = Math.max(
      -limitX,
      Math.min(limitX, midX - centerX - (contentMidX - centerX) * nextScale),
    );
    const nextY = Math.max(
      -limitY,
      Math.min(limitY, midY - centerY - (contentMidY - centerY) * nextScale),
    );
    applyZoomValues(nextScale, nextX, nextY);
  };

  useEffect(() => {
    if (!visible || !page) return;
    setAnnotations(page.annotations ?? []);
    setNaturalSize(null);
    setDraftRect(null);
    draftRef.current = null;
    dragStartRef.current = null;
    tapPointRef.current = null;
    pinchRef.current = null;
    gestureModeRef.current = 'idle';
    applyZoomValues(1, 0, 0);
    setZoomPercent(100);
  }, [visible, page]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const touches = evt.nativeEvent.touches;
          if (touches && touches.length >= 2) {
            beginPinch(touches);
            return;
          }
          gestureModeRef.current = 'draw';
          const point = toPagePoint(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
          tapPointRef.current = point;
          if (isBoxTool(toolRef.current)) {
            dragStartRef.current = point;
            const draft = { x: point.x, y: point.y, width: 0.02, height: 0.02 };
            draftRef.current = draft;
            setDraftRect(draft);
          }
        },
        onPanResponderStart: (evt) => {
          const touches = evt.nativeEvent.touches;
          if (touches && touches.length >= 2 && gestureModeRef.current !== 'pinch') {
            beginPinch(touches);
          }
        },
        onPanResponderMove: (evt) => {
          const touches = evt.nativeEvent.touches;
          if (touches && touches.length >= 2) {
            if (gestureModeRef.current !== 'pinch') beginPinch(touches);
            updatePinch(touches);
            return;
          }
          if (gestureModeRef.current === 'pinch' || gestureModeRef.current === 'ignore') {
            if (gestureModeRef.current === 'pinch') gestureModeRef.current = 'ignore';
            return;
          }
          if (gestureModeRef.current !== 'draw') return;
          if (!isBoxTool(toolRef.current) || !dragStartRef.current) return;

          const cur = toPagePoint(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
          const start = dragStartRef.current;
          const draft = {
            x: Math.min(start.x, cur.x),
            y: Math.min(start.y, cur.y),
            width: Math.max(0.03, Math.abs(cur.x - start.x)),
            height: Math.max(0.02, Math.abs(cur.y - start.y)),
          };
          draftRef.current = draft;
          setDraftRect(draft);
        },
        onPanResponderRelease: (evt) => {
          const mode = gestureModeRef.current;
          gestureModeRef.current = 'idle';
          pinchRef.current = null;

          if (mode === 'pinch' || mode === 'ignore') {
            dragStartRef.current = null;
            draftRef.current = null;
            setDraftRect(null);
            setZoomPercent(Math.round(zoomRef.current.scale * 100));
            return;
          }

          if (toolRef.current === 'signature') {
            const fallback = tapPointRef.current;
            tapPointRef.current = null;
            const point =
              evt?.nativeEvent && typeof evt.nativeEvent.locationX === 'number'
                ? toPagePoint(evt.nativeEvent.locationX, evt.nativeEvent.locationY)
                : fallback;
            if (!point) return;
            if (!sigRef.current) {
              setSigPadOpen(true);
              return;
            }
            const dims = STAMP_SIZES[sizeRef.current];
            const x = clamp01(Math.min(point.x - dims.width / 2, 1 - dims.width));
            const y = clamp01(Math.min(point.y - dims.height / 2, 1 - dims.height));
            setAnnotations((prev) => [
              ...prev,
              {
                id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                type: 'signature',
                x,
                y,
                width: dims.width,
                height: dims.height,
                svgMarkup: sigRef.current as string,
              },
            ]);
            return;
          }

          if (!isBoxTool(toolRef.current) || !dragStartRef.current) return;
          const activeBoxTool: BoxTool = toolRef.current;
          dragStartRef.current = null;
          const current = draftRef.current;
          draftRef.current = null;
          setDraftRect(null);
          if (!current) return;
          // If user simply tapped instead of dragging, create a handy default bar
          const finalWidth = current.width < 0.04 ? 0.28 : current.width;
          const finalHeight = current.height < 0.03 ? 0.05 : current.height;
          setAnnotations((prev) => [
            ...prev,
            {
              id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: activeBoxTool,
              x: clamp01(Math.min(current.x, 1 - finalWidth)),
              y: clamp01(Math.min(current.y, 1 - finalHeight)),
              width: finalWidth,
              height: finalHeight,
            },
          ]);
        },
        onPanResponderTerminate: () => {
          gestureModeRef.current = 'idle';
          pinchRef.current = null;
          dragStartRef.current = null;
          draftRef.current = null;
          setDraftRect(null);
          setZoomPercent(Math.round(zoomRef.current.scale * 100));
        },
      }),
    [],
  );

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      const next = { width, height };
      canvasRef.current = next;
      setCanvasSize(next);
      const { scale, x, y } = zoomRef.current;
      const limitX = Math.max(0, (width * scale - width) / 2);
      const limitY = Math.max(0, (height * scale - height) / 2);
      applyZoomValues(
        scale,
        Math.max(-limitX, Math.min(limitX, x)),
        Math.max(-limitY, Math.min(limitY, y)),
      );
    }
  };

  if (!page) return null;

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title="Markup Page"
        subtitle={
          tool === 'redact'
            ? 'Drag or tap over sensitive details to black them out.'
            : tool === 'whiteout'
              ? 'Drag or tap over stains, marks, or stray text to clean them white.'
              : tool === 'highlight'
                ? 'Drag or tap over key lines to highlight them in yellow.'
                : savedSignatureSvg
                  ? 'Tap anywhere on the page to stamp your signature.'
                  : 'Draw your signature once, then tap anywhere on the page to stamp it.'
        }
        onClose={onClose}
      >
        <View style={styles.chipRow}>
          <Chip
            label="Redact"
            icon="marker"
            active={tool === 'redact'}
            onPress={() => setTool('redact')}
          />
          <Chip
            label="Whiteout"
            icon="eraser"
            active={tool === 'whiteout'}
            onPress={() => setTool('whiteout')}
          />
          <Chip
            label="Highlight"
            icon="format-color-highlight"
            active={tool === 'highlight'}
            onPress={() => setTool('highlight')}
          />
          <Chip
            label="Sign"
            icon="draw-pen"
            active={tool === 'signature'}
            onPress={() => {
              setTool('signature');
              if (!savedSignatureSvg) setSigPadOpen(true);
            }}
          />
        </View>

        {tool === 'signature' ? (
          <View style={styles.sigControls}>
            <View style={styles.chipRow}>
              <AppText size={11} bold color={colors.muted}>
                SIZE:
              </AppText>
              {(Object.keys(STAMP_SIZES) as StampSize[]).map((sz) => (
                <Chip
                  key={sz}
                  label={STAMP_SIZES[sz].label}
                  active={stampSize === sz}
                  onPress={() => setStampSize(sz)}
                />
              ))}
            </View>
            <AppButton
              label={savedSignatureSvg ? 'Redraw' : 'Draw'}
              icon="draw"
              variant="secondary"
              onPress={() => setSigPadOpen(true)}
            />
          </View>
        ) : null}

        <View style={styles.zoomRow}>
          <AppText size={11} color={colors.muted} style={styles.flex}>
            {zoomPercent > 100 ? 'Drag with two fingers to pan' : 'Pinch canvas to zoom'}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom out markup canvas"
            disabled={zoomPercent <= 100}
            hitSlop={6}
            onPress={() => stepZoom(-0.5)}
            style={styles.zoomBtn}
          >
            <MaterialCommunityIcons
              name="magnify-minus-outline"
              size={18}
              color={zoomPercent <= 100 ? colors.muted : colors.primaryDark}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset markup zoom"
            hitSlop={6}
            onPress={resetZoom}
            style={styles.zoomReset}
          >
            <AppText size={11} bold color={colors.muted}>
              {zoomPercent}%
            </AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom in markup canvas"
            disabled={zoomPercent >= MAX_MARKUP_ZOOM * 100}
            hitSlop={6}
            onPress={() => stepZoom(0.5)}
            style={styles.zoomBtn}
          >
            <MaterialCommunityIcons
              name="magnify-plus-outline"
              size={18}
              color={zoomPercent >= MAX_MARKUP_ZOOM * 100 ? colors.muted : colors.primaryDark}
            />
          </Pressable>
        </View>

        {/* Interactive Page Canvas */}
        <View
          onLayout={handleLayout}
          {...panResponder.panHandlers}
          style={[
            styles.canvas,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                transform: [
                  { translateX: panAnim.x },
                  { translateY: panAnim.y },
                  { scale: zoomScaleAnim },
                ],
              },
            ]}
          >
            <PagePreviewImage
              uri={page.uri}
              filter={page.filter}
              rotation={page.rotation}
              height={canvasSize.height}
              frameWidth={canvasSize.width}
              frameStyle={styles.markupPage}
              onImageDimensions={setNaturalSize}
            />

            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: imgRect.x,
                top: imgRect.y,
                width: imgRect.width,
                height: imgRect.height,
              }}
            >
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
                if (ann.type === 'highlight') {
                  return <View key={ann.id} style={[boxStyle, styles.highlightBox]} />;
                }

                return (
                  <View key={ann.id} style={boxStyle}>
                    <SignatureOverlay svgMarkup={ann.svgMarkup} />
                  </View>
                );
              })}

              {draftRect ? (
                <View
                  style={[
                    styles.draftBox,
                    tool === 'whiteout'
                      ? styles.draftWhiteout
                      : tool === 'highlight'
                        ? styles.draftHighlight
                        : undefined,
                    {
                      left: `${draftRect.x * 100}%`,
                      top: `${draftRect.y * 100}%`,
                      width: `${draftRect.width * 100}%`,
                      height: `${draftRect.height * 100}%`,
                    },
                  ]}
                />
              ) : null}
            </View>
          </Animated.View>
        </View>

        <View style={styles.btnRow}>
          <AppButton
            label="Undo"
            icon="undo"
            variant="secondary"
            disabled={annotations.length === 0}
            onPress={() => setAnnotations((prev) => prev.slice(0, -1))}
            style={styles.flex}
          />
          <AppButton
            label="Clear"
            icon="eraser"
            variant="secondary"
            disabled={annotations.length === 0}
            onPress={() => setAnnotations([])}
            style={styles.flex}
          />
        </View>

        <AppButton
          label={`Apply (${annotations.length})`}
          icon="check"
          onPress={() => {
            onApplyAnnotations(annotations);
            onClose();
          }}
        />
      </BottomSheetModal>

      <SignaturePadModal
        visible={sigPadOpen}
        onClose={() => setSigPadOpen(false)}
        onSaveSignature={(svg) => {
          onSaveSignatureTemplate(svg);
          setSigPadOpen(false);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chipRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs + 2 },
  sigControls: { gap: spacing.sm },
  zoomRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  zoomBtn: { padding: 4 },
  zoomReset: { paddingHorizontal: 6, paddingVertical: 4, minWidth: 44, alignItems: 'center' },
  canvas: {
    width: '100%',
    height: 320,
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  markupPage: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderRadius: 0,
  },
  redactBox: {
    backgroundColor: '#000000',
    borderRadius: 2,
  },
  whiteoutBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 2,
  },
  highlightBox: {
    backgroundColor: 'rgba(250, 204, 21, 0.38)',
    borderRadius: 2,
  },
  draftBox: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    borderStyle: 'dashed',
  },
  draftWhiteout: {
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderColor: '#7C3AED',
  },
  draftHighlight: {
    backgroundColor: 'rgba(250, 204, 21, 0.42)',
    borderColor: '#CA8A04',
  },
  btnRow: { flexDirection: 'row', gap: spacing.sm },
});
