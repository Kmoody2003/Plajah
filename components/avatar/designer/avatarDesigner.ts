import {PreviewScale} from '../../../playkit/character/performanceDrive';
/**
 * avatarDesigner.ts — the Plajah Character Designer (first home: Plajah Motorsport Apex).
 *
 * One live body: the neutral MakeHuman base on the Plajah body contract, carrying
 *   • body_<slider>_<min|max> blend shapes (scripts/avatar/makeShapeKit.ts) — the sliders reshape it live, and
 *   • the 37 ARKit face shapes — expressions, blinks and (later) the meeting camera drive the same face.
 * Save will hand the slider values to the export pipeline, which builds the exact body + VRM for Plajah ID.
 *
 * Served by the avatar lab: http://127.0.0.1:4397/avatar-designer.html
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SLIDERS, type SliderValues } from '../../../playkit/avatar/bodyContract';
import { BODY_PRESETS } from '../../../playkit/avatar/presets';
import { AVATAR_STORAGE_KEY, applyBodyShape, normaliseAvatar, type AvatarConfig } from '../../../playkit/avatar/bodyKit';
import { fitSkeleton, type BoneDeltas } from '../../../playkit/avatar/skeletonFit';
import { ContractPoser } from '../../../playkit/avatar/avatarPoser';
import { applySkinTexture, updateLivingSkinPhysiology, type HeadSkin } from '../../../playkit/avatar/skinMaterial';
import { applyEyeLook, updateEyeOpticsLive } from '../../../playkit/avatar/eyeMaterial';
import { refineHead } from '../../../playkit/avatar/headRefine';
import { RealisticTeethRig } from '../../../playkit/avatar/realisticTeeth';
import { FaceDriver } from '../../../playkit/avatar/faceDriver';
import { EMOTIONS, driveSpeechVisemes, fromFacs, type Performance } from '../../../playkit/head/faceRig';
import { AvatarDresser } from '../../../playkit/avatar/wardrobe/dress';
import { REGION } from '../../../playkit/avatar/wardrobe/bodyMap';
import { TEMPLATES, type Slot } from '../../../playkit/avatar/wardrobe/garments';
import { HAIR_STYLES, HAIR_COLORS, BEARD_STYLES, BROW_STYLES } from '../../../playkit/avatar/wardrobe/hair';
import { SCULPT, SCULPT_BY_ID } from '../../../playkit/avatar/sculpt';
import { contextFromUrl, applyContextTheme, tabsForRole, type DesignerTab, type Role } from './context';
import { isPlajahStudioIpLook, partitionLibraryLooks, canLoadLookId, sanitizeCatalogLookSculpt, lookHasVerifiedFaceFit } from './ipAccessPolicy';
import { FaceTools } from './faceTab';
import { HolisticTabsController } from './holisticTabs';
import { mountCharacterBuildCloth, type MountedBuildCloth } from './buildClothMount';
import { exportSceneToHolisticGlb } from './exportGlb';
import { SplatPreviewStage } from './splatPreview';
import { CreaturePreviewStage } from './creaturePreview';
import { CrowdPreviewStage } from './crowdStage';
import { getAnimalActionsForSpecies, type AnimalActionId } from '../../../playkit/avatar/animalMocap';
import { buildProjectedGarmentTextures } from '../../../services/characterRigger/garmentTextureProjector';
import type { PromptCharacterResult } from '../../../services/characterRigger/promptToCharacter';
import { buildPuppet2DRig, Puppet2DDriver } from '../../../services/vtuber/puppet2D';
import { CharacterFoleyRig } from '../../../services/characterRigger/foleyRig';
import { collectRig3DGeometryTelemetry } from '../../../services/characterRigger/agenticInspector';
import { defaultProfileForStyle } from '../../../playkit/avatar/wardrobe/hairEngine';
import { openHairSheetPicker } from './hairSheetPicker';
import type { SheetViewRole } from '../../../services/characterRigger/sheetAnalyzer';
import type { RgbaBuffer } from '../../../services/characterRigger/pipelineClient';
import {
  HOLISTIC_STORAGE_KEY,
  createDefaultHolisticCharacter,
  fromAvatarConfig,
  slidersToHumanTune,
  toAvatarConfig,
  type ActiveMediumPreview,
  type PlajahCharacterDoc,
} from '../../../playkit/character/holisticRig';
import { GARMENTS, ACCESSORIES, LOOKS, GARMENT_BY_ID, ACCESSORY_BY_ID, LOOK_BY_ID, DEFAULT_OUTFIT, type Look, type OutfitSelection } from '../../../playkit/avatar/wardrobe/catalog';
import { WOMAN_CHARACTER_TEMPLATES, WOMAN_TEMPLATE_LOOKS, WOMAN_TEMPLATE_BY_ID, anthropometricsToAnatomy, type WomanCharacterTemplate } from '../../../playkit/avatar/wardrobe/womanTemplates';
import type { EmotionalPerformanceFrame } from '../../../playkit/character/emotionEngine';
import type { ActingDirectorFrame } from '../../../playkit/character/actingDirector';
import {
  CharacterPhysicsBridge,
  derivePoseFleshFeatures,
  type CharacterPhysicsTelemetry,
} from '../../../playkit/character/characterPhysicsBridge';
import {
  CharacterQualityGovernor,
  type CharacterQualityBudget,
  type CharacterQualityMode,
} from '../../../playkit/character/characterQualityTier';
import { applyFacialMicroDetail } from '../../../playkit/character/facialMicroDetail';
import { runMultiCharacterBenchmark } from '../../../playkit/character/gameCharacterDirector';
import {
  ANATOMICAL_BODY_PROFILES,
  BRA_TYPES,
  BRA_TYPE_BY_ID,
  CUP_SIZES,
  CUP_SIZE_BY_ID,
  DEFAULT_ANATOMICAL_SHAPES,
  computeHumanBodyComposition,
  createInitialHumanPhysiology,
  resolveEffectiveAnatomicalShapes,
  stepHumanPhysiology,
  type AnatomicalShapeControls,
  type BraTypeId,
  type CupSizeId,
  type HumanBodyComposition,
  type HumanPhysiologyLiveState,
} from '../../../playkit/character/humanPhysiology';
import { DEFAULT_WIND_ENV, type WindEnvironment } from '../../../playkit/avatar/garmentWind';
import {
  ANIMAL_BASE_LIBRARY,
  ANIMAL_BY_ID,
  type AnimalBaseSpec,
} from '../../../playkit/character/animalLibrary';

// ── state ─────────────────────────────────────────────────────────────────────────────────────────────────────────
type Tab = DesignerTab;
const state = {
  tab: 'looks' as Tab,
  role: 'player' as Role,
  look: 'race-day' as string,
  outfit: { ...DEFAULT_OUTFIT, gear: [...DEFAULT_OUTFIT.gear] } as OutfitSelection,
  sculpt: {} as Record<string, number>,
  faceLook: '' as string,
  /** the player's own face shape (Face tab / 3D head resculpt), over the look's */
  faceShape: null as { v: number[]; d: string; eye?: { L: [number, number, number]; R: [number, number, number]; zOffsetM?: number } } | null,
  /** live head texture projected from an uploaded portrait / head sheet in Capture */
  projectedHead: null as HeadSkin | null,
  sliders: Object.fromEntries(SLIDERS.map((s) => [s.id, s.default])) as Record<string, number>,
  anatomy: { ...DEFAULT_ANATOMICAL_SHAPES } as AnatomicalShapeControls,
  cupSize: 'C' as CupSizeId,
  braType: 'everyday' as BraTypeId,
  gaitForce: 1.0,
  wind: { ...DEFAULT_WIND_ENV } as WindEnvironment,
  anatProfile: '' as string,
  activeAnimalId: '' as string,
  xrayCutaway: 0,
  preset: '' as string,
  skin: '#c68a64',
  iris: '#5a3a22',
  expression: 'neutral',
  view: 'full' as 'full' | 'face' | 'driver',
};
let holisticDoc: PlajahCharacterDoc = createDefaultHolisticCharacter('plajah-character', 'Driver');
let speakingUntil = 0;
let liveFaceChannels: Record<string, number> = {};
let mountedBuildCloth: MountedBuildCloth | null = null;
let puppet2D: Puppet2DDriver | null = null;
const foleyRig = new CharacterFoleyRig();
let splatStage: SplatPreviewStage | null = null;
let creatureStage: CreaturePreviewStage | null = null;
let crowdStage: CrowdPreviewStage | null = null;
let humanComp: HumanBodyComposition = computeHumanBodyComposition(state.sliders, state.sculpt, state.anatomy);
let humanPhys: HumanPhysiologyLiveState = createInitialHumanPhysiology(humanComp);
let liveExertion = 0;
let livePulsePhase = 0;
let liveHeartRateBpm = 64;
const qualityGovernor = new CharacterQualityGovernor('auto');
let latestQualityBudget: CharacterQualityBudget = qualityGovernor.evaluate(2.5);
const physicsBridge = new CharacterPhysicsBridge({ biomechanics: humanComp.softTissue, enableHair: true, enableCloth: true });
let latestPhysicsTelemetry: CharacterPhysicsTelemetry = physicsBridge.getTelemetry();
let latestActingFrame: ActingDirectorFrame | null = null;
let latestWrinkles: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
let inCaptureRender = false;
let lastHudTickMs = 0;
const _gazeTarget = new THREE.Vector3();
const _gazeDir = new THREE.Vector3();
const _gazeRight = new THREE.Vector3();
const _headWorldPos = new THREE.Vector3(0, 1.62, 0);
const _headWorldQuat = new THREE.Quaternion();
const _bodyPosTuple: [number, number, number] = [0, 0.96, 0];
const _headPosTuple: [number, number, number] = [0, 1.62, 0];
const _headRotTuple: [number, number, number, number] = [0, 0, 0, 1];
const _camPosTuple: [number, number, number] = [0, 1.4, 3.0];
const _windTuple: [number, number, number] = [0, 0, 0];

const SKIN_TONES = ['#f6dccb', '#eac3a6', '#dba987', '#c68a64', '#a86d4a', '#8d5638', '#6e3f27', '#55301e', '#3f2316', '#2c1810'];
const IRIS = ['#5a3a22', '#3b2414', '#6b5a2e', '#3d6b3a', '#3a5f7d', '#6f8fa8', '#4a4a4a', '#7a4b2a'];
const EXPRESSIONS: Record<string, Record<string, number>> = {
  neutral: {},
  smile: { mouthSmileLeft: 0.58, mouthSmileRight: 0.58, cheekSquintLeft: 0.42, cheekSquintRight: 0.42, mouthDimpleLeft: 0.20, mouthDimpleRight: 0.20, mouthClose: 0.14 },
  grin: { mouthSmileLeft: 0.72, mouthSmileRight: 0.72, cheekSquintLeft: 0.54, cheekSquintRight: 0.54, jawOpen: 0.19, mouthUpperUpLeft: 0.24, mouthUpperUpRight: 0.24, mouthLowerDownLeft: 0.14, mouthLowerDownRight: 0.14, mouthDimpleLeft: 0.20, mouthDimpleRight: 0.20 },
  surprised: { eyeWideLeft: 0.72, eyeWideRight: 0.72, browInnerUp: 0.78, browOuterUpLeft: 0.65, browOuterUpRight: 0.65, jawOpen: 0.30, mouthFunnel: 0.22 },
  focused: { browDownLeft: 0.6, browDownRight: 0.6, eyeSquintLeft: 0.5, eyeSquintRight: 0.5, mouthPressLeft: 0.5, mouthPressRight: 0.5 },
  angry: { browDownLeft: 1, browDownRight: 1, noseSneerLeft: 0.6, noseSneerRight: 0.6, mouthFrownLeft: 0.5, mouthFrownRight: 0.5 },
  sad: { browInnerUp: 0.9, mouthFrownLeft: 0.8, mouthFrownRight: 0.8 },
  ooh: { mouthPucker: 1, mouthFunnel: 0.5, jawOpen: 0.15 },
  wink: { eyeBlinkLeft: 1, mouthSmileLeft: 0.6, cheekSquintLeft: 0.5 },
  // written in action units (playkit/head/faceRig FACS)
  fear: fromFacs(EMOTIONS.fear), disgust: fromFacs(EMOTIONS.disgust), contempt: fromFacs(EMOTIONS.contempt),
};

// ── layout ────────────────────────────────────────────────────────────────────────────────────────────────────────
const ICONS: Record<Tab, string> = {
  capture: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="12" cy="12" r="3.2"/><path d="M8 5l1.4-2h5.2L16 5"/>',
  looks: '<path d="M12 3l2.2 5.3L20 9l-4.4 3.8L17 18.5 12 15.6 7 18.5l1.4-5.7L4 9l5.8-.7z"/>',
  body: '<circle cx="12" cy="4.5" r="2.2"/><path d="M8 9.5h8l-1 6h-2l-.6 6h-.8l-.6-6H9z"/>',
  face: '<circle cx="12" cy="12" r="8.5"/><path d="M8.6 14.2c1.8 2 5 2 6.8 0"/><path d="M9 9.6h.01M15 9.6h.01"/>',
  skin: '<path d="M12 3c3.5 4.2 6 7.4 6 10.4A6 6 0 0 1 6 13.4C6 10.4 8.5 7.2 12 3z"/>',
  hair: '<path d="M5 14c0-6 3.2-9.5 7-9.5s7 3.5 7 9.5"/><path d="M5 14c0 3 1 5.5 2.5 6.5M19 14c0 3-1 5.5-2.5 6.5"/><path d="M8 8.5c2 1.6 6 1.6 8 0"/>',
  outfit: '<path d="M8.5 3.5 12 6l3.5-2.5L20 7l-2.2 3.6L16 9.6V20.5H8V9.6l-1.8 1L4 7z"/>',
  gear: '<circle cx="7.5" cy="14" r="3.2"/><circle cx="16.5" cy="14" r="3.2"/><path d="M10.7 14h2.6M4.3 13l1.5-4h12.4l1.5 4"/>',
  story: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5z"/><path d="M8 7.5h8M8 11.5h6M8 15.5h5"/>',
  voice: '<path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M8.5 21h7"/>',
  rig: '<circle cx="12" cy="5" r="2"/><path d="M12 7v6M7 10l5 1 5-1M12 13l-3.5 7M12 13l3.5 7"/>',
  export: '<path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
};
const TAB_LABEL: Record<Tab, string> = {
  capture: 'Capture', looks: 'Looks', body: 'Body', face: 'Face', skin: 'Skin', hair: 'Hair',
  outfit: 'Cloth', gear: 'Gear', story: 'Story', voice: 'Voice', rig: 'Rig', export: 'Export',
};
const FIGURE = '<svg viewBox="0 0 40 80"><circle cx="20" cy="9" r="7"/><path d="M9 20h22l-3 26h-4l-1.5 30h-5L16 46h-4z"/></svg>';

const ctx = contextFromUrl();
state.role = ctx.role;
const reqTab = new URLSearchParams(location.search).get('tab') as Tab | null;
if (reqTab && ctx.tabs.includes(reqTab)) state.tab = reqTab;
else if (!ctx.tabs.includes(state.tab)) state.tab = ctx.tabs[0];
applyContextTheme(ctx);
const app = document.getElementById('app')!;
const renderRailButtons = () => tabsForRole(state.role).map((t) =>
  `<button class="ad-tab" role="tab" data-tab="${t}" aria-selected="${t === state.tab}"><svg viewBox="0 0 24 24">${ICONS[t]}</svg>${TAB_LABEL[t]}</button>`).join('');

app.innerHTML = `
<svg width="0" height="0" style="position:absolute"><defs><linearGradient id="ad-brand" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="${ctx.accent[0]}"/><stop offset="1" stop-color="${ctx.accent[1]}"/></linearGradient></defs></svg>
<div class="ad">
  <div class="ad-viewport" id="vp"><div class="ad-glow"></div><div class="ad-stage-2d" id="stage2d"><canvas id="cv2d" width="420" height="580"></canvas></div><div class="ad-loading" id="loading">Building your body…</div></div>
  <div class="ad-top">
    <div class="ad-mark"></div>
    <div class="ad-title"><small>${ctx.product}</small><strong>${ctx.title}</strong></div>
    <div class="ad-pill-group" role="group" aria-label="Medium">
      <button class="ad-pill" data-medium-mode="3d_layered" aria-pressed="true">3D</button>
      <button class="ad-pill" data-medium-mode="2d_rig" aria-pressed="false">2D</button>
    </div>
    <div class="ad-pill-group" role="group" aria-label="Mode">
      <button class="ad-pill" data-role-mode="player" aria-pressed="${state.role === 'player'}">Simple</button>
      <button class="ad-pill" data-role-mode="creator" aria-pressed="${state.role !== 'player'}">Pro Forge</button>
    </div>
    <div class="ad-spacer"></div>
    <div class="ad-pill-group" role="group" aria-label="Render Quality">
      <button class="ad-pill" data-quality-mode="in_game" aria-pressed="false" title="High-FPS In-Game LOD &amp; budget">Game FPS</button>
      <button class="ad-pill" data-quality-mode="auto" aria-pressed="true" title="Adaptive 60+ FPS governor">Auto</button>
      <button class="ad-pill" data-quality-mode="cutscene" aria-pressed="false" title="Cutscene MetaHuman Ultra fidelity &amp; cinema lighting">Cutscene</button>
    </div>
    <input class="ad-name" id="name" value="Driver" maxlength="24" aria-label="Character name" />
  </div>
  <nav class="ad-rail" id="rail" role="tablist">${renderRailButtons()}</nav>
  <section class="ad-panel"><header id="ph"></header><div class="ad-scroll" id="pb"></div></section>
  <div class="ad-bottom">
    <div class="ad-views">${[['full', 'Full body'], ['face', 'Face'], ['driver', 'Driver']].map(([v, l]) =>
      `<button class="ad-view" data-view="${v}" aria-pressed="${v === state.view}">${l}</button>`).join('')}</div>
    <div class="ad-views" title="See hair springs, cloth and soft body move">${[['still', 'Still'], ['walk', 'Walk'], ['run', 'Run'], ['jump', 'Jump']].map(([v, l]) =>
      `<button class="ad-view" data-motion="${v}" aria-pressed="${v === 'still'}">${l}</button>`).join('')}</div>
    <div class="ad-views" title="Studio cinema lookdev lighting">${[['portrait', 'Portrait'], ['golden', 'Golden'], ['daylight', 'Daylight'], ['stage', 'Stage']].map(([v, l]) =>
      `<button class="ad-view" data-light-preset="${v}" aria-pressed="${v === 'portrait'}">${l}</button>`).join('')}</div>
    <div class="ad-spacer"></div><span class="ad-stat" id="stat"></span>
  </div>
  <div class="ad-cta">
    <button class="ad-btn" id="save">Save rig</button>
    <button class="ad-btn ad-btn--brand" id="drive">${ctx.id === 'apex' ? 'Drive in Apex' : 'Use Character'}</button>
  </div>
</div>
<div class="ad-toast" id="toast"></div>`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let toastTimer = 0;
function toast(msg: string) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => t.classList.remove('show'), 3800);
}

// ── 3D ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const vp = $('vp');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
const previewScale=new PreviewScale();
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
vp.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020202);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;

const key = new THREE.DirectionalLight(0xfff1e6, 1.9);
key.position.set(1.6, 3.2, 2.4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -1.5; key.shadow.camera.right = 1.5; key.shadow.camera.top = 2.4; key.shadow.camera.bottom = -0.3;
key.shadow.bias = -0.0004; key.shadow.radius = 4;
scene.add(key);
const rimL = new THREE.DirectionalLight(0xb44ad9, 0.55); rimL.position.set(-2.5, 2.2, -2.2); scene.add(rimL);
const rimR = new THREE.DirectionalLight(0xff2f7d, 0.35); rimR.position.set(2.6, 1.4, -2.4); scene.add(rimR);
// Dimensional studio beauty fill & warm reflector bounce so faces, eyes, teeth & cloth look sculpted and luminous
const fill = new THREE.DirectionalLight(0xeaf2ff, 0.78); fill.position.set(-2.2, 2.0, 2.3); scene.add(fill);
const bounce = new THREE.DirectionalLight(0xffe9d8, 0.38); bounce.position.set(0.15, 0.35, 1.9); scene.add(bounce);
type LightingPresetId = 'portrait' | 'golden' | 'daylight' | 'stage';
const LIGHTING_PRESETS: Record<LightingPresetId, {
  keyCol: number; keyInt: number; keyPos: [number, number, number];
  fillCol: number; fillInt: number;
  bounceCol: number; bounceInt: number;
  rimLCol: number; rimLInt: number;
  rimRCol: number; rimRInt: number;
  envInt: number; exposure: number;
}> = {
  portrait: { keyCol: 0xfff3e8, keyInt: 1.95, keyPos: [1.55, 3.05, 2.45], fillCol: 0xe8f1ff, fillInt: 0.78, bounceCol: 0xffe8d6, bounceInt: 0.38, rimLCol: 0xc27ce6, rimLInt: 0.58, rimRCol: 0xff6b9d, rimRInt: 0.36, envInt: 0.44, exposure: 0.94 },
  golden: { keyCol: 0xffcfa0, keyInt: 2.25, keyPos: [2.4, 2.15, 1.95], fillCol: 0x9ec0f0, fillInt: 0.62, bounceCol: 0xffb984, bounceInt: 0.48, rimLCol: 0xff924c, rimLInt: 0.72, rimRCol: 0x7b5cd6, rimRInt: 0.34, envInt: 0.42, exposure: 0.96 },
  daylight: { keyCol: 0xfffbf4, keyInt: 2.05, keyPos: [1.1, 3.6, 2.3], fillCol: 0xdcecff, fillInt: 0.92, bounceCol: 0xf0ece6, bounceInt: 0.42, rimLCol: 0xe4f0ff, rimLInt: 0.45, rimRCol: 0xfff5e8, rimRInt: 0.35, envInt: 0.58, exposure: 0.95 },
  stage: { keyCol: 0xfff0e4, keyInt: 1.85, keyPos: [1.6, 3.2, 2.4], fillCol: 0xd8c8ff, fillInt: 0.44, bounceCol: 0xffd2e0, bounceInt: 0.24, rimLCol: 0xb44ad9, rimLInt: 0.88, rimRCol: 0xff2f7d, rimRInt: 0.62, envInt: 0.36, exposure: 0.91 },
};
let activeLightingPreset: LightingPresetId = 'portrait';
function setLightingPreset(id: LightingPresetId) {
  if (!(id in LIGHTING_PRESETS)) return;
  activeLightingPreset = id;
  const p = LIGHTING_PRESETS[id];
  key.color.setHex(p.keyCol);
  key.position.set(p.keyPos[0], p.keyPos[1], p.keyPos[2]);
  fill.color.setHex(p.fillCol);
  bounce.color.setHex(p.bounceCol);
  rimL.color.setHex(p.rimLCol);
  rimR.color.setHex(p.rimRCol);
  document.querySelectorAll<HTMLButtonElement>('[data-light-preset]').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.lightPreset === id)),
  );
}
splatStage = new SplatPreviewStage(scene);
creatureStage = new CreaturePreviewStage(scene);
crowdStage = new CrowdPreviewStage(scene);

