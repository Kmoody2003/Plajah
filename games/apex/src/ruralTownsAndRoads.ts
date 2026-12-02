/**
 * ruralTownsAndRoads.ts — the rural small towns of Ironport's countryside (Kettle Crossing, Section Corners, Maple Ridge, Cedar Creek) and the county roads between them.
 *
 * The plan (streets, gates, lots, driveways, county roads and gravel lanes) is made in ruralTownPlan.ts, around the roads, rails and water already in the world;
 * this file hands its roads to the country network and builds the buildings on its lots (GPU-instanced, ~20 draw calls for all four towns):
 *   - downtown brick storefronts shoulder to shoulder along Main Street, fronts and awnings over the sidewalk;
 *   - the church on its green at the middle of Main Street, a town hall closing a Main Street end that no road leaves from;
 *   - clapboard and timber houses facing their street behind a front yard, each with a driveway; the water tower and the grain elevator / sawmill on service drives.
 */

import * as THREE from 'three';
import { buildRuralArchGlassMaterial, buildRuralArchPbrMaterial, registerRuralOmniFacadeMesh, type RuralArchetypeId } from './library/kit';
import type { Pad } from './pads';
import { lastRuralNetwork, ruralNetwork, type RuralRoadDef, type WorldLine } from './ruralTownPlan';

export { nearRuralTown, RURAL_TOWNS, worldLinesFrom, type RuralRoadDef, type RuralTownDef } from './ruralTownPlan';

/** The rural network's roads (county roads, gravel lanes, town streets, driveways), planned around `world` (the roads and rails already there) and `water`. */
export function buildRuralRoadNetwork(world: WorldLine[] = [], water?: (x: number, z: number) => boolean): RuralRoadDef[] {
  return ruralNetwork(world, water).roads;
}

/** Graded flat pads under the four towns' street grids (passed to carvePads before the terrain is built). */
export function buildRuralTownPads(): Pad[] {
  return lastRuralNetwork().plans.map((p) => ({ ...p.pad }));
}

export interface RuralTownSolid { x: number; z: number; hw: number; hd: number; rot: number; kind: 'building' | 'pillar' }
export interface RuralTownBreakable { x: number; y: number; z: number; kind: 'pole' | 'fence'; radius: number }

