// The districts' streets as streets (region/district_edges.json, tools/plan_street_edges.py): Ironport's riverfront and port and Lumina. Along every
// carriageway a gutter, a kerb and a footway with true corner radii and dropped kerbs at the driveways (the city's own kerb builder: cityCurbs.ts), the
// pavement inside the rounded corners, street lamps, and the street trees' and palms' places. With no race on this is all a street needs; a race adds
// only its own barriers (src/lumina/courses.ts), which stand in the gutter.
import * as THREE from 'three';
import type { ScenicRoad } from './scenicRoads';
import { buildCurbBuffers, curbMeshes, type CurbLine } from './cityCurbs';
import type { St } from './curbStrips';
import { propField } from './propField';
import { Kit, mat } from './library/kit';
import { palmTree } from './library/civic';
import type { Lamp } from './nightLamps';

export interface DistrictEdges { curbs: CurbLine[]; fills: number[][]; lamps: number[][]; trees: number[][]; palms: number[][] }
export interface StreetDistricts { group: THREE.Group; decks: THREE.Mesh[]; lamps: Lamp[]; poles: [number, number, number][]; trees: number[][]; stats: Record<string, number>; setNight(n: number): void }

/** the surface height of the nearest of these roads at (x, z), or null further than `past` metres outside its edge */
export function roadSurface(roads: ScenicRoad[]): (x: number, z: number, past?: number) => number | null {
  const C = 24, h = new Map<number, number[]>(), key = (i: number, j: number): number => (i + 4096) * 8192 + j + 4096;
  roads.forEach((r, k) => { for (let i = 0; i + 1 < r.xz.length; i++) {
    const a = r.xz[i], b = r.xz[i + 1], m = r.half + 8;
    for (let x = Math.floor((Math.min(a[0], b[0]) - m) / C); x <= Math.floor((Math.max(a[0], b[0]) + m) / C); x++) for (let z = Math.floor((Math.min(a[1], b[1]) - m) / C); z <= Math.floor((Math.max(a[1], b[1]) + m) / C); z++) { const q = key(x, z); (h.get(q) ?? h.set(q, []).get(q)!).push(k, i); }
  } });
  return (x, z, past = 0.3) => {
    const l = h.get(key(Math.floor(x / C), Math.floor(z / C))); if (!l) return null;
    let bd = 1e9, y = 0;
    for (let q = 0; q < l.length; q += 2) {
      const r = roads[l[q]], i = l[q + 1], a = r.xz[i], b = r.xz[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / L2)), dx = x - a[0] - ex * t, dz = z - a[1] - ez * t, d = Math.hypot(dx, dz) - r.half;
      if (d < bd) { bd = d; const s = (-ez * dx + ex * dz) / Math.sqrt(L2); y = r.y[i] + (r.y[i + 1] - r.y[i]) * t - Math.max(-r.half, Math.min(r.half, s)) * Math.tan(r.bank[i]) + 0.18; }
    }
    return bd <= past ? y : null;
  };
}

/** a street lamp: a tapered steel column, a curved arm out over the kerb and a flat LED head (its front, +z, to the street) */
export function streetLamp(h = 8): THREE.Group {
  const k = new Kit('street-lamp'), iron = mat(0x2a2e31, 0.5, 0.6);
  k.cyl(0, 0, 0, 0.17, 0.7, iron, 8, 0.13); k.cyl(0, 0.7, 0, 0.09, h - 0.7, iron, 8, 0.06);
  k.beam([0, h - 0.1, 0], [0, h + 0.35, 0.9], 0.045, iron); k.beam([0, h + 0.35, 0.9], [0, h + 0.4, 1.9], 0.045, iron);
  k.slab(0, h + 0.32, 2.15, 0.32, 0.1, 0.8, iron);
  return k.g;
}

