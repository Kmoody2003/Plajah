// The other player, in the room: walks round the table, stands with the cue while you shoot, gets down on the shot and strokes the very cue that plays it.
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { clamp, float, pow, uv, vec2, vec3 } from 'three/tsl';
import { createPlaykitMusicianAvatar, curlMusicianFingers, type PlaykitMusicianInstance } from '../../../services/opus/orchestraAvatarCast';
import { createSharedInstrumentGeos } from '../../../services/opus/instrumentModels3D';
import { createClubMats } from '../../../services/jazz/club/clubInstruments';
import { LOOK_BY_ID, type OutfitSelection } from '../../../playkit/avatar/wardrobe/catalog';
import type { PoolPlayer } from '../../../services/gamerNet/games/poolBot';
import type { TableShape } from '../../../playkit/physics/billiards';
import type { PoolLight } from './light3d';
import { FOE_CUE } from '../../../services/gamerNet/cosmetics/pool';
import { buildCue, type CueView } from './balls3d';

export const WHO: Record<PoolPlayer['id'], { look: string; outfit: Partial<OutfitSelection> }> = {
  // one layer of dark cloth each: a jacket over a shirt tears at its edges when they bend this close to you
  junie: { look: 'grandmother', outfit: { top: 'shirt-denim' } },
  otis: { look: 'outdoorsman', outfit: { outer: undefined, top: 'shirt-check', bottom: 'jeans-dark' } },
  carmen: { look: 'trainer', outfit: { top: 'ls-black', bottom: 'jeans-black', feet: 'boot-chelsea' } },
  deacon: { look: 'suit', outfit: { outer: undefined, top: 'turtle-charcoal', hair: 'lowfade' } },
};
if (import.meta.env.DEV) Object.assign(globalThis, { poolWho: WHO });
const FLOOR = -0.8, UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
let kit: { mats: ReturnType<typeof createClubMats>; geos: ReturnType<typeof createSharedInstrumentGeos> } | null = null;

