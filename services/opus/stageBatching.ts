/**
 * stageBatching.ts — draw-call reduction for the Opus 8.4 concert hall, without changing the look.
 *
 * Measured 2026-12-04 (Intel Arc, ANGLE D3D11): ~3,000 draws in the scene pass, the same again in the
 * BokehPass depth pass and ~340 shadow draws twice per frame — 6,600 draws, 0.25–1.5 s of main-thread
 * time per frame, which starved the audio scheduler. Two tools here:
 *
 *  - `StageMeshBatcher` folds every rigid, opaque mesh of the stage (proxy musicians, chairs, stands,
 *    instruments, piano, venue) into one `THREE.BatchedMesh` per material look. The original meshes
 *    stay in the scene graph as invisible transform nodes (moved to a layer no camera renders), so
 *    every existing animation — `animateMusician`, piano key pivots, trombone slides, bows — keeps
 *    driving them; `sync()` copies their world matrices, visibility and colours into the batches each
 *    frame. Materials that differ only in `color` (each musician's own skin / hair tone, the stand
 *    lamps) share one batch with per-instance colour.
 *
 *  - `mergeFurShellLayers` merges an avatar's fur-shell stack (hair, brows, beard: up to 32 stacked
 *    skinned meshes, each its own material) into one skinned mesh per stack. The per-layer material
 *    values (alpha-test cut, colour, map on/off, sheen, specular) move into vertex attributes and a
 *    small shader patch reads them, so every layer renders as before.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Layer used to park batched originals: no camera (scene, shadow, depth) renders it. */
export const BATCHED_SOURCE_LAYER = 31;

const SKIP_MATERIAL_KEYS = new Set(['uuid', 'name', 'id', 'version', 'userData', 'color', '_listeners', 'type']);

/** A string that is equal for two materials exactly when they render alike apart from `color`; null = never batch. */
export function materialSignature(m: THREE.Material): string | null {
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return null;
  if (m.transparent || m.visible === false) return null;
  if (!/^Mesh(Basic|Lambert|Phong|Standard|Physical|Toon|Matcap)Material$/.test(m.type)) return null;
  const parts: string[] = [m.type];
  const rec = m as unknown as Record<string, unknown>;
  for (const k of Object.keys(rec).sort()) {
    if (SKIP_MATERIAL_KEYS.has(k)) continue;
    const v = rec[k];
    if (v === null || v === undefined) { parts.push(`${k}:-`); continue; }
    const t = typeof v;
    if (t === 'number' || t === 'boolean' || t === 'string') { parts.push(`${k}:${String(v)}`); continue; }
    if (t === 'function') continue;
    const o = v as { isColor?: boolean; isTexture?: boolean; isVector2?: boolean; uuid?: string; getHexString?: () => string; x?: number; y?: number };
    if (o.isColor) { parts.push(`${k}:${(v as THREE.Color).getHexString()}`); continue; }
    if (o.isTexture) { parts.push(`${k}:${o.uuid}`); continue; }
    if (o.isVector2) { parts.push(`${k}:${o.x},${o.y}`); continue; }
    if (Array.isArray(v)) {
      // number tuples (`iridescenceThicknessRange`) are part of the look; anything else (clipping planes) is not batched
      if (v.every((x) => typeof x === 'number')) { parts.push(`${k}:${v.join(',')}`); continue; }
      if (v.length > 0) return null;
      continue;
    }
    if ((v as THREE.Euler).isEuler) { const e = v as THREE.Euler; parts.push(`${k}:${e.x},${e.y},${e.z}`); continue; }
    try { parts.push(`${k}:${JSON.stringify(v)}`); } catch { return null; }
  }
  return parts.join('|');
}

