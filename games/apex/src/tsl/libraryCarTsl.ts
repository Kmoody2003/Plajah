// Street cars on WebGPU. carLibraryInstancer.ts painted windows, wheels and lamps with an onBeforeCompile patch, which WebGPURenderer ignores: every
// parked and driving car was one flat colour. Two materials:
//   farCarMaterial     the same zones as the patch, for the ~1,200-triangle car in the distance
//   detailCarMaterial  the textured model (car/<id>_hy) near the camera, with its own wheels
//
// three multiplies colorNode by the instance colour after the fact. A part that must not take the car's paint is divided by that colour first.
import * as THREE from 'three/webgpu';
import { abs, attribute, cos, float, length, max, min, mix, normalGeometry, normalMap, positionGeometry, select, sin, smoothstep, step, texture, varying, varyingProperty, vec2, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const paint = (): N => max(varyingProperty('vec3', 'vInstanceColor') as N, vec3(0.001, 0.001, 0.001));

export interface CarZones { glassMinY: number; glassMaxY: number; glassZ0: number; glassZ1: number; halfWid: number; halfLen: number; wheelY: number; wheelR: number }

/** the zones as two vertex attributes, the same on every vertex of a car: one material then draws every kind of car (`farCarMaterial(null, …)`) */
export function writeZones(g: THREE.BufferGeometry, z: CarZones): void {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 4), b = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { a.set([z.glassMinY, z.glassMaxY, z.glassZ0, z.glassZ1], i * 4); b.set([z.halfWid, z.halfLen, z.wheelY, z.wheelR], i * 4); }
  g.setAttribute('aZoneA', new THREE.BufferAttribute(a, 4)); g.setAttribute('aZoneB', new THREE.BufferAttribute(b, 4));
}
/** `zones` null: read from the geometry (writeZones), painted by a batch's colours instead of an instanced mesh's */
export function farCarMaterial(zones: CarZones | null, lit: boolean): THREE.MeshStandardNodeMaterial {
  const za: N = zones ? null : varying(attribute('aZoneA', 'vec4') as N), zb: N = zones ? null : varying(attribute('aZoneB', 'vec4') as N);
  const z: Record<keyof CarZones, N> = zones ? Object.fromEntries(Object.entries(zones).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, float(v)])) as Record<keyof CarZones, N>
    : { glassMinY: za.x, glassMaxY: za.y, glassZ0: za.z, glassZ1: za.w, halfWid: zb.x, halfLen: zb.y, wheelY: zb.z, wheelR: zb.w };
  const paint = (): N => max(varyingProperty('vec3', zones ? 'vInstanceColor' : 'vBatchColor') as N, vec3(0.001, 0.001, 0.001));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.26, metalness: 0.48 });
  m.name = 'street-car-far'; m.envMapIntensity = 0.92;
  const p: N = varying(positionGeometry as N), ax: N = abs(p.x), zN: N = p.z.div(z.halfLen), y: N = p.y;
  const wz: N = z.halfLen.mul(0.62), dw: N = min(length(vec2(p.z.sub(wz), y.sub(z.wheelY))), length(vec2(p.z.add(wz), y.sub(z.wheelY))));
  const wheel: N = ax.greaterThan(z.halfWid.mul(0.56)).and(dw.lessThan(z.wheelR)).and(y.lessThan(z.wheelY.add(z.wheelR.mul(0.82)))), rim: N = wheel.and(dw.lessThan(z.wheelR.mul(0.56)));
  const glass: N = y.greaterThan(z.glassMinY).and(y.lessThan(z.glassMaxY)).and(p.z.greaterThan(z.glassZ0)).and(p.z.lessThan(z.glassZ1))
    .and(ax.greaterThan(z.halfWid.mul(0.42)).or(abs(p.z.sub(z.glassZ0.add(z.glassZ1).div(2))).greaterThan(z.glassZ1.sub(z.glassZ0).mul(0.28))));
  const head: N = zN.greaterThan(0.84).and(ax.greaterThan(z.halfWid.mul(0.54))).and(ax.lessThan(z.halfWid.mul(0.94))).and(y.greaterThan(0.52)).and(y.lessThan(0.76));
  const tail: N = zN.lessThan(-0.85).and(ax.greaterThan(z.halfWid.mul(0.42))).and(ax.lessThan(z.halfWid.mul(0.94))).and(y.greaterThan(0.58)).and(y.lessThan(0.84));
  const grille: N = zN.greaterThan(0.88).and(ax.lessThan(z.halfWid.mul(0.56))).and(y.greaterThan(0.36)).and(y.lessThan(0.72));
  const low: N = y.lessThan(0.28).or(abs(zN).greaterThan(0.86).and(y.lessThan(0.46)));
  const pick = (r: N, w: N, g: N, h: N, t: N, gr: N, l: N, body: N): N => select(rim, r, select(wheel, w, select(glass, g, select(head, h, select(tail, t, select(grille, gr, select(low, l, body)))))));
  const ao: N = mix(float(0.45), float(1), smoothstep(0.05, 0.42, y)), own = (r: number, g: number, b: number): N => vec3(r, g, b).div(paint());
  m.colorNode = pick(own(0.55, 0.58, 0.62).mul(ao), own(0.025, 0.026, 0.03), own(0.025, 0.038, 0.055), own(0.85, 0.88, 0.94), own(0.32, 0.02, 0.02), own(0.03, 0.032, 0.038), own(0.035, 0.038, 0.042).mul(ao), vec3(1, 1, 1).mul(ao));
  const f = (...v: number[]): N => pick(...(v.map((x) => float(x)) as [N, N, N, N, N, N, N, N]));
  m.roughnessNode = f(0.25, 0.88, 0.06, 0.12, 0.14, 0.55, 0.68, 0.26);
  m.metalnessNode = f(0.88, 0.02, 0.12, 0.2, 0.15, 0.45, 0.1, 0.48);
  const k = lit ? 1 : 0;
  m.emissiveNode = select(head, vec3(1.2 * k, 1.12 * k, 0.96 * k), select(tail, vec3(1.35, 0.08, 0.04).mul(0.22 + 0.78 * k), vec3(0, 0, 0)));
  return m;
}

