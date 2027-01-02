import { File } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Image, Platform } from 'react-native';

import {
  PDF_QUALITY_PRESETS,
  type PageAnnotation,
  type PdfQuality,
  type ScannedDocument,
  type ScannedPage,
} from '../types';
import { getCssFilter } from '../utils/docUtils';
import { getShapeLineRotation, hasSensitiveMarkup } from '../utils/imageGeometry';
import { renderEditedPageNative } from './imageTransformService';

export type RenderedPageOutput = {
  /** File URI (native) or data: URL (web) */
  uri: string;
  /** Optional raw base64 payload (no data: prefix) when requested */
  base64?: string;
  /** True when filters, rotation, and all markup have been burned directly into the pixels */
  burnedIn: boolean;
  /** True when rotation was baked into pixels even if CSS filters/annotations remain unburned */
  rotationBaked?: boolean;
};

export function pageHasVisualEdits(page: ScannedPage): boolean {
  return (
    page.filter !== 'original' ||
    Boolean(page.rotation && page.rotation % 360 !== 0) ||
    Boolean(page.annotations && page.annotations.length > 0)
  );
}

export function documentHasSensitiveMarkup(doc: ScannedDocument): boolean {
  return doc.pages.some((p) => hasSensitiveMarkup(p.annotations));
}

async function getImageDimensionsSafe(
  uri: string,
): Promise<{ width: number; height: number } | null> {
  if (typeof Image?.getSize !== 'function') return null;
  return new Promise((resolve) => {
    try {
      Image.getSize(
        uri,
        (width, height) =>
          resolve(width > 0 && height > 0 ? { width, height } : null),
        () => resolve(null),
      );
    } catch {
      resolve(null);
    }
  });
}

