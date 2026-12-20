import React, { useEffect, useState } from 'react';
import {
  Sliders,
  History,
  Sparkles,
  RotateCcw,
  GitCompare,
  Lock,
  Send,
  Paperclip,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AlignPosition,
  CanvasProject,
  ImageLayer,
  Layer,
  LocalAdjustmentParams,
  Rect,
  ShapeLayer,
  TextLayer,
} from '../../shared/types';

interface RightInspectorProps {
  project: CanvasProject;
  selectedLayer: Layer | null;
  roi: Rect | null;
  busy: boolean;
  canSendMessage: boolean;
  canUpdateContext: boolean;
  onUpdateLayer: (layerId: string, patch: Record<string, unknown>, label?: string) => void;
  onAlignLayer: (layerId: string, position: AlignPosition) => void;
  onApplyLocalAdjustment: (params: LocalAdjustmentParams) => void;
  onConvertRoiToLock: (roi: Rect) => void;
  onClearRoi: () => void;
  onCompareRevision: (fromRevId: string) => void;
  onRestoreRevision: (revId: string) => void;
  onSendPromptToAi: (promptText: string) => void;
  onAttachContextToChat: () => void;
}

const ALIGN_CELLS: Array<{ pos: AlignPosition; label: string }> = [
  { pos: 'top-left', label: '↖' },
  { pos: 'top-center', label: '↑' },
  { pos: 'top-right', label: '↗' },
  { pos: 'middle-left', label: '←' },
  { pos: 'center', label: '◎' },
  { pos: 'middle-right', label: '→' },
  { pos: 'bottom-left', label: '↙' },
  { pos: 'bottom-center', label: '↓' },
  { pos: 'bottom-right', label: '↘' },
];

