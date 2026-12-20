import React, { useRef, useState } from 'react';
import { Lock, ShieldCheck, ShieldAlert } from 'lucide-react';
import type {
  CanvasProject,
  DiffMetrics,
  ImageLayer,
  Layer,
  Rect,
  ShapeLayer,
  TextLayer,
} from '../../shared/types';

export type EditorTool = 'select' | 'roi' | 'lock';
export type CompareMode = 'off' | 'split' | 'diff';

interface CanvasStageProps {
  project: CanvasProject;
  assetUrls: Record<string, string>;
  tool: EditorTool;
  zoom: number;
  showGrid: boolean;
  showLocks: boolean;
  showObjects: boolean;
  snapToGrid: boolean;
  selectedLayerId: string | null;
  hoveredObjectId: string | null;
  roi: Rect | null;
  compareMode: CompareMode;
  compareFromUrl: string | null;
  compareToUrl: string | null;
  diffHeatmapUrl: string | null;
  diffMetrics: DiffMetrics | null;
  compareFromLabel: string;
  compareToLabel: string;
  onSelectLayer: (id: string | null) => void;
  onCommitLayerGeometry: (layerId: string, rect: Rect) => void;
  onCommitInlineText: (layerId: string, text: string) => void;
  onChangeRoi: (roi: Rect | null) => void;
  onCreateLockZone: (bounds: Rect) => void;
}

