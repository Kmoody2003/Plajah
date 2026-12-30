// Everything a person does to an assembly, as plain functions: place a part, join two points, link two joints, count and
// weigh the parts, pull it apart to look inside, save and open it. Nothing here touches the screen.

import { type CadModel, emptyModel } from '../model';
import { addMesh, finish } from '../mesh';
import { mechById, mechDefaults, type MechPart } from '../../mech/parts';
import { MATERIALS, rhoOf } from '../../mech/standard';
import { type Pose, type Quat, type V3, STILL, across, add, compose, cross, dot, invert, len, place, rotate, scale, sub, unit, wrap } from './math';
import { endsOf, follow, readJoint, settle, solve } from './solve';
import { type Assembly, type Body, type End, type Item, type Joint, type JointKind, type Link, type LinkKind, type Load, type PartDef, type Point, type Shape, JOINTS, LOADS, WAYS } from './types';

export const emptyAssembly = (name = 'My assembly'): Assembly => ({ app: 'plajah-assembly', v: 1, name, defs: [], items: [], joints: [], links: [] });
const fresh = (list: Array<{ id: string }>, letter: string) => { let n = list.length + 1; const have = new Set(list.map(x => x.id)); while (have.has(letter + n)) n++; return letter + n; };
export const itemOf = (a: Assembly, id: string) => a.items.find(i => i.id === id);
export const defOf = (a: Assembly, item: string) => { const i = itemOf(a, item); return i && a.defs.find(d => d.id === i.def); };
const libPart = (s: Shape): MechPart | undefined => (s.kind === 'lib' ? mechById(s.part) : undefined);
const values = (s: Shape & { kind: 'lib' }) => { const p = mechById(s.part); return p ? { ...mechDefaults(p), ...s.params } : s.params; };

// ── Shapes ──────────────────────────────────────────────────────────────────

const made = new WeakMap<Shape, Body[]>(), byKey = new Map<string, Body[]>();
/** The triangles of a shape. Built once and shared, however many parts use it. */
export function bodiesOf(shape: Shape): Body[] {
  const had = made.get(shape); if (had) return had; let out: Body[];
  if (shape.kind === 'mesh') out = shape.bodies;
  else {
    const p = mechById(shape.part), key = `${shape.part}|${JSON.stringify(p ? Object.entries(values(shape)).sort() : [])}`, kept = byKey.get(key);
    out = kept ?? (p ? p.build(values(shape)).map(b => ({ name: b.name, color: b.color, positions: Float32Array.from(b.solid.positions), indices: Uint32Array.from(b.solid.indices) })) : []);
    if (!kept) { if (byKey.size > 200) byKey.clear(); byKey.set(key, out); }
  }
  made.set(shape, out); return out;
}
export function volumeOf(bodies: Body[]): number { let v = 0; for (const { positions: p, indices: t } of bodies) for (let i = 0; i < t.length; i += 3) { const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3; v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]); } return Math.abs(v / 6); }
const boxes = new WeakMap<Body[], [V3, V3]>();
export function boxOf(shape: Shape): [V3, V3] {
  const b = bodiesOf(shape), had = boxes.get(b); if (had) return had; const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const { positions: p } of b) for (let i = 0; i < p.length; i++) { const d = i % 3; if (p[i] < lo[d]) lo[d] = p[i]; if (p[i] > hi[d]) hi[d] = p[i]; }
  const out: [V3, V3] = lo[0] > hi[0] ? [[0, 0, 0], [0, 0, 0]] : [lo, hi]; boxes.set(b, out); return out;
}
/** The named points of a library part. Parts from a file have none: people point at their faces and holes. */
export function pointsOf(shape: Shape): Point[] { const p = libPart(shape); return p?.points && shape.kind === 'lib' ? p.points(values(shape)) : []; }
export const mainPoint = (shape: Shape): Point | undefined => { const p = libPart(shape), all = pointsOf(shape); return all.find(q => q.id === p?.main) ?? all[0]; };
export function nameOf(shape: Shape): string {
  const p = libPart(shape); if (!p || shape.kind !== 'lib') return 'Part'; const v = values(shape), shown = p.params.filter(d => d.kind !== 'text' && v[d.key] !== 'None');
  if (!shown.length) return p.name; if (shown.length <= 2) return `${p.name} ${shown.map(d => (d.unit === 'mm' && shown.length === 1 ? `${v[d.key]} mm` : v[d.key])).join(' × ')}`;
  return `${p.name}, ${shown.slice(0, 3).map(d => `${d.label.toLowerCase()} ${v[d.key]}`).join(', ')}`;
}
const sameShape = (a: Shape, b: Shape) => a === b || (a.kind === 'lib' && b.kind === 'lib' && a.part === b.part && JSON.stringify(Object.entries(values(a)).sort()) === JSON.stringify(Object.entries(values(b)).sort()));

// ── Placing parts ───────────────────────────────────────────────────────────

