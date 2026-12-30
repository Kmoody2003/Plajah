// Moves the parts of an assembly so every joint holds. Our own solver: the joints become equations, and damped Newton
// steps (Levenberg-Marquardt) bring them all to zero together, so closed loops such as a four-bar linkage work.
//
// Parts joined by fixed joints move as one piece, so hundreds of screws add nothing to the work. Pieces that do not
// affect each other are solved on their own.

import { type Frame, type Pose, type Quat, type V3, add, across, compose, cross, dot, fromAxes, invert, len, logQ, place, qmul, qunit, rotate, scale, sub, turnBy, unit, wrap } from './math';
import type { Assembly, Joint, Link, Point } from './types';

export type Poses = Map<string, Pose>;
export interface Drive { joint: string; what: 'turn' | 'gap'; value: number }
export interface Pull { item: string; at: V3; to: V3 }
export interface Solved { ok: boolean; poses: Poses; values: Map<string, { turn: number; gap: number }>; /** Largest miss left, mm. */ miss: number; /** Joints that could not be met. */ broken: string[]; steps: number }

/** The axes at a connection point, in the part's own frame. */
export function axesAt(p: Point, flip = false): Pose {
  const z = unit(p.z), x = p.x ? unit(sub(p.x, scale(z, dot(p.x, z)))) : across(z), y = cross(z, x);
  return { t: p.p, q: flip ? fromAxes(x, scale(y, -1), scale(z, -1)) : fromAxes(x, y, z) };
}
const world = (body: Pose, local: Pose): Frame => { const q = qmul(body.q, local.q); return { o: place(body, local.t), x: rotate(q, [1, 0, 0]), y: rotate(q, [0, 1, 0]), z: rotate(q, [0, 0, 1]) }; };
export const endsOf = (j: Joint): [Pose, Pose] => [axesAt(j.a.point), axesAt(j.b.point, !j.flip)];
/** Where part b goes when part a is at `a` and the joint reads turn and gap. */
export function follow(j: Joint, a: Pose, turn = j.turn, gap = j.gap): Pose { const [fa, fb] = endsOf(j); return compose(compose(compose(a, fa), { t: [0, 0, gap], q: turnBy([0, 0, turn]) }), invert(fb)); }
/** What a joint reads with its parts where they are. Turns keep counting past a full circle, from `near`. */
export function readJoint(j: Joint, a: Pose, b: Pose, near = j.turn): { turn: number; gap: number } {
  const [fa, fb] = endsOf(j), A = world(a, fa), B = world(b, fb), t = Math.atan2(dot(B.x, A.y), dot(B.x, A.x));
  return { turn: near + wrap(t - near), gap: dot(sub(B.o, A.o), A.z) };
}

interface Piece { items: Map<string, Pose>; /** Held pieces have no unknowns. */ slot: number }
interface Prepared { pieces: Piece[]; of: Map<string, number>; clash: string[] }

/** Joins fixed parts into pieces and says where each part sits in its piece. */
function pieces(asm: Assembly, start: Poses): Prepared {
  const near = new Map<string, Array<{ j: Joint; to: string; forward: boolean }>>(), of = new Map<string, number>(), out: Piece[] = [], clash: string[] = [];
  for (const j of asm.joints) if (j.kind === 'fixed') { (near.get(j.a.item) ?? near.set(j.a.item, []).get(j.a.item)!).push({ j, to: j.b.item, forward: true }); (near.get(j.b.item) ?? near.set(j.b.item, []).get(j.b.item)!).push({ j, to: j.a.item, forward: false }); }
  const order = [...asm.items].sort((a, b) => Number(!!b.held) - Number(!!a.held));
  for (const first of order) {
    if (of.has(first.id)) continue; const items = new Map<string, Pose>([[first.id, { t: [0, 0, 0], q: [0, 0, 0, 1] }]]), n = out.length, todo = [first.id]; of.set(first.id, n);
    while (todo.length) { const id = todo.pop()!, me = items.get(id)!; for (const e of near.get(id) ?? []) {
      const rel = e.forward ? follow(e.j, me) : compose(me, invert(follow(e.j, { t: [0, 0, 0], q: [0, 0, 0, 1] }))), had = items.get(e.to);
      if (!had) { items.set(e.to, rel); of.set(e.to, n); todo.push(e.to); }
      else if ((len(sub(had.t, rel.t)) > 0.02 || len(logQ(qmul(had.q, [-rel.q[0], -rel.q[1], -rel.q[2], rel.q[3]]))) > 0.002) && !clash.includes(e.j.id)) clash.push(e.j.id);
    } }
    out.push({ items, slot: first.held ? -1 : 0 });
  }
  void start; return { pieces: out, of, clash };
}

