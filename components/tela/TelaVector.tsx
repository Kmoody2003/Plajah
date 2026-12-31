/**
 * TelaVector — the vector-design device (P2). A real, functional editor
 * rendered as SVG, so every object (and TEXT via <text>) is resolution
 * independent — razor-sharp at any zoom. That satisfies the sharp-text mandate
 * for the DOM/SVG postures.
 *
 * NOTE: the WGSL / Slug analytic-curve text engine (spec §04 — "GPU postures &
 * deep zoom") is a LATER dedicated push. SVG <text> already renders tack-sharp
 * under continuous zoom for these postures, so P2 ships SVG and defers the
 * curve engine rather than half-building it here.
 *
 * Objects: RECT | ELLIPSE | LINE | PATH (pen/polyline) | TEXT. Every mutation is
 * ops-shaped through the parent (add / update / delete / reorder), ids stable,
 * so multiplayer later is an op-log change. A TEXT object may be bound to a
 * Writer device (boundWriterDeviceId) and renders that Writer's text live — the
 * binding-graph "text" edge; the object's own text is a never-destroyed
 * fallback.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MousePointer2, MousePointerClick, Scan, Square, Circle, Minus, PenTool, Type, Brush, Pen, Pencil, Highlighter, Eraser, Lasso,
  ChevronUp, ChevronDown, Trash2, Link2, Unlink, Copy, Plus, AlignLeft, AlignCenter, AlignRight, AlignJustify,
  Bold, Italic, Underline, Strikethrough, Heading1, Heading2, List, ListOrdered, Quote, Palette,
  RemoveFormatting, GripVertical, RotateCcw, Sparkles, Ban,
} from 'lucide-react';
import type { TelaBlock, TelaBlockKind, TelaVectorDevice, TelaVectorObject, TelaVectorObjectKind } from '../../types';
import { pathDataFromNodes } from '../../services/telaImageTrace';
import { layoutTextLines } from '../../services/tela/telaText';
import { InkLayer, type NoteTool } from '../ink';
import { strokeInBox, pathData, type InkStyle } from '../../services/inkMath';
import { TelaLottieCanvas, TelaLottieInspector } from './TelaLottie';
import { TelaMotionTemplateCanvas, TelaMotionTemplateInspector } from './TelaMotionTemplate';
import { TelaVisualizerCanvas, TelaVisualizerInspector, TelaFxLiveImage, TelaImageFxInspector } from './TelaVisualizer';
import { objectToSvg } from '../../services/tela/geometry/serialize';
import { materialFilter } from '../../services/tela/geometry/materials/filters';
import { retireTextPreviewOnEdit, countVectorEffects } from '../../services/tela/layerStyleUtils';
import { TelaVisualFillLayer, TelaVisualFillPicker } from './TelaVisualFill';
import { getTelaAssetUrl, peekTelaAssetUrl } from '../../services/tela/telaAssetStore';
import { expandSelection } from '../../services/tela/studio/linking';
import { useContextMenu, type MenuNode } from '../ui/ContextMenu';

/** An <image> that draws this device's own copy first (offline, signed out) and the synced link otherwise. */
function TelaLocalImage({ localKey, src, width, height }: { localKey?: string; src: string; width: number; height: number }) {
  const [local, setLocal] = useState<string | null>(() => (localKey ? peekTelaAssetUrl(localKey) : null));
  useEffect(() => {
    if (!localKey) { setLocal(null); return; }
    let live = true;
    void getTelaAssetUrl(localKey).then(url => { if (live) setLocal(url); }).catch(() => {});
    return () => { live = false; };
  }, [localKey]);
  return <image href={local || src} x={0} y={0} width={width} height={height} preserveAspectRatio="none" />;
}

export type VectorTool = 'select' | 'direct' | 'marquee' | 'rect' | 'ellipse' | 'line' | 'pen' | 'text' | 'ink';

