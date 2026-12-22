// The city in a handful of draw calls. It used to be one InstancedMesh per mesh part of every building model and colour variant: about 10,000 InstancedMeshes, a few hundred to a few
// thousand of them drawn each frame (and again in the shadow pass). Here every part that shares a MATERIAL goes into one BatchedMesh (three's multi-draw: many geometries,
// many instances, one draw call), so the draw count is the number of building materials (~100), whatever the number of buildings.
//
// Culling: BatchedMesh frustum-culls each instance against every camera that draws it (the view and the shadow cameras); on top of that update() hides small buildings far away
// (the same size-for-distance rule the old per-instance culler used), a share of the instances per frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** `cityHeight` = metres above the building base + seed * CITY_SEED_STEP, seed an integer in [0, CITY_SEED_LEVELS).
 *  Heights must stay inside +-CITY_SEED_STEP / 2. Mirrored in tsl/apexMaterialsTsl.ts (cityLevel). */
export const CITY_SEED_STEP = 2048, CITY_SEED_LEVELS = 32;

export interface CityPart { geometry: THREE.BufferGeometry; material: THREE.Material; transforms: THREE.Matrix4[]; castShadow: boolean; maxDist?: number }

interface Batch { mesh: THREE.BatchedMesh; ids: Int32Array; spheres: Float32Array; vis: Uint8Array; maxDist: number }

/** position / normal / uv (+ colour when the material uses it) as plain float arrays with an index: every geometry in one BatchedMesh must have the same attributes */
function normalise(g: THREE.BufferGeometry, colours: boolean): THREE.BufferGeometry {
  const src = g.getAttribute('position'), n = src.count, out = new THREE.BufferGeometry();
  const copy = (name: string, size: number, fallback: number): THREE.BufferAttribute => {
    const a = g.getAttribute(name), arr = new Float32Array(n * size);
    for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) arr[i * size + c] = a ? a.getComponent(i, c) : fallback;
    return new THREE.BufferAttribute(arr, size);
  };
  out.setAttribute('position', copy('position', 3, 0));
  if (g.getAttribute('normal')) out.setAttribute('normal', copy('normal', 3, 0)); else { out.setAttribute('normal', copy('position', 3, 0)); }
  out.setAttribute('uv', copy('uv', 2, 0));
  if (colours) out.setAttribute('color', copy('color', 3, 1));
  if (g.index) out.setIndex(new THREE.BufferAttribute(Uint32Array.from(g.index.array as ArrayLike<number>), 1));
  else { const idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; out.setIndex(new THREE.BufferAttribute(idx, 1)); }
  if (!g.getAttribute('normal')) out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

/** Each building model loads its own copies of the shared materials (same textures, same settings): two materials that would draw the same pixels share a batch (color tints use BatchedMesh.setColorAt). */
function matKey(mat: THREE.Material): string {
  const m = mat as THREE.MeshStandardMaterial;
  const isNode = Boolean((mat as unknown as { isNodeMaterial?: boolean }).isNodeMaterial);
  const tx = (t?: THREE.Texture | null): string => (t ? String(t.userData?.srcKey ?? t.source?.uuid ?? t.uuid) + ':' + t.repeat.x.toFixed(2) + ',' + t.repeat.y.toFixed(2) + ':' + t.offset.x.toFixed(2) + ',' + t.offset.y.toFixed(2) : '-');
  return [m.type, m.roughness.toFixed(2), m.metalness.toFixed(2), m.emissive?.getHexString(), m.emissiveIntensity.toFixed(2), m.envMapIntensity.toFixed(2), m.opacity.toFixed(2), m.transparent ? 1 : 0, m.side, m.vertexColors ? 1 : 0,
    m.visible ? 1 : 0, m.alphaTest, m.colorWrite ? 1 : 0, m.depthWrite ? 1 : 0, m.blending, m.flatShading ? 1 : 0, tx(m.alphaMap),
    m.normalScale ? m.normalScale.x.toFixed(1) + ',' + m.normalScale.y.toFixed(1) : '-', tx(m.map), tx(m.normalMap), tx(m.roughnessMap), tx(m.metalnessMap), tx(m.aoMap), tx(m.emissiveMap), String(m.userData?.v4HeightKey ?? ''), String(m.userData?.v4OrmKey ?? ''), isNode ? `tsl:${String(m.userData?.tslKey ?? m.uuid)}:${m.color?.getHexString() ?? ''}` : '', m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile ? '' : String(m.customProgramCacheKey?.() ?? 'patched')].join('|');
}

