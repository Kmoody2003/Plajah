// The country roads' civil design, around the shared grading (services/civil/grade.ts):
//   alignCountryRoads(): horizontal alignment, a circular curve at every bend instead of a kink (before the sim plans along the roads)
//   auditRoads(): the review (window.apexRoadAudit()): walks every paved country road as it was built and reports what a driver would
//     feel or see: kinks in the vertical profile, grades past the cap, and faces beside the shoulder (ground rising or falling steeper
//     than 1:1 within a few metres of the edge line).
// Pure: no three.js, so tests can run it too.
import { filletPolyline } from '../../../services/civil/grade';

type NetRoad = { kind: string; xz: number[][]; half?: number; town?: boolean; trail?: boolean };

/**
 * A curve at every bend of the country roads and lanes: radius 250 m on the paved roads (80 km/h with 6 % superelevation), 60 m on the
 * dirt lanes, held to within half a lane of the old corner so junctions and roadside things stay on the road. Vertices shared with
 * another road (junctions) stay where they are. Freeway, coastal highway, town streets and driveways are left alone.
 */
export function alignCountryRoads(roads: NetRoad[], skip?: number[][]): { roads: number; arcPoints: number } {
  const C = 8, hash = new Map<number, number[]>();
  const key = (x: number, z: number) => Math.floor(x / C) * 1000003 + Math.floor(z / C);
  roads.forEach((r, ri) => r.xz.forEach((p) => { const k = key(p[0], p[1]); let a = hash.get(k); if (!a) { a = []; hash.set(k, a); } a.push(ri, p[0], p[1]); }));
  const shared = (ri: number, x: number, z: number): boolean => {
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = hash.get((cx + a) * 1000003 + cz + b); if (!l) continue;
      for (let k = 0; k < l.length; k += 3) if (l[k] !== ri && Math.hypot(l[k + 1] - x, l[k + 2] - z) < 3) return true;
    }
    return false;
  };
  let n = 0, arcPoints = 0;
  roads.forEach((r, ri) => {
    if (r.kind === 'drive' || r.town || r.half === 10 || r.xz === skip || r.xz.length < 3) return;
    const half = r.half ?? (r.kind === 'paved' ? 3.6 : 2.6);
    const before = r.xz.length;
    r.xz = filletPolyline(r.xz, { R: r.kind === 'paved' && !r.trail ? 250 : 60, maxShift: Math.min(2, half * 0.5), step: 8, fixed: (i) => shared(ri, r.xz[i][0], r.xz[i][1]) });
    n++; arcPoints += Math.max(0, r.xz.length - before);
  });
  return { roads: n, arcPoints };
}

export interface AuditRun { line: { x: number; z: number }[]; ys: number[]; half: number; town?: boolean; design?: boolean }
export interface AuditSpot { x: number; z: number; y: number; what: 'kink' | 'grade' | 'wall'; v: number; /** heading */ dx: number; dz: number; /** surface above the ground under the centreline */ lift: number; seq?: string }
export interface AuditResult {
  runs: number; km: number;
  /** grade breaks: change of grade over 10 m beyond `kinkLimit` (a 26 K crest changes grade 0.38 % in 10 m) */
  kinks: number;
  /** stretches steeper than the cap */
  steep: number;
  /** cut or fill faces steeper than 1:1 rising or dropping > 2 m within 6 m of the edge line */
  walls: number;
  worst: AuditSpot[];
  worstKinks: AuditSpot[];
  /** kinks on roads laid on a designed profile, and on the others (freeway, coastal highway) */
  byKind: { design: { km: number; kinks: number; walls: number }; other: { km: number; kinks: number; walls: number } };
}

