// Opus 8.4 — Photorealistic Pure-Code 3D Orchestra Hall · Iron Port (invented venue).
//
// Built directly on Plajah's Character Forge anatomy (`services/argilla/creature/human.ts`),
// MediaPipe 468-vertex canonical sculpted faces (`services/vtuber/rigBuilder/canonicalFace.ts`),
// calibrated camera rig (`services/opus/concertCameraDirector.ts`), and live MIDI note kinematics
// (`services/opus/liveNoteTracker.ts`):
//   • Procedural Warm Concert-Hall PMREM Reflection Environment (`THREE.PMREMGenerator`) giving
//     realistic chandelier speculars on Steinway ebony lacquer, varnished Stradivarius maple,
//     burnished brass, hammered copper timpani, satin tuxedo lapels, and gilded proscenium arches.
//   • Gilded orchestra-hall architecture: honey-maple curved stage apron with grain & sheen,
//     4 tiered orchestral/choral risers, fluted pilasters, coffered gilded ceiling, crimson velvet
//     curtains, side loge boxes, curved Dress Circle & Grand Balcony, 5 crystal chandeliers,
//     soft volumetric follow-spot beam, and the grand Rear Projected Artwork Wall (1.4 s dissolve).
//   • Character Forge Sculpted Musicians & Conductor: anatomical proportions (`buildHumanAnatomy`),
//     468-vertex canonical human faces with sculpted eyes/brows/lips, varied realistic hairstyles,
//     tailored male tuxedos (satin shawl lapels + bow tie) & female velvet concert gowns, and
//     articulated multi-finger hands.
//   • Real Note-Accurate Instrument Playing driven by `liveNotes`:
//       - 9-ft Steinway Model D with ALL 88 individually hinged depressing keys (`MIDI 21..108`) +
//         pianist left/right hands gliding to exact live bass/treble keybed X coordinates!
//       - Bowed Strings (Violin I/II, Viola, Cello, Bass) with left-hand pitch fingerboard shifting,
//         note-onset up/down-bow reversals, live vibrato, spiccato bounce, and pizzicato plucking!
//       - Slide Trombones with movable brass outer slides extending to authentic 1st–7th positions!
//       - Brass & Woodwind valve/key finger articulation + pitch-responsive bell elevation!
//       - 4 Dresden Copper Timpani with kettle-targeted alternating mallet strikes & rebounds!
//       - Concert Pedal Harp with pitch-height string sweeps across gleaming golden strings!

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { SceneDepthBokehPass, makeDepthComposerTarget } from './sceneDepthBokehPass';
import { StageMeshBatcher } from './stageBatching';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildHumanAnatomy, type HumanAnatomy } from '../argilla/creature/human';
import { LM } from '../vtuber/rigBuilder/arkitShapes';
import { CANONICAL_INDICES } from '../vtuber/rigBuilder/canonicalFace';
import {
  ConcertCameraDirector,
  chairToStageWorld,
  type ConcertShotId,
  type DirectedCameraState,
} from './concertCameraDirector';
import { CONCERT_HALLS, concertHallForTimestamp, type ConcertHallId } from './concertVenues';
import { activeMovementAndSection } from './conservatoryNotes';
import {
  buildConcertBassDrum,
  buildDetailedBow,
  buildDetailedCelloOrBass,
  buildDetailedConcertGrandPiano,
  buildDetailedConcertHarp,
  buildDetailedFlute,
  buildDetailedFrenchHorn,
  buildDetailedTimpaniSet,
  buildDetailedTrombone,
  buildDetailedTrumpet,
  buildDetailedTuba,
  buildDetailedViolin,
  buildDetailedWoodwind,
  buildTamTamGongFrame,
  createSharedInstrumentGeos,
  type SharedInstrumentGeos,
} from './instrumentModels3D';
import {
  resolveStageRigNotes,
  pianoMidiToKeyX,
  stringMidiToFingerPos,
  stringMidiToStringAndPos,
  timpaniMidiToKettleIndex,
  tromboneMidiToSlideExtension,
  trumpetMidiToValves,
  type LiveNotesByRig,
  type LivePlayedNote,
} from './liveNoteTracker';
import { OPUS_RIGS } from './orchestraRigs';
import {
  createPlaykitMusicianAvatar,
  posePlaykitMusician,
  type PlaykitMusicianInstance,
} from './orchestraAvatarCast';
import {
  renderLiveSheetMusicPage,
  rigToSheetPartGroup,
  type SheetPartGroup,
} from './sheetMusicEngraver';
import {
  buildOpusConcertLightShow,
  computeConcertLightingCue,
  type ConcertLightingCue,
} from './smartLightingSync';
import type { LightShow } from '../lightShowEngine';
import type { OpusEra, OpusRigId, OpusScore } from './types';
import { buildVenueArchitecture, type BuiltVenueArchitecture } from './venueStageBuilder';

// ── Procedural Architectural PBR Textures ────────────────────────────────────

function makeWoodFloorTextures(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const g = c.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 1024;
  rc.height = 1024;
  const rg = rc.getContext('2d')!;

  g.fillStyle = '#5e3819';
  g.fillRect(0, 0, 1024, 1024);
  rg.fillStyle = '#585858';
  rg.fillRect(0, 0, 1024, 1024);

  const planks = 24;
  const pw = 1024 / planks;
  for (let i = 0; i < planks; i++) {
    const shade = ((i * 37) % 23) - 11;
    const r = Math.min(255, Math.max(0, 114 + shade));
    const gr = Math.min(255, Math.max(0, 68 + Math.round(shade * 0.65)));
    const b = Math.min(255, Math.max(0, 32 + Math.round(shade * 0.35)));
    g.fillStyle = `rgb(${r}, ${gr}, ${b})`;
    g.fillRect(i * pw + 1, 0, pw - 2, 1024);

    // Subtle lacquer gloss variance per plank (0.24..0.44 roughness)
    const rough = 76 + ((i * 29) % 36);
    rg.fillStyle = `rgb(${rough}, ${rough}, ${rough})`;
    rg.fillRect(i * pw + 1, 0, pw - 2, 1024);

    // Fine honey-maple wood grain fibers
    g.strokeStyle = 'rgba(42, 20, 8, 0.22)';
    g.lineWidth = 1.2;
    for (let s = 0; s < 8; s++) {
      g.beginPath();
      const x = i * pw + 4 + ((s * 9 + i * 5) % Math.max(4, pw - 8));
      g.moveTo(x, 0);
      g.bezierCurveTo(x + 3, 340, x - 3, 680, x, 1024);
      g.stroke();
    }

    // Occasional plank end-butt joint
    const jointY = ((i * 193) % 760) + 120;
    g.fillStyle = 'rgba(24, 12, 5, 0.55)';
    g.fillRect(i * pw, jointY, pw, 2);

    // Plank seam
    g.fillStyle = 'rgba(22, 10, 4, 0.52)';
    g.fillRect(i * pw, 0, 1.5, 1024);
    rg.fillStyle = '#d8d8d8';
    rg.fillRect(i * pw, 0, 2, 1024);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 4);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(5, 4);

  return { map, roughnessMap };
}

function makeSpotlightBeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, 'rgba(255, 232, 182, 0.36)');
  grad.addColorStop(0.32, 'rgba(255, 224, 166, 0.16)');
  grad.addColorStop(0.75, 'rgba(255, 214, 148, 0.05)');
  grad.addColorStop(1.0, 'rgba(255, 208, 140, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Bake a warm chandelier-lit Orchestra Hall PMREM reflection environment so Steinway lacquer,
 * gleaming brass, copper timpani, satin lapels, and Stradivarius varnish reflect authentic hall
 * lighting at zero per-frame cost!
 */
function buildConcertHallEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x160e08);

  // Warm honey-wood floor bounce below
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.MeshBasicMaterial({ color: 0x3b2312 }),
  );
  floor.rotation.x = -Math.PI * 0.5;
  floor.position.y = -4;
  envScene.add(floor);

  // Soft ivory-amber acoustic shell walls
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(12, 12, 12, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x2d1d12, side: THREE.BackSide }),
  );
  envScene.add(shell);

  // Glowing golden chandeliers overhead & gilded stage spots (key reflection highlights!)
  const bulbGeo = new THREE.SphereGeometry(1.15, 12, 10);
  const goldGlow = new THREE.MeshBasicMaterial({ color: 0xffe4aa });
  const warmAmber = new THREE.MeshBasicMaterial({ color: 0xffc66e });
  const creamPanel = new THREE.MeshBasicMaterial({ color: 0x6e5238 });

  const lights: Array<[number, number, number, number, THREE.MeshBasicMaterial]> = [
    [0, 5.2, 0, 1.3, goldGlow],
    [-4.8, 4.8, 3.2, 0.95, warmAmber],
    [4.8, 4.8, 3.2, 0.95, warmAmber],
    [0, 4.5, -5.8, 1.15, goldGlow],
    [-4.5, 4.5, -4.5, 0.85, warmAmber],
    [4.5, 4.5, -4.5, 0.85, warmAmber],
    [0, 2.2, -9.5, 1.8, creamPanel],
  ];
  for (const [x, y, z, s, mat] of lights) {
    const m = new THREE.Mesh(bulbGeo, mat);
    m.position.set(x, y, z);
    m.scale.setScalar(s);
    envScene.add(m);
  }

  const rt = pmrem.fromScene(envScene, 0.045);
  pmrem.dispose();
  floor.geometry.dispose();
  (floor.material as THREE.Material).dispose();
  shell.geometry.dispose();
  (shell.material as THREE.Material).dispose();
  bulbGeo.dispose();
  goldGlow.dispose();
  warmAmber.dispose();
  creamPanel.dispose();
  return rt.texture;
}

// ── Plajah Character Forge Unique Sculpted Cast (`human.ts` + `arkitShapes.ts`) ─

const LIP_LANDMARKS = new Set([...LM.lipUpperOuter, ...LM.lipLowerOuter, ...LM.lipUpperInner, ...LM.lipLowerInner]);
const BROW_LANDMARKS = new Set([...LM.browL, ...LM.browR]);
const CHEEK_LANDMARKS = new Set([...LM.cheekL, ...LM.cheekR]);
const JAW_LANDMARKS = new Set([...LM.jawL, ...LM.jawR]);
const CHIN_LANDMARKS = new Set(LM.chin);
const NOSE_LANDMARKS = new Set([...LM.nose, ...LM.noseWingL, ...LM.noseWingR]);
const FOREHEAD_LANDMARKS = new Set(LM.forehead);

interface CharacterArchetype {
  id: number;
  anatomy: HumanAnatomy;
  faceGeo: THREE.BufferGeometry;
  headOriginY: number;
  shoulderX: number;
  shoulderY: number;
  upperArmLen: number;
  foreArmLen: number;
  torsoHeight: number;
  torsoTopR: number;
  torsoBotR: number;
  neckY: number;
  eyeLeftLocal: [number, number, number];
  eyeRightLocal: [number, number, number];
  isFemale: boolean;
  heightScale: number;
  irisHex: number;
  hairStyleIdx: number;
  hasGlasses: boolean;
  hasBeard: boolean;
  hasEarrings: boolean;
  mandarinCollar: boolean;
}

interface UniqueCastPool {
  maestro: CharacterArchetype;
  members: CharacterArchetype[];
}

function prng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Sculpt a genuinely unique human face on MediaPipe's 468-vertex canonical face topology using
 * `LM` anatomical landmark groups (distinct jaw width, chin projection, nose bridge & width,
 * cheekbone contour, brow arch, lip fullness & age shading — zero repeating clones!).
 */
function buildSculptedFaceGeometry(anatomy: HumanAnatomy, seed: number): THREE.BufferGeometry {
  const rnd = prng(seed + 7919);
  const jawScaleX = 0.88 + rnd() * 0.25;
  const chinDropY = (rnd() - 0.5) * 0.011;
  const chinProjZ = (rnd() - 0.5) * 0.008;
  const noseLenY = (rnd() - 0.5) * 0.009;
  const noseProjZ = (rnd() - 0.35) * 0.010;
  const noseWidthX = 0.88 + rnd() * 0.28;
  const cheekFullX = 0.92 + rnd() * 0.18;
  const cheekProjZ = (rnd() - 0.4) * 0.007;
  const browLiftY = (rnd() - 0.5) * 0.006;
  const lipFullZ = (rnd() - 0.3) * 0.005;
  const faceWidth = 0.92 + rnd() * 0.16;
  const faceHeight = 0.94 + rnd() * 0.13;
  const browDark = 0.48 + rnd() * 0.22;
  const lipTint = 0.68 + rnd() * 0.16;

  const headOrigin = anatomy.byName.Head.at;
  const pts = anatomy.face;
  const n = pts.length;
  const positions = new Float32Array(n * 3);
  const colors = new Float32Array(n * 3);

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    let lx = (p[0] - headOrigin[0]) * faceWidth;
    let ly = (p[1] - headOrigin[1]) * faceHeight;
    let lz = p[2] - headOrigin[2];

    if (JAW_LANDMARKS.has(i)) lx *= jawScaleX;
    if (CHIN_LANDMARKS.has(i)) { ly += chinDropY; lz += chinProjZ; }
    if (NOSE_LANDMARKS.has(i)) { lx *= noseWidthX; ly += noseLenY; lz += noseProjZ; }
    if (CHEEK_LANDMARKS.has(i)) { lx *= cheekFullX; lz += cheekProjZ; }
    if (BROW_LANDMARKS.has(i)) { ly += browLiftY; }
    if (LIP_LANDMARKS.has(i)) { lz += lipFullZ; }
    if (FOREHEAD_LANDMARKS.has(i)) { ly += browLiftY * 0.4; }

    positions[i * 3] = lx;
    positions[i * 3 + 1] = ly;
    positions[i * 3 + 2] = lz;

    let cr = 1.0;
    let cg = 0.99;
    let cb = 0.98;
    if (LIP_LANDMARKS.has(i)) {
      cr = 0.94;
      cg = lipTint;
      cb = lipTint * 0.96;
    } else if (BROW_LANDMARKS.has(i)) {
      cr = browDark;
      cg = browDark * 0.92;
      cb = browDark * 0.86;
    } else if (CHEEK_LANDMARKS.has(i)) {
      cr = 1.04;
      cg = 0.94;
      cb = 0.92;
    }
    colors[i * 3] = cr;
    colors[i * 3 + 1] = cg;
    colors[i * 3 + 2] = cb;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(CANONICAL_INDICES, 1));
  geo.computeVertexNormals();
  return geo;
}

const IRIS_COLORS = [0x261a13, 0x4b2e19, 0x5c4a26, 0x38526e, 0x2f543d, 0x1b1411, 0x6b4728];

function createUniqueCastPool(count = 24): UniqueCastPool {
  const buildOne = (id: number, isFemale: boolean, isMaestro: boolean): CharacterArchetype => {
    const rnd = prng(id * 97 + 13);
    const height = isMaestro ? 1.82 : isFemale ? (1.60 + rnd() * 0.16) : (1.70 + rnd() * 0.18);
    const build = 0.90 + rnd() * 0.22;
    const weight = 0.14 + rnd() * 0.28;
    const age = isMaestro ? 64 : Math.round(23 + rnd() * 42);
    const tune = {
      height,
      build,
      musculature: 0.38 + rnd() * 0.34,
      weight,
      age,
      sex: isFemale ? 1 : 0,
    };
    const anatomy = buildHumanAnatomy(tune);
    const spine = anatomy.byName.Spine.at;
    const head = anatomy.byName.Head.at;
    const lArm = anatomy.byName.LeftArm.at;
    const lFore = anatomy.byName.LeftForeArm.at;
    const lHand = anatomy.byName.LeftHand.at;
    const lEye = anatomy.byName.LeftEye.at;
    const rEye = anatomy.byName.RightEye.at;

    const upperArmLen = Math.hypot(lFore[0] - lArm[0], lFore[1] - lArm[1], lFore[2] - lArm[2]);
    const foreArmLen = Math.hypot(lHand[0] - lFore[0], lHand[1] - lFore[1], lHand[2] - lFore[2]);
    const torsoHeight = Math.max(0.36, anatomy.byName.Neck.at[1] - spine[1]);

    return {
      id,
      anatomy,
      faceGeo: buildSculptedFaceGeometry(anatomy, id * 31 + (isFemale ? 7 : 19)),
      headOriginY: head[1] - spine[1],
      shoulderX: Math.abs(lArm[0]),
      shoulderY: lArm[1] - spine[1],
      upperArmLen,
      foreArmLen,
      torsoHeight,
      torsoTopR: (isFemale ? 0.142 : 0.172) * (0.94 + weight * 0.24),
      torsoBotR: (isFemale ? 0.116 : 0.136) * (0.94 + weight * 0.28),
      neckY: anatomy.byName.Neck.at[1] - spine[1],
      eyeLeftLocal: [lEye[0] - head[0], lEye[1] - head[1], lEye[2] - head[2] + 0.004],
      eyeRightLocal: [rEye[0] - head[0], rEye[1] - head[1], rEye[2] - head[2] + 0.004],
      isFemale,
      heightScale: height / 1.74,
      irisHex: IRIS_COLORS[id % IRIS_COLORS.length],
      hairStyleIdx: id % 10,
      hasGlasses: !isMaestro && rnd() < 0.24,
      hasBeard: !isFemale && (isMaestro || rnd() < 0.34),
      hasEarrings: isFemale && rnd() < 0.48,
      mandarinCollar: !isFemale && !isMaestro && rnd() < 0.30,
    };
  };

  const maestro = buildOne(999, false, true);
  const members: CharacterArchetype[] = [];
  for (let i = 0; i < count; i++) {
    // Organic ~50/50 orchestra balance with non-alternating shuffled pattern
    const isFemale = ((i * 7 + 3) % 5) < 2 || (i % 3 === 1);
    members.push(buildOne(i + 1, isFemale, false));
  }
  return { maestro, members };
}

