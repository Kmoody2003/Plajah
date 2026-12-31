// playkit/render/manyShapes.ts
//
// Many different plants (or anything planted in numbers) in one draw.
//
// Instancing draws many copies of ONE shape. A wood has dozens: each species in several builds, at several distances, bark and leaves apart, each with
// its own picture and in every square of the map. Each of those was a draw of its own, and a draw costs the processor the same for one tree as for a
// thousand. Here all shapes lie end to end in one set of points, all copies end to end in one list, and a table on the graphics card says which copies
// wear which shape (indirect drawing). Three sees one object; the card is told "part 3, part 7, part 20" with next to no work for each.
//
// The plantings themselves stay as they are, only not drawn: whoever fills, hides or moves them goes on doing so and calls `refresh()`. The parts to draw
// are picked anew for every camera (what it can see, and what casts when the light looks), which only picks from the table: nothing is sent.
//   - the shapes of one ManyShapes share one material. Pictures that differ go in layers (pictureLayers.ts), which the material reads by `manyShape`.
//   - until the shared shader has really drawn, the plantings draw themselves; they do so again whenever `enabled` is false.
//   - needs a graphics card that takes a first copy in the table (`canDrawMany`); without it nothing changes.
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
/** per point: the picture's layer, a value of the shape's own (`own`, -1 where it has none), and how much of the layer the picture fills */
export const manyShape = (): N => attribute('aShape', 'vec4');
export const canDrawMany = (renderer: object): boolean => !!(renderer as N).backend?.device?.features?.has('indirect-first-instance');

export interface ManyShapesOptions {
  name: string; material: THREE.Material;
  /** room for this many copies to begin with */
  copies?: number;
  castShadow?: boolean; receiveShadow?: boolean;
  /** the picture layer a planting wears, and how much of the layer that picture fills */
  layer?: (m: THREE.InstancedMesh) => { layer: number; scale: [number, number] };
  /** a value for each point of a planting's shape, e.g. how deep in the crown it lies */
  own?: (m: THREE.InstancedMesh) => ((point: number) => number) | null;
  /** nothing of this planting can be seen by the player just now */
  hidden?: (m: THREE.InstancedMesh) => boolean; player?: () => THREE.Camera | null;
  /** what the plantings hang under: one that left it is not drawn */
  root: THREE.Object3D;
}
interface Shape { first: number; count: number }
interface Part { of: THREE.InstancedMesh; shape: Shape; at: number; copies: number; ball: THREE.Sphere | null }

const M = new THREE.Matrix4(), P = new THREE.Matrix4(), F = new THREE.Frustum(), I = new THREE.Matrix4();
const ids = new WeakMap<object, number>(); let next = 0; const idOf = (o: object): number => { let i = ids.get(o); if (i === undefined) ids.set(o, i = ++next); return i; };
const held = (a: N): boolean => !!a && !a.isInterleavedBufferAttribute && a.array?.length >= a.count * a.itemSize;
/** false: this planting keeps its own draw */
export const canJoin = (m: THREE.InstancedMesh): boolean => { const g = m.geometry; return !!m.isInstancedMesh && !m.morphTexture && (!g.index || held(g.index)) && held(g.attributes.position) && held(g.attributes.normal) && held(g.attributes.uv) && !(g as N).isInstancedBufferGeometry && !Array.isArray(m.material); };

export class ManyShapes {
  mesh: THREE.InstancedMesh; enabled = true;
  readonly stats = { plantings: 0, shapes: 0, copies: 0, parts: 0, drawn: 0, built: 0 };
  private parts: Part[] = []; private sources: THREE.InstancedMesh[] = []; private readonly masks = new Map<THREE.InstancedMesh, number>();
  private shapes = new Map<string, Shape>(); private seen = false; private tables!: THREE.IndirectStorageBufferAttribute[]; private turnOf = 0; private room: number;
  constructor(private readonly o: ManyShapesOptions) { this.room = Math.max(256, o.copies ?? 0); this.mesh = this.make(new THREE.BufferGeometry()); }

