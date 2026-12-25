// Water on the camera: rain drops on the lens (chase / hood / replay cameras) or on the windscreen (dash and driver views).
//
// Every drop is a small body of water that lands, sits pinned by surface tension until it is heavy enough (or the airflow strong enough)
// to move, merges with the drops it touches, and runs: down under gravity when slow, pushed out and back by the airflow at speed on a lens,
// pushed UP the glass on a windscreen above ~50 km/h, sideways in a crosswind. A running drop leaves a trail of tiny beads behind it. A
// puddle splash or a car's spray throws a sheet of water over the glass that blurs the view and drains away.
//
// The drops are drawn into a small canvas, one texture the post pass reads with ONE tap per pixel (plus a few taps where there is water):
//   rg = the drop's surface normal (0.5 = flat), b = 0, a = water coverage. Flat water (a sheet, a film) blurs; curved water (a drop) refracts.
import * as THREE from 'three';

export type LensWaterMode = 'lens' | 'windscreen';

interface Drop {
  x: number; y: number;          // 0..1 across / down the screen (canvas orientation, y down)
  r: number;                     // radius as a fraction of the screen width
  vx: number; vy: number;        // screen widths per second
  age: number; life: number;     // beads and splash droplets evaporate / shed; big drops live until they run off
  trail: number;                 // distance run since the last bead
  stretch: number;               // 1 round .. 2.5 drawn out by its own speed
  hold: number;                  // how well this spot of glass grips it (0.45 slick .. 1.3 sticky): drops let go one by one, not all together
}

const SPRITE = 96;

/** a drop's normal + coverage as a sprite: rg = normal (flat = 0.5), a = coverage with a soft rim */
function dropSprite(soft: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = SPRITE;
  const x = c.getContext('2d')!;
  const img = x.createImageData(SPRITE, SPRITE);
  for (let j = 0; j < SPRITE; j++) {
    for (let i = 0; i < SPRITE; i++) {
      const px = (i + 0.5) / SPRITE * 2 - 1, py = (j + 0.5) / SPRITE * 2 - 1;
      // Realistic sessile teardrop meniscus: slightly tapered upper crown, gravity-bulged lower bulb
      const taper = py < 0 ? 1.0 + Math.abs(py) * 0.24 : 1.0 - py * 0.08;
      const qx = px * taper;
      const qy = py < 0 ? py * 1.12 : py * 0.90;
      const rr = qx * qx + qy * qy;
      const o = (j * SPRITE + i) * 4;
      if (rr >= 1) { img.data[o + 3] = 0; continue; }
      const h = Math.sqrt(1 - rr);
      const nx = qx / Math.max(0.22, h) * 0.62, ny = qy / Math.max(0.22, h) * 0.62;
      const len = Math.hypot(nx, ny), k = len > 1 ? 1 / len : 1;
      // stored in uv orientation (y up): the canvas texture is flipped on upload
      img.data[o] = Math.round((0.5 + nx * k * 0.5) * 255);
      img.data[o + 1] = Math.round((0.5 - ny * k * 0.5) * 255);
      img.data[o + 2] = 0;
      const edge = 1 - Math.min(1, Math.max(0, (Math.sqrt(rr) - (1 - soft)) / soft));
      img.data[o + 3] = Math.round(edge * 255);
    }
  }
  x.putImageData(img, 0, 0);
  return c;
}

/** a flat film blob (normal 0.5, soft coverage): sheets and spray mist on the glass */
function filmSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = SPRITE;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
  g.addColorStop(0, 'rgba(128,128,0,1)'); g.addColorStop(0.6, 'rgba(128,128,0,0.55)'); g.addColorStop(1, 'rgba(128,128,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, SPRITE, SPRITE);
  return c;
}

export interface LensWaterInput {
  dt: number;
  /** rain 0..1 */
  rain: number;
  /** the car's speed, m/s (forward) */
  speed: number;
  /** the wind across the view: + blows toward screen right, m/s; and how much of it blows INTO the glass (head wind), m/s */
  crossWind: number; headWind: number;
  /** 0..1 a gust front */
  gust: number;
  /** false under cover (a tunnel, a bridge deck), in the map, in a menu */
  exposed: boolean;
  /** under a roof: no spray reaches the glass and the drops on it dry off in a few seconds */
  covered?: boolean;
  mode: LensWaterMode;
  /** the camera's pitch-up, radians: a lens pointing at the sky catches more */
  aspect: number;
}

