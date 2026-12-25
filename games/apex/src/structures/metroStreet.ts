// The metro at street level: the way down to an underground station (a granite kerb round a real flight of steps, iron railings, globe lamps) and the stair and
// elevator towers of the elevated stations. Lit like anything else on the street; only the steps going down are drawn into the pavement by a shader, because
// the pavement is one unbroken sheet and cannot be opened.
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { Fn, Loop, abs, attribute, cameraPosition, clamp, exp, float, floor, fract, If, max, min, mix, normalize, positionWorld, select, smoothstep, step, uv, vec3 } from 'three/tsl';
import { tunnelDaylight, tunnelRenderCfg } from '../tunnelKit';

export interface StreetMats { green: THREE.Material; stone: THREE.Material; dark: THREE.Material; globe: THREE.Material; steel: THREE.Material; stainless: THREE.Material; glass: THREE.Material; tread: THREE.Material; bronze: THREE.Material; yellow: THREE.Material; lamp: THREE.Material }
type Add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => THREE.Mesh;
const B = (w: number, h: number, d: number): THREE.BoxGeometry => new THREE.BoxGeometry(w, h, d);
/** a bar between two points in the group's frame */
function bar(add: Add, mat: THREE.Material, a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, t: number, w = t): void {
  const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), m = add(B(w, t, d.length()), mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize());
}

/** size of the opening in the pavement, and its steps */
export const PIT = { w: 2.5, l: 6.4, rise: 0.17, run: 0.29, steps: 22 };
let pitMat: THREE.Material | null = null;
/* eslint-disable @typescript-eslint/no-explicit-any */
/** looking down into the stairwell: the eye's ray is followed to the first tread, riser or tiled wall it meets */
function pitMaterial(dark: THREE.Material): THREE.Material {
  if (!tunnelRenderCfg.node) return dark;
  if (pitMat) return pitMat;
  const m = new GPU.MeshBasicNodeMaterial();
  m.colorNode = Fn(() => {
    const yw: any = attribute('aYw', 'vec2'), w = normalize(positionWorld.sub(cameraPosition)), d: any = vec3(yw.x.mul(w.x).sub(yw.y.mul(w.z)), min(w.y, -0.004), yw.y.mul(w.x).add(yw.x.mul(w.z))).toVar();
    // x across, s along from the top step, both in metres; y down from the kerb
    const x: any = uv().x.toVar(), s: any = uv().y.toVar(), ds: any = d.z.negate().toVar(), safe = (v: any): any => select(abs(v).lessThan(1e-4), float(1e-4), v);
    const tx = select(d.x.greaterThan(0), float(PIT.w).sub(x), x.negate()).div(safe(d.x)), ends = float(PIT.l).sub(s).div(safe(ds)), open = ds.greaterThan(0).and(d.y.mul(ends).lessThan(-1.25)),   // under the beam at the foot the passage runs on, 7 m to a turn
      ts = select(ds.greaterThan(0), select(open, float(PIT.l + 7).sub(s), float(PIT.l).sub(s)), s.negate()).div(safe(ds));
    const t: any = min(max(tx, 0), max(ts, 0)).toVar(), kind: any = select(tx.lessThan(ts), float(1), float(2)).toVar();                   // 1 side wall, 2 end wall, 3 tread, 4 riser
    Loop(PIT.steps, ({ i }: any) => {
      const k = float(i), y0 = k.add(1).mul(-PIT.rise), a = k.mul(PIT.run), tt = y0.div(d.y), at = s.add(ds.mul(tt));
      If(tt.lessThan(t).and(at.greaterThanEqual(a)).and(at.lessThan(a.add(PIT.run))), () => { t.assign(tt); kind.assign(3); });
      const tr = a.sub(s).div(safe(ds)), yr = d.y.mul(tr);
      If(ds.lessThan(0).and(tr.greaterThan(0)).and(tr.lessThan(t)).and(yr.lessThan(y0.add(PIT.rise))).and(yr.greaterThan(y0)), () => { t.assign(tr); kind.assign(4); });
    });
    const tf = float(-PIT.rise * PIT.steps).div(d.y); If(tf.lessThan(t), () => { t.assign(tf); kind.assign(3); });
    const hx = x.add(d.x.mul(t)).toVar(), hy = d.y.mul(t).toVar(), hs = s.add(ds.mul(t)).toVar();
    const along = select(kind.lessThan(1.5), hs, hx), row = floor(hy.div(0.0762)), tu = fract(along.div(0.1524).add(row.mul(0.5))), tv = fract(hy.div(0.0762)), fade = exp(t.mul(-0.22));
    const joint = max(step(tu, 0.03).add(step(0.97, tu)), step(tv, 0.06).add(step(0.94, tv))).clamp(0, 1).mul(fade), shade = fract(floor(along.div(0.1524).add(row.mul(0.5))).mul(12.9898).add(row.mul(78.233)).sin().mul(437.58)).mul(0.08);
    const tile = mix(vec3(0.74, 0.72, 0.66).sub(shade), vec3(0.2, 0.19, 0.17), joint);
    const inTread = fract(hs.div(PIT.run)), tread = mix(vec3(0.27, 0.26, 0.24), vec3(0.55, 0.37, 0.04), step(0.85, inTread).mul(step(hs, PIT.l - 0.02))), riser = vec3(0.2, 0.19, 0.175);
    const albedo = select(kind.lessThan(2.5), tile, select(kind.lessThan(3.5), tread, riser));
    // daylight from the opening fades going down; the passage's own lamps take over
    const deep = hy.negate(), face = select(kind.lessThan(1.5), float(0.5), select(kind.lessThan(2.5), float(0.55), select(kind.lessThan(3.5), float(1), float(0.5))));
    const corner = select(kind.greaterThan(2.5), smoothstep(0, 0.25, min(hx, float(PIT.w).sub(hx))).mul(0.5).add(0.5), float(1));
    const E = vec3(0.78, 0.86, 1).mul(exp(deep.mul(-0.75)).mul(tunnelDaylight).mul(1.1)).add(vec3(1, 0.9, 0.74).mul(clamp(deep.sub(0.2).mul(0.16), 0.02, 0.42)).mul(select(hs.greaterThan(PIT.l), float(1.6), float(1))));
    return albedo.mul(E).mul(face).mul(corner);
  })();
  m.name = 'subway-stairwell'; return (pitMat = m as unknown as THREE.Material);
}

