/**
 * The Ironworks logic audit: the district's manifest (every placed piece as a turned rectangle with its base height, and every line: works railway,
 * conveyor, pipe rack, access road, fence, crane runway) checked the way a site engineer walks a plant: nothing on the race course or the race barriers,
 * no two buildings in one another, nothing floating or half buried, no railway ending in mid-air without a buffer stop, no conveyor or pipe rack that
 * starts or ends in nothing, no crane off its rails, no quay unloader away from the water, no access road leading nowhere, no car park without a road,
 * no loading door facing a wall, nothing at grade across the track, no out-of-place building (a hay barn in a steelworks).
 * Pure: the game (window.ironworksAudit) and the offline harness both call it with their own surroundings.
 */
export interface WorksItem {
  id: string; kind: string;
  x: number; z: number; hw: number; hd: number; rot: number;
  /** the piece's base height, and the ground's lowest and highest point under its footprint */
  y: number; gLo: number; gHi: number;
  /** stands on a pad (a raised concrete lot carries it: the low side is filled) */
  padded?: boolean;
  h?: number;
  /** its loading / door side as a world unit vector */
  front?: [number, number];
  /** ids (or kinds, prefixed `kind:`) it may stand over or beside inside its rectangle (a gantry crane over its coils, a stacker over its piles) */
  over?: string[];
  /** a rail-mounted machine: the line id of its runway */
  rails?: string;
  /** a quay machine: its front must reach water */
  needsWater?: boolean;
  /** door height (m) for the scale check */
  door?: number;
  /** a machine or prop standing on a deck (a pier), not on the ground */
  onDeck?: boolean;
}
export type WorksEnd = { t: 'buffer' } | { t: 'item'; id: string } | { t: 'line'; id: string } | { t: 'course' } | { t: 'public' } | { t: 'none' };
export interface WorksLine {
  id: string; kind: 'rail' | 'conveyor' | 'pipe' | 'road' | 'fence' | 'craneRail';
  pts: [number, number, number][];
  ends: [WorksEnd, WorksEnd];
  /** where it stands on the ground (trestle and portal feet); at-grade lines stand all along */
  supports?: [number, number][];
  /** items it may pass through (its own source and destination, a shed it runs into) */
  through?: string[];
}
export interface WorksLot { id: string; kind: 'parking' | 'yard'; x: number; z: number; hw: number; hd: number; rot: number; access?: string }
export interface WorksManifest { items: WorksItem[]; lines: WorksLine[]; lots: WorksLot[] }
export interface AuditEnv {
  /** on the course (its corridor: half width + barriers, 8 m from the line) with `r` metres more */
  onCourse: (x: number, z: number, r: number) => boolean;
  /** the course's surface height near x, z (null away from it) */
  courseY: (x: number, z: number) => number | null;
  ground: (x: number, z: number) => number;
  water: (x: number, z: number) => boolean;
  /** other solid footprints in the world (city buildings, the port's pieces): no works piece may stand in one */
  solids?: { x: number; z: number; hw: number; hd: number; c: number; s: number; what: string }[];
  /** buildings inside the works that do not belong in a steelworks */
  misfits?: { x: number; z: number; what: string }[];
}
export interface AuditIssue { kind: string; what: string; x: number; z: number }

type Rect = { x: number; z: number; hw: number; hd: number; c: number; s: number };
const rect = (i: { x: number; z: number; hw: number; hd: number; rot: number }): Rect => ({ x: i.x, z: i.z, hw: i.hw, hd: i.hd, c: Math.cos(i.rot), s: Math.sin(i.rot) });
/** the rectangle convention of the district (src/ironworksDistrict.ts): world = centre + lx (c, -s) + lz (s, c) */
export function rectsOverlap(A: Rect, B: Rect, shrink = 0): boolean {
  const ax = [[A.c, -A.s], [A.s, A.c]], bx = [[B.c, -B.s], [B.s, B.c]], dx = B.x - A.x, dz = B.z - A.z;
  for (const [ux, uz] of [...ax, ...bx]) {
    const ra = Math.max(0, A.hw - shrink) * Math.abs(ax[0][0] * ux + ax[0][1] * uz) + Math.max(0, A.hd - shrink) * Math.abs(ax[1][0] * ux + ax[1][1] * uz);
    const rb = Math.max(0, B.hw - shrink) * Math.abs(bx[0][0] * ux + bx[0][1] * uz) + Math.max(0, B.hd - shrink) * Math.abs(bx[1][0] * ux + bx[1][1] * uz);
    if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
  }
  return true;
}
export function inRect(r: Rect, x: number, z: number, pad = 0): boolean {
  const dx = x - r.x, dz = z - r.z, lx = dx * r.c - dz * r.s, lz = dx * r.s + dz * r.c;
  return Math.abs(lx) <= r.hw + pad && Math.abs(lz) <= r.hd + pad;
}
function rectPts(r: Rect, step = 4): [number, number][] {
  const out: [number, number][] = [], nx = Math.max(1, Math.ceil((r.hw * 2) / step)), nz = Math.max(1, Math.ceil((r.hd * 2) / step));
  for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) { const lx = -r.hw + (2 * r.hw * a) / nx, lz = -r.hd + (2 * r.hd * b) / nz; out.push([r.x + lx * r.c + lz * r.s, r.z - lx * r.s + lz * r.c]); }
  return out;
}
function densify(pts: [number, number, number][], step = 3): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]), k = Math.max(1, Math.ceil(L / step));
    for (let j = 0; j < k; j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k, a[2] + (b[2] - a[2]) * j / k]);
  }
  if (pts.length) out.push(pts[pts.length - 1]);
  return out;
}

