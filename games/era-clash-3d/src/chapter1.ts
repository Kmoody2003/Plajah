import { bakeArchitectureLightPaced } from './core/architectureLight';
// Chapter I, "Smoke Over the Valley" (The coastal villages): the shore where the wakō land, the village road
// with its storehouses burning and the watchtower bell, then the climb to the hilltop of the Kyoto Dusk painting
// (stage-japan.webp): the wooden platform, the five-storey pagoda and the cherry trees, with the painting itself
// hung as the far backdrop. +Z runs up the valley; sea level is y = 0.
import { SHRINE, SHRINE_TRAIL } from './shrine';
import { CAMP_SPOTS } from './camps';
import * as THREE from 'three/webgpu';
import { wind } from './core/wind';
import { color, positionWorld, normalize, mix, smoothstep, vertexColor, texture, uv, vec2, vec3, time, sin, float, instancedBufferAttribute, uniform, normalMap } from 'three/tsl';
import { collide } from './core/collision';
import { uvMaterial, sheetMaterial, pbr, HIRES, textureTier } from './core/materials';
import { Forest, type TreeSpot, type Species } from './core/forest';
import { rng } from './core/kit';
import { buildTerrain, tileTerrain, rippleNormals, type Splat, snowOver, softPuddle } from './ground';
import { Ocean, type OceanTier } from './core/ocean';
import { Wake } from './core/wake';
import { FloatingDebris } from './core/buoyancy';
import { buildGrassField, type GrassField } from './grassField';
import { buildVillage, boxGeo, type Village } from './village';
import { buildLandmarks } from './landmarks';
import { buildOtsu, OTSU, type Otsu } from './otsu';
import { buildCanal } from './canal';
import { buildChannel, makeWater, SEA_Y, setSeaSurface, type ChannelSpec, type Water, type Channel } from './waterways';
import { buildHillside, type Hillside } from './hillside';
import { buildCastle, rimDistance } from './castle';
import { sengokuSurfaces, weatherBuilding } from './buildingWeather';
import { TownKit } from './townKit';
import { joinTown } from './core/townBatch';
import { kura, torii } from './outworksKit';
import { builtMaterial, WOODS } from './builtSurfaces';
import { kirizuma, skirtRoof, walls, type Surf } from './sengokuKit';
import { buildCastleHill, castleHillCut, castleRoadAt, TEMPLE, type CastleHill } from './castleHill';
import { buildUndergrowth, type Undergrowth } from './undergrowth';
import { buildForestFloor } from './forestFloor';
import { buildRoadStones } from './roadStones';
import { buildGroundScatter } from './groundScatter';
import { buildRiver, riverCut, riverAt, COAST_DZ, RIVER_TOP, type River } from './river';
import { flowPart } from './flowAssets';

export interface Fire { group: THREE.Group; flames: THREE.Mesh[]; smoke: THREE.Mesh[]; seed: number; size: number; raid: boolean }
export interface Section { name: string; zMin: number; zMax: number; spawn: THREE.Vector3[] }
export interface Chapter1World {
  group: THREE.Group;
  /** The building kit's surfaces (sengokuKit.ts), for the parts the campaign moves: the ōtemon's leaves. */
  surfaces: Record<Surf, THREE.Material>;
  grass: GrassField | null;
  /** What's underfoot at (x, z): dust rises off dirt, mud and puddles splash (main.ts). */
  /** what the soft ground lies on (playkit/world/ground/landWindow.ts) */
  under(x: number, z: number, out: Float32Array): void;
  surfaceAt(x: number, z: number): 'dirt' | 'grass' | 'sand' | 'deck';
  spawn: { position: THREE.Vector3; yaw: number };
  sections: Section[];
  fires: Fire[];
  bell: THREE.Object3D;
  petals: THREE.InstancedMesh;
  /** Quest places (otsu.ts) and the fires on the moored boats. */
  otsu: Otsu;
  boatFires: Fire[];
  /** The residential hill: terraces, temple, lookout (hillside.ts). */
  hill: Hillside;
  /** The signal fire on the lookout's balcony (Fire from the Roofs puts it out). */
  signalFire: Fire;
  /** Where the water is (swimming, rafts), the channel, and the places the rafts start from. */
  water: Water; channel: Channel;
  waterPosts: { x: number; z: number; r: number }[];
  rafts: { p: THREE.Vector3; yaw: number; kind?: 'raft' | 'tenma' }[];
  /** The river through the forest and its road bridge (river.ts). */
  river: River;
  /** The castle on its hill and Hōrin-ji (castleHill.ts): the end of Act I. */
  castleHill: CastleHill;
  /** The forest belt's trees (for the map). */
  treeSpots: { x: number; z: number; r: number }[];
  /** For the map (worldMap.ts): every building footprint, the landings, and the bridges (canal x / channel z). */
  footprints: THREE.Box3[];
  landings: { canal: { p: THREE.Vector3 }[]; channel: { p: THREE.Vector3 }[] };
  bridges: { canal: number[]; channel: number[] };
  /** Ravencrest's ez-tree forest: bake its impostors once the renderer is up, cull it each frame. */
  forest: Forest;
  /** The village's loose props and the villagers' huddles (village.ts). */
  village: Village;
  heightAt(x: number, z: number): number;
  /** The open sea (core/ocean.ts), the foam and spray on it (core/wake.ts), and what floats on it (core/buoyancy.ts). */
  ocean: Ocean; wake: Wake; debris: FloatingDebris;
  /** Decks that move (ships: ships.ts): registered here, heightAt stands on them too. */
  decks: ((x: number, z: number) => number)[];
  /** Light a fire that the caller moves about (a burning ship carries its fires): drawn and lit with the town's. */
  addFire(size: number): Fire;
  /** How much of a fire at a world point shows through the sea mist (0…1), set by naval.ts; null = all of it. */
  fireSeen: ((p: THREE.Vector3) => number) | null;
  update(dt: number, t: number, camera: THREE.Camera): void;
  /** The raid at dusk (look.ts): 0 golden hour → 1 the town burning. Raid fires, embers, lantern glow. */
  setRaid(k: number): void;
}

// The playable ground: the city opens west of the main road (the merchant quarter, the canal; the hillside and the
// west shore follow — docs/era-clash-3d-city-plan.md), the east side stays the valley wall.
const X_MIN = -185, X_MAX = 125, Z_MIN = -120, Z_MAX = 175;
/** The castle hill's terrain tile (z Z_MAX…NORTH_Z1): the road north to the castle and Hōrin-ji (castleHill.ts). */
const NORTH_Z1 = 470;
/** The forest belt's terrain tile (z FOREST_Z0…Z_MIN): the coast moved 400 m south (river.ts COAST_DZ). */
const FOREST_Z0 = -540;
/** The canal across the city (z of its centre line, half its width, its water and its bed), x from WEST to EAST. */
export const CANAL = { z: 42, half: 3.6, water: 0.45, bed: -0.9, west: -158, east: 34 };
/** The channel from the canal to the harbour (waterways.ts): south between the merchant streets, through the water
 *  gate in the Outer Wall, out across the beach to the sea. */
// (outside the gate it hands over to the river at RIVER_TOP, river.ts)
export const CHANNEL: ChannelSpec = { x: -69, half: 3.2, z0: -46, z1: CANAL.z - CANAL.half, bed: -0.9, inner: CANAL.water, sea: RIVER_TOP, gateZ: -36, out: -46 };

/** The residential hillside (city plan phase 3): terraces across x0..x1 up the hill, z0..z1, a riser every `step` m
 *  of height; `lanes` are the stepped lanes up the slope (the grid streets that cross the canal). */
export const HILL = { x0: -152, x1: -58, z0: 50, z1: 128, step: 2.6, lanes: [-86, -120], laneHalf: 1.6 };
const sst = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How terraced the ground is at (x, z): 1 on the hillside's terraces, 0 off it. */
export function hillTerraceK(x: number, z: number) {
  if (x < HILL.x0 || x > HILL.x1 || z < HILL.z0 || z > HILL.z1) return 0;
  const inX = sst(HILL.x0, HILL.x0 + 4, x) * (1 - sst(HILL.x1 - 4, HILL.x1, x));
  const inZ = sst(HILL.z0, HILL.z0 + 3, z) * (1 - sst(HILL.z1 - 3, HILL.z1, z));
  return inX * inZ;
}
/** 1 in a stepped lane (it climbs each riser by a flight of stone steps, not a wall), 0 on the terraces. */
export function hillLaneK(x: number) {
  let lane = 0; for (const l of HILL.lanes) lane = Math.max(lane, 1 - sst(HILL.laneHalf, HILL.laneHalf + 0.6, Math.abs(x - l)));
  return lane;
}
/** The terrace profile within one step (u = 0…1 up the step): flat, then the riser. A riser is a battered stone
 *  wall (steep, the last fifth of the step); in a lane it is a flight of steps (straight, the last 60%). */
export function hillStepShape(u: number, laneK: number) {
  const wall = sst(0.8, 1, u), stair = Math.min(1, Math.max(0, (u - 0.4) / 0.6));
  return wall + (stair - wall) * laneK;
}
/** z of the middle of each terrace riser (where the hill's height crosses (k + 0.9) × step). */
export function hillRisers() {
  const hp = (z: number) => 14.8 * sst(42, 112, z), out: number[] = [];
  for (let k = 0; (k + 0.9) * HILL.step < 14.8; k++) {
    let lo = 42, hi = 112; const want = (k + 0.9) * HILL.step;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (hp(m) < want) lo = m; else hi = m; }
    if (lo > HILL.z0 + 2 && lo < HILL.z1 - 2) out.push(lo);
  }
  return out;
}