/** Solves A x = b for a symmetric positive matrix, in place. */
function cholesky(A: Float64Array, b: Float64Array, n: number): boolean {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j]; for (let k = 0; k < j; k++) d -= A[j * n + k] * A[j * n + k]; if (!(d > 0)) return false; d = Math.sqrt(d); A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) { let s = A[i * n + j]; for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k]; A[i * n + j] = s / d; }
  }
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= A[i * n + k] * b[k]; b[i] = s / A[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]; b[i] = s / A[i * n + i]; }
  return true;
}

/** One equation: how far off it is, and how it changes as pieces move. Each piece has six unknowns: x, y, z, then turns times `size`. */
interface Row { r: number; ids: number[]; d: number[][]; joint?: string }

class System {
  readonly prep: Prepared; readonly size: number; private ends = new Map<string, [Pose, Pose]>(); private jointById: Map<string, Joint>; private linkById: Link[];
  constructor(readonly asm: Assembly, start: Poses, readonly turns: Map<string, number>) {
    this.prep = pieces(asm, start); this.jointById = new Map(asm.joints.map(j => [j.id, j]));
    for (const j of asm.joints) { const [fa, fb] = endsOf(j); this.ends.set(j.id, [compose(this.prep.pieces[this.prep.of.get(j.a.item)!].items.get(j.a.item)!, fa), compose(this.prep.pieces[this.prep.of.get(j.b.item)!].items.get(j.b.item)!, fb)]); }
    let far = 0, n = 0; for (const j of asm.joints) for (const e of this.ends.get(j.id)!) { far += len(e.t); n++; } this.size = Math.max(5, Math.min(500, n ? far / n : 20)); this.linkById = asm.links;
  }
  /** Where every piece is, given where its first part is. */
  gather(poses: Poses): Pose[] { return this.prep.pieces.map(p => { const [id] = p.items.keys(); return poses.get(id)!; }); }
  spread(at: Pose[]): Poses { const out: Poses = new Map(); this.prep.pieces.forEach((p, i) => { for (const [id, rel] of p.items) out.set(id, compose(at[i], rel)); }); return out; }
  joint(id: string) { return this.jointById.get(id); }
  /** Pieces that share joints or links, held ones aside, solved together. */
  islands(): number[][] {
    const up = this.prep.pieces.map((_, i) => i), root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i]))), free = (i: number) => this.prep.pieces[i].slot >= 0, join = (l: number[]) => { const f = l.filter(free); for (const x of f) up[root(x)] = root(f[0]); };
    for (const j of this.asm.joints) join([this.prep.of.get(j.a.item)!, this.prep.of.get(j.b.item)!]);
    for (const k of this.linkById) { const l = [k.a, k.b].flatMap(id => { const j = this.jointById.get(id); return j ? [this.prep.of.get(j.a.item)!, this.prep.of.get(j.b.item)!] : []; }); join(l); }
    const g = new Map<number, number[]>(); this.prep.pieces.forEach((_, i) => { if (free(i)) (g.get(root(i)) ?? g.set(root(i), []).get(root(i))!).push(i); }); return [...g.values()];
  }
  frames(j: Joint, at: Pose[]): [Frame, Frame, number, number] { const [ea, eb] = this.ends.get(j.id)!, a = this.prep.of.get(j.a.item)!, b = this.prep.of.get(j.b.item)!; return [world(at[a], ea), world(at[b], eb), a, b]; }
  /** Turn and distance now, with how each changes. */
  private value(j: Joint, at: Pose[], what: 'turn' | 'gap'): { v: number; ids: number[]; d: number[][] } {
    const [A, B, a, b] = this.frames(j, at);
    if (what === 'gap') { const row = this.along(A, B, A.z, at[a], at[b]); return { v: row.r, ids: [a, b], d: row.d }; }
    const t = Math.atan2(dot(B.x, A.y), dot(B.x, A.x)), near = this.turns.get(j.id) ?? 0, w = scale(A.z, 1 / this.size); return { v: near + wrap(t - near), ids: [a, b], d: [[0, 0, 0, -w[0], -w[1], -w[2]], [0, 0, 0, ...w]] };
  }
  read(j: Joint, at: Pose[]) { return { turn: this.value(j, at, 'turn').v, gap: this.value(j, at, 'gap').v }; }
  /** Distance of b from a along u, where u belongs to a. */
  private along(A: Frame, B: Frame, u: V3, pa: Pose, pb: Pose): { r: number; d: number[][] } {
    const D = sub(B.o, A.o), ra = sub(A.o, pa.t), rb = sub(B.o, pb.t), wa = sub(cross(u, D), cross(ra, u)), wb = cross(rb, u), k = 1 / this.size;
    return { r: dot(D, u), d: [[-u[0], -u[1], -u[2], wa[0] * k, wa[1] * k, wa[2] * k], [u[0], u[1], u[2], wb[0] * k, wb[1] * k, wb[2] * k]] };
  }
  jointRows(j: Joint, at: Pose[], limits = true): Row[] {
    if (j.kind === 'fixed') return []; const [A, B, a, b] = this.frames(j, at); if (a === b) return []; const S = this.size, out: Row[] = [], ids = [a, b];
    const line = (u: V3, want: number) => { const l = this.along(A, B, u, at[a], at[b]); out.push({ r: l.r - want, ids, d: l.d, joint: j.id }); };
    const lean = (e: V3, u: V3) => out.push({ r: dot(e, u) * S, ids, d: [[0, 0, 0, -u[0], -u[1], -u[2]], [0, 0, 0, u[0], u[1], u[2]]], joint: j.id });
    const tilt = (): V3 => { const c = cross(A.z, B.z), s = len(c), an = Math.atan2(s, dot(A.z, B.z)); return s > 1e-12 ? scale(c, an / s) : an > 1 ? scale(A.x, an) : [0, 0, 0]; };
    if (j.kind !== 'flat') { line(A.x, 0); line(A.y, 0); }
    if (j.kind === 'hinge' || j.kind === 'flat') line(A.z, j.gap); if (j.kind === 'ball') line(A.z, 0);
    if (j.kind === 'slider') { const c = Math.cos(j.turn), s = Math.sin(j.turn), x = add(scale(A.x, c), A.y, s), y = add(scale(A.y, c), A.x, -s), qa = fromAxes(x, y, A.z), e = logQ(qmul(fromAxes(B.x, B.y, B.z), [-qa[0], -qa[1], -qa[2], qa[3]])); lean(e, A.x); lean(e, A.y); lean(e, A.z); }
    else if (j.kind !== 'ball') { const e = tilt(); lean(e, A.x); lean(e, A.y); }
    if (!limits) return out;
    const stop = (what: 'turn' | 'gap', lo?: number, hi?: number) => { if (lo === undefined && hi === undefined) return; const v = this.value(j, at, what), k = what === 'turn' ? S : 1, over = hi !== undefined && v.v > hi ? v.v - hi : lo !== undefined && v.v < lo ? v.v - lo : 0; if (over) out.push({ r: over * k, ids, d: v.d.map(l => l.map(q => q * k)), joint: j.id }); };
    if (j.kind === 'hinge' || j.kind === 'cylinder') stop('turn', j.minTurn, j.maxTurn);
    if (j.kind === 'slider' || j.kind === 'cylinder') stop('gap', j.minGap, j.maxGap);
    if (j.kind === 'ball' && j.maxTurn !== undefined) { const e = tilt(), an = len(e); if (an > j.maxTurn) { const u = scale(e, 1 / an); out.push({ r: (an - j.maxTurn) * S, ids, d: [[0, 0, 0, -u[0], -u[1], -u[2]], [0, 0, 0, ...u]], joint: j.id }); } }
    return out;
  }
  linkRow(k: Link, at: Pose[]): Row | null {
    const ja = this.jointById.get(k.a), jb = this.jointById.get(k.b); if (!ja || !jb) return null; const a = this.value(ja, at, 'turn'), b = this.value(jb, at, k.moves), S = k.moves === 'turn' ? this.size : 1;
    return { r: (b.v - k.offset - k.ratio * a.v) * S, ids: [...b.ids, ...a.ids], d: [...b.d.map(l => l.map(q => q * S)), ...a.d.map(l => l.map(q => -q * k.ratio * S))], joint: k.b };
  }
  driveRow(v: Drive, at: Pose[]): Row | null { const j = this.jointById.get(v.joint); if (!j) return null; const now = this.value(j, at, v.what), S = v.what === 'turn' ? this.size : 1; return { r: (now.v - v.value) * S, ids: now.ids, d: now.d.map(l => l.map(q => q * S)), joint: j.id }; }
  pullRows(p: Pull, at: Pose[], w: number): Row[] {
    const n = this.prep.of.get(p.item); if (n === undefined) return []; const here = place(compose(at[n], this.prep.pieces[n].items.get(p.item)!), p.at), r = sub(here, at[n].t), k = 1 / this.size;
    return ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).map((u, i) => { const m = cross(r, u); return { r: (here[i] - p.to[i]) * w, ids: [n], d: [[u[0] * w, u[1] * w, u[2] * w, m[0] * k * w, m[1] * k * w, m[2] * k * w]] }; });
  }
}