/** The outside of everything placed, in the world. */
export function reach(asm: Assembly, only?: (i: Item) => boolean): [V3, V3] {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity], defs = new Map(asm.defs.map(d => [d.id, d]));
  for (const i of asm.items) { if (i.hidden || (only && !only(i))) continue; const d = defs.get(i.def); if (!d) continue; const [a, b] = boxOf(d.shape); for (let k = 0; k < 8; k++) { const p = place(i.pose, [k & 1 ? b[0] : a[0], k & 2 ? b[1] : a[1], k & 4 ? b[2] : a[2]]); for (let e = 0; e < 3; e++) { lo[e] = Math.min(lo[e], p[e]); hi[e] = Math.max(hi[e], p[e]); } } }
  return lo[0] > hi[0] ? [[0, 0, 0], [0, 0, 0]] : [lo, hi];
}
/** Adds a part. The same shape again shares the first one's triangles. The first part of all is held still. */
export function addPart(asm: Assembly, shape: Shape, opt: { name?: string; pose?: Pose; material?: string } = {}): { asm: Assembly; id: string } {
  let def = asm.defs.find(d => sameShape(d.shape, shape) && (!opt.material || opt.material === d.material)), defs = asm.defs;
  if (!def) { def = { id: fresh(defs, 'd'), name: opt.name ?? nameOf(shape), shape, material: opt.material ?? libPart(shape)?.material ?? 'pla' }; defs = [...defs, def]; }
  let pose = opt.pose; if (!pose) { const [lo, hi] = boxOf(shape), [, far] = reach(asm); pose = asm.items.length ? { t: [far[0] + 15 - lo[0], -(lo[1] + hi[1]) / 2, -lo[2]], q: [0, 0, 0, 1] } : { t: [0, 0, -lo[2]], q: [0, 0, 0, 1] }; }
  const used = asm.items.filter(i => i.def === def!.id).length, item: Item = { id: fresh(asm.items, 'p'), def: def.id, name: used ? `${def.name} (${used + 1})` : def.name, pose, ...(asm.items.length ? {} : { held: true }) };
  return { asm: { ...asm, defs, items: [...asm.items, item] }, id: item.id };
}
export const addLib = (asm: Assembly, part: string, params: Record<string, number | string> = {}, opt: { name?: string; pose?: Pose } = {}) => addPart(asm, { kind: 'lib', part, params }, opt);
/** Each piece of a model from the CAD room comes in where it stands in that model. */
export function addModel(asm: Assembly, m: CadModel, name = m.name.replace(/\.\w+$/, '')): { asm: Assembly; ids: string[] } {
  const groups = new Map<string, { name: string; bodies: Body[] }>(), up = m.meta.upAxis === 'Y'; let now = asm; const ids: string[] = [];
  for (const x of m.meshes) { const el = m.elements.find(e => e.id === x.elementId), key = el?.id ?? 'all', g = groups.get(key) ?? groups.set(key, { name: el?.name || name, bodies: [] }).get(key)!; const p = Float32Array.from(x.positions); if (up) for (let i = 0; i < p.length; i += 3) { const y = p[i + 1]; p[i + 1] = -p[i + 2]; p[i + 2] = y; } g.bodies.push({ name: x.name || g.name, color: x.color ?? '#c9ced6', positions: p, indices: Uint32Array.from(x.indices) }); }
  for (const g of groups.values()) { const r = addPart(now, { kind: 'mesh', bodies: g.bodies }, { name: groups.size === 1 ? name : g.name, pose: groups.size > 1 || !now.items.length ? STILL : undefined }); now = r.asm; ids.push(r.id); }
  return { asm: now, ids };
}
export function removeItems(asm: Assembly, ids: string[]): Assembly {
  const gone = new Set(ids), joints = asm.joints.filter(j => !gone.has(j.a.item) && !gone.has(j.b.item)), left = new Set(joints.map(j => j.id)), items = asm.items.filter(i => !gone.has(i.id)), used = new Set(items.map(i => i.def));
  if (items.length && !items.some(i => i.held)) items[0] = { ...items[0], held: true };
  return { ...asm, items, joints, links: asm.links.filter(k => left.has(k.a) && left.has(k.b)), defs: asm.defs.filter(d => used.has(d.id)), ...(asm.loads ? { loads: asm.loads.filter(l => !gone.has(l.item)) } : {}) };
}
/** The held part stays still. Holding another lets go of the first, unless both are asked for. */
export const hold = (asm: Assembly, id: string, also = false): Assembly => ({ ...asm, items: asm.items.map(i => ({ ...i, held: i.id === id || (also && i.held) || undefined })) });
/** Changes the size of a library part everywhere it is used, or just for one. Its joints follow its named points. */
export function resize(asm: Assembly, item: string, params: Record<string, number | string>, everywhere = true): { asm: Assembly; ok: boolean; lost: string[] } {
  const it = itemOf(asm, item), def = defOf(asm, item); if (!it || !def || def.shape.kind !== 'lib') return { asm, ok: false, lost: [] };
  const shape: Shape = { kind: 'lib', part: def.shape.part, params: { ...def.shape.params, ...params } }, renamed = def.name === nameOf(def.shape) ? nameOf(shape) : def.name, who = new Set(everywhere ? asm.items.filter(i => i.def === def.id).map(i => i.id) : [item]), id = everywhere || asm.items.filter(i => i.def === def.id).length === 1 ? def.id : fresh(asm.defs, 'd');
  const defs = id === def.id ? asm.defs.map(d => (d.id === id ? { ...d, shape, name: renamed } : d)) : [...asm.defs, { ...def, id, shape, name: renamed }], pts = new Map(pointsOf(shape).map(p => [p.id, p])), lost: string[] = [];
  const fix = (e: End, j: Joint): End => { if (!who.has(e.item) || !e.point.id) return e; const p = pts.get(e.point.id); if (!p) { lost.push(j.id); return e; } return { ...e, point: p }; };
  let next: Assembly = { ...asm, defs, items: asm.items.map(i => (who.has(i.id) ? { ...i, def: id, name: i.name.startsWith(def.name) ? renamed + i.name.slice(def.name.length) : i.name } : i)), joints: asm.joints.map(j => ({ ...j, a: fix(j.a, j), b: fix(j.b, j) })), ...(asm.loads ? { loads: asm.loads.flatMap(l => { if (!who.has(l.item) || !l.point.id) return [l]; const p = pts.get(l.point.id); return p ? [{ ...l, point: p }] : []; }) } : {}) };
  next = { ...next, joints: next.joints.filter(j => !lost.includes(j.id)) }; next = { ...next, links: next.links.filter(k => next.joints.some(j => j.id === k.a) && next.joints.some(j => j.id === k.b)) };
  const s = search(next); return { asm: s.ok ? settle(next, s) : next, ok: s.ok, lost };
}

