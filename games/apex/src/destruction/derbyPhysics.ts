// The derby's physical layer: every car a rigid body (the player's an external one its own car physics drives), stepped at a fixed rate, with
// each car's crush ledger and the shrapnel field. Pure; DerbyGame owns one when it runs with physics, region.ts draws what it reports.
//
// Fixed step: 120 Hz bodies and shrapnel, the derby's rules and AI at 60 Hz, fed by an accumulator, so the same inputs give the same derby
// whatever the frame rate (replays and online play re-run it from the seed and the player's inputs).

import { type Body, type Impact, makeBody, stepBodies, type WallFn, fwd, left, pointVel } from './rigid';
import { CrushLedger, type PartState, type Zone, zoneOf, CAMPBELL } from './crush';
import { Kind, Shrapnel } from './shrapnel';

export const TICK = 1 / 60, SUB = 2;

/** what one hit did to one car, in that car's frame (x left, y up, z nose), for the mesh */
export interface CrushEvent {
  car: number; other: number; zone: Zone;
  /** the struck point on the undamaged box face and the inward direction */
  lx: number; ly: number; lz: number; dx: number; dz: number;
  /** total crush of the zone now (m), and how much this hit added */
  depth: number; added: number; radius: number;
  energy: number; closing: number;
  torn: PartState[];
}

export interface PhysOpts {
  ground?: (x: number, z: number) => number;
  /** the player's car box and mass */
  player?: { halfW: number; halfL: number; m: number; height?: number };
  /** the barrier top above the floor (m) */
  wallTop?: number;
  /** shrapnel pool size (smaller on the low tier) */
  shards?: number;
}

export class DerbyPhysics {
  readonly bodies: Body[];
  readonly ledgers: CrushLedger[];
  readonly shrapnel: Shrapnel;
  readonly ground: (x: number, z: number) => number;
  readonly wallTop: number;
  /** crush events since the renderer last drained them */
  events: CrushEvent[] = [];
  /** set when a contact changed the player's motion this frame */
  playerTouched = false;
  ticks = 0;
  constructor(cars: { x: number; z: number; yaw: number; player: boolean }[], readonly paints: number[], private wall: WallFn, o: PhysOpts = {}, seed = 1) {
    this.ground = o.ground ?? (() => 0);
    this.wallTop = o.wallTop ?? 1.3;
    this.bodies = cars.map((c, i) => c.player && o.player
      ? makeBody(i, c.x, c.z, c.yaw, { m: o.player.m, halfW: o.player.halfW, halfL: o.player.halfL, height: o.player.height ?? 1.35, hBumper: 0.45, hCoM: 0.5, external: true })
      : makeBody(i, c.x, c.z, c.yaw, { external: c.player }));
    this.ledgers = cars.map(() => new CrushLedger());
    this.shrapnel = new Shrapnel(o.shards ?? 220, seed * 31 + 5);
  }

  /** one 60 Hz tick: SUB body steps, shrapnel with them; returns the impacts */
  tick(): Impact[] {
    const h = TICK / SUB, out: Impact[] = [];
    for (let s = 0; s < SUB; s++) {
      const imps = stepBodies(this.bodies, h, this.wall);
      for (const imp of imps) { this.onImpact(imp); out.push(imp); }
      this.shrapnel.step(h, this.ground, this.wall, this.wallTop, this.bodies);
    }
    this.ticks++;
    return out;
  }

