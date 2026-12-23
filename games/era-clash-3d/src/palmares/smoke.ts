// Smoke as standing columns: one bent, camera-facing strip each, with noise climbing through it. A thread over every cooking
// fire and roof at peace; after the raid, black towers that can be seen from the overlook across the valley.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cross, float, mix, normalize, pow, sin, smoothstep, texture, time, uniform, uv, vec2, vec3 } from 'three/tsl';
import { wind } from '../core/wind';
import { cloudTexture, sunU } from './light';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
export interface Column { at: THREE.Vector3; w: number; h: number }
export function buildSmoke(cols: Column[], o: { black: boolean; density: number; rise: number; lean: number }) {
  const S = 22, base: number[] = [], sz: number[] = [], uvs: number[] = [], idx: number[] = [];
  cols.forEach((c, i) => { const b = i * (S + 1) * 2; for (let j = 0; j <= S; j++) for (const x of [0, 1]) { base.push(c.at.x, c.at.y, c.at.z); sz.push(c.w, c.h, (i * 0.618) % 1); uvs.push(x, (j / S) ** 1.35); } for (let j = 0; j < S; j++) { const a = b + j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(base, 3)); g.setAttribute('sz', new THREE.Float32BufferAttribute(sz, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), b: N = attribute('position', 'vec3'), z: N = attribute('sz', 'vec3'), q: N = uv(), t: N = q.y, strength: N = uniform(1), wd: N = wind.dir;
  const toC: N = (cameraPosition as N).sub(b), side: N = normalize(cross(vec3(0, 1, 0), vec3(toC.x, 0, toC.z))), hm: N = t.mul(z.y);
  const sway: N = sin(hm.mul(0.42).sub(time.mul(o.rise * 0.42)).add(z.z.mul(40))).mul(t).mul(z.x).mul(0.22).add(sin(hm.mul(0.13).sub(time.mul(0.3)).add(z.z.mul(17))).mul(t).mul(z.x).mul(0.35));
  m.positionNode = b.add(vec3(0, hm, 0)).add(vec3(wd.x, 0, wd.y).mul(pow(t, 1.45)).mul(z.y).mul(o.lean)).add(side.mul(q.x.sub(0.5).mul(z.x).mul(pow(t, 0.75).add(0.1)).add(sway)));
  const tx = cloudTexture(), w: N = z.x.mul(pow(t, 0.75).add(0.1)), px: N = q.x.sub(0.5).mul(w), up: N = hm.sub(time.mul(o.rise)), k = o.black ? 0.032 : 0.11;
  const n1: N = texture(tx, vec2(px.mul(k), up.mul(k * 0.62)).add(vec2(z.z, 0))).r, n2: N = texture(tx, vec2(px.mul(k * 2.7), up.mul(k * 1.9)).add(vec2(0.3, z.z))).r, n: N = n1.mul(0.65).add(n2.mul(0.35));
  const edge: N = float(1).sub(pow(q.x.sub(0.5).abs().mul(2), 2)), body: N = smoothstep(0.3, 0.72, n.add(edge.mul(0.34)).sub(0.12).sub(t.mul(0.1))).mul(smoothstep(0, 0.4, edge));
  m.opacityNode = body.mul(smoothstep(0, 0.035, t)).mul(pow(float(1).sub(t), 1.25)).mul(o.density).mul(strength);
  const lit: N = mix(sunU.sky, sunU.low, q.x.mul(0.5).add(0.2)).mul(sunU.amt.mul(0.5).add(0.02));
  m.colorNode = o.black ? mix(vec3(0.028, 0.025, 0.025), sunU.low.mul(0.2), n2.mul(0.55)).add(vec3(0.9, 0.24, 0.04).mul(pow(float(1).sub(t), 22)).mul(0.6)) : lit.mul(n2.mul(0.5).add(0.72));
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.name = o.black ? 'smoke-raid' : 'smoke-hearths'; return mesh;
}