// floor: a soft spotlit disc and a thin brand ring
const floorTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  grd.addColorStop(0, 'rgba(60,46,72,1)'); grd.addColorStop(0.55, 'rgba(22,16,28,1)'); grd.addColorStop(1, 'rgba(2,2,2,1)');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const floor = new THREE.Mesh(new THREE.CircleGeometry(2.4, 96), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.92 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.635, 128), new THREE.MeshBasicMaterial({ color: new THREE.Color(ctx.accent[1]), transparent: true, opacity: 0.55 }));
ring.rotation.x = -Math.PI / 2; ring.position.y = 0.002; scene.add(ring);

const camera = new THREE.PerspectiveCamera(30, 1, 0.03, 140);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
controls.minDistance = 0.35; controls.maxDistance = 28; controls.maxPolarAngle = Math.PI * 0.62;

const VIEWS = {
  full: { target: new THREE.Vector3(0, 0.92, 0), pos: new THREE.Vector3(0.9, 1.25, 4.1) },
  face: { target: new THREE.Vector3(0, 1.6, 0), pos: new THREE.Vector3(0.18, 1.63, 0.72) },
  driver: { target: new THREE.Vector3(0, 1.3, 0), pos: new THREE.Vector3(-0.95, 1.35, 1.25) },
};
let camGoal: { target: THREE.Vector3; pos: THREE.Vector3 } | null = null;
function frameActiveAnimal(instant = false) {
  const b = creatureStage?.getWorldBounds();
  if (!b) return;
  const projW = b.size.z * 0.76 + b.size.x * 0.68;
  const projH = b.size.y;
  const dist = Math.max(0.95, (projH * 0.60) / 0.268, (projW * 0.58) / 0.195);
  const goal = {
    pos: new THREE.Vector3(b.center.x + dist * 0.72, b.center.y + b.size.y * 0.12, b.center.z + dist * 0.68),
    target: new THREE.Vector3(b.center.x, b.center.y, b.center.z + b.size.z * 0.04),
  };
  if (instant) {
    controls.target.copy(goal.target);
    camera.position.copy(goal.pos);
    camGoal = null;
  } else {
    camGoal = goal;
  }
}

function setView(v: keyof typeof VIEWS, instant = false) {
  state.view = v;
  if (v === 'full' && creatureStage?.active) {
    frameActiveAnimal(instant);
    document.querySelectorAll<HTMLButtonElement>('.ad-view').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
    return;
  }
  const head = headHeight();
  const goal = { target: VIEWS[v].target.clone(), pos: VIEWS[v].pos.clone() };
  if (v === 'face') {
    goal.target.y = head;
    goal.pos.y = head + 0.03;
  } else if (v === 'full') {
    const totalH = Math.max(1.38, Math.min(2.35, head + 0.14));
    const scale = totalH / 1.72;
    goal.target.y = totalH * 0.52;
    goal.pos.set(0.92 * scale, totalH * 0.72, 4.18 * scale);
  } else if (v === 'driver') {
    const scale = Math.max(0.84, Math.min(1.28, (head + 0.14) / 1.72));
    goal.target.y = 1.30 * scale;
    goal.pos.y = 1.35 * scale;
  }
  if (instant) { controls.target.copy(goal.target); camera.position.copy(goal.pos); camGoal = null; } else camGoal = goal;
  document.querySelectorAll<HTMLButtonElement>('.ad-view').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
}

function resize() {
  const w = vp.clientWidth, h = vp.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // keep the figure centred in the space left of the panel
  camera.setViewOffset(w, h, w > 900 ? 150 : 0, 0, w, h);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ── the body ─────────────────────────────────────────────────────────────────────────────────────────────────────
let sceneRoot: THREE.Object3D | null = null;
let dresser: AvatarDresser | null = null;
let boneDeltas: BoneDeltas | null = null;
let eyeMeshes: THREE.Mesh[] = [];
let skinMat: THREE.MeshPhysicalMaterial | null = null;
let shapeNames: string[] = [];
let face: FaceDriver | null = null;
let teethRig: RealisticTeethRig | null = null;
/** the look's own solved expression clip, when it is playing */
let perfLook = '';
const perfCache = new Map<string, Promise<Performance | null>>();
const performanceOf = (): string | null => (state.faceLook ? LOOK_BY_ID.get(state.faceLook)?.performance ?? null : null);
async function togglePerformance() {
  if (!face) return;
  if (perfLook) { perfLook = ''; face.play(null); renderPanel(); return; }
  const file = performanceOf(), look = state.faceLook;
  if (!file) return;
  if (!perfCache.has(file)) perfCache.set(file, fetch(`/games/apex/avatar/performances/${file}`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const p = await perfCache.get(file)!;
  if (!p || state.faceLook !== look) return;
  perfLook = look; state.expression = 'neutral'; face.play(p, true); renderPanel();
  if (state.view === 'full') setView('face');
}

const morphMeshes = (): THREE.Mesh[] => (dresser ? dresser.morphMeshes() : []);
function setMorph(name: string, v: number) {
  for (const m of morphMeshes()) {
    const i = m.morphTargetDictionary![name];
    if (i !== undefined) m.morphTargetInfluences![i] = v;
  }
}

/** Sliders: blend shapes move at once (clothes follow, they carry the same shapes); the skeleton, hair and gear are
 *  rebuilt for the new body a moment after the slider stops. */
let pendingLikeness: { v: number[]; d: string; eye?: { L: [number, number, number]; R: [number, number, number] } } | null = null;
let pendingHair: { hair: string; v: number[]; t: string } | null = null;
const likenessNow = () => {
  if (pendingLikeness) return pendingLikeness;
  if (state.faceShape) return state.faceShape;
  const fl = state.faceLook ? LOOK_BY_ID.get(state.faceLook) : null;
  return fl && lookHasVerifiedFaceFit(fl) ? fl.likeness ?? null : null;
};
const faceTintNow = () => null;
const headSkinNow = () => state.projectedHead ?? (state.faceLook ? LOOK_BY_ID.get(state.faceLook)?.head ?? null : null);

function syncBodyComposition() {
  const effectiveShapes = resolveEffectiveAnatomicalShapes(state.anatomy, state.sliders.sex, state.cupSize, state.braType);
  dresser?.setAnatomicalShapes(effectiveShapes);
  humanComp = computeHumanBodyComposition(state.sliders, state.sculpt, effectiveShapes, {
    cupSize: state.cupSize,
    braType: state.braType,
  });
  dresser?.applySoftTissueBiomechanics(humanComp.softTissue);
  physicsBridge.applyBiomechanics(humanComp.softTissue);
  const el = document.getElementById('anat-comp-summary');
  if (el) {
    const st = humanComp.softTissue;
    const chestDesc = st.chestMode === 'male_pectoral'
      ? `Male Pecs ${st.breastFreqHz}Hz (${st.breastMassGrams}g)`
      : `Cup ${state.cupSize} (${st.breastMassGrams}g) · ${BRA_TYPE_BY_ID[state.braType].label} (-${st.breastBounceReductionPct}% bounce)`;
    el.innerHTML = `
      <div class="ad-metric"><span>Stature &amp; Mass</span><b>${humanComp.heightCm} cm · ${humanComp.weightKg} kg · BMI ${humanComp.bmi}</b></div>
      <div class="ad-metric"><span>Composition</span><b>${humanComp.bodyFatPct}% fat · ${humanComp.leanMuscleKg} kg lean · WHR ${humanComp.waistToHipRatio}</b></div>
      <div class="ad-metric"><span>Somatotype &amp; BMR</span><b>${humanComp.somatotype} · ${humanComp.bmrKcal} kcal/d</b></div>
      <div class="ad-metric"><span>Chest / Support</span><b>${chestDesc}</b></div>
      <div class="ad-metric"><span>Flesh Physics</span><b>Chest ${st.breastFreqHz}Hz · Glutes ${st.gluteFreqHz}Hz · Thighs ${st.thighFreqHz}Hz · Calves ${st.calfFreqHz}Hz</b></div>
    `;
  }
}

function setXRayCutaway(amount: number) {
  const amt = Math.max(0, Math.min(0.85, amount));
  state.xrayCutaway = amt;
  holisticTabs.physXRay = amt;
  dresser?.setXRayCutaway(amt);
  creatureStage?.setXRayCutaway(amt);
}

function applyBody() {
  applyBodyShape(morphMeshes() as any, state.sliders, state.sculpt);   // playkit/avatar/bodyKit: the same mapping the games use
  poser?.setBodyPosture(state.sliders, state.sculpt);
  syncBodyComposition();
  scheduleRedress();
}
let redressTimer = 0;
function scheduleRedress(delay = 160) { clearTimeout(redressTimer); redressTimer = window.setTimeout(redress, delay); }
// ── motion preview: the same procedural walk the games use, in place, so hair springs, cloth and soft body move ──
let poser: ContractPoser | null = null;
let motion: 'still' | 'walk' | 'run' | 'jump' = 'still';
let mPhase = 0, mClock = 0, mAir = 0, mVy = 0, lastStepIdx = -1;
const liveWindVec = new THREE.Vector3();

function computeViewerWindVec(nowSec: number): THREE.Vector3 {
  const rad = (state.wind.directionDeg * Math.PI) / 180;
  const gust = state.wind.gustiness > 0.01
    ? 1 + state.wind.gustiness * (0.45 * Math.sin(nowSec * 1.35) + 0.30 * Math.sin(nowSec * 3.1 + 1.1))
    : 1;
  const spd = Math.max(0, state.wind.speedMs * Math.max(0.25, gust));
  return liveWindVec.set(Math.cos(rad) * spd, 0.14 * spd * state.wind.gustiness * Math.sin(nowSec * 2.2), Math.sin(rad) * spd);
}
function setMotion(m: typeof motion) {
  if (m !== motion) poser?.startTransition(0.20);
  motion = m;
  if (m !== 'still') foleyRig.unlockAudio();
  else foleyRig.reset();
  creatureStage?.setAnimalAction(null);
  if (creatureStage?.active && state.tab === 'looks') renderPanel();
  document.querySelectorAll<HTMLButtonElement>('[data-motion]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.motion === m)));
  if (m === 'still' && poser && sceneRoot) {
    poser.idle(mClock);
    poser.applyTransition(0);
    sceneRoot.position.y = poser.groundOffsetY();
  }
}
const _AX = new THREE.Vector3(1, 0, 0), _AY = new THREE.Vector3(0, 1, 0), _AZ = new THREE.Vector3(0, 0, 1);

function stepMotion(dt: number, talkLevel = 0, emoFrame: EmotionalPerformanceFrame | null = null) {
  if (!poser || !sceneRoot) return;
  mClock += dt;
  const springs = dresser?.springs;
  const storyMotion = holisticTabs.currentStoryMotionProfile();
  if (motion === 'still') {
    if (!noBlink) {
      // MetaHuman living breathing idle + Story poise/openness + Plajah Emotional Performance acting + layered speech beat gestures
      poser.idle(mClock, {
        energy: emoFrame ? 0.72 + emoFrame.bodyActing.breathDepth * 0.75 : 1.0,
        breathRate: emoFrame ? emoFrame.bodyActing.breathRateHz * Math.PI * 2 : 1.45,
        poise: storyMotion.idlePoise,
        openness: storyMotion.idleOpenness,
      });
      const actLevel = Math.max(talkLevel, emoFrame ? emoFrame.bodyActing.gestureIntensity * 0.42 : 0);
      if (actLevel > 0.06) {
        const gestureWeight = Math.min(1, talkLevel > 0.04 ? talkLevel * 1.5 : (emoFrame?.bodyActing.gestureIntensity ?? 0) * 0.55);
        poser.blendUpperBody(gestureWeight, () => {
          poser!.speechGesture({
            t: mClock,
            level: actLevel,
            talk: talkLevel > 0.04 ? 1 : 0.75,
            side: emoFrame?.bodyActing.gestureStyle === 'guarded_inward' ? 'left' : 'both',
            intensity: emoFrame ? 0.45 + emoFrame.bodyActing.gestureIntensity * 0.55 : 0.82,
          });
        });
      }
      if (emoFrame) {
        poser.applyEmotionalPosture({
          gestureStyle: emoFrame.bodyActing.gestureStyle,
          valence: emoFrame.vad.valence,
          arousal: emoFrame.vad.arousal,
          dominance: emoFrame.vad.dominance,
          shoulderTension: emoFrame.bodyActing.shoulderTension,
          leanForwardRad: emoFrame.bodyActing.leanForwardRad,
          gestureIntensity: emoFrame.bodyActing.gestureIntensity,
          breathDepth: emoFrame.bodyActing.breathDepth,
          preBreathAmount: latestActingFrame?.preBreathAmount ?? 0,
        }, mClock, 1.0);
        poser.expressiveHandPose(emoFrame.bodyActing.gestureStyle, emoFrame.bodyActing.gestureIntensity, mClock);
        poser.turn('neck', _AY, emoFrame.headPose.yaw * 0.35);
        poser.turn('head', _AY, emoFrame.headPose.yaw * 0.65);
        poser.turn('head', _AX, emoFrame.headPose.pitch);
        poser.turn('head', _AZ, emoFrame.headPose.roll);
      }
      poser.applyTransition(dt);
      const wantY = poser.groundOffsetY();
      sceneRoot.position.y += (wantY - sceneRoot.position.y) * Math.min(1, dt * 14);
      sceneRoot.position.x += (0 - sceneRoot.position.x) * Math.min(1, dt * 12);
      if (springs) {
        const vw = computeViewerWindVec(mClock);
        springs.wind.set(vw.x * 0.55, vw.y * 0.45, vw.z * 0.55);
      }
    }
    return;
  }
  const run = motion === 'run', speed = motion === 'walk' ? 1.4 : motion === 'run' ? 4.4 : 0;
  const gait = holisticTabs.activeGaitMetrics;
  // Natural human cadence: ~110 steps/min (5.75 rad/s) for walk (or captured studio gait cadence), ~168 steps/min (8.80 rad/s) for run
  const walkRate = gait ? Math.max(4.4, Math.min(7.2, (gait.cadenceHz / 1.85) * 5.75)) : 5.75;
  mPhase += dt * (speed > 0.05 ? (run ? 8.80 : walkRate) : 0);
  // Real heel-strike detection: propagates ground-reaction shockwaves through Calves (tremor) -> Thighs -> Glutes L/R -> Belly -> Chest L/R!
  if (motion === 'walk' || motion === 'run') {
    const stepIdx = Math.floor((mPhase + 0.35) / Math.PI);
    if (stepIdx !== lastStepIdx) {
      lastStepIdx = stepIdx;
      const strikeSide: 'left' | 'right' = stepIdx % 2 === 0 ? 'left' : 'right';
      const impactG = (run ? 1.65 : 0.90) * state.gaitForce;
      dresser?.soft?.footStrike(strikeSide, impactG);
      physicsBridge.injectFootStrike(strikeSide, impactG);
    }
  }
  let landed = false;
  if (motion === 'jump') {                 // hop every 1.4 s
    if (mAir === 0 && mClock % 1.4 < dt) { mVy = 3.4 + 0.45 * state.gaitForce; mAir = 1; }
    if (mAir) {
      mVy -= 9.81 * dt;
      sceneRoot.position.y += mVy * dt;
      if (sceneRoot.position.y <= 0) {
        sceneRoot.position.y = 0;
        mAir = 0;
        landed = true;
        dresser?.soft?.footStrike('both', 1.95 * state.gaitForce);
        physicsBridge.injectFootStrike('both', 1.95 * state.gaitForce);
      }
    }
  }
  const forceAmp = 0.78 + 0.22 * state.gaitForce;
  const amp = (run ? 0.94 : motion === 'walk' ? (gait ? Math.max(0.62, Math.min(1.0, 0.65 + gait.armSwing * 0.45)) : 0.80) : 0) * Math.min(1.18, forceAmp);
  poser.walk({ phase: mPhase, amp, run, air: mAir, speed, t: mClock, sex: state.sliders.sex, gaitStyle: storyMotion.gaitStyle });
  if ((talkLevel > 0.04 || (emoFrame && emoFrame.bodyActing.gestureIntensity > 0.55)) && motion === 'walk') {
    // Layered upper-body speaking & emotional gestures seamlessly blended over lower-body walking locomotion!
    const w = talkLevel > 0.04 ? Math.min(0.75, talkLevel * 1.15) : Math.min(0.45, (emoFrame?.bodyActing.gestureIntensity ?? 0) * 0.55);
    poser.blendUpperBody(w, () => {
      poser!.speechGesture({ t: mClock, level: Math.max(talkLevel, 0.35), talk: 1, side: 'left', intensity: 0.70 });
    });
  }
  if (emoFrame && (motion === 'walk' || motion === 'run')) {
    poser.applyEmotionalPosture({
      gestureStyle: emoFrame.bodyActing.gestureStyle,
      valence: emoFrame.vad.valence,
      arousal: emoFrame.vad.arousal,
      dominance: emoFrame.vad.dominance,
      shoulderTension: emoFrame.bodyActing.shoulderTension,
      leanForwardRad: emoFrame.bodyActing.leanForwardRad,
      gestureIntensity: emoFrame.bodyActing.gestureIntensity,
      breathDepth: emoFrame.bodyActing.breathDepth,
      preBreathAmount: latestActingFrame?.preBreathAmount ?? 0,
    }, mClock, motion === 'run' ? 0.40 : 0.68);
    if (motion === 'walk') poser.expressiveHandPose(emoFrame.bodyActing.gestureStyle, emoFrame.bodyActing.gestureIntensity * 0.85, mClock);
    poser.turn('head', _AY, emoFrame.headPose.yaw * 0.55);
    poser.turn('head', _AX, emoFrame.headPose.pitch * 0.75);
    poser.turn('head', _AZ, emoFrame.headPose.roll * 0.75);
  }
  poser.applyTransition(dt);
  if (motion !== 'jump') {
    // Grounded stance foot lock + subtle athletic double-float spring arc during run + gentle lateral weight shift on walk
    const u = ((mPhase / (Math.PI * 2)) % 1 + 1) % 1;
    const runFloat = run ? Math.max(0, Math.sin((u * 2 - 0.16) * Math.PI * 2)) * 0.028 : 0;
    const wantY = poser.groundOffsetY() + runFloat;
    const swayAmp = gait ? 0.016 * (0.65 + gait.hipSway * 0.85) : 0.016;
    const wantX = motion === 'walk' ? Math.sin(u * Math.PI * 2) * swayAmp : 0;
    sceneRoot.position.y += (wantY - sceneRoot.position.y) * Math.min(1, dt * 20);
    sceneRoot.position.x += (wantX - sceneRoot.position.x) * Math.min(1, dt * 14);
  } else {
    sceneRoot.position.x += (0 - sceneRoot.position.x) * Math.min(1, dt * 12);
  }
  // Real aerodynamic hair airflow opposing locomotion velocity + viewer wind tunnel vector!
  if (springs) {
    const airDrag = run ? -6.5 : motion === 'walk' ? -2.2 : -0.8;
    const vw = computeViewerWindVec(mClock);
    springs.wind.set(
      Math.sin(mPhase) * (run ? 1.1 : 0.45) + vw.x * 0.65,
      (mAir ? -mVy * 0.9 : 0.25 * Math.sin(mPhase * 2)) + vw.y * 0.45,
      airDrag + vw.z * 0.65,
    );
  }
  foleyRig.step(dt, { phase: mPhase, speed: speed * (0.75 + 0.25 * state.gaitForce), landed }, holisticDoc.voice.foley);
}

function redress() {
  if (poser) poser.begin();
  if (dresser) teethRig?.restoreRawBodyTeeth(dresser.body);
  dresser?.setLikeness(likenessNow());
  if (dresser) { const fl = state.faceLook ? LOOK_BY_ID.get(state.faceLook) : null; dresser.paintedHair = (fl?.head && fl.head.paintedScalp !== false) ? fl.outfit.hair : null; }
  if (dresser) dresser.hairShape = pendingHair ?? null;                // legacy lookFits hairShape blobs disabled so AAA hair engine stays clean
  if (!sceneRoot || !dresser) return;
  // Apply current body + sculpt morphs BEFORE building BodyMap / hair / garments so skull snapping sees exact morphed geometry!
  applyBodyShape(dresser.morphMeshes() as any, state.sliders, state.sculpt);
  fitSkeleton(sceneRoot, state.sliders, boneDeltas, state.sculpt);
  poser?.setBodyPosture(state.sliders, state.sculpt);
  poser?.recalibrateGround();
  dresser.apply(state.outfit, state.skin, state.sliders, state.sculpt);
  teethRig?.hideRawBodyTeeth(dresser.body);
  applyIris();
  dresser.windEnv = { ...state.wind };
  syncBodyComposition();
  if (state.xrayCutaway > 0.02) dresser.setXRayCutaway(state.xrayCutaway);
  void applySkinTexture(dresser.map!, state.sliders, state.skin, undefined, faceTintNow(), headSkinNow()).catch((e) => console.warn('[skin]', e));
  applyBodyShape(dresser.morphMeshes() as any, state.sliders, state.sculpt);
  teethRig?.syncFromBody(dresser.body);
  if (motion === 'still' && poser) { poser.idle(mClock); sceneRoot.position.y = poser.groundOffsetY(); }
  if (holisticDoc.mediums.activePreview === '3d_splat' && splatStage && sceneRoot && !holisticDoc.mediums.splatRef) {
    sceneRoot.visible = true;
    splatStage.showFromScene(sceneRoot);
    sceneRoot.visible = false;
  }
  updateStat();
}

/** Eye height of the body as it is now shaped (measured on the morphed eyeball). */
function headHeight() {
  const eye = eyeMeshes[0] as THREE.SkinnedMesh | undefined;
  if (!eye) return 1.6;
  const p = new THREE.Vector3(), sum = new THREE.Vector3();
  const n = eye.geometry.getAttribute('position').count;
  for (let i = 0; i < n; i += 97) { (eye as any).getVertexPosition(i, p); sum.add(p); }
  sum.divideScalar(Math.ceil(n / 97));
  eye.localToWorld(sum);
  return sum.y - 0.02;
}

function applySkin() { if (dresser?.map) void applySkinTexture(dresser.map, state.sliders, state.skin, undefined, faceTintNow(), headSkinNow()).catch((e) => console.warn('[skin]', e)); }

function applyIris() { applyEyeLook(eyeMeshes, { iris: state.iris, sclera: headSkinNow()?.sclera }); }

function updateStat() {
  if (creatureStage?.active && creatureStage.lastStats) {
    const s = creatureStage.lastStats;
    const ani = creatureStage.activeAnimal;
    if (ani && s.triangles === 0) {
      $('stat').textContent = `Loading ${s.name} CC0 sculpted base mesh…`;
      $('stat').dataset.debug = creatureStage.getDebugSummary();
      return;
    }
    const extra = ani
      ? ` · ${ani.physiology.weightKg}kg · ${ani.physiology.restingBpm}–${ani.physiology.maxBpm} BPM · ${creatureStage.organs.organCount} internal organs`
      : ` · ${creatureStage.organs.organCount} internal organs`;
    const furInfo = ani
      ? ` · ${s.furShells} fur shells${s.groomCards ? ` · ${s.groomCards} AAA hair cards` : ''} · mocap: ${creatureStage.getAnimalAction(motion)}`
      : '';
    $('stat').textContent = `${ani ? 'Animal (CC0 GLB)' : 'Argilla'} ${s.name}${extra}${furInfo} · ${s.triangles.toLocaleString()} tris · ${s.bones} bones (${s.buildMs}ms)`;
    $('stat').dataset.debug = creatureStage.getDebugSummary();
    return;
  }
  const meshes = morphMeshes();
  const verts = meshes.reduce((a, m) => a + m.geometry.getAttribute('position').count, 0);
  const clothStat = mountedBuildCloth
    ? ` · Build Cloth: ${mountedBuildCloth.garmentCount} pcs (${mountedBuildCloth.verts.toLocaleString()} pts, ${mountedBuildCloth.backend.toUpperCase()})`
    : '';
  const govM = qualityGovernor.getMetrics();
  const modeTag = latestQualityBudget.mode === 'cutscene' ? 'CUTSCENE ULTRA' : latestQualityBudget.mode === 'in_game' ? 'IN-GAME FPS' : 'AUTO';
  const phyTag = `${latestPhysicsTelemetry.backend.toUpperCase()} (${latestPhysicsTelemetry.fleshLod})`;
  const crowdTag = crowdStage?.active && crowdStage.lastTelemetry ? ` · Crowd ${crowdStage.lastTelemetry.visibleAgents}/${crowdStage.lastTelemetry.totalAgents} (9 draws)` : '';
  $('stat').textContent = `${govM.fps} FPS (${govM.frameMs.toFixed(1)}ms) · ${modeTag} · Physics ${phyTag}${crowdTag} · ${verts.toLocaleString()} verts${clothStat} · ${humanComp.heightCm}cm / ${humanComp.weightKg}kg`;
  if (crowdStage?.active && crowdStage.lastTelemetry) {
    const snap = crowdStage.getSnapshot();
    const tel = crowdStage.lastTelemetry;
    const e1 = document.getElementById('ad-crowd-stage4');
    if (e1) e1.textContent = `${tel.visibleAgents}/${tel.totalAgents} vis · ${snap.drawCalls} draw calls · ${Math.round(snap.gpuBufferBytes / 1024)} KB GPU`;
    const e2 = document.getElementById('ad-crowd-lod');
    if (e2) e2.textContent = `T0:${tel.lodCounts[0]} · T1:${tel.lodCounts[1]} · T2:${tel.lodCounts[2]} · T3:${tel.lodCounts[3]} · ${tel.stepCpuMs.toFixed(2)} ms`;
    const e3 = document.getElementById('ad-crowd-states');
    if (e3) e3.textContent = `Walk ${tel.stateCounts.walk} · Run ${tel.stateCounts.run} · Cheer ${tel.stateCounts.cheer} · Flee ${tel.stateCounts.flee} · Idle ${tel.stateCounts.idle}`;
  }
}

async function loadBody() {
  const readKit = async (url:string) => {
    const response=await fetch(url);
    if(!response.ok) throw Error('Missing character kit at '+url);
    const config=await response.json();
    if(!config?.body || !Array.isArray(config.shapes)) throw Error('Invalid character kit');
    return config;
  };
  const loader=new GLTFLoader();
  const {kit,gltf}=await (async()=>{
    try {
      const kit=await readKit('/__kit/kit.json');
      return {kit,gltf:await loader.loadAsync('/__kit/'+kit.body)};
    } catch (error) {
      console.warn('[avatar] Loading the bundled body kit',error);
      const kit=await readKit('/games/apex/avatar/kit.json');
      return {kit,gltf:await loader.loadAsync('/games/apex/avatar/body.glb')};
    }
  })();

  const root = gltf.scene;
  root.traverse((o: any) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    if (/^Eye/.test(o.name) || o.parent?.name?.startsWith?.('Eye')) {
      const col = o.geometry.getAttribute('color');
      if (col) { o.userData.origColor = Float32Array.from(col.array as ArrayLike<number>); eyeMeshes.push(o); }
      o.material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
    } else {
      skinMat ??= new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.6, specularIntensity: 0.45 });
      o.material = skinMat;
    }
    if (o.morphTargetDictionary) o.morphTargetInfluences.fill(0);
  });
  scene.add(root);
  sceneRoot = root;
  poser = new ContractPoser(root);
  shapeNames = kit.shapes;
  boneDeltas = kit.bones ?? null;
  // the head one detail level up (playkit/head): before anything reads the body's vertices
  root.traverse((o: any) => { if (o.isSkinnedMesh && (o.geometry.getAttribute('_region') || o.geometry.getAttribute('_REGION'))) refineHead(o, 1); });
  // Preserve body_* and sculpt_* morph deltas on tongue vertices across AvatarDresser init so stature/neck scaling
  // moves the tongue 1:1 with the head (keeping ARKit expression seating intact while eliminating vertical tongue poles).
  const tongueMorphSnap = new Map<THREE.SkinnedMesh, { verts: number[]; targets: Map<number, Float32Array> }>();
  root.traverse((o: any) => {
    if (!o.isSkinnedMesh) return;
    const g = o.geometry as THREE.BufferGeometry;
    const reg = (g.getAttribute('_region') ?? g.getAttribute('_REGION')) as THREE.BufferAttribute | undefined;
    const dict = o.morphTargetDictionary as Record<string, number> | undefined;
    const mPos = g.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    if (!reg || !dict || !mPos) return;
    const verts: number[] = [];
    for (let i = 0; i < reg.count; i++) if (Math.round(reg.getX(i)) === REGION.tongue) verts.push(i);
    if (!verts.length) return;
    const targets = new Map<number, Float32Array>();
    for (const [name, idx] of Object.entries(dict)) {
      if (!/^(body_|sculpt_)/.test(name)) continue;
      const attr = mPos[idx];
      if (!attr) continue;
      const copy = new Float32Array(verts.length * 3);
      for (let k = 0; k < verts.length; k++) {
        const vi = verts[k];
        copy[k * 3] = attr.getX(vi);
        copy[k * 3 + 1] = attr.getY(vi);
        copy[k * 3 + 2] = attr.getZ(vi);
      }
      targets.set(idx, copy);
    }
    if (targets.size) tongueMorphSnap.set(o, { verts, targets });
  });
  dresser = new AvatarDresser(root);
  for (const [mesh, snap] of tongueMorphSnap) {
    const g = mesh.geometry as THREE.BufferGeometry;
    const mPos = g.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    if (!mPos) continue;
    for (const [idx, copy] of snap.targets) {
      const attr = mPos[idx];
      if (!attr) continue;
      for (let k = 0; k < snap.verts.length; k++) {
        attr.setXYZ(snap.verts[k], copy[k * 3], copy[k * 3 + 1], copy[k * 3 + 2]);
      }
      attr.needsUpdate = true;
    }
    g.dispose();
  }
  teethRig?.dispose();
  teethRig = RealisticTeethRig.build(dresser.body);
  if (teethRig) {
    (dresser.body.parent ?? root).add(teethRig.mesh);
  }
  face = new FaceDriver(root, () => morphMeshes());
  applyBodyShape(dresser.morphMeshes() as any, state.sliders, state.sculpt);
  redress();
  applyIris();
  root.updateMatrixWorld(true);
  void shapeNames;
  $('loading').remove();
}

// ── panels ────────────────────────────────────────────────────────────────────────────────────────────────────────
let refs: string[] = [];
const REF_GROUPS: Record<'hair' | 'outfit' | 'gear' | 'skin', RegExp> = {
  hair: /hair|haircut|dread|braid|updo|bob|shag|\blob\b|afro|ponytail|crew/i,
  outfit: /tops|bottom|pants|trouser|outerwear|jacket|coat|footwear|formal|activewear|workwear|wardrobe/i,
  gear: /accessor|eyewear|jewel|bag|headwear/i,
  skin: /skin.*(texture|pbr|material)/i,
};
const STUDIO_HAIR_SHEET_LABELS: Record<string, string> = {
  '4b81e9a5': 'H-01 · Straight & Sleek Hair',
  'd94ed17d': 'H-02 · Wavy & Layered Hair',
  'b75396f1': 'H-03 · Curly & Ringlet Hair',
  '6e3342f7': 'H-04 · Coily & Afro-Textured',
  '442d59d8': 'H-05 · Braids & Locs Groom',
  '72f4ec11': 'H-06 · Updos, Buns & Wraps',
};
const nice = (f: string) => {
  const hash = f.match(/_([0-9a-f]{8})\.(jpg|png)$/i)?.[1]?.toLowerCase();
  if (hash && STUDIO_HAIR_SHEET_LABELS[hash]) return STUDIO_HAIR_SHEET_LABELS[hash];
  return f.replace(/_[0-9a-f]{8}\.(jpg|png)$/i, '').replace(/…/g, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
};
const sources = (t: 'hair' | 'outfit' | 'gear' | 'skin') => {
  const list = refs.filter((f) => REF_GROUPS[t].test(f) && (t !== 'hair' || !/facial_hair|wardrobe|attire/i.test(f)));
  if (!list.length) return '';
  if (t === 'hair') {
    return `<div class="ad-eyebrow">Pick from · ${list.length} reference sheets</div>
      <div class="ad-note" style="margin-top:0;margin-bottom:10px"><b>Click any sheet below</b> (or upload your own above) to pick an individual hairstyle cell and apply it directly onto the 3D character.</div>
      <div class="ad-library">${list.map((f) =>
        `<button type="button" class="ad-ref ad-ref--interactive" data-hair-sheet="${encodeURIComponent(f)}" data-hair-sheet-name="${nice(f).replace(/"/g, '&quot;')}"><img loading="lazy" src="/__refs/${encodeURIComponent(f)}" alt=""/><em>Pick style</em><span>${nice(f)}</span></button>`).join('')}</div>`;
  }
  return `<div class="ad-eyebrow">Built from · ${list.length} reference sheets</div><div class="ad-library">${list.map((f) =>
    `<div class="ad-ref"><img loading="lazy" src="/__refs/${encodeURIComponent(f)}" alt=""/><span>${nice(f)}</span></div>`).join('')}</div>`;
};

