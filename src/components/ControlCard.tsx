import React from 'react';
import type { AppSettings, WatermarkPosition, WatermarkView } from '../types';

interface ControlCardProps {
  watermarks: WatermarkView[];
  settings: AppSettings;
  onTriggerImportWatermark: () => void;
  onSelectWatermark: (id: string) => void;
  onDeleteWatermark: (id: string) => void;
  onChangePosition: (pos: WatermarkPosition) => void;
  onChangeSize: (val: number) => void;
  onChangeOpacity: (val: number) => void;
}

const POSITIONS: { id: WatermarkPosition; label: string }[] = [
  { id: 'center', label: '居中' },
  { id: 'bottom-left', label: '左下角' },
  { id: 'bottom-right', label: '右下角' },
];

export const ControlCard: React.FC<ControlCardProps> = ({
  watermarks,
  settings,
  onTriggerImportWatermark,
  onSelectWatermark,
  onDeleteWatermark,
  onChangePosition,
  onChangeSize,
  onChangeOpacity,
}) => {
  const sizeRatio = ((settings.sizePercent - 8) / (60 - 8)) * 100;
  const opacityRatio = ((settings.opacityPercent - 10) / (100 - 10)) * 100;

  return (
    <section className="studio-card control-card" aria-label="水印与参数控制">
      {/* 1. Custom Watermark Library (Strictly Zero Presets) */}
      <div>
        <div className="ctrl-head">
          <h2 className="ctrl-title">自定义水印</h2>
          <span className="vermilion-dot" aria-hidden="true" />
        </div>

        <div className="wm-strip">
          <button
            type="button"
            className="wm-upload-card"
            onClick={onTriggerImportWatermark}
            aria-label="导入 PNG 或 SVG 水印"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
            <span>导入 PNG / SVG</span>
          </button>

          {watermarks.map((wm) => {
            const isActive = settings.activeWatermarkId === wm.id;
            return (
              <div
                key={wm.id}
                className={`wm-item-card ${isActive ? 'active' : ''}`}
              >
                <button
                  type="button"
                  className="wm-select-btn"
                  onClick={() => onSelectWatermark(wm.id)}
                  aria-pressed={isActive}
                >
                  <div className="wm-thumb-box">
                    <img src={wm.previewUrl} alt={wm.name} />
                  </div>
                  <span className="wm-name">{wm.name}</span>
                </button>
                <button
                  type="button"
                  className="wm-delete-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteWatermark(wm.id);
                  }}
                  aria-label={`删除水印 ${wm.name}`}
                  title="删除水印"
                >
                  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <path d="M2 2l8 8M10 2L2 10" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Watermark Position (Auto-Remembered) */}
      <div>
        <div className="ctrl-head">
          <h2 className="ctrl-title">水印位置</h2>
          <span className="memory-pill">自动记忆</span>
        </div>

        <div className="pos-grid" role="radiogroup" aria-label="选择水印位置">
          {POSITIONS.map((pos) => {
            const isActive = settings.position === pos.id;
            return (
              <button
                key={pos.id}
                type="button"
                role="radio"
                aria-checked={isActive}
                className={`pos-btn ${isActive ? 'active' : ''}`}
                onClick={() => onChangePosition(pos.id)}
              >
                <span>{pos.label}</span>
                {isActive && pos.id === 'bottom-left' && (
                  <svg className="pos-corner-icon left" width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M11 3L3 11M9 11H3V5" />
                  </svg>
                )}
                {isActive && pos.id === 'bottom-right' && (
                  <svg className="pos-corner-icon right" width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 3l8 8M11 5v6H5" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Size & Opacity Sliders */}
      <div className="sliders-stack">
        <div className="slider-row">
          <label htmlFor="size-slider" className="slider-label">
            大小
          </label>
          <span className="slider-value tabular">{settings.sizePercent}%</span>
          <input
            id="size-slider"
            type="range"
            min={8}
            max={60}
            step={1}
            value={settings.sizePercent}
            onChange={(e) => onChangeSize(Number(e.target.value))}
            className="studio-range"
            style={{
              background: `linear-gradient(to right, #1B3B32 0%, #1B3B32 ${sizeRatio}%, #EAE4D8 ${sizeRatio}%, #EAE4D8 100%)`,
            }}
          />
        </div>

        <div className="slider-row">
          <label htmlFor="opacity-slider" className="slider-label">
            透明度
          </label>
          <span className="slider-value tabular">{settings.opacityPercent}%</span>
          <input
            id="opacity-slider"
            type="range"
            min={10}
            max={100}
            step={1}
            value={settings.opacityPercent}
            onChange={(e) => onChangeOpacity(Number(e.target.value))}
            className="studio-range"
            style={{
              background: `linear-gradient(to right, #1B3B32 0%, #1B3B32 ${opacityRatio}%, #EAE4D8 ${opacityRatio}%, #EAE4D8 100%)`,
            }}
          />
        </div>
      </div>
    </section>
  );
};
