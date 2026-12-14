import React, { useMemo, useState } from 'react';
import type { ExportResult } from '../types';
import {
  canPickPhotoFolder,
  getPhotoShareGroups,
  pickPhotoFolder,
  wasCancelled,
  writePhotosToFolder,
} from '../utils/albumSave';
import { downloadZip, triggerBlobDownload } from '../utils/exporter';

interface ExportDoneModalProps {
  result: ExportResult;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const ExportDoneModal: React.FC<ExportDoneModalProps> = ({ result, onClose, onToast }) => {
  const [busy, setBusy] = useState<'folder' | 'share' | 'zip' | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const [shareIndex, setShareIndex] = useState(0);
  const [message, setMessage] = useState('');
  const { files, motionPhotoCount } = result;
  const isBatch = files.length > 1;
  const showFolder = isBatch && canPickPhotoFolder();
  const shareGroups = useMemo(() => getPhotoShareGroups(files), [files]);
  const unshareableCount = files.length - shareGroups.reduce((total, group) => total + group.length, 0);
  const formatLabel = result.format === 'png' ? '无损 PNG' : '原画 JPG（98%）';

  const handleSaveFolder = async () => {
    setBusy('folder');
    setMessage('');
    let written = savedCount;
    let folder: FileSystemDirectoryHandle | undefined;
    try {
      // The picker must open directly from this click.
      folder = await pickPhotoFolder();
      await writePhotosToFolder(folder, files.slice(written), () => {
        setSavedCount(++written);
      });
      setMessage(`已写入全部 ${written} 张。可在相册或所选文件夹中查看。`);
    } catch (error) {
      if (folder || !wasCancelled(error)) {
        setMessage(written
          ? `已保存 ${written} 张，剩余 ${files.length - written} 张。可重选文件夹继续。`
          : '无法写入所选文件夹。请重新选择可写的照片文件夹，或使用系统分享、逐张下载。');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleShare = async () => {
    const index = shareIndex % shareGroups.length;
    setBusy('share');
    setMessage('');
    try {
      // Share requires a fresh click for each group.
      await navigator.share({ files: shareGroups[index] });
      setShareIndex(index + 1);
      setMessage('已交给系统分享，请在所选应用中确认保存结果。');
    } catch (error) {
      if (!wasCancelled(error)) {
        setMessage('系统分享失败。请改用照片文件夹或逐张下载。');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleZip = async () => {
    setBusy('zip');
    try {
      await downloadZip(files);
      onToast('已发起 ZIP 下载');
    } catch {
      setMessage('无法打包 ZIP。仍可保存照片文件或逐张下载。');
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = (file: File) => {
    triggerBlobDownload(file, file.name);
    onToast(`已发起下载 ${file.name}`);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="导出完成"
      onClick={(event) => {
        if (!busy && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="export-modal">
        <div className="modal-header">
          <h3 className="modal-title tabular">已合成 {files.length} 张照片</h3>
          <button type="button" className="modal-close" onClick={onClose} disabled={!!busy} aria-label="关闭弹窗">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M2 2l10 10M12 2L2 12" />
            </svg>
          </button>
        </div>

        <p className="modal-desc">
          已按原始像素尺寸合成。{motionPhotoCount > 0
            ? `${motionPhotoCount} 张保留为实况 JPG。${files.length > motionPhotoCount ? `普通照片为${formatLabel}。` : ''}`
            : `格式为${formatLabel}。`}
          {isBatch ? '请选择保存方式。' : '已发起图片下载。'}
        </p>

        <div className="modal-actions">
          {showFolder && (
            <>
              <button type="button" className="modal-btn-primary" disabled={!!busy || savedCount === files.length} onClick={handleSaveFolder}>
                {busy === 'folder' ? `正在保存 ${savedCount}/${files.length}`
                  : savedCount === files.length ? '已写入照片文件夹'
                  : savedCount > 0 ? '继续保存剩余照片' : '批量保存到照片文件夹'}
              </button>
              <p className="modal-hint">安卓可选手机存储里的 Pictures（图片）。实况 JPG 可选 DCIM/Camera。</p>
            </>
          )}

          {shareGroups.length > 0 && (
            <>
              <button
                type="button"
                className={isBatch && !showFolder ? 'modal-btn-primary' : 'modal-btn-secondary'}
                disabled={!!busy}
                onClick={handleShare}
              >
                {shareIndex === shareGroups.length ? '重新打开系统分享'
                  : shareGroups.length > 1 ? `系统分享（第 ${shareIndex + 1}/${shareGroups.length} 组）`
                  : '系统分享照片'}
              </button>
              <p className="modal-hint">
                在系统菜单中选择「保存图片」或相册（如有）。
                {motionPhotoCount > 0 && '若接收应用会转成静态图，请改用文件夹或下载原文件。'}
                {unshareableCount > 0 && `有 ${unshareableCount} 张不支持系统分享，可用文件夹或逐张下载。`}
              </p>
            </>
          )}

          {isBatch ? (
            <>
              <details className="modal-file-options">
                <summary>逐张下载原图</summary>
                <p className="modal-hint">若下载的照片未出现在相册，可在文件管理器全选图片，移动到手机存储的 Pictures 或 DCIM/Camera。</p>
                <ul>
                  {files.map((file) => (
                    <li key={file.name}>
                      <button type="button" disabled={!!busy} onClick={() => handleDownload(file)} aria-label={`下载 ${file.name}`}>
                        <span>{file.name}</span><span>下载</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
              <button type="button" className="modal-btn-secondary" disabled={!!busy} onClick={handleZip}>
                {busy === 'zip' ? '正在打包…' : '下载 ZIP 备份'}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="modal-btn-primary" disabled={!!busy} onClick={() => handleDownload(files[0])}>
                下载导出图片
              </button>
              {motionPhotoCount > 0 && <p className="modal-hint">若相册未显示实况，可用文件管理器把导出的 JPG 原样移到 DCIM/Camera。</p>}
            </>
          )}

          {message && <p className="modal-hint" role="status">{message}</p>}
        </div>
      </div>
    </div>
  );
};
