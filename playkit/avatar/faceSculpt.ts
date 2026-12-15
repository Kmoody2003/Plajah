/**
 * faceSculpt.ts — ZBrush-style brushes on the avatar's own face, written into its "likeness" blend shape.
 *
 * The body's topology never changes: every brush moves existing face vertices, and the result is one relative blend
 * shape (the same one the look fitter writes), so blinks, talking and all 52 ARKit expressions still work on top of
 * whatever is sculpted. The stored form is the likeness format: body vertex ids + int8 deltas in 0.25 mm units
 * (±3.2 cm per axis).
 *
 * While a stroke is live the offsets go straight into the base position buffer (a cheap upload); when the stroke ends
 * they are folded into the blend shape once (rebuilding the morph texture is too slow to do per stamp).
 *
 * Brushes (the Argilla set, services/argilla/brushes.ts, applied to a fixed mesh):
 *   move     drag the face across the screen (weights fixed at the start of the stroke)
 *   clay     build up / dig in along the surface (Alt inverts)
 *   inflate  swell / shrink each vertex along its own normal
 *   smooth   relax the sculpted offsets (also: hold Shift with any brush)
 *   pinch    draw the surface toward the stroke (sharpen a jawline, a lip edge)
 *   flatten  plane the offsets toward the brush's average
 * Symmetry mirrors every stamp across the face's centre line (on by default).
 */
import * as THREE from 'three';
import { REGION, type BodyMap } from './wardrobe/bodyMap';

export type FaceBrush = 'move' | 'clay' | 'inflate' | 'smooth' | 'pinch' | 'flatten';
export const FACE_BRUSHES: Array<{ id: FaceBrush; label: string; hint: string; key: string }> = [
  { id: 'move', label: 'Move', hint: 'Drag features into place', key: 'G' },
  { id: 'clay', label: 'Build', hint: 'Build up form. Alt digs in.', key: 'C' },
  { id: 'inflate', label: 'Inflate', hint: 'Swell the surface. Alt shrinks.', key: 'I' },
  { id: 'smooth', label: 'Smooth', hint: 'Relax your changes. Hold Shift with any brush.', key: 'S' },
  { id: 'pinch', label: 'Pinch', hint: 'Sharpen toward the stroke', key: 'P' },
  { id: 'flatten', label: 'Flatten', hint: 'Plane down bumps', key: 'F' },
];

export interface Likeness { v: number[]; d: string; eye?: { L: [number, number, number]; R: [number, number, number] } }
const UNIT = 0.00025, LIM = 127 * UNIT;

export function decodeLikeness(l: Likeness | null | undefined, count: number): Float32Array {
  const out = new Float32Array(count * 3);
  if (!l) return out;
  const bin = atob(l.d);
  l.v.forEach((vi, k) => { for (let c = 0; c < 3; c++) { let b = bin.charCodeAt(k * 3 + c); if (b > 127) b -= 256; out[vi * 3 + c] = b * UNIT; } });
  return out;
}
export function encodeLikeness(delta: Float32Array): Likeness | null {
  const v: number[] = []; let s = '';
  for (let i = 0; i < delta.length / 3; i++) {
    const q = [0, 1, 2].map((c) => Math.max(-127, Math.min(127, Math.round(delta[i * 3 + c] / UNIT))));
    if (q.every((c) => c === 0)) continue;
    v.push(i); for (const c of q) s += String.fromCharCode((c + 256) % 256);
  }
  return v.length ? { v, d: btoa(s) } : null;
}

export interface StrokeHit { point: THREE.Vector3; normal: THREE.Vector3 }
export interface BrushSettings { brush: FaceBrush; radius: number; strength: number; symmetry: boolean }

