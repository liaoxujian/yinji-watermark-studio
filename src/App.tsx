import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  ExportFormat,
  ExportProgress,
  ExportResult,
  PhotoItem,
  WatermarkPosition,
  WatermarkView,
} from './types';
import { loadSettings, saveSettings } from './utils/settingsStore';
import { deleteWatermark, listWatermarks, saveWatermarkFile } from './utils/watermarkDb';
import { detectOppoMotionPhoto } from './utils/oppoMotionPhoto';
import { loadImageFromBlob } from './utils/renderer';
import { exportAllPhotos } from './utils/exporter';
import { PreviewCard } from './components/PreviewCard';
import { ControlCard } from './components/ControlCard';
import { BottomBar } from './components/BottomBar';
import { ExportDoneModal } from './components/ExportDoneModal';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [watermarks, setWatermarks] = useState<WatermarkView[]>([]);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [activePhotoIdx, setActivePhotoIdx] = useState<number>(0);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const watermarkInputRef = useRef<HTMLInputElement | null>(null);
  const photosRef = useRef<PhotoItem[]>([]);
  const watermarksRef = useRef<WatermarkView[]>([]);

  photosRef.current = photos;
  watermarksRef.current = watermarks;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  // Helper to update settings and synchronously persist all 5 parameters
  const updateSettings = useCallback((updater: (prev: AppSettings) => AppSettings) => {
    setSettings((prev) => {
      const next = updater(prev);
      saveSettings(next);
      return next;
    });
  }, []);

  // Load persisted user watermarks from IndexedDB on startup (zero presets!)
  useEffect(() => {
    let alive = true;
    listWatermarks()
      .then((stored) => {
        if (!alive) return;
        const views: WatermarkView[] = stored.map((item) => ({
          ...item,
          previewUrl: URL.createObjectURL(item.blob),
        }));
        setWatermarks(views);

        // Reconcile activeWatermarkId safely without overwriting user preference when valid
        setSettings((prev) => {
          const exists = views.some((w) => w.id === prev.activeWatermarkId);
          const nextId = exists ? prev.activeWatermarkId : views[0]?.id ?? null;
          if (nextId !== prev.activeWatermarkId) {
            const next = { ...prev, activeWatermarkId: nextId };
            saveSettings(next);
            return next;
          }
          return prev;
        });
      })
      .catch(() => {
        showToast('读取本地水印库失败');
      });

    return () => {
      alive = false;
      watermarksRef.current.forEach((w) => URL.revokeObjectURL(w.previewUrl));
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, [showToast]);

  const handleImportPhotos = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const total = fileList.length;
    const files = Array.from(fileList).filter((f) =>
      f.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|bmp)$/i.test(f.name)
    );
    if (files.length === 0) {
      showToast('请选择图片文件（JPG / PNG / WebP）');
      return;
    }

    const decoded: PhotoItem[] = [];
    for (const file of files) {
      try {
        const img = await loadImageFromBlob(file);
        decoded.push({
          id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          file,
          motionPhoto: await detectOppoMotionPhoto(file),
          name: file.name,
          previewUrl: URL.createObjectURL(file),
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
        });
      } catch {
        // Summarize skipped photos after the whole batch has finished.
      }
    }

    if (decoded.length > 0) {
      const hadPhotos = photosRef.current.length > 0;
      setPhotos((prev) => [...prev, ...decoded]);
      if (!hadPhotos) setActivePhotoIdx(0);
    }
    const skipped = total - decoded.length;
    showToast(skipped
      ? `已导入 ${decoded.length} 张，跳过 ${skipped} 张（格式不支持或文件损坏）`
      : `已导入 ${decoded.length} 张照片`);
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      if (idx === -1) return prev;
      URL.revokeObjectURL(prev[idx].previewUrl);
      const next = prev.filter((p) => p.id !== id);
      setActivePhotoIdx((cur) => {
        if (next.length === 0) return 0;
        if (cur >= next.length) return next.length - 1;
        if (idx < cur) return cur - 1;
        return cur;
      });
      return next;
    });
  };

  const handleClearPhotos = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setPhotos([]);
    setActivePhotoIdx(0);
    // CRITICAL RULE: NEVER reset any of the 5 remembered settings!
    showToast('已清空照片，水印与参数已自动保留');
  };

  const handleImportWatermarks = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const added: WatermarkView[] = [];

    for (const f of files) {
      try {
        const saved = await saveWatermarkFile(f);
        added.push({
          ...saved,
          previewUrl: URL.createObjectURL(saved.blob),
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : '水印导入失败');
      }
    }

    if (added.length > 0) {
      setWatermarks((prev) => [...prev, ...added]);
      const lastAdded = added[added.length - 1];
      updateSettings((prev) => ({ ...prev, activeWatermarkId: lastAdded.id }));
      showToast(added.length === files.length
        ? `已保存水印「${lastAdded.name}」`
        : `已保存 ${added.length} 个水印，跳过 ${files.length - added.length} 个无效文件`);
    }
  };

  const handleDeleteWatermark = async (id: string) => {
    try {
      await deleteWatermark(id);
      const target = watermarksRef.current.find((w) => w.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);

      const remaining = watermarksRef.current.filter((w) => w.id !== id);
      setWatermarks(remaining);

      if (settings.activeWatermarkId === id) {
        updateSettings((prev) => ({
          ...prev,
          activeWatermarkId: remaining[0]?.id ?? null,
        }));
      }
      showToast('已删除该水印');
    } catch {
      showToast('删除水印失败');
    }
  };

  const activeWatermark = watermarks.find((w) => w.id === settings.activeWatermarkId) || null;

  const motionPhotoCount = photos.filter((photo) => photo.motionPhoto && photo.motionPhoto !== 'unsupported').length;
  const unsupportedMotionCount = photos.filter((photo) => photo.motionPhoto === 'unsupported').length;

  const handleExport = async () => {
    if (photos.length === 0) {
      showToast('请先批量导图');
      return;
    }
    if (!activeWatermark) {
      showToast('请先导入并选择一个 PNG / SVG 水印');
      return;
    }

    try {
      setToast(null);
      setExportProgress({ current: 1, total: photos.length });
      const res = await exportAllPhotos(photos, activeWatermark, settings, setExportProgress);
      setExportResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出失败，请重试');
    } finally {
      setExportProgress(null);
    }
  };

  return (
    <div className="studio-shell">
      <div className="studio-content">
        {/* Top Bar */}
        <header className="studio-header">
          <div className="brand-wrap">
            <h1 className="brand-title">印记 · 水印工坊</h1>
            <div className="brand-subtitle">BATCH WATERMARK STUDIO</div>
          </div>
          <button
            type="button"
            className="import-pill-btn"
            onClick={() => photoInputRef.current?.click()}
          >
            + 批量导图
          </button>
        </header>

        {/* Upper Preview Card */}
        <PreviewCard
          photos={photos}
          activeIndex={activePhotoIdx}
          watermark={activeWatermark}
          settings={settings}
          onSelectPhoto={setActivePhotoIdx}
          onRemovePhoto={handleRemovePhoto}
          onClearPhotos={handleClearPhotos}
          onTriggerImportPhotos={() => photoInputRef.current?.click()}
          onDropPhotos={(files) => {
            void handleImportPhotos(files);
          }}
        />

        {(motionPhotoCount > 0 || unsupportedMotionCount > 0) && (
          <section className="studio-card motion-export">
            <label>
              <input
                type="checkbox"
                checked={settings.preserveOppoMotion}
                disabled={exportProgress !== null}
                onChange={(event) => {
                  const preserveOppoMotion = event.currentTarget.checked;
                  updateSettings((prev) => ({ ...prev, preserveOppoMotion }));
                }}
              />
              保留 OPPO 实况（仅封面加水印）
            </label>
            <p>
              {settings.preserveOppoMotion
                ? `${motionPhotoCount} 张实况将导出为动态 JPG，原视频和声音不变。封面原尺寸重新编码，不保留 HDR 和原始拍摄信息。普通照片按底部所选格式导出。`
                : '本批次只导出带水印的静态图片。'}
            </p>
            {settings.preserveOppoMotion && unsupportedMotionCount > 0 && (
              <p>有 {unsupportedMotionCount} 张实况格式暂不支持。请先移除这些照片，或关闭保留实况后统一导出静态图。</p>
            )}
          </section>
        )}

        {/* Lower Control Card */}
        <ControlCard
          watermarks={watermarks}
          settings={settings}
          onTriggerImportWatermark={() => watermarkInputRef.current?.click()}
          onSelectWatermark={(id) =>
            updateSettings((prev) => ({ ...prev, activeWatermarkId: id }))
          }
          onDeleteWatermark={(id) => {
            void handleDeleteWatermark(id);
          }}
          onChangePosition={(pos: WatermarkPosition) =>
            updateSettings((prev) => ({ ...prev, position: pos }))
          }
          onChangeSize={(sizePercent: number) =>
            updateSettings((prev) => ({ ...prev, sizePercent }))
          }
          onChangeOpacity={(opacityPercent: number) =>
            updateSettings((prev) => ({ ...prev, opacityPercent }))
          }
        />
      </div>

      {/* Fixed Bottom Action Bar */}
      <BottomBar
        format={settings.exportFormat}
        photoCount={photos.length}
        hasWatermark={Boolean(activeWatermark)}
        progress={exportProgress}
        onChangeFormat={(exportFormat: ExportFormat) =>
          updateSettings((prev) => ({ ...prev, exportFormat }))
        }
        onExport={() => {
          void handleExport();
        }}
      />

      {/* Hidden File Inputs */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleImportPhotos(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={watermarkInputRef}
        type="file"
        accept=".png,.svg,image/png,image/svg+xml"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleImportWatermarks(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Export Complete Modal */}
      {exportResult && (
        <ExportDoneModal
          result={exportResult}
          onClose={() => setExportResult(null)}
          onToast={showToast}
        />
      )}

      {/* Lightweight Toast */}
      {toast && (
        <div className="studio-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
};
