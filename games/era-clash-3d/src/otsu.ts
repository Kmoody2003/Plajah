// Otsu-no-ura (the level map in the reference pack, docs/era-clash-3d-visual-target.md): the coastal castle town
// Chapter I is laid out on. +Z runs inland, up the valley toward the castle.
//
//   the beach landing ─ Fisherman's Harbour (stone quay, piers, moored boats, dock warehouses, nets drying)
//   ─ the Outer Wall and its gatehouse ─ [the Grand Marketplace and the Maze of Alleyways: village.ts]
//   ─ the Samurai District gate ─ walled samurai compounds on the climb ─ the castle approach (stone ramp walls,
//   the main gate) ─ the hilltop, the castle beyond.
//
// Static pieces merge per material (a few draw calls for the whole kit on the iGPU); solid ones collide.
import * as THREE from 'three/webgpu';
import { hangingCloth, bellyCloth } from './core/wind';
import { COAST_DZ } from './river';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { collide } from './core/collision';
import { rng } from './core/kit';
import { boxGeo, gableGeo, type Avoid, type Village } from './village';
import { uvMaterial, sheetMaterial } from './core/materials';
import { swapIn } from './flowAssets';

export interface OtsuMats { wood: THREE.Material; darkWood: THREE.Material; plaster: THREE.Material; tile: THREE.Material; stone: THREE.Material; quay: THREE.Material }
export interface Otsu {
  group: THREE.Group;
  footprints: THREE.Box3[];
  /** Pines and blossom trees for the samurai yards (chapter1 plants them). */
  yardTrees: { x: number; z: number; h: number; blossom: boolean }[];
  /** Where the houses must keep clear (the wall's line, the gates). */
  avoid: Avoid[];
  /** Round obstacles in the water (the breakwater), for the boats. */
  posts: { x: number; z: number; r: number }[];
  /** Places the quests use (quests.ts): the burning boats, the magistrate's compound, the castle's gates. */
  spots: {
    boats: { boat: THREE.Vector3; pier: THREE.Vector3 }[];
    magistrate: { gate: THREE.Vector3; yard: THREE.Vector3; facing: number };
    otemon: THREE.Vector3; innerGate: THREE.Vector3; forecourt: THREE.Vector3;
  };
}

/** The Outer Wall's line, the market square, the Samurai District gate and the main gate (z). */
export const OTSU = { wallZ: -36, plaza: { z: -16, r: 12 }, samuraiGateZ: 50, otemonZ: 116, townZ1: 36,
  /** the masugata (the square entry court behind the main gate) and the forecourt under the keep */
  masugata: { z0: 117.5, z1: 131, half: 9, innerGateDx: 4.5 }, forecourt: { z0: 133, z1: 166, half: 21 } };

