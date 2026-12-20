import sharp from 'sharp';
import type {
  CanvasProject,
  DetectedObject,
  Layer,
  LockZone,
  TemplateKind,
} from '../shared/types.js';

export interface TemplateBuildResult {
  project: Omit<CanvasProject, 'revisions' | 'activeRevisionId'>;
  assets: Array<{ id: string; buffer: Buffer }>;
}

async function svgToPng(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Generates crisp, studio-grade starter artwork PNGs & layered project documents
 * for e-commerce, posters, social covers, and ad banners.
 */
export async function buildTemplateProject(
  id: string,
  name: string,
  template: TemplateKind,
  customWidth?: number,
  customHeight?: number,
): Promise<TemplateBuildResult> {
  const now = new Date().toISOString();

  if (template === 'ecommerce_hero') {
    const width = customWidth || 800;
    const height = customHeight || 800;

    // 1. Studio backdrop raster asset
    const backdropSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 800 800">
      <defs>
        <radialGradient id="studioBg" cx="52%" cy="42%" r="68%">
          <stop offset="0%" stop-color="#fdf4ec" />
          <stop offset="52%" stop-color="#f3dfcf" />
          <stop offset="100%" stop-color="#dfc2ab" />
        </radialGradient>
        <radialGradient id="halo" cx="50%" cy="46%" r="36%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.88" />
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="podiumTop" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#fffaf5" />
          <stop offset="100%" stop-color="#e8d4c4" />
        </linearGradient>
        <linearGradient id="podiumSide" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#d8bea8" />
          <stop offset="100%" stop-color="#b9977c" />
        </linearGradient>
        <filter id="softBlur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
      </defs>
      <rect width="800" height="800" fill="url(#studioBg)" />
      <circle cx="400" cy="360" r="290" fill="url(#halo)" />
      <!-- Soft botanical shadow accents on corners -->
      <ellipse cx="110" cy="180" rx="140" ry="44" transform="rotate(-24 110 180)" fill="#b99174" opacity="0.16" filter="url(#softBlur)" />
      <ellipse cx="705" cy="240" rx="135" ry="42" transform="rotate(26 705 240)" fill="#b99174" opacity="0.14" filter="url(#softBlur)" />
      <!-- Minimalist stone podium -->
      <rect x="190" y="612" width="420" height="190" fill="url(#podiumSide)" />
      <ellipse cx="400" cy="612" rx="210" ry="38" fill="url(#podiumTop)" />
      <ellipse cx="400" cy="616" rx="115" ry="18" fill="#8b664b" opacity="0.22" filter="url(#softBlur)" />
    </svg>`;

    // 2. Luxury serum bottle product raster asset (transparent background!)
    const bottleSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="440" viewBox="0 0 320 440">
      <defs>
        <linearGradient id="glassBody" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#7c3f1d" />
          <stop offset="22%" stop-color="#c9743a" />
          <stop offset="48%" stop-color="#f2b272" />
          <stop offset="76%" stop-color="#b25e28" />
          <stop offset="100%" stop-color="#602e13" />
        </linearGradient>
        <linearGradient id="glassHighlight" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.72" />
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0.0" />
        </linearGradient>
        <linearGradient id="goldCap" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#8b6b33" />
          <stop offset="30%" stop-color="#f6e09e" />
          <stop offset="55%" stop-color="#c9a04d" />
          <stop offset="82%" stop-color="#fae9b7" />
          <stop offset="100%" stop-color="#6c5020" />
        </linearGradient>
        <linearGradient id="labelPaper" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#fffdf9" />
          <stop offset="100%" stop-color="#f5ede2" />
        </linearGradient>
      </defs>
      <!-- Dropper rubber bulb -->
      <path d="M132 76 C132 24 188 24 188 76 Z" fill="#1e1b18" />
      <path d="M142 66 C142 38 156 36 160 36 C152 44 150 56 150 66 Z" fill="#ffffff" opacity="0.2" />
      <!-- Gold ribbed collar -->
      <rect x="120" y="76" width="80" height="36" rx="6" fill="url(#goldCap)" />
      <line x1="122" y1="88" x2="198" y2="88" stroke="#8b6b33" stroke-width="1.5" opacity="0.5" />
      <line x1="122" y1="100" x2="198" y2="100" stroke="#8b6b33" stroke-width="1.5" opacity="0.5" />
      <!-- Glass shoulder & body -->
      <path d="M126 112 L194 112 C220 128 242 156 242 192 L242 388 C242 408 226 420 206 420 L114 420 C94 420 78 408 78 388 L78 192 C78 156 100 128 126 112 Z" fill="url(#glassBody)" />
      <!-- Thick glass bottom refraction -->
      <path d="M84 378 L236 378 L236 392 C236 406 224 414 206 414 L114 414 C96 414 84 406 84 392 Z" fill="#46200d" opacity="0.48" />
      <!-- Specular highlight -->
      <path d="M96 184 C98 154 116 132 134 122 L148 124 C132 138 120 158 118 188 L118 394 L96 394 Z" fill="url(#glassHighlight)" />
      <rect x="218" y="182" width="10" height="202" rx="5" fill="#ffffff" opacity="0.24" />
      <!-- Luxury Cream Label -->
      <rect x="92" y="206" width="136" height="148" rx="4" fill="url(#labelPaper)" />
      <rect x="98" y="212" width="124" height="136" rx="2" fill="none" stroke="#c8a77b" stroke-width="1.2" />
      <text x="160" y="246" text-anchor="middle" font-family="Georgia, serif" font-size="13" letter-spacing="3" fill="#8f6b43">AURORA</text>
      <text x="160" y="278" text-anchor="middle" font-family="PingFang SC, system-ui, sans-serif" font-size="19" font-weight="700" fill="#231812">玻色因精华</text>
      <line x1="126" y1="292" x2="194" y2="292" stroke="#d1b593" stroke-width="1" />
      <text x="160" y="314" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" letter-spacing="1.5" fill="#7c634d">BOTANICAL SERUM</text>
      <text x="160" y="334" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" fill="#9a826c">50ml · 1.7 fl.oz</text>
    </svg>`;

    const [backdropBuf, bottleBuf] = await Promise.all([
      svgToPng(backdropSvg),
      svgToPng(bottleSvg),
    ]);

    const layers: Layer[] = [
      {
        id: 'layer_bg',
        name: '影棚背景 (Studio Backdrop)',
        type: 'image',
        assetId: 'asset_bg',
        naturalWidth: width,
        naturalHeight: height,
        x: 0,
        y: 0,
        width,
        height,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        borderRadius: 0,
        fit: 'cover',
        filters: { brightness: 1, contrast: 1, saturation: 1, hue: 0, blur: 0 },
      },
      {
        id: 'layer_product',
        name: '商品主体 - 精华液瓶',
        type: 'image',
        assetId: 'asset_product',
        naturalWidth: 320,
        naturalHeight: 440,
        x: 240,
        y: 200,
        width: 320,
        height: 440,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        borderRadius: 0,
        fit: 'contain',
        filters: { brightness: 1, contrast: 1, saturation: 1, hue: 0, blur: 0 },
        tags: ['product', 'hero'],
      },
      {
        id: 'layer_badge_bg',
        name: '右上角促销徽章底',
        type: 'shape',
        shapeKind: 'badge',
        x: 572,
        y: 52,
        width: 176,
        height: 48,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        fill: '#be123c',
        gradientTo: '#e11d48',
        gradientAngle: 135,
        borderRadius: 24,
        shadowColor: 'rgba(190,18,60,0.28)',
        shadowBlur: 14,
        shadowOffsetY: 6,
      },
      {
        id: 'layer_badge_txt',
        name: '促销角标文字',
        type: 'text',
        x: 572,
        y: 52,
        width: 176,
        height: 48,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '双11 限时礼遇',
        fontFamily: 'PingFang SC',
        fontSize: 20,
        fontWeight: 700,
        color: '#ffffff',
        align: 'center',
        lineHeight: 1.2,
        letterSpacing: 1,
      },
      {
        id: 'layer_title',
        name: '主标题文字',
        type: 'text',
        x: 52,
        y: 54,
        width: 480,
        height: 76,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '28天焕亮 · 紧致修护精华',
        fontFamily: 'PingFang SC',
        fontSize: 40,
        fontWeight: 800,
        color: '#2b1911',
        align: 'left',
        lineHeight: 1.18,
        letterSpacing: 0.5,
      },
      {
        id: 'layer_subtitle',
        name: '卖点副标题',
        type: 'text',
        x: 54,
        y: 126,
        width: 440,
        height: 44,
        rotation: 0,
        opacity: 0.9,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '15% 玻色因溶液 · 敏感肌安心可用',
        fontFamily: 'PingFang SC',
        fontSize: 22,
        fontWeight: 500,
        color: '#6b4735',
        align: 'left',
        lineHeight: 1.3,
        letterSpacing: 0.5,
      },
      {
        id: 'layer_price_pill',
        name: '价格利益点胶囊',
        type: 'text',
        x: 52,
        y: 676,
        width: 310,
        height: 68,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '到手价 ¥299  买50ml送30ml',
        fontFamily: 'PingFang SC',
        fontSize: 22,
        fontWeight: 700,
        color: '#fff8f1',
        align: 'center',
        lineHeight: 1.2,
        letterSpacing: 0.5,
        backgroundColor: '#231610',
        backgroundRadius: 34,
        backgroundPaddingX: 20,
        backgroundPaddingY: 12,
      },
      {
        id: 'layer_brand_tag',
        name: '品牌落款',
        type: 'text',
        x: 540,
        y: 690,
        width: 210,
        height: 44,
        rotation: 0,
        opacity: 0.85,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: 'AURORA LABS',
        fontFamily: 'Inter',
        fontSize: 18,
        fontWeight: 700,
        color: '#523426',
        align: 'right',
        lineHeight: 1.2,
        letterSpacing: 3,
      },
    ];

    const lockZones: LockZone[] = [
      {
        id: 'lock_product_hero',
        name: '保护商品主体 (瓶身不许改)',
        shape: 'rect',
        bounds: { x: 298, y: 218, width: 206, height: 408 },
        enabled: true,
        color: '#f59e0b',
        reason: '保护电商主图商品瓶身与标签细节，防止 AI 局部编辑误改产品外观',
      },
    ];

    const objects: DetectedObject[] = [
      {
        id: 'obj_product_bottle',
        layerId: 'layer_product',
        label: '玻色因精华液瓶',
        category: '核心商品主体',
        confidence: 0.98,
        bbox: { x: 316, y: 224, width: 168, height: 396 },
        localBbox: { x: 76, y: 24, width: 168, height: 396 },
        centroid: { x: 400, y: 422 },
        dominantColor: '#c9743a',
        pixelCoverage: 0.42,
        source: 'agent',
      },
    ];

    return {
      project: {
        id,
        name: name || '电商主图 - 玻色因精华',
        template,
        width,
        height,
        backgroundColor: '#f3dfcf',
        safeMargin: 48,
        gridSize: 20,
        createdAt: now,
        updatedAt: now,
        layers,
        objects,
        lockZones,
        selectedLayerId: 'layer_title',
        activeRoi: null,
      },
      assets: [
        { id: 'asset_bg', buffer: backdropBuf },
        { id: 'asset_product', buffer: bottleBuf },
      ],
    };
  }

  if (template === 'event_poster') {
    const width = customWidth || 900;
    const height = customHeight || 1200;

    const posterBgSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 900 1200">
      <defs>
        <linearGradient id="nightBg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#090d1a" />
          <stop offset="50%" stop-color="#141e38" />
          <stop offset="100%" stop-color="#0a1120" />
        </linearGradient>
        <radialGradient id="orbCyan" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.72" />
          <stop offset="55%" stop-color="#6366f1" stop-opacity="0.32" />
          <stop offset="100%" stop-color="#6366f1" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="orbPink" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.58" />
          <stop offset="100%" stop-color="#f43f5e" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="900" height="1200" fill="url(#nightBg)" />
      <circle cx="450" cy="540" r="360" fill="url(#orbCyan)" />
      <circle cx="670" cy="760" r="240" fill="url(#orbPink)" />
      <g stroke="#ffffff" stroke-opacity="0.06" stroke-width="1">
        <line x1="0" y1="200" x2="900" y2="200" />
        <line x1="0" y1="400" x2="900" y2="400" />
        <line x1="0" y1="600" x2="900" y2="600" />
        <line x1="0" y1="800" x2="900" y2="800" />
        <line x1="0" y1="1000" x2="900" y2="1000" />
        <line x1="225" y1="0" x2="225" y2="1200" />
        <line x1="450" y1="0" x2="450" y2="1200" />
        <line x1="675" y1="0" x2="675" y2="1200" />
      </g>
      <!-- Geometric centerpiece prism -->
      <polygon points="450,350 640,560 450,770 260,560" fill="none" stroke="#7dd3fc" stroke-width="2.5" opacity="0.6" />
      <polygon points="450,390 600,560 450,730 300,560" fill="#38bdf8" fill-opacity="0.12" stroke="#c084fc" stroke-width="2" />
      <circle cx="450" cy="560" r="76" fill="#0f172a" stroke="#38bdf8" stroke-width="2.5" />
      <circle cx="450" cy="560" r="38" fill="#38bdf8" opacity="0.9" />
    </svg>`;

    const bgBuf = await svgToPng(posterBgSvg);

    const layers: Layer[] = [
      {
        id: 'layer_poster_bg',
        name: '主视觉背景层',
        type: 'image',
        assetId: 'asset_poster_bg',
        naturalWidth: width,
        naturalHeight: height,
        x: 0,
        y: 0,
        width,
        height,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        borderRadius: 0,
        fit: 'cover',
        filters: { brightness: 1, contrast: 1, saturation: 1, hue: 0, blur: 0 },
      },
      {
        id: 'layer_kicker',
        name: '顶部标签文字',
        type: 'text',
        x: 68,
        y: 72,
        width: 310,
        height: 46,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '2026 AI DESIGN SUMMIT',
        fontFamily: 'Inter',
        fontSize: 18,
        fontWeight: 700,
        color: '#bae6fd',
        align: 'center',
        lineHeight: 1.2,
        letterSpacing: 2,
        backgroundColor: 'rgba(56,189,248,0.18)',
        backgroundRadius: 23,
      },
      {
        id: 'layer_headline',
        name: '海报大标题',
        type: 'text',
        x: 68,
        y: 146,
        width: 764,
        height: 170,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: 'AI 原生设计工作流\n重构创意生产边界',
        fontFamily: 'PingFang SC',
        fontSize: 64,
        fontWeight: 800,
        color: '#f8fafc',
        align: 'left',
        lineHeight: 1.2,
        letterSpacing: 1,
      },
      {
        id: 'layer_info_card',
        name: '底部信息底板',
        type: 'shape',
        shapeKind: 'rect',
        x: 68,
        y: 910,
        width: 764,
        height: 210,
        rotation: 0,
        opacity: 0.92,
        visible: true,
        locked: false,
        blendMode: 'normal',
        fill: '#0f172a',
        strokeColor: '#334155',
        strokeWidth: 2,
        borderRadius: 24,
      },
      {
        id: 'layer_date_loc',
        name: '时间地点文案',
        type: 'text',
        x: 104,
        y: 946,
        width: 480,
        height: 136,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '12月28日 · 上海西岸艺术中心\n早鸟票限时开放报名',
        fontFamily: 'PingFang SC',
        fontSize: 28,
        fontWeight: 700,
        color: '#f1f5f9',
        align: 'left',
        lineHeight: 1.45,
        letterSpacing: 0.5,
      },
      {
        id: 'layer_cta_btn',
        name: '报名按钮文字',
        type: 'text',
        x: 604,
        y: 984,
        width: 196,
        height: 62,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '立即预约席位',
        fontFamily: 'PingFang SC',
        fontSize: 22,
        fontWeight: 700,
        color: '#0f172a',
        align: 'center',
        lineHeight: 1.2,
        letterSpacing: 1,
        backgroundColor: '#38bdf8',
        backgroundRadius: 31,
      },
    ];

    return {
      project: {
        id,
        name: name || '活动海报 - AI 设计峰会',
        template,
        width,
        height,
        backgroundColor: '#090d1a',
        safeMargin: 64,
        gridSize: 20,
        createdAt: now,
        updatedAt: now,
        layers,
        objects: [],
        lockZones: [
          {
            id: 'lock_center_prism',
            name: '保护中心视觉图形',
            shape: 'ellipse',
            bounds: { x: 250, y: 345, width: 400, height: 430 },
            enabled: true,
            color: '#f59e0b',
            reason: '保持主视觉棱镜几何结构稳定',
          },
        ],
        selectedLayerId: 'layer_headline',
        activeRoi: null,
      },
      assets: [{ id: 'asset_poster_bg', buffer: bgBuf }],
    };
  }

  if (template === 'social_cover') {
    const width = customWidth || 900;
    const height = customHeight || 1200;
    const coverBgSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 900 1200">
      <defs>
        <linearGradient id="xhsBg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#fefce8" />
          <stop offset="50%" stop-color="#fef3c7" />
          <stop offset="100%" stop-color="#fde68a" />
        </linearGradient>
      </defs>
      <rect width="900" height="1200" fill="url(#xhsBg)" />
      <rect x="64" y="340" width="772" height="620" rx="36" fill="#ffffff" />
      <rect x="92" y="368" width="716" height="440" rx="24" fill="#1e293b" />
      <circle cx="290" cy="590" r="110" fill="#fb7185" opacity="0.88" />
      <circle cx="520" cy="560" r="130" fill="#38bdf8" opacity="0.82" />
      <rect x="330" y="510" width="240" height="160" rx="20" fill="#ffffff" fill-opacity="0.18" stroke="#ffffff" stroke-width="2" />
    </svg>`;
    const bgBuf = await svgToPng(coverBgSvg);

    const layers: Layer[] = [
      {
        id: 'layer_social_bg',
        name: '封面视觉底图',
        type: 'image',
        assetId: 'asset_social_bg',
        naturalWidth: width,
        naturalHeight: height,
        x: 0,
        y: 0,
        width,
        height,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        borderRadius: 0,
        fit: 'cover',
        filters: { brightness: 1, contrast: 1, saturation: 1, hue: 0, blur: 0 },
      },
      {
        id: 'layer_social_tag',
        name: '爆款标签贴纸',
        type: 'text',
        x: 68,
        y: 74,
        width: 260,
        height: 54,
        rotation: -2,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '🔥 设计师私藏工具',
        fontFamily: 'PingFang SC',
        fontSize: 22,
        fontWeight: 800,
        color: '#ffffff',
        align: 'center',
        lineHeight: 1.2,
        letterSpacing: 1,
        backgroundColor: '#ef4444',
        backgroundRadius: 27,
      },
      {
        id: 'layer_social_title',
        name: '封面大字标题',
        type: 'text',
        x: 68,
        y: 146,
        width: 764,
        height: 170,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: 'AI 改图再也不会\n把别的地方改崩了！',
        fontFamily: 'PingFang SC',
        fontSize: 62,
        fontWeight: 900,
        color: '#1c1917',
        align: 'left',
        lineHeight: 1.2,
        letterSpacing: 0.5,
      },
      {
        id: 'layer_social_caption',
        name: '卡片底部标注',
        type: 'text',
        x: 96,
        y: 836,
        width: 708,
        height: 92,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '独立图层 × 锁定区域 × 像素级对比，一次搞定电商和海报迭代',
        fontFamily: 'PingFang SC',
        fontSize: 28,
        fontWeight: 700,
        color: '#334155',
        align: 'left',
        lineHeight: 1.35,
        letterSpacing: 0.5,
      },
    ];

    return {
      project: {
        id,
        name: name || '小红书封面 - 设计师种草',
        template,
        width,
        height,
        backgroundColor: '#fef3c7',
        safeMargin: 60,
        gridSize: 20,
        createdAt: now,
        updatedAt: now,
        layers,
        objects: [],
        lockZones: [],
        selectedLayerId: 'layer_social_title',
        activeRoi: null,
      },
      assets: [{ id: 'asset_social_bg', buffer: bgBuf }],
    };
  }

  if (template === 'ad_banner') {
    const width = customWidth || 1200;
    const height = customHeight || 628;
    const bannerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1200 628">
      <defs>
        <linearGradient id="adBg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0f172a" />
          <stop offset="60%" stop-color="#1e1b4b" />
          <stop offset="100%" stop-color="#312e81" />
        </linearGradient>
      </defs>
      <rect width="1200" height="628" fill="url(#adBg)" />
      <circle cx="960" cy="314" r="240" fill="#818cf8" opacity="0.24" />
      <rect x="730" y="96" width="380" height="436" rx="28" fill="#1e293b" stroke="#6366f1" stroke-width="2" />
      <rect x="764" y="136" width="312" height="190" rx="16" fill="#4f46e5" opacity="0.55" />
      <rect x="764" y="352" width="190" height="24" rx="12" fill="#e2e8f0" opacity="0.85" />
      <rect x="764" y="394" width="276" height="18" rx="9" fill="#94a3b8" opacity="0.6" />
      <rect x="764" y="450" width="150" height="48" rx="24" fill="#38bdf8" />
    </svg>`;
    const bgBuf = await svgToPng(bannerSvg);

    const layers: Layer[] = [
      {
        id: 'layer_ad_bg',
        name: '广告背景与右侧展示图',
        type: 'image',
        assetId: 'asset_ad_bg',
        naturalWidth: width,
        naturalHeight: height,
        x: 0,
        y: 0,
        width,
        height,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        borderRadius: 0,
        fit: 'cover',
        filters: { brightness: 1, contrast: 1, saturation: 1, hue: 0, blur: 0 },
      },
      {
        id: 'layer_ad_headline',
        name: '核心卖点标题',
        type: 'text',
        x: 72,
        y: 120,
        width: 600,
        height: 170,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '像设计师一样\n精准控制每一次 AI 改图',
        fontFamily: 'PingFang SC',
        fontSize: 52,
        fontWeight: 800,
        color: '#ffffff',
        align: 'left',
        lineHeight: 1.24,
        letterSpacing: 0.5,
      },
      {
        id: 'layer_ad_sub',
        name: '副标题说明',
        type: 'text',
        x: 72,
        y: 314,
        width: 560,
        height: 84,
        rotation: 0,
        opacity: 0.9,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '独立图层 · 局部编辑 · 锁定区域零漂移',
        fontFamily: 'PingFang SC',
        fontSize: 26,
        fontWeight: 500,
        color: '#c7d2fe',
        align: 'left',
        lineHeight: 1.35,
        letterSpacing: 0.5,
      },
      {
        id: 'layer_ad_cta',
        name: 'CTA 行动按钮',
        type: 'text',
        x: 72,
        y: 444,
        width: 240,
        height: 66,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        blendMode: 'normal',
        text: '免费开始体验 →',
        fontFamily: 'PingFang SC',
        fontSize: 24,
        fontWeight: 700,
        color: '#0f172a',
        align: 'center',
        lineHeight: 1.2,
        letterSpacing: 0.5,
        backgroundColor: '#38bdf8',
        backgroundRadius: 33,
      },
    ];

    return {
      project: {
        id,
        name: name || '广告横幅 - 信息流投放',
        template,
        width,
        height,
        backgroundColor: '#0f172a',
        safeMargin: 56,
        gridSize: 20,
        createdAt: now,
        updatedAt: now,
        layers,
        objects: [],
        lockZones: [
          {
            id: 'lock_ad_mockup',
            name: '保护右侧产品界面',
            shape: 'rect',
            bounds: { x: 726, y: 92, width: 388, height: 444 },
            enabled: true,
            color: '#f59e0b',
            reason: '保持产品 UI 展示区不被修改',
          },
        ],
        selectedLayerId: 'layer_ad_headline',
        activeRoi: null,
      },
      assets: [{ id: 'asset_ad_bg', buffer: bgBuf }],
    };
  }

  // Blank canvas
  const width = customWidth || 1024;
  const height = customHeight || 1024;
  return {
    project: {
      id,
      name: name || '未命名画布',
      template: 'blank',
      width,
      height,
      backgroundColor: '#111827',
      safeMargin: 48,
      gridSize: 20,
      createdAt: now,
      updatedAt: now,
      layers: [],
      objects: [],
      lockZones: [],
      selectedLayerId: null,
      activeRoi: null,
    },
    assets: [],
  };
}
