// Cathedrals spaced like a real city's (Kenne, 2026-12-20): the architecture plan packed 25 cathedrals into downtown Ironport, every one 260-300 m from
// the next. A real downtown has a few; the great old churches stand out in the neighbourhoods, each in its own parish among the houses (Detroit's
// Sweetest Heart of Mary, St. Josaphat, Ste. Anne). So: keep the ones downtown that are at least KEEP_SPACING apart (Our Lady of Ironport first, then the
// ones closest to the circuit), and move the rest out to neighbourhood blocks 1.2-4.5 km from downtown, each at least PARISH_SPACING from every other
// cathedral, on a lot clear of roads, rail, courses and water and level enough, replacing the houses that stood there. The downtown lots they leave get
// their original buildings back.
// Pure: the game passes its world tests in; tests/cathedralParishes.test.ts runs it on a synthetic city.

export interface PlanTower { id: string; x: number; z: number; rotY: number; w: number; d: number; style: string; collection?: string; circuitDist: number; district?: string }
export interface CityLot { kind: string; x: number; z: number; rotY: number; w: number; d: number; bx?: number; bz?: number }
export interface ParishWorld {
  /** the lot point can't be built on: a road, rail, a race course, water */
  blocked(x: number, z: number): boolean;
  /** the ground height there (for the level check) */
  ground(x: number, z: number): number;
}
export interface ParishResult {
  kept: string[];
  moved: { id: string; from: [number, number]; to: [number, number] }[];
  /** city item indices the plan no longer replaces (the vacated downtown lots get their buildings back) */
  restored: number[];
  /** city item indices now replaced by a moved cathedral */
  cleared: number[];
  unplaced: string[];
}

export const KEEP_SPACING = 600;
export const PARISH_SPACING = 700;
const RING: readonly [number, number] = [1200, 4500];
const TARGETS = [1500, 2100, 2700, 3300, 3900];

export const isCathedral = (t: PlanTower): boolean => t.collection === 'catholic_cathedrals' || t.style.startsWith('cathedral_');

/** local (lx, lz) of a footprint at (x, z) turned by rotY to world (three.js Y rotation) */
const toWorld = (x: number, z: number, rotY: number, lx: number, lz: number): [number, number] =>
  [x + lx * Math.cos(rotY) + lz * Math.sin(rotY), z - lx * Math.sin(rotY) + lz * Math.cos(rotY)];
/** is world (px, pz) inside the footprint at (x, z, rotY) grown by m on every side */
const inside = (x: number, z: number, rotY: number, hw: number, hd: number, m: number, px: number, pz: number): boolean => {
  const dx = px - x, dz = pz - z, c = Math.cos(rotY), s = Math.sin(rotY);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) <= hw + m && Math.abs(lz) <= hd + m;
};

