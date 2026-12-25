// Underground metro stations and the tunnels between them, lit by their own lamps and nothing else. The station is subwayKit.ts bent to its track; what every
// surface receives from the fixtures (many bounces, soft shadows) is path-traced once into light.webp by tools/subway/bake.py. On top of that the shader
// follows each pixel's mirror ray into the hall: the hung lamps are found exactly, the walls, ceiling and floor come from room.webp, so the glazed tile, the
// stainless steel and the worn floor reflect the room they stand in. No sun, no sky, no shadow maps: cheap as well as right.
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { Fn, abs, attribute, cameraPosition, cameraWorldMatrix, clamp, dot, exp2, float, fract, log2, max, min, mix, normalMap, normalWorldGeometry, normalize, positionWorld, reflect, select, sign, smoothstep, sqrt, texture as tex, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { RailLine } from '../sim/rail';
import type { RailProfile } from '../sim/railProfile';
import { tunnelDaylight, tunnelRenderCfg } from '../tunnelKit';
import { HALL_HALF, onTrack } from './trackBend';
import { LM_SIZE, SCREENS, SHEET, ST, buildSubwayKit, mirrored, type KitMesh, type SubwayKit, type SubwayMat } from './subwayKit';

/** what pack.py wrote (tests/subwayStation.test.ts holds these to station.json, and the kit to the bake) */
export const BAKED = { hash: '344f45da', rows: 2012, range: 2, room: 2 };
const LAMP: [number, number, number] = [10, 9.45, 8.3];
/** the frosted glass of the pilasters' sconces */
const SCONCE: [number, number, number] = [2.6, 1.95, 1.15];
/** the camera's exposure under ground (region.ts): the lamps never change, so neither does this */
export const SUBWAY_EXPOSURE = 2;
/* eslint-disable @typescript-eslint/no-explicit-any */

// ---------- pictures ----------
const DIR = '/games/apex/tex/subway/';
interface Shots { t: Map<string, THREE.Texture>; ready: boolean }
let shots: Shots | null = null;
const FILES = ['tile_a', 'tile_n', 'frieze_a', 'frieze_n', 'floor_a', 'floor_n', 'tactile_a', 'tactile_n', 'plaster_a', 'plaster_n', 'steel_a', 'steel_n', 'brushed_a', 'brushed_n', 'grime', 'light', 'room', 'art_a', 'art_n'];
/** the pictures, 4 MB: fetched the first time the camera comes near a station */
function pictures(): Shots {
  if (shots) return shots;
  const S: Shots = shots = { t: new Map(), ready: false }, L = new THREE.TextureLoader(); let left = FILES.length;
  const url = (f: string): string => DIR + f + '.webp';
  for (const f of FILES) {
    const t = L.load(url(f), () => { if (!--left) S.ready = true; }, undefined, () => console.warn('[subway] missing picture', f));
    t.colorSpace = f.endsWith('_n') || f === 'grime' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    if (f === 'light' || f === 'room') { t.flipY = false; t.generateMipmaps = f === 'room'; t.minFilter = f === 'room' ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; if (f === 'light') t.channel = 1; }
    else if (f.startsWith('art')) { t.flipY = false; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; }
    else { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
    S.t.set(f, t);
  }
  return S;
}

// ---------- the shader ----------
interface Look { map?: string; /** metres one turn of the picture covers */ m?: [number, number]; shift?: [number, number]; tint?: [number, number, number]; metal?: number; rough?: [number, number]; bump?: number; grime?: number }
const LOOK: Partial<Record<SubwayMat, Look>> = {
  tile: { map: 'tile', m: [1.2192, 1.2192], bump: 1, grime: 0.28 }, frieze: { map: 'frieze', m: [0.6, 0.5], metal: 0.3, bump: 1, grime: 0.12 }, cove: { map: 'tile', m: [1.2192, 1.2192], tint: [0.045, 0.045, 0.05], bump: 1, grime: 0.6 },
  platform: { map: 'floor', m: [3, 3], bump: 1, grime: 0.22 }, tactile: { map: 'tactile', m: [0.61, 0.61], shift: [-4.19, 0], bump: 1, grime: 0.25 }, concrete: { map: 'plaster', m: [4, 4], bump: 0.8, grime: 0.5 },
  bed: { map: 'floor', m: [3, 3], tint: [0.33, 0.31, 0.29], rough: [0.75, 0.25], bump: 1.5, grime: 1 }, steel: { map: 'steel', m: [0.3, 0.3], tint: [0.085, 0.27, 0.185], bump: 1, grime: 0.3 },
  stainless: { map: 'brushed', m: [0.5, 0.5], metal: 1, bump: 1, grime: 0.2 }, rail: { map: 'brushed', m: [0.5, 0.5], tint: [0.85, 0.82, 0.78], metal: 1, rough: [0.05, 0.8], grime: 0.2 },
  bronze: { map: 'brushed', m: [0.5, 0.5], tint: [1.12, 0.66, 0.30], metal: 1, rough: [0.0, 1], bump: 1, grime: 0.45 }, art: { map: 'art', m: [1, 1], bump: 1, grime: 0.12 }, rubber: { tint: [0.028, 0.028, 0.03], rough: [0.6, 0], grime: 0.3 }, wood: { map: 'plaster', m: [0.35, 9], tint: [0.60, 0.33, 0.15], rough: [0.15, 0.45], bump: 0.5, grime: 0.3 }, yellow: { tint: [0.60, 0.40, 0.035], rough: [0.5, 0], grime: 1 },
};
/** the length of [-h, h] inside a window w wide round d, as a share of the window: a box light seen by a blurred mirror */
const box = (d: any, h: any, w: any): any => max(0, min(float(h), d.add(w.mul(0.5))).sub(max(float(h).negate(), d.sub(w.mul(0.5))))).div(w);

/** light leaving a surface of the hall: baked light on its colour, and the room in its glaze (all in the station's own straight frame) */
function shade(S: Shots, k: Look, colour?: any, roughIn?: number): any {
  return Fn(() => {
    const st: any = attribute('aSt', 'vec3'), yw: any = attribute('aYw', 'vec2');
    const flat = (v: any): any => vec3(yw.x.mul(v.x).sub(yw.y.mul(v.z)), v.y, yw.y.mul(v.x).add(yw.x.mul(v.z)));      // world direction into the station's frame
    const q: any = k.m ? uv().add(vec2(...(k.shift ?? [0, 0]))).div(vec2(k.m[0], k.m[1])) : uv();
    let albedo: any = vec3(...(k.tint ?? [1, 1, 1])), rough: any = float(k.rough?.[0] ?? 0.5);
    const ng = flat(normalWorldGeometry).toVar(); let n: any = ng;
    if (k.map) {
      albedo = albedo.mul(tex(S.t.get(k.map + '_a')!, q).rgb);
      const nr: any = tex(S.t.get(k.map + '_n')!, q).toVar(), xy = nr.xy.mul(2).sub(1).mul(k.bump ?? 1);
      rough = k.rough ? rough.add(nr.z.mul(k.rough[1])) : nr.z;
      if (k.bump) { const nv: any = normalMap(vec3(xy.mul(0.5).add(0.5), sqrt(max(0.01, float(1).sub(dot(xy, xy)))).mul(0.5).add(0.5)) as any); n = normalize(flat(normalize((cameraWorldMatrix as any).mul(vec4(nv, 0)).xyz))); }
    }
    if (colour) { albedo = colour; rough = float(roughIn ?? 0.3); }
    n = n.toVar();
    // soot: broad patches everywhere, runs down the walls from the ceiling, scuffs and mop lines low down
    const along = st.z.add(st.x.mul(0.37)), G: any = tex(S.t.get('grime')!, vec2(along.div(8), st.y.add(st.x.mul(0.6)).div(8))).toVar(), wallK = float(1).sub(abs(ng.y));
    const low = smoothstep(ST.yP + 0.55, ST.yP + 0.05, st.y).mul(smoothstep(ST.yP - 0.1, ST.yP, st.y)), high = smoothstep(3.6, 6.8, st.y);
    const dirt = clamp(G.x.sub(0.42).mul(0.8).add(wallK.mul(G.y.mul(high.mul(0.9).add(0.12)).add(low.mul(G.z).mul(0.8)))), 0, 0.85).mul(k.grime ?? 0).toVar();
    albedo = albedo.mul(mix(vec3(1), vec3(0.36, 0.31, 0.25), dirt)).toVar(); rough = clamp(rough.add(dirt.mul(0.35)), 0.04, 1).toVar();

    const luv: any = attribute('uv1', 'vec2'), E: any = tex(S.t.get('light')!, luv).rgb.mul(BAKED.range).toVar();
    // the bake knows the flat face; the relief leans towards or away from the lamp row
    const lampX = sign(st.x).mul(ST.lamp.x), dl = normalize(vec3(lampX.sub(st.x), float(ST.lamp.y).sub(st.y), 0.001)), lean = clamp(dot(n, dl).sub(dot(ng, dl)).mul(0.9).add(1), 0.35, 1.8);
    const v = flat(normalize(cameraPosition.sub(positionWorld))).toVar(), nv = clamp(dot(n, v), 0.02, 1), r: any = normalize(reflect(v.negate(), n)).toVar(), a2 = rough.mul(rough).toVar();
    // where the mirror ray meets the hall's box
    const tw = float(ST.wall).mul(sign(r.x)).sub(st.x).div(select(abs(r.x).lessThan(1e-4), float(1e-4), r.x)), upK = r.y.greaterThan(0), ty = select(upK, float(ST.yC), float(ST.yP)).sub(st.y).div(select(abs(r.y).lessThan(1e-4), float(1e-4), r.y));
    const wT = max(tw, 0.02), yT = select(ty.greaterThan(0.02), ty, float(400)), t = min(wT, yT).toVar(), h: any = st.add(r.mul(t)).toVar();
    const row = select(wT.lessThan(yT), h.y.add(0.3).div(7.68).mul(128).add(16), select(upK, abs(h.x).div(ST.wall).mul(128).add(192), abs(h.x).div(ST.wall).mul(128).add(368)));
    const lod = clamp(log2(max(1, a2.mul(t).mul(26))), 0, 4.2), room: any = (tex(S.t.get('room')!, vec2(h.z.div(100).add(0.5), row.div(512))) as any).level(lod).rgb.mul(BAKED.room).mul(select(abs(h.z).lessThan(HALL_HALF), float(1), float(0.05)));
    // the hung lamps, exactly
    const tl = float(ST.lamp.y).sub(st.y).div(max(r.y, 1e-3)).toVar(), lx = abs(st.x.add(r.x.mul(tl))).sub(ST.lamp.x), lz: any = abs(st.z.add(r.z.mul(tl))).sub(ST.lamp.z0 - ST.lamp.dz / 2), w = max(0.012, a2.mul(tl).mul(1.5)).toVar();
    const cell = fract(lz.div(ST.lamp.dz)).mul(ST.lamp.dz).sub(ST.lamp.dz / 2), on = select(r.y.greaterThan(0.01).and(st.y.lessThan(ST.lamp.y)).and(lz.greaterThan(0)).and(lz.lessThan(ST.lamp.n * ST.lamp.dz)), float(1), float(0));
    const glow = clamp(box(lx, ST.lamp.w, w).mul(box(cell, ST.lamp.l, min(w, ST.lamp.dz))), 0, 1).mul(on);
    // brushed metal spreads its reflection so wide that it gathers the light falling on it, not a picture of the far wall
    const seen: any = mix(mix(room, vec3(...LAMP), glow), E.mul(lean).mul(0.9), smoothstep(0.12, 0.55, rough).mul(k.metal ?? 0).mul(0.8));
    // split-sum reflectance (Karis' fit)
    const metal = float(k.metal ?? 0), f0 = mix(vec3(0.045), albedo, metal), c0 = rough.mul(-1).add(1), c1 = rough.mul(-0.0275).add(0.0425), a004 = min(c0.mul(c0), exp2(nv.mul(-9.28))).mul(c0).add(c1), A = a004.mul(-1.04).add(rough.mul(-0.572).add(1.04)), B = a004.mul(1.04).add(rough.mul(0.022).sub(0.04));
    const open = clamp(dot(E, vec3(0.3, 0.6, 0.1)).mul(9), 0.08, 1);                                            // a corner the light cannot reach reflects little of it
    return albedo.mul(float(1).sub(metal)).mul(E).mul(lean).add(seen.mul(f0.mul(A).add(B)).mul(open));
  })();
}

const PI = Math.PI;
/** the materials every station shares; each has its own sign sheet */
let shared: Map<SubwayMat, THREE.Material> | null = null;
function materials(S: Shots): Map<SubwayMat, THREE.Material> {
  if (shared) return shared;
  shared = new Map();
  for (const k of Object.keys(LOOK) as SubwayMat[]) {
    const L = LOOK[k]!;
    if (tunnelRenderCfg.node) { const m = new GPU.MeshBasicNodeMaterial(); m.colorNode = shade(S, L); m.fog = false; m.name = 'subway-' + k; shared.set(k, m as unknown as THREE.Material); }
    else {
      const map = L.map ? S.t.get(L.map + '_a')!.clone() : null; if (map) { map.repeat.set(1 / (L.m?.[0] ?? 1), 1 / (L.m?.[1] ?? 1)); map.needsUpdate = true; }
      shared.set(k, new THREE.MeshBasicMaterial({ map, color: new THREE.Color(...(L.tint ?? [1, 1, 1])), lightMap: S.t.get('light')!, lightMapIntensity: BAKED.range * PI, fog: false }));
    }
  }
  const lamp = (): THREE.Material => { if (!tunnelRenderCfg.node) return new THREE.MeshBasicMaterial({ color: 0xfff4dc, toneMapped: false }); const m = new GPU.MeshBasicNodeMaterial(); m.colorNode = vec3(...LAMP).mul(0.6); m.fog = false; m.name = 'subway-lamp'; return m as unknown as THREE.Material; };
  const l = lamp(); shared.set('lamp', l); shared.set('lampFar', l);
  if (tunnelRenderCfg.node) { const m = new GPU.MeshBasicNodeMaterial(); m.colorNode = vec3(...SCONCE).mul(uv().y.mul(9).sin().mul(0.12).add(1)); m.fog = false; shared.set('sconce', m as unknown as THREE.Material); } else shared.set('sconce', new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }));
  shared.set('glass', new THREE.MeshBasicMaterial({ color: 0xa8c4bd, transparent: true, opacity: 0.055, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const g = cv.getContext('2d')!;
  g.fillStyle = '#0a2f6b'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#e8f2ff'; g.font = '700 15px Arial'; g.fillText('IRONPORT', 12, 24); g.fillText('METRO', 12, 42); for (const [i, c] of ['#1fa36b', '#e0a52a', '#d8dfe8'].entries()) { g.fillStyle = c; g.fillRect(12, 54 + i * 22, 104, 17); } g.fillStyle = '#08142a'; g.font = '700 12px Arial'; for (const [i, w] of ['1 RIDE', 'DAY PASS', 'ADD VALUE'].entries()) g.fillText(w, 18, 67 + i * 22);
  g.fillStyle = '#04110a'; g.fillRect(128, 0, 128, 128); g.fillStyle = '#4dffa0'; g.beginPath(); g.moveTo(192, 24); g.lineTo(226, 78); g.lineTo(158, 78); g.fill(); g.fillRect(182, 78, 20, 30);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; void SCREENS;
  if (tunnelRenderCfg.node) { const m = new GPU.MeshBasicNodeMaterial(); m.colorNode = tex(t, uv()).rgb.mul(1.5); m.fog = false; shared.set('screen', m as unknown as THREE.Material); } else shared.set('screen', new THREE.MeshBasicMaterial({ map: t, fog: false }));
  return shared;
}

/** every sign in one station: the name in mosaic, column plates, direction signs, the network map, posters */
function signSheet(name: string, lines: { name: string; colour: string; stops: string[] }[]): THREE.CanvasTexture {
  const N = 2048, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d')!;
  const R = (r: readonly [number, number, number, number]): [number, number, number, number] => [r[0] * N, r[1] * N, (r[2] - r[0]) * N, (r[3] - r[1]) * N];
  const text = (t: string, x: number, y: number, size: number, maxW: number, col: string, align: CanvasTextAlign = 'center', weight = 700): void => { g.fillStyle = col; g.textAlign = align; g.textBaseline = 'middle'; g.font = `${weight} ${size}px Helvetica, Arial, sans-serif`; const w = g.measureText(t).width; if (w > maxW) g.font = `${weight} ${size * maxW / w}px Helvetica, Arial, sans-serif`; g.fillText(t, x, y); };
  g.fillStyle = '#15181a'; g.fillRect(0, 0, N, N);
  {                                                                                                               // the name tablet: small square tiles, cream letters on green inside a gold border
    const [x, y, w, h] = R(SHEET.name), s = 11, t = document.createElement('canvas'); t.width = Math.floor(w / s); t.height = Math.floor(h / s); const q = t.getContext('2d')!;
    // a stepped frame inside a stepped frame, chevrons at the ends
    for (const [i, col] of ['#0d1413', '#c9983a', '#0d1413', '#b5482b', '#0f4a44'].entries()) { q.fillStyle = col; for (let k = 0; k < 4; k++) q.fillRect(i + k * 3, i + (3 - k) * 2, t.width - 2 * (i + k * 3), t.height - 2 * (i + (3 - k) * 2)); }
    for (let k = 0; k < 3; k++) for (let j = -8; j <= 8; j++) for (const e of [0, 1]) { const x = 16 + k * 4 + (8 - Math.abs(j)) / 2; q.fillStyle = ['#c9983a', '#efe6cc', '#b5482b'][k]; q.fillRect(e ? t.width - 1 - Math.floor(x) : Math.floor(x), Math.floor(t.height / 2) + j, 2, 1); }
    q.fillStyle = '#efe6cc'; q.textAlign = 'center'; q.textBaseline = 'middle'; let fs = 17; q.font = `700 ${fs}px Futura, 'Century Gothic', 'Trebuchet MS', sans-serif`; const W = q.measureText(name.toUpperCase()).width; if (W > t.width - 70) { fs *= (t.width - 70) / W; q.font = `700 ${fs}px Futura, 'Century Gothic', 'Trebuchet MS', sans-serif`; } q.fillText(name.toUpperCase(), t.width / 2, t.height / 2 + 1);
    const p = q.getImageData(0, 0, t.width, t.height).data; let z = 7; const rnd = (): number => { z = (z * 16807) % 2147483647; return z / 2147483647; };
    g.fillStyle = '#7d786c'; g.fillRect(x, y, w, h); for (let j = 0; j < t.height; j++) for (let i = 0; i < t.width; i++) { const k = (j * t.width + i) * 4, f = 0.84 + rnd() * 0.28; g.fillStyle = `rgb(${p[k] * f},${p[k + 1] * f},${p[k + 2] * f})`; g.fillRect(x + i * s + 1, y + j * s + 1, s - 1.6, s - 1.6); }
  }
  { const [x, y, w, h] = R(SHEET.column); g.fillStyle = '#101314'; g.fillRect(x, y, w, h); g.strokeStyle = '#e9e9e2'; g.lineWidth = 8; g.strokeRect(x + 14, y + 14, w - 28, h - 28); const parts = name.split(' '); parts.forEach((p, i) => text(p, x + w / 2, y + h / 2 + (i - (parts.length - 1) / 2) * 92, 80, w - 60, '#f4f4ee')); }
  const colour = lines[0]?.colour ?? '#1fa36b';
  for (const [r, a, b] of [[SHEET.hang, 'Exit & Street', '←'], [SHEET.hang2, 'Mezzanine · All exits', '↑']] as const) { const [x, y, w, h] = R(r); g.fillStyle = '#0f1213'; g.fillRect(x, y, w, h); g.fillStyle = '#f2f2ec'; g.fillRect(x, y + 14, w, 6); text(b, x + 110, y + h / 2 + 12, 130, 160, '#f6f6f0'); text(a, x + 230, y + h / 2 + 12, 96, w - 620, '#f6f6f0', 'left'); lines.slice(0, 2).forEach((l, i) => { g.fillStyle = l.colour; g.beginPath(); g.arc(x + w - 260 + i * 150, y + h / 2 + 10, 62, 0, 7); g.fill(); text(l.name[0], x + w - 260 + i * 150, y + h / 2 + 15, 84, 100, '#fff'); }); }
  { const [x, y, w, h] = R(SHEET.lift); g.fillStyle = '#0b4ea2'; g.fillRect(x, y, w, h); text('♿  ELEVATOR', x + w / 2, y + h / 2 + 4, 64, w - 40, '#fff'); }
  { const [x, y, w, h] = R(SHEET.exit); g.fillStyle = '#9c1b1b'; g.fillRect(x, y, w, h); text('EXIT TO STREET', x + w / 2, y + h / 2 + 4, 84, w - 60, '#fff'); }
  {                                                                                                               // the network map: each line as a strip of its stops
    const [x, y, w, h] = R(SHEET.map); g.fillStyle = '#f1eee4'; g.fillRect(x, y, w, h); g.fillStyle = '#12382b'; g.fillRect(x, y, w, 120); text('IRONPORT METRO', x + w / 2, y + 62, 62, w - 60, '#f1eee4');
    lines.forEach((l, i) => { const lx = x + 130 + i * (w / Math.max(1, lines.length)), y0 = y + 220, y1 = y + h - 90; text(l.name, lx - 20, y + 168, 30, w / lines.length - 60, '#222', 'left'); g.strokeStyle = l.colour; g.lineWidth = 22; g.beginPath(); g.moveTo(lx, y0); g.lineTo(lx, y1); g.stroke(); l.stops.forEach((s, k) => { const sy = y0 + (y1 - y0) * k / Math.max(1, l.stops.length - 1); g.fillStyle = s === name ? '#d22' : '#fff'; g.strokeStyle = '#111'; g.lineWidth = 6; g.beginPath(); g.arc(lx, sy, s === name ? 22 : 15, 0, 7); g.fill(); g.stroke(); text(s, lx + 40, sy, 30, w / lines.length - 110, '#1b1b1b', 'left', s === name ? 800 : 500); }); });
  }
  { const [x, y, w, h] = R(SHEET.ad1), s = g.createLinearGradient(x, y, x, y + h); s.addColorStop(0, '#0b1f4a'); s.addColorStop(0.55, '#d9622b'); s.addColorStop(0.56, '#13202b'); s.addColorStop(1, '#0a1016'); g.fillStyle = s; g.fillRect(x, y, w, h); g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(x + w / 2, y + h * 0.5, 90, PI, 0); g.fill(); text('LUMINA BAY', x + w / 2, y + 150, 92, w - 60, '#fff'); text('Out past the bridge.', x + w / 2, y + h - 150, 48, w - 60, '#e9edf2', 'center', 500); }
  { const [x, y, w, h] = R(SHEET.ad2); g.fillStyle = '#e8e2d2'; g.fillRect(x, y, w, h); g.fillStyle = '#17212b'; for (let i = 0; i < 9; i++) { const bh = 160 + ((i * 97) % 210); g.fillRect(x + 30 + i * (w - 60) / 9, y + h * 0.66 - bh, (w - 60) / 9 - 8, bh); } g.fillStyle = colour; g.fillRect(x, y + h * 0.66, w, 40); text('FOUNDERS', x + w / 2, y + 140, 88, w - 60, '#17212b'); text('PLAZA CONCERTS', x + w / 2, y + 230, 60, w - 60, '#17212b'); text('Take the Metro.', x + w / 2, y + h - 140, 50, w - 60, '#17212b', 'center', 500); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; return t;
}

// ---------- the station ----------
let kit: SubwayKit | null = null; const both = new Map<SubwayMat, KitMesh>();
/** both halves of the hall, once */
export function subwayParts(): Map<SubwayMat, KitMesh> {
  if (both.size) return both;
  kit = buildSubwayKit();
  for (const m of Object.keys(kit.mats) as SubwayMat[]) {
    const a = kit.mats[m], b = mirrored(m, a), off = a.pos.length / 3;
    both.set(m, { pos: a.pos.concat(b.pos), nor: a.nor.concat(b.nor), uv: a.uv.concat(b.uv), luv: a.luv.concat(b.luv), idx: a.idx.concat(b.idx.map((i) => i + off)) });
  }
  return both;
}
/** one part of the hall, bent to the track round sample i, in metres from (ox, oy, oz) */
export function bentPart(k: KitMesh, P: RailProfile, i: number, o: [number, number, number]): THREE.BufferGeometry {
  const n = k.pos.length / 3, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), yw = new Float32Array(n * 2), lm = new Float32Array(n * 2);
  for (let v = 0; v < n; v++) {
    const q = onTrack(P, i, k.pos[v * 3], k.pos[v * 3 + 1], k.pos[v * 3 + 2]), c = Math.cos(q.yaw), s = Math.sin(q.yaw), nx = k.nor[v * 3], nz = k.nor[v * 3 + 2];
    pos[v * 3] = q.x - o[0]; pos[v * 3 + 1] = q.y - o[1]; pos[v * 3 + 2] = q.z - o[2]; nor[v * 3] = c * nx + s * nz; nor[v * 3 + 1] = k.nor[v * 3 + 1]; nor[v * 3 + 2] = c * nz - s * nx; yw[v * 2] = c; yw[v * 2 + 1] = s;
    lm[v * 2] = k.luv[v * 2]; lm[v * 2 + 1] = k.luv[v * 2 + 1] * LM_SIZE / BAKED.rows;
  }
  const g = new THREE.BufferGeometry(), f = (a: string, d: Float32Array, s: number): void => { g.setAttribute(a, new THREE.BufferAttribute(d, s)); };
  f('position', pos, 3); f('normal', nor, 3); f('uv', new Float32Array(k.uv), 2); f('uv1', lm, 2); f('aSt', new Float32Array(k.pos), 3); f('aYw', yw, 2); g.setIndex(k.idx); g.computeBoundingSphere(); return g;
}

export interface SubwayStations { group: THREE.Group; /** each frame, with the camera: builds a station the first time it is near, and draws it only from below the street */ update: (cam?: THREE.Vector3) => void }
/** `hold`: build nothing now (a race on a closed circuit never goes down there) */
export const subwayBuild = { hold: false };
export interface SubwayStop { line: RailLine; i: number; name: string }

export function buildSubwayStations(stops: SubwayStop[], city: RailLine[]): SubwayStations {
  const group = new THREE.Group(); group.name = 'subway-stations';
  const net = city.map((l, k) => ({ name: l.name.replace(/^Ironport /, '').replace(/ & Subway Loop/, ''), colour: ['#1f5fa8', '#1a8f5c', '#b8472a'][k % 3], stops: l.stops.filter((s) => s.kind !== 'terminus').map((s) => s.name) }));
  const S = stops.map((s) => { const P = s.line.profile; return { ...s, x: P.pts[s.i][0], y: P.y[s.i], z: P.pts[s.i][1], g: null as THREE.Group | null }; });
  let work: Generator<void> | null = null;
  /** one part of the hall per step: a whole hall in one frame was a 150-300 ms stop on a slow core */
  const build = function* (s: (typeof S)[number], pics: Shots): Generator<void> {
    const G = new THREE.Group(), M = materials(pics); G.name = 'subway: ' + s.name; G.position.set(s.x, s.y, s.z);
    for (const [k, part] of subwayParts()) {
      let mat = M.get(k)!;
      if (k === 'sign') {
        const own = net[city.indexOf(s.line)], sheet = signSheet(s.name, [own, ...net.filter((l) => l !== own && l.stops.includes(s.name)), ...net.filter((l) => l !== own && !l.stops.includes(s.name))]);
        if (tunnelRenderCfg.node) { const m = new GPU.MeshBasicNodeMaterial(); m.colorNode = shade(pics, { grime: 0.15 }, tex(sheet, uv()).rgb, 0.16); m.fog = false; mat = m as unknown as THREE.Material; } else mat = new THREE.MeshBasicMaterial({ map: sheet, lightMap: pics.t.get('light')!, lightMapIntensity: BAKED.range * PI, fog: false });
      }
      const m = new THREE.Mesh(bentPart(part, s.line.profile, s.i, [s.x, s.y, s.z]), mat);
      // no two stations hang the same picture in the same place
      if (k === 'art') { const a = m.geometry.getAttribute('uv'), turn = S.indexOf(s); for (let v = 0; v < a.count; v++) { const y = a.getY(v); if (y < 1380 / 2560) a.setX(v, a.getX(v) + (turn % 4) / 4); else if (turn & 1) a.setY(v, y + (y < 1970 / 2560 ? 590 : -590) / 2560); } }
      m.name = 'subway-' + k; m.castShadow = m.receiveShadow = false; if (k === 'glass') m.renderOrder = 4; G.add(m);
      yield;
    }
    group.add(G); s.g = G; G.visible = true; tunnelRenderCfg.warm?.(G);
  };
  group.userData.neverSitsOut = true;
  let tubes = false;
  return { group, update: (cam) => {
    const hold = subwayBuild.hold;
    if (cam && !hold && !tubes && S.some((s) => Math.hypot(s.x - cam.x, s.z - cam.z) < 900)) { tubes = true; const t = group.parent?.getObjectByName('metro-tubes'); if (t) tunnelRenderCfg.warm?.(t); }   // the tunnels' shaders too, before anyone goes down
    for (const s of S) {
      const d = cam ? Math.hypot(s.x - cam.x, s.z - cam.z) : 1e9;
      if (!s.g && !work && !hold && d < 700) { const pics = pictures(); if (pics.ready) work = build(s, pics); }
      if (s.g) s.g.visible = d < 420 && cam!.y < s.y + ST.yC + 1.5 && cam!.y > s.y - 12;
    }
    if (work && !hold) { const below = !!cam && S.some((s) => !s.g && cam.y < s.y + ST.yC + 1.5 && Math.hypot(s.x - cam.x, s.z - cam.z) < 200); do { if (work.next().done) { work = null; break; } } while (below); }   // already down there: all of it now
  } };
}

// ---------- the running tunnels ----------
/** bulkhead lamps on alternate walls of a city tunnel, metres apart */
export const TUBE_LAMP_EVERY = 15;
/** the light (radiance off a white surface) on a point of the lining at arc length s, with its normal (nx, ny) across the section */
export function tubeLight(x: number, y: number, s: number, nx: number, ny: number, half: number, lit: (k: number) => boolean): number {
  let e = 0.05; const k0 = Math.round(s / TUBE_LAMP_EVERY);
  for (let k = k0 - 3; k <= k0 + 3; k++) {
    if (!lit(k)) continue;
    const sd = k & 1 ? 1 : -1, lx = sd * (half - 0.22), ly = 3.7, dx = lx - x, dy = ly - y, dz = k * TUBE_LAMP_EVERY - s, d2 = dx * dx + dy * dy + dz * dz + 0.05, d = Math.sqrt(d2);
    e += 2.6 * Math.max(0, (dx * nx + dy * ny) / d) * (0.25 + 0.75 * Math.max(0, -sd * -dx / d)) / d2 + 0.55 / (6 + d2 * 0.4);                    // straight from the lamp, and what the lining throws back
  }
  return Math.min(e, 1.6);
}
/** lining, benches, floor, plinths, lamps and cables of the metro's tunnels between the stations: `runs` in samples */
export function buildMetroTubes(runs: { line: RailLine; from: number; to: number; /** open to the day at this end */ dayA: boolean; dayB: boolean }[], mats: { map: THREE.Texture }): THREE.Group {
  const group = new THREE.Group(); group.name = 'metro-tubes'; group.userData.neverSitsOut = true;
  const pos: number[] = [], uvs: number[] = [], col: number[] = [], day: number[] = [], idx: number[] = [], lampPos: number[] = [], lampIdx: number[] = [];
  const LINING = [0.27, 0.255, 0.235], SOOT = [0.075, 0.07, 0.065], PLINTH = [0.24, 0.225, 0.2], CABLE = [0.03, 0.03, 0.033];
  for (const R of runs) {
    const P = R.line.profile, dbl = R.line.tracks === 2, h = dbl ? 6.4 : 3.6, b = h - 1.05, L = dbl ? [-R.line.trackSpacing / 2, R.line.trackSpacing / 2] : [0], s0 = R.from * 10, s1 = R.to * 10;
    const lit = (k: number): boolean => k * TUBE_LAMP_EVERY > s0 + 2 && k * TUBE_LAMP_EVERY < s1 - 2, S: number[] = []; for (let s = s0; s < s1 - 0.01; s += 2.5) S.push(s); S.push(s1);
    const strip = (a: [number, number], c: [number, number], colour: number[]): void => {
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]), nx = -(c[1] - a[1]) / l, ny = (c[0] - a[0]) / l, base2 = pos.length / 3, cuts = Math.max(1, Math.round(l / 1.6));
      for (const s of S) { const q = onTrack(P, 0, 0, 0, s), cs = Math.cos(q.yaw), sn = Math.sin(q.yaw), dd = Math.min(R.dayA ? s - s0 : 1e9, R.dayB ? s1 - s : 1e9); for (let u = 0; u <= cuts; u++) { const x = a[0] + (c[0] - a[0]) * u / cuts, y = a[1] + (c[1] - a[1]) * u / cuts, e = tubeLight(x, y, s, nx, ny, h, lit); pos.push(q.x + cs * x, q.y + y, q.z - sn * x); uvs.push(s / 4, (l * u / cuts + (a[0] + a[1])) / 4); col.push(colour[0] * e, colour[1] * e * 0.95, colour[2] * e * 0.84); day.push(...colour.map((v) => v * Math.exp(-dd / 9) * 1.6)); } }
      const W = cuts + 1; for (let j = 0; j + 1 < S.length; j++) for (let u = 0; u < cuts; u++) { const k = base2 + j * W + u; idx.push(k, k + W, k + 1, k + 1, k + W, k + W + 1); }
    };
    // wound so each strip faces into the tube: up the left bench, over and down the right (drawn from right to left along the floor)
    const sec: [[number, number], [number, number], number[]][] = [[[-b, -0.3], [b, -0.3], SOOT], [[b, -0.3], [b, 0.95], LINING], [[b, 0.95], [h, 0.95], LINING], [[h, 0.95], [h, 5.1], LINING], [[h, 5.1], [h - 1.4, 6.2], LINING], [[h - 1.4, 6.2], [1.4 - h, 6.2], SOOT], [[1.4 - h, 6.2], [-h, 5.1], LINING], [[-h, 5.1], [-h, 0.95], LINING], [[-h, 0.95], [-b, 0.95], LINING], [[-b, 0.95], [-b, -0.3], LINING]];
    for (const [a, c, k] of sec) strip(a, c, k);
    for (const t of L) for (const r of [-0.7175, 0.7175]) { strip([t + r - 0.36, -0.3], [t + r - 0.32, -0.14], PLINTH); strip([t + r - 0.32, -0.14], [t + r + 0.32, -0.14], PLINTH); strip([t + r + 0.32, -0.14], [t + r + 0.36, -0.3], PLINTH); }
    for (const sd of [-1, 1]) for (const y of [2.1, 2.3, 2.5]) { const x = sd * h; if (sd > 0) { strip([x - 0.09, y], [x - 0.09, y + 0.08], CABLE); strip([x, y], [x - 0.09, y], CABLE); } else { strip([x + 0.09, y + 0.08], [x + 0.09, y], CABLE); strip([x + 0.09, y], [x, y], CABLE); } }
    for (let k = Math.ceil(s0 / TUBE_LAMP_EVERY); k * TUBE_LAMP_EVERY < s1; k++) if (lit(k)) {
      const sd = k & 1 ? 1 : -1, v = lampPos.length / 3; for (const dz of [-0.35, 0.35]) for (const [x, y] of [[h - 0.02, 3.86], [h - 0.17, 3.8], [h - 0.17, 3.62], [h - 0.02, 3.56]]) { const q = onTrack(P, 0, sd * x, y, k * TUBE_LAMP_EVERY + dz); lampPos.push(q.x, q.y, q.z); }
      for (let e = 0; e < 3; e++) lampIdx.push(v + e, v + e + 4, v + e + 1, v + e + 1, v + e + 4, v + e + 5); lampIdx.push(v, v + 1, v + 2, v, v + 2, v + 3, v + 4, v + 6, v + 5, v + 4, v + 7, v + 6);
    }
  }
  if (!idx.length) return group;
  const g = new THREE.BufferGeometry(), f = (a: string, d: number[], s: number): void => { g.setAttribute(a, new THREE.Float32BufferAttribute(d, s)); };
  f('position', pos, 3); f('uv', uvs, 2); g.setIndex(idx);
  let mat: THREE.Material;
  if (tunnelRenderCfg.node) { f('aLit', col, 3); f('aDay', day, 3); const m = new GPU.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), q = tex(mats.map, uv()).rgb, q2 = tex(mats.map, uv().mul(0.31)).rgb; m.colorNode = (attribute('aLit', 'vec3') as any).add((attribute('aDay', 'vec3') as any).mul(tunnelDaylight)).mul(q.mul(q2).mul(5)); m.fog = false; mat = m as unknown as THREE.Material; }
  else { f('color', col.map((v, i) => v * 1.6 + day[i] * 0.6), 3); mat = new THREE.MeshBasicMaterial({ vertexColors: true, map: mats.map, side: THREE.DoubleSide, fog: false }); }
  const tube = new THREE.Mesh(g, mat); tube.name = 'metro-tube'; group.add(tube);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lampPos, 3)); lg.setIndex(lampIdx); const lm = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.7, 4.1), side: THREE.DoubleSide, fog: false })); lm.name = 'metro-tube-lamps'; group.add(lm);
  return group;
}
