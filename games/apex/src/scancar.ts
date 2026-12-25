import {fitSovereignPanels} from './sovereignPanels';
import {fitChampionship,formRaceJoints,hasRaceJoints} from './championshipFit';
import {metallicEnamel,enamelProbe} from '../../../playkit/materials/automotive';
import {projectSovereignLights,sovereignOptics,fitSovereignOutlets,fitHeroPlate} from './sovereignOptics';
import {cutSideGlass} from './sideGlass';
import { fitSovereignMirrors } from './sovereignMirrors';
import { refineGtr } from './gtrRefinement';
import { gtrDoorCard } from './gtrDoorCard';
import { raceDesign } from './raceSeries';
import { buildSeriesCar } from './seriesCar';
import { stockEngineBay } from './engineAudio';
import { bodyDetail } from './bodyDetail';
/// <reference types="vite/client" />
// Scan cars: image-to-mesh body plus real parts, driven by car/<id>/spec.json. Process and rationale: docs/apex-elohim/car-pipeline.md.
// The generated mesh is only the shell. Paint is one solid clearcoat colour, wheels / brakes / suspension / engine / exhaust / lamps /
// trim are built from the spec, and the doors, hood and trunk are real separate panels that open.
import * as THREE from 'three';
import { foldOpponent, foldRigPanels } from './carFold';
import { buildTriClassIndex, forceHeroLod, installScreenSizeLod, transferTriClass, type TriClassIndex } from './carLodShare';
import { attachCarKit } from './carKit';
import { addSpinBlur } from './wheelBlur';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { wheel, wheelLayoutFrom, makeWheelDrive, stepWheelDrive, setDiscGlow, DISC_WARM, DISC_COOL, type CarRig, type WheelStyle } from './car';
import { batchStatic, mergeByMaterial } from './carBatch';
import { buildBodyGeometry } from './sovbody';
import { buildDetailedEngine, type EngineArch } from './engineModels';
import { type Vtx, toTris, toGeometry, clipRegion, splitUnion, boxRegion, sideRegion, toMesh, thicken, plane, type Tri, type Region } from './scanparts';
import { createApexCarPaintTslMaterial, createShellPaintTslMaterial, createShellTrimTslMaterial, createWheelMetalTslMaterial, shellPaintSplit } from './tsl/carPaintTsl';
import { sanitizeObjectForWebGPU } from './tsl/apexMaterialsTsl';
import { getRegionTslContext } from './tsl/webgpuRuntime';
import { createHeadBeamMesh } from './tsl/headBeamTsl';
import { byteMedian, ownFrame } from './carLoadFast';
import { createLampGlowMesh, fitLampAnchors, setLampState, type LampAnchor } from './tsl/lampGlowTsl';
import { contactPatch, floorUV } from '../../../playkit/render/contactPatch';
import { ShotDetail, sharedAsset } from '../../../playkit/render/shotDetail';
import { loadKtxOrPlain } from './ktx2';
import { createCarInterior, measureShell, setInteriorNight } from './carInterior';
/** ?interior=0: the textured cars without the fitted cabin / arch liners and with the old opaque glass (A/B) */
const NO_INTERIOR = typeof location !== 'undefined' && location.search.includes('interior=0');
/** 12-18: the garage's opening-panel cars get the fitted cabin too; `?oldcabin=1` brings back the old placeholder cabin behind the doors */
const OLD_PANEL_CABIN = typeof location !== 'undefined' && location.search.includes('oldcabin=1');
/** ?carzones=0: a shell with material zones (car/car_zones.py, spec textured.zones) loads its old one-atlas paint / trim split instead (A/B) */
const carZonesOff = (): boolean => typeof location !== 'undefined' && location.search.includes('carzones=0');
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import sovSpec from '../car/sovereign/spec.json';
import corsairSpec from '../car/corsair/spec.json';
import vanguardSpec from '../car/vanguard/spec.json';

export interface ScanSpec {
  id: string; glb: string; paint: string; accent?: string; body?: 'modelled'; cuts?: boolean; traffic?: boolean; openWheel?: boolean;
  /** a textured, game-ready shell (car/game_ready.py): its own PBR maps, LODs by distance, real wheels. ?scanshell=1 forces the old repainted shell */
  textured?: { dir: string; lods: [number, string][]; maxAnisotropy?: number; /** generated maps run too smooth (paint ~0.11): the roughness map is multiplied by this */ roughnessScale?: number;
    /** car_zones.py output folder under dir (e.g. 'zones/'): the LODs cut into paint / glass / trim / chrome / head / tail primitives, normals baked */
    zones?: string;
    /** Multi-view projected race livery atlas: keeps trim colours un-delit and un-split on both WebGL2 and WebGPU. */
    liveryAtlas?: boolean;
    /** Offline paint/trim cuts; retain runtime glass and lamp sorting. */
    racePaint?: string;
    panelDir?: string;
    solidMaterials?: boolean;
    /** Optional rigid alignment in car frame (fixes slight yaw/X offset in textured scan shells). */
    align?: { yawDeg?: number; shiftX?: number; shiftZ?: number };
    /** opening panels on the textured shell: hinge and swing (game_ready.py also reads the regions that cut them out) */ panels?: Record<string, { hinge: number[]; axis: number[]; open: number }> };
  /** the wheels measured on the old repainted shell, used when ?scanshell=1 forces it */
  wheelsScan?: ScanSpec['wheels'];
  wheels: { frontZ: number; rearZ: number; frontX: number; rearX: number; scale: number; discardR: number; centreY: number; tyreR: number; rimR: number; style?: WheelStyle };
  panels: Record<string, { hinge: number[]; axis: number[]; open: number }>;
  panelBoxes?: { hood?: [number[], number[]]; trunk?: [number[], number[]]; roof?: [number[], number[]]; preserveRoof?: boolean; preserveHood?: boolean; preserveTrunk?: boolean };
  glass: { belt: number; roofEdge: number; pillarBase: number; pillarTop: number; doorFront: number; doorRear: number; windBase: number; windTop: number; rearTop: number; rearBase: number; rearBase2: number; sideWindow: number[][]; handle: number[]; windHalfW?: number; rearHalfW?: number };
  front: { openings: Opening[] };
  engine?: { z: number; layout?: 'front-v8' | 'mid-v8' | 'ev'; arch?: EngineArch; texUrl?: string };
  trunk?: boolean;
  cabin?: { xOffset?: number; yOffset?: number; zOffset?: number; cowlZ?: number; cowlY?: number };
  exhaust?: { z: number; y: number; xs: number[] };
  aero?: {
    splitterZ?: number; splitterW?: number; splitterY?: number; splitterStruts?: boolean; canards?: boolean;
    diffuserW?: number; diffuserFins?: number;
    wing?: { type: 'ducktail' | 'swan' | 'none'; width: number; y: number; z: number; chord?: number; height?: number; pylonX?: number; endplates?: boolean };
    roofScoop?: { y: number; z: number; length: number; width: number };
  };
  lamps?: {
    head?: { x: number; y: number; w: number; h: number; tilt?: number; style?: 'swept' | 'u-drl' | 'blade' };
    tail?: { x: number; y: number; len: number; style?: 'twin-bar' | 'double-u' | 'full-blade' };
  };
  shader?: { bumperFrontY?: number; bumperRearY?: number; skirtY?: number; archLipAdd?: number; wingCarbonZ?: number; wingCarbonY?: number; grilleLoY?: number; grilleHiY?: number; grilleStyle?: 'ev' | 'sport' | 'truck' };
}

const std = (color: number, rough = 0.6, metal = 0.5): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

function mesher(g: THREE.Group) {
  return (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const me = new THREE.Mesh(geo, m);
    me.position.set(x, y, z); me.rotation.set(rx, ry, rz);
    g.add(me);
    return me;
  };
}

function buildEngine(z: number, layout: 'front-v8' | 'mid-v8' | 'ev' = 'front-v8'): THREE.Group {
  const g = new THREE.Group();
  const add = mesher(g);
  const bay = std(0x0d0e10, 0.8, 0.2), steel = std(0x8b8f96, 0.3, 0.95), gun = std(0x2b2e33, 0.4, 0.85);
  const red = std(0xa3141a, 0.45, 0.35), carbon = std(0x15161a, 0.3, 0.4), alu = std(0xb7bbc2, 0.35, 0.9), black = std(0x08080a, 0.6, 0.2);
  // bay shell: floor, inner fender walls, bulkhead, radiator support, so an open hood shows a built bay and not the hollow scan
  add(new THREE.BoxGeometry(1.3, 0.05, 1.1), bay, 0, 0.40, z + 0.05);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.34, 1.0), bay, sx * 0.62, 0.58, z + 0.05);
  add(new THREE.BoxGeometry(1.3, 0.4, 0.04), bay, 0, 0.6, z - 0.5);
  if (layout !== 'mid-v8') {
    add(new THREE.BoxGeometry(1.1, 0.3, 0.05), black, 0, 0.55, z + 0.58);
    add(new THREE.BoxGeometry(0.9, 0.22, 0.03), alu, 0, 0.55, z + 0.62);
  }
  // V8: block, banks, red cam covers, plenum, runners, throttle body, belt cover, exhaust manifolds
  add(new THREE.BoxGeometry(0.46, 0.26, 0.7), gun, 0, 0.55, z);
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.2, 0.2, 0.66), gun, sx * 0.2, 0.66, z, 0, 0, -sx * 0.34);
    add(new THREE.BoxGeometry(0.17, 0.045, 0.6), red, sx * 0.27, 0.77, z, 0, 0, -sx * 0.34);
    add(new THREE.BoxGeometry(0.09, 0.09, 0.62), steel, sx * 0.31, 0.5, z);
    for (let i = 0; i < 4; i++) add(new THREE.CylinderGeometry(0.026, 0.026, 0.13, 14), carbon, sx * 0.1, 0.77, z - 0.24 + i * 0.16, 0, 0, sx * 1.2);
  }
  add(new THREE.BoxGeometry(0.26, 0.09, 0.56), carbon, 0, 0.83, z);
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 20), alu, 0, 0.85, z - 0.36, Math.PI / 2, 0, 0);
  add(new THREE.BoxGeometry(0.4, 0.34, 0.05), black, 0, 0.62, z + 0.36);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 20), steel, 0, 0.62, z + 0.39, Math.PI / 2, 0, 0);
  if (layout !== 'mid-v8') {
    add(new THREE.CylinderGeometry(0.014, 0.014, 1.3, 12), steel, 0, 0.86, z - 0.4, 0, 0, Math.PI / 2);          // strut tower bar
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.07, 0.09, 0.05, 20), steel, sx * 0.62, 0.84, z - 0.4);
  } else {
    g.position.y = -0.09;
    g.scale.set(0.86, 0.82, 0.86);
  }
  add(new THREE.BoxGeometry(0.22, 0.18, 0.16), black, -0.5, 0.52, z - 0.3);                                       // battery
  add(new THREE.BoxGeometry(0.16, 0.18, 0.1), alu, 0.5, 0.52, z + 0.35);                                          // coolant tank
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 12), red, 0.5, 0.63, z + 0.35);
  return g;
}

let carbonTexCache: THREE.CanvasTexture | null = null;
function carbonWeaveTex(): THREE.CanvasTexture {
  if (carbonTexCache) return carbonTexCache;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0d0e11'; ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const diag = ((x + y) >> 3) & 1;
      ctx.fillStyle = diag ? '#202329' : '#14161b';
      ctx.fillRect(x, y, 7, 3);
      ctx.fillStyle = diag ? '#16181e' : '#262a32';
      ctx.fillRect(x + 1, y + 4, 6, 3);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(16, 16);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  carbonTexCache = t;
  return t;
}

function buildContactShadow(origin: THREE.Vector3, W: ScanSpec['wheels']): THREE.Mesh {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 512);
  const width = Math.max(2.55, Math.max(W.frontX, W.rearX) * 2 + 1.10);
  const depth = Math.max(5.05, Math.abs(W.frontZ - W.rearZ) + 2.55);
  const midZ = (W.frontZ + W.rearZ) * 0.5;
  contactPatch(g, 0.5, 0.5, 0.49, 0.49, 0.76, 0.36);
  contactPatch(g, 0.5, 0.5, 0.34, 0.42, 0.72, 0.48);
  for (const [x, z] of [[W.frontX, W.frontZ], [W.rearX, W.rearZ]]) {
    for (const side of [-1, 1]) {
      const [u, v] = floorUV(side * x, z - midZ, width, depth);
      contactPatch(g, u, v, 0.33 / width, 0.44 / depth, 0.94, 0.33);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, opacity: 0.96,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
  m.name = 'scan-contact-shadow';
  m.rotation.x = -Math.PI / 2;
  m.position.set(origin.x, origin.y + 0.025, origin.z + (W.frontZ + W.rearZ) * 0.5);
  m.renderOrder = 3;
  m.userData.keep = true;
  return m;
}

type LightPools = { group: THREE.Group; rearMat: THREE.MeshBasicMaterial; front: THREE.Mesh; frontMat: THREE.MeshBasicMaterial | null };
/**
 * Every car's lamp glow on and above the road, driven by the car's real lamp state. The headlight beams show ONLY with the headlamps on, and
 * then only as much as the air is dark or wet (night, dusk, rain): in clear daylight a beam is invisible. brakeRear: the rear pool also shows
 * under braking with the lamps off (the brake lamps are always live).
 */
function driveLightPools(lp: LightPools, lights: boolean, wetNight: number, brake: number, brakeRear = false): void {
  const rearDrive = lights ? Math.max(wetNight, 0.9) : 0;
  const beam = lights ? Math.max(0, Math.min(1, (wetNight - 0.15) / 0.6)) : 0;
  const rearOn = rearDrive > 0.06 || (brakeRear && brake > 0.08);
  lp.group.visible = rearOn || beam > 0.01;
  if (!lp.group.visible) return;
  lp.group.children[0].visible = rearOn;
  lp.rearMat.opacity = Math.min(0.58, (0.12 + brake * 0.32) * (0.25 + Math.max(rearDrive, brakeRear ? brake * 0.5 : 0) * 1.05));
  lp.front.visible = beam > 0.01;
  lp.front.userData.beam = beam;
  if (lp.frontMat) lp.frontMat.opacity = beam * 0.3;
}

function buildGroundLightPools(origin: THREE.Vector3): LightPools {
  // Twin focused wet-asphalt taillight reflections aligned under left & right rear LED bars
  const makeRearTwin = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 128);
    for (const cx of [74, 182]) {
      ctx.save();
      ctx.translate(cx, 54);
      ctx.scale(1.0, 1.45);
      const gr = ctx.createRadialGradient(0, 0, 2, 0, 0, 46);
      gr.addColorStop(0, 'rgba(255,34,18,0.82)');
      gr.addColorStop(0.40, 'rgba(225,18,12,0.34)');
      gr.addColorStop(1, 'rgba(180,8,8,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 46, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  };
  // WebGL only: a soft pool of light on the road ahead (two blurred lobes, no edges; the lit road comes from playerHeadlightSpot in region.ts).
  // On WebGPU the beams are tsl/headBeamTsl.ts: soft scatter cones + pool in one shared additive draw.
  const makeFrontBeams = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas'); c.width = 128; c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 256);
    for (const sx of [-1, 1]) {
      ctx.save();
      ctx.translate(64 + sx * 22, 96);
      ctx.scale(1, 3.2);
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 34);
      gr.addColorStop(0, 'rgba(255,246,228,0.55)');
      gr.addColorStop(0.45, 'rgba(255,240,215,0.2)');
      gr.addColorStop(1, 'rgba(255,236,205,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  };
  const group = new THREE.Group();
  const rearMat = new THREE.MeshBasicMaterial({
    map: makeRearTwin(), transparent: true, opacity: 0.14, depthWrite: false,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const rear = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 3.0), rearMat);
  rear.rotation.x = -Math.PI / 2;
  rear.position.set(origin.x, origin.y + 0.055, origin.z - 3.25);
  rear.renderOrder = 6; rear.userData.keep = true;

  let front: THREE.Mesh, frontMat: THREE.MeshBasicMaterial | null = null;
  if (getRegionTslContext()) {
    front = createHeadBeamMesh();                                       // soft scatter cones + road pool, one shared additive draw
    front.position.copy(origin);
  } else {
    frontMat = new THREE.MeshBasicMaterial({
      map: makeFrontBeams(), transparent: true, opacity: 0.0, depthWrite: false,
      blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
    });
    front = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 15.0), frontMat);
    front.rotation.x = -Math.PI / 2;
    front.position.set(origin.x, origin.y + 0.09, origin.z + 9.2);
    front.renderOrder = 6; front.userData.keep = true;
  }
  front.visible = false;

  group.add(rear, front);
  return { group, rearMat, front, frontMat };
}

// exhaust, diffuser fins, front splitter, struts, canards, roof scoop and rear wing: data-driven per ScanSpec
function buildAero(ex: NonNullable<ScanSpec['exhaust']>, aero?: ScanSpec['aero']): THREE.Group {
  const g = new THREE.Group();
  const add = mesher(g);
  const ti = new THREE.MeshStandardMaterial({ color: 0x9d9486, roughness: 0.24, metalness: 1.0 });
  const burnt = new THREE.MeshStandardMaterial({ color: 0x4a3f7a, roughness: 0.30, metalness: 0.96 });
  const soot = std(0x050506, 0.9, 0.1);
  const chrome = std(0xd0d4dc, 0.16, 1.0);
  // Deep satin-gloss weave carbon (darkened albedo so flat diffuser undertray never flashes bright white under open sky)
  const carbon = new THREE.MeshPhysicalMaterial({ color: 0x363a42, map: carbonWeaveTex(), roughness: 0.32, metalness: 0.25, clearcoat: 0.45, clearcoatRoughness: 0.22, envMapIntensity: 0.85 });
  const tipR = ex.xs.length <= 2 ? 0.068 : 0.058;
  for (const x of ex.xs) {
    const outer = new THREE.CylinderGeometry(tipR, tipR * 0.9, 0.12, 32, 1, true);
    add(outer, ti, x, ex.y, ex.z, Math.PI / 2, 0, 0).material = new THREE.MeshStandardMaterial({ color: 0x9d9486, roughness: 0.28, metalness: 1.0, side: THREE.DoubleSide });
    add(new THREE.CylinderGeometry(tipR * 0.81, tipR * 0.81, 0.22, 24, 1, true), soot, x, ex.y, ex.z - 0.01, Math.PI / 2, 0, 0).material = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9, side: THREE.DoubleSide });
    add(new THREE.TorusGeometry(tipR * 0.97, 0.008, 10, 32), burnt, x, ex.y, ex.z - 0.1, 0, 0, 0);          // heat-blued rolled lip
    add(new THREE.TorusGeometry(tipR * 0.86, 0.005, 8, 28), ti, x, ex.y, ex.z + 0.08, 0, 0, 0);              // weld band
    add(new THREE.CylinderGeometry(0.032, 0.032, 0.4, 16), ti, x, ex.y + 0.01, ex.z + 0.3, Math.PI / 2, 0, 0);   // pipe running forward under the car
  }
  // rear diffuser: carbon strakes between and outside the tips (tucked tightly under the bumper for per-car aero specs)
  const diffW = aero?.diffuserW ?? 1.7;
  const diffN = aero?.diffuserFins ?? 3;
  const diffY = aero ? Math.min(ex.y - 0.07, 0.21) : Math.min(ex.y - 0.1, 0.24);
  const finH = aero ? 0.11 : 0.16;
  const finD = aero ? 0.28 : 0.38;
  const diffZ = aero ? ex.z + 0.34 : ex.z + 0.28;
  if (diffN > 0 && diffW > 0) {
    for (let i = -diffN; i <= diffN; i++) {
      const step = (diffW * 0.44) / Math.max(1, diffN);
      add(new THREE.BoxGeometry(0.014, finH, finD), carbon, i * step, diffY, diffZ);
    }
    add(new THREE.BoxGeometry(diffW, 0.014, finD - 0.02), carbon, 0, Math.max(0.11, diffY - finH * 0.52), diffZ + 0.02);
  }

  // rear wing: Sovereign/Corsair ducktail lip OR Vanguard/Track swan-neck GT wing with endplates
  const wing = aero?.wing ?? { type: 'ducktail' as const, width: 1.46, y: 1.03, z: -2.27 };
  if (wing.type === 'ducktail') {
    add(new THREE.BoxGeometry(wing.width, 0.024, wing.chord ?? 0.14), carbon, 0, wing.y, wing.z, 0.22, 0, 0);
  } else if (wing.type === 'swan') {
    const chord = wing.chord ?? 0.26;
    const hgt = wing.height ?? 0.28;
    const px = wing.pylonX ?? 0.38;
    // Cambered main airfoil blade + subtle gurney flap
    add(new THREE.BoxGeometry(wing.width, 0.026, chord), carbon, 0, wing.y, wing.z, 0.09, 0, 0);
    add(new THREE.BoxGeometry(wing.width * 0.98, 0.018, 0.024), carbon, 0, wing.y + 0.018, wing.z - chord * 0.48, 0.25, 0, 0);
    for (const sx of [-1, 1]) {
      // Swan-neck pylons rising from deck and hooking cleanly over the leading edge
      add(new THREE.BoxGeometry(0.024, hgt, 0.11), carbon, sx * px, wing.y - hgt * 0.48, wing.z + 0.07, -0.22, 0, 0);
      add(new THREE.BoxGeometry(0.024, 0.036, 0.15), carbon, sx * px, wing.y + 0.022, wing.z + 0.03, 0.08, 0, 0);
      if (wing.endplates !== false) {
        add(new THREE.BoxGeometry(0.018, 0.19, chord + 0.12), carbon, sx * (wing.width * 0.5 + 0.008), wing.y - 0.01, wing.z - 0.01, 0.07, 0, 0);
      }
    }
  }

  // optional dorsal roof scoop (Vanguard Apex GT mid-engine intake)
  if (aero?.roofScoop) {
    const rs = aero.roofScoop;
    add(new THREE.BoxGeometry(rs.width, 0.075, rs.length), carbon, 0, rs.y, rs.z, -0.08, 0, 0);
    add(new THREE.BoxGeometry(rs.width * 0.78, 0.048, 0.06), soot, 0, rs.y + 0.004, rs.z + rs.length * 0.48);
  }

  // front splitter, optional metallic splitter tie-rod struts, and optional dive-plane canards
  const zf = aero?.splitterZ ?? 2.02;
  const sw = aero?.splitterW ?? 1.55;
  const sy = aero?.splitterY ?? 0.06;
  if (sw > 0) {
    add(new THREE.BoxGeometry(sw, 0.02, 0.28), carbon, 0, sy, zf);
    add(new THREE.BoxGeometry(sw * 0.96, 0.02, 0.03), std(0x1b1c20, 0.4, 0.5), 0, sy + 0.01, zf + 0.14);
  }
  if (aero?.splitterStruts) {
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.007, 0.007, 0.22, 10), chrome, sx * 0.34, sy + 0.10, zf + 0.05, -0.22, 0, -sx * 0.14);
    }
  }
  if (aero?.canards !== false && sw > 0) {
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.1, 0.01, 0.08), carbon, sx * (sw * 0.5 + 0.01), sy + 0.14, zf - 0.12, 0.2, 0, -sx * 0.25);
      add(new THREE.BoxGeometry(0.1, 0.01, 0.08), carbon, sx * (sw * 0.5 + 0.01), sy + 0.18, zf - 0.12, 0.2, 0, -sx * 0.25);
      add(new THREE.BoxGeometry(0.01, 0.05, 0.16), carbon, sx * (sw * 0.5 + 0.015), sy + 0.04, zf);
    }
  }
  return g;
}