export const RightInspector: React.FC<RightInspectorProps> = ({
  project,
  selectedLayer,
  roi,
  busy,
  canSendMessage,
  canUpdateContext,
  onUpdateLayer,
  onAlignLayer,
  onApplyLocalAdjustment,
  onConvertRoiToLock,
  onClearRoi,
  onCompareRevision,
  onRestoreRevision,
  onSendPromptToAi,
  onAttachContextToChat,
}) => {
  const [tab, setTab] = useState<'props' | 'history' | 'ai'>('props');

  // Local text/numeric drafts to prevent lag on keystrokes
  const [textDraft, setTextDraft] = useState('');
  const [aiInstruction, setAiInstruction] = useState('');

  // Local ROI adjustment state
  const [adjBright, setAdjBright] = useState(0);
  const [adjContrast, setAdjContrast] = useState(0);
  const [adjSat, setAdjSat] = useState(0);
  const [adjHue, setAdjHue] = useState(0);
  const [adjBlur, setAdjBlur] = useState(0);
  const [adjTint, setAdjTint] = useState('#38bdf8');
  const [adjTintStr, setAdjTintStr] = useState(0);
  const [adjFeather, setAdjFeather] = useState(14);

  useEffect(() => {
    if (selectedLayer && selectedLayer.type === 'text') {
      setTextDraft((selectedLayer as TextLayer).text);
    }
  }, [selectedLayer?.id, selectedLayer?.type === 'text' ? (selectedLayer as TextLayer).text : '']);

  const revisionsNewestFirst = [...project.revisions].reverse();

  return (
    <aside className="inspector">
      <div className="panel-tabs">
        <button
          className={`panel-tab ${tab === 'props' ? 'active' : ''}`}
          onClick={() => setTab('props')}
        >
          <Sliders size={12} /> 属性
        </button>
        <button
          className={`panel-tab ${tab === 'history' ? 'active' : ''}`}
          onClick={() => setTab('history')}
        >
          <History size={12} /> 历史 ({project.revisions.length})
        </button>
        <button
          className={`panel-tab ${tab === 'ai' ? 'active' : ''}`}
          onClick={() => setTab('ai')}
        >
          <Sparkles size={12} /> AI 协同
        </button>
      </div>

      {/* TAB 1: PROPERTIES + ROI LOCAL EDIT */}
      {tab === 'props' && (
        <div className="panel-body">
          {/* Active ROI Local Edit Controls */}
          {roi && (
            <div className="section-box" style={{ borderColor: 'rgba(56,189,248,0.45)' }}>
              <div className="section-title" style={{ color: 'var(--accent)' }}>
                <span>局部选区编辑 (ROI)</span>
                <button className="mini-btn" onClick={onClearRoi} title="清除选区">
                  <X size={12} />
                </button>
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                坐标 ({roi.x}, {roi.y}) · 尺寸 {roi.width}×{roi.height} px
              </div>
              <div className="field">
                <label>
                  <span>局部亮度</span>
                  <span>{Math.round(adjBright * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={-0.7}
                  max={0.8}
                  step={0.05}
                  value={adjBright}
                  onChange={(e) => setAdjBright(parseFloat(e.target.value))}
                />
              </div>
              <div className="field">
                <label>
                  <span>局部饱和度</span>
                  <span>{Math.round(adjSat * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={-1}
                  max={1.5}
                  step={0.05}
                  value={adjSat}
                  onChange={(e) => setAdjSat(parseFloat(e.target.value))}
                />
              </div>
              <div className="field">
                <label>
                  <span>色相偏移</span>
                  <span>{adjHue}°</span>
                </label>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={adjHue}
                  onChange={(e) => setAdjHue(parseInt(e.target.value, 10))}
                />
              </div>
              <div className="field">
                <label>
                  <span>局部模糊</span>
                  <span>{adjBlur}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={18}
                  step={1}
                  value={adjBlur}
                  onChange={(e) => setAdjBlur(parseInt(e.target.value, 10))}
                />
              </div>
              <div className="field-grid-2">
                <div className="field">
                  <label>局部染色</label>
                  <input
                    type="color"
                    value={adjTint}
                    onChange={(e) => setAdjTint(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>
                    <span>染色强度</span>
                    <span>{Math.round(adjTintStr * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={0.85}
                    step={0.05}
                    value={adjTintStr}
                    onChange={(e) => setAdjTintStr(parseFloat(e.target.value))}
                  />
                </div>
              </div>
              <div className="field">
                <label>
                  <span>边缘羽化</span>
                  <span>{adjFeather}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={48}
                  step={2}
                  value={adjFeather}
                  onChange={(e) => setAdjFeather(parseInt(e.target.value, 10))}
                />
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  className="icon-btn primary"
                  style={{ flex: 1 }}
                  disabled={busy}
                  onClick={() =>
                    onApplyLocalAdjustment({
                      brightness: adjBright,
                      contrast: adjContrast,
                      saturation: adjSat,
                      hueShift: adjHue,
                      blur: adjBlur,
                      tintColor: adjTintStr > 0 ? adjTint : undefined,
                      tintStrength: adjTintStr,
                      featherPx: adjFeather,
                    })
                  }
                >
                  <Wand2 size={12} /> 应用局部调整
                </button>
                <button
                  className="icon-btn amber"
                  title="将此选区转为锁定区"
                  onClick={() => onConvertRoiToLock(roi)}
                >
                  <Lock size={12} />
                </button>
              </div>
              {canSendMessage && (
                <button
                  className="icon-btn"
                  style={{ width: '100%' }}
                  onClick={() => setTab('ai')}
                >
                  <Sparkles size={12} /> 发给 AI 局部重绘此选区 →
                </button>
              )}
            </div>
          )}

          {!selectedLayer ? (
            <div className="section-box" style={{ color: 'var(--text-tertiary)', textAlign: 'center' }}>
              在左侧或画布中选中一个图层以精确定位或编辑属性。
            </div>
          ) : (
            <>
              {/* Precision Positioning & Alignment */}
              <div className="section-box">
                <div className="section-title">
                  <span>精确定位 · {selectedLayer.name}</span>
                  {selectedLayer.locked && <Lock size={11} color="#f59e0b" />}
                </div>
                <div className="field-grid-2">
                  <div className="field">
                    <label>X (px)</label>
                    <input
                      type="number"
                      disabled={selectedLayer.locked || busy}
                      value={selectedLayer.x}
                      onChange={(e) =>
                        onUpdateLayer(selectedLayer.id, { x: Number(e.target.value) || 0 }, '调整 X 坐标')
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Y (px)</label>
                    <input
                      type="number"
                      disabled={selectedLayer.locked || busy}
                      value={selectedLayer.y}
                      onChange={(e) =>
                        onUpdateLayer(selectedLayer.id, { y: Number(e.target.value) || 0 }, '调整 Y 坐标')
                      }
                    />
                  </div>
                  <div className="field">
                    <label>宽度 W</label>
                    <input
                      type="number"
                      min={8}
                      disabled={selectedLayer.locked || busy}
                      value={selectedLayer.width}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { width: Math.max(8, Number(e.target.value) || 8) },
                          '调整宽度',
                        )
                      }
                    />
                  </div>
                  <div className="field">
                    <label>高度 H</label>
                    <input
                      type="number"
                      min={8}
                      disabled={selectedLayer.locked || busy}
                      value={selectedLayer.height}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { height: Math.max(8, Number(e.target.value) || 8) },
                          '调整高度',
                        )
                      }
                    />
                  </div>
                </div>
                <div className="field-grid-2">
                  <div className="field">
                    <label>旋转 (°)</label>
                    <input
                      type="number"
                      disabled={selectedLayer.locked || busy}
                      value={selectedLayer.rotation}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { rotation: Number(e.target.value) || 0 },
                          '调整旋转角度',
                        )
                      }
                    />
                  </div>
                  <div className="field">
                    <label>不透明度 ({Math.round(selectedLayer.opacity * 100)}%)</label>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      disabled={selectedLayer.locked || busy}
                      value={selectedLayer.opacity}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { opacity: parseFloat(e.target.value) },
                          '调整不透明度',
                        )
                      }
                    />
                  </div>
                </div>

                {/* 9-point alignment grid */}
                <div className="field">
                  <label>画布安全区九宫格一键对齐</label>
                  <div className="align-grid">
                    {ALIGN_CELLS.map((c) => (
                      <button
                        key={c.pos}
                        className="align-cell"
                        disabled={selectedLayer.locked || busy}
                        title={`对齐到 ${c.pos}`}
                        onClick={() => onAlignLayer(selectedLayer.id, c.pos)}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Editable Text Properties */}
              {selectedLayer.type === 'text' && (
                <div className="section-box">
                  <div className="section-title">可编辑文字排版</div>
                  <div className="field">
                    <label>文字内容 (也支持画布双击直接改)</label>
                    <textarea
                      rows={3}
                      disabled={selectedLayer.locked || busy}
                      value={textDraft}
                      onChange={(e) => setTextDraft(e.target.value)}
                      onBlur={() => {
                        if (textDraft !== (selectedLayer as TextLayer).text) {
                          onUpdateLayer(selectedLayer.id, { text: textDraft }, '修改文字内容');
                        }
                      }}
                    />
                  </div>
                  <div className="field-grid-2">
                    <div className="field">
                      <label>字号 (px)</label>
                      <input
                        type="number"
                        min={10}
                        max={220}
                        disabled={selectedLayer.locked || busy}
                        value={(selectedLayer as TextLayer).fontSize}
                        onChange={(e) =>
                          onUpdateLayer(
                            selectedLayer.id,
                            { fontSize: Math.max(10, Number(e.target.value) || 24) },
                            '调整字号',
                          )
                        }
                      />
                    </div>
                    <div className="field">
                      <label>字重</label>
                      <select
                        disabled={selectedLayer.locked || busy}
                        value={(selectedLayer as TextLayer).fontWeight}
                        onChange={(e) =>
                          onUpdateLayer(
                            selectedLayer.id,
                            { fontWeight: Number(e.target.value) },
                            '调整字重',
                          )
                        }
                      >
                        <option value={400}>Regular 400</option>
                        <option value={500}>Medium 500</option>
                        <option value={700}>Bold 700</option>
                        <option value={800}>ExtraBold 800</option>
                        <option value={900}>Black 900</option>
                      </select>
                    </div>
                  </div>
                  <div className="field-grid-2">
                    <div className="field">
                      <label>文字颜色</label>
                      <input
                        type="color"
                        disabled={selectedLayer.locked || busy}
                        value={(selectedLayer as TextLayer).color}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, { color: e.target.value }, '修改文字颜色')
                        }
                      />
                    </div>
                    <div className="field">
                      <label>对齐方式</label>
                      <select
                        disabled={selectedLayer.locked || busy}
                        value={(selectedLayer as TextLayer).align}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, { align: e.target.value }, '修改文字对齐')
                        }
                      >
                        <option value="left">左对齐</option>
                        <option value="center">居中</option>
                        <option value="right">右对齐</option>
                      </select>
                    </div>
                  </div>
                  <div className="field-grid-2">
                    <div className="field">
                      <label>胶囊背景色</label>
                      <input
                        type="text"
                        placeholder="留空透明，如 #231610"
                        disabled={selectedLayer.locked || busy}
                        value={(selectedLayer as TextLayer).backgroundColor || ''}
                        onChange={(e) =>
                          onUpdateLayer(
                            selectedLayer.id,
                            { backgroundColor: e.target.value || undefined },
                            '修改文字底板',
                          )
                        }
                      />
                    </div>
                    <div className="field">
                      <label>圆角 (px)</label>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        disabled={selectedLayer.locked || busy}
                        value={(selectedLayer as TextLayer).backgroundRadius ?? 12}
                        onChange={(e) =>
                          onUpdateLayer(
                            selectedLayer.id,
                            { backgroundRadius: Number(e.target.value) || 0 },
                            '调整文字底板圆角',
                          )
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Image Layer Filters */}
              {selectedLayer.type === 'image' && (
                <div className="section-box">
                  <div className="section-title">图片图层调色</div>
                  <div className="field">
                    <label>
                      <span>亮度</span>
                      <span>{Math.round((selectedLayer as ImageLayer).filters.brightness * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0.4}
                      max={1.8}
                      step={0.05}
                      disabled={selectedLayer.locked || busy}
                      value={(selectedLayer as ImageLayer).filters.brightness}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { filters: { brightness: parseFloat(e.target.value) } },
                          '调整图层亮度',
                        )
                      }
                    />
                  </div>
                  <div className="field">
                    <label>
                      <span>饱和度</span>
                      <span>{Math.round((selectedLayer as ImageLayer).filters.saturation * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.05}
                      disabled={selectedLayer.locked || busy}
                      value={(selectedLayer as ImageLayer).filters.saturation}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { filters: { saturation: parseFloat(e.target.value) } },
                          '调整图层饱和度',
                        )
                      }
                    />
                  </div>
                  <div className="field">
                    <label>
                      <span>圆角裁切</span>
                      <span>{(selectedLayer as ImageLayer).borderRadius}px</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={120}
                      step={2}
                      disabled={selectedLayer.locked || busy}
                      value={(selectedLayer as ImageLayer).borderRadius}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { borderRadius: parseInt(e.target.value, 10) },
                          '调整图层圆角',
                        )
                      }
                    />
                  </div>
                </div>
              )}

              {/* Shape Layer Properties */}
              {selectedLayer.type === 'shape' && (
                <div className="section-box">
                  <div className="section-title">图形样式</div>
                  <div className="field-grid-2">
                    <div className="field">
                      <label>填充色</label>
                      <input
                        type="color"
                        disabled={selectedLayer.locked || busy}
                        value={(selectedLayer as ShapeLayer).fill}
                        onChange={(e) =>
                          onUpdateLayer(selectedLayer.id, { fill: e.target.value }, '修改图形填充色')
                        }
                      />
                    </div>
                    <div className="field">
                      <label>圆角 (px)</label>
                      <input
                        type="number"
                        min={0}
                        max={200}
                        disabled={selectedLayer.locked || busy}
                        value={(selectedLayer as ShapeLayer).borderRadius}
                        onChange={(e) =>
                          onUpdateLayer(
                            selectedLayer.id,
                            { borderRadius: Number(e.target.value) || 0 },
                            '调整图形圆角',
                          )
                        }
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: REVISION HISTORY */}
      {tab === 'history' && (
        <div className="panel-body">
          <div style={{ fontSize: 10.5, color: 'var(--text-tertiary)' }}>
            每次人工或 AI 修改都会自动生成不可变快照，可随时对比像素差异或一键无损回滚。
          </div>
          {revisionsNewestFirst.map((rev) => {
            const isCurrent = rev.id === project.activeRevisionId;
            return (
              <div
                key={rev.id}
                className={`section-box ${isCurrent ? 'selected' : ''}`}
                style={isCurrent ? { borderColor: 'var(--accent)' } : undefined}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 11.5 }}>
                    #{rev.index} {rev.label}
                  </strong>
                  <span
                    style={{
                      fontSize: 9.5,
                      padding: '1px 5px',
                      borderRadius: 4,
                      background:
                        rev.actor === 'agent' ? 'var(--accent-soft)' : 'rgba(148,163,184,0.16)',
                      color: rev.actor === 'agent' ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {rev.actor === 'agent' ? '🤖 AI' : rev.actor === 'user' ? '👤 手动' : '系统'}
                  </span>
                </div>
                <div className="item-sub" style={{ whiteSpace: 'normal' }}>
                  {rev.summary}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="item-sub">
                    {rev.changedPercent !== undefined ? `改动 ${rev.changedPercent}%` : '基准版本'}
                    {rev.lockedPixelsProtected ? ` · 保护 ${rev.lockedPixelsProtected}px` : ''}
                  </span>
                  {!isCurrent && (
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className="icon-btn"
                        style={{ height: 22, fontSize: 10, padding: '0 6px' }}
                        onClick={() => onCompareRevision(rev.id)}
                      >
                        <GitCompare size={11} /> 对比
                      </button>
                      <button
                        className="icon-btn"
                        style={{ height: 22, fontSize: 10, padding: '0 6px' }}
                        disabled={busy}
                        onClick={() => onRestoreRevision(rev.id)}
                      >
                        <RotateCcw size={11} /> 恢复
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: AGENT COLLABORATION BRIDGE */}
      {tab === 'ai' && (
        <div className="panel-body">
          <div className="section-box">
            <div className="section-title">与 AI 设计师精准协同</div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              直接把当前选中的图层、局部选区坐标和锁定区约束发送给对话中的 Agent，让它只修改你指定的局部，绝不动其他区域。
            </div>
            <div
              style={{
                padding: 8,
                borderRadius: 6,
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-primary)',
                fontSize: 10.5,
                color: 'var(--text-secondary)',
              }}
            >
              <div>工程: {project.name} ({project.id})</div>
              <div>目标图层: {selectedLayer ? `${selectedLayer.name} (${selectedLayer.id})` : '未选中'}</div>
              <div>
                局部选区: {roi ? `(${roi.x}, ${roi.y}) ${roi.width}×${roi.height}px` : '未框选（可在顶栏点选区工具框选）'}
              </div>
              <div>生效锁定区: {project.lockZones.filter((z) => z.enabled).length} 个</div>
            </div>

            <div className="field">
              <label>给 AI 的局部修改指令</label>
              <textarea
                rows={4}
                placeholder={
                  roi
                    ? '例如：把选中区域的背景光影改成更通透的冷蓝晨光风格，保持锁定区商品瓶身 100% 不变'
                    : '例如：把主标题改成「春季新品首发」，字号加大到 46 并居中对齐'
                }
                value={aiInstruction}
                onChange={(e) => setAiInstruction(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {canSendMessage ? (
                <button
                  className="icon-btn primary"
                  disabled={!aiInstruction.trim()}
                  onClick={() => {
                    onSendPromptToAi(aiInstruction.trim());
                    setAiInstruction('');
                  }}
                >
                  <Send size={12} /> 发送给对话中的 AI 执行
                </button>
              ) : (
                <div style={{ fontSize: 10.5, color: 'var(--text-tertiary)' }}>
                  提示：当前处于全局视图，无绑定对话；在对话侧栏打开「LayerCraft 画布」即可一键发送指令给 AI。
                </div>
              )}
              {canUpdateContext && (
                <button className="icon-btn" onClick={onAttachContextToChat}>
                  <Paperclip size={12} /> 附加当前选区与图层到下一条消息
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
