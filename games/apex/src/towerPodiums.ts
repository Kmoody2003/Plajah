// Broad bases for Ironport's towers (Kenne, 2026-12-20): most of the plan's towers rose flush from a footprint the size of the shaft, so downtown read as
// a field of pencils standing on the pavement. Real downtown towers stand on a podium that fills the block (retail, lobby, atrium, parking) and rise
// set back from it; and a real downtown also has broad, shorter, stepped traditional towers. So, where the block has the room:
//  - a slender tower grows a podium up to PODIUM_GROW x its footprint (3-5 storeys), the tower above keeping its own size (tower.ts `shaftScale`);
//  - about one slender tower in four with a lot of room becomes a broad traditional setback tower instead (wider, about 60% of the height).
// The podium never reaches a road, a landmark or another tower; the ordinary city buildings under it give way. Pure: the game passes its world in.

export interface TowerLot {
  id: string; x: number; z: number; rotY: number; w: number; d: number; heightM: number; floors?: number; style: string; collection?: string;
  recipe?: { params: Record<string, unknown> };
  /** set here: the footprint changed, so the baked far version (Strata) doesn't match it any more */
  reshaped?: 'podium' | 'traditional';
}
export interface PodiumCityLot { kind: string; x: number; z: number; rotY: number; w: number; d: number; bx?: number; bz?: number }
export interface PodiumWorld {
  /** (x, z) within r of a road, rail, course or water */
  blocked(x: number, z: number, r: number): boolean;
}
export interface PodiumResult { podiums: string[]; traditional: string[]; cleared: number[] }

export const SLENDER = 4.5;           // height over the narrower side: above this a tower reads as a pencil
export const TRAD_ASPECT = 4;   // a traditional tower stands at most 4x its narrower side
export const PODIUM_GROW = 1.8;
const TRAD_STYLES = ['nyc_prewar_setback', 'deco_1930s_rockefeller_slab', 'detroit_beaux_arts', 'detroit_albert_kahn'];
/** sculpted silhouettes keep their own base (a twisting or ovoid tower is designed to meet the ground as it does) */
const KEEP_BASE = /twist|ovoid|gherkin|skybridge|cathedral_|shard|lattice_megatall/;

const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };

interface Box { x: number; z: number; rotY: number; hw: number; hd: number }
/** separating-axis test for two turned rectangles (with a gap m between them) */
export function boxesOverlap(a: Box, b: Box, m = 0): boolean {
  const axes = [a.rotY, a.rotY + Math.PI / 2, b.rotY, b.rotY + Math.PI / 2];
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const t of axes) {
    const ax = Math.cos(t), az = -Math.sin(t);                       // local +x of a box turned by t, in world (three.js Y rotation)
    const proj = (q: Box) => Math.abs(q.hw * (Math.cos(q.rotY) * ax - Math.sin(q.rotY) * az)) + Math.abs(q.hd * (Math.sin(q.rotY) * ax + Math.cos(q.rotY) * az));
    if (Math.abs(dx * ax + dz * az) > proj(a) + proj(b) + m) return false;
  }
  return true;
}
const toWorld = (b: Box, lx: number, lz: number): [number, number] => [b.x + lx * Math.cos(b.rotY) + lz * Math.sin(b.rotY), b.z - lx * Math.sin(b.rotY) + lz * Math.cos(b.rotY)];

export function growTowerBases(towers: TowerLot[], items: readonly PodiumCityLot[], replaced: Set<number>, world: PodiumWorld): PodiumResult {
  const res: PodiumResult = { podiums: [], traditional: [], cleared: [] };
  const boxes = new Map<string, Box>(towers.map((t) => [t.id, { x: t.x, z: t.z, rotY: t.rotY, hw: t.w / 2, hd: t.d / 2 }]));
  const heroes: Box[] = items.filter((it) => it.kind === 'hero').map((it) => ({ x: it.bx ?? it.x, z: it.bz ?? it.z, rotY: it.rotY, hw: it.w / 2, hd: it.d / 2 }));
  // tallest first: the towers that most need a base get the room
  const order = towers
    .filter((t) => t.recipe && !KEEP_BASE.test(t.style) && t.collection !== 'catholic_cathedrals' && t.heightM / Math.min(t.w, t.d) > SLENDER)
    .sort((a, b) => b.heightM - a.heightM || a.id.localeCompare(b.id));
  const fits = (t: TowerLot, g: number): Box | null => {
    const nb: Box = { x: t.x, z: t.z, rotY: t.rotY, hw: Math.max(13, t.w * g / 2), hd: Math.max(13, t.d * g / 2) };
    // its edge and plaza stay off the roads (3 m), sampled every ~6 m round the rim and across
    const nx = Math.max(2, Math.ceil(nb.hw / 3)), nz = Math.max(2, Math.ceil(nb.hd / 3));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      const [px, pz] = toWorld(nb, (i / nx * 2 - 1) * nb.hw, (j / nz * 2 - 1) * nb.hd);
      if (world.blocked(px, pz, 3)) return null;
    }
    for (const [id, o] of boxes) if (id !== t.id && boxesOverlap(nb, o, 4)) return null;
    if (heroes.some((h) => boxesOverlap(nb, h, 2))) return null;
    return nb;
  };
  for (const t of order) {
    let nb: Box | null = null, g = PODIUM_GROW;
    for (; g >= 1.25 && !nb; g -= 0.1) nb = fits(t, g);
    if (!nb) continue;
    g += 0.1;
    const p = t.recipe!.params, r = hash(t.id);
    const W = nb.hw * 2, D = nb.hd * 2;
    if (g >= 1.65 && r < 0.27) {
      // a broad traditional setback tower: the whole tower takes the wider lot, stepped in four tiers, at most 60% of the old height and
      // no taller than TRAD_ASPECT times its narrower side (a pre-war block, not a pencil)
      const k = Math.min(0.6, TRAD_ASPECT * Math.min(W, D) / t.heightM);
      const floors = Math.max(12, Math.round(Number(p.floors ?? t.floors ?? 30) * k));
      Object.assign(p, { width: W, depth: D, shaftScale: 1, floors, tiers: 4, setbackRatio: 0.8, podiumFloors: 3, style: TRAD_STYLES[Math.floor(r * 100) % TRAD_STYLES.length], spireH: Math.min(Number(p.spireH ?? 12), 12), diagrid: false, cantilever: false });
      t.style = String(p.style); t.heightM = t.heightM * k; t.floors = floors; t.reshaped = 'traditional';
      res.traditional.push(t.id);
    } else {
      // a broad podium; the tower above keeps its own footprint
      Object.assign(p, { width: W, depth: D, shaftScale: Math.max(0.45, Math.min(1, Math.min(t.w / W, t.d / D))), podiumFloors: 3 + Math.floor(r * 3), baseStyle: r < 0.5 ? 'storefront' : String(p.baseStyle ?? 'marquee_lobby') });
      t.reshaped = 'podium';
      res.podiums.push(t.id);
    }
    t.w = W; t.d = D;
    boxes.set(t.id, nb);
    // the ordinary buildings on the grown lot give way
    items.forEach((it, i) => {
      if (replaced.has(i) || it.kind === 'hero') return;
      if (boxesOverlap(nb!, { x: it.bx ?? it.x, z: it.bz ?? it.z, rotY: it.rotY, hw: it.w / 2, hd: it.d / 2 }, 0.5)) { replaced.add(i); res.cleared.push(i); }
    });
  }
  return res;
}