export interface DetailMaps { base: THREE.Texture; normal: THREE.Texture | null; mr: THREE.Texture }
export interface DetailLook {
  /** 'as-is' keeps the model's own paint and lettering (taxi, police, vans); 'tint' takes the car's colour on its light, unsaturated paint; a number is
   *  the hue (degrees) of the model's own coloured paint, which is replaced */
  paint: 'as-is' | 'tint' | number;
  /** a van or truck: the panel over its windscreen is bodywork */
  boxy?: boolean;
  height: number; halfLen: number; wheelR: number; frontZ: number; rearZ: number;
}

/** `moving`: wheels turn by the instanced attribute aSpin (radians) and the lamps are lit */
export function detailCarMaterial(maps: DetailMaps, look: DetailLook, moving: boolean): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = moving ? 'street-car-detail-moving' : 'street-car-detail'; m.envMapIntensity = 1;
  const part: N = varying(attribute('aPart', 'vec4') as N), wheel: N = step(0.02, part.w), p: N = varying(positionGeometry as N);   // aPart: a wheel's own colour and roughness; 0 on the shell
  const raw: N = (texture(maps.base) as N).rgb, mr: N = texture(maps.mr);
  const hi: N = max(max(raw.r, raw.g), raw.b), lo: N = min(min(raw.r, raw.g), raw.b), sat: N = hi.sub(lo).div(max(hi, 1e-4)), pc = paint();
  // the generated windows are baked as a pale grey-green: smoked glass instead
  const green: N = smoothstep(0.012, 0.045, raw.g.sub(raw.r)).mul(step(raw.b, raw.g.add(0.012))).mul(smoothstep(0.05, 0.11, hi)).mul(step(look.height * 0.5, p.y)).mul(step(look.boxy ? look.halfLen * 0.2 : -99, p.z));   // a van's windows are in its cab; its lettering is not glass
  // ... and by shape: a sloped pane facing the front or back at window height is the windscreen or rear window whatever reflection is baked into it
  const gn: N = varying(normalGeometry as N), pane: N = float(1).sub(smoothstep(0.45, 0.6, abs(gn.x))).mul(smoothstep(0.08, 0.16, gn.y)).mul(float(1).sub(smoothstep(0.93, 0.97, gn.y)))
    .mul(step(look.height * 0.6, p.y)).mul(step(p.y, look.height * (look.boxy ? 0.8 : 0.93))).mul(float(1).sub(smoothstep(0.42, 0.55, sat)));
  const glass: N = max(green, pane).mul(float(1).sub(wheel));
  let body: N;
  if (look.paint === 'as-is') body = raw.div(pc);
  else if (look.paint === 'tint') {
    // silver paint: its shade carries the panel lines and shading, the car's colour does the rest. Black trim and coloured lamps stay as they are.
    const isPaint: N = smoothstep(0.045, 0.12, hi).mul(float(1).sub(smoothstep(0.4, 0.6, sat)));
    body = mix(raw.div(pc), vec3(1, 1, 1).mul(hi.div(0.42).clamp(0.25, 1.25)), isPaint);
  } else {
    const h = (look.paint * Math.PI) / 180, dir: N = raw.r.mul(2).sub(raw.g).sub(raw.b).mul(Math.cos(h)).add(raw.g.sub(raw.b).mul(Math.sqrt(3) * Math.sin(h)));   // chroma along the paint's hue
    const across: N = abs(raw.g.sub(raw.b).mul(Math.sqrt(3) * Math.cos(h)).sub(raw.r.mul(2).sub(raw.g).sub(raw.b).mul(Math.sin(h))));
    const isPaint: N = smoothstep(0.25, 0.4, sat).mul(step(across, dir.mul(0.32))).mul(smoothstep(0.012, 0.03, hi));
    body = mix(raw.div(pc), vec3(1, 1, 1).mul(hi.div(0.36).clamp(0.3, 1.25)), isPaint);
  }
  body = mix(body, vec3(0.018, 0.022, 0.026).div(pc), glass);
  m.colorNode = mix(body, part.rgb.div(pc), wheel);
  m.roughnessNode = mix(mix(max(mr.g, 0.22), float(0.07), glass), part.w, wheel);
  m.metalnessNode = mix(mix(mr.b.mul(0.7), float(0.1), glass), step(part.w, 0.5).mul(0.85), wheel);
  if (maps.normal) m.normalNode = normalMap(texture(maps.normal), vec2(float(1).sub(wheel), float(1).sub(wheel)));
  if (moving) {
    const red: N = smoothstep(0.55, 0.75, sat).mul(step(raw.g.mul(2), raw.r)).mul(step(p.z, -look.halfLen * 0.72)), white: N = smoothstep(0.3, 0.5, lo).mul(step(look.halfLen * 0.86, p.z)).mul(step(look.height * 0.36, p.y)).mul(step(p.y, look.height * 0.56));
    m.emissiveNode = vec3(1.1, 0.06, 0.03).mul(red).add(vec3(1, 0.95, 0.85).mul(white)).mul(float(1).sub(wheel));
    const g: N = positionGeometry, a: N = attribute('aSpin', 'float'), hub: N = select(g.z.greaterThan((look.frontZ + look.rearZ) / 2), float(look.frontZ), float(look.rearZ));
    const dy: N = g.y.sub(look.wheelR), dz: N = g.z.sub(hub), turned: N = vec3(g.x, dy.mul(cos(a)).sub(dz.mul(sin(a))).add(look.wheelR), dy.mul(sin(a)).add(dz.mul(cos(a))).add(hub));
    m.positionNode = select((attribute('aPart', 'vec4') as N).w.greaterThan(0.02), turned, g);
  }
  return m;
}
