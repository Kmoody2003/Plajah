// flowTwins.ts — the in-engine twin of every shot in Kenne's Flow edit of the opening (?intro=compare / hybrid).
//
// The Flow edit (flowFilm.ts, public/.../film/I01–I13.mp4) is thirteen 8 s beats, each cut the same way: Sayo speaking
// her line on camera for 2.5 s (the I..-voice clip), then 5.5 s of the action it tells (the I..-action clip; I07's has a
// second cut at 6.17 s). Here every one of those 27 shots has its own set, cast and camera, built to match the Flow
// frame: lens, camera height and move, where the subject sits in frame, blocking, set and hour. The shots share the
// beat's clock with the Flow side (opening.ts follow mode), so each Flow shot plays beside its twin.
//
// Composition is set in screen space wherever the Flow frame gives it: `Frame` is a pinhole camera (position, target,
// vertical FOV at 16:9), and props and people are put where the Flow frame has them (u, v across the picture, at a
// depth or on a floor), so the numbers below read straight off the Flow frames (u 0 = left edge, v 0 = top edge).
//
// Sets: the keep's balcony on the east cliff over the bay (rail shots I01/I07/I10/I13, with a copy of the keep), the
// lamp-lit hall under the map (Sayo's voice shots, the family at the map), her writing room (opening.ts), the otemon
// on the castle road (the gate), a bell house on the harbour cliff, the castle road at night (the watch), the shingle
// beach west of the harbour (the raid), the war camp under its own sky (the daimyo, the command enclosure), and the
// naval mission's own tenma in the fog (the last shot).
import * as THREE from 'three/webgpu';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadGLB } from './core/character';
import { loadCast, tickCastRigs } from './core/castRig';
import { flowModel } from './flowAssets';
import { triplanarMaterial, sheetMaterial } from './core/materials';
import { Bird, SPECIES } from './core/bird';
import { roadX } from './chapter1';
import { OTSU } from './otsu';
import { castleRoadPoints } from './castleHill';
import { SEA_Y } from './waterways';

type V3 = THREE.Vector3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const ASPECT = 16 / 9;
const smooth = (t: number) => t * t * (3 - 2 * t);
const CHARS = '/games/era-clash/3d/assets/characters/';
/** Sayo's eye height kneeling (seiza), above the floor. */
export const KNEEL_EYE = 0.86;

export interface TwinShot {
  share: number;
  cam: (t: number, out: V3) => void;
  look: (t: number, out: V3) => void;
  fov?: number;
  enter?: () => void;
  tick?: (t: number, dt: number) => void;
}
export interface TwinBeat { line: string; shots: TwinShot[]; enter?: () => void }
export type SayoMode = 'rail' | 'railHands' | 'desk' | 'kneel' | 'glove' | 'bow';

/** What the twins borrow from the Opening. */
export interface TwinHost {
  scene: THREE.Scene;
  heightAt(x: number, z: number): number;
  /** Sets and lights to take down when the film ends. */
  keep: THREE.Object3D[];
  /** Sayo: pose mode, where she stands (her feet), which way she faces (yaw, 0 = +z). */
  placeSayo(mode: SayoMode, at: V3, yaw: number): void;
  sayoVisible(v: boolean): void;
  /** Her eye height standing (m above her feet). */
  sayoEye(): number;
  /** Hayate (the opening's goshawk). */
  bird: Bird;
  /** The writing room (opening.ts buildRoom), its lamp light and paper andon, the letter being written. */
  room: THREE.Group; lamp: THREE.PointLight; andon: THREE.Object3D | null;
  writeAt(k: number): void;
  /** true: lit by lamps alone (sun, sky and fill off); false: the world's light. */
  setLights(room: boolean): void;
  hour(h: number): void;
  look: { setRaid(k: number): void; setMist(k: number): void };
  focus(p: V3): void;
  /** The three in the naval mission's tenma (null hides them). */
  crew(show: boolean): void;
  boat(): { pos: V3; yaw: number } | null;
}

// ── Framing ──────────────────────────────────────────────────────────────────────────────────────────────
/** A pinhole camera at `cam` looking at `at`, vertical FOV `fov` (deg), 16:9. */
class Frame {
  f = new THREE.Vector3(); r = new THREE.Vector3(); u = new THREE.Vector3(); th: number;
  constructor(public cam: V3, public at: V3, public fov: number) {
    this.f.copy(at).sub(cam).normalize();
    this.r.crossVectors(this.f, UP).normalize();
    this.u.crossVectors(this.r, this.f).normalize();
    this.th = Math.tan((fov * Math.PI) / 360);
  }
  /** The ray through picture point (u, v). */
  ray(u: number, v: number) { return this.f.clone().addScaledVector(this.r, (u - 0.5) * 2 * this.th * ASPECT).addScaledVector(this.u, (0.5 - v) * 2 * this.th); }
  /** The point seen at (u, v), `d` metres in front of the camera (along the view axis). */
  at3(u: number, v: number, d: number) { return this.cam.clone().addScaledVector(this.ray(u, v), d); }
  /** Where (u, v) meets the level ground at height y. */
  floor(u: number, v: number, y: number) { const d = this.ray(u, v); const k = (y - this.cam.y) / d.y; return this.cam.clone().addScaledVector(d, k > 0 ? k : 50); }
  /** Yaw (0 = +z) that faces from `p` toward the camera. */
  faceCam(p: V3) { return Math.atan2(this.cam.x - p.x, this.cam.z - p.z); }
}
/** Camera for a subject point to sit at picture (u, v), seen from `cam` with `fov`: returns the look target. */
function lookFor(cam: V3, subject: V3, fov: number, u: number, v: number) {
  // aim at the subject, then turn so it lands at (u, v): offset the target opposite to the wanted picture offset
  const fr = new Frame(cam, subject, fov), d = subject.distanceTo(cam);
  return subject.clone().addScaledVector(fr.r, -(u - 0.5) * 2 * fr.th * ASPECT * d).addScaledVector(fr.u, (v - 0.5) * 2 * fr.th * d);
}
const path = (a: V3, b: V3) => (t: number, o: V3) => o.copy(a).lerp(b, t);
const still = (p: V3) => (_t: number, o: V3) => o.copy(p);

// ── Bones and poses (any figure skinned under the contract's Mixamo names) ───────────────────────────────
type Bones = Record<string, THREE.Bone | undefined>;
function bonesOf(fig: THREE.Object3D): Bones {
  const out: Bones = {};
  fig.traverse((o) => { if ((o as THREE.Bone).isBone) { const n = o.name.replace(/^mixamorig:?/i, '').replace(/^.*:/, ''); out[n] ??= o as THREE.Bone; } });
  return out;
}
const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _v0 = new THREE.Vector3(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
/** Turn bone `b` so its child `c` points at world `to`. */
function aim(b: THREE.Bone | undefined, c: THREE.Bone | undefined, to: V3) {
  if (!b || !c || !b.parent) return;
  const bp = b.getWorldPosition(_v0), from = c.getWorldPosition(_v1).sub(bp).normalize(), dir = _v2.copy(to).sub(bp).normalize();
  if (from.lengthSq() < 1e-8 || dir.lengthSq() < 1e-8) return;
  _q0.setFromUnitVectors(from, dir).multiply(b.getWorldQuaternion(_q1));
  b.parent.getWorldQuaternion(_q2).invert();
  b.quaternion.copy(_q2.multiply(_q0));
  b.updateMatrixWorld(true);
}
/** Two-bone reach: shoulder `s`, elbow `e`, hand `h` toward world `target`, the elbow toward `pole`. */
function reach(s: THREE.Bone | undefined, e: THREE.Bone | undefined, h: THREE.Bone | undefined, target: V3, pole: V3) {
  if (!s || !e || !h) return;
  const S = s.getWorldPosition(new THREE.Vector3()), E = e.getWorldPosition(new THREE.Vector3()), H = h.getWorldPosition(new THREE.Vector3());
  const la = S.distanceTo(E), lb = E.distanceTo(H);
  const st = target.clone().sub(S); const d = Math.min(st.length(), la + lb - 1e-3); st.normalize();
  const x = (la * la - lb * lb + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, la * la - x * x));
  const p = pole.clone().addScaledVector(st, -pole.dot(st)).normalize();
  const elbow = S.clone().addScaledVector(st, x).addScaledVector(p, hh);
  aim(s, e, elbow);
  aim(e, h, S.clone().addScaledVector(st, d));
}
/** Pitch a bone forward about the figure's right axis by `ang` (rad). */
function pitch(fig: THREE.Object3D, b: THREE.Bone | undefined, ang: number) {
  if (!b || !b.parent) return;
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(fig.getWorldQuaternion(_q0));
  _q1.setFromAxisAngle(side, ang).multiply(b.getWorldQuaternion(_q2));
  b.quaternion.copy(b.parent.getWorldQuaternion(_q0).invert().multiply(_q1));
  b.updateMatrixWorld(true);
}

/** Stand straight: the hips raised to a straight leg's height over the ground and each leg aimed plumb down (the
 *  daimyo rig's retargeted idles come out in a wide, bent-knee fighting crouch; Flow's men at the gate stand tall). */
function stand(a: { b: Bones; at: V3 }) {
  const { Hips: H, LeftUpLeg: U, LeftLeg: K, LeftFoot: F } = a.b;
  if (!H || !H.parent || !U || !K || !F) return;
  const up = U.getWorldPosition(new THREE.Vector3()), kn = K.getWorldPosition(new THREE.Vector3()), ft = F.getWorldPosition(new THREE.Vector3());
  const len = up.distanceTo(kn) + kn.distanceTo(ft), ankle = 0.08;
  const hw = H.getWorldPosition(new THREE.Vector3()); hw.y += a.at.y + ankle + len * 0.985 - up.y;
  H.position.copy(H.parent.worldToLocal(hw)); H.updateMatrixWorld(true);
  const mid = H.getWorldPosition(new THREE.Vector3());
  for (const side of ['Left', 'Right']) {
    const u = a.b[side + 'UpLeg'], k = a.b[side + 'Leg'], f = a.b[side + 'Foot'];
    if (!u || !k || !f) continue;
    const hp = u.getWorldPosition(new THREE.Vector3());
    const t = hp.clone().add(hp.clone().sub(mid).setY(0).multiplyScalar(0.3)); t.y = a.at.y + ankle;
    aim(u, k, t); aim(k, f, t);
  }
}

