import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import {
  Layers,
  MousePointer2,
  Crop,
  Lock,
  Grid,
  ZoomIn,
  ZoomOut,
  Plus,
  Download,
  GitCompare,
  Flame,
  Eye,
  ScanSearch,
  RefreshCw,
} from 'lucide-react';
import type {
  AlignPosition,
  CanvasProject,
  DetectedObject,
  DiffMetrics,
  LocalAdjustmentParams,
  ProjectSummary,
  Rect,
  TemplateKind,
} from '../shared/types';
import { CanvasStage, type CompareMode, type EditorTool } from './components/CanvasStage';
import { LeftSidebar } from './components/LeftSidebar';
import { RightInspector } from './components/RightInspector';

const TEMPLATES: Array<{ kind: TemplateKind; title: string; desc: string; size: string }> = [
  {
    kind: 'ecommerce_hero',
    title: '电商主图',
    desc: '商品主体独立分层 + 锁定保护区 + 促销角标与价格胶囊',
    size: '800 × 800',
  },
  {
    kind: 'event_poster',
    title: '活动海报',
    desc: '深色科技主视觉 + 多级可编辑标题 + 底部信息卡片',
    size: '900 × 1200',
  },
  {
    kind: 'social_cover',
    title: '社媒 / 小红书封面',
    desc: '高点击率大字标题 + 爆款贴纸标签 + 卡片内容区',
    size: '900 × 1200',
  },
  {
    kind: 'ad_banner',
    title: '广告信息流横幅',
    desc: '左文右图布局 + 右侧展示区锁定 + CTA 按钮',
    size: '1200 × 628',
  },
  {
    kind: 'blank',
    title: '空白自定义画布',
    desc: '从零导入图片、构建图层与锁定区域',
    size: '1024 × 1024',
  },
];

function extractStructured<T>(result: unknown): T | null {
  if (!result || typeof result !== 'object') return null;
  const r = result as { structuredContent?: T; isError?: boolean; content?: Array<{ text?: string }> };
  if (r.isError) {
    const msg = r.content?.map((c) => c.text).filter(Boolean).join('\n') || '服务端返回错误';
    throw new Error(msg);
  }
  return r.structuredContent ?? null;
}

