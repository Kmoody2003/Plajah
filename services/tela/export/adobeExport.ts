// adobeExport — native layered Photoshop (.psd) and PDF-compatible Adobe Illustrator (.ai)
// save-back exporters for Tutto's Vector (TelaVectorDevice) and Image (TelaImageDevice) canvases.
import {
  writePsdUint8Array,
  initializeCanvas,
  type BlendMode as PsdBlend,
  type Color as PsdColor,
  type Layer as PsdLayer,
  type LayerEffectsInfo,
  type Psd,
} from 'ag-psd';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { TelaBlendMode, TelaBlock, TelaImageDevice, TelaImageLayer, TelaVectorDevice, TelaVectorObject } from '../../../types';
import { deviceToSvg, objectToSvg } from '../geometry/serialize';
import type { LayerStyleSpec } from '../geometry/materials/filters';
import {
  getVectorLayerStyle,
  layerStyleToCssFilter,
  offsetToAngleDist,
} from '../layerStyleUtils';
import { layoutTextLines } from '../telaText';

let agCanvasReady = false;
function ensureAgPsdCanvas() {
  if (agCanvasReady) return;
  agCanvasReady = true;
  if (typeof document === 'undefined') {
    initializeCanvas(
      ((w: number, h: number) => ({ width: w, height: h })) as any,
      (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) as any,
    );
  }
}

function parseHexRgb(color?: string | null): [number, number, number] {
  if (!color || color === 'none' || color === 'transparent') return [0, 0, 0];
  const c = color.trim();
  if (c.startsWith('#')) {
    const h = c.slice(1);
    const full = h.length === 3 ? h.split('').map(ch => ch + ch).join('') : h.slice(0, 6);
    if (full.length === 6) {
      const r = parseInt(full.slice(0, 2), 16);
      const g = parseInt(full.slice(2, 4), 16);
      const b = parseInt(full.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
    }
  }
  const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) return [Math.min(255, +m[1]), Math.min(255, +m[2]), Math.min(255, +m[3])];
  return [27, 21, 35];
}

const psdColor = (color?: string | null): PsdColor => {
  const [r, g, b] = parseHexRgb(color);
  return { r, g, b };
};

const toPsdBlend = (b?: TelaBlendMode | string): PsdBlend => {
  if (!b || b === 'normal') return 'normal';
  return b.replace(/-/g, ' ') as PsdBlend;
};

const pxUnit = (value: number) => ({ units: 'Pixels' as const, value });

