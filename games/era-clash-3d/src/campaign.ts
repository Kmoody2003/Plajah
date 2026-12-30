// Era Clash 3D: Tales of the Ages, third-person. First tale, The Falling Petal; first chapter playable,
// "Smoke Over the Valley". Built on Ravencrest's engine core (src/core, copied from games/ravencrest/src):
// the WebGPU renderer and post chain with iGPU tiers + dynamic resolution, the capsule player and follow
// camera, contract-rig characters with CMU motion capture, authored strikes, and the mob AI.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bx, gateLeaf, type Surf } from './sengokuKit';
import * as THREE from 'three/webgpu';
import { buildPost, fightLook } from './core/post';
import { installSpeed, installStillMatrices, installOneMatrixPass, onePass, still, shadowStride, StridedCSM } from './core/speed';
import { seeRigShadows } from './core/mergeRig';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { texture, equirectUV, positionWorldDirection, mix, smoothstep, vec3 } from 'three/tsl';
import { initKTX2 } from './core/ktx2';
import { setTextureTier, setReflectEnabled, preloadKtxSurfaces } from './core/materials';
import { findPackage, makeResolver, installResolver } from '../../../services/gamePackages/assetResolver';
import { pickTier } from '../../../services/gamePackages/tiers';
import { installShaderMissLog, installAsyncPipelines, installBuildBudget, background as backgroundCompile } from './core/fastCompile';
import { startPerfLog } from './core/perfLog';
import { bundleWorld, type WorldBundles } from './core/bundles';
import { town } from './core/townBatch';
import { openStream, installStream, type StreamPack } from '../../../playkit/stream/streamPack';
import { startBootTrace } from '../../../playkit/stream/bootTrace';
import { PlaykitDesktopUltraBridge } from '../../../playkit/platform/bridge';
import { createThreeSceneSyncAdapter } from '../../../playkit/render/threeSceneSyncAdapter';
import {
  bindFullscreenButton,
  computeAdaptiveFov,
  cycleMobilePerfMode,
  detectXboxBrowser,
  getActiveInputMode,
  getMobilePerfMode,
  installMobileViewportStandard,
  MOBILE_PERF_LABELS,
  readInjectedAndroidHardware,
  type MobilePerfMode,
} from '../../../playkit/platform/mobileStandard';
import { CollisionWorld } from './core/collision';
import { PlayerController } from './core/player';
import { loadJack, prefetchHero, type Character, type CombatMove } from './core/character';
import { Mob, preloadMobs, warmStandIns, warmMobFades, type MobKind } from './core/mobs';
import { CAST_RIG, NAMED, tickCastRigs, scanCastRigs } from './core/castRig';
import { buildChapter1, roadX } from './chapter1';
import { FALLING_PETAL, type Foe } from './tale';
import { cutMove, captureMoves, guardPose, HARU_MOVES, PARKOUR_MOVES, cutParkour, type CutMove } from './moves';
import { bakeSkyReflections } from '../../../playkit/render/skyReflections';
import { goldenHour, SEA_MIST } from './look';
import type { PlajahScenery } from '../../../playkit/render/plajahScenery';
import { Townsfolk } from './townsfolk';
import { Quests } from './quests';
import { OTSU } from './otsu';
import { CANAL } from './chapter1';
import { Rafts } from './raft';
import { WorldMap } from './worldMap';
import { updateWind } from './core/wind';
import { castleRoadPoints } from './castleHill';
import { COAST_DZ } from './river';
import { CharacterLod, EmptyInstanceSkip, GpuDynamicResolution } from './core/perfKit';
import { cityPlaces, PLANNED } from './places';
import { uvMaterial } from './core/materials';
import { Forest } from './core/forest';
import { Binds, openBindEditor, inputName, type Action } from './binds';
import { Props, type Body } from './props';
import { Villagers } from './villagers';
import { Climate, rollDay, loadDay, saveDay, SEASONS, SKIES, type DayState, type Season, type Sky } from './core/climate';
import { Precip } from './core/precip';
import { seasonU } from './core/seasonLook';
import { SoftGround } from './softGround';
import { GROUND_TIERS } from '../../../playkit/world/ground/recipes';
import { groundWeather, puddleAt } from './ground';
import { Particles } from './core/vfx';
import { Spirit, type AuraTarget } from './spirit';
import { wind } from './core/wind';
import { mountTouch } from './touch';
import { mountMenuNav } from './menuNav';
import { Pad, padHint, PAD_ROWS } from './pad';
import { Voice } from './voice';
import { Opening } from './opening';
import { filmWanted, playFlowFilm, compareWanted, playFlowCompare, engineClipsReady, takeEarlyCompare, takeEarlyFilm, EARLY_BUILD } from './flowFilm';
import { Naval } from './naval';
import { Interactions, type Offer, type OfferKind } from './core/interact';
import { Traverse } from './core/traverse';
import type { OceanTier } from './core/ocean';
import { MusicDirector } from './music';
import type { PrologueCutscene, PrologueEnterRequest } from './prologueCutscene';
import { Shrine, GuidePetals } from './shrine';
import { Camps, FireAudio, campCount } from './camps';
import { findBone } from './core/character';
import { createPlaythroughKit } from '../../../playkit/playthrough';
import { ERA_CLASH_3D_PLAYTHROUGH } from '../../../playkit/playthrough/scripts/eraClash';

export interface CampaignBoot {
  actx: AudioContext;
  master: GainNode;
  sfxBus: GainNode;
  music: MusicDirector;
  voice: Voice;
  prologue: PrologueCutscene;
  ch: number;
  scholar: boolean;
  params: URLSearchParams;
}

export interface CampaignHandle {
  enter(req: PrologueEnterRequest): void;
}

export async function bootCampaign(boot: CampaignBoot): Promise<CampaignHandle> {
const { actx, master, sfxBus, music, voice, prologue, ch: CH, params } = boot;
const $ = (id: string) => document.getElementById(id)!;
// Playthrough tutorial + telemetry (playkit/playthrough, docs/GAME_TELEMETRY.md)
const play = createPlaythroughKit({ game: 'era-clash-3d', script: ERA_CLASH_3D_PLAYTHROUGH, build: 'web', mode: params.get('mode') === 'scholar' ? 'scholar' : 'story' });
const chapter = FALLING_PETAL.chapters[CH];

// ── Delivery tier (docs/GAME_DELIVERY_ARCHITECTURE.md): the app's installed HQ package, if any, serves every asset it
// holds from disk before anything loads; the browser finds none at once and plays the web tier.
// ── Loading: real steps feed both the pre-boot bar and the Prologue Cutscene's discreet status pill ─────
function setLoad(pct: number, msg?: string) {
  clearInterval((window as unknown as { __ldTimer?: number }).__ldTimer);
  const b = document.getElementById('ldBar'); if (b) b.style.width = `${pct}%`;
  const t = document.getElementById('ldPct'); if (t) t.textContent = `${Math.round(pct)}%`;
  if (msg) { const m = document.getElementById('loadMsg'); if (m) m.textContent = msg; }
  prologue.setLoadProgress(pct, msg);
  loadNote?.(pct, msg);
}
/** The side-by-side opening's engine half shows the loading progress until the engine joins (enter, ?intro=compare). */
let loadNote: ((pct: number, msg?: string) => void) | null = null;
setLoad(8, 'Looking for the installed game');
// Start fetching Haru's .web.glb + base locomotion rig immediately in parallel with GPU detection
// Haru: the rig build (fitted armour on springs, living hands); ?haru=v3 the earlier model, ?haru=v2 the base figure
const HARU_URL = { v2: undefined, v3: '/games/era-clash/3d/assets/characters/samurai_v3.glb' }[params.get('haru') ?? ''] ?? (params.has('haru') ? undefined : '/games/era-clash/3d/assets/characters/haru-rig.glb');
// PJPK stream pack (docs/PLAYKIT_STREAMING.md, docs/era-clash-3d-playkit-adoption.md): ?stream=1 serves the game's files from one
// pack by byte range (same bytes as the loose files; anything not packed, or any failure, loads loose). Hooked before the first
// load. ?trace=1 records what boot needs (window.__eraTrace.export()) for the pack builder (scripts/eraclash3d/streamPack.mjs).
const bootTracer = params.get('trace') === '1' ? startBootTrace('era-clash-3d', 128, '/games/era-clash/') : null;
if (bootTracer) (window as unknown as { __eraTrace?: unknown }).__eraTrace = bootTracer;
let activeStream: StreamPack | null = null;
if (params.get('stream') === '1') {
  const mobileMem = /Android|iPhone|iPad/i.test(navigator.userAgent);
  const ready = openStream('/games/era-clash/3d/stream/stream.json', {
    residentBytes: (mobileMem ? 32 : 96) * 1024 ** 2, eagerBytes: 8 * 1024 ** 2, frameBudgetMs: 36,
    backgroundBytes: (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData ? 0 : 64 * 1024 ** 2,
  }).then((p) => (activeStream = p), () => null);
  installStream(ready, { manager: THREE.DefaultLoadingManager, scope: '/games/era-clash/' });
  void ready.then((p) => p?.boot().catch(() => { /* entries fall back to loose files */ }));
}
prefetchHero('haru', HARU_URL);
const pkg = await findPackage('era-clash');
const resolver = pkg ? makeResolver(pkg) : null;
if (resolver) installResolver(resolver, THREE.DefaultLoadingManager);

// ── Quality tier by GPU (Ravencrest canon: the Intel Arc iGPU at 60 fps is the baseline) ─────────────
const adapterInfo = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
  .then((a) => (a as unknown as { info?: { vendor?: string; architecture?: string } } | null)?.info).catch(() => undefined);
const integrated = !adapterInfo || /intel|qualcomm|apple|arm/i.test(adapterInfo.vendor ?? '') || /xe-|gen-|integrated/i.test(adapterInfo.architecture ?? '');
const inDesktopApp = (() => { const has = (w: Window | null) => { try { return !!(w as unknown as { chrome?: { webview?: unknown } })?.chrome?.webview; } catch { return false; } }; return has(window) || has(window.top); })();
const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);
const xbox = detectXboxBrowser();
const isTv = Boolean(xbox) || params.get('tv') === '1' || /Android TV|AFTM|AFTB|AFTS|AFTT|BRAVIA|SmartTV|Smart-TV|Tizen|CrKey|GoogleTV|HbbTV/i.test(navigator.userAgent);
document.documentElement.classList.toggle('tv', isTv);
const tierChoice = pickTier({
  packageTier: resolver?.tier,
  isMobile,
  isTv,
  integrated,
  inDesktopApp,
  gpu: `${adapterInfo?.vendor ?? ''} ${adapterInfo?.architecture ?? ''} ${readInjectedAndroidHardware()?.socModel ?? ''} ${readInjectedAndroidHardware()?.gpuRenderer ?? ''}`.trim(),
  hasWebGpu: typeof navigator !== 'undefined' && 'gpu' in navigator,
  deviceMemoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
  q: params.get('q'),
  xbox,
});
installMobileViewportStandard({ gameId: 'era-clash', lockLandscapeInApp: false });
let activeMobilePerf: MobilePerfMode = getMobilePerfMode();
const quality = (!params.get('q') && activeMobilePerf !== 'auto')
  ? (activeMobilePerf === 'performance' ? 'low' : activeMobilePerf === 'balanced' ? 'medium' : 'high')
  : tierChoice.quality;
const isBrowserWeb = tierChoice.tier === 'web';
const isMobileWeb = isMobile && isBrowserWeb;
const deviceMemGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
const isLowMemMobile = isMobileWeb && deviceMemGb <= 4;
const Q = {
  low:    { pr: 1.0, res: isMobile ? 450 : 540, resMin: isMobile ? 300 : 380, shadow: 0 },
  medium: { pr: 1.0, res: isMobileWeb ? 540 : 720, resMin: isMobile ? 360 : 480, shadow: isMobileWeb ? 512 : isMobile ? 1024 : 1536 },
  high:   { pr: Math.min(devicePixelRatio, isMobileWeb ? 1.0 : isBrowserWeb ? 1.25 : 1.5), res: isMobileWeb ? 540 : 1080, resMin: isMobileWeb ? 360 : isBrowserWeb ? 540 : 720, shadow: isMobileWeb ? 512 : isBrowserWeb ? 1536 : 2048 },
  ultra:  { pr: Math.min(devicePixelRatio, isMobileWeb ? 1.0 : 2), res: isMobileWeb ? 600 : 2160, resMin: isMobileWeb ? 380 : 900, shadow: isMobileWeb ? 512 : 4096 },
}[quality];
// Frame rate tiers (Kenne 12-21: 60 fps where the hardware holds it, a steady 30 is the floor, iGPUs aim at 30): an
// integrated GPU (Intel Arc / Xe, Apple, Arm) starts locked to an even 30 and earns 60 if it shows the headroom; a
// discrete one aims at 60 and drops to the steady 30 only when even the lowest resolution can't hold it.
// ?fps60 forces the 60 aim, ?fps30 the 30 lock.
let lock30 = params.has('fps30') || (!params.has('fps60') && (integrated || tierChoice.frameTargetMs >= 33));
let frameTarget = lock30 ? 33.3 : tierChoice.frameTargetMs;
// Browser deployments ship 1K/KTX2 surface scans (0 2K Poly Haven JPEGs); avoiding 2K probes eliminates 30+ 404 retries.
const texTier = (isBrowserWeb && params.get('tex') !== '2k') ? '1k' : tierChoice.textures;
setTextureTier(texTier, integrated ? 4 : 8);
console.info(`[eraclash3d] GPU ${adapterInfo?.vendor ?? '?'} ${adapterInfo?.architecture ?? ''} → ${tierChoice.tier} · ${quality} · tex=${texTier}${pkg ? ` · package ${pkg.index.version} (${pkg.index.paths.length} files)` : ''}`);

const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true });
setLoad(14, 'Waking the graphics card');
await renderer.init();
installSpeed(renderer); installStillMatrices(); installOneMatrixPass();
if (!params.has('syncpipes')) installAsyncPipelines(renderer);
if (params.has('shaderlog')) installShaderMissLog(renderer);   // dev: shaders built in live frames (stalls)
setLoad(20, 'Preparing textures');
const ktx = initKTX2(renderer);
if (texTier === '1k') {
  // Preload only the 4 Poly Haven materials Era Clash actually uses that have GPU-compressed .ktx2 files
  void preloadKtxSurfaces(ktx, ['roof_slates_02', 'stone_tiles_02', 'road_damaged', 'asphalt_02']);
}
renderer.setPixelRatio(Q.pr);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = Q.shadow > 0;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('view').appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.15, 14000);   // the volcano stands 4 km up the valley
camera.rotation.order = 'YXZ';

// Kick off HDRI download in parallel with buildChapter1 on desktop/native; mobile web browsers use the
// lightweight painted sky instead to save ~40-64 MB of Float16 cubemap VRAM and prevent mobile browser OOM crashes.
const SKIES_HDR: Record<string, string> = { qwantani: 'qwantani_sunset-2k.hdr', spruit: 'spruit_sunrise-2k.hdr', cape: 'cape_hill-2k.hdr', kiara: 'kiara_8_sunset-2k.hdr' };
const hdrFile = SKIES_HDR[params.get('sky') ?? 'qwantani'] ?? SKIES_HDR.qwantani;
const hdrPromise = (params.has('painted') || (isMobileWeb && !params.has('hdri')))
  ? Promise.resolve(null)
  : new HDRLoader().loadAsync(`/games/era-clash/3d/assets/hdri/${hdrFile}`).catch((e) => { console.warn('[eraclash3d] HDRI failed, keeping the painted sky', e); return null; });

// ── The world ───────────────────────────────────────────────────────────────────────────────────────
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x8a5a6a, 70, 620);
const hemi = new THREE.HemisphereLight(0xb8a8d8, 0x6a5040, 2.4); scene.add(hemi);
const amb = new THREE.AmbientLight(0x6a5a6a, 0.6); scene.add(amb);
/** Where the sun is (set from the HDRI when there is one); the light follows the player along it. */
let lookCtl: { setRaid(k: number): void; setClimate(c: { elevDeg: number; azDeg: number; cloud: number; precip: number }): void; readonly night?: number; readonly cloud?: number; air?(out: Float32Array): void } | null = null;
/**
 * Night hero key: a soft, cool light carried just above and beside the camera, so after dark Haru and whoever he's
 * fighting stay readable (the trick night scenes in film and games use: a motivated moon-ish key near the lens).
 * Off by day; no shadows; short range, so the world past the fight stays dark.
 */
const heroKey = new THREE.PointLight(0xb4c6ff, 0, 11, 1.6);
heroKey.castShadow = false;
scene.add(heroKey);
const _hk = new THREE.Vector3();
/** The spirit warrior's gifts (spirit.ts): woken at Michael's spring. */
const spirit = new Spirit(scene);
const _people: AuraTarget[] = [];
function heroKeyFrame() {
  const n = lookCtl?.night ?? 0;
  heroKey.intensity = n * (2.6 + 1.4 * (lookCtl?.cloud ?? 0));
  // always in the scene (intensity 0 by day): toggling a light's visibility changes the light set and recompiles every shader
  if (heroKey.intensity < 0.02) return;
  // between the camera and Haru, lifted and a little to the camera's left: a key from above the lens
  _hk.copy(player.object.position).add(new THREE.Vector3(0, 1.3, 0)).lerp(camera.position, 0.55);
  heroKey.position.copy(_hk).add(new THREE.Vector3(0, 1.6, 0)).addScaledVector(new THREE.Vector3(-1, 0, 0).applyQuaternion(camera.quaternion), 0.9);
}
let raidK = 0, raidShown = -1;
const sunDir = new THREE.Vector3(-120, 60, 260).normalize();
const sun = new THREE.DirectionalLight(0xffb088, 3.2);
sun.position.set(-120, 60, 260);
if (Q.shadow && !params.has('noshadow')) { sun.castShadow = true; sun.shadow.mapSize.setScalar(Q.shadow); const r = Q.shadow > 2048 ? 40 : 26; Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, far: 600 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; }
seeRigShadows(sun);
scene.add(sun, sun.target);
// Cascaded shadows on High/Ultra: browser high uses 2 tighter cascades (165 m, 1536²) to lock 60 FPS
// without shared-VRAM spikes; native-pc / ultra keeps 3 cascades (240 m). ?nocsm keeps the single map.
const useCSM = sun.castShadow && !isMobileWeb && (quality === 'high' || quality === 'ultra') && !params.has('nocsm');
if (useCSM) {
  const csm = new StridedCSM(sun, isBrowserWeb && quality === 'high'
    ? { cascades: 2, maxFar: 165, mode: 'practical', lightMargin: 90 }
    : { cascades: 3, maxFar: 240, mode: 'practical', lightMargin: 120 });
  csm.fade = true;
  sun.shadow.shadowNode = csm as never;
}
// Browser web tier skips SSR G-buffer MRT targets by default (cuts 2 full-res 4× MSAA attachments + raymarch pass;
// ?ssr=1 opts in, and native-pc HQ keeps SSR on).
const useSSR = (!isBrowserWeb || params.has('ssr')) && !isMobileWeb && (quality === 'high' || quality === 'ultra') && !params.has('nossr');
setReflectEnabled(useSSR);
const heroLoad = (HARU_URL
  ? loadJack('haru', { url: HARU_URL }).catch((e) => { console.warn('[eraclash3d] Haru', HARU_URL, e); return loadJack('haru'); })
  : loadJack('haru'));
// Observe an early failure while terrain is building. heroReady still propagates it.
void heroLoad.catch(() => {});
const ALLY_KIND: Record<string, MobKind> = { monk: 'monk', knight: 'knight', gladiator: 'gladiator', samurai: 'samurai', viking: 'viking', raider: 'raider', chieftain: 'chieftain' };
const alliesReady = preloadMobs([...new Set(chapter.allies.map((a) => ALLY_KIND[a]))]);
performance.mark('era:world-start');
setLoad(24, 'Painting the valley');
const world = await buildChapter1({ oceanTier: quality as OceanTier });
performance.mark('era:world-built');
scene.add(world.group);
setLoad(50, 'Lighting the sky');
// the archangel's glade and the raiders' forest camp (shrine.ts), placed before the collision world is built
const shrine = new Shrine(world.heightAt);
scene.add(shrine.group);
// three to five raider camps in the lower forest, as many as this machine carries (camps.ts); ?camps=N picks
const camps = new Camps(world.heightAt, params.has('camps') ? Number(params.get('camps')) : campCount(quality));
scene.add(camps.group);
const guide = new GuidePetals(world.heightAt);
scene.add(guide.mesh);

// ── The sky: a photographed CC0 Poly Haven HDRI (already fetched in parallel with buildChapter1)
const hdr = await hdrPromise;
if (hdr) {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = hdr;
  // the sky's light and reflections have been missing from the game since the shaders went to the background (installAsyncPipelines): three's own
  // map comes out black. ?skylight puts them back; it changes the whole look, so it is off until Kenne has judged it. ?pjworld needs the real map.
  scene.environment = params.has('skylight') || params.has('pjworld') ? bakeSkyReflections(renderer, hdr) : hdr;
  world.group.getObjectByName('paintedSky')!.visible = false;
  world.group.getObjectByName('paintedBackdrop')!.visible = false;
  const g = goldenHour({ scene, hdr, sun, sunDir, hemi, amb });
  lookCtl = g;
  console.info(`[eraclash3d] sky ${hdrFile}: photo sun ${g.photoElevation.toFixed(1)}°, turned ${THREE.MathUtils.radToDeg(g.rotation).toFixed(0)}°`);
} else {
  // Lightweight mobile-safe painted-sky look controller (keeps pre-dawn mist, night moonlight, and dusk tones intact with zero HDRI VRAM)
  const fogDay = new THREE.Color(0x9a707a), fogNight = new THREE.Color(0x131a2b), fogMist = new THREE.Color(0x283548);
  const paintedCtl = {
    night: 0,
    cloud: 0,
    mist: 0,
    setRaid(k: number) {
      const fog = scene.fog as THREE.Fog;
      if (fog) fog.far = THREE.MathUtils.lerp(560, 260, k);
    },
    setMist(k: number) {
      paintedCtl.mist = THREE.MathUtils.clamp(k, 0, 1);
      const fog = scene.fog as THREE.Fog;
      if (fog) {
        fog.near = THREE.MathUtils.lerp(56, 16, paintedCtl.mist);
        fog.far = THREE.MathUtils.lerp(420, 145, paintedCtl.mist);
      }
    },
    setClimate(c: { elevDeg: number; azDeg: number; cloud: number; precip: number }) {
      const n = THREE.MathUtils.clamp(1 - (c.elevDeg + 5) / 14, 0, 1);
      paintedCtl.night = n;
      paintedCtl.cloud = c.cloud;
      sun.intensity = THREE.MathUtils.lerp(3.0, 0.35, n) * (1 - 0.45 * c.cloud);
      hemi.intensity = THREE.MathUtils.lerp(2.2, 0.55, n);
      amb.intensity = THREE.MathUtils.lerp(0.6, 0.28, n);
      const fog = scene.fog as THREE.Fog;
      if (fog) {
        fog.color.copy(fogDay).lerp(fogNight, n).lerp(fogMist, paintedCtl.mist * 0.72);
      }
    },
  };
  lookCtl = paintedCtl;
}
// ── The day (core/climate.ts): season, hour and weather rolled fresh for every new game; ?season= ?hour= ?sky= pin
//    them (and hold the clock / the weather) for review; Continue picks up a saved day ─────────────────────────────
function pinnedDay(base: DayState): DayState {
  const d = { ...base };
  const se = params.get('season') as Season | null, hr = params.get('hour'), sk = params.get('sky') as Sky | null;
  if (se && SEASONS.includes(se)) d.season = se;
  if (hr !== null && hr !== '') d.hour = ((Number(hr) % 24) + 24) % 24;
  if (sk && SKIES.includes(sk)) d.sky = sk;
  return d;
}
let climate = new Climate(pinnedDay(rollDay()));
const pinClimate = () => { climate.frozenClock = params.has('hour'); climate.frozenSky = params.has('sky'); };
pinClimate();
// Snow, mud and the dirt road with real depth round the player (softGround.ts). ?ground=0 plays without it, ?gtier=high|mid|phone|low picks how finely it is drawn.
const soft = params.get('ground') === '0' ? null : await SoftGround.create(renderer, world.under,
  GROUND_TIERS[(params.get('gtier') as keyof typeof GROUND_TIERS) in GROUND_TIERS ? params.get('gtier') as keyof typeof GROUND_TIERS : quality === 'low' ? (isMobile ? 'low' : 'phone') : isMobile ? 'phone' : integrated || quality === 'medium' ? 'mid' : 'high'])
  .catch((e) => { console.warn('[eraclash3d] soft ground', e); return null; });
