// playkit/render/pagedGroup.ts
//
// Move the drawing of a group's fixed scenery into shared pages (chunkPages.ts) without touching the code that built it. A builder that makes one Mesh
// per kerb stretch, platform sign or wire span leaves three.js paying its per-object cost for each, every frame. PagedGroup.adopt() copies those meshes
// (world position baked in) into pages, one per material, and takes the originals out of the render lists by moving them to a layer no camera sees.
// The originals stay in the scene as stand-ins: whatever shows, hides or stops them casting keeps working, because update() reads `visible`,
// `castShadow` and the bounds from them each frame and passes the result to the pages. Raycasts still hit them.
//
// Only fixed things. A mesh that later moves, changes material or has its vertices rewritten is handed back to three.js (update() checks the ones
// on show), so a mistaken adoption costs a frame, not a frozen object. Left alone from the start: instanced, skinned and morphing meshes, see-through materials
// (they need sorting by distance), meshes with their own render callbacks, and node materials on a mesh that is not at the origin (their shader may
// read the object's own coordinates, which baking would change). WebGPU only.
import * as THREE from 'three/webgpu';
import { ChunkPages, type ChunkPiece } from './chunkPages';

/** a layer no camera in a Playkit game looks at */
export const PAGED_LAYER = 30;

export interface PagedGroupOptions {
  /** fewer meshes than this sharing a material and layout are left alone (default 3) */
  minPieces?: number;
  skip?: (o: THREE.Object3D) => boolean;
  /** free the originals' graphics buffers and every attribute but position (kept for raycasts). Only for geometry nothing else draws. */
  strip?: boolean;
}

interface Entry { proxy: THREE.Mesh | THREE.LineSegments; set: ChunkPages; piece: ChunkPiece; world: Float32Array; material: THREE.Material; position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; version: number; released: boolean }

const IDENTITY = new THREE.Matrix4(), plainCallback = THREE.Object3D.prototype.onBeforeRender, plainAfter = THREE.Object3D.prototype.onAfterRender;
const isIdentity = (m: THREE.Matrix4): boolean => { const a = m.elements, b = IDENTITY.elements; for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 1e-6) return false; return true; };

export class PagedGroup {
  readonly stats = { adopted: 0, left: 0, pages: 0, released: 0, adoptMs: 0 };
  /** megabytes of page data */
  get megabytes(): number { let n = 0; for (const s of this.sets.values()) n += s.bytes; return Math.round(n / 1048576); }
  private adopting = false;
  private on = true;
  /** off: three.js draws the originals again (for measuring one against the other in a running game) */
  setEnabled(on: boolean): void { if (on === this.on) return; this.on = on; for (const e of this.entries) if (!e.released) e.proxy.layers.set(on ? PAGED_LAYER : 0); }
  private sets = new Map<string, ChunkPages>();
  private entries: Entry[] = [];
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();

  constructor(readonly root: THREE.Object3D, private readonly opts: PagedGroupOptions = {}) {}