function slider(id: string, label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, ends: [string, string]) {
  const fill = ((value - min) / (max - min)) * 100;
  return `<div class="ad-slider"><label for="s-${id}">${label}<output id="o-${id}">${fmt(value)}</output></label>
    <input type="range" id="s-${id}" data-slider="${id}" min="${min}" max="${max}" step="${step}" value="${value}" style="--fill:${fill}%"/>
    <div class="ad-ends"><span>${ends[0]}</span><span>${ends[1]}</span></div></div>`;
}
const pct = (v: number) => `${Math.round(v * 100)}`;
const sculptSliders = (face: boolean) => {
  const groups = [...new Set(SCULPT.filter((c) => !!c.face === face).map((c) => c.group))];
  const lim = face ? 1.6 : 1.0;
  return groups.map((g) => `<div class="ad-eyebrow">${g}</div>${SCULPT.filter((c) => c.group === g && !!c.face === face).map((c) =>
    slider(`sc-${c.id}`, c.label, -lim, lim, 0.02, state.sculpt[c.id] ?? 0, (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`, ['Less', 'More'])).join('')}`).join('');
};
const dot = (c: string) => `<i class="ad-dot" style="background:${c}"></i>`;
const chip = (attrs: string, label: string, on: boolean, color?: string) => `<button class="ad-chip" ${attrs} aria-pressed="${on}">${color ? dot(color) : ''}${label}</button>`;
const SLOT_LABEL: Record<Slot, string> = { full: 'One-piece', top: 'Tops', outer: 'Outerwear', bottom: 'Bottoms', feet: 'Footwear', hands: 'Gloves' };
const GEAR_LABEL: Record<string, string> = { eyes: 'Eyewear', head: 'Headwear & helmets', wrist: 'Wrist', neck: 'Neck', ears: 'Ears', waist: 'Waist', back: 'Bags' };

function lookSwatches(l: Look) {
  const ids = [l.outfit.full, l.outfit.top, l.outfit.outer, l.outfit.bottom, l.outfit.feet].filter(Boolean) as string[];
  return [l.skin, l.outfit.hairColor, ...ids.map((id) => GARMENT_BY_ID.get(id)?.fabric.color ?? '#333')].map((c) => `<i style="background:${c}"></i>`).join('');
}

function syncHolisticDoc() {
  holisticDoc.name = ($('name') as HTMLInputElement | null)?.value || holisticDoc.name;
  holisticDoc.anatomy.sliders = { ...state.sliders };
  holisticDoc.anatomy.tune = slidersToHumanTune(state.sliders);
  holisticDoc.anatomy.sculpt = { ...state.sculpt };
  holisticDoc.anatomy.shapeControls = { ...state.anatomy };
  holisticDoc.anatomy.skin = state.skin;
  holisticDoc.anatomy.iris = state.iris;
  holisticDoc.face.faceLook = state.faceLook || undefined;
  holisticDoc.face.likeness = state.faceShape ?? undefined;
  holisticDoc.hair.styleId = state.outfit.hair;
  holisticDoc.hair.color = state.outfit.hairColor;
  holisticDoc.hair.beardId = state.outfit.beard;
  holisticDoc.hair.browsId = state.outfit.brows;
  holisticDoc.wardrobe.avatarOutfit = { ...state.outfit, gear: [...state.outfit.gear] };
}

function setActivePreview(mode: ActiveMediumPreview) {
  holisticDoc.mediums.activePreview = mode;
  $('stage2d')?.classList.toggle('active', mode === '2d_rig');
  if (mode === '3d_splat') {
    if (sceneRoot) {
      if (splatStage && splatStage.count === 0) {
        splatStage.showFromScene(sceneRoot);
      } else {
        splatStage?.setVisible(true);
      }
      sceneRoot.visible = false;
    }
  } else {
    splatStage?.setVisible(false);
    if (sceneRoot) sceneRoot.visible = true;
  }
  document.querySelectorAll<HTMLButtonElement>('[data-medium-mode]').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.mediumMode === (mode === '2d_rig' ? '2d_rig' : '3d_layered'))),
  );
  renderPanel();
}

function setRoleMode(role: Role) {
  state.role = role;
  const rail = $('rail');
  if (rail) rail.innerHTML = renderRailButtons();
  const allowed = tabsForRole(role);
  if (!allowed.includes(state.tab)) state.tab = allowed[0];
  document.querySelectorAll<HTMLButtonElement>('[data-role-mode]').forEach((b) =>
    b.setAttribute('aria-pressed', String((b.dataset.roleMode === 'player') === (role === 'player'))),
  );
  renderPanel();
}

function renderPanel() {
  syncHolisticDoc();
  const ph = $('ph'), pb = $('pb');
  const t = state.tab;
  if (t !== 'face') faceTools.setOverlayVisible(false);
  if (t === 'capture') {
    const c = holisticTabs.captureHtml();
    ph.innerHTML = `<h2>${c.title}</h2><p>${c.subtitle}</p>`;
    pb.innerHTML = c.body;
  } else if (t === 'story') {
    const c = holisticTabs.storyHtml();
    ph.innerHTML = `<h2>${c.title}</h2><p>${c.subtitle}</p>`;
    pb.innerHTML = c.body;
  } else if (t === 'voice') {
    const c = holisticTabs.voiceHtml();
    ph.innerHTML = `<h2>${c.title}</h2><p>${c.subtitle}</p>`;
    pb.innerHTML = c.body;
  } else if (t === 'rig') {
    const c = holisticTabs.rigHtml();
    ph.innerHTML = `<h2>${c.title}</h2><p>${c.subtitle}</p>`;
    pb.innerHTML = c.body;
  } else if (t === 'export') {
    const c = holisticTabs.exportHtml();
    ph.innerHTML = `<h2>${c.title}</h2><p>${c.subtitle}</p>`;
    pb.innerHTML = c.body;
  } else if (t === 'looks') {
    const { publicLooks, studioVaultLooks } = partitionLibraryLooks(LOOKS, ctx);
    ph.innerHTML = `<h2>Character Library</h2><p>${ANIMAL_BASE_LIBRARY.length} Domestic &amp; Farm Animal Base Models + ${WOMAN_CHARACTER_TEMPLATES.length} measured Woman Rig Templates + ${publicLooks.length} Platform City Cast looks${studioVaultLooks.length ? ` · ${studioVaultLooks.length} Plajah Studio IP` : ''}.</p>`;
    const animalGroups: Array<{ cat: 'dog' | 'cat' | 'farm'; label: string }> = [
      { cat: 'dog', label: 'Dogs (4 Base Breeds)' },
      { cat: 'cat', label: 'Cats (3 Base Breeds)' },
      { cat: 'farm', label: 'Farm Animals (5 Species)' },
    ];
    const animalSections = animalGroups.map(({ cat, label }) => {
      const list = ANIMAL_BASE_LIBRARY.filter((a) => a.category === cat);
      return `<div class="ad-eyebrow">${label}</div>
        <div class="ad-looks">${list.map((a) => `<button class="ad-look" data-animal="${a.id}" aria-pressed="${state.activeAnimalId === a.id}" title="${a.breedNote}">
          <span class="ad-look-sw"><i style="background:${a.entry.surface.colors.base}"></i><i style="background:${a.entry.surface.colors.under}"></i><i style="background:${a.entry.surface.colors.accent}"></i></span>
          <b>${a.name}</b>
          <small>${a.physiology.weightKg}kg · ${a.physiology.restingBpm}-${a.physiology.maxBpm} BPM${a.physiology.isRuminant ? ' · Ruminant' : a.physiology.skinBloodFlush >= 0.5 ? ' · Blood Flush' : ''}</small>
        </button>`).join('')}</div>`;
    }).join('');
    pb.innerHTML = `
      ${creatureStage?.active ? `<div class="ad-chips" style="margin-bottom:8px">
        <button type="button" class="ad-chip" data-exit-animal aria-pressed="true">Back to Human Rig</button>
        <button type="button" class="ad-chip" data-xray-toggle="1" aria-pressed="${state.xrayCutaway > 0.05}">${state.xrayCutaway > 0.05 ? 'X-Ray Animal Organs: ON' : 'Inspect Animal 3D Organs (X-Ray)'}</button>
      </div>
      ${(() => {
        const actions = state.activeAnimalId ? getAnimalActionsForSpecies(state.activeAnimalId) : [];
        if (!actions.length) return '';
        const curAct = creatureStage.getAnimalAction(motion);
        const furSt = creatureStage.getAnimalFurState();
        const spd = creatureStage.getAnimalSpeed();
        const spdFill = `${((spd - 0.5) / 1.1) * 100}%`;
        const furFill = `${((furSt.furLengthScale - 0.4) / 1.4) * 100}%`;
        return `<div class="ad-eyebrow">CC0 Motion Capture Gaits &amp; Movements</div>
          <div class="ad-chips" style="margin-bottom:8px">${actions.map((a) => `<button type="button" class="ad-chip" data-animal-action="${a.id}" aria-pressed="${curAct === a.id}" title="${a.description}">${a.label}</button>`).join('')}</div>
          <div class="ad-row" style="margin-bottom:8px">
            <label>Gait Speed <output id="o-ani-speed">${spd.toFixed(2)}×</output></label>
            <input type="range" data-slider="ani-speed" min="0.5" max="1.6" step="0.05" value="${spd.toFixed(2)}" style="--fill:${spdFill}" />
          </div>
          <div class="ad-eyebrow">Plajah Fur Shells &amp; AAA Hair Cards (${furSt.shellCount} shells${furSt.groomCards ? ` · ${furSt.groomCards} cards` : ''})</div>
          <div class="ad-chips" style="margin-bottom:8px">
            <button type="button" class="ad-chip" data-animal-fur-toggle="1" aria-pressed="${furSt.furEnabled}">3D Fur Shells: ${furSt.furEnabled ? 'ON' : 'OFF'}</button>
            ${furSt.groomCards > 0 ? `<button type="button" class="ad-chip" data-animal-groom-toggle="1" aria-pressed="${furSt.groomEnabled}">AAA Hair Groom: ${furSt.groomEnabled ? 'ON' : 'OFF'}</button>` : ''}
          </div>
          ${furSt.shellCount > 0 ? `<div class="ad-row" style="margin-bottom:10px">
            <label>Coat Fur Length <output id="o-ani-fur-len">${Math.round(furSt.furLengthScale * 100)}%</output></label>
            <input type="range" data-slider="ani-fur-len" min="0.4" max="1.8" step="0.05" value="${furSt.furLengthScale.toFixed(2)}" style="--fill:${furFill}" />
          </div>` : ''}`;
      })()}
      <div style="display:none">
      </div>` : ''}
      ${animalSections}
      <div class="ad-eyebrow">Woman Character Rig Templates (${WOMAN_CHARACTER_TEMPLATES.length} Measured Sheets)</div>
      <div class="ad-tpl-grid">${WOMAN_CHARACTER_TEMPLATES.map((tpl) => `
        <div class="ad-tpl-card${state.look === tpl.id ? ' active' : ''}">
          <button type="button" class="ad-tpl-thumb" data-look="${tpl.id}" title="Load ${tpl.code} ${tpl.name} (${tpl.metrics.heightCm} cm, ${tpl.metrics.weightKg} kg)">
            <img loading="lazy" src="/__rig-refs/${encodeURIComponent(tpl.sheetFile)}" alt="${tpl.name}" />
            <em>${tpl.code}</em>
          </button>
          <div class="ad-tpl-meta">
            <strong>${tpl.name}</strong>
            <small>${tpl.metrics.heightCm}cm · ${tpl.metrics.weightKg}kg · ${tpl.metrics.age}y</small>
            <span>${tpl.heritage} · ${tpl.buildLabel}</span>
          </div>
          <div class="ad-tpl-actions">
            <button type="button" class="ad-chip" data-look="${tpl.id}" aria-pressed="${state.look === tpl.id}">Load</button>
            <button type="button" class="ad-chip ad-tpl-fit" data-template-fit="${tpl.id}" title="Crop headshot from ${tpl.code} turnaround sheet and auto-fit 3D face likeness">Fit Face</button>
          </div>
        </div>`).join('')}
      </div>
      ${ctx.supervisedLookId ? `<div class="ad-note" style="margin-bottom:10px;border-color:rgba(212,0,85,0.45)"><b>Plajah Supervised Session.</b> Opened <code>${ctx.supervisedLookId}</code> for direct studio building; first-party characters stay out of the public platform library.</div>` : ''}
      <div class="ad-eyebrow">Platform City Cast (${publicLooks.length})</div>
      <div class="ad-looks">${publicLooks.map((l) => `<button class="ad-look" data-look="${l.id}" aria-pressed="${state.look === l.id}">
        <span class="ad-look-sw">${lookSwatches(l)}</span><b>${l.name}</b><small>${l.role ?? ''}</small></button>`).join('')}</div>
      ${studioVaultLooks.length ? `<div class="ad-eyebrow">Plajah Studio IP Vault · Plajah-Only Supervision (${studioVaultLooks.length})</div>
      <div class="ad-looks">${studioVaultLooks.map((l) => `<button class="ad-look" data-look="${l.id}" aria-pressed="${state.look === l.id}">
        <span class="ad-look-sw">${lookSwatches(l)}</span><b>${l.name}</b><small>${l.role ?? ''}</small></button>`).join('')}</div>` : ''}
      <div class="ad-note"><b>Shared across Plajah.</b> Humans and all ${ANIMAL_BASE_LIBRARY.length} Domestic &amp; Farm Animals carry 3D internal organs, live cardiovascular/respiratory physics, muscle flexing, blood flow &amp; fur/hair systems.</div>`;
  } else if (t === 'body') {
    const effShapes = resolveEffectiveAnatomicalShapes(state.anatomy, state.sliders.sex, state.cupSize, state.braType);
    humanComp = computeHumanBodyComposition(state.sliders, state.sculpt, effShapes, { cupSize: state.cupSize, braType: state.braType });
    const st = humanComp.softTissue;
    const chestDesc = st.chestMode === 'male_pectoral'
      ? `Male Pecs ${st.breastFreqHz}Hz (${st.breastMassGrams}g)`
      : `Cup ${state.cupSize} (${st.breastMassGrams}g) · ${BRA_TYPE_BY_ID[state.braType].label} (-${st.breastBounceReductionPct}% bounce)`;
    ph.innerHTML = `<h2>Body &amp; Anatomy Science</h2><p>${ANATOMICAL_BODY_PROFILES.length} biological Female/Male builds, cup sizes &amp; bra physics, full-body flesh tremors, cloth wind &amp; 3D organs.</p>`;
    const fm = (v: number) => (v < 0.34 ? 'Feminine' : v > 0.66 ? 'Masculine' : 'Between');
    const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
    const anatGroups = ['Female', 'Male'] as const;
    const bioProfileSections = anatGroups.map((grp) => {
      const items = ANATOMICAL_BODY_PROFILES.filter((p) => p.group === grp);
      return `<div class="ad-eyebrow">${grp} Biological Profiles (${items.length})</div>
        <div class="ad-looks">${items.map((p) => `<button class="ad-look" data-anat-profile="${p.id}" aria-pressed="${state.anatProfile === p.id}" title="${p.summary}">
          <b>${p.label}</b><small>${p.summary}</small></button>`).join('')}</div>`;
    }).join('');
    const bodyGroups = ['Feminine', 'Masculine', 'Neutral'] as const;
    const presetSections = bodyGroups.map((grp) => {
      const items = BODY_PRESETS.filter((p) => p.group === grp);
      return `<div class="ad-eyebrow">${grp} builds (${items.length})</div><div class="ad-presets">${items.map((p) => {
        const [sx, sy] = p.iconScale ?? [1, 1];
        return `<button class="ad-preset" data-preset="${p.id}" aria-pressed="${state.preset === p.id}" title="${p.summary}">
          <span style="display:contents">${FIGURE.replace('<svg', `<svg style="transform:scale(${sx},${sy})"`)}</span>${p.label}</button>`;
      }).join('')}</div>`;
    }).join('');
    pb.innerHTML = `
      <div class="ad-eyebrow">Live Biological Body Composition &amp; Flesh Physics</div>
      <div class="ad-card-stack" id="anat-comp-summary">
        <div class="ad-metric"><span>Stature &amp; Mass</span><b>${humanComp.heightCm} cm · ${humanComp.weightKg} kg · BMI ${humanComp.bmi}</b></div>
        <div class="ad-metric"><span>Composition</span><b>${humanComp.bodyFatPct}% fat · ${humanComp.leanMuscleKg} kg lean · WHR ${humanComp.waistToHipRatio}</b></div>
        <div class="ad-metric"><span>Somatotype &amp; BMR</span><b>${humanComp.somatotype} · ${humanComp.bmrKcal} kcal/d</b></div>
        <div class="ad-metric"><span>Chest / Support</span><b>${chestDesc}</b></div>
        <div class="ad-metric"><span>Flesh Physics</span><b>Chest ${st.breastFreqHz}Hz · Glutes ${st.gluteFreqHz}Hz · Thighs ${st.thighFreqHz}Hz · Calves ${st.calfFreqHz}Hz</b></div>
      </div>
      <div class="ad-eyebrow">3D Internal Organs &amp; X-Ray Cutaway</div>
      <div class="ad-chips">
        ${chip('data-xray-toggle="1"', state.xrayCutaway > 0.05 ? 'X-Ray Organs: ON' : 'Inspect 3D Organs (Heart/Lungs/Ribs)', state.xrayCutaway > 0.05)}
        <button type="button" class="ad-chip" data-test-strike="1">Test Foot-Strike Physics</button>
        <button type="button" class="ad-chip" data-anat-reset>Reset Anatomy Morphs</button>
      </div>
      ${slider('an-xray', 'X-Ray Anatomy Cutaway', 0, 0.85, 0.05, state.xrayCutaway, (v) => (v <= 0.02 ? 'Opaque' : `${Math.round(v * 100)}% Glass`), ['Opaque', 'Glass X-Ray'])}
      <div class="ad-eyebrow">Definable Cup Sizes &amp; Bra Support Physics (Reshapes Clothes &amp; Bounce!)</div>
      <div class="ad-chips">
        ${CUP_SIZES.map((c) => chip(`data-cup="${c.id}"`, `${c.label}`, state.cupSize === c.id)).join('')}
      </div>
      <div class="ad-chips" style="margin-top:6px">
        ${BRA_TYPES.map((b) => `<button class="ad-chip" data-bra="${b.id}" aria-pressed="${state.braType === b.id}" title="${b.summary}">${b.label} (-${b.bounceReductionPct}%)</button>`).join('')}
      </div>
      <div class="ad-eyebrow">Walk Impact Force &amp; Viewer Wind Tunnel (Clothes, Hair &amp; Fur)</div>
      <div class="ad-chips">
        <button type="button" class="ad-chip" data-wind-preset="calm" aria-pressed="${state.wind.speedMs < 0.5}">Calm (0 m/s)</button>
        <button type="button" class="ad-chip" data-wind-preset="breeze" aria-pressed="${state.wind.speedMs >= 0.5 && state.wind.speedMs < 6}">Studio Breeze</button>
        <button type="button" class="ad-chip" data-wind-preset="gust" aria-pressed="${state.wind.speedMs >= 6 && state.wind.speedMs < 13}">Coastal Gust</button>
        <button type="button" class="ad-chip" data-wind-preset="storm" aria-pressed="${state.wind.speedMs >= 13}">Storm Wind</button>
      </div>
      ${slider('env-gaitForce', 'Walk / Stride Impact Force', 0.4, 2.0, 0.05, state.gaitForce, (v) => `${v.toFixed(2)}× G`, ['Soft Glide', 'Heavy Stomp'])}
      ${slider('env-windSpeed', 'Viewer Wind Speed', 0, 18, 0.5, state.wind.speedMs, (v) => `${v.toFixed(1)} m/s`, ['Calm', 'Gale'])}
      ${slider('env-windDir', 'Wind Direction', 0, 360, 5, state.wind.directionDeg, (v) => `${Math.round(v)}°`, ['0°', '360°'])}
      ${slider('env-windGust', 'Wind Gustiness', 0, 1, 0.05, state.wind.gustiness, pct, ['Steady', 'Turbulent'])}
      ${bioProfileSections}
      <div class="ad-eyebrow">Breast, Male Chest, Glute, Hip &amp; Limb Shape Science (60 FPS · Refits Clothes)</div>
      ${slider('an-bustSize', 'Bust Size (Fine Offset)', -1, 1, 0.02, state.anatomy.bustSize, signed, ['Compact', 'Full'])}
      ${slider('an-bustShape', 'Bust Shape / Lift', -1, 1, 0.02, state.anatomy.bustShape, signed, ['Teardrop', 'High Lifted'])}
      ${slider('an-bustFullness', 'Bust Pole Fullness', -1, 1, 0.02, state.anatomy.bustFullness, signed, ['Upper Full', 'Lower Teardrop'])}
      ${slider('an-bustSpacing', 'Bust Spacing', -1, 1, 0.02, state.anatomy.bustSpacing, signed, ['Close-Set', 'Wide-Set'])}
      ${slider('an-pecMass', 'Male / Athletic Pectoral Mass', -1, 1, 0.02, state.anatomy.pecMass, signed, ['Slight', 'Heavy Pecs'])}
      ${slider('an-chestSoftness', 'Chest Flesh Softness', -1, 1, 0.02, state.anatomy.chestSoftness, signed, ['Firm Muscle', 'Soft Adipose'])}
      ${slider('an-gluteProjection', 'Glute Projection', -1, 1, 0.02, state.anatomy.gluteProjection, signed, ['Flat', 'Full Shelf'])}
      ${slider('an-gluteLift', 'Glute Contour / Lift', -1, 1, 0.02, state.anatomy.gluteLift, signed, ['Pear / Low', 'High Lifted'])}
      ${slider('an-hipFlare', 'Hip Flare & WHR', -1, 1, 0.02, state.anatomy.hipFlare, signed, ['Straight', 'Wide Hourglass'])}
      ${slider('an-deltoidCap', 'Deltoid & Trap Cap', -1, 1, 0.02, state.anatomy.deltoidCap, signed, ['Narrow', 'Capped'])}
      ${slider('an-visceralFat', 'Abdominal / Visceral Fat', -1, 1, 0.02, state.anatomy.visceralFat, signed, ['Lean Core', 'Soft Full'])}
      ${slider('an-limbBuild', 'Limb Build (Stringy ↔ Thick)', -1, 1, 0.02, state.anatomy.limbBuild, signed, ['Stringy / Wiry', 'Thick Dense'])}
      ${presetSections}
    <div class="ad-eyebrow">Core Anthropometrics</div>
    ${slider('sex', 'Body type', 0, 1, 0.01, state.sliders.sex, fm, ['Feminine', 'Masculine'])}
    ${slider('age', 'Age', 16, 90, 1, state.sliders.age, (v) => `${Math.round(v)} yrs`, ['16', '90'])}
    ${slider('height', 'Height', 0, 1, 0.01, state.sliders.height, pct, ['Shorter', 'Taller'])}
    ${slider('mass', 'Weight', 0, 1, 0.01, state.sliders.mass, pct, ['Slim', 'Heavy'])}
    ${slider('muscle', 'Muscle', 0, 1, 0.01, state.sliders.muscle, pct, ['Soft', 'Toned'])}
    ${slider('proportions', 'Proportions', 0, 1, 0.01, state.sliders.proportions, pct, ['Stylised', 'Natural'])}
    <div class="ad-eyebrow">Features</div>
    ${slider('blendA', 'Feature blend A', 0, 1, 0.01, state.sliders.blendA, pct, ['', ''])}
    ${slider('blendB', 'Feature blend B', 0, 1, 0.01, state.sliders.blendB, pct, ['', ''])}
    ${slider('blendC', 'Feature blend C', 0, 1, 0.01, state.sliders.blendC, pct, ['', ''])}
    ${sculptSliders(false)}
    <div class="ad-note"><b>Everything refits.</b> Clothes, internal organs, soft-tissue springs &amp; muscle correctives automatically adapt to every real human build.</div>`;
  } else if (t === 'face') {
    ph.innerHTML = '<h2>Face</h2><p>Your avatar\'s face is fully rigged — the same face drives meetings and streams.</p>';
    pb.innerHTML = `<div class="ad-eyebrow">Try an expression</div><div class="ad-chips">${Object.keys(EXPRESSIONS).map((e) =>
      chip(`data-expr="${e}"`, `${e[0].toUpperCase()}${e.slice(1)}`, state.expression === e && !perfLook)).join('')}</div>
    ${(state.projectedHead || state.faceShape || state.faceLook) ? `<div class="ad-note" style="margin-top:8px;border-color:rgba(212,0,85,0.45)"><b>Projected photo face active.</b> Photos with open smiles bake teeth onto the face texture.<div class="ad-chips" style="margin-top:6px"><button type="button" class="ad-chip" data-clear-photo-face="1">Clear Photo Face (Reset Neutral)</button></div></div>` : ''}
    ${performanceOf() ? `<div class="ad-eyebrow">Their own performance</div><div class="ad-chips">${chip('data-perf="1"', perfLook ? 'Stop' : 'Play the expression clip', !!perfLook)}</div>
    <div class="ad-note">Solved from this person's expression clip against their own head: the same face rig, driven frame by frame.</div>` : ''}
    <div class="ad-eyebrow">Eyes</div><div class="ad-swatches">${IRIS.map((c) =>
      `<button class="ad-swatch" data-iris="${c}" style="background:radial-gradient(circle,#050505 22%,${c} 24%,${c} 62%,#eee 64%)" aria-pressed="${state.iris === c}" aria-label="Eye colour ${c}"></button>`).join('')}</div>
    <div class="ad-eyebrow">Brows</div><div class="ad-chips">${BROW_STYLES.map((b) => chip(`data-brows="${b.id}"`, b.name, state.outfit.brows === b.id)).join('')}</div>
    ${faceTools.html()}
    <div class="ad-eyebrow">Features</div><div class="ad-chips"><button class="ad-chip" data-sculpt-reset>Reset face</button></div>
    ${sculptSliders(true)}`;
  } else if (t === 'skin') {
    ph.innerHTML = '<h2>Skin, Blood Flow &amp; PBR</h2><p>Skin tone, living subcutaneous blood perfusion, sweat sheen, veins, SSS &amp; pose-space muscles.</p>';
    pb.innerHTML = `<div class="ad-eyebrow">Tone</div><div class="ad-swatches">${SKIN_TONES.map((c) =>
      `<button class="ad-swatch" data-skin="${c}" style="background:${c}" aria-pressed="${state.skin === c}" aria-label="Skin tone ${c}"></button>`).join('')}</div>
      ${holisticTabs.physiologyQuickHtml()}
      ${sources('skin')}`;
  } else if (t === 'hair') {
    ph.innerHTML = `<h2>Hair</h2><p>${HAIR_STYLES.length} AAA styles + live Hair Sculpt + clickable reference sheet picker.</p>`;
    const curStyle = HAIR_STYLES.find((h) => h.id === state.outfit.hair) ?? HAIR_STYLES[0];
    const hp = state.outfit.hairProfile ?? defaultProfileForStyle(curStyle, state.outfit.hairColor);
    const groups = [...new Set(HAIR_STYLES.map((h) => h.group))];
    pb.innerHTML = `
      <div class="ad-eyebrow">Import From Hair Sheet or Photo</div>
      <div class="ad-chips">
        <button type="button" class="ad-chip" data-hair-upload>Upload Hair Sheet / Photo…</button>
        <input type="file" id="ad-hair-upload-input" accept="image/*" style="display:none" />
      </div>
      <div class="ad-eyebrow">Live Hair Sculpt</div>
      ${slider('hs-length', 'Length', 0.09, 0.44, 0.01, hp.backLengthRatio, (v) => `${Math.round(v * 100)}%`, ['Short', 'Long'])}
      ${slider('hs-crown', 'Crown volume', 6, 26, 0.5, Math.round(hp.crownLiftM * 1000 * 2) / 2, (v) => `${v.toFixed(1)} mm`, ['Sleek', 'Full'])}
      ${slider('hs-wave', 'Wave / curl', 0.05, 0.92, 0.02, hp.waveAmplitude, (v) => `${Math.round(v * 100)}%`, ['Straight', 'Curly'])}
      ${slider('hs-bangs', 'Bangs / fringe', 0, 0.90, 0.02, hp.bangsCoverage, (v) => `${Math.round(v * 100)}%`, ['Open', 'Full'])}
      ${slider('hs-part', 'Part position', -0.70, 0.70, 0.02, hp.partPosition, (v) => (Math.abs(v) < 0.08 ? 'Center' : v < 0 ? `L ${Math.round(-v * 100)}` : `R ${Math.round(v * 100)}`), ['Left', 'Right'])}
      <div class="ad-chips" style="margin-top:10px">
        ${chip('data-hair-toggle="halfUp"', 'Half-up gather', !!hp.halfUpGather)}
        ${chip('data-hair-toggle="earExposed"', 'Expose ears', !!(hp.earExposed ?? hp.halfUpGather))}
        <button type="button" class="ad-chip" data-hair-sculpt-reset>Reset sculpt</button>
      </div>
    `
      + groups.map((gname) => `<div class="ad-eyebrow">${gname}</div><div class="ad-chips">${HAIR_STYLES.filter((h) => h.group === gname).map((h) =>
        chip(`data-hair="${h.id}"`, h.name, state.outfit.hair === h.id)).join('')}</div>`).join('')
      + `<div class="ad-eyebrow">Colour</div><div class="ad-swatches">${HAIR_COLORS.map(([n, c]) =>
        `<button class="ad-swatch" data-haircolor="${c}" style="background:${c}" title="${n}" aria-pressed="${state.outfit.hairColor === c}" aria-label="${n}"></button>`).join('')}</div>
      <div class="ad-eyebrow">Facial hair</div><div class="ad-chips">${BEARD_STYLES.map((b) => chip(`data-beard="${b.id}"`, b.name, state.outfit.beard === b.id)).join('')}</div>
      ${sources('hair')}`;
  } else if (t === 'outfit') {
    ph.innerHTML = `<h2>Cloth & Wardrobe</h2><p>Plajah Build sewing patterns, live viewer cloth wind billowing + ${GARMENTS.length} wardrobe pieces and Forge kits.</p>`;
    const slots: Slot[] = ['full', 'top', 'outer', 'bottom', 'feet', 'hands'];
    const windBlock = `
      <div class="ad-eyebrow">Live Cloth Wind Tunnel (${dresser?.garmentWind?.garmentCount ?? 0} Wind-Bound Garments)</div>
      <div class="ad-chips">
        <button type="button" class="ad-chip" data-wind-preset="calm" aria-pressed="${state.wind.speedMs < 0.5}">Calm</button>
        <button type="button" class="ad-chip" data-wind-preset="breeze" aria-pressed="${state.wind.speedMs >= 0.5 && state.wind.speedMs < 6}">Studio Breeze</button>
        <button type="button" class="ad-chip" data-wind-preset="gust" aria-pressed="${state.wind.speedMs >= 6 && state.wind.speedMs < 13}">Coastal Gust</button>
        <button type="button" class="ad-chip" data-wind-preset="storm" aria-pressed="${state.wind.speedMs >= 13}">Storm Wind</button>
      </div>
      ${slider('env-windSpeed', 'Wind Speed', 0, 18, 0.5, state.wind.speedMs, (v) => `${v.toFixed(1)} m/s`, ['Calm', 'Storm'])}
      ${slider('env-windDir', 'Wind Direction', 0, 360, 5, state.wind.directionDeg, (v) => `${Math.round(v)}°`, ['0°', '360°'])}
      ${slider('env-windGust', 'Gust Turbulence', 0, 1, 0.05, state.wind.gustiness, pct, ['Steady', 'Gusty'])}
    `;
    pb.innerHTML = windBlock + holisticTabs.buildFashionSectionHtml()
      + slots.map((slot) => {
        const items = GARMENTS.filter((it) => TEMPLATES[it.template]?.slot === slot);
        const cur = state.outfit[slot];
        return `<div class="ad-eyebrow">${SLOT_LABEL[slot]}</div><div class="ad-chips">${chip(`data-garment="" data-slot="${slot}"`, 'None', !cur)}${items.map((it) =>
          chip(`data-garment="${it.id}" data-slot="${slot}"`, it.name, cur === it.id, it.fabric.color)).join('')}</div>`;
      }).join('') + sources('outfit');
  } else {
    ph.innerHTML = `<h2>Gear</h2><p>${ACCESSORIES.length} pieces: eyewear, hats, helmets, watches, jewellery, belts and bags.</p>`;
    const slots = [...new Set(ACCESSORIES.map((a) => a.slot))];
    pb.innerHTML = slots.map((slot) => `<div class="ad-eyebrow">${GEAR_LABEL[slot] ?? slot}</div><div class="ad-chips">${ACCESSORIES.filter((a) => a.slot === slot).map((a) =>
      chip(`data-gear="${a.id}"`, a.name, state.outfit.gear.includes(a.id), a.color)).join('')}</div>`).join('') + sources('gear');
  }
}

let savedHumanName = 'Driver';

function exitCreatureMode() {
  if (!creatureStage?.active) return;
  creatureStage.setVisible(false);
  state.activeAnimalId = '';
  if (sceneRoot && holisticDoc.mediums.activePreview !== '3d_splat') sceneRoot.visible = true;
  const nameEl = $('name') as HTMLInputElement | null;
  if (nameEl && savedHumanName) { nameEl.value = savedHumanName; holisticDoc.name = savedHumanName; }
  updateStat();
}

function loadAnimalBase(specOrId: string | AnimalBaseSpec) {
  const spec = typeof specOrId === 'string' ? ANIMAL_BY_ID[specOrId] : specOrId;
  if (!spec || !creatureStage) return null;
  const nameEl = $('name') as HTMLInputElement | null;
  if (!creatureStage.active && nameEl?.value) savedHumanName = nameEl.value;
  state.activeAnimalId = spec.id;
  if (nameEl) nameEl.value = spec.name;
  splatStage?.setVisible(false);
  if (sceneRoot) sceneRoot.visible = false;
  const finalizeLoadedAnimal = () => {
    if (!creatureStage || state.activeAnimalId !== spec.id) return;
    if (state.xrayCutaway > 0.02) creatureStage.setXRayCutaway(state.xrayCutaway);
    // Frame the quadruped cleanly using its exact world bounding box (zero muzzle, horn, or tail cropping!)
    frameActiveAnimal(true);
    state.view = 'full';
    document.querySelectorAll<HTMLButtonElement>('.ad-view').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === 'full')));
    updateStat();
    updateStat();
    if (state.tab === 'looks') renderPanel();
    toast(`Loaded ${spec.name} CC0 sculpted rig (${spec.physiology.weightKg}kg · ${spec.physiology.restingBpm}–${spec.physiology.maxBpm} BPM · ${spec.physiology.coatSummary}) · ${creatureStage.organs.organCount} 3D internal organs.`);
  };
  const stats = creatureStage.showAnimal(spec, () => finalizeLoadedAnimal());
  updateStat();
  return stats;
}

function wearLook(id: string) {
  const l = LOOK_BY_ID.get(id) ?? WOMAN_TEMPLATE_LOOKS.find((w) => w.id === id);
  if (l && !canLoadLookId(l.id, ctx, l)) {
    toast('Plajah first-party characters (Era Clash & studio hosts) are restricted to Plajah-only accounts under supervision.');
    return;
  }
  if (!l) return;
  exitCreatureMode();
  dresser?.clearProjectedGarmentMaps();
  state.look = l.id; state.preset = '';
  state.sliders = { ...Object.fromEntries(SLIDERS.map((s) => [s.id, s.default])), ...l.body };
  state.skin = l.skin; if (l.iris) state.iris = l.iris;
  state.outfit = { ...l.outfit, gear: [...l.outfit.gear] };
  state.sculpt = sanitizeCatalogLookSculpt(l.sculpt, Boolean(l.head?.tex), (k) => Boolean(SCULPT_BY_ID.get(k)?.face));
  state.faceLook = lookHasVerifiedFaceFit(l) ? l.id : ''; pendingLikeness = null; pendingHair = null; state.faceShape = null; state.projectedHead = null; faceTools.invalidate();
  const tpl = WOMAN_TEMPLATE_BY_ID.get(id);
  state.anatProfile = '';
  if (tpl) {
    const anat = anthropometricsToAnatomy(tpl.metrics, tpl.buildLabel);
    state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES, ...anat.anatomy };
    state.cupSize = anat.cupSize;
    state.braType = anat.braType;
    const nameEl = $('name') as HTMLInputElement | null;
    if (nameEl) nameEl.value = tpl.name;
    holisticDoc.name = tpl.name;
    holisticDoc.voice.voiceDesignPrompt = tpl.voice.timbrePrompt;
    holisticDoc.voice.kokoroFallbackId = tpl.voice.kokoroFallbackId;
    holisticDoc.voice.pitch = tpl.voice.basePitchSt;
    holisticDoc.voice.rate = tpl.voice.baseRate;
    holisticDoc.voice.voicePromptAudioRef = tpl.voice.auditionClip;
    holisticTabs.selectStudioVideoByFile(tpl.voice.auditionClip);
    toast(`Loaded ${tpl.code} ${tpl.name} (${tpl.metrics.heightCm}cm, ${tpl.metrics.weightKg}kg · Cup ${anat.cupSize} · ${tpl.buildLabel}) + voice blueprint.`);
  } else {
    state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES };
    state.cupSize = 'C';
    state.braType = 'everyday';
  }
  applyBodyShape(morphMeshes() as any, state.sliders, state.sculpt);
  redress(); applyIris();
  setView(state.view);
}

/** Crop the clean top-right neutral headshot box from a studio orthographic turnaround sheet for 1-click face fitting. */
async function cropTemplateHeadshotBlob(tpl: WomanCharacterTemplate): Promise<Blob> {
  const url = `/__rig-refs/${encodeURIComponent(tpl.sheetFile)}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${tpl.sheetFile}`);
  const rawBlob = await resp.blob();
  const objUrl = URL.createObjectURL(rawBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('Image decode failed'));
      im.src = objUrl;
    });
    const sx = Math.round(img.naturalWidth * 0.745);
    const sy = Math.round(img.naturalHeight * 0.045);
    const sw = Math.round(img.naturalWidth * 0.245);
    const sh = Math.round(img.naturalHeight * 0.425);
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = Math.round(512 * (sh / Math.max(1, sw)));
    const ctx2 = cv.getContext('2d');
    if (!ctx2) return rawBlob;
    ctx2.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
    const cropped = await new Promise<Blob | null>((res) => cv.toBlob(res, 'image/png'));
    return cropped ?? rawBlob;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

async function fitTemplateFace(id: string) {
  const tpl = WOMAN_TEMPLATE_BY_ID.get(id);
  if (!tpl) return;
  wearLook(id);
  renderPanel();
  toast(`Fitting 3D face & projecting studio headshot for ${tpl.code} ${tpl.name}…`);
  try {
    const headshot = await cropTemplateHeadshotBlob(tpl);
    const res = await faceTools.loadPhoto(headshot, {
      showOverlay: false,
      focusCamera: true,
      autoMatch: true,
      projectTexture: true,
    });
    if (res && dresser?.map) {
      await applySkinTexture(dresser.map, state.sliders, state.skin, undefined, faceTintNow(), headSkinNow()).catch(() => {});
    }
    toast(res ? `Fitted 3D likeness from ${tpl.code} ${tpl.name}'s studio sheet.` : `Loaded ${tpl.code} ${tpl.name} rig (face detector returned no overlay).`);
  } catch (err) {
    toast(`Face fit error for ${tpl.name}: ${(err as Error)?.message ?? String(err)}`);
  }
}