export class LensRain {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  /** WebGL cinematic pass uniforms (merged into its ShaderPass) */
  readonly uniforms = {
    tLensWater: { value: null as THREE.Texture | null },
    uLensWaterOn: { value: 0 },
    uLensRefr: { value: 0.05 },
    uLensBlur: { value: 0.006 },
  };
  enabled = true;
  /** 0 when there is no water on the glass (the post pass can skip the taps) */
  amount = 0;
  mode: LensWaterMode = 'lens';
  private ctx: CanvasRenderingContext2D;
  private drops: Drop[] = [];
  private films: { x: number; y: number; r: number; a: number; vy: number }[] = [];
  private sprite: HTMLCanvasElement; private spriteSoft: HTMLCanvasElement; private film: HTMLCanvasElement;
  private wait = 0;
  private redraw = 0;
  private W: number; private H: number;
  private maxDrops: number;
  private pendingSplash = 0;
  private pendingMist = 0;
  /** a drop is on the move: the glass is repainted often enough for it to slide, not step */
  private running = false;

  constructor(private random: () => number = Math.random, tier: 'low' | 'mid' | 'high' = 'mid') {
    this.W = tier === 'high' ? 768 : tier === 'mid' ? 512 : 384; this.H = Math.round(this.W * 9 / 16);
    this.maxDrops = tier === 'high' ? 130 : tier === 'mid' ? 72 : 40;
    this.canvas = document.createElement('canvas'); this.canvas.width = this.W; this.canvas.height = this.H;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.minFilter = THREE.LinearFilter; this.texture.magFilter = THREE.LinearFilter; this.texture.generateMipmaps = false;
    this.texture.flipY = false;                                                   // row 0 = top of the screen: TSL screen uv is top-left; the WebGL pass flips v itself
    this.uniforms.tLensWater.value = this.texture;
    this.sprite = dropSprite(0.22); this.spriteSoft = dropSprite(0.52); this.film = filmSprite();
  }

  /** a puddle splash or a wall of spray hitting the glass: strength 0..1, side -1 left .. 1 right (0 = all over) */
  splash(strength: number, side = 0): void {
    if (!this.enabled) return;
    this.pendingSplash = Math.min(1.5, this.pendingSplash + strength);
    this.splashSide = side;
  }
  private splashSide = 0;
  /** fine spray drifting onto the glass (following a car in the wet): 0..1 per second */
  mist(rate: number): void { this.pendingMist = Math.max(this.pendingMist, rate); }

  /** wipe everything (a cut, a new race, the view changed between lens and windscreen) */
  clear(): void { this.pendingSplash = this.pendingMist = 0; this.drops.length = 0; this.films.length = 0; this.amount = this.uniforms.uLensWaterOn.value = 0; this.paint(); }

  private add(x: number, y: number, r: number, life = 1e9, vx = 0, vy = 0): void {
    if (this.drops.length >= this.maxDrops) {
      // the glass is full: the new drop lands on an old one and they merge (or it replaces the smallest bead)
      let k = 0; for (let i = 1; i < this.drops.length; i++) if (this.drops[i].r < this.drops[k].r) k = i;
      if (this.drops[k].r > r) { const d = this.drops[k]; d.r = Math.min(0.03, Math.sqrt(d.r * d.r + r * r)); return; }
      this.drops.splice(k, 1);
    }
    this.drops.push({ x, y, r, vx, vy, age: 0, life, trail: 0, stretch: 1, hold: 0.45 + this.random() * 0.85 });
  }

