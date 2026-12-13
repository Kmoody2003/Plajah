// Traversal: climbing over what's in the way, scaling walls, hanging from ledges and leaping between them, running
// along walls — read from the collision world itself, so any wall, house, ship's side, crate stack or rock that
// collides can be climbed without marking it (the world is recognised, not tagged).
//
//   mantle   a top 0.5–2.4 m above the feet, in front: hands on it, up and over (Action, or a jump into it)
//   scale    a wall taller than that, its face continuous and a top within 12 m: climb it (Action), the stick
//            moves you up, down and along; reach the top and you pull yourself over
//   hang     falling past a ledge, or climbing up to one you can't stand on: hands on the edge; shimmy along it,
//            up pulls over, Jump leaps — to another ledge in reach, or off into the air
//   wallrun  Jump while running alongside a wall: a few strides along it, Jump again kicks off the wall;
//            Jump running straight at a wall runs up it and catches the top if it's in reach
//
// It drives the player through `player.carrier` (the same hook the boats use), so the controller itself is
// untouched: while a move runs, Traverse says where the feet are and which way Haru faces.
import * as THREE from 'three/webgpu';
import type { CollisionWorld } from './collision';
import type { PlayerController } from './player';
import type { Offer } from './interact';

export type TraverseMode = 'none' | 'mantle' | 'climb' | 'hang' | 'leap' | 'wallrun';

/** Clips Traverse asks the body for (cut from the CMU parkour captures in moves.ts; any may be missing). */
export interface TraverseAnim {
  act(name: string, speed?: number): number;
  has(name: string): boolean;
  /** A one-shot is playing (when not, the body would fall back to its fighting idle). */
  busy(): boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const HANG_DROP = 2.02;        // feet below the hands' ledge while hanging
const WALL_GAP = 0.4;          // body off the wall face
const MANTLE_MAX = 2.4, SCALE_MAX = 12;

interface Wall { point: THREE.Vector3; normal: THREE.Vector3; top: number | null }

export class Traverse {
  mode: TraverseMode = 'none';
  /** Off while riding, swimming, in a cut-scene. */
  enabled = true;
  /** Seconds of wall run left / the run's direction along the wall. */
  private runT = 0; private runDir = new THREE.Vector3(); private runVertical = false;
  private wall = { point: new THREE.Vector3(), normal: new THREE.Vector3(), top: 0 };
  private move = { t: 0, dur: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), lift: 0 };
  private after: TraverseMode = 'none';
  private strokeAcc = 0;
  private cool = 0;
  private lastY = 0; private fallV = 0; private airT = 0;
  private _a = new THREE.Vector3(); private _b = new THREE.Vector3(); private _c = new THREE.Vector3();
  /** Hint while hanging or climbing (the HUD shows it). */
  note: string | null = null;

  constructor(private o: { world: () => CollisionWorld | null; player: PlayerController; anim: () => TraverseAnim | null; sfx?: (n: string, g?: number) => void }) {}

  get active() { return this.mode !== 'none'; }

  // ── Reading the world ────────────────────────────────────────────────────────────────────────────
  /** A wall in front of `p` (feet) along `fwd`, at chest height, within `reach`; with its top if one is in climbing range. */
  probe(p: THREE.Vector3, fwd: THREE.Vector3, reach = 0.95, chest = 1.1): Wall | null {
    const w = this.o.world(); if (!w) return null;
    const hit = w.rayHit(this._a.set(p.x, p.y + chest, p.z), fwd, reach);
    if (!hit || Math.abs(hit.normal.y) > 0.45) return null;   // a slope or a floor, not a wall
    const n = hit.normal.clone().setY(0).normalize();
    // the top: look down onto the wall from above, a hand's depth past its face
    const into = hit.point.clone().addScaledVector(n, -0.32);
    let top: number | null = null;
    for (const h of [MANTLE_MAX + 0.2, 4.5, 8, SCALE_MAX]) {
      const g = w.groundAt(into.x, into.z, p.y + h, h + 0.2);
      if (g !== null && g > p.y + 0.45) {
        // headroom on top (a roof's eave, a lintel): room for the body to stand there
        const clear = w.rayDistance(this._b.set(into.x, g + 0.15, into.z), UP, 1.6);
        if (clear >= 1.3 || h >= SCALE_MAX) { top = g; break; }
      }
    }
    return { point: hit.point.clone(), normal: n, top };
  }
  /** Is the face continuous from the feet to `top` (so it can be climbed, not just a lintel overhead)? */
  private faceTo(p: THREE.Vector3, n: THREE.Vector3, top: number) {
    const w = this.o.world()!; const back = this._c.copy(n).negate();
    for (let y = p.y + 0.5; y < top - 0.3; y += 0.9) {
      const d = w.rayDistance(this._a.set(p.x, y, p.z), back, 1.4);
      if (d >= 1.4) return false;
    }
    return true;
  }

