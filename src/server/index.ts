import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { ProjectStore } from './store.js';
import type { CanvasProject, ImageLayer, Layer } from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_URI = 'ui://layercraft/editor.html';
const APP_MIME = 'text/html;profile=mcp-app';

function parseArg(flag: string): string | undefined {
  const prefix = `${flag}=`;
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a.startsWith(prefix)) return a.slice(prefix.length);
    if (a === flag && process.argv[i + 1]) return process.argv[i + 1];
  }
  return undefined;
}

const DATA_DIR =
  parseArg('--data_dir') ||
  process.env.LAYERCRAFT_DATA_DIR ||
  path.join(os.homedir(), '.gemini', 'config', 'plugins', 'layercraft', 'data');

const APP_HTML_PATH =
  parseArg('--app_html') ||
  process.env.LAYERCRAFT_APP_HTML ||
  path.resolve(__dirname, '../app/index.html');

const store = new ProjectStore(DATA_DIR);

const PANE_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      {
        type: 'aux_pane',
        title: 'LayerCraft 画布',
        hideFloatingComposer: true,
      },
      {
        type: 'global',
        title: 'LayerCraft 编辑器',
      },
    ],
  },
};

const INLINE_META = {
  ui: { resourceUri: APP_URI },
};

const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

const RectSchema = z.object({
  x: z.number().describe('左上角 X 像素坐标'),
  y: z.number().describe('左上角 Y 像素坐标'),
  width: z.number().positive().describe('宽度（像素）'),
  height: z.number().positive().describe('高度（像素）'),
});

function summarizeProjectText(project: CanvasProject, extraLine?: string): string {
  const lockedLayers = project.layers.filter((l) => l.locked).map((l) => `${l.name}(${l.id})`);
  const activeLocks = project.lockZones
    .filter((z) => z.enabled)
    .map((z) => `${z.name}[${z.bounds.x},${z.bounds.y},${z.bounds.width}x${z.bounds.height}]`);
  const layersBrief = project.layers
    .map(
      (l, idx) =>
        `  ${idx + 1}. [${l.type.toUpperCase()}] ${l.name} (id=${l.id}) pos=(${l.x},${l.y}) size=${l.width}x${l.height}${l.locked ? ' 🔒LOCKED' : ''}${!l.visible ? ' (hidden)' : ''}`,
    )
    .join('\n');

  const latestSnap = project.activeRevisionId
    ? store.snapshotPngPath(project.id, project.activeRevisionId)
    : '';

  return [
    extraLine ? `${extraLine}\n` : '',
    `工程: ${project.name} (id=${project.id}, ${project.width}x${project.height}, 模板=${project.template})`,
    `当前版本: ${project.activeRevisionId} (共 ${project.revisions.length} 个快照)`,
    latestSnap ? `最新渲染图路径: ${latestSnap}` : '',
    `图层列表 (底 → 顶, 共 ${project.layers.length} 层):\n${layersBrief || '  (空画布)'}`,
    `锁定图层: ${lockedLayers.length ? lockedLayers.join(', ') : '无'}`,
    `空间锁定区域 (Lock Zones): ${activeLocks.length ? activeLocks.join('; ') : '无'}`,
    `已识别对象: ${project.objects.length} 个`,
  ]
    .filter(Boolean)
    .join('\n');
}

async function buildEditorStructuredPayload(project: CanvasProject) {
  const projects = await store.listProjects();
  return {
    projectId: project.id,
    activeRevisionId: project.activeRevisionId,
    project,
    projects,
    latestSnapshotPath: project.activeRevisionId
      ? store.snapshotPngPath(project.id, project.activeRevisionId)
      : undefined,
  };
}

function makeToolError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `操作失败: ${message}` }],
  };
}

async function loadAppHtml(): Promise<string> {
  try {
    return await fs.readFile(APP_HTML_PATH, 'utf-8');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `<!doctype html><html><body style="font-family:system-ui;padding:24px;background:#0f172a;color:#e2e8f0">
      <h2>LayerCraft UI 尚未构建</h2>
      <p>找不到前端产物: <code>${APP_HTML_PATH}</code></p>
      <pre>${msg}</pre>
    </body></html>`;
  }
}

const server = new McpServer(
  {
    name: 'layercraft',
    version: '1.0.0',
  },
  {
    capabilities: {
      resources: {},
      tools: {},
    },
  },
);

