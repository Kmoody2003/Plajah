// Pickup basketball on a city court: half court, street rules. Pure game logic (no three.js) so it can be tested; basketballFx.ts draws it and
// region.ts feeds in the player on foot.
//
// Rules (the way a park run is played): 1s and 2s (a 1 inside the arc, a 2 outside), first to 11, win by 2. Losers' ball: after a basket the other
// side checks it up at the top. After a steal or a defensive rebound the ball has to be taken back past the arc before a basket counts.
// Ball out of bounds (or the man with it): the other side checks it.
//
// The ball is a real ball: it flies on gravity, bounces off the floor, the rim and the backboard, and counts when it drops through the hoop. A shot is
// aimed at the rim with an error from the distance, the shooter's skill, the release timing (the meter) and how closely it is contested.

export const COURT = { hw: 14, hd: 7.5, rimX: 12.425, rimY: 3.05, rimR: 0.23, boardX: 12.8, boardHalfW: 0.915, boardY0: 2.9, boardY1: 3.95, arc: 6.75, ballR: 0.12 };
const G = 9.81;
/** the court's floor height: the highest ground under its footprint (the slab is built up to it, so nothing pokes through) */
export function courtFloor(ground: (x: number, z: number) => number, cx: number, cz: number): number {
  let m = -Infinity;
  for (let i = -4; i <= 4; i++) for (let j = -2; j <= 2; j++) m = Math.max(m, ground(cx + i * (COURT.hw + 1) / 4, cz + j * (COURT.hd + 1) / 2));
  return m + 0.08;
}

export interface Hooper {
  id: number; team: 0 | 1; human: boolean; name: string; skill: number;
  x: number; z: number; vx: number; vz: number; face: number;
  y: number; vy: number;                              // jump
  /** ai: seconds holding the ball without getting anywhere */ hold: number;
}
export interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number; holder: number; lastTouch: number; shotBy: number; shotFrom2: boolean; inFlight: boolean }
export type HoopEvent =
  | { kind: 'shot'; by: number; two: boolean } | { kind: 'score'; by: number; points: number; team: 0 | 1 } | { kind: 'nocount'; by: number }
  | { kind: 'rim' } | { kind: 'board' } | { kind: 'miss' } | { kind: 'rebound'; by: number; offensive: boolean } | { kind: 'steal'; by: number }
  | { kind: 'block'; by: number } | { kind: 'pass'; by: number; to: number } | { kind: 'out'; team: 0 | 1 } | { kind: 'check'; team: 0 | 1 } | { kind: 'cleared'; team: 0 | 1 }
  | { kind: 'over'; winner: 0 | 1 };
export interface HumanInput { x: number; z: number; face: number; shoot: boolean; pass: boolean; steal: boolean; jump: boolean }

export const IDEAL_RELEASE = 0.55, RELEASE_WINDOW = 0.35;

const rimDist = (x: number, z: number): number => Math.hypot(x - COURT.rimX, z);
export const isTwo = (x: number, z: number): boolean => rimDist(x, z) > COURT.arc || (Math.abs(z) > 6.6 && x > COURT.rimX - 1.5);

export class Pickup {
  readonly players: Hooper[] = [];
  readonly ball: Ball;
  score: [number, number] = [0, 0];
  readonly target = 11;
  /** the side with the ball has to take it back past the arc before a basket counts */
  cleared = true;
  possession: 0 | 1 = 0;
  over = false; winner: 0 | 1 | null = null;
  pause = 0;                                          // a beat after a basket or a check
  time = 0;
  /** the human's shot meter: seconds the shoot button has been held */
  charge = -1;
  private seed: number;
  private prevBallY = 0;
  private pendingShot: { by: number; timing: number } | null = null;
  events: HoopEvent[] = [];
  private react = new Map<number, { t: number; x: number; z: number }>();

