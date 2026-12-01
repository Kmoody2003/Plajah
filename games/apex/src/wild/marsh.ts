import * as THREE from 'three';
import { DetailBatch } from '../detailBatch';
import { eachCell, type HeightGrid } from '../venues/geom';

// A marsh (tools/plan_trails.py found the basin): a low, flat stretch with open pools and channels of still, dark water between hummocks of sedge, its
// edges eased back into the land around it. Not a vast swamp: about 600 x 420 m. The ground is shaped before the terrain is meshed (pools below the water
// level, hummocks above it); the water is its own flat surface at the marsh's level (the region's water plane only covers the sea and the river);
// cattails and reeds stand in the shallows and on the banks, lily pads float on the pools, a few dead trees stand in the water.

export interface MarshSpec { id: string; name: string; x: number; z: number; rot: number; rx: number; rz: number; level: number; seed: number }

const hash = (x: number, z: number, s: number): number => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
function vnoise(x: number, z: number, s: number): number {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s);
  return (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv;
}
const fbm = (x: number, z: number, s: number): number => 0.55 * vnoise(x, z, s) + 0.3 * vnoise(x * 2.1, z * 2.1, s + 1) + 0.15 * vnoise(x * 4.3, z * 4.3, s + 2);

/** 1 inside the marsh, falling to 0 at its ragged edge */
export function marshInside(M: MarshSpec, x: number, z: number): number {
  const dx = x - M.x, dz = z - M.z, c = Math.cos(M.rot), s = Math.sin(M.rot);
  const u = (dx * c + dz * s) / M.rx, v = (-dx * s + dz * c) / M.rz;
  const a = Math.atan2(v, u), r = Math.hypot(u, v);
  const edge = 0.9 + 0.1 * Math.sin(a * 3 + M.seed) + 0.07 * Math.sin(a * 7 + M.seed * 0.3);
  return Math.max(0, Math.min(1, (edge - r) / 0.18));
}
/** the marsh floor relative to the water level: pools and channels below it, hummocks and tussocks above */
export function marshFloor(M: MarshSpec, x: number, z: number): number {
  const n = fbm(x / 70, z / 70, M.seed), channel = Math.abs(vnoise(x / 160, z / 160, M.seed + 9) - 0.5) < 0.06 ? -0.5 : 0;
  return (n - 0.47) * 2.4 + channel;                                                  // about 45 % open water, deeper where a channel winds through
}

/** shape the ground: inside, the level plus the floor; across the edge, eased back to the land; run before the terrain is meshed (raw height units) */
export function carveMarsh(g: HeightGrid, M: MarshSpec): number {
  let n = 0;
  eachCell(g, M.x, M.z, Math.max(M.rx, M.rz) * 1.25 + 40, (k, x, z) => {
    const w = marshInside(M, x, z);
    if (w <= 0) {
      // a skirt beyond the edge eases the land down to the marsh (no lip): only lowers ground that stands over the level
      const dx = x - M.x, dz = z - M.z, c = Math.cos(M.rot), s = Math.sin(M.rot);
      const r = Math.hypot((dx * c + dz * s) / M.rx, (-dx * s + dz * c) / M.rz);
      const t = Math.max(0, Math.min(1, (r - 1.0) / 0.25));
      const want = M.level + 0.6, h = g.heights[k];
      if (t < 1 && h > want) { g.heights[k] = h + (want - h) * (1 - t) * (1 - t); n++; }
      return;
    }
    const t = M.level + marshFloor(M, x, z) * w + 0.6 * (1 - w);
    g.heights[k] = g.heights[k] * (1 - w) + t * w; n++;
  });
  return n;
}

export interface MarshBuild { group: THREE.Group; water: THREE.Mesh }