export class FaceSculpt {
  /** sculpted offsets, body-local, per body vertex (only the head's are ever non-zero) */
  delta: Float32Array;
  private committed: Float32Array;
  private readonly cand: Int32Array;              // head vertices (canonical: one per welded point)
  private readonly canon: Int32Array;             // vertex -> canonical vertex (UV seams share a point)
  private readonly groups: Map<number, number[]>; // canonical -> all its copies
  private readonly nbr: Map<number, number[]>;    // canonical neighbours
  private readonly posW: Float32Array;            // posed world position of each candidate (index into cand)
  private readonly nrmL: Float32Array;            // rest normal, body-local
  private readonly slot: Int32Array;              // canonical vertex -> index in cand (-1)
  private readonly origPos: Float32Array;
  private readonly tris: Int32Array;              // head triangles (canonical-free, raw vertex ids)
  private undoStack: Float32Array[] = [];
  private redoStack: Float32Array[] = [];
  private grab: { idx: number[]; w: number[]; from: THREE.Vector3 } | null = null;
  private live = false;

  constructor(private readonly body: THREE.SkinnedMesh, private readonly map: BodyMap, start: Likeness | null | undefined,
              private readonly commit: (l: Likeness | null) => void) {
    const n = map.count, H = map.head;
    this.delta = decodeLikeness(start, n);
    this.committed = this.delta.slice();
    const pos = map.pos;
    // weld seam copies
    const key = (i: number) => `${Math.round(pos[i * 3] * 2e4)},${Math.round(pos[i * 3 + 1] * 2e4)},${Math.round(pos[i * 3 + 2] * 2e4)}`;
    const first = new Map<string, number>();
    this.canon = new Int32Array(n);
    this.groups = new Map();
    const inHead = (i: number) => pos[i * 3 + 1] > H.chinY - 0.07 && map.region[i] !== REGION.teeth && map.region[i] !== REGION.tongue;
    const cand: number[] = [];
    for (let i = 0; i < n; i++) {
      const k = key(i); const f = first.get(k);
      if (f === undefined) { first.set(k, i); this.canon[i] = i; if (inHead(i)) { cand.push(i); this.groups.set(i, [i]); } }
      else { this.canon[i] = f; this.groups.get(f)?.push(i); }
    }
    this.cand = Int32Array.from(cand);
    this.slot = new Int32Array(n).fill(-1);
    cand.forEach((c, k) => (this.slot[c] = k));
    // neighbours + head triangles
    this.nbr = new Map(cand.map((c) => [c, [] as number[]]));
    const idx = map.index, tris: number[] = [];
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const ca = this.canon[a], cb = this.canon[b], cc = this.canon[c];
      if (this.slot[ca] < 0 || this.slot[cb] < 0 || this.slot[cc] < 0) continue;
      tris.push(a, b, c);
      for (const [p, q] of [[ca, cb], [cb, cc], [cc, ca]]) { const l = this.nbr.get(p)!; if (!l.includes(q)) l.push(q); const m = this.nbr.get(q)!; if (!m.includes(p)) m.push(p); }
    }
    this.tris = Int32Array.from(tris);
    this.nrmL = new Float32Array(cand.length * 3);
    cand.forEach((c, k) => { for (let j = 0; j < 3; j++) this.nrmL[k * 3 + j] = map.normal[c * 3 + j]; });
    this.posW = new Float32Array(cand.length * 3);
    this.origPos = (body.geometry.getAttribute('position').array as Float32Array).slice();
    this.refreshPosed();
  }

  /** posed world positions of the head (call after the body shape or pose changes) */
  refreshPosed(): void {
    this.body.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    for (let k = 0; k < this.cand.length; k++) {
      (this.body as any).getVertexPosition(this.cand[k], p); this.body.localToWorld(p);
      this.posW[k * 3] = p.x; this.posW[k * 3 + 1] = p.y; this.posW[k * 3 + 2] = p.z;
    }
  }

  /** the face under a ray (head triangles only), with its normal */
  pick(ray: THREE.Ray): StrokeHit | null {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), hit = new THREE.Vector3();
    let best = Infinity, out: StrokeHit | null = null;
    const P = (v: number, o: THREE.Vector3) => { const k = this.slot[this.canon[v]]; return o.set(this.posW[k * 3], this.posW[k * 3 + 1], this.posW[k * 3 + 2]); };
    for (let t = 0; t < this.tris.length; t += 3) {
      P(this.tris[t], a); P(this.tris[t + 1], b); P(this.tris[t + 2], c);
      if (!ray.intersectTriangle(a, b, c, true, hit)) continue;
      const d = hit.distanceToSquared(ray.origin);
      if (d < best) { best = d; out = { point: hit.clone(), normal: new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize() }; }
    }
    return out;
  }

  // ── strokes ──
  begin(): void {
    this.undoStack.push(this.delta.slice()); if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack = [];
    this.live = true; this.grab = null;
  }
  /** one stamp at a hit; for move, `drag` is the world-space pointer movement since the last call */
  stamp(hit: StrokeHit, s: BrushSettings, invert = false, drag?: THREE.Vector3): void {
    const toLocal = new THREE.Matrix3().setFromMatrix4(this.body.matrixWorld).invert();
    const once = (centre: THREE.Vector3, normal: THREE.Vector3, mirrored: boolean) => {
      const r2 = s.radius * s.radius, aff: Array<[number, number]> = [];
      for (let k = 0; k < this.cand.length; k++) {
        const d2 = (this.posW[k * 3] - centre.x) ** 2 + (this.posW[k * 3 + 1] - centre.y) ** 2 + (this.posW[k * 3 + 2] - centre.z) ** 2;
        if (d2 < r2) { const f = 1 - d2 / r2; aff.push([k, f * f]); }
      }
      if (!aff.length) return;
      const str = s.strength;
      if (s.brush === 'move') {
        if (!drag) return;
        const dl = drag.clone().applyMatrix3(toLocal); if (mirrored) dl.x = -dl.x;
        for (const [k, w] of this.grabWeights(aff, mirrored)) this.add(this.cand[k], dl.x * w, dl.y * w, dl.z * w);
        return;
      }
      if (s.brush === 'smooth') {
        for (const [k, w] of aff) {
          const c = this.cand[k], nb = this.nbr.get(c)!; if (!nb.length) continue;
          const m = [0, 0, 0]; for (const q of nb) for (let j = 0; j < 3; j++) m[j] += this.delta[q * 3 + j] / nb.length;
          const t = w * (0.3 + 0.5 * str);
          this.add(c, (m[0] - this.delta[c * 3]) * t, (m[1] - this.delta[c * 3 + 1]) * t, (m[2] - this.delta[c * 3 + 2]) * t);
        }
        return;
      }
      if (s.brush === 'flatten') {
        const m = [0, 0, 0]; let ws = 0; for (const [k, w] of aff) { for (let j = 0; j < 3; j++) m[j] += this.delta[this.cand[k] * 3 + j] * w; ws += w; }
        for (let j = 0; j < 3; j++) m[j] /= ws;
        for (const [k, w] of aff) { const c = this.cand[k], t = w * 0.3 * str; this.add(c, (m[0] - this.delta[c * 3]) * t, (m[1] - this.delta[c * 3 + 1]) * t, (m[2] - this.delta[c * 3 + 2]) * t); }
        return;
      }
      const step = s.radius * 0.035 * str * (invert ? -1 : 1);
      const nl = normal.clone().applyMatrix3(toLocal).normalize();   // the mirror stamp already gets the mirrored normal
      for (const [k, w] of aff) {
        const c = this.cand[k];
        if (s.brush === 'clay') this.add(c, nl.x * step * w, nl.y * step * w, nl.z * step * w);
        else if (s.brush === 'inflate') this.add(c, this.nrmL[k * 3] * step * w, this.nrmL[k * 3 + 1] * step * w, this.nrmL[k * 3 + 2] * step * w);
        else if (s.brush === 'pinch') {
          const v = new THREE.Vector3(centre.x - this.posW[k * 3], centre.y - this.posW[k * 3 + 1], centre.z - this.posW[k * 3 + 2]);
          v.addScaledVector(normal, -v.dot(normal)).multiplyScalar(0.08 * str * w * (invert ? -1 : 1)).applyMatrix3(toLocal);
          this.add(c, v.x, v.y, v.z);
        }
      }
    };
    once(hit.point, hit.normal, false);
    // the mirror stamp: across the body's centre plane (x = 0 in body space)
    if (s.symmetry) {
      const inv = this.body.matrixWorld.clone().invert();
      const pl = hit.point.clone().applyMatrix4(inv);
      if (Math.abs(pl.x) > s.radius * 0.25 || s.brush === 'move') {
        pl.x = -pl.x; const pm = pl.applyMatrix4(this.body.matrixWorld);
        const nm = hit.normal.clone().applyMatrix3(toLocal); nm.x = -nm.x; nm.applyMatrix3(new THREE.Matrix3().setFromMatrix4(this.body.matrixWorld)).normalize();
        once(pm, nm, true);
      }
    }
    this.preview();
  }
  private grabWeights(aff: Array<[number, number]>, mirrored: boolean): Array<[number, number]> {
    // move keeps the vertices it picked up at the start of the stroke (or the surface would slide out from under it)
    const key = mirrored ? 1 : 0;
    this.grabs[key] ??= aff;
    return this.grabs[key]!;
  }
  private grabs: Array<Array<[number, number]> | undefined> = [];
  private add(c: number, x: number, y: number, z: number) {
    const k = this.slot[c]; if (k < 0) return;
    const d = this.delta;
    const nx = Math.max(-LIM, Math.min(LIM, d[c * 3] + x)), ny = Math.max(-LIM, Math.min(LIM, d[c * 3 + 1] + y)), nz = Math.max(-LIM, Math.min(LIM, d[c * 3 + 2] + z));
    const m = new THREE.Vector3(nx - d[c * 3], ny - d[c * 3 + 1], nz - d[c * 3 + 2]);
    for (const g of this.groups.get(c) ?? [c]) { d[g * 3] = nx; d[g * 3 + 1] = ny; d[g * 3 + 2] = nz; }
    // keep the hit-test surface in step (rest pose: body-local offsets map through the body's world matrix)
    m.applyMatrix3(new THREE.Matrix3().setFromMatrix4(this.body.matrixWorld));
    this.posW[k * 3] += m.x; this.posW[k * 3 + 1] += m.y; this.posW[k * 3 + 2] += m.z;
  }
  /** live: the not-yet-committed offsets ride on the base positions */
  private preview() {
    const attr = this.body.geometry.getAttribute('position') as THREE.BufferAttribute, a = attr.array as Float32Array;
    for (const c of this.cand) for (const g of this.groups.get(c) ?? [c]) for (let j = 0; j < 3; j++) a[g * 3 + j] = this.origPos[g * 3 + j] + this.delta[g * 3 + j] - this.committed[g * 3 + j];
    attr.needsUpdate = true;
  }
  end(): void {
    if (!this.live) return;
    this.live = false; this.grabs = [];
    this.flush();
  }
  private flush() {
    const attr = this.body.geometry.getAttribute('position') as THREE.BufferAttribute;
    (attr.array as Float32Array).set(this.origPos); attr.needsUpdate = true;
    this.committed = this.delta.slice();
    this.commit(encodeLikeness(this.delta));
    this.refreshPosed();
  }

  // ── history ──
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  undo(): void { const p = this.undoStack.pop(); if (!p) return; this.redoStack.push(this.delta); this.delta = p; this.flush(); }
  redo(): void { const p = this.redoStack.pop(); if (!p) return; this.undoStack.push(this.delta); this.delta = p; this.flush(); }
  /** replace everything (Match to photo, a look's face, reset); undoable */
  set(next: Float32Array | null): void { this.undoStack.push(this.delta); this.redoStack = []; this.delta = next ? next.slice() : new Float32Array(this.delta.length); this.flush(); }
  /** replace the offsets without a history step (live previews such as Match's passes) */
  apply(next: Float32Array): void { this.delta = next.slice(); this.flush(); }
  /** body vertices this sculpt may move (the head), for fitters */
  get headVertices(): Int32Array { return this.cand; }
}
