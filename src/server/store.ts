import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import type {
  AlignPosition,
  CanvasProject,
  DetectedObject,
  DiffMetrics,
  ImageLayer,
  Layer,
  LocalAdjustmentParams,
  LockZone,
  ProjectSummary,
  Rect,
  RevisionSnapshot,
  ShapeLayer,
  TemplateKind,
  TextLayer,
} from '../shared/types.js';
import {
  applyLocalAdjustmentToAsset,
  applyLocalPatchToAsset,
  clamp,
  computeRevisionDiff,
  detectObjectsOnImageLayer,
  extractObjectCutout,
  rectIntersects,
  renderAnnotatedGuide,
  renderProjectComposite,
} from './engine.js';
import { buildTemplateProject } from './templates.js';

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

export class ProjectStore {
  private readonly projectsRoot: string;

  constructor(private readonly dataDir: string) {
    this.projectsRoot = path.join(dataDir, 'projects');
  }

  async init(): Promise<void> {
    await fs.mkdir(this.projectsRoot, { recursive: true });
  }

  private projectDir(projectId: string): string {
    const safe = projectId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safe) throw new Error('Invalid projectId');
    return path.join(this.projectsRoot, safe);
  }

  private projectJsonPath(projectId: string): string {
    return path.join(this.projectDir(projectId), 'project.json');
  }

  private assetPath(projectId: string, assetId: string): string {
    const safe = assetId.replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.projectDir(projectId), 'assets', `${safe}.png`);
  }

  private snapshotJsonPath(projectId: string, revId: string): string {
    const safe = revId.replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.projectDir(projectId), 'snapshots', `${safe}.json`);
  }

  public snapshotPngPath(projectId: string, revId: string): string {
    const safe = revId.replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.projectDir(projectId), 'snapshots', `${safe}.png`);
  }

  public exportsDir(projectId: string): string {
    return path.join(this.projectDir(projectId), 'exports');
  }

  async listProjects(): Promise<ProjectSummary[]> {
    await this.init();
    const entries = await fs.readdir(this.projectsRoot, { withFileTypes: true });
    const list: ProjectSummary[] = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      try {
        const p = await this.getProject(ent.name);
        list.push({
          id: p.id,
          name: p.name,
          template: p.template,
          width: p.width,
          height: p.height,
          layerCount: p.layers.length,
          lockZoneCount: p.lockZones.filter((z) => z.enabled).length,
          revisionCount: p.revisions.length,
          updatedAt: p.updatedAt,
        });
      } catch {
        // skip corrupted dir
      }
    }
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return list;
  }

  async ensureDefaultProject(): Promise<CanvasProject> {
    const list = await this.listProjects();
    if (list.length > 0) {
      return this.getProject(list[0].id);
    }
    return this.createProject({
      name: '电商主图 - 玻色因精华',
      template: 'ecommerce_hero',
      actor: 'system',
    });
  }

  async getProject(projectId: string): Promise<CanvasProject> {
    const raw = await fs.readFile(this.projectJsonPath(projectId), 'utf-8');
    return JSON.parse(raw) as CanvasProject;
  }

  async getAssetBuffer(projectId: string, assetId: string): Promise<Buffer> {
    return fs.readFile(this.assetPath(projectId, assetId));
  }

  async saveAssetBuffer(projectId: string, assetId: string, pngBuffer: Buffer): Promise<void> {
    const dir = path.join(this.projectDir(projectId), 'assets');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(this.assetPath(projectId, assetId), pngBuffer);
  }

  private async saveProjectJson(project: CanvasProject): Promise<void> {
    project.updatedAt = new Date().toISOString();
    await fs.writeFile(this.projectJsonPath(project.id), JSON.stringify(project, null, 2), 'utf-8');
  }

  async commitRevision(
    project: CanvasProject,
    label: string,
    actor: 'user' | 'agent' | 'system',
    summary: string,
    extra?: { lockedPixelsProtected?: number },
  ): Promise<{ project: CanvasProject; revision: RevisionSnapshot; snapshotPngPath: string }> {
    const snapDir = path.join(this.projectDir(project.id), 'snapshots');
    await fs.mkdir(snapDir, { recursive: true });

    const compositePng = await renderProjectComposite(project, (aid) =>
      this.getAssetBuffer(project.id, aid),
    );

    const revIndex = project.revisions.length + 1;
    const revId = `rev_${String(revIndex).padStart(3, '0')}_${crypto.randomBytes(2).toString('hex')}`;

    let changedPercent: number | undefined;
    const prevRev = project.revisions[project.revisions.length - 1];
    if (prevRev) {
      try {
        const prevPng = await fs.readFile(this.snapshotPngPath(project.id, prevRev.id));
        const { metrics } = await computeRevisionDiff(
          prevPng,
          compositePng,
          prevRev.id,
          revId,
          project.lockZones,
        );
        changedPercent = metrics.changedPercent;
      } catch {
        // ignore diff failure on first rev
      }
    }

    const revision: RevisionSnapshot = {
      id: revId,
      index: revIndex,
      label,
      actor,
      timestamp: new Date().toISOString(),
      summary,
      layerCount: project.layers.length,
      lockZoneCount: project.lockZones.filter((z) => z.enabled).length,
      changedPercent,
      lockedPixelsProtected: extra?.lockedPixelsProtected,
    };

    project.revisions.push(revision);
    project.activeRevisionId = revId;

    const pngPath = this.snapshotPngPath(project.id, revId);
    await fs.writeFile(pngPath, compositePng);
    await fs.writeFile(
      this.snapshotJsonPath(project.id, revId),
      JSON.stringify(
        {
          layers: project.layers,
          lockZones: project.lockZones,
          objects: project.objects,
          backgroundColor: project.backgroundColor,
        },
        null,
        2,
      ),
      'utf-8',
    );
    await this.saveProjectJson(project);

    return { project, revision, snapshotPngPath: pngPath };
  }

  async createProject(opts: {
    name?: string;
    template?: TemplateKind;
    width?: number;
    height?: number;
    actor?: 'user' | 'agent' | 'system';
  }): Promise<CanvasProject> {
    await this.init();
    const id = genId('proj');
    const dir = this.projectDir(id);
    await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
    await fs.mkdir(path.join(dir, 'snapshots'), { recursive: true });
    await fs.mkdir(path.join(dir, 'exports'), { recursive: true });

    const built = await buildTemplateProject(
      id,
      opts.name || '',
      opts.template || 'ecommerce_hero',
      opts.width,
      opts.height,
    );

    for (const a of built.assets) {
      await this.saveAssetBuffer(id, a.id, a.buffer);
    }

    const project: CanvasProject = {
      ...built.project,
      revisions: [],
      activeRevisionId: '',
    };

    const { project: committed } = await this.commitRevision(
      project,
      '初始版本',
      opts.actor || 'system',
      `创建工程（模板: ${project.template}, ${project.width}x${project.height}）`,
    );
    return committed;
  }

  async deleteProject(projectId: string): Promise<void> {
    await fs.rm(this.projectDir(projectId), { recursive: true, force: true });
  }

  private assertLayerUnlocked(layer: Layer): void {
    if (layer.locked) {
      throw new Error(
        `图层「${layer.name}」(${layer.id}) 已锁定。请先解锁该图层后再修改，以免误改受保护内容。`,
      );
    }
  }

  private checkLockZoneCollision(bounds: Rect, lockZones: LockZone[], ignoreLockCheck?: boolean): LockZone[] {
    if (ignoreLockCheck) return [];
    return lockZones.filter((z) => z.enabled && rectIntersects(bounds, z.bounds));
  }

  async addImageLayer(opts: {
    projectId: string;
    name: string;
    imagePath?: string;
    base64Data?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    fit?: 'cover' | 'contain' | 'fill';
    actor?: 'user' | 'agent';
  }): Promise<{ project: CanvasProject; layer: ImageLayer; snapshotPngPath: string }> {
    const project = await this.getProject(opts.projectId);
    let rawBuf: Buffer;
    if (opts.imagePath) {
      rawBuf = await fs.readFile(opts.imagePath);
    } else if (opts.base64Data) {
      const cleaned = opts.base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      rawBuf = Buffer.from(cleaned, 'base64');
    } else {
      throw new Error('需要提供 imagePath 或 base64Data。');
    }

    const pngBuf = await sharp(rawBuf).ensureAlpha().png().toBuffer();
    const meta = await sharp(pngBuf).metadata();
    const natW = meta.width || 512;
    const natH = meta.height || 512;

    const scale = Math.min(1, (project.width * 0.85) / natW, (project.height * 0.85) / natH);
    const w = Math.round(opts.width ?? natW * scale);
    const h = Math.round(opts.height ?? natH * scale);
    const x = Math.round(opts.x ?? (project.width - w) / 2);
    const y = Math.round(opts.y ?? (project.height - h) / 2);

    const assetId = genId('asset');
    await this.saveAssetBuffer(project.id, assetId, pngBuf);

    const layer: ImageLayer = {
      id: genId('img'),
      name: opts.name || '导入图片图层',
      type: 'image',
      assetId,
      naturalWidth: natW,
      naturalHeight: natH,
      x,
      y,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: 'normal',
      borderRadius: 0,
      fit: opts.fit || 'contain',
      filters: { brightness: 1, contrast: 1, saturation: 1, hue: 0, blur: 0 },
    };

    project.layers.push(layer);
    project.selectedLayerId = layer.id;

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      `添加图片: ${layer.name}`,
      opts.actor || 'agent',
      `新增独立图片图层「${layer.name}」(${w}x${h})`,
    );
    return { project: saved, layer, snapshotPngPath };
  }

  async addTextLayer(opts: {
    projectId: string;
    name?: string;
    text: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    fontSize?: number;
    fontWeight?: number;
    fontFamily?: string;
    color?: string;
    align?: 'left' | 'center' | 'right';
    backgroundColor?: string;
    backgroundRadius?: number;
    strokeColor?: string;
    strokeWidth?: number;
    actor?: 'user' | 'agent';
  }): Promise<{ project: CanvasProject; layer: TextLayer; snapshotPngPath: string }> {
    const project = await this.getProject(opts.projectId);
    const fontSize = opts.fontSize ?? 42;
    const w = Math.round(opts.width ?? Math.min(project.width - 96, Math.max(240, opts.text.length * fontSize * 0.95)));
    const h = Math.round(opts.height ?? Math.max(64, fontSize * 2.1));
    const x = Math.round(opts.x ?? (project.width - w) / 2);
    const y = Math.round(opts.y ?? project.safeMargin);

    const layer: TextLayer = {
      id: genId('txt'),
      name: opts.name || `文字: ${opts.text.slice(0, 10)}`,
      type: 'text',
      text: opts.text,
      x,
      y,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: 'normal',
      fontFamily: opts.fontFamily || 'PingFang SC',
      fontSize,
      fontWeight: opts.fontWeight ?? 700,
      color: opts.color || '#ffffff',
      align: opts.align || 'center',
      lineHeight: 1.25,
      letterSpacing: 0.5,
      backgroundColor: opts.backgroundColor,
      backgroundRadius: opts.backgroundRadius ?? 16,
      strokeColor: opts.strokeColor,
      strokeWidth: opts.strokeWidth,
    };

    project.layers.push(layer);
    project.selectedLayerId = layer.id;

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      `添加文字: ${layer.text.slice(0, 12)}`,
      opts.actor || 'agent',
      `新增可编辑文字图层「${layer.name}」`,
    );
    return { project: saved, layer, snapshotPngPath };
  }

  async addShapeLayer(opts: {
    projectId: string;
    name?: string;
    shapeKind?: 'rect' | 'ellipse' | 'badge' | 'line';
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    fill?: string;
    gradientTo?: string;
    borderRadius?: number;
    strokeColor?: string;
    strokeWidth?: number;
    actor?: 'user' | 'agent';
  }): Promise<{ project: CanvasProject; layer: ShapeLayer; snapshotPngPath: string }> {
    const project = await this.getProject(opts.projectId);
    const w = Math.round(opts.width ?? 220);
    const h = Math.round(opts.height ?? 80);
    const x = Math.round(opts.x ?? (project.width - w) / 2);
    const y = Math.round(opts.y ?? (project.height - h) / 2);

    const layer: ShapeLayer = {
      id: genId('shp'),
      name: opts.name || '图形元素',
      type: 'shape',
      shapeKind: opts.shapeKind || 'rect',
      x,
      y,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: 'normal',
      fill: opts.fill || '#38bdf8',
      gradientTo: opts.gradientTo,
      borderRadius: opts.borderRadius ?? 16,
      strokeColor: opts.strokeColor,
      strokeWidth: opts.strokeWidth,
    };

    project.layers.push(layer);
    project.selectedLayerId = layer.id;

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      `添加图形: ${layer.name}`,
      opts.actor || 'agent',
      `新增图形图层「${layer.name}」`,
    );
    return { project: saved, layer, snapshotPngPath };
  }

  async updateLayer(opts: {
    projectId: string;
    layerId: string;
    patch: Partial<Layer> & Record<string, unknown>;
    actor?: 'user' | 'agent';
    commitLabel?: string;
    skipSnapshot?: boolean;
  }): Promise<{ project: CanvasProject; layer: Layer; warning?: string; snapshotPngPath?: string }> {
    const project = await this.getProject(opts.projectId);
    const idx = project.layers.findIndex((l) => l.id === opts.layerId);
    if (idx === -1) throw new Error(`找不到图层: ${opts.layerId}`);
    const existing = project.layers[idx];

    // Allow toggling `locked` itself, otherwise enforce lock
    const keys = Object.keys(opts.patch);
    const onlyToggleLockOrVis = keys.every((k) => k === 'locked' || k === 'visible');
    if (!onlyToggleLockOrVis) {
      this.assertLayerUnlocked(existing);
    }

    const updated = { ...existing, ...opts.patch } as Layer;
    if (existing.type === 'image' && opts.patch.filters && typeof opts.patch.filters === 'object') {
      (updated as ImageLayer).filters = {
        ...existing.filters,
        ...(opts.patch.filters as Partial<ImageLayer['filters']>),
      };
    }

    let warning: string | undefined;
    if (opts.actor === 'agent' && !onlyToggleLockOrVis) {
      const overlaps = this.checkLockZoneCollision(
        { x: updated.x, y: updated.y, width: updated.width, height: updated.height },
        project.lockZones,
      );
      if (overlaps.length > 0 && updated.type !== 'image') {
        warning = `注意：图层「${updated.name}」当前位置与锁定区域「${overlaps.map((z) => z.name).join('、')}」有重叠。`;
      }
    }

    project.layers[idx] = updated;

    if (opts.skipSnapshot) {
      await this.saveProjectJson(project);
      return { project, layer: updated, warning };
    }

    const label = opts.commitLabel || `编辑图层: ${updated.name}`;
    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      label,
      opts.actor || 'agent',
      `更新图层「${updated.name}」属性 (${keys.join(', ')})`,
    );
    return { project: saved, layer: updated, warning, snapshotPngPath };
  }

  async alignLayer(opts: {
    projectId: string;
    layerId: string;
    position: AlignPosition;
    margin?: number;
    relativeToLayerId?: string;
    actor?: 'user' | 'agent';
  }): Promise<{ project: CanvasProject; layer: Layer; snapshotPngPath: string }> {
    const project = await this.getProject(opts.projectId);
    const layer = project.layers.find((l) => l.id === opts.layerId);
    if (!layer) throw new Error(`找不到图层: ${opts.layerId}`);
    this.assertLayerUnlocked(layer);

    let ref: Rect = { x: 0, y: 0, width: project.width, height: project.height };
    const margin = opts.margin ?? (opts.relativeToLayerId ? 0 : project.safeMargin);

    if (opts.relativeToLayerId) {
      const target = project.layers.find((l) => l.id === opts.relativeToLayerId);
      if (!target) throw new Error(`找不到参考图层: ${opts.relativeToLayerId}`);
      ref = { x: target.x, y: target.y, width: target.width, height: target.height };
    }

    const [vPos, hPos] =
      opts.position === 'center'
        ? ['middle', 'center']
        : (opts.position.split('-') as [string, string]);

    let x = layer.x;
    let y = layer.y;

    if (hPos === 'left') x = ref.x + margin;
    else if (hPos === 'center') x = ref.x + (ref.width - layer.width) / 2;
    else if (hPos === 'right') x = ref.x + ref.width - layer.width - margin;

    if (vPos === 'top') y = ref.y + margin;
    else if (vPos === 'middle') y = ref.y + (ref.height - layer.height) / 2;
    else if (vPos === 'bottom') y = ref.y + ref.height - layer.height - margin;

    layer.x = Math.round(x);
    layer.y = Math.round(y);

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      `精准对齐: ${layer.name} → ${opts.position}`,
      opts.actor || 'agent',
      `将「${layer.name}」精确定位至 (${layer.x}, ${layer.y}) [${opts.position}]`,
    );
    return { project: saved, layer, snapshotPngPath };
  }

  async reorderLayer(opts: {
    projectId: string;
    layerId: string;
    direction?: 'up' | 'down' | 'top' | 'bottom';
    targetIndex?: number;
    actor?: 'user' | 'agent';
  }): Promise<{ project: CanvasProject; snapshotPngPath: string }> {
    const project = await this.getProject(opts.projectId);
    const idx = project.layers.findIndex((l) => l.id === opts.layerId);
    if (idx === -1) throw new Error(`找不到图层: ${opts.layerId}`);

    const [item] = project.layers.splice(idx, 1);
    let newIdx = idx;
    if (typeof opts.targetIndex === 'number') {
      newIdx = clamp(opts.targetIndex, 0, project.layers.length);
    } else if (opts.direction === 'up') {
      newIdx = Math.min(project.layers.length, idx + 1);
    } else if (opts.direction === 'down') {
      newIdx = Math.max(0, idx - 1);
    } else if (opts.direction === 'top') {
      newIdx = project.layers.length;
    } else if (opts.direction === 'bottom') {
      newIdx = 0;
    }
    project.layers.splice(newIdx, 0, item);

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      `调整图层顺序: ${item.name}`,
      opts.actor || 'agent',
      `移动「${item.name}」到层级 #${newIdx + 1}`,
    );
    return { project: saved, snapshotPngPath };
  }

  async duplicateLayer(opts: {
    projectId: string;
    layerId: string;
    actor?: 'user' | 'agent';
  }): Promise<{ project: CanvasProject; layer: Layer; snapshotPngPath: string }> {
    const project = await this.getProject(opts.projectId);
    const idx = project.layers.findIndex((l) => l.id === opts.layerId);
    if (idx === -1) throw new Error(`找不到图层: ${opts.layerId}`);

    const orig = project.layers[idx];
    const clone = JSON.parse(JSON.stringify(orig)) as Layer;
    clone.id = genId(clone.type === 'image' ? 'img' : clone.type === 'text' ? 'txt' : 'shp');
    clone.name = `${orig.name} 副本`;
    clone.x = Math.round(orig.x + 24);
    clone.y = Math.round(orig.y + 24);
    clone.locked = false;

    if (clone.type === 'image') {
      const newAssetId = genId('asset');
      const buf = await this.getAssetBuffer(project.id, (orig as ImageLayer).assetId);
      await this.saveAssetBuffer(project.id, newAssetId, buf);
      clone.assetId = newAssetId;
    }

    project.layers.splice(idx + 1, 0, clone);
    project.selectedLayerId = clone.id;

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      `复制图层: ${clone.name}`,
      opts.actor || 'agent',
      `复制「${orig.name}」为独立图层「${clone.name}」`,
    );
    return { project: saved, layer: clone, snapshotPngPath };
  }

  async deleteLayer(opts: {
    projectId: string;
    layerId: string;
    actor?: 'user' | 'agent';
  }): Promise<{ project: CanvasProject; snapshotPngPath: string }> {
    const project = await this.getProject(opts.projectId);
    const idx = project.layers.findIndex((l) => l.id === opts.layerId);
    if (idx === -1) throw new Error(`找不到图层: ${opts.layerId}`);
    const target = project.layers[idx];
    this.assertLayerUnlocked(target);

    project.layers.splice(idx, 1);
    project.objects = project.objects.filter((o) => o.layerId !== opts.layerId);
    if (project.selectedLayerId === opts.layerId) {
      project.selectedLayerId = project.layers[project.layers.length - 1]?.id ?? null;
    }

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      `删除图层: ${target.name}`,
      opts.actor || 'agent',
      `移除图层「${target.name}」`,
    );
    return { project: saved, snapshotPngPath };
  }

  // ===================== LOCK ZONES =====================

  async addLockZone(opts: {
    projectId: string;
    name: string;
    bounds: Rect;
    shape?: 'rect' | 'ellipse';
    reason?: string;
    color?: string;
    sourceObjectId?: string;
    actor?: 'user' | 'agent';
  }): Promise<{ project: CanvasProject; lockZone: LockZone }> {
    const project = await this.getProject(opts.projectId);
    const zone: LockZone = {
      id: genId('lock'),
      name: opts.name || `锁定区域 #${project.lockZones.length + 1}`,
      shape: opts.shape || 'rect',
      bounds: {
        x: Math.round(opts.bounds.x),
        y: Math.round(opts.bounds.y),
        width: Math.max(8, Math.round(opts.bounds.width)),
        height: Math.max(8, Math.round(opts.bounds.height)),
      },
      enabled: true,
      color: opts.color || '#f59e0b',
      reason: opts.reason,
      sourceObjectId: opts.sourceObjectId,
    };
    project.lockZones.push(zone);
    await this.saveProjectJson(project);
    return { project, lockZone: zone };
  }

  async toggleLockZone(projectId: string, lockZoneId: string, enabled?: boolean): Promise<CanvasProject> {
    const project = await this.getProject(projectId);
    const z = project.lockZones.find((item) => item.id === lockZoneId);
    if (!z) throw new Error(`找不到锁定区域: ${lockZoneId}`);
    z.enabled = typeof enabled === 'boolean' ? enabled : !z.enabled;
    await this.saveProjectJson(project);
    return project;
  }

  async removeLockZone(projectId: string, lockZoneId: string): Promise<CanvasProject> {
    const project = await this.getProject(projectId);
    project.lockZones = project.lockZones.filter((z) => z.id !== lockZoneId);
    await this.saveProjectJson(project);
    return project;
  }

  // ===================== OBJECT DETECTION & EXTRACTION =====================

  async detectObjects(opts: {
    projectId: string;
    layerId?: string;
    maxObjects?: number;
  }): Promise<{ project: CanvasProject; objects: DetectedObject[] }> {
    const project = await this.getProject(opts.projectId);
    const targetLayer = opts.layerId
      ? project.layers.find((l) => l.id === opts.layerId)
      : [...project.layers].reverse().find((l) => l.type === 'image' && l.visible);

    if (!targetLayer || targetLayer.type !== 'image') {
      throw new Error('请选择一个可见的图片图层进行对象识别。');
    }

    const buf = await this.getAssetBuffer(project.id, targetLayer.assetId);
    const detected = await detectObjectsOnImageLayer(buf, targetLayer, opts.maxObjects ?? 8);

    // Replace auto-detected objects for this layer while keeping agent/user ones
    project.objects = [
      ...project.objects.filter((o) => o.layerId !== targetLayer.id || o.source !== 'auto'),
      ...detected,
    ];
    await this.saveProjectJson(project);
    return { project, objects: detected };
  }

  async registerObjects(opts: {
    projectId: string;
    layerId: string;
    objects: Array<{ label: string; category?: string; bbox: Rect; confidence?: number }>;
  }): Promise<{ project: CanvasProject; registered: DetectedObject[] }> {
    const project = await this.getProject(opts.projectId);
    const layer = project.layers.find((l) => l.id === opts.layerId);
    if (!layer) throw new Error(`找不到图层: ${opts.layerId}`);

    const registered: DetectedObject[] = opts.objects.map((o) => {
      const bbox: Rect = {
        x: Math.round(o.bbox.x),
        y: Math.round(o.bbox.y),
        width: Math.max(4, Math.round(o.bbox.width)),
        height: Math.max(4, Math.round(o.bbox.height)),
      };
      return {
        id: genId('obj'),
        layerId: layer.id,
        label: o.label,
        category: o.category || '语义对象',
        confidence: o.confidence ?? 0.95,
        bbox,
        localBbox: {
          x: Math.round(bbox.x - layer.x),
          y: Math.round(bbox.y - layer.y),
          width: bbox.width,
          height: bbox.height,
        },
        centroid: {
          x: Math.round(bbox.x + bbox.width / 2),
          y: Math.round(bbox.y + bbox.height / 2),
        },
        dominantColor: '#38bdf8',
        pixelCoverage: Number(((bbox.width * bbox.height) / (project.width * project.height)).toFixed(3)),
        source: 'agent',
      };
    });

    project.objects.push(...registered);
    await this.saveProjectJson(project);
    return { project, registered };
  }

  async extractObjectToLayer(opts: {
    projectId: string;
    objectId?: string;
    layerId?: string;
    bbox?: Rect;
    newLayerName?: string;
    healSourceBackground?: boolean;
    actor?: 'user' | 'agent';
  }): Promise<{ project: CanvasProject; extractedLayer: ImageLayer; snapshotPngPath: string }> {
    const project = await this.getProject(opts.projectId);
    let sourceLayer: ImageLayer | undefined;
    let bbox: Rect | undefined = opts.bbox;
    let objRef: DetectedObject | undefined;

    if (opts.objectId) {
      objRef = project.objects.find((o) => o.id === opts.objectId);
      if (!objRef) throw new Error(`找不到识别对象: ${opts.objectId}`);
      bbox = objRef.bbox;
      const found = project.layers.find((l) => l.id === objRef!.layerId);
      if (found && found.type === 'image') sourceLayer = found;
    } else if (opts.layerId) {
      const found = project.layers.find((l) => l.id === opts.layerId);
      if (found && found.type === 'image') sourceLayer = found;
    }

    if (!sourceLayer || !bbox) {
      throw new Error('需要指定有效的 objectId，或同时提供图片 layerId 与 bbox。');
    }
    if (opts.healSourceBackground) {
      this.assertLayerUnlocked(sourceLayer);
    }

    const sourceBuf = await this.getAssetBuffer(project.id, sourceLayer.assetId);
    const { cutoutPng, cutoutWidth, cutoutHeight, healedSourcePng } = await extractObjectCutout(
      sourceBuf,
      sourceLayer,
      bbox,
      opts.healSourceBackground ?? true,
      project.lockZones,
    );

    const newAssetId = genId('cut');
    await this.saveAssetBuffer(project.id, newAssetId, cutoutPng);

    if (healedSourcePng) {
      const healedAssetId = genId('heal');
      await this.saveAssetBuffer(project.id, healedAssetId, healedSourcePng);
      sourceLayer.assetId = healedAssetId;
    }

    const extractedLayer: ImageLayer = {
      id: genId('img'),
      name: opts.newLayerName || (objRef ? `提取: ${objRef.label}` : '提取对象图层'),
      type: 'image',
      assetId: newAssetId,
      naturalWidth: cutoutWidth,
      naturalHeight: cutoutHeight,
      x: Math.round(bbox.x),
      y: Math.round(bbox.y),
      width: Math.round(bbox.width),
      height: Math.round(bbox.height),
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: 'normal',
      borderRadius: 0,
      fit: 'fill',
      filters: { brightness: 1, contrast: 1, saturation: 1, hue: 0, blur: 0 },
    };

    const sourceIdx = project.layers.findIndex((l) => l.id === sourceLayer!.id);
    project.layers.splice(sourceIdx + 1, 0, extractedLayer);
    project.selectedLayerId = extractedLayer.id;
    if (objRef) objRef.extractedLayerId = extractedLayer.id;

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      `对象提取: ${extractedLayer.name}`,
      opts.actor || 'agent',
      `将对象从「${sourceLayer.name}」提取为独立透明图层「${extractedLayer.name}」`,
    );
    return { project: saved, extractedLayer, snapshotPngPath };
  }

  // ===================== REGION-SCOPED LOCAL EDITING =====================

  async prepareLocalEdit(opts: {
    projectId: string;
    layerId?: string;
    roi: Rect;
    paddingPx?: number;
  }): Promise<{
    roiImagePath: string;
    annotatedGuidePath: string;
    targetLayerId: string;
    targetLayerName: string;
    roi: Rect;
    overlappingLocks: Array<{ id: string; name: string; bounds: Rect }>;
  }> {
    const project = await this.getProject(opts.projectId);
    const targetLayer = opts.layerId
      ? project.layers.find((l) => l.id === opts.layerId)
      : [...project.layers].reverse().find((l) => l.type === 'image' && l.visible);

    if (!targetLayer || targetLayer.type !== 'image') {
      throw new Error('找不到可用于局部像素编辑的图片图层。');
    }
    this.assertLayerUnlocked(targetLayer);

    const roi: Rect = {
      x: clamp(Math.round(opts.roi.x), 0, project.width - 2),
      y: clamp(Math.round(opts.roi.y), 0, project.height - 2),
      width: clamp(Math.round(opts.roi.width), 2, project.width),
      height: clamp(Math.round(opts.roi.height), 2, project.height),
    };
    roi.width = Math.min(roi.width, project.width - roi.x);
    roi.height = Math.min(roi.height, project.height - roi.y);

    const compositePng = await renderProjectComposite(project, (aid) =>
      this.getAssetBuffer(project.id, aid),
    );
    const pad = Math.max(0, opts.paddingPx ?? 0);
    const cropLeft = clamp(roi.x - pad, 0, project.width - 2);
    const cropTop = clamp(roi.y - pad, 0, project.height - 2);
    const cropWidth = Math.min(project.width - cropLeft, roi.width + pad * 2);
    const cropHeight = Math.min(project.height - cropTop, roi.height + pad * 2);

    const roiBuf = await sharp(compositePng)
      .extract({ left: cropLeft, top: cropTop, width: cropWidth, height: cropHeight })
      .png()
      .toBuffer();

    const guideBuf = await renderAnnotatedGuide(
      compositePng,
      project.width,
      project.height,
      roi,
      project.lockZones,
    );

    const expDir = this.exportsDir(project.id);
    await fs.mkdir(expDir, { recursive: true });
    const stamp = Date.now().toString(36);
    const roiImagePath = path.join(expDir, `local_roi_${stamp}.png`);
    const annotatedGuidePath = path.join(expDir, `local_guide_${stamp}.png`);
    await fs.writeFile(roiImagePath, roiBuf);
    await fs.writeFile(annotatedGuidePath, guideBuf);

    project.activeRoi = roi;
    await this.saveProjectJson(project);

    const overlappingLocks = project.lockZones
      .filter((z) => z.enabled && rectIntersects(roi, z.bounds))
      .map((z) => ({ id: z.id, name: z.name, bounds: z.bounds }));

    return {
      roiImagePath,
      annotatedGuidePath,
      targetLayerId: targetLayer.id,
      targetLayerName: targetLayer.name,
      roi,
      overlappingLocks,
    };
  }

  async applyLocalEdit(opts: {
    projectId: string;
    layerId?: string;
    roi: Rect;
    patchImagePath?: string;
    patchBase64?: string;
    featherPx?: number;
    label?: string;
    actor?: 'user' | 'agent';
  }): Promise<{
    project: CanvasProject;
    lockedPixelsProtected: number;
    changedPixels: number;
    snapshotPngPath: string;
  }> {
    const project = await this.getProject(opts.projectId);
    const targetLayer = opts.layerId
      ? project.layers.find((l) => l.id === opts.layerId)
      : [...project.layers].reverse().find((l) => l.type === 'image' && l.visible);

    if (!targetLayer || targetLayer.type !== 'image') {
      throw new Error('找不到目标图片图层。');
    }
    this.assertLayerUnlocked(targetLayer);

    let patchBuf: Buffer;
    if (opts.patchImagePath) {
      patchBuf = await fs.readFile(opts.patchImagePath);
    } else if (opts.patchBase64) {
      const cleaned = opts.patchBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      patchBuf = Buffer.from(cleaned, 'base64');
    } else {
      throw new Error('需要提供 patchImagePath 或 patchBase64。');
    }

    const origBuf = await this.getAssetBuffer(project.id, targetLayer.assetId);
    const result = await applyLocalPatchToAsset(
      origBuf,
      patchBuf,
      targetLayer,
      opts.roi,
      project.lockZones,
      opts.featherPx ?? 14,
    );

    const newAssetId = genId('patch');
    await this.saveAssetBuffer(project.id, newAssetId, result.updatedPng);
    targetLayer.assetId = newAssetId;
    project.activeRoi = opts.roi;

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      opts.label || `局部编辑: ${targetLayer.name}`,
      opts.actor || 'agent',
      `在 (${opts.roi.x},${opts.roi.y} ${opts.roi.width}x${opts.roi.height}) 应用局部图像替换，严格保护 ${result.lockedPixelsProtected} 个锁定区像素`,
      { lockedPixelsProtected: result.lockedPixelsProtected },
    );

    return {
      project: saved,
      lockedPixelsProtected: result.lockedPixelsProtected,
      changedPixels: result.changedPixels,
      snapshotPngPath,
    };
  }

  async applyLocalAdjustment(opts: {
    projectId: string;
    layerId?: string;
    roi: Rect;
    params: LocalAdjustmentParams;
    label?: string;
    actor?: 'user' | 'agent';
  }): Promise<{
    project: CanvasProject;
    lockedPixelsProtected: number;
    changedPixels: number;
    snapshotPngPath: string;
  }> {
    const project = await this.getProject(opts.projectId);
    const targetLayer = opts.layerId
      ? project.layers.find((l) => l.id === opts.layerId)
      : [...project.layers].reverse().find((l) => l.type === 'image' && l.visible);

    if (!targetLayer || targetLayer.type !== 'image') {
      throw new Error('找不到目标图片图层进行局部调色/滤镜。');
    }
    this.assertLayerUnlocked(targetLayer);

    const origBuf = await this.getAssetBuffer(project.id, targetLayer.assetId);
    const result = await applyLocalAdjustmentToAsset(
      origBuf,
      targetLayer,
      opts.roi,
      project.lockZones,
      opts.params,
    );

    const newAssetId = genId('adj');
    await this.saveAssetBuffer(project.id, newAssetId, result.updatedPng);
    targetLayer.assetId = newAssetId;
    project.activeRoi = opts.roi;

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      opts.label || `局部调色: ${targetLayer.name}`,
      opts.actor || 'agent',
      `在选区 (${opts.roi.x},${opts.roi.y} ${opts.roi.width}x${opts.roi.height}) 应用局部调整，锁定区保护 ${result.lockedPixelsProtected} 像素`,
      { lockedPixelsProtected: result.lockedPixelsProtected },
    );

    return {
      project: saved,
      lockedPixelsProtected: result.lockedPixelsProtected,
      changedPixels: result.changedPixels,
      snapshotPngPath,
    };
  }

  // ===================== REVISIONS & BEFORE/AFTER COMPARISON =====================

  async compareRevisions(
    projectId: string,
    fromRevId?: string,
    toRevId?: string,
  ): Promise<{ metrics: DiffMetrics; heatmapPng: Buffer; fromRevId: string; toRevId: string }> {
    const project = await this.getProject(projectId);
    if (project.revisions.length === 0) {
      throw new Error('该工程暂无历史版本。');
    }
    const targetTo = toRevId || project.activeRevisionId || project.revisions[project.revisions.length - 1].id;
    const toIdx = project.revisions.findIndex((r) => r.id === targetTo);
    const fallbackFrom = toIdx > 0 ? project.revisions[toIdx - 1].id : project.revisions[0].id;
    const targetFrom = fromRevId || fallbackFrom;

    const [fromPng, toPng] = await Promise.all([
      fs.readFile(this.snapshotPngPath(projectId, targetFrom)),
      fs.readFile(this.snapshotPngPath(projectId, targetTo)),
    ]);

    const { metrics, heatmapPng } = await computeRevisionDiff(
      fromPng,
      toPng,
      targetFrom,
      targetTo,
      project.lockZones,
    );
    return { metrics, heatmapPng, fromRevId: targetFrom, toRevId: targetTo };
  }

  async restoreRevision(
    projectId: string,
    revId: string,
    actor: 'user' | 'agent' = 'user',
  ): Promise<{ project: CanvasProject; snapshotPngPath: string }> {
    const project = await this.getProject(projectId);
    const snapRaw = await fs.readFile(this.snapshotJsonPath(projectId, revId), 'utf-8');
    const snap = JSON.parse(snapRaw) as {
      layers: Layer[];
      lockZones: LockZone[];
      objects: DetectedObject[];
      backgroundColor: string;
    };
    const revMeta = project.revisions.find((r) => r.id === revId);

    project.layers = snap.layers;
    project.lockZones = snap.lockZones;
    project.objects = snap.objects;
    project.backgroundColor = snap.backgroundColor;

    const { project: saved, snapshotPngPath } = await this.commitRevision(
      project,
      `回滚至 #${revMeta?.index ?? '?'} ${revMeta?.label ?? revId}`,
      actor,
      `恢复到历史快照 ${revId}`,
    );
    return { project: saved, snapshotPngPath };
  }

  async exportProjectImage(opts: {
    projectId: string;
    format?: 'png' | 'jpeg' | 'webp';
    quality?: number;
    outputPath?: string;
  }): Promise<{ outputPath: string; width: number; height: number; bytes: number }> {
    const project = await this.getProject(opts.projectId);
    const png = await renderProjectComposite(project, (aid) =>
      this.getAssetBuffer(project.id, aid),
    );
    const fmt = opts.format || 'png';
    let outBuf: Buffer;
    if (fmt === 'jpeg') {
      outBuf = await sharp(png).flatten({ background: project.backgroundColor || '#ffffff' }).jpeg({ quality: opts.quality ?? 92 }).toBuffer();
    } else if (fmt === 'webp') {
      outBuf = await sharp(png).webp({ quality: opts.quality ?? 92 }).toBuffer();
    } else {
      outBuf = png;
    }

    const expDir = this.exportsDir(project.id);
    await fs.mkdir(expDir, { recursive: true });
    const outPath =
      opts.outputPath || path.join(expDir, `${project.id}_${Date.now().toString(36)}.${fmt}`);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, outBuf);

    return {
      outputPath: outPath,
      width: project.width,
      height: project.height,
      bytes: outBuf.length,
    };
  }

  async getSnapshotBase64(projectId: string, revId?: string, maxWidth = 1000): Promise<string> {
    const project = await this.getProject(projectId);
    const targetRev = revId || project.activeRevisionId;
    const pngPath = this.snapshotPngPath(projectId, targetRev);
    const raw = await fs.readFile(pngPath);
    const resized = await sharp(raw)
      .resize({ width: maxWidth, withoutEnlargement: true })
      .png({ compressionLevel: 7 })
      .toBuffer();
    return `data:image/png;base64,${resized.toString('base64')}`;
  }

  async getAssetBase64(projectId: string, assetId: string, maxWidth = 900): Promise<string> {
    const raw = await this.getAssetBuffer(projectId, assetId);
    const resized = await sharp(raw)
      .resize({ width: maxWidth, withoutEnlargement: true })
      .png({ compressionLevel: 7 })
      .toBuffer();
    return `data:image/png;base64,${resized.toString('base64')}`;
  }
}
