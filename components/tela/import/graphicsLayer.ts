// graphicsLayer — imported graphics leave the text flow and become Tela objects on a layer above
// the page, where they move freely and get Tela's tools (move, resize, rotate, recolour, image fx,
// generative fill, alignment, co-editing):
//
//  • SmartArt → real shapes: rectangles, rounded rectangles, ellipses, arrows/chevrons/polygons as
//    editable paths, and a text box per shape. Each piece can be edited on its own.
//  • Charts and drawings (Word charts, EMF/WMF) → a picture object (the SVG Tela drew).
//  • Pictures that stand alone on their line, and floating pictures → picture objects.
//
// Placement comes from the paginator (the same positions the page would show), and the text keeps
// each graphic's space with an empty line of the same height, so the page looks unchanged until
// the person moves something. Pictures inside a sentence stay in the text.

import type { TelaVectorDevice, TelaVectorObject } from '../../../types';
import type { LayoutEnv } from '../../../services/text/layout/paragraph';
import { type DocLayout, type WriterDocument, type WriterMedia, pageDisplayList } from '../../../services/text/document';
import { type Paragraph, paragraphText } from '../../../services/text/model';
import { shapePolygon } from '../../../services/text/formats/officeChart';

export interface LiftedGraphic { page: number; x: number; y: number; w: number; h: number; media: WriterMedia }

const OBJ = '￼';

/** Body paragraphs whose only content is one picture (a graphic on its own line). */
function standaloneMedia(p: Paragraph): string | null {
  if (p.table) return null;
  const objs = p.runs.filter(r => r.attrs?.object && !r.attrs.field && r.attrs.object.id !== 'field');
  if (objs.length !== 1) return null;
  if (paragraphText(p).replace(new RegExp(OBJ, 'g'), '').trim()) return null;
  return objs[0].attrs!.object!.id;
}

/**
 * Lift graphics out of the flow. `layout` must be the paginator's layout of `doc`. Returns the
 * document without them (each standalone graphic's paragraph keeps its height as an empty line)
 * and where each graphic sat, page by page.
 */
export function liftGraphics(env: LayoutEnv, doc: WriterDocument, layout: DocLayout): { doc: WriterDocument; lifted: LiftedGraphic[] } {
  const standalone = new Map<string, Paragraph>();
  for (const p of doc.story.paragraphs) { const id = standaloneMedia(p); if (id && doc.media[id]) standalone.set(id, p); }
  const floating = new Set(Object.values(doc.floats || {}).map(f => f.mediaId));
  const wanted = new Set([...standalone.keys(), ...floating]);
  if (!wanted.size) return { doc, lifted: [] };
  const lifted: LiftedGraphic[] = [];
  const seen = new Set<string>();
  layout.pages.forEach((page, i) => {
    for (const item of pageDisplayList(env, doc, page).items) {
      if (item.kind !== 'image' || !item.mediaId || !wanted.has(item.mediaId) || seen.has(item.mediaId)) continue;
      seen.add(item.mediaId);
      lifted.push({ page: i, x: item.x, y: item.y, w: item.width, h: item.height, media: doc.media[item.mediaId] });
    }
  });
  const liftedIds = new Set(lifted.map(l => l.media.id));
  const paragraphs = doc.story.paragraphs.map(p => {
    const id = standaloneMedia(p);
    if (!id || !liftedIds.has(id)) return p;
    const g = lifted.find(l => l.media.id === id)!;
    // Keep the graphic's height as space after an empty line, so the text below stays where it was
    // (space after holds at the top of a page too, where an exact line height would collapse).
    return { ...p, runs: [{ text: '' }], attrs: { ...(p.attrs || {}), spaceAfter: Math.round((p.attrs?.spaceAfter ?? 0) + Math.max(0, g.h - 12)) } };
  });
  const floats = Object.fromEntries(Object.entries(doc.floats || {}).filter(([, f]) => !liftedIds.has(f.mediaId)));
  return { doc: { ...doc, floats, story: { ...doc.story, paragraphs } }, lifted };
}

