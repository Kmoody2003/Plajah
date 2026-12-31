// The street underfoot: broom-finished sidewalk slabs, granite curb and worn asphalt, 1 to 2 mm a pixel (tools/subway/surfaces.py walk kerb street).
// The painted streets (worldTsl.ts), the raised sidewalks and curbs downtown (region.ts) and in the towns (townStreets.ts) all read them from here, so
// they match where they meet. Colour in <name>_a; normal x, y and roughness in <name>_n.
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { attribute, abs, cameraPosition, cameraViewMatrix, clamp, dFdx, dFdy, dot, float, floor, fract, mix, normalWorldGeometry, normalize, positionWorld, select, sign, sin, smoothstep, texture, vec2, vec3, vec4 } from 'three/tsl';
import { frameUniform as uniform } from '../../../../playkit/render/frameUniform';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DIR = '/games/apex/tex/street/';
export type GroundName = 'walk' | 'kerb' | 'street';
/** metres one turn of each picture covers */
export const GROUND_M: Record<GroundName, number> = { walk: 3.4, kerb: 1.2, street: 3 };
const pics = new Map<string, THREE.Texture>();
export function groundTex(name: GroundName, part: 'a' | 'n'): THREE.Texture {
  const f = `${name}_${part}`; let t = pics.get(f); if (t) return t;
  t = new THREE.TextureLoader().load(DIR + f + '.webp', undefined, undefined, () => console.warn('[ground] missing picture', f));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = part === 'a' ? THREE.SRGBColorSpace : THREE.NoColorSpace; pics.set(f, t); return t;
}
/** how wet the ground is, 0..1 (region.ts, with the terrain's own) */
export const groundWet = uniform(0);

const hash = (p: any): any => { const q: any = fract(p.mul(vec2(123.34, 456.21))), r: any = q.add(dot(q, q.add(45.32))); return fract(r.x.mul(r.y)); };
const noise = (p: any): any => { const i = floor(p), f: any = fract(p), u: any = f.mul(f).mul(float(3).sub(f.mul(2))); return mix(mix(hash(i), hash(i.add(vec2(1, 0))), u.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), u.x), u.y); };

/** trodden chewing gum: flat dark spots 2 to 6 cm across, thick in some places and none in others; gone before a spot is a pixel wide */
const gum = (p: any): any => { const q: any = p.div(0.42), c: any = floor(q), h: any = hash(c.add(5.7)), at = vec2(hash(c.add(1.3)), hash(c.add(9.1))).mul(0.6).add(0.2), r = h.mul(0.05).add(0.035), d: any = fract(q).sub(at).length();
  const px: any = dFdx(q).length().max(dFdy(q).length()); return float(1).sub(float(1).sub(smoothstep(r.sub(0.012).sub(px), r.add(px), d)).mul(smoothstep(0.52, 0.62, hash(c.add(21.3)).mul(0.55).add(noise(p.div(6.1)).mul(0.5)))).mul(float(1).sub(smoothstep(0.06, 0.16, px))).mul(0.42)); };