interface DragState {
  kind: 'move' | 'resize' | 'draw-roi' | 'draw-lock';
  layerId?: string;
  handle?: 'nw' | 'ne' | 'sw' | 'se';
  startCanvasX: number;
  startCanvasY: number;
  origRect: Rect;
  currentRect: Rect;
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  project,
  assetUrls,
  tool,
  zoom,
  showGrid,
  showLocks,
  showObjects,
  snapToGrid,
  selectedLayerId,
  hoveredObjectId,
  roi,
  compareMode,
  compareFromUrl,
  compareToUrl,
  diffHeatmapUrl,
  diffMetrics,
  compareFromLabel,
  compareToLabel,
  onSelectLayer,
  onCommitLayerGeometry,
  onCommitInlineText,
  onChangeRoi,
  onCreateLockZone,
}) => {
  const artboardRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [cursorCoord, setCursorCoord] = useState<{ x: number; y: number } | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingTextVal, setEditingTextVal] = useState('');
  const [wipePercent, setWipePercent] = useState(50);
  const [draggingWipe, setDraggingWipe] = useState(false);

  const scaledW = Math.round(project.width * zoom);
  const scaledH = Math.round(project.height * zoom);

  const clientToCanvas = (clientX: number, clientY: number) => {
    const el = artboardRef.current;
    if (!el) return { x: 0, y: 0 };
    const box = el.getBoundingClientRect();
    return {
      x: Math.round((clientX - box.left) / zoom),
      y: Math.round((clientY - box.top) / zoom),
    };
  };

  const snap = (v: number) => {
    if (!snapToGrid) return Math.round(v);
    const g = Math.max(4, project.gridSize || 20);
    return Math.round(v / g) * g;
  };

  const handleArtboardPointerDown = (e: React.PointerEvent) => {
    if (compareMode !== 'off') return;
    const pt = clientToCanvas(e.clientX, e.clientY);

    if (tool === 'roi' || tool === 'lock') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({
        kind: tool === 'roi' ? 'draw-roi' : 'draw-lock',
        startCanvasX: pt.x,
        startCanvasY: pt.y,
        origRect: { x: pt.x, y: pt.y, width: 1, height: 1 },
        currentRect: { x: pt.x, y: pt.y, width: 1, height: 1 },
      });
      return;
    }

    if (e.target === artboardRef.current) {
      onSelectLayer(null);
      setEditingTextId(null);
    }
  };

  const handleLayerPointerDown = (e: React.PointerEvent, layer: Layer) => {
    if (compareMode !== 'off') return;
    if (tool === 'roi' || tool === 'lock') return; // let artboard draw box
    e.stopPropagation();
    onSelectLayer(layer.id);
    if (layer.locked || editingTextId === layer.id) return;

    const pt = clientToCanvas(e.clientX, e.clientY);
    artboardRef.current?.setPointerCapture(e.pointerId);
    setDrag({
      kind: 'move',
      layerId: layer.id,
      startCanvasX: pt.x,
      startCanvasY: pt.y,
      origRect: { x: layer.x, y: layer.y, width: layer.width, height: layer.height },
      currentRect: { x: layer.x, y: layer.y, width: layer.width, height: layer.height },
    });
  };

  const handleResizePointerDown = (
    e: React.PointerEvent,
    layer: Layer,
    handle: 'nw' | 'ne' | 'sw' | 'se',
  ) => {
    if (compareMode !== 'off' || layer.locked) return;
    e.stopPropagation();
    const pt = clientToCanvas(e.clientX, e.clientY);
    artboardRef.current?.setPointerCapture(e.pointerId);
    setDrag({
      kind: 'resize',
      layerId: layer.id,
      handle,
      startCanvasX: pt.x,
      startCanvasY: pt.y,
      origRect: { x: layer.x, y: layer.y, width: layer.width, height: layer.height },
      currentRect: { x: layer.x, y: layer.y, width: layer.width, height: layer.height },
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const pt = clientToCanvas(e.clientX, e.clientY);
    setCursorCoord(pt);

    if (draggingWipe && artboardRef.current) {
      const box = artboardRef.current.getBoundingClientRect();
      const pct = Math.max(0, Math.min(100, ((e.clientX - box.left) / box.width) * 100));
      setWipePercent(pct);
      return;
    }

    if (!drag) return;
    const dx = pt.x - drag.startCanvasX;
    const dy = pt.y - drag.startCanvasY;

    if (drag.kind === 'move') {
      setDrag({
        ...drag,
        currentRect: {
          ...drag.origRect,
          x: snap(drag.origRect.x + dx),
          y: snap(drag.origRect.y + dy),
        },
      });
    } else if (drag.kind === 'resize' && drag.handle) {
      let { x, y, width, height } = drag.origRect;
      if (drag.handle.includes('e')) width = Math.max(16, snap(drag.origRect.width + dx));
      if (drag.handle.includes('s')) height = Math.max(16, snap(drag.origRect.height + dy));
      if (drag.handle.includes('w')) {
        const newX = snap(drag.origRect.x + dx);
        const newW = drag.origRect.width + (drag.origRect.x - newX);
        if (newW >= 16) {
          x = newX;
          width = newW;
        }
      }
      if (drag.handle.includes('n')) {
        const newY = snap(drag.origRect.y + dy);
        const newH = drag.origRect.height + (drag.origRect.y - newY);
        if (newH >= 16) {
          y = newY;
          height = newH;
        }
      }
      setDrag({ ...drag, currentRect: { x, y, width, height } });
    } else {
      const x1 = Math.max(0, Math.min(project.width, drag.startCanvasX));
      const y1 = Math.max(0, Math.min(project.height, drag.startCanvasY));
      const x2 = Math.max(0, Math.min(project.width, pt.x));
      const y2 = Math.max(0, Math.min(project.height, pt.y));
      setDrag({
        ...drag,
        currentRect: {
          x: Math.min(x1, x2),
          y: Math.min(y1, y2),
          width: Math.max(4, Math.abs(x2 - x1)),
          height: Math.max(4, Math.abs(y2 - y1)),
        },
      });
    }
  };

  const handlePointerUp = () => {
    if (draggingWipe) {
      setDraggingWipe(false);
      return;
    }
    if (!drag) return;
    const finished = drag;
    setDrag(null);

    if ((finished.kind === 'move' || finished.kind === 'resize') && finished.layerId) {
      const changed =
        finished.currentRect.x !== finished.origRect.x ||
        finished.currentRect.y !== finished.origRect.y ||
        finished.currentRect.width !== finished.origRect.width ||
        finished.currentRect.height !== finished.origRect.height;
      if (changed) {
        onCommitLayerGeometry(finished.layerId, finished.currentRect);
      }
    } else if (finished.kind === 'draw-roi') {
      if (finished.currentRect.width >= 10 && finished.currentRect.height >= 10) {
        onChangeRoi(finished.currentRect);
      }
    } else if (finished.kind === 'draw-lock') {
      if (finished.currentRect.width >= 10 && finished.currentRect.height >= 10) {
        onCreateLockZone(finished.currentRect);
      }
    }
  };

  const effectiveRect = (layer: Layer): Rect => {
    if (drag && (drag.kind === 'move' || drag.kind === 'resize') && drag.layerId === layer.id) {
      return drag.currentRect;
    }
    return { x: layer.x, y: layer.y, width: layer.width, height: layer.height };
  };

  const renderLayerNode = (layer: Layer) => {
    if (!layer.visible) return null;
    const r = effectiveRect(layer);
    const baseStyle: React.CSSProperties = {
      left: r.x * zoom,
      top: r.y * zoom,
      width: r.width * zoom,
      height: r.height * zoom,
      opacity: layer.opacity,
      transform: layer.rotation ? `rotate(${layer.rotation}deg)` : undefined,
      mixBlendMode: layer.blendMode === 'normal' ? undefined : layer.blendMode,
      cursor: tool === 'select' ? (layer.locked ? 'not-allowed' : 'move') : 'crosshair',
    };

    if (layer.type === 'image') {
      const imgLayer = layer as ImageLayer;
      const src = assetUrls[imgLayer.assetId];
      const f = imgLayer.filters;
      const filterStr = f
        ? `brightness(${f.brightness}) contrast(${f.contrast}) saturate(${f.saturation}) hue-rotate(${f.hue}deg) blur(${f.blur * zoom}px)`
        : undefined;
      return (
        <div
          key={layer.id}
          className="layer-box"
          style={{
            ...baseStyle,
            borderRadius: imgLayer.borderRadius * zoom,
            overflow: 'hidden',
          }}
          onPointerDown={(e) => handleLayerPointerDown(e, layer)}
        >
          {src ? (
            <img
              src={src}
              alt={layer.name}
              draggable={false}
              style={{
                width: '100%',
                height: '100%',
                objectFit: imgLayer.fit === 'contain' ? 'contain' : imgLayer.fit === 'fill' ? 'fill' : 'cover',
                filter: filterStr,
                display: 'block',
                pointerEvents: 'none',
              }}
            />
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(56,189,248,0.1)',
                color: '#94a3b8',
                fontSize: 11,
              }}
            >
              加载图层中...
            </div>
          )}
        </div>
      );
    }

    if (layer.type === 'shape') {
      const s = layer as ShapeLayer;
      const bg = s.gradientTo
        ? `linear-gradient(${s.gradientAngle ?? 135}deg, ${s.fill}, ${s.gradientTo})`
        : s.fill;
      const rad =
        s.shapeKind === 'ellipse'
          ? '50%'
          : s.shapeKind === 'badge'
            ? 9999
            : s.borderRadius * zoom;
      return (
        <div
          key={layer.id}
          className="layer-box"
          style={{
            ...baseStyle,
            background: bg,
            borderRadius: rad,
            border:
              s.strokeColor && s.strokeWidth
                ? `${s.strokeWidth * zoom}px solid ${s.strokeColor}`
                : undefined,
            boxShadow:
              s.shadowColor && s.shadowBlur
                ? `0 ${(s.shadowOffsetY ?? 6) * zoom}px ${s.shadowBlur * zoom}px ${s.shadowColor}`
                : undefined,
          }}
          onPointerDown={(e) => handleLayerPointerDown(e, layer)}
        />
      );
    }

    const t = layer as TextLayer;
    const isEditing = editingTextId === layer.id;
    return (
      <div
        key={layer.id}
        className="layer-box"
        style={{
          ...baseStyle,
          display: 'flex',
          alignItems: 'center',
          justifyContent:
            t.align === 'center' ? 'center' : t.align === 'right' ? 'flex-end' : 'flex-start',
          textAlign: t.align,
          backgroundColor: t.backgroundColor || 'transparent',
          borderRadius: (t.backgroundRadius ?? 12) * zoom,
          padding: `${(t.backgroundPaddingY ?? (t.backgroundColor ? 10 : 4)) * zoom}px ${(t.backgroundPaddingX ?? (t.backgroundColor ? 18 : 4)) * zoom}px`,
          color: t.color,
          fontFamily: `${t.fontFamily || 'PingFang SC'}, "PingFang SC", system-ui, sans-serif`,
          fontSize: Math.max(8, t.fontSize * zoom),
          fontWeight: t.fontWeight || 700,
          lineHeight: t.lineHeight || 1.25,
          letterSpacing: `${(t.letterSpacing || 0) * zoom}px`,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          WebkitTextStroke:
            t.strokeColor && t.strokeWidth ? `${t.strokeWidth * zoom}px ${t.strokeColor}` : undefined,
          textShadow:
            t.shadowColor && (t.shadowBlur || t.shadowOffsetY)
              ? `${(t.shadowOffsetX ?? 0) * zoom}px ${(t.shadowOffsetY ?? 4) * zoom}px ${(t.shadowBlur ?? 8) * zoom}px ${t.shadowColor}`
              : undefined,
        }}
        onPointerDown={(e) => handleLayerPointerDown(e, layer)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (layer.locked || compareMode !== 'off') return;
          setEditingTextId(layer.id);
          setEditingTextVal(t.text);
        }}
      >
        {isEditing ? (
          <textarea
            autoFocus
            value={editingTextVal}
            onChange={(e) => setEditingTextVal(e.target.value)}
            onBlur={() => {
              setEditingTextId(null);
              if (editingTextVal !== t.text) {
                onCommitInlineText(layer.id, editingTextVal);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setEditingTextId(null);
              } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                setEditingTextId(null);
                if (editingTextVal !== t.text) onCommitInlineText(layer.id, editingTextVal);
              }
            }}
            style={{
              width: '100%',
              height: '100%',
              background: 'rgba(15,23,42,0.72)',
              color: t.color,
              font: 'inherit',
              textAlign: t.align,
              border: '1px solid #38bdf8',
              borderRadius: 4,
              resize: 'none',
              outline: 'none',
            }}
          />
        ) : (
          <span style={{ width: '100%', pointerEvents: 'none' }}>{t.text}</span>
        )}
      </div>
    );
  };

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) || null;
  const activeRoiRect = drag?.kind === 'draw-roi' ? drag.currentRect : roi;
  const draftLockRect = drag?.kind === 'draw-lock' ? drag.currentRect : null;

  return (
    <div className="stage-wrap">
      {/* Sub-status bar with precision pixel coordinates & compare telemetry */}
      <div className="stage-subbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span>
            画布: <strong>{project.width} × {project.height}</strong> px
          </span>
          {cursorCoord && (
            <span>
              坐标: <strong>X {cursorCoord.x}, Y {cursorCoord.y}</strong>
            </span>
          )}
          {selectedLayer && (
            <span style={{ color: 'var(--accent)' }}>
              选中: {selectedLayer.name} ({selectedLayer.x}, {selectedLayer.y}, {selectedLayer.width}×{selectedLayer.height})
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {compareMode !== 'off' && diffMetrics && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '2px 8px',
                borderRadius: 99,
                background:
                  diffMetrics.lockedAreaDriftPixels === 0
                    ? 'var(--emerald-soft)'
                    : 'var(--amber-soft)',
                color:
                  diffMetrics.lockedAreaDriftPixels === 0 ? 'var(--emerald)' : 'var(--amber)',
                fontWeight: 600,
              }}
            >
              {diffMetrics.lockedAreaDriftPixels === 0 ? (
                <ShieldCheck size={12} />
              ) : (
                <ShieldAlert size={12} />
              )}
              变更 {diffMetrics.changedPercent}% · 锁定区漂移 {diffMetrics.lockedAreaDriftPixels} px
            </span>
          )}
          {tool === 'roi' && (
            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
              在画布上拖拽框选「局部编辑选区 (ROI)」
            </span>
          )}
          {tool === 'lock' && (
            <span style={{ color: 'var(--amber)', fontWeight: 600 }}>
              在画布上拖拽框选「锁定保护区域」
            </span>
          )}
        </div>
      </div>

      {/* Main Viewport */}
      <div
        className="stage-viewport"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <div
          ref={artboardRef}
          className="canvas-artboard"
          style={{
            width: scaledW,
            height: scaledH,
            backgroundColor: project.backgroundColor === 'transparent' ? undefined : project.backgroundColor,
            cursor: tool === 'select' ? 'default' : 'crosshair',
          }}
          onPointerDown={handleArtboardPointerDown}
        >
          {/* MODE 1: Interactive Layered Edit Canvas */}
          {compareMode === 'off' && (
            <>
              {project.layers.map((layer) => renderLayerNode(layer))}

              {/* Optional Grid & Safe Margin */}
              {showGrid && (
                <svg
                  width={scaledW}
                  height={scaledH}
                  style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
                >
                  <defs>
                    <pattern
                      id="canvasGrid"
                      width={Math.max(8, (project.gridSize || 20) * zoom)}
                      height={Math.max(8, (project.gridSize || 20) * zoom)}
                      patternUnits="userSpaceOnUse"
                    >
                      <path
                        d={`M ${Math.max(8, (project.gridSize || 20) * zoom)} 0 L 0 0 0 ${Math.max(8, (project.gridSize || 20) * zoom)}`}
                        fill="none"
                        stroke="rgba(56,189,248,0.18)"
                        strokeWidth="1"
                      />
                    </pattern>
                  </defs>
                  <rect width="100%" height="100%" fill="url(#canvasGrid)" />
                  <rect
                    x={project.safeMargin * zoom}
                    y={project.safeMargin * zoom}
                    width={(project.width - project.safeMargin * 2) * zoom}
                    height={(project.height - project.safeMargin * 2) * zoom}
                    fill="none"
                    stroke="rgba(56,189,248,0.45)"
                    strokeDasharray="6 4"
                    strokeWidth="1"
                  />
                </svg>
              )}

              {/* Detected Objects Overlays */}
              {showObjects &&
                project.objects.map((obj) => {
                  const isHover = hoveredObjectId === obj.id;
                  return (
                    <div
                      key={obj.id}
                      className="obj-overlay"
                      style={{
                        left: obj.bbox.x * zoom,
                        top: obj.bbox.y * zoom,
                        width: obj.bbox.width * zoom,
                        height: obj.bbox.height * zoom,
                        borderWidth: isHover ? 2.5 : 1.5,
                        background: isHover ? 'rgba(16,185,129,0.22)' : 'rgba(16,185,129,0.08)',
                      }}
                    >
                      <span className="obj-tag">
                        {obj.label} {Math.round(obj.confidence * 100)}%
                      </span>
                    </div>
                  );
                })}

              {/* Lock Zones Overlays */}
              {showLocks &&
                project.lockZones
                  .filter((z) => z.enabled)
                  .map((z) => (
                    <div
                      key={z.id}
                      className="lock-zone-overlay"
                      style={{
                        left: z.bounds.x * zoom,
                        top: z.bounds.y * zoom,
                        width: z.bounds.width * zoom,
                        height: z.bounds.height * zoom,
                        borderRadius: z.shape === 'ellipse' ? '50%' : 4,
                      }}
                    >
                      <span className="lock-zone-tag">
                        <Lock size={9} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                        {z.name}
                      </span>
                    </div>
                  ))}

              {/* Draft Lock Zone while dragging */}
              {draftLockRect && (
                <div
                  className="lock-zone-overlay"
                  style={{
                    left: draftLockRect.x * zoom,
                    top: draftLockRect.y * zoom,
                    width: draftLockRect.width * zoom,
                    height: draftLockRect.height * zoom,
                  }}
                >
                  <span className="lock-zone-tag">
                    新锁定区 {draftLockRect.width}×{draftLockRect.height}
                  </span>
                </div>
              )}

              {/* Active ROI Marquee */}
              {activeRoiRect && (
                <div
                  className="roi-overlay"
                  style={{
                    left: activeRoiRect.x * zoom,
                    top: activeRoiRect.y * zoom,
                    width: activeRoiRect.width * zoom,
                    height: activeRoiRect.height * zoom,
                  }}
                >
                  <span className="roi-tag">
                    局部选区 ROI · ({activeRoiRect.x}, {activeRoiRect.y}) {activeRoiRect.width}×{activeRoiRect.height}
                  </span>
                </div>
              )}

              {/* Active Layer Selection & Resize Handles */}
              {selectedLayer && selectedLayer.visible && tool === 'select' && (
                (() => {
                  const r = effectiveRect(selectedLayer);
                  return (
                    <div
                      className="selection-frame"
                      style={{
                        left: r.x * zoom,
                        top: r.y * zoom,
                        width: r.width * zoom,
                        height: r.height * zoom,
                        borderColor: selectedLayer.locked ? '#f59e0b' : '#38bdf8',
                        transform: selectedLayer.rotation
                          ? `rotate(${selectedLayer.rotation}deg)`
                          : undefined,
                      }}
                    >
                      {!selectedLayer.locked && (
                        <>
                          <div
                            className="resize-handle"
                            style={{ left: -5, top: -5, cursor: 'nwse-resize' }}
                            onPointerDown={(e) => handleResizePointerDown(e, selectedLayer, 'nw')}
                          />
                          <div
                            className="resize-handle"
                            style={{ right: -5, top: -5, cursor: 'nesw-resize' }}
                            onPointerDown={(e) => handleResizePointerDown(e, selectedLayer, 'ne')}
                          />
                          <div
                            className="resize-handle"
                            style={{ left: -5, bottom: -5, cursor: 'nesw-resize' }}
                            onPointerDown={(e) => handleResizePointerDown(e, selectedLayer, 'sw')}
                          />
                          <div
                            className="resize-handle"
                            style={{ right: -5, bottom: -5, cursor: 'nwse-resize' }}
                            onPointerDown={(e) => handleResizePointerDown(e, selectedLayer, 'se')}
                          />
                        </>
                      )}
                    </div>
                  );
                })()
              )}
            </>
          )}

          {/* MODE 2: Split-Screen Before/After Wipe Slider */}
          {compareMode === 'split' && (
            <div style={{ position: 'relative', width: '100%', height: '100%' }}>
              {compareToUrl && (
                <img
                  src={compareToUrl}
                  alt="After"
                  draggable={false}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
                />
              )}
              {compareFromUrl && (
                <img
                  src={compareFromUrl}
                  alt="Before"
                  draggable={false}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    clipPath: `inset(0 ${100 - wipePercent}% 0 0)`,
                  }}
                />
              )}
              <span className="compare-badge" style={{ left: 10 }}>
                修改前: {compareFromLabel}
              </span>
              <span className="compare-badge" style={{ right: 10 }}>
                修改后: {compareToLabel}
              </span>
              <div
                className="compare-divider"
                style={{ left: `${wipePercent}%` }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDraggingWipe(true);
                }}
              >
                <div className="compare-knob">↔</div>
              </div>
            </div>
          )}

          {/* MODE 3: Pixel Diff Heatmap Overlay */}
          {compareMode === 'diff' && (
            <div style={{ position: 'relative', width: '100%', height: '100%' }}>
              {compareToUrl && (
                <img
                  src={compareToUrl}
                  alt="After Base"
                  draggable={false}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
                />
              )}
              {diffHeatmapUrl && (
                <img
                  src={diffHeatmapUrl}
                  alt="Pixel Diff Heatmap"
                  draggable={false}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
                />
              )}
              {showLocks &&
                project.lockZones
                  .filter((z) => z.enabled)
                  .map((z) => (
                    <div
                      key={z.id}
                      className="lock-zone-overlay"
                      style={{
                        left: z.bounds.x * zoom,
                        top: z.bounds.y * zoom,
                        width: z.bounds.width * zoom,
                        height: z.bounds.height * zoom,
                        borderRadius: z.shape === 'ellipse' ? '50%' : 4,
                        background: 'transparent',
                      }}
                    >
                      <span className="lock-zone-tag">🔒 {z.name}</span>
                    </div>
                  ))}
              <span className="compare-badge" style={{ left: 10 }}>
                像素差异热力图 (品红 = 改动区 · 琥珀 = 锁定区)
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
