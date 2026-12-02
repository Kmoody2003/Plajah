// Off-road surface effects: what a tyre really throws and leaves behind.
//  - DebrisFx: pooled, instanced rocks, dirt clods, grass clippings and mud, each with real ballistics: gravity, quadratic air drag against the wind
//    (k = rho*Cd*A / 2m, so a pebble flies and a grass clipping flutters), bounces with per-material restitution and friction, then rests and sinks.
//    Lit and shadow-receiving like the world (MeshStandardMaterial on InstancedMesh, both renderers).
//  - Camera hits: airborne debris whose path passes through the chase camera's lens hits it (a grit chip, a mud splat, a grass smear).
//  - LensDirt: a small canvas texture composited in the existing cinematic pass (one texture tap): a dust film that builds while dust is being kicked
//    up, smudges, and the splats from hits; all of it clears once the car is back on pavement and out of the dust.
//  - TyreMarks: rubber marks on asphalt where a tyre slides, spins or locks, and brown tracks where tyres still carry dirt from coming off the loose.
//  - BodyMud: mud spatter that builds up on a car body in the derby bowls: surface points are found once per car by raycasting (spread over frames),
//    then a mud hit snaps to the nearest one, so there are no raycasts while racing.
// Budget (Intel iGPU): every system is a fixed pool sized by tier, dead particles cost nothing (the live list is compacted), ground queries are cached.
import * as THREE from 'three';

export type FxTier = 'low' | 'mid' | 'high';
export type LooseSurface = 'gravel' | 'sand' | 'grass' | 'mud';

const enum K { Rock = 0, Clod = 1, Grass = 2, Mud = 3 }
const KINDS = 4;
const G = 9.81;
/** drag constant k (1/m) per kind: a = -k |v_rel| v_rel. Pebble ~1.5 cm (granite), clod ~3 cm (dry soil), clipping (tumbling leaf), wet mud ~3 cm */
const DRAG = [0.012, 0.02, 0.9, 0.009];
const RESTITUTION = [0.38, 0.14, 0, 0];
const TIER_MAX: Record<FxTier, number> = { low: 420, mid: 800, high: 1500 };
const TIER_RATE: Record<FxTier, number> = { low: 0.5, mid: 0.75, high: 1 };

const rnd = Math.random;

function jitterGeo(g: THREE.BufferGeometry, amt: number, sy = 1): THREE.BufferGeometry {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let j = seen.get(key);
    if (!j) { j = [1 + (rnd() - 0.5) * amt, 1 + (rnd() - 0.5) * amt, 1 + (rnd() - 0.5) * amt]; seen.set(key, j); }
    p.setXYZ(i, p.getX(i) * j[0], p.getY(i) * j[1] * sy, p.getZ(i) * j[2]);
  }
  g.computeVertexNormals();
  return g;
}

export interface LensHit { kind: 'grit' | 'mud' | 'grass'; u: number; v: number; size: number }
export interface DebrisBody { x: number; y: number; z: number; yaw: number; hw: number; hl: number; h: number; id: string }

export class DebrisFx {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private max: number;
  private n = 0;                                   // live particles occupy [0, n)
  private kind: Uint8Array; private rest: Uint8Array;
  private p: Float32Array; private v: Float32Array; private rot: Float32Array; private spin: Float32Array;
  private size: Float32Array; private life: Float32Array; private age: Float32Array; private col: Float32Array;
  private gy: Float32Array; private gx: Float32Array; private gz: Float32Array;   // cached ground height and where it was sampled
  private owner: string[];
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private s = new THREE.Vector3(); private t = new THREE.Vector3();
  private c = new THREE.Color(); private pr = new THREE.Vector3();
  private camPrev = new THREE.Vector3(); private hasCam = false;
  wind = new THREE.Vector2(0.6, 0.2);
  rate: number;
  lensHits: LensHit[] = [];
  bodyHits: { id: string; x: number; y: number; z: number; size: number }[] = [];
  bodies: DebrisBody[] = [];
  /** seconds the bodies list stays valid; whoever fills it refreshes this every frame */
  bodiesTtl = 0;
  /** called when a dry clod bursts on landing: a puff of dust there */
  onCrumble: ((x: number, y: number, z: number) => void) | null = null;

