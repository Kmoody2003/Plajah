/**
 * Long things that go all round a map (fences, barriers, rails, road studs) are one draw each, which is right for a slow processor, but then every piece of
 * them is sent through the graphics chip each frame, however far off: 3.6 million triangles a frame in Apex on a Quest 3S, most of them kilometres away.
 *
 * Here such a mesh stays one draw and holds only the pieces near the camera. It is sorted into squares once; when the camera has moved a little, the pieces
 * of the squares in reach are put together anew. How far a piece reaches follows from its size: it goes when it is too small to make out.
 *
 * The mesh itself is left as it is: a stand-in hangs under it and is drawn in its place, so hiding it, asking for its shape or changing its material still
 * works. Turned off (`on` false: a map seen from above) the mesh draws itself again.
 */
import * as THREE from 'three';

export interface NearOnlyOptions {
  /** false: everything is drawn as it was made */
  on: () => boolean;
  /** side of a square, metres */
  cell?: number;
  /** a piece goes when its radius over its distance falls under this */
  tiny?: number;
  /** a merged mesh: metres of reach for each metre a square of it is tall, and the least and most it may be */
  perTall?: number; least?: number; most?: number;
  /** no single piece is drawn past this, metres */
  pieceMost?: number;
  /** a thin piece (a post, a rail) goes when its width over its distance falls under this: a sixth of a pixel in a headset */
  thin?: number;
  /** below this many triangles a mesh is not worth the trouble */
  triangles?: number;
}

/** squares of a merged mesh: `order` holds the corners of its triangles square by square, `from[i]..from[i+1]` is square i, `box` its min and max */
export interface Squares { order: Uint32Array; from: Uint32Array; box: Float32Array }

type Points = { getX(i: number): number; getY(i: number): number; getZ(i: number): number; count: number };
/** sorts a merged mesh's triangles into squares seen from above, by the middle of each triangle. In steps: a long mesh takes a headset a fifth of a second */
export function* sortSquares(index: ArrayLike<number> | null, pos: Points, place: THREE.Matrix4, cell: number): Generator<void, Squares> {
  const corners = index ? index.length : pos.count, n = Math.floor(corners / 3), ids = new Int32Array(n), seen = new Map<number, number>(), boxes: number[] = [], sizes: number[] = [], e = Float64Array.from(place.elements);
  for (let t = 0; t < n; t++) {
    if (t % 1500 === 1499) yield;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let c = 0; c < 3; c++) {
      const i = index ? index[t * 3 + c] : t * 3 + c, px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i), x = e[0] * px + e[4] * py + e[8] * pz + e[12], y = e[1] * px + e[5] * py + e[9] * pz + e[13], z = e[2] * px + e[6] * py + e[10] * pz + e[14];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const key = (Math.floor((x0 + x1) / 2 / cell) + 32768) * 65536 + Math.floor((z0 + z1) / 2 / cell) + 32768; let s = seen.get(key);
    if (s === undefined) { s = sizes.length; seen.set(key, s); sizes.push(0); boxes.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity); }
    ids[t] = s; sizes[s]++; const o = s * 6;
    if (x0 < boxes[o]) boxes[o] = x0; if (y0 < boxes[o + 1]) boxes[o + 1] = y0; if (z0 < boxes[o + 2]) boxes[o + 2] = z0; if (x1 > boxes[o + 3]) boxes[o + 3] = x1; if (y1 > boxes[o + 4]) boxes[o + 4] = y1; if (z1 > boxes[o + 5]) boxes[o + 5] = z1;
  }
  const from = new Uint32Array(sizes.length + 1); for (let s = 0; s < sizes.length; s++) from[s + 1] = from[s] + sizes[s] * 3;
  const next = from.slice(), order = new Uint32Array(n * 3);
  for (let t = 0; t < n; t++) { if (t % 8000 === 7999) yield; const o = next[ids[t]]; next[ids[t]] += 3; for (let c = 0; c < 3; c++) order[o + c] = index ? index[t * 3 + c] : t * 3 + c; }
  return { order, from, box: Float32Array.from(boxes) };
}
export function squaresOf(index: ArrayLike<number> | null, pos: Points, place: THREE.Matrix4, cell: number): Squares { const g = sortSquares(index, pos, place, cell); for (;;) { const r = g.next(); if (r.done) return r.value; } }

