// Floors of a building. The model keeps every floor's entities in one list, each marked with its level; the
// drafting table edits one floor at a time through levelView and mergeLevel, so no tool needs to know about floors.
import { MM_PER_UNIT, type CadEntity2D, type CadModel } from './model';

export interface CadLevel { id: string; name: string; /** Floor height above the ground floor, in drawing units. */ elevation: number }
/** The roof over the top floor. Pitch is rise over run. */
export interface CadRoof { kind: 'flat' | 'gable' | 'hip'; pitch: number; /** Drawing units. */ overhang: number }

export const GROUND: CadLevel = { id: 'L1', name: 'Level 1', elevation: 0 };
export const levelsOf = (m: CadModel): CadLevel[] => (m.levels?.length ? [...m.levels].sort((a, b) => a.elevation - b.elevation) : [GROUND]);
/** Entities with no level, or a level that is gone, belong to the first one made. */
const home = (m: CadModel, e: CadEntity2D) => { const all = m.levels?.length ? m.levels : [GROUND]; return all.some(l => l.id === e.level) ? e.level! : all[0].id; };

/** One floor as a drawing of its own. */
export const levelView = (m: CadModel, id: string): CadModel => ((m.levels?.length ?? 0) < 2 ? m : { ...m, entities: m.entities.filter(e => home(m, e) === id) });
/** Put an edited floor back into the building. */
export function mergeLevel(full: CadModel, id: string, edited: CadModel): CadModel {
  if ((full.levels?.length ?? 0) < 2) return edited;
  return { ...edited, levels: full.levels, entities: [...full.entities.filter(e => home(full, e) !== id), ...edited.entities.map(e => (e.level === id ? e : { ...e, level: id }))] };
}
/** Tallest wall on a floor, or 2.7 m. */
export const storeyHeight = (m: CadModel, id: string) => { const h = levelView(m, id).entities.reduce((x, e) => (e.type === 'wall' ? Math.max(x, e.height) : x), 0); return h || 2700 / MM_PER_UNIT[m.units]; };
/** Add a floor on top, 300 mm of structure above the walls below. `copyWalls` repeats those walls, without their doors. */
export function addLevel(m: CadModel, copyWalls: boolean): { model: CadModel; id: string } {
  const all = levelsOf(m), top = all[all.length - 1], up = Math.max(0, ...all.map(l => Number(/^L(\d+)$/.exec(l.id)?.[1]) || 0)) + 1, id = `L${up}`;
  const level: CadLevel = { id, name: `Level ${all.length + 1}`, elevation: top.elevation + storeyHeight(m, top.id) + 300 / MM_PER_UNIT[m.units] };
  const base = { ...m, levels: [...(m.levels?.length ? m.levels : [GROUND]), level] };
  const walls = copyWalls ? levelView({ ...base }, top.id).entities.filter(e => e.type === 'wall').map(e => ({ ...e, uid: undefined, level: id, openings: e.type === 'wall' ? e.openings.filter(o => o.kind === 'window').map(o => ({ ...o, id: `${o.id}-${id}` })) : [] } as CadEntity2D)) : [];
  return { model: { ...base, entities: [...m.entities, ...walls] }, id };
}
export function removeLevel(m: CadModel, id: string): CadModel {
  if ((m.levels?.length ?? 0) < 2) return m; const levels = m.levels!.filter(l => l.id !== id);
  return { ...m, entities: m.entities.filter(e => home(m, e) !== id), levels: levels.length > 1 ? levels : [{ ...levels[0], elevation: 0 }] };
}
export const setLevel = (m: CadModel, id: string, to: Partial<CadLevel>): CadModel => ({ ...m, levels: (m.levels?.length ? m.levels : [GROUND]).map(l => (l.id === id ? { ...l, ...to, id } : l)) });

/** Walls and room tags keep one lasting name, so an exported model has the same IDs every time. */
export function withUids(m: CadModel): CadModel {
  const seen = new Set<string>(); let changed = false;
  const holes = new Set<string>(), entities = m.entities.map(raw => {
    let e = raw; if (e.type === 'wall' && e.openings.length) { let twice = false; const openings = e.openings.map(o => { if (!holes.has(o.id)) { holes.add(o.id); return o; } twice = changed = true; const id = `op_${Math.random().toString(36).slice(2, 10)}`; holes.add(id); return { ...o, id }; }); if (twice) e = { ...e, openings }; } // a copied wall brings copies of its doors
    if (e.type !== 'wall' && e.type !== 'room') return e;
    if (e.uid && !seen.has(e.uid)) { seen.add(e.uid); return e; }
    changed = true; const uid = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6); seen.add(uid); return { ...e, uid };
  });
  return changed ? { ...m, entities } : m;
}

const GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
/** An IFC GlobalId worked out from a name, so the same wall has the same ID in every export. */
export function guidFor(name: string): string {
  let n = 0n;
  for (let part = 0; part < 4; part++) { let h = (0x811c9dc5 ^ (part * 0x9e3779b1)) >>> 0; for (let i = 0; i < name.length; i++) { h = Math.imul(h ^ name.charCodeAt(i), 0x01000193) >>> 0; h = (h ^ (h >>> 13)) >>> 0; } n = (n << 32n) | BigInt(h); }
  let s = GUID_CHARS[Number((n >> 126n) & 3n)]; for (let i = 20; i >= 0; i--) s += GUID_CHARS[Number((n >> BigInt(6 * i)) & 63n)]; return s;
}
/** What each thing in the model is called when its GlobalId is worked out. */
export const nameOf = { wall: (l: string, w: { uid?: string }, i: number) => `wall/${w.uid ?? `${l}.${i}`}`, opening: (id: string) => `opening/${id}`, fill: (id: string) => `fill/${id}`, floor: (l: string, r: { tag?: string; id: string }) => `floor/${l}/${r.tag ?? r.id}`, space: (l: string, r: { tag?: string; id: string }) => `space/${l}/${r.tag ?? r.id}`, stair: (l: string, i: number) => `stair/${l}.${i}`, roof: (i: number) => `roof/${i}`, level: (l: string) => `level/${l}` };