  constructor(scene: THREE.Scene, tier: FxTier, private ground: (x: number, z: number) => number) {
    this.max = TIER_MAX[tier]; this.rate = TIER_RATE[tier];
    const M = this.max;
    this.kind = new Uint8Array(M); this.rest = new Uint8Array(M);
    this.p = new Float32Array(M * 3); this.v = new Float32Array(M * 3); this.rot = new Float32Array(M * 3); this.spin = new Float32Array(M * 3);
    this.size = new Float32Array(M); this.life = new Float32Array(M); this.age = new Float32Array(M); this.col = new Float32Array(M * 3);
    this.gy = new Float32Array(M); this.gx = new Float32Array(M); this.gz = new Float32Array(M);
    this.owner = new Array(M).fill('');
    const geos = [
      jitterGeo(new THREE.IcosahedronGeometry(1, 0), 0.5),
      jitterGeo(new THREE.DodecahedronGeometry(1, 0), 0.6, 0.7),
      (() => { const g = new THREE.PlaneGeometry(0.16, 1, 1, 2); const p = g.getAttribute('position') as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) p.setZ(i, 0.08 * Math.sin(p.getY(i) * 3)); g.computeVertexNormals(); return g; })(),
      jitterGeo(new THREE.IcosahedronGeometry(1, 1), 0.45, 0.8),
    ];
    const mats = [
      new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0 }),
      new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }),
      new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0 }),           // wet: a sheen
    ];
    for (let k = 0; k < KINDS; k++) {
      const im = new THREE.InstancedMesh(geos[k], mats[k], Math.ceil(M * (k === K.Mud ? 0.9 : 0.7)));
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, new THREE.Color(1, 1, 1)); im.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      im.count = 0; im.frustumCulled = false; im.receiveShadow = true; im.castShadow = tier === 'high';
      im.name = 'surfaceFx-debris-' + k;
      this.meshes.push(im); this.group.add(im);
    }
    this.group.name = 'surfaceFx debris';
    scene.add(this.group);
  }

  get live(): number { return this.n; }

  emit(kind: K, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, r: number, g: number, b: number, life: number, owner: string, groundY: number): void {
    let i = this.n;
    if (i >= this.max) {                                                   // full: recycle the oldest resting piece among a few picked at random
      i = (rnd() * this.max) | 0;
      for (let k = 0, best = -1; k < 8; k++) { const j = (rnd() * this.max) | 0, sc = this.rest[j] ? this.age[j] + 100 : this.age[j]; if (sc > best) { best = sc; i = j; } }
    } else this.n++;
    this.kind[i] = kind; this.rest[i] = 0; this.owner[i] = owner;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.rot[i * 3] = rnd() * 6.28; this.rot[i * 3 + 1] = rnd() * 6.28; this.rot[i * 3 + 2] = rnd() * 6.28;
    const sp = kind === K.Grass ? 14 : kind === K.Mud ? 6 : 22;
    this.spin[i * 3] = (rnd() - 0.5) * sp; this.spin[i * 3 + 1] = (rnd() - 0.5) * sp; this.spin[i * 3 + 2] = (rnd() - 0.5) * sp;
    this.size[i] = size; this.life[i] = life; this.age[i] = 0;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
    this.gy[i] = groundY; this.gx[i] = x; this.gz[i] = z;
  }

  private kill(i: number): void {
    const j = --this.n;
    if (i === j) return;
    this.kind[i] = this.kind[j]; this.rest[i] = this.rest[j]; this.owner[i] = this.owner[j];
    for (let a = 0; a < 3; a++) {
      this.p[i * 3 + a] = this.p[j * 3 + a]; this.v[i * 3 + a] = this.v[j * 3 + a]; this.rot[i * 3 + a] = this.rot[j * 3 + a];
      this.spin[i * 3 + a] = this.spin[j * 3 + a]; this.col[i * 3 + a] = this.col[j * 3 + a];
    }
    this.size[i] = this.size[j]; this.life[i] = this.life[j]; this.age[i] = this.age[j];
    this.gy[i] = this.gy[j]; this.gx[i] = this.gx[j]; this.gz[i] = this.gz[j];
  }

  /**
   * One tyre on loose ground this frame. slip 0..1.5 (sideways slide + wheelspin), spin 0..1 (wheelspin alone digs and throws hardest), wet 0..1.
   * vx/vz the car's velocity; big: driven/heavier tyre. Particles leave the tread with the car's motion minus what the spinning tread flings back.
   */
  wheel(dt: number, surf: LooseSurface, x: number, y: number, z: number, vx: number, vz: number, speed: number, slip: number, spin: number, wet: number, big: number, owner: string, rateMul = 1): void {
    const work = Math.min(1, Math.max(0, speed - 1.5) / 20) * (0.35 + 1.4 * Math.min(1.5, slip)) + spin * 0.8;
    if (work < 0.05) return;
    const base = surf === 'mud' ? 70 : surf === 'gravel' ? 60 : surf === 'grass' ? 40 : 34;
    const n = work * base * (0.7 + big * 0.6) * dt * this.rate * rateMul;
    let c = Math.floor(n) + (rnd() < n - Math.floor(n) ? 1 : 0);
    const inv = 1 / Math.max(speed, 1), dx = speed > 0.5 ? vx * inv : 0, dz = speed > 0.5 ? vz * inv : 0;
    const fling = speed * (0.06 + 0.2 * Math.min(1.5, slip)) + spin * 9;   // how fast the tread throws material back, relative to the car
    while (c-- > 0) {
      const roll = rnd();
      let kind: K, sz: number, r: number, g: number, b: number, life: number;
      if (surf === 'mud' || (wet > 0.6 && surf !== 'sand' && roll < wet * 0.7)) {
        kind = roll < 0.85 || surf === 'mud' ? K.Mud : K.Clod; sz = 0.025 + rnd() * 0.05; const d = 0.75 + rnd() * 0.3; r = 0.2 * d; g = 0.14 * d; b = 0.09 * d; life = 5 + rnd() * 6;
      } else if (surf === 'gravel') {
        if (roll < 0.6) { kind = K.Rock; sz = 0.012 + rnd() * rnd() * 0.035; const d = 0.5 + rnd() * 0.45; r = 0.62 * d; g = 0.58 * d; b = 0.52 * d; }
        else { kind = K.Clod; sz = 0.02 + rnd() * 0.04; const d = 0.7 + rnd() * 0.3; r = 0.48 * d; g = 0.36 * d; b = 0.24 * d; }
        life = 4 + rnd() * 5;
      } else if (surf === 'grass') {
        if (roll < 0.58) { kind = K.Grass; sz = 0.05 + rnd() * 0.07; const d = 0.7 + rnd() * 0.35; r = 0.2 * d; g = 0.34 * d; b = 0.1 * d; }
        else if (roll < 0.9) { kind = K.Clod; sz = 0.02 + rnd() * 0.045; const d = 0.65 + rnd() * 0.3; r = 0.3 * d; g = 0.22 * d; b = 0.14 * d; }   // turf and topsoil
        else { kind = K.Rock; sz = 0.01 + rnd() * 0.02; const d = 0.5 + rnd() * 0.4; r = 0.55 * d; g = 0.52 * d; b = 0.48 * d; }
        life = 3 + rnd() * 4;
      } else {                                                                                                             // sand: damp clumps that burst
        kind = K.Clod; sz = 0.012 + rnd() * 0.025; const d = 0.8 + rnd() * 0.2; r = 0.76 * d; g = 0.66 * d; b = 0.48 * d; life = 2 + rnd() * 2;
      }
      const carry = 0.35 + rnd() * 0.4;                                                     // how much of the car's speed it keeps
      const back = fling * (0.5 + rnd() * 0.8);
      const side = (rnd() - 0.5) * (1.6 + slip * 3.2);
      // the tread lifts material at 20-60 degrees: vertical speed scales with how fast the tread moves, most of it low, some of it a high rooster tail
      const lift = rnd(), up = 1.0 + lift * Math.sqrt(lift) * (1.8 + speed * 0.42 + spin * 5) * (kind === K.Grass ? 0.85 : 1);
      this.emit(kind, x + (rnd() - 0.5) * 0.3, y + 0.06 + rnd() * 0.12, z + (rnd() - 0.5) * 0.3,
        vx * carry - dx * back - dz * side, up, vz * carry - dz * back + dx * side, sz, r, g, b, life, owner, y);
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    const step = Math.min(dt, 0.05);
    const cam = camera.position;
    if (!this.hasCam) { this.camPrev.copy(cam); this.hasCam = true; }
    const counts = [0, 0, 0, 0];
    const wx = this.wind.x, wz = this.wind.y;
    let lensBudget = 3;
    this.bodiesTtl -= step; if (this.bodiesTtl <= 0) this.bodies.length = 0;
    for (let i = 0; i < this.n; i++) {
      this.age[i] += step;
      const k = this.kind[i];
      const o = i * 3;
      let x = this.p[o], y = this.p[o + 1], z = this.p[o + 2];
      const sz = this.size[i];
      if (!this.rest[i]) {
        const px = x, py = y, pz = z;
        let vx = this.v[o], vy = this.v[o + 1], vz = this.v[o + 2];
        // quadratic drag against the moving air, implicit so a light clipping never overshoots
        const rx = vx - wx, rz = vz - wz, rs = Math.sqrt(rx * rx + vy * vy + rz * rz);
        const f = 1 / (1 + DRAG[k] * (0.015 / Math.max(0.008, sz)) * rs * step);
        vx = wx + rx * f; vz = wz + rz * f; vy *= f;
        vy -= G * step;
        if (k === K.Grass) { vx += (rnd() - 0.5) * 9 * step; vz += (rnd() - 0.5) * 9 * step; }   // a clipping flutters as it tumbles
        x += vx * step; y += vy * step; z += vz * step;
        this.rot[o] += this.spin[o] * step; this.rot[o + 1] += this.spin[o + 1] * step; this.rot[o + 2] += this.spin[o + 2] * step;
        // the ground under it: re-sampled only once it has moved a metre from the last sample
        if ((x - this.gx[i]) ** 2 + (z - this.gz[i]) ** 2 > 1 && y < this.gy[i] + 2.5) { this.gy[i] = this.ground(x, z); this.gx[i] = x; this.gz[i] = z; }
        const floor = this.gy[i] + sz * 0.6;
        if (y < floor && vy < 0) {
          const impact = -vy;
          y = floor;
          if (k === K.Clod && impact > 3.2 && rnd() < 0.55) { this.onCrumble?.(x, y, z); this.kill(i); i--; continue; }   // dry soil bursts
          if (k === K.Rock || k === K.Clod) {
            vy = impact * RESTITUTION[k] * (0.6 + rnd() * 0.6);
            const fr = k === K.Rock ? 0.55 : 0.35; vx *= fr; vz *= fr;
            vx += (rnd() - 0.5) * impact * 0.25; vz += (rnd() - 0.5) * impact * 0.25;       // an irregular stone kicks sideways
            this.spin[o] *= 0.5; this.spin[o + 2] *= 0.5;
            if (vy < 0.7) this.rest[i] = 1;
          } else {
            this.rest[i] = 1;                                                                // grass lies where it lands, mud splats and sticks
            this.rot[o] = k === K.Grass ? Math.PI / 2 : 0; this.rot[o + 2] = 0;
            if (k === K.Mud) { this.size[i] = sz * (1 + Math.min(1.2, impact * 0.12)); }
          }
          if (this.rest[i]) { vx = vy = vz = 0; this.life[i] = Math.min(this.life[i], this.age[i] + 2.5 + rnd() * (k === K.Mud ? 9 : 5)); }
        }
        this.v[o] = vx; this.v[o + 1] = vy; this.v[o + 2] = vz;
        // through the lens? closest approach of the path (relative to the moving camera) to the lens
        if (lensBudget > 0 && this.age[i] > 0.05) {
          const ax = px - this.camPrev.x, ay = py - this.camPrev.y, az = pz - this.camPrev.z;
          const bx = x - cam.x, by = y - cam.y, bz = z - cam.z;
          const sx = bx - ax, sy = by - ay, sz2 = bz - az, ss = sx * sx + sy * sy + sz2 * sz2;
          const tt = ss > 1e-8 ? Math.max(0, Math.min(1, -(ax * sx + ay * sy + az * sz2) / ss)) : 1;
          const cx = ax + sx * tt, cy = ay + sy * tt, cz = az + sz2 * tt;
          if (cx * cx + cy * cy + cz * cz < 0.42 * 0.42) {
            this.pr.set(cam.x + cx * 3, cam.y + cy * 3, cam.z + cz * 3);
            this.t.set(0, 0, -1).applyQuaternion(camera.quaternion);
            this.pr.addScaledVector(this.t, 0.8).project(camera);
            const u = Math.max(0.03, Math.min(0.97, this.pr.x * 0.5 + 0.5)), v = Math.max(0.03, Math.min(0.97, this.pr.y * 0.5 + 0.5));
            this.lensHits.push({ kind: k === K.Mud ? 'mud' : k === K.Grass ? 'grass' : 'grit', u, v, size: sz });
            lensBudget--; this.kill(i); i--; continue;
          }
        }
        // into a car body (derby mud)
        if (k === K.Mud && this.bodies.length) {
          let hit = false;
          for (const B of this.bodies) {
            if (B.id === this.owner[i] && this.age[i] < 0.3) continue;
            const ddx = x - B.x, ddz = z - B.z;
            if (ddx * ddx + ddz * ddz > (B.hl + 0.6) ** 2) continue;
            const sn = Math.sin(B.yaw), cs = Math.cos(B.yaw);
            const lx = ddx * cs - ddz * sn, lz = ddx * sn + ddz * cs;
            if (Math.abs(lx) < B.hw && Math.abs(lz) < B.hl && y > B.y + 0.15 && y < B.y + B.h) { this.bodyHits.push({ id: B.id, x, y, z, size: sz }); hit = true; break; }
          }
          if (hit) { this.kill(i); i--; continue; }
        }
      }
      if (this.age[i] >= this.life[i]) { this.kill(i); i--; continue; }
      this.p[o] = x; this.p[o + 1] = y; this.p[o + 2] = z;
      // resting debris settles into the ground over its last second
      const fade = Math.min(1, (this.life[i] - this.age[i]) / 1.0);
      const s = this.size[i] * (0.35 + 0.65 * fade);
      const mesh = this.meshes[k], ci = counts[k];
      if (ci >= mesh.instanceMatrix.count) continue;
      this.e.set(this.rot[o], this.rot[o + 1], this.rot[o + 2]);
      this.q.setFromEuler(this.e);
      if (k === K.Mud && this.rest[i]) this.s.set(s * 1.5, s * 0.3, s * 1.5);
      else if (k === K.Grass) this.s.set(s, s, s);
      else this.s.set(s, s, s);
      this.t.set(x, y - (1 - fade) * s * 0.5, z);
      this.m4.compose(this.t, this.q, this.s);
      mesh.setMatrixAt(ci, this.m4);
      this.c.setRGB(this.col[o], this.col[o + 1], this.col[o + 2]);
      if (k === K.Mud && this.rest[i]) this.c.multiplyScalar(0.72);
      mesh.setColorAt(ci, this.c);
      counts[k] = ci + 1;
    }
    for (let k = 0; k < KINDS; k++) {
      const m = this.meshes[k];
      m.count = counts[k];
      if (counts[k]) { m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
    }
    this.camPrev.copy(cam);
  }

  clear(): void { this.n = 0; for (const m of this.meshes) m.count = 0; this.lensHits.length = 0; this.bodyHits.length = 0; }
}

// ---------------------------------------------------------------- lens dirt
interface Splat { kind: 'grit' | 'mud' | 'grass' | 'smudge' | 'bug'; x: number; y: number; r: number; a: number; rot: number; seed: number; age: number }

/** The camera lens's own dirt: drawn into a small canvas at ~12 Hz only while something changes, sampled once per pixel in the post pass. */
export class LensDirt {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private film = 0;                           // the dust film over the whole lens 0..1
  /** road grime: the oily film and fine spray dirt a lens collects over a race on ANY road; pavement doesn't clear it, only steady rain streaks it off */
  private grime = 0;
  private grimeDrawn = 0;
  private grimePattern: HTMLCanvasElement | null = null;
  private splats: Splat[] = [];
  private filmPattern: HTMLCanvasElement;
  private redraw = 0;
  private dirty = true;
  /** 0 when the lens is perfectly clean (the post pass can skip it) */
  amount = 0;
  enabled = true;
  dustColor = new THREE.Color(0.62, 0.5, 0.36);
  private W: number; private H: number;

  constructor(tier: FxTier) {
    this.W = tier === 'high' ? 512 : 384; this.H = Math.round(this.W * 9 / 16);
    this.canvas = document.createElement('canvas'); this.canvas.width = this.W; this.canvas.height = this.H;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.minFilter = THREE.LinearFilter; this.texture.magFilter = THREE.LinearFilter; this.texture.generateMipmaps = false;
    this.filmPattern = this.makeFilm();
  }

  /** a clean lens (a new race, a reset) */
  clean(): void { this.film = 0; this.grime = 0; this.splats.length = 0; this.amount = 0; this.dirty = true; }

  /** the grime film: the film pattern tinted a grey road brown, made once */
  private grimeLayer(): HTMLCanvasElement {
    if (this.grimePattern) return this.grimePattern;
    const c = document.createElement('canvas'); c.width = this.W; c.height = this.H;
    const x = c.getContext('2d')!;
    x.drawImage(this.filmPattern, 0, 0);
    x.globalCompositeOperation = 'source-in'; x.fillStyle = 'rgb(96,90,80)'; x.fillRect(0, 0, this.W, this.H);
    this.grimePattern = c;
    return c;
  }

  /** a lens film: fine blotchy grime, heavier towards the edges and the bottom where it collects, a few streaks the airflow drew */
  private makeFilm(): HTMLCanvasElement {
    const c = document.createElement('canvas'); c.width = this.W; c.height = this.H;
    const x = c.getContext('2d')!;
    const W = this.W, H = this.H;
    for (let i = 0; i < 900; i++) {
      const px = rnd() * W, py = rnd() * H;
      const ex = Math.abs(px / W - 0.5) * 2, ey = py / H;                     // edge and bottom weighting
      const w = 0.15 + 0.85 * Math.max(ex * ex, ey * ey * 0.9);
      if (rnd() > w) continue;
      const r = 1 + rnd() * rnd() * 14 * (W / 384);
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      const a = (0.05 + rnd() * 0.25) * w;
      g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, 6.283); x.fill();
    }
    x.strokeStyle = 'rgba(255,255,255,0.07)'; x.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const sy = rnd() * H, sx = rnd() < 0.5 ? rnd() * W * 0.3 : W - rnd() * W * 0.3;
      x.lineWidth = 2 + rnd() * 6 * (W / 384);
      x.beginPath(); x.moveTo(sx, sy); x.quadraticCurveTo(sx + (rnd() - 0.5) * 40, sy + 20, sx + (rnd() - 0.5) * 60, sy + 30 + rnd() * 40); x.stroke();
    }
    return c;
  }

  private lastHit = { grit: -9, mud: -9, grass: -9 };
  private clock = 0;
  hit(h: LensHit): void {
    if (!this.enabled) return;
    // most grit glances off the glass: only now and then does a grain leave a chip, and a lens holds only a few at once
    const gap = h.kind === 'grit' ? 0.7 : h.kind === 'grass' ? 0.6 : 0.55;
    if (this.clock - this.lastHit[h.kind] < gap) return;
    if (h.kind === 'grit' && (rnd() < 0.5 || this.splats.filter((s) => s.kind === 'grit').length >= 8)) return;
    if (h.kind === 'mud' && this.splats.filter((s) => s.kind === 'mud').length >= 9) return;
    this.lastHit[h.kind] = this.clock;
    if (this.splats.length > 34) this.splats.shift();
    const W = this.W;
    const base = h.kind === 'mud' ? 0.018 + h.size * 0.5 : h.kind === 'grass' ? 0.02 + h.size * 0.3 : 0.0025 + h.size * 0.08;
    this.splats.push({ kind: h.kind, x: h.u * W, y: (1 - h.v) * this.H, r: base * W * (0.7 + rnd() * 0.6), a: 1, rot: rnd() * 6.283, seed: rnd() * 1000, age: 0 });
    this.dirty = true;
  }

  /** exposure 0..1: dust in the air the camera is driving through; clean: the car is on pavement and out of the dust; rain washes it */
  update(dt: number, exposure: number, clean: boolean, speed: number, rain: number, active: boolean): void {
    const step = Math.min(dt, 0.1);
    this.clock += step;
    if (!this.enabled || !active) {
      if (this.amount > 0) { this.film = 0; this.splats = this.splats.filter((s) => s.kind === 'bug'); this.amount = 0; this.dirty = true; }   // the grime and the bugs wait on the glass
    } else {
      const f0 = this.film;
      this.film += exposure * step * 0.22 * (1 - this.film);
      // road grime builds slowly with distance driven (faster in the wet: every car's spray carries road dirt), to a light film after a few
      // laps, never a blindfold; a downpour slowly washes it
      const road = speed > 10 ? (0.0006 + rain * 0.0022) * Math.min(2, speed / 30) : 0;
      this.grime = Math.max(0, Math.min(0.32, this.grime + step * road * (1 - this.grime / 0.32) - this.grime * step * Math.max(0, rain - 0.5) * 0.01));
      if (Math.abs(this.grime - this.grimeDrawn) > 0.004) { this.grimeDrawn = this.grime; this.dirty = true; }
      // insects: a dry evening at speed, now and then one hits the glass
      if (rain < 0.1 && speed > 24 && rnd() < step * 0.01 * (speed / 30) && this.splats.filter((s) => s.kind === 'bug').length < 6) {
        this.splats.push({ kind: 'bug', x: rnd() * this.W, y: this.H * (0.1 + rnd() * 0.8), r: this.W * (0.004 + rnd() * 0.006), a: 1, rot: rnd() * 6.283, seed: rnd() * 1000, age: 0 });
        this.dirty = true;
      }
      const clearRate = clean ? 0.32 + Math.min(speed, 40) * 0.006 + rain * 0.5 : rain * 0.25;
      this.film = Math.max(0, this.film - this.film * clearRate * step - (clean ? 0.004 : 0));
      // dust collecting on a wet patch of glass drags into a smudge
      if (exposure > 0.35 && this.film > 0.3 && rnd() < step * 0.6 * exposure && this.splats.length < 34) {
        this.splats.push({ kind: 'smudge', x: rnd() * this.W, y: this.H * (0.35 + rnd() * 0.65), r: this.W * (0.04 + rnd() * 0.06), a: 0.01, rot: (rnd() - 0.5) * 0.8, seed: rnd() * 1000, age: 0 });
      }
      for (const s of this.splats) {
        s.age += step;
        if (s.kind === 'smudge' && !clean) s.a = Math.min(0.9, s.a + step * 0.25);
        if (s.kind === 'grit' && s.age > 4) s.a -= step * 0.2;                                          // a speck of grit gets blown off in time
        if (s.kind === 'bug') { if (rain > 0.3) s.a -= step * 0.05; continue; }                          // a bug stays put (only rain softens it)
        if (clean || rain > 0.3) s.a -= step * (s.kind === 'mud' ? 0.22 : 0.4) * (1 + Math.min(speed, 40) / 30 + rain);
        if (s.kind === 'mud' && s.age < 2.5) s.y += step * 3 * (this.W / 384);                         // wet mud creeps down the glass before it sets
      }
      const n0 = this.splats.length;
      this.splats = this.splats.filter((s) => s.a > 0.01);
      if (n0 !== this.splats.length || Math.abs(f0 - this.film) > 1e-4 || this.splats.length) this.dirty = true;
      this.amount = this.film + this.grime + this.splats.length * 0.05;
      if (this.amount < 0.004) this.amount = 0;
    }
    this.redraw -= step;
    if (this.dirty && this.redraw <= 0) { this.draw(); this.redraw = 1 / 12; this.dirty = false; }
  }

  private blob(cx: number, cy: number, r: number, seed: number, lobes: number): void {
    const x = this.ctx;
    x.beginPath();
    for (let i = 0; i <= 28; i++) {
      const a = i / 28 * 6.283;
      const rr = r * (0.8 + 0.12 * Math.sin(a * lobes + seed) + 0.07 * Math.sin(a * (lobes * 2 + 1) + seed * 2.3));
      const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
      if (i === 0) x.moveTo(px, py); else x.lineTo(px, py);
    }
    x.closePath();
  }

  private draw(): void {
    const x = this.ctx, W = this.W, H = this.H;
    x.clearRect(0, 0, W, H);
    if (this.amount <= 0) { this.texture.needsUpdate = true; return; }
    const d = this.dustColor;
    const dc = (m: number, a: number): string => `rgba(${Math.round(d.r * 255 * m)},${Math.round(d.g * 255 * m)},${Math.round(d.b * 255 * m)},${a})`;
    // the film: dust colour through the grime pattern
    if (this.film > 0.003) {
      x.globalAlpha = Math.min(1, this.film * 1.6);
      x.drawImage(this.filmPattern, 0, 0);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = dc(1, 1); x.fillRect(0, 0, W, H);
      x.globalCompositeOperation = 'source-over';
      x.globalAlpha = 1;
    }
    if (this.grime > 0.003) {
      x.globalAlpha = Math.min(1, this.grime * 1.5);
      x.drawImage(this.grimeLayer(), 0, 0);
      x.globalAlpha = 1;
    }
    for (const s of this.splats) {
      x.save();
      x.translate(s.x, s.y); x.rotate(s.rot);
      if (s.kind === 'mud') {
        // an out-of-focus mud splat: dense core, irregular lobes, a few flung droplets and a drip
        // the glass is far out of focus: soft edges
        x.filter = `blur(${Math.max(1, s.r * 0.14).toFixed(1)}px)`;
        x.fillStyle = `rgba(38,26,16,${0.5 * s.a})`; this.blob(0, 0, s.r * 1.25, s.seed + 3, 3); x.fill();
        x.fillStyle = `rgba(34,23,14,${0.95 * s.a})`; this.blob(0, 0, s.r, s.seed, 4); x.fill();
        for (let i = 0; i < 5; i++) { const a = s.seed + i * 1.9, rr = s.r * (1.3 + (i % 3) * 0.35); x.beginPath(); x.arc(Math.cos(a) * rr, Math.sin(a) * rr, s.r * 0.1 * (1 + (i % 2)), 0, 6.283); x.fill(); }
        // the drip it leaves as it creeps down
        x.rotate(-s.rot); x.fillRect(-s.r * 0.12, 0, s.r * 0.24, s.r * (0.8 + (s.seed % 1) * 0.8));
        x.filter = 'none';
      } else if (s.kind === 'grass') {
        // a crushed green smear with a darker vein
        x.fillStyle = `rgba(58,86,30,${0.75 * s.a})`; x.beginPath(); x.ellipse(0, 0, s.r * 1.6, s.r * 0.32, 0, 0, 6.283); x.fill();
        x.strokeStyle = `rgba(34,52,18,${0.7 * s.a})`; x.lineWidth = Math.max(1, s.r * 0.12); x.beginPath(); x.moveTo(-s.r * 1.4, 0); x.lineTo(s.r * 1.4, s.r * 0.1); x.stroke();
      } else if (s.kind === 'bug') {
        // a small dark body and a pale, out-of-focus smear blown back from it
        x.filter = `blur(${Math.max(0.6, s.r * 0.25).toFixed(1)}px)`;
        x.fillStyle = `rgba(200,196,150,${0.35 * s.a})`; x.beginPath(); x.ellipse(s.r * 1.1, 0, s.r * 2.2, s.r * 0.7, 0, 0, 6.283); x.fill();
        x.fillStyle = `rgba(30,26,20,${0.85 * s.a})`; this.blob(0, 0, s.r, s.seed, 3); x.fill();
        x.filter = 'none';
      } else if (s.kind === 'grit') {
        // a chip of grit: a dark speck with a small bright star of crazing round it
        x.fillStyle = `rgba(40,34,28,${0.9 * s.a})`; this.blob(0, 0, Math.max(0.9, s.r), s.seed, 3); x.fill();
        x.strokeStyle = `rgba(255,255,255,${0.16 * s.a})`; x.lineWidth = 0.6;
        for (let i = 0; i < 3; i++) { const a = s.seed + i * 2.1; x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(a) * s.r * 2.2, Math.sin(a) * s.r * 2.2); x.stroke(); }
      } else {
        // a smudge: a soft dust streak
        const g = x.createRadialGradient(0, 0, 0, 0, 0, s.r);
        g.addColorStop(0, dc(0.9, 0.5 * s.a)); g.addColorStop(1, dc(0.9, 0));
        x.fillStyle = g; x.scale(2.2, 0.6); x.beginPath(); x.arc(0, 0, s.r, 0, 6.283); x.fill();
      }
      x.restore();
    }
    this.texture.needsUpdate = true;
  }
}