// ── Joints ──────────────────────────────────────────────────────────────────

/** Tries from here, then from gently shaken starts: a loop may need to swing round before it can close. */
export function search(asm: Assembly): ReturnType<typeof solve> {
  let s = solve(asm); if (s.ok) return s; const held = new Set(asm.items.filter(i => i.held).map(i => i.id)), touched = new Set(asm.joints.flatMap(j => [j.a.item, j.b.item])); let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const [lo, hi] = reach(asm), size = Math.max(20, len(sub(hi, lo)));
  for (let k = 1; k <= 14 && !s.ok; k++) { const poses = new Map(asm.items.map(i => [i.id, held.has(i.id) || !touched.has(i.id) ? i.pose : compose({ t: scale([rnd(), rnd(), rnd()], size * 0.04 * k), q: [0, 0, 0, 1] }, { t: i.pose.t, q: turned(i.pose.q, [rnd() * 0.15 * k, rnd() * 0.15 * k, rnd() * 0.15 * k]) })])), t = solve(asm, { poses }); if (t.ok || t.miss < s.miss) s = t; }
  return s;
}
const turned = (q: Quat, w: V3): Quat => { const a = len(w), s = a ? Math.sin(a / 2) / a : 0; return compose({ t: [0, 0, 0], q: [w[0] * s, w[1] * s, w[2] * s, Math.cos(a / 2)] }, { t: [0, 0, 0], q }).q; };
/** All parts that hang together with this one through joints. */
export function connected(asm: Assembly, item: string, kinds?: (j: Joint) => boolean): Set<string> { const near = new Map<string, string[]>(); for (const j of asm.joints) { if (kinds && !kinds(j)) continue; (near.get(j.a.item) ?? near.set(j.a.item, []).get(j.a.item)!).push(j.b.item); (near.get(j.b.item) ?? near.set(j.b.item, []).get(j.b.item)!).push(j.a.item); } const got = new Set([item]), todo = [item]; while (todo.length) for (const n of near.get(todo.pop()!) ?? []) if (!got.has(n)) { got.add(n); todo.push(n); } return got; }

