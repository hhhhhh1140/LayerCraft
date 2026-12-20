export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'soft-light';

export type LayerType = 'image' | 'text' | 'shape';

export interface BaseLayer {
  id: string;
  name: string;
  type: LayerType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees
  opacity: number; // 0..1
  visible: boolean;
  locked: boolean;
  blendMode: BlendMode;
  tags?: string[];
  notes?: string;
}

export interface ImageFilters {
  brightness: number; // 0.2..2.0, default 1
  contrast: number; // 0.2..2.0, default 1
  saturation: number; // 0..2.5, default 1
  hue: number; // -180..180, default 0
  blur: number; // 0..40, default 0
}

export interface ImageLayer extends BaseLayer {
  type: 'image';
  assetId: string;
  naturalWidth: number;
  naturalHeight: number;
  borderRadius: number;
  fit: 'cover' | 'contain' | 'fill';
  filters: ImageFilters;
}

export interface TextLayer extends BaseLayer {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number; // 300..900
  color: string;
  align: 'left' | 'center' | 'right';
  lineHeight: number; // multiplier e.g. 1.25
  letterSpacing: number; // px
  strokeColor?: string;
  strokeWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  backgroundColor?: string;
  backgroundPaddingX?: number;
  backgroundPaddingY?: number;
  backgroundRadius?: number;
}

export type ShapeKind = 'rect' | 'ellipse' | 'badge' | 'line';

export interface ShapeLayer extends BaseLayer {
  type: 'shape';
  shapeKind: ShapeKind;
  fill: string;
  gradientTo?: string;
  gradientAngle?: number;
  strokeColor?: string;
  strokeWidth?: number;
  borderRadius: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetY?: number;
}

export type Layer = ImageLayer | TextLayer | ShapeLayer;

export interface DetectedObject {
  id: string;
  layerId: string;
  label: string;
  category: string;
  confidence: number;
  bbox: Rect; // in canvas coordinates
  localBbox: Rect; // in layer-local coordinates
  centroid: { x: number; y: number };
  dominantColor: string;
  pixelCoverage: number; // 0..1
  source: 'auto' | 'agent' | 'user';
  extractedLayerId?: string;
}

export interface LockZone {
  id: string;
  name: string;
  shape: 'rect' | 'ellipse';
  bounds: Rect; // canvas coordinates
  enabled: boolean;
  color: string;
  reason?: string;
  sourceObjectId?: string;
}

export interface RevisionSnapshot {
  id: string;
  index: number;
  label: string;
  actor: 'user' | 'agent' | 'system';
  timestamp: string;
  summary: string;
  layerCount: number;
  lockZoneCount: number;
  changedPercent?: number;
  lockedPixelsProtected?: number;
}

export interface DiffMetrics {
  fromRevId: string;
  toRevId: string;
  changedPixels: number;
  totalPixels: number;
  changedPercent: number;
  lockedPixelsTotal: number;
  lockedAreaDriftPixels: number;
  changedBBox: Rect | null;
}

export type TemplateKind =
  | 'blank'
  | 'ecommerce_hero'
  | 'event_poster'
  | 'social_cover'
  | 'ad_banner';

export interface CanvasProject {
  id: string;
  name: string;
  template: TemplateKind;
  width: number;
  height: number;
  backgroundColor: string;
  safeMargin: number;
  gridSize: number;
  createdAt: string;
  updatedAt: string;
  layers: Layer[]; // bottom -> top (z-order)
  objects: DetectedObject[];
  lockZones: LockZone[];
  revisions: RevisionSnapshot[];
  activeRevisionId: string;
  selectedLayerId?: string | null;
  activeRoi?: Rect | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  template: TemplateKind;
  width: number;
  height: number;
  layerCount: number;
  lockZoneCount: number;
  revisionCount: number;
  updatedAt: string;
}

export type AlignPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface LocalAdjustmentParams {
  brightness?: number; // -1..1
  contrast?: number; // -1..1
  saturation?: number; // -1..1
  hueShift?: number; // -180..180
  blur?: number; // 0..25
  tintColor?: string; // hex
  tintStrength?: number; // 0..1
  featherPx?: number; // 0..64
}