  private onImpact(imp: Impact): void {
    const A = this.bodies[imp.a], B = imp.b >= 0 ? this.bodies[imp.b] : null;
    if (A.external || B?.external) this.playerTouched = true;
    if (imp.closing < 1.2 || imp.energy < 300) return;
    // the crushing energy is shared by the two structures in inverse proportion to their stiffness (equal cars: half each); a barrier takes none
    const share = B ? 0.5 : 1;
    const crushOne = (b: Body, sign: number, other: number): CrushEvent => {
      const [fx, fz] = fwd(b), [lx, lz] = left(b);
      const dx = imp.x - b.x, dz = imp.z - b.z;
      const pl = dx * lx + dz * lz, pf = dx * fx + dz * fz;
      // the direction toward the hit in the car frame: from the contact normal (a's outward normal is n, b's is -n)
      const nx = imp.nx * sign, nz = imp.nz * sign;
      const ol = nx * lx + nz * lz, of = nx * fx + nz * fz;
      const zone = zoneOf(ol, of);
      const width = zone === 'front' || zone === 'rear' ? Math.min(1.7, 0.7 + imp.closing * 0.06) : Math.min(1.6, 0.8 + imp.closing * 0.05);
      const L = this.ledgers[b.id], { added, torn } = L.add(zone, imp.energy * share, width);
      // the box face moves in with the crush (the cabin keeps the sides from folding past their cap)
      b.crush[zone] = L.crush[zone];
      // a bent front end pulls the car to one side and chokes the radiator
      if (zone === 'front') {
        b.steerBias = (b.id % 2 ? 1 : -1) * Math.min(0.06, L.crush.front * 0.08) + Math.max(-0.04, Math.min(0.04, pl * L.crush.front * 0.05));
        b.vMax = 16 * (1 - 0.35 * L.crush.front / CAMPBELL.front.max);
      }
      // the struck point on the undamaged face
      const e = b.ext;
      const px = zone === 'left' ? e.left : zone === 'right' ? -e.right : Math.max(-e.right, Math.min(e.left, pl));
      const pz = zone === 'front' ? e.front : zone === 'rear' ? -e.rear : Math.max(-e.rear, Math.min(e.front, pf));
      const [ddx, ddz] = zone === 'front' ? [0, -1] : zone === 'rear' ? [0, 1] : zone === 'left' ? [-1, 0] : [1, 0];
      for (const p of torn) this.throwPart(b, p);
      return { car: b.id, other, zone, lx: px, ly: imp.y + 0.05, lz: pz, dx: ddx, dz: ddz, depth: L.crush[zone], added, radius: Math.min(0.95, 0.45 + width * 0.3), energy: imp.energy * share, closing: imp.closing, torn };
    };
    this.events.push(crushOne(A, 1, imp.b));
    if (B) this.events.push(crushOne(B, -1, imp.a));
    if (imp.closing > 5) {
      const vA = pointVel(A, imp.x - A.x, imp.z - A.z), vB = B ? pointVel(B, imp.x - B.x, imp.z - B.z) : [0, 0];
      const gy = this.ground(imp.x, imp.z) + imp.y + 0.2;
      this.shrapnel.burst(imp.x, gy, imp.z, imp.nx, imp.nz, (vA[0] + vB[0]) / 2, (vA[1] + vB[1]) / 2, imp.closing, [this.paints[A.id] ?? 0x888888, B ? this.paints[B.id] ?? 0x888888 : this.paints[A.id] ?? 0x888888]);
    }
  }

  /** a torn panel becomes a loose piece, thrown at the car's speed there plus a kick out of the hit */
  private throwPart(b: Body, p: PartState): void {
    const [fx, fz] = fwd(b), [lx, lz] = left(b);
    const R = p.spec.region, cxl = (R.x0 + R.x1) / 2, cy = (R.y0 + R.y1) / 2, czl = (R.z0 + R.z1) / 2;
    const wx = b.x + lx * cxl + fx * czl, wz = b.z + lz * cxl + fz * czl;
    const [vx, vz] = pointVel(b, wx - b.x, wz - b.z);
    const out = Math.hypot(cxl, czl) || 1, ox = (lx * cxl + fx * czl) / out, oz = (lz * cxl + fz * czl) / out;
    const r = this.shrapnel.rnd();
    const size = Math.max(R.x1 - R.x0, R.z1 - R.z0, R.y1 - R.y0);
    const idx = this.ledgers[b.id].parts.indexOf(p);
    this.shrapnel.spawn({ kind: Kind.Part, x: wx, y: this.ground(wx, wz) + cy + 0.15, z: wz, vx: vx + ox * (2 + r * 2), vy: 2 + r * 2.5, vz: vz + oz * (2 + r * 2), size, mass: p.spec.mass, color: this.paints[b.id] ?? 0x888888 }, b.id * 16 + idx);
  }

  /** drain the crush events for the renderer */
  drain(): CrushEvent[] { const e = this.events; this.events = []; return e; }
}
