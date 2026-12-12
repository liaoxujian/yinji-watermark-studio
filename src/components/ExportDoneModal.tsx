import React from 'react';
import type { ExportResult } from '../types';
import { canShareFilesToAlbum, shareFilesToAlbum, triggerBlobDownload } from '../utils/exporter';

interface ExportDoneModalProps {
  result: ExportResult;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const ExportDoneModal: React.FC<ExportDoneModalProps> = ({
  result,
  onClose,
  onToast,
}) => {
  const showShare = result.motionPhotoCount === 0 && canShareFilesToAlbum(result.files);
  const formatLabel = result.format === 'png' ? '无损 PNG ' : '原画 JPG (98%) ';

  const handleDownloadAgain = () => {
    if (result.zipBlob && result.zipFilename) {
      triggerBlobDownload(result.zipBlob, result.zipFilename);
      onToast(`已重新下载 ${result.zipFilename}`);
    } else if (result.singleBlob && result.singleFilename) {
      triggerBlobDownload(result.singleBlob, result.singleFilename);
      onToast(`已重新下载 ${result.singleFilename}`);
    }
  };

  // Must invoke navigator.share synchronously within tap handler!
  const handleShareToAlbum = () => {
    shareFilesToAlbum(result.files).catch((err) => {
      if (err && err.name === 'AbortError') return;
      onToast('系统分享未完成，可使用上方按钮下载文件');
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="导出完成"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="export-modal">
        <div className="modal-header">
          <h3 className="modal-title tabular">已合成全部 {result.count} 张原图</h3>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="关闭弹窗"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M2 2l10 10M12 2L2 12" />
            </svg>
          </button>
        </div>

        <p className="modal-desc">
          {result.motionPhotoCount > 0
            ? `已导出 ${result.motionPhotoCount} 张实况 JPG。${result.count > result.motionPhotoCount ? `其余照片为${formatLabel.trim()}。` : ''}如相册未显示实况，请先解压（如有 ZIP），再用文件管理器把 JPG 原样移到 DCIM/Camera。`
            : `已按原始像素尺寸完成${formatLabel}合成。若浏览器未自动下载，可点击下方按钮。`}
        </p>

        <div className="modal-actions">
          <button type="button" className="modal-btn-primary" onClick={handleDownloadAgain}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>{result.zipBlob ? '下载 ZIP 压缩包' : '下载导出图片'}</span>
          </button>

          {showShare && (
            <button type="button" className="modal-btn-secondary" onClick={handleShareToAlbum}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="M12 8v8M8 12l4-4 4 4" />
              </svg>
              <span>直接保存到手机相册</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