export function auditIronworks(m: WorksManifest, env: AuditEnv): { issues: AuditIssue[]; counts: Record<string, number> } {
  const issues: AuditIssue[] = [];
  const add = (kind: string, what: string, x: number, z: number): void => { issues.push({ kind, what, x: Math.round(x), z: Math.round(z) }); };
  const byId = new Map(m.items.map((i) => [i.id, i]));
  const lineById = new Map(m.lines.map((l) => [l.id, l]));
  const R = m.items.map(rect);
  const allowed = (a: WorksItem, b: WorksItem): boolean => !!(a.over?.includes(b.id) || b.over?.includes(a.id) || a.over?.includes('kind:' + b.kind) || b.over?.includes('kind:' + a.kind));
  // ---- pieces ----
  m.items.forEach((it, i) => {
    const r = R[i];
    // on the course or its barriers
    // (under a course bridge with headroom over the piece is not on the course)
    const under = (x: number, z: number): boolean => { const cy = env.courseY(x, z); return cy !== null && cy - it.y > (it.h ?? 4) + 1; };
    if (rectPts(r, 3).some(([x, z]) => env.onCourse(x, z, 1) && !under(x, z))) add('on-course', it.kind + ' ' + it.id, it.x, it.z);
    // in another piece
    for (let j = i + 1; j < m.items.length; j++) if (!allowed(it, m.items[j]) && rectsOverlap(r, R[j], 0.3)) add('overlap', `${it.kind} ${it.id} / ${m.items[j].kind} ${m.items[j].id}`, (it.x + m.items[j].x) / 2, (it.z + m.items[j].z) / 2);
    // in a building of the world round it
    for (const s of env.solids ?? []) if (rectsOverlap(r, s, 0.5)) { add('in-building', `${it.kind} ${it.id} / ${s.what}`, it.x, it.z); break; }
    // ground contact
    if (!it.onDeck) {
      if (it.y - it.gHi > 0.35 && !it.padded) add('floating', `${it.kind} ${it.id} ${(it.y - it.gHi).toFixed(1)} m over the ground`, it.x, it.z);
      if (it.gHi - it.y > 0.6) add('buried', `${it.kind} ${it.id} ${(it.gHi - it.y).toFixed(1)} m into the ground`, it.x, it.z);
      if (it.padded && it.y - it.gLo > 6) add('tall-plinth', `${it.kind} ${it.id} on a ${(it.y - it.gLo).toFixed(1)} m pad`, it.x, it.z);
    }
    // a rail machine must be on its runway
    if (/crane|stacker|unloader/.test(it.kind)) {
      const ln = it.rails ? lineById.get(it.rails) : undefined;
      if (!ln) add('crane-off-rails', `${it.kind} ${it.id} has no runway`, it.x, it.z);
      else if (!densify(ln.pts, 2).some((p) => Math.hypot(p[0] - it.x, p[2] - it.z) < Math.max(it.hw, it.hd) + 2)) add('crane-off-rails', `${it.kind} ${it.id} not on ${ln.id}`, it.x, it.z);
    }
    if (it.needsWater && it.front) { const d = Math.max(it.hw, it.hd); if (![d, d + 10, d + 20].some((k) => env.water(it.x + it.front![0] * k, it.z + it.front![1] * k))) add('quay-dry', `${it.kind} ${it.id} does not reach the water`, it.x, it.z); }
    // loading door facing a wall (or the water)
    if (it.front && !it.needsWater) {
      // the half size of the side the door is on: front along the piece's local z (its depth) or local x (its width)
      const d =Math.abs(it.front[0] * r.s + it.front[1] * r.c) > 0.7 ? it.hd : it.hw;
      const px = it.x + it.front[0] * (d + 7), pz = it.z + it.front[1] * (d + 7);
      const wall = m.items.find((o, j) => j !== i && !allowed(it, o) && !/crane/.test(o.kind) && inRect(R[j], px, pz, 0.5));
      if (wall) add('door-faces-wall', `${it.kind} ${it.id} faces ${wall.kind} ${wall.id}`, px, pz);
      else if (env.water(px, pz)) add('door-faces-water', `${it.kind} ${it.id}`, px, pz);
    }
    if (it.door !== undefined && it.h !== undefined && (it.door < 2.0 || it.door > it.h * 0.9)) add('scale', `${it.kind} ${it.id} door ${it.door} m in a ${it.h} m building`, it.x, it.z);
  });
  // ---- lines ----
  for (const ln of m.lines) {
    const D = densify(ln.pts, 3), atGrade = ln.kind === 'rail' || ln.kind === 'road' || ln.kind === 'fence' || ln.kind === 'craneRail';
    let crossed = false;
    for (const p of D) {
      if (!env.onCourse(p[0], p[2], ln.kind === 'road' ? -2.0 : -1.2)) continue;
      if (atGrade) { const cy = env.courseY(p[0], p[2]); if (cy !== null && cy - p[1] > 5.5) continue;           // under a course bridge
        if (!crossed) add('across-track', `${ln.kind} ${ln.id} at grade across the course`, p[0], p[2]); crossed = true; continue; }
      const cy = env.courseY(p[0], p[2]);
      if (cy !== null && p[1] - cy < 6.0 && !crossed) { add('low-crossing', `${ln.kind} ${ln.id} ${(p[1] - cy).toFixed(1)} m over the track`, p[0], p[2]); crossed = true; }
    }
    for (const s of ln.supports ?? []) if (env.onCourse(s[0], s[1], 0.5)) add('support-on-track', `${ln.kind} ${ln.id}`, s[0], s[1]);
    // through a building it does not serve (at-grade lines; overhead lines run over low ones)
    if (atGrade) {
      const hit = new Set<string>();
      for (const p of D) m.items.forEach((it, j) => { if (hit.has(it.id) || ln.through?.includes(it.id) || /crane|stacker|unloader|sign|bollard|light/.test(it.kind)) return; if (inRect(R[j], p[0], p[2], -0.5)) { hit.add(it.id); add('line-through-building', `${ln.kind} ${ln.id} through ${it.kind} ${it.id}`, p[0], p[2]); } });
      if (ln.kind === 'rail' || ln.kind === 'road') for (const p of D) { const g = env.ground(p[0], p[2]); if (Math.abs(p[1] - g) > 0.8) { add(p[1] > g ? 'line-floating' : 'line-buried', `${ln.kind} ${ln.id} ${(p[1] - g).toFixed(1)} m`, p[0], p[2]); break; } }
    }
    ln.ends.forEach((e, k) => {
      const p = k === 0 ? ln.pts[0] : ln.pts[ln.pts.length - 1];
      if (e.t === 'none') {
        const what = ln.kind === 'rail' ? 'rail-dead-end' : ln.kind === 'road' ? 'road-to-nowhere' : ln.kind === 'conveyor' ? 'conveyor-to-nothing' : ln.kind === 'pipe' ? 'pipe-to-nothing' : ln.kind === 'craneRail' ? 'runway-open-end' : '';
        if (what) add(what, `${ln.kind} ${ln.id} end ${k}`, p[0], p[2]);
      } else if (e.t === 'item') {
        const it = byId.get(e.id);
        if (!it || !inRect(rect(it), p[0], p[2], 12)) add('dangling', `${ln.kind} ${ln.id} end ${k} misses ${e.id}`, p[0], p[2]);
      } else if (e.t === 'line') {
        const o = lineById.get(e.id);
        if (!o || !densify(o.pts, 2).some((q) => Math.hypot(q[0] - p[0], q[2] - p[2]) < 4)) add('disconnected', `${ln.kind} ${ln.id} end ${k} misses ${e.id}`, p[0], p[2]);
      } else if (e.t === 'course') {
        if (!env.onCourse(p[0], p[2], 10)) add('road-to-nowhere', `${ln.kind} ${ln.id} end ${k} short of the course`, p[0], p[2]);
      }
    });
  }
  // ---- car parks ----
  for (const lot of m.lots) {
    const r = rect(lot);
    if (rectPts(r, 4).some(([x, z]) => env.onCourse(x, z, 1))) add('on-course', `${lot.kind} ${lot.id}`, lot.x, lot.z);
    if (lot.kind === 'parking') {
      const road = lot.access ? lineById.get(lot.access) : undefined;
      if (!road || !densify(road.pts, 2).some((p) => inRect(r, p[0], p[2], 6))) add('parking-no-access', `${lot.id}`, lot.x, lot.z);
    }
  }
  for (const f of env.misfits ?? []) add('out-of-place', f.what, f.x, f.z);
  const counts: Record<string, number> = {};
  for (const i of issues) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
  counts.total = issues.length;
  return { issues, counts };
}
