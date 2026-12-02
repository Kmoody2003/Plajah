// Skiing: runs cut down the mountain from the summit, a chairlift back up, and a skier who carves on the real terrain. Pure logic (no three.js)
// so it can be tested; mountainFx.ts draws the runs, the lift and the skis.
//
// A run is traced from the top: each 8 m step goes downhill, swinging across the fall line (a gentle run swings wide and stays shallow, a black
// run drops straight down the steep stuff) and steering round anything cliff-steep. Its colour comes from how steep it turned out.
// The skier: gravity along the slope, the skis' heading turned by steering; on the edges the skis carve (the velocity follows the heading with
// little loss), push it too hard and they skid (speed bleeds off). Snow friction, air drag (less in a tuck), a snowplough to brake; off the groomed
// run the snow is deep and slow. Too much sideways speed and you wipe out.

export interface SkiQuery { ground: (x: number, z: number) => number }
export type Grade = 'green' | 'blue' | 'black';
export interface Run { id: string; name: string; grade: Grade; pts: [number, number][]; drop: number; length: number }
export interface Lift { from: [number, number]; to: [number, number]; length: number }
export interface Resort { top: [number, number]; runs: Run[]; lift: Lift; base: [number, number] }

const G = 9.81;
function grad(q: SkiQuery, x: number, z: number): [number, number] { const e = 1.5; return [(q.ground(x + e, z) - q.ground(x - e, z)) / (2 * e), (q.ground(x, z + e) - q.ground(x, z - e)) / (2 * e)]; }

/** the highest point within r of a guess */
export function summit(q: SkiQuery, x: number, z: number, r = 400): [number, number] {
  let bx = x, bz = z, bh = q.ground(x, z);
  for (let step = r / 4; step > 4; step /= 2) for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2, nx = bx + Math.cos(a) * step, nz = bz + Math.sin(a) * step, h = q.ground(nx, nz);
    if (h > bh) { bh = h; bx = nx; bz = nz; }
  }
  return [bx, bz];
}

/** trace a run down from (x, z): swing = how far it zigzags off the fall line (radians), maxSlope = the steepest it will take on */
export function traceRun(q: SkiQuery, x: number, z: number, opts: { swing: number; maxSlope: number; drop: number; start: number; target?: [number, number] }): [number, number][] {
  const pts: [number, number][] = [[x, z]];
  const h0 = q.ground(x, z);
  const straight = opts.target ? Math.hypot(opts.target[0] - x, opts.target[1] - z) : Infinity;
  let dist = 0, px = x, pz = z;
  for (let i = 0; i < 600; i++) {
    const [gx, gz] = grad(q, px, pz), g = Math.hypot(gx, gz);
    if (g < 0.03 && i > 20 && !opts.target) break;                                       // flat: the bottom
    // downhill, blended toward the valley the run is heading for (so it never circles in a hollow), swinging across the fall line
    let ux = g > 1e-4 ? -gx / g : 0, uz = g > 1e-4 ? -gz / g : 0;
    let near = 1;
    if (opts.target) {
      const tx = opts.target[0] - px, tz = opts.target[1] - pz, tl = Math.hypot(tx, tz) || 1, w = Math.min(1, 0.05 / Math.max(g, 0.01)) * 0.6 + 0.4;
      ux = ux * (1 - w) + tx / tl * w; uz = uz * (1 - w) + tz / tl * w;
      if (tl < 150 || dist > straight * 2.5) break;                                        // in the valley, or wandering: the run ends here
      near = Math.min(1, tl / 400);                                                         // straighten out for the run-in to the bottom
    }
    let a = Math.atan2(ux, uz) + Math.sin(dist / 140 + opts.start) * opts.swing * near;
    // steer round cliffs: try turning further across the slope until the next step is skiable
    for (let k = 0; k < 6; k++) {
      const nx = px + Math.sin(a) * 8, nz = pz + Math.cos(a) * 8, s = (q.ground(px, pz) - q.ground(nx, nz)) / 8;
      if (s < opts.maxSlope) break;
      a += (Math.sin(dist / 140 + opts.start) >= 0 ? 1 : -1) * 0.25;
    }
    px += Math.sin(a) * 8; pz += Math.cos(a) * 8; dist += 8;
    pts.push([px, pz]);
    if (h0 - q.ground(px, pz) > opts.drop) break;
  }
  return pts;
}

/**
 * a run as the cheapest way down from (x, z) to a valley point over a 16 m grid: each step costs its length, much more if it climbs, and more
 * still if it is steeper than the run allows (a green run detours round what a black run goes straight down). Then smoothed into curves.
 */