if (soft) scene.add(soft.layer.mesh);
const _softAt = new THREE.Vector3();
/** Once a frame before the scene is drawn: the ground follows Haru, or in a film the place the camera looks at. */
function softFrame(dt: number) {
  if (!soft) return;
  Object.assign(soft.weather, { wet: climate.wet, rain: climate.rain, snow: climate.snowCover, snowing: climate.snow });
  _softAt.copy(player.object.position);
  if (_softAt.distanceToSquared(camera.position) > 196) { camera.getWorldDirection(_softAt).setY(0); if (_softAt.lengthSq() < 1e-4) _softAt.set(0, 0, 1); _softAt.normalize().multiplyScalar(8).add(camera.position); }
  soft.update(dt, _softAt, softWalkers(), sunDir, 1 - 0.85 * climate.cloud);
}
function* softWalkers() { yield { obj: player.object, alive: true }; for (const p of _people) yield p; }
const precip = new Precip(isMobileWeb ? 1200 : quality === 'low' ? 3500 : 9000, isMobileWeb ? 800 : quality === 'low' ? 2500 : 6000);
scene.add(precip.group);
/** Dust off a dry road, spray from the puddles, snow kicked up (run only; a walk stirs nothing but water). */
const kick = new Particles(420, false, true);
scene.add(kick.mesh);
let stepPhase = 0;
const DAY_NAMES: Record<Sky, string> = { clear: 'Clear', cloudy: 'Overcast', lightRain: 'Light rain', heavyRain: 'Heavy rain', snow: 'Snow' };
const hourName = (h: number) => (h < 5 ? 'Night' : h < 7.5 ? 'Dawn' : h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 17 ? 'Afternoon' : h < 19.5 ? 'Evening' : h < 21.5 ? 'Dusk' : 'Night');
const dayLabel = () => `${climate.season[0].toUpperCase()}${climate.season.slice(1)} · ${hourName(climate.hour)} · ${DAY_NAMES[climate.sky]}`;
function applyClimate(dt: number) {
  climate.update(dt);
  const c = climate;
  // During the clandestine pre-dawn naval raid, hold sky just before daybreak and ease into dawn on the row home!
  // (not while the opening holds its own hour: its rail dusk, gate morning and fog dawn are lit by that hour, not the raid's)
  const seaHour = typeof naval !== 'undefined' && heldHour === null ? naval.preDawnHour : null;
  const elevDeg = seaHour !== null ? (seaHour - 5.95) * 14 : c.sunElevationDeg();
  const azDeg = ((seaHour ?? c.hour) - 18) * 15;
  lookCtl?.setClimate({ elevDeg, azDeg, cloud: c.cloud, precip: Math.max(c.rain, c.snow) });
  groundWeather.wet.value = c.wet; groundWeather.rain.value = c.rain; groundWeather.snow.value = c.snowCover; groundWeather.autumn.value = c.autumn;
  seasonU.autumn.value = c.autumn; seasonU.bare.value = c.bare; seasonU.bloom.value = c.bloom; seasonU.snow.value = c.snowCover;
  seasonU.flowers.value = c.season === 'spring' ? 1 : c.season === 'summer' ? 0.45 : 0;
  wind.strength.value = c.windK;
  world.petals.visible = c.bloom > 0.3;
  precip.update(dt, camera, player.object.position, c.rain, c.snow, (x, z) => world.heightAt(x, z));
}
/** Footfalls: what the ground gives up under a running (or splashing) step. */
function footfall(dt: number, speed: number) {
  const p = player.object.position, gy = world.heightAt(p.x, p.z);
  if (p.y - gy > 0.25 || speed < 1.2) { stepPhase = 0; return; }
  stepPhase += dt * speed / 0.9;   // two steps a stride
  if (stepPhase < 1) return;
  stepPhase -= 1;
  const surf = world.surfaceAt(p.x, p.z), pud = puddleAt(p.x, p.z, climate.wet);
  // the puffs are unlit: dim them with the daylight (and the cloud), or they'd glow at night
  const lk = THREE.MathUtils.clamp((climate.sunElevationDeg() + 9) / 14, 0.18, 1) * (1 - 0.35 * climate.cloud);
  const running = speed > 4.2;
  const back = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const at = new THREE.Vector3(p.x, gy + 0.05, p.z).addScaledVector(back, 0.25);
  if (pud > 0.2) {
    // a splash: brown droplets thrown up and back, more for a run
    const n = running ? 10 : 4;
    for (let i = 0; i < n; i++) kick.emit({ pos: at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3)),
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.6, 1.2 + Math.random() * (running ? 2.2 : 1), (Math.random() - 0.5) * 1.6).addScaledVector(back, running ? 1.2 : 0.3),
      color: new THREE.Color(0.42, 0.38, 0.32).multiplyScalar(lk), size: 0.03 + Math.random() * 0.025, life: 0.45, gravity: 9.8 });
    sfx('step', 0.25);
    return;
  }
  if (!running) return;
  if (climate.snowCover > 0.35 && surf !== 'deck') {
    for (let i = 0; i < 3; i++) kick.emit({ pos: at, vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.6 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8).addScaledVector(back, 0.6),
      color: new THREE.Color(0.92, 0.94, 0.98).multiplyScalar(lk), size: 0.07, life: 0.7, gravity: 2.5, drag: 1.5, grow: 0.25 });
    return;
  }
  if ((surf === 'dirt' || surf === 'sand') && climate.wet < 0.3) {
    // dust: a low brown puff that hangs and drifts on the wind
    const col = surf === 'sand' ? new THREE.Color(0.78, 0.7, 0.56) : new THREE.Color(0.62, 0.52, 0.4);
    for (let i = 0; i < 2; i++) kick.emit({ pos: at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.04, (Math.random() - 0.5) * 0.25)),
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.5 + (wind.dir.value as THREE.Vector2).x * 0.4, 0.25 + Math.random() * 0.35, (Math.random() - 0.5) * 0.5 + (wind.dir.value as THREE.Vector2).y * 0.4).addScaledVector(back, 0.5),
      color: col.multiplyScalar(0.8 * lk), size: 0.1 + Math.random() * 0.06, life: 1.2 + Math.random() * 0.5, gravity: -0.1, drag: 2.4, grow: 0.42 });
  }
}
const collision = new CollisionWorld(scene);
collision.rebuild();
// the village's loose props (pots to throw, tables to kick) and the villagers the raiders hold
const props = new Props(collision);
for (const pr of world.village.props) props.add(pr.mesh as THREE.Mesh, pr.kind);
props.batch();
scene.add(props.group);
const villagers = new Villagers(world.village.huddles);
villagers.group.visible = false;   // they're taken when the raiders reach the town (startSection 1); dressed in Stage 3
scene.add(villagers.group);
const SAFETY = new THREE.Vector3(roadX(62), world.heightAt(roadX(62), 62), 62);
// the townsfolk going about their day until the raiders come (townsfolk.ts); dressed in Stage 3 so boot stays lean
const townsfolk = new Townsfolk({ heightAt: world.heightAt, roadX, plaza: { x: roadX(OTSU.plaza.z), z: OTSU.plaza.z, r: OTSU.plaza.r }, safety: SAFETY, wallZ: OTSU.wallZ,
  quay: { x0: -47, x1: -13, z: -66.5 + COAST_DZ, top: 1.45 } });
scene.add(townsfolk.group);
const _threats: THREE.Vector3[] = [];
// Edges: 4× MSAA on desktop/native; mobile web browsers use 0× MSAA + lean single-pass post to stay well under tab VRAM limits
const MSAA = params.has('msaa') ? Number(params.get('msaa')) : (quality === 'low' || isMobileWeb || (integrated && quality === 'medium')) ? 0 : 4;
Forest.cull = !params.has('nocull');
Forest.coverage = MSAA > 1;   // LOD cross-fades blend by MSAA coverage (core/forest.ts)
// Browser-tuned post chain: mobile web runs lean single-pass upscale + tone map (zero GTAO/bloom/shaft VRAM spikes);
// desktop web uses crisp 6-tap GTAO + lean 3-pass bloom + FSR1; native-pc/ultra keeps full passes.
const post = buildPost(renderer, scene, camera, {
  ssr: useSSR,
  ssrScale: quality === 'ultra' ? 0.67 : 0.5,
  bloom: quality === 'low' || isMobileWeb || params.has('nobloom') ? false : ((!isBrowserWeb && quality === 'high') || quality === 'ultra' ? 'full' : 'lean'),
  taa: !isMobileWeb && params.has('taa'),
  smaa: !isMobileWeb && quality === 'ultra' && !params.has('taa') && !params.has('nosmaa'),
  upscale: true,
  msaa: MSAA,
  ao: quality !== 'low' && !isMobileWeb && !params.has('noao'),
  aoSamples: isBrowserWeb ? 6 : 10,
  rays: quality !== 'low' && !isMobileWeb && Q.shadow > 0 && !useCSM && !params.has('norays') ? sun : undefined,
  screenShafts: quality !== 'low' && !isMobileWeb && useCSM && !params.has('norays') ? { sun, reversedDepth: true } : undefined,
});

// ── Haru and the warband ───────────────────────────────────────────────────────────────────────────
const player = new PlayerController(renderer.domElement);
player.orbitHold = 1.1;   // a right-stick look holds ~1 s, then the camera settles back behind Haru (2 s felt like it never came back)
player.world = collision;
// the waterways: swim where it's deep; the raiders keep out of it; rafts to ride (waterways.ts, raft.ts)
player.water = (x, z) => { const s = world.water.surfaceAt(x, z); return s !== null && world.water.depthAt(x, z) > 1.2 ? s : null; };
Mob.blocked = (x, z) => world.water.depthAt(x, z) > 0.6;
const rafts = new Rafts({ scene, water: world.water, posts: world.waterPosts, world: () => collision,
  mats: { wood: uvMaterial('japanese_cedar_planks', [0.6, 0.6], { tint: 0x8a7a64 }), darkWood: uvMaterial('black_painted_planks', [1, 1], { tint: 0x6a6460 }) } }, world.rafts);
rafts.rider = player;   // a boat is rowed boat-relative: forward/back rows, left/right steers (raft.ts pilot)
/** G on the water: step aboard a raft within reach, or step ashore from one. */
let landCheckT = 0, landOk = false;
function raftAction(): boolean {
  if (naval.interact()) return true;
  if (rafts.riding >= 0) {
    const at = rafts.landing(); if (!at) { card('No landing here', 'Steer to a bank, a landing stage or the beach'); return true; }
    rafts.riding = -1; player.carrier = null; player.teleport(at, player.yaw); player.camYaw = player.yaw + Math.PI; sfx('thud', 0.5); return true;
  }
  const i = rafts.near(player.object.position); if (i < 0) return false;
  rafts.riding = i; player.carrier = (want, dt) => rafts.drive(want, dt); sfx('thud', 0.5); return true;
}
// Ravencrest's fight camera, set a step wider: three fighters and a crowd share the frame.
player.camDist = 4.3;
player.turnAboutKey = null;   // Q is block here
player.teleport(world.spawn.position, world.spawn.yaw);
scene.add(player.object);
setLoad(64, 'Haru draws his sword');
let haru: Character | null = null;
const parkourClips = new Set<string>();
/** Put a camera capture's strikes on Haru (see captureMoves). Returns the slots it filled. */
async function useCapture(name: string): Promise<string[]> {
  if (!haru) return [];
  try {
    const got = await captureMoves(haru.model, name);
    for (const [k, m] of got) { haru.addMove(k, m.clip); mocapMoves.set(k, m); }
    console.info(`[eraclash3d] capture "${name}": ${[...got.keys()].join(', ') || 'no strikes'}`);
    return [...got.keys()];
  } catch (e) { console.warn('[eraclash3d] capture', name, e); return []; }
}
/** Haru's strikes, cut from CMU motion capture by his Atlas art (moves.ts); the authored poses are the fallback. */
const mocapMoves = new Map<string, CutMove>();
// Haru v3 from the Character Forge (real armour and cloth, springs, correctives; docs/character-forge.md) is the hero.
// ?haru=v2 brings back the previous model, which is also the fallback if v3 can't load.
const heroReady = heroLoad.then(async (c) => {
  haru = c; player.character = c; player.object.add(c.root);
  // painted cloth and lacquer, not chrome: drop the baked gloss, as for the sheet cast (mobs.ts matte)
  if (!c.forge) c.root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
      if (!mat.isMeshStandardMaterial) continue;
      mat.roughnessMap = null; mat.roughness = 0.8; mat.metalness = 0; mat.color.setHex(0xe2dad2);
      for (const t of [mat.map, mat.normalMap]) if (t) t.anisotropy = 8;
      mat.needsUpdate = true;
    }
  });
  setLoad(68, 'Haru remembers his forms');
  await Promise.all(Object.entries(HARU_MOVES).map(async ([k, d]) => {
    try { const m = await cutMove(c.model, k, d); if (m) { c.addMove(k, m.clip); mocapMoves.set(k, m); } } catch (e) { console.warn('[eraclash3d] move', k, e); }
  }));
  console.info(`[eraclash3d] ${mocapMoves.size}/${Object.keys(HARU_MOVES).length} motion-capture strikes`);
  // the kamae, from the Motion Capture room: jōdan from Mallmann's armoured hold, chūdan from Seki Sensei's seigan, gedan
  // his gedan arms over FikShun's deep stance. The blade's line per guard (model space, +Z ahead): jōdan up and back
  // over the head, chūdan at the throat, gedan low at the knee. setStance switches them (1 / 2 / 3).
  try {
    const C = 'captures/';
    const [hi, mid, lowArms, lowLegs] = await Promise.all([
      guardPose(c.model, `${C}mallmann_jodan_cut.bvh`, 3.5), guardPose(c.model, `${C}seki_seigan.bvh`, 11),
      guardPose(c.model, `${C}seki_gedan.bvh`, 9), guardPose(c.model, `${C}fikshun_deep_stance.bvh`, 1.3),
    ]);
    const leg = (n: string) => /Hips|UpLeg|Leg|Foot|Toe/.test(n);
    const arms = (n: string) => /Shoulder|Arm|Hand/.test(n);
    const mix = (base: typeof mid, from: typeof mid, take: (n: string) => boolean) => ({ q: { ...base.q, ...Object.fromEntries(Object.entries(from.q).filter(([n]) => take(n))) }, hip: base.hip });
    const low = mix(lowLegs, lowArms, (n) => !leg(n));
    // Mallmann's one-camera jōdan leans the chest ~19° back: his arms over Seki Sensei's upright trunk
    const high = { ...mix(mid, hi, arms), hip: null };   // Seki Sensei's hips sit 7 cm higher than Haru's legs reach: the idle's height
    // the sword hand where each kamae holds it (metres, on his ground frame, +Z ahead): over the brow, at the navel, at the knee
    c.setGuards({ HIGH: { pose: high, blade: [0, 0.62, -0.78], hand: [0.04, 1.66, 0.26] }, MID: { pose: { ...mid, hip: null }, blade: [0, 0.3, 0.95], hand: [0.03, 1.0, 0.34] }, LOW: { pose: low, blade: [0, -0.45, 0.9], hand: [0.05, 0.86, 0.3] } });
    c.guard('MID');
  } catch (e) { console.warn('[eraclash3d] guards', e); }
  // ?capture=<name>: strikes recorded in the Motion Capture room replace the CMU ones slot by slot
  const cap = params.get('capture');
  if (cap) await useCapture(cap);
});

// Foes: the wakō are the turnaround-sheet raiders (Bjorn the ally keeps the viking model).
const FOE_KIND = (c: string): MobKind => (c === 'viking' ? 'raider' : ALLY_KIND[c] ?? 'raider');
const allies: Mob[] = chapter.allies.map((id, i) => {
  const m = new Mob(ALLY_KIND[id] ?? 'monk', 'ally', world.spawn.position.clone().add(new THREE.Vector3(i ? 2.2 : -2.2, 0, -2)), 'ch');
  scene.add(m.object);
  return m;
});
const ALLY_NAMES: Record<string, string> = { monk: 'Chen', knight: 'Roland', gladiator: 'Maximus', viking: 'Bjorn', samurai: 'Haru' };
// Stage 1: Haru + Chen + Roland (needed immediately for the boat opening & launch).
// Raiders, parkour clips, chieftain & townsfolk stream cleanly in Stages 2 & 3 right after!
setLoad(60, 'Haru, Chen and Roland assemble');
await Promise.all([heroReady, alliesReady]);

// ── Sound: reuse the AudioContext, MusicDirector, and Voice already playing the Prologue Cutscene ──────
const SFX = new Map<string, AudioBuffer[]>();
const REC = new Map<string, AudioBuffer[]>();
const loadSfxBanks = () => {
  void fetch('/games/era-clash/audio/manifest.json').then((r) => r.json()).then(async (man: { sfx: Record<string, string[]> }) => {
    await Promise.all(Object.entries(man.sfx).map(async ([name, files]) => {
      const bufs = await Promise.all(files.map((f) => fetch('/games/era-clash/audio/' + f).then((x) => x.arrayBuffer()).then((b) => actx.decodeAudioData(b)).catch(() => null)));
      SFX.set(name, bufs.filter((b): b is AudioBuffer => !!b));
    }));
  }).catch(() => {});
  void fetch('/games/era-clash/3d/assets/sfx/sfx.json').then((r) => r.json()).then(async (m: Record<string, { files: string[] }>) => {
    await Promise.all(Object.entries(m).map(async ([name, e]) => {
      const bufs = await Promise.all(e.files.map((f) => fetch('/games/era-clash/3d/assets/sfx/' + f).then((x) => x.arrayBuffer()).then((b) => actx.decodeAudioData(b)).catch(() => null)));
      REC.set(name, bufs.filter((b): b is AudioBuffer => !!b));
    }));
  }).catch(() => {});
};
/** Game sound name → recorded layers [name, gain, rate range]. */
const RECORDED: Record<string, [string, number, [number, number]][]> = {
  hit: [['punch', 0.9, [0.92, 1.08]]],
  hitHard: [['punch', 1, [0.78, 0.9]], ['hurt_grunt', 0.45, [0.9, 1.05]]],
  slash: [['slash', 0.95, [0.92, 1.06]]],
  block: [['clash', 0.8, [0.95, 1.1]]],
  parry: [['clash', 1, [1.05, 1.2]], ['flow_clash_axe', 0.45, [0.96, 1.08]]],   // + the katana-on-axe ring from Kenne's Flow clip
  swing: [['swing', 0.55, [1.0, 1.2]]],
  swingHeavy: [['swing', 0.7, [0.8, 0.92]]],
  bodyfall: [['body_fall', 0.95, [0.9, 1.05]]],
  shatter: [['glass_break', 0.75, [0.55, 0.7]], ['wood_break', 0.35, [1.3, 1.5]]],
  splinter: [['wood_break', 0.95, [0.9, 1.1]]],
  thud: [['body_fall', 0.45, [1.2, 1.45]]],
};
const playBuf = (b: AudioBuffer, gain: number, rate: [number, number]) => {
  const src = actx.createBufferSource(); src.buffer = b;
  src.playbackRate.value = rate[0] + Math.random() * (rate[1] - rate[0]);
  const g = actx.createGain(); g.gain.value = gain; src.connect(g); g.connect(sfxBus); src.start();
};
const sfx = (name: string, gain = 1, rate: [number, number] = [0.94, 1.06]) => {
  const rec = RECORDED[name];
  if (rec && rec.every(([n]) => REC.get(n)?.length)) {
    for (const [n, g, r] of rec) { const t = REC.get(n)!; playBuf(t[(Math.random() * t.length) | 0], g * gain, r); }
    return;
  }
  const takes = SFX.get(name); if (!takes?.length) return;
  const src = actx.createBufferSource(); src.buffer = takes[(Math.random() * takes.length) | 0];
  src.playbackRate.value = rate[0] + Math.random() * (rate[1] - rate[0]);
  const g = actx.createGain(); g.gain.value = gain; src.connect(g); g.connect(sfxBus); src.start();
};
/** Speak a line: story lines once a run; guidance (1) and fight barks (0) may come again. */
const say = (id: string, prio?: 0 | 1 | 2) => { void voice.say(id, { once: prio === undefined || prio === 2, prio }); };

// ── Prologue Cutscene → 3D Opening Cutscene → Playable Control (zero frozen spawn gap!) ────────────────
type Mode = 'story' | 'play' | 'won' | 'lost';
let mode: Mode = 'story';
// in play, a frame builds at most ~6 ms of missed shaders; the rest wait a frame (core/fastCompile.ts). ?nobudget
if (!params.has('nobudget')) installBuildBudget(renderer, () => (mode === 'play' ? 6 : Infinity), params.has('realbudget'));
let sunFocus: THREE.Vector3 | null = null;
let mistBefore = 0;
const opening = new Opening({
  scene, camera, voice, world: world as unknown as ConstructorParameters<typeof Opening>[0]['world'],
  hero: player.object, allies: allies.map((a) => a.object),
  look: {
    setRaid: (k) => { lookCtl?.setRaid(k); world.setRaid(k); },
    setMist: (k) => { (lookCtl as { setMist?: (k: number) => void } | null)?.setMist?.(k); },
    restore: () => { raidShown = -1; (lookCtl as { setMist?: (k: number) => void } | null)?.setMist?.(mistBefore); },
  },
  lights: { hemi, amb },
  focus: (p) => { sunFocus = p.clone(); },
  sky: {
    // the opening keeps its own hours (dusk at the rail, night over the harbour), then hands the clock back
    setHour: (h) => {
      if (h === null) {
        if (heldHour !== null) { climate.hour = heldHour; heldHour = null; if (heldSky) Object.assign(climate, heldSky); heldSky = null; pinClimate(); applyClimate(0); }
        return;
      }
      // (seasonTargets is private on Climate, and intersecting with it collapses the type: take a loose view of the fields)
      const c = climate as unknown as Record<string, any> & { seasonTargets(): Record<string, number> };
      if (heldHour === null) {
        heldHour = climate.hour;
        heldSky = { sky: c.sky, cloud: c.cloud, rain: c.rain, snow: c.snow, season: c.season, snowCover: c.snowCover, wet: c.wet, autumn: c.autumn, bare: c.bare, bloom: c.bloom };
      }
      // Flow's dusk and night are clear, with sea mist: no rain over her balcony or the hawk's flight. And it's the
      // spring the sea opened (her first line), whatever season the day rolled: no snow lying, the trees in leaf.
      climate.hour = h; climate.frozenClock = true; climate.frozenSky = true;
      Object.assign(c, { sky: 'clear', cloud: 0.15, rain: 0, snow: 0, season: 'spring', snowCover: 0, wet: 0 });
      Object.assign(c, c.seasonTargets());
      // the game loop doesn't run applyClimate while the opening is filming, so light the new hour now
      applyClimate(0);
    },
    // her room is lit by one lamp: the sun, overhead the whole map, would light it like noon
    sunOff: (off) => {
      if (off && !sunHeldOff) sunBefore = sun.intensity;
      if (!off && sunHeldOff) sun.intensity = sunBefore;
      sunHeldOff = off;
    },
  },
  // Compile all opening sets once against the real post scene pass in 4 ms background slices
  compile: async () => {
    await post.warm(scene, camera, true);
  },
  // the naval mission's ships and boat (declared below; read only while the opening plays)
  harbour: params.has('nosea') ? undefined : {
    ships: () => naval.raiders.map((r) => r.ship.pos),
    boat: () => { const r = rafts.list[naval.boat]; return r ? { pos: r.pos, yaw: r.yaw, seats: rafts.seats(naval.boat) } : null; },
  },
});
// ── The naval mission (naval.ts): the boat in the fog, the three ships, the fishermen, the landing, the port ship.
//    ?nosea starts on the beach as before.
const naval = new Naval({
  scene, camera, dom: renderer.domElement, world, collision, rafts, player, character: () => haru, allies, voice,
  spawn: (n, at, o = {}) => spawnFoe({ c: 'viking', n, hp: o.hp ?? 0.55, dm: o.dm ?? 0.75, boss: o.boss }, at, o.aggro ?? 1.6),
  say: (id) => say(id), card: (t, sub) => card(t, sub), sfx: (n, g = 0.8) => sfx(n, g),
  spark: (at, col) => spark(at, col),
  heal: (f) => { hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * f); },
  get look() { const l = lookCtl as { setMist?: (k: number) => void } | null; return l?.setMist ? { setMist: (k: number) => l.setMist!(k) } : null; },
  onLanded: () => startSection(0),
  hud: (t) => { $('hudWave').textContent = t; },
  audio: { actx, out: sfxBus },
  // the boat cutaways: the valley's pipelines rebuilt under the sea's light. Once the first view was drawn ahead
  // (prerenderFirstView, under the opening) it builds nothing new, and its whole-scene pass held a frame ~1.6 s
  warm: () => performance.getEntriesByName('era:first-view').length ? Promise.resolve() : post.warm(scene, camera, true),
});
let continuing = false;
let entered = false;
let heldHour: number | null = null, sunHeldOff = false, sunBefore = 1;
let heldSky: Pick<typeof climate, 'sky' | 'cloud' | 'rain' | 'snow' | 'season' | 'snowCover' | 'wet' | 'autumn' | 'bare' | 'bloom'> | null = null;

