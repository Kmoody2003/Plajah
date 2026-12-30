// What a tested part and a tested building look like. Positions and colours come from services/solid; this only draws them.
import * as THREE from 'three/webgpu';
import { box, grain, mesh, metres, std, surfaces, type Rig } from '../build/sims/rigs';
import type { MaterialId } from '../../playkit/materials/texgen';
import type { Stuff } from '../../services/solid/part';

const AMBER = new THREE.Color('#f0a81e'), RED = new THREE.Color('#d3221a'), tmp = new THREE.Color();
const shade = (rest: THREE.Color, u: number) => (u < 0.5 ? tmp.lerpColors(rest, AMBER, Math.max(0, u) * 2) : tmp.lerpColors(AMBER, RED, Math.min(1, u * 2 - 1)));

export interface PartRig extends Rig { /** drawn units for one mm */ k: number; colour(held: Set<number>, pushed: number, over?: number): void; bend(move: Float32Array, use: Float32Array, big: number, held: Set<number>): void; arrow(at: number[] | null, dir: number[], out: boolean): void; stuff(s: Stuff): void }
/** `points` are loose triangles in mm, z up. `faceOf` names the face of each triangle. */
export function partRig(points: Float32Array, faceOf: Int32Array, lift: boolean, s0: Stuff): PartRig {
  const n = points.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < points.length; i++) { lo[i % 3] = Math.min(lo[i % 3], points[i]); hi[i % 3] = Math.max(hi[i % 3], points[i]); }
  const k = 3 / Math.max(...hi.map((v, d) => v - lo[d])), mx = (lo[0] + hi[0]) / 2, my = (lo[1] + hi[1]) / 2, up = lift ? 0.7 : 0.002, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), put = (x: number, y: number, z: number, o: number) => { pos[o] = (x - mx) * k; pos[o + 1] = (z - lo[2]) * k + up; pos[o + 2] = -(y - my) * k; };
  for (let i = 0; i < n; i++) put(points[i * 3], points[i * 3 + 1], points[i * 3 + 2], i * 3);
  // Round faces shade smoothly; edges between faces stay sharp.
  const sum = new Map<string, number[]>(), key = (i: number) => `${faceOf[(i / 3) | 0]},${Math.round(points[i * 3] * 1e3)},${Math.round(points[i * 3 + 1] * 1e3)},${Math.round(points[i * 3 + 2] * 1e3)}`, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), keys: number[][] = [];
  for (let t = 0; t < n; t += 3) { a.fromArray(pos, t * 3); b.fromArray(pos, t * 3 + 3).sub(a); c.fromArray(pos, t * 3 + 6).sub(a); b.cross(c); for (let q = 0; q < 3; q++) { const w = key(t + q); let v = sum.get(w); if (!v) sum.set(w, v = [0, 0, 0]); v[0] += b.x; v[1] += b.y; v[2] += b.z; keys.push(v); } }
  keys.forEach((v, i) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; nor[i * 3] = v[0] / l; nor[i * 3 + 1] = v[1] / l; nor[i * 3 + 2] = v[2] / l; });
  const g = new THREE.BufferGeometry(), rest = pos.slice(), col = new Float32Array(n * 3).fill(1); g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage)); g.computeBoundingSphere(); g.boundingSphere!.radius *= 1.6;
  const mat = std({ vertexColors: true, side: THREE.DoubleSide }), body = mesh(g, mat), base = new THREE.Color(), HELD = new THREE.Color('#2b7de0'), PUSH = new THREE.Color('#e0218a'), fixed = new THREE.Group(), moving = new THREE.Group(), s = surfaces(); body.frustumCulled = false; moving.add(body);
  fixed.add(mesh(metres(box(60, 0.2, 60, 0, -0.1, 0), 2.4), s.make('concrete', { color: '#8f8b94' }), undefined, false));
  const hand = new THREE.Group(), pink = std({ color: '#e0218a', roughness: 0.4, emissive: '#e0218a', emissiveIntensity: 0.35 }), shaft = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 20).translate(0, -0.58, 0), pink), tip = mesh(new THREE.ConeGeometry(0.1, 0.28, 24).translate(0, -0.14, 0), pink); hand.add(shaft, tip); hand.traverse(o => { o.userData.through = true; }); hand.visible = false; moving.add(hand);
  const H = (hi[2] - lo[2]) * k, colours = () => { g.getAttribute('color').needsUpdate = true; };
  const stuff = (x: Stuff) => { base.set(x.color); mat.metalness = x.metal; mat.roughness = x.rough; }; stuff(s0);
  return {
    fixed, moving, outdoors: false, reach: 5, k, ready: Promise.all(s.jobs), view: { at: [0, up + H * 0.45, 0], dist: 7.2, yaw: 0.7, pitch: 0.42, min: 2.4, max: 16 }, draw() { /* moved by bend */ }, stuff,
    colour(held, pushed, over = -1) { for (let i = 0; i < n; i++) { const f = faceOf[(i / 3) | 0]; tmp.copy(held.has(f) ? HELD : f === pushed ? PUSH : base); if (f === over) tmp.lerp(new THREE.Color('#fff'), 0.3); tmp.toArray(col, i * 3); } pos.set(rest); g.getAttribute('position').needsUpdate = true; colours(); },
    bend(move, use, big, held) { const m = 1000 * k * big; for (let i = 0; i < n; i++) { const o = i * 3; pos[o] = rest[o] + move[o] * m; pos[o + 1] = Math.max(0.001, rest[o + 1] + move[o + 2] * m); pos[o + 2] = rest[o + 2] - move[o + 1] * m; shade(base, use[i]); if (use[i] < 0.12 && held.has(faceOf[(i / 3) | 0])) tmp.lerp(HELD, 0.6); tmp.toArray(col, o); } g.getAttribute('position').needsUpdate = true; colours(); },
    arrow(at, dir, out) { hand.visible = !!at; if (!at) return; const d = new THREE.Vector3(dir[0], dir[2], -dir[1]).normalize(); hand.position.set((at[0] - mx) * k, (at[2] - lo[2]) * k + up, -(at[1] - my) * k).addScaledVector(d, out ? 0.92 : -0.02); hand.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); },
  };
}

