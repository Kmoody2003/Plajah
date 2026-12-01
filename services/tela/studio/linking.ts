// studio/linking — how layers belong together, for every Tela editor (page canvas, Studio,
// graphics layers on imported documents):
//
//  • Groups (Ctrl+G) and nested folders: structure.ts stores them (groupId + studio.groups).
//  • Linked layers (Photoshop "Link Layers"): objects sharing `linkId` move together, yet each
//    stays its own layer — no folder, no shared z-slice.
//  • Linked copies (Illustrator symbols, symbols.ts): edit any copy and every copy updates;
//    moving a copy moves only that copy.
//
// `expandSelection` decides what a click selects; `reconcileVectorEdit` runs inside the document
// reducer after every vector edit, so links and copies stay consistent whatever made the change
// (drag, arrow keys, the inspector, undo, co-editors replaying ops).

import type { TelaVectorObject } from '../../../types';
import type { TelaStudioDeviceExt } from './model';
import { studioId } from './model';
import { type Groups, groupChain, groupMembers, groupSelection, makeClipMask, releaseClip, selectionUnit, ungroupSelection } from './structure';
import { defineSymbol, masterFromInstance, placeInstance, syncInstances, breakLink, expandInstance } from './symbols';
import { translateObject } from './objectGeom';
import { multiply, translate } from '../geometry/transform';

// ── Selection ─────────────────────────────────────────────────────────────────────────────────

/** Every object linked to any of `ids` (Photoshop link chains). */
export function linkPartners(objects: TelaVectorObject[], ids: string[]): string[] {
  const links = new Set(objects.filter(o => ids.includes(o.id) && o.linkId).map(o => o.linkId!));
  return links.size ? objects.filter(o => o.linkId && links.has(o.linkId)).map(o => o.id) : [];
}

/**
 * What selecting `ids` really selects: each object's whole outermost group (unless `direct`,
 * the Edit points tool / Alt-click, which reaches inside groups) plus everything linked to it.
 */
export function expandSelection(objects: TelaVectorObject[], ids: string[], groups: Groups, opts: { direct?: boolean; iso?: string | null } = {}): string[] {
  const out = new Set<string>();
  const add = (id: string) => {
    if (out.has(id)) return;
    const unit = opts.direct ? [id] : selectionUnit(objects, id, groups, opts.iso);
    for (const u of unit) out.add(u);
    for (const p of linkPartners(objects, unit)) if (!out.has(p)) add(p);
  };
  for (const id of ids) add(id);
  return objects.filter(o => out.has(o.id)).map(o => o.id);
}

// ── Commands ──────────────────────────────────────────────────────────────────────────────────

export interface VectorEdit { objects: TelaVectorObject[]; studio: TelaStudioDeviceExt; select?: string[]; label: string }
const studioWith = (s: TelaStudioDeviceExt | undefined, patch: Partial<TelaStudioDeviceExt>): TelaStudioDeviceExt => ({ ...(s ?? { v: 1 }), ...patch });

export function groupCommand(objects: TelaVectorObject[], studio: TelaStudioDeviceExt | undefined, ids: string[], name?: string): VectorEdit | null {
  if (ids.length < 1) return null;
  const r = groupSelection(objects, studio?.groups ?? {}, ids, name);
  return r ? { objects: r.objects, studio: studioWith(studio, { groups: r.groups }), select: ids, label: 'Group' } : null;
}

/** Link the selection (merging with any link chain already among them). */
export function linkCommand(objects: TelaVectorObject[], ids: string[]): TelaVectorObject[] | null {
  if (ids.length < 2) return null;
  const existing = objects.find(o => ids.includes(o.id) && o.linkId)?.linkId;
  const linkId = existing ?? studioId('lnk');
  const old = new Set(objects.filter(o => ids.includes(o.id) && o.linkId && o.linkId !== linkId).map(o => o.linkId!));
  return objects.map(o => (ids.includes(o.id) || (o.linkId && old.has(o.linkId)) ? { ...o, linkId } : o));
}

/** Unlink the selected objects; a chain left with one member dissolves. */
export function unlinkCommand(objects: TelaVectorObject[], ids: string[]): TelaVectorObject[] {
  let next = objects.map(o => (ids.includes(o.id) && o.linkId ? (() => { const n = { ...o }; delete n.linkId; return n; })() : o));
  const counts = new Map<string, number>();
  for (const o of next) if (o.linkId) counts.set(o.linkId, (counts.get(o.linkId) ?? 0) + 1);
  next = next.map(o => (o.linkId && counts.get(o.linkId) === 1 ? (() => { const n = { ...o }; delete n.linkId; return n; })() : o));
  return next;
}

/**
 * Linked copy (Illustrator symbol): the selection becomes copy #1 of a new symbol (or, if it already
 * is a copy, its symbol is reused) and copy #2 is placed beside it. Editing any copy updates all.
 */
