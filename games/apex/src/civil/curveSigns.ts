// Sharp curves signed the way a road engineer signs them (MUTCD 2C.07-2C.10 style), on every road and course: wherever a curve's radius is under what the
// road's design speed needs, each direction of travel gets a curve or turn warning sign with an advisory speed plate ahead of the bend, and the outside
// of the bend gets chevron alignment signs, spaced by the advisory speed, at least three in view. Where the outside falls away (a fill, a drop) the
// curve also needs a guardrail there (with terminals); where it is flat, the run-off can be widened with gravel. The audit counts sharp curves missing
// their signs or their barrier.

export interface CurveRoad { id: string; pts: number[][]; half: number; cls: string; /** km/h; otherwise from the class */ designKmh?: number; closed?: boolean }
export type CurveSignKind = 'curve' | 'turn' | 'hairpin' | 'plate' | 'chevron';
export interface CurveSign { kind: CurveSignKind; x: number; z: number; /** the way the sign faces (towards the traffic it is for), radians, atan2(dx, dz) */ yaw: number; /** the side of the road it stands on, seen by the traffic it is for */ side: 1 | -1; dir: 1 | -1; /** 'plate': mph */ mph?: number; /** the bend's hand for this sign's traffic, +1 to the right (the warning's arrow, the way a chevron points) */ hand?: 1 | -1 }
export interface SharpCurve {
  road: string; cls: string;
  /** resampled stations (STEP metres apart) from start to end of the sharp part, the apex station */
  s0: number; s1: number; apex: number;
  radius: number; designKmh: number; advisoryMph: number; /** degrees the road turns through the bend */ turnDeg: number;
  /** +1: the road bends to the right going forward (the outside is on the left, -1 side) */
  hand: 1 | -1;
  /** the outside of the bend, as points with their outward normal: where a barrier or a gravel run-off goes */
  outside: { x: number; z: number; nx: number; nz: number }[];
  signs: CurveSign[];
  /** directions whose warning is left off: traffic entering from the road's end, inside the warning distance */
  exempt: (1 | -1)[];
}

export const STEP = 5;
const E_MAX = 0.08;                                                                  // superelevation the designed roads carry (roadGrade.ts banks to about this)
const DESIGN_KMH: Record<string, number> = { freeway: 110, highway: 90, arterial: 70, ramp: 60, rural: 80, scenic: 80, circuit: 80, lane: 50, street: 50, drive: 30 };

/** side friction the AASHTO Green Book allows at a speed (km/h), the curve's comfort limit */
function sideFriction(kmh: number): number { return Math.max(0.08, Math.min(0.17, 0.188 - 0.0007 * kmh)); }
/** the smallest radius a road designed for `kmh` may have before the curve needs signing: R = V^2 / 127 (e + f) */
export function minRadius(kmh: number): number { return (kmh * kmh) / (127 * (E_MAX + sideFriction(kmh))); }
/** the speed a curve of radius r is comfortable at, km/h (solve the same relation for V) */
export function curveKmh(r: number): number {
  let v = Math.sqrt(127 * (E_MAX + 0.15) * r);
  for (let k = 0; k < 4; k++) v = Math.sqrt(127 * (E_MAX + sideFriction(v)) * r);
  return v;
}
/** the advisory speed plate: the curve's speed in mph, rounded down to 5, at least 10 */
export function advisoryMph(r: number): number { return Math.max(10, Math.floor(curveKmh(r) / 1.609 / 5) * 5); }
/** chevrons are required where the bend's advisory speed is 15 mph or more under the road's (MUTCD table 2C-5) */
export function needsChevrons(designKmh: number, mph: number): boolean { return designKmh / 1.609 - mph >= 15; }
/** chevron spacing by advisory speed (MUTCD table 2C-6), metres */
export function chevronSpacing(mph: number): number { return mph <= 15 ? 12 : mph <= 30 ? 24 : mph <= 45 ? 36 : 49; }
/** how far ahead of the bend the warning sign stands (MUTCD table 2C-4, condition B, roughly), metres */
export function warnDistance(designKmh: number, mph: number): number { const drop = designKmh - mph * 1.609; return Math.max(30, Math.min(150, 30 + drop * 1.6)); }

