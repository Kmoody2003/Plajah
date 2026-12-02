// The skater: rolling, ramps, air, flip tricks, grabs, spins, grinds and manuals, with combos and a score. Pure logic (no three.js) so it can be
// tested; skateFx.ts draws it.
//
// On the ground the board keeps its speed along the surface: rolling up a transition trades speed for height and back down gives it back (energy,
// less a little rolling friction), so a quarter pipe carries you up and, at the coping, launches you straight up for air and back down into it.
// Ollie: hold SPACE to crouch, let go to pop (longer crouch, higher pop). In the air: FLIP (kickflip, heelflip, shove-it, 360 flip, impossible by
// the direction held), GRAB (indy, melon, stalefish, nosegrab, tailgrab; held for points), spin with left/right. GRIND near a rail, ledge or coping
// locks on (50-50, 5-0, nosegrind, boardslide, crooked by your angle to it); keep your balance with left/right. MANUAL on the flat, balanced with
// forward/back. Tricks chained without touching down plainly make a combo: its points times the number of tricks. Land it clean or bail.

import { heightAt, slopeAt, type Grindable, type Park } from './park';

export interface SkateInput { push: boolean; brake: boolean; left: boolean; right: boolean; ollie: boolean; flip: boolean; grab: boolean; grind: boolean }
export type SkateEvent =
  | { kind: 'trick'; name: string; points: number } | { kind: 'land'; combo: number; tricks: number; total: number } | { kind: 'bail'; lost: number }
  | { kind: 'grind'; name: string } | { kind: 'manual' } | { kind: 'air' };
type Mode = 'ground' | 'air' | 'grind' | 'manual' | 'bail';

const G = 9.81, MAX_PUSH = 7.5, ROLL_MU = 0.012;
const FLIPS: Record<string, { pts: number; t: number }> = { Kickflip: { pts: 100, t: 0.38 }, Heelflip: { pts: 100, t: 0.38 }, 'Pop Shove-it': { pts: 75, t: 0.32 }, '360 Flip': { pts: 250, t: 0.55 }, Impossible: { pts: 200, t: 0.5 } };
const GRABS = ['Indy', 'Melon', 'Stalefish', 'Nosegrab', 'Tailgrab'];

export class Skater {
  x: number; y: number; z: number;
  /** travel direction on the ground (unit, horizontal) and speed along the surface (m/s, negative = rolling backwards) */
  ux = 0; uz = -1; s = 0;
  vx = 0; vy = 0; vz = 0;
  /** where the board points (yaw) and how far it has flipped/spun in this air */
  face: number; flipT = 0; flipName = ''; flipDur = 0; grabName = ''; grabT = 0; spun = 0;
  mode: Mode = 'ground';
  crouch = 0;                                         // ollie charge 0..1
  balance = 0;                                        // grind / manual balance -1..1
  grindOn: Grindable | null = null; grindT = 0; grindName = ''; grindDir = 1;
  combo = 0; comboTricks: string[] = []; total = 0; best = 0;
  bailT = 0;
  events: SkateEvent[] = [];
  private seed = 7; private lastFlip = false; private lastGrab = false; private lastGrind = false; private lastOllie = false; private airT = 0; private manualT = 0;

  constructor(private park: Park) { [this.x, this.y, this.z] = park.start; this.y = heightAt(park, this.x, this.z); this.face = Math.atan2(this.ux, this.uz); }
  private rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  drain(): SkateEvent[] { const e = this.events; this.events = []; return e; }
  get speed(): number { return this.mode === 'air' ? Math.hypot(this.vx, this.vy, this.vz) : Math.abs(this.s); }

