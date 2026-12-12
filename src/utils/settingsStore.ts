import type { AppSettings, ExportFormat, WatermarkPosition } from '../types';

const SETTINGS_KEY = 'yinji_watermark_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  activeWatermarkId: null,
  position: 'bottom-right',
  sizePercent: 24,
  opacityPercent: 95,
  exportFormat: 'png',
  preserveOppoMotion: true,
};

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, Math.round(val)));
}

function isValidPosition(val: unknown): val is WatermarkPosition {
  return val === 'center' || val === 'bottom-left' || val === 'bottom-right';
}

function isValidFormat(val: unknown): val is ExportFormat {
  return val === 'png' || val === 'jpg';
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      activeWatermarkId:
        typeof parsed.activeWatermarkId === 'string' && parsed.activeWatermarkId.length > 0
          ? parsed.activeWatermarkId
          : null,
      position: isValidPosition(parsed.position) ? parsed.position : DEFAULT_SETTINGS.position,
      sizePercent:
        typeof parsed.sizePercent === 'number'
          ? clamp(parsed.sizePercent, 8, 60)
          : DEFAULT_SETTINGS.sizePercent,
      opacityPercent:
        typeof parsed.opacityPercent === 'number'
          ? clamp(parsed.opacityPercent, 10, 100)
          : DEFAULT_SETTINGS.opacityPercent,
      preserveOppoMotion: parsed.preserveOppoMotion !== false,
      exportFormat: isValidFormat(parsed.exportFormat)
        ? parsed.exportFormat
        : DEFAULT_SETTINGS.exportFormat,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}