function resample(pts: number[][], step: number, closed: boolean): number[][] {
  const src = closed ? [...pts, pts[0]] : pts, out: number[][] = [[src[0][0], src[0][1]]];
  let carry = 0;
  for (let i = 0; i + 1 < src.length; i++) {
    const ax = src[i][0], az = src[i][1], dx = src[i + 1][0] - ax, dz = src[i + 1][1] - az, L = Math.hypot(dx, dz);
    let t = step - carry;
    while (t <= L) { out.push([ax + (dx * t) / L, az + (dz * t) / L]); t += step; }
    carry = L - (t - step);
  }
  return out;
}

/** the signed curvature (1/m, + to the right going forward) at each station, from the heading change over +-w stations */
function curvature(p: number[][], w: number, closed: boolean): number[] {
  const n = p.length, k = new Array<number>(n).fill(0);
  const at = (i: number): number[] | null => (closed ? p[((i % n) + n) % n] : i < 0 || i >= n ? null : p[i]);
  for (let i = 0; i < n; i++) {
    const a = at(i - w), b = at(i), c = at(i + w);
    if (!a || !b || !c) continue;
    const h1 = Math.atan2(b[0] - a[0], b[1] - a[1]), h2 = Math.atan2(c[0] - b[0], c[1] - b[1]);
    let d = h2 - h1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    // heading as atan2(dx, dz): a turn to the right (clockwise seen from above, +x is east, +z south) decreases it
    k[i] = -d / (w * STEP);                                                     // the two chords' midpoints are w stations apart
  }
  return k;
}

/**
 * Find every curve under the design-speed radius on each road and lay out its signs. `clearAt` says whether a sign may stand at x,z (not on another
 * road, not in water); a sign that can't stand is moved along the verge up to 10 m, then dropped. `minRun`: the shortest sharp part counted (metres).
 */
export function planCurveSigns(roads: CurveRoad[], o: { clearAt?: (x: number, z: number) => boolean; minRun?: number; designKmh?: (r: CurveRoad) => number } = {}): SharpCurve[] {
  const out: SharpCurve[] = [];
  for (const r of roads) {
    if (r.pts.length < 3) continue;
    const closed = !!r.closed, p = resample(r.pts, STEP, closed), n = p.length;
    if (n < 7) continue;
    const V = r.designKmh ?? o.designKmh?.(r) ?? DESIGN_KMH[r.cls] ?? 70, Rmin = minRadius(V);
    if (curveKmh(Rmin) - 1 <= 0) continue;
    const k = curvature(p, 3, closed);
    const sharp = k.map((v) => Math.abs(v) > 1 / Rmin);
    const minRun = Math.max(STEP * 2, o.minRun ?? 15);
    let i = 0;
    while (i < n) {
      if (!sharp[i]) { i++; continue; }
      const hand = (k[i] > 0 ? 1 : -1) as 1 | -1;
      let j = i; while (j + 1 < n && sharp[j + 1] && Math.sign(k[j + 1]) === hand) j++;
      if ((j - i) * STEP >= minRun) {
        let apex = i; for (let q = i; q <= j; q++) if (Math.abs(k[q]) > Math.abs(k[apex])) apex = q;
        const R = 1 / Math.abs(k[apex]), mph = advisoryMph(R);
        // the bend's whole turn: the heading change from a little before the sharp part to a little after
        let turn = 0;
        for (let q = i - 3; q <= j + 3; q++) {
          const a = closed ? p[(((q - 1) % n) + n) % n] : p[q - 1], b = closed ? p[((q % n) + n) % n] : p[q], c = closed ? p[(((q + 1) % n) + n) % n] : p[q + 1];
          if (!a || !b || !c) continue;
          let d = Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
          if (Math.sign(-d) === hand) turn += Math.abs(d);                                  // only the turning the bend's own way
        }
        if (mph * 1.609 < V - 8) out.push(signCurve(r, p, closed, i, j, apex, R, V, mph, hand, Math.min(180, (turn * 180) / Math.PI), o.clearAt));
      }
      i = j + 1;
    }
  }
  return out;
}