  /** the plantings to draw. Those that left draw themselves again. */
  set(sources: THREE.InstancedMesh[]): void {
    const now = new Set(sources); for (const m of this.sources) if (!now.has(m)) this.release(m); this.sources = sources;
    const keyOf = (m: THREE.InstancedMesh): string => `${idOf(m.geometry)}|${m.geometry.index ? idOf(m.geometry.index) : 0}|${this.o.layer?.(m).layer ?? 0}`;
    if (sources.some((m) => !this.shapes.has(keyOf(m)))) this.shape(sources, keyOf);
    this.parts = sources.map((of) => ({ of, shape: this.shapes.get(keyOf(of))!, at: 0, copies: 0, ball: null })); this.stats.plantings = sources.length; this.refresh();
  }
  /** after the plantings were filled, moved or tinted anew */
  refresh(): void {
    let n = 0; for (const p of this.parts) n += p.of.count;
    if (n > this.room || this.parts.length > this.tables[0].count) { this.room = Math.max(this.room, Math.ceil(n * 1.5)); this.remake(); }
    const to = this.mesh.instanceMatrix.array as Float32Array, tint = this.mesh.instanceColor!.array as Float32Array, table = this.tables[this.turnOf ^= 1], t = table.array as Uint32Array; n = 0;
    this.parts.forEach((p, i) => {
      const { of } = p, c = of.count, m = of.instanceMatrix.array as Float32Array, k = of.instanceColor?.array as Float32Array | undefined; p.at = n; p.copies = c;
      if (of.matrixWorld.equals(I)) to.set(m.subarray(0, c * 16), n * 16); else for (let j = 0; j < c; j++) M.fromArray(m, j * 16).premultiply(of.matrixWorld).toArray(to, (n + j) * 16);
      for (let j = 0; j < c; j++) { const q = (n + j) * 4; if (k) { tint[q] = k[j * 3]; tint[q + 1] = k[j * 3 + 1]; tint[q + 2] = k[j * 3 + 2]; } else tint[q] = tint[q + 1] = tint[q + 2] = 1; }
      p.ball = of.frustumCulled && of.boundingSphere ? of.boundingSphere.clone().applyMatrix4(of.matrixWorld) : null;
      t.set([p.shape.count, c, p.shape.first, 0, n], i * 5); n += c;
    });
    // (the other table: whoever skips the checks of things that stand still, settledDraws.ts, sees at once that this one does not)
    this.stats.copies = n;
    const im = this.mesh.instanceMatrix, ic = this.mesh.instanceColor!;
    im.clearUpdateRanges(); ic.clearUpdateRanges(); table.clearUpdateRanges();
    if (n > 0) {
      im.addUpdateRange(0, n * 16); im.needsUpdate = true;
      ic.addUpdateRange(0, n * 4); ic.needsUpdate = true;
    }
    if (this.parts.length > 0) {
      table.addUpdateRange(0, this.parts.length * 5); table.needsUpdate = true;
    }
    (this.mesh.geometry as N).indirect = table; this.mesh.visible = n > 0; this.hold();
  }
  dispose(): void { for (const m of this.sources) this.release(m); this.sources = []; this.parts = []; this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.dispose(); }

  /** the table offsets one camera needs: `light` picks what casts */
  pick(camera: THREE.Camera, light: boolean): number[] {
    const out: number[] = []; if (!this.enabled && this.seen) return out;
    const cut = !(camera as THREE.ArrayCamera).isArrayCamera, player = !light && camera === this.o.player?.(); if (cut) F.setFromProjectionMatrix(P.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, (camera as N).reversedDepth);
    this.parts.forEach((p, i) => {
      if (!p.copies || (light && !p.of.castShadow) || (cut && p.ball && !F.intersectsSphere(p.ball))) return; let up: THREE.Object3D | null = p.of; while (up && up.visible && up !== this.o.root) up = up.parent; if (up !== this.o.root || !up.visible) return;
      if (player && this.o.hidden?.(p.of)) return; out.push(i * 20);
    });
    this.stats.drawn = out.length; return out;
  }