// real lamp assemblies: housing, clear lens, projector with chrome ring, LED strips. Placed on the scan's surface by ray cast.
function lampShape(w: number, h: number, tilt: number, taper: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(w, tilt); s.lineTo(w, tilt + h * taper); s.quadraticCurveTo(w * 0.5, h * 1.15 + tilt * 0.5, 0, h); s.lineTo(0, 0);
  return s;
}
function buildLamps(shells: THREE.Mesh[], origin: THREE.Vector3, lampsCfg?: ScanSpec['lamps']): {
  group: THREE.Group;
  ledR: THREE.MeshStandardMaterial;
  ledW: THREE.MeshStandardMaterial;
  core: THREE.MeshStandardMaterial;
  anchors: LampAnchor[];
} {
  const g = new THREE.Group();
  const anchors: LampAnchor[] = [];                                   // where each lens is (lamp group frame): the lit-lamp cards (tsl/lampGlowTsl.ts)
  const rc = new THREE.Raycaster();
  const surf = (x: number, y: number, dir: number, fallback: number): number => {
    rc.set(new THREE.Vector3(origin.x + x, origin.y + y, origin.z + dir * 6), new THREE.Vector3(0, 0, -dir));
    rc.far = 12;
    const hit = rc.intersectObjects(shells, false)[0];
    return hit ? hit.point.z - origin.z : fallback;
  };
  const housing = new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.28, metalness: 0.78, side: THREE.DoubleSide });
  const lens = new THREE.MeshPhysicalMaterial({ color: 0xdfeaff, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.24, clearcoat: 0.7, clearcoatRoughness: 0.08, envMapIntensity: 1.2, side: THREE.DoubleSide, depthWrite: false });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.14, metalness: 0.95 });
  const ledW = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe6f2ff, emissiveIntensity: 4.4, roughness: 0.2 });
  // the projector bulbs: dark behind the glass until the headlamps switch on (the DRL strips stay lit by day)
  const core = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, emissive: 0xfff3e0, emissiveIntensity: 0.0, roughness: 0.12, metalness: 0.6 });
  const ledA = new THREE.MeshStandardMaterial({ color: 0xffb03a, emissive: 0xff8a10, emissiveIntensity: 2.2, roughness: 0.35 });
  const lensR = new THREE.MeshPhysicalMaterial({ color: 0xb0121a, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.60, clearcoat: 0.7, clearcoatRoughness: 0.09, envMapIntensity: 1.15, side: THREE.DoubleSide, depthWrite: false });
  const ledR = new THREE.MeshStandardMaterial({ color: 0xff2a20, emissive: 0xff1608, emissiveIntensity: 3.8, roughness: 0.3 });
  const ex = (shape: THREE.Shape, depth: number, m: THREE.Material): THREE.Mesh => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 });
    return new THREE.Mesh(geo, m);
  };
  const hd = lampsCfg?.head ?? { x: 0.58, y: 0.62, w: 0.30, h: 0.085, tilt: 0.045, style: 'swept' as const };
  const tl = lampsCfg?.tail ?? { x: 0.56, y: 0.80, len: 0.34, style: 'twin-bar' as const };
  const bar = (len: number, r: number, m: THREE.Material, dz: number): THREE.Mesh => {
    const me = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 14), m);
    me.rotation.z = Math.PI / 2; me.scale.set(0.6, 1, 0.7); me.position.set(0, 0, dz); return me;
  };
  for (const sx of [-1, 1]) {
    // ---- headlight: ray-cast onto scan surface, styled per car (swept / angular u-drl / sharp blade) ----
    {
      const cx = sx * hd.x, cy = hd.y, zs = surf(sx * (hd.x + hd.w * 0.45), cy + hd.h * 0.45, 1, 2.1);
      const L = new THREE.Group();
      L.position.set(cx, cy, zs - (hd.style === 'u-drl' || hd.style === 'blade' ? 0.075 : 0.045));
      L.rotation.y = sx * (hd.style === 'blade' ? 0.36 : hd.style === 'u-drl' ? 0.26 : 0.3);
      const tilt = hd.tilt ?? 0.045;
      const sh = lampShape(hd.w, hd.h, tilt, 0.85);
      const flip = (m: THREE.Mesh): THREE.Mesh => { m.scale.x = sx; return m; };
      L.add(flip(ex(sh, 0.05, housing)));
      const lensM = flip(ex(lampShape(hd.w * 0.95, hd.h * 0.88, tilt, 0.85), 0.012, lens)); lensM.position.set(sx * 0.008, 0.005, 0.06); L.add(lensM);
      if (hd.style === 'u-drl') {
        // Corsair RS angular lower-U signature DRL wrapping under twin dark projectors
        const bot = flip(new THREE.Mesh(new THREE.BoxGeometry(hd.w * 0.88, 0.012, 0.014), ledW)); bot.position.set(sx * (hd.w * 0.48), 0.014, 0.066); bot.rotation.z = sx * 0.08; L.add(bot);
        const sideL = flip(new THREE.Mesh(new THREE.BoxGeometry(0.012, hd.h * 0.72, 0.014), ledW)); sideL.position.set(sx * (hd.w * 0.06), hd.h * 0.44, 0.066); sideL.rotation.z = -sx * 0.38; L.add(sideL);
        const sideR = flip(new THREE.Mesh(new THREE.BoxGeometry(0.012, hd.h * 0.76, 0.014), ledW)); sideR.position.set(sx * (hd.w * 0.92), hd.h * 0.54, 0.066); sideR.rotation.z = sx * 0.25; L.add(sideR);
      } else if (hd.style === 'blade') {
        // Vanguard Apex GT dual-spear hypercar LED blades
        const b1 = flip(new THREE.Mesh(new THREE.BoxGeometry(hd.w * 0.96, 0.013, 0.014), ledW)); b1.position.set(sx * (hd.w * 0.5), hd.h * 0.85, 0.066); b1.rotation.z = sx * 0.24; L.add(b1);
        const b2 = flip(new THREE.Mesh(new THREE.BoxGeometry(hd.w * 0.80, 0.010, 0.014), ledW)); b2.position.set(sx * (hd.w * 0.42), hd.h * 0.22, 0.066); b2.rotation.z = sx * 0.14; L.add(b2);
      } else {
        const drl = flip(new THREE.Mesh(new THREE.BoxGeometry(hd.w * 0.9, 0.012, 0.012), ledW)); drl.position.set(sx * (hd.w * 0.47), hd.h * 0.94, 0.064); drl.rotation.z = sx * 0.16; L.add(drl);
        const amber = flip(new THREE.Mesh(new THREE.BoxGeometry(hd.w * 0.4, 0.008, 0.01), ledA)); amber.position.set(sx * (hd.w * 0.67), 0.012, 0.062); amber.rotation.z = sx * 0.16; L.add(amber);
      }
      for (const [px, py, pr] of [[hd.w * 0.30, hd.h * 0.52, 0.024], [hd.w * 0.64, hd.h * 0.66, 0.02]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(pr, 0.0045, 10, 28), chrome); ring.position.set(sx * px, py, 0.058); L.add(ring);
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(pr * 0.92, pr * 0.5, 0.03, 24, 1, true), chrome); cup.rotation.x = Math.PI / 2; cup.position.set(sx * px, py, 0.044); L.add(cup);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(pr * 0.5, 16, 12), core); bulb.position.set(sx * px, py, 0.048); L.add(bulb);
      }
      L.updateMatrix();
      anchors.push({ p: new THREE.Vector3(sx * hd.w * 0.47, hd.h * 0.6, 0.085).applyMatrix4(L.matrix), yaw: L.rotation.y, w: hd.w * 0.85, h: Math.max(0.07, hd.h * 1.1), kind: 0 });
      anchors.push({ p: new THREE.Vector3(sx * hd.w * 0.47, hd.h * 0.94, 0.08).applyMatrix4(L.matrix), yaw: L.rotation.y, w: hd.w * 0.95, h: 0.03, kind: 4 });
      g.add(L);
    }
    // ---- taillight: ray-cast onto rear scan surface, styled per car ----
    {
      const zs = surf(sx * (tl.x + 0.02), tl.y, -1, -2.3);
      const L = new THREE.Group();
      L.position.set(sx * tl.x, tl.y, zs + (tl.style === 'double-u' ? 0.014 : tl.style === 'full-blade' ? -0.006 : -0.025));
      L.rotation.y = Math.PI;
      if (tl.style === 'double-u') {
        // Corsair RS recessed dual-ring red LED cluster
        L.add(bar(tl.len, 0.062, housing, 0));
        L.add(bar(tl.len * 0.96, 0.052, lensR, 0.012));
        const topC = bar(tl.len * 0.86, 0.011, ledR, 0.024); topC.position.y = 0.022; L.add(topC);
        const botC = bar(tl.len * 0.86, 0.011, ledR, 0.024); botC.position.y = -0.022; L.add(botC);
      } else {
        L.add(bar(tl.len, 0.046, housing, 0));
        L.add(bar(tl.len * 0.96, 0.04, lensR, 0.012));
        const core = bar(tl.len * 0.86, 0.014, ledR, 0.022); core.position.y = 0.006; L.add(core);
        if (tl.style === 'full-blade') {
          const core2 = bar(tl.len * 0.72, 0.010, ledR, 0.022); core2.position.y = -0.018; L.add(core2);
        }
      }
      L.updateMatrix();
      anchors.push({ p: new THREE.Vector3(0, 0.004, 0.066).applyMatrix4(L.matrix), yaw: Math.PI, w: tl.len * 1.1, h: tl.style === 'double-u' ? 0.11 : 0.08, kind: 1 });
      anchors.push({ p: new THREE.Vector3(sx * tl.len * 0.35, -0.05, 0.066).applyMatrix4(L.matrix), yaw: Math.PI, w: 0.08, h: 0.04, kind: 3 });
      g.add(L);
    }
  }
  // Full-width center LED bridge for hypercars (Vanguard Apex GT)
  if (tl.style === 'full-blade') {
    const zc = surf(0, tl.y, -1, -2.25);
    const C = new THREE.Group();
    C.position.set(0, tl.y, zc - 0.025);
    C.rotation.y = Math.PI;
    C.add(bar(tl.x * 1.9, 0.026, housing, 0));
    C.add(bar(tl.x * 1.88, 0.020, lensR, 0.010));
    C.add(bar(tl.x * 1.84, 0.011, ledR, 0.018));
    C.updateMatrix();
    anchors.push({ p: new THREE.Vector3(0, 0, 0.05).applyMatrix4(C.matrix), yaw: Math.PI, w: tl.x * 1.7, h: 0.04, kind: 2 });
    g.add(C);
  }
  return { group: g, ledR, ledW, core, anchors };
}

// underbody: flat carbon undertray with stiffening ribs, transmission tunnel, gearbox, propshaft, exhaust runs with mufflers,
// front and rear subframes, fuel tank, skid plate. Hangs between the axles, below the cabin pan.
function buildUnderbody(spec: ScanSpec): THREE.Group {
  const g = new THREE.Group();
  const add = mesher(g);
  const W = spec.wheels;
  const carbon = std(0x0b0c0f, 0.55, 0.45), gun = std(0x2a2d32, 0.45, 0.85), alu = std(0xa6aab1, 0.35, 0.9), blk = std(0x09090b, 0.7, 0.4), ti = std(0x8d857a, 0.3, 1.0);
  const zf = W.frontZ, zr = W.rearZ;
  const len = zf - zr + 0.5, zc = (zf + zr) / 2;
  add(new THREE.BoxGeometry(1.5, 0.025, len), carbon, 0, 0.155, zc);
  for (let z = zr; z <= zf; z += 0.42) add(new THREE.BoxGeometry(1.4, 0.02, 0.025), blk, 0, 0.14, z);
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.05, 0.06, len - 0.3), blk, sx * 0.72, 0.185, zc);
    add(new THREE.BoxGeometry(0.03, 0.05, 1.2), carbon, sx * 0.62, 0.13, zc);
  }
  add(new THREE.BoxGeometry(0.34, 0.1, len - 1.1), gun, 0, 0.22, zc - 0.1);
  add(new THREE.CylinderGeometry(0.16, 0.19, 0.62, 24), gun, 0, 0.3, zf - 0.95, Math.PI / 2, 0, 0);
  add(new THREE.BoxGeometry(0.3, 0.26, 0.6), gun, 0, 0.28, zf - 1.5);
  add(new THREE.CylinderGeometry(0.04, 0.04, zf - zr - 1.9, 16), alu, 0, 0.24, (zf - 2.0 + zr + 0.5) / 2 - 0.1, Math.PI / 2, 0, 0);
  for (const sx of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.038, 0.038, zf - zr - 0.55, 16), ti, sx * 0.28, 0.19, zc - 0.05, Math.PI / 2, 0, 0);
    add(new THREE.CylinderGeometry(0.11, 0.11, 0.5, 24), ti, sx * 0.3, 0.2, zr + 0.35, Math.PI / 2, 0, 0);
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.016, 24), gun, sx * 0.3, 0.2, zr + 0.1, Math.PI / 2, 0, 0);
    for (let i = 0; i < 3; i++) add(new THREE.TorusGeometry(0.113, 0.004, 8, 28), alu, sx * 0.3, 0.2, zr + 0.2 + i * 0.14, 0, Math.PI / 2, 0);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 12), ti, sx * 0.38, 0.2, zr + 0.05, Math.PI / 2, 0, 0);
  }
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.07, 0.09, 0.72), blk, sx * 0.4, 0.26, zf + 0.20);
    add(new THREE.BoxGeometry(0.07, 0.09, 0.72), blk, sx * 0.4, 0.26, zr - 0.04);
  }
  add(new THREE.BoxGeometry(0.95, 0.07, 0.08), blk, 0, 0.26, zf + 0.50);
  add(new THREE.BoxGeometry(0.86, 0.07, 0.08), blk, 0, 0.26, zr - 0.36);
  add(new THREE.BoxGeometry(0.9, 0.07, 0.08), blk, 0, 0.26, zf - 0.2);
  add(new THREE.BoxGeometry(1.0, 0.02, 0.42), carbon, 0, 0.115, zf + 0.28);
  add(new THREE.BoxGeometry(0.95, 0.2, 0.5), blk, 0, 0.255, zr + 0.95);
  for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(0.01, 0.03, 0.5), carbon, i * 0.18, 0.15, zr + 0.95);
  return g;
}

// front grille and intakes as real geometry behind the cuts in the nose, matching each opening's polygon from the reference: carbon frame that
// follows the bumper curve, honeycomb or slat mesh, dark cavity and a radiator core behind. Surface z is ray cast on a coarse grid.
export interface Opening { name: string; poly: number[][]; mesh: 'hex' | 'slats'; divider?: number }
function buildFront(shells: THREE.Mesh[], origin: THREE.Vector3, openings: Opening[]): THREE.Group {
  const g = new THREE.Group();
  const rc = new THREE.Raycaster();
  const surfZ = (x: number, y: number): number => {
    rc.set(new THREE.Vector3(origin.x + x, origin.y + y, origin.z + 6), new THREE.Vector3(0, 0, -1)); rc.far = 12;
    const h = rc.intersectObjects(shells, false)[0];
    return h ? h.point.z - origin.z : 2.25;
  };
  const carbon = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, roughness: 0.38, metalness: 0.6 });
  const wire = new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.3, metalness: 0.95, side: THREE.DoubleSide });
  const cavity = new THREE.MeshStandardMaterial({ color: 0x020203, roughness: 0.9, metalness: 0.1 });
  const core = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.5, metalness: 0.9 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb9bcc3, roughness: 0.18, metalness: 1 });
  const hexGeo = new THREE.CylinderGeometry(0.0155, 0.0155, 0.028, 6, 1, true);
  hexGeo.rotateX(Math.PI / 2);
  const inside = (poly: number[][], x: number, y: number, m: number): boolean => {
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
      const nx = y1 - y0, ny = -(x1 - x0), len = Math.hypot(nx, ny) || 1;
      if ((nx * (x - x0) + ny * (y - y0)) / len > -m) return false;
    }
    return true;
  };
  for (const op of openings) {
    const P = op.poly;
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const nx = 6, ny = 4;
    const grid: number[][] = [];
    for (let j = 0; j <= ny; j++) { grid.push([]); for (let i = 0; i <= nx; i++) grid[j].push(surfZ(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny)); }
    const zAt = (x: number, y: number): number => {
      const u = Math.min(nx - 1e-6, Math.max(0, (x - x0) / (x1 - x0) * nx)), v = Math.min(ny - 1e-6, Math.max(0, (y - y0) / (y1 - y0) * ny));
      const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
      return grid[j][i] * (1 - fu) * (1 - fv) + grid[j][i + 1] * fu * (1 - fv) + grid[j + 1][i] * (1 - fu) * fv + grid[j + 1][i + 1] * fu * fv;
    };
    const zMin = Math.min(...grid.flat());
    const shape = new THREE.Shape(P.map(([x, y]) => new THREE.Vector2(x, y)));
    const cav = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.45, bevelEnabled: false }), cavity); cav.position.z = zMin - 0.5; g.add(cav);
    const cm = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false }), core); cm.position.z = zMin - 0.16; cm.scale.set(0.94, 0.9, 1); cm.position.x = (1 - 0.94) * -((x0 + x1) / 2); cm.position.y = (1 - 0.9) * -((y0 + y1) / 2); g.add(cm);
    // mesh: instanced hex tubes on a hex lattice, or horizontal slats, clipped to the polygon
    const cells: THREE.Matrix4[] = [];
    if (op.mesh === 'hex') {
      const pitch = 0.0315, rowH = pitch * 0.866;
      for (let j = 0, y = y0; y < y1; j++, y += rowH) for (let x = x0 + (j % 2) * pitch / 2; x < x1; x += pitch) {
        if (!inside(P, x, y, 0.016)) continue;
        if (op.divider !== undefined && Math.abs(Math.abs(x) - op.divider) < 0.016) continue;
        cells.push(new THREE.Matrix4().makeTranslation(x, y, zAt(x, y) - 0.034));
      }
      const im = new THREE.InstancedMesh(hexGeo, wire, cells.length);
      cells.forEach((m, i) => im.setMatrixAt(i, m));
      g.add(im);
    } else {
      for (let y = y0 + 0.018; y < y1 - 0.01; y += 0.034) {
        const xsAt: number[] = []; for (let x = x0; x <= x1; x += 0.01) if (inside(P, x, y, 0.012)) xsAt.push(x);
        if (xsAt.length < 3) continue;
        const a = xsAt[0], b = xsAt[xsAt.length - 1];
        const s = new THREE.Mesh(new THREE.BoxGeometry(b - a, 0.014, 0.03), wire);
        s.position.set((a + b) / 2, y, zAt((a + b) / 2, y) - 0.04); s.rotation.x = -0.25; g.add(s);
      }
    }
    // frame: a carbon tube following the polygon edge at the surface depth, so it hugs the bumper's curve
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length];
      const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.04));
      for (let k = 0; k < n; k++) { const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n; pts.push(new THREE.Vector3(x, y, zAt(x, y) - 0.012)); }
    }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.05), pts.length * 3, 0.0085, 8, true), carbon));
    if (op.divider !== undefined) for (const s of [-1, 1]) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.02, y1 - y0, 0.03), carbon); d.position.set(s * op.divider, (y0 + y1) / 2, zAt(op.divider, (y0 + y1) / 2) - 0.02); g.add(d); }
  }
  return g;
}

function buildLeanCabinAndDriver(accentHex = 0xb9531a, cabin?: ScanSpec['cabin']): THREE.Group {
  const g = new THREE.Group();
  const dark = std(0x111216, 0.82, 0.08);
  const helmet = std(0xf2f2f4, 0.24, 0.12);
  const visor = std(0x0a1018, 0.08, 0.65);
  const acc = std(accentHex, 0.45, 0.20);
  const add = mesher(g);
  // Floor, dash, steering wheel & two bucket seats (4 shared materials -> collapses to 4 draws!)
  add(new THREE.BoxGeometry(1.44, 0.04, 1.85), dark, 0, 0.34, -0.08);
  add(new THREE.BoxGeometry(1.48, 0.36, 0.48), dark, 0, 0.80, 0.58);
  add(new THREE.BoxGeometry(0.24, 0.14, 0.025), visor, -0.05, 0.90, 0.38, -0.30, 0, 0);
  add(new THREE.TorusGeometry(0.16, 0.018, 8, 22), dark, 0.40, 0.90, 0.38, -0.35, 0, 0);
  for (const sx of [0.40, -0.40]) {
    add(new THREE.BoxGeometry(0.48, 0.12, 0.52), dark, sx, 0.40, -0.18);
    add(new THREE.BoxGeometry(0.46, 0.68, 0.12), dark, sx, 0.74, -0.52, -0.36, 0, 0);
    add(new THREE.BoxGeometry(0.24, 0.20, 0.10), dark, sx, 1.06, -0.64, -0.36, 0, 0);
  }
  add(new THREE.BoxGeometry(1.36, 0.46, 0.06), dark, 0, 0.60, -0.92);
  // Driver torso, shoulders, arms & white racing helmet with tinted visor + accent stripe — in their own 'driver' group
  // (the same frame as buildDriver's: lowered 6 cm), so the game can hide this stand-in and seat the player's avatar
  const dg = new THREE.Group();
  dg.name = 'driver';
  dg.position.y = -0.06;
  g.add(dg);
  const addD = mesher(dg);
  const X = 0.40;
  addD(new THREE.BoxGeometry(0.36, 0.44, 0.22), dark, X, 0.78, -0.34, -0.22, 0, 0);
  addD(new THREE.BoxGeometry(0.08, 0.42, 0.08), dark, X + 0.21, 0.90, 0.02, 1.32, 0, 0);
  addD(new THREE.BoxGeometry(0.08, 0.42, 0.08), dark, X - 0.21, 0.90, 0.02, 1.32, 0, 0);
  const hs = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), helmet);
  hs.position.set(X, 1.14, -0.46); hs.scale.set(0.92, 1.0, 1.1); dg.add(hs);
  const vs = new THREE.Mesh(new THREE.SphereGeometry(0.156, 16, 10, Math.PI / 2 - 0.95, 1.9, 1.2, 0.5), visor);
  vs.position.set(X, 1.14, -0.46); vs.scale.set(0.93, 1.0, 1.11); dg.add(vs);
  addD(new THREE.BoxGeometry(0.035, 0.018, 0.24), acc, X, 1.28, -0.46);
  if (cabin?.xOffset) g.position.x += cabin.xOffset;
  if (cabin?.yOffset) g.position.y += cabin.yOffset;
  if (cabin?.zOffset) g.position.z += cabin.zOffset;
  return g;
}

// ---- interior, trunk, hinges and struts (car frame, metres) ----
function rbox(w: number, h: number, d: number, r: number, mat: THREE.Material): THREE.Mesh {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: r * 0.35, bevelThickness: r * 0.35, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -d / 2);
  return new THREE.Mesh(g, mat);
}

function buildSeat(sx: number, x: number, z: number, accentHex = 0xb9531a): THREE.Group {
  const g = new THREE.Group();
  const alc = std(0x141416, 0.95, 0.05), leather = std(0x0e0e10, 0.55, 0.1), accent = std(accentHex, 0.5, 0.2), metal = std(0x2a2c30, 0.4, 0.9);
  const put = (m: THREE.Mesh, px: number, py: number, pz: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => { m.position.set(px, py, pz); m.rotation.set(rx, ry, rz); g.add(m); return m; };
  put(rbox(0.5, 0.13, 0.56, 0.04, alc), 0, 0.44, 0.0, Math.PI / 2, 0, 0).scale.set(1, 1, 1);          // cushion (rbox is built in xy, so lay it flat)
  put(rbox(0.46, 0.62, 0.12, 0.05, alc), 0, 0.76, -0.34, -0.38, 0, 0);                                  // backrest
  for (const s of [-1, 1]) {
    put(rbox(0.07, 0.5, 0.16, 0.03, leather), s * 0.25, 0.72, -0.3, -0.38, 0, 0);                     // backrest bolsters
    put(rbox(0.07, 0.12, 0.5, 0.03, leather), s * 0.27, 0.48, 0.0, Math.PI / 2, 0, 0);                // cushion bolsters
  }
  put(rbox(0.26, 0.22, 0.1, 0.04, alc), 0, 1.1, -0.47, -0.38, 0, 0);                                    // integrated headrest
  put(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.012), accent), 0, 0.76, -0.275, -0.38, 0, 0);    // accent centre stripe
  put(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.46), accent), 0, 0.51, 0.0);
  put(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.4), metal), 0, 0.33, 0.0);                      // seat base plate
  for (const s of [-1, 1]) put(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.5), metal), s * 0.18, 0.3, 0.0);   // rails
  g.position.set(x, -0.07, z);                       // seats folded down and back so a helmeted driver clears the roof
  g.userData.sx = sx;
  return g;
}

function buildCabin(accentHex = 0xb9531a, cabin?: ScanSpec['cabin'], hasTrunk = true): THREE.Group {
  const g = new THREE.Group();
  const dark = std(0x0d0e10, 0.8, 0.1), carpet = std(0x16171a, 0.98, 0), accent = std(accentHex, 0.5, 0.2), plastic = std(0x1b1c20, 0.6, 0.2);
  const lea = std(0x0a0a0c, 0.5, 0.1), chrome = std(0xb9bcc3, 0.2, 1), screen = new THREE.MeshStandardMaterial({ color: 0x06121a, emissive: 0x0a3a58, emissiveIntensity: 1.2, roughness: 0.2, metalness: 0.2 });
  const dial = new THREE.MeshStandardMaterial({ color: 0x0a0a0c, emissive: 0xff8a2a, emissiveIntensity: 0.9, roughness: 0.4 });
  const add = mesher(g);
  add(new THREE.BoxGeometry(1.5, 0.02, 2.0), carpet, 0, 0.315, -0.1);                           // floor
  add(new THREE.BoxGeometry(0.3, 0.12, 1.9), carpet, 0, 0.38, -0.1);                            // transmission tunnel
  // dashboard: side profile extruded across the car
  const prof = new THREE.Shape([[0.84, 0.58], [0.84, 0.97], [0.62, 0.97], [0.44, 0.94], [0.36, 0.88], [0.34, 0.6]].map(([zz, yy]) => new THREE.Vector2(-zz, yy)));
  const dg = new THREE.ExtrudeGeometry(prof, { depth: 1.56, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
  dg.translate(0, 0, -0.78); dg.rotateY(Math.PI / 2);
  add(dg, plastic, 0, 0, 0);
  add(new THREE.BoxGeometry(1.5, 0.012, 0.5), lea, 0, 0.98, 0.62);                              // leather dash pad
  add(new THREE.BoxGeometry(1.5, 0.008, 0.012), accent, 0, 0.95, 0.40);                         // copper stitch line
  add(new THREE.BoxGeometry(0.56, 0.13, 0.24), lea, 0.38, 1.0, 0.6);                            // instrument hood (driver, left)
  for (const dx of [0.24, 0.5]) add(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 28), dial, dx + 0.02, 0.99, 0.49, Math.PI / 2 - 0.45, 0, 0);
  add(new THREE.BoxGeometry(0.3, 0.17, 0.025), screen, -0.05, 0.9, 0.39, -0.32, 0, 0);          // centre screen
  for (const vx of [-0.45, -0.3, 0.2, 0.34]) add(new THREE.BoxGeometry(0.1, 0.03, 0.02), chrome, vx, 0.86, 0.385);   // air vents
  add(new THREE.BoxGeometry(0.22, 0.2, 1.0), plastic, 0, 0.46, -0.05);                          // centre console
  add(new THREE.BoxGeometry(0.18, 0.012, 0.3), lea, 0, 0.565, -0.2);                            // armrest pad
  add(new THREE.CylinderGeometry(0.028, 0.02, 0.1, 18), chrome, 0, 0.63, 0.22);                  // shifter
  add(new THREE.SphereGeometry(0.035, 18, 14), lea, 0, 0.69, 0.22);
  for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 14), chrome, -0.04 + (i % 3) * 0.04, 0.575, 0.0 + Math.floor(i / 3) * 0.04);   // switchgear
  // steering wheel (driver is on the left, +x)
  const sw = new THREE.Group();
  sw.position.set(0.4, 0.9, 0.38); sw.rotation.x = -0.35;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.017, 14, 48), lea); rim.scale.set(1, 0.92, 1); sw.add(rim);
  const stitch = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.0045, 6, 48), accent); stitch.position.z = 0.017; stitch.scale.set(1, 0.92, 1); sw.add(stitch);
  sw.add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.03, 20), dark).rotateX(Math.PI / 2));
  for (const a of [Math.PI / 2, Math.PI * 0.18, Math.PI * 0.82]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.028, 0.012), plastic); sp.position.set(Math.cos(a) * 0.09, Math.sin(a) * 0.09 - 0.0, 0); sp.rotation.z = a; sw.add(sp);
  }
  g.add(sw);
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 14), dark, 0.4, 0.78, 0.5, Math.PI / 2 + 0.35, 0, 0);       // column
  for (const px of [0.3, 0.42]) add(new THREE.BoxGeometry(0.09, 0.012, 0.05), chrome, px, 0.4, 0.74, 0.7, 0, 0);   // pedals
  g.add(buildSeat(1, 0.4, -0.2, accentHex), buildSeat(-1, -0.4, -0.2, accentHex));
  // rear bulkhead / parcel shelf, headliner, mirror (tighter inside low mid-engine teardrop canopies)
  if (hasTrunk) {
    add(new THREE.BoxGeometry(1.5, 0.5, 0.05), dark, 0, 0.62, -0.98);
    add(new THREE.BoxGeometry(1.4, 0.03, 0.9), dark, 0, 0.9, -1.4);                              // parcel shelf under the fastback glass
    add(new THREE.BoxGeometry(0.95, 0.03, 1.2), std(0x18191c, 0.95, 0), 0, 1.3, -0.5);             // headliner, inside the roof
  } else {
    add(new THREE.BoxGeometry(1.25, 0.44, 0.05), dark, 0, 0.58, -0.78);
    add(new THREE.BoxGeometry(0.68, 0.02, 0.52), std(0x18191c, 0.95, 0), 0, 1.15, -0.06);
  }
  add(new THREE.BoxGeometry(0.16, 0.05, 0.03), dark, 0, hasTrunk ? 1.2 : 1.12, 0.45);              // rear-view mirror
  if (cabin?.yOffset) g.position.y += cabin.yOffset;
  if (cabin?.zOffset) g.position.z += cabin.zOffset;
  return g;
}

