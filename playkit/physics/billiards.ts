// playkit/physics/billiards.ts
//
// Pool ball physics for every Plajah game that rolls balls on cloth.
//
// Nothing here steps through time. Between two contacts a ball's path is an exact parabola, so the solver works out
// when the next contact happens, jumps there, and solves it. A hard break cannot pass through a ball, and the result
// does not depend on the frame rate.
//
// The same shot gives the same result, bit for bit, in every browser and on the server. To keep that true this file
// uses only + - * / and Math.sqrt/abs/min/max/floor, which every JavaScript engine must round the same way. Never add
// Math.sin, cos, atan2, exp, pow or random here (tests/billiards.test.ts checks). A shot is whole numbers.
//
// Units: metres, seconds, radians. x runs along the table, y across it, z up. (0, 0) is the centre of the cloth.
// A ball's z is the height of its underside above the cloth.

export const G = 9.81;
export type Phase = 'rest' | 'spin' | 'roll' | 'slide' | 'air' | 'pocket' | 'off';

export interface BallState { id: number; x: number; y: number; /** In a pocket (its index), or -1. */ pocket: number; /** Knocked off the table. */ off?: boolean }

/** One stretch of a ball's path: position is p + v·s + a·s², turning is w + wa·s, with s = time − t. */
export interface PathPiece {
  t: number; phase: Phase;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  ax: number; ay: number; az: number;
  wx: number; wy: number; wz: number;
  wax: number; way: number; waz: number;
}
export interface BallPath { id: number; pieces: PathPiece[] }

export type ContactKind = 'cue' | 'ball' | 'cushion' | 'pocket' | 'cloth' | 'off';
/** `speed` is how hard the contact was, in metres a second: sound and rumble follow it. */
export interface Contact { t: number; kind: ContactKind; ball: number; other: number; speed: number; x: number; y: number }

export interface Cloth { slide: number; roll: number; /** Loss of side spin, rad/s². */ spin: number }
export const CLOTHS: Readonly<Record<'club' | 'tournament' | 'bar', Cloth>> = {
  tournament: { slide: 0.18, roll: 0.0085, spin: 9 },
  club: { slide: 0.2, roll: 0.0105, spin: 10.5 },
  bar: { slide: 0.23, roll: 0.0145, spin: 13 },
};

export interface Segment { x1: number; y1: number; x2: number; y2: number; /** Points to the playing side. */ nx: number; ny: number }
export interface Pocket { x: number; y: number; r: number; side: boolean }
export interface TableShape {
  /** Half the playing surface, cushion nose to cushion nose. */
  hx: number; hy: number; R: number; mass: number;
  /** Height of the cushion nose above the cloth. */
  nose: number;
  segments: Segment[]; corners: Array<{ x: number; y: number }>; pockets: Pocket[];
  headX: number; footX: number;
}

// ── the table ──────────────────────────────────────────────────────────
/** A 9-foot table to the usual tournament sizes: 116 mm corner mouths cut at 142°, 129 mm side mouths cut at 104°. */
export function nineFootTable(): TableShape {
  const hx = 1.27, hy = 0.635, R = 0.028575, m = 0.082, s = 0.0645, cut = 0.075, sideCut = 0.05;
  // cos and sin of 38° (180 − 142) and 76° (180 − 104)
  const c38 = 0.788010753606722, s38 = 0.6156614753256583, c76 = 0.24192189559966773, s76 = 0.9702957262759965;
  const segments: Segment[] = [], corners: Array<{ x: number; y: number }> = [];
  const seg = (x1: number, y1: number, x2: number, y2: number, towardX: number, towardY: number): void => {
    const dx = x2 - x1, dy = y2 - y1, l = Math.sqrt(dx * dx + dy * dy); let nx = -dy / l, ny = dx / l;
    if (nx * (towardX - x1) + ny * (towardY - y1) < 0) { nx = -nx; ny = -ny; }
    segments.push({ x1, y1, x2, y2, nx, ny });
  };
  for (const sy of [1, -1]) for (const sx of [1, -1]) {
    // half a long rail, its corner jaw and its side jaw
    const x0 = sx * s, x1 = sx * (hx - m), y = sy * hy, mouthX = sx * hx, mouthY = sy * hy;
    seg(x0, y, x1, y, x0, 0); corners.push({ x: x0, y }, { x: x1, y });
    seg(x1, y, x1 + sx * c38 * cut, y + sy * s38 * cut, mouthX, mouthY);
    seg(x0, y, x0 - sx * c76 * sideCut, y + sy * s76 * sideCut, 0, y);
  }
  for (const sx of [1, -1]) {
    const x = sx * hx, y = hy - m; seg(x, -y, x, y, 0, 0); corners.push({ x, y }, { x, y: -y });
    for (const sy of [1, -1]) seg(x, sy * y, x + sx * s38 * cut, sy * (y + c38 * cut), sx * hx, sy * hy);
  }
  const pockets: Pocket[] = [], c = 0.0315;
  for (const sy of [1, -1]) { for (const sx of [-1, 1]) pockets.push({ x: sx * (hx + c), y: sy * (hy + c), r: 0.062, side: false }); pockets.push({ x: 0, y: sy * (hy + 0.066), r: 0.0635, side: true }); }
  return { hx, hy, R, mass: 0.17, nose: 1.27 * R, segments, corners, pockets, headX: -hx / 2, footX: hx / 2 };
}