  constructor(team0: { name: string; skill: number; human?: boolean }[], team1: { name: string; skill: number }[], seed = 1) {
    this.seed = (seed * 9301 + 49297) % 233280 || 1;
    const add = (p: { name: string; skill: number; human?: boolean }, team: 0 | 1, i: number): void => {
      const x = team === 0 ? COURT.rimX - 8.5 : COURT.rimX - 3, z = (i - 1) * 3;
      this.players.push({ id: this.players.length, team, human: !!p.human, name: p.name, skill: Math.max(0.1, Math.min(1, p.skill)), x, z, vx: 0, vz: 0, face: 0, y: 0, vy: 0, hold: 0 });
    };
    team0.forEach((p, i) => add(p, 0, i)); team1.forEach((p, i) => add(p, 1, i));
    this.ball = { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, holder: -1, lastTouch: -1, shotBy: -1, shotFrom2: false, inFlight: false };
    this.check(1);                                    // the visitors (the residents) give you the ball first: you check it up
    this.check(0);
  }
  private rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  private gauss(): number { return (this.rnd() + this.rnd() + this.rnd() - 1.5) * 1.15; }
  drain(): HoopEvent[] { const e = this.events; this.events = []; return e; }
  get human(): Hooper | undefined { return this.players.find((p) => p.human); }
  holder(): Hooper | null { return this.ball.holder >= 0 ? this.players[this.ball.holder] : null; }

  /** the ball to a team at the top of the key */
  check(team: 0 | 1): void {
    const ps = this.players.filter((p) => p.team === team);
    const p = ps.find((q) => q.human) ?? ps[0];
    p.x = COURT.rimX - 8.2; p.z = 0;
    Object.assign(this.ball, { holder: p.id, lastTouch: p.id, inFlight: false, shotBy: -1, vx: 0, vy: 0, vz: 0, x: p.x, y: 1, z: 0 });
    this.possession = team; this.cleared = true; this.pause = 0.8; this.charge = -1;
    this.events.push({ kind: 'check', team });
  }

  step(dt: number, inp?: HumanInput): HoopEvent[] {
    if (this.over) return [];
    this.time += dt;
    const h = this.human;
    if (h && inp) { h.vx = (inp.x - h.x) / Math.max(dt, 1e-3); h.vz = (inp.z - h.z) / Math.max(dt, 1e-3); h.x = inp.x; h.z = inp.z; h.face = inp.face; }
    if (this.pause > 0) { this.pause -= dt; this.moveBallWithHolder(); return this.drain(); }
    // the human's actions
    if (h && inp) this.humanActs(h, inp, dt);
    for (const p of this.players) {
      // jumps
      if (p.y > 0 || p.vy > 0) { p.vy -= G * dt; p.y += p.vy * dt; if (p.y <= 0) { p.y = 0; p.vy = 0; } }
      if (!p.human) this.think(p, dt);
    }
    // a shot about to leave the hand (the release is at the top of the jump)
    if (this.pendingShot) { const s = this.players[this.pendingShot.by]; if (s.vy <= 0.5 || s.y > 0.45) { this.release(s, this.pendingShot.timing); this.pendingShot = null; } }
    // the ball
    const subs = 4;
    for (let k = 0; k < subs; k++) this.ballPhysics(dt / subs);
    this.moveBallWithHolder();
    this.pickUps();
    this.bounds();
    return this.drain();
  }

  private humanActs(h: Hooper, inp: HumanInput, dt: number): void {
    const has = this.ball.holder === h.id;
    if (has) {
      if (inp.shoot) { if (this.charge < 0) { this.charge = 0; h.vy = 3.6; } else this.charge += dt; }
      else if (this.charge >= 0) {
        const timing = Math.max(0, 1 - Math.abs(this.charge - IDEAL_RELEASE) / RELEASE_WINDOW);
        this.charge = -1; this.release(h, timing);
      }
      if (inp.pass) { const mate = this.players.filter((p) => p.team === h.team && p !== h).sort((a, b) => this.openness(b) - this.openness(a))[0]; if (mate) this.passTo(h, mate); }
    } else {
      this.charge = -1;
      if (inp.jump && h.y === 0) h.vy = 4.2;
      if (inp.steal) { const c = this.holder(); if (c && c.team !== h.team && Math.hypot(c.x - h.x, c.z - h.z) < 1.3) this.tryStrip(h, c); }
    }
  }