function geometrySignature(g: THREE.BufferGeometry): string | null {
  if (g.morphAttributes && Object.keys(g.morphAttributes).length > 0) return null;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return null;
  if (!g.getAttribute('position')) return null;
  const parts: string[] = [g.index ? 'idx' : 'noidx'];
  for (const name of Object.keys(g.attributes).sort()) {
    const a = g.attributes[name] as THREE.BufferAttribute;
    if ((a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return null;
    parts.push(`${name}:${a.itemSize}:${a.normalized ? 1 : 0}:${a.array.constructor.name}`);
  }
  return parts.join('|');
}

interface BatchEntry {
  mesh: THREE.Mesh;
  batch: THREE.BatchedMesh;
  id: number;
  mirrored: boolean;
  /** Source of the per-instance colour when the batch merged several material objects. */
  colorSrc: THREE.Color | null;
  lastColor: number;
  lastVisible: boolean;
  lastMatrix: Float32Array;
  layersMask: number;
}

const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);

export interface StageBatchStats {
  batches: number;
  instances: number;
  sourceMeshes: number;
  skipped: number;
  buildMs: number;
  collectMs?: number;
  /** why meshes stayed unbatched (debug) */
  skipReasons: Record<string, number>;
}

interface LiveGroup {
  batch: THREE.BatchedMesh;
  /** the material the batch draws with when it holds one material object (no per-instance colour) */
  sourceMaterial: THREE.Material;
  perInstanceColor: boolean;
  mirrored: boolean;
  geometryIds: Map<THREE.BufferGeometry, number>;
}

interface Candidate { mesh: THREE.Mesh; key: string; material: THREE.Material; mirrored: boolean }

export class StageMeshBatcher {
  private batches: THREE.BatchedMesh[] = [];
  private entries: BatchEntry[] = [];
  private readonly batchedMeshes = new Set<THREE.Mesh>();
  private liveGroups = new Map<string, LiveGroup>();
  private ownMaterials: THREE.Material[] = [];
  private readonly matSigs = new WeakMap<THREE.Material, string | null>();
  private readonly geoSigs = new WeakMap<THREE.BufferGeometry, string | null>();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();
  private visCache = new Map<THREE.Object3D, boolean>();
  stats: StageBatchStats = { batches: 0, instances: 0, sourceMeshes: 0, skipped: 0, buildMs: 0, skipReasons: {} };

  constructor(private readonly parent: THREE.Object3D) {}

  /** Walk `roots` and sort every batchable mesh by look; `why` collects the reasons the rest stay apart. */
  private collect(roots: readonly THREE.Object3D[], exclude: ReadonlySet<THREE.Object3D>, why: (r: string) => void): Candidate[] {
    const out: Candidate[] = [];
    const visit = (o: THREE.Object3D) => {
      if (exclude.has(o) || o.userData?.noBatch) return;
      const m = o as THREE.Mesh;
      if (m.isMesh && !this.batchedMeshes.has(m) && !(m as THREE.SkinnedMesh).isSkinnedMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as unknown as THREE.BatchedMesh).isBatchedMesh) {
        const mat = m.material;
        const ok = !Array.isArray(mat) && m.onBeforeRender === THREE.Object3D.prototype.onBeforeRender && m.layers.mask === 1;
        let ms: string | null = null;
        if (ok) {
          const mm = mat as THREE.Material;
          if (this.matSigs.has(mm)) ms = this.matSigs.get(mm)!;
          else { ms = materialSignature(mm); this.matSigs.set(mm, ms); }
        }
        let gs: string | null = null;
        if (ms) {
          if (this.geoSigs.has(m.geometry)) gs = this.geoSigs.get(m.geometry)!;
          else { gs = geometrySignature(m.geometry); this.geoSigs.set(m.geometry, gs); }
        }
        if (ms && gs) {
          const material = mat as THREE.Material;
          const mirrored = material.side !== THREE.DoubleSide && m.matrixWorld.determinant() < 0;
          const key = `${ms}#${gs}#${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}${mirrored ? 'M' : ''}#${m.renderOrder}`;
          out.push({ mesh: m, key, material, mirrored });
        } else {
          const mm = mat as THREE.Material;
          why(!ok ? (Array.isArray(mat) ? 'multi-material' : m.layers.mask !== 1 ? 'layers' : 'onBeforeRender')
            : !ms ? `material:${mm.type}${mm.transparent ? ':transparent' : ''}${mm.visible === false ? ':invisible' : ''}${mm.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile ? ':custom' : ''}`
              : 'geometry');
        }
      }
      for (const c of o.children) visit(c);
    };
    for (const r of roots) visit(r);
    return out;
  }

  private addEntry(g: LiveGroup, m: THREE.Mesh): void {
    const batch = g.batch;
    let geoId = g.geometryIds.get(m.geometry);
    if (geoId === undefined) {
      const v = m.geometry.getAttribute('position').count;
      const i = m.geometry.index ? m.geometry.index.count : 0;
      if (batch.unusedVertexCount < v || batch.unusedIndexCount < i) {
        const usedV = (batch as unknown as { _maxVertexCount: number })._maxVertexCount - batch.unusedVertexCount;
        const usedI = (batch as unknown as { _maxIndexCount: number })._maxIndexCount - batch.unusedIndexCount;
        batch.setGeometrySize(Math.ceil((usedV + v) * 1.5), Math.max(1, Math.ceil((usedI + i) * 1.5)));
      }
      geoId = batch.addGeometry(m.geometry);
      g.geometryIds.set(m.geometry, geoId);
    }
    if (batch.instanceCount >= batch.maxInstanceCount) batch.setInstanceCount(Math.ceil(batch.maxInstanceCount * 1.5) + 4);
    const id = batch.addInstance(geoId);
    const colorSrc = g.perInstanceColor ? ((m.material as THREE.MeshStandardMaterial).color ?? null) : null;
    this.entries.push({
      mesh: m, batch, id, mirrored: g.mirrored, colorSrc, lastColor: -1, lastVisible: true,
      lastMatrix: new Float32Array(16).fill(NaN), layersMask: m.layers.mask,
    });
    this.batchedMeshes.add(m);
    m.layers.set(BATCHED_SOURCE_LAYER);
  }

  /**
   * (Re)build all batches from the meshes under `roots`. Call with an up-to-date world matrix
   * (the caller runs `scene.updateMatrixWorld()` first). `exclude` subtrees stay as they are.
   */
  rebuild(roots: readonly THREE.Object3D[], exclude: ReadonlySet<THREE.Object3D> = new Set()): StageBatchStats {
    const t0 = performance.now();
    this.clear();
    const reasons: Record<string, number> = {};
    const why = (r: string) => { reasons[r] = (reasons[r] ?? 0) + 1; };
    const candidates = this.collect(roots, exclude, why);
    const collectMs = performance.now() - t0;

    const byKey = new Map<string, Candidate[]>();
    for (const c of candidates) {
      let list = byKey.get(c.key);
      if (!list) { list = []; byKey.set(c.key, list); }
      list.push(c);
    }

    for (const [key, list] of byKey) {
      // A batch of one saves nothing.
      if (list.length < 2) { why(`single:${list[0].material.type}`); continue; }
      const mats = new Set(list.map((c) => c.material));
      const seen = new Set<THREE.BufferGeometry>();
      let vtx = 0;
      let idx = 0;
      for (const c of list) {
        const geo = c.mesh.geometry;
        if (seen.has(geo)) continue;
        seen.add(geo);
        vtx += geo.getAttribute('position').count;
        idx += geo.index ? geo.index.count : 0;
      }
      const first = list[0];
      const perInstanceColor = mats.size > 1;
      let material = first.material;
      if (perInstanceColor) {
        material = first.material.clone();
        (material as THREE.MeshStandardMaterial).color?.setRGB(1, 1, 1);
        this.ownMaterials.push(material);
      }
      // Headroom so avatars mounted later (their instruments) can join without a rebuild.
      const batch = new THREE.BatchedMesh(Math.ceil(list.length * 1.25) + 4, Math.ceil(vtx * 1.25), Math.max(1, Math.ceil(idx * 1.25)), material);
      batch.name = `stageBatch:${first.material.type}:${list.length}`;
      batch.frustumCulled = false; // instances move; per-instance culling still runs
      batch.perObjectFrustumCulled = true;
      batch.sortObjects = true;
      batch.castShadow = first.mesh.castShadow;
      batch.receiveShadow = first.mesh.receiveShadow;
      batch.renderOrder = first.mesh.renderOrder;
      if (first.mirrored) {
        // Mirrored instances need the opposite winding; a mirrored batch transform makes the renderer
        // flip the front face, and each instance matrix carries the inverse mirror.
        batch.scale.x = -1;
      }
      batch.updateMatrixWorld(true);
      const g: LiveGroup = { batch, sourceMaterial: first.material, perInstanceColor, mirrored: first.mirrored, geometryIds: new Map() };
      for (const c of list) this.addEntry(g, c.mesh);
      this.liveGroups.set(key, g);
      this.batches.push(batch);
      this.parent.add(batch);
    }

    const skipped = Object.values(reasons).reduce((a, b) => a + b, 0);
    this.stats = {
      batches: this.batches.length, instances: this.entries.length, sourceMeshes: this.entries.length, skipped,
      buildMs: Number((performance.now() - t0).toFixed(1)), collectMs: Number(collectMs.toFixed(1)), skipReasons: reasons,
    };
    this.sync(true);
    return this.stats;
  }

  /**
   * Add the meshes under `roots` to the existing batches (no rebuild): for content mounted later,
   * e.g. a hydrated avatar's instrument. Meshes with no matching batch keep drawing on their own.
   */
  add(roots: readonly THREE.Object3D[]): number {
    let added = 0;
    for (const c of this.collect(roots, new Set(), () => {})) {
      const g = this.liveGroups.get(c.key);
      if (!g) continue;
      if (!g.perInstanceColor && c.material !== g.sourceMaterial) continue;
      this.addEntry(g, c.mesh);
      added++;
    }
    this.stats.instances = this.entries.length;
    this.stats.sourceMeshes = this.entries.length;
    return added;
  }

  /** Copy world matrices, visibility and colours of the source meshes into the batches. */
  sync(force = false): void {
    const vis = this.visCache;
    vis.clear();
    const isVisible = (o: THREE.Object3D): boolean => {
      const hit = vis.get(o);
      if (hit !== undefined) return hit;
      const v = o.visible && (o.parent ? isVisible(o.parent) : true);
      vis.set(o, v);
      return v;
    };
    for (const e of this.entries) {
      const m = e.mesh;
      const visible = isVisible(m);
      if (visible !== e.lastVisible || force) {
        e.batch.setVisibleAt(e.id, visible);
        e.lastVisible = visible;
      }
      if (!visible) continue;
      const src = m.matrixWorld.elements;
      const last = e.lastMatrix;
      let changed = force;
      if (!changed) {
        for (let i = 0; i < 16; i++) {
          if (last[i] !== src[i]) { changed = true; break; }
        }
      }
      if (changed) {
        last.set(src);
        if (e.mirrored) e.batch.setMatrixAt(e.id, this.tmpMat.multiplyMatrices(MIRROR, m.matrixWorld));
        else e.batch.setMatrixAt(e.id, m.matrixWorld);
      }
      if (e.colorSrc) {
        const hex = e.colorSrc.getHex();
        if (hex !== e.lastColor || force) {
          e.lastColor = hex;
          e.batch.setColorAt(e.id, this.tmpColor.copy(e.colorSrc));
        }
      }
    }
  }

  /** Put the original meshes back and free the batches. */
  clear(): void {
    for (const e of this.entries) e.mesh.layers.mask = e.layersMask;
    for (const b of this.batches) {
      b.removeFromParent();
      b.dispose();
    }
    for (const m of this.ownMaterials) m.dispose();
    this.batchedMeshes.clear();
    this.liveGroups.clear();
    this.entries = [];
    this.batches = [];
    this.ownMaterials = [];
  }

  dispose(): void {
    this.clear();
  }
}