/** Map Tutto's LayerStyleSpec into Photoshop's native LayerEffectsInfo structure. */
export function layerStyleSpecToPsdEffects(st?: LayerStyleSpec | null): LayerEffectsInfo | undefined {
  if (!st) return undefined;
  const e: LayerEffectsInfo = { disabled: false, scale: 1 };
  let any = false;

  if (st.dropShadow) {
    const d = st.dropShadow;
    const { angle, distance } = offsetToAngleDist(d.dx, d.dy);
    e.dropShadow = [{
      enabled: true,
      present: true,
      showInDialog: true,
      blendMode: 'multiply',
      color: psdColor(d.color),
      opacity: d.opacity,
      angle,
      distance: pxUnit(distance),
      choke: pxUnit(d.spread),
      size: pxUnit(d.blur),
      useGlobalLight: false,
    }];
    any = true;
  }
  if (st.innerShadow) {
    const d = st.innerShadow;
    const { angle, distance } = offsetToAngleDist(d.dx, d.dy);
    e.innerShadow = [{
      enabled: true,
      present: true,
      showInDialog: true,
      blendMode: toPsdBlend(d.blend || 'multiply'),
      color: psdColor(d.color),
      opacity: d.opacity,
      angle,
      distance: pxUnit(distance),
      choke: pxUnit(d.choke),
      size: pxUnit(d.blur),
      useGlobalLight: false,
    }];
    any = true;
  }
  if (st.outerGlow) {
    const g = st.outerGlow;
    e.outerGlow = {
      enabled: true,
      present: true,
      showInDialog: true,
      blendMode: 'screen',
      color: psdColor(g.color),
      opacity: g.opacity,
      choke: pxUnit(g.spread),
      size: pxUnit(g.blur),
    };
    any = true;
  }
  if (st.innerGlow) {
    const g = st.innerGlow;
    e.innerGlow = {
      enabled: true,
      present: true,
      showInDialog: true,
      blendMode: toPsdBlend(g.blend || 'screen'),
      color: psdColor(g.color),
      opacity: g.opacity,
      choke: pxUnit(g.choke),
      size: pxUnit(g.blur),
      source: g.center ? 'center' : 'edge',
    };
    any = true;
  }
  if (st.stroke) {
    const s = st.stroke;
    e.stroke = [{
      enabled: true,
      present: true,
      showInDialog: true,
      blendMode: 'normal',
      color: psdColor(s.color),
      opacity: s.opacity,
      size: pxUnit(s.size),
      position: s.position,
      fillType: 'color',
    }];
    any = true;
  }
  if (st.overlay) {
    const o = st.overlay;
    e.solidFill = [{
      enabled: true,
      present: true,
      showInDialog: true,
      blendMode: toPsdBlend(o.blend || 'normal'),
      color: psdColor(o.color),
      opacity: o.opacity,
    }];
    any = true;
  }
  if (st.satin) {
    const sa = st.satin;
    const { angle, distance } = offsetToAngleDist(sa.dx, sa.dy);
    e.satin = {
      enabled: true,
      present: true,
      showInDialog: true,
      blendMode: toPsdBlend(sa.blend || 'multiply'),
      color: psdColor(sa.color),
      opacity: sa.opacity,
      angle,
      distance: pxUnit(distance),
      size: pxUnit(sa.blur),
    };
    any = true;
  }
  if (st.bevel) {
    const b = st.bevel;
    e.bevel = {
      enabled: true,
      present: true,
      showInDialog: true,
      size: pxUnit(b.size),
      soften: pxUnit(b.soften),
      angle: b.angle,
      altitude: b.altitude,
      highlightColor: psdColor(b.highlight),
      highlightOpacity: b.highlightOpacity,
      highlightBlendMode: toPsdBlend(b.highlightBlend || 'screen'),
      shadowColor: psdColor(b.shadow),
      shadowOpacity: b.shadowOpacity,
      shadowBlendMode: toPsdBlend(b.shadowBlend || 'multiply'),
      useGlobalLight: false,
    };
    any = true;
  }
  return any ? e : undefined;
}