/** The joint most people would want between two points. */
export function suggestJoint(a: Point, b: Point): JointKind { if (a.kind === 'face' || b.kind === 'face') return 'fixed'; return a.kind !== b.kind || (a.kind === 'hole' && b.kind === 'hole') ? 'hinge' : 'fixed'; }
export interface JoinAsk { kind: JointKind; a: End; b: End; flip?: boolean; turn?: number; gap?: number; limits?: Pick<Joint, 'minTurn' | 'maxTurn' | 'minGap' | 'maxGap'>; name?: string; /** Put the points together even where there is some slide left. */ snug?: boolean }
/** Joins two points. The looser part moves to the other; if both are already tied in, the whole loop is solved. */
export function join(asm: Assembly, ask: JoinAsk): { asm: Assembly; id: string; ok: boolean; why?: string } {
  const ia = itemOf(asm, ask.a.item), ib = itemOf(asm, ask.b.item), id = fresh(asm.joints, 'j'), fail = (why: string) => ({ asm, id: '', ok: false, why }); if (!ia || !ib) return fail('Pick a point on each of two parts.'); if (ia.id === ib.id) return fail('Pick points on two different parts.');
  const what = JOINTS.find(j => j.kind === ask.kind)!; let j: Joint = { id, name: ask.name ?? `${what.name} ${asm.joints.filter(q => q.kind === ask.kind).length + 1}`, kind: ask.kind, a: ask.a, b: ask.b, ...(ask.flip ? { flip: true } : {}), turn: 0, gap: ask.gap ?? 0, ...ask.limits };
  const sideA = connected(asm, ia.id), sideB = connected(asm, ib.id), heldA = asm.items.some(i => i.held && sideA.has(i.id)), heldB = asm.items.some(i => i.held && sideB.has(i.id));
  // Keep the way round it already has, neatened to a quarter turn when it is close to one or nothing says otherwise.
  if (ask.turn !== undefined) j.turn = ask.turn; else { const [fa, fb] = endsOf(j), A = compose(ia.pose, fa), B = compose(ib.pose, fb), z = rotate(A.q, [0, 0, 1]), zb = rotate(B.q, [0, 0, 1]); let x = rotate(B.q, [1, 0, 0]); const c = cross(zb, z), s = len(c); if (s > 1e-9 || dot(zb, z) < 0) { const w = s > 1e-9 ? scale(c, Math.atan2(s, dot(zb, z)) / s) : scale(across(z), Math.PI); x = rotate(turned([0, 0, 0, 1], w), x); } const t = Math.atan2(dot(x, rotate(A.q, [0, 1, 0])), dot(x, rotate(A.q, [1, 0, 0]))), q = Math.round(t / (Math.PI / 2)) * Math.PI / 2; j.turn = wrap(ask.kind === 'fixed' || Math.abs(t - q) < 0.09 ? q : t); }
  j = { ...j, turn: Math.min(j.maxTurn ?? Infinity, Math.max(j.minTurn ?? -Infinity, j.turn)), gap: Math.min(j.maxGap ?? Infinity, Math.max(j.minGap ?? -Infinity, j.gap)) };
  if (!sideA.has(ib.id) && !(heldA && heldB)) {
    // Move whichever side is loose: b's side, unless only a's is.
    const moveB = !heldB, target = moveB ? follow(j, ia.pose) : compose(ib.pose, invert(follow(j, STILL))), from = moveB ? ib.pose : ia.pose, shift = compose(target, invert(from)), who = moveB ? sideB : sideA;
    return { asm: { ...asm, items: asm.items.map(i => (who.has(i.id) ? { ...i, pose: compose(shift, i.pose) } : i)), joints: [...asm.joints, j] }, id, ok: true };
  }
  const now = readJoint(j, ia.pose, ib.pose); if (j.kind === 'slider') j = { ...j, gap: now.gap }; else if (j.kind !== 'fixed') j = { ...j, turn: now.turn };
  const next = { ...asm, joints: [...asm.joints, j] }, s = search(next);
  return s.ok ? { asm: settle(next, s), id, ok: true } : fail('These two points cannot meet while the other joints hold. Try another joint, or loosen one first.');
}
/** Changes a joint's settings: its limits, distance, turn or kind. Says no if the parts could not follow. */
export function editJoint(asm: Assembly, id: string, change: Partial<Joint>): { asm: Assembly; ok: boolean; why?: string } {
  const next = { ...asm, joints: asm.joints.map(j => (j.id === id ? { ...j, ...change } : j)) }, s = search(next); return s.ok ? { asm: settle(next, s), ok: true } : { asm, ok: false, why: 'The other joints do not leave room for that.' };
}
export const removeJoint = (asm: Assembly, id: string): Assembly => ({ ...asm, joints: asm.joints.filter(j => j.id !== id), links: asm.links.filter(k => k.a !== id && k.b !== id) });

// ── Gears, belts, racks and screws ──────────────────────────────────────────

/** Which side of a joint moves (the one further from the held part), and its axis in the world. */
export function mover(asm: Assembly, j: Joint): { item: Item; other: Item; axis: V3; centre: V3; sign: number } {
  const far = new Map<string, number>(asm.items.filter(i => i.held).map(i => [i.id, 0])), todo = [...far.keys()]; while (todo.length) { const at = todo.shift()!; for (const q of asm.joints) { const to = q.a.item === at ? q.b.item : q.b.item === at ? q.a.item : ''; if (to && !far.has(to)) { far.set(to, far.get(at)! + (q.kind === 'fixed' ? 0.001 : 1)); todo.push(to); } } }
  const a = itemOf(asm, j.a.item)!, b = itemOf(asm, j.b.item)!, forward = (far.get(b.id) ?? 1e9) >= (far.get(a.id) ?? 1e9);
  return { item: forward ? b : a, other: forward ? a : b, axis: rotate(a.pose.q, unit(j.a.point.z)), centre: place(a.pose, j.a.point.p), sign: forward ? 1 : -1 };
}
/** A part and everything fixed to it. */
export const near = (asm: Assembly, item: string) => [...connected(asm, item, j => j.kind === 'fixed')].map(id => ({ item: itemOf(asm, id)!, def: defOf(asm, id)! }));
/** Teeth, pitch circle and screw travel of whatever turns in this joint, if it came from the library. */
export function driverOf(asm: Assembly, j: Joint): { teeth?: number; radius?: number; lead?: number; module?: number; item?: Item } {
  for (const { item, def } of near(asm, mover(asm, j).item.id)) { const p = libPart(def.shape); if (!p || def.shape.kind !== 'lib') continue; const v = values(def.shape); if (p.teeth) return { teeth: p.teeth(v), radius: p.pitchRadius?.(v), module: Number(v.module) || undefined, item }; if (p.lead) return { lead: p.lead, item }; } return {};
}
const rackOf = (asm: Assembly, j: Joint) => near(asm, mover(asm, j).item.id).find(x => x.def.shape.kind === 'lib' && x.def.shape.part === 'gear-rack');
/** The link that fits two joints, judging by the parts in them. */
export function suggestLink(asm: Assembly, a: Joint, b: Joint): LinkKind { const d = driverOf(asm, a); if (d.lead || driverOf(asm, b).lead) return 'screw'; if (b.kind === 'slider') return d.teeth ? 'rack' : 'screw'; const x = d.item && defOf(asm, d.item.id); return x?.shape.kind === 'lib' && x.shape.part === 'gt2-pulley' ? 'belt' : 'gear'; }