export interface GroundSample { col: any; rough: any; /** normal in the ground's plane: x along the first axis, y along the second */ n: any }
/** sidewalk at p (metres): the 1.7 m joint grid stays put, but each slab is one of the picture's four, picked at random, so nothing repeats down the street */
export function walkSample(p: any): GroundSample {
  const slab = floor(p.div(1.7)), h = hash(slab.add(3.7)), h2 = hash(slab.add(11.3)), uv0 = p.div(GROUND_M.walk), uv = uv0.add(vec2(floor(h.mul(2)), floor(h2.mul(2))).mul(0.5)), gx = dFdx(uv0), gy = dFdy(uv0);
  const a: any = (texture(groundTex('walk', 'a'), uv) as any).grad(gx, gy).rgb, nr: any = (texture(groundTex('walk', 'n'), uv) as any).grad(gx, gy);
  // a slab here and there was poured another year; soot and foot traffic in broad soft patches
  const year = float(0.66).add(hash(slab.add(27.1)).mul(0.20)).sub(smoothstep(0.93, 0.95, h).mul(0.12)), soil = float(1).sub(smoothstep(0.30, 0.90, noise(p.div(5.3)).mul(0.6).add(noise(p.div(1.9)).mul(0.4))).mul(0.36)).mul(gum(p));
  return { col: a.mul(year).mul(soil).mul(mix(vec3(1.0, 0.985, 0.955), vec3(0.985, 1.0, 1.01), h2)), rough: nr.z, n: nr.xy.mul(2).sub(1) };
}
/** asphalt at p: wheel-polished and patched in broad areas, seams of old repairs in the tone */
export function streetSample(p: any): GroundSample {
  const uv = p.div(GROUND_M.street), a: any = texture(groundTex('street', 'a'), uv).rgb, nr: any = texture(groundTex('street', 'n'), uv), far: any = texture(groundTex('street', 'a'), vec2(p.y, p.x.negate()).div(23)).g;
  const broad = noise(p.div(13)).mul(0.6).add(noise(p.div(4.1)).mul(0.4));
  return { col: a.mul(float(0.88).add(broad.mul(0.30))).mul(float(0.82).add(far.mul(3.2))), rough: nr.z.sub(broad.mul(0.05)), n: nr.xy.mul(2).sub(1) };
}
/** curb stone: u runs along the stone, v up its face or across its top */
export function kerbSample(p: any): GroundSample {
  const uv = p.div(GROUND_M.kerb), a: any = texture(groundTex('kerb', 'a'), uv).rgb, nr: any = texture(groundTex('kerb', 'n'), uv);
  return { col: a.mul(float(0.88).add(hash(floor(uv).add(5.1)).mul(0.16))), rough: nr.z, n: nr.xy.mul(2).sub(1) };
}

let grassPic: THREE.Texture | null = null;
/** the terrain's own meadow picture, for the grass strips and the freeways' medians */
export function grassTex(): THREE.Texture { if (!grassPic) { grassPic = new THREE.TextureLoader().load('/games/apex/tex/web/ground_grass_meadow_1024.webp'); grassPic.wrapS = grassPic.wrapT = THREE.RepeatWrapping; grassPic.anisotropy = 8; grassPic.colorSpace = THREE.SRGBColorSpace; } return grassPic; }
/** cast concrete: the curb's fine stone grain, greyed and warmed */
const concrete = (p: any): GroundSample => { const k = kerbSample(p), l: any = dot(k.col, vec3(0.3, 0.6, 0.1)); return { col: vec3(l).mul(vec3(1.02, 0.995, 0.94)), rough: k.rough, n: k.n }; };
/**
 * Surfaces laid along a line: the mesh carries aG (metres or slabs along and across it, and what the vertex is made of) and aDir (which way the line runs).
 *   'city'     cityCurbs.ts: 0 slab, 1 curb and gutter, 2 tactile panel, 3 grass
 *   'freeway'  trench.ts: 0 lanes (across from the centre line, half the width in aHalf), 1 shoulder, 3 grass
 */