// ── the shot ───────────────────────────────────────────────────────────
/** Whole numbers only, so a shot survives any network unchanged. */
export interface Shot {
  /** Which way: any vector, up to ±1,000,000 a side. */ ax: number; ay: number;
  /** Cue speed in millimetres a second, 50 to 11,000. */ speed: number;
  /** Where the tip strikes, in thousandths of the ball's radius: right (+) and up (+). Together at most 500, past that the tip slips off. */ side: number; top: number;
  /** How far the back of the cue is raised: 0 flat, 577 = 60°. (The tangent of half the angle, in thousandths.) */ raise: number;
}
export const SHOT_LIMITS = { speedMin: 50, speedMax: 11000, tip: 500, raise: 640 } as const;
const whole = (v: unknown, lo: number, hi: number): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.floor(n + 0.5))) + 0 : 0; };
export function cleanShot(s: Partial<Shot>): Shot {
  const M = 1_000_000; let ax = whole(s.ax, -M, M), ay = whole(s.ay, -M, M), side = whole(s.side, -500, 500), top = whole(s.top, -500, 500);
  if (!ax && !ay) ax = 1;
  const off = Math.sqrt(side * side + top * top); if (off > 500) { side = whole((side * 499) / off, -500, 500); top = whole((top * 499) / off, -500, 500); }
  return { ax, ay, speed: whole(s.speed, SHOT_LIMITS.speedMin, SHOT_LIMITS.speedMax), side, top, raise: whole(s.raise, 0, SHOT_LIMITS.raise) };
}

// ── the solver ─────────────────────────────────────────────────────────
interface Ball extends PathPiece { id: number; until: number; /** Changes whenever the path does, so stale contacts are known. */ rev: number; path: PathPiece[]; pocket: number; self: number; what: number; index: number }
const E_BALL = 0.955, SLIP_RAIL = 0.17, BOUNCE = 0.56, GAP = 1e-6, NEVER = Infinity;
const CUE_MASS = 0.54, TIP = 1.76; // 1 + how well a leather tip gives the push back

/** Where a ball is `s` seconds into a piece. */
export const pieceAt = (p: PathPiece, s: number): { x: number; y: number; z: number } => ({ x: p.x + (p.vx + p.ax * s) * s, y: p.y + (p.vy + p.ay * s) * s, z: Math.max(0, p.z + (p.vz + p.az * s) * s) });
export function pieceFor(path: PathPiece[], t: number): PathPiece { let lo = 0, hi = path.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (path[mid].t <= t) lo = mid; else hi = mid - 1; } return path[lo]; }

/** Decide how a ball moves from here until something about it changes by itself. */
function setPhase(b: Ball, cloth: Cloth, R: number): void {
  b.ax = b.ay = b.az = b.wax = b.way = b.waz = 0; b.rev++;
  if (b.phase === 'pocket' || b.phase === 'off') { b.until = NEVER; b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0; return; }
  if (b.z > 0 || b.vz > 0) { b.phase = 'air'; b.az = -G / 2; b.until = b.t + (b.vz + Math.sqrt(b.vz * b.vz + 2 * G * b.z)) / G; return; }
  b.z = b.vz = 0;
  const ux = b.vx - R * b.wy, uy = b.vy + R * b.wx, u = Math.sqrt(ux * ux + uy * uy), v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
  const spinTime = Math.abs(b.wz) / cloth.spin; if (spinTime > 1e-9) b.waz = b.wz > 0 ? -cloth.spin : cloth.spin; else b.wz = 0;
  let end: number;
  if (u > 1e-7) {
    b.phase = 'slide'; const k = cloth.slide * G, dx = ux / u, dy = uy / u;
    b.ax = -0.5 * k * dx; b.ay = -0.5 * k * dy; b.wax = (-2.5 * k * dy) / R; b.way = (2.5 * k * dx) / R; end = (2 * u) / (7 * k);
  } else if (v > 1e-7) {
    b.phase = 'roll'; const k = cloth.roll * G, dx = b.vx / v, dy = b.vy / v; b.wx = -b.vy / R; b.wy = b.vx / R;
    b.ax = -0.5 * k * dx; b.ay = -0.5 * k * dy; b.wax = (k * dy) / R; b.way = (-k * dx) / R; end = v / k;
  } else { b.vx = b.vy = b.wx = b.wy = 0; b.phase = b.waz ? 'spin' : 'rest'; end = b.waz ? spinTime : NEVER; }
  if (b.waz && spinTime < end) end = spinTime;
  b.until = b.t + end;
}