// Serialized GPU warm-up pipeline (forest bake → valley shader warm → Opening prepare) so render targets
// never collide, followed immediately by Stage 2 (raiders, parkour, SFX) and Stage 3 (chieftain, townsfolk).
const openingShouldPlay = CH === 0 && params.get('opening') !== '0';
// Every foe look's shaders, built in the background before the first fight: a raider crew drawn cold built ~50 shaders
// on the spot (16 s + 27 s + 3 s frozen on an RTX, worse on an iGPU), which is the stall after the first ship burned.
let foesWarmDone: () => void = () => {};
const foesWarmP = new Promise<void>((r) => { foesWarmDone = r; });
/** what the game start waits on: the foe warm-up, but never more than `maxMs` more of it */
const foesWarm = (maxMs = 40000) => Promise.race([foesWarmP, new Promise<void>((r) => setTimeout(r, maxMs))]);
backgroundCompile.covered = () => mode !== 'play' && (flowFilmUp || (prologue.active && !opening.active));
async function warmFoes(crowd: Promise<unknown>) {
  const t0 = performance.now();
  const holder = new THREE.Group();
  holder.name = 'foeWarmStandIns';
  try {
    await preloadMobs(['chieftain']);
    await crowd;
    // the crowd stands hidden far off (distance culled): shown for the warm-up's projection only (fastCompile warmShow)
    for (const f of townsfolk.list) f.group.userData.warmShow = true;
    for (const v of villagers.list) v.group.userData.warmShow = true;
    const kinds = [...new Set<MobKind>([...chapter.foes.map((f) => FOE_KIND(f.c)), 'raider', 'chieftain'])];
    const stand = await warmStandIns(kinds, world.spawn.position.clone().add(new THREE.Vector3(0, -40, 0)));
    for (const m of stand) holder.add(m.object);
    scene.add(holder);
    scanCastRigs(scene);   // their wind materials now, so the warm-up builds what is really drawn
    // and whatever stands hidden now to be shown later: the kit and props the cast swap in (katana, helmet, back
    // shield), close-up heads, the raid's fires. Unwarmed, they built ~140 pipelines in the frame the first ship
    // caught fire (13 s frozen). warmShow shows them for the warm-up's projection only (core/fastCompile.ts).
    {
      const hasMesh = (o: THREE.Object3D): boolean => (o as THREE.Mesh).isMesh || o.children.some(hasMesh);
      const mark = (o: THREE.Object3D) => { if (!o.visible && hasMesh(o)) o.userData.warmShow = true; for (const c of o.children) mark(c); };
      for (const c of scene.children) mark(c);
    }
    await post.warm(scene, camera, true);
    // and the same foes fading after a kill (transparent): the deck fight's first deaths built these live
    if (!params.has('nofadewarm')) await warmMobFades(() => post.warm(scene, camera, true));
    console.info(`[eraclash3d] foe + crowd shaders warmed: ${stand.length} foe looks in ${Math.round(performance.now() - t0)} ms`);
  } catch (e) { console.warn('[eraclash3d] foe warm-up', e); }
  finally { holder.removeFromParent(); performance.mark('era:foes-warm'); }
}
/**
 * The game's first view drawn ahead, a few meshes at a time, while something covers the canvas (the Chronicle or the
 * Flow film). A shader warm-up builds the shaders but not the draw records: the first real frame at sea made every
 * mesh's records for the main pass and each shadow cascade (8.7k GPU buffers, 81k uploads): 3.5 + 12.7 + 16.6 s of
 * frames, which held the film's last picture ~44 s. Here each animation frame shows a few more meshes and draws once,
 * the batch sized to ~40 ms, so the film above keeps playing; by the hand-over every record exists.
 */
async function prerenderFirstView(budgetMs = 40) {
  // only while something covers the canvas and play hasn't begun: it hides meshes and moves the camera
  const covered = () => mode !== 'play' && (flowFilmUp || (prologue.active && !opening.active) || params.has('prerender'));   // ?prerender: dev, direct play
  if (!covered() || params.has('noprerender')) return;
  const t0 = performance.now();
  const boat = CH === 0 && !params.has('nosea') ? rafts.list[naval.boat] : null;
  const oldPos = camera.position.clone(), oldRot = camera.quaternion.clone();
  // where the first frame looks from: behind the tenma, toward the ships (else the chapter's spawn)
  const at = boat ? boat.pos.clone() : world.spawn.position.clone();
  const fwd = new THREE.Vector3(Math.sin(boat ? boat.yaw : world.spawn.yaw), 0, Math.cos(boat ? boat.yaw : world.spawn.yaw));
  camera.position.copy(at).addScaledVector(fwd, -player.camDist).add(new THREE.Vector3(0, 1.9, 0));
  camera.lookAt(at.clone().addScaledVector(fwd, 12).add(new THREE.Vector3(0, 1.2, 0)));
  camera.updateMatrixWorld();
  // figures CharacterLod hides by distance (layers zeroed) are drawn too: their first close-up is a cutscene
  const lodHidden: THREE.Object3D[] = [];
  scene.traverse((o) => { if (o.userData.charLodMask !== undefined && o.layers.mask === 0) { o.layers.mask = o.userData.charLodMask; lodHidden.push(o); } });
  const meshes: THREE.Object3D[] = [];
  scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) meshes.push(o); });
  for (const m of meshes) m.visible = false;
  let i = 0, batch = 16, frames = 0;
  try {
    while (i < meshes.length) {
      if (!covered()) break;   // the cover lifted (skipped): what's left is drawn by the live frames as before
      const t = performance.now();
      const end = Math.min(meshes.length, i + batch);
      for (let k = i; k < end; k++) meshes[k].visible = true;
      i = end;
      world.forest.cull(camera);
      world.forest.showAllForWarm();
      post.pipeline.render();
      frames++;
      const took = performance.now() - t;
      batch = Math.round(THREE.MathUtils.clamp(batch * budgetMs / Math.max(4, took), 4, 600));
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
    // then the other three ways round: the play camera's heading isn't known here, and what it sees (forest LOD,
    // shadow cascades) builds its own records. Everything is shown now, so each turn only adds what's new to it.
    for (let q = 1; q < 4 && i >= meshes.length && covered(); q++) {
      const a = Math.atan2(fwd.x, fwd.z) + q * Math.PI / 2;
      const f = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      camera.position.copy(at).addScaledVector(f, -player.camDist).add(new THREE.Vector3(0, 1.9, 0));
      camera.lookAt(at.clone().addScaledVector(f, 12).add(new THREE.Vector3(0, 1.2, 0)));
      camera.updateMatrixWorld();
      world.forest.cull(camera);
      world.forest.showAllForWarm();
      post.pipeline.render();
      frames++;
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
  } catch (e) { console.warn('[eraclash3d] first-view prerender', e); }
  finally {
    for (let k = i; k < meshes.length; k++) meshes[k].visible = true;
    for (const o of lodHidden) if (o.userData.charLodMask !== undefined) o.layers.mask = 0;   // CharacterLod still holds them hidden
    camera.position.copy(oldPos); camera.quaternion.copy(oldRot); camera.updateMatrixWorld();
    clock.getDelta();
    performance.mark('era:first-view');
    console.info(`[eraclash3d] first view drawn ahead: ${i}/${meshes.length} meshes over ${frames} frames, ${Math.round(performance.now() - t0)} ms`);
  }
}
const stage1GpuReady = (async () => {
  setLoad(76, 'Baking the valley forest');
  if (!isLowMemMobile) {
    try { await world.forest.bake(renderer); } catch (e) { console.warn('[eraclash3d] forest impostors failed', e); }
  }
  performance.mark('era:forest-ready');
  setLoad(84, 'Warming the valley shaders');
  // Direct play can warm its actual spawn view. Keep comprehensive warming
  // for the film's camera cuts and for captures that request it explicitly.
  const direct = !openingShouldPlay && params.has('quickwarm');
  const k = raidShown;
  const pv = precip.group.children.map((c) => c.visible);
  const oldPos = camera.position.clone(), oldRot = camera.quaternion.clone();
  if (direct) {
    camera.position.copy(world.spawn.position).add(new THREE.Vector3(0, 2, -4));
    camera.lookAt(world.spawn.position.clone().add(new THREE.Vector3(0, 1, 7)));
    world.forest.cull(camera);
  } else {
    world.setRaid(1); world.forest.unpack();
    precip.group.children.forEach((c) => { c.visible = true; });
  }
  try { await post.warm(scene, camera, false, direct); }
  catch (e) { console.warn('[eraclash3d] shader warm-up', e); }
  finally {
    if (direct) {
      camera.position.copy(oldPos); camera.quaternion.copy(oldRot);
      camera.updateMatrixWorld();
    } else {
      precip.group.children.forEach((c, i) => { c.visible = pv[i]; });
      world.setRaid(Math.max(0, k));
    }
  }
  console.info('[eraclash3d] shaders warmed');
  performance.mark('era:world-ready');
  prologue.markWorldReady();
  // the in-engine opening's sets (13 shots, the rig cast) only when it is what plays: under the Flow film they were
  // built and compiled for nothing while the game waited on them
  if (openingShouldPlay && !filmWanted(params) && !(compareWanted(params) && await engineClipsReady(params))) {
    setLoad(92, 'Preparing the opening film');
    await opening.prepare().catch((e) => console.warn('[eraclash3d] opening prepare', e));
  }
  setLoad(100, 'Otsu-no-ura Ready');
  prologue.markOpeningReady();

  // Stage 2: raiders, parkour moves, and fight SFX banks (runs cleanly in background during Prologue / Opening)
  loadSfxBanks();
  const parkourP = haru
    ? Promise.all(Object.keys(PARKOUR_MOVES).map(async (pk) => {
      try { const clip = await cutParkour(haru!.model, pk); if (clip) { haru!.addMove(pk, clip); parkourClips.add(pk); } } catch (e) { console.warn('[eraclash3d] parkour', pk, e); }
    }))
    : Promise.resolve();
  const foesP = preloadMobs([...new Set(chapter.foes.map((f) => FOE_KIND(f.c)))]);
  void Promise.all([foesP, parkourP]).then(async () => {
    // Stage 3: town crowd and villagers (skip crowd dressing on <= 4 GB mobile web to avoid tab OOM), dressed BEFORE the
    // warm-up so it builds their shaders too: dressed after it, the first sight of them froze play ~8 s
    const crowd = isLowMemMobile ? Promise.resolve() : Promise.all([villagers.dress(), townsfolk.dress()]).catch((e) => console.warn('[eraclash3d] crowd dress', e));
    if (!params.has('nofoewarm')) await warmFoes(crowd);   // ?nofoewarm: short test runs that spawn nobody
    await prerenderFirstView();
    foesWarmDone();
  });
})();

async function enter(req: PrologueEnterRequest) {
  if (entered) return;
  entered = true;
  voice.hush();
  quests.stall = 0;
  void actx.resume();
  if (req.continueSaved) {
    const saved = loadDay();
    if (saved) { climate = new Climate(pinnedDay(saved)); pinClimate(); }
    continuing = true;
  }
  const runOpening = CH === 0 && !continuing && !req.skipOpening && params.get('opening') !== '0';
  if (runOpening && compareWanted(params)) {
    // The opening starts the moment the Chronicle ends: the Flow edit at once in the left half (it needs no GPU),
    // the valley still loading behind it, its progress in the right half. When the engine is ready its film joins at
    // the beat the Flow edit is on and follows it; whichever is still going when the Flow edit ends hands over to play.
    music.stop();
    prologue.reveal();
    document.body.classList.add('filming');
    flowFilmUp = true;   // nothing drawn under the film until the engine has warmed (first frames took 16-40 s)
    // the engine film pre-rendered (film/engine/E01…E13) plays back beside the Flow edit; without it, the live engine joins
    // main.ts may have started it already, at the Chronicle's end, while this chunk was still booting
    const early = takeEarlyCompare();
    const { cmp, prerendered } = early ? await early
      : await engineClipsReady(params).then((p) => ({ cmp: playFlowCompare({ engineClips: p }), prerendered: p }));
    if (!prerendered) loadNote = (pct, msg) => cmp.loading(pct, msg);
    let engineStarted = false;
    void stage1GpuReady.catch(() => {}).then(() => {
      if (cmp.ended || prerendered) return;
      engineStarted = true;
      void opening.play({
        follow: { from: cmp.beat, dur: cmp.dur, note: (u) => cmp.note(u) },
        onReady: () => {
          flowFilmUp = false;
          clock.getDelta();
          try { world.forest.cull(camera); post.pipeline.render(); } catch (e) { console.warn('[eraclash3d] compare first-frame render failed', e); }
          cmp.engineIn(renderer.domElement);
        },
      });
      cmp.onBeat = (i, d) => opening.followBeat(i, d);
    });
    await cmp.done;
    loadNote = null; cmp.onBeat = null;
    await stage1GpuReady.catch(() => {});
    if (!engineStarted) await foesWarm();   // as the film path: the first raider crew must not build its shaders on sight
    if (engineStarted) opening.skip(); else opening.release();
    player.teleport(world.spawn.position, world.spawn.yaw);
    allies.forEach((a, i) => a.object.position.copy(world.spawn.position).add(new THREE.Vector3(i ? 2.2 : -2.2, 0, -2)));
    beginChapter();
    flowFilmUp = true;
    try { tick(1 / 60); world.forest.cull(camera); post.pipeline.render(); } catch (e) { console.warn('[eraclash3d] compare hand-over render failed', e); }
    flowFilmUp = false;
    clock.getDelta();
    cmp.close();
    return;
  }
  if (runOpening && filmWanted(params)) {
    // ?intro=film: the opening as the film cut from Kenne's Flow clips (its own voice and sound) in place of the
    // in-engine one. It needs no GPU, so it plays at once and the valley's warm-up finishes underneath it.
    music.stop();
    opening.release();
    prologue.reveal();
    // the film covers the screen: drawing the valley behind it cost 16-40 s per first frame, and a page frozen in
    // one of those can't put up the video (the clips' sound played over black)
    flowFilmUp = true;
    let closeFilm = () => {};
    // the live loop stays paused until the game's first frame is drawn: resumed early, it drew the valley before it
    // was warmed, at many seconds a frame, behind the film's last picture
    try { closeFilm = await (takeEarlyFilm() ?? playFlowFilm()); } catch { /* the film never blocks the game */ }
    await stage1GpuReady.catch(() => {});
    await foesWarm();   // the first raider crew must not build its shaders on sight (40+ s frozen mid-mission)
    player.teleport(world.spawn.position, world.spawn.yaw);
    allies.forEach((a, i) => a.object.position.copy(world.spawn.position).add(new THREE.Vector3(i ? 2.2 : -2.2, 0, -2)));
    beginChapter();
    // the game's first frame is drawn under the film's last one, which then fades off it
    try { tick(1 / 60); world.forest.cull(camera); post.pipeline.render(); } catch (e) { console.warn('[eraclash3d] film first-frame render failed', e); }
    flowFilmUp = false;
    clock.getDelta();
    closeFilm();
    return;
  }
  await stage1GpuReady.catch(() => {});
  if (runOpening) {
    mistBefore = (lookCtl as { mist?: number } | null)?.mist ?? 0;
    void music.go('narration', 1.2);
    void opening.play({
      introFrom: req.introFrom,
      onReady: () => {
        // Render Beat 1 Shot 0 (Lady Sayo Hero Shot) BEFORE lifting the prologue curtain: Haru, Chen & Roland never appear frozen!
        try {
          if (sunFocus) { sun.target.position.copy(sunFocus); sun.position.copy(sunFocus).addScaledVector(sunDir, 280); }
          world.forest.cull(camera);
          post.pipeline.render();
        } catch (e) {
          console.warn('[eraclash3d] opening first-frame render failed', e);
        } finally {
          prologue.reveal();
        }
      },
    }).then(() => {
      sunFocus = null;
      player.teleport(world.spawn.position, world.spawn.yaw);
      allies.forEach((a, i) => a.object.position.copy(world.spawn.position).add(new THREE.Vector3(i ? 2.2 : -2.2, 0, -2)));
      beginChapter();
    });
    return;
  }
  opening.release();
  // a continued save or a skipped opening waits behind the loading screen too: without it the first minute of the harbour ran at
  // 1-12 fps, with freezes up to 3.8 s, while the crews' shaders were built under the fight (2026-12-23). ?nowait
  if (!params.has('nowait') && !params.has('nofoewarm')) { setLoad(97, 'The raiders come ashore'); await foesWarm(); }
  beginChapter();
  try {
    tick(1 / 60);
    world.forest.cull(camera);
    post.pipeline.render();
  } catch (e) {
    console.warn('[eraclash3d] direct-play first-frame render failed', e);
  } finally {
    prologue.reveal();
  }
}

/** The chapter's first beat, after the Read Prologue (and the 3D Opening). The naval mission takes over from here. */
/** The early-build mark: a small corner label for as long as the game is played (?nobuildmark hides it, for capture). */
function showBuildMark() {
  if (params.has('nobuildmark') || document.getElementById('buildMark')) return;
  const m = document.createElement('div');
  m.id = 'buildMark';
  m.textContent = EARLY_BUILD.mark;
  m.style.cssText = 'position:fixed;left:12px;bottom:10px;z-index:50;pointer-events:none;font:500 12px/1.2 system-ui,sans-serif;color:#f6ecd8;opacity:.6;background:#0008;padding:4px 8px;border-radius:4px;letter-spacing:.03em';
  document.body.appendChild(m);
}
let worldBundles: WorldBundles | null = null;
/** ?pjworld (off by default): the still scenery drawn by Plajah's own world renderer, inside three's picture (playkit/render/plajahScenery.ts). */
let plajah: PlajahScenery | null = null;
const plajahAir = new Float32Array(12);
async function startPlajah() {
  const [{ createPlajahScenery }, { hazeWgsl }] = await Promise.all([import('../../../playkit/render/plajahScenery'), import('./core/plajahHaze')]);
  lookCtl?.air?.(plajahAir);
  plajah = createPlajahScenery({ renderer, scene, sun, hemi, ambient: amb, anisotropy: Number(params.get('pjaniso')) || (integrated ? 4 : 8), air: lookCtl?.air ? { wgsl: hazeWgsl(SEA_MIST), numbers: plajahAir } : undefined });
  plajah.take(world.group);
}
function beginChapter() {
  showBuildMark();
  void music.go('explore').then(() => music.warm());
  mode = 'play';
  performance.mark('era:play');
  bootTracer?.markInteractive();
  card(chapter.title, `${chapter.place} · ${dayLabel()}`);
  if (CH === 0 && !continuing && !params.has('nosea')) naval.begin();
  else { window.setTimeout(() => { say('n-beach'); say('h-beach'); }, 3400); startSection(0); }
  play.emit('level_start', { level: `ch${CH}` });
  window.setTimeout(() => play.coach.start(), 2600);   // first-timers, after the chapter card
  // ?pkbundles: the still world (buildings, walls, castle) drawn from WebGPU render bundles (core/bundles.ts), once the first
  // shaders of play are built
  if (params.has('pkbundles') && !worldBundles) window.setTimeout(() => { worldBundles = bundleWorld(renderer, world.group); console.info('[pkbundles]', worldBundles); }, 4000);
  if (params.has('pjworld') && !plajah) window.setTimeout(() => { startPlajah().catch((e) => console.warn('[pjworld] the scenery stays with three', e)); }, 4000);
  try { (renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* the pane refuses it; drag-to-look still works */ }
}
// The GPU can drop the device (driver reset, an integrated chip out of shared memory: seen 12-10 in Chrome); the canvas
// then stays black while the game runs on. Save the day and reload once; a second loss within a minute asks instead
// of looping.
renderer.onDeviceLost = (info: unknown) => {
  console.warn('[eraclash3d] GPU device lost', info);
  if ((info as { reason?: string } | undefined)?.reason === 'destroyed') return;   // our own dispose, not a crash
  try { saveDay(climate.state); } catch { /* the day just isn't saved */ }
  const last = Number(sessionStorage.getItem('ec3d.deviceLost') || 0);
  if (Date.now() - last > 60_000) {
    sessionStorage.setItem('ec3d.deviceLost', String(Date.now()));
    card('Graphics reset', 'Reloading — your day is saved');
    setTimeout(() => location.reload(), 1500);
  } else card('Graphics stopped', 'Close other games or tabs, then reload the page');
};
document.getElementById('pSave')?.addEventListener('click', () => { saveDay(climate.state); const b = document.getElementById('pSave')!; b.textContent = 'Saved — ' + dayLabel(); setTimeout(() => { b.textContent = 'Save progress'; }, 2200); });
$('loading').classList.add('done');

// ── Waves: the chapter's foes, split across the shore, the village and the hilltop ─────────────────────
const waves: Foe[][] = [[], [], []];
const rest = chapter.foes.filter((f) => !f.boss), bosses = chapter.foes.filter((f) => f.boss);
rest.forEach((f, i) => waves[Math.min(2, Math.floor(i * 3 / Math.max(1, rest.length)))].push(f));
bosses.forEach((f) => waves[2].push(f));
let section = 0;
const enemies: Mob[] = [];
const names = new Map<Mob, string>();
/** Each section's crew: the tale's named foes, plus enough of their raiders for three fighters to take on. */
const CREW = [9, 11, 12];
let pending: Foe[] = [], spawnT = 0;
function startSection(i: number) {
  section = i;
  play.emit('section_start', { section: i });
  const s = world.sections[i];
  const crew: Foe[] = [];
  for (let k = 0; k < CREW[i] - waves[i].length; k++) crew.push({ c: 'viking', n: k % 3 === 2 ? 'Wakō Oarsman' : 'Wakō Raider', hp: 0.5, dm: 0.7 });
  pending = [...crew.slice(0, 3), ...waves[i].filter((f) => !f.boss), ...crew.slice(3), ...waves[i].filter((f) => f.boss)];
  // the village is the chieftain's: he comes last, after his crew
  if (i === 1) pending.push({ c: 'chieftain', n: 'Wakō Chieftain', hp: 1.1, dm: 1 });
  spawnT = 0;
  sfx('taikoWave', 1);
  // the village: two captors stand over each group of villagers
  if (i === 1) {
    world.village.huddles.forEach((h) => { for (const sx of [-1, 1]) spawnFoe({ c: 'viking', n: 'Wakō Captor', hp: 0.55, dm: 0.7 }, h.clone().add(new THREE.Vector3(sx * 1.6, 0, 1.4)), 1.3); });
    villagers.group.visible = true;   // the captives: the raid has reached the town
    // looters sacking every district (they hold their ground until you come near)
    const pz = { x: roadX(OTSU.plaza.z), z: OTSU.plaza.z };
    const LOOT: [number, number][] = [[pz.x + 6, pz.z + 5], [pz.x - 7, pz.z - 4], [roadX(20) + 11.7, 20], [-80, -12], [-110, 12], [-90, 33.5], [-64, CANAL.z + CANAL.half + 4.6], [roadX(26) - 3, 26]];
    LOOT.forEach(([x, z], k) => { for (let j = 0; j < 2; j++) spawnFoe({ c: 'viking', n: k % 3 === 0 ? 'Wakō Looter' : 'Wakō Raider', hp: 0.5, dm: 0.7 }, new THREE.Vector3(x + (j ? 1.4 : -1.4), 0, z + (j ? 0.8 : -0.6)), 1.15); });
  }
  $('hudWave').textContent = `${s.name.toUpperCase()} · WAVE ${i + 1} / 3`;
}
function spawnFoe(f: Foe, fixed?: THREE.Vector3, aggro = 4) {
  const s = world.sections[section];
  const base = s.spawn[(Math.random() * s.spawn.length) | 0];
  const at = fixed ? fixed.clone() : base.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6));
  at.y = world.heightAt(at.x, at.z);
  const m = new Mob(FOE_KIND(f.c), 'enemy', at, 'ch', Math.PI, CAST_RIG ? NAMED[f.n] : undefined);
  m.hp = m.maxHp = Math.round(m.maxHp * f.hp * 1.4);
  m.power = f.dm;
  m.aggroMul = aggro;
  names.set(m, f.n);
  if (f.boss) bossMobs.add(m);
  scene.add(m.object);
  enemies.push(m);
  return m;
}
function updateWaves(dt: number) {
  if (mode !== 'play' || !pending.length) return;
  spawnT -= dt;
  const alive = enemies.filter((m) => m.alive).length;
  if (spawnT <= 0 && alive < 5) { spawnFoe(pending.shift()!); spawnT = 0.8; }
}
function card(title: string, sub: string) {
  $('cardT').textContent = title; $('cardS').textContent = sub.toUpperCase();
  const c = $('card'); c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
}