// ── fur-shell stacks ────────────────────────────────────────────────────────────────────────────

const LAYER_NAME = /^(.*):(\d+)$/;

function sameSkin(a: THREE.SkinnedMesh, b: THREE.SkinnedMesh): boolean {
  if (a.skeleton === b.skeleton) return a.bindMatrix.equals(b.bindMatrix);
  const ab = a.skeleton.bones;
  const bb = b.skeleton.bones;
  if (ab.length !== bb.length) return false;
  for (let i = 0; i < ab.length; i++) if (ab[i] !== bb[i]) return false;
  for (let i = 0; i < ab.length; i++) if (!a.skeleton.boneInverses[i].equals(b.skeleton.boneInverses[i])) return false;
  return a.bindMatrix.equals(b.bindMatrix);
}

/**
 * Merge each stack of fur-shell layers (`<name>:1 … <name>:N`, skinned, same skeleton, same parent)
 * under `root` into a single skinned mesh. Returns the number of meshes removed.
 */
export function mergeFurShellLayers(root: THREE.Object3D): number {
  const stacks = new Map<string, THREE.SkinnedMesh[]>();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || !m.parent) return;
    const match = LAYER_NAME.exec(m.name);
    if (!match) return;
    const mat = m.material as THREE.MeshPhysicalMaterial;
    if (Array.isArray(mat) || !mat.isMeshPhysicalMaterial || !mat.vertexColors || mat.transparent) return;
    if (!m.geometry.getAttribute('color') || m.geometry.getAttribute('color').itemSize !== 4) return;
    if (m.morphTargetInfluences && m.morphTargetInfluences.length > 0) return;
    const key = `${m.parent.uuid}|${match[1]}`;
    let list = stacks.get(key);
    if (!list) { list = []; stacks.set(key, list); }
    list.push(m);
  });

  let removed = 0;
  for (const list of stacks.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => Number(LAYER_NAME.exec(a.name)![2]) - Number(LAYER_NAME.exec(b.name)![2]));
    const first = list[0];
    if (!list.every((m) => sameSkin(first, m))) continue;
    const sig = geometrySignature(first.geometry);
    if (!sig || !list.every((m) => geometrySignature(m.geometry) === sig)) continue;

    // Top layer: has the strand map and the full sheen; it is the template for the merged material.
    const top = list[list.length - 1].material as THREE.MeshPhysicalMaterial;
    const withMap = list.find((m) => (m.material as THREE.MeshPhysicalMaterial).map)?.material as THREE.MeshPhysicalMaterial | undefined;

    const geos: THREE.BufferGeometry[] = [];
    for (const m of list) {
      const mat = m.material as THREE.MeshPhysicalMaterial;
      const g = m.geometry.clone();
      const n = g.getAttribute('position').count;
      const col = g.getAttribute('color') as THREE.BufferAttribute;
      const c = mat.color;
      for (let i = 0; i < n; i++) col.setXYZ(i, col.getX(i) * c.r, col.getY(i) * c.g, col.getZ(i) * c.b);
      // x: alpha-test cut (-1 = none, the solid core layers), y: strand map on/off, z: sheen, w: specular
      const layer = new Float32Array(n * 4);
      const cut = mat.alphaTest > 0 ? mat.alphaTest : -1;
      for (let i = 0; i < n; i++) {
        layer[i * 4] = cut;
        layer[i * 4 + 1] = mat.map ? 1 : 0;
        layer[i * 4 + 2] = mat.sheen;
        layer[i * 4 + 3] = mat.specularIntensity;
      }
      g.setAttribute('furLayer', new THREE.BufferAttribute(layer, 4));
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;

    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: withMap?.map ?? null,
      side: top.side,
      roughness: top.roughness,
      metalness: top.metalness,
      sheen: 1,
      sheenRoughness: top.sheenRoughness,
      sheenColor: top.sheenColor.clone(),
      specularIntensity: 1,
      vertexColors: true,
    });
    mat.name = `${first.name.replace(LAYER_NAME, '$1')}:merged`;
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 furLayer;\nvarying vec4 vFurLayer;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFurLayer = furLayer;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vFurLayer;')
        .replace('#include <map_fragment>', '#ifdef USE_MAP\n\tdiffuseColor *= mix( vec4( 1.0 ), texture2D( map, vMapUv ), vFurLayer.y );\n#endif')
        .replace('#include <alphatest_fragment>', 'if ( diffuseColor.a < vFurLayer.x ) discard;')
        .replace('float specularIntensityFactor = specularIntensity;', 'float specularIntensityFactor = vFurLayer.w;')
        .replace('material.sheenColor = sheenColor;', 'material.sheenColor = sheenColor * vFurLayer.z;');
    };
    mat.customProgramCacheKey = () => 'opus-fur-merged';

    const out = new THREE.SkinnedMesh(merged, mat);
    out.name = mat.name;
    out.position.copy(first.position);
    out.quaternion.copy(first.quaternion);
    out.scale.copy(first.scale);
    out.bind(first.skeleton, first.bindMatrix);
    out.bindMode = first.bindMode;
    out.frustumCulled = first.frustumCulled;
    out.receiveShadow = first.receiveShadow;
    out.castShadow = false; // a few millimetres of hair; the head under it casts the shadow
    out.renderOrder = first.renderOrder;
    first.parent!.add(out);

    for (const m of list) {
      const lm = m.material as THREE.MeshPhysicalMaterial;
      m.removeFromParent();
      m.geometry.dispose();
      if (lm.map && lm.map !== mat.map) lm.map.dispose();
      lm.dispose();
      removed++;
    }
    removed--;
  }
  return removed;
}

