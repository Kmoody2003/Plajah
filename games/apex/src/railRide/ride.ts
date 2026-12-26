/**
 * A seat on the train. You sit at the window table of the observation car (coachInterior.ts) in the middle of a real timetabled train (sim/rail.ts), the world going
 * by outside, and the Parlor and board games are laid on the table: the app's own tables (/?venueTable=train) in a see-through layer, so all of them play here
 * exactly as they do everywhere else, online matches included.
 */
import * as THREE from 'three';
import type { Train, TrainSim } from '../sim/rail';
import type { RailScenes } from '../railScenes';
import { CoachInterior } from './coachInterior';
import { COACH } from './coachKit';
import { RIDE_CAR, bestTrains, boreBeside, coachAt, coachPose, openAir, rideable, type CoachPose } from './rideMath';
import { RideSound } from './rideSound';
import { SeatTable } from '../seatTable';

export interface RideWorld {
  scene: THREE.Object3D; sim: TrainSim; rail: RailScenes; canvas: HTMLElement;
  /** where the app's pages are served from ('' = this site) */
  appOrigin(): string;
  banner(text: string, sub?: string, ms?: number): void;
  /** builds an object's shaders ahead of its first draw, before anything else in line */
  warm?(o: THREE.Object3D): Promise<unknown> | undefined;
  /** what the renderer draws into besides the colour (renderer.getMRT) */
  targets?(): unknown;
  /** getting off: at a station (the coach's middle), or null when you left between stations */
  left(at: { x: number; z: number; yaw: number } | null): void;
}
export interface RideLight { /** 0 day to 1 night */ night: number; exposure: number; sun: THREE.Color; sky: THREE.Color; /** how much of the sun the weather lets through */ clear: number; rain: number }

