import type { OppoMotionPhoto } from './utils/oppoMotionPhoto';

export type WatermarkPosition = 'center' | 'bottom-left' | 'bottom-right';
export type ExportFormat = 'png' | 'jpg';

export interface StoredWatermark {
  id: string;
  name: string;
  mimeType: 'image/png' | 'image/svg+xml';
  blob: Blob;
  svgText?: string;
  naturalWidth: number;
  naturalHeight: number;
  createdAt: number;
}

export interface WatermarkView extends StoredWatermark {
  previewUrl: string;
}

export interface PhotoItem {
  id: string;
  file: File;
  motionPhoto: OppoMotionPhoto | 'unsupported' | null;
  name: string;
  previewUrl: string;
  naturalWidth: number;
  naturalHeight: number;
}

export interface AppSettings {
  activeWatermarkId: string | null;
  position: WatermarkPosition;
  sizePercent: number;
  opacityPercent: number;
  preserveOppoMotion: boolean;
  exportFormat: ExportFormat;
}

export interface ExportProgress {
  current: number;
  total: number;
}

export interface ExportResult {
  files: File[];
  zipBlob?: Blob;
  zipFilename?: string;
  singleBlob?: Blob;
  singleFilename?: string;
  format: ExportFormat;
  count: number;
  motionPhotoCount: number;
}