  /** the plantings' own draws stop once the shared one has drawn, and come back when it is off */
  private hold(): void { for (const m of this.sources) if (this.enabled && this.seen) { if (!this.masks.has(m)) { this.masks.set(m, m.layers.mask); m.layers.mask = 0; } } else this.release(m); }
  private release(m: THREE.InstancedMesh): void { const k = this.masks.get(m); if (k !== undefined) { m.layers.mask = k; this.masks.delete(m); } }
  /** switches it at once: for comparing */
  turn(on: boolean): void { this.enabled = on; this.hold(); }

  private shape(sources: THREE.InstancedMesh[], keyOf: (m: THREE.InstancedMesh) => string): void {
    const all = new Map<string, THREE.InstancedMesh>(); for (const m of sources) if (!all.has(keyOf(m))) all.set(keyOf(m), m);
    let points = 0, corners = 0; for (const m of all.values()) { points += m.geometry.attributes.position.count; corners += (m.geometry.index ?? m.geometry.attributes.position).count; }
    const pos = new Float32Array(points * 3), nor = new Float32Array(points * 3), uv = new Float32Array(points * 2), own = new Float32Array(points * 4), idx = new Uint32Array(corners); let v = 0, c = 0; this.shapes = new Map();
    for (const [key, m] of all) {
      const g = m.geometry, a = g.attributes, n = a.position.count, w = this.o.layer?.(m) ?? { layer: 0, scale: [1, 1] }, value = this.o.own?.(m) ?? null, x = g.index?.array ?? Array.from({ length: n }, (_, i) => i);
      for (let i = 0; i < n; i++) { const p = v + i; pos.set([a.position.getX(i), a.position.getY(i), a.position.getZ(i)], p * 3); nor.set([a.normal.getX(i), a.normal.getY(i), a.normal.getZ(i)], p * 3); uv.set([a.uv.getX(i), a.uv.getY(i)], p * 2); own.set([w.layer, value ? value(i) : -1, w.scale[0], w.scale[1]], p * 4); }
      for (let i = 0; i < x.length; i++) idx[c + i] = x[i] + v; this.shapes.set(key, { first: c, count: x.length }); v += n; c += x.length;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aShape', new THREE.BufferAttribute(own, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.stats.shapes = all.size; this.remake(g, sources.length);
  }
  private remake(g = this.mesh.geometry, parts = this.parts.length): void {
    const was = this.mesh, up = was.parent, fresh = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) fresh.setAttribute(k, a); fresh.setIndex(g.index);
    this.mesh = this.make(fresh, parts); up?.add(this.mesh); was.removeFromParent(); was.dispose(); this.seen = false; this.hold();
  }
  private make(g: THREE.BufferGeometry, parts = 0): THREE.InstancedMesh {
    const lines = Math.max(16, Math.ceil(parts * 1.5)); this.tables = [0, 1].map(() => new THREE.IndirectStorageBufferAttribute(new Uint32Array(lines * 5), 5)); (g as N).setIndirect(this.tables[0], []);
    // (storage buffers: sent only when they changed, and three takes a copy's last place from the same list, so a list in a new order does not look like movement)
    const m = new THREE.InstancedMesh(g, this.o.material, 1); m.instanceMatrix = new THREE.StorageInstancedBufferAttribute(new Float32Array(this.room * 16), 16) as N; m.instanceColor = new THREE.StorageInstancedBufferAttribute(new Float32Array(this.room * 4).fill(1), 4) as N; m.name = this.o.name; m.count = 1; m.visible = false; m.frustumCulled = false; m.matrixAutoUpdate = false;
    m.castShadow = !!this.o.castShadow; m.receiveShadow = this.o.receiveShadow ?? true; m.userData.dynamicInstanced = m.userData.chunked = true; m.raycast = () => { /* the plantings are what a ray meets */ }; this.stats.built++;
    let calls = 0; const count = (r: N): number => r.info?.render?.drawCalls ?? 0;   // counted up only by a real draw
    m.onBeforeRender = (r, _s, camera) => { (g as N).indirectOffset = this.pick(camera, false); calls = count(r); };
    m.onBeforeShadow = (_r, _o, _c, light) => { (g as N).indirectOffset = this.pick(light, true); };
    m.onAfterRender = (r) => { if (!this.seen && count(r) > calls && (g as N).indirectOffset.length) { this.seen = true; this.hold(); } };
    return m;
  }
}
