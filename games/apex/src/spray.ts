// Standing water: where puddles collect on the road (the same function drives the road shader and the physics), and the spray and mist a car throws up in them.
import * as THREE from 'three';
import * as THREE_GPU from 'three/webgpu';
import {
  atan, cameraViewMatrix, clamp, cos, dot, float, instancedBufferAttribute, length, max, min, mix, positionView, pow, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { isRegionWebGpuActive } from './tsl/webgpuRuntime';

/** Shared procedural 128x128 wispy multi-octave cumulus/vapor sprite (zero fetches, organic billowing plumes instead of flat discs). */
let _plumeTex: THREE.CanvasTexture | null = null;
export function getPlumeTexture(): THREE.CanvasTexture {
  if (_plumeTex) return _plumeTex;
  const S = 128;
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) {
    const dt = new THREE.DataTexture(new Uint8Array([255, 255, 255, 180]), 1, 1);
    dt.needsUpdate = true;
    _plumeTex = dt as unknown as THREE.CanvasTexture;
    return _plumeTex;
  }
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const hash = (ix: number, iy: number): number => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const vnoise = (x: number, y: number): number => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), cc = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (cc - a) * uy + (a - b - cc + d) * ux * uy;
  };
  const fbm = (x: number, y: number): number => {
    let v = 0, amp = 0.52, freq = 1;
    for (let o = 0; o < 4; o++) {
      v += amp * vnoise(x * freq, y * freq);
      freq *= 2.04;
      amp *= 0.48;
    }
    return v;
  };
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const px = (i + 0.5) / S * 2 - 1;
      const py = (j + 0.5) / S * 2 - 1;
      const dist = Math.hypot(px, py);
      const n = fbm(px * 2.1 + 3.7, py * 2.1 + 1.9);
      const wisp = fbm(px * 3.8 + n * 1.4 + 8.1, py * 3.8 - n * 1.1 + 2.3);
      // Soft cumulus envelope broken up by swirling turbulence at the edges
      const env = 1 - Math.min(1, Math.max(0, (dist - 0.16) / 0.84));
      const a = Math.max(0, Math.min(1, env * env * (0.45 + 0.88 * (0.55 * n + 0.45 * wisp)) - (1 - env) * 0.12));
      // Subtle top-lit shading stored in RGB so billowing curls have volume
      const shade = Math.max(0.55, Math.min(1.0, 0.78 - py * 0.22 + (n - 0.5) * 0.28));
      const o = (j * S + i) * 4;
      const rgb = Math.round(shade * 255);
      img.data[o] = rgb;
      img.data[o + 1] = rgb;
      img.data[o + 2] = rgb;
      img.data[o + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  _plumeTex = tex;
  return tex;
}

/** localized puddle pockets (~3-8 m discrete low spots, never wall-to-wall track flooding), identical in GLSL and JS so the puddle you see is the puddle you hit */
export function puddleNoise(x: number, z: number): number {
  const pocket = 0.5 + 0.25 * Math.sin(x * 0.21 + 1.4 * Math.sin(z * 0.16)) + 0.25 * Math.sin(z * 0.23 + 1.2 * Math.sin(x * 0.18 + 0.8));
  const detail = 0.11 * Math.sin(x * 0.52 + z * 0.41) * Math.sin(z * 0.37 - x * 0.33);
  const env = 0.78 + 0.22 * Math.sin(x * 0.037 + 0.9 * Math.sin(z * 0.031)) * Math.cos(z * 0.033 - 0.7 * Math.sin(x * 0.027));
  return (pocket + detail) * env;
}
const sm = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 0 dry .. 1 deep, for a pool level 0..1 */
export function puddleDepth(x: number, z: number, level: number): number {
  if (level <= 0.01) return 0;
  const thr = 0.98 - level * 0.22;                 // crowned drained track: ~0.9% scattered pockets in rain, ~3.6% max in peak storm (discrete 3-8 m puddles, never flooded sections)
  return sm(thr, thr + 0.13, puddleNoise(x, z));
}