export class CityBatches {
  readonly group = new THREE.Group();
  private batches: Batch[] = [];
  viewDist = Infinity;
  shadowDist = Infinity;
  get drawCalls(): number { return this.batches.length; }
  get instances(): number { return this.batches.reduce((s, b) => s + b.ids.length, 0); }

  constructor(parts: CityPart[] = []) {
    this.group.name = 'city-batched';
    if (parts.length) this.appendParts(parts);
  }

  /**
   * Append a wave of city parts into multi-draw BatchedMeshes incrementally so Downtown / Lap 1
   * buildings appear right away instead of waiting for every distant suburb model to finish loading.
   */
  appendParts(parts: CityPart[]): void {
    const buckets = new Map<string, CityPart[]>();
    for (const p of parts) {
      if (!p.transforms.length) continue;
      const pm = p.material as THREE.MeshStandardMaterial;
      if (!pm.visible || (pm.transparent && pm.opacity <= 0.01) || !pm.colorWrite) continue;      // parts the model never shows (hidden or fully transparent): batching them would draw them
      const md = p.maxDist ?? Infinity;
      const key = matKey(p.material) + (p.castShadow ? '|s' : '|n') + (Number.isFinite(md) ? `|d${md}` : '');
      let b = buckets.get(key); if (!b) buckets.set(key, b = []);
      b.push(p);
    }
    const sphere = new THREE.Sphere();
    for (const list of buckets.values()) {
      const firstMat = list[0].material as THREE.MeshStandardMaterial;
      const firstHex = firstMat.color?.getHex() ?? 0xffffff;
      const multiColor = list.some((p) => ((p.material as THREE.MeshStandardMaterial).color?.getHex() ?? 0xffffff) !== firstHex);
      let mat = firstMat;
      if (multiColor) {
        mat = firstMat.clone();
        mat.color.setHex(0xffffff);
        mat.onBeforeCompile = firstMat.onBeforeCompile;
        mat.customProgramCacheKey = firstMat.customProgramCacheKey;
      }
      const colours = !!mat.vertexColors;
      const geos = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
      let verts = 0, idxs = 0, insts = 0;
      for (const p of list) {
        if (!geos.has(p.geometry)) { const g = normalise(p.geometry, colours); geos.set(p.geometry, g); verts += g.getAttribute('position').count; idxs += g.index!.count; }
        insts += p.transforms.length;
      }
      const mesh = new THREE.BatchedMesh(insts, verts, idxs, mat);
      mesh.castShadow = list[0].castShadow; mesh.receiveShadow = true;
      mesh.sortObjects = false;                       // opaque: front-to-back sorting is not worth its CPU time here
      mesh.perObjectFrustumCulled = true;
      const geoIds = new Map<THREE.BufferGeometry, number>();
      for (const [src, g] of geos) geoIds.set(src, mesh.addGeometry(g));
      const ids = new Int32Array(insts), spheres = new Float32Array(insts * 4);
      const white = new THREE.Color(0xffffff);
      let k = 0;
      for (const p of list) {
        const gid = geoIds.get(p.geometry)!, bs = geos.get(p.geometry)!.boundingSphere!;
        const pCol = (p.material as THREE.MeshStandardMaterial).color ?? white;
        for (const t of p.transforms) {
          const id = mesh.addInstance(gid);
          mesh.setMatrixAt(id, t);
          if (multiColor) mesh.setColorAt(id, pCol);
          sphere.copy(bs).applyMatrix4(t);
          ids[k] = id; spheres[k * 4] = sphere.center.x; spheres[k * 4 + 1] = sphere.center.y; spheres[k * 4 + 2] = sphere.center.z; spheres[k * 4 + 3] = sphere.radius;
          k++;
        }
      }
      for (const g of geos.values()) g.dispose();
      mesh.computeBoundingBox(); mesh.computeBoundingSphere();
      this.batches.push({ mesh, ids, spheres, vis: new Uint8Array(insts).fill(1), maxDist: list[0].maxDist ?? Infinity });
      this.group.add(mesh);
    }
  }

