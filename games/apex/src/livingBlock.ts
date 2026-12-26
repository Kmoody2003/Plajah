// games/apex/src/livingBlock.ts
//
// The scene of the living-surfaces lab (livingLab.ts): a wet city block at night. Apex's own tower generator and building pictures, set out on a plain
// street grid so a car can drive round the middle block, with street lamps, one other car and the player's headlamps. Not loaded by the game.
import { PerspectiveCamera } from 'three/webgpu';
import type { PJMaterial, PJWorldPart } from '../../../playkit/world/pjworld/format';
import type { PartMaterial } from '../../../playkit/parts/materials';
import { NightField, type NightSource } from '../../../playkit/world/radiance/nightField';
import { archCastsShadow, toPJMaterial } from './pjWorldArch';
import { buildIronportTowerWave } from './ironportTowerMeshBuilder';
import type { PersistentTowerEntry } from './ironportTowerRuntime';

export const BLOCK = 84, STREET = 22, PITCH = BLOCK + STREET, HALF = 2;   // 5 x 5 blocks
const LAP = PITCH * 4;

export async function buildBlock(): Promise<{ parts: PJWorldPart[]; materials: PJMaterial[]; lamps: NightSource[]; field: NightField; fixed: NightField; moving: NightField }> {
  const plan = await (await fetch('/games/apex/region/ironport_architecture_plan.json')).json() as { towers: PersistentTowerEntry[] };
  const pool = plan.towers.filter((t) => t.w <= 38 && t.d <= 38 && !t.style.startsWith('cathedral_')).sort((a, b) => (a.id < b.id ? -1 : 1));
  const entries: PersistentTowerEntry[] = []; let n = 0;
  for (let j = -HALF; j <= HALF; j++) for (let i = -HALF; i <= HALF; i++) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const t = pool[(n++ * 37) % pool.length];
    entries.push({ ...t, id: `lab-${n}`, x: i * PITCH + sx * (BLOCK / 2 - 3 - t.w / 2), z: j * PITCH + sz * (BLOCK / 2 - 3 - t.d / 2), rotY: 0 });
  }
  const w = buildIronportTowerWave({ entries, groundYs: entries.map(() => 0.15), partTier: 'high', lodProfile: 'high', cellSize: 106, suffix: 'lab' }), pm = new Map<string, PartMaterial>(w.materials.map((m) => [m.id, m]));
  const parts: PJWorldPart[] = w.chunks.map((c) => ({ object: `${c.suffix}-${c.key}`, level: 0, material: c.matId, castShadow: archCastsShadow(c.matId), positions: c.positions, normals: c.normals, indices: c.indices }));
  const materials = [...new Set(parts.map((p) => p.material))].map((id) => toPJMaterial(id, pm.get(id)));
  const flat = (id: string, textureSet: string, tile: number, roughness: number, k: number): PJMaterial => ({ id, surface: 'opaque', textureSet, tile: [tile, tile], wall: null, tint: [k, k, k], reflectTint: [1, 1, 1], emissive: [0, 0, 0], roughness, metalness: 0, normalScale: 1, weather: 0.5, patina: false, roofBallast: false, heritageLight: 0, modernLight: false });
  materials.push(flat('lab_road', 'ground_asphalt_dry', 4, 1.05, 0.9), flat('lab_walk', 'tex-shared-16-concrete-weathered', 5.4, 1.1, 0.9));
  const R = (HALF + 0.5) * PITCH + STREET, slab = (x0: number, z0: number, x1: number, z1: number, y: number, step: number): { p: number[]; n: number[]; i: number[] } => {
    const o = { p: [] as number[], n: [] as number[], i: [] as number[] }, nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step);
    for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) { o.p.push(x0 + (x1 - x0) * a / nx, y, z0 + (z1 - z0) * b / nz); o.n.push(0, 1, 0); }
    for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) { const c = b * (nx + 1) + a, d = c + nx + 1; o.i.push(c, d, c + 1, c + 1, d, d + 1); }
    return o;
  };
  const put = (object: string, material: string, s: { p: number[]; n: number[]; i: number[] }): void => { parts.push({ object, level: 0, material, castShadow: false, positions: new Float32Array(s.p), normals: new Float32Array(s.n), indices: new Uint32Array(s.i) }); };
  put('road', 'lab_road', slab(-R, -R, R, R, 0, 8));
  for (let j = -HALF; j <= HALF; j++) for (let i = -HALF; i <= HALF; i++) {
    const x = i * PITCH, z = j * PITCH, h = BLOCK / 2, s = slab(x - h, z - h, x + h, z + h, 0.15, 7);
    for (const [ax, az, bx, bz, nx, nz] of [[-h, h, h, h, 0, 1], [h, h, h, -h, 1, 0], [h, -h, -h, -h, 0, -1], [-h, -h, -h, h, -1, 0]]) {   // the curb
      const c = s.p.length / 3; s.p.push(x + ax, 0, z + az, x + bx, 0, z + bz, x + bx, 0.15, z + bz, x + ax, 0.15, z + az); for (let k = 0; k < 4; k++) s.n.push(nx, 0, nz); s.i.push(c, c + 1, c + 2, c, c + 2, c + 3);
    }
    put(`walk-${i}-${j}`, 'lab_walk', s);
  }
  // lamps along the four streets of the lap: 20, warm sodium with two cooler corners
  const lamps: NightSource[] = [];
  for (let k = 0; k < 20; k++) { const at = lap(k / 20 * LAP + 12), side = k % 2 ? 1 : -1, cool = k % 10 === 4, h = 8.2, i = Math.PI * h * h * 1.15; lamps.push({ x: at.x + at.dz * side * 9, y: h, z: at.z - at.dx * side * 9, r: i * (cool ? 0.72 : 1), g: i * (cool ? 0.86 : 0.62), b: i * (cool ? 1 : 0.28), range: 34, kind: 1, fixed: true }); }
  const inBlock = (v: number): boolean => Math.abs(v - Math.round(v / PITCH) * PITCH) < BLOCK / 2 - 3;
  const grid = (): NightField => new NightField({ solid: (x, z) => inBlock(x) && inBlock(z), ground: () => 0 }), fixed = grid(), out = { parts, materials, lamps, field: grid(), fixed, moving: grid() };
  lightFixed(fixed, lamps); return out;
}