// ── Haru's fighting: Era Clash's strings on the authored moves ─────────────────────────────────────────
const hero = { hp: 140, maxHp: 140, meter: 0, block: false, hurt: 0, inv: 0, combo: 0, comboT: 0, alive: true };
const STRINGS: Record<'punch' | 'kick' | 'blade', { move: CombatMove; dmg: number; reach: number; arc: number; speed: number }[]> = {
  punch: [{ move: 'jab', dmg: 9, reach: 2.0, arc: 0.85, speed: 1.25 }, { move: 'hook', dmg: 11, reach: 2.1, arc: 1.0, speed: 1.2 }, { move: 'jab', dmg: 9, reach: 2.0, arc: 0.85, speed: 1.3 }, { move: 'hook', dmg: 15, reach: 2.2, arc: 1.1, speed: 1.1 }],
  kick:  [{ move: 'frontKick', dmg: 12, reach: 2.4, arc: 0.8, speed: 1.15 }, { move: 'roundhouse', dmg: 15, reach: 2.5, arc: 1.3, speed: 1.1 }, { move: 'spinKick', dmg: 20, reach: 2.7, arc: 2.6, speed: 1.0 }],
  blade: [{ move: 'cleave', dmg: 22, reach: 3.0, arc: 1.2, speed: 1.15 }, { move: 'sweep', dmg: 19, reach: 3.2, arc: 2.2, speed: 1.1 }, { move: 'combo', dmg: 30, reach: 3.1, arc: 1.4, speed: 1.05 }],
};
type Kind = keyof typeof STRINGS;
/** Stances on 1 / 2 / 3 (Ravencrest's keys): jodan hits hardest and breaks guards, chudan is the fastest and
 *  forgiving on the block, gedan kicks sweep wide and drive men off their feet. */
type Stance = 'HIGH' | 'MID' | 'LOW';
const STANCE: Record<Stance, { name: string; dmg: number; tempo: number; guard: number; knock: number; arc: number; perfect: number; col: string }> = {
  HIGH: { name: 'JŌDAN · HIGH', dmg: 1.25, tempo: 0.94, guard: 0.45, knock: 1.1, arc: 1, perfect: 280, col: '#ff9d6a' },
  MID:  { name: 'CHŪDAN · MID', dmg: 1, tempo: 1.1, guard: 1, knock: 1, arc: 1, perfect: 420, col: '#f0c46a' },
  LOW:  { name: 'GEDAN · LOW', dmg: 0.95, tempo: 1, guard: 0.85, knock: 1.7, arc: 1.4, perfect: 300, col: '#9fd8ff' },
};
let stance: Stance = 'MID';
function setStance(st: Stance) {
  if (stance === st) return;
  stance = st;
  haru?.guard(st);
  $('stance').textContent = STANCE[st].name; ($('stance') as HTMLElement).style.color = STANCE[st].col;
  if (mode === 'play') { floatText(player.object.position, STANCE[st].name, STANCE[st].col); sfx('swing', 0.4); }
}
/** Seconds from the press to the blow landing (the captured wind-up is squeezed into this), and the follow-through rate. */
// 12-10: the katana's wind-up was squeezed to 0.12 s (3× the capture) and its follow-through ran at 1.45×, so the cut
// read as a twitch; a readable coil (0.17 s) and a full follow-through, while punches stay quick
const TO_HIT: Record<Kind, number> = { punch: 0.1, kick: 0.15, blade: 0.17 };
const POST: Record<Kind, number> = { punch: 1.45, kick: 1.3, blade: 1.1 };
let chainStep = 0, chainT = 0, heat = 0, curHitT = 0, counterT = 0, heroSpeed = 0, lastKind: Kind = 'punch';
/** A tap that lands mid-blow waits here and fires the moment this blow connects (the chain opens at contact). */
let buffered: { kind: Kind; t: number } | null = null;
let pendingHit: { at: number; t: number; dmg: number; reach: number; arc: number; super?: boolean; knock: number; finisher: boolean; guard: number } | null = null;
/** Knockback per blow (m/s): the string's closers and kicks drive a raider back, a spin kick sends him flying. */
const KNOCK: Record<Kind, number[]> = { punch: [0, 0, 0, 4.5], kick: [2.5, 4, 8], blade: [0, 3, 6.5] };
/** The raider the current combo is locked onto (Ravencrest's lock). */
let lock: Mob | null = null;
/** Roll: i-frames while Haru tumbles through; a blow that would have landed during it is an evade. */
const ROLL_TIME = 0.42;
let rollT = -1, rollCd = 0, evadeCd = 0, blockAt = 0;
const bossMobs = new Set<Mob>();
const stuck = new Map<Mob, { at: THREE.Vector3; t: number; detour: number }>();
let slowmo = 0, hitstop = 0, flashT = 0;
/** Haru reeling (parried, or a heavy blow through): no strikes until it passes (a roll still gets out). */
let heroStun = 0;
/** Hit-stop that scales with the blow: a jab barely catches, a heavy cut or a closer bites. */
const stopFor = (dmg: number, kind: Kind, finisher: boolean) => Math.min(0.11, 0.028 + dmg * 0.0017 + (kind === 'blade' ? 0.014 : kind === 'kick' ? 0.008 : 0) + (finisher ? 0.035 : 0));
// ── Kill-cam: a finishing blow, a super or the wave's last foe — time slows, the camera swings round the two
//    fighters, the bars close in and the colour drains (core/post.ts fightLook). ?nokillcam turns it off.
const KILLCAM = 1.15;
let killCamT = 0, killSide = 1, killVictim: Mob | null = null, killDur = KILLCAM, killEl = 0, killFollow: Mob | null = null;
const killAt = new THREE.Vector3(), _kc = new THREE.Vector3(), _km = new THREE.Vector3();
function killCam(v: Mob, dur = KILLCAM) {
  if (params.has('nokillcam') || killCamT > 0) return;
  killCamT = dur; killDur = dur; killEl = 0; killFollow = v; killAt.copy(v.object.position);
  killSide = Math.random() < 0.5 ? -1 : 1;
  slowmo = Math.max(slowmo, 0.95);
  document.getElementById('bars')?.classList.add('on');
}
/** After the player camera is placed: swing round the kill, then hand the camera back. */
function killCamFrame(raw: number) {
  if (killCamT <= 0) { fightLook.drama.value = Math.max(0, fightLook.drama.value - raw * 3); return; }
  killCamT -= raw; killEl += raw;
  if (killFollow) killAt.lerp(killFollow.object.position, Math.min(1, raw * 6));   // the victim staggers; the shot keeps him
  const k = Math.min(1, killEl / killDur);                               // 0 → 1 over the shot
  const env = Math.min(1, k * 6) * Math.min(1, Math.max(0, killCamT) * 5);   // ease in, ease out
  fightLook.drama.value = env;
  const hp = player.object.position;
  _km.copy(hp).add(killAt).multiplyScalar(0.5); _km.y += 1.15;
  const ax = killAt.x - hp.x, az = killAt.z - hp.z, l = Math.hypot(ax, az) || 1;
  // side-on to the line between them, sweeping a little as the blow lands
  // a short kill-cam sweeps a little; a finishing combo's long shot orbits slowly round the two of them
  const sweep = killDur > KILLCAM * 1.5 ? Math.min(1.7, killEl * 0.34) : 0.5 * k;
  const a = Math.atan2(ax / l, az / l) + killSide * (Math.PI / 2 - 0.55 + sweep);
  const r = 3.4 + l * 0.5;
  _kc.set(_km.x + Math.sin(a) * r, _km.y + 0.25 - 0.2 * k, _km.z + Math.cos(a) * r);
  camera.position.lerp(_kc, env);
  const look = camera.position.clone().lerp(_km, 1);
  const q0 = camera.quaternion.clone();
  camera.lookAt(look);
  camera.quaternion.copy(q0.slerp(camera.quaternion, env));
  camera.fov -= 9 * env; camera.updateProjectionMatrix();   // the player camera sets its own fov every frame
  if (killCamT <= 0) { document.getElementById('bars')?.classList.remove('on'); killFollow = null; }
}
// ── Finishing combos: a blow that would end a raider (a string's closer, a counter, the wave's last man, or deep in a
//    chain) instead opens a three-move combo under the kill-cam, time slowed so every move reads: a kick that
//    staggers, a cut, and the finishing stroke. Haru can't be touched while it plays. ?nokillcam turns it off. ──
type FinStep = [Kind, number];
const FIN: Record<Kind, FinStep[][]> = {
  blade: [[['kick', 1], ['blade', 1], ['blade', 2]], [['blade', 0], ['kick', 2], ['blade', 2]]],
  punch: [[['punch', 3], ['kick', 2], ['blade', 2]], [['punch', 1], ['blade', 1], ['kick', 2]]],
  kick: [[['kick', 2], ['punch', 3], ['blade', 2]], [['kick', 0], ['blade', 0], ['blade', 2]]],
};
let fin: { v: Mob; steps: FinStep[]; i: number; t: number; hitAt: number; hit: boolean; end: number } | null = null;
let finCd = 0;
function startFinisher(v: Mob, kind: Kind) {
  const opts = FIN[kind];
  fin = { v, steps: opts[(Math.random() * opts.length) | 0], i: -1, t: 0, hitAt: 0, hit: true, end: 0 };
  finCd = 7; pendingHit = null; buffered = null; chainT = 0;
  hero.inv = 99;
  killCam(v, 9);   // cut short when the combo ends
  floatText(player.object.position, 'FINISHER', '#ffe8b8');
}
function finisherTick(dt: number) {
  if (!fin || !haru) return;
  const f = fin, v = f.v, p = player.object.position;
  f.t += dt;
  if (!f.hit && f.t >= f.hitAt) {
    f.hit = true;
    const last = f.i === f.steps.length - 1, kind = f.steps[f.i][0];
    const to = v.object.position.clone().sub(p).setY(0).normalize();
    spark(v.object.position, 0xffd27a);
    sfx(kind === 'blade' ? 'slash' : 'hitHard', 1);
    hero.combo += 1; hero.comboT = 1.4;
    if (last) {
      v.hp = Math.min(v.hp, 1);
      if (v.damage(999, p)) { play.emit('enemy_ko', { by: 'finisher' }); sfx('bodyfall', 1); hero.meter = Math.min(100, hero.meter + 18); }
      spark(v.object.position, 0xfff0c0);
      hitstop = Math.max(hitstop, 0.16); player.shake = Math.max(player.shake, 0.4); flashT = 0.12;
      fightLook.impact.value = 1; pad.rumble(0.8, 260);
      spirit.gain(0.2);
    } else {
      v.hp = Math.max(v.hp, 3); v.damage(1, p); v.hp = Math.max(v.hp, 2);
      v.vel.addScaledVector(to, 1.6); v.stagger(0.6, p);
      hitstop = Math.max(hitstop, 0.07); player.shake = Math.max(player.shake, 0.16);
      fightLook.impact.value = Math.max(fightLook.impact.value, 0.6); pad.rumble(0.4, 90);
      spirit.gain(0.06);
    }
  }
  if (f.t < f.end) return;
  f.i++;
  if (f.i >= f.steps.length || !v.alive) { fin = null; hero.inv = 0.4; killCamT = Math.min(killCamT, 0.5); return; }
  const [kind, idx] = f.steps[f.i], last = f.i === f.steps.length - 1;
  const to = v.object.position.clone().sub(p).setY(0), d = to.length();
  if (d > 0.01) player.faceYaw(Math.atan2(to.x, to.z), 1);
  if (d > 1.9) player.impulse(to.clone().normalize(), Math.min(18, (d - 1.5) / 0.12), 0.12, false);
  const key = `${kind}_${idx}`, cap = mocapMoves.get(key), toHit = TO_HIT[kind] * 1.15;
  const s = STRINGS[kind][idx % STRINGS[kind].length];
  const dur = cap ? haru.act(key, POST[kind], { hit: cap.hitAt, toHit }) : haru.act(s.move, s.speed * 1.3);
  lastKind = kind;
  f.t = 0; f.hit = false; f.hitAt = cap ? toHit : dur * 0.3;
  f.end = last ? dur + 0.25 : Math.max(f.hitAt + 0.14, dur * 0.62);
  sfx(kind === 'blade' ? 'swingHeavy' : 'swing', 0.85);
}
/** Spirit burst: the gathered spirit let go as a ring of force that throws every raider near Haru back. */
function spiritBurst(auto = false) {
  if (!haru || mode !== 'play' || !hero.alive || fin) return;
  if (!spirit.awakened) { if (!auto) card('The spirit sleeps', 'Drink at Michael’s spring to wake it'); return; }
  if (!spirit.full) { if (!auto) floatText(player.object.position, 'The spirit is still gathering', '#bfe0ff'); return; }
  spirit.energy = 0;
  const p = player.object.position;
  spirit.burst(p);
  let n = 0;
  for (const m of enemies) {
    if (!m.alive) continue;
    const to = m.object.position.clone().sub(p).setY(0), d = to.length();
    if (d > 7) continue;
    to.normalize();
    const killed = m.damage(14 * shrine.damageMul * (1 - d / 10), p);
    if (!killed && !bossMobs.has(m)) m.knockdown(to, 9 + 7 * (1 - d / 9));   // off his feet, skidding 3–5 m (a fallen man bleeds speed at ~3/s)
    else if (!killed) m.stagger(0.6, p);
    spark(m.object.position, 0xcfe6ff); n++;
    if (killed) { play.emit('enemy_ko', { by: 'spirit' }); hero.meter = Math.min(100, hero.meter + 12); }
  }
  hitstop = Math.max(hitstop, 0.12); slowmo = Math.max(slowmo, 0.45); player.shake = Math.max(player.shake, 0.5); flashT = 0.22;
  fightLook.impact.value = 1; pad.rumble(1, 420, 0.8); hero.inv = Math.max(hero.inv, 0.6);
  sfx('super', 1); floatText(p, 'SPIRIT BURST', '#e8f2ff'); play.emit('spirit_burst', { hit: n });
}
/** The chain opens once the blow has visibly landed (a beat of follow-through, never a twitch). */
const CHAIN_AFTER: Record<Kind, number> = { punch: 0.07, kick: 0.11, blade: 0.1 };
const canChain = () => { const a = haru?.acting; return !a || a.t >= curHitT + CHAIN_AFTER[lastKind]; };
function strike(kind: Kind) {
  if (!haru || mode !== 'play' || !hero.alive || fin || naval.busy || player.swimming || rafts.riding >= 0) return;
  if (held) { throwHeld(); return; }
  // mid-roll or mid-blow: hold the press and fire it the instant it can go (roll-out strikes, seamless strings)
  if ((rollT >= 0 && rollT < ROLL_TIME * 0.55) || !canChain() || heroStun > 0) { buffered = { kind, t: 0.45 }; return; }
  buffered = null;
  const chaining = chainT > 0;
  // one string across all three buttons: mixing punch, kick and blade keeps the flow and walks every string
  chainStep = chaining ? chainStep + 1 : 0;
  heat = chaining ? Math.min(6, heat + 1) : 0;
  lastKind = kind;
  const str = STRINGS[kind], idx = chainStep % str.length, s = str[idx], st = STANCE[stance];
  const tempo = st.tempo * (1 + heat * 0.05);
  // Lock (Ravencrest): keep him while he lives and stays near, unless you steer toward someone else.
  const p = player.object.position, input = player.inputDir();
  const dash = heroSpeed > 3.6 && !chaining;
  const toLock = lock ? lock.object.position.clone().sub(p).setY(0) : null;
  if (!lock || !lock.alive || !toLock || toLock.length() > 6 || (input.lengthSq() > 0 && toLock.lengthSq() > 0.01 && toLock.angleTo(input) > 1.0)) lock = pickTarget(dash ? 7 : 5);
  const toHit = TO_HIT[kind] / tempo;
  if (lock) {
    const to = lock.object.position.clone().sub(p).setY(0), d = to.length();
    // turn onto him: a pivot of up to ~45° at once, the rest tracked over the wind-up (tick) — no 180° whip in a frame
    const want = Math.atan2(to.x, to.z), off = Math.abs(Math.atan2(Math.sin(want - player.yaw), Math.cos(want - player.yaw)));
    player.faceYaw(want, Math.min(1, 0.8 / Math.max(0.01, off)));
    // root motion: one stepping lunge over the wind-up that ends at striking distance (at most a long stride; a rush
    // carries further), so the feet travel with the body instead of the body gliding 6 m on planted feet
    // (a step, not a blink: at most ~9 m/s on average, so a long step runs on a beat past the contact)
    const gap = Math.min(d - s.reach * 0.62, dash ? 3.2 : 1.7);
    if (gap > 0.05) player.lunge(to.normalize(), gap, Math.max(0.1, toHit, gap / 9));
  } else player.lunge(new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw)), 0.35, Math.max(0.1, toHit));
  const key = `${kind}_${idx}`, cap = mocapMoves.get(key);
  const dur = cap ? haru.act(key, POST[kind] * tempo, { hit: cap.hitAt, toHit }) : haru.act(s.move, s.speed * 1.5 * tempo);
  curHitT = cap ? toHit : dur * 0.3;
  chainT = dur + 0.3;
  const counter = counterT > 0;
  if (counter) { counterT = 0; slowmo = Math.max(slowmo, 0.3); floatText(p, 'COUNTER', '#ffe08a'); }
  if (dash) floatText(p, kind === 'kick' ? 'FLYING KICK' : kind === 'blade' ? 'DRAWING CUT' : 'RUSHING STRIKE', '#fff3d6');
  const last = idx === str.length - 1;
  pendingHit = {
    at: curHitT, t: 0,
    dmg: s.dmg * st.dmg * (counter ? 2 : 1) * (dash ? 1.25 : 1) * (1 + heat * 0.03),
    reach: s.reach + 0.3 + (dash ? 0.6 : 0), arc: (s.arc + 0.3) * (kind === 'kick' ? st.arc : 1),
    knock: (KNOCK[kind][idx] ?? 0) * (kind === 'kick' ? st.knock : 1) + (dash ? 5 : 0) + (counter ? 3 : 0),
    finisher: last || counter || dash, guard: st.guard,
  };
  sfx(kind === 'blade' ? 'swingHeavy' : 'swing', 0.75, [1.05 + heat * 0.03, 1.2 + heat * 0.03]);
}
// ── Grab and throw (pots, jars, crates): lift it over your head, then throw it at the raider you're locked on ──
let held: Body | null = null, throwT = -1;
/** The Action button (G / RB): whatever the hint shows: core/interact.ts ranks what's in reach. */
function grabOrThrow() {
  if (!haru || mode !== 'play' || !hero.alive || throwT >= 0 || naval.busy) return;
  if (held) { throwHeld(); return; }
  scanActions();
  if (actions.press()) hintPulse();
}
function liftProp(b: Body) {
  props.grab(b); held = b;
  player.object.attach(b.mesh);
  b.mesh.position.set(0, 1.9, 0.1); b.mesh.quaternion.identity();
  sfx('swing', 0.35, [0.8, 0.9]);
}
function throwHeld() {
  if (!haru || !held || throwT >= 0) return;
  if (!lock || !lock.alive || lock.object.position.distanceTo(player.object.position) > 16) lock = pickTarget(16);
  if (lock) { const to = lock.object.position.clone().sub(player.object.position).setY(0); player.faceYaw(Math.atan2(to.x, to.z), 1); }
  const dur = haru.act('throw', 1.6);
  throwT = dur * 0.42;
  sfx('swingHeavy', 0.7);
}
function releaseHeld() {
  if (!held) return;
  const b = held; held = null;
  const from = b.mesh.getWorldPosition(new THREE.Vector3());
  const fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  let vel = fwd.clone().multiplyScalar(15).add(new THREE.Vector3(0, 3, 0));
  if (lock?.alive) {
    const aim = lock.object.position.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(from);
    const flat = Math.hypot(aim.x, aim.z), sp = 17, t = Math.max(0.12, flat / sp);
    vel = new THREE.Vector3(aim.x / t, Math.min(9, (aim.y + 0.5 * 20 * t * t) / t), aim.z / t);
  }
  props.throw(b, from, vel);
}
props.onHit = (b, t, speed, dmg) => {
  const m = t.ref as Mob;
  const killed = m.damage(dmg, b.mesh.position);
  if (!killed && !bossMobs.has(m)) m.vel.add(new THREE.Vector3(b.vel.x, 0, b.vel.z).multiplyScalar(0.35));
  spark(m.object.position, 0xffd27a);
  sfx('hitHard', 0.9);
  hitstop = Math.max(hitstop, 0.05); player.shake = Math.max(player.shake, 0.15);
  hero.meter = Math.min(100, hero.meter + (killed ? 18 : 8));
  if (killed) sfx('bodyfall', 0.9);
  void speed;
};
props.onBreak = (_b, how) => sfx(how, 0.9);
props.onThud = (_p, speed) => sfx('thud', Math.min(1, speed / 9));
// villagers: freed when their captors are down and Haru reaches them
villagers.onFreed = () => {
  hero.hp = Math.min(hero.maxHp, hero.hp + 8); hero.meter = Math.min(100, hero.meter + 15);
  floatText(player.object.position, `Villager freed  ${villagers.saved}/${villagers.total}`, '#a8e6a1');
  say('h-freed', 0);
};
function superMove() {
  if (mode === 'play' && hero.meter < 100) play.emit('super_empty');
  if (!haru || mode !== 'play' || hero.meter < 100 || fin || naval.busy || player.swimming || rafts.riding >= 0) return;
  hero.meter = 0;
  play.emit('super'); play.emit('super_used');
  const dur = haru.act('kata', 1.1);
  pendingHit = { at: dur * 0.55, t: 0, dmg: 60, reach: 5.5, arc: Math.PI * 2, super: true, knock: 9, finisher: true, guard: 0 };
  slowmo = 1.2; card('Falling Petal Iaido', 'Super'); say('h-super', 0);
  sfx('super', 0.9);
}
/** Best raider to hit: close, and toward where the player steers (or the camera looks). */
function pickTarget(range: number) {
  const p = player.object.position;
  const input = player.inputDir();
  const want = input.lengthSq() ? input : new THREE.Vector3(-Math.sin(player.camYaw), 0, -Math.cos(player.camYaw));
  let best: Mob | null = null, bs = Infinity;
  for (const m of enemies) {
    if (!m.alive || !m.ready) continue;
    const to = m.object.position.clone().sub(p);
    if (Math.abs(to.y) > 2.5) continue;
    to.setY(0);
    const d = to.length();
    if (d > range) continue;
    // fair: what's in front of you (where you steer, or the camera looks), never a man well behind unless he's on
    // top of you; the current lock is sticky, a blow already coming at you comes first, a man on the ground last
    const ang = to.normalize().angleTo(want);
    if (ang > 2.0 && d > 1.6) continue;
    let score = d + ang * 2.2;
    if (m === lock) score -= 1.2;
    if (m.state === 'attack' && !m.winding) score -= 0.8;
    if (m.state === 'down') score += 1.5;
    if (score < bs) { bs = score; best = m; }
  }
  return best;
}
/** Combat roll (Ravencrest): a dash with i-frames while Haru tumbles through it; cancels a blow at any point. */
function roll() {
  if (!haru || mode !== 'play' || !hero.alive || rollCd > 0 || fin || naval.busy || player.swimming || rafts.riding >= 0) return;
  if (haru.acting) { haru.cancel(); pendingHit = null; buffered = null; }
  rollT = 0;
  const dir = player.inputDir();
  player.impulse(dir.lengthSq() ? dir : new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw)), 8.5, ROLL_TIME * 0.85, !!dir.lengthSq());
  hero.inv = ROLL_TIME; rollCd = 0.55;
  sfx('dash', 0.6);
}
/** Haru's blow turned on a set guard: the blade rings off, Haru reels back open, and the raider answers at once. */
function parried(m: Mob) {
  const p = player.object.position, back = p.clone().sub(m.object.position).setY(0).normalize();
  haru?.cancel(); pendingHit = null; buffered = null; chainT = 0; heat = 0;
  heroStun = 0.5;
  player.impulse(back, 4.2, 0.16, false); player.shake = Math.max(player.shake, 0.3);
  haru?.hurt?.(m.object.position, 0.7);
  hitstop = Math.max(hitstop, 0.11); slowmo = Math.max(slowmo, 0.22);
  sfx('parry', 1, [1.1, 1.2]); spark(p.clone().addScaledVector(back, -0.6), 0xfff0c0);
  floatText(p, 'PARRIED — roll!', '#ff9d8a'); pad.rumble(0.6, 140);
  m.guardHits = 0; m.riposte();
  play.emit('parried');
}
function resolveHeroHit(h: NonNullable<typeof pendingHit>) {
  const p = player.object.position, fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  let landed = 0;
  for (const m of enemies) {
    if (!m.alive) continue;
    const to = m.object.position.clone().sub(p).setY(0); const d = to.length();
    const locked = m === lock && d < h.reach + 0.8;
    if (!locked && (d > h.reach || (d > 0.6 && Math.acos(THREE.MathUtils.clamp(to.clone().normalize().dot(fwd), -1, 1)) > h.arc / 2 + 0.15))) continue;
    to.normalize();
    // Guard (the raised-weapon pose, shown on his label): a jōdan cut, a driving kick, a rush, a counter or a string's
    // closer breaks it, and so does the third blow on it; anything else is blocked for a chip, and a hand blow into a
    // guard that's set can be parried — Haru's blow turned, Haru reeling, the raider answering at once.
    let broke = false;
    if (!h.super && m.blocking) {
      if (h.guard <= 0.5 || h.knock >= 4 || h.finisher || m.guardHits >= 2) {
        broke = true; m.stagger(0.85, p);
        sfx('parry', 1, [0.8, 0.9]); spark(m.object.position, 0xfff0c0); floatText(m.object.position, 'GUARD BROKEN', '#ffd27a');
        hitstop = Math.max(hitstop, 0.09); player.shake = Math.max(player.shake, 0.2);
      } else if (m.parryReady && lastKind !== 'kick' && Math.random() < (m.spec.fight?.parry ?? 0)) {
        parried(m); return;
      } else {
        m.blockHit(p);
        m.hp = Math.max(1, m.hp - h.dmg * 0.12);   // the chip through the guard
        sfx('block', 0.9); spark(m.object.position, 0xdfe6ff);
        player.impulse(fwd.clone().negate(), 2.6, 0.1, false); hitstop = Math.max(hitstop, 0.045);
        if (m.guardHits === 1) floatText(m.object.position, 'Blocked — break it: Jōdan or a kick', '#c8d6ff');
        continue;
      }
    }
    // a quick man slips an ordinary blow (a visible hop) when rested and not already committed
    const g = m.spec.guard;
    if (!broke && !h.finisher && g && m.guarding && !m.blocking && Math.random() < g.evade * 0.6 * h.guard) { m.dodge(p); continue; }
    // caught winding up: the blow beats his to it, and his is gone
    const interrupted = m.winding && !bossMobs.has(m);
    const dmgNow = h.dmg * (1 + hero.combo * 0.04) * (h.finisher ? 1.3 : 1) * (broke ? 1.2 : 1) * shrine.damageMul;
    if (!fin && !h.super && finCd <= 0 && killCamT <= 0 && haru && !params.has('nokillcam') && !bossMobs.has(m) && m.hp - dmgNow <= 0
      && (h.finisher || heat >= 2 || !enemies.some((e) => e !== m && e.alive && e.team === 'enemy'))) {
      m.hp = Math.max(m.hp, 4); m.damage(1, p);
      landed++; spark(m.object.position, 0xffd27a); sfx(lastKind === 'blade' ? 'slash' : 'hitHard', 0.9);
      startFinisher(m, lastKind);
      continue;
    }
    const killed = m.damage(dmgNow, p);
    // the hit shows: a driving blow throws a man off his feet, a lesser one staggers him back, a closer rocks him
    if (!killed && !broke) {
      if (bossMobs.has(m)) { if (h.knock >= 6 || h.super) m.stagger(0.4, p); }
      else if (h.knock >= 6 || (h.super && h.knock)) m.knockdown(to, Math.min(14, h.knock * 0.95));
      else if (h.knock > 0) { m.vel.addScaledVector(to, h.knock); m.stagger(0.3 + h.knock * 0.06, p); }
      else if (interrupted || h.finisher) m.stagger(interrupted ? 0.55 : 0.4, p);
      if (interrupted) floatText(m.object.position, 'INTERRUPTED', '#ffe08a');
    }
    landed++;
    spark(m.object.position, 0xffd27a);
    sfx(lastKind === 'blade' ? 'slash' : h.dmg >= 15 ? 'hitHard' : 'hit', 0.9);
    if (killed){ play.emit('enemy_ko', { by: h.super ? 'super' : 'strike' }); sfx('bodyfall', 0.9); hero.meter = Math.min(100, hero.meter + 18);
      // a finisher, a super, or the last of them: the kill-cam takes the blow
      if (h.finisher || h.super || !enemies.some((e) => e.alive && e.team === 'enemy')) killVictim = m; }
  }
  // the same blow meets the furniture: a kick launches tables, crates and barrels; a punch or a cut breaks pottery
  const pn = props.strike(p, fwd, h.reach, h.arc, h.super ? 16 : lastKind === 'kick' ? 11 + h.knock : 5, !h.super && lastKind !== 'kick');
  if (pn && !landed) { hitstop = Math.max(hitstop, 0.025); player.shake = Math.max(player.shake, 0.08); }
  if (landed){
    const comboWas = hero.comboT > 0 ? hero.combo : 0;
    hero.combo = hero.comboT > 0 ? hero.combo + landed : landed; hero.comboT = 1.4;
    if (comboWas < 3 && hero.combo >= 3) play.emit('combo3');
    if (comboWas < 5 && hero.combo >= 5) play.emit('combo', { hits: hero.combo });
    hero.meter = Math.min(100, hero.meter + 7 * landed);
    hitstop = Math.max(hitstop, h.super ? 0.16 : stopFor(h.dmg, lastKind, h.finisher));
    player.kick = Math.min(1.5, player.kick + (h.finisher ? 1 : 0.6));
    player.shake = Math.max(player.shake, h.super ? 0.5 : h.finisher ? 0.22 : 0.1);
    if (h.super) flashT = 0.25;
    pad.rumble(h.super ? 0.9 : h.finisher ? 0.55 : 0.22, h.super ? 380 : h.finisher ? 160 : 70);
    fightLook.impact.value = Math.max(fightLook.impact.value, h.super ? 1 : h.finisher ? 0.6 : 0.28);
    // the spirit gathers with every blow of a chain (once woken); full, a string's closer lets it go
    if (spirit.awakened && !fin) {
      const filled = spirit.gain(0.045 * landed + heat * 0.012 + (h.finisher ? 0.06 : 0));
      if (filled) { floatText(p, 'Spirit gathered · R / LB', '#e8f2ff'); sfx('relic', 0.7); }
      else if (spirit.full && h.finisher && !h.super) spiritBurst(true);
    }
  }
  if (killVictim) { killCam(killVictim); killVictim = null; }
}
// enemies and allies swing: whoever they're facing within reach takes it
const strikeLog: { team: string; d: number; dot: number }[] = [];
function onMobStrike(m: Mob) {
  const reach = m.spec.reach + 0.35, p = m.object.position;
  const fwd = new THREE.Vector3(Math.sin(m.yaw), 0, Math.cos(m.yaw));
  const facing = (q: THREE.Vector3) => { const to = q.clone().sub(p).setY(0); const d = to.length(), dot = to.normalize().dot(fwd); if (strikeLog.length < 200) strikeLog.push({ team: m.team, d: +d.toFixed(2), dot: +dot.toFixed(2) }); return d < reach && dot > 0.35; };
  if (m.team === 'enemy') {
    const pp = player.object.position;
    if (hero.alive && facing(pp)) {
      const back = p.clone().sub(pp).setY(0).normalize();
      const hfwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
      if (rollT >= 0) {
        // rolled clear of a blow that would have landed: a little health back for the evade
        if (evadeCd <= 0) { evadeCd = 1; hero.hp = Math.min(hero.maxHp, hero.hp + 4); floatText(pp, 'Evaded +4', '#9fe8b0'); counterT = 0.9; }
      } else if (hero.inv > 0) {
        // still shaking off the last blow
      } else if (hero.block && back.dot(hfwd) > 0.1 && !m.heavyBlow) {
        // guard up and facing it: a block soaks most of it; raised just in time (after his glint) it soaks all, heals,
        // and throws him off balance: he reels, open to the counter
        const perfect = performance.now() - blockAt < STANCE[stance].perfect;
        hero.inv = 0.35; player.shake = Math.max(player.shake, 0.15);
        sfx(perfect ? 'parry' : 'block', 0.9); spark(pp, 0xfff0c0);
        if (perfect) play.emit('perfect_block');
        pad.rumble(perfect ? 0.5 : 0.3, perfect ? 120 : 80);
        hitstop = Math.max(hitstop, perfect ? 0.09 : 0.04);
        haru?.hurt?.(p, perfect ? 0.1 : 0.3);
        if (perfect) { hero.hp = Math.min(hero.maxHp, hero.hp + 6); m.damage(1, pp); m.stagger(0.9, pp); hero.meter = Math.min(100, hero.meter + 10); floatText(pp, 'Perfect block — COUNTER', '#ffe08a'); counterT = 1.1; lock = m; }
        else hero.hp = Math.max(1, hero.hp - m.spec.dmg * m.power * 0.25);
      } else {
        // hit: he flinches and is knocked back still facing his man; an ordinary blow doesn't stun (answer at once),
        // a heavy one (the red glint: roll it, it can't be blocked) cuts his blow and leaves him reeling a moment
        const heavy = m.heavyBlow;
        hero.hp = Math.max(0, hero.hp - m.spec.dmg * m.power * (heavy ? 1.5 : 1));
        hero.inv = 0.5;
        sfx('hitHard', heavy ? 1 : 0.8); player.flinch(); player.shake = Math.max(player.shake, heavy ? 0.5 : 0.35);
        pad.rumble(heavy ? 1 : 0.75, heavy ? 260 : 180, 0.9);
        hitstop = Math.max(hitstop, heavy ? 0.1 : 0.06);
        haru?.hurt?.(p, heavy ? 1 : 0.65);
        if (heavy) { heroStun = 0.4; haru?.cancel(); pendingHit = null; buffered = null; if (hero.block) floatText(pp, 'Guard crushed — roll the red ones', '#ff8a7a'); }
        if (hero.hp < hero.maxHp * 0.3) say('h-low', 0);
        player.impulse(back.clone().negate(), heavy ? 7 : 5, 0.12, false);
        // struck from the side or behind: turn to face him and lock on
        if (back.dot(hfwd) < 0.75) { player.faceThreat(Math.atan2(back.x, back.z)); lock = m; }
        if (hero.hp <= 0) { hero.alive = false; play.emit('death', { cause: bossMobs.has(m) ? 'boss' : 'enemy' }); lose(); }
      }
      return;
    }
    for (const a of allies) if (a.alive && facing(a.object.position)) {
      const st = STYLE[chapter.allies[allies.indexOf(a)]], r = Math.random();
      if (st && r < st.guard.deflect) { a.deflect(p); sfx('parry', 0.5); spark(a.object.position, 0xfff0c0); return; }
      if (st && r < st.guard.deflect + st.guard.evade) { a.dodge(p); return; }
      a.damage(m.spec.dmg * m.power * 0.6, p); sfx('hit', 0.5); return;
    }
  } else {
    for (const e of enemies) if (e.alive && facing(e.object.position)) {
      if (e.blocking) { e.blockHit(p); sfx('block', 0.4); spark(e.object.position, 0xdfe6ff); return; }
      e.damage(m.spec.dmg * 0.8, p); spark(e.object.position, 0xffd27a); sfx('hit', 0.5);
      // a companion's blow holds a raider off Haru: he reels a beat, his own blow lost
      if (e.alive && !bossMobs.has(e) && (e.winding || Math.random() < 0.4)) e.stagger(0.35, p);
      return;
    }
  }
}

