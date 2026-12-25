// Road tunnels, sealed and fitted out like a real one: the floor from the asphalt to the wall (a slot drain, the gutter, a raised kerb and the maintenance
// walkway) so no ground, grass or daylight shows at the wall base; ceramic-tiled lower walls; the lighting (luminaires along both sides of the arch,
// doubled through the threshold zone at each portal, light pools on the road); jet fans hung in pairs from the crown, their rotors turning; emergency
// exits with green signs, SOS niches (phone and extinguisher cabinets), lane-control signals, cable trays, LED guidance lights on the kerb and a name
// plate over each portal. Per tunnel: three merged meshes and one instanced rotor mesh. Nothing in it is lit by the sun or the sky: it is lit by its own
// lamps (baked per vertex) and by the daylight that falls in at the portals (one shared uniform, so it goes dark at night).
//
// Also: a registry of the tunnels so the frame can ask how deep inside one the camera is (the eye's adaptation, the sky fill turned down) and where
// nothing may grow (the cutting under the rock lid).
import { apexNight } from './nightLight';
import { nightCarLight } from '../../../playkit/render/nightRadiance';
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { attribute, cameraPosition, cross, dFdx, dFdy, dot, float, length, lights, normalize, positionWorld, reflect, sign, smoothstep, texture as tslTexture, uv, vec3, vertexColor, cos, exp, min, max, abs, pow, clamp } from 'three/tsl';
import { frameUniform as uniform } from '../../../playkit/render/frameUniform';

/** set by the region before it builds anything: node materials on the WebGPU renderer, classic (baked) ones on WebGL */
export const tunnelRenderCfg: { node: boolean; off: boolean; /** builds an object's shaders ahead of its first draw (set by the region) */ warm?: (o: import('three').Object3D) => void | Promise<unknown>; /** the player's headlights (apexMaterialsTsl.ts shared uniforms), WebGPU */ shared?: { uHlPos: any; uHlDir: any; uHlPower: any } } = { node: true, off: typeof location !== 'undefined' && location.search.includes('tunnels=old') };   // ?tunnels=old: review switch, the tunnels as they were
/** the daylight at the portals (0 at night .. 1 at noon); the region sets it every frame */
export const tunnelDaylight = uniform(1);

export interface TunnelRing { x: number; y: number; z: number; nx: number; nz: number }
export interface TunnelSpec {
  id: string;
  name: string;
  /** portal to portal, a few metres apart: the road's centre line and its height (y = the road's design height; the asphalt is drawn `lift` over it) */
  rings: TunnelRing[];
  roadHalf: number;
  /** the lining's wall (lateral), its vertical height and the arch's rise over it (an elliptical arch) */
  wallHalf: number;
  wallH: number;
  rise: number;
  lift: number;
  /** the portal's outer face, metres outside the first / last ring, and the height of the name plate's centre over the road */
  plateOut: number;
  plateY: number;
  /** half width of the cutting under the rock lid (nothing grows there) */
  footHalf: number;
  /** lamps: 'led' white (modern) or 'sodium' */
  lamp?: 'led' | 'sodium';
  /** bored under ground that stays as it is (streets and parks over it): the questions asked by x,z alone never find it */
  deep?: boolean;
}

// ---------- the registry ----------
interface Zone { spec: TunnelSpec; s: number[]; len: number; minX: number; maxX: number; minZ: number; maxZ: number; rotors: THREE.InstancedMesh | null; rotorPose: THREE.Matrix4[]; angle: number }
const zones: Zone[] = [];
if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV && typeof window !== 'undefined') (window as unknown as { apexTunnelZones: unknown }).apexTunnelZones = () => zones.map((z) => ({ id: z.spec.id, len: z.len, rings: z.spec.rings.map((r) => [r.x, r.y, r.z]) }));   // review hook

/** nearest ring (index, lateral offset, along) of a zone, or null when x,z is beyond its bounds */
function nearRing(z: Zone, x: number, zz: number, pad: number): { i: number; lat: number; along: number } | null {
  if (x < z.minX - pad || x > z.maxX + pad || zz < z.minZ - pad || zz > z.maxZ + pad) return null;
  const R = z.spec.rings; let best = -1, bd = Infinity;
  for (let i = 0; i < R.length; i++) { const d = (R[i].x - x) ** 2 + (R[i].z - zz) ** 2; if (d < bd) { bd = d; best = i; } }
  const r = R[best], tx = r.nz, tz = -r.nx;                            // the left normal turned back: along the rings
  return { i: best, lat: (x - r.x) * r.nx + (zz - r.z) * r.nz, along: (x - r.x) * tx + (zz - r.z) * tz };
}