  /** What Action could do here (the interact source). */
  offer(p: THREE.Vector3, fwd: THREE.Vector3): Offer | null {
    if (!this.enabled || this.cool > 0) return null;
    if (this.mode === 'climb' || this.mode === 'hang') return { label: 'Let go', kind: 'climb', at: null, priority: 6, act: () => { this.release(); } };
    // on the ground or just off it (steps and kerbs make `grounded` blink for a frame)
    if (this.mode !== 'none' || this.airT > 0.25 || this.o.player.swimming || this.o.player.carrier) return null;
    const wl = this.probe(p, fwd, 1.2);
    if (!wl || wl.top === null) return null;
    const h = wl.top - p.y;
    if (h <= MANTLE_MAX) return { label: h < 1.25 ? 'Vault over' : 'Climb up', kind: 'climb', at: wl.point, reach: 1.3, priority: 2, act: () => this.startMantle(p, wl) };
    if (!this.faceTo(p, wl.normal, wl.top)) return null;
    return { label: h > 5 ? 'Scale the wall' : 'Climb the wall', kind: 'climb', at: wl.point, reach: 1.3, priority: 2, act: () => this.startClimb(p, wl) };
  }

  // ── Starting moves ───────────────────────────────────────────────────────────────────────────────
  private readonly carrierFn = (want: THREE.Vector3, dt: number) => this.drive(want, dt);
  private take() { this.o.player.carrier = this.carrierFn; }
  private face(n: THREE.Vector3) { this.o.player.carrierYaw = Math.atan2(-n.x, -n.z); }
  private set(wl: Wall) { this.wall.point.copy(wl.point); this.wall.normal.copy(wl.normal); this.wall.top = wl.top ?? 0; }

  startMantle(p: THREE.Vector3, wl: Wall) {
    this.set(wl); this.face(wl.normal);
    const h = (wl.top ?? p.y) - p.y;
    this.move.from.copy(p);
    this.move.to.copy(wl.point).addScaledVector(wl.normal, -0.55).setY(wl.top!);
    this.move.t = 0; this.move.dur = h < 1.25 ? 0.5 : 0.85; this.move.lift = 0.25;
    this.mode = 'mantle'; this.after = 'none'; this.take();
    this.o.anim()?.act(h < 1.25 ? 'vault' : 'pullup', h < 1.25 ? 1.5 : 1.15);
    this.o.sfx?.('swing', 0.35);
    return true;
  }
  startClimb(p: THREE.Vector3, wl: Wall) {
    this.set(wl); this.face(wl.normal);
    this.move.from.copy(p).addScaledVector(wl.normal, 0).setY(p.y + 0.35);
    this.place(this.move.from);
    this.mode = 'climb'; this.take(); this.strokeAcc = 0;
    this.o.anim()?.act('climb', 1.2);
    this.o.sfx?.('thud', 0.35);
    return true;
  }
  /** Hands on the ledge at `top` above the wall point. */
  startHang(wl: Wall) {
    this.set(wl); this.face(wl.normal);
    this.mode = 'hang'; this.take();
    this.o.anim()?.act('hang', 1);
    this.o.sfx?.('thud', 0.45);
  }
  /** Feet against the wall face, `gap` off it, at y. */
  private place(at: THREE.Vector3) {
    const n = this.wall.normal;
    // keep to the plane of the wall: project onto it, then step back off it
    const d = this._a.copy(at).sub(this.wall.point).dot(n);
    at.addScaledVector(n, WALL_GAP - d);
    return at;
  }

  /** Let go of a wall or a ledge: drop straight down (a little off the face). */
  release() {
    const pl = this.o.player;
    this.end();
    pl.launch(this.wall.normal, 1.2, 0);
    this.cool = 0.4;
  }
  private end() {
    const pl = this.o.player;
    this.mode = 'none'; if (pl.carrier === this.carrierFn) pl.carrier = null; pl.carrierYaw = null; this.note = null; this.runT = 0;
  }