function drawSvgSignatureOnCanvas(
  ctx: CanvasRenderingContext2D,
  svgMarkup: string,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
): void {
  const vbMatch = svgMarkup.match(
    /viewBox\s*=\s*["']\s*([0-9.-]+)\s+([0-9.-]+)\s+([0-9.-]+)\s+([0-9.-]+)\s*["']/,
  );
  const vbX = vbMatch ? parseFloat(vbMatch[1]) || 0 : 0;
  const vbY = vbMatch ? parseFloat(vbMatch[2]) || 0 : 0;
  const vbW = Math.max(1, vbMatch ? parseFloat(vbMatch[3]) || 320 : 320);
  const vbH = Math.max(1, vbMatch ? parseFloat(vbMatch[4]) || 170 : 170);

  const scale = Math.min(boxW / vbW, boxH / vbH);
  const drawW = vbW * scale;
  const drawH = vbH * scale;
  const offsetX = boxX + (boxW - drawW) / 2;
  const offsetY = boxY + (boxH - drawH) / 2;

  const pathRegex = /<path\b([^>]*)\/?>/g;
  const cmdRegex = /([ML])\s*([0-9.-]+)[,\s]+([0-9.-]+)/g;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = pathRegex.exec(svgMarkup)) !== null) {
    const attrs = tagMatch[1];
    const dMatch = attrs.match(/\bd\s*=\s*["']([^"']+)["']/);
    if (!dMatch) continue;
    const strokeMatch = attrs.match(/\bstroke\s*=\s*["']([^"']+)["']/);
    const widthMatch = attrs.match(/\bstroke-width\s*=\s*["']([0-9.]+)["']/);

    ctx.strokeStyle = strokeMatch ? strokeMatch[1] : '#111827';
    ctx.lineWidth = Math.max(1.5, (widthMatch ? parseFloat(widthMatch[1]) || 3.2 : 3.2) * scale);
    ctx.beginPath();

    let hasMove = false;
    cmdRegex.lastIndex = 0;
    let cmdMatch: RegExpExecArray | null;
    while ((cmdMatch = cmdRegex.exec(dMatch[1])) !== null) {
      const op = cmdMatch[1];
      const sx = offsetX + (parseFloat(cmdMatch[2]) - vbX) * scale;
      const sy = offsetY + (parseFloat(cmdMatch[3]) - vbY) * scale;
      if (op === 'M' || !hasMove) {
        ctx.moveTo(sx, sy);
        hasMove = true;
      } else {
        ctx.lineTo(sx, sy);
      }
    }
    if (hasMove) ctx.stroke();
  }
  ctx.restore();
}

function sampleMedianBorderRgb(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  w: number,
  h: number,
): { r: number; g: number; b: number } {
  if (typeof ctx.getImageData !== 'function') {
    return { r: 248, g: 247, b: 244 };
  }
  const left = Math.max(0, Math.min(w - 1, Math.round(ax)));
  const top = Math.max(0, Math.min(h - 1, Math.round(ay)));
  const right = Math.max(left + 1, Math.min(w, Math.round(ax + aw)));
  const bottom = Math.max(top + 1, Math.min(h, Math.round(ay + ah)));
  const ring = Math.max(8, Math.min(16, Math.round(Math.min(w, h) * 0.012)));

  const x0 = Math.max(0, left - ring);
  const y0 = Math.max(0, top - ring);
  const x1 = Math.min(w, right + ring);
  const y1 = Math.min(h, bottom + ring);
  const sw = Math.max(1, x1 - x0);
  const sh = Math.max(1, y1 - y0);

  const data = ctx.getImageData(x0, y0, sw, sh).data;
  const rHist = new Int32Array(256);
  const gHist = new Int32Array(256);
  const bHist = new Int32Array(256);
  let count = 0;

  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      if (px >= left && px < right && py >= top && py < bottom) continue;
      const idx = ((py - y0) * sw + (px - x0)) * 4;
      rHist[data[idx]]++;
      gHist[data[idx + 1]]++;
      bHist[data[idx + 2]]++;
      count++;
    }
  }
  if (count === 0) return { r: 248, g: 247, b: 244 };

  const pickMedian = (hist: Int32Array) => {
    const half = count / 2;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= half) return i;
    }
    return 255;
  };
  return { r: pickMedian(rHist), g: pickMedian(gHist), b: pickMedian(bHist) };
}

function loadHtmlImage(uri: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = uri;
  });
}