/** how deep inside a tunnel a point is: 0 outside (or beyond a portal), rising to 1 thirty metres in */
export function tunnelDepth(x: number, y: number, z: number): number {
  let k = 0;
  if (tunnelRenderCfg.off) return 0;
  for (const zn of zones) {
    const h = nearRing(zn, x, z, 8); if (!h) continue;
    const sp = zn.spec, r = sp.rings[h.i];
    if (Math.abs(h.lat) > sp.wallHalf + 0.5 || y < r.y - 2 || y > r.y + sp.wallH + sp.rise + 1) continue;
    const s = zn.s[h.i] + h.along, d = Math.min(s, zn.len - s);
    if (d <= 0) continue;
    const t = Math.min(1, d / 30); k = Math.max(k, t * t * (3 - 2 * t));
  }
  return k;
}
/** inside a tunnel's tube (x,z only, any depth past the portals) */
/** (given a height too, the bores under standing ground answer as well) */
export function inTunnelTube(x: number, z: number, y?: number): boolean {
  if (tunnelRenderCfg.off) return false;
  for (const zn of zones) {
    if (zn.spec.deep && y === undefined) continue;
    const h = nearRing(zn, x, z, 8); if (!h) continue;
    const s = zn.s[h.i] + h.along;
    if (zn.spec.deep && Math.abs(y! - zn.spec.rings[h.i].y - 3) > 5) continue;
    if (Math.abs(h.lat) <= zn.spec.wallHalf + 0.5 && s > 0 && s < zn.len) return true;
  }
  return false;
}
/** under a tunnel's rock lid (the cutting): no tree, plant or grass belongs there */
export function inTunnelCut(x: number, z: number): boolean {
  if (tunnelRenderCfg.off) return false;
  for (const zn of zones) {
    if (zn.spec.deep) continue;
    const h = nearRing(zn, x, z, zn.spec.footHalf + 8); if (!h) continue;
    const s = zn.s[h.i] + h.along;
    if (Math.abs(h.lat) <= zn.spec.footHalf && s > -6 && s < zn.len + 6) return true;
  }
  return false;
}
/** footprints known before the tunnels are built (the cutting is graded before the vegetation is placed) */
export function registerTunnelFootprint(spec: Pick<TunnelSpec, 'rings' | 'footHalf' | 'wallHalf' | 'wallH' | 'rise'> & { id: string }): void {
  if (zones.some((z) => z.spec.id === spec.id)) return;
  zones.push(makeZone({ name: spec.id, roadHalf: 0, lift: 0, plateOut: 0, plateY: 0, ...spec }));
}
function makeZone(spec: TunnelSpec): Zone {
  const s: number[] = [0];
  for (let i = 1; i < spec.rings.length; i++) s.push(s[i - 1] + Math.hypot(spec.rings[i].x - spec.rings[i - 1].x, spec.rings[i].z - spec.rings[i - 1].z));
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const r of spec.rings) { minX = Math.min(minX, r.x); maxX = Math.max(maxX, r.x); minZ = Math.min(minZ, r.z); maxZ = Math.max(maxZ, r.z); }
  return { spec, s, len: s[s.length - 1], minX, maxX, minZ, maxZ, rotors: null, rotorPose: [], angle: 0 };
}

/**
 * The last word on the ground under every tunnel (after every other grading pass, before the terrain is meshed): inside the tube's footprint, and a
 * terrain triangle or two either side of it, no ground stands over the tube's floor. Any vertex left higher there pulls its triangles down through the
 * tube (grass on the road, hillside through the walls); the rock lid draws the mountain over it. Heights are raw map units (world y / exag).
 */
export function sealTunnelGround(heights: Float32Array, W: number, H: number, mpp: number, ox: number, oz: number, exag: number, margin = Math.max(18, mpp * 4)): number {
  let lowered = 0;
  if (tunnelRenderCfg.off) return 0;
  for (const zn of zones) {
    if (zn.spec.deep) continue;
    const sp = zn.spec, reach = sp.wallHalf + margin;
    const i0 = Math.max(0, Math.floor((zn.minX - reach - ox) / mpp + W / 2)), i1 = Math.min(W - 1, Math.ceil((zn.maxX + reach - ox) / mpp + W / 2));
    const j0 = Math.max(0, Math.floor((zn.minZ - reach - oz) / mpp + H / 2)), j1 = Math.min(H - 1, Math.ceil((zn.maxZ + reach - oz) / mpp + H / 2));
    // every segment of the tube within reach of a cell, not just the nearest ring: where the tube passes near itself (a hairpin under the ridge, its
    // legs at different heights) the ground goes under the lower leg; the nearest ring alone left it standing in the lower tube
    // (a terrain triangle's diagonal is ~3 cells: every vertex that could pull one into the tube; and the mouth, 8 m out from each portal)
    const R = sp.rings, n = R.length, cand: number[] = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i - W / 2) * mpp + ox, z = (j - H / 2) * mpp + oz;
      let floor = Infinity, best = Infinity, bq = -1, bf = 0;
      cand.length = 0;
      for (let q = 0; q + 1 < n; q++) {
        const a = R[q], b = R[q + 1], ex = b.x - a.x, ez = b.z - a.z, L = Math.hypot(ex, ez) || 1;
        if (Math.abs(x - a.x) > reach + L || Math.abs(z - a.z) > reach + L) continue;
        const lo = q === 0 ? -8 / L : -0.3, hi = q === n - 2 ? 1 + 8 / L : 1.3;   // (overlapping a little: no wedge left on the outside of a bend)
        const t = ((x - a.x) * ex + (z - a.z) * ez) / (L * L);
        if (t < lo || t > hi) continue;
        const lat = Math.abs((x - a.x) * ez - (z - a.z) * ex) / L;
        if (lat > reach) continue;
        const tc = Math.max(0, Math.min(1, t)), f = a.y + (b.y - a.y) * tc - 0.35;
        if (lat <= sp.wallHalf + 6) cand.push(f);                                      // a leg whose tube passes right by this cell
        if (lat < best) { best = lat; bq = q; bf = f; }
      }
      // the nearest segment's floor, and lower still under any leg whose tube passes within a few metres (the far side of a hairpin)
      if (bq >= 0) { floor = bf; for (const f of cand) floor = Math.min(floor, f); }
      const k = j * W + i;
      if (floor < Infinity && heights[k] > floor / exag) { heights[k] = floor / exag; lowered++; }
    }
  }
  return lowered;
}

