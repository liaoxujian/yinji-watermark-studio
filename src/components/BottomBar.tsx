import React from 'react';
import type { ExportFormat, ExportProgress } from '../types';

interface BottomBarProps {
  format: ExportFormat;
  photoCount: number;
  hasWatermark: boolean;
  progress: ExportProgress | null;
  onChangeFormat: (fmt: ExportFormat) => void;
  onExport: () => void;
}

export const BottomBar: React.FC<BottomBarProps> = ({
  format,
  photoCount,
  hasWatermark,
  progress,
  onChangeFormat,
  onExport,
}) => {
  const isBusy = progress !== null;
  const canExport = photoCount > 0 && hasWatermark && !isBusy;

  const buttonText = isBusy
    ? `处理中 ${progress.current}/${progress.total}...`
    : photoCount === 1
    ? '导出全部 1 张'
    : `导出全部 ${photoCount} 张`;

  return (
    <footer className="bottom-bar" aria-label="格式切换与批量导出栏">
      <div className="format-segment" role="radiogroup" aria-label="选择导出格式">
        <button
          type="button"
          role="radio"
          aria-checked={format === 'png'}
          className={`format-btn ${format === 'png' ? 'active' : ''}`}
          onClick={() => onChangeFormat('png')}
        >
          无损 PNG
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={format === 'jpg'}
          className={`format-btn ${format === 'jpg' ? 'active' : ''}`}
          onClick={() => onChangeFormat('jpg')}
        >
          原画 JPG
        </button>
      </div>

      <button
        type="button"
        className="export-btn tabular"
        disabled={!canExport}
        onClick={onExport}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          <polyline points="15 3 21 3 21 9" />
          <line x1="10" y1="14" x2="21" y2="3" />
        </svg>
        <span>{buttonText}</span>
      </button>
    </footer>
  );
};