async function drawAnnotationsOnCanvas(
  ctx: CanvasRenderingContext2D,
  annotations: PageAnnotation[] | undefined,
  w: number,
  h: number,
): Promise<void> {
  if (!annotations || annotations.length === 0) return;
  for (const ann of annotations) {
    const clampedX = Math.max(0, Math.min(1, ann.x));
    const clampedY = Math.max(0, Math.min(1, ann.y));
    const ax = clampedX * w;
    const ay = clampedY * h;
    const aw = Math.max(0, Math.min(1 - clampedX, ann.width)) * w;
    const ah = Math.max(0, Math.min(1 - clampedY, ann.height)) * h;

    if (ann.type === 'redact') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(ax, ay, aw, ah);
    } else if (ann.type === 'whiteout') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(ax, ay, aw, ah);
    } else if (ann.type === 'heal') {
      const { r, g, b } = sampleMedianBorderRgb(ctx, ax, ay, aw, ah, w, h);
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.55)`;
      ctx.fillRect(Math.max(0, ax - 2), Math.max(0, ay - 2), aw + 4, ah + 4);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(ax, ay, aw, ah);
    } else if (ann.type === 'highlight') {
      ctx.save();
      ctx.globalAlpha = ann.opacity ?? 1;
      ctx.fillStyle = 'rgba(250, 204, 21, 0.38)';
      ctx.fillRect(ax, ay, aw, ah);
      ctx.restore();
    } else if (ann.type === 'signature') {
      ctx.save();
      ctx.globalAlpha = ann.opacity ?? 1;
      drawSvgSignatureOnCanvas(ctx, ann.svgMarkup, ax, ay, aw, ah);
      ctx.restore();
    } else if (ann.type === 'stamp') {
      const stampImg = await loadHtmlImage(ann.imageUri);
      if (stampImg && stampImg.naturalWidth > 0 && stampImg.naturalHeight > 0) {
        const scale = Math.min(aw / stampImg.naturalWidth, ah / stampImg.naturalHeight);
        const drawW = stampImg.naturalWidth * scale;
        const drawH = stampImg.naturalHeight * scale;
        ctx.save();
        ctx.globalAlpha = ann.opacity ?? 1;
        ctx.drawImage(
          stampImg,
          ax + (aw - drawW) / 2,
          ay + (ah - drawH) / 2,
          drawW,
          drawH,
        );
        ctx.restore();
      }
    } else if (ann.type === 'path' && ann.points.length > 0) {
      ctx.save();
      ctx.globalAlpha = ann.opacity ?? 1;
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(2, ann.strokeWidth * Math.min(w, h));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (ann.points.length === 1) {
        const sx = Math.max(0, Math.min(1, ann.points[0][0])) * w;
        const sy = Math.max(0, Math.min(1, ann.points[0][1])) * h;
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 0.5, sy + 0.5);
      } else {
        ann.points.forEach(([px, py], idx) => {
          const sx = Math.max(0, Math.min(1, px)) * w;
          const sy = Math.max(0, Math.min(1, py)) * h;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
      }
      ctx.stroke();
      ctx.restore();
    } else if (ann.type === 'shape') {
      ctx.save();
      ctx.globalAlpha = ann.opacity ?? 1;
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(2, ann.strokeWidth * Math.min(w, h));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (ann.shape === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(ax + aw / 2, ay + ah / 2, aw / 2, ah / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ann.shape === 'line' || ann.shape === 'arrow') {
        const lineDir = getShapeLineRotation(ann);
        const startX = lineDir === 180 || lineDir === 270 ? ax + aw : ax;
        const startY = lineDir === 0 || lineDir === 270 ? ay + ah : ay;
        const endX = lineDir === 180 || lineDir === 270 ? ax : ax + aw;
        const endY = lineDir === 0 || lineDir === 270 ? ay : ay + ah;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        if (ann.shape === 'arrow') {
          const angle = Math.atan2(endY - startY, endX - startX);
          const head = Math.max(12, Math.min(aw, ah) * 0.22);
          ctx.moveTo(endX, endY);
          ctx.lineTo(endX - head * Math.cos(angle - 0.52), endY - head * Math.sin(angle - 0.52));
          ctx.moveTo(endX, endY);
          ctx.lineTo(endX - head * Math.cos(angle + 0.52), endY - head * Math.sin(angle + 0.52));
        }
        ctx.stroke();
      } else {
        ctx.strokeRect(ax, ay, aw, ah);
      }
      ctx.restore();
    } else if (ann.type === 'text') {
      ctx.save();
      ctx.globalAlpha = ann.opacity ?? 1;
      if (ann.bgColor) {
        ctx.fillStyle = ann.bgColor;
        ctx.fillRect(ax, ay, aw, ah);
      }
      ctx.fillStyle = ann.color;
      const fontSize = Math.max(12, Math.round(ah * 0.58));
      ctx.font = `700 ${fontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.text, ax + aw / 2, ay + ah / 2, aw * 0.92);
      ctx.restore();
    }
  }
}

