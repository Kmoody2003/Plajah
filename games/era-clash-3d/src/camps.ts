// The raiders' forest camps (Smoke in the Trees): three to five hidden camps west of the road, how many depending on
// what the machine can carry. Each has guards, a fire pit with a torch rack, tents (round and ridge), loot and a
// banner. Haru takes a burning torch from the fire (interact), then sets it to a tent (interact beside it, touch it,
// or throw the torch at one). A tent catches, goes up, spreads to its neighbours, falls in and smoulders.
//
// The fire: camera-facing flame cards drawn by one instanced TSL shader (fractal-noise tongues, a temperature ramp
// from deep red through orange to a white-yellow core, additive so the bloom takes it), soft rising smoke, embers
// that swirl up, heat-coloured point lights from a small fixed pool (lights never enter or leave the scene: that
// recompiles every shader) and charred canvas that glows from within as it burns.
import * as THREE from 'three/webgpu';
import {
  attribute, float, uniform, uv, vec3, vec4, mix, smoothstep, clamp, pow, abs, max, mx_fractal_noise_float, positionLocal, positionWorld, time,
} from 'three/tsl';
import { collide } from './core/collision';
import { Particles } from './core/vfx';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sheetMaterial, triplanarMaterial } from './core/materials';
import { builtMaterial, WOODS } from './builtSurfaces';
import { curtain, firePit, nobori, poleTent, riceBale, ridgeTent, torchRack } from './campKit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type HeightAt = (x: number, z: number) => number;

/** Every spot a camp can stand (the forest keeps them all clear); the first `n` are built. */
export const CAMP_SPOTS: { x: number; z: number; clear: number }[] = [
  { x: -27, z: -344, clear: 12 },
  { x: -78, z: -292, clear: 12 },
  { x: -112, z: -372, clear: 12 },
  { x: -64, z: -228, clear: 12 },
  { x: -98, z: -418, clear: 12 },
];
/** The first camp (the quest's first smoke). */
export const CAMP = CAMP_SPOTS[0];

/** How many camps this machine builds: at least three, up to five as the quality tier allows. */
export function campCount(quality: string) {
  const top = quality === 'low' ? 3 : quality === 'medium' ? 4 : 5;
  return 3 + Math.floor(Math.random() * (top - 2));
}

// ── Fire: one instanced draw for every flame card in the world ─────────────────────────────────────────────
const MAX_CARDS = 220;
class FlameCards {
  readonly mesh: THREE.InstancedMesh;
  private data: THREE.InstancedBufferAttribute;
  private n = 0;
  private time = uniform(0);
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private e = new THREE.Euler();
  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CARDS * 4), 4);
    this.data.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('fdata', this.data);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const d: N = attribute('fdata', 'vec4');            // seed, heat (0 … 1.5), lean, flicker rate
    const p: N = uv();
    const t: N = this.time.mul(d.w);
    const x: N = p.x.sub(0.5).mul(2), y: N = p.y;
    // two noise fields: one wobbles the tongue sideways, one eats holes up its height
    const wob: N = mx_fractal_noise_float(vec3(x.mul(1.3), y.mul(2.2).sub(t.mul(1.7)), d.x), 3, 2.0, 0.5, 1);
    const eat: N = mx_fractal_noise_float(vec3(x.mul(3.2), y.mul(4.5).sub(t.mul(3.1)), d.x.add(7.3)), 4, 2.1, 0.55, 1);
    const xs: N = x.add(wob.mul(0.42).mul(y)).sub(d.z.mul(y).mul(y));
    const width: N = pow(max(float(0.001), float(1).sub(y)), float(0.75)).mul(0.62).add(0.04);
    const body: N = smoothstep(float(1), float(0.15), abs(xs).div(width));
    const base: N = smoothstep(float(0), float(0.12), y);
    const tongues: N = smoothstep(float(-0.15), float(0.45), eat.mul(0.9).add(float(0.75)).sub(y.mul(1.25)));
    const f: N = clamp(body.mul(base).mul(tongues), 0, 1);
    // temperature: hottest low in the middle, cooling outward and upward
    const T: N = clamp(f.mul(float(1.25).sub(y.mul(0.75))).mul(d.y), 0, 1.6);
    const deep = vec3(0.55, 0.06, 0.01), orange = vec3(1.0, 0.36, 0.05), gold = vec3(1.0, 0.72, 0.24), white = vec3(1.0, 0.95, 0.78);
    const c1: N = mix(deep, orange, smoothstep(float(0.05), float(0.45), T));
    const c2: N = mix(c1, gold, smoothstep(float(0.45), float(0.85), T));
    const col: N = mix(c2, white, smoothstep(float(0.85), float(1.35), T));
    mat.colorNode = vec4(col.mul(f).mul(d.y.mul(2.4)), 1);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_CARDS);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.count = 0;
    this.mesh.userData.dynamic = true;
  }
  begin(t: number) { this.n = 0; this.time.value = t; }
  /** One flame card: base at `at`, `h` tall, turned to face the camera about the vertical. */
  card(at: THREE.Vector3, w: number, h: number, seed: number, heat: number, cam: THREE.Camera, lean = 0, rate = 1) {
    if (this.n >= MAX_CARDS || heat <= 0.01) return;
    const yaw = Math.atan2(cam.position.x - at.x, cam.position.z - at.z);
    this.q.setFromEuler(this.e.set(0, yaw, 0));
    this.m4.compose(at, this.q, this.s.set(w, h, 1));
    this.mesh.setMatrixAt(this.n, this.m4);
    (this.data.array as Float32Array).set([seed, heat, lean, rate], this.n * 4);
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.data.needsUpdate = true;
  }
}