/** the fans' rotors turn while the camera is near the tunnel (a few dozen matrices; nothing at all elsewhere) */
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4();
export function updateTunnels(dt: number, cam: THREE.Vector3): void {
  for (const z of zones) {
    if (!z.rotors) continue;
    if (cam.x < z.minX - 260 || cam.x > z.maxX + 260 || cam.z < z.minZ - 260 || cam.z > z.maxZ + 260) continue;
    z.angle = (z.angle + dt * 21) % (Math.PI * 2);
    for (let k = 0; k < z.rotorPose.length; k++) {
      _r.makeRotationZ(k & 1 ? -z.angle : z.angle);
      _m.multiplyMatrices(z.rotorPose[k], _r);
      z.rotors.setMatrixAt(k, _m);
    }
    z.rotors.instanceMatrix.needsUpdate = true;
  }
}

// ---------- the light in the tube ----------
const LAMP_LED = new THREE.Color(1.0, 0.95, 0.86), LAMP_NA = new THREE.Color(1.0, 0.72, 0.38);
/** per ring: the lamps' light (threshold zones brighter) and the daylight falling in at the portals */
function lightRows(spec: Pick<TunnelSpec, 'rings'>, s: number[], len: number): { lamp: number[]; day: number[]; lampAt: boolean[] } {
  const lamp: number[] = [], day: number[] = [], lampAt: boolean[] = [];
  const n = spec.rings.length;
  for (let i = 0; i < n; i++) {
    const d = Math.min(s[i], len - s[i]);
    lampAt.push(i > 0 && i < n - 1 && (d < 48 || i % 2 === 0));
  }
  for (let i = 0; i < n; i++) {
    const d = Math.min(s[i], len - s[i]);
    let near = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) if (lampAt[k]) near = Math.max(near, Math.exp(-(((s[k] - s[i]) / 4.5) ** 2)));
    lamp.push((0.55 + 0.45 * near) * (1 + 0.7 * Math.exp(-d / 32)));
    day.push(Math.exp(-d / 9));
  }
  return { lamp, day, lampAt };
}

/** a basic (unlit) material: albedo (vertex colour, times an optional map) x (the lamps baked per vertex + the portal daylight from the uniform) */
function liningMaterial(map: THREE.Texture | null, lampGain: number, dayGain: number): THREE.Material {
  if (tunnelRenderCfg.node) {
    const m = new GPU.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tl: any = attribute('tl', 'vec2');
    const albedo = map ? vertexColor().rgb.mul(tslTexture(map, uv()).rgb) : vertexColor().rgb;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let col: any = albedo.mul(tl.x.mul(lampGain).add(tl.y.mul(tunnelDaylight).mul(dayGain)));
    const hl = tunnelRenderCfg.shared;
    if (hl) {
      // glazed tile (concrete far less): the car's headlights light the wall ahead and flash back off it, and at a low angle the lamps run along it
      const gloss = map === tileTex && map ? 1.0 : 0.22;
      const V = normalize(cameraPosition.sub(positionWorld)), n0 = normalize(cross(dFdx(positionWorld), dFdy(positionWorld))), N = n0.mul(sign(dot(n0, V)));
      const to = positionWorld.sub(hl.uHlPos), d = length(to), L = to.div(max(d, float(0.25)));
      const cone = smoothstep(float(0.50), float(0.97), dot(L, hl.uHlDir)), fall = float(1.0).div(d.mul(0.04).add(d.mul(d).mul(0.0016)).add(1.0));
      const beam = apexNight.light ? float(0.0) : cone.mul(fall).mul(hl.uHlPower), facing = clamp(dot(N, L.negate()), 0.0, 1.0);
      const R = reflect(L, N), flash = pow(clamp(dot(R, V), 0.0, 1.0), float(26.0));
      const graze = pow(float(1.0).sub(clamp(dot(N, V), 0.0, 1.0)), float(4.0));
      col = col.add(albedo.mul(vec3(1.0, 0.95, 0.86)).mul(beam).mul(facing.mul(1.1).add(0.16)))
        .add(vec3(1.0, 0.96, 0.88).mul(beam.mul(flash).mul(1.5).add(tl.x.mul(graze).mul(lampGain * 1.4))).mul(gloss));
      if (apexNight.light) col = col.add(nightCarLight(apexNight.light, albedo, N, V, gloss === 1.0 ? 0.3 : 0.7, gloss));   // every car's lamps, not only the player's
    }
    m.colorNode = col;
    return m as unknown as THREE.Material;
  }
  return new THREE.MeshBasicMaterial({ map, vertexColors: true, side: THREE.DoubleSide });
}
/** the classic (WebGL) build has no uniform for the daylight: the light is baked into the vertex colours at a midday level */
function bakeClassic(g: THREE.BufferGeometry, lampGain: number, dayGain: number): THREE.BufferGeometry {
  if (tunnelRenderCfg.node) return g;
  const c = g.attributes.color, t = g.attributes.tl;
  for (let k = 0; k < c.count; k++) { const f = t.getX(k) * lampGain + t.getY(k) * dayGain * 0.85; c.setXYZ(k, c.getX(k) * f, c.getY(k) * f, c.getZ(k) * f); }
  return g;
}

/** the shell's own lining (tunnelLining.ts) uses the same light: lamp rows and the daylight at the portals */
export { liningMaterial as tunnelLiningMaterial, lightRows as tunnelLightRows };