// ── Companions fight in their own arts ──────────────────────────────────────────────────────────────
// Chen (Shaolin): quick and slippery, chains fast blows and every few seconds spins his staff through a crowd.
// Roland (Armizare): slow and heavy, hard to hurt through his guard, and shield-bashes a crowd off its feet.
const STYLE: Record<string, { haste: number; power: number; guard: { deflect: number; evade: number }; special: 'whirl' | 'bash'; every: number; radius: number; dmg: number; shove: number; name: string }> = {
  monk:   { haste: 1.35, power: 0.8, guard: { deflect: 0.2, evade: 0.45 }, special: 'whirl', every: 6.5, radius: 3.4, dmg: 18, shove: 7, name: 'STAFF WHIRLWIND' },
  knight: { haste: 0.85, power: 1.35, guard: { deflect: 0.55, evade: 0.05 }, special: 'bash', every: 8, radius: 3.0, dmg: 26, shove: 13, name: 'SHIELD BASH' },
};
const special = new Map<Mob, number>();
/** The director's turns on Haru (who may swing now), when each raider last had one, and the breath between turns. */
const turns: { m: Mob; t: number; swung: boolean }[] = [];
const lastTurn = new Map<Mob, number>();
let turnGap = 0;
/** Each companion's man, and when he last called it ("covers your back"). */
const allyTarget = new Map<Mob, Mob | null>();
const allyCall = new Map<Mob, number>();
const tgtOf = new Map<Mob, { pos: THREE.Vector3; alive: boolean }>();
const onHero = new Set<Mob>();
/** Posts round Haru for the raiders waiting a turn (radians off his facing): the front quarters first, then the sides, then behind. */
const POSTS = [0.75, -0.75, 1.5, -1.5, 2.3, -2.3, Math.PI, 0.25, -0.25, 1.1, -1.1, 1.9, -1.9];
allies.forEach((a, i) => {
  const st = STYLE[chapter.allies[i]]; if (!st) return;
  a.haste = st.haste; a.power = st.power; special.set(a, st.every * 0.5);
});
function updateCompanions(dt: number) {
  allies.forEach((a, i) => {
    const st = STYLE[chapter.allies[i]]; if (!st || !a.alive || mode !== 'play') return;
    // Haru swarmed (three or more on him) and the companion close: the special comes round twice as fast
    const hp0 = player.object.position;
    const swarmed = a.object.position.distanceTo(hp0) < 6 && enemies.filter((e) => e.alive && e.object.position.distanceTo(hp0) < 3.5).length >= 3;
    const left = (special.get(a) ?? st.every) - dt * (swarmed ? 2 : 1); special.set(a, left);
    if (left > 0) return;
    const near = enemies.filter((e) => e.alive && e.object.position.distanceTo(a.object.position) < st.radius);
    if (near.length < (st.special === 'bash' ? 1 : 2)) { special.set(a, 0.5); return; }
    special.set(a, st.every);
    for (const e of near) {
      const killed = e.damage(st.dmg, a.object.position), dir = e.object.position.clone().sub(a.object.position).setY(0).normalize();
      // Roland's bash puts men on the ground; Chen's whirl spins them back reeling
      if (!killed) {
        if (bossMobs.has(e)) e.stagger(0.4, a.object.position);
        else if (st.special === 'bash') e.knockdown(dir, st.shove * 0.75);
        else { e.vel.addScaledVector(dir, st.shove); e.stagger(0.6, a.object.position); }
      }
      spark(e.object.position, st.special === 'whirl' ? 0xffc46a : 0xdfe6ff);
    }
    sfx(st.special === 'whirl' ? 'swingHeavy' : 'hitHard', 1);
    player.shake = Math.max(player.shake, 0.2);
    floatText(a.object.position, st.name, st.special === 'whirl' ? '#ffc46a' : '#dfe6ff');
  });
}
const floats: { el: HTMLDivElement; p: THREE.Vector3; t: number }[] = [];
function floatText(at: THREE.Vector3, text: string, col: string) {
  const el = document.createElement('div'); el.className = 'lab'; el.style.color = col; el.style.fontSize = '14px'; el.textContent = text;
  $('labels').appendChild(el); floats.push({ el, p: at.clone().add(new THREE.Vector3(0, 2.6, 0)), t: 1.2 });
}

// ── Hit sparks ──────────────────────────────────────────────────────────────────────────────────────
const sparkGeo = new THREE.SphereGeometry(0.06, 6, 4);
const sparks: { m: THREE.Mesh; v: THREE.Vector3; t: number }[] = [];
const sparkMats = new Map<number, THREE.MeshBasicNodeMaterial>();
function sparkMat(col: number) {
  let m = sparkMats.get(col);
  if (!m) { m = new THREE.MeshBasicNodeMaterial({ color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }); sparkMats.set(col, m); }
  return m;
}
function spark(at: THREE.Vector3, col: number) {
  const mat = sparkMat(col);
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(sparkGeo, mat); m.position.copy(at).add(new THREE.Vector3(0, 1.3, 0));
    scene.add(m); sparks.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 5, (Math.random() - 0.5) * 7), t: 0.35 });
  }
}

// ── Tells: a raider's blow commits with a glint at his weapon hand (gold: block it, red: heavy, roll it) and a ring of
//    steel; a feint coils without one. A blow on Haru from off screen also shows a chevron at the screen's edge. ──
const glintGeo = new THREE.SphereGeometry(0.1, 10, 8);
const glints: { mesh: THREE.Mesh; m: Mob | null; t: number; hand: THREE.Object3D | null }[] = [];
const handOf = new WeakMap<Mob, THREE.Object3D | null>();
const tells: { m: Mob; t: number; heavy: boolean }[] = [];
Mob.onCommit = (m, heavy) => {
  if (mode !== 'play' || m.team !== 'enemy') return;
  let hand = handOf.get(m);
  if (hand === undefined) { hand = null; m.object.traverse((o) => { if (!hand && (o as THREE.Bone).isBone && /RightHand$/.test(o.name)) hand = o; }); handOf.set(m, hand); }
  let g = glints.find((x) => x.t <= 0);
  if (!g) { g = { mesh: new THREE.Mesh(glintGeo, sparkMat(0xfff0b0)), m: null, t: 0, hand: null }; g.mesh.renderOrder = 5; scene.add(g.mesh); glints.push(g); }
  g.mesh.material = sparkMat(heavy ? 0xff3a2a : 0xfff0b0); g.mesh.visible = true; g.m = m; g.t = 0.3; g.hand = hand;
  const d = m.object.position.distanceTo(player.object.position);
  if (d < 14) sfx('parry', (heavy ? 0.4 : 0.22) * (1 - d / 16), heavy ? [0.55, 0.62] : [1.75, 1.95]);
  if (d < 5) tells.push({ m, t: 0.5, heavy });
};
const _gp = new THREE.Vector3();
function updateTells(dt: number) {
  for (const g of glints) {
    if (g.t <= 0) continue;
    g.t -= dt;
    if (g.t <= 0 || !g.m?.alive) { g.t = 0; g.mesh.visible = false; continue; }
    if (g.hand) g.hand.getWorldPosition(_gp); else _gp.copy(g.m.object.position).setY(g.m.object.position.y + 1.45);
    g.mesh.position.copy(_gp);
    g.mesh.scale.setScalar(0.6 + 3.2 * Math.sin(Math.PI * (1 - g.t / 0.3)));
  }
  for (let i = tells.length - 1; i >= 0; i--) { tells[i].t -= dt; if (tells[i].t <= 0 || !tells[i].m.alive) tells.splice(i, 1); }
}
const chevrons: HTMLDivElement[] = [];
function drawTells() {
  const v = new THREE.Vector3();
  let n = 0;
  for (const t of tells) {
    v.copy(t.m.object.position).setY(t.m.object.position.y + 1.2).project(camera);
    const behind = v.z > 1, off = behind || Math.abs(v.x) > 0.92 || Math.abs(v.y) > 0.92;
    if (!off) continue;
    let x = behind ? -v.x : v.x, y = behind ? -v.y : v.y;
    if (behind && Math.hypot(x, y) < 0.2) y = -1;   // dead behind: the foot of the screen
    const a = Math.atan2(y, x), k = 1 / Math.max(Math.abs(Math.cos(a)) / 0.9, Math.abs(Math.sin(a)) / 0.85);
    let el = chevrons[n];
    if (!el) { el = document.createElement('div'); el.className = 'lab'; el.style.fontSize = '34px'; el.style.fontWeight = '700'; el.textContent = '❯'; $('labels').appendChild(el); chevrons.push(el); }
    el.style.display = 'block'; el.style.color = t.heavy ? '#ff4a3a' : '#ffe6a0'; el.style.opacity = String(Math.min(1, t.t * 4));
    el.style.transform = `translate(${(Math.cos(a) * k * 0.5 + 0.5) * innerWidth}px, ${(-Math.sin(a) * k * 0.5 + 0.5) * innerHeight}px) translate(-50%, -50%) rotate(${-a}rad)`;
    n++;
  }
  for (let i = n; i < chevrons.length; i++) chevrons[i].style.display = 'none';
}