/** A blaze somewhere: the cards, smoke and embers it puts out, how hot it is now. */
interface Blaze { at: THREE.Vector3; size: number; heat: number; seed: number; spread: number; smoke: number; acc: number }

export class FireFx {
  readonly group = new THREE.Group();
  private cards = new FlameCards();
  readonly embers = new Particles(900, true);
  readonly smoke = new Particles(700, false, true);
  private lights: THREE.PointLight[] = [];
  private t = 0;
  private _v = new THREE.Vector3();
  constructor(lightPool = 3) {
    this.group.add(this.cards.mesh, this.embers.mesh, this.smoke.mesh);
    for (let i = 0; i < lightPool; i++) {
      const l = new THREE.PointLight(0xff8a3a, 0, 16, 1.7); l.castShadow = false;
      this.lights.push(l); this.group.add(l);
    }
  }
  /** Draw every blaze this frame. */
  update(dt: number, cam: THREE.Camera, blazes: Blaze[]) {
    this.t += dt;
    this.cards.begin(this.t);
    const cp = cam.position;
    for (const b of blazes) {
      if (b.heat <= 0.01) continue;
      const far = b.at.distanceTo(cp);
      if (far > 160) continue;
      const s = b.size, h = b.heat;
      // a core of tall tongues, a ring of lower ones round it: the fire has body from every side
      const cores = far > 70 ? 1 : 3;
      for (let i = 0; i < cores; i++) {
        const a = b.seed * 13 + i * 2.1;
        this._v.set(b.at.x + Math.sin(a) * s * 0.12, b.at.y, b.at.z + Math.cos(a) * s * 0.12);
        this.cards.card(this._v, s * (0.95 + 0.12 * i), s * (1.9 - 0.25 * i) * (0.75 + 0.35 * h), b.seed + i * 3.7, h * (1.05 - 0.12 * i), cam, 0.08 * Math.sin(this.t * 0.7 + i), 1 + 0.18 * i);
      }
      if (far < 70) {
        const ring = Math.max(2, Math.round(b.spread * 3));
        for (let i = 0; i < ring; i++) {
          const a = b.seed * 7 + (i / ring) * Math.PI * 2;
          this._v.set(b.at.x + Math.sin(a) * s * 0.45 * b.spread, b.at.y, b.at.z + Math.cos(a) * s * 0.45 * b.spread);
          this.cards.card(this._v, s * 0.6, s * 1.05 * (0.6 + 0.4 * h), b.seed + 20 + i * 1.3, h * 0.8, cam, 0.12 * Math.sin(this.t + i), 1.3);
        }
      }
      // embers and smoke, by heat and closeness
      b.acc += dt * h * (far < 60 ? 1 : 0.3);
      while (b.acc > 0.035) {
        b.acc -= 0.035;
        const r = s * 0.35 * b.spread;
        this.embers.emit({ pos: new THREE.Vector3(b.at.x + (Math.random() - 0.5) * r, b.at.y + s * (0.4 + Math.random() * 0.8), b.at.z + (Math.random() - 0.5) * r),
          vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.8 + Math.random() * 2.6 * s, (Math.random() - 0.5) * 1.2),
          color: new THREE.Color().setRGB(1, 0.45 + Math.random() * 0.35, 0.12), size: 0.035 + Math.random() * 0.04, life: 0.9 + Math.random() * 1.4, drag: 0.6,
          swirl: (Math.random() - 0.5) * 2.2, cx: b.at.x, cz: b.at.z });
        if (Math.random() < 0.45 * b.smoke) {
          const g = 0.07 + Math.random() * 0.06;
          this.smoke.emit({ pos: new THREE.Vector3(b.at.x + (Math.random() - 0.5) * r, b.at.y + s * (1.3 + Math.random() * 0.6), b.at.z + (Math.random() - 0.5) * r),
            vel: new THREE.Vector3((Math.random() - 0.5) * 0.5 + 0.35, 1.1 + Math.random() * 0.9, (Math.random() - 0.5) * 0.5),
            color: new THREE.Color().setRGB(g, g * 0.95, g * 0.9), size: s * (0.9 + Math.random() * 0.6), life: 3.5 + Math.random() * 3, drag: 0.25, grow: 3.2 });
        }
      }
    }
    this.cards.end();
    this.embers.update(dt, cam);
    this.smoke.update(dt, cam);
    // the light pool goes to the hottest, nearest blazes
    const ranked = blazes.filter((b) => b.heat > 0.05).map((b) => ({ b, k: b.heat * b.size / (8 + b.at.distanceTo(cp)) })).sort((a, b) => b.k - a.k);
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i], r = ranked[i];
      if (!r) { l.intensity = 0; continue; }
      const b = r.b, fl = 0.82 + 0.1 * Math.sin(this.t * 17 + b.seed) + 0.08 * Math.sin(this.t * 31 + b.seed * 3);
      l.position.set(b.at.x, b.at.y + b.size * 0.9, b.at.z);
      l.intensity = 9 * b.heat * b.size * fl;
      l.distance = 8 + 9 * b.size;
      l.color.setRGB(1, 0.42 + 0.12 * b.heat, 0.14);
    }
  }
}