export interface BuildingShape { nodes: Float32Array; tris: Int32Array; part: Uint8Array; openings: Array<{ door: boolean; at: number[]; half: number[]; turn: number }>; height: number; size: [number, number]; look: string; big: number; hz: number; rest: number; slanted: number; boxes: number; cover: number; fast: boolean }
export interface BuildingRig extends Rig { show(move: Float32Array, use: Float32Array | null): void }
export function buildingRig(b: BuildingShape): BuildingRig {
  const n = b.tris.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3).fill(1), nor = new Float32Array(n * 3), N = b.nodes, s = surfaces(), fixed = new THREE.Group(), moving = new THREE.Group(), reach = Math.max(...b.size, b.height), groups: THREE.Mesh[] = [];
  for (let i = 0; i < n; i++) { const o = b.tris[i] * 3; pos[i * 3] = N[o]; pos[i * 3 + 1] = N[o + 2]; pos[i * 3 + 2] = -N[o + 1]; }
  const u = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3(); for (let i = 0; i < n; i += 3) { u.fromArray(pos, i * 3); v.fromArray(pos, i * 3 + 3).sub(u); w.fromArray(pos, i * 3 + 6).sub(u); v.cross(w).normalize(); for (let q = 0; q < 3; q++) v.toArray(nor, (i + q) * 3); }
  const rest = pos.slice(), WHITE = new THREE.Color('#ffffff'); // walls and floors are two meshes, each with its own surface
  const sets = [0, 1].map(p => { const at: number[] = []; for (let t = 0; t < n / 3; t++) if (b.part[t] === p) at.push(t * 3, t * 3 + 1, t * 3 + 2); if (!at.length) return null; const g = new THREE.BufferGeometry(), P = new Float32Array(at.length * 3), Q = new Float32Array(at.length * 3), K = new Float32Array(at.length * 3).fill(1); at.forEach((i, j) => { P.set(pos.subarray(i * 3, i * 3 + 3), j * 3); Q.set(nor.subarray(i * 3, i * 3 + 3), j * 3); });
    g.setAttribute('position', new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(Q, 3)); g.setAttribute('color', new THREE.BufferAttribute(K, 3).setUsage(THREE.DynamicDrawUsage)); metres(g, 2.2); const m = mesh(g, s.make((p ? 'wood_paint' : b.look) as MaterialId, { vertexColors: true })); m.frustumCulled = false; groups.push(m); moving.add(m); return { at, g, P, K }; });
  fixed.add(mesh(metres(box(reach * 26, 0.4, reach * 26, 0, -0.26, 0), 5), std({ map: grain(), color: '#93a566', roughness: 1 }), undefined, false), mesh(metres(box(b.size[0] + 3, 0.3, b.size[1] + 3, 0, -0.151, 0), 3), s.make('concrete_sidewalk', { color: '#ffffff' }), undefined, false));
  const near = (p: number[]) => { let best = 0, d = Infinity; for (let i = 0; i < N.length; i += 3) { const q = (N[i] - p[0]) ** 2 + (N[i + 1] - p[1]) ** 2 + (N[i + 2] - p[2]) ** 2; if (q < d) { d = q; best = i; } } return best; }, wood = std({ color: '#6d4526', roughness: 0.6 }), pane = std({ color: '#9fc4d6', roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.45 });
  const fills = b.openings.map(o => { const m = mesh(box(o.half[0] * 2, o.half[2] * 2, o.half[1] * 2), o.door ? wood : pane, undefined, o.door); m.position.set(o.at[0], o.at[2], -o.at[1]); moving.add(m); const top = o.at[2] + o.half[2], low = o.at[2] - o.half[2], side = o.half[0] > o.half[1] ? 0 : 1, C = Math.cos(o.turn), S = Math.sin(o.turn), c = [-1, 1].flatMap(q => [low, top].map(z => { const x = side ? 0 : q * o.half[0], y = side ? q * o.half[1] : 0; return near([o.at[0] + x * C - y * S, o.at[1] + x * S + y * C, z]); })); m.rotation.y = o.turn; return { m, at: m.position.clone(), c }; });
  return {
    fixed, moving, outdoors: true, reach: reach * 0.95, ready: Promise.all(s.jobs), view: { at: [0, b.height * 0.42, 0], dist: reach * 2.1 + 4, yaw: 0.65, pitch: 0.3, min: reach * 0.6, max: reach * 6 }, draw() { /* moved by show */ },
    show(move, use) {
      for (const x of sets) { if (!x) continue; x.at.forEach((i, j) => { const o = b.tris[i] * 3, r = i * 3, q = j * 3; x.P[q] = rest[r] + move[o] * b.big; x.P[q + 1] = rest[r + 1] + move[o + 2] * b.big; x.P[q + 2] = rest[r + 2] - move[o + 1] * b.big; if (use) shade(WHITE, use[b.tris[i]]).toArray(x.K, q); }); x.g.getAttribute('position').needsUpdate = true; if (use) x.g.getAttribute('color').needsUpdate = true; }
      for (const f of fills) { let a = 0, c = 0, d = 0; for (const o of f.c) { a += move[o]; c += move[o + 2]; d -= move[o + 1]; } const q = b.big / f.c.length; f.m.position.set(f.at.x + a * q, f.at.y + c * q, f.at.z + d * q); }
    },
  };
}
