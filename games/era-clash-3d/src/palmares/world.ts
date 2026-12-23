// Palmares put together: the land, the river, what grows where, the village, birds and motes. The shape the campaign's worlds
// have (spawn, group, heightAt, waterAt, surfaceAt, setRaid, update), so the tale can take it over as it is.
import * as THREE from 'three/webgpu';
import { attribute, positionLocal, vec3, abs, sin, time, float } from 'three/tsl';
import { collide } from '../core/collision';
import { Particles } from '../core/vfx';
import { buildTurf } from './turf';
import { seasonU } from '../core/seasonLook';
import { updateWind } from '../core/wind';
import { buildLand, buildFarLand, fbm, hash2, noise2, MAP, PLACES, VILLAGE, FIELDS, FALLS_X, type Place } from './land';
import { buildWater } from './water';
import { buildVillage } from './village';
import { buildFlora, rng, type Plant, type Spot } from './flora';
import { sunU } from './light';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const pause = () => new Promise<void>((r) => setTimeout(r, 0));

export async function buildPalmares(o: { renderer: THREE.WebGPURenderer; quality: 'low' | 'medium' | 'high'; progress(k: number, s: string): void }) {
  const t0 = performance.now(), dens = o.quality === 'low' ? 0.45 : o.quality === 'medium' ? 0.75 : 1;
  // summer in the hills: nothing in blossom, autumn or snow
  seasonU.autumn.value = seasonU.bare.value = seasonU.bloom.value = seasonU.snow.value = 0;
  const group = new THREE.Group(); group.name = 'palmares';
  o.progress(0.12, 'Raising the hills'); await pause();
  const land = buildLand(); group.add(land.group, buildFarLand(land));
  o.progress(0.3, 'Filling the river'); await pause();
  const water = buildWater(land); group.add(water.group);
  o.progress(0.38, 'Laying the thatch'); await pause();
  const village = buildVillage(land); group.add(village.group);
  o.progress(0.52, 'Planting the palms'); await pause();

  // ── what grows where ──
  const R = rng(1693), H = land.heightAt, spots = Object.fromEntries(['tree0', 'tree1', 'tree2', 'tree3', 'tree4', 'palm0', 'palm1', 'palm2', 'palm3', 'small', 'fern', 'heliconia', 'banana', 'taioba', 'manioc', 'maize', 'capim'].map((k) => [k, [] as Spot[]])) as Record<Plant, Spot[]>;
  const trunks: { x: number; z: number; r: number }[] = [];
  const put = (k: Plant, x: number, z: number, s: number, sy?: number) => { spots[k].push({ x, y: H(x, z) - 0.05, z, yaw: R() * 6.283, s, sy, shade: land.canopyAt(x, z) }); };
  const inHouse = (x: number, z: number, pad = 0) => village.clear.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < (c.r + pad) ** 2);
  const mapWalk = (step: number, f: (x: number, z: number) => void, m = 4) => { for (let z = MAP.z0 + m; z < MAP.z1 - m; z += step) for (let x = MAP.x0 + m; x < MAP.x1 - m; x += step) f(x + (R() - 0.5) * step * 0.95, z + (R() - 0.5) * step * 0.95); };
  // the wood itself: broadleaf crowns with palms standing through them, thickest along the river and the trail
  const palmKind = (x: number, z: number): Plant => (['palm0', 'palm1', 'palm3', 'palm2'] as Plant[])[Math.min(3, Math.floor((noise2(x * 0.03, z * 0.03) * 0.5 + 0.5) * 2.4 + R() * 1.6))];
  mapWalk(5.3, (x, z) => {
    const c = land.canopyAt(x, z); if (c < 0.12 || R() > c * 0.88 || land.steepAt(x, z) > 1.15 || land.riverAt(x, z) < 1.2) return;
    const p = land.pathAt(x, z); if (p < 2.4) return; const nearWater = land.riverAt(x, z) < 26, want = 0.3 + (p < 14 ? 0.22 : 0) + (nearWater ? 0.16 : 0) + noise2(x * 0.02 + 9, z * 0.02) * 0.22;
    if (R() < want) { const k = palmKind(x, z), s = 0.82 + R() * 0.42; put(k, x, z, s); trunks.push({ x, z, r: 0.2 * s }); }
    else { const s = 0.78 + R() * 0.4 + (R() < 0.1 ? 0.35 : 0), q = R(); put(q < 0.34 ? 'tree0' : q < 0.67 ? 'tree1' : q < 0.965 ? 'tree2' : 'tree3', x, z, s); trunks.push({ x, z, r: 0.34 * s }); }
  });
  // palms standing alone: the meadow's edge, the slope below the gate, the village and the cliff
  const lone: [number, number, Plant, number][] = [[-46, 58, 'palm0', 1.05], [-49, 63, 'palm1', 0.92], [-13, 63, 'palm2', 1.1], [-52, 78, 'palm0', 1.0], [6, 92, 'palm1', 1.05], [10, 97, 'palm0', 0.9], [-50, 104, 'palm3', 1], [-42, 70, 'palm2', 1], [15, 112, 'palm0', 1.1], [-33, 124, 'palm2', 1.05],
    [-13, 392, 'palm0', 1.06], [-17, 396, 'palm1', 0.9], [14, 379, 'palm2', 1.1], [17, 394, 'palm0', 0.94], [-20, 378, 'palm1', 1.02], [-52, 386, 'palm0', 1], [52, 396, 'palm1', 1.08], [57, 392, 'palm0', 0.95], [20, 356, 'palm2', 1.1], [47, 342, 'palm0', 1.02], [-14, 338, 'palm1', 1], [-9, 306, 'palm0', 1.1], [54, 300, 'palm1', 1.06], [88, 344, 'palm2', 1.05], [22, 288, 'palm0', 1],
    [-27, 419, 'palm0', 0.94], [26, 419, 'palm1', 0.9], [48, 436, 'palm0', 1.02], [-48, 452, 'palm2', 1.1], [-20, 482, 'palm0', 1.0], [-25, 485, 'palm1', 0.88], [12, 487, 'palm2', 1.15], [29, 482, 'palm0', 1.04], [44, 478, 'palm1', 0.92], [-12, 456, 'palm2', 1], [8, 425, 'palm2', 1.05], [-40, 480, 'palm3', 0.9],
    [-22, 239, 'palm1', 1.08], [-25, 236, 'palm0', 0.96], [-36, 238, 'palm2', 1.05], [-48, 262, 'palm0', 1.1], [-44, 264, 'palm1', 0.95], [-70, 263, 'palm3', 1], [8, 236, 'palm1', 1], [12, 262, 'palm0', 1.05], [-19, 263, 'palm2', 1.1], [111, 388, 'palm0', 0.9], [87, 366, 'palm2', 1.1]];
  for (const [x, z, k, s] of lone) { if (land.pathAt(x, z) < 2.3) continue; put(k, x, z, s); trunks.push({ x, z, r: 0.2 * s }); }
  // the great tree of the yard, and big ones at the forest's edge
  put('tree4', village.tree.x, village.tree.z, 0.95); trunks.push({ x: village.tree.x, z: village.tree.z, r: 0.8 });
  for (const [x, z, h] of [[-58, 88, 1.1], [22, 128, 1.25], [-20, 206, 1.15], [30, 236, 1.05], [66, 412, 1]] as const) { put('tree4', x, z, h); trunks.push({ x, z, r: 0.8 * h }); }
  put('tree3', -30, 401, 0.95); put('tree3', 14, 349, 0.9); put('tree3', -3, 100, 0.9);
  // the floor of the wood
  mapWalk(1.9, (x, z) => {
    const c = land.canopyAt(x, z), p = land.pathAt(x, z), rv = land.riverAt(x, z), st = land.steepAt(x, z), clump = fbm(x * 0.07, z * 0.07, 2) + 0.5; if (rv < 0.2 || p < 1.7 || st > 1.1) return;
    const close = p < 16 || rv < 14 ? 1 : 0.42, r = R();
    if (c > 0.16) { const e = close * (0.25 + clump * 0.9);
      if (r < 0.4 * e) put('fern', x, z, 0.75 + R() * 0.75); else if (r < 0.49 * e) put('small', x, z, 0.55 + R() * 0.7); else if (r < 0.56 * e && (p < 9 || rv < 9 || c < 0.55)) put('heliconia', x, z, 0.75 + R() * 0.5); else if (r < 0.6 * e && rv < 30) put('taioba', x, z, 0.9 + R() * 0.7); }
    else if (rv < 5 && r < 0.42 * (0.4 + clump)) put(R() < 0.55 ? 'taioba' : R() < 0.6 ? 'fern' : 'heliconia', x, z, 0.75 + R() * 0.65);
    else if (land.villageR(x, z) > 1.1 && !land.fieldAt(x, z) && z < 505) { if (r < 0.022 && p > 3) put('small', x, z, 0.5 + R() * 0.5); else if (r < 0.03 && p > 2.4) put('heliconia', x, z, 0.65 + R() * 0.4); }
  });
  // the deer's grass: thick through the meadow, thinning at the trail; drifts of it on the open slopes
  mapWalk(1.12, (x, z) => { const m = land.meadowAt(x, z), p = land.pathAt(x, z), look = Math.hypot(x + 30, z - 48); if (p < 1.5 || land.canopyAt(x, z) > 0.4) return; const drift = fbm(x * 0.055, z * 0.055, 2);
    if (m > 0.25 && look > 9 && R() < m * (0.52 + drift * 0.9)) put('capim', x, z, 0.8 + R() * 0.4, (0.62 + R() * 0.36) * (look < 20 ? 0.6 : 1)); else if (z > 276 && z < 396 && land.villageR(x, z) > 1.14 && !land.fieldAt(x, z) && land.riverAt(x, z) > 5 && p > 2.4 && drift > 0.1 && R() < 0.42) put('capim', x, z, 0.75 + R() * 0.4, 0.5 + R() * 0.3); });
  // the fields, in rows along the slope
  for (const f of FIELDS) { const [rx, rz, k] = f.kind === 1 ? [0.72, 1.15, 'maize'] : f.kind === 2 ? [1.05, 1.25, 'manioc'] : [3.6, 3.4, 'banana']; for (let z = f.z - f.rz * 1.1; z < f.z + f.rz * 1.1; z += rz as number) for (let x = f.x - f.rx * 1.1; x < f.x + f.rx * 1.1; x += rx as number) { const a = x + (R() - 0.5) * (rx as number) * 0.4, b = z + (R() - 0.5) * 0.16 + noise2(x * 0.08, f.z) * 0.8; if (land.fieldAt(a, b) !== f.kind || land.pathAt(a, b) < 2.3 || R() < 0.05) continue; put(k as Plant, a, b, (f.kind === 3 ? 0.95 : 0.85) + R() * 0.32); } }
  for (const [x, z] of [[-24, 424], [-42, 436], [41, 456], [44, 459], [25, 474], [-37, 474], [-51, 456], [-10, 484], [23, 411], [-24, 410]] as const) if (!inHouse(x, z, -1)) put('banana', x, z, 0.95 + R() * 0.25);
  // a kitchen garden and flowers against some of the houses
  for (let i = 0; i < 260; i++) { const a = R() * 6.283, d = 0.86 + R() * 0.1, x = VILLAGE.x + Math.sin(a) * VILLAGE.rx * d, z = VILLAGE.z + Math.cos(a) * VILLAGE.rz * d; if (z > 486 || Math.abs(x) < 6 || inHouse(x, z, 0.2) || land.pathAt(x, z) < 2) continue; put(R() < 0.4 ? 'heliconia' : R() < 0.5 ? 'fern' : R() < 0.5 ? 'manioc' : 'taioba', x, z, 0.65 + R() * 0.4); }

  const flora = buildFlora(spots, dens); group.add(flora.group);
  o.progress(0.76, 'Growing the grass'); await pause();
  const grassAt = (x: number, z: number) => { if (land.riverAt(x, z) < 0.9 || land.steepAt(x, z) > 1.05) return 0; const vr = land.villageR(x, z), p = land.pathAt(x, z), n = fbm(x * 0.1, z * 0.1, 2);
    if (vr < 1.12 && z < 495) { const e = vr + n * 0.3; return e < 0.8 || inHouse(x, z, 0.4) || p < 2 ? 0 : (e - 0.8) * 1.6; } if (land.fieldAt(x, z)) return n > 0.24 ? 0.2 : 0; const edge = Math.min(1, Math.max(0, (p + n * 0.9 - 1.15) / 1.6)); return edge * Math.max(0, 0.86 + n * 0.5 - land.canopyAt(x, z) * 0.98); };
  const grass = buildTurf(H, grassAt, o.quality === 'high' ? 1400 : o.quality === 'medium' ? 800 : 420); group.add(grass.group);

  // what stops a walker: the trunks (as unseen posts) and the map's edge
  { const pos: number[] = [], idx: number[] = [], S = 6; for (const t of trunks) { const y = H(t.x, t.z), b = pos.length / 3; for (let i = 0; i < S; i++) { const a = (i / S) * 6.283; pos.push(t.x + Math.cos(a) * t.r, y - 0.5, t.z + Math.sin(a) * t.r, t.x + Math.cos(a) * t.r, y + 3, t.z + Math.sin(a) * t.r); } for (let i = 0; i < S; i++) { const a = b + i * 2, c = b + ((i + 1) % S) * 2; idx.push(a, a + 1, c, c, a + 1, c + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const m = collide(new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial())); m.visible = false; m.name = 'trunks'; group.add(m);
    const e = 9, w = MAP.x1 - MAP.x0 - e * 2, d = MAP.z1 - MAP.z0 - e * 2, cz = (MAP.z0 + MAP.z1) / 2; for (const [sx, sz, x, z] of [[w, 1, 0, MAP.z0 + e], [w, 1, 0, MAP.z1 - e], [1, d, MAP.x0 + e, cz], [1, d, MAP.x1 - e, cz]]) { const b = collide(new THREE.Mesh(new THREE.BoxGeometry(sx, 160, sz), new THREE.MeshBasicNodeMaterial())); b.position.set(x, 30, z); b.visible = false; group.add(b); } }

  // birds: a loose flock turning over the valley, wings beating
  const birds = (() => { const n = 26, g = new THREE.BufferGeometry(), p = [0, 0, 0.26, 0, 0, -0.24, 0.62, 0, -0.1, 0, 0, 0.26, -0.62, 0, -0.1, 0, 0, -0.24]; g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('ph', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, () => R() * 6.28), 1)); const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, color: 0x14120f }); m.positionNode = positionLocal.add(vec3(0, abs(positionLocal.x).mul(sin(time.mul(11).add(attribute('ph', 'float') as N))).mul(0.55), 0)); void float; const im = new THREE.InstancedMesh(g, m, n); im.frustumCulled = false; group.add(im); const me = Array.from({ length: n }, () => [R() * 1.2, 20 + R() * 34, R() * 9, 0.85 + R() * 0.4]), d = new THREE.Object3D(); return (t: number) => { me.forEach(([a0, r, y, s], i) => { const a = t * 0.13 * s + a0; d.position.set(-4 + Math.cos(a) * r * 1.6 + Math.sin(t * 0.05) * 30, 47 + y + Math.sin(a * 2.3) * 3, 246 + Math.sin(a) * r * 1.4); d.rotation.set(0, -a, -0.35); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }); im.instanceMatrix.needsUpdate = true; }; })();
  // motes: seed and pollen lit by the sun by day, fireflies by night
  const motes = new Particles(150, true, true); group.add(motes.mesh); let mt = 0, T = 0, raid = false, night = 0;

  console.info('[palmares]', { buildMs: Math.round(performance.now() - t0), plants: Object.fromEntries(Object.entries(spots).map(([k, v]) => [k, v.length])) });
  const start: Place = PLACES[0];
  return {
    group, land, flora, village, water, grass, places: PLACES, falls: V(FALLS_X, 9, 249),
    spawn: { position: V(-30, H(-30, 47) + 0.05, 47), yaw: start.yaw },
    heightAt: H, waterAt: land.waterAt,
    surfaceAt(x: number, z: number): 'water' | 'stone' | 'dirt' | 'grass' | 'leaves' { const w = land.waterAt(x, z); if (w !== null && w > H(x, z)) return 'water'; if (land.riverAt(x, z) < 2) return 'stone'; if (land.pathAt(x, z) < 1.6 || (land.villageR(x, z) < 0.85 && z < 494)) return 'dirt'; return land.canopyAt(x, z) > 0.4 ? 'leaves' : 'grass'; },
    setRaid(on: boolean) { raid = on; village.setRaid(on); }, setNight(k: number) { night = k; },
    update(dt: number, cam: THREE.PerspectiveCamera) {
      T += dt; updateWind(dt, raid ? 0.75 : 0.42); flora.update(cam); grass.update(cam.position); water.update(dt, cam); village.update(dt, cam); birds(T);
      mt += dt * 16; while (mt > 1) { mt--; const a = Math.random() * 6.28, r = 2 + Math.random() * (night ? 22 : 11), x = cam.position.x + Math.cos(a) * r, z = cam.position.z + Math.sin(a) * r, y = Math.max(H(x, z) + 0.3 + Math.random() * 2.6, cam.position.y - 3), c = night ? new THREE.Color(0.55, 0.95, 0.2).multiplyScalar(0.9) : new THREE.Color().copy(sunU.col.value).multiplyScalar(0.3 * sunU.amt.value); motes.emit({ pos: V(x, y, z), vel: V((Math.random() - 0.5) * 0.3 + 0.1, (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.3), color: c, size: night ? 0.075 : 0.026 + Math.random() * 0.02, life: 4 + Math.random() * 3 }); } motes.update(dt, cam);
    },
  };
}
export type Palmares = Awaited<ReturnType<typeof buildPalmares>>;
void hash2;
