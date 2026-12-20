import React, { useRef, useState } from 'react';
import {
  Layers,
  ScanSearch,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Type,
  Square,
  Upload,
  Scissors,
  Crosshair,
  Shield,
} from 'lucide-react';
import type { CanvasProject, DetectedObject, Rect } from '../../shared/types';

interface LeftSidebarProps {
  project: CanvasProject;
  selectedLayerId: string | null;
  busy: boolean;
  onSelectLayer: (id: string) => void;
  onToggleVisibility: (id: string, visible: boolean) => void;
  onToggleLock: (id: string, locked: boolean) => void;
  onReorderLayer: (id: string, direction: 'up' | 'down') => void;
  onDuplicateLayer: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onAddText: () => void;
  onAddShape: () => void;
  onUploadImage: (file: File) => void;
  onDetectObjects: () => void;
  onHoverObject: (id: string | null) => void;
  onExtractObject: (obj: DetectedObject) => void;
  onLockObject: (obj: DetectedObject) => void;
  onSelectObjectAsRoi: (bbox: Rect) => void;
  onToggleLockZone: (id: string) => void;
  onRemoveLockZone: (id: string) => void;
  onStartDrawLock: () => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  project,
  selectedLayerId,
  busy,
  onSelectLayer,
  onToggleVisibility,
  onToggleLock,
  onReorderLayer,
  onDuplicateLayer,
  onDeleteLayer,
  onAddText,
  onAddShape,
  onUploadImage,
  onDetectObjects,
  onHoverObject,
  onExtractObject,
  onLockObject,
  onSelectObjectAsRoi,
  onToggleLockZone,
  onRemoveLockZone,
  onStartDrawLock,
}) => {
  const [tab, setTab] = useState<'layers' | 'objects' | 'locks'>('layers');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Display top-most layer first (Figma/Photoshop order)
  const layersTopDown = [...project.layers].reverse();

  return (
    <aside className="sidebar">
      <div className="panel-tabs">
        <button
          className={`panel-tab ${tab === 'layers' ? 'active' : ''}`}
          onClick={() => setTab('layers')}
        >
          <Layers size={12} /> 图层 ({project.layers.length})
        </button>
        <button
          className={`panel-tab ${tab === 'objects' ? 'active' : ''}`}
          onClick={() => setTab('objects')}
        >
          <ScanSearch size={12} /> 对象 ({project.objects.length})
        </button>
        <button
          className={`panel-tab ${tab === 'locks' ? 'active' : ''}`}
          onClick={() => setTab('locks')}
        >
          <Shield size={12} /> 锁定 ({project.lockZones.filter((z) => z.enabled).length})
        </button>
      </div>

      {/* TAB 1: INDEPENDENT LAYERS */}
      {tab === 'layers' && (
        <div className="panel-body">
          <div style={{ display: 'flex', gap: 4 }}>
            <button className="icon-btn" style={{ flex: 1 }} onClick={onAddText} disabled={busy}>
              <Type size={12} /> 文字
            </button>
            <button className="icon-btn" style={{ flex: 1 }} onClick={onAddShape} disabled={busy}>
              <Square size={12} /> 图形
            </button>
            <button
              className="icon-btn"
              style={{ flex: 1 }}
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              <Upload size={12} /> 图片
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUploadImage(f);
                e.target.value = '';
              }}
            />
          </div>

          {layersTopDown.length === 0 ? (
            <div style={{ padding: 14, textAlign: 'center', color: 'var(--text-tertiary)' }}>
              空画布。点击上方按钮添加图层，或让 AI 生成素材。
            </div>
          ) : (
            layersTopDown.map((layer, revIdx) => {
              const isSelected = layer.id === selectedLayerId;
              const isTop = revIdx === 0;
              const isBottom = revIdx === layersTopDown.length - 1;
              return (
                <div
                  key={layer.id}
                  className={`item-card ${isSelected ? 'selected' : ''} ${layer.locked ? 'locked-card' : ''}`}
                  onClick={() => onSelectLayer(layer.id)}
                >
                  <span
                    className={`type-badge ${layer.type === 'image' ? 'img' : layer.type === 'text' ? 'txt' : 'shp'}`}
                  >
                    {layer.type === 'image' ? 'IMG' : layer.type === 'text' ? 'TXT' : 'SHP'}
                  </span>
                  <div className="item-meta">
                    <div className="item-title">{layer.name}</div>
                    <div className="item-sub">
                      ({layer.x},{layer.y}) {layer.width}×{layer.height}
                    </div>
                  </div>
                  <div className="mini-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="mini-btn"
                      title={layer.visible ? '隐藏图层' : '显示图层'}
                      onClick={() => onToggleVisibility(layer.id, !layer.visible)}
                    >
                      {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                    </button>
                    <button
                      className={`mini-btn ${layer.locked ? 'active-amber' : ''}`}
                      title={layer.locked ? '解锁图层' : '锁定图层'}
                      onClick={() => onToggleLock(layer.id, !layer.locked)}
                    >
                      {layer.locked ? <Lock size={12} /> : <Unlock size={12} />}
                    </button>
                    <button
                      className="mini-btn"
                      title="上移一层"
                      disabled={isTop || busy}
                      onClick={() => onReorderLayer(layer.id, 'up')}
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      className="mini-btn"
                      title="下移一层"
                      disabled={isBottom || busy}
                      onClick={() => onReorderLayer(layer.id, 'down')}
                    >
                      <ArrowDown size={12} />
                    </button>
                    <button
                      className="mini-btn"
                      title="复制图层"
                      disabled={busy}
                      onClick={() => onDuplicateLayer(layer.id)}
                    >
                      <Copy size={11} />
                    </button>
                    <button
                      className="mini-btn"
                      title="删除图层"
                      disabled={layer.locked || busy}
                      onClick={() => onDeleteLayer(layer.id)}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: DETECTED OBJECTS */}
      {tab === 'objects' && (
        <div className="panel-body">
          <button
            className="icon-btn emerald"
            style={{ width: '100%' }}
            onClick={onDetectObjects}
            disabled={busy}
          >
            <ScanSearch size={13} /> 自动识别当前图片图层对象
          </button>

          {project.objects.length === 0 ? (
            <div style={{ padding: 12, color: 'var(--text-tertiary)', textAlign: 'center' }}>
              点击上方按钮识别主体与装饰对象，或让 AI 视觉标注语义对象。
            </div>
          ) : (
            project.objects.map((obj) => (
              <div
                key={obj.id}
                className="section-box"
                onMouseEnter={() => onHoverObject(obj.id)}
                onMouseLeave={() => onHoverObject(null)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 3,
                      background: obj.dominantColor,
                      border: '1px solid rgba(255,255,255,0.25)',
                      flexShrink: 0,
                    }}
                  />
                  <div className="item-meta">
                    <div className="item-title">{obj.label}</div>
                    <div className="item-sub">
                      {obj.category} · {Math.round(obj.confidence * 100)}% · [{obj.bbox.x},{obj.bbox.y}{' '}
                      {obj.bbox.width}×{obj.bbox.height}]
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    className="icon-btn"
                    style={{ flex: 1, height: 24, fontSize: 10.5 }}
                    disabled={busy}
                    onClick={() => onExtractObject(obj)}
                  >
                    <Scissors size={11} /> 提取图层
                  </button>
                  <button
                    className="icon-btn amber"
                    style={{ flex: 1, height: 24, fontSize: 10.5 }}
                    disabled={busy}
                    onClick={() => onLockObject(obj)}
                  >
                    <Lock size={11} /> 锁定区
                  </button>
                  <button
                    className="icon-btn"
                    style={{ height: 24, fontSize: 10.5 }}
                    title="设为局部编辑选区"
                    onClick={() => onSelectObjectAsRoi(obj.bbox)}
                  >
                    <Crosshair size={11} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: SPATIAL LOCK ZONES */}
      {tab === 'locks' && (
        <div className="panel-body">
          <button
            className="icon-btn amber"
            style={{ width: '100%' }}
            onClick={onStartDrawLock}
          >
            <Lock size={13} /> 在画布框选新增锁定区域
          </button>
          <div style={{ fontSize: 10.5, color: 'var(--text-tertiary)', lineHeight: 1.45 }}>
            启用的锁定区域会在服务端像素级硬性拦截所有局部编辑与调色，保证受保护内容（商品瓶、Logo、人脸等）零漂移。
          </div>

          {project.lockZones.length === 0 ? (
            <div style={{ padding: 12, color: 'var(--text-tertiary)', textAlign: 'center' }}>
              暂无空间锁定区域。
            </div>
          ) : (
            project.lockZones.map((z) => (
              <div key={z.id} className={`item-card ${z.enabled ? 'locked-card' : ''}`}>
                <Lock size={13} color={z.enabled ? '#f59e0b' : '#64748b'} />
                <div className="item-meta">
                  <div className="item-title">{z.name}</div>
                  <div className="item-sub">
                    ({z.bounds.x},{z.bounds.y}) {z.bounds.width}×{z.bounds.height} ·{' '}
                    {z.enabled ? '保护中' : '已暂停'}
                  </div>
                </div>
                <div className="mini-actions">
                  <button
                    className={`mini-btn ${z.enabled ? 'active-amber' : ''}`}
                    title={z.enabled ? '暂停保护' : '启用保护'}
                    onClick={() => onToggleLockZone(z.id)}
                  >
                    {z.enabled ? <Lock size={12} /> : <Unlock size={12} />}
                  </button>
                  <button
                    className="mini-btn"
                    title="删除锁定区域"
                    onClick={() => onRemoveLockZone(z.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </aside>
  );
};