const moved = (p: Pose, d: Float64Array, o: number, size: number): Pose => ({ t: [p.t[0] + d[o], p.t[1] + d[o + 1], p.t[2] + d[o + 2]], q: qunit(qmul(turnBy([d[o + 3] / size, d[o + 4] / size, d[o + 5] / size]), p.q) as Quat) });

/** Damped Newton steps on one island. Changes `at`. */
function relax(sys: System, isle: number[], at: Pose[], rows: (at: Pose[]) => Row[], limit: number): { miss: number; steps: number } {
  const slot = new Map(isle.map((p, i) => [p, i * 6])), n = isle.length * 6; let now = rows(at), cost = now.reduce((s, r) => s + r.r * r.r, 0), soft = 1e-7, steps = 0;
  const worst = () => now.reduce((m, r) => Math.max(m, Math.abs(r.r)), 0);
  while (steps < limit && worst() > 1e-10) {
    steps++; const H = new Float64Array(n * n), g = new Float64Array(n); let big = 1e-9;
    for (const r of now) for (let i = 0; i < r.ids.length; i++) { const a = slot.get(r.ids[i]); if (a === undefined) continue; for (let u = 0; u < 6; u++) { const x = r.d[i][u]; if (!x) continue; g[a + u] -= x * r.r; for (let k = 0; k < r.ids.length; k++) { const b = slot.get(r.ids[k]); if (b === undefined) continue; for (let v = 0; v < 6; v++) H[(a + u) * n + b + v] += x * r.d[k][v]; } } }
    for (let i = 0; i < n; i++) big = Math.max(big, H[i * n + i]);
    let better = false, small = false;
    for (let tries = 0; tries < 12 && !better; tries++) {
      const A = H.slice(), d = g.slice(); for (let i = 0; i < n; i++) A[i * n + i] += soft * big + 1e-12;
      if (!cholesky(A, d, n)) { soft = Math.max(soft * 10, 1e-9); continue; }
      let far = 0; for (const v of d) far = Math.max(far, Math.abs(v)); small = far < 1e-12;
      const next = at.slice(); for (const p of isle) next[p] = moved(at[p], d, slot.get(p)!, sys.size); const then = rows(next), c = then.reduce((s, r) => s + r.r * r.r, 0);
      if (c < cost) { better = true; if (cost - c < cost * 1e-9) small = true; for (const p of isle) at[p] = next[p]; now = then; cost = c; soft = Math.max(1e-11, soft / 8); } else soft = Math.min(1e4, soft * 6);
    }
    if (!better || small) break;
  }
  return { miss: worst(), steps };
}