  /** distance from a player to the nearest defender */
  openness(p: Hooper): number { let m = 99; for (const q of this.players) if (q.team !== p.team) m = Math.min(m, Math.hypot(q.x - p.x, q.z - p.z)); return m; }

  private release(s: Hooper, timing: number): void {
    if (this.ball.holder !== s.id) return;
    const D = rimDist(s.x, s.z), layup = D < 1.8;
    const two = isTwo(s.x, s.z);
    // contest: the nearest defender's closeness and whether he is up in the air
    let contest = 0, blocker: Hooper | null = null;
    for (const q of this.players) if (q.team !== s.team) { const d = Math.hypot(q.x - s.x, q.z - s.z); const c = Math.max(0, 1 - d / 2.2) * (q.y > 0.15 ? 1.4 : 0.8); if (c > contest) { contest = c; blocker = q; } }
    if (blocker && blocker.y > 0.25 && Math.hypot(blocker.x - s.x, blocker.z - s.z) < 1.0 && this.rnd() < 0.18 + 0.25 * blocker.skill - 0.1 * s.skill) {
      // swatted
      const ax = s.x - blocker.x, az = s.z - blocker.z, L = Math.hypot(ax, az) || 1;
      Object.assign(this.ball, { holder: -1, inFlight: false, shotBy: -1, lastTouch: blocker.id, x: s.x, y: 2.6, z: s.z, vx: ax / L * 4, vy: 1.5, vz: az / L * 4 });
      this.events.push({ kind: 'block', by: blocker.id });
      return;
    }
    const h0 = layup ? 2.8 : 2.35 + s.y * 0.6;
    const sd = (layup ? 0.05 : 0.05 + 0.028 * D * (1.15 - s.skill)) + (1 - timing) * (layup ? 0.12 : 0.32) + contest * 0.2;
    // aim at the middle of the rim; the error lands the ball short/long and left/right of it
    const along = this.gauss() * sd, side = this.gauss() * sd * 0.7;
    const ux = (COURT.rimX - s.x) / (D || 1), uz = (0 - s.z) / (D || 1);
    const tx = COURT.rimX + ux * along - uz * side, tz = 0 + uz * along + ux * side;
    const rx = s.x + ux * 0.3, rz = s.z + uz * 0.3;                                     // the ball leaves the hands a little in front of the shooter
    const dx = tx - rx, dz = tz - rz, Dh = Math.hypot(dx, dz) || 0.01, dy = COURT.rimY + 0.02 - h0;
    const th = (layup ? 62 : 51) * Math.PI / 180;
    const denom = 2 * Math.cos(th) ** 2 * (Dh * Math.tan(th) - dy);
    const v = Math.sqrt(Math.max(1, G * Dh * Dh / Math.max(0.05, denom)));
    const vh = v * Math.cos(th);
    Object.assign(this.ball, { holder: -1, inFlight: true, shotBy: s.id, shotFrom2: two, lastTouch: s.id, x: rx, y: h0, z: rz, vx: dx / Dh * vh, vy: v * Math.sin(th), vz: dz / Dh * vh });
    this.prevBallY = h0;
    s.hold = 0;
    this.events.push({ kind: 'shot', by: s.id, two });
  }

  private passTo(a: Hooper, b: Hooper): void {
    const dx = b.x + b.vx * 0.35 - a.x, dz = b.z + b.vz * 0.35 - a.z, D = Math.hypot(dx, dz) || 1, t = Math.max(0.25, D / 11);
    Object.assign(this.ball, { holder: -1, inFlight: false, shotBy: -1, lastTouch: a.id, x: a.x, y: 1.3, z: a.z, vx: dx / t, vy: (1.3 - 1.3) / t + G * t / 2, vz: dz / t });
    a.hold = 0;
    this.events.push({ kind: 'pass', by: a.id, to: b.id });
  }

  private tryStrip(d: Hooper, c: Hooper): void {
    if (this.rnd() < 0.08 + 0.25 * d.skill - 0.2 * c.skill) {
      Object.assign(this.ball, { holder: -1, inFlight: false, shotBy: -1, lastTouch: d.id, x: c.x, y: 0.7, z: c.z, vx: (d.x - c.x) * 1.5, vy: 1, vz: (d.z - c.z) * 1.5 });
      this.events.push({ kind: 'steal', by: d.id });
    }
  }

