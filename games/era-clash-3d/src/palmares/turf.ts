// Short grass near the walker: grassField.ts's moving tiles and wind, with finer blades (five to a clump), this place's own
// greens, and the low sun coming through them.
import * as THREE from 'three/webgpu';
import { attribute, uv, vec3, mix, max, pow, dot, normalize, positionWorld, cameraPosition, float, normalView, faceDirection, transformNormalToView } from 'three/tsl';
import { buildGrassField } from '../grassField';
import { sunU } from './light';
import { rng } from './flora';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

function clump() {
  const R = rng(6), p: number[] = [], u: number[] = [], idx: number[] = [], S = 3;
  for (let b = 0; b < 5; b++) {
    const a = b * 2.4, r = b ? 0.05 + R() * 0.13 : 0, x0 = Math.cos(a) * r, z0 = Math.sin(a) * r, yaw = R() * 6.28, h = 0.55 + R() * 0.5, lean = 0.16 + R() * 0.38, w = 0.0085 + R() * 0.005, cx = Math.cos(yaw), cz = Math.sin(yaw), base = p.length / 3;
    for (let i = 0; i <= S; i++) { const t = i / S, hw = w * (1 - t ** 2.2 * 0.92), o = t * t * lean, x = x0 - cz * o, z = z0 + cx * o, y = h * (t - t * t * lean * 0.45); p.push(x - cx * hw, y, z - cz * hw, x + cx * hw, y, z + cz * hw); u.push(0, t, 1, t); }
    for (let i = 0; i < S; i++) { const k = base + i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
export function buildTurf(heightAt: (x: number, z: number) => number, grassAt: (x: number, z: number) => number, perTile: number) {
  const f = buildGrassField(heightAt, grassAt, perTile), blade = clump(), done = new Set<THREE.Material>();
  const v: N = normalize(positionWorld.sub(cameraPosition)), through: N = pow(max(dot(v, sunU.dir), 0), 2.4);
  f.group.traverse((o) => {
    const m = o as THREE.InstancedMesh; if (!m.isInstancedMesh) return;
    const near = !!m.geometry.getAttribute('aTint'), mat = m.material as THREE.MeshStandardNodeMaterial;
    if (near) for (const k of ['position', 'normal', 'uv']) m.geometry.setAttribute(k, blade.getAttribute(k)); if (near) { m.geometry.setIndex(blade.index); m.geometry.boundingSphere = null; }
    if (done.has(mat)) return; done.add(mat);
    const t: N = uv().y, tint: N = near ? attribute('aTint', 'float') : float(0.5);
    const c: N = near ? mix(vec3(0.05, 0.095, 0.02), mix(vec3(0.21, 0.32, 0.075), vec3(0.42, 0.41, 0.17), tint.mul(tint).mul(0.8)), t.mul(0.75).add(t.mul(t).mul(0.25))) : mix((mat.colorNode as N).mul(vec3(0.6, 0.62, 0.42)), vec3(0.16, 0.23, 0.065), 0.45);
    mat.colorNode = c; mat.roughnessNode = float(0.8);
    mat.emissiveNode = c.mul(vec3(1.5, 1.4, 0.55)).mul(sunU.col).mul(sunU.amt).mul(through.mul(1.25).mul(t).add(0.05));
    mat.normalNode = normalize((normalView as N).mul(faceDirection as N).mul(near ? 0.4 : 0.05).add((transformNormalToView as N)(vec3(0, 1, 0)).mul(0.7)));
  });
  return f;
}