export function buildOtsu(o: { heightAt: (x: number, z: number) => number; roadX: (z: number) => number; mats: OtsuMats; village: Village;
  /** A gap in the Outer Wall for the channel's water gate (x, half width). */
  waterGate?: { x: number; hw: number } }): Otsu {
  const { heightAt, roadX, mats, village } = o;
  const R = rng(9071);
  const buckets = new Map<THREE.Material, { solid: THREE.BufferGeometry[]; decor: THREE.BufferGeometry[] }>();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  /** Where the next put() goes instead of the merged town (a stand-in that a Flow model replaces: flowAssets.ts). */
  let into: { parts: Map<THREE.Material, THREE.BufferGeometry[]> } | null = null;
  const put = (g: THREE.BufferGeometry, mat: THREE.Material, frame: THREE.Matrix4, l: { x?: number; y?: number; z?: number; ry?: number; rx?: number; rz?: number }, solid = true) => {
    e.set(l.rx ?? 0, l.ry ?? 0, l.rz ?? 0); q.setFromEuler(e);
    m4.compose(new THREE.Vector3(l.x ?? 0, l.y ?? 0, l.z ?? 0), q, one).premultiply(frame);
    const c = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m4);
    for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') c.deleteAttribute(k);
    const pp = c.attributes.position as THREE.BufferAttribute, gr = new Float32Array(pp.count);
    for (let i = 0; i < pp.count; i++) gr[i] = Math.max(0, Math.min(1, 1 - (pp.getY(i) - heightAt(pp.getX(i), pp.getZ(i))) / 1.3));
    c.setAttribute('grime', new THREE.BufferAttribute(gr, 1));
    if (into) { (into.parts.get(mat) ?? into.parts.set(mat, []).get(mat)!).push(c); return; }
    let b = buckets.get(mat); if (!b) { b = { solid: [], decor: [] }; buckets.set(mat, b); }
    (solid ? b.solid : b.decor).push(c);
  };
  const frame = (x: number, y: number, z: number, yaw = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), one);
  const lowest = (x: number, z: number, r: number) => Math.min(heightAt(x - r, z - r), heightAt(x + r, z + r), heightAt(x - r, z + r), heightAt(x + r, z - r), heightAt(x, z));
  const footprints: THREE.Box3[] = [];
  const foot = (x: number, z: number, sx: number, sz: number) => footprints.push(new THREE.Box3(new THREE.Vector3(x - sx / 2, -50, z - sz / 2), new THREE.Vector3(x + sx / 2, 200, z + sz / 2)));
  const ridgeMat = sheetMaterial('kawara_roof', [1.6, 1.6], { tint: 0x767c84 });
  const plasterTimber = sheetMaterial('plaster_timber', [0.4, 0.4]);   // dock kura trial: no geometry posts on these walls
  const blackWall = uvMaterial('black_painted_planks', [1.1, 1.1], { tint: 0x6a6460 });
  const hemp = new THREE.MeshStandardNodeMaterial({ color: 0xc9b48c, roughness: 1, side: THREE.DoubleSide });
  hemp.positionNode = bellyCloth(0.55);   // the sails fill with the wind (core/wind.ts)
  const yardTrees: Otsu['yardTrees'] = [];
  const boatSpots: Otsu['spots']['boats'] = [];
  let magistrate: Otsu['spots']['magistrate'] | null = null;
  const avoid: Avoid[] = [];
  /** Round obstacles in the water for the boats (raft.ts): the breakwater. */
  const posts: { x: number; z: number; r: number }[] = [];

  /** A tiled gable roof with fascia, a ridge cap and onigawara at the ends (ridge along local X). */
  const roof = (F: THREE.Matrix4, w: number, d: number, h: number, y: number, over = 0.8, solid = false) => {
    put(gableGeo(w, d, h, over), mats.tile, F, { y }, solid);
    put(boxGeo(w + over * 2 + 0.05, 0.3, 0.42), ridgeMat, F, { y: y + h + 0.06 }, false);
    for (const ex of [-1, 1]) put(boxGeo(0.32, 0.6, 0.48), ridgeMat, F, { x: ex * (w / 2 + over), y: y + h + 0.22 }, false);
    for (const sz of [-1, 1]) put(boxGeo(w + over * 2 + 0.1, 0.16, 0.08), mats.darkWood, F, { y: y - 0.04, z: sz * (d / 2 + over) }, false);
  };

  // ── A wall run (the town's outer wall, the samurai compounds): stone footing, white plaster, a tiled cap.
  //    It follows the ground in short segments; `gaps` are open spans (t along the run, half-width in metres). ──
  const wallRun = (x0: number, z0: number, x1: number, z1: number, opt: { h?: number; base?: number; thick?: number; gaps?: { t: number; hw: number }[] } = {}) => {
    const L = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(-(z1 - z0), x1 - x0);
    const h = opt.h ?? 2.4, base = opt.base ?? 1.0, th = opt.thick ?? 0.9;
    const n = Math.max(1, Math.ceil(L / 3));
    for (let i = 0; i < n; i++) {
      const ta = i / n, tb = (i + 1) / n;
      const mid = (ta + tb) / 2;
      if (opt.gaps?.some((g) => Math.abs(mid * L - g.t * L) < g.hw + (L / n) / 2 - 0.01)) continue;
      const x = x0 + (x1 - x0) * mid, z = z0 + (z1 - z0) * mid, seg = L / n + 0.04;
      const y = Math.min(heightAt(x0 + (x1 - x0) * ta, z0 + (z1 - z0) * ta), heightAt(x0 + (x1 - x0) * tb, z0 + (z1 - z0) * tb)) - 0.4;
      const F = frame(x, y, z, yaw);
      put(boxGeo(seg, base + 0.4, th + 0.3), mats.stone, F, { y: (base + 0.4) / 2 });
      put(boxGeo(seg, h, th), mats.plaster, F, { y: base + 0.4 + h / 2 });
      put(boxGeo(seg, 0.18, th + 0.04), mats.darkWood, F, { y: base + 0.4 + h - 0.45 }, false);
      const cap = gableGeo(seg, th, 0.42, 0.35); cap.rotateY(0);
      put(cap, mats.tile, F, { y: base + 0.4 + h }, false);
      put(boxGeo(seg + 0.02, 0.16, 0.2), ridgeMat, F, { y: base + 0.4 + h + 0.45 }, false);
    }
    return { L, yaw };
  };

  // ── A gatehouse (yaguramon over the town gate, the ōtemon before the castle): heavy posts and tie beams, a
  //    plaster upper storey with a black-boarded base, a deep tiled roof, the two leaves standing open. ──────
  const gatehouse = (x: number, z: number, yaw: number, w: number, o2: { tall?: number; stoneWings?: boolean } = {}) => {
    const y = lowest(x, z, w / 2 + 1), F = frame(x, y, z, yaw);
    const T = o2.tall ?? 5.2;
    for (const sx of [-1, 1]) {
      put(boxGeo(0.62, T, 0.62), mats.darkWood, F, { x: sx * (w / 2 + 0.3), y: T / 2 });
      put(boxGeo(0.5, T * 0.8, 0.5), mats.darkWood, F, { x: sx * (w / 2 + 0.3), y: T * 0.4, z: -1.9 });
      // the leaves, swung open against the side walls
      put(boxGeo(0.16, T - 1.1, w / 2), mats.darkWood, F, { x: sx * (w / 2 - 0.2), y: (T - 1.1) / 2 + 0.05, z: w / 4 + 0.4 }, true);
      for (let k = 0; k < 3; k++) put(boxGeo(0.2, 0.14, w / 2), blackWall, F, { x: sx * (w / 2 - 0.2), y: 0.8 + k * 1.3, z: w / 4 + 0.4 }, false);
      if (o2.stoneWings) put(boxGeo(5.5, 4.2, 6.5), mats.quay, F, { x: sx * (w / 2 + 3.4), y: 2.1, z: -0.8 });
    }
    put(boxGeo(w + 1.6, 0.5, 0.7), mats.darkWood, F, { y: T - 0.25 });
    put(boxGeo(w + 1.6, 0.4, 0.6), mats.darkWood, F, { y: T - 0.25, z: -1.9 });
    // the upper storey
    put(boxGeo(w + 2.6, 0.9, 3.6), blackWall, F, { y: T + 0.45, z: -0.95 });
    put(boxGeo(w + 2.4, 1.5, 3.4), mats.plaster, F, { y: T + 0.9 + 0.75, z: -0.95 });
    for (let k = -2; k <= 2; k++) put(boxGeo(0.12, 1.5, 0.08), mats.darkWood, F, { x: k * (w + 2.4) / 5, y: T + 1.65, z: 0.78 }, false);
    put(boxGeo(1.4, 0.5, 0.06), blackWall, F, { x: -w / 4, y: T + 1.7, z: 0.79 }, false);
    put(boxGeo(1.4, 0.5, 0.06), blackWall, F, { x: w / 4, y: T + 1.7, z: 0.79 }, false);
    roof(F, w + 2.4, 3.4, 1.7, T + 2.4, 1.0);
    put(boxGeo(w + 2.4, 0.2, 1.6), mats.tile, F, { y: T + 0.25, z: 1.25, rx: 0.32 }, false);   // the pent roof over the opening
    foot(x, z, w + (o2.stoneWings ? 14 : 3), 6);
    avoid.push({ x, z, r: w / 2 + (o2.stoneWings ? 8 : 3) });
  };

  // ═══ The harbour (west of the landing): stone quay, three piers, boats at their moorings, dock warehouses ═══
  const QUAY = { x0: -47, x1: -13, z0: -71 + COAST_DZ, z1: -62 + COAST_DZ, top: 1.45 };   // 400 m south of the wall now (river.ts)
  {
    const cx = (QUAY.x0 + QUAY.x1) / 2, cz = (QUAY.z0 + QUAY.z1) / 2, w = QUAY.x1 - QUAY.x0, d = QUAY.z1 - QUAY.z0;
    const F = frame(cx, 0, cz);
    put(boxGeo(w, QUAY.top + 3, d), mats.quay, F, { y: (QUAY.top - 3) / 2 });
    // mooring posts along the edge
    for (let x = QUAY.x0 + 2; x < QUAY.x1; x += 4.5) put(new THREE.CylinderGeometry(0.16, 0.2, 0.7, 8), mats.darkWood, frame(x, QUAY.top, QUAY.z0 + 0.4), { y: 0.35 }, false);
    foot(cx, cz, w, d);
  }
  const flowBoats = new THREE.Group(); flowBoats.name = 'otsu-boats';
  const boat = (x: number, z: number, yaw: number, big: boolean) => {
    // the stand-in hull goes in its own group; Kenne's Flow boat (a fishing boat, or a Sengoku rowing boat for the
    // small ones) replaces it when it loads, moored bow out to sea
    into = { parts: new Map() };
    try { boatStandIn(x, z, yaw, big); } finally {
      const meshes: THREE.Object3D[] = [];
      for (const [m, list] of into.parts) { const g = mergeGeometries(list, false); if (!g) continue; const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; flowBoats.add(mesh); meshes.push(mesh); }
      into = null;
      swapIn(flowBoats, meshes, big ? 'fishing_boat' : 'sengoku_rowboat', { at: new THREE.Vector3(x, 0, z), yaw: yaw + Math.PI });
    }
  };
  const boatStandIn = (x: number, z: number, yaw: number, big: boolean) => {
    const F = frame(x, -0.35, z, yaw), L = big ? 11 : 6.5, B = big ? 1.5 : 0.9;
    const hull = new THREE.CylinderGeometry(B, B * 0.6, L, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).rotateZ(Math.PI);
    put(hull, mats.darkWood, F, { y: B * 0.85 }, false);
    put(boxGeo(B * 1.9, 0.08, L * 0.9), mats.wood, F, { y: B * 0.8 }, false);
    if (big) {
      put(boxGeo(0.22, 7, 0.22), mats.darkWood, F, { y: 4.4 }, false);
      put(new THREE.PlaneGeometry(3.8, 4.4, 8, 8), hemp, F, { y: 5.0, z: 0.25, ry: Math.PI / 2 }, false);
      for (let k = 0; k < 6; k++) put(boxGeo(3.9, 0.06, 0.06), mats.darkWood, F, { y: 3.0 + k * 0.82, z: 0.26, ry: Math.PI / 2 }, false);
    }
  };
  for (const [px, len] of [[-41, 26], [-30, 22], [-19, 18]] as const) {
    const z0 = QUAY.z0, z1 = QUAY.z0 - len, y = 1.15;
    const n = Math.ceil(len / 1.2);
    for (let k = 0; k < n; k++) put(boxGeo(2.8, 0.12, 1.12), mats.wood, frame(px + (R() - 0.5) * 0.04, y, z0 - 0.6 - k * 1.2, (R() - 0.5) * 0.02), { y: 0 });
    for (let k = 0; k <= Math.ceil(len / 3); k++) for (const sx of [-1, 1]) put(new THREE.CylinderGeometry(0.13, 0.15, 4.2, 6), mats.darkWood, frame(px + sx * 1.3, y - 2.0, z0 - k * 3), { y: 0 }, false);
    for (const sx of [-1, 1]) put(boxGeo(0.14, 0.14, len), mats.darkWood, frame(px + sx * 1.42, y + 0.05, (z0 + z1) / 2), { y: 0 }, false);
    const zb = z1 + 6 + R() * 4;
    boat(px + 3.1, zb, 0.04, len > 20);
    boatSpots.push({ boat: new THREE.Vector3(px + 3.1, 0.6, zb), pier: new THREE.Vector3(px + 0.9, 1.15, zb) });
    const zw = z1 + 9 + R() * 6;
    if (px !== -41) boat(px - 3.0, zw, -0.05, false);   // west of the long pier lies the raiders' moored ship (naval.ts)
    foot(px, (z0 + z1) / 2, 3, len);
  }
  // Kenne's Flow dock set (flowAssets.ts: staging, bales, barrels, crates, a hand cart, a net rack, lanterns) at the
  // quay's east end, past the last net rack
  swapIn(flowBoats, [], 'dock_props', { at: new THREE.Vector3(-15.6, QUAY.top, QUAY.z1 - 2.0), yaw: Math.PI });
  // fishing nets drying on racks on the quay, cargo stacked along it (loose: throw it)
  {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!; g.strokeStyle = 'rgba(70,60,46,1)'; g.lineWidth = 2;
    for (let i = 0; i <= 128; i += 10) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 16, 128); g.stroke(); g.beginPath(); g.moveTo(i + 16, 0); g.lineTo(i, 128); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); t.colorSpace = THREE.SRGBColorSpace;
    const net = new THREE.MeshStandardNodeMaterial({ map: t, alphaTest: 0.4, transparent: false, side: THREE.DoubleSide, roughness: 1 });
    net.positionNode = hangingCloth(0.22);   // the drying nets stir in the wind
    for (const x of [-44, -35.5, -25]) {
      const F = frame(x, QUAY.top, QUAY.z1 - 2.2, 0.05);
      for (const sx of [-1, 1]) put(boxGeo(0.12, 2.6, 0.12), mats.darkWood, F, { x: sx * 2.2, y: 1.3 }, false);
      put(boxGeo(4.6, 0.1, 0.1), mats.darkWood, F, { y: 2.55 }, false);
      put(new THREE.PlaneGeometry(4.2, 2.1, 6, 4), net, F, { y: 1.45 }, false);
    }
    for (let k = 0; k < 16; k++) {
      const x = QUAY.x0 + 3 + R() * (QUAY.x1 - QUAY.x0 - 6), z = QUAY.z0 + 1.6 + R() * 2.4;
      village.addProp(R() < 0.55 ? 'crate' : R() < 0.6 ? 'barrel' : 'jar', x, z, undefined, QUAY.top);
    }
  }
  // the dock warehouses (kura) behind the quay: white plaster over a black-boarded base, heavy tiled roofs
  for (const [x, w] of [[-42, 8], [-31.5, 9], [-21, 8]] as const) {
    const z = -56.5 + COAST_DZ, d = 7, y = lowest(x, z, 4.5) - 0.2, F = frame(x, y, z, 0);
    put(boxGeo(w + 0.3, 0.7, d + 0.3), mats.stone, F, { y: 0.35 });
    put(boxGeo(w, 1.6, d), blackWall, F, { y: 0.7 + 0.8 });
    put(boxGeo(w - 0.05, 2.9, d - 0.05), plasterTimber, F, { y: 0.7 + 1.6 + 1.45 });
    put(boxGeo(2.2, 2.6, 0.2), mats.darkWood, F, { y: 0.7 + 1.3, z: -d / 2 - 0.05 }, false);
    put(boxGeo(1.0, 0.7, 0.12), blackWall, F, { y: 4.1, z: -d / 2 - 0.03 }, false);
    roof(F, w, d, 1.9, 5.2, 0.7, true);
    put(boxGeo(3.2, 0.12, 1.3), mats.tile, F, { y: 3.1, z: -d / 2 - 0.55, rx: -0.3 }, false);
    foot(x, z, w + 1, d + 1);
  }

  // ═══ The working harbour around the quay (the naval opening lands here): the breakwater and its beacon, the fish
  //     market, drying racks, the boatyard, quay lanterns and the fire watchtower with its bell ═══
  {
    const H = rng(4417);   // its own stream, so the rest of the town's layout keeps its draw
    // lit paper (emissive only: no lights, so the shaders never recompile); additive glow off the fog like the fires
    const paper = new THREE.MeshStandardNodeMaterial({ color: 0xf2d9a8, emissive: 0xffa548, emissiveIntensity: 2.2, roughness: 1 });
    /** Ground under a piece, or null in the water (the channel's cut, the shallows). */
    const dry = (x: number, z: number, min = 0.55) => { const y = lowest(x, z, 1.2); return y >= min ? y : null; };
    const lantern = (x: number, y: number, z: number) => {
      const F = frame(x, y, z);
      put(boxGeo(0.7, 0.25, 0.7), mats.stone, F, { y: 0.12 });
      put(new THREE.CylinderGeometry(0.13, 0.17, 1.0, 8), mats.stone, F, { y: 0.75 }, false);
      put(boxGeo(0.62, 0.12, 0.62), mats.stone, F, { y: 1.3 }, false);
      put(boxGeo(0.42, 0.44, 0.42), paper, F, { y: 1.58 }, false);
      put(new THREE.ConeGeometry(0.55, 0.38, 4).rotateY(Math.PI / 4), mats.stone, F, { y: 2.0 }, false);
    };
    // the breakwater (a rubble-stone mole) west of the piers, out past the moored raider, a beacon at its head
    const MOLE = { x: -60, z0: -68 + COAST_DZ, z1: -108 + COAST_DZ, w: 4.2, top: 1.6 };
    {
      const cz = (MOLE.z0 + MOLE.z1) / 2, len = MOLE.z0 - MOLE.z1;
      put(boxGeo(MOLE.w, MOLE.top + 3.5, len), mats.quay, frame(MOLE.x, 0, cz), { y: (MOLE.top - 3.5) / 2 });
      for (let k = 0; k < 26; k++) {   // tumbled armour stones along both faces
        const sx = H() < 0.5 ? -1 : 1, z = MOLE.z1 + H() * len, s = 0.7 + H() * 0.8;
        put(new THREE.DodecahedronGeometry(s, 0), mats.stone, frame(MOLE.x + sx * (MOLE.w / 2 + 0.3), -0.2 + H() * 0.5, z, H() * 6), { rx: H() * 3, rz: H() * 3 }, false);
      }
      for (let z = MOLE.z0 - 4; z > MOLE.z1 + 2; z -= 9) lantern(MOLE.x - 1.4, MOLE.top, z);
      // the beacon at the head: a stone tower with a lit lantern house
      const F = frame(MOLE.x, MOLE.top, MOLE.z1 + 2.2);
      put(boxGeo(2.4, 3.2, 2.4), mats.stone, F, { y: 1.6 });
      put(boxGeo(1.5, 1.1, 1.5), paper, F, { y: 3.75 }, false);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(boxGeo(0.14, 1.2, 0.14), mats.darkWood, F, { x: dx * 0.8, y: 3.8, z: dz * 0.8 }, false);
      put(new THREE.ConeGeometry(1.6, 0.9, 4).rotateY(Math.PI / 4), mats.tile, F, { y: 4.8 }, false);
      foot(MOLE.x, cz, MOLE.w, len);
      for (let z = MOLE.z0; z >= MOLE.z1; z -= 3) posts.push({ x: MOLE.x, z, r: MOLE.w / 2 + 0.6 });
    }
    // quay lanterns along the front, between the pier heads
    for (const x of [-35.5, -24.5, -14.5]) lantern(x, QUAY.top, QUAY.z0 + 1.0);
    // the fish market on the beach east of the quay: plank stalls under reed awnings, trays and baskets of the catch
    const awning = uvMaterial('black_painted_planks', [0.6, 0.6], { tint: 0x9a8a68 });
    const catchMat = new THREE.MeshStandardNodeMaterial({ color: 0x8a96a0, roughness: 0.35, metalness: 0.1 });
    for (let k = 0; k < 5; k++) {
      const x = -9 + k * 4.2, z = -56 + COAST_DZ + (k % 2) * 1.2, y = dry(x, z); if (y === null) continue;
      const F = frame(x, y, z, (H() - 0.5) * 0.12);
      for (const [dx, dz] of [[-1.5, -0.8], [1.5, -0.8], [-1.5, 0.8], [1.5, 0.8]]) put(boxGeo(0.12, dz < 0 ? 2.1 : 2.5, 0.12), mats.darkWood, F, { x: dx, y: dz < 0 ? 1.05 : 1.25, z: dz }, false);
      put(boxGeo(3.3, 0.08, 2.0), awning, F, { y: 2.32, rx: 0.2 }, false);
      put(boxGeo(3.0, 0.1, 1.2), mats.wood, F, { y: 0.85, z: -0.2 });
      for (let j = 0; j < 3; j++) {
        put(boxGeo(0.8, 0.1, 0.6), mats.darkWood, F, { x: -1 + j, y: 0.95, z: -0.3 }, false);
        for (let f = 0; f < 3; f++) put(new THREE.SphereGeometry(0.08, 6, 4).scale(3, 0.6, 1), catchMat, F, { x: -1.2 + j + f * 0.2, y: 1.03, z: -0.3 + (f - 1) * 0.14, ry: (H() - 0.5) * 0.6 }, false);
      }
      foot(x, z, 3.4, 2.2);
    }
    // drying racks: fish and squid hung on lines between posts
    for (let k = 0; k < 3; k++) {
      const x = -6 + k * 6.5, z = -51 + COAST_DZ, y = dry(x, z); if (y === null) continue;
      const F = frame(x, y, z, 0.08);
      for (const sx of [-1, 1]) put(boxGeo(0.12, 2.0, 0.12), mats.darkWood, F, { x: sx * 2.0, y: 1.0 }, false);
      for (const h of [1.45, 1.9]) {
        put(boxGeo(4.0, 0.03, 0.03), mats.darkWood, F, { y: h }, false);
        for (let f = 0; f < 11; f++) put(new THREE.ConeGeometry(0.07, 0.42, 5).rotateX(Math.PI), catchMat, F, { x: -1.8 + f * 0.36, y: h - 0.22, rz: (H() - 0.5) * 0.2 }, false);
      }
    }
    // the boatyard on the east beach: a hull on keel blocks, ribs standing, a stack of planks, a steaming trestle
    {
      const x = 18, z = -64 + COAST_DZ, y = dry(x, z, 0.3);
      if (y !== null) {
        const F = frame(x, y, z, 0.35);
        for (const dz of [-2.4, 0, 2.4]) put(boxGeo(1.4, 0.5, 0.5), mats.darkWood, F, { y: 0.25, z: dz });
        put(new THREE.CylinderGeometry(1.0, 0.55, 7, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).rotateZ(Math.PI), mats.darkWood, F, { y: 1.35 }, false);
        for (let r = 0; r < 6; r++) put(new THREE.TorusGeometry(1.05, 0.06, 4, 12, Math.PI), mats.wood, F, { y: 1.4, z: -3.2 + r * 0.55, rz: Math.PI }, false);
        put(boxGeo(1.6, 0.6, 5.5), mats.wood, F, { x: 3.2, y: 0.3 });
        put(boxGeo(1.4, 0.3, 5.2), mats.wood, F, { x: 3.2, y: 0.75 }, false);
        for (const sx of [-1, 1]) put(boxGeo(0.14, 1.4, 0.14), mats.darkWood, F, { x: -3.2, y: 0.7, z: sx * 1.6 }, false);
        put(boxGeo(0.12, 0.12, 3.4), mats.darkWood, F, { x: -3.2, y: 1.4 }, false);
        foot(x, z, 9, 8);
      }
    }
    // the harbour's fire watchtower (hinomi yagura) behind the west end of the quay, its alarm bell under the roof
    {
      let x = -53, z = -60 + COAST_DZ, y = dry(x, z);
      if (y === null) { x = -10; z = -46 + COAST_DZ; y = heightAt(x, z); }
      const F = frame(x, y, z, 0.1), H = 7.5;
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(boxGeo(0.24, H + 0.4, 0.24), mats.darkWood, F, { x: dx * 1.2, y: (H + 0.4) / 2, z: dz * 1.2, rx: -dz * 0.03, rz: dx * 0.03 });
      for (const h of [2.2, 4.6]) for (const sx of [-1, 1]) {
        put(boxGeo(2.6, 0.1, 0.1), mats.darkWood, F, { y: h, z: sx * 1.2 }, false);
        put(boxGeo(0.1, 0.1, 2.6), mats.darkWood, F, { x: sx * 1.2, y: h }, false);
      }
      for (let k = 0; k < 14; k++) put(boxGeo(0.5, 0.06, 0.12), mats.wood, F, { x: 1.55, y: 0.3 + k * 0.52, z: 0, rz: 0 }, false);   // the ladder
      put(boxGeo(3.0, 0.14, 3.0), mats.wood, F, { y: H });
      for (const sx of [-1, 1]) { put(boxGeo(3.0, 0.7, 0.08), mats.darkWood, F, { y: H + 0.45, z: sx * 1.45 }, false); put(boxGeo(0.08, 0.7, 3.0), mats.darkWood, F, { x: sx * 1.45, y: H + 0.45 }, false); }
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(boxGeo(0.12, 1.9, 0.12), mats.darkWood, F, { x: dx * 1.3, y: H + 0.95, z: dz * 1.3 }, false);
      put(new THREE.ConeGeometry(2.4, 1.1, 4).rotateY(Math.PI / 4), mats.tile, F, { y: H + 2.4 }, false);
      put(new THREE.CylinderGeometry(0.22, 0.34, 0.6, 12, 1, true), mats.stone, F, { y: H + 1.35 }, false);   // the hanshō bell
      put(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 4), mats.darkWood, F, { y: H + 1.75 }, false);
      foot(x, z, 3.2, 3.2);
      avoid.push({ x, z, r: 3 });
    }
  }

  // ═══ The Outer Wall across the valley, with the gatehouse on the road ═══
  {
    const z = OTSU.wallZ, gx = roadX(z), gw = 6.2;
    for (const [xa, xb] of [[-172, gx - gw / 2 - 0.6], [gx + gw / 2 + 0.6, 60]] as const) {
      const wg = o.waterGate && o.waterGate.x > xa && o.waterGate.x < xb ? [{ t: (o.waterGate.x - xa) / (xb - xa), hw: o.waterGate.hw }] : undefined;
      wallRun(xa, z, xb, z, { h: 2.8, base: 1.6, thick: 1.1, gaps: wg });
    }
    gatehouse(gx, z, 0, gw);
    for (let x = -170; x < 58; x += 3) if (Math.abs(x - gx) > gw / 2 + 1) avoid.push({ x, z, r: 1.4 });
    foot(-56, z, 232, 2.6);
  }

  // ═══ The Samurai District: its gate, then walled compounds either side of the climb ═══
  {
    const z = OTSU.samuraiGateZ, gx = roadX(z), w = 5.2;
    const y = lowest(gx, z, 3.2), F = frame(gx, y, z, 0);
    for (const sx of [-1, 1]) put(boxGeo(0.5, 4.6, 0.5), mats.darkWood, F, { x: sx * (w / 2 + 0.25), y: 2.3 });
    put(boxGeo(w + 1.8, 0.42, 0.5), mats.darkWood, F, { y: 4.2 });
    put(boxGeo(w + 1.2, 0.3, 0.42), mats.darkWood, F, { y: 3.5 });
    roof(F, w + 1.2, 1.5, 0.75, 4.42, 0.55);
    // short walls off the gate to the hillsides
    wallRun(gx - w / 2 - 0.5, z, -46, z + 1.5, { h: 2.2, base: 0.8 });
    wallRun(gx + w / 2 + 0.5, z, 46, z - 1.5, { h: 2.2, base: 0.8 });
    avoid.push({ x: gx, z, r: 5 });
  }
  const compound = (cx: number, cz: number, W: number, D: number, roadSide: 1 | -1) => {
    // walls; the gate (a small roofed kabukimon) on the road side
    const x0 = cx - W / 2, x1 = cx + W / 2, z0 = cz - D / 2, z1 = cz + D / 2;
    const gateX = roadSide > 0 ? x1 : x0;
    wallRun(x0, z0, x1, z0, { h: 2.1, base: 0.9 });
    wallRun(x0, z1, x1, z1, { h: 2.1, base: 0.9 });
    wallRun(roadSide > 0 ? x0 : x1, z0, roadSide > 0 ? x0 : x1, z1, { h: 2.1, base: 0.9 });
    wallRun(gateX, z0, gateX, z1, { h: 2.1, base: 0.9, gaps: [{ t: 0.5, hw: 1.7 }] });
    const gy = lowest(gateX, cz, 2), GF = frame(gateX, gy, cz, Math.PI / 2);
    for (const sx of [-1, 1]) put(boxGeo(0.34, 3.6, 0.34), mats.darkWood, GF, { x: sx * 1.8, y: 1.8 });
    put(boxGeo(4.4, 0.3, 0.4), mats.darkWood, GF, { y: 3.4 });
    roof(GF, 4.2, 1.6, 0.6, 3.6, 0.45);
    // the main house, raised on a stone terrace: dark timber, white plaster above a veranda, a big tiled roof
    const hw = W * 0.55, hd = D * 0.42, hx = cx - roadSide * W * 0.1, hz = cz + D * 0.12;
    const ylo = lowest(hx, hz, Math.max(hw, hd) / 2 + 1), yhi = Math.max(heightAt(hx - hw / 2, hz - hd / 2), heightAt(hx + hw / 2, hz + hd / 2), heightAt(hx - hw / 2, hz + hd / 2), heightAt(hx + hw / 2, hz - hd / 2)) + 0.5;
    const HF = frame(hx, ylo, hz, 0), lift = yhi - ylo;
    put(boxGeo(hw + 2, lift, hd + 2), mats.quay, HF, { y: lift / 2 });
    put(boxGeo(hw + 1.2, 0.18, hd + 1.2), mats.wood, HF, { y: lift + 0.5 }, true);   // the engawa
    put(boxGeo(hw, 1.5, hd), mats.darkWood, HF, { y: lift + 0.6 + 0.75 });
    put(boxGeo(hw - 0.05, 1.3, hd - 0.05), mats.plaster, HF, { y: lift + 2.1 + 0.65 });
    for (let k = -3; k <= 3; k++) for (const sz of [-1, 1]) put(boxGeo(0.16, 2.8, 0.16), mats.darkWood, HF, { x: k * hw / 6.5, y: lift + 0.6 + 1.4, z: sz * (hd / 2 + 0.5) }, false);
    roof(HF, hw, hd, 2.6, lift + 3.4, 1.4, true);
    foot(cx, cz, W + 1, D + 1);
    yardTrees.push({ x: cx + roadSide * W * 0.3, z: cz - D * 0.33, h: 6 + R() * 2, blossom: R() < 0.5 });
    yardTrees.push({ x: cx - roadSide * W * 0.32, z: cz - D * 0.36, h: 5 + R() * 2, blossom: false });
    avoid.push({ x: cx, z: cz, r: Math.max(W, D) / 2 + 1 });
  };
  for (const [zc, side] of [[66, -1], [70, 1], [91, -1], [95, 1]] as const) {
    const W = 15 + R() * 3, D = 18 + R() * 3, gap = 6.2;
    const cx = roadX(zc) + side * (gap + W / 2);
    const roadSide = (side > 0 ? -1 : 1) as 1 | -1;
    compound(cx, zc, W, D, roadSide);
    if (!magistrate) {
      const gx = roadSide > 0 ? cx + W / 2 : cx - W / 2;
      magistrate = { gate: new THREE.Vector3(gx, heightAt(gx, zc), zc), yard: new THREE.Vector3(cx + roadSide * W * 0.24, 0, zc - D * 0.18), facing: roadSide > 0 ? Math.PI / 2 : -Math.PI / 2 };
      magistrate.yard.y = heightAt(magistrate.yard.x, magistrate.yard.z);
    }
  }

  // ═══ The castle approach: battered stone walls along the ramp, then the main gate (ōtemon) ═══
  {
    for (const side of [-1, 1]) {
      for (let z = 100; z < OTSU.otemonZ - 3; z += 3) {
        const x = roadX(z + 1.5) + side * 5.6, y = Math.min(heightAt(x, z), heightAt(x, z + 3)) - 0.5;
        const F = frame(x, y, z + 1.5, 0);
        put(boxGeo(2.4, 3.6, 3.05), mats.quay, F, { y: 1.8, rz: side * 0.12 });
        put(boxGeo(1.0, 1.4, 3.05), mats.plaster, F, { x: -side * 0.2, y: 4.0 });
        put(gableGeo(3.05, 1.0, 0.36, 0.3).rotateY(Math.PI / 2), mats.tile, F, { x: -side * 0.2, y: 4.7 }, false);
      }
      foot(roadX(108) + side * 5.6, 108, 3, 18);
    }
    gatehouse(roadX(OTSU.otemonZ), OTSU.otemonZ, 0, 6.4, { tall: 5.8, stoneWings: true });
  }
  const gx0 = roadX(OTSU.otemonZ);
  {
    // the masugata: a walled square behind the gate, its inner gate in the far wall but off to one side, so the
    // way in turns (as at every castle of the age); the shots' gate courts (26, 18)
    const M = OTSU.masugata, xL = gx0 - M.half, xR = gx0 + M.half, ig = gx0 + M.innerGateDx;
    wallRun(xL, M.z0, xL, M.z1, { h: 2.6, base: 1.4, thick: 1.1 });
    wallRun(xR, M.z0, xR, M.z1, { h: 2.6, base: 1.4, thick: 1.1 });
    wallRun(xL, M.z1, xR, M.z1, { h: 2.6, base: 1.4, thick: 1.1, gaps: [{ t: (ig - xL) / (xR - xL), hw: 2.4 }] });
    // the inner gate: posts, a beam and a roofed upper storey over the opening
    const y = lowest(ig, M.z1, 3), F = frame(ig, y, M.z1, 0);
    for (const sx of [-1, 1]) put(boxGeo(0.5, 4.6, 0.5), mats.darkWood, F, { x: sx * 2.45, y: 2.3 });
    put(boxGeo(5.8, 0.45, 0.6), mats.darkWood, F, { y: 4.4 });
    put(boxGeo(6.6, 1.3, 2.6), mats.plaster, F, { y: 5.3 });
    put(boxGeo(6.7, 0.5, 2.7), blackWall, F, { y: 4.85 });
    roof(F, 6.4, 2.6, 1.3, 5.95, 0.8);
    foot(gx0, (M.z0 + M.z1) / 2, M.half * 2 + 2, M.z1 - M.z0 + 2);
  }
  {
    // the forecourt under the keep: stone-paved, walled on three sides with a corner turret; the far wall is low
    // (a parapet) so the castle and the volcano stand over it; a side gate opens to the shrine and its pagoda
    const C = OTSU.forecourt, xL = gx0 - C.half, xR = gx0 + C.half;
    wallRun(xL, OTSU.masugata.z1, xL, C.z1, { h: 2.8, base: 1.6, thick: 1.2 });
    wallRun(xR, OTSU.masugata.z1, xR, C.z1, { h: 2.8, base: 1.6, thick: 1.2, gaps: [{ t: (142 - OTSU.masugata.z1) / (C.z1 - OTSU.masugata.z1), hw: 2.2 }] });
    // (a gap at the middle: the road north to the castle on its hill and Hōrin-ji, castleHill.ts)
    wallRun(xL, C.z1, xR, C.z1, { h: 0.9, base: 1.2, thick: 1.0, gaps: [{ t: 0.5, hw: 2.8 }] });
    // the corner turret (sumi-yagura): a stone base, two plastered storeys, tiled roofs
    const tx = xL + 3.6, tz = C.z1 - 3.6, ty = lowest(tx, tz, 4), T = frame(tx, ty, tz, 0);
    put(boxGeo(7.2, 3.6, 7.2), mats.quay, T, { y: 1.8 });
    put(boxGeo(6.2, 3.0, 6.2), mats.plaster, T, { y: 3.6 + 1.5 });
    put(boxGeo(6.25, 0.9, 6.25), blackWall, T, { y: 3.6 + 0.45 });
    roof(T, 6.2, 6.2, 1.2, 6.6, 1.1);
    put(boxGeo(4.4, 2.2, 4.4), mats.plaster, T, { y: 7.9 + 1.1 });
    roof(T, 4.4, 4.4, 1.6, 10.0, 0.9);
    // stone lanterns (tōrō) lining the way from the inner gate to the parapet
    for (let z = OTSU.masugata.z1 + 4; z < C.z1 - 4; z += 6) for (const sx of [-1, 1]) {
      const lx = gx0 + OTSU.masugata.innerGateDx + sx * 3.4, L = frame(lx, heightAt(lx, z), z, 0);
      put(boxGeo(0.7, 0.25, 0.7), mats.stone, L, { y: 0.12 });
      put(new THREE.CylinderGeometry(0.14, 0.18, 0.9, 8), mats.stone, L, { y: 0.7 });
      put(boxGeo(0.62, 0.42, 0.62), mats.stone, L, { y: 1.35 });
      put(new THREE.ConeGeometry(0.62, 0.38, 4).rotateY(Math.PI / 4), mats.stone, L, { y: 1.75 });
    }
    // the shrine's side gate (a small roofed gate in the right wall)
    const sg = frame(xR, lowest(xR, 142, 2), 142, Math.PI / 2);
    for (const sx of [-1, 1]) put(boxGeo(0.34, 3.4, 0.34), mats.darkWood, sg, { x: sx * 2.0, y: 1.7 });
    put(boxGeo(4.8, 0.3, 0.42), mats.darkWood, sg, { y: 3.2 });
    roof(sg, 4.6, 1.5, 0.6, 3.4, 0.45);
    foot(gx0, (OTSU.masugata.z1 + C.z1) / 2, C.half * 2 + 2, C.z1 - OTSU.masugata.z1 + 2);
    yardTrees.push({ x: xL + 4, z: OTSU.masugata.z1 + 5, h: 7, blossom: false }, { x: xR - 4, z: OTSU.masugata.z1 + 5, h: 7.5, blossom: false },
      { x: xR - 5, z: C.z1 - 5, h: 7, blossom: true });
  }

  // ── Merge ──────────────────────────────────────────────────────────────────────────────────────────
  const group = new THREE.Group(); group.name = 'otsu';
  group.add(flowBoats);
  for (const [mat, b] of buckets) for (const solid of [true, false]) {
    const list = solid ? b.solid : b.decor; if (!list.length) continue;
    const g = mergeGeometries(list, false); if (!g) continue;
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(solid ? collide(mesh) : mesh);
  }
  const spots: Otsu['spots'] = {
    boats: boatSpots,
    magistrate: magistrate!,
    otemon: new THREE.Vector3(gx0, heightAt(gx0, OTSU.otemonZ), OTSU.otemonZ),
    innerGate: new THREE.Vector3(gx0 + OTSU.masugata.innerGateDx, heightAt(gx0 + OTSU.masugata.innerGateDx, OTSU.masugata.z1), OTSU.masugata.z1),
    forecourt: new THREE.Vector3(gx0, heightAt(gx0, 150), 150),
  };
  return { group, footprints, yardTrees, avoid, spots, posts };
}