  private moveBallWithHolder(): void {
    const c = this.holder(); if (!c) return;
    const b = this.ball, fx = Math.sin(c.face), fz = Math.cos(c.face);
    const dribbling = Math.hypot(c.vx, c.vz) > 0.3 && this.charge < 0;
    b.x = c.x + fx * 0.35 + fz * 0.2; b.z = c.z + fz * 0.35 - fx * 0.2;
    b.y = c.y + (dribbling || !c.human ? 0.25 + Math.abs(Math.sin(this.time * 7.5 + c.id)) * 0.75 : 1.25);
    b.vx = c.vx; b.vy = 0; b.vz = c.vz;
  }

  private ballPhysics(dt: number): void {
    const b = this.ball; if (b.holder >= 0) return;
    const C = COURT, r = C.ballR;
    b.vy -= G * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    // the rim: a ring in the horizontal plane
    const hx = b.x - C.rimX, hz = b.z, hl = Math.hypot(hx, hz) || 1e-6;
    const px = C.rimX + hx / hl * C.rimR, pz = hz / hl * C.rimR, dxr = b.x - px, dyr = b.y - C.rimY, dzr = b.z - pz, dr = Math.hypot(dxr, dyr, dzr);
    if (dr < r) {
      const nx = dxr / dr, ny = dyr / dr, nz = dzr / dr, vn = b.vx * nx + b.vy * ny + b.vz * nz;
      b.x = px + nx * r; b.y = C.rimY + ny * r; b.z = pz + nz * r;
      if (vn < 0) {
        b.vx -= 1.55 * vn * nx; b.vy -= 1.55 * vn * ny; b.vz -= 1.55 * vn * nz; b.vx *= 0.92; b.vz *= 0.92;
        // a ball sitting on the rim rolls off one way or the other (in or out)
        if (Math.abs(b.vy) < 1 && Math.hypot(b.vx, b.vz) < 0.6) { const a = this.rnd() * Math.PI * 2; b.vx += Math.cos(a) * 0.8; b.vz += Math.sin(a) * 0.8; }
        this.events.push({ kind: 'rim' });
      }
    }
    // the backboard
    if (b.x + r > C.boardX && b.x < C.boardX + 0.1 && Math.abs(b.z) < C.boardHalfW && b.y > C.boardY0 && b.y < C.boardY1 && b.vx > 0) { b.x = C.boardX - r; b.vx = -b.vx * 0.6; this.events.push({ kind: 'board' }); }
    // through the hoop: coming down through the rim's plane inside the ring
    if (this.prevBallY > C.rimY && b.y <= C.rimY && b.vy < 0 && Math.hypot(b.x - C.rimX, b.z) < C.rimR - r * 0.35 && b.inFlight) this.scored();
    this.prevBallY = b.y;
    // the floor
    if (b.y < r) {
      b.y = r;
      if (b.vy < 0) { b.vy = -b.vy * 0.72; b.vx *= 0.85; b.vz *= 0.85; if (Math.abs(b.vy) < 0.4) b.vy = 0; }
      if (b.inFlight) { b.inFlight = false; this.events.push({ kind: 'miss' }); }
    }
  }

  private scored(): void {
    const b = this.ball, s = this.players[b.shotBy] ?? null;
    b.inFlight = false;
    if (!s) return;
    if (!this.cleared && s.team === this.possession) {
      // they never took it back: no basket, and the ball goes over
      this.events.push({ kind: 'nocount', by: s.id });
      this.check(s.team === 0 ? 1 : 0); return;
    }
    const pts = b.shotFrom2 ? 2 : 1;
    this.score[s.team] += pts;
    this.events.push({ kind: 'score', by: s.id, points: pts, team: s.team });
    const [a, c] = this.score;
    if ((a >= this.target || c >= this.target) && Math.abs(a - c) >= 2) { this.over = true; this.winner = a > c ? 0 : 1; this.events.push({ kind: 'over', winner: this.winner }); return; }
    this.check(s.team === 0 ? 1 : 0);                 // losers' ball
  }

