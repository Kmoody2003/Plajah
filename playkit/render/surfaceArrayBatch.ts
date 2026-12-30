/**
 * Hundreds of materials in a handful of draws, with the same pixels (WebGL2: phones, Android XR, Meta Quest).
 *
 * A city's materials mostly differ in one thing: which pictures they wear. On a Quest 3S, Apex drew 335 batches with 298
 * materials, yet they used 24 picture sets and two shaders; changing material that often took 42 of the 70 ms the
 * processor spent on a frame (measured 2026-12-27). Here every picture set is one LAYER of an array texture, each placed
 * object carries its layer number, and everything that shares a shader is one multi-draw.
 *
 * Two more costs of three's BatchedMesh go away with it:
 *  - it tests every instance against every camera (166,000 of them) and uploads its index texture on each draw, and small
 *    uploads in the middle of a frame are slow on Adreno's tiled chips. `update` keeps a list of what is near, only that
 *    list is tested, and the index texture is as small as what can be drawn;
 *  - an instance's layer rides in the unused alpha of the batch colour, so it costs no extra texture read.
 */
import * as THREE from 'three';

export interface SurfacePart { geometry: THREE.BufferGeometry; material: THREE.Material; transforms: THREE.Matrix4[]; castShadow: boolean; maxDist?: number }

const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const;
type Slot = (typeof SLOTS)[number];
type Std = THREE.MeshStandardMaterial;
type Compressed = THREE.CompressedTexture & { mipmaps: { data: Uint8Array; width: number; height: number }[] };

const CHUNKS = ['map_pars_fragment', 'map_fragment', 'normalmap_pars_fragment', 'normal_fragment_maps', 'roughnessmap_pars_fragment', 'roughnessmap_fragment', 'metalnessmap_pars_fragment', 'metalnessmap_fragment'] as const;

/** Rewrites a finished standard-material shader so its four surface pictures are read from array textures at the instance's layer. */
export function readSurfacesFromArrays(sh: { vertexShader: string; fragmentShader: string }): void {
  let f = sh.fragmentShader;
  for (const c of CHUNKS) f = f.split(`#include <${c}>`).join(THREE.ShaderChunk[c]);
  const slots = SLOTS.join('|');
  f = f.replace(new RegExp(`uniform sampler2D (${slots});`, 'g'), 'uniform mediump sampler2DArray $1;')
    .replace(new RegExp(`texture2D\\(\\s*(${slots})\\s*,\\s*([^,()]+?)\\s*\\)`, 'g'), 'texture( $1, vec3( $2, vPkLayer ) )')
    .replace(new RegExp(`textureGrad\\(\\s*(${slots})\\s*,\\s*([^,()]+?)\\s*,`, 'g'), 'textureGrad( $1, vec3( $2, vPkLayer ),');
  const left = f.match(new RegExp(`texture(2D|Grad|Lod|2DLodEXT|2DGradEXT)?\\(\\s*(${slots})\\s*,(?!\\s*vec3\\( [^,]+, vPkLayer)[^\\n]*`));
  if (left) throw new Error(`surfaceArrayBatch: cannot rewrite "${left[0].slice(0, 80)}"`);
  sh.fragmentShader = f.replace('#include <common>', '#include <common>\nflat varying float vPkLayer;');
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nflat varying float vPkLayer;')
    .replace('#include <batching_vertex>', '#include <batching_vertex>\n#ifdef USE_BATCHING_COLOR\n  vPkLayer = floor( getBatchingColor( getIndirectIndex( gl_DrawID ) ).a + 0.5 );\n#endif');
}

const srcKey = (t: THREE.Texture): string => String(t.userData?.srcKey ?? t.source.uuid);

/**
 * Several pictures of one size and format as layers of one texture. Nothing is copied in memory: each layer reads its own picture's data when it uploads.
 *
 * Layers go to the graphics chip a few at a time (`send`). All at once was 700 uploads in one frame and a freeze of 2.5 s a few seconds into a race
 * (Apex, 2026-12-28). A stack that needs more room fills a second, larger texture beside the one in use and changes over when that is complete, so what
 * is on screen never loses its pictures.
 */
