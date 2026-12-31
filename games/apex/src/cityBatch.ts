// The city in a handful of draw calls. It used to be one InstancedMesh per mesh part of every building model and colour variant: about 10,000 InstancedMeshes, a few hundred to a few
// thousand of them drawn each frame (and again in the shadow pass). Here every part that shares a MATERIAL goes into one BatchedMesh (three's multi-draw: many geometries,
// many instances, one draw call), so the draw count is the number of building materials (~100), whatever the number of buildings.
//
// Culling: BatchedMesh frustum-culls each instance against every camera that draws it (the view and the shadow cameras); on top of that update() hides small buildings far away
// (the same size-for-distance rule the old per-instance culler used), a share of the instances per frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ChunkPages, type ChunkPiece } from '../../../playkit/render/chunkPages';
import { freeAfterUpload } from '../../../playkit/render/freeUploaded';
import { SurfaceArrayBatches } from '../../../playkit/render/surfaceArrayBatch';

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
    if (!a) {
      if (fallback !== 0) arr.fill(fallback);
    } else if (!(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.itemSize === size && a.array instanceof Float32Array) {
      arr.set(a.array.subarray(0, n * size));
    } else {
      for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) arr[i * size + c] = a.getComponent(i, c);
    }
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
  /** how many times its own radius a building shows from (see SurfaceArrayBatches.sizeReach) */
  sizeReach = 14;
  /** phones and headsets: materials that differ only in their pictures share draws (playkit/render/surfaceArrayBatch.ts); what cannot join is batched per material below */
  private readonly arrays: SurfaceArrayBatches | null;
  get drawCalls(): number { return this.batches.length + (this.arrays?.drawCalls ?? 0); }
  get instances(): number { return this.batches.reduce((s, b) => s + b.ids.length, 0) + (this.arrays?.instances ?? 0); }

  constructor(parts: CityPart[] = [], shareSurfaces = false) {
    this.group.name = 'city-batched';
    this.arrays = shareSurfaces ? new SurfaceArrayBatches({ normalise: (g) => normalise(g, false) }) : null;
    if (this.arrays) this.group.add(this.arrays.group);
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
    if (this.arrays) {
      let from = performance.now();
      const shown = parts.filter((p) => { const m = p.material as THREE.MeshStandardMaterial; return m.visible && !(m.transparent && m.opacity <= 0.01) && m.colorWrite; });
      parts = await this.arrays.append(shown, async () => {
        if (performance.now() - from < msBudget) return;
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        from = performance.now();
      });
      if (!parts.length) return;
    }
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
    if (this.arrays) { this.arrays.viewDist = vd; this.arrays.shadowDist = sd; this.arrays.sizeReach = this.sizeReach; this.arrays.update(cam); }
    for (const b of this.batches) {
      const s = b.spheres, n = b.ids.length, bMax = b.maxDist;
      const effVd = Math.min(vd, bMax);
      for (let i = slice; i < n; i += slices) {
        let on = 1;
        if (effVd !== Infinity) {
          const dx = s[i * 4] - cam.x, dz = s[i * 4 + 2] - cam.z, r = s[i * 4 + 3];
          const dy = Math.max(0, Math.abs(s[i * 4 + 1] - cam.y) - r);
          const dd = Math.sqrt(dx * dx + dz * dz + dy * dy) - r;
          const lim = Number.isFinite(bMax) ? Math.min(effVd, bMax) : Math.min(effVd, Math.max(185, r * this.sizeReach));
          on = dd < lim || (b.mesh.castShadow && dd < sd) ? 1 : 0;
        }
        if (on !== b.vis[i]) { b.vis[i] = on; b.mesh.setVisibleAt(b.ids[i], on === 1); }
      }
    }
  }

  /** the graphics context was lost and is back */
  restore(): void { this.arrays?.restore(); }
  /** once a frame: up to `n` waiting wall pictures go to the graphics chip (see SurfaceArrayBatches.send) */
  sendPictures(renderer: { initTexture(t: THREE.Texture): void }, n: number): void { this.arrays?.send(renderer, n); }
  dispose(): void { this.arrays?.dispose(); for (const b of this.batches) b.mesh.dispose(); this.group.clear(); this.batches = []; }
}