// ── The camps ─────────────────────────────────────────────────────────────────────────────────────────────
type TentState = 'whole' | 'catching' | 'ablaze' | 'falling' | 'embers';
interface Tent {
  mesh: THREE.Group; mat: THREE.MeshStandardNodeMaterial; base: THREE.Color; at: THREE.Vector3; r: number; h: number;
  state: TentState; t: number; blazes: Blaze[]; camp: Camp;
}
export interface Camp {
  centre: THREE.Vector3; fireAt: THREE.Vector3; tents: Tent[];
  /** Guards spawned (once Haru comes near). */
  roused: boolean;
  /** Every tent has gone up. */
  readonly burnt: boolean;
  fire: Blaze;
}

const CANVAS = [0xffffff, 0xe9dcc4, 0xf4e8d2, 0xdccdb0];   // tints over the tent_canvas sheet albedo
/** Cloth that has been slept under for a season: broad sun-bleached and damp patches, mud up from the hem. */
const soiled = (c: N, seed: number): N => {
  const p: N = positionLocal, a: N = mx_fractal_noise_float(p.mul(1.1).add(seed), 3, 2, 0.5, 1), b: N = mx_fractal_noise_float(p.mul(vec3(5, 1.3, 5)).add(seed), 2, 2, 0.5, 1);
  return c.mul(a.mul(0.4).add(0.95)).mul(mix(vec3(1), vec3(0.42, 0.34, 0.24), smoothstep(0.55, -0.05, p.y.sub(b.mul(0.3))).mul(0.8))).mul(mix(vec3(1), vec3(0.72, 0.66, 0.55), smoothstep(0.15, 0.5, b).mul(0.6)));
};
/** Canvas that chars as it burns: the glow creeps through it in moving patches, never one flat sheet. */
function tentMaterial(i: number) {
  const m = builtMaterial('hemp', { side: THREE.DoubleSide });
  m.color.set(CANVAS[i % CANVAS.length]);
  // charring darkens through a tint uniform (sheetMaterial's colorNode ignores material.color)
  const tintU = uniform(new THREE.Color(CANVAS[i % CANVAS.length]));
  m.colorNode = soiled((m.colorNode as N).mul(vec3(0.62, 0.56, 0.47)), i * 3.7).mul(tintU);
  m.userData.tint = tintU;
  const glow = uniform(0), burn = uniform(0);
  const n: N = mx_fractal_noise_float(positionWorld.mul(1.6).add(vec3(0, time.mul(-0.9), 0)), 3, 2, 0.5, 1);
  const veins: N = smoothstep(float(0.05), float(0.5), n.add(burn.mul(0.6)).sub(0.3));
  m.emissiveNode = vec3(1, 0.3, 0.05).mul(veins).mul(glow);
  m.userData.glow = glow; m.userData.burn = burn;
  return m;
}
const setGlow = (m: THREE.Material, g: number, b: number) => { (m.userData.glow as { value: number }).value = g; (m.userData.burn as { value: number }).value = b; };
// real surfaces, not flat colour: weathered timber poles (CC0 Poly Haven, world-projected), mossy ring stones, Kenne's straw
const WOOD = builtMaterial('timber', { tint: WOODS.pole, scale: 0.6 });
const ROPE = builtMaterial('hemp', { tint: [0.62, 0.5, 0.32], scale: 0.4 });
const CRATE = sheetMaterial('crate_barrel_wood', [1, 1]);   // loot crates at prop scale (whole tile per face)
const STONE = triplanarMaterial('mossy_rock', { metresPerTile: 0.7 });
const IRON = builtMaterial('bronze', { tint: [0.1, 0.085, 0.075], metal: 0.6, rough: 1.2 });
const CHAR = new THREE.MeshStandardNodeMaterial({ color: 0x1a1512, roughness: 1, emissive: new THREE.Color(1, 0.3, 0.05), emissiveIntensity: 0.4 });
const STRAW = sheetMaterial('straw_bundle', [1, 1]);
/** Dyed cloth: `dye(v)` its colour from the foot (0) to the head (1). */
const dyed = (dye: (v: N) => N) => { const m = builtMaterial('hemp', { side: THREE.DoubleSide, scale: 0.8 }); m.colorNode = soiled((m.colorNode as N).div(0.45), 9).mul(dye(uv().y)); return m; };
const band = (v: N, a: number, b: number): N => smoothstep(a - 0.004, a + 0.004, v).mul(smoothstep(b + 0.004, b - 0.004, v));
const CURTAIN = dyed((v) => mix(vec3(0.28, 0.25, 0.2), vec3(0.016, 0.021, 0.04), band(v, 0.62, 0.86).add(band(v, 0.2, 0.44))));   // two indigo bands
const BANNER = dyed((v) => mix(vec3(0.1, 0.014, 0.012), vec3(0.29, 0.26, 0.2), band(v, 0.8, 0.88).add(band(v, 0.7, 0.74))));   // madder red, two undyed bars

