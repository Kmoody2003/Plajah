// bundles.ts — ?pkbundles: the still parts of the world drawn from WebGPU render bundles (playkit/render/renderBundles.ts).
//
// Why: three r184 pays ~50 µs of main-thread CPU per draw (RenderObject.getMaterialCacheKey, node update, bindings, encoder calls).
// A BundleGroup records its children's draws once into a GPURenderBundle and replays them: only uniforms that changed are refreshed.
// Playkit's installRenderBundles() makes the shadow pass draw a bundle as a plain group (three's shadow material is per object).
//
// three replays a bundle exactly as recorded, without culling it again, so here a bundle is re-recorded whenever the culled list
// three builds for it each frame differs from the recorded one (an object came into view, left it, was hidden, changed material or
// instance count), and while any recorded object has not drawn yet (its shader deferred by the build budget, its pipeline still
// compiling on the GPU's thread). The hierarchy is untouched: existing static groups under the world are promoted in place, so code
// that hides or moves a parent keeps working (moving: the matrices are uniforms, refreshed on replay).
//
// What may be promoted: a group whose meshes are all plain meshes (no skinning, no instancing, no LOD, no onBeforeRender, no
// per-frame warm-up visibility), i.e. buildings, walls, the castle, harbour stone. Characters, boats' crews, grass, trees stay as they are.
import * as THREE from 'three/webgpu';
import { installRenderBundles } from '../../../../playkit/render/renderBundles';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const noop = THREE.Object3D.prototype.onBeforeRender;

export interface WorldBundles { groups: number; meshes: number; records: number; replays: number }

function eligibleMesh(o: AnyObj): boolean {
  if (o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh || o.isLOD || o.isSprite || o.isPoints || o.isLine) return false;
  if (o.onBeforeRender !== noop || o.userData?.warmShow || o.userData?.emptySkip !== undefined) return false;
  if (o.isMesh && (o.morphTargetInfluences || Array.isArray(o.material))) return false;
  return true;
}
/** every object in the subtree may live in a bundle; returns its mesh count, or -1 when something in it may not */
function scan(root: AnyObj): number {
  let meshes = 0, ok = true;
  root.traverse((o: AnyObj) => {
    if (!ok) return;
    if (o.isBundleGroup || o.isLight || o.isCamera || (o !== root && o.isScene)) { ok = false; return; }
    if (o.isMesh || o.isLOD || o.isSprite || o.isPoints || o.isLine) { if (!eligibleMesh(o)) { ok = false; return; } if (o.isMesh) meshes++; }
  });
  return ok ? meshes : -1;
}
function promote(g: AnyObj) {
  g.isBundleGroup = true;
  g.static = true;
  g.version = 0;
  Object.defineProperty(g, 'needsUpdate', { set(v: boolean) { if (v) g.version++; }, configurable: true });
}

/**
 * Once, after the warm-up (shaders built): promote the largest static groups under `root` holding between `min` and `max` meshes.
 * Returns null where bundles do nothing (WebGL backend).
 */
export function bundleWorld(renderer: THREE.WebGPURenderer, root: THREE.Object3D, o: { min?: number; max?: number } = {}): WorldBundles | null {
  const api = installRenderBundles(renderer);
  if (!api) return null;
  const r = renderer as unknown as AnyObj;
  const min = o.min ?? 6, max = o.max ?? 160;
  const stats: WorldBundles = { groups: 0, meshes: 0, records: 0, replays: 0 };

  // top-down: the first group in a branch that fits is promoted, and its branch is done. In a group that doesn't fit (too big, or
  // mixed with figures, instanced grass, LODs), its direct still meshes are gathered into new bundle groups under the same parent
  // (identity transform, so nothing moves), one per CELL m square.
  const CELL = 40, wp = new THREE.Vector3();
  const walk = (g: AnyObj) => {
    const loose: AnyObj[] = [];
    for (const c of [...g.children] as AnyObj[]) {
      if (c.isMesh) { if (!c.children.length && eligibleMesh(c)) loose.push(c); continue; }
      if (!c.children.length) continue;
      const n = scan(c);
      if (n >= min && n <= max) { promote(c); stats.groups++; stats.meshes += n; continue; }
      if (n !== 0) walk(c);   // too big, or something in it may not be bundled: look one level down
    }
    if (loose.length < min) return;
    const cells = new Map<string, AnyObj[]>();
    for (const m of loose) { m.getWorldPosition(wp); const k = `${Math.floor(wp.x / CELL)},${Math.floor(wp.z / CELL)}`; (cells.get(k) ?? cells.set(k, []).get(k)!).push(m); }
    for (const list of cells.values()) {
      if (list.length < 2) continue;
      for (let i = 0; i < list.length; i += max) {
        const bg = new THREE.BundleGroup(); bg.name = `bundle:${g.name || g.type}`;
        g.add(bg);
        for (const m of list.slice(i, i + max)) bg.add(m);   // same parent space: the meshes keep their place
        bg.updateMatrixWorld(true);
        stats.groups++; stats.meshes += Math.min(max, list.length - i);
      }
    }
  };
  walk(root);

  // re-record a bundle when its culled list changed or something in it has not drawn yet
  const seen = new WeakMap<object, { sig: unknown[]; pending: boolean }>();
  const replay = r._renderBundle as (b: AnyObj, s: unknown, l: unknown) => void;
  r._renderBundle = function (this: AnyObj, bundle: AnyObj, sceneRef: unknown, lightsNode: unknown) {
    const group = bundle.bundleGroup as AnyObj, list = bundle.renderList as AnyObj;
    const key = this._bundles.get(group, bundle.camera, this._currentRenderContext);
    let s = seen.get(key);
    const sig: unknown[] = [];
    for (const items of [list.opaque, list.transparent, list.transparentDoublePass] as AnyObj[][]) {
      if (!items) continue;
      for (const it of items) sig.push(it.object, it.material, it.geometry, it.group, it.object.count);
      sig.push(0);
    }
    let changed = !s || s.pending || s.sig.length !== sig.length;
    if (!changed) for (let i = 0; i < sig.length; i++) if (s!.sig[i] !== sig[i]) { changed = true; break; }
    if (changed) { group.version++; stats.records++; } else stats.replays++;
    replay.call(this, bundle, sceneRef, lightsNode);
    if (changed) {
      const data = this.backend.get(key) as AnyObj;
      const pending = (data.renderObjects as AnyObj[] ?? []).some((ro) => !this._pipelines.isReady(ro));
      if (!s) seen.set(key, s = { sig, pending }); else { s.sig = sig; s.pending = pending; }
    }
  };
  return stats;
}
