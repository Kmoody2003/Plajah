// Night lighting designs for buildings: what is lit, from where, in which colour, computed on the facade per building (Apex's Lumina).
//
// Each building has a row in a small table: its lighting design (one of thirteen principles), its two colours, where it stands and how tall it is, and the
// tint of its own walls and glass. A vertex carries only the building's number, so a whole block still merges into one mesh per material.
//
//   wash   light falling on the wall: it takes the wall's own colour, and falls off with distance from the fixture like real light
//   line   the fixture itself, or a lit surface: its own colour whatever the wall is
import * as THREE from 'three/webgpu';
import { Fn, If, abs, attribute, clamp, dot, exp, float, floor, fract, ivec2, max, min, mix, mod, normalWorldGeometry, positionWorld, sin, smoothstep, step, textureLoad, varying, vec2, vec3, cameraPosition } from 'three/tsl';
import { frameUniform as uniform } from '../render/frameUniform';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface LitBuilding {
  x: number; z: number; y: number; h: number; rotY: number; w: number; d: number; floorH: number;
  /** principle 0..12, colours as sRGB bytes, a random phase 0..1, strength */
  p: number; a: number[]; b: number[]; ph: number; k: number;
  /** linear RGB multipliers for its painted walls, and the body colour of its glass */
  wall: number[]; glass: number[];
}
export interface DesignedLight {
  time: { value: number };
  /** the building under this fragment */
  rows: () => { base: N; hash: N; hash2: N; wall: N; glass: N; floorH: N };
  /** vec3(wash, line, colour mix a..b) and the two colours, and how many of its rooms are lit */
  light: () => { wash: N; line: N; rooms: N };
  /** the short lighting as GLSL, for materials of three's WebGLRenderer (only with `simple`): see PJ_DESIGNED in photorealArchMaterials.ts */
  glsl: { table: THREE.DataTexture; vertexHead: string; vertexMain: string; fragmentHead: string };
}

const GLSL = {
  vertexHead: `attribute float pjBld;
uniform highp sampler2D uPjLight;
varying vec4 vPjL0; varying vec4 vPjL1; varying vec4 vPjL2; varying vec4 vPjL4; varying vec4 vPjL5;`,
  vertexMain: `{ int b = int(pjBld + 0.5);
  vPjL0 = texelFetch(uPjLight, ivec2(b, 0), 0); vPjL1 = texelFetch(uPjLight, ivec2(b, 1), 0); vPjL2 = texelFetch(uPjLight, ivec2(b, 2), 0);
  vPjL4 = texelFetch(uPjLight, ivec2(b, 4), 0); vPjL5 = texelFetch(uPjLight, ivec2(b, 5), 0); }`,
  // the same sums as plain() below: foot, crown and body light in the building's two colours
  fragmentHead: `varying vec4 vPjL0; varying vec4 vPjL1; varying vec4 vPjL2; varying vec4 vPjL4; varying vec4 vPjL5;
vec3 pjDesignedWash(float y, vec3 n) {
  float hN = clamp(y / vPjL2.w, 0.0, 1.0), wall = 1.0 - smoothstep(0.5, 0.8, abs(n.y));
  return mix(vPjL0.rgb, vPjL1.rgb, hN) * vPjL1.w * (exp(-max(y, 0.0) / 6.0) * vPjL0.w + smoothstep(0.8, 1.0, hN) * vPjL4.w + vPjL5.w * 0.45) * wall * 0.75;
}`,
};

const lin = (v: number): number => ((v / 255) ** 2.2);