export function buildMarsh(M: MarshSpec, ground: (x: number, z: number) => number): MarshBuild {
  const group = new THREE.Group(); group.name = 'circuit:marsh_' + M.id;
  const R = Math.max(M.rx, M.rz) * 1.05;
  let waterMesh: THREE.Mesh;
  // the water: a 6 m grid at the level, only where the ground under any corner of a cell is below it (the banks above it hide the rest)
  {
    const C = 6, N = Math.ceil((2 * R) / C), pos: number[] = [], idx: number[] = [];
    const vid = new Map<number, number>();
    const v = (i: number, j: number): number => { const k = i * 4096 + j; let id = vid.get(k); if (id === undefined) { id = pos.length / 3; vid.set(k, id); pos.push(M.x - R + i * C, M.level, M.z - R + j * C); } return id; };
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x0 = M.x - R + i * C, z0 = M.z - R + j * C;
      let wet = false;
      for (const [a, b] of [[0, 0], [C, 0], [0, C], [C, C], [C / 2, C / 2]]) if (ground(x0 + a, z0 + b) < M.level + 0.02) { wet = true; break; }
      if (!wet) continue;
      const a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);                                                    // faces up
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const water = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x4a5a4c, roughness: 0.14, metalness: 0.15, envMapIntensity: 1.4 })   // tea-stained still water: dark, but it must still read as water from above);
    water.name = 'marsh water ' + M.id; water.receiveShadow = true; water.userData.noCull = true;
    group.add(water);
    waterMesh = water;
  }
  // reeds and cattails: clumps in the shallows and on the banks (ground within 0.5 m below to 0.35 m over the level)
  let seed = M.seed * 7919 + 13;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const reedPlace: THREE.Matrix4[] = [], reedCol: THREE.Color[] = [], padPlace: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < 120000 && reedPlace.length < 9000; k++) {
    const x = M.x + (rnd() * 2 - 1) * R, z = M.z + (rnd() * 2 - 1) * R;
    if (marshInside(M, x, z) < 0.2) continue;
    const y = ground(x, z), d = y - M.level;
    if (d > -0.5 && d < 0.35 && vnoise(x / 18, z / 18, M.seed + 4) > 0.38) {
      const sc = 0.7 + rnd() * 0.8;
      q.setFromAxisAngle(up, rnd() * Math.PI * 2);
      reedPlace.push(new THREE.Matrix4().compose(new THREE.Vector3(x, Math.max(y, M.level - 0.5) - 0.05, z), q, new THREE.Vector3(sc, sc * (0.8 + rnd() * 0.5), sc)));
      reedCol.push(new THREE.Color().setRGB(0.32 + rnd() * 0.12, 0.38 + rnd() * 0.12, 0.16 + rnd() * 0.06));
    } else if (d < -0.35 && padPlace.length < 2500 && vnoise(x / 11, z / 11, M.seed + 6) > 0.62) {
      const sc = 0.35 + rnd() * 0.4;
      q.setFromAxisAngle(up, rnd() * Math.PI * 2);
      padPlace.push(new THREE.Matrix4().compose(new THREE.Vector3(x, M.level + 0.015, z), q, new THREE.Vector3(sc, 1, sc)));
    }
  }
  {
    // one clump: 7 blades and 2 cattail heads
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    let s2 = 4241; const r2 = (): number => (s2 = (s2 * 16807) % 2147483647) / 2147483647;
    for (let b = 0; b < 7; b++) {
      const a = b * 2.4, hgt = 1.4 + r2() * 1.0, bend = 0.15 + r2() * 0.3, dx = Math.cos(a), dz = Math.sin(a), ox = dx * r2() * 0.18, oz = dz * r2() * 0.18, base = pos.length / 3;
      for (let j = 0; j <= 3; j++) {
        const t = j / 3, w = 0.035 * (1 - t) + 0.004, x = ox + dx * bend * t * t, z = oz + dz * bend * t * t;
        pos.push(x - dz * w, hgt * t, z + dx * w, x + dz * w, hgt * t, z - dx * w);
        for (let e = 0; e < 2; e++) col.push(0.55 + t * 0.35, 0.62 + t * 0.25, 0.32 + t * 0.12);
        if (j < 3) { const k = base + j * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
    }
    for (let c = 0; c < 2; c++) {                                                    // cattail heads: a brown spike on a stem
      const x = (c ? 0.08 : -0.06), z = (c ? -0.05 : 0.07), y0 = 1.5 + c * 0.25, base = pos.length / 3;
      for (const [yy, w] of [[y0, 0.035], [y0 + 0.28, 0.035]] as [number, number][]) for (const [ax, az] of [[w, 0], [0, w], [-w, 0], [0, -w]]) { pos.push(x + ax, yy, z + az); col.push(0.32, 0.2, 0.1); }
      for (let e = 0; e < 4; e++) { const a = base + e, b = base + (e + 1) % 4; idx.push(a, b, a + 4, b, b + 4, a + 4); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const reeds = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), reedPlace.length);
    reedPlace.forEach((m, i) => { reeds.setMatrixAt(i, m); reeds.setColorAt(i, reedCol[i]); });
    reeds.name = 'marsh reeds'; reeds.computeBoundingSphere(); reeds.castShadow = true; reeds.receiveShadow = true;
    group.add(reeds);
  }
  {
    const pad = new THREE.CircleGeometry(1, 9, 0.3, Math.PI * 2 - 0.3); pad.rotateX(-Math.PI / 2);
    const pads = new THREE.InstancedMesh(pad, new THREE.MeshStandardMaterial({ color: 0x3f6a2e, roughness: 0.55 }), padPlace.length);
    padPlace.forEach((m, i) => pads.setMatrixAt(i, m));
    pads.name = 'lily pads'; pads.computeBoundingSphere(); pads.receiveShadow = true;
    group.add(pads);
  }
  // a few dead trees standing in the water, bleached grey
  const kit = new DetailBatch('Marsh snags ' + M.id);
  for (let k = 0, made = 0; k < 4000 && made < 14; k++) {
    const x = M.x + (rnd() * 2 - 1) * R * 0.8, z = M.z + (rnd() * 2 - 1) * R * 0.8, y = ground(x, z);
    if (marshInside(M, x, z) < 0.5 || y > M.level - 0.1) continue;
    const hgt = 6 + rnd() * 7, lean = (rnd() - 0.5) * 0.3, top: [number, number, number] = [x + lean * hgt, y + hgt, z + (rnd() - 0.5) * 0.3 * hgt];
    kit.beam([x, y - 0.3, z], top, 0.35, 0x8d8a82, 0);
    for (let b = 0; b < 3; b++) { const t = 0.45 + b * 0.18, a = rnd() * 6.28, L = 1.5 + rnd() * 2; const p0: [number, number, number] = [x + (top[0] - x) * t, y + hgt * t, z + (top[2] - z) * t]; kit.beam(p0, [p0[0] + Math.cos(a) * L, p0[1] + L * 0.5, p0[2] + Math.sin(a) * L], 0.12, 0x8d8a82, 0); }
    made++;
  }
  group.add(kit.build());
  return { group, water: waterMesh };
}