export function auditRoads(runs: AuditRun[], ground: (x: number, z: number) => number, o: { kinkLimit?: number; gradeCap?: number } = {}): AuditResult {
  const kinkLimit = o.kinkLimit ?? 0.04, gradeCap = o.gradeCap ?? 0.105;
  const spots: AuditSpot[] = [];
  let km = 0, kinks = 0, steep = 0, walls = 0, nRuns = 0;
  const byKind = { design: { km: 0, kinks: 0, walls: 0 }, other: { km: 0, kinks: 0, walls: 0 } };
  for (const r of runs) {
    if (r.town || r.line.length < 3) continue;
    nRuns++;
    // resample the built profile every 5 m by arc length
    const s: number[] = [0];
    for (let i = 1; i < r.line.length; i++) s.push(s[i - 1] + Math.hypot(r.line[i].x - r.line[i - 1].x, r.line[i].z - r.line[i - 1].z));
    const L = s[s.length - 1]; km += L / 1000;
    const bk = r.design ? byKind.design : byKind.other; bk.km += L / 1000;
    const at = (d: number): { x: number; z: number; y: number; dx: number; dz: number } => {
      let k = 1; while (k < s.length - 1 && s[k] < d) k++;
      const t = (d - s[k - 1]) / Math.max(1e-6, s[k] - s[k - 1]), a = r.line[k - 1], b = r.line[k];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: r.ys[k - 1] + (r.ys[k] - r.ys[k - 1]) * t, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l };
    };
    const P: ReturnType<typeof at>[] = [];
    for (let d = 0; d <= L; d += 5) P.push(at(d));
    let lastWall = -99, lastKink = -99;
    const onGround = P.map((p) => Math.abs(p.y - ground(p.x, p.z)) < 0.9);         // decks over water and causeways are not graded ground
    for (let i = 1; i < P.length; i++) {
      if (!onGround[i] || !onGround[i - 1]) continue;
      const g1 = (P[i].y - P[i - 1].y) / 5;
      if (Math.abs(g1) > gradeCap) steep++;
      if (i >= 2 && onGround[i - 2]) {
        const g0 = (P[i - 1].y - P[i - 2].y) / 5;
        const dg = Math.abs(g1 - g0) * 2;                                            // per 10 m
        if (dg > kinkLimit && i - lastKink > 2) { kinks++; bk.kinks++; lastKink = i; spots.push({ x: P[i - 1].x, z: P[i - 1].z, y: P[i - 1].y, what: 'kink', v: +dg.toFixed(3), dx: P[i].dx, dz: P[i].dz, lift: +(P[i - 1].y - ground(P[i - 1].x, P[i - 1].z)).toFixed(2), seq: P.slice(Math.max(0, i - 5), i + 4).map((q) => q.y.toFixed(2) + '/' + (q.y - ground(q.x, q.z)).toFixed(2)).join(' ') }); }
      }
      // faces beside the edge line, both sides
      const p = P[i];
      for (const side of [-1, 1]) {
        const ex = p.x - p.dz * side * r.half, ez = p.z + p.dx * side * r.half;
        let worst = 0;
        for (const off of [1, 2, 3, 4, 6]) {
          const h = ground(ex - p.dz * side * off, ez + p.dx * side * off) - p.y;
          if (Math.abs(h) > 2 && Math.abs(h) / off > 1) worst = Math.max(worst, Math.abs(h) / off);
        }
        if (worst > 0 && i - lastWall > 2) { walls++; bk.walls++; lastWall = i; spots.push({ x: p.x, z: p.z, y: p.y, what: 'wall', v: +worst.toFixed(2), dx: p.dx, dz: p.dz, lift: +(p.y - ground(p.x, p.z)).toFixed(2) }); }
      }
    }
  }
  spots.sort((a, b) => b.v - a.v);
  return { runs: nRuns, km: +km.toFixed(1), kinks, steep, walls, worst: spots.filter((q) => q.what === 'wall').slice(0, 40), worstKinks: spots.filter((q) => q.what === 'kink').slice(0, 40), byKind };
}

/** review: the designed profile of the road nearest x,z, `span` m each way ([distance, y, flags] every 6 m; flags 1 locked corridor, 2 on an earlier road, 4 water) */
export function profileNear(roads: { xz: number[][]; prof?: Float32Array; profFlags?: Uint8Array; kind: string; half?: number }[], x: number, z: number, span = 40): { half?: number; kind?: string; d: number; pts: number[][] } | null {
  let best: { r: (typeof roads)[number]; k: number; d: number } | null = null;
  for (const r of roads) {
    const p = r.prof; if (!p) continue;
    for (let k = 0; k < p.length; k += 3) { const d = Math.hypot(p[k] - x, p[k + 1] - z); if (!best || d < best.d) best = { r, k: k / 3, d }; }
  }
  if (!best) return null;
  const p = best.r.prof!, m = Math.round(span / 6), pts: number[][] = [];
  for (let k = Math.max(0, best.k - m); k <= Math.min(p.length / 3 - 1, best.k + m); k++) pts.push([(k - best.k) * 6, +p[k * 3 + 2].toFixed(2), best.r.profFlags?.[k] ?? -1, Math.round(p[k * 3]), Math.round(p[k * 3 + 1])]);
  return { half: best.r.half, kind: best.r.kind, d: +best.d.toFixed(1), pts };
}
