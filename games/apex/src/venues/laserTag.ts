// Derby Laser Tag: the demolition-derby bowl with a laser emitter on every roof. Pure game logic (no three.js) like DerbyGame, which it extends, so it can be tested;
// region.ts draws the beams, the pickups and the HUD.
//
// Tagging: keep a rival inside your emitter's cone (±11°, 42 m) for 0.4 s and it is tagged. A tag from behind scores double. A ram on your nose also tags
// (2 points). A tagged car is jammed for 3 s: it cannot shoot and cannot be tagged again until it clears. Body damage still builds up from contact, at reduced
// rate. A car run down to nothing is not out: it is disabled for 4 s with its health restored, and whoever finished it scores 3. Nobody leaves the bowl,
// so the round runs for its full time and the highest score wins (in teams, the team total).
//
// Pickups sit at four pads round the bowl and come back 12 s after they are taken: SHIELD (blocks the next tag), RAPID (0.15 s lock for 8 s),
// EMP (jams every rival within 28 m) and BOOST (a shove forward).

import { DerbyGame, PAINTS, type DerbyArena, type DerbyCar, type DerbyHit } from './derbyGame';

export const TAG_RANGE = 42, TAG_CONE = 0.2, TAG_LOCK = 0.4, RAPID_LOCK = 0.15, JAM_T = 3, DISABLE_T = 4;
const PICK_R = 3.6, PICK_RESPAWN = 12, EMP_R = 28, RAPID_T = 8, SHIELD_T = 15, BOOST_V = 9, DAMAGE_SCALE = 0.6;

export type PickupKind = 'shield' | 'rapid' | 'emp' | 'boost';
export interface TagPickup { kind: PickupKind; x: number; z: number; down: number }
export interface TagState {
  team: number; score: number; tags: number; jam: number; lockOn: number; lock: number; shield: number; rapid: number;
}
export type TagEvent =
  | { kind: 'tag'; by: number; on: number; points: number; rear: boolean; ram: boolean }
  | { kind: 'blocked'; by: number; on: number }
  | { kind: 'disabled'; by: number; on: number }
  | { kind: 'pickup'; id: number; what: PickupKind; pad: number }
  | { kind: 'emp'; id: number; jammed: number[] };
export interface LaserTagOptions { teams?: boolean; limit?: number }

export class LaserTagGame extends DerbyGame {
  readonly tag: TagState[];
  readonly pickups: TagPickup[];
  readonly teams: boolean;
  /** what happened since the last drain (region.ts reads these for banners, sparks and sound) */
  events: TagEvent[] = [];

  constructor(arena: DerbyArena, aiCount: number, seed = 1, opts: LaserTagOptions = {}) {
    super(arena, aiCount, seed, opts.limit ?? 180);
    this.teams = !!opts.teams;
    this.tag = this.cars.map((c) => ({ team: this.teams ? c.id % 2 : c.id, score: 0, tags: 0, jam: 0, lockOn: -1, lock: 0, shield: 0, rapid: 0 }));
    if (this.teams) for (const c of this.cars) c.paint = c.id % 2 === 0 ? PAINTS[0] : PAINTS[1];
    const kinds: PickupKind[] = ['shield', 'rapid', 'emp', 'boost'];
    const spots: [number, number][] = [[arena.hw * 0.42, 0], [-arena.hw * 0.42, 0], [0, arena.hd * 0.42], [0, -arena.hd * 0.42]];
    this.pickups = spots.map(([lx, lz], i) => { const p = this.toWorld(lx, lz); return { kind: kinds[i], x: p.x, z: p.z, down: 0 }; });
  }

  drain(): TagEvent[] { const e = this.events; this.events = []; return e; }
  rivals(a: number, b: number): boolean { return a !== b && this.tag[a].team !== this.tag[b].team; }
  jammed(id: number): boolean { return this.tag[id].jam > 0; }
  teamScores(): [number, number] { const t: [number, number] = [0, 0]; this.tag.forEach((s, i) => { t[i % 2] += s.score; }); return t; }
  /** live locks for the beams: shooter, target and how far the lock has run (0..1) */
  beams(): { a: number; b: number; k: number }[] {
    const out: { a: number; b: number; k: number }[] = [];
    this.tag.forEach((s, i) => { if (s.lockOn >= 0 && s.jam <= 0) out.push({ a: i, b: s.lockOn, k: Math.min(1, s.lock / (s.rapid > 0 ? RAPID_LOCK : TAG_LOCK)) }); });
    return out;
  }
  /** the player's standing: 1 = leading */
  rank(id = 0): number { const me = this.tag[id].score; return 1 + this.tag.filter((s, i) => i !== id && s.score > me).length; }