/** Composited in the WebGL cinematic pass right after the lens rain (tLensDirt rgb = albedo, a = coverage). */
export const LENS_DIRT_GLSL = `
uniform sampler2D tLensDirt;
uniform float uLensDirtOn;
vec3 lensDirtApply(vec2 uv, vec3 col) {
  if (uLensDirtOn < 0.5) return col;
  vec4 d = texture2D(tLensDirt, uv);
  if (d.a < 0.003) return col;
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  // dirt on the glass is lit by the scene behind it (out of focus, so roughly the local brightness), and bright light scatters through a dust film
  // a pale dust film scatters the light through it; dark mud and grit are silhouettes
  float pale = smoothstep(0.28, 0.5, max(d.r, max(d.g, d.b)));
  vec3 lit = d.rgb * mix(0.35 + 0.35 * min(lum, 2.0), 0.3 + 1.15 * min(lum, 2.0), pale);
  vec3 outc = mix(col, lit, clamp(d.a, 0.0, 1.0));
  outc += d.rgb * d.a * smoothstep(0.7, 2.2, lum) * 0.45;
  return outc;
}`;

// ---------------------------------------------------------------- tyre marks
/** Rubber and dirt marks on paved ground: quads in one dynamic buffer (ring), lit and shadowed (vertex colour carries the alpha). */
export class TyreMarks {
  readonly mesh: THREE.Mesh;
  private max: number;
  private head = 0;
  private pos: Float32Array; private col: Float32Array; private born: Float32Array; private a0: Float32Array;
  private posAttr: THREE.BufferAttribute; private colAttr: THREE.BufferAttribute;
  private time = 0; private fadeT = 0;
  private dirtyLo = Infinity; private dirtyHi = -1;
  static LIFE = 120;