  // ── Jump: in the middle of a move it means something else ───────────────────────────────────────
  /** Jump pressed. True if Traverse used it (the plain jump doesn't happen). */
  jump(): boolean {
    if (!this.enabled) return false;
    const pl = this.o.player, p = pl.object.position;
    if (this.mode === 'hang' || this.mode === 'climb') {
      // toward another ledge in the stick's direction (or straight up the wall), else push off backwards
      const n = this.wall.normal;
      const side = this._b.crossVectors(UP, n).normalize();
      const sx = pl.input.x, up = pl.input.y;
      if (this.mode === 'climb' && up > 0.4) {   // a hop up the face
        this.move.from.copy(p); this.move.to.copy(p).setY(Math.min(p.y + 1.6, this.wall.top - HANG_DROP + 0.05));
        this.move.t = 0; this.move.dur = 0.35; this.move.lift = 0; this.after = 'climb'; this.mode = 'leap';
        this.o.anim()?.act('climb', 2); this.o.sfx?.('jump', 0.4); return true;
      }
      if (Math.abs(sx) > 0.4 || up > 0.4) {
        const dir = this._c.copy(side).multiplyScalar(Math.abs(sx) > 0.4 ? Math.sign(sx) : 0).addScaledVector(UP, up > 0.4 ? 1 : 0).normalize();
        const tgt = this.findLedge(p, n, dir);
        if (tgt) { this.leapTo(p, tgt); return true; }
      }
      this.end();
      // a kick off the wall: back and up, turning to face away
      pl.yaw = Math.atan2(n.x, n.z);
      pl.launch(n, 4.2, 6.2); this.cool = 0.35;
      this.o.anim()?.act('leap', 1.3); this.o.sfx?.('jump', 0.5);
      return true;
    }
    if (this.mode === 'wallrun') {
      const n = this.wall.normal;
      this.end();
      const out = this._b.copy(n).multiplyScalar(0.8).addScaledVector(this.runDir, 0.6).normalize();
      pl.yaw = Math.atan2(out.x, out.z);
      pl.launch(out, 6, 6.8); this.cool = 0.3;
      this.o.anim()?.act('leap', 1.4); this.o.sfx?.('jump', 0.5);
      return true;
    }
    if (this.mode !== 'none' || this.cool > 0) return false;
    // running: alongside a wall → along it; straight at one → up it
    const v = this.o.player.velocity, sp = Math.hypot(v.x, v.z);
    if (sp < 3.6 || !pl.grounded) return false;
    const fwd = this._a.set(v.x, 0, v.z).normalize().clone();
    const ahead = this.probe(p, fwd, 1.3);
    if (ahead && -ahead.normal.dot(fwd) > 0.75) {
      // up the wall: a few strides, then the top if it's in reach
      this.set(ahead); this.face(ahead.normal);
      this.runVertical = true; this.runT = 0.55; this.mode = 'wallrun'; this.take();
      this.move.from.copy(p); this.o.sfx?.('jump', 0.5);
      return true;
    }
    for (const sd of [-1, 1]) {
      const side = new THREE.Vector3(fwd.z * sd, 0, -fwd.x * sd);
      const wl = this.probe(p, side, 1.1, 1.0);
      if (!wl || Math.abs(wl.normal.dot(fwd)) > 0.5) continue;
      this.set(wl);
      this.runDir.copy(fwd).addScaledVector(wl.normal, -fwd.dot(wl.normal)).normalize();
      this.runVertical = false; this.runT = 1.15; this.mode = 'wallrun'; this.take();
      this.move.from.copy(p); this.move.t = 0;
      this.o.player.carrierYaw = Math.atan2(this.runDir.x, this.runDir.z);
      this.o.sfx?.('jump', 0.5);
      return true;
    }
    return false;
  }
  /** A ledge to leap to from a hang, in `dir` (along the wall and/or up), within 3.2 m. */
  private findLedge(p: THREE.Vector3, n: THREE.Vector3, dir: THREE.Vector3): Wall | null {
    const hands = this._a.copy(p).setY(p.y + HANG_DROP);
    for (const reach of [1.6, 2.4, 3.2]) {
      const at = hands.clone().addScaledVector(dir, reach).addScaledVector(n, 0.6);
      const feet = at.clone().setY(at.y - HANG_DROP - 0.6);
      for (const lift of [0, 1.0, -0.8]) {
        feet.y = at.y - HANG_DROP - 0.6 + lift;
        const wl = this.probe(feet, n.clone().negate(), 1.3, 1.8);
        if (wl && wl.top !== null && wl.top - feet.y > 1.4 && wl.top - feet.y < 3.4) return wl;
      }
    }
    return null;
  }
  private leapTo(p: THREE.Vector3, wl: Wall) {
    this.move.from.copy(p);
    this.wall.normal.copy(wl.normal); this.wall.point.copy(wl.point); this.wall.top = wl.top!;
    this.move.to.copy(wl.point).setY(wl.top! - HANG_DROP); this.place(this.move.to);
    this.move.t = 0; this.move.dur = 0.55; this.move.lift = 0.7; this.after = 'hang'; this.mode = 'leap';
    this.face(wl.normal);
    this.o.anim()?.act('leap', 1.6); this.o.sfx?.('jump', 0.5);
  }

