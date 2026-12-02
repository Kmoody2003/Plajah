// Body crush: how far sheet metal folds for the energy a hit puts into it, and the vertex maths that folds a mesh to match. Pure (typed arrays in,
// typed arrays out) so it can be tested and run anywhere.
//
// Crush depth follows the Campbell model used in crash reconstruction: the force a car's structure resists with grows linearly with crush,
// F/w = A + B*C, so the energy absorbed per metre of contact width is E/w = A*C + B*C^2/2. Given the energy we solve for the crush C.
// Coefficients are typical published values for a full-size sedan: stiff at the nose and tail (engine, frame rails), soft on the doors.
// Damage builds up: the crush after many hits comes from the zone's total energy, so ten soft hits fold a nose about as far as one hard one.
//
// The vertex fold is a moving crush plane, not a round dent: every vertex that sits closer to the struck face than the new crush depth is pushed
// back to the plane (weighted by distance from the hit, across the face), with buckle ripples where it folds. What lies deeper is left alone, so
// a nose shortens and flattens the way a crumple zone does while the cabin keeps its shape.

export type Zone = 'front' | 'rear' | 'left' | 'right';
export const ZONES: Zone[] = ['front', 'rear', 'left', 'right'];

/** Campbell A (N/m of width) and B (N/m^2 of width), and the most each zone can fold (m) */
export const CAMPBELL: Record<Zone, { A: number; B: number; max: number }> = {
  front: { A: 35000, B: 1.1e6, max: 0.85 },
  rear: { A: 30000, B: 0.9e6, max: 0.75 },
  left: { A: 15000, B: 0.45e6, max: 0.32 },
  right: { A: 15000, B: 0.45e6, max: 0.32 },
};

/** crush depth (m) for energy E (J) over contact width w (m) */
export function campbellCrush(E: number, w: number, zone: Zone): number {
  if (!(E > 0)) return 0;
  const { A, B, max } = CAMPBELL[zone];
  const e = E / Math.max(0.3, w);
  return Math.min(max, (-A + Math.sqrt(A * A + 2 * B * e)) / B);
}

/** the energy (J) that folds a zone by C metres over width w: the inverse of campbellCrush below the cap */
export function campbellEnergy(C: number, w: number, zone: Zone): number {
  const { A, B } = CAMPBELL[zone];
  return (A * C + 0.5 * B * C * C) * Math.max(0.3, w);
}

/** which face a hit lands on, from the car-frame direction toward the hit (x left, z nose): within ~51 degrees of the long axis is nose or tail */
export function zoneOf(lx: number, lz: number): Zone {
  if (Math.abs(lz) >= Math.abs(lx) * 0.8) return lz >= 0 ? 'front' : 'rear';
  return lx >= 0 ? 'left' : 'right';
}

/** inward unit direction (car frame) of a zone's face */
export function zoneDir(z: Zone): [number, number] {
  return z === 'front' ? [0, -1] : z === 'rear' ? [0, 1] : z === 'left' ? [-1, 0] : [1, 0];
}

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

export interface CrushArgs {
  /** the struck point on the outer face (mesh frame) */
  px: number; py: number; pz: number;
  /** unit inward direction (mesh frame) */
  dx: number; dy: number; dz: number;
  /** how far the crush plane sits behind the outer face at the centre of the hit (m) */
  depth: number;
  /** radius of the crushed patch across the face (m) */
  radius: number;
  /** buckle ripple strength, a fraction of the fold */
  buckle?: number;
}

/**
 * fold `pos` (xyz triplets) in place against a crush plane. A vertex at depth s behind the outer face (s along the inward direction from the
 * struck point) and lateral distance r from the hit gets a plane at depth D(r) = depth * (1 - (r/R)^2)^2; if s < D it moves in to D, plus a
 * buckle offset across the face. Returns the number of vertices moved. `outer` is how far in front of the struck point the outer face may sit
 * (vertices out there count as s < 0 and fold too).
 */