  step(dt: number, inp: SkateInput): SkateEvent[] {
    const press = (now: boolean, last: boolean): boolean => now && !last;
    const flipP = press(inp.flip, this.lastFlip), grabP = press(inp.grab, this.lastGrab), grindP = press(inp.grind, this.lastGrind), ollieRelease = !inp.ollie && this.lastOllie;
    this.lastFlip = inp.flip; this.lastGrab = inp.grab; this.lastGrind = inp.grind; this.lastOllie = inp.ollie;
    switch (this.mode) {
      case 'bail': this.bailT -= dt; this.s *= Math.exp(-dt * 3); if (this.bailT <= 0) { this.mode = 'ground'; this.s = 0; } break;
      case 'ground': this.ground(dt, inp, ollieRelease, grindP); break;
      case 'manual': this.manualStep(dt, inp, ollieRelease); break;
      case 'air': this.airStep(dt, inp, flipP, grabP, grindP); break;
      case 'grind': this.grindStep(dt, inp, ollieRelease); break;
    }
    return this.drain();
  }

  // ---------------- on the ground ----------------
  private ground(dt: number, inp: SkateInput, ollie: boolean, grindP: boolean): void {
    // turning, pushing, braking
    const turn = (inp.left ? 1 : 0) - (inp.right ? 1 : 0);
    if (turn) { const a = turn * dt * (2.6 - Math.min(1.4, Math.abs(this.s) * 0.08)) * Math.sign(this.s || 1); const c = Math.cos(a), sn = Math.sin(a); [this.ux, this.uz] = [this.ux * c + this.uz * sn, -this.ux * sn + this.uz * c]; }
    if (inp.push && this.crouch === 0 && this.s < MAX_PUSH) this.s += 3.2 * dt;
    if (inp.brake) this.s -= Math.sign(this.s) * Math.min(Math.abs(this.s), 5 * dt);
    this.s -= Math.sign(this.s) * Math.min(Math.abs(this.s), ROLL_MU * G * dt);
    // the surface: move horizontally by the horizontal share of the speed; energy trades speed for height
    const [gx, gz] = slopeAt(this.park, this.x, this.z), m = gx * this.ux + gz * this.uz;
    const vh = this.s / Math.sqrt(1 + m * m);
    const nx = this.x + this.ux * vh * dt, nz = this.z + this.uz * vh * dt;
    const h0 = this.y, h1 = heightAt(this.park, nx, nz);
    // the coping: crossing a lip on the way up launches you straight up, back over the ramp
    const lip = this.crossedLip(this.x, this.z, nx, nz);
    if (lip && this.s > 2) { this.launchVert(lip.out, lip.h); return; }
    // rolling off an edge (a ledge, the top of a step): airborne
    if (h1 < h0 - 0.12 && this.s > 0.5) { this.vx = this.ux * vh; this.vz = this.uz * vh; this.vy = 0; this.x = nx; this.z = nz; this.goAir(); return; }
    // a wall too steep to climb at this speed: bounce off it
    if (h1 > h0 + 0.35) { this.s = -this.s * 0.3; return; }
    const s2 = this.s * this.s - 2 * G * (h1 - h0);
    if (s2 <= 0) { this.s = -Math.sign(this.s) * 0.2; this.ux = -this.ux; this.uz = -this.uz; this.s = Math.abs(this.s); this.face += Math.PI; }   // rolled to a stop on a ramp: back down it (fakie)
    else this.s = Math.sign(this.s) * Math.sqrt(s2);
    this.x = nx; this.z = nz; this.y = h1;
    // cross-slope pulls the line downhill
    const lat = -gx * this.uz + gz * this.ux;
    if (Math.abs(lat) > 0.05) { const a = -lat * dt * 0.8; const c = Math.cos(a), sn = Math.sin(a); [this.ux, this.uz] = [this.ux * c + this.uz * sn, -this.ux * sn + this.uz * c]; }
    // the board points along the travel (or backwards: fakie)
    const fwd = Math.atan2(this.ux, this.uz), dd = Math.atan2(Math.sin(this.face - fwd), Math.cos(this.face - fwd));
    this.face = Math.abs(dd) < Math.PI / 2 ? fwd : fwd + Math.PI;
    // the ollie: crouch while held, pop on release
    if (this.lastOllie) this.crouch = Math.min(1, this.crouch + dt * 2.2);
    if (ollie) { this.vy = 4.4 + this.crouch * 1.6; this.vx = this.ux * vh; this.vz = this.uz * vh; this.crouch = 0; this.goAir(); this.add('Ollie', 0); return; }
    if (!this.lastOllie) this.crouch = 0;
    if (grindP && this.slope() < 0.08 && Math.abs(this.s) > 1) { this.landT = 0; this.mode = 'manual'; this.balance = (this.rnd() - 0.5) * 0.2; this.manualT = 0; this.events.push({ kind: 'manual' }); }
    // the combo ends when you have been rolling plainly for a moment
    this.landT += dt;
    if (this.comboTricks.length && this.mode === 'ground' && this.landT > 0.45) this.endCombo();
  }
  private slope(): number { const [gx, gz] = slopeAt(this.park, this.x, this.z); return Math.hypot(gx, gz); }

