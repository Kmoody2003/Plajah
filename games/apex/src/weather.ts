// Dynamic weather for the region game: clear, partly cloudy, overcast, fog, rain and storm. A rig holds the current look and eases it toward a target,
// draws the 3D rain around the camera, a 2D rain / fog / lightning overlay for the map screen, and plays rain and thunder. region.ts reads `cur`
// every frame and applies it to the lights, fog, clouds, terrain wetness and grip. Races have a weather plan (what the sky will do over the race)
// and the map previews the worst of it as a forecast.
import * as THREE from 'three';
import * as THREE_GPU from 'three/webgpu';
import { attribute, cameraPosition, cos, float, instancedBufferAttribute, length, positionView, positionWorld, sin, smoothstep, texture, uniform, uv, vec2 } from 'three/tsl';
import { getPlumeTexture } from './spray';
import { RainField, type RainLight } from './rainField';
import { isRegionWebGpuActive } from './tsl/webgpuRuntime';

export interface WxParams {
  sun: number; hemi: number; exposure: number;     // multipliers on the time-of-day lights, exposure is added
  cloud: number; cloudDark: number;                // cloud opacity multiplier, 0..1 how dark they go
  fogNear: number; fogFar: number; fogGrey: number;
  rain: number; wet: number; grip: number; wind: number;
}
export interface WxDef { label: string; icon: string; temp: number; severity: number; storm?: boolean; p: WxParams }

export const WEATHERS: Record<string, WxDef> = {
  clear:    { label: 'Clear', icon: '☀', temp: 24, severity: 0, p: { sun: 1, hemi: 1, exposure: 0, cloud: 0.55, cloudDark: 0, fogNear: 1, fogFar: 1, fogGrey: 0, rain: 0, wet: 0, grip: 1, wind: 0.1 } },
  partly:   { label: 'Partly cloudy', icon: '⛅', temp: 21, severity: 1, p: { sun: 0.82, hemi: 0.95, exposure: 0.02, cloud: 1.0, cloudDark: 0.1, fogNear: 0.9, fogFar: 0.95, fogGrey: 0.06, rain: 0, wet: 0, grip: 1, wind: 0.2 } },
  overcast: { label: 'Overcast', icon: '☁', temp: 17, severity: 2, p: { sun: 0.4, hemi: 0.82, exposure: 0.12, cloud: 1.5, cloudDark: 0.45, fogNear: 0.5, fogFar: 0.6, fogGrey: 0.38, rain: 0, wet: 0.05, grip: 0.98, wind: 0.3 } },
  fog:      { label: 'Fog', icon: '🌫', temp: 12, severity: 3, p: { sun: 0.3, hemi: 0.9, exposure: 0.16, cloud: 1.2, cloudDark: 0.3, fogNear: 0.02, fogFar: 0.1, fogGrey: 0.82, rain: 0, wet: 0.25, grip: 0.95, wind: 0.05 } },
  rain:     { label: 'Rain', icon: '🌧', temp: 14, severity: 4, p: { sun: 0.22, hemi: 0.7, exposure: 0.2, cloud: 1.7, cloudDark: 0.66, fogNear: 0.25, fogFar: 0.3, fogGrey: 0.62, rain: 0.75, wet: 0.88, grip: 0.82, wind: 0.35 } },
  storm:    { label: 'Thunderstorm', icon: '⛈', temp: 13, severity: 5, storm: true, p: { sun: 0.1, hemi: 0.55, exposure: 0.28, cloud: 2.0, cloudDark: 0.86, fogNear: 0.12, fogFar: 0.2, fogGrey: 0.72, rain: 1, wet: 1, grip: 0.7, wind: 0.8 } },
};
export const WEATHER_KEYS = Object.keys(WEATHERS);

/** the worst weather in a plan, which is what the map shows as the forecast */
export function worstOf(plan: { w: string }[]): string {
  return plan.reduce((a, b) => (WEATHERS[b.w].severity > WEATHERS[a].severity ? b.w : a), plan[0].w);
}
export function forecastText(plan: { w: string }[]): string {
  const names: string[] = [];
  for (const p of plan) { const l = WEATHERS[p.w].label; if (names[names.length - 1] !== l) names.push(l); }
  return names.join(' → ');
}

const copyP = (p: WxParams): WxParams => ({ ...p });