/** Rasterize an SVG string to an HTMLCanvasElement (browser only). */
async function svgToCanvas(svg: string, width: number, height: number): Promise<HTMLCanvasElement | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return null;
  return await new Promise<HTMLImageElement | null>(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function emptyImageData(w: number, h: number) {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function solidImageData(w: number, h: number, color: string, alpha = 255) {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  const [r, g, b] = parseHexRgb(color);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = alpha;
  }
  return { width, height, data };
}

// ── Layered Photoshop (.psd) Export ─────────────────────────────────────────────────

export interface PsdVectorExportOptions {
  transparent?: boolean;
  compress?: boolean;
}

/**
 * Export a Tutto vector page to a native layered Photoshop (.psd) file via ag-psd.
 * Preserves layer order, nested folders/groups, visibility, opacity, blend modes,
 * LayerStyleSpec effects (Drop Shadow, Glow, Stroke, Overlay, Bevel, Satin),
 * editable Photoshop text metadata, and crisp per-layer + composite pixels.
 */
export async function exportVectorToPsdBytes(
  device: TelaVectorDevice,
  opts: PsdVectorExportOptions = {},
): Promise<Uint8Array> {
  ensureAgPsdCanvas();
  const W = Math.max(1, Math.round(device.width));
  const H = Math.max(1, Math.round(device.height));
  const groups = device.studio?.groups ?? {};
  const explicitBg =
    opts.transparent === false
      ? (device.backgroundColor && device.backgroundColor !== 'transparent' ? device.backgroundColor : '#FFFFFF')
      : (device.backgroundColor && device.backgroundColor !== 'transparent' ? device.backgroundColor : undefined);

  const objectToPsdLayer = async (o: TelaVectorObject): Promise<PsdLayer> => {
    const styleSpec = getVectorLayerStyle(o);
    const effects = layerStyleSpecToPsdEffects(styleSpec);
    const name =
      o.objectLabel ||
      (o.kind === 'TEXT' ? (o.text?.split('\n')[0]?.slice(0, 48) || 'Text Layer') : `${o.kind[0]}${o.kind.slice(1).toLowerCase()}`);

    // Strip layerStyle filter from rasterized layer pixels when PSD native effects carry it,
    // so Photoshop does not double-apply the drop shadow/glow.
    const rawObjForPixels: TelaVectorObject =
      effects && o.geom?.material?.preset === 'layerStyle'
        ? { ...o, hidden: false, opacity: 1, blendMode: 'normal', geom: { ...o.geom, material: undefined } }
        : { ...o, hidden: false, opacity: 1, blendMode: 'normal' };

    const singleSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${objectToSvg(rawObjForPixels)}</svg>`;
    const canvas = await svgToCanvas(singleSvg, W, H);

    const layer: PsdLayer = {
      name,
      hidden: !!o.hidden,
      opacity: o.opacity ?? 1,
      blendMode: toPsdBlend(o.blendMode),
      left: 0,
      top: 0,
      right: W,
      bottom: H,
      ...(effects ? { effects } : {}),
    };
    if (typeof styleSpec.fillOpacity === 'number' && styleSpec.fillOpacity < 1) {
      (layer as any).fillOpacity = styleSpec.fillOpacity;
    }

    if (canvas) {
      layer.canvas = canvas;
    } else {
      // Headless Node fallback: keep valid bounding box & non-empty imageData for round-trip tests
      const bx = Math.max(0, Math.min(W - 1, Math.round(o.x)));
      const by = Math.max(0, Math.min(H - 1, Math.round(o.y)));
      const bw = Math.max(1, Math.min(W - bx, Math.round(o.w || 32)));
      const bh = Math.max(1, Math.min(H - by, Math.round(o.h || 32)));
      layer.left = bx;
      layer.top = by;
      layer.right = bx + bw;
      layer.bottom = by + bh;
      layer.imageData = o.fill && o.fill !== 'none' ? solidImageData(bw, bh, o.fill) : emptyImageData(bw, bh);
    }

    if (o.kind === 'TEXT') {
      const size = o.fontSize || 20;
      const fontName = (o.fontFamily || 'Inter').split(',')[0].replace(/["']/g, '').trim() || 'Inter';
      const plainText = (o.blocks?.length ? o.blocks.map(b => b.text).join('\r') : (o.text ?? '')).replace(/\n/g, '\r');
      layer.text = {
        text: plainText,
        transform: [1, 0, 0, 1, o.x, o.y + size],
        style: {
          font: { name: fontName },
          fontSize: size,
          fillColor: psdColor(o.fill),
          fauxBold: (o.fontWeight || 400) >= 700,
          fauxItalic: o.fontStyle === 'italic',
          underline: !!o.underline,
          strikethrough: !!o.strike,
        },
        paragraphStyle: {
          justification:
            o.textAlign === 'center'
              ? 'center'
              : o.textAlign === 'right'
              ? 'right'
              : o.textAlign === 'justify'
              ? 'justify-left'
              : 'left',
        },
      };
    }

    if (o.kind === 'RECT' && o.fill && o.fill !== 'none' && !o.gradient) {
      layer.vectorFill = { type: 'color', color: psdColor(o.fill) };
    }

    return layer;
  };

  // Build bottom-to-top PSD tree preserving nested folders
  const rootChildren: PsdLayer[] = [];
  const folderNodes = new Map<string, PsdLayer>();

  const ensureFolder = (gid: string): PsdLayer => {
    const existing = folderNodes.get(gid);
    if (existing) return existing;
    const g = groups[gid];
    const node: PsdLayer = {
      name: g?.name || 'Group',
      opened: !g?.collapsed,
      children: [],
    };
    folderNodes.set(gid, node);
    const parentId = g?.parent;
    if (parentId && parentId !== gid) {
      ensureFolder(parentId).children!.push(node);
    } else {
      rootChildren.push(node);
    }
    return node;
  };

  if (explicitBg) {
    const bgLayer: PsdLayer = {
      name: 'Background',
      left: 0,
      top: 0,
      right: W,
      bottom: H,
      vectorFill: { type: 'color', color: psdColor(explicitBg) },
    };
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = explicitBg;
        ctx.fillRect(0, 0, W, H);
        bgLayer.canvas = c;
      }
    } else {
      bgLayer.imageData = solidImageData(W, H, explicitBg);
    }
    rootChildren.push(bgLayer);
  }

  for (const o of device.objects) {
    const psdLayer = await objectToPsdLayer(o);
    if (o.groupId) {
      ensureFolder(o.groupId).children!.push(psdLayer);
    } else {
      rootChildren.push(psdLayer);
    }
  }

  const psd: Psd = {
    width: W,
    height: H,
    children: rootChildren,
  };

  // Flattened composite preview (transparent if no explicitBg)
  const fullSvg = deviceToSvg(device, { background: explicitBg });
  const compositeCanvas = await svgToCanvas(fullSvg, W, H);
  if (compositeCanvas) {
    psd.canvas = compositeCanvas;
  } else {
    psd.imageData = explicitBg ? solidImageData(W, H, explicitBg) : emptyImageData(W, H);
  }

  return writePsdUint8Array(psd, {
    noBackground: !explicitBg,
    compress: opts.compress !== false,
  });
}

/** Export a Tutto raster Image device to a native layered Photoshop (.psd) file. */
export async function exportImageToPsdBytes(device: TelaImageDevice): Promise<Uint8Array> {
  ensureAgPsdCanvas();
  const W = Math.max(1, Math.round(device.width));
  const H = Math.max(1, Math.round(device.height));
  const groups = device.groups ?? [];
  const groupById = new Map(groups.map(g => [g.id, g]));

  const rootChildren: PsdLayer[] = [];
  const folderNodes = new Map<string, PsdLayer>();
  const ensureFolder = (gid: string): PsdLayer => {
    const hit = folderNodes.get(gid);
    if (hit) return hit;
    const g = groupById.get(gid);
    const node: PsdLayer = {
      name: g?.name || 'Folder',
      hidden: g ? !g.visible : false,
      opacity: g?.opacity ?? 1,
      blendMode: toPsdBlend(g?.blend),
      opened: true,
      children: [],
    };
    folderNodes.set(gid, node);
    if (g?.parentGroupId && groupById.has(g.parentGroupId) && g.parentGroupId !== gid) {
      ensureFolder(g.parentGroupId).children!.push(node);
    } else {
      rootChildren.push(node);
    }
    return node;
  };

  const compositeCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (compositeCanvas) {
    compositeCanvas.width = W;
    compositeCanvas.height = H;
  }
  const compCtx = compositeCanvas?.getContext('2d') ?? null;

  for (const l of device.layers) {
    const effects = layerStyleSpecToPsdEffects(l.styles);
    const psdLayer: PsdLayer = {
      name: l.name || 'Image Layer',
      hidden: !l.visible,
      opacity: l.opacity ?? 1,
      blendMode: toPsdBlend(l.blend),
      left: 0,
      top: 0,
      right: W,
      bottom: H,
      ...(effects ? { effects } : {}),
    };

    if (typeof document !== 'undefined') {
      const lc = document.createElement('canvas');
      lc.width = W;
      lc.height = H;
      const lctx = lc.getContext('2d');
      const img = await loadHtmlImage(l.src);
      if (lctx && img) {
        lctx.save();
        lctx.translate(l.x, l.y);
        if (l.rotation) lctx.rotate((l.rotation * Math.PI) / 180);
        lctx.scale(l.scale, l.scale);
        lctx.drawImage(img, 0, 0);
        lctx.restore();
        psdLayer.canvas = lc;

        if (compCtx && l.visible) {
          compCtx.save();
          compCtx.globalAlpha = l.opacity ?? 1;
          compCtx.globalCompositeOperation = (l.blend === 'normal' ? 'source-over' : l.blend) as GlobalCompositeOperation;
          const fx = layerStyleToCssFilter(l.styles);
          if (fx) compCtx.filter = fx;
          compCtx.drawImage(lc, 0, 0);
          compCtx.restore();
        }
      }
    } else {
      psdLayer.imageData = emptyImageData(W, H);
    }

    if (l.groupId && groupById.has(l.groupId)) {
      ensureFolder(l.groupId).children!.push(psdLayer);
    } else {
      rootChildren.push(psdLayer);
    }
  }

  const psd: Psd = {
    width: W,
    height: H,
    children: rootChildren,
    ...(compositeCanvas ? { canvas: compositeCanvas } : { imageData: emptyImageData(W, H) }),
  };

  return writePsdUint8Array(psd, { noBackground: true, compress: true });
}

// ── PDF-Compatible Adobe Illustrator (.ai) Export ───────────────────────────────────

export interface AiExportOptions {
  title?: string;
  transparent?: boolean;
}

function pdfRgbOf(color?: string | null) {
  const [r, g, b] = parseHexRgb(color);
  return rgb(r / 255, g / 255, b / 255);
}

/** Build a clean SVG path `d` string from flat polyline points in artboard coordinates. */
function pointsToSvgD(pts: number[], closed?: boolean): string {
  if (pts.length < 4) return '';
  let d = `M ${pts[0]} ${pts[1]}`;
  for (let i = 2; i + 1 < pts.length; i += 2) {
    d += ` L ${pts[i]} ${pts[i + 1]}`;
  }
  if (closed) d += ' Z';
  return d;
}

async function fetchImageBytes(src: string): Promise<{ bytes: Uint8Array; kind: 'png' | 'jpg' } | null> {
  try {
    if (src.startsWith('data:image/')) {
      const isJpg = src.startsWith('data:image/jpeg') || src.startsWith('data:image/jpg');
      const base64 = src.split(',')[1];
      if (!base64) return null;
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { bytes, kind: isJpg ? 'jpg' : 'png' };
    }
    if (typeof fetch === 'undefined') return null;
    const res = await fetch(src);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    const buf = new Uint8Array(await res.arrayBuffer());
    return { bytes: buf, kind: ct.includes('jpeg') || ct.includes('jpg') ? 'jpg' : 'png' };
  } catch {
    return null;
  }
}

/**
 * Export a Tutto vector artboard to a valid PDF-compatible Adobe Illustrator (.ai) file.
 * Preserves exact artboard size, vector rectangles, ellipses, lines, SVG Bézier paths,
 * editable text blocks, and embedded images so Adobe Illustrator, Inkscape, Affinity,
 * Acrobat, and Tutto itself open it natively.
 */
export async function exportVectorToAiBytes(
  device: TelaVectorDevice,
  opts: AiExportOptions = {},
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(opts.title || device.name || 'Tutto Artwork');
  pdfDoc.setCreator('Adobe Illustrator (Plajah Tutto)');
  pdfDoc.setProducer('Plajah Tutto Vector Engine');
  pdfDoc.setSubject('Adobe Illustrator PDF-Compatible Artwork (.ai)');
  pdfDoc.setKeywords(['Adobe Illustrator', 'AI', 'Vector', 'Plajah Tutto']);
  pdfDoc.setCreationDate(new Date());
  pdfDoc.setModificationDate(new Date());

  const W = Math.max(1, Math.round(device.width));
  const H = Math.max(1, Math.round(device.height));
  const page = pdfDoc.addPage([W, H]);

  const fontSans = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontSansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontSansItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontSerif = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const fontSerifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const pickFont = (family?: string, weight?: number, italic?: boolean) => {
    const f = (family || '').toLowerCase();
    const bold = (weight || 400) >= 600;
    if (f.includes('mono') || f.includes('courier')) return fontMono;
    if (f.includes('serif') || f.includes('georgia') || f.includes('playfair') || f.includes('cormorant')) {
      return bold ? fontSerifBold : fontSerif;
    }
    if (italic) return fontSansItalic;
    return bold ? fontSansBold : fontSans;
  };

  // Explicit artboard background (transparent when unset & transparent !== false)
  const explicitBg =
    opts.transparent === false
      ? (device.backgroundColor && device.backgroundColor !== 'transparent' ? device.backgroundColor : '#FFFFFF')
      : (device.backgroundColor && device.backgroundColor !== 'transparent' ? device.backgroundColor : null);
  if (explicitBg) {
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: pdfRgbOf(explicitBg) });
  }

  // Strip characters outside WinAnsi so pdf-lib standard fonts never throw on emojis/bullets
  const safePdfText = (s: string) =>
    s
      .replace(/•/g, '-')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u2014/g, '--')
      .replace(/\u2013/g, '-')
      .replace(/[^\x20-\xFF]/g, ' ');

  for (const o of device.objects) {
    if (o.hidden) continue;
    const opacity = Math.max(0, Math.min(1, o.opacity ?? 1));
    const hasFill = o.fill && o.fill !== 'none' && o.fill !== 'transparent';
    const hasStroke = o.stroke && o.stroke !== 'none' && o.strokeWidth > 0;
    const fillCol = hasFill ? pdfRgbOf(o.fill) : undefined;
    const strokeCol = hasStroke ? pdfRgbOf(o.stroke) : undefined;

    if (o.kind === 'RECT') {
      page.drawRectangle({
        x: o.x,
        y: H - o.y - o.h,
        width: Math.max(0.5, o.w),
        height: Math.max(0.5, o.h),
        color: fillCol,
        borderColor: strokeCol,
        borderWidth: hasStroke ? o.strokeWidth : 0,
        opacity,
        borderOpacity: opacity,
        ...(o.rotation ? { rotate: degrees(-o.rotation) } : {}),
      });
    } else if (o.kind === 'ELLIPSE') {
      page.drawEllipse({
        x: o.x + o.w / 2,
        y: H - (o.y + o.h / 2),
        xScale: Math.max(0.5, o.w / 2),
        yScale: Math.max(0.5, o.h / 2),
        color: fillCol,
        borderColor: strokeCol,
        borderWidth: hasStroke ? o.strokeWidth : 0,
        opacity,
        borderOpacity: opacity,
      });
    } else if (o.kind === 'LINE' && o.points && o.points.length >= 4) {
      page.drawLine({
        start: { x: o.points[0], y: H - o.points[1] },
        end: { x: o.points[2], y: H - o.points[3] },
        color: strokeCol ?? fillCol ?? rgb(0, 0, 0),
        thickness: Math.max(0.5, o.strokeWidth || 1.5),
        opacity,
      });
    } else if (o.kind === 'PATH') {
      const rawD = o.svgPathData || (o.points ? pointsToSvgD(o.points, o.pathClosed) : '');
      if (rawD) {
        try {
          const sx = o.svgPathData ? o.w / Math.max(1, o.pathOriginW ?? o.w) : 1;
          const ox = o.svgPathData ? (o.pathOriginX ?? o.x) : 0;
          const oy = o.svgPathData ? (o.pathOriginY ?? o.y) : 0;
          page.drawSvgPath(rawD, {
            x: o.svgPathData ? o.x - ox * sx : 0,
            y: o.svgPathData ? H - o.y + oy * sx : H,
            scale: sx,
            color: fillCol,
            borderColor: strokeCol,
            borderWidth: hasStroke ? o.strokeWidth : 0,
            opacity,
            borderOpacity: opacity,
          });
        } catch {
          // Fallback bounding shape if exotic SVG arc command isn't supported by pdf-lib
          if (fillCol || strokeCol) {
            page.drawRectangle({
              x: o.x,
              y: H - o.y - o.h,
              width: Math.max(1, o.w),
              height: Math.max(1, o.h),
              color: fillCol,
              borderColor: strokeCol,
              borderWidth: hasStroke ? o.strokeWidth : 0,
              opacity,
            });
          }
        }
      }
    } else if (o.kind === 'TEXT') {
      const hasBg = !!(o.backgroundColor && o.backgroundColor !== 'transparent' && o.backgroundColor !== 'none');
      const pad = o.padding ?? (hasBg ? 12 : 0);
      if (hasBg) {
        page.drawRectangle({
          x: o.x,
          y: H - o.y - o.h,
          width: Math.max(1, o.w),
          height: Math.max(1, o.h),
          color: pdfRgbOf(o.backgroundColor),
          opacity,
        });
      }
      const baseSize = o.fontSize || 18;
      const blocks: TelaBlock[] =
        o.blocks && o.blocks.length > 0
          ? o.blocks
          : (o.text ?? '').split('\n').map((t, idx) => ({ id: `l${idx}`, kind: 'p' as const, text: t }));
      let cursorY = o.y + pad;
      let olNum = 0;
      for (const blk of blocks) {
        if (blk.kind === 'ol') olNum++;
        else olNum = 0;
        const bSize = blk.kind === 'h1' ? Math.round(baseSize * 1.48) : blk.kind === 'h2' ? Math.round(baseSize * 1.22) : baseSize;
        const bWeight = blk.kind === 'h1' ? 800 : blk.kind === 'h2' ? 700 : (o.fontWeight || 400);
        const bItalic = blk.kind === 'quote' || o.fontStyle === 'italic';
        const font = pickFont(o.fontFamily, bWeight, bItalic);
        const prefix = blk.kind === 'li' ? '• ' : blk.kind === 'ol' ? `${olNum}. ` : '';
        const clean = (blk.text || '').replace(/<[^>]+>/g, '');
        const lines = layoutTextLines(
          { ...o, w: Math.max(24, (o.w || 260) - pad * 2), fontSize: bSize, fontWeight: bWeight, wrap: true },
          prefix + clean,
        );
        const leading = bSize * (o.lineHeight ?? 1.3);
        const bAlign = blk.align || o.textAlign || 'left';
        for (const ln of lines) {
          const textStr = safePdfText(ln);
          const tw = font.widthOfTextAtSize(textStr, bSize);
          let tx = o.x + pad + (blk.kind === 'quote' ? 10 : 0);
          if (bAlign === 'center') tx = o.x + (o.w - tw) / 2;
          else if (bAlign === 'right') tx = o.x + o.w - pad - tw;
          const ty = H - (cursorY + bSize);
          if (textStr.trim()) {
            page.drawText(textStr, {
              x: tx,
              y: ty,
              size: bSize,
              font,
              color: fillCol ?? rgb(0.1, 0.08, 0.14),
              opacity,
            });
          }
          cursorY += leading;
        }
      }
    } else if (o.kind === 'IMAGE' && o.sourceImageSrc) {
      const imgData = await fetchImageBytes(o.pixelsFx?.filteredSrc || o.sourceImageSrc);
      if (imgData) {
        try {
          const embedded = imgData.kind === 'jpg' ? await pdfDoc.embedJpg(imgData.bytes) : await pdfDoc.embedPng(imgData.bytes);
          page.drawImage(embedded, {
            x: o.x,
            y: H - o.y - o.h,
            width: Math.max(1, o.w),
            height: Math.max(1, o.h),
            opacity,
          });
        } catch {
          // Skip unsupported bitmap format
        }
      }
    }
  }

  return await pdfDoc.save();
}

/** Export a Tutto raster Image device to a PDF-compatible Adobe Illustrator (.ai) file. */
export async function exportImageToAiBytes(
  device: TelaImageDevice,
  opts: AiExportOptions = {},
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(opts.title || device.name || 'Tutto Image');
  pdfDoc.setCreator('Adobe Illustrator (Plajah Tutto)');
  pdfDoc.setProducer('Plajah Tutto AI Exporter');
  const W = Math.max(1, Math.round(device.width));
  const H = Math.max(1, Math.round(device.height));
  const page = pdfDoc.addPage([W, H]);

  for (const l of device.layers) {
    if (!l.visible) continue;
    const imgData = await fetchImageBytes(l.src);
    if (!imgData) continue;
    try {
      const embedded = imgData.kind === 'jpg' ? await pdfDoc.embedJpg(imgData.bytes) : await pdfDoc.embedPng(imgData.bytes);
      const iw = (l.intrinsicWidth || embedded.width) * l.scale;
      const ih = (l.intrinsicHeight || embedded.height) * l.scale;
      page.drawImage(embedded, {
        x: l.x,
        y: H - l.y - ih,
        width: Math.max(1, iw),
        height: Math.max(1, ih),
        opacity: Math.max(0, Math.min(1, l.opacity ?? 1)),
        ...(l.rotation ? { rotate: degrees(-l.rotation) } : {}),
      });
    } catch {
      // Skip layer if fetch/decode fails
    }
  }

  return await pdfDoc.save();
}
