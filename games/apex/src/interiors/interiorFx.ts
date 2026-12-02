import * as THREE from 'three';
import { buildInterior, type InteriorMesh } from './build';
import { collide, inside, makePlan, type Plan, type PlanInput, type Rect } from './plan';
import type { LifeSim } from '../life/lifeSim';
import type { Place } from '../life/register';
import { h01 } from '../life/rng';

// Going inside: the building's floor plan (plan.ts) is built as a set out of sight below the world, facing the way the building faces, and the walker
// steps in through its front door. The camera looks down into it like a dollhouse; walls between the camera and the walker drop to knee height so you
// can see in. Stairs are walked up and down; the floor above is hidden while you are below it. The residents who are home (or the staff and
// customers in a shop) are there in the rooms. E at the front door goes back out.

export interface InteriorHost {
  scene: THREE.Scene;
  clock: () => { day: number; minute: number };
  banner: (t: string, k?: 'ok' | 'bad' | 'gold' | '', ms?: number) => void;
  figure: (pid: number) => THREE.Group;
  discover: (key: string) => boolean;
}

const POCKET_Y = -400;
export const ENTERABLE = ['house', 'gas', 'grocery', 'shop'];

export class Interiors {
  active: Place | null = null;
  private set: InteriorMesh | null = null;
  private plan: Plan | null = null;
  private origin = new THREE.Vector3();
  private theta = 0;
  level = 0;
  private light: THREE.HemisphereLight | null = null;
  private lamp: THREE.PointLight | null = null;
  private people: { pid: number; g: THREE.Group }[] = [];
  private outside = new THREE.Vector3(); private outsideYaw = 0;

  constructor(readonly life: LifeSim, private host: InteriorHost) {}

  enterable(p: Place | undefined): boolean { return !!p && !!p.w && !!p.d && ENTERABLE.includes(p.use) && (p.use !== 'house' || p.units <= 4); }

  /** the plan for a building, turned so its front door faces the street door the population put on it */
  private layout(p: Place): { inp: PlanInput; theta: number } {
    const R = p.rot ?? 0, c = Math.cos(R), s = Math.sin(R);
    const dx = p.door[0] - p.x, dz = p.door[1] - p.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;                                    // the door in the building's own frame
    const W = p.w!, D = p.d!;
    let side: 0 | 1 | 2 | 3;                                                             // +z, +x, -z, -x
    if (Math.abs(lz) / D >= Math.abs(lx) / W) side = lz >= 0 ? 0 : 2; else side = lx >= 0 ? 1 : 3;
    const across = side === 0 || side === 2 ? W : D, deep = side === 0 || side === 2 ? D : W;
    let w = across, d = deep;
    if (p.use === 'house') { if (p.units > 1) w = Math.max(5.5, across / p.units); w = Math.min(w, 16); d = Math.min(d, 16); }
    else if (p.use === 'gas') { w = Math.min(Math.max(w, 10), 16); d = Math.min(Math.max(d, 8), 12); }   // the model's footprint takes in the pump canopy: the shop is the small box
    else { w = Math.min(Math.max(w, 9), 30); d = Math.min(Math.max(d, 8), 22); }
    const floors = p.use === 'house' && (p.h ?? 0) >= 8.5 ? 2 : 1;
    const sub = p.use === 'gas' ? 'gas' : p.use === 'grocery' ? 'grocery' : 'shop';
    return { inp: { kind: p.use === 'house' ? 'house' : 'store', w: Math.round(w * 10) / 10, d: Math.round(d * 10) / 10, floors, seed: p.key, sub }, theta: R + side * Math.PI / 2 };
  }

  enter(p: Place, walkerPos: THREE.Vector3, walkerYaw: number): { x: number; y: number; z: number; yaw: number } | null {
    if (!this.enterable(p)) return null;
    this.exit();
    const { inp, theta } = this.layout(p);
    this.plan = makePlan(inp); this.theta = theta; this.active = p; this.level = 0;
    this.origin.set(p.x, POCKET_Y, p.z);
    this.set = buildInterior(this.plan);
    this.set.group.position.copy(this.origin); this.set.group.rotation.y = theta;
    this.host.scene.add(this.set.group);
    this.light = new THREE.HemisphereLight(0xfff2e0, 0x3a3430, 1.15); this.host.scene.add(this.light);
    this.lamp = new THREE.PointLight(0xffe2b8, 18, 30, 1.6); this.lamp.position.copy(this.origin).add(new THREE.Vector3(0, 2.4, 0)); this.host.scene.add(this.lamp);
    this.outside.copy(walkerPos); this.outsideYaw = walkerYaw;
    this.fillPeople();
    if (this.host.discover('interiors')) this.host.banner('DISCOVERED · INSIDE  —  E AT THE FRONT DOOR TO LEAVE, WALK THE STAIRS', 'gold', 3600);
    // just inside the front door, facing in
    const f = this.plan.front, sp = this.toWorld((f.x0 + f.x1) / 2, this.plan.d / 2 - 0.9);
    return { x: sp.x, y: POCKET_Y, z: sp.z, yaw: theta + Math.PI };
  }

