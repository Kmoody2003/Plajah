// layerStyleUtils — shared Photoshop-style Layer Effects (fx), Copy/Paste Layer Style,
// and PSD text-preview retirement helpers used across Tutto (TelaVector, StudioCanvas,
// TelaImage, LayerTreePanel, and telaOps).
import type { TelaBlendMode, TelaImageLayer, TelaVectorObject } from '../../types';
import type { LayerStyleSpec } from './geometry/materials/filters';

export type LayerEffectKey =
  | 'dropShadow'
  | 'innerShadow'
  | 'outerGlow'
  | 'innerGlow'
  | 'stroke'
  | 'overlay'
  | 'bevel'
  | 'satin';

export const DEFAULT_LAYER_EFFECTS: {
  dropShadow: NonNullable<LayerStyleSpec['dropShadow']>;
  innerShadow: NonNullable<LayerStyleSpec['innerShadow']>;
  outerGlow: NonNullable<LayerStyleSpec['outerGlow']>;
  innerGlow: NonNullable<LayerStyleSpec['innerGlow']>;
  stroke: NonNullable<LayerStyleSpec['stroke']>;
  overlay: NonNullable<LayerStyleSpec['overlay']>;
  bevel: NonNullable<LayerStyleSpec['bevel']>;
  satin: NonNullable<LayerStyleSpec['satin']>;
} = {
  dropShadow: { color: '#000000', opacity: 0.45, dx: 0, dy: 8, blur: 10, spread: 0 },
  innerShadow: { color: '#000000', opacity: 0.42, dx: 0, dy: 4, blur: 8, choke: 0, blend: 'multiply' },
  outerGlow: { color: '#00DAF3', opacity: 0.72, blur: 14, spread: 2 },
  innerGlow: { color: '#D0BCFF', opacity: 0.65, blur: 10, choke: 0, center: false, blend: 'screen' },
  stroke: { color: '#6B0099', opacity: 1, size: 3, position: 'outside' },
  overlay: { color: '#D40055', opacity: 0.45, blend: 'normal' },
  bevel: {
    size: 6,
    soften: 2,
    angle: 120,
    altitude: 35,
    highlight: '#FFFFFF',
    highlightOpacity: 0.7,
    shadow: '#000000',
    shadowOpacity: 0.55,
    highlightBlend: 'screen',
    shadowBlend: 'multiply',
  },
  satin: { color: '#6B0099', opacity: 0.38, dx: 4, dy: 4, blur: 8, blend: 'multiply' },
};

/** Parse the LayerStyleSpec stored on a vector object (if any). */
export function getVectorLayerStyle(o?: TelaVectorObject | null): LayerStyleSpec {
  if (!o) return {};
  if (o.geom?.material?.preset === 'layerStyle') {
    const raw = o.geom.material.params?.style;
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed as LayerStyleSpec;
      } catch {
        // Ignore malformed JSON
      }
    }
  }
  return {};
}

/** Whether a LayerStyleSpec has any active effect (or fillOpacity < 1). */
export function hasAnyLayerEffect(st?: LayerStyleSpec | null): boolean {
  if (!st) return false;
  return !!(
    st.dropShadow ||
    st.innerShadow ||
    st.outerGlow ||
    st.innerGlow ||
    st.stroke ||
    st.overlay ||
    st.gradient ||
    st.pattern ||
    st.satin ||
    st.bevel ||
    (typeof st.fillOpacity === 'number' && st.fillOpacity < 0.999)
  );
}

/** Count how many discrete fx effects are active on a LayerStyleSpec. */
export function countLayerEffects(st?: LayerStyleSpec | null): number {
  if (!st) return 0;
  let n = 0;
  if (st.dropShadow) n++;
  if (st.innerShadow) n++;
  if (st.outerGlow) n++;
  if (st.innerGlow) n++;
  if (st.stroke) n++;
  if (st.overlay) n++;
  if (st.gradient) n++;
  if (st.pattern) n++;
  if (st.satin) n++;
  if (st.bevel) n++;
  return n;
}

