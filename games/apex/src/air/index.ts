import * as THREE from 'three';
import type { HeightGrid } from '../venues/geom';
import { buildAirfield, designAirfield, onAirfield, onAirfieldPaving, airfieldPad, type AirfieldDesign, type AirfieldSpec, type ParkSpot } from './airfield';
import { CoPilot, Heli, HELIS, Plane, PLANES, Skydiver, type FlightControls } from './flight';
import { makeHeliRig, makePlaneRig, makeSkydiverRig, type AircraftRig } from './models';

// The airfield in play: its aircraft parked on the apron; the player walks up and boards one (F), flies it, and climbs out once it is stopped on the
// ground (F). From the Skylark above 400 m the player can jump (J): the co-pilot takes the plane home and lands it while the player skydives, opens the
// canopy (Space) and lands on foot. A crash puts the player back on the apron on foot and the aircraft back on its stand.

export interface AirKeys { up: boolean; down: boolean; left: boolean; right: boolean; q: boolean; e: boolean; arrowUp: boolean; arrowDown: boolean; arrowLeft: boolean; arrowRight: boolean; shift: boolean; ctrl: boolean; space: boolean; pad: { steer: number; throttle: number; brake: number; lookY: number } }
export interface AirWorld { ground: (x: number, z: number) => number; water: (x: number, z: number) => boolean }

interface Craft { spot: ParkSpot; rig: AircraftRig; plane?: Plane; heli?: Heli; state: 'parked' | 'player' | 'copilot'; copilot?: CoPilot; throttle: number }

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
      const c: Craft = { spot: s, rig, state: 'parked', throttle: 0 };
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
    c.state = 'parked'; c.copilot = undefined; c.throttle = 0;
    this.pose(c, 0);
  }
  private pose(c: Craft, dt: number, ctl?: FlightControls): void {
    const g = c.rig.group;
    if (c.plane) { g.position.copy(c.plane.pos).addScaledVector(c.plane.up, -c.plane.type.gear); g.quaternion.copy(c.plane.quat); c.rig.update(dt, c.plane.throttle, ctl, c.plane.onGround); }
    else if (c.heli) { g.position.copy(c.heli.pos); g.quaternion.copy(c.heli.quat); c.rig.update(dt, c.state === 'parked' ? 0 : Math.max(0.05, c.heli.collective)); }
  }

  /** an aircraft within reach of someone on foot */
  near(p: THREE.Vector3): Craft | null {
    let best: Craft | null = null, bd = 7;
    for (const c of this.crafts) { if (c.state !== 'parked') continue; const q = c.plane?.pos ?? c.heli!.pos, d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  board(c: Craft): void { this.flying = c; c.state = 'player'; c.throttle = 0; this.message = ''; }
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
      const pad = k.pad;
      if (c.plane) {
        c.throttle = Math.max(0, Math.min(1, c.throttle + ((k.shift ? 1 : 0) - (k.ctrl ? 1 : 0) + pad.throttle - pad.brake) * dt * 0.6));
        const ctl: FlightControls = {
          pitch: (k.down || k.arrowDown ? 1 : 0) - (k.up || k.arrowUp ? 1 : 0) - pad.lookY,          // S / down pulls the nose up, W / up pushes it down (a stick)
          roll: (k.left || k.arrowLeft ? 1 : 0) - (k.right || k.arrowRight ? 1 : 0) + (Math.abs(pad.steer) > 0.05 ? pad.steer : 0),
          yaw: (k.q ? 1 : 0) - (k.e ? 1 : 0), throttle: c.throttle, brake: k.space,
        };
        c.plane.step(dt, ctl, gw); this.last = ctl;
        this.pose(c, dt, ctl);
        if (c.plane.crashed) ended = 'crash';
      } else if (c.heli) {
        c.throttle = Math.max(0, Math.min(1, c.throttle + ((k.up ? 1 : 0) - (k.down ? 1 : 0) + pad.throttle - pad.brake) * dt * 0.45));
        const ctl: FlightControls = {
          pitch: (k.arrowUp ? 1 : 0) - (k.arrowDown ? 1 : 0) - pad.lookY, roll: (k.arrowLeft ? 1 : 0) - (k.arrowRight ? 1 : 0),
          yaw: (k.left ? 1 : 0) - (k.right ? 1 : 0) + (Math.abs(pad.steer) > 0.05 ? pad.steer : 0), throttle: c.throttle, brake: false,
        };
        c.heli.step(dt, ctl, gw); this.last = ctl;
        this.pose(c, dt, ctl);
        if (c.heli.crashed) ended = 'crash';
      }
      if (ended === 'crash') { this.park(c, w.ground); this.flying = null; }
    }
    if (this.diving) {
      const ctl: FlightControls = { pitch: (k.up ? 1 : 0) - (k.down ? 1 : 0), roll: 0, yaw: (k.left ? 1 : 0) - (k.right ? 1 : 0), throttle: 0, brake: false };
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
  /** the flight HUD line */
  hud(ground: (x: number, z: number) => number): string {
    if (this.diving) {
      const d = this.diver, agl = d.pos.y - ground(d.pos.x, d.pos.z);
      return `SKYDIVING · ${Math.round(agl)} m · ${Math.round(-d.vel.y * 3.6)} km/h down · ${d.canopy ? 'CANOPY OPEN · A/D steer · S flare' : 'SPACE open canopy · A/D turn · W track'}${!d.canopy && agl < 250 ? ' · PULL NOW' : ''}`;
    }
    const c = this.flying; if (!c) return '';
    const sim = c.plane ?? c.heli!, agl = sim.pos.y - ground(sim.pos.x, sim.pos.z), hdg = ((Math.round(sim.heading * 180 / Math.PI) % 360) + 360) % 360;
    const name = c.plane ? c.plane.type.name : c.heli!.type.name;
    const ctl = c.plane ? `Shift/Ctrl throttle ${Math.round(c.throttle * 100)}% · W/S pitch · A/D roll · Q/E rudder · Space brakes${c.plane.type.skydive ? ' · J jump' : ''}` : `W/S collective ${Math.round(c.throttle * 100)}% · arrows cyclic · A/D pedals`;
    const warn = c.plane?.stalled && !c.plane.onGround ? ' · STALL' : '';
    return `${name.toUpperCase()} · ${Math.round(sim.airspeed * 1.944)} kt · ${Math.round(agl)} m · HDG ${String(hdg).padStart(3, '0')}${warn} · ${ctl} · F get out when stopped${this.message ? ' · ' + this.message : ''}`;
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