/** the bounce of the lamps and windows alone, run until it settles */
export function lightFixed(f: NightField, lamps: readonly NightSource[]): void { f.sources.length = 0; f.sources.push(...lamps); f.casters.length = 0; f.ground = 0.12; f.windows = [0.11, 0.082, 0.05]; for (let i = 0; i < 40; i++) f.step(0, 0); }

/** a lap of the middle block, in metres along the street's centre; corners are cut on a 9 m radius */
export function lap(sIn: number): { x: number; z: number; dx: number; dz: number } {
  const s = ((sIn % LAP) + LAP) % LAP, q = Math.floor(s / PITCH), t = s - q * PITCH, h = PITCH / 2, r = 9;
  let x = -h + t, z = -h, dx = 1, dz = 0;
  const turn = (a: number, cx: number): void => { x = cx + Math.sin(a) * r; z = -h + r - Math.cos(a) * r; dx = Math.cos(a); dz = Math.sin(a); };
  if (t < r) turn((t / r) * Math.PI / 4 - Math.PI / 4, -h + r); else if (t > PITCH - r) turn(((t - PITCH + r) / r) * Math.PI / 4, h - r);
  for (let k = 0; k < q; k++) { [x, z] = [-z, x]; [dx, dz] = [-dz, dx]; }
  return { x, z, dx, dz };
}

/** everything that moves, at distance s round the lap: the camera behind the player's car, both cars' lamps and shadows, the bounce grid */
export function stepBlock(s: number, field: NightField, lamps: readonly NightSource[], camera: PerspectiveCamera, only?: NightField): void {
  const c = lap(s), at = lap(s - 5), to = lap(s + 14); camera.position.set(at.x + at.dz * 2, 1.9, at.z - at.dx * 2); camera.lookAt(to.x, 2.6, to.z); camera.updateMatrixWorld();
  field.sources.length = 0; field.casters.length = 0; field.sources.push(...lamps);
  [c, lap(LAP * 0.6 - s * 0.7)].forEach((o, k) => {
    const back = k ? -1 : 1, fx = o.dx * back, fz = o.dz * back, x = o.x + fz * 2.4 * (k ? -1 : 1), z = o.z - fx * 2.4 * (k ? -1 : 1);
    field.casters.push({ x, y: 0.62, z, yaw: Math.atan2(fx, fz), halfW: 1, halfH: 0.66, halfL: 2.35 });
    for (const side of k ? [0] : [-0.66, 0.66]) field.sources.push({ x: x + fx * 2.55 + fz * side, y: 0.68, z: z + fz * 2.55 - fx * side, r: 1300, g: 1235, b: 1118, range: k ? 85 : 150, kind: 2, dx: fx, dz: fz });
    field.sources.push({ x: x - fx * 2.6, y: 0.74, z: z - fz * 2.6, r: 2.4, g: 0.1, b: 0.05, range: 13, kind: 0, dx: -fx, dz: -fz });
  });
  field.ground = 0.12; field.windows = [0.11, 0.082, 0.05]; field.step(camera.position.x, camera.position.z);
  if (only) { only.sources.length = 0; only.sources.push(...field.sources.slice(lamps.length)); only.casters.length = 0; only.ground = 0.12; only.step(camera.position.x, camera.position.z); }
}