/** Close enough: a hundredth of a millimetre at most, and far less in practice. */
export const GOOD = 1e-3;
const posesOf = (asm: Assembly): Poses => new Map(asm.items.map(i => [i.id, i.pose]));
const turnsOf = (asm: Assembly) => new Map(asm.joints.map(j => [j.id, j.turn]));

/** Brings every joint together from where the parts are now, moving things as little as it can. */
export function solve(asm: Assembly, opt: { drives?: Drive[]; pulls?: Pull[]; poses?: Poses; turns?: Map<string, number>; only?: Set<string> } = {}): Solved {
  const start = opt.poses ?? posesOf(asm), sys = new System(asm, start, opt.turns ?? turnsOf(asm)), at = sys.gather(start); let miss = 0, steps = 0;
  for (const isle of sys.islands()) {
    const has = new Set(isle), mine = (id: string) => has.has(sys.prep.of.get(id)!), js = asm.joints.filter(j => j.kind !== 'fixed' && (mine(j.a.item) || mine(j.b.item))), ids = new Set(js.map(j => j.id)), ls = asm.links.filter(k => ids.has(k.a) || ids.has(k.b)), ds = (opt.drives ?? []).filter(d => ids.has(d.joint)), ps = (opt.pulls ?? []).filter(p => mine(p.item));
    if (!js.length && !ps.length) continue;
    const hard = (q: Pose[]): Row[] => [...js.flatMap(j => sys.jointRows(j, q)), ...ls.flatMap(k => sys.linkRow(k, q) ?? []), ...ds.flatMap(d => sys.driveRow(d, q) ?? [])];
    if (ps.length) steps += relax(sys, isle, at, q => [...hard(q), ...ps.flatMap(p => sys.pullRows(p, q, js.length ? 0.03 : 1))], 25).steps;
    if (js.length) { const r = relax(sys, isle, at, hard, 60); miss = Math.max(miss, r.miss); steps += r.steps; }
  }
  const broken = new Set(sys.prep.clash); for (const j of asm.joints) for (const r of sys.jointRows(j, at)) if (Math.abs(r.r) > GOOD) broken.add(j.id);
  for (const k of asm.links) { const r = sys.linkRow(k, at); if (r && Math.abs(r.r) > GOOD) broken.add(k.b); }
  const values = new Map(asm.joints.map(j => [j.id, j.kind === 'fixed' ? { turn: j.turn, gap: j.gap } : sys.read(j, at)]));
  return { ok: miss <= GOOD && !broken.size, poses: sys.spread(at), values, miss, broken: [...broken], steps };
}