/** moves the plan's crowded cathedrals out to neighbourhood parishes (mutates the moved towers' x, z, rotY, circuitDist, district) */
export function respaceCathedrals(towers: PlanTower[], items: readonly CityLot[], replaced: Set<number>, world: ParishWorld): ParishResult {
  const cats = towers.filter(isCathedral);
  const res: ParishResult = { kept: [], moved: [], restored: [], cleared: [], unplaced: [] };
  if (cats.length < 2) return res;
  const centre = cats.reduce((a, t) => [a[0] + t.x / cats.length, a[1] + t.z / cats.length], [0, 0]);
  const order = [...cats].sort((a, b) => (a.id === 'IPT-301' ? -1 : b.id === 'IPT-301' ? 1 : 0) || a.circuitDist - b.circuitDist || a.id.localeCompare(b.id));
  const placed: { x: number; z: number }[] = [];
  const movers: PlanTower[] = [];
  for (const t of order) {
    if (placed.every((p) => Math.hypot(p.x - t.x, p.z - t.z) >= KEEP_SPACING)) { placed.push(t); res.kept.push(t.id); } else movers.push(t);
  }
  if (!movers.length) return res;
  const others = towers.filter((t) => !isCathedral(t));

  // candidate parish sites: ordinary buildings in the neighbourhood ring (each lot takes the house's heading, so the west front faces its street)
  const cand: { i: number; x: number; z: number; rotY: number; r: number }[] = [];
  items.forEach((it, i) => {
    if (it.kind === 'hero' || replaced.has(i)) return;
    const x = it.bx ?? it.x, z = it.bz ?? it.z, r = Math.hypot(x - centre[0], z - centre[1]);
    if (r >= RING[0] && r <= RING[1]) cand.push({ i, x, z, rotY: it.rotY, r });
  });
  const heroes = items.map((it, i) => ({ it, i })).filter(({ it }) => it.kind === 'hero');

  const fits = (t: PlanTower, x: number, z: number, rotY: number): boolean => {
    const hw = t.w / 2 + 4, hd = t.d / 2 + 6;          // the building and its plaza (steps and paving in front)
    let lo = Infinity, hi = -Infinity;
    for (let u = -1; u <= 1.0001; u += 0.25) for (let v = -1; v <= 1.0001; v += 0.25) {
      const [px, pz] = toWorld(x, z, rotY, u * hw, v * hd);
      if (world.blocked(px, pz)) return false;
      const g = world.ground(px, pz); lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    if (hi - lo > 3.5) return false;                   // a cathedral wants a level block, not a hillside
    if (heroes.some(({ it }) => inside(x, z, rotY, hw, hd, 6, it.bx ?? it.x, it.bz ?? it.z))) return false;
    if (others.some((o) => Math.hypot(o.x - x, o.z - z) < (Math.hypot(o.w, o.d) + Math.hypot(t.w, t.d)) / 2 + 12)) return false;
    return true;
  };

  movers.forEach((t, k) => {
    const target = TARGETS[k % TARGETS.length];
    // far enough from every other cathedral; among those, nearest the ring this one is aimed at (spread over the inner and outer neighbourhoods)
    const pool = cand
      .map((c) => ({ c, near: Math.min(...placed.map((p) => Math.hypot(p.x - c.x, p.z - c.z))) }))
      .filter((o) => o.near >= PARISH_SPACING)
      .sort((a, b) => Math.abs(a.c.r - target) - Math.abs(b.c.r - target) || a.c.i - b.c.i);
    const hit = pool.find((o) => fits(t, o.c.x, o.c.z, o.c.rotY));
    if (!hit) { res.unplaced.push(t.id); return; }
    const from: [number, number] = [t.x, t.z];
    // the vacated downtown lot: the city buildings under the old footprint come back, unless another plan tower still covers them
    for (const i of [...replaced]) {
      const it = items[i]; if (!it) continue;
      const ix = it.bx ?? it.x, iz = it.bz ?? it.z;
      if (!inside(t.x, t.z, t.rotY, t.w / 2, t.d / 2, 10, ix, iz)) continue;
      if (towers.some((o) => o !== t && inside(o.x, o.z, o.rotY, o.w / 2, o.d / 2, 4, ix, iz))) continue;
      replaced.delete(i); res.restored.push(i);
    }
    t.x = hit.c.x; t.z = hit.c.z; t.rotY = hit.c.rotY; t.circuitDist = 5000; t.district = 'parish';
    placed.push(t);
    res.moved.push({ id: t.id, from, to: [Math.round(t.x), Math.round(t.z)] });
    // the houses on the new lot (any part of them inside the footprint and its plaza) give way
    items.forEach((it, i) => {
      if (replaced.has(i) || it.kind === 'hero') return;
      const reach = Math.hypot(it.w, it.d) / 2;
      if (inside(t.x, t.z, t.rotY, t.w / 2 + 4, t.d / 2 + 6, reach, it.bx ?? it.x, it.bz ?? it.z)) { replaced.add(i); res.cleared.push(i); }
    });
    // and stop being candidates for the next one
    for (let j = cand.length - 1; j >= 0; j--) if (replaced.has(cand[j].i)) cand.splice(j, 1);
  });
  return res;
}