app.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!el) return;
  const d = el.dataset;
  if (d.mediumMode) { setActivePreview(d.mediumMode as ActiveMediumPreview); return; }
  if (d.roleMode) { setRoleMode(d.roleMode as Role); return; }
  if (d.qualityMode) { setQualityMode(d.qualityMode as CharacterQualityMode); return; }
  if (holisticTabs.click(el)) return;
  if (faceTools.click(el)) return;
  const outfitChanged = () => { state.look = ''; redress(); renderPanel(); };
  if (d.tab) {
    state.tab = d.tab as Tab;
    document.querySelectorAll('.ad-tab').forEach((b) => b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === d.tab)));
    if (d.tab === 'face' && state.view === 'full' && !creatureStage?.active) setView('face');
    renderPanel();
  }
  else if (d.view) setView(d.view as keyof typeof VIEWS);
  else if (d.motion) setMotion(d.motion as typeof motion);
  else if (d.lightPreset) { setLightingPreset(d.lightPreset as LightingPresetId); toast(`Studio Lighting: ${el.textContent?.trim() ?? d.lightPreset}`); }
  else if (el.dataset.sculptReset !== undefined) { for (const c of SCULPT) if (c.face) delete state.sculpt[c.id]; applyBody(); renderPanel(); }
  else if (d.animal) { loadAnimalBase(d.animal); renderPanel(); }
  else if (d.animalAction) {
    const act = d.animalAction as AnimalActionId;
    creatureStage?.setAnimalAction(act);
    const barMode: typeof motion = act === 'idle' || act === 'sit' || act === 'graze' || act === 'play-bow' || act === 'howl' || act === 'shake-off'
      ? 'still'
      : act === 'run' ? 'run'
        : act === 'jump' || act === 'kick' ? 'jump'
          : 'walk';
    motion = barMode;
    document.querySelectorAll<HTMLButtonElement>('[data-motion]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.motion === barMode)));
    updateStat();
    renderPanel();
    toast(`Playing CC0 mocap: ${el.textContent?.trim() ?? act}`);
  }
  else if (d.animalFurToggle !== undefined) {
    const next = !(creatureStage?.getAnimalFurState().furEnabled ?? true);
    creatureStage?.setAnimalFurEnabled(next);
    renderPanel();
    toast(next ? '3D Volumetric Fur Shells: ON' : '3D Volumetric Fur Shells: OFF');
  }
  else if (d.animalGroomToggle !== undefined) {
    const next = !(creatureStage?.getAnimalFurState().groomEnabled ?? true);
    creatureStage?.setAnimalGroomEnabled(next);
    renderPanel();
    toast(next ? 'Plajah AAA Hair Cards (Mane/Tail/Ruff): ON' : 'Plajah AAA Hair Cards: OFF');
  }
  else if (d.exitAnimal !== undefined) { exitCreatureMode(); setView('full'); renderPanel(); }
  else if (d.xrayToggle !== undefined) {
    const next = state.xrayCutaway > 0.05 ? 0 : 0.72;
    setXRayCutaway(next);
    toast(next > 0 ? 'X-Ray Anatomy Cutaway ON — live beating heart, lungs, diaphragm & internal organs visible.' : 'Restored opaque skin & wardrobe.');
    renderPanel();
  } else if (d.testStrike !== undefined) {
    dresser?.soft?.footStrike('both', 1.75 * state.gaitForce);
    physicsBridge.injectFootStrike('both', 1.75 * state.gaitForce);
    toast(`Fired ${state.gaitForce.toFixed(2)}× G foot-strike shockwave through calves, thighs, glutes, belly & chest!`);
  } else if (d.cup) {
    const cSpec = CUP_SIZE_BY_ID[d.cup as CupSizeId];
    if (cSpec) {
      state.cupSize = cSpec.id;
      state.anatomy.bustSize = cSpec.bustSize;
      syncBodyComposition();
      renderPanel();
      toast(`Set Cup ${cSpec.label} (${cSpec.massGrams}g/side) · ${BRA_TYPE_BY_ID[state.braType].label} · ${humanComp.softTissue.breastFreqHz} Hz bounce physics.`);
    }
  } else if (d.bra) {
    const bSpec = BRA_TYPE_BY_ID[d.bra as BraTypeId];
    if (bSpec) {
      state.braType = bSpec.id;
      syncBodyComposition();
      renderPanel();
      toast(`Applied ${bSpec.label}: -${bSpec.bounceReductionPct}% bounce reduction & updated garment bust drape.`);
    }
  } else if (d.windPreset) {
    if (d.windPreset === 'calm') state.wind = { speedMs: 0, directionDeg: state.wind.directionDeg, gustiness: 0 };
    else if (d.windPreset === 'breeze') state.wind = { speedMs: 3.2, directionDeg: 25, gustiness: 0.35 };
    else if (d.windPreset === 'gust') state.wind = { speedMs: 9.5, directionDeg: 35, gustiness: 0.65 };
    else if (d.windPreset === 'storm') state.wind = { speedMs: 16.5, directionDeg: 18, gustiness: 0.88 };
    if (dresser) dresser.windEnv = { ...state.wind };
    renderPanel();
    toast(`Wind Tunnel: ${d.windPreset} (${state.wind.speedMs.toFixed(1)} m/s @ ${Math.round(state.wind.directionDeg)}°).`);
  } else if (d.anatReset !== undefined) {
    state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES };
    state.cupSize = 'C';
    state.braType = 'everyday';
    state.anatProfile = '';
    syncBodyComposition();
    renderPanel();
  } else if (d.anatProfile) {
    const prof = ANATOMICAL_BODY_PROFILES.find((x) => x.id === d.anatProfile);
    if (prof) {
      exitCreatureMode();
      state.anatProfile = prof.id;
      state.preset = '';
      state.sliders = { ...Object.fromEntries(SLIDERS.map((s) => [s.id, s.default])), ...prof.sliders };
      for (const c of SCULPT) if (!c.face) delete state.sculpt[c.id];
      Object.assign(state.sculpt, prof.sculpt);
      state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES, ...prof.anatomy };
      if (prof.id === 'fem-voluptuous') state.cupSize = 'F';
      else if (prof.id === 'fem-hourglass') state.cupSize = 'D';
      else if (prof.id === 'fem-athletic') { state.cupSize = 'B'; state.braType = 'sports'; }
      else if (prof.id === 'fem-petite-wiry') state.cupSize = 'A';
      else if (prof.id === 'fem-mature-natural') { state.cupSize = 'D'; state.braType = 'bralette'; }
      else if (prof.id === 'fem-pear') state.cupSize = 'B';
      if (!state.projectedHead && state.outfit.brows === 'none') state.outfit.brows = 'natural';
      applyBody();
      setView(state.view);
      renderPanel();
      toast(`Applied ${prof.label} (${humanComp.heightCm}cm, ${humanComp.weightKg}kg, ${humanComp.bodyFatPct}% fat, WHR ${humanComp.waistToHipRatio}).`);
    }
  }
  else if (d.look) { wearLook(d.look); renderPanel(); }
  else if (d.templateFit) { void fitTemplateFace(d.templateFit); }
  else if (d.preset) {
    const p = BODY_PRESETS.find((x) => x.id === d.preset)!;
    state.preset = p.id;
    state.anatProfile = '';
    state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES };
    state.cupSize = 'C';
    state.braType = 'everyday';
    state.sliders = { ...Object.fromEntries(SLIDERS.map((s) => [s.id, s.default])), ...(p.sliders as Record<string, number>) };
    // Reset body sculpt channels and apply the archetype's sculpted anatomy while preserving custom face sculpts!
    for (const c of SCULPT) if (!c.face) delete state.sculpt[c.id];
    if (p.sculpt) Object.assign(state.sculpt, p.sculpt);
    applyBody(); setView(state.view); renderPanel();
  } else if (d.slot !== undefined) {
    const slot = d.slot as Slot, id = d.garment || undefined;
    state.outfit[slot] = id;
    if (slot === 'full' && id) { state.outfit.top = undefined; state.outfit.bottom = undefined; }
    if ((slot === 'top' || slot === 'bottom') && id) state.outfit.full = undefined;
    outfitChanged();
  } else if (d.hair) {
    state.outfit.hair = d.hair;
    // Clear stale extracted sheet profile when manually switching hairstyle presets so every style renders its true shape!
    delete state.outfit.hairProfile;
    outfitChanged();
  } else if (d.haircolor) {
    state.outfit.hairColor = d.haircolor;
    if (state.outfit.hairProfile) {
      const c = new THREE.Color(d.haircolor);
      state.outfit.hairProfile = {
        ...state.outfit.hairProfile,
        rootHex: `#${c.clone().multiplyScalar(0.76).getHexString()}`,
        midHex: d.haircolor,
        tipHex: `#${c.clone().offsetHSL(0.008, 0.05, 0.08).getHexString()}`,
      };
    }
    outfitChanged();
  } else if (d.hairToggle) {
    const curStyle = HAIR_STYLES.find((h) => h.id === state.outfit.hair) ?? HAIR_STYLES[0];
    const base = state.outfit.hairProfile ?? defaultProfileForStyle(curStyle, state.outfit.hairColor);
    const next = { ...base };
    if (d.hairToggle === 'halfUp') {
      next.halfUpGather = !next.halfUpGather;
      if (next.halfUpGather) next.earExposed = true;
    } else if (d.hairToggle === 'earExposed') {
      next.earExposed = !(next.earExposed ?? next.halfUpGather);
    }
    state.outfit.hairProfile = next;
    outfitChanged();
  } else if (d.hairSculptReset !== undefined) {
    delete state.outfit.hairProfile;
    outfitChanged();
  } else if (d.hairSheet) {
    const fname = decodeURIComponent(d.hairSheet);
    const title = d.hairSheetName || nice(fname);
    openHairSheetPicker({
      imageUrl: `/__refs/${encodeURIComponent(fname)}`,
      title,
      sheetName: `${title} ${fname}`,
      onApply: (res, applyColor) => {
        state.outfit.hair = res.hairStyleId;
        if (applyColor) {
          state.outfit.hairColor = res.hairColor;
          state.outfit.hairProfile = res.hairProfile;
        } else {
          const c = new THREE.Color(state.outfit.hairColor || '#2d2520');
          state.outfit.hairProfile = {
            ...res.hairProfile,
            rootHex: `#${c.clone().multiplyScalar(0.76).getHexString()}`,
            midHex: state.outfit.hairColor,
            tipHex: `#${c.clone().offsetHSL(0.008, 0.05, 0.08).getHexString()}`,
          };
        }
        outfitChanged();
        toast(`Applied ${res.summary} from reference sheet.`);
      },
    });
  } else if (d.hairUpload !== undefined) {
    const inp = document.getElementById('ad-hair-upload-input') as HTMLInputElement | null;
    if (inp) {
      inp.value = '';
      inp.onchange = () => {
        const file = inp.files?.[0];
        if (!file) return;
        const url = URL.createObjectURL(file);
        openHairSheetPicker({
          imageUrl: url,
          title: file.name.replace(/\.[^.]+$/, ''),
          sheetName: file.name,
          onApply: (res, applyColor) => {
            state.outfit.hair = res.hairStyleId;
            if (applyColor) {
              state.outfit.hairColor = res.hairColor;
              state.outfit.hairProfile = res.hairProfile;
            } else {
              const c = new THREE.Color(state.outfit.hairColor || '#2d2520');
              state.outfit.hairProfile = {
                ...res.hairProfile,
                rootHex: `#${c.clone().multiplyScalar(0.76).getHexString()}`,
                midHex: state.outfit.hairColor,
                tipHex: `#${c.clone().offsetHSL(0.008, 0.05, 0.08).getHexString()}`,
              };
            }
            outfitChanged();
            toast(`Applied ${res.summary} from ${file.name}.`);
            URL.revokeObjectURL(url);
          },
        });
      };
      inp.click();
    }
  }
  else if (d.beard) { state.outfit.beard = d.beard; outfitChanged(); }
  else if (d.brows) { state.outfit.brows = d.brows; outfitChanged(); }
  else if (d.gear) {
    const item = ACCESSORY_BY_ID.get(d.gear);
    const on = state.outfit.gear.includes(d.gear);
    state.outfit.gear = state.outfit.gear.filter((g) => g !== d.gear && ACCESSORY_BY_ID.get(g)?.slot !== item?.slot);
    if (!on) state.outfit.gear.push(d.gear);
    outfitChanged();
  }
  else if (d.clearPhotoFace !== undefined) {
    state.projectedHead = null;
    state.faceShape = null;
    state.faceLook = '';
    pendingLikeness = null;
    state.expression = 'neutral';
    perfLook = '';
    face?.play(null);
    holisticTabs.emotionEngineActive = false;
    holisticTabs.activeTimelineId = '';
    holisticTabs.actingDirector.stopScene();
    liveFaceChannels = {};
    if (state.outfit.brows === 'none') state.outfit.brows = 'natural';
    faceTools.invalidate();
    redress();
    saveDraftLocal();
    renderPanel();
    toast('Cleared projected photo face and reset to neutral closed-lip expression.');
  }
  else if (d.perf) void togglePerformance();
  else if (d.expr) {
    state.expression = d.expr;
    if (perfLook) { perfLook = ''; face?.play(null); }
    if (d.expr === 'neutral') {
      holisticTabs.emotionEngineActive = false;
      holisticTabs.activeTimelineId = '';
      holisticTabs.actingDirector.stopScene();
      liveFaceChannels = {};
    }
    renderPanel();
    if (state.view === 'full') setView('face');
  }
  else if (d.skin) { state.skin = d.skin; applySkin(); renderPanel(); }
  else if (d.iris) { state.iris = d.iris; applyIris(); renderPanel(); }
  else if (el.id === 'save') void save().then((ok) => toast(ok ? `Saved ${currentConfig().name}. Apex will use this character next time it loads.` : 'Saved to this device.'));
  else if (el.id === 'drive') void save().then(() => { location.href = `http://${location.hostname}:4332/region.html`; });
});
app.addEventListener('change', (e) => {
  const el = e.target;
  if (el instanceof HTMLSelectElement) holisticTabs.input(el);
});
app.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement | HTMLTextAreaElement;
  if (holisticTabs.input(el)) return;
  if (el instanceof HTMLInputElement && faceTools.input(el)) return;
  if (!(el instanceof HTMLInputElement)) return;
  const id = el.dataset.slider;
  if (!id) return;
  const v = parseFloat(el.value);
  if (id.startsWith('hs-')) {
    const curStyle = HAIR_STYLES.find((h) => h.id === state.outfit.hair) ?? HAIR_STYLES[0];
    const hp = { ...(state.outfit.hairProfile ?? defaultProfileForStyle(curStyle, state.outfit.hairColor)) };
    const key = id.slice(3);
    const outEl = document.getElementById(`o-${id}`);
    el.style.setProperty('--fill', `${((v - parseFloat(el.min)) / (parseFloat(el.max) - parseFloat(el.min))) * 100}%`);
    if (key === 'length') {
      hp.backLengthRatio = v;
      hp.leftLengthRatio = v;
      hp.rightLengthRatio = v;
      if (outEl) outEl.textContent = `${Math.round(v * 100)}%`;
    } else if (key === 'crown') {
      hp.crownLiftM = Math.round(v * 10) / 10000;
      hp.crownProfileMm = [Math.round(v * 0.42 * 10) / 10, v, Math.round(v * 1.06 * 10) / 10, Math.round(v * 0.74 * 10) / 10];
      if (outEl) outEl.textContent = `${v.toFixed(1)} mm`;
    } else if (key === 'wave') {
      hp.waveAmplitude = v;
      hp.waveFrequency = Math.round((1.7 + v * 2.4) * 10) / 10;
      if (outEl) outEl.textContent = `${Math.round(v * 100)}%`;
    } else if (key === 'bangs') {
      hp.bangsCoverage = v;
      if (outEl) outEl.textContent = `${Math.round(v * 100)}%`;
    } else if (key === 'part') {
      hp.partPosition = v;
      if (outEl) outEl.textContent = Math.abs(v) < 0.08 ? 'Center' : v < 0 ? `L ${Math.round(-v * 100)}` : `R ${Math.round(v * 100)}`;
    }
    state.outfit.hairProfile = hp;
    state.look = '';
    scheduleRedress(90);
    return;
  }
  if (id.startsWith('env-')) {
    const key = id.slice(4);
    el.style.setProperty('--fill', `${((v - parseFloat(el.min)) / Math.max(1e-6, parseFloat(el.max) - parseFloat(el.min))) * 100}%`);
    const o = document.getElementById(`o-${id}`);
    if (key === 'gaitForce') {
      state.gaitForce = v;
      if (o) o.textContent = `${v.toFixed(2)}× G`;
    } else if (key === 'windSpeed') {
      state.wind.speedMs = v;
      if (dresser) dresser.windEnv = { ...state.wind };
      if (o) o.textContent = `${v.toFixed(1)} m/s`;
    } else if (key === 'windDir') {
      state.wind.directionDeg = v;
      if (dresser) dresser.windEnv = { ...state.wind };
      if (o) o.textContent = `${Math.round(v)}°`;
    } else if (key === 'windGust') {
      state.wind.gustiness = v;
      if (dresser) dresser.windEnv = { ...state.wind };
      if (o) o.textContent = `${Math.round(v * 100)}%`;
    }
    return;
  }
  if (id === 'ani-speed') {
    creatureStage?.setAnimalSpeed(v);
    el.style.setProperty('--fill', `${((v - 0.5) / 1.1) * 100}%`);
    const o = document.getElementById('o-ani-speed');
    if (o) o.textContent = `${v.toFixed(2)}×`;
    return;
  }
  if (id === 'ani-fur-len') {
    creatureStage?.setAnimalFurLengthScale(v);
    el.style.setProperty('--fill', `${((v - 0.4) / 1.4) * 100}%`);
    const o = document.getElementById('o-ani-fur-len');
    if (o) o.textContent = `${Math.round(v * 100)}%`;
    return;
  }
  if (id === 'an-xray') {
    setXRayCutaway(v);
    el.style.setProperty('--fill', `${(v / 0.85) * 100}%`);
    const o = document.getElementById(`o-${id}`);
    if (o) o.textContent = v <= 0.02 ? 'Opaque' : `${Math.round(v * 100)}% Glass`;
    return;
  }
  if (id.startsWith('an-')) {
    const key = id.slice(3) as keyof AnatomicalShapeControls;
    state.anatomy[key] = v;
    state.anatProfile = '';
    el.style.setProperty('--fill', `${((v + 1) / 2) * 100}%`);
    const o = document.getElementById(`o-${id}`);
    if (o) o.textContent = `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
    syncBodyComposition();
    return;
  }
  if (id.startsWith('sc-')) {
    const key = id.slice(3);
    const ch = SCULPT_BY_ID.get(key);
    const min = parseFloat(el.min), max = parseFloat(el.max);
    state.sculpt[key] = v;
    el.style.setProperty('--fill', `${((v - min) / Math.max(1e-6, max - min)) * 100}%`);
    const o = document.getElementById(`o-${id}`); if (o) o.textContent = `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
    if (ch?.face) {
      // Silky 60 FPS GPU face sculpting (body + eyeballs + 3D brows + lashes) with auto Face close-up and ZERO mid-drag redress stutter!
      if (state.view === 'full' && !creatureStage?.active) setView('face');
      applyBodyShape(morphMeshes() as any, state.sliders, state.sculpt);
      // Only refit hair/gear lazily after user pauses dragging outer skull/ear boundaries
      if (/^(headWidth|headHeight|headDepth|headFat|headRound|headOval|foreheadHeight|foreheadSlope|earSize|earOut)$/.test(key)) {
        scheduleRedress(650);
      }
    } else {
      applyBody();
    }
    return;
  }
  state.sliders[id] = v; state.preset = '';
  el.style.setProperty('--fill', `${((v - parseFloat(el.min)) / (parseFloat(el.max) - parseFloat(el.min))) * 100}%`);
  const out = document.getElementById(`o-${id}`);
  if (out) out.textContent = id === 'age' ? `${Math.round(v)} yrs` : id === 'sex' ? (v < 0.34 ? 'Feminine' : v > 0.66 ? 'Masculine' : 'Between') : `${Math.round(v * 100)}`;
  document.querySelectorAll('.ad-preset').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  applyBody();
});