interface Entry { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }
interface Bucket { material: THREE.Material; castShadow: boolean; maxDist: number; items: Entry[]; cx: number; cz: number; cellSize: number; drawKey: string; merge: () => void; meshes: THREE.Mesh[]; drops: (() => void)[]; sortDist?: number }

/**
 * WebGPU-friendly spatial-cell static city merger: instead of 100+ per-model InstancedMeshes
 * (or BatchedMesh which loops per-instance without WebGPU multi-draw), merges buildings within
 * each `cellSize` metre square by shared canonical material into frustum+distance-culled static
 * THREE.Meshes. Slashes Downtown Ironport city draws from ~115 -> ~22 with zero GPU matrix uploads!
 */
export class CityCellBatches {
  readonly group = new THREE.Group();
  private cells: Array<{ mesh: THREE.Mesh; sphere: THREE.Sphere; baseCastShadow: boolean; maxDist: number; twin?: boolean }> = [];
  /** Build only the squares within reach of the camera (the view distance plus this many metres) and give back the ones left behind. The whole
   *  150 km2 city merged at once held 1.7 GB of geometry in memory, nine tenths of it never in view (2026-12-23). Infinity = build everything. */
  keepMargin = Infinity;
  readonly nearOnly = { built: 0, released: 0, waiting: 0 };
  private merged: Bucket[] = [];
  private ref: { x: number; z: number } | null = null;
  private reach = Infinity;
  private prevReach = Infinity;
  private lastKeepX = 0;
  private lastKeepZ = 0;
  private ticks = 0;
  private idleWaiters: Array<() => void> = [];
  private clearNorm: Array<() => void> = [];
  /** paged mode (WebGPU): the pieces that draw alike share pages, one render object per page instead of one per piece (playkit/render/chunkPages.ts) */
  private pageSets = new Map<string, ChunkPages>();
  private paged: Array<{ set: ChunkPages; piece: ChunkPiece; baseCastShadow: boolean; maxDist: number; vis: boolean }> = [];
  get pieces(): number { return this.cells.length + this.paged.length; }
  private instCount = 0;
  private frustum = new THREE.Frustum();
  private projScreen = new THREE.Matrix4();
  viewDist = Infinity;
  shadowDist = Infinity;

  get drawCalls(): number { let n = this.cells.length; for (const s of this.pageSets.values()) n += s.meshes.length; return n; }
  get instances(): number { return this.instCount; }

  /** `offscreenShadows`: cells outside the view still cast into it (three culls each cell per camera); otherwise a cell out of view is off altogether */
  /** once a piece is on the graphics card, drop its copy in memory (WebGPU). The city's merged geometry was 1.7 GB of page memory. */
  freeArrays = false;
  /** with `both`: which of the two draws; switch it in a running game to measure one against the other */
  usePages = true;
  /** `pages`: draw through shared pages. Needs WebGPU. `both`: keep a mesh per piece as well (twice the memory; for measuring only). */
  constructor(private readonly offscreenShadows = false, private readonly pages = false, private readonly both = false) {
    this.group.name = 'city-cells';
  }