// ── Shared Sculpted Geometries & PBR Materials ───────────────────────────────

type MusicianRole =
  | 'violin'
  | 'cello'
  | 'bass'
  | 'flute'
  | 'woodwind'
  | 'horn'
  | 'trumpet'
  | 'trombone'
  | 'tuba'
  | 'piano'
  | 'harp'
  | 'timpani'
  | 'percussion'
  | 'choir'
  | 'conductor';

interface RiggedMusician {
  root: THREE.Group;
  /** Initial fast proxy body (`hips` group); hidden automatically once the real Playkit Character Designer avatar hydrates! */
  proxyBody: THREE.Group;
  seated: boolean;
  /** Hydrated Plajah Character Designer avatar (`playkit/avatar/*` + delighted photo head + FACS FaceDriver + ContractPoser)! */
  playkit?: PlaykitMusicianInstance;
  playkitSlot: number;
  rigId: OpusRigId | 'conductor';
  role: MusicianRole;
  phase: number;
  baseRotY: number;
  // Plajah Character Forge contract joints
  spine: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  leftForeArm: THREE.Group;
  leftFingers: THREE.Group;
  rightArm: THREE.Group;
  rightForeArm: THREE.Group;
  rightFingers: THREE.Group;
  prop?: THREE.Object3D;
  /** Trombone physical outer brass slide group driven by authentic 1st–7th positions! */
  slideProp?: THREE.Object3D;
  // Smoothed live-note state so pitch transitions look fluid & human
  smoothFingerPos: number;
  smoothBowPos: number;
  smoothSlideExt: number;
  smoothLeftPianoX: number;
  smoothRightPianoX: number;
  smoothTimpaniYaw: number;
}

interface SectionCluster {
  rigId: OpusRigId;
  center: THREE.Vector3;
  musicians: RiggedMusician[];
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  standLamps: THREE.MeshBasicMaterial[];
  hitbox: THREE.Mesh;
  levelSmoothed: number;
}

const SKIN_TONES = [
  0xf3d4bc, 0xebc4a6, 0xe2b18d, 0xd49c74, 0xc3885e, 0xad724b,
  0x915b3a, 0x76472d, 0x5c3622, 0xeec9ae, 0xcf9772, 0x855336,
];
const HAIR_TONES = [
  0x14100d, 0x261a13, 0x3e2817, 0x5f3e22, 0x855e38, 0xb28a56,
  0x783820, 0x4a4542, 0xbcb6ac, 0xd8d2c8, 0x1d1612,
];

function sharedMaterials() {
  const tuxWool = new THREE.MeshPhysicalMaterial({
    color: 0x121116,
    roughness: 0.86,
    metalness: 0.02,
    sheen: 0.25,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0x2b2934),
  });
  const tuxSatin = new THREE.MeshPhysicalMaterial({
    color: 0x16151b,
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.24,
    clearcoatRoughness: 0.32,
  });
  const gownVelvet = new THREE.MeshPhysicalMaterial({
    color: 0x131018,
    roughness: 0.78,
    metalness: 0.02,
    sheen: 0.62,
    sheenRoughness: 0.58,
    sheenColor: new THREE.Color(0x3a2b42),
  });
  const choirRobe = new THREE.MeshPhysicalMaterial({
    color: 0x331019,
    roughness: 0.76,
    metalness: 0.03,
    sheen: 0.45,
    sheenColor: new THREE.Color(0x6e2334),
  });
  const shirtWhite = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.62 });
  const violinWood = new THREE.MeshPhysicalMaterial({
    color: 0x933f16,
    roughness: 0.22,
    metalness: 0.04,
    clearcoat: 0.88,
    clearcoatRoughness: 0.14,
  });
  const spruceLight = new THREE.MeshStandardMaterial({ color: 0xd9b382, roughness: 0.48 });
  const ebonyLacquer = new THREE.MeshPhysicalMaterial({
    color: 0x0b0a0d,
    roughness: 0.09,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const ebonyMatte = new THREE.MeshStandardMaterial({ color: 0x141216, roughness: 0.42, metalness: 0.08 });
  const brass = new THREE.MeshPhysicalMaterial({
    color: 0xe6c062,
    roughness: 0.16,
    metalness: 0.94,
    clearcoat: 0.35,
    clearcoatRoughness: 0.15,
  });
  const silver = new THREE.MeshPhysicalMaterial({
    color: 0xe1e6ec,
    roughness: 0.14,
    metalness: 0.95,
    clearcoat: 0.3,
  });
  const copper = new THREE.MeshPhysicalMaterial({
    color: 0xc96b33,
    roughness: 0.20,
    metalness: 0.88,
    clearcoat: 0.25,
  });
  const calfskin = new THREE.MeshStandardMaterial({ color: 0xeadec6, roughness: 0.74 });
  const ivory = new THREE.MeshPhysicalMaterial({
    color: 0xf8f3e8,
    roughness: 0.22,
    clearcoat: 0.45,
    clearcoatRoughness: 0.2,
  });
  const pearl = new THREE.MeshPhysicalMaterial({ color: 0xf9f3e6, roughness: 0.15, clearcoat: 0.9 });
  const standMetal = new THREE.MeshStandardMaterial({ color: 0x1a1715, roughness: 0.50, metalness: 0.55 });
  const woodMaple = new THREE.MeshPhysicalMaterial({
    color: 0x7c4a24,
    roughness: 0.32,
    metalness: 0.05,
    clearcoat: 0.45,
  });
  const sclera = new THREE.MeshPhysicalMaterial({ color: 0xf6f3ee, roughness: 0.12, clearcoat: 0.9 });
  return {
    tuxWool, tuxSatin, gownVelvet, choirRobe, shirtWhite, violinWood, spruceLight,
    ebonyLacquer, ebonyMatte, brass, silver, copper, calfskin, ivory, pearl,
    standMetal, woodMaple, sclera,
  };
}

type MatPack = ReturnType<typeof sharedMaterials>;

/** Build an articulated 5-finger sculpted hand (palm + curling finger cluster + thumb). */
function buildSculptedHand(skinMat: THREE.Material, side: -1 | 1): { hand: THREE.Group; fingers: THREE.Group } {
  const hand = new THREE.Group();
  hand.name = side < 0 ? 'RightHand' : 'LeftHand';
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.068, 0.022), skinMat);
  palm.position.set(0, -0.032, 0);
  hand.add(palm);

  const fingers = new THREE.Group();
  fingers.position.set(0, -0.064, 0);
  const fingerOffsets = [-0.021, -0.007, 0.007, 0.021];
  const fingerLens = [0.048, 0.056, 0.052, 0.041];
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0058, fingerLens[i] * 0.62, 3, 5), skinMat);
    f.position.set(fingerOffsets[i], -fingerLens[i] * 0.45, 0.006);
    f.rotation.x = -0.22;
    fingers.add(f);
  }
  hand.add(fingers);

  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0068, 0.028, 3, 5), skinMat);
  thumb.position.set(side * -0.032, -0.038, 0.016);
  thumb.rotation.set(-0.35, 0, side * 0.55);
  hand.add(thumb);

  return { hand, fingers };
}

/** Build 10 distinct realistic concert hairstyles sculpted around the Character Forge cranium! */
function buildHairStyle(hairMat: THREE.Material, isFemale: boolean, isMaestro: boolean, styleIdx: number): THREE.Group {
  const g = new THREE.Group();
  if (isMaestro) {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.104, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
    crown.scale.set(1.04, 1.06, 1.10);
    crown.position.set(0, 0.048, -0.014);
    const backSweep = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.085, 5, 8), hairMat);
    backSweep.position.set(0, -0.012, -0.064);
    backSweep.rotation.x = 0.25;
    g.add(crown, backSweep);
    for (const s of [-1, 1]) {
      const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.044, 8, 7), hairMat);
      tuft.scale.set(0.75, 1.15, 1.25);
      tuft.position.set(s * 0.088, 0.02, -0.025);
      g.add(tuft);
    }
    return g;
  }

  const s = styleIdx % 5;
  if (isFemale) {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.098, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    crown.scale.set(1.02, 1.04, 1.08);
    crown.position.set(0, 0.045, -0.014);
    g.add(crown);

    if (s === 0) {
      // 1. Sleek low concert chignon bun
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), hairMat);
      bun.position.set(0, 0.015, -0.108);
      g.add(bun);
    } else if (s === 1) {
      // 2. Shoulder-swept concert waves
      for (const side of [-1, 1]) {
        const wave = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.145, 5, 8), hairMat);
        wave.position.set(side * 0.076, -0.052, -0.046);
        wave.rotation.z = side * 0.14;
        g.add(wave);
      }
      const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.135, 5, 8), hairMat);
      back.position.set(0, -0.055, -0.072);
      g.add(back);
    } else if (s === 2) {
      // 3. Sculpted French twist / high topknot
      const topBun = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), hairMat);
      topBun.scale.set(1.05, 0.92, 1.0);
      topBun.position.set(0, 0.135, -0.045);
      g.add(topBun);
    } else if (s === 3) {
      // 4. Natural textured curly halo / afro
      const halo = new THREE.Mesh(new THREE.DodecahedronGeometry(0.128, 1), hairMat);
      halo.scale.set(1.08, 1.04, 1.06);
      halo.position.set(0, 0.068, -0.025);
      g.add(halo);
    } else {
      // 5. Tailored chin-length concert bob with side bangs
      for (const side of [-1, 1]) {
        const bob = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.085, 5, 8), hairMat);
        bob.position.set(side * 0.082, -0.012, -0.028);
        g.add(bob);
      }
      const bang = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.032, 0.045), hairMat);
      bang.position.set(0.018, 0.088, 0.058);
      bang.rotation.z = -0.18;
      g.add(bang);
    }
  } else {
    if (s === 4) {
      // 6. Distinguished close-shaved / receding silver temples
      const backRim = new THREE.Mesh(new THREE.TorusGeometry(0.084, 0.022, 7, 16, Math.PI * 1.2), hairMat);
      backRim.rotation.x = Math.PI * 0.5;
      backRim.rotation.z = Math.PI * 0.9;
      backRim.position.set(0, 0.025, -0.015);
      g.add(backRim);
      return g;
    }
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.097, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    crown.scale.set(1.02, s === 2 ? 1.12 : 1.03, 1.07);
    crown.position.set(0, 0.045, -0.014);
    g.add(crown);
    if (s === 0) {
      // 7. Classic side-part concert cut
      const wave = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.085, 4, 8), hairMat);
      wave.rotation.z = Math.PI * 0.44;
      wave.position.set(0.01, 0.112, 0.018);
      g.add(wave);
    } else if (s === 1) {
      // 8. Curly textured short fade
      const topCurl = new THREE.Mesh(new THREE.DodecahedronGeometry(0.092, 1), hairMat);
      topCurl.scale.set(1.02, 0.72, 1.05);
      topCurl.position.set(0, 0.095, -0.01);
      g.add(topCurl);
    } else if (s === 2) {
      // 9. Swept-back romantic virtuoso locks
      const sweep = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.085, 5, 8), hairMat);
      sweep.position.set(0, 0.0, -0.068);
      sweep.rotation.x = 0.22;
      g.add(sweep);
    } else {
      // 10. Neat cropped modern cut
      const backCap = new THREE.Mesh(new THREE.SphereGeometry(0.094, 10, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.45), hairMat);
      backCap.position.set(0, 0.032, -0.025);
      g.add(backCap);
    }
  }
  return g;
}

