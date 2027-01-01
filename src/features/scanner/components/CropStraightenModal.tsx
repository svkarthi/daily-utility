import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Line, Path, Polygon } from 'react-native-svg';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  applyPerspectiveCropAndStraighten,
  DEFAULT_QUAD_CORNERS,
  detectDocumentCorners,
  FULL_QUAD_CORNERS,
  type QuadCorners,
} from '../services/imageTransformService';
import type { ScannedPage } from '../types';
import { computeContainedRect, hasSensitiveMarkup, isConvexQuad } from '../utils/imageGeometry';
import { renderPageForExport } from '../services/pageRenderService';

type CornerKey = keyof QuadCorners;
type EdgeKey = 'top' | 'right' | 'bottom' | 'left';
type DragHandle = CornerKey | EdgeKey;

type CropStraightenModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  onApplyUri: (newUri: string) => void;
  onClose: () => void;
};

const HANDLE_SIZE = 24;
const EDGE_BAR_LONG = 28;
const EDGE_BAR_SHORT = 8;
const LOUPE_SIZE = 86;
const LOUPE_ZOOM = 2.2;
const MIN_GAP = 0.08;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isCornerHandle(handle: DragHandle | null): handle is CornerKey {
  return handle === 'tl' || handle === 'tr' || handle === 'br' || handle === 'bl';
}

