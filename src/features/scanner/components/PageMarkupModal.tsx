import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Ellipse, Line, Path, Rect } from 'react-native-svg';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import type { PageAnnotation, ScannedPage, ShapeKind } from '../types';
import { computeContainedRect, getShapeLineRotation } from '../utils/imageGeometry';
import InkStampExtractorModal from './InkStampExtractorModal';
import PagePreviewImage, { SignatureOverlay } from './PagePreviewImage';
import SignaturePadModal from './SignaturePadModal';

type MarkupTool =
  | 'select'
  | 'redact'
  | 'whiteout'
  | 'heal'
  | 'highlight'
  | 'pen'
  | 'shape'
  | 'text'
  | 'signature'
  | 'stamp';
type BoxTool = 'redact' | 'whiteout' | 'heal' | 'highlight' | 'shape';
type StampSize = 'small' | 'medium' | 'large';

function isBoxTool(t: MarkupTool): t is BoxTool {
  return t === 'redact' || t === 'whiteout' || t === 'heal' || t === 'highlight' || t === 'shape';
}

const STAMP_SIZES: Record<StampSize, { width: number; height: number; label: string }> = {
  small: { width: 0.24, height: 0.11, label: 'Small' },
  medium: { width: 0.34, height: 0.15, label: 'Medium' },
  large: { width: 0.46, height: 0.2, label: 'Large' },
};

const INK_COLORS = [
  { label: 'Blue', hex: '#1D4ED8' },
  { label: 'Black', hex: '#111827' },
  { label: 'Red', hex: '#DC2626' },
  { label: 'Green', hex: '#15803D' },
];

const QUICK_TEXT_STAMPS = [
  { label: 'Date', value: () => new Date().toLocaleDateString() },
  { label: '✓', value: () => '✓' },
  { label: '✗', value: () => '✗' },
  { label: 'APPROVED', value: () => 'APPROVED' },
  { label: 'PAID', value: () => 'PAID' },
];

const MAX_MARKUP_ZOOM = 5;
type TouchPoint = { locationX: number; locationY: number };

type PageMarkupModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  savedSignatureSvg: string | null;
  savedInkStampUri?: string | null;
  onSaveSignatureTemplate: (svgMarkup: string) => void;
  onSaveInkStampUri?: (uri: string) => void;
  onApplyAnnotations: (annotations: PageAnnotation[]) => void;
  onClose: () => void;
};

