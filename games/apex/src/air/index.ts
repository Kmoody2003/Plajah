import * as THREE from 'three';
import type { HeightGrid } from '../venues/geom';
import { buildAirfield, designAirfield, onAirfield, onAirfieldPaving, airfieldPad, type AirfieldDesign, type AirfieldSpec, type ParkSpot } from './airfield';
import { CoPilot, Heli, HELIS, Plane, PLANES, Skydiver, type FlightControls } from './flight';
import { makeHeliRig, makePlaneRig, makeSkydiverRig, type AircraftRig } from './models';

// The airfield in play: its aircraft parked on the apron; the player walks up and boards one (F), flies it, and climbs out once it is stopped on the
// ground (F). From the Skylark above 400 m the player can jump (J): the co-pilot takes the plane home and lands it while the player skydives, opens the
// canopy (Space) and lands on foot. A crash puts the player back on the apron on foot and the aircraft back on its stand.
//
// The controls follow the car's: W / RT is the throttle (it moves the throttle lever; the first push starts the engine), S / LT pulls it back and, at idle
// on the ground, brakes; A / D / the left stick steers (the nose wheel on the ground, a banked turn in the air); Space / A is the wheel brake. The flight
// stick is the arrow keys or the left stick's up and down (back pulls the nose up); Q / E is the rudder. The helicopter: W / S / RT / LT climb and descend
// (let go and it hovers), A / D / the left stick the pedals, the arrows or the left stick's up and down the cyclic.

export interface AirKeys { up: boolean; down: boolean; left: boolean; right: boolean; q: boolean; e: boolean; arrowUp: boolean; arrowDown: boolean; arrowLeft: boolean; arrowRight: boolean; space: boolean; pad: { steer: number; throttle: number; brake: number; stickY: number; hand: boolean } }
/** what the flight HUD shows */
export interface AirTelemetry {
  kind: 'plane' | 'heli' | 'diver'; name: string; engine: 'off' | 'starting' | 'on'; throttle: number; airspeedKt: number; agl: number; heading: number; vsi: number;
  onGround: boolean; stalled: boolean; brake: boolean; rotateKt: number; canJump: boolean; canExit: boolean; canopy: boolean; message: string;
}
export interface AirWorld { ground: (x: number, z: number) => number; water: (x: number, z: number) => boolean }

interface Craft { spot: ParkSpot; rig: AircraftRig; plane?: Plane; heli?: Heli; state: 'parked' | 'player' | 'copilot'; copilot?: CoPilot; throttle: number; engine: 'off' | 'starting' | 'on'; engineT: number }

