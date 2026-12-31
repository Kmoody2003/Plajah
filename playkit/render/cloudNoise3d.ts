// playkit/render/cloudNoise3d.ts
//
// Fast tileable 3D Perlin-Worley + Worley detail noise volumes for Playkit VolumetricClouds.
// Built once on the CPU using power-of-2 bitmask wrapping and integer bit-mix hashing (~20 ms, 144 KB VRAM):
//   - shape  (32^3 RGBA8): R = Perlin-Worley billowy cumulus base, G/B/A = multi-octave Worley erosion lobes
//   - detail (16^3 RGBA8): R/G/B = high-frequency Worley wisps & cauliflower edge erosion
// All axes wrap seamlessly so clouds can drift forever with zero seams and zero boot freeze.

import * as THREE from 'three/webgpu';

function hashInt3(x: number, y: number, z: number, seed: number): [number, number, number] {
  const n0 = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(seed, 1597334677)) | 0;
  const h1 = Math.imul(n0 ^ (n0 >>> 13), 1274126177);
  const h2 = Math.imul((n0 + 1013904223) ^ ((n0 + 1013904223) >>> 13), 1274126177);
  const h3 = Math.imul((n0 + 1664525) ^ ((n0 + 1664525) >>> 13), 1274126177);
  return [
    ((h1 ^ (h1 >>> 16)) & 0xffff) / 65535,
    ((h2 ^ (h2 >>> 16)) & 0xffff) / 65535,
    ((h3 ^ (h3 >>> 16)) & 0xffff) / 65535,
  ];
}

/** Tileable power-of-2 Worley cellular noise (fast bitmask wrap, 0 heap alloc per voxel). */
function makeTileableWorleyPow2(f: number, seed: number): (u: number, v: number, w: number) => number {
  const mask = f - 1;
  const shift = Math.round(Math.log2(f));
  const pts = new Float32Array(f * f * f * 3);
  for (let z = 0; z < f; z++) {
    for (let y = 0; y < f; y++) {
      for (let x = 0; x < f; x++) {
        const [a, b, c] = hashInt3(x, y, z, seed);
        const i = (((z << shift) | y) << shift | x) * 3;
        pts[i] = x + a;
        pts[i + 1] = y + b;
        pts[i + 2] = z + c;
      }
    }
  }
  return (u: number, v: number, w: number): number => {
    const px = u * f, py = v * f, pz = w * f;
    const cx = px | 0, cy = py | 0, cz = pz | 0;
    let best = 9;
    for (let dz = -1; dz <= 1; dz++) {
      const gz = cz + dz;
      const wz = gz & mask;
      const oz = gz - wz - pz;
      const zBase = wz << shift;
      for (let dy = -1; dy <= 1; dy++) {
        const gy = cy + dy;
        const wy = gy & mask;
        const oy = gy - wy - py;
        const yBase = (zBase | wy) << shift;
        for (let dx = -1; dx <= 1; dx++) {
          const gx = cx + dx;
          const wx = gx & mask;
          const i = (yBase | wx) * 3;
          const qx = pts[i] + (gx - wx - px);
          const qy = pts[i + 1] + oy;
          const qz = pts[i + 2] + oz;
          const d = qx * qx + qy * qy + qz * qz;
          if (d < best) best = d;
        }
      }
    }
    return best >= 1 ? 0 : 1 - Math.sqrt(best);
  };
}

/** Tileable power-of-2 Perlin gradient noise (fast bitmask wrap). */
function makeTileablePerlinPow2(f: number, seed: number): (u: number, v: number, w: number) => number {
  const mask = f - 1;
  const shift = Math.round(Math.log2(f));
  const grads = new Float32Array(f * f * f * 3);
  for (let z = 0; z < f; z++) {
    for (let y = 0; y < f; y++) {
      for (let x = 0; x < f; x++) {
        const [a, b, c] = hashInt3(x, y, z, seed);
        const i = (((z << shift) | y) << shift | x) * 3;
        grads[i] = a * 2 - 1;
        grads[i + 1] = b * 2 - 1;
        grads[i + 2] = c * 2 - 1;
      }
    }
  }
  return (u: number, v: number, w: number): number => {
    const px = u * f, py = v * f, pz = w * f;
    const x0 = px | 0, y0 = py | 0, z0 = pz | 0;
    const fx = px - x0, fy = py - y0, fz = pz - z0;
    const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const sz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const x1 = (x0 + 1) & mask, y1 = (y0 + 1) & mask, z1 = (z0 + 1) & mask;
    const gx0 = x0 & mask, gy0 = y0 & mask, gz0 = z0 & mask;
    const dotG = (gx: number, gy: number, gz: number, dx: number, dy: number, dz: number): number => {
      const i = (((gz << shift) | gy) << shift | gx) * 3;
      return grads[i] * dx + grads[i + 1] * dy + grads[i + 2] * dz;
    };
    const c00 = dotG(gx0, gy0, gz0, fx, fy, fz) * (1 - sx) + dotG(x1, gy0, gz0, fx - 1, fy, fz) * sx;
    const c10 = dotG(gx0, y1, gz0, fx, fy - 1, fz) * (1 - sx) + dotG(x1, y1, gz0, fx - 1, fy - 1, fz) * sx;
    const c01 = dotG(gx0, gy0, z1, fx, fy, fz - 1) * (1 - sx) + dotG(x1, gy0, z1, fx - 1, fy, fz - 1) * sx;
    const c11 = dotG(gx0, y1, z1, fx, fy - 1, fz - 1) * (1 - sx) + dotG(x1, y1, z1, fx - 1, fy - 1, fz - 1) * sx;
    const c0 = c00 * (1 - sy) + c10 * sy;
    const c1 = c01 * (1 - sy) + c11 * sy;
    return (c0 * (1 - sz) + c1 * sz) * 1.6;
  };
}