const HILL_RISERS = hillRisers();
/** Where the forest opens into glades (> 0.62: no trees; the light shafts stand there). */
const gladeNoise = (x: number, z: number) => Math.sin(x * 0.031 + 1.7) * Math.sin(z * 0.027 - 0.4) + 0.35 * Math.sin(x * 0.09 + z * 0.07);
/** Ground height: sea → beach → village terrace → hill → the painting's hilltop, with valley walls. */
export function heightAt(x: number, z: number): number {
  const ss = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  let y = -2.2 + 3.6 * ss(-100 + COAST_DZ, -62 + COAST_DZ, z);   // the beach climbs out of the sea (400 m south now)
  y += 0.8 * ss(-60, 30, z);                               // the village terrace, gently rising
  // the forest belt between the harbour and the Outer Wall: rolling ground, gentler along the road
  if (z < -55) {
    const fk = (1 - ss(-75, -55, z)) * ss(-450, -420, z), dr = Math.abs(x - roadX(z));
    y += fk * (1.1 + 1.3 * Math.sin(x * 0.041 + z * 0.027) * Math.sin(z * 0.019 - x * 0.013) + 0.6 * Math.sin(x * 0.11 - z * 0.083) + 0.3 * Math.sin(x * 0.31 + z * 0.23))
      * (0.3 + 0.7 * ss(4, 16, dr));
  }
  // the hill — terraced where the residential quarter climbs it (flat terraces behind dry-stone retaining walls,
  // smooth where the stepped lanes go up)
  const hp = 14.8 * ss(42, 112, z), tk = hillTerraceK(x, z);
  let hq = hp;
  if (tk > 0) { const t = hp / HILL.step, f = Math.floor(t); hq = hp + ((f + hillStepShape(t - f, f < HILL_RISERS.length ? hillLaneK(x) : 0)) * HILL.step - hp) * tk; }
  y += hq;
  y += (0.35 * Math.sin(x * 0.11 + z * 0.07) * ss(-70, -40, z) + 0.25 * Math.sin(x * 0.23 - z * 0.13)) * (1 - tk);
  // Follow the bend of the northern valley. Extending the town's east bank
  // through the keep raised a cliff directly against the level courtyard.
  const eastBank = 42 + 65 * ss(175, 350, z);
  const wall = x > 0 ? Math.max(0, x - eastBank) : Math.max(0, -x - 160);
  y += Math.pow(wall, 1.35) * 0.32;                        // the valley side (east), the hills (west)
  // the canal: a stone-banked channel across the city
  if (x > CANAL.west - 2 && x < CANAL.east + 2) {
    const k = ss(CANAL.half + 0.4, CANAL.half - 0.2, Math.abs(z - CANAL.z)) * ss(CANAL.west - 2, CANAL.west + 1, x) * ss(CANAL.east + 2, CANAL.east - 1, x);
    y = y + (CANAL.bed - y) * k;
  }
  // the channel to the harbour (cut down to its bed; never raises the sea floor beyond the beach)
  if (Math.abs(x - CHANNEL.x) < CHANNEL.half + 1 && z > CHANNEL.z0 - 3 && z < CANAL.z) {
    const k = ss(CHANNEL.half + 0.4, CHANNEL.half - 0.2, Math.abs(x - CHANNEL.x)) * ss(CHANNEL.z0 - 3, CHANNEL.z0, z);
    y = Math.min(y, y + (CHANNEL.bed - y) * k);
  }
  y += roadRelief(x, z);
  if (z < CHANNEL.z0 + 2) y = riverCut(x, z, y);   // the river through the forest
  if (z > 160) y = castleHillCut(x, z, y);          // the castle's hill, its road, the temple's terrace
  return y;
}
/**
 * The dirt road's own shape outside the town (harbour → Outer Wall): worn a hand's depth below its shoulders, with
 * long shallow dips, the odd pothole, and a little crown between the wheel tracks. Small — centimetres — but the
 * light catches it, and it's real ground (the player and the collision walk on it). The ruts and creases finer than
 * the terrain grid are drawn in the ground's shading (ground.ts).
 */
export function roadRelief(x: number, z: number) {
  if (z > OTSU.wallZ - 1 || z < -462) return 0;
  const dr = Math.abs(x - roadX(z));
  if (dr > 4.2) return 0;
  const k = 1 - Math.min(1, Math.max(0, (dr - 2.2) / 2.0)) ** 2;      // the travelled width, easing up the shoulders
  const worn = -0.07 * k;
  const dips = 0.045 * Math.sin(z * 0.31 + Math.sin(z * 0.07) * 2) * Math.sin(x * 0.53 + z * 0.11) + 0.03 * Math.sin(z * 0.83 + x * 0.4);
  // potholes: one every ~25 m, a soft bowl off the centre line
  const cell = Math.floor(z / 25), ph = Math.sin(cell * 91.7) * 43758.5453 % 1, pz = cell * 25 + 6 + Math.abs(ph) * 13;
  const px = roadX(pz) + (Math.abs(Math.sin(cell * 17.3) * 1e4 % 1) - 0.5) * 2.4;
  const pd = Math.hypot(x - px, z - pz), pot = pd < 1.4 ? -0.11 * (1 - (pd / 1.4) ** 2) ** 2 : 0;
  return (worn + dips * k) * (dr < 4.2 ? 1 : 0) + pot * k;
}

/** Where the road runs (x for a given z). */
export const roadX = (z: number) => Math.sin(z * 0.028) * 7;

function puffTex(inner: string, outer: string) { return canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62); gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }); }
/** Camera-facing quads drawn as one instanced batch (each Sprite was its own draw call on the iGPU). The
 *  scene keeps plain Object3D placeholders that the effects animate; `sync` copies them in each frame, with a
 *  per-instance fade from `userData.fade`. */