export default function PageMarkupModal({
  visible,
  page,
  savedSignatureSvg,
  savedInkStampUri = null,
  onSaveSignatureTemplate,
  onSaveInkStampUri,
  onApplyAnnotations,
  onClose,
}: PageMarkupModalProps) {
  const { colors } = useTheme();
  const [tool, setTool] = useState<MarkupTool>('redact');
  const [stampSize, setStampSize] = useState<StampSize>('medium');
  const [inkColor, setInkColor] = useState('#1D4ED8');
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rect');
  const [textDraft, setTextDraft] = useState('APPROVED');
  const [annotations, setAnnotationsState] = useState<PageAnnotation[]>([]);
  const [redoStack, setRedoStack] = useState<PageAnnotation[][]>([]);
  const [undoStack, setUndoStack] = useState<PageAnnotation[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sigPadOpen, setSigPadOpen] = useState(false);
  const [inkModalOpen, setInkModalOpen] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(100);

  const [canvasSize, setCanvasSize] = useState({ width: 300, height: 360 });
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [draftRect, setDraftRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [draftPath, setDraftPath] = useState<[number, number][] | null>(null);
  const draftRef = useRef<{ x: number; y: number; width: number; height: number } | null>(null);
  const draftPathRef = useRef<[number, number][] | null>(null);

  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const commitAnnotations = (updater: (prev: PageAnnotation[]) => PageAnnotation[]) => {
    const prev = annotationsRef.current;
    const next = updater(prev);
    if (next === prev) return;
    annotationsRef.current = next;
    setAnnotationsState(next);
    setUndoStack((u) => [...u.slice(-24), prev]);
    setRedoStack([]);
  };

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
  const inkStampRef = useRef(savedInkStampUri);
  inkStampRef.current = savedInkStampUri;
  const sizeRef = useRef(stampSize);
  sizeRef.current = stampSize;
  const colorRef = useRef(inkColor);
  colorRef.current = inkColor;
  const shapeRef = useRef(shapeKind);
  shapeRef.current = shapeKind;
  const textRef = useRef(textDraft);
  textRef.current = textDraft;
  const canvasRef = useRef(canvasSize);
  canvasRef.current = canvasSize;
  const imgRectRef = useRef(imgRect);
  imgRectRef.current = imgRect;
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const tapPointRef = useRef<{ x: number; y: number } | null>(null);
  const moveOriginRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    mode: 'move' | 'resize';
    snapshot: PageAnnotation[];
  } | null>(null);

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
  const gestureModeRef = useRef<'idle' | 'draw' | 'select' | 'pinch' | 'ignore'>('idle');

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
    draftPathRef.current = null;
    setDraftRect(null);
    setDraftPath(null);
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
    setAnnotationsState(page.annotations ?? []);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedId(null);
    setNaturalSize(null);
    setDraftRect(null);
    setDraftPath(null);
    draftRef.current = null;
    draftPathRef.current = null;
    dragStartRef.current = null;
    tapPointRef.current = null;
    moveOriginRef.current = null;
    pinchRef.current = null;
    gestureModeRef.current = 'idle';
    applyZoomValues(1, 0, 0);
    setZoomPercent(100);
  }, [visible, page]);

  const hitTestAnnotation = (pt: { x: number; y: number }): PageAnnotation | null => {
    const list = annotationsRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const ann = list[i];
      if (
        pt.x >= ann.x - 0.02 &&
        pt.x <= ann.x + ann.width + 0.02 &&
        pt.y >= ann.y - 0.02 &&
        pt.y <= ann.y + ann.height + 0.02
      ) {
        return ann;
      }
    }
    return null;
  };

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
          const point = toPagePoint(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
          tapPointRef.current = point;

          if (toolRef.current === 'select') {
            gestureModeRef.current = 'select';
            const hit = hitTestAnnotation(point);
            if (!hit) {
              setSelectedId(null);
              moveOriginRef.current = null;
              return;
            }
            setSelectedId(hit.id);
            const nearBR =
              Math.abs(point.x - (hit.x + hit.width)) < 0.05 &&
              Math.abs(point.y - (hit.y + hit.height)) < 0.05;
            moveOriginRef.current = {
              id: hit.id,
              startX: point.x,
              startY: point.y,
              origX: hit.x,
              origY: hit.y,
              origW: hit.width,
              origH: hit.height,
              mode: nearBR && hit.type !== 'path' ? 'resize' : 'move',
              snapshot: annotationsRef.current,
            };
            return;
          }

          gestureModeRef.current = 'draw';
          if (toolRef.current === 'pen') {
            const pts: [number, number][] = [[point.x, point.y]];
            draftPathRef.current = pts;
            setDraftPath(pts);
            return;
          }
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
          const cur = toPagePoint(evt.nativeEvent.locationX, evt.nativeEvent.locationY);

          if (gestureModeRef.current === 'select' && moveOriginRef.current) {
            const m = moveOriginRef.current;
            const dx = cur.x - m.startX;
            const dy = cur.y - m.startY;
            setAnnotationsState((prev) =>
              prev.map((ann) => {
                if (ann.id !== m.id) return ann;
                if (m.mode === 'resize') {
                  return {
                    ...ann,
                    width: Math.max(0.05, Math.min(1 - ann.x, m.origW + dx)),
                    height: Math.max(0.03, Math.min(1 - ann.y, m.origH + dy)),
                  };
                }
                const nx = clamp01(Math.min(1 - ann.width, m.origX + dx));
                const ny = clamp01(Math.min(1 - ann.height, m.origY + dy));
                if (ann.type === 'path') {
                  const sdx = nx - ann.x;
                  const sdy = ny - ann.y;
                  return {
                    ...ann,
                    x: nx,
                    y: ny,
                    points: ann.points.map(([px, py]): [number, number] => [
                      clamp01(px + sdx),
                      clamp01(py + sdy),
                    ]),
                  };
                }
                return { ...ann, x: nx, y: ny };
              }),
            );
            return;
          }

          if (gestureModeRef.current !== 'draw') return;

          if (toolRef.current === 'pen' && draftPathRef.current) {
            const prevPts = draftPathRef.current;
            const last = prevPts[prevPts.length - 1];
            if (!last || Math.hypot(cur.x - last[0], cur.y - last[1]) >= 0.008) {
              const nextPts: [number, number][] = [...prevPts, [cur.x, cur.y]];
              draftPathRef.current = nextPts;
              setDraftPath(nextPts);
            }
            return;
          }

          if (!isBoxTool(toolRef.current) || !dragStartRef.current) return;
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

          if (mode === 'select') {
            if (moveOriginRef.current) {
              const snap = moveOriginRef.current.snapshot;
              moveOriginRef.current = null;
              if (snap !== annotationsRef.current) {
                setUndoStack((u) => [...u.slice(-24), snap]);
                setRedoStack([]);
              }
            }
            return;
          }

          if (mode === 'pinch' || mode === 'ignore') {
            dragStartRef.current = null;
            draftRef.current = null;
            draftPathRef.current = null;
            setDraftRect(null);
            setDraftPath(null);
            setZoomPercent(Math.round(zoomRef.current.scale * 100));
            return;
          }

          if (toolRef.current === 'pen' && draftPathRef.current) {
            const pts = draftPathRef.current;
            draftPathRef.current = null;
            setDraftPath(null);
            if (pts.length > 0) {
              let minX = 1;
              let minY = 1;
              let maxX = 0;
              let maxY = 0;
              pts.forEach(([px, py]) => {
                if (px < minX) minX = px;
                if (px > maxX) maxX = px;
                if (py < minY) minY = py;
                if (py > maxY) maxY = py;
              });
              commitAnnotations((prev) => [
                ...prev,
                {
                  id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  type: 'path',
                  x: minX,
                  y: minY,
                  width: Math.max(0.02, maxX - minX),
                  height: Math.max(0.02, maxY - minY),
                  points: pts,
                  color: colorRef.current,
                  strokeWidth: 0.007,
                },
              ]);
            }
            return;
          }

          if (toolRef.current === 'text') {
            const fallback = tapPointRef.current;
            tapPointRef.current = null;
            const point =
              evt?.nativeEvent && typeof evt.nativeEvent.locationX === 'number'
                ? toPagePoint(evt.nativeEvent.locationX, evt.nativeEvent.locationY)
                : fallback;
            const label = textRef.current.trim();
            if (!point || !label) return;
            const dims = STAMP_SIZES[sizeRef.current];
            const w = dims.width;
            const h = Math.max(0.055, dims.height * 0.48);
            const x = clamp01(Math.min(point.x - w / 2, 1 - w));
            const y = clamp01(Math.min(point.y - h / 2, 1 - h));
            const id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            commitAnnotations((prev) => [
              ...prev,
              {
                id,
                type: 'text',
                x,
                y,
                width: w,
                height: h,
                text: label,
                color: colorRef.current,
                bgColor: 'rgba(255,255,255,0.88)',
              },
            ]);
            setSelectedId(id);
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
            commitAnnotations((prev) => [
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

          if (toolRef.current === 'stamp') {
            const fallback = tapPointRef.current;
            tapPointRef.current = null;
            const point =
              evt?.nativeEvent && typeof evt.nativeEvent.locationX === 'number'
                ? toPagePoint(evt.nativeEvent.locationX, evt.nativeEvent.locationY)
                : fallback;
            if (!point) return;
            if (!inkStampRef.current) {
              setInkModalOpen(true);
              return;
            }
            const dims = STAMP_SIZES[sizeRef.current];
            const x = clamp01(Math.min(point.x - dims.width / 2, 1 - dims.width));
            const y = clamp01(Math.min(point.y - dims.height / 2, 1 - dims.height));
            commitAnnotations((prev) => [
              ...prev,
              {
                id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                type: 'stamp',
                x,
                y,
                width: dims.width,
                height: dims.height,
                imageUri: inkStampRef.current as string,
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
          const finalWidth = current.width < 0.04 ? 0.28 : current.width;
          const finalHeight =
            current.height < 0.03 ? (activeBoxTool === 'shape' ? 0.14 : 0.05) : current.height;
          const id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const x = clamp01(Math.min(current.x, 1 - finalWidth));
          const y = clamp01(Math.min(current.y, 1 - finalHeight));

          if (activeBoxTool === 'shape') {
            commitAnnotations((prev) => [
              ...prev,
              {
                id,
                type: 'shape',
                shape: shapeRef.current,
                color: colorRef.current,
                strokeWidth: 0.007,
                x,
                y,
                width: finalWidth,
                height: finalHeight,
              },
            ]);
          } else {
            commitAnnotations((prev) => [
              ...prev,
              {
                id,
                type: activeBoxTool,
                x,
                y,
                width: finalWidth,
                height: finalHeight,
              },
            ]);
          }
        },
        onPanResponderTerminate: () => {
          gestureModeRef.current = 'idle';
          pinchRef.current = null;
          dragStartRef.current = null;
          moveOriginRef.current = null;
          draftRef.current = null;
          draftPathRef.current = null;
          setDraftRect(null);
          setDraftPath(null);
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

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [annotations, ...r.slice(0, 24)]);
    setAnnotationsState(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[0];
    setRedoStack((r) => r.slice(1));
    setUndoStack((u) => [...u.slice(-24), annotations]);
    setAnnotationsState(next);
  };

  const selectedAnn = annotations.find((a) => a.id === selectedId) ?? null;

  const handleDeleteSelected = () => {
    if (!selectedId) return;
    commitAnnotations((prev) => prev.filter((a) => a.id !== selectedId));
    setSelectedId(null);
  };

  const handleDuplicateSelected = () => {
    if (!selectedAnn) return;
    const nextX = clamp01(Math.min(1 - selectedAnn.width, selectedAnn.x + 0.04));
    const nextY = clamp01(Math.min(1 - selectedAnn.height, selectedAnn.y + 0.04));
    const nextId = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const copy: PageAnnotation =
      selectedAnn.type === 'path'
        ? {
            ...selectedAnn,
            id: nextId,
            x: nextX,
            y: nextY,
            points: selectedAnn.points.map(([px, py]): [number, number] => [
              clamp01(px + (nextX - selectedAnn.x)),
              clamp01(py + (nextY - selectedAnn.y)),
            ]),
          }
        : {
            ...selectedAnn,
            id: nextId,
            x: nextX,
            y: nextY,
          };
    commitAnnotations((prev) => [...prev, copy]);
    setSelectedId(copy.id);
  };

  const handleReorderSelected = (dir: 'front' | 'back') => {
    if (!selectedId) return;
    commitAnnotations((prev) => {
      const idx = prev.findIndex((a) => a.id === selectedId);
      if (idx < 0) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      if (dir === 'front') copy.push(item);
      else copy.unshift(item);
      return copy;
    });
  };

  const handleScaleSelected = (delta: number) => {
    if (!selectedId) return;
    commitAnnotations((prev) =>
      prev.map((a) => {
        if (a.id !== selectedId || a.type === 'path') return a;
        const nw = Math.max(0.06, Math.min(1 - a.x, a.width + delta));
        const nh = Math.max(0.03, Math.min(1 - a.y, a.height + delta * 0.6));
        return { ...a, width: nw, height: nh };
      }),
    );
  };

  if (!page) return null;

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title="Markup Page"
        subtitle={
          tool === 'select'
            ? 'Tap any markup item to move, resize, reorder, duplicate, or delete it.'
            : tool === 'redact'
              ? 'Drag or tap over sensitive details to black them out.'
              : tool === 'whiteout'
                ? 'Drag or tap over stains, marks, or stray text to clean them white.'
                : tool === 'heal'
                  ? 'Drag or tap over fingers, stains, or marks to erase with color-matched paper.'
                  : tool === 'highlight'
                    ? 'Drag or tap over key lines to highlight them in yellow.'
                    : tool === 'pen'
                      ? 'Draw freehand annotations directly onto the page.'
                      : tool === 'shape'
                        ? 'Drag on the page to place a rectangle, ellipse, line, or arrow.'
                        : tool === 'text'
                          ? 'Choose a label or date, then tap anywhere on the page to place it.'
                          : tool === 'stamp'
                            ? savedInkStampUri
                              ? 'Tap anywhere on the page to place your extracted real ink signature or stamp.'
                              : 'Extract a transparent PNG from a photo of your pen signature or stamp.'
                            : savedSignatureSvg
                              ? 'Tap anywhere on the page to stamp your signature.'
                              : 'Draw your signature once, then tap anywhere on the page to stamp it.'
        }
        onClose={onClose}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Chip label="Select" icon="cursor-default-outline" active={tool === 'select'} onPress={() => setTool('select')} />
          <Chip label="Redact" icon="marker" active={tool === 'redact'} onPress={() => setTool('redact')} />
          <Chip label="Whiteout" icon="eraser" active={tool === 'whiteout'} onPress={() => setTool('whiteout')} />
          <Chip label="Magic Eraser" icon="auto-fix" active={tool === 'heal'} onPress={() => setTool('heal')} />
          <Chip label="Highlight" icon="format-color-highlight" active={tool === 'highlight'} onPress={() => setTool('highlight')} />
          <Chip label="Pen" icon="pencil" active={tool === 'pen'} onPress={() => setTool('pen')} />
          <Chip label="Shapes" icon="shape-outline" active={tool === 'shape'} onPress={() => setTool('shape')} />
          <Chip label="Text" icon="format-text" active={tool === 'text'} onPress={() => setTool('text')} />
          <Chip
            label="Sign"
            icon="draw-pen"
            active={tool === 'signature'}
            onPress={() => {
              setTool('signature');
              if (!savedSignatureSvg) setSigPadOpen(true);
            }}
          />
          <Chip
            label="Ink Stamp"
            icon="stamper"
            active={tool === 'stamp'}
            onPress={() => {
              setTool('stamp');
              if (!savedInkStampUri) setInkModalOpen(true);
            }}
          />
        </ScrollView>

        {/* Selected Object Transform Inspector */}
        {tool === 'select' && selectedAnn ? (
          <View style={[styles.inspectorRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {selectedAnn.type !== 'path' ? (
              <>
                <Chip label="− Size" onPress={() => handleScaleSelected(-0.05)} active={false} />
                <Chip label="+ Size" onPress={() => handleScaleSelected(0.05)} active={false} />
              </>
            ) : null}
            <Chip label="Front" onPress={() => handleReorderSelected('front')} active={false} />
            <Chip label="Back" onPress={() => handleReorderSelected('back')} active={false} />
            <Chip label="Copy" icon="content-copy" onPress={handleDuplicateSelected} active={false} />
            <Chip label="Delete" icon="trash-can-outline" onPress={handleDeleteSelected} active={false} />
          </View>
        ) : null}

        {/* Color / Shape / Text Sub-Controls */}
        {tool === 'pen' || tool === 'shape' || tool === 'text' ? (
          <View style={styles.sigControls}>
            <View style={styles.chipRow}>
              {INK_COLORS.map((c) => (
                <Chip
                  key={c.hex}
                  label={c.label}
                  active={inkColor === c.hex}
                  onPress={() => setInkColor(c.hex)}
                />
              ))}
            </View>
            {tool === 'shape' ? (
              <View style={styles.chipRow}>
                {(
                  [
                    { id: 'rect', label: 'Rect' },
                    { id: 'ellipse', label: 'Circle' },
                    { id: 'line', label: 'Line' },
                    { id: 'arrow', label: 'Arrow' },
                  ] as const
                ).map((s) => (
                  <Chip
                    key={s.id}
                    label={s.label}
                    active={shapeKind === s.id}
                    onPress={() => setShapeKind(s.id)}
                  />
                ))}
              </View>
            ) : null}
            {tool === 'text' ? (
              <>
                <View style={styles.chipRow}>
                  {QUICK_TEXT_STAMPS.map((q) => (
                    <Chip
                      key={q.label}
                      label={q.label}
                      active={textDraft === q.value()}
                      onPress={() => setTextDraft(q.value())}
                    />
                  ))}
                </View>
                <TextInput
                  value={textDraft}
                  onChangeText={setTextDraft}
                  placeholder="Label text to stamp"
                  placeholderTextColor={colors.muted}
                  style={[
                    styles.textInput,
                    { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
                  ]}
                />
              </>
            ) : null}
          </View>
        ) : null}

        {tool === 'signature' || tool === 'stamp' ? (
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
            {tool === 'signature' ? (
              <AppButton
                label={savedSignatureSvg ? 'Redraw' : 'Draw'}
                icon="draw"
                variant="secondary"
                onPress={() => setSigPadOpen(true)}
              />
            ) : (
              <AppButton
                label={savedInkStampUri ? 'Change Ink Stamp' : 'Extract From Photo'}
                icon="stamper"
                variant="secondary"
                onPress={() => setInkModalOpen(true)}
              />
            )}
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
          style={[styles.canvas, { backgroundColor: colors.surface, borderColor: colors.border }]}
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
                const isSelected = ann.id === selectedId;
                const boxStyle = {
                  position: 'absolute' as const,
                  left: `${ann.x * 100}%` as const,
                  top: `${ann.y * 100}%` as const,
                  width: `${ann.width * 100}%` as const,
                  height: `${ann.height * 100}%` as const,
                };
                const selOutline = isSelected ? styles.selectedOutline : undefined;

                if (ann.type === 'redact') {
                  return <View key={ann.id} style={[boxStyle, styles.redactBox, selOutline]} />;
                }
                if (ann.type === 'whiteout') {
                  return <View key={ann.id} style={[boxStyle, styles.whiteoutBox, selOutline]} />;
                }
                if (ann.type === 'heal') {
                  return <View key={ann.id} style={[boxStyle, styles.healBox, selOutline]} />;
                }
                if (ann.type === 'highlight') {
                  return <View key={ann.id} style={[boxStyle, styles.highlightBox, selOutline]} />;
                }
                if (ann.type === 'stamp') {
                  return (
                    <View
                      key={ann.id}
                      style={[
                        boxStyle,
                        ann.opacity !== undefined ? { opacity: ann.opacity } : undefined,
                        selOutline,
                      ]}
                    >
                      <Image source={{ uri: ann.imageUri }} resizeMode="contain" style={styles.stampImg} />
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
                        selOutline,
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
                            fontSize: Math.max(12, Math.round(ann.height * imgRect.height * 0.58)),
                          },
                        ]}
                      >
                        {ann.text}
                      </Text>
                    </View>
                  );
                }
                if (ann.type === 'shape') {
                  const strokePx = Math.max(2, ann.strokeWidth * Math.min(imgRect.width, imgRect.height));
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
                    <View
                      key={ann.id}
                      style={[
                        boxStyle,
                        ann.opacity !== undefined ? { opacity: ann.opacity } : undefined,
                        selOutline,
                      ]}
                    >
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
                    <View
                      key={ann.id}
                      style={[
                        StyleSheet.absoluteFill,
                        ann.opacity !== undefined ? { opacity: ann.opacity } : undefined,
                      ]}
                    >
                      <Svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none">
                        <Path
                          d={d}
                          stroke={ann.color}
                          strokeWidth={Math.max(2, ann.strokeWidth * Math.min(imgRect.width, imgRect.height))}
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
                  <View key={ann.id} style={[boxStyle, selOutline]}>
                    <SignatureOverlay svgMarkup={ann.svgMarkup} />
                  </View>
                );
              })}

              {draftPath && draftPath.length > 0 ? (
                <View style={StyleSheet.absoluteFill}>
                  <Svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none">
                    <Path
                      d={
                        draftPath.length === 1
                          ? `M ${(draftPath[0][0] * 1000).toFixed(1)} ${(draftPath[0][1] * 1000).toFixed(1)} L ${(draftPath[0][0] * 1000 + 0.5).toFixed(1)} ${(draftPath[0][1] * 1000 + 0.5).toFixed(1)}`
                          : draftPath
                              .map(([px, py], i) => `${i === 0 ? 'M' : 'L'} ${(px * 1000).toFixed(1)} ${(py * 1000).toFixed(1)}`)
                              .join(' ')
                      }
                      stroke={inkColor}
                      strokeWidth={Math.max(2, 0.007 * Math.min(imgRect.width, imgRect.height))}
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  </Svg>
                </View>
              ) : null}

              {draftRect ? (
                <View
                  style={[
                    styles.draftBox,
                    tool === 'whiteout'
                      ? styles.draftWhiteout
                      : tool === 'heal'
                        ? styles.draftHeal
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
            disabled={undoStack.length === 0 && annotations.length === 0}
            onPress={() => {
              if (undoStack.length > 0) handleUndo();
              else setAnnotationsState((prev) => prev.slice(0, -1));
            }}
            style={styles.flex}
          />
          <AppButton
            label="Redo"
            icon="redo"
            variant="secondary"
            disabled={redoStack.length === 0}
            onPress={handleRedo}
            style={styles.flex}
          />
          <AppButton
            label="Clear"
            icon="eraser"
            variant="secondary"
            disabled={annotations.length === 0}
            onPress={() => {
              commitAnnotations(() => []);
              setSelectedId(null);
            }}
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

      <InkStampExtractorModal
        visible={inkModalOpen}
        initialStampUri={savedInkStampUri}
        onClose={() => setInkModalOpen(false)}
        onSaveStamp={(uri) => {
          onSaveInkStampUri?.(uri);
          setInkModalOpen(false);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chipRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs + 2 },
  inspectorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    padding: 6,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  sigControls: { gap: spacing.xs + 2 },
  textInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
  },
  zoomRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  zoomBtn: { padding: 4 },
  zoomReset: { paddingHorizontal: 6, paddingVertical: 4, minWidth: 44, alignItems: 'center' },
  canvas: {
    width: '100%',
    height: 300,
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
  selectedOutline: {
    borderWidth: 2,
    borderColor: '#7C3AED',
    borderStyle: 'dashed',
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
    borderColor: 'rgba(124, 58, 237, 0.45)',
    borderStyle: 'dashed',
    borderRadius: 3,
  },
  stampImg: {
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
  draftHeal: {
    backgroundColor: 'rgba(148, 163, 184, 0.35)',
    borderColor: '#7C3AED',
  },
  draftHighlight: {
    backgroundColor: 'rgba(250, 204, 21, 0.42)',
    borderColor: '#CA8A04',
  },
  btnRow: { flexDirection: 'row', gap: spacing.sm },
});