/** A person in a twin shot: a clone of a cast model with one clip playing and a pose laid over it each frame. */
class Actor {
  mixer: THREE.AnimationMixer;
  b: Bones;
  pose: ((a: Actor) => void) | null = null;
  action: THREE.AnimationAction | null = null;
  clips: THREE.AnimationClip[];
  /** where the feet are and the facing (yaw) */
  at = new THREE.Vector3(); yaw = 0;
  constructor(public fig: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.clips = clips;
    this.mixer = new THREE.AnimationMixer(fig);
    this.b = bonesOf(fig);
    fig.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
    this.play('idle');
  }
  play(name: string, o: { once?: boolean; at?: number; speed?: number } = {}) {
    const c = this.clips.find((k) => k.name === name) ?? this.clips.find((k) => k.name === 'idle');
    if (!c) return this;
    this.mixer.stopAllAction();
    const a = this.mixer.clipAction(c);
    a.reset(); a.setLoop(o.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = !!o.once;
    a.timeScale = o.speed ?? 1; a.play(); if (o.at !== undefined) a.time = o.at * c.duration;
    this.action = a;
    return this;
  }
  /** Seek the clip to a fraction of its length (frozen stills and the beat's clock both land here). */
  seek(k: number) { const a = this.action; if (a) { a.time = THREE.MathUtils.clamp(k, 0, 0.999) * a.getClip().duration; this.mixer.update(0); } }
  place(at: V3, yaw: number) { this.at.copy(at); this.yaw = yaw; this.fig.position.copy(at); this.fig.rotation.set(0, yaw, 0); return this; }
  show(v: boolean) { this.fig.visible = v; return this; }
  update(dt: number) {
    if (!this.fig.visible) return;
    this.mixer.update(dt);
    this.fig.position.copy(this.at); this.fig.rotation.set(0, this.yaw, 0);
    this.fig.updateMatrixWorld(true);
    this.pose?.(this);
  }
  fwd() { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  side() { return new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); }
  /** to fig-local point */
  L(x: number, y: number, z: number) { return this.at.clone().addScaledVector(this.side(), x).addScaledVector(this.fwd(), z).add(V(0, y, 0)); }
}
/** Seiza: hips down onto the heels, thighs forward, shins back along the floor. */
function kneel(a: Actor, hipH = 0.5) {
  const { b, fig } = a; if (!b.Hips) return;
  const hy = b.Hips.getWorldPosition(_v0).y;
  fig.position.y += a.at.y + hipH - hy; fig.updateMatrixWorld(true);
  const f = a.fwd();
  for (const s of ['Left', 'Right']) {
    const up = b[`${s}UpLeg`], leg = b[`${s}Leg`], foot = b[`${s}Foot`]; if (!up || !leg || !foot) continue;
    const H = up.getWorldPosition(new THREE.Vector3()), K0 = leg.getWorldPosition(new THREE.Vector3()), F0 = foot.getWorldPosition(new THREE.Vector3());
    const thigh = H.distanceTo(K0), shin = K0.distanceTo(F0);
    const dy = Math.min(thigh * 0.95, H.y - (a.at.y + 0.09));
    const K = H.clone().addScaledVector(f, Math.sqrt(Math.max(0, thigh * thigh - dy * dy))).add(V(0, -dy, 0));
    aim(up, leg, K);
    aim(leg, foot, K.clone().addScaledVector(f, -shin).setY(a.at.y + 0.1));
  }
}
/** On a camp stool: thighs level, shins down. */
function sit(a: Actor, seat = 0.48) {
  const { b, fig } = a; if (!b.Hips) return;
  const hy = b.Hips.getWorldPosition(_v0).y;
  fig.position.y += a.at.y + seat + 0.08 - hy; fig.updateMatrixWorld(true);
  const f = a.fwd();
  for (const [s, k] of [['Left', 1], ['Right', -1]] as const) {
    const up = b[`${s}UpLeg`], leg = b[`${s}Leg`], foot = b[`${s}Foot`]; if (!up || !leg || !foot) continue;
    const H = up.getWorldPosition(new THREE.Vector3()), thigh = H.distanceTo(leg.getWorldPosition(new THREE.Vector3())), shin = leg.getWorldPosition(new THREE.Vector3()).distanceTo(foot.getWorldPosition(new THREE.Vector3()));
    const K = H.clone().addScaledVector(f, thigh).addScaledVector(a.side(), k * 0.12);
    aim(up, leg, K);
    aim(leg, foot, K.clone().add(V(0, -shin, 0)).addScaledVector(f, 0.05));
  }
}
/** Astride a horse: thighs forward and spread, shins down the horse's sides. */
function ride(a: Actor, seatY: number) {
  const { b, fig } = a; if (!b.Hips) return;
  const hy = b.Hips.getWorldPosition(_v0).y;
  fig.position.y += seatY - hy; fig.updateMatrixWorld(true);
  const f = a.fwd();
  for (const [s, k] of [['Left', 1], ['Right', -1]] as const) {
    const up = b[`${s}UpLeg`], leg = b[`${s}Leg`], foot = b[`${s}Foot`]; if (!up || !leg || !foot) continue;
    const H = up.getWorldPosition(new THREE.Vector3());
    const K = H.clone().addScaledVector(f, 0.3).addScaledVector(a.side(), k * 0.32).add(V(0, -0.25, 0));
    aim(up, leg, K);
    aim(leg, foot, K.clone().add(V(0, -0.45, 0)).addScaledVector(a.side(), k * 0.04));
  }
}
/** An arm to a world point, the elbow dropping out to its own side. */
function arm(a: Actor, side: 'Left' | 'Right', to: V3, out = 0.6) {
  const k = side === 'Left' ? 1 : -1;
  const pole = a.side().multiplyScalar(k * out).add(V(0, -1, 0)).addScaledVector(a.fwd(), -0.2);
  reach(a.b[`${side}Arm`], a.b[`${side}ForeArm`], a.b[`${side}Hand`], to, pole);
}
/** Hands folded at the obi. */
function folded(a: Actor, h = 0.98) { arm(a, 'Left', a.L(0.04, h, 0.24)); arm(a, 'Right', a.L(-0.04, h, 0.24)); }

// ── Props ────────────────────────────────────────────────────────────────────────────────────────────────
const M = (col: number, rough = 0.8, metal = 0) => new THREE.MeshStandardNodeMaterial({ color: col, roughness: rough, metalness: metal });
const glow = (col: number, k = 3) => new THREE.MeshStandardNodeMaterial({ color: 0x000000, emissive: col, emissiveIntensity: k, roughness: 1 });
function box(g: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.y = ry; b.castShadow = b.receiveShadow = true; g.add(b); return b;
}
/** A floor andon (Flow's square paper lantern on four legs, ~1.1 m). */
function floorLantern() {
  const g = new THREE.Group();
  const wood = M(0x2a1a10, 0.5);
  for (const [x, z] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]]) box(g, 0.025, 1.1, 0.025, wood, x, 0.55, z);
  const paper = new THREE.MeshStandardNodeMaterial({ color: 0xfff1d6, emissive: 0xffc070, emissiveIntensity: 1.15, roughness: 1, side: THREE.DoubleSide });
  const shade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.42, 0.3), paper); shade.position.y = 0.82; g.add(shade);
  box(g, 0.36, 0.025, 0.36, wood, 0, 1.04, 0); box(g, 0.36, 0.025, 0.36, wood, 0, 0.6, 0);
  return g;
}
function candle() {
  const g = new THREE.Group();
  box(g, 0.08, 0.02, 0.08, M(0x1a1410, 0.4, 0.4), 0, 0.01, 0);
  const s = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.55, 8), M(0x2a1e14, 0.5)); s.position.y = 0.3; g.add(s);
  const c = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 10), M(0xe8dcc0, 0.6)); c.position.y = 0.63; g.add(c);
  const fl = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.05, 8), glow(0xffb040, 8)); fl.position.y = 0.72; g.add(fl);
  return g;
}
/** A pine torch (taimatsu): a pole, the bound head, the flame. */
function torch(len = 1.3) {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, len, 6), M(0x3a2414, 0.8)); p.position.y = len / 2; g.add(p);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.22, 8), M(0x1c140e, 1)); head.position.y = len; g.add(head);
  const fl = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.45, 8), glow(0xff8a2a, 9)); fl.position.y = len + 0.3; g.add(fl);
  const fl2 = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.3, 8), glow(0xffd070, 12)); fl2.position.y = len + 0.22; g.add(fl2);
  g.userData.flame = [fl, fl2];
  return g;
}
/** An iron brazier on legs with a fire in it. */
function brazier() {
  const g = new THREE.Group();
  const iron = M(0x18140f, 0.6, 0.6);
  for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; const l = box(g, 0.04, 1.2, 0.04, iron, Math.cos(a) * 0.18, 0.6, Math.sin(a) * 0.18); l.rotation.z = Math.cos(a) * 0.12; l.rotation.x = -Math.sin(a) * 0.12; }
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.2, 0.3, 12, 1, true), iron); bowl.position.y = 1.25; g.add(bowl);
  for (let k = 0; k < 5; k++) { const f = new THREE.Mesh(new THREE.ConeGeometry(0.12 + (k % 2) * 0.05, 0.5 + (k % 3) * 0.2, 7), glow(k % 2 ? 0xffc050 : 0xff7020, 10)); f.position.set(Math.cos(k * 1.3) * 0.12, 1.55 + (k % 3) * 0.05, Math.sin(k * 1.3) * 0.12); g.add(f); }
  return g;
}
/** A war fan (gunbai/tessen), lacquered red, opened. */
function warFan() {
  const g = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.CircleGeometry(0.22, 18, 0, Math.PI), new THREE.MeshStandardNodeMaterial({ color: 0x9a1a14, roughness: 0.4, side: THREE.DoubleSide }));
  g.add(leaf);
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6), M(0x111111, 0.4)); h.position.y = -0.08; g.add(h);
  return g;
}
/** A tall nobori banner: a pole and a white cloth with a black mon (the Takamine crest, a ring and a bar). */
function banner(h = 5, cloth = 0xe8e2d4) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, h, 6), M(0x2a1a10, 0.7)); pole.position.y = h / 2; g.add(pole);
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256;
  const x = cv.getContext('2d')!; x.fillStyle = '#' + cloth.toString(16).padStart(6, '0'); x.fillRect(0, 0, 64, 256);
  x.strokeStyle = '#141210'; x.lineWidth = 6; x.beginPath(); x.arc(32, 46, 20, 0, Math.PI * 2); x.stroke(); x.fillStyle = '#141210'; x.fillRect(14, 40, 36, 10);
  for (let k = 0; k < 3; k++) x.fillRect(16, 110 + k * 42, 32, 22);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const c = new THREE.Mesh(new THREE.PlaneGeometry(0.6, h * 0.62), new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.95, side: THREE.DoubleSide }));
  c.position.set(0.32, h * 0.6, 0); g.add(c);
  return g;
}
/** Maku: the camp's curtain wall, white cloth with the black mon bands, on posts. */
function maku(len: number, h = 2.2, dark = false) {
  const g = new THREE.Group();
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  const x = cv.getContext('2d')!; x.fillStyle = dark ? '#2a2622' : '#ddd6c6'; x.fillRect(0, 0, 512, 128);
  x.fillStyle = dark ? '#100e0c' : '#1a1614'; x.fillRect(0, 0, 512, 14); x.fillRect(0, 56, 512, 14); x.fillRect(0, 114, 512, 14);
  for (let k = 0; k < 4; k++) { x.strokeStyle = dark ? '#b49a5a' : '#1a1614'; x.lineWidth = 5; x.beginPath(); x.arc(64 + k * 128, 92, 14, 0, Math.PI * 2); x.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(len / 4, 1);
  const c = new THREE.Mesh(new THREE.PlaneGeometry(len, h), new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.95, side: THREE.DoubleSide }));
  c.position.y = h / 2 + 0.2; c.receiveShadow = true; g.add(c);
  for (let k = 0; k <= Math.ceil(len / 3); k++) box(g, 0.08, h + 0.5, 0.08, M(0x2a1a10, 0.7), -len / 2 + k * (len / Math.ceil(len / 3)), (h + 0.5) / 2, 0.06);
  return g;
}
/** The campaign map laid on the floor: washi with the coast, the bay, the roads, inked. */
function campaignMap(w = 1.6, d = 1.0) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 640;
  const x = cv.getContext('2d')!;
  x.fillStyle = '#d9c9a2'; x.fillRect(0, 0, 1024, 640);
  x.fillStyle = 'rgba(110,80,40,0.08)'; for (let i = 0; i < 900; i++) x.fillRect(Math.random() * 1024, Math.random() * 640, 3, 1);
  x.strokeStyle = '#3a2a18'; x.lineWidth = 3;
  x.beginPath(); for (let i = 0; i <= 40; i++) { const u = i / 40; x.lineTo(u * 1024, 380 + Math.sin(u * 9) * 40 + Math.sin(u * 23) * 14); } x.stroke();
  x.fillStyle = 'rgba(70,90,110,0.25)'; x.beginPath(); x.moveTo(0, 640); for (let i = 0; i <= 40; i++) { const u = i / 40; x.lineTo(u * 1024, 380 + Math.sin(u * 9) * 40 + Math.sin(u * 23) * 14); } x.lineTo(1024, 640); x.fill();
  x.lineWidth = 1.5; for (let k = 0; k < 14; k++) { x.beginPath(); x.arc(120 + k * 63, 160 + Math.sin(k) * 60, 18 + (k % 3) * 8, Math.PI, 0); x.stroke(); }
  x.setLineDash([8, 6]); x.beginPath(); x.moveTo(500, 370); x.bezierCurveTo(520, 260, 640, 200, 760, 90); x.stroke(); x.setLineDash([]);
  x.fillStyle = '#2a1a10'; x.font = '28px serif'; x.fillText('大津浦', 470, 330); x.fillText('城', 760, 80);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.92 }));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
  const g = new THREE.Group(); g.add(m);
  // the wooden markers (Flow I02: small turned pieces stood on the map)
  for (const [u, v] of [[-0.25, 0.1], [-0.1, 0.15], [0.05, 0.12], [0.2, 0.2], [0.32, -0.2]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.09, 10), M(0x3a2010, 0.4)); p.position.set(u * w, 0.045, v * d); p.castShadow = true; g.add(p);
  }
  return g;
}
/** Low mounds standing in the bay: the islands in Flow's I01 (dark pine on rock, softened by the sea mist). */
function island(r: number, h: number) {
  const g = new THREE.Group();
  const rock = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), M(0x2c3329, 0.95));
  rock.scale.set(r, h, r * 0.7); g.add(rock);
  for (let k = 0; k < 14; k++) {
    const a = k * 2.4, rr = r * (0.2 + 0.6 * ((k * 0.37) % 1));
    const tree = new THREE.Mesh(new THREE.ConeGeometry(r * 0.12, h * 0.6, 6), M(0x1b241c, 1));
    tree.position.set(Math.cos(a) * rr, h * Math.sqrt(Math.max(0, 1 - (rr / r) ** 2)) + h * 0.2, Math.sin(a) * rr * 0.7); g.add(tree);
  }
  return g;
}