// ── save ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function currentConfig(): AvatarConfig {
  return normaliseAvatar({ version: 1, name: ($('name') as HTMLInputElement).value, sliders: state.sliders, skin: state.skin, iris: state.iris,
    preset: state.preset || undefined, look: state.look || undefined, outfit: state.outfit, sculpt: state.sculpt,
    faceLook: state.faceLook || undefined, faceShape: state.faceShape ?? undefined, head: state.projectedHead ?? undefined });
}
async function mountBuildCloth() {
  if (!sceneRoot) return null;
  syncHolisticDoc();
  // Clear overlapping AvatarDresser cut slots so Plajah Build XPBD garments drape over the bare/modesty body cleanly.
  const buildSlots = new Set(holisticDoc.wardrobe.garments.filter((g) => g.buildTemplateId).map((g) => g.slot));
  let clearedAny = false;
  for (const s of ['full', 'top', 'outer', 'bottom'] as const) {
    if ((buildSlots.has(s) || buildSlots.has('full')) && state.outfit[s]) {
      state.outfit[s] = undefined;
      clearedAny = true;
    }
  }
  if (clearedAny) {
    state.look = '';
    redress();
  }
  if (poser) poser.begin();
  mountedBuildCloth?.dispose();
  mountedBuildCloth = null;
  const mounted = await mountCharacterBuildCloth(holisticDoc, sceneRoot, dresser?.body ?? null, {
    seconds: 0.85,
    spacingMm: 26,
    preferWebGpu: true,
  });
  mountedBuildCloth = mounted;
  updateStat();
  return mounted
    ? {
        backend: mounted.backend,
        simMs: mounted.simMs,
        verts: mounted.verts,
        tris: mounted.tris,
        size: mounted.size,
        garmentCount: mounted.garmentCount,
      }
    : null;
}