/** the table and the shader pieces that read it. Vertices carry `pjBld`, the building's row */
/** `simple`: for a WebGL backend, whose shader compiler blocks the page for minutes on the full set: each principle becomes a mix of foot, crown and body light */
export function createDesignedLight(buildings: LitBuilding[], simple = false): DesignedLight {
  const W = Math.max(1, buildings.length), D = new Float32Array(W * 6 * 4), set = (i: number, r: number, v: number[]) => D.set(v, (r * W + i) * 4);
  buildings.forEach((b, i) => {
    set(i, 0, [...b.a.map(lin), b.p]); set(i, 1, [...b.b.map(lin), b.k]); set(i, 2, [b.x, b.z, b.y, b.h]); set(i, 3, [Math.cos(b.rotY), Math.sin(b.rotY), b.w, b.d]);
    set(i, 4, [...b.wall, b.floorH]); set(i, 5, [...b.glass, b.ph]);
  });
  const tex = new THREE.DataTexture(D, W, 6, THREE.RGBAFormat, THREE.FloatType); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
  const time = uniform(0);
  const row = (r: number): N => varying((textureLoad as N)(tex, ivec2((attribute('pjBld', 'float') as N).add(0.5).toInt(), r)));
  const rows = () => {
    const r2 = row(2), r4 = row(4), r5 = row(5);
    return { base: r2.z, hash: simple ? fract(r2.x.mul(0.137).add(r2.y.mul(0.071))) : r5.w, hash2: fract((simple ? r2.x.mul(0.0931) : r5.w.mul(17.37)).add(0.21)), wall: r4.xyz, glass: r5.xyz, floorH: r4.w };
  };
  // foot, crown, body, and how many rooms stay lit, for each principle
  const MIX = [[0, 1.4, 0, 0.6], [0.8, 0.5, 0.35, 0.75], [1.6, 0.2, 0, 0.85], [0.6, 0.3, 0.3, 0.7], [0.2, 0.5, 0.35, 0.8], [0, 0.8, 0.8, 0.3], [0.2, 0.2, 0.15, 0.35], [0.3, 0.2, 0.45, 0.9], [1.5, 0.7, 0, 0.85], [0.1, 1, 0.1, 0.7], [0.1, 1.2, 0.2, 0.3], [0.2, 0.3, 0.6, 0.8], [1, 0.8, 0.9, 0.6]];
  if (simple) buildings.forEach((b, i) => { D[i * 4 + 3] = MIX[b.p][0]; D[(4 * W + i) * 4 + 3] = MIX[b.p][1]; D[(5 * W + i) * 4 + 3] = MIX[b.p][2]; });
  const plain = () => {
    const r0 = row(0), r1 = row(1), r2 = row(2), r4 = row(4), r5 = row(5), y: N = positionWorld.y.sub(r2.z), hN: N = y.div(r2.w).clamp(0, 1), wall: N = float(1).sub(smoothstep(0.5, 0.8, abs(normalWorldGeometry.y)));
    const w: N = exp(max(y, 0.0).div(6.0).negate()).mul(r0.w).add(smoothstep(0.8, 1.0, hN).mul(r4.w)).add(r5.w.mul(0.45)).mul(wall).mul(0.75), col: N = mix(r0.xyz, r1.xyz, hN).mul(r1.w);
    return { wash: col.mul(w), line: col.mul(w).mul(0.08), rooms: float(0.7) as N };
  };
  const light = () => {
    if (simple) return plain();
    const r0 = row(0), r1 = row(1), r2 = row(2), r3 = row(3), r4 = row(4), r5 = row(5);
    const out: N = (Fn as N)(() => {
      const p: N = positionWorld, Nr: N = normalWorldGeometry, H: N = r2.w, y: N = p.y.sub(r2.z), hN: N = y.div(H).clamp(0, 1), ph: N = r5.w, fh: N = r4.w, id: N = r0.w;
      // the building's own axes: s runs along the wall, `half` is half that wall
      const rel: N = p.xz.sub(r2.xy), lx: N = rel.x.mul(r3.x).sub(rel.y.mul(r3.y)), lz: N = rel.x.mul(r3.y).add(rel.y.mul(r3.x));
      const nx: N = Nr.x.mul(r3.x).sub(Nr.z.mul(r3.y)), nz: N = Nr.x.mul(r3.y).add(Nr.z.mul(r3.x)), side: N = step(abs(nz), abs(nx));
      const s: N = mix(lx, lz, side), half: N = mix(r3.z, r3.w, side).mul(0.5), edge: N = max(half.sub(abs(s)), 0.0);
      const dist: N = p.sub(cameraPosition).length(), px: N = dist.mul(0.0011).max(0.02);                     // about a pixel, in metres on the wall
      const wash: N = float(0).toVar(), line: N = float(0).toVar(), m: N = float(0).toVar(), rooms: N = float(1).toVar();
      /** a thin lit line of half width w at distance d, kept as bright from afar as it is wide */
      const thin = (d: N, w: number): N => { const ww = max(float(w), px); return float(1).sub(smoothstep(ww.mul(0.7), ww.mul(1.3), d)).mul(float(w).div(ww)); };
      /** a row of spotlights `gap` apart whose beams start at t = 0 and widen with t; both neighbours count, so the scallops join */
      const spots = (t: N, gap: N, reach: N): N => {
        const u = abs(fract(s.div(gap)).sub(0.5)).mul(gap), sg = float(0.34).add(max(t, 0.0).mul(0.2)), g = (d: N) => exp(d.div(sg).pow(2).negate());
        const near = g(u).add(g(gap.sub(u))).mul(float(0.7).div(sg.add(0.36))), far = smoothstep(120.0, 320.0, dist);
        return mix(near, float(0.62), far).mul(exp(t.div(reach).negate())).mul(smoothstep(0.0, 0.7, t)).mul(step(0.0, t));
      };
      (If as N)(id.lessThan(0.5), () => {                                          // crown lantern: the shaft stays dark and the top glows
        const c = hN.sub(0.86).div(0.14); wash.assign(smoothstep(-0.12, 0.04, c).mul(float(1.5).sub(c.clamp(0, 1).mul(0.8)))); line.assign(smoothstep(0.0, 0.05, c).mul(0.34)); m.assign(c.clamp(0, 1)); rooms.assign(0.6);
      }).ElseIf(id.lessThan(1.5), () => {                                          // uplights on every setback, grazing the stone above
        const T = clamp(H.mul(0.27), 11.0, 44.0); wash.assign(spots(mod(y.sub(1.0), T), ph.mul(2.2).add(3.0), T.mul(0.34)).mul(2.1)); m.assign(hN); rooms.assign(0.75);
      }).ElseIf(id.lessThan(2.5), () => {                                          // the base: a glowing colonnade, and only the eaves above it
        wash.assign(spots(float(6.4).sub(y), float(4.2), float(6.0)).mul(2.6).add(thin(abs(H.sub(0.7).sub(y)), 0.5).mul(0.9)).add(exp(abs(H.sub(0.7).sub(y)).negate()).mul(0.3))); m.assign(smoothstep(0.0, 6.0, y)); rooms.assign(0.85);
      }).ElseIf(id.lessThan(3.5), () => {                                          // vertical fins grazed from below, in three lifts
        const T = H.div(3.0), t = mod(y, T), f = thin(abs(fract(s.div(3.2)).sub(0.5)).mul(3.2), 0.24), g = exp(t.div(T.mul(0.42)).negate()); line.assign(f.mul(g).mul(1.5)); wash.assign(g.mul(0.22)); m.assign(t.div(T)); rooms.assign(0.7);
      }).ElseIf(id.lessThan(4.5), () => {                                          // contour lines round every fourth floor
        const T = fh.mul(4.0), d = abs(mod(y, T).sub(T.mul(0.5))); line.assign(thin(d, 0.14).mul(2.4)); wash.assign(exp(d.div(1.3).negate()).mul(0.55)); m.assign(hN); rooms.assign(0.8);
      }).ElseIf(id.lessThan(5.5), () => {                                          // media facade: a field of small points a slow picture moves through
        const q = vec2(s.div(1.6), y.div(fh)), c = floor(q), f = fract(q).sub(0.5).mul(vec2(1.6, fh)), far = smoothstep(90.0, 240.0, dist), t = time as N;
        const n = sin(c.x.mul(0.19).add(t.mul(0.28)).add(ph.mul(6.3))).add(sin(c.y.mul(0.23).sub(t.mul(0.2)).add(sin(c.x.mul(0.07).add(t.mul(0.11))).mul(2.0)))).mul(0.5);
        line.assign(mix(float(1).sub(smoothstep(0.1, 0.24, f.length())).mul(3.4), float(0.17), far).mul(smoothstep(-0.35, 0.75, n)).mul(smoothstep(0.07, 0.12, hN))); m.assign(sin(c.y.mul(0.06).add(c.x.mul(0.05)).add(t.mul(0.12))).mul(0.5).add(0.5)); rooms.assign(0.3);
      }).ElseIf(id.lessThan(6.5), () => {                                          // a dark body split by one glowing atrium
        const d = abs(s.div(half).sub(ph.sub(0.5).mul(0.8))).sub(0.085), on = float(1).sub(side), slab = float(1).sub(thin(abs(fract(y.div(fh)).sub(0.5)).mul(fh), 0.2).mul(0.6));
        line.assign(float(1).sub(smoothstep(0.0, 0.015, d)).mul(on).mul(hN.mul(0.5).add(0.5)).mul(slab).mul(0.95)); wash.assign(exp(max(d, 0.0).mul(half).div(2.4).negate()).mul(on).mul(0.5)); m.assign(hN); rooms.assign(0.35);
      }).ElseIf(id.lessThan(7.5), () => {                                          // soft light under each balcony slab
        const g = y.sub(4.4), t = fh.sub(mod(g, fh)), bay = step(0.42, fract(sin(floor(s.div(3.2)).mul(12.99).add(floor(g.div(fh)).mul(78.2)).add(ph.mul(37.0))).mul(43758.5)));
        wash.assign(exp(t.div(0.95).negate()).mul(mix(bay, float(0.58), smoothstep(140.0, 300.0, dist))).mul(step(0.0, g)).mul(1.9)); m.assign(ph); rooms.assign(0.9);
      }).ElseIf(id.lessThan(8.5), () => {                                          // gardens lit at the foot and on the roof, the building in their glow
        const lob = sin(s.mul(0.9).add(ph.mul(20.0))).mul(sin(s.mul(0.37).add(1.7))).mul(0.5).add(0.5); wash.assign(exp(max(y, 0.0).div(4.2).negate()).mul(lob.mul(1.3).add(0.35)).add(exp(max(H.sub(y), 0.0).div(2.6).negate()).mul(0.7))); m.assign(lob.oneMinus()); rooms.assign(0.85);
      }).ElseIf(id.lessThan(9.5), () => {                                          // one thin line up each corner, to a red marker
        line.assign(thin(edge, 0.2).mul(2.0).mul(smoothstep(0.0, 0.12, hN))); wash.assign(exp(edge.div(1.4).negate()).mul(0.3)); m.assign(smoothstep(0.97, 0.985, hN)); rooms.assign(0.7);
      }).ElseIf(id.lessThan(10.5), () => {                                         // light behind the edges: the building as a silhouette
        const g = exp(edge.div(2.6).negate()).mul(hN.mul(0.7).add(0.3)); wash.assign(g.mul(1.3).add(smoothstep(0.9, 1.0, hN).mul(0.9))); line.assign(g.mul(g).mul(0.32)); m.assign(hN); rooms.assign(0.3);
      }).ElseIf(id.lessThan(11.5), () => {                                         // one cool flood from far off, like the moon
        const a = ph.mul(6.283), L = vec3(sin(a).mul(0.86), 0.5, sin(a.add(1.571)).mul(0.86)); wash.assign(max(dot(Nr, L), 0.0).mul(hN.mul(0.5).add(0.45)).mul(0.95)); m.assign(hN); rooms.assign(0.8);
      }).Else(() => {                                                              // a dusk gradient washed from the ground to the roof
        wash.assign(float(1.15).sub(hN.mul(0.35))); line.assign(0.07); m.assign(smoothstep(0.1, 0.9, hN)); rooms.assign(0.6);
      });
      // roofs and terraces take none of it, only walls
      const wall: N = float(1).sub(smoothstep(0.5, 0.8, abs(Nr.y)));
      return (vec3 as N)(wash.mul(wall), line.mul(wall), m.add(floor(rooms.mul(100.0)).mul(2.0)));          // rooms packed above the mix, which stays 0..1
    })();
    const v: N = out.toVar(), rooms: N = floor(v.z.div(2.0)), m: N = v.z.sub(rooms.mul(2.0)).clamp(0, 1), col: N = mix(r0.xyz, r1.xyz, m).mul(r1.w);
    return { wash: col.mul(v.x), line: col.mul(v.y), rooms: min(rooms.div(100.0), 1.0) };
  };
  return { time: time as unknown as { value: number }, rows, light, glsl: { table: tex, ...GLSL } };
}