// ── Input ───────────────────────────────────────────────────────────────────────────────────────────
// Rebindable (binds.ts): keys and all five mouse buttons, side buttons included. Esc pauses and opens the editor.
const binds = new Binds();
const refreshHint = () => { $('keys').innerHTML = document.documentElement.classList.contains('pad') ? padHint() : binds.hint(); };
refreshHint();
let paused = false, editor: ReturnType<typeof openBindEditor> | null = null;
function setPaused(on: boolean) {
  if (mode !== 'play' && on) return;
  paused = on;
  $('pTips').style.display = on && play.coach.active ? '' : 'none';
  if (on) play.emit('pause');
  if (on) quests?.log();
  $('pause').classList.toggle('on', on);
  if (on) { hero.block = false; buffered = null; document.exitPointerLock?.(); }
  else { editor?.close(); editor = null; try { (renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* */ } }
}
$('pResume').addEventListener('click', () => setPaused(false));
bindFullscreenButton(document.getElementById('pFull'), { enterLabel: '⛶ Full Screen', exitLabel: '✕ Exit Full Screen', lockLandscape: false });
const pPerfBtn = document.getElementById('pPerf');
const syncPerfBtn = () => {
  if (pPerfBtn) pPerfBtn.textContent = `Mobile Tune: ${MOBILE_PERF_LABELS[activeMobilePerf]}`;
};
syncPerfBtn();
pPerfBtn?.addEventListener('click', () => {
  activeMobilePerf = cycleMobilePerfMode(activeMobilePerf);
  syncPerfBtn();
  const nextPr = activeMobilePerf === 'performance' ? 0.85 : activeMobilePerf === 'balanced' ? 1.0 : Math.min(devicePixelRatio, activeMobilePerf === 'quality' ? 1.5 : Q.pr);
  renderer.setPixelRatio(nextPr);
  renderer.shadowMap.enabled = activeMobilePerf !== 'performance' && Q.shadow > 0;
});
const padPanel = { rows: PAD_ROWS, rumble: () => pad.rumbleOn, setRumble: (on: boolean) => pad.setRumble(on) };
$('pControls').addEventListener('click', () => { editor = openBindEditor($('binds'), binds, refreshHint, padPanel); });
$('gear').addEventListener('click', () => { if (mode === 'play') setPaused(true); editor = openBindEditor($('binds'), binds, refreshHint, padPanel); });
$('pTips').addEventListener('click', () => { play.coach.skip(); $('pTips').style.display = 'none'; ($('pResume') as HTMLElement).focus(); });
$('pMap').addEventListener('click', () => { setPaused(false); document.exitPointerLock?.(); if (!worldMap.open) worldMap.toggle(); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && mode === 'play' && !paused && hadLock && !naval.busy) setPaused(true); hadLock = !!document.pointerLockElement; });
let hadLock = false;
function press(a: Action) {
  if (mode !== 'play' || paused) return;
  if (naval.aim.active) {
    if (a === 'blade' || a === 'punch' || a === 'grab' || a === 'jump') naval.aim.setDraw(true);
    else if (a === 'roll') naval.aim.cancel();   // pad B: back to swimming, as the aim prompt says
    return;
  }
  if (naval.busy) return;
  switch (a) {
    case 'punch': case 'kick': case 'blade': strike(a); play.emit(a); break;
    case 'block': if (!hero.block) blockAt = performance.now(); hero.block = true; play.emit('block'); break;
    case 'roll': roll(); play.emit('roll'); break;
    case 'jump': if (traverse.jump()) break; player.jump(); sfx('jump', 0.5); break;
    case 'super': superMove(); break;
    case 'spirit': spiritBurst(); break;
    case 'sight': if (spirit.awakened) { spirit.sight = !spirit.sight; floatText(player.object.position, spirit.sight ? 'Spirit sight' : 'Spirit sight rests', '#bfe0ff'); } break;
    case 'grab': grabOrThrow(); break;
    case 'stanceHigh': setStance('HIGH'); break;
    case 'stanceMid': setStance('MID'); break;
    case 'stanceLow': setStance('LOW'); break;
  }
}
function release(a: Action) {
  if (naval.aim.active && (a === 'blade' || a === 'punch' || a === 'grab' || a === 'jump')) { naval.aim.setDraw(false); return; }
  if (a === 'block') hero.block = false;
}
// Plajah Standard Virtual Xbox Touch Controller (touch.ts): virtual analog left stick + Xbox ABXY/shoulders + look/aim drag.
const touch = mountTouch({
  stick: player.stick,
  setRun: (on) => { player.stickRun = on; },
  look: (y, p) => player.look(y, p),
  aimLook: (y, p) => naval.aim.nudge(y, p),
  isAiming: () => naval.aim.active,
  cancelAim: () => naval.aim.cancel(),
  press,
  release,
  pause: () => { if (opening.active) opening.skip(); else if (mode === 'play') setPaused(true); },
  map: () => { if (mode === 'play' && !paused) { worldMap.toggle(); if (worldMap.open) document.exitPointerLock?.(); } },
});
mountMenuNav();
const inUi = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('#prologue, #story, #end, #pause, #binds, #gear');
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') { if (editor?.listening) return; if (mode === 'play') setPaused(!paused); return; }
  if (e.repeat) return;
  if (e.code === 'KeyT' && mode === 'play' && !binds.actionsFor(e.code).length) { quests?.cycle(); return; }
  if (e.code === 'KeyH' && mode === 'play' && !paused && !binds.actionsFor(e.code).length) { callGuide(); return; }
  if (e.code === 'KeyM' && mode === 'play' && !paused && !binds.actionsFor(e.code).length) { worldMap.toggle(); if (worldMap.open) document.exitPointerLock?.(); return; }
  const acts = binds.actionsFor(e.code);
  if (acts.length && mode === 'play') e.preventDefault();
  acts.forEach(press);
});
addEventListener('keyup', (e) => binds.actionsFor(e.code).forEach(release));
addEventListener('blur', () => { hero.block = false; });
addEventListener('mousedown', (e) => {
  if (inUi(e.target) || paused) return;
  const acts = binds.actionsFor(`Mouse${e.button}`);
  if (acts.length) e.preventDefault();
  acts.forEach(press);
});
addEventListener('mouseup', (e) => {
  if (e.button === 3 || e.button === 4) e.preventDefault();   // the side buttons never navigate away mid-fight
  binds.actionsFor(`Mouse${e.button}`).forEach(release);
});
addEventListener('auxclick', (e) => { if (!inUi(e.target)) e.preventDefault(); });
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
// Pad (pad.ts): the whole fight on an Xbox controller; L3 toggles run, menus answer to the D-pad (menuNav.ts).
const pad: Pad = new Pad({
  // the right stick orbits the camera (or steers harpoon/bow aim when aiming!)
  stick: player.stick,
  look: (y, p) => {
    const sy = y * (player.invertX ? -1 : 1) * player.mouseSens;
    const sp = p * (player.invertY ? -1 : 1) * player.mouseSens;
    if (naval.aim.active) naval.aim.nudge(sy, sp);
    else player.look(sy, sp, true);
  },
  setRun: (on) => { player.stickRun = on; }, recenter: () => player.recenter(),
  press, release, pause: () => { if (opening.active) opening.skip(); else if (mode === 'play') setPaused(true); },
  map: () => { worldMap.toggle(); if (worldMap.open) document.exitPointerLock?.(); },
  guide: () => callGuide(),
  playing: () => mode === 'play' && !paused,
  telling: () => !!telling || opening.active, tellNext: () => (opening.active ? opening.skip() : tellNext()),
  mapOpen: () => mapOpen(),
});
pad.onDevice = (d) => { document.documentElement.classList.toggle('pad', d === 'pad'); refreshHint(); };
// say so when a controller is seen (browsers only show a pad after one of its buttons is pressed on the page)
addEventListener('gamepadconnected', (e) => { card('Controller connected', (e as GamepadEvent).gamepad.id.replace(/\s*\(.*$/, '').slice(0, 48) || 'Gamepad'); });
addEventListener('gamepaddisconnected', () => { card('Controller disconnected', 'Keyboard and mouse'); });
pad.onRun = (on) => { $('run').textContent = on ? 'RUNNING' : ''; floatText(player.object.position, on ? 'Run' : 'Walk', '#9fe8b0'); };
refreshHint();

// ── HUD ─────────────────────────────────────────────────────────────────────────────────────────────
/** worldMap is created later in this module; a frame that lands before then just reports it closed. */
const mapOpen = () => { try { return worldMap.open; } catch { return false; } };
function hud() {
  const showTouchControls = mode === 'play' && !paused && !mapOpen() && !opening.active && !telling && (!naval.busy || naval.aim.active);
  touch.sync(showTouchControls, hero.meter >= 100, actions?.current?.label ?? null, naval.aim.active);
  ($('hpFill') as HTMLElement).style.width = `${(hero.hp / hero.maxHp) * 100}%`;
  ($('mtFill') as HTMLElement).style.width = `${hero.meter}%`;
  $('mt').classList.toggle('full', hero.meter >= 100);
  $('foes').textContent = `FOES ${enemies.filter((m) => m.alive).length + pending.length}${section >= 1 ? ` · VILLAGERS ${villagers.saved}/${villagers.total}` : ''}`;
  $('combo').textContent = hero.combo >= 2 && hero.comboT > 0 ? `${hero.combo} HITS` : '';
  $('allyBars').innerHTML = allies.map((a, i) => `<div><span>${ALLY_NAMES[chapter.allies[i]] ?? ''}</span><i style="width:${(a.hp / a.maxHp) * 100}%"></i></div>`).join('');
}
const labelLayer = $('labels');
const labelEls = new Map<Mob, HTMLDivElement>();
function labels() {
  drawTells();
  const v = new THREE.Vector3();
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i]; f.t -= 1 / 60; f.p.y += 0.02;
    v.copy(f.p).project(camera);
    f.el.style.transform = `translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(-v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
    f.el.style.opacity = String(Math.min(1, f.t * 2));
    if (f.t <= 0) { f.el.remove(); floats.splice(i, 1); }
  }
  for (const m of enemies) {
    let el = labelEls.get(m);
    if (!el) { el = document.createElement('div'); el.className = 'lab'; el.innerHTML = `<b>${names.get(m)}</b><i><u></u></i><s style="display:block;text-decoration:none;font-size:10px;letter-spacing:.12em"></s>`; labelLayer.appendChild(el); labelEls.set(m, el); }
    // the lock (gold, a marker over his name) and what he's doing that matters: guard up, on the ground
    const tag = m === lock ? 'lock' : '', st = m.blocking ? 'GUARD' : m.state === 'down' ? 'DOWN' : '';
    if (el.dataset.tag !== tag + st) {
      el.dataset.tag = tag + st;
      (el.querySelector('b') as HTMLElement).textContent = (tag ? '▼ ' : '') + names.get(m);
      el.style.color = tag ? '#ffe08a' : '';
      const s2 = el.querySelector('s') as HTMLElement; s2.textContent = st; s2.style.color = st === 'GUARD' ? '#a8c8ff' : '#d8d0c0';
    }
    v.copy(m.object.position).add(new THREE.Vector3(0, 2.25, 0)).project(camera);
    const vis = m.alive && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && m.object.position.distanceTo(camera.position) < 40;
    el.style.display = vis ? 'block' : 'none';
    if (vis) { el.style.transform = `translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(-v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`; (el.querySelector('u') as HTMLElement).style.width = `${(m.hp / m.maxHp) * 100}%`; }
  }
}

// ── End states and Plajah XP (the 2D game's rule: chapter win 40 + 15 × chapter index) ─────────────────
function win() {
  if (mode !== 'play') return;
  mode = 'won';
  play.emit('level_done', { level: `ch${CH}`, ms: Math.round(simTime * 1000), saved: villagers.saved });
  sfx('taikoWin', 1);
  const xp = 40 + 15 * CH;
  try { window.parent?.postMessage({ type: 'plajah.xp', gameId: 'era-clash', amount: xp, reason: `3D · ${chapter.title}` }, '*'); } catch { /* standalone */ }
  setTimeout(() => { $('endT').textContent = 'The Field Is Yours'; $('endS').textContent = `${chapter.title} is won. +${xp} XP · villagers saved ${villagers.saved}/${villagers.total}`; $('end').classList.add('on'); document.exitPointerLock?.(); }, 1800);
}
// ── Spoken scenes (quests' tell): a line at a time in a box at the foot of the screen; the game holds ─────────────
let telling: { lines: { who: string; line: string; voice?: string }[]; i: number; done?: () => void } | null = null;
const tellEl = document.createElement('div');
tellEl.id = 'tell';
tellEl.style.cssText = 'position:fixed;left:50%;bottom:9vh;transform:translateX(-50%);width:min(760px,92vw);padding:16px 22px 14px;background:rgba(12,9,6,.88);border:1px solid #6b5636;box-shadow:0 8px 40px #000;color:#f4e6c8;font-family:Georgia,serif;display:none;z-index:30;cursor:pointer';
document.body.appendChild(tellEl);
function showLine() {
  if (!telling) return;
  const l = telling.lines[telling.i];
  tellEl.innerHTML = `<div class="cz" style="color:#f0c46a;font-size:13px;letter-spacing:.12em;margin-bottom:6px">${l.who.toUpperCase()}</div><div style="font-size:17px;line-height:1.5">${l.line}</div><div style="text-align:right;font-size:11px;opacity:.6;margin-top:8px"><span class="keyonly">G · Enter · click</span><span class="padonly"><span class="gp gp-A">A</span> next</span> — ${telling.i + 1}/${telling.lines.length}</div>`;
  if (l.voice) { voice.hush(); void voice.say(l.voice, { prio: 2 }); }
}
function tell(lines: { who: string; line: string; voice?: string }[], done?: () => void) {
  telling = { lines, i: 0, done }; hero.block = false;
  tellEl.style.display = 'block'; showLine();
}
function tellNext() {
  if (!telling) return;
  if (++telling.i < telling.lines.length) { showLine(); return; }
  const d = telling.done; telling = null; tellEl.style.display = 'none'; d?.();
}
tellEl.addEventListener('click', tellNext);
addEventListener('keydown', (e) => { if (telling && !e.repeat && (e.code === 'KeyG' || e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); e.stopImmediatePropagation(); tellNext(); } }, true);
/** The end of Act I (docs/era-clash-3d-act2-volcano.md): the crew mounts up for the mountain. */
function actEnd() {
  if (mode !== 'play') return;
  mode = 'won';
  sfx('taikoWin', 1);
  const xp = 60 + 15 * CH;
  say('n-act-end');
  try { window.parent?.postMessage({ type: 'plajah.xp', gameId: 'era-clash', amount: xp, reason: `3D · ${chapter.title} · Act I` }, '*'); } catch { /* standalone */ }
  setTimeout(() => {
    $('endT').textContent = 'Act I — Smoke Over Otsu-no-ura';
    $('endS').textContent = `Into the night, for the mountain. Act II, The Ash Witch, is still being built. +${xp} XP · villagers saved ${villagers.saved}/${villagers.total}`;
    $('end').classList.add('on'); document.exitPointerLock?.();
  }, 1600);
}
function lose() {
  mode = 'lost';
  play.emit('level_fail', { level: `ch${CH}` });
  setTimeout(() => { $('endT').textContent = 'Haru Falls'; $('endS').textContent = 'The field is lost — but the tale is not. Fight it again.'; $('end').classList.add('on'); document.exitPointerLock?.(); }, 1400);
}
$('endAgain').addEventListener('click', () => location.reload());
$('endBack').addEventListener('click', () => { location.href = '/games/era-clash/index.html#campaigns'; });

// ── The frame ───────────────────────────────────────────────────────────────────────────────────────
let simTime = 0, internalH = Number(params.get('res')) || Q.res, frameEma = 16, scaleTimer = 0;
let resMax = internalH, resMin = Q.resMin;
let dynres: GpuDynamicResolution | null = null;
const adaptive = params.get('dynres') !== '0';
function applyRes() {
  const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
  // The post pass cannot supersample. Keep its controller in actual buffer
  // pixels so it responds immediately after a resize or pixel ratio change.
  if (adaptive) {
    resMax = Math.max(1, isBrowserWeb && quality !== 'ultra' ? Math.min(buf.y, 1440) : buf.y);   // a 4K window: the upscaler does the last step
    resMin = Math.min(Number(params.get('resmin')) || Q.resMin, resMax);   // ?resmin holds it for timing
    internalH = THREE.MathUtils.clamp(internalH, resMin, resMax);
    dynres?.setBounds(resMin, resMax, internalH);
  }
  post.setInternalScale(Math.min(1, internalH / Math.max(1, buf.y)));
}
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.fov = computeAdaptiveFov(46, camera.aspect, 76); camera.updateProjectionMatrix(); applyRes(); }
addEventListener('resize', resize); resize();
// resolution follows GPU time where the browser exposes timestamps (CPU-bound frames no longer drag it to the floor);
// otherwise the frame-time rule below stays in charge
dynres = !adaptive ? null : (() => { const d = new GpuDynamicResolution(renderer, { start: internalH, min: resMin, max: resMax, targetMs: frameTarget, apply: (h) => { internalH = h; applyRes(); } }); return d.timestamps ? d : null; })();
/**
 * The frame pacer: when locked to 30, frames are drawn on an even cadence (every other vsync at 60 Hz, every fifth at
 * 144 Hz), not as fast as they come, so 30 reads as smooth rather than a 30-45 judder. It also moves between the
 * tiers: down to 30 after 4 s at the floor resolution still over budget, up to 60 after 6 s at full resolution with
 * the work under 12 ms (GPU time from timestamps; no promotion without them). Two drops and it stays at 30.
 */
const pacer = {
  last: 0, prev: 0, vsync: 16.7, slow: 0, fast: 0, hold: 8, drops: 0, workMs: 0,
  /** false: skip this animation frame (locked to 30 and the next tick isn't due) */
  due(now: number) {
    const d = now - this.prev; this.prev = now;
    if (d > 2 && d < 50) this.vsync = Math.min(d, this.vsync + 0.02);   // the display's refresh: the shortest gap seen lately
    if (!lock30) { this.last = now; return true; }
    if (now - this.last < 33.33 - this.vsync * 0.5) return false;
    this.last = now;
    return true;
  },
  set(lock: boolean, why: string) {
    if (lock === lock30) return;
    lock30 = lock; frameTarget = lock ? 33.3 : tierChoice.frameTargetMs;
    dynres?.setTarget(frameTarget);
    this.slow = this.fast = 0; this.hold = 10;
    if (lock) this.drops++;
    console.info(`[eraclash3d] frame rate → ${lock ? '30 (steady)' : '60'}: ${why}`);
  },
  /** after a drawn frame: dt seconds since the last drawn frame, cpuMs the loop's own main-thread time */
  judge(dt: number, cpuMs: number) {
    if (params.has('fps30') || params.has('fps60') || paused || prologue.active || opening.active) return;
    this.hold -= dt;
    if (this.hold > 0) return;
    const gpu = dynres?.gpuMs ?? 0;
    this.workMs = Math.max(cpuMs, gpu);
    const atFloor = internalH <= resMin + 8, atTop = internalH >= resMax - 8;
    if (!lock30) {
      this.slow = atFloor && frameEma > 20 ? this.slow + dt : 0;
      if (this.slow > 4) this.set(true, `${frameEma.toFixed(1)} ms a frame at ${internalH}p, the floor`);
    } else if (this.drops < 2 && dynres && gpu > 0) {
      this.fast = atTop && this.workMs < 12 ? this.fast + dt : 0;
      if (this.fast > 6) this.set(false, `${this.workMs.toFixed(1)} ms of work at ${internalH}p`);
    }
  },
};
const emptySkip = new EmptyInstanceSkip(scene);   // instanced meshes with no instances skip their draw
// figures lose detail, then shadow, then are dropped with distance (Haru never): ranges per quality, in metres
const CHAR_LOD = { low: { mid: 6, far: 16, shadow: 14, hide: 70 }, medium: { mid: 8, far: 22, shadow: 22, hide: 110 },
  high: { mid: 12, far: 32, shadow: 35, hide: 170 }, ultra: { mid: 16, far: 45, shadow: 50, hide: 260 } } as const;
const charLod = params.get('charlod') === '0' ? null : new CharacterLod(scene, camera, { ...(CHAR_LOD[quality as keyof typeof CHAR_LOD] ?? CHAR_LOD.medium), exempt: player.object });
const ZERO = new THREE.Vector3();
const _vTo = new THREE.Vector3(), _vSide = new THREE.Vector3(), _vLead = new THREE.Vector3();
const _vDp = new THREE.Vector3(), _vD = new THREE.Vector3();
const _nearActors: { pos: THREE.Vector3; vel: THREE.Vector3 }[] = [];
const _foeBodies: { pos: THREE.Vector3; alive: boolean; ref: Mob }[] = [];
const _crowdBodies: Mob[] = [];

function tick(rawDt: number) {
  pad.poll();   // before the early return: the pad also advances a spoken scene and closes the map
  if (paused || worldMap?.open || telling) return;
  let dt = rawDt;
  if (hitstop > 0) { hitstop -= rawDt; dt = rawDt * 0.05; }
  if (slowmo > 0) { slowmo -= rawDt; dt *= 0.35; }
  else if (fin) dt *= fin.i === fin.steps.length - 1 && fin.hit ? 0.3 : 0.6;
  if (finCd > 0) finCd -= rawDt;
  simTime += dt;
  if (play.coach.active && mode === 'play' && (player.stick.lengthSq() > 0.2 || ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => (player as any).keys?.has(k)))) play.emit('move');
  if (hero.hurt > 0) hero.hurt -= dt;
  if (hero.inv > 0) hero.inv -= dt;
  if (hero.comboT > 0) hero.comboT -= dt; else hero.combo = 0;
  if (chainT > 0) chainT -= dt; else heat = 0;
  rollCd -= dt; evadeCd = Math.max(0, evadeCd - dt); heroStun = Math.max(0, heroStun - dt);
  player.enabled = mode === 'play' && hero.alive && !naval.busy;
  player.speedScale = hero.block ? 0.4 : haru?.acting ? 0.55 : 1;
  player.faceLock = !!haru?.acting;
  // until the blow lands, keep turning onto the locked raider (he moves; the strike follows him)
  if (pendingHit && lock?.alive) {
    _vTo.copy(lock.object.position).sub(player.object.position).setY(0);
    if (_vTo.lengthSq() > 0.01) player.faceYaw(Math.atan2(_vTo.x, _vTo.z), Math.min(1, dt * 16));
  }
  rafts.update(dt);
  naval.update(dt);
  traverse.enabled = mode === 'play' && hero.alive && rafts.riding < 0 && !held && !player.cinematic && !naval.busy;
  traverse.update(dt);
  if (!naval.busy) {
    player.update(dt, camera);
  }
  naval.talkCam(camera, dt);   // the rowing talk cuts to whoever speaks (camera only; the oar stays in the player's hands)
  // roll: tumble the body one full turn about a pivot at hip height, tucked mid-roll
  if (haru && rollT >= 0) {
    if (naval.busy || player.swimming || rafts.riding >= 0) {
      rollT = -1; haru.root.rotation.x = 0; haru.root.position.set(0, 0, 0); haru.root.scale.set(1, 1, 1);
    } else {
      rollT += dt;
      const r = haru.root, k = Math.min(1, rollT / ROLL_TIME);
      const a = (k * k * (3 - 2 * k)) * Math.PI * 2, h = 0.55;
      r.rotation.x = a; r.position.set(0, h - h * Math.cos(a), -h * Math.sin(a)); r.scale.set(1, 1 - 0.25 * Math.sin(k * Math.PI), 1);
      if (k >= 1) { rollT = -1; r.rotation.x = 0; r.position.set(0, 0, 0); r.scale.set(1, 1, 1); }
    }
  }
  const sp = Math.hypot(player.object.position.x - lastPos.x, player.object.position.z - lastPos.z) / Math.max(dt, 1e-4);
  if (!naval.busy) footfall(dt, sp);
  playerVel.copy(player.object.position).sub(lastPos).divideScalar(Math.max(dt, 1e-4));
  lastPos.copy(player.object.position);
  heroSpeed = sp;
  if (haru) {
    // feet planted on solid ground only (never on heaving ship decks, mid-roll, swimming, or during naval cutscenes!)
    if (haru.footLock) { haru.footLock.on = player.grounded && rollT < 0 && !naval.aboard && !naval.busy; haru.footLock.ground = player.object.position.y; }
    haru.setLocomotion(naval.busy ? (naval.raidState === 'torchEscape' ? sp : 0) : sp, 1.6, 4.8);
    haru.mixer.update(dt);
  }
  if (pendingHit) { pendingHit.t += dt; if (pendingHit.t >= pendingHit.at) { const h = pendingHit; pendingHit = null; resolveHeroHit(h); } }
  finisherTick(dt);
  // the spirit: auras on everyone in sight, the blade's flow in a chain
  spirit.awakened = shrine.blessed;
  _people.length = 0;
  for (const m of enemies) _people.push({ obj: m.object, kind: 'foe', alive: m.alive, height: m.spec.height });
  for (const m of allies) _people.push({ obj: m.object, kind: 'friend', alive: m.alive, height: m.spec.height });
  for (const f of townsfolk.list) _people.push({ obj: f.group, kind: 'folk', alive: f.group.visible, height: 1.65 });
  for (const v of villagers.list) _people.push({ obj: v.group, kind: 'folk', alive: v.group.visible, height: 1.6 });
  spirit.update(dt, camera, { blade: haru?.blade ?? null, flowing: !!haru?.acting && (heat >= 1 || !!fin) && rollT < 0, people: _people, heroPos: player.object.position, fighting: !!fin || hero.comboT > 0 });
  if (buffered) { buffered.t -= dt; if (buffered.t <= 0) buffered = null; else if (canChain() && heroStun <= 0 && !(rollT >= 0 && rollT < ROLL_TIME * 0.55)) { const k = buffered.kind; buffered = null; strike(k); } }
  // after the blow lands, steering cuts the follow-through: you are never stuck finishing a move
  { const a = haru?.acting; if (a && !pendingHit && !buffered && a.t > curHitT + 0.1 && a.t < a.dur - 0.12 && player.inputDir().lengthSq() > 0) haru!.cancel(); }
  if (counterT > 0) counterT -= dt;
  updateCompanions(dt);
  updateWaves(dt);
  if (throwT >= 0) { throwT -= dt; if (throwT < 0) releaseHeld(); }
  {
    const pp0 = player.object.position;
    _nearActors.length = 0;
    for (let i = 0; i < enemies.length; i++) { const m = enemies[i]; if (m.alive && m.object.position.distanceToSquared(pp0) < 256) _nearActors.push({ pos: m.object.position, vel: m.vel }); }
    for (let i = 0; i < allies.length; i++) { const m = allies[i]; if (m.alive && m.object.position.distanceToSquared(pp0) < 256) _nearActors.push({ pos: m.object.position, vel: m.vel }); }
    _foeBodies.length = 0;
    _threats.length = 0;
    for (let i = 0; i < enemies.length; i++) { const m = enemies[i]; if (m.alive) { _foeBodies.push({ pos: m.object.position, alive: true, ref: m }); _threats.push(m.object.position); } }
    props.update(dt, { pos: pp0, vel: playerVel }, _nearActors, _foeBodies, world.heightAt);
    townsfolk.update(dt, camera.position, pp0, _threats, section >= 1);
    questTick(dt);
    villagers.update(dt, simTime, pp0, (at) => enemies.some((m) => m.alive && m.object.position.distanceTo(at) < 6), world.heightAt, SAFETY, roadX);
  }
  // the warband: each companion picks his own man — whoever is at Haru's back, or about to swing at him, before the one
  // Haru has locked; not the one the other companion has; closest to Haru once he's hurt; never chasing off the field
  const heroTarget = { pos: player.object.position, alive: hero.alive };
  const hp1 = player.object.position, hfwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  const hurtHero = hero.hp < hero.maxHp * 0.35;
  for (let ai = 0; ai < allies.length; ai++) {
    const a = allies[ai], prev = allyTarget.get(a) ?? null;
    const far = a.object.position.distanceTo(hp1) > 14;
    let foe: Mob | null = null, bs = Infinity, backOf = false, foeDh = 0;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]; if (!e.alive || !e.ready) continue;
      const d = e.object.position.distanceTo(a.object.position); if (d > 24) continue;
      const dh = e.object.position.distanceTo(hp1);
      const behind = dh < 4.5 && _vTo.copy(e.object.position).sub(hp1).setY(0).normalize().dot(hfwd) < -0.2;
      let sc = d;
      if (e === lock && dh < 4) sc += 3.5;
      if (allies.some((o) => o !== a && o.alive && allyTarget.get(o) === e)) sc += 3;
      if (behind) sc -= 4;
      if (turns.some((t) => t.m === e)) sc -= 2;
      if (hurtHero) sc += dh * 0.8 - 2;
      if (e === prev) sc -= 1.5;
      if (sc < bs) { bs = sc; foe = e; backOf = behind; foeDh = dh; }
    }
    if (foe && far && foeDh > 10) foe = null;   // regroup on Haru first
    if (foe && foe !== prev && backOf && simTime - (allyCall.get(a) ?? -99) > 14) { allyCall.set(a, simTime); floatText(a.object.position, `${ALLY_NAMES[chapter.allies[ai]] ?? 'Ally'} covers your back`, '#a8e6a1'); }
    allyTarget.set(a, foe);
    _vSide.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw)).multiplyScalar(ai ? 2.6 : -2.6);
    _vLead.set(Math.sin(player.yaw), 0, Math.cos(player.yaw)).multiplyScalar(1.5).add(_vSide).add(player.object.position);
    a.update(dt, collision, foe ? { pos: foe.object.position, alive: true } : null, _vLead, onMobStrike);
  }
  for (let i = 0; i < allies.length; i++) {
    // Keep scripted allies hidden if naval.ts placed them inside a ship's lower hull (Roland's hold raid!)
    if (allies[i].scripted && !allies[i].object.visible) continue;
    allies[i].object.visible = allies[i].object.position.distanceToSquared(camera.position) >= 2.56;
  }
  // each raider takes the nearest of Haru and his companions (Haru counts 1.5 m nearer); no pathfinding: one pinned
  // against a house a while detours back to the road, then rejoins
  tgtOf.clear(); onHero.clear();
  for (const e of enemies) {
    let tgt: { pos: THREE.Vector3; alive: boolean } = heroTarget, bd = e.object.position.distanceTo(player.object.position) - 1.5;
    for (const a of allies) if (a.alive) { const d = e.object.position.distanceTo(a.object.position); if (d < bd) { bd = d; tgt = { pos: a.object.position, alive: true }; } }
    const sk = stuck.get(e) ?? { at: e.object.position.clone(), t: 0, detour: 0 };
    if (e.alive && e.state === 'chase' && bd > 3) { sk.t += dt; if (sk.t > 1.6) { if (sk.at.distanceTo(e.object.position) < 0.8) sk.detour = 2.2; sk.t = 0; sk.at.copy(e.object.position); } }
    else { sk.t = 0; sk.at.copy(e.object.position); }
    if (tgt === heroTarget) onHero.add(e);
    if (sk.detour > 0) { sk.detour -= dt; const z = e.object.position.z + Math.sign(tgt.pos.z - e.object.position.z) * 3; tgt = { pos: new THREE.Vector3(roadX(z), world.heightAt(roadX(z), z), z), alive: true }; }
    stuck.set(e, sk);
    tgtOf.set(e, tgt);
  }
  // The director (Ravencrest's, sharpened): the raiders on Haru take turns — one blow in the air at a time (two once
  // five or more are on him), a breath between turns. The next turn goes to a man Haru can see before one at his back
  // (one from off screen winds up longer and shows a chevron at the screen's edge), a man just struck answering first,
  // a man who hasn't swung in a while before one who just did. The rest hold posts round him — the front quarters,
  // then the sides, then behind — circling, some with a guard up. Raiders on a companion fight him freely.
  const pp = player.object.position;
  const engaged = enemies.filter((m) => m.alive && m.ready && onHero.has(m) && m.object.position.distanceToSquared(pp) < 81)
    .sort((a, b) => a.object.position.distanceToSquared(pp) - b.object.position.distanceToSquared(pp));
  const inView = (m: Mob) => { _vDp.copy(m.object.position).setY(m.object.position.y + 1).project(camera); return _vDp.z < 1 && Math.abs(_vDp.x) < 0.9 && Math.abs(_vDp.y) < 0.95; };
  turnGap -= dt;
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]; t.t += dt;
    if (t.m.state === 'attack') t.swung = true;
    else if (t.swung || t.t > 3 || !t.m.alive || t.m.reeling || !engaged.includes(t.m)) { turns.splice(i, 1); lastTurn.set(t.m, simTime); turnGap = Math.max(turnGap, 0.3 + Math.random() * 0.45); }
  }
  const slots = engaged.length >= 5 ? 2 : 1;
  if (turns.length < slots && turnGap <= 0 && hero.alive && !fin) {
    let best: Mob | null = null, bs = Infinity;
    for (const m of engaged) {
      if (bossMobs.has(m) || m.reeling || m.blocking || turns.some((t) => t.m === m)) continue;
      const sc = m.object.position.distanceTo(pp) + (inView(m) ? 0 : 2.5) - (m.provoked > 0 ? 1.5 : 0) - Math.min(3, (simTime - (lastTurn.get(m) ?? simTime - 10)) * 0.3);
      if (sc < bs) { bs = sc; best = m; }
    }
    if (best) { turns.push({ m: best, t: 0, swung: false }); turnGap = 0.25; }
  }
  const waiting = engaged.filter((m) => !bossMobs.has(m) && !turns.some((t) => t.m === m));
  const posted = new Set<Mob>();
  for (let k = 0; k < waiting.length && k < POSTS.length; k++) {
    const ang = player.yaw + POSTS[k];
    _vSide.set(pp.x + Math.sin(ang) * 3.2, 0, pp.z + Math.cos(ang) * 3.2);
    let near: Mob | null = null, nd = Infinity;
    for (const m of waiting) { if (posted.has(m)) continue; const d = Math.hypot(m.object.position.x - _vSide.x, m.object.position.z - _vSide.z); if (d < nd) { nd = d; near = m; } }
    if (near) { posted.add(near); near.flank = (near.flank ?? new THREE.Vector3()).set(Math.sin(ang), 0, Math.cos(ang)); }
  }
  for (const m of enemies) {
    m.directed = true;
    m.mayAttack = bossMobs.has(m) || !onHero.has(m) || turns.some((t) => t.m === m);
    if (!posted.has(m)) m.flank = null;
    m.tellMul = onHero.has(m) && !inView(m) ? 1.5 : 1;
    // waiting close by, a man may take up his guard (his odds; the label says GUARD)
    if (posted.has(m) && m.object.position.distanceToSquared(pp) < 20 && Math.random() < dt * 0.6) m.takeGuard();
  }
  // bodies push apart (Haru vs everyone, everyone vs each other): no clipping through a crowd
  _crowdBodies.length = 0;
  for (let i = 0; i < enemies.length; i++) { const m = enemies[i]; if (m.alive && m.ready && m.object.position.distanceToSquared(pp) < 400) _crowdBodies.push(m); }
  for (let i = 0; i < allies.length; i++) { const m = allies[i]; if (m.alive && m.ready && m.object.position.distanceToSquared(pp) < 400) _crowdBodies.push(m); }
  for (let i = 0; i < _crowdBodies.length; i++) {
    const a = _crowdBodies[i].object.position;
    _vDp.copy(a).sub(pp).setY(0);
    const dl = _vDp.length();
    if (dl < 0.85 && dl > 1e-4 && Math.abs(a.y - pp.y) < 1.5) { const o = (0.85 - dl) * 0.5; _crowdBodies[i].push.addScaledVector(_vDp.normalize(), o); player.push.addScaledVector(_vDp, -o); }
    for (let j = i + 1; j < _crowdBodies.length; j++) {
      _vD.copy(a).sub(_crowdBodies[j].object.position).setY(0);
      const l = _vD.length();
      if (l < 0.9 && l > 1e-4) { _vD.normalize().multiplyScalar((0.9 - l) * 0.5); _crowdBodies[i].push.add(_vD); _crowdBodies[j].push.sub(_vD); }
    }
  }
  // camera framing: keep the nearest raider in view and pull back with the crowd (player.ts eases it)
  player.combatFocus = engaged[0] && hero.alive ? engaged[0].object.position : null;
  player.combatCount = engaged.length;
  for (const e of enemies) e.update(dt, collision, tgtOf.get(e) ?? heroTarget, null, onMobStrike);
  updateTells(dt);
  // the fallen leave the field
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i] as Mob & { goneT?: number };
    if (!e.alive) { e.goneT = (e.goneT ?? 0) + dt; if (e.goneT > 3) { scene.remove(e.object); enemies.splice(i, 1); labelEls.get(e)?.remove(); labelEls.delete(e); } }
  }
  // section flow: going on moves the fight on (raiders left behind follow); the beckoning arrow shows when a wave is
  // cleared. The forecourt is won when its own wave falls (looters loose elsewhere in the city don't hold it up).
  if (mode === 'play') {
    if (section < 2) {
      const next = world.sections[section + 1];
      $('go').classList.toggle('on', !enemies.some((m) => m.alive) && !pending.length);
      if (player.object.position.z > next.zMin - 6) {
        $('go').classList.remove('on'); card(next.name, chapter.place); startSection(section + 1);
        // a breath between fights: the warband binds its wounds
        hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * 0.35);
        allies.forEach((a) => { if (a.alive) a.hp = Math.min(a.maxHp, a.hp + a.maxHp * 0.35); });
      }
    }   // (the chapter is won at the end of the main quest now: the temple, the stable — quests.ts → actEnd)
  }
  // raiders far off aren't drawn (the city holds many bands at once)
  for (const m of enemies) m.object.visible = !m.alive || m.object.position.distanceToSquared(camera.position) < 4900;
  // sparks, fires, petals
  for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.t -= dt; s.v.y -= 14 * dt; s.m.position.addScaledVector(s.v, dt); if (s.t <= 0) { scene.remove(s.m); sparks.splice(i, 1); } }
  // the raid at dusk: golden hour on the beach; once the Outer Wall is breached the light goes and the town burns
  // (?look=raid / ?look=gold pin it)
  {
    const pin = params.get('look'), target = pin === 'raid' ? 1 : pin === 'gold' ? 0 : section >= 1 ? 1 : naval.phase === 'sea' ? 0.55 : 0;
    raidK += Math.sign(target - raidK) * Math.min(Math.abs(target - raidK), dt / 7);
    if (raidK !== raidShown) { raidShown = raidK; lookCtl?.setRaid(raidK); world.setRaid(raidK); }
  }
  world.update(dt, simTime, camera);
  storyTick(dt, engaged.length);
  sun.target.position.copy(player.object.position); sun.position.copy(player.object.position).addScaledVector(sunDir, 280);
  void ZERO;
}
let coachHidden = false;
const lastPos = player.object.position.clone();
const playerVel = new THREE.Vector3();
const clock = new THREE.Clock();
// Phase 4B: zero-overhead PKS2 binary scene sync when hosted inside Plajah Desktop WinUI
const desktopUltraSync = PlaykitDesktopUltraBridge.isWinUiDesktop()
  ? createThreeSceneSyncAdapter(scene as any, camera as any, renderer as any)
  : null;
let filming = false;   // dev film(): the live loop stands still while frames are stepped and captured
let flowFilmUp = false;   // ?intro=film: the Flow film covers the screen, so the valley isn't drawn under it
let streamTick = 0;
renderer.setAnimationLoop(() => {
  // Pause 3D rendering while the opaque 2D Prologue Cutscene covers the screen so 100% of GPU & CPU
  // goes to smooth 60 FPS prologue animation + fast background shader/asset preparation.
  if (filming || flowFilmUp || (prologue.active && !opening.active)) {
    clock.getDelta();
    return;
  }
  const loopStart = performance.now();
  if (activeStream || bootTracer) {
    streamTick = (streamTick + 1) & 31;
    activeStream?.frame(frameEma);
    if (streamTick === 0) { const p = player.object.position; activeStream?.focus(p.x, p.z); bootTracer?.focus(p.x, p.z); }
  }
  if (!pacer.due(loopStart)) return;   // locked to 30: this vsync is skipped (the clock runs on to the next drawn one)
  const raw = clock.getDelta();
  frameEma += (raw * 1000 - frameEma) * 0.1;
  scaleTimer += raw;
  if (adaptive && (!dynres || dynres.stale) && scaleTimer > 0.35) {
    scaleTimer = 0;
    const next = frameEma > frameTarget * 1.12 ? internalH * 0.90 : frameEma < frameTarget * 0.84 ? internalH * 1.04 : internalH;
    const c = Math.round(THREE.MathUtils.clamp(next, resMin, resMax));
    if (Math.abs(c - internalH) >= 8) { internalH = c; applyRes(); }
  }
  updateWind(Math.min(raw, 0.05));   // the gusts (core/wind.ts)
  if (!paused) applyClimate(Math.min(raw, 0.05));
  // indoors (her room): applyClimate relights sky and fill every frame, so hold them at the room's level after it
  if (sunHeldOff) { sun.intensity = 0; hemi.intensity = 0.02; amb.intensity = 0.02; }
  kick.update(Math.min(raw, 0.05), camera);
  tick(Math.min(raw, 0.05));
  if (opening.active) {
    // real time, not the game's 50 ms-capped step: under load a capped clock slowed the whole film (0.25 s only
    // guards a tab coming back from the background)
    opening.frame(Math.min(raw, 0.25));
    if (sunFocus) { sun.target.position.copy(sunFocus); sun.position.copy(sunFocus).addScaledVector(sunDir, 280); }
  }
  if (mode !== 'story') { hud(); labels(); }
  // tutorial tips stay out of the way of the map, spoken scenes, menus and the story card
  const coachHide = paused || mapOpen() || !!telling || mode !== 'play';
  if (coachHide !== coachHidden) { coachHidden = coachHide; play.coach.setHidden(coachHide); }
  worldMap.update();
  $('flash').style.opacity = String(Math.max(0, flashT -= raw) * 3);
  camHold?.();
  killCamFrame(Math.min(raw, 0.05));
  fightLook.impact.value = Math.max(0, fightLook.impact.value - Math.min(raw, 0.05) * 3.2);
  world.forest.cull(camera);   // after any camera change this frame: the trees drawn match the view rendered
  emptySkip.tick(raw);
  charLod?.tick(raw);
  // rig cast: faces, soft tissue, muscles and cloth wind from the designer rig (core/castRig.ts → playkit/avatar/rigRuntime.ts)
  if (!paused) tickCastRigs(scene, Math.min(raw, 0.05), undefined, camera.position);
  heroKeyFrame();
  softFrame(paused ? 0 : Math.min(raw, 0.05));
  if (plajah) { lookCtl?.air?.(plajahAir); plajah.update(); }
  post.pipeline.render();
  desktopUltraSync?.pushFrame(raw);
  dynres?.afterRender(raw);
  pacer.judge(Math.min(raw, 0.25), performance.now() - loopStart);
  if (params.has('fps')) {
    const draws = (renderer.info.render as { drawCalls?: number }).drawCalls ?? 0;
    $('fps').textContent = `${(1000 / frameEma).toFixed(0)} fps · ${internalH}p · ${quality} · ${lock30 ? '30 lock' : '60 aim'} · cpu ${pacer.workMs.toFixed(1)} ms · gpu ${dynres?.gpuMs?.toFixed(1) ?? '?'} ms · ${draws} draws`;
    perfLog ??= startPerfLog(() => ({ gpu: `${adapterInfo?.vendor ?? '?'} ${adapterInfo?.architecture ?? ''}`.trim(), tier: tierChoice.tier, quality }));
    perfLog.frame({ dtMs: raw * 1000, workMs: performance.now() - loopStart, gpuMs: dynres?.gpuMs ?? null, draws, res: internalH, lock30, what: mode === 'play' ? ((naval.phase === 'sea' || naval.phase === 'return') ? `sea:${naval.raidState}` : `section ${section}`) : mode });
  }
});
let perfLog: ReturnType<typeof startPerfLog> | null = null;

// ── Dev hooks (Ravencrest pattern): simulate without rendering, capture review frames ──────────────────
// ── Quests (quests.ts): the main road to the castle and the deeds for the city; the castle gate is shut until the
//    magistrate's seal is shown at it ──────────────────────────────────────────────────────────────────────
let gateOpen = false, gateT = 0;
let kannuki: THREE.Mesh | null = null;
const gateLeaves: THREE.Mesh[] = [];
{
  const g = world.otsu.spots.otemon, w = 6.4;
  for (const sx of [-1, 1]) {
    // hinged at the post: planks, iron straps and studs (sengokuKit.ts)
    const parts = new Map<Surf, THREE.BufferGeometry[]>();
    gateLeaf((geo, surf) => { const c = geo.index ? geo.toNonIndexed() : geo; (parts.get(surf) ?? parts.set(surf, []).get(surf)!).push(c); }, w, 4.72, sx as 1 | -1);
    const [leaf, ...iron] = [...parts].sort(([a]) => (a === 'timber' ? -1 : 1)).map(([surf, list]) => {
      const g2 = mergeGeometries(list, false)!; g2.setAttribute('grime', new THREE.BufferAttribute(new Float32Array(g2.attributes.position.count), 1));
      const m = new THREE.Mesh(g2, world.surfaces[surf]); m.castShadow = m.receiveShadow = true; return m;
    });
    leaf.add(...iron);
    leaf.position.set(g.x + sx * (w / 2), g.y, g.z + 0.1); leaf.userData.side = sx;
    scene.add(leaf); gateLeaves.push(leaf);
  }
  // the kannuki: a heavy bar across both leaves in its iron brackets, until the seal is shown
  kannuki = new THREE.Mesh(bx(w + 0.8, 0.32, 0.3), world.surfaces.wood);
  kannuki.position.set(g.x, g.y + 2.2, g.z - 0.15); kannuki.castShadow = true; scene.add(kannuki);
}
const qSpots = (() => {
  const o = world.otsu.spots, pz = { x: roadX(OTSU.plaza.z), z: OTSU.plaza.z };
  const at = (x: number, z: number) => new THREE.Vector3(x, world.heightAt(x, z), z);
  return {
    beach: at(2, -74 + COAST_DZ), gate: at(roadX(OTSU.wallZ), OTSU.wallZ), plaza: at(pz.x, pz.z),
    boats: o.boats, magistrate: o.magistrate,
    broker: at(pz.x + 5.0, pz.z - 2.4), strongbox: at(roadX(34) + 11.7, 34),
    otemon: o.otemon, forecourt: o.forecourt,
    hill: { ...world.hill.spots, mother: at(-82.6, 48.4) },
    castle: world.castleHill.spots,
    forest: {
      ambush: at(roadX(-385), -385), bridge: at(world.river.bridge.x, world.river.bridge.z), bridgeYaw: world.river.bridge.yaw,
      scouts: at(roadX(-112), -112), camp: camps.list[0].centre.clone(), campFire: camps.list[0].fireAt.clone(), camps: camps.list.map((c) => c.centre.clone()), trail: shrine.trailHead, glade: shrine.centre, drink: shrine.drinkAt,
    },
  };
})();
const quests: Quests = new Quests({
  hero: () => player.object.position, camera, scene, heightAt: world.heightAt,
  band: (at, n, name, spread = 3) => {
    const ms: Mob[] = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, p = at.clone().add(new THREE.Vector3(Math.cos(a) * spread, 0, Math.sin(a) * spread));
      const m = spawnFoe({ c: 'viking', n: name, hp: 0.55, dm: 0.75 }, p, 1.6); if (m) ms.push(m);
    }
    return () => ms.filter((m) => m.alive).length;
  },
  section: () => section,
  waveClear: () => !enemies.some((m) => m.alive) && !pending.length,
  clearNear: (at, r) => !pending.length && !enemies.some((m) => m.alive && m.object.position.distanceTo(at) < r),
  captives: () => ({ saved: villagers.saved, total: villagers.total }),
  card: (t, sub) => card(t, sub),
  sfx: (n) => sfx(n, 0.8),
  heal: (f) => { hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * f); },
  openGate: () => { if (!gateOpen) { gateOpen = true; gateT = 0; sfx('taikoWin', 1); card('The Castle Gate', 'The seal is shown. The gate opens.'); } },
  douse: (i) => { const f = world.boatFires[i]; if (f) f.group.visible = false; },
  douseSignal: () => { world.signalFire.group.visible = false; },
  tell: (lines, done) => tell(lines, done),
  actEnd: () => actEnd(),
  voice: (id) => say(id),
  bless: () => {
    shrine.blessed = true; quests.vars.blessed = 1; guide.enabled = true;
    hero.hp = hero.maxHp; hero.meter = 100;
    sfx('powerup', 1); pad.rumble(0.4, 500, 0.6); flashT = 0.2;
    floatText(player.object.position, 'The guardian’s blessing', '#ffe2a8');
    // the drink wakes the spirit: the first steps of a spirit warrior, one of the first of his kind
    spirit.awakened = true; spirit.energy = 1;
    window.setTimeout(() => card('The Spirit Awakens', 'Haru walks the way of the spirit warrior'), 2600);
    window.setTimeout(() => card('Spirit Sight', 'The light in every person shows · V'), 6200);
    window.setTimeout(() => card('The Blade’s Flow', 'Chained blows gather spirit · full, R or LB lets it burst'), 10400);
    window.setTimeout(() => guide.show(quests.target(), 14), 9000);
  },
  naval: () => naval,
  camps: () => ({ burnt: camps.burntCount, total: camps.total, standing: camps.nearestStanding(player.object.position)?.centre ?? null, near: (r) => camps.list.some((c) => c.centre.distanceTo(player.object.position) < r) }),
}, qSpots);
// ── The raider camps: guards rouse as Haru comes near; a torch from the fire burns the tents ──
let leftHand: THREE.Object3D | null = null, torchTold = false;
const _lh = new THREE.Vector3();
const fireAudio = new FireAudio(actx, sfxBus);
camps.onIgnite = () => { fireAudio.whoosh(0.5); pad.rumble(0.3, 200); };
camps.onCampBurnt = (c) => {
  const n = camps.burntCount, tot = camps.total;
  card(n >= tot ? 'Every camp burns' : 'The camp burns', `${n} of ${tot} raider camps destroyed`);
  hero.meter = Math.min(100, hero.meter + 25); hero.hp = Math.min(hero.maxHp, hero.hp + 12);
  play.emit('camp_burnt', { n, total: tot });
  if (n < tot) window.setTimeout(() => { if (shrine.blessed) guide.show(camps.nearestStanding(c.centre)?.centre ?? null, 14); }, 3500);
};
function campAction() {
  const p = player.object.position, fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  const r = camps.interact(p, fwd);
  if (!r) return false;
  if (r === 'torch') {
    sfx('swing', 0.5, [0.7, 0.8]); fireAudio.whoosh(0.2);
    floatText(p, 'Torch', '#ffb060');
    if (!torchTold) { torchTold = true; card('A burning torch', 'Set it to their tents: G / RB beside one, or throw it at one'); }
  } else if (r === 'lit') { sfx('swing', 0.5, [0.9, 1]); }
  else if (r === 'thrown') { haru?.act('throw', 1.9); sfx('swingHeavy', 0.6); }
  return true;
}
function campsTick(dt: number) {
  const pp = player.object.position;
  // the guards: a band at each camp, roused as Haru comes within sight
  camps.list.forEach((c, i) => {
    if (c.roused || c.burnt || c.centre.distanceTo(pp) > 42 || mode !== 'play') return;
    c.roused = true;
    const nG = 3 + (i % 3);
    for (let k = 0; k < nG; k++) {
      const a = (k / nG) * Math.PI * 2, at = c.centre.clone().add(new THREE.Vector3(Math.cos(a) * 4.5, 0, Math.sin(a) * 4.5));
      spawnFoe({ c: 'viking', n: i === 0 ? 'Wakō Camp Guard' : 'Wakō Camp Raider', hp: 0.55, dm: 0.75 }, at, 1.6);
    }
    say(['h-fight-1', 'h-fight-2', 'h-fight-3'][i % 3], 0);
  });
  if (haru && !leftHand) leftHand = findBone(haru.model, 'LeftHand') ?? null;
  if (leftHand) leftHand.getWorldPosition(_lh);
  camps.update(dt, camera, leftHand ? _lh : null, pp);
  fireAudio.update(dt, camps.loudness);
}
// ── The Action button: everything Haru can use, recognised as he comes near, one button, one hint ──────────
// Each system offers what it has in reach (core/interact.ts); the best offer's hint is always on screen and the
// button does exactly that. Walls, ledges and anything solid are read from the collision world (core/traverse.ts).
const actions = new Interactions();
const traverse = new Traverse({
  world: () => collision, player,
  anim: () => haru ? { act: (n: string, sp?: number) => haru!.act(n, sp), has: (n: string) => parkourClips.has(n), busy: () => !!haru!.acting } : null,
  sfx: (n, g = 0.6) => sfx(n as Parameters<typeof sfx>[0], g),
});
const PROP_NAME: Record<string, string> = { pot: 'pot', jar: 'jar', crate: 'crate', barrel: 'barrel', table: 'table' };
actions.add({ name: 'held', offers: () => held ? { label: `Throw the ${PROP_NAME[held.kind] ?? 'load'}`, kind: 'throw', at: null, priority: 9, act: () => throwHeld() } : null });
actions.add({ name: 'climb', offers: (p, f) => traverse.offer(p, f) });
actions.add({ name: 'naval', offers: () => {
  const a = naval.action(); if (!a) return null;
  const kind: OfferKind = /alight/.test(a.label) ? 'fire' : /free/.test(a.label) ? 'free' : /harpoon/.test(a.label) ? 'throw' : 'board';
  return { label: a.label, kind, at: null, priority: 6, act: () => a.act() };
} });
actions.add({ name: 'quests', offers: () => quests ? quests.offers().map((o): Offer => ({ label: o.label, kind: 'use', at: o.at, reach: o.reach, priority: 5, facing: false, act: o.act })) : null });
actions.add({ name: 'raft', offers: (p) => {
  if (rafts.riding >= 0) return landOk ? { label: 'Step ashore', kind: 'board', at: null, priority: 4, act: () => raftAction() } : null;
  return rafts.near(p) >= 0 ? { label: 'Board the raft', kind: 'board', at: null, priority: 4, act: () => raftAction() } : null;
} });
actions.add({ name: 'camps', offers: (p, f) => {
  const o = camps.offer(p, f); if (!o) return null;
  return { label: o.label, kind: o.kind, at: o.at, reach: o.kind === 'throw' ? 12 : 3.4, priority: 3, facing: o.kind === 'throw', act: () => campAction() };
} });
actions.add({ name: 'props', offers: (p, f) => {
  if (held || player.swimming || rafts.riding >= 0) return null;
  const b = props.nearestGrab(p, f); if (!b) return null;
  return { label: `Lift the ${PROP_NAME[b.kind] ?? 'load'}`, kind: 'lift', at: b.mesh.position, reach: 1.9, priority: 3, act: () => liftProp(b) };   // a pot in front of him beats the wall behind it
} });
const ACT_ICON: Record<OfferKind, string> = { lift: '⇧', throw: '➶', fire: '🔥', torch: '🔥', free: '✂', board: '⚓', climb: '▲', use: '◆', talk: '❝', drink: '◆', open: '◆' };
const _fwd = new THREE.Vector3();
let lastLabel = '';
function actionKey() {
  const inputMode = getActiveInputMode();
  return (inputMode === 'gamepad' || inputMode === 'touch' || document.documentElement.classList.contains('pad'))
    ? `<span class="ak gp gp-RB">RB</span>`
    : `<span class="ak">${inputName(binds.map.grab[0] ?? 'KeyG')}</span>`;
}
/** Find what Action would do now and put its hint on screen (every frame from questTick, and on the press). */
function scanActions() {
  if (!quests) return;
  actions.enabled = mode === 'play' && hero.alive && !paused && !opening.active && !naval.busy;
  const o = actions.scan(player.object.position, _fwd.set(Math.sin(player.yaw), 0, Math.cos(player.yaw)));
  const extra = traverse.note ? `<span class="ai">· ${traverse.note}</span>` : '';
  quests.actionHint = o ? `<span class="act">${actionKey()}<span class="ai">${ACT_ICON[o.kind] ?? '◆'}</span><span>${o.label}</span>${extra}</span>` : null;
  if (o && o.label !== lastLabel) hintPulse();
  lastLabel = o?.label ?? '';
}
/** At the oar: what rows and steers, on the keys or the pad in use (the hint line while riding, the first-time card). */
function boatControls() {
  const inputMode = getActiveInputMode();
  const useXboxGlyphs = inputMode === 'gamepad' || inputMode === 'touch' || document.documentElement.classList.contains('pad');
  return useXboxGlyphs
    ? 'LS ↑ row · LS ↓ back water · LS ← → steer · RB step ashore at a landing'
    : `W row · S back water · A / D steer · Shift pull hard · ${inputName(binds.map.grab[0] ?? 'KeyG')} step ashore at a landing`;
}
let oarTold = false;
function oarTip() {
  if (oarTold || rafts.riding < 0 || mode !== 'play') return;
  oarTold = true;
  card('At the oar', boatControls());
}
function hintPulse() { const el = $('qHint'); el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
// ── The story's pulse: the shrine and camp, the Guiding Petals, Haru's calls, the adaptive score, the narrator's help ──
let quietT = 0, wasFighting = false;
function callGuide() {
  if (mode !== 'play') return;
  if (!shrine.blessed) { card('The way is unclear', 'Open the map, or follow the mark on the compass'); say('n-hint-lost', 1); return; }
  if (guide.show(quests.target(), 16)) { sfx('relic', 0.6); say('n-hint-petals', 1); }
  else card('The petals rest', 'Nothing to follow just now');
}
function storyTick(dt: number, engagedN: number) {
  shrine.update(dt);
  campsTick(dt);
  guide.update(dt, player.object.position, guide.showing ? quests.target() : null);
  if (mode !== 'play') return;
  const fighting = engagedN > 0;
  if (fighting && !wasFighting) say(['h-fight-1', 'h-fight-2', 'h-fight-3'][(Math.random() * 3) | 0], 0);
  if (!fighting && wasFighting && !enemies.some((m) => m.alive && m.object.position.distanceTo(player.object.position) < 30)) say('h-clear', 0);
  wasFighting = fighting;
  quietT = fighting ? 0 : quietT + dt;
  // the blessing: wounds close once the fighting stops
  if (shrine.blessed && quietT > 4 && hero.alive) hero.hp = Math.min(hero.maxHp, hero.hp + 3 * dt);
  const pp = player.object.position;
  const bossNear = [...bossMobs].some((m) => m.alive && m.object.position.distanceTo(pp) < 26);
  music.tension(engagedN, hero.hp / hero.maxHp, dt);
  music.want(bossNear ? 'boss' : fighting ? 'combat' : pp.distanceTo(shrine.centre) < 24 ? 'shrine' : 'explore', dt);
  // stuck a while with nothing to fight: the narrator points the way (and the petals, once granted)
  if (!fighting && !voice.speaking && quests.stall > 75) { say(quests.hint(), 1); quests.stall = -30; if (shrine.blessed) guide.show(quests.target(), 12); }
}
// ── The map (worldMap.ts, places.ts): M opens it; drawn from the live world, labelled from cityPlaces() ─────────
const worldMap = new WorldMap({
  heightAt: world.heightAt, water: world.water, footprints: world.footprints, road: roadX, roadSpan: [-470, OTSU.otemonZ], trees: world.treeSpots, extraRoads: [castleRoadPoints()],
  places: () => cityPlaces({ ...qSpots, landings: world.landings, rafts: world.rafts, bridges: world.bridges, river: world.river }),
  live: {
    hero: () => ({ x: player.object.position.x, z: player.object.position.z, yaw: player.yaw }),
    rafts: () => rafts.list.map((r, i) => ({ x: r.pos.x, z: r.pos.z, yaw: r.yaw, riding: i === rafts.riding })),
    quests: () => quests.mapPoints(),
  },
});
function questTick(dt: number) {
  quests.update(dt);
  // the shut gate: nobody passes until it opens (then the leaves swing in over a second and a half)
  const g = world.otsu.spots.otemon, p = player.object.position;
  if (!gateOpen && p.z > g.z - 1.4 && p.z < g.z + 2.5 && Math.abs(p.x - g.x) < 4.2) p.z = g.z - 1.4;
  // at the barred gate, say why it's barred and who holds the way in
  quests.note = !gateOpen && p.distanceTo(g) < 10
    ? { text: quests.get('main')?.vars.seal === 1 ? "The castle gate — show the magistrate's seal" : "The castle gate is barred — Magistrate Kuroda's seal opens it", at: world.otsu.spots.magistrate.yard }
    : null;
  // what the Action button can do is the hint (scanActions); these notes are for what it can't
  if ((landCheckT -= dt) <= 0) { landCheckT = 0.3; landOk = rafts.riding >= 0 && !!rafts.landing(); }
  if (!quests.note) {
    quests.note = rafts.riding >= 0 && !landOk ? { text: boatControls(), at: null }
      : player.swimming ? { text: 'Swim to a landing or a low bank to climb out', at: null } : null;
  }
  scanActions();
  oarTip();
  if (kannuki) kannuki.visible = !gateOpen;
  if (gateOpen && gateT < 1) { gateT = Math.min(1, gateT + dt / 1.5); const k = gateT * gateT * (3 - 2 * gateT); for (const l of gateLeaves) l.rotation.y = l.userData.side * k * Math.PI * 0.46; }
}
/** Dev: a camera the loop re-applies every frame (WebGPU captures read the last presented frame). */
let camHold: (() => void) | null = null;
(window as unknown as Record<string, unknown>).eraclash3d = {
  hold(f: (() => void) | null) { camHold = f; },
  townsfolk, get quests() { return quests; }, get gateOpen() { return gateOpen; },
  /** Dev: one of each Era Clash tree variant in a row on the beach, for tuning (returns the lineup's centre). */
  treeLab(species = ['umbrella', 'cherry'], size = 9) {
    scene.getObjectByName('treeLab')?.removeFromParent();
    const lab = new THREE.Group(); lab.name = 'treeLab'; scene.add(lab);
    const F = world.forest as unknown as { variants: { species: string; bark: THREE.BufferGeometry; leaves: THREE.BufferGeometry | null }[]; group: THREE.Group };
    const vs = F.variants.filter((v) => species.includes(v.species));
    vs.forEach((v, i) => {
      for (const geo of [v.bark, v.leaves]) {
        if (!geo) continue;
        const src = F.group.children.find((m) => (m as THREE.Mesh).geometry === geo && ((m as THREE.Mesh).material as THREE.Material).colorWrite !== false) as THREE.Mesh | undefined;
        if (!src) continue;
        const m = new THREE.Mesh(geo, src.material); m.scale.setScalar(size);
        const x = -((vs.length - 1) * size) / 2 + i * size + 2, z = -68; m.position.set(x, world.heightAt(x, z), z); lab.add(m);
      }
    });
    return new THREE.Vector3(2, world.heightAt(2, -68), -68);
  },
  get climate() { return climate; }, dayLabel, kick, THREE, renderer, perf: () => ({ fpsText: document.getElementById('fps')?.textContent, frameEma, internalH, quality, msaa: MSAA, tier: tierChoice.tier, packageHits: resolver?.hits() ?? 0, lock30, frameTarget, gpuMs: dynres?.gpuMs ?? null, workMs: pacer.workMs, vsync: pacer.vsync }),
  pause(p: boolean) { setPaused(p); },
  get bundles() { return worldBundles; }, get plajah() { return plajah; },
  get state() { return { mode, section, hero: { ...hero }, enemies: enemies.map((m) => ({ k: m.kind, hp: Math.round(m.hp), alive: m.alive, st: m.state })), allies: allies.map((a) => ({ hp: Math.round(a.hp), st: a.state })), pos: player.object.position.toArray().map((n) => +n.toFixed(1)) }; },
  begin() { prologue.requestEnter({ continueSaved: false, skipOpening: params.get('opening') === '0' }); },
  opening, pad, get naval() { return naval; }, get actions() { return actions; }, get traverse() { return traverse; },
  simulate(seconds: number, held: string[] = []) { held.forEach((k) => player.keys.add(k)); for (let t = 0; t < seconds; t += 1 / 30) tick(1 / 30); held.forEach((k) => player.keys.delete(k)); return (this as unknown as { state: unknown }).state; },
  soft, softFrame, useCapture, mocapMoves, collision, speed: { still, shadowStride, onePass, town },
  strike, superMove, roll, grabOrThrow, props, villagers, setStance, binds, spawnFoe, lockedOn: () => lock, player, camera, scene, world, enemies, allies, strikeLog,
  warp(z: number) { const x = roadX(z); player.teleport(new THREE.Vector3(x, world.heightAt(x, z), z), 0); allies.forEach((a, i) => a.object.position.set(x + (i ? 2 : -2), world.heightAt(x, z), z - 2)); },
  worldMap, rafts, get hero() { return hero; }, shrine, camps, spirit, guide, voice, music, callGuide,
  /** Dev: run the kill-cam on the nearest living foe (or set the impact pulse). */
  killCam() { const v = enemies.find((e) => e.alive) ?? enemies[0]; if (v) killCam(v); return !!v; }, fightLook,
  /** Dev: the clocks that bend time in a fight (filmstrip diagnosis). */
  get timing() { return { simTime, slowmo, hitstop, killCamT, telling: !!telling, paused, haruAct: haru?.acting ? `${haru.acting.name} ${haru.acting.t.toFixed(2)}/${haru.acting.dur.toFixed(2)}` : '' }; },
  /** Dev: write docs/era-clash-3d-map.png + .md from the running game (the vite dev server saves them). */
  async mapDoc() {
    const places = cityPlaces({ ...qSpots, landings: world.landings, rafts: world.rafts, bridges: world.bridges, river: world.river }).filter((p) => p.kind !== 'travel' && p.kind !== 'quest');
    const near = (v: THREE.Vector3) => places.reduce((b, p) => (Math.hypot(p.x - v.x, p.z - v.z) < Math.hypot(b.x - v.x, b.z - v.z) ? p : b)).name;
    const quests2 = quests.route().map((q) => ({ title: `${q.main ? '◆' : '◇'} ${q.title}`, where: [...new Set(q.at.map(near))].join(' → ') || 'across the town (no single place)' }));
    const { png, md } = worldMap.exportDoc({ quests: quests2, planned: PLANNED });
    await fetch('/__mapdoc?f=png', { method: 'POST', body: png });
    await fetch('/__mapdoc?f=md', { method: 'POST', body: md });
    return { pngBytes: png.length, md: md.length };
  },
  /**
   * Dev: a filmstrip of a move for review. The live loop stands still; the game is stepped at a fixed 30 fps from
   * `act(frame)` (called each step: e.g. (f) => f === 0 && strike('blade')), every `every`-th frame rendered and kept, and the grid saved to review/<name>
   * by the dev server. Independent of the frame rate, so a slow GPU still shows every pose.
   */
  async film(name: string, act: (frame: number) => void, o: { frames?: number; every?: number; w?: number; cols?: number } = {}) {
    const n = o.frames ?? 18, every = o.every ?? 2, W = o.w ?? 360, cols = o.cols ?? 6, dt = 1 / 30;
    filming = true;
    try {
      const shots: HTMLImageElement[] = [];
      for (let f = 0; f < n * every; f++) {
        act(f);   // frame 0 starts the move; later frames can press on (combos)
        tick(dt); camHold?.(); killCamFrame(dt); softFrame(dt); world.forest.cull(camera); emptySkip.tick(dt); charLod?.tick(dt);
        if (f % every) continue;
        post.pipeline.render();
        // read the canvas only once this frame is on it: queued GPU work done and the frame presented
        await (renderer.backend as unknown as { device?: GPUDevice }).device?.queue.onSubmittedWorkDone();
        await new Promise((r) => requestAnimationFrame(r));
        const img = new Image(); img.src = renderer.domElement.toDataURL('image/jpeg', 0.8); await img.decode(); shots.push(img);
      }
      const H = Math.round((W * shots[0].height) / shots[0].width), c = document.createElement('canvas');
      c.width = W * cols; c.height = H * Math.ceil(shots.length / cols);
      const g = c.getContext('2d')!;
      g.font = '15px sans-serif';
      shots.forEach((im, i) => {
        const x = (i % cols) * W, y = ((i / cols) | 0) * H;
        g.drawImage(im, x, y, W, H);
        g.fillStyle = '#000a'; g.fillRect(x, y, 64, 22); g.fillStyle = '#fff'; g.fillText(`${Math.round(i * every * dt * 1000)} ms`, x + 5, y + 16);
      });
      await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: c.toDataURL('image/jpeg', 0.85) }).catch(() => {});
      return shots.length;
    } finally { filming = false; clock.getDelta(); }
  },
  /**
   * Dev: pre-render Sayo's in-engine opening (the thirteen I-beats, as ?intro=compare plays them) to H.264 clips,
   * film/engine/E01…E13.mp4, each exactly as long as its Flow clip, for the side-by-side to play back instead of the
   * live engine. The live loop stands still; the world is stepped at a fixed `fps`, so a slow frame never shows, and
   * each frame is rendered at w×h at full internal resolution. Clips go to the clip receiver (D:/plajah-tmp/sayo-rig/
   * recvClip.cjs, :4399). `beats`: 0-based beat indices (all 13 by default).
   */
  async renderOpening(o: { fps?: number; w?: number; h?: number; kbps?: number; beats?: number[]; to?: string } = {}) {
    const fps = o.fps ?? 24, W = o.w ?? 1920, H = o.h ?? 1080, dt = 1 / fps, to = o.to ?? 'http://127.0.0.1:4399/';
    const beats = o.beats ?? Array.from({ length: 13 }, (_, i) => i);
    await stage1GpuReady;
    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
    // each beat as long as its Flow clip (I01…I13), so the two halves cut together
    const durs = await Promise.all(Array.from({ length: 13 }, (_, i) => new Promise<number>((res) => {
      const v = document.createElement('video'); v.preload = 'metadata';
      v.onloadedmetadata = () => res(v.duration || 8); v.onerror = () => res(8);
      v.src = `/games/era-clash/3d/assets/film/I${String(i + 1).padStart(2, '0')}.mp4`;
    })));
    filming = true;
    const pr = renderer.getPixelRatio();
    renderer.setPixelRatio(1); renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    post.setInternalScale(1);
    // the WebGPU canvas only holds its frame until the task ends: copy it to a 2D canvas in the same task as the render
    const grab = document.createElement('canvas'); grab.width = W; grab.height = H;
    const gg = grab.getContext('2d', { alpha: false })!;
    const made: Record<string, number> = {};
    try {
      void opening.play({ follow: { from: beats[0], dur: durs[beats[0]] } });
      for (let k = 0; k < 3600 && !opening.active; k++) await new Promise((r) => setTimeout(r, 100));
      if (!opening.active) throw new Error('the opening did not start');
      for (const i of beats) {
        opening.followBeat(i, durs[i]);
        const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });
        let failed: unknown = null;
        const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { failed = e; } });
        enc.configure({ codec: 'avc1.640028', width: W, height: H, bitrate: (o.kbps ?? 5000) * 1000, framerate: fps, latencyMode: 'quality' });
        const n = Math.round(durs[i] * fps);
        for (let f = 0; f < n; f++) {
          updateWind(dt);
          if (!paused) applyClimate(dt);
          if (sunHeldOff) { sun.intensity = 0; hemi.intensity = 0.02; amb.intensity = 0.02; }
          kick.update(dt, camera);
          tick(dt);
          opening.frame(dt);
          tickCastRigs(scene, dt);   // the rig cast's face, soft body and cloth wind in the film too
          if (sunFocus) { sun.target.position.copy(sunFocus); sun.position.copy(sunFocus).addScaledVector(sunDir, 280); }
          softFrame(dt); world.forest.cull(camera); emptySkip.tick(dt); charLod?.tick(dt);
          post.pipeline.render();
          gg.drawImage(renderer.domElement, 0, 0, W, H);
          const frame = new VideoFrame(grab, { timestamp: Math.round((f * 1e6) / fps), duration: Math.round(1e6 / fps) });
          enc.encode(frame, { keyFrame: f % (fps * 2) === 0 });
          frame.close();
          while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 5));
          if (failed) throw failed;
        }
        await enc.flush(); enc.close(); muxer.finalize();
        const name = `E${String(i + 1).padStart(2, '0')}.mp4`;
        const buf = (muxer.target as InstanceType<typeof ArrayBufferTarget>).buffer;
        await fetch(to + name, { method: 'POST', body: buf });
        made[name] = buf.byteLength;
        console.info('[eraclash3d] rendered', name, n, 'frames', buf.byteLength, 'bytes');
      }
    } finally {
      opening.skip();
      renderer.setPixelRatio(pr); resize(); applyRes();
      filming = false; clock.getDelta();
    }
    return made;
  },
  async capture(name: string) {
    post.pipeline.render();
    const url = renderer.domElement.toDataURL('image/jpeg', 0.88);
    await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: url }).catch(() => {});
    return url.length;
  },
};

// If the player already skipped the Read Prologue while bootCampaign was initializing, hand off immediately!
if (prologue.enterRequested) void enter(prologue.enterRequested);

return { enter };
}