// ── The twins ────────────────────────────────────────────────────────────────────────────────────────────
interface Stage { o: V3; yaw: number; L(x: number, y: number, z: number): V3 }
function stage(o: V3, yaw: number): Stage {
  const zf = V(Math.sin(yaw), 0, Math.cos(yaw)), xf = V(Math.cos(yaw), 0, -Math.sin(yaw));
  return { o, yaw, L: (x, y, z) => o.clone().addScaledVector(xf, x).addScaledVector(zf, z).add(V(0, y, 0)) };
}

export class FlowTwins {
  private actors: Actor[] = [];
  private lights: THREE.PointLight[] = [];
  private key: THREE.DirectionalLight;
  private groups: Record<string, THREE.Group> = {};
  private flames: THREE.Object3D[] = [];
  private bird2: Bird;
  private _clock = 0;
  constructor(private h: TwinHost) {
    this.key = new THREE.DirectionalLight(0xdfe6f0, 0);
    this.bird2 = new Bird(SPECIES.goshawk);
  }
  update(dt: number) {
    this._clock += dt;
    for (const a of this.actors) a.update(dt);
    const k = 0.85 + 0.15 * Math.sin(this._clock * 17) * Math.sin(this._clock * 7.3);
    for (const f of this.flames) f.scale.y = k;
    this.bird2.update(dt);
  }