export const AppRoot: React.FC = () => {
  const mcpAppRef = useRef<McpApp | null>(null);
  const [connected, setConnected] = useState(false);
  const [canSendMessage, setCanSendMessage] = useState(false);
  const [canUpdateContext, setCanUpdateContext] = useState(false);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<CanvasProject | null>(null);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [hoveredObjectId, setHoveredObjectId] = useState<string | null>(null);
  const [roi, setRoi] = useState<Rect | null>(null);

  const [tool, setTool] = useState<EditorTool>('select');
  const [zoom, setZoom] = useState(0.55);
  const [showGrid, setShowGrid] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(false);
  const [showLocks, setShowLocks] = useState(true);
  const [showObjects, setShowObjects] = useState(true);

  const [compareMode, setCompareMode] = useState<CompareMode>('off');
  const [compareFromRevId, setCompareFromRevId] = useState<string>('');
  const [compareToRevId, setCompareToRevId] = useState<string>('');
  const [compareFromUrl, setCompareFromUrl] = useState<string | null>(null);
  const [compareToUrl, setCompareToUrl] = useState<string | null>(null);
  const [diffHeatmapUrl, setDiffHeatmapUrl] = useState<string | null>(null);
  const [diffMetrics, setDiffMetrics] = useState<DiffMetrics | null>(null);

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTemplate, setNewTemplate] = useState<TemplateKind>('ecommerce_hero');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3400);
  }, []);

  const callTool = useCallback(async <T,>(name: string, args: Record<string, unknown> = {}): Promise<T | null> => {
    const app = mcpAppRef.current;
    if (!app) return null;
    const res = await app.callServerTool({ name, arguments: args });
    return extractStructured<T>(res);
  }, []);

  const loadWorkspace = useCallback(
    async (projectId?: string, autoFit = false) => {
      setBusy(true);
      try {
        const data = await callTool<{
          project: CanvasProject;
          projects: ProjectSummary[];
          assetUrls: Record<string, string>;
          activeSnapshotUrl: string;
        }>('app_load_workspace', projectId ? { projectId } : {});
        if (data?.project) {
          setProject(data.project);
          setProjects(data.projects || []);
          setAssetUrls(data.assetUrls || {});
          setSelectedLayerId((prev) =>
            prev && data.project.layers.some((l) => l.id === prev)
              ? prev
              : data.project.selectedLayerId || data.project.layers[data.project.layers.length - 1]?.id || null,
          );
          if (data.project.activeRoi) setRoi(data.project.activeRoi);
          if (autoFit) {
            const fitZ = Math.min(0.85, Math.max(0.28, 480 / Math.max(data.project.width, data.project.height)));
            setZoom(Number(fitZ.toFixed(2)));
          }
          // Default compare endpoints
          const revs = data.project.revisions;
          if (revs.length > 0) {
            const latest = revs[revs.length - 1].id;
            const prev = revs.length > 1 ? revs[revs.length - 2].id : revs[0].id;
            setCompareToRevId(latest);
            setCompareFromRevId(prev);
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [callTool, showToast],
  );

  const loadComparison = useCallback(
    async (projId: string, fromId: string, toId: string, targetMode: CompareMode) => {
      if (!fromId || !toId) return;
      setBusy(true);
      try {
        const data = await callTool<{
          metrics: DiffMetrics;
          fromUrl: string;
          toUrl: string;
          heatmapUrl: string;
        }>('app_get_diff', { projectId: projId, fromRevId: fromId, toRevId: toId });
        if (data) {
          setDiffMetrics(data.metrics);
          setCompareFromUrl(data.fromUrl);
          setCompareToUrl(data.toUrl);
          setDiffHeatmapUrl(data.heatmapUrl);
          setCompareMode(targetMode);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [callTool, showToast],
  );

  // Connect to Antigravity MCP Apps Host
  useEffect(() => {
    let mounted = true;
    const app = new McpApp({ name: 'LayerCraft', version: '1.0.0' }, {});
    mcpAppRef.current = app;

    app.ontoolinput = () => {
      // Loading indicator already visible
    };

    app.ontoolresult = (result) => {
      if (!mounted) return;
      const sc = result?.structuredContent as
        | { projectId?: string; project?: CanvasProject; initialCompareMode?: CompareMode }
        | undefined;
      const pid = sc?.projectId || sc?.project?.id;
      void loadWorkspace(pid, true).then(() => {
        if (sc?.initialCompareMode && sc.initialCompareMode !== 'off' && sc.project) {
          const revs = sc.project.revisions;
          if (revs.length >= 2) {
            void loadComparison(
              sc.project.id,
              revs[revs.length - 2].id,
              revs[revs.length - 1].id,
              sc.initialCompareMode,
            );
          }
        }
      });
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) applyDocumentTheme(ctx.theme);
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    void (async () => {
      try {
        await app.connect();
        if (!mounted) return;
        setConnected(true);
        const ctx = app.getHostContext();
        if (ctx?.theme) applyDocumentTheme(ctx.theme);
        if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

        const caps = app.getHostCapabilities();
        setCanSendMessage(Boolean(caps?.message));
        setCanUpdateContext(Boolean(caps?.updateModelContext));

        // Initial workspace load if opened directly via entrypoint
        await loadWorkspace(undefined, true);
      } catch (err) {
        if (mounted) {
          showToast(`连接宿主失败: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [loadWorkspace, loadComparison, showToast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'v' || e.key === 'V') setTool('select');
      else if (e.key === 'm' || e.key === 'M') setTool('roi');
      else if (e.key === 'l' || e.key === 'L') setTool('lock');
      else if (e.key === 'Escape') {
        setTool('select');
        if (compareMode !== 'off') setCompareMode('off');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compareMode]);

  const mutateAndReload = useCallback(
    async (toolName: string, args: Record<string, unknown>, successMsg?: string) => {
      if (!project && toolName !== 'create_project') return;
      setBusy(true);
      try {
        await callTool(toolName, args);
        await loadWorkspace((args.projectId as string) || project?.id);
        if (successMsg) showToast(successMsg);
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [callTool, loadWorkspace, project, showToast],
  );

  const handleUploadImage = async (file: File) => {
    if (!project) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const base64Data = String(reader.result || '');
      await mutateAndReload(
        'app_import_image_base64',
        { projectId: project.id, name: file.name.replace(/\.[^.]+$/, ''), base64Data },
        `已导入图片图层「${file.name}」`,
      );
    };
    reader.readAsDataURL(file);
  };

  const handleSendPromptToAi = async (instruction: string) => {
    const app = mcpAppRef.current;
    if (!app || !project) return;
    const sel = project.layers.find((l) => l.id === selectedLayerId);
    const activeLocks = project.lockZones.filter((z) => z.enabled);
    const contextLines = [
      `[LayerCraft 工程指令]`,
      `工程: ${project.name} (projectId=${project.id}, ${project.width}x${project.height})`,
      sel
        ? `当前选中图层: ${sel.name} (layerId=${sel.id}, type=${sel.type}, pos=(${sel.x},${sel.y}) size=${sel.width}x${sel.height})`
        : '当前未指定单一图层',
      roi
        ? `目标局部选区 ROI: x=${roi.x}, y=${roi.y}, width=${roi.width}, height=${roi.height} (请仅修改此区域，严格不要改选区外像素)`
        : '',
      activeLocks.length
        ? `生效锁定区域: ${activeLocks.map((z) => `${z.name}[${z.bounds.x},${z.bounds.y},${z.bounds.width}x${z.bounds.height}]`).join('; ')}`
        : '',
      `\n用户需求: ${instruction}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await app.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: contextLines }],
      });
      showToast('已发送精准局部修改指令给 AI 对话！');
    } catch (err) {
      showToast(`发送失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleAttachContextToChat = async () => {
    const app = mcpAppRef.current;
    if (!app || !project) return;
    const sel = project.layers.find((l) => l.id === selectedLayerId);
    const text = JSON.stringify(
      {
        projectId: project.id,
        projectName: project.name,
        canvasSize: { width: project.width, height: project.height },
        selectedLayer: sel
          ? { id: sel.id, name: sel.name, type: sel.type, x: sel.x, y: sel.y, width: sel.width, height: sel.height }
          : null,
        activeRoi: roi,
        lockZones: project.lockZones.filter((z) => z.enabled).map((z) => ({ name: z.name, bounds: z.bounds })),
      },
      null,
      2,
    );
    try {
      await app.updateModelContext({
        content: [
          {
            type: 'text',
            text,
            _meta: {
              'com.google.antigravity/ui': {
                label: roi
                  ? `LayerCraft 选区 (${roi.width}×${roi.height})`
                  : `LayerCraft: ${sel?.name || project.name}`,
              },
            },
          } as { type: 'text'; text: string },
        ],
      });
      showToast('已将当前工程与选区上下文附加到聊天输入框！');
    } catch (err) {
      showToast(`附加上下文失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  if (!project) {
    return (
      <div
        className="studio-shell"
        style={{ alignItems: 'center', justifyContent: 'center', gap: 10, color: 'var(--text-secondary)' }}
      >
        <Layers size={28} color="#38bdf8" />
        <div>{connected ? '正在加载 LayerCraft 分层画布...' : '正在连接 Antigravity MCP App 宿主...'}</div>
      </div>
    );
  }

  const selectedLayer = project.layers.find((l) => l.id === selectedLayerId) || null;
  const revFromMeta = project.revisions.find((r) => r.id === compareFromRevId);
  const revToMeta = project.revisions.find((r) => r.id === compareToRevId);

  return (
    <div className="studio-shell">
      {/* TOP TOOLBAR */}
      <header className="topbar">
        <div className="topbar-group">
          <span className="brand-pill">
            <Layers size={13} color="#38bdf8" /> LayerCraft
          </span>

          <select
            className="project-select"
            value={project.id}
            onChange={(e) => {
              setCompareMode('off');
              setRoi(null);
              void loadWorkspace(e.target.value, true);
            }}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.width}×{p.height})
              </option>
            ))}
          </select>

          <button className="icon-btn" onClick={() => setShowNewModal(true)} title="新建工程/模板">
            <Plus size={12} /> 新建
          </button>
        </div>

        {/* Mode Tools */}
        <div className="topbar-group">
          <div className="segmented">
            <button
              className={`seg-btn ${tool === 'select' && compareMode === 'off' ? 'active' : ''}`}
              title="选择与精确定位 (V)"
              onClick={() => {
                setCompareMode('off');
                setTool('select');
              }}
            >
              <MousePointer2 size={12} /> 选择
            </button>
            <button
              className={`seg-btn ${tool === 'roi' && compareMode === 'off' ? 'active' : ''}`}
              title="框选局部编辑区 ROI (M)"
              onClick={() => {
                setCompareMode('off');
                setTool('roi');
              }}
            >
              <Crop size={12} /> 局部选区
            </button>
            <button
              className={`seg-btn ${tool === 'lock' && compareMode === 'off' ? 'active-amber' : ''}`}
              title="绘制空间锁定保护区 (L)"
              onClick={() => {
                setCompareMode('off');
                setTool('lock');
              }}
            >
              <Lock size={12} /> 锁定区
            </button>
          </div>

          <div className="segmented">
            <button
              className={`seg-btn ${compareMode === 'split' ? 'active' : ''}`}
              title="修改前后左右滑动对比"
              disabled={project.revisions.length < 1}
              onClick={() => {
                if (compareMode === 'split') {
                  setCompareMode('off');
                } else {
                  const revs = project.revisions;
                  const toId = compareToRevId || revs[revs.length - 1].id;
                  const fromId = compareFromRevId || (revs.length > 1 ? revs[revs.length - 2].id : revs[0].id);
                  setCompareFromRevId(fromId);
                  setCompareToRevId(toId);
                  void loadComparison(project.id, fromId, toId, 'split');
                }
              }}
            >
              <GitCompare size={12} /> 前后对比
            </button>
            <button
              className={`seg-btn ${compareMode === 'diff' ? 'active-rose' : ''}`}
              title="像素差异热力图（验证锁定区 0 漂移）"
              disabled={project.revisions.length < 1}
              onClick={() => {
                if (compareMode === 'diff') {
                  setCompareMode('off');
                } else {
                  const revs = project.revisions;
                  const toId = compareToRevId || revs[revs.length - 1].id;
                  const fromId = compareFromRevId || (revs.length > 1 ? revs[revs.length - 2].id : revs[0].id);
                  setCompareFromRevId(fromId);
                  setCompareToRevId(toId);
                  void loadComparison(project.id, fromId, toId, 'diff');
                }
              }}
            >
              <Flame size={12} /> 差异热力
            </button>
          </div>
        </div>

        {/* View / Zoom / Export */}
        <div className="topbar-group">
          {compareMode !== 'off' && project.revisions.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <select
                className="project-select"
                style={{ maxWidth: 115 }}
                value={compareFromRevId}
                onChange={(e) => {
                  setCompareFromRevId(e.target.value);
                  void loadComparison(project.id, e.target.value, compareToRevId, compareMode);
                }}
              >
                {project.revisions.map((r) => (
                  <option key={r.id} value={r.id}>
                    前: #{r.index} {r.label}
                  </option>
                ))}
              </select>
              <select
                className="project-select"
                style={{ maxWidth: 115 }}
                value={compareToRevId}
                onChange={(e) => {
                  setCompareToRevId(e.target.value);
                  void loadComparison(project.id, compareFromRevId, e.target.value, compareMode);
                }}
              >
                {project.revisions.map((r) => (
                  <option key={r.id} value={r.id}>
                    后: #{r.index} {r.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            className={`icon-btn compact ${showGrid ? 'primary' : ''}`}
            title="显示网格与安全区 / 开启对齐吸附"
            onClick={() => {
              setShowGrid((g) => !g);
              setSnapToGrid((s) => !s);
            }}
          >
            <Grid size={12} />
          </button>
          <button
            className={`icon-btn compact ${showLocks ? 'amber' : ''}`}
            title="显示/隐藏锁定区覆盖层"
            onClick={() => setShowLocks((v) => !v)}
          >
            <Eye size={12} />
          </button>
          <button
            className={`icon-btn compact ${showObjects ? 'emerald' : ''}`}
            title="显示/隐藏对象识别框"
            onClick={() => setShowObjects((v) => !v)}
          >
            <ScanSearch size={12} />
          </button>
          <button
            className="icon-btn compact"
            title="缩小画布"
            onClick={() => setZoom((z) => Math.max(0.2, Number((z - 0.1).toFixed(2))))}
          >
            <ZoomOut size={12} />
          </button>
          <span style={{ fontSize: 11, minWidth: 36, textAlign: 'center', color: 'var(--text-secondary)' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            className="icon-btn compact"
            title="放大画布"
            onClick={() => setZoom((z) => Math.min(2, Number((z + 0.1).toFixed(2))))}
          >
            <ZoomIn size={12} />
          </button>
          <button
            className="icon-btn compact"
            title="刷新同步"
            disabled={busy}
            onClick={() => void loadWorkspace(project.id)}
          >
            <RefreshCw size={12} />
          </button>
          <button
            className="icon-btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await callTool<{ outputPath: string; width: number; height: number }>(
                  'export_image',
                  { projectId: project.id, format: 'png' },
                );
                if (res?.outputPath) {
                  showToast(`✅ 成品已导出至: ${res.outputPath}`);
                }
              } catch (err) {
                showToast(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Download size={12} /> 导出 PNG
          </button>
        </div>
      </header>

      {/* 3-COLUMN STUDIO */}
      <div className="workspace-grid">
        <LeftSidebar
          project={project}
          selectedLayerId={selectedLayerId}
          busy={busy}
          onSelectLayer={(id) => {
            setSelectedLayerId(id);
            setCompareMode('off');
          }}
          onToggleVisibility={(id, visible) =>
            void mutateAndReload('update_layer', {
              projectId: project.id,
              layerId: id,
              visible,
              commitLabel: visible ? '显示图层' : '隐藏图层',
            })
          }
          onToggleLock={(id, locked) =>
            void mutateAndReload(
              'update_layer',
              {
                projectId: project.id,
                layerId: id,
                locked,
                commitLabel: locked ? '锁定图层' : '解锁图层',
              },
              locked ? '图层已锁定，AI 与拖拽无法误改' : '图层已解锁',
            )
          }
          onReorderLayer={(id, direction) =>
            void mutateAndReload('reorder_layer', { projectId: project.id, layerId: id, direction })
          }
          onDuplicateLayer={(id) =>
            void mutateAndReload('duplicate_layer', { projectId: project.id, layerId: id }, '已复制独立图层')
          }
          onDeleteLayer={(id) =>
            void mutateAndReload('delete_layer', { projectId: project.id, layerId: id }, '已删除图层')
          }
          onAddText={() =>
            void mutateAndReload(
              'add_text_layer',
              {
                projectId: project.id,
                text: '双击编辑文字内容',
                fontSize: 40,
                color: '#ffffff',
                backgroundColor: '#0f172a',
              },
              '已添加可编辑文字图层',
            )
          }
          onAddShape={() =>
            void mutateAndReload(
              'add_shape_layer',
              {
                projectId: project.id,
                name: '促销标签底板',
                shapeKind: 'badge',
                width: 200,
                height: 54,
                fill: '#0ea5e9',
                gradientTo: '#6366f1',
              },
              '已添加图形图层',
            )
          }
          onUploadImage={(f) => void handleUploadImage(f)}
          onDetectObjects={() =>
            void mutateAndReload(
              'detect_objects',
              {
                projectId: project.id,
                layerId: selectedLayer?.type === 'image' ? selectedLayer.id : undefined,
              },
              '对象识别完成！已在画布标出绿色边界框',
            )
          }
          onHoverObject={setHoveredObjectId}
          onExtractObject={(obj: DetectedObject) =>
            void mutateAndReload(
              'extract_object_to_layer',
              { projectId: project.id, objectId: obj.id, healSourceBackground: true },
              `已将「${obj.label}」提取为独立透明图层！`,
            )
          }
          onLockObject={(obj: DetectedObject) =>
            void mutateAndReload(
              'add_lock_zone',
              {
                projectId: project.id,
                name: `锁定: ${obj.label}`,
                bounds: obj.bbox,
                sourceObjectId: obj.id,
              },
              `已为「${obj.label}」创建像素级锁定保护区`,
            )
          }
          onSelectObjectAsRoi={(bbox) => {
            setCompareMode('off');
            setRoi(bbox);
            showToast('已将该对象设为局部编辑选区 (ROI)');
          }}
          onToggleLockZone={(id) =>
            void mutateAndReload('toggle_lock_zone', { projectId: project.id, lockZoneId: id })
          }
          onRemoveLockZone={(id) =>
            void mutateAndReload('remove_lock_zone', { projectId: project.id, lockZoneId: id }, '已移除锁定区')
          }
          onStartDrawLock={() => {
            setCompareMode('off');
            setTool('lock');
            showToast('请在画布上拖拽框选要保护的区域');
          }}
        />

        <CanvasStage
          project={project}
          assetUrls={assetUrls}
          tool={tool}
          zoom={zoom}
          showGrid={showGrid}
          showLocks={showLocks}
          showObjects={showObjects}
          snapToGrid={snapToGrid}
          selectedLayerId={selectedLayerId}
          hoveredObjectId={hoveredObjectId}
          roi={roi}
          compareMode={compareMode}
          compareFromUrl={compareFromUrl}
          compareToUrl={compareToUrl}
          diffHeatmapUrl={diffHeatmapUrl}
          diffMetrics={diffMetrics}
          compareFromLabel={revFromMeta ? `#${revFromMeta.index} ${revFromMeta.label}` : compareFromRevId}
          compareToLabel={revToMeta ? `#${revToMeta.index} ${revToMeta.label}` : compareToRevId}
          onSelectLayer={setSelectedLayerId}
          onCommitLayerGeometry={(layerId, rect) =>
            void mutateAndReload('update_layer', {
              projectId: project.id,
              layerId,
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
              commitLabel: '拖拽精确定位',
            })
          }
          onCommitInlineText={(layerId, text) =>
            void mutateAndReload(
              'update_layer',
              { projectId: project.id, layerId, text, commitLabel: '画布内修改文字' },
              '文字已保存',
            )
          }
          onChangeRoi={(newRoi) => {
            setRoi(newRoi);
            setTool('select');
            if (newRoi) showToast(`已框选局部编辑区 ${newRoi.width}×${newRoi.height}px`);
          }}
          onCreateLockZone={(bounds) => {
            setTool('select');
            void mutateAndReload(
              'add_lock_zone',
              {
                projectId: project.id,
                name: `锁定区 #${project.lockZones.length + 1}`,
                bounds,
              },
              '已新增锁定保护区，后续编辑绝不篡改此区域！',
            );
          }}
        />

        <RightInspector
          project={project}
          selectedLayer={selectedLayer}
          roi={roi}
          busy={busy}
          canSendMessage={canSendMessage}
          canUpdateContext={canUpdateContext}
          onUpdateLayer={(layerId, patch, label) =>
            void mutateAndReload('update_layer', {
              projectId: project.id,
              layerId,
              ...patch,
              commitLabel: label,
            })
          }
          onAlignLayer={(layerId, position: AlignPosition) =>
            void mutateAndReload(
              'align_layer',
              { projectId: project.id, layerId, position },
              `已精确定位至 ${position}`,
            )
          }
          onApplyLocalAdjustment={(params: LocalAdjustmentParams) => {
            if (!roi) return;
            const imgLayerId =
              selectedLayer?.type === 'image'
                ? selectedLayer.id
                : [...project.layers].reverse().find((l) => l.type === 'image' && l.visible)?.id;
            void mutateAndReload(
              'apply_local_adjustment',
              {
                projectId: project.id,
                layerId: imgLayerId,
                roi,
                ...params,
                label: '局部调色调整',
              },
              '✅ 已在选区内应用局部调色（锁定区域 0 像素变动）！可点「前后对比」查看',
            );
          }}
          onConvertRoiToLock={(r) => {
            void mutateAndReload(
              'add_lock_zone',
              {
                projectId: project.id,
                name: `锁定区 #${project.lockZones.length + 1}`,
                bounds: r,
              },
              '已将当前选区转为锁定保护区',
            );
            setRoi(null);
          }}
          onClearRoi={() => setRoi(null)}
          onCompareRevision={(fromRevId) => {
            const toId = project.activeRevisionId;
            setCompareFromRevId(fromRevId);
            setCompareToRevId(toId);
            void loadComparison(project.id, fromRevId, toId, 'split');
          }}
          onRestoreRevision={(revId) =>
            void mutateAndReload(
              'restore_revision',
              { projectId: project.id, revId },
              '已无损恢复到历史版本',
            )
          }
          onSendPromptToAi={(txt) => void handleSendPromptToAi(txt)}
          onAttachContextToChat={() => void handleAttachContextToChat()}
        />
      </div>

      {/* NEW PROJECT TEMPLATE MODAL */}
      {showNewModal && (
        <div className="modal-backdrop" onClick={() => setShowNewModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 14 }}>新建 AI 原生分层工程</strong>
              <button className="mini-btn" onClick={() => setShowNewModal(false)}>
                ✕
              </button>
            </div>
            <div className="field">
              <label>工程名称（可选）</label>
              <input
                type="text"
                placeholder="例如：春季新品主图 / 618 活动海报"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="template-grid">
              {TEMPLATES.map((t) => (
                <button
                  key={t.kind}
                  className={`template-tile ${newTemplate === t.kind ? 'active' : ''}`}
                  onClick={() => setNewTemplate(t.kind)}
                >
                  <div style={{ fontWeight: 700, marginBottom: 3 }}>
                    {t.title} <span style={{ fontWeight: 400, opacity: 0.7 }}>({t.size})</span>
                  </div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>{t.desc}</div>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="icon-btn" onClick={() => setShowNewModal(false)}>
                取消
              </button>
              <button
                className="icon-btn primary"
                disabled={busy}
                onClick={async () => {
                  setShowNewModal(false);
                  setBusy(true);
                  try {
                    const created = await callTool<{ projectId: string }>('create_project', {
                      name: newName.trim() || undefined,
                      template: newTemplate,
                    });
                    setNewName('');
                    setRoi(null);
                    setCompareMode('off');
                    await loadWorkspace(created?.projectId, true);
                    showToast('已创建新分层工程！');
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : String(err));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                创建并打开画布
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  );
};