  constructor(scene: THREE.Scene, tier: FxTier) {
    this.max = tier === 'low' ? 700 : tier === 'mid' ? 1400 : 2600;
    const M = this.max;
    this.pos = new Float32Array(M * 4 * 3); this.col = new Float32Array(M * 4 * 4); this.born = new Float32Array(M).fill(-1e9); this.a0 = new Float32Array(M);
    const idx = new Uint32Array(M * 6);
    for (let i = 0; i < M; i++) { const v = i * 4; idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6); }
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr); g.setAttribute('color', this.colAttr);
    const nrm = new Float32Array(M * 4 * 3); for (let i = 0; i < M * 4; i++) nrm[i * 3 + 1] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 2; this.mesh.name = 'surfaceFx tyre marks';
    scene.add(this.mesh);
  }

  /** a segment from (x0,z0) to (x1,z1) on the ground; rgb the mark's colour, a its strength; w width (m) */
  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w: number, r: number, g: number, b: number, a: number): void {
    const i = this.head; this.head = (this.head + 1) % this.max;
    let dx = x1 - x0, dz = z1 - z0; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const hx = -dz * w * 0.5, hz = dx * w * 0.5, o = i * 12;
    this.pos.set([x0 + hx, y0 + 0.025, z0 + hz, x0 - hx, y0 + 0.025, z0 - hz, x1 + hx, y1 + 0.025, z1 + hz, x1 - hx, y1 + 0.025, z1 - hz], o);
    for (let v = 0; v < 4; v++) this.col.set([r, g, b, a], i * 16 + v * 4);
    this.born[i] = this.time; this.a0[i] = a;
    this.dirtyLo = Math.min(this.dirtyLo, i); this.dirtyHi = Math.max(this.dirtyHi, i);
  }

  update(dt: number): void {
    this.time += dt; this.fadeT -= dt;
    if (this.fadeT <= 0) {                     // marks weather away over two minutes; refreshed twice a second
      this.fadeT = 0.5;
      const L = TyreMarks.LIFE;
      for (let i = 0; i < this.max; i++) {
        const age = this.time - this.born[i];
        if (age < L * 0.5 || age > L + 1) continue;
        const a = this.a0[i] * Math.max(0, 1 - (age - L * 0.5) / (L * 0.5));
        for (let v = 0; v < 4; v++) this.col[i * 16 + v * 4 + 3] = a;
        this.dirtyLo = Math.min(this.dirtyLo, i); this.dirtyHi = Math.max(this.dirtyHi, i);
      }
    }
    if (this.dirtyHi >= 0) {
      this.posAttr.clearUpdateRanges(); this.colAttr.clearUpdateRanges();
      this.posAttr.addUpdateRange(this.dirtyLo * 12, (this.dirtyHi - this.dirtyLo + 1) * 12);
      this.colAttr.addUpdateRange(this.dirtyLo * 16, (this.dirtyHi - this.dirtyLo + 1) * 16);
      this.posAttr.needsUpdate = true; this.colAttr.needsUpdate = true;
      this.dirtyLo = Infinity; this.dirtyHi = -1;
    }
  }

  clear(): void { this.born.fill(-1e9); this.col.fill(0); this.colAttr.clearUpdateRanges(); this.colAttr.needsUpdate = true; }
}