/** the longest a seat waits for the coach round it: past this it is shown as it is */
const WAIT = 25_000;
const calm = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class RailRide {
  active = false;
  train: Train | null = null;
  interior: CoachInterior | null = null;
  readonly pose: CoachPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  /** the games on the table, the seat's buttons and the line that says where you are */
  readonly seat: SeatTable;
  private s = 0; private v = 0; private sense: 1 | -1 = 1; private side: 1 | -1 = 1; private run = 0; private t = 0; private tripId = -1; private line = -1; private wasState = ''; private hudT = 0; private stopName = ''; private hornFor = -1;
  private look = { yaw: 0, pitch: 0 }; private tilt = 0; private sound = new RideSound();
  private loading: Promise<CoachInterior> | null = null; private busy = false;
  constructor(private readonly w: RideWorld) { this.seat = new SeatTable({ venue: 'train', canvas: w.canvas, appOrigin: () => w.appOrigin(), turn: (y, p) => this.turn(y, p), tell: () => this.tell() }); }

  /** the coach moves with the eye: the camera's motion blur leaves it alone */
  readonly box = new THREE.Vector3(1.75, 3, COACH.end + 0.6);
  get matrix(): THREE.Matrix4 | null { return this.active && this.interior ? this.interior.group.matrixWorld : null; }
  on(sim: TrainSim): boolean { return this.w.sim === sim; }
  prepare(): Promise<CoachInterior> { return (this.loading ??= CoachInterior.load(() => this.w.targets?.() ?? null).then((c) => { this.interior = c; void this.build(); return c; }).catch((e) => { this.loading = null; throw e; })); }
  /** the coach's own shaders, asked for as soon as it is loaded: until they are there none of it is drawn, and the seat stood in the open country (12 s, 2026-12-26) */
  ready(): Promise<unknown> { return Promise.race([this.prepare().then(() => this.build()), new Promise((r) => setTimeout(r, WAIT))]); }
  private building: Promise<unknown> | null = null;
  private build(): Promise<unknown> {
    return (this.building ??= (async () => {
      const c = this.interior!, t0 = performance.now(), hide = !this.active;
      if (hide) { c.group.visible = c.tunnel.visible = false; this.w.scene.add(c.group, c.tunnel); }                       // in the scene, unseen: that is where it will be drawn
      c.hold(true);
      try { await Promise.all([this.w.warm?.(c.group), this.w.warm?.(c.tunnel)]); } catch (e) { console.warn('[apex] the coach was not made ready ahead', e); } finally { c.hold(false); }
      if (hide && !this.active) this.w.scene.remove(c.group, c.tunnel);
      console.log(`[apex] the coach is ready, ${Math.round(performance.now() - t0)} ms`);
    })());
  }
  /** a passenger train standing at a platform within reach of someone on foot */
  near(p: { x: number; z: number }): Train | null {
    const q = { x: 0, z: 0, yaw: 0, y: 0 };
    for (const t of this.w.sim.trains) { if (t.state === 'run' || !rideable(t, this.w.sim.net.lines[t.line])) continue; for (let k = 0; k < t.cars; k++) { this.w.sim.place(t, (k + 0.5) * t.carLen, q); const dx = p.x - q.x, dz = p.z - q.z, along = dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw), across = Math.abs(dx * Math.cos(q.yaw) - dz * Math.sin(q.yaw)); if (Math.abs(along) < t.carLen / 2 && across < 6) return t; } }
    return null;
  }
  best(): Train | null { return bestTrains(this.w.sim.net, this.w.sim.trains, this.w.sim.now)[0] ?? null; }

  async board(t: Train | null = this.best()): Promise<boolean> {
    if (!t || this.busy || this.active) return false;
    this.busy = true;
    try { await this.prepare(); await this.ready(); } catch (e) { console.warn('[apex] the coach did not load', e); this.w.banner('THE COACH IS NOT READY', 'Try again in a moment', 2200); return false; } finally { this.busy = false; }
    if (!this.w.sim.trains.includes(t)) { t = this.best(); if (!t) return false; }
    this.active = true; this.look.yaw = this.look.pitch = 0; this.tilt = 0;
    this.interior!.group.visible = true; this.w.scene.add(this.interior!.group, this.interior!.tunnel);
    this.take(t); this.openHud(); this.sound.start();
    this.w.banner(this.w.sim.net.lines[t.line].name.toUpperCase(), `${t.serviceNo} to ${t.trip!.dest}`, 3200);
    return true;
  }
  private take(t: Train): void { this.interior?.jump(); this.train = t; this.sense = t.dir; this.s = coachAt(t); this.v = t.v; this.tripId = t.trip!.id; this.line = t.line; this.wasState = t.state; this.w.rail.riding = { id: t.id, car: RIDE_CAR }; }
  /** another train: the next best one that is not this one */
  change(why = ''): void {
    const all = bestTrains(this.w.sim.net, this.w.sim.trains, this.w.sim.now), i = all.indexOf(this.train!), n = all.length > 1 ? all[(i + 1) % all.length] : all[0];
    if (!n) { this.leave(); return; }
    if (n === this.train && !why) { this.w.banner('NO OTHER TRAIN RUNNING JUST NOW', '', 1600); return; }
    this.seat.black(true);
    setTimeout(() => { if (!this.active) return; const u = this.w.sim.trains.includes(n) && rideable(n, this.w.sim.net.lines[n.line]) ? n : this.best(); if (u) { this.take(u); this.w.banner(this.w.sim.net.lines[u.line].name.toUpperCase(), why || `${u.serviceNo} to ${u.trip!.dest}`, 2800); this.seat.black(false); } else this.leave(); }, 380);
  }
  flip(): void { this.seat.black(true); setTimeout(() => { this.side = this.side > 0 ? -1 : 1; this.interior?.jump(); this.look.yaw = 0; this.seat.black(false); }, 240); }
  /** `quiet`: the drive is ending anyway, so nobody has to be put anywhere */
  leave(quiet = false): void {
    if (!this.active) return; const t = this.train, stopped = !!t && t.state !== 'run' && this.w.sim.trains.includes(t);
    this.seat.stop(); this.active = false; this.train = null; this.w.rail.riding = null; this.sound.stop(); document.body.classList.remove('on-train');
    if (this.interior) this.w.scene.remove(this.interior.group, this.interior.tunnel);
    if (!quiet) this.w.left(stopped ? { x: this.pose.x, z: this.pose.z, yaw: this.pose.yaw } : null);
  }

  update(dt: number, L: RideLight): void {
    const t = this.train, c = this.interior; if (!this.active || !t || !c) return;
    const sim = this.w.sim; this.t += dt;
    if (!sim.trains.includes(t) || !t.trip || t.layover > 0) { if (!this.seat.dark) this.change('End of the line. Your table moves with you.'); }
    else {
      // the railway gives a finished train its next working: turned round at the same platform you stay aboard, sent to another line you change trains
      if (t.trip.id !== this.tripId) { const moved = t.line !== this.line || Math.abs(coachAt(t) - this.s) > 40; this.tripId = t.trip.id; if (moved) { this.change('This train has finished. Your table moves with you.'); return; } }
      // the sim moves trains a few times slower than the screen: run on at the train's speed and ease to where it says the coach is
      const at = coachAt(t), was = this.s, v0 = this.v; this.v += (t.v - this.v) * Math.min(1, dt * 5);
      if (Math.abs(at - this.s) > 40) this.s = at; else { this.s += t.dir * this.v * dt; this.s += (at - this.s) * Math.min(1, dt * 1.2); this.run += Math.abs(this.s - was); }
      const P = sim.net.lines[t.line].profile, bore = boreBeside(P, this.s, this.sense), open = openAir(bore); coachPose(P, this.s, this.sense, t.lane, this.pose);
      const brake = dt > 0 ? (v0 - this.v) / dt : 0; this.sound.step(this.run, this.v, brake, 1 - open, this.seat.playing);
      if (t.state !== this.wasState) { if (t.state !== 'run' && this.wasState === 'run') { this.sound.chime(); this.w.banner(sim.net.lines[t.line].stops[t.at].name.toUpperCase(), 'You can get off here, or stay in your seat', 3600); } this.wasState = t.state; }
      if (t.v > 8) for (const x of sim.net.crossings) if (x.level && x.line === t.line && x.id !== this.hornFor && (x.s - t.s) * t.dir > 0 && (x.s - t.s) * t.dir < 320) { this.hornFor = x.id; this.sound.horn(); }
      // the coach on the rails, and the little it moves on its springs
      const k = calm() ? 0 : Math.min(1, this.v / 30), roll = k * (Math.sin(this.t * 1.7) * 0.0032 + Math.sin(this.t * 0.63 + 1) * 0.0026), bob = k * (Math.sin(this.t * 7.3) * 0.0016 + Math.sin(this.run * 0.2513) ** 24 * 0.0035);
      const cy = Math.cos(this.pose.yaw), sy = Math.sin(this.pose.yaw), sway = k * Math.sin(this.t * 0.9) * 0.012;
      c.group.position.set(this.pose.x + cy * sway, this.pose.y + 0.03 + COACH.floor + bob, this.pose.z - sy * sway); c.group.rotation.set(this.side * this.pose.pitch, this.pose.yaw + (this.side < 0 ? Math.PI : 0), this.side * roll, 'YXZ'); c.group.updateMatrixWorld(true);
      c.tunnel.position.copy(c.group.position); c.tunnel.rotation.set(this.pose.pitch, this.pose.yaw, 0, 'YXZ'); c.tunnel.visible = !!bore; if (bore) c.bore.value.set(bore[0], bore[1]);
      c.setYaw(c.group.rotation.y); c.run.value = this.run % 4200; c.time.value = this.t % 1000; c.rain.value = L.rain * open;
      // the eye has settled on the view: the coach is lit for the exposure the world outside is shown at
      const e = 1 / Math.max(0.2, L.exposure), dayness = (1 - L.night) * (0.45 + 0.55 * L.clear) * open;
      c.lamps.value += ((0.95 + 1.75 * Math.max(L.night, 1 - open)) * e - c.lamps.value) * Math.min(1, dt * 2 + (this.t < 1 ? 1 : 0)); c.shades.value = 1.05 * e; c.along.value = this.side;
      (c.day.value as THREE.Color).copy(L.sky).lerp(L.sun, 0.45); const d = c.day.value as THREE.Color, m = Math.max(d.r, d.g, d.b, 1e-3); d.multiplyScalar((2.1 * dayness + 0.06 * open) * e / m);
    }
    this.hudT -= dt; if (this.hudT <= 0) { this.hudT = 0.5; this.tell(); }
  }

  /** the seat's camera; returns true when it has placed it */
  camera(cam: THREE.PerspectiveCamera, dt: number, pad?: { lookX: number; lookY: number }): boolean {
    const c = this.interior; if (!this.active || !c) return false;
    const play = this.seat.playing;
    if (pad && Math.hypot(pad.lookX, pad.lookY) > 0.08) this.turn(-pad.lookX * dt * 1.8, -pad.lookY * dt * 1.2);
    if (play && !this.seat.moving) { this.look.yaw += -this.look.yaw * Math.min(1, dt * 1.5); this.look.pitch += -this.look.pitch * Math.min(1, dt * 1.5); }
    this.tilt += ((play ? 1 : 0) - this.tilt) * Math.min(1, dt * 3.2);
    const base = -0.1 - 0.29 * this.tilt, tall = cam.aspect < 0.8 ? 6 : 0, fov = 60 + 6 * this.tilt + tall;
    cam.position.set(COACH.eye[0] + 0.32 * this.tilt, COACH.eye[1] - 0.02 * this.tilt, COACH.eye[2]).applyMatrix4   /* leaning in over the table to play */(c.group.matrixWorld);
    cam.quaternion.setFromEuler(new THREE.Euler(Math.max(-1.15, Math.min(0.8, base + this.look.pitch)), -Math.PI / 2 + this.look.yaw, 0, 'YXZ')).premultiply(c.group.quaternion);
    if (cam.near !== 0.1 || Math.abs(cam.fov - fov) > 0.02) { cam.near = 0.1; cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true); c.settle(cam);
    return true;
  }
  private turn(dy: number, dp: number): void { this.look.yaw = Math.max(-2.7, Math.min(2.7, this.look.yaw + dy)); this.look.pitch = Math.max(-0.9, Math.min(0.8, this.look.pitch + dp)); }

  /** true if the key was the ride's */
  key(code: string): boolean {
    if (!this.active) return false;
    if (code === 'KeyE' || code === 'Escape') { if (this.seat.frame) this.seat.close(); else this.leave(); } else if (code === 'KeyG' || code === 'Enter' || code === 'Space') { if (!this.seat.frame) this.seat.open(); else this.seat.setAside(!this.seat.aside); } else if (code === 'KeyC') this.flip(); else if (code === 'KeyN') this.change();
    return true;
  }

  // ---------- what is on the screen ----------
  status(): { line: string; to: string; next: string; eta: number; kmh: number; stopped: boolean } | null {
    const t = this.train; if (!t?.trip) return null; const l = this.w.sim.net.lines[t.line], stopped = t.state !== 'run', due = stopped ? t.trip.dep[t.k] : t.trip.arr[Math.min(t.k + 1, t.trip.arr.length - 1)];
    return { line: l.name, to: t.trip.dest, next: l.stops[stopped ? t.at : t.to].name, eta: Math.max(0, Math.round(due + Math.max(0, t.delay) - this.w.sim.now)), kmh: Math.round(this.v * 3.6), stopped };
  }
  private tell(): void {
    const s = this.status(); if (!s) return; const mins = s.eta < 60 ? 'under a minute' : `${Math.round(s.eta / 60)} min`;
    const text = s.stopped ? `At ${s.next} · leaves in ${mins}` : `Next stop ${s.next} · ${mins} · ${Math.round(s.kmh * 0.6214)} mph`;
    this.seat.info(s.line, text); this.seat.label('off', s.stopped ? 'Get off here (E)' : 'Leave the train (E)');
  }
  private openHud(): void {
    document.body.classList.add('on-train'); this.hudT = 0;
    this.seat.start([
      { id: 'play', label: 'Play a game (G)', run: () => this.seat.open(), main: true }, { id: 'side', label: 'Other window (C)', run: () => this.flip() },
      { id: 'next', label: 'Next train (N)', run: () => this.change() }, { id: 'off', label: 'Leave the train (E)', run: () => this.leave() },
    ]);
    this.tell();
  }
}
