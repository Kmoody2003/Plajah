// What moving hulls and falling bodies do to the water (core/ocean.ts):
//
// · Wake: soft patches of foam laid on the surface behind a hull and peeled off its bow either side, each riding
//   the swell, spreading and fading (one instanced draw). Hulls call `trail()` each frame with their speed.
// · Spray: white water thrown up — oar strokes, a bow slamming into a wave, a raider going over the side, burning
//   timbers falling, a ship going down. Camera-facing cards with gravity and drag (one instanced draw).
//
// Both are pools with a fixed size, so a busy sea never costs more than two draws.
//
// Shared since 12-13 by Era Clash 3D and Plajah Motorsport Apex (playkit/water).
import * as THREE from 'three/webgpu';
import { texture, instancedBufferAttribute, vec3, float } from 'three/tsl';
import type { Surface } from './waves';

function foamTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  // a ragged ring of bubbles: lacy foam, thin in the middle
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2, d = 18 + r() * 40, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, s = 1.5 + r() * 5;
    const fall = 1 - Math.abs(d - 40) / 30;
    g.fillStyle = `rgba(255,255,255,${(0.25 + r() * 0.5) * Math.max(0, fall)})`;
    g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function sprayTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 1, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.4, 'rgba(240,246,248,0.45)'); gr.addColorStop(1, 'rgba(230,240,245,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

interface Patch { x: number; z: number; yaw: number; s: number; grow: number; life: number; age: number; a: number }
interface Drop { p: THREE.Vector3; v: THREE.Vector3; s: number; grow: number; life: number; age: number }

export class Wake {
  readonly group = new THREE.Group();
  private patches: Patch[] = [];
  private drops: Drop[] = [];
  private foam: THREE.InstancedMesh; private spray: THREE.InstancedMesh;
  private fA: THREE.InstancedBufferAttribute; private sA: THREE.InstancedBufferAttribute;
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private qn = new THREE.Quaternion(); private e = new THREE.Euler();
  private v = new THREE.Vector3(); private sc = new THREE.Vector3(); private n = new THREE.Vector3(); private up = new THREE.Vector3(0, 1, 0);
  private acc = new Map<unknown, number>();

  /** `look`: how opaque the foam and the spray are (Era Clash's defaults; a lake under a chase camera wants less) */
  constructor(private sea: Surface, private maxPatches = 360, private maxDrops = 320, look: { foam?: number; spray?: number } = {}) {
    this.fA = new THREE.InstancedBufferAttribute(new Float32Array(maxPatches), 1);
    const fm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const ft = texture(foamTexture());
    fm.colorNode = vec3(0.78, 0.82, 0.8).mul(ft.r.mul(0.3).add(0.7));
    fm.opacityNode = ft.a.mul(instancedBufferAttribute(this.fA)).mul(float(look.foam ?? 0.85));
    this.foam = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), fm, maxPatches);
    this.foam.frustumCulled = false; this.foam.count = 0; this.foam.renderOrder = 1;

    this.sA = new THREE.InstancedBufferAttribute(new Float32Array(maxDrops), 1);
    const sm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const st = texture(sprayTexture());
    sm.colorNode = vec3(0.86, 0.9, 0.9);
    sm.opacityNode = st.a.mul(instancedBufferAttribute(this.sA)).mul(float((look.spray ?? 0.8) / 0.8));
    this.spray = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), sm, maxDrops);
    this.spray.frustumCulled = false; this.spray.count = 0; this.spray.renderOrder = 2;
    this.group.add(this.foam, this.spray);
  }

  /**
   * Keep the foam out of hulls: `mask` (a TSL bool, true where foam may show, e.g. Era Clash's Ocean.dryNode()) becomes
   * the foam's maskNode. The foam cards are flat, tilted to the swell at their centre and metres across as they spread,
   * so without it a patch the boat rides over lies across its floorboards.
   */
  setDry(mask: THREE.Node | null) {
    const m = this.foam.material as THREE.MeshBasicNodeMaterial;
    m.maskNode = mask; m.needsUpdate = true;
  }

  /**
   * A hull moving through the water: foam peels off the bow either side and trails from the stern.
   * `key` identifies the hull (emission is paced per hull); `len`, `beam` its size; `speed` m/s.
   */
  trail(key: unknown, x: number, z: number, yaw: number, speed: number, len: number, beam: number, dt: number) {
    if (speed < 0.25) return;
    const rate = Math.min(14, 2 + speed * 3.2);   // patches a second
    let a = (this.acc.get(key) ?? 0) + dt * rate;
    const s = Math.sin(yaw), c = Math.cos(yaw);
    while (a >= 1) {
      a -= 1;
      const k = Math.min(1, speed / 4);
      // the stern trail
      const lz = -len * 0.48, jit = (Math.random() - 0.5) * beam * 0.4;
      this.lay(x + lz * s + jit * c, z + lz * c - jit * s, yaw, beam * 0.9, beam * 0.5 + 0.5 * k, 7 + 4 * k, 0.5 + 0.4 * k);
      // the bow wave: a patch each side, angled out
      for (const sd of [-1, 1]) {
        const bx = sd * beam * 0.55, bz = len * 0.3;
        this.lay(x + bx * c + bz * s, z - bx * s + bz * c, yaw + sd * 0.6, beam * 0.5, 0.9 + k, 4 + 2 * k, 0.35 + 0.35 * k);
      }
    }
    this.acc.set(key, a);
  }
  private lay(x: number, z: number, yaw: number, size: number, grow: number, life: number, a: number) {
    if (this.patches.length >= this.maxPatches) this.patches.shift();
    this.patches.push({ x, z, yaw, s: size, grow, life, age: 0, a });
  }
  /** White water thrown up at `p`: `n` drops, `up` m/s, spread `out` m/s, card size `size` m. */
  splash(p: THREE.Vector3, n = 12, up = 3, out = 1.5, size = 0.5) {
    for (let i = 0; i < n; i++) {
      if (this.drops.length >= this.maxDrops) this.drops.shift();
      const a = Math.random() * Math.PI * 2, o = out * (0.3 + Math.random() * 0.7);
      this.drops.push({ p: p.clone(), v: new THREE.Vector3(Math.cos(a) * o, up * (0.5 + Math.random() * 0.6), Math.sin(a) * o),
        s: size * (0.5 + Math.random() * 0.7), grow: 0.8 + Math.random(), life: 0.7 + Math.random() * 0.8, age: 0 });
    }
    // a ring of foam where it came down
    this.lay(p.x, p.z, Math.random() * 6.28, size * 2.2, size * 2, 5, 0.7);
  }

  update(dt: number, camera: THREE.Camera) {
    // foam on the swell
    let n = 0;
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const f = this.patches[i]; f.age += dt;
      if (f.age > f.life) { this.patches.splice(i, 1); continue; }
    }
    for (const f of this.patches) {
      if (n >= this.maxPatches) break;
      const h = this.sea.heightAt(f.x, f.z) + 0.03;
      const nn = this.sea.normalAt ? this.sea.normalAt(f.x, f.z, this.n) : this.n.set(0, 1, 0);
      this.qn.setFromUnitVectors(this.up, nn);
      this.e.set(0, f.yaw, 0); this.q.setFromEuler(this.e).premultiply(this.qn);
      const sz = f.s + f.grow * f.age;
      this.m4.compose(this.v.set(f.x, h, f.z), this.q, this.sc.set(sz, 1, sz * 1.4));
      this.foam.setMatrixAt(n, this.m4);
      const k = f.age / f.life;
      this.fA.setX(n, f.a * Math.min(1, f.age * 4) * (1 - k) * (1 - k));
      n++;
    }
    this.foam.count = n; this.foam.instanceMatrix.needsUpdate = true; this.fA.needsUpdate = true;
    // spray
    n = 0;
    const cq = camera.quaternion;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]; d.age += dt;
      d.v.y -= 9.8 * dt; d.v.multiplyScalar(Math.exp(-dt * 1.2)); d.p.addScaledVector(d.v, dt);
      if (d.age > d.life || d.p.y < this.sea.heightAt(d.p.x, d.p.z) - 0.3) { this.drops.splice(i, 1); continue; }
    }
    for (const d of this.drops) {
      if (n >= this.maxDrops) break;
      const s = d.s * (1 + d.grow * d.age);
      this.m4.compose(d.p, cq, this.sc.set(s, s, 1));
      this.spray.setMatrixAt(n, this.m4);
      this.sA.setX(n, 0.8 * (1 - d.age / d.life));
      n++;
    }
    this.spray.count = n; this.spray.instanceMatrix.needsUpdate = true; this.sA.needsUpdate = true;
  }
}