function clearBuildCloth() {
  mountedBuildCloth?.dispose();
  mountedBuildCloth = null;
  updateStat();
}

function applyHolisticDoc(next: PlajahCharacterDoc, opts?: { deferRedress?: boolean }) {
  exitCreatureMode();
  holisticDoc = next;
  const cfg = toAvatarConfig(next);
  state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES, ...next.anatomy.shapeControls };
  Object.assign(state.sliders, cfg.sliders);
  state.skin = cfg.skin;
  state.iris = cfg.iris;
  const lookMeta = cfg.look ? LOOK_BY_ID.get(cfg.look) : null;
  state.sculpt = lookMeta && !lookMeta.head?.tex && !cfg.head
    ? sanitizeCatalogLookSculpt(cfg.sculpt, false, (k) => Boolean(SCULPT_BY_ID.get(k)?.face))
    : { ...(cfg.sculpt ?? {}) };
  state.outfit = { ...cfg.outfit, gear: [...cfg.outfit.gear] };
  state.faceLook = cfg.faceLook && lookHasVerifiedFaceFit(LOOK_BY_ID.get(cfg.faceLook)) ? cfg.faceLook : '';
  state.faceShape = cfg.faceShape ?? null;
  state.projectedHead = null;
  state.look = '';
  const nameEl = $('name') as HTMLInputElement | null;
  if (nameEl) { nameEl.value = next.name || cfg.name; savedHumanName = nameEl.value; }
  applyBodyShape(morphMeshes() as any, state.sliders, state.sculpt);
  syncBodyComposition();
  if (!opts?.deferRedress) {
    redress();
    applyIris();
    renderPanel();
  }
}

/** Auto-save working draft to localStorage only (does NOT overwrite Apex's player.json driver avatar). */
function saveDraftLocal(): void {
  syncHolisticDoc();
  holisticDoc.updatedAt = Date.now();
  const cfg = currentConfig();
  try {
    localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(cfg));
    localStorage.setItem(HOLISTIC_STORAGE_KEY, JSON.stringify(holisticDoc));
  } catch {
    try {
      const slim = cfg.head?.tex?.startsWith('data:') ? { ...cfg, head: undefined } : cfg;
      localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(slim));
    } catch { /* ignore quota */ }
  }
}

async function save(): Promise<boolean> {
  syncHolisticDoc();
  holisticDoc.updatedAt = Date.now();
  const cfg = currentConfig();
  let serverOk = false;
  let storedCfg = cfg;
  try {
    const resp = await fetch('/__player', { method: 'POST', body: JSON.stringify(cfg) });
    serverOk = resp.ok;
    if (serverOk) {
      const info = await resp.json().catch(() => null) as { headTex?: string | null } | null;
      if (info?.headTex && cfg.head) {
        // Store the compact saved filename (not a 350 KB base64 PNG) in localStorage so quota never overflows
        storedCfg = { ...cfg, head: { ...cfg.head, tex: info.headTex } };
      }
    }
  } catch { serverOk = false; }
  try {
    localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(storedCfg));
    localStorage.setItem(HOLISTIC_STORAGE_KEY, JSON.stringify(holisticDoc));
  } catch {
    // If localStorage quota is full, retry without inline data URL so body/outfit/faceShape stay persisted
    try {
      const slim = storedCfg.head?.tex?.startsWith('data:') ? { ...storedCfg, head: undefined } : storedCfg;
      localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(slim));
    } catch { /* ignore storage quota errors; disk player.json is authoritative */ }
  }
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'PLAJAH_CHARACTER_SAVED', doc: holisticDoc, config: storedCfg }, '*');
  }
  return serverOk;
}

function applyAvatarConfigToState(cfg: AvatarConfig): boolean {
  const lockedLook = (cfg.look && !canLoadLookId(cfg.look, ctx, LOOK_BY_ID.get(cfg.look)))
    || (cfg.faceLook && !canLoadLookId(cfg.faceLook, ctx, LOOK_BY_ID.get(cfg.faceLook)));
  const headTex = cfg.head?.tex ?? '';
  const restrictedHeadTex = !ctx.plajahStudio && /(?:rhea|sayo|anchor|era-)/i.test(headTex);
  const staleAnchorDraft = !ctx.plajahStudio && (
    cfg.name === 'Human-Big cat hybrid'
    || cfg.outfit?.outer === 'blazer-anchor'
  );
  if (lockedLook || restrictedHeadTex || staleAnchorDraft) {
    const tpl = WOMAN_TEMPLATE_BY_ID.get('tpl-ar-01-layla');
    const fallback = WOMAN_TEMPLATE_LOOKS.find((w) => w.id === 'tpl-ar-01-layla')
      ?? LOOK_BY_ID.get('race-day-f')
      ?? LOOK_BY_ID.get('race-day')!;
    state.sliders = { ...Object.fromEntries(SLIDERS.map((s) => [s.id, s.default])), ...fallback.body };
    state.skin = fallback.skin; state.iris = fallback.iris ?? '#3c2518';
    state.preset = ''; state.look = fallback.id;
    state.outfit = { ...fallback.outfit, gear: [...fallback.outfit.gear] };
    state.sculpt = sanitizeCatalogLookSculpt(fallback.sculpt, false, (k) => Boolean(SCULPT_BY_ID.get(k)?.face));
    state.faceLook = ''; state.faceShape = null; state.projectedHead = null;
    state.expression = 'neutral';
    if (tpl) {
      const anat = anthropometricsToAnatomy(tpl.metrics, tpl.buildLabel);
      state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES, ...anat.anatomy };
      state.cupSize = anat.cupSize;
      state.braType = anat.braType;
    } else {
      state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES };
      state.cupSize = 'C';
      state.braType = 'everyday';
    }
    const nameEl = $('name') as HTMLInputElement | null;
    if (nameEl) nameEl.value = tpl ? tpl.name : fallback.name;
    return true;
  }
  Object.assign(state.sliders, cfg.sliders);
  state.skin = cfg.skin;
  state.iris = cfg.iris;
  state.preset = cfg.preset ?? '';
  state.look = cfg.look ?? '';
  state.outfit = { ...cfg.outfit, gear: [...cfg.outfit.gear] };
  const lookMeta = cfg.look ? (LOOK_BY_ID.get(cfg.look) ?? WOMAN_TEMPLATE_LOOKS.find((w) => w.id === cfg.look)) : null;
  state.sculpt = lookMeta && !lookMeta.head?.tex && !cfg.head
    ? sanitizeCatalogLookSculpt(cfg.sculpt, false, (k) => Boolean(SCULPT_BY_ID.get(k)?.face))
    : { ...(cfg.sculpt ?? {}) };
  state.faceLook = cfg.faceLook && lookHasVerifiedFaceFit(LOOK_BY_ID.get(cfg.faceLook)) ? cfg.faceLook : '';
  state.faceShape = cfg.faceShape ?? null;
  state.projectedHead = cfg.head ?? null;
  const tpl = cfg.look ? WOMAN_TEMPLATE_BY_ID.get(cfg.look) : undefined;
  if (tpl) {
    const anat = anthropometricsToAnatomy(tpl.metrics, tpl.buildLabel);
    state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES, ...anat.anatomy };
    state.cupSize = anat.cupSize;
    state.braType = anat.braType;
  }
  const nameEl = $('name') as HTMLInputElement | null;
  if (nameEl) nameEl.value = cfg.name;
  return false;
}

async function restoreFromDiskIfNeeded(hadLocal: boolean): Promise<boolean> {
  if (hadLocal && state.projectedHead) return false;
  try {
    const resp = await fetch('/__player', { cache: 'no-store' });
    if (!resp.ok) return false;
    const diskCfg = normaliseAvatar(await resp.json());
    if (hadLocal && !diskCfg.head && !diskCfg.faceShape) return false;
    applyAvatarConfigToState(diskCfg);
    holisticDoc = fromAvatarConfig(diskCfg);
    try { localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(diskCfg)); } catch { /* ignore */ }
    if (sceneRoot && dresser) {
      applyBodyShape(morphMeshes() as any, state.sliders, state.sculpt);
      redress();
      applyIris();
      renderPanel();
    }
    return true;
  } catch { return false; }
}

window.addEventListener('message', (ev) => {
  const msg = ev.data;
  if (msg && msg.type === 'PLAJAH_CHARACTER_LOAD' && msg.doc?.schema === 'plajah.character/2') {
    applyHolisticDoc(msg.doc as PlajahCharacterDoc);
    toast(`Loaded ${msg.doc.name || 'character'} into Holistic Rigger.`);
  }
});
function restore() {
  try {
    const rawHolistic = localStorage.getItem(HOLISTIC_STORAGE_KEY);
    if (rawHolistic) {
      const parsed = JSON.parse(rawHolistic) as PlajahCharacterDoc;
      if (parsed?.schema === 'plajah.character/2') holisticDoc = parsed;
    }
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (!raw) return false;
    const cfg = normaliseAvatar(JSON.parse(raw));
    const sanitized = applyAvatarConfigToState(cfg);
    if (sanitized) {
      const cleanCfg = currentConfig();
      holisticDoc = fromAvatarConfig(cleanCfg);
      try {
        localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(cleanCfg));
        localStorage.setItem(HOLISTIC_STORAGE_KEY, JSON.stringify(holisticDoc));
      } catch { /* ignore quota */ }
    } else if (!rawHolistic) {
      holisticDoc = fromAvatarConfig(cfg);
    }
    return true;
  } catch { return false; }
}