  /** back out of the front door: where to put the walker */
  exit(): { x: number; z: number; yaw: number } | null {
    if (!this.set) return null;
    this.host.scene.remove(this.set.group);
    this.set.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); });
    if (this.light) this.host.scene.remove(this.light);
    if (this.lamp) this.host.scene.remove(this.lamp);
    this.set = null; this.light = null; this.lamp = null; this.people = [];
    const p = this.active; this.active = null; this.plan = null;
    if (!p) return null;
    const dx = p.door[0] - p.x, dz = p.door[1] - p.z, L = Math.hypot(dx, dz) || 1;
    return { x: p.door[0] + dx / L * 1.6, z: p.door[1] + dz / L * 1.6, yaw: Math.atan2(dx, dz) };
  }

  toWorld(x: number, z: number): THREE.Vector3 {
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    return new THREE.Vector3(this.origin.x + x * c + z * s, this.origin.y, this.origin.z - x * s + z * c);
  }
  toLocal(wx: number, wz: number): { x: number; z: number } {
    const c = Math.cos(this.theta), s = Math.sin(this.theta), dx = wx - this.origin.x, dz = wz - this.origin.z;
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  }

  private stairY(l: { x: number; z: number }): number | null {
    const st = this.plan?.floors[0].stairs; if (!st || !inside(st, l.x, l.z)) return null;
    return Math.max(0, Math.min(1, (st.z1 - l.z) / (st.z1 - st.z0))) * this.plan!.floorH;
  }
  /** the floor under a point: the stairs ramp, or the current storey */
  ground = (x: number, z: number): number => {
    const l = this.toLocal(x, z), sy = this.stairY(l);
    return POCKET_Y + (sy ?? this.level * (this.plan?.floorH ?? 3));
  };
  wall = (x: number, _y: number, z: number): { d: number; ux: number; uz: number } => {
    if (!this.plan) return { d: 0, ux: 0, uz: 0 };
    const l = this.toLocal(x, z), f = this.plan.floors[Math.min(this.level, this.plan.floors.length - 1)];
    const hw = this.plan.w / 2, hd = this.plan.d / 2;
    let h = collide(f, l.x, l.z, 0.28);
    // the outer walls hold everywhere, even at the front door (leaving is by E)
    const out = Math.max(Math.abs(l.x) - (hw - 0.35), Math.abs(l.z) - (hd - 0.35));
    if (out > h.d) h = Math.abs(l.x) - (hw - 0.35) > Math.abs(l.z) - (hd - 0.35) ? { d: out, ux: Math.sign(l.x), uz: 0 } : { d: out, ux: 0, uz: Math.sign(l.z) };
    // back to world directions
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    return { d: h.d, ux: h.ux * c + h.uz * s, uz: -h.ux * s + h.uz * c };
  };

  /** each frame inside: the storey (from the stairs), the cut-away walls, the people; returns the HUD line */
  step(dt: number, walker: THREE.Vector3, cam: THREE.Vector3): string {
    if (!this.plan || !this.set || !this.active) return '';
    const l = this.toLocal(walker.x, walker.z), sy = this.stairY(l);
    if (sy !== null) this.level = sy > this.plan.floorH / 2 ? 1 : 0;
    this.set.levels.forEach((g, i) => { g.visible = i <= this.level; });
    // walls between the camera and the walker come down to knee height
    const cl = this.toLocal(cam.x, cam.z), vx = cl.x - l.x, vz = cl.z - l.z, vl = Math.hypot(vx, vz) || 1;
    for (const w of this.set.walls) {
      if (w.level !== this.level) { w.mesh.visible = w.level < this.level; continue; }
      w.mesh.visible = true;
      const ahead = ((w.cx - l.x) * vx + (w.cz - l.z) * vz) / vl;
      const low = ahead > 0.6;
      if (low && w.y0 > 0.3) { w.mesh.visible = false; continue; }                       // lintels and window heads over a cut-away wall
      const k = low ? Math.min(1, 0.4 / w.h) : 1;
      w.mesh.scale.y += (k - w.mesh.scale.y) * Math.min(1, dt * 10);
      w.mesh.position.y = w.y0 + (w.h * w.mesh.scale.y) / 2;
    }
    if (this.lamp) { const p = this.toWorld(l.x, l.z); this.lamp.position.set(p.x, POCKET_Y + this.level * this.plan.floorH + 2.4, p.z); }
    // who is near
    let near = '', bd = 2.2;
    const { day, minute } = this.host.clock();
    for (const pp of this.people) { const d = Math.hypot(pp.g.position.x - walker.x, pp.g.position.z - walker.z); if (d < bd) { bd = d; const w = this.life.where(pp.pid, day, minute); near = `${w.person.first} ${w.person.last}, ${w.person.age} · ${this.life.doing(w)}`; this.host.discover('hh:' + w.person.hh); } }
    const room = this.plan.floors[this.level]?.rooms.find((r) => inside(r, l.x, l.z));
    const atDoor = this.level === 0 && this.nearFront(l);
    return near || `${this.active.name} · ${room?.name ?? ''}${this.plan.floors.length > 1 ? ` · ${this.level ? 'upstairs' : 'downstairs'}` : ''}${atDoor ? ' · E to go outside' : ' · E at the front door to leave'}`;
  }

  nearFront(l: { x: number; z: number }): boolean { const f = this.plan!.front; return l.z > this.plan!.d / 2 - 1.6 && l.x > f.x0 - 0.8 && l.x < f.x1 + 0.8; }
  atFrontDoor(walker: THREE.Vector3): boolean { return !!this.plan && this.level === 0 && this.nearFront(this.toLocal(walker.x, walker.z)); }

  /** the dollhouse camera: up and back over the walker, turned with the mouse / right stick */
  camera(walker: THREE.Vector3, yawOff: number, cam: THREE.Vector3, dt: number, snap = false): THREE.Vector3 {
    const a = this.theta + yawOff, back = 7.2, up = 9.5;
    const want = new THREE.Vector3(walker.x + Math.sin(a) * back, walker.y + up, walker.z + Math.cos(a) * back);
    if (snap) cam.copy(want); else cam.lerp(want, Math.min(1, dt * 6));
    return new THREE.Vector3(walker.x, walker.y + 0.9, walker.z);
  }

  /** the residents at home (or staff and customers in a shop) in sensible rooms */
  private fillPeople(): void {
    if (!this.plan || !this.set || !this.active) return;
    const { day, minute } = this.host.clock();
    const here = this.life.at(this.active.id, day, minute);
    const p = this.active, plan = this.plan;
    const homeUnit = p.use === 'house' && p.units > 1 ? this.life.reg.households.filter((h) => h.home === p.id)[0]?.id : undefined;
    for (const w of here.slice(0, 14)) {
      if (homeUnit !== undefined && w.person.hh !== homeUnit && p.use === 'house') continue;   // a duplex: you are in the first unit
      const g = this.host.figure(w.person.id);
      const act = w.seg.act;
      let lv = 0, rect: Rect | null = null, lying = false, bedRot = 0;
      const rooms = (lvl: number, kinds: string[]) => plan.floors[lvl]?.rooms.filter((r) => kinds.includes(r.kind)) ?? [];
      const pick = <T>(a: T[], k: string): T | undefined => a[Math.floor(h01(w.person.id, k) * a.length) % Math.max(1, a.length)];
      if (p.use === 'house') {
        if (act === 'sleep') {
          const bl = plan.floors.length > 1 ? 1 : 0, bed = pick(plan.floors[bl].props.filter((x) => x.kind === 'bed'), 'bed');
          // lying on the bed, head on the pillow (the pillow is at the bed's -z end): the feet go 0.8 m toward the foot end
          if (bed) { lv = bl; bedRot = bed.rot; const fx = bed.x + Math.sin(bed.rot) * 0.8, fz = bed.z + Math.cos(bed.rot) * 0.8; rect = { x0: fx, x1: fx, z0: fz, z1: fz }; lying = true; }
        }
        if (!rect) { const rs = rooms(0, w.seg.label?.includes('party') ? ['living', 'dining', 'kitchen'] : ['living', 'kitchen', 'dining', 'study']); rect = pick(rs, 'room') ?? plan.floors[0].rooms[0]; }
      } else {
        const shop = plan.floors[0].rooms[0];
        if (act === 'work') { const ctr = plan.floors[0].props.find((x) => x.kind === 'counter'); rect = ctr ? { x0: ctr.x - 0.6, x1: ctr.x + 0.6, z0: ctr.z - 0.9, z1: ctr.z - 0.7 } : shop; }
        else rect = shop;
      }
      const r = rect!;
      let x = r.x0 + (r.x1 - r.x0) * (0.25 + 0.5 * h01(w.person.id, 'ix')), z = r.z0 + (r.z1 - r.z0) * (0.25 + 0.5 * h01(w.person.id, 'iz'));
      // never inside the furniture
      for (let k = 0; k < 12 && !lying && collide(plan.floors[lv], x, z, 0.25).d > 0; k++) { x = r.x0 + (r.x1 - r.x0) * h01(w.person.id, 'jx', k); z = r.z0 + (r.z1 - r.z0) * h01(w.person.id, 'jz', k); }
      const wp = this.toWorld(x, z);
      g.position.set(wp.x, POCKET_Y + lv * plan.floorH + (lying ? 0.58 : 0), wp.z);
      if (lying) { g.rotation.order = 'YXZ'; g.rotation.set(-Math.PI / 2, this.theta + bedRot, 0); }
      else g.rotation.y = this.theta + h01(w.person.id, 'face') * Math.PI * 2;
      this.set.levels[lv].attach(g);
      this.people.push({ pid: w.person.id, g });
    }
  }
}