export async function buildStreetDistricts(o: { edges: DistrictEdges; roads: ScenicRoad[]; ground: (x: number, z: number) => number; dry: (x: number, z: number) => boolean; curbMat: THREE.Material; asphalt: THREE.Material; /** the kerbs from the compiled level */ kerbs?: THREE.Mesh[]; /** told of every length of kerb laid here */ seen?: (zone: number, A: St, B: St) => void; yieldFn?: () => Promise<void> }): Promise<StreetDistricts> {
  const group = new THREE.Group(); group.name = 'street-districts';
  const top = roadSurface(o.roads), wait = o.yieldFn ?? (async () => undefined), decks: THREE.Mesh[] = [], E = o.edges;
  const opts = { ground: (x: number, z: number) => top(x, z, 0.35) ?? o.ground(x, z), shift: (x: number, z: number, nx: number, nz: number) => (o.dry(x + nx * 2, z + nz * 2) ? 0 : null) };
  const chunks: ReturnType<typeof buildCurbBuffers>['chunks'] = new Map(); let metres = 0, ramps = 0;
  for (const m of o.kerbs ?? []) { m.name = 'district-' + m.name; group.add(m); decks.push(m); }
  for (let i = 0; i < E.curbs.length && !o.kerbs; i += 6) { const p = buildCurbBuffers(E.curbs.slice(i, i + 6), opts, chunks, o.seen); metres += p.metres; ramps += p.ramps; await wait(); }
  for (const one of chunks) { for (const m of curbMeshes(new Map([one]), o.curbMat)) { m.name = 'district-' + m.name; group.add(m); decks.push(m); } await wait(); }
  await wait();
  // the pavement inside the rounded corners, level with the streets that meet there
  {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const f of E.fills) {
      const pts: THREE.Vector2[] = []; for (let i = 0; i < f.length; i += 2) pts.push(new THREE.Vector2(f[i], f[i + 1]));
      const ys = pts.map((p) => top(p.x, p.y, 9)); if (ys.some((y) => y === null)) continue;
      const b = pos.length / 3; pts.forEach((p, i) => { pos.push(p.x, ys[i]! - 0.012, p.y); uv.push(p.x / 8, p.y / 8); });
      for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) {
        const [p, q, r] = t.map((i) => pts[i]), up = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) < 0;
        idx.push(b + t[0], b + (up ? t[1] : t[2]), b + (up ? t[2] : t[1]));
      }
    }
    if (idx.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, o.asphalt); m.name = 'street-corners'; m.receiveShadow = true; group.add(m); decks.push(m); }
  }
  await wait();
  // the lamps: 34 m apart either side, staggered by the two kerbs' own runs
  const lamps: Lamp[] = [], poles: [number, number, number][] = [], heads: number[][] = [], places: [number, number, number, number][] = [];
  for (const [x, z, a] of E.lamps) {
    if (!o.dry(x, z)) continue;
    const y = Math.max(o.ground(x, z), top(x, z, 3) ?? -1e9) + 0.1; places.push([x, y, z, a]); poles.push([x, y, z]);
    const hx = x + Math.sin(a) * 2.15, hz = z + Math.cos(a) * 2.15; heads.push([hx, y + 8.31, hz, a]); lamps.push({ x: hx, y: y + 8.2, z: hz, r: 1, g: 0.82, b: 0.6, range: 24 });
  }
  group.add(propField('district-lamps', streetLamp(), places));
  const face = new THREE.MeshBasicMaterial({ color: 0x303030 }), plate = new THREE.Group(); { const m = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.7), face); plate.add(m); }
  group.add(propField('district-lamp-faces', plate, heads.map((q) => [q[0], q[1], q[2], q[3]] as [number, number, number, number]), { shadow: false }));
  await wait();
  // palms along the waterfront streets, two sizes
  const palmsAt = E.palms.filter((p) => o.dry(p[0], p[1])).map((p, i) => [p[0], Math.max(o.ground(p[0], p[1]), top(p[0], p[1], 3) ?? -1e9) + 0.05, p[1], i * 2.4, 0.85 + ((i * 7) % 5) * 0.06] as [number, number, number, number, number]);
  for (let v = 0; v < 3; v++) group.add(propField('district-palms-' + v, palmTree(31 + v * 7, 8.5 + v), palmsAt.filter((_, i) => i % 3 === v)));
  return { group, decks, lamps, poles, trees: E.trees.filter((t) => o.dry(t[0], t[1])).map((t, i) => [t[0], t[1], 0, (i * 0.37) % 1, 0.55 + ((i * 13) % 7) * 0.03]),
    stats: { kerbKm: +(metres / 1000).toFixed(1), ramps, corners: E.fills.length, lamps: places.length, palms: palmsAt.length, trees: E.trees.length },
    setNight: (n) => { face.color.setRGB(0.19 + n * 2.6, 0.19 + n * 2.1, 0.19 + n * 1.5); } };
}
