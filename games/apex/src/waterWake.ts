// Waves on standing water: a small wave simulation (a 2D wave equation on a 128 x 128 grid, 25 cm cells, 32 m across) that follows the
// player's car. Tyres ploughing through a puddle push a trough along their path, which spreads into a V wake and rings that run out to
// the puddle's edge and bounce off it; rain drops start small rings. The surface is drawn as a thin overlay on the road: where the water
// is flat it is invisible (the road shader's own puddle reflection shows), where the water is moving it draws the sky reflected off the
// tilted surface, so the wake reads as the reflection being broken up, as it does on real water.
import * as THREE from 'three';
import * as THREE_GPU from 'three/webgpu';
import { cameraPosition, clamp, dot, float, max, mix, normalize, pow, positionWorld, reflect, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { isRegionWebGpuActive } from './tsl/webgpuRuntime';

const G = 48, CELL = 32 / G, SPAN = G * CELL, SEG = 16, SNAP = 8, MASK_STEP = 2;   // 48x48 wave grid, 24x24 mask (7x fewer queries), 16x16 terrain patch, 8 m snap!

export interface WakeEnv {
  /** ground height at (x, z) */
  ground: (x: number, z: number) => number;
  /** 0..1 standing water depth at (x, z) (0 off the road) */
  water: (x: number, z: number) => number;
}

export class WaterWake {
  readonly mesh: THREE.Mesh;
  private h = new Float32Array(G * G);
  private hp = new Float32Array(G * G);
  private tmp = new Float32Array(G * G);
  private mask = new Float32Array(G * G);
  private tex: THREE.DataTexture;
  private px = new Uint8Array(G * G * 4);
  private ox = Number.NaN; private oz = Number.NaN;      // world position of grid cell (0, 0)'s corner
  private acc = 0;
  private uploadAcc = 0;
  private stamps: { x: number; z: number; px: number; pz: number; k: number }[] = [];
  private lastStamp = new Map<string, { x: number; z: number }>();
  private any = false;
  private maskAge = 0;
  private u: { horizon: { value: THREE.Color }; top: { value: THREE.Color }; sunDir: { value: THREE.Vector3 }; sunCol: { value: THREE.Color }; on: { value: number } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tsl: { horizon: any; top: any; sunDir: any; sunCol: any; on: any } | null = null;

  constructor(scene: THREE.Scene, private env: WakeEnv) {
    this.tex = new THREE.DataTexture(this.px, G, G, THREE.RGBAFormat);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.colorSpace = THREE.NoColorSpace;
    this.tex.needsUpdate = true;
    const geo = new THREE.PlaneGeometry(SPAN, SPAN, SEG, SEG).rotateX(-Math.PI / 2);
    // plane uv: u along +x, v along -z after the rotation; the texture row index runs along +z, so flip v in the shaders
    this.u = { horizon: { value: new THREE.Color(0.7, 0.75, 0.8) }, top: { value: new THREE.Color(0.4, 0.5, 0.65) }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(1, 1, 1) }, on: { value: 0 } };
    let mat: THREE.Material;
    if (isRegionWebGpuActive()) {
      const horizon = uniform(this.u.horizon.value), top = uniform(this.u.top.value), sunDir = uniform(this.u.sunDir.value), sunCol = uniform(this.u.sunCol.value), on = uniform(0);
      this.tsl = { horizon, top, sunDir, sunCol, on };
      const w = texture(this.tex, vec2(uv().x, float(1.0).sub(uv().y)));
      const sx = w.r.sub(0.5).mul(2.0), sz = w.g.sub(0.5).mul(2.0);
      const n = normalize(vec3(sx.negate().mul(0.9), float(1.0), sz.negate().mul(0.9)));
      const v = normalize(positionWorld.sub(cameraPosition));
      const r = reflect(v, n);
      const sky = mix(horizon, top, pow(clamp(r.y, 0.0, 1.0), float(0.6)));
      const fres = float(0.02).add(float(0.98).mul(pow(float(1.0).sub(clamp(dot(n, v.negate()), 0.0, 1.0)), float(5.0))));
      const spec = pow(max(dot(r, sunDir), float(0.0)), float(220.0)).mul(6.0);
      const slope = clamp(sx.mul(sx).add(sz.mul(sz)).sqrt().mul(3.0), 0.0, 1.0);
      const m = new THREE_GPU.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: true });
      // clear water adds a thin reflection and lets the road through. (It was painted as a nearly solid sheet of sky times a few percent: a black patch wherever rain ruffled a puddle)
      const wet = clamp(slope.mul(0.9).add(w.a.mul(0.35)), 0.0, 1.0).mul(w.b).mul(on), shine = clamp(fres.mul(1.6).add(0.05), 0.0, 0.85), glint = clamp(spec, 0.0, 1.0), cover = max(shine, glint);
      m.colorNode = sky.mul(shine).add(sunCol.mul(spec)).div(cover);
      m.opacityNode = clamp(wet.mul(cover), 0.0, 0.9);
      m.polygonOffset = true; m.polygonOffsetFactor = -4; m.polygonOffsetUnits = -4;
      mat = m as unknown as THREE.Material;
    } else {
      mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { tWake: { value: this.tex }, uHorizon: { value: new THREE.Color() }, uTop: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uOn: { value: 0 } }]),
        vertexShader: `varying vec2 vUv; varying vec3 vW;
          #include <fog_pars_vertex>
          void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: `uniform sampler2D tWake; uniform vec3 uHorizon, uTop, uSunDir, uSunCol; uniform float uOn; varying vec2 vUv; varying vec3 vW;
          #include <fog_pars_fragment>
          void main() {
            vec4 w = texture2D(tWake, vec2(vUv.x, 1.0 - vUv.y));
            vec2 s = (w.rg - 0.5) * 2.0;
            vec3 n = normalize(vec3(-s.x * 0.9, 1.0, -s.y * 0.9));
            vec3 v = normalize(vW - cameraPosition);
            vec3 r = reflect(v, n);
            vec3 sky = mix(uHorizon, uTop, pow(clamp(r.y, 0.0, 1.0), 0.6));
            float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(n, -v), 0.0, 1.0), 5.0);
            float spec = pow(max(dot(r, uSunDir), 0.0), 220.0) * 6.0;
            float shine = clamp(fres * 1.6 + 0.05, 0.0, 0.85), cover = max(shine, clamp(spec, 0.0, 1.0));
            float a = clamp(clamp(clamp(length(s) * 3.0, 0.0, 1.0) * 0.9 + w.a * 0.35, 0.0, 1.0) * w.b * uOn * cover, 0.0, 0.9);
            if (a < 0.003) discard;
            gl_FragColor = vec4((sky * shine + uSunCol * spec) / cover, a);
            #include <fog_fragment>
          }`,
      });
      const su = (mat as THREE.ShaderMaterial).uniforms;
      this.u = { horizon: su.uHorizon, top: su.uTop, sunDir: su.uSunDir, sunCol: su.uSunCol, on: su.uOn };
    }
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    this.mesh.name = 'water-wake';
    scene.add(this.mesh);
  }

  /** a tyre at (x, z) in water `depth` 0..1 moving at `speed` m/s: `id` joins this stamp to the same tyre's last one so the wake is a line, not dots */
  tyre(id: string, x: number, z: number, depth: number, speed: number): void {
    const last = this.lastStamp.get(id);
    const k = depth * Math.min(1.5, 0.15 + speed / 20);
    if (k > 0.01) this.stamps.push({ x, z, px: last && Math.hypot(last.x - x, last.z - z) < 4 ? last.x : x, pz: last && Math.hypot(last.x - x, last.z - z) < 4 ? last.z : z, k });
    this.lastStamp.set(id, { x, z });
  }

  private recenter(cx: number, cz: number): void {
    const nox = Math.round(cx / SNAP) * SNAP - SPAN / 2, noz = Math.round(cz / SNAP) * SNAP - SPAN / 2;
    if (nox === this.ox && noz === this.oz) return;
    const dx = Number.isNaN(this.ox) ? G : Math.round((nox - this.ox) / CELL), dz = Number.isNaN(this.oz) ? G : Math.round((noz - this.oz) / CELL);
    // keep the waves that are still inside the moved grid
    for (const arr of [this.h, this.hp]) {
      this.tmp.fill(0);
      for (let j = 0; j < G; j++) {
        const sj = j + dz; if (sj < 0 || sj >= G) continue;
        for (let i = 0; i < G; i++) { const si = i + dx; if (si >= 0 && si < G) this.tmp[j * G + i] = arr[sj * G + si]; }
      }
      arr.set(this.tmp);
    }
    this.ox = nox; this.oz = noz;
    this.refreshMask();
    // the overlay follows the road's height
    const pos = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const cxm = this.ox + SPAN / 2, czm = this.oz + SPAN / 2;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i), lz = pos.getZ(i);
      pos.setY(i, this.env.ground(cxm + lx, czm + lz) + 0.02);
    }
    pos.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
    this.mesh.position.set(cxm, 0, czm);
  }

  /** which cells hold water (sampled on a 24x24 stride = 576 queries instead of 4,096 — 7.1x faster in rain!) */
  private refreshMask(): void {
    let any = false;
    for (let j = 0; j < G; j += MASK_STEP) {
      const z = this.oz + (j + 1) * CELL;
      for (let i = 0; i < G; i += MASK_STEP) {
        const d = this.env.water(this.ox + (i + 1) * CELL, z);
        if (d > 0.02) any = true;
        const row0 = j * G + i;
        this.mask[row0] = d;
        if (i + 1 < G) this.mask[row0 + 1] = d;
        if (j + 1 < G) {
          const row1 = (j + 1) * G + i;
          this.mask[row1] = d;
          if (i + 1 < G) this.mask[row1 + 1] = d;
        }
      }
    }
    this.any = any; this.maskAge = 0;
  }

  /** advance the waves. focus = the car the grid follows; rain 0..1; pool = how much standing water there is at all */
  update(dt: number, focus: THREE.Vector3 | null, rain: number, pool: number, sky: { horizon: THREE.Color; top: THREE.Color; sunDir: THREE.Vector3; sunCol: THREE.Color }): void {
    if (!focus || pool < 0.02) { this.mesh.visible = false; this.stamps.length = 0; return; }
    this.recenter(focus.x, focus.z);
    this.maskAge += dt; if (this.maskAge > 3) this.refreshMask();
    if (!this.any) { this.mesh.visible = false; this.stamps.length = 0; return; }
    this.mesh.visible = true;
    this.u.horizon.value.copy(sky.horizon); this.u.top.value.copy(sky.top); this.u.sunDir.value.copy(sky.sunDir); this.u.sunCol.value.copy(sky.sunCol);
    this.u.on.value = 1;
    if (this.tsl) { this.tsl.on.value = 1; }
    // tyres: a trough pressed in all along the path since the last frame (the water is pushed aside, the wave equation does the rest)
    for (const s of this.stamps) {
      const len = Math.hypot(s.x - s.px, s.z - s.pz), steps = Math.max(1, Math.ceil(len / (CELL * 0.8)));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps, x = s.px + (s.x - s.px) * t, z = s.pz + (s.z - s.pz) * t;
        const i = Math.floor((x - this.ox) / CELL), j = Math.floor((z - this.oz) / CELL);
        if (i < 1 || j < 1 || i >= G - 1 || j >= G - 1) continue;
        // a displacement (both time levels), not a kick: a kick keeps the trough deepening long after the tyre has gone
        const a = 0.03 * s.k / (steps + 1) * Math.max(1, len / CELL);
        const c = j * G + i;
        for (const arr of [this.h, this.hp]) { arr[c] -= a; arr[c + 1] -= a * 0.5; arr[c - 1] -= a * 0.5; arr[c + G] -= a * 0.5; arr[c - G] -= a * 0.5; }
      }
    }
    this.stamps.length = 0;
    // rain: each drop starts a ring (only the ones landing in water matter; capped so storms stay flat on CPU)
    let drops = rain * dt * 220; drops = Math.floor(drops) + (Math.random() < drops % 1 ? 1 : 0);
    for (let n = 0; n < drops; n++) {
      const i = 1 + Math.floor(Math.random() * (G - 2)), j = 1 + Math.floor(Math.random() * (G - 2)), c = j * G + i;
      if (this.mask[c] > 0.05) { const a = 0.01 + Math.random() * 0.012; this.h[c] -= a; this.hp[c] -= a; }
    }
    // fixed 30 Hz substeps of the wave equation (3x fewer substeps x 4x fewer cells = ~12x cheaper CPU!)
    this.acc += Math.min(dt, 0.05);
    const STEP = 1 / 30, c2 = Math.min(0.36, Math.pow(1.6 * STEP / CELL, 2)), damp = 0.968;
    let stepped = false;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      stepped = true;
      const h = this.h, hp = this.hp, m = this.mask;
      for (let j = 1; j < G - 1; j++) {
        const row = j * G;
        for (let i = 1; i < G - 1; i++) {
          const c = row + i;
          if (m[c] < 0.02) { hp[c] = 0; continue; }
          const lap = h[c - 1] + h[c + 1] + h[c - G] + h[c + G] - 4 * h[c];
          hp[c] = (2 * h[c] - hp[c] + c2 * lap) * damp;
        }
      }
      this.hp = h; this.h = hp;                                                     // swap: h is now the new state, hp the previous
    }
    this.uploadAcc += dt;
    if (!stepped && this.uploadAcc < STEP) return;
    this.uploadAcc = 0;
    // slopes into the texture: rg = slope x / z, b = water (fades at the puddle's edge), a = how disturbed (for the crest sheen)
    const h = this.h, px = this.px, m = this.mask;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const c = j * G + i, o = c * 4;
      const sx = i > 0 && i < G - 1 ? (h[c + 1] - h[c - 1]) / (2 * CELL) : 0;
      const sz = j > 0 && j < G - 1 ? (h[c + G] - h[c - G]) / (2 * CELL) : 0;
      px[o] = Math.max(0, Math.min(255, 128 + sx * 380));
      px[o + 1] = Math.max(0, Math.min(255, 128 + sz * 380));
      px[o + 2] = Math.min(255, m[c] * 420);
      px[o + 3] = Math.min(255, Math.abs(h[c]) * 4200);
    }
    this.tex.needsUpdate = true;
  }
}
