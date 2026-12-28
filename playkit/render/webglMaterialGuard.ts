/**
 * Keeps a WebGL game alive when a WebGPU-only (node) material reaches it.
 *
 * THREE.WebGLRenderer has no program for a NodeMaterial: the first draw throws "Cannot read properties of undefined (reading
 * 'replace')" out of the frame, the frame never asks for the next one, and the game freezes for good. On a Quest 3S that was
 * Apex's race intro (2026-12-27). The real fix is always to not build such a material on WebGL; this is the net under it:
 * after a throw, every node material left in the scene is swapped for a plain one that looks as close as its plain
 * properties allow, and the game goes on.
 *
 * Structural types only, so the module works with any copy of three.js.
 */
import * as THREE from 'three';

type AnyMat = THREE.Material & Record<string, unknown> & { isNodeMaterial?: boolean };

/** Plain properties a node material shares with its WebGL twin. */
const COPY = ['color', 'map', 'normalMap', 'normalScale', 'roughness', 'roughnessMap', 'metalness', 'metalnessMap', 'emissive', 'emissiveMap', 'emissiveIntensity',
  'aoMap', 'aoMapIntensity', 'alphaMap', 'envMap', 'envMapIntensity', 'clearcoat', 'clearcoatRoughness', 'specularIntensity', 'sheen', 'sheenColor', 'sheenRoughness',
  'transparent', 'opacity', 'alphaTest', 'side', 'depthWrite', 'depthTest', 'blending', 'vertexColors', 'fog', 'toneMapped', 'visible', 'name',
  'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'flatShading', 'wireframe', 'size', 'sizeAttenuation'] as const;

const twins = new WeakMap<THREE.Material, THREE.Material>();

/** The plain material that stands in for a node material (one twin per material, so shared materials stay shared). */
export function plainTwin(source: THREE.Material): THREE.Material {
  const src = source as AnyMat;
  if (!src.isNodeMaterial) return source;
  const have = twins.get(source);
  if (have) return have;
  const type = String(src.type ?? '');
  const out = (/Sprite/.test(type) ? new THREE.SpriteMaterial()
    : /Points/.test(type) ? new THREE.PointsMaterial()
      : /Line/.test(type) ? new THREE.LineBasicMaterial()
        : /Physical|SSS/.test(type) ? new THREE.MeshPhysicalMaterial()
          : /Standard/.test(type) ? new THREE.MeshStandardMaterial()
            : /Lambert|Phong|Toon/.test(type) ? new THREE.MeshLambertMaterial()
              : new THREE.MeshBasicMaterial()) as unknown as AnyMat;
  for (const k of COPY) {
    const v = src[k];
    if (v === undefined || v === null || !(k in out)) continue;
    const to = out[k] as { copy?: (o: unknown) => unknown } | undefined;
    if (to && typeof to === 'object' && typeof to.copy === 'function' && !(v as { isTexture?: boolean }).isTexture) to.copy(v);
    else (out as Record<string, unknown>)[k] = v;
  }
  // a glow whose shape lived in its nodes would be a solid block here: leave it out of the picture instead
  if (src.opacityNode && !src.map && !src.alphaMap && src.transparent) out.visible = false;
  twins.set(source, out as unknown as THREE.Material);
  return out as unknown as THREE.Material;
}

/** Swaps every node material under `root` for its plain twin. Returns the names of what was swapped (empty: the error was something else). */
export function healNodeMaterials(root: THREE.Object3D): string[] {
  const names = new Set<string>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    for (const slot of ['material', 'customDepthMaterial', 'customDistanceMaterial'] as const) {
      const cur = (m as unknown as Record<string, THREE.Material | THREE.Material[] | undefined>)[slot];
      if (!cur) continue;
      const fix = (x: THREE.Material): THREE.Material => {
        if (!(x as AnyMat)?.isNodeMaterial) return x;
        names.add(`${o.name || o.parent?.name || o.type}: ${x.name || x.type}`);
        return plainTwin(x);
      };
      const next = Array.isArray(cur) ? (cur.some((x) => (x as AnyMat)?.isNodeMaterial) ? cur.map(fix) : cur) : fix(cur);
      if (next !== cur) (m as unknown as Record<string, unknown>)[slot] = next;
    }
  });
  return [...names];
}

/**
 * Draws a WebGL frame that may not throw. On an error it swaps node materials and lets the next frame try again. An error
 * that has nothing to do with them is reported once per message and the loop still goes on.
 */
export function createWebglFrameGuard(scene: THREE.Object3D, report: (message: string, error: unknown) => void = (m, e) => console.error(m, e)): (draw: () => void) => boolean {
  const said = new Set<string>();
  return (draw) => {
    try { draw(); return true; } catch (error) {
      const healed = healNodeMaterials(scene);
      const what = error instanceof Error ? error.message : String(error);
      const key = healed.length ? healed.join() : what;
      if (!said.has(key)) {
        said.add(key);
        report(healed.length ? `[webgl] a WebGPU-only material reached the WebGL renderer and was replaced: ${healed.slice(0, 8).join(', ')}` : `[webgl] frame draw failed: ${what}`, error);
      }
      return false;
    }
  };
}

/**
 * Keeps skinned figures and moving instances from trailing behind on WebGL when shadows are not drawn every frame.
 *
 * three r184 refreshes a skin once per `info.render.frame`, and raises that number in the middle of render(), between sorting the
 * scene and drawing shadows. A skin refreshed for the shadows is therefore already "done" for the number the next frame starts
 * with. If that next frame draws no shadows, the figure is drawn where it was a frame ago: a driver at 160 km/h hung behind the
 * car. Starting every render on a number of its own costs nothing and ends it.
 */
export function keepSkinsFresh(renderer: THREE.WebGLRenderer): void {
  const r = renderer as THREE.WebGLRenderer & { __skinsFresh?: boolean };
  if (r.__skinsFresh || !(r as { isWebGLRenderer?: boolean }).isWebGLRenderer) return;
  r.__skinsFresh = true;
  const draw = r.render;
  r.render = function (this: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera) { r.info.render.frame++; draw.call(r, scene, camera); };
}
