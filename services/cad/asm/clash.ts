// Which parts run into each other, and which only touch. Boxes first, then triangles, then a test of depth: two parts
// overlap only when some point lies more than a tenth of a millimetre inside both, so a pin in its own hole is not a clash.

import { BufferAttribute, BufferGeometry, DoubleSide, Line3, Matrix4, Ray, Triangle, Vector3 } from 'three';
import { MeshBVH, ExtendedTriangle } from 'three-mesh-bvh';
import type { Body } from './types';

export interface ClashPart { id: string; def: string; matrix: number[] }
export interface Clash { a: string; b: string; /** overlap: they share space. touch: they meet without sharing any. */ how: 'overlap' | 'touch'; at: [number, number, number] }
export const DEEP = 0.1, TOUCH = 0.02;

interface Shape { geo: BufferGeometry; bvh: MeshBVH; lo: Vector3; hi: Vector3 }
function shapeOf(bodies: Body[]): Shape {
  const n = bodies.reduce((s, b) => s + b.positions.length, 0), m = bodies.reduce((s, b) => s + b.indices.length, 0), p = new Float32Array(n), t = new Uint32Array(m); let a = 0, i = 0;
  for (const b of bodies) { p.set(b.positions, a); for (let k = 0; k < b.indices.length; k++) t[i + k] = b.indices[k] + a / 3; a += b.positions.length; i += b.indices.length; }
  const geo = new BufferGeometry(); geo.setAttribute('position', new BufferAttribute(p, 3)); geo.setIndex(new BufferAttribute(t, 1)); const bvh = new MeshBVH(geo); (geo as BufferGeometry & { boundsTree?: MeshBVH }).boundsTree = bvh; geo.computeBoundingBox(); return { geo, bvh, lo: geo.boundingBox!.min, hi: geo.boundingBox!.max };
}
const WAYS = [new Vector3(0.5773, 0.5774, 0.5773), new Vector3(-0.8017, 0.2673, 0.5345), new Vector3(0.1826, -0.9129, 0.3651)].map(v => v.normalize());
/** Inside when a ray leaves the surface more often than it enters: right for parts drawn as several solids too. */
function leaves(hits: Array<{ distance: number; face?: { normal: Vector3 } | null }>, d: Vector3): boolean { let w = 0; const seen: Array<[number, number]> = []; for (const h of hits) { const s = Math.sign(h.face ? h.face.normal.dot(d) : 0); if (seen.some(q => Math.abs(q[0] - h.distance) < 1e-6 && q[1] === s)) continue; seen.push([h.distance, s]); w += s; } return w > 0; }
/** Two of three rays agree, so one that grazes an edge does no harm. */
function within(s: Shape, p: Vector3): boolean { if (p.x < s.lo.x || p.y < s.lo.y || p.z < s.lo.z || p.x > s.hi.x || p.y > s.hi.y || p.z > s.hi.z) return false; let yes = 0; const ray = new Ray(p); for (const d of WAYS) { ray.direction.copy(d); if (leaves(s.bvh.raycast(ray, DoubleSide), d)) yes++; } return yes >= 2; }

/** At least that deep: nothing of the surface comes nearer. */
const clear = (s: Shape, p: Vector3) => (s.bvh.closestPointToPoint(p)?.distance ?? Infinity) >= DEEP * 0.9;