/** Puts a solution into the assembly. Settings (the distance of a hinge, the turn of a slider) stay as they were set. */
export function settle(asm: Assembly, s: Solved): Assembly {
  return { ...asm, items: asm.items.map(i => ({ ...i, pose: s.poses.get(i.id) ?? i.pose })), joints: asm.joints.map(j => { const v = s.values.get(j.id); return !v || j.kind === 'fixed' ? j : { ...j, turn: j.kind === 'slider' ? j.turn : v.turn, gap: j.kind === 'hinge' || j.kind === 'flat' ? j.gap : v.gap }; }) };
}

/** Moves joints to new values in small steps, so a linkage stays on the side it is on. Stops where it can go no further. */
export function drive(asm: Assembly, to: Drive[], most = Math.PI / 36): { asm: Assembly; reached: boolean; by: string[] } {
  const begin = to.map(d => { const j = asm.joints.find(q => q.id === d.joint); return j ? (d.what === 'turn' ? j.turn : j.gap) : d.value; });
  const goal = to.map(d => { const j = asm.joints.find(q => q.id === d.joint), lo = d.what === 'turn' ? j?.minTurn : j?.minGap, hi = d.what === 'turn' ? j?.maxTurn : j?.maxGap; return Math.min(hi ?? Infinity, Math.max(lo ?? -Infinity, d.value)); });
  // A linked joint must stay under half a turn in each step, or nobody could say how often it went round.
  const cap = (d: Drive) => asm.links.reduce((c, k) => (k.a === d.joint && d.what === 'turn' && k.moves === 'turn' ? Math.min(c, 1 / Math.abs(k.ratio)) : k.b === d.joint && d.what === k.moves ? Math.min(c, Math.abs(k.ratio)) : c), d.what === 'turn' ? most : 10);
  const n = Math.min(20000, Math.max(1, ...to.map((d, i) => Math.ceil(Math.abs(goal[i] - begin[i]) / Math.max(1e-6, cap(d))))));
  let now = asm, done = 0, step = 1 / n, by: string[] = [];
  for (let guard = 0; done < 1 - 1e-12 && guard < n + 60; guard++) {
    const next = Math.min(1, done + step), s = solve(now, { drives: to.map((d, i) => ({ ...d, value: begin[i] + (goal[i] - begin[i]) * next })) });
    if (s.ok && !jumped(now, s, next - done, to, begin, goal)) { now = settle(now, s); done = next; } else { by = s.broken; step /= 2; if (step < 1 / n / 64) break; }
  }
  const clipped = to.some((d, i) => Math.abs(goal[i] - d.value) > 1e-9);
  return { asm: now, reached: done >= 1 - 1e-12 && !clipped, by: clipped && !by.length ? to.map(d => d.joint) : by };
}
/** A part that swings far more than the step asked for has flipped to the other side of its loop. */
function jumped(asm: Assembly, s: Solved, part: number, to: Drive[], begin: number[], goal: number[]): boolean {
  const asked = Math.max(...to.map((d, i) => (d.what === 'turn' ? Math.abs(goal[i] - begin[i]) * part : 0)), 0), linked = new Set(asm.links.flatMap(k => [k.a, k.b]));
  return asm.joints.some(j => { if (j.kind !== 'hinge' || linked.has(j.id)) return false; const v = s.values.get(j.id); return !!v && Math.abs(v.turn - j.turn) > Math.max(0.6, asked * 12); });
}

