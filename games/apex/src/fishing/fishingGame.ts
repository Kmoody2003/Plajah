// A fishing session: one rod, one cast at a time. Pure game logic (no three.js) so it can be tested; region.ts draws the rod, line and bobber and feeds the input.
//
//   idle ── hold CAST ──▶ charging ── release ──▶ flight ──▶ waiting ──(bite)──▶ bite ── STRIKE in time ──▶ fight ──▶ landed
//                                                      ▲          │ reel it all in                │ too late                │ line snaps / hook thrown / spooled
//                                                      └──────────┴──────────────── idle ◀────────┴─────────────── lost ◀────┘
//
// Waiting: a still bait (worm, fly) gets bites while you leave it; a moving lure (spinner, crankbait, spoon) only while you reel it in. The bite rate rises
// with how many fish of that habitat take that lure at this hour, and a little in the rain. A worm gets nibbles first, then the bobber goes under.
// Fighting: the fish pulls (harder when it makes a run, less as it tires), you reel. Line tension follows both. Over 1.0 for a moment and the line snaps;
// slack for too long and the fish throws the hook; let it strip out all the line and it is gone. Keep pressure on and it tires: reel between runs, ease off during them.

import { biteWeights, LURES, sizeFor, spotRichness, type Conditions, type Lure, type Species } from './species';
import type { FishSpot } from './habitat';

export type FishPhase = 'idle' | 'charging' | 'flight' | 'waiting' | 'bite' | 'fight' | 'landed' | 'lost';
export interface FishInput { cast: boolean; reel: number; strike: boolean }
export interface Catch { species: string; name: string; kg: number; cm: number; trophy: boolean; habitat: FishSpot['habitat']; released: boolean; credits: number; at: number }
export type FishEvent =
  | { kind: 'cast'; distance: number } | { kind: 'splash' } | { kind: 'nibble' } | { kind: 'bite' } | { kind: 'hooked'; species: string }
  | { kind: 'missed' } | { kind: 'run' } | { kind: 'snap' } | { kind: 'thrown' } | { kind: 'spooled' } | { kind: 'landed'; c: Catch } | { kind: 'reeledIn' };

export const CAST_MIN = 6, CAST_MAX = 38, CHARGE_T = 1.1, FLIGHT_T = 0.75, BITE_WINDOW = 0.85, LINE_MAX = 110, REEL_SPEED = 2.2, SNAP_T = 0.25, SLACK_T = 2.6;

export class FishingSession {
  phase: FishPhase = 'idle';
  power = 0;                         // cast charge 0..1
  /** where the lure is: metres out from the rod along the cast heading */
  distance = 0;
  tension = 0;
  fishStamina = 1;                   // 0..1 of the hooked fish
  running = false;                   // the hooked fish is making a run
  /** the fish on the line (hidden from the player until it is landed) */
  hooked: { s: Species; kg: number; cm: number; frac: number; trophy: boolean } | null = null;
  last: Catch | null = null;
  bobber = 0;                        // bobber dip 0..1 for the drawing (nibbles and the bite)
  phaseT = 0;
  private seed: number;
  private biteIn = 0;                // seconds of "fishing time" until the next bite
  private nibbles = 0;
  private overT = 0; private slackT = 0; private runT = 0; private maxStam = 1;