  private pickUps(): void {
    const b = this.ball; if (b.holder >= 0) return;
    if (b.inFlight && b.y > 2.0) return;              // nobody catches a shot on its way up
    let best: Hooper | null = null, bd = 0.75;
    for (const p of this.players) { const d = Math.hypot(p.x - b.x, p.z - b.z); if (d < bd && b.y < 2.1 + p.y) { bd = d; best = p; } }
    if (!best) return;
    const wasShot = b.shotBy >= 0, shooterTeam = wasShot ? this.players[b.shotBy].team : this.players[b.lastTouch]?.team;
    b.holder = best.id; b.lastTouch = best.id; b.inFlight = false; b.shotBy = -1; best.hold = 0;
    if (best.team !== this.possession) { this.possession = best.team; this.cleared = false; }   // a change of possession: take it back
    if (wasShot) this.events.push({ kind: 'rebound', by: best.id, offensive: best.team === shooterTeam });
  }

  private bounds(): void {
    const b = this.ball, C = COURT;
    const c = this.holder();
    if (c && !this.cleared && c.team === this.possession && isTwo(c.x, c.z) && rimDist(c.x, c.z) > C.arc + 0.3) { this.cleared = true; this.events.push({ kind: 'cleared', team: c.team }); }
    const outX = (x: number): boolean => x < 0 - 0.3 || x > C.hw + 0.3;
    if ((c && (outX(c.x) || Math.abs(c.z) > C.hd + 0.3)) || (!c && (outX(b.x) || Math.abs(b.z) > C.hd + 0.4) && b.y < 1.2)) {
      const last = this.players[b.lastTouch];
      const team: 0 | 1 = last ? (last.team === 0 ? 1 : 0) : 0;
      this.events.push({ kind: 'out', team });
      this.check(team);
    }
  }