class LayerStack {
  /** what the materials wear now */
  texture: THREE.CompressedArrayTexture;
  private next: THREE.CompressedArrayTexture | null = null;
  private readonly layers: Compressed[] = [];
  private inUse = new Set<number>(); private inNext = new Set<number>();
  constructor(private readonly first: Compressed, depth: number, private readonly swap: (was: THREE.Texture, now: THREE.Texture) => void) { this.texture = this.make(depth); }
  private make(depth: number): THREE.CompressedArrayTexture {
    const { first } = this, mips = first.mipmaps.map((m, level) => ({
      width: m.width, height: m.height,
      // three asks for `subarray(layer * bytes, ...)`; hand it that layer's own picture
      data: { BYTES_PER_ELEMENT: 1, subarray: (from: number) => { const size = m.data.byteLength, d = this.layers[Math.round(from / size)].mipmaps[level].data; return d; } } as unknown as Uint8Array,
    }));
    const t = new THREE.CompressedArrayTexture(mips as never, first.mipmaps[0].width, first.mipmaps[0].height, depth, first.format as THREE.CompressedPixelFormat, first.type);
    t.colorSpace = first.colorSpace; t.wrapS = first.wrapS; t.wrapT = first.wrapT; t.magFilter = first.magFilter; t.minFilter = first.minFilter; t.anisotropy = first.anisotropy;
    t.generateMipmaps = false; t.flipY = false;
    // three clears this list after the first mip level and then expects one solid block for the others: keep it until the whole upload is done
    t.clearLayerUpdates = () => { /* see onUpdate */ };
    t.onUpdate = () => t.layerUpdates.clear();
    return t;
  }
  private static depth(t: THREE.Texture): { depth: number } { return t.image as unknown as { depth: number }; }
  /** `depth`: layers of graphics memory to hold */
  set(layer: number, tex: Compressed, depth: number): void {
    this.layers[layer] = tex;
    if (depth <= LayerStack.depth(this.next ?? this.texture).depth) return;
    if (!this.next && !this.inUse.size) { LayerStack.depth(this.texture).depth = depth; return; }            // nothing sent yet: simply start larger
    this.next?.dispose(); this.next = this.make(depth); this.inNext = new Set();
  }
  has(layer: number): boolean { return this.inUse.has(layer); }
  /** Sends up to `n` layers that are not there yet; returns how many it sent. */
  send(renderer: { initTexture(t: THREE.Texture): void }, n: number): number {
    const t = this.next ?? this.texture, there = this.next ? this.inNext : this.inUse; let k = 0;
    for (let i = 0; i < this.layers.length && k < n; i++) if (!there.has(i)) { t.addLayerUpdate(i); there.add(i); k++; }
    if (k) { t.needsUpdate = true; renderer.initTexture(t); }
    if (this.next && there.size === this.layers.length) { const was = this.texture; this.texture = this.next; this.inUse = this.inNext; this.next = null; this.inNext = new Set(); this.swap(was, this.texture); was.dispose(); }
    return k;
  }
  /** after a lost graphics context: every layer again */
  refill(): void { this.next?.dispose(); this.next = null; this.inUse.clear(); this.inNext.clear(); }
  dispose(): void { this.texture.dispose(); this.next?.dispose(); }
}

const shape = (t: Compressed): string => [t.format, t.type, t.colorSpace, t.mipmaps.length, t.mipmaps[0].width, t.mipmaps[0].height, t.wrapS, t.wrapT, t.minFilter, t.magFilter].join();

/** layers added at a time */
const GROW = 8;

