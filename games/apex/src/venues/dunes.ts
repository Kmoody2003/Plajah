import * as THREE from 'three';
import { limitGrade, smoothLoop } from './geom';
import type { MotoDesign } from './moto';
import { Strip, venueMats } from './kit';

// The Dune Sea dune field on the bluffs over the lake: transverse dunes built by the onshore wind off the lake (west), long crests running north - south
// with a gentle windward face and a steep slip face on the lee (east) side, their crests wandering and their height swelling and fading. It is a sand sheet
// of its own over the terrain (4 m cells: the terrain mesh is 12 m and would round the dunes off), so it carries its own collision surface; its edge sinks
// under the grass, so the sand ends in a ragged line instead of a rectangle. Along the course the dunes are eased into rideable rollers.

export interface DuneField {
  mesh: THREE.Mesh;
  /** the dune height over the terrain at a point (0 off the field) */
  dune: (x: number, z: number) => number;
  /** the sand sheet's height (what the wheels ride) */
  surface: (x: number, z: number) => number;
  /** on the sand */
  onSand: (x: number, z: number) => boolean;
  bounds: { x0: number; z0: number; x1: number; z1: number };
}

const hash = (x: number, z: number): number => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv;
}

/** the raw dune field (no course easing): metres over the ground */
function rawDune(x: number, z: number): number {
  const wander = 22 * Math.sin(z / 83) + 10 * Math.sin(z / 37 + 1.3) + 14 * (vnoise(x / 160, z / 160) - 0.5);
  const lambda = 52 + 14 * vnoise(x / 300 + 7, z / 300);
  const ph = ((x + wander) / lambda) % 1, t = ph < 0 ? ph + 1 : ph;
  const crest = 0.72;                                                                 // windward face 72 % of the wavelength, slip face 28 %
  const prof = t < crest ? Math.pow(t / crest, 1.25) : Math.pow(1 - (t - crest) / (1 - crest), 0.7);
  const amp = 2.2 + 5.5 * Math.pow(vnoise(x / 180 + 3, z / 140), 1.4);
  return prof * amp + 0.6 * vnoise(x / 9, z / 9);
}

export function buildDuneField(D: MotoDesign, meshH: (x: number, z: number) => number, margin = 130): DuneField {
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const p of D.P) { x0 = Math.min(x0, p.x); z0 = Math.min(z0, p.z); x1 = Math.max(x1, p.x); z1 = Math.max(z1, p.z); }
  x0 -= margin; z0 -= margin; x1 += margin; z1 += margin;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rx = (x1 - x0) / 2, rz = (z1 - z0) / 2;
  // the field's outline: an ellipse with a ragged edge
  const env = (x: number, z: number): number => {
    const a = Math.atan2((z - cz) / rz, (x - cx) / rx), r = Math.hypot((x - cx) / rx, (z - cz) / rz);
    const edge = 0.86 + 0.12 * Math.sin(a * 3 + 0.7) + 0.08 * Math.sin(a * 7 + 2.1) + 0.1 * (vnoise(Math.cos(a) * 3 + 9, Math.sin(a) * 3) - 0.5);
    const t = (edge - r) / 0.22;
    return Math.max(0, Math.min(1, t));
  };
  // along the course the dunes become rollers: the raw dune height along the line, smoothed and limited to a 30 % face
  const along = limitGrade(smoothLoop(D.P.map((p) => { const e = env(p.x, p.z); return rawDune(p.x, p.z) * e * e; }), 3), 2, 0.3);
  const dune = (x: number, z: number): number => {
    const e = env(x, z); if (e <= 0) return 0;
    let h = rawDune(x, z) * e * e;                                                  // the dunes die away toward the field's edge
    const c = D.hash.nearest(x, z, 16);
    if (c.i >= 0) { const w = Math.max(0, Math.min(1, (14 - c.d) / 9)); h = h + (along[c.i] + D.feat[c.i] - h) * w; }
    return h;
  };
  const sheetY = (x: number, z: number): number => { const e = env(x, z); return meshH(x, z) + dune(x, z) + 0.12 - 1.2 * (1 - Math.min(1, e * 2.2)); };   // the edge sinks under the grass
  // the sheet: a 4 m grid
  const C = 4, nx = Math.ceil((x1 - x0) / C) + 1, nz = Math.ceil((z1 - z0) / C) + 1;
  const s = new Strip(), rows: number[] = [];
  for (let j = 0; j < nz; j++) {
    const z = z0 + j * C;
    rows.push(s.row(Array.from({ length: nx }, (_, i) => {
      const x = x0 + i * C, d = dune(x, z), y = sheetY(x, z);
      // sand colour: pale on the crests, warmer in the troughs, a little damp-dark at the field's edge
      const e = env(x, z), k = Math.min(1, d / 6);
      const c = new THREE.Color(0xe6e0d4).lerp(new THREE.Color(0xffffff), k).lerp(new THREE.Color(0xb3ab98), Math.max(0, 0.6 - e) * 0.8);
      return { x, y, z, u: x / 9, v: z / 9, c: c.getHex() };
    })));
  }
  for (let j = 0; j < nz - 1; j++) s.join(rows[j], rows[j + 1], nx, false);           // rows run +z, columns +x: this winding faces up
  const mesh = s.mesh(venueMats().sand, 'Dune Sea dune field');
  mesh.castShadow = true;
  mesh.userData.maxDist = 4200;
  return {
    mesh, surface: sheetY, dune: (x, z) => (x < x0 || x > x1 || z < z0 || z > z1 ? 0 : dune(x, z)),
    onSand: (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && env(x, z) > 0.34,
    bounds: { x0, z0, x1, z1 },
  };
}
