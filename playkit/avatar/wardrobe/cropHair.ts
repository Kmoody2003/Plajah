// cropHair.ts: hair cut to a centimetre or two (buzz, crew, fade, waves, a short natural).
//
// Single hairs standing on the scalp, drawn as slices of the space above it: one mesh of thin layers, in each of which a hair is a dot if it is long enough to
// reach that high. The hairs are placed by where they are on the head, not by the skin's picture, so there is no seam down the back; the line at the brow
// and nape thins out hair by hair instead of following the mesh; and a fade is a fade: shorter, and sparser, toward the ears and neck, over a shadow of
// shaved roots. Two draws (it was thirteen). From further off each dot stands for several hairs, so it does not sparkle.
import * as THREE from 'three/webgpu';
import { attribute, clamp, exp2, float, floor, fract, fwidth, length, log2, max, mix, mx_cell_noise_float, mx_noise_float, normalView, normalize, sin, smoothstep, step, vec3 } from 'three/tsl';
import { REGION, type BodyMap } from './bodyMap';
import { rigidPart } from './garments';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export interface Crop { top: number; fade: number; coil: boolean; ridges?: number }
export interface CropField { verts: number[]; tris: number[]; /** how thick the hair stands, 0…1 */ dense: Float32Array; /** its length, metres */ long: Float32Array; normal: Float32Array }

/** where a crop grows on this head, how thick and how long */
export function cropField(map: BodyMap, c: Crop): CropField {
  const n = map.count, H = map.head, at = new Map<string, number>(), id = new Int32Array(n).fill(-1), head: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = map.region[i]; if ((r !== REGION.scalp && r !== REGION.skin && r !== REGION.neck) || map.pos[i * 3 + 1] < H.chinY - 0.03) continue;
    const k = `${Math.round(map.pos[i * 3] * 1e5)},${Math.round(map.pos[i * 3 + 1] * 1e5)},${Math.round(map.pos[i * 3 + 2] * 1e5)}`, s = at.get(k); if (s === undefined) { at.set(k, i); id[i] = i; head.push(i); } else id[i] = s;      // (one point, where the skin's picture is cut in two)
  }
  const near = new Map<number, Set<number>>(head.map((i) => [i, new Set<number>()])), nor = new Float32Array(n * 3), grow = new Float32Array(n), next = new Float32Array(n);
  for (let i = 0; i < n; i++) if (id[i] >= 0) for (let q = 0; q < 3; q++) nor[id[i] * 3 + q] += map.normal[i * 3 + q];
  const tris: number[] = [];
  for (let k = 0; k < map.index.length; k += 3) { const t = [id[map.index[k]], id[map.index[k + 1]], id[map.index[k + 2]]]; if (t.some((v) => v < 0)) continue; tris.push(...t); for (let q = 0; q < 3; q++) if (t[q] !== t[(q + 1) % 3]) { near.get(t[q])!.add(t[(q + 1) % 3]); near.get(t[(q + 1) % 3])!.add(t[q]); } }
  for (const i of head) grow[i] = map.region[i] === REGION.scalp ? 1 : 0;
  for (let p = 0; p < 4; p++) { for (const i of head) { let s = 0; for (const q of near.get(i)!) s += grow[q]; const m = near.get(i)!.size; next[i] = m ? (grow[i] + s / m) / 2 : grow[i]; } for (const i of head) grow[i] = next[i]; }
  const sm = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const dense0 = new Float32Array(n), long0 = new Float32Array(n);
  for (const i of head) {
    const high = sm(H.eyeL.y - 0.035, H.eyeL.y + 0.075, map.pos[i * 3 + 1]), edge = sm(0.2, 0.85, grow[i]);
    dense0[i] = edge * (1 - c.fade * 0.9 * (1 - high) ** 1.5); long0[i] = c.top * (1 - c.fade * (1 - high)) * (0.35 + 0.65 * edge);
    if (c.ridges) long0[i] *= 0.7 + 0.3 * Math.sin(Math.hypot(map.pos[i * 3] - H.centre.x, (map.pos[i * 3 + 2] - H.centre.z + 0.04) * 0.9) * c.ridges * Math.PI / 0.09);
  }
  const to = new Map<number, number>(), verts: number[] = [], out: number[] = [];
  for (let k = 0; k < tris.length; k += 3) { const t = [tris[k], tris[k + 1], tris[k + 2]]; if (!t.some((v) => dense0[v] > 0.01) || t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue; for (const v of t) { if (!to.has(v)) { to.set(v, verts.length); verts.push(v); } out.push(to.get(v)!); } }
  const normal = new Float32Array(verts.length * 3); verts.forEach((v, j) => { const l = Math.hypot(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]) || 1; for (let q = 0; q < 3; q++) normal[j * 3 + q] = nor[v * 3 + q] / l; });
  return { verts, tris: out, dense: Float32Array.from(verts, (v) => dense0[v]), long: Float32Array.from(verts, (v) => Math.max(0.0008, long0[v])), normal };
}