  private add(o: THREE.Object3D) { this.h.scene.add(o); this.h.keep.push(o); return o; }
  private async actor(url: string, from?: string): Promise<Actor> {
    const file = await loadCast(url, from);
    const fig = cloneSkinned(file.scene);
    const a = new Actor(fig, file.animations);
    fig.visible = false;
    this.add(fig); this.actors.push(a);
    return a;
  }
  /** Every twin actor hidden (each shot shows its own). */
  private hideAll() { if (this.eave) this.eave.visible = true; if (this.smoke) this.smoke.visible = false; if (this.letterProp) this.letterProp.visible = false; for (const a of this.actors) { a.show(false); a.pose = null; } for (const g of Object.values(this.groups)) g.visible = false; this.lightsOff(); this.bird2.group.visible = false; }
  private lightsOff() { for (const l of this.lights) l.intensity = 0; this.key.intensity = 0; }
  private light(i: number, at: V3, col: number, k: number, dist = 8) { const l = this.lights[i]; l.position.copy(at); l.color.setHex(col); l.intensity = k; l.distance = dist; }
  async build() {
    const { h } = this;
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffa050, 0, 8, 1.6); l.castShadow = false; this.lights.push(l); this.add(l); }
    this.add(this.key); this.add(this.key.target);
    this.add(this.bird2.group); this.bird2.group.visible = false;
    const tasks: Promise<unknown>[] = [];
    // the cast (rig builds, clips lent by the old contract models)
    const A = (url: string, from?: string) => this.actor(CHARS + url, from ? CHARS + from : undefined);
    const cast = {
      fatherRobe: A('magistrate-rig.glb', 'carpenter.glb'), brotherRobe: A('magistrate-rig.glb', 'carpenter.glb'),
      fatherArmour: A('daimyo-rig.glb', 'samurai.glb'),
      // Kotarō and the rider in the red daimyo armour (Flow dresses them alike; the rig cast has no Kotarō of his own)
      brother: A('daimyo-rig.glb', 'samurai.glb'), rider: A('daimyo-rig.glb', 'carpenter.glb'),
      // at the gate he stands as a son before his father, not in the samurai model's fighting stance: a civilian idle
      brotherCalm: A('daimyo-rig.glb', 'carpenter.glb'), fatherCalm: A('daimyo-rig.glb', 'carpenter.glb'), guard1: A('tf-ashigaru-rig.glb', 'carpenter.glb'), guard2: A('tf-ashigaru-rig.glb', 'carpenter.glb'),
      guard3: A('tf-ashigaru-rig.glb', 'carpenter.glb'), guard4: A('tf-ashigaru-rig.glb', 'carpenter.glb'),
      monk: A('monk-rig.glb', 'monk.glb'), knight: A('knight-rig.glb', 'knight.glb'), haru: A('samurai_v3.glb', 'samurai.glb'),
      raider1: A('raider-rig.glb', 'raider.glb'), raider2: A('chieftain-rig.glb', 'chieftain.glb'), raider3: A('raider-rig.glb', 'raider.glb'),
    };
    const c = Object.fromEntries(await Promise.all(Object.entries(cast).map(async ([k, p]) => [k, await p.catch((e) => { console.warn('[eraclash3d] twin cast', k, e); return null; })]))) as Record<keyof typeof cast, Actor | null>;
    this.cast = c;
    tasks.push(this.buildRail(), this.buildHall(), this.buildGate(), this.buildBell(), this.buildRoad(), this.buildBeach(), this.buildCamp(), this.buildFleet(), this.buildDeskBack());
    await Promise.all(tasks.map((p) => p.catch((e) => console.warn('[eraclash3d] twin set', e))));
    this.hideAll();
    // the rig runtime (face, soft body, cloth wind) attaches now, before the opening's post.warm, so its wind shaders are
    // in the warm-up and not built mid-beat (a scan stamped 1 s ahead, so the game's own once-a-second scan goes on as before)
    tickCastRigs(h.scene, 0, performance.now() + 1001);
  }
  private cast!: Record<string, Actor | null>;

  // ── Set A: the keep's balcony on the east cliff, the bay to the WSW, a copy of the keep beside it ──────────
  private rail!: Stage;
  private eave: THREE.Object3D | null = null;
  private smoke: THREE.Group | null = null;
  private async buildRail() {
    const { h } = this;
    const bx = 78, bz = -525, base = h.heightAt(bx, bz);
    const S = this.rail = stage(V(bx, base + 3.2, bz), -1.81);   // local +z: out over the bay (WSW)
    const g = new THREE.Group(); g.position.copy(S.o); g.rotation.y = S.yaw; this.groups.rail = g; this.add(g);
    const wood = triplanarMaterial('japanese_wooden_wall', { metresPerTile: 1.6, tint: 0x9a8676 });
    const dark = M(0x2b1f17, 0.7);
    box(g, 7, 0.14, 3.2, dark, 0, -0.07, 0.2);                       // deck
    box(g, 7, 0.12, 0.14, wood, 0, 1.0, 1.6);                        // the rail out over the bay
    box(g, 7, 0.06, 0.08, wood, 0, 0.55, 1.6);
    for (let x = -3.5; x <= 3.5; x += 1.4) box(g, 0.14, 1.06, 0.14, wood, x, 0.53, 1.6);
    box(g, 0.12, 1.0, 3.2, wood, -3.5, 1.0, 0.2); box(g, 0.14, 0.12, 3.2, wood, -3.5, 1.0, 0.2);   // the side rail (I01a's diagonal)
    for (const z of [-0.8, 0.4, 1.6]) box(g, 0.16, 1.1, 0.16, wood, -3.5, 0.55, z);
    // the tower's wall behind the deck: dark boarding between posts, an eave over it (I07a)
    box(g, 7, 3.4, 0.18, dark, 0, 1.7, -1.45);
    for (let x = -3.4; x <= 3.4; x += 1.7) box(g, 0.2, 3.4, 0.22, wood, x, 1.7, -1.35);
    const roofMat = M(0x2c3036, 0.55);
    const eave = box(g, 7.6, 0.16, 1.5, roofMat, 0, 3.55, -0.75); eave.rotation.x = 0.22; this.eave = eave;
    for (const [x, z] of [[-3.5, 1.6], [3.5, 1.6], [-3.5, -1.3], [3.5, -1.3]]) box(g, 0.3, 30, 0.3, dark, x, -15, z);   // posts down the cliff
    // the keep (the world's own, copied and set on the cliff to the SW, scaled to Flow's)
    const keep = this.h.scene.getObjectByName('castle');
    if (keep) {
      const k = keep.clone(true); k.scale.setScalar(0.42);
      const kp = S.L(-26, 0, 32); kp.y = h.heightAt(kp.x, kp.z) - 2;
      k.position.copy(kp); k.rotation.y = S.yaw + 0.6; k.name = 'twin-keep';
      this.add(k); this.groups.keep = k as THREE.Group;
    }
    // the islands in the bay (Flow I01: two low pine islands, more beyond, the mist between)
    const isl = new THREE.Group(); this.groups.islands = isl; this.add(isl);
    for (const [x, z, r, hh] of [[-60, 380, 70, 26], [40, 520, 90, 30], [-180, 560, 120, 40], [150, 700, 160, 55], [-20, 900, 200, 70]] as const) {
      const p = S.L(x, 0, z); const i = island(r, hh); i.position.set(p.x, SEA_Y - 1, p.z); i.rotation.y = x * 0.01; isl.add(i);
    }
    // the smoke rising from the burnt shore (I07): soft dark columns leaning with the wind, out along the coast
    const sm = new THREE.Group(); this.smoke = sm; this.add(sm);
    const smokeMat = new THREE.MeshStandardNodeMaterial({ color: 0x3a3a3c, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false });
    for (const [x, z, hh] of [[-150, 260, 90], [-110, 300, 70], [-190, 330, 110], [-60, 340, 60]] as const) {
      const col = new THREE.Group(); const p = S.L(x, 0, z); col.position.set(p.x, SEA_Y + 1, p.z); sm.add(col);
      for (let k = 0; k < 6; k++) { const c = new THREE.Mesh(new THREE.SphereGeometry(6 + k * 2.2, 10, 8), smokeMat); c.position.set(k * k * 0.9, k * hh / 6, 0); c.scale.set(1, 1.6, 1); col.add(c); }
      const fire = new THREE.Mesh(new THREE.SphereGeometry(2.4, 8, 6), glow(0xff6a20, 6)); col.add(fire);
    }
    // roofs below the rail (I07v / I13v: tile roofs of the bailey under her)
    const roofs = new THREE.Group(); g.add(roofs);
    for (const [x, z, w] of [[-6, 7, 9], [5, 9, 12], [-2, 15, 10]] as const) { const r = box(roofs, w, 0.5, 5, roofMat, x, -4.5, z); r.rotation.x = 0.35; }
  }

  // ── Set B: the hall under the map (her voice; the family at the map), lit by andon and candles ─────────────
  private hall!: Stage;
  private hallLamps: THREE.Group[] = [];
  private async buildHall() {
    const S = this.hall = stage(V(-330, -90, 330), 0);
    const g = new THREE.Group(); g.position.copy(S.o); this.groups.hall = g; this.add(g);
    const tatami = M(0x8a7a52, 0.95), heri = M(0x1c1a16, 0.9);
    box(g, 9, 0.06, 9, tatami, 0, -0.03, 0);
    for (let x = -4.5; x <= 4.5; x += 1.8) box(g, 0.05, 0.062, 9, heri, x, -0.02, 0);
    for (let z = -4.5; z <= 4.5; z += 0.9) box(g, 9, 0.062, 0.04, heri, 0, -0.025, z);
    const wood = triplanarMaterial('japanese_wooden_wall', { metresPerTile: 1.4, tint: 0x6e5a48 });
    const post = M(0x1a1009, 0.55);
    const shoji = sheetMaterial('shoji_lattice', [2, 1]); shoji.side = THREE.DoubleSide;
    // back wall (-z): dark wood panels between posts, a scroll; left (-x) shoji; right (+x) wood + shoji; front open
    for (const [x, z, ry, len, paper] of [[0, -4.4, 0, 9, false], [-4.4, 0, Math.PI / 2, 9, true], [4.4, 0, Math.PI / 2, 9, false]] as const) {
      const w = new THREE.Group(); w.position.set(x, 0, z); w.rotation.y = ry; g.add(w);
      box(w, len, 2.6, 0.06, paper ? shoji : wood, 0, 1.3, 0);
      for (let k = -len / 2; k <= len / 2 + 0.01; k += 1.8) box(w, 0.14, 2.6, 0.14, post, k, 1.3, 0.06);
      box(w, len, 0.12, 0.14, post, 0, 1.95, 0.08);
    }
    // a strip of shoji on the right wall (the voice shots' bright paper at the frame edge)
    const sj = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.3), shoji); sj.position.set(4.3, 1.15, -2.4); sj.rotation.y = -Math.PI / 2; g.add(sj);
    // a hanging scroll on the back wall
    const scroll = box(g, 0.55, 1.5, 0.02, M(0x6a6048, 0.95), -1.2, 1.45, -4.33); void scroll;
    box(g, 9.2, 0.2, 9.2, M(0x1a120c, 0.8), 0, 2.7, 0);   // ceiling
    // the floor lanterns (moved per shot to where Flow has them) and candles
    for (let i = 0; i < 2; i++) { const l = floorLantern(); g.add(l); this.hallLamps.push(l); }
    const cands = new THREE.Group(); g.add(cands); this.groups.candles = cands;
    for (const [x, z] of [[-1.3, -0.6], [0.9, -1.0], [1.6, 0.3]]) { const c = candle(); c.position.set(x, 0, z); cands.add(c); this.flames.push(c.children[3]); }
    const map = campaignMap(1.7, 1.05); map.position.set(0, 0.005, 0.25); cands.add(map);
  }

  // ── Set C: the otemon on the castle road (the gate, morning) ────────────────────────────────────────────
  private gate!: Stage;
  private horses: THREE.Object3D[] = [];
  private async buildGate() {
    const z = OTSU.otemonZ, x = roadX(z);
    // looking up the road at the gate from the town side (the gate behind, its yard in front)
    const S = this.gate = stage(V(x, this.h.heightAt(x, z - 14), z - 14), 0);
    const g = new THREE.Group(); this.groups.gate = g; this.add(g);
    const file = await loadGLB('/games/era-clash/3d/assets/props/horse.glb');
    for (let i = 0; i < 4; i++) {
      const hs = file.scene.clone(true);
      hs.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; const mt = (m.material as THREE.MeshStandardMaterial).clone(); mt.color?.setHex(0x3a2a22); m.material = mt; } });
      const bb = new THREE.Box3().setFromObject(hs); const s = 2.15 / Math.max(0.01, bb.max.y - bb.min.y);
      hs.scale.setScalar(s); hs.position.y = -bb.min.y * s;
      const holder = new THREE.Group(); holder.add(hs); g.add(holder); this.horses.push(holder);
    }
    const fan = warFan(); g.add(fan); this.groups.fan = fan;
    for (let i = 0; i < 6; i++) { const b = banner(4.2, 0x7a1612); g.add(b); }
    void S;
  }

  // ── The writing room's back wall as Flow has it (I08/I09): dark wood panels between posts in front of the
  //    opening's pale shoji, so the lamp is the one bright thing in frame (the opening's room itself is untouched)
  private async buildDeskBack() {
    const g = new THREE.Group(); g.position.copy(this.h.room.position); this.groups.deskBack = g; this.add(g);
    const panel = M(0x22150c, 0.6), post = M(0x150c07, 0.5);
    box(g, 3.5, 2.2, 0.03, panel, 0, 1.1, -1.74);
    for (const x of [-1.2, 0, 1.2]) box(g, 0.1, 2.2, 0.1, post, x, 1.1, -1.7);
    box(g, 3.5, 0.08, 0.08, post, 0, 1.85, -1.7); box(g, 3.5, 0.06, 0.08, post, 0, 0.04, -1.7);
    // a hanging scroll on the panel to the lamp side (Flow: the tokonoma's dark scroll behind her)
    box(g, 0.42, 1.05, 0.015, M(0x3b3328, 0.9), 0.62, 1.25, -1.72);
  }

  // ── Set D: a bell house on the harbour cliff (night, the seam's light over the water) ───────────────────
  private bellS!: Stage;
  private async buildBell() {
    const bx = 61, bz = -452;
    const S = this.bellS = stage(V(bx, this.h.heightAt(bx, bz) + 0.2, bz), -1.65);   // local +z: out over the harbour (W)
    const g = new THREE.Group(); g.position.copy(S.o); g.rotation.y = S.yaw; this.groups.bell = g; this.add(g);
    const dark = M(0x2a1d14, 0.7), stone = M(0x5c5852, 0.9);
    box(g, 5, 0.5, 5, stone, 0, 0.25, 0);
    for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) box(g, 0.32, 4.6, 0.32, dark, x, 2.8, z);
    box(g, 5, 0.3, 0.36, dark, 0, 4.9, -2); box(g, 5, 0.3, 0.36, dark, 0, 4.9, 2); box(g, 0.36, 0.3, 5, dark, -2, 4.9, 0); box(g, 0.36, 0.3, 5, dark, 2, 4.9, 0);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 4.6, 1.8, 4), M(0x3a3226, 0.95)); roof.rotation.y = Math.PI / 4; roof.position.y = 5.9; g.add(roof);
    const bell = await flowModel('temple_bell').catch(() => null);
    if (bell) {
      const b = bell.getObjectByName('bell'); const s = bell.getObjectByName('striker');
      const out = new THREE.Group(); g.add(out);
      if (b) { b.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(b); const k = 1.7 / Math.max(0.01, bb.max.y - bb.min.y); const c = bb.getCenter(new THREE.Vector3()); b.removeFromParent(); b.position.sub(c).multiplyScalar(1); const w = new THREE.Group(); w.add(b); w.scale.setScalar(k); w.position.set(0, 3.6, 0); out.add(w); }
      if (s) { s.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(s); const c = bb.getCenter(new THREE.Vector3()); s.removeFromParent(); s.position.sub(c); const w = new THREE.Group(); w.add(s); const len = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z, 0.01); w.scale.setScalar(2.2 / len); w.position.set(-1.7, 3.5, 0); out.add(w); this.groups.striker = w; }
    } else {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 1.7, 16), M(0x3a3a30, 0.5, 0.6)); b.position.y = 3.6; g.add(b);
    }
    const br = brazier(); br.position.set(-2.9, 0.5, 1.5); g.add(br); br.children.slice(4).forEach((f) => this.flames.push(f));
    // the seam: a thin bright tear of light standing over the harbour mouth
    const seamMat = new THREE.MeshStandardNodeMaterial({ color: 0x000000, emissive: 0xcfe6ff, emissiveIntensity: 6, roughness: 1, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    const seam = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 90), seamMat); const sp = S.L(30, 40, 420); seam.position.copy(sp); seam.rotation.y = S.yaw; seam.rotation.z = 0.08;
    this.add(seam); this.groups.seam = seam as unknown as THREE.Group;
  }

  // ── Set E: the castle road at night (Kotarō leads the watch down from the keep) ─────────────────────────
  private roadS!: { cam: V3; at: V3; dir: V3 };
  private async buildRoad() {
    const pts = castleRoadPoints();
    // a stretch ~150 m short of the keep, looking back up the road at it
    const C = V(62, 46, 400);
    let best = 0, bd = Infinity;
    pts.forEach((p, i) => { const d = Math.abs(Math.hypot(p.x - C.x, p.z - C.z) - 120); if (d < bd) { bd = d; best = i; } });
    const p0 = pts[Math.max(0, best - 6)], p1 = pts[Math.min(pts.length - 1, best + 2)];
    const at = V(p1.x, this.h.heightAt(p1.x, p1.z), p1.z), cam = V(p0.x, this.h.heightAt(p0.x, p0.z), p0.z);
    this.roadS = { cam, at, dir: at.clone().sub(cam).setY(0).normalize() };
    const g = new THREE.Group(); this.groups.road = g; this.add(g);
    for (let i = 0; i < 6; i++) { const t = torch(1.35); g.add(t); this.flames.push(...(t.userData.flame as THREE.Object3D[])); }
  }

  // ── Set F: the shingle beach west of the harbour, night: the raiders' ships, the surf ───────────────────
  private beachS!: Stage;
  private async buildBeach() {
    // find the waterline near x -135: walk south till the ground falls under the sea
    const x = -135; let z = -440;
    while (z > -560 && this.h.heightAt(x, z) > SEA_Y + 0.15) z -= 1;
    const S = this.beachS = stage(V(x, SEA_Y, z), Math.PI / 2);   // local +z: east along the shore; local -x... (sea is south)
    const g = new THREE.Group(); this.groups.beach = g; this.add(g);
    for (let i = 0; i < 3; i++) {
      const ship = await flowModel('longship').catch(() => null); if (!ship) break;
      const bb = new THREE.Box3().setFromObject(ship); const len = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z); ship.scale.setScalar(22 / Math.max(1, len));
      const p = S.L(24 + i * 14, 0, 46 + i * 30); ship.position.set(p.x, SEA_Y - 0.3, p.z); ship.rotation.y = S.yaw - 0.4 + i * 0.3; g.add(ship);
    }
    for (let i = 0; i < 6; i++) { const t = torch(1.4); const p = S.L(-3 - (i % 3) * 2, 0, 16 + i * 6); t.position.set(p.x, Math.max(SEA_Y, this.h.heightAt(p.x, p.z)), p.z); g.add(t); this.flames.push(...(t.userData.flame as THREE.Object3D[])); }
    const fan = warFan(); fan.rotation.x = -Math.PI / 2 + 0.2; g.add(fan); this.groups.beachFan = fan as unknown as THREE.Group;
  }

  // ── Set G: the war camp, its own overcast sky (a cyclorama) ─────────────────────────────────────────────
  private campS!: Stage;
  private letterProp: THREE.Mesh | null = null;
  private async buildCamp() {
    const S = this.campS = stage(V(-420, -140, 300), 0);
    const g = new THREE.Group(); g.position.copy(S.o); this.groups.camp = g; this.add(g);
    // the sky: a bright grey-white dome, brighter at the horizon (morning haze)
    const cv = document.createElement('canvas'); cv.width = 8; cv.height = 256;
    const x = cv.getContext('2d')!; const gr = x.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#9aa3ab'); gr.addColorStop(0.55, '#d8dcdc'); gr.addColorStop(1, '#c9c6bc'); x.fillStyle = gr; x.fillRect(0, 0, 8, 256);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(120, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2 + 0.1), new THREE.MeshBasicNodeMaterial({ map: t, side: THREE.BackSide, fog: false }));
    g.add(sky);
    box(g, 240, 0.1, 240, M(0x6e6658, 1), 0, -0.05, 0);   // trodden ground
    // I11: tents left, banners behind, the camp beyond; I12: the command enclosure (dark maku, the opening to the beach)
    const tentMat = M(0xcfc8b6, 0.95);
    for (const [px, pz, ry] of [[-6, 2, 0.3], [-9, -6, 0.1], [8, -14, -0.2], [-16, -18, 0.4]] as const) {
      const tent = new THREE.Mesh(new THREE.ConeGeometry(3, 3.2, 4), tentMat); tent.scale.set(1.3, 1, 1); tent.position.set(px, 1.6, pz); tent.rotation.y = ry + Math.PI / 4; tent.castShadow = tent.receiveShadow = true; g.add(tent);
    }
    for (let i = 0; i < 9; i++) { const b = banner(6.5); b.position.set(-4 + i * 3.2, 0, -10 - (i % 3) * 5); b.rotation.y = 0.2; g.add(b); }
    for (const [px, pz, ry, len] of [[0, -8, 0, 14], [-7, -1, Math.PI / 2, 14], [7, -1, Math.PI / 2, 14]] as const) { const m = maku(len); m.position.set(px, 0, pz); m.rotation.y = ry; g.add(m); }
    // the enclosure for I12, a few metres off: dark curtains, a lantern on a chest
    const enc = new THREE.Group(); enc.position.set(30, 0, 0); g.add(enc); this.groups.enclosure = enc;
    for (const [px, pz, ry, len] of [[-4, 0, Math.PI / 2, 8], [4, 0, Math.PI / 2, 8], [-3, -4, 0, 2.6], [3, -4, 0, 2.6]] as const) { const m = maku(len, 3.2, true); m.position.set(px, 0, pz); m.rotation.y = ry; enc.add(m); }
    const awn = box(enc, 8.4, 0.08, 8.4, M(0x2a2420, 0.95), 0, 3.6, 0); awn.castShadow = false;
    box(enc, 0.6, 0.5, 0.45, M(0x2a1a10, 0.6), 2.2, 0.25, -1.8);
    const lan = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.22), glow(0xffb050, 4)); lan.position.set(2.2, 0.68, -1.8); enc.add(lan);
    const lan2 = lan.clone(); lan2.position.set(-2.6, 0.68, -2.6); enc.add(lan2);
    box(enc, 0.5, 0.42, 0.42, M(0x2a1a10, 0.6), -2.6, 0.21, -2.6);
    // the beach beyond the opening (pale sand, the misty sea)
    box(enc, 60, 0.02, 40, M(0xb3aa94, 1), 0, 0.01, -26);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(400, 200), new THREE.MeshStandardNodeMaterial({ color: 0x9aa6ac, roughness: 0.2 })); sea.rotation.x = -Math.PI / 2; sea.position.set(0, 0.02, -146); enc.add(sea);
    box(enc, 0.5, 0.5, 0.5, M(0x3a2a1a, 0.8), -1.2, 0.25, 1.2);   // the camp stool
    // Sayo's letter in the daimyo's hand (I11)
    const lt = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.2), new THREE.MeshStandardNodeMaterial({ color: 0xeee6d2, roughness: 0.9, side: THREE.DoubleSide }));
    this.letterProp = lt; this.add(lt); lt.visible = false;
  }

  // ── Set H: the fleet in the fog round the tenma (the last shot) ─────────────────────────────────────────
  private fleet: THREE.Object3D[] = [];
  private async buildFleet() {
    for (let i = 0; i < 3; i++) {
      const ship = await flowModel('longship').catch(() => null); if (!ship) break;
      const bb = new THREE.Box3().setFromObject(ship); const len = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z); ship.scale.setScalar(20 / Math.max(1, len));
      this.add(ship); ship.visible = false; this.fleet.push(ship);
    }
  }

  // ── The beats ────────────────────────────────────────────────────────────────────────────────────────────
  /** The thirteen Flow beats, two shots each (I07: three), timed as the Flow edit cuts them (2.5 s | 5.5 s of 8 s). */
  beats(ids: string[]): TwinBeat[] {
    const V0 = 2.5 / 8, A0 = 5.5 / 8;
    const B = (i: number, voice: TwinShot, ...action: TwinShot[]): TwinBeat => ({ line: ids[i], shots: [{ ...voice, share: V0 }, ...action] });
    return [
      B(0, this.railVoice({ hour: 19.55, mist: 0.55, raid: 0, u: 0.46, v: 0.2, dir: 0, yaw: 0.35 }), { ...this.i01a(), share: A0 }),
      B(1, this.hallVoice({ u: 0.53, v: 0.24, lamps: [[0.08, 0.42]] }), { ...this.i02a(), share: A0 }),
      B(2, this.hallVoice({ u: 0.5, v: 0.26, lamps: [[0.07, 0.42]] }), { ...this.i03a(), share: A0 }),
      B(3, this.hallVoice({ u: 0.57, v: 0.22, lamps: [[0.93, 0.42]] }), { ...this.i04a(), share: A0 }),
      B(4, this.hallVoice({ u: 0.4, v: 0.3, lamps: [[0.08, 0.6]] }), { ...this.i05a(), share: A0 }),
      B(5, this.hallVoice({ u: 0.56, v: 0.28, lamps: [[0.95, 0.42]] }), { ...this.i06a(), share: A0 }),
      B(6, this.railVoice({ hour: 5.6, mist: 0.7, raid: 0.4, u: 0.48, v: 0.24, dir: 0.5, yaw: 0 }), ...this.i07a()),
      B(7, this.deskVoice({ lampRight: true }), { ...this.i08a(), share: A0 }),
      B(8, this.deskVoice({ lampRight: false }), { ...this.i09a(), share: A0 }),
      B(9, this.railVoice({ hour: 4.92, mist: 0.3, raid: 1, u: 0.6, v: 0.26, dir: -0.6, yaw: 0.5 }), { ...this.i10a(), share: A0 }),
      B(10, this.hallVoice({ u: 0.55, v: 0.27, lamps: [[0.03, 0.34]] }), { ...this.i11a(), share: A0 }),
      B(11, this.hallVoice({ u: 0.58, v: 0.24, lamps: [[0.06, 0.42]] }), { ...this.i12a(), share: A0 }),
      B(12, this.railVoice({ hour: 5.4, mist: 1.1, raid: 0, u: 0.47, v: 0.24, dir: 0.25, yaw: 0 }), { ...this.i13a(), share: A0 }),
    ];
  }

  /** Common entry: everything twin hidden, then this shot's set and light. */
  // (Flow's night is a blue, moonlit day-for-night: the night shots use the game's pre-dawn twilight hour, 4.92 h, which
  //  reads like it; a true 22-23 h is near black)
  private begin(o: { room?: boolean; hour?: number; mist?: number; raid?: number; focus?: V3; show?: string[] }) {
    const h = this.h;
    this.hideAll(); h.crew(false); for (const s of this.fleet) s.visible = false;
    h.bird.group.visible = false;
    if (o.hour !== undefined) h.hour(o.hour);
    h.setLights(!!o.room);
    h.look.setMist(o.mist ?? 0); h.look.setRaid(o.raid ?? 0);
    if (o.focus) h.focus(o.focus);
    for (const n of o.show ?? []) if (this.groups[n]) this.groups[n].visible = true;
  }

  // Flow's voice shots are on a long lens (~20 deg) about a metre from her: face and shoulders, the obi at the frame foot
  private static VOICE_FOV = 20;
  private static VOICE_D = 1.2;

  // ---- Sayo's voice at the rail: MCU, her back to the rail, the bay (or the keep) behind her ----
  private railVoice(o: { hour: number; mist: number; raid: number; u: number; v: number; dir: number; yaw: number }): TwinShot {
    const S = this.rail, fov = FlowTwins.VOICE_FOV;
    const feet = S.L(0.3, 0, 0.9);
    const view = V(Math.sin(S.yaw + o.dir), 0, Math.cos(S.yaw + o.dir));
    let cam = V(0, 0, 0), look = V(0, 0, 0);
    const setup = () => {
      const head = feet.clone().add(V(0, this.h.sayoEye(), 0));
      cam = head.clone().addScaledVector(view, -FlowTwins.VOICE_D).add(V(0, -0.04, 0));
      look = lookFor(cam, head.clone().add(V(0, 0.06, 0)), fov, o.u, o.v);
    };
    setup();
    return {
      share: 1, fov,
      enter: () => {
        this.begin({ hour: o.hour, mist: o.mist, raid: o.raid, focus: feet, show: ['rail', 'keep', 'islands'] });
        setup();
        this.h.placeSayo('rail', feet, Math.atan2(cam.x - feet.x, cam.z - feet.z) + o.yaw);
      },
      cam: (t, out) => out.copy(cam).addScaledVector(view, 0.05 * t),
      look: (_t, out) => out.copy(look),
    };
  }

  // ---- Sayo's voice in the hall: MCU, kneeling, a floor lantern where Flow's stands ----
  private hallVoice(o: { u: number; v: number; lamps: [number, number][] }): TwinShot {
    const S = this.hall, fov = FlowTwins.VOICE_FOV;
    const feet = S.L(0, 0, -1.2);
    let cam = V(0, 0, 0), look = V(0, 0, 0);
    const setup = () => {
      const head = feet.clone().add(V(0, KNEEL_EYE, 0));
      cam = S.L(0.12, KNEEL_EYE + 0.02, -1.2 + FlowTwins.VOICE_D);
      look = lookFor(cam, head.clone().add(V(0, 0.05, 0)), fov, o.u, o.v);
    };
    setup();
    return {
      share: 1, fov,
      enter: () => {
        this.begin({ room: true, show: ['hall'] });
        setup();
        const fr = new Frame(cam, look, fov);
        this.hallLamps.forEach((l, i) => {
          const L = o.lamps[i]; l.visible = !!L; if (!L) return;
          // the lantern's shade at (u, v), ~1.3 m behind her: its legs to the floor below that point
          const p = fr.at3(L[0], L[1], FlowTwins.VOICE_D + 1.3); l.position.set(p.x - S.o.x, Math.max(0, p.y - S.o.y - 0.82), p.z - S.o.z);
          this.light(i, p, 0xffb468, 1.6, 5);
        });
        this.light(2, cam.clone().add(V(0.4, 0.3, 0)), 0xffc890, 0.35, 3);   // the lantern's glow back off the paper onto her face
        this.light(3, S.L(0, 1.6, -3.2), 0xd09060, 0.8, 6);                      // warm on the wood behind her
        this.h.placeSayo('kneel', feet, Math.atan2(cam.x - feet.x, cam.z - feet.z));
      },
      cam: (t, out) => out.copy(cam).lerp(feet, 0.02 * t),
      look: (_t, out) => out.copy(look),
    };
  }

  // ---- Sayo's voice at her desk (I08 lamp right, I09 lamp left) ----
  private deskVoice(o: { lampRight: boolean }): TwinShot {
    const R = this.h.room, rp = () => R.position;
    let cam = V(0, 0, 0), look = V(0, 0, 0);
    return {
      share: 1, fov: 30,
      enter: () => {
        this.begin({ room: true, show: ['deskBack'] }); this.h.lamp.intensity = 1.2;
        const p = rp();
        // the desk room: she kneels behind the desk facing +z; the camera in front, a little to one side
        cam = p.clone().add(V(o.lampRight ? 0.3 : -0.3, 0.95, 1.6));
        const head = p.clone().add(V(0.02, 0.86, -0.3));
        look = lookFor(cam, head, 30, o.lampRight ? 0.36 : 0.64, 0.3);
        if (this.h.andon) this.h.andon.position.set(o.lampRight ? 0.9 : -0.9, 0.5, -0.6);
        this.h.lamp.position.set(o.lampRight ? 0.9 : -0.9, 0.55, -0.6);
        this.h.placeSayo('desk', p.clone().add(V(0.02, 0, -0.3)), 0.18);
        this.h.writeAt(0.5);
      },
      cam: (t, out) => out.copy(cam).lerp(rp().clone().add(V(0, 0.9, -0.3)), 0.03 * t),
      look: (_t, out) => out.copy(look),
    };
  }

  // ---- I01 action: high over her shoulder; the keep to the left, the bay beyond, Sayo at the rail on the right ----
  private i01a(): TwinShot {
    const S = this.rail, feet = S.L(-1.6, 0, 1.15);
    const cam0 = S.L(0.5, 2.05, -0.95), cam1 = S.L(0.4, 2.02, -0.8);
    let look = V(0, 0, 0);
    return {
      share: 1, fov: 34,
      enter: () => {
        this.begin({ hour: 19.55, mist: 0.45, raid: 0.15, focus: feet, show: ['rail', 'keep', 'islands'] });
        if (this.eave) this.eave.visible = false;
        look = lookFor(cam0, feet.clone().add(V(0, this.h.sayoEye() + 0.05, 0)), 34, 0.7, 0.3);
        this.h.placeSayo('railHands', feet, S.yaw - 0.5);
      },
      cam: path(cam0, cam1), look: (_t, o) => o.copy(look),
    };
  }

  // ---- I02 action: father, brother and Sayo at the campaign map, candles (from a kneeling eye line) ----
  private i02a(): TwinShot {
    const S = this.hall;
    const cam = S.L(0.4, 0.95, 2.7), at = S.L(0.15, 0.45, 0);
    const fr = new Frame(cam, at, 38);
    return {
      share: 1, fov: 38,
      enter: () => {
        this.begin({ room: true, show: ['hall', 'candles'] });
        this.hallLamps.forEach((l, i) => { l.visible = i === 0; });
        this.hallLamps[0].position.set(2.2, 0, -1.8);
        const { fatherRobe: f, brotherRobe: b } = this.cast;
        const floorY = S.o.y;
        const pf = fr.floor(0.3, 0.74, floorY), pb = fr.floor(0.56, 0.6, floorY), ps = fr.floor(0.74, 0.82, floorY);
        const mapC = S.L(0.1, 0, 0.35);
        const face = (p: V3) => Math.atan2(mapC.x - p.x, mapC.z - p.z);
        if (f) { f.show(true).place(pf, face(pf) + 0.5); f.play('idle'); f.pose = (a) => { kneel(a); arm(a, 'Left', a.L(0.14, 0.45, 0.32)); arm(a, 'Right', a.L(-0.14, 0.45, 0.32)); }; }
        if (b) { b.show(true).place(pb, face(pb)); b.play('idle'); b.pose = (a) => { kneel(a); arm(a, 'Left', a.L(0.14, 0.45, 0.32)); arm(a, 'Right', a.L(-0.14, 0.45, 0.32)); }; }
        this.h.placeSayo('kneel', ps, face(ps) + 0.3);
        this.light(0, S.L(-1.3, 0.75, -0.6), 0xffa858, 1.3, 4.5); this.light(1, S.L(1.6, 0.75, 0.3), 0xffa858, 1.2, 4.5);
        this.light(2, S.L(2.2, 0.85, -1.8), 0xffb468, 1.4, 6); this.light(3, S.L(0.9, 0.75, -1.0), 0xffa858, 1.0, 4);
      },
      cam: path(cam, cam.clone().lerp(at, 0.05)), look: still(at),
    };
  }

  // ---- I03 action: before the otemon; the father hands Kotarō the war fan, Sayo bows; riders and the column ----
  private i03a(): TwinShot {
    const S = this.gate;
    const gz = OTSU.otemonZ, gx = roadX(gz);
    const gateP = V(gx, this.h.heightAt(gx, gz), gz);
    // the road corridor 4 m east of the gate axis is the one clear line through the town to the gate (raycast-checked)
    const cam = gateP.clone().add(V(4, 0, -22)); cam.y = this.h.heightAt(cam.x, cam.z) + 1.7;
    const at = gateP.clone().add(V(1.2, 2.4, -2));
    const fr = new Frame(cam, at, 34);
    const gy = (p: V3) => { p.y = this.h.heightAt(p.x, p.z); return p; };
    return {
      share: 1, fov: 34,
      enter: () => {
        this.begin({ hour: 6.9, mist: 0.6, raid: 0, focus: gateP, show: ['gate'] });   // Flow: early, the yard in the walls' shade, a cool haze
        const c = this.cast;
        // Flow I03: the three are close, waist-up to knees in frame (5–6 m), the father left, Kotarō centre, Sayo right
        const pF = gy(fr.at3(0.3, 0.62, 6.2)), pK = gy(fr.at3(0.47, 0.62, 6.0)), pS = gy(fr.at3(0.68, 0.64, 5.4));
        if (c.fatherCalm) { const a = c.fatherCalm; a.show(true).place(pF, Math.atan2(pK.x - pF.x, pK.z - pF.z)); a.play('idle'); a.pose = (x) => stand(x); }
        if (c.brotherCalm) { const a = c.brotherCalm; a.show(true).place(pK, Math.atan2(pF.x - pK.x, pF.z - pK.z)); a.play('idle'); a.pose = (x) => stand(x); }
        this.h.placeSayo('bow', pS, Math.atan2(pK.x - pS.x, pK.z - pS.z));
        const fan = this.groups.fan; fan.visible = true; fan.position.copy(pK.clone().lerp(pF, 0.5).add(V(0, 1.2, 0))); fan.rotation.y = fr.faceCam(fan.position);
        // the horses and the rider, the column of ashigaru before the gate
        this.horses.forEach((hs, i) => { const p = gy(fr.at3([0.06, 0.4, 0.16, 0.56][i], 0.62, [9, 11, 14, 16][i])); hs.position.copy(p); hs.rotation.y = [0.2, -1.5, 0.1, -1.4][i]; hs.visible = true; });
        if (c.rider) { const r = c.rider; const hp = this.horses[1].position; r.show(true).place(hp.clone(), -1.5 + Math.PI / 2); r.play('idle'); r.pose = (x) => ride(x, hp.y + 1.55); }
        ['guard1', 'guard2', 'guard3', 'guard4'].forEach((k, i) => { const a = c[k]; if (!a) return; const p = gy(fr.at3(0.1 + i * 0.08, 0.6, 12 + i * 1.2)); a.show(true).place(p, fr.faceCam(p) + 0.6); a.play('idle'); a.pose = null; });
        const bn = this.groups.gate.children.filter((o) => !this.horses.includes(o) && o !== this.groups.fan);
        bn.forEach((b, i) => { const p = gy(fr.at3(0.08 + i * 0.12, 0.5, 18)); b.position.copy(p); b.visible = true; });
        this.key.position.copy(gateP).add(V(-40, 60, -30)); this.key.target.position.copy(gateP); this.key.intensity = 0.6;
      },
      cam: path(cam, cam.clone().lerp(at, 0.04)), look: still(at),
    };
  }

  // ---- I04 action: inside the bell house: the bell to the left, the monk at the striker, the brazier, the harbour below ----
  private i04a(): TwinShot {
    const S = this.bellS;
    const cam = S.L(1.2, 2.3, -3.6), at = S.L(-0.9, 2.5, 2.2);
    return {
      share: 1, fov: 44,
      enter: () => {
        this.begin({ hour: 4.92, mist: 0.35, raid: 0.6, focus: S.o, show: ['bell', 'seam'] });
        const m = this.cast.monk;
        const p = S.L(-2.5, 0.5, 0.3);
        if (m) { m.show(true).place(p, S.yaw + Math.PI / 2); m.play('idle'); const st = () => S.L(-1.1, 3.35, 0.05); m.pose = (x) => { arm(x, 'Left', st()); arm(x, 'Right', st().add(V(0, -0.18, 0))); }; }
        this.light(0, S.L(-2.9, 2.2, 1.5), 0xff8a30, 4, 9);
      },
      cam: path(cam, cam.clone().lerp(at, 0.05)), look: still(at),
      tick: (t) => { const s = this.groups.striker; if (s) s.rotation.z = Math.sin(t * Math.PI * 2) * 0.25; },
    };
  }

  // ---- I05 action: Kotarō leads the torch-bearing watch down the castle road at night, the keep up to the left ----
  private i05a(): TwinShot {
    const R = this.roadS;
    const right = V(-R.dir.z, 0, R.dir.x);
    const cam = R.cam.clone().add(V(0, 1.3, 0)), at = R.at.clone().add(V(0, 5, 0)).addScaledVector(R.dir, 24).addScaledVector(right, -9);
    const fr = new Frame(cam, at, 42);
    return {
      share: 1, fov: 42,
      enter: () => {
        this.begin({ hour: 4.92, mist: 0.3, raid: 0.3, focus: R.at, show: ['road'] });
        const c = this.cast;
        const gy = (p: V3) => { p.y = this.h.heightAt(p.x, p.z); return p; };
        const pk = gy(fr.at3(0.5, 0.6, 7));
        if (c.brother) { const a = c.brother; a.show(true).place(pk, fr.faceCam(pk)); a.play('run'); a.pose = (x) => arm(x, 'Right', x.L(-0.3, 2.05, 0.15), 0.3); }
        const tor = this.groups.road.children;
        ['guard1', 'guard2', 'guard3', 'guard4'].forEach((k, i) => {
          const a = c[k]; if (!a) return;
          const p = gy(fr.at3([0.2, 0.32, 0.7, 0.86][i], 0.62, [11, 15, 10, 13][i]));
          a.show(true).place(p, fr.faceCam(p)); a.play('run');
          a.pose = (x) => { arm(x, 'Right', x.L(-0.25, 1.65, 0.35), 0.4); const tt = tor[i]; if (tt) { tt.position.copy(x.L(-0.25, 1.2, 0.35)); tt.visible = true; } };
        });
        for (let i = 4; i < tor.length; i++) { const p = gy(fr.at3(i === 4 ? 0.1 : 0.92, 0.6, 18)); tor[i].position.copy(p); tor[i].visible = true; }
        this.light(0, fr.at3(0.25, 0.5, 12), 0xff8a30, 6, 14); this.light(1, fr.at3(0.78, 0.5, 11), 0xff8a30, 6, 14);
        this.light(2, pk.clone().add(V(0, 2.2, -1)), 0xff9a40, 3, 8);
      },
      cam: path(cam, cam.clone().addScaledVector(R.dir, -1.0)), look: still(at),
      tick: (t) => { for (const k of ['brother', 'guard1', 'guard2', 'guard3', 'guard4']) this.cast[k]?.seek((t * 2.2) % 1); },
    };
  }

  // ---- I06 action: the surf at night; Kotarō and a raider fight, he falls; the fan floats; the ships behind ----
  private i06a(): TwinShot {
    const S = this.beachS;   // local +z east along the shore, +x out to sea (south)
    const cam = S.L(1.8, 1.25, -3), at = S.L(1.2, 1.1, 14);
    const fr = new Frame(cam, at, 40);
    return {
      share: 1, fov: 40,
      enter: () => {
        this.begin({ hour: 4.92, mist: 0.45, raid: 0.8, focus: S.o, show: ['beach'] });
        const c = this.cast;
        const gy = (p: V3) => { p.y = Math.max(SEA_Y - 0.25, this.h.heightAt(p.x, p.z)); return p; };
        const pk = gy(fr.at3(0.42, 0.62, 7)), pr = gy(fr.at3(0.24, 0.62, 7.6));
        if (c.brother) { const a = c.brother; a.show(true).place(pk, Math.atan2(pr.x - pk.x, pr.z - pk.z)); a.play('attack_1'); }
        if (c.raider1) { const a = c.raider1; a.show(true).place(pr, Math.atan2(pk.x - pr.x, pk.z - pr.z)); a.play('attack_2'); }
        ['raider2', 'raider3'].forEach((k, i) => { const a = c[k]; if (!a) return; const p = gy(fr.at3(0.8 + i * 0.1, 0.56, 16 + i * 5)); a.show(true).place(p, fr.faceCam(p) + 0.4); a.play('idle'); });
        const fan = this.groups.beachFan; fan.position.copy(gy(fr.at3(0.36, 0.8, 5))).add(V(0, 0.08, 0));
        this.light(0, S.L(-3, 2, 22), 0xff8a30, 6, 20); this.light(1, pk.clone().add(V(0, 2.5, 2)), 0x9ab0d0, 1.2, 8);
      },
      cam: path(cam, cam.clone().add(V(0, 0.15, 0)).lerp(at, 0.04)), look: still(at),
      tick: (t) => {
        const c = this.cast;
        // the fight, then he is down (Flow I06: kneeling in the surf by 4.3 s, face-down by 6 s)
        if (t < 0.35) { c.brother?.play('attack_1', { once: true }).seek(t / 0.35); c.raider1?.seek(t / 0.35); }
        else { c.brother?.play('death', { once: true }).seek(Math.min(1, (t - 0.35) / 0.4)); c.raider1?.play('idle'); }
      },
    };
  }

  // ---- I07 action: (a) along the veranda, her profile at the rail, the smoke over the shore; (b) she walks away ----
  private i07a(): TwinShot[] {
    const S = this.rail;
    const feet = S.L(1.0, 0, 1.1);
    const camA = S.L(-1.6, 1.5, -0.35);
    const camB = S.L(3.1, 1.65, 0.55), atB = S.L(-3, 1.2, 0.4);
    const dawn = { hour: 5.6, mist: 0.7, raid: 0.6, focus: feet, show: ['rail', 'keep', 'islands'] };
    const shareA = (6.167 - 2.5) / 8, shareB = (8 - 6.167) / 8;
    let lookA = V(0, 0, 0);
    return [
      { share: shareA, fov: 36, enter: () => { this.begin(dawn); if (this.smoke) this.smoke.visible = true; lookA = lookFor(camA, feet.clone().add(V(0, this.h.sayoEye(), 0)), 36, 0.42, 0.3); this.h.placeSayo('railHands', feet, S.yaw); },
        cam: (t, o) => o.copy(camA).lerp(feet, 0.03 * t), look: (_t, o) => o.copy(lookA) },
      { share: shareB, fov: 40, enter: () => { this.begin(dawn); if (this.smoke) this.smoke.visible = true; }, cam: still(camB),
        look: (_t, o) => o.copy(atB),
        tick: (t) => { const p = S.L(1.6, 0, 0.6).lerp(S.L(-1.6, 0, 0.3), t); this.h.placeSayo('rail', p, S.yaw - Math.PI / 2); } },
    ];
  }

  // ---- I08 action: writing at the lamp-lit desk, three-quarters from her front-right, the lamp to the left ----
  private i08a(): TwinShot {
    const R = this.h.room;
    let cam = V(0, 0, 0), look = V(0, 0, 0);
    return {
      share: 1, fov: 34,
      enter: () => {
        this.begin({ room: true, show: ['deskBack'] }); this.h.lamp.intensity = 1.2;
        const p = R.position;
        cam = p.clone().add(V(0.55, 0.98, 1.25));
        look = lookFor(cam, p.clone().add(V(0.02, 0.82, -0.3)), 34, 0.66, 0.24);
        if (this.h.andon) this.h.andon.position.set(-0.85, 0.75, -0.75);
        this.h.lamp.position.set(-0.85, 0.8, -0.75);
        this.h.placeSayo('desk', p.clone().add(V(0.02, 0, -0.3)), 0.18);
      },
      cam: (t, o) => o.copy(cam).lerp(R.position.clone().add(V(0, 0.8, -0.3)), 0.04 * t), look: (_t, o) => o.copy(look),
      tick: (t) => this.h.writeAt(t * 0.85),
    };
  }

  // ---- I09 action: close on her hands and the letter on the desk ----
  private i09a(): TwinShot {
    const R = this.h.room;
    let cam = V(0, 0, 0), look = V(0, 0, 0);
    return {
      share: 1, fov: 30,
      enter: () => {
        this.begin({ room: true, show: ['deskBack'] }); this.h.lamp.intensity = 1.2;
        const p = R.position;
        const desk = p.clone().add(V(-0.06, 0.36, 0.02));
        cam = desk.clone().add(V(-0.35, 0.42, 0.55));
        look = desk.clone().add(V(0.02, 0, -0.04));
        if (this.h.andon) this.h.andon.position.set(-0.85, 0.5, -0.5);
        this.h.lamp.position.set(-0.85, 0.55, -0.5);
        this.h.placeSayo('desk', p.clone().add(V(0.02, 0, -0.3)), 0.18);
      },
      cam: (t, o) => o.copy(cam).lerp(look, 0.05 * t), look: (_t, o) => o.copy(look),
      tick: (t) => this.h.writeAt(0.85 + t * 0.15),
    };
  }

  // ---- I10 action: Hayate leaves her glove at night; the camera goes with her out over the burning harbour ----
  private i10a(): TwinShot {
    const S = this.rail;
    const feet = S.L(-0.4, 0, 1.0);
    const bird = this.h.bird;
    const yaw = S.yaw - 0.9;
    const fw = V(Math.sin(yaw), 0, Math.cos(yaw)), sd = V(Math.cos(yaw), 0, -Math.sin(yaw));
    const glove = () => feet.clone().add(V(0, this.h.sayoEye() + 0.22, 0)).addScaledVector(fw, 0.42).addScaledVector(sd, 0.28);
    const harbour = V(-60, 34, -470);
    // behind her right shoulder, low: her profile bottom-left, the hawk on the raised glove above, the harbour below
    const cam0 = () => feet.clone().add(V(0, this.h.sayoEye() - 0.15, 0)).addScaledVector(fw, -0.9).addScaledVector(sd, -0.55);
    const away = () => harbour.clone().sub(glove()).normalize();
    return {
      share: 1, fov: 42,
      enter: () => {
        this.begin({ hour: 4.92, mist: 0.3, raid: 1, focus: harbour, show: ['rail', 'keep', 'islands'] });
        this.h.placeSayo('glove', feet, yaw);
        bird.group.visible = true; bird.group.scale.setScalar(1); bird.group.position.copy(glove()); bird.group.rotation.set(0, yaw, 0);
      },
      tick: (t) => {
        // 0-0.18 on the glove, opening; then away toward the harbour, rising, then gliding down over it
        const k = smooth(Math.max(0, (t - 0.18) / 0.82));
        const p = glove().lerp(harbour, k); p.y += Math.sin(k * Math.PI) * 8;
        bird.group.position.copy(p);
        const d = away(); bird.group.rotation.set(0, t < 0.18 ? yaw : Math.atan2(d.x, d.z), 0);
        Object.assign(bird.pose, t < 0.18 ? { fold: 1 - t / 0.18, beat: t / 0.18, bank: 0, fan: 0.4, legs: 1 } : { fold: 0, beat: 0.4 + 0.5 * Math.abs(Math.sin(t * 22)), bank: 0.15, fan: 0.6, legs: Math.max(0, 1 - (t - 0.18) * 4) });
      },
      cam: (t, o) => {
        const k = smooth(Math.max(0, (t - 0.16) / 0.84));
        const behind = bird.group.position.clone().add(V(0, 2.4, 0)).addScaledVector(away(), -6);
        return o.copy(cam0()).lerp(behind, k);
      },
      look: (t, o) => {
        const k = smooth(Math.max(0, (t - 0.16) / 0.84));
        const ahead = bird.group.position.clone().addScaledVector(away(), 14).add(V(0, -9, 0));
        return o.copy(glove().add(V(0, 0.15, 0))).lerp(ahead, Math.min(1, k * 1.3));
      },
    };
  }

  // ---- I11 action: the daimyo in camp, Hayate on his glove, reading her letter ----
  private i11a(): TwinShot {
    const S = this.campS;
    const pD = S.L(0.6, 0, 2.5);
    const cam = S.L(-0.2, 1.6, 4.7);
    let look = V(0, 0, 0);
    return {
      share: 1, fov: 34,
      enter: () => {
        this.begin({ room: true, show: ['camp'] });
        this.key.position.copy(S.o).add(V(-10, 20, 15)); this.key.target.position.copy(pD); this.key.intensity = 2.2; this.key.color.setHex(0xdfe4ea);
        const d = this.cast.fatherArmour;
        if (d) { d.show(true).place(pD, Math.atan2(cam.x - pD.x, cam.z - pD.z) - 0.3); d.play('idle'); d.pose = (a) => { arm(a, 'Right', a.L(-0.02, 1.3, 0.36)); arm(a, 'Left', a.L(0.5, 1.4, 0.2), 0.9); }; }
        const b2 = this.bird2; b2.group.visible = true; Object.assign(b2.pose, { fold: 1, beat: 0, bank: 0, fan: 0.2, legs: 1 });
        if (this.letterProp) this.letterProp.visible = true;
        look = lookFor(cam, pD.clone().add(V(0, 1.6, 0)), 34, 0.4, 0.3);
        this.light(0, pD.clone().add(V(1.5, 2, 2)), 0xfff0e0, 1.5, 6);
      },
      tick: () => {
        const d = this.cast.fatherArmour; if (!d) return;
        const hp = d.b.LeftHand?.getWorldPosition(new THREE.Vector3()); if (hp) { this.bird2.group.position.copy(hp).add(V(0, 0.06, 0)); this.bird2.group.rotation.y = d.yaw - 1.2; }
        const rp = d.b.RightHand?.getWorldPosition(new THREE.Vector3());
        if (rp && this.letterProp) { this.letterProp.position.copy(rp).addScaledVector(d.fwd(), 0.04).add(V(0, 0.04, 0)); this.letterProp.rotation.set(-0.5, d.yaw, 0); }
      },
      cam: (t, o) => o.copy(cam).lerp(pD.clone().add(V(0, 1.6, 0)), 0.06 * t), look: (_t, o) => o.copy(look),
    };
  }

  // ---- I12 action: the command enclosure; the daimyo seated points, Haru kneels, Chen and Roland stand ----
  private i12a(): TwinShot {
    const S = this.campS;
    const E = S.L(30, 0, 0);
    const cam = E.clone().add(V(0, 1.2, 5.2)), at = E.clone().add(V(0.2, 1.3, -1.5));
    const fr = new Frame(cam, at, 40);
    return {
      share: 1, fov: 40,
      enter: () => {
        this.begin({ room: true, show: ['camp', 'enclosure'] });
        this.key.position.copy(E).add(V(0, 15, -30)); this.key.target.position.copy(E); this.key.intensity = 1.6; this.key.color.setHex(0xd8dee6);
        const c = this.cast;
        const y = E.y;
        const pD = fr.floor(0.2, 0.92, y), pH = fr.floor(0.45, 0.86, y), pM = fr.floor(0.6, 0.68, y), pK = fr.floor(0.75, 0.72, y);
        if (c.fatherArmour) { const a = c.fatherArmour; a.show(true).place(pD, Math.atan2(pH.x - pD.x, pH.z - pD.z) + 0.5); a.play('idle'); a.pose = (x) => { sit(x); arm(x, 'Left', pH.clone().add(V(0, 1.2, 0)).lerp(x.L(0, 1.2, 0), 0.4), 0.3); }; }
        if (c.haru) { const a = c.haru; a.show(true).place(pH, Math.atan2(pD.x - pH.x, pD.z - pH.z)); a.play('idle'); a.pose = (x) => kneel(x, 0.55); }
        if (c.monk) { const a = c.monk; a.show(true).place(pM, fr.faceCam(pM) - 0.5); a.play('idle'); }
        if (c.knight) { const a = c.knight; a.show(true).place(pK, fr.faceCam(pK) - 0.4); a.play('idle'); }
        this.light(0, E.clone().add(V(2.2, 0.9, -1.8)), 0xffb050, 1.8, 5); this.light(1, E.clone().add(V(-2.6, 0.9, -2.6)), 0xffb050, 1.4, 5);
      },
      tick: (t) => { const a = this.cast.haru; if (a) a.pose = t < 0.75 ? (x) => kneel(x, 0.55) : null; },
      cam: path(cam, cam.clone().lerp(at, 0.04)), look: still(at),
    };
  }

  // ---- I13 action: the longships in the fog, the three in their tenma rowing past ----
  private i13a(): TwinShot {
    const h = this.h;
    const B = () => h.boat()?.pos ?? V(-24, 0, -508);
    const yaw = () => h.boat()?.yaw ?? Math.PI;
    // landward of the boat looking out to sea (south), so the fog and the longships are behind it, not the docks
    const camAt = (t: number) => B().clone().add(V(2.6 - t * 0.6, 0, 8.5 + t * 0.4)).setY(1.5);
    void yaw;
    return {
      share: 1, fov: 36,
      enter: () => {
        this.begin({ hour: 5.75, mist: 2.0, raid: 0, focus: B() });
        h.crew(true);
        // the ships behind the boat, as Flow has them: one close at left, one mid, one far right
        const b = B(), camP = camAt(0), away = b.clone().sub(camP).setY(0).normalize(), side = V(away.z, 0, -away.x);
        [[-11, 26], [5, 40], [20, 62]].forEach(([x, z], i) => {
          const sh = this.fleet[i]; if (!sh) return;
          sh.position.copy(b).addScaledVector(away, z).addScaledVector(side, x).setY(SEA_Y - 0.3); sh.rotation.y = Math.atan2(away.x, away.z) + 0.3 - i * 0.4; sh.visible = true;
        });
      },
      cam: (t, o) => o.copy(camAt(t)),
      look: (_t, o) => { const b = B(), c = camAt(0), away = b.clone().sub(c).setY(0).normalize(), side = V(away.z, 0, -away.x); return o.copy(b).addScaledVector(side, 0.6).setY(1.6); },
    };
  }
}
