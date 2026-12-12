import React, { useEffect, useRef, useState } from 'react';
import type { AppSettings, PhotoItem, StoredWatermark } from '../types';
import { loadImageFromBlob, renderWatermarkedCanvas } from '../utils/renderer';

interface PreviewCardProps {
  photos: PhotoItem[];
  activeIndex: number;
  watermark: StoredWatermark | null;
  settings: AppSettings;
  onSelectPhoto: (idx: number) => void;
  onRemovePhoto: (id: string) => void;
  onClearPhotos: () => void;
  onTriggerImportPhotos: () => void;
  onDropPhotos: (files: FileList) => void;
}

export const PreviewCard: React.FC<PreviewCardProps> = ({
  photos,
  activeIndex,
  watermark,
  settings,
  onSelectPhoto,
  onRemovePhoto,
  onClearPhotos,
  onTriggerImportPhotos,
  onDropPhotos,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const activePhoto = photos[activeIndex] || null;

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas || !activePhoto) return;

    (async () => {
      try {
        const img = await loadImageFromBlob(activePhoto.file);
        if (cancelled) return;

        // Render preview proportionally scaled for crisp HiDPI screen display (export still uses exact naturalWidth × naturalHeight!)
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const maxDisplayW = 410;
        const maxDisplayH = 310;
        const scale = Math.min(maxDisplayW / img.naturalWidth, maxDisplayH / img.naturalHeight, 1);
        const targetW = Math.max(1, Math.round(img.naturalWidth * scale * dpr));
        const targetH = Math.max(1, Math.round(img.naturalHeight * scale * dpr));

        const frame = document.createElement('canvas');
        await renderWatermarkedCanvas(img, watermark, settings, frame, {
          targetWidth: targetW,
          targetHeight: targetH,
          fillOpaqueBackground: settings.exportFormat === 'jpg',
        });
        // An older SVG may finish decoding after the user changes photo or slider.
        if (cancelled) return;
        canvas.width = targetW;
        canvas.height = targetH;
        canvas.getContext('2d')?.drawImage(frame, 0, 0);
      } catch {
        if (!cancelled) canvas.width = 0;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activePhoto, watermark, settings]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = () => setDragging(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropPhotos(e.dataTransfer.files);
    }
  };

  return (
    <section className="studio-card" aria-label="照片实时预览区">
      <div
        className={`preview-stage ${dragging ? 'is-dragging' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {activePhoto ? (
          <canvas
            ref={canvasRef}
            className="preview-canvas"
            aria-label={`当前预览：${activePhoto.name}`}
          />
        ) : (
          <button
            type="button"
            className="empty-stage-btn"
            onClick={onTriggerImportPhotos}
          >
            <span className="empty-stage-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="M21 15l-5-5L5 21" />
              </svg>
            </span>
            <span className="empty-stage-title">点击或拖拽导入批量照片</span>
            <span className="empty-stage-hint">纯本地内存处理 · 不上传服务器 · 原尺寸导出 · PNG 无损</span>
          </button>
        )}
      </div>

      {photos.length > 0 && (
        <div className="thumb-bar">
          <div className="thumb-scroll" role="listbox" aria-label="已导入照片列表">
            {photos.map((p, idx) => {
              const isActive = idx === activeIndex;
              return (
                <div
                  key={p.id}
                  className={`thumb-item ${isActive ? 'active' : ''}`}
                >
                  <button
                    type="button"
                    className="thumb-select-btn"
                    onClick={() => onSelectPhoto(idx)}
                    aria-label={`预览第 ${idx + 1} 张照片：${p.name}`}
                    aria-selected={isActive}
                  >
                    <img src={p.previewUrl} alt={p.name} />
                  </button>
                  {isActive && (
                    <span className="thumb-badge tabular">
                      {idx + 1}/{photos.length}
                    </span>
                  )}
                  <button
                    type="button"
                    className="thumb-remove-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemovePhoto(p.id);
                    }}
                    aria-label={`移除照片 ${p.name}`}
                    title="移除此照片"
                  >
                    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M2 2l8 8M10 2L2 10" />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="clear-photos-btn"
            onClick={onClearPhotos}
            title="清空当前批次照片（保留所有水印参数设置）"
          >
            清空照片
          </button>
        </div>
      )}
    </section>
  );
};