  private crossedLip(x0: number, z0: number, x1: number, z1: number): { out: [number, number]; h: number } | null {
    for (const L of this.park.lips) {
      const ex = L.b[0] - L.a[0], ez = L.b[1] - L.a[1];
      const side = (px: number, pz: number): number => (px - L.a[0]) * L.out[0] + (pz - L.a[1]) * L.out[1];
      if (side(x0, z0) < 0 && side(x1, z1) >= 0) {
        const t = ((x1 - L.a[0]) * ex + (z1 - L.a[1]) * ez) / (ex * ex + ez * ez);
        if (t >= -0.02 && t <= 1.02 && (this.ux * L.out[0] + this.uz * L.out[1]) > 0.2) return { out: L.out, h: L.h };
      }
    }
    return null;
  }
  private launchVert(out: [number, number], h: number): void {
    // nearly all the speed goes up; a little carries back over the ramp so you come down into the transition
    this.vy = this.s * 0.95; this.vx = -out[0] * 0.35; this.vz = -out[1] * 0.35;
    this.y = h + 0.05; this.x -= out[0] * 0.1; this.z -= out[1] * 0.1;
    this.goAir();
  }
  private landT = 0;
  private goAir(): void { this.landT = 0; this.mode = 'air'; this.airT = 0; this.spun = 0; this.flipT = 0; this.flipName = ''; this.grabName = ''; this.grabT = 0; this.events.push({ kind: 'air' }); }

  // ---------------- in the air ----------------
  private airStep(dt: number, inp: SkateInput, flipP: boolean, _grabP: boolean, grindP: boolean): void {
    this.airT += dt;
    this.vy -= G * dt; this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    // spins
    const turn = (inp.left ? 1 : 0) - (inp.right ? 1 : 0);
    if (turn) { this.face += turn * 7 * dt; this.spun += Math.abs(turn * 7 * dt); }
    // flips (one per air) and grabs (held)
    if (flipP && !this.flipName && !this.grabName) {
      this.flipName = inp.left ? 'Heelflip' : inp.right ? 'Pop Shove-it' : inp.push ? '360 Flip' : inp.brake ? 'Impossible' : 'Kickflip';
      this.flipDur = FLIPS[this.flipName].t; this.flipT = 0;
    }
    if (this.flipName && this.flipT < this.flipDur) { this.flipT += dt; if (this.flipT >= this.flipDur) this.add(this.flipName, FLIPS[this.flipName].pts); }
    if (inp.grab && (!this.flipName || this.flipT >= this.flipDur)) {                       // a grab once any flip has finished
      if (!this.grabName) this.grabName = inp.left ? 'Melon' : inp.right ? 'Stalefish' : inp.push ? 'Nosegrab' : inp.brake ? 'Tailgrab' : 'Indy';
      this.grabT += dt;
    } else if (this.grabName && !inp.grab) { this.add(this.grabName, 150 + Math.round(this.grabT * 120)); this.grabName = '__done'; }
    // grinding: the button near a rail, ledge or coping locks on (falling onto one too)
    if ((inp.grind || grindP) && this.vy < 2) { const g = this.nearGrind(0.55); if (g) { this.startGrind(g); return; } }
    // landing
    const h = heightAt(this.park, this.x, this.z);
    if (this.y <= h) this.land(h);
  }