/** Bring a ball's state forward to time t. */
function moveTo(b: Ball, t: number): void {
  const s = t - b.t; if (s <= 0) return;
  if (b.phase === 'rest' || b.phase === 'pocket' || b.phase === 'off') { b.t = t; return; }
  b.x += (b.vx + b.ax * s) * s; b.y += (b.vy + b.ay * s) * s; b.z += (b.vz + b.az * s) * s;
  b.vx += 2 * b.ax * s; b.vy += 2 * b.ay * s; b.vz += 2 * b.az * s; b.wx += b.wax * s; b.wy += b.way * s; b.wz += b.waz * s; b.t = t;
  if (b.phase !== 'air') b.z = b.vz = 0; else if (b.z < 0) b.z = 0;
}

// First time in (0, T] that c0 + c1 t + c2 t² + c3 t³ + c4 t⁴ comes down through zero.
const crit = [0, 0, 0, 0, 0], turn = [0, 0, 0, 0];
function polish(c0: number, c1: number, c2: number, c3: number, c4: number, lo: number, hi: number, down: boolean): number {
  let x = 0.5 * (lo + hi);
  for (let i = 0; i < 60; i++) {
    const f = c0 + x * (c1 + x * (c2 + x * (c3 + x * c4))), g = c1 + x * (2 * c2 + x * (3 * c3 + x * 4 * c4));
    if ((f > 0) === down) lo = x; else hi = x;
    let n = g !== 0 ? x - f / g : lo; if (!(n > lo && n < hi)) n = 0.5 * (lo + hi);
    if (Math.abs(n - x) < 1e-15 || hi - lo < 1e-15) return n; x = n;
  }
  return x;
}
export function firstDrop(c0: number, c1: number, c2: number, c3: number, c4: number, T: number): number {
  // the turning points of the curve, found from the turning points of its slope
  const a = 4 * c4, b = 3 * c3, c = 2 * c2, d = c1; let n = 0;
  if (a !== 0 || b !== 0) {
    let m = 0; turn[m++] = 0; const A = 3 * a, B = 2 * b;
    if (A === 0) { const r = -c / B; if (r > 0 && r < T) turn[m++] = r; }
    else { const D = B * B - 4 * A * c; if (D > 0) { const q = -0.5 * (B + (B < 0 ? -Math.sqrt(D) : Math.sqrt(D))); let r1 = q / A, r2 = q !== 0 ? c / q : 0; if (r1 > r2) { const h = r1; r1 = r2; r2 = h; } if (r1 > 0 && r1 < T) turn[m++] = r1; if (r2 > 0 && r2 < T) turn[m++] = r2; } }
    turn[m++] = T; let f0 = d;
    for (let i = 1; i < m; i++) { const x = turn[i], f1 = d + x * (c + x * (b + x * a)); if ((f0 > 0) !== (f1 > 0)) crit[n++] = polish(d, c, b, a, 0, turn[i - 1], x, f0 > 0); f0 = f1; }
  } else if (c !== 0) { const r = -d / c; if (r > 0 && r < T) crit[n++] = r; }
  crit[n++] = T; let at = 0, f0 = c0;
  for (let i = 0; i < n; i++) {
    const x = crit[i], f1 = c0 + x * (c1 + x * (c2 + x * (c3 + x * c4)));
    if (f1 <= 0 && f1 < f0) return f0 <= 0 ? at : polish(c0, c1, c2, c3, c4, at, x, true);
    at = x; f0 = f1;
  }
  return NEVER;
}

export interface SimResult { balls: BallState[]; paths: BallPath[]; contacts: Contact[]; time: number; /** True if the solver gave up; never expected. */ cut: boolean }
export interface SimOptions { cloth?: Cloth; /** Stop after this many contacts between balls (aim help). */ stopAfter?: number; /** Keep no paths: faster, for computer opponents. */ bare?: boolean }