  private eligible(o: THREE.Object3D): o is THREE.Mesh | THREE.LineSegments {
    const x = o as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean; isBatchedMesh?: boolean; isLineSegments?: boolean; customDepthMaterial?: unknown };
    if (!(x.isMesh || x.isLineSegments) || x.isInstancedMesh || x.isSkinnedMesh || x.isBatchedMesh || o.userData.pkPaged || o.userData.noPage) return false;
    const mat = x.material as THREE.Material & { isNodeMaterial?: boolean };
    if (!mat || Array.isArray(mat) || mat.transparent || x.customDepthMaterial || o.layers.mask !== 1) return false;
    if (o.onBeforeRender !== plainCallback || o.onAfterRender !== plainAfter) return false;
    const g = x.geometry;
    if (!g?.getAttribute('position') || Object.keys(g.morphAttributes ?? {}).length || g.indirect) return false;
    if (mat.isNodeMaterial && !isIdentity(this.m.copy(this.root.matrixWorld).invert().multiply(o.matrixWorld))) return false;
    return true;
  }

  /** Look under the root for fixed meshes that are not in pages yet and move their drawing there. Safe to call again as a world streams in.
   *  Returns how many it took. `msPerFrame`: copy for that long, then wait for the next frame (a large group is millions of vertices). */
  async adopt(msPerFrame = Infinity): Promise<number> {
    if (this.adopting) return 0;
    this.adopting = true;
    try { return await this.adoptNow(msPerFrame); } finally { this.adopting = false; }
  }

  private async adoptNow(msPerFrame: number): Promise<number> {
    const t00 = performance.now();
    this.root.updateWorldMatrix(true, true);
    const groups = new Map<string, Array<THREE.Mesh | THREE.LineSegments>>();
    const walk = (o: THREE.Object3D): void => {
      if (o !== this.root && this.opts.skip?.(o)) return;               // the whole branch
      for (const c of o.children) walk(c);
      if (!this.eligible(o)) return;
      const g = o.geometry, mat = o.material as THREE.Material, names = Object.keys(g.attributes).sort();
      const key = [mat.uuid, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, o.renderOrder, (o as THREE.LineSegments).isLineSegments ? 'L' : 'M', ...names.map((n) => n + g.getAttribute(n).itemSize)].join('|');
      let list = groups.get(key); if (!list) groups.set(key, list = []); list.push(o);
    };
    this.stats.left = 0;
    walk(this.root);
    let took = 0, t0 = performance.now();
    const toRoot = new THREE.Matrix4().copy(this.root.matrixWorld).invert(), normalM = new THREE.Matrix3(), v = new THREE.Vector3();
    for (const [key, list] of groups) {
      let set = this.sets.get(key);
      if (!set && list.length < (this.opts.minPieces ?? 3)) { this.stats.left += list.length; continue; }
      const first = list[0], lines = Boolean((first as THREE.LineSegments).isLineSegments);
      if (!set) this.sets.set(key, set = new ChunkPages(first.material as THREE.Material, { castShadow: first.castShadow, receiveShadow: first.receiveShadow, lines, name: (first.name || 'paged') + ' (paged)' },
        (mesh) => { mesh.userData.pkPaged = true; mesh.renderOrder = first.renderOrder; this.root.add(mesh); this.stats.pages++; }));
      for (const o of list) {
        if (o.userData.pkPaged) continue;                                 // taken while this call waited for a frame
        const src = o.geometry, local = this.m.copy(toRoot).multiply(o.matrixWorld), still = isIdentity(local);
        if (!src.boundingSphere) src.computeBoundingSphere();
        const sphere = src.boundingSphere!.clone().applyMatrix4(local);
        const plainData = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): boolean => a.array instanceof Float32Array && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
        // already in place, indexed, plain float arrays: copied into the page as it is
        let g = still && src.index && Object.keys(src.attributes).every((n) => plainData(src.getAttribute(n))) ? src : null;
        const made = !g;
        if (!g) g = new THREE.BufferGeometry();
        normalM.getNormalMatrix(local);
        if (made) for (const name of Object.keys(src.attributes)) {
          const a = src.getAttribute(name), n = a.count, k = a.itemSize;
          let out: Float32Array;
          if (plainData(a)) out = (a.array as Float32Array).slice(0, n * k);
          else { out = new Float32Array(n * k); for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) out[i * k + c] = a.getComponent(i, c); }
          if (!still && (name === 'position' || name === 'normal' || name === 'tangent')) for (let i = 0; i < n; i++) {
            v.fromArray(out, i * k);
            if (name === 'position') v.applyMatrix4(local); else if (name === 'normal') v.applyMatrix3(normalM).normalize(); else v.transformDirection(local);
            out[i * k] = v.x; out[i * k + 1] = v.y; out[i * k + 2] = v.z;
          }
          g.setAttribute(name, new THREE.BufferAttribute(out, k));
        }
        const count = src.getAttribute('position').count;
        if (made) {
          if (src.index) g.setIndex(src.index);
          else { const idx = new Uint32Array(count); for (let i = 0; i < count; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
        }
        const position = src.getAttribute('position');
        this.entries.push({ proxy: o, set, piece: set.add(g, sphere), world: Float32Array.from(o.matrixWorld.elements), material: o.material as THREE.Material, position, version: position.version, released: false });
        o.userData.pkPaged = true; if (this.on) o.layers.set(PAGED_LAYER);
        src.dispose();                                                    // its graphics buffers; the arrays stay for raycasts (and for three, should it be handed back)
        if (this.opts.strip) for (const name of Object.keys(src.attributes)) if (name !== 'position') src.deleteAttribute(name);
        took++;
        if (performance.now() - t0 >= msPerFrame) { await new Promise<void>((r) => requestAnimationFrame(() => r())); t0 = performance.now(); }
      }
    }
    this.stats.adopted += took; this.stats.adoptMs += performance.now() - t00;
    return took;
  }

  /** each frame, before rendering: hand the pages the pieces to draw */
  update(camera: THREE.Camera): void {
    if (!this.entries.length) return;
    // piece bounds are in the root's own space
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.root.matrixWorld));
    for (const s of this.sets.values()) s.begin();
    const root = this.root;
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.released || !this.on) continue;
      let on = true;
      for (let p: THREE.Object3D | null = e.proxy; p !== root; p = p.parent) if (!p || !p.visible) { on = false; break; }   // hidden, or taken out of the scene
      if (!on) continue;
      // it moved, was given another material or had its vertices rewritten: not fixed scenery after all, three.js draws it again
      const w = e.proxy.matrixWorld.elements, was = e.world;
      let same = e.proxy.material === e.material && e.position.version === e.version && e.proxy.geometry.getAttribute('position') === e.position;
      for (let k = 0; same && k < 16; k++) if (w[k] !== was[k]) same = false;
      if (!same) { e.released = true; e.proxy.layers.set(0); delete e.proxy.userData.pkPaged; e.proxy.userData.noPage = true; this.stats.released++; continue; }
      e.set.show(e.piece, !e.proxy.frustumCulled || this.frustum.intersectsSphere(e.piece.sphere), true, e.proxy.castShadow);
    }
    for (const s of this.sets.values()) s.end(camera);
  }

  dispose(): void {
    for (const e of this.entries) if (!e.released) { e.proxy.layers.set(0); delete e.proxy.userData.pkPaged; }
    for (const s of this.sets.values()) s.dispose();
    this.sets.clear(); this.entries = []; this.stats.adopted = this.stats.pages = this.stats.left = this.stats.released = 0;
  }
}
