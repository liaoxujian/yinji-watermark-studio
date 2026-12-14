import { rebuildOppoMotionPhoto } from './oppoMotionPhoto';
import type {
  AppSettings,
  ExportProgress,
  ExportResult,
  PhotoItem,
  StoredWatermark,
} from '../types';
import { loadImageFromBlob, renderWatermarkedCanvas } from './renderer';

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function buildZipTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export async function downloadZip(files: File[]): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const file of files) zip.file(file.name, file);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  triggerBlobDownload(blob, `印记水印_${buildZipTimestamp()}.zip`);
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('导出画布生成图片失败'));
      },
      mime,
      quality
    );
  });
}

function deduplicateFilename(rawName: string, ext: string, used: Set<string>): string {
  const base = rawName.replace(/\.[^.]+$/, '').replace(/[\\/<>:"|?*]/g, '_').trim() || 'photo';
  let candidate = `${base}_印记.${ext}`;
  let idx = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base}_印记_${idx}.${ext}`;
    idx++;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Serial anti-OOM batch exporter:
 * Processes one full-resolution Canvas at a time and zeroes canvas dimensions immediately after toBlob().
 */
export async function exportAllPhotos(
  photos: PhotoItem[],
  watermark: StoredWatermark | null,
  settings: AppSettings,
  onProgress: (p: ExportProgress) => void
): Promise<ExportResult> {
  if (photos.length === 0) {
    throw new Error('请先导入照片');
  }

  const unsupported = photos.find((photo) => photo.motionPhoto === 'unsupported');
  if (settings.preserveOppoMotion && unsupported) {
    throw new Error('有实况照片暂不兼容，请移除后重试或关闭保留实况');
  }

  let motionPhotoCount = 0;
  const isJpg = settings.exportFormat === 'jpg';

  let preloadedPngWatermark: HTMLImageElement | undefined;
  if (watermark && watermark.mimeType === 'image/png') {
    preloadedPngWatermark = await loadImageFromBlob(watermark.blob);
  }

  const usedNames = new Set<string>();
  const exportedFiles: File[] = [];

  for (let i = 0; i < photos.length; i++) {
    onProgress({ current: i + 1, total: photos.length });
    // Yield a frame so mobile UI renders live progress (`处理中 3/7...`) smoothly
    await new Promise((r) => setTimeout(r, 16));

    const item = photos[i];
    const motion = settings.preserveOppoMotion && item.motionPhoto !== 'unsupported' ? item.motionPhoto : null;
    const asJpeg = isJpg || Boolean(motion);
    const mime = asJpeg ? 'image/jpeg' : 'image/png';
    const photoImg = await loadImageFromBlob(item.file);
    const canvas = document.createElement('canvas');

    try {
      await renderWatermarkedCanvas(photoImg, watermark, settings, canvas, {
        targetWidth: photoImg.naturalWidth,
        targetHeight: photoImg.naturalHeight,
        fillOpaqueBackground: asJpeg,
        preloadedPngWatermark,
      });

      const cover = await canvasToBlob(canvas, mime, asJpeg ? 0.98 : undefined);
      const outBlob = motion ? await rebuildOppoMotionPhoto(cover, item.file, motion) : cover;
      if (motion) motionPhotoCount++;
      const outName = deduplicateFilename(item.name, asJpeg ? 'jpg' : 'png', usedNames);
      exportedFiles.push(new File([outBlob], outName, { type: mime }));
    } finally {
      // Immediately release backing store memory to prevent mobile Safari/Chrome OOM
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  if (exportedFiles.length === 1) {
    const singleFile = exportedFiles[0];
    triggerBlobDownload(singleFile, singleFile.name);
  }

  return {
    files: exportedFiles,
    format: settings.exportFormat,
    motionPhotoCount,
  };
}