  /** set: each merged piece is offered here first (the Plajah world renderer, pjCity.ts). A function back = taken, and calling it takes the piece
   *  out again; null = not taken, and the piece becomes a three mesh as usual. */
  sink: ((geometry: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean, maxDist: number) => (() => void) | null) | null = null;
  /** set: a square is offered here before it is merged, as lists of placed models (one list per piece, each under the vertex limit; `key` names the
   *  model, `auxY` + a vertex's world height is its cityHeight). Functions back, one per piece = taken, and nothing is merged on this thread;
   *  null = not taken: the square is merged here and each piece offered to `sink`. Not asked in the measuring mode (`sinkTwins`). */
  sinkRaw: ((pieces: { geometry: THREE.BufferGeometry; key: string; matrix: THREE.Matrix4; auxY: number }[][], material: THREE.Material, castShadow: boolean, maxDist: number) => (() => void)[] | null) | null = null;
  /** measuring only: a piece the sink took is also made as a three mesh, and `sinkShown` picks which of the two draws */
  sinkTwins = false;
  sinkShown = true;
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
          b = { material: p.material, castShadow: p.castShadow, maxDist: md, items: [], cx, cz, cellSize, drawKey: mKey, merge: () => { /* set below */ }, meshes: [], drops: [] };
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
    const flush = (geos: THREE.BufferGeometry[], material: THREE.Material, castShadow: boolean, maxDist: number, drawKey: string, into: THREE.Mesh[], drops: (() => void)[]): void => {
      if (!geos.length) return;
      try {
        let merged = mergeGeometries(geos, false);
        const drop = merged && this.sink ? this.sink(merged, material, castShadow, maxDist) : null;
        if (drop && merged) { drops.push(drop); if (!this.sinkTwins) { merged.dispose(); merged = null as unknown as typeof merged; } }
        if (merged && this.pages) {
          const sphere = new THREE.Box3(bMin.clone(), bMax.clone()).getBoundingSphere(new THREE.Sphere());
          let set = this.pageSets.get(drawKey);
          if (!set) this.pageSets.set(drawKey, set = new ChunkPages(material, { castShadow, receiveShadow: true, name: 'city-cell' }, (mesh) => this.group.add(mesh)));
          this.paged.push({ set, piece: set.add(merged, sphere), baseCastShadow: castShadow, maxDist, vis: false });
          if (!this.both) merged.dispose();
        }
        if (merged && (!this.pages || this.both)) {
          merged.boundingBox = new THREE.Box3(bMin.clone(), bMax.clone());
          merged.boundingSphere = merged.boundingBox.getBoundingSphere(new THREE.Sphere());
          const mesh = new THREE.Mesh(merged, material);
          mesh.name = 'city-cell';
          mesh.castShadow = castShadow;
          mesh.receiveShadow = true;
          mesh.frustumCulled = this.offscreenShadows;
          mesh.matrixAutoUpdate = false;
          mesh.visible = false;
          if (this.freeArrays) freeAfterUpload(mesh);
          const sphere = merged.boundingSphere ? merged.boundingSphere.clone() : new THREE.Sphere();
          this.cells.push({ mesh, sphere, baseCastShadow: castShadow, maxDist, twin: !!drop });
          this.group.add(mesh);
          into.push(mesh);
        }
      } catch (e) {
        console.warn('CityCellBatches: skipped bucket', e);
      }
      for (const g of geos) g.dispose();
      resetBounds();
    };