const remap01 = (v: number, a: number, b: number): number => {
  const t = (v - a) / Math.max(1e-4, b - a);
  return t < 0 ? 0 : t > 1 ? 1 : t;
};

export interface CloudNoiseRaw {
  shapeSize: number;
  detailSize: number;
  shape: Uint8Array;
  detail: Uint8Array;
  buildMs: number;
}

/** Pure CPU generator for tileable 3D cloud shape & detail volumes (~20 ms, unit-testable without WebGPU). */
export function generateCloudNoiseData(shapeSize = 32, detailSize = 16): CloudNoiseRaw {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const N = shapeSize;
  const invN = 1 / N;
  const shape = new Uint8Array(N * N * N * 4);
  const w4 = makeTileableWorleyPow2(4, 1);
  const w8 = makeTileableWorleyPow2(8, 2);
  const w16 = makeTileableWorleyPow2(16, 3);
  const p4 = makeTileablePerlinPow2(4, 5);
  const p8 = makeTileablePerlinPow2(8, 6);

  let idx = 0;
  for (let z = 0; z < N; z++) {
    const w = z * invN;
    for (let y = 0; y < N; y++) {
      const v = y * invN;
      for (let x = 0; x < N; x++) {
        const u = x * invN;
        const perlin = (p4(u, v, w) * 0.68 + p8(u, v, w) * 0.32) * 0.5 + 0.5;
        const wa = w4(u, v, w), wb = w8(u, v, w), wc = w16(u, v, w);
        const wf = wa * 0.625 + wb * 0.25 + wc * 0.125;
        const pw = remap01(perlin, wf - 1, 1);
        shape[idx++] = (pw * 255) | 0;
        shape[idx++] = (wf * 255) | 0;
        shape[idx++] = ((wb * 0.65 + wc * 0.35) * 255) | 0;
        shape[idx++] = (wc * 255) | 0;
      }
    }
  }

  const M = detailSize;
  const invM = 1 / M;
  const detail = new Uint8Array(M * M * M * 4);
  const d4 = makeTileableWorleyPow2(4, 11);
  const d8 = makeTileableWorleyPow2(8, 12);
  let didx = 0;
  for (let z = 0; z < M; z++) {
    const w = z * invM;
    for (let y = 0; y < M; y++) {
      const v = y * invM;
      for (let x = 0; x < M; x++) {
        const u = x * invM;
        const a = d4(u, v, w), b = d8(u, v, w);
        detail[didx++] = ((a * 0.68 + b * 0.32) * 255) | 0;
        detail[didx++] = ((a * 0.35 + b * 0.65) * 255) | 0;
        detail[didx++] = (b * 255) | 0;
        detail[didx++] = 255;
      }
    }
  }

  const buildMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return { shapeSize: N, detailSize: M, shape, detail, buildMs };
}

function makeTex3D(data: Uint8Array, size: number): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

let cachedNoise: { shape: THREE.Data3DTexture; detail: THREE.Data3DTexture; buildMs: number } | null = null;

/** Cached tileable 3D cloud shape + detail volumes (built once per session, ~20 ms, 144 KB VRAM). */
export function cloudNoise3d(): { shape: THREE.Data3DTexture; detail: THREE.Data3DTexture; buildMs: number } {
  if (cachedNoise) return cachedNoise;
  const raw = generateCloudNoiseData(32, 16);
  cachedNoise = {
    shape: makeTex3D(raw.shape, raw.shapeSize),
    detail: makeTex3D(raw.detail, raw.detailSize),
    buildMs: raw.buildMs,
  };
  return cachedNoise;
}