export function pathRun(q: SkiQuery, x: number, z: number, target: [number, number], maxSlope: number): [number, number][] {
  const C = 16, pad = 500;
  const x0 = Math.min(x, target[0]) - pad, z0 = Math.min(z, target[1]) - pad, nx = Math.ceil((Math.max(x, target[0]) + pad - x0) / C), nz = Math.ceil((Math.max(z, target[1]) + pad - z0) / C);
  const H = new Float32Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = q.ground(x0 + i * C, z0 + j * C);
  const idx = (i: number, j: number): number => j * nx + i;
  const si = Math.round((x - x0) / C), sj = Math.round((z - z0) / C), ti = Math.round((target[0] - x0) / C), tj = Math.round((target[1] - z0) / C);
  const dist = new Float32Array(nx * nz).fill(Infinity), prev = new Int32Array(nx * nz).fill(-1), done = new Uint8Array(nx * nz);
  // a binary heap of [cost, cell]
  const heap: [number, number][] = [];
  const push = (c: number, n: number): void => { heap.push([c, n]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = (): [number, number] => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  dist[idx(si, sj)] = 0; push(0, idx(si, sj));
  const N: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [1, 2], [-2, 1], [-1, 2], [2, -1], [1, -2], [-2, -1], [-1, -2]];
  while (heap.length) {
    const [c, n] = pop(); if (done[n]) continue; done[n] = 1;
    const i = n % nx, j = (n / nx) | 0;
    if (i === ti && j === tj) break;
    for (const [a, b] of N) {
      const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
      const m = idx(ii, jj); if (done[m]) continue;
      const len = Math.hypot(a, b) * C, dh = H[m] - H[n], slope = -dh / len;
      const cost = len * (1 + 6 * Math.max(0, slope - maxSlope) ** 2 * 40) + Math.max(0, dh) * 40 + (slope < 0.05 && dh <= 0 ? len * 0.6 : 0);
      if (c + cost < dist[m]) { dist[m] = c + cost; prev[m] = n; push(c + cost, m); }
    }
  }
  const raw: [number, number][] = [];
  for (let n = idx(ti, tj); n >= 0; n = prev[n]) raw.push([x0 + (n % nx) * C, z0 + ((n / nx) | 0) * C]);
  raw.reverse();
  if (raw.length < 2) return [[x, z], target];
  raw[0] = [x, z];
  // smooth (Chaikin, twice), then resample every 8 m
  let pts = raw;
  for (let it = 0; it < 3; it++) { const o: [number, number][] = [pts[0]]; for (let k = 0; k < pts.length - 1; k++) { const [ax, az] = pts[k], [bx, bz] = pts[k + 1]; o.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]); } o.push(pts[pts.length - 1]); pts = o; }
  const out: [number, number][] = [pts[0]]; let acc = 0;
  for (let k = 1; k < pts.length; k++) { const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); acc += d; if (acc >= 8) { out.push(pts[k]); acc = 0; } }
  if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
  return out;
}

export function buildResort(q: SkiQuery, guess: [number, number], name = 'Glacier'): Resort {
  const top = summit(q, guess[0], guess[1]);
  const specs: { name: string; swing: number; maxSlope: number; start: number }[] = [
    { name: 'Easy Street', swing: 1.1, maxSlope: 0.3, start: 0 },
    { name: 'Ridgeline', swing: 0.7, maxSlope: 0.5, start: 2.1 },
    { name: 'The Chute', swing: 0.2, maxSlope: 0.85, start: 4.2 },
  ];
  // the valleys: the lowest points on a ring round the summit, far enough apart that the runs go different ways
  const ring = Array.from({ length: 36 }, (_, k) => { const a = (k / 36) * Math.PI * 2, R = 1800; return { a, p: [top[0] + Math.sin(a) * R, top[1] + Math.cos(a) * R] as [number, number], h: q.ground(top[0] + Math.sin(a) * R, top[1] + Math.cos(a) * R) }; }).sort((u, v) => u.h - v.h);
  const picks: typeof ring = [];
  for (const c of ring) if (picks.every((p) => Math.abs(Math.atan2(Math.sin(c.a - p.a), Math.cos(c.a - p.a))) > 0.7)) { picks.push(c); if (picks.length === 3) break; }
  const runs: Run[] = specs.map((s, i) => {
    const tgt = picks[i % picks.length]?.p;
    const pts = tgt ? pathRun(q, top[0], top[1], tgt, s.maxSlope) : traceRun(q, top[0], top[1], { ...s, drop: 330 });
    let len = 0, steep = 0;
    for (let k = 1; k < pts.length; k++) { const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); len += d; steep = Math.max(steep, (q.ground(...pts[k - 1]) - q.ground(...pts[k])) / d); }
    const drop = q.ground(...pts[0]) - q.ground(...pts[pts.length - 1]);
    const avg = drop / Math.max(1, len);
    const grade: Grade = avg < 0.14 ? 'green' : avg < 0.24 ? 'blue' : 'black';
    return { id: `${name}-${i}`, name: s.name, grade, pts, drop, length: len };
  });
  // grades relative to each other on this mountain: the gentlest is the green, the steepest the black
  const rank = [...runs].sort((u, v) => u.drop / u.length - v.drop / v.length);
  const NAMES: Record<Grade, string> = { green: 'Easy Street', blue: 'Ridgeline', black: 'The Chute' };
  rank.forEach((r0, k) => { r0.grade = (['green', 'blue', 'black'] as Grade[])[Math.min(2, k)]; r0.name = NAMES[r0.grade]; });
  // the lift: from the bottom of the gentlest run back to the top, in a straight line
  const easy = runs.reduce((a, b) => (b.drop / b.length < a.drop / a.length ? b : a));
  const base = easy.pts[easy.pts.length - 1];
  const dir = Math.atan2(top[0] - base[0], top[1] - base[1]);
  const to: [number, number] = [top[0] - Math.sin(dir) * 25, top[1] - Math.cos(dir) * 25];
  return { top, runs, base, lift: { from: base, to, length: Math.hypot(to[0] - base[0], to[1] - base[1]) } };
}