export default function CropStraightenModal({
  visible,
  page,
  onApplyUri,
  onClose,
}: CropStraightenModalProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [corners, setCorners] = useState<QuadCorners>(DEFAULT_QUAD_CORNERS);
  const [tilt, setTilt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 300, height: 320 });
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [activeCorner, setActiveCorner] = useState<CornerKey | null>(null);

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

  const cornersRef = useRef(corners);
  cornersRef.current = corners;
  const rectRef = useRef(imgRect);
  rectRef.current = imgRect;
  const activeHandleRef = useRef<DragHandle | null>(null);
  const dragOriginRef = useRef<QuadCorners>(DEFAULT_QUAD_CORNERS);
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    if (!visible || !page) {
      setBusy(false);
      setDetecting(false);
      setActiveCorner(null);
      return;
    }
    setCorners(DEFAULT_QUAD_CORNERS);
    setTilt(0);
    setBusy(false);
    setDetecting(false);
    setActiveCorner(null);
    setNaturalSize(null);
  }, [visible, page?.id, page?.uri]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          const rect = rectRef.current;
          if (rect.width <= 0 || rect.height <= 0) return;

          const cur = cornersRef.current;
          const toStage = (p: { x: number; y: number }) => ({
            x: rect.x + p.x * rect.width,
            y: rect.y + p.y * rect.height,
          });

          const candidates: { key: DragHandle; x: number; y: number; bias: number }[] = [
            { key: 'tl', ...toStage(cur.tl), bias: 0 },
            { key: 'tr', ...toStage(cur.tr), bias: 0 },
            { key: 'br', ...toStage(cur.br), bias: 0 },
            { key: 'bl', ...toStage(cur.bl), bias: 0 },
            {
              key: 'top',
              ...toStage({ x: (cur.tl.x + cur.tr.x) / 2, y: (cur.tl.y + cur.tr.y) / 2 }),
              bias: 12,
            },
            {
              key: 'right',
              ...toStage({ x: (cur.tr.x + cur.br.x) / 2, y: (cur.tr.y + cur.br.y) / 2 }),
              bias: 12,
            },
            {
              key: 'bottom',
              ...toStage({ x: (cur.bl.x + cur.br.x) / 2, y: (cur.bl.y + cur.br.y) / 2 }),
              bias: 12,
            },
            {
              key: 'left',
              ...toStage({ x: (cur.tl.x + cur.bl.x) / 2, y: (cur.tl.y + cur.bl.y) / 2 }),
              bias: 12,
            },
          ];

          let bestKey: DragHandle = 'tl';
          let bestScore = Infinity;
          for (const item of candidates) {
            const d = Math.hypot(item.x - locationX, item.y - locationY) + item.bias;
            if (d < bestScore) {
              bestScore = d;
              bestKey = item.key;
            }
          }

          activeHandleRef.current = bestKey;
          dragOriginRef.current = {
            tl: { ...cur.tl },
            tr: { ...cur.tr },
            br: { ...cur.br },
            bl: { ...cur.bl },
          };
          setActiveCorner(isCornerHandle(bestKey) ? bestKey : null);
        },
        onPanResponderMove: (_evt, gesture) => {
          const key = activeHandleRef.current;
          const rect = rectRef.current;
          if (!key || rect.width <= 0 || rect.height <= 0) return;

          const dx = gesture.dx / rect.width;
          const dy = gesture.dy / rect.height;
          const orig = dragOriginRef.current;

          setCorners((prev) => {
            const updated: QuadCorners = {
              tl: { ...prev.tl },
              tr: { ...prev.tr },
              br: { ...prev.br },
              bl: { ...prev.bl },
            };

            if (key === 'tl') {
              updated.tl = {
                x: clamp(orig.tl.x + dx, 0, prev.tr.x - MIN_GAP),
                y: clamp(orig.tl.y + dy, 0, prev.bl.y - MIN_GAP),
              };
            } else if (key === 'tr') {
              updated.tr = {
                x: clamp(orig.tr.x + dx, prev.tl.x + MIN_GAP, 1),
                y: clamp(orig.tr.y + dy, 0, prev.br.y - MIN_GAP),
              };
            } else if (key === 'br') {
              updated.br = {
                x: clamp(orig.br.x + dx, prev.bl.x + MIN_GAP, 1),
                y: clamp(orig.br.y + dy, prev.tr.y + MIN_GAP, 1),
              };
            } else if (key === 'bl') {
              updated.bl = {
                x: clamp(orig.bl.x + dx, 0, prev.br.x - MIN_GAP),
                y: clamp(orig.bl.y + dy, prev.tl.y + MIN_GAP, 1),
              };
            } else if (key === 'top') {
              const maxDelta = Math.min(
                orig.bl.y - orig.tl.y - MIN_GAP,
                orig.br.y - orig.tr.y - MIN_GAP,
              );
              const minDelta = Math.max(-orig.tl.y, -orig.tr.y);
              const safeDy = clamp(dy, minDelta, maxDelta);
              updated.tl.y = orig.tl.y + safeDy;
              updated.tr.y = orig.tr.y + safeDy;
            } else if (key === 'bottom') {
              const minDelta = Math.max(
                orig.tl.y - orig.bl.y + MIN_GAP,
                orig.tr.y - orig.br.y + MIN_GAP,
              );
              const maxDelta = Math.min(1 - orig.bl.y, 1 - orig.br.y);
              const safeDy = clamp(dy, minDelta, maxDelta);
              updated.bl.y = orig.bl.y + safeDy;
              updated.br.y = orig.br.y + safeDy;
            } else if (key === 'left') {
              const maxDelta = Math.min(
                orig.tr.x - orig.tl.x - MIN_GAP,
                orig.br.x - orig.bl.x - MIN_GAP,
              );
              const minDelta = Math.max(-orig.tl.x, -orig.bl.x);
              const safeDx = clamp(dx, minDelta, maxDelta);
              updated.tl.x = orig.tl.x + safeDx;
              updated.bl.x = orig.bl.x + safeDx;
            } else if (key === 'right') {
              const minDelta = Math.max(
                orig.tl.x - orig.tr.x + MIN_GAP,
                orig.bl.x - orig.br.x + MIN_GAP,
              );
              const maxDelta = Math.min(1 - orig.tr.x, 1 - orig.br.x);
              const safeDx = clamp(dx, minDelta, maxDelta);
              updated.tr.x = orig.tr.x + safeDx;
              updated.br.x = orig.br.x + safeDx;
            }

            // Reject concave or self-intersecting selections (e.g. corner dragged past opposite diagonal)
            return isConvexQuad(updated) ? updated : prev;
          });
        },
        onPanResponderRelease: () => {
          activeHandleRef.current = null;
          setActiveCorner(null);
        },
        onPanResponderTerminate: () => {
          activeHandleRef.current = null;
          setActiveCorner(null);
        },
      }),
    [],
  );

  const handleCanvasLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setCanvasSize({ width, height });
    }
  };

  const handleAutoDetect = async () => {
    if (!page || busy || detecting) return;
    const sid = sessionRef.current;
    setDetecting(true);
    try {
      const result = await detectDocumentCorners(page.uri);
      if (sessionRef.current !== sid) return;
      if (result.detected) {
        setCorners(result.corners);
        setTilt(0);
        showToast('Document edges detected', 'success');
      } else {
        showToast(result.reason, 'info');
      }
    } catch (err) {
      if (sessionRef.current !== sid) return;
      showToast(
        err instanceof Error ? err.message : 'Auto-detect failed — adjust corners manually',
        'error',
      );
    } finally {
      if (sessionRef.current === sid) setDetecting(false);
    }
  };

  const handleApply = async () => {
    if (!page || busy || detecting) return;
    if (!isConvexQuad(corners)) {
      showToast('Corners must form a valid non-overlapping rectangle.', 'error');
      return;
    }
    const sid = sessionRef.current;
    setBusy(true);
    try {
      let sourceUri = page.uri;
      // Burn redactions/whiteout into pixels BEFORE cropping so cropping can never
      // remove a mask and uncover hidden content (keeps filter non-destructive).
      if (hasSensitiveMarkup(page.annotations)) {
        const sanitized = await renderPageForExport(
          { ...page, filter: 'original' },
          { format: 'jpeg', quality: 'high' },
        );
        sourceUri = sanitized.uri;
      }
      const nextUri = await applyPerspectiveCropAndStraighten(sourceUri, corners, tilt);
      if (sessionRef.current !== sid) return;
      onApplyUri(nextUri);
      onClose();
    } catch (err) {
      if (sessionRef.current !== sid) return;
      showToast(
        err instanceof Error ? err.message : 'Could not crop & straighten page',
        'error',
      );
    } finally {
      if (sessionRef.current === sid) setBusy(false);
    }
  };

  if (!page) return null;

  const { width: cw, height: ch } = canvasSize;
  const px = (p: { x: number; y: number }) => ({
    x: imgRect.x + p.x * imgRect.width,
    y: imgRect.y + p.y * imgRect.height,
  });

  const tl = px(corners.tl);
  const tr = px(corners.tr);
  const br = px(corners.br);
  const bl = px(corners.bl);

  const pts = `${tl.x},${tl.y} ${tr.x},${tr.y} ${br.x},${br.y} ${bl.x},${bl.y}`;
  const maskPath = `M 0 0 H ${cw} V ${ch} H 0 Z M ${tl.x} ${tl.y} L ${tr.x} ${tr.y} L ${br.x} ${br.y} L ${bl.x} ${bl.y} Z`;

  // Real clipping boundary of the tilted source photo so users see white-margin edges when tilting
  const tiltedImgBoundaryPts = (() => {
    if (tilt === 0 || imgRect.width <= 0 || imgRect.height <= 0) return null;
    const cx = imgRect.x + imgRect.width / 2;
    const cy = imgRect.y + imgRect.height / 2;
    const rad = (tilt * Math.PI) / 180;
    const cosT = Math.cos(rad);
    const sinT = Math.sin(rad);
    const rotPt = (x: number, y: number) =>
      `${cx + (x - cx) * cosT - (y - cy) * sinT},${cy + (x - cx) * sinT + (y - cy) * cosT}`;
    return [
      rotPt(imgRect.x, imgRect.y),
      rotPt(imgRect.x + imgRect.width, imgRect.y),
      rotPt(imgRect.x + imgRect.width, imgRect.y + imgRect.height),
      rotPt(imgRect.x, imgRect.y + imgRect.height),
    ].join(' ');
  })();

  const edgeMidpoints = [
    { key: 'top', x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2, horizontal: true },
    { key: 'bottom', x: (bl.x + br.x) / 2, y: (bl.y + br.y) / 2, horizontal: true },
    { key: 'left', x: (tl.x + bl.x) / 2, y: (tl.y + bl.y) / 2, horizontal: false },
    { key: 'right', x: (tr.x + br.x) / 2, y: (tr.y + br.y) / 2, horizontal: false },
  ];

  const activePoint = activeCorner ? corners[activeCorner] : null;
  const loupeOnRight = activeCorner === 'tl' || activeCorner === 'bl';
  const quadValid = isConvexQuad(corners);

  return (
    <BottomSheetModal
      visible={visible}
      title="Crop & Straighten"
      subtitle="Drag any corner or edge bar to flatten perspective cleanly."
      onClose={onClose}
    >
      <View style={styles.presetRow}>
        <Pressable
          accessibilityRole="button"
          disabled={detecting || busy}
          onPress={() => void handleAutoDetect()}
          style={[styles.presetChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <MaterialCommunityIcons name="auto-fix" size={14} color={colors.primary} />
          <AppText size={12} semibold color={colors.text}>
            {detecting ? 'Detecting…' : 'Auto-detect'}
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={detecting || busy}
          onPress={() => {
            setCorners(FULL_QUAD_CORNERS);
            setTilt(0);
          }}
          style={[styles.presetChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <MaterialCommunityIcons name="fit-to-screen-outline" size={14} color={colors.muted} />
          <AppText size={12} semibold color={colors.text}>
            Full frame
          </AppText>
        </Pressable>
      </View>

      {/* Interactive 4-Corner + 4-Edge Studio Stage */}
      <View
        style={styles.stage}
        onLayout={handleCanvasLayout}
        {...panResponder.panHandlers}
      >
        <Image
          source={{ uri: page.uri }}
          resizeMode="contain"
          onLoad={({ nativeEvent }) => {
            const w = nativeEvent?.source?.width;
            const h = nativeEvent?.source?.height;
            if (typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0) {
              setNaturalSize({ width: w, height: h });
            }
          }}
          style={[
            styles.image,
            tilt !== 0 ? { transform: [{ rotate: `${tilt}deg` }] } : undefined,
          ]}
        />

        <Svg
          pointerEvents="none"
          width={cw}
          height={ch}
          style={StyleSheet.absoluteFill}
        >
          {/* Dimmed mask outside selected document quad */}
          <Path d={maskPath} fill="rgba(0, 0, 0, 0.52)" fillRule="evenodd" />

          {/* Tilted source-image edge outline so user sees real clipping boundary */}
          {tiltedImgBoundaryPts ? (
            <Polygon
              points={tiltedImgBoundaryPts}
              fill="transparent"
              stroke="rgba(255, 255, 255, 0.45)"
              strokeWidth={1.2}
              strokeDasharray="5,4"
            />
          ) : null}

          {/* Perspective Quad Outline */}
          <Polygon
            points={pts}
            fill="transparent"
            stroke={quadValid ? '#38BDF8' : '#F87171'}
            strokeWidth={2.5}
          />

          {/* Straighten Crosshair Grid */}
          <Line
            x1={(tl.x + tr.x) / 2}
            y1={(tl.y + tr.y) / 2}
            x2={(bl.x + br.x) / 2}
            y2={(bl.y + br.y) / 2}
            stroke="rgba(56, 189, 248, 0.5)"
            strokeWidth={1}
            strokeDasharray="4,4"
          />
          <Line
            x1={(tl.x + bl.x) / 2}
            y1={(tl.y + bl.y) / 2}
            x2={(tr.x + br.x) / 2}
            y2={(tr.y + br.y) / 2}
            stroke="rgba(56, 189, 248, 0.5)"
            strokeWidth={1}
            strokeDasharray="4,4"
          />
        </Svg>

        {/* 4 Draggable Edge Midpoint Bars (Samsung / Adobe style) */}
        {edgeMidpoints.map((edge) => (
          <View
            key={edge.key}
            pointerEvents="none"
            style={[
              styles.edgeBar,
              edge.horizontal
                ? {
                    width: EDGE_BAR_LONG,
                    height: EDGE_BAR_SHORT,
                    left: edge.x - EDGE_BAR_LONG / 2,
                    top: edge.y - EDGE_BAR_SHORT / 2,
                  }
                : {
                    width: EDGE_BAR_SHORT,
                    height: EDGE_BAR_LONG,
                    left: edge.x - EDGE_BAR_SHORT / 2,
                    top: edge.y - EDGE_BAR_LONG / 2,
                  },
            ]}
          />
        ))}

        {/* 4 Draggable Corner Handles */}
        {(
          [
            { key: 'tl', pt: tl },
            { key: 'tr', pt: tr },
            { key: 'br', pt: br },
            { key: 'bl', pt: bl },
          ] as const
        ).map(({ key, pt }) => (
          <View
            key={key}
            pointerEvents="none"
            style={[
              styles.handle,
              activeCorner === key && styles.handleActive,
              {
                left: pt.x - HANDLE_SIZE / 2,
                top: pt.y - HANDLE_SIZE / 2,
              },
            ]}
          />
        ))}

        {/* Live 2.2x Finger-Proof Corner Magnifier Loupe */}
        {activePoint && imgRect.width > 0 && imgRect.height > 0 ? (
          <View
            pointerEvents="none"
            style={[
              styles.loupe,
              loupeOnRight ? styles.loupeRight : styles.loupeLeft,
            ]}
          >
            <Image
              source={{ uri: page.uri }}
              resizeMode="stretch"
              style={{
                position: 'absolute',
                width: imgRect.width * LOUPE_ZOOM,
                height: imgRect.height * LOUPE_ZOOM,
                left: LOUPE_SIZE / 2 - activePoint.x * imgRect.width * LOUPE_ZOOM,
                top: LOUPE_SIZE / 2 - activePoint.y * imgRect.height * LOUPE_ZOOM,
              }}
            />
            <View style={styles.loupeCrossH} />
            <View style={styles.loupeCrossV} />
          </View>
        ) : null}
      </View>

      {/* Fine Straighten Tilt Bar (-15° to +15°) */}
      <View style={[styles.tiltBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <AppText size={12} semibold color={colors.muted}>
          Straighten
        </AppText>
        <View style={styles.tiltControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tilt left"
            hitSlop={8}
            onPress={() => setTilt((v) => Math.max(-15, v - 1))}
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
          </Pressable>
          <Pressable onPress={() => setTilt(0)} hitSlop={6}>
            <AppText size={13} bold color={tilt === 0 ? colors.muted : colors.primary}>
              {tilt > 0 ? `+${tilt}°` : `${tilt}°`}
            </AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tilt right"
            hitSlop={8}
            onPress={() => setTilt((v) => Math.min(15, v + 1))}
            style={[styles.stepBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <MaterialCommunityIcons name="plus" size={16} color={colors.text} />
          </Pressable>
        </View>
      </View>

      <View style={styles.actionRow}>
        <AppButton label="Cancel" variant="secondary" onPress={onClose} style={styles.flex} />
        <AppButton
          label={busy ? 'Applying…' : 'Apply'}
          icon="check"
          disabled={busy || detecting || !quadValid}
          onPress={() => void handleApply()}
          style={styles.flex}
        />
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  stage: {
    width: '100%',
    height: 320,
    borderRadius: radius.md,
    backgroundColor: '#0F172A',
    overflow: 'hidden',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  handle: {
    position: 'absolute',
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    borderRadius: HANDLE_SIZE / 2,
    backgroundColor: 'rgba(56, 189, 248, 0.25)',
    borderWidth: 3,
    borderColor: '#38BDF8',
  },
  handleActive: {
    backgroundColor: '#38BDF8',
    borderColor: '#FFFFFF',
  },
  edgeBar: {
    position: 'absolute',
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#38BDF8',
  },
  loupe: {
    position: 'absolute',
    top: 10,
    width: LOUPE_SIZE,
    height: LOUPE_SIZE,
    borderRadius: LOUPE_SIZE / 2,
    borderWidth: 2.5,
    borderColor: '#38BDF8',
    backgroundColor: '#0F172A',
    overflow: 'hidden',
  },
  loupeLeft: { left: 10 },
  loupeRight: { right: 10 },
  loupeCrossH: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: LOUPE_SIZE / 2 - 0.75,
    height: 1.5,
    backgroundColor: 'rgba(56, 189, 248, 0.85)',
  },
  loupeCrossV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: LOUPE_SIZE / 2 - 0.75,
    width: 1.5,
    backgroundColor: 'rgba(56, 189, 248, 0.85)',
  },
  tiltBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  tiltControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  flex: { flex: 1 },
});