export class Air {
  design: AirfieldDesign | null = null;
  readonly group = new THREE.Group();
  crafts: Craft[] = [];
  flying: Craft | null = null;
  readonly diver = new Skydiver();
  private diverRig = makeSkydiverRig();
  diving = false;
  private canopyOpen = 0;
  private last: FlightControls = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: false };
  message = '';
  constructor(readonly spec: AirfieldSpec) { this.group.name = 'air'; this.diverRig.group.visible = false; this.group.add(this.diverRig.group); }

  pad(): { x: number; z: number; w: number; d: number; rot: number } { return airfieldPad(designAirfield(this.spec, this.spec.level)); }
  carve(g: HeightGrid, level: number): void { void g; this.design = designAirfield(this.spec, level); }

  build(ground: (x: number, z: number) => number): { group: THREE.Group; surfaces: THREE.Mesh[] } {
    if (!this.design) this.design = designAirfield(this.spec, this.spec.level);
    const b = buildAirfield(this.design, ground);
    for (const m of b.surfaces) m.userData.noCull = true;                          // the paving stays drawn from the air
    this.group.add(b.group);
    for (const s of this.design.spots) {
      const rig = s.kind === 'heron' ? makeHeliRig() : makePlaneRig(s.kind);
      const c: Craft = { spot: s, rig, state: 'parked', throttle: 0, engine: 'off', engineT: 0 };
      if (s.kind === 'heron') c.heli = new Heli(HELIS.heron); else c.plane = new Plane(PLANES[s.kind]);
      this.group.add(rig.group);
      this.crafts.push(c);
      this.park(c, ground);
    }
    return { group: this.group, surfaces: b.surfaces };
  }

  private park(c: Craft, ground: (x: number, z: number) => number): void {
    const s = c.spot, y = ground(s.x, s.z);
    c.plane?.place(s.x, y, s.z, s.heading); c.heli?.place(s.x, y, s.z, s.heading);
    c.state = 'parked'; c.copilot = undefined; c.throttle = 0; c.engine = 'off'; c.engineT = 0;
    this.pose(c, 0);
  }
  private pose(c: Craft, dt: number, ctl?: FlightControls): void {
    const g = c.rig.group;
    if (c.plane) { g.position.copy(c.plane.pos).addScaledVector(c.plane.up, -c.plane.type.gear); g.quaternion.copy(c.plane.quat); c.rig.update(dt, c.state === 'copilot' ? c.plane.throttle : c.engine === 'off' ? 0 : Math.max(c.engine === 'starting' ? 0.06 : 0.12, c.plane.throttle), ctl, c.plane.onGround); }
    else if (c.heli) { g.position.copy(c.heli.pos); g.quaternion.copy(c.heli.quat); c.rig.update(dt, c.state === 'parked' ? 0 : Math.max(0.05, c.heli.collective)); }
  }

  /** an aircraft within reach of someone on foot */
  near(p: THREE.Vector3): Craft | null {
    let best: Craft | null = null, bd = 7;
    for (const c of this.crafts) { if (c.state !== 'parked') continue; const q = c.plane?.pos ?? c.heli!.pos, d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  /** the closest parked aircraft and how far it is, for the on-foot prompt at the airfield */
  nearest(p: THREE.Vector3): { name: string; dist: number; bearing: number } | null {
    let best: Craft | null = null, bd = Infinity;
    for (const c of this.crafts) { if (c.state !== 'parked') continue; const q = c.plane?.pos ?? c.heli!.pos, d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = c; } }
    if (!best) return null;
    const q = best.plane?.pos ?? best.heli!.pos;
    return { name: Air.craftName(best), dist: bd, bearing: Math.atan2(q.x - p.x, q.z - p.z) };
  }
  static craftName(c: Craft): string { return c.plane ? c.plane.type.name : c.heli!.type.name; }
  board(c: Craft): void { this.flying = c; c.state = 'player'; c.throttle = 0; c.engine = 'off'; c.engineT = 0; this.message = ''; }
  /** stopped on the ground: climb out. Returns where the player stands, or null if not possible now */
  exit(ground: (x: number, z: number) => number): THREE.Vector3 | null {
    const c = this.flying; if (!c) return null;
    const sim = c.plane ?? c.heli!;
    if (!sim.onGround || sim.vel.length() > 2) return null;
    const p = sim.pos.clone(), left = c.plane ? c.plane.left : new THREE.Vector3(Math.cos(c.heli!.yaw), 0, -Math.sin(c.heli!.yaw));
    p.addScaledVector(left, c.plane ? 2.2 : 2.6); p.y = ground(p.x, p.z);
    c.state = 'parked'; c.spot = { ...c.spot, x: sim.pos.x, z: sim.pos.z, heading: sim.heading }; this.flying = null;
    return p;
  }
  /** jump from the Skylark: the co-pilot flies it home */
  jump(ground: (x: number, z: number) => number): boolean {
    const c = this.flying;
    if (!c?.plane || !c.plane.type.skydive || !this.design) return false;
    const agl = c.plane.pos.y - ground(c.plane.pos.x, c.plane.pos.z);
    if (agl < 400) { this.message = 'Climb above 400 m to jump'; return false; }
    const home = this.crafts.indexOf(c) >= 0 ? this.design.spots[this.crafts.indexOf(c)] : this.design.spots[0];
    c.copilot = new CoPilot(c.plane.pos, c.plane.vel, { x: this.spec.x, z: this.spec.z, heading: this.spec.heading, length: this.spec.runway.length, level: this.design.level }, home);
    c.spot = home; c.state = 'copilot';
    this.diver.start(c.plane.pos.clone().addScaledVector(c.plane.left, 1.6), c.plane.vel.clone().multiplyScalar(0.8), c.plane.heading);
    this.diving = true; this.canopyOpen = 0; this.flying = null; this.diverRig.group.visible = true;
    return true;
  }
  openCanopy(): void { if (this.diving) this.diver.open(); }

  /** one frame: the aircraft being flown, the ones the co-pilot is bringing home, and the skydiver. Returns 'crash' or 'landed' when the player's flight ends */
  step(dt: number, k: AirKeys, w: AirWorld): 'crash' | 'landed' | null {
    let ended: 'crash' | 'landed' | null = null;
    const gw = { height: w.ground, water: w.water };
    for (const c of this.crafts) {
      if (c.state === 'copilot' && c.plane && c.copilot) {
        const r = c.copilot.step(dt, c.plane.pos, c.plane.heading);
        c.plane.quat.setFromEuler(new THREE.Euler(-r.pitch, r.heading, r.bank, 'YXZ'));
        c.plane.throttle = c.copilot.done ? 0 : 0.6;
        this.pose(c, dt, { pitch: 0, roll: 0, yaw: 0, throttle: 0.6, brake: false });
        if (c.copilot.done) { c.state = 'parked'; c.copilot = undefined; c.plane.vel.set(0, 0, 0); c.plane.onGround = true; }
      }
    }
    const c = this.flying;
    if (c) {
      const pad = k.pad, clamp = (v: number): number => Math.max(-1, Math.min(1, v));
      const lever = (k.up ? 1 : 0) - (k.down ? 1 : 0) + pad.throttle - pad.brake;        // W / RT push the throttle up, S / LT pull it back (as the car's pedals)
      const steer = clamp((k.left ? 1 : 0) - (k.right ? 1 : 0) + (Math.abs(pad.steer) > 0.05 ? pad.steer : 0));   // A / D / left stick, + to the left
      const stick = ((k.arrowDown ? 1 : 0) - (k.arrowUp ? 1 : 0)) * 0.5 - (Math.abs(pad.stickY) > 0.05 ? pad.stickY : 0);   // back (down arrow, stick pulled) = nose up; a key is half the stick (full back is the stall)
      // the engine: the first push on the throttle starts it (a couple of seconds to catch); until then there is no power
      if (c.engine === 'off' && lever > 0.2) { c.engine = 'starting'; c.engineT = 0; }
      if (c.engine === 'starting') { c.engineT += dt; if (c.engineT > (c.heli ? 1.2 : 1.8)) c.engine = 'on'; }
      if (c.plane) {
        if (c.engine === 'on') c.throttle = Math.max(0, Math.min(1, c.throttle + lever * dt * 0.6));
        const ground = c.plane.onGround;
        const brake = k.space || pad.hand || (ground && c.throttle < 0.02 && (k.down || pad.brake > 0.3));   // Space / A, or S / LT at idle on the ground
        // in the air A / D / the stick bank the wings like a steering wheel: hold for a 35 degree turn, let go and the wings come level. The left / right
        // arrows are the raw aileron (a held roll, for aerobatics)
        const rawRoll = (k.arrowLeft ? 1 : 0) - (k.arrowRight ? 1 : 0);
        const bank = -Math.asin(Math.max(-1, Math.min(1, c.plane.left.y)));               // + banked to the left
        const level = c.plane.up.y < 0 ? Math.sign(bank || 1) * 1.5 : bank;               // upside down: keep rolling the short way upright
        const roll = ground ? 0 : rawRoll !== 0 ? rawRoll : clamp((steer * 0.62 - level) * 2.2);
        const ctl: FlightControls = {
          pitch: clamp(stick + (ground || rawRoll !== 0 ? 0 : Math.abs(Math.sin(bank)) * 0.35)),   // a little back pressure holds the height in a banked turn
          roll,
          yaw: clamp((k.q ? 1 : 0) - (k.e ? 1 : 0) + steer * (ground ? 1 : 0.3)),                         // on the ground they steer the nose wheel; aloft a touch of rudder keeps the turn clean
          throttle: c.engine === 'on' ? c.throttle : 0, brake,
        };
        c.plane.step(dt, ctl, gw); this.last = ctl;
        this.pose(c, dt, ctl);
        if (c.plane.crashed) ended = 'crash';
      } else if (c.heli) {
        // the collective holds the height for the player: W / RT climb (up to 7 m/s), S / LT descend (up to 5 m/s), let go and it hovers. On the ground
        // with nothing pressed it sits at idle; the rotor needs its spool-up before it lifts
        const h = c.heli, climb = Math.max(-1, Math.min(1, lever));
        if (c.engine !== 'on' || (h.onGround && climb <= 0.05)) c.throttle = Math.max(0, c.throttle - dt * 0.8);
        else {
          const want = climb > 0 ? climb * 7 : climb * 5;
          const hover = 0.5 / Math.max(0.25, h.rotor);                                    // half collective carries the weight with the rotor at speed
          c.throttle = Math.max(0, Math.min(1, hover + (want - h.vel.y) * 0.06));
        }
        const ctl: FlightControls = {
          pitch: (k.arrowUp ? 1 : 0) - (k.arrowDown ? 1 : 0) + (Math.abs(pad.stickY) > 0.05 ? pad.stickY : 0), roll: (k.arrowLeft ? 1 : 0) - (k.arrowRight ? 1 : 0),
          yaw: steer, throttle: c.throttle, brake: false,
        };
        c.heli.step(dt, ctl, gw); this.last = ctl;
        this.pose(c, dt, ctl);
        if (c.heli.crashed) ended = 'crash';
      }
      if (ended === 'crash') { this.park(c, w.ground); this.flying = null; }
    }
    if (this.diving) {
      const ctl: FlightControls = { pitch: (k.up ? 1 : 0) - (k.down ? 1 : 0) + k.pad.throttle - k.pad.brake + k.pad.stickY, roll: 0, yaw: (k.left ? 1 : 0) - (k.right ? 1 : 0) + k.pad.steer, throttle: 0, brake: false };
      this.diver.step(dt, ctl, gw);
      if (this.diver.canopy) this.canopyOpen = Math.min(1, this.canopyOpen + dt / 2.2);
      const g = this.diverRig.group; g.position.copy(this.diver.pos); g.rotation.set(0, this.diver.yaw, 0); this.diverRig.update(this.canopyOpen);
      if (this.diver.landed) { this.diving = false; this.diverRig.group.visible = false; ended = this.diver.hard ? 'crash' : 'landed'; }
    }
    return ended;
  }

  /** where the player is (the aircraft or the skydiver), for the camera, the map and the world streaming */
  focus(): { pos: THREE.Vector3; yaw: number; dist: number; height: number } | null {
    if (this.diving) return { pos: this.diver.pos, yaw: this.diver.yaw, dist: this.diver.canopy ? 9 : 6, height: this.diver.canopy ? 3.5 : 2 };
    const c = this.flying; if (!c) return null;
    if (c.plane) return { pos: c.plane.pos, yaw: c.plane.heading, dist: 15, height: 4.5 };
    return { pos: c.heli!.pos, yaw: c.heli!.yaw, dist: 17, height: 5.5 };
  }
  camera(dt: number, cam: THREE.Vector3, ground: (x: number, z: number) => number, yawOff = 0, pitchOff = 0): THREE.Vector3 | null {
    const f = this.focus(); if (!f) return null;
    const a = f.yaw + yawOff, want = new THREE.Vector3(f.pos.x - Math.sin(a) * f.dist * Math.cos(pitchOff), f.pos.y + f.height + Math.sin(pitchOff) * f.dist, f.pos.z - Math.cos(a) * f.dist * Math.cos(pitchOff));
    cam.lerp(want, Math.min(1, dt * (this.diving ? 6 : 3.5)));
    const gy = ground(cam.x, cam.z) + 1.5; if (cam.y < gy) cam.y = gy;
    return new THREE.Vector3(f.pos.x + Math.sin(f.yaw) * 20, f.pos.y + 1, f.pos.z + Math.cos(f.yaw) * 20);
  }
  /** what the flight HUD panel shows: the aircraft (or the skydiver), its engine, speed, height and what the player can do right now */
  telemetry(ground: (x: number, z: number) => number): AirTelemetry | null {
    if (this.diving) {
      const d = this.diver, agl = d.pos.y - ground(d.pos.x, d.pos.z);
      return { kind: 'diver', name: 'Skydiving', engine: 'off', throttle: 0, airspeedKt: Math.hypot(d.vel.x, d.vel.z) * 1.944, agl, heading: d.yaw, vsi: d.vel.y, onGround: false, stalled: false, brake: false, rotateKt: 0, canJump: false, canExit: false, canopy: d.canopy, message: !d.canopy && agl < 250 ? 'PULL NOW' : '' };
    }
    const c = this.flying; if (!c) return null;
    const sim = c.plane ?? c.heli!, agl = sim.pos.y - ground(sim.pos.x, sim.pos.z);
    return {
      kind: c.plane ? 'plane' : 'heli', name: Air.craftName(c), engine: c.engine, throttle: c.throttle, airspeedKt: sim.airspeed * 1.944, agl: Math.max(0, agl - (c.plane ? c.plane.type.gear : 0)), heading: sim.heading, vsi: sim.vel.y,
      onGround: sim.onGround, stalled: !!c.plane?.stalled && !c.plane.onGround, brake: this.last.brake, rotateKt: c.plane ? Math.round(c.plane.type.rotateSpeed * 1.944) : 0, canJump: !!c.plane?.type.skydive, canExit: sim.onGround && sim.vel.length() <= 2, canopy: false, message: this.message,
    };
  }
  /** the one-line flight status (the bottom line); the controls themselves are on the flight HUD panel */
  hud(ground: (x: number, z: number) => number): string {
    const t = this.telemetry(ground); if (!t) return '';
    if (t.kind === 'diver') return `SKYDIVING · ${Math.round(t.agl)} m · ${Math.round(-t.vsi * 3.6)} km/h down · ${t.canopy ? 'canopy open · A/D steer · S flare' : 'SPACE opens the canopy'}${t.message ? ' · ' + t.message : ''}`;
    const start = t.engine === 'off' ? (t.kind === 'heli' ? 'HOLD W / RT TO START THE ROTOR AND LIFT' : 'HOLD W / RT TO START THE ENGINE') : t.engine === 'starting' ? 'ENGINE STARTING…' : '';
    const hint = start || (t.kind === 'plane' && t.onGround ? (t.throttle < 0.5 && t.airspeedKt < 10 ? 'W / RT throttle up to roll' : t.airspeedKt < t.rotateKt + 15 ? `at ${t.rotateKt} kt pull back (↓ / stick back) to lift off` : '') : '');
    return `${t.name.toUpperCase()} · ${Math.round(t.airspeedKt)} kt · ${Math.round(t.agl)} m${t.stalled ? ' · STALL: nose down, throttle up' : ''}${hint ? ' · ' + hint : ''}${t.canExit ? ' · F get out' : ''}${t.message ? ' · ' + t.message : ''}`;
  }
  /** the drive in: from the nearest road to the apron's outer edge (laid out before the network is graded) */
  accessRoad(): number[][] {
    const d = designAirfield(this.spec, this.spec.level), e = d.apronEdge, r = this.spec.road, L = Math.hypot(r[0] - e.x, r[1] - e.z), n = Math.max(1, Math.round(L / 20)), out: number[][] = [];
    for (let k = 0; k <= n; k++) out.push([e.x + (r[0] - e.x) * k / n, e.z + (r[1] - e.z) * k / n]);
    return out;
  }
  /** a run is torn down mid-flight: aircraft back on their stands, no skydiver */
  abort(ground: (x: number, z: number) => number): void {
    if (this.flying) { const c = this.flying; this.flying = null; c.spot = this.design?.spots[this.crafts.indexOf(c)] ?? c.spot; this.park(c, ground); }
    this.diving = false; this.diverRig.group.visible = false;
  }
  /** on the airfield's paving (asphalt), or its footprint (no trees, yards, lots) */
  paving(x: number, z: number): boolean { return !!this.design && onAirfieldPaving(this.design, x, z); }
  footprint(x: number, z: number, pad: number): boolean { return !!this.design && onAirfield(this.design, x, z, pad); }
  apron(): { x: number; z: number; q: [number, number] } | null {
    if (!this.design) return null;
    const a = this.design.apronEdge, b = this.design.L(130, 0);
    return { x: a.x, z: a.z, q: [b.x, b.z] };
  }
}