export function simulate(table: TableShape, balls: ReadonlyArray<BallState>, cueId: number, rawShot: Partial<Shot>, options: SimOptions = {}): SimResult {
  const cloth = options.cloth ?? CLOTHS.club, { R, mass } = table, D = 2 * R, contacts: Contact[] = [], shot = cleanShot(rawShot);
  const list: Ball[] = balls.filter((b) => b.pocket < 0 && !b.off).map((b, index) => ({ id: b.id, index, x: b.x, y: b.y, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, wx: 0, wy: 0, wz: 0, wax: 0, way: 0, waz: 0, t: 0, phase: 'rest', until: NEVER, rev: 0, path: [], pocket: -1, self: NEVER, what: 0 }));
  const n = list.length, pairAt = new Float64Array(n * n).fill(NEVER), outX = table.hx + 0.16, outY = table.hy + 0.16;
  const live = (b: Ball): boolean => b.phase !== 'pocket' && b.phase !== 'off', still = (b: Ball): boolean => b.phase === 'rest' || b.phase === 'spin';
  const note = (b: Ball): void => { if (options.bare) return; const { t, phase, x, y, z, vx, vy, vz, ax, ay, az, wx, wy, wz, wax, way, waz } = b, last = b.path[b.path.length - 1], p = { t, phase, x, y, z, vx, vy, vz, ax, ay, az, wx, wy, wz, wax, way, waz }; if (last && last.t === t) b.path[b.path.length - 1] = p; else b.path.push(p); };

  // ── the cue ──
  const cue = list.find((b) => b.id === cueId);
  if (cue) {
    const l = Math.sqrt(shot.ax * shot.ax + shot.ay * shot.ay), dx = shot.ax / l, dy = shot.ay / l, V = shot.speed / 1000;
    const h = shot.raise / 1000, cos = (1 - h * h) / (1 + h * h), sin = (2 * h) / (1 + h * h);
    const a = (shot.side / 1000) * R, b = (shot.top / 1000) * R;
    // Everything in the cue's own frame: f along the cue, r to its right, u up across it. The push goes along f.
    const v = (TIP * V) / (1 + mass / CUE_MASS + (5 / (2 * R * R)) * (a * a + b * b));
    cue.vx = v * cos * dx; cue.vy = v * cos * dy; cue.vz = -v * sin;
    // spin = (contact point × push) · 5/(2R²); the point is a·r + b·u behind the centre, so with push v·f it is v(b·(u×f) + a·(r×f))
    const k = (5 * v) / (2 * R * R), rx = dy, ry = -dx, ux = dx * sin, uy = dy * sin, uz = cos, fx = dx * cos, fy = dy * cos, fz = -sin;
    cue.wx = k * (b * (uy * fz - uz * fy) + a * (ry * fz)); cue.wy = k * (b * (uz * fx - ux * fz) + a * (-rx * fz)); cue.wz = k * (b * (ux * fy - uy * fx) + a * (rx * fy - ry * fx));
    contacts.push({ t: 0, kind: 'cue', ball: cue.id, other: -1, speed: V, x: cue.x, y: cue.y });
    if (cue.vz < 0) bounce(cue, 0);
  }

  /** The cloth pushes back on a ball that comes down on it. */
  function bounce(b: Ball, quiet: number): void {
    const down = -b.vz, up = down > 0.18 ? (BOUNCE * down) / (1 + 0.2 * down) : 0, J = down + up, ux = b.vx - R * b.wy, uy = b.vy + R * b.wx, u = Math.sqrt(ux * ux + uy * uy);
    if (u > 1e-9) { const f = Math.min(cloth.slide * J, (2 * u) / 7), dx = ux / u, dy = uy / u; b.vx -= f * dx; b.vy -= f * dy; b.wx -= (2.5 * f * dy) / R; b.wy += (2.5 * f * dx) / R; }
    b.vz = up; b.z = 0; if (down > 0.25 && quiet) contacts.push({ t: b.t, kind: 'cloth', ball: b.id, other: -1, speed: down, x: b.x, y: b.y });
  }

  /** What this ball meets on its own: the end of its phase, a cushion, a jaw, a pocket, the edge of the table. */
  const alone = (b: Ball): void => {
    b.self = b.until; b.what = 0; if (!live(b) || still(b) || (b.vx === 0 && b.vy === 0 && b.ax === 0 && b.ay === 0)) return;
    let T = Math.min(b.until - b.t, 60); const { x, y, vx, vy, ax, ay } = b, v2 = vx * vx + vy * vy, va = vx * ax + vy * ay, a2 = ax * ax + ay * ay;
    const reach = Math.sqrt(v2) * T + Math.sqrt(a2) * T * T;
    if (Math.abs(x) + reach < table.hx - R - 0.09 && Math.abs(y) + reach < table.hy - R - 0.005) return;
    const hit = (t: number, what: number): void => { if (t < T || (t === T && b.what === 0 && t < b.until - b.t)) { T = t; b.self = b.t + t; b.what = what; } };
    const nearRound = (cx: number, cy: number, r: number): boolean => { const dx = x - cx, dy = y - cy, g = r + reach; return dx * dx + dy * dy <= g * g; };
    const round = (cx: number, cy: number, r: number): number => { if (!nearRound(cx, cy, r)) return NEVER; const dx = x - cx, dy = y - cy; return firstDrop(dx * dx + dy * dy - r * r, 2 * (dx * vx + dy * vy), v2 + 2 * (dx * ax + dy * ay), 2 * va, a2, T); };
    for (let i = 0; i < table.segments.length; i++) {
      const s = table.segments[i], c0 = (x - s.x1) * s.nx + (y - s.y1) * s.ny - R; if (c0 > reach || c0 < -2.2 * R) continue;
      const t = firstDrop(c0, vx * s.nx + vy * s.ny, ax * s.nx + ay * s.ny, 0, 0, T); if (t > T) continue;
      const px = x + (vx + ax * t) * t, py = y + (vy + ay * t) * t, ex = s.x2 - s.x1, ey = s.y2 - s.y1, along = (px - s.x1) * ex + (py - s.y1) * ey;
      if (along >= 0 && along <= ex * ex + ey * ey) hit(t, 100 + i);
    }
    for (let i = 0; i < table.corners.length; i++) hit(round(table.corners[i].x, table.corners[i].y, R), 200 + i);
    for (let i = 0; i < table.pockets.length; i++) { const p = table.pockets[i], t = round(p.x, p.y, p.r); if (t <= T && b.z + (b.vz + b.az * t) * t < 0.8 * R) hit(t, 300 + i); } // a ball in the air flies over the hole
    if (Math.abs(x) + reach > outX || Math.abs(y) + reach > outY) { hit(firstDrop(outX - x, -vx, -ax, 0, 0, T), 400); hit(firstDrop(outX + x, vx, ax, 0, 0, T), 400); hit(firstDrop(outY - y, -vy, -ay, 0, 0, T), 400); hit(firstDrop(outY + y, vy, ay, 0, 0, T), 400); }
  };

  const meet = (a: Ball, b: Ball): number => {
    if (!live(a) || !live(b) || (still(a) && still(b))) return NEVER;
    const T = Math.min(a.until, b.until) - now, limit = T > 60 ? 60 : T;
    const ta = now - a.t, tb = now - b.t; // both paths, started from now
    const dx = b.x + (b.vx + b.ax * tb) * tb - (a.x + (a.vx + a.ax * ta) * ta), dy = b.y + (b.vy + b.ay * tb) * tb - (a.y + (a.vy + a.ay * ta) * ta), dz = b.z + (b.vz + b.az * tb) * tb - (a.z + (a.vz + a.az * ta) * ta);
    const vx = b.vx + 2 * b.ax * tb - a.vx - 2 * a.ax * ta, vy = b.vy + 2 * b.ay * tb - a.vy - 2 * a.ay * ta, vz = b.vz + 2 * b.az * tb - a.vz - 2 * a.az * ta, ax = b.ax - a.ax, ay = b.ay - a.ay, az = b.az - a.az;
    const v2 = vx * vx + vy * vy + vz * vz, a2 = ax * ax + ay * ay + az * az, d2 = dx * dx + dy * dy + dz * dz, g = D + Math.sqrt(v2) * limit + Math.sqrt(a2) * limit * limit; if (d2 > g * g) return NEVER;
    const t = firstDrop(d2 - D * D, 2 * (dx * vx + dy * vy + dz * vz), v2 + 2 * (dx * ax + dy * ay + dz * az), 2 * (vx * ax + vy * ay + vz * az), a2, limit);
    return t === NEVER ? NEVER : now + t;
  };

  /** Two balls touch: they share speed along the line between them, and rub across it (throw, and spin passed on). */
  const strike = (a: Ball, b: Ball): void => {
    let nx = b.x - a.x, ny = b.y - a.y, nz = b.z - a.z; const l = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= l; ny /= l; nz /= l;
    const close = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny + (a.vz - b.vz) * nz;
    if (close > 0) {
      const e = close < 0.004 ? 0 : E_BALL, J = 0.5 * (1 + e) * close, sx = a.wx + b.wx, sy = a.wy + b.wy, sz = a.wz + b.wz;
      // speed of a's skin over b's where they touch, without the part along the line
      let tx = a.vx - b.vx - close * nx + R * (sy * nz - sz * ny), ty = a.vy - b.vy - close * ny + R * (sz * nx - sx * nz), tz = a.vz - b.vz - close * nz + R * (sx * ny - sy * nx);
      const s = Math.sqrt(tx * tx + ty * ty + tz * tz);
      a.vx -= J * nx; a.vy -= J * ny; a.vz -= J * nz; b.vx += J * nx; b.vy += J * ny; b.vz += J * nz;
      if (s > 1e-9) {
        const mu = 0.01 + 0.108 / (1 + 1.088 * s + 0.6 * s * s), f = Math.min(mu * J, s / 7); tx /= s; ty /= s; tz /= s;
        a.vx -= f * tx; a.vy -= f * ty; b.vx += f * tx; b.vy += f * ty; if (a.z > 0 || b.z > 0) { a.vz -= f * tz; b.vz += f * tz; }
        const k = (2.5 * f) / R, cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx; // same turn for both: each is pushed at the contact
        a.wx -= k * cx; a.wy -= k * cy; a.wz -= k * cz; b.wx -= k * cx; b.wy -= k * cy; b.wz -= k * cz;
      }
      contacts.push({ t: a.t, kind: 'ball', ball: a.id, other: b.id, speed: close, x: a.x + nx * R, y: a.y + ny * R });
      for (const c of [a, b]) if (c.z <= 0 && c.vz < 0) bounce(c, 0);
    }
    const fix = 0.5 * (D + GAP - l); if (fix > 0) { a.x -= nx * fix; a.y -= ny * fix; b.x += nx * fix; b.y += ny * fix; }
  };

  /**
   * Three or more balls touching (a rack, a cluster) press on each other at the same instant, and one pair at a time gives the
   * wrong break. So for the fraction of a millisecond it lasts they are squashed together as springs (Hertz contact: force ∝ squash^1.5).
   */
  const TOUCH = 0.0004, STIFF = 5.2e8, TICK = 2e-6;
  const crowd = (a: Ball, b: Ball): Ball[] | null => {
    if (a.z > 0 || b.z > 0) return null;
    const near = (p: Ball, q: Ball, g: number): boolean => { const dx = p.x - q.x, dy = p.y - q.y; return dx * dx + dy * dy < (D + g) * (D + g); };
    const others = list.filter((c) => c !== a && c !== b && live(c) && c.z <= 0 && c.phase !== 'air'); for (const c of others) moveTo(c, now);
    if (!others.some((c) => near(a, c, TOUCH) || near(b, c, TOUCH))) return null;
    const group = [a, b]; for (let i = 0; i < group.length; i++) for (const c of others) if (!group.includes(c) && near(group[i], c, 0.02)) group.push(c);
    return group.sort((p, q) => p.index - q.index);
  };
  const crush = (group: Ball[], speed: number): void => {
    const pairs: Array<[Ball, Ball]> = [], met = new Set<number>(), give = 0.0675 / Math.max(speed, 0.05), first = contacts.length;
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) { const p = group[i], q = group[j], dx = p.x - q.x, dy = p.y - q.y; if (dx * dx + dy * dy < (D + 0.02) * (D + 0.02)) pairs.push([p, q]); }
    for (let step = 0, idle = 0; step < 6000 && idle < 40; step++) {
      idle++;
      for (let i = 0; i < pairs.length; i++) {
        const p = pairs[i][0], q = pairs[i][1], dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy; if (d2 >= D * D) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, squash = D - d, close = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny; idle = 0;
        const push = ((STIFF * squash * Math.sqrt(squash) * Math.max(0, 1 + give * close)) / mass) * TICK; // change of speed this tick
        p.vx -= push * nx; p.vy -= push * ny; q.vx += push * nx; q.vy += push * ny;
        const swz = p.wz + q.wz, tx0 = p.vx - q.vx, ty0 = p.vy - q.vy, along = tx0 * nx + ty0 * ny, tx = tx0 - along * nx - R * swz * ny, ty = ty0 - along * ny + R * swz * nx, tz = R * ((p.wx + q.wx) * ny - (p.wy + q.wy) * nx), slip = Math.sqrt(tx * tx + ty * ty + tz * tz);
        if (slip > 1e-6) {
          const f = Math.min((0.01 + 0.108 / (1 + 1.088 * slip + 0.6 * slip * slip)) * push, slip / 7) / slip, k = (2.5 * f) / R;
          p.vx -= f * tx; p.vy -= f * ty; q.vx += f * tx; q.vy += f * ty;
          const cx = k * ny * tz, cy = -k * nx * tz, cz = k * (nx * ty - ny * tx); p.wx -= cx; p.wy -= cy; p.wz -= cz; q.wx -= cx; q.wy -= cy; q.wz -= cz;
        }
        const id = p.index * n + q.index; if (!met.has(id)) { met.add(id); contacts.push({ t: now, kind: 'ball', ball: p.id, other: q.id, speed: Math.max(0, close), x: p.x + nx * R, y: p.y + ny * R }); }
      }
      for (const b of group) { b.x += b.vx * TICK; b.y += b.vy * TICK; }
    }
    // the ball that came in is named first, as in an ordinary contact
    if (contacts.length > first + 1) { const c = contacts.slice(first).sort((p, q) => q.speed - p.speed || p.ball - q.ball || p.other - q.other); contacts.splice(first, c.length, ...c); }
  };

  /** A ball meets rubber. The nose sits above the ball's centre, so it pushes in and slightly down, and rubs. */
  const rail = (b: Ball, hx: number, hy: number, index: number): void => {
    let up = table.nose - (b.z + R); // nose above the centre
    if (up < -0.8 * R) { if (b.z > 0) { b.phase = 'off'; contacts.push({ t: b.t, kind: 'off', ball: b.id, other: index, speed: Math.sqrt(b.vx * b.vx + b.vy * b.vy), x: b.x, y: b.y }); return; } up = 0; }
    const s = up / R, c = Math.sqrt(1 - s * s), nx = hx * c, ny = hy * c, nz = -s, inward = -(b.vx * nx + b.vy * ny + b.vz * nz);
    if (inward > 0) {
      const e = inward < 0.01 ? 0 : 0.72 + 0.2 / (1 + 0.13 * inward + 0.012 * inward * inward), J = (1 + e) * inward; // soft rubber gives back less when hit hard
      // the ball's skin at the contact point, which is −R·n from its centre
      let tx = b.vx + inward * nx - R * (b.wy * nz - b.wz * ny), ty = b.vy + inward * ny - R * (b.wz * nx - b.wx * nz), tz = b.vz + inward * nz - R * (b.wx * ny - b.wy * nx);
      const slip = Math.sqrt(tx * tx + ty * ty + tz * tz); b.vx += J * nx; b.vy += J * ny; b.vz += J * nz;
      if (slip > 1e-9) {
        const f = Math.min(SLIP_RAIL * J, (2 * slip) / 7), k = (2.5 * f) / R; tx /= slip; ty /= slip; tz /= slip;
        b.vx -= f * tx; b.vy -= f * ty; b.vz -= f * tz; b.wx += k * (ny * tz - nz * ty); b.wy += k * (nz * tx - nx * tz); b.wz += k * (nx * ty - ny * tx);
      }
      if (b.z <= 0) b.vz = 0; // the slate holds it down: no hop
      contacts.push({ t: b.t, kind: 'cushion', ball: b.id, other: index, speed: inward, x: b.x - hx * R, y: b.y - hy * R });
    }
    b.x += hx * GAP; b.y += hy * GAP;
  };
  const drop = (b: Ball, i: number): void => { contacts.push({ t: b.t, kind: 'pocket', ball: b.id, other: i, speed: Math.sqrt(b.vx * b.vx + b.vy * b.vy), x: b.x, y: b.y }); b.phase = 'pocket'; b.pocket = i; };

  let now = 0, cut = false, hits = 0;
  const refresh = (b: Ball): void => { note(b); alone(b); for (const o of list) if (o !== b) { const i = Math.min(o.index, b.index), j = Math.max(o.index, b.index); pairAt[i * n + j] = meet(list[i], list[j]); } };
  for (const b of list) { setPhase(b, cloth, R); note(b); alone(b); }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairAt[i * n + j] = meet(list[i], list[j]);

  for (let step = 0; ; step++) {
    if (step > 20_000) { cut = true; break; }
    let at = NEVER, one = -1, two = -1;
    for (let i = 0; i < n; i++) { if (list[i].self < at) { at = list[i].self; one = i; two = -1; } for (let j = i + 1, k = i * n + j; j < n; j++, k++) if (pairAt[k] < at) { at = pairAt[k]; one = i; two = j; } }
    if (at === NEVER) break; now = at;
    const a = list[one]; moveTo(a, now);
    if (two >= 0) { const b = list[two]; moveTo(b, now);
      const l = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y)) || 1, close = ((a.vx - b.vx) * (b.x - a.x) + (a.vy - b.vy) * (b.y - a.y)) / l, group = close > 0.02 ? crowd(a, b) : null;
      if (group) crush(group, close); else strike(a, b);
      const changed = group ?? [a, b]; for (const c of changed) setPhase(c, cloth, R); for (const c of changed) refresh(c);
      if (options.stopAfter && ++hits >= options.stopAfter) break; continue; }
    const what = a.what;
    if (what === 0) {
      if (a.phase === 'air') { a.z = 0; const p = table.pockets.findIndex((q) => (a.x - q.x) * (a.x - q.x) + (a.y - q.y) * (a.y - q.y) < q.r * q.r); if (p >= 0) drop(a, p); else if (Math.abs(a.x) > table.hx + R || Math.abs(a.y) > table.hy + R) { a.phase = 'off'; contacts.push({ t: now, kind: 'off', ball: a.id, other: -1, speed: -a.vz, x: a.x, y: a.y }); } else bounce(a, 1); }
      else { // the end of a phase: land exactly on the next one
        const v = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
        if (a.phase === 'roll' && v < 1e-6) a.vx = a.vy = a.wx = a.wy = 0; else if (a.phase === 'slide') { const ux = a.vx - R * a.wy, uy = a.vy + R * a.wx; if (ux * ux + uy * uy < 1e-12) { a.wx = -a.vy / R; a.wy = a.vx / R; } }
        if (Math.abs(a.wz) < 1e-6) a.wz = 0;
      }
    } else if (what < 200) { const s = table.segments[what - 100]; rail(a, s.nx, s.ny, what - 100); }
    else if (what < 300) { const c = table.corners[what - 200], dx = a.x - c.x, dy = a.y - c.y, l = Math.sqrt(dx * dx + dy * dy); rail(a, dx / l, dy / l, what - 100); }
    else if (what < 400) drop(a, what - 300);
    else { a.phase = 'off'; contacts.push({ t: now, kind: 'off', ball: a.id, other: -1, speed: Math.sqrt(a.vx * a.vx + a.vy * a.vy), x: a.x, y: a.y }); }
    setPhase(a, cloth, R); refresh(a);
  }
  const by = new Map(list.map((b) => [b.id, b]));
  return {
    balls: balls.map((old) => { const b = by.get(old.id); return b ? { id: b.id, x: b.x, y: b.y, pocket: b.pocket, ...(b.phase === 'off' ? { off: true } : {}) } : { ...old }; }),
    paths: options.bare ? [] : list.map((b) => ({ id: b.id, pieces: b.path })), contacts, time: now, cut,
  };
}

