// Kenne's Flow sheets made into models (scripts/eraclash3d/flowAssets: built in code to the sheets' real sizes,
// textured from the material sheets, silhouette-scored against the sheet views and turntables, exported as GLB to
// public/games/era-clash/3d/assets/flow/<id>.glb). Each stand-in that one of these replaces keeps its code-built
// mesh as the fallback: the GLB swaps in when it arrives, and a failed load leaves the stand-in where it was.
//
//   ships    warship (ships.ts wako), fishing_boat (ships.ts kobune, otsu.ts big boats), tenma (raft.ts),
//            sengoku_rowboat (otsu.ts small boats), longship + raider_skiff (scenery)
//   props    temple_bell, writing_set, grapple_harpoon, castle_seal, dock_props, katana_wakizashi,
//            knight_sword_shield, staff_beads, raider_kit
//
// Every model's local frame is the one its stand-in used (boats: bow +z, waterline y 0; props: standing on y 0).
// Sockets are named empties in the GLB (katana_grip, katana_tip, grip, tip, strike, …): getObjectByName().
import * as THREE from 'three/webgpu';
import { texture, uv, vec2, color, normalMap } from 'three/tsl';
import { loadGLB } from './core/character';
import { describeSurface } from '../../../playkit/render/plajahSurface';

export const FLOW_DIR = '/games/era-clash/3d/assets/flow/';
export type FlowId = 'warship' | 'fishing_boat' | 'tenma' | 'sengoku_rowboat' | 'longship' | 'raider_skiff'
  | 'temple_bell' | 'writing_set' | 'grapple_harpoon' | 'castle_seal' | 'dock_props' | 'katana_wakizashi'
  | 'knight_sword_shield' | 'staff_beads' | 'raider_kit';

/** The Norse fleet in the fog, as the fleet-lineup sheet sets it (id, x, z; bows +z). */
export const FLEET: [FlowId, number, number][] = [['raider_skiff', -17, 8], ['longship', -7, 4], ['warship', 7, 0]];

/** A glTF material as a node material (the game's renderer is WebGPU, and ships.ts chars its materials by node). */
function toNode(src: THREE.MeshStandardMaterial): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: src.roughness, metalness: src.metalness, side: src.side });
  m.name = src.name;
  m.alphaTest = src.alphaTest; m.transparent = src.transparent; m.opacity = src.opacity;
  m.emissive.copy(src.emissive); m.emissiveIntensity = src.emissiveIntensity; m.emissiveMap = src.emissiveMap;
  if (src.map) {
    const t = src.map, u = uv().mul(vec2(t.repeat.x, t.repeat.y)).add(vec2(t.offset.x, t.offset.y));
    const s = texture(t, u);
    (m as unknown as { flowMap?: THREE.Texture }).flowMap = t;   // ships.ts dresses its own sail in it
    m.colorNode = s.rgb.mul(color(src.color));
    if (src.alphaTest > 0 || src.transparent) m.opacityNode = s.a.mul(src.opacity);
    if (src.normalMap) m.normalNode = normalMap(texture(src.normalMap, u));
    describeSurface(m, { map: t, normalMap: src.normalMap, normalScale: 1, color: src.color });   // the nodes above, for the Plajah renderer
  } else m.color.copy(src.color);
  return m;
}

const shared = new Map<THREE.Material, THREE.MeshStandardNodeMaterial>();
export interface FlowOpts {
  /** Give this copy its own materials, passed through `wrap` (a ship chars on its own); otherwise all copies share. */
  wrap?: (m: THREE.MeshStandardNodeMaterial) => THREE.MeshStandardNodeMaterial;
  /** Cast and receive shadows (default true). */
  shadows?: boolean;
}

/** A fresh copy of a Flow model (the file loads once). Rejects if the GLB is missing. */
export async function flowModel(id: FlowId, o: FlowOpts = {}): Promise<THREE.Group> {
  const g = await loadGLB(FLOW_DIR + id + '.glb');
  const root = g.scene.clone(true) as THREE.Group;
  const own = new Map<THREE.Material, THREE.MeshStandardNodeMaterial>();
  const shadows = o.shadows ?? true;
  root.traverse((n) => {
    const mesh = n as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = shadows;
    const one = (src: THREE.Material) => {
      if ((src as THREE.MeshStandardNodeMaterial).isNodeMaterial) return src;
      const cache = o.wrap ? own : shared;
      let m = cache.get(src);
      if (!m) { m = toNode(src as THREE.MeshStandardMaterial); if (o.wrap) m = o.wrap(m); cache.set(src, m); }
      return m;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
  });
  return root;
}

/**
 * One named node of a Flow model on its own (the bell out of its belfry, the harpoon off its rope), centred on its
 * bounding box at the origin, scaled so it stands `fit` metres tall when given.
 */
export async function flowPart(id: FlowId, node: string, o: FlowOpts & { fit?: number } = {}): Promise<THREE.Group> {
  const root = await flowModel(id, o);
  root.updateMatrixWorld(true);
  const part = root.getObjectByName(node);
  if (!part) throw new Error(`[flow] ${id} has no node ${node}`);
  const inner = new THREE.Group();
  part.matrixWorld.decompose(inner.position, inner.quaternion, inner.scale);
  part.removeFromParent(); part.position.set(0, 0, 0); part.quaternion.identity(); part.scale.set(1, 1, 1);
  inner.add(part);
  const out = new THREE.Group(); out.name = `${id}:${node}`; out.add(inner);
  out.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner), c = box.getCenter(new THREE.Vector3()), h = box.max.y - box.min.y;
  inner.position.sub(c);
  if (o.fit && h > 0) out.scale.setScalar(o.fit / h);
  return out;
}

/** Like swapIn, for one part of a Flow model (flowPart), centred where the stand-in's centre is. */
export function swapPart(parent: THREE.Object3D, standIn: THREE.Object3D[], id: FlowId, node: string, o: FlowOpts & { fit?: number; at?: THREE.Vector3; yaw?: number } = {}) {
  void flowPart(id, node, o).then((m) => {
    if (o.at) m.position.copy(o.at);
    if (o.yaw) m.rotation.y = o.yaw;
    for (const s of standIn) s.visible = false;
    parent.add(m);
  }, (e) => console.warn(`[eraclash3d] flow ${id}:${node} kept the stand-in`, e));
}

/** Swap a stand-in for a Flow model: hides `standIn` (meshes or groups) once the model arrives; keeps them on failure. */
export function swapIn(parent: THREE.Object3D, standIn: THREE.Object3D[], id: FlowId, o: FlowOpts & { at?: THREE.Vector3; yaw?: number; scale?: number; then?: (m: THREE.Group) => void } = {}) {
  void flowModel(id, o).then((m) => {
    if (o.at) m.position.copy(o.at);
    if (o.yaw) m.rotation.y = o.yaw;
    if (o.scale) m.scale.setScalar(o.scale);
    for (const s of standIn) s.visible = false;
    parent.add(m);
    o.then?.(m);
  }, (e) => console.warn(`[eraclash3d] flow ${id} kept the stand-in`, e));
}