/** Picture sets of one shape. */
class SurfaceSheet {
  readonly stacks: Partial<Record<Slot, LayerStack>> = {};
  private readonly ids = new Map<string, number>();
  constructor(readonly capacity: number, private readonly oneRoughMetal: boolean, private readonly swap: (was: THREE.Texture, now: THREE.Texture) => void) {}
  layerOf(m: Std): number {
    const key = SLOTS.map((s) => (s === 'metalnessMap' && this.oneRoughMetal ? '' : m[s] ? srcKey(m[s]!) : '-')).join('|');
    const have = this.ids.get(key);
    if (have !== undefined) return have;
    const id = this.ids.size;
    if (id >= this.capacity) return -1;
    this.ids.set(key, id);
    const depth = Math.min(this.capacity, Math.ceil((id + 1) / GROW) * GROW);       // memory for what is used, not for what could be
    for (const s of SLOTS) {
      const t = m[s] as Compressed | null;
      if (!t || (s === 'metalnessMap' && this.oneRoughMetal)) continue;
      (this.stacks[s] ??= new LayerStack(t, depth, this.swap)).set(id, t, depth);
    }
    if (this.oneRoughMetal) this.stacks.metalnessMap = this.stacks.roughnessMap;
    return id;
  }
  /** every picture of this layer is on the graphics chip */
  has(layer: number): boolean { return Object.values(this.stacks).every((s) => !s || s.has(layer)); }
  each(f: (s: LayerStack) => void): void { new Set(Object.values(this.stacks)).forEach((s) => s && f(s)); }
}

const plainUv = (t: THREE.Texture): boolean => t.repeat.x === 1 && t.repeat.y === 1 && t.offset.x === 0 && t.offset.y === 0 && t.rotation === 0 && t.channel === 0;

/** What must be equal for two materials to share a draw; null = this material cannot join one. */
export function surfaceClass(material: THREE.Material): { shader: string; sheet: string; oneRoughMetal: boolean } | null {
  const m = material as Std;
  if (!m.isMeshStandardMaterial || (m as unknown as { isNodeMaterial?: boolean }).isNodeMaterial || !m.map) return null;
  if (m.transparent || m.alphaTest > 0 || m.vertexColors || m.alphaMap || m.aoMap || m.emissiveMap || m.bumpMap || m.lightMap || m.displacementMap || m.envMap || m.blending !== THREE.NormalBlending) return null;
  const shapes: string[] = [];
  for (const s of SLOTS) {
    const t = m[s] as Compressed | null;
    if (!t) { shapes.push('-'); continue; }
    if (!t.isCompressedTexture || !t.mipmaps?.[0]?.data?.byteLength || !plainUv(t)) return null;
    shapes.push(shape(t));
  }
  // no metalness: whatever the metalness picture says is multiplied by zero, so the roughness picture can stand in for it. Counting those pictures as a
  // difference made 5 sheets (566 MB) of what fits in one
  const oneRoughMetal = !!m.roughnessMap && !!m.metalnessMap && (m.metalness === 0 || srcKey(m.roughnessMap) === srcKey(m.metalnessMap));
  if (oneRoughMetal) shapes[3] = '';
  const sheet = shapes.join('/') + (oneRoughMetal ? '=' : '');
  // the four pictures and the tint are per instance; everything else that reaches the shader is here
  const shader = [m.type, m.customProgramCacheKey(), m.roughness.toFixed(3), m.metalness.toFixed(3), m.emissive.getHexString(), m.emissiveIntensity.toFixed(3), m.normalScale.x.toFixed(2), m.normalScale.y.toFixed(2),
    m.side, m.flatShading, m.depthWrite, m.depthTest, m.colorWrite, m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits, m.fog, m.toneMapped, m.name.includes('hero') ? 'h' : ''].join();
  return { shader, sheet, oneRoughMetal };
}