export interface LinkAsk { kind: LinkKind; a: string; b: string; /** Teeth, or any two sizes in the same proportion. */ teethA?: number; teethB?: number; /** Pitch radius of the gear on a rack. */ radius?: number; /** Travel of a screw for one turn, mm. */ lead?: number; reverse?: boolean }
export function link(asm: Assembly, ask: LinkAsk): { asm: Assembly; id: string; ok: boolean; why?: string } {
  const ja = asm.joints.find(j => j.id === ask.a), jb = asm.joints.find(j => j.id === ask.b), fail = (why: string) => ({ asm, id: '', ok: false, why }), turns = (j: Joint) => j.kind === 'hinge' || j.kind === 'cylinder', slides = (j: Joint) => j.kind === 'slider' || j.kind === 'cylinder';
  if (!ja || !jb || (ja === jb && ask.kind !== 'screw')) return fail('Pick two joints.'); if (!turns(ja)) return fail('The first joint has to be one that turns.');
  if (asm.links.some(k => (k.a === ja.id && k.b === jb.id) || (k.a === jb.id && k.b === ja.id))) return fail('Those two joints are linked already.');
  const moves = ask.kind === 'gear' || ask.kind === 'belt' ? 'turn' : 'gap'; if (moves === 'turn' ? !turns(jb) : !slides(jb)) return fail(moves === 'turn' ? 'The second joint has to be one that turns.' : 'The second joint has to be one that slides.');
  const A = mover(asm, ja), B = mover(asm, jb), da = driverOf(asm, ja), db = driverOf(asm, jb); let ratio = 0, offset = (moves === 'turn' ? jb.turn : jb.gap);
  if (moves === 'turn') {
    const ta = ask.teethA ?? da.teeth, tb = ask.teethB ?? db.teeth; if (!ta || !tb) return fail('Say how many teeth each one has.');
    if (Math.abs(dot(A.axis, B.axis)) < 0.999) return fail('The two axles have to be parallel.');
    ratio = (ask.kind === 'gear' ? -1 : 1) * ta / tb * A.sign * B.sign * Math.sign(dot(A.axis, B.axis));
    // Turn the second gear a little so its teeth fall into the gaps of the first.
    if (ask.kind === 'gear' && da.item && db.item && da.teeth === ta && db.teeth === tb) { const n = scale(A.axis, 1), D = sub(B.centre, A.centre), u = unit(sub(D, scale(n, dot(D, n)))), phase = (it: Item, to: V3, N: number) => { const x = rotate(it.pose.q, [1, 0, 0]); return Math.atan2(dot(cross(x, to), n), dot(x, to)) * N / (2 * Math.PI); }, e = phase(da.item, u, ta) + phase(db.item, scale(u, -1), tb) + 0.5; offset += (e - Math.round(e)) * 2 * Math.PI / tb * B.sign * Math.sign(dot(B.axis, n)); }
  } else if (ask.kind === 'screw') {
    const lead = ask.lead ?? da.lead ?? db.lead; if (!lead) return fail('Say how far one turn moves it.');
    ratio = ja === jb ? lead / (2 * Math.PI) : -lead / (2 * Math.PI) * A.sign * B.sign * dot(A.axis, B.axis);
  } else {
    const r = ask.radius ?? da.radius; if (!r) return fail('Say how big the gear is.'); const rack = rackOf(asm, jb), at = rack ? place(rack.item.pose, [0, 0, 0]) : B.centre, D = sub(at, A.centre); const out = rack ? scale(rotate(rack.item.pose.q, [0, 1, 0]), -1) : (() => { const w = sub(sub(D, scale(A.axis, dot(D, A.axis))), scale(B.axis, dot(D, B.axis))); return len(w) > 1e-6 ? unit(w) : across(A.axis); })();
    const go = cross(scale(A.axis, A.sign), out); ratio = r * dot(go, scale(B.axis, B.sign)); if (Math.abs(ratio) < r * 0.99) return fail('The slider has to run past the gear, square to its axle.');
    if (rack && da.item && da.teeth && da.module) { const p = Math.PI * da.module, x = rotate(da.item.pose.q, [1, 0, 0]), n = A.axis, along = cross(n, out), f = Math.atan2(dot(cross(x, out), n), dot(x, out)) * da.teeth / (2 * Math.PI), e = (-f * p - dot(D, along) - p / 2) / p; offset += (e - Math.round(e)) * p * dot(along, scale(B.axis, B.sign)); }
  }
  if (ask.reverse) ratio = -ratio;
  const id = fresh(asm.links, 'l'), k: Link = { id, name: { gear: 'Gears', belt: 'Belt', rack: 'Gear and rack', screw: 'Screw' }[ask.kind], kind: ask.kind, a: ja.id, b: jb.id, moves, ratio, offset: offset - ratio * ja.turn }, next = { ...asm, links: [...asm.links, k] }, still = solve(next, { drives: [{ joint: ja.id, what: 'turn', value: ja.turn }] }), s = still.ok ? still : solve(next);
  return s.ok ? { asm: settle(next, s), id, ok: true } : fail('These joints cannot be linked: something else already sets how they move.');
}
export const removeLink = (asm: Assembly, id: string): Assembly => ({ ...asm, links: asm.links.filter(k => k.id !== id) });