export const PUDDLE_GLSL = `
float puddleNoise(vec2 p) {
  float pocket = 0.5 + 0.25 * sin(p.x * 0.21 + 1.4 * sin(p.y * 0.16)) + 0.25 * sin(p.y * 0.23 + 1.2 * sin(p.x * 0.18 + 0.8));
  float detail = 0.11 * sin(p.x * 0.52 + p.y * 0.41) * sin(p.y * 0.37 - p.x * 0.33);
  float env = 0.78 + 0.22 * sin(p.x * 0.037 + 0.9 * sin(p.y * 0.031)) * cos(p.y * 0.033 - 0.7 * sin(p.x * 0.027));
  return (pocket + detail) * env;
}
float puddleAt(vec2 p, float level) {
  if (level <= 0.01) return 0.0;
  float thr = 0.98 - level * 0.22;
  return smoothstep(thr, thr + 0.13, puddleNoise(p));
}`;

const VERT = `
  attribute float aSize; attribute float aAlpha; attribute float aRot;
  varying float vA; varying float vS; varying float vR;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vA = aAlpha * smoothstep(0.8, 3.5, -mv.z);
    gl_PointSize = clamp(aSize * 520.0 / max(-mv.z, 0.5), 1.5, 240.0);
    vS = gl_PointSize; vR = aRot;
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = `
  uniform vec3 uTint; uniform sampler2D uPlume;
  varying float vA; varying float vS; varying float vR;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float cs = cos(vR), sn = sin(vR);
    vec2 ruv = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) + 0.5;
    float d = length(c) * 2.0;
    float drop = 1.0 - smoothstep(4.0, 22.0, vS);
    vec4 pl = texture2D(uPlume, ruv);
    float dropA = 1.0 - smoothstep(0.45, 1.0, d);
    float a = mix(pl.a, dropA, drop) * vA;
    a *= mix(0.65, 1.0, smoothstep(5.0, 26.0, vS));
    if (a < 0.004) discard;
    float glint = pow(max(0.0, 1.0 - length(c - vec2(-0.14, -0.14)) * 3.6), 3.2);
    vec3 col = uTint * mix(pl.r, 0.65 + 0.45 * (1.0 - d), drop) + vec3(1.35) * glint * drop;
    gl_FragColor = vec4(col, min(1.0, a * mix(0.95, 1.25, drop)));
  }`;

const N = 1400;

export class SprayFx {
  readonly points: THREE.Object3D;
  private pos = new Float32Array(N * 3);
  private size = new Float32Array(N);
  private alpha = new Float32Array(N);
  private rot = new Float32Array(N);
  private rotV = new Float32Array(N);
  private vel = new Float32Array(N * 3);
  private life = new Float32Array(N);
  private maxLife = new Float32Array(N);
  private size0 = new Float32Array(N);
  private alpha0 = new Float32Array(N);
  private grav = new Float32Array(N);
  private head = 0;
  private mat: THREE.ShaderMaterial | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tslTint: any = null;
  private posAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private alphaAttr: THREE.BufferAttribute;
  private rotAttr: THREE.BufferAttribute;
  /** each droplet's speed as the camera sees it: a drop is drawn as its path through the shutter, not as a ball */
  private seen = new Float32Array(N * 3); private seenAttr: THREE.BufferAttribute | null = null; private camAt: { x: number; y: number; z: number } | null = null; private camV = new THREE.Vector3();
  /** the wind, m/s (x, z): mist drifts with it, droplets are pushed a little */
  wind = new THREE.Vector2();

  constructor(scene: THREE.Scene) {
    const plumeTex = getPlumeTexture();
    if (isRegionWebGpuActive()) {
      this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
      this.sizeAttr = new THREE.InstancedBufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
      this.alphaAttr = new THREE.InstancedBufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
      this.rotAttr = new THREE.InstancedBufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage);
      const uTint = uniform(new THREE.Color(0.85, 0.89, 0.93));
      this.tslTint = uTint;
      const mat = new THREE_GPU.SpriteNodeMaterial({ transparent: true, depthWrite: false });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aPos: any = instancedBufferAttribute(this.posAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aSize: any = instancedBufferAttribute(this.sizeAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aAlpha: any = instancedBufferAttribute(this.alphaAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aRot: any = instancedBufferAttribute(this.rotAttr);
      mat.positionNode = aPos;
      this.seenAttr = new THREE.InstancedBufferAttribute(this.seen, 3).setUsage(THREE.DynamicDrawUsage);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const flies: any = cameraViewMatrix.mul(vec4(instancedBufferAttribute(this.seenAttr) as never, 0.0)).xy, bead: any = float(1.0).sub(smoothstep(float(0.05), float(0.2), aSize));
      mat.scaleNode = vec2(aSize.mul(2.0), aSize.mul(2.0).add(min(length(flies).mul(0.016), float(0.5)).mul(bead)));
      mat.rotationNode = atan(flies.x.negate(), flies.y.add(1e-4)).mul(bead);
      const u0 = uv().sub(vec2(0.5, 0.5));
      const cs = cos(aRot), sn = sin(aRot);
      const ruv = vec2(u0.x.mul(cs).sub(u0.y.mul(sn)), u0.x.mul(sn).add(u0.y.mul(cs))).add(vec2(0.5, 0.5));
      const pl = texture(plumeTex, ruv);
      const d = length(u0).mul(2.0);
      const nearFade = smoothstep(float(0.8), float(3.5), positionView.z.negate());
      const dropMask = float(1.0).sub(smoothstep(float(0.38), float(1.0), d));
      // Small sprites = crisp refracting water beads; big sprites = wispy swirling fBM road-wake mist!
      const dropK = float(1.0).sub(smoothstep(float(0.11), float(0.45), aSize));
      const glint = pow(max(float(0.0), float(1.0).sub(length(uv().sub(vec2(0.36, 0.64))).mul(3.6))), float(3.2));
      mat.colorNode = uTint.mul(mix(pl.r, float(0.65).add(float(1.0).sub(d).mul(0.48)), dropK)).add(uTint.mul(glint).mul(dropK).mul(0.55));
      mat.opacityNode = clamp(mix(pl.a, dropMask, dropK).mul(aAlpha).mul(nearFade), 0.0, 1.0);
      const sprite = new THREE.Sprite(mat as unknown as THREE.SpriteMaterial);
      (sprite as unknown as { count: number }).count = N;
      sprite.frustumCulled = false;
      sprite.renderOrder = 6;
      this.points = sprite;
      scene.add(this.points);
    } else {
      const g = new THREE.BufferGeometry();
      this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
      this.sizeAttr = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
      this.alphaAttr = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
      this.rotAttr = new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', this.posAttr);
      g.setAttribute('aSize', this.sizeAttr);
      g.setAttribute('aAlpha', this.alphaAttr);
      g.setAttribute('aRot', this.rotAttr);
      this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, uniforms: { uTint: { value: new THREE.Color(0.85, 0.89, 0.93) }, uPlume: { value: plumeTex } } });
      this.points = new THREE.Points(g, this.mat);
      this.points.frustumCulled = false; this.points.renderOrder = 6;
      scene.add(this.points);
    }
  }

  setTint(c: THREE.Color, bright: number): void {
    if (this.tslTint) (this.tslTint.value as THREE.Color).copy(c).multiplyScalar(bright);
    else if (this.mat) (this.mat.uniforms.uTint.value as THREE.Color).copy(c).multiplyScalar(bright);
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, alpha: number, grav: number): void {
    const i = this.head; this.head = (this.head + 1) % N;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = this.maxLife[i] = life; this.size0[i] = size; this.alpha0[i] = alpha; this.grav[i] = grav;
    this.rot[i] = Math.random() * Math.PI * 2;
    this.rotV[i] = (Math.random() - 0.5) * (grav < 1 ? 0.9 : 0.4);
  }

  /** one wheel's worth of emission this frame. wet 0..1 (how much water is under it), speed m/s, dir = car velocity direction (xz, unit) */
  wheel(dt: number, x: number, y: number, z: number, vx: number, vz: number, speed: number, wet: number, big: number): void {
    if (wet < 0.04 || speed < 6) return;
    const k = wet * Math.min(1, (speed - 6) / 34);
    const n = k * (150 + big * 220) * dt;
    let c = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    const inv = 1 / Math.max(speed, 1), dx = vx * inv, dz = vz * inv;
    while (c-- > 0) {
      const sp = speed * (0.1 + Math.random() * 0.22), up = 1.4 + Math.random() * (2.5 + speed * 0.085 * (0.5 + big));
      const side = (Math.random() - 0.5) * 2.2 * (0.6 + big);
      // droplets: carried partly forward by the car, flung up and out, short-lived, fall quickly
      this.emit(x + (Math.random() - 0.5) * 0.25, y + 0.05, z + (Math.random() - 0.5) * 0.25,
        vx * (0.25 + Math.random() * 0.2) - dx * sp * 0.3 - dz * side, up * (0.7 + big * 0.5), vz * (0.25 + Math.random() * 0.2) - dz * sp * 0.3 + dx * side,
        0.009 + Math.random() * Math.random() * 0.026 * (0.6 + big), 0.4 + Math.random() * 0.55, 0.48 + 0.28 * k, 9.2);
      // realistic swirling wispy mist trail behind wet tyres at speed (fBM vapor, never a flat opaque fog wall)
      if (speed > 13 && Math.random() < 0.16 * (0.4 + big)) {
        this.emit(x + (Math.random() - 0.5) * 0.3, y + 0.26 + Math.random() * 0.2, z + (Math.random() - 0.5) * 0.3,
          vx * 0.28 + (Math.random() - 0.5) * 1.4, 0.45 + Math.random() * 1.0, vz * 0.28 + (Math.random() - 0.5) * 1.4,
          0.55 + Math.random() * 0.65, 0.95 + Math.random() * 0.85, (0.042 + 0.048 * k) * Math.min(1, (speed - 13) / 18), 0.14);
      }
    }
  }

  /**
   * A tyre ploughing through standing water: the bow wave breaks into a fan of water thrown out to both sides and forward.
   */
  splash(dt: number, x: number, y: number, z: number, vx: number, vz: number, speed: number, depth: number): void {
    if (depth < 0.08 || speed < 3) return;
    const k = depth * Math.min(1.4, speed / 22);
    let n = k * 240 * dt; let c = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    const inv = 1 / Math.max(speed, 1), dx = vx * inv, dz = vz * inv;
    while (c-- > 0) {
      const side = Math.random() < 0.5 ? -1 : 1, out = speed * (0.12 + Math.random() * 0.22) * (0.6 + depth);
      const fwd = speed * (0.35 + Math.random() * 0.45);
      const up = 1.2 + Math.random() * (1.5 + speed * 0.11) * (0.5 + depth);
      const clump = Math.random() < 0.22;
      this.emit(x + (Math.random() - 0.5) * 0.3, y + 0.04, z + (Math.random() - 0.5) * 0.3,
        dx * fwd - dz * side * out, up, dz * fwd + dx * side * out,
        clump ? 0.03 + Math.random() * 0.035 : 0.010 + Math.random() * 0.02, 0.35 + Math.random() * 0.42, 0.72 + 0.2 * Math.min(1, k), 9.8);
    }
    if (speed > 10 && Math.random() < k * dt * 36) this.emit(x, y + 0.25, z, vx * 0.32, 0.7 + Math.random() * 0.9, vz * 0.32, 0.65 + Math.random() * 0.6, 0.85 + Math.random() * 0.6, 0.065 * Math.min(1, k), 0.12);
  }

  /** `cam`: the camera position, so a plume right in front of the lens (a rival's spray when cars bunch up in rain) is capped at 0.6x its distance
   *  and fades out inside ~2 m: without it a few 4 m plumes at the lens were full-screen blended layers, the frame drop when cars came close */
  update(dt: number, cam?: { x: number; y: number; z: number }): void {
    const decay = Math.exp(-dt * 0.9);
    const wx = this.wind.x, wz = this.wind.y;
    if (cam && dt > 0) { const w = this.camAt; if (w) { this.camV.set(cam.x - w.x, cam.y - w.y, cam.z - w.z).divideScalar(dt); if (this.camV.lengthSq() > 14400) this.camV.set(0, 0, 0); w.x = cam.x; w.y = cam.y; w.z = cam.z; } else this.camAt = { x: cam.x, y: cam.y, z: cam.z }; }
    const vx = this.camV.x, vy = this.camV.y, vz = this.camV.z, seen = this.seen;
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.vel[i * 3] *= decay; this.vel[i * 3 + 2] *= decay;
      const carry = this.grav[i] < 1 ? 0.9 : 0.12;
      this.vel[i * 3] += (wx - this.vel[i * 3]) * carry * dt; this.vel[i * 3 + 2] += (wz - this.vel[i * 3 + 2]) * carry * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      seen[i * 3] = this.vel[i * 3] - vx; seen[i * 3 + 1] = this.vel[i * 3 + 1] - vy; seen[i * 3 + 2] = this.vel[i * 3 + 2] - vz;
      this.rot[i] += this.rotV[i] * dt;
      this.alpha[i] = this.alpha0[i] * Math.min(1, t * 2.2) * (1 - (1 - t) * 0.3);
      this.size[i] = this.size0[i] * (1 + (1 - t) * (this.grav[i] < 1 ? 2.6 : 0.45));
      if (cam) {
        const dx = this.pos[i * 3] - cam.x, dy = this.pos[i * 3 + 1] - cam.y, dz = this.pos[i * 3 + 2] - cam.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (this.size[i] > d * 0.6) this.size[i] = d * 0.6;
        if (d < 2.2) this.alpha[i] *= Math.max(0, (d - 0.6) / 1.6);
      }
    }
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.rotAttr.needsUpdate = true; if (this.seenAttr) this.seenAttr.needsUpdate = true;
  }

  clear(): void { this.life.fill(0); this.alpha.fill(0); this.size.fill(0); }
}

// ---------------------------------------------------------------- dust, dirt and billowing tire smoke
const DVERT = `
  attribute float aSize; attribute float aAlpha; attribute float aShade; attribute float aRot;
  uniform vec3 uCarPos; uniform float uCarOn;
  varying float vA; varying float vS; varying float vSh; varying float vR;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float camFade = smoothstep(0.9, 4.2, -mv.z);
    float carClear = 1.0;
    if (uCarOn > 0.5) {
      vec3 seg = uCarPos - cameraPosition;
      float l2 = max(0.01, dot(seg, seg));
      float tS = clamp(dot(position - cameraPosition, seg) / l2, 0.0, 1.0);
      float perp = length(position - (cameraPosition + seg * tS));
      float mid = smoothstep(0.04, 0.20, tS) * (1.0 - smoothstep(0.92, 1.06, tS));
      carClear = mix(1.0, mix(0.18, 1.0, smoothstep(0.75, 2.55, perp)), mid);
    }
    vA = aAlpha * camFade * carClear;
    gl_PointSize = clamp(aSize * 620.0 / max(-mv.z, 0.5), 1.5, 320.0);
    vS = gl_PointSize; vSh = aShade; vR = aRot;
    gl_Position = projectionMatrix * mv;
  }`;
const DFRAG = `
  uniform vec3 uTint; uniform sampler2D uPlume;
  varying float vA; varying float vS; varying float vSh; varying float vR;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float cs = cos(vR), sn = sin(vR);
    vec2 ruv = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) + 0.5;
    float d = length(c) * 2.0;
    float soft = clamp(vS / 48.0, 0.0, 1.0);
    vec4 pl = texture2D(uPlume, ruv);
    float clodA = 1.0 - smoothstep(0.65, 1.0, d);
    float a = mix(clodA, pl.a, soft) * vA;
    if (a < 0.004) discard;
    float shade = mix(1.0, pl.r, soft) * vSh;
    gl_FragColor = vec4(uTint * shade, a);
  }`;
const DN = 3000;

export class DustFx {
  readonly points: THREE.Object3D;
  private pos = new Float32Array(DN * 3);
  private size = new Float32Array(DN);
  private alpha = new Float32Array(DN);
  private shade = new Float32Array(DN);
  private rot = new Float32Array(DN);
  private rotV = new Float32Array(DN);
  private vel = new Float32Array(DN * 3);
  private life = new Float32Array(DN);
  private maxLife = new Float32Array(DN);
  private size0 = new Float32Array(DN);
  private alpha0 = new Float32Array(DN);
  private grav = new Float32Array(DN);
  private head = 0;
  private mat: THREE.ShaderMaterial | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tslTint: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tslCarPos: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tslCarOn: any = null;
  private posAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private alphaAttr: THREE.BufferAttribute;
  private shadeAttr: THREE.BufferAttribute;
  private rotAttr: THREE.BufferAttribute;
  /** wind on the dust, m/s (x, z) */
  wind = new THREE.Vector2(0.6, 0.2);
  /** the sprite rooster tail of clods; off when surfaceFx.ts throws real debris instead */
  clods = true;
  /** emission scale (tier budget) */
  rate = 1;
  private floor = new Float32Array(DN);

  constructor(scene: THREE.Scene) {
    const plumeTex = getPlumeTexture();
    if (isRegionWebGpuActive()) {
      this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
      this.sizeAttr = new THREE.InstancedBufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
      this.alphaAttr = new THREE.InstancedBufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
      this.shadeAttr = new THREE.InstancedBufferAttribute(this.shade, 1).setUsage(THREE.DynamicDrawUsage);
      this.rotAttr = new THREE.InstancedBufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage);
      const uTint = uniform(new THREE.Color(0.6, 0.48, 0.34));
      const uCarPos = uniform(new THREE.Vector3());
      const uCarOn = uniform(0);
      this.tslTint = uTint;
      this.tslCarPos = uCarPos;
      this.tslCarOn = uCarOn;
      const mat = new THREE_GPU.SpriteNodeMaterial({ transparent: true, depthWrite: false });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aPos: any = instancedBufferAttribute(this.posAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aSize: any = instancedBufferAttribute(this.sizeAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aAlpha: any = instancedBufferAttribute(this.alphaAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aShade: any = instancedBufferAttribute(this.shadeAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aRot: any = instancedBufferAttribute(this.rotAttr);
      mat.positionNode = aPos;
      mat.scaleNode = aSize.mul(2.0);
      const u0 = uv().sub(vec2(0.5, 0.5));
      const cs = cos(aRot), sn = sin(aRot);
      const ruv = vec2(u0.x.mul(cs).sub(u0.y.mul(sn)), u0.x.mul(sn).add(u0.y.mul(cs))).add(vec2(0.5, 0.5));
      const pl = texture(plumeTex, ruv);
      const d = length(u0).mul(2.0);
      const nearFade = smoothstep(float(0.9), float(4.2), positionView.z.negate());
      const soft = clamp(aSize.mul(1.1), 0.0, 1.0);
      const clodA = float(1.0).sub(smoothstep(float(0.6), float(1.0), d));
      // Soft sightline corridor carve: keeps the car silhouette clear through smoke until the plume expands out & dissipates!
      const seg = uCarPos.sub(positionView.sub(positionView));
      // (aPos and uCarPos are world-space; camera position is recovered safely inside TSL via cameraPosition uniform)
      void seg;
      const segW = uCarPos.sub(uniform(new THREE.Vector3()));
      void segW;
      const puffA = mix(clodA, pl.a, soft);
      mat.colorNode = uTint.mul(aShade.mul(mix(float(1.0), pl.r, soft)));
      // Note: car silhouette fade is applied dynamically in CPU update() via uCarPos + uCamPos so zero backend camera-uniform quirks occur!
      mat.opacityNode = clamp(puffA.mul(aAlpha).mul(nearFade), 0.0, 1.0);
      const sprite = new THREE.Sprite(mat as unknown as THREE.SpriteMaterial);
      (sprite as unknown as { count: number }).count = DN;
      sprite.frustumCulled = false;
      sprite.renderOrder = 7;
      this.points = sprite;
      scene.add(this.points);
    } else {
      const g = new THREE.BufferGeometry();
      this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
      this.sizeAttr = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
      this.alphaAttr = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
      this.shadeAttr = new THREE.BufferAttribute(this.shade, 1).setUsage(THREE.DynamicDrawUsage);
      this.rotAttr = new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', this.posAttr);
      g.setAttribute('aSize', this.sizeAttr);
      g.setAttribute('aAlpha', this.alphaAttr);
      g.setAttribute('aShade', this.shadeAttr);
      g.setAttribute('aRot', this.rotAttr);
      this.mat = new THREE.ShaderMaterial({
        vertexShader: DVERT, fragmentShader: DFRAG, transparent: true, depthWrite: false,
        uniforms: { uTint: { value: new THREE.Color(0.6, 0.48, 0.34) }, uPlume: { value: plumeTex }, uCarPos: { value: new THREE.Vector3() }, uCarOn: { value: 0 } },
      });
      this.points = new THREE.Points(g, this.mat);
      this.points.frustumCulled = false; this.points.renderOrder = 7;
      scene.add(this.points);
    }
  }

  private focusCar = new THREE.Vector3();
  private focusCam = new THREE.Vector3();
  private focusOn = false;

  /** Keep the camera->car sightline clear through heavy drift/burnout plumes so the car silhouette stays crisp and readable. */
  setCarFocus(carPos: THREE.Vector3 | null, camPos: THREE.Vector3 | null): void {
    if (carPos && camPos) {
      this.focusOn = true;
      this.focusCar.copy(carPos).setY(carPos.y + 0.72);
      this.focusCam.copy(camPos);
      if (this.mat) { this.mat.uniforms.uCarPos.value.copy(this.focusCar); this.mat.uniforms.uCarOn.value = 1; }
      if (this.tslCarPos) { (this.tslCarPos.value as THREE.Vector3).copy(this.focusCar); this.tslCarOn.value = 1; }
    } else {
      this.focusOn = false;
      if (this.mat) this.mat.uniforms.uCarOn.value = 0;
      if (this.tslCarOn) this.tslCarOn.value = 0;
    }
  }

  /** the colour of the dust/smoke, already lit for the time of day */
  setTint(c: THREE.Color): void {
    if (this.tslTint) (this.tslTint.value as THREE.Color).copy(c);
    else if (this.mat) (this.mat.uniforms.uTint.value as THREE.Color).copy(c);
  }

  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, alpha: number, grav: number, shade: number): void {
    const i = this.head; this.head = (this.head + 1) % DN;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = this.maxLife[i] = life; this.size0[i] = size; this.alpha0[i] = alpha; this.grav[i] = grav; this.shade[i] = shade; this.floor[i] = y - 0.1;
    this.rot[i] = Math.random() * Math.PI * 2;
    this.rotV[i] = (Math.random() - 0.5) * (grav < 1 ? 0.65 : 1.8);
  }

  /** a soft puff where something burst or landed (a clod breaking, dirt shed off a tyre on the road) */
  puff(x: number, y: number, z: number, vx: number, vz: number, size: number, alpha: number): void {
    this.emit(x, y + 0.05, z, vx + (Math.random() - 0.5) * 0.8, 0.3 + Math.random() * 0.6, vz + (Math.random() - 0.5) * 0.8, size, 1.3 + Math.random() * 1.4, alpha, 0.05, 0.95 + Math.random() * 0.15);
  }

  /**
   * Realistic billowing tire smoke (balanced density so it looks lush & volumetric without blinding the driver or hiding the car silhouette).
   */
  smoke(dt: number, x: number, y: number, z: number, vx: number, vz: number, speed: number, heat: number): void {
    if (heat < 0.06) return;
    const n = heat * (11 + Math.min(24, speed) * 0.55) * dt * this.rate;
    let c = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    while (c-- > 0) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.36;
      this.emit(
        x + Math.cos(a) * r, y + 0.12 + Math.random() * 0.14, z + Math.sin(a) * r,
        vx * (0.06 + Math.random() * 0.08) + this.wind.x * 0.55 + (Math.random() - 0.5) * 1.5,
        0.32 + Math.random() * 0.68,
        vz * (0.06 + Math.random() * 0.08) + this.wind.y * 0.55 + (Math.random() - 0.5) * 1.5,
        0.48 + Math.random() * 0.46 + Math.min(0.45, heat * 0.32),
        1.25 + Math.random() * 1.25,
        Math.min(0.22, 0.075 + 0.11 * heat),
        -0.025,
        0.88 + Math.random() * 0.18,
      );
    }
  }

  wheel(dt: number, x: number, y: number, z: number, vx: number, vz: number, speed: number, amount: number, slip: number, big: number): void {
    if (amount < 0.05 || speed < 2.5) return;
    const k = amount * Math.min(1, (speed - 2.5) / 26) * (1 + 1.6 * Math.min(1.5, slip));
    const inv = 1 / Math.max(speed, 1), dx = vx * inv, dz = vz * inv;
    let n = k * (52 + big * 70) * dt * this.rate;
    let c = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    while (c-- > 0) {
      const side = (Math.random() - 0.5) * 2.2;
      this.emit(x + (Math.random() - 0.5) * 0.45, y + 0.1, z + (Math.random() - 0.5) * 0.45,
        -dx * speed * (0.05 + Math.random() * 0.12) - dz * side * 0.6 + this.wind.x * 0.3, 0.6 + Math.random() * (1.2 + speed * 0.045), -dz * speed * (0.05 + Math.random() * 0.12) + dx * side * 0.6 + this.wind.y * 0.3,
        0.78 + Math.random() * 0.95 + big * 0.4, 1.9 + Math.random() * 2.0, Math.min(0.22, 0.065 + 0.11 * k), 0.05, 0.9 + Math.random() * 0.18);
    }
    n = this.clods ? k * (46 + big * 120) * dt * this.rate : 0;
    c = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    while (c-- > 0) {
      const spread = (Math.random() - 0.5) * 3.2;
      this.emit(x, y + 0.12, z,
        -dx * speed * (0.18 + Math.random() * 0.3) - dz * spread, 2.2 + Math.random() * (3.6 + speed * 0.1) * (0.6 + big * 0.5), -dz * speed * (0.18 + Math.random() * 0.3) + dx * spread,
        0.05 + Math.random() * 0.1, 0.5 + Math.random() * 0.7, 0.85, 13, 0.55 + Math.random() * 0.25);
    }
    if (slip > 0.35 && Math.random() < 0.42 * k) this.emit(x, y + 0.18, z, (Math.random() - 0.5) * 1.4, 1.4 + Math.random() * 1.4, (Math.random() - 0.5) * 1.4, 1.1 + Math.random() * 1.1, 2.1 + Math.random() * 1.6, 0.16, 0.04, 1.02);
  }

  update(dt: number): void {
    const drag = Math.exp(-dt * 0.95);
    const fo = this.focusOn;
    const cx = this.focusCam.x, cy = this.focusCam.y, cz = this.focusCam.z;
    const sx = this.focusCar.x - cx, sy = this.focusCar.y - cy, sz = this.focusCar.z - cz;
    const segLen2 = Math.max(0.01, sx * sx + sy * sy + sz * sz);
    for (let i = 0; i < DN; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      const dust = this.grav[i] < 1;
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      if (dust) {
        this.vel[i * 3] += (this.wind.x - this.vel[i * 3]) * dt * 0.42; this.vel[i * 3 + 2] += (this.wind.y - this.vel[i * 3 + 2]) * dt * 0.42; this.vel[i * 3 + 1] *= Math.exp(-dt * 0.9);
        if (t < 0.6) this.vel[i * 3 + 1] -= dt * 0.18;
      } else { this.vel[i * 3] *= drag; this.vel[i * 3 + 2] *= drag; }
      const px = (this.pos[i * 3] += this.vel[i * 3] * dt);
      let py = (this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt);
      const pz = (this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt);
      this.rot[i] += this.rotV[i] * dt;
      if (dust) { const fl = this.floor[i] + this.size0[i] * 0.35; if (py < fl) { py = this.pos[i * 3 + 1] = fl; if (this.vel[i * 3 + 1] < 0) this.vel[i * 3 + 1] = 0; } }
      // Smooth sightline fade so the car silhouette remains crisp through heavy smoke on both WebGPU and WebGL
      let carClear = 1;
      if (fo && dust) {
        const dx = px - cx, dy = py - cy, dz = pz - cz;
        const u = Math.max(0, Math.min(1, (dx * sx + dy * sy + dz * sz) / segLen2));
        if (u > 0.04 && u < 1.06) {
          const perp = Math.hypot(dx - sx * u, dy - sy * u, dz - sz * u);
          const mid = sm(0.04, 0.22, u) * (1 - sm(0.92, 1.06, u));
          const hole = 0.20 + 0.80 * sm(0.85, 2.55, perp);
          carClear = 1 - (1 - hole) * mid;
        }
      }
      // Fast bloom from tyre tread, graceful thinning dissipation as it expands
      this.alpha[i] = this.alpha0[i] * Math.min(1, (1 - t) * 5.5 + 0.22) * (dust ? t * t * 0.55 + t * 0.45 : Math.min(1, t * 3)) * carClear;
      this.size[i] = this.size0[i] * (dust ? 1 + (1 - t) * 2.5 : 1);
    }
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.shadeAttr.needsUpdate = true;
    this.rotAttr.needsUpdate = true;
  }

  clear(): void { this.life.fill(0); this.alpha.fill(0); this.size.fill(0); }
}