export interface RuralTownsResult {
  group: THREE.Group;
  mapProxy: THREE.Group;
  solids: RuralTownSolid[];
  breakables: RuralTownBreakable[];
  counts: Record<string, number>;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function pbr(stem: string, repX = 2, repY = 2, roughness = 0.86, metalness = 0.04, tileMeters = 3.6, tintHex?: number): THREE.MeshStandardMaterial {
  return buildRuralArchPbrMaterial(stem, { repX, repY, roughness, metalness, tileMeters, tintHex });
}

/** Build the four towns' buildings on their planned lots (GPU-instanced). Call after buildRuralRoadNetwork, which makes the plan. */
export function buildRuralTowns(opts: {
  ground: (x: number, z: number) => number;
  /** the courses and the rail sim's tracks and platforms: a lot found blocked here is left empty (and counted as `dropped`, which should stay 0) */
  blocked: (x: number, z: number, r: number) => boolean;
}): RuralTownsResult {
  const group = new THREE.Group();
  group.name = 'RuralSmallTowns';
  const mapProxy = new THREE.Group();
  mapProxy.name = 'RuralTownsMapProxy';
  const solids: RuralTownSolid[] = [];
  const breakables: RuralTownBreakable[] = [];
  const counts: Record<string, number> = { towns: 0, commercial: 0, civic: 0, agriIndustrial: 0, homes: 0, lamps: 0, dropped: 0 };
  let rnd = makeRng(71299);

  const brickMat = pbr('tex-shared-01-red-brick', 3, 2, 0.88, 0.03, 3.2);
  const orangeBrickMat = pbr('tex-shared-03-orange-brick', 3, 2, 0.88, 0.03, 3.2);
  const whiteClapMat = pbr('tex-shared-20-white-clapboard', 3, 2, 0.80, 0.02, 2.8);
  const timberMat = pbr('tex-shared-18-timber-siding', 3, 2, 0.86, 0.02, 3.0);
  const redTimberMat = pbr('tex-shared-19-red-timber', 3, 2, 0.88, 0.02, 3.2);
  const steelMat = pbr('tex-shared-21-corrugated-steel', 2, 2, 0.42, 0.78, 2.8);
  const shingleMat = pbr('tex-shared-22-asphalt-shingle', 3, 2, 0.90, 0.02, 2.6);
  const limestoneMat = pbr('tex-shared-04-limestone', 3, 2, 0.84, 0.03, 3.4);
  const awningMat = pbr('tex-shared-10-terracotta', 2, 1, 0.78, 0.02, 2.4, 0xb83428);
  const waterTowerMat = pbr('tex-shared-14-steel-panel', 2, 2, 0.45, 0.55, 3.8, 0xe2e8ee);
  const trimWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1ece2, roughness: 0.62, metalness: 0.02 });
  const shutterMat = new THREE.MeshStandardMaterial({ color: 0x243b2f, roughness: 0.72, metalness: 0.02 });
  const doorWoodMat = pbr('tex-shared-18-timber-siding', 2, 2, 0.72, 0.04, 2.0, 0x6b4226);
  const signBoardMat = new THREE.MeshStandardMaterial({ color: 0x1d2b3a, roughness: 0.48, metalness: 0.14 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.42, metalness: 0.76 });
  const winGlowMat = buildRuralArchGlassMaterial('blue');
  const lampGlowMat = new THREE.MeshStandardMaterial({ color: 0xfff3cc, emissive: 0xffcb66, emissiveIntensity: 2.0, roughness: 0.25 });

  const brickM: THREE.Matrix4[] = [];
  const oBrickM: THREE.Matrix4[] = [];
  const whiteM: THREE.Matrix4[] = [];
  const timberM: THREE.Matrix4[] = [];
  const redBarnM: THREE.Matrix4[] = [];
  const steelM: THREE.Matrix4[] = [];
  const roofM: THREE.Matrix4[] = [];
  const stoneM: THREE.Matrix4[] = [];
  const awningM: THREE.Matrix4[] = [];
  const winM: THREE.Matrix4[] = [];
  const trimWhiteM: THREE.Matrix4[] = [];
  const shutterM: THREE.Matrix4[] = [];
  const doorWoodM: THREE.Matrix4[] = [];
  const signBoardM: THREE.Matrix4[] = [];
  const gableWhiteM: THREE.Matrix4[] = [];
  const gableTimberM: THREE.Matrix4[] = [];
  const gableRedM: THREE.Matrix4[] = [];
  const towerTankM: THREE.Matrix4[] = [];
  const towerLegM: THREE.Matrix4[] = [];
  const steepleM: THREE.Matrix4[] = [];
  const lampHeadM: THREE.Matrix4[] = [];
  const proxyM: THREE.Matrix4[] = [];
  // UV-locked front facade overlay buckets (hidden until Colab Omni/FLUX 2K rural textures are ingested via v4-manifest.json)
  const omniBuckets: Record<RuralArchetypeId, THREE.Matrix4[]> = {
    rural_storefront_brick: [],
    rural_storefront_diner: [],
    rural_depot_hall: [],
    rural_barn_red: [],
    rural_farmhouse_clapboard: [],
    rural_church_civic: [],
  };

  const lotM = new THREE.Matrix4();
  const pM = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const vP = new THREE.Vector3();
  const vS = new THREE.Vector3();

  const pushLocal = (list: THREE.Matrix4[], lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number): void => {
    eul.set(rx, ry, rz);
    q.setFromEuler(eul);
    pM.compose(vP.set(lx, ly, lz), q, vS.set(sx, sy, sz));
    list.push(lotM.clone().multiply(pM));
  };

  /** Emit a real 3D framed multi-pane architectural window (stone lintel/sill, crisp white backing frame + mullion cross, glass pane, optional wood shutters). */
  const pushFramedWindow = (cx: number, cy: number, cz: number, ry: number, ww: number, wh: number, withShutters = false): void => {
    const c = Math.cos(ry), s = Math.sin(ry);
    const addOff = (list: THREE.Matrix4[], ox: number, oy: number, oz: number, sx: number, sy: number, sz: number): void => {
      pushLocal(list, cx + ox * c + oz * s, cy + oy, cz - ox * s + oz * c, 0, ry, 0, sx, sy, sz);
    };
    // Single outer white sash frame backing + recessed glass pane + central cross mullions (3 trim instances instead of 6!)
    addOff(trimWhiteM, 0, 0, 0.04, ww + 0.22, wh + 0.24, 0.10);
    addOff(winM, 0, 0, 0.08, ww, wh, 0.06);
    addOff(trimWhiteM, 0, 0, 0.115, 0.07, wh, 0.05);
    addOff(trimWhiteM, 0, 0.06, 0.115, ww, 0.07, 0.05);
    // Stone lintel cap on commercial / brick walls
    addOff(stoneM, 0, wh * 0.5 + 0.18, 0.11, ww + 0.34, 0.16, 0.20);
    if (withShutters) {
      const sw = Math.min(0.46, ww * 0.36);
      addOff(shutterM, -ww * 0.5 - sw * 0.5 - 0.10, 0, 0.09, sw, wh + 0.04, 0.07);
      addOff(shutterM, ww * 0.5 + sw * 0.5 + 0.10, 0, 0.09, sw, wh + 0.04, 0.07);
    }
  };

  const place = (x: number, z: number, rot: number): void => {
    lotM.makeTranslation(x, opts.ground(x, z), z).multiply(new THREE.Matrix4().makeRotationY(rot));
  };
  for (const plan of lastRuralNetwork().plans) {
    const town = plan.town;
    counts.towns++;
    for (const lot of plan.lots) {
      if (opts.blocked(lot.x, lot.z, Math.min(lot.hw, lot.hd) * 0.8)) { counts.dropped++; continue; }
      rnd = makeRng(lot.seed);
      place(lot.x, lot.z, lot.rot);
      const { w, d, h } = lot;
      if (lot.kind === 'shop') {
        // ── downtown storefront: front (local +z) on the sidewalk, rich 3D brick pilasters, rhythmic sash windows, cornice, recessed door & signboard ──
        const wallBucket = town.theme === 'timber_woods'
          ? (rnd() > 0.35 ? timberM : brickM)
          : (rnd() > 0.5 ? brickM : oBrickM);
        pushLocal(stoneM, 0, -0.7, 0, 0, 0, 0, w + 0.6, 1.8, d + 0.6);
        pushLocal(wallBucket, 0, h * 0.5, 0, 0, 0, 0, w, h, d);
        pushLocal(omniBuckets[wallBucket === oBrickM ? 'rural_storefront_diner' : 'rural_storefront_brick'], 0, h * 0.5, d * 0.5 + 0.025, 0, 0, 0, w, h, 1);
        for (const px of [-w * 0.5, w * 0.5]) for (const pz of [-d * 0.5, d * 0.5]) pushLocal(stoneM, px, h * 0.5, pz, 0, 0, 0, 0.52, h + 0.2, 0.52);
        pushLocal(stoneM, 0, 4.15, d * 0.5 + 0.08, 0, 0, 0, w + 0.36, 0.28, 0.24);
        pushLocal(stoneM, 0, h + 0.30, 0, 0, 0, 0, w + 0.72, 0.52, d + 0.72);
        pushLocal(wallBucket, 0, h + 0.82, d * 0.5 - 0.28, 0, 0, 0, w + 0.20, 0.72, 0.56);
        pushLocal(signBoardM, 0, 4.72, d * 0.5 + 0.14, 0, 0, 0, w * 0.68, 0.88, 0.14);
        pushLocal(trimWhiteM, 0, 4.72, d * 0.5 + 0.22, 0, 0, 0, w * 0.64, 0.12, 0.04);
        pushLocal(awningM, 0, 3.35, d * 0.5 + 1.15, 0.30, 0, 0, w * 0.88, 0.14, 2.35);
        pushLocal(awningM, 0, 2.86, d * 0.5 + 2.24, 0, 0, 0, w * 0.88, 0.36, 0.08);
        pushLocal(doorWoodM, 0, 1.25, d * 0.5 + 0.05, 0, 0, 0, 1.65, 2.45, 0.14);
        pushLocal(trimWhiteM, 0, 2.68, d * 0.5 + 0.08, 0, 0, 0, 1.85, 0.16, 0.16);
        const bayOff = w * 0.28, bayW = Math.max(2.4, w * 0.28);
        pushFramedWindow(-bayOff, 1.75, d * 0.5, 0, bayW, 2.15, false);
        pushFramedWindow(bayOff, 1.75, d * 0.5, 0, bayW, 2.15, false);
        if (h > 8) {
          const nWin = w > 15 ? 4 : 3;
          for (let wi = 0; wi < nWin; wi++) pushFramedWindow(-w * 0.36 + (wi / Math.max(1, nWin - 1)) * (w * 0.72), 7.15, d * 0.5, 0, 1.45, 2.15, false);
        }
        pushLocal(proxyM, 0, h * 0.5, 0, 0, 0, 0, w, h, d);
        solids.push({ x: lot.x, z: lot.z, hw: w * 0.52, hd: d * 0.52, rot: lot.rot, kind: 'building' });
        counts.commercial++;
      } else if (lot.kind === 'civic' || lot.kind === 'hall') {
        // ── the village church on its green (portico, sealed gables, tall framed windows, steeple), or a brick town hall closing the end of Main Street ──
        const hall = lot.kind === 'hall';
        const bw = hall ? 15 : 13.5, bd = hall ? 13 : 20, bh = hall ? 9 : 8.4, body = hall ? brickM : whiteM, front = bd * 0.5;
        pushLocal(stoneM, 0, -0.6, 0, 0, 0, 0, bw + 1.1, 1.8, bd + 1.6);
        pushLocal(body, 0, bh * 0.5, 0, 0, 0, 0, bw, bh, bd);
        pushLocal(omniBuckets.rural_church_civic, 0, bh * 0.5, front + 0.025, 0, 0, 0, bw, bh, 1);
        if (hall) {
          pushLocal(stoneM, 0, bh + 0.35, 0, 0, 0, 0, bw + 0.8, 0.6, bd + 0.8);                    // stone cornice and a low parapet
          pushLocal(brickM, 0, bh + 1.1, front - 0.3, 0, 0, 0, bw + 0.2, 0.9, 0.6);
          pushLocal(whiteM, 0, bh + 2.6, 0, 0, 0, 0, 3.2, 2.6, 3.2);                               // clock cupola
          pushLocal(steepleM, 0, bh + 5.2, 0, 0, 0, 0, 2.2, 2.8, 2.2);
        } else {
          pushLocal(gableWhiteM, 0, 10.35, 0, 0, 0, 0, bw, 3.9, bd);
          pushLocal(roofM, -3.7, 10.2, 0, 0, 0, 0.52, 8.8, 0.35, bd + 1.2);
          pushLocal(roofM, 3.7, 10.2, 0, 0, 0, -0.52, 8.8, 0.35, bd + 1.2);
          pushLocal(whiteM, 0, 13.6, front - 3.5, 0, 0, 0, 3.8, 6.4, 3.8);
          pushLocal(trimWhiteM, 0, 16.85, front - 3.5, 0, 0, 0, 4.2, 0.35, 4.2);
          pushLocal(steepleM, 0, 21.0, front - 3.5, 0, 0, 0, 2.3, 9.4, 2.3);
        }
        // front portico: stone steps, four white columns, pediment beam and double wood doors
        pushLocal(stoneM, 0, 0.35, front + 1.4, 0, 0, 0, 8.2, 0.75, 2.8);
        for (const colX of [-3.3, -1.2, 1.2, 3.3]) pushLocal(trimWhiteM, colX, 3.4, front + 2.1, 0, 0, 0, 0.42, 5.8, 0.42);
        pushLocal(trimWhiteM, 0, 6.45, front + 1.3, 0, 0, 0, 8.2, 0.55, 2.8);
        pushLocal(doorWoodM, 0, 2.15, front + 0.05, 0, 0, 0, 2.3, 3.3, 0.18);
        for (const sx of [-1, 1]) for (let wz = -bd * 0.33; wz <= bd * 0.34; wz += bd * 0.22) {
          pushFramedWindow(sx * bw * 0.5, 4.4, wz, sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 1.55, hall ? 2.6 : 3.4, false);
        }
        pushLocal(proxyM, 0, hall ? 6 : 10, 0, 0, 0, 0, bw, hall ? 12 : 20, bd);
        solids.push({ x: lot.x, z: lot.z, hw: bw * 0.54, hd: bd * 0.54, rot: lot.rot, kind: 'building' });
        counts.civic++;
      } else if (lot.kind === 'tower') {
        // ── the municipal water tower on its service drive ──
        for (const [lx, lz] of [[-3.5, -3.5], [3.5, -3.5], [-3.5, 3.5], [3.5, 3.5]]) pushLocal(towerLegM, lx, 11.5, lz, 0, 0, 0, 0.45, 23, 0.45);
        pushLocal(towerLegM, 0, 11.5, 0, 0, 0, 0, 1.2, 23, 1.2);
        pushLocal(towerTankM, 0, 25.5, 0, 0, 0, 0, 5.4, 7.6, 5.4);
        pushLocal(steepleM, 0, 30.8, 0, 0, 0, 0, 5.6, 3.2, 5.6);
        pushLocal(proxyM, 0, 16, 0, 0, 0, 0, 10, 32, 10);
        solids.push({ x: lot.x, z: lot.z, hw: 4.5, hd: 4.5, rot: 0, kind: 'pillar' });
        counts.civic++;
      } else if (lot.kind === 'mill') {
        // ── the grain elevator and co-op feed barn, or the sawmill and its log decks, fronting their cross street ──
        if (town.theme === 'timber_woods') {
          const ox = -4.6;
          pushLocal(redBarnM, ox, 4.0, 0, 0, 0, 0, 16, 8, 28);
          pushLocal(omniBuckets.rural_barn_red, ox, 4.0, 14.025, 0, 0, 0, 16, 8, 1);
          pushLocal(gableRedM, ox, 9.6, 0, 0, 0, 0, 16, 3.2, 28);
          pushLocal(steelM, ox - 4.4, 9.5, 0, 0, 0, 0.38, 9.2, 0.35, 29.2);
          pushLocal(steelM, ox + 4.4, 9.5, 0, 0, 0, -0.38, 9.2, 0.35, 29.2);
          pushLocal(timberM, ox + 14, 1.8, -6, 0, 0, 0, 6.5, 3.6, 12);
          pushLocal(timberM, ox + 14, 1.8, 8, 0, 0, 0, 6.5, 3.6, 12);
        } else {
          const ox = 6.5;
          pushLocal(stoneM, ox, 12, 0, 0, 0, 0, 14, 24, 14);
          pushLocal(omniBuckets.rural_depot_hall, ox, 12, 7.025, 0, 0, 0, 14, 24, 1);
          pushLocal(steelM, ox, 27, 0, 0, 0, 0, 9, 6.5, 11);
          pushLocal(trimWhiteM, ox, 24.1, 0, 0, 0, 0, 14.6, 0.45, 14.6);
          for (const sz of [-10.5, 10.5]) {
            pushLocal(towerTankM, ox, 11, sz, 0, 0, 0, 3.8, 22, 3.8);
            pushLocal(steepleM, ox, 23.2, sz, 0, 0, 0, 4.0, 2.6, 4.0);
          }
          pushLocal(redBarnM, ox - 14, 3.5, 0, 0, 0, 0, 12, 7, 18);
          pushLocal(omniBuckets.rural_barn_red, ox - 14, 3.5, 9.025, 0, 0, 0, 12, 7, 1);
          pushLocal(gableRedM, ox - 14, 8.4, 0, 0, 0, 0, 12, 2.8, 18);
          pushLocal(roofM, ox - 17.2, 8.3, 0, 0, 0, 0.42, 7.2, 0.32, 18.8);
          pushLocal(roofM, ox - 10.8, 8.3, 0, 0, 0, -0.42, 7.2, 0.32, 18.8);
        }
        pushLocal(proxyM, 0, 13, 0, 0, 0, 0, 28, 26, 28);
        solids.push({ x: lot.x, z: lot.z, hw: 14, hd: 14.5, rot: lot.rot, kind: 'building' });
        counts.agriIndustrial++;
      } else {
        // ── a house facing its street: stone foundation, clapboard or timber body, sealed gables, chimney, covered front porch, shuttered windows ──
        const hw = w, hd = d, hh = h;
        const isTimber = town.theme === 'timber_woods' ? rnd() > 0.35 : rnd() <= 0.42;
        const wList = isTimber ? timberM : whiteM;
        const gList = isTimber ? gableTimberM : gableWhiteM;
        pushLocal(stoneM, 0, -0.6, 0, 0, 0, 0, hw + 0.55, 1.6, hd + 0.55);
        pushLocal(wList, 0, hh * 0.5, 0, 0, 0, 0, hw, hh, hd);
        pushLocal(omniBuckets.rural_farmhouse_clapboard, 0, hh * 0.5, hd * 0.5 + 0.025, 0, 0, 0, hw, hh, 1);
        const gPeakH = (hd * 0.5) * Math.tan(0.46);
        pushLocal(gList, 0, hh + gPeakH * 0.5, 0, 0, Math.PI * 0.5, 0, hd, gPeakH, hw);
        const sLen = (hd * 0.5 + 0.85) / Math.cos(0.46);
        const rY = hh + Math.sin(0.46) * (sLen * 0.5) - 0.14;
        pushLocal(roofM, 0, rY, -hd * 0.25 - 0.14, -0.46, 0, 0, hw + 1.0, 0.28, sLen);
        pushLocal(roofM, 0, rY, hd * 0.25 + 0.14, 0.46, 0, 0, hw + 1.0, 0.28, sLen);
        pushLocal(brickM, hw * 0.26, hh + gPeakH + 0.65, -hd * 0.15, 0, 0, 0, 0.95, 2.4, 0.95);
        const porchW = hw * 0.56;
        pushLocal(stoneM, 0, 0.22, hd * 0.5 + 1.15, 0, 0, 0, porchW, 0.45, 2.3);
        pushLocal(roofM, 0, 3.05, hd * 0.5 + 1.25, 0.22, 0, 0, porchW + 0.4, 0.18, 2.65);
        for (const px of [-porchW * 0.44, 0, porchW * 0.44]) pushLocal(trimWhiteM, px, 1.62, hd * 0.5 + 2.15, 0, 0, 0, 0.18, 2.55, 0.18);
        pushLocal(doorWoodM, 0, 1.42, hd * 0.5 + 0.04, 0, 0, 0, 1.12, 2.20, 0.12);
        pushFramedWindow(-hw * 0.30, hh * 0.56, hd * 0.5, 0, 1.35, 1.55, true);
        pushFramedWindow(hw * 0.30, hh * 0.56, hd * 0.5, 0, 1.35, 1.55, true);
        pushFramedWindow(-hw * 0.5, hh * 0.56, 0, -Math.PI * 0.5, 1.35, 1.55, true);
        pushFramedWindow(hw * 0.5, hh * 0.56, 0, Math.PI * 0.5, 1.35, 1.55, true);
        pushLocal(proxyM, 0, hh * 0.6, 0, 0, 0, 0, hw, hh + 2, hd);
        solids.push({ x: lot.x, z: lot.z, hw: hw * 0.52, hd: hd * 0.52, rot: lot.rot, kind: 'building' });
        counts.homes++;
      }
    }
    // warm Main Street lamps on the tree lawn (breakable)
    for (const [lx, lz] of plan.lamps) {
      if (opts.blocked(lx, lz, 2)) continue;
      const ly = opts.ground(lx, lz);
      lotM.makeTranslation(lx, ly, lz);
      pushLocal(towerLegM, 0, 2.7, 0, 0, 0, 0, 0.16, 5.4, 0.16);
      pushLocal(lampHeadM, 0, 5.5, 0, 0, 0, 0, 0.44, 0.44, 0.44);
      breakables.push({ x: lx, y: ly, z: lz, kind: 'pole', radius: 0.42 });
      counts.lamps++;
    }
  }

  const emit = (target: THREE.Group, geo: THREE.BufferGeometry, list: THREE.Matrix4[], mat: THREE.Material, cast = true, recv = true): void => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    for (let i = 0; i < list.length; i++) im.setMatrixAt(i, list[i]);
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = cast;
    im.receiveShadow = recv;
    target.add(im);
  };

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 14);
  const unitCone = new THREE.ConeGeometry(1, 1, 12);
  // Triangular gable-end prism (width=1 along X, height=1 along Y [-0.5..+0.5], depth=1 along Z)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.5, -0.5);
  gableShape.lineTo(0.5, -0.5);
  gableShape.lineTo(0, 0.5);
  gableShape.closePath();
  const unitGable = new THREE.ExtrudeGeometry(gableShape, { depth: 1, bevelEnabled: false });
  unitGable.translate(0, 0, -0.5);

  emit(group, unitBox, brickM, brickMat, true, true);
  emit(group, unitBox, oBrickM, orangeBrickMat, true, true);
  emit(group, unitBox, whiteM, whiteClapMat, true, true);
  emit(group, unitBox, timberM, timberMat, true, true);
  emit(group, unitBox, redBarnM, redTimberMat, true, true);
  emit(group, unitBox, steelM, steelMat, true, true);
  emit(group, unitBox, roofM, shingleMat, true, true);
  emit(group, unitBox, stoneM, limestoneMat, true, true);
  emit(group, unitBox, awningM, awningMat, true, true);
  emit(group, unitBox, winM, winGlowMat, false, false);
  emit(group, unitBox, trimWhiteM, trimWhiteMat, false, true);
  emit(group, unitBox, shutterM, shutterMat, false, true);
  emit(group, unitBox, doorWoodM, doorWoodMat, false, true);
  emit(group, unitBox, signBoardM, signBoardMat, false, true);
  emit(group, unitGable, gableWhiteM, whiteClapMat, true, true);
  emit(group, unitGable, gableTimberM, timberMat, true, true);
  emit(group, unitGable, gableRedM, redTimberMat, true, true);
  emit(group, unitCyl, towerTankM, waterTowerMat, true, true);
  emit(group, unitCyl, towerLegM, darkMetalMat, false, false);
  emit(group, unitCone, steepleM, waterTowerMat, true, false);
  emit(group, unitBox, lampHeadM, lampGlowMat, false, false);

  // UV-locked Colab Omni/FLUX 2K rural facade overlays (hidden until `v4-manifest.json` lists `ruralTextures`)
  const unitFacadePlane = new THREE.PlaneGeometry(1, 1);
  for (const [arch, list] of Object.entries(omniBuckets) as [RuralArchetypeId, THREE.Matrix4[]][]) {
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(unitFacadePlane, trimWhiteMat, list.length);
    for (let i = 0; i < list.length; i++) im.setMatrixAt(i, list[i]);
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = false;
    im.receiveShadow = true;
    registerRuralOmniFacadeMesh(arch, im);
    group.add(im);
  }

  // Lightweight 1-draw-call Map Overview rural town proxy so all 4 towns stand out crisply from Map Overview!
  emit(mapProxy, unitBox, proxyM, brickMat, false, false);

  return { group, mapProxy, solids, breakables, counts };
}