/** metres from a point to a square's box */
const boxDistance = (b: Float32Array, i: number, p: THREE.Vector3): number => Math.hypot(Math.max(b[i] - p.x, 0, p.x - b[i + 3]), Math.max(b[i + 1] - p.y, 0, p.y - b[i + 4]), Math.max(b[i + 2] - p.z, 0, p.z - b[i + 5]));

interface Held { /** where it stood when it was sorted */ place: THREE.Matrix4; mesh: THREE.Mesh; stand: THREE.Mesh; at: THREE.Vector3; fresh: boolean; mask: number; full: number; /** what the sorting holds on to */ bytes: number; /** how often its pieces were found moved */ moves: number; fill(p: THREE.Vector3, margin: number): void; stale(): boolean }

export class NearOnly {
  private readonly held: Held[] = []; private readonly wait: THREE.Mesh[] = []; private readonly known = new WeakSet<THREE.Mesh>(); private shown = false;
  private readonly o: Required<NearOnlyOptions>;
  enabled = true;
  constructor(o: NearOnlyOptions) { this.o = { cell: 96, tiny: 0.003, perTall: 200, least: 700, most: 2000, pieceMost: 900, thin: 0.00025, triangles: 8000, ...o }; }

  /** taken in, or about to be */
  has(m: THREE.Mesh): boolean { return this.known.has(m); }
  /** triangles as made, and as drawn now */
  get stats(): { mb: number; meshes: number; waiting: number; full: number; now: number } {
    let full = 0, now = 0; for (const h of this.held) { full += h.full; const s = h.stand as THREE.InstancedMesh, g = s.geometry; now += s.isInstancedMesh ? (g.index ? g.index.count : g.attributes.position.count) / 3 * s.count : g.drawRange.count / 3; }
    return { mb: Math.round(this.held.reduce((a, h) => a + h.bytes, 0) / 1e6), meshes: this.held.length, waiting: this.wait.length + (this.job ? 1 : 0), full: Math.round(full), now: Math.round(now) };
  }