const newObjId = () => `obj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

// ── Geometry helpers ──────────────────────────────────────────────────────────

/** Axis-aligned bounds for any object (box kinds direct; line/path from points). */
export function objBounds(o: TelaVectorObject): { x: number; y: number; w: number; h: number } {
  if ((o.kind === 'LINE' || o.kind === 'PATH') && o.points && o.points.length >= 2) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i + 1 < o.points.length; i += 2) {
      minX = Math.min(minX, o.points[i]); maxX = Math.max(maxX, o.points[i]);
      minY = Math.min(minY, o.points[i + 1]); maxY = Math.max(maxY, o.points[i + 1]);
    }
    return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }
  return { x: o.x, y: o.y, w: o.w, h: o.h };
}

function makeObject(kind: TelaVectorObjectKind, x: number, y: number): TelaVectorObject {
  const base: TelaVectorObject = {
    id: newObjId(), kind, x, y, w: 0, h: 0,
    fill: kind === 'LINE' || kind === 'PATH' ? 'none' : (kind === 'TEXT' ? '#1B1523' : '#6B0099'),
    stroke: kind === 'TEXT' ? 'none' : '#120D1C',
    strokeWidth: kind === 'TEXT' ? 0 : (kind === 'LINE' || kind === 'PATH' ? 3 : 1.5),
    rotation: 0, opacity: 1,
  };
  if (kind === 'TEXT') {
    // Photoshop-like default: transparent background, plain body text, no forced headline or card shadow
    base.w = 280; base.h = 64;
    base.fontSize = 20; base.fontFamily = 'Inter, system-ui, sans-serif'; base.fontWeight = 400;
    base.fill = '#1B1523';
    base.lineHeight = 1.4;
    base.textAlign = 'left';
    base.wrap = true;
    base.backgroundColor = 'transparent';
    base.padding = 4;
    base.rx = 0;
    base.text = 'Type text…';
  }
  if (kind === 'LINE') base.points = [x, y, x, y];
  return base;
}

// ── 3D & Advanced Typography Helpers ──────────────────────────────────────────

function compute3DTextShadow(depth?: number, mat?: string): string | undefined {
  if (!depth || depth <= 0) {
    if (mat === 'NEON_CYAN') return '0 0 8px #00DAF3, 0 0 20px #00DAF3, 0 0 40px #007088';
    if (mat === 'NEON_MAGENTA') return '0 0 8px #FF1493, 0 0 20px #D40055, 0 0 40px #8B0040';
    return undefined;
  }
  const color = mat === 'GOLD_BRASS' ? '#B8860B'
    : mat === 'CHROME_LIQUID' ? '#46556B'
    : mat === 'OBSIDIAN' ? '#050408'
    : mat === 'NEON_CYAN' ? '#007088'
    : mat === 'NEON_MAGENTA' ? '#8B0040'
    : mat === 'BAUHAUS_CLAY' ? '#5C0806'
    : 'rgba(0,0,0,0.5)';
  const layers: string[] = [];
  for (let i = 1; i <= depth; i++) {
    layers.push(`0 ${i}px 0 ${color}`);
  }
  layers.push(`0 ${depth + 4}px ${Math.round(depth * 1.4)}px rgba(0,0,0,0.65)`);
  if (mat === 'NEON_CYAN') layers.push('0 0 12px #00DAF3, 0 0 26px #00DAF3');
  if (mat === 'NEON_MAGENTA') layers.push('0 0 12px #FF1493, 0 0 26px #D40055');
  return layers.join(', ');
}

function computeShapeClipPath(shape?: string): string | undefined {
  if (!shape || shape === 'NONE') return undefined;
  if (shape === 'CIRCLE') return 'circle(48% at 50% 50%)';
  if (shape === 'HEART') return 'polygon(50% 15%, 62% 0%, 82% 0%, 98% 18%, 98% 42%, 78% 68%, 50% 98%, 22% 68%, 2% 42%, 2% 18%, 18% 0%, 38% 0%)';
  if (shape === 'STAR') return 'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)';
  if (shape === 'DIAMOND') return 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)';
  if (shape === 'CLOUD') return 'polygon(20% 80%, 5% 70%, 2% 50%, 15% 35%, 35% 25%, 55% 15%, 75% 22%, 92% 35%, 98% 55%, 90% 75%, 75% 82%)';
  return undefined;
}

// ── One rendered object ───────────────────────────────────────────────────────

function textLines(o: TelaVectorObject, writerTexts?: Record<string, string>): string[] {
  const bound = o.boundWriterDeviceId ? writerTexts?.[o.boundWriterDeviceId] : undefined;
  const src = (bound !== undefined && bound !== '') ? bound : (o.text ?? '');
  return layoutTextLines(o, src);
}

// Engine-finished objects (geom: materials, engine gradients, mesh, clips, stroke alignment,
// engine-set type glyphs) render through the ONE canonical serialiser, so the editor, Page /
// Board postures, Fabula's timeline and Post Man letters show exactly what exports show.
// Objects without geom keep the JSX path below untouched (proven by scripts/telaThumbOracle).
/** Any edit to text content or typography/box styling retires cached PSD preview pixels and stale glyphs. */
function editedTextPatch(o: TelaVectorObject, patch: Partial<TelaVectorObject>): Partial<TelaVectorObject> {
  return retireTextPreviewOnEdit(o, patch);
}
const geomSvgCache = new WeakMap<TelaVectorObject, string>();
export const usesSerializer = (o: TelaVectorObject) => {
  if (!o.geom) return false;
  if (o.kind === 'PATH' && !!o.svgPathData) return true;
  if (o.kind === 'TEXT' && (!!o.geom.glyphs?.length || !!o.geom.textPreview)) return true;
  if (!!o.geom.clip || !!o.geom.masks?.length) return true;
  // TEXT boxes with layerStyle but no textPreview/glyphs/masks/clip render via ObjectEl's rich foreignObject + SVG filter so rich blocks & editing never jump layout.
  if (o.geom.material?.preset === 'layerStyle') return o.kind !== 'TEXT';
  return false;
};
function geomSvg(o: TelaVectorObject, writerTexts?: Record<string, string>): string {
  const cacheable = !(o.kind === 'TEXT' && !o.geom?.glyphs?.length && !o.geom?.textPreview);
  const hit = cacheable ? geomSvgCache.get(o) : undefined; if (hit !== undefined) return hit;
  const svg = objectToSvg(o, writerTexts); if (cacheable) geomSvgCache.set(o, svg); return svg;
}

/** Normalize a TEXT object into plain-by-default line blocks (never auto-promoting line 0 to a heading). */
export function blocksOfTextObject(o: TelaVectorObject): TelaBlock[] {
  if (o.blocks && o.blocks.length > 0) {
    return o.blocks.map(b => ({
      ...b,
      kind: (b.semanticLabel?.toLowerCase().includes('quote') || b.textRole === 'QUOTE') && b.kind === 'p' ? 'quote' : b.kind,
    }));
  }
  const lines = (o.text ?? '').split('\n');
  return (lines.length ? lines : ['']).map((line, i) => ({
    id: `ln_${o.id}_${i}`,
    kind: 'p' as const,
    text: line,
  }));
}

const TUTTO_RTE_CSS = `
.tutto-rte-editor { outline: none; cursor: text; user-select: text; -webkit-user-select: text; counter-reset: tutto-ol; }
.tutto-rte-line { position: relative; min-height: 1.25em; white-space: pre-wrap; word-break: break-word; }
.tutto-rte-line:empty::after { content: "\\200B"; }
.tutto-rte-line[data-role="h1"] { font-weight: 800; font-size: 1.48em; line-height: 1.22; letter-spacing: -0.02em; margin-bottom: 0.28em; counter-reset: tutto-ol; }
.tutto-rte-line[data-role="h2"] { font-weight: 700; font-size: 1.22em; line-height: 1.28; letter-spacing: -0.01em; margin-bottom: 0.22em; counter-reset: tutto-ol; }
.tutto-rte-line[data-role="p"] { margin-bottom: 0.2em; counter-reset: tutto-ol; }
.tutto-rte-line[data-role="quote"] { border-left: 3px solid #8B5CFF; padding-left: 10px; margin: 4px 0; font-style: italic; background: rgba(139, 92, 255, 0.09); border-radius: 0 6px 6px 0; counter-reset: tutto-ol; }
.tutto-rte-line[data-role="li"] { padding-left: 1.25em; margin-bottom: 0.18em; counter-reset: tutto-ol; }
.tutto-rte-line[data-role="li"]::before { content: "•"; position: absolute; left: 0.2em; color: #D40055; font-weight: 800; pointer-events: none; }
.tutto-rte-line[data-role="ol"] { padding-left: 1.6em; margin-bottom: 0.18em; counter-increment: tutto-ol; }
.tutto-rte-line[data-role="ol"]::before { content: counter(tutto-ol) "."; position: absolute; left: 0; color: #00A7BE; font-weight: 700; font-variant-numeric: tabular-nums; pointer-events: none; }
`;

function blockSig(blocks: TelaBlock[]): string {
  return blocks.map(b => `${b.kind}|${b.align || ''}|${b.text ?? ''}`).join('\u0001');
}

function normalizeRole(raw?: string | null): TelaBlockKind {
  if (raw === 'h1' || raw === 'h2' || raw === 'p' || raw === 'li' || raw === 'ol' || raw === 'quote') return raw;
  return 'p';
}

function normalizeAlign(raw?: string | null): TelaBlock['align'] {
  if (raw === 'left' || raw === 'center' || raw === 'right' || raw === 'justify') return raw;
  return undefined;
}

/**
 * Single unified contentEditable multi-line text editor.
 * Allows free editing, native drag-highlighting across multiple lines,
 * switching line roles / alignment / lists across all highlighted lines,
 * and Word-style right-click context actions.
 */
const UnifiedRichTextEditor: React.FC<{
  object: TelaVectorObject;
  blocks: TelaBlock[];
  selectedLineIndices?: number[];
  onSelectionLinesChange?: (indices: number[]) => void;
  onCommitBlocks: (blocks: TelaBlock[]) => void;
  onUpdateObject?: (patch: Partial<TelaVectorObject>) => void;
  onExitEdit?: () => void;
}> = ({
  object: o,
  blocks,
  selectedLineIndices = [0],
  onSelectionLinesChange,
  onCommitBlocks,
  onUpdateObject,
  onExitEdit,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastSigRef = useRef<string>('');
  const blocksRef = useRef<TelaBlock[]>(blocks);
  blocksRef.current = blocks;
  const selLinesRef = useRef<number[]>(selectedLineIndices);
  selLinesRef.current = selectedLineIndices;
  const mountedRef = useRef(false);

  const buildDomFromBlocks = useCallback((list: TelaBlock[], restoreLines?: number[]) => {
    const el = editorRef.current;
    if (!el) return;
    el.innerHTML = '';
    const safeList = list.length > 0 ? list : [{ id: `ln_${Date.now()}_0`, kind: 'p' as const, text: '' }];
    safeList.forEach((blk, idx) => {
      const div = document.createElement('div');
      div.className = 'tutto-rte-line';
      div.dataset.lineIdx = String(idx);
      div.dataset.role = blk.kind;
      div.dataset.bid = blk.id || `ln_${idx}`;
      if (blk.align) {
        div.dataset.align = blk.align;
        div.style.textAlign = blk.align;
      }
      if (blk.text) {
        div.textContent = blk.text;
      } else {
        div.appendChild(document.createElement('br'));
      }
      el.appendChild(div);
    });
    if (restoreLines && restoreLines.length && document.activeElement === el) {
      try {
        const firstIdx = Math.max(0, Math.min(el.children.length - 1, restoreLines[0]));
        const lastIdx = Math.max(firstIdx, Math.min(el.children.length - 1, restoreLines[restoreLines.length - 1]));
        const range = document.createRange();
        const firstNode = el.children[firstIdx];
        const lastNode = el.children[lastIdx];
        if (restoreLines.length > 1) {
          range.setStart(firstNode, 0);
          range.setEnd(lastNode, lastNode.childNodes.length);
        } else {
          range.selectNodeContents(firstNode);
          range.collapse(false);
        }
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      } catch {
        // ignore selection restoration errors
      }
    }
  }, []);

  useLayoutEffect(() => {
    const sig = blockSig(blocks);
    if (!mountedRef.current) {
      mountedRef.current = true;
      lastSigRef.current = sig;
      buildDomFromBlocks(blocks);
      const el = editorRef.current;
      if (el) {
        el.focus();
        try {
          const range = document.createRange();
          // Select placeholder text on fresh default box so typing replaces immediately (Photoshop-like)
          if (blocks.length === 1 && blocks[0].text === 'Type text…') {
            range.selectNodeContents(el.firstElementChild || el);
          } else {
            const lastChild = el.lastElementChild || el;
            range.selectNodeContents(lastChild);
            range.collapse(false);
          }
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
        } catch {
          // ignore
        }
      }
      return;
    }
    if (sig !== lastSigRef.current) {
      lastSigRef.current = sig;
      buildDomFromBlocks(blocks, selLinesRef.current);
    }
  }, [blocks, buildDomFromBlocks]);

  const computeSelectedLines = useCallback(() => {
    const el = editorRef.current;
    if (!el || !onSelectionLinesChange) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer) && range.commonAncestorContainer !== el) return;
    const lineEls = Array.from(el.children) as HTMLElement[];
    if (!lineEls.length) {
      onSelectionLinesChange([0]);
      return;
    }
    const touched: number[] = [];
    lineEls.forEach((child, i) => {
      try {
        if (range.intersectsNode(child)) touched.push(i);
      } catch {
        // fallback
      }
    });
    if (!touched.length) {
      let node: Node | null = range.startContainer;
      while (node && node.parentNode !== el) node = node.parentNode;
      const idx = node ? lineEls.indexOf(node as HTMLElement) : 0;
      touched.push(Math.max(0, idx));
    }
    onSelectionLinesChange(touched);
  }, [onSelectionLinesChange]);

  useEffect(() => {
    const onSelChange = () => computeSelectedLines();
    document.addEventListener('selectionchange', onSelChange);
    return () => document.removeEventListener('selectionchange', onSelChange);
  }, [computeSelectedLines]);

  const readBlocksFromDom = useCallback((): TelaBlock[] => {
    const el = editorRef.current;
    if (!el) return blocksRef.current;
    const out: TelaBlock[] = [];
    let idx = 0;
    const nodes = Array.from(el.childNodes);
    for (const node of nodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = (node.textContent ?? '').replace(/\u200B/g, '');
        if (text || nodes.length === 1) {
          out.push({ id: `ln_${Date.now()}_${idx++}`, kind: 'p', text });
        }
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const elem = node as HTMLElement;
        if (elem.tagName === 'BR') {
          if (nodes.length === 1) out.push({ id: `ln_${Date.now()}_${idx++}`, kind: 'p', text: '' });
          continue;
        }
        // Normalize newly browser-created divs
        if (!elem.classList.contains('tutto-rte-line')) {
          elem.className = 'tutto-rte-line';
        }
        const role = normalizeRole(elem.dataset.role);
        elem.dataset.role = role;
        const align = normalizeAlign(elem.dataset.align || elem.style.textAlign);
        if (align) {
          elem.dataset.align = align;
          elem.style.textAlign = align;
        }
        elem.dataset.lineIdx = String(idx);
        const bid = elem.dataset.bid || `ln_${Date.now()}_${idx}`;
        elem.dataset.bid = bid;
        const rawText = (elem.textContent ?? '').replace(/\u200B/g, '').replace(/\r/g, '');
        out.push({
          id: bid,
          kind: role,
          text: rawText,
          ...(align ? { align } : {}),
        });
        idx++;
      }
    }
    if (!out.length) {
      out.push({ id: `ln_${Date.now()}_0`, kind: 'p', text: '' });
    }
    return out;
  }, []);

  const syncFromDom = useCallback(() => {
    const next = readBlocksFromDom();
    lastSigRef.current = blockSig(next);
    onCommitBlocks(next);
    computeSelectedLines();
  }, [readBlocksFromDom, onCommitBlocks, computeSelectedLines]);

  const activeLineEl = (): HTMLElement | null => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) return null;
    let node: Node | null = sel.getRangeAt(0).startContainer;
    while (node && node.parentNode !== el) node = node.parentNode;
    return node && node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : null;
  };

  const applyRoleToSelectedLines = useCallback((kind: TelaBlockKind) => {
    const cur = readBlocksFromDom();
    const targets = new Set(selLinesRef.current.length ? selLinesRef.current : [0]);
    const allMatch = Array.from(targets).every(i => cur[i]?.kind === kind);
    const nextKind: TelaBlockKind = (kind === 'li' || kind === 'ol' || kind === 'quote') && allMatch ? 'p' : kind;
    const next = cur.map((b, i) => (targets.has(i) ? { ...b, kind: nextKind, semanticLabel: nextKind === 'quote' ? 'quote' : undefined } : b));
    lastSigRef.current = blockSig(next);
    buildDomFromBlocks(next, Array.from(targets));
    onCommitBlocks(next);
  }, [readBlocksFromDom, buildDomFromBlocks, onCommitBlocks]);

  const applyAlignToSelectedLines = useCallback((align: 'left' | 'center' | 'right' | 'justify') => {
    const cur = readBlocksFromDom();
    const targets = new Set(selLinesRef.current.length ? selLinesRef.current : [0]);
    const allLines = targets.size >= cur.length;
    const next = cur.map((b, i) => (targets.has(i) ? { ...b, align } : b));
    lastSigRef.current = blockSig(next);
    buildDomFromBlocks(next, Array.from(targets));
    onCommitBlocks(next);
    if (allLines) onUpdateObject?.({ textAlign: align });
  }, [readBlocksFromDom, buildDomFromBlocks, onCommitBlocks, onUpdateObject]);

  const clearFormatting = useCallback(() => {
    const cur = readBlocksFromDom();
    const targets = new Set(selLinesRef.current.length ? selLinesRef.current : cur.map((_, i) => i));
    const next = cur.map((b, i) => {
      if (!targets.has(i)) return b;
      const clean: TelaBlock = { id: b.id, kind: 'p', text: b.text };
      return clean;
    });
    lastSigRef.current = blockSig(next);
    buildDomFromBlocks(next, Array.from(targets));
    onUpdateObject?.({
      blocks: next,
      text: next.map(b => b.text).join('\n'),
      fontWeight: 400,
      fontStyle: 'normal',
      underline: false,
      strike: false,
      textTransform: 'none',
      letterSpacing: 0,
      textAlign: 'left',
    });
  }, [readBlocksFromDom, buildDomFromBlocks, onUpdateObject]);

  const hasBg = !!(o.backgroundColor && o.backgroundColor !== 'transparent' && o.backgroundColor !== 'none');

  const textContextItems = useCallback((): MenuNode[] => {
    const selStr = window.getSelection()?.toString() ?? '';
    return [
      { kind: 'header', label: 'Text Box' },
      {
        id: 'cut',
        label: 'Cut',
        shortcut: 'Ctrl+X',
        disabled: !selStr,
        onSelect: () => {
          if (selStr) {
            navigator.clipboard?.writeText(selStr).catch(() => {});
            document.execCommand('delete');
            syncFromDom();
          }
        },
      },
      {
        id: 'copy',
        label: 'Copy',
        shortcut: 'Ctrl+C',
        disabled: !selStr,
        onSelect: () => {
          if (selStr) navigator.clipboard?.writeText(selStr).catch(() => {});
        },
      },
      {
        id: 'paste',
        label: 'Paste Plain Text',
        shortcut: 'Ctrl+V',
        onSelect: () => {
          navigator.clipboard?.readText().then(txt => {
            if (!txt) return;
            document.execCommand('insertText', false, txt);
            syncFromDom();
          }).catch(() => {});
        },
      },
      {
        id: 'select-all',
        label: 'Select All',
        shortcut: 'Ctrl+A',
        onSelect: () => {
          const el = editorRef.current;
          if (!el) return;
          const r = document.createRange();
          r.selectNodeContents(el);
          const s = window.getSelection();
          s?.removeAllRanges();
          s?.addRange(r);
          computeSelectedLines();
        },
      },
      { kind: 'separator' },
      {
        id: 'role',
        label: 'Line Role',
        submenu: [
          { id: 'role-p', label: 'Plain Body Text', onSelect: () => applyRoleToSelectedLines('p') },
          { id: 'role-h1', label: 'Heading 1 (H1)', onSelect: () => applyRoleToSelectedLines('h1') },
          { id: 'role-h2', label: 'Heading 2 (H2)', onSelect: () => applyRoleToSelectedLines('h2') },
          { id: 'role-li', label: 'Bullet List (•)', onSelect: () => applyRoleToSelectedLines('li') },
          { id: 'role-ol', label: 'Numbered List (1.)', onSelect: () => applyRoleToSelectedLines('ol') },
          { id: 'role-quote', label: 'Quote / Callout', onSelect: () => applyRoleToSelectedLines('quote') },
        ],
      },
      {
        id: 'align',
        label: 'Align Text',
        submenu: [
          { id: 'al-left', label: 'Align Left', onSelect: () => applyAlignToSelectedLines('left') },
          { id: 'al-center', label: 'Align Center', onSelect: () => applyAlignToSelectedLines('center') },
          { id: 'al-right', label: 'Align Right', onSelect: () => applyAlignToSelectedLines('right') },
          { id: 'al-justify', label: 'Justify', onSelect: () => applyAlignToSelectedLines('justify') },
        ],
      },
      {
        id: 'format',
        label: 'Format',
        submenu: [
          { id: 'fmt-b', label: 'Bold', shortcut: 'Ctrl+B', checked: (o.fontWeight || 400) >= 700, onSelect: () => onUpdateObject?.({ fontWeight: (o.fontWeight || 400) >= 700 ? 400 : 700 }) },
          { id: 'fmt-i', label: 'Italic', shortcut: 'Ctrl+I', checked: o.fontStyle === 'italic', onSelect: () => onUpdateObject?.({ fontStyle: o.fontStyle === 'italic' ? 'normal' : 'italic' }) },
          { id: 'fmt-u', label: 'Underline', shortcut: 'Ctrl+U', checked: !!o.underline, onSelect: () => onUpdateObject?.({ underline: !o.underline }) },
          { id: 'fmt-s', label: 'Strikethrough', checked: !!o.strike, onSelect: () => onUpdateObject?.({ strike: !o.strike }) },
        ],
      },
      { id: 'clear-fmt', label: 'Clear Formatting', onSelect: clearFormatting },
      { kind: 'separator' },
      {
        id: 'toggle-bg',
        label: hasBg ? 'Turn Off Text Box Background' : 'Add Text Box Background',
        onSelect: () => onUpdateObject?.({
          backgroundColor: hasBg ? 'transparent' : 'rgba(255, 255, 255, 0.96)',
          padding: hasBg ? 4 : Math.max(12, o.padding || 12),
          rx: hasBg ? 0 : (o.rx || 8),
        }),
      },
      { id: 'finish-edit', label: 'Finish Editing', shortcut: 'Esc', onSelect: () => onExitEdit?.() },
    ];
  }, [syncFromDom, computeSelectedLines, applyRoleToSelectedLines, applyAlignToSelectedLines, clearFormatting, hasBg, o, onUpdateObject, onExitEdit]);

  const textContextMenuApi = useContextMenu<void>(textContextItems);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      syncFromDom();
      onExitEdit?.();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      onUpdateObject?.({ fontWeight: (o.fontWeight || 400) >= 700 ? 400 : 700 });
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      onUpdateObject?.({ fontStyle: o.fontStyle === 'italic' ? 'normal' : 'italic' });
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'u') {
      e.preventDefault();
      onUpdateObject?.({ underline: !o.underline });
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      const lineEl = activeLineEl();
      const sel = window.getSelection();
      if (lineEl && sel && sel.rangeCount > 0) {
        const role = normalizeRole(lineEl.dataset.role);
        const lineText = (lineEl.textContent ?? '').replace(/\u200B/g, '');
        // Pressing Enter on an empty bullet/numbered/quote line exits that formatting back to plain body text
        if ((role === 'li' || role === 'ol' || role === 'quote') && lineText.trim() === '' && sel.isCollapsed) {
          e.preventDefault();
          lineEl.dataset.role = 'p';
          syncFromDom();
          return;
        }
        // Clean split into a properly-typed sibling line (headings drop to plain 'p', lists continue list)
        e.preventDefault();
        const range = sel.getRangeAt(0);
        if (!range.collapsed) range.deleteContents();
        const afterRange = document.createRange();
        afterRange.selectNodeContents(lineEl);
        afterRange.setStart(range.endContainer, range.endOffset);
        const tailText = afterRange.extractContents().textContent?.replace(/\u200B/g, '') ?? '';
        if (!(lineEl.textContent ?? '').replace(/\u200B/g, '')) {
          lineEl.innerHTML = '<br>';
        }
        const nextRole: TelaBlockKind = role === 'li' || role === 'ol' ? role : 'p';
        const nextDiv = document.createElement('div');
        nextDiv.className = 'tutto-rte-line';
        nextDiv.dataset.role = nextRole;
        nextDiv.dataset.bid = `ln_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        if (lineEl.dataset.align) {
          nextDiv.dataset.align = lineEl.dataset.align;
          nextDiv.style.textAlign = lineEl.dataset.align;
        }
        if (tailText) nextDiv.textContent = tailText;
        else nextDiv.appendChild(document.createElement('br'));
        lineEl.after(nextDiv);
        const newRange = document.createRange();
        newRange.setStart(nextDiv, 0);
        newRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newRange);
        syncFromDom();
        return;
      }
    }
    if (e.key === 'Backspace') {
      const lineEl = activeLineEl();
      const sel = window.getSelection();
      if (lineEl && sel && sel.rangeCount > 0 && sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        const role = normalizeRole(lineEl.dataset.role);
        // Check if caret is at the very beginning of a formatted line
        const pre = document.createRange();
        pre.selectNodeContents(lineEl);
        pre.setEnd(range.startContainer, range.startOffset);
        if (pre.toString().replace(/\u200B/g, '').length === 0 && role !== 'p') {
          e.preventDefault();
          lineEl.dataset.role = 'p';
          syncFromDom();
          return;
        }
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const plain = e.clipboardData.getData('text/plain');
    if (!plain) return;
    const lines = plain.replace(/\r\n/g, '\n').split('\n');
    if (lines.length === 1) {
      document.execCommand('insertText', false, lines[0]);
      syncFromDom();
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const lineEl = activeLineEl();
    if (!lineEl) {
      document.execCommand('insertText', false, plain);
      syncFromDom();
      return;
    }
    const afterRange = document.createRange();
    afterRange.selectNodeContents(lineEl);
    afterRange.setStart(range.endContainer, range.endOffset);
    const tailText = afterRange.extractContents().textContent?.replace(/\u200B/g, '') ?? '';
    const headText = (lineEl.textContent ?? '').replace(/\u200B/g, '');
    lineEl.textContent = headText + lines[0];
    let anchor: HTMLElement = lineEl;
    for (let i = 1; i < lines.length; i++) {
      const d = document.createElement('div');
      d.className = 'tutto-rte-line';
      d.dataset.role = 'p';
      d.dataset.bid = `ln_${Date.now()}_${i}`;
      const txt = i === lines.length - 1 ? lines[i] + tailText : lines[i];
      if (txt) d.textContent = txt;
      else d.appendChild(document.createElement('br'));
      anchor.after(d);
      anchor = d;
    }
    const caret = document.createRange();
    caret.selectNodeContents(anchor);
    caret.collapse(false);
    sel.removeAllRanges();
    sel.addRange(caret);
    syncFromDom();
  };

  return (
    <>
      <style>{TUTTO_RTE_CSS}</style>
      <div
        ref={editorRef}
        className="tutto-rte-editor"
        contentEditable
        suppressContentEditableWarning
        spellCheck
        onPointerDown={e => e.stopPropagation()}
        onMouseDown={e => e.stopPropagation()}
        onClick={e => { e.stopPropagation(); computeSelectedLines(); }}
        onDoubleClick={e => e.stopPropagation()}
        onMouseUp={computeSelectedLines}
        onKeyUp={computeSelectedLines}
        onInput={syncFromDom}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onContextMenu={e => {
          e.preventDefault();
          e.stopPropagation();
          computeSelectedLines();
          textContextMenuApi.openAt(e.clientX, e.clientY, undefined);
        }}
        style={{ width: '100%', minHeight: '100%' }}
      />
      {textContextMenuApi.node}
    </>
  );
};

export const ObjectEl: React.FC<{
  o: TelaVectorObject;
  writerTexts?: Record<string, string>;
  interactive: boolean;
  /** Thumbnails/galleries: LOTTIE shows its poster frame instead of a live player. */
  staticRender?: boolean;
  isSelected?: boolean;
  isEditing?: boolean;
  activeBlockIdx?: number;
  selectedLineIndices?: number[];
  onFocusBlock?: (idx: number) => void;
  onSelectionLinesChange?: (indices: number[]) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  onUpdateObject?: (patch: Partial<TelaVectorObject>) => void;
  onExitEdit?: () => void;
  onPointerDown?: (e: React.PointerEvent) => void;
  onPointerMove?: (e: React.PointerEvent) => void;
  onPointerUp?: (e: React.PointerEvent) => void;
  onPointerCancel?: (e: React.PointerEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}> = ({
  o,
  writerTexts,
  interactive,
  staticRender,
  isSelected,
  isEditing,
  activeBlockIdx = 0,
  selectedLineIndices,
  onFocusBlock,
  onSelectionLinesChange,
  onDoubleClick,
  onUpdateObject,
  onExitEdit,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onContextMenu,
}) => {
  if (o.hidden) return null;
  if (usesSerializer(o) && !isEditing) {
    return <g data-tela-geom="1" data-oid={o.id} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onContextMenu={onContextMenu} onDoubleClick={onDoubleClick}
      style={{ cursor: interactive ? 'move' : 'default', pointerEvents: 'auto' }} dangerouslySetInnerHTML={{ __html: geomSvg(o, writerTexts) }} />;
  }
  const b = objBounds(o);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const gradientId = `tela_gradient_${o.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const angle = (o.gradient?.angle ?? 0) * Math.PI / 180;
  const gradientDef = o.gradient ? <defs>{o.gradient.kind === 'RADIAL'
    ? <radialGradient id={gradientId}>{o.gradient.stops.map((stop, index) => <stop key={index} offset={`${stop.offset * 100}%`} stopColor={stop.color} stopOpacity={stop.opacity ?? 1}/>)}</radialGradient>
    : <linearGradient id={gradientId} x1={`${50 - Math.cos(angle) * 50}%`} y1={`${50 - Math.sin(angle) * 50}%`} x2={`${50 + Math.cos(angle) * 50}%`} y2={`${50 + Math.sin(angle) * 50}%`}>{o.gradient.stops.map((stop, index) => <stop key={index} offset={`${stop.offset * 100}%`} stopColor={stop.color} stopOpacity={stop.opacity ?? 1}/>)}</linearGradient>}</defs> : null;
  // Finish: drop shadow and/or gaussian blur become one SVG filter per object.
  const filterId = `tela_filter_${o.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const hasFilter = !!o.shadow || !!(o.blur && o.blur > 0);
  const filterDef = hasFilter ? <defs><filter id={filterId} x="-40%" y="-40%" width="180%" height="180%" colorInterpolationFilters="sRGB">
    {o.blur && o.blur > 0 ? <feGaussianBlur stdDeviation={o.blur} /> : null}
    {o.shadow ? <feDropShadow dx={o.shadow.x} dy={o.shadow.y} stdDeviation={o.shadow.blur} floodColor={o.shadow.color} /> : null}
  </filter></defs> : null;
  const decorate = (node: React.ReactNode) => <>{gradientDef}{filterDef}{node}</>;
  const finish: React.SVGProps<any> = {
    filter: hasFilter ? `url(#${filterId})` : undefined,
    strokeDasharray: o.strokeDash && o.strokeDash.length ? o.strokeDash.join(' ') : undefined,
  };
  const blendStyle: React.CSSProperties = o.blendMode && o.blendMode !== 'normal' ? { mixBlendMode: o.blendMode as any } : {};
  const common: React.SVGProps<any> = {
    fill: o.gradient ? `url(#${gradientId})` : o.fill, stroke: o.stroke, strokeWidth: o.strokeWidth, opacity: o.opacity,
    transform: o.rotation ? `rotate(${o.rotation} ${cx} ${cy})` : undefined,
    onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onContextMenu, onDoubleClick,
    style: { cursor: interactive ? 'move' : 'default', pointerEvents: 'auto', ...blendStyle },
    strokeLinecap: 'round', strokeLinejoin: 'round', ...finish,
  };
  if ((o.kind === 'RECT' || o.kind === 'ELLIPSE') && o.visualFill) {
    // Live visual fill: the visual inside the shape, the shape on top carrying stroke + hit area.
    const shapeProps = { ...common, fill: o.visualFill.mode === 'mask' ? 'none' : 'transparent' };
    return decorate(<><TelaVisualFillLayer o={o} paint={o.visualFill} staticRender={staticRender} />{o.kind === 'RECT'
      ? <rect x={o.x} y={o.y} width={Math.max(0, o.w)} height={Math.max(0, o.h)} rx={o.rx ?? 2} {...shapeProps} />
      : <ellipse cx={o.x + o.w / 2} cy={o.y + o.h / 2} rx={Math.max(0, o.w / 2)} ry={Math.max(0, o.h / 2)} {...shapeProps} />}</>);
  }
  if (o.kind === 'RECT') return decorate(<rect x={o.x} y={o.y} width={Math.max(0, o.w)} height={Math.max(0, o.h)} rx={o.rx ?? 2} {...common} />);
  if (o.kind === 'ELLIPSE') return decorate(<ellipse cx={o.x + o.w / 2} cy={o.y + o.h / 2} rx={Math.max(0, o.w / 2)} ry={Math.max(0, o.h / 2)} {...common} />);
  if (o.kind === 'LINE' && o.points) return <line x1={o.points[0]} y1={o.points[1]} x2={o.points[2]} y2={o.points[3]} {...common} />;
  if (o.kind === 'IMAGE' && o.sourceImageSrc && o.sourceCrop) {
    const c = o.sourceCrop;
    return decorate(<g transform={o.rotation ? `rotate(${o.rotation} ${cx} ${cy})` : undefined} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onContextMenu={onContextMenu} style={{ cursor: interactive ? 'move' : 'default', pointerEvents: 'auto', ...blendStyle }} opacity={o.opacity} {...finish}><svg x={o.x} y={o.y} width={o.w} height={o.h} viewBox={`${c.x} ${c.y} ${c.width} ${c.height}`} preserveAspectRatio="none" style={{ overflow: 'hidden' }}>{o.pixelsFx?.live && !staticRender
      ? <foreignObject x={0} y={0} width={c.sourceWidth} height={c.sourceHeight}><TelaFxLiveImage sourceSrc={o.sourceImageSrc} fx={o.pixelsFx} /></foreignObject>
      : <TelaLocalImage localKey={o.pixelsFx?.filteredSrc ? undefined : o.localMediaKey} src={o.pixelsFx?.filteredSrc || o.sourceImageSrc} width={c.sourceWidth} height={c.sourceHeight} />}</svg></g>);
  }
  if (o.kind === 'LOTTIE') {
    const L = o.lottie;
    const w = Math.max(1, o.w), h = Math.max(1, o.h);
    const par = !L || L.fit === 'contain' ? 'xMidYMid meet' : L.fit === 'cover' ? 'xMidYMid slice' : 'none';
    const body = L && !staticRender
      ? <foreignObject x={o.x} y={o.y} width={w} height={h} style={{ overflow: 'hidden', pointerEvents: 'none' }}><TelaLottieCanvas spec={L} objectId={o.id} label={o.objectLabel} /></foreignObject>
      : L?.posterSrc
        ? <svg x={o.x} y={o.y} width={w} height={h} style={{ overflow: 'hidden' }}><image href={L.posterSrc} x={0} y={0} width={w} height={h} preserveAspectRatio={par} /></svg>
        : <g><rect x={o.x} y={o.y} width={w} height={h} rx={6} fill="rgba(0,218,243,.08)" stroke="rgba(0,163,184,.6)" strokeWidth={1.5} strokeDasharray="6 4" /><text x={o.x + w / 2} y={o.y + h / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.max(10, Math.min(28, Math.min(w, h) / 6))} fontWeight={800} fontFamily="system-ui, sans-serif" fill="rgba(0,120,140,.85)">Lottie{o.objectLabel ? ` · ${o.objectLabel}` : ''}</text></g>;
    return decorate(<g transform={o.rotation ? `rotate(${o.rotation} ${cx} ${cy})` : undefined} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onContextMenu={onContextMenu} style={{ cursor: interactive ? 'move' : 'default', pointerEvents: 'auto', ...blendStyle }} opacity={o.opacity} {...finish} data-tela-kind="LOTTIE">
      {body}
      <rect x={o.x} y={o.y} width={w} height={h} fill="transparent" />
    </g>);
  }
  if (o.kind === 'MOTION_TEMPLATE') {
    const M = o.motionTemplate;
    const w = Math.max(1, o.w), h = Math.max(1, o.h);
    const body = M && !staticRender
      ? <foreignObject x={o.x} y={o.y} width={w} height={h} style={{ overflow: 'hidden', pointerEvents: 'none' }}><TelaMotionTemplateCanvas spec={M} width={w} height={h} objectId={o.id} label={o.objectLabel} /></foreignObject>
      : M?.posterSrc
        ? <svg x={o.x} y={o.y} width={w} height={h} style={{ overflow: 'hidden' }}><image href={M.posterSrc} x={0} y={0} width={w} height={h} preserveAspectRatio="none" /></svg>
        : <g><rect x={o.x} y={o.y} width={w} height={h} rx={6} fill="rgba(255,140,0,.08)" stroke="rgba(200,110,0,.6)" strokeWidth={1.5} strokeDasharray="6 4" /><text x={o.x + w / 2} y={o.y + h / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.max(10, Math.min(28, Math.min(w, h) / 6))} fontWeight={800} fontFamily="system-ui, sans-serif" fill="rgba(160,90,0,.85)">Motion{o.objectLabel ? ` · ${o.objectLabel}` : ''}</text></g>;
    return decorate(<g transform={o.rotation ? `rotate(${o.rotation} ${cx} ${cy})` : undefined} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onContextMenu={onContextMenu} style={{ cursor: interactive ? 'move' : 'default', pointerEvents: 'auto', ...blendStyle }} opacity={o.opacity} {...finish} data-tela-kind="MOTION_TEMPLATE">
      {body}
      <rect x={o.x} y={o.y} width={w} height={h} fill="transparent" />
    </g>);
  }
  if (o.kind === 'VISUALIZER') {
    const V = o.visualizer;
    const w = Math.max(1, o.w), h = Math.max(1, o.h);
    const body = V && !staticRender
      ? <foreignObject x={o.x} y={o.y} width={w} height={h} style={{ overflow: 'hidden', pointerEvents: 'none' }}><TelaVisualizerCanvas spec={V} width={w} height={h} objectId={o.id} label={o.objectLabel} /></foreignObject>
      : V?.posterSrc
        ? <svg x={o.x} y={o.y} width={w} height={h} style={{ overflow: 'hidden' }}><image href={V.posterSrc} x={0} y={0} width={w} height={h} preserveAspectRatio="xMidYMid slice" /></svg>
        : <g><rect x={o.x} y={o.y} width={w} height={h} rx={6} fill="rgba(0,218,243,.08)" stroke="rgba(0,163,184,.6)" strokeWidth={1.5} strokeDasharray="6 4" /><text x={o.x + w / 2} y={o.y + h / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.max(10, Math.min(28, Math.min(w, h) / 6))} fontWeight={800} fontFamily="system-ui, sans-serif" fill="rgba(0,120,140,.85)">Visualizer{o.objectLabel ? ` · ${o.objectLabel}` : ''}</text></g>;
    return decorate(<g transform={o.rotation ? `rotate(${o.rotation} ${cx} ${cy})` : undefined} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onContextMenu={onContextMenu} style={{ cursor: interactive ? 'move' : 'default', pointerEvents: 'auto', ...blendStyle }} opacity={o.opacity} {...finish} data-tela-kind="VISUALIZER">
      {body}
      <rect x={o.x} y={o.y} width={w} height={h} fill="transparent" />
    </g>);
  }
  if (o.kind === 'PATH' && o.svgPathData) {
    const ox = o.pathOriginX ?? o.x, oy = o.pathOriginY ?? o.y;
    const sx = o.w / Math.max(1, o.pathOriginW ?? o.w), sy = o.h / Math.max(1, o.pathOriginH ?? o.h);
    const strokeScale = Math.max(.0001, Math.sqrt(Math.abs(sx * sy)));
    return decorate(<g transform={o.rotation ? `rotate(${o.rotation} ${cx} ${cy})` : undefined} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onContextMenu={onContextMenu} style={{ cursor: interactive ? 'move' : 'default', pointerEvents: 'auto', ...blendStyle }} opacity={o.opacity} {...finish}><path d={o.svgPathData} fill={o.gradient ? `url(#${gradientId})` : o.fill} stroke={o.stroke} strokeWidth={o.strokeWidth / strokeScale} strokeLinecap="round" strokeLinejoin="round" fillRule="evenodd" transform={`translate(${o.x} ${o.y}) scale(${sx} ${sy}) translate(${-ox} ${-oy})`} /></g>);
  }
  if (o.kind === 'PATH' && o.points) {
    const pts = [];
    for (let i = 0; i + 1 < o.points.length; i += 2) pts.push(`${o.points[i]},${o.points[i + 1]}`);
    if (!o.pathClosed && o.points.length >= 6) return decorate(<path d={pathData(o.points)} {...common} />);
    return decorate(o.pathClosed ? <polygon points={pts.join(' ')} {...common} /> : <polyline points={pts.join(' ')} {...common} />);
  }
  if (o.kind === 'TEXT') {
    const size = o.fontSize || 18;
    const align = o.textAlign || 'left';
    const isRichTextBox = !!isEditing || !!o.blocks?.length || !!o.wrap || !!o.backgroundColor || !!o.padding || (o.w >= 60 && o.h >= 24);

    if (isRichTextBox) {
      const boxW = Math.max(80, o.w || 320);
      const boxH = Math.max(32, o.h || 120);
      const bg = o.backgroundColor || 'transparent';
      const border = o.stroke && o.stroke !== 'none' && o.strokeWidth > 0
        ? `${o.strokeWidth}px solid ${o.stroke}`
        : 'none';
      const pad = o.padding !== undefined ? o.padding : (bg !== 'transparent' ? 14 : 4);
      const textColor = o.fill && o.fill !== 'none' ? o.fill : '#1E1B26';
      const fontFamily = o.fontFamily || 'Inter, system-ui, -apple-system, sans-serif';
      const leading = o.lineHeight ?? 1.5;
      const tracking = o.letterSpacing ? `${o.letterSpacing * size}px` : undefined;
      const textDecor = o.underline ? 'underline' : o.strike ? 'line-through' : undefined;
      // A text layer is a page-sized sheet: its empty area clicks through to the page
      // beneath, only the written lines catch the pointer (until it is selected).
      const sheet = o.textRole === 'LAYER';
      const sheetIdle = sheet && !isEditing && !isSelected;

      const renderedBlocks: TelaBlock[] = blocksOfTextObject(o);

      const handleCommitBlocks = (nextBlocks: TelaBlock[]) => {
        if (!onUpdateObject) return;
        const hasAnyRoleOrAlign = nextBlocks.some(b => b.kind !== 'p' || !!b.align);
        const fullText = nextBlocks.map(b => b.text).join('\n');
        onUpdateObject(
          hasAnyRoleOrAlign || nextBlocks.length > 1 || !!o.blocks?.length
            ? { blocks: nextBlocks, text: fullText, wrap: true }
            : { blocks: undefined, text: fullText },
        );
      };

      const layerStyleMat = o.geom?.material?.preset === 'layerStyle' ? o.geom.material : null;
      const lsFilterId = `tela_ls_${o.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const lsFilterMarkup = layerStyleMat ? materialFilter(lsFilterId, layerStyleMat, { x: o.x, y: o.y, w: boxW, h: boxH }) : '';
      const effectiveFilter = lsFilterMarkup ? `url(#${lsFilterId})` : finish.filter;

      const text3DShadow = compute3DTextShadow(o.extrusion3D, o.material3D);
      const perspectiveTransform = (o.tiltX || o.tiltY)
        ? `perspective(800px) rotateX(${o.tiltX || 0}deg) rotateY(${o.tiltY || 0}deg)`
        : undefined;
      const shapeClip = computeShapeClipPath(o.textArrayShape);

      let textBg: string | undefined;
      let textFillColor: string | undefined = textColor;
      let bgClip: string | undefined;

      if (o.textMask === 'IMAGE' && o.textMaskUrl) {
        textBg = `url(${o.textMaskUrl}) center / cover`;
        textFillColor = 'transparent';
        bgClip = 'text';
      } else if (o.generativeEffect) {
        const st = o.generativeEffect.style;
        const grad = st === 'JUNGLE_FLORAL' ? 'linear-gradient(135deg, #10b981 0%, #047857 50%, #f472b6 100%)'
          : st === 'CYBER_CIRCUIT' ? 'linear-gradient(135deg, #0284c7 0%, #00f2fe 50%, #a855f7 100%)'
          : st === 'MOLTEN_MAGMA' ? 'linear-gradient(135deg, #fbbf24 0%, #ef4444 50%, #7f1d1d 100%)'
          : st === 'GLACIAL_ICE' ? 'linear-gradient(135deg, #e0f2fe 0%, #38bdf8 50%, #1e40af 100%)'
          : st === 'GOLDEN_FILIGREE' ? 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #713f12 100%)'
          : st === 'COSMIC_NEBULA' ? 'linear-gradient(135deg, #d946ef 0%, #6366f1 50%, #09090b 100%)'
          : st === 'SWEET_CANDY' ? 'linear-gradient(135deg, #f472b6 0%, #fb7185 50%, #fbcfe8 100%)'
          : 'linear-gradient(135deg, #d97706 0%, #b45309 50%, #451a03 100%)';
        textBg = o.generativeEffect.textureUrl ? `url(${o.generativeEffect.textureUrl}) center / cover` : grad;
        textFillColor = 'transparent';
        bgClip = 'text';
      } else if (o.material3D === 'HOLOGRAPHIC') {
        textBg = 'linear-gradient(135deg, #00DAF3 0%, #D40055 35%, #FFC107 70%, #06D6A0 100%)';
        textFillColor = 'transparent';
        bgClip = 'text';
      } else if (o.material3D === 'CHROME_LIQUID') {
        textBg = 'linear-gradient(135deg, #FFFFFF 0%, #B0C4DE 50%, #46556B 100%)';
        textFillColor = 'transparent';
        bgClip = 'text';
      } else if (o.material3D === 'GOLD_BRASS') {
        textBg = 'linear-gradient(135deg, #FFE57F 0%, #FFC107 50%, #B8860B 100%)';
        textFillColor = 'transparent';
        bgClip = 'text';
      }

      let olNum = 0;

      return decorate(
        <>
          {lsFilterMarkup && <defs dangerouslySetInnerHTML={{ __html: lsFilterMarkup }} />}
          <g
            data-oid={o.id}
            transform={o.rotation ? `rotate(${o.rotation} ${cx} ${cy})` : undefined}
            onPointerDown={isEditing ? e => e.stopPropagation() : onPointerDown}
            onPointerMove={isEditing ? undefined : onPointerMove}
            onPointerUp={isEditing ? undefined : onPointerUp}
            onPointerCancel={isEditing ? undefined : onPointerCancel}
            onContextMenu={isEditing ? undefined : onContextMenu}
            onDoubleClick={onDoubleClick}
            style={{ cursor: isEditing ? 'text' : (interactive ? 'move' : 'default'), pointerEvents: sheetIdle ? 'none' : 'auto', ...blendStyle }}
            opacity={o.opacity}
            {...finish}
            filter={effectiveFilter}
            data-tela-kind={sheet ? 'TEXT_LAYER' : 'TEXT_BOX'}
          >
            <foreignObject
              x={o.x}
              y={o.y}
              width={boxW}
              height={boxH}
              style={{ overflow: 'visible', pointerEvents: sheetIdle ? 'none' : 'auto' }}
            >
              {sheetIdle && <style>{'.tela-text-sheet-idle>*{pointer-events:auto}'}</style>}
              <div
                onDoubleClick={onDoubleClick}
                className={sheetIdle ? 'tela-text-sheet-idle' : undefined}
                style={{
                  pointerEvents: sheetIdle ? 'none' : undefined,
                  width: '100%',
                  minHeight: '100%',
                  boxSizing: 'border-box',
                  background: textBg ? undefined : bg,
                  backgroundImage: textBg,
                  WebkitBackgroundClip: bgClip as any,
                  WebkitTextFillColor: isEditing && textFillColor === 'transparent' ? textColor : textFillColor,
                  clipPath: shapeClip,
                  transform: perspectiveTransform,
                  transformStyle: perspectiveTransform ? 'preserve-3d' : undefined,
                  textShadow: text3DShadow,
                  borderRadius: o.rx ? `${o.rx}px` : undefined,
                  border: isEditing ? (sheet ? '1px dashed rgba(0, 218, 243, 0.55)' : '1.5px solid var(--pj-cyan, #00DAF3)') : border,
                  boxShadow: isEditing && !sheet ? '0 0 0 3px rgba(0, 218, 243, 0.2)' : undefined,
                  padding: `${pad}px`,
                  color: textFillColor === 'transparent' && !isEditing ? undefined : textColor,
                  fontFamily,
                  fontSize: `${size}px`,
                  lineHeight: leading,
                  letterSpacing: tracking,
                  textAlign: align,
                  fontWeight: o.fontWeight || 400,
                  fontStyle: o.fontStyle || 'normal',
                  textTransform: o.textTransform || 'none',
                  textDecoration: textDecor,
                  columnCount: o.columns && o.columns > 1 ? o.columns : undefined,
                  columnGap: o.columns && o.columns > 1 ? '18px' : undefined,
                  wordBreak: 'break-word',
                  userSelect: isEditing || isSelected ? 'text' : 'none',
                  cursor: isEditing ? 'text' : (interactive ? 'move' : 'default'),
                  mixBlendMode: o.textMask === 'KNOCKOUT' ? 'difference' : (o.blendMode || undefined) as any,
                }}
              >
                {isEditing ? (
                  <UnifiedRichTextEditor
                    object={o}
                    blocks={renderedBlocks}
                    selectedLineIndices={selectedLineIndices ?? [activeBlockIdx]}
                    onSelectionLinesChange={indices => {
                      onSelectionLinesChange?.(indices);
                      if (indices.length > 0) onFocusBlock?.(indices[0]);
                    }}
                    onCommitBlocks={handleCommitBlocks}
                    onUpdateObject={onUpdateObject}
                    onExitEdit={onExitEdit}
                  />
                ) : (
                  renderedBlocks.map((blk, idx) => {
                    const bText = blk.text ?? '';
                    const isQuote = blk.kind === 'quote' || blk.semanticLabel?.toLowerCase().includes('quote') || (blk as any).textRole === 'QUOTE';
                    if (blk.kind === 'ol') olNum++; else olNum = 0;
                    const lineAlign = blk.align ? { textAlign: blk.align } : undefined;

                    if (blk.kind === 'h1') {
                      return (
                        <div key={blk.id || idx} style={{ fontWeight: 800, fontSize: '1.48em', marginBottom: '0.28em', lineHeight: 1.22, letterSpacing: '-0.02em', ...lineAlign }}>
                          {bText || <span style={{ opacity: 0.35 }}>Heading 1</span>}
                        </div>
                      );
                    }
                    if (blk.kind === 'h2') {
                      return (
                        <div key={blk.id || idx} style={{ fontWeight: 700, fontSize: '1.22em', marginBottom: '0.22em', lineHeight: 1.28, letterSpacing: '-0.01em', ...lineAlign }}>
                          {bText || <span style={{ opacity: 0.35 }}>Heading 2</span>}
                        </div>
                      );
                    }
                    if (blk.kind === 'li') {
                      return (
                        <div key={blk.id || idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', marginBottom: '0.18em', ...lineAlign }}>
                          <span style={{ color: 'var(--pj-magenta, #D40055)', fontWeight: 800, flexShrink: 0 }}>•</span>
                          <span style={{ flex: 1 }}>{bText || <span style={{ opacity: 0.35 }}>List item</span>}</span>
                        </div>
                      );
                    }
                    if (blk.kind === 'ol') {
                      return (
                        <div key={blk.id || idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', marginBottom: '0.18em', ...lineAlign }}>
                          <span style={{ color: '#00A7BE', fontWeight: 700, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{olNum}.</span>
                          <span style={{ flex: 1 }}>{bText || <span style={{ opacity: 0.35 }}>List item</span>}</span>
                        </div>
                      );
                    }
                    if (isQuote) {
                      return (
                        <div
                          key={blk.id || idx}
                          style={{
                            borderLeft: '3px solid var(--pj-lilac, #8B5CFF)',
                            paddingLeft: '10px',
                            margin: '4px 0',
                            fontStyle: 'italic',
                            background: 'rgba(139, 92, 255, 0.09)',
                            borderRadius: '0 6px 6px 0',
                            ...lineAlign,
                          }}
                        >
                          {bText || <span style={{ opacity: 0.35 }}>Quote or callout…</span>}
                        </div>
                      );
                    }
                    return (
                      <div key={blk.id || idx} style={{ marginBottom: '0.2em', minHeight: '1.2em', whiteSpace: 'pre-wrap', ...lineAlign }}>
                        {bText || (renderedBlocks.length === 1 ? <span style={{ opacity: 0.35 }}>Type text…</span> : '\u00A0')}
                      </div>
                    );
                  })
                )}
              </div>
            </foreignObject>
            {!isEditing && <rect x={o.x} y={o.y} width={boxW} height={boxH} fill="transparent" onDoubleClick={onDoubleClick} />}
          </g>
        </>
      );
    }

    const lines = textLines(o, writerTexts);
    const ax = align === 'center' ? o.x + o.w / 2 : align === 'right' ? o.x + o.w : o.x;
    const leading = size * (o.lineHeight ?? 1.22);
    const outlined = o.stroke !== 'none' && o.strokeWidth > 0;
    return decorate(
      <text
        x={ax} y={o.y + size} fill={o.gradient ? `url(#${gradientId})` : o.fill} opacity={o.opacity}
        fontSize={size} fontFamily={o.fontFamily || 'system-ui, sans-serif'} fontWeight={o.fontWeight || 400}
        fontStyle={o.fontStyle === 'italic' ? 'italic' : undefined}
        letterSpacing={o.letterSpacing ? o.letterSpacing * size : undefined}
        textAnchor={align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'}
        stroke={outlined ? o.stroke : undefined} strokeWidth={outlined ? o.strokeWidth : undefined} paintOrder="stroke" strokeLinejoin="round"
        transform={o.rotation ? `rotate(${o.rotation} ${cx} ${cy})` : undefined}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onContextMenu={onContextMenu} onDoubleClick={onDoubleClick}
        style={{ cursor: interactive ? 'move' : 'default', userSelect: 'none', pointerEvents: 'auto', ...blendStyle }}
        {...finish}
      >
        {lines.map((ln, i) => (
          <tspan key={i} x={ax} dy={i === 0 ? 0 : leading}>{ln === '' ? ' ' : ln}</tspan>
        ))}
      </text>
    );
  }
  return null;
};

export const TelaTypographyToolbar: React.FC<{
  object: TelaVectorObject;
  onUpdate: (patch: Partial<TelaVectorObject>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  bounds: { x: number; y: number; w: number; h: number };
  isEditing?: boolean;
  activeBlockIdx?: number;
  selectedLineIndices?: number[];
  onToggleEdit?: () => void;
  onOpenEffects?: () => void;
}> = ({
  object: o,
  onUpdate,
  onDelete,
  onDuplicate,
  bounds,
  isEditing,
  activeBlockIdx = 0,
  selectedLineIndices,
  onToggleEdit,
  onOpenEffects,
}) => {
  const size = o.fontSize || 18;
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [tbSize, setTbSize] = useState({ w: 620, h: 44 });
  const [anchorPos, setAnchorPos] = useState<{ x: number; y: number } | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const clampToViewport = useCallback((x: number, y: number, w: number, h: number) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const pad = 12;
    return {
      x: Math.max(pad, Math.min(vw - Math.min(w, vw - pad * 2) - pad, x)),
      y: Math.max(pad, Math.min(vh - Math.min(h, vh - pad * 2) - pad, y)),
    };
  }, []);

  const recomputeAnchor = useCallback(() => {
    if (typeof window === 'undefined') return;
    const tbW = toolbarRef.current?.offsetWidth || tbSize.w;
    const tbH = toolbarRef.current?.offsetHeight || tbSize.h;
    const escId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(o.id) : o.id.replace(/"/g, '\\"');
    const el = document.querySelector(`[data-oid="${escId}"]`);
    const rect = el?.getBoundingClientRect();
    if (rect && (rect.width > 0 || rect.height > 0)) {
      const prefX = rect.left + rect.width / 2 - tbW / 2;
      const aboveY = rect.top - tbH - 12;
      const prefY = aboveY >= 56 ? aboveY : rect.bottom + 12;
      setAnchorPos(clampToViewport(prefX, prefY, tbW, tbH));
    } else {
      setAnchorPos(clampToViewport(window.innerWidth / 2 - tbW / 2, 74, tbW, tbH));
    }
  }, [o.id, tbSize.w, tbSize.h, clampToViewport]);

  useLayoutEffect(() => {
    const el = toolbarRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 0 && h > 0) setTbSize(prev => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [o.id, isEditing]);

  useEffect(() => {
    recomputeAnchor();
    const onWin = () => {
      recomputeAnchor();
      setDragPos(prev => (prev ? clampToViewport(prev.x, prev.y, toolbarRef.current?.offsetWidth || tbSize.w, toolbarRef.current?.offsetHeight || tbSize.h) : null));
    };
    window.addEventListener('resize', onWin);
    window.addEventListener('scroll', onWin, true);
    return () => {
      window.removeEventListener('resize', onWin);
      window.removeEventListener('scroll', onWin, true);
    };
  }, [recomputeAnchor, clampToViewport, bounds.x, bounds.y, bounds.w, bounds.h, tbSize.w, tbSize.h]);

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const current = dragPos ?? anchorPos ?? { x: 40, y: 74 };
    const startX = e.clientX;
    const startY = e.clientY;
    const w = toolbarRef.current?.offsetWidth || tbSize.w;
    const h = toolbarRef.current?.offsetHeight || tbSize.h;
    setDragging(true);
    const onMove = (ev: PointerEvent) => {
      setDragPos(clampToViewport(current.x + (ev.clientX - startX), current.y + (ev.clientY - startY), w, h));
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const blocks = useMemo(() => blocksOfTextObject(o), [o]);
  const targetIndices = useMemo(() => {
    const raw = isEditing && selectedLineIndices && selectedLineIndices.length
      ? selectedLineIndices
      : isEditing
      ? [Math.min(Math.max(0, activeBlockIdx), blocks.length - 1)]
      : blocks.map((_, i) => i);
    const clamped = raw.filter(i => i >= 0 && i < blocks.length);
    return clamped.length ? clamped : [0];
  }, [isEditing, selectedLineIndices, activeBlockIdx, blocks]);

  const activeKinds = useMemo(() => new Set(targetIndices.map(i => blocks[i]?.kind ?? 'p')), [targetIndices, blocks]);
  const currentRole: TelaBlockKind | 'mixed' = activeKinds.size === 1 ? (Array.from(activeKinds)[0] as TelaBlockKind) : 'mixed';
  const currentAlign = useMemo(() => {
    const aligns = new Set(targetIndices.map(i => blocks[i]?.align || o.textAlign || 'left'));
    return aligns.size === 1 ? Array.from(aligns)[0] : (o.textAlign || 'left');
  }, [targetIndices, blocks, o.textAlign]);

  const applyLineRole = (kind: TelaBlockKind, toggleOffToPlain = false) => {
    const existing = blocks.map(b => ({ ...b }));
    const targets = new Set(targetIndices);
    const allAlready = Array.from(targets).every(i => existing[i]?.kind === kind);
    const finalKind: TelaBlockKind = toggleOffToPlain && allAlready ? 'p' : kind;
    const next = existing.map((b, i) =>
      targets.has(i) ? { ...b, kind: finalKind, semanticLabel: finalKind === 'quote' ? 'quote' : undefined } : b,
    );
    onUpdate(editedTextPatch(o, { blocks: next, text: next.map(b => b.text).join('\n'), wrap: true }));
  };

  const applyAlign = (align: 'left' | 'center' | 'right' | 'justify') => {
    if (!isEditing || targetIndices.length >= blocks.length) {
      const nextBlocks = o.blocks?.length ? o.blocks.map(b => ({ ...b, align })) : undefined;
      onUpdate(editedTextPatch(o, { textAlign: align, ...(nextBlocks ? { blocks: nextBlocks } : {}) }));
      return;
    }
    const targets = new Set(targetIndices);
    const next = blocks.map((b, i) => (targets.has(i) ? { ...b, align } : b));
    onUpdate(editedTextPatch(o, { blocks: next, text: next.map(b => b.text).join('\n'), wrap: true }));
  };

  const clearFormatting = () => {
    const targets = new Set(targetIndices);
    const allSelected = !isEditing || targets.size >= blocks.length;
    const next = blocks.map((b, i) => (targets.has(i) ? { id: b.id, kind: 'p' as const, text: b.text } : b));
    const allPlain = next.every(b => b.kind === 'p' && !b.align);
    onUpdate(editedTextPatch(o, {
      blocks: allPlain ? undefined : next,
      text: next.map(b => b.text).join('\n'),
      ...(allSelected
        ? {
            fontWeight: 400,
            fontStyle: 'normal',
            underline: false,
            strike: false,
            textTransform: 'none',
            letterSpacing: 0,
            textAlign: 'left',
          }
        : {}),
    }));
  };

  const hasBg = !!(o.backgroundColor && o.backgroundColor !== 'transparent' && o.backgroundColor !== 'none');
  const toggleBg = () => {
    onUpdate(editedTextPatch(o, {
      backgroundColor: hasBg ? 'transparent' : 'rgba(255, 255, 255, 0.96)',
      padding: hasBg ? 4 : Math.max(12, o.padding || 12),
      rx: hasBg ? 0 : (o.rx || 8),
      shadow: hasBg ? undefined : o.shadow,
      wrap: true,
    }));
  };

  const fonts = [
    { label: 'Inter', value: 'Inter, system-ui, sans-serif' },
    { label: 'Outfit', value: 'Outfit, Inter, sans-serif' },
    { label: 'Playfair', value: 'Playfair Display, Georgia, serif' },
    { label: 'Cormorant', value: 'Cormorant Garamond, serif' },
    { label: 'JetBrains Mono', value: 'JetBrains Mono, monospace' },
    { label: 'Syne', value: 'Syne, sans-serif' },
    { label: 'Georgia', value: 'Georgia, serif' },
  ];

  const fxCount = countVectorEffects(o);
  const pos = dragPos ?? anchorPos ?? { x: 24, y: 74 };
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  const btnCls = (active?: boolean) =>
    `h-7 min-w-[26px] px-1.5 rounded-[7px] inline-flex items-center justify-center gap-1 text-[11px] font-semibold transition border ${
      active
        ? 'bg-[#00DAF3]/20 border-[#00DAF3]/55 text-[#9FF3FF]'
        : 'bg-white/[0.06] border-white/[0.10] text-white/90 hover:bg-white/[0.14] hover:border-white/25'
    }`;

  const content = (
    <div
      ref={toolbarRef}
      data-keep-dark="1"
      data-tutto-typography-toolbar="1"
      onPointerDown={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
      style={{
        position: 'fixed',
        left: pos.x,
        top: pos.y,
        zIndex: 250,
        maxWidth: 'min(780px, calc(100vw - 24px))',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 5,
        padding: '5px 8px',
        background: 'rgba(18, 13, 28, 0.96)',
        border: '1px solid rgba(255, 255, 255, 0.20)',
        borderRadius: 12,
        boxShadow: '0 16px 40px rgba(0,0,0,0.6), 0 0 0 1px rgba(107,0,153,0.22)',
        backdropFilter: 'blur(14px)',
        color: '#F4F2F8',
        fontSize: 11,
        userSelect: 'none',
        pointerEvents: 'auto',
      }}
    >
      {/* Drag grip to freely reposition toolbar */}
      <div
        onPointerDown={startDrag}
        onDoubleClick={() => setDragPos(null)}
        title="Drag to move toolbar (double-click to dock back)"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 18,
          height: 26,
          borderRadius: 6,
          cursor: dragging ? 'grabbing' : 'grab',
          color: 'rgba(255,255,255,0.65)',
          background: dragging ? 'rgba(0,218,243,0.18)' : 'transparent',
        }}
      >
        <GripVertical size={13} />
      </div>
      {dragPos && (
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => setDragPos(null)}
          title="Dock toolbar back above text box"
          className="h-7 w-6 rounded-[7px] inline-flex items-center justify-center bg-white/[0.06] border border-white/15 text-white/80 hover:bg-white/15"
        >
          <RotateCcw size={11} />
        </button>
      )}

      {/* Inline Edit Toggle */}
      {onToggleEdit && (
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onToggleEdit}
          title={isEditing ? 'Finish editing text (Esc)' : 'Edit text inside box (double-click)'}
          className={`h-7 px-2.5 rounded-[7px] font-bold text-[11px] border transition ${
            isEditing
              ? 'bg-[#00DAF3]/20 border-[#00DAF3]/60 text-[#9FF3FF]'
              : 'bg-gradient-to-r from-[#6B0099] to-[#D40055] border-white/20 text-white hover:brightness-110'
          }`}
        >
          {isEditing ? '✓ Done' : '✎ Edit'}
        </button>
      )}

      {/* Line Role selector (switches all highlighted lines) */}
      <select
        value={currentRole}
        onChange={e => {
          const val = e.target.value;
          if (val !== 'mixed') applyLineRole(val as TelaBlockKind, false);
        }}
        title="Switch role of selected line(s)"
        className="h-7 px-2 rounded-[7px] bg-white/[0.08] border border-white/20 text-[11px] font-semibold text-white outline-none cursor-pointer"
        style={{ maxWidth: 112 }}
      >
        {currentRole === 'mixed' && <option value="mixed" style={{ background: '#181224', color: '#fff' }}>Mixed</option>}
        <option value="p" style={{ background: '#181224', color: '#fff' }}>Plain Body</option>
        <option value="h1" style={{ background: '#181224', color: '#fff' }}>Heading 1</option>
        <option value="h2" style={{ background: '#181224', color: '#fff' }}>Heading 2</option>
        <option value="li" style={{ background: '#181224', color: '#fff' }}>Bullet List</option>
        <option value="ol" style={{ background: '#181224', color: '#fff' }}>Numbered</option>
        <option value="quote" style={{ background: '#181224', color: '#fff' }}>Quote</option>
      </select>

      {/* One-click Bullet & Numbered List toggles */}
      <div className="flex items-center gap-1 pr-1.5 border-r border-white/15">
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => applyLineRole('li', true)}
          title="Toggle Bullet List on/off for selected lines"
          className={btnCls(currentRole === 'li')}
        >
          <List size={13} />
        </button>
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => applyLineRole('ol', true)}
          title="Toggle Numbered List on/off for selected lines"
          className={btnCls(currentRole === 'ol')}
        >
          <ListOrdered size={13} />
        </button>
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={clearFormatting}
          title="Clear formatting (reset to plain text, turn off bullets/numbers/styles)"
          className={btnCls(false)}
        >
          <RemoveFormatting size={13} />
        </button>
      </div>

      {/* Font Family & Size */}
      <select
        value={o.fontFamily || fonts[0].value}
        onChange={e => onUpdate(editedTextPatch(o, { fontFamily: e.target.value }))}
        title="Font family"
        className="h-7 px-1.5 rounded-[7px] bg-white/[0.08] border border-white/20 text-[11px] font-semibold text-white outline-none cursor-pointer"
        style={{ maxWidth: 112 }}
      >
        {!fonts.some(f => f.value === (o.fontFamily || fonts[0].value)) && o.fontFamily && (
          <option value={o.fontFamily} style={{ background: '#181224', color: '#fff' }}>{o.fontFamily.split(',')[0]}</option>
        )}
        {fonts.map(f => (
          <option key={f.value} value={f.value} style={{ background: '#181224', color: '#fff' }}>
            {f.label}
          </option>
        ))}
      </select>

      <div className="flex items-center rounded-[7px] bg-white/[0.08] border border-white/20 h-7 px-0.5">
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onUpdate(editedTextPatch(o, { fontSize: Math.max(8, size - 2) }))}
          title="Decrease font size"
          className="w-5 h-6 grid place-items-center hover:text-[#00DAF3] font-bold text-[12px] text-white"
        >
          −
        </button>
        <input
          type="number"
          min={6}
          max={240}
          value={size}
          onChange={e => {
            const v = parseInt(e.target.value, 10);
            if (!Number.isNaN(v)) onUpdate(editedTextPatch(o, { fontSize: Math.max(6, Math.min(240, v)) }));
          }}
          className="w-9 bg-transparent text-center font-mono text-[11px] font-bold text-white outline-none"
          aria-label="Font size"
        />
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onUpdate(editedTextPatch(o, { fontSize: Math.min(240, size + 2) }))}
          title="Increase font size"
          className="w-5 h-6 grid place-items-center hover:text-[#00DAF3] font-bold text-[12px] text-white"
        >
          +
        </button>
      </div>

      {/* Inline character style toggles */}
      <div className="flex items-center gap-1 pr-1.5 border-r border-white/15">
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onUpdate(editedTextPatch(o, { fontWeight: (o.fontWeight || 400) >= 700 ? 400 : 700 }))}
          className={btnCls((o.fontWeight || 400) >= 700)}
          title="Bold (Ctrl+B)"
        >
          <Bold size={12} />
        </button>
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onUpdate(editedTextPatch(o, { fontStyle: o.fontStyle === 'italic' ? 'normal' : 'italic' }))}
          className={btnCls(o.fontStyle === 'italic')}
          title="Italic (Ctrl+I)"
        >
          <Italic size={12} />
        </button>
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onUpdate(editedTextPatch(o, { underline: !o.underline }))}
          className={btnCls(!!o.underline)}
          title="Underline (Ctrl+U)"
        >
          <Underline size={12} />
        </button>
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onUpdate(editedTextPatch(o, { strike: !o.strike }))}
          className={btnCls(!!o.strike)}
          title="Strikethrough"
        >
          <Strikethrough size={12} />
        </button>
      </div>

      {/* Alignment (Left / Center / Right / Justify) */}
      <div className="flex items-center gap-1 pr-1.5 border-r border-white/15">
        {([
          ['left', AlignLeft, 'Align Left'],
          ['center', AlignCenter, 'Align Center'],
          ['right', AlignRight, 'Align Right'],
          ['justify', AlignJustify, 'Justify'],
        ] as const).map(([a, Icon, tip]) => (
          <button
            key={a}
            type="button"
            onMouseDown={keepFocus}
            onClick={() => applyAlign(a)}
            className={btnCls(currentAlign === a)}
            title={tip}
          >
            <Icon size={12} />
          </button>
        ))}
      </div>

      {/* Text Color + Easy Background Off / On */}
      <div className="flex items-center gap-1.5 pr-1.5 border-r border-white/15">
        <label title="Text color" className="inline-flex items-center gap-1 cursor-pointer h-7 px-1.5 rounded-[7px] bg-white/[0.06] border border-white/15 hover:bg-white/15">
          <span className="text-[10px] font-bold text-white/85">A</span>
          <input
            type="color"
            value={o.fill && o.fill !== 'none' && o.fill.startsWith('#') ? o.fill : '#1E1B26'}
            onChange={e => onUpdate(editedTextPatch(o, { fill: e.target.value }))}
            className="w-4 h-4 rounded border border-white/35 cursor-pointer p-0 bg-transparent"
          />
        </label>
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={toggleBg}
          title={hasBg ? 'Turn OFF text box background (make transparent)' : 'Turn ON text box background fill'}
          className={btnCls(hasBg)}
        >
          {hasBg ? <Palette size={12} /> : <Ban size={11} />}
          <span>{hasBg ? 'BG On' : 'BG Off'}</span>
        </button>
        {hasBg && (
          <label title="Text box background color" className="inline-flex items-center cursor-pointer">
            <input
              type="color"
              value={o.backgroundColor && o.backgroundColor.startsWith('#') ? o.backgroundColor : '#ffffff'}
              onChange={e => onUpdate(editedTextPatch(o, { backgroundColor: e.target.value, wrap: true }))}
              className="w-5 h-5 rounded border border-white/35 cursor-pointer p-0 bg-transparent"
            />
          </label>
        )}
      </div>

      {/* Effects shortcut + Duplicate + Delete */}
      <div className="flex items-center gap-1">
        {onOpenEffects && (
          <button
            type="button"
            onMouseDown={keepFocus}
            onClick={onOpenEffects}
            title="Layer Effects (fx)"
            className={btnCls(fxCount > 0)}
          >
            <Sparkles size={11} />
            <span>fx{fxCount > 0 ? ` ${fxCount}` : ''}</span>
          </button>
        )}
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onDuplicate}
          title="Duplicate text box"
          className={btnCls(false)}
        >
          <Copy size={12} />
        </button>
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onDelete}
          title="Delete text box"
          className="h-7 w-7 rounded-[7px] inline-flex items-center justify-center bg-white/[0.06] border border-white/10 text-white/75 hover:bg-red-500/25 hover:border-red-400/40 hover:text-red-300"
        >
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
};