  private land(h: number): void {
    this.y = h;
    const vhx = this.vx, vhz = this.vz, vh = Math.hypot(vhx, vhz);
    // which way you roll away: along the horizontal velocity, or down the slope if you came straight down
    const [gx, gz] = slopeAt(this.park, this.x, this.z), g = Math.hypot(gx, gz);
    let ux: number, uz: number;
    if (vh > 0.6) { ux = vhx / vh; uz = vhz / vh; } else if (g > 0.05) { ux = -gx / g; uz = -gz / g; } else { ux = Math.sin(this.face); uz = Math.cos(this.face); }
    // the speed you keep: the velocity along the surface's slope in the direction you roll away (down a transition after vert air, it is most of it)
    const m = gx * ux + gz * uz, n = Math.sqrt(1 + m * m);
    const s = (this.vx * ux + this.vz * uz + this.vy * m) / n;
    // a clean landing: the flip finished, the grab let go, the board within 50 degrees of the way you are going (either end)
    const fwd = Math.atan2(ux, uz), off = Math.abs(Math.atan2(Math.sin(this.face - fwd), Math.cos(this.face - fwd)));
    const sideways = Math.min(off, Math.PI - off) > 0.9;
    const flipUnfinished = !!this.flipName && this.flipT < this.flipDur;
    const grabbing = !!this.grabName && this.grabName !== '__done';
    if (flipUnfinished || grabbing || sideways || this.y < -0.5 && Math.abs(this.vy) > 12) { this.bail(); return; }
    // spins count in halves
    const halves = Math.floor((this.spun + 0.5) / Math.PI);
    if (halves > 0) this.add(`${halves * 180}`, halves * 100);
    if (this.airT > 0.6) this.add('Air', Math.round(this.airT * 60));
    this.ux = ux; this.uz = uz; this.s = Math.max(0.5, Math.abs(s) * 0.92);
    this.mode = 'ground';
    // a combo carries on only through a manual or a grind; landing plainly cashes it in (next ground step)
  }