export class WeatherRig {
  cur: WxParams = copyP(WEATHERS.partly.p);
  target: WxParams = copyP(WEATHERS.partly.p);
  name = 'partly';
  flash = 0;
  /** under cover (the salt mine, 366 m down): no rain, no wet, no lightning; the weather picks up again on the way out */
  sheltered = false;
  /** the camera is in a subway or rail tunnel: the rain still falls outside, but none is drawn round the camera and it is barely heard */
  covered = false;
  private fast = false;
  private nextBolt = 6;
  private t = 0;
  private rain: THREE.LineSegments;
  /** WebGPU: the rain is worked out on the graphics card (rainField.ts); WebGL still moves its own lines */
  private field: RainField | null = null;
  /** the light the drops catch, set by the game each frame */
  rainLight: RainLight | null = null;
  private rainPos: Float32Array;
  private off: Float32Array;
  private N = 9000;
  /** drops actually simulated and drawn at full rain (setBudget, per graphics tier): the streaks are rebuilt on the CPU every frame */
  private budget = 9000;
  private overlay: HTMLCanvasElement;
  private octx: CanvasRenderingContext2D;
  private streaks: { x: number; y: number; l: number; v: number }[] = [];
  private actx: AudioContext | null = null;
  private rainGain: GainNode | null = null;
  private out: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private level = 0.5;
  private lastCamera = new THREE.Vector3();
  private cameraVelocity = new THREE.Vector3();
  private rainInitialized = false;
  /** the wind at ground level, m/s on world x / z, gusts included: rain, spray, dust and the lens drops all drift with it */
  readonly windVec = new THREE.Vector2();
  /** 0..1, how strong the current gust is (a gust front leans the rain over and drives it at the glass) */
  gust = 0;
  private windDir = Math.random() * Math.PI * 2;
  private gustT = 0; private gustPeak = 0; private gustLen = 0; private nextGust = 4;
  private dropVar: Float32Array;
  private mistCount = 36;
  private mistPos: Float32Array;
  private mistSize: Float32Array;
  private mistAlpha: Float32Array;
  private mistRot: Float32Array;
  private mistSeed: Float32Array;
  private mistObj: THREE.Object3D;
  private mistPosAttr: THREE.BufferAttribute;
  private mistSizeAttr: THREE.BufferAttribute;
  private mistAlphaAttr: THREE.BufferAttribute;
  private mistRotAttr: THREE.BufferAttribute;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private mistTintU: any = null;
  private mistInit = false;
  private readonly mistDisabledByUrl = typeof location !== 'undefined' && location.search.includes('mist=0');
  /** how many mist sheets draw (the tier's budget, `?mist=0` none): when 0, mistObj stays hidden and zero buffers upload */
  private mistActive = typeof location !== 'undefined' && location.search.includes('mist=0') ? 0 : 36;