  /**
   * Time-sliced async version of `appendParts` — builds at most `msBudget` ms of BatchedMeshes
   * per animation frame so streaming city waves never freeze live driving!
   */
  async appendPartsSliced(parts: CityPart[], msBudget = 6): Promise<void> {
    if (!parts.length) return;
    const buckets = new Map<string, CityPart[]>();
    for (const p of parts) {
      if (!p.transforms.length) continue;
      const pm = p.material as THREE.MeshStandardMaterial;
      if (!pm.visible || (pm.transparent && pm.opacity <= 0.01) || !pm.colorWrite) continue;
      const md = p.maxDist ?? Infinity;
      const key = matKey(p.material) + (p.castShadow ? '|s' : '|n') + (Number.isFinite(md) ? `|d${md}` : '');
      let b = buckets.get(key); if (!b) buckets.set(key, b = []);
      b.push(p);
    }
    const entries = [...buckets.values()];
    let t0 = performance.now();
    for (let bi = 0; bi < entries.length; bi++) {
      try { this.appendParts(entries[bi]); }
      catch (e) { console.warn('CityBatches: skipped bucket', e); }   // one bucket that fails (a phone out of memory) must not take every other building with it
      if (bi + 1 < entries.length && performance.now() - t0 >= msBudget) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        t0 = performance.now();
      }
    }
  }

  /** hide what is too small for its distance (and too far to cast a shadow worth having); `slice` of `slices` of the instances are rechecked per call */
  update(cam: THREE.Vector3, slice = 0, slices = 1): void {
    const vd = this.viewDist, sd = this.shadowDist;
    for (const b of this.batches) {
      const s = b.spheres, n = b.ids.length, bMax = b.maxDist;
      const effVd = Math.min(vd, bMax);
      for (let i = slice; i < n; i += slices) {
        let on = 1;
        if (effVd !== Infinity) {
          const dx = s[i * 4] - cam.x, dz = s[i * 4 + 2] - cam.z, r = s[i * 4 + 3];
          const dy = Math.max(0, Math.abs(s[i * 4 + 1] - cam.y) - r);
          const dd = Math.sqrt(dx * dx + dz * dz + dy * dy) - r;
          const lim = Number.isFinite(bMax) ? Math.min(effVd, bMax) : Math.min(effVd, Math.max(185, r * 14));
          on = dd < lim || (b.mesh.castShadow && dd < sd) ? 1 : 0;
        }
        if (on !== b.vis[i]) { b.vis[i] = on; b.mesh.setVisibleAt(b.ids[i], on === 1); }
      }
    }
  }

  dispose(): void { for (const b of this.batches) b.mesh.dispose(); this.group.clear(); this.batches = []; }
}

interface Entry { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }
interface Bucket { material: THREE.Material; castShadow: boolean; maxDist: number; items: Entry[]; cx: number; cz: number; cellSize: number; merge: () => void }

/**
 * WebGPU-friendly spatial-cell static city merger: instead of 100+ per-model InstancedMeshes
 * (or BatchedMesh which loops per-instance without WebGPU multi-draw), merges buildings within
 * each `cellSize` metre square by shared canonical material into frustum+distance-culled static
 * THREE.Meshes. Slashes Downtown Ironport city draws from ~115 -> ~22 with zero GPU matrix uploads!
 */
export class CityCellBatches {
  readonly group = new THREE.Group();
  private cells: Array<{ mesh: THREE.Mesh; sphere: THREE.Sphere; baseCastShadow: boolean; maxDist: number }> = [];
  private instCount = 0;
  private frustum = new THREE.Frustum();
  private projScreen = new THREE.Matrix4();
  viewDist = Infinity;
  shadowDist = Infinity;

  get drawCalls(): number { return this.cells.length; }
  get instances(): number { return this.instCount; }

  /** `offscreenShadows`: cells outside the view still cast into it (three culls each cell per camera); otherwise a cell out of view is off altogether */
  constructor(private readonly offscreenShadows = false) {
    this.group.name = 'city-cells';
  }

  /** where the player is headed: the queue always merges the cell nearest to this next, whichever call added it; read again for every cell, so it may move */
  focus: () => { x: number; z: number; r: number } | null = () => null;
  private queue: Bucket[] = [];
  private nearWaiters: Array<() => void> = [];
  private pumping = false;