// ---------------------------------------------------------------- body mud
const MUD_PER_CAR = 90;
let mudGeo: THREE.BufferGeometry | null = null;
let mudMat: THREE.MeshStandardMaterial | null = null;
interface MudCar { root: THREE.Object3D; im: THREE.InstancedMesh; pts: number[]; nrm: number[]; rays: { o: THREE.Vector3; d: THREE.Vector3 }[]; n: number; box: THREE.Box3 | null }

/** Mud that sticks to car bodies: surface points found once per car (raycasts spread over frames), splats snap to them. */
export class BodyMud {
  private cars = new Map<string, MudCar>();
  private ray = new THREE.Raycaster();
  private tmp = new THREE.Vector3(); private tmpN = new THREE.Vector3(); private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private up = new THREE.Vector3(0, 0, 1);
  private c = new THREE.Color();

  constructor() {
    if (!mudGeo) {
      const g = new THREE.CircleGeometry(1, 12);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 1; i < p.count; i++) { const k = 0.65 + rnd() * 0.55; p.setXY(i, p.getX(i) * k, p.getY(i) * k); }
      mudGeo = g;
      mudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    }
  }

  /** register a car (its root group) so mud can stick to it */
  track(id: string, root: THREE.Object3D): void {
    const have = this.cars.get(id);
    if (have && have.root === root) return;
    if (have) have.im.parent?.remove(have.im);
    const im = new THREE.InstancedMesh(mudGeo!, mudMat!, MUD_PER_CAR);
    im.count = 0; im.frustumCulled = false; im.name = 'surfaceFx body mud'; im.receiveShadow = true;
    im.setColorAt(0, this.c.set(1, 1, 1));
    root.add(im);
    this.cars.set(id, { root, im, pts: [], nrm: [], rays: [], n: 0, box: null });
  }

  untrack(id: string): void { const c = this.cars.get(id); if (c) { c.im.parent?.remove(c.im); this.cars.delete(id); } }

  /** wipe the mud off one car (a wash, a new event) */
  wash(id: string): void { const c = this.cars.get(id); if (c) { c.n = 0; c.im.count = 0; } }

  private meshesOf(root: THREE.Object3D, skip: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && o !== skip && !(o as THREE.InstancedMesh).isInstancedMesh && m.visible) out.push(m); });
    return out;
  }

  /** find surface points: a couple of raycasts per car per frame until each car has its set */
  update(): void {
    for (const car of this.cars.values()) {
      if (!car.box) {
        car.root.updateMatrixWorld(true);
        const inv = this.m4.copy(car.root.matrixWorld).invert(), box = new THREE.Box3(), bb = new THREE.Box3();
        const rel = new THREE.Matrix4();
        for (const m of this.meshesOf(car.root, car.im)) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); bb.copy(m.geometry.boundingBox!).applyMatrix4(rel.multiplyMatrices(inv, m.matrixWorld)); box.union(bb); }
        if (box.isEmpty()) continue;
        car.box = box;
        // rays from outside inwards over the sides, the tail, the nose and the sills (the lower body gets the most)
        const { min, max } = box, cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2;
        for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) {
          const z = min.z + (max.z - min.z) * (i + 0.5) / 9, y = min.y + (max.y - min.y) * (0.12 + 0.2 * j);
          for (const s of [-1, 1]) car.rays.push({ o: new THREE.Vector3(cx + s * (max.x - min.x + 2), y, z), d: new THREE.Vector3(-s, 0, 0) });
        }
        for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
          const x = min.x + (max.x - min.x) * (i + 0.5) / 5, y = min.y + (max.y - min.y) * (0.15 + 0.22 * j);
          for (const s of [-1, 1]) car.rays.push({ o: new THREE.Vector3(x, y, cz + s * (max.z - min.z + 2)), d: new THREE.Vector3(0, 0, -s) });
        }
        for (let i = 0; i < 6; i++) car.rays.push({ o: new THREE.Vector3(min.x + (max.x - min.x) * rnd(), max.y + 2, min.z + (max.z - min.z) * rnd()), d: new THREE.Vector3(0, -1, 0) });
      }
      if (!car.rays.length) continue;
      if (!car.pts.length) for (let i = car.rays.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [car.rays[i], car.rays[j]] = [car.rays[j], car.rays[i]]; }   // spread coverage early
      const targets = this.meshesOf(car.root, car.im), t0 = performance.now();
      for (let k = 0; k < 8 && car.rays.length && (k < 1 || performance.now() - t0 < 1.2); k++) {
        const r = car.rays.pop()!;
        this.tmp.copy(r.o).applyMatrix4(car.root.matrixWorld);
        this.tmpN.copy(r.d).transformDirection(car.root.matrixWorld);
        this.ray.set(this.tmp, this.tmpN); this.ray.far = 12;
        const hit = this.ray.intersectObjects(targets, false)[0];
        if (!hit || !hit.face) continue;
        const inv = this.m4.copy(car.root.matrixWorld).invert();
        const lp = hit.point.clone().applyMatrix4(inv);
        const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(inv);
        if (n.dot(r.d) > 0) n.negate();
        car.pts.push(lp.x, lp.y, lp.z); car.nrm.push(n.x, n.y, n.z);
      }
    }
  }

  /** a mud hit at a world point on car `id`; size the clod's radius */
  splat(id: string, x: number, y: number, z: number, size: number): void {
    const car = this.cars.get(id); if (!car || car.pts.length < 3) return;
    this.tmp.set(x, y, z);
    car.root.worldToLocal(this.tmp);
    let best = -1, bd = 1e9;
    for (let i = 0; i < car.pts.length; i += 3) {
      const d = (car.pts[i] - this.tmp.x) ** 2 + (car.pts[i + 1] - this.tmp.y) ** 2 + (car.pts[i + 2] - this.tmp.z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) return;
    this.place(car, best, size);
  }

  /** mud thrown up by the car's own tyres onto its sills and quarters: near the wheel at local (lx, lz) */
  selfSplat(id: string, lx: number, lz: number, size: number): void {
    const car = this.cars.get(id); if (!car || car.pts.length < 3 || !car.box) return;
    const yMax = car.box.min.y + (car.box.max.y - car.box.min.y) * 0.55;
    let best = -1, bd = 1e9;
    for (let i = 0; i < car.pts.length; i += 3) {
      if (car.pts[i + 1] > yMax) continue;
      const d = (car.pts[i] - lx) ** 2 + (car.pts[i + 2] - lz + 0.6) ** 2 + rnd() * 1.2;   // behind the wheel more than in front
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) this.place(car, best, size);
  }

  private place(car: MudCar, i: number, size: number): void {
    const slot = car.n < MUD_PER_CAR ? car.n++ : (rnd() * MUD_PER_CAR) | 0;     // full: new mud over old
    this.tmpN.set(car.nrm[i], car.nrm[i + 1], car.nrm[i + 2]);
    this.q.setFromUnitVectors(this.up, this.tmpN);
    const spin = new THREE.Quaternion().setFromAxisAngle(this.up, rnd() * 6.283);
    this.q.multiply(spin);
    const s = Math.min(0.32, 0.05 + size * 3.2) * (0.7 + rnd() * 0.6);
    // jitter along the surface a little so repeat hits on one point spread into a patch
    this.tmp.set(car.pts[i] + (rnd() - 0.5) * 0.25, car.pts[i + 1] + (rnd() - 0.5) * 0.12, car.pts[i + 2] + (rnd() - 0.5) * 0.25).addScaledVector(this.tmpN, 0.012);
    this.m4.compose(this.tmp, this.q, new THREE.Vector3(s, s * (0.6 + rnd() * 0.5), 1));
    car.im.setMatrixAt(slot, this.m4);
    const d = 0.75 + rnd() * 0.35;
    car.im.setColorAt(slot, this.c.setRGB(0.16 * d, 0.11 * d, 0.07 * d));
    car.im.count = car.n;
    car.im.instanceMatrix.needsUpdate = true; car.im.instanceColor!.needsUpdate = true;
  }

  /** splats on a car (for tests and the HUD) */
  count(id: string): number { return this.cars.get(id)?.n ?? 0; }
  samples(id: string): number { return (this.cars.get(id)?.pts.length ?? 0) / 3; }
}