export function crushPlane(pos: Float32Array, a: CrushArgs, outer = 0.25): number {
  const R = a.radius, R2 = R * R, buckle = a.buckle ?? 0.22;
  let moved = 0;
  // a tangent pair across the face for the ripples
  let ux = -a.dz, uy = 0, uz = a.dx;
  if (Math.abs(ux) + Math.abs(uz) < 1e-6) { ux = 1; uy = 0; uz = 0; }
  const uL = Math.hypot(ux, uy, uz); ux /= uL; uy /= uL; uz /= uL;
  for (let o = 0; o < pos.length; o += 3) {
    const rx = pos[o] - a.px, ry = pos[o + 1] - a.py, rz = pos[o + 2] - a.pz;
    const s = rx * a.dx + ry * a.dy + rz * a.dz;
    if (s < -outer || s > a.depth) continue;
    const lx = rx - s * a.dx, ly = (ry - s * a.dy) * 1.3, lz = rz - s * a.dz;        // a little flatter than round: hits spread along the panel
    const r2 = lx * lx + ly * ly + lz * lz;
    if (r2 >= R2) continue;
    const q = 1 - r2 / R2, D = a.depth * q * q;
    if (s >= D - 1e-4) continue;                                                   // already on (or behind) the plane: float32 rounding leaves it a hair short
    const push = D - s;
    const n = hash3(pos[o] * 13.1, pos[o + 1] * 13.1, pos[o + 2] * 13.1) - 0.5;
    const ripple = Math.sin(Math.sqrt(r2) * 26 + n * 2) * push * buckle;
    pos[o] += a.dx * push + ux * ripple * 0.4;
    pos[o + 1] += a.dy * push + ripple * 0.6 + n * push * buckle * 0.7;
    pos[o + 2] += a.dz * push + uz * ripple * 0.4;
    moved++;
  }
  return moved;
}