  update(o: LensWaterInput): void {
    const dt = Math.max(0, Math.min(o.dt, 0.1));
    if (o.mode !== this.mode) { this.mode = o.mode; this.drops.length = 0; this.films.length = 0; }
    const ws = o.mode === 'windscreen';
    this.uniforms.uLensRefr.value = ws ? 0.028 : 0.05;
    this.uniforms.uLensBlur.value = ws ? 0.009 : 0.006;
    if (!this.enabled) { if (this.amount > 0) this.clear(); return; }
    const sp = Math.max(0, o.speed);
    const R = this.random;
    // ---- arrivals
    if (o.exposed && o.rain > 0.04) {
      // a lens facing forward sweeps the air ahead of it: the hit rate climbs with speed (and with a head wind), a windscreen catches far more
      const sweep = 1 + Math.max(0, sp + o.headWind * 0.6) / (ws ? 9 : 16);
      const rate = (o.rain - 0.04) * (ws ? 34 : 7) * sweep * (1 + o.gust * 0.8);
      this.wait -= dt * rate;
      let guard = 0;
      while (this.wait <= 0 && guard++ < 12) {
        // mostly small drops; a few fat ones (rain is roughly exponential in size). At speed the impacts break up into finer drops.
        const big = Math.pow(R(), 3.2);
        let r = (ws ? 0.0016 : 0.0022) + big * (ws ? 0.0075 : 0.011);
        r *= 1 - Math.min(0.45, sp / 90);
        let x = R(), y = R();
        if (!ws) { // keep the very middle of a chase lens (the car) a little clearer: the lens hood shades it
          const dx = x - 0.5, dy = y - 0.6; if (dx * dx * 2.2 + dy * dy < 0.035 && R() < 0.6) { x = dx < 0 ? x - 0.22 : x + 0.22; }
        }
        this.add(x, y, r, 1e9);
        this.wait += -Math.log(Math.max(0.001, R()));
      }
    } else this.wait = Math.min(this.wait, 0.5);
    // spray mist: very fine beads that quickly fog the glass a little
    if (this.pendingMist > 0.01 && o.exposed) {
      let n = this.pendingMist * dt * (ws ? 40 : 26); n = Math.floor(n) + (R() < n % 1 ? 1 : 0);
      for (let i = 0; i < n; i++) this.add(R(), 0.2 + R() * 0.8, 0.0012 + R() * 0.0025, 1.5 + R() * 3);
      if (R() < this.pendingMist * dt * 3) this.films.push({ x: R(), y: 0.4 + R() * 0.6, r: 0.12 + R() * 0.18, a: 0.18 + this.pendingMist * 0.25, vy: 0.02 });
    }
    this.pendingMist = Math.max(0, this.pendingMist - dt * 2.5);
    // a splash: a sheet of water across part of the glass plus a burst of drops of every size, thrown from the side it came from
    if (this.pendingSplash > 0.02) {
      const k = this.pendingSplash; this.pendingSplash = 0;
      const cx = this.splashSide === 0 ? 0.5 : 0.5 + this.splashSide * 0.25;
      for (let i = 0; i < 2 + k * 4; i++) this.films.push({ x: cx + (R() - 0.5) * 0.8, y: 0.35 + R() * 0.7, r: 0.18 + R() * 0.3 * k, a: Math.min(0.85, 0.35 + k * 0.4), vy: 0.05 + R() * 0.08 });
      const n = Math.round(18 + k * 55);
      for (let i = 0; i < n; i++) {
        const big = Math.pow(R(), 2.2);
        this.add(Math.min(0.99, Math.max(0.01, cx + (R() - 0.5) * 0.95)), 0.1 + R() * 0.9, 0.0018 + big * 0.016 * Math.min(1.2, k + 0.3), big < 0.15 ? 2 + R() * 4 : 1e9);
      }
    }
    // ---- motion
    const aspect = Math.max(0.3, o.aspect);
    const grav = 0.09;                                                            // the weight of a middling drop, against the grip of the glass below
    const air = Math.min(2.2, Math.pow(sp / 28, 2));                              // dynamic pressure of the airflow over the glass (0 at rest, 1 at ~100 km/h)
    const cross = Math.max(-1, Math.min(1, o.crossWind / 12));
    const feed = o.exposed ? o.rain * 0.0011 : 0;                                 // fine rain between the drops soaks into them, so they grow until they run
    const dry = 0.00022 + air * 0.00075;                                          // and the airflow shears the small ones off the glass
    this.running = false;
    for (const d of this.drops) {
      d.age += dt;
      // pinning: surface tension holds a drop until its weight or the drag on it wins (bigger drops let go first)
      const mass = d.r / 0.008;
      let fx = cross * 0.05 * mass, fy = 0;
      if (ws) {
        // the airflow over a raked windscreen drives water up the glass and fans it out to the sides; gravity pulls it down when slow
        fy = grav * mass - air * 0.22 * mass;
        fx += (d.x - 0.5) * air * 0.12 * mass;
      } else {
        // a forward lens: drops run down, and at speed are swept outward from the centre and back over the hood of the lens
        fy = grav * mass - air * 0.02 * mass;
        fx += (d.x - 0.5) * air * 0.34 * mass;
        fy += (d.y - 0.45) * air * 0.24 * mass;
      }
      const f = Math.hypot(fx, fy);
      // (a drop already running is held far less than one at rest: it goes all the way once it goes. A shaken, wind-blown glass grips less)
      const moving = d.vx * d.vx + d.vy * d.vy > 0.0004;
      const pin = 0.034 * d.hold * (0.6 + 0.4 * Math.min(1, d.age / 0.5)) * (moving ? 0.35 : 1) / (1 + air * 0.5);
      if (f > pin) {
        const k = (f - pin) / f;
        d.vx += fx * k * dt * 11; d.vy += fy * k * dt * 11;
        d.vx *= Math.exp(-dt * 1.4); d.vy *= Math.exp(-dt * 1.4);
      } else { d.vx *= Math.exp(-dt * 12); d.vy *= Math.exp(-dt * 12); }
      // drag from the glass: a running drop wanders (it follows the dry/wet path), never accelerates without bound
      const vmax = ws ? 1.1 : 0.8;
      const v = Math.hypot(d.vx, d.vy);
      if (v > vmax) { d.vx *= vmax / v; d.vy *= vmax / v; }
      d.vx += (R() - 0.5) * v * 0.6 * dt;
      d.x += d.vx * dt / aspect * 1.7; d.y += d.vy * dt;
      d.stretch += (1 + Math.min(1.6, v * 5) - d.stretch) * Math.min(1, dt * 8);
      if (!moving && d.age > 0.4) d.r += (feed * Math.min(1, 0.004 / d.r) - dry) * dt;
      if (d.r < 0.0012) d.r = 0;                                                  // gone: sheared off or dried up
      if (v > 0.02) this.running = true;
      // a running drop leaves beads behind it and gets lighter
      if (v > 0.02 && d.r > 0.0035) {
        d.trail += v * dt;
        if (d.trail > d.r * 2.2) { d.trail = 0; d.r *= 0.985; if (this.drops.length < this.maxDrops) this.drops.push({ x: d.x - d.vx * 0.02, y: d.y - d.vy * 0.02, r: d.r * (0.18 + R() * 0.15), vx: 0, vy: 0, age: 0, life: 2.5 + R() * 5, trail: 0, stretch: 1, hold: 1.3 }); }
      }
    }
    // merging: run inside the repaint window (eliminates O(n^2) checks on skipped frames)
    if (this.redraw <= dt) {
      const n = this.drops.length;
      for (let i = 0; i < n; i++) {
        const a = this.drops[i]; if (a.r <= 0) continue;
        for (let j = i + 1; j < n; j++) {
          const b = this.drops[j]; if (b.r <= 0) continue;
          const dx = (a.x - b.x) * aspect, dy = a.y - b.y, rr = (a.r + b.r) * 0.85 * aspect;
          if (dx * dx + dy * dy < rr * rr * 0.36) {
            const big = a.r >= b.r ? a : b, sm = big === a ? b : a;
            const A = big.r * big.r, B = sm.r * sm.r, T = A + B;
            big.x = (big.x * A + sm.x * B) / T; big.y = (big.y * A + sm.y * B) / T;
            big.vx = (big.vx * A + sm.vx * B) / T; big.vy = (big.vy * A + sm.vy * B) / T;
            big.r = Math.min(0.03, Math.sqrt(T)); big.life = Math.max(big.life, sm.life); big.age = Math.min(big.age, 0.3);
            sm.r = 0;
          }
        }
      }
    }
    if (o.covered) { this.pendingSplash = this.pendingMist = 0; for (const d of this.drops) { d.r -= 0.004 * dt; if (d.r < 0.0008) d.r = 0; } }
    this.drops = this.drops.filter((d) => d.r > 0 && d.age < d.life && d.x > -0.05 && d.x < 1.05 && d.y > -0.05 && d.y < 1.06);
    // sheets drain down (or are blown off) and thin out
    for (const fl of this.films) { fl.y += (fl.vy + (ws ? -air * 0.3 : air * 0.05)) * dt; fl.a -= dt * (0.35 + air * 0.6); fl.r += dt * 0.04; }
    this.films = this.films.filter((fl) => fl.a > 0.01);
    const hadWater = this.amount > 0;
    this.amount = this.drops.length || this.films.length ? 1 : 0;
    this.uniforms.uLensWaterOn.value = this.amount;
    if (this.amount === 0 && !hadWater) return;
    this.redraw -= dt;
    if (this.redraw <= 0) { this.paint(); this.redraw = this.running ? 1 / 40 : 1 / 20; }
  }

