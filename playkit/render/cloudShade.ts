// playkit/render/cloudShade.ts
//
// Clouds shade the land. One field of drifting cloud, the same on the CPU, in three's materials (cloudShadeTsl.ts) and in the Plajah renderer
// (world/pjworld/shaders.ts): given a point in the world it says how much of the sun gets through the cloud between them. The point is followed up
// towards the sun to the cloud's height, so a tower's top and its foot leave the shade at different moments and a low sun throws the shade far off.
//
// The field is worked out from numbers, not read from a picture: Apex's materials are close to the most pictures one shader may read.
// Two sizes of smooth noise and a little of a third; `edge` is how soft the rim is. A cumulus 1200 m up has a rim about 11 m soft from the size of
// the sun alone, and more from its own thin sides.

export interface CloudShadeState {
  /** metres the field has drifted */
  x: number; z: number;
  /** 0..1, the share of the land in shade, roughly */
  cover: number;
  /** 0..1, how much of the sun a cloud takes away. 0 = no clouds, and no cost */
  depth: number;
  /** metres above the world's zero, the size of one cloud in metres, the softness of its rim (in noise units) */
  height: number; size: number; edge: number;
}

export const cloudShadeState = (): CloudShadeState => ({ x: 0, z: 0, cover: 0.4, depth: 0, height: 1200, size: 950, edge: 0.07 });

/** noise level above which there is cloud, for a share of cover (from the measured spread of the field, see cloudShade.test.ts) */
export const cloudLevel = (cover: number): number => 0.5 + 0.29 * (1 - 2 * Math.min(1, Math.max(0, cover)));

/** the eight numbers both renderers read */
export function packCloudShade(s: CloudShadeState, out: Float32Array, at = 0): Float32Array {
  out[at] = s.x; out[at + 1] = s.z; out[at + 2] = cloudLevel(s.cover); out[at + 3] = Math.min(1, Math.max(0, s.depth));
  out[at + 4] = s.height; out[at + 5] = 1 / s.size; out[at + 6] = s.edge; out[at + 7] = 0;
  return out;
}

/** drift with the wind: direction as a unit vector, metres a second */
export function driftClouds(s: CloudShadeState, wx: number, wz: number, speed: number, dt: number): void { s.x += wx * speed * dt; s.z += wz * speed * dt; }

export const CLOUD_NOISE_WGSL = /* wgsl */`
fn pkCloudNoise(q: vec2f) -> f32 {
  let i = floor(q); let f = q - i; let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); let k = bitcast<vec2u>(vec2i(i));
  let x = vec4u(k.x, k.x + 1u, k.x, k.x + 1u) * 374761393u + vec4u(k.y, k.y, k.y + 1u, k.y + 1u) * 668265263u;
  let h = (x ^ (x >> vec4u(13u))) * 1274126177u; let v = vec4f((h ^ (h >> vec4u(16u))) & vec4u(0xffffu)) / 65535.0;
  return mix(mix(v.x, v.y, u.x), mix(v.z, v.w, u.x), u.y);
}`;
/** p = the point, sun = towards the sun, a and b = packCloudShade. 1 = full sun */
export const CLOUD_SHADE_WGSL = /* wgsl */`
fn pkCloudShade(p: vec3f, sun: vec3f, a: vec4f, b: vec4f) -> f32 {
  if (a.w <= 0.0) { return 1.0; }
  let up = max(b.x - p.y, 0.0) / max(sun.y, 0.12);
  let q = (p.xz + sun.xz * up - a.xy) * b.y;
  let n = pkCloudNoise(q) * 0.62 + pkCloudNoise(q * 2.3 + vec2f(17.3, 5.1)) * 0.27 + pkCloudNoise(q * 5.7 + vec2f(3.7, 41.9)) * 0.11;
  return 1.0 - a.w * smoothstep(a.z - b.z, a.z + b.z, n);
}`;

function noise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, s = (f: number): number => f * f * f * (f * (f * 6 - 15) + 10), u = s(fx), v = s(fy);
  const at = (i: number, j: number): number => { const n = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0, h = Math.imul(n ^ (n >>> 13), 1274126177); return ((h ^ (h >>> 16)) & 0xffff) / 65535; };
  const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1), top = a + (b - a) * u;
  return top + (c + (d - c) * u - top) * v;
}
/** the same answer on the CPU: 1 = full sun */
export function cloudShadeAt(s: CloudShadeState, x: number, y: number, z: number, sun: { x: number; y: number; z: number }): number {
  if (s.depth <= 0) return 1;
  const up = Math.max(s.height - y, 0) / Math.max(sun.y, 0.12), qx = (x + sun.x * up - s.x) / s.size, qz = (z + sun.z * up - s.z) / s.size;
  const n = noise(qx, qz) * 0.62 + noise(qx * 2.3 + 17.3, qz * 2.3 + 5.1) * 0.27 + noise(qx * 5.7 + 3.7, qz * 5.7 + 41.9) * 0.11, l = cloudLevel(s.cover);
  const t = Math.min(1, Math.max(0, (n - l + s.edge) / (2 * s.edge)));
  return 1 - Math.min(1, s.depth) * t * t * (3 - 2 * t);
}