export function linkedCopyCommand(objects: TelaVectorObject[], studio: TelaStudioDeviceExt | undefined, ids: string[], offset = 24): VectorEdit | null {
  if (!ids.length) return null;
  let groups = studio?.groups ?? {};
  let symbols = studio?.symbols ?? [];
  let objs = objects;
  const sel = objs.filter(o => ids.includes(o.id));
  const tagged = sel.find(o => o.studio?.symbol)?.studio!.symbol;
  let sym = tagged ? symbols.find(s => s.id === tagged.id) : undefined;
  let sourceInstance = tagged?.instance;
  if (!sym) {
    const name = sel.find(o => o.objectLabel)?.objectLabel?.split(' · ')[0] || 'Linked art';
    const d = defineSymbol(objs, groups, ids, name);
    if (!d) return null;
    objs = d.objects; groups = d.groups; sym = d.symbol; symbols = [...symbols, d.symbol]; sourceInstance = d.instance;
    // The original keeps its own name in the Layers panel; new copies are "… copy".
    groups = { ...groups, [d.instance]: { ...groups[d.instance], name } };
  }
  // Place the new copy at the source copy's position + offset.
  const src = objs.filter(o => o.studio?.symbol?.instance === sourceInstance);
  const matrix = src[0]?.studio?.symbol?.matrix ?? translate(0, 0);
  const instance = studioId('inst');
  const placed = expandInstance(sym, multiply(translate(offset, offset), matrix), instance, instance);
  objs = [...objs, ...placed];
  groups = { ...groups, [instance]: { id: instance, name: `${sym.name} copy` } };
  void placeInstance;
  return { objects: objs, studio: studioWith(studio, { groups, symbols }), select: placed.map(o => o.id), label: 'Linked copy' };
}

/** Make the selected copies ordinary art again (they keep their folder). */
export function breakCopyLinkCommand(objects: TelaVectorObject[], ids: string[]): TelaVectorObject[] {
  return breakLink(objects, ids);
}

// ── Keeping links and copies consistent after an edit ─────────────────────────────────────────

const POSITION_KEYS = new Set(['x', 'y', 'points', 'pathOriginX', 'pathOriginY']);

function delta(a: TelaVectorObject, b: TelaVectorObject): { dx: number; dy: number } | null {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return null;
  // A position-only change: nothing but placement fields differ.
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (POSITION_KEYS.has(k) || k === 'studio') continue;
    if (JSON.stringify((a as unknown as Record<string, unknown>)[k]) !== JSON.stringify((b as unknown as Record<string, unknown>)[k])) return null;
  }
  return { dx, dy };
}

/**
 * After `changed` objects were edited (`prev` → `next`): linked layers follow a moved partner;
 * a moved copy carries its whole copy (and its placement matrix); any other change to a copy
 * becomes the symbol's new master and every copy is rebuilt.
 */
export function reconcileVectorEdit(prev: TelaVectorObject[], next: TelaVectorObject[], changed: string[], studio: TelaStudioDeviceExt | undefined): { objects: TelaVectorObject[]; studio?: TelaStudioDeviceExt } {
  if (!changed.length) return { objects: next };
  const before = new Map(prev.map(o => [o.id, o]));
  const hasLinks = next.some(o => o.linkId);
  const hasCopies = next.some(o => o.studio?.symbol);
  if (!hasLinks && !hasCopies) return { objects: next };
  let objects = next;
  let outStudio = studio;
  const moved = new Map<string, { dx: number; dy: number }>();
  const edited: string[] = [];
  for (const id of changed) {
    const a = before.get(id), b = objects.find(o => o.id === id);
    if (!a || !b) continue;
    const d = delta(a, b);
    if (d) moved.set(id, d); else if (JSON.stringify(a) !== JSON.stringify(b)) edited.push(id);
  }
  // Linked layers: partners that didn't move yet follow the same delta.
  if (hasLinks && moved.size) {
    const follow = new Map<string, { dx: number; dy: number }>();
    for (const [id, d] of moved) {
      const o = objects.find(x => x.id === id);
      if (!o?.linkId) continue;
      for (const p of objects) if (p.linkId === o.linkId && !moved.has(p.id) && !follow.has(p.id)) follow.set(p.id, d);
    }
    if (follow.size) objects = objects.map(o => { const d = follow.get(o.id); return d ? translateObject(o, d.dx, d.dy) : o; });
  }
  // Linked copies.
  if (hasCopies) {
    const symbols = [...(studio?.symbols ?? [])];
    const instMoves = new Map<string, { dx: number; dy: number; ids: Set<string> }>();
    for (const [id, d] of moved) {
      const s = objects.find(o => o.id === id)?.studio?.symbol;
      if (!s) continue;
      const m = instMoves.get(s.instance) ?? { ...d, ids: new Set<string>() };
      m.ids.add(id); instMoves.set(s.instance, m);
    }
    for (const [instance, m] of instMoves) {
      // Members not moved by this edit follow; every member's matrix gains the translation.
      objects = objects.map(o => {
        const s = o.studio?.symbol;
        if (!s || s.instance !== instance) return o;
        const base = m.ids.has(o.id) ? o : translateObject(o, m.dx, m.dy);
        const matrix = m.ids.has(o.id) ? multiply(translate(m.dx, m.dy), before.get(o.id)?.studio?.symbol?.matrix ?? s.matrix) : base.studio?.symbol?.matrix ?? s.matrix;
        return { ...base, studio: { ...(base.studio ?? { v: 1 as const }), symbol: { ...s, matrix } } };
      });
    }
    const editedInstances = new Set(edited.map(id => objects.find(o => o.id === id)?.studio?.symbol?.instance).filter(Boolean) as string[]);
    for (const instance of editedInstances) {
      const sid = objects.find(o => o.studio?.symbol?.instance === instance)?.studio?.symbol?.id;
      const i = symbols.findIndex(s => s.id === sid);
      if (i < 0) continue;
      const master = masterFromInstance(objects, symbols[i], instance);
      if (!master) continue;
      symbols[i] = master;
      objects = syncInstances(objects, master);
    }
    if (editedInstances.size) outStudio = { ...(studio ?? { v: 1 }), symbols };
  }
  return outStudio !== studio ? { objects, studio: outStudio } : { objects };
}