  private paint(): void {
    const x = this.ctx, W = this.W, H = this.H;
    x.clearRect(0, 0, W, H);
    if (this.amount > 0) {
      for (const fl of this.films) {
        x.globalAlpha = Math.min(1, fl.a);
        const s = fl.r * W * 2; x.drawImage(this.film, fl.x * W - s / 2, fl.y * H - s / 2, s, s);
      }
      x.globalAlpha = 1;
      const spr = this.mode === 'windscreen' ? this.spriteSoft : this.sprite;    // the windscreen is close to the eye: its drops are out of focus
      for (const d of this.drops) {
        const fade = Math.min(1, d.age / 0.06, (d.life - d.age) / 0.8);
        if (fade <= 0) continue;
        x.globalAlpha = fade;
        const s = Math.max(4.5, d.r * W * 2.15);
        if (d.stretch > 1.05) {
          const ang = Math.atan2(d.vy, d.vx * 1.7);
          x.save(); x.translate(d.x * W, d.y * H); x.rotate(ang); x.scale(d.stretch, 1 / Math.sqrt(d.stretch));
          x.drawImage(spr, -s / 2, -s / 2, s, s); x.restore();
        } else x.drawImage(spr, d.x * W - s / 2, d.y * H - s / 2, s, s);
      }
      x.globalAlpha = 1;
    }
    this.texture.needsUpdate = true;
  }
}