// ---------- geometry helpers ----------
class Builder {
  pos: number[] = []; col: number[] = []; tl: number[] = []; uv: number[] = []; idx: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], rgb: THREE.Color, la: number[], uvs?: number[]): void {
    const o = this.pos.length / 3;
    for (const p of [a, b, c, d]) { this.pos.push(p[0], p[1], p[2]); this.col.push(rgb.r, rgb.g, rgb.b); }
    // two values: every corner; four: the first ring's (corners 0 and 3) then the next ring's (corners 1 and 2), as the strips are wound
    const a0 = la[0], a1 = la[1], b0 = la[2] ?? la[0], b1 = la[3] ?? la[1];
    this.tl.push(a0, a1, b0, b1, b0, b1, a0, a1);
    this.uv.push(...(uvs ?? [0.12, 0.62, 0.12, 0.62, 0.12, 0.62, 0.12, 0.62]));
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  /** an oriented box: centre, right (r), up (u), forward (f) unit axes and half sizes; faces shaded by their direction (a fake light from above) */
  box(c: THREE.Vector3, r: THREE.Vector3, u: THREE.Vector3, f: THREE.Vector3, hw: number, hh: number, hd: number, rgb: THREE.Color, light: number[]): void {
    const P = (sx: number, sy: number, sz: number): number[] => [c.x + r.x * sx * hw + u.x * sy * hh + f.x * sz * hd, c.y + r.y * sx * hw + u.y * sy * hh + f.y * sz * hd, c.z + r.z * sx * hw + u.z * sy * hh + f.z * sz * hd];
    const sh = (k: number): THREE.Color => rgb.clone().multiplyScalar(k);
    this.quad(P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1), sh(1.0), light);      // top
    this.quad(P(-1, -1, -1), P(-1, -1, 1), P(1, -1, 1), P(1, -1, -1), sh(0.55), light);  // bottom
    this.quad(P(-1, -1, 1), P(-1, 1, 1), P(1, 1, 1), P(1, -1, 1), sh(0.8), light);      // front
    this.quad(P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1), sh(0.8), light);  // back
    this.quad(P(1, -1, -1), P(1, -1, 1), P(1, 1, 1), P(1, 1, -1), sh(0.7), light);      // right
    this.quad(P(-1, -1, -1), P(-1, 1, -1), P(-1, 1, 1), P(-1, -1, 1), sh(0.7), light);  // left
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('tl', new THREE.Float32BufferAttribute(this.tl, 2));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