  // ---------------- the AI ----------------
  private think(p: Hooper, dt: number): void {
    const b = this.ball, c = this.holder();
    let tx = p.x, tz = p.z, speed = 4.4;
    const mates = this.players.filter((q) => q.team === p.team && q !== p), opps = this.players.filter((q) => q.team !== p.team);
    if (c === p) {
      p.hold += dt;
      const D = rimDist(p.x, p.z), open = this.openness(p);
      if (!this.cleared) { tx = C2.top.x; tz = p.z * 0.6; speed = 4.0; }                    // take it back
      else if (D < 1.6 && p.y === 0) { this.pendingShot = { by: p.id, timing: 0.6 + 0.4 * p.skill * this.rnd() + 0.2 }; p.vy = 3.8; }
      else if (D < (isTwo(p.x, p.z) ? 7.6 : 6.5) && this.rnd() < dt * (0.25 + 1.4 * Math.max(0, Math.min(1, (open - 0.9) / 1.4))) * (0.7 + p.skill) && p.y === 0 && p.hold > 0.6) { this.pendingShot = { by: p.id, timing: Math.min(1, 0.45 + 0.55 * p.skill * (0.6 + 0.4 * this.rnd())) }; p.vy = 3.6; }
      else if (p.hold > 2.2 && mates.length && this.rnd() < dt * 1.5) { const m = mates.sort((a, q) => this.openness(q) - this.openness(a))[0]; if (this.openness(m) > 1.5) this.passTo(p, m); }
      else if (p.hold > 4.5 && p.y === 0) {                                                   // going nowhere: force it up, or reset out to the top
        if (D < 7.8) { this.pendingShot = { by: p.id, timing: 0.3 + 0.5 * p.skill * this.rnd() }; p.vy = 3.6; }
        else { tx = C2.top.x; tz = 0; p.hold = 3; }
      }
      else {
        // drive: toward the rim, stepping round the man in front
        const d = opps.sort((a, q) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(q.x - p.x, q.z - p.z))[0];
        tx = COURT.rimX - 0.8; tz = 0;
        if (d && Math.hypot(d.x - p.x, d.z - p.z) < 1.6) { const side = Math.sign(p.z - d.z || (p.id % 2 ? 1 : -1)); tz = p.z + side * 2.5; tx = p.x + 1.2; }
        // stay on the court: never drive past the baseline or into the corner
        tx = Math.min(tx, COURT.rimX - 0.4); tz = Math.max(-COURT.hd + 1.2, Math.min(COURT.hd - 1.2, tz));
        if (Math.abs(p.z) > COURT.hd - 1.6 && p.x > COURT.rimX - 2) { tx = COURT.rimX - 2.5; tz = p.z * 0.5; }
        speed = 3.8 + p.skill;
      }
    } else if (b.holder < 0) {
      // loose ball: the two nearest on each side go for it, the others get back
      const rank = this.players.filter((q) => q.team === p.team).sort((a, q) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z)).indexOf(p);
      if (rank < 2) { tx = b.x + b.vx * 0.25; tz = b.z + b.vz * 0.25; speed = 5.2; }
      else { tx = COURT.rimX - 5; tz = p.z; }
      if (b.inFlight && b.y > 2.6 && Math.hypot(b.x - p.x, b.z - p.z) < 1.2 && p.y === 0 && b.vy < 0 && this.rnd() < dt * 4) p.vy = 4.0;   // up for the board
    } else if (c && c.team === p.team) {
      // off the ball: spots round the arc
      const spots = [[COURT.rimX - 6.2, -4.2], [COURT.rimX - 6.2, 4.2], [COURT.rimX - 1.2, -6.0], [COURT.rimX - 1.2, 6.0]];
      const s = spots[(p.id + (this.cleared ? 0 : 1)) % spots.length]; tx = s[0]; tz = s[1]; speed = 3.5;
    } else if (c) {
      // defence: the man you have, between him and the rim
      const mine = opps[(p.id + 7) % opps.length] ?? c, guard = this.players.filter((q) => q.team === p.team).length >= opps.length ? mine : c;
      const g = guard === c || mates.every((m) => Math.hypot(m.x - c.x, m.z - c.z) > Math.hypot(p.x - c.x, p.z - c.z)) ? c : guard;
      // a defender reads the play a beat late (0.25-0.45 s): a quick first step gets past him
      const memo = this.react.get(p.id);
      if (!memo || this.time - memo.t > 0.45 - 0.2 * p.skill) { const ux = COURT.rimX - g.x, uz = -g.z, L = Math.hypot(ux, uz) || 1; this.react.set(p.id, { t: this.time, x: g.x + ux / L * 1.1, z: g.z + uz / L * 1.1 }); }
      const m = this.react.get(p.id)!; tx = m.x; tz = m.z; speed = 4.3;
      if (g === c) {
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if ((this.pendingShot?.by === c.id || c.y > 0.1) && d < 1.6 && p.y === 0 && this.rnd() < 0.5 + p.skill * 0.4) p.vy = 4.0;   // contest
        else if (d < 1.1 && this.rnd() < dt * (0.1 + 0.2 * p.skill)) this.tryStrip(p, c);
      }
    }
    // move (no running while in the air)
    const dx = tx - p.x, dz = tz - p.z, L = Math.hypot(dx, dz);
    const want = p.y > 0 ? 0 : Math.min(speed, L * 3);
    const wx = L > 0.01 ? dx / L * want : 0, wz = L > 0.01 ? dz / L * want : 0;
    p.vx += (wx - p.vx) * Math.min(1, dt * 8); p.vz += (wz - p.vz) * Math.min(1, dt * 8);
    p.x = Math.max(-0.2, Math.min(COURT.hw + 0.2, p.x + p.vx * dt)); p.z = Math.max(-COURT.hd - 0.2, Math.min(COURT.hd + 0.2, p.z + p.vz * dt));
    if (L > 0.05 || c) p.face = c && c.team !== p.team ? Math.atan2(c.x - p.x, c.z - p.z) : Math.atan2(p.vx || (COURT.rimX - p.x), p.vz || -p.z);
    // keep apart (no standing in each other)
    for (const q of this.players) if (q !== p) { const ax = p.x - q.x, az = p.z - q.z, d = Math.hypot(ax, az); if (d < 0.6 && d > 1e-4) { p.x += ax / d * (0.6 - d) * 0.5; p.z += az / d * (0.6 - d) * 0.5; } }
  }
}
const C2 = { top: { x: COURT.rimX - 8.2, z: 0 } };