// ── Fitting a library part into a hole ──────────────────────────────────────

const SCREWS = ['socket-screw', 'hex-bolt', 'countersunk-screw'];
/** The size that suits a hole: the largest screw that goes in. */
export function sizeFor(part: MechPart, d?: number): Record<string, string> {
  const size = part.params.find(p => p.key === 'size' && p.choices?.every(c => /^M[\d.]+$/.test(c))); if (!size || !d) return {}; const fits = size.choices!.filter(c => Number(c.slice(1)) <= d + 0.05); return part.id === 'heat-insert' ? { size: size.choices!.reduce((a, c) => { const w = (x: string) => Math.abs(part.points!({ size: x })[0].d! - d); return w(c) < w(a) ? c : a; }) } : { size: fits[fits.length - 1] ?? size.choices![0] };
}
/** Adds a library part and fixes it to a point: a screw goes down the hole with its head on the face. */
export function fit(asm: Assembly, part: string, params: Record<string, number | string>, to: End): { asm: Assembly; id: string; ok: boolean; why?: string } {
  const shape: Shape = { kind: 'lib', part, params }, p = mainPoint(shape); if (!p) return { asm, id: '', ok: false, why: 'That part has no point to fit it by.' };
  const placed = addPart(asm, shape, { pose: { t: [0, 0, 0], q: [0, 0, 0, 1] } }), it = itemOf(placed.asm, placed.id)!, loose = { ...placed.asm, items: placed.asm.items.map(i => (i === it ? { ...i, held: undefined } : i)) };
  const done = join(loose, { kind: 'fixed', a: to, b: { item: placed.id, point: p }, turn: 0 }); if (!done.ok) return { asm, id: '', ok: false, why: done.why };
  const d = to.point.d, own = SCREWS.includes(part) ? Number(String(values(shape as Shape & { kind: 'lib' }).size).slice(1)) : undefined;
  return { asm: done.asm, id: placed.id, ok: true, ...(d && own && own > d + 0.05 ? { why: `This screw is ${own} mm across and the hole is ${Math.round(d * 100) / 100} mm. That only works if the hole is threaded.` } : {}) };
}
/** Other holes on the same side of the part with the same size. */
export const alike = (points: Point[], p: Point): Point[] => points.filter(q => q.kind === 'hole' && q.d !== undefined && p.d !== undefined && Math.abs(q.d - p.d) < 0.05 && dot(q.z, p.z) > 0.999 && Math.abs(dot(sub(q.p, p.p), p.z)) < 0.05 && len(sub(q.p, p.p)) > 0.05);

// ── Counting, weighing and looking inside ───────────────────────────────────