/** How many separate ways the parts can still move. Nought means locked solid. */
export function freedom(asm: Assembly): number {
  const sys = new System(asm, posesOf(asm), turnsOf(asm)), at = sys.gather(posesOf(asm)); let free = 0;
  for (const isle of sys.islands()) {
    const slot = new Map(isle.map((p, i) => [p, i * 6])), n = isle.length * 6, has = new Set(isle), M: Float64Array[] = [];
    const push = (r: Row) => { const v = new Float64Array(n); r.ids.forEach((p, i) => { const o = slot.get(p); if (o !== undefined) for (let u = 0; u < 6; u++) v[o + u] += r.d[i][u]; }); M.push(v); };
    const js = asm.joints.filter(j => has.has(sys.prep.of.get(j.a.item)!) || has.has(sys.prep.of.get(j.b.item)!)), ids = new Set(js.map(j => j.id)); for (const j of js) for (const r of sys.jointRows(j, at, false)) push(r); for (const k of asm.links) if (ids.has(k.a) || ids.has(k.b)) { const r = sys.linkRow(k, at); if (r) push(r); }
    // Rank by taking out the largest remaining row each time.
    let rank = 0; const left = M.map(v => Math.hypot(...v)).map((l, i) => (l > 1e-12 ? M[i].map(x => x / l) : M[i]));
    for (; rank < n && left.length; rank++) { let bi = 0, bl = 0; left.forEach((v, i) => { let l = 0; for (const x of v) l += x * x; if (l > bl) { bl = l; bi = i; } }); if (bl < 1e-10) break; const [u] = left.splice(bi, 1), k = 1 / Math.sqrt(bl); for (let i = 0; i < n; i++) u[i] *= k; for (const v of left) { let s = 0; for (let i = 0; i < n; i++) s += v[i] * u[i]; for (let i = 0; i < n; i++) v[i] -= s * u[i]; } }
    free += n - rank;
  }
  return free;
}

/** Moves a part so that a point on it goes towards a place, as far as the joints let it. One solve can only tell turns apart
 *  within half a circle, so with a screw or a gear train a long pull is walked in shorter steps, for as long as `ms` allows. */
export function pullTo(asm: Assembly, item: string, at: V3, to: V3, ms = 12): Assembly {
  const spot = (a: Assembly) => place(a.items.find(i => i.id === item)!.pose, at), until = Date.now() + ms; let best = asm, here = spot(asm), d = len(sub(to, here)), step = d;
  for (let n = 0; n < 400 && d > 1e-3 && step > 1e-2; n++) {
    const s = solve(best, { pulls: [{ item, at, to: step >= d ? to : add(here, scale(sub(to, here), step / d)) }] }), next = s.ok ? settle(best, s) : best, p = spot(next), e = len(sub(to, p));
    if (d - e > Math.min(step, d) * 0.05) { best = next; here = p; d = e; step *= 1.3; } else { if (e < d - 1e-6) { best = next; here = p; d = e; } step /= 2; }
    if (Date.now() > until) break;
  }
  return best;
}