/** Count active visual effects on a vector object (fx stack + legacy shadow/blur). */
export function countVectorEffects(o?: TelaVectorObject | null): number {
  if (!o) return 0;
  const st = getVectorLayerStyle(o);
  let n = countLayerEffects(st);
  if (!st.dropShadow && o.shadow) n++;
  if (o.blur && o.blur > 0) n++;
  return n;
}

/** Count active visual effects on a raster image layer. */
export function countImageLayerEffects(l?: TelaImageLayer | null): number {
  if (!l) return 0;
  let n = countLayerEffects(l.styles);
  if (l.adjust?.blur && l.adjust.blur > 0) n++;
  return n;
}

/** Produce a clean TelaVectorObject patch with the given LayerStyleSpec applied. */
export function patchVectorLayerStyle(o: TelaVectorObject, nextStyle: LayerStyleSpec): Partial<TelaVectorObject> {
  const active = hasAnyLayerEffect(nextStyle);
  const prevGeom = o.geom ? { ...o.geom } : { v: 1 as const };
  if (active) {
    prevGeom.material = {
      preset: 'layerStyle',
      params: { style: JSON.stringify(nextStyle) },
    };
    const patch: Partial<TelaVectorObject> = { geom: prevGeom };
    // Avoid double drop shadow if legacy shadow was present and fx dropShadow is active.
    if (nextStyle.dropShadow && o.shadow) patch.shadow = undefined;
    return patch;
  }
  if (prevGeom.material?.preset === 'layerStyle') {
    delete prevGeom.material;
  }
  const hasGeomKeys = Object.keys(prevGeom).some(k => k !== 'v' && (prevGeom as Record<string, unknown>)[k] !== undefined);
  return { geom: hasGeomKeys ? prevGeom : undefined };
}

/** Convert dx/dy offset into Photoshop-style angle (degrees) and distance (px). */
export function offsetToAngleDist(dx: number, dy: number): { angle: number; distance: number } {
  const distance = Math.round(Math.hypot(dx, dy) * 10) / 10;
  const angle = ((Math.round((Math.atan2(dy, dx) * 180) / Math.PI) % 360) + 360) % 360;
  return { angle, distance };
}

/** Convert Photoshop-style angle (degrees) and distance (px) into dx/dy. */
export function angleDistToOffset(angle: number, distance: number): { dx: number; dy: number } {
  const rad = (angle * Math.PI) / 180;
  return {
    dx: Math.round(Math.cos(rad) * distance * 10) / 10,
    dy: Math.round(Math.sin(rad) * distance * 10) / 10,
  };
}

// ── Copy / Paste / Clear Layer Style Clipboard ──────────────────────────────────────

export interface LayerStyleClipboard {
  sourceKind: 'VECTOR' | 'IMAGE';
  sourceObjectKind?: TelaVectorObject['kind'];
  layerStyle?: LayerStyleSpec;
  shadow?: TelaVectorObject['shadow'];
  blur?: number;
  opacity: number;
  blendMode: TelaBlendMode;
  // Shape / appearance properties (for pasting appearance or fallback when no fx active)
  fill?: string;
  gradient?: TelaVectorObject['gradient'];
  stroke?: string;
  strokeWidth?: number;
  strokeDash?: number[];
  rx?: number;
  // Typography properties (for text-to-text appearance paste)
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  fontStyle?: 'normal' | 'italic';
  textAlign?: TelaVectorObject['textAlign'];
  letterSpacing?: number;
  lineHeight?: number;
  textTransform?: TelaVectorObject['textTransform'];
  underline?: boolean;
  strike?: boolean;
  backgroundColor?: string;
  padding?: number;
  // Raster adjustments
  adjust?: TelaImageLayer['adjust'];
  copiedAt: number;
}