// ---------- textures ----------
let tileTex: THREE.CanvasTexture | null = null;
/** white ceramic wall tiles, 25 cm square, grey grout: the texture is 1 m along x 0.5 m high */
function tiles(): THREE.CanvasTexture {
  if (tileTex) return tileTex;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#8f9090'; c.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) {
    const v = 228 + ((x * 7 + y * 13) % 5) * 4;
    c.fillStyle = `rgb(${v},${v},${v - 4})`; c.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(x * 64 + 4, y * 64 + 4, 56, 10);
  }
  tileTex = new THREE.CanvasTexture(cv); tileTex.colorSpace = THREE.SRGBColorSpace; tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping; tileTex.anisotropy = 4;
  return tileTex;
}
// the sign atlas (1024 x 256): lens white, EXIT, SOS, lane arrow, lane X; the bottom half is this tunnel's name plate
const A = { lens: [0, 0, 64, 64], exit: [64, 0, 320, 128], sos: [320, 0, 512, 128], arrow: [512, 0, 640, 128], cross: [640, 0, 768, 128], guide: [768, 0, 832, 64], plate: [0, 128, 1024, 256] };
function atlas(name: string): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#000'; c.fillRect(0, 0, 1024, 256);
  c.fillStyle = '#fff'; c.fillRect(0, 0, 64, 64);
  // EXIT: green panel, the running man and the word
  c.fillStyle = '#0d9a48'; c.fillRect(66, 2, 252, 124);
  c.fillStyle = '#f4fff6'; c.strokeStyle = '#f4fff6'; c.lineWidth = 7; c.lineCap = 'round';
  c.beginPath(); c.arc(108, 30, 9, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.moveTo(104, 44); c.lineTo(96, 74); c.lineTo(80, 100); c.moveTo(96, 74); c.lineTo(112, 92); c.lineTo(104, 112); c.moveTo(102, 52); c.lineTo(120, 64); c.moveTo(102, 52); c.lineTo(86, 62); c.stroke();
  c.fillRect(126, 20, 10, 88);
  c.font = '900 52px Arial, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText('EXIT', 148, 68);
  // SOS: orange panel with a phone handset
  c.fillStyle = '#ef6a12'; c.fillRect(322, 2, 188, 124);
  c.fillStyle = '#fff'; c.font = '900 58px Arial, sans-serif'; c.textAlign = 'center'; c.fillText('SOS', 416, 48);
  c.fillRect(372, 88, 88, 16); c.fillRect(366, 80, 22, 28); c.fillRect(444, 80, 22, 28);
  // lane signals: green down arrow, red cross
  c.fillStyle = '#26ff5a'; c.beginPath(); c.moveTo(560, 18); c.lineTo(592, 18); c.lineTo(592, 66); c.lineTo(616, 66); c.lineTo(576, 112); c.lineTo(536, 66); c.lineTo(560, 66); c.closePath(); c.fill();
  c.strokeStyle = '#ff2d1e'; c.lineWidth = 18; c.beginPath(); c.moveTo(668, 28); c.lineTo(740, 100); c.moveTo(740, 28); c.lineTo(668, 100); c.stroke();
  // LED guidance dot
  c.fillStyle = '#cfe6ff'; c.beginPath(); c.arc(800, 32, 24, 0, Math.PI * 2); c.fill();
  // the name plate
  c.fillStyle = '#123044'; c.fillRect(0, 128, 1024, 128);
  c.fillStyle = '#e9eef2'; c.fillRect(0, 128, 1024, 6); c.fillRect(0, 250, 1024, 6);
  c.fillStyle = '#f2f6fa'; c.font = '800 64px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  let fs = 64; while (c.measureText(name.toUpperCase()).width > 980 && fs > 30) { fs -= 4; c.font = `800 ${fs}px Arial, sans-serif`; }
  c.fillText(name.toUpperCase(), 512, 194);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const auv = (r: number[]): number[] => { const u0 = r[0] / 1024, u1 = r[2] / 1024, v0 = 1 - r[3] / 256, v1 = 1 - r[1] / 256; return [u0, v0, u1, v0, u1, v1, u0, v1]; };

// ---------- the kit ----------
export interface TunnelKit { group: THREE.Group; draws: number }

export function buildTunnelKit(spec: TunnelSpec): TunnelKit {
  const R = spec.rings, n = R.length;
  if (tunnelRenderCfg.off) return { group: new THREE.Group(), draws: 0 };
  const old = zones.findIndex((z) => z.spec.id === spec.id); if (old >= 0) zones.splice(old, 1);
  const zone = makeZone(spec); zones.push(zone);
  const { s, len } = zone;
  const { lamp, day, lampAt } = lightRows(spec, s, len);
  const group = new THREE.Group(); group.name = `tunnel-kit:${spec.id}`;
  const W = spec.wallHalf, L = spec.lift, archY = (o: number): number => spec.wallH + spec.rise * Math.sqrt(Math.max(0, 1 - (o / W) ** 2));
  const lampCol = spec.lamp === 'sodium' ? LAMP_NA : LAMP_LED;
  const pt = (i: number, o: number, h: number): number[] => [R[i].x + R[i].nx * o, R[i].y + h, R[i].z + R[i].nz * o];
  const lt = (i: number): number[] => [lamp[i], day[i]];
  const lt2 = (i: number, j: number): number[] => [lamp[i], day[i], lamp[j], day[j]];

  // 1. the floor beside the road and the tiled lower walls (one mesh): slot drain, gutter, kerb face, walkway; tiles to just under the wall's top
  const kerbO = Math.min(W - 0.85, spec.roadHalf + 0.95), KERB = 0.26, tileTop = Math.min(spec.wallH - 0.1, 3.0);
  const lin = new Builder();
  const cGrate = new THREE.Color(0x2b2d30), cGutter = new THREE.Color(0x6d6a64), cKerb = new THREE.Color(0xd9d6cc), cWalk = new THREE.Color(0x8b877e), cTile = new THREE.Color(0xffffff), cBand = new THREE.Color(0x1d3a5a), cSkirt = new THREE.Color(0x3c3b38);
  let along = 0;
  for (let i = 0; i < n - 1; i++) {
    const j = i + 1, l = lt2(i, j), seg = s[j] - s[i];
    for (const sd of [-1, 1]) {
      const band = (o0: number, h0: number, o1: number, h1: number, c: THREE.Color, uvs?: number[]): void => lin.quad(pt(i, sd * o0, h0), pt(j, sd * o0, h0), pt(j, sd * o1, h1), pt(i, sd * o1, h1), c, l, uvs);
      const sl = spec.roadHalf - 0.02;
      band(sl, L - 0.9, sl, L + 0.005, cSkirt);                                  // a skirt under the road's edge (closes the gap down to the cutting)
      band(sl, L + 0.005, spec.roadHalf + 0.3, L + 0.005, cGrate);                // the slot drain's grating, flush with the road
      band(spec.roadHalf + 0.3, L + 0.005, kerbO, L + 0.02, cGutter);            // the gutter
      band(kerbO, L + 0.02, kerbO, L + KERB, cKerb);                              // the kerb face
      band(kerbO, L + KERB, W + 0.06, L + KERB, cWalk);                           // the walkway, into the wall
      // the tiles: u along the wall in metres, v up it (the texture is 1 m x 0.5 m)
      const tw = W - 0.015, u0 = along, u1 = along + seg;
      band(tw, L + KERB, tw, tileTop, cTile, [u0, (L + KERB) / 0.5, u1, (L + KERB) / 0.5, u1, tileTop / 0.5, u0, tileTop / 0.5]);
      band(tw, tileTop, tw, tileTop + 0.14, cBand);                               // a painted band over the tiles
    }
    along += seg;
  }
  const linMesh = new THREE.Mesh(bakeClassic(lin.geometry(), 0.15, 1.1), liningMaterial(tiles(), 0.15, 1.1));
  linMesh.name = `tunnel-floor-walls:${spec.id}`; linMesh.receiveShadow = false; linMesh.castShadow = false; group.add(linMesh);

  // 2. the fittings (one mesh, unlit): luminaire housings, cable trays, fan housings and hangers, exits, SOS niches, lane-signal housings, plate backing
  const fit = new Builder();
  const emi = new Builder();
  const c3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const frame = (i: number): { t: THREE.Vector3; nL: THREE.Vector3 } => ({ t: new THREE.Vector3(R[i].nz, 0, -R[i].nx), nL: new THREE.Vector3(R[i].nx, 0, R[i].nz) });
  const V = (p: number[]): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
  // an emissive quad facing `normal`, w x h, centred at p, its atlas region and tint
  const sign = (p: THREE.Vector3, normal: THREE.Vector3, w: number, h: number, region: number[], tint: THREE.Color, light = [1, 0]): void => {
    const r = new THREE.Vector3().crossVectors(up, normal).normalize();
    if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(normal, r).normalize();
    const P = (a: number, b: number): number[] => [p.x + r.x * a * w / 2 + u.x * b * h / 2, p.y + r.y * a * w / 2 + u.y * b * h / 2, p.z + r.z * a * w / 2 + u.z * b * h / 2];
    emi.quad(P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), tint, light, auv(region));
  };
  const dark = new THREE.Color(0x24272b), steelC = new THREE.Color(0x7b8088), green = new THREE.Color(0x1f8a3c), doorC = new THREE.Color(0x5d7f69), orange = new THREE.Color(0xe0651c), red = new THREE.Color(0xb51a1a);
  const white = new THREE.Color(1, 1, 1), lensC = lampCol.clone();

  // luminaires along both sides of the arch: a housing and a lens facing down and in
  const lumO = W * 0.8, lumY = archY(lumO) - 0.1;
  for (let i = 1; i < n - 1; i++) {
    if (!lampAt[i]) continue;
    const { t, nL } = frame(i);
    for (const sd of [-1, 1]) {
      c3.set(...(pt(i, sd * lumO, lumY) as [number, number, number]));
      fit.box(c3, nL, up, t, 0.2, 0.07, 0.7, dark, lt(i));
      const inward = nL.clone().multiplyScalar(-sd * 0.45).add(new THREE.Vector3(0, -1, 0)).normalize();
      sign(c3.clone().addScaledVector(up, -0.075), inward, 1.25, 0.3, A.lens, lensC);
    }
  }
  // cable trays: a continuous run each side, just under the arch springing
  const trayO = W - 0.4, trayH = spec.wallH + 0.15;
  for (let i = 0; i < n - 1; i++) {
    const j = i + 1, l = lt2(i, j);
    for (const sd of [-1, 1]) {
      const q = (o: number, h: number, k: number): number[] => pt(k, sd * o, h);
      fit.quad(q(trayO - 0.2, trayH, i), q(trayO - 0.2, trayH, j), q(trayO + 0.2, trayH, j), q(trayO + 0.2, trayH, i), steelC.clone().multiplyScalar(0.6), l);           // the tray's floor
      fit.quad(q(trayO - 0.2, trayH, i), q(trayO - 0.2, trayH, j), q(trayO - 0.2, trayH + 0.12, j), q(trayO - 0.2, trayH + 0.12, i), steelC, l);   // its lip
      fit.quad(q(trayO - 0.18, trayH + 0.11, i), q(trayO - 0.18, trayH + 0.11, j), q(trayO + 0.18, trayH + 0.11, j), q(trayO + 0.18, trayH + 0.11, i), new THREE.Color(0x1a1a1c), l);  // the cables
    }
  }
  // jet fans: a pair hung from the crown every ~100 m, clear of the threshold zones; rotors at both ends of each housing (instanced, turned per frame)
  const rotorPose: THREE.Matrix4[] = [];
  const FAN_R = 0.58, FAN_L = 3.6;
  const fanAt: number[] = [];
  for (let d = 70; d < len - 60; d += 100) fanAt.push(d);
  if (!fanAt.length && len > 70) fanAt.push(len / 2);
  for (const d of fanAt) {
    let i = 0; while (i < n - 2 && s[i + 1] < d) i++;
    const { t, nL } = frame(i);
    for (const sd of [-1, 1]) {
      const o = sd * 2.1, top = archY(Math.abs(o) + FAN_R) - 0.32, cy = top - FAN_R;
      const c = V(pt(i, o, cy));
      // the housing: an octagonal drum from boxes (cheap), end rings, and two hangers to the crown
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, rr = nL.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        const tang = nL.clone().multiplyScalar(-Math.sin(a)).addScaledVector(up, Math.cos(a));
        fit.box(c.clone().addScaledVector(rr, FAN_R), rr, tang, t, 0.035, FAN_R * 0.41, FAN_L / 2, k < 4 ? steelC : steelC.clone().multiplyScalar(0.8), lt(i));
      }
      for (const e of [-1, 1]) {
        const hp = c.clone().addScaledVector(t, e * 1.1); const ht = archY(Math.abs(o)) + R[i].y + 0.2;
        const hh = (ht - (hp.y + FAN_R)) / 2;
        if (hh > 0.02) fit.box(hp.clone().setY(hp.y + FAN_R + hh), nL, up, t, 0.05, hh, 0.05, dark, lt(i));
      }
      for (const e of [-1, 1]) {
        const p = c.clone().addScaledVector(t, e * (FAN_L / 2 - 0.22));
        const m = new THREE.Matrix4().makeBasis(nL, up, t).setPosition(p);
        rotorPose.push(m);
      }
    }
  }
  // emergency exits (every ~150 m, sides alternating) and SOS niches (every ~75 m, between them), escape-route signs every 36 m
  const wallFix = (i: number, sd: number, o: number, h: number): THREE.Vector3 => V(pt(i, sd * o, L + KERB + h));
  const ringAt = (d: number): number => { let i = 0; while (i < n - 2 && s[i + 1] < d) i++; return i; };
  let side = 1;
  for (let d = 75; d < len - 40; d += 150) {
    const i = ringAt(d), { t, nL } = frame(i), sd = side, inw = nL.clone().multiplyScalar(-sd); side = -side;
    fit.box(wallFix(i, sd, W - 0.03, 1.2), inw, up, t, 0.05, 1.22, 0.78, green, lt(i));       // the door's frame
    fit.box(wallFix(i, sd, W - 0.07, 1.1), inw, up, t, 0.03, 1.08, 0.62, doorC, lt(i));       // the door
    fit.box(wallFix(i, sd, W - 0.1, 1.1).addScaledVector(t, 0.42), inw, up, t, 0.03, 0.03, 0.12, steelC, lt(i));   // its push bar
    sign(wallFix(i, sd, W - 0.09, 2.62), inw, 0.95, 0.48, A.exit, white);
    // a projecting EXIT sign over the walkway, seen from down the tube
    const pj = wallFix(i, sd, W - 0.55, 2.95);
    fit.box(pj, inw, up, t, 0.5, 0.03, 0.03, dark, lt(i));
    sign(pj.clone().addScaledVector(up, -0.27), t, 0.9, 0.45, A.exit, white);
    sign(pj.clone().addScaledVector(up, -0.27), t.clone().negate(), 0.9, 0.45, A.exit, white);
  }
  side = -1;
  for (let d = 150; d < len - 30; d += 150) {
    const i = ringAt(d), { t, nL } = frame(i), sd = side, inw = nL.clone().multiplyScalar(-sd); side = -side;
    fit.box(wallFix(i, sd, W - 0.02, 1.15), inw, up, t, 0.04, 1.17, 0.85, dark, lt(i));        // the niche's dark recess
    fit.box(wallFix(i, sd, W - 0.2, 1.05).addScaledVector(t, -0.38), inw, up, t, 0.15, 0.42, 0.28, orange, lt(i));   // the emergency phone cabinet
    fit.box(wallFix(i, sd, W - 0.18, 0.75).addScaledVector(t, 0.4), inw, up, t, 0.14, 0.45, 0.25, red, lt(i));      // the extinguisher cabinet
    sign(wallFix(i, sd, W - 0.07, 2.65), inw, 0.75, 0.5, A.sos, white);
  }
  for (let d = 18, k = 0; d < len - 10; d += 36, k++) {
    const i = ringAt(d), { t, nL } = frame(i), sd = k & 1 ? 1 : -1;
    sign(wallFix(i, sd, W - 0.03, 0.85), nL.clone().multiplyScalar(-sd), 0.5, 0.25, A.exit, white.clone().multiplyScalar(0.8));
  }
  // lane-control signals over each half of the road every ~160 m: green arrow toward traffic (rings in order), red cross on the back
  for (let d = 40; d < len - 20; d += 160) {
    const i = ringAt(d), { t, nL } = frame(i);
    for (const sd of [-1, 1]) {
      const o = sd * Math.min(spec.roadHalf * 0.5, W * 0.45), y = archY(Math.abs(o)) - 0.75;
      const c = V(pt(i, o, y));
      fit.box(c, nL, up, t, 0.42, 0.42, 0.14, dark, lt(i));
      fit.box(c.clone().addScaledVector(up, 0.42 + (archY(Math.abs(o)) - y - 0.42) / 2), nL, up, t, 0.04, (archY(Math.abs(o)) - y - 0.42) / 2 + 0.1, 0.04, dark, lt(i));
      sign(c.clone().addScaledVector(t, -0.145), t.clone().negate(), 0.66, 0.66, A.arrow, white);
      sign(c.clone().addScaledVector(t, 0.145), t, 0.66, 0.66, A.cross, white);
    }
  }
  // LED guidance lights in the kerb face every 6 m (both sides)
  for (let i = 1; i < n - 1; i++) {
    const { nL } = frame(i);
    for (const sd of [-1, 1]) sign(V(pt(i, sd * (kerbO - 0.006), L + KERB * 0.55)), nL.clone().multiplyScalar(-sd), 0.1, 0.1, A.guide, new THREE.Color(0.8, 0.9, 1.0));
  }
  // the name plate over each portal, on the outer face
  for (const [i, out] of [[0, -1], [n - 1, 1]] as [number, number][]) {
    const { t } = frame(i), face = t.clone().multiplyScalar(out);
    const c = V(pt(i, 0, spec.plateY)).addScaledVector(face, spec.plateOut + 0.06);
    fit.box(c.clone().addScaledVector(face, -0.09), new THREE.Vector3().crossVectors(up, face).normalize(), up, face, Math.min(5.4, W * 0.62) + 0.1, 0.5, 0.04, dark, [1.2, 0]);
    sign(c, face, Math.min(10.8, W * 1.24), 0.86, A.plate, new THREE.Color(0.85, 0.85, 0.85), [1, 0]);
  }
  const fitMesh = new THREE.Mesh(bakeClassic(fit.geometry(), 0.15, 1.0), liningMaterial(null, 0.15, 1.0));
  fitMesh.name = `tunnel-fittings:${spec.id}`; group.add(fitMesh);
  // the lit faces: lenses, signs, guidance lights (a plain basic material over 1: they bloom)
  const emiMat = new THREE.MeshBasicMaterial({ map: atlas(spec.name), vertexColors: true, side: THREE.DoubleSide, color: new THREE.Color(2.4, 2.4, 2.4), toneMapped: true });
  const emiMesh = new THREE.Mesh(emi.geometry(), emiMat);
  emiMesh.name = `tunnel-lights:${spec.id}`; group.add(emiMesh);
  // the rotors: hub and five blades
  let draws = 3;
  if (rotorPose.length) {
    const parts: THREE.BufferGeometry[] = [];
    const hub = new THREE.CylinderGeometry(0.16, 0.16, 0.22, 10); hub.rotateX(Math.PI / 2); parts.push(hub);
    for (let k = 0; k < 5; k++) { const b = new THREE.BoxGeometry(0.11, FAN_R - 0.12, 0.02); b.translate(0, (FAN_R - 0.12) / 2 + 0.1, 0); b.rotateY(0.45); b.rotateZ((k / 5) * Math.PI * 2); parts.push(b); }
    const pos: number[] = [], idx: number[] = [];
    for (const g of parts) { const gi = g.toNonIndexed(); const p = gi.attributes.position; const o = pos.length / 3; for (let q = 0; q < p.count; q++) { pos.push(p.getX(q), p.getY(q), p.getZ(q)); idx.push(o + q); } }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setIndex(idx);
    const rot = new THREE.InstancedMesh(rg, new THREE.MeshBasicMaterial({ color: 0x2c3036, side: THREE.DoubleSide }), rotorPose.length);
    rotorPose.forEach((m, k) => rot.setMatrixAt(k, m));
    rot.frustumCulled = false; rot.name = `tunnel-fan-rotors:${spec.id}`;
    group.add(rot); zone.rotors = rot; zone.rotorPose = rotorPose; draws++;
  }
  return { group, draws };
}