function buildTrunk(rearLimitZ = -2.18, halfW = 0.65, beltY = 1.08): THREE.Group {
  const g = new THREE.Group();
  const add = mesher(g);
  const carpet = std(0x18191c, 0.98, 0), trim = std(0x101114, 0.85, 0.1), metal = std(0x3a3d42, 0.5, 0.8);
  const zBack = Math.max(-2.18, rearLimitZ);
  const zFront = Math.min(-1.04, zBack + 0.92);
  const len = Math.max(0.42, zFront - zBack);
  const zMid = (zFront + zBack) * 0.5;
  const w = Math.min(1.26, halfW * 2);
  const wallH = Math.min(0.42, Math.max(0.22, beltY - 0.62));
  const yWall = 0.58 + wallH * 0.5;
  add(new THREE.BoxGeometry(w, 0.04, len), carpet, 0, 0.58, zMid);
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.05, wallH, len), trim, sx * (w * 0.5), yWall, zMid);
    add(new THREE.CylinderGeometry(0.40, 0.40, 0.18, 28, 1, false, 0, Math.PI), trim, sx * (w * 0.42), 0.35, zMid, 0, 0, Math.PI / 2);
  }
  add(new THREE.BoxGeometry(w + 0.04, wallH, 0.04), trim, 0, yWall, zBack);
  add(new THREE.CylinderGeometry(Math.min(0.28, len * 0.32), Math.min(0.28, len * 0.32), 0.025, 36), carpet, 0, 0.61, zMid - len * 0.14);
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 14), metal, 0, 0.625, zMid - len * 0.14);
  add(new THREE.BoxGeometry(w * 0.78, Math.min(0.18, wallH * 0.6), 0.04), trim, 0, 0.68, zFront);
  add(new THREE.BoxGeometry(0.2, 0.012, 0.1), metal, w * 0.34, 0.61, zFront - 0.14);
  return g;
}

// A clean top skin for a panel: rasterise the scan's top-facing triangles into a height grid over the panel's footprint, fill the holes from their
// neighbours, lightly smooth, and mesh it. This keeps the scan's shape but drops its tears, folds and overlapping sheets.
function topSkin(tris: Tri[], origin: THREE.Vector3, b: number[], nx: number, nz: number): Tri[] {
  const X0 = origin.x + b[0], X1 = origin.x + b[1], Z0 = origin.z + b[2], Z1 = origin.z + b[3];
  const gx = (X1 - X0) / nx, gz = (Z1 - Z0) / nz, W = nx + 1;
  const H = new Float32Array(W * (nz + 1)).fill(-1e9);
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (const t of tris) {
    const a = t[0].p, bv = t[1].p, c = t[2].p;
    const minx = Math.min(a.x, bv.x, c.x), maxx = Math.max(a.x, bv.x, c.x), minz = Math.min(a.z, bv.z, c.z), maxz = Math.max(a.z, bv.z, c.z);
    if (maxx < X0 || minx > X1 || maxz < Z0 || minz > Z1) continue;
    n.copy(e1.copy(bv).sub(a)).cross(e2.copy(c).sub(a));
    const len = n.length();
    if (len < 1e-12 || Math.abs(n.y) / len < 0.25) continue;
    const den = (bv.z - c.z) * (a.x - c.x) + (c.x - bv.x) * (a.z - c.z);
    if (Math.abs(den) < 1e-14) continue;
    for (let j = Math.max(0, Math.ceil((minz - Z0) / gz)); j <= Math.min(nz, Math.floor((maxz - Z0) / gz)); j++) for (let i = Math.max(0, Math.ceil((minx - X0) / gx)); i <= Math.min(nx, Math.floor((maxx - X0) / gx)); i++) {
      const x = X0 + i * gx, z = Z0 + j * gz;
      const l1 = ((bv.z - c.z) * (x - c.x) + (c.x - bv.x) * (z - c.z)) / den, l2 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const y = l1 * a.y + l2 * bv.y + l3 * c.y;
      if (y > H[j * W + i]) H[j * W + i] = y;
    }
  }
  // fill holes from known neighbours
  for (let pass = 0; pass < 400; pass++) {
    let any = false;
    const next = H.slice();
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      if (H[j * W + i] > -1e8) continue;
      let s = 0, k = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii > nx || jj > nz) continue; const v = H[jj * W + ii]; if (v > -1e8) { s += v; k++; } }
      if (k) { next[j * W + i] = s / k; any = true; }
    }
    H.set(next);
    if (!any) break;
  }
  for (let i = 0; i < H.length; i++) if (H[i] < -1e8) H[i] = 0;
  for (let pass = 0; pass < 2; pass++) {           // light smoothing, edges kept
    const s = H.slice();
    for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) H[j * W + i] = 0.5 * s[j * W + i] + 0.125 * (s[j * W + i - 1] + s[j * W + i + 1] + s[(j - 1) * W + i] + s[(j + 1) * W + i]);
  }
  const vx = (i: number, j: number): Vtx => {
    const h = H[j * W + i];
    const dx = (H[j * W + Math.min(nx, i + 1)] - H[j * W + Math.max(0, i - 1)]) / (gx * (Math.min(nx, i + 1) - Math.max(0, i - 1)));
    const dz = (H[Math.min(nz, j + 1) * W + i] - H[Math.max(0, j - 1) * W + i]) / (gz * (Math.min(nz, j + 1) - Math.max(0, j - 1)));
    return { p: new THREE.Vector3(X0 + i * gx, h, Z0 + j * gz), n: new THREE.Vector3(-dx, 1, -dz).normalize(), uv: new THREE.Vector2(i / nx, j / nz) };
  };
  const out: Tri[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = vx(i, j), bb = vx(i + 1, j), c = vx(i + 1, j + 1), d = vx(i, j + 1);
    out.push([a, d, bb], [bb, d, c]);              // wound so the normal faces up
  }
  return out;
}

// the driver: racing suit, gloves on the wheel, boots on the pedals and a full-face helmet with a tinted visor, seated in the left (driver) seat
function buildDriver(accentHex = 0xb9531a, cabin?: ScanSpec['cabin']): THREE.Group {
  const g = new THREE.Group();
  g.name = 'driver';
  const suit = new THREE.MeshStandardMaterial({ color: 0x1a1b20, roughness: 0.7, metalness: 0.05 });
  const suitAcc = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.6, metalness: 0.05 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.8 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x101012, roughness: 0.6, metalness: 0.1 });
  const shell = new THREE.MeshPhysicalMaterial({ color: 0xf2f2f4, roughness: 0.25, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 });
  const stripe = new THREE.MeshPhysicalMaterial({ color: accentHex, roughness: 0.3, metalness: 0.2, clearcoat: 1 });
  const visor = new THREE.MeshPhysicalMaterial({ color: 0x0a1018, roughness: 0.05, metalness: 0.6, clearcoat: 1, envMapIntensity: 2 });
  const X = 0.4;
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material): void => {
    const len = a.distanceTo(b);
    const me = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 6, 12), m);
    me.position.copy(a).add(b).multiplyScalar(0.5);
    me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(me);
  };
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const pelvis = V(X, 0.58, -0.22), chest = V(X, 0.88, -0.4), neck = V(X, 1.0, -0.45);
  limb(pelvis, chest, 0.15, suit);                                   // torso
  limb(V(X, 0.84, -0.3), V(X, 0.84, -0.3), 0.001, suit);
  const shoulderL = V(X + 0.2, 0.91, -0.4), shoulderR = V(X - 0.2, 0.91, -0.4);
  const elbowL = V(X + 0.26, 0.82, 0.02), elbowR = V(X - 0.26, 0.82, 0.02);
  const handL = V(X + 0.17, 0.93, 0.36), handR = V(X - 0.17, 0.93, 0.36);   // ten and two on the wheel
  for (const [s, e, h] of [[shoulderL, elbowL, handL], [shoulderR, elbowR, handR]] as [THREE.Vector3, THREE.Vector3, THREE.Vector3][]) {
    limb(s, e, 0.05, suit); limb(e, h, 0.045, suit);
    const gl = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), glove); gl.position.copy(h); gl.scale.set(1, 0.9, 1.15); g.add(gl);
  }
  for (const s of [-1, 1]) {                                          // legs
    const hip = V(X + s * 0.1, 0.55, -0.15), knee = V(X + s * 0.11, 0.62, 0.22), ankle = V(X + s * 0.1, 0.42, 0.62);
    limb(hip, knee, 0.075, suit); limb(knee, ankle, 0.06, suit);
    const bt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.22), boot); bt.position.set(X + s * 0.1, 0.4, 0.7); bt.rotation.x = 0.5; g.add(bt);
  }
  limb(V(X - 0.16, 0.95, -0.3), V(X + 0.16, 0.95, -0.3), 0.03, suitAcc);      // shoulder harness bar
  const belt1 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.01), suitAcc); belt1.position.set(X - 0.1, 0.86, -0.18); belt1.rotation.x = -0.25; belt1.rotation.z = 0.12; g.add(belt1);
  const belt2 = belt1.clone(); belt2.position.x = X + 0.1; belt2.rotation.z = -0.12; g.add(belt2);
  limb(neck, V(X, 1.05, -0.45), 0.06, suit);                          // neck / HANS collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.03, 10, 24), suitAcc); collar.position.set(X, 0.98, -0.44); collar.rotation.x = Math.PI / 2 - 0.3; g.add(collar);
  // helmet: shell, visor opening, chin bar, rear spoiler, copper stripes
  const head = new THREE.Group();
  head.position.set(X, 1.14, -0.47);
  head.rotation.x = 0.05;
  const hs = new THREE.Mesh(new THREE.SphereGeometry(0.155, 36, 26), shell); hs.scale.set(0.92, 1.0, 1.1); head.add(hs);
  const vs = new THREE.Mesh(new THREE.SphereGeometry(0.16, 28, 18, Math.PI / 2 - 0.95, 1.9, 1.2, 0.5), visor); vs.scale.set(0.93, 1.0, 1.11); head.add(vs);
  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), shell); chin.position.set(0, -0.075, 0.095); chin.scale.set(1.0, 0.8, 1.1); head.add(chin);
  for (const sz of [-0.02, 0.02]) { const st = new THREE.Mesh(new THREE.TorusGeometry(0.157, 0.008, 6, 40, Math.PI), stripe); st.rotation.y = Math.PI / 2; st.rotation.z = Math.PI / 2; st.position.set(sz * 0, 0.0, 0.0); st.scale.set(1.1, 0.92, 1); st.position.x = sz; head.add(st); }
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.07), stripe); spoiler.position.set(0, 0.06, -0.17); spoiler.rotation.x = -0.2; head.add(spoiler);
  g.add(head);
  g.position.y = -0.06 + (cabin?.yOffset ?? 0);
  g.position.z = cabin?.zOffset ?? 0;
  return g;
}

// black cowl panel with the wiper trough: closes the gap between the hood and the windshield (the scan has holes there) and reads as a real part
function buildCowl(cowlZ = 0.87, cowlY = 1.035): THREE.Group {
  const g = new THREE.Group();
  if (cowlY <= 0) return g;
  const plastic = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.75, metalness: 0.1 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb9bcc3, roughness: 0.2, metalness: 1 });
  for (const sx of [-1, 1]) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.025, 0.15), plastic);
    seg.position.set(sx * 0.32, cowlY, cowlZ);
    seg.rotation.z = -sx * 0.03;
    g.add(seg);
  }
  for (let i = 0; i < 8; i++) { const slot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.004, 0.012), new THREE.MeshStandardMaterial({ color: 0x020203 })); slot.position.set(-0.45 + i * 0.13, cowlY + 0.014, cowlZ + 0.055); g.add(slot); }   // drain slots
  for (const sx of [-1, 1]) {                                                                                                                                         // wiper pivots
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 12), chrome); p.position.set(sx * 0.3, cowlY + 0.02, cowlZ - 0.01); g.add(p);
  }
  return g;
}

// wheel-well hardware per corner: control arms, knuckle, damper with coil spring, tie rod, anti-roll bars, rear driveshaft
function buildSuspension(spec: ScanSpec): THREE.Group {
  const g = new THREE.Group();
  const add = mesher(g);
  const W = spec.wheels;
  const alu = std(0xa9adb4, 0.35, 0.9), blk = std(0x101113, 0.55, 0.6), spring = std(0xe2561f, 0.4, 0.5), damper = std(0x1d1e22, 0.35, 0.8), gold = std(0xd3a13a, 0.3, 0.9);
  const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material): void => {
    const len = a.distanceTo(b);
    const me = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), m);
    me.position.copy(a).add(b).multiplyScalar(0.5);
    me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(me);
  };
  const corners: [boolean, number][] = [[true, 1], [true, -1], [false, 1], [false, -1]];
  for (const [front, sx] of corners) {
    const z = front ? W.frontZ : W.rearZ, x = (front ? W.frontX : W.rearX) * sx, inward = -sx;
    const hub = new THREE.Vector3(x + inward * 0.1, W.centreY * W.scale, z);
    // lower wishbone (two legs to the subframe), upper arm, tie rod
    bar(hub.clone().add(new THREE.Vector3(0, -0.13, 0)), new THREE.Vector3(x + inward * 0.5, 0.27, z + 0.25), 0.014, alu);
    bar(hub.clone().add(new THREE.Vector3(0, -0.13, 0)), new THREE.Vector3(x + inward * 0.5, 0.27, z - 0.25), 0.014, alu);
    bar(hub.clone().add(new THREE.Vector3(0, 0.16, 0)), new THREE.Vector3(x + inward * 0.5, 0.58, z + 0.1), 0.012, alu);
    bar(hub.clone().add(new THREE.Vector3(0, 0.04, front ? -0.1 : 0.1)), new THREE.Vector3(x + inward * 0.5, 0.36, front ? -0.28 : 0.28), 0.008, blk);
    // knuckle
    add(new THREE.BoxGeometry(0.05, 0.32, 0.1), blk, hub.x, hub.y, hub.z - (front ? 0.02 : -0.02));
    // damper + coil spring (a real helix), mounted on the lower arm and running to the arch top
    const lo = new THREE.Vector3(x + inward * 0.12, 0.3, z + (front ? 0.04 : -0.04)), hi = new THREE.Vector3(x + inward * 0.2, 0.78, z + (front ? 0.02 : -0.02));
    bar(lo, hi, 0.022, damper);
    bar(lo.clone().lerp(hi, 0.55), hi, 0.016, gold);
    const pts: THREE.Vector3[] = [];
    const axis = hi.clone().sub(lo), up = axis.clone().normalize();
    const side = new THREE.Vector3(1, 0, 0).cross(up).normalize(), side2 = up.clone().cross(side);
    for (let i = 0; i <= 90; i++) {
      const t = i / 90, a = t * Math.PI * 2 * 7;
      pts.push(lo.clone().addScaledVector(axis, 0.08 + t * 0.84).addScaledVector(side, Math.cos(a) * 0.052).addScaledVector(side2, Math.sin(a) * 0.052));
    }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.0065, 6), spring));
    if (!front) bar(new THREE.Vector3(inward * 0.2 * sx, 0.34, z), new THREE.Vector3(hub.x, hub.y, hub.z), 0.026, blk);   // driveshaft
  }
  // anti-roll bars
  for (const [z, y] of [[W.frontZ - 0.28, 0.3], [W.rearZ + 0.28, 0.32]]) {
    bar(new THREE.Vector3(-0.6, y, z), new THREE.Vector3(0.6, y, z), 0.016, blk);
    bar(new THREE.Vector3(0.6, y, z), new THREE.Vector3(0.68, y + 0.04, z + (z > 0 ? 0.22 : -0.22)), 0.012, blk);
    bar(new THREE.Vector3(-0.6, y, z), new THREE.Vector3(-0.68, y + 0.04, z + (z > 0 ? 0.22 : -0.22)), 0.012, blk);
  }
  add(new THREE.BoxGeometry(0.34, 0.2, 0.3), blk, 0, 0.28, W.rearZ);        // rear differential
  return g;
}