export function copyVectorLayerStyle(o: TelaVectorObject): LayerStyleClipboard {
  const st = getVectorLayerStyle(o);
  return {
    sourceKind: 'VECTOR',
    sourceObjectKind: o.kind,
    layerStyle: hasAnyLayerEffect(st) ? JSON.parse(JSON.stringify(st)) : undefined,
    shadow: o.shadow ? { ...o.shadow } : undefined,
    blur: o.blur,
    opacity: o.opacity ?? 1,
    blendMode: o.blendMode ?? 'normal',
    fill: o.fill,
    gradient: o.gradient ? JSON.parse(JSON.stringify(o.gradient)) : undefined,
    stroke: o.stroke,
    strokeWidth: o.strokeWidth,
    strokeDash: o.strokeDash ? [...o.strokeDash] : undefined,
    rx: o.rx,
    fontFamily: o.fontFamily,
    fontSize: o.fontSize,
    fontWeight: o.fontWeight,
    fontStyle: o.fontStyle,
    textAlign: o.textAlign,
    letterSpacing: o.letterSpacing,
    lineHeight: o.lineHeight,
    textTransform: o.textTransform,
    underline: o.underline,
    strike: o.strike,
    backgroundColor: o.backgroundColor,
    padding: o.padding,
    copiedAt: Date.now(),
  };
}

export function copyImageLayerStyle(layer: TelaImageLayer): LayerStyleClipboard {
  return {
    sourceKind: 'IMAGE',
    layerStyle: hasAnyLayerEffect(layer.styles) ? JSON.parse(JSON.stringify(layer.styles)) : undefined,
    blur: layer.adjust?.blur ?? 0,
    opacity: layer.opacity ?? 1,
    blendMode: layer.blend ?? 'normal',
    adjust: layer.adjust ? { ...layer.adjust } : undefined,
    copiedAt: Date.now(),
  };
}

/**
 * Paste a copied Layer Style onto a vector object.
 * - `mode === 'effects'` (default Photoshop behavior): pastes fx stack, shadow, blur,
 *   blendMode, opacity; if source had NO fx/shadow/blur and non-normal blend, also falls
 *   back to compatible shape/text appearance so Copy→Paste Style always does something useful.
 * - `mode === 'appearance'`: pastes both fx AND fill/stroke/typography appearance.
 */
export function pasteVectorLayerStyle(
  target: TelaVectorObject,
  clip: LayerStyleClipboard,
  mode: 'effects' | 'appearance' = 'effects',
): Partial<TelaVectorObject> {
  const stylePatch = clip.layerStyle
    ? patchVectorLayerStyle(target, JSON.parse(JSON.stringify(clip.layerStyle)))
    : patchVectorLayerStyle(target, {});

  const patch: Partial<TelaVectorObject> = {
    ...stylePatch,
    opacity: clip.opacity,
    blendMode: clip.blendMode,
    blur: clip.blur ?? 0,
    shadow: clip.shadow ? { ...clip.shadow } : undefined,
  };

  const hasExplicitFx =
    hasAnyLayerEffect(clip.layerStyle) ||
    !!clip.shadow ||
    (clip.blur ?? 0) > 0 ||
    clip.blendMode !== 'normal' ||
    clip.opacity < 0.999;

  const includeAppearance = mode === 'appearance' || !hasExplicitFx;

  if (includeAppearance && clip.sourceKind === 'VECTOR') {
    if (target.kind === 'TEXT' && clip.sourceObjectKind === 'TEXT') {
      if (clip.fill !== undefined) patch.fill = clip.fill;
      if (clip.fontFamily !== undefined) patch.fontFamily = clip.fontFamily;
      if (clip.fontSize !== undefined) patch.fontSize = clip.fontSize;
      if (clip.fontWeight !== undefined) patch.fontWeight = clip.fontWeight;
      if (clip.fontStyle !== undefined) patch.fontStyle = clip.fontStyle;
      if (clip.textAlign !== undefined) patch.textAlign = clip.textAlign;
      if (clip.letterSpacing !== undefined) patch.letterSpacing = clip.letterSpacing;
      if (clip.lineHeight !== undefined) patch.lineHeight = clip.lineHeight;
      if (clip.textTransform !== undefined) patch.textTransform = clip.textTransform;
      if (clip.underline !== undefined) patch.underline = clip.underline;
      if (clip.strike !== undefined) patch.strike = clip.strike;
      if (clip.backgroundColor !== undefined) patch.backgroundColor = clip.backgroundColor;
      if (clip.padding !== undefined) patch.padding = clip.padding;
      if (clip.rx !== undefined) patch.rx = clip.rx;
    } else if (
      target.kind !== 'IMAGE' &&
      target.kind !== 'TEXT' &&
      clip.sourceObjectKind &&
      clip.sourceObjectKind !== 'IMAGE' &&
      clip.sourceObjectKind !== 'TEXT'
    ) {
      if (clip.fill !== undefined) patch.fill = clip.fill;
      patch.gradient = clip.gradient ? JSON.parse(JSON.stringify(clip.gradient)) : undefined;
      if (clip.stroke !== undefined) patch.stroke = clip.stroke;
      if (clip.strokeWidth !== undefined) patch.strokeWidth = clip.strokeWidth;
      patch.strokeDash = clip.strokeDash ? [...clip.strokeDash] : undefined;
      if (clip.rx !== undefined) patch.rx = clip.rx;
    }
  }

  return patch;
}