interface Batch { mesh: THREE.BatchedMesh; ids: Int32Array; spheres: Float32Array; near: Int32Array; nearN: number; maxDist: number; sheet: SurfaceSheet; layers: number[]; ready: boolean }
/** the parts of three's BatchedMesh this module drives itself (three is pinned at 0.184) */
interface Inner { _indirectTexture: THREE.DataTexture; _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number; _visibilityChanged: boolean; _instanceInfo: { geometryIndex: number }[]; _geometryInfo: { start: number; count: number }[] }

const planes = new THREE.Frustum(), projected = new THREE.Matrix4();

export interface SurfaceArrayBatchOptions {
  /** most picture sets one sheet can hold; memory is taken eight layers at a time */
  layers?: number;
  /** same attributes for every geometry in a batch (position, normal, uv, indexed) */
  normalise: (g: THREE.BufferGeometry) => THREE.BufferGeometry;
}

export class SurfaceArrayBatches {
  readonly group = new THREE.Group();
  viewDist = Infinity;
  shadowDist = Infinity;
  /** a thing shows from this many times its own radius (and from 185 m at least), up to `viewDist`: larger, and it is smaller on screen when it first appears */
  sizeReach = 14;
  private readonly batches: Batch[] = [];
  private readonly sheets = new Map<string, SurfaceSheet[]>();
  private readonly materials = new Map<string, Std>();
  private at = new THREE.Vector3(Infinity, 0, 0);
  private atView = -1; private atShadow = -1; private atSize = -1; private dirty = false; private gone = false;
  constructor(private readonly options: SurfaceArrayBatchOptions) { this.group.name = 'surface-array-batches'; }

  get drawCalls(): number { return this.batches.length; }
  get instances(): number { return this.batches.reduce((n, b) => n + b.ids.length, 0); }

  /** Builds the parts that can share draws and returns the rest. `pause` is awaited between steps so a wave never freezes a frame. */
  async append(parts: SurfacePart[], pause: () => Promise<void> | void = () => undefined): Promise<SurfacePart[]> {
    const rest: SurfacePart[] = [];
    const groups = new Map<string, { sheet: SurfaceSheet; material: Std; castShadow: boolean; maxDist: number; items: { part: SurfacePart; layer: number }[] }>();
    for (const part of parts) {
      if (!part.transforms.length) continue;
      const cls = surfaceClass(part.material);
      const m = part.material as Std;
      if (!cls) { rest.push(part); continue; }
      const list = this.sheets.get(cls.sheet) ?? [];
      this.sheets.set(cls.sheet, list);
      let at = list.length - 1, layer = at >= 0 ? list[at].layerOf(m) : -1;
      for (let i = 0; layer < 0 && i < at; i++) { layer = list[i].layerOf(m); if (layer >= 0) at = i; }
      if (layer < 0) { list.push(new SurfaceSheet(this.options.layers ?? 64, cls.oneRoughMetal, this.swapped)); at = list.length - 1; layer = list[at].layerOf(m); }
      const matKey = `${cls.shader}#${cls.sheet}#${at}`;
      let mat = this.materials.get(matKey);
      if (!mat) { mat = this.arrayMaterial(m, list[at]); this.materials.set(matKey, mat); }
      const maxDist = part.maxDist ?? Infinity, key = `${matKey}|${part.castShadow}|${maxDist}`;
      let g = groups.get(key);
      if (!g) groups.set(key, g = { sheet: list[at], material: mat, castShadow: part.castShadow, maxDist, items: [] });
      g.items.push({ part, layer });
    }
    for (const g of groups.values()) await this.build(g, pause);
    return rest;
  }

  private readonly swapped = (was: THREE.Texture, now: THREE.Texture): void => { for (const m of this.materials.values()) for (const s of SLOTS) if (m[s] === was) (m as unknown as Record<string, unknown>)[s] = now; };

  /** Once a frame: sends pictures that wait, `n` at most (one is 1 to 1.4 MB). A batch shows when all of its own are there. */
  send(renderer: { initTexture(t: THREE.Texture): void }, n: number): void {
    let left = n;
    for (const l of this.sheets.values()) for (const sheet of l) sheet.each((s) => { if (left > 0) left -= s.send(renderer, left); });
    if (left === n && this.batches.every((b) => b.ready)) return;
    for (const b of this.batches) if (!b.ready && b.layers.every((i) => b.sheet.has(i))) { b.ready = true; b.mesh.visible = b.nearN > 0; }
  }