  /** every mesh under `root` that shows now and is large, long and stands still (another course's fences wait until they show: sorting costs memory). Cheap to call again: what is known is passed over. */
  add(root: THREE.Object3D, leave: (m: THREE.Mesh) => boolean = () => false): void {
    const n = this.wait.length, size = (m: THREE.Mesh): number => (m.geometry.index ?? m.geometry.attributes.position).count * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1);
    root.traverseVisible((x) => { const m = x as THREE.Mesh; if (m.isMesh && !this.known.has(m) && this.fits(m) && !leave(m)) { this.known.add(m); this.wait.push(m); } });
    if (this.wait.length > n) this.wait.sort((a, b) => size(b) - size(a));                                // the dearest first
  }
  private fits(m: THREE.Mesh): boolean {
    const g = m.geometry, p = g?.attributes.position, i = m as THREE.InstancedMesh, own = (k: string): boolean => Object.prototype.hasOwnProperty.call(m, k);
    if (!p || Array.isArray(m.material) || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.BatchedMesh).isBatchedMesh || own('onBeforeRender') || own('onAfterRender') || m.userData.nearOnly || m.morphTargetInfluences?.length) return false;
    if ((g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry || Object.values(g.attributes).some((a) => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute)) return false;
    if ((p as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || !p.array?.length || (g.index && !g.index.array?.length) || (i.isInstancedMesh && !i.instanceMatrix.array?.length)) return false;       // its numbers were let go once the chip had them
    if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity || (i.isInstancedMesh && (i.morphTexture || i.count < 64))) return false;
    if ((g.index ? g.index.count : p.count) / 3 * (i.isInstancedMesh ? i.count : 1) < this.o.triangles) return false;
    if (!i.isInstancedMesh) { if (!g.boundingSphere) g.computeBoundingSphere(); if (g.boundingSphere!.radius < 600) return false; }
    return true;
  }

  private *hold(mesh: THREE.Mesh): Generator<void, Held> {
    const i = mesh as THREE.InstancedMesh, h = i.isInstancedMesh ? yield* this.pieces(i) : yield* this.merged(mesh), s = h.stand;
    s.name = mesh.name; s.castShadow = mesh.castShadow; s.receiveShadow = mesh.receiveShadow; s.renderOrder = mesh.renderOrder; s.customDepthMaterial = mesh.customDepthMaterial; s.customDistanceMaterial = mesh.customDistanceMaterial;
    s.matrixAutoUpdate = false; s.userData.nearOnly = true; s.raycast = () => undefined; s.layers.mask = 0; mesh.add(s); return h;
  }

  /** many copies of one shape */
  private *pieces(m: THREE.InstancedMesh): Generator<void, Held> {
    const { tiny, pieceMost, thin } = this.o, g = m.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); const ball = g.boundingSphere!, one = new THREE.Matrix4(), c = new THREE.Vector3();
    if (!g.boundingBox) g.computeBoundingBox(); const size = g.boundingBox!.getSize(new THREE.Vector3()), across = (e: number[], a: number, by: number): number => Math.hypot(e[a], e[a + 1], e[a + 2]) * by;
    const n = m.instanceMatrix.count, spots = new Float32Array(n * 4); let made = -1, colour = m.instanceColor?.version ?? 0, count = -1;
    const read = function* (): Generator<void, void> { for (let k = 0; k < m.count; k++) { if (k % 2000 === 1999) yield; one.fromArray(m.instanceMatrix.array, k * 16).premultiply(m.matrixWorld); c.copy(ball.center).applyMatrix4(one); spots[k * 4] = c.x; spots[k * 4 + 1] = c.y; spots[k * 4 + 2] = c.z; const e = one.elements, x = across(e, 0, size.x), y = across(e, 4, size.y), z = across(e, 8, size.z), wide = x + y + z - Math.max(x, y, z) - Math.min(x, y, z); spots[k * 4 + 3] = Math.min(pieceMost, ball.radius * one.getMaxScaleOnAxis() / tiny, Math.max(250, wide / thin)); } if (made >= 0) h.moves++; made = m.instanceMatrix.version; count = m.count; };
    yield* read();
    const stand = new THREE.InstancedMesh(g, m.material, 1); stand.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16);
    stand.userData.staticInstances = true; // Instances are fixed world geometry merely repacked by distance: share shaders & upload strictly on needsUpdate!
    if (m.instanceColor) { stand.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * m.instanceColor.itemSize), m.instanceColor.itemSize); }
    stand.frustumCulled = false; stand.count = 0;
    const h: Held = { place: m.matrixWorld.clone(), mesh: m, stand, at: new THREE.Vector3(), fresh: false, mask: m.layers.mask, moves: 0, bytes: n * (80 + (m.instanceColor ? 12 : 0)), full: (g.index ? g.index.count : g.attributes.position.count) / 3 * m.count,
      stale: () => m.instanceMatrix.version !== made || m.count !== count || (m.instanceColor?.version ?? 0) !== colour,
      fill: (p, margin) => {
        if (m.instanceMatrix.version !== made || m.count !== count) for (const _ of read()) void _; colour = m.instanceColor?.version ?? 0;
        const src = m.instanceMatrix.array as Float32Array, to = stand.instanceMatrix.array as Float32Array, cs = m.instanceColor?.array, ct = stand.instanceColor?.array as Float32Array | undefined, w = m.instanceColor?.itemSize ?? 0; let q = 0;
        for (let k = 0; k < count; k++) {
          const j = k * 4, x = spots[j] - p.x, y = spots[j + 1] - p.y, z = spots[j + 2] - p.z, r = spots[j + 3] + margin; if (x * x + y * y + z * z > r * r) continue;
          for (let e = 0; e < 16; e++) to[q * 16 + e] = src[k * 16 + e]; if (cs && ct) for (let e = 0; e < w; e++) ct[q * w + e] = cs[k * w + e]; q++;
        }
        stand.count = q; stand.visible = q > 0; const im = stand.instanceMatrix; im.clearUpdateRanges(); im.addUpdateRange(0, q * 16); if (!q) return; im.needsUpdate = true;         // (an empty range would send all of it)
        if (stand.instanceColor) { stand.instanceColor.clearUpdateRanges(); stand.instanceColor.addUpdateRange(0, q * w); stand.instanceColor.needsUpdate = true; }
      } };
    return h;
  }

  /** one long shape */
  private *merged(m: THREE.Mesh): Generator<void, Held> {
    const { cell, perTall, least, most } = this.o, g = m.geometry, sq = yield* sortSquares(g.index?.array ?? null, g.attributes.position, m.matrixWorld, cell), near = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(g.attributes)) near.setAttribute(k, a);                         // the points are shared, only the list of triangles is its own
    const listLen = (sq.order.length + 1) & ~1;
    const list = g.attributes.position.count > 65535 ? new Uint32Array(sq.order.length) : new Uint16Array(listLen), index = new THREE.BufferAttribute(list, 1); near.setIndex(index); near.boundingSphere = g.boundingSphere!.clone(); near.setDrawRange(0, 0);
    const stand = new THREE.Mesh(near, m.material), n = sq.from.length - 1, reach = new Float32Array(n); for (let s = 0; s < n; s++) reach[s] = Math.min(most, Math.max(least, (sq.box[s * 6 + 4] - sq.box[s * 6 + 1]) * perTall));
    stand.frustumCulled = false; let shape = (g.attributes.position as THREE.BufferAttribute).version;
    return { place: m.matrixWorld.clone(), mesh: m, stand, at: new THREE.Vector3(), fresh: false, mask: m.layers.mask, moves: 0, bytes: sq.order.byteLength + list.byteLength, full: sq.order.length / 3,
      stale: () => (g.attributes.position as THREE.BufferAttribute).version !== shape,
      fill: (p, margin) => {
        shape = (g.attributes.position as THREE.BufferAttribute).version; let q = 0;
        for (let s = 0; s < n; s++) if (boxDistance(sq.box, s * 6, p) < reach[s] + margin) { list.set(sq.order.subarray(sq.from[s], sq.from[s + 1]), q); q += sq.from[s + 1] - sq.from[s]; }
        const qUpload = list instanceof Uint16Array ? Math.min(list.length, (q + 1) & ~1) : q;
        near.setDrawRange(0, q); stand.visible = q > 0; index.clearUpdateRanges(); index.addUpdateRange(0, qUpload); if (q) index.needsUpdate = true;
      } };
  }

  /** takes meshes in, for about `ms` milliseconds: any time after they stand where they belong, the menu before a race best of all */
  prepare(ms: number): void {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      if (!this.job) { const m = this.wait.shift(); if (!m) return; if (!m.parent) continue; m.updateWorldMatrix(true, false); this.job = this.hold(m); }
      const r = this.job.next(); if (r.done) { this.job = null; this.held.push(r.value); }
    }
  }
  private job: Generator<void, Held> | null = null;

  /** once a frame, before drawing */
  update(camera: THREE.Vector3, step = 60): void {
    const on = this.enabled && this.o.on();
    if (on !== this.shown) { this.shown = on; for (const h of this.held) this.swap(h, on && h.fresh); }
    if (!on) return;
    // the one that has fallen behind most, one a frame; never further than its margin allows
    let due: Held | null = null, far = step * step * 0.25;
    for (let i = this.held.length - 1; i >= 0; i--) {                                                    // taken away, or put somewhere else since: sorted again once, and left as it is if it goes on moving
      const h = this.held[i], m = h.mesh; if (m.parent && h.place.equals(m.matrixWorld)) continue; this.release(h); if (m.parent && !this.moved.has(m)) { this.moved.add(m); this.wait.push(m); }
    }
    for (const h of this.held) { const d = !h.fresh || h.stale() ? Infinity : h.at.distanceToSquared(camera); if (d > step * step * 4 && d !== Infinity) this.refresh(h, camera, step); else if (d > far) { far = d; due = h; } if (h.stand.material !== h.mesh.material) h.stand.material = h.mesh.material; }
    if (due) { this.refresh(due, camera, step); if (due.moves > 6) this.release(due); }   // its pieces move about (traffic): not for this
  }
  private readonly moved = new WeakSet<THREE.Mesh>();
  private release(h: Held): void { this.swap(h, false); h.stand.removeFromParent(); const s = h.stand as THREE.InstancedMesh; if (s.isInstancedMesh) s.dispose(); this.held.splice(this.held.indexOf(h), 1); }
  private refresh(h: Held, p: THREE.Vector3, step: number): void { h.fill(p, step); h.at.copy(p); h.fresh = true; this.swap(h, this.shown); }
  private swap(h: Held, near: boolean): void { h.stand.layers.mask = near ? h.mask : 0; h.mesh.layers.mask = near ? 0 : h.mask; }
  dispose(): void { while (this.held.length) this.release(this.held[0]); this.wait.length = 0; this.job = null; }
}