/** a box region in the model frame (x left, y up, z nose) */
export interface Region { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
export function inRegion(r: Region, x: number, y: number, z: number): boolean { return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && z >= r.z0 && z <= r.z1; }

/**
 * split a triangle mesh into a body and parts: each triangle goes to the first part whose region holds its centroid. Returns the body's index
 * list and, per part, its triangles as a compact geometry (positions, the source vertex of each new vertex, and a 0-based index list).
 */
export function splitByRegions(pos: ArrayLike<number>, index: ArrayLike<number> | null, regions: Region[]): { body: Uint32Array; parts: { pos: Float32Array; src: Uint32Array; index: Uint32Array; tris: number }[] } {
  const triCount = index ? index.length / 3 : pos.length / 9;
  const vi = (t: number, k: number): number => (index ? index[t * 3 + k] : t * 3 + k);
  const owner = new Int16Array(triCount).fill(-1);
  for (let t = 0; t < triCount; t++) {
    const a = vi(t, 0), b = vi(t, 1), c = vi(t, 2);
    const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3, cy = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3, cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
    for (let r = 0; r < regions.length; r++) if (inRegion(regions[r], cx, cy, cz)) { owner[t] = r; break; }
  }
  const body: number[] = [];
  const parts = regions.map(() => ({ map: new Map<number, number>(), src: [] as number[], index: [] as number[] }));
  for (let t = 0; t < triCount; t++) {
    const r = owner[t];
    for (let k = 0; k < 3; k++) {
      const v = vi(t, k);
      if (r < 0) { body.push(v); continue; }
      const P = parts[r];
      let n = P.map.get(v);
      if (n === undefined) { n = P.src.length; P.map.set(v, n); P.src.push(v); }
      P.index.push(n);
    }
  }
  return {
    body: Uint32Array.from(body),
    parts: parts.map((P) => {
      const p = new Float32Array(P.src.length * 3);
      P.src.forEach((v, i) => { p[i * 3] = pos[v * 3]; p[i * 3 + 1] = pos[v * 3 + 1]; p[i * 3 + 2] = pos[v * 3 + 2]; });
      return { pos: p, src: Uint32Array.from(P.src), index: Uint32Array.from(P.index), tris: P.index.length / 3 };
    }),
  };
}

// ---------------------------------------------------------------- detachable parts

export interface PartSpec {
  name: string;
  zone: Zone;
  region: Region;
  /** hinge line: a point and axis in the model frame; the part bends about it */
  hinge: [number, number, number]; axis: [number, number, number];
  /** bend (rad) per metre of zone crush, and the most it bends before it lets go */
  bendPerM: number; maxBend: number;
  /** zone crush (m) or a single hit's energy (J) that tears it off */
  tearCrush: number; tearEnergy: number;
  /** kg */
  mass: number;
}

/** the derby sedan's loose panels (Kenne's derby03 body: hood ~1.1 m, roof ~1.55 m, 5.4 m long, 1.84 m wide) */
export const DERBY_PARTS: PartSpec[] = [
  { name: 'bumperF', zone: 'front', region: { x0: -1, x1: 1, y0: 0, y1: 0.8, z0: 2.42, z1: 3 }, hinge: [0.85, 0.5, 2.55], axis: [0, 1, 0], bendPerM: 1.1, maxBend: 0.5, tearCrush: 0.42, tearEnergy: 60000, mass: 22 },
  { name: 'bumperR', zone: 'rear', region: { x0: -1, x1: 1, y0: 0, y1: 0.8, z0: -3, z1: -2.42 }, hinge: [-0.85, 0.5, -2.55], axis: [0, 1, 0], bendPerM: 1.1, maxBend: 0.5, tearCrush: 0.38, tearEnergy: 55000, mass: 22 },
  { name: 'hood', zone: 'front', region: { x0: -0.72, x1: 0.72, y0: 0.92, y1: 1.3, z0: 1.0, z1: 2.42 }, hinge: [0, 1.0, 1.05], axis: [1, 0, 0], bendPerM: -1.4, maxBend: 0.6, tearCrush: 0.62, tearEnergy: 90000, mass: 18 },
  { name: 'trunk', zone: 'rear', region: { x0: -0.72, x1: 0.72, y0: 0.95, y1: 1.3, z0: -2.42, z1: -1.45 }, hinge: [0, 1.05, -1.5], axis: [1, 0, 0], bendPerM: 1.4, maxBend: 0.6, tearCrush: 0.55, tearEnergy: 80000, mass: 12 },
  { name: 'doorL', zone: 'left', region: { x0: 0.7, x1: 1, y0: 0.35, y1: 1.05, z0: -0.95, z1: 0.75 }, hinge: [0.9, 0.7, 0.75], axis: [0, 1, 0], bendPerM: -1.2, maxBend: 0.35, tearCrush: 0.29, tearEnergy: 45000, mass: 20 },
  { name: 'doorR', zone: 'right', region: { x0: -1, x1: -0.7, y0: 0.35, y1: 1.05, z0: -0.95, z1: 0.75 }, hinge: [-0.9, 0.7, 0.75], axis: [0, 1, 0], bendPerM: 1.2, maxBend: 0.35, tearCrush: 0.29, tearEnergy: 45000, mass: 20 },
];

export interface PartState { spec: PartSpec; bend: number; attached: boolean }

/**
 * a part's response to its zone's crush and to one hit's energy: it bends with the crush, then tears off past its limits. Returns true the
 * moment it detaches.
 */
export function stepPart(p: PartState, zoneCrush: number, hitEnergy: number): boolean {
  if (!p.attached) return false;
  const s = p.spec;
  p.bend = Math.sign(s.bendPerM) * Math.min(s.maxBend, Math.abs(s.bendPerM) * zoneCrush);
  if (zoneCrush >= s.tearCrush || hitEnergy >= s.tearEnergy) { p.attached = false; return true; }
  return false;
}

/**
 * the crush ledger of one car: energy per zone, and the crush each new hit adds (the difference of the Campbell depth before and after),
 * which is what the mesh folds by at the hit.
 */
export class CrushLedger {
  readonly energy: Record<Zone, number> = { front: 0, rear: 0, left: 0, right: 0 };
  readonly crush: Record<Zone, number> = { front: 0, rear: 0, left: 0, right: 0 };
  readonly parts: PartState[];
  constructor(parts: PartSpec[] = DERBY_PARTS) { this.parts = parts.map((spec) => ({ spec, bend: 0, attached: true })); }
  /** a hit of energy E (J) over width w on zone z: the extra crush (m) and the parts it tore off */
  add(z: Zone, E: number, w: number): { added: number; torn: PartState[] } {
    const before = this.crush[z];
    this.energy[z] += Math.max(0, E);
    this.crush[z] = campbellCrush(this.energy[z], w, z);
    const torn: PartState[] = [];
    for (const p of this.parts) if (p.spec.zone === z && stepPart(p, this.crush[z], E)) torn.push(p);
    return { added: this.crush[z] - before, torn };
  }
  total(): number { return (this.crush.front / CAMPBELL.front.max + this.crush.rear / CAMPBELL.rear.max + this.crush.left / CAMPBELL.left.max + this.crush.right / CAMPBELL.right.max) / 4; }
}