function lineMaterial(kind: 'city' | 'freeway', side: THREE.Side): THREE.Material {
  const m = new GPU.MeshStandardNodeMaterial({ side, metalness: 0 }), wp: any = positionWorld, g0: any = normalWorldGeometry, camD = wp.sub(cameraPosition).length(), up = abs(g0.y).greaterThan(0.6);
  const ng: any = (select as any)(up, g0.mul(sign(g0.y)), g0.mul(sign(dot(g0, cameraPosition.sub(wp))))), aG: any = attribute('aG', 'vec3'), dir: any = normalize(attribute('aDir', 'vec2') as any), p: any = aG.xy, id: any = floor(aG.z.add(0.5));
  const is = (k: number): any => float(1).sub(smoothstep(0.2, 0.4, abs(id.sub(k)) as any) as any);
  const gs: any = texture(grassTex(), wp.xz.div(5.6)).rgb, gl: any = vec3(dot(gs, vec3(0.3, 0.6, 0.1))), grass = mix(gl, gs, 0.78).mul(vec3(0.78, 0.76, 0.66)).mul(float(0.84).add(noise(wp.xz.div(1.9)).mul(0.32)));
  let col: any, rough: any, n: any;
  if (kind === 'city') {
    const W = walkSample(p), C = concrete(p), gutterJoint = float(1).sub(smoothstep(0.006, 0.016, abs(fract(p.x.div(3.05)).sub(0.5)).mul(3.05))), k1 = is(1), k2 = is(2), k3 = is(3);
    // truncated domes on a 60 mm grid, brick red
    const c: any = fract(p.div(0.06)).sub(0.5), r: any = c.length(), dome = float(1).sub(smoothstep(0.16, 0.30, r)), slope = smoothstep(0.14, 0.2, r).mul(float(1).sub(smoothstep(0.26, 0.32, r))), near = float(1).sub(smoothstep(8, 26, camD));
    col = mix(W.col, C.col.mul(0.98).mul(float(1).sub(gutterJoint.mul(0.45))), k1); col = mix(col, vec3(0.30, 0.072, 0.048).mul(float(0.82).add(dome.mul(near).mul(0.3))).mul(float(0.8).add(noise(p.div(0.3)).mul(0.35))), k2); col = mix(col, grass.div(0.80), k3);
    rough = mix(mix(W.rough, C.rough, k1), float(0.78), k2.max(k3)); n = mix(mix(W.n, C.n, k1), c.div(r.max(0.05)).mul(slope).mul(near).mul(0.8), k2).mul(float(1).sub(k3));
  } else {
    // Detroit's freeways are concrete: 4.6 m panels, tined across, a darker band where the tyres and the oil go, and a replaced panel here and there
    const across: any = p.y, lane = float(3.66), l: any = across.div(lane).add(0.5), li: any = floor(l), lx: any = fract(l).sub(0.5).mul(lane), panel: any = vec2(floor(p.x.div(4.6)), li), h: any = hash(panel.add(2.3)), h2: any = hash(panel.add(17.9));
    const C = concrete(p.mul(0.9)), S = streetSample(wp.xz), jx: any = abs(fract(p.x.div(4.6)).sub(0.5)).mul(4.6), jy: any = abs(abs(lx).sub(lane.div(2))), fine = float(1).sub(smoothstep(40, 160, camD));
    const joint = float(1).sub(smoothstep(0.008, 0.022, jx.min(jy.add(is(0).oneMinus())))).mul(fine), seal = float(1).sub(smoothstep(0.03, 0.05, abs(jx.sub(noise(p.div(0.35)).mul(0.03))))).mul(smoothstep(0.55, 0.6, h2)).mul(fine);
    const tyre = float(1).sub(smoothstep(0.18, 0.55, abs(abs(lx).sub(0.88)))), oil = float(1).sub(smoothstep(0.1, 0.5, abs(lx))), soot = noise(p.div(vec2(21, 1.4))).mul(0.6).add(noise(p.div(vec2(5, 0.7))).mul(0.4));
    const tine: any = sin(p.x.mul(165)).mul(float(1).sub(smoothstep(6, 18, camD))), tone = float(0.80).add(h.mul(0.16)).add(smoothstep(0.93, 0.95, h2).mul(0.24));
    const lanes = C.col.mul(0.82).mul(tone).mul(float(1).sub(tyre.mul(0.17).mul(float(0.5).add(soot)))).mul(float(1).sub(oil.mul(0.20).mul(soot))).mul(float(0.88).add(noise(p.div(9)).mul(0.2))).mul(float(1).sub(joint.mul(0.55))).mul(float(1).sub(seal.mul(0.72)));
    const k1 = is(1), k3 = is(3); col = mix(mix(lanes, S.col.mul(1.25), k1), grass.div(0.80), k3); rough = mix(mix(C.rough.sub(tyre.mul(0.08)), S.rough, k1), float(0.95), k3); n = mix(C.n.mul(0.6).add(vec2(tine.mul(0.05), 0)), S.n, k1).mul(float(1).sub(k3));
  }
  const near = float(1).sub(smoothstep(60, 220, camD)), t: any = n.mul(near).mul(1.15), nw: any = normalize((select as any)(up, ng.add(vec3(dir.x.mul(t.x).sub(dir.y.mul(t.y)), 0, dir.y.mul(t.x).add(dir.x.mul(t.y)))), ng.add(vec3(dir.x.mul(t.x), t.y, dir.y.mul(t.x)))));
  m.normalNode = normalize((cameraViewMatrix as any).mul(vec4(nw, 0)).xyz);
  const gutterWet = is(1).mul(0.38);
  const film = smoothstep(0.12, 0.88, groundWet).mul(clamp(smoothstep(0.25, 0.72, noise(wp.xz.div(2.3)).mul(0.6).add(noise(wp.xz.div(0.7)).mul(0.4))).add(gutterWet), 0, 1)).mul(select(up, float(1), float(0.55))).mul(is(3).oneMinus());
  col = col.mul(float(1).sub(groundWet.mul(0.42))); rough = mix(rough.mul(float(1).sub(groundWet.mul(0.42))), float(0.08), film as any);
  m.colorNode = vec4(col.mul(0.80), 1); m.roughnessNode = rough; m.name = 'ground-' + kind; return m as unknown as THREE.Material;
}