function buildMusicianRig(
  rigId: OpusRigId | 'conductor',
  role: MusicianRole,
  mats: MatPack,
  castPool: UniqueCastPool,
  instrGeos: SharedInstrumentGeos,
  seed: number,
  seated: boolean,
): RiggedMusician {
  const root = new THREE.Group();
  root.name = `musician_${rigId}_${seed}`;

  const isMaestro = role === 'conductor';
  const arch = isMaestro
    ? castPool.maestro
    : castPool.members[seed % castPool.members.length];
  const isFemale = arch.isFemale;

  const skinColor = SKIN_TONES[(seed * 5 + arch.id * 3) % SKIN_TONES.length];
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: skinColor,
    roughness: 0.52,
    metalness: 0.0,
    sheen: 0.24,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xffd2b4),
    clearcoat: 0.06,
  });
  const faceMat = new THREE.MeshPhysicalMaterial({
    color: skinColor,
    vertexColors: true,
    roughness: 0.50,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.70,
    sheenColor: new THREE.Color(0xffd2b4),
    clearcoat: 0.06,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: isMaestro ? 0xd8d3ca : HAIR_TONES[(seed * 7 + arch.id * 2) % HAIR_TONES.length],
    roughness: 0.72,
    metalness: 0.06,
  });
  const irisMat = new THREE.MeshStandardMaterial({ color: arch.irisHex, roughness: 0.18 });

  const attire = role === 'choir'
    ? mats.choirRobe
    : isFemale ? mats.gownVelvet : mats.tuxWool;

  // Concert chair when seated
  if (seated) {
    const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.045, 0.42), mats.ebonyMatte);
    chairSeat.position.set(0, 0.46, -0.02);
    chairSeat.castShadow = true;
    root.add(chairSeat);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.42, 0.038), mats.ebonyMatte);
    chairBack.position.set(0, 0.68, -0.21);
    root.add(chairBack);
    for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.16], [0.18, 0.16]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.46, 6), mats.standMetal);
      leg.position.set(lx, 0.23, lz);
      root.add(leg);
    }
  }

  // Hips root (Plajah Character Forge contract skeleton with unique real-world height!)
  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.set(0, seated ? 0.50 : 0.94 * arch.heightScale, 0);
  root.add(hips);

  // Legs or flowing concert gown skirt
  if (isFemale && role !== 'choir') {
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, seated ? 0.24 : 0.28, seated ? 0.50 : 0.90 * arch.heightScale, 12),
      attire,
    );
    skirt.position.set(0, seated ? -0.22 : -0.45 * arch.heightScale, seated ? 0.16 : 0);
    skirt.scale.set(1.02, 1, seated ? 1.18 : 0.88);
    skirt.castShadow = true;
    hips.add(skirt);
  } else {
    for (const side of [-1, 1]) {
      const upLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.058, 0.42, 8), attire);
      const lowLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.040, 0.44, 8), attire);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.052, 0.19), mats.ebonyLacquer);
      if (seated) {
        upLeg.rotation.x = Math.PI * 0.48;
        upLeg.position.set(side * 0.11, 0.0, 0.20);
        lowLeg.position.set(side * 0.12, -0.24, 0.39);
        shoe.position.set(side * 0.12, -0.46, 0.44);
      } else {
        upLeg.position.set(side * 0.10, -0.22 * arch.heightScale, 0);
        lowLeg.position.set(side * 0.10, -0.66 * arch.heightScale, 0);
        shoe.position.set(side * 0.10, -0.90 * arch.heightScale, 0.04);
      }
      hips.add(upLeg, lowLeg, shoe);
    }
  }

  // Spine -> Sculpted Torso -> Tailored Formal Attire -> Neck -> Unique Character Forge Head
  const spine = new THREE.Group();
  spine.name = 'Spine';
  spine.position.set(0, 0.05, 0);
  hips.add(spine);

  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(arch.torsoTopR, arch.torsoBotR, arch.torsoHeight, 12),
    attire,
  );
  torso.position.set(0, arch.torsoHeight * 0.52, 0);
  torso.scale.set(1.12, 1, 0.72);
  torso.castShadow = true;
  spine.add(torso);

  if (isFemale && role !== 'choir') {
    const decollete = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.072, 0.075, 10), skinMat);
    decollete.position.set(0, arch.torsoHeight * 0.94, 0.042);
    decollete.scale.set(1.05, 1, 0.72);
    spine.add(decollete);
    const necklace = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.0045, 6, 16, Math.PI * 1.15), mats.pearl);
    necklace.rotation.x = Math.PI * 0.42;
    necklace.rotation.z = -Math.PI * 0.075;
    necklace.position.set(0, arch.torsoHeight * 0.98, 0.032);
    spine.add(necklace);
  } else if (!arch.mandarinCollar) {
    // Classic concert tuxedo: crisp white shirtfront + satin shawl lapels + black silk bow tie!
    const shirt = new THREE.Mesh(new THREE.ConeGeometry(0.082, 0.25, 4), mats.shirtWhite);
    shirt.rotation.x = Math.PI;
    shirt.position.set(0, arch.torsoHeight * 0.78, 0.108);
    shirt.scale.set(1.0, 1.0, 0.32);
    spine.add(shirt);
    for (const s of [-1, 1]) {
      const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.25, 0.018), mats.tuxSatin);
      lapel.position.set(s * 0.056, arch.torsoHeight * 0.78, 0.112);
      lapel.rotation.z = s * -0.26;
      spine.add(lapel);
    }
    const bowTie = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.024, 0.018), mats.tuxSatin);
    bowTie.position.set(0, arch.torsoHeight * 0.97, 0.104);
    spine.add(bowTie);
  } else {
    // Modern symphony black mandarin collar jacket
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.042, 12, 1, true), mats.tuxSatin);
    collar.position.set(0, arch.torsoHeight * 1.01, 0.008);
    spine.add(collar);
  }

  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(isFemale ? 0.056 : 0.066, arch.shoulderX * 1.55, 5, 10), attire);
  shoulders.rotation.z = Math.PI * 0.5;
  shoulders.position.set(0, arch.shoulderY, -0.008);
  spine.add(shoulders);

  // Unique sculpted Head pivot aligned to Character Forge `J.Head`!
  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, arch.headOriginY, 0.004);
  spine.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(isFemale ? 0.038 : 0.045, isFemale ? 0.044 : 0.053, 0.11, 10), skinMat);
  neck.position.set(0, -0.075, -0.008);
  head.add(neck);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 10), skinMat);
  cranium.scale.set(0.92, 1.06, 1.02);
  cranium.position.set(0, 0.028, -0.016);
  cranium.castShadow = true;
  head.add(cranium);

  // Unique sculpted 468-vertex MediaPipe Face Mesh (`LM` jaw/chin/nose/cheek/brow/lip variations!)
  const canonicalFace = new THREE.Mesh(arch.faceGeo, faceMat);
  head.add(canonicalFace);

  // Individual seated eyes with unique iris colors!
  for (const eyePos of [arch.eyeLeftLocal, arch.eyeRightLocal]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 8, 7), mats.sclera);
    eye.position.set(eyePos[0], eyePos[1], eyePos[2]);
    const irisMesh = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 7, 6), irisMat);
    irisMesh.position.set(0, 0, 0.0075);
    eye.add(irisMesh);
    head.add(eye);
  }

  // Unique concert hairstyle (10 distinct styles!)
  head.add(buildHairStyle(hairMat, isFemale, isMaestro, arch.hairStyleIdx));

  // Individual Character Accessories: Thin Wire Reading Spectacles, Beards & Pearl Drop Earrings!
  if (arch.hasGlasses) {
    const frameMat = (seed % 2 === 0) ? mats.brass : mats.ebonyMatte;
    const eyeY = (arch.eyeLeftLocal[1] + arch.eyeRightLocal[1]) * 0.5;
    const eyeZ = Math.max(arch.eyeLeftLocal[2], arch.eyeRightLocal[2]) + 0.022;
    for (const ex of [arch.eyeLeftLocal[0], arch.eyeRightLocal[0]]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.020, 0.0022, 6, 16), frameMat);
      rim.position.set(ex, eyeY, eyeZ);
      head.add(rim);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.003, 0.003), frameMat);
    bridge.position.set(0, eyeY + 0.003, eyeZ);
    head.add(bridge);
  }
  if (arch.hasBeard) {
    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.5), hairMat);
    beard.scale.set(1.12, 0.92, 0.85);
    beard.position.set(0, -0.028, 0.044);
    const mustache = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.036, 4, 6), hairMat);
    mustache.rotation.z = Math.PI * 0.5;
    mustache.position.set(0, -0.018, 0.092);
    head.add(beard, mustache);
  }
  if (arch.hasEarrings) {
    for (const side of [-1, 1]) {
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 6, 6), mats.pearl);
      drop.position.set(side * 0.088, -0.015, 0.002);
      head.add(drop);
    }
  }

  // Articulated Character Forge Arms (`LeftArm -> LeftForeArm -> 5-finger LeftHand`)
  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'LeftArm' : 'RightArm';
    arm.position.set(side * (arch.shoulderX + 0.018), arch.shoulderY, 0.005);
    const upperR = isFemale ? 0.036 : 0.043;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(upperR, upperR * 0.85, arch.upperArmLen, 8), attire);
    upper.position.set(0, -arch.upperArmLen * 0.5, 0);
    upper.castShadow = true;
    arm.add(upper);

    const fore = new THREE.Group();
    fore.name = side < 0 ? 'LeftForeArm' : 'RightForeArm';
    fore.position.set(0, -arch.upperArmLen, 0);
    const lowerMat = isFemale && role !== 'choir' ? skinMat : attire;
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(upperR * 0.82, upperR * 0.64, arch.foreArmLen, 8), lowerMat);
    lower.position.set(0, -arch.foreArmLen * 0.5, 0);
    fore.add(lower);

    if (!isFemale && role !== 'choir') {
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(upperR * 0.68, upperR * 0.66, 0.022, 8), mats.shirtWhite);
      cuff.position.set(0, -arch.foreArmLen + 0.008, 0);
      fore.add(cuff);
    }

    const { hand, fingers } = buildSculptedHand(skinMat, side);
    hand.position.set(0, -arch.foreArmLen, 0);
    fore.add(hand);

    arm.add(fore);
    spine.add(arm);
    return { arm, fore, fingers };
  };

  const L = makeArm(-1);
  const R = makeArm(1);

  // Attach Museum-Grade Pure-Code 3D Orchestral Instruments (`instrumentModels3D.ts`)!
  let prop: THREE.Object3D | undefined;
  let slideProp: THREE.Object3D | undefined;

  if (role === 'violin') {
    const vln = buildDetailedViolin(mats, instrGeos, rigId === 'viola');
    vln.position.set(-0.14, arch.shoulderY + 0.06, 0.26);
    vln.rotation.set(-0.14, 0.36, 0.24);
    spine.add(vln);
    const bowGroup = buildDetailedBow(mats, 0.68);
    bowGroup.position.set(-0.25, -arch.foreArmLen - 0.01, 0.04);
    R.fore.add(bowGroup);
    prop = bowGroup;
  } else if (role === 'cello' || role === 'bass') {
    const isBass = role === 'bass';
    const cel = buildDetailedCelloOrBass(mats, instrGeos, isBass);
    cel.position.set(-0.04, isBass ? -0.10 : 0.08, isBass ? 0.35 : 0.33);
    cel.rotation.set(-0.22, 0.08, 0.08);
    spine.add(cel);
    const bowGroup = buildDetailedBow(mats, 0.66);
    bowGroup.position.set(-0.26, -arch.foreArmLen - 0.01, 0.05);
    R.fore.add(bowGroup);
    prop = bowGroup;
  } else if (role === 'flute') {
    const fl = buildDetailedFlute(mats);
    fl.position.set(0.22, arch.headOriginY - 0.02, 0.16);
    spine.add(fl);
    prop = fl;
  } else if (role === 'woodwind') {
    const isBassoon = rigId === 'bassoon' || rigId === 'contrabassoon';
    const ww = buildDetailedWoodwind(mats, isBassoon);
    ww.rotation.x = isBassoon ? Math.PI * 0.12 : Math.PI * 0.24;
    ww.position.set(isBassoon ? 0.10 : 0, arch.shoulderY - (isBassoon ? 0.16 : 0.05), 0.28);
    spine.add(ww);
    prop = ww;
  } else if (role === 'horn') {
    const hn = buildDetailedFrenchHorn(mats, instrGeos);
    hn.position.set(0.04, arch.shoulderY - 0.02, 0.24);
    hn.rotation.y = 0.25;
    spine.add(hn);
    prop = hn;
  } else if (role === 'trumpet') {
    const trp = buildDetailedTrumpet(mats, instrGeos);
    trp.position.set(0.04, arch.headOriginY - 0.03, 0.30);
    spine.add(trp);
    prop = trp;
  } else if (role === 'trombone') {
    const { group: tbn, slideGroup } = buildDetailedTrombone(mats, instrGeos);
    tbn.position.set(0.04, arch.headOriginY - 0.03, 0.28);
    spine.add(tbn);
    prop = tbn;
    slideProp = slideGroup;
  } else if (role === 'tuba') {
    const tb = buildDetailedTuba(mats, instrGeos);
    tb.position.set(-0.04, arch.shoulderY - 0.06, 0.25);
    spine.add(tb);
    prop = tb;
  } else if (role === 'timpani' || role === 'percussion') {
    for (const handFore of [L.fore, R.fore]) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.005, 0.38, 6), mats.woodMaple);
      stick.rotation.x = Math.PI * 0.5;
      stick.position.set(0, -arch.foreArmLen - 0.01, 0.17);
      const felt = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), mats.ivory);
      felt.position.set(0, -arch.foreArmLen - 0.01, 0.36);
      handFore.add(stick, felt);
    }
  } else if (role === 'conductor') {
    const baton = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0055, 0.44, 6), mats.ivory);
    baton.rotation.x = Math.PI * 0.5;
    baton.position.set(0, -arch.foreArmLen - 0.01, 0.22);
    R.fore.add(baton);
    prop = baton;
  } else if (role === 'choir') {
    const folder = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.30, 0.024), mats.ebonyMatte);
    folder.position.set(0, arch.shoulderY - 0.08, 0.30);
    folder.rotation.x = -0.35;
    spine.add(folder);
    prop = folder;
  }

  return {
    root,
    proxyBody: hips,
    seated,
    playkitSlot: -1,
    rigId,
    role,
    phase: (seed * 1.6180339) % (Math.PI * 2),
    baseRotY: 0,
    spine,
    head,
    leftArm: L.arm,
    leftForeArm: L.fore,
    leftFingers: L.fingers,
    rightArm: R.arm,
    rightForeArm: R.fore,
    rightFingers: R.fingers,
    prop,
    slideProp,
    smoothFingerPos: 0.35,
    smoothBowPos: 0,
    smoothSlideExt: 0.15,
    smoothLeftPianoX: -0.22,
    smoothRightPianoX: 0.22,
    smoothTimpaniYaw: 0,
  };
}

/** Build an illuminated orchestral music stand displaying REAL LIVE ENGRAVED SHEET MUSIC! */
function buildMusicStand(
  mats: MatPack,
  sheetTex: THREE.CanvasTexture,
  isConductor = false,
): { group: THREE.Group; lampMat: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.98, 6), mats.standMetal);
  pole.position.set(0, 0.49, 0);
  const w = isConductor ? 0.56 : 0.46;
  const h = isConductor ? 0.36 : 0.30;
  const desk = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.018), mats.standMetal);
  desk.position.set(0, 1.02, 0);
  desk.rotation.x = -0.45;
  const lip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.014, 0.048), mats.standMetal);
  lip.position.set(0, 0.90, 0.068);
  lip.rotation.x = -0.45;

  // Real open double-page engraved sheet music folio!
  const pageMat = new THREE.MeshStandardMaterial({
    map: sheetTex,
    roughness: 0.80,
    metalness: 0.0,
  });
  const page = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.04, h - 0.03), pageMat);
  page.position.set(0, 1.032, 0.016);
  page.rotation.x = -0.45;

  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd78c });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.03), lampMat);
  lamp.position.set(0, 1.18, 0.065);
  group.add(pole, desk, lip, page, lamp);
  return { group, lampMat };
}

// ── Main 3D Orchestra Hall Stage Controller ────────────────────────

export interface OrchestraHallUpdateInput {
  timeSec: number;
  bpm: number;
  chairLevels: Partial<Record<OpusRigId, number>>;
  activeRigs: readonly OpusRigId[];
  workRigs: readonly OpusRigId[];
  dynamicEnergy: number;
  playing: boolean;
  applauding?: boolean;
  /** Current musical era for synchronized concert stage + Plajah Smart Home lighting! */
  era?: OpusEra;
  /** Exact live sounding MIDI notes per chair from `sampleLiveNotesAt`! */
  liveNotes?: LiveNotesByRig;
  /** Optional current score so all 3D music stands, conductor podium & piano rack engrave real live sheet music! */
  score?: OpusScore;
}

export interface OrchestraHallStageCallbacks {
  onChairClick?: (rigId: OpusRigId) => void;
  onDirectorChange?: (state: DirectedCameraState) => void;
  onLightingCue?: (cue: ConcertLightingCue, hallId: ConcertHallId, focusRig: OpusRigId | null) => void;
}

/** Smooth broadcast cadence per governor level (30 fps = exact 2:1 on 60 Hz, 4:1 on 120 Hz; never drops to 12 fps). */
const OPUS_CADENCE_FPS = [30, 30, 30, 24, 18] as const;
const FILM_FRAME_MS = 1000 / OPUS_CADENCE_FPS[0];

function detectOpusGpuTier(renderer: THREE.WebGLRenderer): 'low' | 'mid' | 'high' {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase();
    if (/swiftshader|llvmpipe|software|basic render/.test(name)) return 'low';
    if (/nvidia|geforce|rtx|radeon rx|radeon pro|quadro rtx/.test(name)) return 'high';
    return 'mid';
  } catch {
    return 'mid';
  }
}

export class OrchestraHallStage3D {
  readonly container: HTMLElement;
  readonly director = new ConcertCameraDirector();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly mats: MatPack;
  private readonly envMap: THREE.Texture;
  private readonly woodTex: THREE.CanvasTexture;
  private readonly woodRough: THREE.CanvasTexture;

  // Live Engraved Sheet Music Folios (`conductor`, `violin`, `lowStrings`, `winds`, `brass`, `piano`)
  private readonly sheetCanvases: Record<SheetPartGroup, HTMLCanvasElement>;
  private readonly sheetTextures: Record<SheetPartGroup, THREE.CanvasTexture>;
  private lastSheetRenderKey = '';
  private pendingSheetJob: { parts: SheetPartGroup[]; score: OpusScore; movement: ReturnType<typeof activeMovementAndSection>['movement']; timeSec: number } | null = null;
  private gpuTier: 'low' | 'mid' | 'high' = 'mid';

  // Dynamic Plajah Lighting Director rig (`lightShowEngine.ts` CueList -> 5 stage zones + Smart Home!)
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly frontFaceKey: THREE.DirectionalLight;
  private readonly followSpot: THREE.SpotLight;
  private readonly followTarget: THREE.Object3D;
  private readonly spotBeamMesh: THREE.Mesh;
  private readonly spotBeamMat: THREE.MeshBasicMaterial;
  private readonly stageFill: THREE.PointLight;
  private readonly stageWashLeft: THREE.PointLight;
  private readonly stageWashRight: THREE.PointLight;
  private readonly backRimLight: THREE.DirectionalLight;
  private composer: EffectComposer | null = null;
  private bokehPass: SceneDepthBokehPass | null = null;
  /** Orchestra, instruments, stands, piano (built once; hydrated avatars join incrementally). */
  private readonly batcher: StageMeshBatcher;
  /** The venue architecture (rebuilt when the hall changes). */
  private readonly venueBatcher: StageMeshBatcher;
  private stageBatchesBuilt = false;
  private venueBatchesDirty = true;
  private readonly pendingBatchRoots: THREE.Object3D[] = [];
  private dofEnabled = true;
  private readonly focusWorldVec = new THREE.Vector3();
  private activeLightShow: LightShow | null = null;
  private activeLightShowKey = '';
  private activeHallId: ConcertHallId;
  private activeVenue: BuiltVenueArchitecture | null = null;
  private readonly tmpColorA = new THREE.Color();
  private readonly tmpColorB = new THREE.Color();
  private readonly tmpColorC = new THREE.Color();
  private readonly tmpColorD = new THREE.Color();