/** the entrance; the group stands on the highest pavement its footprint touches (`drop`: how far the lowest lies below), its steps going down towards -z. Returns the opening's own mesh (its material must not be merged) */
export function subwayEntrance(add: Add, M: StreetMats, yaw: number, drop = 0): THREE.Mesh {
  const w = PIT.w / 2, l = PIT.l / 2, c = 0.32;
  // granite kerb on three sides, a threshold at the head of the steps
  const kh = 0.36 + drop, ky = 0.30 - kh / 2; for (const s of [-1, 1]) add(B(c, kh, PIT.l + c * 2), M.stone, s * (w + c / 2), ky, 0);
  add(B(PIT.w, kh, c), M.stone, 0, ky, -l - c / 2); add(B(PIT.w, 0.16 + drop, c), M.stone, 0, -drop / 2, l + c / 2);
  if (drop > 0.12) { const n = Math.max(1, Math.round(drop / 0.17)); for (let k = 0; k < n; k++) { const d = 1.3 + k * 0.32; add(B(PIT.w + c * 2, 0.2 + drop - k * drop / n, d), M.stone, 0, 0.07 - k * drop / n - (0.2 + drop - k * drop / n) / 2, l + c + d / 2); } }   // a landing, and steps down to the pavement
  add(B(PIT.w, 0.012, 0.06), M.yellow, 0, 0.086, l + 0.05);
  const g = new THREE.PlaneGeometry(PIT.w, PIT.l); g.rotateX(-Math.PI / 2);
  const p = g.getAttribute('position'), t = g.getAttribute('uv') as THREE.BufferAttribute, yw = new Float32Array(p.count * 2);
  for (let k = 0; k < p.count; k++) { t.setXY(k, p.getX(k) + w, l - p.getZ(k)); yw[k * 2] = Math.cos(yaw); yw[k * 2 + 1] = Math.sin(yaw); } g.setAttribute('aYw', new THREE.BufferAttribute(yw, 2));
  const pit = add(g, pitMaterial(M.dark), 0, 0.07, 0); pit.userData.keep = true; pit.receiveShadow = false;
  // iron railings: posts with ball tops, three rails, pickets
  const run = (a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, n: number): void => {
    for (const y of [0.42, 1.18]) bar(add, M.green, [a[0], y, a[2]], [b[0], y, b[2]], 0.045); bar(add, M.green, [a[0], 1.27, a[2]], [b[0], 1.27, b[2]], 0.05, 0.075);
    for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[2] + (b[2] - a[2]) * k / n, big = k % 10 === 0 || k === n; add(big ? B(0.09, 1.1, 0.09) : B(0.018, 0.78, 0.018), M.green, x, big ? 0.85 : 0.8, z); if (big) add(new THREE.SphereGeometry(0.065, 8, 6), M.green, x, 1.45, z); }
  };
  const rx = w + c / 2; for (const s of [-1, 1]) run([s * rx, 0, -l - c / 2], [s * rx, 0, l], 50); run([-rx, 0, -l - c / 2], [rx, 0, -l - c / 2], 20);
  // the lamps either side of the steps, and the beam that carries the name
  for (const s of [-1, 1]) {
    add(B(0.26, 0.3, 0.26), M.green, s * rx, 0.45, l + 0.12); add(new THREE.CylinderGeometry(0.055, 0.085, 2.5, 10), M.green, s * rx, 1.85, l + 0.12); add(new THREE.CylinderGeometry(0.12, 0.07, 0.14, 10), M.green, s * rx, 3.14, l + 0.12);
    // an eight-sided lantern in three steps, bronze between them
    for (const [r, h, y] of [[0.17, 0.3, 3.36], [0.125, 0.16, 3.6], [0.075, 0.14, 3.76]]) { add(new THREE.CylinderGeometry(r, r * 0.86, h, 8), M.globe, s * rx, y, l + 0.12); add(new THREE.CylinderGeometry(r + 0.025, r + 0.025, 0.03, 8), M.bronze, s * rx, y + h / 2, l + 0.12); }
    add(new THREE.CylinderGeometry(0.0, 0.03, 0.16, 8), M.bronze, s * rx, 3.93, l + 0.12);
  }
  add(B(rx * 2, 0.62, 0.1), M.green, 0, 2.72, l + 0.12); add(B(rx * 2 + 0.1, 0.07, 0.18), M.green, 0, 3.06, l + 0.12);
  // a stepped crown over the name, with rising bronze fins
  for (const [k, w2] of [2.1, 1.4, 0.7].entries()) add(B(w2, 0.13, 0.14), M.green, 0, 3.16 + k * 0.13, l + 0.12); for (let k = -4; k <= 4; k++) { const h = 0.62 - Math.abs(k) * 0.11; add(B(0.035, h, 0.2), M.bronze, k * 0.1, 3.1 + h / 2, l + 0.12); }
  return pit;
}

