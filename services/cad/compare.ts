// What changed between two versions of a drawing or model.
import type { CadElement, CadEntity2D, CadModel } from './model';
import { MM_PER_UNIT } from './model';
import { scaleEntities } from './library';

export interface DrawingChanges { added: number[]; /** Entities only the old version has, in this drawing's units. */ removed: CadEntity2D[]; same: number }
const r = (x: number) => Math.round(x * 1000) / 1000;
/** Geometry only: a line drawn the other way round, or on a renamed layer, is the same line. */
function key(e: CadEntity2D): string {
  const { layer: _l, color: _c, level: _v, uid: _u, ...rest } = e as any, round = (x: any, k = ''): any => (typeof x === 'number' ? r(x) : Array.isArray(x) ? x.map(y => round(y)) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([q]) => q !== 'id').sort(([a], [b]) => (a < b ? -1 : 1)).map(([q, y]) => [q, round(y, q)])) : x);
  if (e.type === 'line') { const a = round(e.a).join(), b = round(e.b).join(); return a < b ? `line ${a} ${b}` : `line ${b} ${a}`; } return JSON.stringify(round(rest));
}
export function compareDrawings(now: CadModel, old: CadModel): DrawingChanges {
  const k = now.units === 'unitless' || old.units === 'unitless' ? 1 : MM_PER_UNIT[old.units] / MM_PER_UNIT[now.units], was = k === 1 ? old.entities : scaleEntities(old.entities, k), left = new Map<string, CadEntity2D[]>();
  for (const e of was) { const s = key(e); left.set(s, [...(left.get(s) ?? []), e]); }
  const added: number[] = []; let same = 0; now.entities.forEach((e, i) => { const l = left.get(key(e)); if (l?.length) { l.pop(); same++; } else added.push(i); });
  return { added, removed: [...left.values()].flat(), same };
}
export interface ModelChanges { added: CadElement[]; removed: CadElement[]; changed: Array<{ element: CadElement; what: string[] }>; same: number }
/** Matches parts by GlobalId, or by class and name when a file has none. */
export function compareModels(now: CadModel, old: CadModel): ModelChanges {
  const k = MM_PER_UNIT[old.units] / MM_PER_UNIT[now.units], solid = (m: CadModel) => m.elements.filter(e => e.meshIds.length), id = (e: CadElement) => e.guid || `${e.cls} ${e.name}`, box = (m: CadModel) => { const by = new Map(m.meshes.map(x => [x.id, x])); return (e: CadElement, s: number) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const q of e.meshIds) { const p = by.get(q)?.positions; if (p) for (let i = 0; i < p.length; i++) { const v = p[i] * s, a = i % 3; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; } } return [...lo, ...hi]; }; };
  const was = new Map(solid(old).map(e => [id(e), e])), here = box(now), there = box(old), out: ModelChanges = { added: [], removed: [], changed: [], same: 0 }, tol = 1 / MM_PER_UNIT[now.units];
  for (const e of solid(now)) { const o = was.get(id(e)); if (!o) { out.added.push(e); continue; } was.delete(id(e)); const a = here(e, 1), b = there(o, k), what: string[] = [], size = [0, 1, 2].some(i => Math.abs((a[i + 3] - a[i]) - (b[i + 3] - b[i])) > tol);
    if (size) what.push('size'); else if (a.some((v, i) => Math.abs(v - b[i]) > tol)) what.push('position'); if (e.name !== o.name) what.push(`name, was ${o.name}`);
    for (const [set, props] of Object.entries(e.props)) for (const [p, v] of Object.entries(props)) if (o.props[set] && p in o.props[set] && o.props[set][p] !== v) what.push(`${p}, was ${o.props[set][p]}`);
    if (what.length) out.changed.push({ element: e, what }); else out.same++; }
  out.removed = [...was.values()]; return out;
}