// Class-A automotive smooth normals: area-weighted shared-vertex normals + 3-pass crease-preserving edge-adjacency fairing
// (eliminates 7cm voxel stepping artifacts so clearcoat & skyline reflections glide cleanly across curved sheetmetal)
function smoothNormals(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const keyToId = new Map<string, number>();
  const vertIds = new Int32Array(pos.count);
  const acc: number[] = [];
  let uniq = 0;
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`;
    let id = keyToId.get(k);
    if (id === undefined) { id = uniq++; keyToId.set(k, id); acc.push(0, 0, 0); }
    vertIds[i] = id;
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const adj: number[][] = Array.from({ length: uniq }, () => []);
  for (let t = 0; t < pos.count; t += 3) {
    a.fromBufferAttribute(pos, t); b.fromBufferAttribute(pos, t + 1); c.fromBufferAttribute(pos, t + 2);
    n.copy(b).sub(a).cross(c.clone().sub(a));
    const i0 = vertIds[t], i1 = vertIds[t + 1], i2 = vertIds[t + 2];
    acc[i0 * 3] += n.x; acc[i0 * 3 + 1] += n.y; acc[i0 * 3 + 2] += n.z;
    acc[i1 * 3] += n.x; acc[i1 * 3 + 1] += n.y; acc[i1 * 3 + 2] += n.z;
    acc[i2 * 3] += n.x; acc[i2 * 3 + 1] += n.y; acc[i2 * 3 + 2] += n.z;
    adj[i0].push(i1, i2); adj[i1].push(i0, i2); adj[i2].push(i0, i1);
  }
  let cur = new Float32Array(uniq * 3);
  for (let u = 0; u < uniq; u++) {
    const x = acc[u * 3], y = acc[u * 3 + 1], z = acc[u * 3 + 2];
    const l = Math.hypot(x, y, z) || 1;
    cur[u * 3] = x / l; cur[u * 3 + 1] = y / l; cur[u * 3 + 2] = z / l;
  }
  // 4-pass crease-preserving Laplacian normal smoothing (preserves sharp >42 deg character lines, removes micro-dimples)
  let nxt = new Float32Array(uniq * 3);
  for (let pass = 0; pass < 4; pass++) {
    for (let u = 0; u < uniq; u++) {
      const nx = cur[u * 3], ny = cur[u * 3 + 1], nz = cur[u * 3 + 2];
      let sx = nx * 1.4, sy = ny * 1.4, sz = nz * 1.4;
      const nb = adj[u];
      for (let k = 0; k < nb.length; k++) {
        const v = nb[k];
        const vx = cur[v * 3], vy = cur[v * 3 + 1], vz = cur[v * 3 + 2];
        const d = nx * vx + ny * vy + nz * vz;
        if (d > 0.72) {
          const w = (d - 0.72) / 0.28;
          sx += vx * w; sy += vy * w; sz += vz * w;
        }
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      nxt[u * 3] = sx / l; nxt[u * 3 + 1] = sy / l; nxt[u * 3 + 2] = sz / l;
    }
    const tmp = cur; cur = nxt; nxt = tmp;
  }
  const nm = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const u = vertIds[i];
    nm[i * 3] = cur[u * 3]; nm[i * 3 + 1] = cur[u * 3 + 1]; nm[i * 3 + 2] = cur[u * 3 + 2];
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(nm, 3));
}

// Textured shells (game_ready.py): one normal per position across every primitive of a LOD file (so UV seams, the paint / trim
// border and the panel cuts never crease), then a light crease-preserving fairing. 12-17: the five paint-split shells (aurelia, corsair,
// legacy_gtr, solstice_r, sovereign) shipped normals split along their UV seams (a third of the vertices >5 deg off their twin at the same
// position, a fifth >20 deg), which read as hard-edged dark/light blotches in the clearcoat; every image-to-mesh shell also carries ~15 deg
// (p90) of facet noise between neighbours that broke reflections into patches. Character lines sharper than ~44 deg stay sharp.
function fairShellNormals(geos: THREE.BufferGeometry[], passes = 2): void {
  const keyToId = new Map<number, number>();
  const ids: Int32Array[] = [];
  let uniq = 0;
  for (const geo of geos) {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const id = new Int32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      // 0.5 mm grid, 15 bits per axis (+-8 m): an exact integer key below 2^53
      const k = (Math.round(pos.getX(i) * 2000) + 16384) * 1073741824 + (Math.round(pos.getY(i) * 2000) + 16384) * 32768 + (Math.round(pos.getZ(i) * 2000) + 16384);
      let u = keyToId.get(k);
      if (u === undefined) { u = uniq++; keyToId.set(k, u); }
      id[i] = u;
    }
    ids.push(id);
  }
  const acc = new Float64Array(uniq * 3);
  const cnt = new Float64Array(uniq);
  const deg = new Int32Array(uniq + 1);
  const tri = (geo: THREE.BufferGeometry, f: (a: number, b: number, c: number) => void): void => {
    const idx = geo.index ? geo.index.array : null;
    const n = idx ? idx.length : (geo.getAttribute('position') as THREE.BufferAttribute).count;
    for (let t = 0; t + 2 < n; t += 3) f(idx ? idx[t] : t, idx ? idx[t + 1] : t + 1, idx ? idx[t + 2] : t + 2);
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e = new THREE.Vector3();
  geos.forEach((geo, gi) => {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute, id = ids[gi];
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    // the shipped normals come from the denser source mesh: average them over the twins at each position (a face-normal rebuild of the
    // decimated LOD doubles its facet noise); a file without normals falls back to area-weighted face normals
    if (nrm) for (let i = 0; i < id.length; i++) { const u = id[i]; acc[u * 3] += nrm.getX(i); acc[u * 3 + 1] += nrm.getY(i); acc[u * 3 + 2] += nrm.getZ(i); cnt[u]++; }
    tri(geo, (i0, i1, i2) => {
      if (!nrm) {
        a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
        b.sub(a); e.subVectors(c, a); b.cross(e);
        for (const u of [id[i0], id[i1], id[i2]]) { acc[u * 3] += b.x; acc[u * 3 + 1] += b.y; acc[u * 3 + 2] += b.z; cnt[u] = 0; }
      }
      deg[id[i0] + 1] += 2; deg[id[i1] + 1] += 2; deg[id[i2] + 1] += 2;
    });
  });
  // twins facing opposite ways (both skins of a zero-thickness fin) would cancel: those keep their own normals and stay out of the fairing
  const keep = new Uint8Array(uniq);
  for (let u = 0; u < uniq; u++) if (cnt[u] > 1 && Math.hypot(acc[u * 3], acc[u * 3 + 1], acc[u * 3 + 2]) < 0.5 * cnt[u]) keep[u] = 1;
  for (let u = 0; u < uniq; u++) deg[u + 1] += deg[u];
  const adj = new Int32Array(deg[uniq]);
  const fill = deg.slice(0, uniq);
  geos.forEach((geo, gi) => {
    const id = ids[gi];
    tri(geo, (i0, i1, i2) => {
      const u0 = id[i0], u1 = id[i1], u2 = id[i2];
      adj[fill[u0]++] = u1; adj[fill[u0]++] = u2; adj[fill[u1]++] = u0; adj[fill[u1]++] = u2; adj[fill[u2]++] = u0; adj[fill[u2]++] = u1;
    });
  });
  let cur = new Float32Array(uniq * 3), nxt = new Float32Array(uniq * 3);
  for (let u = 0; u < uniq; u++) {
    const x = acc[u * 3], y = acc[u * 3 + 1], z = acc[u * 3 + 2], l = Math.hypot(x, y, z) || 1;
    cur[u * 3] = x / l; cur[u * 3 + 1] = y / l; cur[u * 3 + 2] = z / l;
  }
  for (let p = 0; p < passes; p++) {
    for (let u = 0; u < uniq; u++) {
      const nx = cur[u * 3], ny = cur[u * 3 + 1], nz = cur[u * 3 + 2];
      let sx = nx * 1.4, sy = ny * 1.4, sz = nz * 1.4;
      for (let k = keep[u] ? deg[u + 1] : deg[u]; k < deg[u + 1]; k++) {
        const v = adj[k]; if (keep[v]) continue;
        const vx = cur[v * 3], vy = cur[v * 3 + 1], vz = cur[v * 3 + 2];
        const d = nx * vx + ny * vy + nz * vz;
        if (d > 0.72) { const w = (d - 0.72) / 0.28; sx += vx * w; sy += vy * w; sz += vz * w; }
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      nxt[u * 3] = sx / l; nxt[u * 3 + 1] = sy / l; nxt[u * 3 + 2] = sz / l;
    }
    const tmp = cur; cur = nxt; nxt = tmp;
  }
  geos.forEach((geo, gi) => {
    const id = ids[gi], nm = new Float32Array(id.length * 3), own = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    for (let i = 0; i < id.length; i++) {
      const u = id[i];
      // a twin more than 60 deg off the welded normal is a real hard edge (a sill, a lamp bezel): it stays sharp
      if (own && (keep[u] || own.getX(i) * cur[u * 3] + own.getY(i) * cur[u * 3 + 1] + own.getZ(i) * cur[u * 3 + 2] < 0.5)) {
        nm[i * 3] = own.getX(i); nm[i * 3 + 1] = own.getY(i); nm[i * 3 + 2] = own.getZ(i); continue;
      }
      nm[i * 3] = cur[u * 3]; nm[i * 3 + 1] = cur[u * 3 + 1]; nm[i * 3 + 2] = cur[u * 3 + 2];
    }
    geo.setAttribute('normal', new THREE.BufferAttribute(nm, 3));
  });
}

/** How far a texel's baked value is pulled to its palette key's (0 keeps the scan, 1 flattens it); some variation stays so panels still read as painted. */
const SHELL_DELIGHT = 0.65;
/** WebGL twin of carPaintTsl.ts shellDelightColorNode: c is the linear base colour (map already applied). */
const SHELL_DELIGHT_GLSL = `uniform vec3 uDelightKey[3];
vec3 apexDelight(vec3 c) {
  float v = max(max(c.r, c.g), max(c.b, 1e-4));
  vec3 chroma = c / v;
  float best = 0.0, ratio = 1.0;
  for (int i = 0; i < 3; i++) {
    vec3 k = uDelightKey[i];
    float kV = max(max(k.x, k.y), k.z), kVs = max(kV, 1e-4);
    float near = (1.0 - smoothstep(0.08, 0.22, length(chroma - k / kVs))) * (1.0 - smoothstep(1.6, 2.6, abs(log2(v / kVs)))) * step(1e-4, kV);
    ratio = mix(ratio, kVs / v, step(best, near));
    best = max(best, near);
  }
  return c * pow(clamp(ratio, 0.4, 3.0), best * ${SHELL_DELIGHT.toFixed(2)});
}`;

/** Up to three dominant albedo colours of a textured shell (linear RGB), area-weighted over its triangles: the paint and the main trims.
 *  Each is the median of the texels in the most covered 1/8-step sRGB cell and its neighbours; cells under 6 % of the area are not keys. */
function shellPalette(geos: THREE.BufferGeometry[], px: { w: number; h: number; d: Uint8ClampedArray | Uint8Array }): THREE.Vector3[] {
  const rgb: number[] = [], wt: number[] = [], cell: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e = new THREE.Vector3();
  for (const geo of geos) {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined, uvA = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (!pos || !uvA) continue;
    const idx = geo.index ? geo.index.array : null;
    const n = idx ? idx.length : pos.count;
    for (let t = 0; t + 2 < n; t += 3) {
      const i0 = idx ? idx[t] : t, i1 = idx ? idx[t + 1] : t + 1, i2 = idx ? idx[t + 2] : t + 2;
      a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
      const area = b.sub(a).cross(e.subVectors(c, a)).length(); if (area < 1e-10) continue;
      const u = (uvA.getX(i0) + uvA.getX(i1) + uvA.getX(i2)) / 3, v = (uvA.getY(i0) + uvA.getY(i1) + uvA.getY(i2)) / 3;
      // same image row as triClass: the maps are flipped in the texture transform, row from the top = (1 - v)
      const x = Math.min(px.w - 1, Math.max(0, Math.floor(u * px.w))), y = Math.min(px.h - 1, Math.max(0, Math.floor((1 - v) * px.h)));
      const o = (y * px.w + x) * 4, r = px.d[o], g = px.d[o + 1], bl = px.d[o + 2];
      rgb.push(r, g, bl); wt.push(area); cell.push((r >> 5) * 64 + (g >> 5) * 8 + (bl >> 5));
    }
  }
  const hist = new Float64Array(512);
  let total = 0;
  for (let i = 0; i < wt.length; i++) { hist[cell[i]] += wt[i]; total += wt[i]; }
  const lin = (s: number): number => { const x = s / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  const keys: THREE.Vector3[] = [];
  for (let k = 0; k < 3 && total > 0; k++) {
    let best = 0;
    for (let i = 1; i < 512; i++) if (hist[i] > hist[best]) best = i;
    if (hist[best] < 0.06 * total) break;
    const br = best >> 6, bg = (best >> 3) & 7, bb = best & 7;
    const near = (q: number): boolean => Math.abs((q >> 6) - br) <= 1 && Math.abs(((q >> 3) & 7) - bg) <= 1 && Math.abs((q & 7) - bb) <= 1;
    const ch = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]; let inCell = 0;
    for (let i = 0; i < cell.length; i++) if (near(cell[i])) { inCell++; ch[0][rgb[i * 3]]++; ch[1][rgb[i * 3 + 1]]++; ch[2][rgb[i * 3 + 2]]++; }
    keys.push(new THREE.Vector3(lin(byteMedian(ch[0], inCell)), lin(byteMedian(ch[1], inCell)), lin(byteMedian(ch[2], inCell))));
    for (let i = 0; i < 512; i++) if (near(i)) hist[i] = 0;
  }
  return keys;
}

export async function loadScanCar(spec: ScanSpec): Promise<CarRig> {
  if (spec.textured && !location.search.includes('scanshell=1')) return loadTexturedScanCar(spec, true);
  if (spec.textured && spec.wheelsScan) spec = { ...spec, wheels: spec.wheelsScan };          // the old shell keeps the wheels measured on it
  // body source: the clean modelled body (sovbody.ts, from the reference measurements) or, for an old scan car, a generated mesh
  const modelled = spec.body === 'modelled';
  const root: THREE.Object3D = modelled ? new THREE.Group() : (await new GLTFLoader().loadAsync(spec.glb)).scene;
  if (modelled) root.add(new THREE.Mesh(buildBodyGeometry(), new THREE.MeshStandardMaterial()));
  const paint = new THREE.Color(Number(spec.paint));
  const bb = new THREE.Box3();
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox!); } });
  const bmin = bb.min.clone(), bsz = bb.getSize(new THREE.Vector3());
  const origin = modelled ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(bmin.x + bsz.x / 2, bmin.y, bmin.z + bsz.z / 2);
  const W = spec.wheels;
  const cuts = spec.cuts !== false;                 // false = the whole scan shell with shader glass (the earlier look), no openable panels
  // On mid/low iGPUs during driving (region.html), keep full cut glass + recessed front grille + cockpit/driver,
  // but skip separate openable door/hood/trunk pivot subtrees, hidden gas struts, underbody, and 22-draw showroom wheels
  // so batchStatic collapses the player car from ~156 draws -> ~30 draws with identical chase/cockpit visuals!
  const leanDriving = typeof window !== 'undefined'
    && (window as unknown as { perfTier?: string }).perfTier !== 'high'
    && !/showroom|garage/i.test(location.pathname);
  const pnames = (cuts && !leanDriving) ? Object.keys(spec.panels).slice(0, 4) : [];
  const pmin: THREE.Vector3[] = [], pmax: THREE.Vector3[] = [];      // seam boxes are gone: the gaps are real cuts now
  for (let i = 0; i < 4; i++) { pmin.push(new THREE.Vector3(9, 9, 9)); pmax.push(new THREE.Vector3(9, 9, 9)); }
  const noDisc = location.search.includes('nodisc');

  // paint is a live material the player can change: colour, metallic flake, finish (0 gloss, 1 satin, 2 matte, 3 chrome)
  // Physically-calibrated OEM automotive multi-stage paint: rich pigmented basecoat + realistic urethane clearcoat (no plastic-wrap glare)
  const uni = { uPaint: { value: new THREE.Vector3(paint.r, paint.g, paint.b) }, uFlake: { value: 0.30 }, uFinish: { value: 0 }, uPearl: { value: new THREE.Vector3(paint.r, paint.g, paint.b) }, uPearlAmt: { value: 0 } };
  const mat = new THREE.MeshPhysicalMaterial({ metalness: 0.42, roughness: 0.34, clearcoat: 0.52, clearcoatRoughness: 0.16, ior: 1.46, specularIntensity: 0.50, envMapIntensity: 0.78, side: THREE.DoubleSide });
  mat.userData.allowCarProbe = true; // Class-A Taubin + crease-preserving smoothed normals: enable real-time local skyline/bridge/neon CarProbe reflections on clearcoat paint
  mat.userData.__apexCarPaintSpec = { spec, origin: origin.clone(), size: bsz.clone(), cuts, discardWheels: !noDisc, paintHex: paint.getHex() };
  const grilleStyleNum = spec.shader?.grilleStyle === 'ev' ? 0 : spec.shader?.grilleStyle === 'truck' ? 2 : 1;
  const gLoY = spec.shader?.grilleLoY ?? (grilleStyleNum === 2 ? 0.52 : 0.34);
  const gHiY = spec.shader?.grilleHiY ?? (grilleStyleNum === 2 ? 1.02 : 0.60);
  const hasPhysOpenings = cuts && spec.front.openings.length > 0 ? 1 : 0;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uPaint = uni.uPaint; sh.uniforms.uFlake = uni.uFlake; sh.uniforms.uFinish = uni.uFinish; sh.uniforms.uPearl = uni.uPearl; sh.uniforms.uPearlAmt = uni.uPearlAmt;
    sh.uniforms.uOrg = { value: origin };
    sh.uniforms.uLen = { value: bsz.z };
    sh.uniforms.uWid = { value: bsz.x };
    sh.uniforms.uDisc = { value: noDisc ? 0 : 1 };
    sh.uniforms.uCut = { value: cuts ? 1 : 0 };
    sh.uniforms.uHasOpen = { value: hasPhysOpenings };
    sh.uniforms.uGrille = { value: new THREE.Vector4(gLoY, gHiY, grilleStyleNum === 2 ? 0.28 : 0.14, grilleStyleNum) };
    sh.uniforms.uSide = { value: Array.from({ length: 8 }, (_, i) => new THREE.Vector2(spec.glass.sideWindow[i % spec.glass.sideWindow.length][0], spec.glass.sideWindow[i % spec.glass.sideWindow.length][1])) };
    sh.uniforms.uGl = { value: new THREE.Vector4(spec.glass.windTop, spec.glass.windBase, spec.glass.rearBase2, spec.glass.rearTop) };
    sh.uniforms.uGlY = { value: new THREE.Vector4(spec.glass.belt - 0.04, spec.glass.belt + 0.04, spec.glass.windHalfW ?? 0.58, spec.glass.rearHalfW ?? 0.52) };
    sh.uniforms.uWh = { value: new THREE.Vector4(W.frontZ, W.rearZ, W.centreY, W.discardR) };
    sh.uniforms.uWr = { value: new THREE.Vector2(W.tyreR, W.rimR) };
    sh.uniforms.uTrim = { value: new THREE.Vector4(spec.shader?.bumperFrontY ?? 0.58, spec.shader?.bumperRearY ?? 0.62, spec.shader?.skirtY ?? 0.30, spec.shader?.archLipAdd ?? 0.095) };
    sh.uniforms.uWingC = { value: new THREE.Vector2(spec.shader?.wingCarbonZ ?? -9.0, spec.shader?.wingCarbonY ?? 9.0) };
    const hdS = spec.lamps?.head;
    const tlS = spec.lamps?.tail;
    sh.uniforms.uHeadL = { value: hdS ? new THREE.Vector4(hdS.x - 0.04, hdS.x + hdS.w + 0.02, hdS.y - 0.02, hdS.y + hdS.h + 0.02) : new THREE.Vector4(0.54, 0.88, 0.60, 0.70) };
    sh.uniforms.uHeadSlope = { value: hdS ? (hdS.tilt ?? 0.045) / Math.max(0.1, hdS.w) : 0.25 };
    sh.uniforms.uTailL = { value: tlS ? new THREE.Vector4(tlS.style === 'full-blade' ? 0.0 : Math.max(0, tlS.x - tlS.len * 0.52), tlS.x + tlS.len * 0.52, tlS.y - 0.04, tlS.y + 0.04) : new THREE.Vector4(0.34, 0.78, 0.765, 0.835) };
    sh.uniforms.uPMin = { value: pmin };
    sh.uniforms.uPMax = { value: pmax };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uFlake, uFinish, uPearlAmt, uCut, uHasOpen, uHeadSlope; uniform vec3 uPearl; uniform vec2 uSide[8], uWingC; uniform vec4 uGl, uGlY, uTrim, uHeadL, uTailL, uGrille;
      bool inSide(vec2 p) { for (int i = 0; i < 8; i++) { int j = i == 7 ? 0 : i + 1; vec2 e = uSide[j] - uSide[i]; if (dot(vec2(e.y, -e.x), p - uSide[i]) > 0.0) return false; } return true; }
      float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      uniform float uDisc, uLen, uWid; uniform vec3 uPaint, uOrg; uniform vec4 uWh; uniform vec2 uWr; uniform vec3 uPMin[4]; uniform vec3 uPMax[4]; varying vec3 vObj;
      float gBody; float gMetal; float gRough; vec3 gLamp;
      float hexEdge(vec2 p, float s) { p /= s; vec2 r = vec2(1.0, 1.7320508), h = r * 0.5; vec2 a = mod(p, r) - h, b = mod(p - h, r) - h; vec2 g = dot(a, a) < dot(b, b) ? a : b; return max(abs(g.x) * 0.866 + abs(g.y) * 0.5, abs(g.y)); }
      float sdBox(vec3 p, vec3 lo, vec3 hi) { vec3 c = (lo + hi) * 0.5, h = (hi - lo) * 0.5, q = abs(p - c) - h; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }`)
    .replace('#include <map_fragment>', `
      vec4 bk = texture2D(map, vMapUv);
      vec3 cp = vec3(vObj.x - uOrg.x, vObj.y - uOrg.y, vObj.z - uOrg.z);   // car frame: x across, y up, z along (nose +)
      float zN = cp.z / uLen, ax = abs(cp.x);
      float dw = min(length(vec2(cp.z - uWh.x, cp.y - uWh.z)), length(vec2(cp.z - uWh.y, cp.y - uWh.z)));
      if (ax > uWid * 0.22 && dw < uWh.w && uDisc > 0.5) discard;           // baked wheels are replaced by real ones
      bool wheelZone = ax > uWid * 0.27 && dw < uWr.x;
      bool tyre = wheelZone && dw > uWr.y;
      bool rim = wheelZone && dw <= uWr.y;
      bool glass = uCut < 0.5 && ((ax > 0.45 && inSide(vec2(cp.z, cp.y))) || (cp.z > uGl.x && cp.z < uGl.y && ax < uGlY.z - 0.08 + 0.13 * (cp.z - uGl.x) && cp.y > uGlY.x) || (cp.z > uGl.z && cp.z < uGl.w && ax < uGlY.w && cp.y > uGlY.y));
      bool nose = zN > 0.42;
      float gHalfW = uGrille.w > 1.5 ? uWid * 0.30 : uWid * 0.24;
      bool grille = uHasOpen < 0.5 && uGrille.w > 0.5 && nose && ax < gHalfW && cp.y > uGrille.x && cp.y < uGrille.y;
      bool intake = uHasOpen < 0.5 && nose && ax < uWid * 0.36 && cp.y > uGrille.z && cp.y < uGrille.x - 0.03;
      bool headL = nose && ax > uHeadL.x && ax < uHeadL.y && cp.y > uHeadL.z + (ax - uHeadL.x) * uHeadSlope && cp.y < uHeadL.w + (ax - uHeadL.x) * uHeadSlope;
      bool tailL = zN < -0.40 && ax >= uTailL.x && ax < uTailL.y && cp.y > uTailL.z && cp.y < uTailL.w;
      // black satin trim: lower bumpers, side skirts, arch lips, and optional baked carbon rear wing
      bool bumper = (zN > 0.44 && cp.y < uTrim.x) || (zN < -0.44 && cp.y < uTrim.y);
      bool skirt = ax > uWid * 0.32 && cp.y < uTrim.z && abs(zN) < 0.30;
      bool archLip = ax > uWid * 0.30 && dw < uWr.x + uTrim.w;
      bool carbonWing = cp.z < uWingC.x && cp.y > uWingC.y;
      float pLum = dot(uPaint, vec3(0.299, 0.587, 0.114));
      vec3 col = uPaint; gBody = 1.0; gMetal = mix(0.44, 0.24, smoothstep(0.22, 0.68, pLum)); gRough = mix(0.30, 0.40, smoothstep(0.22, 0.68, pLum)); gLamp = vec3(0.0);
      // Physical contact ambient occlusion: grounds lower rockers, wheel wells, and downward overhangs
      float aoGround = mix(0.46, 1.0, smoothstep(0.04, 0.34, cp.y));
      float aoArch = mix(0.54, 1.0, smoothstep(uWr.x, uWr.x + 0.15, dw));
      float aoUnder = mix(0.58, 1.0, smoothstep(-0.55, 0.12, normalize(vNormal).y));
      float ao = aoGround * aoArch * aoUnder;
      {
        float fl = h31(floor(cp * 1100.0));
        float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
        // Authentic automotive metallic lacquer flop (deepens grazing faces without artificial plastic rim wash)
        float flop = mix(0.72, 1.10, pow(ndv, 0.55));
        col *= mix(1.0, flop, step(uFinish, 0.5));
        col = mix(col, uPearl, uPearlAmt * smoothstep(-0.8, 0.8, cp.x * sign(cp.z + 0.01) + cp.y * 0.4));
        float aaF = 1.0 - smoothstep(0.35, 1.0, length(fwidth(cp)) * 1100.0);
        col *= 1.0 + uFlake * (fl - 0.5) * 0.55 * step(uFinish, 1.5) * aaF;
        gRough = clamp(gRough + (fl - 0.5) * 0.05 * uFlake * step(uFinish, 1.5) * aaF, 0.14, 0.90);
        if (uFinish > 2.5) { gMetal = 1.0; gRough = 0.07; gBody = 0.0; }
        else if (uFinish > 1.5) { gMetal = 0.12; gRough = 0.78; gBody = 0.0; }
        else if (uFinish > 0.5) { gMetal = 0.40; gRough = 0.42; gBody = 0.28; }
        col *= mix(0.74, 1.0, ao);
      }
      if (tyre) { col = vec3(0.016, 0.016, 0.018); gBody = 0.0; gMetal = 0.0; gRough = 0.88; }
      else if (rim) { col = vec3(0.04); gBody = 0.0; gMetal = 0.92; gRough = 0.30; }
      else if (glass) {
        float ndvG = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
        col = mix(vec3(0.025, 0.036, 0.052), vec3(0.005, 0.007, 0.011), pow(ndvG, 0.7));
        gBody = 0.75; gMetal = 0.04; gRough = 0.06;
      }
      else if (headL) {
        col = vec3(0.010, 0.012, 0.016);
        gBody = 0.25; gMetal = 0.35; gRough = 0.10; gLamp = vec3(0.0);
      }
      else if (tailL) { col = vec3(0.02, 0.004, 0.004); gBody = 0.25; gMetal = 0.2; gRough = 0.10; gLamp = vec3(0.0); }
      else if (grille || intake) {
        // Recessed automotive grille: satin frame + 3D hex honeycomb mesh / truck chrome slats over deep radiator cavity
        float fe = grille
          ? min(min(gHalfW - ax, cp.y - uGrille.x), uGrille.y - cp.y)
          : min(min(uWid * 0.36 - ax, cp.y - uGrille.z), (uGrille.x - 0.03) - cp.y);
        float hd = hexEdge(vec2(cp.x, cp.y), 0.024);
        float wire = smoothstep(0.35, 0.43, hd);
        float depth = smoothstep(0.0, 0.09, fe);
        float barFreq = uGrille.w > 1.5 ? 62.0 : 95.0;
        float bars = grille ? smoothstep(0.80, 0.94, 0.5 + 0.5 * sin(cp.y * barFreq)) : 0.0;
        float frame = 1.0 - smoothstep(0.014, 0.026, fe);
        vec3 holeC = vec3(0.003, 0.003, 0.004);
        vec3 wireC = (uGrille.w > 1.5 ? vec3(0.46, 0.48, 0.52) : vec3(0.28, 0.30, 0.34)) * (0.32 + 0.68 * (1.0 - depth * 0.65));
        col = mix(holeC, wireC, max(wire * 0.80, bars * (uGrille.w > 1.5 ? 0.92 : 0.65)));
        vec3 frameC = uGrille.w > 1.5 ? vec3(0.22, 0.24, 0.27) : vec3(0.022, 0.024, 0.028);
        col = mix(col, frameC, frame);
        gBody = 0.0; gMetal = mix(0.12, 0.92, max(wire, bars) * (1.0 - frame)); gRough = mix(0.82, 0.26, max(wire, bars));
      }
      else if (carbonWing) {
        float cw = step(0.5, fract((cp.x + cp.z) * 55.0)) * 0.006;
        col = vec3(0.018 + cw, 0.020 + cw, 0.024 + cw); gBody = 0.55; gMetal = 0.28; gRough = 0.28;
      }
      else if (bumper || skirt || archLip) {
        float grain = (h31(floor(cp * 420.0)) - 0.5) * 0.008;
        col = vec3(0.015 + grain, 0.016 + grain, 0.018 + grain) * mix(0.65, 1.0, ao);
        gBody = 0.10; gMetal = 0.12; gRough = 0.62;
      }
      else {
        float sd = 9.0;
        for (int i = 0; i < 4; i++) sd = min(sd, abs(sdBox(cp, uPMin[i], uPMax[i])));
        float seam = 1.0 - smoothstep(0.0012, 0.0028, sd);
        float bevel = smoothstep(0.0028, 0.0045, sd) * (1.0 - smoothstep(0.0045, 0.009, sd));
        col = mix(col, vec3(0.010), seam) * (1.0 + 0.16 * bevel); gBody *= 1.0 - seam; gRough = mix(gRough, 0.72, seam);
      }
      if (!gl_FrontFacing && zN > 0.30 && cp.y > 0.5) discard;
      if (!gl_FrontFacing) { col *= 0.88; gLamp = vec3(0.0); }
      diffuseColor.rgb = col;
    `)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gMetal;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gLamp;')
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= gBody;');
  };
  mat.customProgramCacheKey = () => 'scan-car-v27';

  // ---- mesh surgery: cut the scan into separate real pieces with clean edges, gaps and thickness (see scanparts.ts) ----
  const g = new THREE.Group();
  const pivots: Record<string, { pivot: THREE.Group; axis: THREE.Vector3; angle: number; t: number; target: number }> = {};
  const shells: THREE.Mesh[] = [];                 // uncut copies, only used to ray cast the true surface
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) meshes.push(m); });
  const GAP = 0.0023;
  const gl = spec.glass, fr = spec.front;
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x05080d, roughness: 0.05, metalness: 0.02, ior: 1.52, reflectivity: 0.65, transparent: true, opacity: 0.72, clearcoat: 0.65, clearcoatRoughness: 0.06, envMapIntensity: 1.15, side: THREE.DoubleSide });
  const innerMat = new THREE.MeshStandardMaterial({ color: 0x2a2b2f, roughness: 0.65, metalness: 0.5, side: THREE.DoubleSide });
  const mk = (tris: Tri[], m: THREE.Material): THREE.Mesh => new THREE.Mesh(toGeometry(tris), m);
  // prism through a convex polygon in the front (x, y) plane, nose side only (z >= zLo)
  const frontPrism = (poly: number[][], zLo: number): Region => {
    const r: Region = [];
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
      const nx = y1 - y0, ny = -(x1 - x0), len = Math.hypot(nx, ny) || 1;
      r.push(plane(nx / len, ny / len, 0, (nx * x0 + ny * y0) / len, false));
    }
    r.push(plane(0, 0, -1, -zLo, false));
    return r;
  };
  const doorZ0 = gl.doorFront, doorZ1 = gl.doorRear;
  const hoodBox = spec.panelBoxes?.hood ?? [[-0.74, 0.78, gl.windBase + 0.04], [0.74, 1.3, 2.02]];
  const trunkBox = spec.panelBoxes?.trunk ?? [[-0.82, 0.95, -2.45], [0.82, 1.3, gl.rearBase - 0.02]];
  const roofBox = spec.panelBoxes?.roof ?? [[-0.6, 1.22, gl.rearTop], [0.6, 1.6, gl.windTop]];
  const windHW = gl.windHalfW ?? 0.58;
  const rearHW = gl.rearHalfW ?? 0.52;
  const windMinY = gl.belt - 0.04;
  const rearMinY = gl.belt + 0.04;
  const panelRegions = (name: string): Region[] => {
    const s = name === 'doorR' ? -1 : 1;
    const bx = (lo: number[], hi: number[], edge: boolean[]): Region => (s > 0 ? boxRegion(lo, hi, edge) : boxRegion([-hi[0], lo[1], lo[2]], [-lo[0], hi[1], hi[2]], [edge[1], edge[0], edge[2], edge[3], edge[4], edge[5]]));
    if (name === 'doorL' || name === 'doorR') {
      const yB = gl.belt;
      return [
        bx([0.45, 0.2, doorZ1], [1.4, yB + 0.03, doorZ0], [false, false, false, true, true, true]),
        sideRegion([[doorZ1, yB - 0.03], [gl.pillarBase, yB - 0.03], [gl.pillarTop, gl.roofEdge], [doorZ1, gl.roofEdge]], s, 0.5, true).map((p, i) => (i === 0 ? { ...p, g: false } : p)),
      ];
    }
    if (name === 'hood') return [boxRegion(hoodBox[0], hoodBox[1])];
    return [boxRegion(trunkBox[0], trunkBox[1])];     // trunk
  };
  // side glass: the side surface only (so the roof edge stays paint), plus a wider band at the A-pillar so the pillar is thin like the reference
  const sideGlass = (s: number): Region[] => {
    const a = sideRegion(gl.sideWindow, s, 0.58, false);
    const b = sideRegion(gl.sideWindow, s, 0.4, false);
    b.push(plane(0, 0, -1, 0.05, false));                                                    // only ahead of z = -0.05
    b.push(s > 0 ? plane(-1, 0, -0.089, -0.5756, false) : plane(1, 0, -0.089, -0.5756, false));   // xMin falls from 0.58 to about 0.50 at the pillar base
    return [a, b];
  };
  const glassTopY = gl.roofEdge + 0.12;
  const windGlass: Region = [
    plane(0, 0, 1, gl.windBase, false), plane(0, 0, -1, -gl.windTop, false), plane(0, -1, 0, -windMinY, false), plane(0, 1, 0, glassTopY, false),
    plane(1, 0, -0.13, windHW - 0.13 * gl.windTop, false), plane(-1, 0, -0.13, windHW - 0.13 * gl.windTop, false),
  ];
  const rearGlass: Region = [
    plane(0, 0, 1, gl.rearTop, false), plane(0, 0, -1, -gl.rearBase2, false), plane(0, -1, 0, -rearMinY, false), plane(0, 1, 0, glassTopY, false),
    plane(1, 0, 0, rearHW, false), plane(-1, 0, 0, rearHW, false),
  ];
  for (const m of meshes) {
    const geo0 = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    if (!geo0.attributes.uv) geo0.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo0.attributes.position.count * 2), 2));
    smoothNormals(geo0);
    shells.push(new THREE.Mesh(geo0, mat));
    const bakedMap = (m.material as THREE.MeshStandardMaterial).map;
    if (bakedMap) mat.map = bakedMap;
    if (!mat.map) { mat.map = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); mat.map.needsUpdate = true; }
    let tris = toTris(geo0);
    // grille and intakes: cut the openings out of the nose (shape from spec.front.openings)
    if (cuts) for (const op of fr.openings) tris = clipRegion(tris, toMesh(frontPrism(op.poly, 1.6), origin), 0, 'outside');
    const toGeom = (r: Region): Region => toMesh(r, origin);
    const pieces: Record<string, { skin: Tri[]; glass: Tri[] }> = {};
    let rest = tris;
    for (const name of pnames) {
      let sp: { panel: Tri[]; rest: Tri[] };
      if (name === 'doorL' || name === 'doorR') {
        // a door is only the side-facing skin: the fender top, cowl and roof rail (which face up) stay on the body, so they do not swing open with the door
        const s = name === 'doorR' ? -1 : 1;
        const sideT: Tri[] = [], other: Tri[] = [];
        for (const t of rest) ((t[0].n.x + t[1].n.x + t[2].n.x) * s / 3 > 0.42 ? sideT : other).push(t);
        const d = splitUnion(sideT, panelRegions(name).map(toGeom), GAP);
        sp = { panel: d.panel, rest: other.concat(d.rest) };
      } else sp = splitUnion(rest, panelRegions(name).map(toGeom), GAP);
      rest = sp.rest;
      let skin = sp.panel, glass: Tri[] = [];
      if (name === 'doorL' || name === 'doorR') {
        const sg = splitUnion(skin, sideGlass(name === 'doorR' ? -1 : 1).map(toGeom), 0);
        skin = sg.rest; glass = sg.panel;
      }
      pieces[name] = { skin, glass };
    }
    // hood and trunk lid: replace torn top surfaces with a clean height-grid skin (unless preserveHood keeps a sculpted scoop)
    if (pieces.hood && !spec.panelBoxes?.preserveHood) {
      pieces.hood.skin = topSkin(tris, origin, [hoodBox[0][0] + GAP, hoodBox[1][0] - GAP, hoodBox[0][2] + GAP / 2, hoodBox[1][2] - GAP / 2], 48, 58);
    }
    if (pieces.trunk && !spec.panelBoxes?.preserveTrunk) {
      pieces.trunk.skin = topSkin(tris, origin, [trunkBox[0][0] + GAP, trunkBox[1][0] - GAP, Math.max(trunkBox[0][2], -2.32), trunkBox[1][2] - GAP / 2], 54, 14);
    }
    // glass that stays on the body: windshield, rear window, quarter windows
    let bodyGlass: Tri[] = [];
    if (cuts) for (const r of [windGlass, rearGlass, ...sideGlass(1), ...sideGlass(-1)].map(toGeom)) {
      const sg = splitUnion(rest, [r], 0); rest = sg.rest; bodyGlass = bodyGlass.concat(sg.panel);
    }
    if (cuts && !spec.panelBoxes?.preserveRoof) {
      // roof: the scan's roof has holes and folds along the glass edges, so replace it with a clean skin of the same shape
      rest = clipRegion(rest, toGeom(boxRegion(roofBox[0], roofBox[1], [false, false, false, false, false, false])), 0, 'outside');
      rest = rest.concat(topSkin(tris, origin, [roofBox[0][0], roofBox[1][0], roofBox[0][2], roofBox[1][2]], 50, 56));
    }
    g.add(mk(rest, mat));
    g.add(mk(bodyGlass, glassMat));
    for (const name of pnames) {
      const sp = spec.panels[name];
      const pv = new THREE.Group();
      const hp = new THREE.Vector3(sp.hinge[0], sp.hinge[1], sp.hinge[2]).add(origin);
      pv.position.copy(hp);
      const parts = new THREE.Group();
      parts.position.copy(hp).negate();
      parts.add(mk(pieces[name].skin, mat));
      if (pieces[name].glass.length) parts.add(mk(pieces[name].glass, glassMat));
      // edge strips follow the panel's true outer outline (skin + its glass), the liner covers only the metal, so the window stays see-through
      const th = thicken(pieces[name].skin.concat(pieces[name].glass), name === 'hood' || name === 'trunk' ? 0.045 : 0.06, pieces[name].skin);
      parts.add(mk(th.liner, innerMat), mk(th.edges, innerMat));
      pv.add(parts);
      g.add(pv);
      pivots[name] = { pivot: pv, axis: new THREE.Vector3(sp.axis[0], sp.axis[1], sp.axis[2]).normalize(), angle: sp.open, t: 0, target: 0 };
    }
  }
  (window as any).__scan = { shells, origin, THREE };   // review-room debugging: ray cast the true surface
  const detail = bodyDetail(spec, shells.map(m => m.geometry), origin, 'body', leanDriving, false);
  if (detail) g.add(detail);
  // real door handles: recessed pocket plus a flush pull, parented to the door so they swing with it
  g.updateMatrixWorld(true);
  {
    const rc = new THREE.Raycaster();
    const dark = std(0x050506, 0.5, 0.3), grip = std(0x16171a, 0.22, 0.85), chrome = std(0xcfd2d8, 0.15, 1);
    for (const [name, sx] of [['doorL', 1], ['doorR', -1]] as [string, number][]) {
      const pv = pivots[name]; if (!pv && !leanDriving) continue;
      const hy = gl.handle[1], hz = gl.handle[0];
      rc.set(new THREE.Vector3(origin.x + sx * 3, origin.y + hy, origin.z + hz), new THREE.Vector3(-sx, 0, 0)); rc.far = 6;
      const hit = rc.intersectObjects(shells, false)[0];
      const sxSurf = hit ? hit.point.x - origin.x : sx * 0.93;
      const H = new THREE.Group();
      H.rotation.y = sx * Math.PI / 2;                                      // local +z faces outward
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.066, 0.01), dark); pocket.position.z = 0.002; H.add(pocket);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.026, 0.016), grip); bar.position.set(0, 0, 0.012); H.add(bar);
      for (const s2 of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.022, 0.014), chrome); post.position.set(s2 * 0.066, 0, 0.006); H.add(post); }
      const btn = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.008), chrome); btn.position.set(0.1, 0.036, 0.008); H.add(btn);
      const world = new THREE.Vector3(origin.x + sxSurf - sx * 0.004, origin.y + hy, origin.z + hz);
      if (pv) { H.position.copy(world).sub(pv.pivot.position); pv.pivot.add(H); }
      else { H.position.copy(world); g.add(H); }
    }
  }

  // rubber window seals: a black bead around every glass outline, ray cast onto the surface. It hides the cut and makes the glass sit in a frame.
  if (false as boolean) {              // window beads removed: they wandered over the roof as black lines, and the plane cuts are clean without them
    const rc = new THREE.Raycaster();
    const rubber = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.8, metalness: 0.1 });
    const hitAt = (from: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 | null => { rc.set(from, dir); rc.far = 8; const h = rc.intersectObjects(shells, false)[0]; return h ? h.point : null; };
    const bead = (pts: THREE.Vector3[], parent: THREE.Object3D, closed = false): void => {
      if (pts.length < 3) return;
      parent.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), pts.length * 3, 0.011, 6, closed), rubber));
    };
    const walk = (poly: number[][], step: number): number[][] => {
      const out: number[][] = [];
      for (let i = 0; i < poly.length; i++) {
        const [a0, a1] = poly[i], [b0, b1] = poly[(i + 1) % poly.length];
        const n = Math.max(1, Math.ceil(Math.hypot(b0 - a0, b1 - a1) / step));
        for (let k = 0; k < n; k++) out.push([a0 + (b0 - a0) * k / n, a1 + (b1 - a1) * k / n]);
      }
      return out;
    };
    for (const s of [1, -1]) {
      const runs: { door: boolean; pts: THREE.Vector3[] }[] = [];
      for (const [z, y] of walk(gl.sideWindow, 0.05)) {
        const p = hitAt(new THREE.Vector3(origin.x + s * 3, origin.y + y, origin.z + z), new THREE.Vector3(-s, 0, 0));
        const door = z <= gl.doorFront && z >= gl.doorRear && y <= gl.roofEdge;
        if (!p) continue;
        const pt = p.clone(); pt.x -= s * 0.002;
        const last = runs[runs.length - 1];
        if (last && last.door === door) last.pts.push(pt); else runs.push({ door, pts: [pt] });
      }
      const doorParent = (pivots[s > 0 ? 'doorL' : 'doorR'].pivot.children[0]) as THREE.Object3D;
      for (const r of runs) bead(r.pts, r.door ? doorParent : g);
    }
    const loop = (outline: number[][], dirY: number): THREE.Vector3[] => outline.map(([x, z]) => { const p = hitAt(new THREE.Vector3(origin.x + x, origin.y + 3, origin.z + z), new THREE.Vector3(0, -1, 0)); return p ? p.clone() : null; }).filter((p): p is THREE.Vector3 => !!p);
    const wb = gl.windBase, wt = gl.windTop;
    const wind: number[][] = [];
    for (let i = 0; i <= 10; i++) wind.push([-0.62 + 1.24 * i / 10, wb]);
    for (let i = 1; i <= 8; i++) wind.push([0.62 - 0.12 * i / 8, wb - (wb - wt) * i / 8]);
    for (let i = 1; i <= 8; i++) wind.push([0.5 - 1.0 * i / 8, wt]);
    for (let i = 1; i < 8; i++) wind.push([-0.5 - 0.12 * i / 8, wt + (wb - wt) * i / 8]);
    bead(loop(wind, -1), g, true);
    const rear: number[][] = [];
    for (let i = 0; i <= 8; i++) rear.push([-0.52 + 1.04 * i / 8, gl.rearTop]);
    for (let i = 1; i <= 4; i++) rear.push([0.52, gl.rearTop + (gl.rearBase2 - gl.rearTop) * i / 4]);
    for (let i = 1; i <= 8; i++) rear.push([0.52 - 1.04 * i / 8, gl.rearBase2]);
    for (let i = 1; i < 4; i++) rear.push([-0.52, gl.rearBase2 + (gl.rearTop - gl.rearBase2) * i / 4]);
    bead(loop(rear, -1), g, true);
  }

  // ---- hinges, gas struts, door cards ----
  const accentHex = spec.accent ? Number(spec.accent) : 0xb9531a;
  const struts: { update: () => void }[] = [];
  if (cuts) {
    const steel = std(0x8b8f96, 0.3, 0.95), blkm = std(0x0b0c0f, 0.5, 0.7), chromeM = std(0xcfd2d8, 0.12, 1), cardM = std(0x15161a, 0.8, 0.1), acc = std(accentHex, 0.5, 0.2), lea = std(0x0a0a0c, 0.55, 0.1);
    const P = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(origin.x + x, origin.y + y, origin.z + z);
    const partsOf = (n: string): THREE.Object3D => pivots[n].pivot.children[0];
    const box = (w: number, h: number, d: number, m: THREE.Material, p: THREE.Vector3, parent: THREE.Object3D): THREE.Mesh => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.copy(p); parent.add(me); return me; };
    const strut = (a: THREE.Vector3, parts: THREE.Object3D, bLocal: THREE.Vector3, r = 0.013): void => {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 10), blkm), rod = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 1, 8), chromeM);
      body.userData.keep = rod.userData.keep = true;                             // moved one by one every frame: never batched
      g.add(body, rod);
      const up = new THREE.Vector3(0, 1, 0);
      struts.push({
        update: () => {
          const b = g.worldToLocal(parts.localToWorld(bLocal.clone()));      // into the car's own space, so the struts stay put when the car is driven across the world
          const d = b.clone().sub(a), len = d.length(); d.normalize();
          const q = new THREE.Quaternion().setFromUnitVectors(up, d);
          body.position.copy(a).addScaledVector(d, len * 0.25); body.scale.y = len * 0.5; body.quaternion.copy(q);
          rod.position.copy(a).addScaledVector(d, len * 0.75); rod.scale.y = len * 0.5; rod.quaternion.copy(q);
        },
      });
    };
    // hood: two hinge brackets at the cowl, hinge arms on the hood, a gas strut each side
    if (pivots.hood && spec.panels.hood) {
      const hh = spec.panels.hood.hinge;
      const hy = hh[1] - 0.11, hz = hh[2];
      for (const s of [-1, 1]) {
        box(0.1, 0.02, 0.1, steel, P(s * 0.52, hy, hz - 0.06), g);
        box(0.012, 0.05, 0.1, steel, P(s * 0.52 - s * 0.05, hy - 0.01, hz - 0.06), g);
        const arm = box(0.07, 0.014, 0.26, steel, P(s * 0.52, hy + 0.02, hz + 0.12), partsOf('hood')); arm.rotation.x = 0.0;
        box(0.03, 0.03, 0.03, chromeM, P(s * 0.52, hy + 0.02, hz), partsOf('hood'));
        strut(P(s * 0.64, hy - 0.28, hz + 0.12), partsOf('hood'), P(s * 0.6, hy - 0.01, hz + 0.52));
      }
    }
    // trunk: hinge brackets and struts (tucked cleanly beneath sloped fastback rear decks)
    if (pivots.trunk && spec.panels.trunk) {
      const th = spec.panels.trunk.hinge;
      const ty = th[1] - 0.14, tz = th[2];
      for (const s of [-1, 1]) {
        box(0.08, 0.02, 0.08, steel, P(s * 0.44, ty, tz + 0.08), g);
        box(0.05, 0.014, 0.18, steel, P(s * 0.44, ty + 0.02, tz - 0.08), partsOf('trunk'));
        box(0.024, 0.024, 0.024, chromeM, P(s * 0.44, ty + 0.02, tz), partsOf('trunk'));
        strut(P(s * 0.48, ty - 0.22, tz + 0.24), partsOf('trunk'), P(s * 0.46, ty + 0.01, tz - 0.22));
      }
    }
    // doors: two hinges each at the A-pillar side, a check strap, an interior card with pull, armrest, speaker and window switches
    const dyOff = spec.cabin?.yOffset ?? 0;
    for (const [name, sx] of [['doorL', 1], ['doorR', -1]] as [string, number][]) {
      if (!pivots[name] || !spec.panels[name]) continue;
      const parts = partsOf(name);
      const dh = spec.panels[name].hinge;
      const hx = Math.abs(dh[0]) - 0.07, hz = dh[2] - 0.04;
      const midZ = (gl.doorFront + gl.doorRear) * 0.5;
      const cardLen = Math.min(1.4, Math.max(0.95, gl.doorFront - gl.doorRear - 0.12));
      for (const hy of [0.5 + dyOff * 0.5, 0.74 + dyOff * 0.5]) {
        box(0.07, 0.1, 0.06, steel, P(sx * hx, hy, hz), g);
        box(0.05, 0.08, 0.05, blkm, P(sx * (hx + 0.02), hy, hz + 0.05), parts);
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.12, 10), chromeM); pin.position.copy(P(sx * (hx + 0.04), hy, hz + 0.03)); g.add(pin);
      }
      strut(P(sx * (hx - 0.12), 0.7 + dyOff * 0.5, hz - 0.06), parts, P(sx * (hx - 0.08), 0.72 + dyOff * 0.5, hz - 0.56), 0.01);
      const cx = sx * Math.max(0.50, hx - 0.16);
      box(0.036, 0.44, cardLen * 0.88, cardM, P(cx, 0.68 + dyOff * 0.65, midZ), parts);
      box(0.045, 0.045, 0.42, lea, P(cx - sx * 0.02, 0.84 + dyOff * 0.65, midZ - 0.10), parts);
      box(0.045, 0.012, 0.42, acc, P(cx - sx * 0.025, 0.87 + dyOff * 0.65, midZ - 0.10), parts);
      box(0.04, 0.045, 0.18, std(0x2a2c30, 0.5, 0.8), P(cx - sx * 0.02, 0.72 + dyOff * 0.65, midZ + 0.20), parts);
      const spk = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.018, 24), std(0x0a0a0c, 0.9, 0.3)); spk.rotation.z = Math.PI / 2; spk.position.copy(P(cx - sx * 0.02, 0.54 + dyOff * 0.55, midZ + 0.20)); parts.add(spk);
      for (let i = 0; i < 3; i++) box(0.025, 0.012, 0.032, chromeM, P(cx - sx * 0.035, 0.86 + dyOff * 0.65, midZ + i * 0.045), parts);
    }
  }

  // parts built from the spec, all placed in the scan's car frame
  const carFrame = new THREE.Group();
  carFrame.position.copy(origin);
  g.add(carFrame);
  const engineGrp = (!leanDriving && spec.engine) ? buildDetailedEngine(stockEngineBay(spec.id, spec.engine)) : null;
  if (engineGrp) carFrame.add(engineGrp);
  if (spec.exhaust) carFrame.add(buildAero(spec.exhaust, spec.aero));
  if (!leanDriving) {
    carFrame.add(buildSuspension(spec));
    carFrame.add(buildUnderbody(spec));
    const cabGrp = buildCabin(accentHex, spec.cabin, spec.trunk !== false);
    cabGrp.scale.x = Math.min(1.0, Math.max(0.68, (bsz.x - 0.56) / 1.56));
    carFrame.add(cabGrp);
    carFrame.add(buildCowl(spec.cabin?.cowlZ, spec.cabin?.cowlY));
    carFrame.add(buildDriver(accentHex, spec.cabin));
  } else {
    const leanCab = buildLeanCabinAndDriver(accentHex, spec.cabin);
    leanCab.scale.x = Math.min(1.0, Math.max(0.68, (bsz.x - 0.56) / 1.56));
    carFrame.add(leanCab);
  }
  const trunkGrp = (!leanDriving && spec.trunk !== false) ? buildTrunk(-bsz.z * 0.5 + 0.38, bsz.x * 0.28, gl.belt) : null;
  if (trunkGrp) carFrame.add(trunkGrp);
  g.updateMatrixWorld(true);
  const lamps = buildLamps(shells, origin, spec.lamps);
  carFrame.add(lamps.group);
  const lampGlow = getRegionTslContext() ? createLampGlowMesh(lamps.anchors) : null;   // the lenses lit (one additive draw)
  if (lampGlow) carFrame.add(lampGlow);
  carFrame.add(buildFront(shells, origin, cuts ? spec.front.openings : []));
  g.add(buildContactShadow(origin, W));
  const lightPools = buildGroundLightPools(origin);
  lightPools.group.visible = false;
  g.add(lightPools.group);
  const wl = [[true, true, W.frontX, W.frontZ], [true, false, -W.frontX, W.frontZ], [false, true, W.rearX, W.rearZ], [false, false, -W.rearX, W.rearZ]] as [boolean, boolean, number, number][];
  const WH: { root: THREE.Group; baseY: number; spin: THREE.Group; steer: THREE.Group; discMat: THREE.MeshStandardMaterial; front: boolean; left: boolean }[] = [];
  // Always use the real sculpted multi-spoke showroom wheel() (with lean material consolidation on iGPU: ~6 draws/wheel instead of 22, 100% authentic alloy rims, sidewalls & calipers!)
  for (const [front, left, x, z] of wl) {
    const baseY = origin.y + (front ? 0.352 : 0.358) * W.scale;
    const w = wheel(front, left, W.style, leanDriving);
    w.root.position.set(origin.x + x, baseY, origin.z + z);
    w.root.scale.setScalar(W.scale);
    if (!noDisc) g.add(w.root);
    WH.push({ root: w.root, baseY, spin: w.spin, steer: w.steer, discMat: w.discMat, front, left });
  }
  if (!noDisc) g.userData.wheelLayout = wheelLayoutFrom(WH.map((w) => w.root), W.scale);
  const spinBlurLegacy = addSpinBlur(noDisc ? [] : WH.map((w) => ({ steer: w.steer, left: w.left, radius: 0.356, faceX: w.front ? 0.147 : 0.162 })));
  // about 1,200 small meshes were 1,200 draw calls a frame: merge what cannot move relative to its parent (carBatch.ts); keep wheel roots movable for real 4-corner suspension travel!
  const hideClosedSubGroups: Array<{ grp: THREE.Object3D; panel: string }> = [];
  if (engineGrp) hideClosedSubGroups.push({ grp: engineGrp, panel: 'hood' });
  if (trunkGrp) hideClosedSubGroups.push({ grp: trunkGrp, panel: 'trunk' });
  if (!location.search.includes('nobatch')) {
    const dynNodes: THREE.Object3D[] = [
      ...WH.flatMap((w) => [w.root, w.spin, w.steer]),
      ...Object.values(pivots).map((p) => p.pivot),
      ...hideClosedSubGroups.map((h) => h.grp),
      lightPools.group,
      ...(lampGlow ? [lampGlow] : []),
      // the driver stays its own (internally merged) group: the game hides it in the Driver view and seats the player's avatar there
      ...(g.getObjectByName('driver') ? [g.getObjectByName('driver')!] : []),
    ];
    const st = batchStatic(g, dynNodes);
    // On mid/low iGPUs, hide interior engine bay & trunk sub-assemblies while hood/trunk are closed (zero visual change in chase cam, saves ~45 draws!)
    for (const h of hideClosedSubGroups) h.grp.visible = (pivots[h.panel]?.t ?? 0) > 0.01;
    console.log('car batched', st.before, '->', st.after, 'meshes'); (window as unknown as { carBatch: unknown }).carBatch = st;
  }
  let ang = 0;
  let rotorHeat = 0;
  return {
    group: g,
    paint: {
      set: (o) => {
        if (o.color !== undefined) { const c = new THREE.Color(o.color); uni.uPaint.value.set(c.r, c.g, c.b); if (o.pearl === undefined) uni.uPearl.value.set(c.r, c.g, c.b); }
        if (o.pearl !== undefined) { const c = new THREE.Color(o.pearl); uni.uPearl.value.set(c.r, c.g, c.b); }
        if (o.pearlAmount !== undefined) uni.uPearlAmt.value = o.pearlAmount;
        if (o.flake !== undefined) uni.uFlake.value = o.flake;
        if (o.finish !== undefined) uni.uFinish.value = o.finish;
      },
    },
    panels: {
      names: pnames,
      toggle: (k) => { const p = pivots[k]; if (p) p.target = p.target > 0.5 ? 0 : 1; },
      set: (k, t) => { const p = pivots[k]; if (p) p.target = t; },
    },
    update(speed: number, steer: number, dt: number, _lights?: boolean, brake = 0, wetNight = 0, wheelComp?: readonly [number, number, number, number]) {
      for (const h of hideClosedSubGroups) h.grp.visible = (pivots[h.panel]?.t ?? 0) > 0.01 || (pivots[h.panel]?.target ?? 0) > 0.01;
      ang += (speed / (W.tyreR || 0.355)) * dt;
      spinBlurLegacy.update(speed / (W.tyreR || 0.355));
      // Thermal brake rotor glow under heavy high-speed braking + HDR brake-light surge
      const heatTarget = brake > 0.15 && Math.abs(speed) > 8 ? Math.min(1, brake * Math.min(1, Math.abs(speed) / 42)) : 0;
      rotorHeat += (heatTarget - rotorHeat) * Math.min(1, dt * (heatTarget > rotorHeat ? DISC_WARM : DISC_COOL));
      lamps.ledR.emissiveIntensity = 0.5 + (_lights ? 2.6 : 0) + (brake > 0.05 ? 3 + brake * 5.4 : 0);   // unlit lens, running glow, brake
      lamps.ledW.emissiveIntensity = 4.2 + (_lights ? 2 : 0);                    // DRL signature by day and night
      lamps.core.emissiveIntensity = _lights ? 9 : 0;                             // the projector bulbs: dark glass until the headlamps are on
      setLampState(lampGlow, dt, !!_lights, brake, speed);
      driveLightPools(lightPools, !!_lights, wetNight, brake);
      for (let wi = 0; wi < WH.length; wi++) {
        const w = WH[wi];
        w.spin.rotation.x = w.left ? -ang : ang;
        w.steer.rotation.y = w.front ? steer : 0;
        setDiscGlow(w.discMat, w.front ? rotorHeat : rotorHeat * 0.9);
        if (wheelComp) {
          const comp = Math.max(-0.15, Math.min(0.16, wheelComp[wi] ?? 0));
          w.root.position.y = w.baseY + comp;
        }
      }
      for (const k of pnames) {
        const p = pivots[k];
        p.t += (p.target - p.t) * Math.min(1, dt * 5);
        p.pivot.quaternion.setFromAxisAngle(p.axis, p.angle * p.t);
      }
      g.updateMatrixWorld(true);
      for (const st of struts) st.update();
    },
  };
}