/** the raised sidewalks and curbs. `kind`: 'walk', 'kerb', or 'both' where the mesh carries aKerb (1 on the stone, 0 on the slab); 'city' and 'freeway': see lineMaterial */
export function groundMeshMaterial(kind: 'walk' | 'kerb' | 'both' | 'city' | 'freeway', side: THREE.Side = THREE.FrontSide): THREE.Material {
  if (kind === 'city' || kind === 'freeway') return lineMaterial(kind, side);
  const m = new GPU.MeshStandardNodeMaterial({ side, metalness: 0 }), wp: any = positionWorld, g0: any = normalWorldGeometry, camD = wp.sub(cameraPosition).length(), up = abs(g0.y).greaterThan(0.6),
    ng: any = (select as any)(up, g0.mul(sign(g0.y)), g0.mul(sign(dot(g0, cameraPosition.sub(wp)))));   // some of these strips are wound upside down: a top always faces up, a face whoever sees it
  const along = normalize(vec2(ng.z, ng.x.negate()).add(vec2(1e-4, 0))), kp = select(up, wp.xz, vec2(dot(wp.xz, along), wp.y));
  const W = kind === 'kerb' ? null : walkSample(wp.xz), K = kind === 'walk' ? null : kerbSample(kp), k: any = kind === 'both' ? smoothstep(0.4, 0.6, attribute('aKerb', 'float')) : float(kind === 'kerb' ? 1 : 0);
  const pick = (a: any, b: any): any => (W && K ? mix(a, b, k) : W ? a : b);
  let col: any = pick(W?.col, K?.col), rough: any = pick(W?.rough, K?.rough); const n: any = pick(W?.n, K?.n);
  // tyres and road splash darken the foot of the curb & drainage channel even when dry
  const foot = smoothstep(0.38, 0.92, noise(kp.div(vec2(1.7, 0.4)))).mul(0.30).mul(select(up, float(0.14), float(1))); col = col.mul(float(1).sub(foot));
  const near = float(1).sub(smoothstep(60, 220, camD)), t: any = n.mul(near).mul(1.15);
  const nw: any = normalize((select as any)(up, ng.add(vec3(t.x, 0, t.y)), ng.add(vec3((along as any).x.mul(t.x), t.y, (along as any).y.mul(t.x)))));
  m.normalNode = normalize((cameraViewMatrix as any).mul(vec4(nw, 0)).xyz);
  // rain: darker porous stone + glistening drainage film along curbs and low sidewalk spots
  const film = smoothstep(0.12, 0.88, groundWet).mul(clamp(smoothstep(0.25, 0.72, noise(wp.xz.div(2.3)).mul(0.6).add(noise(wp.xz.div(0.7)).mul(0.4))).add(k.mul(0.32)), 0, 1)).mul(select(up, float(1), float(0.55)));
  col = col.mul(float(1).sub(groundWet.mul(0.42))); rough = mix(rough.mul(float(1).sub(groundWet.mul(0.42))), float(0.08), film);
  m.colorNode = vec4(col.mul(0.80), 1); m.roughnessNode = rough; m.name = 'ground-' + kind; return m as unknown as THREE.Material;
}