/** the layers as one mesh: `aRoot` where on the head the hair stands, `aHair` how high this layer is (0…1) and how thick the hair is here */
function layers(map: BodyMap, f: CropField, heights: number[]): THREE.BufferGeometry {
  const V = f.verts.length, pos = new Float32Array(V * heights.length * 3), nor = new Float32Array(pos.length), root = new Float32Array(pos.length), hair = new Float32Array(V * heights.length * 2), idx: number[] = [];
  heights.forEach((t, k) => {
    for (let j = 0; j < V; j++) { const o = k * V + j, v = f.verts[j]; for (let q = 0; q < 3; q++) { root[o * 3 + q] = map.pos[v * 3 + q]; nor[o * 3 + q] = f.normal[j * 3 + q]; pos[o * 3 + q] = map.pos[v * 3 + q] + f.normal[j * 3 + q] * (0.0003 + f.long[j] * t); } hair[o * 2] = t; hair[o * 2 + 1] = f.dense[j]; }
    for (const v of f.tris) idx.push(k * V + v);
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(V * heights.length * 2), 2));
  g.setAttribute('aRoot', new THREE.BufferAttribute(root, 3)); g.setAttribute('aHair', new THREE.BufferAttribute(hair, 2)); g.setIndex(idx); return g;
}

export function buildCrop(map: BodyMap, c: Crop, color: string): THREE.Group {
  const grp = new THREE.Group(); grp.name = 'hair:shell'; const f = cropField(map, c); if (!f.verts.length) return grp;
  const base = new THREE.Color(color), root: N = attribute('aRoot', 'vec3'), hair: N = attribute('aHair', 'vec2'), t: N = hair.x, dense: N = hair.y;
  // the shadow of the roots on the skin
  const under = new THREE.MeshPhysicalNodeMaterial({ color: base.clone(), roughness: 0.8, transparent: true, depthWrite: false }); under.specularIntensity = 0.3;
  under.opacityNode = smoothstep(0.0, 0.9, dense).mul(0.8);
  const shade = rigidPart(map, layers(map, f, [0]), 'head', under, 'hair:roots'); shade.renderOrder = 1; grp.add(shade);
  // the hairs, 1.1 mm apart. One dot for two, four, eight... of them once they are finer than the picture
  const wide: N = max(length(fwidth(root)).mul(900), 1.0), many: N = exp2(floor(log2(wide.mul(1.4)))), curl: N = c.coil ? vec3(sin(t.mul(9).add(root.y.mul(700))), sin(t.mul(8).add(root.z.mul(800))), sin(t.mul(9.5).add(root.x.mul(750)))).mul(t).mul(0.0011) : vec3(0);
  const p: N = root.add(curl).mul(900).div(many), cell: N = floor(p), a: N = mx_cell_noise_float(cell.add(0.5)), b: N = mx_cell_noise_float(cell.add(37.5)), e: N = mx_cell_noise_float(cell.add(91.5));
  const tuft: N = clamp(mx_noise_float(root.mul(c.coil ? 260 : 90)).mul(0.5).add(0.5), 0.0, 1.0), tall: N = mix(0.5, 1.0, b).mul(mix(c.coil ? 0.62 : 0.85, 1.0, tuft)), up: N = t.div(tall);
  const off: N = length(fract(p).sub(vec3(a, b, e).mul(0.4).add(0.3)));
  const mat = new THREE.MeshPhysicalNodeMaterial({ roughness: c.coil ? 0.86 : 0.62, side: THREE.DoubleSide, alphaTest: 0.5 }); mat.specularIntensity = c.coil ? 0.22 : 0.45;
  mat.opacityNode = step(e, dense).mul(step(up, 1.0)).mul(step(off, float(0.78).sub(up.mul(up).mul(0.34))));
  // little light gets down between the hairs; each its own shade
  mat.colorNode = vec3(base.r, base.g, base.b).mul(mix(0.3, 1.25, t.mul(mix(0.7, 1.0, tuft)))).mul(mix(0.75, 1.3, a));
  mat.normalNode = normalize(normalView.add(vec3(a, b, e).sub(0.5).mul(c.coil ? 0.95 : 0.5)));
  const L = Math.max(5, Math.min(16, Math.round(c.top / 0.001))), hairs = rigidPart(map, layers(map, f, Array.from({ length: L }, (_, k) => (k + 1) / L)), 'head', mat, 'hair:crop');
  hairs.castShadow = true; hairs.receiveShadow = true; grp.add(hairs);
  return grp;
}
