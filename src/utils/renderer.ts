import type { StoredWatermark, WatermarkPosition, AppSettings } from '../types';

export interface WatermarkRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Parses intrinsic dimensions from an SVG string.
 * Prioritizes viewBox so SVGs lacking explicit width/height attributes keep accurate aspect ratio.
 */
export function parseSvgDimensions(svgText: string): { width: number; height: number } {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    const svg = doc.querySelector('svg');
    if (!svg) return { width: 400, height: 400 };

    const vb = svg.getAttribute('viewBox');
    if (vb) {
      const parts = vb
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
        return { width: parts[2], height: parts[3] };
      }
    }

    const rawW = parseFloat(svg.getAttribute('width') || '');
    const rawH = parseFloat(svg.getAttribute('height') || '');
    if (rawW > 0 && rawH > 0 && Number.isFinite(rawW) && Number.isFinite(rawH)) {
      return { width: rawW, height: rawH };
    }
  } catch {
    // Fallback below
  }
  return { width: 400, height: 400 };
}

/**
 * Computes unified short-edge-proportional watermark rect.
 * Margin is fixed at 4.5% of min(imgW, imgH) so landscape & portrait photos feel balanced.
 */
export function computeWatermarkRect(
  imgW: number,
  imgH: number,
  wmW: number,
  wmH: number,
  sizePercent: number,
  position: WatermarkPosition
): WatermarkRect {
  const shortSide = Math.min(imgW, imgH);
  const aspect = wmW > 0 && wmH > 0 ? wmW / wmH : 1;
  const margin = Math.round(shortSide * 0.045);
  const requested = Math.max(1, Math.round(shortSide * (sizePercent / 100)));
  // Keep even narrow vertical marks entirely inside the photo.
  const maxHeight = Math.max(1, imgH - margin * 2);
  const height = Math.max(1, Math.min(maxHeight, Math.round(requested / aspect)));
  const width = Math.max(1, Math.min(requested, Math.round(maxHeight * aspect)));

  if (position === 'center') {
    return {
      x: Math.round((imgW - width) / 2),
      y: Math.round((imgH - height) / 2),
      width,
      height,
    };
  }
  if (position === 'bottom-left') {
    return {
      x: margin,
      y: Math.max(0, imgH - height - margin),
      width,
      height,
    };
  }
  return {
    x: Math.max(0, imgW - width - margin),
    y: Math.max(0, imgH - height - margin),
    width,
    height,
  };
}

export function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片解码失败'));
    };
    img.src = url;
  });
}

/**
 * Rasterizes an SVG cleanly at the exact target pixel resolution so edges remain razor-sharp
 * even on 50MP original photos when exported.
 */
export async function rasterizeSvgAtSize(
  svgText: string,
  targetW: number,
  targetH: number
): Promise<HTMLImageElement> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) {
    return loadImageFromBlob(new Blob([svgText], { type: 'image/svg+xml' }));
  }

  if (!svg.getAttribute('xmlns')) {
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  if (!svg.getAttribute('viewBox')) {
    const { width, height } = parseSvgDimensions(svgText);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }
  const safeW = Math.max(1, Math.round(targetW));
  const safeH = Math.max(1, Math.round(targetH));
  svg.setAttribute('width', String(safeW));
  svg.setAttribute('height', String(safeH));

  const serialized = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  return loadImageFromBlob(blob);
}

/**
 * Shared Canvas rendering pipeline for BOTH live preview and full-resolution offscreen export.
 */
export async function renderWatermarkedCanvas(
  photoImg: HTMLImageElement,
  watermark: StoredWatermark | null,
  settings: AppSettings,
  canvas: HTMLCanvasElement,
  options?: {
    targetWidth?: number;
    targetHeight?: number;
    fillOpaqueBackground?: boolean;
    preloadedPngWatermark?: HTMLImageElement;
  }
): Promise<void> {
  const outW = options?.targetWidth ?? photoImg.naturalWidth;
  const outH = options?.targetHeight ?? photoImg.naturalHeight;

  canvas.width = outW;
  canvas.height = outH;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器 Canvas 上下文不可用');

  ctx.clearRect(0, 0, outW, outH);
  if (options?.fillOpaqueBackground) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photoImg, 0, 0, outW, outH);

  if (!watermark) return;

  const rect = computeWatermarkRect(
    outW,
    outH,
    watermark.naturalWidth,
    watermark.naturalHeight,
    settings.sizePercent,
    settings.position
  );

  let wmImg: HTMLImageElement;
  if (watermark.mimeType === 'image/svg+xml' && watermark.svgText) {
    wmImg = await rasterizeSvgAtSize(watermark.svgText, rect.width, rect.height);
  } else if (options?.preloadedPngWatermark) {
    wmImg = options.preloadedPngWatermark;
  } else {
    wmImg = await loadImageFromBlob(watermark.blob);
  }

  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0.05, settings.opacityPercent / 100));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(wmImg, rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}