  // ── Each frame ───────────────────────────────────────────────────────────────────────────────────
  /** Watch for a ledge to catch while falling. Call every frame before player.update. */
  update(dt: number) {
    this.cool = Math.max(0, this.cool - dt);
    const pl = this.o.player, p = pl.object.position;
    this.fallV = (p.y - this.lastY) / Math.max(dt, 1e-3); this.lastY = p.y;
    this.airT = pl.grounded ? 0 : this.airT + dt;
    // something else took the body (a boat, a cut-scene, a teleport): let go
    if (this.active && pl.carrier !== this.carrierFn) this.end();
    if (!this.enabled) { if (this.active) this.end(); return; }
    if (this.mode !== 'none' || this.cool > 0 || pl.carrier || pl.swimming || pl.grounded) return;
    // airborne and coming down past a wall: catch its edge
    if (this.fallV > 0.5) return;
    const fwd = this._b.set(Math.sin(pl.yaw), 0, Math.cos(pl.yaw));
    const wl = this.probe(p, fwd, 0.85, 1.5);
    if (!wl || wl.top === null) return;
    const h = wl.top - p.y;
    if (h > 1.55 && h < 2.35) { this.startHang(wl); this.place(p.setY(wl.top - HANG_DROP)); }
    else if (h > 0.4 && h <= 1.55) this.startMantle(p, wl);
  }