  // Projected Artwork Wall behind the orchestra (with smooth 1.4 s crossfade buffers!)
  private readonly artCanvas: HTMLCanvasElement;
  private readonly artCtx: CanvasRenderingContext2D;
  private readonly artPrevCanvas: HTMLCanvasElement;
  private readonly artPrevCtx: CanvasRenderingContext2D;
  private readonly artNextCanvas: HTMLCanvasElement;
  private readonly artNextCtx: CanvasRenderingContext2D;
  private artFadeAlpha = 1;
  private artHasInitial = false;
  private readonly artTexture: THREE.CanvasTexture;
  private readonly artWallLight: THREE.PointLight;

  // Rigged Playkit Character Designer musicians, conductor, 88-key Steinway & instanced audience
  private readonly instrGeos: SharedInstrumentGeos;
  private readonly clusters = new Map<OpusRigId, SectionCluster>();
  private readonly hitboxes: THREE.Mesh[] = [];
  private readonly conductor: RiggedMusician;
  private readonly concertGrandGroup: THREE.Group;
  private readonly pianoKeyPivots: Map<number, THREE.Group>;
  private readonly pianoDamperPedal: THREE.Mesh;
  private readonly choirGroup: THREE.Group;
  private frameCounter = 0;

  // Instanced seated audience (torso + heads + hair + clapping arms)
  private audienceLeftArmMesh!: THREE.InstancedMesh;
  private audienceRightArmMesh!: THREE.InstancedMesh;
  private audienceHeadMesh!: THREE.InstancedMesh;
  private audienceHairMesh!: THREE.InstancedMesh;
  private audienceSeeds: Array<{ x: number; y: number; z: number; rotY: number; phase: number }> = [];

  // Raycasting & lifecycle
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly cb: OrchestraHallStageCallbacks;
  private readonly resizeObserver: ResizeObserver;
  private rafId = 0;
  private disposed = false;
  private lastDirected: DirectedCameraState | null = null;
  private latestInput: OrchestraHallUpdateInput = {
    timeSec: 0,
    bpm: 96,
    chairLevels: {},
    activeRigs: [],
    workRigs: ['violin1', 'violin2', 'viola', 'cello', 'contrabass', 'frenchHorn', 'flute', 'oboe', 'clarinet', 'bassoon', 'concertGrand'],
    dynamicEnergy: 0.2,
    playing: false,
    applauding: false,
  };
  private animClock = 0;
  private lastPerfMs = 0;
  /**
   * Frame-budget governor. The sound is rendered in a worker but scheduled from this thread, so
   * a stage that takes seconds per frame (soft shadows of every player + DoF on an integrated
   * GPU measured 4-5 s main-thread stalls) drains the audio buffer and the concert gaps. When
   * frames run long the stage sheds cost in steps: DoF, live shadows, resolution, frame rate.
   */
  private perfLevel = 0;
  private frameEmaMs = 16;
  private perfLevelChangedMs = 0;
  private frameNo = 0;
  /** Film cadence: the stage draws 24 frames a second (3:2 pulldown on a 60 Hz screen). */
  private nextFrameAt = 0;
  private costEmaMs = 0;
  private basePixelRatio = 1;
  private readonly beamStart = new THREE.Vector3(0, 10.6, 2.8);
  private readonly beamEnd = new THREE.Vector3(0, 1.4, -4.5);
  private readonly beamMid = new THREE.Vector3();
  private readonly beamDir = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(container: HTMLElement, cb: OrchestraHallStageCallbacks = {}) {
    this.container = container;
    this.cb = cb;
    this.mats = sharedMaterials();

    // 0. Initialize 6 Live Engraved Sheet Music Folio Textures (Conductor, Violin, Low Strings, Winds, Brass, Piano)!
    const parts: SheetPartGroup[] = ['conductor', 'violin', 'lowStrings', 'winds', 'brass', 'piano'];
    const sCanv = {} as Record<SheetPartGroup, HTMLCanvasElement>;
    const sTex = {} as Record<SheetPartGroup, THREE.CanvasTexture>;
    for (const p of parts) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 320;
      const g = c.getContext('2d')!;
      g.fillStyle = '#f6eedb';
      g.fillRect(0, 0, 512, 320);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      sCanv[p] = c;
      sTex[p] = t;
    }
    this.sheetCanvases = sCanv;
    this.sheetTextures = sTex;

