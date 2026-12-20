import sharp, { type Blend, type OverlayOptions } from 'sharp';
import type {
  BlendMode,
  CanvasProject,
  DetectedObject,
  DiffMetrics,
  ImageLayer,
  Layer,
  LocalAdjustmentParams,
  LockZone,
  Rect,
  ShapeLayer,
  TextLayer,
} from '../shared/types.js';

export interface RgbaBuffer {
  data: Buffer;
  width: number;
  height: number;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16) || 0,
      g: parseInt(clean[1] + clean[1], 16) || 0,
      b: parseInt(clean[2] + clean[2], 16) || 0,
    };
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return { r: 0, g: 0, b: 0 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function isPointInLockZone(x: number, y: number, zone: LockZone): boolean {
  if (!zone.enabled) return false;
  const { x: zx, y: zy, width: zw, height: zh } = zone.bounds;
  if (zw <= 0 || zh <= 0) return false;
  if (zone.shape === 'ellipse') {
    const cx = zx + zw / 2;
    const cy = zy + zh / 2;
    const rx = zw / 2;
    const ry = zh / 2;
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    return dx * dx + dy * dy <= 1;
  }
  return x >= zx && x < zx + zw && y >= zy && y < zy + zh;
}

export function isPointLocked(x: number, y: number, lockZones: LockZone[]): boolean {
  for (const z of lockZones) {
    if (isPointInLockZone(x, y, z)) return true;
  }
  return false;
}

export function rectIntersects(a: Rect, b: Rect): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

export function mapBlendMode(mode: BlendMode): Blend {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    case 'darken':
      return 'darken';
    case 'lighten':
      return 'lighten';
    case 'soft-light':
      return 'soft-light';
    case 'normal':
    default:
      return 'over';
  }
}

/**
 * Wrap text into lines supporting both CJK characters and space-delimited words.
 */
function wrapTextLines(text: string, maxWidthPx: number, fontSize: number, letterSpacing: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  const effectiveMax = Math.max(fontSize * 1.5, maxWidthPx);

  const charWidth = (ch: string): number => {
    const code = ch.charCodeAt(0);
    // CJK Unified Ideographs & Fullwidth punctuation
    const isWide =
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef) ||
      (code >= 0x3000 && code <= 0x303f);
    return (isWide ? fontSize * 1.0 : fontSize * 0.58) + letterSpacing;
  };

  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    let width = 0;
    let i = 0;
    while (i < para.length) {
      const ch = para[i];
      // Keep ASCII word tokens intact if possible
      if (/[A-Za-z0-9]/.test(ch)) {
        let j = i;
        while (j < para.length && /[A-Za-z0-9._%+-]/.test(para[j])) j++;
        const word = para.slice(i, j);
        let wordW = 0;
        for (const wc of word) wordW += charWidth(wc);
        if (current.length > 0 && width + wordW > effectiveMax) {
          lines.push(current.trimEnd());
          current = word;
          width = wordW;
        } else {
          current += word;
          width += wordW;
        }
        i = j;
      } else {
        const w = charWidth(ch);
        if (current.length > 0 && width + w > effectiveMax) {
          lines.push(current.trimEnd());
          current = ch === ' ' ? '' : ch;
          width = ch === ' ' ? 0 : w;
        } else {
          current += ch;
          width += w;
        }
        i++;
      }
    }
    if (current.length > 0) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