/** What a part is made of, in words. */
export const madeOf = (d: PartDef) => libPart(d.shape)?.madeOf ?? MATERIALS.find(m => m.id === d.material)?.name ?? '';
export interface ListRow { def: string; name: string; standard?: string; count: number; material: string; materialId: string; /** Grams, or null when it cannot be known. */ each: number | null; total: number | null; items: string[] }
export function gramsOf(def: PartDef): number | null { const p = libPart(def.shape); if (p?.grams && def.shape.kind === 'lib') return p.grams(values(def.shape)); if (p?.weightless) return null; const rho = rhoOf(def.material); return rho ? volumeOf(bodiesOf(def.shape)) * rho / 1e6 : null; }
/** Every kind of part once, with how many and how heavy. Rows add up to every part placed. */
export function partsList(asm: Assembly): { rows: ListRow[]; count: number; grams: number; /** Parts whose mass is not known. */ unknown: number } {
  const rows = asm.defs.flatMap((d): ListRow[] => { const items = asm.items.filter(i => i.def === d.id).map(i => i.id); if (!items.length) return []; const each = gramsOf(d); return [{ def: d.id, name: d.name, standard: libPart(d.shape)?.standard, count: items.length, material: madeOf(d), materialId: d.material ?? '', each, total: each === null ? null : each * items.length, items }]; });
  return { rows, count: rows.reduce((n, r) => n + r.count, 0), grams: rows.reduce((n, r) => n + (r.total ?? 0), 0), unknown: rows.reduce((n, r) => n + (r.total === null ? r.count : 0), 0) };
}
const round = (v: number) => Math.round(v * 100) / 100;
export function listTable(asm: Assembly): Array<Array<string | number>> { const l = partsList(asm); return [['Part', 'Standard', 'Count', 'Material', 'Mass each (g)', 'Mass (g)'], ...l.rows.map(r => [r.name, r.standard ?? '', r.count, r.material, r.each === null ? 'not known' : round(r.each), r.total === null ? 'not known' : round(r.total)]), [l.unknown ? `Total, without ${l.unknown} of unknown mass` : 'Total', '', l.count, '', '', round(l.grams)]]; }
/** For a spreadsheet. A leading = + - or @ is made harmless. */
export const listCsv = (asm: Assembly) => listTable(asm).map(r => r.map(c => { const s = typeof c === 'string' && /^[=+\-@\t]/.test(c) ? `'${c}` : String(c); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');

/** Where each part goes when the assembly is pulled apart by `k` (0 together, 1 well apart): away from what it is joined to. */
export function explode(asm: Assembly, k: number): Map<string, V3> {
  const out = new Map<string, V3>(), [lo, hi] = reach(asm), mid = scale(add(lo, hi), 0.5), size = Math.max(10, len(sub(hi, lo))), todo: string[] = [];
  const width = (id: string, dir: V3) => { const d = defOf(asm, id)!, [a, b] = boxOf(d.shape), q = itemOf(asm, id)!.pose.q; let w = 0; for (let i = 0; i < 3; i++) { const e: V3 = [0, 0, 0]; e[i] = 1; w += Math.abs(dot(rotate(q, e), dir)) * (b[i] - a[i]); } return w; };
  for (const i of asm.items) if (i.held) { out.set(i.id, [0, 0, 0]); todo.push(i.id); }
  const go = () => { while (todo.length) { const at = todo.shift()!, base = out.get(at)!, me = itemOf(asm, at)!; for (const j of asm.joints) { const mine = j.a.item === at ? j.a : j.b.item === at ? j.b : null; if (!mine) continue; const to = mine === j.a ? j.b.item : j.a.item; if (out.has(to)) continue; const dir = rotate(me.pose.q, unit(mine.point.z)); out.set(to, add(base, dir, k * Math.min(size * 0.5, width(to, dir) * 0.7 + size * 0.05))); todo.push(to); } } };
  go(); for (const i of asm.items) if (!out.has(i.id)) { const d = defOf(asm, i.id); if (!d) continue; const [a, b] = boxOf(d.shape), c = sub(place(i.pose, scale(add(a, b), 0.5)), mid); out.set(i.id, scale(len(c) > 1e-6 ? unit(c) : [0, 0, 1], k * size * 0.3)); todo.push(i.id); go(); }
  return out;
}

/** The whole assembly as an ordinary CAD-room model: every part its own named piece, where it stands now. */
export function toModel(asm: Assembly): CadModel {
  const m = emptyModel(`${asm.name}.stl`, 'stl', 'plajah-assembly'); m.units = 'mm'; m.meta.upAxis = 'Z';
  for (const i of asm.items) { const d = defOf(asm, i.id); if (!d || i.hidden) continue; const el = { id: i.id, cls: 'Part', name: i.name, meshIds: [] as string[], props: { Part: { Kind: d.name, Material: madeOf(d) } } }; m.elements.push(el);
    for (const b of bodiesOf(d.shape)) { const p = new Float32Array(b.positions.length); for (let v = 0; v < p.length; v += 3) p.set(place(i.pose, [b.positions[v], b.positions[v + 1], b.positions[v + 2]]), v); el.meshIds.push(addMesh(m, { name: b.name, positions: p, indices: b.indices.slice(), color: b.color, elementId: el.id }).id); } }
  return finish(m);
}

// ── Saving and opening ──────────────────────────────────────────────────────

const pack = (a: Float32Array | Uint32Array) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const unpack = (s: string) => { const t = atob(s), b = new Uint8Array(t.length - t.length % 4); for (let i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b.buffer; };
export const save = (asm: Assembly): string => JSON.stringify({ ...asm, defs: asm.defs.map(d => (d.shape.kind === 'mesh' ? { ...d, shape: { kind: 'mesh', bodies: d.shape.bodies.map(b => ({ name: b.name, color: b.color, positions: pack(b.positions), indices: pack(b.indices) })) } } : d)) });
/** Opens a saved assembly. Anything damaged is left out rather than trusted. */
export function load(text: string): Assembly {
  type Raw = Record<string, unknown>; let raw: Raw; try { raw = JSON.parse(text) as Raw; } catch { throw new Error('This file is not a Plajah assembly.'); } if (!raw || raw.app !== 'plajah-assembly') throw new Error('This file is not a Plajah assembly.'); if (Number(raw.v) > 1) throw new Error('This assembly was made with a newer version of Plajah.');
  const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x): x is Raw => !!x && typeof x === 'object') : []), str = (v: unknown, d = '') => (typeof v === 'string' ? v.slice(0, 300) : d), n = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined), v3 = (v: unknown): V3 | null => (Array.isArray(v) && v.length === 3 && v.every(x => n(x) !== undefined) ? [v[0], v[1], v[2]] : null);
  const defs = list(raw.defs).flatMap((d): PartDef[] => { const s = (d.shape ?? {}) as Raw, base = { id: str(d.id), name: str(d.name, 'Part'), material: str(d.material) || undefined }; if (!base.id) return [];
    if (s.kind === 'lib') { const part = mechById(str(s.part)); if (!part) return []; const given = (s.params ?? {}) as Raw, params: Record<string, number | string> = {}; for (const p of part.params) { const g = given[p.key]; if (p.kind === 'number') { const x = n(g); if (x !== undefined) params[p.key] = Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, x)); } else if (p.kind === 'choice') { if (p.choices!.includes(String(g))) params[p.key] = String(g); } else if (typeof g === 'string') params[p.key] = g.slice(0, 4000); } return [{ ...base, shape: { kind: 'lib', part: part.id, params } }]; }
    const bodies = list(s.bodies).flatMap((b): Body[] => { try { const positions = new Float32Array(unpack(str2(b.positions))), indices = new Uint32Array(unpack(str2(b.indices))); if (positions.length % 3 || indices.length % 3 || indices.some(i => i * 3 >= positions.length) || positions.some(x => !Number.isFinite(x))) return []; return [{ name: str(b.name), color: /^#[0-9a-f]{6}$/i.test(str(b.color)) ? str(b.color) : '#c9ced6', positions, indices }]; } catch { return []; } }); return bodies.length ? [{ ...base, shape: { kind: 'mesh', bodies } }] : []; });
  const known = new Set(defs.map(d => d.id)), items = list(raw.items).flatMap((i): Item[] => { const p = (i.pose ?? {}) as Raw, t = v3(p.t), q = Array.isArray(p.q) && p.q.length === 4 && p.q.every(x => n(x) !== undefined) ? p.q as Quat : null; return known.has(str(i.def)) && str(i.id) && t && q && Math.hypot(...q) > 0.5 ? [{ id: str(i.id), def: str(i.def), name: str(i.name, 'Part'), pose: { t, q }, ...(i.held ? { held: true } : {}), ...(i.hidden ? { hidden: true } : {}) }] : []; });
  const has = new Set(items.map(i => i.id)), point = (v: unknown): Point | null => { const p = (v ?? {}) as Raw, at = v3(p.p), z = v3(p.z); return at && z && len(z) > 1e-6 && ['hole', 'shaft', 'face'].includes(str(p.kind)) ? { ...(p.id ? { id: str(p.id) } : {}), name: str(p.name, 'Point'), kind: p.kind as Point['kind'], p: at, z, ...(v3(p.x) ? { x: v3(p.x)! } : {}), ...(n(p.d) !== undefined ? { d: n(p.d) } : {}) } : null; }, end = (v: unknown): End | null => { const e = (v ?? {}) as Raw, p = point(e.point); return p && has.has(str(e.item)) ? { item: str(e.item), point: p } : null; };
  const joints = list(raw.joints).flatMap((j): Joint[] => { const a = end(j.a), b = end(j.b); if (!a || !b || a.item === b.item || !str(j.id) || !JOINTS.some(q => q.kind === j.kind)) return []; const lim = Object.fromEntries((['minTurn', 'maxTurn', 'minGap', 'maxGap'] as const).flatMap(k => (n(j[k]) !== undefined ? [[k, n(j[k])]] : []))); return [{ id: str(j.id), name: str(j.name, 'Joint'), kind: j.kind as JointKind, a, b, ...(j.flip ? { flip: true } : {}), turn: n(j.turn) ?? 0, gap: n(j.gap) ?? 0, ...lim }]; });
  const js = new Set(joints.map(j => j.id)), links = list(raw.links).flatMap((k): Link[] => (js.has(str(k.a)) && js.has(str(k.b)) && str(k.id) && ['gear', 'belt', 'rack', 'screw'].includes(str(k.kind)) && n(k.ratio) !== undefined && n(k.offset) !== undefined ? [{ id: str(k.id), name: str(k.name, 'Link'), kind: k.kind as LinkKind, a: str(k.a), b: str(k.b), moves: k.moves === 'gap' ? 'gap' : 'turn', ratio: n(k.ratio)!, offset: n(k.offset)! }] : []));
  const loads = list(raw.loads).flatMap((l): Load[] => { const p = point(l.point), size = n(l.size); return p && has.has(str(l.item)) && str(l.id) && size !== undefined && LOADS.includes(l.kind as Load['kind']) && WAYS.some(w => w[0] === l.way) ? [{ id: str(l.id), item: str(l.item), point: p, kind: l.kind as Load['kind'], size: Math.min(1e7, Math.max(0, size)), way: l.way as Load['way'] }] : []; });
  return { app: 'plajah-assembly', v: 1, name: str(raw.name, 'My assembly'), defs, items, joints, links, ...(loads.length ? { loads } : {}), ...(raw.own ? { own: true } : {}), ...(str(raw.grade) ? { grade: str(raw.grade) } : {}) };
}
const str2 = (v: unknown) => { if (typeof v !== 'string') throw new Error('missing'); return v; };