  // ---------------- grinds ----------------
  private nearGrind(r: number): Grindable | null {
    let best: Grindable | null = null, bd = r;
    for (const g of this.park.grinds) {
      const [ax, ay, az] = g.a, [bx, by, bz] = g.b, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((this.x - ax) * dx + (this.z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, py = ay + (by - ay) * t;
      const d = Math.hypot(px - this.x, pz - this.z), dy = this.y - py;
      if (d < bd && dy > -0.4 && dy < 0.9 && t > 0.02 && t < 0.98) { bd = d; best = g; }
    }
    return best;
  }
  private startGrind(g: Grindable): void {
    const [ax, , az] = g.a, [bx, , bz] = g.b, dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), ex = dx / L, ez = dz / L;
    const vh = Math.hypot(this.vx, this.vz), along = this.vx * ex + this.vz * ez;
    if (Math.abs(along) < 1.2 && vh < 1.2) return;                                        // too slow to slide anywhere
    this.grindOn = g; this.grindDir = along >= 0 ? 1 : -1;
    this.grindT = Math.max(0, Math.min(1, ((this.x - ax) * dx + (this.z - az) * dz) / (L * L)));
    this.s = Math.max(2.5, Math.abs(along) * 0.95 + vh * 0.1);
    // the grind is named by the angle of the board to the rail
    const railYaw = Math.atan2(ex * this.grindDir, ez * this.grindDir), off = Math.abs(Math.atan2(Math.sin(this.face - railYaw), Math.cos(this.face - railYaw)));
    const o = Math.min(off, Math.PI - off);
    const kind = o > 1.1 ? (g.kind === 'coping' ? 'Lipslide' : 'Boardslide') : o > 0.45 ? 'Crooked Grind' : this.lastFlip ? 'Nosegrind' : this.lastGrab ? '5-0' : '50-50';
    this.grindName = kind; this.balance = (this.rnd() - 0.5) * 0.3;
    this.mode = 'grind';
    this.events.push({ kind: 'grind', name: `${kind} (${g.name})` });
  }
  private grindStep(dt: number, inp: SkateInput, ollie: boolean): void {
    const g = this.grindOn!, [ax, ay, az] = g.a, [bx, by, bz] = g.b, L = Math.hypot(bx - ax, bz - az), slope = (by - ay) / L * this.grindDir;
    this.s += (-G * slope - 0.6) * dt;                                                    // gravity along a sloped rail, a little friction
    this.grindT += this.grindDir * this.s * dt / L;
    this.grindTime += dt;
    // balance: it drifts, faster the longer you hold it; left/right push it back
    this.balance += ((this.rnd() - 0.5) * 2.2 + Math.sign(this.balance) * 0.9) * dt * (1 + this.grindTime * 0.15);
    if (inp.left) this.balance -= 2.0 * dt; if (inp.right) this.balance += 2.0 * dt;
    const t = this.grindT, ex = (bx - ax) / L * this.grindDir, ez = (bz - az) / L * this.grindDir;
    this.x = ax + (bx - ax) * t; this.z = az + (bz - az) * t; this.y = ay + (by - ay) * t;
    const pts = Math.round(100 + this.grindTime * 60);
    if (Math.abs(this.balance) > 1) { this.bail(); return; }
    if (ollie || t < 0 || t > 1 || this.s < 0.3) {
      this.add(this.grindName, pts); this.grindTime = 0;
      this.vx = ex * this.s; this.vz = ez * this.s; this.vy = ollie ? 4.6 : 0.5; this.grindOn = null;
      this.goAir();
    }
  }
  private grindTime = 0;

  // ---------------- manuals ----------------
  private manualStep(dt: number, inp: SkateInput, ollie: boolean): void {
    this.manualT += dt;
    this.balance += ((this.rnd() - 0.5) * 1.8 + Math.sign(this.balance) * 0.8) * dt * (1 + this.manualT * 0.2);
    if (inp.push) this.balance -= 1.8 * dt; if (inp.brake) this.balance += 1.8 * dt;
    this.s -= Math.sign(this.s) * Math.min(Math.abs(this.s), 0.3 * dt);
    const vh = this.s;
    this.x += this.ux * vh * dt; this.z += this.uz * vh * dt;
    const h = heightAt(this.park, this.x, this.z);
    if (h < this.y - 0.12) { this.add('Manual', Math.round(50 + this.manualT * 60)); this.vx = this.ux * vh; this.vz = this.uz * vh; this.vy = 0; this.goAir(); return; }
    this.y = h;
    if (Math.abs(this.balance) > 1) { this.bail(); return; }
    if (ollie) { this.add('Manual', Math.round(50 + this.manualT * 60)); this.vx = this.ux * vh; this.vz = this.uz * vh; this.vy = 4.6; this.goAir(); return; }
    if (this.s < 0.4) { this.add('Manual', Math.round(50 + this.manualT * 60)); this.mode = 'ground'; this.landT = 0; }
  }

  // ---------------- scoring ----------------
  private add(name: string, pts: number): void {
    if (pts <= 0 && name !== 'Ollie') return;
    if (name !== 'Ollie') { this.combo += pts; this.comboTricks.push(name); this.events.push({ kind: 'trick', name, points: pts }); }
  }
  private endCombo(): void {
    const mult = this.comboTricks.length, total = this.combo * mult;
    this.total += total; this.best = Math.max(this.best, total);
    this.events.push({ kind: 'land', combo: total, tricks: mult, total: this.total });
    this.combo = 0; this.comboTricks = [];
  }
  private bail(): void {
    const lost = this.combo * Math.max(1, this.comboTricks.length);
    this.combo = 0; this.comboTricks = []; this.mode = 'bail'; this.bailT = 1.4; this.grindOn = null; this.vx = this.vy = this.vz = 0; this.s = 0;
    this.y = heightAt(this.park, this.x, this.z);
    this.events.push({ kind: 'bail', lost });
  }
}