// ---------------------------------------------------------------- the tyre's memory
/** What one tyre carries between frames: where its last mark ended, and how much dirt is still on the tread. */
export class WheelTrack {
  lastX = 0; lastY = 0; lastZ = 0; laying = false;
  dirt = 0;          // 0..1 loose dirt on the tread, sheds on pavement over ~60 m
  mud = 0;           // wet mud on the tread (darker, sheds slower)
}

/**
 * Asphalt behaviour for one tyre: rubber marks when it slides, spins or locks; brown prints and a little dust while it still carries dirt.
 * Returns how much dirt it shed this frame (0..1, for a dust trail).
 */
export function pavedWheel(marks: TyreMarks, w: WheelTrack, x: number, y: number, z: number, scrub: number, distance: number): number {
  const rubber = Math.max(0, Math.min(1, (scrub - 0.18) * 1.4));
  const carry = Math.max(w.dirt, w.mud);
  const want = rubber > 0.04 || carry > 0.05;
  const shed = carry > 0 ? Math.min(carry, distance * (w.mud > w.dirt ? 0.011 : 0.018)) : 0;
  w.dirt = Math.max(0, w.dirt - distance * 0.018); w.mud = Math.max(0, w.mud - distance * 0.011);
  if (!want) { w.laying = false; return shed; }
  if (!w.laying) { w.lastX = x; w.lastY = y; w.lastZ = z; w.laying = true; return shed; }
  const d2 = (x - w.lastX) ** 2 + (z - w.lastZ) ** 2;
  if (d2 < 0.3 * 0.3) return shed;
  if (d2 > 9) { w.lastX = x; w.lastY = y; w.lastZ = z; return shed; }       // a jump or a teleport: start a new mark
  if (rubber >= carry * 0.8) marks.add(w.lastX, w.lastY, w.lastZ, x, y, z, 0.2, 0.025, 0.024, 0.023, Math.min(0.75, 0.2 + rubber * 0.6));
  else {
    const m = w.mud > w.dirt;
    marks.add(w.lastX, w.lastY, w.lastZ, x, y, z, 0.21, m ? 0.2 : 0.42, m ? 0.15 : 0.33, m ? 0.1 : 0.22, Math.min(0.6, carry * 0.7));
  }
  w.lastX = x; w.lastY = y; w.lastZ = z;
  return shed;
}

/** load the tyre with what it is driving through */
export function looseWheel(w: WheelTrack, surf: LooseSurface, wet: number, dt: number): void {
  w.laying = false;
  const rate = surf === 'mud' ? 0.9 : surf === 'gravel' ? 0.6 : surf === 'sand' ? 0.35 : 0.25;
  if (surf === 'mud' || wet > 0.55) w.mud = Math.min(1, w.mud + rate * dt * 1.5);
  else w.dirt = Math.min(1, w.dirt + rate * dt * 1.5);
}