/**
 * The textured shell (car pipeline "game-ready step"): the generated body keeps its own base colour, normal and
 * metal/roughness maps, so the grille, lamps, vents and glass are the design's, not shader boxes. The baked wheels were
 * cut out offline, real wheels go in their place. game_ready.py splits every LOD into 'paint' and 'trim' primitives, per
 * opening panel too ('doorL_paint', 'hood_trim', ...): paint gets a clearcoat material the player recolours (its map is
 * the light and shade in grey, 0.5 = design paint), trim keeps the base map. Plain MeshStandard/Physical materials, no
 * onBeforeCompile: the same on WebGL and WebGPU. Lean driving tiers skip the 150k LOD, use the 1024 maps and fold the
 * panels into the body (no hinges, fewer draws).
 */
type TexturedPanel = { hinge: number[]; axis: number[]; open: number };
/** the RGBA pixels of an image (for sorting a textured shell's triangles by colour); null when it cannot be read */
function loadPixels(url: string): Promise<{ d: Uint8ClampedArray; w: number; h: number } | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(img, 0, 0);
        res({ d: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height });
      } catch { res(null); }
    };
    img.onerror = () => res(null);
    img.src = THREE.DefaultLoadingManager.resolveURL(url);
  });
}
// 12-13: every race rival, free-roam car and cop drives a textured shell, so the same car can be on the road a dozen times. Its maps, model
// files and glass-sort pixels load once and are shared; each car still clones its own geometry (dents bend one car, not every copy).
const _texShared = new Map<string, Promise<THREE.Texture>>();
const _glbShared = new Map<string, Promise<{ scene: THREE.Object3D }>>();
const _pxShared = new Map<string, ReturnType<typeof loadPixels>>();
const _nrmShared = new Map<string, Record<string, Float32Array>>();
const _palShared = new Map<string, THREE.Vector3[]>();
async function loadTexturedScanCar(spec: ScanSpec, player = false, heroRival = false, film = false): Promise<CarRig> {
  const T = spec.textured!;
  const W = spec.wheels;
  const lean = !film && typeof window !== 'undefined' && (window as unknown as { perfTier?: string }).perfTier !== 'high' && !/showroom|garage|car\.html/i.test(location.pathname);
  const texSize = lean ? 1024 : 2048;
  const coachwork = T.zones === 'coachwork/' && !carZonesOff();
  const solid = !!T.solidMaterials;
  const liveryAtlas = !!T.liveryAtlas;
  const panelDir = T.panelDir && (solid || !carZonesOff()) ? T.dir + T.panelDir : null;
  // every tier has working panels (12-22): other players see a door open, whatever either machine runs. Shut, they cost nothing extra (carFold.ts)
  const panelSpecs = ((T.panelDir && !panelDir) || (T.zones === 'coachwork/' && !coachwork) ? {} : (T.panels ?? {})) as Record<string, TexturedPanel>;
  const pnames = Object.keys(panelSpecs);
  const side = THREE.FrontSide;
  // an open panel shows the shell's inside: a dark lining on the back faces (door cards, hood and boot liners), not the paint
  const liningMat = new THREE.MeshStandardMaterial({ color: 0x232427, roughness: 0.82, metalness: 0.05, side: THREE.BackSide });
  liningMat.name = `${spec.id}-lining`;
  // 12-17: the base map carries the generator's turntable lighting (fixed blotches on the paint); the trim / unsplit body takes it back out
  // toward the shell's own palette (shellDelightColorNode on WebGPU, SHELL_DELIGHT_GLSL on WebGL). The keys are filled in once the base pixels load.
  const delightKeys = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const trimParams = { color: 0xffffff, roughness: T.roughnessScale ?? 1, metalness: 1, envMapIntensity: 1.0, side };
  // 12-17: per-texel paint / trim edge on WebGPU (carPaintTsl.ts shellPaintMask): the triangle split saw-toothed window surrounds and livery lines
  const paintSplit = !liveryAtlas && getRegionTslContext() && !location.search.includes('paintsplit=0') ? shellPaintSplit(new THREE.Color(0xffffff), Number(spec.paint)) : null;
  // 12-18 material zones (car_zones.py): the paint, glass, lamps and chrome are their own cut geometry, so the paint is pure shader (no map,
  // crisp at any distance). Paint texels left on the trim are the generator's copper speckle in the black aero (the paint itself is cut out
  // to its own zone): there they turn trim-black (its own switch), a thin dark line where they border the paint
  const racePaint = T.racePaint && !carZonesOff() ? T.dir + T.racePaint : null;
  const zoneDir = solid ? panelDir : T.zones && !carZonesOff() ? T.dir + T.zones : null;
  const trimSplit = paintSplit && zoneDir ? shellPaintSplit(new THREE.Color(0x0b0b0c), Number(spec.paint)) : paintSplit;
  const residue = zoneDir && spec.id === 'sovereign' ? 'yellow' : racePaint && spec.id === 'veloce' ? 'red' : racePaint && spec.id === 'voltstrike' ? 'violet' : undefined;
  const livePigment = paintSplit?.color ?? new THREE.Color(0xffffff);
  const trimMat = (solid ? new THREE.MeshStandardMaterial({color:0x17191c,metalness:0.31,roughness:0.44})
    : liveryAtlas ? new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: T.roughnessScale ?? 1, metalness: 1, clearcoat: 0.26, clearcoatRoughness: 0.18, envMapIntensity: 1.0, side })
    : getRegionTslContext()
    ? createShellTrimTslMaterial(trimParams, delightKeys, SHELL_DELIGHT, racePaint ? undefined : trimSplit ?? undefined, residue, livePigment)
    : new THREE.MeshStandardMaterial(trimParams)) as unknown as THREE.MeshStandardMaterial;
  if (!solid && !liveryAtlas && !getRegionTslContext()) {
    trimMat.onBeforeCompile = (sh) => {
      sh.uniforms.uDelightKey = { value: delightKeys };
      let correction = '';
      if (residue) {
        sh.uniforms.uLivePigment = { value: livePigment };
        sh.vertexShader = 'varying float vShellZ;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvShellZ=position.z;');
        sh.fragmentShader = 'uniform vec3 uLivePigment; varying float vShellZ;\n' + sh.fragmentShader;
        // Use the original linear texel, before de-lighting. Exclude the red lamp band.
        // Voltstrike's rear carbon wing and diffuser retain violet paint from the scan.
        correction = residue === 'violet'
          ? 'smoothstep(0.003,0.035,rawShell.b-1.3*max(rawShell.r,rawShell.g))*(1.0-smoothstep(-1.55,-1.3,vShellZ))'
          : residue === 'red'
          ? 'smoothstep(0.012,0.065,rawShell.r-1.55*max(rawShell.g,rawShell.b))*smoothstep(-1.85,-1.73,vShellZ)'
          : 'smoothstep(0.04,0.17,min(rawShell.r,rawShell.g)-1.6*rawShell.b)*smoothstep(-0.22,-0.12,vShellZ)';
      }
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n${SHELL_DELIGHT_GLSL}`)
        .replace('#include <map_fragment>', '#include <map_fragment>\nvec3 rawShell=diffuseColor.rgb; diffuseColor.rgb = apexDelight(rawShell);' +
          (residue === 'violet' ? 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))),'+correction+');'
          : correction ? 'diffuseColor.rgb=mix(diffuseColor.rgb,uLivePigment,'+correction+');' : ''));
    };
    trimMat.customProgramCacheKey = () => 'apex-shell-delight-v2-' + (residue ?? 'none');
  }
  trimMat.userData.allowCarProbe = true;                                         // carProbe skips custom-shader materials without it
  trimMat.name = `${spec.id}-trim`;
  // paint: a clearcoat over a part-metallic base, like the scan cars' shader paint (generated maps make it a mirror metal,
  // which washed out white at grazing angles). Clearcoat stays light: at 1 its grazing sky reflection whitewashed the
  // rear haunches in the driving scene (0 there gave solid paint)
  const paintParams = { color: 0xffffff, roughness: 0.34, metalness: 0.36, clearcoat: 0.3, clearcoatRoughness: 0.1, envMapIntensity: 1.0, side };
  const paintNode = paintSplit ? createShellPaintTslMaterial(paintParams, delightKeys, SHELL_DELIGHT, paintSplit, (zoneDir || racePaint) ? 0.3 : 0, !!(zoneDir || racePaint)) : null;   // zones: metallic flake
  const paintMat = paintNode ? paintNode.mat as unknown as THREE.MeshPhysicalMaterial : new THREE.MeshPhysicalMaterial(paintParams);
  paintMat.color = livePigment;                             // one Color: the trim's paint texels follow every recolour
  paintMat.name = `${spec.id}-paint`;
  const GLOSS_PROBE_LOOK = enamelProbe;
  Object.assign(paintMat,metallicEnamel);
  paintMat.userData.allowCarProbe = true;
  paintMat.userData.probeLook = GLOSS_PROBE_LOOK;
  const gloss = [metallicEnamel.roughness,metallicEnamel.clearcoat,metallicEnamel.clearcoatRoughness];
  let baseMetalness=paintMat.metalness, chromeFinish=false;
  let liveryMap: THREE.Texture | null = null;
  const setPaintColor = (hex: number): void => {
    const stockLivery = liveryAtlas && hex === Number(spec.paint);
    paintMat.color.setHex(stockLivery ? 0xffffff : hex);
    if (liveryAtlas) {
      const nextMap = stockLivery ? liveryMap : null;
      if (paintMat.map !== nextMap) { paintMat.map = nextMap; paintMat.needsUpdate = true; }
    }
  };
  setPaintColor(Number(spec.paint));
  // glTF UVs put v = 0 at the top of the image. KTX2 textures cannot be flipped on upload, so every map keeps
  // flipY off and the flip happens in the texture transform instead: identical for KTX2 and JPG, WebGL and WebGPU.
  const prep = (t: THREE.Texture, color: boolean): THREE.Texture => {
    t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1, -1); t.offset.set(0, 1);
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = T.maxAnisotropy ?? 8; t.needsUpdate = true; return t;
  };
  // Missing normals must be flat, not grey (a near-zero tangent normal).
  const requestMap = (name: string, color: boolean, size: number) => {
    const url = T.dir + name + '_' + size + '.jpg';
    return sharedAsset(_texShared, url, () => new Promise<THREE.Texture>((resolve, reject) =>
      loadKtxOrPlain(url, t => resolve(prep(t, color)), () => reject(new Error(url)))));
  };
  const load = (name: string, color: boolean) => requestMap(name, color, texSize).catch(() => {
    const pixel = name === 'nrm' ? [128, 128, 255, 255] : name === 'mr' ? [0, 175, 0, 255] : [128, 128, 128, 255];
    const t = new THREE.DataTexture(new Uint8Array(pixel), 1, 1);
    t.needsUpdate = true;
    return t;
  });
  const loader = new GLTFLoader();
  // Keep the highest body LOD for the mid-tier player's chase camera.
  // Rivals and traffic share the lighter tiers and replay promotion path.
  const skipTop = lean && !((player || heroRival) && (window as Window & { perfTier?: string }).perfTier === 'mid'
    && (CIRCUIT_OPP_CANDIDATES.includes(spec.id) || spec.id === 'sovereign' || Boolean(T.racePaint || T.zones)));
  const levels = skipTop ? T.lods.filter((_, i) => i > 0 || T.lods.length === 1) : T.lods;
  // per LOD file: geometry by primitive name, in the car frame
  const align = panelDir && T.panelDir === 'refit/' ? undefined : T.align;
  const alignMat = align && (align.yawDeg || align.shiftX || align.shiftZ)
    ? new THREE.Matrix4().makeTranslation(align.shiftX ?? 0, 0, align.shiftZ ?? 0)
        .multiply(new THREE.Matrix4().makeRotationY((align.yawDeg ?? 0) * Math.PI / 180))
    : null;
  // a rival comes in while the player drives: each stage of its build waits for a frame of its own (carLoadFast.ts); the player's car is waited for, and doesn't
  const breathe = (): Promise<void> | undefined => (player || film ? undefined : ownFrame());
  const loadParts = async (file: string): Promise<Record<string, THREE.BufferGeometry>> => {
    const url = `${panelDir ?? zoneDir ?? racePaint ?? T.dir}${file}.glb`;
    let glp = _glbShared.get(url);
    if (!glp) { glp = loader.loadAsync(url); _glbShared.set(url, glp); glp.catch(() => _glbShared.delete(url)); }
    const gl = await glp;
    await breathe();
    const parts: Record<string, THREE.BufferGeometry> = {};
    gl.scene.updateMatrixWorld(true);
    gl.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const key = (m.name || m.parent?.name || 'trim').replace(/\.\d+$/, '');
      const g = m.geometry.clone().applyMatrix4(m.matrixWorld); if (alignMat) g.applyMatrix4(alignMat); parts[parts[key] ? `${key}#${m.id}` : key] = g;
    });
    // zone files ship their normals faired offline (car_zones.py: same radius in metres on every LOD, trim kept crisp)
    if (coachwork && spec.id === 'legacy_gtr') refineGtr(parts,file);
    if (zoneDir && spec.id === 'sovereign') { fitSovereignPanels(parts,file); fitSovereignMirrors(parts,file); projectSovereignLights(parts); fitSovereignOutlets(parts,file); fitHeroPlate(parts,file); }
    if (zoneDir && !liveryAtlas) return parts;
    // seam-welded, faired normals (fairShellNormals): worked out once per file, each car gets its own copy (dents tilt one car's normals)
    let faired = _nrmShared.get(url);
    if (!faired) {
      // Keep hard trim edges from pulling the clearcoat normals across paint seams.
      if (liveryAtlas) {
        fairShellNormals([parts.paint,parts.trim],file==='lod0'?4:2);
        if(parts.glass)fairShellNormals([parts.glass],5);
      } else if (racePaint) {
        const panels = Object.entries(parts);
        for (const paint of [true,false]) {
          const surfaces = panels.filter(([key]) => /(^|_)paint$/.test(key.split('#')[0]) === paint).map(([,g])=>g);
          if (surfaces.length) fairShellNormals(surfaces,paint && file==='lod0' ? 4 : 2);
        }
      } else fairShellNormals(Object.values(parts));
      faired = {};
      for (const [k, geo] of Object.entries(parts)) faired[k] = (geo.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array;
      _nrmShared.set(url, faired);
      for (const [k, geo] of Object.entries(parts)) geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(faired[k]), 3));
    } else {
      for (const [k, geo] of Object.entries(parts)) {
        const f = faired[k];
        if (f && f.length === (geo.getAttribute('position') as THREE.BufferAttribute).count * 3) geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(f), 3));
      }
    }
    if(liveryAtlas)fitChampionship(spec,parts,file);
    if(liveryAtlas||racePaint)formRaceJoints(spec,parts,file);
    return parts;
  };
  const [files, map, nrm, mr] = await Promise.all([
    Promise.all(levels.map(async ([dist, file]) => [dist, await loadParts(file)] as [number, Record<string, THREE.BufferGeometry>])),
    solid ? null : load('base', true), solid ? null : load('nrm', false), solid || liveryAtlas ? null : load('mr', false),
  ]);
  await breathe();
  // wheel-arch liners + the fitted cabin (carInterior.ts), measured on lod1 before any panel is moved onto its hinge; built once per model
  const movingCards = (coachwork || !!panelDir) && pnames.includes('doorL') && !NO_INTERIOR && !OLD_PANEL_CABIN;
  const interior = createCarInterior(movingCards ? spec.id + ':hinged' : spec.id, lean, () => ({
    movingCards, fitHelmet: !spec.openWheel && (liveryAtlas || hasRaceJoints(spec)),
    id: spec.id, wheels: W, cabin: spec.cabin, accent: Number(spec.accent ?? spec.paint), lean,
    probe: measureShell(Object.values((files[levels.findIndex((l) => l[1] === 'lod1')] ?? files[0])[1]), [W.frontZ, W.rearZ]),
    belt: (T.panels as unknown as Record<string, { beltY?: number }> | undefined)?.doorL?.beltY,
    noCabin: OLD_PANEL_CABIN && pnames.some((n) => n.startsWith('door')),       // the panel cars (garage) get the fitted cabin too; ?oldcabin=1 = the old buildCabin
  }));
  trimMat.map = map; trimMat.normalMap = nrm; trimMat.roughnessMap = mr; trimMat.metalnessMap = mr;   // glTF packing: G = roughness, B = metalness
  if (map && !liveryAtlas && paintSplit && paintNode && !(map as THREE.DataTexture).isDataTexture && files.length
    && Object.keys(files[0][1]).some((k) => /(^|_)paint$/.test(k.split('#')[0]))) {
    if (racePaint) paintSplit.on.value = 0; // the paint cut excludes red lamps and badges
    else if (zoneDir) trimSplit!.on.value = 1;                                          // zones: the paint stays pure shader
    else { paintNode.setMap(map); paintSplit.on.value = 1; }
  }
  // The generator painted the turntable's reflections into the windows and drew the tail lamps as plain red texels, so the glass showed the
  // same sky whatever was around it and the lamps never lit. Trim triangles are re-sorted by the base map under them and where they sit:
  // dark greenhouse texels become real glass (no albedo, live environment reflections with Fresnel), red rear texels become lamp lenses
  // whose glow follows the brake and the running lights.
  // 12-18: tinted, not opaque: the fitted cabin (carInterior.ts) shows through it; the tint and the reflections keep it reading as glass
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x06090d, roughness: 0.025, metalness: 0, ior: 1.52, specularIntensity: 1, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.35, side, transparent: !NO_INTERIOR, opacity: NO_INTERIOR ? 1 : 0.62 });
  glassMat.name = `${spec.id}-glass`;
  glassMat.userData.allowCarProbe = true;
  const tailMat = new THREE.MeshPhysicalMaterial({ color: 0x5a0306, map, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, emissive: 0xff1a12, emissiveMap: map, emissiveIntensity: 0.15, envMapIntensity: 1.1, side });
  if (coachwork || solid) {
    // The dark studio atlas was multiplying away both the lens and its brake glow.
    tailMat.map = tailMat.emissiveMap = null;
    tailMat.color.setHex(0x870808);
    tailMat.emissive.setHex(0xd20904);
    tailMat.clearcoatRoughness = 0.095;
  }
  tailMat.name = `${spec.id}-taillamp`;
  // zones only: the headlamp lenses (the design's lamp internals under a clear, glossy cover; the white LED texels glow a little by day)
  // and the bright metal (exhaust tips, badges)
  const headMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map, roughness: 0.12, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02, emissive: 0xeaf2ff, emissiveMap: map, emissiveIntensity: 0.35, envMapIntensity: 1.2, side });
  if (solid || (coachwork && spec.id === 'legacy_gtr')) {
    headMat.map = headMat.emissiveMap = null;
    headMat.color.setHex(0x9ca8b3);
    headMat.metalness = 0.64;
    headMat.roughness = 0.19;
    headMat.emissive.setHex(0xffe7bb);
    headMat.emissiveIntensity = 0.04;
  }
  const heroLights = zoneDir && spec.id === 'sovereign';
  if (heroLights) { sovereignOptics(headMat,false); sovereignOptics(tailMat,true); }
  headMat.name = `${spec.id}-headlamp`;
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdfe2e6, roughness: 0.12, metalness: 1, envMapIntensity: 1.25, side });
  if (coachwork) { chromeMat.roughness = 0.21; chromeMat.color.setHex(0xb4bac0); }
  chromeMat.name = `${spec.id}-chrome`;
  headMat.userData.allowCarProbe = chromeMat.userData.allowCarProbe = true;
  const zoneMats: Record<string, THREE.Material> = { glass: glassMat, tail: tailMat, head: headMat, chrome: chromeMat };
  const pxUrl = `${T.dir}base_1024.jpg`;
  if (!solid && !_pxShared.has(pxUrl)) _pxShared.set(pxUrl, loadPixels(pxUrl));
  const basePx = solid ? null : await _pxShared.get(pxUrl)!;
  await breathe();
  let palette = _palShared.get(pxUrl);
  if (!palette && basePx && files.length) { palette = shellPalette(Object.values(files[0][1]), basePx); _palShared.set(pxUrl, palette); }
  palette?.forEach((k, i) => delightKeys[i]?.copy(k));                            // no pixels (e.g. CORS): the keys stay zero and the map is untouched
  const triClass = (geo: THREE.BufferGeometry): Uint8Array | null => {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined, uvA = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (!basePx || !pos || !uvA) return null;
    const idx = geo.index ? geo.index.array : null;
    const nTri = (idx ? idx.length : pos.count) / 3;
    const out = new Uint8Array(nTri);
    const belt = (T.panels as Record<string, { beltY?: number }> | undefined)?.doorL?.beltY ?? 0.95;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
    for (let t = 0; t < nTri; t++) {
      const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
      a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
      n.subVectors(b, a).cross(e.subVectors(c, a)); const len = n.length(); if (len < 1e-10) continue; n.divideScalar(len);
      const cy = (a.y + b.y + c.y) / 3, cz = (a.z + b.z + c.z) / 3;
      const u = (uvA.getX(i0) + uvA.getX(i1) + uvA.getX(i2)) / 3, v = (uvA.getY(i0) + uvA.getY(i1) + uvA.getY(i2)) / 3;
      // the maps are flipped in the texture transform (repeat -1, offset 1): image row from the top = (1 - v)
      const px = Math.min(basePx.w - 1, Math.max(0, Math.floor(u * basePx.w))), py = Math.min(basePx.h - 1, Math.max(0, Math.floor((1 - v) * basePx.h)));
      const o = (py * basePx.w + px) * 4, r = basePx.d[o] / 255, g = basePx.d[o + 1] / 255, bl = basePx.d[o + 2] / 255;
      const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
      const solidRoof = (spec.id === 'nexis_strada' || spec.id === 'nexis_e03' || spec.id === 'aureon_seraph') && n.y > 0.82 && cy > 1.34;
      if (cz < -1.7 && n.z < -0.15 && r > 0.28 && r > g * 1.7 && r > bl * 1.7) out[t] = 2;                     // a red lens on the tail
      else if (racePaint && !solidRoof && (
        (spec.id === 'solstice' && cy > 1.01 && cz > -1.58 && cz < 1.07 && mx < 0.49) ||
        (spec.id === 'zephyr_emotion' && cy > 0.955 && cz > -1.54 && cz < 1.01 && mx < 0.42) ||
        (spec.id === 'terracorsa' && cy > 0.915 && cz > 0.18 && cz < 0.8 && mx < 0.74 && mx-mn < 0.12) ||
        ((spec.id === 'nexis_e03' || spec.id === 'nexis_strada') && cy > 0.92 && cz > -1.85 && cz < 0.95 && mx < 0.62 && g > r + 0.015) ||
        (spec.id === 'aureon_seraph' && cy > 1.02 && cz > -1.92 && cz < 1.15 && mx < 0.78 && mx - mn < 0.14 && g >= r + 0.008)
      )) out[t] = 1;
      else if (!solidRoof && cy > belt - 0.02 && cy < 1.6 && cz > -1.95 && cz < 1.05 && n.y > -0.35 && mx < 0.34 && mx - mn < 0.13) out[t] = 1;   // dark greenhouse = glass
    }
    return out;
  };
  /** the triangles of `geo` whose class is `k`, as a geometry that shares its vertex buffers (null when there are none) */
  const subset = (geo: THREE.BufferGeometry, cls: Uint8Array, k: number): THREE.BufferGeometry | null => {
    const idx = geo.index ? geo.index.array : null;
    const list: number[] = [];
    for (let t = 0; t < cls.length; t++) if (cls[t] === k) { if (idx) list.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]); else list.push(t * 3, t * 3 + 1, t * 3 + 2); }
    if (!list.length) return null;
    const sub = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geo.attributes)) sub.setAttribute(name, attr);
    const count = geo.getAttribute('position').count;
    sub.setIndex(count > 65535 ? new THREE.Uint32BufferAttribute(list, 1) : new THREE.Uint16BufferAttribute(list, 1));
    return sub;
  };
  // The segmented paint is a solid pigment. The scan's lighting and trim normals
  // contain baked highlights and compression islands that move with the car.
  liveryMap = liveryAtlas ? map : null;
  paintMat.map = liveryMap; paintMat.normalMap = null;
  if(liveryAtlas){
    paintMat.color.setHex(0xffffff);
    trimMat.metalnessMap=null;
    trimMat.roughnessMap=null;
    trimMat.roughness=.36;
    trimMat.metalness=.29;
    glassMat.opacity=.86;
    glassMat.roughness=.096;
    glassMat.clearcoat=.34;
    glassMat.envMapIntensity=.78;
  }
  // Keep stamped panel detail below the clear layer. The scan also contains baked lighting noise.
  paintMat.normalScale.setScalar(0.14);
  trimMat.normalScale.setScalar(liveryAtlas?.11:.65);
  [paintMat.roughness,paintMat.clearcoat,paintMat.clearcoatRoughness]=gloss;

  trimMat.needsUpdate = paintMat.needsUpdate = true;
  // which part a primitive belongs to: 'paint' / 'trim' are the body, '<panel>_paint' a panel (folded into the body when it has no hinge)
  const partOf = (key: string): { part: string; paint: boolean; kind: string } => {
    const k = key.split('#')[0];
    const i = k.lastIndexOf('_');
    const part = i > 0 ? k.slice(0, i) : 'body', kind = i > 0 ? k.slice(i + 1) : k;
    return { part: pnames.includes(part) ? part : 'body', paint: kind === 'paint', kind: kind === 'paint' || (kind === 'seal' && panelDir) || zoneMats[kind] && zoneDir ? kind : 'trim' };
  };
  if (coachwork || panelDir || heroLights) {
    zoneMats.seal = new THREE.MeshStandardMaterial({name: 'panel-welting', color: 0x101316, roughness: 0.76, side: THREE.DoubleSide});
  }
  if (heroLights) zoneMats.gunmetal = new THREE.MeshStandardMaterial({name:'grille-graphite',color:0x343a40,metalness:.78,roughness:.30,side:THREE.DoubleSide});
  if(liveryAtlas)zoneMats.gunmetal=new THREE.MeshStandardMaterial({name:'race-carbon',vertexColors:true,metalness:.26,roughness:.39});
  const kinds = zoneDir || panelDir ? ['paint', 'trim', 'glass', 'tail', 'head', 'chrome', 'seal', 'gunmetal'] : ['paint', 'trim'];
  /** one LOD level of `part` from one file's primitives; `refCls` carries the part's glass / lamp sort from the best level (null: sort this one) */
  const buildLevel = (part: string, hinge: THREE.Vector3, parts: Record<string, THREE.BufferGeometry>, refCls: TriClassIndex | null): { lvl: THREE.Group; ref: TriClassIndex | null } => {
    const lvl = new THREE.Group();
    let ref = refCls;
    for (const kind of kinds) {
      const paint = kind === 'paint';
      const geos = Object.entries(parts).filter(([k]) => { const p = partOf(k); return p.part === part && p.kind === kind; }).map(([, gg]) => gg);
      if (!geos.length) continue;
      const geo = geos.length === 1 ? geos[0] : mergeGeometries(geos);
      if (!geo) continue;
      if (zoneMats[kind] && (zoneDir || (panelDir && kind === 'seal'))) {
        // a cut material zone (car_zones.py): its own geometry, so it stays in the dent list; no lining (the glass stays see-through)
        if (hinge.lengthSq()) geo.translate(-hinge.x, -hinge.y, -hinge.z);
        const zm = new THREE.Mesh(geo, zoneMats[kind]); zm.castShadow = kind !== 'chrome' && kind !== 'seal'; zm.receiveShadow = true; zm.userData.zone = kind;
        lvl.add(zm);
        continue;
      }
      let cls: Uint8Array | null = null;
      if (!paint && !zoneDir) {
        const own = triClass(geo);
        if (!refCls) { cls = own; if (own) ref = buildTriClassIndex(geo, own); }
        else cls = transferTriClass(geo, refCls, 0.12, own);
      }
      if ((panelDir||liveryAtlas) && (kind==='paint'||kind==='trim')) cls=cutSideGlass(geo,spec.id,cls);
      if (paint && !coachwork && !panelDir && !liveryAtlas && !(racePaint&&hasRaceJoints(spec))) {
        const detail = bodyDetail(spec, [geo], origin, part, !pnames.length, true, !!parts['hood_paint#hem']);
        if (detail) { detail.position.copy(hinge).negate(); lvl.add(detail); }
      }
      if (hinge.lengthSq()) geo.translate(-hinge.x, -hinge.y, -hinge.z);
      let base = geo;
      if (cls && cls.some((k) => k > 0)) {
        // the rest stays trim; glass and lamps share its vertex buffers (so a dent moves them too) and stay out of the dent list
        const rest = subset(geo, cls, 0);
        for (const [k, mat] of [[1, glassMat], [2, tailMat]] as [number, THREE.Material][]) {
          const sub = subset(geo, cls, k);
          if (!sub) continue;
          const sm = new THREE.Mesh(sub, mat); sm.castShadow = k === 1; sm.receiveShadow = true; sm.userData.sharedShell = true;
          lvl.add(sm);
        }
        if (!rest) continue; // all triangles already emitted as glass or lamps
        base = rest;
      }
      const m = new THREE.Mesh(base, paint ? paintMat : trimMat); m.castShadow = true; m.receiveShadow = true;
      lvl.add(m);
      if (pnames.length && (!(coachwork || panelDir) || part !== 'body')) {                    // shares the geometry, so dents carry over
        const ln = new THREE.Mesh(base, liningMat); ln.receiveShadow = true; ln.userData.lining = true; ln.userData.cabinLiner = true;
        lvl.add(ln);
      }
    }
    return { lvl, ref };
  };
  const lodList: { lod: THREE.LOD; part: string; hinge: THREE.Vector3 }[] = [];
  const lodFor = (part: string, hinge: THREE.Vector3): THREE.LOD => {
    // picked by on-screen size (the replay's long lenses), not raw distance: carLodShare.ts
    const lod = installScreenSizeLod(new THREE.LOD());
    lod.name = `${spec.id}-${part}`;
    // glass and tail lamps are sorted once, on the best level loaded, in the car frame; the other levels take the nearest sorted triangle's class
    let refCls: TriClassIndex | null = null;
    for (const [dist, parts] of files) {
      const b = buildLevel(part, hinge, parts, refCls);
      refCls = b.ref;
      lod.addLevel(b.lvl, lean ? Math.max(0, dist - levels[0][0]) : dist);
    }
    lodList.push({ lod, part, hinge });
    return lod;
  };
  const shot = new ShotDetail();
  if (skipTop && T.lods.length > 1) {
    // The list is populated by lodFor before the first shot. Keep live distances intact.
    const baseLevels = new Map<THREE.LOD, THREE.Object3D>();
    const replace = (lod: THREE.LOD, next: THREE.Object3D) => {
      const level = lod.levels[0];
      lod.remove(level.object);
      level.object = next;
      lod.add(next);
    };
    shot.register(async () => {
      const parts = await loadParts(T.lods[0][1]);
      return lodList.map(({ lod, part, hinge }) => {
        const { lvl } = buildLevel(part, hinge, parts, null);
        if (getRegionTslContext()) sanitizeObjectForWebGPU(lvl);
        return { lod, lvl };
      });
    }, entries => {
      for (const { lod, lvl } of entries) {
        if (!lvl.children.length) continue;
        baseLevels.set(lod, lod.levels[0].object);
        replace(lod, lvl);
      }
      // the shell the replay shows takes the race's dents too: it joins the car's body list once, and the damage is laid on again
      const body = (g.userData.kit as { bodyMeshes: THREE.Mesh[] } | undefined)?.bodyMeshes;
      if (body) for (const { lvl } of entries) for (const o of lvl.children) {
        const m = o as THREE.Mesh;
        if (m.isMesh && !m.userData.lining && !m.userData.sharedShell && !body.includes(m)) body.push(m);
      }
      (g.userData.onShellSwap as (() => void) | undefined)?.();
    }, () => {
      baseLevels.forEach((base, lod) => replace(lod, base));
      baseLevels.clear();
      (g.userData.onShellSwap as (() => void) | undefined)?.();
    });
  }
  if (map && nrm && (mr || liveryAtlas) && texSize < 2048) {
    type Key = 'map' | 'normalMap' | 'roughnessMap' | 'metalnessMap' | 'emissiveMap';
    const upgrade = (name: string, color: boolean, base: THREE.Texture, keys: Key[]) => {
      const bindings: [THREE.MeshStandardMaterial, Key][] = [];
      for (const mat of [trimMat, paintMat, tailMat, headMat]) {
        for (const key of keys) if (mat[key] === base) bindings.push([mat, key]);
      }
      if (!bindings.length) return;
      let current = base;
      const bind = (next: THREE.Texture) => {
        if (name === 'base' && liveryMap === current) liveryMap = next;
        for (const [mat, key] of bindings) {
          if (mat[key] === current) { mat[key] = next; mat.needsUpdate = true; }
        }
        current = next;
      };
      shot.register(() => requestMap(name, color, 2048), bind, () => bind(base));
    };

    upgrade('base', true, map, ['map', 'emissiveMap']);
    if(mr)upgrade('mr', false, mr, ['roughnessMap', 'metalnessMap']);
    upgrade('nrm', false, nrm, ['normalMap']);
  }
  const g = new THREE.Group();
  g.name = `scan-${spec.id}`;
  const origin = new THREE.Vector3(0, 0, 0);                                       // game_ready.py writes the car frame: centred, wheels on y = 0
  g.add(buildContactShadow(origin, W));
  const lightPools = buildGroundLightPools(origin);
  lightPools.group.visible = false;
  g.add(lightPools.group);
  const wl = [[true, true, W.frontX, W.frontZ], [true, false, -W.frontX, W.frontZ], [false, true, W.rearX, W.rearZ], [false, false, -W.rearX, W.rearZ]] as [boolean, boolean, number, number][];
  const WH: { root: THREE.Group; baseY: number; spin: THREE.Group; steer: THREE.Group; discMat: THREE.MeshStandardMaterial; front: boolean; left: boolean }[] = [];
  for (const [front, left, x, z] of wl) {
    const baseY = W.centreY;
    const w = wheel(front, left, W.style, lean);
    w.root.position.set(x, baseY, z);
    w.root.scale.setScalar(W.scale);
    if (spec.openWheel) w.root.scale.x *= front ? 1.08 : 1.22;
    g.add(w.root);
    WH.push({ root: w.root, baseY, spin: w.spin, steer: w.steer, discMat: w.discMat, front, left });
  }
  g.userData.wheelLayout = wheelLayoutFrom(WH.map((w) => w.root), W.scale);
  // what an open panel shows: cabin and driver behind the doors, the engine under the hood, the boot under the lid.
  // Hidden while their panel is shut (nothing of them shows through the opaque generated glass).
  const inside: { grp: THREE.Object3D; panels: string[]; always?: boolean; build?: () => void }[] = [];
  /** the engine bay and the trunk tray are hundreds of parts: off the high tier and on every opponent they are built when their lid first opens */
  const addInside = (make: () => THREE.Object3D, panels: string[]): void => {
    if (!lean && player) { const o = make(); g.add(o); inside.push({ grp: o, panels }); return; }
    const grp = new THREE.Group(); grp.name = 'lazy-inside'; g.add(grp);
    inside.push({ grp, panels, build: () => { const o = make(); grp.add(o); batchStatic(grp); if (getRegionTslContext()) sanitizeObjectForWebGPU(grp); } });
  };
  if (pnames.length) {
    const accent = Number(spec.accent ?? spec.paint);
    if (OLD_PANEL_CABIN || NO_INTERIOR) {
    const cab = new THREE.Group();
    const cg = buildCabin(accent, spec.cabin, spec.trunk !== false);
    cg.scale.x = 0.9;
    cab.add(cg, buildDriver(accent, spec.cabin));
    g.add(cab);
    inside.push({ grp: cab, panels: pnames.filter((n) => n.startsWith('door')) });   // (only with a door open: the fitted interior covers the shut-door view)
    }
    const motorPanel = panelDir && spec.engine?.layout === 'mid-v8' ? 'trunk' : 'hood';
    if (spec.engine && panelSpecs[motorPanel]) addInside(() => {
      const e = buildDetailedEngine(stockEngineBay(spec.id, spec.engine!));
      if (panelDir) {
        const box = (panelSpecs[motorPanel] as TexturedPanel & {box:number[][]}).box;
        e.scale.setScalar(1); e.position.set(0, 0, 0);          // it comes already shrunk: measure it full size, since the fit below replaces its scale
        const bounds = new THREE.Box3().setFromObject(e);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        const scale = Math.min(1, 1.03 / size.x, (box[1][2]-box[0][2])/size.z, (box[0][1]-0.12)/size.y);
        e.scale.setScalar(scale);
        e.position.set(-center.x*scale, box[0][1]-bounds.max.y*scale, (box[0][2]+box[1][2])/2-center.z*scale);
      }
      return e;
    }, [motorPanel]);
    const storage = motorPanel === 'trunk' ? 'hood' : 'trunk';
    if (panelDir) addInside(() => {
      const box = (panelSpecs[storage] as TexturedPanel & {box:number[][]}).box;
      const tray = buildTrunk(-2,0.50,0.89);
      const bounds = new THREE.Box3().setFromObject(tray);
      const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
      tray.scale.set(1,Math.min(1,(box[0][1]-0.14)/size.y),(box[1][2]-box[0][2])/size.z);
      tray.position.set(-center.x,box[0][1]-bounds.max.y*tray.scale.y,(box[0][2]+box[1][2])/2-center.z*tray.scale.z);
      return tray;
    }, [storage]);
    else if (panelSpecs.trunk) addInside(() => (coachwork ? buildTrunk(-2.02, 0.535, 0.91) : buildTrunk(-2.22, 0.6, 1.0)), ['trunk']);
  }
  // a 'driver' group in buildDriver's frame even when there is no stand-in figure: the game seats the player's avatar in it
  let drv = g.getObjectByName('driver');
  if (!drv) {
    drv = new THREE.Group();
    drv.name = 'driver';
    drv.position.copy(interior.wheelPos).sub(new THREE.Vector3(.4,.9,.38));
    g.add(drv);
  }
  if (!location.search.includes('nobatch')) {
    const st = batchStatic(g, [...WH.flatMap((w) => [w.root, w.spin, w.steer]), lightPools.group, ...inside.map((i) => i.grp), drv]);
    (window as unknown as { carBatch: unknown }).carBatch = st;
  }
  await breathe();
  g.add(lodFor('body', new THREE.Vector3()));                                      // after batching: merging would fold the LOD levels into one mesh
  const pivots: Record<string, { pivot: THREE.Group; axis: THREE.Vector3; angle: number; t: number; target: number }> = {};
  for (const name of pnames) {
    await breathe();
    const ps = panelSpecs[name];
    const hinge = new THREE.Vector3(ps.hinge[0], ps.hinge[1], ps.hinge[2]);
    const pivot = new THREE.Group();
    pivot.name = `pivot-${name}`;
    pivot.position.copy(hinge);
    pivot.add(lodFor(name, hinge));
    if (movingCards && name.startsWith('door')) {
      const card = gtrDoorCard(name === 'doorL' ? 1 : -1, hinge);
      if (panelDir) {
        const shape = ps as TexturedPanel & {z:number[];y:number[];beltY:number};
        const height = shape.beltY - shape.y[0];
        card.scale.set(Math.abs(hinge.x)/0.785,height/0.66,(shape.z[1]-shape.z[0])/1.43);
        card.position.y = shape.y[0] - 0.315*card.scale.y;
        // The coupe's waist curves inside the hinge line at both ends.
        if (spec.id === 'sidewinder' || spec.id === 'terracorsa') {
          // The rally car's hinge is on the flared arch, well outside its door skin.
          card.position.x = -Math.sign(hinge.x) * (spec.id === 'terracorsa' ? .186 : .095);
          card.scale.z *= 0.86;
          card.position.z = (shape.z[0]+shape.z[1])/2 - hinge.z - (0.094-hinge.z)*card.scale.z;
        }
      }
      pivot.add(card);
    }
    g.add(pivot);
    pivots[name] = { pivot, axis: new THREE.Vector3(ps.axis[0], ps.axis[1], ps.axis[2]).normalize(), angle: ps.open, t: 0, target: 0 };
  }
  await breathe();
  // moving-parts kit (carKit.ts): suspension that follows the wheels, dents on the shell itself, the cockpit for the Dash / Driver views
  g.updateMatrixWorld(true);
  const bodyMeshes: THREE.Mesh[] = [];
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.lining && !m.userData.sharedShell && m.parent?.parent instanceof THREE.LOD) bodyMeshes.push(m); });
  const kitSpec = (spec as unknown as { kit?: { cockpit?: false | Record<string, number> } }).kit;
  const kit = attachCarKit(g, { wheels: W, bodyMeshes, accent: Number(spec.accent ?? spec.paint), belt: (T.panels as unknown as Record<string, { beltY?: number }> | undefined)?.doorL?.beltY, cockpit: kitSpec?.cockpit, carId: spec.id });
  if (spec.openWheel || spec.id === 'vesper_51') kit.suspension.group.visible = false;
  g.userData.kit = kit;
  if (!NO_INTERIOR && !spec.openWheel) g.add(interior.lod);
  if (interior.driver && !NO_INTERIOR) drv.add(interior.driver);                                  // the AI / traffic stand-in; the player's avatar hides it
  const kitCol = interior.steeringWheel && !NO_INTERIOR ? kit.cockpit?.steeringWheel.parent : null;
  if (kitCol) { kitCol.position.copy(interior.wheelPos); kitCol.rotation.x = interior.wheelTilt; }   // the avatar grips the wheel the cabin shows
  g.userData.interiorInfo = interior.info;
  // the lenses lit: these bodies paint their lamps into the texture, so the lit cards are fitted to the body (ray cast onto its nose and tail)
  const lampSpec = (spec as unknown as { lamps?: { head?: { x: number; y: number; w?: number }; tail?: { x: number; y: number; len?: number } } }).lamps;
  const lampGlow = getRegionTslContext() ? createLampGlowMesh(fitLampAnchors(bodyMeshes, lampSpec?.head, lampSpec?.tail)) : null;
  if (lampGlow) g.add(lampGlow);
  for (const i of inside) i.grp.visible = !!i.always;
  const spinBlur = addSpinBlur(WH.map((w) => ({ steer: w.steer, left: w.left, radius: 0.356, faceX: w.front ? 0.147 : 0.162 })));
  if (getRegionTslContext()) sanitizeObjectForWebGPU(g);
  // replay: the best mesh and maps whatever the shot length (the lean tier's lod0 is fetched the first time)
  g.userData.setHero = (on: boolean): void => { shot.setActive(on); forceHeroLod(g, on); };
  let tailGlow = 0.12;
  const wd = makeWheelDrive();                                                       // per-wheel spin, Ackermann steer and disc heat from the sim (car.ts)
  const rig: CarRig = {
    group: g,
    wheelNodes: WH,
    paint: {
      set: (o) => {
        if (o.color !== undefined) setPaintColor(o.color);
        if (o.flake !== undefined) baseMetalness = 0.12 + Math.max(0, Math.min(1, o.flake)) * 0.8;
        if (o.finish !== undefined) {
          // 0 gloss, 1 satin, 2 matte, 3 chrome
          const finish=Math.max(0,Math.min(3,Math.round(o.finish)));
          const f = [gloss, [0.5, 0.15, 0.35], [0.78, 0, 0.6], [0.06, 0, 0.05]][finish];
          paintMat.roughness = f[0]; paintMat.clearcoat = f[1]; paintMat.clearcoatRoughness = f[2];
          paintMat.userData.probeLook = finish === 0 ? GLOSS_PROBE_LOOK : null;
          chromeFinish=finish===3;
          paintMat.needsUpdate=true;
        }
        paintMat.metalness=chromeFinish ? 1 : baseMetalness;
        if (o.pearl !== undefined && (o.pearlAmount ?? 0) > 0) {                // a pearl shift reads as a sheen of the second colour
          paintMat.sheen = Math.min(1, o.pearlAmount ?? 0); paintMat.sheenColor.setHex(o.pearl); paintMat.sheenRoughness = 0.4;
        } else if (o.pearlAmount === 0) paintMat.sheen = 0;
      },
    },
    panels: {
      names: pnames,
      toggle: (k) => { const p = pivots[k]; if (p) p.target = p.target > 0.5 ? 0 : 1; },
      set: (k, t) => { const p = pivots[k]; if (p) p.target = t; },
    },
    update(speed: number, steer: number, dt: number, lights?: boolean, brake = 0, wetNight = 0, wheelComp?: readonly [number, number, number, number], wheelSpeed?: readonly number[], brakeHeat?: readonly number[]) {
      stepWheelDrive(wd, speed, steer, dt, W.tyreR || 0.355, W.frontZ - W.rearZ, W.frontX * 2, brake, wheelSpeed, brakeHeat);
      spinBlur.update(wd.rate);
      const beamDrive = lights ? Math.max(wetNight, 0.9) : 0;                 // the running lamps follow the headlight switch
      // tail lamps: a dim running glow with the lights on, full brake glow on the pedal (an LED lights in ~1/20 s, fades as fast)
      const tailWant = 0.12 + beamDrive * 1.1 + Math.min(1, brake * 1.6) * 5.2;
      tailGlow += (tailWant - tailGlow) * Math.min(1, dt * 22);
      tailMat.emissiveIntensity = tailGlow;
      if (heroLights) headMat.emissiveIntensity = lights ? 2.1 : 0.48;
      else if (solid || (coachwork && spec.id === 'legacy_gtr')) headMat.emissiveIntensity = lights ? 0.68 : 0.04;
      driveLightPools(lightPools, !!lights, wetNight, brake, true);
      setLampState(lampGlow, dt, !!lights, brake, speed);
      for (let wi = 0; wi < WH.length; wi++) {
        const w = WH[wi];
        w.spin.rotation.x = w.left ? -wd.ang[wi] : wd.ang[wi];
        w.steer.rotation.y = w.front ? wd.steer[wi] : 0;
        setDiscGlow(w.discMat, wd.glow[wi]);
        if (wheelComp) w.root.position.y = w.baseY + Math.max(-0.15, Math.min(0.16, wheelComp[wi] ?? 0));
      }
      kit.suspension.update(wheelComp, steer);
      interior.update(steer);                                                      // the cabin's steering wheel
      setInteriorNight(beamDrive > 0 ? 1 : 0);                                     // the dial faces glow with the lights on
      for (const k of pnames) {
        const p = pivots[k];
        p.t += (p.target - p.t) * Math.min(1, dt * 5);
        p.pivot.quaternion.setFromAxisAngle(p.axis, p.angle * p.t);
      }
      for (const i of inside) {
        i.grp.visible = !!i.always || i.panels.some((k) => (pivots[k]?.t ?? 0) > 0.01 || (pivots[k]?.target ?? 0) > 0.01);
        if (i.grp.visible && i.build) { const make = i.build; i.build = undefined; make(); }
      }
    },
  };
  if (lean && player) foldRigPanels(rig);                                          // an opponent's are joined in loadScanOpponentCar
  return rig;
}

