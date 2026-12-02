import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadKtxOrPlain } from './ktx2';

/**
 * World vehicles built from Kenne's sheets with the car pipeline's high-quality path (games/apex/vehicles: exact sheet views ->
 * fal Hunyuan3D v3.1 Pro (scripts/gamestudio/vehicleBakeoff.ts) -> car/game_ready.py): public/games/apex/vehicles/<id>/ holds lod0-2.glb
 * (geometry), base/nrm/mr maps (KTX2 first, JPG fallback) and wheels.json (where the baked wheels were cut out, so the game's own
 * wheels go in). The shell faces +Z, centred, wheels on y = 0.
 *
 * As scancar.ts's textured shells: glTF UVs put v = 0 at the top, KTX2 cannot flip on upload, so every map keeps flipY off and the flip
 * is in the texture transform; one plain MeshStandardMaterial (G = roughness, B = metalness).
 */
export interface VehicleModel { lod: () => THREE.LOD; wheels: Record<'front' | 'rear', { z: number; r: number; x: number }> | null }
const cache = new Map<string, Promise<VehicleModel | null>>();

export function loadVehicleModel(id: string, opts: { lods?: [number, string][]; lean?: boolean } = {}): Promise<VehicleModel | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  let p = cache.get(id);
  if (p) return p;
  p = (async () => {
    try {
      const dir = `/games/apex/vehicles/${id}/`, size = opts.lean ? 1024 : 2048;
      const prep = (t: THREE.Texture, color: boolean): THREE.Texture => {
        t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1, -1); t.offset.set(0, 1);
        t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t;
      };
      const tex = (name: string, color: boolean): Promise<THREE.Texture> => new Promise((res) => loadKtxOrPlain(`${dir}${name}_${size}.jpg`, (t) => res(prep(t, color))));
      const levels = opts.lods ?? (opts.lean ? [[0, 'lod1'], [40, 'lod2']] : [[0, 'lod0'], [22, 'lod1'], [60, 'lod2']]);
      const loader = new GLTFLoader();
      const [geos, map, nrm, mr, wheels] = await Promise.all([
        Promise.all(levels.map(async ([d, f]) => {
          const gl = await loader.loadAsync(`${dir}${f}.glb`); gl.scene.updateMatrixWorld(true);
          const parts: THREE.BufferGeometry[] = [];
          gl.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) parts.push(m.geometry.clone().applyMatrix4(m.matrixWorld)); });
          return [d, parts] as [number, THREE.BufferGeometry[]];
        })),
        tex('base', true), tex('nrm', false), tex('mr', false),
        fetch(`${dir}wheels.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map, normalMap: nrm, roughnessMap: mr, metalnessMap: mr, roughness: 1, metalness: 1 });
      mat.name = `vehicle-${id}`;
      return {
        wheels,
        lod: () => {
          const lod = new THREE.LOD(); lod.name = `vehicle:${id}`;
          for (const [d, parts] of geos) {
            const g = new THREE.Group();
            for (const geo of parts) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; m.userData.keep = true; g.add(m); }
            lod.addLevel(g, d);
          }
          return lod;
        },
      };
    } catch (err) { console.warn('vehicle model', id, 'failed', err); return null; }
  })();
  cache.set(id, p);
  return p;
}