function buildTextLayerSvg(layer: TextLayer): string {
  const w = Math.max(4, Math.round(layer.width));
  const h = Math.max(4, Math.round(layer.height));
  const padX = layer.backgroundPaddingX ?? (layer.backgroundColor ? 18 : 4);
  const padY = layer.backgroundPaddingY ?? (layer.backgroundColor ? 10 : 4);
  const innerW = Math.max(16, w - padX * 2);
  const lineH = layer.fontSize * (layer.lineHeight || 1.25);
  const lines = wrapTextLines(layer.text, innerW, layer.fontSize, layer.letterSpacing || 0);

  const anchor = layer.align === 'center' ? 'middle' : layer.align === 'right' ? 'end' : 'start';
  const textX =
    layer.align === 'center' ? w / 2 : layer.align === 'right' ? w - padX : padX;

  const totalTextH = lines.length * lineH;
  const startY = Math.max(padY + layer.fontSize * 0.85, (h - totalTextH) / 2 + layer.fontSize * 0.82);

  const filterDef =
    layer.shadowColor && (layer.shadowBlur || layer.shadowOffsetY || layer.shadowOffsetX)
      ? `<filter id="tshadow" x="-30%" y="-30%" width="160%" height="160%">
           <feDropShadow dx="${layer.shadowOffsetX ?? 0}" dy="${layer.shadowOffsetY ?? 4}" stdDeviation="${Math.max(0.5, (layer.shadowBlur ?? 8) / 2)}" flood-color="${escapeXml(layer.shadowColor)}" />
         </filter>`
      : '';

  const bgRect = layer.backgroundColor
    ? `<rect x="0" y="0" width="${w}" height="${h}" rx="${layer.backgroundRadius ?? 12}" ry="${layer.backgroundRadius ?? 12}" fill="${escapeXml(layer.backgroundColor)}" />`
    : '';

  const fontStack = `${layer.fontFamily || 'PingFang SC'}, "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Inter", system-ui, sans-serif`;

  const strokeAttrs =
    layer.strokeColor && layer.strokeWidth && layer.strokeWidth > 0
      ? `stroke="${escapeXml(layer.strokeColor)}" stroke-width="${layer.strokeWidth}" paint-order="stroke fill" stroke-linejoin="round"`
      : '';

  const tspans = lines
    .map((line, idx) => {
      const y = startY + idx * lineH;
      return `<text x="${textX}" y="${y}" text-anchor="${anchor}" font-family="${escapeXml(fontStack)}" font-size="${layer.fontSize}" font-weight="${layer.fontWeight || 700}" letter-spacing="${layer.letterSpacing || 0}" fill="${escapeXml(layer.color)}" ${strokeAttrs} ${filterDef ? 'filter="url(#tshadow)"' : ''}>${escapeXml(line)}</text>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>${filterDef}</defs>
    <g opacity="${clamp(layer.opacity, 0, 1)}">
      ${bgRect}
      ${tspans}
    </g>
  </svg>`;
}

function buildShapeLayerSvg(layer: ShapeLayer): string {
  const w = Math.max(4, Math.round(layer.width));
  const h = Math.max(4, Math.round(layer.height));
  const sw = layer.strokeWidth ?? 0;
  const inset = sw / 2;

  let fillAttr = escapeXml(layer.fill);
  let defs = '';

  if (layer.gradientTo) {
    const angle = ((layer.gradientAngle ?? 135) * Math.PI) / 180;
    const x1 = 50 - Math.cos(angle) * 50;
    const y1 = 50 - Math.sin(angle) * 50;
    const x2 = 50 + Math.cos(angle) * 50;
    const y2 = 50 + Math.sin(angle) * 50;
    defs += `<linearGradient id="sgrad" x1="${x1.toFixed(1)}%" y1="${y1.toFixed(1)}%" x2="${x2.toFixed(1)}%" y2="${y2.toFixed(1)}%">
      <stop offset="0%" stop-color="${escapeXml(layer.fill)}" />
      <stop offset="100%" stop-color="${escapeXml(layer.gradientTo)}" />
    </linearGradient>`;
    fillAttr = 'url(#sgrad)';
  }

  let filterAttr = '';
  if (layer.shadowColor && (layer.shadowBlur || layer.shadowOffsetY)) {
    defs += `<filter id="sshadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="${layer.shadowOffsetY ?? 8}" stdDeviation="${Math.max(1, (layer.shadowBlur ?? 16) / 2)}" flood-color="${escapeXml(layer.shadowColor)}" />
    </filter>`;
    filterAttr = 'filter="url(#sshadow)"';
  }

  const strokeAttrs =
    layer.strokeColor && sw > 0
      ? `stroke="${escapeXml(layer.strokeColor)}" stroke-width="${sw}"`
      : '';

  let shapeEl = '';
  if (layer.shapeKind === 'ellipse') {
    shapeEl = `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${Math.max(1, w / 2 - inset)}" ry="${Math.max(1, h / 2 - inset)}" fill="${fillAttr}" ${strokeAttrs} ${filterAttr} />`;
  } else if (layer.shapeKind === 'line') {
    shapeEl = `<line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" stroke="${escapeXml(layer.fill)}" stroke-width="${Math.max(2, h)}" stroke-linecap="round" />`;
  } else {
    const rx = layer.shapeKind === 'badge' ? Math.min(w, h) / 2 : layer.borderRadius;
    shapeEl = `<rect x="${inset}" y="${inset}" width="${Math.max(1, w - sw)}" height="${Math.max(1, h - sw)}" rx="${rx}" ry="${rx}" fill="${fillAttr}" ${strokeAttrs} ${filterAttr} />`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>${defs}</defs>
    <g opacity="${clamp(layer.opacity, 0, 1)}">
      ${shapeEl}
    </g>
  </svg>`;
}

async function applyAlphaOpacity(pngBuffer: Buffer, opacity: number): Promise<Buffer> {
  if (opacity >= 0.999) return pngBuffer;
  const { data, info } = await sharp(pngBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const mult = clamp(opacity, 0, 1);
  for (let i = 3; i < data.length; i += 4) {
    data[i] = Math.round(data[i] * mult);
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toBuffer();
}

async function applyRoundedCorners(pngBuffer: Buffer, width: number, height: number, radius: number): Promise<Buffer> {
  if (radius <= 0) return pngBuffer;
  const r = Math.min(radius, width / 2, height / 2);
  const maskSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect x="0" y="0" width="${width}" height="${height}" rx="${r}" ry="${r}" fill="#ffffff" />
  </svg>`;
  return sharp(pngBuffer)
    .ensureAlpha()
    .composite([{ input: Buffer.from(maskSvg), blend: 'dest-in' }])
    .png()
    .toBuffer();
}

async function renderLayerToBuffer(
  layer: Layer,
  getAssetBuffer: (assetId: string) => Promise<Buffer>,
): Promise<{ buffer: Buffer; left: number; top: number; blend: Blend }> {
  const w = Math.max(2, Math.round(layer.width));
  const h = Math.max(2, Math.round(layer.height));
  let buf: Buffer;

  if (layer.type === 'image') {
    const rawAsset = await getAssetBuffer(layer.assetId);
    let pipeline = sharp(rawAsset).ensureAlpha().resize(w, h, {
      fit: layer.fit === 'contain' ? 'contain' : layer.fit === 'fill' ? 'fill' : 'cover',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    });

    const f = layer.filters;
    if (f) {
      if (f.brightness !== 1 || f.saturation !== 1 || f.hue !== 0) {
        pipeline = pipeline.modulate({
          brightness: clamp(f.brightness, 0.2, 2.5),
          saturation: clamp(f.saturation, 0, 3),
          hue: Math.round(f.hue || 0),
        });
      }
      if (f.contrast !== 1) {
        const c = clamp(f.contrast, 0.2, 2.5);
        pipeline = pipeline.linear(c, -(128 * c) + 128);
      }
      if (f.blur > 0.3) {
        pipeline = pipeline.blur(clamp(f.blur, 0.3, 40));
      }
    }
    buf = await pipeline.png().toBuffer();
    if (layer.borderRadius > 0) {
      buf = await applyRoundedCorners(buf, w, h, layer.borderRadius);
    }
    if (layer.opacity < 0.999) {
      buf = await applyAlphaOpacity(buf, layer.opacity);
    }
  } else if (layer.type === 'text') {
    const svg = buildTextLayerSvg(layer);
    buf = await sharp(Buffer.from(svg)).png().toBuffer();
  } else {
    const svg = buildShapeLayerSvg(layer);
    buf = await sharp(Buffer.from(svg)).png().toBuffer();
  }

  let left = Math.round(layer.x);
  let top = Math.round(layer.y);

  if (Math.abs(layer.rotation) > 0.05) {
    const rotated = await sharp(buf)
      .rotate(layer.rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer({ resolveWithObject: true });
    const dx = Math.round((rotated.info.width - w) / 2);
    const dy = Math.round((rotated.info.height - h) / 2);
    left -= dx;
    top -= dy;
    buf = rotated.data;
  }

  return { buffer: buf, left, top, blend: mapBlendMode(layer.blendMode) };
}

/**
 * Render the complete canvas project in z-order into a crisp PNG Buffer.
 */
export async function renderProjectComposite(
  project: CanvasProject,
  getAssetBuffer: (assetId: string) => Promise<Buffer>,
): Promise<Buffer> {
  const bgRgb = hexToRgb(project.backgroundColor || '#0f172a');
  const isTransparent = project.backgroundColor === 'transparent';

  let base = sharp({
    create: {
      width: project.width,
      height: project.height,
      channels: 4,
      background: isTransparent
        ? { r: 0, g: 0, b: 0, alpha: 0 }
        : { r: bgRgb.r, g: bgRgb.g, b: bgRgb.b, alpha: 1 },
    },
  }).png();

  const composites: OverlayOptions[] = [];
  for (const layer of project.layers) {
    if (!layer.visible || layer.opacity <= 0.001) continue;
    const rendered = await renderLayerToBuffer(layer, getAssetBuffer);
    composites.push({
      input: rendered.buffer,
      left: rendered.left,
      top: rendered.top,
      blend: rendered.blend,
    });
  }

  if (composites.length > 0) {
    base = base.composite(composites);
  }
  return base.png().toBuffer();
}

/**
 * Hard server-side pixel guard: restores any pixel inside an active LockZone
 * from `beforeRgba` into `afterRgba`, guaranteeing zero lock drift.
 */
export function enforceLockZonesOnRgba(
  before: RgbaBuffer,
  after: RgbaBuffer,
  lockZones: LockZone[],
  offsetX = 0,
  offsetY = 0,
): { lockedPixelsProtected: number; changedPixelsOutsideLock: number } {
  const activeZones = lockZones.filter((z) => z.enabled);
  const w = Math.min(before.width, after.width);
  const h = Math.min(before.height, after.height);
  let lockedPixelsProtected = 0;
  let changedPixelsOutsideLock = 0;

  for (let y = 0; y < h; y++) {
    const cy = y + offsetY;
    for (let x = 0; x < w; x++) {
      const cx = x + offsetX;
      const idx = (y * w + x) * 4;
      const dr = Math.abs(after.data[idx] - before.data[idx]);
      const dg = Math.abs(after.data[idx + 1] - before.data[idx + 1]);
      const db = Math.abs(after.data[idx + 2] - before.data[idx + 2]);
      const da = Math.abs(after.data[idx + 3] - before.data[idx + 3]);
      const changed = dr > 2 || dg > 2 || db > 2 || da > 2;

      if (activeZones.length > 0 && isPointLocked(cx, cy, activeZones)) {
        if (changed) lockedPixelsProtected++;
        after.data[idx] = before.data[idx];
        after.data[idx + 1] = before.data[idx + 1];
        after.data[idx + 2] = before.data[idx + 2];
        after.data[idx + 3] = before.data[idx + 3];
      } else if (changed) {
        changedPixelsOutsideLock++;
      }
    }
  }
  return { lockedPixelsProtected, changedPixelsOutsideLock };
}

/**
 * Compute feather weight (0..1) inside a rectangular ROI.
 */
function featherWeight(lx: number, ly: number, rx: number, ry: number, rw: number, rh: number, featherPx: number): number {
  if (lx < rx || lx >= rx + rw || ly < ry || ly >= ry + rh) return 0;
  if (featherPx <= 0) return 1;
  const distEdge = Math.min(lx - rx, rx + rw - 1 - lx, ly - ry, ry + rh - 1 - ly);
  if (distEdge >= featherPx) return 1;
  const t = clamp(distEdge / featherPx, 0, 1);
  // Smoothstep easing
  return t * t * (3 - 2 * t);
}

/**
 * Map a canvas-space Rect into an ImageLayer's native asset pixel coordinates.
 */
function canvasRectToAssetRect(roi: Rect, layer: ImageLayer, assetW: number, assetH: number): Rect {
  const scaleX = assetW / Math.max(1, layer.width);
  const scaleY = assetH / Math.max(1, layer.height);
  const x1 = clamp(Math.round((roi.x - layer.x) * scaleX), 0, assetW);
  const y1 = clamp(Math.round((roi.y - layer.y) * scaleY), 0, assetH);
  const x2 = clamp(Math.round((roi.x + roi.width - layer.x) * scaleX), 0, assetW);
  const y2 = clamp(Math.round((roi.y + roi.height - layer.y) * scaleY), 0, assetH);
  return { x: x1, y: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1) };
}

/**
 * Apply an external edited patch image strictly inside `roi` (canvas coords) on `layer`,
 * with smooth edge feathering and strict LockZone pixel preservation.
 */
export async function applyLocalPatchToAsset(
  assetBuffer: Buffer,
  patchBuffer: Buffer,
  layer: ImageLayer,
  roi: Rect,
  lockZones: LockZone[],
  featherPx = 12,
): Promise<{
  updatedPng: Buffer;
  lockedPixelsProtected: number;
  changedPixels: number;
  assetRoi: Rect;
}> {
  const origRaw = await sharp(assetBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const assetW = origRaw.info.width;
  const assetH = origRaw.info.height;
  const assetRoi = canvasRectToAssetRect(roi, layer, assetW, assetH);

  if (assetRoi.width < 2 || assetRoi.height < 2) {
    throw new Error('选区与目标图层没有有效交集（交集宽度或高度小于 2px）。');
  }

  const patchRaw = await sharp(patchBuffer)
    .ensureAlpha()
    .resize(assetRoi.width, assetRoi.height, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const out = Buffer.from(origRaw.data);
  const activeZones = lockZones.filter((z) => z.enabled);
  const invScaleX = layer.width / Math.max(1, assetW);
  const invScaleY = layer.height / Math.max(1, assetH);
  const scaledFeather = Math.round(featherPx * (assetW / Math.max(1, layer.width)));

  let lockedPixelsProtected = 0;
  let changedPixels = 0;

  for (let py = 0; py < assetRoi.height; py++) {
    const ay = assetRoi.y + py;
    const canvasY = layer.y + ay * invScaleY;
    for (let px = 0; px < assetRoi.width; px++) {
      const ax = assetRoi.x + px;
      const canvasX = layer.x + ax * invScaleX;
      const w = featherWeight(ax, ay, assetRoi.x, assetRoi.y, assetRoi.width, assetRoi.height, scaledFeather);
      if (w <= 0) continue;

      if (activeZones.length > 0 && isPointLocked(canvasX, canvasY, activeZones)) {
        lockedPixelsProtected++;
        continue;
      }

      const dstIdx = (ay * assetW + ax) * 4;
      const srcIdx = (py * assetRoi.width + px) * 4;
      const srcAlpha = (patchRaw.data[srcIdx + 3] / 255) * w;

      const nr = Math.round(origRaw.data[dstIdx] * (1 - srcAlpha) + patchRaw.data[srcIdx] * srcAlpha);
      const ng = Math.round(origRaw.data[dstIdx + 1] * (1 - srcAlpha) + patchRaw.data[srcIdx + 1] * srcAlpha);
      const nb = Math.round(origRaw.data[dstIdx + 2] * (1 - srcAlpha) + patchRaw.data[srcIdx + 2] * srcAlpha);
      const na = Math.round(Math.max(origRaw.data[dstIdx + 3], patchRaw.data[srcIdx + 3] * w));

      if (
        Math.abs(nr - origRaw.data[dstIdx]) > 2 ||
        Math.abs(ng - origRaw.data[dstIdx + 1]) > 2 ||
        Math.abs(nb - origRaw.data[dstIdx + 2]) > 2 ||
        Math.abs(na - origRaw.data[dstIdx + 3]) > 2
      ) {
        changedPixels++;
      }

      out[dstIdx] = nr;
      out[dstIdx + 1] = ng;
      out[dstIdx + 2] = nb;
      out[dstIdx + 3] = na;
    }
  }

  const updatedPng = await sharp(out, {
    raw: { width: assetW, height: assetH, channels: 4 },
  })
    .png()
    .toBuffer();

  return { updatedPng, lockedPixelsProtected, changedPixels, assetRoi };
}

/**
 * Apply instant localized color/exposure/blur/tint adjustments strictly inside `roi`,
 * with smooth feathering and hard LockZone pixel protection.
 */
export async function applyLocalAdjustmentToAsset(
  assetBuffer: Buffer,
  layer: ImageLayer,
  roi: Rect,
  lockZones: LockZone[],
  params: LocalAdjustmentParams,
): Promise<{
  updatedPng: Buffer;
  lockedPixelsProtected: number;
  changedPixels: number;
}> {
  const origRaw = await sharp(assetBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const assetW = origRaw.info.width;
  const assetH = origRaw.info.height;
  const assetRoi = canvasRectToAssetRect(roi, layer, assetW, assetH);

  if (assetRoi.width < 2 || assetRoi.height < 2) {
    throw new Error('选区与目标图层没有有效交集。');
  }

  // Extract ROI crop and process via sharp for blur/modulate/contrast
  let cropPipeline = sharp(assetBuffer)
    .ensureAlpha()
    .extract({
      left: assetRoi.x,
      top: assetRoi.y,
      width: assetRoi.width,
      height: assetRoi.height,
    });

  const brightMult = clamp(1 + (params.brightness ?? 0), 0.15, 2.5);
  const satMult = clamp(1 + (params.saturation ?? 0), 0, 3);
  const hueDeg = Math.round(params.hueShift ?? 0);

  if (brightMult !== 1 || satMult !== 1 || hueDeg !== 0) {
    cropPipeline = cropPipeline.modulate({
      brightness: brightMult,
      saturation: satMult,
      hue: hueDeg,
    });
  }
  if (params.contrast && Math.abs(params.contrast) > 0.01) {
    const c = clamp(1 + params.contrast, 0.2, 2.5);
    cropPipeline = cropPipeline.linear(c, -(128 * c) + 128);
  }
  if (params.blur && params.blur > 0.3) {
    cropPipeline = cropPipeline.blur(clamp(params.blur, 0.3, 25));
  }

  const adjRaw = await cropPipeline.raw().toBuffer({ resolveWithObject: true });

  // Optional color tint on adjusted pixels
  if (params.tintColor && (params.tintStrength ?? 0) > 0.001) {
    const tRgb = hexToRgb(params.tintColor);
    const ts = clamp(params.tintStrength ?? 0.35, 0, 1);
    for (let i = 0; i < adjRaw.data.length; i += 4) {
      adjRaw.data[i] = Math.round(adjRaw.data[i] * (1 - ts) + tRgb.r * ts);
      adjRaw.data[i + 1] = Math.round(adjRaw.data[i + 1] * (1 - ts) + tRgb.g * ts);
      adjRaw.data[i + 2] = Math.round(adjRaw.data[i + 2] * (1 - ts) + tRgb.b * ts);
    }
  }

  const adjPng = await sharp(adjRaw.data, {
    raw: { width: adjRaw.info.width, height: adjRaw.info.height, channels: 4 },
  })
    .png()
    .toBuffer();

  const res = await applyLocalPatchToAsset(
    assetBuffer,
    adjPng,
    layer,
    roi,
    lockZones,
    params.featherPx ?? 14,
  );
  return {
    updatedPng: res.updatedPng,
    lockedPixelsProtected: res.lockedPixelsProtected,
    changedPixels: res.changedPixels,
  };
}

/**
 * Automatic object/region detection on an ImageLayer using border-background modeling,
 * saliency + alpha segmentation, connected-component labeling, and bounding-box merging.
 */
export async function detectObjectsOnImageLayer(
  assetBuffer: Buffer,
  layer: ImageLayer,
  maxObjects = 8,
): Promise<DetectedObject[]> {
  const maxDim = 220;
  const meta = await sharp(assetBuffer).metadata();
  const srcW = meta.width || layer.naturalWidth || Math.round(layer.width);
  const srcH = meta.height || layer.naturalHeight || Math.round(layer.height);
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));

  const { data } = await sharp(assetBuffer)
    .ensureAlpha()
    .resize(w, h, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Determine whether image has meaningful transparency
  let transparentCount = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 25) transparentCount++;
  }
  const hasTransparency = transparentCount / (w * h) > 0.08;

  // Estimate border background color
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let borderSamples = 0;
  for (let x = 0; x < w; x++) {
    for (const y of [0, 1, h - 2, h - 1]) {
      const idx = (y * w + x) * 4;
      if (data[idx + 3] > 200) {
        bgR += data[idx];
        bgG += data[idx + 1];
        bgB += data[idx + 2];
        borderSamples++;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (const x of [0, 1, w - 2, w - 1]) {
      const idx = (y * w + x) * 4;
      if (data[idx + 3] > 200) {
        bgR += data[idx];
        bgG += data[idx + 1];
        bgB += data[idx + 2];
        borderSamples++;
      }
    }
  }
  if (borderSamples > 0) {
    bgR /= borderSamples;
    bgG /= borderSamples;
    bgB /= borderSamples;
  }

  // Build foreground binary mask
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const idx = p * 4;
      const a = data[idx + 3];
      if (hasTransparency) {
        if (a > 36) mask[p] = 1;
      } else {
        const dr = data[idx] - bgR;
        const dg = data[idx + 1] - bgG;
        const db = data[idx + 2] - bgB;
        const colorDist = Math.sqrt(dr * dr + dg * dg + db * db);

        // Local edge magnitude for contrast regions
        let edge = 0;
        if (x + 1 < w && y + 1 < h) {
          const right = (y * w + (x + 1)) * 4;
          const down = ((y + 1) * w + x) * 4;
          edge =
            Math.abs(data[idx] - data[right]) +
            Math.abs(data[idx + 1] - data[right + 1]) +
            Math.abs(data[idx + 2] - data[right + 2]) +
            Math.abs(data[idx] - data[down]) +
            Math.abs(data[idx + 1] - data[down + 1]) +
            Math.abs(data[idx + 2] - data[down + 2]);
        }
        if (colorDist > 42 || edge > 110) {
          mask[p] = 1;
        }
      }
    }
  }

  // One pass morphological dilation (radius 2) to connect nearby object parts
  const dilated = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        for (let dy = -2; dy <= 2; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            if (nx >= 0 && nx < w) dilated[ny * w + nx] = 1;
          }
        }
      }
    }
  }

  // BFS Connected components
  const visited = new Uint8Array(w * h);
  interface RawComp {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    count: number;
    sumR: number;
    sumG: number;
    sumB: number;
  }
  const comps: RawComp[] = [];
  const queue = new Int32Array(w * h);
  const minPixels = Math.max(25, Math.round(w * h * 0.006));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (!dilated[start] || visited[start]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (mask[cur]) {
          count++;
          const ci = cur * 4;
          sumR += data[ci];
          sumG += data[ci + 1];
          sumB += data[ci + 2];
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
        }
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= w) continue;
            const np = ny * w + nx;
            if (dilated[np] && !visited[np]) {
              visited[np] = 1;
              queue[tail++] = np;
            }
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      // Ignore full-bleed background frame (unless layer has transparency)
      const isFullFrame = !hasTransparency && bw > w * 0.94 && bh > h * 0.94;
      if (count >= minPixels && !isFullFrame) {
        comps.push({ minX, minY, maxX, maxY, count, sumR, sumG, sumB });
      }
    }
  }

  // Sort by prominence (pixel count) and limit
  comps.sort((a, b) => b.count - a.count);
  const top = comps.slice(0, maxObjects);

  const objects: DetectedObject[] = top.map((c, idx) => {
    const pad = 2;
    const x1 = clamp(c.minX - pad, 0, w - 1);
    const y1 = clamp(c.minY - pad, 0, h - 1);
    const x2 = clamp(c.maxX + pad, x1 + 1, w);
    const y2 = clamp(c.maxY + pad, y1 + 1, h);

    const localX = Math.round((x1 / w) * layer.width);
    const localY = Math.round((y1 / h) * layer.height);
    const localW = Math.max(8, Math.round(((x2 - x1) / w) * layer.width));
    const localH = Math.max(8, Math.round(((y2 - y1) / h) * layer.height));

    const canvasBbox: Rect = {
      x: Math.round(layer.x + localX),
      y: Math.round(layer.y + localY),
      width: localW,
      height: localH,
    };

    const coverage = Number((c.count / (w * h)).toFixed(3));
    const aspect = localW / Math.max(1, localH);
    const centerNormX = (x1 + x2) / (2 * w);
    const centerNormY = (y1 + y2) / (2 * h);

    let category = '视觉元素';
    let label = `识别对象 #${idx + 1}`;
    if (idx === 0 && coverage > 0.08 && centerNormX > 0.2 && centerNormX < 0.8) {
      category = '核心主体';
      label = `主体对象 (${layer.name})`;
    } else if (aspect > 2.6 && localH < layer.height * 0.25) {
      category = '横幅/条状元素';
      label = centerNormY < 0.4 ? '顶部条幅元素' : '底部条幅元素';
    } else if (coverage < 0.04) {
      category = '角标/徽章';
      label = `小装饰/角标 #${idx + 1}`;
    } else {
      category = '前景对象';
      label = `前景元素 #${idx + 1}`;
    }

    const domHex = rgbToHex(c.sumR / c.count, c.sumG / c.count, c.sumB / c.count);
    const confidence = Number(clamp(0.76 + Math.min(0.21, coverage * 1.4), 0.72, 0.98).toFixed(2));

    return {
      id: `obj_${layer.id.slice(-4)}_${idx + 1}_${Date.now().toString(36).slice(-3)}`,
      layerId: layer.id,
      label,
      category,
      confidence,
      bbox: canvasBbox,
      localBbox: { x: localX, y: localY, width: localW, height: localH },
      centroid: {
        x: Math.round(canvasBbox.x + canvasBbox.width / 2),
        y: Math.round(canvasBbox.y + canvasBbox.height / 2),
      },
      dominantColor: domHex,
      pixelCoverage: coverage,
      source: 'auto',
    };
  });

  return objects;
}