export type LayerCommand = 'group' | 'ungroup' | 'clip' | 'release' | 'link' | 'unlink' | 'copy' | 'breakCopy';

/** One entry point for the Layers panel buttons and the keyboard shortcuts. Null = nothing to do. */
export function layerCommand(cmd: LayerCommand, objects: TelaVectorObject[], studio: TelaStudioDeviceExt | undefined, ids: string[]): VectorEdit | null {
  const groups = { ...(studio?.groups ?? {}) };
  switch (cmd) {
    case 'group': return groupCommand(objects, studio, ids);
    case 'ungroup': {
      if (!ids.some(id => objects.find(o => o.id === id)?.groupId)) return null;
      const r = ungroupSelection(objects, groups, ids);
      return { objects: r.objects, studio: studioWith(studio, { groups: r.groups }), select: ids, label: 'Ungroup' };
    }
    case 'clip': {
      const r = makeClipMask(objects, groups, ids);
      return r ? { objects: r.objects, studio: studioWith(studio, { groups: r.groups }), select: ids, label: 'Clipping mask' } : null;
    }
    case 'release': {
      const clipGroup = ids.map(id => objects.find(o => o.id === id)).flatMap(o => (o ? groupChain(o, groups) : [])).find(g => groups[g]?.clip);
      if (!clipGroup) return null;
      const next = releaseClip(objects, groups, clipGroup);
      return { objects: next, studio: studioWith(studio, { groups }), select: ids, label: 'Release clipping mask' };
    }
    case 'link': { const next = linkCommand(objects, ids); return next ? { objects: next, studio: studio ?? { v: 1 }, select: ids, label: 'Link layers' } : null; }
    case 'unlink': return ids.some(id => objects.find(o => o.id === id)?.linkId) ? { objects: unlinkCommand(objects, ids), studio: studio ?? { v: 1 }, select: ids, label: 'Unlink layers' } : null;
    case 'copy': return linkedCopyCommand(objects, studio, ids);
    case 'breakCopy': return ids.some(id => objects.find(o => o.id === id)?.studio?.symbol) ? { objects: breakCopyLinkCommand(objects, ids), studio: studio ?? { v: 1 }, select: ids, label: 'Break link to copies' } : null;
  }
}

// ── Folder helpers for the Layers panel ───────────────────────────────────────────────────────

/** Move objects into folder `groupId` (null = out of every folder), keeping each folder contiguous. */
export function moveToFolder(objects: TelaVectorObject[], groups: Groups, ids: string[], groupId: string | null): TelaVectorObject[] {
  const sel = new Set(ids);
  let next = objects.map(o => {
    if (!sel.has(o.id)) return o;
    if (!groupId) { const n = { ...o }; delete n.groupId; return n; }
    return { ...o, groupId };
  });
  if (groupId) {
    // Sit just above the folder's topmost member so the folder stays one slice of the stack.
    const members = new Set(groupMembers(next, groupId, groups));
    const moving = next.filter(o => sel.has(o.id));
    const rest = next.filter(o => !sel.has(o.id));
    let at = -1;
    rest.forEach((o, i) => { if (members.has(o.id)) at = i; });
    next = at < 0 ? [...rest, ...moving] : [...rest.slice(0, at + 1), ...moving, ...rest.slice(at + 1)];
  }
  return next;
}

/** Nest folder `child` inside `parent` (null = top level); refuses cycles. */
export function nestFolder(groups: Groups, child: string, parent: string | null): Groups {
  if (parent) for (let g: string | undefined = parent; g; g = groups[g]?.parent) if (g === child) return groups;
  return { ...groups, [child]: { ...(groups[child] ?? { id: child }), parent: parent ?? undefined } };
}

export { groupChain };
