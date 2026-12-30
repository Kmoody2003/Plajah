/**
 * The sense of speed for a headset. On a screen a fast car is told by a widening lens, a shaking camera and motion blur; round a player's head all three are
 * left out, because they make people sick, and 100 mph looks like 40. What the eyes do believe there is things going past close by.
 *
 * So a little road dust hangs still in the world, each speck drawn as a long faint smear, as a film camera would blur it. Only at the edge of sight and low
 * by the road: in the middle of the view, or thick, it reads as snow in the face or a jump to light speed (Kenne in the headset, 2026-12-29). They stand in the world and only the player moves, so what the eyes see agrees with the ride. One draw; everything is worked out on the graphics chip.
 */
import * as THREE from 'three';

/** metres of the box round the camera: across, up, across */
const BOX: [number, number, number] = [44, 7, 44];
/** the wrapped place of a mote along one axis, relative to the camera: always within half a box of it, and still in the world while the camera moves */
export const wrapped = (seed: number, camera: number, box: number): number => { const v = seed * box - camera; return v - box * Math.floor(v / box + 0.5); };

export class SpeedAir {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly was = new THREE.Vector3(); private seen = false; private amount = 0;
  constructor(count = 260) {
    const g = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(count * 4); let s = 7;
    const next = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < count * 4; i++) seeds[i] = next();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4)); g.instanceCount = count;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uAt: { value: new THREE.Vector3() }, uTrail: { value: new THREE.Vector3() }, uGround: { value: 0 }, uAmount: { value: 0 }, uTint: { value: new THREE.Color(0.8, 0.82, 0.86) }, uKeep: { value: new THREE.Vector3() }, uKeepR: { value: 0 } },
      vertexShader: `
attribute vec4 seed; uniform vec3 uAt, uTrail, uKeep; uniform float uGround, uAmount, uKeepR; varying float vA; varying vec2 vQ;
void main() {
  vec3 box = vec3(${BOX.map((x) => x.toFixed(1)).join(', ')});
  vec3 p; float side = box.z;                                             // as wrapped() above, on the chip
  p.x = seed.x * side - uAt.x; p.x -= side * floor(p.x / side + 0.5);
  p.z = seed.z * side - uAt.z; p.z -= side * floor(p.z / side + 0.5);
  // most of it low over the road, where a car stirs it up
  p.y = uGround + 0.08 + seed.y * seed.y * 1.3 - uAt.y;
  vec3 w = uAt + p, to = p, along = uTrail; float len = length(uTrail);
  vec3 head = w + along * position.x, sight = normalize(head - cameraPosition), across = normalize(cross(sight, along + vec3(1e-5, 0.0, 0.0)));
  float d = length(to), wide = mix(0.012, 0.03, fract(seed.w * 7.0));
  // never thinner than a pixel or so, fainter instead: thin things that come and go would sparkle
  float need = d * 0.0011, w2 = max(wide, need);
  gl_Position = projectionMatrix * viewMatrix * vec4(head + across * position.y * w2, 1.0);
  float mine = uKeepR > 0.0 ? smoothstep(uKeepR, uKeepR + 0.8, distance(w, uKeep)) : 1.0;       // not through the car
  // nothing where the player looks, nor straight ahead of the car: it comes in from 27 degrees off, whole at 45
  vec3 look = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]), mid = normalize(w + along * 0.5 - cameraPosition);
  float edge = (1.0 - smoothstep(0.7071, 0.891, dot(mid, look))) * (1.0 - smoothstep(0.7071, 0.891, dot(mid, along / max(len, 1e-4))));
  vA = uAmount * mine * edge * (wide / w2) * smoothstep(1.2, 3.0, d) * (1.0 - smoothstep(side * 0.3, side * 0.48, d)) * smoothstep(0.15, 0.6, len);
  vQ = vec2(position.x, position.y);
}`,
      fragmentShader: `uniform vec3 uTint; varying float vA; varying vec2 vQ; void main() { float a = vA * (1.0 - vQ.y * vQ.y) * smoothstep(0.0, 0.45, vQ.x) * (1.0 - smoothstep(0.55, 1.0, vQ.x)); if (a < 0.004) discard; gl_FragColor = vec4(uTint, a); }`,
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'speed-air'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 5; this.mesh.raycast = () => undefined;
  }
  /**
   * Once a frame, with the camera where it will be drawn from. `fx` 0..1: how fast it should feel. `ground`: height of the road under the player. `keep`: the
   * player's own car, which nothing passes through. `light` 0..1: how light it is (dust does not glow at night).
   */
  update(camera: THREE.Vector3, velocity: THREE.Vector3, fx: number, ground: number, dt: number, keep: THREE.Vector3 | null, light = 1): void {
    if (this.seen && this.was.distanceToSquared(camera) > 60 * 60) this.amount = 0;                    // put somewhere else: it fades in again
    this.was.copy(camera); this.seen = true; this.amount += (Math.max(0, Math.min(1, fx)) - this.amount) * Math.min(1, dt * 3);
    this.mesh.visible = this.amount > 0.03; if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms; (u.uAt.value as THREE.Vector3).copy(camera);
    const trail = (u.uTrail.value as THREE.Vector3).copy(velocity).multiplyScalar(1 / 14), long = trail.length(); if (long > 4.5) trail.multiplyScalar(4.5 / long);
    u.uGround.value = ground; u.uAmount.value = this.amount * 0.28 * (0.4 + 0.6 * light); (u.uTint.value as THREE.Color).setRGB(0.95, 0.96, 1).multiplyScalar(0.3 + 0.7 * light);
    if (keep) (u.uKeep.value as THREE.Vector3).copy(keep); u.uKeepR.value = keep ? 2.2 : 0;
  }
}