  private distSq(b: Bucket, f: { x: number; z: number }): number {
    const edge = (c: number, p: number): number => Math.max(c * b.cellSize - p, p - (c + 1) * b.cellSize, 0);
    return edge(b.cx, f.x) ** 2 + edge(b.cz, f.z) ** 2;
  }
  private nearLeft(): boolean {
    const f = this.focus();
    return !f ? this.queue.length > 0 : this.queue.some((b) => this.distSq(b, f) <= f.r * f.r);
  }
  /** resolves once no queued cell reaches into the focus radius */
  nearMerged(): Promise<void> {
    return this.nearLeft() ? new Promise((r) => this.nearWaiters.push(r)) : Promise.resolve();
  }

  /** Queue parts for merging; resolves when all of them are in. `msBudget`: merge time per frame, or a function of the last frame's length
   *  (a fixed few ms starves when frames are slow). */
  async appendPartsSliced(parts: CityPart[], cellSize = 360, maxVerts = 80000, msBudget: number | ((frameMs: number) => number) = 10): Promise<void> {
    if (!parts.length) return;
    const buckets = new Map<string, Bucket>();

    for (const p of parts) {
      if (!p.transforms.length) continue;
      const pm = p.material as THREE.MeshStandardMaterial;
      if (!pm.visible || (pm.transparent && pm.opacity <= 0.01) || !pm.colorWrite) continue;
      const md = p.maxDist ?? Infinity;
      const mKey = matKey(p.material) + '|' + (pm.color?.getHexString() ?? 'ffffff') + (p.castShadow ? '|s' : '|n') + (Number.isFinite(md) ? `|d${md}` : '');
      for (let i = 0; i < p.transforms.length; i++) {
        const m = p.transforms[i];
        const tx = m.elements[12], tz = m.elements[14];
        const cx = Math.floor(tx / cellSize), cz = Math.floor(tz / cellSize);
        const key = `${cx},${cz}|${mKey}`;
        let b = buckets.get(key);
        if (!b) {
          b = { material: p.material, castShadow: p.castShadow, maxDist: md, items: [], cx, cz, cellSize, merge: () => { /* set below */ } };
          buckets.set(key, b);
        }
        b.items.push({ geometry: p.geometry, matrix: m });
        this.instCount++;
      }
    }

    const normCache = new Map<string, THREE.BufferGeometry>();
    const getNorm = (g: THREE.BufferGeometry, colours: boolean): THREE.BufferGeometry => {
      const k = g.uuid + (colours ? '|c' : '');
      let ng = normCache.get(k);
      if (!ng) { ng = normalise(g, colours); normCache.set(k, ng); }
      return ng;
    };

    // bounds of the bucket being filled, gathered in the per-vertex pass below: the merged geometry then needs no bounds
    // passes of its own (computeBoundingSphere + computeBoundingBox walked every vertex three times: ~1 s per 10 s of
    // racing through the city, 2026-12-21). The sphere encloses the box, slightly looser than three's but only culling uses it.
    const bMin = new THREE.Vector3(), bMax = new THREE.Vector3();
    const resetBounds = (): void => { bMin.set(Infinity, Infinity, Infinity); bMax.set(-Infinity, -Infinity, -Infinity); };
    resetBounds();
    const flush = (geos: THREE.BufferGeometry[], material: THREE.Material, castShadow: boolean, maxDist: number): void => {
      if (!geos.length) return;
      try {
        const merged = mergeGeometries(geos, false);
        if (merged) {
          merged.boundingBox = new THREE.Box3(bMin.clone(), bMax.clone());
          merged.boundingSphere = merged.boundingBox.getBoundingSphere(new THREE.Sphere());
          const mesh = new THREE.Mesh(merged, material);
          mesh.name = 'city-cell';
          mesh.castShadow = castShadow;
          mesh.receiveShadow = true;
          mesh.frustumCulled = this.offscreenShadows;
          mesh.matrixAutoUpdate = false;
          mesh.visible = false;
          const sphere = merged.boundingSphere ? merged.boundingSphere.clone() : new THREE.Sphere();
          this.cells.push({ mesh, sphere, baseCastShadow: castShadow, maxDist });
          this.group.add(mesh);
        }
      } catch (e) {
        console.warn('CityCellBatches: skipped bucket', e);
      }
      for (const g of geos) g.dispose();
      resetBounds();
    };

    let left = buckets.size;
    if (!left) return;
    const allIn = new Promise<void>((resolve) => {
      for (const b of buckets.values()) b.merge = () => {
        try { mergeBucket(b); } finally {
          if (--left === 0) { for (const ng of normCache.values()) ng.dispose(); normCache.clear(); resolve(); }
        }
      };
    });
    const mergeBucket = (b: Bucket): void => {
      resetBounds();
      const colours = Boolean((b.material as THREE.MeshStandardMaterial).vertexColors);
      let geos: THREE.BufferGeometry[] = [];
      let vSum = 0;
      for (let i = 0; i < b.items.length; i++) {
        const it = b.items[i];
        const ng = getNorm(it.geometry, colours);
        const vc = ng.getAttribute('position').count;
        if (geos.length > 0 && vSum + vc > maxVerts) {
          flush(geos, b.material, b.castShadow, b.maxDist);
          geos = [];
          vSum = 0;
        }
        const clone = ng.clone();
        clone.boundingBox = null;                                   // or applyMatrix4 recomputes both for every part
        clone.boundingSphere = null;
        clone.applyMatrix4(it.matrix);
        // Preserve height above this building's base after batching into world space.
        // A per-building seed rides in the same float as whole CITY_SEED_STEP multiples (constant per triangle, so it
        // survives interpolation exactly); the facade shader splits it back out. No extra vertex attribute.
        const pos = clone.getAttribute('position') as THREE.BufferAttribute, height = new Float32Array(vc);
        const me = it.matrix.elements;
        const sd = Math.floor((Math.abs(Math.sin(me[12] * 12.9898 + me[14] * 78.233) * 43758.5453) % 1) * CITY_SEED_LEVELS);
        const yOff = sd * CITY_SEED_STEP - me[13];
        const pa = pos.array as ArrayLike<number>;
        let x0 = bMin.x, y0 = bMin.y, z0 = bMin.z, x1 = bMax.x, y1 = bMax.y, z1 = bMax.z;
        for (let v = 0, o = 0; v < vc; v++, o += 3) {
          const x = pa[o], y = pa[o + 1], z = pa[o + 2];
          height[v] = y + yOff;
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
          if (z < z0) z0 = z; if (z > z1) z1 = z;
        }
        bMin.set(x0, y0, z0); bMax.set(x1, y1, z1);
        clone.setAttribute('cityHeight', new THREE.BufferAttribute(height, 1));
        geos.push(clone);
        vSum += vc;
      }
      flush(geos, b.material, b.castShadow, b.maxDist);
    };
    this.queue.push(...buckets.values());
    void this.pump(typeof msBudget === 'number' ? () => msBudget : msBudget);
    await allIn;
  }

