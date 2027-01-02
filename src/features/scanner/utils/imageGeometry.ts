import type { PageAnnotation, PageRotation } from '../types';

export type NormalizedPoint = {
  /** 0..1 relative to image width */
  x: number;
  /** 0..1 relative to image height */
  y: number;
};

export type QuadCorners = {
  tl: NormalizedPoint;
  tr: NormalizedPoint;
  br: NormalizedPoint;
  bl: NormalizedPoint;
};

export type ContainedRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * Computes the exact pixel rectangle where `resizeMode="contain"` renders a photo
 * inside a stage box — accounting for 90°/270° display rotation.
 */
export function computeContainedRect(
  stageW: number,
  stageH: number,
  naturalW: number,
  naturalH: number,
  rotation: PageRotation = 0,
): ContainedRect {
  if (stageW <= 0 || stageH <= 0 || naturalW <= 0 || naturalH <= 0) {
    return { x: 0, y: 0, width: stageW, height: stageH };
  }
  const sideways = rotation === 90 || rotation === 270;
  const effW = sideways ? naturalH : naturalW;
  const effH = sideways ? naturalW : naturalH;
  const stageRatio = stageW / stageH;
  const imgRatio = effW / effH;

  if (imgRatio > stageRatio) {
    const width = stageW;
    const height = stageW / imgRatio;
    return { x: 0, y: (stageH - height) / 2, width, height };
  }
  const height = stageH;
  const width = stageH * imgRatio;
  return { x: (stageW - width) / 2, y: 0, width, height };
}

function cross2d(o: NormalizedPoint, a: NormalizedPoint, b: NormalizedPoint): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * Returns the shoelace area of a quad in normalized [0..1]² space.
 */
export function quadArea(c: QuadCorners): number {
  const pts = [c.tl, c.tr, c.br, c.bl];
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/**
 * Verifies that the quad (tl → tr → br → bl) is strictly convex in clockwise screen
 * coordinates (Y downward) and has non-degenerate area. Rejects bowties and concave
 * corners dragged across the opposite diagonal.
 */
export function isConvexQuad(c: QuadCorners, minArea = 0.01): boolean {
  const pts = [c.tl, c.tr, c.br, c.bl];
  for (let i = 0; i < 4; i++) {
    const o = pts[i];
    const a = pts[(i + 1) % 4];
    const b = pts[(i + 2) % 4];
    // In screen coordinates (X right, Y down), clockwise turn has positive cross product
    if (cross2d(o, a, b) <= 1e-4) {
      return false;
    }
  }
  return quadArea(c) >= minArea;
}

/**
 * Transforms normalized image-relative annotation coordinates when the underlying image
 * is rotated 90° clockwise: (x, y) → (1 - y, x).
 */
export function rotateAnnotations90Cw(
  annotations: PageAnnotation[] | undefined,
): PageAnnotation[] | undefined {
  if (!annotations || annotations.length === 0) return annotations;
  return annotations.map((ann) => {
    const base = {
      ...ann,
      x: Math.max(0, Math.min(1, 1 - (ann.y + ann.height))),
      y: Math.max(0, Math.min(1, ann.x)),
      width: ann.height,
      height: ann.width,
    };
    if (base.type === 'path') {
      return {
        ...base,
        points: base.points.map(([px, py]): [number, number] => [
          Math.max(0, Math.min(1, 1 - py)),
          Math.max(0, Math.min(1, px)),
        ]),
      };
    }
    if (ann.type === 'shape' && (ann.shape === 'line' || ann.shape === 'arrow')) {
      const current = getShapeLineRotation(ann);
      const nextRotation = ((current + 90) % 360) as PageRotation;
      return {
        ...ann,
        x: base.x,
        y: base.y,
        width: base.width,
        height: base.height,
        lineRotation: nextRotation,
      };
    }
    return base;
  });
}

/**
 * Returns the clockwise orientation of a line/arrow shape within its bounding box.
 * 0 = bottom-left → top-right, 90 = top-left → bottom-right, 180 / 270 reverse diagonals.
 */
export function getShapeLineRotation(
  ann: Extract<PageAnnotation, { type: 'shape' }>,
): PageRotation {
  if (ann.lineRotation === 0 || ann.lineRotation === 90 || ann.lineRotation === 180 || ann.lineRotation === 270) {
    return ann.lineRotation;
  }
  return 0;
}

/**
 * Checks if any annotation on a page is intended to hide sensitive information.
 */
export function hasSensitiveMarkup(annotations: PageAnnotation[] | undefined): boolean {
  if (!annotations || annotations.length === 0) return false;
  return annotations.some((a) => a.type === 'redact' || a.type === 'whiteout' || a.type === 'heal');
}