type Mode = 'wait' | 'walk' | 'aim';
export class Rival {
  readonly group = new THREE.Group(); private body = new THREE.Group(); private mode: Mode = 'wait'; private own: CueView; private at = V(); private yaw = 0; private want = 0; private path = 0; private goal = 0; private onGoal: 'wait' | 'aim' = 'wait';
  private root = V(); private t = Math.random() * 50; private stride = 0; private pace = 0; private stance: { c: THREE.Vector3; d: THREE.Vector3 } | null = null; private X: number; private Z: number; private per: number; private blob: THREE.Mesh; private eyes = V();
  private constructor(private av: PlaykitMusicianInstance, table: TableShape, light: PoolLight) {
    this.X = table.hx + 0.185 + 0.44; this.Z = table.hy + 0.185 + 0.42; this.per = 4 * (this.X + this.Z); this.body.add(av.container); this.own = buildCue(light); this.body.add(this.own); this.group.add(this.body); this.group.name = 'rival';
    const m = new GPU.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }); m.colorNode = vec3(0, 0, 0); /* eslint-disable-next-line @typescript-eslint/no-explicit-any */ m.opacityNode = pow(clamp(float(1).sub((uv() as any).sub(vec2(0.5, 0.5)).length().mul(2)), 0, 1), 1.4).mul(0.62); this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), m); this.blob.rotation.x = -Math.PI / 2; this.blob.position.y = 0.006; this.body.add(this.blob);
    this.path = this.goal = this.near(0.6, -9); this.at.copy(this.ring(this.path)); this.want = this.yaw = this.facing(V());
  }
  static async make(who: string, table: TableShape, light: PoolLight): Promise<Rival | null> {
    kit ??= { mats: createClubMats(undefined), geos: createSharedInstrumentGeos() }; const w = WHO[who as PoolPlayer['id']] ?? WHO.otis, look = LOOK_BY_ID.get(w.look)!;
    const av = await createPlaykitMusicianAvatar({ rigId: 'jzPiano', role: 'piano', seated: false, slotIndex: 0, isHero: false, mats: kit.mats, instrGeos: kit.geos, look, outfit: { ...look.outfit, ...w.outfit } }).catch((e) => { console.warn('[pool] the other player did not come', e); return null; });
    if (!av) return null; for (const o of [av.rightHandProp, av.leftHandProp, av.instrument, av.bow]) if (o) o.visible = false; av.poser.setBodyPosture(look.body, look.sculpt); av.poser.recalibrateGround(); const r = new Rival(av, table, light); r.own.dress(FOE_CUE[who] ?? 'house'); return r;
  }
  dispose(): void { this.group.removeFromParent(); this.av.dispose(); }

  // ── the way round the table: a distance along the rectangle the players walk ──
  private ring(s: number): THREE.Vector3 { const { X, Z } = this; let q = ((s % this.per) + this.per) % this.per; if (q < 2 * X) return V(-X + q, FLOOR, Z); q -= 2 * X; if (q < 2 * Z) return V(X, FLOOR, Z - q); q -= 2 * Z; if (q < 2 * X) return V(X - q, FLOOR, -Z); return V(-X, FLOOR, -Z + (q - 2 * X)); }
  private near(x: number, z: number): number { let best = 0, d = 1e9; for (let s = 0; s < this.per; s += 0.06) { const p = this.ring(s), e = (p.x - x) ** 2 + (p.z - z) ** 2; if (e < d) { d = e; best = s; } } return best; }
  private facing(p: THREE.Vector3): number { return Math.atan2(p.x - this.at.x, p.z - this.at.z); }
  private go(s: number, then: 'wait' | 'aim'): void { this.goal = s; this.onGoal = then; if (Math.abs(this.left()) > 0.12) this.become('walk'); else this.become(then); }
  /** signed distance still to walk, the short way round */
  private left(): number { let d = (this.goal - this.path) % this.per; if (d > this.per / 2) d -= this.per; if (d < -this.per / 2) d += this.per; return d; }
  private become(m: Mode): void { if (m === this.mode) return; this.mode = m; this.av.poser.startTransition(m === 'aim' ? 0.55 : 0.4); }

  /** Where the feet go for a shot: behind the ball and just left of the cue, or as near as the table lets anyone stand. */
  private feet(c: THREE.Vector3, d: THREE.Vector3): THREE.Vector3 { const L = V().crossVectors(UP, d), f = c.clone().addScaledVector(d, -0.98).addScaledVector(L, 0.2); f.y = FLOOR; const x = this.X - 0.2, z = this.Z - 0.2; if (Math.abs(f.x) < x && Math.abs(f.z) < z) { const dx = x - Math.abs(f.x), dz = z - Math.abs(f.z); if (dx < dz) f.x = (f.x < 0 ? -1 : 1) * x; else f.z = (f.z < 0 ? -1 : 1) * z; } return f; }
  /** Walk to the ball and get down behind it. `c` is the cue ball and `d` the way it will go, in the picture's own frame. */
  toShot(c: THREE.Vector3, d: THREE.Vector3): void { this.stance = { c: c.clone(), d: d.clone().normalize() }; const f = this.feet(c, this.stance.d); this.go(this.near(f.x, f.z), 'aim'); }
  /** Follow the aim while down. */
  aim(c: THREE.Vector3, d: THREE.Vector3): void { if (this.stance) { this.stance.c.copy(c); this.stance.d.copy(d).normalize(); } }
  get ready(): boolean { return this.mode === 'aim'; }
  /** Stand clear of a shot down this line, somewhere the player can see them. */
  standClear(c: THREE.Vector3, d: THREE.Vector3, eye: THREE.Vector3): void {
    this.stance = null; let best = this.path, high = -1e9; for (let s = 0; s < this.per; s += 0.25) { const p = this.ring(s), to = p.clone().sub(c).setY(0), a = Math.abs(to.angleTo(d)), n = Math.hypot(p.x - eye.x, p.z - eye.z); let k = -Math.abs(a - 0.62) * 1.3; if (a < 0.34) k -= 4; if (n < 1.9) k -= 5; let w = Math.abs(s - this.path); w = Math.min(w, this.per - w); k -= w * 0.16; if (k > high) { high = k; best = s; } } this.go(best, 'wait');
  }
  /** Where the head is: for the camera. */
  get head(): THREE.Vector3 { return this.eyes; } get turned(): number { return this.yaw; }

  update(dt: number, look: THREE.Vector3, cue: THREE.Object3D): void {
    this.t += dt; const { av, body } = this, P = av.poser;
    if (this.mode === 'walk') { const d = this.left(), v = Math.min(1.45, 0.45 + Math.abs(d) * 1.2); this.pace += (v - this.pace) * Math.min(1, dt * 5); const s = Math.sign(d) * Math.min(Math.abs(d), this.pace * dt); this.path += s; this.stride += (Math.abs(s) / 1.38) * Math.PI * 2; const ahead = this.ring(this.path + Math.sign(d) * Math.min(0.3, Math.abs(d))); this.want = Math.atan2(ahead.x - this.at.x, ahead.z - this.at.z); if (Math.abs(d) < 0.03) { this.path = this.goal; this.pace = 0; this.become(this.onGoal); } }
    const home = this.mode === 'aim' && this.stance ? this.feet(this.stance.c, this.stance.d) : this.ring(this.path); this.at.lerp(home, 1 - Math.exp(-dt * (this.mode === 'walk' ? 9 : 6)));
    if (this.mode === 'aim' && this.stance) { const b = this.stance.c.clone().addScaledVector(this.stance.d, -0.28).sub(this.at).setY(0).normalize().multiplyScalar(0.75).add(this.stance.d); this.want = Math.atan2(b.x, b.z); } else if (this.mode === 'wait') this.want = this.facing(look);
    this.yaw += Math.atan2(Math.sin(this.want - this.yaw), Math.cos(this.want - this.yaw)) * (1 - Math.exp(-dt * 6)); body.position.copy(this.at); body.rotation.y = this.yaw; body.updateMatrixWorld(true);
    const to = V(), down = this.mode === 'aim' && !!this.stance; this.own.visible = !down;
    if (down) this.bend(cue, to); else {
      if (this.mode === 'walk') P.walk({ phase: this.stride, amp: Math.min(1, this.pace / 1.4), run: false, air: 0, speed: this.pace, t: this.t }); else P.idle(this.t, { energy: 0.9 }); to.set(0, P.groundOffsetY(), 0);
      const walk = this.mode === 'walk', cx = walk ? -0.3 : -0.1, cz = walk ? 0.2 : 0.34, lift = walk ? 0.12 : 0.012; this.own.position.set(cx, 1.47 + lift, cz); this.own.rotation.set(0, 0, Math.PI / 2); // tip up, butt by the foot
      const hold = (side: 'left' | 'right', y: number): void => { const k = side === 'left' ? 1 : -1; P.ik(`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`, V(cx + k * 0.055, y, cz - 0.075).sub(to), V(k * 0.7, -1, -0.15)); P.aim(`${side}Hand`, `${side}MiddleProximal`, V(cx, y + 0.02, cz + 0.02).sub(to)); curlMusicianFingers(P, side, 0.95); }; hold('right', walk ? 1.0 : 1.1); if (!walk) hold('left', 1.0);
      const g = Math.max(-0.9, Math.min(0.9, Math.atan2(Math.sin(this.facing(look) - this.yaw), Math.cos(this.facing(look) - this.yaw)))) * (walk ? 0.4 : 1); P.turn('neck', UP, g * 0.4); P.turn('head', UP, g * 0.55); P.turn('head', X, 0.16);
    }
    this.root.lerp(to, 1 - Math.exp(-dt * 7)); if (this.root.distanceTo(to) < 0.002) this.root.copy(to); av.avatarScene.position.copy(this.root); P.applyTransition(dt); av.face.update(dt); av.container.updateMatrixWorld(true); const h = P.bones.get('head'); if (h) h.getWorldPosition(this.eyes);
  }

  /** Down on the shot: hips back, chin over the cue, one hand a bridge on the cloth, the other round the butt and moving with it. */
  private bend(cue: THREE.Object3D, to: THREE.Vector3): void {
    const P = this.av.poser, body = this.body, { c, d } = this.stance!, local = (p: THREE.Vector3): THREE.Vector3 => body.worldToLocal(p.clone()), along = (s: number): THREE.Vector3 => local(V(-s, 0, 0).applyMatrix4(cue.matrixWorld)); P.begin();
    const far = Math.hypot(this.at.x - c.x, this.at.z - c.z), lean = Math.min(1.22, 0.92 + Math.max(0, far - 0.8) * 0.45); P.turn('hips', X, lean * 0.72); P.turn('spine', X, lean * 0.18); P.turn('chest', X, lean * 0.14); P.turn('neck', X, -lean * 0.36); P.turn('head', X, -lean * 0.42);
    const hips = P.pos('hips'); to.set(-hips.x + 0.02, 0.86 - hips.y, -0.16 - hips.z); const R = (p: THREE.Vector3): THREE.Vector3 => p.clone().sub(to);
    // the bridge: a hand's length behind the ball, or as far as the arm goes
    const sh = P.pos('leftUpperArm').add(to), reach = 0.53; let s = 0.2; for (; s < 0.95; s += 0.02) if (along(s).distanceTo(sh) < reach + 0.1) break; const b = along(s), back = local(c.clone().addScaledVector(d, -s - 0.12)); const wrist = back.clone().lerp(sh.clone().setY(back.y), 0.1); wrist.y = 0.8 + 0.034; // the cloth is 0.8 above the floor
    P.engageClavicle('left', R(wrist)); P.ik('leftUpperArm', 'leftLowerArm', 'leftHand', R(wrist), V(0.7, -0.5, -0.2)); P.aim('leftHand', 'leftMiddleProximal', R(b.clone().setY(0.8 + 0.016))); curlMusicianFingers(P, 'left', 0.12);
    const rs = P.pos('rightUpperArm').add(to); let g = 1.2; for (; g > 0.6; g -= 0.02) if (along(g).distanceTo(rs) < reach - 0.02) break; const grip = along(g), hand = grip.clone().add(V(0, 0.075, 0));
    P.ik('rightUpperArm', 'rightLowerArm', 'rightHand', R(hand), V(-0.25, 1, -0.9)); P.aim('rightHand', 'rightMiddleProximal', R(grip)); curlMusicianFingers(P, 'right', 1);
    P.ik('leftUpperLeg', 'leftLowerLeg', 'leftFoot', R(V(0.15, 0.085, 0.2)), V(0.15, 0, 1)); P.ik('rightUpperLeg', 'rightLowerLeg', 'rightFoot', R(V(-0.13, 0.085, -0.3)), V(-0.1, 0, 1)); P.turn('rightFoot', UP, -0.35);
  }
}