  private async pump(budgetFor: (frameMs: number) => number): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    let t0 = performance.now(), budget = budgetFor(16);
    while (this.queue.length) {
      const f = this.focus();
      let at = 0, best = Infinity;
      if (f) for (let i = 0; i < this.queue.length; i++) {
        const d = this.distSq(this.queue[i], f);
        if (d < best) { best = d; at = i; }
      }
      const b = this.queue[at];
      this.queue[at] = this.queue[this.queue.length - 1];
      this.queue.pop();
      try { b.merge(); } catch (e) { console.warn('CityCellBatches: skipped cell', e); }
      if (this.nearWaiters.length && !this.nearLeft()) for (const r of this.nearWaiters.splice(0)) r();
      if (this.queue.length && performance.now() - t0 >= budget) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        const now = performance.now();
        budget = budgetFor(now - t0);
        t0 = now;
      }
    }
    this.pumping = false;
  }

  update(camera: THREE.Camera, viewDist = this.viewDist, shadowDist = this.shadowDist): void {
    if (!this.cells.length) return;
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    const camPos = camera.position;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      const sp = c.sphere;
      const dx = sp.center.x - camPos.x, dy = sp.center.y - camPos.y, dz = sp.center.z - camPos.z;
      const effVd = Math.min(viewDist, c.maxDist);
      const lim = effVd + sp.radius + (c.mesh.visible ? 45 : 0);
      const d2 = dx * dx + dy * dy + dz * dz;
      const vis = d2 < lim * lim && (this.offscreenShadows || this.frustum.intersectsSphere(sp));
      c.mesh.visible = vis;
      if (c.baseCastShadow) {
        const sLim = shadowDist + sp.radius;
        c.mesh.castShadow = vis && shadowDist > 0 && d2 < sLim * sLim;
      }
    }
  }

  dispose(): void {
    this.queue = [];
    for (const r of this.nearWaiters.splice(0)) r();
    for (const c of this.cells) c.mesh.geometry.dispose();
    this.group.clear();
    this.cells = [];
    this.instCount = 0;
  }
}