/** footprint of a stair and elevator tower: half width across the track, half length along it */
export const TOWER = { hw: 1.45, hd: 4.6, door: [1.75, 3.05] as [number, number] };
/**
 * An elevated station's way up: a steel switchback stair and a glass elevator beside it, from the pavement (`foot`, in the group's frame) to the platform
 * (`deck`). x0 is the tower's centre, `out` the side away from the track, z0 its middle along the platform; the way onto the platform is TOWER.door.
 */
export function stairTower(add: Add, M: StreetMats, x0: number, out: 1 | -1, z0: number, foot: number, deck: number, platformEdge: number): void {
  const H = deck - foot, flights = Math.max(2, 2 * Math.round(H / 2.1 / 2)), rise = H / flights, n = Math.max(8, Math.round(rise / 0.172)), r = rise / n, zA = -4.4, zB = 3.05, lz = 1.3;   // an even number of flights: in and out at the same end
  const a = zA + 0.1 + lz, b = zB - lz, run = Math.min(0.29, (b - a - 0.0) / (n - 1)), lane = 0.66, X = (l: number): number => x0 + out * l;
  const box = (mat: THREE.Material, xa: number, xb: number, ya: number, yb: number, za: number, zb: number): THREE.Mesh => add(B(Math.abs(xb - xa), yb - ya, zb - za), mat, X((xa + xb) / 2), (ya + yb) / 2, z0 + (za + zb) / 2);
  for (let f = 0; f < flights; f++) {
    // flights leave the door's end (zB) on the outer lane and come back on the inner one
    const away = f % 2 === 0, l = away ? lane : -lane, y0 = foot + f * rise, dir = away ? -1 : 1, start = away ? b : a, end = start + dir * run * (n - 1);
    for (let k = 0; k < n - 1; k++) { const z = start + dir * run * (k + 0.5), y = y0 + r * (k + 1); add(B(1.18, 0.04, run + 0.02), M.tread, X(l), y - 0.02, z0 + z); add(B(1.18, 0.045, 0.035), M.yellow, X(l), y - 0.018, z0 + z - dir * (run / 2 - 0.012)); add(B(1.18, r - 0.04, 0.012), M.green, X(l), y - r / 2 - 0.02, z0 + z - dir * run / 2); }
    for (const s of [-0.62, 0.62]) {
      bar(add, M.green, [X(l + s), y0 + 0.02, z0 + start], [X(l + s), y0 + rise - r + 0.02, z0 + end], 0.3, 0.04);
      bar(add, M.stainless, [X(l + s * 0.94), y0 + 1.0, z0 + start], [X(l + s * 0.94), y0 + rise - r + 1.0, z0 + end], 0.045);
      for (let k = 0; k <= 8; k++) add(B(0.02, 0.86, 0.02), M.green, X(l + s * 0.94), y0 + (rise - r) * k / 8 + 0.56, z0 + start + (end - start) * k / 8);
    }
    const top = y0 + rise, [la, lb] = away ? [zA + 0.1, a + 0.02] : [b - 0.02, zB]; box(M.tread, -1.3, 1.3, top - 0.05, top, la, lb); box(M.green, -1.3, 1.3, top - 0.24, top - 0.05, la, la + 0.08); box(M.green, -1.3, 1.3, top - 0.24, top - 0.05, lb - 0.08, lb);
    box(M.lamp, -0.5, 0.5, top - 0.34, top - 0.29, (la + lb) / 2 - 0.08, (la + lb) / 2 + 0.08);
  }
  // the frame: posts, a ring at each landing, glazing between with a guard rail; the roof
  const roof = deck + 3.0, posts: [number, number][] = [[-1.4, zA], [1.4, zA], [-1.4, zB], [1.4, zB], [1.4, (zA + zB) / 2], [-1.4, (zA + zB) / 2]];
  for (const [l, z] of posts) { box(M.green, l - 0.08, l + 0.08, foot - 0.3, roof, z - 0.08, z + 0.08); box(M.stone, l - 0.25, l + 0.25, foot - 0.4, foot + 0.12, z - 0.25, z + 0.25); }
  for (let f = 1; f <= flights + 1; f++) {
    const y = f > flights ? roof - 0.16 : foot + f * rise - 0.22, y1 = Math.min(roof - 0.18, y + 0.2), y2 = Math.min(roof - 0.18, f > flights ? y : foot + (f + 1) * rise - 0.24);
    for (const l of [-1.4, 1.4]) box(M.green, l - 0.05, l + 0.05, y, y + 0.18, zA, zB); for (const z of [zA, zB]) box(M.green, -1.4, 1.4, y, y + 0.18, z - 0.05, z + 0.05);
    if (y2 - y1 > 0.5) { const top = foot + f * rise >= deck - 0.05; const p = box(M.glass, 1.39, 1.41, y1, y2, zA + 0.1, zB - 0.1), q = box(M.glass, -1.3, 1.3, y1, y2, zA - 0.01, zA + 0.01); p.castShadow = q.castShadow = false; if (!top) box(M.glass, -1.41, -1.39, y1, y2, zA + 0.1, zB - 0.1).castShadow = false; else box(M.glass, -1.41, -1.39, y1, y2, zA + 0.1, TOWER.door[0] - 0.05).castShadow = false; }
  }
  box(M.green, -1.62, 1.62, roof, roof + 0.12, zA - 0.25, 4.85); box(M.green, -1.72, 1.72, roof + 0.02, roof + 0.2, zA - 0.35, zA - 0.25); box(M.green, -1.72, 1.72, roof + 0.02, roof + 0.2, 4.85, 4.95);
  // the crown: stepped back towards the middle, bronze fins up the street end
  for (const [k, w2] of [1.2, 0.8, 0.4].entries()) box(M.green, -w2, w2, roof + 0.12 + k * 0.2, roof + 0.32 + k * 0.2, zA + 0.3 + k * 0.4, 4.4 - k * 0.4);
  for (let k = -3; k <= 3; k++) for (const [z, d] of [[zA - 0.1, -0.06], [4.7, 0.06]]) box(M.bronze, k * 0.4 - 0.03, k * 0.4 + 0.03, roof - 0.9 + Math.abs(k) * 0.12, roof + 0.95 - Math.abs(k) * 0.2, Math.min(z, z + d), Math.max(z, z + d));
  // onto the platform
  const gap = Math.abs(x0) - 1.4 - platformEdge; if (gap > 0) box(M.tread, -1.4 - gap - 0.1, -1.3, deck - 0.12, deck, TOWER.door[0], TOWER.door[1]);
  // the elevator, on the end beyond the stair: a glazed steel shaft, doors to the street below and the platform above, the car lit inside
  const e0 = zB + 0.08, e1 = 4.62, ez = (e0 + e1) / 2, car = foot + 0.06;
  for (const l of [-0.95, 0.95]) for (const z of [e0 + 0.05, e1]) box(M.green, l - 0.06, l + 0.06, foot - 0.3, roof, z - 0.06, z + 0.06);
  for (let y = foot + 2.4; y < roof - 0.4; y += 2.1) { for (const l of [-0.95, 0.95]) box(M.green, l - 0.05, l + 0.05, y, y + 0.1, e0 + 0.1, e1 - 0.05); box(M.green, -0.9, 0.9, y, y + 0.1, e1 - 0.05, e1 + 0.05); }
  box(M.glass, 0.94, 0.96, foot + 0.1, roof - 0.1, e0 + 0.1, e1 - 0.06).castShadow = false; box(M.glass, -0.89, 0.89, foot + 2.5, roof - 0.1, e1 - 0.01, e1 + 0.01).castShadow = false; box(M.glass, -0.96, -0.94, foot + 0.1, deck, e0 + 0.1, e1 - 0.06).castShadow = false;
  const doors = (y: number, side: boolean): void => {
    if (side) { box(M.stainless, -1.0, -0.92, y, y + 2.45, e0 + 0.1, e1 - 0.05); box(M.dark, -1.006, -1.0, y + 0.02, y + 2.1, ez - 0.004, ez + 0.004); for (const s of [-1, 1]) box(M.dark, -1.008, -1.0, y + 1.0, y + 1.85, ez + s * 0.3 - 0.1, ez + s * 0.3 + 0.1); }
    else { box(M.stainless, -0.88, 0.88, y, y + 2.45, e1 - 0.04, e1 + 0.04); box(M.dark, -0.004, 0.004, y + 0.02, y + 2.1, e1 + 0.04, e1 + 0.046); for (const s of [-1, 1]) box(M.dark, s * 0.4 - 0.12, s * 0.4 + 0.12, y + 1.0, y + 1.85, e1 + 0.04, e1 + 0.048); box(M.lamp, -0.2, 0.2, y + 2.22, y + 2.32, e1 + 0.04, e1 + 0.05); }
  };
  doors(foot + 0.02, false); doors(deck, true);
  box(M.stainless, -0.85, 0.85, car, car + 0.08, e0 + 0.12, e1 - 0.1); box(M.stainless, -0.85, 0.85, car + 2.3, car + 2.38, e0 + 0.12, e1 - 0.1); box(M.lamp, -0.5, 0.5, car + 2.26, car + 2.3, ez - 0.4, ez + 0.4);
}