// Automatically discover every built vehicle spec in games/apex/car/<id>/spec.json
// Must stay a literal `import.meta.glob(...)` call so Vite's AST transform expands it!
const _autoSpecModules = import.meta.glob<ScanSpec>('../car/*/spec.json', { eager: true, import: 'default' });

export const SCAN_SPECS: Record<string, ScanSpec> = {
  kestrel: sovSpec as unknown as ScanSpec,
  sovereign: sovSpec as unknown as ScanSpec,
  corsair: corsairSpec as unknown as ScanSpec,
  vanguard: vanguardSpec as unknown as ScanSpec,
};
for (const [modPath, modSpec] of Object.entries(_autoSpecModules)) {
  const m = modPath.match(/\/car\/([^/]+)\/spec\.json$/);
  if (m && modSpec) {
    const key = m[1] === 'sovereign' ? 'kestrel' : m[1];
    if (!(key in SCAN_SPECS)) SCAN_SPECS[key] = modSpec;
  }
}

const CIRCUIT_OPP_CANDIDATES = [
  'vanguard', 'aurelia', 'solstice_r', 'helios', 'solstice',
  'veloce', 'voltstrike', 'kestrel', 'kuronuma', 'sidewinder',
  'corsair', 'apex_tcr', 'zephyr_emotion', 'ironhide',
  'stratos_wrc', 'terracorsa', 'legacy_gtr', 'continental',
  'vesper_51', 'vortex_f27', 'vortex_gt42', 'apex_sw08',
  'kinetix_r33', 'transam_19', 'kronos_88', 'vortex_wrc05',
];