  constructor(scene: THREE.Scene) {
    this.off = new Float32Array(this.N * 3);
    for (let i = 0; i < this.N; i++) { this.off[i * 3] = (Math.random() - 0.5) * 80; this.off[i * 3 + 1] = Math.random() * 45; this.off[i * 3 + 2] = (Math.random() - 0.5) * 80; }
    this.rainPos = new Float32Array(this.N * 6);
    this.dropVar = new Float32Array(this.N);                     // per drop: size class (big drops fall faster and drift less)
    for (let i = 0; i < this.N; i++) this.dropVar[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    const nrm = new Float32Array(this.N * 6);
    for (let i = 0; i < this.N * 2; i++) nrm[i * 3 + 1] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const al = new Float32Array(this.N * 2); for (let i = 0; i < this.N; i++) { al[i * 2] = 1; al[i * 2 + 1] = 0; }       // bright head, fading tail: reads as motion blur
    g.setAttribute('aA', new THREE.BufferAttribute(al, 1));
    // hair-thin streaks; none right at the lens (those read as cartoon lines), thinning out with distance
    let rainMat: THREE.Material;
    if (isRegionWebGpuActive()) {
      this.field = new RainField(this.N); scene.add(this.field.mesh as unknown as THREE.Mesh);
      rainMat = new THREE.Material();
    } else {
      rainMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, fog: true,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uOp: { value: 0 }, uCol: { value: new THREE.Color(0xaabccc) } }]),
        vertexShader: `attribute float aA; varying float vA;
          #include <fog_pars_vertex>
          void main() { vec4 wp = modelMatrix * vec4(position, 1.0); float d = length(cameraPosition - wp.xyz); vA = aA * smoothstep(2.5, 7.0, d) * (1.0 - smoothstep(28.0, 55.0, d)); vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: `uniform float uOp; uniform vec3 uCol; varying float vA;
          #include <fog_pars_fragment>
          void main() { gl_FragColor = vec4(uCol, vA * uOp);
          #include <fog_fragment>
          }`,
      });
    }
    this.rain = new THREE.LineSegments(g, rainMat);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 9;
    this.rain.visible = false;
    if (!this.field) scene.add(this.rain);
    // Simulated atmospheric rain-mist sheets drifting with the wind across wet asphalt & between buildings
    this.mistPos = new Float32Array(this.mistCount * 3);
    this.mistSize = new Float32Array(this.mistCount);
    this.mistAlpha = new Float32Array(this.mistCount);
    this.mistRot = new Float32Array(this.mistCount);
    this.mistSeed = new Float32Array(this.mistCount * 3);
    for (let i = 0; i < this.mistCount; i++) {
      this.mistSeed[i * 3] = Math.random();
      this.mistSeed[i * 3 + 1] = Math.random();
      this.mistSeed[i * 3 + 2] = 0.6 + Math.random() * 0.9;
      this.mistRot[i] = Math.random() * Math.PI * 2;
    }
    const mistTex = getPlumeTexture();
    if (isRegionWebGpuActive()) {
      this.mistPosAttr = new THREE.InstancedBufferAttribute(this.mistPos, 3).setUsage(THREE.DynamicDrawUsage);
      this.mistSizeAttr = new THREE.InstancedBufferAttribute(this.mistSize, 1).setUsage(THREE.DynamicDrawUsage);
      this.mistAlphaAttr = new THREE.InstancedBufferAttribute(this.mistAlpha, 1).setUsage(THREE.DynamicDrawUsage);
      this.mistRotAttr = new THREE.InstancedBufferAttribute(this.mistRot, 1).setUsage(THREE.DynamicDrawUsage);
      const uMistTint = uniform(new THREE.Color(0.72, 0.78, 0.86));
      this.mistTintU = uMistTint;
      const mMat = new THREE_GPU.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: true });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aP: any = instancedBufferAttribute(this.mistPosAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aS: any = instancedBufferAttribute(this.mistSizeAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aAl: any = instancedBufferAttribute(this.mistAlphaAttr);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const aR: any = instancedBufferAttribute(this.mistRotAttr);
      mMat.positionNode = aP;
      mMat.scaleNode = aS;
      const u0 = uv().sub(vec2(0.5, 0.5));
      const cR = cos(aR), sR = sin(aR);
      const ruv = vec2(u0.x.mul(cR).sub(u0.y.mul(sR)), u0.x.mul(sR).add(u0.y.mul(cR))).add(vec2(0.5, 0.5));
      const pl = texture(mistTex, ruv);
      const distV = positionView.z.negate();
      const fadeD = smoothstep(float(8.0), float(24.0), distV).mul(float(1.0).sub(smoothstep(float(75.0), float(125.0), distV)));
      mMat.colorNode = uMistTint.mul(pl.r);
      mMat.opacityNode = pl.a.mul(aAl).mul(fadeD);
      const ms = new THREE.Sprite(mMat as unknown as THREE.SpriteMaterial);
      (ms as unknown as { count: number }).count = this.mistCount;
      ms.frustumCulled = false;
      ms.renderOrder = 5;
      ms.visible = false;
      this.mistObj = ms;
      scene.add(ms);
    } else {
      const mg = new THREE.BufferGeometry();
      this.mistPosAttr = new THREE.BufferAttribute(this.mistPos, 3).setUsage(THREE.DynamicDrawUsage);
      this.mistSizeAttr = new THREE.BufferAttribute(this.mistSize, 1).setUsage(THREE.DynamicDrawUsage);
      this.mistAlphaAttr = new THREE.BufferAttribute(this.mistAlpha, 1).setUsage(THREE.DynamicDrawUsage);
      this.mistRotAttr = new THREE.BufferAttribute(this.mistRot, 1).setUsage(THREE.DynamicDrawUsage);
      mg.setAttribute('position', this.mistPosAttr);
      mg.setAttribute('aSize', this.mistSizeAttr);
      mg.setAttribute('aAlpha', this.mistAlphaAttr);
      mg.setAttribute('aRot', this.mistRotAttr);
      const mMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, fog: true,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uCol: { value: new THREE.Color(0.72, 0.78, 0.86) }, uPlume: { value: mistTex } }]),
        vertexShader: `attribute float aSize; attribute float aAlpha; attribute float aRot; varying float vA; varying float vR;
          #include <fog_pars_vertex>
          void main(){ vec4 mvPosition = modelViewMatrix * vec4(position,1.0); float d = -mvPosition.z;
          vA = aAlpha * smoothstep(8.0,24.0,d) * (1.0 - smoothstep(75.0,125.0,d)); vR = aRot;
          gl_PointSize = clamp(aSize * 460.0 / max(d,1.0), 4.0, 260.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: `uniform vec3 uCol; uniform sampler2D uPlume; varying float vA; varying float vR;
          #include <fog_pars_fragment>
          void main(){ vec2 c=gl_PointCoord-0.5; float cs=cos(vR),sn=sin(vR);
          vec4 pl=texture2D(uPlume, vec2(c.x*cs-c.y*sn, c.x*sn+c.y*cs)+0.5);
          float a=pl.a*vA; if(a<0.004) discard; gl_FragColor=vec4(uCol*pl.r,a);
          #include <fog_fragment>
          }`,
      });
      this.mistTintU = mMat.uniforms.uCol;
      const mp = new THREE.Points(mg, mMat);
      mp.frustumCulled = false; mp.renderOrder = 5; mp.visible = false;
      this.mistObj = mp;
      scene.add(mp);
    }
    // 2D overlay for the map screen
    const c = document.createElement('canvas');
    c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;display:none';
    document.body.appendChild(c);
    this.overlay = c;
    this.octx = c.getContext('2d')!;
    for (let i = 0; i < 260; i++) this.streaks.push({ x: Math.random(), y: Math.random(), l: 0.02 + Math.random() * 0.05, v: 0.9 + Math.random() * 0.9 });
  }

  setWeather(name: string, instant = false, fast = false): void {
    const d = WEATHERS[name];
    if (!d) return;
    this.name = name;
    this.target = copyP(d.p);
    this.fast = fast;
    if (instant) this.cur = copyP(d.p);
  }
  setAudioLevel(v: number): void { this.level = v; }
  /** how many rain drops to simulate at full rain (the graphics tier's budget): 9000 high, fewer on the lower tiers */
  setBudget(n: number): void { this.budget = Math.max(500, Math.min(this.N, Math.floor(n))); }
  /** mist sheets for the graphics tier (36 high; 0 when volumetric AirVolume handles rain mist): each is a big blended sprite */
  setMistBudget(n: number): void { if (!this.mistDisabledByUrl) this.mistActive = Math.max(0, Math.min(this.mistCount, Math.floor(n))); }

  /**
   * Build the rain's GPU pipeline now (the menu / the pre-race intro), not the first frame it rains: returns the rain mesh made visible around the
   * camera with its streaks filled in, for the caller to compile; call the returned restore() after.
   */
  prepareWarm(cam: THREE.Vector3): { obj: THREE.Object3D; restore: () => void } {
    if (this.field) { const f = this.field, was = f.mesh.visible; f.step(0, cam, this.cameraVelocity, this.windVec, 0, 0.5, 0, 64, this.rainLight); f.mesh.visible = true; return { obj: f.mesh as unknown as THREE.Object3D, restore: () => { f.mesh.visible = was; } }; }
    const was = this.rain.visible, n = Math.min(64, this.N);
    for (let i = 0; i < n; i++) {
      const j = i * 6, x = cam.x + (i % 8) - 4, z = cam.z + Math.floor(i / 8) - 4 + 10, y = cam.y + 2;
      this.rainPos[j] = x; this.rainPos[j + 1] = y; this.rainPos[j + 2] = z; this.rainPos[j + 3] = x; this.rainPos[j + 4] = y + 0.3; this.rainPos[j + 5] = z;
    }
    this.rain.geometry.setDrawRange(0, n * 2);
    (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.rain.geometry.computeBoundingSphere();
    this.rain.visible = true;
    return { obj: this.rain, restore: () => { this.rain.visible = was; this.rainInitialized = false; } };
  }

  /**
   * call after a user gesture: starts the rain bed. Pass the game's own context and SFX bus so the rain and thunder run on the same audio thread as the
   * engine (a second AudioContext is a second real-time thread competing for the same CPU) and follow the SFX slider and the pause.
   */
  ensureAudio(shared?: AudioContext | null, out?: AudioNode | null): void {
    if (this.actx) { if (this.actx.state === 'suspended') void this.actx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!shared && !AC) return;
    const ctx = shared ?? new AC({ latencyHint: 'balanced' });
    this.actx = ctx;
    this.out = out ?? ctx.destination;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 0.5;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(bp); bp.connect(hp); hp.connect(g); g.connect(this.out);
    src.start();
    this.rainGain = g;
  }
  private thunder(delay: number, power: number): void {
    const ctx = this.actx; if (!ctx || !this.noise) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(420, t); lp.frequency.exponentialRampToValueAtTime(70, t + 2.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55 * power * this.level, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0005, t + 2.8);
    src.connect(lp); lp.connect(g); g.connect(this.out ?? ctx.destination);
    src.start(t); src.stop(t + 3);
  }
  setPaused(p: boolean): void { if (this.rainGain && this.actx) this.rainGain.gain.setTargetAtTime(p ? 0 : this.cur.rain * 0.07 * this.level, this.actx.currentTime, 0.2); }

  step(dt: number, cam: THREE.Vector3, mapMode: boolean, carSpeed = 0, muted = false, recorded = false): void {
    dt = Math.max(0, Math.min(dt, 0.05));
    this.t += dt;
    const k = 1 - Math.exp(-dt / (this.fast ? 0.9 : 7));
    const c = this.cur as unknown as Record<string, number>, tg = this.target as unknown as Record<string, number>;
    if (!recorded) for (const key of Object.keys(c)) c[key] += (tg[key] - c[key]) * k;
    if (this.sheltered) { this.cur.rain = 0; this.cur.wet = 0; this.flash = 0; }
    if (!recorded) this.stepWind(dt);
    // lightning: bright flashes with thunder a moment later
    this.flash = Math.max(0, this.flash - dt * 6);
    if (!recorded && WEATHERS[this.name].storm && this.cur.rain > 0.8 && !this.sheltered) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.flash = 1;
        this.nextBolt = 3 + Math.random() * 9;
        if (!muted) this.thunder(0.35 + Math.random() * 1.6, 0.5 + Math.random() * 0.5);
        if (Math.random() < 0.4) setTimeout(() => { this.flash = Math.max(this.flash, 0.7); }, 110);
      }
    }
    // 3D rain around the camera (in the race)
    const rain = this.cur.rain;
    this.rain.visible = !this.field && !mapMode && !this.covered && rain > 0.03; if (this.field) this.field.mesh.visible = !mapMode && !this.covered && rain > 0.03;
    const teleported = !this.rainInitialized || cam.distanceToSquared(this.lastCamera) > 120 * 120;
    if (!teleported && dt > 0.0001) this.cameraVelocity.copy(cam).sub(this.lastCamera).divideScalar(dt).clampLength(0, 120);
    else this.cameraVelocity.set(0, 0, 0);
    this.lastCamera.copy(cam); this.rainInitialized ||= !!this.field;
    if (this.field?.mesh.visible) this.field.step(dt, cam, this.cameraVelocity, this.windVec, this.gust, rain, this.flash, this.budget * rain, this.rainLight);
    if (this.rain.visible) {
      const opK = Math.min(1.5, Math.sqrt(this.N / this.budget));      // fewer drops on a lower tier: each a little brighter, so the rain reads as heavy
      {
        const material = this.rain.material as THREE.ShaderMaterial;
        material.uniforms.uOp.value = (0.10 + rain * 0.17) * opK;
        (material.uniforms.uCol.value as THREE.Color).setScalar(0.48 + this.flash * 1.5);
      }
      const wx = this.windVec.x, wz = this.windVec.y;
      const count = Math.floor(this.budget * rain);
      this.rain.geometry.setDrawRange(0, count * 2);
      const cvx = this.cameraVelocity.x, cvy = this.cameraVelocity.y, cvz = this.cameraVelocity.z;
      for (let i = 0; i < count; i++) {
        const big = this.dropVar[i];
        // terminal speed of a 1-4 mm drop is ~4-9 m/s; drops are carried by the wind (small ones nearly fully), with a little eddy wobble each
        const fall = 5.2 + big * 3.8;
        const carry = 0.95 - big * 0.25, wob = Math.sin(this.t * (1.3 + big) + i) * (0.4 + this.gust * 1.2);
        const vx = wx * carry + wob * 0.6, vz = wz * carry - wob * 0.4;
        let x = this.off[i * 3] + vx * dt, y = this.off[i * 3 + 1] - fall * dt, z = this.off[i * 3 + 2] + vz * dt;
        if (teleported || Math.abs(x - cam.x) > 40 || Math.abs(z - cam.z) > 40 || y < cam.y - 8 || y > cam.y + 42) {
          // respawn upwind so a strong crosswind doesn't leave a dry patch on the lee side of the box
          x = cam.x + (Math.random() - 0.5) * 80 - wx * 0.6; z = cam.z + (Math.random() - 0.5) * 80 - wz * 0.6;
          y = cam.y + (teleported ? Math.random() * 48 - 6 : 32 + Math.random() * 8);
        }
        this.off[i * 3] = x; this.off[i * 3 + 1] = y; this.off[i * 3 + 2] = z;
        // the streak is the drop's path relative to the camera over a 1/50 s shutter: slanted by the wind, raked back by the car's own speed
        const j = i * 6, shutter = 0.016 + (i % 7) * 0.0012;
        this.rainPos[j] = x; this.rainPos[j + 1] = y; this.rainPos[j + 2] = z;
        this.rainPos[j + 3] = x - (vx - cvx) * shutter;
        this.rainPos[j + 4] = y + (fall + cvy) * shutter;
        this.rainPos[j + 5] = z - (vz - cvz) * shutter;
      }
      this.rainInitialized = true;
      (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    // Simulated drifting rain mist sheets across the road/city during rain & storms (skipped completely when mistActive === 0, e.g. AirVolume active)
    const showMist = this.mistActive > 0 && !mapMode && !this.covered && rain > 0.14;
    this.mistObj.visible = showMist;
    if (showMist) {
      if (this.mistTintU) (this.mistTintU.value as THREE.Color).setRGB(0.68 + this.flash * 0.6, 0.74 + this.flash * 0.65, 0.82 + this.flash * 0.7);
      const wxM = this.windVec.x * 0.65, wzM = this.windVec.y * 0.65;
      const mStr = Math.min(1, (rain - 0.14) / 0.75);
      for (let i = 0; i < this.mistCount; i++) {
        let mx = this.mistPos[i * 3] + wxM * dt;
        let my = this.mistPos[i * 3 + 1];
        let mz = this.mistPos[i * 3 + 2] + wzM * dt;
        if (!this.mistInit || teleported || Math.abs(mx - cam.x) > 78 || Math.abs(mz - cam.z) > 78 || my < cam.y - 12 || my > cam.y + 30) {
          mx = cam.x + (Math.random() - 0.5) * 145;
          mz = cam.z + (Math.random() - 0.5) * 145;
          my = cam.y + (Math.random() - 0.15) * 14;
        }
        this.mistPos[i * 3] = mx; this.mistPos[i * 3 + 1] = my; this.mistPos[i * 3 + 2] = mz;
        // a sheet's size is capped by its distance from the camera (half of it): a 20-44 m sheet a few metres away covered the whole screen, and a
        // dozen of those stacked up were full-screen blended layers every frame (rain's big frame drop on iGPUs); from further off nothing changes
        const cdx = mx - cam.x, cdy = my - cam.y, cdz = mz - cam.z, cd = Math.sqrt(cdx * cdx + cdy * cdy + cdz * cdz);
        const on = i < this.mistActive ? 1 : 0;
        this.mistSize[i] = Math.min((20 + this.mistSeed[i * 3] * 24) * (0.75 + 0.45 * mStr), Math.max(3, cd * 0.5)) * on;
        // fade a sheet as it nears the camera too, so the cap never shows as a pop
        this.mistAlpha[i] = (0.045 + this.mistSeed[i * 3 + 1] * 0.055) * mStr * Math.min(1, Math.max(0, (cd - 4) / 14)) * on;
        this.mistRot[i] += dt * (0.04 + this.mistSeed[i * 3 + 2] * 0.05) * (i % 2 === 0 ? 1 : -1);
      }
      this.mistInit = true;
      this.mistPosAttr.needsUpdate = true;
      this.mistSizeAttr.needsUpdate = true;
      this.mistAlphaAttr.needsUpdate = true;
      this.mistRotAttr.needsUpdate = true;
    }
    if (this.rainGain && this.actx) this.rainGain.gain.setTargetAtTime(muted ? 0 : rain * (this.covered ? 0.006 : 0.07) * (1 + this.gust * 0.6) * this.level, this.actx.currentTime, 0.3);
    // map overlay
    const show = mapMode && (rain > 0.03 || this.cur.fogGrey > 0.3 || this.flash > 0.02);
    this.overlay.style.display = show ? 'block' : 'none';
    if (show) this.drawOverlay(dt);
  }

  /**
   * Wind: a mean speed from the weather (a breeze in clear weather, ~11-13 m/s in a storm), a direction that wanders slowly, turbulence, and
   * gust fronts (a ~1 s rise, a few seconds held, a slow fade) that come more often and harder the rougher the weather.
   */
  private stepWind(dt: number): void {
    const w = this.cur.wind;
    this.windDir += (Math.sin(this.t * 0.031) * 0.02 + Math.sin(this.t * 0.0071 + 1.3) * 0.012) * dt * (1 + w);
    this.nextGust -= dt;
    if (this.nextGust <= 0 && w > 0.12) {
      this.gustT = 0; this.gustLen = 2.5 + Math.random() * 4.5; this.gustPeak = (0.35 + Math.random() * 0.65) * Math.min(1, w * 1.3);
      this.nextGust = this.gustLen + (3 + Math.random() * 10) * (1.4 - Math.min(1, w));
    }
    this.gustT += dt;
    const g = this.gustT < this.gustLen ? this.gustPeak * Math.min(1, this.gustT / 1.1) * Math.min(1, (this.gustLen - this.gustT) / 1.8 + 0.2) : 0;
    this.gust += (g - this.gust) * Math.min(1, dt * 3);
    const turb = 1 + (Math.sin(this.t * 1.7) * 0.5 + Math.sin(this.t * 2.9 + 0.7) * 0.3 + Math.sin(this.t * 0.53) * 0.4) * 0.12 * (0.5 + w);
    const speed = (0.6 + w * 13.5) * turb * (1 + this.gust * 0.75);
    const dir = this.windDir + this.gust * 0.25 * Math.sin(this.t * 0.4);         // a gust veers the wind a little
    this.windVec.set(Math.sin(dir) * speed, Math.cos(dir) * speed);
  }

  private drawOverlay(dt: number): void {
    const c = this.overlay, ctx = this.octx;
    if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight; }
    ctx.clearRect(0, 0, c.width, c.height);
    const fog = this.cur.fogGrey;
    if (fog > 0.2) {
      const g = ctx.createLinearGradient(0, 0, 0, c.height);
      g.addColorStop(0, `rgba(150,160,175,${fog * 0.22})`); g.addColorStop(0.6, `rgba(170,178,190,${fog * 0.34})`); g.addColorStop(1, `rgba(150,158,170,${fog * 0.2})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
    }
    const rain = this.cur.rain;
    if (rain > 0.03) {
      ctx.strokeStyle = `rgba(210,222,240,${0.18 + rain * 0.3})`;
      ctx.lineWidth = 1.2;
      const n = Math.floor(this.streaks.length * rain);
      const slant = 0.12 + this.windVec.length() * 0.035;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const s = this.streaks[i];
        s.y += s.v * dt * 1.3; s.x += slant * s.v * dt * 0.5;
        if (s.y > 1.05) { s.y = -0.06; s.x = Math.random(); }
        if (s.x > 1.05) s.x -= 1.1;
        const x = s.x * c.width, y = s.y * c.height;
        ctx.moveTo(x, y); ctx.lineTo(x - slant * s.l * c.height, y + s.l * c.height);
      }
      ctx.stroke();
      ctx.fillStyle = `rgba(20,26,40,${rain * 0.16})`; ctx.fillRect(0, 0, c.width, c.height);
    }
    if (this.flash > 0.02) { ctx.fillStyle = `rgba(220,230,255,${this.flash * 0.45})`; ctx.fillRect(0, 0, c.width, c.height); }
  }
}