  constructor(public spot: FishSpot, public lure: Lure, public cond: Conditions, seed = 1) {
    // scramble the seed (small seeds give tiny first draws from this generator) and burn a few
    let h = (Math.floor(seed) ^ 0x9e3779b9) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0; h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    this.seed = (h % 2147483646) + 1;
    for (let i = 0; i < 4; i++) this.rnd();
  }
  private rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return (this.seed - 1) / 2147483646; }
  private go(p: FishPhase): void { this.phase = p; this.phaseT = 0; }

  /** seconds of fishing (still bait left, or a lure being worked) to the next bite, drawn from an exponential with this spot's rate */
  biteRate(): number {
    const rich = spotRichness(this.spot.habitat, this.lure, this.cond);
    return (rich > 0 ? 1 / 22 : 0) * Math.min(2.2, 0.35 + rich * 0.55) * (1 + 0.25 * this.cond.rain);
  }

  step(dt: number, inp: FishInput): FishEvent[] {
    const ev: FishEvent[] = [];
    this.phaseT += dt;
    this.bobber = Math.max(0, this.bobber - dt * 2.5);
    switch (this.phase) {
      case 'idle':
      case 'landed':
      case 'lost':
        if (this.phase !== 'idle' && this.phaseT < 1.2) break;                       // a moment to look at the fish / the broken line
        if (inp.cast) { this.go('charging'); this.power = 0; }
        else if (this.phase !== 'idle') this.go('idle');
        break;
      case 'charging':
        this.power = Math.min(1, this.power + dt / CHARGE_T);
        if (!inp.cast) {
          this.distance = CAST_MIN + (CAST_MAX - CAST_MIN) * this.power * (this.lure === 'fly' ? 0.6 : this.lure === 'spoon' ? 1.1 : 1);
          ev.push({ kind: 'cast', distance: this.distance });
          this.go('flight');
        }
        break;
      case 'flight':
        if (this.phaseT >= FLIGHT_T) {
          ev.push({ kind: 'splash' });
          const r = this.biteRate();
          this.biteIn = r > 0 ? -Math.log(1 - this.rnd() * 0.999) / r : Infinity;
          this.nibbles = this.lure === 'worm' ? 1 + Math.floor(this.rnd() * 3) : 0;
          this.go('waiting');
        }
        break;
      case 'waiting': {
        const reel = Math.max(0, Math.min(1, inp.reel));
        this.distance -= reel * REEL_SPEED * 0.6 * dt;
        if (this.distance <= 2) { ev.push({ kind: 'reeledIn' }); this.go('idle'); break; }
        // a moving lure only fishes while it moves; still bait only while it is left alone
        const fishing = LURES[this.lure].moving ? reel > 0.15 : reel < 0.15;
        if (!fishing) break;
        this.biteIn -= dt;
        if (this.nibbles > 0 && this.biteIn < this.nibbles * 1.6) { this.nibbles--; this.bobber = 0.4; ev.push({ kind: 'nibble' }); }
        if (this.biteIn <= 0) { this.bobber = 1; ev.push({ kind: 'bite' }); this.go('bite'); }
        break;
      }
      case 'bite':
        this.bobber = 1;
        if (inp.strike) { this.hook(); ev.push({ kind: 'hooked', species: this.hooked!.s.id }); this.go('fight'); }
        else if (this.phaseT > BITE_WINDOW) {
          ev.push({ kind: 'missed' });
          const r = this.biteRate();
          this.biteIn = r > 0 ? -Math.log(1 - this.rnd() * 0.999) / r : Infinity;
          this.go('waiting');
        }
        break;
      case 'fight': this.fight(dt, inp, ev); break;
    }
    return ev;
  }

  private hook(): void {
    const pool = biteWeights(this.spot.habitat, this.lure, this.cond);
    let r = this.rnd() * pool.reduce((a, b) => a + b.w, 0), s = pool[0].s;
    for (const p of pool) { r -= p.w; if (r <= 0) { s = p.s; break; } }
    this.hooked = { s, ...sizeFor(s, this.rnd()) };
    this.maxStam = s.stamina * (0.6 + 0.8 * this.hooked.frac);
    this.fishStamina = 1; this.tension = 0.3; this.running = false; this.runT = 0; this.overT = 0; this.slackT = 0;
  }

  /** how hard the fish pulls right now (0..~1.2) */
  pull(): number {
    const f = this.hooked; if (!f) return 0;
    const size = 0.55 + 0.45 * f.frac;
    return f.s.power * size * (this.running ? 1.15 : 0.42) * (0.35 + 0.65 * this.fishStamina);
  }

  private fight(dt: number, inp: FishInput, ev: FishEvent[]): void {
    const f = this.hooked!;
    const reel = Math.max(0, Math.min(1, inp.reel));
    // runs come and go; a tired fish runs less
    this.runT -= dt;
    if (this.running && this.runT <= 0) { this.running = false; this.runT = 1 + this.rnd() * 2.5; }
    else if (!this.running && this.runT <= 0 && this.rnd() < dt * f.s.runs * 1.4 * (0.3 + 0.7 * this.fishStamina)) { this.running = true; this.runT = 1.2 + this.rnd() * 2.3; ev.push({ kind: 'run' }); }
    const pull = this.pull();
    // tension: the fish's pull against the rod, plus what reeling adds against it
    const target = pull * (0.45 + 0.75 * reel) + reel * 0.22;
    this.tension += (target - this.tension) * Math.min(1, dt * 6);
    // line: a running fish takes line (the drag lets some go under the reel), reeling brings it back
    this.distance += (this.running ? pull * 4.2 * (1 - 0.35 * reel) : 0) * dt;
    this.distance -= reel * REEL_SPEED * (1 - Math.min(0.85, pull * 0.7)) * dt;
    // pressure tires the fish; slack lets it rest
    this.fishStamina = Math.max(0, Math.min(1, this.fishStamina - (this.tension * 1.1 + (this.running ? 0.25 : 0)) * dt / this.maxStam + (this.tension < 0.15 ? dt / (this.maxStam * 3) : 0)));
    this.overT = this.tension > 1 ? this.overT + dt : 0;
    this.slackT = this.tension < 0.1 ? this.slackT + dt : Math.max(0, this.slackT - dt * 2);
    if (this.overT > SNAP_T) { ev.push({ kind: 'snap' }); this.lose(); return; }
    if (this.slackT > SLACK_T) { ev.push({ kind: 'thrown' }); this.lose(); return; }
    if (this.distance > LINE_MAX) { ev.push({ kind: 'spooled' }); this.lose(); return; }
    if (this.distance <= 1.5) {
      const released = !!f.s.release;
      const c: Catch = { species: f.s.id, name: f.s.name, kg: f.kg, cm: f.cm, trophy: f.trophy, habitat: this.spot.habitat, released, credits: released ? 0 : Math.round(f.kg * f.s.value * (f.trophy ? 2 : 1)) + 20, at: Date.now() };
      this.last = c; this.hooked = null; this.tension = 0; this.running = false;
      ev.push({ kind: 'landed', c });
      this.go('landed');
    }
  }

  private lose(): void { this.hooked = null; this.tension = 0; this.running = false; this.distance = 0; this.go('lost'); }

  /** put the rod away mid-cast: whatever is on the line is gone */
  reset(): void { this.hooked = null; this.tension = 0; this.running = false; this.distance = 0; this.power = 0; this.go('idle'); }
}