// WebGL: composited in the existing cinematic pass (no extra full-screen target). One tap of the water texture; where there is water,
// the scene behind is refracted through the drop's normal and, where the water is a flat sheet, blurred.
export const LENS_RAIN_GLSL = `
uniform sampler2D tLensWater;
uniform float uLensWaterOn, uLensRefr, uLensBlur;
vec3 lensWaterApply(sampler2D src, vec2 uv, vec3 col) {
  if (uLensWaterOn < 0.5) return col;
  vec4 w = texture2D(tLensWater, vec2(uv.x, 1.0 - uv.y));
  if (w.a < 0.004) return col;
  vec2 n = w.rg - 0.5;
  float curve = clamp(length(n) * 2.2, 0.0, 1.0);
  vec2 ruv = clamp(uv - n * uLensRefr, vec2(0.002), vec2(0.998));
  vec3 refr = texture2D(src, ruv).rgb;
  float b = uLensBlur * (1.0 - curve * 0.6);
  vec3 blur = (texture2D(src, clamp(ruv + vec2(b, b * 0.6), vec2(0.002), vec2(0.998))).rgb + texture2D(src, clamp(ruv - vec2(b, b * 0.6), vec2(0.002), vec2(0.998))).rgb
             + texture2D(src, clamp(ruv + vec2(-b * 0.6, b), vec2(0.002), vec2(0.998))).rgb + texture2D(src, clamp(ruv + vec2(b * 0.6, -b), vec2(0.002), vec2(0.998))).rgb) * 0.25;
  vec3 wc = mix(refr, blur, (1.0 - curve) * 0.85);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  wc *= 1.0 - smoothstep(0.55, 1.0, curve) * 0.32;                                          // a drop's rim bends light away: darker edge
  wc += pow(max(0.0, dot(normalize(vec3(n * 2.0, 0.6)), normalize(vec3(-0.35, 0.6, 0.7)))), 40.0) * (0.25 + 0.5 * min(lum, 1.5));   // the glint
  return mix(col, wc, clamp(w.a, 0.0, 1.0));
}`;