function tangent(p: number[][], i: number, closed: boolean): [number, number] {
  const n = p.length, a = p[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = p[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
  return [dx / L, dz / L];
}

function signCurve(r: CurveRoad, p: number[][], closed: boolean, s0: number, s1: number, apex: number, R: number, V: number, mph: number, hand: 1 | -1, turnDeg: number, clearAt?: (x: number, z: number) => boolean): SharpCurve {
  const n = p.length, signs: CurveSign[] = [], off = r.half + 2.4, exempt: (1 | -1)[] = [];
  const idx = (i: number): number | null => (closed ? ((i % n) + n) % n : i < 0 || i >= n ? null : i);
  // a sign whose spot is past the end of an open road stands at the road's end (the junction it is reached from), not nowhere
  const clampIdx = (i: number): number => (closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
  // the right of travel, for heading (tx, tz) on the map (+x east, +z south): (-tz, tx)
  const SLIDES = [0, 1, -1, 2, -2, 3, -3, 4, -4], FAR = [...SLIDES, 5, -5, 6, -6, 7, -7, 8, -8];   // a warning may move 40 m to find its spot, a chevron 20 m
  const place = (i: number, side: 1 | -1, dir: 1 | -1, kind: CurveSignKind, extra: Partial<CurveSign> = {}, set = off): boolean => {
    for (const slide of kind === 'chevron' ? SLIDES : FAR) {
      const q = clampIdx(i + slide * dir);
      const [tx, tz] = tangent(p, q, closed), fx = tx * dir, fz = tz * dir, rx = -fz, rz = fx;
      const x = p[q][0] + rx * side * set, z = p[q][1] + rz * side * set;
      if (signs.some((g) => g.kind === kind && g.dir === dir && Math.hypot(g.x - x, g.z - z) < 2)) continue;   // two chevrons on one spot are one
      if (clearAt && !clearAt(x, z)) continue;
      signs.push({ kind, x, z, yaw: Math.atan2(-fx, -fz), side, dir, ...extra });
      return true;
    }
    return false;
  };
  // a switchback (the road doubles back, 135 degrees or more) is a hairpin; a tight bend (30 mph or under) a turn; the rest a curve
  const bend: CurveSignKind = turnDeg >= 135 ? 'hairpin' : mph <= 30 ? 'turn' : 'curve';
  const warn = Math.round(warnDistance(V, mph) / STEP);
  for (const dir of [1, -1] as const) {
    const start = dir === 1 ? s0 : s1, handDir = (hand * dir) as 1 | -1;
    // the warning sign and its plate below it, on the right of the traffic it warns, `warn` ahead of the bend
    const warned = place(start - dir * warn, 1, dir, bend, { hand: handDir });
    if (warned) place(start - dir * warn, 1, dir, 'plate', { mph });
    // traffic that comes out of a junction (the road's end) inside the warning distance is slow already, and the only spot left is the junction's
    // mouth: there the warning is left off (MUTCD 2C.08) and the chevrons alone mark the bend
    else if (!closed && (dir === 1 ? start - warn < 0 : start + warn > n - 1)) exempt.push(dir);
    // chevrons on the outside of the bend, facing this direction's traffic (a right-hand bend's outside is the left), where the bend is 15 mph or
    // more under the road's speed (MUTCD table 2C-5: required there; under that the warning and its plate do)
    if (!needsChevrons(V, mph)) continue;
    const outSide = (-handDir) as 1 | -1, gap = Math.max(1, Math.round(chevronSpacing(mph) / STEP));
    const list: number[] = [];
    for (let q = s0; q <= s1; q += gap) list.push(q);
    while (list.length < 3) { list.push(list[list.length - 1] + gap); list.unshift(list[0] - gap); }
    let put = 0;
    for (const q of list) if (place(q, outSide, dir, 'chevron', { hand: handDir }, r.half + 1.8)) put++;
    // a short road or a crowded spot took some: fill in between, closer together, until three stand
    for (let q = s0; put < 3 && q <= s1 + gap; q++) if (place(q, outSide, dir, 'chevron', { hand: handDir }, r.half + 1.8)) put++;
  }
  const outside: SharpCurve['outside'] = [];
  for (let q = s0 - 4; q <= s1 + 4; q++) {
    const qi = idx(q); if (qi === null) continue;
    const [tx, tz] = tangent(p, qi, closed), ox = -(-tz) * hand, oz = -tx * hand;   // the outside: the left of travel for a right-hand bend
    outside.push({ x: p[qi][0], z: p[qi][1], nx: ox, nz: oz });
  }
  return { road: r.id, cls: r.cls, s0: s0 * STEP, s1: s1 * STEP, apex: apex * STEP, radius: Math.round(R * 10) / 10, turnDeg: Math.round(turnDeg), designKmh: V, advisoryMph: mph, hand, outside, signs, exempt };
}

export interface CurveAudit { curves: number; hairpins: number; missingSigns: number; missingBarrier: number; needBarrier: number; runoff: number; examples: { road: string; x: number; z: number; r: number; mph: number; why: string }[] }

/**
 * Each sharp curve: are its warning signs, plates and chevrons all standing (both directions: 2 warnings, 2 plates, 3+ chevrons a direction)? Where the
 * outside falls away (`dropAt` metres below the road, over `dropMin` counts), is a barrier (`heldAt`) along at least 70% of it?
 */
export function auditCurves(curves: SharpCurve[], o: { dropMin?: number; dropAt?: (x: number, z: number, nx: number, nz: number) => number; heldAt?: (x: number, z: number, nx: number, nz: number) => boolean; runoffAt?: (x: number, z: number) => boolean; examples?: number } = {}): CurveAudit {
  const a: CurveAudit = { curves: curves.length, hairpins: 0, missingSigns: 0, missingBarrier: 0, needBarrier: 0, runoff: 0, examples: [] };
  for (const c of curves) {
    if (c.turnDeg >= 135) a.hairpins++;
    const per = (d: 1 | -1, k: CurveSignKind | 'warn'): number => c.signs.filter((s) => s.dir === d && (k === 'warn' ? s.kind === 'curve' || s.kind === 'turn' || s.kind === 'hairpin' : s.kind === k)).length;
    const mid = c.outside[Math.floor(c.outside.length / 2)];
    const ex = (why: string): void => { if (a.examples.length < (o.examples ?? 12)) a.examples.push({ road: c.road, x: Math.round(mid.x), z: Math.round(mid.z), r: c.radius, mph: c.advisoryMph, why }); };
    const chev = needsChevrons(c.designKmh, c.advisoryMph) ? 3 : 0;
    if (([1, -1] as const).some((d) => (!c.exempt?.includes(d) && (per(d, 'warn') < 1 || per(d, 'plate') < 1)) || per(d, 'chevron') < chev)) { a.missingSigns++; ex('signs'); }
    if (o.dropAt) {
      const drops = c.outside.filter((q) => o.dropAt!(q.x, q.z, q.nx, q.nz) > (o.dropMin ?? 1));
      if (drops.length >= Math.max(2, c.outside.length * 0.2)) {
        a.needBarrier++;
        const held = o.heldAt ? drops.filter((q) => o.heldAt!(q.x, q.z, q.nx, q.nz)).length : 0;
        if (held < drops.length * 0.7) { a.missingBarrier++; ex('barrier'); }
      } else if (o.runoffAt && c.outside.some((q) => o.runoffAt!(q.x, q.z))) a.runoff++;
    }
  }
  return a;
}