// ── setting up ─────────────────────────────────────────────────────────
/** Repeatable small numbers, 0 up to 1. A racked triangle has gaps of a few hundredths of a millimetre, and no two are alike. */
export function seeded(seed: number): () => number { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const LOOSE = 0.00001;
const S60 = 0.8660254037844386;
export function rack(table: TableShape, game: 'eight' | 'nine', seed: number): BallState[] {
  const rnd = seeded(seed), R = table.R + 0.00001, spots: Array<[number, number]> = [], ids: number[] = [];
  const rest = (from: number[]): number[] => { for (let i = from.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), h = from[i]; from[i] = from[j]; from[j] = h; } return from; };
  if (game === 'eight') {
    for (let row = 0; row < 5; row++) for (let i = 0; i <= row; i++) spots.push([row * 2 * R * S60, (2 * i - row) * R]);
    const solids = rest([1, 2, 3, 4, 5, 6, 7]), stripes = rest([9, 10, 11, 12, 13, 14, 15]), flip = rnd() < 0.5, left = flip ? solids.pop()! : stripes.pop()!, right = flip ? stripes.pop()! : solids.pop()!, others = rest([...solids, ...stripes]);
    for (let i = 0; i < 15; i++) ids.push(i === 4 ? 8 : i === 10 ? left : i === 14 ? right : others.pop()!);
  } else {
    [1, 2, 3, 2, 1].forEach((count, row) => { for (let i = 0; i < count; i++) spots.push([row * 2 * R * S60, (2 * i - count + 1) * R]); });
    const others = rest([2, 3, 4, 5, 6, 7, 8]); for (let i = 0; i < 9; i++) ids.push(i === 0 ? 1 : i === 4 ? 9 : others.pop()!);
  }
  const loose = (): number => rnd() * LOOSE;
  return [{ id: 0, x: table.headX, y: 0, pocket: -1 }, ...spots.map(([x, y], i) => ({ id: ids[i], x: table.footX + x + loose(), y: y + loose(), pocket: -1 }))];
}

/** Is there room for a ball here (the cue ball in hand)? */
export const isFree = (table: TableShape, balls: ReadonlyArray<BallState>, id: number, x: number, y: number): boolean =>
  Math.abs(x) <= table.hx - table.R - GAP && Math.abs(y) <= table.hy - table.R - GAP && balls.every((b) => b.id === id || b.pocket >= 0 || b.off || (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y) > (2 * table.R + GAP) * (2 * table.R + GAP));