    // 1. WebGLRenderer calibrated for dark, moody, high-contrast live concert cinema + auto-focus DoF!
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.gpuTier = detectOpusGpuTier(this.renderer);
    const dpr = window.devicePixelRatio || 1;
    this.basePixelRatio = this.gpuTier === 'high' ? Math.min(dpr, 1.5) : this.gpuTier === 'mid' ? Math.min(dpr, 1.0) : Math.min(dpr, 0.85);
    this.renderer.setPixelRatio(this.basePixelRatio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = this.gpuTier !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.cursor = 'pointer';
    container.appendChild(this.renderer.domElement);
    this.installRenderStats();

    // 2. Scene, Warm Concert Hall PMREM Reflections & Calibrated Camera
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060403);
    this.scene.fog = new THREE.FogExp2(0x070504, 0.0185);
    this.envMap = buildConcertHallEnvMap(this.renderer);
    this.scene.environment = this.envMap;

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.15, 95);

    // 2b. Cinematic Camera Depth of Field (`EffectComposer` -> `RenderPass` -> `SceneDepthBokehPass` -> `OutputPass`)
    // Only allocate the full-res HalfFloat + DepthTexture bokeh composer on discrete GPUs; integrated
    // and mobile GPUs render straight to screen for fast startup and stutter-free visuals.
    this.dofEnabled = this.gpuTier === 'high';
    if (this.dofEnabled) {
      try {
        const w0 = Math.max(2, container.clientWidth || 1280);
        const h0 = Math.max(2, container.clientHeight || 720);
        const pr0 = this.renderer.getPixelRatio();
        const comp = new EffectComposer(this.renderer, makeDepthComposerTarget(Math.round(w0 * pr0), Math.round(h0 * pr0)));
        comp.setSize(w0, h0);
        comp.addPass(new RenderPass(this.scene, this.camera));
        const bokeh = new SceneDepthBokehPass(this.camera, {
          focus: 3.2,
          aperture: 0.00035,
          maxblur: 0.0085,
        });
        comp.addPass(bokeh);
        comp.addPass(new OutputPass());
        this.composer = comp;
        this.bokehPass = bokeh;
      } catch (err) {
        console.warn('[opus-stage] Depth of Field BokehPass unavailable — falling back to direct render:', err);
        this.composer = null;
        this.bokehPass = null;
      }
    }

    // 3. Dramatic Theatrical Concert Lighting Rig + Visible Volumetric Follow-Spot Beam
    this.hemiLight = new THREE.HemisphereLight(0xffddb0, 0x120a07, 0.36);
    this.scene.add(this.hemiLight);

    this.stageFill = new THREE.PointLight(0xffcf8a, 14, 24, 1.55);
    this.stageFill.position.set(0, 7.4, -4.4);
    this.scene.add(this.stageFill);

    this.frontFaceKey = new THREE.DirectionalLight(0xffdcb0, 0.42);
    this.frontFaceKey.position.set(2.2, 6.0, 8.2);
    this.scene.add(this.frontFaceKey);

    this.followTarget = new THREE.Object3D();
    this.followTarget.position.set(0, 1.4, -4.5);
    this.scene.add(this.followTarget);

    this.followSpot = new THREE.SpotLight(0xffe6b2, 125, 34, Math.PI * 0.18, 0.58, 1.15);
    this.followSpot.position.copy(this.beamStart);
    this.followSpot.target = this.followTarget;
    this.followSpot.castShadow = true;
    this.followSpot.shadow.mapSize.set(1024, 1024);
    this.followSpot.shadow.bias = -0.0005;
    this.scene.add(this.followSpot);

    this.spotBeamMat = new THREE.MeshBasicMaterial({
      map: makeSpotlightBeamTexture(),
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.spotBeamMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 2.35, 1.0, 20, 1, true), this.spotBeamMat);
    this.scene.add(this.spotBeamMesh);

    this.backRimLight = new THREE.DirectionalLight(0xffc978, 1.45);
    this.backRimLight.position.set(0, 8.2, -13.5);
    this.scene.add(this.backRimLight);

    // Dual-zone saturated theatrical stage uplights driven live by Plajah's Lighting Director (`stage-wash-l` / `stage-wash-r`)!
    this.stageWashLeft = new THREE.PointLight(0x4b74e0, 56, 32, 1.25);
    this.stageWashLeft.position.set(-7.6, 5.2, -5.6);
    this.scene.add(this.stageWashLeft);

    this.stageWashRight = new THREE.PointLight(0xee8a3c, 56, 32, 1.25);
    this.stageWashRight.position.set(7.6, 5.2, -5.6);
    this.scene.add(this.stageWashRight);

    // 4. Projected Classical Artwork CanvasTexture behind the orchestra (with 1.4 s crossfade dissolve)
    this.artCanvas = document.createElement('canvas');
    this.artCanvas.width = 1024;
    this.artCanvas.height = 576;
    this.artCtx = this.artCanvas.getContext('2d')!;
    this.artPrevCanvas = document.createElement('canvas');
    this.artPrevCanvas.width = 1024;
    this.artPrevCanvas.height = 576;
    this.artPrevCtx = this.artPrevCanvas.getContext('2d')!;
    this.artNextCanvas = document.createElement('canvas');
    this.artNextCanvas.width = 1024;
    this.artNextCanvas.height = 576;
    this.artNextCtx = this.artNextCanvas.getContext('2d')!;
    for (const c of [this.artCtx, this.artPrevCtx, this.artNextCtx]) {
      c.fillStyle = '#18110c';
      c.fillRect(0, 0, 1024, 576);
    }
    this.artTexture = new THREE.CanvasTexture(this.artCanvas);
    this.artTexture.colorSpace = THREE.SRGBColorSpace;
    this.artWallLight = new THREE.PointLight(0xffd699, 12, 16, 1.5);

    // 5. Build Shared Honey-Maple Wood PBR Textures + Initial Hourly Concert Hall / Outdoor Amphitheater!
    const woodPair = makeWoodFloorTextures();
    this.woodTex = woodPair.map;
    this.woodRough = woodPair.roughnessMap;
    this.artWallLight.position.set(0, 6.85, -9.9);
    this.scene.add(this.artWallLight);

    this.activeHallId = concertHallForTimestamp(Date.now()).hall.id;
    this.setVenueHall(this.activeHallId);

    // 6. Build 88-Key Concert Grand (with live sheet music rack!), 24-Identity Cast Pool, Orchestra & Audience
    const castPool = createUniqueCastPool(24);
    this.instrGeos = createSharedInstrumentGeos();
    const instrGeos = this.instrGeos;

    const builtPiano = buildDetailedConcertGrandPiano(this.mats, this.sheetTextures.piano);
    this.concertGrandGroup = builtPiano.group;
    this.pianoKeyPivots = builtPiano.keyPivots;
    this.pianoDamperPedal = builtPiano.damperPedal;
    const cgPos = chairToStageWorld('concertGrand');
    // Authentic Carnegie Hall concerto placement: downstage-left in the open apron corridor
    // (`rotation.y = 1.26 rad`), cleanly clear of Violin I (`x <= -3.22`), Violin II (`z <= -3.74`),
    // and Conductor (`x = 0, z = -1.02`) so the open treble lid projects straight to the audience
    // and Cam 5 gets a 100% unobstructed tight shot of the Pianist's face, hands & all 88 keys!
    this.concertGrandGroup.position.set(-0.82, cgPos[1], -2.55);
    this.concertGrandGroup.rotation.y = 1.26;
    this.scene.add(this.concertGrandGroup);

    this.choirGroup = new THREE.Group();
    this.scene.add(this.choirGroup);

    this.conductor = this.buildConductorOnPodium(castPool, instrGeos);
    this.buildFullRiggedOrchestra(castPool, instrGeos);
    this.buildInstancedAudience();

    // 6a. Fold every rigid stage mesh into a few BatchedMeshes (see stageBatching.ts). The scene's
    //     world matrices are updated once per frame in `tick` (before syncing the batches), so the
    //     composer's render calls don't each re-walk the graph.
    this.batcher = new StageMeshBatcher(this.scene);
    this.venueBatcher = new StageMeshBatcher(this.scene);
    this.scene.matrixWorldAutoUpdate = false;
    this.renderer.shadowMap.autoUpdate = false;

    // 6b. Progressively hydrate real Plajah Character Designer avatars (`playkit/avatar/*`, delighted
    //     photographic heads, real-size eyes, subsurface skin shader, FACS expressions & IK) into
    //     the hero & section orchestra seats without blocking first-frame startup!
    void this.hydratePlaykitCharacterDesignerCast();

    // 7. Interactive Click-to-Spotlight Raycasting
    this.renderer.domElement.addEventListener('click', this.onCanvasClick);

    // 8. Responsive Sizing + 60 fps Animation Loop
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    this.lastPerfMs = performance.now();
    this.perfLevelChangedMs = this.lastPerfMs;
    this.rafId = requestAnimationFrame(this.tick);
  }

  /** Seamlessly switch among all 12 architectural Concert Halls (6 indoor + 6 outdoor) at 60 fps! */
  setVenueHall(hallId: ConcertHallId): void {
    const hall = CONCERT_HALLS[hallId] ?? CONCERT_HALLS['orchestra-hall-detroit'];
    if (this.activeVenue && this.activeHallId === hall.id) return;
    if (this.activeVenue) {
      // Hand the old hall's meshes back before they are disposed.
      this.venueBatcher?.clear();
      this.scene.remove(this.activeVenue.group);
      this.activeVenue.dispose();
      this.activeVenue = null;
    }
    this.activeHallId = hall.id;
    this.activeVenue = buildVenueArchitecture(hall.id, this.woodTex, this.woodRough, this.artTexture);
    this.scene.add(this.activeVenue.group);
    this.venueBatchesDirty = true;
    this.scene.background = new THREE.Color(hall.bgHex);
    this.scene.fog = new THREE.FogExp2(hall.fogHex, hall.fogDensity);
  }

  getVenueHallId(): ConcertHallId {
    return this.activeHallId;
  }

  /** Engrave live sheet music for the active work & current measure onto all 6 stage part folios (1 per frame to prevent spikes). */
  updateLiveSheetMusic(score: OpusScore, timeSec: number): void {
    const { movement } = activeMovementAndSection(score, timeSec);
    const bpm = Math.max(40, movement?.bpm ?? 96);
    const beatsPerBar = movement?.timeSignature?.[0] ?? 4;
    const measureSec = (60 / bpm) * beatsPerBar;
    const measureIdx = Math.floor(Math.max(0, timeSec) / Math.max(0.5, measureSec));
    const key = `${score.id}:${movement.index}:${measureIdx}`;
    if (key === this.lastSheetRenderKey) return;
    this.lastSheetRenderKey = key;

    this.pendingSheetJob = {
      parts: ['conductor', 'violin', 'lowStrings', 'winds', 'brass', 'piano'],
      score,
      movement,
      timeSec,
    };
  }

  private pumpOneSheetFolio(): void {
    const job = this.pendingSheetJob;
    if (!job || job.parts.length === 0) {
      this.pendingSheetJob = null;
      return;
    }
    const part = job.parts.shift()!;
    renderLiveSheetMusicPage(this.sheetCanvases[part], job.score, job.movement, job.timeSec, part);
    this.sheetTextures[part].needsUpdate = true;
    if (job.parts.length === 0) this.pendingSheetJob = null;
  }

  private buildConductorOnPodium(
    castPool: UniqueCastPool,
    instrGeos: SharedInstrumentGeos,
  ): RiggedMusician {
    const podium = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.32, 1.15), this.mats.woodMaple);
    podium.position.set(0, 0.85 + 0.16, -1.05);
    podium.receiveShadow = true;
    this.scene.add(podium);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.04, 0.04), this.mats.brass);
    rail.position.set(0, 0.85 + 1.08, -0.52);
    this.scene.add(rail);
    const condStand = buildMusicStand(this.mats, this.sheetTextures.conductor, true);
    condStand.group.position.set(0, 0.85 + 0.32, -1.52);
    condStand.group.rotation.y = Math.PI;
    this.scene.add(condStand.group);

    const conductor = buildMusicianRig('conductor', 'conductor', this.mats, castPool, instrGeos, 7, false);
    conductor.root.position.set(0, 0.85 + 0.32, -1.02);
    conductor.root.rotation.y = Math.PI;
    conductor.baseRotY = Math.PI;
    this.scene.add(conductor.root);
    return conductor;
  }

  private buildFullRiggedOrchestra(
    castPool: UniqueCastPool,
    instrGeos: SharedInstrumentGeos,
  ): void {
    const roster: Array<{
      rigId: OpusRigId;
      role: MusicianRole;
      offsets: Array<[number, number]>;
      seated: boolean;
      radius: number;
    }> = [
      // Strings (Front Semi-Circle)
      { rigId: 'violin1', role: 'violin', seated: true, radius: 1.9, offsets: [[-0.9, -0.5], [0.0, -0.6], [0.85, -0.4], [-0.7, 0.45], [0.2, 0.35], [1.0, 0.4]] },
      { rigId: 'violin2', role: 'violin', seated: true, radius: 1.65, offsets: [[-0.7, -0.35], [0.15, -0.45], [0.9, -0.3], [-0.3, 0.45], [0.55, 0.4]] },
      { rigId: 'viola', role: 'violin', seated: true, radius: 1.5, offsets: [[-0.65, -0.3], [0.25, -0.35], [-0.25, 0.45], [0.65, 0.4]] },
      { rigId: 'cello', role: 'cello', seated: true, radius: 1.75, offsets: [[-0.75, -0.45], [0.15, -0.5], [0.85, -0.2], [-0.15, 0.45]] },
      { rigId: 'contrabass', role: 'bass', seated: false, radius: 1.6, offsets: [[-0.7, -0.2], [0.1, -0.1], [0.85, 0.1]] },

      // Concert Grand Soloist & Plucked Harp
      // Pianist seated right in front of the Steinway keybed (`local z = -0.96` relative to piano origin)!
      { rigId: 'concertGrand', role: 'piano', seated: true, radius: 1.85, offsets: [[-0.35, -0.92]] },
      { rigId: 'pedalHarp', role: 'harp', seated: true, radius: 1.1, offsets: [[0, 0]] },

      // Woodwinds Riser
      { rigId: 'flute', role: 'flute', seated: true, radius: 1.0, offsets: [[-0.45, 0], [0.45, 0]] },
      { rigId: 'piccolo', role: 'flute', seated: true, radius: 0.75, offsets: [[0, 0]] },
      { rigId: 'oboe', role: 'woodwind', seated: true, radius: 0.95, offsets: [[-0.38, 0], [0.38, 0]] },
      { rigId: 'englishHorn', role: 'woodwind', seated: true, radius: 0.75, offsets: [[0, 0]] },
      { rigId: 'clarinet', role: 'woodwind', seated: true, radius: 0.95, offsets: [[-0.38, 0], [0.38, 0]] },
      { rigId: 'bassoon', role: 'woodwind', seated: true, radius: 0.95, offsets: [[-0.38, 0], [0.38, 0]] },

      // Brass Riser
      { rigId: 'frenchHorn', role: 'horn', seated: true, radius: 1.5, offsets: [[-1.05, 0], [-0.35, 0], [0.35, 0], [1.05, 0]] },
      { rigId: 'trumpet', role: 'trumpet', seated: true, radius: 1.25, offsets: [[-0.65, 0], [0.0, 0], [0.65, 0]] },
      { rigId: 'trombone', role: 'trombone', seated: true, radius: 1.35, offsets: [[-0.75, 0], [0.0, 0], [0.75, 0]] },
      { rigId: 'tuba', role: 'tuba', seated: true, radius: 0.85, offsets: [[0, 0]] },

      // Percussion Riser
      { rigId: 'timpani', role: 'timpani', seated: false, radius: 1.35, offsets: [[0, 0]] },
      { rigId: 'cymbals', role: 'percussion', seated: false, radius: 0.95, offsets: [[0, 0]] },
      { rigId: 'granCassa', role: 'percussion', seated: false, radius: 0.95, offsets: [[0, 0]] },

      // Elevated Rear SATB Concert Choir Loft
      {
        rigId: 'symphonicChoir',
        role: 'choir',
        seated: false,
        radius: 3.4,
        offsets: Array.from({ length: 16 }, (_, idx) => {
          const row = idx < 8 ? 0 : 1;
          const col = (idx % 8) - 3.5;
          return [col * 1.18, row * -0.78] as [number, number];
        }),
      },
    ];

    let seedCounter = 11;
    for (const item of roster) {
      const [rawCx, cy, rawCz] = chairToStageWorld(item.rigId);
      const cx = item.rigId === 'concertGrand' ? -1.18 : rawCx;
      const cz = item.rigId === 'concertGrand' ? -2.68 : rawCz;
      const center = new THREE.Vector3(cx, cy, cz);
      const parentGroup = item.rigId === 'symphonicChoir' ? this.choirGroup : this.scene;
      const musicians: RiggedMusician[] = [];
      const standLamps: THREE.MeshBasicMaterial[] = [];

      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xf4cf7e,
        transparent: true,
        opacity: 0.04,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const haloMesh = new THREE.Mesh(new THREE.RingGeometry(item.radius * 0.42, item.radius, 32), haloMat);
      haloMesh.rotation.x = -Math.PI * 0.5;
      haloMesh.position.set(cx, cy + 0.015, cz);
      parentGroup.add(haloMesh);

      const hitbox = new THREE.Mesh(
        new THREE.CylinderGeometry(item.radius, item.radius, 1.9, 12),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitbox.position.set(cx, cy + 0.95, cz);
      hitbox.userData.rigId = item.rigId;
      parentGroup.add(hitbox);
      this.hitboxes.push(hitbox);

      if (item.rigId === 'pedalHarp') {
        const harp = buildDetailedConcertHarp(this.mats);
        harp.position.set(cx + 0.12, cy, cz + 0.28);
        harp.rotation.y = 0.45;
        parentGroup.add(harp);
      } else if (item.rigId === 'timpani') {
        const timps = buildDetailedTimpaniSet(this.mats, instrGeos);
        timps.position.set(cx, cy, cz + 0.2);
        parentGroup.add(timps);
      } else if (item.rigId === 'cymbals') {
        const gongFrame = buildTamTamGongFrame(this.mats);
        gongFrame.position.set(cx + 0.82, cy, cz - 0.15);
        gongFrame.rotation.y = -0.25;
        parentGroup.add(gongFrame);
      } else if (item.rigId === 'granCassa') {
        const bassDrum = buildConcertBassDrum(this.mats);
        bassDrum.position.set(cx - 0.45, cy, cz + 0.25);
        parentGroup.add(bassDrum);
      }

      const partGroup = rigToSheetPartGroup(item.rigId);
      const standTex = this.sheetTextures[partGroup];

      for (let i = 0; i < item.offsets.length; i++) {
        const [ox, oz] = item.offsets[i];
        const m = buildMusicianRig(item.rigId, item.role, this.mats, castPool, instrGeos, seedCounter++, item.seated);
        let mx = cx + ox;
        let mz = cz + oz;
        const my = item.rigId === 'symphonicChoir' && i >= 8 ? cy + 0.36 : cy;
        if (item.role === 'piano') {
          // Place concert pianist precisely centered behind the 88-key Steinway keyboard!
          const angle = this.concertGrandGroup.rotation.y;
          const benchDist = 0.92;
          mx = this.concertGrandGroup.position.x - Math.sin(angle) * benchDist;
          mz = this.concertGrandGroup.position.z - Math.cos(angle) * benchDist;
          m.root.position.set(mx, my, mz);
          m.root.rotation.y = angle;
          m.baseRotY = angle;
        } else {
          m.root.position.set(mx, my, mz);
          const rotY = item.role === 'choir' ? 0 : Math.atan2(-mx, -1.0 - mz) * 0.55;
          m.root.rotation.y = rotY;
          m.baseRotY = rotY;
        }
        parentGroup.add(m.root);
        musicians.push(m);

        if (item.role !== 'piano' && item.role !== 'choir' && (i % 2 === 0 || item.offsets.length <= 2)) {
          const st = buildMusicStand(this.mats, standTex, false);
          const fwdX = Math.sin(m.root.rotation.y);
          const fwdZ = Math.cos(m.root.rotation.y);
          st.group.position.set(mx + fwdX * 0.74, my, mz + fwdZ * 0.74);
          st.group.rotation.y = m.root.rotation.y + Math.PI;
          parentGroup.add(st.group);
          standLamps.push(st.lampMat);
        }
      }

      this.clusters.set(item.rigId, {
        rigId: item.rigId,
        center,
        musicians,
        haloMesh,
        haloMat,
        standLamps,
        hitbox,
        levelSmoothed: 0,
      });
    }
  }

  /**
   * Progressively hydrate real Plajah Character Designer avatars (`playkit/avatar/*`, delighted
   * photographic heads, real-size eyes, subsurface skin shader, FACS expressions & ContractPoser IK)
   * into the orchestra! Prioritizes the 10 photographic hero looks on Conductor, Pianist, Front Strings,
   * Solo Cello, Viola, Horn & Trumpet, then hydrates all remaining unique Character Designer looks.
   */
  private async hydratePlaykitCharacterDesignerCast(): Promise<void> {
    const queue: Array<{ m: RiggedMusician; isHero: boolean }> = [];
    const seen = new Set<RiggedMusician>();
    const enqueue = (m: RiggedMusician | undefined, isHero: boolean) => {
      if (!m || seen.has(m)) return;
      seen.add(m);
      queue.push({ m, isHero });
    };

    const pick = (rigId: OpusRigId, idx: number) => this.clusters.get(rigId)?.musicians[idx];

    // 1. 10 Photographic Delighted Turntable-Head Hero Seats (slots 0..9 in `ORCHESTRA_PLAYKIT_LOOK_IDS`!)
    enqueue(this.conductor, true);          // slot 0: elder-gent
    enqueue(pick('concertGrand', 0), true); // slot 1: counsel
    enqueue(pick('violin1', 0), true);      // slot 2: city-woman (Concertmaster!)
    enqueue(pick('violin1', 1), true);      // slot 3: suit
    enqueue(pick('violin1', 2), true);      // slot 4: maker
    enqueue(pick('cello', 0), true);        // slot 5: outdoorsman (Principal Cello!)
    enqueue(pick('viola', 0), true);        // slot 6: grandmother (Principal Viola!)
    enqueue(pick('violin2', 0), true);      // slot 7: trainer (Principal Violin II!)
    enqueue(pick('frenchHorn', 0), true);   // slot 8: biker (Principal Horn!)
    enqueue(pick('trumpet', 0), true);      // slot 9: weekend-dad (Principal Trumpet!)

    // 2. ALL remaining orchestra musicians (strings, harp, woodwinds, brass, percussion) plus choir —
    //    every player on stage receives a full Playkit Character Designer rig & Head Rig (audience stays simple!).
    const sectionOrder: OpusRigId[] = [
      'violin1', 'violin2', 'cello', 'viola', 'pedalHarp', 'contrabass',
      'flute', 'oboe', 'clarinet', 'bassoon', 'piccolo', 'englishHorn',
      'frenchHorn', 'trumpet', 'trombone', 'tuba', 'timpani', 'cymbals', 'granCassa',
      'symphonicChoir',
    ];
    for (const rigId of sectionOrder) {
      const list = this.clusters.get(rigId)?.musicians ?? [];
      for (const m of list) enqueue(m, false);
    }

    // Hydrate the entire stage orchestra (and choir when visible) cleanly in staggered ticks so no
    // stage musician remains a geometric proxy mannequin; the 240+ instanced audience stays simple.
    const targets = queue;

    // Let the first rendered frames and opening audio chunk settle before hydrating heavy skinned avatars.
    await new Promise<void>((r) => setTimeout(r, 450));
    if (this.disposed) return;

    const pauseBetween = (ms: number) => new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });

    for (let slot = 0; slot < targets.length; slot++) {
      if (this.disposed) return;
      const { m, isHero } = targets[slot];
      // Skip hidden choir singers until a choral work brings the choir loft onstage
      if (m.role === 'choir' && !this.choirGroup.visible) {
        continue;
      }
      try {
        const av = await createPlaykitMusicianAvatar({
          rigId: m.rigId,
          role: m.role,
          seated: m.seated,
          slotIndex: slot,
          isHero,
          mats: this.mats,
          instrGeos: this.instrGeos,
        });
        if (this.disposed) {
          av?.dispose();
          return;
        }
        if (!av) {
          // If `/games/apex/avatar/body.glb` isn't reachable on this host, stop retrying cleanly.
          if (slot === 0) return;
          continue;
        }
        m.playkit = av;
        m.playkitSlot = slot;
        m.root.add(av.container);
        // Fold the avatar's instrument and bow into the existing batches on the next frame.
        this.pendingBatchRoots.push(av.container);
        // Pose immediately on mount so no musician ever shows a single frame of T-pose!
        posePlaykitMusician(av, {
          t: this.animClock,
          dt: 1 / 60,
          beatPh: 0,
          energy: 0.2,
          active: false,
          applauding: false,
          phase: m.phase,
          smoothFingerPos: m.smoothFingerPos,
          smoothBowPos: m.smoothBowPos,
          smoothSlideExt: m.smoothSlideExt,
          smoothLeftPianoX: m.smoothLeftPianoX,
          smoothRightPianoX: m.smoothRightPianoX,
          smoothTimpaniYaw: m.smoothTimpaniYaw,
          leftPress: 0,
          rightPress: 0,
          pizzPluck: 0,
          spiccatoBounce: 0,
          vibrato: 0,
          leftStrike: 0,
          rightStrike: 0,
          conductorFocusYaw: 0,
          leadNoteMidi: null,
        });
        m.proxyBody.visible = false;
      } catch (err) {
        // Keep fast proxy body intact if a single hydration fails
        console.warn(`[opus-stage] avatar hydration failed for ${m.rigId}:`, err);
      }
      await pauseBetween(slot < 6 ? 90 : 120);
    }
  }

  private choirHydrated = false;

  private async hydrateChoirPlaykitCast(): Promise<void> {
    const list = this.clusters.get('symphonicChoir')?.musicians ?? [];
    for (let i = 0; i < list.length; i++) {
      if (this.disposed) return;
      const m = list[i];
      if (m.playkit) continue;
      try {
        const slot = (i + 10) % 34;
        const av = await createPlaykitMusicianAvatar({
          rigId: m.rigId, role: m.role, seated: m.seated, slotIndex: slot, isHero: false,
          mats: this.mats, instrGeos: this.instrGeos,
        });
        if (this.disposed) { av?.dispose(); return; }
        if (!av) return;
        m.playkit = av;
        m.playkitSlot = slot;
        m.root.add(av.container);
        this.pendingBatchRoots.push(av.container);
        m.proxyBody.visible = false;
      } catch (err) {
        console.warn('[opus-stage] choir avatar hydration failed:', err);
      }
      await new Promise<void>((r) => setTimeout(r, 110));
    }
  }

  /** Populate 240+ seated audience members with sculpted heads, hair & varied eveningwear! */
  private buildInstancedAudience(): void {
    const seats: Array<{ x: number; y: number; z: number; rotY: number; phase: number }> = [];

    for (let row = 0; row < 11; row++) {
      const z = 3.3 + row * 1.08;
      const y = row * 0.055;
      for (let col = -8; col <= 8; col++) {
        if (col === 0 || col === -5 || col === 5) continue;
        const x = col * 0.96 + ((row % 2) * 0.14);
        if (((row * 17 + col * 31) & 15) === 3) continue;
        seats.push({ x, y, z, rotY: Math.PI + Math.atan2(-x, z + 5) * 0.35, phase: (row * 1.3 + col * 0.7) % 6.28 });
      }
    }

    for (const [tierY, tierZ] of [[4.05, 16.4], [7.65, 18.6]] as const) {
      for (let r = 0; r < 2; r++) {
        for (let col = -9; col <= 9; col++) {
          if (col === 0) continue;
          const x = col * 0.98;
          seats.push({ x, y: tierY + r * 0.42, z: tierZ + r * 1.05, rotY: Math.PI, phase: (tierY + col * 0.9) % 6.28 });
        }
      }
    }

    this.audienceSeeds = seats;
    const count = seats.length;

    const seatMat = new THREE.MeshPhysicalMaterial({ color: 0x56121b, roughness: 0.88, sheen: 0.45 });
    const attireMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.56 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.76 });

    const seatMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.56, 0.74, 0.12), seatMat, count);
    const torsoMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17, 0.14, 0.48, 8), attireMat, count);
    this.audienceHeadMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.102, 10, 8), headMat, count);
    this.audienceHairMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.106, 9, 7, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat,
      count,
    );
    this.audienceLeftArmMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.036, 0.030, 0.34, 6), attireMat, count);
    this.audienceRightArmMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.036, 0.030, 0.34, 6), attireMat, count);

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const eveningPalette = [0x15141c, 0x2c1522, 0x162130, 0x2e1a15, 0x1d1c24, 0x3b151e, 0x162922];

    for (let i = 0; i < count; i++) {
      const s = seats[i];
      const outfitHex = eveningPalette[i % eveningPalette.length];

      dummy.position.set(s.x, s.y + 0.56, s.z + 0.24);
      dummy.rotation.set(0, s.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seatMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, s.y + 0.74, s.z);
      dummy.scale.set(1.12, 1, 0.72);
      dummy.updateMatrix();
      torsoMesh.setMatrixAt(i, dummy.matrix);
      torsoMesh.setColorAt(i, color.setHex(outfitHex));

      dummy.position.set(s.x, s.y + 1.12, s.z);
      dummy.scale.set(0.94, 1.05, 0.96);
      dummy.updateMatrix();
      this.audienceHeadMesh.setMatrixAt(i, dummy.matrix);
      this.audienceHeadMesh.setColorAt(i, color.setHex(SKIN_TONES[i % SKIN_TONES.length]));

      dummy.position.set(s.x, s.y + 1.135, s.z + 0.01);
      dummy.scale.set(0.98, 1.06, 1.02);
      dummy.updateMatrix();
      this.audienceHairMesh.setMatrixAt(i, dummy.matrix);
      this.audienceHairMesh.setColorAt(i, color.setHex(HAIR_TONES[(i * 5) % HAIR_TONES.length]));

      dummy.position.set(s.x - 0.19, s.y + 0.74, s.z - 0.08);
      dummy.rotation.set(0.35, s.rotY, 0.12);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.audienceLeftArmMesh.setMatrixAt(i, dummy.matrix);
      this.audienceLeftArmMesh.setColorAt(i, color.setHex(outfitHex));

      dummy.position.set(s.x + 0.19, s.y + 0.74, s.z - 0.08);
      dummy.rotation.set(0.35, s.rotY, -0.12);
      dummy.updateMatrix();
      this.audienceRightArmMesh.setMatrixAt(i, dummy.matrix);
      this.audienceRightArmMesh.setColorAt(i, color.setHex(outfitHex));
    }

    for (const im of [
      seatMesh,
      torsoMesh,
      this.audienceHeadMesh,
      this.audienceHairMesh,
      this.audienceLeftArmMesh,
      this.audienceRightArmMesh,
    ]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }

    this.scene.add(
      seatMesh,
      torsoMesh,
      this.audienceHeadMesh,
      this.audienceHairMesh,
      this.audienceLeftArmMesh,
      this.audienceRightArmMesh,
    );
  }

  /** Project Opus's live classical painting OR curated museum masterpiece onto the grand rear wall with a 1.4 s dissolve! */
  updateProjectedArtwork(source: HTMLCanvasElement | HTMLImageElement | null): void {
    if (!source) return;
    const w = this.artNextCanvas.width;
    const h = this.artNextCanvas.height;

    const sw = source instanceof HTMLImageElement ? (source.naturalWidth || source.width) : source.width;
    const sh = source instanceof HTMLImageElement ? (source.naturalHeight || source.height) : source.height;
    if (sw <= 0 || sh <= 0) return;

    const scale = Math.max(w / sw, h / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    try {
      this.artNextCtx.fillStyle = '#140e09';
      this.artNextCtx.fillRect(0, 0, w, h);
      this.artNextCtx.drawImage(source, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
      const vig = this.artNextCtx.createRadialGradient(w * 0.5, h * 0.5, w * 0.24, w * 0.5, h * 0.5, w * 0.65);
      vig.addColorStop(0, 'rgba(255, 232, 184, 0.04)');
      vig.addColorStop(1, 'rgba(10, 6, 4, 0.42)');
      this.artNextCtx.fillStyle = vig;
      this.artNextCtx.fillRect(0, 0, w, h);

      if (!this.artHasInitial) {
        this.artHasInitial = true;
        this.artCtx.clearRect(0, 0, w, h);
        this.artCtx.drawImage(this.artNextCanvas, 0, 0);
        this.artPrevCtx.clearRect(0, 0, w, h);
        this.artPrevCtx.drawImage(this.artNextCanvas, 0, 0);
        this.artFadeAlpha = 1;
        this.artTexture.needsUpdate = true;
      } else {
        this.artPrevCtx.clearRect(0, 0, w, h);
        this.artPrevCtx.drawImage(this.artCanvas, 0, 0);
        this.artFadeAlpha = 0;
      }
    } catch {
      // Cross-origin taint guard — keep current projected artwork cleanly
    }
  }

  /** Feed live telemetry, exact live MIDI notes & active score so lighting, camera, musicians & sheet music stay synced! */
  setTelemetry(input: OrchestraHallUpdateInput): void {
    this.latestInput = input;
    if (input.score) {
      this.updateLiveSheetMusic(input.score, input.timeSec);
    }
    const hasPiano = input.workRigs.includes('concertGrand')
      || input.workRigs.includes('fortepiano')
      || input.workRigs.includes('harpsichord')
      || input.workRigs.includes('celesta')
      || this.director.getMode() === 'piano-profile';
    const hasChoir = input.workRigs.includes('symphonicChoir');
    this.concertGrandGroup.visible = hasPiano;
    const cgCluster = this.clusters.get('concertGrand');
    if (cgCluster) {
      for (const m of cgCluster.musicians) m.root.visible = hasPiano;
      cgCluster.haloMesh.visible = hasPiano;
    }
    this.choirGroup.visible = hasChoir;
    if (hasChoir && !this.choirHydrated) {
      this.choirHydrated = true;
      void this.hydrateChoirPlaykitCast();
    }
  }

  getDebugSnapshot(): Record<string, unknown> {
    const cgCluster = this.clusters.get('concertGrand');
    const pianist = cgCluster?.musicians[0];
    return {
      shotMode: this.director.getMode(),
      directedShot: this.lastDirected?.shotId ?? null,
      camPos: this.camera.position.toArray().map((n) => Number(n.toFixed(2))),
      camFov: Number(this.camera.fov.toFixed(1)),
      pianoVisible: this.concertGrandGroup.visible,
      pianoPos: this.concertGrandGroup.position.toArray().map((n) => Number(n.toFixed(2))),
      pianoRotY: Number(this.concertGrandGroup.rotation.y.toFixed(2)),
      pianoChildren: this.concertGrandGroup.children.length,
      pianistVisible: pianist?.root.visible ?? null,
      pianistPos: pianist ? pianist.root.position.toArray().map((n) => Number(n.toFixed(2))) : null,
      pianistPlaykit: pianist?.playkit?.lookId ?? null,
      workRigs: this.latestInput.workRigs,
    };
  }

  setCameraMode(mode: ConcertShotId): void {
    this.director.setMode(mode, this.animClock);
  }

  cueOpeningShot(shotId: Exclude<ConcertShotId, 'auto'>): void {
    this.director.cueOpeningShot(shotId, this.animClock);
  }

  setDepthOfFieldEnabled(on: boolean): void {
    this.dofEnabled = on;
  }

  focusOnChair(rigId: OpusRigId): void {
    this.director.focusOnChair(rigId, this.animClock);
  }

  getDirectorState(): DirectedCameraState | null {
    return this.lastDirected;
  }

  private onCanvasClick = (ev: MouseEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitboxes, false);
    if (hits.length > 0) {
      const rigId = hits[0].object.userData.rigId as OpusRigId | undefined;
      if (rigId && OPUS_RIGS[rigId]) {
        this.focusOnChair(rigId);
        this.cb.onChairClick?.(rigId);
      }
    }
  };

  /**
   * Per-frame draw counts, split by pass. `renderer.info` resets on every `render()` call (the
   * composer makes several per frame), so counting is manual: reset once per frame, then record
   * the delta of each `render()` and of the shadow-map pass inside it.
   */
  private installRenderStats(): void {
    const r = this.renderer;
    const info = r.info;
    info.autoReset = false;
    const origRender = r.render.bind(r);
    r.render = (scene: THREE.Object3D, camera: THREE.Camera) => {
      const c0 = info.render.calls;
      const t0 = info.render.triangles;
      const s0 = this.frameStats.shadowCalls;
      origRender(scene, camera);
      const shadowDelta = this.frameStats.shadowCalls - s0;
      this.frameStats.passes.push({
        calls: info.render.calls - c0 - shadowDelta,
        triangles: info.render.triangles - t0,
      });
    };
    const sm = r.shadowMap as unknown as { render: (...args: unknown[]) => void };
    const origShadow = sm.render.bind(sm);
    sm.render = (...args: unknown[]) => {
      const c0 = info.render.calls;
      const t0 = info.render.triangles;
      origShadow(...args);
      this.frameStats.shadowCalls += info.render.calls - c0;
      this.frameStats.shadowTriangles += info.render.triangles - t0;
    };
  }

  private frameStats = { passes: [] as Array<{ calls: number; triangles: number }>, shadowCalls: 0, shadowTriangles: 0 };
  private lastFrameStats: Record<string, unknown> = {};

  private readonly cullFrustum = new THREE.Frustum();
  private readonly cullMatrix = new THREE.Matrix4();
  private readonly cullSphere = new THREE.Sphere(new THREE.Vector3(), 1.5);
  private avatarsCulled = 0;

  /**
   * Character Designer avatars are skinned (`frustumCulled = false`, their bind-pose bounds don't
   * follow the pose), so every one of them drew even when the telephoto camera framed a single
   * player. Cull each avatar as a whole against a sphere around the seat instead; posing still runs,
   * so an avatar that comes into frame is already in the right pose.
   */
  private cullOffscreenAvatars(): void {
    this.camera.updateMatrixWorld();
    this.cullMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.cullFrustum.setFromProjectionMatrix(this.cullMatrix);
    let culled = 0;
    const test = (m: RiggedMusician) => {
      const av = m.playkit;
      if (!av) return;
      // A bounding sphere around the seated / standing player and the instrument (a standing bass is ~2 m).
      this.cullSphere.center.setFromMatrixPosition(m.root.matrixWorld);
      this.cullSphere.center.y += 1.0;
      const inView = this.cullFrustum.intersectsSphere(this.cullSphere);
      av.avatarScene.visible = inView;
      if (!inView) culled++;
    };
    test(this.conductor);
    for (const cluster of this.clusters.values()) for (const m of cluster.musicians) test(m);
    this.avatarsCulled = culled;
  }

  /** Last rendered frame: draw calls and triangles per pass (shadow, scene, post) plus CPU time. */
  getRenderStats(): Record<string, unknown> {
    return { ...this.lastFrameStats, perfLevel: this.perfLevel, frameEmaMs: Number(this.frameEmaMs.toFixed(1)) };
  }

  private resize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tick = (nowMs: number): void => {
    if (this.disposed) return;
    // Smooth broadcast cadence (30 -> 24 -> 18 fps), exact 2:1 divisor of 60 Hz with zero 3:2 pulldown judder.
    const frameIv = 1000 / OPUS_CADENCE_FPS[Math.min(OPUS_CADENCE_FPS.length - 1, this.perfLevel)];
    if (this.nextFrameAt > 0 && nowMs < this.nextFrameAt - 3) {
      this.rafId = requestAnimationFrame(this.tick);
      return;
    }
    this.nextFrameAt = this.nextFrameAt > 0 && nowMs - this.nextFrameAt < frameIv * 2 ? this.nextFrameAt + frameIv : nowMs + frameIv;
    const tickStart = performance.now();
    this.governFrameBudget(nowMs, frameIv);
    this.pumpOneSheetFolio();
    const dt = Math.max(0.001, Math.min(0.08, (nowMs - this.lastPerfMs) * 0.001));
    this.lastPerfMs = nowMs;
    this.animClock += dt;
    this.activeVenue?.update?.(this.animClock);

    const inp = this.latestInput;
    const hasPiano = this.concertGrandGroup.visible;
    const hasChoir = this.choirGroup.visible;

    // 0. Smooth 1.4 s artwork crossfade dissolve on the giant rear projection wall!
    if (this.artFadeAlpha < 1) {
      this.artFadeAlpha = Math.min(1, this.artFadeAlpha + dt / 1.4);
      const ease = this.artFadeAlpha * this.artFadeAlpha * (3 - 2 * this.artFadeAlpha);
      const w = this.artCanvas.width;
      const h = this.artCanvas.height;
      this.artCtx.globalAlpha = 1;
      this.artCtx.drawImage(this.artPrevCanvas, 0, 0, w, h);
      this.artCtx.globalAlpha = ease;
      this.artCtx.drawImage(this.artNextCanvas, 0, 0, w, h);
      this.artCtx.globalAlpha = 1;
      this.artTexture.needsUpdate = true;
    }

    // 1. Update Real-Life 11-Camera Concert Broadcast Director
    const activeHall = CONCERT_HALLS[this.activeHallId] ?? CONCERT_HALLS['orchestra-hall-detroit'];
    const directed = this.director.update({
      timeSec: this.animClock,
      chairLevels: inp.chairLevels,
      activeRigs: inp.activeRigs,
      dynamicEnergy: inp.dynamicEnergy,
      hasPiano,
      hasChoir,
      inIntermission: Boolean(inp.applauding),
      isOutdoorVenue: activeHall.setting === 'outdoor',
    });
    this.lastDirected = directed;
    this.cb.onDirectorChange?.(directed);

    const aspect = Math.max(0.4, this.camera.aspect);
    const vfov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(directed.hfovDeg) * 0.5) / aspect));
    if (Math.abs(this.camera.fov - vfov) > 0.05) {
      this.camera.fov = vfov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(directed.position[0], directed.position[1], directed.position[2]);
    this.camera.lookAt(directed.target[0], directed.target[1], directed.target[2]);

    // 2. Live Plajah Lighting Director Cue Evaluation (3D 5-Zone Concert Rig + Smart Home Bridge!)
    if (inp.score) {
      const showKey = `${inp.score.id}:${this.activeHallId}`;
      if (showKey !== this.activeLightShowKey) {
        this.activeLightShowKey = showKey;
        this.activeLightShow = buildOpusConcertLightShow(inp.score, this.activeHallId);
      }
    }
    const lightingCue = computeConcertLightingCue({
      hallId: this.activeHallId,
      era: inp.era ?? 'Classical',
      energy: inp.dynamicEnergy,
      focusRig: directed.focusRig,
      applauding: Boolean(inp.applauding),
      playing: inp.playing,
      timeSec: this.animClock,
      scoreTimeSec: inp.timeSec,
      lightShow: this.activeLightShow,
    });
    this.cb.onLightingCue?.(lightingCue, this.activeHallId, directed.focusRig);

    const [sx, sy, sz] = directed.spotlightWorld;
    this.followTarget.position.set(sx, sy + 0.65, sz);
    const leadEnergy = directed.focusRig ? (inp.chairLevels[directed.focusRig] ?? 0.25) : inp.dynamicEnergy;
    const colorLerp = Math.min(1, dt * 2.8);
    this.tmpColorA.setRGB(lightingCue.rgb[0] / 255, lightingCue.rgb[1] / 255, lightingCue.rgb[2] / 255);
    this.tmpColorB.setRGB(lightingCue.washLeftRgb[0] / 255, lightingCue.washLeftRgb[1] / 255, lightingCue.washLeftRgb[2] / 255);
    this.tmpColorC.setRGB(lightingCue.washRightRgb[0] / 255, lightingCue.washRightRgb[1] / 255, lightingCue.washRightRgb[2] / 255);
    this.tmpColorD.setRGB(lightingCue.rimRgb[0] / 255, lightingCue.rimRgb[1] / 255, lightingCue.rimRgb[2] / 255);

    this.followSpot.color.lerp(this.tmpColorA, colorLerp);
    const eDyn = Math.max(0, Math.min(1, inp.dynamicEnergy));
    const isConcertDark = inp.playing && !inp.applauding;

    // Moody theatrical chiaroscuro: dim house ambient & flat fill during performance so the
    // follow-spot beam, saturated dual-zone washes, and gilded rim lights sculpt the stage!
    const hemiTarget = inp.applauding ? 0.56 : isConcertDark ? 0.16 + eDyn * 0.14 : 0.34;
    this.hemiLight.intensity += (hemiTarget - this.hemiLight.intensity) * Math.min(1, dt * 2.4);
    this.hemiLight.color.lerp(this.tmpColorA, colorLerp * 0.4);

    const frontTarget = inp.applauding ? 0.62 : isConcertDark ? 0.22 + eDyn * 0.22 : 0.40;
    this.frontFaceKey.intensity += (frontTarget - this.frontFaceKey.intensity) * Math.min(1, dt * 2.6);
    this.frontFaceKey.color.lerp(this.tmpColorA, colorLerp * 0.5);

    this.followSpot.intensity = isConcertDark
      ? (92 + leadEnergy * 98) * lightingCue.spotIntensity
      : inp.applauding ? 128 : 88;
    this.stageFill.color.lerp(this.tmpColorA, colorLerp * 0.75);
    this.stageFill.intensity = isConcertDark ? 6.5 + eDyn * 15 * lightingCue.spotIntensity : 14;

    this.stageWashLeft.color.lerp(this.tmpColorB, colorLerp);
    this.stageWashLeft.intensity = isConcertDark ? 40 + eDyn * 84 : 30;
    this.stageWashRight.color.lerp(this.tmpColorC, colorLerp);
    this.stageWashRight.intensity = isConcertDark ? 40 + eDyn * 84 : 30;

    this.backRimLight.color.lerp(this.tmpColorD, colorLerp);
    this.backRimLight.intensity = isConcertDark ? 1.15 + eDyn * 1.65 : 0.95;
    this.artWallLight.color.lerp(this.tmpColorD, colorLerp * 0.65);
    this.artWallLight.intensity = isConcertDark ? 6 + eDyn * 14 : 10;

    // Aim dramatic visible volumetric spotlight cone smoothly from catwalk lamp to active soloist/section
    this.beamEnd.set(sx, sy + 0.2, sz);
    this.beamMid.copy(this.beamStart).add(this.beamEnd).multiplyScalar(0.5);
    this.beamDir.copy(this.beamEnd).sub(this.beamStart);
    const beamLen = this.beamDir.length();
    this.spotBeamMesh.position.copy(this.beamMid);
    this.spotBeamMesh.scale.set(1, beamLen, 1);
    this.beamDir.normalize();
    this.spotBeamMesh.quaternion.setFromUnitVectors(this.upVec, this.beamDir.clone().negate());
    this.spotBeamMat.color.lerp(this.tmpColorA, colorLerp);
    this.spotBeamMat.opacity = isConcertDark ? 0.14 + leadEnergy * 0.24 : 0.09;

    if (this.activeVenue) {
      // Deep concert-hall auditorium dimming during performance; warm chandelier glow during applause!
      const houseTarget = inp.applauding ? 32 : isConcertDark ? 0.8 + lightingCue.houseIntensity * 7.2 : 11;
      for (const hl of this.activeVenue.houseLights) {
        hl.intensity += (houseTarget - hl.intensity) * Math.min(1, dt * 2.2);
        hl.color.lerp(this.tmpColorA, colorLerp * 0.6);
      }
      const washTarget = inp.applauding ? 42 : isConcertDark ? 32 + eDyn * 68 : 22;
      for (let wi = 0; wi < this.activeVenue.washLights.length; wi++) {
        const wl = this.activeVenue.washLights[wi];
        wl.intensity += (washTarget - wl.intensity) * Math.min(1, dt * 3.0);
        wl.color.lerp((wi & 1) === 0 ? this.tmpColorB : this.tmpColorC, colorLerp);
      }
      const chTone = inp.applauding ? 1.0 : isConcertDark ? 0.28 + lightingCue.houseIntensity * 0.42 : 0.72;
      for (const fm of this.activeVenue.fixtureGlowMats) {
        fm.color.setRGB(
          (lightingCue.rgb[0] / 255) * chTone,
          (lightingCue.rgb[1] / 255) * chTone,
          (lightingCue.rgb[2] / 255) * chTone,
        );
      }
    }

    // 3. Animate 88 Individual Steinway Concert Grand Keys from Exact Live MIDI Notes!
    const pianoNotes = inp.playing ? resolveStageRigNotes(inp.liveNotes, 'concertGrand') : [];
    if (hasPiano) {
      this.animateConcertGrandKeys(pianoNotes, dt);
    }

    // 4. Animate Conductor Baton & Cueing synced to Score BPM!
    this.frameCounter++;
    const beatHz = Math.max(0.6, (inp.bpm || 96) / 60);
    const beatPh = this.animClock * beatHz * Math.PI * 2;
    const condAmp = inp.playing ? 0.45 + inp.dynamicEnergy * 0.72 : 0.05;
    const condFocusYaw = Math.atan2(sx, Math.max(1.5, -sz));
    if (this.conductor.playkit) {
      posePlaykitMusician(this.conductor.playkit, {
        t: this.animClock,
        dt,
        beatPh,
        energy: inp.playing ? inp.dynamicEnergy : 0.08,
        active: inp.playing,
        applauding: Boolean(inp.applauding),
        phase: this.conductor.phase,
        smoothFingerPos: 0,
        smoothBowPos: 0,
        smoothSlideExt: 0,
        smoothLeftPianoX: 0,
        smoothRightPianoX: 0,
        smoothTimpaniYaw: 0,
        leftPress: 0,
        rightPress: 0,
        pizzPluck: 0,
        spiccatoBounce: 0,
        vibrato: 0,
        leftStrike: 0,
        rightStrike: 0,
        conductorFocusYaw: condFocusYaw,
        leadNoteMidi: null,
      });
    } else {
      this.conductor.rightArm.rotation.x = -0.85 - Math.sin(beatPh) * 0.48 * condAmp;
      this.conductor.rightArm.rotation.z = 0.25 + Math.cos(beatPh * 0.5) * 0.34 * condAmp;
      this.conductor.rightForeArm.rotation.x = -0.55 - Math.sin(beatPh + 0.6) * 0.42 * condAmp;
      this.conductor.leftArm.rotation.x = -0.55 - inp.dynamicEnergy * 0.65;
      this.conductor.leftArm.rotation.z = -0.32 - Math.sin(beatPh * 0.25) * 0.22 * condAmp;
      this.conductor.spine.rotation.x = 0.06 + inp.dynamicEnergy * 0.08 * Math.sin(beatPh * 0.5);
      this.conductor.spine.rotation.y = condFocusYaw * 0.32;
    }

    // 5. Animate Every Rigged Playkit Character Designer Orchestral Section Using Real Live Notes!
    const sharedStringEnergy = inp.chairLevels.stringOrchestra ?? 0;
    const isApplauding = Boolean(inp.applauding);
    for (const cluster of this.clusters.values()) {
      const notes = inp.playing ? resolveStageRigNotes(inp.liveNotes, cluster.rigId) : [];
      let rawLvl = inp.chairLevels[cluster.rigId] ?? 0;
      if ((cluster.rigId === 'violin2' || cluster.rigId === 'viola' || cluster.rigId === 'contrabass') && sharedStringEnergy > rawLvl) {
        rawLvl = sharedStringEnergy * 0.88;
      }
      if (notes.length > 0) {
        let peakVel = 0;
        for (const n of notes) if (n.velocity > peakVel) peakVel = n.velocity;
        rawLvl = Math.max(rawLvl, peakVel * 0.85);
      }
      cluster.levelSmoothed += (rawLvl - cluster.levelSmoothed) * Math.min(1, dt * 8.5);
      const lvl = cluster.levelSmoothed;
      const isFocused = directed.focusRig === cluster.rigId;

      cluster.haloMat.opacity = Math.min(0.75, (isFocused ? 0.14 : 0.02) + lvl * (isFocused ? 0.68 : 0.42));
      const haloScale = 0.94 + lvl * 0.14 + (isFocused ? 0.06 : 0);
      cluster.haloMesh.scale.set(haloScale, haloScale, 1);
      const lampVal = 0.52 + Math.min(0.48, lvl * 0.55 + (isFocused ? 0.15 : 0));
      for (const sm of cluster.standLamps) {
        sm.color.setRGB(lampVal, lampVal * 0.82, lampVal * 0.48);
      }

      const playDrive = inp.playing ? lvl : 0;
      for (const m of cluster.musicians) {
        this.animateMusician(m, this.animClock, dt, beatPh, playDrive, notes, isFocused, isApplauding);
      }
    }

    // 6. Animate Seated Audience
    this.animateAudience(this.animClock, Boolean(inp.applauding));

    // 7. Live Cinematic Camera Depth of Field (auto-focus distance + focal-length-accurate aperture!)
    const renderT0 = performance.now();
    this.scene.updateMatrixWorld();
    if (!this.stageBatchesBuilt) {
      this.stageBatchesBuilt = true;
      this.batcher.rebuild([this.scene], new Set(this.activeVenue ? [this.activeVenue.group] : []));
    }
    if (this.venueBatchesDirty) {
      this.venueBatchesDirty = false;
      this.venueBatcher.rebuild(this.activeVenue ? [this.activeVenue.group] : []);
    }
    if (this.pendingBatchRoots.length > 0) {
      this.batcher.add(this.pendingBatchRoots.filter((r) => r.parent));
      this.pendingBatchRoots.length = 0;
    }
    this.batcher.sync();
    // Venue architecture is static once rebuilt (rebuild() already synced it) — skip per-frame static walk.
    this.cullOffscreenAvatars();
    // Refresh shadow map at half cadence on top tiers (every 2nd frame) and every 6th frame past level 2.
    this.frameNo++;
    if (this.renderer.shadowMap.enabled) {
      const shadowEvery = this.perfLevel < 2 ? 2 : 6;
      if (this.frameNo % shadowEvery === 1) this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.info.reset();
    this.frameStats.passes.length = 0;
    this.frameStats.shadowCalls = 0;
    this.frameStats.shadowTriangles = 0;
    if (this.composer && this.bokehPass && this.dofEnabled && this.perfLevel < 1) {
      this.focusWorldVec.set(directed.target[0], directed.target[1], directed.target[2]);
      const focusDist = Math.max(1.2, this.camera.position.distanceTo(this.focusWorldVec));
      const teleFactor = Math.max(0, Math.min(1, (54 - directed.hfovDeg) / 34));
      const uniforms = this.bokehPass.uniforms as Record<string, { value: number }>;
      if (uniforms.focus) uniforms.focus.value = focusDist;
      if (uniforms.aperture) uniforms.aperture.value = 0.00010 + teleFactor * 0.00054;
      if (uniforms.maxblur) uniforms.maxblur.value = 0.0042 + teleFactor * 0.0058;
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.costEmaMs = this.costEmaMs * 0.85 + (performance.now() - tickStart) * 0.15;
    const renderMs = performance.now() - renderT0;
    const fs = this.frameStats;
    this.lastFrameStats = {
      totalCalls: this.renderer.info.render.calls,
      totalTriangles: this.renderer.info.render.triangles,
      shadowCalls: fs.shadowCalls,
      shadowTriangles: fs.shadowTriangles,
      passes: fs.passes.map((p) => ({ ...p })),
      renderCpuMs: Number(renderMs.toFixed(2)),
      tickCpuMs: Number((performance.now() - tickStart).toFixed(2)),
      programs: this.renderer.info.programs?.length ?? 0,
      batches: this.batcher.stats,
      venueBatches: this.venueBatcher.stats,
      avatarsCulled: this.avatarsCulled,
    };
    this.rafId = requestAnimationFrame(this.tick);
  };

  private governFrameBudget(nowMs: number, frameIv: number): void {
    if (this.lastPerfMs > 0) {
      const raw = Math.max(0, nowMs - this.lastPerfMs);
      // Ignore isolated hydration or hidden-tab stalls (> 3x period) so startup avatar loads never
      // poison frameEmaMs and pin the governor at low quality.
      if (raw < frameIv * 3) {
        this.frameEmaMs = this.frameEmaMs * 0.88 + raw * 0.12;
      }
    }
    const since = nowMs - this.perfLevelChangedMs;
    let next = this.perfLevel;
    // Drawn frames arrive late (GPU-bound) or the frame's own work eats most of the frame budget
    // (CPU-bound; the main thread must stay free to schedule the audio): shed a step.
    const late = this.frameEmaMs > frameIv * 1.65;
    const heavy = this.costEmaMs > frameIv * 0.65;
    if ((late || heavy) && since > 3000 && this.perfLevel < 4) next = this.perfLevel + 1;
    else if (!late && this.costEmaMs < frameIv * 0.28 && since > 20_000 && this.perfLevel > 0) next = this.perfLevel - 1;
    if (next !== this.perfLevel) {
      this.perfLevel = next;
      this.perfLevelChangedMs = nowMs;
      const pr = next >= 3 ? Math.min(this.basePixelRatio, 0.72) : this.basePixelRatio;
      if (this.renderer.getPixelRatio() !== pr) {
        this.renderer.setPixelRatio(pr);
        this.composer?.setPixelRatio(pr);
      }
    }
  }

  /** Depress the exact sounding MIDI keys (`21..108`) on the 9-ft Steinway Concert Grand! */
  private animateConcertGrandKeys(notes: readonly LivePlayedNote[], dt: number): void {
    const activeMap = new Map<number, number>();
    let pedalHold = 0;
    for (const n of notes) {
      const k = Math.max(21, Math.min(108, Math.round(n.note)));
      // Keys dip crisply on onset and remain depressed while held!
      const dip = (0.62 + 0.38 * n.velocity) * (n.progress < 0.92 ? 1 : (1 - n.progress) / 0.08);
      const prev = activeMap.get(k) ?? 0;
      if (dip > prev) activeMap.set(k, dip);
      if (n.holdSec > 0.45) pedalHold = 1;
    }

    const rate = Math.min(1, dt * 28);
    for (const [midi, pivot] of this.pianoKeyPivots) {
      const press = activeMap.get(midi) ?? 0;
      // Negative rotation.x tips the `-z` key front downward!
      const targetRot = -press * 0.095;
      pivot.rotation.x += (targetRot - pivot.rotation.x) * rate;
    }
    const targetPedalY = pedalHold > 0.5 ? 0.058 : 0.08;
    this.pianoDamperPedal.position.y += (targetPedalY - this.pianoDamperPedal.position.y) * Math.min(1, dt * 12);
  }

  /**
   * Drive every Playkit Character Designer musician (and fast fallback proxy) — spine, head,
   * two-bone arm/leg IK, FACS expressions, and instrument kinematics from the ACTUAL live MIDI notes!
   */
  private animateMusician(
    m: RiggedMusician,
    t: number,
    dt: number,
    beatPh: number,
    energy: number,
    notes: readonly LivePlayedNote[],
    isFocused = false,
    applauding = false,
  ): void {
    const hasNotes = notes.length > 0;
    const active = hasNotes || energy > 0.025;
    const smoothRate = Math.min(1, dt * 14);
    const lead = notes[0];

    let leftPress = 0;
    let rightPress = 0;
    let pizzPluck = 0;
    let spiccatoBounce = 0;
    let vibrato = 0;
    let leftStrike = 0;
    let rightStrike = 0;

    if (m.role === 'violin' || m.role === 'cello' || m.role === 'bass') {
      const isVln = m.role === 'violin';
      let targetFingerPos = m.smoothFingerPos;
      let targetBowPos = 0;

      if (lead) {
        targetFingerPos = stringMidiToFingerPos(lead.note, m.rigId as OpusRigId);
        const art = lead.articulation;
        if (art === 'pizzicato') {
          pizzPluck = lead.progress < 0.25 ? Math.sin((lead.progress / 0.25) * Math.PI) : 0;
          targetBowPos = -0.35;
        } else if (art === 'tremolo') {
          targetBowPos = Math.sin(t * 44 + m.phase) * 0.22;
        } else {
          const downBow = (lead.attackIndex & 1) === 0;
          const strokeSpan = art === 'spiccato' || art === 'staccato' ? 0.42 : (0.55 + lead.velocity * 0.45);
          const sweep = (lead.progress * 2 - 1) * strokeSpan;
          targetBowPos = downBow ? sweep : -sweep;
          if (art === 'spiccato') {
            spiccatoBounce = Math.sin(lead.progress * Math.PI) * 0.14;
          }
        }
      } else if (active) {
        targetBowPos = Math.sin(beatPh * (isVln ? 0.75 : 0.65) + m.phase * 0.35) * (0.28 + energy * 0.42);
      }

      m.smoothFingerPos += (targetFingerPos - m.smoothFingerPos) * smoothRate;
      m.smoothBowPos += (targetBowPos - m.smoothBowPos) * Math.min(1, dt * 18);
      vibrato = lead && lead.holdSec > 0.32 ? Math.sin(t * 36 + m.phase) * 0.045 : 0;
    } else if (m.role === 'piano') {
      let leftTargetX = m.smoothLeftPianoX;
      let rightTargetX = m.smoothRightPianoX;
      if (notes.length > 0) {
        let minNote = notes[0];
        let maxNote = notes[0];
        for (const n of notes) {
          if (n.note < minNote.note) minNote = n;
          if (n.note > maxNote.note) maxNote = n;
        }
        if (minNote.note < 62 || notes.length > 1) {
          leftTargetX = Math.max(-0.58, Math.min(0.08, pianoMidiToKeyX(minNote.note)));
          leftPress = minNote.progress < 0.24 ? Math.sin((minNote.progress / 0.24) * Math.PI) : 0.35;
        }
        if (maxNote.note >= 58 || notes.length === 1) {
          rightTargetX = Math.max(-0.08, Math.min(0.58, pianoMidiToKeyX(maxNote.note)));
          rightPress = maxNote.progress < 0.24 ? Math.sin((maxNote.progress / 0.24) * Math.PI) : 0.35;
        }
      }
      m.smoothLeftPianoX += (leftTargetX - m.smoothLeftPianoX) * Math.min(1, dt * 16);
      m.smoothRightPianoX += (rightTargetX - m.smoothRightPianoX) * Math.min(1, dt * 16);
    } else if (m.role === 'trombone') {
      const targetExt = lead ? tromboneMidiToSlideExtension(lead.note) : 0.10;
      m.smoothSlideExt += (targetExt - m.smoothSlideExt) * Math.min(1, dt * 16);
    } else if (m.role === 'timpani' || m.role === 'percussion') {
      let targetYaw = 0;
      if (lead) {
        if (m.role === 'timpani') {
          const kettleIdx = timpaniMidiToKettleIndex(lead.note);
          targetYaw = -0.58 + kettleIdx * 0.38;
        }
        const hitEnv = lead.progress < 0.18
          ? Math.sin((lead.progress / 0.18) * Math.PI)
          : Math.max(0, 1 - (lead.progress - 0.18) * 3.2) * 0.18;
        const amp = 0.45 + lead.velocity * 0.55;
        if ((lead.attackIndex & 1) === 0) rightStrike = hitEnv * amp;
        else leftStrike = hitEnv * amp;
      } else if (active) {
        leftStrike = Math.abs(Math.sin(t * 8.5 + m.phase)) * energy * 0.5;
        rightStrike = Math.abs(Math.cos(t * 8.5 + m.phase)) * energy * 0.5;
      }
      m.smoothTimpaniYaw += (targetYaw - m.smoothTimpaniYaw) * Math.min(1, dt * 12);
    }

    // If this seat is hydrated with a real Plajah Character Designer avatar, drive its ContractPoser IK + full Head Rig!
    if (m.playkit) {
      const fullRate = m.playkit.isHero || isFocused || m.role === 'piano' || m.role === 'conductor';
      const stride = fullRate ? 1 : 3;
      if (fullRate || ((this.frameCounter + m.playkitSlot) % stride) === 0) {
        // Live Head Rig gaze: orchestra players glance toward the Maestro podium / music stand
        if (m.role !== 'conductor') {
          m.playkit.gazeTarget.set(0, 1.85, -1.1);
          m.playkit.face.lookAt = m.playkit.gazeTarget;
        }
        const strInfo = lead && m.rigId !== 'conductor' && (m.role === 'violin' || m.role === 'cello' || m.role === 'bass')
          ? stringMidiToStringAndPos(lead.note, m.rigId)
          : null;
        const activeValves = lead && m.role === 'trumpet' ? trumpetMidiToValves(lead.note) : undefined;
        posePlaykitMusician(m.playkit, {
          t,
          dt: dt * stride,
          beatPh,
          energy,
          active,
          applauding,
          phase: m.phase,
          smoothFingerPos: strInfo ? strInfo.fingerPos : m.smoothFingerPos,
          smoothBowPos: m.smoothBowPos,
          smoothSlideExt: m.smoothSlideExt,
          smoothLeftPianoX: m.smoothLeftPianoX,
          smoothRightPianoX: m.smoothRightPianoX,
          smoothTimpaniYaw: m.smoothTimpaniYaw,
          leftPress,
          rightPress,
          pizzPluck,
          spiccatoBounce,
          vibrato,
          leftStrike,
          rightStrike,
          conductorFocusYaw: 0,
          leadNoteMidi: lead ? lead.note : null,
          isFeatured: isFocused,
          isMd: m.role === 'conductor' || m.playkitSlot === 2,
          mdCueKind: energy > 0.72 ? 'open-up' : energy < 0.28 ? 'bring-it-down' : 'stretch-phrase',
          mdCueIntensity: energy,
          emotionalStyle: m.playkit.isHero ? 'soulful-sway' : 'cool-focused',
          activeValves,
          activeStringIndex: strInfo?.stringIndex,
          stringPluckAmp: active ? Math.max(pizzPluck, energy * 0.75) : 0,
        });
      }
      return;
    }

    // Fallback animation for seats awaiting hydration or outside device avatar budget
    const sway = Math.sin(t * 1.45 + m.phase) * (0.022 + energy * 0.065);
    m.spine.rotation.z = sway;
    m.spine.rotation.x = active ? 0.05 + energy * 0.07 : 0.02;
    m.head.rotation.x = active ? 0.08 + Math.sin(beatPh * 0.5 + m.phase) * 0.055 * energy : 0.04;

    if (m.role === 'violin' || m.role === 'cello' || m.role === 'bass') {
      const isVln = m.role === 'violin';
      const bow = m.smoothBowPos;
      const fp = m.smoothFingerPos;

      if (isVln) {
        m.leftArm.rotation.set(-0.96 + fp * 0.18, 0.20 + fp * 0.12, -0.18);
        m.leftForeArm.rotation.set(-0.76 - fp * 0.28, 0, vibrato);
        m.leftFingers.rotation.x = lead && lead.progress < 0.2 ? -0.58 : -0.32;
        m.rightArm.rotation.set(-0.68 + bow * 0.36 - spiccatoBounce, -0.14 + pizzPluck * 0.24, 0.42 + bow * 0.44);
        m.rightForeArm.rotation.set(-0.62 - bow * 0.54 + pizzPluck * 0.3, 0, -0.25);
      } else {
        m.leftArm.rotation.set(-0.88 + fp * 0.32, 0.14, -0.22 - fp * 0.06);
        m.leftForeArm.rotation.set(-0.68 - fp * 0.22, 0, vibrato);
        m.leftFingers.rotation.x = lead && lead.progress < 0.2 ? -0.55 : -0.30;
        m.rightArm.rotation.set(-0.42 + bow * 0.24 - spiccatoBounce, -0.18 + pizzPluck * 0.22, 0.28 + bow * 0.50);
        m.rightForeArm.rotation.set(-0.55 - bow * 0.42 + pizzPluck * 0.28, 0, 0.12);
      }
      return;
    }

    if (m.role === 'piano') {
      const centerX = (m.smoothLeftPianoX + m.smoothRightPianoX) * 0.5;
      m.spine.rotation.x = 0.16 + energy * 0.11;
      m.spine.rotation.z = -centerX * 0.24 + sway * 0.5;
      m.head.rotation.y = -centerX * 0.35;
      m.head.rotation.x = 0.24 + (leftPress + rightPress) * 0.04;

      const lYaw = -(m.smoothLeftPianoX + 0.22) * 1.15;
      const rYaw = -(m.smoothRightPianoX - 0.22) * 1.15;
      m.leftArm.rotation.set(-0.82 + leftPress * 0.14, lYaw, -0.10 - (m.smoothLeftPianoX + 0.22) * 0.35);
      m.leftForeArm.rotation.set(-0.62 - leftPress * 0.18, 0, 0);
      m.leftFingers.rotation.x = -0.25 - leftPress * 0.55;

      m.rightArm.rotation.set(-0.82 + rightPress * 0.14, rYaw, 0.10 - (m.smoothRightPianoX - 0.22) * 0.35);
      m.rightForeArm.rotation.set(-0.62 - rightPress * 0.18, 0, 0);
      m.rightFingers.rotation.x = -0.25 - rightPress * 0.55;
      return;
    }

    if (m.role === 'trombone') {
      const lift = active ? 0.16 + energy * 0.22 + (lead ? Math.max(0, (lead.note - 56) * 0.008) : 0) : 0.02;

      m.leftArm.rotation.set(-0.84 - lift * 0.35, 0.25, -0.15);
      m.leftForeArm.rotation.set(-0.78, 0, 0);
      m.rightArm.rotation.set(-0.80 - lift * 0.35 - m.smoothSlideExt * 0.42, -0.18, 0.12);
      m.rightForeArm.rotation.set(-0.92 + m.smoothSlideExt * 0.68, 0, 0);
      if (m.prop) m.prop.rotation.x = -lift * 0.38;
      if (m.slideProp) m.slideProp.position.z = m.smoothSlideExt * 0.44;
      return;
    }

    if (m.role === 'horn' || m.role === 'trumpet' || m.role === 'tuba') {
      const pitchLift = lead ? Math.max(0, Math.min(0.18, (lead.note - 52) * 0.007)) : 0;
      const lift = active ? 0.16 + energy * 0.20 + pitchLift : 0.02;
      const valveTap = lead && lead.progress < 0.22 ? Math.sin((lead.progress / 0.22) * Math.PI) * 0.45 : 0;

      m.leftArm.rotation.set(-0.82 - lift * 0.38, 0.25, -0.15);
      m.leftForeArm.rotation.set(-0.75, 0, 0);
      m.rightArm.rotation.set(-0.82 - lift * 0.38, -0.22, 0.15);
      m.rightForeArm.rotation.set(-0.75, 0, 0);
      if (m.role === 'horn') m.leftFingers.rotation.x = -0.28 - valveTap;
      else m.rightFingers.rotation.x = -0.28 - valveTap;
      if (m.prop) m.prop.rotation.x = -lift * 0.42;
      return;
    }

    if (m.role === 'flute' || m.role === 'woodwind') {
      const keyTap = lead && lead.progress < 0.24 ? Math.sin((lead.progress / 0.24) * Math.PI) * 0.42 : 0;
      const breath = active ? Math.sin(t * 2.2 + m.phase) * 0.09 * energy : 0;
      m.leftArm.rotation.set(-0.84 - breath, 0.26, -0.16);
      m.leftForeArm.rotation.set(-0.78, 0, 0);
      m.rightArm.rotation.set(-0.84 - breath, -0.18, 0.28);
      m.rightForeArm.rotation.set(-0.74, 0, 0);
      m.leftFingers.rotation.x = -0.24 - keyTap * 0.85;
      m.rightFingers.rotation.x = -0.24 - keyTap;
      return;
    }

    if (m.role === 'timpani' || m.role === 'percussion') {
      m.spine.rotation.y = m.smoothTimpaniYaw;
      m.leftArm.rotation.set(-0.55 - leftStrike * 0.55, 0.12, -0.12);
      m.leftForeArm.rotation.set(-0.42 + leftStrike * 0.65, 0, 0);
      m.rightArm.rotation.set(-0.55 - rightStrike * 0.55, -0.12, 0.12);
      m.rightForeArm.rotation.set(-0.42 + rightStrike * 0.65, 0, 0);
      return;
    }

    if (m.role === 'harp') {
      const lead = notes[0];
      const pitchNorm = lead ? Math.max(0, Math.min(1, (lead.note - 36) / 60)) : 0.5;
      const pluck = lead && lead.progress < 0.28 ? Math.sin((lead.progress / 0.28) * Math.PI) * 0.34 : 0;
      const sweep = active ? (pitchNorm - 0.5) * 0.45 : 0;
      m.leftArm.rotation.set(-0.88 + sweep - pluck * 0.4, 0.14, -0.22);
      m.rightArm.rotation.set(-0.88 - sweep * 0.8 + pluck * 0.45, -0.14, 0.22);
      m.leftForeArm.rotation.set(-0.62, 0, 0);
      m.rightForeArm.rotation.set(-0.62, 0, 0);
      m.leftFingers.rotation.x = -0.25 - pluck;
      m.rightFingers.rotation.x = -0.25 - pluck;
      return;
    }

    if (m.role === 'choir') {
      const lift = active ? 0.14 + energy * 0.18 : 0.02;
      m.leftArm.rotation.set(-0.62 - lift, 0.28, -0.10);
      m.rightArm.rotation.set(-0.62 - lift, -0.28, 0.10);
      m.leftForeArm.rotation.set(-0.55, 0, 0);
      m.rightForeArm.rotation.set(-0.55, 0, 0);
    }
  }

  private animateAudience(t: number, applauding: boolean): void {
    if (!applauding && Math.floor(t * 15) === Math.floor((t - 0.016) * 15)) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.audienceSeeds.length; i++) {
      const s = this.audienceSeeds[i];
      if (applauding) {
        const clap = Math.abs(Math.sin(t * 13.5 + s.phase * 3.1));
        dummy.position.set(s.x - 0.13 + clap * 0.06, s.y + 0.88 + clap * 0.04, s.z - 0.18);
        dummy.rotation.set(-0.65, s.rotY, 0.32 - clap * 0.28);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this.audienceLeftArmMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(s.x + 0.13 - clap * 0.06, s.y + 0.88 + clap * 0.04, s.z - 0.18);
        dummy.rotation.set(-0.65, s.rotY, -0.32 + clap * 0.28);
        dummy.updateMatrix();
        this.audienceRightArmMesh.setMatrixAt(i, dummy.matrix);
      } else {
        dummy.position.set(s.x - 0.19, s.y + 0.74, s.z - 0.08);
        dummy.rotation.set(0.35, s.rotY, 0.12);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this.audienceLeftArmMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(s.x + 0.19, s.y + 0.74, s.z - 0.08);
        dummy.rotation.set(0.35, s.rotY, -0.12);
        dummy.updateMatrix();
        this.audienceRightArmMesh.setMatrixAt(i, dummy.matrix);
      }

      const headY = s.y + 1.12 + Math.sin(t * 1.1 + s.phase) * 0.008;
      const headRotY = s.rotY + Math.sin(t * 0.35 + s.phase * 2) * 0.08;
      dummy.position.set(s.x, headY, s.z);
      dummy.rotation.set(0, headRotY, 0);
      dummy.scale.set(0.94, 1.05, 0.96);
      dummy.updateMatrix();
      this.audienceHeadMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, headY + 0.015, s.z + 0.01);
      dummy.scale.set(0.98, 1.06, 1.02);
      dummy.updateMatrix();
      this.audienceHairMesh.setMatrixAt(i, dummy.matrix);
    }
    this.audienceLeftArmMesh.instanceMatrix.needsUpdate = true;
    this.audienceRightArmMesh.instanceMatrix.needsUpdate = true;
    this.audienceHeadMesh.instanceMatrix.needsUpdate = true;
    this.audienceHairMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('click', this.onCanvasClick);
    this.conductor.playkit?.dispose();
    for (const cluster of this.clusters.values()) {
      for (const m of cluster.musicians) m.playkit?.dispose();
    }
    this.activeVenue?.dispose();
    for (const tex of Object.values(this.sheetTextures)) tex.dispose();
    this.artTexture.dispose();
    this.woodTex.dispose();
    this.woodRough.dispose();
    this.envMap.dispose();
    this.composer?.dispose();
    this.bokehPass?.dispose();
    this.batcher.dispose();
    this.venueBatcher.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