// ==================== UI RESOURCE ====================

server.registerResource(
  'LayerCraft Editor App',
  APP_URI,
  {
    description: 'LayerCraft AI-Native Layered Image Editor Interactive Canvas UI',
    mimeType: APP_MIME,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = await loadAppHtml();
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  },
);

// ==================== MODEL + UI ENTRYPOINT TOOLS ====================

server.registerTool(
  'open_editor',
  {
    title: '打开 LayerCraft 图片编辑器',
    description:
      '在侧栏或全屏打开 AI 原生分层图片编辑器，并同步展示指定工程（不传 projectId 时打开最近工程或默认电商主图示例）。修改工程后再次调用此工具可实时刷新编辑器视图。',
    inputSchema: {
      projectId: z.string().optional().describe('要打开的工程 ID（可选）'),
      compareMode: z
        .enum(['off', 'split', 'diff'])
        .optional()
        .describe('打开时切换修改前后对比模式: off | split(滑动对比) | diff(像素变更热力图)'),
    },
    _meta: PANE_META,
  },
  async ({ projectId, compareMode }) => {
    try {
      const project = projectId
        ? await store.getProject(projectId)
        : await store.ensureDefaultProject();
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(project, '已在 LayerCraft 编辑器中打开工程。'),
          },
        ],
        structuredContent: {
          ...payload,
          initialCompareMode: compareMode || 'off',
        },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'list_projects',
  {
    title: '列出所有图片工程',
    description: '列出 LayerCraft 本地保存的所有分层图片工程摘要。',
    inputSchema: {},
  },
  async () => {
    try {
      const projects = await store.listProjects();
      const lines = projects.map(
        (p) =>
          `- ${p.name} (id=${p.id}, ${p.width}x${p.height}, ${p.layerCount}图层, ${p.lockZoneCount}锁定区, ${p.revisionCount}版本)`,
      );
      return {
        content: [
          {
            type: 'text',
            text: projects.length
              ? `共找到 ${projects.length} 个 LayerCraft 工程:\n${lines.join('\n')}`
              : '暂无工程，可调用 create_project 创建新工程。',
          },
        ],
        structuredContent: { projects },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'create_project',
  {
    title: '新建分层图片工程',
    description:
      '创建一个新的 AI 原生分层图片工程，支持电商主图(ecommerce_hero)、活动海报(event_poster)、小红书/社媒封面(social_cover)、广告横幅(ad_banner)与空白画布(blank)。',
    inputSchema: {
      name: z.string().optional().describe('工程名称'),
      template: z
        .enum(['blank', 'ecommerce_hero', 'event_poster', 'social_cover', 'ad_banner'])
        .optional()
        .describe('预设模板类型'),
      width: z.number().int().min(128).max(4096).optional().describe('画布宽度（像素）'),
      height: z.number().int().min(128).max(4096).optional().describe('画布高度（像素）'),
    },
    _meta: PANE_META,
  },
  async ({ name, template, width, height }) => {
    try {
      const project = await store.createProject({
        name,
        template: template || 'ecommerce_hero',
        width,
        height,
        actor: 'agent',
      });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(project, '已创建新的 LayerCraft 分层工程！'),
          },
        ],
        structuredContent: payload,
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'get_project',
  {
    title: '获取工程完整状态',
    description:
      '获取指定工程的所有图层、精确坐标、可编辑文字属性、已识别对象、锁定区域和历史快照列表，以及最新渲染 PNG 的本地路径（可用 read_file 查看视觉效果）。',
    inputSchema: {
      projectId: z.string().optional().describe('工程 ID（省略时返回最近活跃工程）'),
    },
  },
  async ({ projectId }) => {
    try {
      const project = projectId
        ? await store.getProject(projectId)
        : await store.ensureDefaultProject();
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [{ type: 'text', text: summarizeProjectText(project) }],
        structuredContent: payload,
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

// ==================== INDEPENDENT LAYERS ====================

server.registerTool(
  'add_image_layer',
  {
    title: '添加独立图片图层',
    description:
      '将本地图片文件（如 AI 生成的商品图、背景图或素材）导入为工程中的一个独立图片图层，可精确指定位置和尺寸。',
    inputSchema: {
      projectId: z.string().describe('工程 ID'),
      name: z.string().describe('图层名称'),
      imagePath: z.string().describe('本地图片文件绝对路径'),
      x: z.number().optional().describe('X 坐标'),
      y: z.number().optional().describe('Y 坐标'),
      width: z.number().positive().optional().describe('目标宽度'),
      height: z.number().positive().optional().describe('目标高度'),
      fit: z.enum(['cover', 'contain', 'fill']).optional().describe('缩放适配方式'),
    },
    _meta: INLINE_META,
  },
  async (args) => {
    try {
      const { project, layer, snapshotPngPath } = await store.addImageLayer({
        ...args,
        actor: 'agent',
      });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(
              project,
              `已添加图片图层「${layer.name}」(id=${layer.id})，渲染快照: ${snapshotPngPath}`,
            ),
          },
        ],
        structuredContent: { ...payload, changedLayerId: layer.id },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'add_text_layer',
  {
    title: '添加可编辑文字图层',
    description:
      '添加一个非破坏性可编辑文字图层（支持中英文字体、字号、字重、颜色、描边、胶囊背景色和精确定位），避免 AI 直接把文字渲染成模糊像素。',
    inputSchema: {
      projectId: z.string().describe('工程 ID'),
      name: z.string().optional().describe('图层名称'),
      text: z.string().describe('文字内容（支持 \\n 换行）'),
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      fontSize: z.number().min(8).max(320).optional(),
      fontWeight: z.number().min(300).max(900).optional(),
      fontFamily: z.string().optional(),
      color: z.string().optional().describe('十六进制颜色如 #ffffff'),
      align: z.enum(['left', 'center', 'right']).optional(),
      backgroundColor: z.string().optional().describe('可选文字底板/胶囊背景色'),
      backgroundRadius: z.number().min(0).max(200).optional(),
      strokeColor: z.string().optional(),
      strokeWidth: z.number().min(0).max(24).optional(),
    },
    _meta: INLINE_META,
  },
  async (args) => {
    try {
      const { project, layer, snapshotPngPath } = await store.addTextLayer({
        ...args,
        actor: 'agent',
      });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(
              project,
              `已添加可编辑文字图层「${layer.name}」(id=${layer.id})，快照: ${snapshotPngPath}`,
            ),
          },
        ],
        structuredContent: { ...payload, changedLayerId: layer.id },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'add_shape_layer',
  {
    title: '添加图形/角标图层',
    description: '添加矩形、椭圆、促销胶囊徽章或分割线等矢量图形图层。',
    inputSchema: {
      projectId: z.string().describe('工程 ID'),
      name: z.string().optional(),
      shapeKind: z.enum(['rect', 'ellipse', 'badge', 'line']).optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      fill: z.string().optional(),
      gradientTo: z.string().optional(),
      borderRadius: z.number().min(0).max(500).optional(),
      strokeColor: z.string().optional(),
      strokeWidth: z.number().min(0).max(40).optional(),
    },
    _meta: INLINE_META,
  },
  async (args) => {
    try {
      const { project, layer, snapshotPngPath } = await store.addShapeLayer({
        ...args,
        actor: 'agent',
      });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(
              project,
              `已添加图形图层「${layer.name}」(id=${layer.id})，快照: ${snapshotPngPath}`,
            ),
          },
        ],
        structuredContent: { ...payload, changedLayerId: layer.id },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'update_layer',
  {
    title: '精确修改图层属性',
    description:
      '修改指定未锁定图层的任意属性：精确位置尺寸(x,y,width,height,rotation)、不透明度、混合模式、可见性、锁定状态、文字内容与排版、图形配色或图片滤镜。不会影响其他图层。',
    inputSchema: {
      projectId: z.string().describe('工程 ID'),
      layerId: z.string().describe('目标图层 ID'),
      name: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      rotation: z.number().optional(),
      opacity: z.number().min(0).max(1).optional(),
      visible: z.boolean().optional(),
      locked: z.boolean().optional(),
      blendMode: z
        .enum(['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'soft-light'])
        .optional(),
      // Text properties
      text: z.string().optional(),
      fontSize: z.number().min(8).max(320).optional(),
      fontWeight: z.number().min(300).max(900).optional(),
      fontFamily: z.string().optional(),
      color: z.string().optional(),
      align: z.enum(['left', 'center', 'right']).optional(),
      lineHeight: z.number().min(0.8).max(3).optional(),
      letterSpacing: z.number().min(-10).max(40).optional(),
      backgroundColor: z.string().optional(),
      backgroundRadius: z.number().min(0).max(200).optional(),
      strokeColor: z.string().optional(),
      strokeWidth: z.number().min(0).max(24).optional(),
      // Shape properties
      fill: z.string().optional(),
      gradientTo: z.string().optional(),
      borderRadius: z.number().min(0).max(500).optional(),
      // Image filters
      filters: z
        .object({
          brightness: z.number().min(0.2).max(2.5).optional(),
          contrast: z.number().min(0.2).max(2.5).optional(),
          saturation: z.number().min(0).max(3).optional(),
          hue: z.number().min(-180).max(180).optional(),
          blur: z.number().min(0).max(40).optional(),
        })
        .optional(),
      commitLabel: z.string().optional().describe('本次修改的版本备注'),
    },
    _meta: INLINE_META,
  },
  async ({ projectId, layerId, commitLabel, ...patch }) => {
    try {
      const cleanPatch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(patch)) {
        if (v !== undefined) cleanPatch[k] = v;
      }
      const { project, layer, warning, snapshotPngPath } = await store.updateLayer({
        projectId,
        layerId,
        patch: cleanPatch as Partial<Layer>,
        actor: 'agent',
        commitLabel,
      });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(
              project,
              `已更新图层「${layer.name}」${warning ? ` (${warning})` : ''}，快照: ${snapshotPngPath}`,
            ),
          },
        ],
        structuredContent: { ...payload, changedLayerId: layer.id, warning },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'align_layer',
  {
    title: '九宫格精确定位对齐',
    description:
      '将指定图层按九宫格位置（top-left, top-center, top-right, middle-left, center, middle-right, bottom-left, bottom-center, bottom-right）精确对齐到画布安全区或另一个参考图层。',
    inputSchema: {
      projectId: z.string(),
      layerId: z.string(),
      position: z.enum([
        'top-left',
        'top-center',
        'top-right',
        'middle-left',
        'center',
        'middle-right',
        'bottom-left',
        'bottom-center',
        'bottom-right',
      ]),
      margin: z.number().optional().describe('边距（像素，默认使用画布安全边距）'),
      relativeToLayerId: z.string().optional().describe('可选参考图层 ID'),
    },
  },
  async (args) => {
    try {
      const { project, layer, snapshotPngPath } = await store.alignLayer({
        ...args,
        actor: 'agent',
      });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(
              project,
              `已将图层「${layer.name}」精确定位至 (${layer.x}, ${layer.y}) [${args.position}]，快照: ${snapshotPngPath}`,
            ),
          },
        ],
        structuredContent: { ...payload, changedLayerId: layer.id },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'reorder_layer',
  {
    title: '调整图层上下顺序',
    description: '调整图层在画布中的 Z 轴叠放顺序（上移、下移、置顶、置底或精确索引）。',
    inputSchema: {
      projectId: z.string(),
      layerId: z.string(),
      direction: z.enum(['up', 'down', 'top', 'bottom']).optional(),
      targetIndex: z.number().int().min(0).optional(),
    },
  },
  async (args) => {
    try {
      const { project, snapshotPngPath } = await store.reorderLayer({ ...args, actor: 'agent' });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(project, `已调整图层顺序，快照: ${snapshotPngPath}`),
          },
        ],
        structuredContent: payload,
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'duplicate_layer',
  {
    title: '复制图层',
    description: '将指定图层复制一份为新的独立图层。',
    inputSchema: {
      projectId: z.string(),
      layerId: z.string(),
    },
  },
  async (args) => {
    try {
      const { project, layer, snapshotPngPath } = await store.duplicateLayer({
        ...args,
        actor: 'agent',
      });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(
              project,
              `已复制生成独立图层「${layer.name}」(id=${layer.id})，快照: ${snapshotPngPath}`,
            ),
          },
        ],
        structuredContent: { ...payload, changedLayerId: layer.id },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'delete_layer',
  {
    title: '删除图层',
    description: '删除指定未锁定的图层。若图层已锁定会被拒绝。',
    inputSchema: {
      projectId: z.string(),
      layerId: z.string(),
    },
  },
  async (args) => {
    try {
      const { project, snapshotPngPath } = await store.deleteLayer({ ...args, actor: 'agent' });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(project, `已删除图层，快照: ${snapshotPngPath}`),
          },
        ],
        structuredContent: payload,
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

// ==================== OBJECT DETECTION & EXTRACTION ====================

server.registerTool(
  'detect_objects',
  {
    title: '自动识别图片对象',
    description:
      '对指定图片图层执行视觉前景分割与连通对象检测，返回所有检测到的对象边界框、中心点、主色调与面积占比，便于后续提取为独立图层、设置锁定区或发起局部编辑。',
    inputSchema: {
      projectId: z.string(),
      layerId: z.string().optional().describe('目标图片图层 ID（默认选最上层可见图片）'),
      maxObjects: z.number().int().min(1).max(20).optional(),
    },
  },
  async (args) => {
    try {
      const { project, objects } = await store.detectObjects(args);
      const payload = await buildEditorStructuredPayload(project);
      const lines = objects.map(
        (o) =>
          `- ${o.label} (id=${o.id}, 类别=${o.category}, 置信度=${Math.round(o.confidence * 100)}%, 区域=[${o.bbox.x},${o.bbox.y},${o.bbox.width}x${o.bbox.height}], 主色=${o.dominantColor})`,
      );
      return {
        content: [
          {
            type: 'text',
            text: `在工程中识别到 ${objects.length} 个视觉对象:\n${lines.join('\n') || '未检测到显著独立前景对象。'}`,
          },
        ],
        structuredContent: { ...payload, detectedObjects: objects },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'register_objects',
  {
    title: '注册 AI 语义识别对象',
    description:
      '当你通过视觉观察图片识别出语义对象（如商品瓶、模特、Logo、背景道具）后，可调用此工具将其边界框和语义标签注册到工程中，使用户和工具能够精准定位、锁定或提取该对象。',
    inputSchema: {
      projectId: z.string(),
      layerId: z.string(),
      objects: z.array(
        z.object({
          label: z.string().describe('对象语义名称，如 "玻璃香水瓶"'),
          category: z.string().optional(),
          bbox: RectSchema,
          confidence: z.number().min(0).max(1).optional(),
        }),
      ),
    },
  },
  async (args) => {
    try {
      const { project, registered } = await store.registerObjects(args);
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: `已注册 ${registered.length} 个语义对象: ${registered.map((o) => `${o.label}(${o.id})`).join(', ')}`,
          },
        ],
        structuredContent: { ...payload, registeredObjects: registered },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'extract_object_to_layer',
  {
    title: '将识别对象提取为独立图层',
    description:
      '从源图片图层中扣出指定对象（按 objectId 或 bbox），生成独立的透明背景浮动图层，并可自动修补源图层留下的背景空洞（严格尊重锁定区域）。',
    inputSchema: {
      projectId: z.string(),
      objectId: z.string().optional().describe('已识别对象的 ID'),
      layerId: z.string().optional().describe('源图片图层 ID（未传 objectId 时必填）'),
      bbox: RectSchema.optional().describe('自定义提取区域（未传 objectId 时必填）'),
      newLayerName: z.string().optional(),
      healSourceBackground: z.boolean().optional().describe('是否自动平滑修补源图层空洞（默认 true）'),
    },
  },
  async (args) => {
    try {
      const { project, extractedLayer, snapshotPngPath } = await store.extractObjectToLayer({
        ...args,
        actor: 'agent',
      });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(
              project,
              `已成功将对象提取为独立图层「${extractedLayer.name}」(id=${extractedLayer.id})，快照: ${snapshotPngPath}`,
            ),
          },
        ],
        structuredContent: { ...payload, extractedLayerId: extractedLayer.id },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

// ==================== LOCK ZONES ====================

server.registerTool(
  'add_lock_zone',
  {
    title: '添加空间锁定区域',
    description:
      '在画布上创建一个受保护的锁定区域（矩形或椭圆）。所有后续局部编辑、像素替换和调色都会在像素级硬性拦截该区域，确保锁定区域内 0 像素漂移。',
    inputSchema: {
      projectId: z.string(),
      name: z.string().describe('锁定区名称，如 "保护商品主体" 或 "锁定品牌Logo"'),
      bounds: RectSchema,
      shape: z.enum(['rect', 'ellipse']).optional(),
      reason: z.string().optional(),
      color: z.string().optional(),
      sourceObjectId: z.string().optional(),
    },
  },
  async (args) => {
    try {
      const { project, lockZone } = await store.addLockZone({ ...args, actor: 'agent' });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: `已创建锁定区域「${lockZone.name}」(id=${lockZone.id}, ${lockZone.shape}, [${lockZone.bounds.x},${lockZone.bounds.y},${lockZone.bounds.width}x${lockZone.bounds.height}])。后续局部编辑将严格保留该区域像素不被改动。`,
          },
        ],
        structuredContent: { ...payload, lockZone },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'toggle_lock_zone',
  {
    title: '启用/禁用锁定区域',
    description: '切换指定空间锁定区域的生效状态。',
    inputSchema: {
      projectId: z.string(),
      lockZoneId: z.string(),
      enabled: z.boolean().optional(),
    },
  },
  async ({ projectId, lockZoneId, enabled }) => {
    try {
      const project = await store.toggleLockZone(projectId, lockZoneId, enabled);
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [{ type: 'text', text: `已更新锁定区域 ${lockZoneId} 状态。` }],
        structuredContent: payload,
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'remove_lock_zone',
  {
    title: '移除锁定区域',
    description: '删除指定的空间锁定区域。',
    inputSchema: {
      projectId: z.string(),
      lockZoneId: z.string(),
    },
  },
  async ({ projectId, lockZoneId }) => {
    try {
      const project = await store.removeLockZone(projectId, lockZoneId);
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [{ type: 'text', text: `已移除锁定区域 ${lockZoneId}。` }],
        structuredContent: payload,
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

// ==================== LOCAL SCOPED EDITING ====================

server.registerTool(
  'prepare_local_edit',
  {
    title: '准备局部编辑选区 (导出 ROI 与锁定指引)',
    description:
      '裁剪出指定局部编辑选区(ROI)的原图以及带红色选区框与琥珀色锁定区的全图指引，供 AI 图像模型（如 image-generator）仅重绘该局部区域，然后调用 apply_local_edit 精准贴回。',
    inputSchema: {
      projectId: z.string(),
      layerId: z.string().optional(),
      roi: RectSchema,
      paddingPx: z.number().int().min(0).max(128).optional(),
    },
  },
  async (args) => {
    try {
      const res = await store.prepareLocalEdit(args);
      const warn = res.overlappingLocks.length
        ? `\n⚠️ 选区与以下锁定区域重叠（贴回时这些区域内的像素将被自动硬性保护）: ${res.overlappingLocks.map((z) => z.name).join('、')}`
        : '';
      return {
        content: [
          {
            type: 'text',
            text: `局部编辑准备就绪:\n- 目标图层: ${res.targetLayerName} (${res.targetLayerId})\n- ROI 选区: (${res.roi.x}, ${res.roi.y}) ${res.roi.width}x${res.roi.height}\n- 裁剪选区图: ${res.roiImagePath}\n- 标注指引图: ${res.annotatedGuidePath}${warn}\n\n下一步：对裁剪选区图执行局部重绘或编辑后，调用 apply_local_edit 将结果贴回此 ROI。`,
          },
        ],
        structuredContent: res,
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'apply_local_edit',
  {
    title: '应用局部图像替换 (带羽化与锁定区硬保护)',
    description:
      '将局部重绘/编辑后的图片精确贴回目标图层的 ROI 区域内，带平滑羽化过渡，并在像素级硬性拦截所有启用的锁定区域（保证选区外和锁定区 0 像素被篡改）。',
    inputSchema: {
      projectId: z.string(),
      layerId: z.string().optional(),
      roi: RectSchema,
      patchImagePath: z.string().describe('局部编辑后的图片文件绝对路径'),
      featherPx: z.number().min(0).max(64).optional().describe('边缘羽化像素（默认 14）'),
      label: z.string().optional().describe('本次局部编辑的版本名称'),
    },
    _meta: INLINE_META,
  },
  async (args) => {
    try {
      const { project, lockedPixelsProtected, changedPixels, snapshotPngPath } =
        await store.applyLocalEdit({
          ...args,
          actor: 'agent',
        });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(
              project,
              `✅ 局部编辑已应用！实际更新 ${changedPixels} 像素，锁定区域硬性拦截并保护了 ${lockedPixelsProtected} 个像素（0 漂移）。快照: ${snapshotPngPath}`,
            ),
          },
        ],
        structuredContent: { ...payload, lockedPixelsProtected, changedPixels },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'apply_local_adjustment',
  {
    title: '应用局部调色与滤镜 (带锁定区硬保护)',
    description:
      '仅在指定 ROI 选区内实时执行局部亮度、对比度、饱和度、色相偏移、模糊或色调染色，带边缘羽化并严格保护所有锁定区域与选区外像素。',
    inputSchema: {
      projectId: z.string(),
      layerId: z.string().optional(),
      roi: RectSchema,
      brightness: z.number().min(-0.85).max(1.5).optional().describe('亮度偏移 -0.85..1.5'),
      contrast: z.number().min(-0.8).max(1.5).optional().describe('对比度偏移 -0.8..1.5'),
      saturation: z.number().min(-1).max(2).optional().describe('饱和度偏移 -1..2'),
      hueShift: z.number().min(-180).max(180).optional().describe('色相旋转角度 -180..180'),
      blur: z.number().min(0).max(25).optional().describe('局部高斯模糊半径 0..25'),
      tintColor: z.string().optional().describe('局部染色颜色 hex，如 #38bdf8'),
      tintStrength: z.number().min(0).max(1).optional().describe('染色强度 0..1'),
      featherPx: z.number().min(0).max(64).optional().describe('边缘羽化像素（默认 14）'),
      label: z.string().optional(),
    },
    _meta: INLINE_META,
  },
  async ({ projectId, layerId, roi, label, ...params }) => {
    try {
      const { project, lockedPixelsProtected, changedPixels, snapshotPngPath } =
        await store.applyLocalAdjustment({
          projectId,
          layerId,
          roi,
          params,
          label,
          actor: 'agent',
        });
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(
              project,
              `✅ 局部调色已完成！更新 ${changedPixels} 像素，锁定区保护 ${lockedPixelsProtected} 像素。快照: ${snapshotPngPath}`,
            ),
          },
        ],
        structuredContent: { ...payload, lockedPixelsProtected, changedPixels },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

// ==================== BEFORE/AFTER COMPARISON & EXPORT ====================

server.registerTool(
  'compare_revisions',
  {
    title: '修改前后像素级对比',
    description:
      '逐像素对比任意两个历史版本，统计变更面积占比、变更边界框以及锁定区域像素漂移量（验证是否误改锁定内容），并输出差异热力图 PNG 路径。',
    inputSchema: {
      projectId: z.string(),
      fromRevId: z.string().optional().describe('修改前版本 ID（默认上一版本）'),
      toRevId: z.string().optional().describe('修改后版本 ID（默认当前最新版本）'),
    },
  },
  async ({ projectId, fromRevId, toRevId }) => {
    try {
      const { metrics, heatmapPng, fromRevId: fId, toRevId: tId } = await store.compareRevisions(
        projectId,
        fromRevId,
        toRevId,
      );
      const expDir = store.exportsDir(projectId);
      await fs.mkdir(expDir, { recursive: true });
      const heatmapPath = path.join(expDir, `diff_${fId}_vs_${tId}.png`);
      await fs.writeFile(heatmapPath, heatmapPng);

      return {
        content: [
          {
            type: 'text',
            text: [
              `修改前后对比报告 (${fId} → ${tId}):`,
              `- 变更像素: ${metrics.changedPixels.toLocaleString()} / ${metrics.totalPixels.toLocaleString()} (${metrics.changedPercent}%)`,
              `- 锁定区像素漂移: ${metrics.lockedAreaDriftPixels} 像素 ${metrics.lockedAreaDriftPixels === 0 ? '✅ 完全零误改' : '⚠️ 存在重叠变更'}`,
              metrics.changedBBox
                ? `- 变更边界框: (${metrics.changedBBox.x}, ${metrics.changedBBox.y}) ${metrics.changedBBox.width}x${metrics.changedBBox.height}`
                : '- 无像素变化',
              `- 差异热力图路径: ${heatmapPath}`,
            ].join('\n'),
          },
        ],
        structuredContent: { metrics, heatmapPath },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'restore_revision',
  {
    title: '回滚到历史快照',
    description: '将工程无损恢复到指定的历史快照版本（会生成一条新的回滚记录，不会丢失历史）。',
    inputSchema: {
      projectId: z.string(),
      revId: z.string(),
    },
  },
  async ({ projectId, revId }) => {
    try {
      const { project, snapshotPngPath } = await store.restoreRevision(projectId, revId, 'agent');
      const payload = await buildEditorStructuredPayload(project);
      return {
        content: [
          {
            type: 'text',
            text: summarizeProjectText(project, `已回滚至快照 ${revId}，新快照: ${snapshotPngPath}`),
          },
        ],
        structuredContent: payload,
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'export_image',
  {
    title: '导出成品图片',
    description: '将当前工程所有可见图层合成并导出为高清 PNG、JPEG 或 WebP 图片文件。',
    inputSchema: {
      projectId: z.string(),
      format: z.enum(['png', 'jpeg', 'webp']).optional(),
      quality: z.number().int().min(40).max(100).optional(),
      outputPath: z.string().optional(),
    },
  },
  async (args) => {
    try {
      const res = await store.exportProjectImage(args);
      return {
        content: [
          {
            type: 'text',
            text: `✅ 成品已导出: ${res.outputPath} (${res.width}x${res.height}, ${(res.bytes / 1024).toFixed(1)} KB)`,
          },
        ],
        structuredContent: res,
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

// ==================== APP-ONLY TOOLS (UI BINARY & INTERACTIVE PERSISTENCE) ====================

server.registerTool(
  'app_load_workspace',
  {
    title: 'App: Load workspace and render assets',
    description: 'App-only tool to fetch current project state, image layer data URLs, and composite snapshot.',
    inputSchema: {
      projectId: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ projectId }) => {
    try {
      const project = projectId
        ? await store.getProject(projectId)
        : await store.ensureDefaultProject();
      const projects = await store.listProjects();

      const assetUrls: Record<string, string> = {};
      for (const layer of project.layers) {
        if (layer.type === 'image') {
          const aid = (layer as ImageLayer).assetId;
          if (!assetUrls[aid]) {
            assetUrls[aid] = await store.getAssetBase64(project.id, aid, 960);
          }
        }
      }
      const activeSnapshotUrl = project.activeRevisionId
        ? await store.getSnapshotBase64(project.id, project.activeRevisionId, 960)
        : '';

      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: {
          project,
          projects,
          assetUrls,
          activeSnapshotUrl,
          latestSnapshotPath: project.activeRevisionId
            ? store.snapshotPngPath(project.id, project.activeRevisionId)
            : '',
        },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'app_get_snapshot',
  {
    title: 'App: Get revision snapshot image',
    description: 'App-only tool returning base64 PNG for a given revision ID.',
    inputSchema: {
      projectId: z.string(),
      revId: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ projectId, revId }) => {
    try {
      const dataUrl = await store.getSnapshotBase64(projectId, revId, 960);
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { revId, dataUrl },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'app_get_diff',
  {
    title: 'App: Compute visual diff heatmap',
    description: 'App-only tool returning diff metrics + base64 PNG images for before/after comparison.',
    inputSchema: {
      projectId: z.string(),
      fromRevId: z.string(),
      toRevId: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ projectId, fromRevId, toRevId }) => {
    try {
      const { metrics, heatmapPng } = await store.compareRevisions(projectId, fromRevId, toRevId);
      const [fromUrl, toUrl] = await Promise.all([
        store.getSnapshotBase64(projectId, fromRevId, 960),
        store.getSnapshotBase64(projectId, toRevId, 960),
      ]);
      const heatmapUrl = `data:image/png;base64,${heatmapPng.toString('base64')}`;
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { metrics, fromUrl, toUrl, heatmapUrl },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'app_import_image_base64',
  {
    title: 'App: Upload local image from UI',
    description: 'App-only tool allowing users to upload a PNG/JPG/WebP from the editor UI as a new layer.',
    inputSchema: {
      projectId: z.string(),
      name: z.string(),
      base64Data: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ projectId, name, base64Data }) => {
    try {
      const { project, layer } = await store.addImageLayer({
        projectId,
        name,
        base64Data,
        actor: 'user',
      });
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { project, layer },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

server.registerTool(
  'app_delete_project',
  {
    title: 'App: Delete project',
    description: 'App-only tool to remove a project from local storage.',
    inputSchema: {
      projectId: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ projectId }) => {
    try {
      await store.deleteProject(projectId);
      const next = await store.ensureDefaultProject();
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { nextProjectId: next.id },
      };
    } catch (err) {
      return makeToolError(err);
    }
  },
);

async function main() {
  await store.init();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[layercraft] fatal server error:', err);
  process.exit(1);
});