    if (!buckets.size) return;
    // resolves when nothing within reach is left to build (squares out of reach wait for the camera, see pump); the source copies go then too
    const allIn = new Promise<void>((resolve) => this.idleWaiters.push(resolve));
    this.clearNorm.push(() => { for (const ng of normCache.values()) ng.dispose(); normCache.clear(); });
    for (const b of buckets.values()) b.merge = () => mergeBucket(b);
    const mergeBucket = (b: Bucket): void => {
      resetBounds();
      const colours = Boolean((b.material as THREE.MeshStandardMaterial).vertexColors);
      if (this.sinkRaw && !this.sinkTwins) {
        const pieces: { geometry: THREE.BufferGeometry; key: string; matrix: THREE.Matrix4; auxY: number }[][] = [[]]; let sum = 0;
        for (const it of b.items) {
          const ng = getNorm(it.geometry, colours), vc = ng.getAttribute('position').count, me = it.matrix.elements;
          if (sum > 0 && sum + vc > maxVerts) { pieces.push([]); sum = 0; }
          const sd = Math.floor((Math.abs(Math.sin(me[12] * 12.9898 + me[14] * 78.233) * 43758.5453) % 1) * CITY_SEED_LEVELS);
          pieces[pieces.length - 1].push({ geometry: ng, key: it.geometry.uuid + (colours ? '|c' : ''), matrix: it.matrix, auxY: sd * CITY_SEED_STEP - me[13] });
          sum += vc;
        }
        const drops = this.sinkRaw(pieces, b.material, b.castShadow, b.maxDist);
        if (drops) { b.drops.push(...drops); this.merged.push(b); this.nearOnly.built++; return; }
      }
      let geos: THREE.BufferGeometry[] = [];
      let vSum = 0;
      for (let i = 0; i < b.items.length; i++) {
        const it = b.items[i];
        const ng = getNorm(it.geometry, colours);
        const vc = ng.getAttribute('position').count;
        if (geos.length > 0 && vSum + vc > maxVerts) {
          flush(geos, b.material, b.castShadow, b.maxDist, b.drawKey, b.meshes, b.drops);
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
      flush(geos, b.material, b.castShadow, b.maxDist, b.drawKey, b.meshes, b.drops);
      this.merged.push(b); this.nearOnly.built++;
    };
    this.queue.push(...buckets.values());
    this.budgetFor = typeof msBudget === 'number' ? () => msBudget : msBudget;
    void this.pump(this.budgetFor);
    await allIn;
  }

  private async pump(budgetFor: (frameMs: number) => number): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    let t0 = performance.now(), budget = budgetFor(16);
    // Pre-sort queue descending by min distSq (closest at tail -> O(1) pop instead of O(N^2) linear scan!)
    let sortedLen = -1, sortRx = NaN, sortRz = NaN, sortFx = NaN, sortFz = NaN, sortHasR = false, sortHasF = false;
    const ensureSorted = (f: { x: number; z: number } | null, r: { x: number; z: number } | null): void => {
      const hasF = !!f, hasR = !!r;
      const moved = hasF !== sortHasF || hasR !== sortHasR
        || (f && ((f.x - sortFx) ** 2 + (f.z - sortFz) ** 2 > 14400))
        || (r && ((r.x - sortRx) ** 2 + (r.z - sortRz) ** 2 > 14400));
      if (this.queue.length > sortedLen || moved) {
        for (let i = 0; i < this.queue.length; i++) {
          const q = this.queue[i];
          q.sortDist = (f || r) ? Math.min(f ? this.distSq(q, f) : Infinity, r ? this.distSq(q, r) : Infinity) : 0;
        }
        if (f || r) this.queue.sort((a, b) => (b.sortDist ?? 0) - (a.sortDist ?? 0));
        sortedLen = this.queue.length;
        sortHasF = hasF; sortHasR = hasR;
        sortFx = f ? f.x : NaN; sortFz = f ? f.z : NaN;
        sortRx = r ? r.x : NaN; sortRz = r ? r.z : NaN;
      }
    };
    while (this.queue.length) {
      const f = this.focus(), r = this.ref;
      ensureSorted(f, r);
      const b = this.queue[this.queue.length - 1];
      const best = (f || r) ? Math.min(f ? this.distSq(b, f) : Infinity, r ? this.distSq(b, r) : Infinity) : Infinity;
      if (best > this.reach * this.reach && best !== Infinity) break;   // the nearest square left is out of reach: wait for the camera (update restarts this)
      this.queue.pop();
      sortedLen = Math.min(sortedLen, this.queue.length);
      try { b.merge(); } catch (e) { console.warn('CityCellBatches: skipped cell', e); }
      if (this.queue.length && performance.now() - t0 >= budget) {
        if (this.nearWaiters.length && !this.nearLeft()) for (const w of this.nearWaiters.splice(0)) w();
        await new Promise<void>((res) => requestAnimationFrame(() => res()));
        const now = performance.now();
        budget = budgetFor(now - t0);
        t0 = now;
      }
    }
    if (this.nearWaiters.length && !this.nearLeft()) for (const w of this.nearWaiters.splice(0)) w();
    this.pumping = false;
    this.nearOnly.waiting = this.queue.length;
    for (const c of this.clearNorm) c();
    for (const w of this.idleWaiters.splice(0)) w();
  }
  private budgetFor: (frameMs: number) => number = () => 6;