async function renderWebPageDataUrl(
  page: ScannedPage,
  maxWidth: number | null,
  format: 'jpeg' | 'png',
  jpegQuality: number,
): Promise<RenderedPageOutput> {
  const hasEdits = pageHasVisualEdits(page);
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    if (hasSensitiveMarkup(page.annotations)) {
      throw new Error('Cannot safely export redacted page without canvas pixel burn-in.');
    }
    return { uri: page.uri, burnedIn: false };
  }

  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      try {
        const rot = ((page.rotation || 0) % 360 + 360) % 360;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          if (hasSensitiveMarkup(page.annotations)) {
            reject(new Error('Could not initialize canvas to burn redactions into pixels.'));
            return;
          }
          resolve({ uri: page.uri, burnedIn: false });
          return;
        }

        const canRotateOnCanvas =
          rot !== 0 && typeof ctx.translate === 'function' && typeof ctx.rotate === 'function';
        const sideways = canRotateOnCanvas && (rot === 90 || rot === 270);
        const rotNaturalW = sideways ? img.naturalHeight : img.naturalWidth;
        const rotNaturalH = sideways ? img.naturalWidth : img.naturalHeight;
        const scale = maxWidth !== null && rotNaturalW > maxWidth ? maxWidth / rotNaturalW : 1;
        const outW = Math.max(1, Math.round(rotNaturalW * scale));
        const outH = Math.max(1, Math.round(rotNaturalH * scale));

        canvas.width = outW;
        canvas.height = outH;

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, outW, outH);

        const cssFilter = getCssFilter(page.filter);
        const hasSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
        if (hasSave) ctx.save();
        if (cssFilter !== 'none' && 'filter' in ctx) {
          (ctx as CanvasRenderingContext2D & { filter?: string }).filter = cssFilter;
        }

        if (canRotateOnCanvas) {
          ctx.translate(outW / 2, outH / 2);
          ctx.rotate((rot * Math.PI) / 180);
          const drawW = sideways ? outH : outW;
          const drawH = sideways ? outW : outH;
          ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        } else {
          ctx.drawImage(img, 0, 0, outW, outH);
        }
        if (hasSave) ctx.restore();

        await drawAnnotationsOnCanvas(ctx, page.annotations, outW, outH);

        const mime = format === 'png' ? 'image/png' : 'image/jpeg';
        const dataUrl = format === 'png' ? canvas.toDataURL(mime) : canvas.toDataURL(mime, jpegQuality);
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : undefined;
        resolve({
          uri: dataUrl,
          base64,
          burnedIn: canRotateOnCanvas || hasEdits || Boolean(page.annotations?.length),
        });
      } catch (err) {
        if (hasSensitiveMarkup(page.annotations)) {
          reject(err instanceof Error ? err : new Error('Failed to burn markup into page image.'));
          return;
        }
        resolve({ uri: page.uri, burnedIn: false });
      }
    };
    img.onerror = () => {
      if (hasSensitiveMarkup(page.annotations)) {
        reject(new Error('Could not load page image to safely burn redactions.'));
        return;
      }
      resolve({ uri: page.uri, burnedIn: false });
    };
    img.src = page.uri;
  });
}

/**
 * Single authoritative page rasterizer for ALL export destinations (JPG, PNG, PDF, Word, Folder).
 * - Burns filters, rotation, redactions, whiteout, highlights, and signatures directly into pixels.
 * - Restricts zero-loss direct file copy strictly to genuinely unchanged High-quality pages.
 * - Blocks unsafe exports if sensitive redaction/whiteout markup cannot be burned into pixels.
 */