/** Live 2D layered mesh rig preview driven by the exact same motion, breathing, and speaking state as 3D. */
function render2DStage(nowSec: number, talkOpen: number) {
  const cv = document.getElementById('cv2d') as HTMLCanvasElement | null;
  if (!cv || holisticDoc.mediums.activePreview !== '2d_rig') return;
  const g = cv.getContext('2d');
  if (!g) return;
  const W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);

  if (puppet2D) {
    const blinkCycle = nowSec % 3.8;
    const blink = blinkCycle > 3.66 ? Math.sin(((blinkCycle - 3.66) / 0.14) * Math.PI) : 0;
    const sway = motion === 'still' ? Math.sin(nowSec * 1.1) * 0.08 : Math.sin(mPhase) * (motion === 'run' ? 0.28 : 0.16);
    const happy = state.expression === 'smile' || state.expression === 'grin' ? 0.75 : (liveFaceChannels.mouthSmileLeft ?? 0);
    puppet2D.render(g, W, H, {
      expressions: {
        aa: Math.max(talkOpen, liveFaceChannels.jawOpen ?? 0),
        oh: liveFaceChannels.mouthFunnel ?? 0,
        ou: liveFaceChannels.mouthPucker ?? 0,
        happy,
        blink: Math.max(blink, liveFaceChannels.eyeBlinkLeft ?? 0),
      },
      head: { x: Math.sin(nowSec * 0.8) * 0.06, y: sway, z: sway * 0.35 },
    });
    g.fillStyle = 'rgba(10,8,16,0.72)';
    g.fillRect(10, H - 34, W - 20, 24);
    g.fillStyle = 'rgba(243,238,248,0.85)';
    g.font = '600 11.5px Outfit, sans-serif';
    g.fillText(`2D Live Puppet · ${holisticDoc.rig2d.layers.length} layers · ${holisticDoc.voice.ttsProvider} · ${holisticDoc.anatomy.contract}`, 18, H - 18);
    return;
  }

  const breathe = Math.sin(nowSec * 2.1) * 3;
  const sway = motion === 'still' ? Math.sin(nowSec * 1.4) * 3 : Math.sin(mPhase) * (motion === 'run' ? 18 : 10);
  const sorted = [...holisticDoc.rig2d.layers].sort((a, b) => a.zOrder - b.zOrder);
  const clothColor = holisticDoc.wardrobe.garments[0]?.colour ?? '#7c9cbf';
  for (const layer of sorted) {
    const [bx, by, bw, bh] = layer.bbox;
    const x = bx * W, y = by * H + (layer.role === 'legs' ? 0 : breathe * (0.4 + layer.pseudoDepth * 0.6));
    const w = bw * W, h = bh * H;
    const ox = layer.spring ? sway * (layer.spring.maxDeg / 18) : layer.role.includes('arm') ? sway * 0.6 : 0;
    g.save();
    g.translate(x + w / 2 + ox, y + h / 2);
    if (layer.role.includes('arm')) g.rotate((layer.role === 'front_arm' ? 1 : -1) * sway * 0.015);
    g.fillStyle =
      layer.role.includes('hair') ? holisticDoc.hair.color
        : layer.role === 'head' ? holisticDoc.anatomy.skin
          : layer.role === 'torso' ? clothColor
            : layer.role === 'legs' ? '#2c3648'
              : 'rgba(210,180,165,0.85)';
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(-w / 2, -h / 2, w, h, layer.role === 'head' ? w * 0.45 : 18);
    g.fill();
    g.stroke();
    if (layer.role === 'head') {
      g.fillStyle = '#141118';
      g.beginPath(); g.arc(-w * 0.16, -h * 0.06, 5, 0, Math.PI * 2); g.arc(w * 0.16, -h * 0.06, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = talkOpen > 0.06 ? '#2a0f12' : 'rgba(60,25,25,0.7)';
      g.beginPath(); g.ellipse(0, h * 0.16, w * 0.14, Math.max(2.5, talkOpen * 18), 0, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  g.fillStyle = 'rgba(243,238,248,0.65)';
  g.font = '600 12px Outfit, sans-serif';
  g.fillText(`2D Layered Mesh Rig · ${sorted.length} layers · ${holisticDoc.voice.ttsProvider} · ${holisticDoc.anatomy.contract}`, 16, H - 16);
}

// ── loop ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function setQualityMode(mode: CharacterQualityMode) {
  qualityGovernor.setMode(mode);
  latestQualityBudget = qualityGovernor.evaluate(camera.position.distanceTo(controls.target), { isHero: true });
  holisticTabs.previewQuality = mode === 'in_game' ? 'Game' : mode === 'cutscene' ? 'Cinema' : 'Auto';
  document.querySelectorAll<HTMLButtonElement>('[data-quality-mode]').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.qualityMode === mode)),
  );
  const wantShadow = mode === 'cutscene' ? 2048 : 1024;
  if (key.shadow.mapSize.x !== wantShadow) {
    key.shadow.mapSize.set(wantShadow, wantShadow);
    if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
  }
  updateStat();
  if (state.tab === 'rig') renderPanel();
}
const clock = new THREE.Clock();
void physicsBridge.init().then(() => {
  latestPhysicsTelemetry = physicsBridge.getTelemetry();
  updateStat();
  if (state.tab === 'rig') renderPanel();
}).catch(() => {});
function frame() {
  const frameDt=clock.getDelta();
  const dt=Math.min(.05,frameDt);
  const tCharStart = performance.now();
  const camDist = camera.position.distanceTo(controls.target);
  const mode = holisticTabs.previewQuality;
  const budget = (latestQualityBudget = qualityGovernor.evaluate(camDist, { isHero: true, isSpeaking: (liveFaceChannels.jawOpen ?? 0) > 0.04 }));
  const nativeRatio=Math.min(2,window.devicePixelRatio);
  const autoPreviewScale = mode === 'Auto' ? Math.min(budget.pixelRatioScale, previewScale.update(frameDt)) : budget.pixelRatioScale;
  const ratio = Math.min(budget.maxPixelRatio, nativeRatio * autoPreviewScale);
  if (!inCaptureRender) {
    const cin = budget.cinematicLightWeight;
    const lp = LIGHTING_PRESETS[activeLightingPreset];
    key.intensity += (lp.keyInt + cin * 0.30 - key.intensity) * Math.min(1, dt * 8);
    fill.intensity += (lp.fillInt + cin * 0.12 - fill.intensity) * Math.min(1, dt * 8);
    bounce.intensity += (lp.bounceInt + cin * 0.08 - bounce.intensity) * Math.min(1, dt * 8);
    rimL.intensity += (lp.rimLInt + cin * 0.34 - rimL.intensity) * Math.min(1, dt * 8);
    rimR.intensity += (lp.rimRInt + cin * 0.26 - rimR.intensity) * Math.min(1, dt * 8);
    scene.environmentIntensity += (lp.envInt + cin * 0.14 - scene.environmentIntensity) * Math.min(1, dt * 8);
    renderer.toneMappingExposure += (lp.exposure + cin * 0.06 - renderer.toneMappingExposure) * Math.min(1, dt * 8);
  }
  if(Math.abs(renderer.getPixelRatio()-ratio)>.001)renderer.setPixelRatio(ratio);
  const nowSec = performance.now() * 0.001;
  const performanceFace=holisticTabs.performanceChannels(nowSec);
  const talkOpen=liveFaceChannels.jawOpen??performanceFace.jawOpen??0;
  const actingFrame = (latestActingFrame = holisticTabs.stepActingDirector(dt, {
    voiceEnergy: talkOpen,
    allowMicroExpressions: budget.microExpressionsEnabled,
    allowPupilDilation: budget.pupilDilationEnabled,
  }));
  const emoFrame: EmotionalPerformanceFrame | null = actingFrame
    ? {
        timeSec: actingFrame.timeSec,
        dominantEmotion: actingFrame.dominantEmotion,
        vad: actingFrame.vad,
        faceChannels: actingFrame.arkit,
        headPose: actingFrame.headPose,
        bodyActing: actingFrame.bodyActing,
        audioProsody: actingFrame.audioProsody,
        blinkRateHz: actingFrame.blinkRateHz,
        activeCue: actingFrame.activeCue,
      }
    : holisticTabs.currentEmotionalFrame(nowSec, talkOpen);
  if (camGoal) {
    controls.target.lerp(camGoal.target, 1 - Math.exp(-dt * 6));
    camera.position.lerp(camGoal.pos, 1 - Math.exp(-dt * 6));
    if (camera.position.distanceTo(camGoal.pos) < 0.002) camGoal = null;
  }
  // Live inherent human physiology: real body composition + locomotion + emotional arousal -> BPM, cardiac output, breath, core temp, sweat, blood perfusion & 3D beating organs!
  const emoArousal = emoFrame ? Math.max(0, emoFrame.vad.arousal - 0.35) * 0.65 : 0;
  const emoFlush = emoFrame
    ? (emoFrame.dominantEmotion === 'angry_intense' ? 0.65
      : emoFrame.dominantEmotion === 'urgent_tense' ? 0.35
        : emoFrame.dominantEmotion === 'joyful' || emoFrame.dominantEmotion === 'playful_amused' ? 0.25
          : emoFrame.dominantEmotion === 'vulnerable_sad' ? -0.35 : 0)
    : 0;
  humanPhys = stepHumanPhysiology(humanPhys, humanComp, dt, {
    motion,
    emotionalArousal: emoArousal,
    manualExertion: holisticTabs.physExertion,
    autoSync: holisticTabs.physAutoLocomotion,
  });
  liveExertion = humanPhys.exertion;
  liveHeartRateBpm = humanPhys.heartRateBpm;
  livePulsePhase = humanPhys.systolicPulsePhase;
  const breathPhase = humanPhys.lungInflation;

  if (creatureStage?.active) {
    creatureStage.update(dt, motion, Math.min(1, Math.max(holisticTabs.physExertion, emoArousal)), camera.position, computeViewerWindVec(nowSec));
    controls.update();
    renderer.render(scene, camera);
    $('stat').dataset.debug = creatureStage.getDebugSummary();
    render2DStage(nowSec, talkOpen);
    requestAnimationFrame(frame);
    return;
  }

  stepMotion(dt, talkOpen, emoFrame);
  // the face: chosen expression + Plajah Emotional Performance Engine + coarticulated speech visemes + eye gaze
  if (face) {
    if (perfLook && perfLook !== state.faceLook) { perfLook = ''; face.play(null); }
    const baseExpr = EXPRESSIONS[state.expression] ?? {};
    const merged: Record<string, number> = { ...baseExpr, ...(emoFrame?.faceChannels ?? {}), ...performanceFace, ...liveFaceChannels };
    if (talkOpen > 0 && !("mouthFunnel" in performanceFace) && liveFaceChannels.jawOpen==null) {
      driveSpeechVisemes(nowSec, Math.min(1, talkOpen * 1.25), {
        energy: emoFrame ? emoFrame.audioProsody.energyGain : 1.0,
        baseSmile: state.expression === 'smile' ? 0.30 : emoFrame ? Math.max(0.04, emoFrame.vad.valence * 0.35) : 0.08,
      }, merged);
    }
    if(talkOpen>0)merged.jawOpen=talkOpen;
    face.expression = merged;
    face.life = !noBlink;
    if (noBlink) {
      face.lookAt = null;
    } else if (actingFrame && (Math.abs(actingFrame.gazeOffset.yaw) > 0.002 || Math.abs(actingFrame.gazeOffset.pitch) > 0.002)) {
      const headBoneG = sceneRoot?.getObjectByName('head');
      if (headBoneG) headBoneG.getWorldPosition(_headWorldPos);
      else _headWorldPos.set(sceneRoot?.position.x ?? 0, 1.62, sceneRoot?.position.z ?? 0);
      _gazeDir.subVectors(camera.position, _headWorldPos);
      const dLen = Math.max(0.4, _gazeDir.length());
      _gazeDir.divideScalar(dLen);
      _gazeRight.crossVectors(_gazeDir, _AY).normalize();
      _gazeTarget.copy(camera.position)
        .addScaledVector(_gazeRight, Math.sin(actingFrame.gazeOffset.yaw) * dLen)
        .addScaledVector(_AY, Math.sin(actingFrame.gazeOffset.pitch) * dLen);
      face.lookAt = _gazeTarget;
    } else {
      face.lookAt = camera.position;
    }
    if (qualityGovernor.shouldRunStep(budget.faceUpdateStride)) {
      face.update(dt * budget.faceUpdateStride, noBlink);
      latestWrinkles = applyFacialMicroDetail(skinMat, merged, {
        age: state.sliders.age,
        qualityWeight: holisticDoc.face.livingSkin.wrinkles ? budget.wrinkleDetailWeight : 0,
        intensity: holisticTabs.physWrinkleAmp,
        cutsceneOpticsWeight: budget.cinematicLightWeight,
        moisture: holisticTabs.physSweat,
      });
    }
    updateEyeOpticsLive(eyeMeshes, budget.pupilDilationEnabled && actingFrame ? actingFrame.pupilScale : 1.0, budget.eyeOpticsWeight);
  }
  // Drive full-body blood flow, cardiac pulse, sweat sheen, subcutaneous veins, SSS & beating 3D internal organs
  const actingFlush = actingFrame ? actingFrame.flushBias : emoFlush;
  const effFlush = Math.max(-1, Math.min(1, holisticTabs.physFlush + actingFlush * (holisticTabs.physAutoLocomotion ? 1 : 0)));
  const effSweat = Math.max(holisticTabs.physSweat, holisticTabs.physAutoLocomotion ? humanPhys.sweatRate : 0);
  const effVeins = Math.max(holisticTabs.physVeins, holisticTabs.physAutoLocomotion ? humanPhys.venousEngorgement : 0);
  const effSss = (holisticDoc.face.livingSkin.sss ? holisticTabs.physSss : 0) * budget.skinSssWeight;
  updateLivingSkinPhysiology(skinMat, {
    flush: effFlush,
    exertion: humanPhys.bloodPerfusion,
    sweat: effSweat,
    veins: effVeins,
    sss: effSss,
    pulsePhase: humanPhys.systolicPulsePhase,
  });
  dresser?.organs.update({
    heartBeatSpike: humanPhys.heartBeatSpike,
    lungInflation: humanPhys.lungInflation,
    bloodPerfusion: humanPhys.bloodPerfusion,
  });
  if (dresser?.muscles) {
    dresser.muscles.enabled = holisticDoc.anatomy.muscleCorrectives;
    dresser.muscles.strength = holisticTabs.physMuscleStrength;
    dresser.muscles.manualFlex = holisticTabs.physManualFlex;
  }
  if (dresser) dresser.windEnv = state.wind;
  if (qualityGovernor.shouldRunStep(budget.physicsTickStride)) {
    const vw = computeViewerWindVec(nowSec);
    const sx = sceneRoot?.position.x ?? 0, sy = sceneRoot?.position.y ?? 0, sz = sceneRoot?.position.z ?? 0;
    _bodyPosTuple[0] = sx; _bodyPosTuple[1] = sy + 0.96; _bodyPosTuple[2] = sz;
    const headBone = sceneRoot?.getObjectByName('head');
    if (headBone) { headBone.getWorldPosition(_headWorldPos); headBone.getWorldQuaternion(_headWorldQuat); }
    else { _headWorldPos.set(sx, sy + 1.62, sz); _headWorldQuat.identity(); }
    _headPosTuple[0] = _headWorldPos.x; _headPosTuple[1] = _headWorldPos.y; _headPosTuple[2] = _headWorldPos.z;
    // headWorldQuat already sampled above in O(1)
    // no redundant getWorldQuaternion call
    _headRotTuple[0] = _headWorldQuat.x; _headRotTuple[1] = _headWorldQuat.y; _headRotTuple[2] = _headWorldQuat.z; _headRotTuple[3] = _headWorldQuat.w;
    _camPosTuple[0] = camera.position.x; _camPosTuple[1] = camera.position.y; _camPosTuple[2] = camera.position.z;
    _windTuple[0] = vw.x; _windTuple[1] = vw.y; _windTuple[2] = vw.z;
    latestPhysicsTelemetry = physicsBridge.step({
      dt: dt * budget.physicsTickStride,
      bodyPos: _bodyPosTuple,
      headPos: _headPosTuple,
      headRot: _headRotTuple,
      camPos: _camPosTuple,
      wind: _windTuple,
      forcedLod: budget.physicsLod,
      poseFeatures: derivePoseFleshFeatures({
        motion, phase: mPhase, gaitForce: state.gaitForce, muscleTone: state.sliders.muscle ?? 0.5,
        exertion: liveExertion, manualFlex: holisticTabs.physManualFlex,
        actingTension: actingFrame ? actingFrame.bodyActing.shoulderTension : 0,
      }),
      gaitPhase: mPhase,
      locomotionAmp: motion === 'run' ? 1.0 : motion === 'walk' ? 0.55 : motion === 'jump' ? 0.85 : 0.0,
    });
    if (dresser?.soft) {
      dresser.soft.externalDriven = holisticTabs.wasmDirectSoftBody;
      if (holisticTabs.wasmDirectSoftBody) {
        dresser.soft.applyExternalDisplacements(latestPhysicsTelemetry.fleshDisplacements);
      }
    }
    if (dresser?.muscles && holisticTabs.physAutoLocomotion && latestPhysicsTelemetry.npuFleshEnabled) {
      const npuFlex = Math.max(0, (latestPhysicsTelemetry.predictedMuscles.bicepBulge + latestPhysicsTelemetry.predictedMuscles.quadBulge) * 0.5 - 0.25) * 0.45;
      dresser.muscles.manualFlex = Math.min(1, Math.max(holisticTabs.physManualFlex, npuFlex));
    }
  }
  dresser?.update(dt, liveExertion, breathPhase, nowSec);  // pose-space muscles, soft body & foot-strike tremors, universal cloth wind, spring-bone hair, XPBD cloth
  if (crowdStage?.active && !inCaptureRender) {
    crowdStage.update(dt, camera, [sceneRoot?.position.x ?? 0, sceneRoot?.position.y ?? 0, sceneRoot?.position.z ?? 0]);
  }
  qualityGovernor.recordFrame(frameDt, performance.now() - tCharStart);
  if (tCharStart - lastHudTickMs > 450) { lastHudTickMs = tCharStart; updateStat(); }
  controls.update();
  renderer.render(scene, camera);
  render2DStage(nowSec, talkOpen);
  requestAnimationFrame(frame);
}