  private arrayMaterial(source: Std, sheet: SurfaceSheet): Std {
    const mat = source.clone();
    mat.name = `${source.name || 'surface'} (array)`;
    mat.color.setHex(0xffffff);
    for (const s of SLOTS) if (source[s]) (mat as unknown as Record<string, unknown>)[s] = sheet.stacks[s]!.texture;
    const before = source.onBeforeCompile, key = source.customProgramCacheKey();
    mat.onBeforeCompile = (sh, r) => { before.call(mat, sh, r); readSurfacesFromArrays(sh); };
    mat.customProgramCacheKey = () => `${key}|pk-surface-array`;
    return mat;
  }

  private async build(g: { sheet: SurfaceSheet; material: Std; castShadow: boolean; maxDist: number; items: { part: SurfacePart; layer: number }[] }, pause: () => Promise<void> | void): Promise<void> {
    const shapes = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
    let verts = 0, index = 0, count = 0;
    for (const { part } of g.items) {
      if (!shapes.has(part.geometry)) {
        const n = this.options.normalise(part.geometry);
        shapes.set(part.geometry, n); verts += n.getAttribute('position').count; index += n.index!.count;
        await pause();
      }
      count += part.transforms.length;
    }
    if (this.gone) return;
    const mesh = new THREE.BatchedMesh(count, verts, index, g.material);
    mesh.castShadow = g.castShadow; mesh.receiveShadow = true; mesh.sortObjects = false; mesh.perObjectFrustumCulled = false; mesh.frustumCulled = false;
    const ids = new Map<THREE.BufferGeometry, number>();
    for (const [src, n] of shapes) { ids.set(src, mesh.addGeometry(n)); await pause(); }
    const b: Batch = { mesh, ids: new Int32Array(count), spheres: new Float32Array(count * 4), near: new Int32Array(count), nearN: 0, maxDist: g.maxDist, sheet: g.sheet, layers: [...new Set(g.items.map((i) => i.layer))], ready: false };
    mesh.visible = false;
    const sphere = new THREE.Sphere(), look = new THREE.Vector4();
    let k = 0;
    for (const { part, layer } of g.items) {
      const gid = ids.get(part.geometry)!, bs = shapes.get(part.geometry)!.boundingSphere!, c = (part.material as Std).color;
      look.set(c.r, c.g, c.b, layer);
      for (const t of part.transforms) {
        const id = mesh.addInstance(gid);
        mesh.setMatrixAt(id, t); mesh.setColorAt(id, look);
        sphere.copy(bs).applyMatrix4(t);
        b.ids[k] = id; sphere.center.toArray(b.spheres, k * 4); b.spheres[k * 4 + 3] = sphere.radius; k++;
      }
      await pause();
    }
    for (const n of shapes.values()) n.dispose();
    if (this.gone) { mesh.dispose(); return; }
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    mesh.onBeforeRender = (_r, _s, camera) => this.cull(b, camera);     // the shadow pass comes through here too, with the shadow camera
    this.room(b, 1024);
    this.batches.push(b); this.group.add(mesh); this.dirty = true;
  }

  /** an index texture with room for `n` drawn instances instead of one for every instance there is */
  private room(b: Batch, n: number): void {
    const inner = b.mesh as unknown as Inner, side = Math.ceil(Math.sqrt(Math.min(n, b.ids.length)));
    inner._indirectTexture.dispose();
    inner._indirectTexture = new THREE.DataTexture(new Uint32Array(side * side), side, side, THREE.RedIntegerFormat, THREE.UnsignedIntType);
    inner._indirectTexture.needsUpdate = true;
  }