// ── Object properties (reused by the inline popover AND the Studio panel) ─────

export const TelaVectorObjectProps: React.FC<{
  object: TelaVectorObject;
  writers?: { id: string; name: string }[];
  onUpdate: (patch: Partial<TelaVectorObject>) => void;
  onDelete: () => void;
  onForward: () => void;
  onBack: () => void;
  compact?: boolean;
}> = ({ object: o, writers, onUpdate, onDelete, onForward, onBack, compact }) => {
  const isText = o.kind === 'TEXT';
  const isImage = o.kind === 'IMAGE' || o.kind === 'LOTTIE' || o.kind === 'MOTION_TEMPLATE' || o.kind === 'VISUALIZER';
  const isLine = o.kind === 'LINE' || o.kind === 'PATH';
  const lbl: React.CSSProperties = { fontSize: 10, fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', marginBottom: 3 };
  const rowCls = 'flex items-center gap-2 mb-2';
  const numStyle: React.CSSProperties = { width: 56, height: 28, padding: '0 7px', borderRadius: 7, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: '#fff', fontSize: 12, outline: 'none' };
  const swatch: React.CSSProperties = { width: 30, height: 28, padding: 0, border: '1px solid rgba(255,255,255,0.18)', borderRadius: 7, background: 'transparent', cursor: 'pointer' };

  const fonts = [
    { label: 'Inter (Sans)', value: 'Inter, system-ui, sans-serif' },
    { label: 'Playfair Display (Serif)', value: 'Playfair Display, Georgia, serif' },
    { label: 'Cormorant Garamond (Editorial)', value: 'Cormorant Garamond, serif' },
    { label: 'JetBrains Mono (Code)', value: 'JetBrains Mono, monospace' },
    { label: 'Syne (Display)', value: 'Syne, sans-serif' },
    { label: 'Georgia (Classic)', value: 'Georgia, serif' },
  ];

  const addBlockToProp = (kind: TelaBlockKind) => {
    const existing = blocksOfTextObject(o).map(b => ({ ...b }));
    const newId = `blk_${Date.now()}_${existing.length}`;
    existing.push({
      id: newId,
      kind,
      text: kind === 'li' || kind === 'ol' ? 'List item' : kind === 'h1' ? 'Heading 1' : kind === 'h2' ? 'Heading 2' : kind === 'quote' ? 'Callout or quote' : 'Paragraph text',
      ...(kind === 'quote' ? { semanticLabel: 'quote' } : {}),
    });
    const fullText = existing.map(b => b.text).join('\n');
    onUpdate(editedTextPatch(o, { blocks: existing, text: fullText, wrap: true }));
  };

  return (
    <div style={{ color: '#fff' }}>
      {o.kind === 'LOTTIE' && <TelaLottieInspector object={o} onUpdate={onUpdate} />}
      {o.kind === 'MOTION_TEMPLATE' && <TelaMotionTemplateInspector object={o} onUpdate={onUpdate} />}
      {o.kind === 'VISUALIZER' && <TelaVisualizerInspector object={o} onUpdate={onUpdate} />}
      {o.kind === 'IMAGE' && o.sourceImageSrc && <TelaImageFxInspector object={o} onUpdate={onUpdate} />}
      {isText && (
        <div style={{ marginBottom: 12 }}>
          {/* Paragraph Blocks Toolset */}
          <div style={{ marginBottom: 8 }}>
            <div className="flex items-center justify-between mb-1.5 gap-1 flex-wrap">
              <div style={lbl}>Lines &amp; Roles</div>
              <div className="flex items-center gap-1 flex-wrap">
                <button onClick={() => addBlockToProp('p')} title="Add plain line" className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-white/10 text-white/90 hover:bg-white/20">+¶</button>
                <button onClick={() => addBlockToProp('h1')} title="Add H1" className="px-1.5 py-0.5 rounded text-[10px] font-black bg-white/10 text-[#D0BCFF] hover:bg-white/20">H1</button>
                <button onClick={() => addBlockToProp('h2')} title="Add H2" className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/10 text-[#D0BCFF] hover:bg-white/20">H2</button>
                <button onClick={() => addBlockToProp('li')} title="Add bullet" className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/10 text-[#FF5E9D] hover:bg-white/20">•</button>
                <button onClick={() => addBlockToProp('ol')} title="Add numbered" className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/10 text-[#00DAF3] hover:bg-white/20">1.</button>
                <button onClick={() => addBlockToProp('quote')} title="Add quote" className="px-1.5 py-0.5 rounded text-[10px] font-serif italic bg-white/10 text-[#D0BCFF] hover:bg-white/20">“ ”</button>
              </div>
            </div>

            {o.blocks && o.blocks.length > 0 ? (
              <div className="flex flex-col gap-1.5 max-h-[160px] overflow-y-auto custom-scrollbar p-1 rounded-lg bg-black/25 border border-white/15">
                {o.blocks.map((blk, idx) => (
                  <div key={blk.id || idx} className="flex items-center gap-1 p-1 rounded bg-white/[0.05]">
                    <select
                      value={blk.kind}
                      onChange={e => {
                        const updated = [...o.blocks!];
                        const nextKind = e.target.value as TelaBlockKind;
                        updated[idx] = { ...updated[idx], kind: nextKind, semanticLabel: nextKind === 'quote' ? 'quote' : undefined };
                        onUpdate(editedTextPatch(o, { blocks: updated, text: updated.map(b => b.text).join('\n') }));
                      }}
                      className="text-[9.5px] font-bold text-[#D0BCFF] bg-black/40 border border-white/15 rounded px-1 py-0.5 outline-none"
                    >
                      <option value="p">Body</option>
                      <option value="h1">H1</option>
                      <option value="h2">H2</option>
                      <option value="li">• List</option>
                      <option value="ol">1. Num</option>
                      <option value="quote">Quote</option>
                    </select>
                    <input
                      type="text"
                      value={blk.text ?? ''}
                      onChange={e => {
                        const updated = [...o.blocks!];
                        updated[idx] = { ...updated[idx], text: e.target.value };
                        onUpdate(editedTextPatch(o, { blocks: updated, text: updated.map(b => b.text).join('\n') }));
                      }}
                      className="flex-1 min-w-0 bg-transparent border-none text-[11px] text-white outline-none"
                    />
                    <button
                      onClick={() => {
                        const updated = o.blocks!.filter((_, i) => i !== idx);
                        onUpdate(editedTextPatch(o, { blocks: updated.length ? updated : undefined, text: updated.map(b => b.text).join('\n') }));
                      }}
                      className="text-white/55 hover:text-red-400 p-0.5"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <textarea
                value={o.text ?? ''}
                onChange={e => onUpdate(editedTextPatch(o, { text: e.target.value }))}
                rows={3}
                disabled={!!o.boundWriterDeviceId}
                placeholder={o.boundWriterDeviceId ? 'Bound to a Writer — edit it there' : 'Type text here…'}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)', color: o.boundWriterDeviceId ? 'rgba(255,255,255,0.55)' : '#fff', fontSize: 12, resize: 'vertical', outline: 'none', fontFamily: 'inherit' }}
              />
            )}
          </div>

          {/* Font Family */}
          <div style={{ marginBottom: 8 }}>
            <div style={lbl}>Font Family</div>
            <select
              value={o.fontFamily || fonts[0].value}
              onChange={e => onUpdate({ fontFamily: e.target.value })}
              style={{ width: '100%', height: 28, padding: '0 8px', borderRadius: 7, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: '#fff', fontSize: 11.5, outline: 'none' }}
            >
              {fonts.map(f => <option key={f.value} value={f.value} style={{ background: '#1c1728', color: '#fff' }}>{f.label}</option>)}
            </select>
          </div>

          {writers && writers.length > 0 && (
            <div style={{ marginTop: 6, marginBottom: 8 }}>
              <div style={lbl}>Bind to Writer <span style={{ color: 'var(--pj-cyan,#00DAF3)' }}>· live</span></div>
              <div className="flex items-center gap-2">
                <select
                  value={o.boundWriterDeviceId || ''}
                  onChange={e => onUpdate({ boundWriterDeviceId: e.target.value || undefined })}
                  style={{ flex: 1, height: 28, padding: '0 8px', borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(0,218,243,0.35)', color: '#8fe9f6', fontSize: 11, outline: 'none' }}
                >
                  <option value="">— not bound —</option>
                  {writers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                {o.boundWriterDeviceId && (
                  <button title="Unbind" onClick={() => onUpdate({ boundWriterDeviceId: undefined })} style={{ display: 'grid', placeItems: 'center', width: 28, height: 28, borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: '#fff', cursor: 'pointer' }}><Unlink size={13} /></button>
                )}
              </div>
            </div>
          )}

          {/* Size, Weight, Style */}
          <div className="flex items-center gap-2" style={{ marginTop: 8 }}>
            <div>
              <div style={lbl}>Size</div>
              <input type="number" value={o.fontSize || 18} onChange={e => onUpdate({ fontSize: Math.max(4, +e.target.value || 18) })} style={numStyle} />
            </div>
            <div>
              <div style={lbl}>Weight</div>
              <select value={o.fontWeight || 400} onChange={e => onUpdate({ fontWeight: +e.target.value })} style={{ ...numStyle, width: 70 }}>
                {[100, 200, 300, 400, 500, 600, 700, 800, 900].map(w => <option key={w} value={w} style={{ background: '#1c1728' }}>{w}</option>)}
              </select>
            </div>
            <div>
              <div style={lbl}>Style</div>
              <div className="flex gap-1">
                <button title="Italic" onClick={() => onUpdate({ fontStyle: o.fontStyle === 'italic' ? 'normal' : 'italic' })} style={{ ...numStyle, width: 28, padding: 0, fontStyle: 'italic', fontWeight: 700, cursor: 'pointer', color: o.fontStyle === 'italic' ? 'var(--pj-cyan,#00DAF3)' : '#fff' }}>I</button>
                <button title="Underline" onClick={() => onUpdate({ underline: !o.underline })} style={{ ...numStyle, width: 28, padding: 0, textDecoration: 'underline', fontWeight: 700, cursor: 'pointer', color: o.underline ? 'var(--pj-cyan,#00DAF3)' : '#fff' }}>U</button>
              </div>
            </div>
          </div>

          {/* Align, Track, Lead */}
          <div className="flex items-center gap-2" style={{ marginTop: 8 }}>
            <div>
              <div style={lbl}>Align</div>
              <div className="flex" style={{ gap: 2 }}>
                {(['left', 'center', 'right', 'justify'] as const).map(a => (
                  <button key={a} title={`Align ${a}`} onClick={() => onUpdate(editedTextPatch(o, { textAlign: a }))} style={{ ...numStyle, width: 24, padding: 0, cursor: 'pointer', fontSize: 10, fontWeight: 800, color: (o.textAlign || 'left') === a ? 'var(--pj-cyan,#00DAF3)' : 'rgba(255,255,255,.75)' }}>
                    {a === 'left' ? '⫷' : a === 'center' ? '☰' : a === 'right' ? '⫸' : '≡'}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div style={lbl} title="Tracking in %">Track</div>
              <input type="number" step={1} value={Math.round((o.letterSpacing || 0) * 100)} onChange={e => onUpdate({ letterSpacing: (+e.target.value || 0) / 100 })} style={{ ...numStyle, width: 48 }} />
            </div>
            <div>
              <div style={lbl} title="Leading multiple">Lead</div>
              <input type="number" step={0.05} value={o.lineHeight ?? 1.5} onChange={e => onUpdate({ lineHeight: Math.max(.6, +e.target.value || 1.5) })} style={{ ...numStyle, width: 50 }} />
            </div>
          </div>

          {/* Box Style (Background, Padding, Radius) */}
          <div style={{ marginTop: 10, padding: '8px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.14)' }}>
            <div className="flex items-center justify-between mb-1.5">
              <div style={{ ...lbl, marginBottom: 0 }}>Text Box Background</div>
              <button
                onClick={() => {
                  const isOn = !!(o.backgroundColor && o.backgroundColor !== 'transparent' && o.backgroundColor !== 'none');
                  onUpdate(editedTextPatch(o, {
                    backgroundColor: isOn ? 'transparent' : 'rgba(255,255,255,0.96)',
                    padding: isOn ? 4 : Math.max(12, o.padding || 12),
                    rx: isOn ? 0 : (o.rx || 8),
                    shadow: isOn ? undefined : o.shadow,
                  }));
                }}
                className={`h-6 px-2 rounded text-[10px] font-bold border transition ${
                  o.backgroundColor && o.backgroundColor !== 'transparent' && o.backgroundColor !== 'none'
                    ? 'bg-[#00DAF3]/20 border-[#00DAF3]/50 text-[#9FF3FF]'
                    : 'bg-white/10 border-white/20 text-white/85 hover:bg-white/20'
                }`}
              >
                {o.backgroundColor && o.backgroundColor !== 'transparent' && o.backgroundColor !== 'none' ? 'Turn Off BG' : 'Turn On BG'}
              </button>
            </div>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <div>
                <span className="text-[10px] text-white/65 block mb-1">Fill</span>
                <input
                  type="color"
                  value={o.backgroundColor && o.backgroundColor.startsWith('#') ? o.backgroundColor : '#ffffff'}
                  onChange={e => onUpdate(editedTextPatch(o, { backgroundColor: e.target.value, wrap: true }))}
                  style={swatch}
                />
              </div>
              <div>
                <span className="text-[10px] text-white/65 block mb-1">Pad</span>
                <input
                  type="number"
                  min={0}
                  max={48}
                  value={o.padding ?? (o.backgroundColor && o.backgroundColor !== 'transparent' ? 12 : 4)}
                  onChange={e => onUpdate(editedTextPatch(o, { padding: Math.max(0, +e.target.value || 0), wrap: true }))}
                  style={{ ...numStyle, width: 48 }}
                />
              </div>
              <div>
                <span className="text-[10px] text-white/65 block mb-1">Radius</span>
                <input
                  type="number"
                  min={0}
                  max={32}
                  value={o.rx ?? 0}
                  onChange={e => onUpdate(editedTextPatch(o, { rx: Math.max(0, +e.target.value || 0) }))}
                  style={{ ...numStyle, width: 44 }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <div className={rowCls}>
        {!isText && !isImage && (
          <label className="flex items-center gap-1.5" style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>
            <input type="color" value={o.fill === 'none' ? '#000000' : o.fill} onChange={e => onUpdate({ fill: e.target.value })} style={swatch} />
            Fill
          </label>
        )}
        {isText && (
          <label className="flex items-center gap-1.5" style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>
            <input type="color" value={o.fill === 'none' ? '#000000' : o.fill} onChange={e => onUpdate({ fill: e.target.value })} style={swatch} />
            Color
          </label>
        )}
        {!isText && !isImage && (
          <button title={o.fill === 'none' ? 'No fill' : 'Clear fill'} onClick={() => onUpdate({ fill: o.fill === 'none' ? '#6B0099' : 'none' })} style={{ fontSize: 10, fontWeight: 700, padding: '4px 7px', borderRadius: 6, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: o.fill === 'none' ? 'var(--pj-cyan,#00DAF3)' : 'rgba(255,255,255,0.6)', cursor: 'pointer' }}>none</button>
        )}
      </div>

      {!isText && !isImage && !isLine && (
        <div style={{ marginBottom: 10, padding: 8, borderRadius: 9, background: 'rgba(255,255,255,.035)', border: '1px solid rgba(255,255,255,.08)' }}>
          <div className="flex items-center gap-2">
            <div style={{ ...lbl, marginBottom: 0 }}>Gradient fill</div>
            <button onClick={() => onUpdate({ gradient: o.gradient ? undefined : { kind: 'LINEAR', angle: 90, stops: [{ offset: 0, color: o.fill === 'none' ? '#6B0099' : o.fill }, { offset: 1, color: '#FF8A00' }] } })} className="ml-auto h-6 px-2 rounded-[7px] text-[9px] font-extrabold" style={{ color: o.gradient ? '#8ff5ff' : 'rgba(255,255,255,.55)', background: o.gradient ? 'rgba(0,218,243,.12)' : 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.1)' }}>{o.gradient ? 'On' : 'Add'}</button>
          </div>
          {o.gradient && <><div className="flex items-center gap-2 mt-2"><select value={o.gradient.kind} onChange={e => onUpdate({ gradient: { ...o.gradient!, kind: e.target.value as 'LINEAR' | 'RADIAL' } })} style={{ ...numStyle, width: 84 }}><option value="LINEAR">Linear</option><option value="RADIAL">Radial</option></select>{o.gradient.kind === 'LINEAR' && <input title="Gradient angle" type="number" value={o.gradient.angle || 0} onChange={e => onUpdate({ gradient: { ...o.gradient!, angle: +e.target.value } })} style={numStyle}/>}<input type="color" value={o.gradient.stops[0]?.color || '#6B0099'} onChange={e => onUpdate({ gradient: { ...o.gradient!, stops: [{ ...(o.gradient!.stops[0] || { offset: 0 }), color: e.target.value }, ...(o.gradient!.stops.slice(1))] } })} style={swatch}/><input type="color" value={o.gradient.stops.at(-1)?.color || '#FF8A00'} onChange={e => { const stops = [...o.gradient!.stops]; stops[stops.length - 1] = { ...(stops.at(-1) || { offset: 1 }), color: e.target.value }; onUpdate({ gradient: { ...o.gradient!, stops } }); }} style={swatch}/></div></>}
        </div>
      )}

      {(o.kind === 'RECT' || o.kind === 'ELLIPSE') && (
        <TelaVisualFillPicker value={o.visualFill} onChange={v => onUpdate({ visualFill: v })} labelStyle={lbl} inputStyle={numStyle} />
      )}

      {!isText && !isImage && (
        <div className={rowCls}>
          <label className="flex items-center gap-1.5" style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>
            <input type="color" value={o.stroke === 'none' ? '#000000' : o.stroke} onChange={e => onUpdate({ stroke: e.target.value })} style={swatch} />
            Stroke
          </label>
          <input type="number" min={0} step={0.5} value={o.strokeWidth} onChange={e => onUpdate({ strokeWidth: Math.max(0, +e.target.value || 0) })} style={numStyle} title="Stroke width" />
          <button title={o.stroke === 'none' ? 'No stroke' : 'Clear stroke'} onClick={() => onUpdate({ stroke: o.stroke === 'none' ? '#120D1C' : 'none' })} style={{ fontSize: 10, fontWeight: 700, padding: '4px 7px', borderRadius: 6, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: o.stroke === 'none' ? 'var(--pj-cyan,#00DAF3)' : 'rgba(255,255,255,0.6)', cursor: 'pointer' }}>none</button>
        </div>
      )}

      <div style={{ marginBottom: 8 }}>
        <div style={lbl}>Opacity {Math.round(o.opacity * 100)}%</div>
        <input type="range" min={0} max={1} step={0.01} value={o.opacity} onChange={e => onUpdate({ opacity: +e.target.value })} style={{ width: '100%', accentColor: 'var(--pj-magenta,#D40055)' }} />
      </div>
      <div style={{ marginBottom: 8 }}>
        <div style={lbl}>Rotation {Math.round(o.rotation)}°</div>
        <input type="range" min={-180} max={180} step={1} value={o.rotation} onChange={e => onUpdate({ rotation: +e.target.value })} style={{ width: '100%', accentColor: 'var(--pj-magenta,#D40055)' }} />
      </div>

      {/* Finish — radius, shadow, blur, blend. Shared by every kind so templates stay editable. */}
      <div style={{ marginBottom: 8, padding: 8, borderRadius: 9, background: 'rgba(255,255,255,.035)', border: '1px solid rgba(255,255,255,.08)' }}>
        <div className="flex items-center gap-2">
          {o.kind === 'RECT' && <div><div style={lbl}>Radius</div><input type="number" min={0} value={o.rx ?? 2} onChange={e => onUpdate({ rx: Math.max(0, +e.target.value || 0) })} style={{ ...numStyle, width: 54 }} /></div>}
          <div><div style={lbl}>Blur</div><input type="number" min={0} step={0.5} value={o.blur || 0} onChange={e => onUpdate({ blur: Math.max(0, +e.target.value || 0) || undefined })} style={{ ...numStyle, width: 54 }} /></div>
          <div style={{ flex: 1 }}><div style={lbl}>Blend</div>
            <select value={o.blendMode || 'normal'} onChange={e => onUpdate({ blendMode: e.target.value === 'normal' ? undefined : e.target.value as any })} style={{ ...numStyle, width: '100%' }}>
              {['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'].map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        </div>
        <div className="flex items-center gap-2" style={{ marginTop: 6 }}>
          <div style={{ ...lbl, marginBottom: 0 }}>Shadow</div>
          <button onClick={() => onUpdate({ shadow: o.shadow ? undefined : { x: 0, y: 6, blur: 10, color: 'rgba(0,0,0,.35)' } })} className="h-6 px-2 rounded-[7px] text-[9px] font-extrabold" style={{ color: o.shadow ? '#8ff5ff' : 'rgba(255,255,255,.55)', background: o.shadow ? 'rgba(0,218,243,.12)' : 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.1)', cursor: 'pointer' }}>{o.shadow ? 'On' : 'Add'}</button>
          {o.shadow && <>
            <input title="X" type="number" value={o.shadow.x} onChange={e => onUpdate({ shadow: { ...o.shadow!, x: +e.target.value || 0 } })} style={{ ...numStyle, width: 46 }} />
            <input title="Y" type="number" value={o.shadow.y} onChange={e => onUpdate({ shadow: { ...o.shadow!, y: +e.target.value || 0 } })} style={{ ...numStyle, width: 46 }} />
            <input title="Softness" type="number" min={0} value={o.shadow.blur} onChange={e => onUpdate({ shadow: { ...o.shadow!, blur: Math.max(0, +e.target.value || 0) } })} style={{ ...numStyle, width: 46 }} />
          </>}
        </div>
      </div>

      <div className="flex items-center gap-1.5" style={{ marginTop: compact ? 6 : 10 }}>
        <button title="Bring forward" onClick={onForward} className="flex-1" style={{ display: 'grid', placeItems: 'center', height: 30, borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: '#fff', cursor: 'pointer' }}><ChevronUp size={15} /></button>
        <button title="Send back" onClick={onBack} className="flex-1" style={{ display: 'grid', placeItems: 'center', height: 30, borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: '#fff', cursor: 'pointer' }}><ChevronDown size={15} /></button>
        <button title="Delete object" onClick={onDelete} style={{ display: 'grid', placeItems: 'center', width: 44, height: 30, borderRadius: 8, background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)', color: '#fda4a4', cursor: 'pointer' }}><Trash2 size={14} /></button>
      </div>
    </div>
  );
};

// ── Static render (thumbnails, galleries, previews) ───────────────────────────
// The exact same ObjectEl the editor uses, so a gallery card IS the template —
// never a CSS approximation of it.
export const TelaStaticSvg: React.FC<{ objects: TelaVectorObject[]; width: number; height: number; className?: string; style?: React.CSSProperties; writerTexts?: Record<string, string> }> = ({ objects, width, height, className, style, writerTexts }) => (
  <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet" className={className} style={{ display: 'block', ...style }} aria-hidden>
    {objects.map(o => <ObjectEl key={o.id} o={o} writerTexts={writerTexts} interactive={false} staticRender />)}
  </svg>
);

// ── The device ────────────────────────────────────────────────────────────────

interface TelaVectorProps {
  device: TelaVectorDevice;
  readOnly?: boolean;
  /** Studio drives tool/selection + hides internal chrome; default = self-managed. */
  chrome?: boolean;
  /** When true, renders with a transparent background as an overlay on any page */
  overlay?: boolean;
  tool?: VectorTool;
  onToolChange?: (t: VectorTool) => void;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  writerTexts?: Record<string, string>;
  writers?: { id: string; name: string }[];
  onAddObject: (object: TelaVectorObject) => void;
  onUpdateObject: (objectId: string, patch: Partial<TelaVectorObject>) => void;
  onDeleteObject: (objectId: string) => void;
  onReorder: (objectId: string, toIndex: number) => void;
  onObjectContextMenu?: (event: React.MouseEvent, object: TelaVectorObject) => void;
  objectContextBindings?: (object: TelaVectorObject) => { onContextMenu: (event: React.MouseEvent) => void; onPointerDown: (event: React.PointerEvent) => void; onPointerMove: (event: React.PointerEvent) => void; onPointerUp: () => void; onPointerCancel: () => void };
  snap?: { enabled: boolean; x: number[]; y: number[]; threshold?: number };
  /** Type tool: the host creates the text layer (page-sized sheet) instead of a point-text object. */
  onTypeAt?: (p: { x: number; y: number }) => void;
  /** Ask this device to select an object and put the caret in it (nonce re-fires the same id). */
  editTextRequest?: { id: string; nonce: number } | null;
}

const TOOLS: { id: VectorTool; icon: React.ReactNode; label: string }[] = [
  { id: 'select', icon: <MousePointer2 size={15} />, label: 'Select' },
  { id: 'direct', icon: <MousePointerClick size={15} />, label: 'Direct select / edit anchors' },
  { id: 'text', icon: <Type size={15} />, label: 'Typography / Text Box' },
  { id: 'rect', icon: <Square size={15} />, label: 'Rectangle' },
  { id: 'ellipse', icon: <Circle size={15} />, label: 'Ellipse' },
  { id: 'line', icon: <Minus size={15} />, label: 'Line' },
  { id: 'pen', icon: <PenTool size={15} />, label: 'Pen / polyline' },
  { id: 'ink', icon: <Brush size={15} />, label: 'Ink — freehand pen, pencil, highlighter' },
  { id: 'marquee', icon: <Scan size={15} />, label: 'Marquee select' },
];

const INK_TOOLS: { id: NoteTool; icon: React.ReactNode; label: string }[] = [
  { id: 'pen', icon: <Pen size={14} />, label: 'Pen' },
  { id: 'pencil', icon: <Pencil size={14} />, label: 'Pencil' },
  { id: 'highlighter', icon: <Highlighter size={14} />, label: 'Highlighter' },
  { id: 'eraser', icon: <Eraser size={14} />, label: 'Eraser (whole strokes)' },
  { id: 'lasso', icon: <Lasso size={14} />, label: 'Lasso select' },
];
const INK_COLORS = ['#16131f', '#D40055', '#6B0099', '#00A3B8', '#E07A00', '#2E7D32', '#ffffff'];

const TelaVector: React.FC<TelaVectorProps> = (props) => {
  const {
    device, readOnly, chrome = true, writerTexts, writers,
    onAddObject, onUpdateObject, onDeleteObject, onReorder,
  } = props;

  // Controlled / uncontrolled tool + selection.
  const [toolI, setToolI] = useState<VectorTool>('select');
  const tool = props.tool ?? toolI;
  const setTool = (t: VectorTool) => { setToolI(t); props.onToolChange?.(t); };
  const [selI, setSelI] = useState<string | null>(null);
  const [selIdsI, setSelIdsI] = useState<string[]>([]);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [activeBlockIdx, setActiveBlockIdx] = useState<number>(0);
  const selectedId = props.selectedId !== undefined ? props.selectedId : selI;
  const selectedIds = props.selectedIds !== undefined ? props.selectedIds : selIdsI;

  useEffect(() => {
    if (editingTextId && selectedId !== editingTextId) {
      setEditingTextId(null);
    }
  }, [selectedId, editingTextId]);

  // Host edit requests (a text layer born from typing) — fire once the object exists here.
  const handledEditNonce = useRef<number | null>(null);
  const editReq = props.editTextRequest;
  useEffect(() => {
    if (!editReq || readOnly || handledEditNonce.current === editReq.nonce) return;
    const target = device.objects.find(o => o.id === editReq.id && o.kind === 'TEXT');
    if (!target) return;
    handledEditNonce.current = editReq.nonce;
    const blocks = target.blocks?.length || 1;
    setEditingTextId(target.id); setActiveBlockIdx(blocks - 1);
  }, [editReq, device.objects, readOnly]);

  // Leaving an empty text layer discards it (as a click-and-abandon in any type tool would).
  const lastEditing = useRef<string | null>(null);
  useEffect(() => {
    const prev = lastEditing.current;
    lastEditing.current = editingTextId;
    if (!prev || prev === editingTextId || readOnly) return;
    const left = device.objects.find(o => o.id === prev);
    if (left?.textRole === 'LAYER' && !(left.blocks?.map(b => b.text).join('') ?? left.text ?? '').trim()) onDeleteObject(left.id);
  }, [editingTextId]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectMany = (ids: string[]) => {
    const next = [...new Set(ids)].filter(id => device.objects.some(object => object.id === id));
    const primary = next.at(-1) || null;
    if (editingTextId && primary !== editingTextId) {
      setEditingTextId(null);
    }
    setSelIdsI(next); setSelI(primary); props.onSelectionChange?.(next); props.onSelect?.(primary);
  };
  const select = (id: string | null) => selectMany(id ? [id] : []);

  // Ink tool: sub-tool + style live here; strokes are ordinary PATH objects in the device.
  const [inkTool, setInkTool] = useState<NoteTool>('pen');
  const [inkStyle, setInkStyle] = useState<InkStyle>({ color: INK_COLORS[0], size: 2.4, tool: 'pen' });
  const pickInk = (t: NoteTool) => { setInkTool(t); if (t === 'pen' || t === 'pencil' || t === 'highlighter') setInkStyle(st => ({ ...st, tool: t, size: t === 'highlighter' ? 3 : t === 'pencil' ? 2 : 2.4 })); };
  const inkStrokes = device.objects.filter(o => o.kind === 'PATH' && o.points && !o.svgPathData);
  const inkErased = useRef<Set<string>>(new Set());

  const svgRef = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<TelaVectorObject | null>(null);
  const [penPts, setPenPts] = useState<number[] | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [snapLines, setSnapLines] = useState<{ x?: number; y?: number }>({});
  const drag = useRef<
    | { mode: 'create'; startX: number; startY: number }
    | { mode: 'move'; id: string; startX: number; startY: number; members: { id: string; ox: number; oy: number; opoints?: number[] }[] }
    | { mode: 'resize'; id: string; handle: string; }
    | { mode: 'linept'; id: string; idx: number }
    | { mode: 'pathnode'; id: string; idx: number }
    | { mode: 'marquee'; startX: number; startY: number }
    | { mode: 'rotate'; id: string }
    | null
  >(null);

  const selected = device.objects.find(o => o.id === selectedId) || null;

  const svgPoint = (e: React.PointerEvent): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };

  // ── Background pointer: create tools + deselect ──
  const onBgPointerDown = (e: React.PointerEvent) => {
    if (readOnly) return;
    const wasEditing = !!editingTextId;
    setEditingTextId(null);
    const p = svgPoint(e);
    if (tool === 'ink') return; // the ink layer owns pointer input
    if (tool === 'select' || tool === 'direct') { select(null); return; }
    if (tool === 'marquee') {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      setMarquee({ x: p.x, y: p.y, w: 0, h: 0 });
      drag.current = { mode: 'marquee', startX: p.x, startY: p.y };
      return;
    }
    if (tool === 'pen') {
      setPenPts(prev => prev ? [...prev, p.x, p.y] : [p.x, p.y]);
      return;
    }
    if (tool === 'text' && props.onTypeAt) {
      // A click off the layer being typed just ends that edit; the next click makes a new layer.
      if (!wasEditing) props.onTypeAt(p);
      return;
    }
    if (tool === 'text') {
      const o = makeObject('TEXT', p.x, p.y - 24);
      onAddObject(o); select(o.id); setEditingTextId(o.id); setActiveBlockIdx(0); setTool('select');
      return;
    }
    // rect / ellipse / line — start a drag-draft.
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const kind: TelaVectorObjectKind = tool === 'rect' ? 'RECT' : tool === 'ellipse' ? 'ELLIPSE' : 'LINE';
    setDraft(makeObject(kind, p.x, p.y));
    drag.current = { mode: 'create', startX: p.x, startY: p.y };
  };

  const onObjectPointerDown = (e: React.PointerEvent, id: string) => {
    if (readOnly) return;
    if (editingTextId === id) return;
    if (tool === 'text') {
      // Type tool on existing text: put the caret in it instead of making a new layer.
      const hit = device.objects.find(x => x.id === id);
      if (hit?.kind === 'TEXT' && !hit.locked) { e.stopPropagation(); select(id); setEditingTextId(id); setActiveBlockIdx(Math.max(0, (hit.blocks?.length || 1) - 1)); }
      return;
    }
    if (tool !== 'select' && tool !== 'direct') return; // let the bg handle creation tools
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    // A click selects the object's whole folder and its linked layers; Edit points (direct) or
    // Alt-click reaches one object inside a folder (services/tela/studio/linking).
    const unit = expandSelection(device.objects, [id], device.studio?.groups ?? {}, { direct: tool === 'direct' || e.altKey });
    const nextIds = (e.shiftKey || e.ctrlKey || e.metaKey)
      ? (selectedIds.includes(id) ? selectedIds.filter(item => !unit.includes(item)) : [...new Set([...selectedIds, ...unit])])
      : (selectedIds.includes(id) && selectedIds.length > 1 ? selectedIds : unit);
    selectMany(nextIds);
    if (!nextIds.includes(id)) return;
    const o = device.objects.find(x => x.id === id);
    if (!o || o.locked) return;
    const p = svgPoint(e);
    const members = nextIds.map(memberId => device.objects.find(object => object.id === memberId)).filter((object): object is TelaVectorObject => !!object).map(object => ({ id: object.id, ox: object.x, oy: object.y, opoints: object.points ? [...object.points] : undefined }));
    drag.current = { mode: 'move', id, startX: p.x, startY: p.y, members };
  };

  const onHandlePointerDown = (e: React.PointerEvent, handle: string) => {
    if (readOnly || !selected) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { mode: 'resize', id: selected.id, handle };
  };
  const onLinePtPointerDown = (e: React.PointerEvent, idx: number) => {
    if (readOnly || !selected) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { mode: 'linept', id: selected.id, idx };
  };
  const onPathNodePointerDown = (e: React.PointerEvent, idx: number) => {
    if (readOnly || !selected?.pathNodes) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { mode: 'pathnode', id: selected.id, idx };
  };
  const onRotatePointerDown = (e: React.PointerEvent) => {
    if (readOnly || !selected) return;
    e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { mode: 'rotate', id: selected.id };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = svgPoint(e);
    if (d.mode === 'create' && draft) {
      if (draft.kind === 'LINE') {
        setDraft({ ...draft, points: [d.startX, d.startY, p.x, p.y] });
      } else {
        const x = Math.min(d.startX, p.x), y = Math.min(d.startY, p.y);
        setDraft({ ...draft, x, y, w: Math.abs(p.x - d.startX), h: Math.abs(p.y - d.startY) });
      }
    } else if (d.mode === 'marquee') {
      setMarquee({ x: Math.min(d.startX, p.x), y: Math.min(d.startY, p.y), w: Math.abs(p.x - d.startX), h: Math.abs(p.y - d.startY) });
    } else if (d.mode === 'move') {
      let dx = p.x - d.startX, dy = p.y - d.startY;
      const object = device.objects.find(o => o.id === d.id);
      if (props.snap?.enabled && object) {
        const bounds = objBounds(object), threshold = props.snap.threshold ?? 6;
        const nearest = (values: number[], targets: number[]) => {
          let result: { delta: number; target: number } | null = null;
          for (const value of values) for (const target of targets) {
            const delta = target - value;
            if (Math.abs(delta) <= threshold && (!result || Math.abs(delta) < Math.abs(result.delta))) result = { delta, target };
          }
          return result;
        };
        const peerBounds = device.objects.filter(peer => peer.id !== d.id).map(objBounds);
        const xTargets = [...props.snap.x, ...peerBounds.flatMap(b => [b.x, b.x + b.w / 2, b.x + b.w])];
        const yTargets = [...props.snap.y, ...peerBounds.flatMap(b => [b.y, b.y + b.h / 2, b.y + b.h])];
        const sx = nearest([bounds.x + dx, bounds.x + bounds.w / 2 + dx, bounds.x + bounds.w + dx], xTargets);
        const sy = nearest([bounds.y + dy, bounds.y + bounds.h / 2 + dy, bounds.y + bounds.h + dy], yTargets);
        if (sx) dx += sx.delta; if (sy) dy += sy.delta;
        setSnapLines({ x: sx?.target, y: sy?.target });
      } else setSnapLines({});
      for (const member of d.members) {
        if (member.opoints) onUpdateObject(member.id, { points: member.opoints.map((value, index) => index % 2 === 0 ? value + dx : value + dy) });
        else onUpdateObject(member.id, { x: member.ox + dx, y: member.oy + dy });
      }
    } else if (d.mode === 'resize') {
      const o = device.objects.find(x => x.id === d.id); if (!o) return;
      let { x, y, w, h } = o;
      if (d.handle.includes('w')) { w = (x + w) - p.x; x = p.x; }
      if (d.handle.includes('e')) { w = p.x - x; }
      if (d.handle.includes('n')) { h = (y + h) - p.y; y = p.y; }
      if (d.handle.includes('s')) { h = p.y - y; }
      onUpdateObject(d.id, { x, y, w: Math.max(2, w), h: Math.max(2, h) });
    } else if (d.mode === 'linept') {
      const o = device.objects.find(x => x.id === d.id); if (!o || !o.points) return;
      const pts = [...o.points]; pts[d.idx * 2] = p.x; pts[d.idx * 2 + 1] = p.y;
      onUpdateObject(d.id, { points: pts });
    } else if (d.mode === 'pathnode') {
      const o = device.objects.find(x => x.id === d.id); if (!o?.pathNodes) return;
      const ox = o.pathOriginX ?? o.x, oy = o.pathOriginY ?? o.y;
      const sx = o.w / Math.max(1, o.pathOriginW ?? o.w), sy = o.h / Math.max(1, o.pathOriginH ?? o.h);
      const nodes = o.pathNodes.map((n, i) => i === d.idx ? { ...n, x: ox + (p.x - o.x) / sx, y: oy + (p.y - o.y) / sy } : n);
      onUpdateObject(d.id, { pathNodes: nodes, svgPathData: pathDataFromNodes(nodes, o.pathClosed) });
    } else if (d.mode === 'rotate') {
      const o = device.objects.find(x => x.id === d.id); if (!o) return;
      const b = objBounds(o), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      onUpdateObject(d.id, { rotation: Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI + 90 });
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    if (d?.mode === 'create' && draft) {
      // Ignore zero-size clicks.
      const bounds = objBounds(draft);
      if (bounds.w >= 3 || bounds.h >= 3 || draft.kind === 'LINE') {
        onAddObject(draft); select(draft.id); setTool('select');
      }
      setDraft(null);
    } else if (d?.mode === 'marquee' && marquee) {
      const hits = device.objects.filter(o => { const b = objBounds(o); return b.x < marquee.x + marquee.w && b.x + b.w > marquee.x && b.y < marquee.y + marquee.h && b.y + b.h > marquee.y; });
      selectMany(hits.map(object => object.id)); setMarquee(null); setTool('select');
    }
    drag.current = null;
    setSnapLines({});
  };

  const onKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (readOnly || !selectedIds.length || editingTextId) return;
    if (e.key === 'Enter' && selected && selected.kind === 'TEXT') {
      e.preventDefault();
      e.stopPropagation();
      setEditingTextId(selected.id);
      setActiveBlockIdx(0);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); selectedIds.forEach(onDeleteObject); selectMany([]); return; }
    const delta = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -delta : e.key === 'ArrowRight' ? delta : 0;
    const dy = e.key === 'ArrowUp' ? -delta : e.key === 'ArrowDown' ? delta : 0;
    if (!dx && !dy) return; e.preventDefault(); e.stopPropagation();
    for (const id of selectedIds) {
      const object = device.objects.find(item => item.id === id); if (!object) continue;
      if (object.points) onUpdateObject(object.id, { points: object.points.map((value, index) => value + (index % 2 === 0 ? dx : dy)) });
      else onUpdateObject(object.id, { x: object.x + dx, y: object.y + dy });
    }
  };

  const finishPen = () => {
    if (penPts && penPts.length >= 4) {
      const b = { x: Math.min(...penPts.filter((_, i) => i % 2 === 0)), y: Math.min(...penPts.filter((_, i) => i % 2 === 1)) };
      const o: TelaVectorObject = { ...makeObject('PATH', b.x, b.y), points: penPts };
      onAddObject(o); select(o.id);
    }
    setPenPts(null);
    setTool('select');
  };

  // ── z-order ──
  const reorder = (id: string, dir: 1 | -1) => {
    const i = device.objects.findIndex(o => o.id === id);
    if (i < 0) return;
    onReorder(id, Math.max(0, Math.min(device.objects.length - 1, i + dir)));
  };

  const selBounds = selected ? objBounds(selected) : null;
  const multiBounds = selectedIds.map(id => device.objects.find(object => object.id === id)).filter((object): object is TelaVectorObject => !!object).map(object => ({ id: object.id, ...objBounds(object) }));
  const handles = selBounds
    ? [
        { k: 'nw', x: selBounds.x, y: selBounds.y },
        { k: 'ne', x: selBounds.x + selBounds.w, y: selBounds.y },
        { k: 'sw', x: selBounds.x, y: selBounds.y + selBounds.h },
        { k: 'se', x: selBounds.x + selBounds.w, y: selBounds.y + selBounds.h },
      ]
    : [];

  const explicitArtboardBg = device.backgroundColor && device.backgroundColor !== 'transparent' ? device.backgroundColor : null;
  const checkerPatternId = `tutto_checker_${device.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const [selectedLineIndices, setSelectedLineIndices] = useState<number[]>([0]);

  return (
    <div
      className="tela-vector"
      data-tutto-canvas="1"
      style={{
        position: props.overlay ? 'absolute' : 'relative',
        inset: props.overlay ? 0 : undefined,
        width: device.width,
        height: device.height,
        background: props.overlay ? 'transparent' : (explicitArtboardBg ?? 'transparent'),
        pointerEvents: props.overlay ? 'none' : 'auto',
      }}
    >
      {/* Internal tool palette — hidden when Studio drives the tool. */}
      {chrome && !readOnly && (
        <div
          onPointerDown={e => e.stopPropagation()}
          style={{ position: 'absolute', top: 8, left: 8, zIndex: 4, display: 'flex', gap: 2, padding: 3, background: 'rgba(18,13,28,0.92)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, backdropFilter: 'blur(6px)' }}
        >
          {TOOLS.map(t => (
            <button
              key={t.id} title={t.label}
              onClick={() => { setTool(t.id); if (t.id !== 'pen') setPenPts(null); }}
              style={{ display: 'grid', placeItems: 'center', width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer', color: tool === t.id ? '#fff' : 'rgba(255,255,255,0.55)', background: tool === t.id ? 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' : 'transparent' }}
            >
              {t.icon}
            </button>
          ))}
        </div>
      )}

      {/* Pen hint */}
      {chrome && penPts && (
        <div onPointerDown={e => e.stopPropagation()} style={{ position: 'absolute', top: 46, left: 8, zIndex: 4, display: 'flex', gap: 6, alignItems: 'center', padding: '4px 8px', background: 'rgba(18,13,28,0.92)', border: '1px solid rgba(0,218,243,0.4)', borderRadius: 9, color: '#8fe9f6', fontSize: 11, fontWeight: 700 }}>
          {penPts.length / 2} pts · click to add
          <button onClick={finishPen} style={{ padding: '2px 8px', borderRadius: 6, background: 'var(--pj-cyan,#00DAF3)', color: '#062', border: 'none', fontWeight: 800, cursor: 'pointer' }}>Finish</button>
          <button onClick={() => { setPenPts(null); setTool('select'); }} style={{ padding: '2px 6px', borderRadius: 6, background: 'transparent', color: 'rgba(255,255,255,0.6)', border: '1px solid rgba(255,255,255,0.18)', cursor: 'pointer' }}>Esc</button>
        </div>
      )}

      {/* Ink options — shown whenever the Ink tool is active (Studio hides the palette but not these). */}
      {!readOnly && tool === 'ink' && (
        <div onPointerDown={e => e.stopPropagation()} style={{ position: 'absolute', top: chrome ? 46 : 8, left: 8, zIndex: 4, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', padding: 4, maxWidth: 'calc(100% - 16px)', background: 'rgba(18,13,28,0.92)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, backdropFilter: 'blur(6px)' }}>
          {INK_TOOLS.map(t => (
            <button key={t.id} title={t.label} aria-label={t.label} aria-pressed={inkTool === t.id} onClick={() => pickInk(t.id)}
              style={{ display: 'grid', placeItems: 'center', width: 28, height: 28, borderRadius: 7, border: 'none', cursor: 'pointer', color: inkTool === t.id ? '#fff' : 'rgba(255,255,255,0.55)', background: inkTool === t.id ? 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' : 'transparent' }}>{t.icon}</button>
          ))}
          <span style={{ width: 1, height: 18, background: 'rgba(255,255,255,0.15)' }} />
          {INK_COLORS.map(c => (
            <button key={c} aria-label={`Ink colour ${c}`} aria-pressed={inkStyle.color === c} onClick={() => { setInkStyle(st => ({ ...st, color: c })); if (inkTool === 'eraser' || inkTool === 'lasso') pickInk('pen'); }}
              style={{ width: 18, height: 18, borderRadius: 9, cursor: 'pointer', background: c, border: `2px solid ${inkStyle.color === c ? '#fff' : 'rgba(255,255,255,0.25)'}` }} />
          ))}
          <input type="range" min={1} max={12} step={0.5} value={inkStyle.size} onChange={e => setInkStyle(st => ({ ...st, size: +e.target.value }))} aria-label="Ink thickness" style={{ width: 70 }} />
        </div>
      )}

      <svg
        ref={svgRef}
        width={device.width}
        height={device.height}
        viewBox={`0 0 ${device.width} ${device.height}`}
        style={{ display: 'block', touchAction: 'none', pointerEvents: props.overlay ? 'none' : 'auto' }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onKeyDown={onKeyDown}
        tabIndex={0}
        onDoubleClick={() => { if (penPts) finishPen(); }}
      >
        {/* Artboard background — transparency checkerboard when no explicit background is set. */}
        {!props.overlay && !explicitArtboardBg && (
          <defs>
            <pattern id={checkerPatternId} width={16} height={16} patternUnits="userSpaceOnUse">
              <rect width={16} height={16} fill="#E4E3EC" />
              <rect width={8} height={8} fill="#FFFFFF" />
              <rect x={8} y={8} width={8} height={8} fill="#FFFFFF" />
            </pattern>
          </defs>
        )}
        <rect
          x={0}
          y={0}
          width={device.width}
          height={device.height}
          fill={props.overlay ? 'transparent' : (explicitArtboardBg ?? `url(#${checkerPatternId})`)}
          pointerEvents={props.overlay && (tool === 'select' || tool === 'direct') && !editingTextId ? 'none' : 'all'}
          onPointerDown={onBgPointerDown}
        />

        {device.objects.map(o => { const menu = props.objectContextBindings?.(o); return (
          <ObjectEl
            key={o.id} o={o} writerTexts={writerTexts}
            interactive={!readOnly && (tool === 'select' || tool === 'direct')}
            isSelected={o.id === selectedId}
            isEditing={!readOnly && o.kind === 'TEXT' && editingTextId === o.id}
            activeBlockIdx={activeBlockIdx}
            selectedLineIndices={selectedLineIndices}
            onFocusBlock={idx => setActiveBlockIdx(idx)}
            onSelectionLinesChange={setSelectedLineIndices}
            onDoubleClick={readOnly ? undefined : e => {
              if (o.kind === 'TEXT') {
                e.stopPropagation();
                select(o.id);
                setEditingTextId(o.id);
                setActiveBlockIdx(0);
                setSelectedLineIndices([0]);
              }
            }}
            onUpdateObject={readOnly ? undefined : patch => onUpdateObject(o.id, editedTextPatch(o, patch))}
            onExitEdit={() => setEditingTextId(null)}
            onPointerDown={readOnly ? undefined : e => { menu?.onPointerDown(e); onObjectPointerDown(e, o.id); }}
            onPointerMove={menu?.onPointerMove} onPointerUp={menu?.onPointerUp} onPointerCancel={menu?.onPointerCancel}
            onContextMenu={readOnly ? undefined : e => { select(o.id); if (menu) menu.onContextMenu(e); else { e.preventDefault(); e.stopPropagation(); props.onObjectContextMenu?.(e, o); } }}
          />
        ); })}

        {/* Draft preview */}
        {draft && <ObjectEl o={{ ...draft, opacity: 0.7 }} interactive={false} />}

        {/* Pen in-progress polyline */}
        {penPts && penPts.length >= 2 && (
          <polyline
            points={penPts.reduce((a: string[], _, i) => (i % 2 === 0 ? [...a, `${penPts[i]},${penPts[i + 1]}`] : a), []).join(' ')}
            fill="none" stroke="var(--pj-cyan,#00DAF3)" strokeWidth={2} strokeDasharray="4 3" vectorEffect="non-scaling-stroke"
          />
        )}
        {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="rgba(0,218,243,.10)" stroke="var(--pj-cyan,#00DAF3)" strokeWidth={1.5} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        {snapLines.x !== undefined && <line x1={snapLines.x} y1={0} x2={snapLines.x} y2={device.height} stroke="var(--pj-cyan,#00DAF3)" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        {snapLines.y !== undefined && <line x1={0} y1={snapLines.y} x2={device.width} y2={snapLines.y} stroke="var(--pj-cyan,#00DAF3)" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />}

        {selectedIds.length > 1 && !readOnly && multiBounds.map(bounds => <rect key={bounds.id} x={bounds.x} y={bounds.y} width={bounds.w} height={bounds.h} fill="none" stroke="var(--pj-cyan,#00DAF3)" strokeWidth={1.25} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>)}

        {/* Selection outline + handles */}
        {selBounds && selectedIds.length === 1 && !readOnly && (tool === 'select' || tool === 'direct') && (
          <g style={{ pointerEvents: 'auto' }}>
            <rect x={selBounds.x} y={selBounds.y} width={selBounds.w} height={selBounds.h}
              fill="none" stroke="var(--pj-magenta,#D40055)" strokeWidth={1.5} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
            {selected && (selected.kind === 'LINE') && selected.points
              ? [0, 1].map(i => (
                  <rect key={i} x={selected.points![i * 2] - 5} y={selected.points![i * 2 + 1] - 5} width={10} height={10}
                    fill="#fff" stroke="var(--pj-magenta,#D40055)" strokeWidth={1.5} vectorEffect="non-scaling-stroke"
                    style={{ cursor: 'crosshair', pointerEvents: 'auto' }} onPointerDown={e => onLinePtPointerDown(e, i)} />
                ))
              : selected?.kind === 'PATH' && selected.pathNodes && tool === 'direct' ? selected.pathNodes.map((n, i) => {
                  const ox = selected.pathOriginX ?? selected.x, oy = selected.pathOriginY ?? selected.y;
                  const sx = selected.w / Math.max(1, selected.pathOriginW ?? selected.w), sy = selected.h / Math.max(1, selected.pathOriginH ?? selected.h);
                  return <circle key={n.id} cx={selected.x + (n.x - ox) * sx} cy={selected.y + (n.y - oy) * sy} r={4.5} fill="#fff" stroke="var(--pj-magenta,#D40055)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" style={{ cursor: 'crosshair', pointerEvents: 'auto' }} onPointerDown={e => onPathNodePointerDown(e, i)} />;
                })
              : selected && selected.kind !== 'LINE' && tool === 'select' && handles.map(h => (
                  <rect key={h.k} x={h.x - 5} y={h.y - 5} width={10} height={10}
                    fill="#fff" stroke="var(--pj-magenta,#D40055)" strokeWidth={1.5} vectorEffect="non-scaling-stroke"
                    style={{ cursor: h.k === 'nw' || h.k === 'se' ? 'nwse-resize' : 'nesw-resize', pointerEvents: 'auto' }}
                    onPointerDown={e => onHandlePointerDown(e, h.k)} />
                ))}
            {selected && tool === 'select' && <><line x1={selBounds.x + selBounds.w / 2} y1={selBounds.y} x2={selBounds.x + selBounds.w / 2} y2={selBounds.y - 28} stroke="var(--pj-magenta,#D40055)" strokeWidth={1.25} vectorEffect="non-scaling-stroke" pointerEvents="none"/><circle cx={selBounds.x + selBounds.w / 2} cy={selBounds.y - 32} r={5} fill="#fff" stroke="var(--pj-magenta,#D40055)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" style={{ cursor: 'grab', pointerEvents: 'auto' }} onPointerDown={onRotatePointerDown}/></>}
          </g>
        )}
      </svg>

      {/* Floating typography toolbar above selected text box */}
      {/* Text layers (page sheets) are styled from the host's tool-options row instead. */}
      {!readOnly && selected && selected.kind === 'TEXT' && selBounds && !(selected.textRole === 'LAYER' && !chrome) && (
        <TelaTypographyToolbar
          object={selected}
          bounds={selBounds}
          isEditing={editingTextId === selected.id}
          activeBlockIdx={activeBlockIdx}
          selectedLineIndices={selectedLineIndices}
          onToggleEdit={() => {
            if (editingTextId === selected.id) {
              setEditingTextId(null);
            } else {
              setEditingTextId(selected.id);
              setActiveBlockIdx(0);
              setSelectedLineIndices([0]);
            }
          }}
          onUpdate={patch => onUpdateObject(selected.id, editedTextPatch(selected, patch))}
          onDelete={() => { onDeleteObject(selected.id); setEditingTextId(null); select(null); }}
          onDuplicate={() => {
            const copy: TelaVectorObject = {
              ...structuredClone(selected),
              id: newObjId(),
              x: selected.x + 24,
              y: selected.y + 24,
            };
            onAddObject(copy);
            select(copy.id);
          }}
        />
      )}

      {/* Freehand ink: a pressure-aware canvas over the artboard; each stroke is committed as a PATH object. */}
      {!readOnly && tool === 'ink' && (
        <InkLayer
          width={device.width} height={device.height} tool={inkTool} style={inkStyle} fingerDraws
          strokes={inkStrokes} hiddenIds={new Set()}
          onStroke={o => onAddObject(o)}
          onErase={ids => {
            const live = new Set(device.objects.map(o => o.id));
            for (const id of [...inkErased.current]) if (!live.has(id)) inkErased.current.delete(id);
            for (const id of ids) if (live.has(id) && !inkErased.current.has(id)) { inkErased.current.add(id); onDeleteObject(id); }
          }}
          onLasso={box => selectMany(box ? inkStrokes.filter(s => strokeInBox(s.points!, box)).map(s => s.id) : [])}
          onTap={() => {}}
        />
      )}

      {/* Inline properties popover — hidden when Studio hosts the panel. */}
      {chrome && !readOnly && selected && (
        <div
          onPointerDown={e => e.stopPropagation()}
          style={{ position: 'absolute', top: 8, right: 8, zIndex: 4, width: 232, padding: 12, background: 'rgba(18,13,28,0.95)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, backdropFilter: 'blur(8px)', boxShadow: '0 16px 40px rgba(0,0,0,0.5)' }}
        >
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.45)', marginBottom: 8 }}>{selected.kind}</div>
          <TelaVectorObjectProps
            object={selected} writers={writers}
            onUpdate={patch => onUpdateObject(selected.id, patch)}
            onDelete={() => { onDeleteObject(selected.id); select(null); }}
            onForward={() => reorder(selected.id, 1)}
            onBack={() => reorder(selected.id, -1)}
          />
        </div>
      )}
    </div>
  );
};

export default TelaVector;