/** Built high-performance scan cars automatically used as AI race opponents on street circuits */
export const RACE_OPPONENT_SCAN_IDS: string[] = CIRCUIT_OPP_CANDIDATES.filter((id) => id in SCAN_SPECS);

/** Built everyday street & commercial scan vehicles automatically spawned in Ironport free-roam traffic */
export const TRAFFIC_SCAN_IDS: string[] = Object.entries(SCAN_SPECS)
  .filter(([id, spec]) => id !== 'sovereign' && spec.traffic === true)
  .sort(([, a], [, b]) => Number(!!b.textured) - Number(!!a.textured))   // cars with a textured shell fill the streets first (stable: the rest keep their order)
  .map(([id]) => id);

export function hasScanCar(id: string): boolean {
  return !!raceDesign(id) || id in SCAN_SPECS;
}

export function loadScanCarById(id: string): Promise<CarRig> {
  if (id in SCAN_SPECS) return loadScanCar(SCAN_SPECS[id]);
  const design = raceDesign(id);
  if (design) return Promise.resolve(buildSeriesCar(id,buildDriver(design.color)));
  return loadScanCar(SCAN_SPECS.kestrel);
}

export function loadSovereignScan(film = false): Promise<CarRig> {
  if(film) return loadTexturedScanCar(SCAN_SPECS.kestrel,true,false,true);
  return loadScanCar(SCAN_SPECS.kestrel);
}

interface OpponentWheelTemplate {
  root: THREE.Group;
  discMat?: THREE.MeshPhysicalMaterial;
  front: boolean;
  left: boolean;
}

interface OpponentTemplate {
  spec: ScanSpec;
  origin: THREE.Vector3;
  bsz: THREE.Vector3;
  quality: 'hero' | 'traffic';
  cuts: boolean;
  bodyGeos: THREE.BufferGeometry[];
  glassGeo: THREE.BufferGeometry | null;
  bakedMap: THREE.Texture | null;
  staticExtras: THREE.Group;
  lampSource: { group: THREE.Group; ledR: THREE.MeshStandardMaterial; ledW: THREE.MeshStandardMaterial; core: THREE.MeshStandardMaterial; anchors: LampAnchor[] };
  wheelTemplates: OpponentWheelTemplate[];
}

const opponentTemplates = new Map<string, Promise<OpponentTemplate>>();

const oppWheelMats = (() => ({
  tire: new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.86, metalness: 0.04 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xbec3cc, roughness: 0.24, metalness: 0.92 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.55, metalness: 0.45 }),
  disc: new THREE.MeshStandardMaterial({ color: 0x7e838c, roughness: 0.36, metalness: 0.88 }),
  caliper: new THREE.MeshStandardMaterial({ color: 0xc81c22, roughness: 0.34, metalness: 0.42 }),
}))();

function buildOpponentWheel(front: boolean, left: boolean, lean = false, customDiscMat?: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const s = left ? 1 : -1;
  const r = front ? 0.352 : 0.358;
  const w = front ? 0.265 : 0.305;
  const rim = r * 0.71;
  const hw = w * 0.5;
  // Open-centered sculpted rubber tyre (LatheGeometry so the alloy rim, spokes & brake disc are clearly visible — NEVER a solid black closed cylinder!)
  const prof: THREE.Vector2[] = [
    [rim, -hw * 0.96], [rim + 0.032, -hw], [r - 0.042, -hw * 0.92], [r, -hw * 0.28],
    [r, hw * 0.28], [r - 0.042, hw * 0.92], [rim + 0.032, hw], [rim, hw * 0.96],
  ].map(([rx, ry]) => new THREE.Vector2(rx, ry));
  const tyreGeo = new THREE.LatheGeometry(prof, lean ? 18 : 24);
  tyreGeo.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(tyreGeo, oppWheelMats.tire));
  const rimBarrel = new THREE.Mesh(new THREE.CylinderGeometry(rim, rim, w * 0.88, lean ? 16 : 20, 1, true), oppWheelMats.tire);
  rimBarrel.rotation.z = Math.PI / 2;
  g.add(rimBarrel);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(rim - 0.004, 0.015, lean ? 6 : 8, lean ? 18 : 22), oppWheelMats.rim);
  lip.rotation.y = Math.PI / 2;
  lip.position.x = s * (hw - 0.012);
  g.add(lip);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.068, 0.055, lean ? 10 : 14), oppWheelMats.rim);
  hub.rotation.z = Math.PI / 2;
  hub.position.x = s * (hw - 0.048);
  g.add(hub);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    for (const off of [-0.14, 0.14]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.024, rim * 0.84, 0.024), oppWheelMats.rim);
      const ang = a + off;
      sp.position.set(s * (hw - 0.032), Math.cos(ang) * rim * 0.50, Math.sin(ang) * rim * 0.50);
      sp.rotation.x = -ang;
      g.add(sp);
    }
  }
  const discMat = lean ? oppWheelMats.rim : (customDiscMat ?? oppWheelMats.disc);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.024, lean ? 14 : 18), discMat);
  disc.rotation.z = Math.PI / 2;
  disc.position.x = -s * 0.045;
  g.add(disc);
  if (!lean) {
    const cal = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.14, 0.095), oppWheelMats.caliper);
    cal.position.set(-s * 0.045, 0.06, front ? 0.11 : -0.11);
    g.add(cal);
  }
  return g;
}

async function getOpponentTemplate(id: string, quality: 'hero' | 'traffic'): Promise<OpponentTemplate> {
  const key = `${quality}:${id}`;
  let prom = opponentTemplates.get(key);
  if (prom) return prom;
  const base = SCAN_SPECS[id] ?? SCAN_SPECS.kestrel;
  // opponents still build the repainted scan shell: it needs the wheels measured on that shell, not the textured one's
  const spec = base.wheelsScan ? { ...base, wheels: base.wheelsScan } : base;
  prom = (async () => {
    const root: THREE.Object3D = spec.body === 'modelled'
      ? (() => { const rg = new THREE.Group(); rg.add(new THREE.Mesh(buildBodyGeometry(), new THREE.MeshStandardMaterial())); return rg; })()
      : (await new GLTFLoader().loadAsync(spec.glb)).scene;
    const bb = new THREE.Box3();
    const rawMeshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox!); rawMeshes.push(m); }
    });
    const bmin = bb.min.clone(), bsz = bb.getSize(new THREE.Vector3());
    const origin = spec.body === 'modelled' ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(bmin.x + bsz.x / 2, bmin.y, bmin.z + bsz.z / 2);

    const cuts = quality === 'hero' && spec.cuts !== false;
    const gl = spec.glass;
    const fr = spec.front;
    const roofBox = spec.panelBoxes?.roof ?? [[-0.6, 1.22, gl.rearTop], [0.6, 1.6, gl.windTop]];
    const hoodBox = spec.panelBoxes?.hood ?? [[-0.74, 0.78, gl.windBase + 0.04], [0.74, 1.3, 2.02]];
    const trunkBox = spec.panelBoxes?.trunk ?? [[-0.82, 0.95, -2.45], [0.82, 1.3, gl.rearBase - 0.02]];
    const windHW = gl.windHalfW ?? 0.58;
    const rearHW = gl.rearHalfW ?? 0.52;
    const windMinY = gl.belt - 0.04;
    const rearMinY = gl.belt + 0.04;
    const glassTopY = gl.roofEdge + 0.12;

    const frontPrism = (poly: number[][], zLo: number): Region => {
      const r: Region = [];
      for (let i = 0; i < poly.length; i++) {
        const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
        const nx = y1 - y0, ny = -(x1 - x0), len = Math.hypot(nx, ny) || 1;
        r.push(plane(nx / len, ny / len, 0, (nx * x0 + ny * y0) / len, false));
      }
      r.push(plane(0, 0, -1, -zLo, false));
      return r;
    };
    const sideGlass = (s: number): Region[] => {
      const a = sideRegion(gl.sideWindow, s, 0.58, false);
      const b = sideRegion(gl.sideWindow, s, 0.4, false);
      b.push(plane(0, 0, -1, 0.05, false));
      b.push(s > 0 ? plane(-1, 0, -0.089, -0.5756, false) : plane(1, 0, -0.089, -0.5756, false));
      return [a, b];
    };
    const windGlass: Region = [
      plane(0, 0, 1, gl.windBase, false), plane(0, 0, -1, -gl.windTop, false), plane(0, -1, 0, -windMinY, false), plane(0, 1, 0, glassTopY, false),
      plane(1, 0, -0.13, windHW - 0.13 * gl.windTop, false), plane(-1, 0, -0.13, windHW - 0.13 * gl.windTop, false),
    ];
    const rearGlass: Region = [
      plane(0, 0, 1, gl.rearTop, false), plane(0, 0, -1, -gl.rearBase2, false), plane(0, -1, 0, -rearMinY, false), plane(0, 1, 0, glassTopY, false),
      plane(1, 0, 0, rearHW, false), plane(-1, 0, 0, rearHW, false),
    ];

    const bodyGeos: THREE.BufferGeometry[] = [];
    const allGlassTris: Tri[] = [];
    const shells: THREE.Mesh[] = [];
    let bakedMap: THREE.Texture | null = null;
    const dummyMat = new THREE.MeshBasicMaterial();

    for (const m of rawMeshes) {
      const geo0 = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      if (!geo0.attributes.uv) geo0.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo0.attributes.position.count * 2), 2));
      smoothNormals(geo0);
      const bm = (m.material as THREE.MeshStandardMaterial).map;
      if (bm && !bakedMap) bakedMap = bm;
      shells.push(new THREE.Mesh(geo0, dummyMat));

      if (cuts) {
        // Player-grade mesh surgery: real cut transparent glass openings, recessed grille intakes, and clean roof/hood/trunk skins!
        let tris = toTris(geo0);
        for (const op of fr.openings) tris = clipRegion(tris, toMesh(frontPrism(op.poly, 1.6), origin), 0, 'outside');
        const toGeom = (r: Region): Region => toMesh(r, origin);
        let rest = tris;
        for (const r of [windGlass, rearGlass, ...sideGlass(1), ...sideGlass(-1)].map(toGeom)) {
          const sg = splitUnion(rest, [r], 0);
          rest = sg.rest;
          for (let k = 0; k < sg.panel.length; k++) allGlassTris.push(sg.panel[k]);
        }
        if (!spec.panelBoxes?.preserveRoof) {
          rest = clipRegion(rest, toGeom(boxRegion(roofBox[0], roofBox[1], [false, false, false, false, false, false])), 0, 'outside');
          rest = rest.concat(topSkin(tris, origin, [roofBox[0][0], roofBox[1][0], roofBox[0][2], roofBox[1][2]], 36, 40));
        }
        if (!spec.panelBoxes?.preserveHood) {
          rest = clipRegion(rest, toGeom(boxRegion(hoodBox[0], hoodBox[1], [false, false, false, false, false, false])), 0, 'outside');
          rest = rest.concat(topSkin(tris, origin, [hoodBox[0][0], hoodBox[1][0], hoodBox[0][2], hoodBox[1][2]], 36, 42));
        }
        if (!spec.panelBoxes?.preserveTrunk) {
          rest = clipRegion(rest, toGeom(boxRegion(trunkBox[0], trunkBox[1], [false, false, false, false, false, false])), 0, 'outside');
          rest = rest.concat(topSkin(tris, origin, [trunkBox[0][0], trunkBox[1][0], Math.max(trunkBox[0][2], -2.32), trunkBox[1][2]], 36, 12));
        }
        bodyGeos.push(toGeometry(rest));
      } else {
        bodyGeos.push(geo0);
      }
    }
    const glassGeo = allGlassTris.length ? toGeometry(allGlassTris) : null;

    // Shared exterior + cockpit hardware batched ONCE per template into ~6 draw calls!
    const staticExtras = new THREE.Group();
    const frame = new THREE.Group();
    frame.position.copy(origin);
    staticExtras.add(frame);
    const isLeanGpu = typeof window !== 'undefined' && (window as unknown as { perfTier?: string }).perfTier !== 'high';
    if (spec.exhaust && (quality === 'hero' || !isLeanGpu)) frame.add(buildAero(spec.exhaust, spec.aero));

    if (quality === 'hero') {
      const accentHex = spec.accent ? Number(spec.accent) : 0xb9531a;
      const cabGrp = buildCabin(accentHex, spec.cabin, false);
      cabGrp.scale.x = Math.min(1.0, Math.max(0.68, (bsz.x - 0.56) / 1.56));
      frame.add(cabGrp);
      frame.add(buildCowl(spec.cabin?.cowlZ, spec.cabin?.cowlY));
      frame.add(buildDriver(accentHex, spec.cabin));
      frame.add(buildFront(shells, origin, cuts ? fr.openings : []));
      frame.add(buildUnderbody(spec));
    } else if (!isLeanGpu) {
      // Traffic lightweight interior shadow caster core (skipped on iGPU mid/low: opaque scan body + contactShadow already ground each rival!)
      const shadowHull = new THREE.Mesh(
        new THREE.BoxGeometry(bsz.x * 0.78, bsz.y * 0.62, bsz.z * 0.84),
        oppWheelMats.dark,
      );
      shadowHull.position.set(origin.x, origin.y + bsz.y * 0.42, origin.z);
      shadowHull.castShadow = true;
      shadowHull.receiveShadow = false;
      staticExtras.add(shadowHull);
    }

    staticExtras.updateMatrixWorld(true);
    const lampSource = buildLamps(shells, origin, spec.lamps);
    // Batch lamp housing sub-meshes once per template (~28 -> ~5 draws) while keeping ledR & ledW materials distinct for per-car braking
    batchStatic(lampSource.group, []);
    staticExtras.add(buildContactShadow(origin, spec.wheels));
    batchStatic(staticExtras, []);
    staticExtras.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        if (quality === 'hero') { m.castShadow = false; m.receiveShadow = true; }
        else if (m.material !== oppWheelMats.dark) { m.castShadow = false; m.receiveShadow = true; }
      }
    });

    // Pre-build and batch all 4 wheel rigs ONCE per template (~100 sub-meshes/wheel -> 2 batched draws/wheel on lean traffic/AI!)
    const W = spec.wheels;
    const wl = [[true, true, W.frontX, W.frontZ], [true, false, -W.frontX, W.frontZ], [false, true, W.rearX, W.rearZ], [false, false, -W.rearX, W.rearZ]] as [boolean, boolean, number, number][];
    const wheelTemplates: OpponentWheelTemplate[] = [];
    for (const [front, left, x, z] of wl) {
      if (quality === 'hero') {
        const w = wheel(front, left, W.style);
        w.steer.name = 'opp-steer';
        w.spin.name = 'opp-spin';
        batchStatic(w.root, [w.spin, w.steer]);
        w.root.position.set(origin.x + x, origin.y + (front ? 0.352 : 0.358) * W.scale, origin.z + z);
        w.root.scale.setScalar(W.scale);
        wheelTemplates.push({ root: w.root, discMat: w.discMat, front, left });
      } else {
        const rootW = new THREE.Group();
        const steerGrp = new THREE.Group();
        steerGrp.name = 'opp-steer';
        const spinGrp = buildOpponentWheel(front, left, true);
        spinGrp.name = 'opp-spin';
        batchStatic(spinGrp, []);
        steerGrp.add(spinGrp);
        rootW.add(steerGrp);
        rootW.position.set(origin.x + x, origin.y + (front ? 0.352 : 0.358) * W.scale, origin.z + z);
        rootW.scale.setScalar(W.scale);
        wheelTemplates.push({ root: rootW, front, left });
      }
    }

    return { spec, origin, bsz, quality, cuts, bodyGeos, glassGeo, bakedMap, staticExtras, lampSource, wheelTemplates };
  })();
  opponentTemplates.set(key, prom);
  return prom;
}