  private cull(b: Batch, camera: THREE.Camera): void {
    const inner = b.mesh as unknown as Inner;
    planes.setFromProjectionMatrix(projected.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, (camera as THREE.PerspectiveCamera).reversedDepth);
    const eyes = (camera as THREE.ArrayCamera).isArrayCamera;             // both eyes at once: the near list is what is drawn
    if (b.nearN > inner._indirectTexture.image.width ** 2) this.room(b, Math.max(b.nearN, 1024));
    const out = inner._indirectTexture.image.data as unknown as Uint32Array, p = planes.planes, s = b.spheres;
    const bytes = b.mesh.geometry.index!.array.BYTES_PER_ELEMENT;       // 2 in a batch of up to 65,535 vertices: with 4 the small glass towers lost their walls
    let n = 0, changed = false;
    for (let i = 0; i < b.nearN; i++) {
      const k = b.near[i], o = k * 4, x = s[o], y = s[o + 1], z = s[o + 2], r = -s[o + 3];
      if (!eyes) { let out_ = false; for (let q = 0; q < 6; q++) { const pl = p[q], v = pl.normal; if (v.x * x + v.y * y + v.z * z + pl.constant < r) { out_ = true; break; } } if (out_) continue; }
      const id = b.ids[k], info = inner._geometryInfo[inner._instanceInfo[id].geometryIndex];
      inner._multiDrawStarts[n] = info.start * bytes; inner._multiDrawCounts[n] = info.count;
      if (out[n] !== id) { out[n] = id; changed = true; }
      n++;
    }
    inner._multiDrawCount = n; inner._visibilityChanged = false;
    if (changed) inner._indirectTexture.needsUpdate = true;                // the same view twice uploads nothing
  }

  /** Lists what is near enough to matter. Works only when the camera has moved a few metres or a distance changed. */
  update(cam: THREE.Vector3): void {
    if (!this.dirty && this.atView === this.viewDist && this.atShadow === this.shadowDist && this.atSize === this.sizeReach && this.at.distanceToSquared(cam) < 100) return;
    this.dirty = false; this.at.copy(cam); this.atView = this.viewDist; this.atShadow = this.shadowDist; this.atSize = this.sizeReach;
    const vd = this.viewDist, sd = this.shadowDist, slack = 10;
    for (const b of this.batches) {
      const s = b.spheres, capped = Number.isFinite(b.maxDist), eff = Math.min(vd, b.maxDist), casts = b.mesh.castShadow;
      let n = 0;
      for (let i = 0, l = b.ids.length; i < l; i++) {
        const o = i * 4, r = s[o + 3];
        if (eff !== Infinity) {
          const dx = s[o] - cam.x, dz = s[o + 2] - cam.z, far = Math.max(eff, casts ? sd : 0) + r + slack, flat = dx * dx + dz * dz;
          if (flat > far * far) continue;
          // the size-for-distance rule the city has always used (cityBatch.ts)
          const dy = Math.max(0, Math.abs(s[o + 1] - cam.y) - r), dd = Math.sqrt(flat + dy * dy) - r - slack;
          if (!(dd < (capped ? eff : Math.min(eff, Math.max(185, r * this.sizeReach))) || (casts && dd < sd))) continue;
        }
        b.near[n++] = i;
      }
      b.nearN = n; b.mesh.visible = n > 0 && b.ready;
    }
  }

  /** the graphics context came back empty: send the pictures again */
  restore(): void { for (const l of this.sheets.values()) for (const s of l) s.each((x) => x.refill()); for (const b of this.batches) b.ready = b.mesh.visible = false; }

  dispose(): void {
    this.gone = true;
    for (const b of this.batches) b.mesh.dispose();
    for (const m of this.materials.values()) m.dispose();
    for (const l of this.sheets.values()) for (const s of l) s.each((x) => x.dispose());
    this.batches.length = 0; this.materials.clear(); this.sheets.clear(); this.group.clear();
  }
}