export async function renderPageForExport(
  page: ScannedPage,
  options: {
    format?: 'jpeg' | 'png';
    quality?: PdfQuality;
    maxWidthOverride?: number;
    includeBase64?: boolean;
  } = {},
): Promise<RenderedPageOutput> {
  const format = options.format ?? 'jpeg';
  const quality = options.quality ?? 'high';
  const preset = PDF_QUALITY_PRESETS[quality];
  const jpegQuality = quality === 'high' ? 0.96 : preset.jpegQuality;
  const targetMaxWidth =
    options.maxWidthOverride !== undefined
      ? options.maxWidthOverride
      : quality === 'high'
        ? null
        : preset.maxWidth;

  if (Platform.OS === 'web') {
    // Only return raw data URI without re-rendering if untouched AND High quality
    if (
      !pageHasVisualEdits(page) &&
      targetMaxWidth === null &&
      page.uri.startsWith(`data:image/${format === 'png' ? 'png' : 'jpeg'}`)
    ) {
      const b64 = page.uri.includes(',') ? page.uri.split(',')[1] : undefined;
      return { uri: page.uri, base64: b64, burnedIn: false };
    }
    return await renderWebPageDataUrl(page, targetMaxWidth, format, jpegQuality);
  }

  const hasEdits = pageHasVisualEdits(page);
  const hasSensitive = hasSensitiveMarkup(page.annotations);

  // Authoritative Android native pixel renderer (burns filters, rotation & ALL annotations)
  if (hasEdits) {
    const nativeUri = await renderEditedPageNative({
      uri: page.uri,
      rotation: page.rotation,
      filter: page.filter,
      annotations: page.annotations,
      maxWidth: targetMaxWidth ?? 0,
      format,
      jpegQuality,
    });
    if (nativeUri) {
      if (options.includeBase64) {
        const f = new File(nativeUri);
        const base64 = await f.base64();
        return { uri: nativeUri, base64, burnedIn: true };
      }
      return { uri: nativeUri, burnedIn: true };
    }

    // P0 SAFETY GATE: Never export unredacted pixels when sensitive markup is present!
    if (hasSensitive) {
      throw new Error(
        'Cannot export safely: redaction and whiteout must be burned into image pixels on this device.',
      );
    }
  }

  // Zero-loss fast path ONLY for genuinely unchanged High-quality pages
  if (!hasEdits && targetMaxWidth === null) {
    const isMatchingExt =
      format === 'png'
        ? /\.png(\?.*)?$/i.test(page.uri)
        : /\.(jpe?g)(\?.*)?$/i.test(page.uri);
    if (isMatchingExt) {
      try {
        const srcFile = new File(page.uri);
        if (srcFile.exists) {
          if (options.includeBase64) {
            const base64 = await srcFile.base64();
            return { uri: page.uri, base64, burnedIn: false };
          }
          return { uri: page.uri, burnedIn: false };
        }
      } catch {
        // Fall through to manipulator if direct read/copy is unavailable
      }
    }
  }

  // Fallback path (unchanged pages needing resize/format conversion, or non-sensitive edits when native plugin absent)
  const actions: ({ resize: { width: number } } | { rotate: number })[] = [];
  const rot = ((page.rotation || 0) % 360 + 360) % 360;
  const didRotate = rot !== 0;
  if (didRotate) {
    actions.push({ rotate: rot });
  }
  if (targetMaxWidth !== null) {
    const dims = await getImageDimensionsSafe(page.uri);
    const effectiveWidth = dims ? (rot === 90 || rot === 270 ? dims.height : dims.width) : null;
    if (effectiveWidth === null || effectiveWidth > targetMaxWidth) {
      actions.push({ resize: { width: targetMaxWidth } });
    }
  }

  const manipulated = await manipulateAsync(page.uri, actions, {
    compress: format === 'png' ? 1 : jpegQuality,
    format: format === 'png' ? SaveFormat.PNG : SaveFormat.JPEG,
    ...(options.includeBase64 ? { base64: true } : {}),
  });

  const hasRemainingVisualOverlays =
    page.filter !== 'original' || Boolean(page.annotations && page.annotations.length > 0);
  const burnedIn = didRotate && !hasRemainingVisualOverlays;
  const rotationBaked = didRotate;

  if (options.includeBase64 && !manipulated.base64) {
    const f = new File(manipulated.uri);
    const base64 = await f.base64();
    return { uri: manipulated.uri, base64, burnedIn, rotationBaked };
  }

  return {
    uri: manipulated.uri,
    base64: manipulated.base64,
    burnedIn,
    rotationBaked,
  };
}