const oppGlassMat = new THREE.MeshPhysicalMaterial({
  color: 0x05080d,
  roughness: 0.05,
  metalness: 0.02,
  ior: 1.52,
  reflectivity: 0.65,
  transparent: true,
  opacity: 0.72,
  clearcoat: 0.65,
  clearcoatRoughness: 0.06,
  envMapIntensity: 1.15,
  side: THREE.DoubleSide,
});
oppGlassMat.userData.allowCarProbe = true;

/**
 * High-quality scan-car instance for AI race opponents (`quality = 'hero'`, matching the player's
 * hero car visual fidelity: cut transparent glass, cockpit + helmeted driver, metallic flake OEM
 * paint + CarProbe reflections, recessed grille, real spinning/steering alloy wheels with glowing
 * brake rotors, active HDR brake/headlights + wet ground light pools, and aerodynamic body shadows)
 * or lightweight free-roam traffic (`quality = 'traffic'`).
 */
// Race rivals built ahead (12-13): the drone swoop into a race stuttered while each rival's textured shell loaded, sorted its glass
// and compiled its shaders mid-flight. Every race draws its rivals from the same fixed list, so the briefing builds them in the
// background (one car at a time, so the map stays smooth) and the race takes them from this pool instead.
const _oppPool = new Map<string, CarRig[]>();
let _oppBuild: Promise<unknown> = Promise.resolve();
/** Build the textured rivals `ids` names (a repeat = another copy) into the pool; resolves with every pooled group, to compile. */
export function prebuildRaceOpponents(ids: string[]): Promise<THREE.Group[]> {
  const run = _oppBuild.then(async () => {
    const need = new Map<string, number>();
    for (const id of ids) need.set(id, (need.get(id) ?? 0) + 1);
    const out: THREE.Group[] = [];
    for (const [id, n] of need) {
      const spec = SCAN_SPECS[id];
      if (!spec?.textured || location.search.includes('scanshell=1')) continue;
      const pool = _oppPool.get(id) ?? [];
      _oppPool.set(id, pool);
      while (pool.length < n) {
        try { pool.push(await loadTexturedScanCar(spec)); } catch { break; }
        await new Promise((r) => setTimeout(r, 0));                               // a frame between cars
      }
      for (const r of pool) out.push(r.group);
    }
    return out;
  });
  _oppBuild = run.catch(() => undefined);
  return run;
}

export async function loadScanOpponentCar(
  id: string,
  paintHex: number | string,
  quality: 'hero' | 'traffic' = 'hero',
): Promise<THREE.Group> {
  if (!(id in SCAN_SPECS) && raceDesign(id)) {
    const rig=buildSeriesCar(id,new THREE.Group(),true);
    rig.paint?.set({color:new THREE.Color(paintHex).getHex()});
    rig.group.userData.update=rig.update;
    return rig.group;
  }
  // 12-13: a race opponent whose car has a textured, game-ready shell races in that body (the same build the player drives, so rivals
  // look as good as the hero car), at every quality and in free roam and cops-and-robbers too: cars always look their best. The shell is
  // ~10 draws against the lean scan build's ~12 and loads 1024 maps off the high tier. Its own paint stays when the shell has no paint split;
  // ?scanshell=1 keeps the scan shell.
  const texSpec = SCAN_SPECS[id];
  if (texSpec?.textured && typeof location !== 'undefined' && !location.search.includes('scanshell=1')) {
    try {
      const rig = _oppPool.get(id)?.shift() ?? await loadTexturedScanCar(texSpec, false, quality === 'hero' || CIRCUIT_OPP_CANDIDATES.includes(id));
      rig.group.position.set(0, 0, 0); rig.group.rotation.set(0, 0, 0); rig.group.removeFromParent();
      await ownFrame();
      foldOpponent(rig, getRegionTslContext() ? createWheelMetalTslMaterial : null);     // ~80 draws to ~25 while its doors are shut (carFold.ts)
      rig.group.userData.panels = rig.panels;                                            // an online player's doors, hood and trunk: panels.set('doorL', 1)
      rig.paint?.set({ color: new THREE.Color(paintHex).getHex() });
      rig.group.userData.update = rig.update;
      return rig.group;
    } catch { /* fall back to the scan shell below */ }
  }
  const tpl = await getOpponentTemplate(id, quality);
  const { spec, origin, bsz, cuts, bodyGeos, glassGeo, bakedMap, staticExtras, lampSource, wheelTemplates } = tpl;
  const W = spec.wheels;
  const paint = new THREE.Color(paintHex);
  const mapTex = bakedMap ?? (() => { const d = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); d.needsUpdate = true; return d; })();
  const pmin = [new THREE.Vector3(9, 9, 9), new THREE.Vector3(9, 9, 9), new THREE.Vector3(9, 9, 9), new THREE.Vector3(9, 9, 9)];
  const pmax = [new THREE.Vector3(9, 9, 9), new THREE.Vector3(9, 9, 9), new THREE.Vector3(9, 9, 9), new THREE.Vector3(9, 9, 9)];
  const mat = new THREE.MeshPhysicalMaterial({
    map: mapTex,
    metalness: 0.42,
    roughness: 0.34,
    clearcoat: 0.52,
    clearcoatRoughness: 0.16,
    ior: 1.46,
    specularIntensity: 0.50,
    envMapIntensity: 0.78,
    side: THREE.DoubleSide,
  });
  mat.userData.allowCarProbe = true;
  mat.userData.__apexCarPaintSpec = { spec, origin: origin.clone(), size: bsz.clone(), cuts, discardWheels: true, paintHex: paint.getHex() };

  const grilleStyleNum = spec.shader?.grilleStyle === 'ev' ? 0 : spec.shader?.grilleStyle === 'truck' ? 2 : 1;
  const gLoY = spec.shader?.grilleLoY ?? (grilleStyleNum === 2 ? 0.52 : 0.34);
  const gHiY = spec.shader?.grilleHiY ?? (grilleStyleNum === 2 ? 1.02 : 0.60);
  const hasPhysOpenings = cuts && spec.front.openings.length > 0 ? 1 : 0;

  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uPaint = { value: new THREE.Vector3(paint.r, paint.g, paint.b) };
    sh.uniforms.uFlake = { value: 0.32 };
    sh.uniforms.uFinish = { value: 0 };
    sh.uniforms.uPearl = { value: new THREE.Vector3(paint.r, paint.g, paint.b) };
    sh.uniforms.uPearlAmt = { value: 0 };
    sh.uniforms.uOrg = { value: origin };
    sh.uniforms.uLen = { value: bsz.z };
    sh.uniforms.uWid = { value: bsz.x };
    sh.uniforms.uDisc = { value: 1 };
    sh.uniforms.uCut = { value: cuts ? 1 : 0 };
    sh.uniforms.uHasOpen = { value: hasPhysOpenings };
    sh.uniforms.uGrille = { value: new THREE.Vector4(gLoY, gHiY, grilleStyleNum === 2 ? 0.28 : 0.14, grilleStyleNum) };
    sh.uniforms.uSide = { value: Array.from({ length: 8 }, (_, i) => new THREE.Vector2(spec.glass.sideWindow[i % spec.glass.sideWindow.length][0], spec.glass.sideWindow[i % spec.glass.sideWindow.length][1])) };
    sh.uniforms.uGl = { value: new THREE.Vector4(spec.glass.windTop, spec.glass.windBase, spec.glass.rearBase2, spec.glass.rearTop) };
    sh.uniforms.uGlY = { value: new THREE.Vector4(spec.glass.belt - 0.04, spec.glass.belt + 0.04, spec.glass.windHalfW ?? 0.58, spec.glass.rearHalfW ?? 0.52) };
    sh.uniforms.uWh = { value: new THREE.Vector4(W.frontZ, W.rearZ, W.centreY, W.discardR) };
    sh.uniforms.uWr = { value: new THREE.Vector2(W.tyreR, W.rimR) };
    sh.uniforms.uTrim = { value: new THREE.Vector4(spec.shader?.bumperFrontY ?? 0.58, spec.shader?.bumperRearY ?? 0.62, spec.shader?.skirtY ?? 0.30, spec.shader?.archLipAdd ?? 0.095) };
    sh.uniforms.uWingC = { value: new THREE.Vector2(spec.shader?.wingCarbonZ ?? -9.0, spec.shader?.wingCarbonY ?? 9.0) };
    const hdS = spec.lamps?.head, tlS = spec.lamps?.tail;
    sh.uniforms.uHeadL = { value: hdS ? new THREE.Vector4(hdS.x - 0.04, hdS.x + hdS.w + 0.02, hdS.y - 0.02, hdS.y + hdS.h + 0.02) : new THREE.Vector4(0.54, 0.88, 0.60, 0.70) };
    sh.uniforms.uHeadSlope = { value: hdS ? (hdS.tilt ?? 0.045) / Math.max(0.1, hdS.w) : 0.25 };
    sh.uniforms.uTailL = { value: tlS ? new THREE.Vector4(tlS.style === 'full-blade' ? 0.0 : Math.max(0, tlS.x - tlS.len * 0.52), tlS.x + tlS.len * 0.52, tlS.y - 0.04, tlS.y + 0.04) : new THREE.Vector4(0.34, 0.78, 0.765, 0.835) };
    sh.uniforms.uPMin = { value: pmin };
    sh.uniforms.uPMax = { value: pmax };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uFlake, uFinish, uPearlAmt, uCut, uHasOpen, uHeadSlope; uniform vec3 uPearl; uniform vec2 uSide[8], uWingC; uniform vec4 uGl, uGlY, uTrim, uHeadL, uTailL, uGrille;
      bool inSide(vec2 p) { for (int i = 0; i < 8; i++) { int j = i == 7 ? 0 : i + 1; vec2 e = uSide[j] - uSide[i]; if (dot(vec2(e.y, -e.x), p - uSide[i]) > 0.0) return false; } return true; }
      float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      uniform float uDisc, uLen, uWid; uniform vec3 uPaint, uOrg; uniform vec4 uWh; uniform vec2 uWr; uniform vec3 uPMin[4]; uniform vec3 uPMax[4]; varying vec3 vObj;
      float gBody; float gMetal; float gRough; vec3 gLamp;
      float hexEdge(vec2 p, float s) { p /= s; vec2 r = vec2(1.0, 1.7320508), h = r * 0.5; vec2 a = mod(p, r) - h, b = mod(p - h, r) - h; vec2 g = dot(a, a) < dot(b, b) ? a : b; return max(abs(g.x) * 0.866 + abs(g.y) * 0.5, abs(g.y)); }
      float sdBox(vec3 p, vec3 lo, vec3 hi) { vec3 c = (lo + hi) * 0.5, h = (hi - lo) * 0.5, q = abs(p - c) - h; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }`)
    .replace('#include <map_fragment>', `
      vec4 bk = texture2D(map, vMapUv);
      vec3 cp = vec3(vObj.x - uOrg.x, vObj.y - uOrg.y, vObj.z - uOrg.z);
      float zN = cp.z / uLen, ax = abs(cp.x);
      float dw = min(length(vec2(cp.z - uWh.x, cp.y - uWh.z)), length(vec2(cp.z - uWh.y, cp.y - uWh.z)));
      if (ax > uWid * 0.22 && dw < uWh.w && uDisc > 0.5) discard;
      bool wheelZone = ax > uWid * 0.27 && dw < uWr.x;
      bool tyre = wheelZone && dw > uWr.y;
      bool rim = wheelZone && dw <= uWr.y;
      bool glass = uCut < 0.5 && ((ax > 0.45 && inSide(vec2(cp.z, cp.y))) || (cp.z > uGl.x && cp.z < uGl.y && ax < uGlY.z - 0.08 + 0.13 * (cp.z - uGl.x) && cp.y > uGlY.x) || (cp.z > uGl.z && cp.z < uGl.w && ax < uGlY.w && cp.y > uGlY.y));
      bool nose = zN > 0.42;
      float gHalfW = uGrille.w > 1.5 ? uWid * 0.30 : uWid * 0.24;
      bool grille = uHasOpen < 0.5 && uGrille.w > 0.5 && nose && ax < gHalfW && cp.y > uGrille.x && cp.y < uGrille.y;
      bool intake = uHasOpen < 0.5 && nose && ax < uWid * 0.36 && cp.y > uGrille.z && cp.y < uGrille.x - 0.03;
      bool headL = nose && ax > uHeadL.x && ax < uHeadL.y && cp.y > uHeadL.z + (ax - uHeadL.x) * uHeadSlope && cp.y < uHeadL.w + (ax - uHeadL.x) * uHeadSlope;
      bool tailL = zN < -0.40 && ax >= uTailL.x && ax < uTailL.y && cp.y > uTailL.z && cp.y < uTailL.w;
      bool bumper = (zN > 0.44 && cp.y < uTrim.x) || (zN < -0.44 && cp.y < uTrim.y);
      bool skirt = ax > uWid * 0.32 && cp.y < uTrim.z && abs(zN) < 0.30;
      bool archLip = ax > uWid * 0.30 && dw < uWr.x + uTrim.w;
      bool carbonWing = cp.z < uWingC.x && cp.y > uWingC.y;
      float pLum = dot(uPaint, vec3(0.299, 0.587, 0.114));
      vec3 col = uPaint; gBody = 1.0; gMetal = mix(0.44, 0.24, smoothstep(0.22, 0.68, pLum)); gRough = mix(0.30, 0.40, smoothstep(0.22, 0.68, pLum)); gLamp = vec3(0.0);
      float aoGround = mix(0.46, 1.0, smoothstep(0.04, 0.34, cp.y));
      float aoArch = mix(0.54, 1.0, smoothstep(uWr.x, uWr.x + 0.15, dw));
      float aoUnder = mix(0.58, 1.0, smoothstep(-0.55, 0.12, normalize(vNormal).y));
      float ao = aoGround * aoArch * aoUnder;
      {
        float fl = h31(floor(cp * 1100.0));
        float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
        float flop = mix(0.72, 1.10, pow(ndv, 0.55));
        col *= mix(1.0, flop, step(uFinish, 0.5));
        float aaF = 1.0 - smoothstep(0.35, 1.0, length(fwidth(cp)) * 1100.0);
        col *= 1.0 + uFlake * (fl - 0.5) * 0.55 * aaF;
        gRough = clamp(gRough + (fl - 0.5) * 0.05 * uFlake * aaF, 0.14, 0.90);
        col *= mix(0.74, 1.0, ao);
      }
      if (tyre) { col = vec3(0.016, 0.016, 0.018); gBody = 0.0; gMetal = 0.0; gRough = 0.88; }
      else if (rim) { col = vec3(0.04); gBody = 0.0; gMetal = 0.92; gRough = 0.30; }
      else if (glass) {
        float ndvG = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
        col = mix(vec3(0.025, 0.036, 0.052), vec3(0.005, 0.007, 0.011), pow(ndvG, 0.7));
        gBody = 0.75; gMetal = 0.04; gRough = 0.06;
      }
      else if (headL) { col = vec3(0.010, 0.012, 0.016); gBody = 0.25; gMetal = 0.35; gRough = 0.10; }
      else if (tailL) { col = vec3(0.02, 0.004, 0.004); gBody = 0.25; gMetal = 0.2; gRough = 0.10; }
      else if (grille || intake) {
        float fe = grille
          ? min(min(gHalfW - ax, cp.y - uGrille.x), uGrille.y - cp.y)
          : min(min(uWid * 0.36 - ax, cp.y - uGrille.z), (uGrille.x - 0.03) - cp.y);
        float hd = hexEdge(vec2(cp.x, cp.y), 0.024);
        float wire = smoothstep(0.35, 0.43, hd);
        float depth = smoothstep(0.0, 0.09, fe);
        float barFreq = uGrille.w > 1.5 ? 62.0 : 95.0;
        float bars = grille ? smoothstep(0.80, 0.94, 0.5 + 0.5 * sin(cp.y * barFreq)) : 0.0;
        float frame = 1.0 - smoothstep(0.014, 0.026, fe);
        vec3 holeC = vec3(0.003, 0.003, 0.004);
        vec3 wireC = (uGrille.w > 1.5 ? vec3(0.46, 0.48, 0.52) : vec3(0.28, 0.30, 0.34)) * (0.32 + 0.68 * (1.0 - depth * 0.65));
        col = mix(holeC, wireC, max(wire * 0.80, bars * (uGrille.w > 1.5 ? 0.92 : 0.65)));
        vec3 frameC = uGrille.w > 1.5 ? vec3(0.22, 0.24, 0.27) : vec3(0.022, 0.024, 0.028);
        col = mix(col, frameC, frame);
        gBody = 0.0; gMetal = mix(0.68, 0.85, frame); gRough = mix(0.38, 0.24, frame);
      }
      else if (carbonWing) { col = vec3(0.020, 0.022, 0.026); gBody = 0.52; gMetal = 0.28; gRough = 0.28; }
      else if (bumper || skirt || archLip) {
        float grain = (h31(floor(cp * 420.0)) - 0.5) * 0.006;
        col = vec3(0.015 + grain, 0.016 + grain, 0.018 + grain) * mix(0.65, 1.0, ao);
        gBody = 0.10; gMetal = 0.12; gRough = 0.62;
      }
      if (!gl_FrontFacing && zN > 0.30 && cp.y > 0.5) discard;
      if (!gl_FrontFacing) { col *= 0.88; gLamp = vec3(0.0); }
      diffuseColor.rgb = col;
    `)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gMetal;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gLamp;')
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= gBody;');
  };
  mat.customProgramCacheKey = () => 'scan-car-hero-opp-v4';

  const tslCtx = getRegionTslContext();
  let finalBodyMat: THREE.Material = mat;
  if (tslCtx) {
    finalBodyMat = createApexCarPaintTslMaterial({
      spec,
      origin,
      size: bsz,
      paintHex: paint.getHex(),
      bakedMap: mapTex,
      cuts,
      discardWheels: true,
      opponent: true,
      gi: tslCtx.gi,
    }).material as unknown as THREE.Material;
  }

  const g = new THREE.Group();
  for (const geo of bodyGeos) {
    const bm = new THREE.Mesh(geo, finalBodyMat);
    bm.castShadow = quality === 'hero';
    bm.receiveShadow = true;
    g.add(bm);
  }
  if (glassGeo) {
    const gm = new THREE.Mesh(glassGeo, oppGlassMat);
    gm.castShadow = false;
    gm.receiveShadow = false;
    g.add(gm);
  }
  const extrasClone = staticExtras.clone(true);
  if (quality !== 'hero') mergeByMaterial(extrasClone);
  g.add(extrasClone);

  // Per-instance active LED headlamps & brake lights on hero opponents; lightweight traffic/pursuit units use the scan paint shader's built-in LED bars (saves ~12 draws/car!)
  let ledR: THREE.MeshStandardMaterial | null = null;
  let ledW: THREE.MeshStandardMaterial | null = null;
  let core: THREE.MeshStandardMaterial | null = null;
  if (quality === 'hero') {
    ledR = lampSource.ledR.clone();
    ledW = lampSource.ledW.clone();
    core = lampSource.core.clone();
    const lampClone = lampSource.group.clone(true);
    lampClone.position.copy(origin);
    lampClone.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.material === lampSource.ledR) m.material = ledR!;
      else if (m.material === lampSource.ledW) m.material = ledW!;
      else if (m.material === lampSource.core) m.material = core!;
    });
    g.add(lampClone);
  }
  // every quality, lean traffic included: the lenses lit as one additive draw at the template's lamp spots
  const lampGlow = tslCtx ? createLampGlowMesh(lampSource.anchors) : null;
  if (lampGlow) { lampGlow.position.copy(origin); g.add(lampGlow); }

  const lightPools = buildGroundLightPools(origin);
  lightPools.group.visible = false;
  g.add(lightPools.group);

  // Clone the pre-batched hero wheel rigs (shared GPU vertex buffers; traffic/pursuit collapses spin meshes by material for ~2 draws/wheel!)
  const wheels: Array<{ root: THREE.Object3D; baseY: number; spin: THREE.Object3D; steer: THREE.Object3D; discMat?: THREE.MeshPhysicalMaterial; front: boolean; left: boolean }> = [];
  for (const wt of wheelTemplates) {
    const cloned = wt.root.clone(true);
    const steerObj = cloned.getObjectByName('opp-steer') ?? cloned;
    const spinObj = cloned.getObjectByName('opp-spin') ?? steerObj;
    let discMat: THREE.MeshPhysicalMaterial | undefined;
    if (quality === 'hero' && wt.discMat) {
      discMat = wt.discMat.clone();
      cloned.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.material === wt.discMat) m.material = discMat!;
      });
    } else if (quality !== 'hero') {
      mergeByMaterial(spinObj);
    }
    g.add(cloned);
    wheels.push({ root: cloned, baseY: cloned.position.y, spin: spinObj, steer: steerObj, discMat, front: wt.front, left: wt.left });
  }
  if (wheels.length === 4) g.userData.wheelLayout = wheelLayoutFrom(wheels.map((w) => w.root), wheels[0].root.scale.y);
  const spinBlur = addSpinBlur(wheels.map((w) => ({ steer: w.steer, left: w.left, radius: 0.356, faceX: w.front ? 0.147 : 0.162 })));

  let ang = 0;
  let rotorHeat = 0;
  g.userData.update = (speed: number, steer: number, dt: number, _lights?: boolean, brake = 0, wetNight = 0, wheelComp?: readonly number[] | null): void => {
    ang += (speed / (W.tyreR || 0.355)) * dt;
    spinBlur.update(speed / (W.tyreR || 0.355));
    const heatTarget = brake > 0.15 && Math.abs(speed) > 8 ? Math.min(1, brake * Math.min(1, Math.abs(speed) / 42)) : 0;
    rotorHeat += (heatTarget - rotorHeat) * Math.min(1, dt * (heatTarget > rotorHeat ? DISC_WARM : DISC_COOL));
    if (ledR) ledR.emissiveIntensity = 0.5 + (_lights ? 2.6 : 0) + (brake > 0.05 ? 3 + brake * 5.4 : 0);
    if (ledW) ledW.emissiveIntensity = 4.2 + (_lights ? 2 : 0);
    if (core) core.emissiveIntensity = _lights ? 9 : 0;
    setLampState(lampGlow, dt, !!_lights, brake, speed);
    if (lightPools) driveLightPools(lightPools, !!_lights, wetNight, brake);
    // wheel order matches the template's: FL, FR, RL, RR; travel is in the car frame (metres), applied before the wheel's own scale
    for (let wi = 0; wi < wheels.length; wi++) {
      const w = wheels[wi];
      w.spin.rotation.x = w.left ? -ang : ang;
      w.steer.rotation.y = w.front ? steer : 0;
      setDiscGlow(w.discMat, w.front ? rotorHeat : rotorHeat * 0.9);
      if (wheelComp) { const c = wheelComp[wi]; w.root.position.y = w.baseY + (Number.isFinite(c) ? Math.max(-0.15, Math.min(0.16, c)) : 0); }
    }
  };
  if (tslCtx) sanitizeObjectForWebGPU(g);
  return g;
}