/** The Tela objects for one lifted graphic, in page px. */
export function layerObjectsFor(g: LiftedGraphic, uid: (prefix: string) => string): TelaVectorObject[] {
  const m = g.media;
  const base = { fill: 'none', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1 } as const;
  const shapes = m.origin?.kind === 'smartart' ? m.origin.shapes : undefined;
  if (shapes?.length) {
    const sx = g.w / Math.max(1, m.width), sy = g.h / Math.max(1, m.height);
    const out: TelaVectorObject[] = [];
    for (const sh of shapes) {
      const x = g.x + sh.x * sx, y = g.y + sh.y * sy, w = sh.w * sx, h = sh.h * sy;
      const paint = { fill: sh.fill || 'none', stroke: sh.stroke || 'none', strokeWidth: sh.stroke && sh.stroke !== 'none' ? 1 : 0, rotation: sh.rot || 0, opacity: 1 };
      const label = `SmartArt${sh.text ? ` · ${sh.text.split('\n')[0].slice(0, 24)}` : ''}`;
      if (w > 0 && h > 0) {
        if (sh.prst === 'ellipse' || sh.prst === 'circle' || sh.prst === 'donut') out.push({ id: uid('obj'), kind: 'ELLIPSE', x, y, w, h, ...paint, objectLabel: label, semanticRole: 'ARTWORK' });
        else {
          const poly = shapePolygon(sh.prst, w, h);
          if (poly && poly.length >= 6) {
            const pts: string[] = [];
            for (let k = 0; k + 1 < poly.length; k += 2) pts.push(`${(x + poly[k]).toFixed(2)},${(y + poly[k + 1]).toFixed(2)}`);
            out.push({ id: uid('obj'), kind: 'PATH', x, y, w, h, ...paint, svgPathData: `M${pts.join('L')}Z`, pathOriginX: x, pathOriginY: y, pathOriginW: w, pathOriginH: h, objectLabel: label, semanticRole: 'ARTWORK' } as TelaVectorObject);
          } else {
            out.push({ id: uid('obj'), kind: 'RECT', x, y, w, h, ...paint, ...(/round/i.test(sh.prst) ? { rx: Math.min(w, h) * 0.16 } : {}), objectLabel: label, semanticRole: 'ARTWORK' });
          }
        }
      }
      if (sh.text) {
        const size = (sh.fontSize || 12) * Math.min(sx, sy);
        const lines = sh.text.split('\n').length + Math.floor((sh.text.length * size * 0.5) / Math.max(20, w));
        const th = Math.min(h, lines * size * 1.2);
        out.push({ id: uid('obj'), kind: 'TEXT', x: x + 4, y: y + (h - th) / 2, w: Math.max(10, w - 8), h: th, ...base, fill: sh.color || '#262626', text: sh.text, fontSize: Math.round(size * 10) / 10, fontFamily: 'Calibri', textAlign: 'center', lineHeight: 1.2, wrap: true, rotation: sh.rot || 0, objectLabel: `${label} (text)`, semanticRole: 'ARTWORK' });
      }
    }
    if (out.length) return out;
  }
  const kind = m.origin?.kind === 'chart' ? 'Chart' : m.origin?.kind === 'drawing' ? 'Drawing' : m.origin?.kind === 'smartart' ? 'SmartArt' : 'Picture';
  return [{
    id: uid('obj'), kind: 'IMAGE', x: g.x, y: g.y, w: g.w, h: g.h, ...base,
    sourceImageSrc: m.src, sourceCrop: { x: 0, y: 0, width: m.width, height: m.height, sourceWidth: m.width, sourceHeight: m.height },
    objectLabel: m.alt ? `${kind} · ${m.alt.slice(0, 40)}` : kind, semanticRole: 'ARTWORK',
  }];
}

/**
 * The graphics layer for one page: every lifted graphic's objects, with each multi-piece graphic
 * (SmartArt) gathered into one named folder so it selects and moves as one, and opens into its
 * pieces from the Layers panel (or Alt-click / Edit points).
 */
export function graphicsLayerDevice(width: number, height: number, graphics: LiftedGraphic[], uid: (prefix: string) => string): TelaVectorDevice {
  const objects: TelaVectorObject[] = [];
  const groups: Record<string, { id: string; name: string }> = {};
  for (const g of graphics) {
    const objs = layerObjectsFor(g, uid);
    if (objs.length > 1) {
      const id = uid('grp');
      const first = g.media.origin?.shapes?.find(s => s.text)?.text?.split('\n')[0];
      groups[id] = { id, name: `${g.media.origin?.kind === 'smartart' ? 'SmartArt' : 'Graphic'}${first ? ` · ${first.slice(0, 24)}` : ''}` };
      for (const o of objs) objects.push({ ...o, groupId: id });
    } else objects.push(...objs);
  }
  return { id: uid('dev'), type: 'VECTOR', name: 'Graphics', width, height, objects, ...(Object.keys(groups).length ? { studio: { v: 1, groups } } : {}) };
}