/**
 * The road through a tunnel is drawn with its own variant of the road's material: the same asphalt, wet film and headlight pool, but no sun and no sky
 * (no analytic lights; the sky's reflection turned right down) and lit instead by the tunnel's lamps (pools along it, brighter in the threshold zones)
 * and the daylight at the portals. `mesh`'s triangles [first, first+count) are the tunnel's; its uv.y is metres / `tileM`; `s0`..`s1` are the portals in
 * metres along that uv. Only for node materials (WebGPU); returns false (and leaves the mesh alone) otherwise.
 */
export function tunnelRoadVariant(mesh: THREE.Mesh, first: number, count: number, tileM: number, s0: number, s1: number, gain = 1): boolean {
  return tunnelRoadVariants(mesh, [{ first, count, s0, s1 }], tileM, gain);
}
/** the same for several tunnels along one road mesh (spans in index order, not overlapping) */
export function tunnelRoadVariants(mesh: THREE.Mesh, spans: { first: number; count: number; s0: number; s1: number }[], tileM: number, gain = 1): boolean {
  const src = mesh.material as THREE.Material & { isNodeMaterial?: boolean; emissiveNode?: unknown; colorNode?: unknown };
  if (tunnelRenderCfg.off || Array.isArray(mesh.material) || !src || !src.isNodeMaterial || !spans.length) return false;
  const mats: THREE.Material[] = [src];
  const g = mesh.geometry;
  const total = g.index ? g.index.count : g.attributes.position.count;
  g.clearGroups();
  let at = 0;
  for (const sp of [...spans].sort((a, b) => a.first - b.first)) {
    if (sp.first > at) g.addGroup(at, sp.first - at, 0);
    mats.push(roadVariantMaterial(src, tileM, sp.s0, sp.s1, gain));
    g.addGroup(sp.first, sp.count, mats.length - 1);
    at = sp.first + sp.count;
  }
  if (at < total) g.addGroup(at, total - at, 0);
  mesh.material = mats;
  return true;
}
function roadVariantMaterial(src: THREE.Material & { emissiveNode?: unknown; colorNode?: unknown }, tileM: number, s0: number, s1: number, gain: number): THREE.Material {
  const m = (src as unknown as GPU.MeshStandardNodeMaterial).clone();
  m.lightsNode = lights(apexNight.light ? [apexNight.light] : []);   // the cars' lamps and the tunnel's own, never the sun
  m.envMapIntensity = 0.05;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const base: any = src.colorNode ? vec3(src.colorNode as any) : vec3(0.06, 0.06, 0.065);
  const sAt = uv().y.mul(tileM);
  const dP = max(min(sAt.sub(s0), float(s1).sub(sAt)), 0.0);
  const pool = pow(cos(sAt.sub(s0).mul((Math.PI * 2) / 12)).mul(0.5).add(0.5), 2.0);
  const edge = abs(uv().x.sub(0.5)).mul(2.0);
  const lane = exp(edge.sub(0.5).div(0.28).pow(2).negate());                    // the pools line up along each lane (its centre half way out)
  const lampL = float(0.42).add(pool.mul(0.55)).mul(float(0.55).add(lane.mul(0.75))).mul(exp(dP.negate().div(32)).mul(0.7).add(1.0));
  const dayL = exp(dP.negate().div(10)).mul(tunnelDaylight).mul(2.4);
  const lampC = vec3(LAMP_LED.r, LAMP_LED.g, LAMP_LED.b);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const own: any = base.mul(lampC.mul(lampL.mul(0.26 * gain)).add(vec3(dayL)));
  // the car's headlight pool (the source's emissive) kept but weak: in a lit tube dipped beams add little, and at full strength under the exposure
  // lift they washed the asphalt out brighter than the tiles (the road went near white ahead of the car)
  m.emissiveNode = src.emissiveNode ? own.add((src.emissiveNode as any).mul(0.34)) : own;
  m.name = (src.name || 'road') + ':tunnel';
  return m as unknown as THREE.Material;
}