export function clearVectorLayerStyle(target: TelaVectorObject): Partial<TelaVectorObject> {
  return {
    ...patchVectorLayerStyle(target, {}),
    shadow: undefined,
    blur: 0,
    blendMode: 'normal',
  };
}

export function pasteImageLayerStyle(
  target: TelaImageLayer,
  clip: LayerStyleClipboard,
): Partial<TelaImageLayer> {
  const patch: Partial<TelaImageLayer> = {
    opacity: clip.opacity,
    blend: clip.blendMode,
    styles: clip.layerStyle ? JSON.parse(JSON.stringify(clip.layerStyle)) : undefined,
  };
  if (clip.adjust) {
    patch.adjust = { ...clip.adjust };
  } else if (typeof clip.blur === 'number') {
    patch.adjust = { ...target.adjust, blur: clip.blur };
  }
  return patch;
}

export function clearImageLayerStyle(target: TelaImageLayer): Partial<TelaImageLayer> {
  return {
    styles: undefined,
    blend: 'normal',
    adjust: { ...target.adjust, blur: 0 },
  };
}

/** Build a CSS filter chain for raster layers & live previews from LayerStyleSpec. */
export function layerStyleToCssFilter(st?: LayerStyleSpec | null): string {
  if (!st) return '';
  const parts: string[] = [];
  if (st.dropShadow) {
    const d = st.dropShadow;
    parts.push(`drop-shadow(${d.dx}px ${d.dy}px ${Math.max(0, d.blur)}px ${hexToRgba(d.color, d.opacity)})`);
  }
  if (st.outerGlow) {
    const g = st.outerGlow;
    parts.push(`drop-shadow(0px 0px ${Math.max(1, g.blur)}px ${hexToRgba(g.color, g.opacity)})`);
  }
  if (st.stroke && st.stroke.size > 0) {
    const s = st.stroke;
    const c = hexToRgba(s.color, s.opacity);
    const r = Math.min(8, Math.max(1, s.size));
    parts.push(
      `drop-shadow(${r}px 0 0 ${c}) drop-shadow(${-r}px 0 0 ${c}) drop-shadow(0 ${r}px 0 ${c}) drop-shadow(0 ${-r}px 0 ${c})`,
    );
  }
  return parts.join(' ');
}

/** Build CSS box-shadow string for inner shadow / inner glow / bevel previews on DOM layers. */
export function layerStyleToInnerBoxShadow(st?: LayerStyleSpec | null): string {
  if (!st) return '';
  const shadows: string[] = [];
  if (st.innerShadow) {
    const s = st.innerShadow;
    shadows.push(`inset ${s.dx}px ${s.dy}px ${Math.max(0, s.blur)}px ${s.choke}px ${hexToRgba(s.color, s.opacity)}`);
  }
  if (st.innerGlow) {
    const g = st.innerGlow;
    shadows.push(`inset 0 0 ${Math.max(1, g.blur)}px ${g.choke}px ${hexToRgba(g.color, g.opacity)}`);
  }
  if (st.bevel) {
    const b = st.bevel;
    const rad = ((b.angle - 180) * Math.PI) / 180;
    const ox = Math.round(Math.cos(rad) * Math.max(2, b.size * 0.6));
    const oy = Math.round(Math.sin(rad) * Math.max(2, b.size * 0.6));
    shadows.push(
      `inset ${ox}px ${oy}px ${Math.max(1, b.soften + 2)}px ${hexToRgba(b.highlight, b.highlightOpacity)}`,
      `inset ${-ox}px ${-oy}px ${Math.max(1, b.soften + 2)}px ${hexToRgba(b.shadow, b.shadowOpacity)}`,
    );
  }
  return shadows.join(', ');
}

