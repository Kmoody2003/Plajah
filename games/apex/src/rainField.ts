// Falling rain, worked out entirely by the graphics card: every drop is a thin streak whose place comes from its own number, how far the air has blown and how long it has
// been falling. The game thread only adds up the wind (it used to move every drop itself and send them all over again each frame).
//
// What makes it read as rain: a streak is the drop's path through the shutter as the moving camera sees it, so it slants with the wind and rakes back with speed; big drops
// fall faster and drift less; the shower thickens and thins as it blows past; a drop is a lens, so it shows the bright sky, and flares when a lamp is behind it or on it.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, clamp, cross, dot, float, fract, length, max, min, mix, normalize, pow, sin, smoothstep, uniform, varying, vec3 } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
const BOX = 44, TALL = 26;
export interface RainLight { sky: THREE.Color; sun: THREE.Vector3; sunCol: THREE.Color; lamp: THREE.Vector3; lampDir: THREE.Vector3; lampPower: number }

export class RainField {
  readonly mesh: THREE.Mesh;
  private g = new THREE.InstancedBufferGeometry();
  private blown = new THREE.Vector2(); private fell = 0;
  /** how strongly the streaks show. The picture's smoothing mixes each frame with those before it, and a streak is in one place for one frame: drawn at its true strength it all but vanishes */
  gain = 2.95;
  private u = { blown: uniform(new THREE.Vector2()), fell: uniform(0), wind: uniform(new THREE.Vector2()), cam: uniform(new THREE.Vector3()), camV: uniform(new THREE.Vector3()), gust: uniform(0), op: uniform(0), thick: uniform(2.3), flash: uniform(0),
    sky: uniform(new THREE.Color(0.5, 0.55, 0.6)), sun: uniform(new THREE.Vector3(0, 1, 0)), sunCol: uniform(new THREE.Color(0, 0, 0)), lamp: uniform(new THREE.Vector3()), lampDir: uniform(new THREE.Vector3(0, 0, 1)), lampK: uniform(0) };
  constructor(readonly most: number) {
    const g = this.g, s = new Float32Array(most * 4); for (let i = 0; i < s.length; i++) s[i] = Math.random();
    // a flat strip: x across (-1..1), y from the drop's head (0) to the end of its streak (1)
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = 0;
    const u = this.u, seed: any = attribute('seed', 'vec4'), at: any = attribute('position', 'vec3'), big: any = seed.w.mul(seed.w);                          // most drops are small
    const fall = float(5.0).add(big.mul(4.2)), carry = float(0.96).sub(big.mul(0.3)), size = vec3(BOX, TALL, BOX);
    const eddy = sin(u.fell.mul(float(0.25).add(big.mul(0.2))).add(seed.x.mul(40))).mul(float(0.12).add(u.gust.mul(0.3)));
    const raw = seed.xyz.mul(size).add(vec3(u.blown.x.mul(carry).add(eddy), u.fell.mul(fall).negate(), u.blown.y.mul(carry).sub(eddy.mul(0.7))));
    // the box of rain goes with the camera, a little ahead of it; a drop that leaves one side comes back in on the other
    const mid = u.cam.add(vec3(u.camV.x.mul(0.16), 3.0, u.camV.z.mul(0.16))), rel: any = fract(raw.sub(mid).div(size).add(0.5)).sub(0.5), head = rel.mul(size).add(mid);
    const seen = vec3(u.wind.x.mul(carry), fall.negate(), u.wind.y.mul(carry)).sub(u.camV), shut = float(0.021).add(seed.x.mul(0.011));                       // a film camera's shutter, about 1/40 s
    const speed = max(length(seen), 0.5), streak = seen.div(speed).mul(min(speed.mul(shut), 0.95)), here = head.sub(streak.mul(at.y)), eye = cameraPosition.sub(head), far = max(length(eye), 0.05);
    // never thinner than about a pixel: past that it goes fainter instead, so far rain is a veil and not a shimmer
    const real = float(0.0011).add(big.mul(0.0016)), px = far.mul(0.00062).mul(u.thick), wide = max(real, px), side = normalize(cross(streak, eye).add(vec3(1e-5, 0, 0)));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
    m.positionNode = here.add(side.mul(at.x).mul(wide));
    // curtains: the shower blows past in thicker and thinner sheets
    const q = head.xz.sub(u.blown), sheet = float(0.62).add(sin(q.x.mul(0.11).add(sin(q.y.mul(0.07)).mul(1.6))).mul(sin(q.y.mul(0.13).add(q.x.mul(0.05)))).mul(float(0.34).add(u.gust.mul(0.25))));
    const thin = pow(clamp(real.div(wide), 0.0, 1.0), float(0.6)), close = smoothstep(float(0.7), float(2.4), far), gone = float(1.0).sub(smoothstep(float(14.0), float(21.5), length(rel.xz.mul(size.xz))));
    const look = normalize(eye.negate()), toSun = pow(max(dot(look, u.sun), 0.0), 24.0);
    const toLamp = head.sub(u.lamp), dl = max(length(toLamp), 0.5), beam = smoothstep(float(0.8), float(0.985), dot(toLamp.div(dl), u.lampDir)).div(float(1.0).add(dl.mul(dl).mul(0.012)));
    const lit: any = varying(u.sky.mul(float(1.45).add(big.mul(0.7))).add(u.sunCol.mul(toSun).mul(1.6)).add(vec3(1.0, 0.95, 0.86).mul(beam).mul(u.lampK).mul(1.7)).add(u.flash.mul(1.5)));
    const vis: any = varying(thin.mul(close).mul(gone).mul(sheet).mul(mix(float(0.75), float(1.35), big)).mul(float(1.0).add(beam.mul(u.lampK).mul(1.2))));
    const x: any = varying(at.x), y: any = varying(at.y), core = float(1.0).sub(x.mul(x)), ends = smoothstep(float(0.0), float(0.12), y).mul(float(1.0).sub(smoothstep(float(0.45), float(1.0), y)));
    m.colorNode = lit; m.opacityNode = clamp(vis.mul(core).mul(ends).mul(u.op), 0.0, 0.92);
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'rain'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 9; this.mesh.visible = false; this.mesh.castShadow = this.mesh.receiveShadow = false;
  }
  step(dt: number, cam: THREE.Vector3, camV: THREE.Vector3, wind: THREE.Vector2, gust: number, rain: number, flash: number, drops: number, light: RainLight | null): void {
    // (kept within a range the card holds to a fraction of a millimetre; the jump back happens about every ten minutes of rain)
    this.blown.addScaledVector(wind, dt); this.fell += dt; if (this.fell > 600 || this.blown.length() > 5000) { this.fell = 0; this.blown.set(0, 0); }
    const u = this.u; u.blown.value.copy(this.blown); u.fell.value = this.fell; u.wind.value.copy(wind); u.cam.value.copy(cam); u.camV.value.copy(camV); u.gust.value = gust; u.flash.value = flash;
    u.op.value = (0.30 + rain * 0.34) * this.gain; this.g.instanceCount = Math.min(this.most, Math.floor(drops));
    if (light) { u.sky.value.copy(light.sky); u.sun.value.copy(light.sun); u.sunCol.value.copy(light.sunCol); u.lamp.value.copy(light.lamp); u.lampDir.value.copy(light.lampDir); u.lampK.value = light.lampPower; }
  }
}