  /** every so often: build squares that came within reach, give back the ones well out of it */
  private keepNear(): void {
    const r = this.ref;
    if (!r || this.pages || this.reach === Infinity) return;
    const out = (this.reach + 700) ** 2;                                // well past the reach, so a camera on the edge does not build and release in turn
    const f = this.focus();
    let gone: Set<THREE.Mesh> | null = null;
    for (let i = this.merged.length - 1; i >= 0; i--) {
      const b = this.merged[i];
      if (this.distSq(b, r) <= out) continue;
      if (f && this.distSq(b, f) <= out) continue;                      // the same reach around where the player is headed, or pump would build it straight back
      gone ??= new Set();
      for (const m of b.meshes) { gone.add(m); this.group.remove(m); m.geometry.dispose(); }
      for (const d of b.drops) d();
      b.meshes = []; b.drops = [];
      this.merged[i] = this.merged[this.merged.length - 1]; this.merged.pop();
      this.queue.push(b); this.nearOnly.released++;
    }
    if (gone) { const g = gone; this.cells = this.cells.filter((c) => !g.has(c.mesh)); }
    this.nearOnly.waiting = this.queue.length;
    if (this.queue.length && !this.pumping) void this.pump(this.budgetFor);
  }

  update(camera: THREE.Camera, viewDist = this.viewDist, shadowDist = this.shadowDist): void {
    (this.ref ??= { x: 0, z: 0 }).x = camera.position.x; this.ref.z = camera.position.z;
    const prevReach = this.prevReach;
    this.reach = Number.isFinite(viewDist) ? viewDist + this.keepMargin : Infinity;
    this.prevReach = this.reach;
    const dxKeep = camera.position.x - this.lastKeepX, dzKeep = camera.position.z - this.lastKeepZ;
    if (++this.ticks % 20 === 0 || this.reach < prevReach || dxKeep * dxKeep + dzKeep * dzKeep > 400 * 400) {
      this.lastKeepX = camera.position.x; this.lastKeepZ = camera.position.z;
      this.keepNear();
    }
    if (!this.cells.length && !this.paged.length) return;
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    const camPos = camera.position;
    if (this.paged.length) {
      // the same rules as the meshes below. Cameras other than this one (probes) get every piece in range when shadows may come from off screen,
      // as three's own per-camera culling gave them; shadow maps get the casters in shadow range, on screen or (offscreenShadows) not.
      for (const s of this.pageSets.values()) s.begin();
      for (let i = 0; i < this.paged.length; i++) {
        const c = this.paged[i], sp = c.piece.sphere;
        const dx = sp.center.x - camPos.x, dy = sp.center.y - camPos.y, dz = sp.center.z - camPos.z;
        const lim = Math.min(viewDist, c.maxDist) + sp.radius + (c.vis ? 45 : 0), d2 = dx * dx + dy * dy + dz * dz;
        const inRange = d2 < lim * lim, onScreen = inRange && this.frustum.intersectsSphere(sp);
        c.vis = this.offscreenShadows ? inRange : onScreen;
        if (!c.vis || !this.usePages) continue;
        const sLim = shadowDist + sp.radius;
        c.set.show(c.piece, onScreen, c.vis, c.baseCastShadow && shadowDist > 0 && d2 < sLim * sLim);
      }
      for (const s of this.pageSets.values()) s.end(camera);
    }
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      const sp = c.sphere;
      const dx = sp.center.x - camPos.x, dy = sp.center.y - camPos.y, dz = sp.center.z - camPos.z;
      const effVd = Math.min(viewDist, c.maxDist);
      const lim = effVd + sp.radius + (c.mesh.visible ? 45 : 0);
      const d2 = dx * dx + dy * dy + dz * dz;
      const vis = !(this.pages && this.usePages) && !(c.twin && this.sinkShown) && d2 < lim * lim && (this.offscreenShadows || this.frustum.intersectsSphere(sp));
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
    for (const s of this.pageSets.values()) s.dispose();
    for (const b of this.merged) { for (const d of b.drops) d(); b.drops = []; }
    this.pageSets.clear(); this.paged = []; this.merged = []; for (const w of this.idleWaiters.splice(0)) w();
    this.group.clear();
    this.cells = [];
    this.instCount = 0;
  }
}