/** distance from a point to a run's centre line, and how far along it the nearest point is (m) */
export function onRun(run: Run, x: number, z: number): { d: number; s: number } {
  let best = Infinity, bs = 0, acc = 0;
  for (let k = 1; k < run.pts.length; k++) {
    const [ax, az] = run.pts[k - 1], [bx, bz] = run.pts[k], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, L = Math.sqrt(L2);
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) { best = d; bs = acc + L * t; }
    acc += L;
  }
  return { d: best, s: bs };
}

export interface SkiInput { steer: number; tuck: boolean; brake: boolean }
export type SkiEvent = { kind: 'wipeout'; speed: number } | { kind: 'finish'; time: number; run: string } | { kind: 'offpiste' } | { kind: 'start'; run: string };

export const RUN_HALF_W = 13;

export class Skier {
  x: number; z: number; y: number; vx = 0; vz = 0; heading: number; edge = 0;
  time = 0; run: Run | null; started = false; finished = false; down = 0;
  events: SkiEvent[] = [];
  private offT = 0;
  constructor(private q: SkiQuery, x: number, z: number, heading: number, run: Run | null) { this.x = x; this.z = z; this.y = q.ground(x, z); this.heading = heading; this.run = run; }
  get speed(): number { return Math.hypot(this.vx, this.vz); }
  drain(): SkiEvent[] { const e = this.events; this.events = []; return e; }

  step(dt: number, inp: SkiInput): SkiEvent[] {
    if (this.down > 0) { this.down -= dt; this.vx *= Math.exp(-dt * 3); this.vz *= Math.exp(-dt * 3); this.move(dt); return this.drain(); }
    const sp = this.speed;
    // the heading: steering swings the tips; quicker at low speed
    this.edge += (inp.steer - this.edge) * Math.min(1, dt * 6);
    this.heading += this.edge * dt * (1.1 + 2.2 / (1 + sp * 0.12));
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    // gravity along the slope (the downhill pull on the snow surface)
    const [gx, gz] = grad(this.q, this.x, this.z), k = G / (1 + gx * gx + gz * gz);
    this.vx -= gx * k * dt; this.vz -= gz * k * dt;
    // along the skis and across them: the edges hold the sideways part (a carve), shedding it costs speed (a skid)
    let along = this.vx * hx + this.vz * hz, lat = -this.vx * hz + this.vz * hx;
    const grip = (inp.brake ? 3 : 7) * (1 + Math.abs(this.edge));
    const keep = Math.exp(-dt * grip), shed = lat * (1 - keep);
    lat *= keep;
    along = Math.sign(along || 1) * Math.sqrt(Math.max(0, along * along + shed * shed * 0.6));   // most of the sideways speed turns into forward speed on a carve
    // resistance: snow friction (deep off the run), air drag, the snowplough
    const off = this.run ? onRun(this.run, this.x, this.z).d > RUN_HALF_W : true;
    const mu = (off ? 0.2 : 0.045) + (inp.brake ? 0.45 : 0), drag = inp.tuck ? 0.0022 : 0.0048;
    const dec = (mu * G + drag * along * along) * dt;
    along = Math.sign(along) * Math.max(0, Math.abs(along) - dec);
    if (along < 0) along *= Math.exp(-dt * 2);                                              // going backwards: the tails dig in
    if (!inp.brake && along < 4) along += 1.6 * dt;                                          // poling: on the flat (or off the top) you push yourself along
    this.vx = along * hx - lat * hz; this.vz = along * hz + lat * hx;
    // wipeout: sideways too fast, or a cliff at speed
    if (Math.abs(lat) > 8 || (Math.hypot(gx, gz) > 1.3 && this.speed > 16)) { this.events.push({ kind: 'wipeout', speed: this.speed }); this.down = 2.5; }
    if (off) { this.offT += dt; if (this.offT > 1 && this.offT - dt <= 1) this.events.push({ kind: 'offpiste' }); } else this.offT = 0;
    this.move(dt);
    // the clock: from leaving the top to the bottom of the run
    if (this.run) {
      const at = onRun(this.run, this.x, this.z);
      if (!this.started && at.s > 15) { this.started = true; this.time = 0; this.events.push({ kind: 'start', run: this.run.name }); }
      if (this.started && !this.finished) { this.time += dt; if (at.s > this.run.length - 20 && at.d < RUN_HALF_W * 2) { this.finished = true; this.events.push({ kind: 'finish', time: this.time, run: this.run.name }); } }
    }
    return this.drain();
  }
  private move(dt: number): void { this.x += this.vx * dt; this.z += this.vz * dt; this.y = this.q.ground(this.x, this.z); }
}