const mesh = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; return o; };
function tent(kind: 'round' | 'ridge', mat: THREE.Material, seed: number) {
  const t = kind === 'ridge' ? ridgeTent(seed) : poleTent(seed), g = new THREE.Group();
  g.add(mesh(t.cloth, mat), mesh(t.poles, WOOD), mesh(t.ropes, ROPE, false)); if ('stones' in t) g.add(mesh((t as ReturnType<typeof poleTent>).stones, STONE));
  return { g, r: t.r, h: t.h };
}

export class Camps {
  readonly group = new THREE.Group();
  readonly list: Camp[] = [];
  readonly fx = new FireFx(3);
  /** The torch Haru carries (null when he has none). */
  private torch: { mesh: THREE.Group; blaze: Blaze; flying?: THREE.Vector3; vel?: THREE.Vector3 } | null = null;
  private torchMesh: THREE.Group;
  private t = 0;
  private extraBlazes: Blaze[] = [];
  /** How much fire Haru can hear (drives FireAudio). */
  loudness = 0;
  onIgnite?: (camp: Camp, tent: Tent) => void;
  onCampBurnt?: (camp: Camp) => void;
  constructor(private heightAt: HeightAt, n: number) {
    this.group.name = 'raiderCamps';
    this.group.add(this.fx.group);
    for (let i = 0; i < Math.min(n, CAMP_SPOTS.length); i++) this.build(i);
    // the carried torch: a pitch-soaked stick
    this.torchMesh = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.62, 6), WOOD); stick.position.y = 0.31; this.torchMesh.add(stick);
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.14, 7), CHAR); wrap.position.y = 0.6; this.torchMesh.add(wrap);
    this.torchMesh.visible = false;
    this.group.add(this.torchMesh);
  }

  private build(idx: number) {
    const s = CAMP_SPOTS[idx], H = this.heightAt;
    const rnd = (k: number) => { const v = Math.sin((idx + 1) * 91.7 + k * 13.3) * 43758.5; return v - Math.floor(v); };
    const centre = new THREE.Vector3(s.x, H(s.x, s.z), s.z);
    const g = new THREE.Group(); g.name = `camp${idx}`; this.group.add(g);
    const fireAt = centre.clone();
    // everything that stands still in the camp, one mesh a material
    const still = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, yaw = 0) => { (still.get(m) ?? still.set(m, []).get(m)!).push((geo.index ? geo.toNonIndexed() : geo).applyMatrix4(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z))); };
    const pit = firePit(idx + 1); for (const [geo, m] of [[pit.stones, STONE], [pit.logs, WOOD], [pit.poles, WOOD], [pit.ropes, ROPE], [pit.iron, IRON]] as const) put(geo, m, s.x, centre.y, s.z);
    // the torch rack by the fire: Haru takes one from here
    const rack = torchRack(); { const x = s.x + 1.5, z = s.z - 0.5, y = H(x, z); put(rack.poles, WOOD, x, y, z, 0.3); put(rack.ropes, ROPE, x, y, z, 0.3); put(rack.heads, CHAR, x, y, z, 0.3); }
    // tents in a loose ring round the fire, round and ridge
    const camp: Camp = {
      centre, fireAt, tents: [], roused: false,
      get burnt() { return this.tents.every((t) => t.state !== 'whole' && t.state !== 'catching'); },
      fire: { at: fireAt.clone().setY(centre.y + 0.05), size: 0.75, heat: 1, seed: idx * 5.1 + 1, spread: 0.7, smoke: 0.5, acc: 0 },
    };
    const nT = 3 + (rnd(1) < 0.55 ? 1 : 0);
    for (let i = 0; i < nT; i++) {
      const a = rnd(2) * 6.28 + (i / nT) * Math.PI * 2 + (rnd(3 + i) - 0.5) * 0.5, d = 5 + rnd(5 + i) * 1.8;
      const x = s.x + Math.sin(a) * d, z = s.z + Math.cos(a) * d;
      const mat = tentMaterial(i + idx);
      const built = tent((i + idx) % 2 ? 'ridge' : 'round', mat, i * 5 + idx * 11 + 1);
      built.g.position.set(x, H(x, z) - 0.05, z);
      built.g.rotation.y = a + Math.PI + (rnd(9 + i) - 0.5) * 0.6;   // doors toward the fire
      g.add(built.g); collide(built.g);
      camp.tents.push({ mesh: built.g, mat, base: mat.color.clone(), at: new THREE.Vector3(x, H(x, z), z), r: built.r, h: built.h, state: 'whole', t: 0, blazes: [], camp });
    }
    // loot: nailed chests, and rice bales roped at the ends and the waist, two on the ground and one across them
    for (let i = 0; i < 2; i++) { const a = rnd(20 + i) * 6.28, d = 2.7 + rnd(30 + i) * 1.1, x = s.x + Math.sin(a) * d, z = s.z + Math.cos(a) * d; put(new THREE.BoxGeometry(0.7, 0.6, 0.7), CRATE, x, H(x, z) + 0.28, z, a); }
    { const a = rnd(26) * 6.28, x = s.x + Math.sin(a) * 3.1, z = s.z + Math.cos(a) * 3.1, y = H(x, z);
      for (const [dx, dy] of [[-0.24, 0.21], [0.24, 0.21], [0, 0.61]]) { const b = riceBale(); put(b.straw.translate(dx, dy, 0), STRAW, x, y, z, a); put(b.rope.translate(dx, dy, 0), ROPE, x, y, z, a); } }
    // a red nobori by the way in, and the field curtain across the back of the fire where no tent stands
    { const x = s.x - 2.6, z = s.z + 2.2, y = H(x, z), f = nobori(idx * 2.3); put(f.cloth, BANNER, x, y, z, 0.4); put(f.poles, WOOD, x, y, z, 0.4); put(f.ropes, ROPE, x, y, z, 0.4); }
    { let best = 0, gap = -1; for (let k = 0; k < 24; k++) { const a = k / 24 * 6.283, d = Math.min(...camp.tents.map((t) => Math.hypot(t.at.x - s.x - Math.sin(a) * 5.4, t.at.z - s.z - Math.cos(a) * 5.4))); if (d > gap) { gap = d; best = a; } }
      const w = Math.min(4.4, Math.max(1.8, (gap - 2.1) * 2)), x = s.x + Math.sin(best) * 5.4, z = s.z + Math.cos(best) * 5.4, y = H(x, z), cu = curtain(w, idx * 1.9);
      put(cu.cloth, CURTAIN, x, y, z, best); put(cu.poles, WOOD, x, y, z, best); put(cu.ropes, ROPE, x, y, z, best); }
    for (const [m, geos] of still) g.add(mesh(mergeGeometries(geos)!, m));
    this.list.push(camp);
  }

  get carrying() { return !!this.torch && !this.torch.flying; }
  get total() { return this.list.length; }
  get burntCount() { return this.list.filter((c) => c.burnt).length; }
  /** The nearest camp still standing, else null. */
  nearestStanding(p: THREE.Vector3) {
    let best: Camp | null = null, bd = Infinity;
    for (const c of this.list) { if (c.burnt) continue; const d = c.centre.distanceTo(p); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  nearestTent(p: THREE.Vector3, r: number, whole = true) {
    let best: Tent | null = null, bd = r;
    for (const c of this.list) for (const t of c.tents) {
      if (whole && t.state !== 'whole') continue;
      const d = Math.hypot(t.at.x - p.x, t.at.z - p.z) - t.r * 0.8;
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  /** What Action would do at a camp here, without doing it (the hint: interact.ts). */
  offer(p: THREE.Vector3, fwd: THREE.Vector3): { label: string; kind: 'torch' | 'fire' | 'throw'; at: THREE.Vector3 } | null {
    if (this.torch?.flying) return null;
    if (!this.torch) {
      const c = this.list.find((k) => !k.burnt && k.fireAt.distanceTo(p) < 3.2);
      return c ? { label: 'Take a torch from the fire', kind: 'torch', at: c.fireAt } : null;
    }
    const close = this.nearestTent(p, 1.6);
    if (close) return { label: 'Set the tent alight', kind: 'fire', at: close.at };
    for (const c of this.list) for (const t of c.tents) {
      if (t.state !== 'whole') continue;
      const to = t.at.clone().sub(p).setY(0), d = to.length();
      if (d < 12 && to.normalize().dot(fwd) > 0.6) return { label: 'Throw the torch at the tent', kind: 'throw', at: t.at };
    }
    return null;
  }

  /**
   * Interact at a camp. Returns what happened, or null when there's nothing to do here:
   * 'torch' took a torch from the fire, 'lit' set a tent alight, 'thrown' threw the torch at a tent further off.
   */
  interact(p: THREE.Vector3, fwd: THREE.Vector3): 'torch' | 'lit' | 'thrown' | null {
    if (this.torch?.flying) return null;
    if (!this.torch) {
      const c = this.list.find((k) => !k.burnt && k.fireAt.distanceTo(p) < 3.2);
      if (!c) return null;
      this.torch = { mesh: this.torchMesh, blaze: { at: new THREE.Vector3(), size: 0.26, heat: 1, seed: Math.random() * 50, spread: 0.4, smoke: 0.25, acc: 0 } };
      this.torchMesh.visible = true;
      return 'torch';
    }
    const close = this.nearestTent(p, 1.6);
    if (close) { this.ignite(close); return 'lit'; }
    // a tent ahead, within a throw: the torch goes end over end into it
    let aim: Tent | null = null, ad = 12;
    for (const c of this.list) for (const t of c.tents) {
      if (t.state !== 'whole') continue;
      const to = t.at.clone().sub(p).setY(0), d = to.length();
      if (d < ad && to.normalize().dot(fwd) > 0.6) { ad = d; aim = t; }
    }
    if (!aim) return null;
    const from = this.torchMesh.position.clone();
    const tgt = aim.at.clone().add(new THREE.Vector3(0, aim.h * 0.5, 0));
    const T = Math.max(0.35, ad / 13);
    this.torch.flying = from;
    this.torch.vel = new THREE.Vector3((tgt.x - from.x) / T, (tgt.y - from.y + 0.5 * 18 * T * T) / T, (tgt.z - from.z) / T);
    return 'thrown';
  }

  ignite(t: Tent) {
    if (t.state !== 'whole') return;
    t.state = 'catching'; t.t = 0;
    // flames along the canvas: low on the side it caught, the rest as it climbs
    const n = 3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random();
      t.blazes.push({ at: t.at.clone().add(new THREE.Vector3(Math.sin(a) * t.r * 0.45, 0, Math.cos(a) * t.r * 0.45)), size: 0.9, heat: 0, seed: Math.random() * 90, spread: 0.9, smoke: 1, acc: 0 });
    }
    t.blazes.push({ at: t.at.clone(), size: 1.5, heat: 0, seed: Math.random() * 90, spread: 1.1, smoke: 1, acc: 0 });
    this.onIgnite?.(t.camp, t);
  }

  /** Once a frame. `hand`: where the torch is held (Haru's left hand), `hero` his feet. */
  update(dt: number, cam: THREE.Camera, hand: THREE.Vector3 | null, hero: THREE.Vector3) {
    this.t += dt;
    const blazes: Blaze[] = [];
    for (const c of this.list) {
      // the camp fire burns until the camp is ash, then smoulders
      c.fire.heat += ((c.burnt ? 0.25 : 1) - c.fire.heat) * Math.min(1, dt * 0.5);
      blazes.push(c.fire);
      const wasBurnt = c.burnt;
      for (const t of c.tents) {
        if (t.state === 'whole') continue;
        t.t += dt;
        const k = t.t;
        let heat = 0;
        if (t.state === 'catching') { heat = Math.min(1, k / 1.6) * 0.7; if (k > 1.6) { t.state = 'ablaze'; t.t = 0; } }
        else if (t.state === 'ablaze') {
          heat = 0.7 + 0.5 * Math.min(1, k / 2) ;
          // the canvas chars and glows from within
          const ch = Math.min(1, k / 7);
          { const tc = t.base.clone().lerp(new THREE.Color(0x15110e), ch); t.mat.color.copy(tc); (t.mat.userData.tint as { value: THREE.Color }).value.copy(tc); }
          setGlow(t.mat, (1.2 + 0.5 * Math.sin(this.t * 9 + k)) * ch * 2.2, ch);
          // it spreads: a neighbour close by catches
          if (k > 3) for (const o of c.tents) if (o.state === 'whole' && o.at.distanceTo(t.at) < 6.5 && Math.random() < dt * 0.35) this.ignite(o);
          if (k > 9) { t.state = 'falling'; t.t = 0; }
        } else if (t.state === 'falling') {
          heat = 1.2 - 0.5 * Math.min(1, k / 2.2);
          const f = Math.min(1, k / 2.2), e = f * f;
          // it slumps into a heap of char and fallen poles, never a flat sheet on legs
          t.mesh.scale.set(1 + 0.25 * e, 1 - 0.88 * e, 1 + 0.25 * e);
          t.mesh.rotation.x = 0.16 * e * Math.sin(t.at.z * 3.1); t.mesh.rotation.z = 0.2 * e * Math.sin(t.at.x * 2.3);
          setGlow(t.mat, 2.6 * (1 - 0.5 * f), 1);
          if (k > 2.2) { t.state = 'embers'; t.t = 0; }
        } else {
          // smoulders: low flames dying back over half a minute, the char glowing on
          heat = 0.55 * Math.max(0.12, 1 - k / 30);
          setGlow(t.mat, (0.6 + 0.4 * Math.sin(this.t * 2.3 + t.at.z)) * Math.max(0.25, 1 - k / 40), 0.7);
        }
        t.blazes.forEach((b, i) => { b.heat = heat * (i === t.blazes.length - 1 ? 1 : 0.85); b.at.y = t.at.y + (t.state === 'embers' ? 0 : 0.05); b.smoke = t.state === 'embers' ? 0.6 : 1; blazes.push(b); });
      }
      if (!wasBurnt && c.burnt) this.onCampBurnt?.(c);
    }
    // the torch: in Haru's hand, or flying end over end
    const tr = this.torch;
    if (tr) {
      if (tr.flying && tr.vel) {
        tr.vel.y -= 18 * dt;
        tr.flying.addScaledVector(tr.vel, dt);
        this.torchMesh.position.copy(tr.flying);
        this.torchMesh.rotation.x += dt * 14;
        const hit = this.nearestTent(tr.flying, 0.8);
        const ground = this.heightAt(tr.flying.x, tr.flying.z);
        if (hit || tr.flying.y < ground + 0.05) {
          const near = hit ?? this.nearestTent(tr.flying, 2.2);
          if (near) this.ignite(near);
          this.dropTorch();
        }
      } else if (hand) {
        this.torchMesh.position.copy(hand).add(new THREE.Vector3(0, -0.12, 0));
        this.torchMesh.rotation.set(0.25, 0, -0.15);
        // a tent brushed with the torch catches
        const brush = this.nearestTent(hero, 0.5);
        if (brush) this.ignite(brush);
      }
      if (this.torch) {
        tr.blaze.at.copy(this.torchMesh.localToWorld(new THREE.Vector3(0, 0.6, 0)));
        blazes.push(tr.blaze);
      }
    }
    for (const b of this.extraBlazes) blazes.push(b);
    this.fx.update(dt, cam, blazes);
    let lv = 0;
    for (const b of blazes) { const d = b.at.distanceTo(hero); lv += b.heat * b.size * b.size / (1 + d * d / 18); }
    this.loudness = lv;
  }
  dropTorch() { this.torch = null; this.torchMesh.visible = false; this.torchMesh.rotation.set(0, 0, 0); }
}

/** The fire's sound, made on the spot: a low roar of filtered noise, crackles and pops, a whoosh when a tent goes up. */
export class FireAudio {
  private roar: GainNode; private crackT = 0; private noise: AudioBuffer;
  constructor(private actx: AudioContext, private dest: AudioNode) {
    const len = actx.sampleRate * 2, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6 + (Math.random() * 2 - 1) * 0.08; }
    this.noise = buf;
    const src = actx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    this.roar = actx.createGain(); this.roar.gain.value = 0;
    src.connect(lp); lp.connect(this.roar); this.roar.connect(dest); src.start();
  }
  /** `level`: 0 … 1+, how much fire is near and how hot. */
  update(dt: number, level: number) {
    const now = this.actx.currentTime;
    this.roar.gain.setTargetAtTime(Math.min(0.55, level * 0.35), now, 0.25);
    this.crackT -= dt * (0.5 + level * 9);
    if (level > 0.03 && this.crackT <= 0) { this.crackT = 0.2 + Math.random() * 0.9; this.pop(Math.min(0.5, 0.08 + level * 0.25)); }
  }
  private pop(gain: number) {
    const a = this.actx, s = a.createBufferSource(); s.buffer = this.noise;
    const hp = a.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1800 + Math.random() * 3500; hp.Q.value = 1.4;
    const g = a.createGain(), t = a.currentTime, d = 0.015 + Math.random() * 0.05;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(hp); hp.connect(g); g.connect(this.dest); s.start(t, Math.random() * 1.5, d + 0.02);
  }
  /** A tent catching: a rising whoosh. */
  whoosh(gain = 0.6) {
    const a = this.actx, s = a.createBufferSource(); s.buffer = this.noise;
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; const t = a.currentTime;
    lp.frequency.setValueAtTime(200, t); lp.frequency.exponentialRampToValueAtTime(2400, t + 0.7); lp.frequency.exponentialRampToValueAtTime(500, t + 1.8);
    const g = a.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(gain * 3, t + 0.35); g.gain.exponentialRampToValueAtTime(0.001, t + 1.9);
    s.connect(lp); lp.connect(g); g.connect(this.dest); s.start(t, 0, 2);
  }
}