export function hexToRgba(color: string, opacity: number): string {
  const a = Math.max(0, Math.min(1, opacity));
  const c = color.trim();
  if (c.startsWith('#')) {
    const h = c.slice(1);
    const full = h.length === 3 ? h.split('').map(x => x + x).join('') : h.slice(0, 6);
    if (full.length === 6) {
      const r = parseInt(full.slice(0, 2), 16);
      const g = parseInt(full.slice(2, 4), 16);
      const b = parseInt(full.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`;
      }
    }
  }
  return c;
}

// ── PSD Text-Preview Retirement (fixes edited PSD text reverting on blur) ───────────

const TEXT_VISUAL_EDIT_KEYS: ReadonlyArray<keyof TelaVectorObject> = [
  'text',
  'blocks',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'fontStyle',
  'fill',
  'textAlign',
  'letterSpacing',
  'lineHeight',
  'textTransform',
  'underline',
  'strike',
  'backgroundColor',
  'padding',
  'wrap',
  'columns',
  'vAlign',
  'studio',
];

/**
 * Whenever a TEXT object is edited (its text, blocks, story, or typography/background style),
 * permanently retire any cached Photoshop `geom.textPreview` raster snapshot so clicking out
 * immediately renders the user's edited text instead of reverting to the original PSD bitmap.
 * Also clears stale `geom.glyphs` if the edit does not supply newly baked glyphs.
 */
export function retireTextPreviewOnEdit(
  o: TelaVectorObject,
  patch: Partial<TelaVectorObject>,
): Partial<TelaVectorObject> {
  if (o.kind !== 'TEXT') return patch;
  const hasPreview = !!(patch.geom?.textPreview ?? o.geom?.textPreview);
  const hasGlyphs = !!(o.geom?.glyphs?.length);
  if (!hasPreview && !hasGlyphs) return patch;

  const touchesTextOrStyle = TEXT_VISUAL_EDIT_KEYS.some(k => patch[k] !== undefined);
  if (!touchesTextOrStyle) return patch;

  // Don't touch if caller explicitly provided a brand new textPreview (e.g. importer)
  const incomingSetsNewPreview =
    patch.geom?.textPreview !== undefined && patch.geom.textPreview !== o.geom?.textPreview;
  if (incomingSetsNewPreview) return patch;

  const baseGeom = patch.geom !== undefined ? (patch.geom ? { ...patch.geom } : undefined) : (o.geom ? { ...o.geom } : undefined);
  if (!baseGeom) return patch;

  let mutated = false;
  if (baseGeom.textPreview !== undefined) {
    delete baseGeom.textPreview;
    mutated = true;
  }
  // If caller didn't explicitly supply freshly baked glyphs (like bakeType does),
  // clear stale baked glyph outlines when rich text / legacy text fields change.
  const incomingProvidesGlyphs =
    patch.geom?.glyphs !== undefined && patch.geom.glyphs !== o.geom?.glyphs;
  const touchesLegacyOrRichText =
    patch.text !== undefined ||
    patch.blocks !== undefined ||
    patch.fontSize !== undefined ||
    patch.fontFamily !== undefined ||
    patch.fontWeight !== undefined ||
    patch.fontStyle !== undefined ||
    patch.fill !== undefined ||
    patch.textAlign !== undefined ||
    patch.underline !== undefined ||
    patch.strike !== undefined ||
    patch.backgroundColor !== undefined;
  if (!incomingProvidesGlyphs && touchesLegacyOrRichText && baseGeom.glyphs !== undefined) {
    delete baseGeom.glyphs;
    mutated = true;
  }

  if (!mutated) return patch;
  const remaining = Object.keys(baseGeom).some(
    k => k !== 'v' && (baseGeom as Record<string, unknown>)[k] !== undefined,
  );
  return { ...patch, geom: remaining ? baseGeom : undefined };
}