  /** The carrier: where the feet go this frame while a move runs. The stick (player.input) is up/down and along the wall. */
  private drive(_want: THREE.Vector3, dt: number): THREE.Vector3 {
    const pl = this.o.player, inp = pl.input, p = pl.object.position.clone();
    const n = this.wall.normal, side = this._b.crossVectors(UP, n).normalize();
    const anim = this.o.anim();
    this.note = null;
    switch (this.mode) {
      case 'mantle': case 'leap': {
        this.move.t += dt;
        const k = Math.min(1, this.move.t / this.move.dur);
        if (this.mode === 'mantle') {
          // up first (the hands pull), then over (the knee comes up onto the top)
          const ku = Math.min(1, k / 0.65), kf = Math.max(0, (k - 0.45) / 0.55);
          p.set(
            THREE.MathUtils.lerp(this.move.from.x, this.move.to.x, kf * kf * (3 - 2 * kf)),
            THREE.MathUtils.lerp(this.move.from.y, this.move.to.y + 0.02, 1 - (1 - ku) * (1 - ku)) + Math.sin(k * Math.PI) * this.move.lift,
            THREE.MathUtils.lerp(this.move.from.z, this.move.to.z, kf * kf * (3 - 2 * kf)));
        } else {
          p.lerpVectors(this.move.from, this.move.to, k * k * (3 - 2 * k)); p.y += Math.sin(k * Math.PI) * this.move.lift;
        }
        if (k >= 1) {
          if (this.after === 'hang') { this.mode = 'hang'; anim?.act('hang', 1); this.o.sfx?.('thud', 0.45); }
          else if (this.after === 'climb') this.mode = 'climb';
          else { this.end(); this.cool = 0.25; }
        }
        return p;
      }
      case 'climb': {
        const up = inp.y, sx = inp.x;
        const dy = THREE.MathUtils.clamp(up, -1, 1) * 1.35 * dt, ds = THREE.MathUtils.clamp(sx, -1, 1) * 1.0 * dt;
        const next = p.clone(); next.y += dy; next.addScaledVector(side, ds);
        // the wall must still be there (else stay put); re-read its face as we go (walls lean, stones jut)
        const w = this.o.world()!;
        const hit = w.rayHit(this._a.set(next.x, next.y + 1.2, next.z).addScaledVector(n, 0.2), this._c.copy(n).negate(), 1.4);
        if (hit && Math.abs(hit.normal.y) < 0.5) {
          this.wall.point.copy(hit.point); this.wall.normal.copy(hit.normal).setY(0).normalize(); this.face(this.wall.normal);
          p.copy(this.place(next));
        }
        // the feet find the ground: step off at the bottom
        const g = w.groundAt(p.x, p.z, p.y + 0.3, 0.6);
        if (up < -0.3 && g !== null && p.y - g < 0.25) { p.y = g; this.end(); this.cool = 0.3; return p; }
        // the hands reach the top: over it, or hang there if there's no standing room
        if (p.y + HANG_DROP >= this.wall.top - 0.05) {
          p.y = this.wall.top - HANG_DROP;
          this.mode = 'hang'; anim?.act('hang', 1);
        }
        if (Math.abs(dy) + Math.abs(ds) > 0) {
          this.strokeAcc += Math.abs(dy) + Math.abs(ds);
          if (this.strokeAcc > 0.55) { this.strokeAcc = 0; anim?.act('climb', 1.3); this.o.sfx?.('thud', 0.18); }
        }
        // never the fighting idle on a wall: climbing strokes while moving, the hang held (slowly) while still
        if (anim && !anim.busy()) anim.act(Math.abs(dy) + Math.abs(ds) > 0 ? 'climb' : 'hang', Math.abs(dy) + Math.abs(ds) > 0 ? 1.3 : 0.35);
        this.note = 'Climbing · Jump leaps · Action lets go';
        return p;
      }
      case 'hang': {
        const up = inp.y, sx = inp.x;
        // shimmy along the edge while the edge goes on
        if (Math.abs(sx) > 0.25) {
          const next = p.clone().addScaledVector(side, Math.sign(sx) * 0.9 * dt);
          const wl = this.probe(next.clone(), this._c.copy(n).negate(), 0.9, 1.6);
          if (wl && wl.top !== null && Math.abs(wl.top - this.wall.top) < 0.35) {
            this.wall.top = wl.top; this.wall.point.copy(wl.point); this.wall.normal.copy(wl.normal);
            p.copy(this.place(next)).setY(wl.top - HANG_DROP);
            this.strokeAcc += 0.9 * dt;
            if (this.strokeAcc > 0.5) { this.strokeAcc = 0; anim?.act('hang', 1.4); }
          }
        }
        if (up > 0.5) {
          // up and over, if there's room to stand
          const w = this.o.world()!;
          const into = this._a.copy(this.wall.point).addScaledVector(n, -0.55);
          const clear = w.rayDistance(this._c.set(into.x, this.wall.top + 0.15, into.z), UP, 1.6);
          if (clear >= 1.3) {
            this.move.from.copy(p); this.move.to.copy(into).setY(this.wall.top);
            this.move.t = 0; this.move.dur = 0.8; this.move.lift = 0.2; this.after = 'none'; this.mode = 'mantle';
            anim?.act('pullup', 1.2); this.o.sfx?.('swing', 0.35);
          }
        } else if (up < -0.6) { this.release(); return pl.object.position.clone(); }
        if (anim && !anim.busy()) anim.act('hang', 0.35);
        this.note = 'Hanging · Up climbs over · Jump leaps · Action lets go';
        return p;
      }
      case 'wallrun': {
        this.runT -= dt;
        const w = this.o.world()!;
        if (this.runVertical) {
          // up the face, slowing; at the top's reach, catch it
          p.y += Math.max(1.2, 6.5 * (this.runT / 0.55)) * dt;
          this.place(p);
          const wl = this.probe(p.clone().addScaledVector(n, 0.3), this._c.copy(n).negate(), 1.2, 1.4);
          if (wl && wl.top !== null && wl.top - p.y < 2.3) {
            if (wl.top - p.y < 1.6) { this.startMantle(p, wl); return p; }
            this.set(wl); this.mode = 'hang'; anim?.act('hang', 1); p.y = wl.top - HANG_DROP; return p;
          }
          if (this.runT <= 0) { this.end(); pl.launch(n, 1.5, 0); this.cool = 0.3; }
          return p;
        }
        // along the wall: a shallow arc, the body tilted in
        const k = 1 - this.runT / 1.15;
        p.addScaledVector(this.runDir, 6.2 * dt);
        p.y += (2.6 - 6.5 * k) * dt;
        const hit = w.rayHit(this._a.set(p.x, p.y + 1.0, p.z), this._c.copy(n).negate(), 1.4);
        if (!hit || Math.abs(hit.normal.y) > 0.5 || this.runT <= 0) {
          this.end(); pl.launch(this.runDir, 5, 0.5); this.cool = 0.25; return p;
        }
        this.wall.point.copy(hit.point); this.wall.normal.copy(hit.normal).setY(0).normalize();
        this.place(p);
        const g = w.groundAt(p.x, p.z, p.y + 0.4, 0.5);
        if (g !== null && p.y < g) p.y = g;
        return p;
      }
    }
    return p;
  }
}