// Open on the saved character (localStorage, or disk player.json fallback), else default look.
const restoredLocal = ctx.supervisedLookId ? false : restore();
if (ctx.supervisedLookId && canLoadLookId(ctx.supervisedLookId, ctx, LOOK_BY_ID.get(ctx.supervisedLookId))) {
  const sl = LOOK_BY_ID.get(ctx.supervisedLookId);
  if (sl) {
    state.look = sl.id;
    state.sliders = { ...Object.fromEntries(SLIDERS.map((s) => [s.id, s.default])), ...sl.body };
    state.skin = sl.skin; if (sl.iris) state.iris = sl.iris;
    state.outfit = { ...sl.outfit, gear: [...sl.outfit.gear] };
    state.sculpt = sanitizeCatalogLookSculpt(sl.sculpt, Boolean(sl.head?.tex), (k) => Boolean(SCULPT_BY_ID.get(k)?.face));
    state.faceLook = lookHasVerifiedFaceFit(sl) ? sl.id : '';
    const nameEl = $('name') as HTMLInputElement | null;
    if (nameEl) nameEl.value = sl.name;
  }
}
void isPlajahStudioIpLook;
if (!restoredLocal && !ctx.supervisedLookId) {
  const l = LOOK_BY_ID.get('race-day')!;
  Object.assign(state.sliders, l.body); state.skin = l.skin;
}
if (!ctx.supervisedLookId) void restoreFromDiskIfNeeded(restoredLocal);
resize();
// ── Face tab tools: photo overlay, Match to photo, sculpt brushes (components/avatar/designer/faceTab.ts) ──
let faceRedress = 0;
const faceTools = new FaceTools({
  renderer, camera, controls, scene,
  body: () => dresser?.body ?? null,
  eyeMeshes: () => eyeMeshes as THREE.SkinnedMesh[],
  map: () => dresser?.map ?? null,
  likeness: () => likenessNow(),
  commit: (l, deferRedress = false) => {
    state.faceShape = l; pendingLikeness = null;
    if (dresser) {
      teethRig?.restoreRawBodyTeeth(dresser.body);
      dresser.setLikeness(likenessNow());
      teethRig?.hideRawBodyTeeth(dresser.body);
      teethRig?.syncFromBody(dresser.body);
    }
    clearTimeout(faceRedress);
    if (!deferRedress) faceRedress = window.setTimeout(redress, 700);   // hair and brows refit to the new face
  },
  onProjectedHead: (res) => {
    state.projectedHead = res.headSkin;
    // Tightly-packed 1024² projected head texture now carries crisp native photographic eyebrows at full alpha;
    // keep 3D brow cards off on projected heads so they never double-up (all non-projected rigs still use 3D brows!)
    state.outfit.brows = 'none';
    if (res.skinHex) state.skin = res.skinHex;
    if (res.irisHex) state.iris = res.irisHex;
    syncHolisticDoc();
    redress();
    applyIris();
  },
  headHeight: () => headHeight(),
  faceView: () => setView('face'),
  holdCamera: () => { camGoal = null; },
  helpers: (on) => scene.traverse((o: any) => { if (o.isMesh && /^(hair|beard|brow|lashes|gear|skirt|collar)/.test(o.name)) o.visible = on; if (o.isGroup && /^(hair:|beard:|brows|gear:)/.test(o.name)) o.visible = on; }),
}, vp, ctx.role, () => { if (state.tab === 'face') renderPanel(); });
const holisticTabs = new HolisticTabsController({
  doctorRoot: () => creatureStage?.active ? creatureStage.root : sceneRoot,
  doc: () => holisticDoc,
  syncFromSliders: () => syncHolisticDoc(),
  setActivePreview: (m) => setActivePreview(m),
  loadPhotoToFace: async (file, opts) => {
    const res = await faceTools.loadPhoto(file, opts);
    if (res && dresser?.map) {
      await applySkinTexture(dresser.map, state.sliders, state.skin, undefined, faceTintNow(), headSkinNow()).catch(() => {});
    }
    return !!res;
  },
  fitHeadFromPanels: async (panels, opts) => {
    const parseHexRgb = (hex?: string): [number, number, number] | undefined => {
      if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
      return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    };
    const res = await faceTools.fitFromHeadPanels(panels, {
      projectTexture: opts?.projectTexture ?? true,
      skinRgb: parseHexRgb(opts?.skinHex),
      hairRgb: parseHexRgb(opts?.hairHex),
      fast: opts?.fast,
    });
    return { projected: !!res?.headSkin, report: res?.geometryReport };
  },
  loadPhotoTo2DPuppet: async (file) => {
    try {
      const rig = await buildPuppet2DRig(file);
      puppet2D?.dispose();
      puppet2D = new Puppet2DDriver(rig);
    } catch (err) {
      console.warn('[puppet2D]', err);
    }
  },
  applyExtractedDoc: (doc, opts) => applyHolisticDoc(doc, opts),
  setAccuracyReport: (acc) => { holisticDoc.accuracy = acc; },
  saveDraft: async () => { saveDraftLocal(); },
  publishToLook: async (lookId: string) => {
    syncHolisticDoc();
    const cfg = currentConfig();
    try {
      const resp = await fetch(`/__look/${encodeURIComponent(lookId)}`, { method: 'POST', body: JSON.stringify(cfg) });
      return resp.ok;
    } catch { return false; }
  },
  collectRigTelemetry: () => collectRig3DGeometryTelemetry(dresser?.map ?? null, sceneRoot, eyeMeshes),
  getAgenticRigState: () => {
    const style = HAIR_STYLES.find((h) => h.id === state.outfit.hair) ?? HAIR_STYLES[0];
    const hairProfile = state.outfit.hairProfile ?? defaultProfileForStyle(style, state.outfit.hairColor);
    const eyeZOffsetM = state.faceShape?.eye?.zOffsetM ?? 0;
    const ov = state.outfit.garmentOverrides;
    const garmentColors: Partial<Record<'top' | 'outer' | 'bottom', string>> = {};
    for (const k of ['top', 'outer', 'bottom'] as const) {
      const c = ov?.[k]?.color ?? (state.outfit[k] ? GARMENTS.find((g) => g.id === state.outfit[k])?.fabric.color : undefined);
      if (c) garmentColors[k] = c;
    }
    return {
      hairProfile: {
        ...hairProfile,
        ...(hairProfile.crownProfileMm ? { crownProfileMm: [...hairProfile.crownProfileMm] as [number, number, number, number] } : {}),
      },
      eyeZOffsetM,
      sliders: { ...state.sliders },
      sculpt: { ...state.sculpt },
      skinHex: state.skin,
      hairColor: state.outfit.hairColor,
      garmentColors,
    };
  },
  applyAgenticRigState: async (next) => {
    Object.assign(state.sliders, next.sliders);
    state.sculpt = { ...next.sculpt };
    if (next.skinHex) state.skin = next.skinHex;
    const nextOv = { ...(state.outfit.garmentOverrides ?? {}) };
    if (next.garmentColors) {
      for (const k of ['top', 'outer', 'bottom'] as const) {
        const c = next.garmentColors[k];
        if (c) nextOv[k] = { ...(nextOv[k] ?? { color: c }), color: c };
      }
    }
    state.outfit = {
      ...state.outfit,
      ...(next.hairColor ? { hairColor: next.hairColor } : {}),
      ...(Object.keys(nextOv).length ? { garmentOverrides: nextOv } : {}),
      hairProfile: {
        ...next.hairProfile,
        ...(next.hairProfile.crownProfileMm ? { crownProfileMm: [...next.hairProfile.crownProfileMm] as [number, number, number, number] } : {}),
      },
    };
    if (state.faceShape?.eye) {
      state.faceShape = {
        ...state.faceShape,
        eye: { ...state.faceShape.eye, zOffsetM: next.eyeZOffsetM },
      };
    }
    syncHolisticDoc();
    redress();
    applyIris();
    if (dresser?.map) {
      await applySkinTexture(dresser.map, state.sliders, state.skin, undefined, faceTintNow(), headSkinNow()).catch(() => {});
    }
  },
  captureRenderedViews: async (roles: SheetViewRole[]) => {
    const out: Partial<Record<SheetViewRole, RgbaBuffer>> = {};
    if (!sceneRoot) return out;
    inCaptureRender = true;
    faceTools.setOverlayVisible(false);
    if (poser && motion === 'still') { poser.begin(); poser.relaxArms(1.40, 0.06); }
    const savedPos = camera.position.clone();
    const savedTgt = controls.target.clone();
    const savedFov = camera.fov;
    const savedBg = scene.background;
    const savedEnvInt = scene.environmentIntensity;
    const savedExp = renderer.toneMappingExposure;
    const savedKey = { col: key.color.clone(), int: key.intensity, pos: key.position.clone() };
    const savedRimL = { col: rimL.color.clone(), int: rimL.intensity, pos: rimL.position.clone() };
    const savedRimR = { col: rimR.color.clone(), int: rimR.intensity, pos: rimR.position.clone() };
    const savedFillInt = fill.intensity;
    const savedBounceInt = bounce.intensity;
    const savedExpr = face ? { ...face.expression } : {};
    const hidden: THREE.Object3D[] = [];
    scene.children.forEach((o) => {
      if (o !== sceneRoot && !(o as THREE.Light).isLight && o.visible) {
        o.visible = false;
        hidden.push(o);
      }
    });
    // Calibrated flat neutral studio lighting during Capture accuracy verification so Lab Color & SSIM compare
    // apples-to-apples against neutral studio turnaround sheets (without moody purple/pink turntable rims!).
    scene.background = new THREE.Color(0x7c7c7c);
    scene.environmentIntensity = 0.78;
    renderer.toneMappingExposure = 1.04;
    key.color.setHex(0xffffff); key.intensity = 1.35;
    rimL.color.setHex(0xffffff); rimL.intensity = 0.62;
    rimR.color.setHex(0xffffff); rimR.intensity = 0.48;
    fill.intensity = 0; bounce.intensity = 0;
    camera.clearViewOffset();
    const hHead = headHeight();
    const camAngles: Partial<Record<SheetViewRole, { yaw: number; head: boolean; expr?: string }>> = {
      front: { yaw: 0, head: false },
      threeQuarter: { yaw: 0.62, head: false },
      profile: { yaw: Math.PI / 2, head: false },
      back: { yaw: Math.PI, head: false },
      headFront: { yaw: 0, head: true },
      headThreeQuarter: { yaw: 0.58, head: true },
      headProfile: { yaw: Math.PI / 2, head: true },
      exprSmile: { yaw: 0, head: true, expr: 'smile' },
      exprFrown: { yaw: 0, head: true, expr: 'angry' },
      exprSurprise: { yaw: 0, head: true, expr: 'surprised' },
    };
    try {
      for (const role of roles) {
        const spec = camAngles[role];
        if (!spec) continue;
        if (face) {
          face.expression = spec.expr ? { ...(EXPRESSIONS[spec.expr] ?? {}) } : {};
          face.life = false;
          face.lookAt = null;
          face.update(0, true);
        }
        camera.fov = spec.head ? 20 : 14;
        camera.updateProjectionMatrix();
        // Head/expression sheets frame a head-and-shoulders bust (`dist = 1.24, ty = hHead - 0.05`)
        const dist = spec.head ? 1.24 : 8.2;
        const ty = spec.head ? hHead - 0.05 : 0.9;
        controls.target.set(0, ty, 0);
        const cx = Math.sin(spec.yaw) * dist, cz = Math.cos(spec.yaw) * dist;
        camera.position.set(cx, ty, cz);
        // Align neutral key & fill softboxes to the active turnaround angle so back/profile views are evenly lit
        key.position.set(Math.sin(spec.yaw + 0.35) * 3.2, 2.8, Math.cos(spec.yaw + 0.35) * 3.2);
        rimL.position.set(Math.sin(spec.yaw - 0.65) * 3.0, 1.9, Math.cos(spec.yaw - 0.65) * 3.0);
        rimR.position.set(Math.sin(spec.yaw + Math.PI) * 2.8, 2.1, Math.cos(spec.yaw + Math.PI) * 2.8);
        controls.update();
        renderer.render(scene, camera);
        const src = renderer.domElement;
        const outW = 256;
        const outH = spec.head ? 256 : 512;
        const cv = document.createElement('canvas');
        cv.width = outW; cv.height = outH;
        const g = cv.getContext('2d', { willReadFrequently: true })!;
        const cropH = src.height;
        const cropW = Math.min(src.width, Math.round(cropH * (outW / outH)));
        const ox = Math.floor((src.width - cropW) / 2);
        g.drawImage(src, ox, 0, cropW, cropH, 0, 0, outW, outH);
        const img = g.getImageData(0, 0, outW, outH);
        out[role] = { width: outW, height: outH, data: img.data };
      }
    } finally {
      if (face) {
        face.expression = savedExpr;
        face.life = !noBlink;
        face.update(0, true);
      }
      if (poser && motion === 'still') { poser.idle(mClock); sceneRoot.position.y = poser.groundOffsetY(); }
      scene.background = savedBg;
      scene.environmentIntensity = savedEnvInt;
      renderer.toneMappingExposure = savedExp;
      key.color.copy(savedKey.col); key.intensity = savedKey.int; key.position.copy(savedKey.pos);
      rimL.color.copy(savedRimL.col); rimL.intensity = savedRimL.int; rimL.position.copy(savedRimL.pos);
      rimR.color.copy(savedRimR.col); rimR.intensity = savedRimR.int; rimR.position.copy(savedRimR.pos);
      fill.intensity = savedFillInt; bounce.intensity = savedBounceInt;
      hidden.forEach((o) => { o.visible = true; });
      inCaptureRender = false;
      camera.fov = savedFov;
      camera.position.copy(savedPos);
      controls.target.copy(savedTgt);
      resize();
      controls.update();
      renderer.render(scene, camera);
    }
    return out;
  },
  setLiveFaceChannels: (ch) => { liveFaceChannels = ch; },
  drapeAndMountBuildCloth: () => mountBuildCloth(),
  clearBuildCloth: () => clearBuildCloth(),
  foleyEnabled: () => foleyRig.enabled,
  setFoleyEnabled: (on) => { foleyRig.enabled = on; if (on) foleyRig.unlockAudio(); },
  mountedClothSpecs: () => mountedBuildCloth?.clothSpecs ?? [],
  studioAction: async (action): Promise<string> => {
    const studio = await import('../../../services/characterRigger/nativeStudio');
    const root=creatureStage?.active ? creatureStage.root : sceneRoot;
    if (!root) throw Error('Wait for the 3D model to load.');
    if (action==='save' || action==='swap') {
      if (creatureStage?.active) throw Error('Checkpoints currently support human characters.');
      const previous=action==='swap' ? await studio.loadTake() : null;
      syncHolisticDoc();
      await studio.saveTake({doc:holisticDoc, head:state.projectedHead ?? null, camera:camera.position.toArray(),
        target:controls.target.toArray(), fov:camera.fov, exposure:renderer.toneMappingExposure});
      if(!previous) return 'Character checkpoint saved on this device.';
      clearBuildCloth();
      applyHolisticDoc(previous.doc,{deferRedress:true});
      state.projectedHead=previous.head;
      pendingLikeness=null; pendingHair=null;
      faceTools.invalidate();
      setActivePreview('3d_layered');
      redress(); applyIris();
      camera.position.fromArray(previous.camera); controls.target.fromArray(previous.target);
      camera.fov=previous.fov; camera.updateProjectionMatrix(); controls.update();
      renderer.toneMappingExposure=previous.exposure;
      return 'Checkpoint opened. Swap again to return.';
    }
    const blob=action==='usdz' ? await studio.posedUsd(root) : await studio.studioImage(renderer,scene,root,camera,action==='sheet');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download=(holisticDoc.name || 'character').replace(/[^a-z0-9_-]+/gi,'-')+'-'+action+(action==='usdz'?'.usdz':'.png');
    a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    return 'Exported '+a.download;
  },
  exportGlb: async (ext) => {
    const targetRoot = creatureStage?.active ? creatureStage.root : sceneRoot;
    if (!targetRoot) return null;
    syncHolisticDoc();
    let res = await exportSceneToHolisticGlb(targetRoot, holisticDoc, mountedBuildCloth?.clothSpecs ?? [], ext === 'vrm' ? 'vrm' : 'glb');
    if (ext === 'vfx') {
      const { vfxArchive, faceTiles } = await import('../../../services/characterRigger/vfxArchive');
      const projected = creatureStage?.active ? null : state.projectedHead;
      const packed = vfxArchive(new Uint8Array(await res.blob.arrayBuffer()), projected, await faceTiles(projected));
      res = { blob:new Blob([new Uint8Array(packed)], {type:'application/zip'}), byteLength:packed.length, filename:res.filename.slice(0,-4)+'-vfx.zip' };
    }
    const url = URL.createObjectURL(res.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { filename: res.filename, byteLength: res.byteLength };
  },
  loadSplatPly: async (file) => {
    if (!splatStage) return 0;
    const count = await splatStage.loadPlyFile(file);
    setActivePreview('3d_splat');
    return count;
  },
  showPromptCreature: (res: PromptCharacterResult) => {
    if (!creatureStage || !res.creature) return null;
    const nameEl = $('name') as HTMLInputElement | null;
    if (!creatureStage.active && nameEl?.value) savedHumanName = nameEl.value;
    state.activeAnimalId = '';
    holisticDoc = res.doc;
    if (nameEl) nameEl.value = res.name;
    splatStage?.setVisible(false);
    if (sceneRoot) sceneRoot.visible = false;
    const stats = creatureStage.showCreature(res.creature.entry, {
      heightMeters: res.creature.heightMeters,
      eyeColor: res.creature.eyeColor,
      furShells: 8,
    });
    if (state.xrayCutaway > 0.02) creatureStage.setXRayCutaway(state.xrayCutaway);
    setView('full');
    updateStat();
    return stats;
  },
  showAnimal: (spec: AnimalBaseSpec) => loadAnimalBase(spec),
  applyAnatomicalShapes: (shapes: Partial<AnatomicalShapeControls>) => {
    state.anatomy = { ...DEFAULT_ANATOMICAL_SHAPES, ...shapes };
    dresser?.setAnatomicalShapes(state.anatomy);
    syncBodyComposition();
  },
  exitPromptCreature: () => exitCreatureMode(),
  isCreatureActive: () => !!creatureStage?.active,
  setXRayCutaway: (amount: number) => setXRayCutaway(amount),
  getXRayCutaway: () => state.xrayCutaway,
  projectGarmentTextures: (panels, opts) => {
    if (!dresser?.map) return { applied: 0, summary: 'Body not loaded yet.' };
    const slotColors: Partial<Record<'full' | 'outer' | 'top' | 'bottom', string>> = {};
    for (const sl of ['full', 'outer', 'top', 'bottom'] as const) {
      const ov = state.outfit.garmentOverrides?.[sl]?.color;
      const gId = state.outfit[sl];
      const baseC = ov ?? (gId ? GARMENT_BY_ID.get(gId)?.fabric.color : undefined);
      if (baseC) slotColors[sl] = baseC;
    }
    const built = buildProjectedGarmentTextures(
      dresser.getGarmentMeshesBySlot(),
      dresser.map.pos,
      dresser.map.count,
      panels,
      { size: 384, skinHex: opts?.skinHex ?? state.skin, slotColors },
    );
    const applied = dresser.applyProjectedGarmentMaps(built.textures);
    const summary = built.summaries.length
      ? `Projected ${built.summaries.map((s) => `${s.slot} (${s.coveragePct}% via ${s.views.join('+')})`).join(', ')}`
      : 'No full-body garment views found to project.';
    return { applied, summary };
  },
  clearGarmentTextures: () => dresser?.clearProjectedGarmentMaps(),
  getPhysiologyTelemetry: () => {
    if (creatureStage?.active && creatureStage.animalPhysiology && creatureStage.activeAnimal) {
      const ap = creatureStage.animalPhysiology;
      return {
        bpm: ap.heartRateBpm,
        effectiveExertion: ap.exertion,
        breathRateBpm: ap.breathRateBpm,
        coreTempC: ap.coreTempC,
        organCount: creatureStage.organs.organCount,
        activeAnimalName: creatureStage.activeAnimal.name,
        isRuminant: creatureStage.activeAnimal.physiology.isRuminant,
        muscles: null,
      };
    }
    return {
      bpm: humanPhys.heartRateBpm,
      effectiveExertion: humanPhys.exertion,
      cardiacOutputLpm: humanPhys.cardiacOutputLpm,
      breathRateBpm: humanPhys.breathRateBpm,
      coreTempC: humanPhys.coreTempC,
      organCount: dresser?.organs.organCount ?? 0,
      activeAnimalName: null,
      isRuminant: false,
      muscles: dresser?.muscles?.telemetry ?? null,
    };
  },
  toast,
  getQualityMode: () => qualityGovernor.getMode(),
  setQualityMode: (mode: CharacterQualityMode) => setQualityMode(mode),
  triggerPhysicsShockwave: () => {
    dresser?.soft?.footStrike('both', 1.75 * state.gaitForce);
    physicsBridge.injectFootStrike('both', 1.75 * state.gaitForce);
  },
  getRuntimeTelemetry: () => ({
    governor: qualityGovernor.getMetrics(),
    budget: latestQualityBudget,
    physics: latestPhysicsTelemetry,
    acting: latestActingFrame,
    wrinkles: latestWrinkles,
  }),
  startCrowd: (opts) => {
    if (!crowdStage) return null;
    syncHolisticDoc();
    const wasActive = crowdStage.active;
    const snap = crowdStage.start({
      presetId: opts?.presetId,
      count: opts?.count,
      includeAuthoredDoc: opts?.includeAuthored ? holisticDoc : null,
    });
    if (!wasActive) {
      camGoal = { target: new THREE.Vector3(0, 1.05, 0), pos: new THREE.Vector3(3.4, 4.1, 10.6) };
    }
    updateStat();
    return snap;
  },
  stopCrowd: () => {
    crowdStage?.stop();
    setView('full');
    updateStat();
  },
  triggerCrowdEvent: (kind) => crowdStage?.triggerEvent(kind, sceneRoot?.position.x ?? 0, sceneRoot?.position.z ?? 0) ?? null,
  getCrowdSnapshot: () => crowdStage?.getSnapshot() ?? null,
  exportCrowdPackage: () => crowdStage?.exportPackage() ?? null,
  renderCinemaVideo: async ({ presetId, durationSec, predictive, onProgress }) => {
    const root = creatureStage?.active ? creatureStage.root : sceneRoot;
    if (!root) return null;
    const { renderShot } = await import('../../../services/argilla/shot/renderShot');
    const { CINEMA_RENDER_PRESETS } = await import('../../../playkit/render/cinema');
    const preset = CINEMA_RENDER_PRESETS[presetId];
    const fps = preset.defaultFps;
    const dist = crowdStage?.active ? 9.5 : 3.85;
    const targetY = crowdStage?.active ? 1.05 : 0.96;
    const camY = crowdStage?.active ? 3.5 : 1.32;
    const keys = [];
    const steps = 8;
    for (let k = 0; k <= steps; k++) {
      const frac = k / steps;
      const ang = frac * Math.PI * 2;
      keys.push({
        t: frac * durationSec,
        position: [Math.sin(ang) * dist, camY, Math.cos(ang) * dist] as [number, number, number],
        target: [0, targetY, 0] as [number, number, number],
        fov: 32,
      });
    }
    const shot = {
      id: `rig-cinema-${Date.now()}`,
      title: `${holisticDoc.name || 'Character'} Cinema`,
      seconds: durationSec,
      fps,
      camera: keys,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const rendered = await renderShot(scene, shot, {
      presetId,
      fps,
      predictive,
      filmicPost: true,
      onProgress,
      onFrameStep: (_idx, _t, dtSec) => {
        if (crowdStage?.active) {
          crowdStage.update(dtSec, camera, [sceneRoot?.position.x ?? 0, sceneRoot?.position.y ?? 0, sceneRoot?.position.z ?? 0]);
        }
      },
    });
    const ext = rendered.mime === 'video/webm' ? 'webm' : 'mp4';
    const filename = `${(holisticDoc.name || 'character').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${presetId}.${ext}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(rendered.blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return {
      filename,
      sizeBytes: rendered.blob.size,
      width: rendered.width,
      height: rendered.height,
      fps: rendered.fps,
      effectiveFps: rendered.cinema?.effectiveFps ?? rendered.fps,
      keyframesRendered: rendered.cinema?.keyframesRendered ?? Math.round(durationSec * fps),
      framesSynthesized: rendered.cinema?.framesSynthesized ?? 0,
      siliconLabel: rendered.cinema?.siliconLabel ?? 'Local Silicon',
    };
  },
  onChange: () => renderPanel(),
  triggerSpeakingPulse: (seconds) => { speakingUntil = performance.now() * 0.001 + seconds; },
});
setView('full', true);
renderPanel();
fetch('/__refs/').then((r) => r.json()).then((list: string[]) => { refs = list; if (['hair', 'outfit', 'gear', 'skin'].includes(state.tab)) renderPanel(); }).catch(() => {});
loadBody().then(() => { setTimeout(() => faceTools.prewarmLandmarker(), 800); }).catch((e) => { $('loading').textContent = `Could not load the body kit: ${e?.message ?? e}`; });
requestAnimationFrame(frame);
let noBlink = false;
/** hooks for the reference fitter (components/avatar/dev/lookFitter.ts) */
const fitHooks = {
  applyShapeOnly: () => { if (dresser) applyBodyShape(dresser.morphMeshes() as any, state.sliders, state.sculpt); },
  redress: () => redress(),
  setSkin: async (hex: string, tint?: any) => { state.skin = hex; if (dresser?.map) await applySkinTexture(dresser.map, state.sliders, state.skin, undefined, tint === undefined ? faceTintNow() : tint, headSkinNow()); },
  get map() { return dresser?.map; },
  applyIris: () => applyIris(),
  setLikeness: (l: { v: number[]; d: string } | null) => { pendingLikeness = l; redress(); },
  setHairShape: (h: { hair: string; v: number[]; t: string } | null) => { pendingHair = h; redress(); },
  freezeFace: (on: boolean) => { noBlink = on; state.expression = 'neutral'; perfLook = ''; if (face) { face.play(null); face.expression = {}; face.lookAt = null; face.update(0, true); } },
  get root() { return sceneRoot; },
  renderPanel: () => renderPanel(),
};
(window as any).designer = { get face() { return face; }, get teethRig() { return teethRig; }, setLightingPreset, get voiceStudio() { return holisticTabs.voiceStudio; }, togglePerformance, fit: fitHooks, faceTools, holisticTabs, actingDirector: holisticTabs.actingDirector, qualityGovernor, physicsBridge, setQualityMode, runMultiCharacterBenchmark, getRuntimeTelemetry: () => ({ governor: qualityGovernor.getMetrics(), budget: latestQualityBudget, physics: latestPhysicsTelemetry, acting: latestActingFrame, wrinkles: latestWrinkles }), get holisticDoc() { return holisticDoc; }, applyHolisticDoc, mountBuildCloth, clearBuildCloth, get mountedBuildCloth() { return mountedBuildCloth; }, get creatureStage() { return creatureStage; }, get crowdStage() { return crowdStage; }, loadAnimalBase, exitCreatureMode, setXRayCutaway, setCupSize: (c: CupSizeId) => { state.cupSize = c; state.anatomy.bustSize = CUP_SIZE_BY_ID[c].bustSize; syncBodyComposition(); renderPanel(); }, setBraType: (b: BraTypeId) => { state.braType = b; syncBodyComposition(); renderPanel(); }, setWind: (w: Partial<WindEnvironment>) => { state.wind = { ...state.wind, ...w }; if (dresser) dresser.windEnv = { ...state.wind }; renderPanel(); }, setGaitForce: (f: number) => { state.gaitForce = f; renderPanel(); }, testFootStrike: (side: 'left' | 'right' | 'both' = 'both', g = state.gaitForce * 1.6) => { dresser?.soft?.footStrike(side, g); physicsBridge.injectFootStrike(side, g); }, getHumanComposition: () => humanComp, getHumanPhysiology: () => humanPhys, setActivePreview, setRoleMode, setMotion, get poser() { return poser; }, state, currentConfig, setView, applyBody, renderPanel, headHeight, camera, controls, scene, get dresser() { return dresser; }, select: (tab: Tab) => { state.tab = tab; renderPanel(); } };
