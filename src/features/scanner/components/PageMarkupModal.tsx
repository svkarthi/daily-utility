import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  PanResponder,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import type { PageAnnotation, ScannedPage } from '../types';
import { SignatureOverlay } from './PagePreviewImage';
import SignaturePadModal from './SignaturePadModal';

type MarkupTool = 'redact' | 'signature';
type StampSize = 'small' | 'medium' | 'large';

const STAMP_SIZES: Record<StampSize, { width: number; height: number; label: string }> = {
  small: { width: 0.24, height: 0.11, label: 'Small' },
  medium: { width: 0.34, height: 0.15, label: 'Medium' },
  large: { width: 0.46, height: 0.2, label: 'Large' },
};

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

  const [canvasSize, setCanvasSize] = useState({ width: 300, height: 360 });
  const [draftRect, setDraftRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    if (visible && page) {
      setAnnotations(page.annotations ?? []);
      setDraftRect(null);
    }
  }, [visible, page]);

  // Keep refs fresh for PanResponder callbacks
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const sigRef = useRef(savedSignatureSvg);
  sigRef.current = savedSignatureSvg;
  const sizeRef = useRef(stampSize);
  sizeRef.current = stampSize;
  const canvasRef = useRef(canvasSize);
  canvasRef.current = canvasSize;
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          const { width, height } = canvasRef.current;
          if (width <= 0 || height <= 0) return;

          const nx = clamp01(locationX / width);
          const ny = clamp01(locationY / height);

          if (toolRef.current === 'signature') {
            if (!sigRef.current) {
              setSigPadOpen(true);
              return;
            }
            const dims = STAMP_SIZES[sizeRef.current];
            const x = clamp01(Math.min(nx - dims.width / 2, 1 - dims.width));
            const y = clamp01(Math.min(ny - dims.height / 2, 1 - dims.height));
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
          } else {
            dragStartRef.current = { x: nx, y: ny };
            setDraftRect({ x: nx, y: ny, width: 0.02, height: 0.02 });
          }
        },
        onPanResponderMove: (evt) => {
          if (toolRef.current !== 'redact' || !dragStartRef.current) return;
          const { locationX, locationY } = evt.nativeEvent;
          const { width, height } = canvasRef.current;
          if (width <= 0 || height <= 0) return;

          const curX = clamp01(locationX / width);
          const curY = clamp01(locationY / height);
          const start = dragStartRef.current;

          setDraftRect({
            x: Math.min(start.x, curX),
            y: Math.min(start.y, curY),
            width: Math.max(0.03, Math.abs(curX - start.x)),
            height: Math.max(0.02, Math.abs(curY - start.y)),
          });
        },
        onPanResponderRelease: () => {
          if (toolRef.current !== 'redact' || !dragStartRef.current) return;
          setDraftRect((current) => {
            if (current) {
              // If user simply tapped instead of dragging, create a handy default bar
              const finalWidth = current.width < 0.04 ? 0.28 : current.width;
              const finalHeight = current.height < 0.03 ? 0.05 : current.height;
              setAnnotations((prev) => [
                ...prev,
                {
                  id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  type: 'redact',
                  x: clamp01(Math.min(current.x, 1 - finalWidth)),
                  y: clamp01(Math.min(current.y, 1 - finalHeight)),
                  width: finalWidth,
                  height: finalHeight,
                },
              ]);
            }
            return null;
          });
          dragStartRef.current = null;
        },
      }),
    [],
  );

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setCanvasSize({ width, height });
    }
  };

  if (!page) return null;

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title="Sign & Redact Page"
        subtitle={
          tool === 'redact'
            ? 'Drag or tap over sensitive details (ID digits, phone numbers) to black them out.'
            : savedSignatureSvg
              ? 'Tap anywhere on the page to stamp your signature.'
              : 'Draw your signature once, then tap anywhere on the page to stamp it.'
        }
        onClose={onClose}
      >
        <View style={styles.chipRow}>
          <Chip
            label="Black-Out Redact"
            icon="marker"
            active={tool === 'redact'}
            onPress={() => setTool('redact')}
          />
          <Chip
            label="Stamp Signature"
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
              label={savedSignatureSvg ? 'Redraw Saved Signature' : 'Draw Signature'}
              icon="draw"
              variant="secondary"
              onPress={() => setSigPadOpen(true)}
            />
          </View>
        ) : null}

        {/* Interactive Page Canvas */}
        <View
          onLayout={handleLayout}
          {...panResponder.panHandlers}
          style={[
            styles.canvas,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Image source={{ uri: page.uri }} resizeMode="contain" style={styles.image} />

          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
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
            label="Clear All"
            icon="eraser"
            variant="secondary"
            disabled={annotations.length === 0}
            onPress={() => setAnnotations([])}
            style={styles.flex}
          />
        </View>

        <AppButton
          label={`Apply Markup (${annotations.length})`}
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
  canvas: {
    width: '100%',
    height: 320,
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  image: { width: '100%', height: '100%' },
  redactBox: {
    backgroundColor: '#000000',
    borderRadius: 2,
  },
  draftBox: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    borderStyle: 'dashed',
  },
  btnRow: { flexDirection: 'row', gap: spacing.sm },
});