/**
 * Extract an object region from an ImageLayer into an independent transparent-background PNG,
 * and optionally inpaint/heal the hole left on the source layer (respecting lock zones).
 */
export async function extractObjectCutout(
  assetBuffer: Buffer,
  layer: ImageLayer,
  canvasBbox: Rect,
  removeBackgroundFromSource: boolean,
  lockZones: LockZone[],
): Promise<{
  cutoutPng: Buffer;
  cutoutWidth: number;
  cutoutHeight: number;
  healedSourcePng?: Buffer;
}> {
  const origRaw = await sharp(assetBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const assetW = origRaw.info.width;
  const assetH = origRaw.info.height;
  const roi = canvasRectToAssetRect(canvasBbox, layer, assetW, assetH);

  if (roi.width < 4 || roi.height < 4) {
    throw new Error('对象区域太小，无法提取为独立图层。');
  }

  // Sample border of ROI to estimate local background color for soft cutout matting
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let samples = 0;
  let transparentEdge = 0;
  let totalEdge = 0;

  const sampleBorder = (x: number, y: number) => {
    totalEdge++;
    const idx = (y * assetW + x) * 4;
    if (origRaw.data[idx + 3] < 30) {
      transparentEdge++;
    } else {
      bgR += origRaw.data[idx];
      bgG += origRaw.data[idx + 1];
      bgB += origRaw.data[idx + 2];
      samples++;
    }
  };
  for (let x = roi.x; x < roi.x + roi.width; x++) {
    sampleBorder(x, roi.y);
    sampleBorder(x, roi.y + roi.height - 1);
  }
  for (let y = roi.y; y < roi.y + roi.height; y++) {
    sampleBorder(roi.x, y);
    sampleBorder(roi.x + roi.width - 1, y);
  }
  const alreadyCutout = transparentEdge / Math.max(1, totalEdge) > 0.35;
  if (samples > 0) {
    bgR /= samples;
    bgG /= samples;
    bgB /= samples;
  }

  const cutoutData = Buffer.alloc(roi.width * roi.height * 4);
  const fgAlphaMap = new Float32Array(roi.width * roi.height);

  for (let py = 0; py < roi.height; py++) {
    const ay = roi.y + py;
    for (let px = 0; px < roi.width; px++) {
      const ax = roi.x + px;
      const srcIdx = (ay * assetW + ax) * 4;
      const dstIdx = (py * roi.width + px) * 4;

      const r = origRaw.data[srcIdx];
      const g = origRaw.data[srcIdx + 1];
      const b = origRaw.data[srcIdx + 2];
      const a = origRaw.data[srcIdx + 3];

      let fgWeight = 1;
      if (!alreadyCutout) {
        const dist = Math.sqrt((r - bgR) ** 2 + (g - bgG) ** 2 + (b - bgB) ** 2);
        // Smooth matte transition between dist 20..52
        fgWeight = clamp((dist - 18) / 34, 0, 1);
      }
      fgAlphaMap[py * roi.width + px] = fgWeight;
      cutoutData[dstIdx] = r;
      cutoutData[dstIdx + 1] = g;
      cutoutData[dstIdx + 2] = b;
      cutoutData[dstIdx + 3] = Math.round(a * fgWeight);
    }
  }

  const cutoutPng = await sharp(cutoutData, {
    raw: { width: roi.width, height: roi.height, channels: 4 },
  })
    .png()
    .toBuffer();

  let healedSourcePng: Buffer | undefined;
  if (removeBackgroundFromSource) {
    const healed = Buffer.from(origRaw.data);
    const activeZones = lockZones.filter((z) => z.enabled);
    const invScaleX = layer.width / Math.max(1, assetW);
    const invScaleY = layer.height / Math.max(1, assetH);

    for (let py = 0; py < roi.height; py++) {
      const ay = roi.y + py;
      const cy = layer.y + ay * invScaleY;
      for (let px = 0; px < roi.width; px++) {
        const ax = roi.x + px;
        const cx = layer.x + ax * invScaleX;
        const fg = fgAlphaMap[py * roi.width + px];
        if (fg < 0.15) continue;
        if (activeZones.length > 0 && isPointLocked(cx, cy, activeZones)) continue;

        const idx = (ay * assetW + ax) * 4;
        if (alreadyCutout) {
          healed[idx + 3] = Math.round(healed[idx + 3] * (1 - fg));
        } else {
          // Bilinearly blend from opposite border pixels for smooth patch fill
          const leftIdx = (ay * assetW + Math.max(0, roi.x - 1)) * 4;
          const rightIdx = (ay * assetW + Math.min(assetW - 1, roi.x + roi.width)) * 4;
          const topIdx = (Math.max(0, roi.y - 1) * assetW + ax) * 4;
          const botIdx = (Math.min(assetH - 1, roi.y + roi.height) * assetW + ax) * 4;
          const tx = px / Math.max(1, roi.width - 1);
          const ty = py / Math.max(1, roi.height - 1);
          for (let c = 0; c < 3; c++) {
            const horiz = origRaw.data[leftIdx + c] * (1 - tx) + origRaw.data[rightIdx + c] * tx;
            const vert = origRaw.data[topIdx + c] * (1 - ty) + origRaw.data[botIdx + c] * ty;
            const fill = (horiz + vert) * 0.5;
            healed[idx + c] = Math.round(origRaw.data[idx + c] * (1 - fg) + fill * fg);
          }
        }
      }
    }
    healedSourcePng = await sharp(healed, {
      raw: { width: assetW, height: assetH, channels: 4 },
    })
      .png()
      .toBuffer();
  }

  return {
    cutoutPng,
    cutoutWidth: roi.width,
    cutoutHeight: roi.height,
    healedSourcePng,
  };
}

/**
 * Render an annotated full-canvas guide PNG showing the target ROI box (red)
 * and all active Lock Zones (amber hatched), useful for AI local-edit context.
 */
export async function renderAnnotatedGuide(
  compositePng: Buffer,
  width: number,
  height: number,
  roi: Rect,
  lockZones: LockZone[],
): Promise<Buffer> {
  const activeLocks = lockZones.filter((z) => z.enabled);
  const lockSvg = activeLocks
    .map((z) => {
      const { x, y, width: zw, height: zh } = z.bounds;
      const shape =
        z.shape === 'ellipse'
          ? `<ellipse cx="${x + zw / 2}" cy="${y + zh / 2}" rx="${zw / 2}" ry="${zh / 2}" fill="url(#lockHatch)" stroke="#f59e0b" stroke-width="3" />`
          : `<rect x="${x}" y="${y}" width="${zw}" height="${zh}" fill="url(#lockHatch)" stroke="#f59e0b" stroke-width="3" />`;
      return `${shape}
        <rect x="${x}" y="${Math.max(0, y - 24)}" width="130" height="22" rx="4" fill="#f59e0b" />
        <text x="${x + 8}" y="${Math.max(15, y - 8)}" fill="#111827" font-family="system-ui, sans-serif" font-size="12" font-weight="700">LOCK: ${escapeXml(z.name.slice(0, 12))}</text>`;
    })
    .join('\n');

  const overlaySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <pattern id="lockHatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="12" stroke="rgba(245,158,11,0.55)" stroke-width="4" />
      </pattern>
    </defs>
    ${lockSvg}
    <rect x="${roi.x}" y="${roi.y}" width="${roi.width}" height="${roi.height}" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" stroke-width="4" stroke-dasharray="10 6" />
    <rect x="${roi.x}" y="${Math.max(0, roi.y - 26)}" width="168" height="24" rx="4" fill="#0284c7" />
    <text x="${roi.x + 8}" y="${Math.max(16, roi.y - 9)}" fill="#ffffff" font-family="system-ui, sans-serif" font-size="13" font-weight="700">EDIT ROI ${roi.width}x${roi.height}</text>
  </svg>`;

  return sharp(compositePng)
    .composite([{ input: Buffer.from(overlaySvg), left: 0, top: 0 }])
    .png()
    .toBuffer();
}

/**
 * Pixel-by-pixel diff between two revision composite PNGs, returning exact metrics
 * (including locked-area drift verification) and a translucent Diff Heatmap PNG.
 */
export async function computeRevisionDiff(
  fromPng: Buffer,
  toPng: Buffer,
  fromRevId: string,
  toRevId: string,
  lockZones: LockZone[],
): Promise<{ metrics: DiffMetrics; heatmapPng: Buffer }> {
  const aRaw = await sharp(fromPng).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = aRaw.info.width;
  const h = aRaw.info.height;
  const bRaw = await sharp(toPng)
    .ensureAlpha()
    .resize(w, h, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const heat = Buffer.alloc(w * h * 4);
  const activeZones = lockZones.filter((z) => z.enabled);

  let changedPixels = 0;
  let lockedPixelsTotal = 0;
  let lockedAreaDriftPixels = 0;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const dr = Math.abs(bRaw.data[idx] - aRaw.data[idx]);
      const dg = Math.abs(bRaw.data[idx + 1] - aRaw.data[idx + 1]);
      const db = Math.abs(bRaw.data[idx + 2] - aRaw.data[idx + 2]);
      const da = Math.abs(bRaw.data[idx + 3] - aRaw.data[idx + 3]);
      const maxDelta = Math.max(dr, dg, db, da);
      const locked = activeZones.length > 0 && isPointLocked(x, y, activeZones);

      if (locked) lockedPixelsTotal++;

      if (maxDelta > 4) {
        changedPixels++;
        if (locked) lockedAreaDriftPixels++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;

        const intensity = clamp(maxDelta / 90, 0.35, 1);
        if (locked) {
          // Amber-red alert if locked area drifted
          heat[idx] = 245;
          heat[idx + 1] = 158;
          heat[idx + 2] = 11;
          heat[idx + 3] = Math.round(235 * intensity);
        } else {
          // Vivid magenta-rose for intentional changes
          heat[idx] = 244;
          heat[idx + 1] = 63;
          heat[idx + 2] = 94;
          heat[idx + 3] = Math.round(220 * intensity);
        }
      } else {
        // Subtle dim for unchanged pixels
        heat[idx] = 15;
        heat[idx + 1] = 23;
        heat[idx + 2] = 42;
        heat[idx + 3] = locked ? 24 : 85;
      }
    }
  }

  const totalPixels = w * h;
  const changedPercent = Number(((changedPixels / Math.max(1, totalPixels)) * 100).toFixed(2));
  const changedBBox: Rect | null =
    maxX >= minX && maxY >= minY
      ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
      : null;

  const heatmapPng = await sharp(heat, {
    raw: { width: w, height: h, channels: 4 },
  })
    .png()
    .toBuffer();

  return {
    metrics: {
      fromRevId,
      toRevId,
      changedPixels,
      totalPixels,
      changedPercent,
      lockedPixelsTotal,
      lockedAreaDriftPixels,
      changedBBox,
    },
    heatmapPng,
  };
}