/** Compares every pair whose boxes meet. `tick` gets 0 to 1; return false from it to stop. */
export function findClashes(shapes: Map<string, Body[]>, parts: ClashPart[], tick?: (f: number) => boolean | void): Clash[] {
  const made = new Map<string, Shape>(), get = (d: string) => made.get(d) ?? made.set(d, shapeOf(shapes.get(d) ?? [])).get(d)!, out: Clash[] = [];
  const all = parts.filter(p => (shapes.get(p.def) ?? []).some(b => b.indices.length)).map(p => { const s = get(p.def), m = new Matrix4().fromArray(p.matrix), box = s.geo.boundingBox!.clone().applyMatrix4(m).expandByScalar(TOUCH); return { p, s, m, inv: m.clone().invert(), box }; }).sort((a, b) => a.box.min.x - b.box.min.x);
  for (let i = 0; i < all.length; i++) {
    if (tick && tick(i / all.length) === false) return out;
    for (let k = i + 1; k < all.length && all[k].box.min.x <= all[i].box.max.x; k++) {
      let [A, B] = [all[i], all[k]]; if (!A.box.intersectsBox(B.box)) continue; if (A.s.geo.index!.count < B.s.geo.index!.count) [A, B] = [B, A];
      const toA = A.inv.clone().multiply(B.m), toB = toA.clone().invert(), cuts: Array<{ m: Vector3; n: Vector3 }> = [], line = new Line3(); let met = false;
      const deep = (p: Vector3) => { const q = p.clone().applyMatrix4(toB); return within(A.s, p) && within(B.s, q) && clear(A.s, p) && clear(B.s, q); }; let hit: Vector3 | null = null, tested = 0;
      A.s.bvh.bvhcast(B.s.bvh, toA, { intersectsTriangles(t1: ExtendedTriangle, t2: ExtendedTriangle) {
        if (!(t1.intersectsTriangle as (t: ExtendedTriangle, l: Line3, quiet: boolean) => boolean).call(t1, t2, line, true)) return false; met = true; const na = t1.getNormal(new Vector3()), nb = t2.getNormal(new Vector3()), way = 1 + na.dot(nb), sum = na.add(nb); if (way < 0.005 || line.distance() < 1e-6) return false;
        cuts.push({ m: line.getCenter(new Vector3()), n: sum.divideScalar(way) }); if (tested < 24) { tested++; const c = cuts[cuts.length - 1], q = c.m.clone().addScaledVector(c.n, -DEEP); if (deep(q)) { hit = q; return true; } } return cuts.length > 4000;
      } } as never);
      // Spread the rest of the tests over everything that crossed.
      for (let c = 0, jump = Math.max(1, Math.floor(cuts.length / 60)); c < cuts.length && !hit; c += jump) { const q = cuts[c].m.clone().addScaledVector(cuts[c].n, -DEEP); if (deep(q)) hit = q; }
      // One may sit wholly inside the other without any surface crossing.
      for (const [S, other, to] of [[B.s, A.s, toA], [A.s, B.s, toB]] as const) { const pos = S.geo.attributes.position, idx = S.geo.index!, n = idx.count / 3, t = new Triangle(), nor = new Vector3(); for (let c = 0; c < Math.min(12, n) && !hit; c++) { const f = Math.floor((c + 0.5) * n / Math.min(12, n)); t.setFromAttributeAndIndices(pos, idx.getX(f * 3), idx.getX(f * 3 + 1), idx.getX(f * 3 + 2)); t.getNormal(nor); const q = t.getMidpoint(new Vector3()).addScaledVector(nor, -DEEP); const o = q.clone().applyMatrix4(to); if (within(S, q) && within(other, o) && clear(other, o)) hit = S === B.s ? q.applyMatrix4(toA) : q; } }
      let at: Vector3 | null = hit; if (!hit) { const near = { point: new Vector3(), distance: Infinity, faceIndex: 0 }; if (met && cuts.length) at = cuts[0].m; else { const r = A.s.bvh.closestPointToGeometry(B.s.geo, toA, near as never, undefined, 1e-4, TOUCH); if (r && near.distance <= TOUCH) at = near.point; } }
      if (at) { const w = (at as Vector3).clone().applyMatrix4(A.m); out.push({ a: all[i].p.id, b: all[k].p.id, how: hit ? 'overlap' : 'touch', at: [w.x, w.y, w.z] }); }
    }
  }
  tick?.(1); return out;
}