  override step(dt: number, p: { x: number; z: number; yaw: number; v: number }): DerbyHit[] {
    if (this.over) return [];
    for (const c of this.cars) c.idle = 0;                                             // no sandbagging rule: the lasers keep everyone busy
    for (const s of this.tag) { s.jam = Math.max(0, s.jam - dt); s.rapid = Math.max(0, s.rapid - dt); s.shield = Math.max(0, s.shield - dt); }
    const hits = super.step(dt, p);
    if (this.over) return hits;
    this.lasers(dt);
    this.stepPickups(dt);
    this.checkOver();
    return hits;
  }

  /** the angle (radians) from car `s`'s nose to car `t`, and the distance */
  aimAt(s: DerbyCar, t: DerbyCar): { off: number; d: number } {
    const dx = t.x - s.x, dz = t.z - s.z, d = Math.hypot(dx, dz);
    let off = Math.atan2(dx, dz) - s.yaw; off = Math.atan2(Math.sin(off), Math.cos(off));
    return { off: Math.abs(off), d };
  }

  private lasers(dt: number): void {
    for (const s of this.cars) {
      const S = this.tag[s.id];
      if (S.jam > 0) { S.lockOn = -1; S.lock = 0; continue; }
      let best = -1, bo = TAG_CONE;
      for (const t of this.cars) {
        if (!this.rivals(s.id, t.id) || this.tag[t.id].jam > 0) continue;
        const a = this.aimAt(s, t);
        if (a.d > TAG_RANGE || a.d < 1) continue;
        if (a.off < bo) { bo = a.off; best = t.id; }
      }
      if (best !== S.lockOn) { S.lockOn = best; S.lock = 0; }
      if (best < 0) continue;
      S.lock += dt;
      if (S.lock >= (S.rapid > 0 ? RAPID_LOCK : TAG_LOCK)) {
        const t = this.cars[best];
        const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw), dx = s.x - t.x, dz = s.z - t.z, L = Math.hypot(dx, dz) || 1;
        const rear = (dx * fx + dz * fz) / L < -0.5;                                    // the shooter is behind the target
        this.landTag(s.id, best, rear ? 2 : 1, rear, false);
        S.lockOn = -1; S.lock = 0;
      }
    }
  }

  private landTag(by: number, on: number, points: number, rear: boolean, ram: boolean): void {
    const V = this.tag[on];
    if (V.jam > 0 || this.tag[by].jam > 0) return;
    if (V.shield > 0) { V.shield = 0; V.jam = 0.6; this.events.push({ kind: 'blocked', by, on }); return; }
    V.jam = JAM_T; V.lockOn = -1; V.lock = 0;
    const B = this.tag[by]; B.score += points; B.tags++;
    this.events.push({ kind: 'tag', by, on, points, rear, ram });
  }

  private stepPickups(dt: number): void {
    this.pickups.forEach((pk, i) => {
      if (pk.down > 0) { pk.down = Math.max(0, pk.down - dt); return; }
      for (const c of this.cars) {
        if (Math.hypot(c.x - pk.x, c.z - pk.z) > PICK_R) continue;
        const S = this.tag[c.id];
        pk.down = PICK_RESPAWN;
        this.events.push({ kind: 'pickup', id: c.id, what: pk.kind, pad: i });
        if (pk.kind === 'shield') S.shield = SHIELD_T;
        else if (pk.kind === 'rapid') S.rapid = RAPID_T;
        else if (pk.kind === 'boost') { if (!c.player) c.v = Math.min(c.v + BOOST_V, 24); }   // the player's boost is applied by the car physics (region.ts reads the event)
        else {
          const jammed: number[] = [];
          for (const o of this.cars) {
            if (!this.rivals(c.id, o.id) || Math.hypot(o.x - c.x, o.z - c.z) > EMP_R) continue;
            const O = this.tag[o.id];
            if (O.shield > 0) { O.shield = 0; continue; }
            O.jam = Math.max(O.jam, 2.5); O.lockOn = -1; O.lock = 0; jammed.push(o.id);
          }
          this.events.push({ kind: 'emp', id: c.id, jammed });
        }
        break;
      }
    });
  }

  // ---- contact: damage at a reduced rate, nobody goes out, a ram on the nose tags ----
  override hurt(victim: DerbyCar, by: number, dmg: number): void {
    if (dmg <= 0) return;
    victim.hp -= dmg * DAMAGE_SCALE;
    if (by >= 0) victim.lastHitBy = by;
    if (victim.hp > 0) return;
    victim.hp = 100;
    const V = this.tag[victim.id];
    V.jam = Math.max(V.jam, DISABLE_T); V.lockOn = -1; V.lock = 0; V.shield = 0;
    const credit = victim.lastHitBy;
    if (credit >= 0 && this.rivals(credit, victim.id)) { this.tag[credit].score += 3; this.cars[credit].kills++; }
    this.events.push({ kind: 'disabled', by: credit, on: victim.id });
  }

  private ramTag(a: DerbyCar, b: DerbyCar, hx: number, hz: number): void {
    const nose = (c: DerbyCar): number => { const dx = hx - c.x, dz = hz - c.z, L = Math.hypot(dx, dz) || 1; return (dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw)) / L; };
    const na = nose(a), nb = nose(b);
    const [r, v] = na >= nb ? [a, b] : [b, a];
    if (Math.max(na, nb) < 0.4 || !this.rivals(r.id, v.id)) return;
    this.landTag(r.id, v.id, 2, false, true);
  }

  protected override collide(a: DerbyCar, b: DerbyCar): DerbyHit | null {
    const h = super.collide(a, b);
    if (h && h.severity > 3) this.ramTag(a, b, h.x, h.z);
    return h;
  }

  override playerHit(j: number, rel: number, hx: number, hz: number, pushX: number, pushZ: number): void {
    super.playerHit(j, rel, hx, hz, pushX, pushZ);
    const o = this.cars[j];
    if (o && rel > 3) this.ramTag(this.player, o, hx, hz);
  }

  // ---- the AI: circle and line up shots, ram when close, grab pickups on the way ----
  protected override think(c: DerbyCar, dt: number): void {
    const S = this.tag[c.id];
    if (S.jam > 0) { this.advance(c, dt, S.jam > JAM_T ? 0 : 0.25, Math.sin(this.time * 2 + c.id) * 0.4); return; }
    if (c.target < 0 || !this.rivals(c.id, c.target) || this.tag[c.target].jam > 0 || this.rnd() < dt * 0.3) {
      let best = -1, bd = 1e9;
      for (const o of this.cars) {
        if (!this.rivals(c.id, o.id)) continue;
        const d = Math.hypot(o.x - c.x, o.z - c.z) * (o.player ? 0.75 : 1) * (this.tag[o.id].jam > 0 ? 2.5 : 1) * (0.8 + this.rnd() * 0.4);
        if (d < bd) { bd = d; best = o.id; }
      }
      c.target = best;
    }
    c.modeT -= dt;
    let throttle = 0, steer = 0;
    const t = c.target >= 0 ? this.cars[c.target] : null;
    // a pickup close by and nobody close: go and get it
    const pk = this.pickups.find((p) => p.down === 0 && Math.hypot(p.x - c.x, p.z - c.z) < 18);
    let tx: number, tz: number;
    if (pk && (!t || Math.hypot(t.x - c.x, t.z - c.z) > 22)) { tx = pk.x; tz = pk.z; }
    else if (t) { const lead = Math.min(0.6, Math.hypot(t.x - c.x, t.z - c.z) / 30); tx = t.x + Math.sin(t.yaw) * t.v * lead; tz = t.z + Math.cos(t.yaw) * t.v * lead; }
    else { tx = this.arena.cx; tz = this.arena.cz; }
    const d = Math.hypot(tx - c.x, tz - c.z);
    if (c.mode === 'backoff') {
      throttle = -0.8; steer = Math.sin(c.id * 1.7 + this.time) * 0.6;
      if (c.modeT <= 0) c.mode = 'aim';
    } else {
      // close in to ram, otherwise hold a firing distance and keep the nose on the target
      c.mode = d < 13 && this.rnd() < 0.985 ? 'charge' : 'aim';
      let off = Math.atan2(tx - c.x, tz - c.z) - c.yaw; off = Math.atan2(Math.sin(off), Math.cos(off));
      steer = Math.max(-1, Math.min(1, off * 2.2));
      if (c.mode === 'charge') throttle = Math.abs(off) > 1.9 ? 0.35 : 1;
      else throttle = Math.abs(off) > 1.2 ? 0.3 : d > 32 ? 0.85 : d > 20 ? 0.5 : 0.25;
    }
    const w = this.wallPen(c.x + Math.sin(c.yaw) * 3, c.z + Math.cos(c.yaw) * 3, 1.6);
    if (w.d > 0 && c.mode !== 'backoff') { c.stuck += dt; if (c.stuck > 0.6) { c.mode = 'backoff'; c.modeT = 1.1; c.stuck = 0; } } else c.stuck = 0;
    this.advance(c, dt, throttle, steer);
  }

  protected override checkOver(): void {
    if (this.over || this.time < this.limit) return;
    this.over = true;
    const me = this.tag[0];
    let placement: number;
    if (this.teams) { const [a, b] = this.teamScores(); placement = a >= b ? 1 : 2; }
    else placement = this.rank(0);
    this.result = { placement, kills: me.tags, survived: this.time, won: placement === 1, score: me.score, teamScores: this.teams ? this.teamScores() : undefined };
  }
}