function billboards(tex: THREE.Texture, max: number, o: { additive?: boolean; shade?: any } = {}) {   // eslint-disable-line @typescript-eslint/no-explicit-any
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !o.additive });
  const tx = texture(tex);
  mat.colorNode = o.shade ? tx.rgb.mul(o.shade) : tx.rgb;
  mat.opacityNode = tx.a.mul(instancedBufferAttribute(fade));
  mat.fog = !o.additive;
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, max);
  mesh.frustumCulled = false; mesh.count = 0; mesh.renderOrder = o.additive ? 3 : 2;
  const p = new THREE.Vector3(), s = new THREE.Vector3(), m4 = new THREE.Matrix4();
  return {
    mesh,
    sync(items: THREE.Object3D[], camQ: THREE.Quaternion) {
      let i = 0;
      for (const it of items) {
        if (i >= max) break;
        const par = it.parent;
        const shown = it.visible && (!par || par.visible);
        p.copy(it.position); if (par && par.type !== 'Scene' && par.name !== 'chapter1') p.add(par.position);
        m4.compose(p, camQ, s.set(it.scale.x, it.scale.y, 1));
        mesh.setMatrixAt(i, m4); fade.setX(i, shown ? (it.userData.fade ?? 1) : 0); i++;
      }
      mesh.count = i; mesh.instanceMatrix.needsUpdate = true; fade.needsUpdate = true;
    },
  };
}
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export async function buildChapter1(opts: { oceanTier?: OceanTier } = {}): Promise<Chapter1World> {
  const group = new THREE.Group();
  group.name = 'chapter1';
  const R = rng(1570);

  // ── Sky and the painting as the far backdrop ─────────────────────────────────────────────────
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  const dirY = normalize(positionWorld).y;
  skyMat.colorNode = mix(mix(color(0xe0704a), color(0x9a4a6a), smoothstep(0.0, 0.18, dirY)), color(0x2a2a5a), smoothstep(0.16, 0.55, dirY));
  skyMat.fog = false;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), skyMat);
  sky.name = 'paintedSky';
  sky.renderOrder = -10;
  group.add(sky);
  const paint = await new THREE.TextureLoader().loadAsync('/games/era-clash/assets/stage-japan.webp');
  paint.colorSpace = THREE.SRGBColorSpace;
  // The painting's upper 70% (sky, Fuji, the folded hills) on a 150° arc up the valley, faded at its edges
  // and at its foot into the haze so the 3D hilltop sits in front of it.
  const arc = (150 * Math.PI) / 180, rad = 900, hgt = rad * arc * (0.7 * 1280 / 1920) / 1;
  const backMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false });
  const u2 = uv();
  const edge = smoothstep(0, 0.12, u2.x).mul(smoothstep(1, 0.88, u2.x)).mul(smoothstep(0.0, 0.18, u2.y));
  backMat.colorNode = texture(paint, vec2(u2.x, u2.y.mul(0.7).add(0.3))).rgb.mul(0.92);
  backMat.opacityNode = edge;
  backMat.fog = false;
  const back = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, hgt, 64, 1, true, -arc / 2, arc), backMat);
  back.position.set(0, hgt / 2 - 60, 120);
  back.name = 'paintedBackdrop';
  back.renderOrder = -9;
  group.add(back);

  // ── Terrain and sea (ground.ts): CC0 surfaces blended by area and slope; a sea that mirrors the sky ─────
  const ss = (a0: number, b0: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a0) / (b0 - a0))); return t * t * (3 - 2 * t); };
  const splatAt = (x: number, z: number): Splat => {
    const sand = 1 - ss(-66 + COAST_DZ, -54 + COAST_DZ, z);
    const dr = Math.abs(x - roadX(z)), onRoad = z > -64 + COAST_DZ ? 1 : 0;
    // the river's banks: wet gravel at the water, mud above it
    const rv = z < CHANNEL.z0 + 2 ? riverAt(x, z) : null;
    const bank = rv ? 1 - ss(rv.half + 0.5, rv.half + 3.5, rv.d) : 0;
    // the castle road (packed earth, gravel shoulders) and the temple's raked-gravel court
    const cr = z > 167 && z < 365 ? castleRoadAt(x, z) : null;
    const court = Math.abs(x - TEMPLE.x) < TEMPLE.hw && Math.abs(z - TEMPLE.z) < TEMPLE.hd ? 1 : 0;
    // inside the Outer Wall the town is packed earth wall to wall (the alleys are dirt, not meadow)
    const town = ss(OTSU.wallZ - 1, OTSU.wallZ + 1, z) * (1 - ss(CANAL.z + CANAL.half + 9, CANAL.z + CANAL.half + 13, z)) * (x < roadX(z) ? ss(-164, -158, x) : 1 - ss(28, 32, dr));
    const lastR = HILL_RISERS[HILL_RISERS.length - 1] + 1.4;
    const hillTown = hillTerraceK(x, z) * (1 - ss(lastR - 0.5, lastR + 0.5, z)) * ss(HILL.x0 + 6, HILL.x0 + 9, x);
    const dirt = Math.max((1 - ss(1.6, 2.6, dr)) * onRoad, town, hillTown * 0.85, bank * 0.6, cr ? 1 - ss(2.4, 3.4, cr.d) : 0);
    const gravel = Math.max((ss(1.4, 2.2, dr) * (1 - ss(3.2, 4.4, dr))) * onRoad * 0.9 * (1 - town), rv ? 1 - ss(rv.half - 0.5, rv.half + 1.2, rv.d) : 0, cr ? ss(2.4, 3.2, cr.d) * (1 - ss(3.6, 4.8, cr.d)) : 0, court);
    // the castle's yard (castle.ts): gravel with worn earth (Flow Castle_yard)
    const ctop = z > 320 && Math.hypot(x - 62, z - 400) < 66 ? 1 - ss(-1.5, 0.5, rimDistance(x, z)) : 0;
    if (ctop > 0) { const g2 = gravel + (0.78 - gravel) * ctop, d2 = dirt + (0.22 - dirt) * ctop; return { grass: Math.max(0, 1 - sand - d2 - g2), dirt: d2, gravel: g2, sand }; }
    const grass = Math.max(0, 1 - sand - dirt - gravel);
    return { grass, dirt, gravel, sand };
  };
  const yieldTick = () => new Promise<void>((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));
  const ground = buildTerrain({ xMin: X_MIN, xMax: X_MAX, zMin: Z_MIN, zMax: Z_MAX, segX: X_MAX - X_MIN, segZ: 300, heightAt, splatAt });
  group.add(collide(ground));
  await yieldTick();
  // the forest belt down to the new coast: same x columns, so the two tiles meet vertex for vertex at Z_MIN
  const forestGround = buildTerrain({ sharedMaterial: ground.material, xMin: X_MIN, xMax: X_MAX, zMin: FOREST_Z0, zMax: Z_MIN, segX: X_MAX - X_MIN, segZ: 280, heightAt, splatAt });
  group.add(collide(forestGround));
  await yieldTick();
  const northGround = buildTerrain({ sharedMaterial: ground.material, xMin: X_MIN, xMax: X_MAX, zMin: Z_MAX, zMax: NORTH_Z1, segX: X_MAX - X_MIN, segZ: 236, heightAt, splatAt });
  group.add(collide(northGround));
  if (opts.oceanTier === 'low') {
    for (const terrain of [ground, forestGround, northGround]) tileTerrain(group, terrain);
  }
  await yieldTick();
  // the open sea: a Gerstner swell that builds from the still harbour out into the fog (core/ocean.ts), with the
  // jade shallows and the surf line along the beach
  const ocean = new Ocean({ tier: opts.oceanTier ?? 'medium', level: SEA_Y, shoreZ: -78 + COAST_DZ, openZ: -205 + COAST_DZ, calm: 0.1,
    ripples: rippleNormals(), shallow: { z0: -545, z1: -468, surf0: -479, surf1: -467 } });
  group.add(ocean.mesh);
  setSeaSurface((x, z) => ocean.heightAt(x, z));
  const wake = new Wake(ocean);
  wake.setDry(ocean.dryNode());   // no foam across the boats' floors (the sea's own dry holds)
  group.add(wake.group);

  // The town's surfaces: drawn at real size with their reflectance, relief and roughness (builtSurfaces.ts, tools/arch),
  // shared with the castle's kit and aged by one set of rules (buildingWeather.ts).
  const plaster = weatherBuilding(builtMaterial('shikkui'), 'plaster', { stain: 0.6, flake: 0.42 });
  const kitSurf = sengokuSurfaces({ plaster });
  const wood = kitSurf.wood, darkWood = kitSurf.timber;   // bare weathered timber; posts and beams dark under the eaves
  // kaya thatch (photoreal sheet, tile = 2 m on gableGeo) replaces slate tinted brown
  const thatch = weatherBuilding(sheetMaterial('kaya_thatch', [1, 1]), 'thatch');
  // smoked round-and-pan tiles
  const tile = kitSurf.tile;
  // itabuki board-and-stone roof (tile = 2 m): most machiya, tile kept for castle/temple/kura
  const boardRoof = weatherBuilding(sheetMaterial('itabuki_board_roof', [1, 1]), 'tile', { moss: 0.65 });
  const red = new THREE.MeshStandardNodeMaterial({ color: 0x9a2a1e, roughness: 0.7 });

  const at = (o: THREE.Object3D, x: number, z: number, yaw = 0, lift = 0) => { o.position.set(x, heightAt(x, z) + lift, z); o.rotation.y = yaw; group.add(o); return o; };
  const box = (w: number, h: number, d: number, m: THREE.Material, y = h / 2) => { const b = new THREE.Mesh(boxGeo(w, h, d), m); b.position.y = y; b.castShadow = b.receiveShadow = true; return b; };
  /** A gabled roof (ridge along X). */
  const gable = (w: number, d: number, h: number, m: THREE.Material, over = 0.5) => {
    const s = new THREE.Shape(); s.moveTo(-d / 2 - over, 0); s.lineTo(0, h); s.lineTo(d / 2 + over, 0); s.lineTo(-d / 2 - over, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: w + over * 2, bevelEnabled: false });
    g.translate(0, 0, -(w + over * 2) / 2); g.rotateY(Math.PI / 2);
    const r = new THREE.Mesh(g, m); r.castShadow = true; return r;
  };

  // (the wakō boats no longer lie on the beach: three are met at sea, one is moored at the west pier — naval.ts)

  // ── The village: houses either side of the road ────────────────────────────────────────────────
  const house = (w: number, d: number, burnt = false) => {
    const h = new THREE.Group();
    h.add(box(w, 2.8, d, burnt ? darkWood : wood));
    const roof = gable(w, d, 2.2, burnt ? darkWood : thatch); roof.position.y = 2.8; h.add(roof);
    const door = box(1.1, 1.9, 0.08, darkWood, 0.95); door.position.z = d / 2 + 0.03; h.add(door);
    return collide(h);
  };
  void house;
  // Otsu-no-ura (otsu.ts, village.ts): inside the Outer Wall, the Grand Marketplace (a square on the road with
  // a ring of stalls round a well) and then the Maze of Alleyways (three rows a side, cross-alleys between);
  // the burning storehouses stand in the alleys, the watchtower and the road trees keep their ground.
  const KURA: [number, number][] = [[-11, 4], [12, 17], [-13, 28]];
  // the merchant quarter (west of the main road): four streets running up toward the canal, two cross-streets, a
  // promenade along the canal's south bank and a street along its north bank
  const MERCHANT_STREETS = [
    ...[-52, -86, -120, -152].map((x) => ({ x0: x, z0: OTSU.wallZ + 3, x1: x, z1: CANAL.z - CANAL.half - 1.4 })),
    { x0: -158, z0: -12, x1: -38, z1: -12 }, { x0: -158, z0: 12, x1: -38, z1: 12 },
    { x0: -158, z0: CANAL.z - CANAL.half - 4.6, x1: -36, z1: CANAL.z - CANAL.half - 4.6 },
    // the north bank: one row of small houses under the hill's first retaining wall
    { x0: -156, z0: CANAL.z + CANAL.half + 4.6, x1: -52, z1: CANAL.z + CANAL.half + 4.6, side: 1 as const, off: 3.9, depth: 4.6 },
  ];
  // the residential hill (hillside.ts): terraces, stepped lanes, the temple and the lookout on the crown
  const stoneMat = weatherBuilding(builtMaterial('ishigaki', { scale: 0.62, detail: 'granite' }), 'stone');
  const flagMat = uvMaterial('stone_tiles_02', [1, 1], { tint: 0xc8c0b4 });
  const lacquer = weatherBuilding(builtMaterial('timber', { tint: WOODS.red, rough: 1.25, bump: 0.6 }), 'timber', { silver: 0.08, moss: 0, stain: 0.35 });
  const kit = new TownKit(kitSurf, heightAt, opts.oceanTier !== 'low');
  const hill = buildHillside({ spec: HILL, risers: hillRisers(), heightAt, mats: { wood, darkWood, plaster, tile, stone: stoneMat, flags: flagMat, lacquer, kit } });
  group.add(hill.group);
  // the end of Act I: the castle on its hill and Hōrin-ji beside its road (castleHill.ts)
  const castleHill = buildCastleHill({ heightAt, mats: { stone: stoneMat, plaster, wood, darkWood, tile, lacquer, thatch, kit } });
  group.add(castleHill.group);
  await yieldTick();
  const castle = buildCastle(kitSurf, { near: opts.oceanTier !== 'low' });
  group.add(castle.keep, castle.bailey);
  castleHill.trees.push(...castle.trees);
  await yieldTick();
  const PLAZA = { x: roadX(OTSU.plaza.z), z: OTSU.plaza.z, r: OTSU.plaza.r };
  // the merchant town's houses: earthen tsuchikabe (clay and straw); the castle, the temple and the
  // kura keep the white lime plaster
  const earth = weatherBuilding(builtMaterial('shikkui', { tint: [0.47, 0.39, 0.3], rough: 1.25, bump: 1.6 }), 'plaster', { flake: 0.1, stain: 0.6 });
  // and their dark timber: weathered overlapping shitami-ita boards (tools/arch); sumi-black stays on kura and castle
  const shitami = weatherBuilding(builtMaterial('timber', { tint: [0.21, 0.165, 0.122] }), 'timber', { silver: 0.35, moss: 0.1 });
  const village = await buildVillage({
    rest: yieldTick, heightAt, roadX, mats: { wood, darkWood: shitami, plaster: earth, thatch, tile, boardRoof, kit },
    z0: OTSU.wallZ + 3, z1: OTSU.townZ1, rows: [7.6, 15.8, 24.2], plaza: PLAZA, huddleZ: [OTSU.plaza.z, 8, 31],
    streets: [...MERCHANT_STREETS, ...hill.streets], keepOutRect: hill.keepOutRect,
    keepOut: (x, z, r) => (Math.abs(z - CANAL.z) < CANAL.half + 1.4 + r && x > CANAL.west - 3 && x < CANAL.east + 3)
      || (Math.abs(x - CHANNEL.x) < CHANNEL.half + 1.4 + r && z > CHANNEL.z0 && z < CHANNEL.z1 + 2),
    avoid: [
      ...KURA.map(([x, z]) => ({ x: roadX(z) + x, z, r: 4.6 })),
      { x: roadX(36) + 6, z: 36, r: 3.4 },
      { x: -22, z: 14, r: 2 }, { x: 22, z: -18, r: 2 }, { x: -26, z: -34, r: 2 },
    ],
  });
  group.add(village.group);
  await yieldTick();
  const quayMat = weatherBuilding(builtMaterial('ishigaki', { scale: 0.8, detail: 'granite' }), 'stone');   // quay and mole faces
  const otsu = buildOtsu({ heightAt, roadX, village, waterGate: { x: CHANNEL.x, hw: CHANNEL.half + 2.9 }, mats: { wood, darkWood, plaster, tile, stone: stoneMat, quay: quayMat, kit } });
  group.add(otsu.group);
  await yieldTick();
  // the canal and its bridges: the main road and the three inner streets of the grid cross it
  const canal = buildCanal({ spec: CANAL, heightAt, mats: { stone: stoneMat, wood, darkWood, kit },
    bridges: [{ x: roadX(CANAL.z), width: 7.2 }, ...[-52, -86, -120].map((x) => ({ x, width: 4.2 }))],
    junction: { x: CHANNEL.x, half: CHANNEL.half },
    landings: [{ x: -140, side: 1 }, { x: -104, side: -1 }, { x: -60, side: -1 }, { x: -28, side: 1 }, { x: 18, side: -1 }] });
  group.add(canal.group);
  const channel = buildChannel({ spec: CHANNEL, heightAt, mats: { stone: stoneMat, wood, darkWood, plaster, tile, kit },
    bridges: [-12, 12, CANAL.z - CANAL.half - 4.6], landings: [{ z: -25, side: 1 }, { z: 0, side: -1 }, { z: 24, side: 1 }] });
  group.add(channel.group);
  const river = buildRiver({ heightAt, roadX, mats: { wood, darkWood, stone: stoneMat, kit } });
  group.add(river.group);
  const water = makeWater({ canal: CANAL, channel: CHANNEL, heightAt });
  /** The ground anything walks on: the terrain, or a bridge deck over the canal. */
  // ships' decks (ships.ts) register here once they're afloat: anything placed by height stands on them
  const decks: ((x: number, z: number) => number)[] = [];
  const groundAt = (x: number, z: number) => {
    let y = Math.max(heightAt(x, z), canal.deckAt(x, z), channel.deckAt(x, z), river.deckAt(x, z));
    for (let i = 0; i < decks.length; i++) y = Math.max(y, decks[i](x, z));
    return y;
  };
  // the landmarks of the reference shots: the volcano, the castle on its hill, forested hills between
  const landmarks = buildLandmarks({ compact: opts.oceanTier === 'low', inner: { xMin: X_MIN, xMax: X_MAX, zMin: FOREST_Z0, zMax: NORTH_Z1 }, heightAt });
  group.add(landmarks.group);
  await yieldTick();

  // ── The street: big irregular flagstones wall to wall through the town, with kerb stones (the shots) ───
  const STREET_Z0 = OTSU.wallZ - 3, STREET_Z1 = OTSU.masugata.z1, STREET_W = 4.7;
  {
    const nz = Math.round((STREET_Z1 - STREET_Z0) / 0.5), nx = 10;
    const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nz; j++) {
      const z = STREET_Z0 + (j / nz) * (STREET_Z1 - STREET_Z0), cx = roadX(z);
      for (let i = 0; i <= nx; i++) {
        const x = cx - STREET_W + (i / nx) * STREET_W * 2;
        pos.push(x, heightAt(x, z) + 0.05, z); uvs.push(x / 3.2, z / 3.2);
      }
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
    // the cobbles, with puddles lying in their low spots (the scan's own displacement), patchy across the town:
    // dark, mirror-smooth water that catches the sky by day and the fires at dusk; damp rims round each one
    const stMat = uvMaterial('cobblestone_large_01', [1, 1], { tint: 0xc8bcae });
    {
      const CB = pbr('cobblestone_large_01');
      const disp = texture(CB.ard, uv()).b;
      const patch = texture(pbr('aerial_grass_rock').diff, positionWorld.xz.mul(1 / 14)).rgb.dot(vec3(0.33, 0.33, 0.33));
      // pools in scattered hollows (the water stands over the stones), elsewhere only the joints hold water
      const pool = smoothstep(0.125, 0.165, patch);                                  // (linear values: ~10% of the street)
      const fill = pool.mul(0.7).add(0.38);                                         // how high the water stands here
      const water = smoothstep(fill.sub(0.04), fill.sub(0.12), disp);            // under the waterline → puddle
      const damp = smoothstep(fill.add(0.14), fill.sub(0.04), disp).mul(smoothstep(0.07, 0.13, patch).mul(0.7).add(0.3));
      const base = stMat.colorNode as ReturnType<typeof vec3>;
      stMat.colorNode = mix(mix(base, base.mul(0.62), damp), base.mul(0.22), water);
      stMat.roughnessNode = mix(mix(stMat.roughnessNode as ReturnType<typeof float>, float(0.35), damp), float(0.04), water);
      stMat.normalNode = normalMap(mix(texture(CB.nor, uv()).rgb, vec3(0.5, 0.5, 1), water));   // still water lies flat
    }
    snowOver(stMat);
    const street = new THREE.Mesh(g, stMat);
    street.receiveShadow = true; group.add(street);
    // kerb stones along both edges
    const kerbMat = uvMaterial('japanese_stone_wall', [0.6, 0.6], { tint: 0xb0aaa0 });
    const n = Math.round((STREET_Z1 - STREET_Z0) / 0.95);
    const kerb = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.2, 0.9), kerbMat, n * 2);
    const m4k = new THREE.Matrix4(), qk = new THREE.Quaternion();
    let k = 0;
    for (let j = 0; j < n; j++) for (const sd of [-1, 1]) {
      const z = STREET_Z0 + j * 0.95 + 0.47, x = roadX(z) + sd * (STREET_W + 0.17);
      qk.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan(Math.cos(z * 0.028) * 0.028 * 7) + (R() - 0.5) * 0.06);
      m4k.compose(new THREE.Vector3(x, heightAt(x, z) + 0.07, z), qk, new THREE.Vector3(1, 0.8 + R() * 0.4, 1)); kerb.setMatrixAt(k++, m4k);
    }
    kerb.castShadow = kerb.receiveShadow = true; group.add(kerb);
    // the market square, paved wall to wall
    const disc = new THREE.CircleGeometry(PLAZA.r + 3.2, 48).rotateX(-Math.PI / 2);
    const dp = disc.attributes.position as THREE.BufferAttribute, du = disc.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < dp.count; i++) { const x = dp.getX(i) + PLAZA.x, z = dp.getZ(i) + PLAZA.z; dp.setXYZ(i, x, heightAt(x, z) + 0.045, z); du.setXY(i, x / 3.2, z / 3.2); }
    disc.computeVertexNormals();
    const sq = new THREE.Mesh(disc, street.material); sq.receiveShadow = true; group.add(sq);
    // the forecourt under the keep: big dressed stone flags, wall to wall
    const C = OTSU.forecourt, gx = roadX(OTSU.otemonZ), fw = C.half * 2 - 1.2, fd = C.z1 - C.z0 + 2.2;
    const fg = new THREE.PlaneGeometry(fw, fd, 36, 40).rotateX(-Math.PI / 2);
    const fp = fg.attributes.position as THREE.BufferAttribute, fu = fg.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < fp.count; i++) { const x = fp.getX(i) + gx, z = fp.getZ(i) + (C.z0 + C.z1) / 2; fp.setXYZ(i, x, heightAt(x, z) + 0.05, z); fu.setXY(i, x / 2.4, z / 2.4); }
    fg.computeVertexNormals();
    const flagMat = uvMaterial('stone_tiles_02', [1, 1], { tint: 0xc8c0b4 }); snowOver(flagMat);
    const flags = new THREE.Mesh(fg, flagMat); flags.receiveShadow = true; group.add(flags);
    // the masugata's floor: the same flags
    const M = OTSU.masugata, mg = new THREE.PlaneGeometry(M.half * 2 - 1, M.z1 - M.z0 + 1, 18, 14).rotateX(-Math.PI / 2);
    const mp = mg.attributes.position as THREE.BufferAttribute, mu = mg.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < mp.count; i++) { const x = mp.getX(i) + gx, z = mp.getZ(i) + (M.z0 + M.z1) / 2; mp.setXYZ(i, x, heightAt(x, z) + 0.06, z); mu.setXY(i, x / 2.4, z / 2.4); }
    mg.computeVertexNormals();
    const mflags = new THREE.Mesh(mg, flags.material); mflags.receiveShadow = true; group.add(mflags);
  }

  // ── Cooking smoke: soft white plumes rising from the town's roofs and leaning with the wind ─────────
  const steamTex = puffTex('rgba(236,226,212,0.38)', 'rgba(236,226,212,0)');
  // (one instanced batch for all of them: up to 20 plumes of 5)
  const steamShade = uniform(1.0);
  const steamBoard = billboards(steamTex, 100, { shade: steamShade });
  group.add(steamBoard.mesh);
  const steamItems: THREE.Object3D[] = [];
  const plumes = village.smoke.slice(0, 20).map((p, i) => {
    const sprites: THREE.Object3D[] = [];
    for (let k = 0; k < 5; k++) { const sp = new THREE.Object3D(); sp.position.copy(p); sprites.push(sp); steamItems.push(sp); }
    return { p, sprites, seed: i * 1.7 };
  });
  // the raiders' plunder on the beach: crates and barrels hauled off the boats
  for (const [x, z] of ([[-10, -72], [-8.5, -71], [-11, -70.5], [12, -75], [13.5, -74], [6, -70], [-4, -68], [16, -71]] as const).map(([a, b]) => [a, b + COAST_DZ])) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.62, 0.7).translate(0, 0.31, 0), wood); m.castShadow = true;
    m.position.set(x, heightAt(x, z), z); m.rotation.y = R() * 3; village.props.push({ mesh: m, kind: 'crate' });
  }
  for (const [x, z] of ([[-6, -73], [9, -72], [14, -69]] as const).map(([a, b]) => [a, b + COAST_DZ])) {
    const m = village.props.find((p) => p.kind === 'barrel')?.mesh.clone() as THREE.Mesh | undefined;
    if (m) { m.position.set(x, heightAt(x, z), z); village.props.push({ mesh: m, kind: 'barrel' }); }
  }

  // ── The storehouses (kura) the raiders fired: white walls, dark tile, burning ───────────────────
  const fires: Fire[] = [];
  // Fire light: a fixed pool of three point lights that never switch on or off, only move to the nearest fires and
  // fade. (Turning a light's visibility on or off changes the scene's light set, and every lit material in the
  // scene recompiles its shader: a freeze of up to seconds each time the nearest fires changed.)
  const firePool = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff8a3a, 0, 22, 1.6); group.add(l); return l; });
  const puff = (inner: string, outer: string) => canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62); gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
  // a flame: a tongue of fire that fades to nothing well inside the card (no square edges): a hot core low
  // down, a licking body drawn as stacked soft blobs narrowing upward
  const flameTex = canvasTex(128, 256, (g) => {
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 9; k++) {
      const y = 206 - k * 19, r = 46 - k * 4.2, x = 64 + Math.sin(k * 1.9) * k * 1.6;
      const gr = g.createRadialGradient(x, y, 1, x, y, r);
      const a = 0.42 - k * 0.03;
      gr.addColorStop(0, k < 3 ? `rgba(255,236,170,${a + 0.2})` : `rgba(255,150,60,${a})`); gr.addColorStop(0.55, `rgba(230,90,30,${a * 0.6})`); gr.addColorStop(1, 'rgba(160,30,10,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  });
  const flameBoard = billboards(flameTex, 300, { additive: true });
  const smokeBoard = billboards(puff('rgba(40,32,34,0.55)', 'rgba(40,32,34,0)'), 320);
  group.add(smokeBoard.mesh, flameBoard.mesh);
  const flameItems: THREE.Object3D[] = [], smokeItems: THREE.Object3D[] = [];
  const fire = (x: number, z: number, size: number, raid = false, lift = 0) => {
    const g = new THREE.Group();
    const flames: THREE.Mesh[] = [], smoke: THREE.Mesh[] = [];
    for (let i = 0; i < 7; i++) {
      const f = new THREE.Object3D() as THREE.Mesh; flameItems.push(f);
      f.scale.set(1.8 * size, 3.4 * size, 1);
      f.position.set((R() - 0.5) * 2.4 * size, 1.6 * size, (R() - 0.5) * 2 * size); flames.push(f); g.add(f);
    }
    for (let i = 0; i < 8; i++) { const s = new THREE.Object3D() as THREE.Mesh; smoke.push(s); g.add(s); smokeItems.push(s); }
    at(g, x, z, 0, lift);
    if (raid) g.visible = false;
    fires.push({ group: g, flames, smoke, seed: R() * 10, size, raid });
  };
  for (const [x, z] of KURA) {
    const kx = roadX(z) + x;
    kura(kit.at(new THREE.Matrix4().makeRotationY(x < 0 ? Math.PI / 2 : -Math.PI / 2).setPosition(kx, heightAt(kx, z), z)), 5, 4, 3.7);
    fire(roadX(z) + x, z, 1.1);
  }

  // ── The raid's fires (they catch as dusk falls, setRaid): roofs along the street, stalls in the square, a dock
  //    warehouse, a beached boat, the gate's outworks, a samurai gate. Their smoke climbs into tall columns. ───
  const RAID_FIRES: [number, number, number, number][] = [   // x, z, size, lift (a roof fire sits up on the roof)
    [roadX(2) + 7.6, 2, 1.2, 4.2], [roadX(13) - 7.6, 13, 1.0, 4.2], [roadX(24) + 7.6, 24, 1.3, 4.4], [roadX(38) - 7.6, 38, 1.1, 4.2],
    [PLAZA.x + 6, PLAZA.z + 3, 0.8, 0], [PLAZA.x - 5.5, PLAZA.z - 4, 0.75, 0],
    [-31.5, -56.5 + COAST_DZ, 1.5, 6.2], [roadX(-40) - 8, -40, 0.8, 0], [roadX(-10) + 1.5, -10, 0.55, 0],
    [roadX(70) + 6.4, 70, 0.9, 1.2], [roadX(91) - 6.4, 91, 0.8, 1.0],
  ];
  for (const [x, z, s, lift] of RAID_FIRES) fire(x, z, s, true, lift);
  const sb = hill.spots.brazier;
  fire(sb.x, sb.z, 0.45, false, sb.y - heightAt(sb.x, sb.z));
  const signalFire = fires[fires.length - 1];
  const boatFires = otsu.spots.boats.map((b) => { fire(b.boat.x, b.boat.z, 0.75, false, b.boat.y + 0.4 - heightAt(b.boat.x, b.boat.z)); return fires[fires.length - 1]; });
  // embers: one instanced draw, swirling up round the camera
  const emberMat = new THREE.MeshBasicNodeMaterial({ color: 0xffa040, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  emberMat.colorNode = vec3(2.6, 1.15, 0.35);
  const EMBERS = 280;
  const embers = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.06, 0.06), emberMat, EMBERS);
  embers.frustumCulled = false; embers.visible = false; embers.count = 0;
  const ev = Array.from({ length: EMBERS }, () => ({ p: new THREE.Vector3((R() - 0.5) * 36, R() * 16, (R() - 0.5) * 36), s: 0.5 + R() * 1.2, ph: R() * 6, k: 0.5 + R() }));
  group.add(embers);
  let raidK = 0;

  // ── The watchtower and its bell, where the village road meets the hill ───────────────────────
  const tower = new THREE.Group();
  for (const [px, pz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) { const p = box(0.3, 7, 0.3, darkWood, 3.5); p.position.x = px; p.position.z = pz; tower.add(p); }
  const deck = box(3.6, 0.25, 3.6, wood, 6.2); tower.add(deck);
  {   // braced on all four sides, a rail round the deck, a thatched roof on its plates
    const S = kit.at(new THREE.Matrix4().makeTranslation(roadX(36) + 6, heightAt(roadX(36) + 6, 36), 36), { tile: thatch });
    for (let s = 0; s < 4; s++) {
      const T = (g: THREE.BufferGeometry) => S(g.applyMatrix4(new THREE.Matrix4().makeRotationY(s * Math.PI / 2)), 'timber');
      for (const y of [1.9, 4.0, 6.0, 8.5]) T(boxGeo(3.1, 0.18, 0.16).translate(0, y, 1.4));
      for (const r of [-1, 1]) T(boxGeo(0.1, 3.35, 0.08).rotateZ(r * 0.95).translate(0, 2.95, 1.44));
      T(boxGeo(3.6, 0.08, 0.08).translate(0, 7.2, 1.74)); T(boxGeo(3.6, 0.06, 0.06).translate(0, 6.8, 1.74));
      T(boxGeo(0.26, 1.7, 0.26).translate(1.4, 7.7, 1.4));   // the posts run on up to the roof
    }
    S(boxGeo(0.2, 0.2, 2.8).translate(0, 8.4, 0), 'timber');   // the bell's beam
    kirizuma(S, 3.0, 3.0, 8.6, 0.6, 1.7, { verge: 0.55, gable: 'timber', thatch: 0.4 });
  }
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 0.9, 16, 1, true), new THREE.MeshStandardNodeMaterial({ color: 0x8a6a2a, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide }));
  bell.position.y = 7.6; tower.add(bell);
  // Kenne's Flow temple bell (flowAssets.ts) hangs in its place: a child of the stand-in, which goes invisible
  void flowPart('temple_bell', 'bell', { fit: 1.05 }).then((b) => { (bell.material as THREE.Material).visible = false; bell.add(b); }, (e) => console.warn('[eraclash3d] watchtower kept its bell', e));
  at(collide(tower), roadX(36) + 6, 36);

  // ── The torii at the foot of the climb ──────────────────────────────────────────────────────────
  torii(kit.at(new THREE.Matrix4().makeRotationY(-0.7).setPosition(22, heightAt(22, 140), 140), { timber: lacquer }));   // on the path to the mountain shrine (the pagoda)

  // (The painting's wooden viewing deck and its railings are gone: the castle approach's masugata and forecourt
  //  stand on the hilltop now — otsu.ts.)

  // ── The five-storey pagoda behind the platform, off to the right as in the painting ────────────
  const pagoda = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const w = 7.2 - i * 0.95, y = i * 3.4;
    // (sengokuKit.ts) three bays a side in red posts and white plaster, bracket courses, a balcony rail, wide eaves
    const S = kit.at(new THREE.Matrix4().makeTranslation(26, heightAt(26, 152) + y, 152), { timber: lacquer, board: lacquer });
    if (!i) { S(boxGeo(9.4, 2.4, 9.4).translate(0, -0.85, 0), 'stone', { solid: true }); }
    const y0 = i ? -0.35 : 0.35;
    walls(S, w, w, y0, 2.62, { board: 0.4, frame: true, solid: i === 0, windows: [2, 2, 2, 2], win: [w * 0.15, 0.8] });
    S(boxGeo(w + 0.4, 0.2, w + 0.4).translate(0, 2.5, 0), 'timber'); S(boxGeo(w + 0.95, 0.16, w + 0.95).translate(0, 2.68, 0), 'timber');
    for (const s of [-1, 1]) {
      S(boxGeo(w * 0.24, 1.8, 0.08).translate(0, y0 + 1.0, s * (w / 2 + 0.05)), 'wood'); S(boxGeo(0.08, 1.8, w * 0.24).translate(s * (w / 2 + 0.05), y0 + 1.0, 0), 'wood');
      if (i) { S(boxGeo(w + 0.7, 0.08, 0.08).translate(0, 0.55, s * (w / 2 + 0.34)), 'timber'); S(boxGeo(0.08, 0.08, w + 0.7).translate(s * (w / 2 + 0.34), 0.55, 0), 'timber'); }
    }
    skirtRoof(S, w, w, 2.72, 1.75, i < 4 ? 0.42 : w / 2, { soffit: 'timber', lift: 0.4 });
  }
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 7, 8), new THREE.MeshStandardNodeMaterial({ color: 0x4a4a52, metalness: 0.6, roughness: 0.4 }));
  spire.position.y = 5 * 3.4 + 3.5; pagoda.add(spire);
  at(collide(pagoda), 26, 152);
  await yieldTick();
  // every kit part is in: merge them, then bake sky light and shade into the town, its relief and the temple together
  kit.merge(); await yieldTick();
  await bakeArchitectureLightPaced([village.group, otsu.group, hill.group, castleHill.group, canal.group, channel.group, river.group, kit.group, kit.relief],
    [wood, darkWood, plaster, earth, shitami, stoneMat, tile, boardRoof, thatch, lacquer, quayMat, kitSurf.stone, kitSurf.quoin, kitSurf.board, kitSurf.ridge], yieldTick);
  kit.finish(); group.add(kit.group);
  joinTown([village.group, otsu.group, hill.group, castleHill.group, canal.group, channel.group, river.group, kit.group], group);

  // ── Trees: Ravencrest's ez-tree forest (core/forest.ts) with the shots' species. Flowering cherries on the
  //    hill, round the hilltop, along the road and in the samurai yards; umbrella pines in the yards and full 3D
  //    on the valley walls; baked impostors over the far hills and round the castle. ────────────────────
  const forest = new Forest();
  const treeSpots: { x: number; z: number; r: number }[] = [];
  const noTrees = new URLSearchParams(location.search).has('notrees');
  if (!noTrees) {
    await forest.init();
    const V = (x: number, z: number, lift = 0) => new THREE.Vector3(x, heightAt(x, z) + lift, z);
    const cherries: [number, number, number][] = [[-30, 150, 8.5], [30, 160, 7.5], [-24, 104, 7],
      [-20, 78, 6], [-22, 14, 6], [22, -18, 5.5], [-26, -34, 6]];
    const near: TreeSpot[] = cherries.map(([x, z, h]) => ({ p: V(x, z), h: h * 1.1, species: 'cherry' as const }));
    for (const t of canal.cherries) near.push({ p: V(t.x, t.z), h: t.h * 1.1, species: 'cherry' });
    for (const t of hill.trees) near.push({ p: V(t.x, t.z), h: t.blossom ? t.h * 1.1 : t.h * 1.15, species: t.blossom ? 'cherry' : 'umbrella' });
    for (const t of castleHill.trees) near.push({ p: V(t.x, t.z), h: t.blossom ? t.h * 1.1 : t.h * 1.15, species: t.blossom ? 'cherry' : 'umbrella' });
    for (const t of otsu.yardTrees) near.push({ p: V(t.x, t.z), h: t.blossom ? t.h * 1.1 : t.h * 1.15, species: t.blossom ? 'cherry' : 'umbrella' });
    // the valley walls: about two in five full 3D (the nearest rank), the rest impostors like the far hills
    const wallFar: TreeSpot[] = [];
    const hillSpecies = (t: { x: number; y: number; z: number }) => {
      const r = Math.abs(Math.sin(t.x * 12.9898 + t.z * 78.233) * 43758.5453) % 1;
      if (t.y > 34) return r < 0.6 ? 'umbrella' : 'pine';
      if (t.y > 12) return r < 0.5 ? 'pine' : r < 0.78 ? 'umbrella' : r < 0.9 ? 'oak' : 'ash';
      return r < 0.35 ? 'pine' : r < 0.55 ? 'umbrella' : r < 0.8 ? 'oak' : r < 0.92 ? 'ash' : 'aspen';
    };
    landmarks.treeNear.forEach((t, i) => {
      const spot = { p: new THREE.Vector3(t.x, t.y + 0.3, t.z), h: t.h * (hillSpecies(t) === 'pine' ? 1.35 : 1), species: hillSpecies(t) as Species };
      if (Math.abs(t.x) < 56 && i % 5 < 3) near.push(spot); else wallFar.push(spot);
    });
    forest.plant(near, { umbrella: 1 }, 1570, opts.oceanTier === 'low' ? 34 : Forest.nearDist);
    // ── The forest belt between the harbour and the Outer Wall (docs/era-clash-3d-forest-road.md): dense mixed
    //    woods of oak, ash, pine and umbrella pine, cherries and aspens by the river, glades where the noise opens
    //    them; the road and the river keep clear, and the fields before the wall are open.
    const belt: TreeSpot[] = [];
    const hr = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
    for (let z = -448; z < -66; z += 5.2) for (let x = -158; x < 40; x += 5.2) {
      const px = x + (hr(x, z) - 0.5) * 4.4, pz = z + (hr(z, x) - 0.5) * 4.4;
      const dr = Math.abs(px - roadX(pz));
      if (dr < 6.5 + hr(px, 3) * 3) continue;                                    // the road
      const glade = gladeNoise(px, pz);
      if (glade > 0.62) continue;                                               // glades
      if (pz > -90 && hr(px, pz) < 0.75) continue;                              // thinning toward the fields
      const rv = riverAt(px, pz); if (rv && rv.d < rv.half + 2.2) continue;     // the river
      if (pz > -470 && pz < -440 && px > -60 && px < 0) continue;               // the harbour's back
      if (Math.hypot(px - SHRINE.x, pz - SHRINE.z) < SHRINE.clear || CAMP_SPOTS.some((c) => Math.hypot(px - c.x, pz - c.z) < c.clear)) continue;   // the archangel's glade, the raiders' camps
      if (SHRINE_TRAIL.some(([tx, tz]) => Math.hypot(px - tx, pz - tz) < 3)) continue;   // the lantern trail
      const r = hr(px * 1.3, pz * 0.7);
      const byWater = rv && rv.d < rv.half + 9;
      const sp: Species = byWater ? (r < 0.35 ? 'cherry' : r < 0.7 ? 'aspen' : 'ash') : r < 0.3 ? 'oak' : r < 0.52 ? 'pine' : r < 0.7 ? 'ash' : r < 0.86 ? 'umbrella' : r < 0.95 ? 'aspen' : 'dead';
      belt.push({ p: new THREE.Vector3(px, heightAt(px, pz) - 0.1, pz), h: (sp === 'pine' ? 13 : sp === 'cherry' ? 7 : 10) * (0.8 + hr(pz, px) * 0.5), species: sp });
    }
    forest.plant(belt, { oak: 1 }, 4471, opts.oceanTier === 'low' ? 22 : 32);   // dense: 3D only close by, the baked impostors beyond
    for (const t of belt) treeSpots.push({ x: t.p.x, z: t.p.z, r: t.h * 0.28 });
    // ── The castle hill and its ridge (the castle-hill tile, z Z_MAX…NORTH_Z1): pine woods to the walls, as in
    //    Kenne's Flow refs (Castle_of_Otsu-no-ura_view, I01, I07), where the tile had stood bare. The castle road, the
    //    keep's hilltop, the temple court and every building on the hill stay clear; the valley floor too.
    const ridge: TreeSpot[] = [];
    const hillFoot = castleHill.footprints.map((b) => b.clone().expandByScalar(3));
    for (let z = Z_MAX + 4; z < NORTH_Z1 - 2; z += 5.6) for (let x = X_MIN + 2; x < X_MAX - 2; x += 5.6) {
      const px = x + (hr(x, z + 9) - 0.5) * 4.6, pz = z + (hr(z + 9, x) - 0.5) * 4.6;
      const y = heightAt(px, pz);
      if (y < 18.5) continue;                                                    // the valley floor and the forecourt
      if (Math.hypot(px - 62, pz - 400) < 76 && rimDistance(px, pz) < 9) continue;   // the castle's hilltop and the foot of its stone
      if (castleRoadAt(px, pz).d < 7 + hr(px, 5) * 3) continue;                  // the road up
      if (Math.abs(px - TEMPLE.x) < TEMPLE.hw + 5 && Math.abs(pz - TEMPLE.z) < TEMPLE.hd + 5) continue;
      if (hillFoot.some((b) => px > b.min.x && px < b.max.x && pz > b.min.z && pz < b.max.z)) continue;
      if (gladeNoise(px, pz) > 0.7) continue;                                    // the odd clearing
      // the opening's crane up the keep (opening.ts beat 0 shot 1: C−(52,92) → C−(42,74)) climbs through here: no trunk in its lens
      { const t = THREE.MathUtils.clamp(((px - 10) * 10 + (pz - 308) * 18) / 424, 0, 1); if (Math.hypot(px - 10 - 10 * t, pz - 308 - 18 * t) < 16) continue; }
      const r = hr(px * 0.9, pz * 1.7);
      const sp: Species = y > 40 ? (r < 0.55 ? 'umbrella' : 'pine') : r < 0.42 ? 'pine' : r < 0.72 ? 'umbrella' : r < 0.86 ? 'oak' : r < 0.95 ? 'ash' : 'cherry';
      ridge.push({ p: new THREE.Vector3(px, y - 0.15, pz), h: (sp === 'pine' ? 14 : sp === 'cherry' ? 7 : 10.5) * (0.78 + hr(pz, px * 2) * 0.5), species: sp });
    }
    forest.plant(ridge, { pine: 1 }, 9133, opts.oceanTier === 'low' ? 22 : 32);
    for (const t of ridge) treeSpots.push({ x: t.p.x, z: t.p.z, r: t.h * 0.28 });
    forest.plantFar([...wallFar, ...landmarks.treeFar.filter((t) => !(t.z > 160 && t.z < 470 && t.x < 125 && t.x > -185)).map((t) => ({ p: new THREE.Vector3(t.x, t.y + 0.3, t.z), h: t.h * (hillSpecies(t) === 'pine' ? 1.35 : 1), species: hillSpecies(t) as Species }))], ['umbrella']);
  }
  group.add(forest.group);

  // ── Drifting petals, carried round the camera ──────────────────────────────────────────────────
  const petalMat = new THREE.MeshBasicNodeMaterial({ color: 0xf6c1cf, side: THREE.DoubleSide });
  const petals = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.045), petalMat, 360);
  petals.frustumCulled = false;
  const pv = Array.from({ length: 360 }, () => ({ p: new THREE.Vector3((R() - 0.5) * 40, R() * 14, (R() - 0.5) * 40), s: 0.6 + R() * 0.8, ph: R() * 6 }));
  group.add(petals);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const _tmpPos = new THREE.Vector3(), _tmpScale = new THREE.Vector3();

  // ── Sections: the warband fights its way shore → village → hilltop ─────────────────────────────
  const sections: Section[] = [
    // the dock fight: raiders come off the quay, out of the warehouses and up the beach
    { name: "Fisherman's Harbour", zMin: -100 + COAST_DZ, zMax: OTSU.wallZ, spawn: [new THREE.Vector3(-26, 0, -64 + COAST_DZ), new THREE.Vector3(-38, 0, -65 + COAST_DZ), new THREE.Vector3(-6, 0, -66 + COAST_DZ), new THREE.Vector3(-17, 0, -60 + COAST_DZ)] },
    // on the road and in the square: the rows either side are solid
    { name: 'The Grand Marketplace', zMin: OTSU.wallZ, zMax: OTSU.otemonZ, spawn: [new THREE.Vector3(roadX(-2) + 1, 0, -2), new THREE.Vector3(roadX(30) + 1.2, 0, 30), new THREE.Vector3(roadX(41) - 1.2, 0, 41)] },
    { name: 'The Castle Forecourt', zMin: OTSU.otemonZ + 6, zMax: 166, spawn: [otsu.spots.forecourt.clone().add(new THREE.Vector3(0, 0, 4)), otsu.spots.forecourt.clone().add(new THREE.Vector3(8, 0, 9)), otsu.spots.forecourt.clone().add(new THREE.Vector3(-8, 0, 8))] },
  ];
  for (const s of sections) for (const p of s.spawn) p.y = Math.max(heightAt(p.x, p.z), p.z < -60 + COAST_DZ && p.z > -72 + COAST_DZ && p.x < -12 && p.x > -48 ? 1.45 : -Infinity);

  // ── Grass blades (grassField.ts): everywhere the meadow is, but never under a building, on a road or a cliff ─
  const blocked: THREE.Box3[] = [...village.footprints, ...otsu.footprints, ...canal.footprints, ...hill.footprints, ...channel.footprints, ...river.footprints, ...castleHill.footprints, ...castle.yard];
  // the archangel's glade and the raiders' camp keep their floors clear of logs, boulders and ferns
  blocked.push(new THREE.Box3(new THREE.Vector3(SHRINE.x - 6, -50, SHRINE.z - 7), new THREE.Vector3(SHRINE.x + 6, 80, SHRINE.z + 7)));
  for (const c of CAMP_SPOTS) blocked.push(new THREE.Box3(new THREE.Vector3(c.x - 9, -50, c.z - 9), new THREE.Vector3(c.x + 9, 80, c.z + 9)));
  group.updateMatrixWorld(true);
  for (const o of group.children) {
    if (o === ground || !o.userData.collide) continue;
    const b0 = new THREE.Box3().setFromObject(o); if (b0.isEmpty() || b0.max.x - b0.min.x > 60) continue;
    blocked.push(b0.expandByScalar(0.5));
  }
  // footprints bucketed on an 8 m grid: each blade checks a handful of boxes, not all ~400
  const BG = 8, bgrid = new Map<number, THREE.Box3[]>(), bkey = (i: number, j: number) => i * 100003 + j;
  for (const b0 of blocked) {
    for (let i = Math.floor(b0.min.x / BG); i <= Math.floor(b0.max.x / BG); i++) for (let j = Math.floor(b0.min.z / BG); j <= Math.floor(b0.max.z / BG); j++) {
      const k = bkey(i, j); (bgrid.get(k) ?? bgrid.set(k, []).get(k)!).push(b0);
    }
  }
  const none: THREE.Box3[] = [];
  const blockedNear = (x: number, z: number) => bgrid.get(bkey(Math.floor(x / BG), Math.floor(z / BG))) ?? none;
  const grassAt = (x: number, z: number) => {
    if (z > STREET_Z0 - 1 && z < STREET_Z1 + 1 && Math.abs(x - roadX(z)) < STREET_W + 1.2) return 0;   // the paved town
    if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 3.5) return 0;   // the market square
    const sp = splatAt(x, z); if (sp.grass < 0.3) return 0;
    const slope = Math.hypot(heightAt(x + 0.5, z) - heightAt(x - 0.5, z), heightAt(x, z + 0.5) - heightAt(x, z - 0.5));
    if (slope > 0.95) return 0;
    for (const b0 of blockedNear(x, z)) if (x > b0.min.x && x < b0.max.x && z > b0.min.z && z < b0.max.z) return 0;
    // under the canopy the grass thins out to a forest floor (the ferns take over: undergrowth.ts)
    return sp.grass * (1 - Math.min(1, slope / 0.95) * 0.5) * (1 - 0.8 * canopy(x, z));
  };
  // ── The forest floor (undergrowth.ts, forestFloor.ts): a canopy map from the trees, then ferns, flowering shrubs,
  //    wildflowers and irises round the camera; logs, boulders, mist and light shafts laid once ─────────────────
  const CAN = 4, canopyGrid = new Map<number, number>(), ck = (i: number, j: number) => i * 100003 + j;
  for (const t of treeSpots) for (let i = Math.floor((t.x - 6) / CAN); i <= Math.floor((t.x + 6) / CAN); i++) for (let j = Math.floor((t.z - 6) / CAN); j <= Math.floor((t.z + 6) / CAN); j++) {
    const d = Math.hypot(i * CAN + CAN / 2 - t.x, j * CAN + CAN / 2 - t.z); if (d > 6.5) continue;
    canopyGrid.set(ck(i, j), (canopyGrid.get(ck(i, j)) ?? 0) + (1 - d / 6.5));
  }
  const canopy = (x: number, z: number) => Math.min(1, (canopyGrid.get(ck(Math.floor(x / CAN), Math.floor(z / CAN))) ?? 0) / 1.6);
  const riverEdge = (x: number, z: number) => { if (z > CHANNEL.z0 + 2) return Infinity; const r = riverAt(x, z); return r ? r.d - r.half : Infinity; };
  const roadD = (x: number, z: number) => { const a = Math.abs(x - roadX(z)); if (z > 167 && z < 365) return Math.min(a, castleRoadAt(x, z).d); return a; };
  const builtOver = (x: number, z: number) => { for (const b0 of blockedNear(x, z)) if (x > b0.min.x && x < b0.max.x && z > b0.min.z && z < b0.max.z) return true; return false; };
  const wild = (x: number, z: number) => (z < OTSU.wallZ - 4 || (z > 168 && hillTerraceK(x, z) === 0)) && splatAt(x, z).sand < 0.3 ? 1 : 0;
  const undergrowth: Undergrowth | null = new URLSearchParams(location.search).has('noplants') ? null
    : buildUndergrowth({ heightAt, canopy, riverEdge, roadD, blocked: builtOver, wild,
      dirtRoad: (x, z) => { if (z > OTSU.wallZ - 2 || z < -462) return false; const r = riverAt(x, z); return !(r && r.d < r.half + 3); } }, opts.oceanTier === 'low');
  if (undergrowth) group.add(undergrowth.group);
  await yieldTick();
  const stones = new URLSearchParams(location.search).has('nostones') ? null : buildRoadStones({ heightAt, roadX,
    skip: (x, z) => { const r = z < CHANNEL.z0 + 2 ? riverAt(x, z) : null; return !!(r && r.d < r.half + 2.5) || builtOver(x, z); } });
  if (stones) group.add(stones.group);
  // the ground's volume everywhere else: grit, pebbles and stones on the town's dirt, the castle yard, the shoulders
  //    (buildings' own footprints only: the collider boxes builtOver adds span whole yards and lanes)
  const houses = [...village.footprints, ...otsu.footprints, ...canal.footprints, ...hill.footprints, ...channel.footprints, ...castleHill.footprints, ...castle.buildings];
  const HG = 8, hgrid = new Map<number, THREE.Box3[]>();
  for (const b0 of houses) for (let i = Math.floor(b0.min.x / HG); i <= Math.floor(b0.max.x / HG); i++) for (let j = Math.floor(b0.min.z / HG); j <= Math.floor(b0.max.z / HG); j++) {
    const k = i * 100003 + j; (hgrid.get(k) ?? hgrid.set(k, []).get(k)!).push(b0);
  }
  const underHouse = (x: number, z: number) => (hgrid.get(Math.floor(x / HG) * 100003 + Math.floor(z / HG)) ?? []).some((b0) => x > b0.min.x && x < b0.max.x && z > b0.min.z && z < b0.max.z);
  const scatter = new URLSearchParams(location.search).has('nostones') ? null : buildGroundScatter({ heightAt, splatAt,
    skip: (x, z) => { if (heightAt(x, z) < SEA_Y + 0.15) return true; const r = z < CHANNEL.z0 + 2 ? riverAt(x, z) : null; return !!(r && r.d < r.half + 1.5) || underHouse(x, z); } });
  if (scatter) group.add(scatter.group);
  await yieldTick();
  group.add(buildForestFloor({
    area: { x0: -158, x1: 40, z0: -445, z1: -60 }, sunDir: new THREE.Vector3(120, -60, -260),
    place: { heightAt, riverEdge, glade: (x, z) => THREE.MathUtils.clamp((gladeNoise(x, z) - 0.45) / 0.4, 0, 1),
      free: (x, z, r) => roadD(x, z) > r + 4 && riverEdge(x, z) > r + 0.5 && !builtOver(x, z) && canopy(x, z) < 0.95 + 0 * r },
  }));
  // What the soft ground lies on (softGround.ts): the terrain exactly as its triangles stand, how bare the earth is, whether snow can settle, and the road's ruts
  // and hollows as real dips. Paving is no earth, but snow lies on it; under a roof and under water there is neither.
  const tiles3 = [forestGround, ground, northGround].map((m) => { const g = m.geometry as THREE.PlaneGeometry, P = g.attributes.position, n = g.parameters; return { p: P.array, n: g.attributes.normal.array, s: g.attributes.splat.array, z0: P.getZ(0), dx: n.width / n.widthSegments, dz: n.height / n.heightSegments, cols: n.widthSegments, rows: n.heightSegments, z1: P.getZ(P.count - 1) }; });
  const under = (x: number, z: number, out: Float32Array) => {
    out.fill(0); const t = z < tiles3[0].z1 ? tiles3[0] : z < tiles3[1].z1 ? tiles3[1] : tiles3[2];
    if (x <= X_MIN || x >= X_MAX || z <= FOREST_Z0 || z >= NORTH_Z1) { out[0] = -50; return; }
    const u = (x - X_MIN) / t.dx, v = (z - t.z0) / t.dz, i = Math.min(t.cols - 1, Math.floor(u)), j = Math.min(t.rows - 1, Math.floor(v)), fx = u - i, fz = v - j;
    const a = j * (t.cols + 1) + i, b = a + t.cols + 1, c = b + 1, d = a + 1;      // three's plane: each cell is cut from b to d
    const upper = fx + fz <= 1, o = upper ? a : c, w1 = upper ? fz : 1 - fx, w2 = upper ? fx : 1 - fz, w0 = 1 - w1 - w2, pick = (q: ArrayLike<number>, k: number, e: number) => q[o * k + e] * w0 + q[b * k + e] * w1 + q[d * k + e] * w2;
    const ny = Math.max(0.2, pick(t.n, 3, 1)); out[0] = pick(t.p, 3, 1); out[1] = -pick(t.n, 3, 0) / ny; out[2] = -pick(t.n, 3, 2) / ny;
    const steep = Math.hypot(out[1], out[2]), level = 1 - ss(0.45, 0.8, steep); if (level <= 0) return;
    if (water.depthAt(x, z) > 0) return;
    const square = Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 2;   // (the market square counts as a footprint, for the grass; it is open to the sky)
    const roofed = !square && underHouse(x, z), paved = (z > STREET_Z0 - 0.2 && z < STREET_Z1 + 0.2 && Math.abs(x - roadX(z)) < STREET_W + 0.4) || Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 3.2 || (Math.abs(x - roadX(OTSU.otemonZ)) < OTSU.forecourt.half && z > OTSU.masugata.z0 - 1 && z < OTSU.forecourt.z1 + 1.5);
    const dirt = pick(t.s, 4, 1), stones = pick(t.s, 4, 2), sand = pick(t.s, 4, 3), country = z > -462 && z < STREET_Z0 ? 1 : 0;
    out[3] = paved || roofed ? 0 : Math.min(1, (dirt + stones) * 1.25) * level; out[6] = stones / Math.max(0.01, dirt + stones); out[4] = roofed ? 0 : level * (1 - sand * 0.8) * (1 - 0.3 * dirt * country);
    if (country && out[3] > 0) { const r = x - roadX(z), ar = Math.abs(r), rut = Math.exp(-(((ar - 0.85) / 0.26) ** 2)); if (ar < 3.2) { out[5] = -0.026 * rut * out[3] - 0.022 * softPuddle(x, z); out[1] -= 0.026 * rut * out[3] * -2 * (ar - 0.85) / (0.26 * 0.26) * Math.sign(r); } }
  };
  const params0 = new URLSearchParams(location.search);
  const grass: GrassField | null = params0.has('nograss') ? null : buildGrassField(heightAt, grassAt, Number(params0.get('grass')) || (opts.oceanTier === 'low' ? 1400 : 2200));
  if (grass) group.add(grass.group);

  // flotsam: what the raid has already broken drifts in the harbour; burning ships add to it (naval.ts)
  const debris = new FloatingDebris(ocean, { wood: uvMaterial('japanese_cedar_planks', [1, 1], { tint: 0x8a7a64 }), dark: uvMaterial('black_painted_planks', [1, 1], { tint: 0x5a544e }) });
  group.add(debris.group);
  for (const [x, z, k] of [[-8, -505, 0], [-4, -509, 2], [-52, -500, 4], [12, -515, 0], [-12, -526, 3], [-36, -512, 1], [26, -540, 5]] as const) debris.place(new THREE.Vector3(x, SEA_Y, z), k);
  let fireSeen: ((p: THREE.Vector3) => number) | null = null;
  const SZ = -66 + COAST_DZ, spawn = { position: new THREE.Vector3(roadX(SZ), heightAt(roadX(SZ), SZ), SZ), yaw: 0 };

  return {
    under,
    surfaceAt: (x: number, z: number) => {
      if (Math.max(canal.deckAt(x, z), channel.deckAt(x, z), river.deckAt(x, z)) > heightAt(x, z) + 0.05) return 'deck' as const;
      const sp = splatAt(x, z);
      return sp.sand > 0.5 ? 'sand' as const : sp.dirt + sp.gravel > 0.5 ? 'dirt' as const : 'grass' as const;
    },
    group, surfaces: kitSurf, grass, spawn, sections, fires, bell, petals, heightAt: groundAt, village, forest, otsu, boatFires, hill, signalFire, water, channel,
    ocean, wake, debris, decks,
    addFire(size: number) { fire(0, 0, size); const f = fires[fires.length - 1]; f.group.position.set(0, -50, 0); return f; },
    get fireSeen() { return fireSeen; }, set fireSeen(f) { fireSeen = f; },
    waterPosts: [...canal.posts, ...channel.posts, ...river.posts, ...otsu.posts], river, treeSpots, castleHill,
    // for the map (worldMap.ts / places.ts)
    footprints: blocked, landings: { canal: canal.landings, channel: channel.landings },
    bridges: { canal: [roadX(CANAL.z), -52, -86, -120], channel: [-12, 12, CANAL.z - CANAL.half - 4.6] },
    // rafts: tied up at a canal landing, a channel landing, and drawn up on the beach west of the harbour
    rafts: [
      { p: canal.landings[1].p.clone().add(new THREE.Vector3(1.6, 0, 1.4)), yaw: Math.PI / 2 },
      { p: channel.landings[1].p.clone().add(new THREE.Vector3(1.6, 0, 1.2)), yaw: 0 },
      { p: new THREE.Vector3(-58, SEA_Y, -88 + COAST_DZ), yaw: Math.PI },
      // the tenma Haru's company sets out in, off the pier heads (naval.ts: it is the chapter's first ride)
      { p: new THREE.Vector3(-24, SEA_Y, -108 + COAST_DZ), yaw: Math.PI, kind: 'tenma' },
    ],
    setRaid(k) {
      raidK = THREE.MathUtils.clamp(k, 0, 1);
      for (const f of fires) if (f.raid) f.group.visible = raidK > 0.03;
      embers.visible = raidK > 0.05; embers.count = Math.round(EMBERS * raidK);
      for (const gl of village.glow) gl.mat.emissiveIntensity = gl.base * (1 + raidK * 2.4);
    },
    update(dt, t, camera) {
      ocean.update(dt, camera);
      wake.update(dt, camera);
      debris.update(dt, wind.dir.value as THREE.Vector2, camera.position);
      grass?.update(camera.position);
      undergrowth?.update(camera.position);
      stones?.update(camera.position);
      // (groundScatter follows the rendered camera itself: see groundScatter.ts)
      for (const pl of plumes) pl.sprites.forEach((sp, k) => {
        const ph = ((t * 0.07 + k / pl.sprites.length + pl.seed) % 1);
        sp.position.set(pl.p.x + ph * ph * 7 + Math.sin(t * 0.4 + k + pl.seed) * 0.4, pl.p.y + ph * 14, pl.p.z + ph * 2.5);
        sp.scale.setScalar(0.8 + ph * 6);
        // at dusk the pale cooking smoke goes grey and thin (white puffs would glow against the slate sky)
        sp.userData.fade = Math.min(1, ph * 6) * (1 - ph) * (1 - raidK * 0.55);
      });
      for (const f of fires) {
        if (!f.group.visible) continue;
        const grow = f.raid ? Math.min(1, raidK * 1.4) : 1, s = f.size * grow;
        // raid fires send their smoke up in tall columns (the battle shots)
        const rise = f.raid ? 16 + 26 * raidK : 16, puff = f.raid ? 1 + raidK * 0.9 : 1;
        // through the sea mist a fire is a dull glow that grows as you close on it (naval.ts sets fireSeen)
        const seen = fireSeen ? fireSeen(f.group.position) : 1;
        f.flames.forEach((m, i) => { const k = 0.8 + 0.3 * Math.sin(t * (9 + i) + f.seed + i * 1.7); m.scale.set(1.8 * s * (0.9 + 0.2 * Math.sin(t * 7 + i)), 3.4 * s * k, 1); m.userData.fade = seen; });
        f.smoke.forEach((m, i) => { const ph = ((t * 0.12 + i / f.smoke.length) % 1); m.userData.fade = Math.min(1, ph * 8) * (1 - ph * ph); m.position.set(Math.sin(i * 2.1 + t * 0.3) * 1.2 + ph * 2 * puff, 3 + ph * rise, ph * 3 * puff); m.scale.setScalar((2.5 + ph * 7) * puff * Math.max(0.3, grow)); });
      }
      steamShade.value = 1 - raidK * 0.72;
      const cq = (camera as THREE.Camera).quaternion;
      steamBoard.sync(steamItems, cq); smokeBoard.sync(smokeItems, cq); flameBoard.sync(flameItems, cq);
      // the fires nearest the camera carry the pooled lights (two; the third joins once the town is burning)
      const cpos = camera.position, nLights = raidK > 0.5 ? 3 : 2;
      // Zero-GC top-K fire light selection (avoids per-frame array filter + sort closures).
      let f0: (typeof fires)[number] | null = null, d0 = Infinity;
      let f1: (typeof fires)[number] | null = null, d1 = Infinity;
      let f2: (typeof fires)[number] | null = null, d2 = Infinity;
      for (let i = 0; i < fires.length; i++) {
        const f = fires[i];
        if (!f.group.visible) continue;
        const d = f.group.position.distanceToSquared(cpos);
        if (d < d0) { f2 = f1; d2 = d1; f1 = f0; d1 = d0; f0 = f; d0 = d; }
        else if (d < d1) { f2 = f1; d2 = d1; f1 = f; d1 = d; }
        else if (d < d2) { f2 = f; d2 = d; }
      }
      const picked = [f0, f1, f2];
      firePool.forEach((l, i) => {
        const f = picked[i];
        if (!f || i >= nLights) { l.intensity = 0; return; }
        const g = f.raid ? Math.min(1, raidK * 1.4) : 1;
        l.position.copy(f.group.position); l.position.y += 2.5 * f.size; l.distance = 22 * f.size;
        l.intensity = (26 + 10 * Math.sin(t * 13 + f.seed) * Math.sin(t * 7.3 + f.seed * 2)) * g * (1 + raidK * 0.6);
      });
      // embers (reuse scratch vectors: zero per-frame allocations)
      if (embers.visible) {
        const cp = camera.position, cq = (camera as THREE.Camera).quaternion;
        for (let i = 0; i < embers.count; i++) {
          const v = ev[i];
          v.p.x += Math.sin(t * 1.7 + v.ph) * 0.9 * dt + 0.6 * dt; v.p.y += 1.1 * v.k * dt; v.p.z += Math.cos(t * 1.3 + v.ph * 1.7) * 0.9 * dt;
          if (v.p.y > 16) { v.p.y = -1; v.p.x = (R() - 0.5) * 36; v.p.z = (R() - 0.5) * 36; }
          if (v.p.x < -18) v.p.x += 36; if (v.p.x > 18) v.p.x -= 36; if (v.p.z < -18) v.p.z += 36; if (v.p.z > 18) v.p.z -= 36;
          const fl = 0.6 + 0.4 * Math.sin(t * 9 + v.ph * 3);
          _tmpPos.set(cp.x + v.p.x, cp.y - 3 + v.p.y, cp.z + v.p.z);
          _tmpScale.set(v.s * fl, v.s * fl, 1);
          m4.compose(_tmpPos, cq, _tmpScale);
          embers.setMatrixAt(i, m4);
        }
        embers.instanceMatrix.needsUpdate = true;
      }
      const c = camera.position;
      for (let i = 0; i < pv.length; i++) {
        const v = pv[i];
        v.p.x += (Math.sin(t * 0.7 + v.ph) * 0.4 - 0.9) * dt * v.s; v.p.y -= 0.55 * dt * v.s; v.p.z += Math.cos(t * 0.5 + v.ph) * 0.3 * dt;
        if (v.p.y < -2) { v.p.y = 14; }
        if (v.p.x < -20) v.p.x += 40; if (v.p.x > 20) v.p.x -= 40; if (v.p.z < -20) v.p.z += 40; if (v.p.z > 20) v.p.z -= 40;
        e.set(t * 2 + v.ph, t * 1.3 + v.ph, 0); q.setFromEuler(e);
        _tmpPos.set(c.x + v.p.x, c.y - 4 + v.p.y, c.z + v.p.z);
        m4.compose(_tmpPos, q, one);
        petals.setMatrixAt(i, m4);
      }
      petals.instanceMatrix.needsUpdate = true;
      void dt;
    },
  };
}
