/** dirt-lab.html: one bend of dirt road on its own (dirtRoad.ts, the TSL dirt material, the loose stones), to judge it without loading the region.
 *  ?wet=0..1 &pool=0..1 &cam=chase|low|top */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { initKTX2 } from './ktx2';
import { cliffSurfaces, cliffSurfacesReady } from './cliffSurfaces';
import { dirtStones, layDirt, type DirtStation } from './dirtRoad';
import { createApexDirtRoadTslMaterial } from './tsl/worldTsl';

const q = new URLSearchParams(location.search), num = (k: string): number => Number(q.get(k) ?? 0);
const r = new THREE.WebGPURenderer({ antialias: true }); await r.init();
r.setSize(innerWidth, innerHeight); r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; document.body.appendChild(r.domElement);
initKTX2(r as unknown as Parameters<typeof initKTX2>[0]);
await cliffSurfacesReady();
const cs = cliffSurfaces(); if (!cs) throw new Error('no scans');
const scene = new THREE.Scene(), wet = num('wet'), sky = new THREE.Color(wet > 0.3 ? 0x8d979f : 0x9fc0e6); scene.background = sky; scene.fog = new THREE.Fog(sky, 60, 260);
// a plain sky to reflect, as the game's own image-based light gives: pale at the horizon, darker overhead, soil below
{ const H = 128, W = 256, a = new Float32Array(4 * W * H), lo = new THREE.Color(0x5a4a36), hi = sky.clone().multiplyScalar(0.55);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = (y + 0.5) / H * 2 - 1, c = v < 0 ? lo : sky.clone().lerp(hi, v); a.set([c.r, c.g, c.b, 1], (y * W + x) * 4); }
  const t = new THREE.DataTexture(Uint16Array.from(a, (v) => THREE.DataUtils.toHalfFloat(v)), W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; scene.environment = t; scene.environmentIntensity = 0.9; }
scene.add(new THREE.HemisphereLight(wet > 0.3 ? 0xb9c4cc : 0xbfd8ff, 0x6b5a40, wet > 0.3 ? 1.5 : 0.9));
const sun = new THREE.DirectionalLight(0xfff0d8, wet > 0.3 ? 0.7 : 3.4); sun.position.set(-30, 22, 40); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 140 }); scene.add(sun);
const mat = (kind: 'road' | 'verge'): THREE.Material => createApexDirtRoadTslMaterial({ kind, dirt: cs.dirt.diff, grass: cs.grass.diff, groundNrm: cs.groundNrm, wet: uniform(wet), pool: uniform(num('pool')), polygonOffsetFactor: 0, polygonOffsetUnits: 0 });
const st: DirtStation[] = Array.from({ length: 40 }, (_, i) => {
  const z = i * 5, x = 9 * Math.sin(z / 45), h = 0.9 * Math.sin(z / 22), dx = 0.2 * Math.cos(z / 45), l = Math.hypot(dx, 1), nx = 1 / l, nz = -dx / l;
  return { l: [x + nx * 2.8, h, z + nz * 2.8], m: [x, h + 0.08, z], r: [x - nx * 2.8, h, z - nz * 2.8], s: i * 5.05 + 200, k: 1 };
});
const d = layDirt(st), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2)); g.setIndex(d.idx); g.computeVertexNormals();
const road = new THREE.Mesh(g, mat('road')); road.receiveShadow = true; scene.add(road);
const land = new THREE.PlaneGeometry(160, 260, 80, 260); land.rotateX(-Math.PI / 2); land.translate(0, 0, 100);
for (let i = 0, P = land.attributes.position; i < P.count; i++) P.setY(i, 0.9 * Math.sin(P.getZ(i) / 22) - 0.06);
land.computeVertexNormals(); const gm = cs.grass.diff.clone(); gm.repeat.set(60, 100); gm.wrapS = gm.wrapT = THREE.RepeatWrapping; gm.needsUpdate = true;
const field = new THREE.Mesh(land, new THREE.MeshStandardMaterial({ map: gm, roughness: 1 })); field.receiveShadow = true; scene.add(field);
dirtStones.add(st); dirtStones.mesh.castShadow = true; scene.add(dirtStones.mesh);
const cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 500), c = q.get('cam') ?? 'chase', at = (z: number): number => 9 * Math.sin(z / 45), hy = (z: number): number => 0.9 * Math.sin(z / 22);
if (c === 'low') { cam.position.set(at(30) + 0.3, hy(30) + 0.55, 30); cam.lookAt(at(37), hy(37), 37); } else if (c === 'top') { cam.position.set(at(38), hy(38) + 6, 34); cam.lookAt(at(39), hy(39), 39); } else { cam.position.set(at(24), hy(24) + 2.1, 24); cam.lookAt(at(42), hy(42) + 0.4, 42); }
sun.target.position.set(at(45), 0, 45); sun.position.add(sun.target.position); scene.add(sun.target);
let n = 0; r.setAnimationLoop(() => { dirtStones.update(cam.position.x, cam.position.y, cam.position.z, wet); r.render(scene, cam); if (++n === 20) document.title = 'ready'; });
