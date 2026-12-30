// playkit/world/ground/footsteps.ts
//
// Who walks where: footprints and fallen bodies in the ground of a GroundLayer. A figure whose skeleton is moving leaves a print where the foot really is
// planted; one without a skeleton leaves one every stride.
import * as THREE from 'three/webgpu';
import type { GroundLayer, GroundWeather } from './threeLayer';
import type { GroundUnder } from './landWindow';
import { MarkKind } from './marks';

export interface Walker { obj: THREE.Object3D; alive: boolean; /** 1: a grown man */ weight?: number }
interface Foot { bone: THREE.Object3D; low: number; x: number; z: number; down: boolean; px: number; pz: number; since: number }
interface Track { feet: Foot[]; tries: number; x: number; z: number; gone: number; side: number; fallen: boolean; dead: number; last: number }

const LEFT = /^(mixamorig:?|)(LeftFoot|Foot_L|lFoot)$/i, RIGHT = /^(mixamorig:?|)(RightFoot|Foot_R|rFoot)$/i, HIPS = /(^|:)(Hips|pelvis)$/i, HEAD = /(^|:)Head$/i;
const NEAR = 30, STRIDE = 0.72;
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

/** `under` answers for the layer's land; its last number says which ground a foot meets */
export class Footsteps {
  private tracks = new Map<THREE.Object3D, Track>(); private at = new Float32Array(8); private frame = 0;
  readonly stats = { prints: 0 };
  constructor(readonly layer: GroundLayer, private under: GroundUnder, private weather: GroundWeather) {}

  private print(x: number, z: number, yaw: number, side: number, weight: number, ground: number) {
    this.under(x, z, this.at); if (Math.abs(this.at[0] - ground) > 0.35) return;            // on a deck, a step or a roof
    const s = this.layer.softness(this.at[3] * (1 - 0.6 * this.at[6]), this.at[4], this.weather, this.at[7]), depth = s.depth * weight; if (depth < 0.004) return;
    const dx = Math.sin(yaw), dz = Math.cos(yaw);                                           // heel behind the ankle, toes ahead, turned out a little
    const tx = dx + dz * 0.1 * side, tz = dz - dx * 0.1 * side; this.layer.press(MarkKind.Foot, x - dx * 0.045, z - dz * 0.045, x + tx * 0.145, z + tz * 0.145, 0.055, depth, s.wall, s.rim, side); this.stats.prints++;
  }

  private walk(w: Walker, dt: number, px: number, pz: number) {
    const o = w.obj, p = o.position, far = Math.hypot(p.x - px, p.z - pz); let t = this.tracks.get(o);
    if (!o.visible || far > NEAR) { if (t) t.gone = 0, t.x = p.x, t.z = p.z; return; }
    if (!t) this.tracks.set(o, t = { feet: [], tries: 0, x: p.x, z: p.z, gone: 0, side: 1, fallen: false, dead: 0, last: this.frame }); t.last = this.frame;
    if (!t.feet.length && t.tries < 8 && this.frame % 40 === 0) { t.tries++; const f: THREE.Object3D[] = []; o.traverse((b) => { if ((b as THREE.Bone).isBone && !f[0] && LEFT.test(b.name)) f[0] = b; else if ((b as THREE.Bone).isBone && !f[1] && RIGHT.test(b.name)) f[1] = b; }); if (f[0] && f[1]) t.feet = f.map((bone) => ({ bone, low: 0.14, x: 0, z: 0, down: false, px: 1e9, pz: 0, since: 0 })); }
    const weight = w.weight ?? 1, moved = Math.hypot(p.x - t.x, p.z - t.z);
    if (!w.alive) {                                                                         // where a body lies the ground gives way under it, once it has come to rest
      t.dead += dt; if (t.fallen || t.dead < 1.6) return; t.fallen = true; let hips: THREE.Object3D | null = null, head: THREE.Object3D | null = null; o.traverse((b) => { if (!hips && HIPS.test(b.name)) hips = b; if (!head && HEAD.test(b.name)) head = b; });
      if (!hips || !head) return; const h = _a.setFromMatrixPosition((hips as THREE.Object3D).matrixWorld), e = _b.setFromMatrixPosition((head as THREE.Object3D).matrixWorld); this.under(h.x, h.z, this.at); if (h.y - this.at[0] > 0.5) return;
      const s = this.layer.softness(this.at[3], this.at[4], this.weather, this.at[7]); if (s.depth > 0.006) this.layer.press(MarkKind.Round, h.x, h.z, e.x, e.z, 0.2, s.depth * 0.7, s.wall * 1.6, s.rim); return;
    }
    t.fallen = false; t.dead = 0;
    if (moved > 3) { t.x = p.x; t.z = p.z; t.gone = 0; return; }                              // put somewhere else, not walked
    if (moved > 0.02) { t.gone += moved; t.x = p.x; t.z = p.z; }
    const yaw = o.rotation.y;
    for (let i = 0; i < t.feet.length; i++) {
      const f = t.feet[i], q = _a.setFromMatrixPosition(f.bone.matrixWorld), h = q.y - p.y, v = Math.hypot(q.x - f.x, q.z - f.z) / Math.max(dt, 1e-3); f.x = q.x; f.z = q.z;
      f.low = Math.min(f.low + dt * 0.004, Math.max(0.02, h)); const planted = h < f.low + 0.035 && v < 1.1;
      if (planted && !f.down && Math.hypot(q.x - f.px, q.z - f.pz) > 0.09) { f.down = true; f.px = q.x; f.pz = q.z; t.gone = 0; this.print(q.x, q.z, yaw, i ? 1 : -1, weight, p.y); }
      else if (h > f.low + 0.06 || v > 2.2) f.down = false;
    }
    if (t.gone > STRIDE * (t.feet.length ? 1.9 : 1)) { t.gone = 0; t.side = -t.side; this.print(p.x - Math.cos(yaw) * 0.1 * t.side, p.z + Math.sin(yaw) * 0.1 * t.side, yaw, t.side, weight, p.y); }   // no skeleton to read: a print a stride
  }

  /** once a frame, after everyone has moved and before GroundLayer.update */
  update(dt: number, at: { x: number; z: number }, people: Iterable<Walker>): void {
    this.frame++; if (dt > 0) for (const w of people) this.walk(w, dt, at.x, at.z);
    if (this.frame % 600 === 0) for (const [o, t] of this.tracks) if (this.frame - t.last > 600) this.tracks.delete(o);
  }
  /** how soft the ground is here, 0..1 */
  at01(x: number, z: number): number { this.under(x, z, this.at); return Math.min(1, this.layer.softness(this.at[3], this.at[4], this.weather, this.at[7]).depth / 0.05); }
}