/**
 * Within one avatar, merge skinned parts that share the skeleton, the parent transform and a
 * material look that differs only in colour (shoes and soles left/right, collars, jewellery...).
 * The colour moves into a vertex colour so each part keeps its own. `keep` meshes are left alone
 * (the body with its live face morphs, the eyes with their gaze uniforms). Returns meshes removed.
 */
export function mergeSkinnedSameLook(root: THREE.Object3D, keep: ReadonlySet<THREE.Object3D>): number {
  const groups = new Map<string, THREE.SkinnedMesh[]>();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || !m.parent || keep.has(m)) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (Array.isArray(mat) || mat.vertexColors || !mat.color) return;
    if (m.morphTargetInfluences && m.morphTargetInfluences.length > 0) return;
    if (m.geometry.getAttribute('color')) return;
    const ms = materialSignature(mat);
    const gs = ms ? geometrySignature(m.geometry) : null;
    if (!ms || !gs) return;
    m.updateMatrix();
    const key = `${m.parent.uuid}|${m.matrix.elements.join(',')}|${ms}|${gs}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}|${m.bindMode}|${m.renderOrder}`;
    let list = groups.get(key);
    if (!list) { list = []; groups.set(key, list); }
    list.push(m);
  });

  let removed = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const first = list[0];
    const same = list.filter((m) => sameSkin(first, m));
    if (same.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const m of same) {
      const g = m.geometry.clone();
      const n = g.getAttribute('position').count;
      const c = (m.material as THREE.MeshStandardMaterial).color;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mat = (first.material as THREE.MeshStandardMaterial).clone();
    mat.color.setRGB(1, 1, 1);
    mat.vertexColors = true;
    const out = new THREE.SkinnedMesh(merged, mat);
    out.name = same.map((m) => m.name).join('+');
    out.position.copy(first.position);
    out.quaternion.copy(first.quaternion);
    out.scale.copy(first.scale);
    out.bind(first.skeleton, first.bindMatrix);
    out.bindMode = first.bindMode;
    out.frustumCulled = first.frustumCulled;
    out.castShadow = first.castShadow;
    out.receiveShadow = first.receiveShadow;
    out.renderOrder = first.renderOrder;
    first.parent!.add(out);
    const mats = new Set<THREE.Material>();
    for (const m of same) {
      m.removeFromParent();
      m.geometry.dispose();
      mats.add(m.material as THREE.Material);
      removed++;
    }
    // Materials may be shared with parts that were not merged; only free the ones no longer used.
    const stillUsed = new Set<THREE.Material>();
    root.traverse((o) => { const mm = (o as THREE.Mesh).material; if (mm && !Array.isArray(mm)) stillUsed.add(mm); });
    for (const m of mats) if (!stillUsed.has(m)) m.dispose();
    removed--;
  }
  return removed;
}