/** a strip mesh (edge lines and the like) inside the tunnel: those triangles drawn unlit and dim instead */
export function tunnelStripVariant(mesh: THREE.Mesh, first: number, count: number, rgb: number): void {
  tunnelStripVariants(mesh, [{ first, count }], rgb);
}
/** the same for several tunnels along one strip (spans in any order, not overlapping) */
export function tunnelStripVariants(mesh: THREE.Mesh, spans: { first: number; count: number }[], rgb: number): void {
  const src = mesh.material as THREE.Material;
  if (tunnelRenderCfg.off || Array.isArray(mesh.material) || !src || !spans.length) return;
  const m = new THREE.MeshBasicMaterial({ color: rgb, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -36 });
  const g = mesh.geometry, total = g.index ? g.index.count : g.attributes.position.count;
  g.clearGroups();
  let at = 0;
  for (const sp of [...spans].sort((a, b) => a.first - b.first)) {
    const f = Math.min(Math.max(sp.first, at), total), e = Math.min(total, sp.first + sp.count);
    if (f > at) g.addGroup(at, f - at, 0);
    if (e > f) g.addGroup(f, e - f, 1);
    at = Math.max(at, e);
  }
  if (at < total) g.addGroup(at, total - at, 0);
  mesh.material = [src, m];
}

/** the eye in a tunnel: the exposure opens slowly going in (dark adaptation lags) and closes fast coming out; in stops */
export class TunnelEye {
  private ev = 0;
  constructor(private readonly maxStops = 0.85) {}
  step(dt: number, depth: number, cut = false): number {
    const target = depth * this.maxStops;
    const rate = target > this.ev ? 0.9 : 2.6;
    this.ev += (target - this.ev) * (cut ? 1 : -Math.expm1(-Math.max(0, dt) * rate));
    return 2 ** this.ev;
  }
  get stops(): number { return this.ev; }
}
// keep the unused-import lint quiet where a renderer build drops a helper
void clamp;
