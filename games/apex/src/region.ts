// Region terrain viewer: height field + satellite albedo + circuits, for design review.
import * as THREE from 'three';
import * as THREE_GPU from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createPlaykitPostPipeline, type PlaykitPostHandle, type PlaykitLutPreset } from '../../../playkit/render/unifiedPost';
import { PlaykitSceneLightingController } from '../../../playkit/render/liveLighting';
import { PlaykitDesktopUltraBridge } from '../../../playkit/platform/bridge';
import { createThreeSceneSyncAdapter } from '../../../playkit/render/threeSceneSyncAdapter';
import {
  createApexFacadeTslMaterial,
  createApexGlassTslMaterial,
  createApexUsRoadTslMaterial,
  createApexReflectorTslMaterial,
  setApexAsphaltNormalMap,
  sanitizeGeometryForWebGPU,
  sanitizeObjectForWebGPU,
} from './tsl/apexMaterialsTsl';
import {
  createApexCirrusTslMaterial,
  createApexIronportTerrainTslMaterial,
  createApexTreeCardLodTslMaterial,
  type ApexIronportTerrainTslHandle,
} from './tsl/worldTsl';
import { createApexPostStage, type ApexPostStageHandle } from './tsl/apexPostTsl';
import { upgradeCarRigToWebGPU } from './tsl/apexWebGpuAdapter';
import { initRegionTslContext, isRegionWebGpuRequested } from './tsl/webgpuRuntime';
import { setHeadBeamDarkness } from './tsl/headBeamTsl';
import { ApexSocialHud } from './apexSocialHud';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GpuTextureLoader, getKtx2Diagnostics, initKTX2, ktxReadyPromise } from './ktx2';
import { findPackage, installResolver, makeResolver, type ActivePackage } from '../../../services/gamePackages/assetResolver';
import {
  applyMobilePerfMode,
  bindFullscreenButton,
  classifySiliconProfile,
  computeAdaptiveFov,
  computeBudgetedPixelRatio,
  detectMobileBrowserClient,
  getMobilePerfMode,
  installMobileViewportStandard,
  PlajahAndroidRuntimeBridge,
  readInjectedAndroidHardware,
  setMobilePerfMode,
  ThermalFrameGovernor,
  toggleGameFullscreen,
  type MobileFirstProfile,
  type MobilePerfMode,
} from '../../../playkit/platform/mobileStandard';
import { PlaykitNpuRuntime } from '../../../playkit/platform/npuRuntime';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { CarProbe, type CarProbeGpuKit } from './carProbe';
import { TreeOcclusion, grassBlocks } from './treeOcclusion';
import { MatrixFreezer } from './matrixFreeze';
import { superiorRangeLap, escarpmentLap } from './superiorLap';
import { carvePads, type Pad } from './pads';
import { groundU, loadGroundArrays } from './groundArrays';
import { buildYards, type YardData } from './yards';
import { buildTrench, type TrenchLine } from './trench';
import { StreetBounce } from '../../../playkit/lighting/streetBounce';
import { AdaptedExposure } from '../../../playkit/render/adaptedExposure';
import { createDirectionalBounce } from '../../../playkit/render/liveLighting';
import { CITY_SEED_LEVELS, CITY_SEED_STEP, CityBatches, CityCellBatches, type CityPart } from './cityBatch';
import { ASSET_BLOCK, buildProceduralBlock, pickProceduralItems, type ProceduralBlock } from './proceduralBlock';
import { CityBroadcastLights, type BroadcastLeaderEntry } from './cityBroadcastLights';
import { IronportSignatureTowers } from './ironportSignatureTowers';
import { patchFacadeMasonry, patchGlassInterior, patchPunchedInterior, type FacadeV4Maps } from './buildingShaders';
import { makeSovereign, discLight } from './car';
import { createXray, type XrayView } from './xrayView';
import { makeRivalCar, type RivalCarVariant } from './rivalCars';
import { createMenuStack, stackForTag, type MapAt, type MapPoint } from './menuStack';
import { createQuickMenu } from './ui/quickMenu';
import { RoadHaptics, type WheelSample, type HapticSurface } from './roadHaptics';
import { lapsFor, lapInfoFromBrief, defaultLaps, saveLaps, savedLaps, MAX_LAPS } from './raceLaps';
import { createMenuAvatar } from './menuAvatar';
import { statValue } from './garage/objectives';
import { garage, cloud, activeSpec, hasCar, RunTracker, PathProgress, refParSec, showBanner, showCard, showRaceResultsOverlay, DeliveryGame, makeSpots, TIER_LIST, type RaceFinishStanding } from './garageGame';
import { CAR_BY_ID, stockSpec } from './garage/catalog';
import { medalFor } from './garage/progress';
import { smoothClosedPath } from './circuitSmooth';
import { cornerSpans, kerbStrip, mergeSpans, type KerbGeo } from './kerbs';
import { PhotoMode } from './photo';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { hasScanCar, loadScanCarById, loadScanOpponentCar, prebuildRaceOpponents, RACE_OPPONENT_SCAN_IDS, TRAFFIC_SCAN_IDS } from './scancar';
import { createDebris, type CarKit, type Debris } from './carKit';
import { Sparks, simCrashFor, simCrashPeek, repairCar, hitEnergy, type CrashMode } from './crashFx';
import {
  Replay,
  REPLAY_FLAG_AIRBORNE,
  REPLAY_FLAG_DRIFT,
  REPLAY_FLAG_HEADLIGHTS,
  REPLAY_FLAG_TUNNEL,
  type ReplayEnvHooks,
} from './broadcastReplay';
import { makeBarrierQuery, type BarrierQuery } from './barrierLine';
import { createApexRegionBridge } from './tsl/regionWebGpuBridge';
import { createCarState, stepCarPhysics, setWorldBounds, type CarState, type CarInput } from './physics';
import { DRIVE_PRESETS, NO_ASSISTS, stepCarDynamics, type DynAssists } from './vehicleDynamics';
import { CARS, type CarSpec } from './manufacturers';
import { GameAudio, type NearbyVehicleAudioSample } from './audio';
import { Sky } from './sky';
import { WaterSurface } from './water';
import { ApexWater } from './waterPhysics';
import { DriveInput } from './inputs';
import { TrackKit } from './trackkit';
import { buildPinewoodRallyCircuit } from './circuits/pinewoodRally';
import { buildCliffRacewayCircuit } from './circuits/cliffRaceway';
import { carveCliffRaceway, designCliffTrack, indexTrack, cliffSurface, TRACK_HALF, TUNNEL_CUT, type TrackDesign, type TrackIndex } from './circuits/cliffTrack';
import { alignCountryRoads, auditRoads, profileNear } from './countryRoadDesign';
import { buildCountryScenes, carveCreek, creekLine, CREEK_WATER_HALF, type CountryScenes, type RoadNetwork, type Shoreline, carveShoreline } from './countryScenes';
import { buildRuralOpenWorldDetail } from './ruralDetail';
import { activateRuralOmniTextures } from './library/kit';
import { buildCityExpansion } from './cityExpansion';
import { buildCoastalWorld } from './coastalWorld';
import { buildRiverfrontWorld } from './riverfrontWorld';
import { buildRuralRoadNetwork, buildRuralTownPads, buildRuralTowns, nearRuralTown, RURAL_TOWNS, worldLinesFrom } from './ruralTownsAndRoads';
import { lastRuralNetwork } from './ruralTownPlan';
import { repairNetwork, type RepairRoad } from './civil/networkRepair';
import { cutAtDeep, downtownJoins, structureSpans, trimCityAtTrench } from './civil/trenchCut';
import { auditNetwork, auditSummary, type NetDestination, type NetRoad } from './civil/networkAudit';
import { destinationsFrom, finalNetwork, mapKind } from './civil/finalNetwork';
import { regradeCityStreets } from './civil/cityRegrade';
import { buildRiverBridges, carveRiverReaches, routeOverBridges, gradeFromFoot, bridgeCorridors } from './riverBridges';
import {
  gradeRoads,
  corridor,
  sanitizeRoadPolyline,
  softenTrackBermApron,
  type GradeRoad,
  type GradeClass,
  type GradeFix,
  type SanitizeStats,
} from './roadGrade';
import { auditRoadEdges, type EdgeRoad } from './civil/edgeAudit';
import { planVerges, vergeSection } from './civil/roadVerge';
import { planCurveSigns, auditCurves, type SharpCurve } from './civil/curveSigns';
import { joinRoadEnds, type JoinRoad } from './civil/roadJoin';
import { curveSignMeshes, type PlacedSign } from './curveSignMeshes';
import { roadLineIndex, layRailRuns, auditRails, type InsideRoad, type RoadLine, type RailPoint } from './civil/guardrail';
import { carveScenicRoads, buildScenicRoads, scenicCorridors, railIndex, railPenetration, railMeshes, type ScenicRoad, type RailSeg } from './scenicRoads';
import { createMapEditor, ROAD_STYLE, type RoadKind, type UserMap } from './mapEditor';
import { CompetitionEngine, AI_LEVELS, currentAiLevel, type AiLevel } from './racingAI';
import { raceFieldIds, rivalSpec } from './raceField';
import { carPi } from './garage/build';
import { TrafficManager, OpenWorldChallengeManager, type FestivalData } from './openWorldEvents';
import { buildFestival } from './festival';
import { createFestProgress, type FestProgress } from './festProgress';
import { createFestMap, type MapRoad } from './festMap';
import { HOSTS } from '../../../services/onair/hosts';
import { BroadcastIntro, type IntroGridCar } from './broadcast/introDirector';   // broadcast intro
import { buildPitRoad, pitSection, pitFootprint, planPitRoad, type PitPlan, type PitRoad } from './pitRoad';   // circuit pit road (the intro's garage shot)
import { RACE_DAY_ANCHOR, radioHost, type IntroFormat } from './broadcast/introScript';   // broadcast intro
import { cleanDriverName, requestPlajahName, resolveDriverName } from './broadcast/driverName';   // broadcast intro
import { onAirNow } from '../../../services/onair/station';
import { CopsAndRobbersMode, type PursuitRoleChoice } from './copsAndRobbers';
import { OnlineSessionManager } from './onlineMultiplayer';
import { openOnlineMultiplayerHub, openOnlineRaceLobby } from './onlineLobby';
import { RealtimeClient } from '../../../services/realtime/client';
import { SpatialCuller, runWithConcurrency, populateTiledTerrain, populateTerrainLOD, detectInitialTier, detectWebGpuTierAsync, TIER_CONFIGS, tierConfigForProfile, type PerfTier } from './enginePerf';
import { harborDetail } from './harborDetail';
import { duneDetail } from './duneDetail';
import { Venues, type VenueData, type VenueEvent } from './venues';
import { DerbyGame } from './venues/derbyGame';
import { buildCrushableRival, Crushable, ShrapnelView, poseFromBody } from './destruction/derbyFx';
import { LaserTagGame, JAM_T } from './venues/laserTag';
import { LaserFx } from './venues/laserFx';
import { Fishing } from './fishing/fishingFx';
import { loadLife, dayIndex, type LifeSim } from './life';
import { LifeUi } from './life/lifeUi';
import { Interiors } from './interiors/interiorFx';
import { Hoops, type Roster } from './sports/basketballFx';
import { COURT as HOOP_COURT } from './sports/basketball';
import { HuntFx } from './hunting/huntFx';
import { Mountains } from './mountain/mountainFx';
import { SkateParks, type SkateSite } from './skate/skateFx';
import { carveHiddenRoads, planHiddenRoads, type HiddenRoad } from './secrets/hiddenRoads';
import { HiddenRoads } from './secrets/hiddenRoadsFx';
import { SaltMine } from './mine/mineFx';
import { DEPTH as MINE_DEPTH } from './mine/saltMine';
import { tunnelRenderCfg, tunnelDaylight, tunnelDepth, inTunnelCut, inTunnelTube, updateTunnels, TunnelEye, tunnelRoadVariants, registerTunnelFootprint } from './tunnelKit';
import type { Habitat as HuntHabitat } from './hunting/hunt';
import type { Habitat } from './fishing/species';
import { TruckPull } from './venues/truckPull';
import { makeWorldRig, worldVehicleSpec, VEHICLE_LABEL, type VehicleKind } from './worldVehicles';
import { loadVehicleModel, type VehicleModel } from './vehicleModels';
import { speedFeel, speedView, VIEW_NAMES, VIEW_COUNT, SPEED_FEEL_CLASSIC } from './speedFeel';
import { Wild, type WildData } from './wild';
import { Walker } from './wild/onFoot';
import { GridDirector } from './gridDirector';
import { gridDriverFace, seatPlayerAvatar, updatePlayerDriver } from './avatar/playerAvatar';
import { Air } from './air';
import { FlightHud } from './air/flightHud';
import type { AirfieldSpec } from './air/airfield';
import { Satnav } from './gps/gps';
import { SatnavUi, type Place } from './gps/gpsUi';
import type { RoadInput, RoadClass } from './sim/network';
import { Vegetation } from './vegetation';
import { buildIndustrialCircuit, buildJerseyBarrierRibbon, concreteBarrierMaterial, carveCourseFormation, carveIndustrialCutting, industrialProfile, type GradeFeature } from './industrialCircuit';
import { bulkWarehouse, containerBlock, logisticsCentre, quayCrane, railTrack, storageTank, wagon } from './library/industrial';
import { cargoShip, floodMast, fuseInstances, mooringBollard, reachStacker, rtgCrane, straddleCarrier, tugboat, yardTractor } from './library/port';
import { WorldCollisionAndBreakables } from './worldPhysicsProps';
import { buildIronworksDistrict } from './ironworksDistrict';
import { buildSteelworks, inSteelClear, STEEL_MISFIT } from './steelworksDistrict';
import { auditIronworks } from './ironworksAudit';
import { catchFence } from './catchFence';
/** the Ironworks steelworks (src/steelworksDistrict.ts); `?ironworks=old` brings back the generic district for an A/B look */
const STEEL_ON = typeof location === 'undefined' || new URLSearchParams(location.search).get('ironworks') !== 'old';
import { preloadModelledPieces } from './library/modelled';
import { sharedPbrTex } from './library/kit';
import { buildCivicRiverfront, type CivicPlan } from './civicDistrict';
import { buildLuminaBridge, type LuminaBridge } from './lumina/bridge';
import { buildLuminaCity, type LuminaCity } from './lumina/skyline';
import { PLACES as LUMINA_PLACES } from './lumina/plan';
import { HERO_SCENES } from './heroScenes';
import { glassSelects } from './glassSelect';
import { buildParkingLots } from './parkingLots';
import { buildUtilities, type UtilitiesData } from './utilities';
import { mergeByMaterial, mergeStaticScenery } from './carBatch';
import { SimLayer, carveSim, planSim, type SimPlan } from './simLayer';
import { REF_SCENES, autumnLeaf, buildReferenceDressing, type RefDressing } from './referenceScenes';
import { buildTownSidewalks } from './townStreets';
import { buildParkedCars } from './parkedCars';
import { loadCarLibraryModels } from './carLibraryInstancer';
import { denseArea } from './sim/signals';
import { featuresToSim, type UserMapData } from './sim/data';
import { levelCrossingPatches, overpassPatches, railCorridors } from './sim/rail';
import { clockText } from './sim/timetable';
import { layoutAirport, layoutHalcyon } from './sim/airport';
import { SUBSTATION as KIPT_SUBSTATION, CAMERA as KIPT_CAM, DRIVE_SPAWN as KIPT_SPAWN, KIPT, LABEL_AT as KIPT_AT, RUNWAYS as KIPT_RUNWAYS, landsideRoads as kiptRoads, landsideSites as kiptSites } from './sim/halcyon';
import { airportKeepOut, blocksAirfield, keepOut, routeAround, sdBox, type KeepBox, type KeepOut } from './sim/airfieldClear';
import { designAirfield } from './air/airfield';
import { buildPortDistrict, carvePlatform, inPort, type PortData } from './portDistrict';
import { regionJson, takeBootPrefetch } from './regionJson';
import { injectRoadPbr, roadUniforms, loadRoadPbr, loadPbr1K, roadRipples, createUsRoadTexture } from './roadpbr';
import { PASS_TILE_M } from './civil/passingZones';
import { buildWildlifeWorld, type WildlifeWorld } from './wildlifeWorld';
loadRoadPbr();
import { SprayFx, DustFx, puddleDepth, PUDDLE_GLSL } from './spray';
import { TreeField, cardLod } from './trees';
// EzTreeField (@dgreenheck/ez-tree) inlines ~4 MB of base64 bark/leaf images; lazy-loaded on first forest/streetscape build so the boot JS bundle stays lean!
import { GrassField } from './grass';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { AoPass } from './ao';
import { RacingLine, ChevronLine } from './racingline';
import { CSM } from 'three/addons/csm/CSM.js';
import { PlaykitSunShadowController } from '../../../playkit/render/csmShadows';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { ProbeGrid, ProbeGridSet } from './probeGrid';
import { GradePass, GAME_LENSES, GAME_LUTS, type GameLens } from './grade';
import { WeatherRig, WEATHERS, worstOf, forecastText } from './weather';
import { LensRain, LENS_RAIN_GLSL } from './lensRain';
import { WaterWake } from './waterWake';
import { DebrisFx, TyreMarks, LensDirt, BodyMud, WheelTrack, pavedWheel, looseWheel, LENS_DIRT_GLSL, type FxTier, type LooseSurface } from './surfaceFx';
import { RacingHud, type MapLandmark, type MapOpponent, type MapRoadLayer } from './racingHud';
import { WetRoad, waterContact } from './wetRoad';
import { BlackGuard } from './blackGuard';
import { FrameKeys } from './frameKeys';
import { racingBudget, frameWindow, FrameProfiler, gpuPreference, governorFrameMs } from './performance';
import { InstanceVisibility, CityVisibility } from './instanceVisibility';
import { Atmosphere } from './atmosphere';
// Opt-in A/B experiment; default renderer and Gemini's performance controls are unchanged.
const atmosphere = new URLSearchParams(location.search).get('atmosphere') === '1' ? new Atmosphere() : null;
// driving model for the player's car (Settings > Driving): Classic (the original arcade step, physics.ts), or the tyre model (vehicleDynamics.ts) as Arcade or
// Simulation. ?physics=classic|arcade|sim overrides the setting for one session; &assists=off drives the tyre model with no help at all.
type DriveModel = 'classic' | 'arcade' | 'simulation';
const PHYSICS_URL: DriveModel | null = (() => { try { const q = new URLSearchParams(location.search).get('physics'); return q === 'sim' || q === 'simulation' ? 'simulation' : q === 'arcade' || q === 'classic' ? q : null; } catch { return null; } })();
const ASSISTS_OFF_URL = (() => { try { return new URLSearchParams(location.search).get('assists') === 'off'; } catch { return false; } })();
const cityVisibility = new CityVisibility();
const lensRain = new LensRain();
const lensDirtU = { tLensDirt: { value: null as THREE.Texture | null }, uLensDirtOn: { value: 0 } };   // the lens's dust film and splats (surfaceFx.ts)
const roadWater = new WetRoad();
import type { SurfaceType } from './world';
import { GRID } from './grid';
import { PlaykitRegistry } from '../../../playkit/core/registry';
import { APEX_SUPERCAR_VEHICLE_CONFIG } from '../../../playkit/adapters/verticalAdapters';
import { ClusteredLightManager } from '../../../playkit/render/clusteredLights';
import { PK_WEBGL_GI_PARS, buildPlaykitGiInjectGlsl, patchPointLightVisibilitySkip } from '../../../playkit/render/webglLighting';
import { Fsr1WebGLPass } from '../../../playkit/render/fsr1Webgl';
import { ApexPlaykitLighting } from './apexLighting';
import { createPlaythroughKit } from '../../../playkit/playthrough';
import { APEX_PLAYTHROUGH } from '../../../playkit/playthrough/scripts/apex';

// Playthrough tutorial + telemetry (playkit/playthrough, docs/GAME_TELEMETRY.md). region.html is the shipped page.
// the render backend three actually runs on: WebGPURenderer drops to its WebGL2 backend when the browser has no WebGPU device (set after init)
let apexBackend: 'webgpu' | 'webgl2-fallback' | 'webgl2' = 'webgl2';
const play = createPlaythroughKit({ game: 'apex-elohim', script: APEX_PLAYTHROUGH, build: 'web', mode: 'free_roam', perf: { tier: () => localStorage.getItem('apex.tier') ?? undefined, backend: () => apexBackend } });
let playCoachTried = false, playDriveM = 0, playDriveSec = 0;

const BASE = '/games/apex/region/';

interface PolyXZ { xz: number[][]; y?: number[] }
interface CircuitDef extends PolyXZ { name: string; kind: string; tunnel?: { from: number; to: number }; corners?: { n?: number; name: string; turn: number; x: number; z: number }[] }
interface RegionMeta {
  width: number; height: number; mpp: number;
  circuits: Record<string, CircuitDef>;
  river: PolyXZ; coastal_highway: PolyXZ; freeway: PolyXZ;
  places: { name: string; xz: number[] }[];
}

const view = document.getElementById('view') as HTMLElement;
const hud = document.getElementById('hud') as HTMLElement;
const msg = document.getElementById('msg') as HTMLElement;

// Signal to region.html's pre-module watchdog that region.ts loaded & began evaluating.
const apexBootHook = (window as unknown as { __apexBoot?: { mark?: (s: string) => void; reloadWebGl?: () => void } }).__apexBoot;
apexBootHook?.mark?.('module');
const bootPctEarly = document.getElementById('bootPct');
const bootFillEarly = document.getElementById('bootBarFill');
const bootStageEarly = document.getElementById('bootStage');
if (bootPctEarly && bootPctEarly.textContent?.trim() === '6%') {
  bootPctEarly.textContent = '7%';
  if (bootFillEarly) bootFillEarly.style.width = '7%';
  if (bootStageEarly) bootStageEarly.textContent = 'PREPARING GRAPHICS ENGINE';
}

let requestedGpu: WebGLPowerPreference = 'default';
try { requestedGpu = gpuPreference(new URLSearchParams(location.search).get('gpu') ?? localStorage.getItem('apex.gpu')); } catch { /* use browser default */ }
let USE_WEBGPU = isRegionWebGpuRequested();
const renderer: THREE.WebGLRenderer = (() => {
  if (USE_WEBGPU) {
    try {
      return new THREE_GPU.WebGPURenderer({
        antialias: false,
        powerPreference: requestedGpu === 'default' ? 'high-performance' : requestedGpu,
        trackTimestamp: location.search.includes('gputime=1'),        // GPU pass timing for cost A/Bs (renderer.resolveTimestampsAsync); off for players
      }) as unknown as THREE.WebGLRenderer;
    } catch (err) {
      console.error('[apex-webgpu] constructor failed, falling back to WebGL2:', err);
      USE_WEBGPU = false;
    }
  }
  return new THREE.WebGLRenderer({ antialias: false, powerPreference: requestedGpu });
})();
renderer.setPixelRatio(Math.min(devicePixelRatio, USE_WEBGPU ? 1.0 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
if (!USE_WEBGPU) {
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
}
view.appendChild(renderer.domElement);
const frameProfiler = new FrameProfiler(renderer);
// WebGPU: live driving keeps Playkit SSR + the sky PMREM (a per-frame cube capture hitched mid/low GPUs); the probe runs only while a replay plays,
// so the replayed cars reflect the trees, walls and road around them instead of a fixed sky
const carProbe: CarProbe | null = USE_WEBGPU
  ? new CarProbe(renderer, 128, { CubeRenderTarget: THREE_GPU.CubeRenderTarget as unknown as CarProbeGpuKit['CubeRenderTarget'], PMREMGenerator: THREE_GPU.PMREMGenerator as unknown as CarProbeGpuKit['PMREMGenerator'] }, 240)
  : new CarProbe(renderer);
if (carProbe && USE_WEBGPU) carProbe.active = false;
// north-star pillar 1 (docs/apex-elohim/north-star.md): on the high tier the probe also runs while driving. ?liveprobe=0 = the old sky-only paint (the A/B)
const IN_DESKTOP_APP = (() => {
  const has = (w: Window | null) => { try { const a = w as unknown as { __PLAJAH_WINUI__?: unknown; chrome?: { webview?: unknown } }; return Boolean(a?.__PLAJAH_WINUI__ || a?.chrome?.webview); } catch { return false; } };
  return has(window) || has(window.top);
})();
let liveProbeOn = !location.search.includes('liveprobe=0');
let liveProbeForce = location.search.includes('liveprobe=1');
// north-star "hero block" (docs/apex-elohim/north-star.md section 7): the high tier's daylight look, each part behind its own ?flag=0 switch.
// light: sun-dominant (less hemi, sky IBL and SH9 GI fill); shadow: 4096 map fitted ahead of the camera; grade: neutral (no LUT, vibrance or warm curve);
// aa: TRAA in place of FXAA; tex: world-scale PBR on city facades, sidewalks and streets.
const HERO = {
  light: !location.search.includes('herolight=0'), shadow: !location.search.includes('heroshadow=0'), grade: !location.search.includes('herograde=0'),
  aa: !location.search.includes('heroaa=0'), tex: !location.search.includes('herotex=0'),
  // lighting round (FH6 bar): cascaded sun shadows on WebGPU. Opt-in (?herocsm=1): three cascades cost ~+270 ms render CPU on the gate's
  // CPU-bound frame and the cascades didn't draw at the hero spot yet (north-star.md section 8)
  csm: location.search.includes('herocsm=1'),
  // full-res sun-aware GTAO + screen-space contact shadows (under cars, kerbs, wall feet)
  ao: !location.search.includes('heroao=0'),
  // height fog + aerial perspective in the WebGPU post (the WebGL atmosphere pass's twin)
  fog: !location.search.includes('herofog=0'),
  // baked district probe grids (asset pipeline) override the live GI colours inside their blocks
  probes: !location.search.includes('heroprobes=0'),
  // tone map: ACES stays the default (it scored best against the SamG stills); ?herotone=agx or ?herotone=neutral to compare
  tone: ((): 'agx' | 'neutral' | 'aces' => { const v = new URLSearchParams(location.search).get('herotone'); return v === 'agx' ? 'agx' : v === 'neutral' ? 'neutral' : 'aces'; })(),
};
/** WebGPU cascaded sun shadows (high tier): three cascades of 2048 over 0-420 m, the near one a few metres deep and razor sharp */
let csmNode: CSMShadowNode | null = null;
/** exposure trim for the hero tone map (AgX rolls off brighter values harder than ACES, so it wants a little more exposure for the same mid-grey) */
let heroToneExp = 1;
const shotExposure = new AdaptedExposure();
const tunnelEye = new TunnelEye();                                                          // the exposure's own lag through a tunnel (tunnelKit.ts)
const adaptLight = !location.search.includes('adaptlight=0');
let exposureGain = 1;
let bakedBlockActive = false;
const _apFogCol = new THREE.Color(), _apSunCol = new THREE.Color();
/** district probe grids: games/apex/probes/index.json lists block base names ({ "blocks": ["oldtown-455", ...] }); a missing manifest is fine */
const probeGrids = new ProbeGridSet();
let probeGridOn = HERO.probes;
let streetBounce: StreetBounce | undefined;
const streetBands = new Float32Array(9).fill(1);
let streetActive = false;
if (HERO.probes) void StreetBounce.load(BASE + 'ironport-bounce')
  .then(grid => { streetBounce = grid; }).catch(e => console.warn('[Apex] using regional lighting', e));
if (HERO.probes) {
  const base = new URL('./probes/', location.href).href;
  fetch(base + 'index.json').then((r) => (r.ok ? r.json() : { blocks: [] })).then((m: { blocks?: string[] }) => Promise.all((m.blocks ?? []).map((b) => ProbeGrid.load(base + b).then((g) => probeGrids.add(g)).catch((e) => console.warn('[apex] probe grid', b, e)))))
    .catch(() => { /* no grids baked yet */ });
}
const _pgOne: [number, number, number] = [1, 1, 1];
const PG_HORIZON: [number, number, number][] = [[1, 0.15, 0], [-1, 0.15, 0], [0, 0.15, 1], [0, 0.15, -1]];
/** per GI colour: the controller's own value (base), what we last wrote, and the smoothed grid ratio */
const pgState = ['up', 'down', 'horizon'].map(() => ({ base: new THREE.Color(), wrote: new THREE.Color(), ratio: new THREE.Color(1, 1, 1), has: false }));
const _pgT = new THREE.Color();
/**
 * Inside a baked block, scale the GI controller's hemisphere colours (up, down, horizon) by grid / open-sky reference: canyons darken,
 * sunlit streets bounce warm, the open stays as tuned. The controller doesn't rewrite these colours every frame (only while its own probe
 * volume has probes), so keep the base we scaled from: if the uniform still holds what we wrote, the base is unchanged.
 */
function stepProbeGrids(dt: number, focus: THREE.Vector3): void {
  if (!probeGrids.count && !streetBounce) return;
  streetActive = !!streetBounce && probeGridOn && !mapMode && streetBounce.sample(focus.x, focus.z,
    (1 - curTod.nightK) * wx.cur.sun, streetBands);
  if (!streetActive) streetBands.fill(1);
  const hit = mapMode || !probeGridOn ? null : probeGrids.at(focus.x, focus.z);
  bakedBlockActive = !!hit || streetActive;
  const u = apexLighting.uniforms, k = 1 - Math.exp(-dt * 2.5), y = focus.y + 1.8;
  const dirs: [number, number, number][] = [[0, 1, 0], [0, -1, 0]];
  const unis = [u.uPkGiUpper.value, u.uPkGiLower.value, u.uPkGiHorizon.value];
  for (let i = 0; i < 3; i++) {
    const st = pgState[i], uni = unis[i];
    if (!st.has || !uni.equals(st.wrote)) st.base.copy(uni);         // the controller (or a tod/weather change) moved it: new base
    if (hit) {
      // horizon: the mean of the four horizontal compass directions (a fixed set, so the open-sky references cache)
      const ds = i === 2 ? PG_HORIZON : [dirs[i]];
      const e = [0, 0, 0], ref = [0, 0, 0];
      for (const d of ds) {
        const a = hit.grid.irradiance(focus.x, y, focus.z, d, _pgOne, _pgOne), r = hit.grid.reference(d);
        for (let c = 0; c < 3; c++) { e[c] += a[c]; ref[c] += r[c]; }
      }
      const w = hit.weight;
      _pgT.setRGB(1 + (Math.min(2, Math.max(0.2, e[0] / ref[0])) - 1) * w, 1 + (Math.min(2, Math.max(0.2, e[1] / ref[1])) - 1) * w, 1 + (Math.min(2, Math.max(0.2, e[2] / ref[2])) - 1) * w);
      // The four-layer reference grid wins in its core. Fade its rim into the street bake.
      _pgT.r += (streetBands[3*i] - 1) * (1-w);
      _pgT.g += (streetBands[3*i+1] - 1) * (1-w);
      _pgT.b += (streetBands[3*i+2] - 1) * (1-w);
    } else _pgT.fromArray(streetBands, 3*i);
    st.ratio.lerp(_pgT, k);
    uni.copy(st.base).multiply(st.ratio);
    st.wrote.copy(uni); st.has = true;
  }
}
let csmNodeTick = 0, csmNodeFov = 0, csmNodeNear = 0, csmNodeAspect = 0;
/** the cascades redraw on the sun map's own schedule (spatialCuller): the near cascade every time, the middle one every 2nd, the far one every 4th */
function stepCsmNode(): void {
  if (!csmNode || !csmNode.lights.length) return;
  if (camera.fov !== csmNodeFov || camera.near !== csmNodeNear || camera.aspect !== csmNodeAspect) {
    csmNodeFov = camera.fov; csmNodeNear = camera.near; csmNodeAspect = camera.aspect;
    csmNode.updateFrustums();
  }
  if (!sun.shadow.needsUpdate) return;
  sun.shadow.needsUpdate = false;                     // the sun's own map is never drawn with a custom shadow node: the flag would stay up for good
  const t = csmNodeTick++;
  csmNode.lights.forEach((l, i) => { const sh = (l as unknown as THREE.DirectionalLight).shadow; if (i === 0 || t % (i === 1 ? 2 : 4) === 0) sh.needsUpdate = true; });
}
let heroGiOn = false;
/** hero tex: metres per texture repeat for the shared facade sets, measured off the 2048 images (red brick: 11.5 courses of 75 mm in one tile) */
const HERO_TILE_M: Record<string, number> = {
  'red-brick': 0.9, 'weathered-brick': 0.9, 'orange-brick': 0.9, 'limestone': 1.6, 'white-marble': 1.8, 'granite': 1.6, 'terracotta': 1.2,
  'concrete-boardformed': 2.4, 'concrete-weathered': 3.0, 'white-stucco': 2.4, 'stone-rubble': 1.6,
};                   // regionViewer.liveProbe(on) switches it in a running page
const PROBE_WARM = !location.search.includes('probewarm=0');                     // ?probewarm=0: no background compile (the A/B for scripts/apex-replay-look.mjs)
if (carProbe) (window as unknown as { carProbe: CarProbe }).carProbe = carProbe;
queueMicrotask(() => { (window as unknown as { setTod: (k: string) => void }).setTod = (k: string) => setTimeOfDay(k); });   // review hook: daylight for looking at materials
if (!USE_WEBGPU) initKTX2(renderer);

const scene = new THREE.Scene();
// north-star gate: three's render() walks the whole scene graph (25k objects) for its world matrices on every scene render, and a frame has several:
// the main pass, the shadow map (rendered inside the main pass) and a car-probe face. Within one main render the matrices are already fresh, so the
// nested shadow render reuses them; a probe face reuses last frame's (a reflection a frame old). ?matdedupe=0 / regionViewer.matDedupe(on): the A/B.
let matDedupeOn = !location.search.includes('matdedupe=0');
let sceneMatrixMode: 'auto' | 'once' | 'skip' = 'auto', sceneMatrixDone = false;
{
  const sceneUpdateMatrixWorld = scene.updateMatrixWorld.bind(scene);
  scene.updateMatrixWorld = (force?: boolean): void => {
    if (force || sceneMatrixMode === 'auto') { sceneUpdateMatrixWorld(force); return; }
    if (sceneMatrixMode === 'skip' || sceneMatrixDone) return;
    sceneUpdateMatrixWorld(); sceneMatrixDone = true;
  };
}
/** run one scene render (or a chain that renders the scene several times) with the matrix walk deduplicated */
/**
 * A throw inside renderer.render skips its own clean-up: the call depth stays raised, and the render context, object functions, target and MRT stay those
 * of the pass that failed. Each later frame then got a render context it had never seen (the depth is part of the key), so every object built a new
 * render object, every frame, and none were freed: frames of seconds and a heap that only grew. Put the top-level state back.
 */
function resetRendererAfterThrow(): void {
  const r = renderer as unknown as { _callDepth?: number; _currentRenderContext?: unknown; _currentRenderObjectFunction?: unknown; _handleObjectFunction?: unknown; _renderObjectDirect?: unknown; setMRT?: (m: null) => void };
  r._callDepth = -1;
  r._currentRenderContext = null;
  r._currentRenderObjectFunction = null;
  r._handleObjectFunction = r._renderObjectDirect;
  try { renderer.setRenderTarget(null); r.setMRT?.(null); } catch { /* the device is gone: nothing to put back */ }
}
const withSceneMatrices = <T>(mode: 'once' | 'skip', fn: () => T): T => {
  if (!matDedupeOn) return fn();
  sceneMatrixMode = mode; sceneMatrixDone = false;
  try { return fn(); } finally { sceneMatrixMode = 'auto'; }
};
frameProfiler.scene = scene;
// Mount Plajah Motorsport: Apex onto the unified Playkit engine registry, supercar suspension spec,
// live L2 SH9 GI probes, district LocalLookVolumes & clustered light manager
const TV_MODE_BOOT = (() => { try { return new URLSearchParams(location.search).get('tv') === '1' || localStorage.getItem('apex.tv') === '1'; } catch { return false; } })();
// First-class mobile-browser & Qualcomm Snapdragon/Adreno hardware profile (playkit/platform/mobileStandard.ts):
// replaces legacy blanket IS_PHONE downgrades with silicon-aware 60 FPS budgets across GPU, CPU, NPU & LPDDR memory.
const MOBILE_CLIENT = detectMobileBrowserClient();
const IS_PHONE = MOBILE_CLIENT.isMobile;
let rawMobileProfile: MobileFirstProfile = classifySiliconProfile({
  isMobile: MOBILE_CLIENT.isMobile,
  isTv: TV_MODE_BOOT || MOBILE_CLIENT.isTv,
  isAndroidApp: MOBILE_CLIENT.isAndroidApp,
  hasWebGpu: USE_WEBGPU,
  logicalCores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 8,
  deviceMemoryGb: typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined,
  androidHw: readInjectedAndroidHardware(),
});
let activeMobilePerfMode: MobilePerfMode = getMobilePerfMode();
let mobileProfile: MobileFirstProfile = applyMobilePerfMode(rawMobileProfile, activeMobilePerfMode);
let apexNpu = new PlaykitNpuRuntime();
let thermalGovernor = new ThermalFrameGovernor(mobileProfile, apexNpu);
let activeGamePackage: ActivePackage | null = null;
installMobileViewportStandard({ governor: thermalGovernor, gameId: 'apex-elohim', lockLandscapeInApp: false });
const paceMode = new URLSearchParams(location.search).get('pace');
let raceBudget = racingBudget('', '', paceMode);
let fastHigh = false;
const TIER_PINNED = (() => { try { return Boolean(new URLSearchParams(location.search).get('tier') ?? localStorage.getItem('apex.tier')); } catch { return false; } })();
const webgpuLighting: PlaykitSceneLightingController | null = USE_WEBGPU
  ? new PlaykitSceneLightingController(scene, { activePointLights: 0, lowTier: TV_MODE_BOOT })
  : null;
if (webgpuLighting) webgpuLighting.uniforms.directional = createDirectionalBounce();
const tslRegionCtx = USE_WEBGPU && webgpuLighting ? initRegionTslContext(webgpuLighting.uniforms, 246, mobileProfile.gpu.leanShaders) : null;
let apexPostStage: ApexPostStageHandle | null = USE_WEBGPU ? createApexPostStage({ mobileTbdr: mobileProfile.isTbdr && mobileProfile.perfTier !== 'high' }) : null;
let webgpuPost: PlaykitPostHandle | null = null;
let webgpuReady = !USE_WEBGPU;
let webgpuTerrainHandle: ApexIronportTerrainTslHandle | null = null;
let webgpuActiveLens: GameLens = 'none';
// the default look (Kenne's pick, 2026-12-02): ARRI LogC to Rec709 at 55%, a filmic realism lift. A player's own choice, "none" included, wins.
const DEFAULT_LUT = 'arri_logc_rec709', DEFAULT_LUT_AMT = 0.55;
let webgpuActiveLut = DEFAULT_LUT;
let webgpuLutAmt = DEFAULT_LUT_AMT;
try {
  webgpuActiveLut = localStorage.getItem('apex.lut') ?? DEFAULT_LUT;
  webgpuActiveLens = (localStorage.getItem('apex.lens') as GameLens) ?? 'none';
  const a = parseFloat(localStorage.getItem('apex.lutAmt') ?? '');
  if (!Number.isNaN(a)) webgpuLutAmt = a;
} catch { /* storage blocked */ }
const apexPlaykitRegistry = new PlaykitRegistry();
const apexClusteredLights = new ClusteredLightManager({ maxTotalLights: 256, far: 260 });
const apexLighting = new ApexPlaykitLighting({
  scene,
  clusterManager: apexClusteredLights,
  lowTier: TV_MODE_BOOT,
  // WebGPU evaluates every active PointLight on every fragment without WebGL2's visibility skip, AND toggling PointLight.visible at dusk recompiles all 364 WGSL pipelines!
  activePointLights: USE_WEBGPU ? 0 : (TV_MODE_BOOT ? 2 : 4),
});
// On WebGL2, real native SpotLight + PointLight illuminate ahead; on WebGPU, zero native dynamic lights keep Intel xe-lpg at 33-38 FPS
// while our zero-cost TSL dual-beam headlight shader (`apexHeadlightSpotTsl`) illuminates road, curbs, barriers, terrain & buildings up to 85 m ahead!
const playerHeadlightSpot = !USE_WEBGPU ? new THREE.SpotLight(0xfff5e4, 0, 82, 0.56, 0.64, 1.25) : null;
if (playerHeadlightSpot) {
  playerHeadlightSpot.castShadow = false;
  playerHeadlightSpot.position.set(0, -200, 0);
  playerHeadlightSpot.target.position.set(0, -200, 10);
  scene.add(playerHeadlightSpot, playerHeadlightSpot.target);
}
const playerHeadlightNear = !USE_WEBGPU ? new THREE.PointLight(0xfff0d6, 0, 26, 1.45) : null;
if (playerHeadlightNear) {
  playerHeadlightNear.castShadow = false;
  playerHeadlightNear.position.set(0, -200, 0);
  scene.add(playerHeadlightNear);
}
try {
  const pkGiFlag = new URLSearchParams(location.search).get('gi') ?? localStorage.getItem('apex.pkgi');
  if (pkGiFlag === '0') apexLighting.controller.setEnabled(false);
} catch { /* storage blocked */ }
(window as unknown as { __apexPlaykit?: unknown }).__apexPlaykit = {
  registry: apexPlaykitRegistry,
  template: apexPlaykitRegistry.getGenreTemplate('racer'),
  vehicleConfig: APEX_SUPERCAR_VEHICLE_CONFIG,
  clusteredLights: apexClusteredLights,
  lighting: apexLighting,
  probeVolume: apexLighting.controller.probeVolume,
  giUniforms: apexLighting.uniforms,
  setGiEnabled: (on: boolean) => apexLighting.controller.setEnabled(on),
  setGiStrength: (v: number) => apexLighting.controller.setGiStrength(v),
  status: () => ({
    giEnabled: apexLighting.controller.enabled,
    bakedBlocks: probeGrids.count, bakedBlockActive, streetActive, streetSamples: streetBounce?.bytes.length ? streetBounce.bytes.length / 18 : 0, exposureGain,
    directionalBounce: webgpuLighting?.uniforms.directional?.weight.value ?? null,
    probes: apexLighting.controller.probeVolume.count,
    totalLights: apexLighting.controller.totalRegisteredLights,
    activeClusterLights: apexLighting.controller.latestClusterBinning?.activeLightCount ?? 0,
    pointPool: apexLighting.controller.activeLightPoolSize,
    activeLookVolume: apexLighting.controller.activeLookVolumeId,
    activeLookVolumeName: apexLighting.controller.activeLookVolumeName,
    interiorMix: +apexLighting.controller.fogMod.interiorMix.toFixed(3),
    giUpper: '#' + apexLighting.uniforms.uPkGiUpper.value.getHexString(),
    giLower: '#' + apexLighting.uniforms.uPkGiLower.value.getHexString(),
    renderer: USE_WEBGPU ? 'webgpu' : 'webgl2',
    webgpuActive: USE_WEBGPU && webgpuReady,
    webgpuPasses: webgpuPost?.activePasses ?? [],
    shadows: SHADOWS,
    csmActive: !!csm,
    fsrEnabled: fsrEnabled,
    fsrUpscaled: fsr1Pass?.lastUpscaled ?? false,
    renderScale: +renderScale.toFixed(2),
    siliconClass: mobileProfile.siliconClass,
    siliconLabel: mobileProfile.label,
    isQualcomm: mobileProfile.isQualcomm,
    isAdreno: mobileProfile.isAdreno,
    targetFps: mobileProfile.thermal.targetFps,
    thermalStatus: thermalGovernor.thermalStatus,
    npu: apexNpu.stats,
    ktx2: getKtx2Diagnostics(),
    packageInstalled: activeGamePackage ? `${activeGamePackage.index.version} (${activeGamePackage.index.paths.length} files)` : null,
  }),
  geometryStack: ['nurbs-opera-sails', 'bim-grand-civic', 'subd-capitals', 'nurbs-glasshouse', 'nurbs-festival-canopy', 'nurbs-yacht-hull', 'playkit-space-colonization-trees'],
};
atmosphere?.prepare(scene);
scene.background = new THREE.Color(0x9bb7d4);
scene.fog = new THREE.Fog(0x9bb7d4, 12000, 42000);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 5, 80000);
// Desktop Ultra Phase A3: zero-overhead PKS2 binary scene sync when hosted inside Plajah Desktop WinUI
const desktopUltraSync = PlaykitDesktopUltraBridge.isWinUiDesktop()
  ? createThreeSceneSyncAdapter(scene as any, camera as any, renderer as any)
  : null;
const controls = new OrbitControls(camera, renderer.domElement);
controls.maxPolarAngle = Math.PI * 0.495;
controls.zoomSpeed = 1.4;
if (import.meta.env.DEV) (window as unknown as { apexCam: unknown }).apexCam = {   // review hook on the dev server only: frame a place from above
  camera, controls,
  look: (x: number, z: number, h = 420): void => { endCine(true); setMapMode(false); const y = meshH(x, z); controls.target.set(x, y, z); camera.position.set(x, y + h, z + h * 0.35); controls.update(); },
};

// ---------- lighting, sky, textures and post effects ----------
const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x4a4a38, 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
sun.position.set(-9000, 12000, -6000);
scene.add(sun);
scene.add(sun.target);
const sunDir = new THREE.Vector3(-0.5, 0.7, -0.4).normalize();
// The sun's shadows are cascaded: three shadow maps over 0 to 900 m (sharp around the car, softer across the street, soft over the district). `sun` stays as the
// holder of the sun's colour and strength (the weather writes to it); the cascade lights copy it every frame and do the lighting and shadowing.
// Settings > Graphics > Shadows: "cascaded" (default) or "basic" (the earlier single shadow map, lighter on weak GPUs); changing it reloads the page.
// The cascaded option is experimental and OFF by default: with it the cascade lights stack on the ground and the streets wash out to a flat beige (the street textures
// "glitched" and the streets off the circuit looked untextured). Basic is the default until the cascade masking is fixed.
// Building textures: v4 is the Colab GPU 2K Neural PBR set (delit albedo, Marigold normals, calibrated ORM + Depth Anything V2 height, tools/colab/ingest_ironport_colab.mjs);
// v3 is the 1K photoreal delivery of 2026-11-16; v1 is the earlier packed set with Flow replacements. ?tex=v1|v3|v4 or Settings.
// When no explicit choice is pinned, buildCity() auto-promotes to v4 once ironport/v4-manifest.json is present.
let TEXSET: 'v1' | 'v3' | 'v4' = 'v3';
let TEXSET_EXPLICIT = false;
try { const q = new URLSearchParams(location.search).get('tex') ?? localStorage.getItem('apex.tex'); if (q === 'v1' || q === 'v3' || q === 'v4') { TEXSET = q; TEXSET_EXPLICIT = true; } } catch { /* storage blocked */ }
const V3_HOLD = new Set<string>([]);
// Building models: v4 is the Colab GPU Plajah Architectural Modeler pass (depth-displaced hero reliefs, 3D curtain-wall fins, architectural cornices/eaves & CUDA raytraced vertex AO);
// v3 is the detail pass; v1 the earlier models. ?models=v1|v3|v4 or Settings.
let MODELSET: 'v1' | 'v3' | 'v4' = 'v3';
let MODELSET_EXPLICIT = false;
try { const q = new URLSearchParams(location.search).get('models') ?? localStorage.getItem('apex.models'); if (q === 'v1' || q === 'v3' || q === 'v4') { MODELSET = q; MODELSET_EXPLICIT = true; } } catch { /* storage blocked */ }
let SHADOWS = 'basic';
try {
  const qs = new URLSearchParams(location.search).get('shadows');
  const saved = qs ?? localStorage.getItem('apex.shadows');
  SHADOWS = saved === 'cascaded' ? 'cascaded' : 'basic';
} catch { /* storage blocked */ }
const csm = !USE_WEBGPU && SHADOWS === 'cascaded' ? new CSM({ maxFar: 560, cascades: 2, mode: 'practical', parent: scene, shadowMapSize: 2048, lightDirection: sunDir.clone().negate(), camera, lightIntensity: 2.4, shadowBias: -0.0004 }) : null;
let lastCsmNear = camera.near, lastCsmFar = camera.far, lastCsmAspect = camera.aspect;
if (csm) {
  sun.visible = false; sun.castShadow = false;
  // Guard Three.js CSM_FADE Cascade-0 margin=0 divide-by-zero (0.25 * pow(0.0, 2.0) = 0 -> dist/0 NaN on D3D11/ANGLE)
  if (THREE.ShaderChunk.lights_fragment_begin.includes('float ratio = clamp( dist / margin, 0.0, 1.0 );')) {
    THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
      'float ratio = clamp( dist / margin, 0.0, 1.0 );',
      'float ratio = (UNROLLED_LOOP_INDEX == 0 && linearDepth < cascadeCenter) ? 1.0 : clamp( dist / max(margin, 1e-4), 0.0, 1.0 );',
    );
  }
  // Re-apply PointLight BRDF visibility skip since CSM replaced ShaderChunk.lights_fragment_begin
  patchPointLightVisibilitySkip();
  csm.fade = true;
  // Cascade 0 (near car & street canyon): razor-sharp 2048x2048; Cascade 1 (mid city): lean 1024x1024 for Intel Arc
  csm.lights.forEach((l, i) => {
    l.shadow.normalBias = [0.28, 0.95][i] ?? 1.0;
    l.shadow.bias = [-0.0004, -0.0008][i] ?? -0.0008;
    if (i > 0) {
      l.shadow.mapSize.set(1024, 1024);
      l.shadow.map?.dispose();
      l.shadow.map = null;
    }
  });
  csm.updateFrustums();
} else {
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -380; sun.shadow.camera.right = 380; sun.shadow.camera.top = 380; sun.shadow.camera.bottom = -380;
  sun.shadow.camera.near = 50; sun.shadow.camera.far = 6000;
  sun.shadow.bias = -0.0012; sun.shadow.normalBias = 1.1;
}
let sunShadows: PlaykitSunShadowController | null = null;
const csmCast = [true, true, true];                 // which cascades draw a shadow map (debug / quality switch)
(window as unknown as { csmCast: boolean[] }).csmCast = csmCast;
const csmDone = new WeakSet<THREE.Material>();
/** Make any lit material use CSM cascades, preserving existing onBeforeCompile & customProgramCacheKey so zero materials double-light! */
function csmSetup(m: THREE.Material): void {
  if (!csm || csmDone.has(m)) return;
  const x = m as unknown as Record<string, boolean>;
  if (!(x.isMeshStandardMaterial || x.isMeshPhysicalMaterial || x.isMeshLambertMaterial || x.isMeshPhongMaterial)) return;
  csmDone.add(m);
  const mm = m as THREE.MeshStandardMaterial;
  mm.defines = mm.defines || {};
  mm.defines.USE_CSM = 1; mm.defines.CSM_CASCADES = csm.cascades; if (csm.fade) mm.defines.CSM_FADE = '';
  const prev = mm.onBeforeCompile;
  const prevKeyFn = mm.customProgramCacheKey.bind(mm);
  const isDefaultKey = mm.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey;
  const fixedKey = isDefaultKey ? prevKeyFn() : '';
  const breaks: THREE.Vector2[] = [];
  mm.onBeforeCompile = (shader, r) => {
    prev?.call(mm, shader, r);
    const far = Math.min(camera.far, csm.maxFar);
    (csm as unknown as { _getExtendedBreaks(b: THREE.Vector2[]): void })._getExtendedBreaks(breaks);
    shader.uniforms.CSM_cascades = { value: breaks }; shader.uniforms.cameraNear = { value: camera.near }; shader.uniforms.shadowFar = { value: far };
    (csm.shaders as unknown as Map<THREE.Material, unknown>).set(mm, shader);
  };
  mm.customProgramCacheKey = () => `${isDefaultKey ? fixedKey : prevKeyFn()}|csm${csm.cascades}${csm.fade ? 'f' : ''}`;
  (csm.shaders as unknown as Map<THREE.Material, unknown>).set(mm, null);
  mm.needsUpdate = true;
}
const csmWatched = new WeakSet<THREE.Object3D>();
/** Auto-attach CSM to every mesh the moment it enters the scene graph (before its first draw call, preventing 2x sun washout on streets/terrain). */
function watchCsm(root: THREE.Object3D): void {
  if (!csm) return;
  const m = (root as THREE.Mesh).material;
  if (m) { if (Array.isArray(m)) m.forEach(csmSetup); else csmSetup(m); }
  if (csmWatched.has(root)) return;
  csmWatched.add(root);
  root.addEventListener('childadded', (ev) => watchCsm(ev.child));
  for (const ch of root.children) watchCsm(ch);
}
if (csm) watchCsm(scene);
// ---------- shader warm-up ----------
// Three compiles a material the first frame it is drawn, and several hundred materials come into view the moment a race starts (trees, grass, buildings with the cascade
// patch). Do that work during the menu instead: once the city, forest and grass exist, compile everything with the drive-mode groups switched on, then upload the textures
// one per frame. The cascade setup runs first so no material compiles twice.
let warmed = false;
let prewarmCar: THREE.Group | null = null;
/** Start loading & compiling the player's active scan car right away after boot so frame 1 of the first race already has the real model (zero pop-in near '1'!). */
function preloadHeroCar(): void {
  const wantId = activeCarId();
  if (driving || (prewarmCar && prewarmCar.userData.carId === wantId)) return;
  try {
    const car = makeCar(wantId);
    car.position.set(0, -4000, 0);
    scene.add(car);
    prewarmCar = car;
    void (car.userData.scanPromise as Promise<void> | undefined)?.then(async () => {
      if (prewarmCar !== car || driving) return;
      if (!USE_WEBGPU) {
        csmSweep(true);
        try { await (renderer as unknown as { compileAsync(s: THREE.Scene, c: THREE.Camera): Promise<void> }).compileAsync(scene, camera); } catch { /* ok */ }
      }
      if (prewarmCar === car && !driving) scene.remove(car);
    });
  } catch (e) { console.warn('hero car preload failed', e); }
}
async function warmShaders(): Promise<void> {
  if (warmed || driving || (USE_WEBGPU && !webgpuReady)) return;
  warmed = true;
  if (USE_WEBGPU) {
    sanitizeObjectForWebGPU(scene);
    if (!driving && !prewarmCar) preloadHeroCar();
    return;
  }
  csmSweep(true);
  const groups = [forestGroup, scapeGroup, furnitureGroup, streetGroup, cityGroup];
  const was = groups.map((g) => g.visible);
  groups.forEach((g) => { g.visible = true; });
  try { await (renderer as unknown as { compileAsync(s: THREE.Scene, c: THREE.Camera): Promise<void> }).compileAsync(scene, camera); } catch { renderer.compile(scene, camera); }
  if (!driving && !prewarmCar) preloadHeroCar();
  groups.forEach((g, i) => { g.visible = was[i]; });
  const tex = new Set<THREE.Texture>();
  scene.traverse((o) => {
    const ms = (o as THREE.Mesh).material; if (!ms) return;
    for (const m of Array.isArray(ms) ? ms : [ms]) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'] as const) { const t = (m as unknown as Record<string, THREE.Texture | null>)[k]; if (t && (t as THREE.Texture).isTexture && (t as THREE.Texture).image) tex.add(t); }
  });
  const q = [...tex];
  let skip = 0;
  const step = (): void => {
    if (!q.length) { console.log('warm-up done'); return; }
    // Never upload idle background textures mid-race (prevents Lap 1 D3D11 upload stutters)
    if (driving || (skip++ & 1) === 1) { requestAnimationFrame(step); return; }
    const t = q.pop()!;
    try { renderer.initTexture(t); } catch { /* not ready */ }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const warmTimer = setInterval(() => { if (!driving && (window as unknown as { cityCount?: number }).cityCount && treeFields.length >= 3 && (grassField || vegetation) && !warmed) { clearInterval(warmTimer); void warmShaders(); } }, 800);
let csmTick = 0;
const csmVisited = new WeakSet<THREE.Object3D>();
/** every lit material in the scene must use the cascades, or it is lit three times over: scan only newly added nodes */
function csmSweep(force = false): void {
  if (!csm || (!force && csmTick++ % 120 !== 0)) return;
  const chk = (m: THREE.Material): void => { const x = m as unknown as Record<string, boolean>; if (!csmDone.has(m) && (x.isMeshStandardMaterial || x.isMeshPhysicalMaterial || x.isMeshLambertMaterial || x.isMeshPhongMaterial)) csmSetup(m); };
  scene.traverse((o) => {
    if (!force && csmVisited.has(o)) return;
    csmVisited.add(o);
    const m = (o as THREE.Mesh).material;
    if (m) { if (Array.isArray(m)) m.forEach(chk); else chk(m); }
  });
}

const TEXBASE = '/games/apex/tex/';
const texLoader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
function gameTex(name: string, repeat = true): THREE.Texture {
  const key = name + (repeat ? '' : ':c');
  let t = texCache.get(key);
  if (!t) {
    t = texLoader.load(TEXBASE + name + '.jpg');
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    texCache.set(key, t);
  }
  return t;
}

interface Tod { sky: string; sun: number; sunInt: number; sunPos: [number, number, number]; hemiSky: number; hemiGround: number; hemiInt: number; fog: number; fogNear: number; fogFar: number; exposure: number; env: number }
const TOD: Record<string, Tod> = {
  clear:   { sky: 'sky_clear',   sun: 0xfff3de, sunInt: 4.15, sunPos: [-7400, 10600, -4800], hemiSky: 0x8ac0ff, hemiGround: 0x403e36, hemiInt: 0.94, fog: 0xa6c8e8, fogNear: 11000, fogFar: 46000, exposure: 0.99, env: 0.94 },
  golden:  { sky: 'sky_golden',  sun: 0xffb258, sunInt: 4.25, sunPos: [-13000, 3400, -2400], hemiSky: 0x76a2e8, hemiGround: 0x38322c, hemiInt: 0.88, fog: 0xc8b4a8, fogNear: 8400, fogFar: 40000, exposure: 1.00, env: 0.92 },
  sunset:  { sky: 'sky_sunset',  sun: 0xff803a, sunInt: 3.55, sunPos: [-13200, 2200, -1600], hemiSky: 0x6a86c6, hemiGround: 0x2f2a3a, hemiInt: 0.82, fog: 0xa49cb6, fogNear: 6800, fogFar: 35000, exposure: 1.05, env: 0.90 },
  dusk:    { sky: 'sky_dusk',    sun: 0x9298ce, sunInt: 1.18, sunPos: [-13000, 900, -1200], hemiSky: 0x5e74b6, hemiGround: 0x262936, hemiInt: 0.80, fog: 0x4c5a86, fogNear: 4200, fogFar: 30000, exposure: 1.12, env: 0.54 },
  night:   { sky: 'sky_night',   sun: 0x9ab8ee, sunInt: 0.68, sunPos: [-8000, 9000, -5000], hemiSky: 0x3b5386, hemiGround: 0x26211c, hemiInt: 0.76, fog: 0x121c32, fogNear: 2800, fogFar: 24000, exposure: 1.12, env: 0.24 },
  sunrise: { sky: 'sky_sunrise', sun: 0xffbc82, sunInt: 3.35, sunPos: [12400, 3100, 2200], hemiSky: 0x8eb4e4, hemiGround: 0x403c40, hemiInt: 0.94, fog: 0xc6c4d4, fogNear: 6800, fogFar: 35000, exposure: 1.02, env: 0.94 },
};
const PRESET_HOURS: Record<string, number> = {
  night: 23.0, sunrise: 6.4, clear: 12.8, golden: 17.5, sunset: 19.2, dusk: 20.3,
};
let nightSkyPref = 'sky2_night';
try {
  const savedNight = localStorage.getItem('apex.nightSky');
  if (savedNight && /^sky2_night(?:_moon|_aurora|_cloudy|_storm)?$/.test(savedNight)) nightSkyPref = savedNight;
} catch { /* ok */ }
const resolveSkyTexName = (name: string): string => (name === 'sky2_night' ? nightSkyPref : name);
interface SolarStop {
  h: number; sky: string; sun: number; sunInt: number; hemiSky: number; hemiGround: number;
  hemiInt: number; fog: number; fogNear: number; fogFar: number; exposure: number; env: number;
  nightK: number; mist: number;
}
const SOLAR_STOPS: SolarStop[] = [
  { h: 0.0,  sky: 'sky2_night',   sun: 0x9ab8ee, sunInt: 0.66, hemiSky: 0x395182, hemiGround: 0x25201b, hemiInt: 0.74, fog: 0x111a30, fogNear: 2800, fogFar: 24000, exposure: 1.12, env: 0.22, nightK: 1.00, mist: 0.28 },
  { h: 5.0,  sky: 'sky2_dusk',    sun: 0x8692c4, sunInt: 0.85, hemiSky: 0x4b6096, hemiGround: 0x242632, hemiInt: 0.78, fog: 0x36446a, fogNear: 3600, fogFar: 28000, exposure: 1.12, env: 0.42, nightK: 0.72, mist: 0.50 },
  { h: 6.4,  sky: 'sky2_sunrise', sun: 0xffb880, sunInt: 3.30, hemiSky: 0x8eb4e4, hemiGround: 0x403c40, hemiInt: 0.94, fog: 0xc6c4d4, fogNear: 6800, fogFar: 35000, exposure: 1.02, env: 0.94, nightK: 0.14, mist: 0.54 },
  { h: 9.0,  sky: 'sky2_clear',   sun: 0xffefd4, sunInt: 3.90, hemiSky: 0x8cc2ff, hemiGround: 0x44423a, hemiInt: 0.96, fog: 0xa8cae8, fogNear: 9800, fogFar: 42000, exposure: 1.00, env: 0.95, nightK: 0.00, mist: 0.20 },
  { h: 13.0, sky: 'sky2_clear',   sun: 0xfff4e0, sunInt: 4.15, hemiSky: 0x8ac0ff, hemiGround: 0x403e36, hemiInt: 0.94, fog: 0xa6c8e8, fogNear: 11000, fogFar: 46000, exposure: 0.99, env: 0.94, nightK: 0.00, mist: 0.10 },
  { h: 17.5, sky: 'sky2_golden',  sun: 0xffb258, sunInt: 4.25, hemiSky: 0x76a2e8, hemiGround: 0x38322c, hemiInt: 0.88, fog: 0xc8b4a8, fogNear: 8400, fogFar: 40000, exposure: 1.00, env: 0.92, nightK: 0.00, mist: 0.24 },
  { h: 19.2, sky: 'sky2_sunset',  sun: 0xff803a, sunInt: 3.55, hemiSky: 0x6a86c6, hemiGround: 0x2f2a3a, hemiInt: 0.82, fog: 0xa49cb6, fogNear: 6800, fogFar: 35000, exposure: 1.05, env: 0.90, nightK: 0.14, mist: 0.42 },
  { h: 20.3, sky: 'sky2_dusk',    sun: 0x9298ce, sunInt: 1.18, hemiSky: 0x5e74b6, hemiGround: 0x262936, hemiInt: 0.80, fog: 0x4c5a86, fogNear: 4200, fogFar: 30000, exposure: 1.12, env: 0.54, nightK: 0.58, mist: 0.42 },
  { h: 21.8, sky: 'sky2_night',   sun: 0x9ab8ee, sunInt: 0.68, hemiSky: 0x3b5386, hemiGround: 0x26211c, hemiInt: 0.76, fog: 0x121c32, fogNear: 2800, fogFar: 24000, exposure: 1.12, env: 0.24, nightK: 1.00, mist: 0.28 },
  { h: 24.0, sky: 'sky2_night',   sun: 0x9ab8ee, sunInt: 0.66, hemiSky: 0x395182, hemiGround: 0x25201b, hemiInt: 0.74, fog: 0x111a30, fogNear: 2800, fogFar: 24000, exposure: 1.12, env: 0.22, nightK: 1.00, mist: 0.28 },
];
let pmrem: THREE.PMREMGenerator | null = USE_WEBGPU ? null : new THREE.PMREMGenerator(renderer);
const pmremCache = new Map<string, THREE.Texture>();
let skyTex: THREE.Texture | null = null;
let showcaseKeepsIbl = false;                                                            // the hero showcase is on: time-of-day changes keep scene.environment (setTimeOfDay)
const mapFadeU = { value: 0 };
const wetU = { value: 0 };
const poolU = { value: 0 };                 // how much standing water has collected (0 dry .. 1 flooded)
let poolLevel = 0, hydro = 0;
const edgeU = { value: new THREE.Vector2(8256, 4608) };
let waterMesh: THREE.Mesh | null = null;
let waterSurface: WaterSurface | null = null;
// Era Clash's water physics (waterPhysics.ts, playkit/water): waves on the lake and river, cars that float and sink, swimming, splash and wake
let apexWater: ApexWater | null = null;
let mapMode = false;
let refLookExposure = 0;                                                                // a reference scene's locked exposure (applyRefLook); 0 in normal play
let todKey = 'golden';
let todMode: 'preset' | 'dynamic' | 'realtime' = 'preset';
let cycleHour = 17.5;
/** the world clock, absolute seconds (day 0 from load): railway time and the city sim run on it, 1:1 with real time, except in the 24H showcase where it follows the fast sky */
let worldSec = cycleHour * 3600;
const worldHour = (): number => (((worldSec / 3600) % 24) + 24) % 24;
function setWorldHour(h: number): void { worldSec = Math.floor(worldSec / 86400) * 86400 + (((h % 24) + 24) % 24) * 3600; }
function tickWorldClock(dt: number): void {
  if (todMode === 'preset') { worldSec += dt; syncTodClockUi(); return; }
  const day = Math.floor(worldSec / 86400) * 86400, h = todMode === 'realtime' ? localRealHour() : cycleHour;
  let s = day + h * 3600; if (s < worldSec - 43200) s += 86400;
  worldSec = s;
}
let lastIblSkyName = '';
let lastClockUiMs = 0;
let lastCycleApplyMs = 0;
let dofEnabled = true;
// Aerial perspective strength: 'cine' (default) hazes the far world the way broadcast racing footage does, so distant hills and towns
// read as depth instead of a flat cut-out; 'classic' is the old near-invisible haze (A/B: ?haze=classic, or localStorage apex.haze).
let hazeLook: 'cine' | 'classic' = 'cine';
// light balance multipliers on the time-of-day key (sun), fill (hemisphere), image-based light and exposure; review hook regionViewer.look()
const lookTune = { sun: 1, fill: 1, env: 1, exposure: 0 };
try { hazeLook = (new URLSearchParams(location.search).get('haze') ?? localStorage.getItem('apex.haze')) === 'classic' ? 'classic' : 'cine'; } catch { /* ok */ }
try { dofEnabled = localStorage.getItem('apex.dof') !== '0'; } catch { /* ok */ }
const curTod = {
  sunCol: new THREE.Color(0xffb258),
  hemiSky: new THREE.Color(0x76a2e8),
  hemiGround: new THREE.Color(0x38322c),
  fogCol: new THREE.Color(0xc8b4a8),
  sunInt: 4.25, hemiInt: 0.88, fogNear: 8400, fogFar: 40000, exposure: 1.00, env: 0.92, nightK: 0, mistBoost: 0.24,
};
const _cA = new THREE.Color(), _cB = new THREE.Color(), _moonV = new THREE.Vector3(), _heroDir = new THREE.Vector3();

function applyCachedPmrem(skyName: string, tx: THREE.Texture, allowGenerateNow: boolean): void {
  tx.mapping = THREE.EquirectangularReflectionMapping;
  skyTex = tx;
  const cached = pmremCache.get(skyName);
  if (cached) {
    if (scene.environment !== cached) {
      scene.environment = cached;
      lastIblSkyName = skyName;
    }
    return;
  }
  // Never run synchronous pmrem.fromEquirectangular() mid-drive during 24h cycle (causes 400-1500 ms GPU freeze + hard IBL pop!).
  // Instead keep the resident IBL texture and smoothly crossfade lighting via continuous scene.environmentIntensity + sun/hemi/sky!
  if (!allowGenerateNow && scene.environment) return;
  if (pmrem) {
    try {
      const envTex = pmrem.fromEquirectangular(tx).texture;
      pmremCache.set(skyName, envTex);
      scene.environment = envTex;
      lastIblSkyName = skyName;
    } catch { /* wait for init */ }
  }
}

function fmtClock24(hour24: number): string {
  const hNorm = ((hour24 % 24) + 24) % 24;
  const hh = Math.floor(hNorm);
  const mm = Math.floor((hNorm - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
function localRealHour(): number {
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}
function syncTodClockUi(force = false): void {
  const now = performance.now();
  if (!force && now - lastClockUiMs < 450) return;
  lastClockUiMs = now;
  const clk = document.getElementById('todClock');
  const rng = document.getElementById('todHour') as HTMLInputElement | null;
  const tag = todMode === 'realtime' ? ' · LOCAL' : todMode === 'dynamic' ? ' · 24H' : '';
  if (clk) clk.textContent = fmtClock24(todMode === 'preset' ? worldHour() : cycleHour) + tag;
  if (rng && document.activeElement !== rng) rng.value = (((cycleHour % 24) + 24) % 24).toFixed(1);
}
function applySolarHour(hour24: number, forcePresetPose = false): void {
  const h = ((hour24 % 24) + 24) % 24;
  cycleHour = h;
  let a = SOLAR_STOPS[0], b = SOLAR_STOPS[SOLAR_STOPS.length - 1];
  for (let i = 0; i < SOLAR_STOPS.length - 1; i++) {
    if (h >= SOLAR_STOPS[i].h && h <= SOLAR_STOPS[i + 1].h) { a = SOLAR_STOPS[i]; b = SOLAR_STOPS[i + 1]; break; }
  }
  const span = Math.max(1e-4, b.h - a.h);
  const uRaw = Math.max(0, Math.min(1, (h - a.h) / span));
  const u = uRaw * uRaw * (3 - 2 * uRaw);

  curTod.sunCol.copy(_cA.setHex(a.sun)).lerp(_cB.setHex(b.sun), u);
  curTod.hemiSky.copy(_cA.setHex(a.hemiSky)).lerp(_cB.setHex(b.hemiSky), u);
  curTod.hemiGround.copy(_cA.setHex(a.hemiGround)).lerp(_cB.setHex(b.hemiGround), u);
  curTod.fogCol.copy(_cA.setHex(a.fog)).lerp(_cB.setHex(b.fog), u);
  curTod.sunInt = a.sunInt + (b.sunInt - a.sunInt) * u;
  curTod.hemiInt = a.hemiInt + (b.hemiInt - a.hemiInt) * u;
  curTod.fogNear = a.fogNear + (b.fogNear - a.fogNear) * u;
  curTod.fogFar = a.fogFar + (b.fogFar - a.fogFar) * u;
  curTod.exposure = a.exposure + (b.exposure - a.exposure) * u;
  curTod.env = a.env + (b.env - a.env) * u;
  curTod.nightK = a.nightK + (b.nightK - a.nightK) * u;
  discLight.dark = curTod.nightK;                              // hot brake discs only show clearly at dusk / night (car.ts setDiscGlow)
  curTod.mistBoost = a.mist + (b.mist - a.mist) * u;

  // Continuous Michigan (43 deg N) East->South->West solar arc + opposite lunar arc
  if (forcePresetPose && TOD[todKey]) {
    const t = TOD[todKey];
    sun.position.set(...t.sunPos);
    sunDir.set(...t.sunPos).normalize();
    _moonV.set(-sunDir.x * 0.7 + 0.35, Math.max(0.38, 0.72 - sunDir.y * 0.4), -sunDir.z * 0.7 - 0.35).normalize();
  } else {
    const solarPhase = ((h - 6.0) / 12.0) * Math.PI; // 0 = sunrise East, PI/2 = solar noon, PI = sunset West
    const sunElev = Math.sin(solarPhase) * 0.86;
    const sunAzX = Math.cos(solarPhase) * 0.94;
    const sunAzZ = -0.34 - Math.sin(solarPhase) * 0.22;
    if (sunElev > -0.04) {
      sunDir.set(sunAzX, Math.max(0.055, sunElev), sunAzZ).normalize();
    } else {
      // Soft moonlight key light direction at night so night shadows & car reflections stay crisp
      const moonElev = Math.max(0.28, -sunElev * 0.85);
      sunDir.set(-sunAzX * 0.85, moonElev, -sunAzZ * 0.85).normalize();
    }
    sun.position.copy(sunDir).multiplyScalar(14000);
    _moonV.set(-sunAzX * 0.85, Math.max(0.26, -Math.sin(solarPhase) * 0.85 + 0.22), -sunAzZ * 0.85).normalize();
  }
  sky.setMoonDir(_moonV);
  sun.color.copy(curTod.sunCol);
  sun.intensity = curTod.sunInt;
  hemi.color.copy(curTod.hemiSky);
  hemi.groundColor.copy(curTod.hemiGround);
  hemi.intensity = curTod.hemiInt;
  tintClouds(curTod.sunCol.getHex(), curTod.hemiSky.getHex());
  if (!mapMode) {
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(curTod.fogCol);
      scene.fog.near = curTod.fogNear;
      scene.fog.far = curTod.fogFar;
    } else {
      scene.fog = new THREE.Fog(curTod.fogCol.getHex(), curTod.fogNear, curTod.fogFar);
    }
    if (scene.background instanceof THREE.Color) scene.background.copy(curTod.fogCol);
    else scene.background = curTod.fogCol.clone();
  }
  renderer.toneMappingExposure = curTod.exposure;
  scene.environmentIntensity = curTod.env;

  const aSky = resolveSkyTexName(a.sky);
  const bSky = resolveSkyTexName(b.sky);
  const domSky = u < 0.5 ? aSky : bSky;
  // Smooth continuous sky panorama crossfade (preloaded in idle time); NEVER rebuild PMREM mid-drive!
  sky.setBlendedBase(aSky, bSky, u, (tx) => {
    if (domSky === lastIblSkyName && scene.environment) return;
    applyCachedPmrem(domSky, tx, !scene.environment);
  });
  syncTodClockUi();
}
function stepDayNight(dt: number): void {
  tickWorldClock(dt);
  if (cineOn) return;
  if (todMode === 'dynamic') {
    // Full 24h cycle in 12 real minutes (smooth sunrise -> noon -> golden -> sunset -> dusk -> starry night!)
    cycleHour = (((cycleHour + dt * (24 / 720)) % 24) + 24) % 24;
  } else if (todMode !== 'realtime') {
    return;
  }
  const now = performance.now();
  if (now - lastCycleApplyMs < 85) return;
  lastCycleApplyMs = now;
  applySolarHour(todMode === 'realtime' ? localRealHour() : cycleHour, false);
}
function setTimeOfDay(key: string): void {
  if (key === 'realtime') {
    todKey = 'realtime';
    todMode = 'realtime';
    sky.preloadCycleSkies();
    applySolarHour(localRealHour(), false);
    syncTodClockUi(true);
    return;
  }
  if (key === 'dynamic') {
    todKey = 'dynamic';
    todMode = 'dynamic';
    sky.preloadCycleSkies();
    applySolarHour(cycleHour, false);
    syncTodClockUi(true);
    return;
  }
  const t = TOD[key];
  if (!t) return;
  todKey = key;
  todMode = 'preset';
  cycleHour = PRESET_HOURS[key] ?? 17.5;
  setWorldHour(cycleHour);
  curTod.sunCol.setHex(t.sun);
  curTod.hemiSky.setHex(t.hemiSky);
  curTod.hemiGround.setHex(t.hemiGround);
  curTod.fogCol.setHex(t.fog);
  curTod.sunInt = t.sunInt;
  curTod.hemiInt = t.hemiInt;
  curTod.fogNear = t.fogNear;
  curTod.fogFar = t.fogFar;
  curTod.exposure = t.exposure;
  curTod.env = t.env;
  curTod.nightK = key === 'night' ? 1 : key === 'dusk' ? 0.55 : key === 'sunrise' ? 0.15 : key === 'sunset' ? 0.10 : 0;
  discLight.dark = curTod.nightK;
  curTod.mistBoost = key === 'sunrise' ? 0.54 : key === 'sunset' ? 0.42 : key === 'dusk' ? 0.42 : key === 'golden' ? 0.24 : 0.10;
  tintClouds(t.sun, t.hemiSky);
  sun.color.setHex(t.sun); sun.intensity = t.sunInt; sun.position.set(...t.sunPos); sunDir.set(...t.sunPos).normalize();
  hemi.color.setHex(t.hemiSky); hemi.groundColor.setHex(t.hemiGround); hemi.intensity = t.hemiInt;
  if (!mapMode) {
    if (scene.fog instanceof THREE.Fog) { scene.fog.color.setHex(t.fog); scene.fog.near = t.fogNear; scene.fog.far = t.fogFar; }
    else scene.fog = new THREE.Fog(t.fog, t.fogNear, t.fogFar);
    if (scene.background instanceof THREE.Color) scene.background.setHex(t.fog);
    else scene.background = new THREE.Color(t.fog);
  }
  renderer.toneMappingExposure = t.exposure;
  scene.environmentIntensity = t.env;
  const skyName = resolveSkyTexName(t.sky.replace('sky_', 'sky2_'));
  sky.setBase(skyName, (tx) => {
    // the showcase changes the time of day at every cut. On WebGPU a different scene.environment texture is a new environment node, so every material in view
    // rebuilt its shader on the cut's first frame (seconds of black behind the fade): the film keeps the resident IBL, as a drive does
    if (showcaseKeepsIbl && !cineLookCam.on && USE_WEBGPU && scene.environment) { tx.mapping = THREE.EquirectangularReflectionMapping; skyTex = tx; return; }
    applyCachedPmrem(skyName, tx, !driving || !scene.environment);
  });
  syncTodClockUi(true);
}

import { retirePavement } from './civil/retirePavement';
const retiredPavement = new Set<number>();
let cityEdits: ReturnType<typeof repairNetwork>['removedCity'] | undefined;
let finishStreetMask: (()=>void) | undefined;
const maskVec = new THREE.Vector4(0, 0, 1, 1);
let roadMask: { data: Uint8ClampedArray; w: number; h: number } | null = null;
const maskTex = new THREE.Texture();
let loadedCityMaskTex: THREE.Texture | null = null;
function downscaleImageOnMobile(img: HTMLImageElement | ImageBitmap, maxDim: number): HTMLCanvasElement {
  const w0 = img.width || 1, h0 = img.height || 1;
  const scale = IS_PHONE && Math.max(w0, h0) > maxDim ? maxDim / Math.max(w0, h0) : 1;
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w0 * scale));
  cv.height = Math.max(1, Math.round(h0 * scale));
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  cx.drawImage(img as CanvasImageSource, 0, 0, cv.width, cv.height);
  return cv;
}
fetch('/games/apex/region/city_mask.json').then((r) => r.json()).then((m) => {
  maskVec.set(m.x0, m.z0, m.w, m.h);
  new THREE.TextureLoader().load('/games/apex/region/city_mask.png', (t) => {
    t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = IS_PHONE ? 2 : 8;
    try {
      // On phones, downscale city_mask (2494x3841 -> <=1024px) before GPU upload & roadMask readback (saves ~75 MB RAM+VRAM!)
      const cv = downscaleImageOnMobile(t.image as HTMLImageElement, 1024);
      const cx = cv.getContext('2d', { willReadFrequently: true })!;
      const pixels = cx.getImageData(0, 0, cv.width, cv.height);
      finishStreetMask = () => {
        if (!cityEdits || !repairedCity) return;
        if (retirePavement(pixels, maskVec, cityEdits, repairedCity, retiredPavement)) {
          cx.putImageData(pixels,0,0);
          t.image = cv; t.needsUpdate = true;
          maskTex.image = cv; maskTex.needsUpdate = true;
        }
        finishStreetMask = undefined;
      };
      finishStreetMask();
      roadMask = { data: pixels.data, w: cv.width, h: cv.height };
      if (IS_PHONE) { (t as THREE.Texture).image = cv; t.needsUpdate = true; }
    } catch { roadMask = null; }
    loadedCityMaskTex = t;
    webgpuTerrainHandle?.setMaskTexture(t);
    maskTex.image = t.image; maskTex.flipY = false; maskTex.colorSpace = THREE.NoColorSpace; maskTex.wrapS = maskTex.wrapT = THREE.ClampToEdgeWrapping;
    maskTex.minFilter = THREE.LinearMipmapLinearFilter; maskTex.magFilter = THREE.LinearFilter; maskTex.generateMipmaps = true; maskTex.anisotropy = IS_PHONE ? 2 : 8; maskTex.needsUpdate = true;
  });
}).catch(() => undefined);
// terrain detail: close up, high-frequency grass, sand, forest floor and gravel from the reference textures ride on the satellite colour
const terrO = { value: new THREE.Vector2(0, 0) };                         // world position of the grid centre (GRID.ox, GRID.oz)
const terrV = { value: new THREE.Vector2(16512, 9216) };                  // world size of the height grid, for sampling the land class map
const classTex = new THREE.TextureLoader().load('/games/apex/region/landclass.png', (t) => {
  if (IS_PHONE && t.image) {
    // Downscale 2752x3836 landclass to <=1024px on mobile browsers (saves ~48 MB VRAM)
    (t as THREE.Texture).image = downscaleImageOnMobile(t.image as HTMLImageElement, 1024);
    t.needsUpdate = true;
  }
});
classTex.colorSpace = THREE.NoColorSpace; classTex.minFilter = THREE.LinearFilter; classTex.generateMipmaps = false;
// the mountains' rock: a photo-scanned cliff (albedo + normal) and a rock face for the close-up grain (Poly Haven cliff_side and rock_face, CC0)
const rockTex = (() => {
  const L = new THREE.TextureLoader(), base = BASE + 'rock/';
  const ld = (f: string, srgb: boolean): { value: THREE.Texture } => { const t = L.load(base + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return { value: t }; };
  return { a: ld('cliff_diff.jpg', true), b: ld('face_diff.jpg', true), n: ld('cliff_nrm.jpg', false) };
})();
function applyTerrainDetail(m: THREE.MeshStandardMaterial): void {
  m.userData.__playkitWebglGi = true;
  m.onBeforeCompile = (sh, rdr) => {
    // WebGL caps a fragment shader at MAX_TEXTURE_IMAGE_UNITS (16 on Intel). This shader's own 10 maps plus map, env, the DFG table and the
    // shadow maps went over it, the program failed to link and the ground drew nothing. Count what this compile needs and shed the least
    // visible maps first: the close-up ground arrays (the macro ground shading stays), then the second rock face (it reuses the first).
    const P = sh as unknown as Record<string, number>;
    const shadows = (P.numDirLightShadows ?? 0) + (P.numSpotLightShadows ?? 0) + (P.numPointLightShadows ?? 0) + (P.numSpotLightMaps ?? 0);
    const cap = (rdr as unknown as { capabilities?: { maxTextures?: number } })?.capabilities?.maxTextures ?? 16;
    // 12-17: also count the light-probe grid's 3D texture and any extra maps the material picks up (the fixed 13 missed them, so the
    // program still failed to link now and then on Intel)
    const extraMaps = ['normalMap', 'aoMap', 'lightMap', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'bumpMap'].filter((k) => !!P[k]).length;
    // the ground's own 13: tRN, tGA, tGP, tMask, tAsph, tPave, tRockA/B/N, tClass + the puddle/rain set tRR, tRA, tRipple (PUDDLE_GLSL)
    const need = 13 + 3 + shadows + ((P.numLightProbeGrids ?? 0) > 0 ? 1 : 0) + extraMaps;
    const lowUnits = need > cap, lowerUnits = need - 2 > cap;
    Object.assign(sh.uniforms, apexLighting.uniforms);
    sh.uniforms.tGA = groundU.tGA; sh.uniforms.tGP = groundU.tGP; sh.uniforms.uGroundOn = groundU.uGroundOn; sh.uniforms.uGTune = groundU.uGTune;     // the ground's own PBR materials (groundArrays.ts)
    sh.uniforms.uCam = { value: new THREE.Vector3() };
    sh.uniforms.uMapFade = mapFadeU;
    sh.uniforms.uEdge = edgeU;
    // Surface our curated high-res PBR asphalt & architectural concrete sidewalk sets (1K mipmapped for low VRAM + 8x aniso crispness)
    sh.uniforms.tAsph = { value: loadPbr1K('ground_asphalt_dry.png', true, 0x35373c, 1024) };
    sh.uniforms.tPave = { value: loadPbr1K('ground_concrete_sidewalk.png', true, 0xa2a09a, 512) };
    sh.uniforms.tRockA = rockTex.a; sh.uniforms.tRockB = rockTex.b; sh.uniforms.tRockN = rockTex.n;     // photo-scanned cliff and rock face (Poly Haven, CC0)
    sh.uniforms.tMask = { value: maskTex };
    sh.uniforms.tClass = { value: classTex };
    sh.uniforms.uTerr = terrV; sh.uniforms.uTerrO = terrO;
    sh.uniforms.uMask = { value: maskVec };
    sh.uniforms.uWet = wetU;
    sh.uniforms.uPool = poolU;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvWNorm = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + (lowUnits ? '#define PK_LOW_TEX_UNITS\n' : '') + PK_WEBGL_GI_PARS + 'varying vec3 vWPos;\nvarying vec3 vWNorm;\n' + (lowUnits ? '' : 'uniform highp sampler2DArray tGA;\nuniform highp sampler2DArray tGP;\n') + 'uniform float uGroundOn;\nuniform vec4 uGTune;\nuniform sampler2D tMask;\nuniform sampler2D tAsph;\nuniform sampler2D tPave;\nuniform sampler2D tRockA;\n' + (lowerUnits ? '#define tRockB tRockA\n' : 'uniform sampler2D tRockB;\n') + 'uniform sampler2D tRockN;\nuniform vec4 uMask;\nuniform float uWet;\nuniform float uPool;\nuniform float uMapFade;\nuniform vec2 uEdge;\nuniform vec3 uCam;\nuniform sampler2D tClass;\nuniform vec2 uTerr;\nuniform vec2 uTerrO;\nfloat tHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nfloat tNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x), f.y); }\n' + PUDDLE_GLSL)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
      gl_FragColor.a *= mix(1.0, smoothstep(0.0, 1300.0, min(uEdge.x - abs(vWPos.x - uTerrO.x), uEdge.y - abs(vWPos.z - uTerrO.y))), uMapFade);`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      float gWet = 0.0;
      float gPud = 0.0;
      float gRoad = 0.0;
      float camD = distance(vWPos, uCam);
      vec2 muv = (vWPos.xz - uMask.xy) / uMask.zw;
      bool inMask = muv.x > 0.0 && muv.x < 1.0 && muv.y > 0.0 && muv.y < 1.0;
      float road = 0.0, walk = 0.0, kerb = 0.0;
      if (inMask) {
        vec4 mk4 = texture2D(tMask, muv);
        if (mk4.a < 0.5) discard;                    // the depressed freeway's cut in the ground (plan_trench.py): the trench itself is drawn below (trench.ts)
        vec3 mk = mk4.rgb;
        road = smoothstep(0.42, 0.58, mk.r);
        walk = smoothstep(0.42, 0.58, mk.g) * (1.0 - road);
        kerb = (1.0 - road) * smoothstep(0.08, 0.38, mk.r) * walk;
      }
      float fade = 1.0 - smoothstep(250.0, 1500.0, camD);
      vec3 smoothN = normalize(vWNorm); if (smoothN.y < 0.0) smoothN = -smoothN;
      vec2 gTN = vec2(0.0); float gTW = 0.0, gTR = 0.0;                // the ground material's normal (x,y), how much of it applies, its roughness
      vec2 gUrbanN = vec2(0.0); float gUrbanW = 0.0, gUrbanR = 0.86;   // crisp multi-scale urban concrete/paver/park detail beyond the track
      vec3 gRockN = vec3(0.0); float gRockW = 0.0, gRockR = 0.84;      // world-space cliff strata & snow crystalline normal relief
      // ── 100% Real Procedural Multi-Biome PBR Terrain (ZERO blurry satellite pixels at ANY distance!) ──
      // Strictly preserves Ironport's exact heightfield, coastlines (vWPos.y), landclass.png (sand/forest/farmland),
      // and city_mask.png (urban streets/sidewalks/parcels) while synthesizing razor-sharp ground from 0 m to 20 km.
      vec3 satHint = diffuseColor.rgb;
      float satChroma = max(satHint.r, max(satHint.g, satHint.b)) - min(satHint.r, min(satHint.g, satHint.b));
      vec3 cls = texture2D(tClass, vec2((vWPos.x - uTerrO.x) / uTerr.x + 0.5, 1.0 - ((vWPos.z - uTerrO.y) / uTerr.y + 0.5))).rgb;
      // Greater Ironport Urban, Industrial, Harbor & West-Bank Metro envelope:
      // city_mask.png starts at x = 4494 (East Bank), so extend crisp urban/suburban ground cleanly across the
      // West Bank riverfront, Ironworks, Port, Harbor & Suburbs so farmland NEVER spills onto urban riverbanks!
      float metroX = smoothstep(1850.0, 2650.0, vWPos.x);
      float metroZ = smoothstep(-4150.0, -3450.0, vWPos.z) * (1.0 - smoothstep(3050.0, 3650.0, vWPos.z));
      float metroCore = clamp(max(inMask ? 1.0 : 0.0, metroX * metroZ), 0.0, 1.0);
      // Suburban residential lawn ring around the outer West Bank & northern suburbs (manicured yards, NOT crop furrows!)
      float suburbBand = smoothstep(1400.0, 2100.0, vWPos.x) * (1.0 - metroCore) * smoothstep(-3200.0, -2400.0, vWPos.z) * (1.0 - smoothstep(2200.0, 3100.0, vWPos.z));
      float urbanAny = clamp(metroCore + suburbBand * 0.75, 0.0, 1.0);

      float shoreBand = (1.0 - smoothstep(1.1, 4.6, vWPos.y)) * (urbanAny > 0.4 ? 0.18 : 1.0);
      float wetShore = 1.0 - smoothstep(0.15, 1.55, vWPos.y);
      float sandy = clamp(max(cls.r, shoreBand * 0.92) * (1.0 - metroCore * 0.72), 0.0, 1.0);
      float forestK = clamp(cls.g * (1.0 - shoreBand * 0.75), 0.0, 1.0);
      // Farmland crop parcels ONLY in genuine rural agricultural zones (strictly excluded from West & East Bank urban/suburban metro!)
      float fieldK = clamp(cls.b * (1.0 - forestK * 0.85) * (1.0 - sandy * 0.85) * (1.0 - urbanAny), 0.0, 1.0);
      float rockK = smoothstep(0.22, 0.48, 1.0 - smoothN.y);
      float macroA = tNoise(vWPos.xz / 240.0);
      float macroB = tNoise(vWPos.xz / 68.0);
      float macroC = tNoise(vWPos.xz / 19.0);
      float macro = macroA * 0.42 + macroB * 0.36 + macroC * 0.22;

      // Redrawn Michigan agricultural farmland parcels (sharp field dividers, alternating crop types & directional furrows)
      vec2 farmWarp = vWPos.xz + vec2(tNoise(vWPos.xz / 900.0) - 0.5, tNoise(vWPos.xz / 900.0 + 9.3) - 0.5) * 18.0;
      vec2 parcelSz = vec2(210.0, 260.0);
      vec2 fcell = floor(farmWarp / parcelSz);
      vec2 fuv = fract(farmWarp / parcelSz);
      float fh = tHash(fcell);
      float fh2 = tHash(fcell + vec2(17.3, 41.9));
      // Subdivide half of parcels into tighter twin fields for authentic Midwest patchwork scale
      if (fh > 0.48) {
        vec2 subSz = fh > 0.74 ? vec2(105.0, 260.0) : vec2(210.0, 130.0);
        fcell = floor(farmWarp / subSz);
        fuv = fract(farmWarp / subSz);
        fh = tHash(fcell);
        fh2 = tHash(fcell + vec2(17.3, 41.9));
      }
      float borderDist = min(min(fuv.x, 1.0 - fuv.x) * parcelSz.x, min(fuv.y, 1.0 - fuv.y) * parcelSz.y);
      float hedgerow = 1.0 - smoothstep(2.2, 6.2, borderDist);         // grassy field divider & headland strip
      float rowCoord = (fh2 > 0.5 ? farmWarp.x : farmWarp.y);
      float rowsK = 0.5 + 0.5 * sin(rowCoord * 1.45 + fh * 31.0);
      float rowsFine = 0.5 + 0.5 * sin(rowCoord * 4.2 + fh * 17.0);
      // 6 distinct authentic Great Lakes crop & soil palettes (sharp from Map Overview AND close-up!)
      vec3 cropCol;
      float cropSoilMix = 0.0;
      if (fh < 0.18) {
        // Freshly plowed rich dark Michigan loam furrows
        cropCol = mix(vec3(0.088, 0.064, 0.044), vec3(0.145, 0.106, 0.072), rowsK * 0.7 + macroC * 0.3);
        cropSoilMix = 0.88;
      } else if (fh < 0.36) {
        // Golden sunlit wheat / barley crop rows
        cropCol = mix(vec3(0.24, 0.19, 0.088), vec3(0.36, 0.285, 0.125), rowsK * 0.55 + macroB * 0.45);
        cropSoilMix = 0.22;
      } else if (fh < 0.56) {
        // Lush emerald corn & soybean crop rows with dark soil between furrows
        cropCol = mix(vec3(0.068, 0.125, 0.042), vec3(0.115, 0.215, 0.066), rowsK * 0.65 + rowsFine * 0.20 + macroC * 0.15);
        cropSoilMix = 0.18;
      } else if (fh < 0.74) {
        // Mowed alfalfa / hayfield pasture with subtle tractor swath bands
        float swath = 0.5 + 0.5 * sin(rowCoord * 0.22 + fh * 12.0);
        cropCol = mix(vec3(0.128, 0.205, 0.068), vec3(0.175, 0.248, 0.085), swath * 0.55 + macroB * 0.45);
        cropSoilMix = 0.10;
      } else if (fh < 0.88) {
        // Harvested golden stubble / fallow field
        cropCol = mix(vec3(0.205, 0.175, 0.108), vec3(0.295, 0.242, 0.148), rowsK * 0.45 + macro * 0.55);
        cropSoilMix = 0.48;
      } else {
        // Rich spring clover & meadow pasture
        cropCol = mix(vec3(0.098, 0.182, 0.064), vec3(0.155, 0.228, 0.086), macro * 0.75 + rowsK * 0.25);
        cropSoilMix = 0.08;
      }
      vec3 hedgeCol = mix(vec3(0.055, 0.105, 0.042), vec3(0.105, 0.155, 0.062), macroC);
      cropCol = mix(cropCol, hedgeCol, hedgerow * 0.88);
      cropCol *= 0.88 + 0.24 * macroB;

      // Crisp procedural base colours for every biome (eliminates blurry low-res satellite map at EVERY altitude!)
      vec3 wetSandCol = mix(vec3(0.11, 0.096, 0.078), vec3(0.16, 0.14, 0.112), macroC);
      vec3 beachSandCol = mix(vec3(0.36, 0.305, 0.215), vec3(0.46, 0.395, 0.285), macroB * 0.6 + macroC * 0.4);
      vec3 duneCol = mix(beachSandCol, vec3(0.18, 0.205, 0.095), smoothstep(3.0, 9.5, vWPos.y) * (0.35 + 0.45 * macroB));
      vec3 coastCol = mix(duneCol, wetSandCol, wetShore);
      vec3 forestCol = mix(vec3(0.068, 0.104, 0.046), vec3(0.124, 0.165, 0.074), macro * 0.7 + macroC * 0.3);   // leaf litter ~0.1 linear, not mud
      vec3 meadowCol = mix(vec3(0.095, 0.172, 0.058), vec3(0.168, 0.222, 0.082), macro * 0.68 + macroC * 0.32);
      // Higher alpine hills & northern ridges transition naturally to cooler heather & sunlit stone-meadow
      float altK = smoothstep(95.0, 250.0, vWPos.y);
      meadowCol = mix(meadowCol, mix(vec3(0.145, 0.162, 0.105), vec3(0.185, 0.175, 0.135), macroB), altK * 0.65);
      // Clean urban base (park turf + architectural concrete/gravel lots; never raw blurry satellite roofs)
      float satGreen = clamp((satHint.g - max(satHint.r, satHint.b)) * 6.0, 0.0, 1.0);
      float urbanParkK = clamp(max(forestK * 0.85, satGreen * 0.9), 0.0, 1.0);
      vec3 urbanLotMacro = mix(vec3(0.22, 0.225, 0.232), vec3(0.295, 0.292, 0.286), macroB * 0.65 + macroC * 0.35);
      vec3 urbanParkMacro = mix(vec3(0.088, 0.168, 0.058), vec3(0.135, 0.212, 0.076), macroB);
      vec3 urbanMacroCol = mix(urbanLotMacro, urbanParkMacro, urbanParkK);

      float open = (1.0 - forestK) * (1.0 - sandy);
      vec3 synthMacro = meadowCol;
      synthMacro = mix(synthMacro, cropCol, fieldK);
      synthMacro = mix(synthMacro, forestCol, forestK);
      synthMacro = mix(synthMacro, coastCol, sandy);
      // Clean urban concrete/plaza/park ground across BOTH East Bank (city_mask) AND West Bank urban/industrial riverfront!
      if (urbanAny > 0.01) {
        float lotGrid = step(0.42, tNoise(vWPos.xz / 42.0));
        // West Bank & Harbor industrial/downtown core leans hard-surface concrete/yards + riverside parks; outer suburbs lean lush lawns + residential driveways
        float hardUrban = clamp(metroCore * (1.0 - urbanParkK * 0.78) * (0.55 + 0.45 * lotGrid), 0.0, 1.0);
        vec3 suburbYard = mix(urbanParkMacro * (0.92 + 0.16 * macroC), urbanLotMacro * 1.06, smoothstep(0.55, 0.82, tNoise(vWPos.xz / 24.0)) * 0.45);
        vec3 metroGround = mix(suburbYard, urbanMacroCol, clamp(metroCore * 0.85 + hardUrban * 0.35, 0.0, 1.0));
        float maskBlend = inMask
          ? smoothstep(0.0, 0.04, min(min(muv.x, 1.0 - muv.x), min(muv.y, 1.0 - muv.y)))
          : urbanAny;
        synthMacro = mix(synthMacro, metroGround, maskBlend * (1.0 - sandy * 0.72));
      }
      // Subtle alpine snow cap above 265 m on gentler high mountain ridges
      float alpineSnow = smoothstep(265.0, 365.0, vWPos.y + (macroB - 0.5) * 32.0) * smoothstep(0.52, 0.82, smoothN.y);
      synthMacro = mix(synthMacro, vec3(0.84, 0.88, 0.92), alpineSnow);

      // Commit the crisp procedural macro albedo immediately so NO raw blurry satellite pixel is ever shown!
      diffuseColor.rgb = synthMacro;

      if (road < 0.995 && (walk * (1.0 - kerb)) < 0.995) {
        float wv[8];
        wv[0] = open * (1.0 - fieldK * 0.72) * (0.65 + 0.7 * macro) + fieldK * hedgerow * 0.8;
        wv[1] = open * 0.32 * (1.3 - 0.7 * macro) + fieldK * (1.0 - cropSoilMix) * 0.95;
        wv[2] = forestK * (1.0 - sandy);
        wv[3] = fieldK * cropSoilMix * (1.0 - hedgerow) * 1.15;
        wv[4] = wetShore * 0.45 + open * 0.05;
        wv[5] = sandy * (1.0 - wetShore * 0.35);
        wv[6] = fieldK * cropSoilMix * 0.22 * macroC + wetShore * 0.55;
        wv[7] = 0.0;
        float tot = 0.0;
        for (int i = 0; i < 7; i++) { wv[i] *= (1.0 - rockK); tot += wv[i]; }
        wv[7] = rockK; tot += rockK;
        float tile[8]; tile[0] = 3.6; tile[1] = 3.4; tile[2] = 4.2; tile[3] = 4.0; tile[4] = 3.0; tile[5] = 4.6; tile[6] = 3.6; tile[7] = 6.5;
        vec3 alb = vec3(0.0); vec4 surf = vec4(0.0); float wsum = 0.0;
        // High-res PBR 2DArray texture detail up to 1150 m (Top-2 dominant biomes = max 6 texture fetches!)
        float detailFar = max(uGTune.z, 1150.0);
        #ifndef PK_LOW_TEX_UNITS
        if (camD < detailFar && uGroundOn > 0.5) {
          int b0 = 0, b1 = 0;
          float w0 = -1.0, w1 = -1.0;
          for (int i = 0; i < 8; i++) {
            float wi = wv[i] / max(tot, 1e-4);
            if (wi > w0) { w1 = w0; b1 = b0; w0 = wi; b0 = i; }
            else if (wi > w1) { w1 = wi; b1 = i; }
          }
          vec2 dPdx = dFdx(vWPos.xz), dPdy = dFdy(vWPos.xz);
          bool useRot = camD < 210.0;
          mat2 rot = mat2(1.0, 0.0, 0.0, 1.0);
          if (useRot) { float ra = tNoise(vWPos.xz / 31.0) * 6.2831; rot = mat2(cos(ra), sin(ra), -sin(ra), cos(ra)); }
          for (int k = 0; k < 2; k++) {
            int bi = (k == 0) ? b0 : b1;
            float wi = (k == 0) ? w0 : w1;
            if (wi < 0.06) continue;
            float scA = tile[bi] * uGTune.w;
            vec2 uvA = vWPos.xz / scA;
            vec2 gxA = dPdx / scA, gyA = dPdy / scA;
            vec3 cA = textureGrad(tGA, vec3(uvA, float(bi)), gxA, gyA).rgb;
            if (useRot) {
              float scB = scA * 2.7;
              vec2 uvB = rot * (vWPos.xz / scB) + 0.37;
              float m = smoothstep(0.35, 0.65, tNoise(vWPos.xz / 9.0 + float(bi)));
              cA = mix(cA, textureGrad(tGA, vec3(uvB, float(bi)), rot * (dPdx / scB), rot * (dPdy / scB)).rgb, m * 0.5);
            }
            alb += wi * cA;
            surf += wi * textureGrad(tGP, vec3(uvA, float(bi)), gxA, gyA);
            wsum += wi;
          }
        }
        #endif
        if (wsum > 0.01) {
          alb /= wsum; surf /= wsum;
          float near = (1.0 - smoothstep(detailFar * 0.22, detailFar, camD)) * (1.0 - alpineSnow);
          float al = max(dot(alb, vec3(0.299, 0.587, 0.114)), 0.04);
          float ml = max(dot(synthMacro, vec3(0.299, 0.587, 0.114)), 0.04);
          // Modulate PBR micro-detail albedo smoothly into our crisp procedural biome palette (keeps zero satellite blur!)
          vec3 pbrTinted = mix(alb * clamp(ml / al, 0.52, 1.55), synthMacro * (0.58 + 0.84 * (alb / al)), 0.55);
          pbrTinted *= mix(1.0, surf.a, 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, pbrTinted, near);
          gTN = surf.rg * 2.0 - 1.0;
          // Add subtle directional crop-furrow & beach wind-ripple normal relief
          if (fieldK > 0.1) {
            float furDeriv = cos(rowCoord * 1.45 + fh * 31.0) * 0.42 * fieldK * (1.0 - hedgerow);
            gTN += (fh2 > 0.5 ? vec2(furDeriv, 0.0) : vec2(0.0, furDeriv));
          }
          if (sandy > 0.15 && wetShore < 0.8) {
            float sandRip = cos(vWPos.x * 2.4 + vWPos.z * 0.9 + macroC * 4.0) * 0.22 * sandy;
            gTN += vec2(sandRip, sandRip * 0.35);
          }
          gTW = near;
          gTR = mix(surf.b, 0.24, wetShore * 0.82);
        } else {
          // Far-distance crisp micro-contrast & farmland furrow relief (prevents smooth plastic look from aerials)
          diffuseColor.rgb *= 1.0 + (macroC - 0.5) * 0.22;
          gTR = mix(0.88, 0.24, wetShore * 0.82);
        }
        // Wine-country tulip flower beds: rich sunlit petal clusters + dark green leaf furrows visible across the valley
        if (vWPos.z < -4200.0 && vWPos.y < 140.0 && satChroma > 0.20 && satHint.g < max(satHint.r, satHint.b) * 0.90) {
          float tNear = smoothstep(0.20, 0.34, satChroma);
          float row = 0.5 + 0.5 * sin(vWPos.x * 5.2 + tNoise(vWPos.xz / 18.0) * 1.6);
          float bloom = smoothstep(0.26, 0.72, tNoise(vWPos.xz * 3.1) * 0.65 + tNoise(vWPos.xz * 9.5) * 0.35);
          float speck = tNoise(vWPos.xz * 12.0);
          vec3 stemCol = vec3(0.05, 0.14, 0.04) * (0.7 + 0.5 * speck);
          vec3 petalCol = satHint * (0.78 + 0.52 * speck);
          vec3 tulip = mix(stemCol, petalCol, bloom * (0.28 + 0.72 * row));
          diffuseColor.rgb = mix(diffuseColor.rgb, tulip, tNear * 0.92);
          gTN = mix(gTN, vec2((speck - 0.5) * 1.6, (bloom - 0.5) * 1.6), tNear * 0.85 * fade);
          gTW = max(gTW, tNear * 0.85 * fade);
          gTR = mix(gTR, 0.74, tNear);
        }
      }
      {
        // Dramatic dark coastal basalt & granite cliffs: irregular domain-warped oblique strata, vertical crag fissures, crevice AO & mossy ledges (zero flat diamonds or tan Venetian blinds)
        float warpLo = tNoise(vWPos.xz / 65.0) * 14.0 + tNoise(vWPos.xz / 19.0) * 4.2;
        float slopeRaw = 1.0 - smoothN.y;
        // high in the range bare rock starts on gentler slopes (about 20 degrees at 320 m and up, against 37 at the coast): the 20-35 degree mountainsides
        // were left to the satellite photo, which stretches into a smooth tan smear at that height
        float altK = smoothstep(140.0, 320.0, vWPos.y);
        float steep = smoothstep(mix(0.20, 0.06, altK), mix(0.46, 0.22, altK), slopeRaw + (tNoise(vWPos.xz / 24.0) - 0.5) * 0.10);
        float lumB = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float snowMask = smoothstep(0.68, 0.88, lumB) * smoothstep(220.0, 340.0, vWPos.y);
        float rockAmt = steep * (1.0 - snowMask) * (1.0 - road);
        if (rockAmt > 0.01) {
          // Photo-real rock: the scanned cliff projected from three sides (no smearing down a face), at two scales so it holds from the roadside to across
          // the valley (the far scale breaks the tiling into ledges and buttresses), with the rock-face scan adding grain close up. Bedding and weathering
          // only tint the scan now; they used to paint the whole face, which read as smooth grey bands from a distance.
          float yStrata = vWPos.y * 0.34 + vWPos.x * 0.045 - vWPos.z * 0.035 + warpLo;
          float strata = smoothstep(0.15, 0.85, tNoise(vec2(yStrata * 0.85, (vWPos.x - vWPos.z) / 55.0)));
          float blot = tNoise(vec2(vWPos.x - vWPos.z, vWPos.y * 0.4) / 28.0);
          vec3 tw = pow(abs(smoothN), vec3(4.0)); tw /= max(1e-4, tw.x + tw.y + tw.z);
          // warp and tilt the projection so the scan's bedding undulates and dips instead of repeating as level contour lines every 13 m
          vec3 P = vWPos + vec3(warpLo * 0.7, warpLo * 0.9 + dot(vWPos.xz, vec2(0.11, -0.07)), warpLo * 0.5);
          vec3 cMid = texture2D(tRockA, P.zy / 13.0).rgb * tw.x + texture2D(tRockA, P.xz / 13.0).rgb * tw.y + texture2D(tRockA, P.xy / 13.0).rgb * tw.z;
          vec3 cFar = texture2D(tRockA, P.zy / 97.0 + 0.31).rgb * tw.x + texture2D(tRockA, P.xz / 97.0 + 0.31).rgb * tw.y + texture2D(tRockA, P.xy / 97.0 + 0.31).rgb * tw.z;
          // the scan is orange sandstone, so only its light and shade are used (divided by its mean, 0.113 linear); the colour is Superior granite and basalt
          float dMid = dot(cMid, vec3(0.333)) / 0.113, dFar = dot(cFar, vec3(0.333)) / 0.113;
          vec3 tone = mix(vec3(0.075, 0.080, 0.088), vec3(0.20, 0.196, 0.19), smoothstep(0.25, 0.75, tNoise(P.xz / 140.0) * 0.6 + strata * 0.4));
          tone = mix(tone, vec3(0.23, 0.18, 0.14), smoothstep(0.5, 0.85, blot) * 0.6);                        // iron-stained bands of the same rock
          vec3 rockC = tone * mix(1.0, dMid, 0.8) * mix(1.0, dFar, 0.75);
          float nearK = 1.0 - smoothstep(110.0, 360.0, camD);
          if (nearK > 0.01) {
            vec3 cNear = texture2D(tRockB, P.zy / 3.4).rgb * tw.x + texture2D(tRockB, P.xz / 3.4).rgb * tw.y + texture2D(tRockB, P.xy / 3.4).rgb * tw.z;
            rockC *= mix(1.0, dot(cNear, vec3(0.333)) / 0.072, 0.5 * nearK);                                   // close-up grain (rock-face scan, mean 0.072)
          }
          rockC *= clamp(lumB / 0.30, 0.78, 1.08);                                                             // keep the satellite's broad light and shade
          float crev = smoothstep(0.35, 1.1, dMid);                                                            // the scan's dark cracks and overhangs
          // Dark evergreen moss and lichen on the gentler shelves below the snowline
          float mossK = smoothstep(0.54, 0.78, smoothN.y + (tNoise(P.xz / 11.0) - 0.5) * 0.22) * smoothstep(260.0, 130.0, vWPos.y) * (1.0 - smoothstep(10.0, 4.0, vWPos.y));
          rockC = mix(rockC, vec3(0.06, 0.10, 0.045) * (0.7 + 0.6 * crev), mossK * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, rockC, rockAmt);
          // the scan's normal map, projected the same three ways, as world-space relief
          vec3 nX = texture2D(tRockN, P.zy / 13.0).xyz * 2.0 - 1.0, nY = texture2D(tRockN, P.xz / 13.0).xyz * 2.0 - 1.0, nZ = texture2D(tRockN, P.xy / 13.0).xyz * 2.0 - 1.0;
          gRockN = (vec3(0.0, nX.y, nX.x) * tw.x + vec3(nY.x, 0.0, nY.y) * tw.y + vec3(nZ.x, nZ.y, 0.0) * tw.z) * 1.7;
          gRockW = rockAmt * (1.0 - smoothstep(1400.0, 5200.0, camD) * 0.65);
          gRockR = mix(0.97, 0.72, crev) * (1.0 - 0.52 * uWet);
        } else if (snowMask > 0.05) {
          // Crystalline micro-normal & wind-scoured sastrugi snow sparkle on high alpine ridges
          float s1 = tNoise(vWPos.xz / 14.0), s2 = tNoise(vWPos.xz / 3.2 + 5.7);
          gRockN = vec3((s1 - 0.5) * 0.55 + (s2 - 0.5) * 0.35, 0.0, (s2 - 0.5) * 0.45);
          gRockW = snowMask * (1.0 - smoothstep(800.0, 4000.0, camD) * 0.7);
          gRockR = 0.38 + 0.22 * s1;
        }
      }
      if ((inMask || metroCore > 0.25) && (road + walk + kerb) < 0.995) {
        // Urban parcels, plazas, parking aprons, industrial yards & city parks across BOTH riverbanks:
        // crisp multi-scale architectural pavers, weathered concrete & manicured park turf (zero blurry satellite pixels!)
        float parcelMask = (inMask ? 1.0 : metroCore) * (1.0 - clamp(road + walk, 0.0, 1.0)) * (1.0 - smoothstep(320.0, 1850.0, camD));
        if (parcelMask > 0.005) {
          vec2 up = vWPos.xz;
          float hardLot = (1.0 - urbanParkK) * (1.0 - sandy * 0.8);
          // Architectural plaza / concrete lot grid with weathered aggregate & expansion joints
          vec2 lotG = fract(up / 4.2);
          float lotSeamX = 1.0 - smoothstep(0.0, 0.032, min(lotG.x, 1.0 - lotG.x));
          float lotSeamY = 1.0 - smoothstep(0.0, 0.032, min(lotG.y, 1.0 - lotG.y));
          float lotSeam = max(lotSeamX, lotSeamY) * (1.0 - smoothstep(45.0, 220.0, camD));
          vec3 lotTexA = texture2D(tPave, up / 3.4).rgb;
          vec3 lotTexB = texture2D(tPave, up / 13.5 + 0.27).rgb;
          float lotStain = 0.82 + 0.30 * tNoise(up / 18.0) * (0.75 + 0.35 * tNoise(up / 4.8));
          vec3 lotCol = mix(lotTexA, lotTexA * (0.62 + 0.72 * lotTexB), 0.50) * lotStain * (1.0 - 0.24 * lotSeam);
          float lotLum = max(dot(lotCol, vec3(0.299, 0.587, 0.114)), 0.05);
          float baseLum = max(dot(urbanLotMacro, vec3(0.299, 0.587, 0.114)), 0.05);
          lotCol *= clamp(baseLum / lotLum, 0.68, 1.32);
          // Urban parks, medians & manicured lawns with subtle stadium/park mower stripes
          float turfStripe = 1.0 + 0.085 * sin(up.x * 1.15 + up.y * 0.32);
          float turfFine = 0.82 + 0.34 * tNoise(up / 1.6) * (0.7 + 0.4 * tNoise(up / 6.2));
          vec3 parkCol = urbanParkMacro * turfStripe * turfFine;
          vec3 urbanBase = mix(parkCol, lotCol, hardLot);
          diffuseColor.rgb = mix(diffuseColor.rgb, urbanBase, parcelMask * (0.62 + 0.32 * hardLot));
          // Tactile analytical normal relief for plazas, concrete aprons & city lawns
          float nH1 = tNoise(up / 1.8), nH2 = tNoise((up + vec2(0.35, 0.0)) / 1.8), nH3 = tNoise((up + vec2(0.0, 0.35)) / 1.8);
          vec2 microN = vec2(nH2 - nH1, nH3 - nH1) * (2.6 + 1.4 * hardLot);
          vec2 seamN = vec2((lotG.x < 0.5 ? -1.0 : 1.0) * lotSeamX, (lotG.y < 0.5 ? -1.0 : 1.0) * lotSeamY) * 0.65 * hardLot;
          gUrbanN = microN + seamN;
          gUrbanW = max(gUrbanW, parcelMask * (0.55 + 0.35 * hardLot));
          gUrbanR = mix(0.92, 0.78 + 0.14 * lotTexB.r, hardLot);
        }
      }
      if (inMask && (road + walk + kerb) > 0.002) {
        vec2 sp = vWPos.xz;
        vec3 col = diffuseColor.rgb;
        if (walk > 0.005) {
          vec2 slabF = fract(sp / 1.7);
          float jointX = 1.0 - smoothstep(0.0, 0.045, min(slabF.x, 1.0 - slabF.x));
          float jointY = 1.0 - smoothstep(0.0, 0.045, min(slabF.y, 1.0 - slabF.y));
          float joint = max(jointX, jointY);
          float stain = 0.84 + 0.24 * tNoise(sp / 9.5);
          vec3 pave = texture2D(tPave, sp / 1.7).rgb * (0.84 + 0.20 * fract(sin(dot(floor(sp / 1.7), vec2(12.9898, 78.233))) * 43758.5453)) * stain;
          float jFade = 1.0 - smoothstep(25.0, 110.0, camD);
          pave *= 1.0 - 0.28 * joint * jFade;
          col = mix(col, pave * 0.88, walk);
          // Crisp sidewalk joint bevel & brushed concrete normal relief
          float wN0 = tNoise(sp / 0.85), wNx = tNoise((sp + vec2(0.18, 0.0)) / 0.85), wNz = tNoise((sp + vec2(0.0, 0.18)) / 0.85);
          vec2 walkN = vec2((slabF.x < 0.5 ? -1.0 : 1.0) * jointX, (slabF.y < 0.5 ? -1.0 : 1.0) * jointY) * 0.72 * jFade + vec2(wNx - wN0, wNz - wN0) * 2.2 * jFade;
          gUrbanN = mix(gUrbanN, walkN, walk);
          gUrbanW = max(gUrbanW, walk * (0.45 + 0.55 * jFade));
          gUrbanR = mix(gUrbanR, 0.74 + 0.18 * stain, walk);
        }
        col = mix(col, vec3(0.56, 0.55, 0.52) * (0.78 + 0.34 * tNoise(sp / 0.85)) * (0.88 + 0.20 * tNoise(sp / 3.1)), kerb);
        if (road > 0.005) {
          vec3 a1 = texture2D(tAsph, sp / 3.2).rgb, a2 = texture2D(tAsph, sp / 12.5 + 0.37).rgb;
          float cellN = fract(sin(dot(floor(sp / 6.0), vec2(12.9898, 78.233))) * 43758.5453);
          float cellM = fract(sin(dot(floor(sp / 23.0), vec2(39.3468, 11.135))) * 24634.6345);
          float patchMacro = 0.88 + 0.22 * tNoise(sp / 28.0);
          vec3 asph = mix(a1, a1 * (0.55 + a2 * 0.9), 0.55) * (0.86 + 0.18 * cellN) * (0.88 + 0.18 * cellM) * patchMacro;
          asph *= 1.0 - 0.22 * smoothstep(0.78, 0.98, cellN) * smoothstep(0.3, 0.9, a2.r);
          // On Map Overview (uMapFade > 0.5) deepen asphalt contrast so every downtown/suburban street reads crisply from orbit
          vec3 roadCol = mix(asph * 1.12, vec3(0.085, 0.095, 0.115), uMapFade * 0.72);
          col = mix(col, roadCol, road);
        }
        gWet = uWet * max(road, walk * 0.7);
        gRoad = road;
        gPud = puddleAt(vWPos.xz, uPool) * road * (1.0 - smoothstep(600.0, 1400.0, camD));
        col *= 1.0 - 0.26 * gWet;
        col *= 1.0 - 0.30 * gPud;
        diffuseColor.rgb = col;
      }
      diffuseColor.rgb *= 1.0 - 0.14 * uWet;           // wet ground everywhere`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(0.55, 1.0, gTR), gTW);\nroughnessFactor = mix(roughnessFactor, gUrbanR, gUrbanW * (1.0 - road));\nroughnessFactor = mix(roughnessFactor, gRockR, gRockW);\nroughnessFactor = mix(roughnessFactor * (1.0 - 0.12 * smoothstep(0.0, 0.4, gWet)), max(0.24, roughnessFactor * 0.5), smoothstep(0.35, 0.95, gWet));\nroughnessFactor = mix(roughnessFactor, 0.06, gPud);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.02, gPud);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      ${buildPlaykitGiInjectGlsl('0.78')}
      { if (gPud > 0.01 || gWet > 0.01) { float fBase = clamp(1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0), 0.0, 1.0); float fW = fBase * fBase * fBase; reflectedLight.indirectSpecular = min(max(reflectedLight.indirectSpecular, vec3(0.0)), vec3(16.0)) * (1.0 + gPud * (0.18 + 0.65 * fW) + gWet * 0.10 * fW); } }`);
    sh.fragmentShader = injectRoadPbr(sh.fragmentShader, 'vWPos.xz');
    Object.assign(sh.uniforms, roadUniforms);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float dfade = gTW * (1.0 - road) * (1.0 - gPud);
        float ufade = gUrbanW * (1.0 - road) * (1.0 - gPud);
        if (dfade > 0.002 || ufade > 0.002 || gRockW > 0.002) {
          vec3 nWv = inverseTransformDirection(normal, viewMatrix);
          if (dfade > 0.002 || ufade > 0.002) {
            vec3 refA = abs(nWv.z) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
            vec3 T = normalize(cross(refA, nWv)), B = cross(nWv, T);
            if (dfade > 0.002) nWv = normalize(nWv + (T * gTN.x + B * gTN.y) * 1.42 * dfade);
            if (ufade > 0.002) nWv = normalize(nWv + (T * gUrbanN.x + B * gUrbanN.y) * 0.85 * ufade);
          }
          if (gRockW > 0.002) {
            nWv = normalize(nWv + gRockN * 0.55 * gRockW);
          }
          normal = normalize((viewMatrix * vec4(nWv, 0.0)).xyz);
        }
      }`);
    m.userData.shader = sh;
  };
  m.customProgramCacheKey = () => 'apex-terrain-detail-pkgi-v6';
}

let composer: EffectComposer | null = null;
let cinePass: ShaderPass | null = null;
let aoPass: AoPass | null = null;
let bloomPass: UnrealBloomPass | null = null;
let outputPass: OutputPass | null = null;
let gradePass: GradePass | null = null;
let aaPass: ShaderPass | SMAAPass | null = null;
let fsr1Pass: Fsr1WebGLPass | null = null;
let fsrEnabled = (() => { try { const q = new URLSearchParams(location.search).get('fsr') ?? localStorage.getItem('apex.fsr'); return q !== '0'; } catch { return true; } })();
const USE_SMAA = (() => { try { return new URLSearchParams(location.search).get('aa') === 'smaa'; } catch { return false; } })();
let dbgCam: { pos: THREE.Vector3; at: THREE.Vector3 } | null = null;     // review tool: window.regionViewer.cam(x,y,z, tx,ty,tz) holds the camera still; cam() releases it
let fxOn = true;
const ctxLostEl = document.createElement('div');
ctxLostEl.style.cssText = 'position:fixed;left:50%;top:20px;transform:translateX(-50%);z-index:9999;display:none;padding:10px 18px;border-radius:12px;background:rgba(160,24,24,0.92);color:#fff;font:600 13px/1.4 Inter,system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,0.45);pointer-events:none';
ctxLostEl.textContent = 'GPU memory exhausted (WebGL context lost) — close other GPU apps/models or reload';
document.body.appendChild(ctxLostEl);
let glContextLost = false;
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  glContextLost = true;
  ctxLostEl.style.display = 'block';
  try { cineFade.style.opacity = '0'; } catch { /* not created yet */ }
  console.warn('[apex] WebGL context lost (likely GPU VRAM pressure) — waiting for GPU restore');
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  glContextLost = false;
  ctxLostEl.style.display = 'none';
  console.warn('[apex] WebGL context restored');
});
if (!USE_WEBGPU) try {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  // the scene is drawn into the composer's read buffer: match depthTexture pixel dimensions to renderTarget2 (pixelRatio-scaled)
  const initPr = renderer.getPixelRatio();
  composer.renderTarget2.depthTexture = new THREE.DepthTexture(Math.max(1, Math.floor(innerWidth * initPr)), Math.max(1, Math.floor(innerHeight * initPr)));
  composer.renderTarget2.depthTexture.type = THREE.UnsignedIntType;
  aoPass = new AoPass(camera, Math.max(320, Math.floor(innerWidth * 0.5)), Math.max(180, Math.floor(innerHeight * 0.5)));
  composer.addPass(aoPass);
  composer.setSize(innerWidth, innerHeight);
  // Quarter-res bloom (capped at 480x270): visually identical wide glow at ~4x lower GPU fill & bandwidth across 11 blur passes
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.min(480, Math.max(160, Math.floor(innerWidth * 0.25))), Math.min(270, Math.max(90, Math.floor(innerHeight * 0.25)))),
    0.34, 0.45, 1.45
  );
  composer.addPass(bloomPass);
  // cinematic pass: speed blur toward screen edges, depth-occluded 8-tap jittered volumetric Mie sun shafts, lens rain, vibrance, vignette, grain,
  // plus fused AgX filmic tone mapping + sRGB encode when GradePass is inactive (saves an entire full-res HalfFloat pass)
  cinePass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, tSkyMask: { value: null }, uHasSkyMask: { value: 1 },
      uSpeed: { value: 0 }, uSun: { value: new THREE.Vector2(0.5, 0.8) }, uShaft: { value: 0 },
      uTime: { value: 0 }, uVig: { value: 0.28 }, uAspect: { value: 1.6 }, uSunCol: { value: new THREE.Color(1, 0.9, 0.7) },
      uToneMap: { value: 1 }, uExposure: { value: 1.08 },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse, tSkyMask; uniform float uHasSkyMask, uSpeed, uShaft, uTime, uVig, uAspect, uToneMap, uExposure; uniform vec2 uSun; uniform vec3 uSunCol;
      varying vec2 vUv;
      ${LENS_RAIN_GLSL}
      ${LENS_DIRT_GLSL}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      vec3 sanitizeHdr(vec3 c) {
        return vec3(
          !(c.r > 0.0) ? 0.0 : min(c.r, 48.0),
          !(c.g > 0.0) ? 0.0 : min(c.g, 48.0),
          !(c.b > 0.0) ? 0.0 : min(c.b, 48.0)
        );
      }
      // Troy Sobotka's AgX filmic tone mapping (prefixed to never collide with Three.js built-in agxDefaultContrastApprox)
      vec3 apexAgxContrast(vec3 x) {
        vec3 x2 = x * x;
        vec3 x4 = x2 * x2;
        return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
      }
      vec3 apexAgxToneMap(vec3 c, float expVal) {
        const mat3 agxIn = mat3(
          0.842479062253094,  0.0423282422610123, 0.0423756549057051,
          0.0784335999999992, 0.878468636469772,  0.0784336,
          0.0792237451477643, 0.0791661274605434, 0.879142973793104
        );
        const mat3 agxOut = mat3(
           1.19687900512017,   -0.0528968517574562, -0.0529716355144438,
          -0.0980208811401368,  1.15190312990417,   -0.0980434501171241,
          -0.0990297440797205, -0.0989611768448433,  1.15107367264116
        );
        vec3 safeIn = sanitizeHdr(c) * max(expVal, 0.01);
        vec3 v = max(agxIn * safeIn, vec3(1e-5));
        v = (clamp(log2(v), -12.47393, 4.026069) + 12.47393) / (4.026069 + 12.47393);
        v = clamp(agxOut * apexAgxContrast(v), 0.0, 1.0);
        // Subtle photographic punch (guard pow base >= 1e-5 so D3D11 never hits pow(0.0, 1.05) = NaN)
        float l = dot(v, vec3(0.2126, 0.7152, 0.0722));
        vec3 punched = pow(max(v, vec3(1e-5)), vec3(1.05));
        return clamp(mix(vec3(l), punched, 1.07), 0.0, 1.0);
      }
      void main() {
        vec2 c = vec2(0.5, 0.42);
        vec2 d = vUv - c;
        float rd = length(d * vec2(uAspect, 1.0));
        // speed blur: samples pulled toward the vanishing point, none in the center so the car and road ahead stay sharp
        float amt = uSpeed * 0.06 * smoothstep(0.10, 0.75, rd);
        vec3 col = vec3(0.0);
        float ca = (0.0007 + uSpeed * 0.0012) * rd;
        if (amt <= 0.0008) {
          col = vec3(
            texture2D(tDiffuse, clamp(vUv + d * ca, vec2(0.001), vec2(0.999))).r,
            texture2D(tDiffuse, vUv).g,
            texture2D(tDiffuse, clamp(vUv - d * ca, vec2(0.001), vec2(0.999))).b
          );
        } else {
          vec3 acc = vec3(0.0);
          for (int i = 0; i < 6; i++) {
            float t = float(i) / 5.0;
            acc += sanitizeHdr(texture2D(tDiffuse, clamp(vUv - d * amt * t, vec2(0.001), vec2(0.999))).rgb);
          }
          acc /= 6.0;
          col = vec3(
            mix(acc.r, texture2D(tDiffuse, clamp(vUv + d * ca, vec2(0.001), vec2(0.999))).r, 0.45),
            acc.g,
            mix(acc.b, texture2D(tDiffuse, clamp(vUv - d * ca, vec2(0.001), vec2(0.999))).b, 0.45)
          );
        }
        col = sanitizeHdr(col);
        float j = hash(vUv * 1000.0 + uTime);
        // Depth-occluded volumetric Mie sun shafts: 8 jittered march steps gated by true half-res sky occlusion (tSkyMask.b)
        // so skyscrapers, bridges & tree canopies cast authentic crepuscular god rays without white buildings glowing falsely.
        float sunDist = length((uSun - vUv) * vec2(uAspect, 1.0));
        if (uShaft > 0.01 && sunDist < 1.35) {
          vec2 ds = (uSun - vUv) / 8.0;
          vec2 p = vUv + ds * j;
          vec3 accS = vec3(0.0);
          float w = 1.0;
          for (int i = 0; i < 8; i++) {
            vec2 cp = clamp(p, vec2(0.001), vec2(0.999));
            vec3 s = sanitizeHdr(texture2D(tDiffuse, cp).rgb);
            float l = dot(s, vec3(0.3, 0.59, 0.11));
            float skyVis = uHasSkyMask > 0.5 ? clamp(texture2D(tSkyMask, cp).b, 0.0, 1.0) : smoothstep(1.15, 2.5, l);
            float sampleAmt = uHasSkyMask > 0.5 ? skyVis * (0.45 + 0.55 * smoothstep(0.45, 1.8, l)) : skyVis;
            accS += mix(uSunCol * 1.1, s, 0.52) * sampleAmt * w;
            w *= 0.85;
            p += ds;
          }
          float phaseBase = max(1e-4, 1.0 - sunDist * 0.72);
          float phase = pow(phaseBase, 1.75);
          col += accS * 0.095 * uSunCol * uShaft * (0.18 + 0.82 * phase);
        }
        col = lensWaterApply(tDiffuse, vUv, col);
        col = lensDirtApply(vUv, col);
        // Subtle AAA photographic clarity: clean vibrance without muddying skies or crushing shadow detail
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float sat = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
        col = mix(vec3(luma), col, 1.0 + 0.10 * (1.0 - clamp(sat * 1.4, 0.0, 1.0)));
        // vignette and fine film grain
        col *= 1.0 - uVig * smoothstep(0.38, 1.08, rd);
        col += (j - 0.5) * 0.008;
        if (uToneMap > 0.5) col = apexAgxToneMap(col, uExposure);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  cinePass.uniforms.tSkyMask.value = aoPass.maskTexture;
  Object.assign(cinePass.uniforms, lensRain.uniforms, lensDirtU);
  composer.addPass(cinePass);
  outputPass = new OutputPass();
  outputPass.enabled = false;
  composer.addPass(outputPass);
  // colour grade (the platform's cinematic LUTs) and film/tape lenses, after tone mapping; options in Settings > Graphics
  gradePass = new GradePass(innerWidth, innerHeight);
  gradePass.lut = DEFAULT_LUT; gradePass.lutAmount = DEFAULT_LUT_AMT;
  try { gradePass.lut = localStorage.getItem('apex.lut') ?? DEFAULT_LUT; gradePass.lens = (localStorage.getItem('apex.lens') as GameLens) ?? 'none'; const a = parseFloat(localStorage.getItem('apex.lutAmt') ?? ''); if (!Number.isNaN(a)) gradePass.lutAmount = a; } catch { /* storage blocked */ }
  composer.addPass(gradePass);
  // Single-pass Luma FXAA (replaces 3 full-res SMAA passes & 2 full-res buffers for ~3x faster edge AA; ?aa=smaa restores SMAA)
  if (USE_SMAA) {
    aaPass = new SMAAPass();
  } else {
    aaPass = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uInvRes: { value: new THREE.Vector2(1 / innerWidth, 1 / innerHeight) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform vec2 uInvRes; varying vec2 vUv;
        float lumaOf(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
        void main() {
          vec3 rgbM = texture2D(tDiffuse, vUv).rgb;
          vec3 rgbNW = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * uInvRes).rgb;
          vec3 rgbNE = texture2D(tDiffuse, vUv + vec2( 1.0, -1.0) * uInvRes).rgb;
          vec3 rgbSW = texture2D(tDiffuse, vUv + vec2(-1.0,  1.0) * uInvRes).rgb;
          vec3 rgbSE = texture2D(tDiffuse, vUv + vec2( 1.0,  1.0) * uInvRes).rgb;
          float lumaM = lumaOf(rgbM), lumaNW = lumaOf(rgbNW), lumaNE = lumaOf(rgbNE), lumaSW = lumaOf(rgbSW), lumaSE = lumaOf(rgbSE);
          float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
          float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
          if (lumaMax - lumaMin < max(0.045, lumaMax * 0.115)) { gl_FragColor = vec4(rgbM, 1.0); return; }
          vec2 dir = vec2(-((lumaNW + lumaNE) - (lumaSW + lumaSE)), ((lumaNW + lumaSW) - (lumaNE + lumaSE)));
          float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
          dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + dirReduce), vec2(-8.0), vec2(8.0)) * uInvRes;
          vec3 rgbA = 0.5 * (texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
          vec3 rgbB = rgbA * 0.5 + 0.25 * (texture2D(tDiffuse, vUv - dir * 0.5).rgb + texture2D(tDiffuse, vUv + dir * 0.5).rgb);
          float lumaB = lumaOf(rgbB);
          gl_FragColor = vec4((lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB, 1.0);
        }`,
    });
  }
  composer.addPass(aaPass);
  // AMD FidelityFX FSR 1.0 (EASU directional upscale + RCAS sharpening) — matches Vesselbound's Intel iGPU profile
  fsr1Pass = new Fsr1WebGLPass({ sharpness: 0.30 });
  fsr1Pass.enabled = fsrEnabled;
  composer.addPass(fsr1Pass);
} catch (e) { console.warn('post effects unavailable', e); composer = null; }

let meta: RegionMeta;
let heights: Float32Array;
let hiRes = false;                                   // the 6 m height grid and 4 m ground texture (tools/build_terrain_hi.py); ?hires=0 turns it off
let terrain: THREE.Group;
let terrainMat: THREE.MeshStandardMaterial;
const circuitGroup = new THREE.Group();
circuitGroup.name = 'circuits';
const labelGroup = new THREE.Group();
labelGroup.name = 'labels';
scene.add(circuitGroup, labelGroup);
circuitGroup.visible = false;      // the wide review ribbons; the street furniture (barriers, kerbs, gantry) stays on
let exag = 1;

function hAt(xw: number, zw: number): number {
  const px = (xw - GRID.ox) / meta.mpp + meta.width / 2;
  const py = (zw - GRID.oz) / meta.mpp + meta.height / 2;
  const x0 = Math.max(0, Math.min(meta.width - 2, Math.floor(px)));
  const y0 = Math.max(0, Math.min(meta.height - 2, Math.floor(py)));
  const fx = px - x0, fy = py - y0, W = meta.width;
  const a = heights[y0 * W + x0], b = heights[y0 * W + x0 + 1];
  const c = heights[(y0 + 1) * W + x0], d = heights[(y0 + 1) * W + x0 + 1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

// height of the terrain MESH under a point: the mesh uses every second map pixel with two triangles per cell, so it is not the same surface as the
// bilinear hAt(); the car has to sit on what is drawn, or its tyres sink into the road
function meshH(xw: number, zw: number): number {
  const stride = 2, W = meta.width, H = meta.height;
  const px = Math.max(0, Math.min(W - 1, (xw - GRID.ox) / meta.mpp + W / 2)), py = Math.max(0, Math.min(H - 1, (zw - GRID.oz) / meta.mpp + H / 2));
  const nx = Math.floor((W - 1) / stride) + 1, ny = Math.floor((H - 1) / stride) + 1;
  const gi = Math.min(nx - 2, Math.floor(px / stride)), gj = Math.min(ny - 2, Math.floor(py / stride));
  const u = (px - gi * stride) / stride, v = (py - gj * stride) / stride;
  const hv = (i: number, j: number): number => heights[Math.min(j * stride, H - 1) * W + Math.min(i * stride, W - 1)] * exag;
  const a = hv(gi, gj), b = hv(gi + 1, gj), c = hv(gi, gj + 1), d = hv(gi + 1, gj + 1);
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

const TERRAIN_LOD = !location.search.includes('terrainlod=0');               // distance LOD for the terrain tiles (enginePerf.populateTerrainLOD)
function buildTerrain(): void {
  const stride = 2;
  const nx = Math.floor((meta.width - 1) / stride) + 1;
  const ny = Math.floor((meta.height - 1) / stride) + 1;
  const pos = new Float32Array(nx * ny * 3);
  const uv = new Float32Array(nx * ny * 2);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const px = Math.min(i * stride, meta.width - 1);
      const py = Math.min(j * stride, meta.height - 1);
      const k = j * nx + i;
      pos[k * 3] = (px - meta.width / 2) * meta.mpp + GRID.ox;
      pos[k * 3 + 1] = heights[py * meta.width + px] * exag;
      pos[k * 3 + 2] = (py - meta.height / 2) * meta.mpp + GRID.oz;
      uv[k * 2] = px / (meta.width - 1);
      uv[k * 2 + 1] = 1 - py / (meta.height - 1);
    }
  }
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let t = 0;
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx[t++] = a; idx[t++] = c; idx[t++] = b;
      idx[t++] = b; idx[t++] = c; idx[t++] = d;
    }
  }
  const tmpGeo = new THREE.BufferGeometry();
  tmpGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  tmpGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  tmpGeo.computeVertexNormals();
  const nor = tmpGeo.getAttribute('normal').array as Float32Array;
  tmpGeo.dispose();

  if (terrain) {
    if (TERRAIN_LOD) {
    // On WebGPU mid/low iGPUs, use 240-cell tiles (2,880 m wide, corner radius 2,036 m -> ~42 tiles instead of 72!)
    // with LOD 0 out to 2650 m (> 2036 m + 614 m buffer so terrain under & ahead of roads NEVER drops to coarse LOD 1!)
    const tv = (USE_WEBGPU && perfTier !== 'high') ? 240 : 144;
    const lodD = (USE_WEBGPU && perfTier !== 'high') ? [0, 2650, 4400, 7000] : [0, 1700, 3200, 5800];
    populateTerrainLOD(terrain, terrainMat, nx, ny, pos, uv, nor, tv, lodD);
  } else populateTiledTerrain(terrain, terrainMat, nx, ny, pos, uv, nor, 8, 6);
    return;
  }
  terrV.value.set(meta.width * meta.mpp, meta.height * meta.mpp); terrO.value.set(GRID.ox, GRID.oz);
  // Mobile browsers use albedo.jpg (1376x1918, ~14 MB VRAM) instead of albedo_hi.jpg (4128x5754, ~126 MB VRAM + ~100 MB decode RAM)
  const useHiAlbedo = hiRes && !IS_PHONE;
  const tex = new THREE.TextureLoader().load(BASE + (useHiAlbedo ? 'albedo_hi.jpg' : 'albedo.jpg'));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = IS_PHONE ? 2 : 4;
  if (USE_WEBGPU && tslRegionCtx) {
    webgpuTerrainHandle = createApexIronportTerrainTslMaterial({
      albedoMap: tex,
      maskMap: loadedCityMaskTex ?? maskTex,
      classMap: classTex,
      asphaltMap: loadPbr1K('ground_asphalt_dry.png', true, 0x35373c, 1024),
      paveMap: loadPbr1K('ground_concrete_sidewalk.png', true, 0xa2a09a, 512),
      grassMap: loadPbr1K('ground_grass_meadow.png', true, 0x3f642c, 512),
      forestMap: loadPbr1K('ground_forest_floor.png', true, 0x2a3b1e, 512),
      rockMap: rockTex.a.value,
      maskVec,
      terrSize: terrV.value,
      terrOrigin: terrO.value,
      edge: edgeU.value,
      shared: tslRegionCtx.shared,
      gi: tslRegionCtx.gi,
      leanMode: perfTier !== 'high',
      // hero tex: streets and sidewalks at real-world scale with their own normal + roughness maps (the high tier's full shader only)
      heroGround: perfTier === 'high' && HERO.tex ? {
        asphaltNormal: loadPbr1K('ground_asphalt_dry_normal.png', false, 0x8080ff, 1024), asphaltRough: loadPbr1K('ground_asphalt_dry_roughness.png', false, 0xb8b8b8, 512),
        paveNormal: loadPbr1K('ground_concrete_sidewalk_normal.png', false, 0x8080ff, 1024), paveRough: loadPbr1K('ground_concrete_sidewalk_roughness.png', false, 0xc8c8c8, 512),
      } : undefined,
    });
    terrainMat = webgpuTerrainHandle.material as unknown as THREE.MeshStandardMaterial;
  } else {
    terrainMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, transparent: false });
    applyTerrainDetail(terrainMat);
    csmSetup(terrainMat);
  }
  terrain = new THREE.Group();
  terrain.name = 'terrain-tiles';
  if (TERRAIN_LOD) {
    const tv = (USE_WEBGPU && perfTier !== 'high') ? 240 : 144;
    const lodD = (USE_WEBGPU && perfTier !== 'high') ? [0, 2650, 4400, 7000] : [0, 1700, 3200, 5800];
    populateTerrainLOD(terrain, terrainMat, nx, ny, pos, uv, nor, tv, lodD);
  } else populateTiledTerrain(terrain, terrainMat, nx, ny, pos, uv, nor, 8, 6);
  scene.add(terrain);
  // water: region footprint, extended far to the west so the Great Lake runs to the horizon
  const rw = meta.width * meta.mpp, rh = meta.height * meta.mpp, ext = 60000;
  edgeU.value.set(rw / 2, rh / 2);                                               // half extents of the map, for the soft edge fade
  apexWater = new ApexWater({ terrain: (x, z) => hAt(x, z), ground: (x, z) => groundH(x, z), creek: (x, z) => creekWater(x, z), marsh: (x, z, g) => wild?.waterAt(x, z, g) ?? null });
  if (apexWater.wake) scene.add(apexWater.wake.group);
  (window as unknown as { apexWater?: unknown }).apexWater = apexWater;                // review hook (scripts/apex-water-capture.mjs)
  waterSurface = new WaterSurface(scene, rw, rh, ext, edgeU.value, GRID.ox - rw / 2, GRID.oz - rh / 2, atmosphere, (x, z) => hAt(x, z), apexWater.swell);
  waterMesh = waterSurface.mesh;
}

function ribbon(pts: number[][], ys: number[] | null, width: number, color: number, lift: number): THREE.Mesh {
  const n = pts.length;
  const pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const nx = -dz * width / 2, nz = dx * width / 2;
    const y = (ys ? ys[i] : hAt(p[0], p[1])) * exag + lift;
    pos.push(p[0] + nx, y, p[1] + nz, p[0] - nx, y, p[1] - nz);
  }
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return new THREE.Mesh(g, m);
}

function label(text: string, x: number, y: number, z: number, color = '#ffffff', scale = 1): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d')!;
  g.font = '600 40px Outfit, sans-serif';
  const tw = g.measureText(text).width;
  if (tw > 470) g.font = `600 ${Math.floor(40 * 470 / tw)}px Outfit, sans-serif`;   // a long name shrinks to fit instead of running off the label
  g.fillStyle = 'rgba(26,0,38,0.78)';
  const w = Math.min(500, g.measureText(text).width + 24);
  g.fillRect(256 - w / 2, 18, w, 60);
  g.fillStyle = color;
  g.textAlign = 'center';
  g.fillText(text, 256, 62);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  s.position.set(x, y, z);
  s.scale.set(0.30 * scale, 0.056 * scale, 1);
  s.renderOrder = 10;
  return s;
}

const COLORS: Record<string, number> = { city: 0xffaa28, rally: 0x3ce696, road_course: 0x3ce6e6 };

function buildOverlays(): void {
  circuitGroup.clear();
  labelGroup.clear();
  for (const [id, c] of Object.entries(meta.circuits)) {
    const width = c.kind === 'rally' ? 18 : 28; // drawn wider than real so it reads from the overview
    const r = ribbon(c.xz, c.y ?? null, width, COLORS[c.kind] ?? 0xffffff, 0.35);
    r.name = id;
    circuitGroup.add(r);
    const mid = c.xz[Math.floor(c.xz.length / 2)];
    labelGroup.add(label(c.name, mid[0], hAt(mid[0], mid[1]) * exag + 500, mid[1], '#' + (COLORS[c.kind] ?? 0xffffff).toString(16).padStart(6, '0')));
    if (c.tunnel && c.y) {
      for (const k of [c.tunnel.from, c.tunnel.to]) {
        const p = c.xz[k], y = c.y[k] * exag;
        const portal = new THREE.Mesh(new THREE.BoxGeometry(30, 12, 8), new THREE.MeshBasicMaterial({ color: 0x151515 }));
        portal.position.set(p[0], y + 6, p[1]);
        circuitGroup.add(portal);
      }
      const a = c.xz[c.tunnel.from], b = c.xz[c.tunnel.to];
      const seg = c.xz.slice(c.tunnel.from, c.tunnel.to + 1);
      const ys = (c.y as number[]).slice(c.tunnel.from, c.tunnel.to + 1);
      const tn = ribbon(seg, ys, width + 4, 0xff4040, 0.5);
      (tn.material as THREE.MeshBasicMaterial).depthTest = true;
      circuitGroup.add(tn);
      labelGroup.add(label('TUNNEL', (a[0] + b[0]) / 2, ys[ys.length >> 1] * exag + 140, (a[1] + b[1]) / 2, '#ff8080', 0.7));
    }
  }
  const road = (p: PolyXZ, color: number, w: number) => circuitGroup.add(ribbon(p.xz, null, w, color, 0.3));
  // the coastal highway and the freeway are real asphalt in the world now (countryScenes); no flat grey review ribbons for them
  road(meta.river, 0x2f86c4, 0.01);
  for (const p of meta.places) labelGroup.add(label(p.name, p.xz[0], hAt(p.xz[0], p.xz[1]) * exag + 260, p.xz[1], '#ffe9a0', 0.8));
  // the north lands (tools/grow_north.py), the Chora Fest sites (region/festival.json) and the scenic roads, so the map reads as the festival's world
  for (const [name, x, z] of NORTH_PLACES) labelGroup.add(label(name, x, hAt(x, z) * exag + 300, z, '#ffe9a0', 0.8));
  for (const st of festivalData?.sites ?? []) labelGroup.add(label('CHORA FEST · ' + st.name.toUpperCase(), st.x, hAt(st.x, st.z) * exag + 380, st.z, '#ff6fb1', st.kind === 'main' ? 0.85 : 0.65));
  for (const r of scenicData) { const m = r.xz[r.xz.length >> 1]; labelGroup.add(label(r.name, m[0], r.y[r.xz.length >> 1] * exag + 180, m[1], '#d6e4ea', 0.5)); }
}
/** names for the north lands on the map (positions from region/north_lands.json) */
const NORTH_PLACES: [string, number, number][] = [
  ['Wine Country', 3200, -6000], ['Tulip Flats', -300, -5900], ['Finger Lake', 1450, -6900], ['The Giant Forest', -5000, -8300], ['The Escarpment', 2600, -9250],
  ['Superior Range', -3300, -12500], ['Glacier', -4400, -12100], ['Fjord Coast', -6700, -11400], ['Dry Canyons', 1000, -11300], ['North Shore', -2500, -14100],
  ...LUMINA_PLACES,                                                                                // the grown south (tools/grow_south.py): Lumina and its bay
];

// ---------- harbor ----------
interface HarborPlan {
  heading: number;
  quays: { pts: number[][] }[];
  terminals: { name: string; c: number[]; w: number; d: number }[];
  sheds: { c: number[]; w: number; d: number }[];
  tanks: number[][];
  berths: { type: string; c: number[]; len: number; beam: number }[];
  cranes: { c: number[]; dir: number }[];
  rail: number[][][];
}
const harborGroup = new THREE.Group();
harborGroup.name = 'harbor-group';
scene.add(harborGroup);
let harbor: HarborPlan | null = null;

const stdMatPool = new Map<string, THREE.MeshStandardMaterial>();
function stdMat(color: number, rough = 0.85, metal = 0): THREE.MeshStandardMaterial {
  const key = `${color}|${rough.toFixed(2)}|${metal.toFixed(2)}`;
  let m = stdMatPool.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    stdMatPool.set(key, m);
  }
  return m;
}
function box(w: number, h: number, d: number, color: number, x: number, y: number, z: number, parent: THREE.Object3D, metal = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stdMat(color, metal > 0.35 ? 0.42 : 0.72, metal));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function buildHarbor(): void {
  if (!harbor) return;
  harborGroup.clear();
  // everything on the quays and in the yards is a piece from the asset library (src/library/industrial.ts, src/library/port.ts); the plan only places them.
  // The library builds along local z (bow, cab, boom forward); the plan's x runs along the quay (ex), so a piece turned phi + Q faces along the quay
  const h = harbor, ex = [Math.cos(h.heading), Math.sin(h.heading)], ey = [-ex[1], ex[0]], phi = -h.heading, Q = Math.PI / 2;
  const gy = (x: number, z: number): number => Math.max(hAt(x, z), 1.6) * exag;
  // the new circuits run through the old harbour plan (the Ironworks across its container port): nothing of it stands on a course, and nothing solid
  // to a car (a crane's legs, a tank) is left across the track while the AI, which follows the line, drives through it
  const offC = (x: number, z: number, r: number): boolean => !onCourse(x, z, r, [IND, HARB, CIV]) && !(FOOT_KEEP && onRoadFoot(x, z, r, true));
  const land = (x: number, z: number): boolean => hAt(x, z) >= 1.3 && offC(x, z, 2);
  const at = (cx: number, cz: number, lx: number, lz: number): [number, number] => [cx + ex[0] * lx + ey[0] * lz, cz + ex[1] * lx + ey[1] * lz];
  const put = (g: THREE.Group, x: number, y: number, z: number, rot = 0): THREE.Group => { g.position.set(x, y, z); g.rotation.y = rot; harborGroup.add(g); return g; };
  let seed = 1;
  // quay walls and coping; library mooring bollards and high-mast floodlights along them
  const wallPos: number[] = [], wallIdx: number[] = [];
  const bol: number[][] = [], poles: number[][] = [];
  for (const q of h.quays) {
    const base = wallPos.length / 3;
    q.pts.forEach((p, i) => {
      const top = Math.max(hAt(p[0], p[1]), 1.6) * exag + 0.5;
      wallPos.push(p[0], -5, p[1], p[0], top, p[1]);
      if (i % 5 === 2) bol.push([p[0], top, p[1]]);
      if (i % 12 === 6) poles.push([p[0], top, p[1]]);
    });
    for (let i = 0; i < q.pts.length - 1; i++) {
      const a = base + i * 2;
      wallIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    harborGroup.add(ribbon(q.pts, q.pts.map((p) => Math.max(hAt(p[0], p[1]), 1.6) + 0.45), 2.6, 0x77797c, 0.06));
  }
  if (wallPos.length) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
    wg.setIndex(wallIdx);
    wg.computeVertexNormals();
    harborGroup.add(new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: 0x8e9093, roughness: 0.95, side: THREE.DoubleSide })));
  }
  for (const b of bol) { if (!offC(b[0], b[2], 1)) continue; put(mooringBollard(), b[0], b[1], b[2], phi); worldPhys.addBreakable(b[0], b[1], b[2], 'bollard', 0.65); }
  for (const b of poles) if (offC(b[0], b[2], 1.5)) put(floodMast(24), b[0], b[1], b[2]);

  // container yards: library container blocks (10 bays by 6 rows) on a grid square to the quay with lanes between, kept on land; a rubber-tyred gantry
  // over some blocks, a reach stacker at the end of others, a straddle carrier in the lanes
  const BW = 10 * 12.6 + 12.6, BD = 6 * 2.7 + 3.2;
  for (const t of h.terminals) {
    const nx = Math.floor((t.w - 8) / BW), nz = Math.floor((t.d - 8) / BD);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const lx = (i - (nx - 1) / 2) * BW, lz = (j - (nz - 1) / 2) * BD;
      const [x, z] = at(t.c[0], t.c[1], lx, lz);
      if (![[-64, -9], [64, -9], [-64, 9], [64, 9], [0, 0]].every(([dx, dz]) => { const [px, pz] = at(t.c[0], t.c[1], lx + dx, lz + dz); return land(px, pz); })) continue;
      const y = gy(x, z), k = seed++;
      put(containerBlock(k, 10, 6, 4), x, y, z, phi);
      if (k % 4 === 1) { const [rx, rz] = at(t.c[0], t.c[1], lx + ((k * 37) % 80) - 40, lz); if (offC(rx, rz, 14)) put(rtgCrane(k, 21.6), rx, y, rz, phi + Q); }
      if (k % 4 === 3) { const [sx, sz] = at(t.c[0], t.c[1], lx + 72, lz); if (land(sx, sz)) put(reachStacker(k), sx, gy(sx, sz), sz, phi - Q); }
      if (k % 6 === 2) { const [sx, sz] = at(t.c[0], t.c[1], lx - 72, lz); if (land(sx, sz)) put(straddleCarrier(k), sx, gy(sx, sz), sz, phi + Q); }
    }
  }

  // transit sheds (library bulk warehouses, long ones end-on to the quay) and warehouses (library logistics centres)
  for (const s of h.sheds) {
    const x = s.c[0], z = s.c[1], y = gy(x, z), long = Math.max(s.w, s.d), short = Math.min(s.w, s.d);
    if (!offC(x, z, Math.hypot(long, short) / 2)) continue;
    if (long / short >= 2.5) put(bulkWarehouse(seed++, short, long, 11), x, y, z, s.w >= s.d ? phi + Q : phi);
    else put(logisticsCentre(seed++, long, short, 12), x, y, z, s.w >= s.d ? phi : phi + Q);
  }
  // tank farm: library domed storage tanks in their bunds
  for (const t of h.tanks) { if (!offC(t[0], t[1], 10)) continue; put(storageTank(seed++, 9, 16, true), t[0], gy(t[0], t[1]), t[1]); worldPhys.addSolidCylinder(t[0], t[1], 9.2, 'pillar'); }
  // ship-to-shore cranes, each with a terminal tractor and a loaded chassis under it
  for (const c of h.cranes) {
    if (!offC(c.c[0], c.c[1], 16)) continue;
    const g = put(quayCrane(seed++), c.c[0], gy(c.c[0], c.c[1]), c.c[1], phi + (c.dir < 0 ? Math.PI : 0));
    if (seed % 2) { const tr = yardTractor(seed); tr.position.set(0, 0, -3); tr.rotation.y = Q; g.add(tr); }
    worldPhys.addSolidBox(c.c[0], c.c[1], 8.5, 14, g.rotation.y, 'pillar');
  }
  // ships at the berths (library cargo ships), each with a tug standing off the bow
  for (const b of h.berths) {
    put(cargoShip(seed++, b.len, b.beam, b.type === 'bulk' ? 'bulk' : 'container'), b.c[0], 0, b.c[1], phi + Q);
    put(tugboat(seed++), b.c[0] + ex[0] * (b.len * 0.42), 0, b.c[1] + ex[1] * (b.len * 0.42) + 28, phi + 0.25 + Q);
  }
  // more ships moored along the deepwater approach
  const extraBerths: [number, number, 'container' | 'bulk', number, number, number][] = [
    [5840, -1620, 'container', 210, 32, phi],
    [5480, -1040, 'bulk', 185, 28, phi + 0.12],
    [6020, -1480, 'container', 195, 30, phi],
  ];
  for (const [sx, sz, stype, slen, sbeam, srot] of extraBerths) if (hAt(sx, sz) < -0.5) put(cargoShip(seed++, slen, sbeam, stype), sx, 0, sz, srot + Q);
  harborGroup.add(harborDetail(h, (x, z) => Math.max(hAt(x, z), 1.6) * exag));
  // rail spurs: library ballasted track in 40 m lengths following the ground, a rake of wagons on every other spur
  h.rail.forEach((r, ri) => {
    const a = r[0], b = r[r.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1) return;
    const n = Math.max(1, Math.round(L / 40)), seg = L / n, yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
    for (let i = 0; i < n; i++) {
      const x0 = a[0] + (b[0] - a[0]) * i / n, z0 = a[1] + (b[1] - a[1]) * i / n, x1 = a[0] + (b[0] - a[0]) * (i + 1) / n, z1 = a[1] + (b[1] - a[1]) * (i + 1) / n;
      const y0 = gy(x0, z0), y1 = gy(x1, z1), tr = railTrack(seg);
      tr.position.set((x0 + x1) / 2, (y0 + y1) / 2 - 0.05, (z0 + z1) / 2); tr.rotation.set(-Math.asin(Math.max(-1, Math.min(1, (y1 - y0) / seg))), yaw, 0, 'YXZ');
      harborGroup.add(tr);
    }
    if (ri % 2 === 0) for (let w = 0; w < 8; w++) {
      const d = 30 + w * 16.6; if (d > L - 10) break;
      const x = a[0] + (b[0] - a[0]) * d / L, z = a[1] + (b[1] - a[1]) * d / L;
      put(wagon((['hopper', 'tanker', 'boxcar', 'flatcar'] as const)[(ri + w) % 4], seed++), x, gy(x, z) + 0.45, z, yaw);
    }
  });
  fuseInstances(harborGroup, 600);
  mergeByMaterial(harborGroup, 600);
  apexLighting.registerHarborLights(h, hAt);
  scheduleCullerReindex();
}

async function loadHarbor(): Promise<void> {
  const res = await fetch(BASE + 'harbor.json');
  if (!res.ok) return;
  harbor = (await res.json()) as HarborPlan;
  // the civic riverfront takes the east bank from the harbour circuit down to downtown (docs/apex-elohim/east-bank-masterplan.md): the old harbour's
  // terminals, sheds, tanks, berths, cranes, rail spurs and quays in that stretch are left out (its frontage on downtown, south of z 800, stays as it was)
  {
    const civic = (z: number): boolean => z > -2450 && z < 800;
    const h = harbor as unknown as Record<string, unknown[]>;
    const cz = (it: unknown): number => { const o = it as { c?: number[]; pts?: number[][] }; if (Array.isArray(it) && typeof it[1] === 'number') return it[1] as number; if (Array.isArray(it) && Array.isArray(it[0])) return ((it[0] as number[])[1] + (it[it.length - 1] as number[])[1]) / 2; if (o.c) return o.c[1]; if (o.pts) return o.pts.reduce((a, q) => a + q[1], 0) / o.pts.length; return 1e9; };
    for (const k of ['terminals', 'sheds', 'tanks', 'berths', 'cranes', 'rail', 'quays']) if (Array.isArray(h[k])) h[k] = h[k].filter((it) => !civic(cz(it)));
  }
  buildHarbor();
}

// ---------- city streets ----------
interface StreetRun { c: string; n: string; p: number[][] }
const streetGroup = new THREE.Group();
streetGroup.name = 'streets';
scene.add(streetGroup);
interface Acc { pos: number[]; idx: number[]; uv?: number[] }
function addRibbon(acc: Acc, pts: number[][], width: number, lift: number): void {
  const n = pts.length;
  if (n < 2) return;
  const base = acc.pos.length / 3;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const nx = -dz * width / 2, nz = dx * width / 2;
    const y = meshH(p[0], p[1]) + lift;                       // on the drawn terrain mesh, not the bilinear height
    acc.pos.push(p[0] + nx, y, p[1] + nz, p[0] - nx, y, p[1] - nz);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2;
    acc.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
}
function offsetPts(pts: number[][], d: number): number[][] {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    return [p[0] - dz * d, p[1] + dx * d];
  });
}
function addRibbonUV(acc: Acc, pts: number[][], width: number, lift: number, tile: number): void {
  const n = pts.length;
  if (n < 2) return;
  if (!acc.uv) acc.uv = [];
  const base = acc.pos.length / 3;
  let dist = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const nx = -dz * width / 2, nz = dx * width / 2;
    const lx = p[0] + nx, lz = p[1] + nz, rx = p[0] - nx, rz = p[1] - nz;
    // Sample BOTH bilinear height and the actual drawn stride-2 terrain mesh across center, left & right
    // so neither side-slopes nor terrain triangle ridges can ever poke up or peel through the pavement.
    const sC = Math.max(hAt(p[0], p[1]) * exag, meshH(p[0], p[1]));
    const sL = Math.max(hAt(lx, lz) * exag, meshH(lx, lz));
    const sR = Math.max(hAt(rx, rz) * exag, meshH(rx, rz));
    const yL = Math.max(sL, sC) + lift;
    const yR = Math.max(sR, sC) + lift;
    acc.pos.push(lx, yL, lz, rx, yR, rz);
    acc.uv.push(0, dist / tile, 1, dist / tile);
    if (i < n - 1) dist += Math.hypot(pts[i + 1][0] - p[0], pts[i + 1][1] - p[1]);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2;
    acc.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
}
function accMeshTex(acc: Acc, map: THREE.Texture, rough: number, po: number): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv ?? [], 2));
  g.setIndex(acc.idx);
  g.computeVertexNormals();
  const mm = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, roughness: rough, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: po, polygonOffsetUnits: po * 2 }));
  mm.receiveShadow = true;
  return mm;
}
function accMesh(acc: Acc, color: number, po: number, basic = false): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setIndex(acc.idx);
  g.computeVertexNormals();
  const m = basic
    ? new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: po, polygonOffsetUnits: po })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: po, polygonOffsetUnits: po });
  return new THREE.Mesh(g, m);
}
let streetRuns: StreetRun[] = [];
async function buildStreets(): Promise<void> {
  if (!streetRuns.length) {
    const data = await regionJson<StreetRun[]>(BASE + 'city_streets.json');
    if (!data) return;
    streetRuns = data;
  }
  streetGroup.clear();
  const aS: Acc = { pos: [], idx: [], uv: [] }, aH: Acc = { pos: [], idx: [], uv: [] }, walk: Acc = { pos: [], idx: [], uv: [] };
  const W: Record<string, number> = { freeway: 22, ramp: 9, arterial: 16, street: 10 };
  // the carriageways and sidewalks are painted by the terrain shader from the baked street mask (city_mask.png); the curbs are real geometry on top of that
  void aS; void aH; void walk; void W;
  buildCurbs().catch((e) => console.warn('curbs failed', e));
  buildStreetMarks();
  buildTownExtras();
  rebuildMapRoads();
}
// Once the street runs are in: curbs and sidewalks along the town streets (src/townStreets.ts; downtown keeps the ones painted from the street mask), and parked cars
// at the city curbs and in the driveways (src/parkedCars.ts). Built once.
function buildTownExtras(): void {
  if (!countryScenes) return;
  if (!townWalks) {
    const CW: Record<string, number> = { street: 4.25, arterial: 7, freeway: 6.25, ramp: 2.75 };
    townWalks = buildTownSidewalks(countryScenes, { ground: (x, z) => meshH(x, z), painted: (x, z) => paintedRoad(x, z, 0, true), water: (x, z) => hAt(x, z) < 2.5, extra: streetRuns.map((r) => ({ line: r.p.map(([x, z]) => ({ x, z })), half: CW[r.c] ?? 4.25 })) });
    furnitureGroup.add(townWalks.group);
  }
  if (!parked) {
    const dense = simPlan?.tall?.length ? denseArea(simPlan.tall) : () => false;
    parked = buildParkedCars({
      streets: streetRuns, drives: countryNet?.roads ?? [], ground: (x, z) => meshH(x, z), downtown: dense, mouths: countryScenes.driveMouths,
      // never on the new street circuits' courses (they run along town streets, and a parked car is solid): downtown's are as they were
      skip: (x, z) => roadDist(x, z) < 9 || hAt(x, z) < 2.5 || insideBuilding(x, z, 0.8) || !!(simLayer?.junctions.near(x, z, 3)) || onCourse(x, z, 1, [IND, HARB, CIV]),
      onLoaded: () => scheduleCullerReindex(),
    });
    furnitureGroup.add(parked.group);
    for (const pc of parked.cars) worldPhys.addSolidBox(pc.x, pc.z, 0.96, 2.25, pc.yaw, 'car');
  }
  if (!refDress) {
    refDress = buildReferenceDressing({
      ground: (x, z) => meshH(x, z), water: (x, z) => hAt(x, z) < 2.5, building: (x, z, m) => insideBuilding(x, z, m), roadDist: (x, z) => roadDist(x, z),
      paved: countryScenes.pavedRuns, shore: shoreHw, industrial: meta.circuits[IND]?.xz.map((q) => ({ x: q[0], z: q[1] })), mouths: countryScenes.driveMouths,
      course: (x, z, extra) => onCourse(x, z, extra ?? 0),
      streets: streetRuns.map((r) => ({ line: r.p.map(([x, z]) => ({ x, z })), half: ({ street: 4.25, arterial: 7, freeway: 6.25, ramp: 2.75 } as Record<string, number>)[r.c] ?? 4.25 })),
    });
    furnitureGroup.add(refDress.group);
    mergeStaticScenery(refDress.group, 500);
    scheduleCullerReindex();
    console.log('reference dressing', JSON.stringify(refDress.counts));
  }
}
// Lane markings for the streets off the race circuit: the carriageways are painted from the street mask (which has no lines), so the centre lines go on as pieces laid
// along each street, ended wherever another street crosses (so there is nothing at an intersection to overlap or flicker) and left off the circuit, which has its own.
function buildStreetMarks(): void {
  const ROAD: Record<string, number> = { street: 8.5, arterial: 14, freeway: 12.5, ramp: 5.5 };     // the same real-world widths as tools/build_city_mask.py (a freeway line is one carriageway)
  const CELLS = 40, grid = new Map<number, { x0: number; z0: number; x1: number; z1: number; run: number; half: number }[]>();
  streetRuns.forEach((r, ri) => {
    const half = (ROAD[r.c] ?? 9) / 2;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1];
      const seg = { x0: a[0], z0: a[1], x1: b[0], z1: b[1], run: ri, half };
      const gx0 = Math.floor((Math.min(a[0], b[0]) - half - 4) / CELLS), gx1 = Math.floor((Math.max(a[0], b[0]) + half + 4) / CELLS), gz0 = Math.floor((Math.min(a[1], b[1]) - half - 4) / CELLS), gz1 = Math.floor((Math.max(a[1], b[1]) + half + 4) / CELLS);
      for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) { const k = gx * 8192 + gz; let l = grid.get(k); if (!l) { l = []; grid.set(k, l); } l.push(seg); }
    }
  });
  const crossing = (x: number, z: number, run: number): boolean => {
    const l = grid.get(Math.floor(x / CELLS) * 8192 + Math.floor(z / CELLS)); if (!l) return false;
    for (const s of l) {
      if (s.run === run) continue;
      const dx = s.x1 - s.x0, dz = s.z1 - s.z0, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.x0) * dx + (z - s.z0) * dz) / L2));
      if (Math.hypot(x - (s.x0 + dx * t), z - (s.z0 + dz * t)) < s.half + 4.0) return true;     // the crossing street's half width + the crosswalk: the line ends at the junction
    }
    return false;
  };
  // A two-way city street carries a solid double yellow centre line (MUTCD 3B.01) that runs unbroken along the block and round its bends and stops at the
  // junction (about where the stop line and crosswalk are: the crossing street's half width + 4 m), never through the box. It used to be a broken pair (5 m
  // dashes every 12 m) on the arterials and a white dash on the streets. The arterials' lanes are split by broken white lines (3 m dash, 9 m gap).
  // Each line is laid in pieces that fit each polyline segment exactly and follow its grade, so it bends with the street instead of overshooting the bend.
  const white: THREE.Matrix4[] = [], yellow: THREE.Matrix4[] = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qp = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), ax = new THREE.Vector3(1, 0, 0), pv = new THREE.Vector3(), sv = new THREE.Vector3();
  const stopAt = (x: number, z: number, ri: number): boolean => roadDist(x, z) < 8 || crossing(x, z, ri) || hAt(x, z) < 1.2 || trenchHole(x, z);
  /** a piece of line from (x0,z0) to (x1,z1) offset `o` to the left, `w` wide (the plane is 0.16 m) */
  const piece = (list: THREE.Matrix4[], x0: number, z0: number, x1: number, z1: number, o: number, w: number): void => {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 0.05) return;
    const ux = dx / L, uz = dz / L, ax0 = x0 - uz * o, az0 = z0 + ux * o, ax1 = x1 - uz * o, az1 = z1 + ux * o;
    const y0 = meshH(ax0, az0), y1 = meshH(ax1, az1), ym = meshH((ax0 + ax1) / 2, (az0 + az1) / 2);
    const y = Math.max((y0 + y1) / 2, ym) + 0.05;                                   // never under the drawn ground at its middle
    q.setFromAxisAngle(up, Math.atan2(ux, uz)).multiply(qp.setFromAxisAngle(ax, -Math.atan2(y1 - y0, L)));
    m4.compose(pv.set((ax0 + ax1) / 2, y, (az0 + az1) / 2), q, sv.set(w / 0.16, 1, Math.hypot(L, y1 - y0) / 3.2));
    list.push(m4.clone());
  };
  streetRuns.forEach((r, ri) => {
    if (r.c !== 'street' && r.c !== 'arterial') return;
    let travelled = 0, nextDash = 4.5;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 0.5) continue;
      const ux = dx / L, uz = dz / L;
      // the double yellow: whole pieces of about 6 m that tile the segment (the street polylines bend every few metres on a curve, so a piece never cuts a bend)
      const k = Math.max(1, Math.round(L / 6)), step = L / k;
      for (let j = 0; j < k; j++) {
        const s0 = j * step, s1 = s0 + step, x0 = a[0] + ux * s0, z0 = a[1] + uz * s0, x1 = a[0] + ux * s1, z1 = a[1] + uz * s1;
        if (stopAt(x0, z0, ri) || stopAt(x1, z1, ri) || stopAt((x0 + x1) / 2, (z0 + z1) / 2, ri)) continue;
        for (const o of [-0.12, 0.12]) piece(yellow, x0, z0, x1, z1, o, 0.11);
      }
      // the arterials' lane lines, 3.5 m either side of the centre
      if (r.c === 'arterial') {
        while (nextDash + 3 <= travelled + L) {
          const s0 = nextDash - travelled, x0 = a[0] + ux * s0, z0 = a[1] + uz * s0, x1 = x0 + ux * 3, z1 = z0 + uz * 3;
          nextDash += 12;
          if (stopAt(x0, z0, ri) || stopAt(x1, z1, ri)) continue;
          for (const o of [-3.5, 3.5]) piece(white, x0, z0, x1, z1, o, 0.12);
        }
        if (nextDash < travelled + L) nextDash = travelled + L + 1;                  // a dash never bends round a vertex: the next one starts on the next segment
      }
      travelled += L;
    }
  });
  const geo = new THREE.PlaneGeometry(0.16, 3.2); geo.rotateX(-Math.PI / 2);
  for (const [list, color] of [[white, 0xe6e6df], [yellow, 0xe0b73a]] as [THREE.Matrix4[], number][]) {
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.receiveShadow = true; im.frustumCulled = false;
    streetGroup.add(im);
  }
  console.log('street marks', white.length, yellow.length);
}
// Curb stones and a raised sidewalk along every street edge that has one (lines traced from the mask by tools/build_curbs.py): a 17 cm vertical stone face, a rounded
// top, and the sidewalk slab 17 cm above the carriageway, so the street no longer melts into the pavement. Not along the race circuit, whose barriers and racing
// surface own those edges.
async function buildCurbs(): Promise<void> {
  const res = await fetch(BASE + 'city_curbs.json');
  if (!res.ok) return;
  const lines = (await res.json()) as number[][];
  const H = 0.17, TOP = 0.24, SLAB = 3.7;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const tint = (c: number): number[] => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
  const cFace = tint(0xb4b2ab), cTop = tint(0xc6c4bd), cSlab = tint(0xd2d0c9);
  const quad = (a: number[], b: number[], c: number[], d: number[], color: number[]): void => {
    const base = pos.length / 3;
    for (const p of [a, b, c, d]) { pos.push(p[0], p[1], p[2]); uv.push(p[0] / 1.7, p[2] / 1.7); col.push(color[0], color[1], color[2]); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  for (const ln of lines) {
    for (let i = 0; i + 7 < ln.length; i += 4) {
      const px = ln[i], pz = ln[i + 1], qx = ln[i + 4], qz = ln[i + 5], nx = ln[i + 6], nz = ln[i + 7];
      if (Math.hypot(qx - px, qz - pz) > 40) continue;
      const mx = (px + qx) / 2, mz = (pz + qz) / 2;
      // The curb file predates runtime street repairs. Match the same edited
      // pixels used by the road shader and the physics surface lookup.
      if (roadMask && retiredPavement.size) {
        const col = Math.floor((mx-maskVec.x)*roadMask.w/maskVec.z);
        const row = Math.floor((mz-maskVec.y)*roadMask.h/maskVec.w);
        if (col>=0 && col<roadMask.w && retiredPavement.has(4*(row*roadMask.w+col))) continue;
      }
      let shift = 0;
      const dRoad = roadDist(mx, mz);
      if (dRoad < 7.8) {
        // along the race circuit the racing surface and the barriers cover the street's own edge: start the curb behind the barriers instead, and skip the cross streets
        let best = 1e18, bi = -1;
        for (let k = 0; k < cityPath.length; k++) { const d2 = (cityPath[k].x - mx) ** 2 + (cityPath[k].z - mz) ** 2; if (d2 < best) { best = d2; bi = k; } }
        if (bi < 0) continue;
        const a = cityPath[bi], b = cityPath[(bi + 1) % cityPath.length];
        const tl = Math.hypot(b.x - a.x, b.z - a.z) || 1, sl = Math.hypot(qx - px, qz - pz) || 1;
        const par = Math.abs(((b.x - a.x) * (qx - px) + (b.z - a.z) * (qz - pz)) / (tl * sl));
        if (par < 0.85) continue;
        shift = Math.max(0, 7.8 - Math.sqrt(best));
      }
      const sx = nx * shift, sz = nz * shift;
      const segLen = Math.hypot(qx - px, qz - pz);
      if (segLen < 0.2 || hAt(px + sx, pz + sz) < 1.2 || hAt(qx + sx, qz + sz) < 1.2 || trenchHole(mx + sx, mz + sz)) continue;
      const y0p = meshH(px + sx, pz + sz) + 0.01, y0q = meshH(qx + sx, qz + sz) + 0.01;
      // Civil-engineering guard: skip impossible vertical/cliff curb shards and drape outer sidewalk slab cleanly to terrain
      if (Math.abs(y0q - y0p) / segLen > 0.24) continue;
      const exP = px + sx + nx * SLAB, ezP = pz + sz + nz * SLAB;
      const exQ = qx + sx + nx * SLAB, ezQ = qz + sz + nz * SLAB;
      const ySlabP = Math.max(y0p + H - 0.22, Math.min(y0p + H + 0.22, meshH(exP, ezP) + 0.06));
      const ySlabQ = Math.max(y0q + H - 0.22, Math.min(y0q + H + 0.22, meshH(exQ, ezQ) + 0.06));
      const A0 = [px + sx, y0p, pz + sz], B0 = [qx + sx, y0q, qz + sz], A1 = [px + sx, y0p + H, pz + sz], B1 = [qx + sx, y0q + H, qz + sz];
      const C1 = [px + sx + nx * TOP, y0p + H, pz + sz + nz * TOP], D1 = [qx + sx + nx * TOP, y0q + H, qz + sz + nz * TOP];
      const E1 = [exP, ySlabP, ezP], F1 = [exQ, ySlabQ, ezQ];
      quad(A0, B0, B1, A1, cFace);
      quad(A1, B1, D1, C1, cTop);
      quad(C1, D1, F1, E1, cSlab);
    }
  }
  if (!pos.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const curbMap = loadPbr1K('ground_curb_granite.png', true, 0x8e8d88, 512);
  const curbNorm = loadPbr1K('ground_curb_granite_normal.png', false, 0x8080ff, 512);
  const curbRough = loadPbr1K('ground_curb_granite_roughness.png', false, 0xd0d0d0, 512);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: curbMap, normalMap: curbNorm, normalScale: new THREE.Vector2(1.1, 1.1), roughnessMap: curbRough, vertexColors: true, roughness: 0.88, metalness: 0.02, side: THREE.DoubleSide }));
  m.receiveShadow = true; m.castShadow = false; m.frustumCulled = false;
  streetGroup.add(m);
  console.log('curbs', lines.length, 'lines', pos.length / 12, 'quads');
}

// ---------- tree sprites (cross cards) ----------
interface SpriteDef { file: string; w: number; h: number; tex: THREE.Texture; kind: string }
interface SpriteSet { urban: SpriteDef[]; autumn: SpriteDef[]; conifer: SpriteDef[]; broad: SpriteDef[] }
let spriteSet: Promise<SpriteSet> | null = null;
const crossGeo = (() => {
  const g = new THREE.BufferGeometry();
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let k = 0; k < 2; k++) {
    const a = k * Math.PI / 2, c = Math.cos(a), sn = Math.sin(a), base = pos.length / 3;
    for (const [x, y, u, v] of [[-0.5, 0, 0, 0], [0.5, 0, 1, 0], [0.5, 1, 1, 1], [-0.5, 1, 0, 1]]) { pos.push(x * c, y, x * sn); uv.push(u, v); nor.push(0, 1, 0); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
})();
function loadSprites(): Promise<SpriteSet> {
  if (spriteSet) return spriteSet;
  spriteSet = (async () => {
    const man = (await (await fetch('/games/apex/sprites/manifest.json')).json()) as { file: string; w: number; h: number; cat: string }[];
    const load = (e: { file: string; w: number; h: number; cat: string }): Promise<SpriteDef> => new Promise((res) => {
      new THREE.TextureLoader().load('/games/apex/sprites/' + e.file, (t) => {
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true;
        res({ file: e.file, w: e.w, h: e.h, tex: t, kind: e.cat });
      }, undefined, () => {
        const dt = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
        dt.needsUpdate = true;
        res({ file: e.file, w: e.w, h: e.h, tex: dt, kind: e.cat });
      });
    });
    const want = (names: string[]): Promise<SpriteDef[]> => Promise.all(man.filter((e) => names.includes(e.file)).map(load));
    const [urban, autumn, conifer, broad] = await Promise.all([
      want(['urban_1_00.png', 'urban_1_01.png', 'urban_1_02.png', 'urban_1_03.png', 'urban_1_04.png']),
      want(['trees_0_00.png', 'trees_0_01.png', 'trees_0_02.png']),
      want(['conifer_00.png', 'conifer_01.png', 'conifer_04.png', 'conifer_05.png', 'conifer_06.png', 'conifer_07.png']),
      want(['urban_1_00.png', 'urban_1_01.png', 'urban_1_02.png', 'urban_1_01.png', 'trees_0_00.png']),
    ]);
    return { urban, autumn, conifer, broad };
  })();
  return spriteSet;
}
const spriteMats = new Map<string, THREE.MeshStandardMaterial>();
function patchTreeCard(mat: THREE.MeshStandardMaterial, lod: boolean): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vCardH;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCardH = clamp(uv.y, 0.0, 1.0);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCardH;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Counter dark matte edge bleed + match distant sprite foliage hue & depth to close 3D EzTreeField conifers
        if (diffuseColor.a < 0.96) diffuseColor.rgb = min(vec3(1.0), diffuseColor.rgb / max(diffuseColor.a, 0.78));
        float fLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(vec3(fLum), diffuseColor.rgb, 1.48) * vec3(0.46, 0.62, 0.40) * mix(0.68, 1.04, vCardH);`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        // Never let DoubleSide flip tree canopy normal into the ground; bias smoothly toward sky for soft volumetric canopy lighting
        vec3 upView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        if (dot(normal, upView) < 0.0) normal = -normal;
        normal = normalize(mix(normal, upView, 0.72));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Sunlit backlit leaf subsurface scattering (SSS) for photographic forest glow
        #if NUM_DIR_LIGHTS > 0
        {
          float back = pow(clamp(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.0, 1.0), 3.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * back * (0.35 + 0.65 * vCardH) * 0.42;
        }
        #endif`);
  };
  mat.customProgramCacheKey = () => (lod ? 'treecard-lod-v3' : 'treecard-v3');
}
function addTreeCards(parent: THREE.Object3D, list: { x: number; z: number; def: SpriteDef; h: number }[], lod = false): void {
  const by = new Map<SpriteDef, typeof list>();
  for (const t of list) { if (!by.has(t.def)) by.set(t.def, []); by.get(t.def)!.push(t); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
  const CELL_SZ = (USE_WEBGPU && perfTier !== 'high') ? 2600 : 1800;
  by.forEach((arr, def) => {
    const mkey = def.file + (lod ? ':lod' : '');
    let mat = spriteMats.get(mkey);
    if (!mat) {
      if (USE_WEBGPU && tslRegionCtx) {
        mat = createApexTreeCardLodTslMaterial(def.tex, tslRegionCtx.foliage, tslRegionCtx.gi) as unknown as THREE.MeshStandardMaterial;
      } else {
        // Higher alphaTest (0.76) cuts out the dark semi-transparent matte halo baked into sprite PNG edges
        mat = new THREE.MeshStandardMaterial({ map: def.tex, alphaTest: 0.76, side: THREE.DoubleSide, roughness: 0.94, metalness: 0 });
        if (lod) cardLod(mat);
        patchTreeCard(mat, lod);
      }
      spriteMats.set(mkey, mat);
    }
    // Partition massive regional tree-card arrays into frustum- and distance-cullable 520 m cells so off-screen / 8 km-away trees are skipped
    const buckets = new Map<string, typeof list>();
    for (const t of arr) {
      const k = Math.floor(t.x / CELL_SZ) + ',' + Math.floor(t.z / CELL_SZ);
      let b = buckets.get(k);
      if (!b) buckets.set(k, b = []);
      b.push(t);
    }
    for (const sub of buckets.values()) {
      const im = new THREE.InstancedMesh(crossGeo, mat, sub.length);
      sub.forEach((t, i) => {
        const hh = t.h, ww = hh * def.w / def.h;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ((t.x * 7.3 + t.z * 3.1) % 6.283));
        m4.compose(new THREE.Vector3(t.x, hAt(t.x, t.z) * exag - hh * 0.04, t.z), q, new THREE.Vector3(ww, hh, ww));
        im.setMatrixAt(i, m4);
        im.setColorAt(i, col.setScalar(0.8 + ((t.x * 13.1 + t.z * 5.7) % 1 + 1) % 1 * 0.3));
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      const bs = im.boundingSphere!;
      im.frustumCulled = true;
      im.userData.chunked = true;
      parent.add(im);
      chunkList.push({ m: im, cx: bs.center.x, cz: bs.center.z, r: bs.radius, baseCastShadow: false, maxDist: (USE_WEBGPU && perfTier !== 'high') ? 900 : 1750, maxShadowDist: 0 });
    }
  });
}
interface TreeLayer { group: THREE.Group; setWind(w: number): void; setQuality(scale: number): void; update(dt: number, cam: THREE.Vector3): void }
const treeFields: TreeLayer[] = [];
let grassField: GrassField | null = null;
const IND = 'ironworks_industrial_circuit';                // the street course through the port, the refinery and the freight yard (North Harbor Circuit II)
const CIV = 'civic_riverfront_circuit';                    // the street course along the civic riverfront (Civic Riverfront Street Circuit)
let civicPath: { x: number; z: number }[] = [];
let civicNear: ((x: number, z: number, r: number) => boolean) | null = null;
let civicYs: number[] | undefined;
const HARB = 'harbor_district_circuit';                    // the street course on the north coast's docks and piers (Harbor District Street Circuit)
let harborPath: { x: number; z: number }[] = [];
let harborNear: ((x: number, z: number, r: number) => boolean) | null = null;
let harborRaw: { xz: number[][]; sectors: Record<string, number[]> } | null = null;
let harborYs: number[] | undefined;
let industrialPath: { x: number; z: number }[] = [];
let industrialGrade: GradeFeature[] = [];
let industrialRaw: { xz: number[][]; sectors: Record<string, number[]> } | null = null;   // the planned points and the map's sectors (dressing)             // where the new Ironworks leaves the ground (bridge, underpass)
/** where a road crosses the Ironworks course (graded flush with it): the course's barriers open there in free roam and close for the race */
let indCrossings: { x: number; z: number; ax: number; az: number; along: number }[] = [];
const streetCourses = new Map<string, ReturnType<typeof buildIndustrialCircuit>>();
/** the industrial districts' lots (each building with its yard, on its pad): nothing grows on them. 32 m cells */
const districtLots = new Map<number, { x: number; z: number; hw: number; hd: number; c: number; s: number }[]>();
function addDistrictLots(lots: { x: number; z: number; hw: number; hd: number; c: number; s: number }[]): void {
  for (const l of lots) { const r = Math.hypot(l.hw, l.hd); for (let i = Math.floor((l.x - r) / 32); i <= Math.floor((l.x + r) / 32); i++) for (let j = Math.floor((l.z - r) / 32); j <= Math.floor((l.z + r) / 32); j++) { const k = i * 65536 + j; let a = districtLots.get(k); if (!a) districtLots.set(k, a = []); a.push(l); } }
}
function onDistrictLot(x: number, z: number, m: number): boolean {
  const a = districtLots.get(Math.floor(x / 32) * 65536 + Math.floor(z / 32)); if (!a) return false;
  return a.some((l) => { const dx = x - l.x, dz = z - l.z; return Math.abs(dx * l.c - dz * l.s) < l.hw + m && Math.abs(dx * l.s + dz * l.c) < l.hd + m; });
}
let industrialYs: number[] | undefined;               // its design heights along the path (industrialProfile)
let indNear: ((x: number, z: number, r: number) => boolean) | null = null;
let simPlan: SimPlan | null = null;                 // road graph, rails and airfield from the map editor (src/simLayer.ts)
let simLayer: SimLayer | null = null;
/** the airfields' fenced airside (sim/airfieldClear.ts): roads go round it, nothing is built in it or up into the approach; set at boot */
let airfieldKeeps: KeepOut[] = [];
/** the terminals: landside, outside the fence, but no other building on their site */
let airfieldSites: KeepBox[] = [];
let kiptOn = false;                                   // Halcyon is built from sim/halcyon.ts (no runway drawn in the map editor)
const airfieldBlocked = (x: number, z: number, r: number, h: number): boolean => airfieldKeeps.some((K) => blocksAirfield(K, x, z, r, h, airfieldSites));
/** on the railway's ground: the bed (and 4 m) wherever the line is on the ground, on a viaduct or in a shallow box; deep tunnels leave the surface free (built on first use, once the rails are planned) */
let railKeep: ((x: number, z: number) => boolean) | null = null;
function railBlocked(x: number, z: number): boolean {
  if (!railKeep) {
    if (!simPlan?.net) return false;
    const runs: { xz: number[][]; r: number }[] = [];
    for (const l of simPlan.net.lines) {
      const P = l.profile, r = l.tracks === 2 ? 13 : 10;
      let run: number[][] = [];
      for (let i = 0; i < P.pts.length; i++) {
        if (P.mode[i] !== 'tunnel' || P.g[i] - P.y[i] < 16) run.push([P.pts[i][0], P.pts[i][1]]);
        else { if (run.length >= 2) runs.push({ xz: run, r }); run = []; }
      }
      if (run.length >= 2) runs.push({ xz: run, r });
    }
    railKeep = corridor(runs);
  }
  return railKeep(x, z);
}
/** the level crossings' road patches (sim/rail.ts levelCrossingPatches), set by the road grade pass */
let crossingPatches: ReturnType<typeof levelCrossingPatches> = [];
/** 1 on a level crossing's deck (and 2 m round it), easing to 0 16 m further along the road: the pavement's crown and banking run out there */
function crossingFlatAt(x: number, z: number): number {
  let w = 0;
  for (const f of crossingPatches) {
    const dx = x - f.x, dz = z - f.z; if (dx * dx + dz * dz > 900) continue;
    const a = Math.abs(dx * f.ax + dz * f.az), b = Math.abs(-dx * f.az + dz * f.ax);
    if (a > f.along + 2) continue;
    const t = Math.max(0, Math.min(1, (b - f.across - 2) / 14));
    w = Math.max(w, 1 - t * t * (3 - 2 * t));
  }
  return w;
}
let townWalks: ReturnType<typeof buildTownSidewalks> | null = null;   // town street curbs and sidewalks (src/townStreets.ts)
let refDress: RefDressing | null = null;                                               // what the reference scenes' places were missing (src/referenceScenes.ts)
let parked: ReturnType<typeof buildParkedCars> | null = null;                         // parked cars at the curbs and in driveways
let festProg: FestProgress | null = null;                                             // Chora Fest progression
let festMap: ReturnType<typeof createFestMap> | null = null;                         // the designed navigation map (src/festMap.ts)
let freeSpawn: { p: number[]; q: number[] } | null = null;                             // where the next free roam starts (fast travel)
let parkingLots: ReturnType<typeof buildParkingLots> | null = null;
let parkingData: number[][] | null = null;
let utilData: UtilitiesData | null = null;          // power plant, substations, pylons (tools/plan_utilities.py)
let portData: PortData | null = null;               // the Ironworks port district: graded platform, quay, piers, containers, tank farm (tools/plan_port_district.py)
let vegetation: Vegetation | null = null;            // the streamed grass, shrub and rock system (src/vegetation.ts); ?veg=old brings back the previous grass
/** the Ravencrest/Era Clash trees (ez-tree skeletons, bark scans, painted leaves); the simple procedural trees only if those fail to build */
const treeOcc = new TreeOcclusion();                 // the replay director's tree sight-line test (treeOcclusion.ts): every tree field's points
let ezForestMod: Promise<typeof import('./ezforest')> | null = null;
async function mkTrees(pts: number[][], h: (x: number, z: number) => number, ex: () => number, syncCardLod = false): Promise<TreeLayer> {
  treeOcc.add(pts);
  try {
    ezForestMod ??= import('./ezforest');
    const { EzTreeField } = await ezForestMod;
    return new EzTreeField(pts, h, ex, syncCardLod);
  } catch (e) { console.warn('high-quality trees unavailable, using simple trees', e); return new TreeField(pts, h, ex); }
}
// ---------- keep trees and grass off the roads ----------
// Every circuit's centreline, the coastal highway and the painted road mask are checked: nothing grows on tarmac, pavement or the course.
let roadHash: Map<number, number[]> | null = null;
const RH = 24;
function ensureRoadHash(): Map<number, number[]> {
  if (roadHash) return roadHash;
  const h = new Map<number, number[]>();
  const add = (x: number, z: number): void => { const k = Math.floor(x / RH) * 8192 + Math.floor(z / RH); let a = h.get(k); if (!a) { a = []; h.set(k, a); } a.push(x, z); };
  for (const c of Object.values(meta.circuits)) for (const p of densify(c, 8)) add(p.x, p.z);
  const hw = meta.coastal_highway?.xz ?? [];
  for (let i = 0; i < hw.length; i++) add(hw[i][0], hw[i][1]);
  for (const r of scenicData) for (let i = 0; i < r.xz.length; i += 2) add(r.xz[i][0], r.xz[i][1]);
  for (const r of hiddenData) for (let i = 0; i < r.xz.length; i += 2) add(r.xz[i][0], r.xz[i][1]);     // the hidden roads are cleared too (found or not)   // every scenic road (not only the ones a circuit uses): no tree on Kettle Pass
  for (const r of countryNet?.roads ?? []) {
    if (r.kind === 'drive') continue;
    for (let i = 0; i < r.xz.length - 1; i++) {
      const a = r.xz[i], b = r.xz[i + 1], steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12));
      for (let k = 0; k <= steps; k++) add(a[0] + (b[0] - a[0]) * (k / steps), a[1] + (b[1] - a[1]) * (k / steps));
    }
  }
  roadHash = h;
  return h;
}
// ---------- the roads' footprint: carriageway, shoulders and the verges' gravel of every road as built ----------
// (the centreline points above are 10-20 m apart on the scenic roads, so "6.5 m from the nearest point" let grass and shrubs grow in the middle of the road
// between two of them; this is each road's segments with its own width.) The final network once it exists (the minimap's and the audit's), with the
// circuits, the coastal highway and the cliff raceway's engineered line.
let roadFoot: { grid: Map<number, number[]>; seg: number[] } | null = null;
let trenchFootLines: { xz: number[][]; half: number }[] = [];
/** review switches (dev only): ?footkeep=0 grows and builds as before (no keep-out on the roads' footprint), ?roadjoin=0 leaves the road ends unjoined,
 *  ?curvesigns=0 puts up no curve signs: the audits then measure the world as it was */
const DEV_Q = import.meta.env.DEV ? new URLSearchParams(location.search) : null;
const FOOT_KEEP = DEV_Q?.get('footkeep') !== '0';
const RF = 32;
function ensureRoadFoot(): NonNullable<typeof roadFoot> {
  if (roadFoot) return roadFoot;
  const grid = new Map<number, number[]>(), seg: number[] = [];
  // kind: 0 = highway/freeway/rural/scenic/circuit/bridge/trench, 1 = city local street, 2 = driveway
  const line = (pts: number[][], ext: number, closed = false, kind = 0): void => {
    const n = pts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = pts[i], b = pts[(i + 1) % n], si = seg.length;
      seg.push(a[0], a[1], b[0], b[1], ext, kind);
      for (let cx = Math.floor((Math.min(a[0], b[0]) - ext) / RF); cx <= Math.floor((Math.max(a[0], b[0]) + ext) / RF); cx++)
        for (let cz = Math.floor((Math.min(a[1], b[1]) - ext) / RF); cz <= Math.floor((Math.max(a[1], b[1]) + ext) / RF); cz++) { const k = cx * 65536 + cz; const l = grid.get(k); if (l) l.push(si); else grid.set(k, [si]); }
    }
  };
  if (finalRoads) {
    for (const r of finalRoads) {
      const half = r.half ?? ROAD_HALF[r.cls] ?? 3.6;
      const kind = r.cls === 'drive' ? 2 : (r.city && r.cls === 'street') ? 1 : 0;
      line(r.pts, r.city ? half + 0.6 : r.cls === 'drive' ? half + 0.3 : half + 2.2, false, kind);
    }
  } else {
    for (const r of scenicData) line(r.xz, r.half + 2.2);
    for (const r of hiddenData) line(r.xz, r.half + 2.2);
    for (const r of countryNet?.roads ?? []) line(r.xz, (r.half ?? (r.kind === 'paved' ? 3.6 : r.kind === 'drive' ? 2 : 2.6)) + 2.2, false, r.kind === 'drive' ? 2 : 0);
  }
  for (const [id, c] of Object.entries(meta.circuits)) {
    if (c?.xz?.length > 1) {
      const hw = id === 'pinewood_rally_stage' ? 4 : (id === IND || id === HARB || id === CIV) ? 7.5 : id === 'great_lakes_cliff_raceway' ? 7 : 6;
      line(c.xz, hw + 1.6, CLOSED_CIRCUITS.has(id));
    }
  }
  if (cliffDesign) line(cliffDesign.pts.map((q) => [q.x, q.z]), TRACK_HALF + 1.6, true);
  if (meta.coastal_highway?.xz) line(meta.coastal_highway.xz, 6.4 + 2.2);
  if (shoreHw?.xz) line(shoreHw.xz, 6.4 + 2.2);
  for (const l of trenchFootLines) if (l.xz.length > 1) line(l.xz, (l.half ?? 10) + 2.5);
  for (const bc of bridgeCorridors((x, z) => hAt(x, z))) if (bc.xz.length > 1) line(bc.xz, 11);
  if (luminaBridge?.path?.length) line(luminaBridge.path.map((p) => [p.x, p.z]), 11);
  roadFoot = { grid, seg };
  return roadFoot;
}
/** on a road's footprint (carriageway + shoulders, `pad` metres more), or on the verges' gravel: nothing grows or is built there.
 *  `noDrives`: a driveway doesn't count (it runs up to its own house or barn by design).
 *  `majorOnly`: ignore narrow city local streets (used for huge historic hero ruins whose outer yard meets a side-street terminus). */
function onRoadFoot(x: number, z: number, pad = 0, noDrives = false, majorOnly = false): boolean {
  const f = ensureRoadFoot();
  const cr = pad > 0 ? Math.ceil(pad / RF) : 0;
  const cx0 = Math.floor(x / RF), cz0 = Math.floor(z / RF);
  for (let dx = -cr; dx <= cr; dx++) {
    for (let dz = -cr; dz <= cr; dz++) {
      const l = f.grid.get((cx0 + dx) * 65536 + (cz0 + dz));
      if (!l) continue;
      for (const si of l) {
        const kind = f.seg[si + 5];
        if (noDrives && kind === 2) continue;
        if (majorOnly && kind === 1) continue;
        const ax = f.seg[si], az = f.seg[si + 1], ex = f.seg[si + 2] - ax, ez = f.seg[si + 3] - az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
        if (Math.hypot(ax + ex * t - x, az + ez * t - z) < f.seg[si + 4] + pad) return true;
      }
    }
  }
  return !!vergeGravelAt?.(x, z) || !!runoffAt?.(x, z);
}
/** true when any point inside a rotated rectangular footprint (hw x hd) touches a non-driveway road or highway */
function boxOnRoadFoot(x: number, z: number, hw: number, hd: number, rot: number, pad = 0, majorOnly = false): boolean {
  const c = Math.cos(rot), sn = Math.sin(rot);
  const nx = Math.max(2, Math.ceil((hw * 2) / 3)), nz = Math.max(2, Math.ceil((hd * 2) / 3));
  for (let ix = 0; ix <= nx; ix++) {
    for (let iz = 0; iz <= nz; iz++) {
      const lx = (ix / nx - 0.5) * hw * 2, lz = (iz / nz - 0.5) * hd * 2;
      if (onRoadFoot(x + lx * c + lz * sn, z - lx * sn + lz * c, pad, true, majorOnly)) return true;
    }
  }
  return false;
}
/** unified road/course/street keep-out for buildings, industrial lots, coastal/riverfront/town structures, and towers */
function buildingRoadBlocked(x: number, z: number, r = 0): boolean {
  return onCourse(x, z, r) || paintedRoad(x, z, r) || (FOOT_KEEP && onRoadFoot(x, z, r, true));
}
let allTreePts: number[][] = [];
/**
 * Nothing grows or is built on a road (carriageway, shoulders, the verges' gravel, a bend's run-off), over the final network:
 *  - trees: every forest and verge tree on a road's footprint;
 *  - plants: every streamed grass blade, fern, shrub and rock around the camera on one;
 *  - grassAllowed: points on every road (every 10 m: the centre, both edges and both shoulders) where the vegetation's own rule would let a plant grow;
 *  - buildings: buildings (the city's, the towns', the farms', the stations and depots) standing on a road.
 */
function footprintAudit(examples = 12): Record<string, unknown> {
  const ex: unknown[] = [], note = (k: string, x: number, z: number, extra: Record<string, unknown> = {}): void => { if (ex.length < examples) ex.push({ k, x: Math.round(x), z: Math.round(z), ...extra }); };
  let trees = 0, plants = 0, plantsSeen = 0, grassAllowed = 0, treeAllowed = 0, probes = 0;
  for (const p of allTreePts) if (onRoadFoot(p[0], p[1], 0)) { trees++; note('tree', p[0], p[1]); }
  const bySp: Record<string, number> = {};
  vegetation?.eachPlant((x, z, sp) => { plantsSeen++; if (onRoadFoot(x, z, 0)) { plants++; bySp[sp] = (bySp[sp] ?? 0) + 1; note('plant', x, z, { sp }); } });
  for (const r of finalRoads ?? []) {
    if (r.city || r.cls === 'drive') continue;
    const half = r.half ?? ROAD_HALF[r.cls] ?? 3.6;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L;
      for (let s = 0; s < L; s += 10) for (const d of [0, half - 0.3, -(half - 0.3), half + 1.5, -(half + 1.5)]) {
        const x = ax + tx * s - tz * d, z = az + tz * s + tx * d; probes++;
        if (grassOk(x, z)) { grassAllowed++; note('grass-ok', x, z, { road: r.id, d }); }
        if (vegOk(x, z, 0)) { treeAllowed++; note('tree-ok', x, z, { road: r.id, d }); }
      }
    }
  }
  // buildings: their footprint, 0.5 m in from the walls, sampled every 2 m
  let buildings = 0, checked = 0;
  const box = (kind: string, x: number, z: number, hw: number, hd: number, c: number, s: number): void => {
    checked++;
    const iw = Math.max(0, hw - 0.5), id = Math.max(0, hd - 0.5);
    for (let u = -iw; u <= iw + 1e-6; u += Math.max(1, iw / Math.ceil(iw / 2))) for (let v = -id; v <= id + 1e-6; v += Math.max(1, id / Math.ceil(id / 2))) {
      const px = x + u * c + v * s, pz = z - u * s + v * c;
      if (onRoadFoot(px, pz, 0, true)) { buildings++; note(kind, x, z, { hw, hd }); return; }
    }
  };
  worldPhys.eachBox('building', (x, z, hw, hd, c, s) => box('building', x, z, hw, hd, c, s));
  const seen = new Set<CityItem>();
  for (const l of colGrid.values()) for (const it of l) { if (seen.has(it)) continue; seen.add(it); box('city', it.bx ?? it.x, it.bz ?? it.z, it.w / 2, it.d / 2, Math.cos(it.rotY), Math.sin(it.rotY)); }
  const st = simLayer?.rail?.buildings ?? [];
  return { trees, treesChecked: allTreePts.length, plants, plantsSeen, plantsBySpecies: bySp, probes, grassAllowed, treeAllowed, buildings, buildingsChecked: checked, stations: st.length, stationsMoved: st.filter((b) => b.moved).length, examples: ex };
}
/** the road footprint changed (the final network, the verges): rebuild it and let the streamed vegetation grow again under the new rule */
function resetRoadFoot(): void { roadFoot = null; vegetation?.regrow(); }
/** distance (m) from x,z to the nearest course centreline or highway, capped at 2*RH */
function roadDist(x: number, z: number): number {
  const h = ensureRoadHash();
  let best = 1e9;
  const cx = Math.floor(x / RH), cz = Math.floor(z / RH);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const a = h.get((cx + i) * 8192 + cz + j); if (!a) continue;
    for (let k = 0; k < a.length; k += 2) { const d = Math.hypot(a[k] - x, a[k + 1] - z); if (d < best) best = d; }
  }
  return best;
}
/** painted road (the street mask's road channel) at x,z or within `pad` m of it; `walk` also counts pavements */
function paintedRoad(x: number, z: number, pad: number, walk = false): boolean {
  if (!roadMask) return false;
  for (const [ox, oz] of [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]]) {
    const u = (x + ox - maskVec.x) / maskVec.z, v = (z + oz - maskVec.y) / maskVec.w;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
    const i = ((Math.floor(v * roadMask.h) * roadMask.w) + Math.floor(u * roadMask.w)) * 4;
    if (roadMask.data[i] > 90 || (walk && roadMask.data[i + 1] > 90)) return true;
  }
  return false;
}
/** may a tree or grass stand here? `clear`: metres kept from any course centreline */
function growable(x: number, z: number, clear: number, pad: number, walk = true): boolean {
  return hAt(x, z) > 1.2 && roadDist(x, z) > clear && !paintedRoad(x, z, pad, walk) && !(FOOT_KEEP && onRoadFoot(x, z, Math.max(0, clear - 6.5))) && !inTunnelCut(x, z);
}
/** may anything grow here: not on or beside any road we draw (the old street mask, the country roads, zone streets, highways, the shoreline highway, the bridges, the industrial circuit) */
/** inside a built zone drawn in the editor (the satellite's forest there is not ours): the forest point list is ignored, street trees and parks are placed by tools/detail_zones.py */
function inBuiltZone(x: number, z: number): boolean {
  if (!userMap) return false;
  for (const f of userMap.features) {
    if (f.type !== 'zone' || !(f.kind === 'residential' || f.kind === 'dense' || f.kind === 'industrial' || f.kind === 'waterfront' || f.kind === 'commercial' || f.kind === 'civic')) continue;
    let inside = false;
    for (let i = 0, j = f.pts.length - 1; i < f.pts.length; j = i++) { const a = f.pts[i], b = f.pts[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside; }
    if (inside) return true;
  }
  return false;
}
/** inside a substation's fenced yard (44 × 34 m, utilities.ts) with a margin: no trees or grass grow there */
const inSubstation = (x: number, z: number, m: number): boolean => !!utilData?.substations.some((s) => Math.abs(x - s.x) < 22 + m && Math.abs(z - s.z) < 17 + m);
function vegOk(x: number, z: number, extra = 0): boolean {
  if (extra === 0 && !growable(x, z, 6.5, 2.5, true)) return false;
  if (inTunnelCut(x, z)) return false;                                                  // nor in a tunnel's cutting under its rock lid
  if (FOOT_KEEP && onRoadFoot(x, z, 1 + extra)) return false;                                     // a tree's trunk and crown clear of every road as built
  if (countryScenes && (countryScenes.pavedNear(x, z, 1.6 + extra) || countryScenes.dirtNear(x, z, 0.9 + extra))) return false;
  if (bridgeNear && bridgeNear(x, z, 13 + extra)) return false;
  if (indNear && indNear(x, z, 10 + extra)) return false;
  if (harborNear && harborNear(x, z, 10 + extra)) return false;
  if (onDistrictLot(x, z, 2 + extra)) return false;                                     // nor on an industrial lot's pad
  if (civicNear && civicNear(x, z, 10 + extra)) return false;
  if (portData && inPort(portData, x, z, 14 + extra)) return false;
  if (utilData && inPort({ platform: utilData.platform } as PortData, x, z, 14 + extra)) return false;
  if (inSubstation(x, z, 6 + extra)) return false;
  if (simLayer && simLayer.near(x, z, 7 + extra)) return false;
  if (townWalks && townWalks.near(x, z, extra)) return false;
  if (parkingLots && parkingLots.near(x, z, 3 + extra)) return false;
  if (venues && venues.near(x, z, 4 + extra)) return false;                            // no trees on a venue's site
  if (pitNear(x, z, 3 + extra)) return false;                                           // nor on a circuit's pit lane or garages
  if (wild && wild.treeBlocked(x, z, extra)) return false;                            // nor on a trail or in a marsh pool
  if (air && air.footprint(x, z, 6 + extra)) return false;                            // nor on the airfield
  return true;
}
/** Tighter roadside clearance for low 3D grass, wildflowers & farm crops so lush verge grass hugs both shoulders right up to the asphalt without ever growing ON tarmac. */
function grassOk(x: number, z: number): boolean {
  if (hAt(x, z) <= 1.55) return false;
  if (inTunnelCut(x, z)) return false;                                                  // no grass in a tunnel (its cutting under the rock lid)
  if (paintedRoad(x, z, 0.45, true)) return false;
  if (FOOT_KEEP && onRoadFoot(x, z, 0.3)) return false;                                            // no blade, fern or shrub on any road's carriageway, shoulder or verge gravel
  if (venues && venues.surfaceAt(x, z)) return false;                                // nor grass on its track, floor or sand
  if (wild && wild.grassBlocked(x, z, hAt(x, z))) return false;                       // on a motor trail's ruts or under marsh water
  if (air && air.paving(x, z)) return false;
  if (onCourse(x, z, 1.1, TARMAC_CIRCUITS)) return false;
  if (pitNear(x, z, 0.3)) return false;                                                 // nor on a pit lane
  if (scenicPavedNear && scenicPavedNear(x, z, 7.2)) return false;                    // nor on the paved scenic highways (Superior Range, Escarpment): 6.4 m of asphalt + shoulder
  if (countryScenes && (countryScenes.pavedNear(x, z, 1.05) || countryScenes.dirtNear(x, z, 0.35))) return false;
  if (insideBuilding(x, z, 1.0)) return false;
  if (bridgeNear && bridgeNear(x, z, 8.5)) return false;
  if (indNear && indNear(x, z, 6.5)) return false;
  if (harborNear && harborNear(x, z, 6.5)) return false;
  if (onDistrictLot(x, z, 0.5)) return false;
  if (civicNear && civicNear(x, z, 6.5)) return false;
  if (portData && inPort(portData, x, z, 10)) return false;
  if (utilData && inPort({ platform: utilData.platform } as PortData, x, z, 10)) return false;
  if (inSubstation(x, z, 0)) return false;
  if (simLayer && simLayer.near(x, z, 4.5)) return false;
  if (townWalks && townWalks.near(x, z, 0.2)) return false;
  if (parkingLots && parkingLots.near(x, z, 1.2)) return false;
  return true;
}
const worldPhys = new WorldCollisionAndBreakables();
scene.add(worldPhys.group);
const forestGroup = new THREE.Group();
forestGroup.name = 'forest';
scene.add(forestGroup);
async function buildForest(): Promise<void> {
  // Mobile browsers skip extra distant tree packs (north_trees 2.45 MB / south_trees / yard_trees) and thin dense forest
  // by 2x to stay well below mobile Edge/Chrome per-tab RAM limits without stripping roadside foliage.
  const [rawForest, north, south, zt, yt, sp] = await Promise.all([
    regionJson<number[][]>(BASE + 'forest.json'),
    IS_PHONE ? Promise.resolve(null) : regionJson<number[][]>(BASE + 'north_trees.json'),
    IS_PHONE ? Promise.resolve(null) : regionJson<number[][]>(BASE + 'south_trees.json'),
    regionJson<number[][]>(BASE + 'zone_trees.json'),
    IS_PHONE ? Promise.resolve(null) : regionJson<number[][]>(BASE + 'yard_trees.json'),
    loadSprites(),
  ]);
  if (!rawForest) return;
  for (let i = 0; i < 40 && !roadMask; i++) await new Promise((r) => setTimeout(r, 100));    // the road mask decides where trees may stand
  const baseForest = IS_PHONE ? rawForest.filter((_, idx) => (idx & 1) === 0) : rawForest;
  const pts = baseForest.concat(north ?? [], south ?? []).filter((p) => growable(p[0], p[1], 12, 6, true) && vegOk(p[0], p[1], 5) && !inBuiltZone(p[0], p[1]));
  forestGroup.clear();
  const list: { x: number; z: number; def: SpriteDef; h: number }[] = [];
  const leanCards = USE_WEBGPU && perfTier !== 'high';
  for (const p of pts) {
    const set = p[2] ? sp.conifer : sp.broad;
    // On WebGPU mid/low iGPUs, use 1 shared conifer + 1 shared broadleaf card atlas (cuts distant forest card draws 3x!)
    const def = leanCards ? set[0] : set[Math.floor(((p[0] * 31 + p[1] * 17) % 1 + 1) % 1 * set.length)];
    list.push({ x: p[0], z: p[1], def, h: (p[2] ? 15 + p[3] * 9 : 13 + p[3] * 7) });
  }
  for (const p of pts) {
    const s = p[4] ?? 1;
    if (s < 0.52) worldPhys.addBreakable(p[0], hAt(p[0], p[1]) * exag, p[1], 'sapling', 0.65);
    else worldPhys.addSolidCylinder(p[0], p[1], Math.max(0.45, Math.min(0.82, 0.52 * s)), 'tree');
  }
  console.log('forest', list.length);
  // trees along the cliff raceway and the rally trail: lining both verges, off the tarmac, away from the water
  const verge: number[][] = [];
  let seed = 91;
  const rr = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [id, c] of Object.entries(meta.circuits)) {
    if (id === 'ironport_grand_circuit') continue;
    const rally = id.includes('rally');
    const D = densify(c, 11);
    for (let i = 0; i < D.length; i++) {
      const a = D[i], b = D[(i + 1) % D.length];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
      for (const side of [-1, 1]) {
        if (rr() > (rally ? 0.7 : 0.38)) continue;
        const off = (rally ? 10 : 12) + rr() * (rally ? 20 : 24), al = (rr() - 0.5) * 9;
        const x = a.x + nx * off * side + (dx / l) * al, z = a.z + nz * off * side + (dz / l) * al;
        if (!growable(x, z, 9, 6, true) || !vegOk(x, z, 4) || surfaceAtXZ(x, z) !== 'grass') continue;
        const conifer = rally ? rr() < 0.8 : rr() < 0.45;
        verge.push([x, z, conifer ? 1 : 0, rr(), 0.8 + rr() * 0.5]);
      }
    }
  }
  // street trees, park and trail cover for the zones drawn in the editor (tools/detail_zones.py): the same layout as the verge trees, kept off roads and the port
  {
    if (zt) for (const t of zt) if (vegOk(t[0], t[1], 1)) verge.push(t);
    // back-yard trees behind the houses (tools/relay_houses.py) — strictly filtered off roads & intersections
    if (yt) for (const t of yt) if (vegOk(t[0], t[1], 1.5)) verge.push(t);
  }
  const vlist = verge.map((p) => {
    const set = p[2] ? sp.conifer : sp.broad;
    return { x: p[0], z: p[1], def: set[Math.floor(rr() * set.length)], h: (p[2] ? 15 + p[3] * 9 : 13 + p[3] * 7) * p[4] };
  });
  // Combine forest + verge into ONE single card set & ONE single EzTreeField (cuts forest draw calls in half with zero visual change!)
  addTreeCards(forestGroup, list.concat(vlist), true);
  const combinedTreePts = pts.concat(verge);
  allTreePts = combinedTreePts;
  const tf = await mkTrees(combinedTreePts, hAt, () => exag, true);
  if (USE_WEBGPU && perfTier !== 'high') tf.setQuality(perfTier === 'low' ? 0.58 : 0.76);
  forestGroup.add(tf.group); treeFields.push(tf);
  for (const p of verge) {
    const s = p[4] ?? 1;
    if (s < 0.55) worldPhys.addBreakable(p[0], hAt(p[0], p[1]) * exag, p[1], 'sapling', 0.65);
    else worldPhys.addSolidCylinder(p[0], p[1], Math.max(0.44, Math.min(0.76, 0.48 * s)), 'tree');
  }
  console.log('verge trees', verge.length);
  // real grass around the camera, hugging both highway/rural verges cleanly while staying strictly off asphalt and buildings
  if (!location.search.includes('veg=old')) {
    if (!vegetation) {
      vegetation = new Vegetation({ rw: meta.width * meta.mpp, rh: meta.height * meta.mpp, classUrl: BASE + 'landclass.png', albedoUrl: BASE + 'albedo.jpg', ground: meshH, ok: (x, z) => grassOk(x, z) });
      scene.add(vegetation.group);
    }
  } else {
  grassField = new GrassField({ rw: meta.width * meta.mpp, rh: meta.height * meta.mpp, albedoUrl: BASE + 'albedo.jpg', ground: meshH, lawn: (x,z) => lawnCells.has(lawnCell(x,z)), ok: (x, z) => growable(x, z, 6.5, 2.5, true) });
  forestGroup.add(grassField.group);
  duneDetail({ width: meta.width * meta.mpp, depth: meta.height * meta.mpp, albedo: BASE + 'albedo.jpg', ground: meshH, clear: (x, z) => growable(x, z, 13, 5, true) }).then((group) => forestGroup.add(group)).catch((e) => console.warn('dune detail failed', e));
  }
}

// ---------- streetscape: street trees and street lights ----------
const scapeGroup = new THREE.Group();
scapeGroup.name = 'scape';
scene.add(scapeGroup);
function insideBuilding(x: number, z: number, margin: number): boolean {
  const list = colGrid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
  if (!list) return false;
  for (const it of list) {
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z, c = Math.cos(it.rotY), s = Math.sin(it.rotY);
    const dx = x - cx, dz = z - cz;
    if (Math.abs(dx * c - dz * s) < it.w / 2 + margin && Math.abs(dx * s + dz * c) < it.d / 2 + margin + 2) return true;
  }
  return false;
}
async function buildStreetscape(): Promise<void> {
  for (let i = 0; i < 60 && !streetRuns.length; i++) await new Promise((r) => setTimeout(r, 250));
  if (!streetRuns.length) return;
  scapeGroup.clear();
  const cmx = 5513, cmz = 934;                  // Campus Martius analog (world metres)
  // spatial hash of every street sample so trees keep off other streets and intersections
  const HC = 24;
  const hash = new Map<string, number[]>();
  streetRuns.forEach((r, ri) => {
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 5));
      for (let k = 0; k <= n; k++) {
        const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n;
        const key = Math.floor(x / HC) + ',' + Math.floor(z / HC);
        if (!hash.has(key)) hash.set(key, []);
        hash.get(key)!.push(ri, x, z);
      }
    }
  });
  const nearOther = (ri: number, x: number, z: number, d: number): boolean => {
    const gx = Math.floor(x / HC), gz = Math.floor(z / HC);
    for (let ax = gx - 1; ax <= gx + 1; ax++) for (let az = gz - 1; az <= gz + 1; az++) {
      const l = hash.get(ax + ',' + az);
      if (!l) continue;
      for (let i = 0; i < l.length; i += 3) if (l[i] !== ri && Math.hypot(l[i + 1] - x, l[i + 2] - z) < d) return true;
    }
    return false;
  };
  let seed = 12345;
  const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const trees: number[][] = [], lights: number[][] = [];
  const W: Record<string, number> = { arterial: 16, street: 10 };
  streetRuns.forEach((r, ri) => {
    const w = W[r.c];
    if (!w) return;
    const spacing = r.c === 'arterial' ? 21 : 15;
    let carry = rnd() * spacing, lightCarry = rnd() * 44;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.5) continue;
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
      let t = 0;
      while (t < L) {
        const step = Math.min(carry, lightCarry);
        if (t + step > L) { carry -= L - t; lightCarry -= L - t; break; }
        t += step; carry -= step; lightCarry -= step;
        const x = a[0] + ux * t, z = a[1] + uz * t;
        if (carry <= 0.001) {
          carry = spacing + (rnd() - 0.5) * 5;
          const cmd = Math.hypot(x - cmx, z - cmz);
          const p = cmd < 500 ? 0.22 : cmd < 1200 ? 0.55 : 0.85;
          for (const side of [-1, 1]) {
            if (rnd() > p) continue;
            const off = w / 2 + 2.2;
            const tx = x + nx * off * side + (rnd() - 0.5) * 1.2, tz = z + nz * off * side + (rnd() - 0.5) * 1.2;
            if (hAt(tx, tz) < 1.0 || nearOther(ri, tx, tz, 8.5) || insideBuilding(tx, tz, 0.8) || onCourse(tx, tz, 1)) continue;
            trees.push([tx, tz, 0.8 + rnd() * 0.7, rnd()]);
          }
        }
        if (lightCarry <= 0.001) {
          lightCarry = 44;
          const side = (lights.length & 1) ? 1 : -1;
          const off = w / 2 + 3.5;
          const lx = x + nx * off * side, lz = z + nz * off * side;
          if (hAt(lx, lz) >= 1.0 && !nearOther(ri, lx, lz, 7.5) && !insideBuilding(lx, lz, 0.3) && !onCourse(lx, lz, 1)) lights.push([lx, lz, Math.atan2(-nx * side, -nz * side)]);
        }
      }
    }
  });
  // street trees: photographic cross-card sprites cut from the asset sheets
  const sp = await loadSprites();
  const pickStreet = (r: number): SpriteDef => {
    const list = r < 0.14 ? sp.autumn : sp.urban;
    return list[Math.floor((r * 977) % 1 * list.length)];
  };
  for (let i = 0; i < 40 && !roadMask; i++) await new Promise((r) => setTimeout(r, 100));
  const okTrees = trees.filter((t) => roadDist(t[0], t[1]) > 8.5 && !paintedRoad(t[0], t[1], 1.6, false));      // sidewalk trees, never in the carriageway or the course
  addTreeCards(scapeGroup, okTrees.map((t) => ({ x: t[0], z: t[1], def: autumnLeaf(t[0], t[1], t[3]) !== undefined ? sp.autumn[Math.floor(t[3] * sp.autumn.length) % sp.autumn.length] ?? pickStreet(t[3]) : pickStreet(t[3]), h: (8 + t[3] * 5) * t[2] / 1.2 })), true);
  // up close the street trees are real 3D trees (the cards take over beyond ~150 m)
  { const tf = await mkTrees(okTrees.map((t) => { const leaf = autumnLeaf(t[0], t[1], t[3]); return leaf === undefined ? [t[0], t[1], 0, t[3], 0.62 * t[2] + 0.2] : [t[0], t[1], 0, t[3], 0.62 * t[2] + 0.2, leaf]; }), hAt, () => exag); if (USE_WEBGPU && perfTier !== 'high') tf.setQuality(perfTier === 'low' ? 0.18 : 0.22); scapeGroup.add(tf.group); treeFields.push(tf); }
  for (const t of okTrees) {
    if (t[2] < 0.85) worldPhys.addBreakable(t[0], hAt(t[0], t[1]) * exag, t[1], 'sapling', 0.55);
    else worldPhys.addSolidCylinder(t[0], t[1], 0.44 * t[2], 'tree');
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const zeroM4 = new THREE.Matrix4().makeScale(0, 0, 0);
  // street lights: spatially chunked into 450 m cells (pole, arm, emissive lamp head — individually smashable!)
  // Prevents all 3,477 downtown streetlights from drawing unculled across the entire city!
  const ln = lights.length;
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 8.6, 6);
  const armGeo = new THREE.BoxGeometry(0.1, 0.1, 2.4);
  const headGeo = new THREE.BoxGeometry(0.5, 0.14, 0.9);
  const poleMat = stdMat(0x3c4047, 0.6, 0.5);
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffe7ae });
  const e = new THREE.Euler();
  const lightCell = 450;
  const lightBuckets = new Map<string, number[][]>();
  for (const l of lights) {
    const k = `${Math.floor(l[0] / lightCell)},${Math.floor(l[1] / lightCell)}`;
    let b = lightBuckets.get(k);
    if (!b) { b = []; lightBuckets.set(k, b); }
    b.push(l);
  }
  const lightReach = (USE_WEBGPU && perfTier !== 'high') ? 320 : 620;
  for (const sub of lightBuckets.values()) {
    const pole = new THREE.InstancedMesh(poleGeo, poleMat, sub.length);
    const arm = new THREE.InstancedMesh(armGeo, poleMat, sub.length);
    const head = new THREE.InstancedMesh(headGeo, headMat, sub.length);
    sub.forEach((l, i) => {
      const gy = hAt(l[0], l[1]) * exag;
      q.setFromEuler(e.set(0, l[2], 0));
      m4.compose(new THREE.Vector3(l[0], gy + 4.3, l[1]), q.identity(), new THREE.Vector3(1, 1, 1));
      pole.setMatrixAt(i, m4);
      const fx = Math.sin(l[2]), fz = Math.cos(l[2]);
      m4.compose(new THREE.Vector3(l[0] + fx * 1.1, gy + 8.5, l[1] + fz * 1.1), q.setFromEuler(e.set(0, l[2], 0)), new THREE.Vector3(1, 1, 1));
      arm.setMatrixAt(i, m4);
      m4.compose(new THREE.Vector3(l[0] + fx * 2.1, gy + 8.4, l[1] + fz * 2.1), q, new THREE.Vector3(1, 1, 1));
      head.setMatrixAt(i, m4);
      worldPhys.addBreakable(l[0], gy, l[1], 'pole', 0.55, () => {
        pole.setMatrixAt(i, zeroM4); pole.instanceMatrix.needsUpdate = true;
        arm.setMatrixAt(i, zeroM4); arm.instanceMatrix.needsUpdate = true;
        head.setMatrixAt(i, zeroM4); head.instanceMatrix.needsUpdate = true;
      });
    });
    for (const im of [pole, arm, head]) {
      im.name = 'street-light';
      im.userData.chunked = true;
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.frustumCulled = true;
      scapeGroup.add(im);
      const bs = im.boundingSphere!;
      chunkList.push({ m: im, cx: bs.center.x, cz: bs.center.z, r: bs.radius, baseCastShadow: false, maxDist: lightReach, maxShadowDist: 0 });
    }
  }
  chunkInstanced(scapeGroup);
  const regLamps = apexLighting.registerStreetLights(lights, hAt, exag);
  console.log('streetscape', trees.length, 'trees', ln, 'lights (playkit clustered:', regLamps + ')');
  (window as any).scapeCount = [trees.length, ln];
}

// ---------- building detail: cornices, rooftop plant, tanks, masts ----------
const roofGroup = new THREE.Group();
roofGroup.name = 'roof-group';
scene.add(roofGroup);
function addRoofDetails(items: CityItem[]): void {
  roofGroup.clear();
  const hash = (a: number, b: number): number => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  type Inst = { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; c: number };
  const cornice: Inst[] = [], plant: Inst[] = [], tanks: Inst[] = [], legs: Inst[] = [], pent: Inst[] = [], masts: Inst[] = [], lamps: Inst[] = [];
  for (const it of items) {
    if (it.h < 13 || (it.kind === 'generic' && /house|bungalow|duplex|townhouse|diner|pharmacy|grocery|barber|coffee|gas|auto|strip/.test(it.slug))) continue;
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z, phi = it.rotY, c = Math.cos(phi), sn = Math.sin(phi);
    const gy = groundMin(it) - 0.35, top = gy + it.h;
    const r0 = hash(cx, cz), r1 = hash(cz, cx + 7), r2 = hash(cx + 3, cz - 5);
    const at = (u: number, v: number): [number, number] => [cx + u * c + v * sn, cz - u * sn + v * c];
    // Ground-level reveals use the existing spatially batched metal and stone sets.
    if (it.kind === 'generic' && it.w > 12 && it.d > 9 && it.h > 18 &&
        /office|hotel|commercial|brick|loft|apartment|midrise|highrise/.test(it.slug)) {
      const width = Math.min(8,it.w*0.52);
      const trim = r0 < 0.45 ? 0x403937 : 0x38434a;
      for (const side of [-1,1]) {
        const [x,z] = at(side*width*0.5,it.d/2+0.08);
        cornice.push({x,z,y:gy+2.32,sx:0.42,sy:4.64,sz:0.52,ry:phi,c:0xb4ada1});
      }
      const [x,z] = at(0,it.d/2+0.53);
      plant.push({x,z,y:gy+4.58,sx:width+1,sy:0.19,sz:1.62,ry:phi,c:trim});
      for (const side of [-1,1]) {
        const [x,z] = at(0,side*(it.d/2+0.06));
        cornice.push({x,z,y:gy+5.24,sx:it.w+0.32,sy:0.26,sz:0.4,ry:phi,c:0x968f83});
      }
    }
    // cornice: only for legacy v1 plain boxes (v3/v4 models already have sculpted 3D parapets & tapered tops)
    if (MODELSET === 'v1') {
      cornice.push({ x: cx, y: top - 0.45, z: cz, sx: it.w + 0.9, sy: 0.9, sz: it.d + 0.9, ry: phi, c: 0x6e6c66 });
      if (it.h > 30) cornice.push({ x: cx, y: gy + 3.2, z: cz, sx: it.w + 0.5, sy: 0.6, sz: it.d + 0.5, ry: phi, c: 0x5c5a55 });
    }
    // rooftop mechanical units
    const nUnits = it.w * it.d > 400 ? 1 + Math.floor(r0 * 3) : Math.floor(r0 * 2);
    for (let k = 0; k < nUnits; k++) {
      const [x, z] = at((hash(cx + k, cz) - 0.5) * it.w * 0.6, (hash(cx, cz + k) - 0.5) * it.d * 0.6);
      plant.push({ x, y: top + 0.9, z, sx: 2.6 + r1 * 2, sy: 1.8, sz: 2 + r2 * 1.6, ry: phi, c: k % 2 ? 0x8a9096 : 0x9ea3a8 });
    }
    // elevator penthouse on mid and high rises
    if (it.h > 26) { const [x, z] = at((r1 - 0.5) * it.w * 0.4, (r2 - 0.5) * it.d * 0.4); pent.push({ x, y: top + 1.7, z, sx: it.w * 0.22, sy: 3.4, sz: it.d * 0.22, ry: phi, c: 0x9a948a }); }
    // wooden water tank on legs
    if (it.h > 18 && it.h < 75 && r0 > 0.62) {
      const [x, z] = at((r2 - 0.5) * it.w * 0.5, (r1 - 0.5) * it.d * 0.5);
      tanks.push({ x, y: top + 4.2, z, sx: 1, sy: 1, sz: 1, ry: 0, c: 0x6f4d33 });
      legs.push({ x, y: top + 1.2, z, sx: 1, sy: 1, sz: 1, ry: phi, c: 0x4a4a4e });
    }
    // radio mast with a red lamp on the tallest buildings
    if (it.h > 58) {
      const [x, z] = at((r1 - 0.5) * it.w * 0.3, (r2 - 0.5) * it.d * 0.3);
      const mh = 9 + r0 * 12;
      masts.push({ x, y: top + mh / 2 + 0.5, z, sx: 0.5, sy: mh, sz: 0.5, ry: 0, c: 0x6a6e74 });
      lamps.push({ x, y: top + mh + 0.6, z, sx: 1, sy: 1, sz: 1, ry: 0, c: 0xff3030 });
    }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const make = (geo: THREE.BufferGeometry, mat: THREE.Material, list: Inst[], shadow: boolean): void => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((t, i) => { q.setFromAxisAngle(up, t.ry); m4.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.sx, t.sy, t.sz)); im.setMatrixAt(i, m4); im.setColorAt(i, col.setHex(t.c)); });
    im.castShadow = shadow; im.receiveShadow = true; im.frustumCulled = false;
    roofGroup.add(im);
  };
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const stone = new THREE.MeshStandardMaterial({ color: 0xdedbd4, map: sharedPbrTex('tex-shared-16-concrete-weathered', 'base'), normalMap: sharedPbrTex('tex-shared-16-concrete-weathered', 'nrm'), roughnessMap: sharedPbrTex('tex-shared-16-concrete-weathered', 'rgh'), roughness: 0.90, metalness: 0 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xd8dce0, map: sharedPbrTex('tex-shared-14-steel-panel', 'base'), normalMap: sharedPbrTex('tex-shared-14-steel-panel', 'nrm'), roughnessMap: sharedPbrTex('tex-shared-14-steel-panel', 'rgh'), roughness: 0.52, metalness: 0.55 });
  make(unit, stone, cornice, true);
  make(unit, metal, plant, false);
  make(unit, stone, pent, true);
  make(new THREE.CylinderGeometry(1.9, 1.9, 3.4, 14), new THREE.MeshStandardMaterial({ color: 0xcab092, map: sharedPbrTex('tex-shared-18-timber-siding', 'base'), normalMap: sharedPbrTex('tex-shared-18-timber-siding', 'nrm'), roughness: 0.88 }), tanks, false);
  make(new THREE.BoxGeometry(2.6, 2.4, 2.6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.4, wireframe: true }), legs, false);
  make(new THREE.CylinderGeometry(0.5, 0.5, 1, 6), metal, masts, false);
  make(new THREE.SphereGeometry(0.45, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), lamps, false);
  console.log('roof details', { cornice: cornice.length, plant: plant.length, pent: pent.length, tanks: tanks.length, masts: masts.length });
  (window as any).roofCount = [cornice.length, plant.length, tanks.length, masts.length];
  addTowerGeometry(items);
  chunkInstanced(roofGroup);
}

// Tower geometry. The generic towers are plain boxes; real ones have a podium, a profile that steps in toward the top, a crown, and piers that cast shadow lines down the
// face. Added here around each tall generic building: a stone podium (the base block), four corner piers, one or two setback tiers in curtain-wall glass with a stone parapet
// at each step, so the skyline has a silhouette. Stone is mapped by world position (triplanar) so it never stretches however the box is scaled.
function stoneMaterial(): THREE.MeshStandardMaterial {
  const t = new THREE.TextureLoader().load('/games/apex/tex/bld/tex-shared-06-granite_base.jpg');
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.78, metalness: 0, color: 0xd8d4cc });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTP; varying vec3 vTN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 tpw = vec4(position, 1.0);\nmat3 tnm = mat3(modelMatrix);\n#ifdef USE_INSTANCING\ntpw = instanceMatrix * tpw;\ntnm = tnm * mat3(instanceMatrix);\n#endif\n#ifdef USE_BATCHING\ntpw = batchingMatrix * tpw;\ntnm = tnm * mat3(batchingMatrix);\n#endif\nvTP = (modelMatrix * tpw).xyz;\nvTN = tnm * normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTP; varying vec3 vTN;')
      .replace('#include <map_fragment>', `
        vec3 tw = pow(abs(normalize(vTN)), vec3(6.0)); tw /= (tw.x + tw.y + tw.z);
        vec4 tsm = texture2D(map, vTP.zy / 3.6) * tw.x + texture2D(map, vTP.xz / 3.6) * tw.y + texture2D(map, vTP.xy / 3.6) * tw.z;
        diffuseColor *= tsm;`);
  };
  m.customProgramCacheKey = () => 'tower-stone-1';
  return m;
}
function addTowerGeometry(items: CityItem[]): void {
  // v4 towers already have Plajah-modeled sculpted parapets, molded cornices, mechanical penthouses & spires (no repetitive setback boxes!)
  if (MODELSET === 'v4') return;
  type T = { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number };
  const glass: T[] = [], stone: T[] = [];
  for (const it of items) {
    if (it.kind !== 'generic' || it.h < 48 || it.w < 12 || /house|bungalow|duplex|townhouse|barn|silo|tower-rural|windmill/.test(it.slug)) continue;
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z, phi = it.rotY, c = Math.cos(phi), sn = Math.sin(phi);
    const gy = groundMin(it) - 0.35, top = gy + it.h;
    const at = (u: number, v: number): [number, number] => [cx + u * c + v * sn, cz - u * sn + v * c];
    // podium & corner piers: only for legacy v1 boxes (v3/v4 towers already have real 3D ground lobbies, doors, and sculpted piers)
    if (MODELSET === 'v1') {
      if (it.h > 60) stone.push({ x: cx, y: gy + 4.4, z: cz, sx: it.w + 1.4, sy: 8.8, sz: it.d + 1.4, ry: phi });
      if (it.h > 55) for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const [x, z] = at(u * (it.w / 2), v * (it.d / 2)); stone.push({ x, y: gy + it.h * 0.49, z, sx: 1.1, sy: it.h * 0.98, sz: 1.1, ry: phi }); }
    }
    // setback tiers in glass, each with a stone parapet
    const t1 = Math.max(7, Math.min(16, it.h * 0.13));
    glass.push({ x: cx, y: top + t1 / 2, z: cz, sx: it.w * 0.8, sy: t1, sz: it.d * 0.8, ry: phi });
    stone.push({ x: cx, y: top + t1 + 0.4, z: cz, sx: it.w * 0.8 + 0.7, sy: 0.8, sz: it.d * 0.8 + 0.7, ry: phi });
    if (it.h > 85) {
      const t2 = 8 + (it.h > 110 ? 4 : 0);
      glass.push({ x: cx, y: top + t1 + 0.8 + t2 / 2, z: cz, sx: it.w * 0.52, sy: t2, sz: it.d * 0.52, ry: phi });
      stone.push({ x: cx, y: top + t1 + 0.8 + t2 + 0.4, z: cz, sx: it.w * 0.52 + 0.6, sy: 0.8, sz: it.d * 0.52 + 0.6, ry: phi });
    }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const make = (list: T[], mat: THREE.Material): void => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, list.length);
    list.forEach((t, i) => { q.setFromAxisAngle(up, t.ry); m4.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.sx, t.sy, t.sz)); im.setMatrixAt(i, m4); });
    im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
    roofGroup.add(im);
  };
  const gm = new THREE.MeshStandardMaterial({ color: 0x25384a, roughness: 0.4, metalness: 0.6 });
  gm.name = 'tex-shared-07-glass-curtain-blue_mat';
  patchGlassInterior(gm, nightU, curtainU, sunDirU, false, apexLighting.uniforms);
  make(glass, gm);
  make(stone, stoneMaterial());
  console.log('tower geometry', { glassTiers: glass.length, stone: stone.length });
}

// ---------- city buildings ----------
interface CityItem { kind: 'hero' | 'generic'; slug: string; x: number; z: number; rotY: number; w: number; d: number; h: number; sx?: number; sy?: number; sz?: number; bx?: number; bz?: number }
const CITY_BATCH = !USE_WEBGPU && !location.search.includes('citybatch=0'); // WebGPU uses CityCellBatches / InstancedMesh (BatchedMesh loops per-instance drawIndexed without multi_draw)
let cityBatches: CityBatches | null = null;
let cityCellBatches: CityCellBatches | null = null;
let cityBroadcastLights: CityBroadcastLights | null = null;
let signatureTowers: IronportSignatureTowers | null = null;
let cityCoreReady = false;
let resolveCityCore: (() => void) | null = null;
const cityCorePromise = new Promise<void>((res) => { resolveCityCore = res; });
let cityFullyBuilt = false;
// Load focus: the start line of the circuit in focus on the map screen (focusCircuitLoad). buildCity loads the building groups nearest it first and draws them as soon
// as they are in, so the grid is built before START; cityNearReady says every group within CITY_NEAR_R of the focus is placed and drawable.
const CITY_NEAR_R = 650;
let cityFocus: { x: number; z: number; id: string } | null = null;
let cityFocusVersion = 0;
let cityNearReady = false;
let resolveFirstGrid!: () => void;
const firstGrid = new Promise<void>(resolve => { resolveFirstGrid = resolve; });
let cityFocusChanged: (() => void) | null = null;          // set by buildCity while it is loading
const cityGroup = new THREE.Group();
cityGroup.name = 'city';
scene.add(cityGroup);
// Ultra-fast 2-draw-call architectural skyline proxy for 60 FPS Map Overview mode (~55k tris instead of 95M tris at 4.9 km altitude!)
const mapSkylineGroup = new THREE.Group();
mapSkylineGroup.name = 'map-skyline';
mapSkylineGroup.visible = false;
scene.add(mapSkylineGroup);
const mapWorldProxyGroup = new THREE.Group();
mapWorldProxyGroup.name = 'map-world-proxy';
mapWorldProxyGroup.visible = false;
scene.add(mapWorldProxyGroup);
const mapRoadsGroup = new THREE.Group();
mapRoadsGroup.name = 'map-roads-overlay';
mapRoadsGroup.visible = false;
scene.add(mapRoadsGroup);

function rebuildMapRoads(): void {
  if (!meta) return;
  mapRoadsGroup.clear();
  const hwyPos: number[] = [], hwyIdx: number[] = [];
  const spinePos: number[] = [], spineIdx: number[] = [];
  const pavedPos: number[] = [], pavedIdx: number[] = [];
  const dirtPos: number[] = [], dirtIdx: number[] = [];
  const pushRibbon = (pts: number[][], width: number, lift: number, outPos: number[], outIdx: number[], ys?: number[]): void => {
    if (!pts || pts.length < 2) return;
    const base = outPos.length / 3;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      const nx = (-dz / l) * width * 0.5, nz = (dx / l) * width * 0.5;
      const y = (ys ? ys[i] : meshH(p[0], p[1])) + lift;
      outPos.push(p[0] + nx, y, p[1] + nz, p[0] - nx, y, p[1] - nz);
    }
    for (let i = 0; i < n - 1; i++) {
      const k = base + i * 2;
      outIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  };
  if (meta.freeway?.xz) {
    pushRibbon(meta.freeway.xz, 24, 1.4, hwyPos, hwyIdx);
    pushRibbon(meta.freeway.xz, 4.2, 1.75, spinePos, spineIdx);
  }
  if (meta.coastal_highway?.xz) {
    pushRibbon(meta.coastal_highway.xz, 18, 1.35, hwyPos, hwyIdx);
    pushRibbon(meta.coastal_highway.xz, 3.4, 1.7, spinePos, spineIdx);
  }
  if (shoreHw?.xz) {
    pushRibbon(shoreHw.xz, 18, 1.4, hwyPos, hwyIdx, shoreHw.y);
    pushRibbon(shoreHw.xz, 3.4, 1.75, spinePos, spineIdx, shoreHw.y);
  }
  for (const r of countryNet?.roads ?? []) {
    if (r.xz.length < 2) continue;
    if (r.kind === 'dirt') pushRibbon(r.xz, Math.max(8.5, (r.half ?? 4) * 2.1), 1.05, dirtPos, dirtIdx);
    else pushRibbon(r.xz, Math.max(11.5, (r.half ?? 5) * 2.1), 1.2, pavedPos, pavedIdx);
  }
  for (const sr of scenicData) {
    if (sr.surface === 'paved') {
      pushRibbon(sr.xz, Math.max(14, sr.half * 2.2), 1.3, hwyPos, hwyIdx, sr.y);
      pushRibbon(sr.xz, 2.8, 1.65, spinePos, spineIdx, sr.y);
    } else {
      pushRibbon(sr.xz, Math.max(10, sr.half * 2.1), 1.1, dirtPos, dirtIdx, sr.y);
    }
  }
  for (const run of streetRuns) {
    if (run.p.length < 2) continue;
    const w = run.c === 'freeway' ? 22 : run.c === 'arterial' ? 15 : 10.5;
    pushRibbon(run.p, w, 1.15, run.c === 'freeway' ? hwyPos : pavedPos, run.c === 'freeway' ? hwyIdx : pavedIdx);
  }
  const emitRoad = (pos: number[], idx: number[], color: number, name: string): void => {
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -6 });
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.frustumCulled = false;
    mapRoadsGroup.add(mesh);
  };
  emitRoad(hwyPos, hwyIdx, 0x262b34, 'map-highways');
  emitRoad(spinePos, spineIdx, 0xe8b956, 'map-highway-center');
  emitRoad(pavedPos, pavedIdx, 0x353b46, 'map-paved-roads');
  emitRoad(dirtPos, dirtIdx, 0xa89270, 'map-dirt-roads');
  mapRoadsGroup.visible = mapMode;
}
function buildMapSkyline(items: CityItem[]): void {
  mapSkylineGroup.clear();
  if (!items.length) return;
  const boxes: CityItem[] = [];
  const cyls: CityItem[] = [];
  for (const it of items) {
    if (it.kind === 'hero' && /rencen|rotunda|cylinder|silo|tank/i.test(it.slug)) cyls.push(it);
    else boxes.push(it);
  }
  const skyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.34 });
  skyMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMapW; varying vec3 vMapN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vMapN = normal;
        #ifdef USE_INSTANCING
          vMapW = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
        #else
          vMapW = (modelMatrix * vec4(position, 1.0)).xyz;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMapW; varying vec3 vMapN;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float isRoof = step(0.65, vMapN.y);
        float floorBand = 0.86 + 0.14 * step(0.38, fract(vMapW.y * 0.24));
        float hLift = mix(0.76, 1.12, clamp(vMapW.y / 95.0, 0.0, 1.0));
        diffuseColor.rgb *= mix(floorBand * hLift, 1.12, isRoof);`);
  };
  skyMat.customProgramCacheKey = () => 'map-skyline-proxy-v1';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const buildInst = (list: CityItem[], geo: THREE.BufferGeometry): void => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, skyMat, list.length);
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const h = Math.max(4, it.h * (it.sy ?? 1));
      const w = Math.max(4, it.w * (it.sx ?? 1));
      const d = Math.max(4, it.d * (it.sz ?? 1));
      const gy = groundMin(it) - 0.6;
      const cx = it.bx ?? it.x, cz = it.bz ?? it.z;
      q.setFromAxisAngle(up, it.rotY);
      pos.set(cx, gy * exag + h * 0.5, cz);
      sc.set(w, h, d);
      m4.compose(pos, q, sc);
      im.setMatrixAt(i, m4);
      const seed = Math.abs(Math.sin(cx * 0.017 + cz * 0.023));
      if (it.kind === 'hero' || h >= 42) {
        col.setRGB(0.56 + seed * 0.14, 0.66 + seed * 0.12, 0.78 + seed * 0.12); // sleek glass skyscrapers
      } else if (h >= 18) {
        col.setRGB(0.68 + seed * 0.14, 0.64 + seed * 0.11, 0.59 + seed * 0.10); // mid-rise limestone & brick blocks
      } else {
        col.setRGB(0.54 + seed * 0.14, 0.52 + seed * 0.12, 0.49 + seed * 0.10); // low-rise urban/industrial fabric
      }
      im.setColorAt(i, col);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = false;
    im.receiveShadow = false;
    im.frustumCulled = false;
    mapSkylineGroup.add(im);
  };
  buildInst(boxes, new THREE.BoxGeometry(1, 1, 1));
  buildInst(cyls, new THREE.CylinderGeometry(0.5, 0.5, 1, 16));
}
let cityItems: CityItem[] = [];
const lawnCells = new Set<number>();
const lawnCell = (x:number,z:number) => Math.floor(x/90)*65536+Math.floor(z/90);
let proceduralBlock: ProceduralBlock | null = null;
function startProceduralBlock(items: Set<CityItem>): void {
  proceduralBlock?.dispose(); proceduralBlock = null;
  buildProceduralBlock({
    renderer: renderer as unknown as THREE_GPU.WebGPURenderer, scene: scene as unknown as THREE_GPU.Scene, items, path: cityPath,
    groundAt: (it) => groundMin(it as CityItem) - 0.35, heightAt: (x, z) => Math.max(hAt(x, z) * exag, meshH(x, z)),
    onCourse: (x, z, pad) => onCourse(x, z, pad),
  }).then((b) => { proceduralBlock = b; }).catch((e) => console.error('[assetblock] failed', e));
}
const IRON_BASE = (kind: string, slug: string, v4Set: Set<string>): string => {
  if (MODELSET === 'v4' && v4Set.has(`${kind}/${slug}`)) return '/games/apex/ironport/models-v4/';
  if (MODELSET === 'v3' || MODELSET === 'v4') return '/games/apex/ironport/models-v3/';
  return '/games/apex/ironport/models/';
};

function groundMin(it: CityItem): number {
  const cx = it.bx ?? it.x, cz = it.bz ?? it.z, c = Math.cos(it.rotY), s = Math.sin(it.rotY);
  let m = 1e9;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const lx = (i / 2) * (it.w / 2 + 1), lz = (j / 2) * (it.d / 2 + 1);
    m = Math.min(m, hAt(cx + lx * c + lz * s, cz - lx * s + lz * c));
  }
  return m;
}
// AAA Building Shaders live in ./buildingShaders.ts (3D Ray-Box Interior Mapping, dielectric Fresnel glass,
// recessed stone/concrete windows + ground-floor storefronts, street-canyon vertical AO, hero facade glass detection).
const nightU = { value: 0 };
const sunDirU = { value: sunDir };
const curtainU = { value: 1 };                         // 1: 3D interior mapping & architectural glazing on towers; 0: texture only (debug A/B: window.apexTowers.set(0 | 1))
(window as unknown as { apexTowers: unknown }).apexTowers = { set: (v: number) => { curtainU.value = v; } };
// ---------- the civic riverfront on the east bank (region/civic_riverfront.json, src/civicDistrict.ts) ----------
// Built once the city's buildings are known, so nothing of it lands on downtown (downtown is not changed: its frontage only gets the promenade where free).
let civicSpots: Record<string, [number, number, number]> = {};
let civicShore: number[][] = [];
let civicNight: ((n: number) => void) | null = null;                // the civic venues' light washes and pools follow the night
/** the nearest point of a public road (the network as built: streets, collectors, arterials, lanes; not freeways, ramps or drives) or of the civic
 *  street circuit (a city street when it isn't racing) that the opera's and the marina's access roads may join */
function civicRoadNear(x: number, z: number): { x: number; z: number; half: number } | null {
  let best: { x: number; z: number; half: number } | null = null, bd = 700;
  const seg = (pts: number[][], half: number): void => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const ax = pts[i][0], az = pts[i][1], ex = pts[i + 1][0] - ax, ez = pts[i + 1][1] - az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
      const px = ax + ex * t, pz = az + ez * t, dd = Math.hypot(px - x, pz - z);
      if (dd < bd) { bd = dd; best = { x: px, z: pz, half }; }
    }
  };
  for (const r of finalRoads ?? []) if (!['freeway', 'ramp', 'highway', 'drive'].includes(r.cls)) seg(r.pts, r.half ?? ROAD_HALF[r.cls] ?? 3.6);
  const cv = (meta.circuits[CIV] as { xz?: number[][] } | undefined)?.xz; if (cv) seg(cv, 7.5);
  return best;
}
async function buildCivic(): Promise<void> {
  const plan = await fetch(BASE + 'civic_riverfront.json').then((x) => (x.ok ? x.json() : null)).catch(() => null) as CivicPlan | null;
  if (!plan) return;
  const d = buildCivicRiverfront({ plan, ground: (x, z) => meshH(x, z), water: (x, z) => hAt(x, z) < 2.5, blocked: (x, z, r) => buildingRoadBlocked(x, z, r) || insideBuilding(x, z, r), solid: (x, z, r) => insideBuilding(x, z, r), road: civicRoadNear });
  mergeByMaterial(d.group, 400);
  furnitureGroup.add(d.group);
  // the opera hall's and the marina's lots (striped bays, parked cars) and their trees (civicVenues.ts)
  if (d.lots.length) {
    const pl = buildParkingLots(d.lots, (x, z) => meshH(x, z));
    pl.group.name = 'civic-parking'; furnitureGroup.add(pl.group);
    for (const pc of pl.cars) worldPhys.addSolidBox(pc.x, pc.z, 0.96, 2.25, pc.yaw, 'car');
  }
  if (d.trees.length) {
    const tf = await mkTrees(d.trees, hAt, () => exag);
    if (USE_WEBGPU && perfTier !== 'high') tf.setQuality(perfTier === 'low' ? 0.58 : 0.76);
    scapeGroup.add(tf.group); treeFields.push(tf);
    for (const t of d.trees) worldPhys.addSolidCylinder(t[0], t[1], 0.42, 'tree');
  }
  civicNight = d.setNight;
  scheduleCullerReindex();
  civicSpots = d.spots; civicShore = plan.shore;
  (window as unknown as { civicSpots: unknown }).civicSpots = civicSpots;
  console.log('civic riverfront', JSON.stringify(d.counts));
}
// city.json (~2.4 MB) is read by the ground grading, the pads, buildCity and the town's life: one download and one parse, shared (regionJson.ts).
const cityJson = (): Promise<{ items: CityItem[] } | null> => regionJson<{ items: CityItem[] }>(BASE + 'city.json');
async function buildCity(): Promise<void> {
  const cityData = await cityJson();
  if (!cityData) return;
  // the new Ironworks runs through the old yards: a building whose footprint (w x d, the world footprint) touches its course is left out (downtown and the
  // other circuits are not touched)
  const indLine = (meta.circuits[IND] as { xz?: number[][] } | undefined)?.xz ?? [];
  const nearInd = (x: number, z: number, r: number): boolean => indLine.some((q) => (q[0] - x) ** 2 + (q[1] - z) ** 2 < r * r);   // onCourse only sees ~24 m round a point
  cityItems = cityData.items.filter((it) => {
    if (venues?.data.arena.replacesSlug && it.slug === venues.data.arena.replacesSlug) return false;   // Ironport Arena is now the enterable venue (venues/arena.ts)
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z, c = Math.cos(it.rotY), sn = Math.sin(it.rotY);
    if (airfieldBlocked(cx, cz, Math.hypot(it.w, it.d) / 2, it.h)) return false;       // nothing on the airfield or up into its approach (the hotel and farm by the runway)
    const nx = Math.max(2, Math.ceil(it.w / 5)), nz = Math.max(2, Math.ceil(it.d / 5));
    for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
      const lx = (ix / nx - 0.5) * it.w, lz = (iz / nz - 0.5) * it.d;
      const px = cx + lx * c + lz * sn, pz = cz - lx * sn + lz * c;
      if (railBlocked(px, pz)) return false;      // nor across the railway (its bed, a viaduct's piers, a cut-and-cover box's trench)
      if (onCourse(px, pz, 1.5, [IND, HARB, CIV])) return false;
    }
    // No building stands in the middle of a road, highway, freeway, arterial, trench, or bridge (historic hero ruins may abut a local city side-street terminus, never a highway/freeway)
    if (FOOT_KEEP) {
      const inset = it.kind === 'hero' ? 1.5 : 0.4;
      if (boxOnRoadFoot(cx, cz, Math.max(0.5, it.w / 2 - inset), Math.max(0.5, it.d / 2 - inset), it.rotY, 0, it.kind === 'hero')) return false;
    }
    // round the Ironworks the land was re-cut and filled for the course (its formation, the cutting under the railway): an old yard building now standing
    // across a bank (more than 3 m of fall under it, one side set into the slope) goes, and so does a farm building left in the industrial district; the
    // district's own lots (src/ironworksDistrict.ts) are laid out on level pads
    if (STEEL_ON && indLine.length && (inSteelClear(cx, cz) || (STEEL_MISFIT.test(it.slug ?? '') && nearInd(cx, cz, 450)))) return false;   // the steelworks' own ground; a hay barn or a pizza kitchen in the works
    if (nearInd(cx, cz, 220)) {
      if (/barn|silo|farm|stable|coop/i.test(it.slug ?? '')) return false;
      let lo = Infinity, hi = -Infinity;
      for (const [u, v] of [[0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) { const lx = u * it.w, lz = v * it.d, px = cx + lx * c + lz * sn, pz = cz - lx * sn + lz * c, g = Math.max(hAt(px, pz) * exag, meshH(px, pz)); lo = Math.min(lo, g); hi = Math.max(hi, g); }
      if (hi - lo > 3) return false;
    }
    return true;
  });
  // Build bespoke sculpted architectural landmarks across Downtown Ironport, Grand Circuit & Civic Riverfront Promenade,
  // clearing only generic filler boxes under their footprints while preserving every historic Detroit hero landmark!
  if (signatureTowers) { scene.remove(signatureTowers.group); signatureTowers = null; }
  const heroAvoid = cityItems
    .filter((it) => it.kind === 'hero' && it.h >= 50)
    .map((it) => ({ x: it.bx ?? it.x, z: it.bz ?? it.z, r: Math.max(it.w, it.d) * 0.55 + 12 }));
  signatureTowers = new IronportSignatureTowers({
    groundAt: (x, z) => Math.max(hAt(x, z) * exag, meshH(x, z)),
    isWater: (x, z) => hAt(x, z) < 2.0,
    onCourse: (x, z, pad) => buildingRoadBlocked(x, z, pad),
    avoidPoints: heroAvoid,
  });
  const sigPlaced = signatureTowers.placed;
  if (sigPlaced.length > 0) {
    cityItems = cityItems.filter((it) => {
      if (it.kind === 'hero') return true;
      const cx = it.bx ?? it.x, cz = it.bz ?? it.z;
      const halfSpan = Math.max(it.w, it.d) * 0.45;
      for (const p of sigPlaced) {
        if (Math.hypot(cx - p.x, cz - p.z) < p.radius + halfSpan) return false;
      }
      return true;
    });
    for (const p of sigPlaced) {
      worldPhys.addSolidCylinder(p.x, p.z, Math.max(10, p.radius * 0.50), 'pillar');
    }
    signatureTowers.group.visible = !mapMode && (document.getElementById('tBld') as HTMLInputElement).checked;
    scene.add(signatureTowers.group);
    console.log('ironport signature towers placed:', sigPlaced.length, sigPlaced.map((p) => p.id + '@(' + Math.round(p.x) + ',' + Math.round(p.z) + ')').join(', '));
  }
  lawnCells.clear();
  for (const it of cityItems) {
    if (/barn|farm|silo|rural|windmill/.test(it.slug)) continue;
    const cell=lawnCell(it.bx ?? it.x,it.bz ?? it.z);
    for(let dx=-1;dx<=1;dx++) for(let dz=-1;dz<=1;dz++) lawnCells.add(cell+dx*65536+dz);
  }
  buildCollision();
  buildCivic().catch((e) => console.error('civic riverfront failed', e));
  // Check optional Colab GPU v4 upgrade manifest (models-v4 / textures-v4 with 2K neural PBR + ORM + height + baked vertex AO).
  interface V4Manifest { version?: number; models?: string[]; textures?: string[]; ruralTextures?: string[]; hasOrm?: boolean; hasHeight?: boolean }
  const v4Man = await fetch('/games/apex/ironport/v4-manifest.json').then((r) => (r.ok ? r.json() : null)).catch(() => null) as V4Manifest | null;
  if (v4Man?.ruralTextures?.length) {
    activateRuralOmniTextures(v4Man.ruralTextures);
  }
  const v4Models = new Set<string>(v4Man?.models ?? []);
  const v4Tex = new Set<string>(v4Man?.textures ?? []);
  const v4HasOrm = v4Man?.hasOrm !== false && v4Tex.size > 0;
  const v4HasHeight = v4Man?.hasHeight !== false && v4Tex.size > 0;
  const allowMobileV4 = !IS_PHONE || mobileProfile.gpu.allowV4Buildings;
  if (!MODELSET_EXPLICIT && v4Models.size > 0 && allowMobileV4) {
    MODELSET = 'v4';
    const ms = document.getElementById('modSel') as HTMLSelectElement | null;
    if (ms) ms.value = 'v4';
  }
  if (!TEXSET_EXPLICIT && v4Tex.size > 0 && allowMobileV4) {
    TEXSET = 'v4';
    const ts = document.getElementById('texSel') as HTMLSelectElement | null;
    if (ts) ts.value = 'v4';
  }
  if (v4Models.size || v4Tex.size) {
    console.log('ironport v4 manifest:', { models: v4Models.size, textures: v4Tex.size, activeModel: MODELSET, activeTex: TEXSET, silicon: mobileProfile.siliconClass });
  }
  // Review viewer budget: Quest-tier textures (smaller), one GPU copy per shared texture, base colour only.
  const manager = new THREE.LoadingManager();
  // Rich building materials: base, normal (the bump) and roughness for every material, one GPU copy per texture.
  // Shared materials at full 1024 (2048 KTX2 on v4); hero facades at 1024 (2048 KTX2 on v4).
  // Capable mobile GPUs (Snapdragon Adreno 7xx/8xx, Immortalis, Xclipse, Apple) keep full ASTC/KTX2 normal maps!
  const lowQ = new URLSearchParams(location.search).get('lowtex');   // ?lowtex / ?lowtex=1 on, ?lowtex=0 off
  const LOW = lowQ !== null ? lowQ !== '0' : (IS_PHONE && !mobileProfile.gpu.allowNormalMaps);
  const TINY = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  // photographic 2048 sets (colour with occlusion folded in, normal and roughness at 1024) for the most-used materials: tools/prep_flow_textures.py
  const FLOW = new Set(['tex-shared-01-red-brick', 'tex-shared-04-limestone', 'tex-shared-05-white-marble', 'tex-shared-07-glass-curtain-blue', 'tex-shared-14-steel-panel', 'tex-shared-15-concrete-boardformed', 'tex-shared-16-concrete-weathered', 'tex-shared-17-white-stucco', 'tex-shared-18-timber-siding', 'tex-shared-21-corrugated-steel', 'tex-hero-01-ironport-towers',
    'tex-shared-02-weathered-brick', 'tex-shared-03-orange-brick', 'tex-shared-06-granite', 'tex-shared-08-glass-curtain-cerulean', 'tex-shared-09-glass-curtain-bronze', 'tex-shared-10-terracotta', 'tex-shared-12-bronze-metal', 'tex-shared-13-copper-roof', 'tex-shared-23-slate-roof', 'tex-shared-24-stone-rubble', 'tex-hero-31-city-hall']);
  // the glTFs point at ../../textures/<set>/<name>_<map>.png: route v4 -> textures-v4 (when present), v3 -> textures-v3, v1 -> tex/bld or textures
  manager.setURLModifier((u) => {
    const fm0 = u.match(/(tex-(?:shared|hero)-[a-z0-9-]+)_(base|nrm|rgh|orm|hgt)\.png/);
    if (!fm0) return u;
    // Neutral glass proof (2026-12-16): v4 blue curtain routes to the neutral set (no baked sky); old blue files kept, v3/v1 unchanged.
    const stem = TEXSET === 'v4' && fm0[1] === 'tex-shared-07-glass-curtain-blue' ? 'tex-shared-07-glass-curtain-neutral' : fm0[1];
    const fm = [fm0[0], stem.startsWith('tex-hero') ? 'hero-facades' : 'shared', stem, fm0[2]];
    if (LOW && fm[3] !== 'base') return TINY;
    // Skip redundant _rgh download when v4 neural _orm supplies calibrated roughness + AO + metalness directly
    if (TEXSET === 'v4' && v4HasOrm && fm[3] === 'rgh' && v4Tex.has(fm[2])) return TINY;
    if (TEXSET === 'v4' && v4Tex.has(fm[2])) return `/games/apex/ironport/textures-v4/${fm[1]}/${fm[2]}_${fm[3]}.jpg`;
    if ((TEXSET === 'v3' || TEXSET === 'v4') && !V3_HOLD.has(fm[2])) return `/games/apex/ironport/textures-v3/${fm[1]}/${fm[2]}_${fm[3]}.jpg`;
    if (FLOW.has(fm[2])) return `/games/apex/tex/bld/${fm[2]}_${fm[3]}.jpg`;
    return `/games/apex/ironport/textures/${fm[1]}/${fm[2]}_${fm[3]}.jpg`;
  });
  // Geometry-first progressive city streaming on WebGPU: GLTFLoader builds 100% of Wave 0 3D building geometry
  // immediately using 1x1 material-matched architectural placeholders (~2-3s), then streams KTX2/ASTC/BC7 albedos
  // & normals asynchronously into the ~20 shared canonical TSL materials with zero geometry reloads!
  // Enabled on mobile too so Snapdragon phones get instant Wave-0 cities (2-4s) instead of waiting on texture decodes.
  const DEFER_CITY_TEX = USE_WEBGPU && !location.search.includes('defertex=0');
  const deferredTexQueue = new Map<string, { url: string; isBase: boolean }>();
  const streamedTexDone = new Map<string, THREE.Texture>();
  const streamBindings = new Map<string, Set<{ mat: THREE.Material; slot: 'map' | 'normalMap'; refTex: THREE.Texture }>>();
  manager.addHandler(
    /tex-(shared|hero)-[a-z0-9-]+_(base|nrm|rgh|orm|hgt)\.png/,
    new GpuTextureLoader(manager, DEFER_CITY_TEX, (cacheKey, rawUrl, isBase) => {
      if (!streamedTexDone.has(cacheKey) && !deferredTexQueue.has(cacheKey)) {
        deferredTexQueue.set(cacheKey, { url: rawUrl, isBase });
      }
    }) as unknown as THREE.Loader,
  );
  const loader = new GLTFLoader(manager);
  // All 86 models used to load at once, and every one asks for its own copy of each texture: with the detailed v3/v4 models that is thousands of requests in flight and the browser
  // refuses some (net::ERR_INSUFFICIENT_RESOURCES), which left buildings out. So: a few models at a time, and the cache answers a texture a second model asks for again.
  THREE.Cache.enabled = true;
  // 8 concurrent geometry/HTTP slots saturate local/CDN fetches cleanly; pause outer Wave 12 during rural spawn/fly-in.
  let loadSlots = DEFER_CITY_TEX ? 8 : 6;
  const loadWaiters: (() => void)[] = [];
  const limited = async <T,>(f: () => Promise<T>): Promise<T> => {
    if (loadSlots > 0) loadSlots--; else await new Promise<void>((r) => loadWaiters.push(r));
    try {
      while (cityCoreReady && driving && !mapMode && driveIntro?.active) {
        await new Promise<void>((r) => setTimeout(r, 250));
      }
      return await f();
    } finally { const w = loadWaiters.shift(); if (w) w(); else loadSlots++; }
  };
  const texCache = new Map<string, THREE.Texture>();
  const swapLoader = new GpuTextureLoader(manager, false);
  const swapTex = new Map<string, Promise<THREE.Texture>>();
  const loadSwap = (name: string, suffix: 'base' | 'nrm' | 'rgh' | 'orm' | 'hgt'): Promise<THREE.Texture> => {
    const url = `${name}_${suffix}.png`;                          // the URL modifier above points it at the packed jpg/ktx2 of whichever texture set is on
    const cached = texCache.get(url);
    if (cached && !cached.userData?._isPlaceholder) return Promise.resolve(cached);
    if (!swapTex.has(url)) swapTex.set(url, limited(() => swapLoader.loadAsync(url)));
    return swapTex.get(url)!;
  };
  // Canonical GPU Texture sharing pool: prevents WebGLRenderer from allocating 1,000+ duplicate Texture2D objects per variant/clone!
  const sharedTexPool = new Map<string, THREE.Texture>();
  const getSharedTex = (baseTx: THREE.Texture, ref: THREE.Texture, srcKey: string, cs: string): THREE.Texture => {
    const isComp = (baseTx as THREE.CompressedTexture).isCompressedTexture === true;
    const fy = isComp ? baseTx.flipY : ref.flipY;
    const key = `${srcKey}|${ref.wrapS}|${ref.wrapT}|${ref.repeat.x.toFixed(2)},${ref.repeat.y.toFixed(2)}|${ref.offset.x.toFixed(2)},${ref.offset.y.toFixed(2)}|${ref.rotation.toFixed(2)}|${fy ? 1 : 0}|${cs}`;
    let tx = sharedTexPool.get(key);
    if (!tx) {
      const sameProps = baseTx.wrapS === ref.wrapS && baseTx.wrapT === ref.wrapT
        && baseTx.repeat.equals(ref.repeat) && baseTx.offset.equals(ref.offset)
        && baseTx.rotation === ref.rotation && baseTx.colorSpace === cs && (isComp || baseTx.flipY === ref.flipY);
      if (sameProps && !baseTx.userData._pooled) {
        tx = baseTx;
        tx.userData._pooled = true;
      } else {
        tx = baseTx.clone();
        if (!isComp) tx.flipY = ref.flipY;
        tx.wrapS = ref.wrapS; tx.wrapT = ref.wrapT; tx.repeat.copy(ref.repeat); tx.offset.copy(ref.offset); tx.rotation = ref.rotation; tx.center.copy(ref.center);
        tx.colorSpace = cs;
        if (!isComp && !tx.image) { tx.version = 0; if (tx.source) tx.source.version = 0; }
        else if (!isComp && (baseTx.flipY !== ref.flipY || baseTx.colorSpace !== cs)) tx.needsUpdate = true;
      }
      tx.userData.srcKey = srcKey;
      tx.anisotropy = Math.min(4, ref.anisotropy || 4);
      sharedTexPool.set(key, tx);
    }
    return tx;
  };
  const loadV4Extras = async (mat: THREE.MeshStandardMaterial): Promise<FacadeV4Maps | undefined> => {
    // On WebGPU mid/low integrated GPUs (unified RAM/VRAM), skip extra 2K _orm & _hgt maps (~1.5 GB VRAM saved, keeps full v4 2K albedo + Marigold normal maps!)
    if (LOW || TEXSET !== 'v4' || !mat.map || /glass/i.test(mat.name) || (USE_WEBGPU && perfTier !== 'high')) return undefined;
    const stem = mat.name.replace(/_mat.*$/, '');
    if (!v4Tex.has(stem)) return undefined;
    // World-projected surfaces do not sample the height atlas.
    const tileName = /tex-shared-\d+-([a-z-]+)/.exec(stem)?.[1];
    const skipHeight = USE_WEBGPU && HERO.tex && !!tileName && !!HERO_TILE_M[tileName];
    const [ormBase, hgtBase] = await Promise.all([
      v4HasOrm ? loadSwap(stem, 'orm').catch(() => null) : Promise.resolve(null),
      v4HasHeight && !skipHeight ? loadSwap(stem, 'hgt').catch(() => null) : Promise.resolve(null),
    ]);
    if (!ormBase && !hgtBase) return undefined;
    return {
      ormMap: ormBase ? getSharedTex(ormBase, mat.map, `${stem}_orm.png`, THREE.NoColorSpace) : null,
      heightMap: hgtBase ? getSharedTex(hgtBase, mat.map, `${stem}_hgt.png`, THREE.NoColorSpace) : null,
      parallaxDepth: /hero/i.test(mat.name) ? 0.28 : 0.16,
    };
  };
  // Both ordinary materials and TSL materials must replace deferred placeholders,
  // including when the texture arrives before its district finishes loading.
  const bindCityMap = (target: THREE.Material, src: THREE.Texture | null, slot: 'map' | 'normalMap') => {
    if (!DEFER_CITY_TEX || !src?.userData._isPlaceholder) return;
    const key = src.userData.srcKey as string;
    const ready = streamedTexDone.get(key);
    if (ready) {
      const tx = getSharedTex(ready, src, key, slot === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace);
      const apply = slot === 'map' ? target.userData.__setStreamedAlbedo : target.userData.__setStreamedNormal;
      if (apply) apply(tx);
      else { (target as THREE.MeshStandardMaterial)[slot] = tx; target.needsUpdate = true; }
      return;
    }
    let pending = streamBindings.get(key);
    if (!pending) { pending = new Set(); streamBindings.set(key, pending); }
    pending.add({ mat: target, slot, refTex: src });
  };
  const webgpuGlassCache = new Map<string, THREE.Material>();
  const webgpuFacadeCache = new Map<string, THREE.Material>();
  const finishMat = (mat: THREE.MeshStandardMaterial, v4Maps?: FacadeV4Maps, hasVtxColors = false): THREE.Material => {
    if (USE_WEBGPU && tslRegionCtx) {
      if (/glass/i.test(mat.name)) {
        const tint = /bronze/i.test(mat.name) ? 'bronze' : /cerulean/i.test(mat.name) ? 'cerulean' : 'blue';
        let gm = webgpuGlassCache.get(tint);
        if (!gm) {
          // Always use the sky-mirror architectural TSL glass shader (only 3 shared materials across the whole city!)
          gm = createApexGlassTslMaterial({ cityHeight: true, tint, leanMobile: perfTier !== 'high' || mobileProfile.isMobile, shared: tslRegionCtx.shared, gi: tslRegionCtx.gi }) as unknown as THREE.Material;
          gm.name = 'glass_' + tint;
          webgpuGlassCache.set(tint, gm);
        }
        return gm;
      }
      if (mat.map && !LOW) {
        const isHero = /hero/i.test(mat.name);
        const vtx = hasVtxColors || Boolean(mat.vertexColors);
        // Keep full rich TSL facade lighting (2K albedo + Marigold normal relief + CUDA vertex AO + canyon AO + mortar AO + hero sky-mirror glass + Playkit SH9 GI bounce)
        // on ALL tiers, deduplicated into ~18 shared canonical materials (skipping only heavy 2-tap height parallax & per-pixel GI micro-noise on mid/low iGPUs)!
        const useHeight = perfTier === 'high' ? (v4Maps?.heightMap ?? null) : null;
        const tintHex = (isHero || perfTier === 'high') ? (mat.color?.getHex() ?? 0xffffff) : 0xffffff;
        // hero tex: shared masonry/render sets at their real-world size on repeating maps (glass, metal and hero facades keep their own UVs)
        const setName = /tex-shared-\d+-([a-z-]+)/.exec(`${mat.map.userData?.srcKey ?? ''} ${mat.map.name ?? ''} ${mat.name}`)?.[1] ?? '';
        const repeats = mat.map.wrapS === THREE.RepeatWrapping && mat.map.wrapT === THREE.RepeatWrapping;
        const worldTileM = !isHero && HERO.tex && (perfTier === 'high' || repeats) ? HERO_TILE_M[setName] : undefined;
        const mKey = [
          mat.map.userData?.srcKey ?? mat.map.uuid,
          mat.normalMap?.userData?.srcKey ?? '-',
          v4Maps?.ormMap?.userData?.srcKey ?? '-',
          useHeight?.userData?.srcKey ?? '-',
          isHero ? 1 : 0,
          vtx ? 1 : 0,
          tintHex.toString(16),
          perfTier === 'high' ? 'H' : 'L',
          worldTileM ?? '-',
          /12-bronze|14-steel|21-corrugated|13-copper/.test(mat.name) ? 'M' : 'S',
        ].join('|');
        let fm = webgpuFacadeCache.get(mKey);
        if (!fm) {
          fm = createApexFacadeTslMaterial({
            cityHeight: true,
            map: mat.map,
            normalMap: mat.normalMap,
            ormMap: v4Maps?.ormMap ?? null,
            heightMap: useHeight,
            isHero,
            vertexColors: vtx,
            tintHex,
            worldTileM,
            metalTrim: /12-bronze|14-steel|21-corrugated|13-copper/.test(mat.name),
            leanGi: perfTier !== 'high',
            shared: tslRegionCtx.shared,
            gi: tslRegionCtx.gi,
          }) as unknown as THREE.Material;
          fm.name = mat.name;
          webgpuFacadeCache.set(mKey, fm);
          bindCityMap(fm, mat.map, 'map');
          bindCityMap(fm, mat.normalMap, 'normalMap');
        }
        return fm;
      }
      // Deduplicate untextured trim/roof MeshStandardMaterials into canonical shared instances so CityCellBatches merges them cleanly
      const vtx = hasVtxColors || Boolean(mat.vertexColors);
      const colHex = (mat.color?.getHex() ?? 0xffffff).toString(16);
      const rQ = Math.round(mat.roughness * 10);
      const mQ = Math.round(mat.metalness * 10);
      const sKey = `plain|${mat.map?.userData?.srcKey ?? mat.map?.uuid ?? "-"}|${colHex}|${rQ}|${mQ}|${vtx ? 1 : 0}|${mat.side}`;
      let sm = webgpuFacadeCache.get(sKey);
      if (!sm) {
        mat.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
        mat.vertexColors = vtx;
        bindCityMap(mat, mat.map, 'map');
        webgpuFacadeCache.set(sKey, mat);
        sm = mat;
      }
      return sm;
    }
    // Reset onBeforeCompile before patching so cloned variant materials never stack duplicate shader passes
    mat.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
    const isDetailed = MODELSET === 'v3' || MODELSET === 'v4';
    if (/glass/i.test(mat.name)) {
      patchGlassInterior(mat, nightU, curtainU, sunDirU, isDetailed, apexLighting.uniforms);
      mat.needsUpdate = true;
      return mat;
    }
    const isHero = /hero/i.test(mat.name);
    // Only synthesize procedural punched windows on legacy windowless v1 boxes — v3/v4 models already have real 3D recessed windows & frames!
    const isPunched = !isDetailed && /06-granite|04-limestone|16-concrete|15-concrete|17-white-stucco/.test(mat.name) && !!mat.map;
    const isMetalTrim = /12-bronze|14-steel|21-corrugated|13-copper/.test(mat.name);
    const hasV4 = !!(v4Maps?.ormMap || v4Maps?.heightMap);
    // Drop redundant roughnessMap/metalnessMap when v4 ORM provides all three channels in one fetch
    if (v4Maps?.ormMap) {
      mat.roughnessMap = null;
      mat.metalnessMap = null;
    }
    if (mat.normalMap) {
      const nScale = hasV4 ? (isHero ? 1.55 : 1.75) : (isHero ? 2.2 : 2.6);
      mat.normalScale.set(nScale, nScale);
    }
    mat.envMapIntensity = (isHero || isPunched) ? 1.95 : isMetalTrim ? 1.75 : 1.1;
    if (mat.map && mat.normalMap && !LOW) patchFacadeMasonry(mat, isHero, wetU, nightU, sunDirU, v4Maps, apexLighting.uniforms);
    if (isPunched) patchPunchedInterior(mat, nightU, curtainU, sunDirU);
    mat.needsUpdate = true;
    return mat;
  };
  const protos = new Map<string, Promise<THREE.Object3D | null>>();
  const load = (kind: string, slug: string): Promise<THREE.Object3D | null> => {
    const key = kind + '/' + slug;
    if (!protos.has(key)) {
      protos.set(key, limited(() => loader.loadAsync(`${IRON_BASE(kind, slug, v4Models)}${kind}/${slug}_lod0.gltf`)).then(async (g) => {
        const json = g.parser.json as { textures?: { source: number }[]; images?: { uri?: string }[] };
        const matJobs: Promise<void>[] = [];
        if (USE_WEBGPU) sanitizeObjectForWebGPU(g.scene);
        g.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const hasVtxCol = Boolean(m.geometry?.getAttribute?.('color'));
          const isArr = Array.isArray(m.material);
          const mats = (isArr ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
          const outMats: THREE.Material[] = [...mats];
          mats.forEach((mat, mi) => {
            if (LOW) { if (mat.normalMap) { mat.normalMap.dispose(); mat.normalMap = null; } if (mat.roughnessMap) { mat.roughnessMap.dispose(); mat.roughnessMap = null; } }
            for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
              const tx = mat[k] as THREE.Texture | null;
              if (!tx) continue;
              const assoc = g.parser.associations.get(tx) as { textures?: number } | undefined;
              const uri = assoc?.textures != null ? json.images?.[json.textures?.[assoc.textures]?.source ?? -1]?.uri : undefined;
              if (!uri) continue;
              // Canonicalize by basename so bare 'tex-shared-*.png' and '../../textures/shared/tex-shared-*.png' share ONE GPU texture!
              const cacheKey = uri.split('/').pop() ?? uri;
              const have = texCache.get(cacheKey);
              if (have && have !== tx) { if (!tx.userData?._sharedTiny) tx.dispose(); (mat as any)[k] = have; } else { tx.userData.srcKey = cacheKey; texCache.set(cacheKey, tx); }
            }
            matJobs.push(loadV4Extras(mat).then((v4m) => {
              const finalM = finishMat(mat, v4m, hasVtxCol);
              outMats[mi] = finalM;
              m.material = isArr ? outMats : outMats[0];
            }));
          });
        });
        await Promise.all(matJobs);
        return g.scene;
      }).catch((e) => { console.warn('model failed', key, e); return null; }));
    }
    return protos.get(key)!;
  };
  // Variants. generic_variants.json gives every generic building six material schemes (facade, trim, roof): the same form in brick or limestone, blue or bronze glass.
  // Each placed building takes one by a hash of where it stands (the first, the original, most often), so a street of one design no longer looks copied.
  interface Scheme { facade: string; trim: string; roof: string }
  let variantTypes: Record<string, { schemes: Scheme[] }> = {};
  try { variantTypes = ((await (await fetch(BASE + 'generic_variants.json')).json()) as { types: typeof variantTypes }).types; } catch { /* no variants: every building keeps its own materials */ }
  const variantOf = (it: CityItem): number => {
    if (location.search.includes('variants=0') || it.kind !== 'generic' || !variantTypes[it.slug]?.schemes?.length) return 0;     // ?variants=0: every building keeps its own materials
    // On WebGPU mid/low iGPUs (without BatchedMesh multi_draw), keep 1 canonical scheme per generic building type (cuts city draw calls in half!)
    if (USE_WEBGPU && perfTier !== 'high') return 0;
    const rawN = variantTypes[it.slug].schemes.length;
    const n = rawN;
    if (n <= 1) return 0;
    const t = Math.sin(it.x * 12.9898 + it.z * 78.233 + it.rotY * 3.1) * 43758.5453;
    const u = t - Math.floor(t);
    return u < 0.34 ? 0 : 1 + Math.min(n - 2, Math.floor(((u - 0.34) / 0.66) * (n - 1)));
  };
  const vprotos = new Map<string, Promise<THREE.Object3D | null>>();
  const variantProto = (kind: string, slug: string, v: number): Promise<THREE.Object3D | null> => {
    if (v === 0) return load(kind, slug);
    const key = `${kind}/${slug}#${v}`;
    if (!vprotos.has(key)) vprotos.set(key, (async () => {
      const base = await load(kind, slug);
      if (!base) return null;
      const schemes = variantTypes[slug].schemes, d = schemes[0], t = schemes[v];
      const map = new Map<string, string>();
      for (const role of ['facade', 'trim', 'roof'] as const) if (d[role] && t[role] && d[role] !== t[role] && !map.has(d[role])) map.set(d[role], t[role]);
      const clone = base.clone(true);
      const made = new Map<THREE.Material, THREE.Material>();
      const jobs: Promise<void>[] = [];
      clone.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const swap = (mat: THREE.MeshStandardMaterial): THREE.Material => {
          const stem = mat.name.replace(/_mat.*$/, '');
          const to = map.get(stem);
          if (!to) return mat;
          if (made.has(mat)) return made.get(mat)!;
          const nm = mat.clone();
          nm.name = to + '_mat';
          made.set(mat, nm);
          const set = async (k: 'map' | 'normalMap' | 'roughnessMap', suffix: 'base' | 'nrm' | 'rgh'): Promise<void> => {
            if (suffix === 'rgh' && TEXSET === 'v4' && v4HasOrm && v4Tex.has(to)) { nm.roughnessMap = null; return; }
            const old = mat[k] as THREE.Texture | null;
            if (!old) return;
            const baseTx = await loadSwap(to, suffix);
            nm[k] = getSharedTex(baseTx, old, `${to}_${suffix}.png`, old.colorSpace);
          };
          jobs.push((async () => {
            await Promise.all([set('map', 'base'), set('normalMap', 'nrm'), set('roughnessMap', 'rgh')]);
            const v4m = await loadV4Extras(nm as THREE.MeshStandardMaterial);
            const finalM = finishMat(nm as THREE.MeshStandardMaterial, v4m, Boolean(m.geometry?.getAttribute?.('color')));
            if (finalM !== nm) {
              made.set(mat, finalM);
              if (Array.isArray(m.material)) {
                m.material = m.material.map((xm) => (xm === nm ? finalM : xm));
              } else if (m.material === nm) {
                m.material = finalM;
              }
            }
          })());
          return nm;
        };
        m.material = Array.isArray(m.material) ? m.material.map((x) => swap(x as THREE.MeshStandardMaterial)) : swap(m.material as THREE.MeshStandardMaterial);
      });
      await Promise.all(jobs);
      return clone;
    })().catch((e) => { console.warn('variant failed', key, e); return load(kind, slug); }));
    return vprotos.get(key)!;
  };
  // One InstancedMesh per mesh node of each model: thousands of buildings in a few hundred draw calls.
  const groups = new Map<string, CityItem[]>();
  // ?assetblock=1: a stretch of the Grand Circuit is drawn by the home-grown asset pipeline instead (proceduralBlock.ts)
  const procItems = USE_WEBGPU ? pickProceduralItems(cityItems, cityPath) : new Set<CityItem>();
  if (procItems.size) startProceduralBlock(procItems);
  for (const it of cityItems) {
    if (procItems.has(it)) continue;
    const key = it.kind + '/' + it.slug + '#' + variantOf(it);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(it);
  }
  cityGroup.clear();
  buildMapSkyline(cityItems);
  const showBuildings = (document.getElementById('tBld') as HTMLInputElement).checked;
  cityGroup.visible = !mapMode && showBuildings;
  mapSkylineGroup.visible = mapMode && showBuildings;
  cityVisibility.batches = [];
  cityBatches?.dispose(); cityBatches = null;
  cityCellBatches?.dispose(); cityCellBatches = null;
  cityCoreReady = false;
  cityFullyBuilt = false;
  const CITY_CELLS = USE_WEBGPU && (fastHigh || perfTier !== 'high') && !location.search.includes('citycells=0');
  if (CITY_BATCH) {
    cityBatches = new CityBatches([]);
    cityGroup.add(cityBatches.group);
  } else if (CITY_CELLS) {
    cityCellBatches = new CityCellBatches();
    cityGroup.add(cityCellBatches.group);
  }
  // Priority-sort building groups so ALL Downtown + Ironport Grand Circuit corridor landmarks & blocks
  // load in Wave 0 before Lap 1 — zero pop-in along any straight or waterfront turn!
  const DT_X = 5250, DT_Z = 1450;
  const circuitSamples: Array<[number, number]> = [];
  for (let i = 0; i < cityPath.length; i += 6) circuitSamples.push([cityPath[i].x, cityPath[i].z]);
  const groupPri = (key: string, items: CityItem[]): number => {
    if (key.startsWith('hero/')) return 0;
    let bestD = Infinity, bestCircuitD2 = Infinity, maxH = 0;
    for (const it of items) {
      const ix = it.bx ?? it.x, iz = it.bz ?? it.z;
      const d = Math.hypot(ix - DT_X, iz - DT_Z);
      if (d < bestD) bestD = d;
      if (it.h > maxH) maxH = it.h;
      for (let k = 0; k < circuitSamples.length; k++) {
        const dx = ix - circuitSamples[k][0], dz = iz - circuitSamples[k][1];
        const d2 = dx * dx + dz * dz;
        if (d2 < bestCircuitD2) bestCircuitD2 = d2;
      }
    }
    if (bestD < 1450 || bestCircuitD2 < 850 * 850 || maxH >= 22) return 0;
    if (bestD < 2700) return 1;
    return 2;
  };
  const allEntries = [...groups.entries()].map(([key, items]) => ({ key, items, pri: groupPri(key, items), xz: items.map((it) => [it.bx ?? it.x, it.bz ?? it.z] as [number, number]) }));
  type CityEntry = (typeof allEntries)[number];

  let done = 0;
  const loadGroupInto = async (entry: { key: string; items: CityItem[] }, outParts: CityPart[]): Promise<void> => {
    const { key, items } = entry;
    const [kind, rest] = key.split('/');
    const [slug, vs] = rest.split('#');
    const proto = await variantProto(kind, slug, Number(vs));
    if (!proto) return;
    proto.updateMatrixWorld(true);
    // On WebGPU mid/low iGPUs, strip tiny generic sub-meshes & __v4_* micro-trims BEFORE merging each building prototype by material
    // — collapses 15-30 separate GLTF mesh nodes per generic AND hero skyscraper down to 4-6 clean InstancedMeshes!
    if (USE_WEBGPU && perfTier !== 'high' && !proto.userData._mergedByMat) {
      const drop: THREE.Mesh[] = [];
      const closeTrim: THREE.Mesh[] = [];
      proto.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        if (kind === 'hero' && CITY_CELLS && /__v4_/.test(m.name)) { closeTrim.push(m); return; }
        if (/^.*__v4_/.test(m.name) || (kind === 'generic' && (m.geometry.boundingSphere?.radius ?? 5) < 2.8)) drop.push(m);
      });
      for (const trim of closeTrim) trim.removeFromParent();
      for (const d of drop) { d.parent?.remove(d); d.geometry.dispose(); }
      mergeByMaterial(proto);
      for (const trim of closeTrim) proto.add(trim);
      proto.userData._mergedByMat = true;
      proto.updateMatrixWorld(true);
    }
    const meshes: THREE.Mesh[] = [];
    proto.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    const place = new THREE.Matrix4(), rotM = new THREE.Matrix4(), scM = new THREE.Matrix4();
    // Grounding and placement are shared by every mesh part of this building.
    const placements = items.map((it) => {
      const gy = groundMin(it) - 0.35;
      rotM.makeRotationY(it.rotY);
      return place.makeTranslation(it.x, gy * exag, it.z).multiply(rotM).multiply(scM.makeScale(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1)).clone();
    });
    for (const m of meshes) {
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const isV4Micro = /__v4_/.test(m.name);
      // On WebGPU mid/low iGPUs, skip __v4_* micro-trim & tiny (< 2.8 m) generic sub-meshes that multiply draw calls without changing silhouette
      if (USE_WEBGPU && perfTier !== 'high' && ((isV4Micro && !(kind === 'hero' && CITY_CELLS)) || (kind === 'generic' && (m.geometry.boundingSphere?.radius ?? 5) < 2.8))) continue;
      const transforms = placements.map((placement) => placement.clone().multiply(m.matrixWorld));
      const isHeroRelief = kind === 'hero' && /_front$/i.test(m.name);
      const bRad = m.geometry.boundingSphere?.radius ?? 5;
      // Main building shells cast exact macro shadows; on iGPU mid/low only hero landmarks & tall buildings (>= 12 m radius) cast shadows to cut shadow-pass spikes!
      const castShadow = !isV4Micro && !isHeroRelief && ((USE_WEBGPU && perfTier !== 'high') ? (kind === 'hero' || bRad >= 12) : bRad >= 4.5);
      // Batch generic buildings AND shared-material hero sub-meshes (glass, trims, __v4_* cornices/pilasters, roofs)
      // into CityBatches to eliminate ~280 redundant 1-instance hero draws! Keep hero-unique facades & central-station unbatched.
      const matName = ((m.material as THREE.Material)?.name ?? '');
      const canBatchHeroShared = kind === 'hero' && slug !== 'central-station' && !/hero/i.test(matName);
      if ((CITY_BATCH && (kind !== 'hero' || canBatchHeroShared)) || CITY_CELLS) {
        // Cull v4 micro-trims (cornices, pilasters, eaves, chimneys) cleanly beyond 145 m so close-up 3D stays full detail while distant skyline stays lean
        outParts.push({ geometry: m.geometry, material: m.material as THREE.Material, transforms, castShadow, maxDist: isV4Micro ? 145 : undefined });
        continue;
      }
      if (USE_WEBGPU && !m.geometry.hasAttribute('cityHeight')) {
        const pos = m.geometry.getAttribute('position');
        // facade tint/age seed packed into cityHeight (see cityBatch.ts), constant per model on these instanced parts
        let h = 7; for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        const seedOff = (h % CITY_SEED_LEVELS) * CITY_SEED_STEP;
        m.geometry.setAttribute('cityHeight', new THREE.BufferAttribute(Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i) + seedOff), 1));
      }
      const batch = new InstanceVisibility(m.geometry, m.material, transforms);
      batch.mesh.name = `${kind}/${slug}:${m.name || 'm'}`;
      if (!castShadow) batch.mesh.castShadow = false;
      if (isV4Micro) batch.maxDist = 175;
      cityVisibility.batches.push(batch);
      cityGroup.add(batch.mesh);
    }
    done += items.length;
  };

  // Progressive 2K BC7/JPG texture streamer: upgrades placeholder textures in-place on the ~20 canonical shared TSL materials
  // with ZERO shader recompile and ZERO geometry/CityCellBatches rebuild!
  let streamRunning = false;
  const streamCityTextures = async (): Promise<void> => {
    if (!DEFER_CITY_TEX || streamRunning || deferredTexQueue.size === 0) return;
    streamRunning = true;
    try {
      await Promise.race([ktxReadyPromise, new Promise<void>((r) => setTimeout(r, 400))]);
      const tStart = performance.now();
      let streamedCount = 0;
      while (deferredTexQueue.size > 0) {
        // 12-17 perf: on lean tiers a race away from the city (cliff, rally, mountains) does not upgrade city textures mid-lap: a swap that
        // falls back to needsUpdate rebuilds the material's shader on the frame it lands (~30 ms on an iGPU CPU); the city circuits keep streaming
        while (USE_WEBGPU && (fastHigh || perfTier !== 'high') && driving && driving.lock <= 0 && driving.circuitId !== 'free' &&
          driving.circuitId !== 'ironport_grand_circuit' && driving.circuitId !== IND && driving.circuitId !== CIV && driving.circuitId !== HARB) await new Promise<void>((r) => setTimeout(r, 1000));
        const batch = [...deferredTexQueue.entries()].sort((a, b) => {
          // Priority 0: shared & hero _base albedos FIRST so buildings look photoreal right away; _nrm Marigold normals SECOND
          if (a[1].isBase !== b[1].isBase) return a[1].isBase ? -1 : 1;
          const aShared = a[0].startsWith('tex-shared-') ? 0 : 1;
          const bShared = b[0].startsWith('tex-shared-') ? 0 : 1;
          return aShared - bShared;
        });
        for (const [ck] of batch) deferredTexQueue.delete(ck);
        const conc = driving ? 2 : 6;
        await runWithConcurrency(batch, conc, async ([cacheKey, item]) => {
          if (streamedTexDone.has(cacheKey)) return;
          try {
            const loaded = await swapLoader.loadAsync(item.url);
            loaded.userData.srcKey = cacheKey;
            streamedTexDone.set(cacheKey, loaded);
            const bindings = streamBindings.get(cacheKey);
            if (bindings) {
              for (const b of bindings) {
                const cs = b.slot === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
                const tx = getSharedTex(loaded, b.refTex, cacheKey, cs);
                texCache.set(cacheKey, tx);
                if (b.slot === 'map') {
                  const fn = b.mat.userData.__setStreamedAlbedo as ((t: THREE.Texture) => void) | undefined;
                  if (fn) fn(tx);
                  else { (b.mat as THREE.MeshStandardMaterial).map = tx; b.mat.needsUpdate = true; }
                } else {
                  const fn = b.mat.userData.__setStreamedNormal as ((t: THREE.Texture) => void) | undefined;
                  if (fn) fn(tx);
                  else { (b.mat as THREE.MeshStandardMaterial).normalMap = tx; b.mat.needsUpdate = true; }
                }
              }
              streamBindings.delete(cacheKey);
            } else {
              texCache.set(cacheKey, loaded);
            }
            streamedCount++;
            if (driving) await new Promise<void>((r) => requestAnimationFrame(() => r()));
          } catch { /* keep architectural color placeholder if a single texture fails */ }
        });
      }
      if (streamedCount > 0) {
        console.log(`[apex-stream] streamed ${streamedCount} 2K city textures in ${Math.round(performance.now() - tStart)} ms`);
      }
    } finally {
      streamRunning = false;
    }
  };

  // Quietly pre-compile the ~20 canonical shared Downtown building & glass WebGPU pipelines in tiny slices (3/frame)
  // while browsing the Map Overview so the menu never freezes AND clicking START has zero WGSL compile stall!
  let cityPipelinesWarmed = false;
  const warmWebGpuCityPipelines = async (): Promise<void> => {
    if (!USE_WEBGPU || !webgpuReady || cityPipelinesWarmed || driving) return;
    cityPipelinesWarmed = true;
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    if (driving) return;
    const t0 = performance.now();
    const geoPlain = new THREE.PlaneGeometry(0.1, 0.1);
    const geoVtx = new THREE.PlaneGeometry(0.1, 0.1);
    const vc = geoVtx.getAttribute('position').count;
    for (const geo of [geoPlain, geoVtx]) geo.setAttribute('cityHeight', new THREE.BufferAttribute(new Float32Array(vc), 1));
    geoVtx.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vc * 3).fill(1), 3));
    const seen = new Set<THREE.Material>();
    const mats: THREE.Material[] = [];
    for (const m of [...webgpuGlassCache.values(), ...webgpuFacadeCache.values()]) {
      if (seen.has(m)) continue;
      seen.add(m);
      mats.push(m);
    }
    const ca = (renderer as unknown as { compileAsync?: (o: THREE.Object3D, c: THREE.Camera, ts?: THREE.Scene) => Promise<void> }).compileAsync;
    let warmed = 0;
    try {
      if (typeof ca === 'function' && mats.length > 0) {
        const SLICE = 3;
        for (let i = 0; i < mats.length; i += SLICE) {
          if (driving) break;
          const probe = new THREE.Group();
          for (const m of mats.slice(i, i + SLICE)) {
            const pm = new THREE.Mesh((m as THREE.MeshStandardMaterial).vertexColors ? geoVtx : geoPlain, m);
            pm.frustumCulled = false;
            pm.castShadow = false;
            pm.receiveShadow = true;
            probe.add(pm);
          }
          await ca.call(renderer, probe, camera, scene);
          warmed += probe.children.length;
          // Yield a frame between slices so mouse hovers and card scrolling stay 60 FPS on the menu
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }
        if (warmed > 0) console.log(`[apex-webgpu] pre-warmed ${warmed} shared city pipelines in ${Math.round(performance.now() - t0)} ms`);
      }
    } catch (err) {
      console.warn('[apex-webgpu] city pipeline pre-warm skipped:', err);
    } finally {
      geoPlain.dispose();
      geoVtx.dispose();
    }
  };

  // Wave 0: Downtown + Grand Circuit Hero Landmarks & Tall/Corridor Generics -> geometry placed IMMEDIATELY during Map boot!
  // With DEFER_CITY_TEX + 520 m cells + 36 ms boot slice budget, ALL Wave 0 3D geometry finishes in ~2-3s before Map menu fades in,
  // and keeps Downtown city draws lean (~50-65 draws instead of 195!) out to 720 m view distance!
  // One building group that throws (a phone out of memory mid-merge, a bad model) used to reject the whole wave, and buildCity with it: every building
  // was left out while the rest of the world loaded. Skip just that group and keep going.
  let groupFails = 0;
  const loadGroupSafe = async (entry: { key: string; items: CityItem[] }, outParts: CityPart[]): Promise<void> => {
    try { await loadGroupInto(entry, outParts); }
    catch (e) { groupFails++; if (groupFails <= 5) console.warn('city group skipped', entry.key, e); }
  };
  const wave0T0 = performance.now();
  const wave0Conc = mobileProfile.isMobile ? mobileProfile.cpu.assetFetchConcurrency : (USE_WEBGPU ? 4 : 6);
  const wave1Conc = (USE_WEBGPU && (fastHigh || perfTier !== 'high')) ? 2 : (driving ? 4 : 6);
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  // One queue for every building group, picked nearest-first: the groups within CITY_NEAR_R of the focused circuit's start line (cityFocus), then the rest of the
  // downtown core (wave 0), then the outer city (waves 1-2). Batched parts are drawn in a few flushes (the start line's groups, the core, the rest) instead of all
  // at once at the end of the core, which held every building back until the whole core was in: the grid stood empty until the player was well into the lap.
  if (!cityFocus) {
    const s = circuitStartXZ('ironport_grand_circuit');
    if (s) { cityFocus = { x: s.p[0], z: s.p[1], id: 'ironport_grand_circuit' }; cityFocusVersion++; }
  }
  const queue = allEntries.slice();
  const inFlight = new Set<CityEntry>();
  let pending: { parts: CityPart[]; entries: CityEntry[] } = { parts: [], entries: [] };
  const unflushed = new Set<CityEntry>();
  let flushChain: Promise<void> = Promise.resolve();
  const flushParts = (): Promise<void> => {
    const batch = pending;
    pending = { parts: [], entries: [] };
    if (!batch.parts.length) { for (const e of batch.entries) unflushed.delete(e); return flushChain; }
    flushChain = flushChain.then(async () => {
      try {
        if (CITY_BATCH && cityBatches) {
          await cityBatches.appendPartsSliced(batch.parts, driving ? mobileProfile.cpu.liveSliceMs : (mobileProfile.isMobile ? mobileProfile.cpu.bootSliceMs : 8));
        } else if (CITY_CELLS && cityCellBatches) {
          const cellSz = mobileProfile.isMobile ? mobileProfile.memory.cityCellSizeM : 520;
          const cellMaxV = mobileProfile.isMobile ? mobileProfile.memory.cityCellMaxVerts : 140000;
          const bootSlice = mobileProfile.isMobile ? mobileProfile.cpu.bootSliceMs : bootDismissed ? 4 : 10;
          await cityCellBatches.appendPartsSliced(batch.parts, cellSz, cellMaxV, driving ? mobileProfile.cpu.liveSliceMs : bootSlice);
        }
      } catch (e) { console.error('city batching failed', e); }
      for (const e of batch.entries) unflushed.delete(e);
    });
    return flushChain;
  };
  // distance from the focus to a group's nearest building, cached per focus
  let distVer = -1;
  const distCache = new Map<CityEntry, number>();
  const focusD = (e: CityEntry): number => {
    if (distVer !== cityFocusVersion) { distCache.clear(); distVer = cityFocusVersion; }
    let d = distCache.get(e);
    if (d === undefined) {
      const f = cityFocus;
      let b = Infinity;
      if (f) for (const [x, z] of e.xz) { const q = (x - f.x) * (x - f.x) + (z - f.z) * (z - f.z); if (q < b) b = q; }
      d = Math.sqrt(b);
      distCache.set(e, d);
    }
    return d;
  };
  const isNear = (e: CityEntry): boolean => focusD(e) < CITY_NEAR_R;
  const nearLeft = (): boolean => queue.some(isNear) || [...inFlight].some(isNear);
  const coreLeft = (): boolean => queue.some((e) => e.pri === 0) || [...inFlight].some((e) => e.pri === 0);
  const checkNear = async (): Promise<void> => {
    if (cityNearReady || !cityFocus || nearLeft()) return;
    const v = cityFocusVersion;
    if ([...unflushed].some(isNear)) await flushParts();
    if (v === cityFocusVersion && !nearLeft() && !cityNearReady) {
      cityNearReady = true;
      resolveFirstGrid();
      if (fastHigh) void streamCityTextures();
      console.log('city: start line of', cityFocus.id, 'ready in', Math.round(performance.now() - wave0T0), 'ms');
    }
  };
  cityFocusChanged = () => { void checkNear(); };
  const pickNext = (): CityEntry | undefined => {
    let best: CityEntry | undefined, bk = Infinity;
    for (const e of queue) {
      const d = focusD(e);
      const k = d < CITY_NEAR_R ? d : (e.pri + 1) * 1e6 + Math.min(d, 9e5);
      if (k < bk) { bk = k; best = e; }
    }
    return best;
  };
  // the outer city waits while a race is on (mid/low WebGPU): its GLTF loads and pipeline compiles stuttered the lap. Groups near the focused start line never wait.
  const outerHeld = (): boolean => USE_WEBGPU && (fastHigh || perfTier !== 'high') && !!driving && (driving.lock > 0 || driving.circuitId !== 'free' || Math.hypot(driving.pos.x - DT_X, driving.pos.z - DT_Z) > 1650);
  let coreDone: Promise<void> | null = null;
  const worker = async (wi: number): Promise<void> => {
    let paced = false;
    for (;;) {
      const e = pickNext();
      if (!e) return;
      const outer = e.pri > 0 && !isNear(e);
      if (outer && wi >= wave1Conc) return;                                      // the outer waves run on fewer slots
      if (outer && outerHeld()) { await sleep(400); continue; }
      if (outer && USE_WEBGPU && (fastHigh || perfTier !== 'high') && driving && !paced) { paced = true; await sleep(180); continue; }
      paced = false;
      const qi = queue.indexOf(e);
      if (qi < 0) continue;
      queue.splice(qi, 1);
      inFlight.add(e);
      const out: CityPart[] = [];
      await loadGroupSafe(e, out);
      pending.parts.push(...out);
      pending.entries.push(e);
      unflushed.add(e);
      inFlight.delete(e);
      if (!coreDone && !bootDismissed) bootHeartbeat();                // each downtown block in counts as progress for the splash's stall watchdog
      await checkNear();
      if (!coreDone && !coreLeft()) coreDone = onCore();
    }
  };
  const onCore = async (): Promise<void> => {
  await flushParts();
  if (mobileProfile.memory.flushThreeCacheAfterWaves) {
    THREE.Cache.clear();
  }
  if (groupFails) console.warn('city groups skipped:', groupFails);
  cityCoreReady = true;
  resolveCityCore?.();
  resolveCityCore = null;
  (window as any).cityCount = done;
  console.log('city Wave 0 (Downtown/Lap-1 core) ready:', done, 'of', cityItems.length, 'batches:', cityBatches?.drawCalls ?? cityCellBatches?.drawCalls ?? 0, 'in', Math.round(performance.now() - wave0T0), 'ms');
  // Build Downtown architectural crown/pylon lighting + live race broadcast LED video walls & marquee ribbons (all ~5 draw calls!)
  if (!cityBroadcastLights && cityItems.length > 0 && cityPath.length > 16) {
    cityBroadcastLights = new CityBroadcastLights({
      cityItems,
      cityPath,
      groundMin,
      groundAt: (x, z) => Math.max(hAt(x, z) * exag, meshH(x, z)),
      halfTrackWidth: 5.5,
      gantryIndex: 0,
      onCourse: (x, z, pad) => onCourse(x, z, pad, ['ironport_grand_circuit']),
    });
    cityBroadcastLights.group.visible = !mapMode;
    scene.add(cityBroadcastLights.group);
    console.log('city architectural lights & live LED walls:', JSON.stringify(cityBroadcastLights.counts));
  }
  // Immediately stream 2K BC7/JPG facade & normal textures into the ~20 shared materials + pre-warm WebGPU pipelines while on Map Overview!
  void streamCityTextures();
  void warmWebGpuCityPipelines();
  };
  await Promise.all(Array.from({ length: Math.max(wave0Conc, wave1Conc) }, (_, i) => worker(i)));
  await (coreDone ?? onCore());
  // the outer city's parts are drawn in one flush (one set of cells per material, not one per group); on mid/low WebGPU it waits for the race to end
  if (USE_WEBGPU && (fastHigh || perfTier !== 'high') && driving && driving.circuitId !== 'free') {   // 12-17: iGPU pace mode too (new cells mid-race were ~28 node builds a lap)
    while (driving && driving.circuitId !== 'free') await sleep(500);
  }
  await flushParts();
  cityFocusChanged = () => { cityNearReady = true; };
  cityNearReady = true;
  if (mobileProfile.memory.flushThreeCacheAfterWaves) {
    THREE.Cache.clear();
  }
  if (DEFER_CITY_TEX && deferredTexQueue.size > 0) void streamCityTextures();

  cityFullyBuilt = true;
  if (CITY_BATCH && cityBatches) {
    console.log('city batched:', cityBatches.drawCalls, 'draws,', cityBatches.instances, 'instances');
  }
  console.log('city buildings placed', done, 'of', cityItems.length);
  (window as any).cityCount = done;
  lastInput = performance.now();
  // Defer heavy rooftop/streetscape/zone passes slightly if mid-race so Lap 1 never stutters
  const finishExtras = (): void => {
    addRoofDetails(cityItems);
    buildStreetscape().then(() => scheduleCullerReindex()).catch((e) => console.error('streetscape failed', e));
    buildZones().then(() => scheduleCullerReindex()).catch((e) => console.error('zones failed', e));
  };
  if (driving) {
    const waitIdle = setInterval(() => {
      if (!driving) { clearInterval(waitIdle); finishExtras(); }
    }, 1500);
  } else {
    finishExtras();
  }
}

// ---------- industrial yards and waterfront rows (region/zones.json, made by tools/infill_waterfront.py) ----------
// Each zone has its outline and is paved: concrete yards under the industrial buildings, a lighter quay strip under the waterfront rows. They sit on the drawn terrain, and they
// are named on the map. The far bank has them too, so there is something over the river.
const zoneGroup = new THREE.Group();
zoneGroup.name = 'zones';
scene.add(zoneGroup);
async function buildZones(): Promise<void> {
  const res = await fetch(BASE + 'zones.json');
  if (!res.ok) return;
  const zones = ((await res.json()) as { zones: { id: string; name: string; kind: 'industrial' | 'waterfront'; bank: string; center: number[]; hull: number[][] }[] }).zones;
  const tex = new THREE.TextureLoader().load('/games/apex/ironport/textures-v3/shared/tex-shared-16-concrete-weathered_base.jpg');
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4;
  const mats = {
    industrial: new THREE.MeshStandardMaterial({ map: tex, color: 0x8b8a86, roughness: 0.93, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    waterfront: new THREE.MeshStandardMaterial({ map: tex, color: 0xb9b2a2, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
  zoneGroup.clear();
  for (const z of zones) {
    const hull = z.hull;
    if (hull.length < 3) continue;
    const cx = hull.reduce((a, q) => a + q[0], 0) / hull.length, cz = hull.reduce((a, q) => a + q[1], 0) / hull.length;
    // the outline as a radius for each of 28 directions from the centre (the hull is convex), then 8 rings out to it: close-set points, so the pad lies on the ground between them
    const N = 28, RN = 8;
    const radius = (ang: number): number => {
      const dx = Math.cos(ang), dz = Math.sin(ang);
      let best = 0;
      for (let i = 0; i < hull.length; i++) {
        const a1 = hull[i], b1 = hull[(i + 1) % hull.length];
        const ex = b1[0] - a1[0], ez = b1[1] - a1[1], den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((a1[0] - cx) * ez - (a1[1] - cz) * ex) / den, u = ((a1[0] - cx) * dz - (a1[1] - cz) * dx) / den;
        if (t > 0 && u >= 0 && u <= 1 && t > best) best = t;
      }
      return best;
    };
    const rs: number[] = []; for (let i = 0; i < N; i++) rs.push(radius((i / N) * Math.PI * 2));
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const at = (x: number, zz: number): void => { pos.push(x, meshH(x, zz) + 0.3, zz); uv.push(x / 9, zz / 9); };
    at(cx, cz);
    for (let r = 1; r <= RN; r++) for (let i = 0; i < N; i++) { const ang = (i / N) * Math.PI * 2, rr = rs[i] * (r / RN); at(cx + Math.cos(ang) * rr, cz + Math.sin(ang) * rr); }
    for (let i = 0; i < N; i++) idx.push(0, 1 + i, 1 + ((i + 1) % N));
    for (let r = 1; r < RN; r++) for (let i = 0; i < N; i++) {
      const a = 1 + (r - 1) * N + i, b = 1 + (r - 1) * N + ((i + 1) % N), c = a + N, d = b + N;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mats[z.kind]);
    m.receiveShadow = true; m.name = z.id;
    zoneGroup.add(m);
    labelGroup.add(label(z.name, z.center[0], meshH(z.center[0], z.center[1]) + (z.kind === 'industrial' ? 180 : 140), z.center[1], z.kind === 'industrial' ? '#ffb870' : '#9fe6ff', 0.5));
  }
}

// ---------- cloud cover ----------
function makeCloudTexture(seed: number): THREE.CanvasTexture {
  const N = 512, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!, img = g.createImageData(N, N);
  let sd = seed;
  const rnd = (): number => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
  const octave = (cells: number): Float32Array => {
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    const out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = (x / N) * cells, fy = (y / N) * cells, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = grid[(y0 % cells) * cells + (x0 % cells)], b = grid[(y0 % cells) * cells + ((x0 + 1) % cells)];
      const d = grid[((y0 + 1) % cells) * cells + (x0 % cells)], e = grid[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
      out[y * N + x] = (a + (b - a) * sx) * (1 - sy) + (d + (e - d) * sx) * sy;
    }
    return out;
  };
  const o1 = octave(4), o2 = octave(8), o3 = octave(16), o4 = octave(32);
  for (let i = 0; i < N * N; i++) {
    const v = o1[i] * 0.5 + o2[i] * 0.28 + o3[i] * 0.15 + o4[i] * 0.07;
    const cov = Math.min(1, Math.max(0, (v - 0.55) / 0.26));
    const a = cov * cov * (3 - 2 * cov);
    const shade = 255 - Math.round((1 - Math.min(1, o3[i] * 1.2)) * 12);
    img.data[i * 4] = shade; img.data[i * 4 + 1] = shade; img.data[i * 4 + 2] = Math.min(255, shade + 6); img.data[i * 4 + 3] = Math.round(a * 210);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const cloudLayers: { mesh: THREE.Mesh; tex: THREE.Texture; vx: number; vz: number }[] = [];
for (const [alt, size, rep, seed, vx, vz, op] of [[2900, 62000, 2.8, 7, 0.0075, 0.0028, 0.62], [3900, 72000, 2.0, 19, -0.0042, 0.0062, 0.42]] as [number, number, number, number, number, number, number][]) {
  const tex = makeCloudTexture(seed);
  tex.repeat.set(rep, rep);
  const geo = new THREE.PlaneGeometry(size, size);
  geo.rotateX(-Math.PI / 2);
  let cmat: THREE.Material;
  if (USE_WEBGPU) {
    const tc = createApexCirrusTslMaterial(tex);
    tc.opacity = op;
    cmat = tc as unknown as THREE.Material;
  } else {
    const wc = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: op, depthWrite: false, fog: false, side: THREE.DoubleSide });
    // Smooth circular edge fade so square cloud plane boundaries never cut a hard line across the sky
    wc.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCloudUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloudUv = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCloudUv;')
        .replace('#include <dithering_fragment>', 'gl_FragColor.a *= smoothstep(1.0, 0.25, length(vCloudUv * 2.0 - 1.0));\n#include <dithering_fragment>');
    };
    wc.customProgramCacheKey = () => 'cloud-radial-fade';
    cmat = wc;
  }
  const mesh = new THREE.Mesh(geo, cmat);
  mesh.position.set(0, alt, -4500);
  mesh.renderOrder = 5;
  scene.add(mesh);
  cloudLayers.push({ mesh, tex, vx, vz });
}
// ---------- weather ----------
const wx = new WeatherRig(scene);
const sky = new Sky(scene, atmosphere);
const spray = new SprayFx(scene);
const dust = new DustFx(scene);          // dirt and dust off loose surfaces: the rally stage above all
const tyreSmoke = new DustFx(scene);     // burning rubber on pavement: drifts, burnouts, locked brakes
tyreSmoke.clods = false;
// waves on the puddles around the player's car: tyre wakes and rain rings (waterWake.ts)
const waterWake = new WaterWake(scene, { ground: (x, z) => groundH(x, z), water: (x, z) => (surfaceAtXZ(x, z) === 'asphalt' ? puddleDepth(x, z, poolLevel) : 0) });
const wakeSky = { horizon: new THREE.Color(), top: new THREE.Color(), sunDir: new THREE.Vector3(), sunCol: new THREE.Color() };
// ---------- off-road surface effects (surfaceFx.ts): real debris, lens dirt, tyre marks, body mud. Made on first use so the pools are sized by the perf tier.
interface SurfaceFxRig { debris: DebrisFx; marks: TyreMarks; lens: LensDirt; mud: BodyMud; wheels: Map<string, WheelTrack[]>; exposure: number; exposureNow: number; playerPaved: boolean }
let sfxRig: SurfaceFxRig | null = null;
function sfx(): SurfaceFxRig {
  if (!sfxRig) {
    const tier: FxTier = perfTier === 'low' ? 'low' : perfTier === 'high' ? 'high' : 'mid';
    const debris = new DebrisFx(scene, tier, groundH);
    debris.onCrumble = (x, y, z) => dust.puff(x, y, z, 0, 0, 0.35 + Math.random() * 0.3, 0.12);
    dust.clods = false;                                                                  // the sprite clods give way to the real ones
    dust.rate = tier === 'low' ? 0.6 : tier === 'mid' ? 0.8 : 1;
    tyreSmoke.rate = dust.rate;
    const lens = new LensDirt(tier);
    lensDirtU.tLensDirt.value = lens.texture;
    sfxRig = { debris, marks: new TyreMarks(scene, tier), lens, mud: new BodyMud(), wheels: new Map(), exposure: 0, exposureNow: 0, playerPaved: true };
    if (import.meta.env?.DEV) (window as unknown as { apexSurfaceFx?: SurfaceFxRig }).apexSurfaceFx = sfxRig;
  }
  return sfxRig;
}
if (import.meta.env?.DEV) (window as unknown as { apexSfxDev?: unknown }).apexSfxDev = { driving: () => driving, sfx, surfaceAt: (x: number, z: number) => surfaceAtXZ(x, z), groundH: (x: number, z: number) => groundH(x, z), mudAt: (x: number, z: number) => venues?.mudAt(x, z) };   // review hook (dev server only)
/**
 * One tyre on a wet road this frame (any car: the player's, a rival's, the traffic's): the spray off the tread, the bow wave and crown of
 * water where it ploughs through a puddle, and what reaches the camera: fine spray mists the lens (or windscreen) when the camera is in a
 * car's wake, and a deep puddle splashed close by throws a sheet of water over it. own = the player's car (its own wheels don't mist the
 * windscreen from inside: the cabin is upstream of its own spray).
 */
let lensSplashCd = 0;
let postCut = false, lastPostView = -1;
/**
 * Where the lens is focused and how the shutter behaves, per view. Chase: focused on the car, the far city and hills soften a little.
 * Replay: a long TV lens on the car, a shallower field behind it. Dash / Driver: the eye is on the road, the dash and pillars go soft.
 * Motion blur: a short shutter at a crawl, opening toward ~180 degrees at speed (the frame should smear a little at 100+ mph).
 */
function postFocus(wantDof: boolean): { dofStrength: number; dofFarStart: number; dofNear: number; dofNearStrength: number; dofMaxPx: number; camera: THREE.Camera; carMatrix: THREE.Matrix4 | null; motion: number; cut: boolean } {
  const view = driving?.camView ?? 0;
  if (view !== lastPostView) { postCut = true; lastPostView = view; }
  const car = driving?.car;
  const carVisible = !!car && !walker.active && car.visible;
  const camToCar = car ? camera.position.distanceTo(car.position) : 30;
  const fx = driving && !replay.active ? speedFeel(Math.abs(driving.ps.speedMps)).fx : 0;
  let o = { dofStrength: 0, dofFarStart: 280, dofNear: 0, dofNearStrength: 0, dofMaxPx: 3 };
  if (wantDof) {
    if (replay.active) {
      // Keep the whole car sharp. Long lenses isolate it against the distant scenery.
      const tele = THREE.MathUtils.smoothstep(60 - camera.fov, 0, 40);
      o = { dofStrength: 0.24 + 0.19 * tele, dofFarStart: camToCar + Math.max(5, camToCar * (0.8 - 0.52 * tele)),
        dofNear: Math.max(0, Math.min(camToCar - 3, camToCar * (0.32 + 0.23 * tele))), dofNearStrength: 0.45, dofMaxPx: perfTier === 'high' ? 5 : 3.5 };
    }
    else if (cineOn) o = { dofStrength: 0.3, dofFarStart: 140, dofNear: 0, dofNearStrength: 0, dofMaxPx: 4 };
    else if (bIntro?.focus) o = { dofStrength: 0.42, dofFarStart: bIntro.focus * 2.2 + 2, dofNear: 0, dofNearStrength: 0, dofMaxPx: perfTier === 'high' ? 5 : 3.5 };   // broadcast intro: the anchor sharp, the track soft behind her
    else if (driving && (view === 3 || view === 4)) o = { dofStrength: 0.08, dofFarStart: 260, dofNear: 1.35, dofNearStrength: 0.5, dofMaxPx: 3 };
    else if (driving) o = { dofStrength: 0.16 + 0.06 * fx, dofFarStart: 75 - 20 * fx, dofNear: 0, dofNearStrength: 0, dofMaxPx: 3 };
    else o = { dofStrength: 0.12, dofFarStart: 280, dofNear: 0, dofNearStrength: 0, dofMaxPx: 3 };
  }
  const motion = photo.active || mapMode || !driving ? 0 : replay.active ? (replay.paused ? 0 : 0.4) : speedFeel(Math.abs(driving.ps.speedMps), view).motion;
  return { ...o, camera, carMatrix: carVisible ? car!.matrixWorld : null, motion, cut: postCut };
}
/** in a replay the physics is not running: the replayed car's tyres throw spray from its recorded motion */
const replayPrev = new THREE.Vector3(); let replayPrevOk = false;
function replaySpray(dt: number): void {
  const car = driving?.car;
  if (!car || dt <= 0) { replayPrevOk = false; return; }
  const p = car.position;
  if (replayPrevOk && p.distanceToSquared(replayPrev) < 400) {
    const vx = (p.x - replayPrev.x) / dt, vz = (p.z - replayPrev.z) / dt, sp = Math.hypot(vx, vz), yaw = car.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), lx = Math.cos(yaw), lz = -Math.sin(yaw);
    if (sp > 3 && sp < 120) for (const [ox, oz, bk] of [[0.81, 1.48, 0], [-0.81, 1.48, 0], [0.82, -1.59, 0.4], [-0.82, -1.59, 0.4]]) {
      const x = p.x + lx * ox + fx * oz, z = p.z + lz * ox + fz * oz;
      wetTyre(dt, x, z, vx, vz, sp, surfaceAtXZ(x, z) === 'asphalt' ? wx.cur.wet * 0.42 : wx.cur.wet * 0.12, puddleDepth(x, z, poolLevel), bk, false, `r${ox}${oz}`);
    }
  }
  replayPrev.copy(p); replayPrevOk = true;
}
const wetTyreV = new THREE.Vector3();
function wetTyre(dt: number, x: number, z: number, vx: number, vz: number, spd: number, wetBase: number, pd: number, bigK: number, own: boolean, id: string): void {
  if (wetBase < 0.04 && pd < 0.04) return;
  if (pd > 0.03) waterWake.tyre(id, x, z, pd, spd);
  const gy = groundH(x, z);
  spray.wheel(dt, x, gy, z, vx, vz, spd, Math.max(wetBase, pd), Math.min(1.4, pd + bigK * (pd > 0.1 ? 1 : 0.4)));
  if (pd > 0.08) spray.splash(dt, x, gy, z, vx, vz, spd, pd);
  if (spd < 6 || mapMode) return;
  const cx = camera.position.x - x, cy = camera.position.y - gy, cz = camera.position.z - z;
  const flat = Math.hypot(cx, cz), d = Math.hypot(flat, cy * 1.5);
  if (d > 14) return;
  const behind = -(cx * vx + cz * vz) / Math.max(1e-3, spd * Math.max(0.3, flat));   // 1 = the camera sits right in the tyre's wake
  const inside = own && (driving?.camView ?? 0) >= 2;
  const wetK = Math.max(wetBase, pd) * Math.min(1, (spd - 6) / 25);
  if (!inside) lensRain.mist(wetK * Math.max(0, 1 - d / 14) * (0.2 + 0.8 * Math.max(0, behind)) * (own ? 0.6 : 1.8));
  if (pd > 0.25 && d < 7.5 && spd > 9 && lensSplashCd <= 0) {
    const k = pd * Math.min(1, spd / 25) * (1 - d / 7.5) * (0.4 + 0.6 * Math.max(0, behind)) * (inside ? 0.8 : 1);
    if (k > 0.12) {
      wetTyreV.set(x, gy, z).project(camera);
      lensRain.splash(Math.min(1, k * 1.8), Math.max(-1, Math.min(1, wetTyreV.x)));
      lensSplashCd = 0.8;
    }
  }
}
/**
 * One tyre's contact this frame. Loose ground throws debris and loads the tread; pavement takes rubber marks where the tyre scrubs and brown prints
 * plus a light dust trail while the tread still sheds dirt. scrub 0..1.5 (slide, spin, lock), spin 0..1 (wheelspin digging). Returns dust exposure 0..1.
 */
function surfaceWheel(dt: number, id: string, wi: number, x: number, y: number, z: number, vx: number, vz: number, spd: number, surf: SurfaceType, mud: boolean, scrub: number, spin: number, big: number, rateMul = 1): number {
  const R = sfx();
  let ws = R.wheels.get(id); if (!ws) { ws = [new WheelTrack(), new WheelTrack(), new WheelTrack(), new WheelTrack()]; R.wheels.set(id, ws); }
  const w = ws[wi], wet = wx.cur.wet;
  if (surf === 'asphalt') {
    const carry = Math.max(w.dirt, w.mud);
    const shed = pavedWheel(R.marks, w, x, y, z, scrub, spd * dt);
    // burning rubber: a sliding, spinning or locked tyre on dry pavement smokes; water quenches it
    const heat = Math.max(0, Math.min(1.5, (scrub - 0.32) * 1.6 + spin * 0.35)) * (1 - 0.85 * wet);
    if (heat > 0.04 && (spd > 1.5 || spin > 0.2)) tyreSmoke.smoke(dt * rateMul, x, y, z, vx, vz, spd, heat);
    if (shed > 0 && spd > 3 && w.dirt > w.mud && Math.random() < shed * 45 * rateMul) dust.puff(x, y, z, vx * 0.25, vz * 0.25, 0.45 + Math.random() * 0.5, 0.035 + carry * 0.09);
    return 0;
  }
  const ls: LooseSurface = mud ? 'mud' : surf;
  looseWheel(w, ls, wet, dt);
  R.debris.wheel(dt, ls, x, y, z, vx, vz, spd, scrub, spin, wet, big, id, rateMul);
  const kind = ls === 'mud' ? 0.15 : ls === 'grass' ? 0.4 : ls === 'sand' ? 0.7 : 1;
  return Math.min(1, Math.max(0, (spd - 3) / 22) * (0.55 + scrub) + spin * 0.5) * kind * (1 - 0.7 * wet);
}
const wDir = new THREE.Vector3(), wSun = new THREE.Vector3(0, 0.4, 1), tmpSun = new THREE.Vector3();
sky.loadWeatherSkies();
const NIGHT_K: Record<string, number> = { clear: 0, golden: 0, sunrise: 0.15, sunset: 0.1, dusk: 0.55, night: 1 };
const skyFog = new THREE.Color();
// each race has a plan: what the sky does over the race (seconds from the green light). The map shows the worst of it as the forecast.
const WEATHER_PLAN: Record<string, { t: number; w: string }[]> = {
  city: [{ t: 0, w: 'partly' }, { t: 130, w: 'overcast' }, { t: 230, w: 'rain' }],
  cliff: [{ t: 0, w: 'partly' }, { t: 140, w: 'overcast' }, { t: 320, w: 'partly' }],
  rally: [{ t: 0, w: 'partly' }, { t: 60, w: 'overcast' }, { t: 150, w: 'rain' }],
  ind: [{ t: 0, w: 'partly' }, { t: 110, w: 'overcast' }, { t: 240, w: 'rain' }],
  civ: [{ t: 0, w: 'clear' }, { t: 180, w: 'partly' }, { t: 330, w: 'clear' }],        // a fine evening on the riverfront
  harb: [{ t: 0, w: 'partly' }, { t: 120, w: 'overcast' }, { t: 260, w: 'rain' }],       // sea weather rolling in over the harbour
  superior: [{ t: 0, w: 'clear' }, { t: 420, w: 'fog' }, { t: 720, w: 'partly' }],         // clear on the coast, cloud on the pass, sun again in the forest
  escarpment: [{ t: 0, w: 'partly' }, { t: 150, w: 'clear' }, { t: 330, w: 'overcast' }],    // broken cloud by the lake, clear on the crest, cloud coming in for the descent
  free: [{ t: 0, w: 'partly' }, { t: 240, w: 'clear' }, { t: 540, w: 'overcast' }, { t: 840, w: 'rain' }],
};
let wxOverride = 'auto';
try { const o = localStorage.getItem('apex.wx'); if (o && (o === 'auto' || WEATHERS[o])) wxOverride = o; } catch { /* storage blocked */ }
let wxPlan: { t: number; w: string }[] | null = null, wxPlanT = 0, wxPlanI = -1;
const cloudBase = new Map<THREE.Mesh, number>();
const WX_GREY = new THREE.Color(0x7d8794), WX_TINT = new THREE.Color(0.52, 0.58, 0.68), tmpC = new THREE.Color();
let wxGripSpec: typeof CARS.kestrel | null = null;       // the car's spec with the weather's grip folded in
let driveWetSeen = -1;                                   // the wet last written to the WebGPU drive surfaces' plain materials
let mineWxSaved: { wet: number; pool: number } | null = null;                         // the surface's wet and puddles, kept while the car is in the mine
function stepWeather(dt: number): void {
  if (!envFrozen) stepDayNight(dt);                                                  // in a replay the clock and weather come from the recording (replayEnv)
  const below = !!saltMineRt?.underground;
  wx.sheltered = below;                                                                // 366 m down: no rain, no lightning, a dry floor
  if (below) { mineWxSaved ??= { wet: roadWater.wetness, pool: poolLevel }; roadWater.wetness = 0; roadWater.pooling = 0; poolLevel = 0; }
  else if (mineWxSaved) { roadWater.wetness = mineWxSaved.wet; roadWater.pooling = poolLevel = mineWxSaved.pool; mineWxSaved = null; }
  wx.step(envFrozen && replay.paused ? 0 : dt, camera.position, mapMode, envFrozen ? Math.abs(replay.currentSample?.speed ?? 0) : driving ? driving.ps.speedMps : 0, below, envFrozen);
  if (envFrozen) { wx.windVec.set(envWind.x, envWind.z); wx.gust = envWind.gust; }     // the recorded wind, not the live gusts
  const w = wx.cur;
  // Don't soak or pool the race track while hovering storm forecast cards on the overview menu
  if (!mapMode && !below && !envFrozen) {
    roadWater.pooling = poolLevel;
    roadWater.update(dt, w.rain, w.sun, w.wind);
  }
  w.wet = mapMode ? 0 : roadWater.wetness;
  const f = wx.flash;
  // hero light: in daylight on the high tier the sun carries the image; the sky fill (hemi, IBL) and the SH9 GI bounce drop so shadows read
  const heroDay = HERO.light && (fastHigh || perfTier === 'high') && !mapMode && curTod.nightK < 0.5;
  const hemiK = heroDay ? 0.55 : 1, envK = heroDay ? 0.62 : 1;
  if (heroDay !== heroGiOn) { heroGiOn = heroDay; apexLighting.controller.setGiStrength(heroDay ? 0.1 : 0.22); }
  sun.intensity = curTod.sunInt * w.sun * (1 + f * 2.5) * lookTune.sun;
  hemi.intensity = curTod.hemiInt * w.hemi * hemiK * (1 + f * 1.6) * lookTune.fill;
  renderer.toneMappingExposure = (curTod.exposure + w.exposure + f * 0.45 + refLookExposure + lookTune.exposure) * heroToneExp;
  scene.environmentIntensity = curTod.env * (0.45 + 0.55 * w.sun) * envK * (1 + f) * lookTune.env;
  wetU.value = w.wet;
  const nkCloud = curTod.nightK;
  for (const l of cloudLayers) {
    const m = l.mesh.material as THREE.MeshBasicMaterial;
    if (!cloudBase.has(l.mesh)) cloudBase.set(l.mesh, m.opacity);
    const op = Math.min(0.92, cloudBase.get(l.mesh)! * w.cloud) * (1 - nkCloud * 0.52);
    m.opacity = op;
    // Tint clouds smoothly from sunlit golden/day -> sunset amber -> deep moonlit midnight navy (NEVER bright white over stars at night!)
    m.color.set(0xffffff).lerp(curTod.sunCol, 0.24).lerp(curTod.hemiSky, 0.12);
    m.color.lerp(tmpC.set(0x2a303c), w.cloudDark * 0.88);
    m.color.lerp(tmpC.set(0x10192e), nkCloud * 0.90);
    if (f > 0.05) m.color.lerp(tmpC.set(0xdfe8ff), f * 0.6);
    if (m.userData?.uTint?.value) (m.userData.uTint.value as THREE.Color).copy(m.color);
    if (m.userData?.uOp) m.userData.uOp.value = op;
  }
  if (mapMode) {
    if (terrainMat && !USE_WEBGPU) terrainMat.color.set(0xffffff).lerp(WX_TINT, Math.min(1, w.fogGrey * 0.7 + w.rain * 0.25));
  } else {
    if (terrainMat && !USE_WEBGPU) terrainMat.color.set(0xffffff);
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(curTod.fogCol).lerp(WX_GREY, w.fogGrey).multiplyScalar(1 - w.cloudDark * 0.35 + f * 0.4);
      // Keep foreground & mid-ground crisp and deep-contrast (no chalky grey haze 40 m ahead of the hood!)
      const minNear = wx.name === 'fog' ? 220 : 650;
      const minFar = wx.name === 'fog' ? 1800 : 4800;
      scene.fog.near = Math.max(minNear, curTod.fogNear * w.fogNear);
      scene.fog.far = Math.max(minFar, curTod.fogFar * w.fogFar);
    }
    scene.backgroundIntensity = 1 - 0.62 * w.fogGrey * (1 - f * 0.7);
  }
  if (mapMode) scene.backgroundIntensity = 1;
  // the sky dome: physical Rayleigh/Mie + blended panorama + weather overcast/storm + moon/stars
  {
    const night = curTod.nightK;
    skyFog.copy(curTod.fogCol).lerp(WX_GREY, w.fogGrey).multiplyScalar(1 - w.cloudDark * 0.35);
    sky.setVisible(!mapMode);
    sky.update(dt, camera, {
      sunDir, sunCol: sun.color, sunAmt: (1 - night) * Math.min(1, w.sun * 1.3 + 0.1), night, fog: skyFog, fogAmt: w.fogGrey,
      mixOver: Math.min(1, Math.max(0, (w.cloud - 0.9) / 0.6)), mixStorm: Math.min(1, Math.max(0, (w.cloudDark - 0.6) / 0.3)),
      dark: w.cloudDark * 0.6, flash: f, birds: !mapMode && w.rain < 0.15 && night < 0.3 && w.fogGrey < 0.5,
    });
  }
  if (waterSurface) {
    const night = curTod.nightK;
    waterSurface.setSky(sky.baseTexture());
    // the menu's high view: put the sun low in the direction the camera faces (drifting a little) so a glitter path runs across the water toward the viewer
    if (mapMode) {
      camera.getWorldDirection(wDir); const az = Math.atan2(wDir.x, wDir.z) + Math.sin(performance.now() / 9000) * 0.35;
      wSun.set(Math.sin(az) * 0.94, 0.34, Math.cos(az) * 0.94).normalize();
    }
    waterSurface.update(dt, {
      glint: mapMode ? 1 : Math.max(0.42, w.sun * 0.72),
      sunDir: mapMode ? wSun : sunDir, sunCol: sun.color, sunAmt: (1 - night) * Math.min(1, w.sun * 1.3 + 0.1), wind: Math.min(1, 0.24 + w.wind * 0.6 + w.rain * 0.45 + w.cloudDark * 0.35), rain: w.rain,
      storm: Math.min(1, Math.max(0, (w.cloudDark - 0.6) / 0.3)), fog: scene.fog instanceof THREE.Fog ? scene.fog.color : skyFog,
      fogNear: scene.fog instanceof THREE.Fog ? scene.fog.near : 1e6, fogFar: scene.fog instanceof THREE.Fog ? scene.fog.far : 2e6,
      skyDim: (1 - w.cloudDark * 0.5) * (1 - night * 0.85) + f * 0.6, mapFade: mapFadeU.value,
    });
    waterSurface.follow(camera.position.x, camera.position.z);
    apexWater?.update(dt, camera, Math.min(1, w.wind + w.rain * 0.3), Math.min(1, Math.max(0, (w.cloudDark - 0.6) / 0.3)));
  }
  // water collects while it rains and drains away slowly after
  poolLevel = roadWater.pooling;
  poolU.value = poolLevel;
  { const nk = curTod.nightK; nightU.value = Math.min(1, nk + w.cloudDark * 0.45 * (1 - nk)); civicNight?.(nk); }
  if (tslRegionCtx) {
    tslRegionCtx.shared.uWet.value = w.wet;
    tslRegionCtx.shared.uOvercast.value = THREE.MathUtils.clamp(w.cloudDark, 0, 1);
    tslRegionCtx.shared.uPool.value = poolLevel;
    tslRegionCtx.shared.uNight.value = nightU.value;
    (tslRegionCtx.shared.uSunDir.value as THREE.Vector3).copy(sunDir);
    (tslRegionCtx.foliage.uSunDir.value as THREE.Vector3).copy(sunDir);
    (tslRegionCtx.foliage.uSunCol.value as THREE.Color).copy(sun.color);
  }
  if (webgpuTerrainHandle) {
    webgpuTerrainHandle.uniforms.uWet.value = w.wet;
    webgpuTerrainHandle.uniforms.uPool.value = poolLevel;
    webgpuTerrainHandle.uniforms.uMapFade.value = mapFadeU.value;
  }
  roadUniforms.uRainR.value = w.rain; roadUniforms.uTimeR.value += dt;
  spray.setTint(skyFog, 1.12);
  if (driving && !mapMode && w.rain > 0.1) {                        // rain bouncing off the road around the camera
    let n = w.rain * dt * 260; n = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, r = 2 + Math.random() * 17, x = camera.position.x + Math.cos(a) * r, z = camera.position.z + Math.sin(a) * r;
      spray.emit(x, groundH(x, z) + 0.03, z, (Math.random() - 0.5) * 0.6, 0.9 + Math.random() * 1.5, (Math.random() - 0.5) * 0.6, 0.04, 0.2 + Math.random() * 0.15, 0.4, 14);
    }
  }
  spray.update(dt);
  {
    wakeSky.horizon.copy(scene.fog instanceof THREE.Fog ? scene.fog.color : skyFog);
    wakeSky.top.copy(wakeSky.horizon).multiplyScalar(0.72).lerp(new THREE.Color(0.32, 0.45, 0.66), 0.3 * (1 - w.cloudDark));
    wakeSky.sunDir.copy(sunDir); wakeSky.sunCol.copy(sun.color).multiplyScalar(Math.max(0, 1 - w.cloudDark * 1.2) * sun.intensity * 0.3);
    waterWake.update(dt, driving && !mapMode && !walker.active ? driving.car.position : null, w.rain, poolLevel, wakeSky);
  }
  {
    // the dust is the ground's ochre, lit by the day: bright in sun, a grey brown under cloud and in the evening
    const lum = skyFog.r * 0.3 + skyFog.g * 0.59 + skyFog.b * 0.11;
    dust.setTint(new THREE.Color(0.62, 0.42, 0.22).multiplyScalar(0.34 + 0.62 * Math.min(1, lum * 1.3)));
    dust.wind.copy(wx.windVec).multiplyScalar(0.55);                                  // near the ground the wind is slower than in the open
    spray.wind.copy(wx.windVec).multiplyScalar(0.7);
    dust.update(dt);
    tyreSmoke.setTint(new THREE.Color(0.86, 0.86, 0.88).multiplyScalar(0.3 + 0.7 * Math.min(1, lum * 1.3)));   // white-grey, lit by the day
    tyreSmoke.wind.copy(dust.wind);
    tyreSmoke.update(dt);
    if (sfxRig) {
      const R = sfxRig;
      R.debris.wind.copy(dust.wind);
      R.debris.update(dt, camera);
      R.marks.update(dt);
      R.mud.update();
      for (const h of R.debris.lensHits) R.lens.hit(h);
      R.debris.lensHits.length = 0;
      for (const h of R.debris.bodyHits) R.mud.splat(h.id, h.x, h.y, h.z, h.size);
      R.debris.bodyHits.length = 0;
      // the lens builds a film while the car is kicking up dust, and clears once it is back on pavement (or out of the dust)
      R.exposure += (R.exposureNow - R.exposure) * Math.min(1, dt * (R.exposureNow > R.exposure ? 3 : 0.8));
      // every view: the chase / hood lens, or the windscreen in the Dash and Driver views, and the replay cameras (the dirt the run left)
      const lensActive = !mapMode && !!driving && !walker.active;
      R.lens.update(dt, R.exposure, R.exposure < 0.05 && (R.playerPaved || R.exposure < 0.01), driving && !replay.active ? Math.abs(driving.ps.speedMps) : 0, wx.cur.rain, lensActive);
      lensDirtU.uLensDirtOn.value = R.lens.amount > 0 ? 1 : 0;
      R.exposureNow = 0;
    }
  }
  // WebGPU: the plain standard materials among the drive surfaces (the kerbs' rumble strips, bridge and circuit decks) used to stay dry in the rain.
  // Graded like the asphalt: damp darkens and smooths a little, the film after 0.35. Uniform writes only, and only when the wet changes.
  if (USE_WEBGPU && Math.abs(w.wet - driveWetSeen) > 0.004) {
    driveWetSeen = w.wet;
    const damp = THREE.MathUtils.smoothstep(w.wet, 0, 0.4), film = THREE.MathUtils.smoothstep(w.wet, 0.35, 0.95);
    for (const m of driveSurfaces) {
      const mm = m.material as THREE.MeshStandardMaterial & { roughnessNode?: unknown; colorNode?: unknown };
      if (!mm?.isMeshStandardMaterial || mm.roughnessNode || mm.colorNode) continue;
      const ud = mm.userData as { r0?: number; c0?: THREE.Color };
      ud.r0 ??= mm.roughness; ud.c0 ??= mm.color.clone();
      mm.roughness = Math.max(0.2, ud.r0 * (1 - 0.12 * damp) * (1 - 0.5 * film));
      mm.color.copy(ud.c0).multiplyScalar(1 - 0.22 * damp);
    }
  }
  if (!USE_WEBGPU) for (const m of driveSurfaces) {
    const mm = m.material as THREE.MeshStandardMaterial;
    mm.roughness = 0.84 - 0.34 * w.wet; mm.color.setScalar(1 - 0.24 * w.wet);
    if (!mm.userData.pud) {                      // the road meshes carry the same localized puddles as the terrain's painted roads
      mm.userData.pud = true;
      mm.onBeforeCompile = (sh) => {
        sh.uniforms.uPool = poolU; sh.uniforms.uWet = wetU; Object.assign(sh.uniforms, roadUniforms);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRW = (modelMatrix * vec4(position, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRW;\nuniform float uPool;\nuniform float uWet;\n' + PUDDLE_GLSL)
          .replace('#include <map_fragment>', '#include <map_fragment>\nfloat gPud = puddleAt(vRW.xz, uPool);\nfloat gRoad = 1.0;\ndiffuseColor.rgb *= 1.0 - 0.30 * gPud;')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.06, gPud);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.02, gPud);')
          .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ float fBase = clamp(1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0), 0.0, 1.0); float fW = fBase * fBase * fBase; reflectedLight.indirectSpecular = min(max(reflectedLight.indirectSpecular, vec3(0.0)), vec3(16.0)) * (1.0 + gPud * (0.18 + 0.65 * fW) + uWet * 0.10 * fW); }');
        sh.fragmentShader = injectRoadPbr(sh.fragmentShader, 'vRW.xz');
      };
      mm.customProgramCacheKey = () => 'roadpud-v2';
      mm.needsUpdate = true;
    }
  }
  const g = SOV_SPEC.corneringGrip * (1 - 0.24 * (SOV_SPEC.wetSensitivity ?? 1) * roadWater.wetness) * (1 - 0.82 * hydro);
  if (!wxGripSpec || Math.abs(wxGripSpec.corneringGrip - g) > 0.004 || wxGripSpec.suspension !== SOV_SPEC.suspension) wxGripSpec = { ...SOV_SPEC, corneringGrip: g };
  // the race's plan: step through its weather as the clock runs
  if (driving && wxPlan && wxOverride === 'auto' && driving.lock <= 0 && !envFrozen) {
    wxPlanT += dt;
    while (wxPlanI + 1 < wxPlan.length && wxPlanT >= wxPlan[wxPlanI + 1].t) { wxPlanI++; wx.setWeather(wxPlan[wxPlanI].w, false, false); }
  }
}
// ---------- wet-road reflections ----------
// While the road is wet or has puddles, the scene around the car is captured into a small environment map a couple of times a second, and the road materials
// reflect it: puddles show the buildings, lights and sky, wet asphalt a blurred version, with the roughness deciding the blur.
let probeRT: THREE.WebGLRenderTarget | null = null, probeT = 0, probeOn = false;
const probeMats = (): THREE.MeshStandardMaterial[] => [terrainMat, ...(driveSurfaces.map((m) => m.material) as THREE.MeshStandardMaterial[])].filter(Boolean);
// Off: the snapshot is re-taken from a new spot every few tenths of a second, so the reflections popped and jumped around on the wet asphalt like a moving light.
// Wet roads and puddles reflect the (stable) scene environment instead.
const DYNAMIC_PROBE = false;
function updateProbe(dt: number): void {
  const need = DYNAMIC_PROBE && !!driving && !mapMode && !replay.active && (wx.cur.wet > 0.25 || poolLevel > 0.1);
  if (!need) {
    if (probeOn) { probeOn = false; for (const m of probeMats()) { m.envMap = null; m.needsUpdate = true; } probeRT?.dispose(); probeRT = null; }
    return;
  }
  probeT -= dt;
  if (probeT > 0 && probeRT) return;
  probeT = 0.8;
  const s = driving!;
  const hide: THREE.Object3D[] = [s.car, spray.points, dust.points, forestGroup, scapeGroup];
  const was = hide.map((o) => o.visible);
  hide.forEach((o) => { o.visible = false; });
  if (!pmrem) return;
  const next = pmrem.fromScene(scene, 0, 1, 14000, { size: 96, position: new THREE.Vector3(s.pos.x, s.car.position.y + 2.5, s.pos.z) });
  hide.forEach((o, i) => { o.visible = was[i]; });
  const old = probeRT; probeRT = next;
  const strength = 0.55 + 0.9 * Math.max(wx.cur.wet, poolLevel);
  for (const m of probeMats()) { m.envMap = next.texture; m.envMapIntensity = strength; if (!probeOn) m.needsUpdate = true; }
  probeOn = true;
  old?.dispose();
}
function tintClouds(sun: number, sky: number): void {
  const c = new THREE.Color(0xffffff).lerp(new THREE.Color(sun), 0.12).lerp(new THREE.Color(sky), 0.05);
  for (const l of cloudLayers) (l.mesh.material as THREE.MeshBasicMaterial).color.copy(c);
}

// ---------- music ----------
// Fixed menu theme and shuffled race playlist. Browsers only
// allow audio after a first click or key press, so playback starts on the first gesture. Tracks crossfade.
const MUSIC_BASE = '/games/apex/music/';
let musicVol = 1;
try { const v = parseFloat(localStorage.getItem('apex.musicVol') ?? ''); if (!Number.isNaN(v)) musicVol = Math.min(1, Math.max(0, v)); } catch { /* storage blocked */ }
let musicDuck = 1;                      // stays full 1.0 in-race so player controls exact Music vs Engine vs SFX mix!
let musicWanted: 'menu' | 'drive' = 'menu';
let musicUnlocked = false;
import { racePlaylist } from './raceMusic';
let lastRaceTrack = '';
try { lastRaceTrack = localStorage.getItem('apex.lastRaceTrack') ?? ''; } catch { /* private mode */ }
const nextRaceTrack = racePlaylist(lastRaceTrack);
let curAudio: HTMLAudioElement | null = null;
let fadeSequence = 0;
function fadeTo(a: HTMLAudioElement, target: number, ms: number, done?: () => void): void {
  // A new transition supersedes the results-screen fade, including instant replay.
  const token = String(++fadeSequence);
  a.dataset.fade = token;
  const from = a.volume, t0 = performance.now();
  const tick = (): void => {
    if (a.dataset.fade !== token) return;
    const k = Math.min(1, (performance.now() - t0) / ms);
    a.volume = Math.min(1, Math.max(0, from + (target - from) * k));
    if (k < 1) requestAnimationFrame(tick); else done?.();
  };
  tick();
}
let musicLists: { menu: { file: string }[]; drive: { file: string }[] } = { menu: [{ file: 'menu0.mp3' }], drive: [{ file: 'drive0.mp3' }] };
let musicInFlight = false;
function syncBootAudioPill(state: 'playing' | 'tap'): void {
  const btn = document.getElementById('bootAudioBtn');
  const lbl = document.getElementById('bootAudioLabel');
  if (!btn || !lbl) return;
  if (state === 'playing') {
    btn.classList.add('is-playing');
    lbl.textContent = 'SOUNDTRACK PLAYING';
  } else {
    btn.classList.remove('is-playing');
    lbl.textContent = 'TAP ANYWHERE FOR SOUNDTRACK';
  }
}

function playMusic(kind: 'menu' | 'drive', allowAutoplayProbe = false, newRace = false): void {
  musicWanted = kind;
  if (!musicUnlocked && !allowAutoplayProbe) return;
  if (!newRace && curAudio && curAudio.dataset.kind === kind && !curAudio.paused && !curAudio.ended) {
    syncBootAudioPill('playing');
    return;
  }
  if (musicInFlight && !musicUnlocked) return;
  const file = kind === 'menu' ? 'menu0.mp3' : nextRaceTrack(musicLists.drive);
  if (!file) return;
  const next = new Audio(MUSIC_BASE + file);
  next.dataset.kind = kind;
  next.dataset.file = file;
  next.volume = 0;
  next.loop = false;
  next.onended = () => { if (curAudio === next && musicWanted === kind) playMusic(kind); };
  musicInFlight = true;
  next.play().then(() => {
    musicInFlight = false;
    if (musicWanted !== kind) { next.pause(); return; }
    if (kind === 'drive') {
      try { localStorage.setItem('apex.lastRaceTrack', file); } catch { /* private mode */ }
    }
    musicUnlocked = true;
    removeEventListener('pointerdown', unlockMusic);
    removeEventListener('keydown', unlockMusic);
    const prev = curAudio;
    curAudio = next;
    syncBootAudioPill('playing');
    fadeTo(next, musicVol * musicDuck, 1600);
    if (prev) fadeTo(prev, 0, 1200, () => { prev.pause(); });
  }).catch(() => {
    musicInFlight = false;
    if (!musicUnlocked) {
      syncBootAudioPill('tap');
    }
  });
}
function setMusicVolume(v: number): void {
  musicVol = v;
  if (curAudio) { curAudio.dataset.fade = String(++fadeSequence); curAudio.volume = Math.min(1,v * musicDuck); }
  if (replayMusic) replayMusic.volume = Math.min(1, v * musicDuck);
  try { localStorage.setItem('apex.musicVol', String(v)); } catch { /* storage blocked */ }
}
function setMusicDuck(d: number): void {
  musicDuck = d;
  if (curAudio) fadeTo(curAudio, musicVol * d, 600);
}
const unlockMusic = (): void => {
  if (musicUnlocked) return;
  musicUnlocked = true;
  removeEventListener('pointerdown', unlockMusic);
  removeEventListener('keydown', unlockMusic);
  playMusic(musicWanted);
};
addEventListener('pointerdown', unlockMusic);
addEventListener('keydown', unlockMusic);
// Kick off the Apex menu soundtrack right on the full-page boot splash screen (autoplays immediately when browser allows,
// otherwise cleanly arms the splash tap-anywhere audio trigger so it starts seamlessly during loading!)
fetch(MUSIC_BASE + 'music.json', {cache:'no-cache'})
  .then((r) => r.json())
  .then((m) => { musicLists = m; })
  .catch(() => undefined)
  .finally(() => { if (musicWanted === 'menu') playMusic('menu', true); });

// ---------- map screen (game menu feel) ----------
const MAP_BG = 0x070b12;
const vignette = document.createElement('div');
vignette.style.cssText = 'position:fixed;inset:0;pointer-events:none;display:none;background:radial-gradient(ellipse at 60% 50%,rgba(0,0,0,0) 40%,rgba(10,0,16,.6) 100%),linear-gradient(0deg,rgba(26,0,38,.88) 0%,rgba(26,0,38,0) 38%),linear-gradient(180deg,rgba(26,0,38,.7) 0%,rgba(26,0,38,0) 24%)';
document.body.appendChild(vignette);
// a small tag that stays on screen the whole time: this build is a pre-alpha
{
  const tag = document.createElement('div');
  tag.textContent = 'PRE-ALPHA';
  tag.style.cssText = 'position:fixed;left:12px;bottom:10px;z-index:40;pointer-events:none;font:700 10px Outfit,Inter,sans-serif;letter-spacing:.24em;color:rgba(255,255,255,.78);padding:3px 9px;border:1px solid rgba(255,140,0,.55);border-radius:999px;background:rgba(10,12,24,.55)';
  document.body.appendChild(tag);
}
const menuEl = document.createElement('div');
menuEl.id = 'menu';
menuEl.style.cssText = 'position:fixed;inset:0;display:none;pointer-events:none;font-family:Inter,Manrope,sans-serif;color:#fff;user-select:none';
menuEl.innerHTML = `
  <div id="menuLeft" style="position:absolute;left:44px;top:26px;bottom:64px;display:flex;flex-direction:column">
  <div id="menuTitle" style="width:440px;flex:none">
    <img src="/games/apex/brand/apex-logo.svg" alt="Plajah Motorsport: Apex" style="display:block;width:400px;max-width:60vw;height:auto;filter:drop-shadow(0 4px 18px rgba(0,0,0,.55))" />
    <div style="margin-top:6px;display:flex;align-items:center;gap:10px"><span style="padding:2px 8px;border:1px solid rgba(255,140,0,.7);border-radius:999px;font:600 11px Outfit,sans-serif;letter-spacing:.16em;color:#fff;background:rgba(212,0,85,.35)">PRE-ALPHA</span><span style="font:500 12px 'JetBrains Mono',monospace;color:rgba(208,188,255,.75)">Ironport &middot; the Great Lakes coast &middot; 150 km&sup2;</span></div>
  </div>
  </div>`;
document.body.appendChild(menuEl);
// the cards live in one vertical column of stacks under the logo; the map pans to the card in focus (menuStack.ts)
const OVERVIEW_AT = new THREE.Vector3(1300, 0, 150);
let menuFocusAt: THREE.Vector3 | null = null;
function panMapTo(p: MapPoint | null): void {
  if (menuEl.style.display === 'none' || briefEl.style.display === 'block' || cineOn || driving) return;
  const t = p ? new THREE.Vector3(p.x, 0, p.z) : OVERVIEW_AT;
  if (menuFocusAt && menuFocusAt.distanceToSquared(t) < 1) return;
  menuFocusAt = t.clone();
  const off = camera.position.clone().sub(controls.target);                  // keep the current orbit angle: the view slides over, it doesn't jump
  off.setLength(p ? 5400 : 6900);                                            // a little closer on a place, the overview height otherwise
  look(t.clone().add(off), t);
}
const menuStack = createMenuStack(panMapTo);
(menuEl.querySelector('#menuLeft') as HTMLElement).appendChild(menuStack.el);
addEventListener('keydown', (e) => {
  if (menuEl.style.display === 'none' || cineOn || driving || briefEl.style.display === 'block' || !bootDismissed) return;
  // Settings open over the menu owns the keys: arrows move its sliders and selects, Space / Enter its checkboxes and buttons (the menu took them before)
  if (settingsEl.style.display === 'block' || (e.target instanceof HTMLElement && e.target.closest('#panel, input, select, textarea'))) return;
  if (menuStack.key(e)) e.preventDefault();
});
const MAP_EVENTS: { id: string; tag: string; name: string; sub: string; color: string; act: () => void }[] = [
  { id: 'city', tag: 'CITY CIRCUIT', name: 'Ironport Grand Circuit', sub: '4.2 km · 13 corners · downtown streets', color: '#FF8C00', act: () => openBrief('city') },
  { id: 'cliff', tag: 'ROAD COURSE', name: 'Great Lakes Cliff Raceway', sub: '9.8 km · tunnel · 135 m lake-view climb', color: '#00DAF3', act: () => openBrief('cliff') },
  { id: 'rally', tag: 'RALLY STAGE', name: 'Pinewood Rally Stage', sub: '11 km · gravel · forest trail', color: '#D40055', act: () => openBrief('rally') },
  { id: 'superior', tag: 'MOUNTAIN CIRCUIT', name: 'Superior Range Circuit', sub: '23 km · cliff highway + Glacier Pass', color: '#7FD1FF', act: () => openBrief('superior') },
  { id: 'escarpment', tag: 'MOUNTAIN CIRCUIT', name: 'Escarpment Circuit', sub: '10.4 km · the Stair · crest viaduct', color: '#FFB86B', act: () => openBrief('escarpment') },
  { id: 'ind', tag: 'STREET COURSE', name: 'Ironworks Industrial Circuit', sub: '5.3 km · rail-yard bridge · harbour hairpin', color: '#9bb0c8', act: () => openBrief('ind') },
  { id: 'harb', tag: 'STREET COURSE', name: 'Harbor District Street Circuit', sub: '5.4 km · piers · container yards', color: '#6fb7d8', act: () => openBrief('harb') },
  { id: 'civ', tag: 'STREET COURSE', name: 'Civic Riverfront Street Circuit', sub: '5.4 km · riverwalk · opera to the beach', color: '#e8b04a', act: () => openBrief('civ') },
  { id: 'free', tag: 'FREE ROAM', name: 'Explore the region', sub: 'Port Halcyon · dunes · harbor · freeway', color: '#D0BCFF', act: () => openBrief('free') },
];
/** where a circuit card points the map: the circuit's middle (free roam: the coastal highway start) */
function eventAt(id: string): MapPoint | null {
  if (id === 'free') return { x: -4600, z: 1800 };
  const c = meta?.circuits[BRIEFS[id]?.drive ?? ''];
  if (!c) return null;
  const m = centroid(c);
  return { x: m.x, z: m.z };
}
for (const ev of MAP_EVENTS) {
  const b = document.createElement('div');
  b.style.cssText = `flex:0 0 288px;scroll-snap-align:center;padding:14px 18px;border-radius:24px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(155deg,rgba(32,6,48,.88),rgba(14,4,24,.90));cursor:pointer;transition:transform .2s cubic-bezier(.2,0,0,1),border-color .2s,box-shadow .2s;box-shadow:0 10px 30px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.07)`;
  const plan = WEATHER_PLAN[ev.id], worst = WEATHERS[worstOf(plan)];
  b.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><span style="width:8px;height:8px;border-radius:50%;background:${ev.color};box-shadow:0 0 10px ${ev.color}"></span><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:${ev.color}">${ev.tag}</span><span style="margin-left:auto;font:600 11px Outfit,sans-serif;letter-spacing:.08em;color:#D0BCFF">${worst.icon} ${worst.temp}&deg;C</span></div><div style="font:600 19px Outfit,sans-serif;margin:5px 0 3px">${ev.name}</div><div style="font:400 12px Inter,sans-serif;color:rgba(255,255,255,.62)">${ev.sub}</div><div style="font:500 11px Inter,sans-serif;color:rgba(208,188,255,.85);margin-top:6px;letter-spacing:.03em">Forecast: ${forecastText(plan)}</div>`;
  let focusTimer = 0;
  b.onmouseenter = () => { const drive = BRIEFS[ev.id]?.drive; if (drive) { clearTimeout(focusTimer); focusTimer = window.setTimeout(() => focusCircuitLoad(drive), 300); }      // a card held in focus starts its circuit loading
    if (wxOverride === 'auto') wx.setWeather(worstOf(WEATHER_PLAN[ev.id]), false, true); b.style.transform = 'translateX(6px)'; b.style.borderColor = ev.color; b.style.boxShadow = `0 10px 34px rgba(0,0,0,.45),0 0 22px ${ev.color}55`; };
  b.onmouseleave = () => { clearTimeout(focusTimer); if (wxOverride === 'auto' && briefEl.style.display === 'none') wx.setWeather('partly', false, true); b.style.transform = ''; b.style.borderColor = 'rgba(255,255,255,.10)'; b.style.boxShadow = '0 10px 30px rgba(0,0,0,.35)'; };
  b.onclick = ev.act;
  menuStack.add(stackForTag(ev.tag), b, () => eventAt(ev.id));
}
const topActionBar = document.createElement('div');
topActionBar.id = 'topActionBar';
document.body.appendChild(topActionBar);
const backBtn = document.createElement('button');
backBtn.id = 'backMapBtn';
backBtn.textContent = '← MAP';
backBtn.style.cssText = 'height:40px;padding:0 18px;background:rgba(26,0,38,.72);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:999px;backdrop-filter:blur(12px);font:600 12px Outfit,sans-serif;letter-spacing:.16em;cursor:pointer;display:none';
backBtn.onclick = () => preset('overview');
function makeMapBackdrop(): THREE.CanvasTexture {
  const W = 2048, H = 1152, c = document.createElement('canvas');
  c.width = IS_PHONE ? 1024 : W; c.height = IS_PHONE ? 576 : H;
  const g = c.getContext('2d')!;
  if (IS_PHONE) g.scale(0.5, 0.5);
  const bg = g.createRadialGradient(W * 0.68, H * 0.5, 80, W * 0.62, H * 0.52, W * 0.8);
  bg.addColorStop(0, '#5a0a7e'); bg.addColorStop(0.42, '#2a0640'); bg.addColorStop(1, '#0a0210');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // topographic contour rings
  const cx = W * 0.7, cy = H * 0.52;
  for (let k = 1; k < 46; k++) {
    g.beginPath();
    for (let i = 0; i <= 240; i++) {
      const a = (i / 240) * Math.PI * 2;
      const r = k * 30 + 22 * Math.sin(3 * a + k * 0.35) + 14 * Math.sin(5 * a - k * 0.2) + 9 * Math.sin(9 * a + k * 0.6);
      const x = cx + Math.cos(a) * r * 1.35, y = cy + Math.sin(a) * r * 0.95;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
    g.strokeStyle = `rgba(208,188,255,${k % 5 === 0 ? 0.30 : 0.13})`;
    g.lineWidth = k % 5 === 0 ? 1.6 : 1;
    g.stroke();
  }
  // fine grid with heavier lines every fifth
  for (let x = 0; x < W; x += 64) { g.strokeStyle = x % 320 === 0 ? 'rgba(208,188,255,.18)' : 'rgba(208,188,255,.06)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y < H; y += 64) { g.strokeStyle = y % 320 === 0 ? 'rgba(208,188,255,.18)' : 'rgba(208,188,255,.06)'; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  // orange accent slashes and corner ticks
  g.fillStyle = 'rgba(212,0,85,.30)';
  for (let i = 0; i < 5; i++) { g.save(); g.translate(W * 0.43 + i * 26, 0); g.transform(1, 0, -0.45, 1, 0, 0); g.fillRect(0, 0, 10 - i, H); g.restore(); }
  g.strokeStyle = 'rgba(255,140,0,.7)'; g.lineWidth = 2;
  for (const [x, y, dx, dy] of [[40, 40, 1, 1], [W - 40, 40, -1, 1], [40, H - 40, 1, -1], [W - 40, H - 40, -1, -1]]) { g.beginPath(); g.moveTo(x, y + dy * 60); g.lineTo(x, y); g.lineTo(x + dx * 60, y); g.stroke(); }
  // coordinates and tick scale
  g.font = '600 15px JetBrains Mono, monospace'; g.fillStyle = 'rgba(208,188,255,.65)';
  g.fillText('42.33° N   83.05° W', W - 330, H - 56);
  g.fillText('IRONPORT  ·  LAKE MICHIGAN COAST', W - 410, 70);
  g.fillText('N', W * 0.7 - 5, 60);
  g.strokeStyle = 'rgba(208,188,255,.4)'; g.lineWidth = 1;
  g.beginPath(); g.arc(W * 0.7, 120, 26, 0, Math.PI * 2); g.moveTo(W * 0.7, 80); g.lineTo(W * 0.7, 160); g.moveTo(W * 0.7 - 40, 120); g.lineTo(W * 0.7 + 40, 120); g.stroke();
  for (let x = 120; x < W - 120; x += 16) { g.beginPath(); g.moveTo(x, H - 40); g.lineTo(x, H - 40 - (x % 80 === 0 ? 14 : 6)); g.stroke(); }
  // ---- race theme ----
  // speed streaks sweeping left to right
  for (let i = 0; i < 70; i++) {
    const y = ((i * 97) % 100) / 100 * H, len = 160 + ((i * 53) % 100) * 6, x = ((i * 211) % 100) / 100 * W - 80;
    const gr = g.createLinearGradient(x, y, x + len, y - len * 0.12);
    gr.addColorStop(0, 'rgba(255,140,0,0)'); gr.addColorStop(0.7, `rgba(${i % 3 ? '255,140,0' : '212,0,85'},${0.07 + (i % 5) * 0.03})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.strokeStyle = gr; g.lineWidth = 1 + (i % 3); g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y - len * 0.12); g.stroke();
  }
  // ghost track outline (a closed circuit silhouette) behind the map
  g.save();
  g.translate(W * 0.64, H * 0.5); g.rotate(-0.18);
  g.beginPath();
  const tp: number[][] = [[-420, -90], [-300, -230], [-90, -250], [60, -170], [230, -250], [420, -180], [470, -20], [330, 90], [380, 230], [150, 270], [-60, 170], [-240, 250], [-430, 150], [-500, 20]];
  g.moveTo((tp[0][0] + tp[tp.length - 1][0]) / 2, (tp[0][1] + tp[tp.length - 1][1]) / 2);
  for (let i = 0; i < tp.length; i++) { const a = tp[i], b = tp[(i + 1) % tp.length]; g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
  g.closePath();
  g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 34; g.stroke();
  g.setLineDash([22, 22]); g.strokeStyle = 'rgba(255,140,0,.38)'; g.lineWidth = 2.5; g.stroke(); g.setLineDash([]);
  g.restore();
  // tyre tread marks sweeping across the lower left
  g.strokeStyle = 'rgba(0,0,0,.30)'; g.lineWidth = 14;
  for (const off of [0, 26]) { g.beginPath(); g.moveTo(-40, H * 0.86 + off); g.bezierCurveTo(W * 0.18, H * 0.74 + off, W * 0.3, H * 0.96 + off, W * 0.5, H * 0.82 + off); g.stroke(); }
  // solid brand rails along the bottom and top edges (ember gradient with a lap-marker notch)
  for (const [y0, hh] of [[H - 22, 6], [16, 3]] as [number, number][]) {
    const rg = g.createLinearGradient(0, 0, W, 0);
    rg.addColorStop(0, 'rgba(212,0,85,0)'); rg.addColorStop(0.18, 'rgba(212,0,85,.85)'); rg.addColorStop(0.62, 'rgba(255,140,0,.85)'); rg.addColorStop(1, 'rgba(255,140,0,0)');
    g.fillStyle = rg; g.fillRect(0, y0, W, hh);
  }
  g.fillStyle = 'rgba(255,255,255,.75)'; g.fillRect(W * 0.62 - 2, H - 30, 4, 14);
  // rev counter arc and lap readout (bottom left)
  g.save(); g.translate(150, H - 150);
  g.lineWidth = 10; g.strokeStyle = 'rgba(208,188,255,.25)'; g.beginPath(); g.arc(0, 0, 92, Math.PI * 0.75, Math.PI * 2.25); g.stroke();
  g.strokeStyle = 'rgba(255,140,0,.8)'; g.beginPath(); g.arc(0, 0, 92, Math.PI * 1.9, Math.PI * 2.25); g.stroke();
  for (let i = 0; i <= 12; i++) { const a = Math.PI * 0.75 + (Math.PI * 1.5) * i / 12; g.strokeStyle = 'rgba(220,240,255,.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(Math.cos(a) * 74, Math.sin(a) * 74); g.lineTo(Math.cos(a) * 86, Math.sin(a) * 86); g.stroke(); }
  g.rotate(-0.4); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(70, 0); g.stroke();
  g.restore();
  g.font = '700 44px JetBrains Mono, monospace'; g.fillStyle = 'rgba(255,255,255,.36)'; g.fillText('00:00.000', 280, H - 118);
  g.font = '700 13px JetBrains Mono, monospace'; g.fillStyle = 'rgba(255,140,0,.75)'; g.fillText('BEST LAP   --:--.---', 282, H - 92);
  // sector bars and a large ghost race number
  for (let i = 0; i < 3; i++) { g.fillStyle = ['rgba(0,218,243,.65)', 'rgba(255,140,0,.65)', 'rgba(212,0,85,.65)'][i]; g.fillRect(W - 470 + i * 140, 112, 130, 6); }
  g.font = '700 12px JetBrains Mono, monospace'; g.fillStyle = 'rgba(208,188,255,.7)'; g.fillText('S1', W - 470, 140); g.fillText('S2', W - 330, 140); g.fillText('S3', W - 190, 140);
  g.font = '800 420px Outfit, sans-serif'; g.fillStyle = 'rgba(255,255,255,.04)'; g.fillText('01', W * 0.52, H * 0.86);
  // chevron arrows pointing into the map
  for (let i = 0; i < 5; i++) { const x = W * 0.4 + i * 34; g.strokeStyle = `rgba(255,140,0,${0.16 + i * 0.07})`; g.lineWidth = 7; g.beginPath(); g.moveTo(x, H * 0.46); g.lineTo(x + 22, H * 0.5); g.lineTo(x, H * 0.54); g.stroke(); }
  // vignette
  const vg = g.createRadialGradient(W * 0.6, H * 0.5, H * 0.35, W * 0.6, H * 0.5, W * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.42)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let mapBackdrop: THREE.CanvasTexture | null = null;
const gearBtn = document.createElement('button');
gearBtn.id = 'gearBtn';
gearBtn.setAttribute('aria-label', 'Settings');
gearBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
gearBtn.style.cssText = 'width:42px;height:42px;padding:0;display:flex;align-items:center;justify-content:center;background:rgba(26,0,38,.72);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:50%;backdrop-filter:blur(12px);cursor:pointer';
const fsBtn = document.createElement('button');
fsBtn.id = 'fsBtn';
fsBtn.type = 'button';
fsBtn.setAttribute('aria-label', 'Toggle full screen');
fsBtn.title = 'Toggle full screen';
fsBtn.style.cssText = 'height:42px;min-width:42px;padding:0 12px;display:inline-flex;align-items:center;justify-content:center;background:rgba(26,0,38,.72);color:#aef7ff;border:1px solid rgba(0,218,243,.42);border-radius:999px;backdrop-filter:blur(12px);font:700 11px Outfit,sans-serif;letter-spacing:.12em;cursor:pointer';
bindFullscreenButton(fsBtn, { enterLabel: '⛶', exitLabel: '✕ FS', lockLandscape: false });
const settingsEl = document.getElementById('panel') as HTMLElement;
glassSelects(settingsEl);                          // frosted purple dropdowns with an orange highlight (the browser's own option list is white on white here)
bindFullscreenButton(document.getElementById('fullScreenBtn'), { enterLabel: '⛶ FULL SCREEN', exitLabel: '✕ EXIT FULL SCREEN', lockLandscape: false });
const toggleSettings = (open?: boolean): void => { settingsEl.style.display = (open ?? settingsEl.style.display !== 'block') ? 'block' : 'none'; };
gearBtn.onclick = () => toggleSettings();
const cineBtn = document.createElement('button');
cineBtn.id = 'heroShowcaseBtn';
cineBtn.textContent = 'HERO SHOWCASE';
cineBtn.style.cssText = 'height:38px;padding:0 14px;display:inline-flex;align-items:center;background:rgba(26,0,38,.72);color:#00DAF3;border:1px solid rgba(0,218,243,.42);border-radius:999px;backdrop-filter:blur(12px);font:700 11px Outfit,sans-serif;letter-spacing:.16em;cursor:pointer';
cineBtn.onclick = (e) => { e.stopPropagation(); startCine(); };
const onlineHubBtn = document.createElement('button');
onlineHubBtn.id = 'onlineHubBtn';
onlineHubBtn.textContent = 'ONLINE';
onlineHubBtn.style.cssText = 'height:38px;padding:0 15px;display:inline-flex;align-items:center;gap:6px;background:linear-gradient(90deg,rgba(212,0,85,.82),rgba(255,140,0,.82));color:#fff;border:1px solid rgba(255,255,255,.26);border-radius:999px;backdrop-filter:blur(12px);font:800 11px Outfit,sans-serif;letter-spacing:.16em;cursor:pointer;box-shadow:0 6px 20px rgba(212,0,85,.35)';
const launchOnlineHub = (initialTab: 'world' | 'race' = 'race', circuitId = 'ironport_grand_circuit'): void => {
  openOnlineMultiplayerHub(onlineSession, {
    apiBase: RT_API,
    circuitId,
    initialTab,
    onEnterOpenWorld: () => {
      startDrive('free');
    },
    onEnterGrid: (chosenCircuit) => {
      const cid = chosenCircuit || circuitId;
      startDrive(cid);
      // Human field only when racing on the Plajah Realtime server so server standings match what everyone sees
      if (onlineSession.rt) {
        if (competition) competition.racers = competition.racers.filter((r) => r.isPlayer);
        aiGroup.clear(); aiMeshes = [];
      }
    },
    onBanner: (t, k) => showBanner(t, k, 5200),
    onCancel: () => { /* stays on current view */ },
  });
};
onlineHubBtn.onclick = (e) => { e.stopPropagation(); launchOnlineHub(onlineSession.mode === 'persistent_world' ? 'world' : 'race'); };
// Live Ironport Transit & Aviation Schedule Board (Halcyon Intl Airport Flights + Operating Freight & Passenger Rail)
const transitBtn = document.createElement('button');
transitBtn.id = 'transitBtn';
transitBtn.textContent = 'TRANSIT';
transitBtn.style.cssText = 'height:38px;padding:0 14px;display:inline-flex;align-items:center;gap:6px;background:rgba(16,8,30,.78);color:#00DAF3;border:1px solid rgba(0,218,243,.45);border-radius:999px;backdrop-filter:blur(12px);font:800 11px Outfit,sans-serif;letter-spacing:.16em;cursor:pointer';
topActionBar.append(transitBtn, onlineHubBtn, cineBtn, backBtn, fsBtn, gearBtn);
const transitPanel = document.createElement('div');
transitPanel.id = 'transitPanel';
transitPanel.style.cssText = 'position:fixed;right:20px;top:66px;width:min(440px,94vw);max-height:76vh;overflow:auto;padding:16px 18px;border-radius:20px;background:rgba(14,5,26,.92);border:1px solid rgba(0,218,243,.35);backdrop-filter:blur(18px);box-shadow:0 24px 70px rgba(0,0,0,.68);color:#f3ecff;font:400 12px/1.45 Inter,system-ui,sans-serif;display:none;z-index:55';
// Static header + action buttons live outside the 1 Hz table refresh so clicks NEVER drop during live timetable updates!
transitPanel.innerHTML = `
  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
    <div><div style="font:800 10px 'JetBrains Mono',monospace;letter-spacing:.22em;color:#00DAF3">IRONPORT LIVE OPERATIONS</div><div style="font:900 17px Outfit,sans-serif">AIRPORT &amp; RAIL TIMETABLE</div></div>
    <button id="transitClose" type="button" style="padding:5px 11px;border-radius:999px;background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.16);font:700 10px Outfit,sans-serif;cursor:pointer">CLOSE</button>
  </div>
  <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">
    <button id="tJumpAirport" type="button" style="padding:6px 11px;border-radius:999px;background:linear-gradient(90deg,#00DAF3,#00a6d6);color:#090312;border:0;font:800 10px Outfit,sans-serif;letter-spacing:.1em;cursor:pointer">WATCH AIRPORT</button>
    <button id="tDriveAirport" type="button" style="padding:6px 11px;border-radius:999px;background:rgba(0,218,243,.14);color:#00DAF3;border:1px solid rgba(0,218,243,.4);font:700 10px Outfit,sans-serif;cursor:pointer">DRIVE AIRPORT</button>
    <button id="tJumpKettle" type="button" style="padding:6px 11px;border-radius:999px;background:linear-gradient(90deg,#D40055,#FF8C00);color:#fff;border:0;font:800 10px Outfit,sans-serif;letter-spacing:.1em;cursor:pointer">WATCH RAIL TOWN</button>
    <button id="tDriveKettle" type="button" style="padding:6px 11px;border-radius:999px;background:rgba(255,140,0,.14);color:#FF8C00;border:1px solid rgba(255,140,0,.4);font:700 10px Outfit,sans-serif;cursor:pointer">DRIVE KETTLE CROSSING</button>
  </div>
  <div style="display:flex;align-items:center;gap:8px;margin:2px 0 10px"><span style="font:800 10px 'JetBrains Mono',monospace;letter-spacing:.16em;color:#ffd24a">STATION</span><select id="tStation" style="flex:1;padding:5px 8px;border-radius:10px;background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.18);font:600 12px Outfit,sans-serif"></select></div>
  <div id="transitTables"></div>`;
document.body.appendChild(transitPanel);
const transitTablesEl = transitPanel.querySelector('#transitTables') as HTMLElement;
let transitOpen = false;
let lastTransitRenderMs = 0;
const transitStationEl = transitPanel.querySelector('#tStation') as HTMLSelectElement;
transitStationEl.onchange = () => { lastTransitRenderMs = 0; renderTransitBoard(); };
transitStationEl.onclick = (e) => e.stopPropagation();
function renderTransitBoard(): void {
  if (!transitOpen) return;
  const flights = simLayer?.world.air?.schedule() ?? [];
  const T = simLayer?.world.trains ?? null;
  const trains = T?.schedule() ?? [];
  const fmtEta = (s: number): string => s <= 2 ? 'NOW' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
  // railway time: clock times, except in the 24H showcase (the sky runs 120x, the trains 1:1), where the boards count down
  const clockOn = todMode !== 'dynamic';
  const when = (abs: number): string => clockOn ? clockText(abs) : fmtEta(Math.max(0, Math.round(abs - (T?.now ?? 0))));
  // the station list (passenger stops), the nearest one to the camera chosen the first time
  if (T && !transitStationEl.options.length) {
    const sts = T.stations().filter((x) => x.kind === 'station' || x.kind === 'halt');
    let best = '', bd = Infinity;
    for (const st of sts) { const o = document.createElement('option'); o.value = st.id; o.textContent = st.name; transitStationEl.appendChild(o); const d = Math.hypot(st.x - camera.position.x, st.z - camera.position.z); if (d < bd) { bd = d; best = st.id; } }
    transitStationEl.value = best;
  }
  const deps = T && transitStationEl.value ? T.departures(transitStationEl.value, 8) : [];
  const depRows = deps.length
    ? deps.map((d) => `<tr style="border-bottom:1px solid rgba(255,255,255,.07)"><td style="padding:5px 4px;font:700 12px 'JetBrains Mono',monospace;color:#ffd24a">${when(d.time)}</td><td style="padding:5px 4px">${d.dest}<div style="font-size:10px;opacity:.6">${d.serviceNo} · ${d.lineName}</div></td><td style="padding:5px 4px;text-align:center;font:700 11px 'JetBrains Mono',monospace">${d.platform}</td><td style="padding:5px 4px;text-align:right;font:700 10px 'JetBrains Mono',monospace;color:${d.status === 'boarding' ? '#3dff8a' : d.status === 'late' ? '#ff7b8a' : '#e0d6ff'}">${d.status === 'boarding' ? 'BOARDING' : d.status === 'late' ? 'EXP ' + when(d.expected) : d.status === 'due' ? 'DUE' : 'ON TIME'}</td></tr>`).join('')
    : `<tr><td colspan="4" style="padding:8px;opacity:.6">${T ? 'No more departures today' : 'Rail timetable initializing…'}</td></tr>`;
  const flightRows = flights.length
    ? flights.map((f) => `<tr style="border-bottom:1px solid rgba(255,255,255,.07)"><td style="padding:5px 4px;font:700 11px 'JetBrains Mono',monospace;color:${f.direction === 'ARR' ? '#00DAF3' : '#FF8C00'}">${f.flightNo}</td><td style="padding:5px 4px">${f.city}</td><td style="padding:5px 4px;font:700 10px 'JetBrains Mono',monospace">${f.gateLabel}</td><td style="padding:5px 4px;font:700 10px 'JetBrains Mono',monospace;color:#ffd166">${f.status}</td><td style="padding:5px 4px;text-align:right;font:600 11px 'JetBrains Mono',monospace">${fmtEta(f.etaSec)}</td></tr>`).join('')
    : '<tr><td colspan="5" style="padding:8px;opacity:.6">Airport initializing…</td></tr>';
  const trainRows = trains.length
    ? trains.map((t) => `<tr style="border-bottom:1px solid rgba(255,255,255,.07)"><td style="padding:5px 4px;font:700 11px 'JetBrains Mono',monospace;color:${t.kind === 'passenger' ? '#68f2ff' : '#ffb86c'}">${t.serviceNo}</td><td style="padding:5px 4px">${t.dest}<div style="font-size:10px;opacity:.6">next ${t.nextStop}</div></td><td style="padding:5px 4px;font:700 10px 'JetBrains Mono',monospace;color:${t.state === 'dwell' ? '#00f5d4' : t.delaySec >= 120 ? '#ff7b8a' : '#e0d6ff'}">${t.state === 'dwell' ? 'AT STATION' : t.state === 'hold' ? 'SIGNAL' : `${t.speedKmh} km/h`}${t.delaySec >= 120 ? ` · +${Math.round(t.delaySec / 60)}m` : ''}</td><td style="padding:5px 4px;text-align:right;font:600 11px 'JetBrains Mono',monospace">${when(t.due + Math.max(0, t.delaySec))}</td></tr>`).join('')
    : '<tr><td colspan="4" style="padding:8px;opacity:.6">No trains running</td></tr>';
  transitTablesEl.innerHTML = `
    <div style="font:800 10px 'JetBrains Mono',monospace;letter-spacing:.16em;color:#FF8C00;margin:6px 0 4px">${KIPT.name.toUpperCase()} (${KIPT.code} · RWY ${KIPT_RUNWAYS.map((r) => r.name).join(' · ')}) — LIVE FLIGHTS</div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:12px;font-size:11px"><thead><tr style="color:#9db0c8;text-align:left;border-bottom:1px solid rgba(255,255,255,.14)"><th>FLT</th><th>ROUTE</th><th>GATE</th><th>STATUS</th><th style="text-align:right">ETA</th></tr></thead><tbody>${flightRows}</tbody></table>
    <div style="font:800 10px 'JetBrains Mono',monospace;letter-spacing:.16em;color:#ffd24a;margin:6px 0 4px">DEPARTURES — ${transitStationEl.selectedOptions[0]?.textContent ?? ''} · ${clockOn && T ? clockText(T.now) : 'COUNTDOWN (24H SKY)'}</div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:12px;font-size:11px"><thead><tr style="color:#9db0c8;text-align:left;border-bottom:1px solid rgba(255,255,255,.14)"><th>TIME</th><th>TO</th><th style="text-align:center">PLAT</th><th style="text-align:right">STATUS</th></tr></thead><tbody>${depRows}</tbody></table>
    <div style="font:800 10px 'JetBrains Mono',monospace;letter-spacing:.16em;color:#00DAF3;margin:6px 0 4px">IRONPORT REGIONAL RAIL — TRAINS RUNNING</div>
    <table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="color:#9db0c8;text-align:left;border-bottom:1px solid rgba(255,255,255,.14)"><th>TRAIN</th><th>TO</th><th>STATE</th><th style="text-align:right">NEXT</th></tr></thead><tbody>${trainRows}</tbody></table>`;
}
(transitPanel.querySelector('#transitClose') as HTMLButtonElement).onclick = (e) => { e.stopPropagation(); transitOpen = false; transitPanel.style.display = 'none'; };
(transitPanel.querySelector('#tJumpAirport') as HTMLButtonElement).onclick = (e) => { e.stopPropagation(); preset('airport'); };
(transitPanel.querySelector('#tDriveAirport') as HTMLButtonElement).onclick = (e) => { e.stopPropagation(); transitOpen = false; transitPanel.style.display = 'none'; freeSpawn = { p: [...KIPT_SPAWN.p], q: [...KIPT_SPAWN.q] }; startDrive('free'); };
(transitPanel.querySelector('#tJumpKettle') as HTMLButtonElement).onclick = (e) => { e.stopPropagation(); preset('kettle'); };
(transitPanel.querySelector('#tDriveKettle') as HTMLButtonElement).onclick = (e) => { e.stopPropagation(); transitOpen = false; transitPanel.style.display = 'none'; freeSpawn = { p: [-1520, 1380], q: [-1460, 1490] }; startDrive('free'); };
transitBtn.onclick = (e) => {
  e.stopPropagation();
  transitOpen = !transitOpen;
  transitPanel.style.display = transitOpen ? 'block' : 'none';
  if (transitOpen) renderTransitBoard();
};
// Live Cops & Robbers Pursuit HUD Banner (Role, APB/Hideout Distance, Vehicle Health, [F] On Foot)
const pursuitHudEl = document.createElement('div');
pursuitHudEl.id = 'pursuitHud';
pursuitHudEl.style.cssText = 'position:fixed;left:50%;top:62px;transform:translateX(-50%);z-index:35;min-width:min(460px,92vw);padding:10px 18px;border-radius:16px;background:rgba(12,6,24,.88);border:1px solid rgba(255,70,95,.55);backdrop-filter:blur(14px);box-shadow:0 16px 46px rgba(0,0,0,.55);color:#fff;font:600 12px/1.4 Inter,sans-serif;display:none;pointer-events:none';
document.body.appendChild(pursuitHudEl);

// Interactive Police Cruiser Siren ON/OFF + Tone + Air Horn Controls (visible in Cop Pursuit & Free Roam in Police Interceptor)
const policeControlsEl = document.createElement('div');
policeControlsEl.id = 'policeControls';
policeControlsEl.style.cssText = 'position:fixed;left:50%;top:138px;transform:translateX(-50%);z-index:38;display:none;align-items:center;gap:8px;padding:6px 10px;border-radius:999px;background:rgba(9,14,28,.86);border:1px solid rgba(100,175,255,.45);backdrop-filter:blur(12px);box-shadow:0 12px 32px rgba(0,0,0,.48);pointer-events:auto';
policeControlsEl.innerHTML = `
  <button id="sirenToggleBtn" type="button" style="height:30px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.08);color:#dce8ff;font:800 11px Outfit,sans-serif;letter-spacing:.14em;cursor:pointer">SIREN: OFF [G]</button>
  <button id="sirenModeBtn" type="button" style="height:30px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#9ed4ff;font:700 11px Outfit,sans-serif;letter-spacing:.12em;cursor:pointer">TONE: WAIL [T]</button>
  <button id="sirenHornBtn" type="button" style="height:30px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,190,70,.35);background:rgba(255,160,30,.14);color:#ffd57e;font:700 11px Outfit,sans-serif;letter-spacing:.12em;cursor:pointer">AIR HORN [H]</button>
`;
document.body.appendChild(policeControlsEl);
const sirenToggleBtn = policeControlsEl.querySelector('#sirenToggleBtn') as HTMLButtonElement;
const sirenModeBtn = policeControlsEl.querySelector('#sirenModeBtn') as HTMLButtonElement;
const sirenHornBtn = policeControlsEl.querySelector('#sirenHornBtn') as HTMLButtonElement;
function isPlayerPoliceCar(): boolean {
  return !!driving && (pursuitMode?.role === 'cop' || driving.car.userData.carId === 'vernon_police');
}
function syncPoliceControlsUi(): void {
  const show = isPlayerPoliceCar() && !mapMode && !replay.active;
  policeControlsEl.style.display = show ? 'flex' : 'none';
  if (!show) return;
  policeControlsEl.style.top = pursuitMode ? '138px' : '64px';
  const on = gameAudio.isSirenOn;
  const mode = gameAudio.currentSirenMode.toUpperCase();
  sirenToggleBtn.textContent = on ? `SIREN: ON · ${mode} [G]` : 'SIREN: OFF [G]';
  sirenToggleBtn.style.background = on ? 'linear-gradient(90deg,#e0243d,#1e6eff)' : 'rgba(255,255,255,.08)';
  sirenToggleBtn.style.color = on ? '#ffffff' : '#dce8ff';
  sirenToggleBtn.style.boxShadow = on ? '0 0 18px rgba(40,130,255,.55)' : 'none';
  sirenModeBtn.innerHTML = `TONE: ${mode}<span class="plajah-kbm-only"> [T]</span>`;
}
sirenToggleBtn.onclick = (e) => { e.stopPropagation(); gameAudio.toggleSiren(); syncPoliceControlsUi(); };
sirenModeBtn.onclick = (e) => { e.stopPropagation(); gameAudio.cycleSirenMode(); syncPoliceControlsUi(); };
sirenHornBtn.onclick = (e) => { e.stopPropagation(); gameAudio.triggerAirHorn(); };
// developer tools, on the local dev server only: draw roads and zones (F2)
if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) {
  const editBtn = document.createElement('button');
  editBtn.className = 'plajah-kbm-only';
  editBtn.textContent = 'MAP EDIT';
  editBtn.style.cssText = 'position:fixed;right:18px;top:66px;height:34px;padding:0 14px;background:rgba(26,0,38,.62);color:#FF8C00;border:1px solid rgba(255,140,0,.5);border-radius:999px;backdrop-filter:blur(12px);font:700 11px Outfit,sans-serif;letter-spacing:.16em;cursor:pointer;z-index:21';
  editBtn.onclick = () => mapEditor?.toggle();
  document.body.appendChild(editBtn);
}
(document.getElementById('shClose') as HTMLElement).onclick = () => toggleSettings(false);
const devBox = document.querySelector('.sh-dev') as HTMLDetailsElement;
hud.style.display = 'none';
devBox.addEventListener('toggle', () => { hud.style.display = devBox.open ? 'block' : 'none'; });
function applyMapOffset(): void {
  if (mapMode) camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.07, innerWidth, innerHeight); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}

// ---------- photorealistic idle hero showcase: after 25 s on the map menu, curated low-altitude cinema dolly shots glide through Ironport ----------
const cineFade = document.createElement('div');
cineFade.style.cssText = 'position:fixed;inset:0;background:#07030e;opacity:0;pointer-events:none;z-index:15;transition:opacity .95s cubic-bezier(.22,1,.36,1)';
document.body.appendChild(cineFade);
const cineOverlay = document.createElement('div');
cineOverlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:14;display:none;font-family:Outfit,Inter,sans-serif;color:#fff';
cineOverlay.innerHTML = `
  <div style="position:absolute;left:0;right:0;top:0;height:6vh;background:linear-gradient(180deg,rgba(6,2,12,.92),rgba(6,2,12,.72))"></div>
  <div style="position:absolute;left:0;right:0;bottom:0;height:6vh;background:linear-gradient(0deg,rgba(6,2,12,.92),rgba(6,2,12,.72))"></div>
  <div style="position:absolute;inset:0;background:radial-gradient(ellipse at center,transparent 56%,rgba(8,2,16,.48) 100%)"></div>
  <div data-c="cap" style="position:absolute;left:44px;bottom:calc(6vh + 22px);padding:10px 18px;background:rgba(14,6,26,.68);backdrop-filter:blur(12px);border-left:4px solid #FF8C00;border-radius:0 8px 8px 0">
    <div data-c="tag" style="font:700 10px 'JetBrains Mono',monospace;letter-spacing:.26em;color:#00DAF3;text-transform:uppercase">IRONPORT SHOWCASE</div>
    <div data-c="title" style="font:800 20px Outfit,sans-serif;letter-spacing:.08em;margin-top:2px">DOWNTOWN SKYLINE</div>
  </div>
  <div style="position:absolute;right:44px;bottom:calc(6vh + 24px);font:600 11px 'JetBrains Mono',monospace;letter-spacing:.14em;opacity:.72;text-transform:uppercase">Move mouse or press any key to return to map</div>`;
document.body.appendChild(cineOverlay);
const cineTagEl = cineOverlay.querySelector('[data-c="tag"]') as HTMLElement;
const cineTitleEl = cineOverlay.querySelector('[data-c="title"]') as HTMLElement;

interface CineHeroShot {
  from: THREE.Vector3;
  to: THREE.Vector3;
  atFrom: THREE.Vector3;
  atTo: THREE.Vector3;
  dur: number;
  fov: number;
  tod: string;
  wet: number;
  tag: string;
  title: string;
}
let cineOn = false, cineIdx = 0, cineT = 0, cineShots: CineHeroShot[] = [];
let cineSavedLut: { lut: string; amt: number } | null = null;
let cineSavedTod: string | null = null;
let cineBaseFov = 55;
let cineSavedScale: number | null = null;                             // the showcase draws richer than a race on every tier (finer resolution, full trees): restored on exit
let lastInput = performance.now();

function buildCineShots(): CineHeroShot[] {
  const out: CineHeroShot[] = [];
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const g = (x: number, z: number): number => meshH(x, z);
  const add = (
    from: THREE.Vector3,
    to: THREE.Vector3,
    atFrom: THREE.Vector3,
    atTo: THREE.Vector3,
    tag: string,
    title: string,
    opts?: { dur?: number; fov?: number; tod?: string; wet?: number },
  ): void => {
    out.push({
      from,
      to,
      atFrom,
      atTo,
      dur: opts?.dur ?? 9.5,
      fov: opts?.fov ?? 36,
      tod: opts?.tod ?? 'golden',
      wet: opts?.wet ?? 0.18,
      tag,
      title,
    });
  };

  // 1. Low-altitude riverfront push toward the v4 Colab HD Downtown Skyline & RenCen towers (440 m — crisp & haze-free!)
  add(
    V(5080, 46, 1490), V(5320, 34, 1340),
    V(5610, 74, 1140), V(5640, 62, 1080),
    'DOWNTOWN IRONPORT · GOLDEN HOUR', 'WATERFRONT SKYLINE APPROACH',
    { dur: 10, fov: 35, tod: 'golden', wet: 0.24 },
  );
  // 2. Ironport Grand Circuit street-level canyon glide along the main straight & start/finish gantry
  if (cityPath.length > 24) {
    const a = cityPath[cityPath.length - 18], b = cityPath[cityPath.length - 4], c = cityPath[10];
    const ga = g(a.x, a.z), gb = g(b.x, b.z), gc = g(c.x, c.z);
    add(
      V(a.x + 2.4, ga + 3.2, a.z), V(b.x + 1.2, gb + 2.4, b.z),
      V(c.x, gc + 4.5, c.z), V(c.x, gc + 8.5, c.z),
      'IRONPORT GRAND CIRCUIT · STREET CANYON', 'START / FINISH STRAIGHT',
      { dur: 9, fov: 38, tod: 'sunset', wet: 0.38 },
    );
  }
  // 3. Halcyon Gateway cable-stayed bridge low sweeping hero pass
  add(
    V(3160, g(3160, 3140) + 34, 3140), V(3440, g(3440, 2980) + 52, 2980),
    V(3810, 48, 2770), V(3840, 58, 2740),
    'GREAT LAKES CROSSING · SUNSET', 'HALCYON GATEWAY BRIDGE',
    { dur: 9.5, fov: 35, tod: 'sunset', wet: 0.28 },
  );
  // 4. Civic Riverfront: the Grand Opera Hall at dusk, a low push across its lit forecourt (flags, lamps, the reflecting pools) up to the canopy and the
  //    sails; then the marina, gliding low along the pontoons past the masts toward the harbourmaster's office (civicVenues.ts lays both places)
  const OP = civicSpots['opera hall'], OF = civicSpots['opera forecourt'], OD = civicSpots['opera dir'];
  if (OP && OF && OD) {
    const px = -OD[2], pz = OD[0];                                       // across the axis
    const at = (d: number, s: number, h: number): THREE.Vector3 => { const x = OF[0] + OD[0] * d + px * s, z = OF[2] + OD[2] * d + pz * s; return V(x, Math.max(g(x, z), 2.5) + h, z); };
    add(
      at(34, -46, 3.2), at(12, -20, 4.6),
      V(OP[0] + OD[0] * 40, OP[1] + 12, OP[2] + OD[2] * 40), V(OP[0] + OD[0] * 30, OP[1] + 15, OP[2] + OD[2] * 30),
      'CIVIC RIVERFRONT · DUSK', 'GRAND OPERA HALL',
      { dur: 10, fov: 30, tod: 'dusk', wet: 0.36 },
    );
  } else if (OP) {
    add(
      V(OP[0] - 185, Math.max(g(OP[0] - 185, OP[2] - 55), 3) + 26, OP[2] - 55), V(OP[0] - 145, Math.max(g(OP[0] - 145, OP[2] + 35), 3) + 20, OP[2] + 35),
      V(OP[0], OP[1] + 16, OP[2]), V(OP[0], OP[1] + 14, OP[2]),
      'CIVIC RIVERFRONT · TWILIGHT', 'GRAND OPERA HALL & MARINA',
      { dur: 9.5, fov: 36, tod: 'dusk', wet: 0.42 },
    );
  }
  const MS = civicSpots['marina shore'], MA = civicSpots['marina axis'], MO = civicSpots['marina out'], HM = civicSpots.harbourmaster;
  if (MS && MA && MO) {
    const w = (out: number, along: number, y: number): THREE.Vector3 => V(MS[0] + MO[0] * out + MA[0] * along, y, MS[2] + MO[2] * out + MA[2] * along);
    const look = HM ? V(HM[0], HM[1] + 7, HM[2]) : w(-30, 0, 8);
    add(
      w(146, -78, 3.6), w(138, -40, 4.4),
      look, OP ? V((look.x + OP[0]) / 2, look.y + 4, (look.z + OP[2]) / 2) : look,
      'CIVIC RIVERFRONT · GOLDEN HOUR', 'IRONPORT CIVIC MARINA',
      { dur: 9.5, fov: 32, tod: 'golden', wet: 0.12 },
    );
  }
  // 5. Northgate Bridge crisp sunrise reveal
  add(
    V(5660, g(5660, -3540) + 46, -3540), V(5860, g(5860, -3610) + 56, -3610),
    V(6280, 48, -3888), V(6300, 52, -3880),
    'NORTH HARBOR · SUNRISE', 'NORTHGATE SUSPENSION SPAN',
    { dur: 9, fov: 35, tod: 'sunrise', wet: 0.16 },
  );
  // 6. Campus Martius downtown crest overlooking the financial district skyscrapers
  add(
    V(5460, g(5460, 1080) + 36, 1080), V(5680, g(5680, 1030) + 42, 1030),
    V(5860, 74, 1190), V(5820, 68, 1220),
    'IRONPORT FINANCIAL DISTRICT', 'CAMPUS MARTIUS CREST',
    { dur: 9, fov: 36, tod: 'golden', wet: 0.30 },
  );
  // 7. Ironworks Container Terminal & Harbor Cranes
  if (portData?.cranes?.length) {
    const cr = portData.cranes[0];
    add(
      V(cr.x - 165, Math.max(g(cr.x - 165, cr.z + 90), 4) + 28, cr.z + 90),
      V(cr.x - 115, Math.max(g(cr.x - 115, cr.z + 135), 4) + 22, cr.z + 135),
      V(cr.x, 22, cr.z), V(cr.x + 25, 26, cr.z),
      'IRONWORKS INDUSTRIAL CIRCUIT', 'CONTAINER TERMINAL QUAY',
      { dur: 9, fov: 36, tod: 'golden', wet: 0.34 },
    );
  }
  // 8. Shoreline Highway cliff gallery overhang
  if (shoreHw) {
    const i = Math.floor((shoreHw.gallery.from + shoreHw.gallery.to) / 2), q = shoreHw.xz[i], y = shoreHw.y[i];
    add(
      V(q[0] - 210, y + 36, q[1] - 210), V(q[0] - 155, y + 26, q[1] - 95),
      V(q[0], y + 6, q[1] + 55), V(q[0], y + 5, q[1] + 85),
      'SUPERIOR COAST · ROCK GALLERY', 'SHORELINE CLIFF OVERHANG',
      { dur: 9, fov: 36, tod: 'golden', wet: 0.14 },
    );
  }
  // 9. Countryside Millbrook Covered Bridge & Pinewood Valley
  if (countryScenes?.shots?.[0]) {
    const sh = countryScenes.shots[0];
    add(
      V(...sh.cam), V(sh.cam[0] + 10, sh.cam[1] + 2.5, sh.cam[2] - 10),
      V(...sh.at), V(sh.at[0], sh.at[1] + 0.5, sh.at[2]),
      'PINEWOOD VALLEY · COUNTRYSIDE', 'MILLBROOK COVERED BRIDGE',
      { dur: 8.5, fov: 38, tod: 'golden', wet: 0.10 },
    );
  }
  // 10. Dune Coast & Great Lakes golden horizon
  add(
    V(-6320, g(-6320, 1280) + 42, 1280), V(-6160, g(-6160, 1020) + 34, 1020),
    V(-5450, 26, 520), V(-5380, 24, 460),
    'WEST COAST · DUNES', 'GREAT LAKES HORIZON',
    { dur: 9, fov: 36, tod: 'sunset', wet: 0.08 },
  );
  return out;
}

function applyCineShotMood(s: CineHeroShot): void {
  setTimeOfDay(s.tod);
  wx.setWeather(s.wet > 0.32 ? 'partly' : 'clear', false, true);
  roadWater.wetness = s.wet;
  roadWater.pooling = s.wet > 0.34 ? 0.18 : 0.04;
  wetU.value = roadWater.wetness;
  poolU.value = roadWater.pooling;
  camera.fov = s.fov;
  camera.updateProjectionMatrix();
  cineTagEl.textContent = s.tag;
  cineTitleEl.textContent = s.title;
}

let cineStartedAt = 0;
const cineLookCam = { on: false, p: new THREE.Vector3(), t: new THREE.Vector3() };   // dev look captures (__apexDbg.lookCam): a fixed showcase view
// The shots fade through black, and each cut jumps across the map. Every jump used to land on shaders, textures and city cells that had never been drawn, so
// the first frames of a shot took seconds each; the fade ran on frame-clamped shot time (0.1 s a frame at most) and stayed opaque all that while: on a slow
// GPU some shots came in as seconds of black. Now each shot's view is compiled ahead (warmCine), the fade runs on the wall clock, and a shot fades in once its
// view has been drawn (2.5 s at most behind the black); a shot whose successor isn't compiled yet glides on a little longer instead of cutting into a stall.
type CinePhase = 'in' | 'play' | 'out';
let cinePhase: CinePhase = 'in', cinePhaseAt = 0, cineCutFrames = 0, cineHoldAt = 0, cineLastNow = 0;
const cineWarmed = new Set<string>();                                  // shot titles whose view is compiled (kept across showcases: the pipelines stay)
let cineWarmJob: Promise<void> | null = null;
function cineShotCam(s: CineHeroShot, end: boolean): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(s.fov, camera.aspect, 1, 18000);
  c.position.copy(end ? s.to : s.from);
  c.lookAt(end ? s.atTo : s.atFrom);
  c.updateMatrixWorld(); c.updateProjectionMatrix();
  return c;
}
// the textures a shot sees, uploaded one a frame ahead of its cut (a first upload is a copyExternalImageToTexture of seconds at the new place otherwise)
const cineTexQueue: THREE.Texture[] = [];
const cineTexSeen = new WeakSet<THREE.Texture>();
let cineTexPushed = 0, cineTexDone = 0;                                 // a shot's textures are in once cineTexDone reaches its mark
const cineTexMark = new Map<string, number>();
function queueCineTextures(views: THREE.PerspectiveCamera[], at: THREE.Vector3, r: number): void {
  const frusta = views.map((v) => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(v.projectionMatrix, v.matrixWorldInverse)));
  const sph = new THREE.Sphere();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    const g = m.geometry, im = o as THREE.InstancedMesh;
    const bs = im.isInstancedMesh ? im.boundingSphere : g?.boundingSphere;   // only bounds already there: computing them for the whole world would stall
    if (!bs) return;
    sph.copy(bs).applyMatrix4(o.matrixWorld);
    if (sph.center.distanceTo(at) > r + sph.radius || !frusta.some((f) => f.intersectsSphere(sph))) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const k in mat) {
        const t = (mat as unknown as Record<string, unknown>)[k] as THREE.Texture | null;
        if (t && t.isTexture && !cineTexSeen.has(t)) { cineTexSeen.add(t); cineTexQueue.push(t); cineTexPushed++; }
      }
    }
  });
}
function drainCineTextures(): void {
  const r = renderer as unknown as { initTexture?: (t: THREE.Texture) => void };
  for (let n = 0; n < 2 && cineTexQueue.length; n++) {
    const t = cineTexQueue.shift()!;
    cineTexDone++;
    const img = t.image as { width?: number; complete?: boolean } | undefined;
    if (!img || (img.complete === false) || !img.width) continue;     // not loaded yet: its loader uploads it when it lands
    try { r.initTexture?.(t); } catch { /* backend not ready */ }
  }
}
/** compile every shot's view (start and end of the dolly) one after another, in the background; the first shot first */
function warmCine(shots: CineHeroShot[]): Promise<void> {
  if (cineWarmJob) return cineWarmJob;
  sky.preloadCycleSkies();                                             // the shots' times of day: the panoramas are in before their cut
  const t0 = performance.now();
  cineWarmJob = (async () => {
    for (const s of shots) {
      if (driving) break;                                              // a race needs the GPU for its own warm-up
      if (cineWarmed.has(s.title)) continue;
      const a = cineShotCam(s, false), b = cineShotCam(s, true);
      const mid = { x: (s.atFrom.x + s.from.x) / 2, z: (s.atFrom.z + s.from.z) / 2 };
      try {
        await (compileDriveView(a, 'critical', undefined, [a, b], mid) ?? Promise.resolve());
        await (compileDriveView(a, 'rest', { ...mid, r: 1200 }, [a, b]) ?? Promise.resolve());   // the dressing (furniture, harbor, zones, parked cars) near the shot
        queueCineTextures([a, b], new THREE.Vector3(mid.x, s.from.y, mid.z), 1500);
        cineTexMark.set(s.title, cineTexPushed);
      } catch (e) { console.warn('[apex] showcase warm failed', s.title, e); }
      cineWarmed.add(s.title);
      await new Promise((r) => requestAnimationFrame(r));             // a frame between shots: the menu keeps drawing
    }
    console.log('[apex] showcase views compiled in', Math.round(performance.now() - t0), 'ms');
  })().finally(() => { cineWarmJob = null; });
  return cineWarmJob;
}
/** a shot is ready to cut to: its view compiled and its textures uploaded */
const cineShotReady = (s: CineHeroShot): boolean => cineWarmed.has(s.title) && cineTexDone >= (cineTexMark.get(s.title) ?? 0);
function cineCutTo(i: number, now: number): void {
  cineIdx = i; cineT = 0;
  cinePhase = 'in'; cinePhaseAt = now; cineCutFrames = 0; cineHoldAt = 0;
  cineFade.style.opacity = '1';
  applyCineShotMood(cineShots[cineIdx]);
}
function startCine(): void {
  if (cineOn || driving) return;
  cineShots = buildCineShots();
  if (!cineShots.length) return;
  void warmCine(cineShots);
  cineSavedTod = todKey;
  cineOn = true; showcaseKeepsIbl = true; cineT = 0; cineIdx = 0; cineStartedAt = performance.now();
  cinePhase = 'in'; cinePhaseAt = cineStartedAt; cineCutFrames = 0; cineHoldAt = 0; cineLastNow = cineStartedAt;
  cineFade.style.opacity = '1';
  cineBaseFov = camera.fov;
  setMapMode(false);                                                   // full photoreal world: shadows, SSAO, skyline, trees, wet sheen
  // the attract film is a slow dolly, not a race: it may spend the frame on detail. Finer resolution (0.85 on low, full above), every tree field at full
  // 3D-tree reach, the near vegetation denser; the governor holds while it plays (endCine puts the player's budget back)
  cineSavedScale = renderScale;
  renderScale = Math.max(renderScale, perfTier === 'low' ? 0.85 : 1);
  applyRenderScale();
  for (const tf of treeFields) tf.setQuality(1);
  vegetation?.setQuality(perfTier === 'high' ? 1 : 0.72, false);
  grassField?.setQuality(1);
  // Apply Plajah AgX warm cinema LUT during idle showcase, restoring user's choice cleanly on exit
  if (gradePass) {
    cineSavedLut = { lut: gradePass.lut, amt: gradePass.lutAmount };
    if (gradePass.lut === 'none') { gradePass.lut = DEFAULT_LUT; gradePass.lutAmount = DEFAULT_LUT_AMT; }   // (it asked for 'fable-warm', which is not in the library)
  }
  applyCineShotMood(cineShots[0]);
  menuEl.style.display = 'none'; backBtn.style.display = 'none';
  cineOverlay.style.display = 'block';
  controls.autoRotate = false; controls.enabled = false; tween = null;
  labelGroup.visible = false;
  furnitureGroup.traverse((o) => { if (o instanceof THREE.Sprite) o.visible = false; });
}
(window as unknown as { startCine?: () => void }).startCine = startCine;
if (import.meta.env.DEV) (window as unknown as { __apexDbg?: unknown }).__apexDbg = { scene, camera, THREE, setTimeOfDay, wx, roadWater, lookCam: cineLookCam, cityPath: () => cityPath, meshH };   // dev probes: pick objects under a pixel; set the light, the road's wet and a fixed showcase camera for look captures
/** review hook (scripts, captures): cut the showcase to shot i, `t` seconds into its dolly; returns the shots' titles */
(window as unknown as { cineGoto?: (i: number, t?: number) => string[] }).cineGoto = (i, t = 0) => {
  if (!cineOn) startCine();
  if (!cineOn) return [];
  cineCutTo(((i % cineShots.length) + cineShots.length) % cineShots.length, performance.now()); cineT = t;
  return cineShots.map((s) => s.title);
};

function endCine(quiet = false): void {                              // quiet: a drive is starting, so don't fall back to the overview
  if (!cineOn) return;
  cineOn = false; showcaseKeepsIbl = false; cineFade.style.opacity = '0';
  if (cineSavedTod && todKey !== cineSavedTod) setTimeOfDay(cineSavedTod);   // the player's time of day (and its IBL) back: the shots each set their own
  cineSavedTod = null;
  cineOverlay.style.display = 'none';
  if (gradePass && cineSavedLut) { gradePass.lut = cineSavedLut.lut; gradePass.lutAmount = cineSavedLut.amt; cineSavedLut = null; }
  camera.fov = cineBaseFov; camera.updateProjectionMatrix();
  if (cineSavedScale !== null) { renderScale = cineSavedScale; cineSavedScale = null; applyRenderScale(); }   // the race budget back (trees, vegetation, resolution)
  controls.enabled = true; labelGroup.visible = (document.getElementById('tLab') as HTMLInputElement).checked;
  furnitureGroup.traverse((o) => { if (o instanceof THREE.Sprite) o.visible = true; });
  const w = menuEl.querySelector('#mapCardsWrap') as HTMLElement; w.style.opacity = '1'; w.style.pointerEvents = 'auto';
  if (!quiet) preset('overview');
}
function stepCine(dt: number, now: number): void {
  if (cineTexQueue.length) drainCineTextures();
  if (!cineOn) {
    const cityReady = ((window as unknown as { cityCount?: number }).cityCount ?? 0) > 0;
    const idleOnMenu = cityReady && bootDismissed && mapMode && menuEl.style.display === 'block' && briefEl.style.display === 'none' && settingsEl.style.display !== 'block' && !mapEditor?.isOpen() && !driving;
    // 12 s idle on the menu: compile the showcase's views while the map turns, so the film that starts at 25 s cuts without stalls
    if (idleOnMenu && now - lastInput > 12000 && !cineWarmJob && cineWarmed.size === 0) void warmCine(buildCineShots());
    if (idleOnMenu && now - lastInput > 25000) startCine();
    return;
  }
  const s = cineShots[cineIdx];
  // Keep a compilation hitch from throwing the dolly forward on the next draw.
  const elapsed = cineLastNow ? Math.max(0,(now-cineLastNow)/1000) : dt;
  cineLastNow = now;
  if (cinePhase === 'in') {
    // behind the black: hold the shot's first pose until the new view is on screen (drawn twice, its shaders and textures in), 1.2 s at most. A heavy
    // place can still draw slowly at first: a picture that stutters beats a black screen, so the fade never waits on the frame rate
    cineCutFrames++;
    const ready = cineShotReady(s) && cineCutFrames >= 2;
    if ((ready && now - cinePhaseAt > 150) || (cineCutFrames >= 2 && now - cinePhaseAt > 1200)) { cinePhase = 'play'; cinePhaseAt = now; cineFade.style.opacity = '0'; }
  } else cineT += Math.min(elapsed, 1/24);
  // motorized cinema dolly glide; past the end it carries on along the same line at the end speed (a shot held while the next one compiles)
  const k = Math.min(1.25, cineT / s.dur);
  const e = k <= 1 ? k * k * (3 - 2 * k) * 0.45 + k * 0.55 : 1 + (k - 1) * 0.55;
  camera.position.lerpVectors(s.from, s.to, e);
  controls.target.lerpVectors(s.atFrom, s.atTo, e);
  if (cineLookCam.on) { camera.position.copy(cineLookCam.p); controls.target.copy(cineLookCam.t); cineT = Math.min(cineT, 1); }   // dev captures: hold a fixed view
  camera.lookAt(controls.target);
  const next = (cineIdx + 1) % cineShots.length;
  if (cinePhase === 'play' && cineT >= s.dur - 0.95) {
    if (!cineHoldAt) cineHoldAt = now;
    if (cineShotReady(cineShots[next]) || now - cineHoldAt > 3000) { cinePhase = 'out'; cinePhaseAt = now; cineFade.style.opacity = '1'; }
  }
  if (cinePhase === 'out' && now - cinePhaseAt >= 950) cineCutTo(next, now);   // the fade's CSS transition is .95 s: cut once it is fully black
}
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const) {
  addEventListener(ev, (e) => {
    if (ev === 'pointermove' && Math.abs((e as PointerEvent).movementX) + Math.abs((e as PointerEvent).movementY) < 2) return;
    const now = performance.now();
    lastInput = now;
    if (cineOn && now - cineStartedAt > 450) endCine();
  }, { passive: true });
}

function setMapMode(on: boolean): void {
  if (mapMode === on) return;
  mapMode = on;
  vignette.style.display = on ? 'block' : 'none';
  menuEl.style.display = on ? 'block' : 'none';
  backBtn.style.display = on ? 'none' : 'inline-flex';
  cineBtn.style.display = on ? 'inline-flex' : 'none';
  controls.autoRotate = on;
  controls.autoRotateSpeed = 0.35;
  applyMapOffset();
  mapFadeU.value = on ? 1 : 0;
  if (webgpuTerrainHandle) webgpuTerrainHandle.uniforms.uMapFade.value = on ? 1 : 0;
  if (on) playMusic('menu');
  // Keep WebGPU terrain strictly opaque (border fades smoothly into mapBackdrop color in TSL) — avoids transparent sorting glitches & shader recompiles!
  if (terrainMat && !USE_WEBGPU) { terrainMat.transparent = on; terrainMat.needsUpdate = true; }
  // 60 FPS Map Overview Mode: swap 95M-tri full city for 2-draw-call skyline proxy, disable shadow passes & sub-pixel close-up micro-props
  // (restored instantaneously when flying down into a circuit, entering hero showcase, or starting a race!)
  const showBuildings = (document.getElementById('tBld') as HTMLInputElement).checked;
  cityGroup.visible = !on && showBuildings;
  if (cityBroadcastLights) cityBroadcastLights.group.visible = !on && showBuildings;
  if (signatureTowers) signatureTowers.group.visible = !on && showBuildings;
  mapSkylineGroup.visible = on && showBuildings;
  mapWorldProxyGroup.visible = on && showBuildings;
  mapRoadsGroup.visible = on;
  // Never turn autoUpdate back on in WebGPU/WebGL driving mode — spatialCuller throttles shadow redraws every shadowStride frames!
  renderer.shadowMap.autoUpdate = false;
  sun.shadow.autoUpdate = false;
  if (!on) { renderer.shadowMap.needsUpdate = true; sun.shadow.needsUpdate = true; sunShadows?.requestUpdate(true); }
  if (on) {
    mapBackdrop = mapBackdrop ?? makeMapBackdrop();
    scene.background = mapBackdrop;
    forestGroup.visible = false;
    scapeGroup.visible = false;
    streetGroup.visible = false;
    roofGroup.visible = false;
    harborGroup.visible = false;
    furnitureGroup.visible = false;
    zoneGroup.visible = false;
    worldPhys.group.visible = false;
    for (const l of cloudLayers) l.mesh.visible = false;
    if (parked) parked.group.visible = false;
    if (townWalks) townWalks.group.visible = false;
    if (refDress) refDress.group.visible = false;
    if (parkingLots) parkingLots.group.visible = false;
    if (wildlifeWorld) wildlifeWorld.group.visible = false;
    if (simLayer) simLayer.setMapOverview(true);
    scene.fog = new THREE.Fog(0x000000, 1e6, 2e6);          // never null: adding or removing fog recompiles every shader in the scene
    circuitGroup.visible = true;
    placeNext = 0;                                         // immediately cull close-up hardware on entering map mode
  } else {
    forestGroup.visible = true;
    scapeGroup.visible = (document.getElementById('tScape') as HTMLInputElement).checked;
    streetGroup.visible = (document.getElementById('tStr') as HTMLInputElement).checked;
    roofGroup.visible = showBuildings;
    harborGroup.visible = (document.getElementById('tHar') as HTMLInputElement).checked;
    furnitureGroup.visible = true;
    zoneGroup.visible = true;
    worldPhys.group.visible = true;
    for (const l of cloudLayers) l.mesh.visible = true;
    if (parked) parked.group.visible = true;
    if (townWalks) townWalks.group.visible = true;
    if (refDress) refDress.group.visible = true;
    if (parkingLots) parkingLots.group.visible = true;
    if (wildlifeWorld) wildlifeWorld.group.visible = true;
    if (simLayer) simLayer.setMapOverview(false);
    renderer.shadowMap.needsUpdate = true;
    setTimeOfDay(todKey);
    circuitGroup.visible = (document.getElementById('tCirc') as HTMLInputElement).checked;
    placeNext = 0;
    for (const tf of treeFields) tf.update(0.016, camera.position);
  }
}

// ---------- event briefing and countdown ----------
const BRIEFS: Record<string, { view: string; drive: string; tag: string; name: string; color: string; lines: string[]; blurb: string }> = {
  city: { view: 'city', drive: 'ironport_grand_circuit', tag: 'CITY CIRCUIT', name: 'Ironport Grand Circuit', color: '#FF8C00', lines: ['4.2 km  ·  13 corners  ·  clockwise', 'Riverside straight into the RenCen hairpin', 'Climb to the Campus Martius crest, 43 m above the lake'], blurb: 'Walls everywhere, no run-off. Brake late at T1 and keep it clean through the downtown hill.' },
  cliff: { view: 'cliff', drive: 'great_lakes_cliff_raceway', tag: 'ROAD COURSE', name: 'Great Lakes Cliff Raceway', color: '#00DAF3', lines: ['9.8 km  ·  switchback climb  ·  tunnel', 'Starts on the beach, finishes 135 m above the lake', 'Coastal run out of the tunnel with open lake views'], blurb: 'A traditional race course on the western bluff. Hold the line through the climb.' },
  rally: { view: 'rally', drive: 'pinewood_rally_stage', tag: 'RALLY STAGE', name: 'Pinewood Rally Stage', color: '#D40055', lines: ['11 km  ·  gravel and forest trail', 'Service park at Otter Creek', 'Creek ford, lighthouse point and a cut forest trail'], blurb: 'Loose surface through the pines. Short on grip, long on speed.' },
  ind: { view: 'industrial', drive: IND, tag: 'STREET COURSE', name: 'Ironworks Industrial Circuit', color: '#9bb0c8', lines: ['5.3 km  ·  20 turns  ·  clockwise', 'Warehouse district, container port and the harbour hairpin on the river', 'Through the refinery, over the freight yard, under the railway'], blurb: 'Concrete either side the whole way. The bridge over the rail yard and the dive under the railway decide the lap.' },
  civ: { view: 'civic', drive: CIV, tag: 'STREET COURSE', name: 'Civic Riverfront Street Circuit', color: '#e8b04a', lines: ['5.4 km  ·  clockwise', 'South along the riverwalk past the marina, the museums, the amphitheatre and the beach', 'Back up the boulevard, a chicane by the museum and one by the amphitheatre'], blurb: 'The promenade on one side, the river beyond the palms. Two hairpins and two chicanes: brake late and keep it off the walls.' },
  harb: { view: 'harbor', drive: HARB, tag: 'STREET COURSE', name: 'Harbor District Street Circuit', color: '#6fb7d8', lines: ['5.4 km  ·  20 turns  ·  clockwise', 'Out along the east pier and back, round the wharf on the quay', 'Container yards, cranes and ships the whole lap'], blurb: 'Two piers and a wharf: the long DRS runs are out over the water. Brake for the pier hairpin before the cranes.' },
  superior: { view: 'superior', drive: 'superior_range_circuit', tag: 'MOUNTAIN CIRCUIT', name: 'Superior Range Circuit', color: '#7FD1FF', lines: ['23 km  ·  one lap  ·  clockwise', 'North along the cliff highway and over the three fjord bridges', 'Back over Glacier Pass: hairpins to 430 m between the glaciers, down through the giant forest'], blurb: 'Fast and open on the coast, tight and steep on the pass. Save the brakes for the descent.' },
  escarpment: { view: 'escarpment', drive: 'escarpment_circuit', tag: 'MOUNTAIN CIRCUIT', name: 'Escarpment Circuit', color: '#FFB86B', lines: ['10.4 km  ·  one lap', 'Over the finger lake head bridge, then up the Stair: six legs and five hairpins on the cliff face', 'East along the crest, a 120 m viaduct over the notch, down the eastern gap to the lake'], blurb: 'Climb hard, then hold your nerve on the skyline. The descent is long, fast and downhill all the way to the lake.' },
  free: { view: 'downtown', drive: 'free', tag: 'FREE ROAM', name: 'Explore the region', color: '#D0BCFF', lines: ['150 km² open region', 'Port Halcyon, the dune coast, the harbor and the freeway', 'Drive anywhere'], blurb: 'Start on the coastal highway and go wherever the roads lead.' },
};
const briefEl = document.createElement('div');
briefEl.id = 'brief';
briefEl.style.cssText = 'position:fixed;left:44px;bottom:48px;width:420px;display:none;font-family:Inter,sans-serif;color:#fff;padding:22px 24px;background:rgba(26,0,38,.78);backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,.12);border-radius:28px;box-shadow:0 24px 60px rgba(0,0,0,.55);user-select:none';
document.body.appendChild(briefEl);
const gridDirector = new GridDirector();
const gridFace = new THREE.Vector3();
// The grid shots are held, slow-drift cuts, so they play on every race start. Windows with "Animation effects" off reports
// prefers-reduced-motion and used to turn them off silently; ?gridcuts=0 is the opt-out.
const gridCuts = new URLSearchParams(location.search).get('gridcuts') !== '0';
let gridCabin: THREE.Object3D | undefined;
function clearGridCamera(): void {
  gridDirector.restore(camera);
  if (gridCabin) { gridCabin.visible = false; gridCabin = undefined; }
  gridDirector.reset();
}
const countEl = document.createElement('div');
countEl.id = 'raceCount';
countEl.style.cssText = 'position:fixed;z-index:2147483600;left:0;right:0;top:30%;text-align:center;font:800 130px Outfit,sans-serif;color:#fff;text-shadow:0 0 50px rgba(212,0,85,.9),0 0 90px rgba(255,140,0,.5);display:none;pointer-events:none;letter-spacing:.04em';
document.body.appendChild(countEl);
function hideBrief(): void { briefEl.style.display = 'none'; }
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && !driving && briefEl.style.display === 'block') {
    e.preventDefault();
    if (wxOverride === 'auto') wx.setWeather('partly', false, true);
    preset('overview');
  }
});

// ---------- garage and courier cards on the map screen ----------
const walletEl = document.createElement('div');
walletEl.style.cssText = 'font:600 12px Outfit,sans-serif;letter-spacing:.06em;color:#D0BCFF;display:flex;gap:10px 12px;align-items:center;flex-wrap:wrap';
// broadcast intro: the signed-in player's Plajah name, asked of the Plajah page the game runs in (null for a guest or a standalone tab)
let plajahName: string | null = null;
const plajahNameReady = requestPlajahName().then((n) => { plajahName = n; return n; });
// the player's avatar stands over the bottom-right of the map, with the wallet, stats, Garage and Customize under it
const AVATAR_MODE = new URLSearchParams(location.search).get('avatar');          // ?avatar=live | still forces a mode (testing)
const menuAvatar = createMenuAvatar({
  weakGpu: () => AVATAR_MODE === 'still' || (AVATAR_MODE !== 'live' && (perfTier === 'low' || mobileProfile.isMobile)),
  visible: () => menuEl.style.display === 'block' && !cineOn,
  keepLive: AVATAR_MODE === 'live',
  // the Character Designer is served by the avatar lab in dev (:4397), and from the site root once it ships
  openDesigner: () => { location.href = (import.meta.env.DEV ? `${location.protocol}//${location.hostname}:4397` : '') + '/avatar-designer.html?context=apex&role=player'; },
});
menuEl.appendChild(menuAvatar.el);
menuAvatar.panel.appendChild(walletEl);
{
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:8px;margin-top:12px';
  const pill = (label: string, bg: string, fg: string, border: string): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = `flex:1;height:40px;border-radius:999px;border:1px solid ${border};background:${bg};color:${fg};font:700 11px Outfit,sans-serif;letter-spacing:.18em;cursor:pointer;transition:transform .15s,box-shadow .15s`;
    b.onmouseenter = () => { b.style.transform = 'translateY(-2px)'; b.style.boxShadow = `0 0 18px ${border}`; };
    b.onmouseleave = () => { b.style.transform = ''; b.style.boxShadow = ''; };
    return b;
  };
  const garageBtn = pill('GARAGE', '#ffd166', '#14001c', 'rgba(255,209,102,.6)');
  garageBtn.onclick = () => { location.href = 'showroom.html'; };
  const lookBtn = pill('CUSTOMIZE', 'rgba(255,255,255,.06)', '#fff', 'rgba(177,140,255,.55)');
  lookBtn.onclick = () => menuAvatar.togglePicker();                          // choose an avatar; Design your own is in the list
  row.append(garageBtn, lookBtn);
  menuAvatar.panel.appendChild(row);
  // broadcast intro: the driver name the race-day host calls (saved with the garage, so it follows the player); empty = their Plajah name
  const nameRow = document.createElement('label');
  nameRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:10px;font:600 9px Outfit,sans-serif;letter-spacing:.2em;color:rgba(208,188,255,.7)';
  nameRow.textContent = 'DRIVER NAME';
  const nameIn = document.createElement('input');
  nameIn.maxLength = 20; nameIn.spellcheck = false; nameIn.autocomplete = 'off';
  nameIn.style.cssText = 'flex:1;min-width:0;height:30px;padding:0 12px;border-radius:999px;border:1px solid rgba(177,140,255,.4);background:rgba(255,255,255,.06);color:#fff;font:600 13px Outfit,sans-serif;letter-spacing:.04em;outline:none';
  const syncName = (): void => { if (document.activeElement !== nameIn) nameIn.value = garage.save.driverName ?? ''; nameIn.placeholder = plajahName ?? 'Driver'; };
  nameIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') nameIn.blur(); });   // typing a name never drives the menu
  nameIn.addEventListener('change', () => {
    const v = cleanDriverName(nameIn.value);
    if ((v ?? undefined) === garage.save.driverName) return;
    if (v) garage.save.driverName = v; else delete garage.save.driverName;
    garage.persist();
    nameIn.value = v ?? '';
  });
  nameRow.appendChild(nameIn);
  menuAvatar.panel.appendChild(nameRow);
  syncName(); garage.subscribe(syncName); void plajahNameReady.then(() => syncName());
}
function refreshWallet(): void {
  const lp = garage.levelProgress(), a = garage.active, sv = garage.save;
  const stat = (k: string, v: string): string => `<span style="display:flex;flex-direction:column;gap:2px;align-items:flex-start"><b style="font:700 15px Outfit,sans-serif;color:#fff;letter-spacing:.02em">${v}</b><span style="font:600 9px Outfit,sans-serif;letter-spacing:.2em;color:rgba(208,188,255,.6)">${k}</span></span>`;
  walletEl.innerHTML = `<span style="width:100%;display:flex;align-items:baseline;justify-content:space-between"><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:#ffd166">CREDITS</span><span style="font:700 22px 'JetBrains Mono',monospace;color:#ffd166">${garage.credits.toLocaleString()}</span></span>`
    + `<span style="color:#FF8C00">LV ${lp.level}</span><span style="flex:1;height:5px;border-radius:9px;background:rgba(255,255,255,.12);overflow:hidden"><i style="display:block;height:100%;width:${Math.round(lp.frac * 100)}%;background:linear-gradient(90deg,#D40055,#FF8C00)"></i></span><span style="font:500 10px 'JetBrains Mono',monospace;color:rgba(208,188,255,.7)">${Math.round(lp.frac * 100)}%</span>`
    + `<span style="width:100%;flex-basis:100%;font:500 11px Inter,sans-serif;color:rgba(255,255,255,.6)">${a ? `Driving: ${garage.def(a.uid)!.make} ${esc(a.nickname ?? garage.def(a.uid)!.name)}` : 'No car yet: pick your first car in the garage'}</span>`
    + `<span style="width:100%;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding-top:8px;border-top:1px solid rgba(255,255,255,.08)">${stat('WINS', String(statValue(sv, 'golds')))}${stat('RACES', String(sv.stats.runs))}${stat('KM', Math.round(sv.stats.distanceKm).toLocaleString())}${stat('TOP MPH', String(Math.round(sv.stats.topMph)))}</span>`;
  const cl = { idle: '', syncing: 'saving…', synced: 'saved to Plajah', offline: 'saved on this device', conflict: 'merging…', error: 'cloud save failed' }[cloud.status];
  if (cl) walletEl.insertAdjacentHTML('beforeend', `<span style="width:100%;flex-basis:100%;font:500 10px Inter,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:rgba(255,255,255,.45)">${cl}</span>`);
}
const esc = (t: string): string => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
refreshWallet(); garage.subscribe(refreshWallet); cloud.onStatus = refreshWallet;
/** a card on the map screen; returns its subtitle line, for cards that keep it current */
function addMenuCard(tag: string, name: string, sub: string, color: string, act: () => void, at?: MapAt): HTMLElement {
  const b = document.createElement('div');
  b.style.cssText = 'flex:0 0 288px;scroll-snap-align:center;padding:14px 18px;border-radius:24px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(155deg,rgba(32,6,48,.88),rgba(14,4,24,.90));cursor:pointer;transition:transform .2s cubic-bezier(.2,0,0,1),border-color .2s,box-shadow .2s;box-shadow:0 10px 30px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.07)';
  b.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><span style="width:8px;height:8px;border-radius:50%;background:${color};box-shadow:0 0 10px ${color}"></span><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:${color}">${tag}</span></div><div style="font:600 19px Outfit,sans-serif;margin:5px 0 3px">${name}</div><div style="font:400 12px Inter,sans-serif;color:rgba(255,255,255,.62)">${sub}</div>`;
  b.onmouseenter = () => { b.style.transform = 'translateX(6px)'; b.style.borderColor = color; b.style.boxShadow = `0 10px 34px rgba(0,0,0,.45),0 0 22px ${color}55`; };
  b.onmouseleave = () => { b.style.transform = ''; b.style.borderColor = 'rgba(255,255,255,.10)'; b.style.boxShadow = '0 10px 30px rgba(0,0,0,.35)'; };
  b.onclick = act;
  menuStack.add(stackForTag(tag), b, at);
  return b.lastElementChild as HTMLElement;
}
function openCourierBrief(): void {
  preset('downtown', true);
  const lvl = garage.level;
  briefEl.style.borderColor = '#00f5d488';
  briefEl.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><span style="width:8px;height:8px;border-radius:50%;background:#00f5d4;box-shadow:0 0 10px #00f5d4"></span><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:#00f5d4">COURIER MODE</span></div>
    <div style="font:800 26px Outfit,sans-serif;margin:4px 0 6px">Delivery shift</div>
    <div style="font:400 12px Inter,sans-serif;color:rgba(255,255,255,.7);margin-bottom:12px">Passengers, food and packages appear around the map. Drive into a beam and slow down to pick up, then reach the drop before its timer runs out. Every on-time drop adds time to your shift and builds a chain multiplier. Carry several orders at once and plan the route.</div>
    ${TIER_LIST.map((t) => { const ok = lvl >= t.level; return `<button class="ct" data-t="${t.id}" ${ok ? '' : 'disabled'} style="display:block;width:100%;text-align:left;margin:6px 0;padding:10px 16px;border-radius:18px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#fff;cursor:${ok ? 'pointer' : 'not-allowed'};opacity:${ok ? 1 : 0.5}"><b style="font:700 14px Outfit,sans-serif">${t.name}</b> <span style="font:500 11px Inter,sans-serif;color:#D0BCFF">${ok ? `${Math.floor(t.shiftSec / 60)} min · carry ${t.capacity} · fares ×${t.fareMult}` : `unlocks at level ${t.level}`}</span><div style="font:400 11px Inter,sans-serif;color:rgba(255,255,255,.6)">${t.blurb}</div></button>`; }).join('')}
    <button id="briefBack" style="margin-top:8px;height:42px;padding:0 24px;background:rgba(255,255,255,.06);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:999px;font:600 12px Outfit,sans-serif;letter-spacing:.18em;cursor:pointer">BACK</button>`;
  briefEl.style.display = 'block';
  briefEl.querySelectorAll<HTMLButtonElement>('.ct').forEach((b) => { b.onclick = () => { hideBrief(); startDrive('free', b.dataset.t as 'rookie' | 'pro' | 'legend'); }; });
  (document.getElementById('briefBack') as HTMLElement).onclick = () => preset('overview');
}
function openPursuitBrief(): void {
  preset('downtown', true);
  briefEl.style.borderColor = '#4d8dff88';
  const opt = (role: string, title: string, sub: string): string => `<button class="pr" data-r="${role}" style="display:block;width:100%;text-align:left;margin:6px 0;padding:10px 16px;border-radius:18px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#fff;cursor:pointer"><div style="font:700 14px Outfit,sans-serif">${title}</div><div style="font:400 11px Inter,sans-serif;color:rgba(255,255,255,.65)">${sub}</div></button>`;
  briefEl.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><span style="width:8px;height:8px;border-radius:50%;background:#4d8dff;box-shadow:0 0 10px #4d8dff"></span><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:#4d8dff">PURSUIT MODE</span></div>
    <div style="font:800 26px Outfit,sans-serif;margin:4px 0 6px">Cops &amp; Robbers</div>
    <div style="font:400 12px Inter,sans-serif;color:rgba(255,255,255,.7);margin-bottom:12px">Pull off the bank job and lose the police at a hideout, or take the APB and run the getaway car down.</div>
    ${opt('robber', 'Be the robber', 'Heist intro · getaway car · reach a hideout')}${opt('cop', 'Be the cop', 'Dispatch APB · backup cruisers · chase on foot if they bail')}${opt('auto', 'Random role', 'The game picks your side')}
    <button id="briefBack" style="margin-top:8px;height:42px;padding:0 24px;background:rgba(255,255,255,.06);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:999px;font:600 12px Outfit,sans-serif;letter-spacing:.18em;cursor:pointer">BACK</button>`;
  briefEl.style.display = 'block';
  briefEl.querySelectorAll<HTMLButtonElement>('.pr').forEach((b) => { b.onclick = () => { hideBrief(); startDrive('free', undefined, b.dataset.r as PursuitRoleChoice); }; });
  (document.getElementById('briefBack') as HTMLElement).onclick = () => preset('overview');
}
addMenuCard('ONLINE OPEN WORLD', 'Ironport Online (32P)', 'Shared open map · live drivers · gamertags · voice', '#00DAF3', () => launchOnlineHub('world'));
addMenuCard('ONLINE RACE LOBBY', 'Ranked & Private Lobbies', '12-player matchmaking · room codes · all circuits', '#FF8C00', () => launchOnlineHub('race'));
addMenuCard('PURSUIT MODE', 'Cops & Robbers', 'Heist getaway or police chase · pick your side', '#4d8dff', openPursuitBrief);
addMenuCard('COURIER MODE', 'Delivery shift','Passengers · food · packages · beat the clock, chain the drops', '#00f5d4', openCourierBrief);
function openBrief(id: string): void {
  const b = BRIEFS[id];
  if (!b) return;
  if (wxOverride === 'auto' && WEATHER_PLAN[id]) wx.setWeather(worstOf(WEATHER_PLAN[id]), false, true);      // the map shows the race's worst weather as the forecast
  preset(b.view, true);       // stays on the map screen: dark backdrop, faded edges, no sky
  focusCircuitLoad(b.drive);  // start loading this circuit's start line now, not at START
  const circ = id === 'free' ? null : meta.circuits[b.drive];
  const cc = id === 'free' ? new THREE.Vector3(-4600, 0, 1800) : (circ ? centroid(circ) : new THREE.Vector3(3800, 0, 300));
  const hh = id === 'city' ? 1500 : id === 'ind' || id === 'harb' || id === 'civ' ? 1300 : id === 'cliff' ? 5200 : id === 'rally' ? 6200 : id === 'superior' ? 9000 : id === 'escarpment' ? 5200 : 6800;
  look(new THREE.Vector3(cc.x - hh * 0.3, hh, cc.z + hh * 0.62), cc);   // steep, so no horizon shows
  briefEl.style.borderColor = b.color + '88';
  briefEl.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><span style="width:8px;height:8px;border-radius:50%;background:${b.color};box-shadow:0 0 10px ${b.color}"></span><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:${b.color}">${b.tag}</span></div>
    <div style="font:800 26px Outfit,sans-serif;margin:4px 0 12px">${b.name}</div>
    ${b.lines.map((l) => `<div style="font:400 13px Inter,sans-serif;color:rgba(255,255,255,.78);margin:4px 0">${l}</div>`).join('')}
    <div style="font:400 12px Inter,sans-serif;color:rgba(208,188,255,.8);margin:14px 0 18px">${b.blurb}</div>
    ${lapRow(id, b)}
    <div style="display:flex;gap:10px"><button id="briefGo" style="height:50px;padding:0 32px;background:#FF8C00;color:#14001c;border:0;border-radius:999px;font:800 14px Outfit,sans-serif;letter-spacing:.2em;cursor:pointer;box-shadow:0 0 24px rgba(255,140,0,.45)">START</button>
    <button id="briefBack" style="height:50px;padding:0 24px;background:rgba(255,255,255,.06);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:999px;font:600 12px Outfit,sans-serif;letter-spacing:.18em;cursor:pointer">BACK</button></div>`;
  briefEl.style.display = 'block';
  (document.getElementById('briefGo') as HTMLElement).onclick = () => { void startDriveWhenCompiled(b.drive, document.getElementById('briefGo') as HTMLButtonElement); };
  const lapSel = document.getElementById('briefLaps') as HTMLSelectElement | null;
  if (lapSel) lapSel.onchange = () => saveLaps(b.drive, parseInt(lapSel.value, 10));
  (document.getElementById('briefBack') as HTMLElement).onclick = () => { if (wxOverride === 'auto') wx.setWeather('partly', false, true); preset('overview'); };
}

/** the briefing's lap picker (closed circuits only); left/right on a controller steps it */
function lapRow(id: string, b: { drive: string; lines: string[] }): string {
  if (id === 'free' || !CLOSED_CIRCUITS.has(b.drive)) return '';
  const info = lapInfoFromBrief(b.lines[0] ?? '', true);
  const def = defaultLaps(info), cur = savedLaps(b.drive) ?? def;
  const opts = Array.from({ length: MAX_LAPS }, (_, i) => i + 1).map((n) => `<option value="${n}"${n === cur ? ' selected' : ''}>${n} ${n === 1 ? 'lap' : 'laps'}${n === def ? '  (default)' : ''}</option>`).join('');
  return `<div style="display:flex;align-items:center;gap:12px;margin:-6px 0 16px"><span style="font:600 10px Outfit,sans-serif;letter-spacing:.24em;color:rgba(255,255,255,.6)">RACE LENGTH</span><select id="briefLaps" style="height:34px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.18);font:600 12px Outfit,sans-serif;letter-spacing:.08em">${opts}</select></div>`;
}
function pathLen(p: { x: number; z: number }[]): number {
  let L = 0;
  for (let i = 1; i < p.length; i++) L += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
  return L;
}

// ---------- camera presets ----------
function centroid(c: CircuitDef): THREE.Vector3 {
  let x = 0, z = 0;
  for (const p of c.xz) { x += p[0]; z += p[1]; }
  return new THREE.Vector3(x / c.xz.length, 0, z / c.xz.length);
}
let tween: { p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; t: number; dur: number } | null = null;
let tweenOn = false;
function look(pos: THREE.Vector3, target: THREE.Vector3, instant = false): void {
  if (tweenOn && !instant) {
    tween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone(), t: 0, dur: 1.5 };
    return;
  }
  tween = null;
  camera.position.copy(pos);
  controls.target.copy(target);
  controls.update();
}
function stepTween(dt: number): void {
  if (!tween) return;
  tween.t = Math.min(1, tween.t + dt / tween.dur);
  const k = tween.t, e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  camera.position.lerpVectors(tween.p0, tween.p1, e);
  controls.target.lerpVectors(tween.t0, tween.t1, e);
  controls.update();
  if (tween.t >= 1) tween = null;
}
function preset(name: string, keepMap = false): void {
  hideBrief();
  stopFly();
  stopDrive();
  setMapMode(name === 'overview' || keepMap);
  menuEl.style.display = name === 'overview' ? 'block' : 'none';
  if (name === 'overview') menuFocusAt = null;                           // back on the menu: the next card in focus pans the map again
  controls.autoRotate = name === 'overview';
  const city = meta.circuits.ironport_grand_circuit, rally = meta.circuits.pinewood_rally_stage, cliff = meta.circuits.great_lakes_cliff_raceway;
  if (name === 'overview') look(new THREE.Vector3(-900, 4900, 4500), new THREE.Vector3(1300, 0, 150));
  if (name === 'city') { const c = centroid(city); look(new THREE.Vector3(c.x - 700, 2600, c.z + 2300), new THREE.Vector3(c.x, 20, c.z)); }
  if (name === 'rally') { const c = centroid(rally); look(new THREE.Vector3(c.x - 1500, 4200, c.z + 5200), new THREE.Vector3(c.x, 0, c.z)); }
  if (name === 'cliff') { const c = centroid(cliff); look(new THREE.Vector3(c.x - 3600, 2800, c.z + 3200), new THREE.Vector3(c.x + 300, cliff.y ? 60 : 0, c.z)); }
  if (name === 'tunnel' && cliff.tunnel && cliff.y) {
    const k = cliff.tunnel.to, p = cliff.xz[k];
    look(new THREE.Vector3(p[0] + 450, cliff.y[k] * exag + 190, p[1] + 320), new THREE.Vector3(p[0] - 1500, cliff.y[k] * exag - 120, p[1] - 500));
  }
  if (name === 'downtown') { const c = centroid(city); look(new THREE.Vector3(c.x - 1500, 420, c.z + 1500), new THREE.Vector3(c.x + 100, 60, c.z - 100)); }
  if (name === 'street' && city.y) { const k = 20, p = city.xz[k], q = city.xz[k + 4]; look(new THREE.Vector3(p[0], city.y[k] + 9, p[1]), new THREE.Vector3(q[0], city.y[k] + 25, q[1])); }
  if (name === 'harbor' && harbor && harbor.terminals.length) { const t = harbor.terminals[0]; look(new THREE.Vector3(t.c[0] - 700, 260, t.c[1] - 500), new THREE.Vector3(t.c[0], 8, t.c[1] + 120)); }
  if (name === 'civic' && meta.circuits[CIV]) { const c = centroid(meta.circuits[CIV]); look(new THREE.Vector3(c.x - 900, 900, c.z + 700), new THREE.Vector3(c.x, 10, c.z)); }
  if (name === 'harbor' && meta.circuits[HARB]) { const c = centroid(meta.circuits[HARB]); look(new THREE.Vector3(c.x - 700, 1000, c.z + 900), new THREE.Vector3(c.x, 10, c.z)); }
  if (name === 'industrial' && meta.circuits[IND]) { const c = centroid(meta.circuits[IND]); look(new THREE.Vector3(c.x - 600, 900, c.z + 900), new THREE.Vector3(c.x, 10, c.z)); }
  if (name === 'superior' && meta.circuits.superior_range_circuit) { const c = centroid(meta.circuits.superior_range_circuit); look(new THREE.Vector3(c.x + 4200, 3600, c.z + 5200), new THREE.Vector3(c.x - 200, 200, c.z)); }
  if (name === 'escarpment' && meta.circuits.escarpment_circuit) { const c = centroid(meta.circuits.escarpment_circuit); look(new THREE.Vector3(c.x + 1800, 1500, c.z + 2600), new THREE.Vector3(c.x, 180, c.z - 300)); }
  if (name === 'dunes') look(new THREE.Vector3(-6500, 1500, 1500), new THREE.Vector3(-5200, 10, 400));
  if (name === 'airport' || name.startsWith('airport-')) { const v = KIPT_CAM[(name.slice(8) || 'terminals') as keyof typeof KIPT_CAM] ?? KIPT_CAM.terminals, y0 = meshH(v.at[0], v.at[2]); look(new THREE.Vector3(v.cam[0], y0 + v.cam[1], v.cam[2]), new THREE.Vector3(v.at[0], y0 + v.at[1], v.at[2]), true); }
  if (name === 'kettle') look(new THREE.Vector3(-1760, 155, 1760), new THREE.Vector3(-1460, 14, 1450), true);
}

// ---------- fly lap ----------
let fly: { c: CircuitDef; t: number } | null = null;
function startFly(id: string): void {
  fly = { c: meta.circuits[id], t: 0 };
  controls.enabled = false;
}
function stopFly(): void {
  fly = null;
  controls.enabled = true;
}
function stepFly(dt: number): void {
  if (!fly) return;
  const c = fly.c, n = c.xz.length;
  const speed = 4.5; // samples per second (~12 m spacing * 3 -> about 140 km/h at 36 m/sample)
  fly.t = (fly.t + dt * speed) % n;
  const i = Math.floor(fly.t), f = fly.t - i;
  const at = (k: number): THREE.Vector3 => {
    const a = c.xz[k % n], b = c.xz[(k + 1) % n];
    const ya = c.y ? c.y[k % n] : hAt(a[0], a[1]), yb = c.y ? c.y[(k + 1) % n] : hAt(b[0], b[1]);
    return new THREE.Vector3(a[0] + (b[0] - a[0]) * f, (ya + (yb - ya) * f) * exag, a[1] + (b[1] - a[1]) * f);
  };
  const p = at(i), q = at(i + 9);
  camera.position.set(p.x, p.y + 6, p.z);
  camera.lookAt(q.x, q.y + 3, q.z);
}

// ---------- city circuit furniture: barriers, kerbs, gantry, pit lane, sectors, corner names ----------
let trackKit: TrackKit | null = null;
let goClock = 99;
/** the countdown's wall clock: the drive it belongs to and when it last advanced (null while paused, preparing or not counting) */
let countClock: { s: DriveState; at: number } | null = null;
let wxWarmAtGo = false;                                                  // the weather warm-up waits for GO when no intro covered it
const furnitureGroup = new THREE.Group();
furnitureGroup.name = 'furniture';
scene.add(furnitureGroup);
// the street furniture barely moves: still objects stop recomposing their matrices every frame (matrixFreeze.ts; a mover is unfrozen by the sweep).
// The scene root never moves either: left auto-updating, it forced every object in the world to re-multiply its world matrix each frame.
const furnitureFreeze = location.search.includes('freeze=0') ? null : new MatrixFreezer(furnitureGroup);
if (furnitureFreeze) { scene.updateMatrix(); scene.matrixAutoUpdate = false; }
// The same freeze for the other big static groups: the city, the terrain tiles and the forest (~14k objects that auto-updated a matrix every frame).
// Anything that moves later is handed back by the freezer's sweep; traffic, rail, aircraft, wildlife and the player's car live in other groups and are
// never watched. ?freezestatic=0 (or regionViewer.freezeStatic(false)) turns it off.
let staticFreezeOn = !location.search.includes('freezestatic=0');
const staticFreezers = new Map<THREE.Object3D, MatrixFreezer>();
function stepStaticFreeze(now: number): void {
  if (!staticFreezeOn) { if (staticFreezers.size) { for (const f of staticFreezers.values()) f.release(); staticFreezers.clear(); } return; }
  for (const g of [cityGroup, forestGroup, typeof terrain === 'undefined' ? null : terrain]) {
    if (!g) continue;
    let f = staticFreezers.get(g);
    if (!f) { f = new MatrixFreezer(g); staticFreezers.set(g, f); }
    f.step(now);
  }
}
let cityRoadMat: THREE.Material | null = null;                  // US MUTCD 2-lane asphalt (double-yellow center, white outer fog lines, wet-road PBR)
let usRoadMat4Lane: THREE.Material | null = null;               // US MUTCD 4-lane highway/freeway asphalt (double-yellow divider + dashed white lanes)
let usRoadMatPlain: THREE.Material | null = null;               // Clean unmarked weathered asphalt for intersection aprons (prevents X line clashes!)
let usRoadMatPass: THREE.Material | null = null;                // a two-lane road's passing zone both ways (broken yellow), and one way (solid + broken)
let usRoadMatPass1: THREE.Material | null = null;
let delineatorRefMat: THREE.Material | null = null;             // the delineators' reflectors, lit by the headlights (WebGPU)
let wildlifeWorld: WildlifeWorld | null = null;
let cityPath: { x: number; y: number; z: number }[] = [];       // dense path (about 6 m) for timing and barriers
/** the Grand Circuit's Jersey barriers in free roam: open (per side, per path index) where a street crosses the course, and the barrier's height */
let cityBarrierGap: [Uint8Array, Uint8Array] | null = null, cityBarrierY: Float32Array | null = null;
/** the pieces that close those openings, shown only while the Grand Circuit is being raced */
let cityJerseyFill: THREE.Object3D[] = [];
function densify(c: CircuitDef, step: number, closed = true): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  const n = c.xz.length;
  const lim = closed ? n : n - 1;
  for (let i = 0; i < lim; i++) {
    const a = c.xz[i], b = c.xz[(i + 1) % n];
    const ya = c.y ? c.y[i] : hAt(a[0], a[1]), yb = c.y ? c.y[(i + 1) % n] : hAt(b[0], b[1]);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.25) continue;
    const k = Math.max(1, Math.round(len / step));
    for (let j = 0; j < k; j++) {
      const t = j / k;
      out.push({ x: a[0] + (b[0] - a[0]) * t, y: ya + (yb - ya) * t, z: a[1] + (b[1] - a[1]) * t });
    }
  }
  if (!closed && n > 0) {
    const last = c.xz[n - 1];
    out.push({ x: last[0], y: c.y ? c.y[n - 1] : hAt(last[0], last[1]), z: last[1] });
  }
  return out;
}
function buildFurniture(): void {
  furnitureGroup.clear();
  streetCourses.clear();
  const c = meta.circuits.ironport_grand_circuit;
  if (!c) return;
  // the route starts at a corner; the start line sits 90 m down the Riverside straight so cars leave the grid on a straight
  // the circuit's own points are 22 m apart with a sharp vertex at every corner; round the corners and space the points evenly, so the road, barriers, kerbs and racing line have a curve to follow
  const sm = smoothClosedPath(c.xz, c.y, 12, 6);
  let P = densify({ ...c, xz: sm.xz, y: c.y ? sm.y : undefined } as CircuitDef, 6);
  P = [...P.slice(15), ...P.slice(0, 15)];
  cityPath = P;
  const n = P.length;
  const HALF = 5.5;
  const tan = (i: number): [number, number] => {
    const a = P[(i - 1 + n) % n], b = P[(i + 1) % n];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  // Continuous, strictly vertical F-shape concrete Jersey barrier walls along both edges of the Grand Circuit
  // (weathered precast concrete + tire scuffs + red/white outside-corner accents, smoothly following road height with zero block staggering or tilted angles)
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  {
    const greyRuns: [number, number, number][][] = [];
    const redRuns: [number, number, number][][] = [];
    const hazRuns: [number, number, number][][] = [];
    const off = HALF + 1.4;
    // where a street crosses the course the barrier opens in free roam (it ran on straight across the junction, so the street met a wall); the
    // opening is closed by a filler only while the circuit is raced
    const gaps: [Uint8Array, Uint8Array] = [new Uint8Array(n), new Uint8Array(n)];
    cityBarrierY = new Float32Array(n);
    for (let i = 0; i < n; i++) cityBarrierY[i] = Math.max(hAt(P[i].x, P[i].z) * exag, meshH(P[i].x, P[i].z));
    {
      const streets = (repairedCity ?? []).filter((r) => r.c !== 'freeway' && r.c !== 'ramp' && r.p.length > 1);
      const C = 40, grid = new Map<string, [number[], number[], number][]>();
      for (const r of streets) { const hw = r.c === 'arterial' ? 7.5 : 5; for (let k = 0; k < r.p.length - 1; k++) { const a = r.p[k], b = r.p[k + 1]; for (let gx = Math.floor(Math.min(a[0], b[0]) / C); gx <= Math.floor(Math.max(a[0], b[0]) / C); gx++) for (let gz = Math.floor(Math.min(a[1], b[1]) / C); gz <= Math.floor(Math.max(a[1], b[1]) / C); gz++) { const key = gx + ',' + gz; const l = grid.get(key); if (l) l.push([a, b, hw]); else grid.set(key, [[a, b, hw]]); } } }
      const X = (a: number[], b: number[], c: number[], d: number[]): number => {
        const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]); if (Math.abs(den) < 1e-9) return -1;
        const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den, u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
        return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
      };
      for (const [si, side] of [[0, -1], [1, 1]] as const) {
        const edgeAt = (i: number): number[] => { const [tx, tz] = tan(i); return [P[i].x - tz * off * side, P[i].z + tx * off * side]; };
        for (let i = 0; i < n; i++) {
          const a = edgeAt(i), b = edgeAt((i + 1) % n), [tx, tz] = tan(i);
          const l = grid.get(Math.floor(a[0] / C) + ',' + Math.floor(a[1] / C)); if (!l) continue;
          for (const [c0, c1, hw] of l) {
            if (X(a, b, c0, c1) < 0) continue;
            const sx = c1[0] - c0[0], sz = c1[1] - c0[1], sl = Math.hypot(sx, sz) || 1;
            if (Math.abs((sx * tx + sz * tz) / sl) > 0.82) continue;                     // running along the course (the course's own street), not across it
            const reach = Math.ceil((hw + 2.5) / 6);
            for (let k = -reach; k <= reach + 1; k++) gaps[si][((i + k) % n + n) % n] = 1;
          }
        }
      }
    }
    cityBarrierGap = gaps;
    const fillRuns: [number, number, number][][] = [];
    for (const side of [-1, 1]) {
      const gap = gaps[side < 0 ? 0 : 1];
      let fill: [number, number, number][] = [];
      const edge: ({ p: [number, number, number]; kind: 'grey' | 'red' | 'hazard' } | null)[] = [];
      for (let i = 0; i < n; i++) {
        const [tx, tz] = tan(i);
        const x = P[i].x - tz * off * side, z = P[i].z + tx * off * side;
        const [txA, tzA] = tan((i - 2 + n) % n), [txB, tzB] = tan((i + 2) % n);
        const turn = Math.atan2(txA * tzB - tzA * txB, txA * txB + tzA * tzB);
        // Smooth road edge height (anchored cleanly with the ribbon's -0.32 m footing so it never steps or floats on crowns)
        // on the gutter at the barrier's road face: the ribbon edge on this side (not the centre line's height, which on a cross-slope left the wall
        // floating over the low side or sunk into the high one) less the gutter's fall to ~6.6 m
        const exE = P[i].x - tz * HALF * side, ezE = P[i].z + tx * HALF * side;
        const roadY = Math.max(Math.max(hAt(exE, ezE) * exag, meshH(exE, ezE)), Math.max(hAt(P[i].x, P[i].z) * exag, meshH(P[i].x, P[i].z))) + RIBBON_LIFT - 0.013;
        const isOutsideCorner = Math.abs(turn) > 0.20 && (turn > 0 ? -1 : 1) === side;
        const kind: 'grey' | 'red' | 'hazard' = isOutsideCorner ? (side > 0 ? 'red' : 'hazard') : 'grey';
        // an opening: the run stops a point into it (so it ends at the street's edge), and the filler covers it
        if (pitOpening('ironport_grand_circuit',x,z)) {
          if (fill.length >= 2) fillRuns.push(fill);
          fill = []; edge.push(null); continue;
        }
        const open = gap[i] && gap[(i - 1 + n) % n] && gap[(i + 1) % n];
        edge.push(open ? null : { p: [x, roadY, z], kind });
        if (gap[i]) fill.push([x, roadY, z]); else if (fill.length) { fill.push([x, roadY, z]); if (fill.length >= 2) fillRuns.push(fill); fill = []; }
      }
      if (fill.length >= 2) fillRuns.push(fill);
      let curKind: 'grey' | 'red' | 'hazard' = 'grey';
      let curRun: [number, number, number][] = [];
      const flush = (): void => {
        if (curRun.length >= 2) (curKind === 'red' ? redRuns : curKind === 'hazard' ? hazRuns : greyRuns).push(curRun);
        curRun = [];
      };
      for (let k = 0; k <= n; k++) {
        const i = k % n, item = edge[i];
        if (!item) { flush(); continue; }
        const [tx, tz] = tan(i);
        if (curRun.length) {
          const prev = curRun[curRun.length - 1];
          const dx = item.p[0] - prev[0], dz = item.p[2] - prev[2], d = Math.hypot(dx, dz);
          if (d > 24 || (d > 0.25 && (dx * tx + dz * tz) / d < 0.28)) { flush(); }
        }
        if (curRun.length && item.kind !== curKind) {
          curRun.push(item.p);
          flush();
          curKind = item.kind;
          curRun.push(item.p);
        } else {
          curKind = item.kind;
          curRun.push(item.p);
        }
      }
      flush();
    }
    // the runs' points are the 6 m course points offset to the barrier line: on the 12 m corners that is a polygon (a 29-degree kink every 6 m beside the now
    // round road edge and kerbs). Each run is drawn through a Catmull-Rom curve at ~1 m (the points lie on the corner arcs, so the curve is the arc); heights
    // between points as before (straight between them). Ends stay exactly where they were (the openings at the cross streets are unchanged).
    const curveRun = (r: [number, number, number][]): [number, number, number][] => {
      if (r.length < 3) return r;
      const out: [number, number, number][] = [], m = r.length;
      for (let i = 0; i < m - 1; i++) {
        const p0 = r[Math.max(0, i - 1)], p1 = r[i], p2 = r[i + 1], p3 = r[Math.min(m - 1, i + 2)];
        const L = Math.hypot(p2[0] - p1[0], p2[2] - p1[2]), sub = Math.max(1, Math.min(12, Math.round(L)));
        for (let s = 0; s < sub; s++) {
          const t = s / sub, t2 = t * t, t3 = t2 * t;
          const cr = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
          out.push([cr(p0[0], p1[0], p2[0], p3[0]), p1[1] + (p2[1] - p1[1]) * t, cr(p0[2], p1[2], p2[2], p3[2])]);
        }
      }
      out.push(r[m - 1]);
      return out;
    };
    for (const runs of [greyRuns, redRuns, hazRuns, fillRuns]) for (let k = 0; k < runs.length; k++) runs[k] = curveRun(runs[k]);
    const gWall = buildJerseyBarrierRibbon(greyRuns, concreteBarrierMaterial('grey'), 'city-jersey-grey');
    const rWall = buildJerseyBarrierRibbon(redRuns, concreteBarrierMaterial('red'), 'city-jersey-red');
    const hWall = buildJerseyBarrierRibbon(hazRuns, concreteBarrierMaterial('hazard'), 'city-jersey-hazard');
    if (gWall) furnitureGroup.add(gWall);
    if (rWall) furnitureGroup.add(rWall);
    if (hWall) furnitureGroup.add(hWall);
    const fWall = fillRuns.length ? buildJerseyBarrierRibbon(fillRuns, concreteBarrierMaterial('grey'), 'city-jersey-race-fill') : null;
    cityJerseyFill = fWall ? [fWall] : [];
    if (fWall) { fWall.visible = false; fWall.traverse((q) => { q.userData.noCull = true; }); furnitureGroup.add(fWall); }   // its visibility is the race's, not the culler's
  }
  // Crisp uniform-width FIA corner apex kerbs (0.95 m constant width tucked strictly along the inside corner curb;
  // anchored +4.5 cm above the exact road centerline+edge height with strong polygonOffset so they NEVER z-fight, widen, or chase the car!)
  // The kerbs used to be laid on the 6 m course points: on the 12 m corners that is a 29-degree kink every 6 m (a polygon) and a fixed ±24 m whatever the
  // corner. Now (src/kerbs.ts) they follow the true arc on a 0.5 m path, run the length of the bend plus a 4 m run-in and run-out, merge where two corners
  // share a side, end on whole stripe cycles and taper at both ends. Still one mesh, one draw.
  const corners = c.corners ?? [];
  const kAcc: Acc = { pos: [], idx: [], uv: [] };
  const KERB_W = 0.95;
  const KERB_TILE = 2.6;
  // the racing surface's own line: the same rounded corners as P, but 1.5 m apart with the arcs laid finely, and closed, so the road's edges are curves on the
  // 12 m corners as well (on the 6 m points the inside edge was a polygon with a 29-degree kink every 6 m, and the kerbs now follow the true arc)
  const RP = smoothClosedPath(c.xz, c.y, 12, 1.5, 0.03).xz.map((p) => ({ x: p[0], z: p[1] }));
  RP.push({ ...RP[0] });
  const rn = RP.length;
  {
    const KS = 0.5, fine = smoothClosedPath(c.xz, c.y, 12, KS, 0.02).xz.map((p) => ({ x: p[0], z: p[1] }));
    // the road ribbon's own height (addRibbonUV over RP: two edges, straight between its points), so the kerb always sits on it, never under it
    const roadL = new Float32Array(rn), roadR = new Float32Array(rn);
    for (let i = 0; i < rn; i++) {
      const a = RP[Math.max(i - 1, 0)], b = RP[Math.min(i + 1, rn - 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
      const sC = Math.max(hAt(RP[i].x, RP[i].z) * exag, meshH(RP[i].x, RP[i].z));
      const lx = RP[i].x - dz * 5.5, lz = RP[i].z + dx * 5.5, rx = RP[i].x + dz * 5.5, rz = RP[i].z - dx * 5.5;
      roadL[i] = Math.max(Math.max(hAt(lx, lz) * exag, meshH(lx, lz)), sC) + RIBBON_LIFT;
      roadR[i] = Math.max(Math.max(hAt(rx, rz) * exag, meshH(rx, rz)), sC) + RIBBON_LIFT;
    }
    const pHash = new Map<number, number[]>();
    for (let i = 0; i < rn; i++) { const k = Math.floor(RP[i].x / 20) * 100003 + Math.floor(RP[i].z / 20); (pHash.get(k) ?? (pHash.set(k, []), pHash.get(k)!)).push(i); }
    /** the road ribbon's height at x,z (lateral offset by the nearest segment) */
    const roadY = (x: number, z: number): number => {
      let bi = -1, bd = Infinity;
      const cx = Math.floor(x / 20), cz = Math.floor(z / 20);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of pHash.get((cx + a) * 100003 + cz + b) ?? []) { const d = (RP[i].x - x) ** 2 + (RP[i].z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
      if (bi < 0) return -1e9;
      let best = -1e9, bestD = Infinity;
      for (const j of [bi - 1, bi]) {
        if (j < 0 || j + 1 >= rn) continue;
        const A = RP[j], B = RP[j + 1], ex = B.x - A.x, ez = B.z - A.z, L2 = ex * ex + ez * ez || 1;
        const t = Math.max(0, Math.min(1, ((x - A.x) * ex + (z - A.z) * ez) / L2)), px = A.x + ex * t, pz = A.z + ez * t, d = Math.hypot(x - px, z - pz);
        if (d >= bestD) continue;
        const ll = Math.sqrt(L2), o = ((x - px) * -ez + (z - pz) * ex) / ll;                // + to the left (the ribbon's left edge)
        const f = Math.max(0, Math.min(1, (o / 5.5 + 1) / 2));
        const yl = roadL[j] + (roadL[j + 1] - roadL[j]) * t, yr = roadR[j] + (roadR[j + 1] - roadR[j]) * t;
        best = yr + (yl - yr) * f; bestD = d;
      }
      return best;
    };
    const ground = (x: number, z: number): number => Math.max(hAt(x, z) * exag, meshH(x, z));
    // every real corner gets one, named or not: the named ones plus any vertex of the drawn layout that turns more than ~26 degrees (merged with the names)
    const bends: { x: number; z: number }[] = [...corners];
    { const xz = c.xz, m = xz.length; for (let i = 0; i < m; i++) { const a = xz[(i - 1 + m) % m], b = xz[i], d = xz[(i + 1) % m]; const t = Math.abs(Math.atan2((b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]), (b[0] - a[0]) * (d[0] - b[0]) + (b[1] - a[1]) * (d[1] - b[1]))); if (t > 0.45 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5) bends.push({ x: b[0], z: b[1] }); } }
    const spans = mergeSpans(cornerSpans(fine, true, bends, { step: KS, minCurv: 1 / 160, maxHalf: 45, runOut: 4, minHalf: 8, k: 3 }), fine.length, true, Math.round(6 / KS), Math.round(10 / KS));
    // A street-circuit kerb is nearly flush: it starts 6 mm over the asphalt at the racing side (no lip to catch a tyre) and rises to 2.5 cm at the road
    // edge, a gentle chamfer the wheels feel as a rumble, not a ramp. (It stood a flat 4.5 cm over the road, every vertex, so its racing side was a 4.5 cm
    // step.) At the tapered ends the rise shrinks with the width, so the end cap is a sliver at road level, not a 2.5 cm block.
    let kInner = HALF - KERB_W;
    for (const sp of spans) {
      kerbStrip(fine, true, sp, HALF - KERB_W, HALF + 0.02, KERB_TILE, 1.6, (i, x, z, o) => {
        const p = fine[i];
        // on the ribbon's own plane (the old max with the terrain under the kerb + 12 cm stood it above the ribbon wherever the ground rose to the edge)
        const ry = roadY(x, z);
        const base = ry > -1e8 ? ry : Math.max(ground(p.x, p.z), ground(x, z)) + RIBBON_LIFT;
        if (o < HALF + 0.01) { kInner = o; return base + 0.006; }
        return base + 0.006 + 0.019 * Math.max(0, Math.min(1, (HALF + 0.02 - kInner) / KERB_W));
      }, kAcc as unknown as KerbGeo);
    }
    console.log('kerbs: grand circuit', spans.length, 'runs,', kAcc.pos.length / 3, 'vertices from', corners.length, 'named corners and', bends.length - corners.length, 'layout bends');
  }
  {
    const km = accMeshTex(kAcc, loadPbr1K('ground_rumble_strip.png', true, 0xc8382e, 512), 0.78, -9);
    const kMat = km.material as THREE.MeshStandardMaterial;
    kMat.polygonOffset = true;
    kMat.polygonOffsetFactor = -9;
    kMat.polygonOffsetUnits = -18;
    kMat.normalMap = loadPbr1K('ground_rumble_strip_normal.png', false, 0x8080ff, 512);
    kMat.normalScale = new THREE.Vector2(1.05, 1.05);
    kMat.roughnessMap = loadPbr1K('ground_rumble_strip_roughness.png', false, 0xc0c0c0, 512);
    kMat.needsUpdate = true;
    furnitureGroup.add(km);
    driveSurfaces.push(km);
  }
  // racing surface over the street: crisp US MUTCD asphalt (double solid amber-yellow centerline + solid white outer fog lines)
  const roadAcc: Acc = { pos: [], idx: [], uv: [] };
  addRibbonUV(roadAcc, RP.map((p) => [p.x, p.z]), 11, RIBBON_LIFT, 6.2);
  {
    const rm = accMeshTex(roadAcc, createUsRoadTexture('2lane'), 0.8, -4);
    if (USE_WEBGPU && tslRegionCtx) {
      const leanRoad = perfTier !== 'high' || mobileProfile.isMobile;
      setApexAsphaltNormalMap(loadPbr1K('ground_asphalt_dry_normal.png', false, 0x8080ff, 1024));   // the road's aggregate micro-normal (same texture as roadUniforms.tRN)
      cityRoadMat = createApexUsRoadTslMaterial({ map: createUsRoadTexture('2lane'), shared: tslRegionCtx.shared, gi: tslRegionCtx.gi, polygonOffsetFactor: -4, roughness: 0.80, leanMobile: leanRoad }) as unknown as THREE.Material;
      rm.material = cityRoadMat;
      usRoadMat4Lane = createApexUsRoadTslMaterial({ map: createUsRoadTexture('4lane'), shared: tslRegionCtx.shared, gi: tslRegionCtx.gi, polygonOffsetFactor: -4, roughness: 0.80, leanMobile: leanRoad }) as unknown as THREE.Material;
      usRoadMatPlain = createApexUsRoadTslMaterial({ map: createUsRoadTexture('plain'), shared: tslRegionCtx.shared, gi: tslRegionCtx.gi, polygonOffsetFactor: -6, roughness: 0.82, leanMobile: leanRoad }) as unknown as THREE.Material;
      usRoadMatPass = createApexUsRoadTslMaterial({ map: createUsRoadTexture('2lane-pass'), shared: tslRegionCtx.shared, gi: tslRegionCtx.gi, polygonOffsetFactor: -4, roughness: 0.80, leanMobile: leanRoad, tileM: PASS_TILE_M }) as unknown as THREE.Material;
      usRoadMatPass1 = createApexUsRoadTslMaterial({ map: createUsRoadTexture('2lane-pass1'), shared: tslRegionCtx.shared, gi: tslRegionCtx.gi, polygonOffsetFactor: -4, roughness: 0.80, leanMobile: leanRoad, tileM: PASS_TILE_M }) as unknown as THREE.Material;
      delineatorRefMat = createApexReflectorTslMaterial(tslRegionCtx.shared) as unknown as THREE.Material;
    } else {
      cityRoadMat = rm.material as THREE.Material;
      usRoadMat4Lane = new THREE.MeshStandardMaterial({
        map: createUsRoadTexture('4lane'),
        roughness: 0.8,
        metalness: 0,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8,
      });
      const passMat = (v: '2lane-pass' | '2lane-pass1'): THREE.Material => { const m = (cityRoadMat as THREE.MeshStandardMaterial).clone(); m.map = createUsRoadTexture(v); return m; };
      usRoadMatPass = passMat('2lane-pass');
      usRoadMatPass1 = passMat('2lane-pass1');
      usRoadMatPlain = new THREE.MeshStandardMaterial({
        map: createUsRoadTexture('plain'),
        roughness: 0.82,
        metalness: 0,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -12,
      });
    }
    furnitureGroup.add(rm);
    driveSurfaces.push(rm);
  }
  // The gutter: asphalt from the ribbon's edge (5.5 m) to under the Jersey barriers (they stand at 6.9 m, the road face at ~6.6 m), at the ribbon edge's own
  // height falling 1.2 cm to the barrier like a street's gutter. Between the ribbon and the barriers there used to be only the terrain mesh, RIBBON_LIFT
  // (12 cm) and more below the ribbon: a tyre over the edge dropped into that slot and the ribbon edge was a 12 cm kerb it climbed back out over. Now the
  // street runs flat to the barrier as a city street runs to its kerb. Drivable; one mesh, one draw.
  {
    const GUT_IN = HALF, GUT_OUT = HALF + 1.25;
    const gAcc: Acc = { pos: [], idx: [], uv: [] };
    const gy = (x: number, z: number): number => Math.max(hAt(x, z) * exag, meshH(x, z));
    for (const sd of [-1, 1]) {
      const base = gAcc.pos.length / 3;
      let dist = 0;
      for (let i = 0; i < rn; i++) {
        const p = RP[i], a = RP[Math.max(i - 1, 0)], b = RP[Math.min(i + 1, rn - 1)];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
        const nx = -dz * sd, nz = dx * sd;                                             // sd +1: the ribbon's left edge (addRibbonUV's +n side)
        const ex = p.x + nx * GUT_IN, ez = p.z + nz * GUT_IN;
        const edgeY = Math.max(gy(ex, ez), gy(p.x, p.z)) + RIBBON_LIFT;                // exactly the ribbon edge vertex
        gAcc.pos.push(ex, edgeY - 0.002, ez, p.x + nx * GUT_OUT, edgeY - 0.014, p.z + nz * GUT_OUT);
        gAcc.uv!.push(0, dist / 6.2, (GUT_OUT - GUT_IN) / 11, dist / 6.2);
        if (i < rn - 1) dist += Math.hypot(RP[i + 1].x - p.x, RP[i + 1].z - p.z);
      }
      for (let i = 0; i < rn - 1; i++) {
        const k = base + i * 2;
        if (sd > 0) gAcc.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); else gAcc.idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const gm = accMeshTex(gAcc, createUsRoadTexture('plain'), 0.82, -4);
    if (usRoadMatPlain) gm.material = usRoadMatPlain;
    gm.name = 'city-course-gutter';
    furnitureGroup.add(gm);
    driveSurfaces.push(gm);
  }
  // start and finish gantry with a chequered line
  const [gx, gz] = tan(0);
  const g0 = P[0];
  const gy = Math.max(hAt(g0.x, g0.z) * exag, meshH(g0.x, g0.z));
  const gantry = new THREE.Group();
  box(1.4, 8.5, 1.4, 0x4b5462, -(HALF + 2.5), 4.25, 0, gantry, 0.56);
  box(1.4, 8.5, 1.4, 0x4b5462, HALF + 2.5, 4.25, 0, gantry, 0.56);
  // Concrete plinth anchors + FIA red/white base trim so the start gantry seats crisply on the shoulder
  box(2.0, 0.85, 2.0, 0x84888c, -(HALF + 2.5), 0.42, 0, gantry, 0.05);
  box(2.0, 0.85, 2.0, 0x84888c, HALF + 2.5, 0.42, 0, gantry, 0.05);
  box(2 * (HALF + 3.2), 1.6, 1.6, 0x3e4654, 0, 8.7, 0, gantry, 0.58);
  box(2 * (HALF + 3.3), 0.20, 1.72, 0xd43828, 0, 7.86, 0, gantry, 0.22);
  const banner = box(2 * HALF, 1.3, 0.3, 0xffffff, 0, 8.7, 0.9, gantry);
  (banner.material as THREE.MeshStandardMaterial).emissive = new THREE.Color(0xffd27a);
  (banner.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.7;
  gantry.position.set(g0.x, gy, g0.z);
  gantry.rotation.y = Math.atan2(gx, gz);
  furnitureGroup.add(gantry);
  const chk = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.02, 1.1), stdMat(0xffffff, 0.6), 2 * Math.floor(2 * HALF / 1.1));
  let ci = 0;
  for (let a = 0; a < Math.floor(2 * HALF / 1.1); a++) for (let b = 0; b < 2; b++) {
    const lx = (a - Math.floor(HALF / 1.1)) * 1.1, lz = b * 1.1;
    const x = g0.x + (-gz) * lx + gx * lz, z = g0.z + gx * lx + gz * lz;
    m4.makeTranslation(x, hAt(x, z) * exag + RIBBON_LIFT + 0.012, z);
    chk.setMatrixAt(ci, m4);
    chk.setColorAt(ci, col.setHex((a + b) & 1 ? 0x101010 : 0xf2f2f2));
    ci++;
  }
  chk.count = ci;
  chk.rotation.set(0, 0, 0);
  furnitureGroup.add(chk);
  // pit lane: a parallel service lane after the line
  const pit: number[][] = [];
  for (let i = 0; i < 42; i++) { const [tx, tz] = tan(i); pit.push([P[i].x + tz * 15.5, P[i].z - tx * 15.5]); }
  const pitAcc: Acc = { pos: [], idx: [], uv: [] };
  addRibbonUV(pitAcc, pit, 8, 0.33, 5);
  furnitureGroup.add(accMeshTex(pitAcc, gameTex('pit'), 0.9, -3));
  trackKit = new TrackKit({ P, corners: corners as { x: number; z: number; turn: number }[], ground: (x, z) => hAt(x, z) * exag, HALF, pitFrom: 0, pitTo: 41, gantryAt: 0 });
  mergeStaticScenery(trackKit.group, 800);
  furnitureGroup.add(trackKit.group);
  const gridQuad = new THREE.Mesh(new THREE.PlaneGeometry(26, 10.5), new THREE.MeshStandardMaterial({ map: gameTex('grid', false), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  gridQuad.rotation.order = 'YXZ';
  gridQuad.rotation.x = -Math.PI / 2;
  gridQuad.rotation.y = -Math.atan2(gz, gx);
  gridQuad.position.set(g0.x - gx * 15, hAt(g0.x - gx * 15, g0.z - gz * 15) * exag + RIBBON_LIFT + 0.012, g0.z - gz * 15);      // on the road surface: 40 cm up it buried the car
  furnitureGroup.add(gridQuad);
  furnitureGroup.add(ribbon(pit, null, 0.4, 0xf2f2f2, 0.42));
  // sector markers at one third and two thirds of the lap (exact road-deck max(hAt, meshH) height matching CityBroadcastLights LED signboards mounted atop!)
  [[Math.floor(n / 3), 0x2e7bd6, 'SECTOR 2'], [Math.floor(2 * n / 3), 0xa44cd6, 'SECTOR 3']].forEach(([idx, color, text]) => {
    const p = P[idx as number], [tx, tz] = tan(idx as number);
    const archY = Math.max(hAt(p.x, p.z) * exag, meshH(p.x, p.z));
    const arch = new THREE.Group();
    box(0.8, 6, 0.8, color as number, -(HALF + 1.8), 3, 0, arch);
    box(0.8, 6, 0.8, color as number, HALF + 1.8, 3, 0, arch);
    box(2 * (HALF + 1.8), 0.8, 0.8, color as number, 0, 6, 0, arch);
    arch.position.set(p.x, archY, p.z);
    arch.rotation.y = Math.atan2(tx, tz);
    furnitureGroup.add(arch);
    furnitureGroup.add(label(text as string, p.x, archY + 22, p.z, '#' + (color as number).toString(16).padStart(6, '0'), 0.5));
  });
  // corner names
  for (const cn of corners) {
    furnitureGroup.add(label(`T${(cn as any).n ?? ''} ${cn.name}`, cn.x, hAt(cn.x, cn.z) * exag + 34, cn.z, '#ffd9a0', 0.5));
  }

  // Other two race circuits: Pinewood Rally Stage & Great Lakes Cliff Raceway
  const rallyCircuit = meta.circuits.pinewood_rally_stage;
  if (rallyCircuit) {
    const rallyDense = densify(rallyCircuit, 6);
    rallyNear = makeCorridor(rallyDense);
    const builtRally = buildPinewoodRallyCircuit({
      circuit: rallyCircuit,
      ground: (x, z) => meshH(x, z),
      exag,
    });
    furnitureGroup.add(builtRally.group);
    if (builtRally.road) { driveSurfaces.push(builtRally.road); surfGrid = null; }
    // Register breakable wooden fence posts & corner rally signs along the off-road rally verges so you can smash right through them!
    for (let i = 4; i < rallyDense.length - 4; i += 6) {
      const a = rallyDense[i - 1], b = rallyDense[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len, nz = dx / len;
      const p = rallyDense[i];
      for (const side of [-1, 1]) {
        const px = p.x + nx * side * 5.6, pz = p.z + nz * side * 5.6;
        worldPhys.addBreakable(px, meshH(px, pz), pz, (i % 18 === 0) ? 'sign' : 'fence', 0.85);
      }
    }
  }
  const cliffCircuit = meta.circuits.great_lakes_cliff_raceway;
  if (cliffCircuit && cliffDesign) {
    // the road is laid on the terrain mesh that is drawn (hAt is a smoother surface and let the grass through), in the same asphalt as the city circuit, and the car rides on it
    tunnelRenderCfg.node = USE_WEBGPU;                                                 // the tunnels' own materials: node (daylight uniform) on WebGPU, baked on WebGL
    const builtCliff = buildCliffRacewayCircuit({
      circuit: cliffCircuit,
      ground: (x, z) => meshH(x, z),
      exag,
      // a closed race track has no centre line: the unmarked asphalt (its own white edge lines and kerbs are laid on it), not the street's double yellow
      roadMaterial: usRoadMatPlain ?? cityRoadMat ?? undefined,
      design: cliffDesign!,
    });
    furnitureGroup.add(builtCliff.group);
    driveSurfaces.push(builtCliff.road, ...(builtCliff.shoulders ?? []));
    surfGrid = null;
    cliffNear = makeCorridor(builtCliff.path);
    cliffPathPts = builtCliff.path;
    cliffTunnelNear = builtCliff.tunnelPath.length ? makeCorridor(builtCliff.tunnelPath) : null;
  }
  if (venues) {
    // the venues: their surfaces ride like roads, their circuits (now with heights) replace the stubs
    const vb = venues.build((x, z) => meshH(x, z));
    furnitureGroup.add(vb.group);
    driveSurfaces.push(...vb.surfaces);
    surfGrid = null;
    for (const [id, c] of Object.entries(vb.circuits)) { meta.circuits[id] = c as typeof meta.circuits[string]; CLOSED_CIRCUITS.add(id); RUN_NAMES[id] = c.name; }
    venueEventsReady();
  }
  if (wild) {
    // the trails (draped on the drawn terrain), the marsh boardwalks (ridden like roads) and the marshes
    const wb = wild.build((x, z) => meshH(x, z));
    furnitureGroup.add(wb.group);
    driveSurfaces.push(...wb.surfaces);
    surfGrid = null;
    trailsReady();
  }
  if (air) {
    const ab = air.build((x, z) => meshH(x, z));
    scene.add(ab.group);                                                               // aircraft move: not in the furniture the culler indexes as static
    driveSurfaces.push(...ab.surfaces);
    surfGrid = null;
    airReady();
  }
  (window as unknown as { apexWorld?: unknown }).apexWorld = { venues, wild, air, walker, satnav: () => satnavUi, openSatnav, startDrive, sim: () => simLayer, startVenueEvent, venueRun: () => venueRun };   // review hooks (scripts/apex-venue-shots.mjs)

  // countryside set pieces for the reference shots: creek, covered bridge, paved and dirt lanes, barn
  {
    if (countryScenes) { furnitureGroup.remove(countryScenes.group); for (const r of countryScenes.roads) { const i = driveSurfaces.indexOf(r); if (i >= 0) driveSurfaces.splice(i, 1); } }
    // no country road runs onto a tarmac circuit: each is cut where it would enter one (the circuit's barriers end it); the rally stage and the scenic circuits keep their junctions
    const netOff = countryNet ? { ...countryNet, roads: countryNet.roads.flatMap((r) => {
      const pieces: number[][][] = []; let cur: number[][] = [];
      if (!r.xz.some((p) => onCourse(p[0], p[1], 40, TARMAC_CIRCUITS))) return [r];                // far from every tarmac circuit: as it is
      const dense: number[][] = [];
      r.xz.forEach((p, i) => { if (i) { const q = r.xz[i - 1], L = Math.hypot(p[0] - q[0], p[1] - q[1]), k = Math.max(1, Math.ceil(L / 3)); for (let j = 1; j < k; j++) dense.push([q[0] + (p[0] - q[0]) * j / k, q[1] + (p[1] - q[1]) * j / k]); } dense.push(p); });
      // the Ironworks' crossings: where grade-separated (overpass or underpass), the highway stays continuous underneath or overhead!
      // Only at-grade crossings (indCrossings) are trimmed at the course's edge.
      const OTHER = TARMAC_CIRCUITS.filter((id) => id !== IND);
      const indSepPts = (meta.circuits[IND] as { xz?: number[][] } | undefined)?.xz ?? [];
      const indGradeSepAt = (x: number, z: number): boolean => {
        if (!industrialYs || !indSepPts.length) return false;
        let k = 0, bd = 1e18;
        for (let i = 0; i < indSepPts.length; i++) {
          const d = (indSepPts[i][0] - x) ** 2 + (indSepPts[i][1] - z) ** 2;
          if (d < bd) { bd = d; k = i; }
        }
        return bd < 32 * 32 && Math.abs(industrialYs[k] - hAt(indSepPts[k][0], indSepPts[k][1])) > 3.5;
      };
      const onTarmac = (x: number, z: number): boolean => onCourse(x, z, 1, OTHER) || (!indGradeSepAt(x, z) && onCourse(x, z, indCrossings.some((q) => Math.hypot(q.x - x, q.z - z) < q.along + 14) ? -1.6 : 1, [IND]));
      if (!dense.some((p) => onTarmac(p[0], p[1]))) return [r];
      for (const p of dense) { if (onTarmac(p[0], p[1])) { if (cur.length > 1) pieces.push(cur); cur = []; } else cur.push(p); }
      if (cur.length > 1) pieces.push(cur);
      return pieces.map((xz) => ({ ...r, xz }));
    }) } : undefined;
    countryScenes = buildCountryScenes({
      ground: (x, z) => meshH(x, z),
      roadMaterial: cityRoadMat ?? undefined,
      roadMaterial4Lane: usRoadMat4Lane ?? undefined,
      plainRoadMaterial: usRoadMatPlain ?? undefined,
      roadMaterialPass: usRoadMatPass ?? undefined,
      roadMaterialPass1: usRoadMatPass1 ?? undefined,
      reflectorMaterial: delineatorRefMat ?? undefined,
      network: netOff,
      railClear: railRoadIndex(),
      shoreline: shoreHw ?? undefined,
      flatAt: (x, z) => crossingFlatAt(x, z),
    });
    furnitureGroup.add(countryScenes.group);
    driveSurfaces.push(...countryScenes.roads);
    surfGrid = null;
    (window as any).countryShots = countryScenes.shots;
    if (!countryScenesBarriersAdded) { countryScenesBarriersAdded = true; for (const b of countryScenes.barriers) worldPhys.addSolidBox(b.x, b.z, b.hw, b.hd, b.rot, 'wall', b.y0, b.y1); }   // the country roads' retaining walls and guardrails hold the car
    { const cs = countryScenes; (window as any).apexRoadAudit = () => auditRoads(cs.pavedRuns, (x, z) => meshH(x, z)); (window as any).apexRoadProfileAt = (x: number, z: number) => profileNear(countryNet?.roads ?? [], x, z); }   // review hook: kinks, steep grades and faces beside the country roads
  }

  if (meta.circuits[IND]) {
    const ic = buildIndustrialCircuit({
      pitOpening: (x,z) => pitOpening(IND,x,z), path: meta.circuits[IND].xz.map((q) => ({ x: q[0], z: q[1] })),
      ground: (x, z) => meshH(x, z),
      roadMaterial: cityRoadMat ?? undefined,
      ys: industrialYs,
      grade: industrialGrade,
      crossings: indCrossings,
      pierClear: (x, z) => !(countryScenes && countryScenes.pavedNear(x, z, 3.0)) && !paintedRoad(x, z, 2.5),
    });
    streetCourses.set(IND, ic);
    furnitureGroup.add(ic.group);
    driveSurfaces.push(ic.road);
    surfGrid = null;
    industrialPath = ic.path;
    indNear = makeCorridor(ic.path);
    // the districts round it from the library pieces (src/ironworksDistrict.ts). Only low rail yard sidings/wagons (r <= 4) may pass underneath the rail bridge;
    // tall halls, tanks, and flare stacks never stand inside the bridge corridor.
    if (industrialRaw && industrialYs) {
      const ys = industrialYs, P = ic.path;
      const elevated = (x: number, z: number): boolean => { let k = 0, bd = 1e18; for (let i = 0; i < P.length; i += 2) { const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (d < bd) { bd = d; k = i; } } return bd < 16 * 16 && ys[k] - hAt(P[k].x, P[k].z) > 6; };
      const bridge = industrialGrade.find((g) => g.kind === 'bridge' && !g.road);
      const pb = simPlan?.net?.lines.find(l => /port branch/i.test(l.name))?.profile ??
        userMap?.features.find((f) => f.type === 'rail' && /port branch/i.test(f.name ?? ''));
      let rail: { x: number; z: number; dx: number; dz: number } | undefined;
      if (bridge && pb) {
        // Project the bridge onto the built rail alignment, including smoothed bends.
        let nearest = Infinity;
        for (let i=1;i<pb.pts.length;i++) {
          const a=pb.pts[i-1], b=pb.pts[i], dx=b[0]-a[0], dz=b[1]-a[1];
          const len2=dx*dx+dz*dz;
          if (len2<0.001) continue;
          const t=Math.max(0,Math.min(1,((bridge.at[0]-a[0])*dx+(bridge.at[1]-a[1])*dz)/len2));
          const x=a[0]+dx*t, z=a[1]+dz*t, d=Math.hypot(x-bridge.at[0],z-bridge.at[1]);
          if (d<nearest) { nearest=d; rail={x,z,dx,dz}; }
        }
      }
      // the Ironworks is a working steelworks laid out by its process flow (src/steelworksDistrict.ts; the harbor circuit keeps the generic district)
      const iwBlocked = (x: number, z: number, r: number): boolean => insideBuilding(x,z,r) || (r >= 5 && railBlocked(x,z)) ||
          (!(r <= 1.5 && elevated(x,z)) && (onCourse(x,z,r) || paintedRoad(x,z,r) || (FOOT_KEEP && onRoadFoot(x,z,r,true))));
      const sw = STEEL_ON ? buildSteelworks({
        route: industrialRaw.xz, sectors: industrialRaw.sectors, ground: (x, z) => meshH(x, z), water: (x, z) => hAt(x, z) < 2.5, rail, blocked: iwBlocked,
        course: P, courseY: (i) => ys[i] + 0.42, piers: portData?.piers, deckY: portData?.platform.y,
      }) : null;
      const d = sw ?? buildIronworksDistrict({ route: industrialRaw.xz, sectors: industrialRaw.sectors, ground: (x, z) => meshH(x, z), water: (x, z) => hAt(x, z) < 2.5, rail, blocked: iwBlocked });
      if (sw) { fuseInstances(sw.raceDress, 400); mergeByMaterial(sw.raceDress, 400); ic.event.add(sw.raceDress); if (sw.fenceRuns.length) ic.event.add(catchFence(sw.fenceRuns)); }     // stands, marshal posts and catch fences: race day only
      fuseInstances(d.group, 400);
      if (sw) { const man = sw.manifest; (window as unknown as { ironworksAudit: unknown }).ironworksAudit = () => auditIronworks(man, { onCourse: (x, z, r) => onCourse(x, z, r), courseY: (x, z) => { let k = 0, bd = 1e18; for (let i = 0; i < P.length; i++) { const q = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (q < bd) { bd = q; k = i; } } return bd < 400 ? ys[k] + 0.42 : null; }, ground: (x, z) => meshH(x, z), water: (x, z) => hAt(x, z) < 2.5 }); }
      for (const sol of d.solids) worldPhys.addSolidBox(sol.x, sol.z, sol.hw, sol.hd, sol.rot, sol.kind);   // the halls, tanks and stacks are solid (cars drove through them)
      addDistrictLots(d.lots);
      mergeByMaterial(d.group, 400);
      furnitureGroup.add(d.group);
      console.log('ironworks district', JSON.stringify(d.counts)); (window as unknown as { districtAt: unknown }).districtAt = { ...((window as unknown as { districtAt?: object }).districtAt ?? {}), ironworks: d.at };
    }
  }
  if (meta.circuits[HARB]) {
    const hc = buildIndustrialCircuit({ pitOpening: (x,z) => pitOpening(HARB,x,z), path: meta.circuits[HARB].xz.map((q) => ({ x: q[0], z: q[1] })), ground: (x, z) => meshH(x, z), roadMaterial: cityRoadMat ?? undefined, ys: harborYs });
    streetCourses.set(HARB, hc); hc.group.name = 'harbor-circuit';
    furnitureGroup.add(hc.group);
    driveSurfaces.push(hc.road);
    surfGrid = null;
    harborPath = hc.path;
    harborNear = makeCorridor(hc.path);
    if (harborRaw) {
      const d = buildIronworksDistrict({ route: harborRaw.xz, sectors: harborRaw.sectors, ground: (x, z) => meshH(x, z), water: (x, z) => hAt(x, z) < 2.5, blocked: (x, z, r) => buildingRoadBlocked(x, z, r) || (r >= 5 && railBlocked(x, z)) || insideBuilding(x, z, r) });
      d.group.name = 'harbor-district'; addDistrictLots(d.lots); for (const sol of d.solids) worldPhys.addSolidBox(sol.x, sol.z, sol.hw, sol.hd, sol.rot, sol.kind); mergeByMaterial(d.group, 400); furnitureGroup.add(d.group);
      console.log('harbor district', JSON.stringify(d.counts)); (window as unknown as { districtAt: unknown }).districtAt = { ...((window as unknown as { districtAt?: object }).districtAt ?? {}), harbor: d.at };
    }
  }
  if (meta.circuits[CIV]) {
    const cc = buildIndustrialCircuit({ pitOpening: (x,z) => pitOpening(CIV,x,z), path: meta.circuits[CIV].xz.map((q) => ({ x: q[0], z: q[1] })), ground: (x, z) => meshH(x, z), roadMaterial: cityRoadMat ?? undefined, ys: civicYs });
    streetCourses.set(CIV, cc); cc.group.name = 'civic-circuit';
    furnitureGroup.add(cc.group);
    driveSurfaces.push(cc.road);
    surfGrid = null;
    civicPath = cc.path;
    civicNear = makeCorridor(cc.path);
  }

  if (simPlan && (simPlan.net || simPlan.L || simPlan.data.zones.length)) {
    // no signal pole or stop sign on a painted street or inside the city circuit's barriers (they stand 1.4 m past its 5.5 m half width)
    if (simLayer) scene.remove(simLayer.group);
    const gcx = meta.circuits.ironport_grand_circuit as { xz?: number[][]; y?: number[] } | undefined;
    const inCircuit = gcx?.xz ? makeCorridor(smoothClosedPath(gcx.xz, gcx.y, 12, 6).xz.map((p) => ({ x: p[0], z: p[1] }))) : null;
    // Feed the municipal street loops to the ordinary delivery/commuter graph
    // after rail planning. Supply design elevations so underpasses stay separate.
    const publicRoads: RoadInput[] = [];
    for (const [id,course] of streetCourses) {
      const ys = id===IND ? industrialYs : id===HARB ? harborYs : civicYs;
      if (!ys || ys.length!==course.path.length || !ys.length) continue;
      const pts = course.path.map(p => [p.x,p.z] as [number,number]);
      const levels = ys.map(y=>y+0.42);
      if (Math.hypot(pts[0][0]-pts[pts.length-1][0],pts[0][1]-pts[pts.length-1][1])>0.01) {
        pts.push(pts[0]); levels.push(levels[0]);
      }
      publicRoads.push({id,cls:'collector',pts,ys:levels,half:6.2,lanes:1,speed:13});
    }
    const roads = simPlan.data.roads.map(r => {
      if (r.ys || !r.pts.some(([x,z]) => industrialGrade.some(g=>Math.hypot(g.at[0]-x,g.at[1]-z)<350))) return r;
      return {...r,ys:r.pts.map(([x,z])=>meshH(x,z))};
    });
    const trafficPlan = {...simPlan,data:{...simPlan.data,roads:roads.concat(publicRoads)}};
    simLayer = new SimLayer(trafficPlan, { streetHeight: (id,x,z) => streetCourses.has(id) ? circuitTrackY(id,x,z) : null, ground: (x, z) => meshH(x, z), carGround: (x, z) => groundH(x, z), water: (x, z) => hAt(x, z) < 2.5, keepOut: (x, z) => paintedRoad(x, z, 0.5) || !!inCircuit?.(x, z, 7.6) || onCourse(x, z, 1), buildingKeepOut: FOOT_KEEP ? (x, z) => onRoadFoot(x, z, 1.5, true) || paintedRoad(x, z, 1) || onCourse(x, z, 2) : undefined , roadDist,
      // crosswalks only where people walk: the city's painted streets (with their footways) and the rural towns, never on or beside a race course
      crosswalkOk: (x, z) => (paintedRoad(x, z, 1.5, true) || nearRuralTown(x, z, 0)) && !onCourse(x, z, 1) });
    for (const b of simLayer.rail?.buildings ?? []) worldPhys.addSolidBox(b.x, b.z, b.hw, b.hd, b.rot, 'building');   // the station and the freight shed are solid
    simLayer.group.userData.dynamicInstanced = true;
    // Add directly to scene (not furnitureGroup) so operating Rail & Halcyon Airport stay live & visible even on 60 FPS Map Overview!
    scene.add(simLayer.group);
    simLayer.setMapOverview(mapMode);
    driveSurfaces.push(...simLayer.surfaces);
    surfGrid = null;
  }
  if (utilData) {
    // a pylon standing on a race course or any road/highway walks along its line (toward a neighbour) to the nearest clear spot, so the wires still run pylon to pylon
    const pylonBad = (x: number, z: number): boolean => onCourse(x, z, 9) || (FOOT_KEEP && onRoadFoot(x, z, 6, true));
    let moved = 0;
    utilData.pylons.forEach((py, i) => {
      if (!pylonBad(py.x, py.z)) return;
      const nb = utilData!.spans.filter((sp) => sp[0] === i || sp[1] === i).map((sp) => utilData!.pylons[sp[0] === i ? sp[1] : sp[0]]);
      let best: [number, number] | null = null, bd = 1e9;
      for (const q of nb) { const L = Math.hypot(q.x - py.x, q.z - py.z) || 1, ux = (q.x - py.x) / L, uz = (q.z - py.z) / L; for (let d = 3; d < Math.min(72, L * 0.45); d += 3) { const x = py.x + ux * d, z = py.z + uz * d; if (!pylonBad(x, z) && hAt(x, z) > 2.0) { if (d < bd) { bd = d; best = [x, z]; } break; } } }
      // a line running alongside the road/course never clears it: step sideways (square to the line) instead, the nearer way
      if (!best) for (const q of nb.slice(0, 1)) { const L = Math.hypot(q.x - py.x, q.z - py.z) || 1, sx = -(q.z - py.z) / L, sz = (q.x - py.x) / L; for (let d = 3; d <= 54 && !best; d += 3) for (const sg of [1, -1]) { const x = py.x + sx * d * sg, z = py.z + sz * d * sg; if (!pylonBad(x, z) && hAt(x, z) > 2.0) { best = [x, z]; break; } } }
      // isolated pylon or multi-road junction: search concentric rings up to 60 m
      if (!best) outerPy: for (let d = 9; d <= 60; d += 6) for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, x = py.x + Math.cos(a) * d, z = py.z + Math.sin(a) * d; if (!pylonBad(x, z) && hAt(x, z) > 2.0) { best = [x, z]; break outerPy; } }
      if (best) { py.x = best[0]; py.z = best[1]; moved++; }
    });
    if (moved) console.log('pylons moved off roads & race courses', moved);
    // substations (44 x 34 m fenced yards): shift cleanly off any road/highway/freeway onto an adjacent dry lot, or omit if nowhere clear
    const subBad = (x: number, z: number, rot: number): boolean =>
      hAt(x, z) < 2.2 || onCourse(x, z, 24) || (FOOT_KEEP && boxOnRoadFoot(x, z, 23, 17, rot, 1));
    const cleanSubs: typeof utilData.substations = [];
    for (const s of utilData.substations) {
      if (!subBad(s.x, s.z, s.rot)) { cleanSubs.push(s); continue; }
      let placed = false;
      outerSub: for (let d = 16; d <= 120; d += 12) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, nx = s.x + Math.cos(a) * d, nz = s.z + Math.sin(a) * d;
          if (!subBad(nx, nz, s.rot) && !insideBuilding(nx, nz, 18) && !railBlocked(nx, nz)) {
            s.x = nx; s.z = nz; cleanSubs.push(s); placed = true; break outerSub;
          }
        }
      }
      if (!placed) console.log('substation omitted (on road):', s.name);
    }
    utilData.substations = cleanSubs;
  }
  if (utilData) { const ug = buildUtilities(utilData, (x, z) => meshH(x, z)).group; const mb = mergeByMaterial(ug, 600); console.log('utilities meshes', mb.before, '->', mb.after); furnitureGroup.add(ug); }   // pylons and yards: one draw per material per 600 m cell
  if (parkingData && parkingData.length) {
    const cleanLots = FOOT_KEEP
      ? parkingData.filter(([x, z, w, d, rot]) => !boxOnRoadFoot(x, z, w / 2, d / 2, rot, 0.5) && !onCourse(x, z, Math.max(w, d) / 2))
      : parkingData;
    parkingLots = buildParkingLots(cleanLots, (x, z) => meshH(x, z), FOOT_KEEP ? (x, z) => onRoadFoot(x, z, 1.5, true) || onCourse(x, z, 2) : undefined);
    furnitureGroup.add(parkingLots.group);
    for (const pc of parkingLots.cars) worldPhys.addSolidBox(pc.x, pc.z, 0.96, 2.25, pc.yaw, 'car');
  }
  if (portData) {
    const wy = waterMesh ? waterMesh.position.y : 0;
    // nothing of the port stands on a race course or road/highway (the new Ironworks runs across the old port yards): a container block, crane, tank or the flare on
    // a course or road is left out, and the pipe rack and the plant fence go if any part of them would cross it
    // where the steelworks stands (its ore terminal and plant, src/steelworksDistrict.ts) the container port's cranes, boxes, tanks and fence give way, and
    // the ships alongside are bulk carriers under the unloaders
    const steel = STEEL_ON && !!(meta.circuits[IND] && industrialRaw), pd0 = portData;
    const pd = steel ? { ...pd0, ships: pd0.ships.map((s) => ({ ...s, kind: 'bulk' as const })), cranes: pd0.cranes.filter((c) => !inSteelClear(c.x, c.z)), containers: pd0.containers.filter((b) => !inSteelClear(b[0], b[1]) && !inSteelClear(b[0] + b[2] * 12.6, b[1] + b[3] * 2.6)),
      tanks: pd0.tanks.filter((t) => !inSteelClear(t.x, t.z)), pipeRack: pd0.pipeRack.some((q) => inSteelClear(q[0], q[1])) ? [] : pd0.pipeRack, flare: pd0.flare.length >= 2 && inSteelClear(pd0.flare[0], pd0.flare[1]) ? [] : pd0.flare,
      fence: pd0.fence.some((q) => inSteelClear(q[0], q[1])) ? [] : pd0.fence } : pd0;
    const onC = (x: number, z: number, r: number): boolean => onCourse(x, z, r) || (FOOT_KEEP && onRoadFoot(x, z, r, true));
    const blockOn = (b: number[]): boolean => { const x1 = b[0] + b[2] * 12.6, z0b = b[1] - 1.3, z1 = b[1] + b[3] * 2.6; for (let x = b[0]; x <= x1; x += 6) for (let z = z0b; z <= z1; z += 6) if (onC(x, z, 2)) return true; return onC(x1, z1, 2); };
    const pipeOnCourse = (pts: number[][]): boolean => {
      for (let i = 0; i < pts.length; i++) {
        if (onC(pts[i][0], pts[i][1], 8)) return true;
        if (i + 1 < pts.length) {
          const a = pts[i], b = pts[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(1, Math.ceil(len / 4));
          for (let s = 1; s < steps; s++) { const t = s / steps; if (onC(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 8)) return true; }
        }
      }
      return false;
    };
    const portOff: PortData = { ...pd, cranes: pd.cranes.filter((c) => !onC(c.x, c.z, 18)), containers: pd.containers.filter((b) => !blockOn(b)), tanks: pd.tanks.filter((t) => !onC(t.x, t.z, t.r + 9)),
      pipeRack: pipeOnCourse(pd.pipeRack) ? [] : pd.pipeRack, flare: pd.flare.length >= 2 && onC(pd.flare[0], pd.flare[1], 12) ? [] : pd.flare,
      fence: pd.fence.some((q, i) => { const r = pd.fence[(i + 1) % pd.fence.length]; for (let t = 0; t <= 1; t += 0.1) if (onC(q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t, 1)) return true; return false; }) ? [] : pd.fence };
    const portBuilt = buildPortDistrict(portOff, { waterY: wy, keepOff: (x, z, r) => onC(x, z, r) });
    const portGrp = portBuilt.group;
    for (const sol of portBuilt.solids) worldPhys.addSolidBox(sol.x, sol.z, sol.hw, sol.hd, sol.rot, sol.kind);
    for (const t of portOff.tanks) worldPhys.addSolidCylinder(t.x, t.z, t.r + 0.5, 'pillar');
    fuseInstances(portGrp, 500);
    mergeByMaterial(portGrp, 500);                                                   // the library pieces share materials: one draw per material per cell
    furnitureGroup.add(portGrp);
  }

  // Rural Horizon open-world farmland architecture, silos, hay bales, breakable pasture fences & Festival Outpost
  const ruralBuilt = buildRuralOpenWorldDetail({
    ground: (x, z) => meshH(x, z),
    clearCheck: (x, z, r = 24) => surfaceAtXZ(x, z) === 'grass' && !insideBuilding(x, z, Math.max(8, r)) && !onCourse(x, z, Math.max(8, r)) && !paintedRoad(x, z, Math.max(4, r * 0.6)) && !(FOOT_KEEP && onRoadFoot(x, z, r, true)) && !nearRuralTown(x, z, Math.min(12, r)),
    ruralRoads: (countryNet?.roads ?? []).filter((r) => !r.town).map((r) => r.xz),
  });
  for (const sol of ruralBuilt.solids) worldPhys.addSolidBox(sol.x, sol.z, sol.hw, sol.hd, sol.rot, sol.kind);
  for (const brk of ruralBuilt.breakables) worldPhys.addBreakable(brk.x, brk.y, brk.z, brk.kind, brk.radius);
  mergeStaticScenery(ruralBuilt.group, 500);
  ruralBuilt.group.name = 'rural-detail';
  furnitureGroup.add(ruralBuilt.group);

  // Real 3D Great Lakes Coastline Geometry, Riprap Rocks, Boardwalks, Piers, Lighthouses & Drivable Lakeside Streets
  mapWorldProxyGroup.clear();
  if (shoreHw) {
    const coastalBuilt = buildCoastalWorld({
      shoreline: shoreHw,
      ground: (x, z) => meshH(x, z),
      rawGround: (x, z) => hAt(x, z),
      blocked: (x, z, r) => buildingRoadBlocked(x, z, r) || insideBuilding(x, z, r),
      roadMaterial: cityRoadMat ?? undefined,
    });
    coastalBuilt.group.name = 'coastal-world';
    furnitureGroup.add(coastalBuilt.group);
    mapWorldProxyGroup.add(coastalBuilt.mapProxy);
    if (coastalBuilt.decks.length) {
      driveSurfaces.push(...coastalBuilt.decks);
      surfGrid = null;
    }
    for (const sol of coastalBuilt.solids) worldPhys.addSolidBox(sol.x, sol.z, sol.hw, sol.hd, sol.rot, sol.kind);
    for (const brk of coastalBuilt.breakables) worldPhys.addBreakable(brk.x, brk.y, brk.z, brk.kind, brk.radius);
    console.log('coastal world', JSON.stringify(coastalBuilt.counts));
  }

  // Full Dual-Bank Ironport Riverfront (West Bank + East Bank seawalls, riverwalks, marinas, yachts, lofts & working wharves)
  {
    const rfBuilt = buildRiverfrontWorld({
      ground: (x, z) => meshH(x, z),
      rawGround: (x, z) => hAt(x, z),
      blocked: (x, z, r) => buildingRoadBlocked(x, z, r) || insideBuilding(x, z, r),
    });
    rfBuilt.group.name = 'riverfront-world';
    { const wh = rfBuilt.group.getObjectByName('riverfront-wharves'); if (wh) { fuseInstances(wh, 500); mergeByMaterial(wh, 500); } }   // the library wharf pieces
    furnitureGroup.add(rfBuilt.group);
    mapWorldProxyGroup.add(rfBuilt.mapProxy);
    for (const sol of rfBuilt.solids) worldPhys.addSolidBox(sol.x, sol.z, sol.hw, sol.hd, sol.rot, sol.kind);
    for (const brk of rfBuilt.breakables) worldPhys.addBreakable(brk.x, brk.y, brk.z, brk.kind, brk.radius);
    console.log('riverfront world', JSON.stringify(rfBuilt.counts));
  }
  // Four Zoned Rural Small Towns (Kettle Crossing, Section Corners, Maple Ridge, Cedar Creek) + Map Overview Town/Airport Labels
  {
    const rtBuilt = buildRuralTowns({
      ground: (x, z) => meshH(x, z),
      blocked: (x, z, r) => buildingRoadBlocked(x, z, r) || insideBuilding(x, z, r) || !!simLayer?.near(x, z, r + 6),
    });
    rtBuilt.group.name = 'RuralSmallTowns';
    furnitureGroup.add(rtBuilt.group);
    mapWorldProxyGroup.add(rtBuilt.mapProxy);
    for (const sol of rtBuilt.solids) worldPhys.addSolidBox(sol.x, sol.z, sol.hw, sol.hd, sol.rot, sol.kind);
    for (const brk of rtBuilt.breakables) worldPhys.addBreakable(brk.x, brk.y, brk.z, brk.kind, brk.radius);
    for (const town of RURAL_TOWNS) {
      labelGroup.add(label(town.name, town.x, meshH(town.x, town.z) + 55, town.z, '#ffd98a', 0.85));
    }
    labelGroup.add(label(`${KIPT.name} (${KIPT.code})`, KIPT_AT[0], meshH(KIPT_AT[0], KIPT_AT[1]) + 75, KIPT_AT[1], '#7ff7ff', 0.95));
    console.log('rural towns', JSON.stringify(rtBuilt.counts));
  }
  // Living Michigan Countryside Wildlife: grazing cows & horses beside pasture hay bales, shy woodland white-tail deer & soaring bird flocks
  {
    if (wildlifeWorld) scene.remove(wildlifeWorld.group);
    wildlifeWorld = buildWildlifeWorld({
      ground: (x, z) => meshH(x, z),
      clearCheck: (x, z) => vegOk(x, z, 4.0) && !insideBuilding(x, z, 8),
    });
    wildlifeWorld.group.visible = !mapMode;
    scene.add(wildlifeWorld.group);
    console.log('wildlife', JSON.stringify(wildlifeWorld.counts));
  }
  mapWorldProxyGroup.visible = mapMode && (document.getElementById('tBld') as HTMLInputElement).checked;
  rebuildMapRoads();

  // Suburbs, Industrial Zone & Cross-River City District
  const cityExpGroup = buildCityExpansion({
    ground: (x, z) => hAt(x, z) * exag,
    clearCheck: (x, z, r = 24) => hAt(x, z) > 2.2 && !insideBuilding(x, z, Math.max(12, r)) && !onCourse(x, z, r + 6) && !paintedRoad(x, z, r + 4) && !(FOOT_KEEP && onRoadFoot(x, z, r + 3, true)) && !railBlocked(x, z),
  });
  mergeStaticScenery(cityExpGroup, 500);
  furnitureGroup.add(cityExpGroup);

  // the two high-level river bridges (deck 46 m over the water, so the ships pass beneath): Halcyon Gateway in the south, Northgate at the head of the waterway
  {
    const rb = buildRiverBridges({ ground: (x, z) => meshH(x, z), roadMaterial: cityRoadMat ?? undefined });
    scene.add(rb.group);                                   // keep the two landmark bridges visible on the 60 FPS Map Overview even while furnitureGroup is hidden!
    driveSurfaces.push(...rb.decks);
    surfGrid = null;
    bridgeNear = makeCorridor(rb.path);
    if (scenicData.length) {
      // guardrails stay clear of every other road's mouth (country roads, driveways, city streets); they are solid (scenicRailHit)
      const keep = [...(countryNet?.roads ?? []).map((r) => r.xz), ...streetRuns.map((r) => r.p)];
      const inside = railRoadIndex();    // every road at the rails' level: a scenic road's rail opens where a hidden road meets it, and back
      const sr = buildScenicRoads(scenicData, (x, z) => meshH(x, z), cityRoadMat ?? undefined, keep, { inside, idPrefix: 's' }); furnitureGroup.add(sr.group); driveSurfaces.push(...sr.decks);
      scenicRailRuns = sr.railRuns;
      if (hiddenData.length) {
        const hr = buildScenicRoads(hiddenData, (x, z) => meshH(x, z), cityRoadMat ?? undefined, keep, { inside, idPrefix: 'h' }); hr.group.name = 'hidden-road-surfaces'; furnitureGroup.add(hr.group); driveSurfaces.push(...hr.decks);
        // the asphalt inside each secret tunnel drawn without sun or sky, lit by the tunnel (decks are [road, shoulder, shoulder] per road; a quad per sample)
        tunnelRenderCfg.node = USE_WEBGPU;
        hiddenData.forEach((r, k) => {
          const deck = hr.decks[k * 3]; if (!deck || !r.tunnels.length || r.surface !== 'paved') return;
          const S = [0]; for (let i = 1; i < r.xz.length; i++) S.push(S[i - 1] + Math.hypot(r.xz[i][0] - r.xz[i - 1][0], r.xz[i][1] - r.xz[i - 1][1]));
          tunnelRoadVariants(deck, r.tunnels.map((t) => ({ first: t.from * 6, count: (t.to - t.from) * 6, s0: S[t.from], s1: S[t.to] })), 8, 0.9);
        });
        scenicRailRuns.push(...hr.railRuns);
        hiddenRails = hr.rails;
        hiddenInst = new HiddenRoads({ scene, banner: (t, k, ms) => showBanner(t, k, ms), discover: (k) => fishing.journal.discover(k), known: (k) => fishing.journal.data.discovered.includes(k) }, hiddenData);
        hiddenInst.onFind = (r) => {                                                     // found mid-session: on the map, the minimap and the satnav at once
          hiddenMapQueue.push({ xz: r.xz, kind: r.surface === 'gravel' ? 'dirt' : 'country', name: r.name }); festMap?.refresh();
          racingHud.addRoad({ kind: r.surface === 'paved' ? 'paved' : 'dirt', points: r.xz.map((pt) => ({ x: pt[0], z: pt[1] })) });
          if (satnavUi && satnavRoadList) {
            satnavRoadList.push({ id: 'hid-' + r.id, cls: r.surface === 'gravel' ? 'dirt' : 'collector', pts: r.xz.map((q) => [q[0], q[1]] as [number, number]), name: r.name });
            setTimeout(() => { if (satnavUi && satnavRoadList) satnavUi.nav = new Satnav(satnavRoadList); }, 0);
          }
        };
      }
      railList = [...sr.rails, ...hiddenRails]; scenicRails = railIndex(railList);
      const pavedPts = scenicData.filter((r) => r.surface === 'paved').flatMap((r) => r.xz.map((p) => ({ x: p[0], z: p[1] })));
      const gravelPts = scenicData.filter((r) => r.surface !== 'paved').flatMap((r) => r.xz.map((p) => ({ x: p[0], z: p[1] })));
      if (pavedPts.length) scenicPavedNear = makeCorridor(pavedPts);
      if (gravelPts.length) scenicGravelNear = makeCorridor(gravelPts);
      scenicEdge = lineDistance([...scenicData, ...hiddenData].map((r) => ({ xz: r.xz, half: r.half, paved: r.surface === 'paved' })));
    }
    // the arch's road direction: the named scenic road (or any scenic road) nearest the arch, over +-2 samples
    const roadDir = (x: number, z: number, name?: string): [number, number] | null => {
      let best = 900, bx = 0, bz = 0;
      for (const r of scenicData) {
        if (name && r.name !== name && scenicData.some((q) => q.name === name)) continue;
        for (let i = 0; i < r.xz.length; i++) {
          const d = (r.xz[i][0] - x) ** 2 + (r.xz[i][1] - z) ** 2; if (d >= best) continue;
          const a = r.xz[Math.max(0, i - 2)], b = r.xz[Math.min(r.xz.length - 1, i + 2)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          best = d; bx = (b[0] - a[0]) / L; bz = (b[1] - a[1]) / L;
        }
      }
      return best < 900 ? [bx, bz] : null;
    };
    if (festivalData) { const fg = buildFestival(festivalData, (x, z) => groundH(x, z), roadDir); mergeStaticScenery(fg, 500); furnitureGroup.add(fg); }   // stand on the road surface (decks, raised beds), not the terrain under it                         // Chora Fest stages and stunt furniture
    // Chora Fest progression: Fest Points, Stage Passes, outposts and their opening sets (src/festProgress.ts), saved with the garage
    if (festivalData && !festProg) festProg = createFestProgress({
      festival: festivalData, scenic: scenicData, save: garage.save, persist: () => garage.persist(), banner: (t, k) => showBanner(t, k),
      card: (act) => addMenuCard('CHORA FEST', 'Festival progress', 'Fest Points · Stage Passes · outposts', '#ff2d9a', act),
      brief: briefEl, hideBrief, back: () => preset('overview'),
      travel: (p, q) => { freeSpawn = { p, q }; startDrive('free'); },
      cars: () => simLayer?.world.cars ?? [],
      radio: {
        host: () => gameAudio.currentStation.persona ?? onAirNow() ?? HOSTS[0], station: () => gameAudio.currentStation.name.split(' · ')[0],
        duck: (on) => { if (driving) setMusicDuck(on ? 0.35 : 1.0); }, voice: () => (document.getElementById('tHostVoice') as HTMLInputElement | null)?.checked ?? false,
      },
    });
    if (festivalData && festProg && !festMap) {
      const fd = festivalData, fp = festProg, SC = ['#7ff7ff', '#ff7ab8', '#ffd166', '#b8ff6a', '#c9a0ff', '#ff9a4d', '#6ad7ff', '#ffe07a'];
      const roads: MapRoad[] = [];
      const collect = (): MapRoad[] => { if (roads.length) { while (hiddenMapQueue.length) roads.push(hiddenMapQueue.shift()!); return roads; }
      hiddenMapQueue.length = 0;
      for (const r of hiddenInst?.found() ?? []) roads.push({ xz: r.xz, kind: r.surface === 'gravel' ? 'dirt' : 'country', name: r.name });   // only the hidden roads already found
      for (const r of countryNet?.roads ?? []) {
        if (r.kind === 'drive' || r.xz.length < 2) continue;
        const h = r.half ?? 3.6;
        roads.push({ xz: r.xz, kind: r.kind === 'dirt' ? 'dirt' : h >= 9 ? 'freeway' : h >= 6 ? 'highway' : (r as { town?: boolean }).town && h < 4.6 ? 'street' : 'country' });
      }
      for (const r of streetRuns) roads.push({ xz: r.p, kind: r.c === 'freeway' || r.c === 'ramp' ? 'freeway' : r.c === 'arterial' ? 'country' : 'street' });
      if (shoreHw) roads.push({ xz: shoreHw.xz, kind: 'highway' });
      scenicData.forEach((r, i) => roads.push({ xz: r.xz, kind: 'scenic', name: r.name, color: SC[i % SC.length] }));
      return roads; };
      const W2 = meta.width * meta.mpp / 2, H2 = meta.height * meta.mpp / 2;
      festMap = createFestMap({
        bounds: { minX: GRID.ox - W2, maxX: GRID.ox + W2, minZ: GRID.oz - H2, maxZ: GRID.oz + H2 },
        height: (x, z) => hAt(x, z), roads: collect, buildings: () => cityItems.map((it) => [it.x, it.z] as [number, number]),
        places: [...meta.places.map((p) => [p.name, p.xz[0], p.xz[1]] as [string, number, number]), ...NORTH_PLACES],
        sites: () => fd.sites.map((st) => ({ id: st.id, name: st.name, kind: st.kind, x: st.x, z: st.z, open: fp.fest.isOpen(st.id), canOpen: fp.fest.passes.free > 0 })),
        stunts: () => [
          ...fd.speedTraps.map((t) => ({ kind: 'trap' as const, name: t.name, x: t.x, z: t.z, stars: fp.fest.save.stars[t.id] ?? 0 })),
          ...fd.speedZones.map((t) => ({ kind: 'zone' as const, name: t.name, x: (t.a[0] + t.b[0]) / 2, z: (t.a[1] + t.b[1]) / 2, stars: fp.fest.save.stars[t.id] ?? 0 })),
          ...fd.driftZones.map((t) => ({ kind: 'drift' as const, name: t.name, x: (t.a[0] + t.b[0]) / 2, z: (t.a[1] + t.b[1]) / 2, stars: fp.fest.save.stars[t.id] ?? 0 })),
          ...fd.dangerSigns.map((t) => ({ kind: 'danger' as const, name: t.name, x: t.x, z: t.z, stars: fp.fest.save.stars[t.id] ?? 0 })),
        ],
        player: () => (driving ? { x: driving.ps.pos.x, z: driving.ps.pos.z, yaw: driving.ps.yaw } : null),
        fp: () => `${fp.fest.fp.toLocaleString()} Fest Points · ${fp.fest.save.open.length} of ${fd.sites.length} sites open`,
        travel: (id) => { hideBrief(); fp.travel(id); }, openSite: (id) => fp.openSite(id),
        // while driving, the map pauses the car, its sound and the weather
        onOpen: () => { play.coach.setHidden(true); if (driving) { gameAudio.setPaused(true); wx.setPaused(true); driveHud.style.display = 'none'; } },
        onClose: () => { play.coach.setHidden(false); if (driving) { gameAudio.setPaused(false); wx.setPaused(false); driveHud.style.display = 'block'; } },
        // the satnav: its route and destination on the map, and a click on open ground sets a waypoint
        route: () => satnavUi?.route?.pts ?? null,
        waypoint: () => satnavUi?.route ? satnavUi.route.dest : null,
        onWaypoint: (x, z) => { void ensureSatnav().then((ui) => ui?.setDestination(x, z, 'Waypoint')); },
        pins: () => { const h = saltMineFound(); return h ? [{ name: 'SALT MINE', x: h.x, z: h.z, color: '#9fe8ff', glyph: '⛏' }] : []; },
      });
      addMenuCard('WORLD MAP', 'Navigation map', 'Festival sites · stunts · fast travel (M)', '#9fe8c8', () => festMap?.open());
      addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !festMap?.isOpen() && !replay.active && !photo.active && !(e.target instanceof HTMLInputElement)) { keys.clear(); festMap?.open(); play.emit('map'); play.emit('map_open'); } });
    }
    heroBridgeUpdate = rb.updateLed;
    // Lumina (the grown south): the double-deck bay bridge and the city's buildings and lights
    try {
      luminaBridge = buildLuminaBridge({ ground: (x, z) => hAt(x, z) });
      roadFoot = null;                                   // include Lumina bay bridge in road footprint before buildCity runs
      scene.add(luminaBridge.group);
      driveSurfaces.push(...luminaBridge.decks); surfGrid = null;
      railList.push(...luminaBridge.rails); scenicRails = railIndex(railList);
      luminaCity = buildLuminaCity({ ground: (x, z) => meshH(x, z), water: (x, z) => hAt(x, z) < 1.0, roads: luminaRoads, bridge: luminaBridge.path });
      scene.add(luminaCity.group);                       // a skyline: seen from across the bay and from the air, like the river bridges
      for (const f of luminaCity.footprints) extraColliders.push({ kind: 'generic', slug: 'lumina', x: f.x, z: f.z, rotY: f.rotY, w: f.w, d: f.d, h: f.h });
      buildCollision();
      if (import.meta.env.DEV) Object.assign(window, { __lumina: { bridge: luminaBridge, city: luminaCity, tod: () => ({ todKey, todMode, cycleHour, sunY: sunDir.y }), go: (p: number[], q: number[]) => { freeSpawn = { p, q }; startDrive('free'); }, gh: (x: number, z: number, hint: number | null) => { const o = groundYHint; groundYHint = hint; const y = groundH(x, z); const sf = surfaceAtXZ(x, z); groundYHint = o; return [y, sf]; }, railsAt: (x: number, z: number) => scenicRails?.get((Math.floor(x / 10) + 4096) * 8192 + (Math.floor(z / 10) + 4096)) ?? [] } });
      console.log('lumina', luminaBridge.decks.length, 'decks', luminaBridge.rails.length, 'rail segs', luminaCity.footprints.length, 'buildings');
    } catch (e) { console.error('lumina failed', e); }
  }
  scheduleCullerReindex(true);
}

let cullerReindexTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleCullerReindex(immediate = false): void {
  const run = (): void => {
    cullerReindexTimer = null;
    spatialCuller.indexGroups([furnitureGroup, scapeGroup, zoneGroup, roofGroup, harborGroup]);
  };
  if (immediate) {
    if (cullerReindexTimer) { clearTimeout(cullerReindexTimer); cullerReindexTimer = null; }
    run();
    return;
  }
  if (cullerReindexTimer) clearTimeout(cullerReindexTimer);
  cullerReindexTimer = setTimeout(run, 120);
}

/** the depressed downtown freeways (trench.ts): bed, walls, medians and overpasses, once the street mask (which holds the cut) has loaded */
async function buildTrenchLayer(): Promise<void> {
  const td = await regionJson<{ lines: TrenchLine[] }>(BASE + 'trench.json');
  if (!td || !td.lines.length) return;
  for (let i = 0; i < 200 && !roadMask; i++) await new Promise((r) => setTimeout(r, 100));
  // the streets as the planning commission left them (trenchCut.ts ended the ones that only met the freeway at its wall): only those carried over get a deck
  for (let i = 0; i < 300 && !repairedCity; i++) await new Promise((r) => setTimeout(r, 100));
  const streets = repairedCity ?? await regionJson<{ c: string; p: number[][] }[]>(BASE + 'city_streets.json');
  const W: Record<string, number> = { street: 8.5, arterial: 14 };
  const t = buildTrench({
    lines: td.lines, ground: (x, z) => meshH(x, z), hole: trenchHole, roadMaterial: cityRoadMat ?? undefined,
    crossings: (streets ?? []).filter((r) => W[r.c]).map((r) => ({ half: W[r.c] / 2, p: r.p })),
  });
  furnitureGroup.add(t.group);
  driveSurfaces.push(...t.surfaces);
  for (const b of t.solids) worldPhys.addSolidBox(b.x, b.z, b.hw, b.hd, b.rot, 'wall', b.y0, b.y1);   // the barriers at the freeway's edges and median, the overpasses' piers
  surfGrid = null;
  scheduleCullerReindex();
  console.log('freeway trench:', td.lines.length, 'lines,', t.overpasses, 'overpasses,', t.piers, 'pier bents,', t.solids.length, 'solids');
  if (import.meta.env.DEV) (window as unknown as { apexTrench: unknown }).apexTrench = t.group;   // review hook on the dev server: the trench's meshes
}
let heroBridgeUpdate: ((elapsed: number, nightFactor: number) => void) | null = null;

// ---------- lap timing ----------
interface Lap { idx: number; started: boolean; t0: number; s1: boolean; s2: boolean; splits: number[]; last: number | null; best: number | null; laps: number; off: boolean }
let lap: Lap | null = null;
const fmtT = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
function lapReset(): void { lap = { idx: 0, started: false, t0: 0, s1: false, s2: false, splits: [], last: lap?.last ?? null, best: lap?.best ?? null, laps: lap?.laps ?? 0, off: false }; }
function lapStep(x: number, z: number, now: number): string {
  if (!lap) lapReset();
  const L = lap!, n = cityPath.length;
  if (!n) return '';
  let best = 1e18, bi = L.idx;
  for (let k = -25; k <= 40; k++) {
    const i = (L.idx + k + n) % n;
    const d = (cityPath[i].x - x) ** 2 + (cityPath[i].z - z) ** 2;
    if (d < best) { best = d; bi = i; }
  }
  L.off = best > 40 * 40;
  const prev = L.idx;
  L.idx = bi;
  const third = n / 3;
  if (!L.started && bi >= 3 && bi < 40) { L.started = true; L.t0 = now; L.s1 = L.s2 = false; L.splits = []; }
  if (L.started) {
    if (!L.s1 && bi >= third && bi < 2 * third) { L.s1 = true; L.splits.push(now - L.t0); }
    if (L.s1 && !L.s2 && bi >= 2 * third && bi < n - 20) { L.s2 = true; L.splits.push(now - L.t0); }
    if (L.s2 && prev > n - 30 && bi < 30) {
      const t = now - L.t0;
      L.last = t; L.laps++;
      if (L.best === null || t < L.best) L.best = t;
      L.t0 = now; L.s1 = L.s2 = false; L.splits = [];
    }
  }
  const cur = L.started ? fmtT(now - L.t0) : '--:--.--';
  const totalLaps = competition?.totalLaps ?? 3;
  const raceLap = Math.min(totalLaps, Math.max(0, L.laps - raceStartLaps) + (L.started ? 1 : 0));
  return `LAP ${raceLap}/${totalLaps} &nbsp; ${cur}` + (L.last !== null ? ` &nbsp; last ${fmtT(L.last)}` : '') + (L.best !== null ? ` &nbsp; best ${fmtT(L.best)}` : '') + (L.splits.length ? ` &nbsp; S${L.splits.length} ${fmtT(L.splits[L.splits.length - 1])}` : '') + (L.off ? ' &nbsp; <span style="color:#ffb36a">off the street</span>' : '');
}

// ---------- driving ----------
const keys = new FrameKeys();                                                        // timestamped and latched per frame: a tap inside a stutter is not lost (frameKeys.ts)
/** chase rigs [distance behind, height]: 0 near (raised from 1.6 m so the road ahead shows over the roof), 1 far */
const CHASE_VIEWS: [number, number][] = [[6.0, 2.0], [8.8, 2.9]];
interface DriveState { lock: number; goShow: number; wasLocked: boolean; readyHold: number; readyStartedAt: number; gridCompiled: boolean; camDist: number; camH: number; camView: number; circuitId: string; pos: THREE.Vector3; yaw: number; sp: number; lat: number; steer: number; car: THREE.Group; startPos: THREE.Vector3; startYaw: number; camPos: THREE.Vector3; hit: number; ps: CarState }
let driving: DriveState | null = null;
if (import.meta.env.DEV) (window as unknown as { apexDrive: unknown }).apexDrive = (): DriveState | null => driving;   // review hook on the dev server: the drive in progress
// racing line and assists (Settings > Driving)
const assist = { ai: 'medium' as AiLevel, line: true, brake: true, steer: true, model: 'classic' as DriveModel, abs: true, tcs: true, stm: true, steering: 'assisted' as 'assisted' | 'simulation', steerSens: 1.0, deadzone: 0.08 };
let driveAssistsKey = '', driveAssistsMemo: DynAssists = NO_ASSISTS;
/** the player's driving model and the help it gets: the preset, then the ABS / TCS / STM / steering toggles on top */
function playerDrive(): { model: DriveModel; assists: DynAssists } {
  const model = PHYSICS_URL ?? assist.model;
  const key = `${model}|${assist.abs}|${assist.tcs}|${assist.stm}|${assist.steering}|${ASSISTS_OFF_URL}`;
  if (key !== driveAssistsKey && model !== 'classic') {
    driveAssistsKey = key;
    const p: DynAssists = { ...DRIVE_PRESETS[model], abs: assist.abs, tcs: assist.tcs, stm: model === 'simulation' && assist.stm };
    if (assist.steering === 'simulation') { p.steerLimit = false; p.counterSteer = 0; }
    driveAssistsMemo = ASSISTS_OFF_URL ? NO_ASSISTS : p;
  }
  return { model, assists: driveAssistsMemo };
}
(window as unknown as { apexPhysics: unknown }).apexPhysics = playerDrive;
try { const a = JSON.parse(localStorage.getItem('apex.assist') ?? 'null'); if (a) Object.assign(assist, a); } catch { /* storage blocked */ }
assist.steerSens = Math.max(0.5, Math.min(1.5, Number.isFinite(assist.steerSens) ? assist.steerSens : 1.0));
assist.deadzone = Math.max(0.04, Math.min(0.20, Number.isFinite(assist.deadzone) ? assist.deadzone : 0.08));
let racingLine: RacingLine | null = null, chevrons: ChevronLine | null = null, lineMesh: THREE.Mesh | null = null, assistBrakeShown = 0;
/** height-aware ground lookup on a circuit (so cars & racing line underneath an overpass/bridge stay on the circuit deck, never snapping up to the bridge above) */
function circuitTrackY(id: string, x: number, z: number): number | null {
  const ys = id === IND ? industrialYs : id === HARB ? harborYs : id === CIV ? civicYs : null;
  const xz = (meta?.circuits?.[id] as { xz?: number[][] } | undefined)?.xz;
  if (!ys || !xz || xz.length !== ys.length || !xz.length) return null;
  let best = 1e18, bi = 0;
  for (let i = 0; i < xz.length; i++) {
    const d = (xz[i][0] - x) ** 2 + (xz[i][1] - z) ** 2;
    if (d < best) { best = d; bi = i; }
  }
  return best < 45 * 45 ? ys[bi] + 0.42 : null;
}
function circuitGroundH(id: string, x: number, z: number): number {
  const ty = circuitTrackY(id, x, z);
  return ty !== null ? groundAtHint(x, z, ty) : groundH(x, z);
}
/** Single source-of-truth built track centreline, road half-width, barrier face, and closed flag for EVERY circuit.
 *  Ensures the Racing Line Guide, Steering/Braking Assist, AI Opponents, and Physical Barriers all follow the EXACT same built road! */
function circuitCoursePath(id: string): { pts: { x: number; y: number; z: number }[]; halfWidth: number; barrierFace: number; closed: boolean } {
  const closed = CLOSED_CIRCUITS.has(id);
  if (id === 'ironport_grand_circuit' && cityPath.length >= 8) {
    return { pts: cityPath, halfWidth: 5.5, barrierFace: BARRIER_FACE, closed: true };
  }
  if (id === 'great_lakes_cliff_raceway' && cliffDesign && cliffDesign.pts.length >= 8) {
    // Engineered smoothed track line (NOT raw survey points, which deviate up to 14 m past the barriers!)
    return {
      pts: cliffDesign.pts.map((p) => ({ x: p.x, y: p.y * exag, z: p.z })),
      halfWidth: TRACK_HALF,
      barrierFace: 8.05,
      closed: true,
    };
  }
  if (id === IND && industrialPath.length >= 8) {
    return {
      pts: industrialPath.map((p, i) => ({ x: p.x, y: industrialYs?.[i] ?? hAt(p.x, p.z), z: p.z })),
      halfWidth: 6.2,
      barrierFace: BARRIER_FACE,
      closed: true,
    };
  }
  if (id === HARB && harborPath.length >= 8) {
    return {
      pts: harborPath.map((p, i) => ({ x: p.x, y: harborYs?.[i] ?? hAt(p.x, p.z), z: p.z })),
      halfWidth: 6.2,
      barrierFace: BARRIER_FACE,
      closed: true,
    };
  }
  if (id === CIV && civicPath.length >= 8) {
    return {
      pts: civicPath.map((p, i) => ({ x: p.x, y: civicYs?.[i] ?? hAt(p.x, p.z), z: p.z })),
      halfWidth: 6.2,
      barrierFace: BARRIER_FACE,
      closed: true,
    };
  }
  const c = meta.circuits[id];
  const pts = c ? densify(c, 6, closed) : [];
  const mountain = id === 'superior_range_circuit' || id === 'escarpment_circuit';
  const rally = id === 'pinewood_rally_stage';
  const halfWidth = mountain ? 4.0 : rally ? 4.0 : 5.4;
  const barrierFace = mountain ? 4.4 : rally ? 4.8 : BARRIER_FACE;
  return { pts, halfWidth, barrierFace, closed };
}
function buildRacingLine(id: string): void {
  if (lineMesh) { scene.remove(lineMesh); lineMesh.geometry.dispose(); lineMesh = null; }
  racingLine = null;
  if (id === 'free') return;
  const course = circuitCoursePath(id);
  if (course.pts.length < 8) return;
  const cg = SOV_SPEC.corneringGrip * 1.18 * 9.81;
  racingLine = new RacingLine(course.pts, course.closed, { aLat: cg * 0.66, aBrake: 1.1 * SOV_SPEC.corneringGrip * 9.81 * 0.6, vmax: 80, halfWidth: course.halfWidth });
  chevrons = new ChevronLine(racingLine, (x, z) => circuitGroundH(id, x, z) + 0.07);
  lineMesh = chevrons.mesh;
  lineMesh.visible = assist.line;
  scene.add(lineMesh);
}
function saveAssist(): void { try { localStorage.setItem('apex.assist', JSON.stringify(assist)); } catch { /* storage blocked */ } if (lineMesh) lineMesh.visible = assist.line; }
const driveHud = document.createElement('div');
driveHud.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);padding:10px 22px;background:rgba(26,0,38,.72);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,.14);border-radius:20px;font:700 15px JetBrains Mono,monospace;color:#fff;display:none;text-align:center;pointer-events:none';
document.body.appendChild(driveHud);
const racingHud = new RacingHud(driveHud);
const flightHud = new FlightHud(driveHud);                                         // flying / skydiving: instruments and controls where the speedometer sits
let flightPadLabels = false;                                                        // label the flight controls for the controller once it is used, the keyboard once a key is

// ---------- photo mode: freeze the car, take the camera, open the doors, shoot (src/photo.ts) ----------
let bokeh: BokehPass | null = null;
const photo = new PhotoMode({
  rig: { renderer, camera, composer, render: () => { if (composer && fxOn) composer.render(); else renderer.render(scene, camera); } },
  scene, controls,
  subject: () => driving?.car ?? null,
  panels: () => (driving?.car.userData.panels as import('./car').CarRig['panels'] | undefined),
  grade: () => gradePass,
  title: () => { const a = garage.active; return a ? `${garage.def(a.uid)!.make} ${a.nickname ?? garage.def(a.uid)!.name}` : 'Kestrel Sovereign GT-R'; },
  rows: () => [
    { label: 'Time of day', options: [['golden', 'Golden hour'], ['clear', 'Clear day'], ['sunset', 'Sunset'], ['dusk', 'Dusk'], ['night', 'Night'], ['sunrise', 'Sunrise']], get: () => todKey, set: (v) => setTimeOfDay(v) },
    { label: 'Weather', options: [['clear', 'Clear'], ['partly', 'Partly cloudy'], ['overcast', 'Overcast'], ['fog', 'Fog'], ['rain', 'Rain'], ['storm', 'Storm']], get: () => wx.name, set: (v) => wx.setWeather(v, false, true) },
  ],
  dof: {
    set: (on, aperture, focus) => {
      if (!composer) return;
      if (on && !bokeh) { bokeh = new BokehPass(scene, camera, { focus, aperture: 0.0001, maxblur: 0.012 }); composer.insertPass(bokeh, 2); }
      if (bokeh) { bokeh.enabled = on; if (on) { const u = bokeh.uniforms as Record<string, { value: number }>; u.focus.value = focus; u.aperture.value = aperture * 0.00012; } }
    },
  },
  onEnter: () => { replay.active || (driveHud.style.display = 'none'); },
  onExit: () => { if (driving) { controls.enabled = false; driveHud.style.display = 'block'; } },
});
const photoBtn = document.createElement('button');
photoBtn.id = 'photoBtn';
photoBtn.innerHTML = 'PHOTO<span class="plajah-kbm-only"> (K)</span>';
photoBtn.style.cssText = 'height:38px;padding:0 15px;background:rgba(26,0,38,.72);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:999px;backdrop-filter:blur(12px);font:600 11px Outfit,sans-serif;letter-spacing:.16em;cursor:pointer;display:none';
photoBtn.onclick = () => { if (driving && !replay.active) photo.enter(); };
topActionBar.insertBefore(photoBtn, fsBtn);

// ---------- the Sovereign's vehicle spec and the ground it drives on ----------
// The car is the active car in the garage: its parts and tune decide the physics spec (power, mass, grip, springs, brakes, downforce).
let SOV_SPEC = activeSpec();
function applyActiveCar(): void {
  const preview = new URLSearchParams(location.search).get('car');
  SOV_SPEC = preview && hasScanCar(preview) && CAR_BY_ID[preview] ? stockSpec(CAR_BY_ID[preview]) : activeSpec();
}
let replayAudioState: CarState | undefined;
// The packed replay channel has room for tyre slip and transient sounds.
const POP = 32, UNPAVED = 64, SLIP_SHIFT = 7;
let lastReplayHit = 0;
function updateReplayAudio(dt: number) {
  const s = replay.currentSample;
  if (!s || !driving) return;
  if (!replayAudioState) {
    replayAudioState = { ...driving.ps, wheelSlip: [0, 0, 0, 0], shiftTimer: 0, suspensionImpact: 0, backfireEvent: false };
  }
  const state = replayAudioState;
  state.rpm = s.rpm || SOV_SPEC.engine.idleRpm;
  state.shiftTimer = state.gear !== s.gear ? 0.085 : Math.max(0,state.shiftTimer-dt);
  state.gear = s.gear;
  state.wheelSlip.fill(((s.flags >> SLIP_SHIFT) & 255)/255);
  state.surface = s.flags & UNPAVED ? 'gravel' : 'asphalt';
  state.backfireEvent = !!(s.flags & POP);
  if (s.hit > 0 && lastReplayHit <= 0) gameAudio.playCollision(s.hit < 0.25 ? 'scrape' : 'car', s.hit);
  lastReplayHit = s.hit;
  state.lateralSpeed = s.latSpeed;
  state.steerAngle = s.steerAngle;
  state.speedMps = Math.abs(s.speed);
  state.forwardSpeed = s.speed;
  state.isBraking = s.brake > 0.1;
  state.isDrifting = !!(s.flags & REPLAY_FLAG_DRIFT);
  state.isAirborne = !!(s.flags & REPLAY_FLAG_AIRBORNE);
  const gas = s.throttle ?? 0;
  state.turboBoost = gas * Math.min(1, state.rpm / SOV_SPEC.engine.redlineRpm);
  // the rivals' engines too: the nearest replayed opponent (the replay has just placed their meshes), velocity from their last position
  let near: import('./audio').NearbyVehicleAudioSample | null = null;
  if (competition && aiMeshes.length && dt > 0) {
    const me = driving.car.position, mvx = Math.sin(s.yaw) * s.speed, mvz = Math.cos(s.yaw) * s.speed;
    let best = 160, ai = 0;
    for (const r of competition.racers) {
      if (r.isPlayer) continue;
      const m = aiMeshes[ai++]; if (!m) continue;
      const prev = m.userData.replayPrevPos as THREE.Vector3 | undefined;
      const vx = prev ? (m.position.x - prev.x) / dt : 0, vz = prev ? (m.position.z - prev.z) / dt : 0;
      if (prev) prev.copy(m.position); else m.userData.replayPrevPos = m.position.clone();
      const dx = m.position.x - me.x, dz = m.position.z - me.z, d = Math.hypot(dx, dz);
      if (d < best && d > 0.5 && Math.hypot(vx, vz) < 120) {
        best = d;
        const sp = Math.hypot(vx, vz), ratio = Math.min(1, sp / Math.max(1, r.spec.topSpeedMps));
        near = { distanceM: d, approachMps: -((vx - mvx) * dx + (vz - mvz) * dz) / d, rpm: r.spec.engine.idleRpm + (r.spec.engine.redlineRpm - r.spec.engine.idleRpm) * (0.35 + 0.6 * ((ratio * 5) % 1)),
          pitchBaseHz: r.spec.engine.pitchBaseHz, isEv: r.spec.engine.aspiration === 'Electric' };
      }
    }
  }
  gameAudio.updateNearbyVehicles(near, null, dt);
  gameAudio.update(state, SOV_SPEC, gas);
}
const gameAudio = new GameAudio();      // engine, supercharger, tyres, brakes, backfire and suspension thumps driven by the physics state
gameAudio.setMusic(false);              // the region game plays its own tracks
let engVol = 0.62;
let sfxVol = 0.7;
try { const v = parseFloat(localStorage.getItem('apex.engVol') ?? ''); if (!Number.isNaN(v)) engVol = Math.min(1.5, Math.max(0, v)); } catch { /* storage blocked */ }
try { const v = parseFloat(localStorage.getItem('apex.sfxVol') ?? ''); if (!Number.isNaN(v)) sfxVol = Math.min(1.5, Math.max(0, v)); } catch { /* storage blocked */ }
gameAudio.setEngineLevel(engVol);
gameAudio.setSfxLevel(sfxVol);
// the racing surface is a ribbon above the terrain mesh (edge-conforming in addRibbonUV); 12 cm keeps side-slopes and distant Z-buffer precision from peeling back the underlying texture
const RIBBON_LIFT = 0.12;
// every drivable surface mesh (the racing-surface ribbon, the kerbs) goes into a 2D triangle grid, so the car's wheels sit on exactly what is drawn,
// including the steps, crowns and kerbs that stand above the terrain mesh. groundH = the highest of the terrain mesh and those surfaces.
const driveSurfaces: THREE.Mesh[] = [];
interface SurfGrid { cell: number; map: Map<string, number[]>; tris: Float32Array }
let surfGrid: SurfGrid | null = null;
function buildSurfGrid(): SurfGrid {
  const cell = 5, map = new Map<string, number[]>(), flat: number[] = [];
  for (const m of driveSurfaces) {
    m.updateMatrixWorld(true);
    const pos = m.geometry.attributes.position, idx = m.geometry.index;   // a non-indexed mesh (the verges) is its triangles in order
    const v = new THREE.Vector3();
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).clone());
    const n = idx ? idx.count : pos.count;
    for (let t = 0; t + 2 < n; t += 3) {
      const a = pts[idx ? idx.getX(t) : t], b = pts[idx ? idx.getX(t + 1) : t + 1], c = pts[idx ? idx.getX(t + 2) : t + 2];
      const id = flat.length / 9;
      flat.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      const x0 = Math.floor(Math.min(a.x, b.x, c.x) / cell), x1 = Math.floor(Math.max(a.x, b.x, c.x) / cell);
      const z0 = Math.floor(Math.min(a.z, b.z, c.z) / cell), z1 = Math.floor(Math.max(a.z, b.z, c.z) / cell);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) { const k = gx + ',' + gz; const l = map.get(k); if (l) l.push(id); else map.set(k, [id]); }
    }
  }
  return { cell, map, tris: new Float32Array(flat) };
}
function surfaceTop(x: number, z: number, maxY = Infinity): number {
  if (!driveSurfaces.length) return -1e9;
  surfGrid ??= buildSurfGrid();
  const l = surfGrid.map.get(Math.floor(x / surfGrid.cell) + ',' + Math.floor(z / surfGrid.cell));
  if (!l) return -1e9;
  const T = surfGrid.tris;
  let top = -1e9;
  for (const id of l) {
    const o = id * 9;
    const ax = T[o], az = T[o + 2], bx = T[o + 3], bz = T[o + 5], cx = T[o + 6], cz = T[o + 8];
    const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(den) < 1e-9) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den, l3 = 1 - l1 - l2;
    if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
    const y = l1 * T[o + 1] + l2 * T[o + 4] + l3 * T[o + 7];
    if (y > top && y <= maxY) top = y;
  }
  return top;
}
/** inside the depressed freeway's cut (the street mask's alpha) */
function trenchHole(x: number, z: number): boolean {
  if (!roadMask) return false;
  const u = (x - maskVec.x) / maskVec.z, v = (z - maskVec.y) / maskVec.w;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
  return roadMask.data[((Math.floor(v * roadMask.h) * roadMask.w) + Math.floor(u * roadMask.w)) * 4 + 3] < 128;
}
/** the height of whatever the car is on, for multi-level places (an overpass over the freeway): the highest surface no more than a step above this */
let groundYHint: number | null = null;
function groundH(x: number, z: number): number {
  if (saltMineRt?.underground && saltMineRt.covers(x, z)) return saltMineRt.ground(x, z);   // 366 m down in the salt mine: its own floor (only under its footprint)
  if (trenchHole(x, z)) {
    // in the cut there is no ground at street level: the freeway bed below and the overpasses above; take the one the car is on (or, with no hint, the bed)
    if (groundYHint !== null) { const t = surfaceTop(x, z, groundYHint + 2.2); if (t > -1e8) return t; }
    return lowestSurface(x, z, meshH(x, z) - 7.5);
  }
  // with the car's own height known, the surface it is on is the highest one no more than a kerb-and-a-bit above it (an overpass deck the car is
  // on, or the road under it when it drives beneath): the highest surface anywhere lifted a car under a bridge up onto the deck
  const top = groundYHint !== null ? surfaceTop(x, z, groundYHint + 1.2) : surfaceTop(x, z);
  if (cliffTunnelNear && cliffTunnelNear(x, z, 15)) {
    if (top > -1e8) return top;
    const sy = cliffIx ? cliffSurface(cliffIx, x, z, 14) : NaN;                         // a wheel past the road edge inside the tunnel stands on the road's own plane, never on the mountain above
    if (!Number.isNaN(sy)) return sy * exag;
  }       // in the tunnel the road is the ground; the terrain is the mountain over it
  // on the cliff raceway's tarmac the road is the ground too: where a dune bank laps over the road edge (the sand at the start is meant to be there) the car
  // drives on the road under it instead of climbing the sand and sticking there
  if (cliffIx && cliffNear && cliffNear(x, z, 6.2)) {
    const sy = cliffSurface(cliffIx, x, z, 6.2);
    if (!Number.isNaN(sy)) return Math.max(sy * exag, top > -1e8 && top < sy * exag + 1.5 ? top : -1e9);
  }
  return Math.max(meshH(x, z), top);
}
/** the lowest drivable surface at x,z (the freeway bed under an overpass), or `fallback` */
function lowestSurface(x: number, z: number, fallback: number): number {
  let y = surfaceTop(x, z), best = y;
  for (let k = 0; k < 4 && y > -1e8; k++) { y = surfaceTop(x, z, y - 0.5); if (y > -1e8) best = y; }
  return best > -1e8 ? best : fallback;
}
let surfIdx = 0;
/** a fast "is this point within r metres of the line" test: the line's points in a hash of 24 m cells */
function makeCorridor(pts: { x: number; z: number }[]): (x: number, z: number, r: number) => boolean {
  const C = 24, h = new Map<number, number[]>();
  for (const p of pts) { const k = Math.floor(p.x / C) * 8192 + Math.floor(p.z / C); let a = h.get(k); if (!a) { a = []; h.set(k, a); } a.push(p.x, p.z); }
  return (x, z, r) => {
    const cx = Math.floor(x / C), cz = Math.floor(z / C), r2 = r * r;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = h.get((cx + i) * 8192 + cz + j); if (!a) continue;
      for (let k = 0; k < a.length; k += 2) { const dx = a[k] - x, dz = a[k + 1] - z; if (dx * dx + dz * dz < r2) return true; }
    }
    return false;
  };
}
/** on a race course or inside its barriers: every circuit's line (densified to 2 m) with its own clearance (half width + barriers + a margin). Built on first use, after
 *  the circuits are loaded; site plans, yards, hedges and utilities ask it before they stand anything on the ground */
const COURSE_R: Record<string, number> = { ironport_grand_circuit: 8.0, ironworks_industrial_circuit: 8.0, harbor_district_circuit: 8.0, civic_riverfront_circuit: 8.0, great_lakes_cliff_raceway: 8.5, pinewood_rally_stage: 6.5 };
let courseTests: { id: string; near: (x: number, z: number, r: number) => boolean; r: number }[] | null = null;
const TARMAC_CIRCUITS = ['ironport_grand_circuit', 'ironworks_industrial_circuit', 'harbor_district_circuit', 'civic_riverfront_circuit', 'great_lakes_cliff_raceway'];
function onCourse(x: number, z: number, extra = 0, only?: string[]): boolean {
  if (!courseTests) {
    if (!meta?.circuits) return false;
    courseTests = Object.entries(meta.circuits).map(([id, c]) => {
      const xz = (c as { xz: number[][] }).xz, pts: { x: number; z: number }[] = [];
      for (let i = 0; i < xz.length - 1; i++) { const a = xz[i], b = xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 2)); for (let j = 0; j < k; j++) pts.push({ x: a[0] + (b[0] - a[0]) * j / k, z: a[1] + (b[1] - a[1]) * j / k }); }
      return { id, near: makeCorridor(pts), r: COURSE_R[id] ?? 6.5 };
    });
  }
  if (!only && venues?.near(x, z, extra)) return true;                               // a venue's whole site (stands, infield, paddock, dune field), not just its line
  if (!only && pitNear(x, z, extra)) return true;                                     // a circuit's pit lane and garages
  if (!only && air?.footprint(x, z, extra)) return true;                               // the airfield
  return courseTests.some((t) => (!only || only.includes(t.id)) && t.near(x, z, t.r + extra));
}
/** the yard and site-plan items that would stand on a course, left out; long fence runs are cut where they cross one */
function keepYardsOffCourse(d: YardData): YardData {
  const seg = (list?: number[][]): number[][] | undefined => {
    if (!list) return list;
    const out: number[][] = [];
    for (const [x0, z0, x1, z1, ...rest] of list) {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 3));
      let run: number[] | null = null;
      for (let k = 0; k < n; k++) {
        const a = k / n, b = (k + 1) / n, ax = x0 + (x1 - x0) * a, az = z0 + (z1 - z0) * a, bx = x0 + (x1 - x0) * b, bz = z0 + (z1 - z0) * b;
        const bad = onCourse(ax, az, 0.5) || onCourse(bx, bz, 0.5) || onCourse((ax + bx) / 2, (az + bz) / 2, 0.5) || airfieldBlocked(ax, az, 0, 0) || airfieldBlocked(bx, bz, 0, 0);
        if (bad) { if (run) { out.push(run); run = null; } continue; }
        if (run) { run[2] = bx; run[3] = bz; } else run = [ax, az, bx, bz, ...rest];
      }
      if (run) out.push(run);
    }
    return out;
  };
  const pt = (list: number[][] | undefined, r: (it: number[]) => number): number[][] | undefined => list?.filter((it) => !onCourse(it[0], it[1], r(it)) && !airfieldBlocked(it[0], it[1], r(it), 0));   // nor on an airfield (the farm by Halcyon's runway)
  return {
    ...d,
    garages: pt(d.garages, () => 5) ?? [], fences: seg(d.fences) ?? [], walks: seg(d.walks), sideFences: seg(d.sideFences), pickets: seg(d.pickets), chain: seg(d.chain),
    shrubs: pt(d.shrubs, (it) => it[2] ?? 1), mailboxes: pt(d.mailboxes, () => 0.5), docks: pt(d.docks, () => 2), trailers: pt(d.trailers, () => 9), dumpsters: pt(d.dumpsters, () => 1.5),
    aprons: pt(d.aprons, (it) => Math.max(it[2], it[3]) / 2),
  };
}
let cliffPathPts: { x: number; z: number }[] = [];
let cliffDesign: TrackDesign | null = null; let cliffIx: TrackIndex | null = null;
let cliffNear: ((x: number, z: number, r: number) => boolean) | null = null;         // the cliff raceway's tarmac
let cliffTunnelNear: ((x: number, z: number, r: number) => boolean) | null = null;   // inside its tunnel, where the mountain overhead must not hold the car up
let mapEditor: ReturnType<typeof createMapEditor> | null = null;
let userMap: UserMap | null = null;                                                    // roads and zones drawn in the map editor (F2)
let festivalData: FestivalData | null = null;                                         // Chora Fest sites and PR stunts (region/festival.json)
/** Halcyon International's runway as laid out (sim/airport.ts layoutAirport), for the minimap */
let airportRunway: number[][] | null = null;
/** minimap runways: the map editor's runway when one is drawn, else Halcyon's own set (sim/halcyon.ts) */
function runwayLayers(): MapRoadLayer[] {
  if (airportRunway) return [{ kind: 'runway', points: airportRunway.map((pt) => ({ x: pt[0], z: pt[1] })) }];
  return KIPT_RUNWAYS.map((r): MapRoadLayer => ({ kind: 'runway', points: [{ x: r.a[0], z: r.a[1] }, { x: r.b[0], z: r.b[1] }] }));
}
/** the freeway's spans on its own structures (the Halcyon Gateway, the downtown trench), as straight links between the drawn pieces */
let freewayLinks: number[][][] = [];
let netDest: NetDestination[] = [], repairedCity: { c: string; p: number[][] }[] | null = null, festivalAccessIn = false;   // the planning commission's pass (civil/networkRepair.ts)
let finalRoads: NetRoad[] | null = null;                                               // the network as built, after grading: the minimap and window.apexNetAudit read it
let hiddenData: HiddenRoad[] = [];                                                    // the hidden back roads and secret tunnels (src/secrets): off the map until found
let hiddenInst: HiddenRoads | null = null;
const hiddenMapQueue: MapRoad[] = [];                                                 // found since the festival map collected its roads
let luminaRoads: ScenicRoad[] = [];                                                    // Lumina's streets (also in scenicData)
let luminaBridge: LuminaBridge | null = null;
let luminaCity: LuminaCity | null = null;
/** building footprints outside cityItems (Lumina): solid like the city's */
const extraColliders: CityItem[] = [];
let scenicJson: { roads: ScenicRoad[] } | null = null;                             // scenic_roads.json, fetched before the railway is planned
let scenicData: ScenicRoad[] = [];                                                    // the festival's designed roads (Kettle Pass, ...)
let shoreHw: Shoreline | null = null;                                                  // the shoreline highway and its open gallery
let countryScenesBarriersAdded = false;
let countryNet: RoadNetwork | null = null;                                             // country roads traced from the map texture
let bridgeNear: ((x: number, z: number, r: number) => boolean) | null = null;         // the river bridges' roadway
let countryScenes: CountryScenes | null = null;                                        // Millbrook Creek, its covered bridge, Millbrook Road and Hollow Lane
let rallyNear: ((x: number, z: number, r: number) => boolean) | null = null;         // the rally stage's gravel road
let scenicPavedNear: ((x: number, z: number, r: number) => boolean) | null = null;   // paved scenic highways (Escarpment Circuit, Superior Range)
let scenicGravelNear: ((x: number, z: number, r: number) => boolean) | null = null;  // gravel scenic passes
/** the scenic and hidden roads by distance from their centre lines: the pavement within the half width, the gravel shoulders past it (scenicRoads.ts SHOULDER 1.6) */
let scenicEdge: ((x: number, z: number) => { d: number; half: number; paved: boolean } | null) | null = null;
let hiddenRails: RailSeg[] = [];
/** every guardrail the car collides with (scenicRailHit): the scenic and hidden roads', then the verges' */
let railList: RailSeg[] = [];
/** the guardrails' runs as laid (scenic and hidden roads, the verges), by road, for the rail audit */
let scenicRailRuns: { road: string; pts: RailPoint[] }[] = [], vergeRailRuns: { road: string; pts: RailPoint[] }[] = [], curveRailRuns: { road: string; pts: RailPoint[] }[] = [];
/** every road and race circuit carriageway at its own 3D level, for "a guardrail / delineator / retaining wall stops at another road or circuit" */
function railRoadIndex(forAudit = false): InsideRoad {
  if (!forAudit && import.meta.env.DEV && new URLSearchParams(location.search).get('railclip') === '0') return () => null;   // review: the rails unclipped, for the audit's baseline
  // Include ALL race circuits at their actual 3D elevations (industrialYs / harborYs / civicYs / cliffDesign / cityPath) so no crossing highway guardrail ever cuts across a course!
  const circuitLines: RoadLine[] = [];
  if (meta?.circuits) {
    for (const [id, c] of Object.entries(meta.circuits) as [string, { xz?: number[][]; y?: number[] }][]) {
      if (!c?.xz || c.xz.length < 2) continue;
      if (id === 'ironport_grand_circuit' && cityPath.length >= 2) {
        const pts = [...cityPath.map((p) => [p.x, p.z]), [cityPath[0].x, cityPath[0].z]];
        const ys = [...cityPath.map((p) => p.y * exag), cityPath[0].y * exag];
        circuitLines.push({ id: 'circuit:' + id, pts, ys, half: 7.4 });
        continue;
      }
      if (id === 'great_lakes_cliff_raceway' && cliffDesign?.pts.length) {
        const pts = [...cliffDesign.pts.map((p) => [p.x, p.z]), [cliffDesign.pts[0].x, cliffDesign.pts[0].z]];
        const ys = [...cliffDesign.pts.map((p) => p.y * exag), cliffDesign.pts[0].y * exag];
        circuitLines.push({ id: 'circuit:' + id, pts, ys, half: 8.2 });
        continue;
      }
      const rawYs = id === IND ? industrialYs : id === HARB ? harborYs : id === CIV ? civicYs : undefined;
      const closed = CLOSED_CIRCUITS.has(id);
      const pts = closed ? [...c.xz, c.xz[0]] : c.xz;
      const ys = rawYs && rawYs.length === c.xz.length
        ? (closed ? [...rawYs.map((v) => v + 0.42), rawYs[0] + 0.42] : rawYs.map((v) => v + 0.42))
        : undefined;
      circuitLines.push({ id: 'circuit:' + id, pts, ys, half: id === 'pinewood_rally_stage' ? 5.5 : 7.4 });
    }
  }
  // once the network is final, its own ids (the verges and the edge audit name roads by them, so a rail's own road is known for what it is)
  if (finalRoads) return roadLineIndex([
    ...finalRoads.map((r) => ({ id: r.id, pts: r.pts, ys: r.ys && r.ys.length === r.pts.length ? r.ys : undefined, half: r.half ?? ROAD_HALF[r.cls] ?? 3.6 })),
    ...circuitLines,
  ], (x, z) => meshH(x, z));
  const CW: Record<string, number> = { street: 4.25, arterial: 7, freeway: 6.25, ramp: 2.75 };
  const lines: RoadLine[] = [
    ...scenicData.map((r, i) => ({ id: 's' + i, pts: r.xz, ys: r.y, half: r.half })),
    ...hiddenData.map((r, i) => ({ id: 'h' + i, pts: r.xz, ys: r.y, half: r.half })),
    ...(countryNet?.roads ?? []).map((r, i) => ({ id: 'k' + i, pts: r.xz, half: r.half ?? (r.kind === 'paved' ? 3.6 : r.kind === 'drive' ? 2 : 2.6) })),
    ...streetRuns.map((r, i) => ({ id: 'c' + i, pts: r.p, half: CW[r.c] ?? 4.25 })),
    ...circuitLines,
  ];
  return roadLineIndex(lines, (x, z) => meshH(x, z));
}
/** the rail audit (civil/guardrail.ts): rail segments standing inside another road's carriageway, run ends with no terminal */
function railAudit(examples = 30): Record<string, unknown> {
  const inside = railRoadIndex(true);
  const sets: Record<string, { road: string; pts: RailPoint[] }[]> = { scenic: scenicRailRuns.filter((r) => r.road[0] === 's'), hidden: scenicRailRuns.filter((r) => r.road[0] === 'h'), country: (countryScenes?.railRuns ?? []).map((r) => ({ road: r.road, pts: r.pts })), verge: vergeRailRuns, curve: curveRailRuns };
  const out: Record<string, unknown> = {};
  let inRoad = 0, bareEnds = 0, runs = 0, segments = 0;
  for (const [k, v] of Object.entries(sets)) { const r = auditRails(v, inside, { examples }); out[k] = r; inRoad += r.inRoad; bareEnds += r.bareEnds; runs += r.runs; segments += r.segments; }
  return { runs, segments, inRoad, bareEnds, ...out };
}
/** a line set's nearest centre line to x,z within 12 m (10 m cells): its distance, half width and surface */
function lineDistance(lines: { xz: number[][]; half: number; paved: boolean }[]): (x: number, z: number) => { d: number; half: number; paved: boolean } | null {
  const C = 10, h = new Map<number, number[]>();
  lines.forEach((l, li) => { for (let i = 0; i + 1 < l.xz.length; i++) { const [ax, az] = l.xz[i], [bx, bz] = l.xz[i + 1]; for (let cx = Math.floor((Math.min(ax, bx) - 12) / C); cx <= Math.floor((Math.max(ax, bx) + 12) / C); cx++) for (let cz = Math.floor((Math.min(az, bz) - 12) / C); cz <= Math.floor((Math.max(az, bz) + 12) / C); cz++) { const k = cx * 65536 + cz; let a = h.get(k); if (!a) { a = []; h.set(k, a); } a.push(li, i); } } });
  return (x, z) => {
    const a = h.get(Math.floor(x / C) * 65536 + Math.floor(z / C)); if (!a) return null;
    let best = 12, bl = -1;
    for (let k = 0; k < a.length; k += 2) {
      const l = lines[a[k]], [ax, az] = l.xz[a[k + 1]], [bx, bz] = l.xz[a[k + 1] + 1], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), d = Math.hypot(ax + ex * t - x, az + ez * t - z);
      if (d - l.half < best) { best = d - l.half; bl = a[k]; }
    }
    return bl < 0 ? null : { d: best + lines[bl].half, half: lines[bl].half, paved: lines[bl].paved };
  };
}
let venues: Venues | null = null;                                                      // the speedway, derby bowls, Ironport Arena and motocross courses (region/venues.json)
let air: Air | null = null;                                                            // Meadowbrook Airfield: prop planes, a helicopter, skydiving (region/airfield.json)
let wild: Wild | null = null;                                                          // off-road trails (4x4, enduro, walking), marsh boardwalks and marshes (region/trails.json)
function surfaceAtXZ(x: number, z: number): SurfaceType {
  if (luminaBridge?.onDeck(x, z) && (groundYHint ?? -1e9) > hAt(x, z) + 4) return 'asphalt';   // up on the Lumina Bay Bridge decks: not the marsh, shore or bay below
  if (saltMineRt?.underground && saltMineRt.covers(x, z)) return saltMineRt.surface(x, z);
  { const vs = venues?.surfaceAt(x, z); if (vs) return vs; }                         // the venues set their own (oval asphalt, mud, dirt, sand)
  { const ws = wild?.surfaceAt(x, z); if (ws) return ws; }                             // dirt on the motor trails, bog in the marshes
  if (air?.paving(x, z)) return 'asphalt';                                             // the airfield's runway, taxiway and apron
  // Race asphalt wins over crossing gravel verges and the coarse ground mask.
  if (onCourse(x,z,-1.45,TARMAC_CIRCUITS)) return 'asphalt';
  if (vergeGravelAt?.(x, z) || runoffAt?.(x, z)) return 'gravel';                       // the verges' gravel shoulders (civil/roadVerge.ts), a sharp bend's run-off
  // roads and pavement from the baked street mask, the coastal highway and the city circuit corridor, beach sand near the water, grass elsewhere
  if (roadMask) {
    const u = (x - maskVec.x) / maskVec.z, v = (z - maskVec.y) / maskVec.w;
    if (u >= 0 && u < 1 && v >= 0 && v < 1) {
      const i = ((Math.floor(v * roadMask.h) * roadMask.w) + Math.floor(u * roadMask.w)) * 4;
      if (roadMask.data[i] > 90 || roadMask.data[i + 1] > 90) return 'asphalt';
    }
  }
  if (meta) {
    const hw = meta.coastal_highway.xz;
    for (let i = 0; i < hw.length; i += 2) { const dx = hw[i][0] - x, dz = hw[i][1] - z; if (dx * dx + dz * dz < 64) return 'asphalt'; }
  }
  const P = cityPath, n = P.length;
  if (n) {
    let best = 1e18;
    for (let k = -12; k <= 12; k++) { const j = ((surfIdx + k) % n + n) % n; const d = (P[j].x - x) ** 2 + (P[j].z - z) ** 2; if (d < best) { best = d; surfIdx = j; } }
    if (best < 80) return 'asphalt';
  }
  if (cliffNear && cliffNear(x, z, 6.6)) return 'asphalt';
  if (scenicEdge) {
    // the scenic roads: pavement (or the gravel passes' gravel) across the carriageway, gravel on the 1.6 m shoulders
    const e = scenicEdge(x, z);
    if (e && e.d <= e.half + 0.1) return e.paved ? 'asphalt' : 'gravel';
    if (e && e.d <= e.half + 1.75) return 'gravel';
  } else {
    if (scenicPavedNear && scenicPavedNear(x, z, 6.4)) return 'asphalt';
    if (scenicGravelNear && scenicGravelNear(x, z, 6.0)) return 'gravel';
  }
  if (rallyNear && rallyNear(x, z, 5.2)) return 'gravel';
  if (bridgeNear && bridgeNear(x, z, 10)) return 'asphalt';
  if (indNear && indNear(x, z, 7.2)) return 'asphalt';
  if (harborNear && harborNear(x, z, 7.2)) return 'asphalt';
  if (civicNear && civicNear(x, z, 7.2)) return 'asphalt';
  if (portData && inPort(portData, x, z)) return 'asphalt';
  if (countryScenes) { if (countryScenes.pavedNear(x, z, 0.8)) return 'asphalt'; if (countryScenes.dirtNear(x, z, 0.8)) return 'gravel'; }
  return hAt(x, z) < 3 ? 'sand' : 'grass';
}

// ---------- replay + free-look camera ----------
let driveClock = 0;
// the replay's clock: the time the car physics actually stepped. Both models now step the whole frame (in 0.05 s pieces, up to the 0.1 s frame cap), and the
// rivals do too (racingAI.ts), so the clock takes the whole frame. It used to add at most 0.05 s: every slow frame then went into the recording
// at double speed, and the replayed cars surged and jumped wherever the race had dipped under 20 fps. (SPEED_FEEL_CLASSIC still steps once, capped.)
import { RaceEvents } from './raceEvents';
const raceDamage = new RaceEvents();
function recordDent(kit: CarKit, x: number, z: number, dv: number) {
  const h = kit.damage.hit(x,z,dv);
  if (h) raceDamage.add(replayClock, kit, () => repairCar(kit), () => kit.damage.hit(x,z,dv));
  return h;
}
function recordCrush(car: THREE.Object3D, kit: CarKit, x: number, z: number, energy: number, dv: number, now: number) {
  const model = simCrashFor(car, kit);
  const h = model.hit(x,z,energy,dv,now);
  if (h) raceDamage.add(replayClock, kit, () => repairCar(kit), () => model.hit(x,z,energy,dv,now));
  return h;
}
let replayClock = 0;
// the race's soundtrack on the replay clock: which track was playing, and where in it, when each recorded frame was taken, so the replay plays back
// the same songs at the same moments (seeks, loops, slow-mo and the speed keys included)
const raceMusicLog: { rt: number; file: string; off: number }[] = [];
function logRaceMusic(rt: number): void {
  const a = curAudio, file = a && a.dataset.kind === 'drive' && !a.paused ? a.dataset.file ?? '' : '';
  const last = raceMusicLog[raceMusicLog.length - 1];
  if ((last?.file ?? '') !== file) raceMusicLog.push({ rt, file, off: a && file ? a.currentTime : 0 });
}
let replayMusic: HTMLAudioElement | null = null, replayMusicFile = '', raceMusicHeld = false;
function syncReplayMusic(): void {
  if (!raceMusicHeld) { raceMusicHeld = true; if (curAudio && !curAudio.paused) { curAudio.dataset.fade = String(++fadeSequence); curAudio.pause(); } }
  const absT = replay.startTime + replay.pt;
  let e = raceMusicLog[0];
  for (const m of raceMusicLog) { if (m.rt <= absT + 1e-3) e = m; else break; }
  if (!e || !e.file) { replayMusic?.pause(); return; }               // nothing was playing then: silence, as in the race
  const want = e.off + Math.max(0, absT - e.rt);
  if (!replayMusic || replayMusicFile !== e.file) {
    replayMusic?.pause();
    replayMusic = new Audio(MUSIC_BASE + e.file); replayMusicFile = e.file;
    replayMusic.volume = Math.min(1, musicVol * musicDuck);
    replayMusic.currentTime = want;
  }
  const a = replayMusic, rate = replay.rate * replay.slow;
  if (replay.paused || (a.duration && want >= a.duration)) { if (!a.paused) a.pause(); return; }
  a.playbackRate = Math.min(4, Math.max(0.0625, rate));
  if (a.readyState >= 1 && Math.abs(a.currentTime - want) > 0.35) a.currentTime = want;   // a seek, a loop, or drift
  if (a.paused) void a.play().catch(() => {});
}
function endReplayMusic(): void {
  if (replayMusic) { replayMusic.pause(); replayMusic = null; replayMusicFile = ''; }
  if (raceMusicHeld) { raceMusicHeld = false; if (curAudio && musicWanted === curAudio.dataset.kind) { curAudio.volume = 0; void curAudio.play().then(() => fadeTo(curAudio!, musicVol * musicDuck, 900)).catch(() => {}); } }
}
let driveViewShown = 0;
const driveInput = new DriveInput();
driveInput.stickDeadzone = assist.deadzone;
driveInput.drivingOn = () => !!driving;
driveInput.replayOn = () => replay.active;
driveInput.photoOn = () => photo.active;
const roadHaptics = new RoadHaptics();
const hapticWheels: WheelSample[] = [];
// controller rumble strength (Settings slider; 0 turns it off), applied to every rumble the game plays
{
  const el = document.getElementById('rumbleAmt') as HTMLInputElement | null, lbl = document.getElementById('rumbleAmtVal');
  let v = 1; try { const sv = localStorage.getItem('apex.rumble'); if (sv != null && Number.isFinite(+sv)) v = Math.max(0, Math.min(1.5, +sv)); } catch { /* storage blocked */ }
  driveInput.rumbleScale = v;
  const show = (): void => { if (lbl) lbl.textContent = Math.round(driveInput.rumbleScale * 100) + '%'; };
  if (el) { el.value = String(v); el.addEventListener('input', () => { driveInput.rumbleScale = +el.value; show(); try { localStorage.setItem('apex.rumble', el.value); } catch { /* blocked */ } driveInput.rumble(0.5, 0.5, 120); }); }
  show();
}
// the quick menu (Start / Esc while driving) pauses the drive; DriveInput treats it as an open panel for focus, A and B
let lastStart: Parameters<typeof startDrive> | null = null;
const quickMenu = createQuickMenu({
  title: () => (driving ? (driving.circuitId === 'free' ? 'Free roam' : (Object.values(BRIEFS).find((b) => b.drive === driving!.circuitId)?.name ?? driving.circuitId)) : ''),
  canRestart: () => !!lastStart && !!driving && driving.circuitId !== 'free',
  onOpenChange: (open) => { keys.clear(); if (open) { driveInput.stopFeedback(); pedalT = pedalB = 0; } gameAudio.setPaused(open); },
  onAction: (a) => {
    if (a === 'resume') { quickMenu.close(); return; }
    if (a === 'fullscreen') { void toggleGameFullscreen({ lockLandscape: true }); return; }
    if (a === 'settings') { toggleSettings(true); return; }                     // B in Settings comes back here
    quickMenu.close();
    if (a === 'restart' && lastStart) { clearVictoryCine(); introSkipNext = true; startDrive(...lastStart); return; }   // broadcast intro: a restart skips the show
    if (a === 'leave') { play.emit('quit', { where: 'drive' }); preset('overview'); return; }
    if (a === 'waypoint') { if (festMap) { keys.clear(); festMap.open(); } else openSatnav(); }
  },
});
driveInput.settingsOpen = () => settingsEl.style.display === 'block' || quickMenu.isOpen();
driveInput.toggleSettings = () => {
  if (settingsEl.style.display === 'block') toggleSettings(false);                // Settings first (it may sit on top of the quick menu)
  else if (quickMenu.isOpen()) quickMenu.close();
  else if (driving && !replay.active && !photo.active && !victoryCine?.active) quickMenu.open();
  else toggleSettings();
};
// the map menu column takes the controller while it is the screen in front (not under a briefing, results, the attract film or the splash)
driveInput.menuNav = (a) => {
  if (cineOn && !driving) { lastInput = performance.now(); endCine(); return true; }     // any controller input wakes the menu from the attract film
  if (menuEl.style.display === 'none' || briefEl.style.display === 'block' || driving || !bootDismissed) return false;
  const res = document.querySelector<HTMLElement>('.results-overlay, [data-results-overlay]');
  if (res && res.offsetParent !== null) return false;
  lastInput = performance.now();
  return menuStack.nav(a);
};
let pedalT = 0, pedalB = 0;
let carY = -1e9, carPitch = 0, carRoll = 0, slopePS = 0, slopeRS = 0;
/** the player's wheels' travel this frame (contactTravel): the tyres on the drawn road under the posed body; recorded for the replay */
const playerTravel = [0, 0, 0, 0];
/** the player's tyres' rolling speed (m/s, FL FR RL RR): the Simulation/Arcade wheel model's own spin (a locked wheel stops, wheelspin runs ahead);
 *  the Classic model has no wheel spin, so a pulled handbrake stops the rears and a hard launch spins the driven rears (as its tyre marks do) */
const playerWheelV = [0, 0, 0, 0];
function playerWheelSpeed(hand: boolean, throttle: number): number[] {
  const ps = driving?.ps, ws = ps?.wheelSpeed;
  if (!ps) return playerWheelV;
  if (ws && (PHYSICS_URL ?? assist.model) !== 'classic') { for (let k = 0; k < 4; k++) playerWheelV[k] = ws[k]; return playerWheelV; }
  const v = ps.forwardSpeed, spd = Math.abs(v);
  const spinK = Math.max(0, Math.min(1, (throttle - 0.55) * 2.2)) * Math.max(0, 1 - spd / 22);
  playerWheelV[0] = playerWheelV[1] = v;
  playerWheelV[2] = playerWheelV[3] = hand && spd > 1 ? 0 : v + spinK * 14;
  return playerWheelV;
}
// ---- X-ray (xrayView.ts): X toggles it (driving or in the replay), Shift+X steps through its camera angles; ?xray=1 starts with it on.
// Built the first time it is switched on, for the car being driven; nothing runs while it is off.
let xray: XrayView | null = null, xrayKit: CarKit | null = null, xrayWanted = new URLSearchParams(location.search).get('xray') === '1', xrayCam = 0;
const XRAY_CAMS: [number, number, number, number, number, number][] = [
  [2.7, 1.55, 3.1, 0, 0.45, 0.35],          // front three-quarter, above the wing: engine bay, front axle and steering
  [3.6, 0.62, -0.2, 0, 0.42, -0.1],         // side, low: the whole driveline and the four corners working
  [-2.4, 2.6, -3.4, 0, 0.38, -0.3],         // rear three-quarter, high: gearbox, propshaft, diff and the rear corners
  [0.01, 5.2, 0.2, 0, 0.3, 0.1],            // plan view
];
function syncXray(): void {
  const kit = (driving?.car.userData.kit as CarKit | undefined) ?? null;
  if (kit !== xrayKit) { xray?.dispose(); xray = null; xrayKit = null; }
  if (!xrayWanted || !kit || !driving) { xray?.setOn(false); return; }
  if (!xray) { xray = createXray(driving.car, kit, SOV_SPEC, USE_WEBGPU); xrayKit = kit; }
  xray.setOn(true);
}
/** the replay's own recording drives the X-ray while it plays (rpm, gear, throttle, brake, steer, each wheel's speed, the backfire flag) */
function stepXrayReplay(dt: number): void {
  if (!xray?.on || !replay.active) return;
  const r = replay.sampleAt(replay.pt);
  xray.update({ dt: replay.paused ? 0 : dt, rpm: r.rpm, gear: Math.round(r.gear), throttle: r.throttle ?? 0, brake: r.brake, steer: r.steerAngle, wheelSpeed: r.wheelSpeed, speed: r.speed, backfire: (r.flags & POP) !== 0, comp: driving?.car.userData.__replayTravel as number[] | undefined });
}
/** an X-ray camera angle, held on the car (car frame offsets) */
function xrayCamera(): void {
  if (!xrayCam || !xray?.on || !driving || dbgCam) return;
  const c = XRAY_CAMS[xrayCam - 1], car = driving.car;
  car.updateMatrixWorld();
  camera.position.set(c[0], c[1], c[2]).applyMatrix4(car.matrixWorld);
  camera.lookAt(XRAY_LOOK.set(c[3], c[4], c[5]).applyMatrix4(car.matrixWorld));
  camera.updateMatrixWorld();
}
const XRAY_LOOK = new THREE.Vector3();
addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.code !== 'KeyX' || e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || !driving) return;
  if (e.shiftKey) { if (xray?.on) xrayCam = (xrayCam + 1) % (XRAY_CAMS.length + 1); return; }
  xrayWanted = !xrayWanted;
  if (!xrayWanted) xrayCam = 0;
  syncXray();
});
let camYawOff = 0, camPitchOff = 0, camZoom = 1, camIdle = 0, lookBack = false;
// the camera's pull: the car's forward acceleration in g, smoothed (speedFeel.ts pullAccel / pullBrake / fovKick read it)
let camAcc = 0, camAccPrev: number | null = null;
/** the speed cues of the last drive frame, for the measuring script (scripts/apex-speed-feel.mjs reads window.__speedFeelNow) */
let speedFeelNow: Record<string, number> | null = null;
(window as unknown as { __speedFeelNow?: () => Record<string, number> | null }).__speedFeelNow = () => speedFeelNow;
/** where the bumper camera sits: just ahead of the car's nose (its box, measured once per car body) */
function bumperZ(car: THREE.Object3D): number {
  const u = car.userData as { bumperZ?: number };
  if (u.bumperZ === undefined) {
    const q = car.quaternion.clone(), pos = car.position.clone();
    car.quaternion.identity(); car.position.set(0, 0, 0); car.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(car, false);
    car.quaternion.copy(q); car.position.copy(pos); car.updateMatrixWorld(true);
    u.bumperZ = Number.isFinite(box.max.z) && box.max.z > 1 && box.max.z < 4 ? box.max.z + 0.08 : 2.35;
  }
  return u.bumperZ;
}
const apexBridge = createApexRegionBridge(renderer);
(window as unknown as { apexEngine: unknown }).apexEngine = apexBridge.diagnostics;

/** the lowest a car body may sit at (x, z, yaw): the drive loop's 4-wheel floor (same footprint, edge clamp, lift and +2 cm), shared with the replay */
/** the steepest grade a car's body follows (tan, ~32 deg): the Escarpment's climbs and the ramps reach ~0.45 */
const MAX_GRADE = 0.62;
/** the road under a car, fitted from its four tyre contacts: the plane's mean height, grade (pitch slope, + = rising ahead), cross-slope (roll slope, + = left
 *  side higher), the lift a twisted or crowned patch needs so no tyre is under the plane, and the floor the body stands on. Each contact is held near the
 *  grade the centre line shows (two more samples, nose and tail), not near the centre point: a flat +-0.34 m window round the centre clipped every grade
 *  steeper than ~13 deg, so the nose dug into a climb and the tail into a descent. A wheel off a deck edge or over a wall top still cannot tip the car. */
const GP = { gc: 0, mean: 0, slopeP: 0, slopeR: 0, lift: 0, floor: 0, c: [0, 0, 0, 0] };
function fitGround(x: number, z: number, yaw: number, HW: number, HT: number, maxBankRoll: number): boolean {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), lx = Math.cos(yaw), lz = -Math.sin(yaw);
  const gc = groundH(x, z);
  if (!Number.isFinite(gc)) return false;
  const tolG = 0.34 + MAX_GRADE * HW;
  const s = (ox: number, oz: number): number => { const g = groundH(x + lx * ox + fx * oz, z + lz * ox + fz * oz); return Number.isFinite(g) ? g : gc; };
  const gN = Math.max(gc - tolG, Math.min(gc + tolG, s(0, HW))), gT = Math.max(gc - tolG, Math.min(gc + tolG, s(0, -HW)));
  const grade = Math.max(-MAX_GRADE, Math.min(MAX_GRADE, (gN - gT) / (2 * HW)));
  const w = (ox: number, oz: number): number => { const e = gc + grade * oz; return Math.max(e - 0.34, Math.min(e + 0.34, s(ox, oz))); };
  const c = GP.c;
  c[0] = w(HT, HW); c[1] = w(-HT, HW); c[2] = w(HT, -HW); c[3] = w(-HT, -HW);
  const mean = (c[0] + c[1] + c[2] + c[3]) / 4;
  const slopeP = Math.max(-MAX_GRADE, Math.min(MAX_GRADE, ((c[0] + c[1]) - (c[2] + c[3])) / 2 / (2 * HW)));
  const slopeR = Math.max(-maxBankRoll, Math.min(maxBankRoll, ((c[0] + c[2]) - (c[1] + c[3])) / 2 / (2 * HT)));
  const lift = Math.max(0, c[0] - (mean + slopeP * HW + slopeR * HT), c[1] - (mean + slopeP * HW - slopeR * HT), c[2] - (mean - slopeP * HW + slopeR * HT), c[3] - (mean - slopeP * HW - slopeR * HT));
  GP.gc = gc; GP.mean = mean; GP.slopeP = slopeP; GP.slopeR = slopeR; GP.lift = lift;
  // the plane's height under the car's centre, never below the centre's own ground (a crest under the belly)
  GP.floor = Math.max(mean + Math.min(lift, 0.42), gc - 0.03) + 0.02;
  return true;
}
/** the replay's (and the grid's) floor for a car at x,z: `y` is the level it is on (picks a bridge deck or the road under it) */
function carFloorY(x: number, z: number, yaw: number, maxBankRoll = 0.29, y?: number): number {
  const hint = groundYHint;
  if (y !== undefined && Number.isFinite(y)) groundYHint = y;
  const ok = fitGround(x, z, yaw, 1.48, 0.81, maxBankRoll);
  groundYHint = hint;
  return ok ? GP.floor : -Infinity;
}
/** where a car rig's tyres are, in its own frame (FL FR RL RR): wheel centre x / y / z and the tyre's rolling radius. The rigs put it on their
 *  group (userData.wheelLayout); a car without one gets the Sovereign's. */
type WheelLayout = { x: number[]; y: number[]; z: number[]; r: number[] };
const DEFAULT_WHEELS: WheelLayout = { x: [0.82, -0.82, 0.82, -0.82], y: [0.352, 0.352, 0.358, 0.358], z: [1.45, 1.45, -1.4, -1.4], r: [0.352, 0.352, 0.358, 0.358] };
function wheelLayoutOf(m: THREE.Object3D): WheelLayout {
  const ud = m.userData;
  if (ud.__wlFor === ud.update && ud.__wl) return ud.__wl as WheelLayout;      // cached per rig (the player's stand-in hands over to the scan car)
  let wl = ud.wheelLayout as WheelLayout | undefined;
  if (!wl) for (const ch of m.children) if (ch.visible && ch.userData.wheelLayout) { wl = ch.userData.wheelLayout as WheelLayout; break; }
  ud.__wl = wl ?? DEFAULT_WHEELS; ud.__wlFor = ud.update;
  return ud.__wl as WheelLayout;
}
/** each wheel's suspension travel (m, + = up into the arch, along the body's up axis) that puts its tyre's lowest point on the drawn surface under the
 *  posed body, clamped to the rigs' travel (-0.15 droop .. +0.16 bump). The tyre's lowest point is straight below the hub in the world (the wheel
 *  turns in its own plane), so a pitched car on a grade still touches. Uses m's position and rotation as set this frame. 4 ground samples.
 *  When a wheel needs more bump than the travel has (the fitted plane cannot follow a twisted patch, a crest, a kerb or a seam step, or the body's
 *  smoothing lags the road), the body rises by the remainder so no tyre goes into the surface: up to 0.2 m; a sample further above than that is an
 *  obstacle (a wall top or a kerb face), not road, and is left to the collision. The rise is on m.userData.contactLift (m, world). */
const CT_T = [0, 0, 0, 0];
function contactTravel(m: THREE.Object3D, out: number[]): number[] {
  const L = wheelLayoutOf(m);
  m.updateMatrix();
  // upY: how much of a unit of travel (the body's up axis) is world height; drop: the tyre's lowest point below the hub (the wheel's plane tilts with roll)
  const e = m.matrix.elements, upY = Math.max(0.5, e[5]), drop = Math.sqrt(Math.max(0, 1 - e[1] * e[1]));
  let need = 0;
  for (let k = 0; k < 4; k++) {
    AI_WHEEL_P.set(L.x[k], L.y[k], L.z[k]).applyMatrix4(m.matrix);
    const g = groundH(AI_WHEEL_P.x, AI_WHEEL_P.z);
    const t = Number.isFinite(g) ? (g + L.r[k] * drop - AI_WHEEL_P.y) / upY : 0;
    CT_T[k] = t;
    if (t > 0.16 && t < 0.36) need = Math.max(need, t - 0.16);
  }
  if (need > 0) { m.position.y += need * upY; m.updateMatrix(); }
  m.userData.contactLift = need * upY;
  for (let k = 0; k < 4; k++) out[k] = Math.max(-0.15, Math.min(0.16, CT_T[k] - need));
  return out;
}
// the replay cameras' view of the circuit barriers: the course being driven, its barrier line (6.9 m from the centre, the cliff raceway's Armco at
// about 8.3 m), the 0.92 m jersey wall, and on Ironport the trackkit's 4.4 m catch fence 3.2 m behind it
const barrierQueries = new Map<string, BarrierQuery>();
function replayBarrier(): BarrierQuery | null {
  const cid = driving?.circuitId;
  if (!cid) return null;
  const cliff = cid === 'great_lakes_cliff_raceway';
  const P = cliff ? cliffPathPts : cid === IND ? industrialPath : cid === HARB ? harborPath : cid === CIV ? civicPath : cid === 'ironport_grand_circuit' ? cityPath : null;
  if (!P || P.length < 8) return null;
  const key = `${cid}:${P.length}`;
  let q = barrierQueries.get(key);
  if (!q) {
    q = makeBarrierQuery(P, { offset: cliff ? 8.3 : 6.9, topAbove: 0.92, fence: cid === 'ironport_grand_circuit' ? { off: 3.2, topAbove: 4.4 } : undefined, surfaceY: (x, z) => groundH(x, z) });
    barrierQueries.set(key, q);
  }
  return q;
}
// the replay's environment vector: [hour, weather now (WxParams), weather heading to (WxParams), weather name, wind x, wind z, gust,
// road wetness, pooling, puddle level, race weather-plan clock, plan step]. While a replay runs, the live weather is frozen (envFrozen) and set from it.
const ENV_WX_KEYS = Object.keys(WEATHERS.clear.p) as (keyof typeof WEATHERS.clear.p)[];
const ENV_WX_NAMES = Object.keys(WEATHERS);
const ENV_N = ENV_WX_KEYS.length;
let envFrozen = false, envHourApplied = Number.NaN;
const envWind = { x: 0, z: 0, gust: 0 };
const envPresets = Object.keys(TOD);
let previousDuck = 1;
const replayEnv: ReplayEnvHooks = {
  capture: () => {
    const v: number[] = [todMode === 'realtime' ? localRealHour() : cycleHour];
    for (const k of ENV_WX_KEYS) v.push(wx.cur[k]);
    for (const k of ENV_WX_KEYS) v.push(wx.target[k]);
    v.push(Math.max(0, ENV_WX_NAMES.indexOf(wx.name)), wx.windVec.x, wx.windVec.y, wx.gust, roadWater.wetness, roadWater.pooling, poolLevel, wxPlanT, wxPlanI, envPresets.indexOf(todKey), worldSec);
    return v;
  },
  apply: (v, snap) => {
    const h = v[0];
    if (snap) { lensRain.clear(); sfxRig?.lens.clean(); wx.flash = 0; lastReplayHit = 0; }
    const preset = envPresets[Math.round(v[1 + 2 * ENV_N + 9])];
    if (todMode === 'preset' && preset && preset !== todKey) setTimeOfDay(preset);
    worldSec = v[1 + 2 * ENV_N + 10];
    if (todMode !== 'preset' && (snap || !(Math.abs(h - envHourApplied) < 0.01))) {
      if (todMode === 'dynamic') cycleHour = h;
      applySolarHour(h, false);
      envHourApplied = h;
    }
    ENV_WX_KEYS.forEach((k, i) => { wx.cur[k] = v[1 + i]; wx.target[k] = v[1 + ENV_N + i]; });
    const o = 1 + 2 * ENV_N;
    wx.name = ENV_WX_NAMES[Math.round(v[o])] ?? wx.name;
    envWind.x = v[o + 1]; envWind.z = v[o + 2]; envWind.gust = v[o + 3];
    wx.windVec.set(envWind.x, envWind.z); wx.gust = envWind.gust;
    roadWater.wetness = v[o + 4]; roadWater.pooling = v[o + 5]; poolLevel = v[o + 6];
    wxPlanT = v[o + 7]; wxPlanI = Math.round(v[o + 8]);
  },
  freeze: (on) => {
    envFrozen = on; envHourApplied = Number.NaN;
    if (on) { previousDuck = musicDuck; setMusicDuck(1); }
    else { raceDamage.seek(Infinity); setMusicDuck(previousDuck); }
  },
  discrete: [1 + 2 * ENV_N, 1 + 2 * ENV_N + 8, 1 + 2 * ENV_N + 9],
  wrap: [[0, 24]],
};
const AI_WHEEL_P = new THREE.Vector3();
/** replay: the player's car pins its best mesh (lod0, 2048 maps), and lean-tier opponents swap up to the hero build for as long as the replay plays */
function setReplayHeroCars(on: boolean): void {
  // Player shot quality is independent of the opponent budget (intros only promote the player).
  for (const m of aiMeshes) {
    const ud = m.userData as { opp?: { id: string; paint: number; quality: string }; hero?: THREE.Object3D; heroLoading?: boolean; low?: THREE.Object3D; lowUpdate?: unknown; update?: unknown };
    if (!ud.opp || ud.opp.quality !== 'traffic') continue;
    const swapIn = (): void => {
      if (!ud.hero || ud.hero.parent === m && ud.hero.visible) return;
      ud.low = m.children.find((c) => c !== ud.hero);
      if (!ud.low) return;
      ud.low.visible = false;
      ud.lowUpdate = ud.update;
      if (ud.hero.parent !== m) m.add(ud.hero);
      ud.hero.visible = true;
      ud.update = ud.hero.userData.update;
      carProbe?.apply(m, 0.85);
    };
    if (on) {
      if (ud.hero) swapIn();
      else if (!ud.heroLoading) {
        ud.heroLoading = true;
        void loadScanOpponentCar(ud.opp.id, ud.opp.paint, 'hero').then((h) => { ud.hero = h; if (replay.active && m.parent) swapIn(); }).catch(() => { /* keep the lean build */ });
      }
    } else if (ud.hero?.visible && ud.low) {
      ud.hero.visible = false;
      ud.low.visible = true;
      ud.update = ud.lowUpdate;
    }
  }
}
let replayHeroOn = false;
let shotCar: THREE.Object3D | undefined;
function syncPlayerShot(next?: THREE.Object3D): void {
  if (next === shotCar) return;
  shotCar?.userData.setPlayerDetail?.(false);
  shotCar = next;
  shotCar?.userData.setPlayerDetail?.(true);
}
const replay = new Replay({
  camera,
  car: () => driving?.car ?? null,
  opponents: () => {
    const out: Array<{ mesh: THREE.Object3D; speed?: number; steer?: number; pitch?: number; roll?: number; brake?: number; wetNight?: number; wheelComp?: readonly number[] }> = [];
    const wnNow = Math.min(1, wx.cur.wet * 0.85 + (NIGHT_K[todKey] ?? 0) * 1.15);
    if (competition && aiMeshes.length) {
      let aiIdx = 0;
      for (const r of competition.racers) {
        if (r.isPlayer) continue;
        const m = aiMeshes[aiIdx++];
        if (m) out.push({ mesh: m, speed: r.state.forwardSpeed, steer: r.state.steerAngle, pitch: m.rotation.x, roll: m.rotation.z, brake: r.brakeAmt, wetNight: wnNow, wheelComp: m.userData.wheelComp as number[] | undefined });
      }
    }
    if (trafficMgr && trafficMeshes.length) {
      for (let i = 0; i < trafficMgr.vehicles.length && i < trafficMeshes.length; i++) {
        out.push({ mesh: trafficMeshes[i], speed: trafficMgr.vehicles[i].speedMps, wetNight: wnNow });
      }
    }
    if (onlineSession.mode !== 'offline') {
      for (const rem of onlineSession.remotes.values()) {
        if (rem.mesh) out.push({ mesh: rem.mesh, speed: rem.vel?.length() ?? 0, wetNight: wnNow });
      }
    }
    return out;
  },
  hAt: (x, z) => hAt(x, z),
  // the live car's own floor (carFloorY: the drive loop's four-wheel footprint, lift and offset), less the 3 cm the live spring may droop
  // (y: the recorded height picks the level: under an overpass the deck above is not the car's floor; it lifted replayed cars onto it)
  floorAt: (x, z, yaw, y) => carFloorY(x, z, yaw, 0.29, y) - 0.03,
  // the replayed car's tyres re-seated on the road under the replayed (interpolated, floor-clamped) body: the same solve as the live drive
  wheelTravel: (m, out) => { const h = groundYHint; groundYHint = m.position.y; contactTravel(m, out); groundYHint = h; return out; },
  deckY: (x, z) => groundH(x, z),
  barrierAt: (x, z) => replayBarrier()?.at(x, z) ?? null,
  // trunks, crowns and verge grass between the lens and the car (treeOcclusion.ts)
  foliageBlocks: (ax, ay, az, bx, by, bz) => treeOcc.blocks(ax, ay, az, bx, by, bz, (x, z) => hAt(x, z) * exag)
    || !!vegetation?.shrubBlocks(ax, ay, az, bx, by, bz)
    || grassBlocks(ax, ay, az, bx, by, bz, (x, z) => hAt(x, z) * exag, (x, z) => roadDist(x, z) > 7.5 && !paintedRoad(x, z, 0, true)),
  env: replayEnv,
  // the lake: terrain below the water surface is open water (the director's coast shots look for it), and the sun for backlit water
  waterY: () => waterMesh?.position.y,
  sunDir: () => sunDir,
  exag: () => exag,
  blocked: (x, z) => {
    const list = colGrid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
    if (!list) return false;
    for (const it of list) {
      const cx = it.bx ?? it.x, cz = it.bz ?? it.z, c = Math.cos(it.rotY), sn = Math.sin(it.rotY);
      const dx = x - cx, dz = z - cz;
      if (Math.abs(dx * c - dz * sn) < it.w / 2 + 2.5 && Math.abs(dx * sn + dz * c) < it.d / 2 + 2.5) return true;
    }
    return false;
  },
  buildingTopAt: (x, z, margin) => {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    let maxTop = -Infinity;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = colGrid.get(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (const it of list) {
          const cx = it.bx ?? it.x, cz = it.bz ?? it.z, c = Math.cos(it.rotY), sn = Math.sin(it.rotY);
          const dx = x - cx, dz = z - cz;
          if (Math.abs(dx * c - dz * sn) < it.w / 2 + margin && Math.abs(dx * sn + dz * c) < it.d / 2 + margin) {
            const top = hAt(cx, cz) * exag + Math.max(4, it.h);
            if (top > maxTop) maxTop = top;
          }
        }
      }
    }
    return maxTop;
  },
  inTunnel: (x, z) => !!(cliffTunnelNear && cliffTunnelNear(x, z, 14)) || inTunnelTube(x, z),
  lapInfo: () => {
    const cid = driving?.circuitId;
    if (!cid || cid === 'free') return 'FREE ROAM';
    return (RUN_NAMES[cid] ?? meta?.circuits[cid]?.name ?? cid).toUpperCase();
  },
});
apexBridge.setReplayDiagnostics(() => replay.getDiagnostics());
(window as any).replay = replay;
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
// on foot the mouse turns the camera (Vesselbound): click the view to lock the pointer, Esc frees it; a held drag works unlocked too
renderer.domElement.addEventListener('click', () => { if (walker.active && document.pointerLockElement !== renderer.domElement) (renderer.domElement.requestPointerLock?.() as Promise<void> | undefined)?.catch?.(() => { /* the browser refused (no user gesture, or a frame that may not lock): drag-look still works */ }); });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (walker.active && walker.vessel && (document.pointerLockElement === renderer.domElement || (e.buttons & 3))) { walker.look(-e.movementX * 0.0017, e.movementY * 0.0017); return; }   // Ravencrest's mouse rate
  if (!driving || replay.active || !(e.buttons & 3)) return;
  camYawOff -= e.movementX * 0.006;
  camPitchOff = Math.max(-0.12, Math.min(1.1, camPitchOff + e.movementY * 0.004));
  camIdle = 0;
});
renderer.domElement.addEventListener('wheel', (e) => {
  if (!driving || replay.active) return;
  if (walker.active && walker.vessel) { walker.zoom(e.deltaY > 0 ? 1 : -1); e.preventDefault(); return; }   // on foot: the follow camera's boom
  camZoom = Math.max(0.45, Math.min(2.6, camZoom * (e.deltaY > 0 ? 1.08 : 0.92)));
  e.preventDefault();
}, { passive: false });

function activeCarId(): string {
  const q = new URLSearchParams(location.search).get('car');
  if (q && hasScanCar(q)) return q;
  const a = garage.active;
  const id = a ? garage.def(a.uid)?.id : undefined;
  return id && hasScanCar(id) ? id : 'kestrel';
}

function makeCar(carId?: string): THREE.Group {
  const id = carId ?? activeCarId();
  if (id.startsWith('world:')) return makeWorldCar(id);
  const qOverride = new URLSearchParams(location.search).get('car');
  const holder = new THREE.Group();
  holder.name = 'player-car';
  holder.userData.carId = id;
  holder.userData.scanReady = false;
  const rig = makeSovereign();
  holder.add(rig.group);
  holder.userData.update = rig.update;
  // swap in the GT-R standard scan car once it has loaded; the stand-in covers the wait
  holder.userData.scanPromise = loadScanCarById(id).then(async (r) => {
    if (holder.userData.cancelled) return;
    {
      const activeDefId = garage.active ? garage.def(garage.active.uid)?.id : undefined;
      const pc = !qOverride && activeDefId === id ? garage.active?.paint : undefined;
      if (USE_WEBGPU && tslRegionCtx) {
        const initHex = pc ? new THREE.Color(pc).getHex() : (id === 'vernon_police' ? 0x121824 : undefined);
        upgradeCarRigToWebGPU(r, tslRegionCtx.gi, initHex);
      }
      if (pc) r.paint?.set({ color: new THREE.Color(pc).getHex() });
    }
    // compile the scan car's shaders before it is shown: the first render of its heavy paint / glass materials used to stall the frame the car appeared in. The compile starts with the car visible
    // (it only sees visible objects) and the car is hidden again before anything is drawn; the stand-in covers the wait.
    r.group.visible = true; holder.add(r.group);
    let compiled: Promise<unknown> | null = null;
    if (!USE_WEBGPU) {
      try { compiled = renderer.compileAsync(r.group, camera, scene); } catch { compiled = null; }
    }
    r.group.visible = false;
    try { await compiled; } catch { /* compile errors surface on the first render, as before */ }
    if (holder.userData.cancelled) { holder.remove(r.group); return; }
    const liners: THREE.Object3D[] = [];
    r.group.traverse(o => { if (o.userData.cabinLiner) liners.push(o); });
    holder.userData.cabinLiners = liners;
    holder.userData.setPlayerDetail = r.group.userData.setHero;
    if (shotCar === holder) holder.userData.setPlayerDetail?.(true);
    r.group.visible = true; holder.userData.update = r.update; holder.userData.panels = r.panels;
    // moving-parts kit (carKit.ts): dials scaled to this car's engine; window.apexKit for testing in the console
    const kit = r.group.userData.kit as CarKit | undefined;
    if (kit) {
      holder.userData.kit = kit;
      kit.cockpit?.configure({ redlineRpm: SOV_SPEC.engine.redlineRpm, maxRpm: Math.ceil((SOV_SPEC.engine.redlineRpm + 800) / 1000) * 1000 });
      (window as unknown as { apexKit?: CarKit }).apexKit = kit;
    }
    // the stand-in is finished: stop drawing it and free its geometry
    // the scan car casts the sun's shadow (skip sub-28 cm interior/hardware parts to save >100k shadow tris), and has its own axle-aligned contact shadow
    r.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m.material as THREE.Material).transparent) return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      m.castShadow = (m.geometry.boundingSphere?.radius ?? 1) >= ((USE_WEBGPU && perfTier !== 'high') ? 1.2 : 0.28);
    });
    rig.group.visible = false; holder.remove(rig.group);
    rig.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); } });
    holder.userData.scanReady = true;
  }).catch((e) => {
    console.warn('scan car failed', e);
    holder.userData.scanReady = true;
  });
  return holder;
}

// building collision: spatial hash of footprints
const CELL = 60;
const colGrid = new Map<string, CityItem[]>();
function buildCollision(): void {
  colGrid.clear();
  for (const it of [...cityItems, ...extraColliders]) {
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z;
    const r = Math.hypot(it.w, it.d) / 2;
    for (let gx = Math.floor((cx - r) / CELL); gx <= Math.floor((cx + r) / CELL); gx++)
      for (let gz = Math.floor((cz - r) / CELL); gz <= Math.floor((cz + r) / CELL); gz++) {
        const k = gx + ',' + gz;
        if (!colGrid.has(k)) colGrid.set(k, []);
        colGrid.get(k)!.push(it);
      }
  }
}
function collide(s: DriveState): boolean {
  let hit = false;
  const gx = Math.floor(s.pos.x / CELL), gz = Math.floor(s.pos.z / CELL);
  const seen = new Set<CityItem>();
  for (let ax = gx - 1; ax <= gx + 1; ax++) for (let az = gz - 1; az <= gz + 1; az++) {
    const list = colGrid.get(ax + ',' + az);
    if (!list) continue;
    for (const it of list) {
      if (seen.has(it)) continue;
      seen.add(it);
      const cx = it.bx ?? it.x, cz = it.bz ?? it.z;
      const c = Math.cos(it.rotY), sn = Math.sin(it.rotY);
      const dx = s.pos.x - cx, dz = s.pos.z - cz;
      const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
      const hw = it.w / 2 + 1.3, hd = it.d / 2 + 1.3;
      if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
        const px = hw - Math.abs(lx), pz = hd - Math.abs(lz);
        if (px < pz) { const d = Math.sign(lx || 1) * px; s.pos.x += d * c; s.pos.z += -d * sn; }
        else { const d = Math.sign(lz || 1) * pz; s.pos.x += d * sn; s.pos.z += d * c; }
        hit = true;
      }
    }
  }
  return hit;
}

// The barriers stand 6.9 m from the centre line (inner face about 6.6 m). The whole car is held inside them, not just its middle: a car turning into a wall has its front
// corner out ahead of the centre, and testing only the centre let that corner through the barrier.
const BARRIER_FACE = 6.45;                                   // how far from the centre line any point of the car may get (the inner face is 6.6, with a hand's width spare)
const CAR_HW = 1.0, CAR_HL = 2.35;                           // half width and half length of the Sovereign's body
let barrierIdx = 0;
function corridorAt(P: { x: number; z: number }[], n: number, bi: number, x: number, z: number): { d: number; nx: number; nz: number } {
  let nd = 1e18, nx = 0, nz = 0;
  for (let j = bi - 4; j <= bi + 3; j++) {
    const a = P[(j + n) % n], b = P[(j + 1 + n) % n];
    const tx = b.x - a.x, tz = b.z - a.z, L2 = tx * tx + tz * tz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * tx + (z - a.z) * tz) / L2));
    const qx = a.x + tx * t, qz = a.z + tz * t;
    const d = Math.hypot(x - qx, z - qz);
    if (d < nd) { nd = d; nx = x - qx; nz = z - qz; }
  }
  return { d: nd, nx, nz };
}
function barrierCollide(s: DriveState): boolean {
  const cliff = s.circuitId === 'great_lakes_cliff_raceway';
  const P = cliff ? cliffPathPts : s.circuitId === IND ? industrialPath : s.circuitId === HARB ? harborPath : s.circuitId === CIV ? civicPath : cityPath, n = P.length;
  if (!n) return false;
  // nearest path point near the last one (the path is a closed loop; search a window, fall back to a full scan)
  let best = 1e18, bi = barrierIdx;
  const scan = (from: number, to: number): void => {
    for (let k = from; k <= to; k++) {
      const i = ((barrierIdx + k) % n + n) % n;
      const d = (P[i].x - s.pos.x) ** 2 + (P[i].z - s.pos.z) ** 2;
      if (d < best) { best = d; bi = i; }
    }
  };
  scan(-20, 20);
  if (best > 60 * 60) { best = 1e18; for (let i = 0; i < n; i++) { const d = (P[i].x - s.pos.x) ** 2 + (P[i].z - s.pos.z) ** 2; if (d < best) { best = d; bi = i; } } }
  barrierIdx = bi;
  const site = pitRoad ? pitSites?.get(s.circuitId) : undefined;
  const lane = site && site.near(s.pos.x,s.pos.z,4) ? site.plan : undefined;
  const centre = lane && pitSection(lane,s.pos.x,s.pos.z);
  // the four corners of the car: the one furthest past the barrier face decides how far the car is pushed back
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  let worst = 0, ux = 0, uz = 0;
  for (const [lx, lz] of [[CAR_HW, CAR_HL], [-CAR_HW, CAR_HL], [CAR_HW, -CAR_HL], [-CAR_HW, -CAR_HL]]) {
    const x = s.pos.x + cy * lx + sy * lz, z = s.pos.z - sy * lx + cy * lz;
    const c = corridorAt(P, n, bi, x, z);
    const inTun = cliff && cliffTunnelNear ? cliffTunnelNear(x, z, 14) : false;
    const pit = lane && pitSection(lane,x,z);
    if (pit && centre && (pit.merge || centre.lateral > pit.wall)) {
      const inside = !pit.merge && pit.lateral < pit.wall + 0.35;
      const penetration = inside ? pit.wall + 0.35 - pit.lateral : pit.lateral - pit.outer;
      if (penetration > worst && c.d > 0.001) {
        worst = penetration;
        const sign = inside ? -1 : 1;
        ux = sign*c.nx/c.d; uz = sign*c.nz/c.d;
      }
      continue;
    }
    const over = c.d - (cliff ? (inTun ? 8.05 : 8.05) : BARRIER_FACE);       // cliff raceway: the Armco / Jersey face (in the tunnel: the walkway's kerb, 7.95 m out, the bumper just over it)
    if (over > worst && c.d < 60) { worst = over; ux = c.nx / c.d; uz = c.nz / c.d; }
  }
  if (worst > 0) { wallPush(s, ux, uz, worst); return true; }
  return false;
}
/** off a race (free roam, deliveries, events) the street circuits' concrete barriers are solid from both sides too: a car outside the course is stopped by them
 *  as much as one inside it (it used to drive straight through them). Ironworks and Ironport: blocks centred 6.9 m from the line, 0.55 m thick; where Ironworks
 *  left a block out (beside another leg of its own course) there is nothing to hit */
const freeBarrierIdx: Record<string, number> = {};
function freeRoamBarrierHit(s: DriveState): boolean {
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  for (const [id, P] of [[IND, industrialPath], [HARB, harborPath], [CIV, civicPath], ['ironport_grand_circuit', cityPath]] as [string, { x: number; z: number }[]][]) {
    const n = P.length; if (n < 8) continue;
    let best = 1e18, bi = freeBarrierIdx[id] ?? 0;
    for (let k = -20; k <= 20; k++) { const i = ((bi + k) % n + n) % n, d = (P[i].x - s.pos.x) ** 2 + (P[i].z - s.pos.z) ** 2; if (d < best) { best = d; bi = i; } }
    if (best > 40 * 40) { best = 1e18; for (let i = 0; i < n; i += 2) { const d = (P[i].x - s.pos.x) ** 2 + (P[i].z - s.pos.z) ** 2; if (d < best) { best = d; bi = i; } } }
    freeBarrierIdx[id] = bi;
    if (best > 14 * 14) continue;                                                     // nowhere near this course's barriers
    const B = 6.9, T = 0.3 + 0.05;
    const centre = corridorAt(P, n, bi, s.pos.x, s.pos.z), inside = centre.d < B;
    let worst = 0, ux = 0, uz = 0;
    for (const [lx, lz] of [[CAR_HW, CAR_HL], [-CAR_HW, CAR_HL], [CAR_HW, -CAR_HL], [-CAR_HW, -CAR_HL]]) {
      const x = s.pos.x + cy * lx + sy * lz, z = s.pos.z - sy * lx + cy * lz;
      const c = corridorAt(P, n, bi, x, z); if (c.d < 1e-3) continue;
      const ox = c.nx / c.d, oz = c.nz / c.d;
      if (id === 'ironport_grand_circuit' && cityBarrierGap) {
        // the course's barrier is open where a street crosses it, and stands only at the course's own level (not for a car on a bridge over it or in the trench under it)
        const a = P[(bi - 1 + n) % n], b = P[(bi + 1) % n], tl = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const side = (-(b.z - a.z) / tl) * ox + ((b.x - a.x) / tl) * oz < 0 ? 0 : 1;
        if (cityBarrierGap[side][bi]) continue;
        if (cityBarrierY && Math.abs(s.ps.pos.y - cityBarrierY[bi]) > 3) continue;
      }
      const course = streetCourses.get(id);
      if (course) {
        const a=P[(bi+n-1)%n], b=P[(bi+1)%n];
        const bit = -(b.z-a.z)*ox + (b.x-a.x)*oz < 0 ? 1 : 2;
        if (!(course.railMask[bi] & bit)) continue;
        const deck = id===IND ? industrialYs : id===HARB ? harborYs : civicYs;
        if (deck && Math.abs(s.ps.pos.y-deck[bi])>3) continue;
      }
      // a gap Ironworks left (another leg of the course within 7.6 m of where the block would stand)
      if (id === IND) { const bx = x - ox * (c.d - B), bz = z - oz * (c.d - B); let gap = indCrossings.some((q) => { const dx = bx - q.x, dz = bz - q.z; return Math.abs(dx * q.ax + dz * q.az) < q.along && Math.abs(-dx * q.az + dz * q.ax) < 12; }); for (let j = 0; j < n && !gap; j += 2) { const di = Math.min(Math.abs(j - bi), n - Math.abs(j - bi)); if (di >= 8 && Math.hypot(P[j].x - bx, P[j].z - bz) < 7.6) gap = true; } if (gap) continue; }
      const over = inside ? c.d - (B - T) : (B + T) - c.d;
      if (over > 0 && over < 2 * T + 1.2 && over > worst) { worst = over; ux = inside ? ox : -ox; uz = inside ? oz : -oz; }
    }
    if (worst > 0) { wallPush(s, ux, uz, worst); return true; }
  }
  return false;
}
/** the scenic roads' guardrails are solid on every drive (a car that runs wide on a viaduct or a mountain bend scrapes the rail instead of dropping off) */
let scenicRails: Map<number, RailSeg[]> | null = null;
/** what a car stands on at x,z given the height it is at (groundH with that hint) */
function groundAtHint(x: number, z: number, h: number): number { const g = groundYHint; groundYHint = h; const y = groundH(x, z); groundYHint = g; return y; }
/** a guardrail of the scenic or hidden roads, or of the verges, within 0.7 m of x,z */
function railNear(x: number, z: number): boolean {
  const l = scenicRails?.get((Math.floor(x / 10) + 4096) * 8192 + (Math.floor(z / 10) + 4096));
  return !!l?.some((g) => { const ex = g.bx - g.ax, ez = g.bz - g.az, L2 = ex * ex + ez * ez || 1, t = ((x - g.ax) * ex + (z - g.az) * ez) / L2; return t > -0.05 && t < 1.05 && Math.hypot(g.ax + ex * t - x, g.az + ez * t - z) < 0.7; });
}
const ROAD_HALF: Record<string, number> = { freeway: 10, highway: 6.4, arterial: 7, ramp: 4.2, street: 4.25, rural: 3.6, lane: 2.6, drive: 2 };
/** the roads whose edges the verge and the edge audit look at: every country, rural and scenic road (not the city's kerbed streets, not driveways) and the
 *  circuits on roads of their own (the Superior and the Escarpment are scenic roads, the Grand Circuit city streets) */
function edgeRoads(cls?: string[]): EdgeRoad[] {
  const roads: EdgeRoad[] = (finalRoads ?? []).filter((r) => !r.city && r.cls !== 'drive' && (!cls || cls.includes(r.cls))).map((r) => ({ id: r.id, pts: r.pts, half: r.half ?? ROAD_HALF[r.cls] ?? 3.6, cls: r.id[0] === 's' || r.id[0] === 'h' ? 'scenic' : r.cls, bridges: r.bridges }));
  for (const [id, c] of Object.entries(meta?.circuits ?? {}) as [string, { xz?: number[][] }][]) {
    // not the venues' own tracks: the speedway's banking and the motocross and supercross jumps are built to be what they are (venues carve them)
    if (!c?.xz || c.xz.length < 2 || /superior|escarpment|ironport_grand|speedway|^moto_|_sx$/.test(id) || (cls && !cls.includes('circuit'))) continue;
    // the cliff raceway is laid along its engineered line (the survey points stray up to 14 m off it), 14 m of asphalt; the rally stage is 8 m of gravel
    if (id === 'great_lakes_cliff_raceway' && cliffDesign) { roads.push({ id: 'circuit:' + id, cls: 'circuit', half: TRACK_HALF, pts: cliffDesign.pts.map((q) => [q.x, q.z] as [number, number]) }); continue; }
    roads.push({ id: 'circuit:' + id, cls: 'circuit', half: id === 'pinewood_rally_stage' ? 4 : 6, pts: c.xz.map((q) => [q[0], q[1]] as [number, number]) });
  }
  return roads;
}
const edgeWater = (x: number, z: number): boolean => hAt(x, z) < 1.0 || creekWater(x, z) !== null;
/** the road-edge audit (civil/edgeAudit.ts) over the network as built and the circuits: steps and banks a car that left the road can't climb back over */
function edgeAudit(o: { spacing?: number; examples?: number; cls?: string[] } = {}): Record<string, unknown> {
  const r = auditRoadEdges(edgeRoads(o.cls), { ground: groundAtHint, terrain: (x, z) => meshH(x, z), barrier: (x, z) => worldPhys.wallNear(x, z, 0.6) || railNear(x, z), water: edgeWater, otherRoad: otherRoadAt ?? undefined },
    { spacing: o.spacing ?? 12, examples: o.examples ?? 40 });
  return r as unknown as Record<string, unknown>;
}
/** the verges' gravel (for the surface under a wheel): each section pair's edge line, its direction and outward normal, 8 m cells */
let vergeGravelAt: ((x: number, z: number) => boolean) | null = null;
let vergeStats: Record<string, unknown> | null = null;
/** another road's carriageway (any height) at x,z, every road's line with its half width (built with the verges) */
let otherRoadAt: ((x: number, z: number, id: string) => boolean) | null = null;
/**
 * The verges (civil/roadVerge.ts): wherever a road's pavement stands over the ground beside it, a gravel shoulder and a 1:4 earth slope down to the ground, built
 * as drivable surfaces, so a car that leaves the road drives back up onto it; where the drop is too deep for a slope, a solid guardrail. Planned from the
 * world as built, so it runs once every road deck is in (after the boot layers settle).
 */
async function buildVerges(): Promise<void> {
  if (!finalRoads || vergeStats) return;
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('noverge')) { vergeStats = { off: true }; return; }   // review: the edge audit without the verges
  vergeStats = { building: true };
  const t0 = performance.now();
  const roads = edgeRoads();
  // every road's carriageway (the city's too), for "a verge never covers another road"
  const C = 16, segs = new Map<number, number[]>(), segList: { id: string; ax: number; az: number; bx: number; bz: number; half: number }[] = [];
  const addLine = (id: string, pts: number[][], half: number): void => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const g = { id, ax: pts[i][0], az: pts[i][1], bx: pts[i + 1][0], bz: pts[i + 1][1], half }, gi = segList.push(g) - 1;
      for (let cx = Math.floor((Math.min(g.ax, g.bx) - half) / C); cx <= Math.floor((Math.max(g.ax, g.bx) + half) / C); cx++) for (let cz = Math.floor((Math.min(g.az, g.bz) - half) / C); cz <= Math.floor((Math.max(g.az, g.bz) + half) / C); cz++) { const k = cx * 65536 + cz; let a = segs.get(k); if (!a) { a = []; segs.set(k, a); } a.push(gi); }
    }
  };
  for (const r of roads) addLine(r.id, r.pts, r.half);
  for (const r of finalRoads) if (r.city) addLine(r.id, r.pts, r.half ?? ROAD_HALF[r.cls] ?? 4.25);
  const otherRoad = otherRoadAt = (x: number, z: number, id: string): boolean => {
    for (const gi of segs.get(Math.floor(x / C) * 65536 + Math.floor(z / C)) ?? []) {
      const g = segList[gi]; if (g.id === id) continue;
      const ex = g.bx - g.ax, ez = g.bz - g.az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - g.ax) * ex + (z - g.az) * ez) / L2));
      if (Math.hypot(g.ax + ex * t - x, g.az + ez * t - z) < g.half + 0.3) return true;
    }
    return false;
  };
  // planned a few hundred roads at a time, a frame apart, so the menu stays live while it runs
  const probe = { ground: groundAtHint, terrain: (x: number, z: number) => meshH(x, z), water: edgeWater, barrier: (x: number, z: number) => worldPhys.wallNear(x, z, 0.6) || railNear(x, z), otherRoad };
  const plan: ReturnType<typeof planVerges> = { runs: [], rails: [], stats: { stations: 0, verged: 0, flush: 0, railed: 0, held: 0, meanRun: 0, maxDrop: 0 } };
  let busy = 0, runM = 0;
  for (let i = 0; i < roads.length; i += 60) {
    const t = performance.now(), part = planVerges(roads.slice(i, i + 60), probe);
    plan.runs.push(...part.runs); plan.rails.push(...part.rails);
    for (const k of ['stations', 'verged', 'flush', 'railed', 'held'] as const) plan.stats[k] += part.stats[k];
    for (const [k, n] of Object.entries(part.stats.why ?? {})) (plan.stats.why ??= {})[k] = (plan.stats.why[k] ?? 0) + n;
    runM += part.stats.meanRun * part.stats.verged; plan.stats.maxDrop = Math.max(plan.stats.maxDrop, part.stats.maxDrop);
    busy += performance.now() - t;
    await new Promise((r) => setTimeout(r, 0));
  }
  plan.stats.meanRun = plan.stats.verged ? Math.round(runM / plan.stats.verged * 10) / 10 : 0;
  // the meshes: the gravel (edge to gravel end) and the earth slope (gravel end to toe), one pair per 1 km tile so the far ones are culled
  const T = 1024, tiles = new Map<number, { g: number[]; s: number[] }>();
  const gravelIdx = new Map<number, number[]>(), gravelSegs: number[] = [];   // ex, ez, along x, along z, length, out x, out z
  for (const run of plan.runs) {
    for (let i = 0; i + 1 < run.secs.length; i++) {
      const a = run.secs[i], b = run.secs[i + 1];
      if (Math.hypot(b.e[0] - a.e[0], b.e[2] - a.e[2]) > 6) continue;        // a gap in the run (a junction mouth between): no quad across it
      const key = Math.floor(a.e[0] / T) * 65536 + Math.floor(a.e[2] / T);
      let tl = tiles.get(key); if (!tl) { tl = { g: [], s: [] }; tiles.set(key, tl); }
      // wound so the faces point up on either side of the road
      const quad = (out: number[], p: number[], q: number[], r2: number[], t2: number[]): void => {
        if (run.side === 1) out.push(...p, ...q, ...r2, ...q, ...t2, ...r2); else out.push(...p, ...r2, ...q, ...q, ...r2, ...t2);
      };
      quad(tl.g, a.e, a.g, b.e, b.g);
      quad(tl.s, a.g, a.t, b.g, b.t);
      const ax = b.e[0] - a.e[0], az = b.e[2] - a.e[2], L = Math.hypot(ax, az) || 1, ox = a.g[0] - a.e[0], oz = a.g[2] - a.e[2], OL = Math.hypot(ox, oz) || 1;
      const si = gravelSegs.length / 7; gravelSegs.push(a.e[0], a.e[2], ax / L, az / L, L, ox / OL, oz / OL);
      for (let cx = Math.floor((Math.min(a.e[0], b.g[0]) - 2) / 8); cx <= Math.floor((Math.max(a.e[0], b.g[0]) + 2) / 8); cx++) for (let cz = Math.floor((Math.min(a.e[2], b.g[2]) - 2) / 8); cz <= Math.floor((Math.max(a.e[2], b.g[2]) + 2) / 8); cz++) { const k = cx * 65536 + cz; let l = gravelIdx.get(k); if (!l) { l = []; gravelIdx.set(k, l); } l.push(si); }
    }
  }
  const group = new THREE.Group(); group.name = 'road-verges';
  // the colours ride on the vertices: the weather darkens every drive surface's material colour (wet roads), and a colour there would be lost
  const vergeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const tint = { 'verge-gravel': new THREE.Color(0x8b8274), 'verge-slope': new THREE.Color(0x5b6438) };
  const surfaces: THREE.Mesh[] = [];
  for (const tl of tiles.values()) for (const [arr, nm] of [[tl.g, 'verge-gravel'], [tl.s, 'verge-slope']] as const) {
    if (!arr.length) continue;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const col = new Float32Array(arr.length), c = tint[nm];
    for (let i = 0; i < col.length; i += 3) { col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(geo, vergeMat); m.name = nm; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
    group.add(m); surfaces.push(m);
  }
  // the rails where a slope can't reach the ground: a W-beam on posts, solid to the car
  // laid like every road's rail (civil/guardrail.ts): stopped at another road, each run ending in a flared, buried terminal
  const railSegs: RailSeg[] = [], rInside = railRoadIndex();
  vergeRailRuns = [];
  for (const R of plan.rails) {
    // the street circuits stand behind their own concrete barriers (6.9 m out, held by the course's corridor physics, so the planner can't see them): a
    // W-beam inside them is a second wall, and it ran straight across every road that crosses the course
    if (R.road === 'circuit:' + IND || R.road === 'circuit:' + HARB || R.road === 'circuit:' + CIV) continue;
    const line = R.pts.map(([x, y, z], i) => ({ x: x + R.out[i][0] * 0.45, y, z: z + R.out[i][1] * 0.45, ox: R.out[i][0], oz: R.out[i][1] }));
    for (const run of layRailRuns(line, line.map(() => true), { inside: rInside, self: R.road, minPts: 4 })) {
      vergeRailRuns.push({ road: R.road, pts: run });
      for (let i = 0; i + 1 < run.length; i++) {
        const a = run[i], b = run[i + 1], hm = Math.min(a.h, b.h), L = Math.hypot(b.x - a.x, b.z - a.z);
        if (hm < 0.5 || L < 0.05) continue;                                       // over the terminal the rail is down at the ground: a car rides over it
        const y = (a.y + b.y) / 2;
        worldPhys.addSolidBox((a.x + b.x) / 2, (a.z + b.z) / 2, 0.18, L / 2 + 0.05, Math.atan2(b.x - a.x, b.z - a.z), 'wall', y - 0.6, y + 1.1);
        railSegs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, y, ox: a.ox ?? 0, oz: a.oz ?? 0, h: hm });
      }
    }
  }
  {
    const steel = new THREE.MeshStandardMaterial({ color: 0xb9bdc2, roughness: 0.45, metalness: 0.7 });
    const m = railMeshes(vergeRailRuns.map((r) => r.pts), steel);
    if (m) { m[0].name = 'verge-rails'; m[1].name = 'verge-rail-posts'; group.add(...m); }
  }
  // the verge rails count as rails for the audit and hold the car like the scenic roads' (railPenetration)
  if (railSegs.length) { railList.push(...railSegs); scenicRails = railIndex(railList); }
  if (import.meta.env.DEV) Object.assign(window, { __vergePlan: plan, __vergeAt: (id: string, cx: number, cz: number, nx: number, nz: number, yc: number) => { const r = roads.find((q) => q.id === id); return r ? vergeSection(r, probe, cx, cz, nx, nz, yc) : null; } });   // review hooks
  furnitureGroup.add(group);
  driveSurfaces.push(...surfaces);
  surfGrid = null;
  scheduleCullerReindex();
  vergeGravelAt = (x, z) => {
    const l = gravelIdx.get(Math.floor(x / 8) * 65536 + Math.floor(z / 8)); if (!l) return false;
    for (const si of l) {
      const o = si * 7, dx = x - gravelSegs[o], dz = z - gravelSegs[o + 1], al = dx * gravelSegs[o + 2] + dz * gravelSegs[o + 3], lat = dx * gravelSegs[o + 5] + dz * gravelSegs[o + 6];
      if (al >= -0.2 && al <= gravelSegs[o + 4] + 0.2 && lat >= -0.05 && lat <= 1.75) return true;
    }
    return false;
  };
  vergeStats = { ...plan.stats, runs: plan.runs.length, rails: plan.rails.length, railM: Math.round(railSegs.reduce((a, g) => a + Math.hypot(g.bx - g.ax, g.bz - g.az), 0)), planMs: Math.round(busy), ms: Math.round(performance.now() - t0) };
  console.log('road verges', JSON.stringify(vergeStats));
  if (DEV_Q?.get('curvesigns') !== '0') try { buildCurveSigns(); } catch (e) { console.warn('curve signs failed', e); }
  resetRoadFoot();                                                                    // the verges' gravel is road too: nothing grows on it
}
// ---------- sharp curves signed (civil/curveSigns.ts) ----------
// Every country, scenic and hidden road (the Superior and Escarpment circuits are scenic roads): a curve under its design speed's radius gets a warning
// sign with an advisory speed plate ahead of it each way and chevrons on its outside; where the outside drops away and no rail holds it, a guardrail
// with terminals goes along the shoulder; a tight bend with a flat outside gets its run-off widened with gravel.
let sharpCurves: SharpCurve[] = [], curveSignStats: Record<string, unknown> | null = null;
let runoffAt: ((x: number, z: number) => boolean) | null = null;
const CURVE_DROP = 2;                                                                // metres the land 8 m past the edge lies below the road before a barrier is due
let curveInside: InsideRoad | null = null;
function curveDrop(r: { id: string; half: number }, x: number, z: number, nx: number, nz: number): number {
  const yc = groundH(x, z);
  // the outside here is another road (a junction's mouth on the bend): a road, not a drop, and no rail can cross it
  curveInside ??= railRoadIndex(true);
  for (const d of [1.5, 4]) { const o = curveInside(x + nx * (r.half + d), z + nz * (r.half + d), yc, 0.3); if (o && o !== r.id) return 0; }
  return yc - meshH(x + nx * (r.half + 8), z + nz * (r.half + 8));
}
function curveHeld(r: { half: number }, x: number, z: number, nx: number, nz: number): boolean {
  for (const d of [0.6, 1.2, 2, 3, 4.5, 6]) { const px = x + nx * (r.half + d), pz = z + nz * (r.half + d); if (railNear(px, pz) || worldPhys.wallNear(px, pz, 0.6)) return true; }
  return false;
}
function buildCurveSigns(): void {
  if (!finalRoads) return;
  const t0 = performance.now();
  const roads = edgeRoads().filter((r) => /^[ksh]\d/.test(r.id));
  const byId = new Map(roads.map((r) => [r.id, r]));
  const inside = curveInside = railRoadIndex(true);
  const clearAt = (id: string) => (x: number, z: number): boolean => { if (hAt(x, z) < 2) return false; const o = inside(x, z, groundH(x, z), 0.4); return !o || o === id; };
  sharpCurves = [];
  for (const r of roads) sharpCurves.push(...planCurveSigns([{ id: r.id, pts: r.pts, half: r.half, cls: r.cls }], { clearAt: clearAt(r.id) }));
  // the barrier: the outside where the land falls away and nothing holds a car yet, a W-beam at the shoulder's edge, laid like every rail
  const group = new THREE.Group(); group.name = 'curve-works';
  const railSegs: RailSeg[] = [];
  curveRailRuns = [];
  let railed = 0;
  for (const c of sharpCurves) {
    const r = byId.get(c.road)!;
    // the same rule as the audit: a bend whose outside drops away over a fifth of it, held over less than 70% of the drops
    const drop = c.outside.map((q) => curveDrop(r, q.x, q.z, q.nx, q.nz) > CURVE_DROP), held = c.outside.map((q, k) => drop[k] && curveHeld(r, q.x, q.z, q.nx, q.nz));
    const nd = drop.filter(Boolean).length;
    if (nd < Math.max(2, c.outside.length * 0.2) || held.filter(Boolean).length >= nd * 0.7) continue;
    // the rail along every unheld drop, run on two posts past each end (its terminal) and over gaps of two posts or less (one rail, not a dotted one)
    const on = c.outside.map((_, k) => { for (let d = -2; d <= 2; d++) { const q = k + d; if (q >= 0 && q < drop.length && drop[q] && !held[q]) return true; } return false; });
    const line = c.outside.map((q) => { const x = q.x + q.nx * (r.half + 0.9), z = q.z + q.nz * (r.half + 0.9); return { x, y: groundAtHint(x, z, groundH(q.x, q.z)), z, ox: q.nx, oz: q.nz }; });
    for (const run of layRailRuns(line, on, { inside, self: c.road, minPts: 4 })) {
      curveRailRuns.push({ road: c.road, pts: run }); railed++;
      for (let i = 0; i + 1 < run.length; i++) {
        const a = run[i], b = run[i + 1], hm = Math.min(a.h, b.h), L = Math.hypot(b.x - a.x, b.z - a.z);
        if (hm < 0.5 || L < 0.05) continue;
        const y = (a.y + b.y) / 2;
        worldPhys.addSolidBox((a.x + b.x) / 2, (a.z + b.z) / 2, 0.18, L / 2 + 0.05, Math.atan2(b.x - a.x, b.z - a.z), 'wall', y - 0.6, y + 1.1);
        railSegs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, y, ox: a.ox ?? 0, oz: a.oz ?? 0, h: hm });
      }
    }
  }
  if (curveRailRuns.length) {
    const m = railMeshes(curveRailRuns.map((r) => r.pts), new THREE.MeshStandardMaterial({ color: 0xb9bdc2, roughness: 0.45, metalness: 0.7 }));
    if (m) { m[0].name = 'curve-rails'; m[1].name = 'curve-rail-posts'; group.add(...m); }
  }
  if (railSegs.length) { railList.push(...railSegs); scenicRails = railIndex(railList); }
  // the run-off: a tight bend (35 mph or under) whose outside is flat gets 4 m of gravel past the shoulder, graded to the land
  const runSegs: number[] = [], runIdx = new Map<number, number[]>(), RUN_W = 4;
  const pos: number[] = [], col: number[] = [], ind: number[] = [];
  let runoffs = 0;
  for (const c of sharpCurves) {
    if (c.advisoryMph > 35) continue;
    const r = byId.get(c.road)!;
    if (c.outside.some((q) => Math.abs(curveDrop(r, q.x, q.z, q.nx, q.nz)) > 0.8 || curveHeld(r, q.x, q.z, q.nx, q.nz))) continue;
    if (c.outside.some((q) => [1, 2.5, 4.2].some((d) => { const o = inside(q.x + q.nx * (r.half + d), q.z + q.nz * (r.half + d), groundH(q.x, q.z), 0.3); return !!o && o !== c.road; }))) continue;   // no gravel over a side road's mouth
    runoffs++;
    const base = pos.length / 3;
    c.outside.forEach((q, k) => {
      for (const d of [r.half + 0.2, r.half + 0.2 + RUN_W]) { const x = q.x + q.nx * d, z = q.z + q.nz * d; pos.push(x, Math.max(meshH(x, z), groundAtHint(x, z, groundH(q.x, q.z)) - 0.05) + 0.04, z); const v = 0.42 + ((k * 7 + d) % 3) * 0.02; col.push(v * 1.02, v, v * 0.93); }
      if (k > 0) { const a = base + (k - 1) * 2; ind.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      if (k > 0) {
        const p0 = c.outside[k - 1], si = runSegs.length;
        runSegs.push(p0.x, p0.z, q.x, q.z, p0.nx, p0.nz, r.half);
        for (let cx = Math.floor((Math.min(p0.x, q.x) - 12) / 16); cx <= Math.floor((Math.max(p0.x, q.x) + 12) / 16); cx++) for (let cz = Math.floor((Math.min(p0.z, q.z) - 12) / 16); cz <= Math.floor((Math.max(p0.z, q.z) + 12) / 16); cz++) { const kk = cx * 65536 + cz; const l = runIdx.get(kk); if (l) l.push(si); else runIdx.set(kk, [si]); }
      }
    });
  }
  if (ind.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ind); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.name = 'curve-runoff'; m.receiveShadow = true; group.add(m);
  }
  runoffAt = runSegs.length ? (x, z) => {
    for (const si of runIdx.get(Math.floor(x / 16) * 65536 + Math.floor(z / 16)) ?? []) {
      const ax = runSegs[si], az = runSegs[si + 1], ex = runSegs[si + 2] - ax, ez = runSegs[si + 3] - az, L2 = ex * ex + ez * ez || 1, t = ((x - ax) * ex + (z - az) * ez) / L2;
      if (t < -0.05 || t > 1.05) continue;
      const lat = (x - ax - ex * t) * runSegs[si + 4] + (z - az - ez * t) * runSegs[si + 5], half = runSegs[si + 6];
      if (lat >= half + 0.1 && lat <= half + 0.3 + RUN_W) return true;
    }
    return false;
  } : null;
  // the signs, on the ground where they stand, and knocked down by a car
  const placed: PlacedSign[] = [];
  for (const c of sharpCurves) for (const sg of c.signs) placed.push({ ...sg, y: groundH(sg.x, sg.z) });
  if (placed.length) {
    const sm = curveSignMeshes(placed);
    group.add(sm.group);
    placed.forEach((sg, i) => { if (sg.kind !== 'plate') worldPhys.addBreakable(sg.x, sg.y, sg.z, 'sign', 0.35, () => sm.hide(i)); });
  }
  furnitureGroup.add(group);
  scheduleCullerReindex();
  const audit = curveAudit(0);
  curveSignStats = { curves: sharpCurves.length, signs: placed.length, rails: railed, runoffs, ms: Math.round(performance.now() - t0), ...audit };
  console.log('curve signs', JSON.stringify(curveSignStats));
}
function curveAudit(examples = 12): Record<string, unknown> {
  const byId = new Map(edgeRoads().map((r) => [r.id, r]));
  const out = { curves: sharpCurves.length, hairpins: 0, missingSigns: 0, needBarrier: 0, missingBarrier: 0, runoff: 0, examples: [] as unknown[] };
  for (const c of sharpCurves) {
    const r = byId.get(c.road); if (!r) continue;
    const one = auditCurves([c], { dropMin: CURVE_DROP, examples, dropAt: (x, z, nx, nz) => curveDrop(r, x, z, nx, nz), heldAt: (x, z, nx, nz) => curveHeld(r, x, z, nx, nz) });
    out.hairpins += one.hairpins; out.missingSigns += one.missingSigns; out.needBarrier += one.needBarrier; out.missingBarrier += one.missingBarrier;
    if (c.outside.some((q) => runoffAt?.(q.x + q.nx * (r.half + 2), q.z + q.nz * (r.half + 2)))) out.runoff++;
    if (out.examples.length < examples) out.examples.push(...one.examples.slice(0, examples - out.examples.length));
  }
  return out;
}
function scenicRailHit(s: DriveState): boolean {
  if (!scenicRails) return false;
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  let worst = 0, ux = 0, uz = 0;
  for (const [lx, lz] of [[CAR_HW, CAR_HL], [-CAR_HW, CAR_HL], [CAR_HW, -CAR_HL], [-CAR_HW, -CAR_HL]]) {
    const r = railPenetration(scenicRails, s.pos.x + cy * lx + sy * lz, s.ps.pos.y, s.pos.z - sy * lx + cy * lz);
    if (r.d > worst) { worst = r.d; ux = r.ox; uz = r.oz; }
  }
  if (worst > 0) { wallPush(s, ux, uz, worst); return true; }
  return false;
}
/** push the car back from a wall it is `worst` metres into ((ux, uz) points into the wall), play wall crash/scrape SFX, and take away the speed going into it */
function wallPush(s: DriveState, ux: number, uz: number, worst: number): void {
  {
    s.pos.x -= ux * worst;
    s.pos.z -= uz * worst;
    // A wall takes away the speed going INTO it and keeps the speed ALONG it, and it turns the car's nose toward the wall's direction: the car scrapes along and out of the
    // corner. (It used to cut the car's speed by a third of the way to a stop on every frame in contact and kick the sideways speed back, so a car that hit a corner nose-on
    // stayed pinned there with its wheels pointed at the wall.)
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
    let vx = fx * s.sp + rx * s.lat, vz = fz * s.sp + rz * s.lat;
    const into = vx * ux + vz * uz;                     // speed towards the wall (positive: going into it)
    const speedMag = Math.hypot(vx, vz);
    if (into > 2.4) {
      gameAudio.playCollision('wall', Math.min(1, into / 18));
    } else if (speedMag > 3.0) {
      gameAudio.playCollision('scrape', Math.min(0.85, speedMag / 26));
    }
    const simHit = into > 3 && playerDrive().model === 'simulation';
    if (into > 0) { const e = simHit ? 0.03 : 0.12; vx -= (1 + e) * into * ux; vz -= (1 + e) * into * uz; }   // simulation: the crush soaks the bounce
    const along = simHit ? 1 - Math.min(0.5, into * 0.028) : 0.985;              // simulation: a hard hit grinds off the speed along the wall too
    vx *= along; vz *= along;                           // scrape friction along the wall
    // turn the nose toward the wall's direction (whichever way along it the car was already going)
    let tx = -uz, tz = ux; if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
    if (fx * ux + fz * uz > 0.15) {                     // the nose points into the wall
      const want = Math.atan2(tx, tz); let d = want - s.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      s.yaw += d * 0.14;
    }
    const nfx = Math.sin(s.yaw), nfz = Math.cos(s.yaw);
    s.sp = vx * nfx + vz * nfz; s.lat = vx * Math.cos(s.yaw) - vz * Math.sin(s.yaw);
  }
}

// ---------- garage: run tracking, medals, payouts and the courier mode ----------
let runTracker: RunTracker | null = null, stagePath: PathProgress | null = null, stageFinished = false, lastLapCount = 0, raceStartLaps = 0, lastCompLap = 1, raceClockStart = 0, delivery: DeliveryGame | null = null;
let runGen = 0;
interface VictoryCineState { active: boolean; elapsed: number; circuitId: string; dismissUi: (() => void) | null }
let victoryCine: VictoryCineState | null = null;
const CLOSED_CIRCUITS = new Set([
  'ironport_grand_circuit',
  'ironworks_industrial_circuit',
  'harbor_district_circuit',
  'civic_riverfront_circuit',
  'great_lakes_cliff_raceway',
  'superior_range_circuit',
  'escarpment_circuit',
]);
const RUN_NAMES: Record<string, string> = {
  ironport_grand_circuit: 'Ironport Grand Circuit',
  great_lakes_cliff_raceway: 'Great Lakes Cliff Raceway',
  pinewood_rally_stage: 'Pinewood Rally Stage',
  ironworks_industrial_circuit: 'Ironworks Industrial Circuit',
  harbor_district_circuit: 'Harbor District Circuit',
  civic_riverfront_circuit: 'Civic Riverfront Circuit',
  superior_range_circuit: 'Superior Range Circuit',
  escarpment_circuit: 'Escarpment Circuit',
};
let courierSpots: ReturnType<typeof makeSpots> | null = null;
function deliverySpots(): ReturnType<typeof makeSpots> {
  if (!courierSpots) courierSpots = makeSpots([meta.coastal_highway.xz.map((p) => ({ x: p[0], z: p[1] })), ...streetRuns.map((r) => r.p.map((p) => ({ x: p[0], z: p[1] })))]);
  return courierSpots;
}
let competition: CompetitionEngine | null = null;
let trafficMgr: TrafficManager | null = null;
let challengeMgr: OpenWorldChallengeManager | null = null;
let pursuitMode: CopsAndRobbersMode | null = null;
const onlineSession = new OnlineSessionManager((text) => { msg.textContent = text; });
if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) (window as unknown as Record<string, unknown>).__fhOnline = onlineSession; // dev servers only: inspect the online session from the console / lab scripts
const socialHud = new ApexSocialHud({
  session: onlineSession,
  apiBase: new URLSearchParams(location.search).get('api') ?? '',
  onOpenHub: () => launchOnlineHub(onlineSession.mode === 'persistent_world' ? 'world' : 'race'),
});
(window as unknown as { apexSocialHud: ApexSocialHud }).apexSocialHud = socialHud;
const remoteGroup = new THREE.Group();
remoteGroup.name = 'remote-cars';
scene.add(remoteGroup);
const spatialCuller = new SpatialCuller();
const aiGroup = new THREE.Group();
aiGroup.name = 'ai-cars';
const trafficGroup = new THREE.Group();
trafficGroup.name = 'traffic-cars';
scene.add(aiGroup, trafficGroup);
let aiMeshes: THREE.Group[] = [];
let trafficMeshes: THREE.Group[] = [];

function makePlayerNameTag(name: string): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = 384; c.height = 72;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(14,4,26,0.78)';
  g.strokeStyle = 'rgba(0,218,243,0.85)';
  g.lineWidth = 3;
  g.beginPath(); g.roundRect(8, 10, 368, 52, 26); g.fill(); g.stroke();
  g.fillStyle = '#00DAF3'; g.beginPath(); g.arc(34, 36, 7, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffffff'; g.font = '800 26px Outfit, Inter, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText(name.slice(0, 18), 54, 37);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false }));
  sp.scale.set(3.4, 0.64, 1);
  sp.position.set(0, 2.35, 0);
  sp.renderOrder = 10;
  return sp;
}
function makeTrafficOrAiCarMesh(paintHex: number | string, variant: RivalCarVariant | number = 0): THREE.Group {
  return makeRivalCar(paintHex, variant);
}

function clearVictoryCine(): void {
  if (!victoryCine) return;
  victoryCine.dismissUi?.();
  victoryCine = null;
}
function teardownRun(): void {
  runGen++;
  saltMineRt?.stop();
  clearVictoryCine();
  if (delivery) { const d = delivery; delivery = null; d.quit(); d.dispose(); }
  if (pursuitMode) { scene.remove(pursuitMode.group); pursuitMode = null; }
  pursuitHudEl.style.display = 'none';
  runTracker = null; stagePath = null; stageFinished = false; lastCompLap = 1; raceClockStart = 0;
  competition = null; trafficMgr = null; challengeMgr = null;
  aiGroup.clear(); trafficGroup.clear();
  aiMeshes = []; trafficMeshes = [];
  endVenueRun();
  fishing.stop(); interiors?.exit(); hoops?.stop(); mountainsInst?.stop(); skateInst?.stop(); if (hunt.active) { hunt.setAiming(false, camera, huntFovBase || camera.fov); hunt.stop(); } walker.mesh.scale.y = 1; walker.leave(); walker.blend.cancel(); pendingWalk = false;   // no camera blend from the last drive's pose: it waited out the next race's intro and swept the countdown's first shot in from across the map
  air?.abort(groundH);
  msg.style.display = 'none'; msg.textContent = ''; flightHud.update(null, false);
  satnavUi?.clear(); racingHud.setGpsRoute([], null);
}

// ---------- motorsport venues: their events, the world vehicle types, the derby and truck-pull minigames ----------
// free roam drives the vehicle type picked on the map (or with V at a standstill); venue events bring their own (motorbikes to motocross and supercross,
// the monster truck to the pull, a garage car to the oval and the derby)
let freeVehicle: VehicleKind = ((): VehicleKind => { try { const v = localStorage.getItem('apex.vehicle'); return v === 'moto' || v === 'street' || v === 'monster' ? v : 'car'; } catch { return 'car'; } })();
let driveVehicle: VehicleKind = 'car';
let nextVehicle: VehicleKind | null = null;                                          // set by a venue event for the drive it starts
let pendingVenue: { ev: VenueEvent; derby?: DerbyGame } | null = null;
interface VenueRun {
  ev: VenueEvent; derby?: DerbyGame; meshes: THREE.Group[]; pull?: TruckPull; done: boolean; doneAt: number; laser?: LaserFx;
  /** physics derby: each car's foldable meshes (index = car id; the player's is its kit shell), the shrapnel and torn panels */
  crush?: (Crushable | null)[]; shards?: ShrapnelView;
}
/** the derby's rigid-body cars, crush and shrapnel (destruction/); ?derbyphys=0 falls back to the old kinematic derby */
function derbyPhysOpts(): import('./destruction/derbyPhysics').PhysOpts | null {
  try { if (new URLSearchParams(location.search).get('derbyphys') === '0') return null; } catch { /* no location */ }
  return { ground: groundH, player: { halfW: CAR_HW * 0.93, halfL: CAR_HL, m: 1550, height: 1.3 }, wallTop: 1.3, shards: perfTier === 'low' ? 140 : 240 };
}
let venueRun: VenueRun | null = null;
const venueHud = document.createElement('div');
venueHud.style.cssText = 'position:fixed;left:50%;top:18px;transform:translateX(-50%);display:none;padding:10px 20px;border-radius:999px;background:rgba(20,0,28,.72);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,.14);color:#fff;font:600 13px Outfit,sans-serif;letter-spacing:.08em;pointer-events:none;z-index:30;white-space:nowrap';
document.body.appendChild(venueHud);
let vehicleCardSub: HTMLElement | null = null;
function setFreeVehicle(v: VehicleKind): void {
  freeVehicle = v;
  try { localStorage.setItem('apex.vehicle', v); } catch { /* storage blocked */ }
  if (vehicleCardSub) vehicleCardSub.textContent = `Free roam in: ${VEHICLE_LABEL[v]} · click to change · V while stopped`;
}
/** the venue event cards on the map screen (after the venues are built) */
function venueEventsReady(): void {
  if (!venues) return;
  vehicleCardSub = addMenuCard('VEHICLE TYPE', 'Car · Motorbike · Street motorcycle · Monster truck', '', '#b18cff', () => { const order: VehicleKind[] = ['car', 'moto', 'street', 'monster']; setFreeVehicle(order[(order.indexOf(freeVehicle) + 1) % order.length]); });
  setFreeVehicle(freeVehicle);
  for (const ev of venues.events()) addMenuCard(ev.tag, ev.name, ev.sub, ev.color, () => openVenueBrief(ev), ev.at);
}
function openVenueBrief(ev: VenueEvent): void {
  preset('overview', true);
  const c = ev.circuit ? meta.circuits[ev.circuit] : null;
  const at = c ? centroid(c) : new THREE.Vector3(ev.at.x, 0, ev.at.z);
  const hh = c ? (ev.vehicle === 'moto' && ev.kind === 'race' && !ev.circuit?.endsWith('_sx') ? 1600 : ev.circuit?.endsWith('_sx') ? 700 : 2600) : 700;
  look(new THREE.Vector3(at.x - hh * 0.3, hh, at.z + hh * 0.62), at);
  briefEl.style.borderColor = ev.color + '88';
  briefEl.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><span style="width:8px;height:8px;border-radius:50%;background:${ev.color};box-shadow:0 0 10px ${ev.color}"></span><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:${ev.color}">${ev.tag}</span></div>
    <div style="font:800 26px Outfit,sans-serif;margin:4px 0 12px">${esc(ev.name)}</div>
    ${ev.lines.map((l) => `<div style="font:400 13px Inter,sans-serif;color:rgba(255,255,255,.78);margin:4px 0">${esc(l)}</div>`).join('')}
    <div style="font:600 12px Inter,sans-serif;color:${ev.color};margin:10px 0 0">Vehicle: ${VEHICLE_LABEL[ev.vehicle]}</div>
    <div style="font:400 12px Inter,sans-serif;color:rgba(208,188,255,.8);margin:10px 0 18px">${esc(ev.blurb)}</div>
    <div style="display:flex;gap:10px"><button id="briefGo" style="height:50px;padding:0 32px;background:#FF8C00;color:#14001c;border:0;border-radius:999px;font:800 14px Outfit,sans-serif;letter-spacing:.2em;cursor:pointer;box-shadow:0 0 24px rgba(255,140,0,.45)">START</button>
    <button id="briefBack" style="height:50px;padding:0 24px;background:rgba(255,255,255,.06);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:999px;font:600 12px Outfit,sans-serif;letter-spacing:.18em;cursor:pointer">BACK</button></div>`;
  briefEl.style.display = 'block';
  (document.getElementById('briefGo') as HTMLElement).onclick = () => { hideBrief(); startVenueEvent(ev); };
  (document.getElementById('briefBack') as HTMLElement).onclick = () => preset('overview');
}
function startVenueEvent(ev: VenueEvent): void {
  if (!venues) return;
  nextVehicle = ev.vehicle;
  if (ev.kind === 'race' && ev.circuit) { introFormatNext = 'festival'; introEventNext = { tag: ev.tag, name: ev.name, lines: [ev.sub] }; startDrive(ev.circuit); return; }   // broadcast intro: event races get the radio show
  if (ev.kind === 'derby') {
    const D = venues.bowl(ev.venue); if (!D) return;
    const arena = { cx: D.spec.x, cz: D.spec.z, rot: D.spec.rot, hw: D.hw, hd: D.hd, r: D.r }, seed = (Date.now() % 100000) + 1;
    const g = ev.derbyMode ? new LaserTagGame(arena, 7, seed, { teams: ev.derbyMode === 'laserTeams' }) : new DerbyGame(arena, 7, seed, 240, derbyPhysOpts());
    const me = g.player;
    freeSpawn = { p: [me.x, me.z], q: [me.x + Math.sin(me.yaw) * 5, me.z + Math.cos(me.yaw) * 5] };
    pendingVenue = { ev, derby: g };
  } else {
    const s = venues.pullStart(); if (!s) return;
    freeSpawn = { p: [s.x, s.z], q: [s.x + s.dir.x * 5, s.z + s.dir.z * 5] };
    pendingVenue = { ev };
  }
  startDrive('free');
}
/** a world vehicle (motorbike, monster truck) as the player's car */
function makeWorldCar(id: string): THREE.Group {
  const kind = id.slice(6) as Exclude<VehicleKind, 'car'>;
  const holder = new THREE.Group(); holder.name = 'player-car';
  const rig = makeWorldRig(kind, kind === 'moto' ? 0xff6a00 : kind === 'street' ? 0x1f4d34 : 0x2a8f3a);
  holder.add(rig.group);
  holder.userData.carId = id; holder.userData.scanReady = true; holder.userData.update = rig.update;
  return holder;
}
/** V at a standstill in free roam: the next vehicle type, swapped in where the car stands */
function cycleVehicle(): void {
  if (!driving || driving.circuitId !== 'free' || venueRun || pursuitMode || delivery || driving.ps.speedMps > 3) return;
  const order: VehicleKind[] = ['car', 'moto', 'street', 'monster'];
  setFreeVehicle(order[(order.indexOf(driveVehicle) + 1) % order.length]);
  driveVehicle = freeVehicle;
  applyActiveCar();
  if (driveVehicle !== 'car') SOV_SPEC = worldVehicleSpec(driveVehicle);
  scene.remove(driving.car);
  const car = makeCar(driveVehicle !== 'car' ? 'world:' + driveVehicle : activeCarId());
  scene.add(car); driving.car = car;
  const ps = driving.ps; driving.ps = createCarState(ps.pos.x, ps.pos.y + 0.3, ps.pos.z, ps.yaw);
  showBanner(VEHICLE_LABEL[driveVehicle].toUpperCase(), '', 1400);
}
// the derby rivals: the battered derby car built from Kenne's sheet (games/apex/vehicles/derby03, the car pipeline's high-quality path), each
// tinted toward its own paint so the field reads apart, on plain wheels where the model's were cut out. Loaded at boot; until then (or if it
// fails) the rivals are the usual AI cars.
let derbyCarModel: VehicleModel | null = null;
void loadVehicleModel('derby03').then((m) => { derbyCarModel = m; });
const derbyTyreGeo = new THREE.CylinderGeometry(1, 1, 1, 18), derbyTyreMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }), derbyRimMat = new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 0.5, metalness: 0.6 });
function makeDerbyRival(m: VehicleModel, paint: number | string): THREE.Group {
  const g = new THREE.Group(); g.name = 'derby-rival';
  const lod = m.lod(), tint = new THREE.Color(paint as THREE.ColorRepresentation).lerp(new THREE.Color(0xffffff), 0.55);
  lod.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh) { const mm = (me.material as THREE.MeshStandardMaterial).clone(); mm.color.copy(tint); me.material = mm; } });
  g.add(lod);
  for (const [end, sz] of [['front', 1], ['rear', -1]] as const) {
    const w = m.wheels?.[end] ?? { z: sz * 1.5, r: 0.39, x: 0.82 };
    for (const sx of [-1, 1]) {
      const t = new THREE.Mesh(derbyTyreGeo, derbyTyreMat); t.scale.set(w.r, 0.24, w.r); t.rotation.z = Math.PI / 2; t.position.set(sx * w.x, w.r, w.z); t.castShadow = true; g.add(t);
      const h = new THREE.Mesh(derbyTyreGeo, derbyRimMat); h.scale.set(w.r * 0.55, 0.25, w.r * 0.55); h.rotation.z = Math.PI / 2; h.position.copy(t.position); g.add(h);
    }
  }
  return g;
}
function startVenueRun(): void {
  const pv = pendingVenue; pendingVenue = null;
  if (!pv || !venues || !driving) return;
  venueRun = { ev: pv.ev, meshes: [], done: false, doneAt: 0 };
  if (pv.derby) {
    venueRun.derby = pv.derby;
    venues.derbyAt = pv.ev.venue;
    const phys = pv.derby.phys;
    if (phys) {
      const kitMeshes = (driving.car.userData.kit as CarKit | undefined)?.bodyMeshes;
      venueRun.crush = [kitMeshes?.length ? new Crushable(driving.car, kitMeshes) : null];
      venueRun.shards = new ShrapnelView(phys.shrapnel);
      scene.add(venueRun.shards.group);
    }
    pv.derby.cars.slice(1).forEach((c, k) => {
      if (phys && derbyCarModel) {
        const r = buildCrushableRival(derbyCarModel, c.paint, perfTier === 'low' ? 2 : 1);
        r.group.position.set(c.x, groundH(c.x, c.z), c.z); r.group.rotation.y = c.yaw;
        aiGroup.add(r.group); venueRun!.meshes.push(r.group); venueRun!.crush!.push(r.crush);
        return;
      }
      venueRun!.crush?.push(null);
      const m = (!(pv.derby instanceof LaserTagGame) && derbyCarModel ? makeDerbyRival(derbyCarModel, c.paint) : null) ?? makeTrafficOrAiCarMesh(c.paint, k % 3 === 0 ? 'exotic-wedge' : 'sport-coupe');
      m.position.set(c.x, groundH(c.x, c.z), c.z); m.rotation.y = c.yaw;
      aiGroup.add(m); venueRun!.meshes.push(m);
    });
    if (pv.derby instanceof LaserTagGame) {
      venueRun.laser = new LaserFx(pv.derby, [driving.car, ...venueRun.meshes], groundH);
      scene.add(venueRun.laser.group);
    }
  } else if (pv.ev.kind === 'pull') {
    venueRun.pull = new TruckPull(100);
  }
  venueHud.style.display = 'block';
}
function endVenueRun(): void {
  venueRun?.laser?.dispose();
  venueRun?.shards?.dispose();
  if (venues) venues.derbyAt = null;
  if (venues?.sled && venues.arena) { const p = venues.arena.pull; venues.sled.position.set(p.start.x, venues.arena.level + 0.05, p.start.z); venues.sled.rotation.y = p.yaw; const w = venues.sled.getObjectByName('weight'); if (w) w.position.z = -3; }
  venueRun = null;
  venueHud.style.display = 'none';
}
const VEN_P = new THREE.Vector3(), VEN_V = new THREE.Vector3();
/** the physics derby's crush events onto the meshes: fold the struck body, bend and tear panels, the crunch; then the shrapnel */
function derbyCrushFx(g: DerbyGame, R: VenueRun): void {
  const P = g.phys; if (!P) return;
  const now = performance.now() / 1000;
  let loudest = 0;
  for (const ev of P.drain()) {
    const c = R.crush?.[ev.car];
    if (c) {
      c.crush(ev, now);
      c.bend(P.ledgers[ev.car].parts.map((p) => p.bend));
      for (const p of ev.torn) {
        const i = P.ledgers[ev.car].parts.indexOf(p);
        const mesh = c.detach(i, R.shards!.group);
        if (mesh) R.shards!.adopt(ev.car * 16 + i, mesh);
      }
    }
    if (ev.car !== 0 && ev.other !== 0) loudest = Math.max(loudest, ev.closing);
  }
  // the rivals' hits among themselves, heard by distance
  if (loudest > 3 && driving) gameAudio.playCollision(loudest > 6 ? 'car' : 'scrape', Math.min(0.8, loudest / 18));
  if (P.shrapnel.clinks > 2 && driving) gameAudio.playCollision('scrape', Math.min(0.35, P.shrapnel.clinks * 0.04));
  for (const c of R.crush ?? []) c?.flush(now);
  R.shards?.update();
}

/** the derby's AI and damage, the pull's sled: called each frame after the car physics */
function stepVenueRun(dt: number, ps: DriveState['ps'], throttle: number, locked: boolean): void {
  const R = venueRun; if (!R || !driving) return;
  const bar = (k: number): string => `<span style="display:inline-block;width:90px;height:7px;border-radius:9px;background:rgba(255,255,255,.15);vertical-align:middle;overflow:hidden"><i style="display:block;height:100%;width:${Math.round(Math.max(0, Math.min(1, k)) * 100)}%;background:${k > 0.5 ? '#2ecc71' : k > 0.25 ? '#f2c200' : '#ff3b30'}"></i></span>`;
  if (R.derby) {
    const g = R.derby;
    if (g.phys) {
      // the physics derby runs on after the result too (wrecks roll to a stop, shrapnel settles); the rules stop at the result
      g.step(locked ? 0 : dt, { x: ps.pos.x, z: ps.pos.z, yaw: ps.yaw, v: ps.forwardSpeed, vx: ps.vel.x, vz: ps.vel.z, w: ps.angularVel });
      const out = g.playerOut;
      if (out) {
        const hard = Math.hypot(out.vx - ps.vel.x, out.vz - ps.vel.z);
        ps.pos.x = out.x; ps.pos.z = out.z; ps.yaw = out.yaw; ps.vel.x = out.vx; ps.vel.z = out.vz; ps.angularVel = out.w;
        if (driving) { driving.pos.x = out.x; driving.pos.z = out.z; driving.yaw = out.yaw; }
        ps.suspensionImpact = Math.max(ps.suspensionImpact, Math.min(1, hard / 12));
        if (out.heaveV > 0.2) ps.verticalVel = Math.max(ps.verticalVel, out.heaveV);
        if (hard > 0.8) { s2hit(hard); gameAudio.playCollision(hard > 2.8 ? 'car' : 'scrape', Math.min(1, hard / 14)); PlajahAndroidRuntimeBridge.hapticPulse(hard > 3.5 ? 'impact' : 'medium'); }
      }
      derbyCrushFx(g, R);
    } else if (!locked && !g.over) {
      g.step(dt, { x: ps.pos.x, z: ps.pos.z, yaw: ps.yaw, v: ps.forwardSpeed });
      g.cars.forEach((c, j) => {
        if (c.player) return;
        VEN_P.set(c.x, ps.pos.y, c.z); VEN_V.set(Math.sin(c.yaw) * c.v, 0, Math.cos(c.yaw) * c.v);
        const px = ps.pos.x, pz = ps.pos.z;
        const rel = carHit(ps, VEN_P, c.yaw, VEN_V, c.alive ? 1.1 : 3);
        if (rel > 0.8) { const dx = c.x - px, dz = c.z - pz, L = Math.hypot(dx, dz) || 1; g.playerHit(j, rel, (c.x + px) / 2, (c.z + pz) / 2, dx / L, dz / L); s2hit(rel); }
      });
    }
    g.cars.forEach((c, j) => {
      if (c.player) return;
      const m = R.meshes[j - 1]; if (!m) return;
      if (g.phys) poseFromBody(m, g.phys.bodies[j], groundH(c.x, c.z)); else { m.position.set(c.x, groundH(c.x, c.z) + 0.02, c.z); m.rotation.y = c.yaw; }
      // the rivals sling mud too, and wear it (surfaceFx.ts); their bodies catch everyone's mud
      if (venues?.mudAt(c.x, c.z)) {
        const F = sfx(), sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), sp = Math.abs(c.v), vx = sy * c.v, vz = cy * c.v;
        F.mud.track('ai' + j, m);
        for (let wi = 0; wi < 4; wi++) {
          const ox = wi % 2 ? -0.82 : 0.82, oz = wi < 2 ? 1.5 : -1.5, x = c.x + cy * ox + sy * oz, z = c.z - sy * ox + cy * oz;
          surfaceWheel(dt, 'ai' + j, wi, x, groundH(x, z), z, vx, vz, sp, 'gravel', true, 0.3 + (c.mode === 'charge' ? 0.2 : 0.4), sp < 6 && c.alive ? 0.4 : 0, wi >= 2 ? 0.6 : 0.3, 0.45);
        }
        if (sp > 4 && Math.random() < dt * (0.5 + sp / 16)) F.mud.selfSplat('ai' + j, Math.random() < 0.5 ? 0.82 : -0.82, Math.random() < 0.5 ? 1.5 : -1.5, 0.02 + Math.random() * 0.03);
      }
      if (!c.alive && !m.userData.wrecked) { m.userData.wrecked = true; m.rotation.z = 0.06; m.traverse((o) => { const mm = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (mm?.color) { const k = mm.clone(); k.color.multiplyScalar(0.35); (o as THREE.Mesh).material = k; } }); }
      (m.userData.update as ((sp: number, st: number, dt: number) => void) | undefined)?.(c.v, 0, dt);
    });
    if (sfxRig && venues?.mudAt(ps.pos.x, ps.pos.z)) {                 // the car bodies the slung mud can hit
      const B = sfxRig.debris.bodies; B.length = 0;
      sfxRig.mud.track('player', driving!.car);
      B.push({ id: 'player', x: ps.pos.x, y: driving!.car.position.y, z: ps.pos.z, yaw: ps.yaw, hw: 0.95, hl: 2.3, h: 1.45 });
      g.cars.forEach((c, j) => { if (!c.player && R.meshes[j - 1]) B.push({ id: 'ai' + j, x: c.x, y: R.meshes[j - 1].position.y, z: c.z, yaw: c.yaw, hw: 0.95, hl: 2.4, h: 1.45 }); });
      sfxRig.debris.bodiesTtl = 0.3;
    }
    const L = g instanceof LaserTagGame ? g : null;
    if (L && R.laser) {
      R.laser.update(dt);
      for (const e of L.drain()) {
        if (e.kind === 'tag') {
          R.laser.flash(e.by, e.on);
          if (e.by === 0) { showBanner(`TAG +${e.points}${e.rear ? ' · FROM BEHIND' : ''}${e.ram ? ' · RAM' : ''}`, 'ok', 700); driveInput.rumble(0.2, 0.5, 90); }
          else if (e.on === 0) { showBanner('TAGGED · JAMMED 3 S', 'bad', 900); driveInput.rumble(0.5, 0.2, 200); }
        } else if (e.kind === 'blocked' && e.on === 0) showBanner('SHIELD BLOCKED A TAG', 'ok', 900);
        else if (e.kind === 'disabled' && e.on === 0) showBanner('DISABLED · 4 S', 'bad', 1100);
        else if (e.kind === 'disabled' && e.by === 0) showBanner('CAR DISABLED · +3', 'gold', 1000);
        else if (e.kind === 'pickup' && e.id === 0) {
          showBanner(e.what === 'emp' ? 'EMP!' : e.what.toUpperCase(), 'ok', 900);
          if (e.what === 'boost') { ps.vel.x += Math.sin(ps.yaw) * 9; ps.vel.z += Math.cos(ps.yaw) * 9; }
        } else if (e.kind === 'emp' && e.jammed.includes(0)) showBanner('HIT BY AN EMP · JAMMED', 'bad', 1000);
      }
      if (L.tag[0].jam > JAM_T) { const k = Math.exp(-dt * 2.5); ps.vel.x *= k; ps.vel.z *= k; }   // disabled: the car loses drive
    }
    const left = g.alive, me = g.player;
    if (L) {
      const S = L.tag[0], status = S.jam > 0 ? ' &nbsp;·&nbsp; <span style="color:#ff3b30">JAMMED</span>' : S.shield > 0 ? ' &nbsp;·&nbsp; <span style="color:#3fa9ff">SHIELD</span>' : S.rapid > 0 ? ' &nbsp;·&nbsp; <span style="color:#ffd400">RAPID</span>' : '';
      const [ra, rb] = L.teamScores();
      const standing = L.teams ? `<span style="color:#ff5a5a">RED ${ra}</span> &nbsp;<span style="color:#5a9bff">BLUE ${rb}</span>` : `P${L.rank(0)}/${g.cars.length}`;
      venueHud.innerHTML = `LASER TAG &nbsp;·&nbsp; SCORE ${S.score} &nbsp;·&nbsp; ${standing} &nbsp;·&nbsp; ARMOUR ${bar(me.hp / 100)}${status} &nbsp;·&nbsp; ${Math.max(0, Math.ceil(g.limit - g.time))} s`;
    } else venueHud.innerHTML = `DEMOLITION DERBY &nbsp;·&nbsp; RUNNING ${left}/${g.cars.length} &nbsp;·&nbsp; YOUR CAR ${bar(me.hp / 100)} ${Math.round(me.hp)}% &nbsp;·&nbsp; KOs ${me.kills} &nbsp;·&nbsp; ${Math.max(0, Math.ceil(g.limit - g.time))} s`;
    if (L && g.over && !R.done && g.result) {
      R.done = true; R.doneAt = performance.now();
      const r = g.result, sc = r.score ?? 0;
      const credits = (L.teams ? (r.won ? 9000 : 3000) : r.placement === 1 ? 12000 : r.placement === 2 ? 7000 : r.placement === 3 ? 4000 : 1500) + sc * 250;
      garage.grant(credits, 150 + sc * 15);
      const head = L.teams ? (r.won ? `${r.teamScores![0] === r.teamScores![1] ? 'DRAW' : 'RED TEAM WINS'} ${r.teamScores![0]}–${r.teamScores![1]}` : `BLUE TEAM WINS ${r.teamScores![1]}–${r.teamScores![0]}`)
        : r.won ? 'TOP SCORE!' : `${r.placement}${r.placement === 2 ? 'ND' : r.placement === 3 ? 'RD' : 'TH'} OF ${g.cars.length}`;
      showBanner(`${head} · ${sc} PTS · ${r.kills} TAGS · +${credits.toLocaleString()} cr`, r.won ? 'gold' : r.placement <= 3 ? 'ok' : 'bad', 5200);
      if (venues) venues.derbyAt = null;
    }
    if (!L && g.over && !R.done && g.result) {
      R.done = true; R.doneAt = performance.now();
      const r = g.result, credits = (r.placement === 1 ? 12000 : r.placement === 2 ? 7000 : r.placement === 3 ? 4000 : 1500) + r.kills * 1000;
      garage.grant(credits, 200 + r.kills * 60);
      showBanner(r.won ? `LAST CAR RUNNING! +${credits.toLocaleString()} cr` : `${r.placement}${r.placement === 2 ? 'ND' : r.placement === 3 ? 'RD' : 'TH'} OF ${g.cars.length} · ${r.kills} KOs · +${credits.toLocaleString()} cr`, r.won ? 'gold' : r.placement <= 3 ? 'ok' : 'bad', 5200);
      if (venues) venues.derbyAt = null;                                              // the gate opens: drive out when you like
    }
  } else if (R.pull) {
    const p = R.pull, A = venues?.arena, sled = venues?.sled;
    if (!locked) {
      const decel = p.step(dt, ps.forwardSpeed, throttle);
      if (decel > 0 && ps.forwardSpeed > 0) { const dv = Math.min(ps.forwardSpeed, decel * dt); ps.vel.x -= Math.sin(ps.yaw) * dv; ps.vel.z -= Math.cos(ps.yaw) * dv; }
    }
    if (sled && A && p.state !== 'done') {
      const back = 7.5;
      sled.position.set(ps.pos.x - Math.sin(ps.yaw) * back, A.level + 0.05, ps.pos.z - Math.cos(ps.yaw) * back); sled.rotation.y = ps.yaw;
      const w = sled.getObjectByName('weight'); if (w) w.position.z = -3 + 6 * p.weightAt;
    }
    venueHud.innerHTML = `TRUCK PULL &nbsp;·&nbsp; ${p.distance.toFixed(1)} m / ${p.length} &nbsp;·&nbsp; SLED DRAG ${bar(Math.min(1, p.dragDecel() / 12))}${p.state === 'hitched' ? ' &nbsp;·&nbsp; EASE ON THE THROTTLE' : ''}`;
    if (p.state === 'done' && !R.done && p.result) {
      R.done = true; R.doneAt = performance.now();
      const r = p.result, credits = (r.medal === 'gold' ? 9000 : r.medal === 'silver' ? 5000 : r.medal === 'bronze' ? 2500 : 800) + (r.full ? 5000 : 0);
      garage.grant(credits, 150);
      showBanner(r.full ? `FULL PULL! 100 m · +${credits.toLocaleString()} cr` : `${r.distance.toFixed(2)} m${r.medal ? ' · ' + r.medal.toUpperCase() : ''} · +${credits.toLocaleString()} cr`, r.full || r.medal === 'gold' ? 'gold' : r.medal ? 'ok' : 'bad', 5200);
    }
  }
  if (R.done && performance.now() - R.doneAt > 7000) venueHud.style.display = 'none';
}
function s2hit(rel: number): void { if (driving) driving.hit = Math.max(driving.hit, Math.min(0.6, rel / 20)); driveInput.rumble(Math.min(1, rel / 12), Math.min(1, rel / 16), 160); }
/** the venues' walls (the speedway's outer wall, the bowls' barriers, the arena) against the car's four corners */
function venueWallHit(s: DriveState): boolean {
  if (!venues) return false;
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  let worst = 0, ux = 0, uz = 0;
  for (const [lx, lz] of [[CAR_HW, CAR_HL], [-CAR_HW, CAR_HL], [CAR_HW, -CAR_HL], [-CAR_HW, -CAR_HL]]) {
    const r = venues.wallHit(s.pos.x + cy * lx + sy * lz, s.ps.pos.y, s.pos.z - sy * lx + cy * lz);
    if (r.d > worst) { worst = r.d; ux = r.ux; uz = r.uz; }
  }
  if (worst > 0) { wallPush(s, ux, uz, Math.min(worst, 1.5)); return true; }
  return false;
}
// ---------- on foot, and the trails ----------
// F in free roam (stopped): get out and walk; F beside the vehicle: back in. The vehicle stays where it was left. The trails card fast-travels to a trailhead
// with the vehicle the trail is for (a motorbike to the enduro single-track, your car to the 4x4 trails, on foot for the walks and boardwalks).
const walker = new Walker(undefined, { dq: USE_WEBGPU });                         // the avatar skins with dual quaternions on the WebGPU renderer
driveInput.footOn = () => walker.active;                                                          // the pad's on-foot layout (inputs.ts) while out of the car
// ---------- the life layer: fishing (src/fishing) ----------
// every waterway is a fishing spot: the lake and the river (the height map under water level), the marsh pools, Millbrook Creek. The harbour and the dune
// surf are named places; everything else is told apart by the shape of the water (fishing/habitat.ts).
let creekHash: Map<number, number[]> | null = null;
function creekWater(x: number, z: number): number | null {
  if (!creekLine.length) return null;
  if (!creekHash) { creekHash = new Map(); creekLine.forEach((p, i) => { const k = Math.floor(p.x / 24) * 8192 + Math.floor(p.z / 24); const a = creekHash!.get(k) ?? []; a.push(i); creekHash!.set(k, a); }); }
  const cx = Math.floor(x / 24), cz = Math.floor(z / 24);
  let best = CREEK_WATER_HALF, w: number | null = null;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of creekHash.get((cx + a) * 8192 + cz + b) ?? []) { const d = Math.hypot(creekLine[i].x - x, creekLine[i].z - z); if (d < best) { best = d; w = creekLine[i].water; } }
  return w;
}
function fishWater(x: number, z: number): number | null { return walkerWater(x, z) ?? creekWater(x, z); }
let harborPts: [number, number][] | null = null;
function fishPlace(x: number, z: number): Habitat | null {
  if (wild?.marshAt(x, z)) return 'marsh';
  if (!harborPts) { harborPts = [...(portData?.piers.map((p): [number, number] => [p.x, p.z]) ?? []), ...((meta.circuits[HARB]?.xz ?? []).filter((_, i) => i % 6 === 0).map((q): [number, number] => [q[0], q[1]]))]; }
  for (const [hx, hz] of harborPts) if (Math.abs(hx - x) < 220 && Math.abs(hz - z) < 220) return 'harbor';
  // the dune coast (west shore): within 60 m of the beach the lake is surf
  if (x < -4200 && hAt(x, z) < 1.0) for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; if (hAt(x + Math.sin(a) * 60, z + Math.cos(a) * 60) >= 1.0) return 'surf'; }
  return null;
}
function fishHour(): number { return todMode === 'realtime' ? localRealHour() : todMode === 'dynamic' ? ((cycleHour % 24) + 24) % 24 : PRESET_HOURS[todKey] ?? 12; }
const fishing = new Fishing({
  walker, water: { water: fishWater, ground: groundH, place: fishPlace },
  conditions: () => ({ hour: fishHour(), month: new Date().getMonth() + 1, rain: Math.min(1, wx.cur.wet) }),
  grant: (c, xp) => garage.grant(c, xp), banner: (t, k, ms) => showBanner(t, k, ms), rumble: (a, b, ms) => driveInput.rumble(a, b, ms),
  bookExtra: () => lifeUi?.bookHtml() ?? '',
});
scene.add(fishing.group);
// ---------- the life layer: hunting (src/hunting) ----------
// the wild country is where the animals are: off the roads, out of the towns and the built zones; woods in the north lands and in patches elsewhere
function huntHabitat(x: number, z: number): HuntHabitat {
  if (fishWater(x, z) !== null) return 'water';
  if (hAt(x, z) < 1.2 || roadDist(x, z) < 14 || insideBuilding(x, z, 3) || inBuiltZone(x, z)) return 'blocked';
  const n = Math.sin(x * 0.004) + Math.sin(z * 0.0035 + 1.7) + Math.sin((x + z) * 0.002);
  return z < -4600 || n > 0.6 ? 'forest' : 'field';
}
const hunt = new HuntFx({
  scene, ground: groundH, habitat: huntHabitat, banner: (t, k, ms) => showBanner(t, k, ms), grant: (c, xp) => garage.grant(c, xp),
  discover: (k) => fishing.journal.discover(k), month: () => new Date().getMonth() + 1, rain: () => Math.min(1, wx.cur.wet),
});
let huntFovBase = 0;
// ---------- the life layer: the mountains (src/mountain): climbing any steep face, the ski resort on the highest summit ----------
let mountainsInst: Mountains | null = null;
// ---------- the life layer: skate parks (src/skate): four in the city, five round the map; each on the nearest flat open ground to its spot ----------
const SKATE_SPOTS: (Omit<SkateSite, 'x' | 'z'> & { at: [number, number] })[] = [
  { id: 'sk-downtown', name: 'Downtown Plaza Skatepark', at: [5450, 1250], size: 'large' },
  { id: 'sk-firstpark', name: '1st Park Skate Spot', at: [6700, 900], size: 'small' },
  { id: 'sk-russell', name: 'Russell Street Bowl', at: [7100, 3000], size: 'large' },
  { id: 'sk-farbank', name: 'Far Bank DIY', at: [3300, 2400], size: 'small' },
  { id: 'sk-dunes', name: 'Dune Line Skatepark', at: [-5000, 600], size: 'large' },
  { id: 'sk-riverfront', name: 'Riverfront Skate Plaza', at: [6300, -2000], size: 'small' },
  { id: 'sk-summit', name: 'Summit Village Skatepark', at: [-4000, -11500], size: 'small' },
  { id: 'sk-millbrook', name: 'Millbrook Skate Park', at: [-1200, -1300], size: 'small' },
  { id: 'sk-kettle', name: 'Kettle Lakes Skatepark', at: [4600, -6300], size: 'large' },
];
let skateInst: SkateParks | null = null;
function skateParks(): SkateParks {
  if (skateInst) return skateInst;
  // the nearest open, level ground to each spot: off the roads, out of the buildings and the water, under 3.5 m of fall across the slab
  const fits = (cx: number, cz: number, W: number, D: number): boolean => {
    let lo = Infinity, hi = -Infinity;
    for (let i = -3; i <= 3; i++) for (let j = -2; j <= 2; j++) {
      const x = cx + i * (W / 2 + 2) / 3, z = cz + j * (D / 2 + 2) / 2, h = groundH(x, z);
      if (hAt(x, z) < 1.2 || fishWater(x, z) !== null || roadDist(x, z) < 5 || insideBuilding(x, z, 1)) return false;
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    return hi - lo < 3.5;
  };
  const sites: SkateSite[] = SKATE_SPOTS.map((s) => {
    const W = s.size === 'large' ? 52 : 40, D = s.size === 'large' ? 36 : 28;
    for (let r = 0; r <= 900; r += 20) for (let k = 0; k < Math.max(1, Math.round(r / 12)); k++) {
      const a = (k / Math.max(1, Math.round(r / 12))) * Math.PI * 2, x = s.at[0] + Math.cos(a) * r, z = s.at[1] + Math.sin(a) * r;
      if (fits(x, z, W, D)) return { id: s.id, name: s.name, size: s.size, x, z };
    }
    return { id: s.id, name: s.name, size: s.size, x: s.at[0], z: s.at[1] };
  });
  skateInst = new SkateParks({ scene, ground: groundH, banner: (t, k, ms) => showBanner(t, k, ms), grant: (c, xp) => garage.grant(c, xp), discover: (k) => fishing.journal.discover(k), hudRoot: driveHud },
    sites, (site, park) => { let m = -Infinity; for (let i = -4; i <= 4; i++) for (let j = -3; j <= 3; j++) m = Math.max(m, groundH(site.x + i * park.W / 8, site.z + j * park.D / 6)); return m + 0.15; });
  console.log('skate parks', JSON.stringify(sites.map((s) => [s.name, Math.round(s.x), Math.round(s.z)])));
  return skateInst;
}
// ---------- the salt mine (src/mine): the shaft head in the Ironworks, the race 366 m under the city ----------
let saltMineRt: SaltMine | null = null, saltMineTried = false;
function saltMine(): SaltMine | null {
  if (saltMineRt || saltMineTried) return saltMineRt;
  saltMineTried = true;
  try {
    // the nearest open, level ground to the anchor in the Ironworks for the head (portal, headframe, hoist house); the portal faces the road
    const fits = (cx: number, cz: number): boolean => {
      let lo = Infinity, hi = -Infinity;
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
        const x = cx + i * 10, z = cz + j * 9, h = groundH(x, z);
        if (hAt(x, z) < 1.2 || fishWater(x, z) !== null || roadDist(x, z) < 8 || insideBuilding(x, z, 2)) return false;
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      return hi - lo < 2.5 && roadDist(cx, cz) < 60;
    };
    let at: [number, number] = [3400, 700];
    search: for (let r = 0; r <= 1400; r += 20) for (let k = 0; k < Math.max(1, Math.round(r / 12)); k++) {
      const a = (k / Math.max(1, Math.round(r / 12))) * Math.PI * 2, x = 3400 + Math.cos(a) * r, z = 700 + Math.sin(a) * r;
      if (fits(x, z)) { at = [x, z]; break search; }
    }
    const e = 4, gx = roadDist(at[0] + e, at[1]) - roadDist(at[0] - e, at[1]), gz = roadDist(at[0], at[1] + e) - roadDist(at[0], at[1] - e);
    const yaw = Math.atan2(-gx, -gz);                                                   // the portal opens toward the road
    const py = groundH(at[0], at[1]);
    saltMineRt = new SaltMine({
      scene, banner: (t, k, ms) => showBanner(t, k, ms), grant: (c, xp) => garage.grant(c, xp), discover: (k) => fishing.journal.discover(k), hudRoot: driveHud,
      collide: (k) => gameAudio.playCollision('wall', Math.max(0.32, k)),
    }, new THREE.Vector3(at[0], MINE_DEPTH, at[1]), { x: at[0], z: at[1], y: py, yaw });
    console.log('salt mine head', Math.round(at[0]), Math.round(at[1]));
  } catch (err) { console.warn('salt mine skipped', err); }
  return saltMineRt;
}
/** the shaft head, once the driver has found it (drove up to it, or into the mine): on the map and the satnav from then */
function saltMineFound(): { x: number; z: number } | null {
  const d = fishing.journal.data.discovered;
  if (!d.includes('saltmine-head') && !d.includes('saltmine')) return null;
  const m = saltMine(); return m ? { x: m.portal.x, z: m.portal.z } : null;
}
function mountains(): Mountains {
  if (!mountainsInst) mountainsInst = new Mountains({ scene, ground: groundH, banner: (t, k, ms) => showBanner(t, k, ms), grant: (c, xp) => garage.grant(c, xp), discover: (k) => fishing.journal.discover(k) }, [-4308, -12096]);
  return mountainsInst;
}
// ---------- the life layer: the population (src/life) ----------
// every address has its households, every resident a day; the register is built in a worker from the same data files the server uses. The clock is
// today's real date with the game's time of day. On foot you see who is out and about, and E at a door shows who lives or works there.
let lifeUi: LifeUi | null = null;
let interiors: Interiors | null = null, interiorSnap = false;
let hoops: Hoops | null = null;
function lifeClock(): { day: number; minute: number } { const d = new Date(); return { day: dayIndex(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())), minute: fishHour() * 60 }; }
/** E on a city court: a pickup game against whoever is on it (as many a side as there are players, up to 3 on 3) */
function startPickup(): boolean {
  if (!hoops || !lifeUi || !interiors) return false;
  const life = interiors.life, w = walker.pos;
  const court = life.placesNear(w.x, w.z, 30).find((p) => p.use === 'court' && Math.abs(p.x - w.x) < HOOP_COURT.hw + 2 && Math.abs(p.z - w.z) < HOOP_COURT.hd + 2);
  if (!court) return false;
  const { day, minute } = lifeClock();
  const skillOf = (pid: number): number => { const p = life.people[pid]; return Math.max(0.25, Math.min(0.95, 0.4 + (p.traits & 1 ? 0.25 : 0) + Math.max(0, 0.25 - Math.abs(p.age - 24) / 80))); };
  let pool = life.at(court.id, day, minute).map((x) => x.person.id).filter((pid) => life.people[pid].age >= 12);
  if (pool.length < 2) pool = [...pool, ...life.reg.households.filter((h) => h.haunts.court === court.id).flatMap((h) => h.members).filter((pid) => life.people[pid].age >= 14 && life.people[pid].age <= 45 && (life.people[pid].traits & 1)).slice(0, 6)];
  const n = Math.max(1, Math.min(3, Math.floor((pool.length + 1) / 2)));
  const ro = (pid: number): Roster => ({ pid, name: `${life.people[pid].first} ${life.people[pid].last}`, skill: skillOf(pid) });
  const opps = pool.slice(0, n).map(ro), mates = pool.slice(n, n + n - 1).map(ro);
  if (!opps.length) { showBanner('NOBODY ON THE COURT RIGHT NOW · COME BACK LATER', 'bad', 1800); return true; }
  fishing.stop(); lifeUi.closeCard();
  if (fishing.journal.discover('basketball')) showBanner('DISCOVERED · PICKUP BASKETBALL', 'gold', 2400);
  hoops.start(court.x, court.z, mates, opps, { name: 'You', skill: 0.7 });
  const [sx, sz] = hoops.world(HOOP_COURT.rimX - 8.2, 0);
  walker.pos.set(sx, hoops.floor, sz); walker.yaw = Math.PI / 2;
  return true;
}
/** E again at a door whose card is open: step inside (the walker goes into the interior set below the world) */
function enterInterior(id: number): void {
  if (!interiors || !lifeUi) return;
  const p = interiors.life.places[id], sp = interiors.enter(p, walker.pos, walker.yaw);
  if (!sp) return;
  lifeUi.closeCard();
  walker.pos.set(sp.x, sp.y, sp.z); walker.yaw = sp.yaw; interiorSnap = true;
}
function leaveInterior(): void {
  const o = interiors?.exit(); if (!o) return;
  walker.pos.set(o.x, groundH(o.x, o.z), o.z); walker.yaw = o.yaw;
}
/** the data-file positions of the outdoor places are close but not exact: in the drawn world, fishing spots move to the nearest water's edge and parks
 *  or courts that landed in water or on a road move to the nearest open dry ground (place ids are unchanged, so the server's view still matches) */
function snapLifePlaces(life: LifeSim): void {
  const ring = (x: number, z: number, max: number, ok: (x: number, z: number) => boolean): [number, number] | null => {
    if (ok(x, z)) return [x, z];
    for (let r = 4; r <= max; r += 4) for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; if (ok(px, pz)) return [px, pz]; }
    return null;
  };
  let fish = 0, moved = 0;
  for (const p of life.places) {
    if (p.use === 'fishing') {
      const w = ring(p.x, p.z, 300, (x, z) => fishWater(x, z) !== null);
      if (!w) continue;
      // walk back from the water toward where the spot was until the ground is dry: that is the bank
      let bx = w[0], bz = w[1]; const dx = p.x - w[0], dz = p.z - w[1], L = Math.hypot(dx, dz) || 1;
      for (let t = 0; t < 80 && fishWater(bx, bz) !== null; t += 1) { bx = w[0] + (L > 1 ? dx / L : 1) * t; bz = w[1] + (L > 1 ? dz / L : 0) * t; }
      p.x = bx; p.z = bz; p.door = [bx, bz]; fish++;
    } else if (p.use === 'park' || p.use === 'court') {
      const d = ring(p.x, p.z, 120, (x, z) => fishWater(x, z) === null && roadDist(x, z) > 7 && !insideBuilding(x, z, 2));
      if (d && (d[0] !== p.x || d[1] !== p.z)) { p.x = d[0]; p.z = d[1]; p.door = [d[0], d[1]]; moved++; }
    }
  }
  console.log(`life places: ${fish} fishing spots on the bank, ${moved} parks/courts moved off water or roads`);
}
setTimeout(() => {
  void loadLife(BASE).then((life) => {
    snapLifePlaces(life);
    lifeUi = new LifeUi(life, { ground: groundH, clock: lifeClock, banner: (t, k, ms) => showBanner(t, k, ms), discover: (k) => fishing.journal.discover(k), known: () => fishing.journal.data.discovered, enterable: (id) => !!interiors?.enterable(life.places[id]) });
    scene.add(lifeUi.group);
    hoops = new Hoops({ scene, ground: groundH, banner: (t, k, ms) => showBanner(t, k, ms), grant: (c, xp) => garage.grant(c, xp), figure: (pid) => lifeUi!.spawnFigure(pid) });
    interiors = new Interiors(life, { scene, clock: lifeClock, banner: (t, k, ms) => showBanner(t, k, ms), figure: (pid) => lifeUi!.spawnFigure(pid), discover: (k) => fishing.journal.discover(k) });
    console.log(`life: ${life.reg.people.length} residents in ${life.reg.households.length} households`);
    // review hook on the dev server only: stand the walker at a point (on foot, beside your vehicle) to look at the residents, a door or the water
    if (import.meta.env.DEV) (window as unknown as { apexLife: unknown }).apexLife = {
      life, ui: lifeUi, fishing, water: fishWater, hunt, huntHabitat, mountains: () => mountains(), skate: () => skateParks(), hidden: () => hiddenInst, mine: () => saltMine(), ground: groundH, interiors, enter: (id: number) => enterInterior(id), hoops, pickup: () => startPickup(),
      standAt: (x: number, z: number, yaw = 0): void => { walker.pos.set(x, interiors?.active ? interiors.ground(x, z) : groundH(x, z), z); walker.yaw = yaw; walker.vy = 0; },
      walker: () => ({ x: walker.pos.x, z: walker.pos.z, yaw: walker.yaw, active: walker.active }),
    };
  }).catch((e) => console.warn('life sim failed', e));
}, 6000);
scene.add(walker.mesh);
let pendingWalk = false, walkerJumpHeld = false;
const otherCam = new THREE.Vector3(); let otherCamMode: 'foot' | 'air' | null = null;       // the on-foot / in-flight camera position (see the camera)
function toggleWalker(): void {
  if (!driving) return;
  if (air?.flying) {                                                                    // climb out of the aircraft (stopped on the ground)
    const p = air.exit(groundH);
    if (!p) { showBanner('LAND AND STOP FIRST', 'bad', 1200); return; }
    walker.exit(p.x, p.y, p.z, 0, groundH); walker.pos.set(p.x, p.y, p.z);
    return;
  }
  if (walker.active && air) {                                                           // an aircraft within reach: board it
    const c = air.near(walker.pos);
    if (c) { walker.leave(); air.board(c); showBanner(Air.craftName(c).toUpperCase(), flightPadLabels ? 'HOLD RT TO START THE ENGINE' : 'HOLD W TO START THE ENGINE', 2600); return; }
  }
  if (walker.active && interiors?.active) { showBanner('GO OUTSIDE FIRST · E AT THE FRONT DOOR', 'bad', 1500); return; }
  if (walker.active && mountainsInst?.busy) { showBanner('FINISH UP ON THE MOUNTAIN FIRST', 'bad', 1500); return; }
  if (walker.active && skateInst?.active) { skateInst.stop(); walker.mesh.scale.y = 1; }
  if (walker.active) {
    if (walker.pos.distanceTo(driving.car.position) < 4.5) {
      // walk to the driver's door, then in (the camera blends back to the chase camera as he sits)
      fishing.stop(); if (hunt.active) { hunt.setAiming(false, camera, huntFovBase || camera.fov); hunt.stop(); } walker.mesh.scale.y = 1;
      const d = driving, yaw = d.ps.yaw;
      walker.beginEnter(new THREE.Vector3(d.ps.pos.x + Math.cos(yaw) * 1.15, d.ps.pos.y, d.ps.pos.z - Math.sin(yaw) * 1.15), () => { if (driving === d) { walker.leave(); showBanner('BACK IN', '', 900); } });
    }
    else showBanner('WALK BACK TO YOUR VEHICLE TO GET IN', 'bad', 1600);
    return;
  }
  if (driving.circuitId !== 'free' || venueRun || pursuitMode || delivery) return;
  if (driving.ps.speedMps > 2.5) { showBanner('STOP FIRST', 'bad', 1000); return; }
  walker.exit(driving.ps.pos.x, driving.ps.pos.y, driving.ps.pos.z, driving.ps.yaw, groundH);
  walker.beginExit({ x: driving.ps.pos.x, z: driving.ps.pos.z, yaw: driving.ps.yaw });     // out of the door, the camera blending over
  // the mouse turns the camera on foot: lock it now (F is a user gesture), not on a click later; a pad press can't, and needn't
  if (!driveInput.touchMode && document.pointerLockElement !== renderer.domElement) (renderer.domElement.requestPointerLock?.() as Promise<void> | undefined)?.catch?.(() => { /* refused: drag-look still works */ });
}
/** what the on-foot camera's boom stops short of: buildings, venue walls, the parked vehicle */
const carLocalBox = new WeakMap<THREE.Object3D, THREE.Box3>();
function footSolid(x: number, y: number, z: number): boolean {
  if (insideBuilding(x, z, 0)) return true;
  if (venues && venues.wallHit(x, y, z).d > 0) return true;
  const car = driving?.car;
  if (car && car.visible) {
    let b = carLocalBox.get(car);
    if (!b) {                                                                            // its box in its own frame, measured once
      const p = car.position.clone(), q = car.quaternion.clone();
      car.position.set(0, 0, 0); car.quaternion.identity(); car.updateMatrixWorld(true);
      b = new THREE.Box3().setFromObject(car, true); car.position.copy(p); car.quaternion.copy(q); car.updateMatrixWorld(true);
      carLocalBox.set(car, b);
    }
    const dx = x - car.position.x, dz = z - car.position.z, c = Math.cos(-car.rotation.y), sn = Math.sin(-car.rotation.y);
    const lx = dx * c + dz * sn, lz = -dx * sn + dz * c, ly = y - car.position.y;
    if (lx > b.min.x - 0.1 && lx < b.max.x + 0.1 && lz > b.min.z - 0.1 && lz < b.max.z + 0.1 && ly > b.min.y && ly < b.max.y + 0.1) return true;
  }
  return false;
}
/** the water the walker feels: the lake and river with their waves, the marsh pools, the creek (waterPhysics.ts); wades and swims in it */
function footWater(x: number, z: number): number | null { return apexWater ? apexWater.surfaceAt(x, z) : walkerWater(x, z); }
function walkerWater(x: number, z: number): number | null {
  const g = groundH(x, z), m = wild?.waterAt(x, z, g);
  if (m !== null && m !== undefined) return m;
  return hAt(x, z) < 1.0 ? 1.0 : null;                                                   // the lake and the river
}
function stepWalker(dt: number): void {
  if (!driving) return;
  if (pendingWalk) { if (driving.lock > 0) return; pendingWalk = false; toggleWalker(); }
  if (!walker.active) { lifeUi?.step(dt, walker.pos, false); return; }
  const pad = driveInput.axes, jump = keys.has('Space');
  if (interiors?.active) {                                                              // inside a building: its own floor, walls and stairs
    lifeUi?.step(dt, walker.pos, false);
    walker.step(dt, {
      fwd: Math.max(keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0, pad.throttle), back: Math.max(keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0, pad.brake),
      turn: Math.abs(pad.steer) > 0.05 ? pad.steer : ((keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0)),
      run: keys.has('ShiftLeft') || keys.has('ShiftRight') || pad.handbrake, jump: false,
    }, { ground: interiors.ground, water: () => null, wall: interiors.wall });
    msg.textContent = interiors.step(dt, walker.pos, camera.position);
    walkerJumpHeld = jump;
    return;
  }
  if (hoops?.active) {                                                                 // a pickup game: SPACE shoots (and contests), Q passes / steals
    lifeUi?.step(dt, walker.pos, false);
    walker.step(dt, {
      fwd: Math.max(keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0, pad.throttle), back: Math.max(keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0, pad.brake),
      turn: Math.abs(pad.steer) > 0.05 ? pad.steer : ((keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0)),
      run: keys.has('ShiftLeft') || keys.has('ShiftRight'), jump: false,
    }, { ground: () => hoops!.floor, water: () => null });
    const up = hoops.step(dt, { x: walker.pos.x, z: walker.pos.z, yaw: walker.yaw }, { shoot: jump || pad.handbrake, pass: keys.has('KeyQ') });
    walker.mesh.position.y += up;
    msg.textContent = 'PICKUP · W/A/D move · Shift sprint · hold SPACE, let go at the mark to shoot (SPACE on defence: contest) · Q pass / steal · E walk off';
    const [lx, lz] = hoops.local(walker.pos.x, walker.pos.z);
    if (lx < -6 || lx > HOOP_COURT.hw + 6 || Math.abs(lz) > HOOP_COURT.hd + 6) { hoops.stop(); showBanner('YOU WALKED OFF THE COURT', '', 1200); }
    walkerJumpHeld = jump;
    return;
  }
  const SK = skateParks();
  SK.near(walker.pos.x, walker.pos.z);
  if (SK.active) {                                                                     // on a board in a skate park
    const res = SK.step(dt, keys, pad, walker.mesh);
    if (res) { walker.pos.set(res.x, res.y, res.z); walker.yaw = res.yaw; walker.speed = 0; walker.mesh.position.copy(walker.pos); msg.textContent = ''; lifeUi?.step(dt, walker.pos, false); walkerJumpHeld = jump; return; }
    walker.mesh.scale.y = 1; walker.mesh.rotation.set(0, walker.yaw, 0);
  }
  const M = mountainsInst ?? (Math.hypot(walker.pos.x + 4308, walker.pos.z + 12096) < 6000 ? mountains() : null);   // the resort is laid out the first time you are near the mountains
  if (M) {
    const res = M.step(dt, walker.pos, { w: keys.has('KeyW') || keys.has('ArrowUp') || pad.throttle > 0.5, a: keys.has('KeyA') || keys.has('ArrowLeft') || pad.steer > 0.4, s: keys.has('KeyS') || keys.has('ArrowDown') || pad.brake > 0.5, d: keys.has('KeyD') || keys.has('ArrowRight') || pad.steer < -0.4, space: jump, spacePress: jump && !walkerJumpHeld });
    M.wearSkis(walker.mesh);
    if (res) {                                                                          // climbing, riding the gondola, at the summit or skiing
      walker.pos.set(res.x, res.y, res.z); walker.yaw = res.yaw; walker.speed = 0;
      walker.mesh.position.copy(walker.pos); walker.mesh.rotation.set(0, res.yaw, 0);
      msg.textContent = res.line;
      lifeUi?.step(dt, walker.pos, false);
      walkerJumpHeld = jump;
      return;
    }
  }
  if (hunt.active) {                                                                   // hunting: crouch, aim, fire (E), tag
    const turnIn = Math.abs(pad.steer) > 0.05 ? pad.steer : ((keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0));
    const fwdIn = Math.max(keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0, pad.throttle), backIn = Math.max(keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0, pad.brake);
    if (!hunt.aiming && jump) huntFovBase = camera.fov;
    hunt.setAiming(jump, camera, huntFovBase || camera.fov);
    if (hunt.aiming) {
      walker.yaw += turnIn * 0.45 * dt; hunt.pitch = Math.max(-0.5, Math.min(0.6, hunt.pitch + (fwdIn - backIn) * 0.3 * dt));
      walker.step(dt, { fwd: 0, back: 0, turn: 0, run: false, jump: false }, { ground: groundH, water: footWater });
    } else {
      walker.step(dt, { fwd: fwdIn * (hunt.crouch ? 0.45 : 1), back: backIn, turn: turnIn, run: !hunt.crouch && (keys.has('ShiftLeft') || keys.has('ShiftRight') || pad.handbrake), jump: false }, { ground: groundH, water: footWater, wall: venues ? (x, y, z) => venues!.wallHit(x, y, z) : undefined });
    }
    walker.mesh.scale.y = hunt.crouch ? 0.7 : 1;
    msg.textContent = hunt.step(dt, walker.pos, walker.yaw, walker.speed, walker.yaw + camYawOff);
    lifeUi?.step(dt, walker.pos, true);
    walkerJumpHeld = jump;
    return;
  }
  lifeUi?.step(dt, walker.pos, true);
  const px = walker.pos.x, pz = walker.pos.z;
  if (fishing.active) {                                                                // rod out: stand at the water, turn to aim, the session runs
    const turn = !fishing.canAim ? 0 : Math.abs(pad.steer) > 0.05 ? pad.steer : ((keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0));
    walker.step(dt, { fwd: 0, back: 0, turn: turn * 0.5, run: false, jump: false }, { ground: groundH, water: footWater });
    const line = fishing.step(dt, { space: jump || pad.handbrake, reel: Math.max(keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0, pad.throttle) });
    if (line) msg.textContent = line;
    walkerJumpHeld = jump;
    return;
  }
  fishing.step(dt, { space: false, reel: 0 });                                         // the rod is away: watch for the first sight of water (discovery)
  // walking about: Vesselbound's scheme (camera-relative moves, the mouse / right stick turn the camera, V first/third person).
  // The pad has its own on-foot layout (inputs.ts footOn): left stick moves (analog: a light push walks), right stick
  // looks, A jumps, L3 or RT sprints, R3 swings the camera behind; the keyboard is WASD / Shift / Space.
  walker.padLook(pad.lookX, pad.lookY, dt);
  if (pad.recenterCam) walker.recenter();
  const kx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0), kz = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const stick = !kx && !kz && Math.hypot(pad.moveX, pad.moveY) > 0.08;
  walker.step(dt, {
    vessel: true,
    fwd: stick ? Math.max(0, pad.moveY) : Math.max(0, kz), back: stick ? Math.max(0, -pad.moveY) : Math.max(0, -kz),
    strafe: stick ? pad.moveX : kx,
    turn: 0, run: keys.has('ShiftLeft') || keys.has('ShiftRight') || pad.sprint, jump: jump && !walkerJumpHeld, jumpHeld: jump,
  }, { ground: (x, z) => skateInst?.surface(x, z) ?? groundH(x, z), water: footWater, wall: venues ? (x, y, z) => venues!.wallHit(x, y, z) : undefined });
  walkerJumpHeld = jump;
  apexWater?.footStep(dt, walker);                                                     // a splash going in, a wake swimming
  if (insideBuilding(walker.pos.x, walker.pos.z, 0.3) && !insideBuilding(px, pz, 0.3)) { walker.pos.x = px; walker.pos.z = pz; }   // walls stop you walking in; stepping out of a footprint is always allowed
  const d = Math.round(walker.pos.distanceTo(driving.car.position));
  const who = lifeUi?.nearestName(walker.pos);
  const craft = air?.nearest(walker.pos);
  if (!who && craft && craft.dist < 160) { msg.textContent = craft.dist < 7 ? `${craft.name.toUpperCase()} · F (D-pad ←) get in` : `AIRFIELD · ${craft.name} ${Math.round(craft.dist)} m · walk to it, F (D-pad ←) to get in · W walk · Shift run`; return; }
  msg.textContent = who ? who : `ON FOOT · WASD move · mouse look (click to lock) · Shift sprint · Space jump, again to double jump${walker.gliding ? ' · GLIDING' : ''} · V ${walker.firstPerson ? 'third' : 'first'} person · F ${d < 5 ? 'get in' : `back in (vehicle ${d} m)`}${walker.swimming ? ' · swimming' : walker.wade > 0.2 ? ' · wading' : ''}`;
}
function airReady(): void {
  if (!air) return;
  addMenuCard('AIRFIELD', air.spec.name, 'Prop planes · helicopter · skydiving · fly the whole map', '#7fd1ff', () => {
    const a = air?.apron(); if (!a) return;
    hideBrief(); freeSpawn = { p: [a.x, a.z], q: a.q }; nextVehicle = 'car'; startDrive('free'); pendingWalk = true;   // after startDrive: its teardown clears the flag
    showBanner('WALK TO A PLANE OR THE HELICOPTER', 'PRESS F (D-PAD ←) TO GET IN', 3200);
  });
}
const AIR_KEYS = (): Parameters<Air['step']>[1] => {
  const pad = driveInput.axes;
  return { up: keys.has('KeyW'), down: keys.has('KeyS'), left: keys.has('KeyA'), right: keys.has('KeyD'), q: keys.has('KeyQ'), e: keys.has('KeyE'), arrowUp: keys.has('ArrowUp'), arrowDown: keys.has('ArrowDown'),
    arrowLeft: keys.has('ArrowLeft'), arrowRight: keys.has('ArrowRight'), space: keys.has('Space'),
    pad: { steer: pad.steer, throttle: pad.throttle, brake: pad.brake, stickY: pad.stickY, hand: pad.handbrake } };
};
/** flying or skydiving: the aircraft and the skydiver; a crash or a landing puts the player back on foot */
function stepAir(dt: number): void {
  if (!air || !driving) return;
  const end = air.step(dt, AIR_KEYS(), { ground: groundH, water: (x, z) => hAt(x, z) < 1.0 || !!(wild && wild.waterAt(x, z, groundH(x, z)) !== null) });
  if (end === 'crash') {
    const a = air.apron();
    showBanner('CRASHED · BACK AT THE AIRFIELD', 'bad', 2600);
    if (a) walker.exit(a.x, groundH(a.x, a.z), a.z, 0, groundH);
  } else if (end === 'landed') {
    showBanner('NICE LANDING', 'ok', 1800);
    walker.exit(air.diver.pos.x, air.diver.pos.y, air.diver.pos.z, air.diver.yaw, groundH); walker.pos.copy(air.diver.pos);
  }
  if (air.flying || air.diving) msg.textContent = air.hud(groundH);
  { const ax = driveInput.axes; if (!driveInput.touchMode && ax.connected && ax.throttle + ax.brake + Math.abs(ax.steer) + Math.abs(ax.stickY) > 0.3) flightPadLabels = true; }   // a stick or a trigger really moved (a held button is not enough: a stuck D-pad kept the labels on the pad)
  flightHud.update(air.telemetry(groundH), flightPadLabels);
}
// ---------- satnav (free roam) ----------
// N opens the destination search; a click on the world map (M) sets a waypoint. The road graph covers every drivable road (country and town roads, the city
// streets, the scenic roads, the highways, the drives into the venues and the airfield); it is built the first time the satnav is used.
let satnavUi: SatnavUi | null = null, satnavBuilding: Promise<SatnavUi | null> | null = null;
let satnavRoadList: (RoadInput & { name?: string | null })[] | null = null;              // the graph's roads, kept so a found hidden road can be added
const TOWN_STREETS = ['Main Street', 'Elm Street', 'Maple Avenue', 'Church Street', 'Mill Street', 'Oak Street', 'Lake Street', 'Pine Street', 'Cedar Lane', 'Park Avenue', 'Water Street', 'School Street', 'Walnut Street', 'Chestnut Street', 'Front Street', 'High Street'];
function ensureSatnav(): Promise<SatnavUi | null> {
  if (satnavUi) return Promise.resolve(satnavUi);
  satnavBuilding ??= (async () => {
    const roads: (RoadInput & { name?: string | null })[] = [];
    const city = await regionJson<{ c: string; n?: string; p: number[][] }[]>(BASE + 'city_streets.json');
    let county = 0, town = 0;
    (countryNet?.roads ?? []).forEach((r, i) => {
      const rr = r as { kind: string; xz: number[][]; half?: number; trail?: boolean; town?: boolean };
      if (rr.kind === 'drive' || rr.trail || rr.xz.length < 2) return;
      const coast = rr.xz === meta.coastal_highway.xz, free = rr.xz === meta.freeway.xz;
      const cls: RoadClass = free ? 'highway' : coast ? 'highway' : rr.kind === 'dirt' ? 'dirt' : rr.town ? 'street' : (rr.half ?? 4) >= 6 ? 'avenue' : 'collector';
      const name = free ? 'the Ironport Freeway' : coast ? 'Lakeshore Highway' : rr.kind === 'dirt' ? null : rr.town ? TOWN_STREETS[(town++) % TOWN_STREETS.length] : `County Road ${++county}`;
      roads.push({ id: 'c' + i, cls, pts: rr.xz.map((q) => [q[0], q[1]] as [number, number]), name });
    });
    (city ?? []).forEach((r, i) => {
      if (r.p.length < 2) return;
      const cls: RoadClass = r.c === 'freeway' ? 'highway' : r.c === 'ramp' ? 'ramp' : r.c === 'arterial' ? 'avenue' : 'street';
      roads.push({ id: 's' + i, cls, pts: r.p.map((q) => [q[0], q[1]] as [number, number]), name: r.n && !/^S I |^I /.test(r.n) ? r.n.replace(/ St$/, ' Street').replace(/ Ave$/, ' Avenue').replace(/ Blvd$/, ' Boulevard').replace(/ Rd$/, ' Road') : null });
    });
    scenicData.forEach((r, i) => { if (r.xz.length > 1) roads.push({ id: 'sc' + i, cls: 'collector', pts: r.xz.map((q) => [q[0], q[1]] as [number, number]), name: r.name }); });
    (hiddenInst?.found() ?? []).forEach((r) => roads.push({ id: 'hid-' + r.id, cls: r.surface === 'gravel' ? 'dirt' : 'collector', pts: r.xz.map((q) => [q[0], q[1]] as [number, number]), name: r.name }));   // a hidden road is on the satnav once found
    satnavRoadList = roads;
    const nav = new Satnav(roads);
    console.log('satnav graph', JSON.stringify(nav.graph.stats));
    satnavUi = new SatnavUi(nav, satnavPlaces, () => (driving ? { x: driving.ps.pos.x, z: driving.ps.pos.z } : null), (on) => setMusicDuck(on ? 0.35 : 1));
    return satnavUi;
  })().catch((e) => { console.warn('satnav failed', e); return null; });
  return satnavBuilding;
}
function satnavPlaces(): Place[] {
  const out: Place[] = [];
  for (const t of RURAL_TOWNS) out.push({ name: t.name, x: t.x, z: t.z, kind: 'town' });
  for (const p of meta.places) out.push({ name: p.name, x: p.xz[0], z: p.xz[1], kind: 'place' });
  for (const [n, x, z] of NORTH_PLACES) out.push({ name: n, x, z, kind: 'place' });
  for (const st of festivalData?.sites ?? []) out.push({ name: st.name, x: st.x, z: st.z, kind: 'festival' });
  for (const v of venues?.landmarks() ?? []) out.push({ name: v.name, x: v.x, z: v.z, kind: 'venue' });
  for (const t of wild?.list() ?? []) out.push({ name: t.name + ' trailhead', x: t.start[0], z: t.start[1], kind: t.kind === 'boardwalk' ? 'marsh' : 'trail' });
  if (air) out.push({ name: air.spec.name, x: air.spec.x, z: air.spec.z, kind: 'airfield' });
  out.push({ name: KIPT.name, x: KIPT_AT[0], z: KIPT_AT[1], kind: 'airport' });
  const head = saltMineFound();
  if (head) out.push({ name: 'Salt Mine · No. 2 Shaft', x: head.x, z: head.z, kind: 'venue' });
  return out;
}
function openSatnav(): void {
  if (!driving || driving.circuitId !== 'free') { showBanner('THE SATNAV WORKS IN FREE ROAM', 'bad', 1400); return; }
  keys.clear();
  void ensureSatnav().then((ui) => ui?.openPicker(() => keys.clear()));
}
/** each frame in free roam: guidance, the voice, the HUD panel and the route on the minimap */
function stepSatnav(dt: number): void {
  if (!satnavUi || !driving) return;
  const free = driving.circuitId === 'free', onFoot = walker.active || !!air?.flying || !!air?.diving;
  const g = free ? satnavUi.update(dt, driving.ps.pos.x, driving.ps.pos.z, Math.max(0, driving.ps.forwardSpeed), !onFoot) : null;
  const r = satnavUi.route;
  racingHud.setGpsRoute(free && r ? r.pts.filter((_, i) => i % 2 === 0 || i === r.pts.length - 1) : [], free && r ? r.dest : null);
  void g;
}
function trailsReady(): void {
  if (!wild) return;
  addMenuCard('TRAILS & MARSHES', 'Off-road and walking trails', `${wild.trails.filter((t) => t.spec.kind !== 'boardwalk').length} trails · ${wild.data.marshes.length} marshes with boardwalks · fast travel`, '#9be26b', openTrailsBrief);
}
function openTrailsBrief(): void {
  if (!wild) return;
  preset('overview', true);
  const list = wild.list();
  const kinds: [string, string][] = [['jeep', '4x4 TRAILS · your car'], ['moto', 'ENDURO SINGLE-TRACK · motorbike'], ['hike', 'WALKING TRAILS · on foot'], ['boardwalk', 'MARSH BOARDWALKS · on foot']];
  briefEl.style.borderColor = '#9be26b88';
  briefEl.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><span style="width:8px;height:8px;border-radius:50%;background:#9be26b;box-shadow:0 0 10px #9be26b"></span><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:#9be26b">THE WILD</span></div>
    <div style="font:800 26px Outfit,sans-serif;margin:4px 0 6px">Trails &amp; marshes</div>
    <div style="font:400 12px Inter,sans-serif;color:rgba(255,255,255,.7);margin-bottom:8px">Pick a trailhead. In free roam, F gets you out to walk (Shift runs, Space jumps) and F by the vehicle gets you back in.</div>
    <div style="max-height:46vh;overflow:auto;padding-right:6px">${kinds.map(([k, title]) => `<div style="font:600 10px Outfit,sans-serif;letter-spacing:.22em;color:rgba(208,188,255,.85);margin:10px 0 4px">${title}</div>` + list.filter((t) => t.kind === k).map((t) => `<button class="tr" data-t="${t.id}" style="display:block;width:100%;text-align:left;margin:4px 0;padding:8px 14px;border-radius:16px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#fff;cursor:pointer"><b style="font:700 13px Outfit,sans-serif">${esc(t.name)}</b> <span style="font:500 11px Inter,sans-serif;color:${t.color}">${t.km.toFixed(1)} km${t.climb ? ` · ${t.climb} m climb` : ''}</span></button>`).join('')).join('')}</div>
    <button id="briefBack" style="margin-top:10px;height:42px;padding:0 24px;background:rgba(255,255,255,.06);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:999px;font:600 12px Outfit,sans-serif;letter-spacing:.18em;cursor:pointer">BACK</button>`;
  briefEl.style.display = 'block';
  briefEl.querySelectorAll<HTMLButtonElement>('.tr').forEach((b) => {
    const t = list.find((x) => x.id === b.dataset.t)!;
    b.onmouseenter = () => look(new THREE.Vector3(t.start[0] - 500, 900, t.start[1] + 800), new THREE.Vector3(t.start[0], 0, t.start[1]));
    b.onclick = () => {
      hideBrief();
      freeSpawn = { p: t.start, q: t.ahead };
      nextVehicle = t.kind === 'moto' ? 'moto' : 'car';
      startDrive('free');
      pendingWalk = t.kind === 'hike' || t.kind === 'boardwalk';                     // after startDrive: its teardown clears the flag
    };
  });
  (document.getElementById('briefBack') as HTMLElement).onclick = () => preset('overview');
}
function setupRun(id: string, courier?: 'rookie' | 'pro' | 'legend', pursuitRole?: PursuitRoleChoice): void {
  teardownRun();
  const gen = runGen;
  lastLapCount = lap?.laps ?? 0;
  raceStartLaps = lastLapCount;
  lastCompLap = 1;
  raceClockStart = 0;
  if (pursuitRole && driving) {
    pursuitMode = new CopsAndRobbersMode(pursuitRole, driving.pos, driving.yaw, groundH);
    scene.add(pursuitMode.group);
    pursuitHudEl.style.display = 'block';
    msg.textContent = `${pursuitMode.statusText} · [G] SIREN · [F] ON FOOT`;
    syncPoliceControlsUi();
    return;
  }
  if (courier) { delivery = new DeliveryGame(courier, deliverySpots(), scene, groundH, () => preset('overview')); return; }
  if (id === 'free' && pendingVenue) { startVenueRun(); return; }                   // a derby or a truck pull: no traffic, no challenges
  if (id === 'free') {
    const hwPts = meta.coastal_highway.xz.map((p) => new THREE.Vector3(p[0], hAt(p[0], p[1]) * exag, p[1]));
    const subPts = streetRuns.slice(0, 12).flatMap((r) => r.p.map((p) => new THREE.Vector3(p[0], hAt(p[0], p[1]) * exag, p[1])));
    trafficMgr = new TrafficManager({ i196Samples: hwPts, suburbSamples: subPts, terrainHeight: groundH }, 18);
    let tvIdx = 0;
    for (const tv of trafficMgr.vehicles) {
      const idx = tvIdx++;
      const paintHex = new THREE.Color(tv.paintHex).getHex();
      const m = makeTrafficOrAiCarMesh(paintHex, idx % 4 === 0 ? 'exotic-wedge' : 'sport-coupe');
      m.position.copy(tv.pos);
      m.rotation.y = tv.yaw;
      trafficGroup.add(m);
      trafficMeshes.push(m);
      if (TRAFFIC_SCAN_IDS.length > 0) {
        const trafficId = TRAFFIC_SCAN_IDS[idx % TRAFFIC_SCAN_IDS.length];
        // Stagger traffic scan-car upgrades so spawning free roam never stalls the GPU on frame 1
        setTimeout(() => {
          if (gen !== runGen || !m.parent) return;
          void loadScanOpponentCar(trafficId, paintHex, 'traffic').then((realTraffic) => {
            if (gen !== runGen || !m.parent) return;
            while (m.children.length) m.remove(m.children[0]);
            m.add(realTraffic);
            m.userData.update = realTraffic.userData.update;
            carProbe?.apply(m, 0.78);
          }).catch(() => { /* keep fallback */ });
        }, 450 + idx * 160);
      }
    }
    challengeMgr = new OpenWorldChallengeManager(festivalData);
    return;
  }
  const course = circuitCoursePath(id);
  const isClosed = course.closed;
  const pts = course.pts;
  if (pts.length < 8) return;
  runTracker = new RunTracker(id, refParSec(pts, isClosed, course.halfWidth));
  const vecPts = pts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
  competition = new CompetitionEngine();
  competition.attachNpu(apexNpu);
  const leanAiGrid = USE_WEBGPU && (perfTier !== 'high' || fastHigh);   // 12-17: iGPU pace mode too (a 12-car hero field was ~650 of the race view's draws); gridOpponentIds matches
  const lapBrief = Object.values(BRIEFS).find((b) => b.drive === id);
  const totalLaps = lapsFor(id, lapBrief ? lapInfoFromBrief(lapBrief.lines[0] ?? '', isClosed) : { lengthM: pathLen(pts), closed: isClosed, oneLap: false });
  const bikeField = meta.circuits[id]?.kind === 'motocross' || meta.circuits[id]?.kind === 'supercross';   // the venues' motocross and supercross: a field of riders
  // every rival drives its own car's real spec (raceField.ts), the player's slot (last on the grid) the player's car
  const fieldIds = gridOpponentIds(id), fieldSpecs = fieldIds.map(rivalSpec);
  const gridSpecs = fieldIds.length && fieldSpecs.every((sp) => sp) ? [...(fieldSpecs as NonNullable<(typeof fieldSpecs)[number]>[]), SOV_SPEC] : [CARS.kestrel, CARS.aurelia];
  const gridGround = (x: number, z: number): number => circuitGroundH(id, x, z);
  competition.createGrid(vecPts, gridSpecs, gridGround, { totalLaps, includePlayer: true, totalCars: leanAiGrid ? 6 : 12, halfWidth: course.halfWidth, barrierHalfWidth: course.barrierFace });
  const aiVariants: RivalCarVariant[] = ['gt-track', 'exotic-wedge', 'gt-track', 'sport-coupe'];
  let aiVarIdx = 0;
  for (const r of competition.racers) {
    if (r.isPlayer) continue;
    const idx = aiVarIdx++;
    if (bikeField) {
      const rig = makeWorldRig('moto', new THREE.Color(r.paintHex).getHex()), m = new THREE.Group();
      m.add(rig.group); m.userData.update = rig.update; m.position.copy(r.state.pos); m.rotation.y = r.state.yaw;
      aiGroup.add(m); aiMeshes.push(m);
      continue;
    }
    const oppCarId = fieldIds[idx] ?? RACE_OPPONENT_SCAN_IDS[idx % RACE_OPPONENT_SCAN_IDS.length];   // the body of the car it really drives
    const m = makeTrafficOrAiCarMesh(r.paintHex, aiVariants[idx % aiVariants.length]);
    groundYHint = r.state.pos.y;
    m.position.set(r.state.pos.x, Math.max(r.state.pos.y, carFloorY(r.state.pos.x, r.state.pos.z, r.state.yaw)), r.state.pos.z);   // on its wheels from the first frame (the intro shows the grid before the race loop places it)
    groundYHint = null;
    m.rotation.y = r.state.yaw;
    aiGroup.add(m);
    aiMeshes.push(m);
    // Streamlined GT-R scan opponents ('traffic' on iGPUs = ~12 draws/car instead of ~85 draws/car, cutting 1,017 AI draws -> ~72 draws!)
    const oppQuality = leanAiGrid ? 'traffic' : 'hero';
    m.userData.opp = { id: oppCarId, paint: r.paintHex, quality: oppQuality };        // a replay swaps lean opponents up to the hero build (setReplayHeroCars)
    setTimeout(() => {
      if (gen !== runGen || !m.parent) return;
      void loadScanOpponentCar(oppCarId, r.paintHex, oppQuality).then((realOpp) => {
        if (gen !== runGen || !m.parent) return;
        while (m.children.length) m.remove(m.children[0]);
        m.add(realOpp);
        m.userData.update = realOpp.userData.update;
        carProbe?.apply(m, 0.85);
      }).catch(() => { /* keep sculpted fallback */ });
    }, 40 + idx * 140);
  }
  // Only open point-to-point stages (like Pinewood Rally) use single-pass PathProgress; all closed circuits use multi-lap competition tracking!
  stagePath = isClosed ? null : new PathProgress(pts);
}
function finishRun(timeSec: number, lapsDone = 1): void {
  if (!runTracker || victoryCine?.active) return;
  const circuitId = driving?.circuitId ?? runTracker.eventId;
  const topMph = runTracker.top * 2.23694;
  const playerRacer = competition?.racers.find((r) => r.isPlayer);
  const position = playerRacer?.position ?? 1;
  const totalRacers = competition?.racers.length ?? 1;
  const totalRaceSec = raceClockStart > 0 ? Math.max(timeSec, driveClock - raceClockStart) : timeSec;
  const bestLapSec = playerRacer?.bestLapSec ?? (circuitId === 'ironport_grand_circuit' ? lap?.best : null) ?? timeSec;
  const standings: RaceFinishStanding[] = competition
    ? [...competition.racers]
        .sort((a, b) => a.position - b.position)
        .map((r) => ({ position: r.position, driverName: r.isPlayer ? 'You' : r.driverName, carName: r.carName, gapSec: r.gapToLeaderSec, isPlayer: r.isPlayer }))
    : [{ position: 1, driverName: 'You', carName: garage.active ? `${garage.def(garage.active.uid)?.make ?? ''} ${garage.def(garage.active.uid)?.name ?? ''}`.trim() : 'Kestrel Sovereign GT-R', gapSec: 0, isPlayer: true }];

  const r = runTracker.take(bestLapSec, Math.max(1, lapsDone), { ...assist });
  play.emit('race_finish', { pos: position === 1 ? 'p1' : position === 2 ? 'p2' : position === 3 ? 'p3' : position <= 8 ? 'p4_8' : 'p9_up', ms: Math.round(totalRaceSec * 1000), laps: lapsDone, of: totalRacers, track: circuitId });
  play.emit('level_done', { level: circuitId, ms: Math.round(totalRaceSec * 1000) });
  const o = garage.recordRun(r);
  const courseName = RUN_NAMES[r.eventId] ?? meta.circuits[r.eventId]?.name ?? r.eventId;

  // Enter live 3D Victory Cutscene (cinematic hero orbit around the finishing car) + Post-Race Results & 12s Auto-Replay
  driveHud.style.display = 'none';
  countEl.style.display = 'none';
  photoBtn.style.display = 'none';
  setMusicDuck(0.28);
  victoryCine = { active: true, elapsed: 0, circuitId, dismissUi: null };
  const canReplay = replay.n >= 12;
  const ui = showRaceResultsOverlay({
    courseName,
    position,
    totalRacers,
    raceTimeText: fmtT(totalRaceSec),
    bestLapText: fmtT(bestLapSec),
    parTimeText: fmtT(r.parSec),
    topMph,
    standings,
    outcome: o,
    canReplay,
    autoReplaySec: 12,
    onReplay: () => {
      if (victoryCine) { victoryCine.dismissUi = null; victoryCine.active = false; }
      if (replay.start()) {
        driveHud.style.display = 'none';
        countEl.style.display = 'none';
        gameAudio.setPaused(false);
      }
    },
    onRestart: () => {
      clearVictoryCine();
      introSkipNext = true;                                               // broadcast intro: a restart skips the show
      startDrive(circuitId);
    },
    onContinue: () => {
      clearVictoryCine();
      preset('overview');
    },
  });
  victoryCine.dismissUi = ui.dismiss;
}
function garageStep(dt: number, s: DriveState, bumped: boolean): void {
  if (s.lock > 0 || s.readyHold > 0 || victoryCine?.active) return;
  const ps = s.ps;
  if (delivery) { delivery.update(dt, { x: s.pos.x, z: s.pos.z, speedMps: Math.abs(ps.forwardSpeed), hit: bumped }, s.yaw); return; }
  if (!runTracker) return;
  if (raceClockStart <= 0) raceClockStart = driveClock;
  runTracker.sample(dt, { x: s.pos.x, z: s.pos.z, speedMps: ps.speedMps, drifting: ps.isDrifting, hit: bumped, wet: wx.cur.wet });

  const isClosed = CLOSED_CIRCUITS.has(s.circuitId);
  if (isClosed) {
    const playerRacer = competition?.racers.find((r) => r.isPlayer);
    const totalLaps = competition?.totalLaps ?? 3;
    if (s.circuitId === 'ironport_grand_circuit' && lap && lap.laps > lastLapCount) {
      lastLapCount = lap.laps;
      const raceLapsDone = lap.laps - raceStartLaps;
      if (lap.last) {
        if (raceLapsDone < totalLaps) {
          // Non-blocking top toast on intermediate laps — never obstructs the player mid-race!
          showBanner(`LAP ${raceLapsDone}/${totalLaps} · ${fmtT(lap.last)}${lap.best === lap.last ? ' · BEST' : ''} · P${playerRacer?.position ?? 1}/${competition?.racers.length ?? 12}`, lap.best === lap.last ? 'gold' : 'ok', 2400);
        } else if (!stageFinished) {
          stageFinished = true;
          finishRun(lap.best ?? lap.last, totalLaps);
        }
      }
    } else if (s.circuitId !== 'ironport_grand_circuit' && playerRacer) {
      if (playerRacer.lap > lastCompLap) {
        const doneLap = playerRacer.lap - 1;
        lastCompLap = playerRacer.lap;
        if (!playerRacer.finished && doneLap < totalLaps) {
          const lt = playerRacer.lastLapSec ? ` · ${fmtT(playerRacer.lastLapSec)}` : '';
          const bestTag = playerRacer.lastLapSec && playerRacer.bestLapSec === playerRacer.lastLapSec ? ' · BEST' : '';
          showBanner(`LAP ${doneLap}/${totalLaps}${lt}${bestTag} · P${playerRacer.position}/${competition!.racers.length}`, bestTag ? 'gold' : 'ok', 2400);
        }
      }
      if (playerRacer.finished && !stageFinished) {
        stageFinished = true;
        const finishT = playerRacer.bestLapSec ?? playerRacer.lastLapSec ?? Math.max(10, driveClock - raceClockStart);
        finishRun(finishT, totalLaps);
      }
    }
  } else if (stagePath) {
    stagePath.update(s.pos.x, s.pos.z, performance.now() / 1000);
    if (stagePath.done && !stageFinished) {
      stageFinished = true;
      finishRun(performance.now() / 1000 - stagePath.t0, 1);
    }
  }
}
interface DriveIntroDrone {
  active: boolean;
  t: number;
  dur: number;
  startedAt: number;
  /** wall-clock time of the previous swoop frame (ms) */
  lastAt: number;
  /** seconds of swoop actually shown: frame gaps are capped, so a compile stall on the first drive frame does not count as flight time */
  wall: number;
  vegWarmed: boolean;
  grassWarmed: boolean;
  treesWarmed: boolean;
  wxWarmed: boolean;
  /** smoothed frame step (s): uneven frames don't make the swoop lurch */
  dtS: number;
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  p2: THREE.Vector3;
  fromLook: THREE.Vector3;
  fromFov: number;
  fromNear: number;
}
let driveIntro: DriveIntroDrone | null = null;
// ---------- broadcast intro (src/broadcast/): a race opens on a news or radio show that runs while the race loads, then drops out of the clouds into the fly-in ----------
/** ?intro=off | festival | circuit (forces the format) | skip (marks it seen: skippable); read at each race start */
const introQ = (): string | null => new URLSearchParams(location.search).get('intro');
let bIntro: BroadcastIntro | null = null;                                 // on air: owns the camera
let bIntroOut: BroadcastIntro | null = null;                              // handed off: its clouds part over the fly-in
let introFormatNext: IntroFormat | null = null;                           // set by festival / venue events before startDrive
let introSkipNext = false;                                                // restarts go straight to the fly-in
let introEventNext: { tag: string; name: string; lines: string[] } | null = null;   // a venue event's own briefing, for the show's facts
/** the name on the broadcast: the driver name chosen in the game, else the Plajah name when signed in, else "Driver" */
function driverName(): string { return resolveDriverName(garage.save.driverName, plajahName).name; }
/** the race can start smoothly: the player's car, the grid's scenery and the race's shaders are in (plus the performance session's signal, when it lands) */
function introRaceReady(): boolean {
  const s = driving;
  if (!s) return true;
  const needCity = s.circuitId === 'ironport_grand_circuit' || s.circuitId === CIV || s.circuitId === HARB || s.circuitId === IND;
  const extra = (window as unknown as { __apexRaceReady?: () => boolean }).__apexRaceReady;
  const elapsed = performance.now() - s.readyStartedAt;
  return (!!s.car.userData.scanReady || elapsed > 2200) && (!needCity || elapsed > 1200 || cityGridReady(s.circuitId)) && (!extra || extra());
}
/** the drone fly-in from a given pose (the intro's clouds) down to the chase camera behind the player's grid slot */
function beginFlyIn(from: THREE.Vector3, look: THREE.Vector3, fov: number, near: number): void {
  const s = driving;
  if (!s) return;
  const sny = Math.sin(s.yaw), cny = Math.cos(s.yaw), sx = s.pos.x, sz = s.pos.z, sy = s.pos.y;
  const dist = from.distanceTo(s.pos);
  // Broadcast intro already showcased the venue; keep the drop from the clouds brisk (~1.8-2.3 s) so 3-2-1 starts cleanly behind the car
  const dur = Math.min(2.3, Math.max(1.6, 1.05 + Math.log10(Math.max(10, dist)) * 0.42));
  const p1 = from.clone().lerp(s.pos, 0.42);
  p1.y = Math.max(p1.y, sy + Math.min(220, dist * 0.20));
  const p2 = new THREE.Vector3(sx - sny * 30 + cny * 10, Math.max(groundH(sx - sny * 30, sz - cny * 30) + 10, sy + 14), sz - cny * 30 - sny * 10);
  driveIntro = { active: true, t: 0, dur, startedAt: 0, lastAt: 0, wall: 0, vegWarmed: false, grassWarmed: false, treesWarmed: false, wxWarmed: false, dtS: 0, p0: from.clone(), p1, p2, fromLook: look.clone(), fromFov: fov, fromNear: near };
  s.lock = s.circuitId === 'free' ? 0 : 3.0;
  s.goShow = 0;
  s.wasLocked = s.lock > 0;
}
function endBroadcastIntro(): void { bIntro?.dispose(); bIntro = null; bIntroOut?.dispose(); bIntroOut = null; }
let pitRoad: PitRoad | null = null;
/** circuits that get a pit road, and where their start/finish line is along their route (m) */
const PIT_CIRCUITS: Record<string, number> = { ironport_grand_circuit: 90, ironworks_industrial_circuit: 0, harbor_district_circuit: 0, civic_riverfront_circuit: 0, great_lakes_cliff_raceway: 0, superior_range_circuit: 0, escarpment_circuit: 0 };
let pitSites: Map<string, { plan: PitPlan; near: (x: number, z: number, pad: number) => boolean }> | null = null;
let pitPlanning = false, pitRetryAt = 0;
/** each circuit's pit road site, planned once from the circuit data (the start/finish straight, the inside first, clear of the track, water, buildings and
 *  other roads); trees, grass and props keep off them from then on, and a race builds its pit road there */
function pitSiteMap(): typeof pitSites {
  if (pitSites || pitPlanning) return pitSites;
  if (!meta?.circuits || !heights || performance.now() < pitRetryAt) return null;      // not before the terrain is in
  pitPlanning = true;
  const out = new Map<string, { plan: PitPlan; near: (x: number, z: number, pad: number) => boolean }>();
  try {
    for (const [id, startM] of Object.entries(PIT_CIRCUITS)) {
      const c = (meta.circuits as Record<string, { xz: number[][] } | undefined>)[id];
      if (!c?.xz?.length) continue;
      const base = {
        route: c.xz.map((q) => ({ x: q[0], z: q[1] })), startM, bays: 10, minBays: 6, trackHalf: (COURSE_R[id] ?? 6.5) - 1.5,
        groundH: (x: number, z: number) => meshH(x, z), wet: (x: number, z: number) => hAt(x, z) < 1.5,
      };
      let street = false;
      let plan = planPitRoad({ ...base, blocked: (x, z) => insideBuilding(x, z, 1) || paintedRoad(x, z, 0.3) });
      if (!plan) {                                                                      // a street circuit: the paddock goes on closed side streets and
        plan = planPitRoad({ ...base, blocked: (x, z) => insideBuilding(x, z, 1) });   // car parks, as on a real one; never on a building, water or the track
        street = !!plan;
      }
      if (plan) out.set(id, { plan, near: pitFootprint(plan) });
      console.info('[apex] pit road', id, plan ? { side: plan.side, inside: plan.inside, bays: plan.bays, street } : 'none: no straight at the start that takes a pit lane');
    }
  } catch (e) { console.warn('[apex] pit road plan', e); pitPlanning = false; pitRetryAt = performance.now() + 2000; return null; }   // try again shortly; never cache a failed plan
  pitPlanning = false;
  pitSites = out;
  return pitSites;
}
function pitOpening(id: string, x: number, z: number): boolean {
  const site = pitSiteMap()?.get(id);
  return !!site && site.near(x,z,2) && !!pitSection(site.plan,x,z)?.merge;
}
function pitNear(x: number, z: number, pad: number): boolean {
  const m = pitSiteMap();
  if (!m) return false;
  for (const v of m.values()) if (v.near(x, z, pad)) return true;
  return false;
}
/** a circuit race's pit road, on its planned site: one garage per car on the grid */
function placePitRoad(racers: { driverName: string; paintHex: number; isPlayer: boolean; position: number }[], me: string, circuitId: string): void {
  pitRoad?.dispose(); pitRoad = null;
  const site = pitSiteMap()?.get(circuitId);
  if (!site || racers.length < 2) { console.info('[apex] pit road not built', circuitId, site ? 'grid < 2' : 'no site'); return; }
  const grid = [...racers].sort((a, b) => a.position - b.position);
  try {
    pitRoad = buildPitRoad(site.plan, grid.map((r) => ({ name: r.isPlayer ? me : r.driverName, number: carNumberFor(r.isPlayer ? me : r.driverName), color: r.paintHex, isPlayer: r.isPlayer })), groundH);
    scene.add(pitRoad.group);
    const b = pitRoad.playerBay;
    console.info('[apex] pit road built', circuitId, b ? { x: Math.round(b.door.x), y: Math.round(b.door.y), z: Math.round(b.door.z) } : 'no player bay');
    if (USE_WEBGPU) void (renderer as unknown as { compileAsync?: (o: THREE.Object3D, c: THREE.Camera, s: THREE.Scene) => Promise<unknown> }).compileAsync?.(pitRoad.group, camera, scene)?.catch(() => undefined);
  } catch (e) { console.warn('[apex] pit road', e); pitRoad = null; }
}
(window as unknown as { apexOpenBrief: (id: string) => void }).apexOpenBrief = (id) => openBrief(id);   // capture scripts: the player's START path (briefing, warm-up, START)
(window as unknown as { apexIntro: () => unknown }).apexIntro = () => (bIntro ? { ...bIntro.timeline.state, ready: introRaceReady() } : bIntroOut ? { phase: 'flyin' } : null);   // capture scripts / console
/** a car number that stays with the driver's name */
function carNumberFor(name: string): number { let h = 7; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return 2 + (h % 98); }

function createCopInterceptorSpec(): CarSpec {
  const def = CAR_BY_ID['vernon_police'];
  const base = def ? stockSpec(def) : structuredClone(CARS.kestrel);
  base.id = 'vernon_police';
  base.manufacturer = 'Vernon';
  base.model = 'Police Interceptor';
  base.topSpeedMps = Math.max(base.topSpeedMps, 79);
  base.corneringGrip = Math.max(base.corneringGrip, 1.09);
  base.engine.soundBank = 'muscle_v8';
  base.engine.name = '5.7L Pursuit V8';
  return base;
}

function attachPoliceLightbar(car: THREE.Group, roofY = 1.355, barZ = -0.34): void {
  const existing = car.getObjectByName('police-lightbar');
  if (existing) car.remove(existing);
  const bar = new THREE.Group();
  bar.name = 'police-lightbar';
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x12151c, metalness: 0.78, roughness: 0.28 });
  // Bolted aluminum stanchion feet extending cleanly down into the roof crown so the lightbar NEVER floats!
  for (const sx of [-0.42, 0.42]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, 0.20), frameMat);
    foot.position.set(sx, -0.02, 0);
    bar.add(foot);
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.036, 0.23), frameMat);
  base.position.set(0, 0.024, 0);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.018, 0.20), frameMat);
  cap.position.set(0, 0.094, 0);
  const centerDiv = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.064, 0.22), frameMat);
  centerDiv.position.set(0, 0.062, 0);
  const redL = new THREE.Mesh(
    new THREE.BoxGeometry(0.43, 0.062, 0.21),
    new THREE.MeshStandardMaterial({ color: 0xff1e2d, emissive: 0xff1e2d, emissiveIntensity: 0.16, roughness: 0.18, metalness: 0.1 }),
  );
  redL.position.set(-0.275, 0.062, 0);
  const blueR = new THREE.Mesh(
    new THREE.BoxGeometry(0.43, 0.062, 0.21),
    new THREE.MeshStandardMaterial({ color: 0x1e88ff, emissive: 0x1e88ff, emissiveIntensity: 0.16, roughness: 0.18, metalness: 0.1 }),
  );
  blueR.position.set(0.275, 0.062, 0);
  bar.add(base, cap, centerDiv);
  mergeByMaterial(bar);
  bar.add(redL, blueR);
  bar.position.set(0, roofY, barZ);
  car.add(bar);
  car.userData.sirenLights = [redL, blueR];
}

/** where a circuit's race starts: the grid point p and a point q ahead of it along the start straight (free roam: the coastal highway spawn) */
function circuitStartXZ(id: string): { p: number[]; q: number[] } | null {
  if (id === 'free') { const hw = meta.coastal_highway.xz; return { p: hw[hw.length - 22], q: hw[hw.length - 26] }; }
  const c = meta.circuits[id];
  if (id === 'great_lakes_cliff_raceway' && cliffDesign) { const d = cliffDesign.pts; return { p: [d[2].x, d[2].z], q: [d[6].x, d[6].z] }; }     // the engineered line, not the raw survey points (up to 14 m off it)
  const cp = cityPath, cn = cp.length;
  if (id === 'ironport_grand_circuit' && cn > 8) return { p: [cp[cn - 8].x, cp[cn - 8].z], q: [cp[cn - 7].x, cp[cn - 7].z] };     // the grid, about 40 m behind the line
  if (!c || c.xz.length < 5) return null;
  return { p: c.xz[0], q: c.xz[4] };
}
/** True once the buildings around this circuit's start line are placed and drawable (always true once the whole city is in, or when there is no city). */
function cityGridReady(id: string): boolean {
  return cityFullyBuilt || (cityNearReady && cityFocus?.id === id);
}
/**
 * A circuit came into focus on the map screen (its card hovered, its briefing opened) or a race is starting: load its start line first. buildCity re-sorts what is
 * left of its queue around the new start line and draws those buildings as soon as they are in, so START does not wait for them.
 */
function focusCircuitLoad(id: string): void {
  const s = circuitStartXZ(id);
  if (!s) return;
  if (cityFocus?.id !== id) {
    cityFocus = { x: s.p[0], z: s.p[1], id };
    cityFocusVersion++;
    cityNearReady = false;
    cityFocusChanged?.();
  }
  if (driving) return;
  void warmDriveView(id);
  // refill the rivals' pool for the next race (the last one used it up); their pipelines compiled with the first warm-up, so this is only the build
  if (driveWarmed.has(id)) void prebuildRaceOpponents(gridOpponentIds(id)).catch(() => undefined);
}
// ---------- drive-view pipeline warm-up ----------
// The map screen draws straight to the canvas with the forest, traffic, scape, wildlife, vegetation and the car hidden; a race draws through the post pipeline's
// scene pass. So the first race frame built ~180 pipelines (~200 shader programs) at once, and on the WebGL2 backend each program link blocks: a 35-55 s freeze
// right after START. While a circuit's briefing is up, build them in the background instead: the drive-mode groups are switched on just for the synchronous
// part of compileAsync (it gathers its render list before its first await) and compiled for the scene pass's own target and render context.
const DRIVE_WARM_OFF = location.search.includes('nowarm');           // ?nowarm: no pre-compile in the briefing and no hold at START (A/B and a kill switch)
let driveWarmBusy = false;
const driveWarmed = new Set<string>();
const driveCriticalDone = new Set<string>();                        // circuits whose critical pass (what START needs) is compiled
let driveWarmJob: Promise<void> | null = null;
/** while set, frames are not drawn: the race's own objects (AI cars, the dressed grid) compile before its first frame, so it does not freeze on them */

function drivePipelineCount(): number {
  return (renderer as unknown as { _pipelines?: { caches?: Map<unknown, unknown> } })._pipelines?.caches?.size ?? 0;
}
/** compile `cam`'s view of the scene as a race draws it: drive-mode groups on, through the post pipeline when a race uses it */
/**
 * 'critical': what the race's first frames and the drone's descent draw (the car, traffic, forest, scape, wildlife, vegetation, the city's cells and landmarks):
 * START waits for this pass. 'rest': furniture, harbor, zones and the other dressing within `near` of the grid, compiled after it in the background.
 */
function compileDriveView(cam: THREE.Camera, pass: 'critical' | 'rest' | 'start', near?: { x: number; z: number; r: number }, views: THREE.Camera[] = [cam], gridXZ?: { x: number; z: number }): Promise<void> | null {
  const show: THREE.Object3D[] = [];
  const add = (...os: (THREE.Object3D | null | undefined)[]): void => { for (const o of os) if (o) show.push(o); };
  // (parked cars and lots are hidden on closed circuits on mid/low WebGPU, and parked cars alone are ~850 keys: they go in the background pass)
  if (pass === 'start') add(aiGroup, driving?.car, cityBroadcastLights?.group);   // made or dressed by setupRun once START is pressed
  else if (pass === 'critical') add(cityGroup, forestGroup, scapeGroup, streetGroup, signatureTowers?.group, cityBroadcastLights?.group, wildlifeWorld?.group, vegetation?.group, grassField?.group, simLayer?.group, prewarmCar?.parent ? prewarmCar : null, scene);   // scene: its loose top-level meshes
  else add(parked?.group, roofGroup, harborGroup, furnitureGroup, zoneGroup, worldPhys.group, parkingLots?.group, townWalks?.group, refDress?.group, ...cloudLayers.map((l) => l.mesh));
  const tmpS = new THREE.Sphere();
  const grid = near ?? (gridXZ ? { x: gridXZ.x, z: gridXZ.z, r: 2500 } : undefined);
  // what the race's first frames can see: the drone starts at the briefing camera and lands at the grid
  const frusta = views.map((v) => { v.updateMatrixWorld(); return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(v.projectionMatrix, v.matrixWorldInverse)); });
  const was = show.map((o) => o.visible);
  for (const o of show) o.visible = true;
  simLayer?.setMapOverview(false);                                     // street traffic and junction props
  // One object per shader: three keys a shader on the material, the geometry's attributes, receiveShadow and the render context (an instanced or batched mesh
  // is its own key). Compiling every mesh (thousands of furniture pieces) took minutes, so pick one of each and give only those (and the lights, which are part
  // of every shader's key) camera layers of their own. They are drawn unculled: instanced fields still empty on the map screen (traffic) have no bounds yet.
  const touched: { o: THREE.Object3D; mask: number; culled: boolean; visible: boolean }[] = [];
  const reps: THREE.Object3D[] = [];
  const seen = new Set<string>();
  /** world bounds; an instanced mesh's geometry bounds cover one instance at its origin, so use the instances' */
  const worldSphere = (o: THREE.Object3D): THREE.Sphere | null => {
    const im = o as THREE.InstancedMesh;
    if (im.isInstancedMesh) {
      if (im.count === 0) return null;
      if (!im.boundingSphere) im.computeBoundingSphere();
      return im.boundingSphere ? tmpS.copy(im.boundingSphere).applyMatrix4(o.matrixWorld) : null;
    }
    const g = (o as THREE.Mesh).geometry;
    if (!g) return null;
    if (!g.boundingSphere) g.computeBoundingSphere();
    return g.boundingSphere ? tmpS.copy(g.boundingSphere).applyMatrix4(o.matrixWorld) : null;
  };
  const pick = (o: THREE.Object3D, forceVisible: boolean, within?: { x: number; z: number; r: number }): void => {
    const m = o as THREE.Mesh;
    if (!(m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) || !m.material) return;
    const lim = within ?? near;
    const sph = worldSphere(o);
    if (lim && sph && Math.hypot(sph.center.x - lim.x, sph.center.z - lim.z) > lim.r + sph.radius) return;
    if (o.frustumCulled && (!forceVisible || within) && sph && !frusta.some((f) => f.intersectsSphere(sph))) return;   // no bounds yet (empty traffic): compile it anyway
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const g = m.geometry;
    const own = (o as THREE.InstancedMesh).isInstancedMesh || (o as unknown as { isBatchedMesh?: boolean }).isBatchedMesh || ((o as THREE.InstancedMesh).count ?? 0) > 1 || !!m.morphTargetInfluences;
    const key = own ? o.uuid : mats.map((x) => x.uuid).join('+') + '|' + (g ? Object.keys(g.attributes).join(',') + (g.index ? 'i' : '') : '') + '|' + o.receiveShadow + '|' + ((o as THREE.SkinnedMesh).isSkinnedMesh ? 'skin' : o.type);
    if (seen.has(key)) return;
    seen.add(key);
    touched.push({ o, mask: o.layers.mask, culled: o.frustumCulled, visible: o.visible });
    reps.push(o);
    o.frustumCulled = false;
    if (forceVisible) {
      o.visible = true;
      // a parent hidden on the map screen stops the render list from reaching it
      for (let p = o.parent; p && p !== scene; p = p.parent) if (!p.visible) { touched.push({ o: p, mask: p.layers.mask, culled: p.frustumCulled, visible: false }); p.visible = true; }
    }
  };
  const perGroup: string[] = [];
  for (const grp of show) {
    const before = seen.size;
    if (grp === cityGroup) grp.traverse((o) => pick(o, true));        // city cells are hidden by distance culling, not by intent
    else if ((grp === forestGroup || grp === scapeGroup || grp === cityBroadcastLights?.group || grp === scene) && grid) grp.traverse((o) => { if (grp !== scene || o.parent === scene) pick(o, true, grid); });   // hidden on the map screen: take those near the grid
    else grp.traverseVisible((o) => pick(o, false));
    if (seen.size > before) perGroup.push((grp.name || grp.type) + ' ' + (seen.size - before));
  }
  // compileAsync builds its objects one after another, a frame or two each on the WebGL backend: split them over parallel calls (one camera layer each) so the
  // driver compiles several programs at once
  const LANE0 = 24, lanes = Math.max(1, Math.min(8, Math.ceil(reps.length / 16)));
  reps.forEach((o, i) => o.layers.enable(LANE0 + (i % lanes)));
  scene.traverse((o) => { if ((o as THREE.Light).isLight) { touched.push({ o, mask: o.layers.mask, culled: o.frustumCulled, visible: o.visible }); for (let k = 0; k < lanes; k++) o.layers.enable(LANE0 + k); } });
  const jobs: Promise<void>[] = [];
  try {
    for (let k = 0; k < lanes && reps.length; k++) {
      const lc = cam.clone();
      lc.layers.set(LANE0 + k);
      lc.updateMatrixWorld();
      jobs.push(webgpuPost && fxOn
        ? webgpuPost.warm(scene, lc)
        : (renderer as unknown as { compileAsync(s: THREE.Object3D, c: THREE.Camera, t?: THREE.Scene): Promise<void> }).compileAsync(scene, lc, scene));
    }
  } catch (e) {
    console.warn('[apex] drive view compile failed', e);
  } finally {
    for (const t of touched) { t.o.layers.mask = t.mask; t.o.frustumCulled = t.culled; t.o.visible = t.visible; }
    show.forEach((o, i) => { o.visible = was[i]; });
    if (mapMode) simLayer?.setMapOverview(true);
    else if (pass !== 'start') simLayer?.setMapOverview(false);
    console.log('[apex] drive view compile (' + pass + '):', seen.size, 'shader keys in', lanes, 'lanes:', perGroup.join(', '));
  }
  return jobs.length ? Promise.all(jobs).then(() => undefined) : null;
}
/** the rival cars a race on `id` will field, in grid order (setupRun picks them the same way); none for a bike field */
function gridOpponentIds(id: string): string[] {
  const k = meta.circuits[id]?.kind;
  if (k === 'motocross' || k === 'supercross' || !RACE_OPPONENT_SCAN_IDS.length) return [];
  const ai = (USE_WEBGPU && (perfTier !== 'high' || fastHigh) ? 6 : 12) - 1;
  // built round the player's car; the rival level sets how far above it the field reaches (raceField.ts)
  return raceFieldIds(ai, garage.active ? carPi(garage.active) : 840, AI_LEVELS[currentAiLevel()].above);
}
// ---------- weather warm-up ----------
// The rain streaks and the wake on wet roads are hidden until it rains, so their pipelines were built the frame the weather turned: on WebGPU a
// burst of pipeline compiles in the middle of a race, the big frame drop Kenne hit when the rain came in. Build them ahead (the briefing, the
// pre-race intro): the objects are shown just for the synchronous part of compileAsync, on a camera layer of their own, through the race's post pass.
let weatherWarm: Promise<void> | null = null;
const WX_LANE = 31;
/** compile the rain / wet-road pipelines now; safe to call repeatedly (one run). `view`: the camera the race will draw from (defaults to the live one) */
function warmWeather(view?: THREE.Camera): Promise<void> {
  if (weatherWarm) return weatherWarm;
  const cam = view ?? camera;
  cam.updateMatrixWorld();
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  const at = cam.position.clone().addScaledVector(fwd, 6);
  const rain = wx.prepareWarm(at);
  const wakeWas = waterWake.mesh.visible;
  waterWake.mesh.visible = true;
  const objs: THREE.Object3D[] = [rain.obj, waterWake.mesh, spray.points, dust.points];
  const touched: { o: THREE.Object3D; mask: number; culled: boolean }[] = [];
  for (const o of objs) { touched.push({ o, mask: o.layers.mask, culled: o.frustumCulled }); o.layers.enable(WX_LANE); o.frustumCulled = false; }
  scene.traverse((o) => { if ((o as THREE.Light).isLight) { touched.push({ o, mask: o.layers.mask, culled: o.frustumCulled }); o.layers.enable(WX_LANE); } });
  const lc = cam.clone(); lc.layers.set(WX_LANE); lc.updateMatrixWorld();
  const t0 = performance.now(), n0 = drivePipelineCount();
  let job: Promise<void>;
  try {
    job = webgpuPost && fxOn
      ? webgpuPost.warm(scene, lc)
      : (renderer as unknown as { compileAsync(s: THREE.Object3D, c: THREE.Camera, t?: THREE.Scene): Promise<void> }).compileAsync(scene, lc, scene);
  } catch (e) { job = Promise.reject(e); }
  // compileAsync gathered its render list synchronously: put everything back now
  for (const t of touched) { t.o.layers.mask = t.mask; t.o.frustumCulled = t.culled; }
  waterWake.mesh.visible = wakeWas;
  rain.restore();
  // the lens water's canvas texture: allocate and upload it once now, not the first frame a drop lands
  try { (renderer as unknown as { initTexture?: (t: THREE.Texture) => void }).initTexture?.(lensRain.texture); } catch { /* not ready */ }
  weatherWarm = job.then(() => { console.log('[apex] weather warm:', drivePipelineCount() - n0, 'pipelines in', Math.round(performance.now() - t0), 'ms'); })
    .catch((e) => { console.warn('[apex] weather warm failed', e); weatherWarm = null; });
  return weatherWarm;
}
async function warmDriveView(id: string): Promise<void> {
  if (driveWarmBusy || driveWarmed.has(id) || !USE_WEBGPU || !webgpuReady || DRIVE_WARM_OFF) return;
  driveWarmBusy = true;
  let job: Promise<void> | null = null;
  try {
    const t0 = performance.now();
    // the start line's buildings first (they are what the grid camera sees), but never wait long for them
    while (!cityGridReady(id) && cityFocus?.id === id && !driving && performance.now() - t0 < 380) await new Promise((r) => setTimeout(r, 50));
    if (driving || cityFocus?.id !== id || !mapMode) return;
    const s = circuitStartXZ(id);
    if (!s) return;
    const yaw = Math.atan2(s.q[0] - s.p[0], s.q[1] - s.p[1]), sy = Math.sin(yaw), cy = Math.cos(yaw);
    const gy = groundH(s.p[0], s.p[1]);
    const grid = new THREE.PerspectiveCamera(54, camera.aspect, 1, 18000);
    grid.position.set(s.p[0] - sy * 5.8, gy + 1.6, s.p[1] - cy * 5.8);
    grid.lookAt(s.p[0] + sy * 9, gy + 0.95, s.p[1] + cy * 9);
    grid.updateMatrixWorld();
    // the rivals' textured shells, built now (into scancar's pool) instead of during the swoop, and stood on the road ahead of the grid camera
    // for the critical pass, so their pipelines exist before START (capped: a slow build never holds the briefing)
    const rivals = await Promise.race([prebuildRaceOpponents(gridOpponentIds(id)), new Promise<THREE.Group[]>((r) => setTimeout(() => r([]), 450))]);
    if (driving || cityFocus?.id !== id || !mapMode) return;
    const rivalStage = new THREE.Group();
    rivals.forEach((g, i) => { g.position.set(s.p[0] + sy * (12 + i * 6), gy, s.p[1] + cy * (12 + i * 6)); g.rotation.set(0, yaw, 0); rivalStage.add(g); });
    scene.add(rivalStage); rivalStage.updateMatrixWorld(true);
    // the player's car on the grid, if its model is in (the race reuses this prewarmed car)
    const car = prewarmCar && prewarmCar.userData.scanReady ? prewarmCar : null;
    const carParent = car?.parent ?? null, carPos = car?.position.clone();
    if (car) { car.position.set(s.p[0], gy, s.p[1]); car.rotation.y = yaw; if (!car.parent) scene.add(car); car.updateMatrixWorld(true); }
    const n0 = drivePipelineCount();
    const aerial = new THREE.PerspectiveCamera(camera.fov, camera.aspect, 1, 40000);   // the briefing view: where the drone swoop starts
    aerial.position.copy(camera.position);
    aerial.quaternion.copy(camera.quaternion);
    aerial.updateMatrixWorld();
    aerial.updateProjectionMatrix();
    const critical = compileDriveView(grid, 'critical', undefined, [grid, aerial], { x: s.p[0], z: s.p[1] });
    if (car && carPos) { car.position.copy(carPos); if (!carParent) scene.remove(car); car.updateMatrixWorld(true); }
    for (const g of [...rivalStage.children]) { rivalStage.remove(g); g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); }   // compileAsync took its list synchronously
    scene.remove(rivalStage);
    job = (critical ?? Promise.resolve()).catch((e) => console.warn('[apex] drive view compile failed', e));
    driveWarmJob = job;                                                // START waits for this one
    await job;
    console.log('[apex] drive view of', id, 'ready:', drivePipelineCount() - n0, 'pipelines in', Math.round(performance.now() - t0), 'ms');
    driveCriticalDone.add(id);
    if (driveWarmJob === job) driveWarmJob = null;
    if (!driving) await warmWeather(grid);                             // the rain, ready before the race can turn wet
    const rest = driving ? null : compileDriveView(grid, 'rest', { x: s.p[0], z: s.p[1], r: 1500 }, [grid, aerial]);
    if (rest) await rest.catch((e) => console.warn('[apex] drive view compile failed', e));
    driveWarmed.add(id);
    console.log('[apex] drive view of', id, 'warmed:', drivePipelineCount() - n0, 'pipelines in', Math.round(performance.now() - t0), 'ms');
  } finally {
    driveWarmBusy = false;
    if (driveWarmJob === job) driveWarmJob = null;
  }
  if (cityFocus && cityFocus.id !== id && !driving) void warmDriveView(cityFocus.id);       // the focus moved on while this one compiled
}
// Give the critical view a short head start. Remaining shaders warm during the intro.
async function startDriveWhenCompiled(id: string, btn: HTMLButtonElement | null): Promise<void> {
  if (btn?.disabled) return;
  if (USE_WEBGPU && !driving && !driveWarmed.has(id)) {
    focusCircuitLoad(id);
    // Begin the broadcast immediately while the grid streams.
    if (btn) { btn.disabled = false; btn.textContent = 'START'; btn.style.opacity = ''; }
    if (driving || !mapMode || briefEl.style.display === 'none') return;          // the player left the briefing meanwhile
  }
  hideBrief();
  const fromPos = camera.position.clone(), fromQuat = camera.quaternion.clone();
  startDrive(id);
  // Let the first intro frame present before collecting the race shader list.
  const started = driving;
  if (USE_WEBGPU && started && !DRIVE_WARM_OFF) requestAnimationFrame(() => requestAnimationFrame(() => {
    if (driving !== started || !driving || (!bIntro && !driveIntro?.active)) return;
    const first = new THREE.PerspectiveCamera(camera.fov, camera.aspect, 1, 40000);
    first.position.copy(fromPos); first.quaternion.copy(fromQuat); first.updateMatrixWorld();
    const s = circuitStartXZ(id);
    const job = compileDriveView(first, 'start', undefined, [first, camera], s ? { x: s.p[0], z: s.p[1] } : undefined);
    if (job) {
      const t0 = performance.now();
      void job.catch(() => undefined).then(() => console.log("[apex] race objects compiled in background", Math.round(performance.now() - t0), "ms"));
    }
  }));
}
function startDrive(id: string, courier?: 'rookie' | 'pro' | 'legend', pursuitRole?: PursuitRoleChoice): void {
  clearGridCamera();
  lastStart = [id, courier, pursuitRole];
  quickMenu.close();
  const playMode = pursuitRole ? 'race' : courier ? 'race' : id === 'free' ? 'free_roam' : 'race';
  play.emit('level_start', { level: id, mode: playMode });
  void PlajahAndroidRuntimeBridge.setLoadingState(false, true);
  if (id !== 'free') play.emit('race_start', { track: id });
  else play.emit('event');
  // Capture exact live map / circuit-briefing camera pose BEFORE switching out of map mode so we can drone-fly seamlessly into the car!
  const entryFromPos = camera.position.clone();
  const entryFromLook = controls.target.clone();
  const entryFromFov = camera.fov;
  const entryFromNear = camera.near;

  const resolvedPursuitRole: PursuitRoleChoice | undefined = pursuitRole === 'auto' ? (Math.random() < 0.5 ? 'cop' : 'robber') : pursuitRole;
  endCine(true);                                                       // a drive started without a click (gamepad, script) would otherwise be ended by the first key press
  clearVictoryCine();
  cineFade.style.opacity = '0';
  if (resolvedPursuitRole === 'cop') SOV_SPEC = createCopInterceptorSpec();
  else applyActiveCar();
  driveVehicle = resolvedPursuitRole || courier ? 'car' : nextVehicle ?? (id === 'free' ? freeVehicle : 'car');
  nextVehicle = null;
  if (id !== 'free') pendingVenue = null;
  if (resolvedPursuitRole !== 'cop' && driveVehicle !== 'car') SOV_SPEC = worldVehicleSpec(driveVehicle);
  setMapMode(false);
  // Explicitly hide menu/brief overlays even when startDrive is triggered from idle beauty mode (where mapMode was already false)
  menuEl.style.display = 'none';
  briefEl.style.display = 'none';
  vignette.style.display = 'none';
  backBtn.style.display = 'none';
  playMusic('drive', false, true);
  stopFly();
  tween = null;
  const free = id === 'free';
  const c = free ? null : meta.circuits[id];
  // the city circuit starts on the grid, about 40 m behind the line; free roam starts on the coastal highway
  const city = id === 'ironport_grand_circuit';
  const cp = cityPath, cn = cp.length;
  const hw = meta.coastal_highway.xz;
  let p: number[], q: number[];
  if (free && freeSpawn) { p = freeSpawn.p; q = freeSpawn.q; freeSpawn = null; }          // fast travel to a festival site
  else if (free) { p = hw[hw.length - 22]; q = hw[hw.length - 26]; }
  else if (id === 'great_lakes_cliff_raceway' && cliffDesign) { const d = cliffDesign.pts; p = [d[2].x, d[2].z]; q = [d[6].x, d[6].z]; }     // the engineered line, not the raw survey points (up to 14 m off it)
  else { p = city && cn > 8 ? [cp[cn - 8].x, cp[cn - 8].z] : c!.xz[0]; q = city && cn > 8 ? [cp[cn - 7].x, cp[cn - 7].z] : c!.xz[4]; }
  const yaw = Math.atan2(q[0] - p[0], q[1] - p[1]);
  const wantCarId = resolvedPursuitRole === 'cop' ? 'vernon_police' : driveVehicle !== 'car' ? 'world:' + driveVehicle : activeCarId();
  let car: THREE.Group;
  if (driving?.car && driving.car.userData.carId === wantCarId) {
    car = driving.car;
    prewarmCar = null;
  } else if (prewarmCar && prewarmCar.userData.carId === wantCarId) {
    car = prewarmCar;
    prewarmCar = null;
  } else {
    if (driving?.car) scene.remove(driving.car);
    car = makeCar(wantCarId);
    prewarmCar = null;
  }
  if (wantCarId === 'vernon_police') {
    const mountBar = (): void => {
      if (car.userData.cancelled) return;
      attachPoliceLightbar(car, 1.355, -0.34);
      carProbe?.apply(car, 0.85);
    };
    if (car.userData.scanReady) mountBar();
    else void (car.userData.scanPromise as Promise<void> | undefined)?.then(mountBar);
  }
  car.position.set(0, 0, 0);
  if (!car.parent) scene.add(car);
  // never spawn under the drawn road: the cliff raceway's road was raised above its survey heights, and the start countdown holds the car still, so a car started under the
  // asphalt stayed stuck in it, nose down
  const y = Math.max((free ? hAt(p[0], p[1]) : city && cn > 8 ? cp[cn - 8].y : c!.y ? c!.y[0] : hAt(p[0], p[1])) * exag, groundH(p[0], p[1]) + 0.05);
  const scanReadyNow = !!car.userData.scanReady;
  const needCityAtGrid = id === 'ironport_grand_circuit' || id === CIV || id === HARB || id === IND;
  focusCircuitLoad(id);                                                // a race started without its briefing (restart, quick-race buttons): its start line jumps the city queue

  // Seamless curved aerial drone fly-in from the live Map Overview / briefing camera straight into the rear chase camera behind the player's car!
  // Wall-clock timed in stepDrive() + high-altitude veg/shadow pause so the swoop stays silky-smooth and NEVER stalls!
  const carTarget = new THREE.Vector3(p[0], y, p[1]);
  const flyDist = entryFromPos.distanceTo(carTarget);
  if (flyDist > 18 && Number.isFinite(flyDist)) {
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const lx = cy, lz = -sy;
    // long enough to read as one continuous flight: ~2.1 s for a short hop, ~3.0 s from the far side of the map
    const dur = Math.min(3.0, Math.max(1.9, 1.15 + Math.log10(Math.max(10, flyDist)) * 0.52));
    const p1 = entryFromPos.clone().lerp(carTarget, 0.42);
    p1.y = Math.max(p1.y, y + Math.min(240, flyDist * 0.22));
    const p2 = new THREE.Vector3(p[0] - sy * 32 + lx * 12, Math.max(groundH(p[0] - sy * 32, p[1] - cy * 32) + 12, y + 15), p[1] - cy * 32 + lz * 12);
    driveIntro = { active: true, t: 0, dur, startedAt: 0, lastAt: 0, wall: 0, vegWarmed: false, grassWarmed: false, treesWarmed: false, wxWarmed: false, dtS: 0, p0: entryFromPos, p1, p2, fromLook: entryFromLook, fromFov: entryFromFov, fromNear: Math.min(180, Math.max(1, entryFromNear)) };
  } else {
    driveIntro = null;
  }

  (window as unknown as { __didDriveCull?: boolean }).__didDriveCull = false;
  driving = {
    lock: free ? 0 : 3.0,
    goShow: 0,
    wasLocked: !free,
    readyHold: (!scanReadyNow || (needCityAtGrid && !cityGridReady(id))) ? (needCityAtGrid ? 4.0 : 2.2) : 0,
    readyStartedAt: performance.now(),
    gridCompiled: false,
    camDist: CHASE_VIEWS[0][0], camH: CHASE_VIEWS[0][1], camView: 0, circuitId: id,
    pos: new THREE.Vector3(p[0], y, p[1]), yaw, sp: 0, lat: 0, steer: 0, car,
    startPos: new THREE.Vector3(p[0], y, p[1]), startYaw: yaw,
    camPos: new THREE.Vector3(p[0] - Math.sin(yaw) * 5.8, y + 1.6, p[1] - Math.cos(yaw) * 5.8),
    hit: 0, ps: createCarState(p[0], y, p[1], yaw),
  };
  carY = -1e9; carPitch = carRoll = slopePS = slopeRS = 0; setMusicDuck(1.0); gameAudio.ensureStarted(); gameAudio.setEngineLevel(engVol); gameAudio.setSfxLevel(sfxVol); gameAudio.setPaused(false);
  wx.ensureAudio(gameAudio.context, gameAudio.sfxOut); wx.setAudioLevel(sfxVol); wx.setPaused(false);   // rain and thunder on the game's own audio thread
  void gameAudio.preloadEngine(SOV_SPEC);                                               // the engine's recordings decode on the grid, not mid-race
  if (USE_WEBGPU && perfTier !== 'high' && vegetation) {
    // Reclaim ~420k unused grass triangles inside concrete Downtown Ironport while keeping full lush meadows in Free Roam & rural circuits!
    vegetation.setQuality(id === 'ironport_grand_circuit' ? 0.16 : (perfTier === 'low' ? 0.38 : 0.50), false);
  }
  {
    const key = id === 'ironport_grand_circuit' ? 'city' : id === 'great_lakes_cliff_raceway' ? 'cliff' : id === 'pinewood_rally_stage' ? 'rally' : id === IND ? 'ind' : id === HARB ? 'harb' : id === CIV ? 'civ' : id === 'superior_range_circuit' ? 'superior' : id === 'escarpment_circuit' ? 'escarpment' : 'free';
    wxPlan = WEATHER_PLAN[key]; wxPlanT = 0; wxPlanI = 0;
    const startWx = wxOverride === 'auto' ? wxPlan[0].w : wxOverride;
    wx.setWeather(startWx, true, true);
    // Match road wetness & puddle level to the race's starting weather (never carry over soaked puddles from card previews or a prior storm race)
    const w0 = WEATHERS[startWx]?.p;
    roadWater.wetness = w0 ? (w0.rain > 0.3 ? 0.55 : w0.wet * 0.25) : 0;
    roadWater.pooling = w0 && w0.rain > 0.5 ? 0.22 : 0;
    poolLevel = roadWater.pooling;
    poolU.value = poolLevel;
    wetU.value = roadWater.wetness;
  }
  camera.near = 1.0; camera.far = 18000; camera.updateProjectionMatrix();      // the map view uses an altitude-adaptive near plane; 1 m / 18 km preserves tight 24-bit road depth precision in chase view
  lapReset();
  buildRacingLine(id);
  setupRun(id, courier, resolvedPursuitRole);
  {
    // a race puts the player in the grid slot the field was built around (the back row): the spawn above is the start line itself, on the
    // centre line 7 m ahead of the pole car, so at the lights every rival launched straight into a car crawling away in front of it
    const slot = competition?.racers.find((r) => r.isPlayer);
    if (slot && driving && !free && !resolvedPursuitRole && !courier) {
      const sx = slot.state.pos.x, sz = slot.state.pos.z, syaw = slot.state.yaw, sy = groundAtHint(sx, sz, slot.state.pos.y) + 0.05;
      driving.pos.set(sx, sy, sz); driving.startPos.set(sx, sy, sz); driving.yaw = driving.startYaw = syaw;
      driving.ps = createCarState(sx, sy, sz, syaw);
      driving.camPos.set(sx - Math.sin(syaw) * 5.8, sy + 1.6, sz - Math.cos(syaw) * 5.8);
      if (driveIntro) {                                                   // the fly-in ends behind the slot, not the start line
        const sny = Math.sin(syaw), cny = Math.cos(syaw);
        driveIntro.p2.set(sx - sny * 34 + cny * 14, Math.max(groundH(sx - sny * 34, sz - cny * 34) + 12, sy + 16), sz - cny * 34 - sny * 14);
      }
    }
  }
  // broadcast intro: a race with a field opens on the show instead of the fly-in; the fly-in starts from the show's clouds when the race is ready
  endBroadcastIntro();
  {
    const INTRO_Q = introQ();
    const fmt: IntroFormat = INTRO_Q === 'festival' || INTRO_Q === 'circuit' ? INTRO_Q : introFormatNext ?? 'circuit';
    introFormatNext = null;
    const evBrief = introEventNext;
    const racers = competition?.racers ?? [];
    // The pit lane belongs to the course, including restarts and skipped intros.
    if (!free && !resolvedPursuitRole && !courier && PIT_CIRCUITS[id] !== undefined)
      placePitRoad(racers, driverName(), id);
    else { pitRoad?.dispose(); pitRoad = null; }
    const introOn = INTRO_Q !== 'off' && !introSkipNext && !free && !resolvedPursuitRole && !courier && !onlineSession.rt && racers.length > 1 && !!driving;
    introSkipNext = false;
    introEventNext = null;
    if (introOn && driving) {
      try {
        const me = driverName(), act = garage.active, def = act ? garage.def(act.uid) : null;
        const myCar = def ? `${def.make} ${act?.nickname ?? def.name}`.trim() : racers.find((r) => r.isPlayer)?.carName ?? 'Kestrel Sovereign GT-R';
        const grid: IntroGridCar[] = [...racers].sort((a, b) => a.position - b.position).map((r) => ({
          name: r.isPlayer ? me : r.driverName, car: r.isPlayer ? myCar : r.carName, isPlayer: r.isPlayer,
          pos: r.isPlayer ? driving!.pos.clone() : r.state.pos.clone(), yaw: r.isPlayer ? driving!.yaw : r.state.yaw,
        }));
        const brief = evBrief ?? Object.values(BRIEFS).find((b) => b.drive === id);
        const wxNow = WEATHERS[wxOverride === 'auto' ? (wxPlan?.[0]?.w ?? '') : wxOverride];
        const slot = grid.findIndex((g) => g.isPlayer) + 1;
        const coursePts = circuitCoursePath(id).pts;
        const routePts = coursePts.length ? coursePts.map((pt) => ({ x: pt.x, z: pt.z })) : (c?.xz ?? []).map((pt) => ({ x: pt[0], z: pt[1] }));
        const station = gameAudio.currentStation;
        const host = fmt === 'festival' ? radioHost(station.persona ?? onAirNow() ?? HOSTS[0], station.name.split(' · ')[0] || 'Plajah FM') : RACE_DAY_ANCHOR;
        let store: Storage | null = null; try { store = localStorage; } catch { /* storage blocked */ }
        if (INTRO_Q === 'skip' && store) { try { store.setItem('apex.intro.seen', JSON.stringify({ festival: 1, circuit: 1 })); } catch { /* blocked */ } }
        bIntro = new BroadcastIntro({
          camera, scene, groundH, route: routePts, grid, host, home: garage.home, pitBay: pitRoad?.playerBay ?? null,
          facts: {
            format: fmt, circuit: brief?.name ?? c?.name ?? 'the circuit', tag: brief?.tag ?? (fmt === 'festival' ? 'CHORA FEST' : 'RACE'), facts: brief?.lines.slice(0, 2) ?? [],
            laps: competition?.totalLaps ?? 3, grid: grid.map((g) => ({ name: g.name, car: g.car, isPlayer: g.isPlayer })),
            player: { name: me, car: myCar, slot, carNumber: carNumberFor(me) }, weather: wxNow ? wxNow.label.toLowerCase() : null,
          },
          ready: introRaceReady,
          entry: { pos: entryFromPos.clone(), look: entryFromLook.clone(), fov: entryFromFov },
          voice: () => (document.getElementById('tHostVoice') as HTMLInputElement | null)?.checked ?? false,
          duck: (on) => { if (driving) setMusicDuck(on ? 0.35 : 1.0); },
          compile: (o) => { if (USE_WEBGPU) void (renderer as unknown as { compileAsync?: (o: THREE.Object3D, c: THREE.Camera, s: THREE.Scene) => Promise<unknown> }).compileAsync?.(o, camera, scene)?.catch(() => undefined); },
          store,
          circuitId: id,                                                  // the anchor's circuit-specific recorded lines
          audio: () => { const ctx = gameAudio.context, dest = gameAudio.sfxOut; return ctx && dest ? { ctx, dest } : null; },   // her recorded voice, through the game's mix
        });
        driveIntro = null;                                                // the fly-in waits for the show's hand-off
      } catch (e) { console.warn('[apex] broadcast intro failed; using the fly-in', e); bIntro = null; }
    }
  }
  gameAudio.setSirenEnabled(false);
  syncPoliceControlsUi();
  // On WebGPU mid/low iGPUs during closed-circuit races (e.g. Ironport Grand Circuit), hide off-track side-street parked cars,
  // parking lots & skyscraper rooftop HVAC boxes behind the barriers — cuts ~1.6M unseen triangles on the City Circuit!
  const hideClosedExtras = USE_WEBGPU && perfTier !== 'high' && CLOSED_CIRCUITS.has(id);
  if (parked) parked.group.visible = !hideClosedExtras;
  if (parkingLots) parkingLots.group.visible = !hideClosedExtras;
  roofGroup.visible = !hideClosedExtras;
  // Pre-populate grass right away ONLY if no curved drone fly-in is active; otherwise warm smoothly as the drone descends so START responds instantly!
  if (!driveIntro) {
    vegetation?.prewarmAt(new THREE.Vector3(p[0], y, p[1]), new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)));
  }
  replay.clear(); raceDamage.clear(); raceMusicLog.length = 0; driveClock = 0; replayClock = 0; camYawOff = 0; camPitchOff = 0; camZoom = 1; camAcc = 0; camAccPrev = null;
  lensRain.clear(); sfxRig?.lens.clean();                                          // a new run starts with clean glass
  controls.enabled = false;
  circuitGroup.visible = false;      // the review ribbons are drawn wider than the road
  const route = city && cityPath.length ? cityPath.map((p) => ({ x: p.x, z: p.z })) : (c?.xz ?? []).map((p) => ({ x: p[0], z: p[1] }));
  // the minimap draws the network the car drives on (the planning commission's final network: repaired, with the towns, the scenic roads and the
  // hidden roads found so far), and the runway where the airport laid it out
  const finalLayers: MapRoadLayer[] | null = finalRoads ? finalRoads
    .filter((r) => r.cls !== 'drive' && !r.id.startsWith('h') && !r.id.startsWith('x') && r.pts.length >= 2)   // the structures' own spans are drawn by the city's freeway runs
    .map((r): MapRoadLayer => ({ kind: mapKind(r.cls), points: r.pts.map((pt) => ({ x: pt[0], z: pt[1] })) })) : null;
  const mapLayers: MapRoadLayer[] = finalLayers ? [
    ...finalLayers,
    ...(hiddenInst?.found() ?? []).map((r): MapRoadLayer => ({ kind: r.surface === 'paved' ? 'paved' : 'dirt', points: r.xz.map((pt) => ({ x: pt[0], z: pt[1] })) })),
    ...(simPlan?.data.rails ?? []).map((rl): MapRoadLayer => ({ kind: 'rail', points: rl.pts.map((pt) => ({ x: pt[0], z: pt[1] })) })),
    ...runwayLayers(),
  ] : [
    { kind: 'highway', points: meta.coastal_highway.xz.map((pt) => ({ x: pt[0], z: pt[1] })) },
    ...(countryNet?.roads ?? [])
      .filter((r) => r.kind !== 'drive' && r.xz.length >= 2)
      .map((r): MapRoadLayer => ({
        kind: r.kind === 'dirt' ? 'dirt' : (r.half ?? 4) >= 6.8 ? 'highway' : 'paved',
        points: r.xz.map((pt) => ({ x: pt[0], z: pt[1] })),
      })),
    ...streetRuns.map((r): MapRoadLayer => ({
      kind: r.c === 'freeway' || r.c === 'ramp' ? 'highway' : 'paved',
      points: r.p.map((pt) => ({ x: pt[0], z: pt[1] })),
    })),
    ...scenicData.map((r): MapRoadLayer => ({
      kind: r.surface === 'paved' ? 'paved' : 'dirt',
      points: r.xz.map((pt) => ({ x: pt[0], z: pt[1] })),
    })),
    ...(hiddenInst?.found() ?? []).map((r): MapRoadLayer => ({ kind: r.surface === 'paved' ? 'paved' : 'dirt', points: r.xz.map((pt) => ({ x: pt[0], z: pt[1] })) })),
    ...(simPlan?.data.rails ?? []).map((rl): MapRoadLayer => ({
      kind: 'rail',
      points: rl.pts.map((pt) => ({ x: pt[0], z: pt[1] })),
    })),
    ...runwayLayers(),
  ];
  racingHud.configure(free ? 'Free roam' : c?.name ?? 'Ironport Grand Circuit', route, mapLayers);
  labelGroup.visible = false;
  furnitureGroup.traverse((object) => { if (object instanceof THREE.Sprite) object.visible = false; });
  hud.style.display = 'none';
  driveHud.style.display = bIntro ? 'none' : 'block';                    // broadcast intro: the racing HUD comes in at the hand-off
  photoBtn.style.display = bIntro ? 'none' : 'block';
  document.body.classList.add('apex-driving');
  document.body.classList.toggle('apex-touch', driveInput.touchMode);
}
function stopDrive(): void {
  if (replay.active) replay.stop();
  raceDamage.clear();
  clearGridCamera();
  document.body.classList.remove('apex-driving');
  quickMenu.close();
  endBroadcastIntro();
  pitRoad?.dispose(); pitRoad = null;
  if (!driving) return;
  clearVictoryCine();
  if (lineMesh) { scene.remove(lineMesh); lineMesh.geometry.dispose(); lineMesh = null; }
  racingLine = null;
  photo.exit(); photoBtn.style.display = 'none';
  teardownRun();
  gameAudio.setSirenEnabled(false);
  gameAudio.updateNearbyVehicles(null, null, 0.016);
  policeControlsEl.style.display = 'none';
  scene.remove(driving.car);
  driving = null;
  driveIntro = null;
  if (!mapMode) {
    if (parked) parked.group.visible = true;
    if (parkingLots) parkingLots.group.visible = true;
    roofGroup.visible = true;
  }
  worldPhys.clearDebris();
  if (simLayer) { simLayer.world.player = null; simLayer.world.takePlayerCalls(); }
  festProg?.quiet(); gameAudio.setPaused(true); setMusicDuck(1); wx.setPaused(true); wxPlan = null; if (wxOverride === 'auto') wx.setWeather('partly', false, true);
  camera.near = 5; camera.far = 80000; camera.updateProjectionMatrix();
  controls.enabled = true;
  circuitGroup.visible = (document.getElementById('tCirc') as HTMLInputElement).checked;
  driveHud.style.display = 'none';
  hud.style.display = '';
  labelGroup.visible = (document.getElementById('tLab') as HTMLInputElement).checked;
  furnitureGroup.traverse((object) => { if (object instanceof THREE.Sprite) object.visible = true; });
  countEl.style.display = 'none';
}
// damage kit: a contact dents the side of the car that struck (opposite the velocity change), harder hits throw debris.
// A fresh contact counts the closing speed; staying on the wall (a scrape) only counts the speed it actually loses.
let kitDebris: Debris | null = null;
let kitLastBump = -9;
let crashSparks: Sparks | null = null;
/** the hardest car-to-car contact this frame (carHit fills it): world normal from the other car to the player, closing speed, the other car's mesh */
const carContact = { rel: 0, nx: 0, nz: 0, other: null as THREE.Object3D | null, otherMass: 1 };
function kitStep(dt: number, s: DriveState, bumped: boolean, v0x: number, v0z: number): void {
  if (kitDebris) kitDebris.update(dt, groundH);
  if (crashSparks) crashSparks.update(dt, groundH);
  const mode = playerDrive().model as CrashMode;
  if (mode !== 'classic') { crashStep(dt, s, mode, bumped, v0x, v0z); return; }
  carContact.rel = 0; carContact.other = null;
  const kit = s.car.userData.kit as CarKit | undefined;
  if (!kit || !bumped) return;
  const now = performance.now() / 1000;
  const fresh = now - kitLastBump > 0.4;
  kitLastBump = now;
  const ps = s.ps;
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  const toCar = (x: number, z: number): [number, number] => [x * cy - z * sy, x * sy + z * cy];   // world -> car frame (x left, z nose)
  const [l0, f0] = toCar(v0x, v0z), [l1, f1] = toCar(ps.vel.x, ps.vel.z);
  const dl = l1 - l0, df = f1 - f0, dvLen = Math.hypot(dl, df), v0 = Math.hypot(l0, f0);
  const dv = fresh ? Math.max(dvLen, v0 * 0.5) : dvLen;
  // the struck side faces the obstacle: opposite the push (the velocity change); a glancing stop falls back to the direction of travel
  const [hx, hz] = dvLen > 0.8 ? [-dl, -df] : [l0, f0];
  const hit = recordDent(kit, hx, hz, dv);
  if (!hit || dv < 6) return;
  if (!kitDebris) { kitDebris = createDebris(); scene.add(kitDebris.group); }
  const at = s.car.localToWorld(hit.point.clone());
  const paint = garage.active?.paint ? new THREE.Color(garage.active.paint).getHex() : 0xb9531a;
  kitDebris.spawn(at, ps.vel, Math.min(18, Math.round(dv * 1.2)), paint);
}

// Arcade and Simulation crashes (crashFx.ts). Arcade keeps the car's feel and adds the show: deeper dents, sparks off every scrape, grit and
// dust at the contact, more debris. Simulation folds the real shell by the hit's energy (the derby's Campbell crush), bleeds the speed the
// crushed metal took, spins the car off an offset hit, and a bent car drives bent.
let crashLastWall = -9, crashLastCar = -9, crashScrape = 0;
const CRASH_AT = new THREE.Vector3();
function crashStep(dt: number, s: DriveState, mode: CrashMode, bumped: boolean, v0x: number, v0z: number): void {
  const kit = s.car.userData.kit as CarKit | undefined;
  const ps = s.ps, sim = mode === 'simulation';
  const now = performance.now() / 1000;
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  const toCar = (x: number, z: number): [number, number] => [x * cy - z * sy, x * sy + z * cy];   // world -> car frame (x left, z nose)
  const toWorld = (l: number, f: number): [number, number] => [l * cy + f * sy, -l * sy + f * cy];
  const speed = Math.hypot(ps.vel.x, ps.vel.z);
  const scale = (k: number): void => { s.sp *= k; s.lat *= k; ps.vel.x *= k; ps.vel.z *= k; };

  // a bent car drives bent: the nose pulls to the side it was hit on, a crushed front loses power and top speed
  const bent = sim && kit ? simCrashPeek(kit) : undefined;
  if (bent) {
    bent.flush(now);
    const front = bent.front(), side = bent.sides();
    if (speed > 3) ps.angularVel += (bent.pullSide * front * 0.55 + side * 0.22) * Math.min(1, speed / 25) * dt;
    if (speed > 8 && !bumped) scale(Math.exp(-dt * (0.11 * front + 0.04 * Math.abs(side))));
  }

  const paint = garage.active?.paint ? new THREE.Color(garage.active.paint).getHex() : 0xb9531a;
  const hitAt = (hx: number, hz: number, dv: number, fresh: boolean, otherMass: number): void => {
    const n = Math.hypot(hx, hz); if (n < 1e-6) return;
    hx /= n; hz /= n;
    let local: THREE.Vector3 | null = null;
    if (kit && !sim) {
      const h = recordDent(kit, hx, hz, dv * 1.5);                              // arcade: half again as deep as Classic
      if (h) local = h.point;
    } else if (kit && sim && dv > 1.5) {
      const E = hitEnergy(SOV_SPEC.massKg, dv, otherMass);
      const h = recordCrush(s.car, kit, hx, hz, E, dv, now);
      if (h) local = h.point;
      if (fresh && dv > 5) {
        scale(1 - Math.min(0.45, (dv - 5) * 0.025));                           // crushed metal took that energy
        ps.angularVel += hx * Math.sign(hz || 1) * Math.min(2.2, dv * 0.06);   // an offset hit spins the car about it
      }
      s.hit = Math.max(s.hit, Math.min(1, dv / 18));
    }
    if (!local) {
      const z = kit?.zones;
      local = CRASH_AT.set(hx * (z ? z.left.max.x : 0.95), 0.5, hz * (z ? z.front.max.z : 2.3));
    }
    const at = s.car.localToWorld(local.clone());
    const [awx, awz] = toWorld(-hx, -hz);                                     // away from the obstacle
    // sparks: a burst on a fresh hit, a steady stream while scraping along at speed
    if (!crashSparks) { crashSparks = new Sparks(); scene.add(crashSparks.mesh); }
    const boost = sim ? 1.4 : 1;
    if (fresh && dv > 3) crashSparks.spawn(at, ps.vel, awx, awz, Math.min(60, Math.round(dv * 2.6 * boost)), Math.min(1.5, dv / 12));
    else if (speed > 4) {
      crashScrape += dt * speed * 3.2 * boost;
      const k = Math.floor(crashScrape); crashScrape -= k;
      if (k > 0) crashSparks.spawn(at, ps.vel, awx, awz, Math.min(14, k), 0.7);
    }
    // grit and dust kicked off the contact
    const puffs = fresh ? Math.min(7, 2 + Math.round(dv * 0.3)) : speed > 6 && Math.random() < dt * 9 ? 1 : 0;
    for (let i = 0; i < puffs; i++) dust.puff(at.x, at.y - 0.25, at.z, ps.vel.x * 0.35 + awx * 1.5, ps.vel.z * 0.35 + awz * 1.5, 0.6 + Math.random() * 0.7 + dv * 0.03, 0.16 + Math.min(0.14, dv * 0.008));
    // debris: paint and trim, and glass on a big simulation hit
    if (fresh && dv > (sim ? 3.5 : 4)) {
      if (!kitDebris) { kitDebris = createDebris(); scene.add(kitDebris.group); }
      kitDebris.spawn(at, ps.vel, Math.min(sim ? 30 : 22, Math.round(dv * (sim ? 2 : 1.6))), paint);
      if (sim && dv > 11) kitDebris.spawn(at.setY(at.y + 0.45), ps.vel, Math.min(24, Math.round(dv)), 0xd8ecff);
    }
    if (fresh && dv > 6) driveInput.rumble(Math.min(1, dv / 16), Math.min(1, dv / 12), 260);
  };

  // walls, buildings, poles, barriers: the struck side is opposite the velocity change
  if (bumped) {
    const fresh = now - crashLastWall > 0.4; crashLastWall = now;
    const v1x = sy * s.sp + cy * s.lat, v1z = cy * s.sp - sy * s.lat;
    const [l0, f0] = toCar(v0x, v0z), [l1, f1] = toCar(v1x, v1z);
    const dl = l1 - l0, df = f1 - f0, dvLen = Math.hypot(dl, df);
    const dv = fresh ? Math.max(dvLen, Math.hypot(l0, f0) * 0.4) : dvLen;
    const [hx, hz] = dvLen > 0.8 ? [-dl, -df] : [l0, f0];
    hitAt(hx, hz, dv, fresh, Infinity);
  }
  // another car: dent both
  if (carContact.rel > 0.6) {
    const fresh = now - crashLastCar > 0.35; crashLastCar = now;
    const [hx, hz] = toCar(-carContact.nx, -carContact.nz);
    hitAt(hx, hz, carContact.rel, fresh, carContact.otherMass);
    const o = carContact.other, ok = o?.userData.kit as CarKit | undefined;
    if (o && ok && fresh) {
      const pl = o.worldToLocal(CRASH_AT.copy(s.car.position));                // toward the player, in the other car's frame
      if (sim) recordCrush(o, ok, pl.x, pl.z, hitEnergy(SOV_SPEC.massKg, carContact.rel, carContact.otherMass), carContact.rel, now);
      else recordDent(ok, pl.x, pl.z, carContact.rel * 1.5);
    }
  }
  carContact.rel = 0; carContact.other = null;
}

function stepDrive(dt: number): void {
  gridDirector.restore(camera);
  if (gridCabin) { gridCabin.visible = false; gridCabin = undefined; }
  if (!driving) return;
  const s = driving;
  const inVictory = !!victoryCine?.active;
  if (inVictory && victoryCine) victoryCine.elapsed += dt;
  const needCity = s.circuitId === 'ironport_grand_circuit' || s.circuitId === CIV || s.circuitId === HARB || s.circuitId === IND;
  const readyElapsed = (performance.now() - s.readyStartedAt) * 0.001;
  const introFlying = !!(bIntro?.active || driveIntro?.active);
  if (gridCuts && s.lock > 0 && s.car.userData.scanReady && (introFlying || s.readyHold > 0)) {
    const seat = s.car.getObjectByName('driver');
    if (seat && !seat.userData.avatar) seatPlayerAvatar(seat);
  }
  // Once the camera has landed behind the player's car, never trap controls for seconds waiting on outer city cells —
  // only hold briefly if the player car's own mesh is still finalizing (capped at 2.0 s).
  const preparing = !inVictory && s.readyHold > 0 && readyElapsed < (introFlying ? s.readyHold : Math.min(s.readyHold, 2.0))
    && (!s.car.userData.scanReady || (introFlying && needCity && !cityGridReady(s.circuitId)));
  if (preparing) {
    // Keep boxy fallback hidden while real scan car & Downtown Lap-1 buildings finish loading/compiling (capped by wall-clock readyHold!)
    s.car.visible = !!s.car.userData.scanReady;
    if (!introFlying) {
      countEl.style.display = 'block';
      countEl.textContent = 'GRID';
    }
  } else if (!s.gridCompiled) {
    s.car.visible = true;
    s.gridCompiled = true;
    s.readyHold = 0;
    // "ready to race": the car and the grid are in and compiled; the pre-race broadcast intro can hand over now (also regionViewer.readyToRace())
    dispatchEvent(new CustomEvent('apex:ready-to-race', { detail: { circuit: s.circuitId } }));
    // Always warm weather during bIntro or driveIntro — never on the GO frame!
    if (bIntro?.active || driveIntro?.active) void warmWeather();
    csmSweep(true);
    // The drive view and car warm independently. Never compile the entire region here.
  } else if (!s.car.visible) {
    s.car.visible = true;
  }
  // Online race on the Plajah Realtime server: the grid waits in the lobby, then the lights follow the server's GO, not the local timer.
  const rtHold = onlineSession.raceHold();
  if (rtHold && 'lobby' in rtHold) s.lock = Math.max(s.lock, 1);
  else if (rtHold) s.lock = rtHold.remainingSec;
  if (introFlying) countEl.style.display = 'none';                      // broadcast intro & drone fly-in: hide countdown until camera settles behind the car
  if (preparing || inVictory || s.lock <= 0 || introFlying || (rtHold && 'lobby' in rtHold)) countClock = null;
  if (!preparing && !inVictory && s.lock > 0 && !introFlying) {
    // Count elapsed time, including slow frames. Pause paths reset countClock.
    const nowMs = performance.now();
    if (!rtHold && countClock?.s === s) s.lock = Math.max(0, s.lock - Math.min(0.45, Math.max(0, (nowMs - countClock.at) * 0.001)));
    countClock = { s, at: nowMs };
    if (rtHold && 'lobby' in rtHold) {
      countEl.style.display = 'block';
      countEl.textContent = 'LOBBY';
    } else if (s.lock > 0) {
      const n = Math.min(3, Math.max(1, Math.ceil(s.lock)));
      countEl.style.display = 'block';
      countEl.textContent = String(n);
    } else {
      // Exact instant s.lock reaches 0: show non-blocking GO while the player IMMEDIATELY has 100% control on this very frame!
      s.goShow = 0.75;
      countEl.style.display = 'block';
      countEl.textContent = 'GO';
    }
  } else if (!introFlying && !preparing && !inVictory && s.goShow > 0) {
    s.goShow = Math.max(0, s.goShow - dt);
    countEl.style.display = s.goShow > 0 ? 'block' : 'none';
    if (s.goShow > 0) countEl.textContent = 'GO';
  } else if (!preparing && !introFlying && s.lock <= 0 && countEl.style.display !== 'none') {
    countEl.style.display = 'none';
  }
  const locked = preparing || (!inVictory && (introFlying || s.lock > 0));
  if (trackKit) { if (locked) goClock = 0; else goClock += dt; trackKit.setLights(locked ? 'red' : goClock < 3.5 ? 'green' : 'off'); }
  const justUnlocked = s.wasLocked && !locked;
  s.wasLocked = locked;
  // Never compile weather pipelines on the GO frame — if weather somehow wasn't warmed yet, wait until well into the lap or idle.
  if (wxWarmAtGo && !preparing && s.lock <= 0 && goClock > 8) { wxWarmAtGo = false; void warmWeather(); }
  const pad = driveInput.axes;                                  // controller + touch, analog
  const now0 = performance.now();
  const rawGas = inVictory ? 0 : Math.max((keys.has('KeyW') || keys.has('ArrowUp')) ? 1 : 0, pad.throttle);
  if (justUnlocked) {
    // Release the grid brake and build pedal pressure from zero at GO.
    pedalB = pedalT = 0;
    s.ps.gear = 1;
    s.ps.prevGear = 1;
    s.ps.shiftTimer = 0;
  }
  const kUp = !locked && !inVictory && (keys.has('KeyW') || keys.has('ArrowUp')), kDown = !locked && !inVictory && (keys.has('KeyS') || keys.has('ArrowDown'));
  const up = kUp || (!locked && !inVictory && pad.throttle > 0.05), down = kDown || (!locked && !inVictory && pad.brake > 0.05);
  const left = !inVictory && (keys.has('KeyA') || keys.has('ArrowLeft')), right = !inVictory && (keys.has('KeyD') || keys.has('ArrowRight'));
  const hand = !inVictory && (keys.has('Space') || pad.handbrake);
  // keyboard pedals and steering by how long each key was actually held since the last frame (1 when held throughout): a tap or a lift inside a stutter
  // counts as the short tap or lift it was, instead of being lost or read as a full frame of input
  const kf = (a: string, b: string): number => Math.max(keys.frac(a, now0), keys.frac(b, now0));
  const kSteer = inVictory ? 0 : kf('KeyA', 'ArrowLeft') - kf('KeyD', 'ArrowRight');
  if (!inVictory && pad.recenterCam) { camYawOff = 0; camPitchOff = 0; }
  if (!inVictory && Math.abs(pad.lookX) + Math.abs(pad.lookY) > 0) {            // right stick: free-look
    camYawOff -= pad.lookX * dt * 2.4; camPitchOff = Math.max(-0.12, Math.min(1.1, camPitchOff + pad.lookY * dt * 1.6)); camIdle = 0;
  }
  // ---- the new vehicle model (physics.ts): gears and RPM, supercharger, weight transfer, 4-corner suspension, tyre grip, drift, brake heat ----
  const ps = s.ps;
  if (locked) { ps.vel.set(0, 0, 0); ps.angularVel = 0; }
  // pedals ease in like a foot would: throttle takes about a third of a second to go to the floor, the brake about half, and both lift faster
  // driving assists, as in Forza: brake help ahead of corners the car is too fast for, and a nudge toward the racing line (both off in the Settings, along with the line itself)
  let assistBrake = 0, assistSteer = 0;
  if (racingLine && !locked && !inVictory) {
    const li = racingLine.nearest(s.pos.x, s.pos.z), off = racingLine.offsets(li, s.pos.x, s.pos.z, s.yaw), v = Math.max(0, s.ps.forwardSpeed);
    const gripNow = Math.max(0.3, (1 - 0.24 * roadWater.wetness) * (1 - 0.82 * hydro));
    if (Math.abs(off.lat) < 9) {
      if (assist.brake && v > 9) { const need = racingLine.demand(li, v, gripNow), cap = 9.0 * gripNow; assistBrake = Math.min(1, Math.max(0, (need - cap * 0.78) / (cap * 0.5))) * 0.5; }
      if (assist.steer && v > 6) {
        // Pure-pursuit lookahead ~14 m ahead on the corrected inside-apex line so Steering Assist anticipates curves smoothly instead of reacting late
        const lookIdx = li + Math.max(2, Math.round((8 + v * 0.24) / Math.max(2, racingLine.ds)));
        const tp = racingLine.at(lookIdx);
        const aimYaw = Math.atan2(tp.x - s.pos.x, tp.z - s.pos.z);
        const aimErr = Math.atan2(Math.sin(aimYaw - s.yaw), Math.cos(aimYaw - s.yaw));
        assistSteer = Math.max(-0.65, Math.min(0.65, aimErr * 1.45 - off.lat * 0.04)) * 0.65;
      }
    }
  }
  assistBrakeShown = assistBrake;
  if (racingLine && chevrons && lineMesh?.visible) chevrons.update(racingLine.nearest(s.pos.x, s.pos.z), Math.max(0, s.ps.forwardSpeed), Math.max(0.3, (1 - 0.24 * roadWater.wetness) * (1 - 0.82 * hydro)));
  const kThr = kUp ? kf('KeyW', 'ArrowUp') : 0;
  const kBrk = kDown ? kf('KeyS', 'ArrowDown') : 0;
  const thrWant = (locked || inVictory) ? 0 : Math.max(kThr, pad.throttle) * (1 - assistBrake);
  const brkWant = locked ? 1 : inVictory ? (ps.speedMps > 4.5 ? 0.32 : 0.85) : Math.max(kBrk, pad.brake, assistBrake);
  // Analog gamepad triggers track the player's finger tightly with minimal lag; binary keyboard/touch pedals ramp progressively for smooth modulation
  const analogThr = pad.analogPedals && pad.throttle >= kThr && pad.throttle > 0;
  const analogBrk = pad.analogPedals && pad.brake >= kBrk && pad.brake >= assistBrake && pad.brake > 0;
  const thrRate = thrWant > pedalT ? (ps.speedMps < 7 ? 6 : analogThr ? 18 : 5.2) : (analogThr ? 24 : 10);
  const brkRate = brkWant > pedalB
    ? (assistBrake > 0 && brkWant === assistBrake ? 2.6 : analogBrk ? 20 : 10.5)
    : (pad.analogSteer ? 42 : 14);
  pedalT += (thrWant - pedalT) * (1 - Math.exp(-dt * thrRate));
  if (!brkWant && pad.analogSteer) pedalB = 0;
  pedalB += (brkWant - pedalB) * (1 - Math.exp(-dt * brkRate));
  const usePadSteer = (pad.analogSteer && Math.abs(kSteer) < 0.01) || (Math.abs(pad.steer) >= Math.abs(kSteer) && Math.abs(pad.steer) > 0);
  const rawSteer = usePadSteer ? pad.steer : kSteer;
  // Fade racing-line steering assist out swiftly once the player actively steers so stick/touch/keys always stay in command
  // Never let the line follower cancel a driver's turn-in, even at small stick angles.
  const steerAssistWeight = rawSteer * assistSteer < 0 || (brkWant>0 && rawSteer!==0)
    ? 0 : Math.max(0, 1 - Math.abs(rawSteer)*4);
  const input: CarInput = {
    throttle: (locked || inVictory) ? 0 : pedalT,
    brake: locked ? 1 : pedalB,
    steer: inVictory ? 0 : Math.max(-1, Math.min(1, rawSteer + assistSteer * steerAssistWeight)),
    handbrake: hand,
    analogSteer: usePadSteer && pad.analogSteer,
    analogPedals: analogBrk || analogThr,
    steerSens: assist.steerSens,
  };
  if (walker.active || air?.flying || air?.diving) { input.throttle = 0; input.brake = 1; input.steer = 0; input.handbrake = true; }   // parked while the player walks or flies
  if (!locked && !inVictory) {
    if (!playCoachTried) { playCoachTried = true; play.coach.start(); }            // first-timers: after the first GO
    if (play.coach.active) {
      if (input.throttle > 0.3) play.emit('throttle');
      if (Math.abs(input.steer) > 0.4) play.emit('steer');
      if (kDown || pad.brake > 0.3) play.emit('brake');
      if (hand && ps.speedMps > 8) play.emit('handbrake');
    }
    playDriveM += Math.max(0, ps.speedMps) * dt; playDriveSec += dt;
    if (playDriveSec >= 300) { play.emit('drive_km', { km: Math.round(playDriveM / 100) / 10 }); playDriveM = 0; playDriveSec = 0; }
  }
  // Every tyre samples the puddles drawn by the shader. The unloaded side
  // loses contact earlier, and one-sided water drag produces a modest yaw moment.
  let contactGrip = 0, hydroTarget = 0, waterDrag = 0, splitDrag = 0;
  const sy0 = Math.sin(ps.yaw), cy0 = Math.cos(ps.yaw);
  const contacts = [[SOV_SPEC.trackWidth / 2, SOV_SPEC.wheelbase / 2], [-SOV_SPEC.trackWidth / 2, SOV_SPEC.wheelbase / 2], [SOV_SPEC.trackWidth / 2, -SOV_SPEC.wheelbase / 2], [-SOV_SPEC.trackWidth / 2, -SOV_SPEC.wheelbase / 2]];
  contacts.forEach(([ox, oz], i) => {
    const x = ps.pos.x + cy0 * ox + sy0 * oz, z = ps.pos.z - sy0 * ox + cy0 * oz;
    const road = surfaceAtXZ(x, z) === 'asphalt';
    const depth = road ? puddleDepth(x, z, poolLevel) : 0;
    const load = ps.wheelLoadN[i] / Math.max(1, SOV_SPEC.massKg * 9.81 / 4);
    const contact = waterContact(ps.speedMps, roadWater.wetness, depth * poolLevel * 7, load);
    contactGrip += contact.grip / 4;
    hydroTarget += (ps.isAirborne ? 0 : contact.hydro) / 4;
    waterDrag += contact.drag / 4; splitDrag += contact.drag * Math.sign(ox) / 4;
  });
  hydro += (hydroTarget - hydro) * (1 - Math.exp(-dt * (hydroTarget > hydro ? 6 : 3.5)));
  // the speedway's banking holds the car into the turn: more grip the steeper it is (a 24 degree turn about 1.5 times the flat)
  const vBank = venues ? venues.bankAt(ps.pos.x, ps.pos.z) : 0;
  const grip = SOV_SPEC.corneringGrip * Math.min(contactGrip, (1 - 0.24 * (SOV_SPEC.wetSensitivity ?? 1) * roadWater.wetness) * (1 - 0.82 * hydro)) * (1 + 1.2 * Math.sin(vBank));
  if (!wxGripSpec || Math.abs(wxGripSpec.corneringGrip - grip) > 0.001 || wxGripSpec.suspension !== SOV_SPEC.suspension) wxGripSpec = { ...SOV_SPEC, corneringGrip: grip };
  if (hydro > 0.3) driveInput.rumble(0, Math.min(0.4, hydro * 0.4), 60);
  {
    // multi-level ground (the freeway trench under its overpasses): the car's own height picks the level it is on. And a step of more than ~1.8 m is a wall (the trench's
    // retaining walls, the overpass parapets): the car is held back instead of being lifted onto the street above or dropped into the cut
    const ox = ps.pos.x, oz = ps.pos.z, oy = ps.pos.y;
    groundYHint = oy;
    const drive = playerDrive();
    // both physics models take at most 0.05 s a step: a longer frame (under 20 fps) is stepped in pieces, or the world runs in slow motion
    // while the speedo reads true (at 14 fps the scenery passed at ~70% of the shown speed: "70 mph feels like 30")
    const nSub = SPEED_FEEL_CLASSIC ? 1 : Math.min(3, Math.max(1, Math.ceil(dt / 0.05 - 1e-6))), hSub = dt / nSub;
    for (let i = 0; i < nSub; i++) {
      if (drive.model !== 'classic') stepCarDynamics(ps, wxGripSpec, input, hSub, groundH, surfaceAtXZ, [], drive.assists);
      else stepCarPhysics(ps, wxGripSpec, input, hSub, groundH, surfaceAtXZ, []);
    }
    // on the grid (lights, fly-in) the car stands where it was put: the suspension settles, but a sloped grid no longer rolls it out of its slot
    if (locked) { ps.pos.x = ox; ps.pos.z = oz; ps.vel.x = 0; ps.vel.z = 0; ps.angularVel = 0; }
    if (trenchHole(ps.pos.x, ps.pos.z) !== trenchHole(ox, oz)) {
      const g = groundH(ps.pos.x, ps.pos.z);
      if (Math.abs(g - oy) > 1.8) {
        gameAudio.playCollision('wall', Math.min(1, Math.max(0.32, ps.speedMps / 16)));
        ps.pos.x = ox; ps.pos.z = oz; ps.vel.x *= -0.25; ps.vel.z *= -0.25; s.hit = 0.4;
      }
    }
    groundYHint = null;
    hiddenInst?.step(ps.pos.x, ps.pos.z);                                               // on a hidden road (or into a secret tunnel) for the first time: found
    {
      // the salt mine: drive into the decline portal at the shaft head and the car goes 366 m down to the race; the cage brings it back up
      const mine = saltMine();
      const snapCam = () => s.camPos.set(ps.pos.x - Math.sin(ps.yaw) * 8, ps.pos.y + 3, ps.pos.z - Math.cos(ps.yaw) * 8);
      if (mine?.underground) { if (mine.step(dt, ps, performance.now()) === 'up') { mine.leave(ps, groundH); snapCam(); } }
      else if (mine && mine.atPortal(ps.pos.x, ps.pos.z)) { mine.enter(ps); snapCam(); }
      else if (mine && Math.hypot(ps.pos.x - mine.portal.x, ps.pos.z - mine.portal.z) < 110 && fishing.journal.discover('saltmine-head')) {
        showBanner('DISCOVERED · PLAJAH SALT CO. No. 2 SHAFT · DRIVE INTO THE PORTAL', 'gold', 4200);   // on the map from now
      }
    }
  }
  // Universal steep-bank & road-lip gravity pushback (runs on ALL surfaces including banked curve edges & shoulders!):
  // prevents a car on a >19 deg steep cut-bank wall or embankment lip from sticking or driving sideways on its door!
  if (!ps.isAirborne && !locked) {
    groundYHint = ps.pos.y;                                                          // the level the car is on: under a deck above (a stacked bridge, an overpass) the samples
    const gx = (groundH(ps.pos.x + 1.2, ps.pos.z) - groundH(ps.pos.x - 1.2, ps.pos.z)) / 2.4;   // must not reach up to it, or its 9 m step reads as a wall and slides the car
    const gz = (groundH(ps.pos.x, ps.pos.z + 1.2) - groundH(ps.pos.x, ps.pos.z - 1.2)) / 2.4;
    const gMag = Math.hypot(gx, gz);
    const onAsph = surfaceAtXZ(ps.pos.x, ps.pos.z) === 'asphalt';
    groundYHint = null;
    const bankThresh = onAsph ? 0.36 : 0.32;
    if (gMag > bankThresh && vBank === 0) {                                        // never on the speedway's banking: it is built to be driven
      const ux = gx / gMag, uz = gz / gMag;
      const upDot = ps.vel.x * ux + ps.vel.z * uz;
      if (upDot > 0) {
        // Hard-reject climbing sideways up un-drivable steep bank walls
        const damp = Math.min(1.12, dt * 22 * Math.min(3.5, (gMag - bankThresh + 0.12) * 5));
        ps.vel.x -= ux * upDot * damp;
        ps.vel.z -= uz * upDot * damp;
      }
      // Strong real downhill gravity slide pulls the car cleanly back down onto the flat road/level ground
      const sinTheta = gMag / Math.sqrt(1 + gMag * gMag);
      const slideAccel = Math.min(32, 9.81 * sinTheta * 2.4 + (gMag - bankThresh) * 28) * dt;
      ps.vel.x -= ux * slideAccel;
      ps.vel.z -= uz * slideAccel;
      // Gently align yaw downhill when pinned sideways on a steep wall so the car noses back down off the bank
      if (gMag > 0.44) {
        const downYaw = Math.atan2(-ux, -uz);
        const yawDiff = Math.atan2(Math.sin(downYaw - ps.yaw), Math.cos(downYaw - ps.yaw));
        ps.yaw += yawDiff * Math.min(0.25, dt * 1.4 * Math.min(2, gMag - 0.38));
      }
      const syE = Math.sin(ps.yaw), cyE = Math.cos(ps.yaw);
      ps.forwardSpeed = ps.vel.x * syE + ps.vel.z * cyE;
      ps.lateralSpeed = ps.vel.x * cyE - ps.vel.z * syE;
      ps.speedMps = Math.hypot(ps.vel.x, ps.vel.z);
    }
  }
  if (!ps.isAirborne) {
    ps.vel.multiplyScalar(Math.exp(-waterDrag * dt));
    ps.angularVel += Math.max(-0.2, Math.min(0.2, splitDrag * ps.forwardSpeed * 0.1)) * dt;
  }
  // reverse: Classic uses a direct standstill pushback; Arcade & Simulation engage their real reverse gear cleanly inside stepCarDynamics
  if (playerDrive().model === 'classic' && down && !up && !locked && !inVictory && !walker.active && !air?.flying && !air?.diving) {
    if (ps.forwardSpeed < 1.5 && ps.forwardSpeed > -13) { const a = 5.2 * dt; ps.vel.x -= Math.sin(ps.yaw) * a; ps.vel.z -= Math.cos(ps.yaw) * a; }
    if (ps.forwardSpeed < -13) { const k = 13 / -ps.forwardSpeed; ps.vel.multiplyScalar(k); }
  }
  if (locked) {
    // Allow live Neutral grid revving during the 3-2-1 countdown so the player hears & feels the engine on the line!
    const idle = SOV_SPEC.engine.idleRpm, red = SOV_SPEC.engine.redlineRpm;
    const revTarget = idle + rawGas * (red - idle);
    const revRate = rawGas > 0.08 ? 11.5 : 4.8;
    ps.rpm += (revTarget - ps.rpm) * (1 - Math.exp(-revRate * dt));
    if (ps.rpm > red - 90 && rawGas > 0.5) ps.rpm = red - 90 - Math.abs(Math.sin(performance.now() * 0.05)) * 180;
    ps.gear = 0;
    ps.prevGear = 1;
    const boostTgt = rawGas * Math.max(0, (ps.rpm - idle) / Math.max(1, red - idle));
    ps.turboBoost += (boostTgt - ps.turboBoost) * (1 - Math.exp(-7 * dt));
  }
  stepVenueRun(dt, ps, input.throttle, locked);                                  // the derby's cars, the pull's sled
  if (walker.active || pendingWalk) stepWalker(dt); else lifeUi?.step(dt, walker.pos, false);   // in a vehicle: no residents drawn                              // on foot: the vehicle waits where it was left
  if (air) stepAir(dt);                                                           // flying, skydiving, and the co-pilot bringing a plane home
  { const life = (walker.active || !!air?.flying || !!air?.diving) && !!msg.textContent && driveHud.style.display !== 'none'; if ((msg.style.display === 'block') !== life) msg.style.display = life ? 'block' : 'none'; }   // the status line: on foot and in the air only
  stepSatnav(dt);                                                                 // turn-by-turn in free roam
  gameAudio.update(ps, SOV_SPEC, locked ? rawGas : input.throttle);          // buildings and barriers are handled below on the real footprints
  const wetNightNow = Math.min(1, wx.cur.wet * 0.85 + (NIGHT_K[todKey] ?? 0) * 1.15);
  if (competition) {
    const compGround = (x: number, z: number): number => circuitGroundH(s.circuitId, x, z);
    competition.step(dt, driveClock, compGround, surfaceAtXZ, [], ps, locked);
    let aiIdx = 0;
    for (const r of competition.racers) {
      if (r.isPlayer) continue;
      const m = aiMeshes[aiIdx++];
      if (m) {
        const ax = r.state.pos.x, az = r.state.pos.z, ayaw = r.state.yaw;
        const afx = Math.sin(ayaw), afz = Math.cos(ayaw), alx = Math.cos(ayaw), alz = -Math.sin(ayaw);
        groundYHint = r.state.pos.y;
        // the road under the rival's own four tyres (fitGround, as the player's car): its grade and cross-slope, and the floor a crowned patch needs
        const WLa = wheelLayoutOf(m);
        const aHW = Math.max(1.1, (WLa.z[0] - WLa.z[2]) / 2), aHT = Math.max(0.6, (Math.abs(WLa.x[0]) + Math.abs(WLa.x[2])) / 2);
        const okG = fitGround(ax, az, ayaw, aHW, aHT, 0.25);
        const aSlopeP = okG ? GP.slopeP : 0, aSlopeR = okG ? GP.slopeR : 0;
        m.position.set(ax, okG ? GP.floor : r.state.pos.y, az);
        m.rotation.order = 'YXZ';
        m.rotation.set(
          Math.max(-0.66, Math.min(0.66, -Math.atan(aSlopeP) + r.state.pitch * 0.65)),
          ayaw,
          Math.max(-0.3, Math.min(0.3, Math.atan(aSlopeR) + r.state.roll * 0.45)),
        );
        // the AI has no wheel model: each wheel's travel is the road under it against the posed body (contactTravel), so the tyres
        // follow crests, crowns and kerbs and the arms work under pitch and roll (recorded for the replay as the player's are)
        contactTravel(m, (m.userData.wheelComp as number[] | undefined) ?? (m.userData.wheelComp = [0, 0, 0, 0]));
        groundYHint = null;
        // a rival on a wet road throws its own spray (and the car behind it drives into it)
        if ((wx.cur.wet > 0.05 || poolLevel > 0.02) && Math.abs(ax - camera.position.x) + Math.abs(az - camera.position.z) < 160) {
          const avx = r.state.vel.x, avz = r.state.vel.z, asp = Math.hypot(avx, avz);
          for (const [ox, oz, bk] of [[0.8, -1.4, 0.4], [-0.8, -1.4, 0.4], [0.8, 1.45, 0], [-0.8, 1.45, 0]]) {
            const wxp = ax + alx * ox + afx * oz, wzp = az + alz * ox + afz * oz;
            wetTyre(dt, wxp, wzp, avx, avz, asp, wx.cur.wet * 0.42, puddleDepth(wxp, wzp, poolLevel), bk, false, `a${aiIdx}${ox}${oz}`);
          }
        }
        (m.userData.update as ((sp: number, st: number, dt: number, lights?: boolean, brake?: number, wetNight?: number, wheelComp?: readonly number[]) => void) | undefined)?.(
          r.state.forwardSpeed,
          r.state.steerAngle,
          dt,
          wetNightNow > 0.25,
          r.brakeAmt,
          wetNightNow,
          m.userData.wheelComp as number[],
        );
      }
      if (!locked) { const hit = carHit(ps, r.state.pos, r.state.yaw, r.state.vel, 1, m); if (hit > 3) { r.state.vel.multiplyScalar(0.985); } }
    }
  }
  if (parked && !locked) for (const pc of parked.near(ps.pos.x, ps.pos.z, 7)) carHit(ps, PARKED_P.set(pc.x, ps.pos.y, pc.z), pc.yaw, PARKED_V, 3);   // parked cars are solid
  // the town's traffic (src/sim): in free roam the player's car is a road user like the others. The sim cars are solid, stop behind it and give way to it,
  // the lights change for it, and a red light or stop sign it runs is called out (Settings > Driving, on by default)
  if (simLayer) {
    const free = driving.circuitId === 'free';
    simLayer.world.player = free ? { x: ps.pos.x, z: ps.pos.z, yaw: ps.yaw, v: Math.max(0, ps.forwardSpeed) } : null;
    if (free && !locked) for (const c of simLayer.world.cars) {
      if (Math.abs(c.x - ps.pos.x) > 7 || Math.abs(c.z - ps.pos.z) > 7) continue;
      const hit = carHit(ps, PARKED_P.set(c.x, ps.pos.y, c.z), c.yaw, PARKED_V.set(Math.sin(c.yaw) * c.v, 0, Math.cos(c.yaw) * c.v), c.kind === 'truck' ? 4 : 1.1);
      if (hit > 2) c.v *= 0.3;
    }
    for (const call of simLayer.world.takePlayerCalls()) {
      trafficCalls[call.kind]++;
      if (!(document.getElementById('tTrafficCalls') as HTMLInputElement | null)?.checked || driveClock - lastTrafficCall < 6) continue;
      lastTrafficCall = driveClock;
      showBanner(call.kind === 'red' ? `RAN A RED LIGHT · ${Math.round(call.speed * 2.237)} mph` : `ROLLED A STOP SIGN · ${Math.round(call.speed * 2.237)} mph`, 'bad', 2200);
    }
  }
  if (trafficMgr) {
    trafficMgr.update(dt, ps);
    for (let i = 0; i < trafficMgr.vehicles.length && i < trafficMeshes.length; i++) {
      const tv = trafficMgr.vehicles[i];
      const tm = trafficMeshes[i];
      tm.position.copy(tv.pos);
      tm.rotation.y = tv.yaw;
      if ((wx.cur.wet > 0.05 || poolLevel > 0.02) && tv.speedMps > 6 && Math.abs(tv.pos.x - camera.position.x) + Math.abs(tv.pos.z - camera.position.z) < 120) {
        const tfx = Math.sin(tv.yaw), tfz = Math.cos(tv.yaw), tlx = Math.cos(tv.yaw), tlz = -Math.sin(tv.yaw);
        for (const ox of [0.8, -0.8]) {
          const wxp = tv.pos.x + tlx * ox - tfx * 1.4, wzp = tv.pos.z + tlz * ox - tfz * 1.4;
          wetTyre(dt, wxp, wzp, tfx * tv.speedMps, tfz * tv.speedMps, tv.speedMps, wx.cur.wet * 0.42, puddleDepth(wxp, wzp, poolLevel), 0.4, false, `t${i}${ox}`);
        }
      }
      (tm.userData.update as ((sp: number, st: number, dt: number, lights?: boolean, brake?: number, wetNight?: number) => void) | undefined)?.(
        tv.speedMps,
        0,
        dt,
        wetNightNow > 0.25,
        tv.speedMps < 1.5 ? 0.8 : 0,
        wetNightNow,
      );
      if (!locked) { const hit = carHit(ps, tv.pos, tv.yaw, tv.vel, 1.1, tm); if (hit > 3) { tv.speedMps *= 0.9; } }
    }
  }
  if (challengeMgr) {
    const events = challengeMgr.step(ps, dt);
    if (festProg) { for (const ev of events) festProg.challenge(ev); festProg.step(dt, ps); }
    if (events.length) {
      const ev = events[events.length - 1];
      msg.textContent = `${ev.title} · ${ev.subtitle}`;
    }
  }
  if (pursuitMode) {
    pursuitMode.step(dt, ps, input, groundH, surfaceAtXZ);
    msg.textContent = pursuitMode.statusText;
    // Live Cops & Robbers Pursuit HUD update (Role badge, APB/Hideout objective, Vehicle Integrity bar)
    const isCop = pursuitMode.role === 'cop';
    const hp = Math.max(0, Math.round(pursuitMode.playerCarHealth));
    const badgeBg = isCop ? 'linear-gradient(90deg,#1a56db,#00daf3)' : 'linear-gradient(90deg,#d40055,#ff8c00)';
    const subLine = isCop
      ? `APB: ${pursuitMode.suspectVehicle.colorName} ${pursuitMode.suspectVehicle.make} ${pursuitMode.suspectVehicle.model}`
      : `HIDEOUT: ${pursuitMode.hideout.name}`;
    pursuitHudEl.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:5px"><span style="padding:2px 9px;border-radius:999px;background:${badgeBg};font:800 10px Outfit,sans-serif;letter-spacing:.16em">${isCop ? 'COP PURSUIT' : 'ROBBER ESCAPE'}</span><span style="font:700 11px 'JetBrains Mono',monospace;color:#ffd166">${subLine}</span><span style="font:700 11px 'JetBrains Mono',monospace;color:#9ef2ff">HP ${hp}%</span></div><div style="font:600 12px Inter,sans-serif;color:#f4ecff">${pursuitMode.statusText} <span style="opacity:.68;font-size:11px">· [G] Siren · [F] On Foot</span></div><div style="height:4px;margin-top:6px;border-radius:4px;background:rgba(255,255,255,.14);overflow:hidden"><div style="height:100%;width:${hp}%;background:${hp > 40 ? '#00f5d4' : '#ff4d6d'}"></div></div>`;
    if (pursuitMode.playerOnFoot.active) {
      s.pos.copy(pursuitMode.playerOnFoot.pos);
      s.yaw = pursuitMode.playerOnFoot.yaw;
      s.sp = pursuitMode.playerOnFoot.speed;
    }
  }
  // Sync rooftop police lightbar strobe cleanly with player Siren ON/OFF state (both Cop Pursuit & Free Roam Police Interceptor)
  {
    const pLights = s.car.userData.sirenLights as THREE.Mesh[] | undefined;
    if (pLights && pLights.length >= 2) {
      if (gameAudio.isSirenOn) {
        const flashMs = gameAudio.currentSirenMode === 'phaser' ? 80 : gameAudio.currentSirenMode === 'yelp' ? 115 : 165;
        const flash = Math.floor(performance.now() / flashMs) % 2 === 0;
        (pLights[0].material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 3.2 : 0.16;
        (pLights[1].material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 0.16 : 3.2;
      } else {
        (pLights[0].material as THREE.MeshStandardMaterial).emissiveIntensity = 0.14;
        (pLights[1].material as THREE.MeshStandardMaterial).emissiveIntensity = 0.14;
      }
    }
    // Nearby AI racer / pursuit / traffic Doppler engine + distant AI police siren audio
    let closestVeh: NearbyVehicleAudioSample | null = null;
    let closestDist = 78;
    const considerVeh = (vx: number, vz: number, velX: number, velZ: number, rpm: number, pitchBaseHz: number, isEv: boolean): void => {
      const dx = vx - ps.pos.x, dz = vz - ps.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1 || dist >= closestDist) return;
      closestDist = dist;
      const approach = -((velX - ps.vel.x) * dx + (velZ - ps.vel.z) * dz) / dist;
      closestVeh = { distanceM: dist, approachMps: approach, rpm, pitchBaseHz, isEv };
    };
    if (competition) {
      for (const r of competition.racers) {
        if (r.isPlayer) continue;
        considerVeh(r.state.pos.x, r.state.pos.z, r.state.vel.x, r.state.vel.z, r.state.rpm, r.spec.engine.pitchBaseHz, r.spec.engine.aspiration === 'Electric');
      }
    }
    if (trafficMgr) {
      for (const tv of trafficMgr.vehicles) {
        considerVeh(tv.pos.x, tv.pos.z, tv.vel.x, tv.vel.z, 1500 + tv.speedMps * 85, 42, false);
      }
    }
    let closestAiCop: { distanceM: number; approachMps: number } | null = null;
    if (pursuitMode) {
      if (pursuitMode.robberUnit && !pursuitMode.robberUnit.disabled) {
        const ru = pursuitMode.robberUnit;
        considerVeh(ru.carState.pos.x, ru.carState.pos.z, ru.carState.vel.x, ru.carState.vel.z, ru.carState.rpm, ru.spec.engine.pitchBaseHz, ru.spec.engine.aspiration === 'Electric');
      }
      let bestCopDist = 135;
      for (const cu of pursuitMode.copUnits) {
        if (cu.disabled) continue;
        const dx = cu.carState.pos.x - ps.pos.x, dz = cu.carState.pos.z - ps.pos.z;
        const dist = Math.hypot(dx, dz);
        considerVeh(cu.carState.pos.x, cu.carState.pos.z, cu.carState.vel.x, cu.carState.vel.z, cu.carState.rpm, 44, false);
        if (dist > 1 && dist < bestCopDist) {
          bestCopDist = dist;
          const approach = -((cu.carState.vel.x - ps.vel.x) * dx + (cu.carState.vel.z - ps.vel.z) * dz) / dist;
          closestAiCop = { distanceM: dist, approachMps: approach };
        }
      }
    }
    gameAudio.updateNearbyVehicles(closestVeh, closestAiCop, dt);
  }
  if (onlineSession.mode !== 'offline') {
    const activeCar = garage.active;
    const activeCarId = activeCar?.carId || 'kestrel';
    const activePaintHex = (() => {
      const p = activeCar?.paint;
      return typeof p === 'string' && /^#[0-9a-f]{6}$/i.test(p) ? parseInt(p.slice(1), 16) : 0xc24d12;
    })();
    onlineSession.step(dt, ps, {
      carId: activeCarId,
      paintHex: activePaintHex,
      onFoot: pursuitMode?.playerOnFoot.active,
      pursuitRole: pursuitMode?.role,
      // On the realtime server: laps done this race + position round the lap (0..1); the server referees both.
      lap: onlineSession.rt ? (lap?.started ? Math.max(0, lap.laps - raceStartLaps) : 0) : (lap?.laps ?? 0) + 1,
      splineT: onlineSession.rt && lap?.started && cityPath.length ? lap.idx / cityPath.length : undefined,
    });
    const remoteCount = onlineSession.remotes.size;
    onlineHubBtn.textContent = remoteCount > 0 ? `ONLINE · ${remoteCount + 1} LIVE` : 'ONLINE · LIVE';
    const wnRemote = Math.min(1, wx.cur.wet * 0.85 + curTod.nightK * 1.15);
    for (const r of onlineSession.remotes.values()) {
      if (!r.mesh) {
        r.mesh = makeTrafficOrAiCarMesh(r.paintHex);
        r.mesh.add(makePlayerNameTag(r.driverName));
        remoteGroup.add(r.mesh);
      }
      if (!r.heroRequested) {
        r.heroRequested = true;
        const scanId = hasScanCar(r.carId) ? r.carId : 'kestrel';
        void loadScanOpponentCar(scanId, r.paintHex, 'hero').then((heroMesh) => {
          if (!heroMesh || !onlineSession.remotes.has(r.peerId)) return;
          if (r.mesh) remoteGroup.remove(r.mesh);
          heroMesh.add(makePlayerNameTag(r.driverName));
          heroMesh.position.copy(r.pos);
          heroMesh.rotation.y = r.yaw;
          r.mesh = heroMesh;
          remoteGroup.add(heroMesh);
          carProbe?.apply(heroMesh, 0.85);
        });
      }
      const gyR = groundH(r.pos.x, r.pos.z);
      r.mesh.position.set(r.pos.x, Math.max(gyR + 0.02, r.pos.y), r.pos.z);
      r.mesh.rotation.order = 'YXZ';
      r.mesh.rotation.y = r.yaw;
      const fxR = Math.sin(r.yaw), fzR = Math.cos(r.yaw);
      const gfR = groundH(r.pos.x + fxR * 1.45, r.pos.z + fzR * 1.45);
      const gbR = groundH(r.pos.x - fxR * 1.45, r.pos.z - fzR * 1.45);
      r.mesh.rotation.x = -Math.atan(Math.max(-0.38, Math.min(0.38, (gfR - gbR) / 2.9)));
      (r.mesh.userData.update as ((sp: number, st: number, dt: number, lights?: boolean, brake?: number, wetNight?: number) => void) | undefined)?.(
        r.speedMps, r.steerAngle, dt, wnRemote > 0.25, r.isBraking ? 0.9 : 0, wnRemote
      );
    }
  } else if (onlineHubBtn.textContent !== 'ONLINE') {
    onlineHubBtn.textContent = 'ONLINE';
  }
  s.pos.set(ps.pos.x, ps.pos.y, ps.pos.z);
  s.yaw = ps.yaw;
  s.sp = ps.forwardSpeed; s.lat = ps.lateralSpeed; s.steer = ps.steerInputSmoothed;
  const kitV0x = ps.vel.x, kitV0z = ps.vel.z;                   // velocity before contact, for the damage kit
  let bumped = false;
  if (collide(s)) {
    gameAudio.playCollision('wall', Math.min(1, Math.max(0.32, Math.hypot(s.sp, s.lat) / 18)));
    s.sp *= 0.86; s.lat *= 0.7; s.hit = 0.4; bumped = true;
  }
  if (worldPhys.stepAndCollide(dt, s.pos, s.yaw, ps.vel, groundH, {
    onSolidHit: (sev, kind, yawKick) => {
      gameAudio.playCollision(kind === 'car' ? 'car' : 'wall', sev);
      const syH = Math.sin(s.yaw), cyH = Math.cos(s.yaw);
      s.sp = ps.vel.x * syH + ps.vel.z * cyH;
      s.lat = ps.vel.x * cyH - ps.vel.z * syH;
      ps.angularVel += yawKick;
      s.hit = Math.max(s.hit, 0.35 + sev * 0.25);
    },
    onSmashHit: (kind, bx, by, bz) => {
      gameAudio.playCollision(kind === 'pole' ? 'car' : 'wall', kind === 'pole' ? 0.52 : 0.32);
      driveInput.rumble(kind === 'pole' ? 0.65 : 0.35, 0.45, 110);
      dust.wheel(0.06, bx, by + 0.3, bz, ps.vel.x * 0.4, ps.vel.z * 0.4, Math.max(12, ps.speedMps), 1.0, 1.0, 1.3);
      const syH = Math.sin(s.yaw), cyH = Math.cos(s.yaw);
      s.sp = ps.vel.x * syH + ps.vel.z * cyH;
      s.lat = ps.vel.x * cyH - ps.vel.z * syH;
      s.hit = Math.max(s.hit, kind === 'pole' ? 0.22 : 0.12);
    },
  })) {
    bumped = true;
  }
  for (const f of cityJerseyFill) f.visible = s.circuitId === 'ironport_grand_circuit';      // the barrier's openings at the cross streets close for the race
  if ((s.circuitId === 'ironport_grand_circuit' || s.circuitId === IND || s.circuitId === HARB || s.circuitId === CIV || s.circuitId === 'great_lakes_cliff_raceway') && barrierCollide(s)) { s.hit = 0.4; bumped = true; }
  else if (s.circuitId !== 'ironport_grand_circuit' && s.circuitId !== IND && s.circuitId !== HARB && s.circuitId !== CIV && s.circuitId !== 'great_lakes_cliff_raceway' && freeRoamBarrierHit(s)) { s.hit = 0.4; bumped = true; }
  else if (scenicRailHit(s)) { s.hit = 0.4; bumped = true; }
  else if (venueWallHit(s)) { s.hit = 0.4; bumped = true; }
  if (bumped) {
    const impulse = Math.hypot(ps.vel.x-kitV0x,ps.vel.z-kitV0z);
    if (impulse > 2.5) gameAudio.playCollision('wall',Math.min(1,0.32+impulse/15));
    else if (ps.speedMps>3) gameAudio.playCollision('scrape',Math.min(1,0.24+ps.speedMps/38));
    driveInput.rumble(0.9,0.7,220);
  }
  else if (ps.isDrifting) driveInput.rumble(0.0, 0.25, 60);
  kitStep(dt, s, bumped, kitV0x, kitV0z);
  garageStep(dt, s, bumped);
  s.hit = Math.max(0, s.hit - dt);
  const lim = meta.width * meta.mpp / 2 - 80, limz = meta.height * meta.mpp / 2 - 80;
  s.pos.x = Math.max(GRID.ox - lim, Math.min(GRID.ox + lim, s.pos.x));
  s.pos.z = Math.max(GRID.oz - limz, Math.min(GRID.oz + limz, s.pos.z));
  // the water (waterPhysics.ts, Era Clash's): it drags, splashes, floats the car on the waves and sinks it; under: back to the start
  // (mark replay discontinuity so car snaps instead of warping through buildings). Without it, deep water sends the car back at once (not on a bridge deck over it)
  const wst = apexWater && !locked ? apexWater.carStep(dt, { x: ps.pos.x, y: ps.pos.y, z: ps.pos.z, yaw: ps.yaw, vel: ps.vel, throttle: input.throttle, brake: input.brake, airborne: ps.isAirborne }) : null;
  if (wst && wst.float > 0.5) ps.angularVel *= Math.exp(-dt * 3);                     // afloat: the wheels barely steer
  if (wst ? wst.sunk : hAt(s.pos.x, s.pos.z) < -1.5 && ps.pos.y < 1) { s.pos.copy(s.startPos); s.yaw = s.startYaw; s.sp = 0; s.lat = 0; bumped = true; replay.markDiscontinuity(); apexWater?.reset(); }
  if (bumped) {                                  // hand the corrected position and speeds back to the physics state
    ps.pos.x = s.pos.x; ps.pos.z = s.pos.z; ps.yaw = s.yaw;
    const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    ps.vel.x = sy * s.sp + cy * s.lat; ps.vel.z = cy * s.sp - sy * s.lat;
  }
  s.pos.y = ps.pos.y;
  const nfx = Math.sin(s.yaw), nfz = Math.cos(s.yaw), nlx = Math.cos(s.yaw), nlz = -Math.sin(s.yaw);
  // 5-point ground contact (4 wheels + center belly): conforms tightly to off-road hills, crests, ruts & gravel with true suspension heave!
  // the road under the four tyres (fitGround): this car's own wheelbase and track, sampled on the level the car is on (a deck over it is not its road)
  const WLp = wheelLayoutOf(s.car);
  const HW = Math.max(1.1, (WLp.z[0] - WLp.z[2]) / 2), HT = Math.max(0.6, (Math.abs(WLp.x[0]) + Math.abs(WLp.x[2])) / 2);
  const onPavedBank = surfaceAtXZ(s.pos.x, s.pos.z) === 'asphalt';
  const maxBankRoll = Math.max(onPavedBank ? 0.25 : 0.29, vBank + 0.08);              // the speedway's turns are banked 24 degrees: the car leans with them
  groundYHint = ps.pos.y;
  if (!fitGround(s.pos.x, s.pos.z, s.yaw, HW, HT, maxBankRoll)) { GP.slopeP = GP.slopeR = 0; GP.floor = ps.pos.y; }
  const slopeP = GP.slopeP, slopeR = GP.slopeR;
  const avgComp = (ps.wheelCompression[0] + ps.wheelCompression[1] + ps.wheelCompression[2] + ps.wheelCompression[3]) * 0.25;
  const floorY = GP.floor;
  const yWant = ps.isAirborne ? Math.max(floorY, ps.pos.y) : Math.max(floorY - 0.03, floorY - avgComp * 0.45);
  // Asymmetric vertical tracking: snap cleanly UP over rising off-road hills/crests (zero ground sinking!), smooth spring droop over dips
  if (carY < -1e8 || Math.abs(carY - yWant) > 1.5) carY = yWant;
  else if (yWant > carY) carY = Math.max(floorY - 0.02, carY + (yWant - carY) * Math.min(1, dt * 48));
  else carY += (yWant - carY) * Math.min(1, dt * 18);
  s.car.position.set(s.pos.x, carY, s.pos.z);
  s.car.rotation.order = 'YXZ';
  s.car.rotation.y = s.yaw;
  // Responsive road-slope + live 4-corner suspension pitch & roll (clamped strictly to physical bank angles!)
  slopePS += (slopeP - slopePS) * Math.min(1, dt * 18); slopeRS += (slopeR - slopeRS) * Math.min(1, dt * 18);
  carPitch += (ps.pitch * 1.0 - carPitch) * Math.min(1, dt * 11); carRoll += (ps.roll * 0.85 - carRoll) * Math.min(1, dt * 11);
  s.car.rotation.x = Math.max(-0.66, Math.min(0.66, -Math.atan(slopePS) + carPitch));    // a 32 deg grade plus the dive: the body follows the road, not a 21 deg cap
  s.car.rotation.z = Math.max(-maxBankRoll - 0.06, Math.min(maxBankRoll + 0.06, Math.atan(slopeRS) + carRoll));
  if (wst && wst.float > 0.001) {                                                     // afloat: on the waves (Era Clash's Floater), easing off the bed
    const k = wst.float;
    s.car.position.y = carY + (Math.max(wst.y, carY) - carY) * k;
    s.car.rotation.x += (-wst.pitch - s.car.rotation.x) * k; s.car.rotation.z += (wst.roll - s.car.rotation.z) * k;
  }
  // the tyres on the road: each wheel's travel is the drawn surface under it against the body as posed above (the sim's heave, pitch and roll on the
  // fitted road), so no tyre sinks into the tarmac or floats over it on a grade, a crown, a kerb or a bank. The sim's own compression is what posed
  // the body; feeding it to the wheels as well put them where the sim's terrain samples were, not where the body was drawn (4 ground samples)
  contactTravel(s.car, playerTravel);
  groundYHint = null;
  const brakeAmt = Math.max(input.brake, hand ? 0.85 : 0);
  const duskAmt = Math.max(0, Math.min(1, (0.24 - sunDir.y) * 2.6));
  const wetNightAmt = Math.min(1, Math.max(curTod.nightK * 1.15, duskAmt * 0.85, wx.cur.wet * 0.85, wx.cur.cloudDark * 0.45));
  const headlightsOn = wetNightAmt > 0.16 || apexLighting.controller.fogMod.interiorMix > 0.25 || tunnelDepth(s.pos.x, s.pos.y, s.pos.z) > 0.2;
  (s.car.userData.update as ((sp: number, st: number, dt: number, lights?: boolean, brake?: number, wetNight?: number, wheelComp?: readonly [number, number, number, number], wheelSpeed?: readonly number[], brakeHeat?: readonly number[]) => void) | undefined)?.(
    s.sp, ps.steerAngle, dt, headlightsOn, brakeAmt, wetNightAmt, playerTravel as unknown as readonly [number, number, number, number], playerWheelSpeed(hand, input.throttle), ps.brakeTemp
  );
  if (xray?.on) xray.update({ dt, rpm: ps.rpm, gear: ps.gear, throttle: input.throttle, brake: brakeAmt, steer: ps.steerAngle, wheelSpeed: playerWheelV, speed: s.sp, shiftTimer: ps.shiftTimer, backfire: ps.backfireEvent, comp: playerTravel });
  // spray and mist off the four tyres: more from deep water, more at speed, a little from any wet road
  if (!ps.isAirborne && !locked) {
    const sy1 = Math.sin(s.yaw), cy1 = Math.cos(s.yaw), spdH = Math.hypot(ps.vel.x, ps.vel.z), road = surfaceAtXZ(s.pos.x, s.pos.z) === 'asphalt';
    const wetBase = road ? wx.cur.wet * 0.42 : wx.cur.wet * 0.12;
    let sfxWheel = 0, sfxExposure = 0, sfxPaved = true;
    hapticWheels.length = 0;
    for (const [ox, oz, bigK] of [[0.81, 1.48, 0.0], [-0.81, 1.48, 0.0], [0.82, -1.59, 0.4], [-0.82, -1.59, 0.4]]) {
      const x = s.pos.x + cy1 * ox + sy1 * oz, z = s.pos.z - sy1 * ox + cy1 * oz;
      const pd = road ? puddleDepth(x, z, poolLevel) : 0;
      wetTyre(dt, x, z, ps.vel.x, ps.vel.z, spdH, wetBase, pd, bigK, true, `p${ox}${oz}`);
      // dust and clods off anything loose: a rally road throws the most, sand and grass less, and wet ground turns to mud that stays down
      const sf = surfaceAtXZ(x, z), loose = sf === 'gravel' ? 1 : sf === 'sand' ? 0.6 : sf === 'grass' ? 0.35 : 0;
      const inMud = loose > 0 && !!venues?.mudAt(x, z);                                   // the derby bowls: wet mud, slung rather than dusty
      if (loose > 0) dust.wheel(dt, x, groundH(x, z), z, ps.vel.x, ps.vel.z, spdH, loose * (1 - 0.65 * wx.cur.wet) * (inMud ? 0.12 : 1), Math.abs(ps.lateralSpeed) / Math.max(spdH, 4) + (ps.isDrifting ? 0.5 : 0), bigK + 0.4);
      // real debris, tread dirt and tyre marks (surfaceFx.ts): scrub from the tyre's slide, a locked or handbraked wheel, and wheelspin on a hard launch
      {
        const wi = sfxWheel++, rear = wi >= 2;
        const lock = (input.brake > 0.85 && spdH > 7 ? 0.45 : 0) + (rear && hand && spdH > 4 ? 0.8 : 0);
        const spinK = rear ? Math.max(0, Math.min(1, (input.throttle - 0.55) * 2.2)) * Math.max(0, 1 - spdH / 22) : 0;
        const scrub = Math.min(1.5, (ps.wheelSlip[wi] ?? 0) + lock + spinK * 0.7 + (ps.isDrifting ? 0.35 : 0));
        const gy = groundH(x, z);
        hapticWheels.push({ y: gy, surf: (sf === 'gravel' || sf === 'grass' || sf === 'sand' ? sf : 'asphalt') as HapticSurface });
        sfxExposure += surfaceWheel(dt, 'player', wi, x, gy, z, ps.vel.x, ps.vel.z, spdH, sf, inMud, scrub, spinK, bigK + 0.3) * 0.25;
        if (sf !== 'asphalt') sfxPaved = false;
        if (inMud && spdH > 4 && Math.random() < dt * (0.6 + scrub * 2 + spdH / 14)) { const R = sfx(); R.mud.track('player', s.car); R.mud.selfSplat('player', ox, oz, 0.02 + Math.random() * 0.03); }
      }
    }
    if (sfxRig) { sfxRig.exposureNow = Math.max(sfxRig.exposureNow, sfxExposure); sfxRig.playerPaved = sfxPaved; }
  }
  // what the tyres roll over, felt in the controller (roadHaptics.ts): kerbs, steps, loose ground, rail crossings, landings
  if (!locked && !walker.active && !air?.flying && !air?.diving) {
    const fx = s.pos.x + Math.sin(s.yaw) * 1.48, fz = s.pos.z + Math.cos(s.yaw) * 1.48;
    const rr = roadHaptics.step(dt, ps.isAirborne ? [] : hapticWheels, Math.hypot(ps.vel.x, ps.vel.z), ps.isAirborne, crossingPatches.length > 0 && crossingFlatAt(fx, fz) > 0.97);
    if (rr) driveInput.rumble(rr.strong, rr.weak, rr.ms);
  }
  // Record 1:1 frame-accurate replay telemetry once launch begins (never record dead pre-race grid hold frames)
  if (!inVictory && !locked) {
    let rFlags = Math.round(255 * Math.max(0,Math.min(1,Math.max(...ps.wheelSlip)))) << SLIP_SHIFT;
    if (ps.backfireEvent) rFlags |= POP;
    if (ps.surface !== 'asphalt') rFlags |= UNPAVED;
    if (ps.isDrifting) rFlags |= REPLAY_FLAG_DRIFT;
    if (ps.isAirborne) rFlags |= REPLAY_FLAG_AIRBORNE;
    if ((cliffTunnelNear && cliffTunnelNear(s.pos.x, s.pos.z, 14)) || inTunnelTube(s.pos.x, s.pos.z)) rFlags |= REPLAY_FLAG_TUNNEL;
    if (headlightsOn) rFlags |= REPLAY_FLAG_HEADLIGHTS;
    const hitImpact = bumped ? Math.min(1, Math.hypot(s.sp, s.lat) / 26) : 0;
    logRaceMusic(replayClock);
    replay.record({
      t: (driveClock += dt, replayClock += SPEED_FEEL_CLASSIC ? Math.min(dt, 0.05) : dt),   // the replay runs on the time the player's car was stepped
      x: s.car.position.x,
      y: s.car.position.y,
      z: s.car.position.z,
      yaw: s.car.rotation.y,
      pitch: s.car.rotation.x,
      roll: s.car.rotation.z,
      speed: s.sp,
      steerAngle: ps.steerAngle,
      brake: brakeAmt,
      wetNight: wetNightAmt,
      latSpeed: s.lat,
      throttle: locked ? rawGas : input.throttle,
      rpm: ps.rpm,
      gear: ps.forwardSpeed < -0.5 ? -1 : ps.gear,
      hit: hitImpact,
      flags: rFlags,
      wheelComp: playerTravel,
      wheelSpeed: playerWheelV,
      brakeHeat: ps.brakeTemp,
    });
  }
  camIdle += dt;
  const dragging = camIdle < 1.4;
  if (lookBack) camYawOff += (Math.PI - camYawOff) * Math.min(1, dt * 8);
  else if (!dragging) { camYawOff += (Math.round(camYawOff / (Math.PI * 2)) * Math.PI * 2 - camYawOff) * Math.min(1, dt * 2.5); camPitchOff += (0 - camPitchOff) * Math.min(1, dt * 2.5); }
  // Victory cinematic orbit camera takes over gracefully on race finish!
  if (inVictory && victoryCine) {
    const tV = victoryCine.elapsed;
    const ang = s.yaw + 0.65 + tV * 0.38;
    const r = 6.2 + Math.sin(tV * 0.45) * 0.65;
    const camX = s.pos.x + Math.sin(ang) * r;
    const camZ = s.pos.z + Math.cos(ang) * r;
    const camYWant = Math.max(groundH(camX, camZ) + 0.85, s.car.position.y + 1.55 + Math.sin(tV * 0.52) * 0.35);
    s.camPos.lerp(new THREE.Vector3(camX, camYWant, camZ), 1 - Math.exp(-dt * 4.5));
    camera.position.copy(s.camPos);
    // Offset look slightly to the right of the car so the hero car frames cleanly left-of-center beside the post-race results panel!
    const rightX = Math.cos(ang), rightZ = -Math.sin(ang);
    camera.lookAt(s.pos.x + rightX * 1.1, s.car.position.y + 0.78, s.pos.z + rightZ * 1.1);
    const fovWant = 42;
    if (Math.abs(camera.fov - fovWant) > 0.05) { camera.fov += (fovWant - camera.fov) * Math.min(1, dt * 3.5); camera.updateProjectionMatrix(); }
    return;
  }
  // broadcast intro: the show owns the camera; on its hand-off the fly-in below starts from its clouds, and the clouds part over the fly-in
  if (bIntro?.active) {
    const h = bIntro.update(dt);
    if (!h) return;
    beginFlyIn(h.from, h.look, h.fov, h.near);
    bIntroOut = bIntro; bIntro = null;
    driveHud.style.display = 'block'; photoBtn.style.display = 'block';
  }
  if (bIntroOut && !bIntroOut.afterHandoff(dt)) { bIntroOut.dispose(); bIntroOut = null; }
  // Seamless curved drone fly-in from map/briefing view straight into the rear chase camera behind the player car!
  if (driveIntro?.active) {
    // Stamp wall-clock start on the FIRST actually rendered drive frame (after startDrive setup finishes) so a launch frame NEVER teleports past the swoop!
    const nowMs = performance.now();
    if (driveIntro.startedAt <= 0) {
      driveIntro.startedAt = nowMs;
    } else {
      const rawWallDt = Math.max(0.001, (nowMs - driveIntro.lastAt) / 1000);
      const step = Math.min(rawWallDt, 0.08);
      driveIntro.dtS = driveIntro.dtS > 0 ? driveIntro.dtS + (step - driveIntro.dtS) * 0.28 : step;
      driveIntro.t += driveIntro.dtS;
      // Safety ceiling so a crawling frame rate can never trap the camera for long.
      driveIntro.wall += rawWallDt;
      if (driveIntro.wall > driveIntro.dur + 2.0) driveIntro.t = driveIntro.dur;
    }
    driveIntro.lastAt = nowMs;
    const u = Math.min(1, driveIntro.t / driveIntro.dur);
    // Stagger weather + vegetation + grass + tree pre-warming across separate mid-air frames BEFORE 3-2-1 starts
    // so NOTHING compiles or rebuilds during the countdown or on GO!
    if (!driveIntro.wxWarmed && u >= 0.18) {
      driveIntro.wxWarmed = true;
      void warmWeather();
    } else if (!driveIntro.vegWarmed && u >= 0.35) {
      driveIntro.vegWarmed = true;
      vegetation?.prewarmAt(s.pos, new THREE.Vector3(nfx, 0, nfz));
    } else if (!driveIntro.grassWarmed && u >= 0.55) {
      driveIntro.grassWarmed = true;
      grassField?.update(0.016, s.pos);
    } else if (!driveIntro.treesWarmed && u >= 0.72) {
      driveIntro.treesWarmed = true;
      for (const tf of treeFields) tf.update(0.016, s.pos);
    }
    // Quintic smootherstep for silky drone acceleration and soft lock-in deceleration
    const e = u * u * u * (u * (u * 6 - 15) + 10);
    const om = 1 - e;
    const p3 = new THREE.Vector3(
      s.pos.x - nfx * s.camDist * camZoom,
      Math.max(groundH(s.pos.x - nfx * s.camDist, s.pos.z - nfz * s.camDist) + 0.9, s.car.position.y + s.camH * camZoom),
      s.pos.z - nfz * s.camDist * camZoom,
    );
    const curPos = new THREE.Vector3()
      .addScaledVector(driveIntro.p0, om * om * om)
      .addScaledVector(driveIntro.p1, 3 * om * om * e)
      .addScaledVector(driveIntro.p2, 3 * om * e * e)
      .addScaledVector(p3, e * e * e);
    // soft floor (softplus) instead of a hard clamp, so terrain under the path bends it smoothly rather than kinking it
    const minGround = groundH(curPos.x, curPos.z) + 1.1;
    const over = curPos.y - minGround;
    if (over < 6) curPos.y = minGround + Math.log1p(Math.exp(over * 1.5)) / 1.5;
    const targetEnd = new THREE.Vector3(s.pos.x + nfx * 9, s.car.position.y + 0.95, s.pos.z + nfz * 9);
    // turn the gaze by angle (slerp between "looking at the map focus" and "looking at the car"), not by sliding a point between two far-apart
    // targets, which whipped the view round in the last half-second
    camera.position.copy(curPos);
    camera.lookAt(driveIntro.fromLook);
    const qFrom = camera.quaternion.clone();
    camera.lookAt(targetEnd);
    const w = Math.min(1, u * 1.08);
    camera.quaternion.slerpQuaternions(qFrom, camera.quaternion.clone(), w * w * w * (w * (w * 6 - 15) + 10));
    s.camPos.copy(curPos);
    const targetIntroFov = computeAdaptiveFov(54, camera.aspect, 78);
    camera.fov = driveIntro.fromFov + (targetIntroFov - driveIntro.fromFov) * e;
    camera.near = Math.max(1.0, driveIntro.fromNear + (1.0 - driveIntro.fromNear) * Math.min(1, u * 1.4));
    camera.far = 18000 + (40000 - 18000) * (1 - e);
    camera.updateProjectionMatrix();
    if (u >= 1) {
      // End the aerial overlay before the grid cuts, including on a slow GPU.
      bIntroOut?.dispose(); bIntroOut = null;
      if (!rtHold && s.circuitId !== 'free' && s.wasLocked) {
        s.lock = 3; countClock = null;
      }
      driveIntro.active = false;
      driveIntro = null;
      camera.near = 1.0;
      camera.far = 18000;
      camera.fov = computeAdaptiveFov(54, camera.aspect, 78);
      camera.updateProjectionMatrix();
    }
    return;
  }
  // Forza-style views: 0 near chase, 1 far chase, 2 hood, 3 dash, 4 first person (the driver's eyes). Chase views sit at a fixed length behind the car;
  // the others are fixed to the car body and look along it, with mouse free-look on top.
  const view = s.camView;
  // depth precision: keeping near >= 0.14 m in hood/dash/cockpit (3x finer Z-buffer than 0.05 m) and 1.0 m in chase prevents pavement/kerb peeling past 300 m.
  const nearWant = view >= 2 ? 0.14 : 1.0;
  if (camera.near !== nearWant) { camera.near = nearWant; camera.updateProjectionMatrix(); }
  const driverObj = s.car.getObjectByName('driver');
  const cockpit = (s.car.userData.kit as CarKit | undefined)?.cockpit;
  // the player's avatar drives, hands on the wheel; in the Driver view you see your own arms and legs (head folded away)
  const seconds = gridCuts && !preparing && !inVictory && !introFlying && !walker.active &&
    !(rtHold && 'lobby' in rtHold) ? s.lock : 0;
  const shot = gridDirector.choose(s.car, seconds, driverObj?.userData.avatar === 'seated');
  const insideCar = shot === 'driver' || (shot === 'race' && (view === 3 || view === 4));
  // every liner on the car, not the list taken at load: the hero detail levels (shotDetail) bring their own dark cabin liners, which stayed
  // drawn in the Dash and Driver views and covered the windows (the "blacked-out" in-car views)
  if (insideCar || s.car.userData.linersHidden) {
    s.car.traverse(o => { if (o.userData.cabinLiner) o.visible = !insideCar; });
    s.car.userData.linersHidden = insideCar;
  }
  if (driverObj) {
    const portrait = shot === 'driver';
    if (portrait && driverObj.parent && !driverObj.parent.visible) {
      gridCabin = driverObj.parent;
      gridCabin.visible = true;
    }
    driverObj.visible = updatePlayerDriver(driverObj, view === 4 && shot === 'race', cockpit?.steeringWheel, dt);
    gridDriverFace(driverObj, seconds > 1 && seconds < 2.12, gridFace);
  }
  if (cockpit) {
    cockpit.group.visible = shot === 'driver' || (view === 4 && shot === 'race');                          // Driver view (the Dash camera sits where the dash is); the opaque generated glass hides it from outside
    if (cockpit.group.visible) cockpit.update({ steer: ps.steerAngle, rpm: ps.rpm, speedMps: ps.forwardSpeed, gear: ps.forwardSpeed < -0.5 ? -1 : ps.gear });
  }
  // the sense of speed (speedFeel.ts, one row per view in SPEED_VIEWS): the view widens with speed and kicks wider while the car pulls, the
  // chase camera tucks in and drops toward the road, falls back on the throttle and comes in on the brakes, and the road shakes it from ~45 mph
  const sf = speedFeel(ps.speedMps, view), sv = speedView(view);
  {
    const a = dt > 1e-4 && camAccPrev !== null ? (ps.forwardSpeed - camAccPrev) / dt / 9.81 : 0;
    camAccPrev = ps.forwardSpeed;
    if (Number.isFinite(a) && Math.abs(a) < 4 && !locked) camAcc += (Math.max(-1.2, Math.min(0.8, a)) - camAcc) * Math.min(1, dt * 3.2);   // g, smoothed over ~0.3 s
    if (locked || inVictory) camAcc *= Math.max(0, 1 - dt * 4);
  }
  const pullG = camAcc;
  const fovKick = sv.fovKick * Math.max(0, pullG) * Math.min(1, Math.abs(ps.forwardSpeed) / 6);
  if (view < 2) {
    const ca = s.yaw + camYawOff;
    const pull = pullG > 0 ? sv.pullAccel * pullG : sv.pullBrake * pullG;
    const cdist = s.camDist * camZoom * sf.camDist + pull;      // distance behind the car
    const want = new THREE.Vector3(s.pos.x - Math.sin(ca) * cdist * Math.cos(camPitchOff), s.car.position.y + s.camH * camZoom * sf.camH + Math.sin(camPitchOff) * cdist, s.pos.z - Math.cos(ca) * cdist * Math.cos(camPitchOff));
    s.camPos.x = want.x; s.camPos.z = want.z;
    s.camPos.y += (want.y - s.camPos.y) * Math.min(1, dt * 10);
    const fovWant = computeAdaptiveFov(sf.fov + fovKick, camera.aspect, 80);
    if (Math.abs(camera.fov - fovWant) > 0.05) { camera.fov += (fovWant - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); }
    const ch = groundH(s.camPos.x, s.camPos.z) + 0.9;
    if (s.camPos.y < ch) s.camPos.y = ch;
    camera.position.copy(s.camPos);
    // aim well down the road, not at the bumper: the look point sits 15 m ahead above the roof line, so the camera tilts up just enough that the
    // car fills the lower third and the road ahead stays in view (12-13: "hard to see down the road"); at speed the aim drops a little so more
    // road streams past. (It used to run out to 27 m at speed, which flattened the view and lifted the horizon: less road, less speed.)
    const aheadFree = Math.max(0, 1 - Math.abs(camYawOff) / 0.5);
    const ahead = (sv.aheadM + sv.aheadFx * sf.fx) * aheadFree;
    const aimH = sv.aimH - sv.aimDrop * sf.fx;
    camera.lookAt(s.pos.x + nfx * ahead, s.car.position.y + aimH, s.pos.z + nfz * ahead);
  } else {
    // hood, dash, driver's eyes, front bumper, in the car frame (+z forward); the bumper cam sits just ahead of the car's nose, low on the road
    const LOC: [number, number, number][] = [[0, 1.16, 0.95], [0.4, 1.03, 0.14], [0.4, 1.1, -0.36], [0, 0.52, bumperZ(s.car)]];
    s.car.updateMatrixWorld(true);
    const p = new THREE.Vector3(...LOC[view - 2]);
    s.car.localToWorld(p);
    s.camPos.copy(p);
    camera.position.copy(p);
    const flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);          // the car faces +z, a camera looks down -z
    const free = new THREE.Quaternion().setFromEuler(new THREE.Euler(-camPitchOff * 0.8 - 0.04, camYawOff, 0, 'YXZ'));
    camera.quaternion.copy(s.car.quaternion).multiply(flip).multiply(free);
    const fovWant = computeAdaptiveFov(sf.fov + fovKick, camera.aspect, 80);
    if (Math.abs(camera.fov - fovWant) > 0.05) { camera.fov += (fovWant - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); }
  }
  // road and wind shake, as a small rotation (every view): a fast road buzz and a slower sway, in degrees from SPEED_VIEWS; ~1 px at 70 mph
  if (sf.shakeDeg > 0 && !inVictory && !walker.active) {
    const t = performance.now() / 1000, k = sf.shakeDeg * Math.PI / 180;
    camera.rotateX(k * (Math.sin(t * 23.7) * 0.5 + Math.sin(t * 13.1 + 0.6) * 0.35 + Math.sin(t * 2.3 + 1.1) * 0.3));
    camera.rotateY(k * 0.6 * (Math.sin(t * 19.3 + 2.1) * 0.5 + Math.sin(t * 1.7 + 0.4) * 0.35));
    camera.rotateZ(k * 0.5 * (Math.sin(t * 11.9 + 0.9) * 0.6 + Math.sin(t * 3.1) * 0.4));
  }
  if (gridDirector.frame(camera, s.car, shot, seconds, gridFace, countEl)) postCut = true;
  speedFeelNow = { view, mph: Math.abs(ps.speedMps) * 2.23694, fx: sf.fx, danger: sf.danger, fov: camera.fov, kick: fovKick, pullG, shakeDeg: sf.shakeDeg, motion: sf.motion, streak: sf.streak, wind: sf.wind, roar: sf.roar };
  // on foot and in the air the camera keeps its own position: s.camPos is pulled back behind the parked vehicle by the chase camera above every frame,
  // and sharing it left the view stuck at the vehicle while the player walked or flew off
  const footOrAir = walker.active ? 'foot' : air && (air.flying || air.diving) ? 'air' : null;
  if (footOrAir !== otherCamMode) { otherCam.copy(camera.position); otherCamMode = footOrAir; }
  if (footOrAir === 'foot' && hunt.active && hunt.aiming) { hunt.aimCamera(camera, new THREE.Vector3(walker.pos.x, walker.pos.y + (hunt.crouch ? 1.1 : 1.55), walker.pos.z), walker.yaw, huntFovBase || 60); }   // through the scope
  else if (footOrAir === 'foot' && interiors?.active) { const at = interiors.camera(walker.pos, camYawOff, otherCam, dt, interiorSnap); interiorSnap = false; camera.position.copy(otherCam); camera.lookAt(at); }   // the dollhouse view inside
  else if (footOrAir === 'foot') {                                                     // over the walker's shoulder
    const at = walker.camera(dt, otherCam, groundH, camYawOff, camPitchOff, { solid: footSolid }); camera.position.copy(otherCam); camera.lookAt(at);
    if (camera.near !== 0.1) { camera.near = 0.1; camera.updateProjectionMatrix(); }   // the boom can come in close (walls): the chase camera's 1 m near plane would cut the body
  }
  else if (footOrAir === 'air') { const at = air!.camera(dt, otherCam, groundH, camYawOff, camPitchOff); if (at) { camera.position.copy(otherCam); camera.lookAt(at); } }   // behind the aircraft or the skydiver
  else if (camera.near === 0.1) { camera.near = 1.0; camera.updateProjectionMatrix(); }   // back in the car: the chase camera's 1 m near plane (depth precision)
  walker.blend.apply(camera, dt);                                                    // getting out / in: the camera eases between the car's rig and the walker's (onFoot.ts CamBlend)
  // Keep downtown lap tracker synced on ironport_grand_circuit, and build rich live POS + LAP/PROGRESS + TIMER HUD on EVERY race!
  if (s.circuitId === 'ironport_grand_circuit') lapStep(s.pos.x, s.pos.z, performance.now() / 1000);
  let lapTxt = '';
  let opponents: MapOpponent[] | undefined;
  if (competition) {
    const me = competition.racers.find((r) => r.isPlayer);
    opponents = competition.racers
      .filter((r) => !r.isPlayer)
      .map((r) => ({ x: r.state.pos.x, z: r.state.pos.z, isLeader: r.position === 1 }));
    if (me) {
      const posCol = me.position === 1 ? '#ffd166' : me.position === 2 ? '#dbe4ee' : me.position === 3 ? '#e8a26e' : '#68dbe4';
      const total = competition.racers.length;
      const elapsedSec = raceClockStart > 0 ? Math.max(0, driveClock - raceClockStart) : 0;
      const timerStr = locked ? '--:--.--' : fmtT(elapsedSec);
      const gapStr = me.position === 1 ? '<span style="color:#ffd166">LEADER</span>' : `+${me.gapToLeaderSec.toFixed(1)}s`;
      if (CLOSED_CIRCUITS.has(s.circuitId)) {
        const totalLaps = competition.totalLaps;
        const curLap = s.circuitId === 'ironport_grand_circuit' && lap
          ? Math.min(totalLaps, Math.max(1, lap.laps - raceStartLaps + 1))
          : Math.min(totalLaps, Math.max(1, me.lap));
        const pct = locked ? 0 : Math.max(0, Math.min(99, Math.round(me.splineT * 100)));
        const bestSec = me.bestLapSec ?? (s.circuitId === 'ironport_grand_circuit' ? lap?.best : null);
        lapTxt = `<span style="color:${posCol};font-weight:900">POS ${me.position}/${total}</span> &nbsp;·&nbsp; LAP ${curLap}/${totalLaps} &nbsp;·&nbsp; ${pct}% &nbsp;·&nbsp; ${timerStr} &nbsp;·&nbsp; ${gapStr}` + (bestSec ? ` &nbsp;·&nbsp; BEST ${fmtT(bestSec)}` : '');
      } else {
        const stagePct = stagePath ? Math.round((stagePath.idx / Math.max(1, (meta.circuits[s.circuitId]?.xz.length ?? 100) - 1)) * 100) : Math.round(me.splineT * 100);
        lapTxt = `<span style="color:${posCol};font-weight:900">POS ${me.position}/${total}</span> &nbsp;·&nbsp; STAGE ${Math.max(0, Math.min(100, stagePct))}% &nbsp;·&nbsp; ${timerStr} &nbsp;·&nbsp; ${gapStr}`;
      }
    }
  }
  if (onlineSession.mode !== 'offline' && onlineSession.remotes.size > 0) {
    opponents = opponents ?? [];
    for (const r of onlineSession.remotes.values()) {
      opponents.push({ x: r.pos.x, z: r.pos.z, isLeader: true });
    }
  }
  // on foot or flying: the minimap follows the player, not the parked vehicle, and the car's speedometer is put away (the flight line shows in the status bar)
  const hudF = walker.active ? { pos: walker.pos, yaw: walker.yaw } : air?.focus() ?? null;
  racingHud.setInstruments(!hudF);
  racingHud.update(dt, { speed: ps.forwardSpeed, rpm: ps.rpm, redline: SOV_SPEC.engine.redlineRpm, gear: ps.forwardSpeed < -0.5 ? -1 : ps.gear, gears: SOV_SPEC.gearRatios.length, shift: ps.shiftTimer > 0, x: hudF ? hudF.pos.x : ps.pos.x, z: hudF ? hudF.pos.z : ps.pos.z, yaw: hudF ? hudF.yaw : ps.yaw, throttle: locked ? rawGas : input.throttle, brake: input.brake, rain: wx.cur.rain, wetness: roadWater.wetness, hydro, drift: ps.isDrifting, collision: s.hit > 0, assist: assistBrakeShown > 0.25, lapHtml: lapTxt, mode: VIEW_NAMES[s.camView], touch: driveInput.touchMode, opponents });
}
addEventListener('keydown', (e) => {
  if (quickMenu.isOpen()) {                                                           // paused: only the menu's own keys
    if ((e.code === 'Escape' || e.code === 'Tab') && settingsEl.style.display !== 'block') { e.preventDefault(); quickMenu.close(); }
    return;
  }
  if (e.isTrusted) flightPadLabels = false;                                           // a real key: keyboard labels (the controller's presses arrive as synthetic keys)
  if (e.code === 'KeyG' && driving && !pursuitMode && !replay.active && (walker.active || air?.flying || !isPlayerPoliceCar())) { e.preventDefault(); toggleWalker(); return; }   // D-pad left: in and out (F on the keyboard)
  if (e.code === 'KeyK' && driving && !replay.active) { e.preventDefault(); photo.toggle(); return; }
  if (e.code === 'KeyV' && driving && !replay.active && !walker.active) { e.preventDefault(); cycleVehicle(); return; }
  if (e.code === 'KeyV' && walker.active && !e.repeat) { e.preventDefault(); walker.toggleView(); return; }   // on foot: first / third person (Vesselbound's V)
  if (e.code === 'KeyF' && driving && !pursuitMode && !replay.active) { e.preventDefault(); toggleWalker(); return; }
  if (driving && walker.active && !replay.active) {                                    // on foot: fishing and the Journal
    if (e.code === 'KeyH' && !interiors?.active && !hoops?.active && !fishing.active) { e.preventDefault(); hunt.toggle(); if (!hunt.active) { walker.mesh.scale.y = 1; hunt.setAiming(false, camera, huntFovBase || camera.fov); } return; }
    if (e.code === 'KeyE' && skateInst?.active) { e.preventDefault(); skateInst.stop(); walker.mesh.scale.y = 1; walker.mesh.rotation.set(0, walker.yaw, 0); showBanner('OFF THE BOARD', '', 900); return; }
    if (e.code === 'KeyE' && !hunt.active && !interiors?.active && !hoops?.active && !mountainsInst?.busy && !fishing.active && skateInst?.parkAt(walker.pos.x, walker.pos.z)) { e.preventDefault(); skateInst.start(walker.pos.x, walker.pos.z, walker.yaw); return; }
    if (mountainsInst?.busy) {
      if (e.code === 'KeyE') { e.preventDefault(); mountainsInst.act(); return; }
      if (e.code === 'KeyQ') { e.preventDefault(); mountainsInst.cycleRun(); return; }
    }
    if (hunt.active) {
      if (e.code === 'KeyQ') { e.preventDefault(); hunt.cycle(); return; }
      if (e.code === 'KeyC') { e.preventDefault(); hunt.crouch = !hunt.crouch; return; }
      if (e.code === 'KeyE') { e.preventDefault(); hunt.act(new THREE.Vector3(walker.pos.x, walker.pos.y + (hunt.crouch ? 1.1 : 1.55), walker.pos.z), walker.yaw, walker.pos); return; }
    }
    if (e.code === 'KeyE') {
      e.preventDefault();
      if (interiors?.active) { if (interiors.atFrontDoor(walker.pos)) leaveInterior(); else showBanner('THE WAY OUT IS THE FRONT DOOR', '', 1200); return; }
      if (hoops?.active) { hoops.stop(); showBanner('YOU WALKED OFF', '', 1000); return; }
      const cp = lifeUi?.cardPlace;
      if (cp !== null && cp !== undefined && interiors?.enterable(interiors.life.places[cp])) { enterInterior(cp); return; }   // E again at a door: go in
      if (!fishing.active && cp == null && startPickup()) return;                         // on a court: a pickup game
      if (!fishing.active && cp == null && !fishing.waterAhead() && mountains().tryStart(walker.pos, walker.yaw)) return;   // steep rock ahead: climb; the gondola station: ride
      if (fishing.active || fishing.waterAhead() || !lifeUi?.inspect(walker.pos)) fishing.toggle();   // the water first, then a door
      return;
    }
    if (e.code === 'KeyQ' && fishing.active) { e.preventDefault(); fishing.cycleLure(); return; }
    if (e.code === 'KeyJ') { e.preventDefault(); fishing.toggleBook(); return; }
  }
  if (e.code === 'KeyN' && driving && !replay.active && !satnavUi?.open) { e.preventDefault(); openSatnav(); return; }
  if ((e.code === 'KeyJ' || e.code === 'KeyT') && driving && air?.flying) { e.preventDefault(); if (air.jump(groundH)) showBanner('JUMP! SPACE OPENS THE CANOPY', 'gold', 2200); else if (air.message) showBanner(air.message.toUpperCase(), 'bad', 1400); return; }
  if (e.code === 'Space' && driving && air?.diving) { e.preventDefault(); air.openCanopy(); }
  if (replay.active) {
    const wasPaused = replay.paused;
    if (replay.key(e.code)) {
      if (replay.active && wasPaused !== replay.paused) gameAudio.setPaused(replay.paused);
      e.preventDefault();
      if (!replay.active && driving) {
        if (victoryCine?.active) { clearVictoryCine(); preset('overview'); }
        else { driveHud.style.display = 'block'; syncPoliceControlsUi(); s2cam(); gameAudio.setPaused(false); }
      }
    }
    return;
  }
  if (!driving) return;
  // on foot the car's own keys do nothing (they used to cycle the parked car's camera, reset it to the start, start a replay)
  if (walker.active && (['KeyP', 'KeyR', 'KeyB', 'KeyL', 'KeyC'].includes(e.code) || /^Digit[1-6]$/.test(e.code))) return;
  if (e.code === 'KeyP') { if (replay.start()) { clearVictoryCine(); driveHud.style.display = 'none'; policeControlsEl.style.display = 'none'; countEl.style.display = 'none'; gameAudio.setPaused(false); } return; }
  if (e.code === 'KeyG' && isPlayerPoliceCar()) { e.preventDefault(); gameAudio.toggleSiren(); syncPoliceControlsUi(); return; }
  if (e.code === 'KeyT' && isPlayerPoliceCar()) { e.preventDefault(); gameAudio.cycleSirenMode(); syncPoliceControlsUi(); return; }
  if (e.code === 'KeyH' && isPlayerPoliceCar()) { e.preventDefault(); gameAudio.triggerAirHorn(); return; }
  if (e.code === 'KeyB') { lookBack = true; return; }
  if (e.code === 'KeyL') { assist.line = !assist.line; saveAssist(); const cb = document.getElementById('tLine') as HTMLInputElement | null; if (cb) cb.checked = assist.line; return; }
  if (e.code === 'Escape' || e.code === 'Tab') { e.preventDefault(); if (!victoryCine?.active) quickMenu.open(); else { play.emit('quit', { where: 'drive' }); preset('overview'); } return; }
  if (e.code === 'KeyR') { const kit = driving.car.userData.kit as CarKit | undefined; repairCar(kit);
    if (kit) raceDamage.add(replayClock, kit, () => repairCar(kit), () => repairCar(kit)); play.emit('reset'); play.emit('car_reset'); driving.pos.copy(driving.startPos); driving.yaw = driving.startYaw; driving.sp = 0; driving.lat = 0; driving.ps = createCarState(driving.startPos.x, driving.startPos.y, driving.startPos.z, driving.startYaw); lapReset(); replay.markDiscontinuity(); return; }
  if (e.code === 'KeyC' || /^Digit[1-6]$/.test(e.code)) {
    const V = CHASE_VIEWS;
    driving.camView = e.code === 'KeyC' ? (driving.camView + 1) % VIEW_COUNT : Number(e.code.slice(5)) - 1;
    if (driving.camView < 2) { driving.camDist = V[driving.camView][0]; driving.camH = V[driving.camView][1]; }
    camYawOff = 0; camPitchOff = 0; driveViewShown = performance.now();
    play.emit('camera');
    return;
  }
  keys.add(e.code, e.timeStamp);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { keys.delete(e.code, e.timeStamp); if (e.code === 'KeyB') lookBack = false; });
// a key still "held" when the window loses focus (alt-tab, a click elsewhere) would otherwise keep driving the car on its own
addEventListener('blur', () => { keys.clear(); lookBack = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); lookBack = false; } });
// after a replay the chase camera starts from wherever the replay left it; snap it behind the car
function s2cam(): void { if (driving) driving.camPos.copy(camera.position); }

// ---------- full-page boot splash controller ----------
let bootDismissed = false;
let bootProgressAt = performance.now();                 // last time the load moved on (the stall watchdog below reads it)
function bootHeartbeat(): void { bootProgressAt = performance.now(); }
function setBootProgress(pct: number, stage: string): void {
  bootProgressAt = performance.now();
  const fill = document.getElementById('bootBarFill');
  const pctEl = document.getElementById('bootPct');
  const stageEl = document.getElementById('bootStage');
  const clamped = Math.max(4, Math.min(100, Math.round(pct)));
  if (fill) fill.style.width = `${clamped}%`;
  if (pctEl) pctEl.textContent = `${clamped}%`;
  if (stageEl) stageEl.textContent = stage;
}
// The world renders UNDER the curtain first (bootRevealing lets frame() draw), so the first frames' shader compiles and
// texture uploads happen behind the splash; the curtain lifts only after several real frames have been presented.
let bootRevealing = false;
function dismissBootSplash(): void {
  if (bootDismissed || bootRevealing) return;
  bootRevealing = true;
  setBootProgress(99, 'FINALIZING MENU & LIGHTING');
  const startFrame = frameNo;
  const lift = (): void => {
    bootDismissed = true;
    setBootProgress(100, 'WELCOME TO IRONPORT');
    hud.style.visibility = 'visible';
    const splash = document.getElementById('bootSplash');
    if (!splash) return;
    splash.classList.add('boot-done');
    setTimeout(() => splash.remove(), 760);
  };
  const t0 = performance.now();
  const wait = (): void => {
    // 6 drawn frames (the first ones hitch on shader compiles), or 4 s if the tab is throttled; then fade in one go
    if (frameNo - startFrame >= 6 || performance.now() - t0 > 4000) lift();
    else requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}
// No timer may lift the curtain over a half-built map: a slow machine that is still loading keeps the splash up however long
// it takes. Only a real stall (no progress at all for 75 s: offline, a dead GPU) shows the game, so the page never hangs forever.
const bootWatch = setInterval(() => {
  if (bootDismissed || bootRevealing) { clearInterval(bootWatch); return; }
  if (performance.now() - bootProgressAt > 75000) { clearInterval(bootWatch); dismissBootSplash(); }
}, 5000);

// ---------- boot helpers: lossless compressed heightmap + non-blocking yield ----------
const yieldToBrowser = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/**
 * Decodes public/games/apex/region/height2.u16.dsgz (7.03 MB vs 21.11 MB raw) using the browser's
 * native DecompressionStream('gzip') + lossless 2D-average zigzag inverse, falling back cleanly
 * to height2.u16 if unavailable.
 */
async function fetchHeight2U16(w: number, h: number): Promise<Uint16Array | null> {
  const N = w * h;
  if (typeof DecompressionStream === 'function') {
    try {
      const res = await (takeBootPrefetch(BASE + 'height2.u16.dsgz') ?? fetch(BASE + 'height2.u16.dsgz'));
      const ct = res.headers.get('content-type') ?? '';
      if (res.ok && res.body && !ct.includes('text/html')) {
        const decStream = res.body.pipeThrough(new DecompressionStream('gzip'));
        const decBuf = await new Response(decStream).arrayBuffer();
        if (decBuf.byteLength === N * 2) {
          const bytes = new Uint8Array(decBuf);
          const out = new Uint16Array(N);
          for (let y = 0; y < h; y++) {
            const row = y * w;
            for (let x = 0; x < w; x++) {
              const i = row + x;
              const zz = (bytes[i] << 8) | bytes[N + i];
              const s = (zz >>> 1) ^ -(zz & 1);
              const left = x > 0 ? out[i - 1] : 0;
              const top = y > 0 ? out[i - w] : 0;
              const pred = x > 0 && y > 0 ? ((left + top) >> 1) : (x > 0 ? left : top);
              out[i] = (pred + s) & 0xffff;
            }
          }
          return out;
        }
      }
    } catch { /* fall back to raw height2.u16 */ }
  }
  const raw = await fetch(BASE + 'height2.u16').then((x) => (x.ok ? x.arrayBuffer() : null)).catch(() => null);
  if (!raw || raw.byteLength !== N * 2) return null;
  return new Uint16Array(raw);
}


const withBootTimeout = <T>(p: Promise<T>, ms: number, label: string): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    p.then(
      (v) => { clearTimeout(id); resolve(v); },
      (e) => { clearTimeout(id); reject(e); },
    );
  });

// ---------- boot ----------
async function boot(): Promise<void> {
  apexBootHook?.mark?.('boot');
  setBootProgress(7, 'PREPARING IRONPORT REGION');
  // Strip one-shot cache-bust query param once the fresh bundle has booted cleanly
  try {
    const cleanUrl = new URL(location.href);
    if (cleanUrl.searchParams.has('_r')) {
      cleanUrl.searchParams.delete('_r');
      history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    }
  } catch { /* ignore */ }
  // 0. Check local APK-bundled / on-demand installed Apex game package before any asset fetch!
  try {
    activeGamePackage = await withBootTimeout(findPackage('apex-elohim', 2000), 2500, 'findPackage');
    if (activeGamePackage) {
      const resolver = makeResolver(activeGamePackage);
      installResolver(resolver, THREE.DefaultLoadingManager);
      console.info(`[apex-packages] active ${activeGamePackage.index.tier} v${activeGamePackage.index.version} (build ${activeGamePackage.index.build}, ${activeGamePackage.index.paths.length} files)`);
    }
  } catch { /* fall back seamlessly to web/APK-intercepted delivery */ }
  void PlajahAndroidRuntimeBridge.setLoadingState(true, false);

  // Kick off the entire region data + compressed heightmap + district GLB library fetch in ONE parallel wave
  // right now so network transfers overlap with WebGPU adapter initialization and tier detection!
  const wantHiRes = !location.search.includes('hires=0');
  const userMapUrl = import.meta.env.DEV ? `${BASE}user_map.json?t=${Date.now()}` : `${BASE}user_map.json`;
  const preRegionMetaP = (takeBootPrefetch(BASE + 'region.json') ?? fetch(BASE + 'region.json'))
    .then((r) => {
      if (!r.ok) throw new Error(`region.json HTTP ${r.status}`);
      return r.json() as Promise<RegionMeta>;
    })
    .catch(() => fetch(BASE + 'region.json', { cache: 'no-store' }).then((r) => {
      if (!r.ok) throw new Error(`region.json retry HTTP ${r.status}`);
      return r.json() as Promise<RegionMeta>;
    }));
  const preHeight2MetaP = wantHiRes
    ? regionJson<{ w: number; h: number; mpp: number; min: number; max: number; ox?: number; oz?: number }>(BASE + 'height2.json')
    : Promise.resolve(null);
  const preHeight2GridP = preHeight2MetaP.then((h2) => (h2 ? fetchHeight2U16(h2.w, h2.h) : null));
  const preCountryNetP = (takeBootPrefetch(BASE + 'country_roads.json') ?? fetch(BASE + 'country_roads.json')).then((x) => (x.ok ? x.json() : null)).catch(() => null) as Promise<RoadNetwork | null>;
  const preUtilDataP = fetch(BASE + 'utilities.json').then((x) => (x.ok ? x.json() : null)).catch(() => null) as Promise<UtilitiesData | null>;
  const preFarbankP = regionJson<{ roads: RoadNetwork['roads'] }>(BASE + 'farbank_streets.json');
  const preUserStreetsP = regionJson<{ roads: RoadNetwork['roads'] }>(BASE + 'user_streets.json');
  const preUserMapP = regionJson<UserMap>(userMapUrl);
  const preIndP = regionJson<{ name: string; kind: string; xz: number[][]; grade?: GradeFeature[] }>(BASE + 'industrial_circuit.json');
  const preHarbP = regionJson<{ name: string; kind: string; xz: number[][]; sectors?: Record<string, number[]> }>(BASE + 'harbor_circuit.json');
  const preCvcP = regionJson<{ name: string; kind: string; xz: number[][] }>(BASE + 'civic_circuit.json');
  const preVenuesP = regionJson<VenueData>(BASE + 'venues.json');
  const preCityStreetsP = regionJson<{ c: string; n?: string; p: number[][] }[]>(BASE + 'city_streets.json');
  const preScenicP = regionJson<{ roads: ScenicRoad[] }>(BASE + 'scenic_roads.json');
  const preLuminaRoadsP = regionJson<{ roads: ScenicRoad[] }>(BASE + 'lumina_roads.json');
  const preTrailsP = regionJson<WildData>(BASE + 'trails.json');
  const preAirfieldP = regionJson<AirfieldSpec>(BASE + 'airfield.json');
  const prePortDataP = regionJson<PortData>(BASE + 'port_district.json');
  const preDrivewaysP = regionJson<{ roads: RoadNetwork['roads'] }>(BASE + 'driveways.json');
  const preParkingP = regionJson<number[][]>(BASE + 'parking_lots.json');
  const preUtilStreetsP = regionJson<{ roads: RoadNetwork['roads'] }>(BASE + 'utility_streets.json');
  const prePortStreetsP = regionJson<{ roads: RoadNetwork['roads'] }>(BASE + 'port_streets.json');
  const preShoreHwP = regionJson<Shoreline>(BASE + 'shoreline_highway.json');
  const preTrenchP = regionJson<{ lines: { xz: number[][]; half: number; depth: number[]; es?: number[][] }[] }>(BASE + 'trench.json');
  const preFestivalP = regionJson<FestivalData>(BASE + 'festival.json');
  const preCityJsonP = cityJson();
  // Mobile browsers defer modelled district GLBs until after terrain & menu finish so peak boot RAM stays far below Edge/Chrome tab-kill thresholds
  const preModelledPiecesP = IS_PHONE ? Promise.resolve({}) : preloadModelledPieces();

  if (USE_WEBGPU) {
    setBootProgress(8, 'INITIALIZING WEBGPU & SNAPDRAGON PIPELINE');
    try {
      // 15 s: on a busy machine (other GPU tabs, a build running) getting the adapter can take well over 7 s, and a timeout drops the game to WebGL
      await withBootTimeout((renderer as unknown as THREE_GPU.WebGPURenderer).init(), 15000, 'WebGPURenderer.init');
      webgpuReady = true;
      apexBackend = (renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend ? 'webgpu' : 'webgl2-fallback';
      // Instanced meshes with few instances get their matrices from a per-mesh uniform buffer whose id three writes into the shader text, so every
      // InstancedMesh compiled its own program and pipeline (the city's instanced parts alone: hundreds per streamed cell, again for the probe and
      // shadow passes), which froze the page for seconds at a time and kept the heap growing. With no uniform-buffer room the matrices come in as
      // instanced vertex attributes, which name themselves by build order: one shader per material and vertex layout. ?instubo=1 puts three's default back.
      if (apexBackend === 'webgpu' && !location.search.includes('instubo=1')) {
        const caps = (renderer as unknown as { backend?: { capabilities?: { getUniformBufferLimit?: () => number } } }).backend?.capabilities;
        if (caps?.getUniformBufferLimit) caps.getUniformBufferLimit = () => 0;
      }
      // three r184's NodeMaterialObserver remembers which texture each material slot held and reads `.isTexture` on the slot again each frame: setting a
      // slot back to null (the live car probe's release when the tier drops off high, any map that is cleared) threw mid-render. A cleared slot is a change.
      if (apexBackend === 'webgpu') {
        const obs = (THREE_GPU as unknown as { NodeMaterialObserver?: { prototype: { equals: (...a: unknown[]) => boolean; __apexSafe?: boolean } } }).NodeMaterialObserver?.prototype;
        if (obs && !obs.__apexSafe) {
          const equals = obs.equals;
          obs.equals = function (this: unknown, ...a: unknown[]): boolean { try { return equals.apply(this, a); } catch { return false; } };
          obs.__apexSafe = true;
        }
      }
      if (apexBackend !== 'webgpu') console.warn('[apex-webgpu] no WebGPU device in this browser: running on WebGL2 (fallback)');
      // Probe real WebGPU GPUDevice.adapterInfo + Snapdragon/Adreno SoC + WebNN/Hexagon NPU + thermal headroom
      const gpuDetect = await withBootTimeout(detectWebGpuTierAsync(renderer, TV_MODE), 3500, 'detectWebGpuTierAsync').catch((err) => {
        console.warn('[apex-webgpu] hardware probe timed out; using fast silicon profile:', err);
        return { tier: rawMobileProfile.perfTier, gpu: rawMobileProfile.label, mobileProfile: rawMobileProfile, npu: apexNpu };
      });
      rawMobileProfile = gpuDetect.mobileProfile;
      activeMobilePerfMode = getMobilePerfMode();
      mobileProfile = applyMobilePerfMode(rawMobileProfile, activeMobilePerfMode);
      apexNpu = gpuDetect.npu;
      thermalGovernor = new ThermalFrameGovernor(mobileProfile, apexNpu);
      thermalGovernor.onMemoryPressure((sev) => {
        THREE.Cache.clear();
        const evicted = sky?.evictUnusedSkies?.() ?? 0;
        if (sev === 'critical' && perfTier !== 'low') {
          applyPerfTier('low');
          applyRenderScale();
        }
        console.warn(`[apex-mem] pressure=${sev} cleared THREE.Cache & evicted ${evicted} sky panoramas`);
      });
      installMobileViewportStandard({ governor: thermalGovernor, gameId: 'apex-elohim', lockLandscapeInApp: false });

      raceBudget = racingBudget(mobileProfile.siliconClass, gpuDetect.gpu, paceMode);
      const resolvedTier = TIER_PINNED ? gpuDetect.tier : mobileProfile.perfTier;
      // three's WebGL2 fallback costs far more CPU per draw than WebGPU: an unpinned tier does not start on high there
      applyPerfTier(!TIER_PINNED && apexBackend !== 'webgpu' && resolvedTier === 'high' ? 'mid' : resolvedTier);
      fastHigh = perfTier === 'high' && raceBudget.lean && !mobileProfile.isMobile;
      if (fastHigh && !explicitScale) renderScale = raceBudget.startScale;
      if (perfTier !== 'high' && !explicitScale) {
        renderScale = mobileProfile.gpu.internalScaleStart;
      }
      // Keep crisp 1536x1536 shadows on desktop Intel Arc iGPUs, 1024x1024 on flagship mobile (768x768 on low mobile)
      const baseShadowSz = mobileProfile.gpu.shadowMapSize || (perfTier === 'low' ? 768 : 1024);
      const wantShadowSz = fastHigh ? 1536 : !mobileProfile.isMobile && perfTier === 'mid' ? Math.max(1536, baseShadowSz) : baseShadowSz;
      if ((fastHigh || perfTier !== 'high') && sun.shadow.mapSize.x !== wantShadowSz) {
        sun.shadow.mapSize.set(wantShadowSz, wantShadowSz);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      // Attach unified Plajah Sun Shadow Controller BEFORE warmShaders() so WebGPU high tier compiles once with
      // NaN-safe 2-cascade CSM (~3.5 cm/texel dappled forest road shadows!) and iGPU/mobile use forward-biased tight shadows.
      const wantWebGpuCsm =
        !csm &&
        !location.search.includes('csm=0') &&
        ((perfTier === 'high' && !fastHigh) || location.search.includes('csm=2'));
      sunShadows = new PlaykitSunShadowController(
        sun as unknown as THREE_GPU.DirectionalLight,
        camera as unknown as THREE_GPU.PerspectiveCamera,
        {
          tier: perfTier,
          useWebGpu: true,
          enableWebGpuCsm: wantWebGpuCsm,
          csmMaxFar: perfTier === 'high' ? 260 : 185,
          tightHalfExtent: { high: 96, mid: 78, low: 54 },
          forwardBias: 0.42,
          singleMapSize: perfTier === 'high' && !fastHigh ? 2048 : wantShadowSz,
        },
      );
      // Throttle directional shadow map redraws via spatialCuller (every shadowStride frames) — set BOTH renderer.shadowMap AND sun.shadow.autoUpdate
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      sun.shadow.autoUpdate = false;
      sunShadows.requestUpdate(true);
      initKTX2(renderer, { workerLimit: mobileProfile.cpu.ktxWorkers });
      pmrem = new THREE_GPU.PMREMGenerator(renderer as unknown as THREE_GPU.WebGPURenderer) as unknown as THREE.PMREMGenerator;
      scene.userData.look = {
        aoRadius: 1.15,
        aoScale: 0.92,
        aoMix: 0.62,      // GTAO multiplies the whole lit frame (sun included): at 0.85 forest floors and canopy interiors went near-black
        bloomStrength: perfTier === 'high' ? 0.30 : 0.24,
        bloomRadius: 0.44,
        bloomThreshold: 1.18,
        contrast: 1.03,
        toe: 0.015,
        warm: perfTier === 'high' && HERO.grade ? 0 : 0.04,     // hero grade: no warm curve (clean whites)
      };
      // Rebuild Apex post stage with confirmed mobile TBDR flag; mobile web browsers run direct WebGPU rendering by default
      // (zero offscreen full-res HDR/LUT/depth render targets) to eliminate mobile Edge/Chrome tab memory kills!
      const useTbdrPost = !IS_PHONE && mobileProfile.gpu.tbdrPostMode === 'single-pass-lut' && !location.search.includes('post=0');
      // edgeAa: FXAA at internal size on the lean desktop path (iGPU low tier drew with no AA at all); ?lowaa=0 is the old single tap
      apexPostStage = createApexPostStage({ mobileTbdr: mobileProfile.isTbdr || useTbdrPost, edgeAa: !IS_PHONE && !mobileProfile.isMobile && !location.search.includes('lowaa=0') });
      const forcePost = location.search.includes('post=1') || location.search.includes('ssr=1');
      const useSsr = !location.search.includes('nossr') && !mobileProfile.isMobile && ((perfTier === 'high' && !fastHigh) || location.search.includes('ssr=1'));
      // stable edges: desktop discrete GPUs on the mid tier get the post pipeline too, for its TRAA (without it the mid tier drew with no AA at all:
      // shimmering windows, crawling fences and lane lines). ?midaa=0 is the old direct draw.
      const midTraa = perfTier === 'mid' && !IS_PHONE && !mobileProfile.isMobile && !IS_INTEL_IGPU && !TV_MODE && HERO.aa && !location.search.includes('midaa=0');
      const wantPostPipeline = !location.search.includes('post=0') && (forcePost || (!IS_PHONE && (perfTier === 'high' || useTbdrPost || midTraa)));
      if (perfTier === 'high' && HERO.tone !== 'aces') {
        renderer.toneMapping = HERO.tone === 'agx' ? THREE.AgXToneMapping : THREE.NeutralToneMapping;
        heroToneExp = HERO.tone === 'agx' ? 1.15 : 0.92;
      }
      webgpuPost = wantPostPipeline
        ? createPlaykitPostPipeline(
            renderer as unknown as THREE_GPU.WebGPURenderer,
            scene,
            camera,
            {
              ao: perfTier === 'high' && !mobileProfile.isMobile && (!fastHigh || location.search.includes('heroao=1')),
              // Browser-first 60 FPS: half-res sun-aware GTAO on web browsers (4x cheaper fragment cost, visually
              // near-identical with bilateral blur); full-res on Plajah Desktop or explicit ?heroao=1.
              aoResolution: perfTier === 'high' && HERO.ao && (IN_DESKTOP_APP || location.search.includes('heroao=1')) ? 1 : 0.5,
              aoSunAware: perfTier === 'high' && HERO.ao,
              contactShadow: perfTier === 'high' && !fastHigh && !mobileProfile.isMobile && HERO.ao ? { dir: sunDir, length: 0.9, strength: 0.55 } : undefined,
              aerial: perfTier === 'high' && HERO.fog,
              ssr: useSsr,
              ssrScale: 0.45,
              // hero aa: TRAA on the high tier (stable edges on cables, rails and foliage); ?heroaa=0 is the old FXAA
              traa: ((perfTier === 'high' && !fastHigh) || midTraa) && !mobileProfile.isMobile && HERO.aa,
              fxaa: perfTier === 'high' && !mobileProfile.isMobile && (fastHigh || !HERO.aa),
              fsr1: false,
              internalScale: renderScale,
              bloom: perfTier === 'high' && !mobileProfile.isMobile ? (fastHigh ? 'lean' : 'full') : false,
              lut: true,
              // hero grade: neutral on the high tier (no LUT tint); ?herograde=0 is the era-clash-cinema LUT at 0.22
              lutPreset: perfTier === 'high' && HERO.grade ? 'neutral' : 'era-clash-cinema',
              lutStrength: perfTier === 'high' && HERO.grade ? 0 : 0.22,
              stylize: apexPostStage.stylize,
              finish: apexPostStage.finish,             // CAS sharpen + grain after TRAA, on the resolved image (not on the jitter)
              stylizeInternalRtt: fastHigh || perfTier !== 'high',   // 12-17 perf: iGPU/lean tiers bake the stylize input at the scene pass's size (was a full output-size RTT)
            },
          )
        : null;
      // Budgeted pixelRatio protects 3x-4x mobile OLEDs & 4K desktop browsers from excess fill-rate while holding crisp 60 FPS!
      const highCapPr = fastHigh ? Math.min(1, Math.sqrt(2100000 / Math.max(1, innerWidth * innerHeight))) : IN_DESKTOP_APP ? 1.25 : 1.15;
      const budgetedPr = mobileProfile.isMobile
        ? computeBudgetedPixelRatio(innerWidth, innerHeight, devicePixelRatio, mobileProfile.gpu.maxRenderPixels, mobileProfile.gpu.maxPixelRatio)
        : Math.min(devicePixelRatio, perfTier === 'high' ? highCapPr : 1.0);
      renderer.setPixelRatio(budgetedPr);
      webgpuPost?.setInternalScale(renderScale);
      const isNativeGpu = Boolean((renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend);
      const badgeEl = document.getElementById('rendererBadge');
      if (badgeEl) {
        badgeEl.textContent = isNativeGpu
          ? (useSsr ? 'WebGPU · SSR' : webgpuPost ? (mobileProfile.isAdreno ? 'WebGPU · Adreno' : 'WebGPU · FX') : 'WebGPU')
          : 'WebGPU-Compat';
      }
      const silBadge = document.getElementById('siliconBadge');
      if (silBadge) {
        silBadge.textContent = `${mobileProfile.label} · ${mobileProfile.thermal.targetFps} FPS · NPU:${apexNpu.capabilities.backend}`;
      }
      if (mobileProfile.isAndroidApp) {
        const updBtn = document.getElementById('checkUpdateBtn') as HTMLButtonElement | null;
        if (updBtn) {
          updBtn.style.display = 'inline-block';
          updBtn.onclick = async () => {
            updBtn.textContent = 'CHECKING…';
            const info = await PlajahAndroidRuntimeBridge.getInstalledBundle('apex-elohim');
            const chk = await PlajahAndroidRuntimeBridge.checkForUpdate('apex-elohim', 'https://plajah.com/games/apex/packages/android-arm64/manifest.json');
            if (chk?.updateAvailable) {
              updBtn.textContent = `UPDATE ${(chk.downloadBytes / 1048576).toFixed(1)} MB`;
              updBtn.onclick = async () => {
                updBtn.textContent = 'UPDATING…';
                const res = await PlajahAndroidRuntimeBridge.installUpdate({
                  gameId: 'apex-elohim',
                  manifestUrl: 'https://plajah.com/games/apex/packages/android-arm64/manifest.json',
                  chunkBaseUrl: 'https://plajah.com/games/apex/packages/android-arm64/chunks/',
                });
                updBtn.textContent = res.ok ? `UPDATED v${res.version ?? ''}` : 'UPDATE FAILED';
                if (res.ok) setTimeout(() => location.reload(), 900);
              };
            } else {
              updBtn.textContent = info ? `UP TO DATE (${info.activeSource.toUpperCase()})` : 'UP TO DATE';
            }
          };
        }
      }
      console.log('[apex-webgpu] initialized:', {
        tier: perfTier,
        silicon: mobileProfile.siliconClass,
        gpu: gpuDetect.gpu,
        nativeWebGPU: isNativeGpu,
        f16: mobileProfile.gpu.hasShaderF16,
        astc: mobileProfile.gpu.hasAstc,
        npu: apexNpu.capabilities.backend,
        ktxWorkers: mobileProfile.cpu.ktxWorkers,
        passes: webgpuPost?.activePasses ?? ['direct'],
      });
    } catch (err) {
      console.error('[apex-webgpu] init failed, falling back to WebGL2 reload:', err);
      // only a real failure is remembered: a slow start (timeout) uses WebGL for this visit alone, or one busy moment kept the game on the
      // WebGL fallback for good (slower, and some views drew black there)
      const slowStart = /timed out/i.test(String((err as Error)?.message ?? err));
      if (!slowStart) { try { localStorage.setItem('apex.renderer', 'webgl'); } catch { /* ignore */ } }
      const u = new URL(location.href);
      u.searchParams.set('renderer', 'webgl');
      location.replace(u.href);
      return;
    }
  } else {
    setBootProgress(9, 'INITIALIZING WEBGL2 PIPELINE');
    initKTX2(renderer, { workerLimit: mobileProfile.cpu.ktxWorkers });
    const silBadge = document.getElementById('siliconBadge');
    if (silBadge) silBadge.textContent = `${mobileProfile.label} · WebGL2`;
  }
  setBootProgress(12, 'LOADING IRONPORT ELEVATION & CIRCUITS');
  const [m, h2Meta, h2U16, preCountryNet, fbFarbank, fbUserStreets, preUserMap, ind, hb, cvc, vd, preCityRuns, preScenic, td, af] = await Promise.all([
    preRegionMetaP, preHeight2MetaP, preHeight2GridP, preCountryNetP, preFarbankP, preUserStreetsP,
    preUserMapP, preIndP, preHarbP, preCvcP, preVenuesP, preCityStreetsP, preScenicP, preTrailsP, preAirfieldP,
  ]);
  meta = m;
  countryNet = preCountryNet;
  {
    // roads traced from the satellite that run through or beside the cliff raceway (long straight pieces that join nothing, with a bridge or two where they cross a creek) are not part of the
    // modelled map: the raceway is a closed circuit with its own road and bridges, and nothing else should cut across it
    const cc = meta.circuits.great_lakes_cliff_raceway;
    if (cc && countryNet) {
      const tr = cc.xz as number[][];
      const near = (r: { xz: number[][] }): boolean => {
        for (let i = 0; i < r.xz.length - 1; i++) {
          const a = r.xz[i], b = r.xz[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 50));
          for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n; for (let j = 0; j < tr.length; j += 3) if (Math.hypot(tr[j][0] - x, tr[j][1] - z) < 700) return true; }
        }
        return false;
      };
      const before = countryNet.roads.length;
      countryNet.roads = countryNet.roads.filter((r) => !near(r));
      console.log('country roads near the cliff raceway removed:', before - countryNet.roads.length);
    }
  }
  for (const [f, fb] of [['farbank_streets.json', fbFarbank], ['user_streets.json', fbUserStreets]] as const) {
    if (!fb) continue;
    const rows = fb.roads.map((r) => (f === 'user_streets.json' ? { ...r, town: true } : r));
    if (countryNet) countryNet.roads.push(...rows); else countryNet = { roads: rows };
  }
  { if (!countryNet) countryNet = { roads: [] }; countryNet.roads.push({ kind: 'paved', xz: meta.coastal_highway.xz, half: 6.4 }, { kind: 'paved', xz: meta.freeway.xz, half: 10 }); }
  userMap = preUserMap;
  if (userMap) {
    const roads = userMap.features.filter((f) => f.type === 'road' && f.kind !== 'creek' && f.pts.length >= 2).map((f) => ({ kind: (f.kind === 'dirt' ? 'dirt' : 'paved') as 'paved' | 'dirt', xz: f.pts, half: ROAD_STYLE[f.kind as RoadKind].half }));
    if (roads.length) { if (!countryNet) countryNet = { roads: [] }; countryNet.roads.push(...roads); }
  }
  {
    // the new Ironworks (North Harbor Circuit II, tools/plan_ironworks_v2.py): tighter corners than the old route, so a 16 m rounding radius
    if (ind && ind.xz.length > 6) { const sm = smoothClosedPath(ind.xz, undefined, ind.grade ? 16 : 26, 6); meta.circuits[IND] = { name: ind.name, kind: 'road_course', xz: sm.xz } as typeof meta.circuits[string]; industrialGrade = ind.grade ?? []; if ((ind as { sectors?: Record<string, number[]> }).sectors) industrialRaw = { xz: ind.xz, sectors: (ind as unknown as { sectors: Record<string, number[]> }).sectors }; }
    // the Harbor District Street Circuit on the north coast (tools/plan_harbor_circuit.py)
    if (hb && hb.xz.length > 6) { const sm = smoothClosedPath(hb.xz, undefined, 16, 6); meta.circuits[HARB] = { name: hb.name, kind: 'road_course', xz: sm.xz } as typeof meta.circuits[string]; if (hb.sectors) harborRaw = { xz: hb.xz, sectors: hb.sectors }; }
    // the Civic Riverfront Street Circuit along the east bank (tools/plan_civic_circuit.py)
    if (cvc && cvc.xz.length > 6) { const sm = smoothClosedPath(cvc.xz, undefined, 18, 6); meta.circuits[CIV] = { name: cvc.name, kind: 'road_course', xz: sm.xz } as typeof meta.circuits[string]; }
    pitSites = null; // The district routes have now joined the base region.
    courseTests = null;                                                   // ensure onCourse() includes IND, HARB, and CIV even if queried earlier
  }
  {
    // the motorsport venues (tools/plan_venues.py): their circuits' lines join meta.circuits now (their heights come after the grading), and each venue
    // gets a drive in from the nearest road of the network before the network is graded
    if (vd) {
      venues = new Venues(vd);
      for (const [id, c] of Object.entries(venues.circuitStubs())) meta.circuits[id] = c as typeof meta.circuits[string];
      courseTests = null;
      if (!countryNet) countryNet = { roads: [] };
      // the drive in may join a country road, a city street (the arena) or a scenic road (the mountain course)
      const acc = venues.accessRoads([...countryNet.roads as { xz: number[][]; kind?: string }[], ...(preCityRuns ?? []).filter((r) => r.c !== 'freeway' && r.c !== 'ramp').map((r) => ({ xz: r.p })), ...(preScenic?.roads ?? [])]);
      countryNet.roads.push(...acc.map((r) => ({ kind: r.kind, xz: r.xz, half: r.half })));
      console.log('venues', Object.keys(venues.circuitStubs()).join(', '), 'access roads', acc.length);
    }
    if (td) { wild = new Wild(td); console.log('wild', td.trails.length, 'trails', td.marshes.length, 'marshes'); }
    if (af) { air = new Air(af); if (!countryNet) countryNet = { roads: [] }; countryNet.roads.push({ kind: 'paved', xz: air.accessRoad(), half: 4, airfieldAccess: true } as typeof countryNet.roads[number]); console.log('airfield', af.name); }
  }
  {
    // the airfields' airside: Halcyon International (the map editor's runway, sim/airport.ts) and Meadowbrook (air/airfield.ts)
    airfieldKeeps = []; airfieldSites = [];
    try {
      // a runway drawn in the map editor wins; otherwise Halcyon is built from sim/halcyon.ts (its landside roads join the country network)
      const drawn = layoutAirport(featuresToSim(userMap as unknown as UserMapData | null).airport, 4);
      airportRunway = drawn ? [drawn.a, drawn.b] : null;
      const L = drawn ?? layoutHalcyon(4);
      if (L) {
        airfieldKeeps.push(airportKeepOut(L));
        if (L.halcyon) {
          kiptOn = true;
          for (const s of kiptSites()) airfieldSites.push({ cx: (s.x0 + s.x1) / 2, cz: (s.z0 + s.z1) / 2, ax: 1, az: 0, hw: (s.x1 - s.x0) / 2, hd: (s.z1 - s.z0) / 2 });
          if (!countryNet) countryNet = { roads: [] };
          for (const r of kiptRoads()) countryNet.roads.push({ kind: 'paved', xz: r.xz.map((q) => [q[0], q[1]]), half: r.half, airfieldAccess: true } as typeof countryNet.roads[number]);
        } else if (L.terminal.length >= 3) {
          const uv = L.terminal.map((p) => [(p[0] - L.a[0]) * L.ux + (p[1] - L.a[1]) * L.uz, (p[0] - L.a[0]) * L.vx + (p[1] - L.a[1]) * L.vz]);
          const u0 = Math.min(...uv.map((q) => q[0])), u1 = Math.max(...uv.map((q) => q[0])), v0 = Math.min(...uv.map((q) => q[1])), v1 = Math.max(...uv.map((q) => q[1]));
          const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
          airfieldSites.push({ cx: L.a[0] + L.ux * cu + L.vx * cv, cz: L.a[1] + L.uz * cu + L.vz * cv, ax: L.ux, az: L.uz, hw: (u1 - u0) / 2 + 10, hd: (v1 - v0) / 2 + 10 });
        }
      }
    } catch (e) { console.warn('airport keep-out failed', e); }
    if (air) {
      const D = designAirfield(air.spec, air.spec.level), s = air.spec, c = D.L(55, 0), hl = s.runway.length / 2;
      // onAirfield's rectangle (95 m either side of the strip's centre, 80 m past each end): its first axis is across the runway
      airfieldKeeps.push(keepOut([{ cx: c.x, cz: c.z, ax: Math.cos(s.heading), az: -Math.sin(s.heading), hw: 95, hd: hl + 80 }]));
    }
  }
  const [pData, dw, pLots, uData, us2, ps, shHw, trenchPrefetched, festPrefetched, luminaPrefetched] = await Promise.all([
    prePortDataP, preDrivewaysP, preParkingP, preUtilDataP, preUtilStreetsP, prePortStreetsP,
    preShoreHwP, preTrenchP, preFestivalP, preLuminaRoadsP,
  ]);
  portData = pData;
  if (dw) { if (!countryNet) countryNet = { roads: [] }; countryNet.roads.push(...dw.roads); }
  parkingData = pLots;
  // no parking lot on a race course (its surface stood up to 2.3 m over the new Ironworks): dense-sample the full rectangle so wide lots never straddle a course
  if (parkingData) parkingData = (parkingData as number[][]).filter((l) => {
    if (airfieldBlocked(l[0], l[1], Math.hypot(l[2], l[3]) / 2, 0)) return false;
    const c = Math.cos(l[4] ?? 0), sn = Math.sin(l[4] ?? 0);
    const nx = Math.max(2, Math.ceil(l[2] / 5)), nz = Math.max(2, Math.ceil(l[3] / 5));
    for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
      const lx = (ix / nx - 0.5) * l[2], lz = (iz / nz - 0.5) * l[3];
      if (onCourse(l[0] + lx * c + lz * sn, l[1] - lx * sn + lz * c, 1.5)) return false;
    }
    return true;
  });
  utilData = uData;
  // the airport's substation was planned on the terminal's footprint: it moves out, landside, past the terminal road
  // (and the pylon that ended its line there goes with it): each is pushed straight out of the airside and the terminal's site
  const pushOffAirfield = (o: { x: number; z: number }, r: number): void => {
    const f = (x: number, z: number): number => Math.min(...airfieldKeeps.map((K) => K.sd(x, z)), ...airfieldSites.map((b) => sdBox(b, x, z)));
    for (let k = 0; k < 60 && airfieldBlocked(o.x, o.z, r, 0); k++) {
      const gx = f(o.x + 1, o.z) - f(o.x - 1, o.z), gz = f(o.x, o.z + 1) - f(o.x, o.z - 1), l = Math.hypot(gx, gz) || 1;
      o.x += gx / l * 6; o.z += gz / l * 6;
    }
  };
  for (const sub of utilData?.substations ?? []) pushOffAirfield(sub, 45);
  if (utilData && airfieldKeeps.length) {
    // near an airfield the power lines go underground, as they do at real airports: a pylon inside the fence or tall enough to break an approach
    // surface is not built (nor its spans), so each line ends at its last clear tower; a pylon left with no wires goes too. Before this, the towers
    // were nudged sideways onto the terminal frontage and the lines still crossed the midfield and ran along 09L's approach.
    const U = utilData, gone = U.pylons.map((p) => airfieldBlocked(p.x, p.z, 6, p.h));
    let spans = U.spans.filter(([a, b]) => !gone[a] && !gone[b]);
    U.pylons.forEach((_, i) => { if (!gone[i] && !spans.some(([a, b]) => a === i || b === i) && U.spans.some(([a, b]) => a === i || b === i)) gone[i] = true; });
    spans = spans.filter(([a, b]) => !gone[a] && !gone[b]);
    const idx: number[] = []; let n = 0; U.pylons.forEach((_, i) => { idx[i] = gone[i] ? -1 : n++; }); const kept = U.pylons.filter((_, i) => !gone[i]);
    if (kept.length < U.pylons.length) console.log('pylons underground near the airfields', U.pylons.length - kept.length);
    U.pylons = kept; U.spans = spans.map(([a, b]) => [idx[a], idx[b]]);
    if (kiptOn) { const s = U.substations.find((q) => q.name === 'airport'); if (s) { s.x = KIPT_SUBSTATION[0]; s.z = KIPT_SUBSTATION[1]; } }
  }
  for (const py of utilData?.pylons ?? []) pushOffAirfield(py, 6);
  if (us2) { if (!countryNet) countryNet = { roads: [] }; countryNet.roads.push(...us2.roads); }
  if (ps) { if (!countryNet) countryNet = { roads: [] }; countryNet.roads.push(...ps.roads); }
  shoreHw = shHw;
  if (h2Meta && h2U16 && h2U16.length === h2Meta.w * h2Meta.h) {
    const k = (h2Meta.max - h2Meta.min) / 65535;
    if (IS_PHONE) {
      // Mobile browser OOM protection: 2x downsample height2 (2752x3836 @ 6m -> 1376x1918 @ 12m, identical world bounds!)
      // Cuts heights, scenicFlat, grading CPU time, and terrain LOD vertex/index GPU buffers by 4x (~280 MB RAM+VRAM saved!).
      const w0 = h2Meta.w, w2 = Math.floor(w0 / 2), h2 = Math.floor(h2Meta.h / 2);
      const f = new Float32Array(w2 * h2);
      for (let z = 0; z < h2; z++) {
        const r0 = (z * 2) * w0, r1 = r0 + w0, dst = z * w2;
        for (let x = 0; x < w2; x++) {
          const c = x * 2;
          const avg = (h2U16[r0 + c] + h2U16[r0 + c + 1] + h2U16[r1 + c] + h2U16[r1 + c + 1]) * 0.25;
          f[dst + x] = h2Meta.min + avg * k;
        }
      }
      heights = f; meta.width = w2; meta.height = h2; meta.mpp = h2Meta.mpp * 2; hiRes = true;
    } else {
      const f = new Float32Array(h2U16.length);
      for (let i = 0; i < h2U16.length; i++) f[i] = h2Meta.min + h2U16[i] * k;
      heights = f; meta.width = h2Meta.w; meta.height = h2Meta.h; meta.mpp = h2Meta.mpp; hiRes = true;
    }
    GRID.ox = h2Meta.ox ?? 0; GRID.oz = h2Meta.oz ?? 0;                                  // the grid's centre in the world (the map grew north: oz < 0)
  } else {
    // Only fetch legacy height.f32 (4.03 MB) when ?hires=0 or height2 failed to load!
    const buf = await fetch(BASE + 'height.f32').then((r) => r.arrayBuffer());
    heights = new Float32Array(buf);
  }
  setBootProgress(20, 'SHAPING SHORELINES & ROAD NETWORK');
  await yieldToBrowser();
  if (shoreHw) carveShoreline(heights, meta.width, meta.height, meta.mpp, shoreHw);
  carveRiverReaches(heights, meta.width, meta.height, meta.mpp);                // the satellite's baked bridge strips come out of the river
  if (countryNet) {                                                                 // the freeway crosses the river on the Halcyon Gateway, not on a low deck of its own beside it
    let trenchDeep: ((x: number, z: number) => boolean) | null = null;
    const fw = countryNet.roads.findIndex((r) => r.xz === meta.freeway.xz);
    if (fw >= 0) { const r = countryNet.roads[fw]; let pcs = routeOverBridges(r.xz, (x, z) => hAt(x, z));
      {
        // where the freeway runs down into the depressed downtown system (trench.json, its regional ramp included) the trench bed is the road: the draped ribbon stops
        // where the trench gets deeper than 0.3 m
        const tj = trenchPrefetched;
        const deep = corridor((tj?.lines ?? []).map((l) => ({ xz: l.xz.filter((_, i) => l.depth[i] > 0.3), r: l.half + 3 })).filter((l) => l.xz.length > 1));
        pcs = cutAtDeep(pcs, deep);
        trenchDeep = deep;
      }
      if (pcs.length > 1) for (let q = 0; q < pcs.length; q++) {                     // grade the joining curves like the approaches (5 %, cut and embankment)
        if (q > 0) gradeFromFoot(heights, meta.width, meta.height, meta.mpp, pcs[q], r.half ?? 10);
        if (q < pcs.length - 1) gradeFromFoot(heights, meta.width, meta.height, meta.mpp, [...pcs[q]].reverse(), r.half ?? 10);
      } countryNet.roads.splice(fw, 1, ...pcs.map((xz) => ({ ...r, xz })));
      // the spans between the pieces are on structures drawn on their own (the Gateway, the trench): the network runs on through them
      freewayLinks = structureSpans(r.xz, pcs, trenchDeep ?? undefined);
      // and the freeway's downtown end tied into the downtown carriageways and ramps it meets there
      const cityJ = preCityRuns;
      if (freewayLinks.length && cityJ) freewayLinks.push(...downtownJoins(r.xz[0], cityJ)); }
  }
  if (portData) carvePlatform(heights, meta.width, meta.height, meta.mpp, portData);
  if (utilData) carvePlatform(heights, meta.width, meta.height, meta.mpp, { platform: utilData.platform } as PortData);
  // the rural small towns: streets, driveways, county roads and gravel lanes, planned around the roads, rails and water already in the world (ruralTownPlan.ts)
  { if (!countryNet) countryNet = { roads: [] }; countryNet.roads.push(...buildRuralRoadNetwork(worldLinesFrom(countryNet.roads, userMap), (x, z) => hAt(x, z) < 2.5)); }
  if (countryNet && airfieldKeeps.length) {
    // the generated country roads ran straight across the runways: they go round the perimeter fence now (drives and trails stop at it); the airfield's own access road is left alone
    const out: typeof countryNet.roads = []; let moved = 0, cut = 0;
    for (const r of countryNet.roads) {
      if ((r as { airfieldAccess?: boolean }).airfieldAccess) { out.push(r); continue; }
      let pcs = [r.xz];
      for (const K of airfieldKeeps) pcs = pcs.flatMap((xz) => routeAround(xz, K, { off: (r.half ?? 3.6) + 16, cutOnly: (r.kind as string) === 'drive' || !!(r as { trail?: boolean }).trail || r.kind === 'dirt', maxDetour: K.runways && K.runways.length > 1 ? 1500 : undefined }));   // round a big airport only if it's short; else it stops at the fence
      if (pcs.length === 1 && pcs[0] === r.xz) { out.push(r); continue; }
      if (pcs.length) moved++; else cut++;
      for (const xz of pcs) out.push({ ...r, xz, prof: undefined });                // a new course: graded afresh
    }
    countryNet.roads.splice(0, countryNet.roads.length, ...out);
    console.log('airfield perimeter', moved, 'roads taken round,', cut, 'dropped');
  }
  if (countryNet) {
    // the planning commission's pass (civil/networkRepair.ts): the freeway is a boulevard where it runs at grade through the city, country roads cross it on
    // overpasses (a highway by a diamond interchange), every island is joined to the network or left out, and road ends that serve nothing are taken back
    const cityR = preCityRuns, festR = festPrefetched, scenR = preScenic;
    const cj = await preCityJsonP;
    netDest = destinationsFrom({
      parking: parkingData ?? [], buildings: cj?.items ?? [], lots: lastRuralNetwork().plans.flatMap((p) => p.lots),
      trailheads: (wild?.list() ?? []).map((t) => t.start), docks: portData?.piers ?? [],
      sites: [...((festR as FestivalData | null)?.sites ?? []).map((q) => ({ x: q.x, z: q.z, r: 200 })), ...(venues?.landmarks() ?? []).map((q) => ({ x: q.x, z: q.z, r: 400 })),
        ...(air ? [{ x: air.spec.x, z: air.spec.z, r: 900 }] : []), ...airfieldSites.map((q) => ({ x: q.cx, z: q.cz, r: 900 }))],
      stations: (userMap?.features ?? []).filter((f) => f.type === 'station').map((f) => f.pts[0]),
    });
    const fa = (festR as FestivalData | null)?.access ?? [];
    countryNet.roads.push(...fa.map((r) => ({ kind: 'dirt' as const, xz: r.xz, half: r.half, ends: ['site', 'site'] }) as never)); festivalAccessIn = fa.length > 0;
    const hx = meta.width * meta.mpp / 2 - 60, hz = meta.height * meta.mpp / 2 - 60;
    const clean = (r: RepairRoad): RepairRoad[] => { if (r.kind === 'drive' || r.xz === meta.coastal_highway.xz) return [r]; const p = sanitizeRoadPolyline(r.xz, (x, z) => hAt(x, z)); return p.length >= 2 ? [{ ...r, xz: p }] : []; };
    const fixed = [
      ...((scenR as { roads?: { xz: number[][] }[] } | null)?.roads ?? []).map((r) => ({ kind: 'paved', xz: r.xz, half: 4, fixed: true }) as RepairRoad),
      ...freewayLinks.map((xz) => ({ kind: 'paved', xz, half: 10, fixed: true, structure: true }) as RepairRoad),
    ];
    // the streets over the depressed freeway: carried over it where it is deep enough, or ended at its wall (civil/trenchCut.ts)
    const trenchJ = trenchPrefetched;
    const tc = trimCityAtTrench((cityR as { c: string; p: number[][] }[] | null) ?? [], trenchJ?.lines ?? []);
    console.log('streets at the trench', JSON.stringify(tc.stats));
    const rep = repairNetwork([...(countryNet.roads as RepairRoad[]).flatMap(clean), ...fixed], { city: tc.city, water: (x, z) => hAt(x, z) < 2.5, destinations: netDest, bounds: { x0: GRID.ox - hx, x1: GRID.ox + hx, z0: GRID.oz - hz, z1: GRID.oz + hz } });
    countryNet.roads = rep.roads.filter((r) => !r.fixed) as typeof countryNet.roads;
    repairedCity = rep.city;
    cityEdits = rep.removedCity;
    finishStreetMask?.();
    streetRuns = rep.city.map(r=>({...r,n:r.n??''}));
    console.log('network repair', JSON.stringify(rep.stats));
    (window as unknown as { apexNetRepair: unknown }).apexNetRepair = { stats: rep.stats, links: freewayLinks.length };
  }
  await yieldToBrowser();
  // Carve rural small-town graded pads BEFORE planSim() so rail elevations (P.y) & grade crossings match town streets flush!
  carvePads(heights, meta.width, meta.height, meta.mpp, buildRuralTownPads());
  if (countryNet) console.log('country road alignment', alignCountryRoads(countryNet.roads, meta.coastal_highway.xz));   // curves at the bends before anything is planned along them
  {
    // the simulation layer: plan the rails and the airfield on the ground as it is, then grade the ground for them
    const cityRuns = preCityRuns;
    const tall = await preCityJsonP.then((d) => (d?.items ?? []).filter((i) => i.h >= 30).map((i) => [i.x, i.z] as [number, number])).catch(() => [] as [number, number][]);   // downtown, for the junction control
    // the scenic roads are designed (their own profile): the railway is planned to bridge them, so it is laid out with them known
    scenicJson = preScenic;
    const fixedRoads = (scenicJson?.roads ?? []).map((r, i): RoadInput => ({ id: 'scenic' + i, cls: r.speed >= 80 ? 'highway' : 'collector', pts: r.xz.map((q) => [q[0], q[1]] as [number, number]), half: r.half }));
    simPlan = planSim(userMap as unknown as UserMapData | null, { country: countryNet ? [countryNet] : [], city: repairedCity ?? cityRuns ?? [], shoreline: shoreHw }, (x, z) => hAt(x, z), tall, fixedRoads);
    carveSim(simPlan, heights, meta.width, meta.height, meta.mpp);
  }
  setBootProgress(30, 'GRADING IRONPORT STREETS & HIGHWAYS');
  await yieldToBrowser();
  carveCreek(heights, meta.width, meta.height, meta.mpp);
  // Civil-engineering berm apron softening BEFORE building pads & road grading:
  // turns the razor-steep 55% side cliff of Ironport Grand Circuit's 42 m downtown hill into a smooth <=9.5% urban hillside
  // so downtown towers, building pads, Woodward Ave, Campus Martius, Randolph St & Jefferson Ave sit cleanly without impossible grades!
  const preTrench = trenchPrefetched;
  trenchFootLines = (preTrench?.lines ?? []).map((l) => ({ xz: l.xz, half: l.half }));
  // the cut keeps its own ground out to 8 m past a wall, and past an embankment's top (plan_trench.py "es")
  const trenchReach = (l: { half: number; es?: number[][] }): number => (l.es ? Math.max(...l.es.flat()) - 1.2 : l.half) + 8;
  const preTrenchLock = corridor((preTrench?.lines ?? []).map((l) => ({ xz: l.xz, r: trenchReach(l) })));
  const gcRaw = meta.circuits.ironport_grand_circuit as { xz?: number[][] } | undefined;
  const apronStats = gcRaw?.xz ? softenTrackBermApron(heights, meta.width, meta.height, meta.mpp, gcRaw.xz, preTrenchLock) : { cellsRaised: 0, maxRaise: 0 };
  console.log('downtown berm apron', apronStats);
  {
    // the city's streets graded to their caps (a street 10.5 %, an avenue 8 %): cut at the brow, filled at the foot, faded into the blocks; the circuits
    // and the trench keep their own ground (src/civil/cityRegrade.ts)
    const runs = repairedCity ?? preCityRuns ?? [];
    const circ = corridor(Object.values(meta.circuits as Record<string, { xz?: number[][] }>).filter((c) => c?.xz && c.xz.length > 1).map((c) => ({ xz: c.xz!, r: 22 })));
    console.log('city street regrade', regradeCityStreets(heights, meta.width, meta.height, meta.mpp, runs, { ox: GRID.ox, oz: GRID.oz, keep: (x, z) => preTrenchLock(x, z) || circ(x, z) }));
  }
  // Civil-engineering road network sanitizer: removes folded <54 deg acute hairpin spikes & underwater cliff-plunge stubs before grading and 3D meshing
  const sanStats: SanitizeStats = { roadsIn: 0, roadsOut: 0, acuteSpikesRemoved: 0, waterStubsClipped: 0, underwaterDropped: 0 };
  if (countryNet?.roads) {
    const cleanedRoads: typeof countryNet.roads = [];
    for (const r of countryNet.roads) {
      sanStats.roadsIn++;
      // the freeway and its boulevard run down onto the Gateway's abutment at the river: clipping that 'water stub' cut the country off the city
      if (r.kind === 'drive' || (r.half ?? 0) >= 9 || r.xz === meta.coastal_highway.xz) { cleanedRoads.push(r); sanStats.roadsOut++; continue; }
      const p = sanitizeRoadPolyline(r.xz, (x, z) => hAt(x, z), sanStats);
      if (p.length >= 2) { cleanedRoads.push({ ...r, xz: p }); sanStats.roadsOut++; }
    }
    countryNet.roads = cleanedRoads;
  }
  {
    // flat graded pads under every large building and parking lot (pads.ts); houses sit on their small lots as the ground lies
    const cj = await preCityJsonP;
    const pads: Pad[] = [];
    for (const it of cj?.items ?? []) if (Math.max(it.w, it.d) >= 24) pads.push({ x: it.bx ?? it.x, z: it.bz ?? it.z, w: it.w, d: it.d, rot: it.rotY });   // w, d are the world footprint (as groundMin reads them)
    for (const l of (parkingData ?? []) as number[][]) pads.push({ x: l[0], z: l[1], w: l[2], d: l[3], rot: l[4] });
    festivalData = festPrefetched;
    // every Chora Fest stage has a gravel access track from the nearest road (tools/plan_festival.py); they join the country-road network
    if (festivalData?.access?.length && !festivalAccessIn) { if (!countryNet) countryNet = { roads: [] }; countryNet.roads.push(...festivalData.access.map((r) => ({ kind: 'dirt' as const, xz: r.xz, half: r.half }))); }
    for (const st of festivalData?.sites ?? []) { const k = st.kind === 'main' ? 1.6 : 1; pads.push({ x: st.x, z: st.z, w: 70 * k, d: 70 * k, rot: 0 }); }   // a graded pad under every festival stage and its crowd area
    if (venues) pads.push(...venues.pads());                                           // the derby bowls' sites
    if (air) pads.push(air.pad());                                                      // the airfield, graded flat
    console.log('graded pads', carvePads(heights, meta.width, meta.height, meta.mpp, pads));
  }
  scenicData = scenicJson?.roads ?? [];
  // Lumina's streets (tools/plan_lumina_roads.py): designed and graded the same way as the scenic roads
  luminaRoads = luminaPrefetched?.roads ?? [];
  scenicData = scenicData.concat(luminaRoads);
  roadHash = null; roadFoot = null;                                                    // rebuilt with the scenic roads in it (tree and grass clearance)
  {
    // two designed roads ending on the same spot at a sharp angle (the Superior Coast Highway and Glacier Pass at the circuit's north turn: 118 degrees at
    // a point, two road ends in a V, nothing to drive round) are joined by a switchback of a real radius before anything is graded (civil/roadJoin.ts)
    const joins = DEV_Q?.get('roadjoin') === '0' ? [] : joinRoadEnds(scenicData as JoinRoad[], { gap: 8, minTurn: 60, radius: 16 });
    if (joins.length) console.log('scenic road joins', JSON.stringify(joins.map((j) => ({ a: scenicData[j.a].name, b: scenicData[j.b].name, turn: j.turnDeg, r: j.radius, at: [j.x, j.z] }))));
  }
  const scenicFlat = carveScenicRoads(heights, meta.width, meta.height, meta.mpp, scenicData);     // the scenic roads are graded to their own banked design
  {
    // the hidden roads: surveyed on the land as graded so far, their ends on the road they join; graded like the scenic roads (their bench is locked too)
    const joins = [...scenicData.map((r) => r.xz), ...(countryNet?.roads ?? []).filter((r) => r.kind !== 'drive').map((r) => r.xz)];
    const snap = (x: number, z: number): [number, number] | null => { let b: number[] | null = null, bd = 300; for (const xz of joins) for (const q of xz) { const d = Math.hypot(q[0] - x, q[1] - z); if (d < bd) { bd = d; b = q; } } return b ? [b[0], b[1]] : null; };
    try {
      hiddenData = planHiddenRoads((x, z) => hAt(x, z), snap);
      const hf = carveHiddenRoads(heights, meta.width, meta.height, meta.mpp, hiddenData);
      for (let i = 0; i < hf.length; i++) if (hf[i]) scenicFlat[i] = 1;
      // each secret tunnel's cutting under its rock lid: nothing grows there (vegOk / grassOk / growable ask inTunnelCut)
      for (const r of hiddenData) for (const t of r.tunnels) {
        const rings: { x: number; y: number; z: number; nx: number; nz: number }[] = [];
        for (let i = t.from; i <= t.to; i++) { const a = r.xz[Math.max(0, i - 1)], b = r.xz[Math.min(r.xz.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; rings.push({ x: r.xz[i][0], y: r.y[i], z: r.xz[i][1], nx: -(b[1] - a[1]) / l, nz: (b[0] - a[0]) / l }); }
        if (rings.length > 1) registerTunnelFootprint({ id: `${r.id}:${t.from}`, rings, footHalf: 36, wallHalf: r.half + 2.2, wallH: 4.6, rise: 2.6 });
      }
      console.log('hidden roads', hiddenData.map((r) => `${r.name} ${Math.round(r.length)} m${r.tunnels.length ? ' tunnel ' + r.tunnels.map((t) => (t.to - t.from) * 4).join('+') + ' m' : ''}`).join(' | '));
    } catch (e) { console.warn('hidden roads skipped', e); hiddenData = []; }
  }
  {
    // the car physics' world edges follow the height grid (it grew 10.2 km north; the old fixed bounds snapped every car north of z -5550 back onto the lake)
    const hx = meta.width * meta.mpp / 2 - 60, hz = meta.height * meta.mpp / 2 - 60;
    setWorldBounds(GRID.ox - hx, GRID.ox + hx, GRID.oz - hz, GRID.oz + hz);
  }
  {
    // the Superior Range Circuit: the highway north, Glacier Pass back south, the line on the highway ~120 m north of the junction (superiorLap.ts)
    const hw = scenicData.find((r) => r.name === 'Superior Coast Highway'), gp = scenicData.find((r) => r.name === 'Glacier Pass');
    if (hw && gp) {
      const { xz, y } = superiorRangeLap(hw, gp);
      meta.circuits.superior_range_circuit = { name: 'Superior Range Circuit', kind: 'road', xz, y };
    }
  }
  {
    // the Escarpment Circuit, on roads of its own (none shared with the Superior Range Circuit): from the grid on Finger Lake Loop's east shore north over the
    // lake-head bridge and down the west shore to the junction, the Escarpment Road up the Stair (six legs, five hairpins on the talus apron), the Escarpment
    // Crest Road east along the skyline, over the notch viaduct, down the eastern gap and across the foothills back to the east shore.
    const fl = scenicData.find((r) => r.name === 'Finger Lake Loop'), er = scenicData.find((r) => r.name === 'Escarpment Road'), cr = scenicData.find((r) => r.name === 'Escarpment Crest Road');
    if (fl && er && cr) {
      const { xz, y } = escarpmentLap(fl, er, cr);                                // the grid 80 m up the shore from the T; the junctions rounded (superiorLap.ts)
      meta.circuits.escarpment_circuit = { name: 'Escarpment Circuit', kind: 'road', xz, y };
    }
  }
  {
    // the road grade pass (roadGrade.ts): every highway and street gets a designed vertical profile (5 % freeways, 6 % highways and arterials, 8 % streets) and the
    // ground is cut or built up to it; the sunken freeway, the bridge approaches, the shoreline highway and the cliff raceway keep their own grading
    const td = preTrench;
    const cc = meta.circuits.great_lakes_cliff_raceway as { xz?: number[][] } | undefined;
    const locked = corridor([
      ...(td?.lines ?? []).map((l) => ({ xz: l.xz, r: trenchReach(l) })),
      ...bridgeCorridors((x, z) => hAt(x, z)),
      ...(shoreHw ? [{ xz: shoreHw.xz, r: 30 }] : []),
      ...(cc?.xz ? [{ xz: cc.xz, r: 30 }] : []),
      ...scenicCorridors(scenicData),
      ...(simPlan?.net ? railCorridors(simPlan.net) : []),                              // the railway's bed and cuttings: no road's earthworks fill them (crossings 13 and 31 buried the line)
    ]);
    const roads: GradeRoad[] = [];
    // the Ironport Grand Circuit first, as one continuous road (graded with the highways, ahead of the streets it runs along): graded street by street it got a step
    // at every joint where one street's profile met the next one's already-fixed bed (up to 1 m in 2 m); the cross streets now join the circuit's bed instead
    // the Ironworks Industrial Circuit the same way (its line is already smoothed when loaded; 7.2 m half width)
    const gc = meta.circuits.ironport_grand_circuit as { xz?: number[][]; y?: number[] } | undefined;
    if (gc?.xz && gc.xz.length > 3) { const sm = smoothClosedPath(gc.xz, gc.y, 12, 6).xz; roads.push({ xz: [...sm, sm[0]], half: 6, cls: 'highway' }); }
    const gi = meta.circuits[IND] as { xz?: number[][] } | undefined;
    if (gi?.xz && gi.xz.length > 3) roads.push({ xz: [...gi.xz, gi.xz[0]], half: 7.5, cls: 'highway' });
    const gh = meta.circuits[HARB] as { xz?: number[][] } | undefined;
    if (gh?.xz && gh.xz.length > 3) roads.push({ xz: [...gh.xz, gh.xz[0]], half: 7.5, cls: 'highway' });
    const gcv = meta.circuits[CIV] as { xz?: number[][] } | undefined;
    if (gcv?.xz && gcv.xz.length > 3) roads.push({ xz: [...gcv.xz, gcv.xz[0]], half: 7.5, cls: 'highway' });
    // the Pinewood Rally Stage as a gravel lane (12 % at most): graded after the paved roads, it eases into their beds where it crosses them instead of dropping
    // into the cutting (a 0.76 m dip at 33 % where it crossed the paved road at -1117, -3571) and takes the steepest pitches off the hillsides it runs over
    const gr = meta.circuits.pinewood_rally_stage as { xz?: number[][] } | undefined;
    if (gr?.xz && gr.xz.length > 3) roads.push({ xz: gr.xz, half: 4, cls: 'lane' });
    const circuitRoadCount = roads.length;                                            // the courses above; every road after this is one that may cross them
    const W8 = { street: 8.5, arterial: 14, freeway: 12.5, ramp: 5.5 } as Record<string, number>;
    const runs = preCityRuns;
    for (const r of runs ?? []) {
      const sp = sanitizeRoadPolyline(r.p, (x, z) => hAt(x, z), sanStats);
      if (sp.length >= 2) roads.push({ xz: sp, half: (W8[r.c] ?? 8.5) / 2, cls: r.c === 'freeway' ? 'freeway' : r.c === 'street' ? 'street' : 'highway' });
    }
    for (const r of countryNet?.roads ?? []) {
      const rr = r as { kind: string; xz: number[][]; half?: number; trail?: boolean; driveway?: boolean; town?: boolean };
      const rp = r as RepairRoad;
      const cls: GradeClass = rr.kind === 'drive' ? 'drive' : rr.kind === 'dirt' || rr.trail ? 'lane' : rp.ramp || rp.boulevard ? 'highway' : rr.half === 10 ? 'freeway' : rr.xz === meta.coastal_highway.xz ? 'highway' : rr.town ? 'street' : 'rural';
      // the country roads, lanes, town streets, and the freeway and coastal highway where they cross the country, are designed roads: vertical curves, a crowned and banked pavement on its own bed, daylighted slopes;
      // the road mesh lays the pavement on the designed profile (countryScenes) instead of on the 12 m terrain mesh
      const design = cls !== 'drive';                                                  // the freeway and coastal highway through the country too (their own K)
      roads.push({ xz: rr.xz, half: rr.half ?? 3.6, cls, design, over: rp.over, onProfile: design ? (pts, flags) => { (r as { prof?: Float32Array; profFlags?: Uint8Array }).prof = pts; (r as { profFlags?: Uint8Array }).profFlags = flags; } : undefined });
    }
    // level crossings: the road meets the rails flush (it used to run on at its own grade, so the ballast bed stood up to 0.9 m proud across the road)
    const xings = simPlan?.net ? levelCrossingPatches(simPlan.net, (x, z) => hAt(x, z)) : [];
    crossingPatches = xings;
    // and where they cross on different levels: road bridges over the railway (the cutting under them left open), streets over cut-and-cover boxes, roads dipping under rail bridges
    const overs = simPlan?.net ? overpassPatches(simPlan.net) : [];
    console.log('rail grade separations', overs.length, simPlan?.net ? JSON.stringify(simPlan.net.crossings.reduce((a, c) => ({ ...a, [c.kind]: (a[c.kind] ?? 0) + 1 }), {} as Record<string, number>)) : '');
    // the new Ironworks' design heights (its elevation: the bridge over the Port Branch, the dive under it) are worked out BEFORE the roads are graded, and
    // every road that crosses the course meets it there flush: a fixed patch of the course's own surface at each crossing, which the crossing road's
    // profile is held to (the way a road meets the rails at a level crossing). Worked out after, a highway crossing the course stood up to 0.7 m proud of
    // it with its guardrail across the track (the player stopped dead; the AI, which follows the line, drove through), and the course ran into the
    // underpass ramp with the highway left at the old ground level
    const indFix: GradeFix[] = [];
    indCrossings = [];
    if (gi?.xz && industrialGrade.length) {
      const pts = gi.xz.map((q) => ({ x: q[0], z: q[1] }));
      industrialYs = industrialProfile(pts, industrialGrade, (x, z) => hAt(x, z));
      const ys = industrialYs, n = pts.length;
      for (const r of roads.slice(circuitRoadCount)) {
        if (r.cls === 'drive') continue;                                  // residential driveways stop outside the course barriers — never punch gaps or grade onto the track
        for (let k = 0; k + 1 < r.xz.length; k++) {
          const c0 = r.xz[k], c1 = r.xz[k + 1];
          for (let i = 0; i < n; i++) {
            const a = pts[i], b = pts[(i + 1) % n];
            const den = (b.x - a.x) * (c1[1] - c0[1]) - (b.z - a.z) * (c1[0] - c0[0]); if (Math.abs(den) < 1e-9) continue;
            const t = ((c0[0] - a.x) * (c1[1] - c0[1]) - (c0[1] - a.z) * (c1[0] - c0[0])) / den, u = ((c0[0] - a.x) * (b.z - a.z) - (c0[1] - a.z) * (b.x - a.x)) / den;
            if (t < 0 || t > 1 || u < 0 || u > 1) continue;
            const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, indY = ys[i] + (ys[(i + 1) % n] - ys[i]) * t;
            // Grade-separated overpass or underpass (|indY - ground| > 3.5 m): the crossing highway stays on its own level (underneath or on an overpass bridge),
            // and the circuit's concrete barriers stay continuous across it!
            if (Math.abs(indY - hAt(x, z)) > 3.5) continue;
            const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, ax = (b.x - a.x) / L, az = (b.z - a.z) / L;
            const sl = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) || 1, sin = Math.abs(ax * (c1[1] - c0[1]) - az * (c1[0] - c0[0])) / sl;
            const y = indY + 0.42;                                        // the course's finished surface (buildIndustrialCircuit LIFT)
            // along the course: the crossing road's width as it lies across it (a shallow crossing covers more of it), and a car length either side
            const along = Math.min(60, (r.half + 1.5) / Math.max(0.25, sin) + 7.8 * Math.sqrt(Math.max(0, 1 - sin * sin)) / Math.max(0.25, sin) + 6);
            indFix.push({ x, z, ax, az, along, across: 7.8, y, slope: (ys[(i + 1) % n] - ys[i]) / L });
            // the barriers stand 6.9 m off the course's centre: on a skewed crossing the road meets them that much further along (6.9 cot of the angle)
            const cot = Math.sqrt(Math.max(0, 1 - sin * sin)) / Math.max(0.25, sin);
            indCrossings.push({ x, z, ax, az, along: Math.min(60, (r.half + 1.0) / Math.max(0.25, sin) + 7.2 * cot + 1.5) });
          }
        }
      }
    }
    const st = gradeRoads(heights, meta.width, meta.height, meta.mpp, roads, locked, scenicFlat, [...xings, ...overs, ...indFix]);
    console.log('ironworks road crossings graded flush', indFix.length);   // no later road reshapes the ground under a scenic road
    console.log('level crossings graded flush', xings.length, 'of', simPlan?.net?.crossings.filter((c) => c.level).length ?? 0);
    apexBridge.setCivilStats(apronStats, sanStats, st);
    console.log('civil road sanitizer', sanStats);
    // the new Ironworks leaves the ground twice: over the Port Branch on a bridge, under it in a cutting. Its design heights come from the graded ground, then
    // the cutting is dug (the rail keeps the height it was planned at and crosses on its own bridge)
    if (gi?.xz && industrialGrade.length && industrialYs) {
      const pts = gi.xz.map((q) => ({ x: q[0], z: q[1] }));
      console.log('ironworks cutting cells', carveIndustrialCutting(heights, meta.width, meta.height, meta.mpp, GRID.ox, GRID.oz, pts, industrialYs, (x, z) => hAt(x, z)));
    }
    // the harbour circuit's piers and wharf stand out over the water: its road never goes below 3.6 m (a deck on piers there) and no grade passes 10 %
    if (gh?.xz) harborYs = industrialProfile(gh.xz.map((q) => ({ x: q[0], z: q[1] })), [], (x, z) => hAt(x, z));
    if (gcv?.xz) civicYs = industrialProfile(gcv.xz.map((q) => ({ x: q[0], z: q[1] })), [], (x, z) => hAt(x, z));
    // each new circuit sits on a formation: the land cut and filled flat across the course to its design height, eased back into the hillside
    for (const [nm, c, ys] of [['ironworks', gi, industrialYs], ['harbor', gh, harborYs], ['civic', gcv, civicYs]] as const) {
      if (c?.xz && ys) console.log(nm + ' formation', JSON.stringify(carveCourseFormation(heights, meta.width, meta.height, meta.mpp, GRID.ox, GRID.oz, c.xz.map((q) => ({ x: q[0], z: q[1] })), ys)));
    }
    console.log('road grade pass', st);
    // the network as built (graded profiles and all): the minimap draws it and the planning commission's audit checks it (civil/networkAudit.ts)
    finalRoads = finalNetwork({ country: (countryNet?.roads ?? []) as RepairRoad[], city: repairedCity ?? runs ?? [], scenic: scenicData, hidden: hiddenData, coastalXZ: meta.coastal_highway.xz, structures: freewayLinks });
    resetRoadFoot();                                                                    // nothing grows on the network as built
    {
      const hx = meta.width * meta.mpp / 2 - 60, hz = meta.height * meta.mpp / 2 - 60, bounds = { x0: GRID.ox - hx, x1: GRID.ox + hx, z0: GRID.oz - hz, z1: GRID.oz + hz };
      const audit = (): Record<string, unknown> => { const r = auditNetwork(finalRoads ?? [], { destinations: netDest, bounds, heightAt: (x, z) => hAt(x, z) }); return { ...auditSummary(r), examples: r.examples }; };
      (window as unknown as { apexNetAudit: unknown }).apexNetAudit = audit;   // review hook: orphans, purposeless ends, skew and crowded junctions, grades, at-grade freeway crossings
      (window as unknown as { apexNetRoads: unknown }).apexNetRoads = () => finalRoads;
      (window as unknown as { apexEdgeAudit: unknown }).apexEdgeAudit = (o: { spacing?: number; examples?: number; cls?: string[] } = {}) => edgeAudit(o);
      (window as unknown as { apexVerges: unknown }).apexVerges = () => vergeStats;
      (window as unknown as { apexEdgeRoads: unknown }).apexEdgeRoads = () => edgeRoads();
      (window as unknown as { apexRailAudit: unknown }).apexRailAudit = (n?: number) => railAudit(n);
      Object.assign(window, { apexCurveAudit: (n?: number) => ({ ...curveSignStats, ...curveAudit(n ?? 12) }), apexSharpCurves: () => sharpCurves, apexFootprintAudit: (n?: number) => footprintAudit(n ?? 12), apexStations: () => simLayer?.rail?.buildings ?? [] });   // review hooks: sharp curves signed and barriered, nothing growing or built on a road   // review hook: rails inside another road, rail ends with no terminal   // review hook: road edges a car can't climb back onto
      (window as unknown as { apexGroundAt: unknown }).apexGroundAt = (x: number, z: number, hint?: number) => { const g = groundYHint; groundYHint = hint ?? null; const y = groundH(x, z); groundYHint = g; return { y, terrain: meshH(x, z), surface: surfaceAtXZ(x, z) }; };
      if (import.meta.env.DEV) { const a = audit(); console.log('network audit', JSON.stringify({ ...a, examples: undefined })); }
    }
    (window as unknown as { roadGrade: unknown }).roadGrade = st;
  }
  {
    const cc = meta.circuits.great_lakes_cliff_raceway;
    if (cc) { cliffDesign = designCliffTrack(cc as { xz: number[][]; y?: number[]; tunnel?: { from: number; to: number } }); carveCliffRaceway(heights, meta.width, meta.height, meta.mpp, cliffDesign); cliffIx = indexTrack(cliffDesign); (window as unknown as { cliffDesign: unknown }).cliffDesign = cliffDesign; }
    if (cliffDesign && cliffDesign.tunnelFrom >= 0) {
      // the raceway tunnel's cutting (48 m each side, under the rock cover): no tree, plant or grass under the mountain
      const tp = cliffDesign.pts, n = tp.length, rings: { x: number; y: number; z: number; nx: number; nz: number }[] = [];
      for (let i = cliffDesign.tunnelFrom; i <= cliffDesign.tunnelTo; i++) { const a = tp[(i - 1 + n) % n], b = tp[(i + 1) % n], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; rings.push({ x: tp[i].x, y: tp[i].y * exag, z: tp[i].z, nx: -(b.z - a.z) / l, nz: (b.x - a.x) / l }); }
      registerTunnelFootprint({ id: 'cliff', rings, footHalf: TUNNEL_CUT + 4, wallHalf: TRACK_HALF + 1.9, wallH: 3.0, rise: 3.4 });
    }
  }
  // the venues are designed on the graded ground and grade their own sites last (the speedway's infield and banking, the motocross formations)
  if (venues) console.log('venues carve', JSON.stringify(venues.carve({ heights, W: meta.width, H: meta.height, mpp: meta.mpp, ox: GRID.ox, oz: GRID.oz })));
  if (wild) console.log('marsh carve', JSON.stringify(wild.carve({ heights, W: meta.width, H: meta.height, mpp: meta.mpp, ox: GRID.ox, oz: GRID.oz })));
  if (air) air.carve({ heights, W: meta.width, H: meta.height, mpp: meta.mpp, ox: GRID.ox, oz: GRID.oz }, hAt(air.spec.x, air.spec.z));
  setBootProgress(52, 'SCULPTING TERRAIN, WATER & ATMOSPHERE');
  await yieldToBrowser();
  buildTerrain();
  if (IS_PHONE) THREE.Cache.clear();
  apexLighting.populateRegion(meta, hAt);
  buildOverlays();
  setBootProgress(64, 'ASSEMBLING HARBOR, TRACKS & LANDMARKS');
  await yieldToBrowser();
  // the Plajah 3D builds of the district sheets (src/library/modelled.ts): prefetched since boot start on desktop
  console.log('library models', JSON.stringify(await preModelledPiecesP));
  buildFurniture();
  if (IS_PHONE) THREE.Cache.clear();
  preset('overview');
  lastInput = performance.now();
  cineFade.style.opacity = '0';
  tweenOn = true;
  const savedTod = (() => { try { return localStorage.getItem('apex.tod'); } catch { return null; } })();
  const initTod = savedTod && (savedTod === 'realtime' || savedTod === 'dynamic' || TOD[savedTod]) ? savedTod : 'golden';
  setTimeOfDay(initTod);
  const todElInit = document.getElementById('tod') as HTMLSelectElement | null;
  if (todElInit) todElInit.value = initTod;
  msg.textContent = ''; msg.style.cssText = 'position:fixed;left:50%;top:auto;bottom:max(96px,calc(env(safe-area-inset-bottom) + 76px));transform:translateX(-50%);max-width:min(860px,calc(100vw - 720px));min-width:280px;padding:7px 16px;border-radius:12px;background:rgba(8,17,27,.72);border:1px solid rgba(112,220,230,.22);backdrop-filter:blur(8px);font:700 11px Outfit,system-ui,sans-serif;letter-spacing:.08em;color:#e8f2f6;text-align:center;z-index:13;pointer-events:none;display:none';   // from here on: the status line for walking, the mini games and flying
  setBootProgress(78, 'POPULATING DOWNTOWN SKYLINE & MENU');
  // Configure the heading-up minimap with live regional terrain/water imagery & named landmarks
  {
    const lm: MapLandmark[] = [];
    for (const p of meta.places) {
      const kind: MapLandmark['kind'] = /port|harbor|ironworks|refinery|plant/i.test(p.name) ? 'industrial' : /lake|river|bay|shore|beach/i.test(p.name) ? 'water' : /park|forest|pine|ridge|bluff|cliff/i.test(p.name) ? 'nature' : 'city';
      lm.push({ name: p.name, x: p.xz[0], z: p.xz[1], kind });
    }
    for (const [name, x, z] of NORTH_PLACES) {
      const kind: MapLandmark['kind'] = /lake|coast|shore|fjord/i.test(name) ? 'water' : 'nature';
      lm.push({ name, x, z, kind });
    }
    for (const st of festivalData?.sites ?? []) lm.push({ name: st.name, x: st.x, z: st.z, kind: 'festival' });
    for (const v of venues?.landmarks() ?? []) lm.push({ name: v.name, x: v.x, z: v.z, kind: 'track' });
    for (const v of wild?.landmarks() ?? []) lm.push({ name: v.name, x: v.x, z: v.z, kind: 'nature' });
    if (air) lm.push({ name: air.spec.name, x: air.spec.x, z: air.spec.z, kind: 'airport' });
    for (const sr of scenicData) {
      const m = sr.xz[sr.xz.length >> 1];
      if (m) lm.push({ name: sr.name, x: m[0], z: m[1], kind: 'track' });
    }
    if (portData?.cranes?.length) lm.push({ name: 'Container Port', x: portData.cranes[0].x, z: portData.cranes[0].z, kind: 'industrial' });
    if (portData?.tanks?.length) lm.push({ name: 'Refinery Tanks', x: portData.tanks[0].x, z: portData.tanks[0].z, kind: 'industrial' });
    for (const town of RURAL_TOWNS) lm.push({ name: town.name, x: town.x, z: town.z, kind: 'town' });
    lm.push({ name: KIPT.name, x: KIPT_AT[0], z: KIPT_AT[1], kind: 'airport' });
    // Build live procedural topographic & biome minimap canvas straight from graded heights (replaces stale satellite albedo!)
    const buildMinimapCanvas = (): HTMLCanvasElement => {
      const sz = 512;
      const cv = document.createElement('canvas');
      cv.width = sz; cv.height = sz;
      const g = cv.getContext('2d')!;
      const img = g.createImageData(sz, sz);
      const rw = meta.width * meta.mpp, rh = meta.height * meta.mpp;
      const minX = GRID.ox - rw * 0.5, minZ = GRID.oz - rh * 0.5;
      for (let py = 0; py < sz; py++) {
        const wz = minZ + (py / (sz - 1)) * rh;
        for (let px = 0; px < sz; px++) {
          const wx = minX + (px / (sz - 1)) * rw;
          const h = hAt(wx, wz);
          const idx = (py * sz + px) * 4;
          let r = 24, gr = 44, b = 36;
          if (h <= 1.55) {
            const deep = Math.min(1, Math.max(0, (1.55 - h) / 14));
            r = Math.round(13 - deep * 6);
            gr = Math.round(38 - deep * 16);
            b = Math.round(62 - deep * 18);
          } else if (h < 4.2) {
            // Coastal beach / sand dunes
            r = 56; gr = 58; b = 46;
          } else {
            const metro = Math.hypot((wx - 5350) / 2200, (wz - 920) / 1900);
            const elev = Math.min(1, Math.max(0, (h - 4) / 240));
            const contour = Math.abs(((h % 20) + 20) % 20 - 10) < 0.9 ? 1.10 : 1.0;
            if (metro < 1.0) {
              // Urban Ironport dark slate grid backdrop
              const u = 1 - metro;
              r = Math.round((26 + u * 16 + elev * 10) * contour);
              gr = Math.round((34 + u * 14 + elev * 10) * contour);
              b = Math.round((42 + u * 16 + elev * 12) * contour);
            } else {
              // Rural farmland & Michigan pinewoods (subtle farm parcel grid in farmland belt!)
              const isFarm = wx > -4400 && wx < 2400 && wz > -2200 && wz < 4200 && h < 90;
              const parcel = isFarm && (((Math.floor(wx / 260) + Math.floor(wz / 210)) & 1) === 0) ? 1.09 : 0.96;
              r = Math.round((22 + elev * 24) * parcel * contour);
              gr = Math.round((46 + elev * 20 + (isFarm ? 6 : 0)) * parcel * contour);
              b = Math.round((30 + elev * 16) * parcel * contour);
            }
          }
          img.data[idx] = Math.min(255, r);
          img.data[idx + 1] = Math.min(255, gr);
          img.data[idx + 2] = Math.min(255, b);
          img.data[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      return cv;
    };
    racingHud.configureEnvironment(buildMinimapCanvas(), { ox: GRID.ox, oz: GRID.oz, w: meta.width * meta.mpp, h: meta.height * meta.mpp }, lm);
  }
  // Spin up curved 3D blade-strand grass, roadside wildflowers, farm crops & PBR rocks right away (lightweight: ~1 MB, instant on frame 1!)
  if (!location.search.includes('veg=old') && !vegetation) {
    vegetation = new Vegetation({ rw: meta.width * meta.mpp, rh: meta.height * meta.mpp, classUrl: BASE + 'landclass.png', albedoUrl: BASE + 'albedo.jpg', ground: meshH, ok: (x, z) => grassOk(x, z) });
    scene.add(vegetation.group);
  }
  const streetsP = buildStreets().catch((e) => console.error('streets failed', e));
  const trenchP = buildTrenchLayer().catch((e) => console.error('trench failed', e));
  // Forest & Harbor are hidden on the Overview Map menu (visible=false in mapMode): stream them right away
  // without holding up the menu splash screen!
  const forestP = buildForest().catch((e) => console.error('forest failed', e));
  const harborP = loadHarbor().catch((e) => console.error('harbor failed', e));
  // Stream the 8-layer 512x512 WebP ground PBR array pack (~4.1 MB) in background cleanly after core city geometry settles
  buildCity()
    .catch((e) => {
      console.error('city failed', e);
      resolveCityCore?.();
      resolveCityCore = null;
    });
  // Distant blocks can stay queued for an entire race. Ground detail needs only the core.
  void cityCorePromise.then(() => {
    loadGroundArrays().catch((e) => console.error('ground materials failed', e));
  });
  // Reveal the interactive Map Overview menu as soon as downtown Wave-0, streets, and trench are ready —
  // forest & harbor finish seamlessly behind the map before the player enters a race!
  const slowNote = setTimeout(() => { const st = document.getElementById('bootStage'); if (st) st.textContent = 'STREAMING DOWNTOWN — ALMOST THERE'; }, IS_PHONE ? 14000 : 9500);
  void Promise.allSettled([fastHigh ? Promise.race([firstGrid, cityCorePromise]) : cityCorePromise, streetsP, trenchP]).then(() => {
    clearTimeout(slowNote);
    if (USE_WEBGPU) {
      sanitizeObjectForWebGPU(scene);
      if (perfTier !== 'high') {
        vegetation?.setQuality(mobileProfile.isMobile ? mobileProfile.memory.vegetationQuality : (perfTier === 'low' ? 0.38 : 0.50), false);
        grassField?.setQuality(mobileProfile.isMobile ? mobileProfile.memory.grassQuality : (perfTier === 'low' ? 0.55 : 0.72));
      }
    }
    setBootProgress(96, 'FINALIZING MENU & LIGHTING');
    lastInput = performance.now();
    dismissBootSplash();
    void PlajahAndroidRuntimeBridge.setLoadingState(false, !!driving);
    // Defer hero car GLB & cycle skies briefly so the initial menu reveal + first interactions stay locked 60 FPS!
    setTimeout(() => preloadHeroCar(), 700);
    if (!mobileProfile.memory.lazySkyPanoramas) {
      setTimeout(() => sky.preloadCycleSkies(), 4500);
    }
    void Promise.allSettled([forestP, harborP]).then(() => {
      buildVerges().catch((e) => console.error('road verges failed', e));
      if (USE_WEBGPU && perfTier !== 'high') {
        for (const tf of treeFields) tf.setQuality(mobileProfile.isMobile ? mobileProfile.memory.treeQuality : (perfTier === 'low' ? 0.58 : 0.76));
      }
    });
  });
  if (!IS_PHONE) {
    fetch(BASE + 'yards.json').then((x) => (x.ok ? x.json() : null)).then((y) => { if (y) { const yg = buildYards(keepYardsOffCourse(y), (x, z) => meshH(x, z)); mergeStaticScenery(yg, 500); furnitureGroup.add(yg); scheduleCullerReindex(); } }).catch(() => undefined);
  }
  mapEditor = createMapEditor({
    scene, camera, dom: renderer.domElement, terrain: () => terrain, ground: (x, z) => meshH(x, z),
    topView: () => { const t = controls.target; look(new THREE.Vector3(t.x, Math.max(2500, camera.position.distanceTo(t)), t.z + 1), t.clone()); },
  });
  mapEditor.load(userMap ?? { version: 1, features: [] });
  (window as any).refScenes = REF_SCENES;
  // a reference scene's locked look (time of day + weather it is judged in), for photo mode, the cine and the shot scripts
  (window as any).applyRefLook = (id: string): boolean => { const r = REF_SCENES.find((q) => q.id === id); if (!r?.look) return false; setTimeOfDay(r.look.tod); wx.setWeather(r.look.weather, false, true); refLookExposure = r.look.exposure ?? 0; return true; };
  (window as any).clearRefLook = (): void => { refLookExposure = 0; };
  // Kenne's hero shots as camera spots in the world (src/heroScenes.ts): a point on a circuit's built line, or a landmark seen from the river
  (window as any).heroScenes = () => HERO_SCENES.map((h) => {
    const sp = h.spot;
    if ('course' in sp) {
      const paths = { ironport_grand_circuit: cityPath, great_lakes_cliff_raceway: cliffPathPts, ironworks_industrial_circuit: industrialPath, harbor_district_circuit: harborPath, civic_riverfront_circuit: civicPath } as Record<string, { x: number; z: number }[]>;
      const P = paths[sp.course]; if (!P?.length) return { id: h.id, files: h.files, what: h.what, cam: null, at: null };
      let k = 0, bd = 1e18; P.forEach((q, i) => { const d = (q.x - sp.near[0]) ** 2 + (q.z - sp.near[1]) ** 2; if (d < bd) { bd = d; k = i; } });
      const n = P.length, a = P[((k + sp.ahead) % n + n) % n], b = P[((k + sp.ahead + sp.look) % n + n) % n];
      return { id: h.id, files: h.files, what: h.what, cam: [a.x, groundH(a.x, a.z) + sp.h, a.z], at: [b.x, groundH(b.x, b.z) + sp.h * 0.6, b.z] };
    }
    const L = civicSpots[sp.landmark]; if (!L || !civicShore.length) return { id: h.id, files: h.files, what: h.what, cam: null, at: null };
    let s0 = civicShore[0], bd = 1e18; for (const q of civicShore) { const d = (q[0] - L[0]) ** 2 + (q[1] - L[2]) ** 2; if (d < bd) { bd = d; s0 = q; } }
    const dl = Math.hypot(s0[0] - L[0], s0[1] - L[2]) || 1, ux = (s0[0] - L[0]) / dl, uz = (s0[1] - L[2]) / dl, side = sp.side ?? 0;
    const cx = L[0] + ux * sp.back - uz * side, cz = L[2] + uz * sp.back + ux * side;
    return { id: h.id, files: h.files, what: h.what, cam: [cx, Math.max(groundH(cx, cz), 1.5) + sp.h, cz], at: [L[0], L[1] + 8, L[2]] };
  });
  (window as any).coursePaths = () => ({ ironport_grand_circuit: cityPath, great_lakes_cliff_raceway: cliffPathPts, ironworks_industrial_circuit: industrialPath, harbor_district_circuit: harborPath, civic_riverfront_circuit: civicPath });   // the lines the circuits are built on (scripts/apex-probe-circuits.mjs)
  (window as any).cineJump = (i: number) => { if (!cineOn) startCine(); if (cineOn) cineCutTo(i % cineShots.length, performance.now()); };
  (window as any).apexCine = () => ({ on: cineOn, idx: cineIdx, title: cineShots[cineIdx]?.title ?? '', phase: cinePhase, t: +cineT.toFixed(2), warmed: [...cineWarmed], warming: !!cineWarmJob });   // capture scripts / console
  (window as any).vegStats = () => vegetation?.stats;
  if (import.meta.env.DEV) Object.assign(window, { apexWorldPhys: worldPhys, apexIndustrialYs: () => industrialYs, apexIndCrossings: () => indCrossings, apexRailNear: railNear });   // course audits (scripts/apex-course-blockers.mjs)
  (window as any).simDebug = () => ({ cars: simLayer?.world.cars ?? [], trafficCalls, signals: simLayer?.world.signals, surf: surfaceAtXZ, meshH, graph: simLayer?.world.graph });
  (window as any).regionViewer = { debug: () => ({ cityItems, cityPath }), wx, scene, terrain: () => terrain, furniture: () => furnitureGroup, groundH, meshH, lap: () => lap, preset, startFly, stopFly, hAt, camera, controls, meta, csm, shadows: () => sunShadows?.getDiagnostics() ?? null, renderer, warmShaders, warmWeather: (view?: THREE.Camera) => warmWeather(view), readyToRace: () => !!driving && driving.gridCompiled && driving.readyHold <= 0, preloadEngine: () => gameAudio.preloadEngine(SOV_SPEC), audio: gameAudio, sky: () => sky.debug(), look: (t?: Partial<typeof lookTune>) => Object.assign(lookTune, t ?? {}), haze: (look?: "cine" | "classic") => { if (look) hazeLook = look; return hazeLook; }, cam: (x?: number, y?: number, z?: number, tx?: number, ty?: number, tz?: number) => { dbgCam = x === undefined ? null : { pos: new THREE.Vector3(x, y!, z!), at: new THREE.Vector3(tx!, ty!, tz!) }; }, setPool: (v: number) => { poolLevel = v; }, hydro: () => hydro, startDrive, stopDrive, finishRun, keys, drive: () => driving, delivery: () => delivery, garage, competition: () => competition, aiMeshes: () => aiMeshes, carProbe: () => carProbe, perfTier: () => perfTier, liveProbe: (on?: boolean) => { if (on !== undefined) liveProbeOn = on; return liveProbeOn; }, matDedupe: (on?: boolean) => { if (on !== undefined) matDedupeOn = on; return matDedupeOn; }, freeAt: (p: number[], q: number[]) => { freeSpawn = { p, q }; startDrive('free'); }, batchStatic: (on?: boolean) => { const rs = scene.getObjectByName('rail-scenes'); const f = rs?.userData.batchSigns as ((v: boolean) => void) | undefined; if (on !== undefined) f?.(on); return { railSigns: !!f, on: scene.getObjectByName('rail-crossbucks')?.visible ?? null }; }, probeGrids: (on?: boolean) => { if (on !== undefined) probeGridOn = on; return { count: probeGrids.count, on: probeGridOn }; }, gi: () => { const u = apexLighting.uniforms; return { up: u.uPkGiUpper.value.toArray(), down: u.uPkGiLower.value.toArray(), horizon: u.uPkGiHorizon.value.toArray(), strength: u.uPkGiStrength.value }; }, freezeStatic: (on?: boolean) => { if (on !== undefined) staticFreezeOn = on; return { on: staticFreezeOn, frozen: [...staticFreezers.values()].reduce((n, f) => n + f.frozen, 0) }; } };
}

document.querySelectorAll<HTMLButtonElement>('button[data-cam]').forEach((b) => b.addEventListener('click', () => preset(b.dataset.cam!)));
document.getElementById('fly')!.addEventListener('click', () => startFly('great_lakes_cliff_raceway'));
document.getElementById('flycity')!.addEventListener('click', () => startFly('ironport_grand_circuit'));
document.getElementById('stop')!.addEventListener('click', () => { stopFly(); stopDrive(); });
document.getElementById('drivecity')!.addEventListener('click', () => startDrive('ironport_grand_circuit'));
document.getElementById('drivecliff')!.addEventListener('click', () => startDrive('great_lakes_cliff_raceway'));
document.getElementById('driverally')!.addEventListener('click', () => startDrive('pinewood_rally_stage'));
{
  const toggle = document.getElementById('tLensRain') as HTMLInputElement;
  try { lensRain.enabled = localStorage.getItem('apex.lensRain') !== 'off'; } catch { /* storage unavailable */ }
  toggle.checked = lensRain.enabled;
  toggle.addEventListener('change', () => { lensRain.enabled = toggle.checked; try { localStorage.setItem('apex.lensRain', toggle.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } });
}
(document.getElementById('tCirc') as HTMLInputElement).addEventListener('change', (e) => { circuitGroup.visible = (e.target as HTMLInputElement).checked; });
(document.getElementById('tHar') as HTMLInputElement).addEventListener('change', (e) => { harborGroup.visible = (e.target as HTMLInputElement).checked; });
const todSelEl = document.getElementById('tod') as HTMLSelectElement;
todSelEl.addEventListener('change', (e) => {
  const val = (e.target as HTMLSelectElement).value;
  setTimeOfDay(val);
  try { localStorage.setItem('apex.tod', val); } catch { /* storage blocked */ }
});
const nightSkySelEl = document.getElementById('nightSkySel') as HTMLSelectElement | null;
if (nightSkySelEl) {
  nightSkySelEl.value = nightSkyPref;
  nightSkySelEl.addEventListener('change', () => {
    const val = nightSkySelEl.value;
    if (/^sky2_night(_moon|_aurora|_cloudy|_storm)?$/.test(val)) {
      nightSkyPref = val;
      try { localStorage.setItem('apex.nightSky', val); } catch { /* storage blocked */ }
      if (todMode === 'preset') setTimeOfDay(todKey);
      else applySolarHour(todMode === 'realtime' ? localRealHour() : cycleHour, true);
    }
  });
}
const todHourEl = document.getElementById('todHour') as HTMLInputElement | null;
if (todHourEl) {
  todHourEl.addEventListener('input', () => {
    const h = parseFloat(todHourEl.value);
    if (!Number.isFinite(h)) return;
    todMode = 'preset';
    applySolarHour(h, false);
    setWorldHour(h);
    syncTodClockUi(true);
  });
}
const dofCbEl = document.getElementById('tDof') as HTMLInputElement | null;
if (dofCbEl) {
  dofCbEl.checked = dofEnabled;
  dofCbEl.addEventListener('change', () => {
    dofEnabled = dofCbEl.checked;
    try { localStorage.setItem('apex.dof', dofEnabled ? '1' : '0'); } catch { /* storage blocked */ }
  });
}
(document.getElementById('tFx') as HTMLInputElement).addEventListener('change', (e) => { fxOn = (e.target as HTMLInputElement).checked; });
{
  const syncPct = (id: string, v: number): void => { const el = document.getElementById(id); if (el) el.textContent = `${Math.round(v * 100)}%`; };
  const engEl = document.getElementById('engVol') as HTMLInputElement | null;
  const sfxEl = document.getElementById('sfxVol') as HTMLInputElement | null;
  const musEl = document.getElementById('musicVol') as HTMLInputElement | null;
  if (engEl) {
    engEl.value = String(engVol);
    syncPct('engVolVal', engVol);
    engEl.addEventListener('input', () => {
      engVol = parseFloat(engEl.value);
      gameAudio.setEngineLevel(engVol);
      syncPct('engVolVal', engVol);
      try { localStorage.setItem('apex.engVol', String(engVol)); } catch { /* storage blocked */ }
    });
  }
  if (sfxEl) {
    sfxEl.value = String(sfxVol);
    syncPct('sfxVolVal', sfxVol);
    sfxEl.addEventListener('input', () => {
      sfxVol = parseFloat(sfxEl.value);
      gameAudio.setSfxLevel(sfxVol);
      wx.setAudioLevel(sfxVol);
      syncPct('sfxVolVal', sfxVol);
      try { localStorage.setItem('apex.sfxVol', String(sfxVol)); } catch { /* storage blocked */ }
    });
  }
  if (musEl) {
    musEl.value = String(musicVol);
    syncPct('musicVolVal', musicVol);
    musEl.addEventListener('input', () => {
      const mv = parseFloat(musEl.value);
      setMusicVolume(mv);
      syncPct('musicVolVal', mv);
    });
  }
}
(document.getElementById('wxsel') as HTMLSelectElement).value = wxOverride;
(document.getElementById('wxsel') as HTMLSelectElement).addEventListener('change', (e) => {
  wxOverride = (e.target as HTMLSelectElement).value;
  try { localStorage.setItem('apex.wx', wxOverride); } catch { /* storage blocked */ }
  wx.setWeather(wxOverride === 'auto' ? (wxPlan ? wxPlan[Math.max(0, wxPlanI)].w : 'partly') : wxOverride, false, true);
});
{
  for (const [id, key] of [['tLine', 'line'], ['tBrkAssist', 'brake'], ['tStrAssist', 'steer']] as const) {
    const cb = document.getElementById(id) as HTMLInputElement;
    cb.checked = assist[key];
    cb.addEventListener('change', () => { assist[key] = cb.checked; saveAssist(); });
  }
  // driving model and the physics assists (the tyre model only: Classic keeps its own handling)
  const modelSel = document.getElementById('driveModel') as HTMLSelectElement | null, steerSel = document.getElementById('driveSteering') as HTMLSelectElement | null;
  const physRows = ['tAbs', 'tTcs', 'tStm', 'driveSteering'].map((id) => document.getElementById(id)?.closest('.sh-row') as HTMLElement | null);
  const syncPhysRows = (): void => {
    const m = PHYSICS_URL ?? assist.model;
    physRows.forEach((r, i) => { if (r) r.style.display = m === 'classic' || (i === 2 && m !== 'simulation') ? 'none' : ''; });
  };
  if (modelSel) { modelSel.value = PHYSICS_URL ?? assist.model; modelSel.disabled = PHYSICS_URL !== null; modelSel.addEventListener('change', () => { assist.model = modelSel.value as DriveModel; saveAssist(); syncPhysRows(); }); }
  const aiSel = document.getElementById('aiLevel') as HTMLSelectElement | null;    // rival difficulty: read by the next race's grid (racingAI.currentAiLevel)
  if (aiSel) { aiSel.value = currentAiLevel(); aiSel.disabled = new URLSearchParams(location.search).has('ai'); aiSel.addEventListener('change', () => { assist.ai = aiSel.value as AiLevel; saveAssist(); }); }
  if (steerSel) { steerSel.value = assist.steering; steerSel.addEventListener('change', () => { assist.steering = steerSel.value as 'assisted' | 'simulation'; saveAssist(); }); }
  const steerSensEl = document.getElementById('steerSens') as HTMLInputElement | null, steerSensLbl = document.getElementById('steerSensVal');
  if (steerSensEl) {
    const syncSens = (): void => { if (steerSensLbl) steerSensLbl.textContent = Math.round(assist.steerSens * 100) + '%'; };
    steerSensEl.value = String(assist.steerSens);
    syncSens();
    steerSensEl.addEventListener('input', () => {
      assist.steerSens = Math.max(0.5, Math.min(1.5, parseFloat(steerSensEl.value) || 1.0));
      syncSens();
      saveAssist();
    });
  }
  const stickDeadEl = document.getElementById('stickDead') as HTMLInputElement | null, stickDeadLbl = document.getElementById('stickDeadVal');
  if (stickDeadEl) {
    const syncDead = (): void => { if (stickDeadLbl) stickDeadLbl.textContent = Math.round(assist.deadzone * 100) + '%'; };
    stickDeadEl.value = String(assist.deadzone);
    syncDead();
    stickDeadEl.addEventListener('input', () => {
      assist.deadzone = Math.max(0.04, Math.min(0.20, parseFloat(stickDeadEl.value) || 0.08));
      driveInput.stickDeadzone = assist.deadzone;
      syncDead();
      saveAssist();
    });
  }
  for (const [id, key] of [['tAbs', 'abs'], ['tTcs', 'tcs'], ['tStm', 'stm']] as const) {
    const cb = document.getElementById(id) as HTMLInputElement | null;
    if (!cb) continue;
    cb.checked = assist[key];
    cb.addEventListener('change', () => { assist[key] = cb.checked; saveAssist(); });
  }
  syncPhysRows();
  const rendererSel = document.getElementById('rendererSel') as HTMLSelectElement | null;
  const rendererBadge = document.getElementById('rendererBadge');
  if (rendererSel) {
    rendererSel.value = USE_WEBGPU ? 'webgpu' : 'webgl';
    if (rendererBadge && !USE_WEBGPU) {
      rendererBadge.textContent = 'WebGL2';
      rendererBadge.style.color = '#FF8C00';
    }
    rendererSel.addEventListener('change', () => {
      const next = rendererSel.value === 'webgl' ? 'webgl' : 'webgpu';
      try { localStorage.setItem('apex.renderer', next); } catch { /* storage blocked */ }
      const url = new URL(location.href);
      url.searchParams.set('renderer', next);
      url.searchParams.delete('webgl');
      url.searchParams.delete('webgpu');
      location.assign(url.href);
    });
  }
  const gpuSelect = document.getElementById('gpuPreference') as HTMLSelectElement;
  gpuSelect.value = requestedGpu;
  gpuSelect.addEventListener('change', () => {
    try { localStorage.setItem('apex.gpu', gpuSelect.value); } catch { /* storage unavailable */ }
    const url = new URL(location.href); url.searchParams.set('gpu', gpuSelect.value); location.assign(url.href);
  });
  const shSel = document.getElementById('shadowSel') as HTMLSelectElement;
  shSel.value = SHADOWS;
  const modSel = document.getElementById('modSel') as HTMLSelectElement | null;
  if (modSel) { modSel.value = MODELSET; modSel.addEventListener('change', () => { try { localStorage.setItem('apex.models', modSel.value); } catch { /* storage blocked */ } location.reload(); }); }
  const texSel = document.getElementById('texSel') as HTMLSelectElement | null;
  if (texSel) { texSel.value = TEXSET; texSel.addEventListener('change', () => { try { localStorage.setItem('apex.tex', texSel.value); } catch { /* storage blocked */ } location.reload(); }); }
  shSel.addEventListener('change', () => { try { localStorage.setItem('apex.shadows', shSel.value); } catch { /* storage blocked */ } location.reload(); });
  const pkGiCb = document.getElementById('tPkGi') as HTMLInputElement | null;
  if (pkGiCb) {
    pkGiCb.checked = apexLighting.controller.enabled;
    pkGiCb.addEventListener('change', () => {
      apexLighting.controller.setEnabled(pkGiCb.checked);
      try { localStorage.setItem('apex.pkgi', pkGiCb.checked ? '1' : '0'); } catch { /* storage blocked */ }
    });
  }
  const fsrCb = document.getElementById('tFsr') as HTMLInputElement | null;
  if (fsrCb) {
    fsrCb.checked = fsrEnabled;
    fsrCb.addEventListener('change', () => {
      fsrEnabled = fsrCb.checked;
      if (fsr1Pass) fsr1Pass.enabled = fsrEnabled;
      try { localStorage.setItem('apex.fsr', fsrEnabled ? '1' : '0'); } catch { /* storage blocked */ }
      if (!fsrEnabled && renderScale < 1 && IS_INTEL_IGPU) renderScale = 1;
      applyRenderScale();
    });
  }
  // colour grade and lens options (the platform's LUT library and film/tape lenses)
  const lutSel = document.getElementById('lutSel') as HTMLSelectElement, lutAmt = document.getElementById('lutAmt') as HTMLInputElement, lensSel = document.getElementById('lensSel') as HTMLSelectElement;
  for (const l of GAME_LUTS) { const o = document.createElement('option'); o.value = l.id; o.textContent = l.label; lutSel.appendChild(o); }
  for (const l of GAME_LENSES.filter((x) => x.id !== 'none')) { const o = document.createElement('option'); o.value = l.id; o.textContent = l.label; lensSel.appendChild(o); }
  if (gradePass) { lutSel.value = gradePass.lut; lensSel.value = gradePass.lens; lutAmt.value = String(gradePass.lutAmount); }
  else { lutSel.value = webgpuActiveLut; lensSel.value = webgpuActiveLens; lutAmt.value = String(webgpuLutAmt); }
  const syncWebGpuGrade = (): void => {
    if (!webgpuPost) return;
    const preset: PlaykitLutPreset = webgpuActiveLut === 'none' ? 'era-clash-cinema' : 'fable-warm';
    const str = webgpuActiveLut === 'none' ? 0.22 : Math.max(0, Math.min(1, webgpuLutAmt * 0.65));
    webgpuPost.setLut(preset, str);
  };
  const save = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
  lutSel.addEventListener('change', () => { webgpuActiveLut = lutSel.value; if (gradePass) gradePass.lut = lutSel.value; syncWebGpuGrade(); save('apex.lut', lutSel.value); });
  lutAmt.addEventListener('input', () => { webgpuLutAmt = parseFloat(lutAmt.value); if (gradePass) gradePass.lutAmount = webgpuLutAmt; syncWebGpuGrade(); save('apex.lutAmt', lutAmt.value); });
  // the first-drive tips stay off once dismissed (playkit coach); settings is the one place to bring them back
  document.getElementById('tipsAgainBtn')?.addEventListener('click', () => { play.coach.reset(); if (driving) play.coach.start({ force: true }); else playCoachTried = false; });
  lensSel.addEventListener('change', () => { webgpuActiveLens = lensSel.value as GameLens; if (gradePass) gradePass.lens = webgpuActiveLens; save('apex.lens', lensSel.value); });
  (window as unknown as { apexGrade: unknown }).apexGrade = { set: (lut: string, lens: string, amt = 1) => { webgpuActiveLut = lut; webgpuActiveLens = lens as GameLens; webgpuLutAmt = amt; if (gradePass) { gradePass.lut = lut; gradePass.lens = lens as GameLens; gradePass.lutAmount = amt; } syncWebGpuGrade(); } };
}
(document.getElementById('tStr') as HTMLInputElement).addEventListener('change', (e) => { streetGroup.visible = (e.target as HTMLInputElement).checked; });
(document.getElementById('tScape') as HTMLInputElement).addEventListener('change', (e) => { scapeGroup.visible = (e.target as HTMLInputElement).checked; });
(document.getElementById('tBld') as HTMLInputElement).addEventListener('change', (e) => {
  const vis = (e.target as HTMLInputElement).checked;
  cityGroup.visible = roofGroup.visible = vis;
  if (cityBroadcastLights) cityBroadcastLights.group.visible = !mapMode && vis;
  if (signatureTowers) signatureTowers.group.visible = !mapMode && vis;
});
(document.getElementById('tLab') as HTMLInputElement).addEventListener('change', (e) => { labelGroup.visible = (e.target as HTMLInputElement).checked; });
(document.getElementById('tXray') as HTMLInputElement).addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  terrainMat.transparent = on; terrainMat.opacity = on ? 0.35 : 1; terrainMat.needsUpdate = true;
});
(document.getElementById('exag') as HTMLInputElement).addEventListener('input', (e) => {
  exag = parseFloat((e.target as HTMLInputElement).value);
  (document.getElementById('exagv') as HTMLElement).textContent = exag.toFixed(1);
  buildTerrain(); buildOverlays(); buildFurniture(); buildStreets().catch(() => undefined); buildHarbor();
});
const radioLabelEl = document.getElementById('radioLabel');
const syncRadioLabel = () => {
  if (!radioLabelEl) return;
  const st = gameAudio.currentStation;
  radioLabelEl.textContent = `${st.name} · ${st.artist}`;
};
syncRadioLabel();
{ const tc = document.getElementById('tTrafficCalls') as HTMLInputElement | null; if (tc) { try { tc.checked = localStorage.getItem('apex_traffic_calls') !== '0'; } catch { /* storage blocked */ } tc.addEventListener('change', () => { try { localStorage.setItem('apex_traffic_calls', tc.checked ? '1' : '0'); } catch { /* storage blocked */ } }); } }
{ const hv = document.getElementById('tHostVoice') as HTMLInputElement | null; if (hv) { try { hv.checked = localStorage.getItem('apex_host_voice') === '1'; } catch { /* storage blocked */ } hv.addEventListener('change', () => { try { localStorage.setItem('apex_host_voice', hv.checked ? '1' : '0'); } catch { /* storage blocked */ } }); } }
document.getElementById('radioPrev')?.addEventListener('click', () => { gameAudio.cycleStation(-1); syncRadioLabel(); });
document.getElementById('radioNext')?.addEventListener('click', () => { gameAudio.cycleStation(1); syncRadioLabel(); });
addEventListener('keydown', (e) => {
  if (e.key === '[') { gameAudio.cycleStation(-1); syncRadioLabel(); }
  if (e.key === ']') { gameAudio.cycleStation(1); syncRadioLabel(); }
  if (e.code === 'KeyF' && pursuitMode && driving) {
    const onFoot = pursuitMode.togglePlayerOnFoot(driving.ps, groundH);
    msg.textContent = onFoot ? `${pursuitMode.statusText} (ON FOOT)` : pursuitMode.statusText;
  }
});
document.getElementById('playPursuitAuto')?.addEventListener('click', () => startDrive('free', undefined, 'auto'));
document.getElementById('playCop')?.addEventListener('click', () => startDrive('free', undefined, 'cop'));
document.getElementById('playRobber')?.addEventListener('click', () => startDrive('free', undefined, 'robber'));
document.getElementById('playOnlineWorld')?.addEventListener('click', () => launchOnlineHub('world'));
// Online race: through the Plajah Realtime server when /api/gamer/rt is switched on (lobby, server countdown,
// refereed finish order on the gamer ledger); otherwise instant local multi-tab BroadcastChannel mode.
const RT_API = new URLSearchParams(location.search).get('api') ?? '';
document.getElementById('playOnlineRace')?.addEventListener('click', () => launchOnlineHub('race', 'ironport_grand_circuit'));
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  if (!driving) camera.fov = computeAdaptiveFov(45, camera.aspect, 74);
  applyMapOffset();
  applyRenderScale();
});


// ── Frame-rate governor & GPU Quality Tiers (`low` / `mid` / `high`). Target 60 fps (30 on TV / low-power with ?tv=1); dynamic resolution + tier stepping hold TARGET_MS. ──
const TV_MODE = TV_MODE_BOOT;
const IS_INTEL_IGPU = (() => {
  if (USE_WEBGPU) return false;
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rStr = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '').toLowerCase() : '';
    return /\b(intel|arc|uhd|hd graphics|iris)\b/.test(rStr) && !/\b(arc a7[57]0|arc b5[78]0)\b/.test(rStr);
  } catch { return false; }
})();
let perfTier: PerfTier = TIER_PINNED ? detectInitialTier(renderer, TV_MODE) : (IS_PHONE ? mobileProfile.perfTier : detectInitialTier(renderer, TV_MODE));
let tierCfg = tierConfigForProfile(perfTier, mobileProfile);
/** rain drops simulated (CPU) and drawn per tier at full storm: the streak buffer is rebuilt and uploaded every frame it rains */
const RAIN_BUDGET: Record<PerfTier, number> = { low: 2400, mid: 5000, high: 9000 };
wx.setBudget(RAIN_BUDGET[perfTier] ?? 5000);
const TARGET_MS = TV_MODE ? 1000 / 30 : 1000 / 60;
// On mobile OLEDs & integrated Intel GPUs, cap canvas DPR cleanly by silicon pixel budget so 60 FPS holds sustainably!
const BASE_PR = Math.min(devicePixelRatio, TV_MODE ? 1 : mobileProfile.isMobile ? mobileProfile.gpu.maxPixelRatio : (IS_INTEL_IGPU && innerWidth * innerHeight > 1100 * 700 ? 1.0 : 1.5));
const explicitScale = (() => { try { const q = parseFloat(new URLSearchParams(location.search).get('scale') ?? ''); return Number.isFinite(q) && q >= 0.5 && q <= 1 ? q : null; } catch { return null; } })();
let renderScale = explicitScale ?? (TV_MODE ? 0.75 : mobileProfile.isMobile ? mobileProfile.gpu.internalScaleStart : perfTier === 'low' ? 0.8 : (IS_INTEL_IGPU && fsrEnabled ? 0.67 : 1)), govAcc = 0, govN = 0, govMax = 0, govLast = 0, govHold = 0, govPrev = 0, govFrom = 1, govDropped = false, govNoDrop = 0, govAvgMs = 16.0;
function applyPerfTier(next: PerfTier): void {
  perfTier = next;
  tierCfg = tierConfigForProfile(next, mobileProfile);
  wx.setBudget(RAIN_BUDGET[next] ?? 5000);
  if (aoPass) {
    aoPass.aoOn = tierCfg.aoEnabled;                       // the pass stays on: it also draws the atmosphere
    if (tierCfg.aoStrength > 0) aoPass.strength = tierCfg.aoStrength;
  }
  if (aaPass) aaPass.enabled = next !== 'low';             // single-pass FXAA on mid/high, bypassed on low/TV
  if (bloomPass) bloomPass.strength = next === 'low' ? 0.34 : 0.42;
  (window as unknown as { perfTier?: PerfTier }).perfTier = next;
}
let lastCanvasPr = -1, lastCanvasW = -1, lastCanvasH = -1;
function applyRenderScale(): void {
  const minScale = mobileProfile.isMobile ? mobileProfile.gpu.internalScaleMin : webgpuPost ? raceBudget.minScale : 0.75;
  const maxScale = mobileProfile.isMobile ? mobileProfile.gpu.internalScaleMax : 1.0;
  const effectiveScale = USE_WEBGPU ? Math.max(minScale, Math.min(maxScale, renderScale)) : renderScale;
  const budgetedBasePr = mobileProfile.isMobile
    ? computeBudgetedPixelRatio(innerWidth, innerHeight, devicePixelRatio, mobileProfile.gpu.maxRenderPixels, mobileProfile.gpu.maxPixelRatio)
    : fastHigh ? Math.min(BASE_PR, 1, Math.sqrt(2100000 / Math.max(1, innerWidth * innerHeight))) : BASE_PR;
  const internalPr = Math.max(0.5, budgetedBasePr * effectiveScale);
  const useFsrScale = !!(composer && fsr1Pass && fsrEnabled);
  // Keep canvas locked at budgeted DPR (never bounce WebGPU swapchain size mid-drive when webgpuPost scales scenePass!)
  const canvasPr = USE_WEBGPU
    ? (webgpuPost
        ? (mobileProfile.isMobile ? budgetedBasePr : Math.min(budgetedBasePr, perfTier === 'high' ? (IN_DESKTOP_APP ? 1.25 : 1.15) : 1.0))
        : Math.max(minScale, Math.min(perfTier === 'high' ? budgetedBasePr : budgetedBasePr, effectiveScale * budgetedBasePr)))
    : (useFsrScale ? Math.min(budgetedBasePr, perfTier === 'low' ? 1.0 : 1.25) : internalPr);
  if (Math.abs(canvasPr - lastCanvasPr) > 0.015 || innerWidth !== lastCanvasW || innerHeight !== lastCanvasH) {
    lastCanvasPr = canvasPr;
    lastCanvasW = innerWidth;
    lastCanvasH = innerHeight;
    renderer.setPixelRatio(canvasPr);
    renderer.setSize(innerWidth, innerHeight);
  }
  let iw = Math.max(1, Math.floor(innerWidth * internalPr));
  let ih = Math.max(1, Math.floor(innerHeight * internalPr));
  if (webgpuPost) {
    webgpuPost.setInternalScale(effectiveScale);
  }
  if (composer) {
    composer.setPixelRatio?.(internalPr);
    composer.setSize(innerWidth, innerHeight);
    iw = Math.max(1, composer.renderTarget2.width);
    ih = Math.max(1, composer.renderTarget2.height);
    // Recreate DepthTexture at exact renderTarget2 pixel dimensions so D3D11 FBO never goes INCOMPLETE_DIMENSIONS -> black
    const oldDepth = composer.renderTarget2.depthTexture;
    if (oldDepth && (oldDepth.image?.width !== iw || oldDepth.image?.height !== ih)) {
      oldDepth.dispose();
      const nextDepth = new THREE.DepthTexture(iw, ih);
      nextDepth.type = THREE.UnsignedIntType;
      composer.renderTarget2.depthTexture = nextDepth;
      composer.renderTarget2.dispose();
    }
    if (cinePass && aoPass) cinePass.uniforms.tSkyMask.value = aoPass.maskTexture;
  }
  // Keep UnrealBloomPass at quarter resolution (capped at 480x270) after composer.setSize resizes passes
  bloomPass?.setSize(
    Math.min(480, Math.max(160, Math.floor(iw * 0.25))),
    Math.min(270, Math.max(90, Math.floor(ih * 0.25)))
  );
  if (aaPass && 'uniforms' in aaPass && aaPass.uniforms?.uInvRes) {
    aaPass.uniforms.uInvRes.value.set(1 / iw, 1 / ih);
  }
  vegetation?.setQuality(mobileProfile.isMobile ? mobileProfile.memory.vegetationQuality * Math.min(1, effectiveScale + 0.15) : (perfTier === 'low' ? 0.38 : perfTier === 'mid' ? 0.50 : 1.0), perfTier === 'high' && !mobileProfile.isMobile);
  grassField?.setQuality(effectiveScale * (mobileProfile.isMobile ? mobileProfile.memory.grassQuality : (perfTier === 'low' ? 0.72 : perfTier === 'mid' ? 0.85 : 1)));
  for (const tf of treeFields) tf.setQuality(mobileProfile.isMobile ? mobileProfile.memory.treeQuality : (perfTier === 'low' ? 0.58 : perfTier === 'mid' ? 0.76 : 1.0));
}

// Live Mobile / Phone Performance Tune selector (persisted in localStorage & shared across all Plajah games)
function applyApexMobilePerfMode(nextMode: MobilePerfMode, persist = true): void {
  activeMobilePerfMode = persist ? setMobilePerfMode(nextMode) : nextMode;
  mobileProfile = applyMobilePerfMode(rawMobileProfile, activeMobilePerfMode);
  thermalGovernor.setProfile(mobileProfile, true);
  if (!explicitScale) renderScale = mobileProfile.gpu.internalScaleStart;
  const wantTier: PerfTier = !TIER_PINNED && apexBackend !== 'webgpu' && mobileProfile.perfTier === 'high' ? 'mid' : mobileProfile.perfTier;
  applyPerfTier(wantTier);
  const wantShadowSz = mobileProfile.gpu.shadowMapSize || (perfTier === 'low' ? 512 : 1024);
  if (sun.shadow.mapSize.x !== wantShadowSz) {
    sun.shadow.mapSize.set(wantShadowSz, wantShadowSz);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    sunShadows?.requestUpdate(true);
  }
  applyRenderScale();
  const silBadge = document.getElementById('siliconBadge');
  if (silBadge) {
    const modeTag = activeMobilePerfMode === 'auto' ? '' : ` · ${activeMobilePerfMode.toUpperCase()}`;
    silBadge.textContent = `${mobileProfile.label}${modeTag} · ${mobileProfile.thermal.targetFps} FPS`;
  }
}
{
  const mpSel = document.getElementById('mobilePerfSel') as HTMLSelectElement | null;
  if (mpSel) {
    mpSel.value = activeMobilePerfMode;
    mpSel.addEventListener('change', () => applyApexMobilePerfMode(mpSel.value as MobilePerfMode, true));
  }
}
const frameHud = new URLSearchParams(location.search).get('fps') === '1' ? document.createElement('output') : null;
if (frameHud) {
  frameHud.style.cssText = 'position:fixed;top:8%;left:50%;transform:translateX(-50%);background:#080b10cc;color:white;padding:5px 10px;font:12px monospace;white-space:nowrap;pointer-events:none;z-index:99999';
  document.body.appendChild(frameHud);
}
if (import.meta.env.DEV && location.hostname === '127.0.0.1' && DEV_Q?.get('capture') !== '0') {
  frameProfiler.onSample = sample => {
    const phase = replay.active ? 'replay' : cineOn ? 'showcase' : mapMode ? 'map' : !driving ? 'review' :
      bIntro?.active || driveIntro?.active || driving.lock > 0 ? 'intro' : 'race';
    const body = JSON.stringify({ ...sample, phase, circuit: driving?.circuitId,
      textures: renderer.info.memory?.textures, geometries: renderer.info.memory?.geometries, tier: perfTier, fastHigh, scale: +renderScale.toFixed(2), elapsedMs: Math.round(performance.now()),
      ...(() => {
        // input-to-frame latency and per-section CPU ms (driving only), reset each sample
        const ls = [...lat.samples].sort((x, y) => x - y), n = Math.max(1, lat.sec.n);
        const out = { inputMs: ls.length ? +ls[Math.floor(ls.length / 2)].toFixed(1) : null, inputP95Ms: ls.length ? +ls[Math.floor(ls.length * 0.95)].toFixed(1) : null, inputN: ls.length,
          worldMs: +(lat.sec.world / n).toFixed(1), driveMs: +(lat.sec.drive / n).toFixed(1), renderMs: +(lat.sec.render / n).toFixed(1) };
        lat.samples.length = 0; lat.sec.world = lat.sec.drive = lat.sec.render = lat.sec.n = 0;
        return out;
      })() });
    void fetch('/__dev/frames', { method: 'POST', body }).catch(() => {});
  };
}
let hudStart = 0, hudFrames = 0;
function governFrames(nowMs: number): void {
  if (frameHud) {
    const elapsed = nowMs - hudStart;
    hudFrames++;
    if (!hudStart || document.hidden) { hudStart = nowMs; hudFrames = 0; }
    else if (elapsed >= 1000) {
      frameHud.textContent = Math.round(1000 * hudFrames / elapsed) + ' FPS · ' + (elapsed / hudFrames).toFixed(1) +
        ' ms · ' + perfTier + (fastHigh ? ' pace' : '') + ' · ' + Math.round(renderScale * 100) + '%';
      hudStart = nowMs; hudFrames = 0;
    }
  }
  const frameDelta = govLast ? nowMs - govLast : 0;
  if (govLast && frameDelta > 0 && frameDelta < 250) {
    govAcc += frameDelta; govN++; if (frameDelta > govMax) govMax = frameDelta;
    govAvgMs = govAvgMs * 0.92 + frameDelta * 0.08;
    // Proactive NPU + thermal-headroom dynamic resolution scaling on mobile WebGPU (zero swapchain resize when webgpuPost active!)
    if (mobileProfile.isMobile && cityCoreReady && nowMs >= 5000 && !(window as unknown as { govOff?: boolean }).govOff && (!USE_WEBGPU || webgpuPost)) {
      const advised = thermalGovernor.recordFrame(frameDelta, nowMs);
      if (advised !== null && Math.abs(advised - renderScale) > 0.015) {
        renderScale = advised;
        applyRenderScale();
      }
    }
  }
  govLast = nowMs;
  if (cineOn) { govAcc = 0; govN = 0; govMax = 0; return; }                      // the showcase keeps its richer settings: a slow dolly can run under 60
  if (govN < frameWindow(govAvgMs) || (window as unknown as { govOff?: boolean }).govOff) { if (govN >= 24) { govAcc = 0; govN = 0; govMax = 0; } return; }
  const avg = governorFrameMs(govAcc, govN, govMax); govAcc = 0; govN = 0; govMax = 0;
  if (nowMs < 4000 || (!cityCoreReady && !driving)) return;                       // fast 4 s ramp-in so browser FPS locks to 60 right away!
  if (govHold > 0) { govHold--; return; }
  // On direct WebGPU (without offscreen post target), never oscillate renderScale mid-drive — calling renderer.setSize() reallocates the WebGPU swapchain and causes visible stutters!
  // Only adjust tier AFTER launch countdown finishes, and allow recovering back UP to mid once steady-state FPS is smooth (> 41 FPS)!
  if (USE_WEBGPU && !webgpuPost) {
    if (driving && (driving.lock > 0 || driving.readyHold > 0)) return;
    if (avg > TARGET_MS * 1.65 && perfTier === 'high') {
      applyPerfTier('mid');
      govHold = 4;
    } else if (avg > 38.0 && perfTier === 'mid') {
      applyPerfTier('low');
      govHold = 6;
    } else if (avg < 24.0 && perfTier === 'low' && !TV_MODE) {
      applyPerfTier('mid');
      govHold = 6;
    }
    (window as unknown as { govState?: unknown }).govState = { avgMs: +avg.toFixed(1), renderScale: +renderScale.toFixed(2), tv: TV_MODE, tier: perfTier, thermal: thermalGovernor.thermalStatus, silicon: mobileProfile.siliconClass };
    return;
  }
  let ns = renderScale;
  const effTarget = mobileProfile.isMobile ? Math.max(1000 / mobileProfile.thermal.targetFps, mobileProfile.thermal.sustainedGpuBudgetMs) : TARGET_MS;
  const minS = mobileProfile.isMobile ? mobileProfile.gpu.internalScaleMin : webgpuPost ? raceBudget.minScale : 0.5;
  const maxS = mobileProfile.isMobile ? mobileProfile.gpu.internalScaleMax : 1.0;
  // A drop that bought less than 6% means the frame is CPU / vertex bound, not fill bound: put the resolution back and stop lowering it for a while (it only costs sharpness).
  if (govPrev > 0 && govDropped) { govDropped = false; if (avg > govPrev * 0.94) { ns = govFrom; govNoDrop = 8; } }
  else if (avg > effTarget * 1.12 && govNoDrop <= 0) { ns = Math.max(minS, renderScale - (avg > effTarget * 1.5 ? 0.12 : 0.06)); govFrom = renderScale; govPrev = avg; govDropped = ns !== renderScale; }
  else if (govNoDrop > 0) govNoDrop--;
  else if (avg < effTarget * 0.85 && renderScale < maxS && !govDropped && thermalGovernor.thermalStatus === 'none') ns = Math.min(maxS, renderScale + 0.06);
  // Step down tier cleanly if GPU remains over budget near minimum renderScale or CPU-bound
  if (avg > effTarget * 1.28 && (renderScale <= minS + 0.04 || govNoDrop >= 6) && perfTier !== 'low') {
    applyPerfTier(perfTier === 'high' ? 'mid' : 'low');
    applyRenderScale();
    govHold = 2;
  } else if (Math.abs(ns - renderScale) > 1e-3) { renderScale = ns; applyRenderScale(); govHold = 1; }
  (window as unknown as { govState?: unknown }).govState = { avgMs: +avg.toFixed(1), renderScale: +renderScale.toFixed(2), tv: TV_MODE, tier: perfTier, thermal: thermalGovernor.thermalStatus, silicon: mobileProfile.siliconClass, npuPredictedMs: +thermalGovernor.lastPredictedMs.toFixed(1) };
}
let tvNext = 0;
applyPerfTier(perfTier);
if (TV_MODE || IS_INTEL_IGPU || renderScale < 0.99) applyRenderScale();

// Car-to-car contact: each car is three circles along its length; overlap pushes the player out and swaps momentum along the contact normal (the other car is heavier or lighter by `otherMass`).
const CAR_CIRCLES = [-1.45, 0, 1.45], CAR_R = 1.0;
const PARKED_P = new THREE.Vector3(), PARKED_V = new THREE.Vector3();
/** red lights and stop signs run this session (free roam), and when the last one was called out */
const trafficCalls = { red: 0, stop: 0 };
let lastTrafficCall = -1e9;
function carHit(ps: DriveState['ps'], op: THREE.Vector3, oyaw: number, ovel: THREE.Vector3, otherMass: number, other: THREE.Object3D | null = null): number {
  const sy = Math.sin(ps.yaw), cy = Math.cos(ps.yaw), oy = Math.sin(oyaw), oc = Math.cos(oyaw);
  if ((ps.pos.x - op.x) ** 2 + (ps.pos.z - op.z) ** 2 > 36) return 0;
  let best = 0, bnx = 0, bnz = 0;
  for (const a of CAR_CIRCLES) for (const b of CAR_CIRCLES) {
    const ax = ps.pos.x + sy * a, az = ps.pos.z + cy * a, bx = op.x + oy * b, bz = op.z + oc * b;
    let dx = ax - bx, dz = az - bz; const d = Math.hypot(dx, dz), min = CAR_R * 2;
    if (d >= min) continue;
    if (d < 1e-4) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
    const push = (min - d) * 0.6;
    ps.pos.x += dx * push; ps.pos.z += dz * push;
    const rel = (ps.vel.x - ovel.x) * dx + (ps.vel.z - ovel.z) * dz;
    if (rel < 0) {
      const k = (1 + 0.25) * rel * (otherMass / (1 + otherMass));
      ps.vel.x -= k * dx; ps.vel.z -= k * dz;
      ps.angularVel += (dx * cy - dz * sy) * rel * 0.01 * (a > 0 ? 1 : -1);
      ps.suspensionImpact = Math.max(ps.suspensionImpact, Math.min(1, -rel / 14));
      if (-rel > best) { best = -rel; bnx = dx; bnz = dz; }
    }
  }
  if (best > carContact.rel) { carContact.rel = best; carContact.nx = bnx; carContact.nz = bnz; carContact.other = other; carContact.otherMass = otherMass; }   // for the crash layer (crashStep)
  if (best > 0.6) {
    gameAudio.playCollision(best > 2.8 ? 'car' : 'scrape', Math.min(1, best / 14));
    PlajahAndroidRuntimeBridge.hapticPulse(best > 3.5 ? 'impact' : 'medium');
  }
  return best;
}

// Whole-place culling: dense circuits & Ironport hardware (harbor, catch fencing, grandstands, yards, roof details) are hidden when far and split into frustum-cullable chunks with tiered view/shadow budgets.
const PLACE_FAR = new Set([
  'river-bridges', 'country-scenes', 'port-district', 'parking-lots', 'utilities',
  'Ironport harbor hardware', 'Ironport bolted catch fencing', 'Ironport grandstand', 'trackkit-group', 'yards', 'IronportCityExpansion', 'roof-group', 'harbor-group',
  'RuralSmallTowns', 'rural-detail', 'coastal-world', 'riverfront-world', 'scenic-roads', 'town-sidewalks', 'parked-cars',
]);
const placeBoxes = new Map<THREE.Object3D, THREE.Box3>();
let placeNext = 0, placeScan = 0; const placeList: THREE.Object3D[] = [];
function cullPlaces(now: number): void {
  if (now < placeNext) return;
  placeNext = now + 400;
  // Never run a full-world scene.traverse() mid-drive once places are indexed (eliminates periodic 15 s stutter hiccups!)
  if (!placeList.length || (!driving && now > placeScan)) {
    placeScan = now + 15000;
    scene.traverse((g) => { if (g.name && (g.name.startsWith('circuit:') || g.name === 'cliffRacewayCircuit' || g.name === 'industrial-circuit' || PLACE_FAR.has(g.name)) && !placeList.includes(g)) placeList.push(g); });
  }
  for (const root of placeList) {
    if (!root.userData.chunkDone) { root.userData.chunkDone = true; chunkInstanced(root.parent && root.parent !== scene && root.parent.children.length < 400 ? root.parent : root); }
    if (mapMode) {
      // In 60 FPS Map Overview mode, keep major river bridges visible and hide close-up fences/barriers/grandstands/yards/roofs!
      const keepOnMap = root.name === 'river-bridges';
      root.visible = keepOnMap;
      if (keepOnMap) {
        for (const g of root.children) if (!(g as THREE.InstancedMesh).userData?.chunked) g.visible = true;
      }
      continue;
    }
    const hideClosedExtras = USE_WEBGPU && perfTier !== 'high' && !!driving && CLOSED_CIRCUITS.has(driving.circuitId);
    const hideDowntownOffCircuit = USE_WEBGPU && perfTier !== 'high' && driving?.circuitId === 'ironport_grand_circuit';
    if (hideClosedExtras && (root.name === 'parked-cars' || root.name === 'parking-lots' || root.name === 'roof-group')) {
      root.visible = false;
      continue;
    }
    if (hideDowntownOffCircuit && (
      root.name === 'riverfront-world' || root.name === 'coastal-world' || root.name === 'RuralSmallTowns' ||
      root.name === 'rural-detail' || root.name === 'yards' || root.name === 'IronportCityExpansion' ||
      root.name === 'port-district' || root.name === 'town-sidewalks' || root.name === 'country-scenes' ||
      root.name === 'harbor-group' || root.name === 'utilities'
    )) {
      root.visible = false;
      continue;
    }
    root.visible = true;
    for (const g of root.children) {
      if ((g as THREE.InstancedMesh).userData?.chunked) continue;                  // chunks are distance/shadow managed by chunkList below
      let b = placeBoxes.get(g);
      if (!b) { g.visible = true; g.updateMatrixWorld(true); b = new THREE.Box3(); g.traverse((o) => { const m = o as THREE.InstancedMesh; if (!m.isMesh) return; if (m.isInstancedMesh) { m.computeBoundingBox(); if (m.boundingBox) b!.union(m.boundingBox.clone().applyMatrix4(m.matrixWorld)); } else { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); b!.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld)); } }); placeBoxes.set(g, b); }
      const placeReach = (USE_WEBGPU && perfTier !== 'high')
        ? Math.min((hideDowntownOffCircuit ? 680 : tierCfg.cullViewDist + 180), PLACE_FAR.has(root.name) ? 1600 : 1100)
        : (PLACE_FAR.has(root.name) ? 1600 : 1100);
      g.visible = b.distanceToPoint(camera.position) < placeReach;
    }
  }
  const camX = camera.position.x, camZ = camera.position.z;
  const tierSh = tierCfg.cullShadowDist;
  const hideDowntownOffCircuit = USE_WEBGPU && perfTier !== 'high' && driving?.circuitId === 'ironport_grand_circuit';
  const tierChunkCap = (USE_WEBGPU && !replay.active && fastHigh && driving && driving.lock <= 0) ? Math.min(900, tierCfg.cullViewDist + 120) : (USE_WEBGPU && perfTier !== 'high') ? (hideDowntownOffCircuit ? 680 : tierCfg.cullViewDist + 180) : Infinity;
  for (let i = 0; i < chunkList.length; i++) {
    const c = chunkList[i];
    if (mapMode) {
      c.m.visible = false;
      if (c.baseCastShadow) c.m.castShadow = false;
      continue;
    }
    const dist = Math.hypot(c.cx - camX, c.cz - camZ) - c.r;
    const vis = dist < Math.min(c.maxDist, tierChunkCap);
    c.m.visible = vis;
    if (c.baseCastShadow) c.m.castShadow = vis && dist < Math.min(tierSh, c.maxShadowDist);
  }
}

// Big instanced sets (fences, barriers, tyre walls, harbor hardware, streetlights, tree cards, rooftops) are split into spatial chunks with tiered distance/shadow budgets.
const chunkList: { m: THREE.InstancedMesh; cx: number; cz: number; r: number; baseCastShadow: boolean; maxDist: number; maxShadowDist: number }[] = [];
function chunkBudgetFor(m: THREE.Object3D): { cell: number; maxDist: number; maxShadowDist: number } {
  let label = m.name || '';
  let cur = m.parent;
  while (cur && cur !== scene) {
    if (cur.name) label += ' ' + cur.name;
    cur = cur.parent;
  }
  if (/catch fencing/i.test(label)) return { cell: 650, maxDist: 420, maxShadowDist: 90 };
  if (/trackkit-tyres/i.test(label)) return { cell: 650, maxDist: 280, maxShadowDist: 0 };
  if (/pit garages|grandstand/i.test(label)) return { cell: 650, maxDist: 560, maxShadowDist: 90 };
  if (/harbor hardware|yards/i.test(label)) return { cell: 550, maxDist: 560, maxShadowDist: 100 };
  if (/roof-group|street-light/i.test(label)) return { cell: 620, maxDist: 620, maxShadowDist: 110 };
  if (/coastal-world|riverfront-world|rural|scenic-roads|country-scenes/i.test(label)) return { cell: 620, maxDist: 640, maxShadowDist: 100 };
  return { cell: 750, maxDist: 1100, maxShadowDist: 180 };
}
function chunkInstanced(root: THREE.Object3D): void {
  const big: THREE.InstancedMesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    if (!m.isInstancedMesh || m.userData.chunked || m.userData.dynamicInstanced) return;
    if (m.count > 450) { big.push(m); return; }
    if (m.count > 36) {
      if (!m.boundingSphere) m.computeBoundingSphere();
      if ((m.boundingSphere?.radius ?? 0) > 450) big.push(m);
    }
  });
  const e = new THREE.Matrix4(), v = new THREE.Vector3(), col = new THREE.Color();
  for (const m of big) {
    m.userData.chunked = true; m.updateMatrixWorld(true);
    const { cell, maxDist, maxShadowDist } = chunkBudgetFor(m);
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, e); v.setFromMatrixPosition(e).applyMatrix4(m.matrixWorld); const k = Math.floor(v.x / cell) + ',' + Math.floor(v.z / cell); let a = buckets.get(k); if (!a) buckets.set(k, a = []); a.push(i); }
    for (const idx of buckets.values()) {
      const c = new THREE.InstancedMesh(m.geometry, m.material, idx.length);
      c.name = m.name; c.castShadow = m.castShadow; c.receiveShadow = m.receiveShadow; c.userData.chunked = true; c.matrixAutoUpdate = false; c.matrix.copy(m.matrix); c.matrixWorld.copy(m.matrixWorld);
      idx.forEach((src, j) => { m.getMatrixAt(src, e); c.setMatrixAt(j, e); if (m.instanceColor) { m.getColorAt(src, col); c.setColorAt(j, col); } });
      c.instanceMatrix.needsUpdate = true; c.computeBoundingSphere();
      const bs = c.boundingSphere!.clone().applyMatrix4(c.matrixWorld);
      c.frustumCulled = true; m.parent!.add(c); chunkList.push({ m: c, cx: bs.center.x, cz: bs.center.z, r: bs.radius, baseCastShadow: m.castShadow, maxDist, maxShadowDist });
    }
    m.parent!.remove(m);
  }
}

let last = performance.now();
let lastHudMs = 0;
let frameNo = 0;
let menuGpuPending = false;
function watchMenuQueue(): void {
  const queue = (renderer as any).backend?.device?.queue;
  if (!queue?.onSubmittedWorkDone || menuGpuPending) return;
  menuGpuPending = true;
  const release = () => { menuGpuPending = false; };
  queue.onSubmittedWorkDone().then(release, release);
}
const probePos = new THREE.Vector3();
// black 3D view guard (src/blackGuard.ts): spots a pure black frame where the scene should be lit, resets the effects, then turns them off; log in localStorage 'apex.blackLog'
const blackGuard = new BlackGuard({
  renderer, camera,
  shouldBeLit: () => !mapMode && curTod.nightK < 0.5 && !replay.active,
  fxOn: () => fxOn, setFx: (on) => { fxOn = on; },
  resetPost: () => {
    if (cinePass) { cinePass.uniforms.uSpeed.value = 0; cinePass.uniforms.uShaft.value = 0; cinePass.uniforms.uTime.value = 0; }
    if (aoPass) (aoPass as unknown as { havePrev: boolean }).havePrev = false;
    if (!Number.isFinite(renderer.toneMappingExposure) || renderer.toneMappingExposure <= 0.05) renderer.toneMappingExposure = 1.08;
  },
  resetCamera: () => {
    const d = driving;
    if (d && Number.isFinite(d.pos.x) && Number.isFinite(d.car.position.y)) { camera.position.set(d.pos.x - Math.sin(d.yaw) * 8, d.car.position.y + 3, d.pos.z - Math.cos(d.yaw) * 8); camera.lookAt(d.pos.x, d.car.position.y + 1, d.pos.z); }
    else { camera.position.set(4000, 400, 1500); camera.lookAt(4600, 0, 2000); }
    camera.fov = 60; camera.near = 1; camera.far = 18000; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  },
  context: () => ({ weather: wx.name, tier: perfTier, scale: +renderScale.toFixed(2), circuit: driving?.circuitId ?? null, cam: camera.position.toArray().map((v) => Math.round(v)), w: renderer.domElement.width, h: renderer.domElement.height }),
});
// input-to-car latency (dev frame log): when the player's steer/pedals last changed (key event time or the pad's own report time),
// measured to the end of the frame that drew the result; plus where each frame's CPU time went
const lat = { changeAt: 0, prevSteer: 0, prevThr: 0, prevBrk: 0, samples: [] as number[], sec: { world: 0, drive: 0, render: 0, n: 0 } };
addEventListener('keydown', (e: KeyboardEvent) => { if (!e.repeat && /^(Key[WASD]|Arrow|Space)/.test(e.code)) lat.changeAt = lat.changeAt || e.timeStamp; }, { capture: true });
addEventListener('keyup', (e: KeyboardEvent) => { if (/^(Key[WASD]|Arrow|Space)/.test(e.code)) lat.changeAt = lat.changeAt || e.timeStamp; }, { capture: true });
function frame(now: number): void {
  frameNo++;
  if (USE_WEBGPU && (!webgpuReady || (!bootDismissed && !bootRevealing))) { requestAnimationFrame(frame); return; }
  if (TV_MODE && now < tvNext) { requestAnimationFrame(frame); return; }
  if (TV_MODE) tvNext = now + 1000 / 30 - 4;
  // When the opaque 2D interactive World Map is open, pause all 3D world updates & WebGL rendering so the map runs at locked 60+ FPS
  if (glContextLost || festMap?.isOpen()) {
    countClock = null;                                                  // a paused game does not run the countdown down
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  // Keep controller navigation live while a menu background is still on the GPU.
  if (quickMenu.isOpen() || (mapMode && menuGpuPending)) {
    driveInput.tick();
    if (quickMenu.isOpen()) {
      countClock = null;
      last = now;
      govLast = 0;
    }
    requestAnimationFrame(frame);
    return;
  }
  governFrames(now);
  if (!cineOn && (!mapMode || (frameNo & 3) === 0)) cullPlaces(now);
  for (const [id,course] of streetCourses) {
    const closed = driving?.circuitId === id;
    course.event.visible = closed;
    course.publicRails.visible = !closed;
    if (course.raceFill) course.raceFill.visible = closed;
  }
  frameProfiler.begin(now);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const __t0 = performance.now();
  if (ASSET_BLOCK) proceduralBlock?.update(camera, dt, sun as unknown as THREE_GPU.DirectionalLight);
  driveInput.tick();
  {
    const ax = driveInput.axes;
    if (Math.abs(ax.steer - lat.prevSteer) > 0.04 || Math.abs(ax.throttle - lat.prevThr) > 0.05 || Math.abs(ax.brake - lat.prevBrk) > 0.05) {
      const ts = (driveInput as unknown as { pad?: Gamepad | null }).pad?.timestamp;
      if (!lat.changeAt) lat.changeAt = ts && ts > 0 && ts <= performance.now() ? ts : __t0;
      lat.prevSteer = ax.steer; lat.prevThr = ax.throttle; lat.prevBrk = ax.brake;
    }
  }
  if (simLayer) {
    if (mapMode) {
      simLayer.updateTransitOnly(dt);
    } else {
      simLayer.setPublicTraffic(!driving || driving.circuitId === 'free');
      simLayer.update(dt, camera.position);
    }
    // railway time and the city sim follow the world clock (in the 24H showcase the trains keep 1:1 time and the boards count down)
    if (todMode !== 'dynamic') simLayer.world.trains?.sync(worldSec);
    simLayer.world.hour = worldHour();
  }
  if (transitOpen && now - lastTransitRenderMs > 900) {
    lastTransitRenderMs = now;
    renderTransitBoard();
  }
  // During the drone swoop (and high broadcast aerials), skip per-frame ground-cover rebuilds — driveIntro already pre-warms
  // vegetation, grass, and trees on staggered frames before 3-2-1 starts so the countdown stays buttery smooth!
  const droneHigh = !!driveIntro?.active || !!bIntro?.high;
  if (vegetation) {
    if (mapMode) vegetation.setEnabled(false);
    else {
      vegetation.setEnabled(true);
      if (!droneHigh) {
        vegetation.setWind(0.35 + wx.cur.wind * 0.95 + wx.cur.rain * 0.35);
        vegetation.setWet(wx.cur.wet);
        vegetation.setCarWake(driving ? driving.pos : null, driving ? driving.ps.vel : null);
        camera.getWorldDirection(tmpSun);
        vegetation.update(dt, camera.position, tmpSun);
      }
    }
  }
  if (grassField && !mapMode && !droneHigh) {
    grassField.setWind(0.35 + wx.cur.wind * 0.95 + wx.cur.rain * 0.35);
    grassField.setWet(wx.cur.wet);
    grassField.setCarWake(driving ? driving.pos : null, driving ? driving.ps.vel : null);
    grassField.update(dt, camera.position);
  }
  if (treeFields.length && !mapMode && !droneHigh) for (const tf of treeFields) { tf.setWind(0.25 + wx.cur.rain * 0.5 + wx.cur.cloudDark * 0.4); tf.update(dt, camera.position); }
  const __t1 = performance.now();
  stepFly(dt);
  stepTween(dt);
  stepCine(dt, now);
  // Evaluate the new camera before choosing visible lots and refreshing shadows.
  const showcaseCut = cineOn && cinePhase === 'in' && cineCutFrames === 1;
  if (cineOn) cullPlaces(now);
  if (showcaseCut) {
    sunShadows?.requestUpdate(true);
    sun.shadow.needsUpdate = renderer.shadowMap.needsUpdate = true;
  }
  if (replay.active) { replay.step(dt); raceDamage.seek(replay.startTime + replay.pt); syncReplayMusic(); } else if (raceMusicHeld || replayMusic) endReplayMusic();
  if (xrayWanted || xray) { syncXray(); stepXrayReplay(dt); }
  stepWeather(dt);
  refDress?.update(now * 0.001);
  if (wildlifeWorld && !mapMode) wildlifeWorld.update(dt, now * 0.001, driving ? driving.pos : null, camera.position);   // far from the camera, animals step less often
  heroBridgeUpdate?.(now * 0.001, Math.max(0, Math.min(1, 1 - (sunDir.y + 0.05) * 4)));
  { const nf = curTod.nightK; luminaBridge?.update(now * 0.001, nf); luminaCity?.update(now * 0.001, nf); }   // the time of day's own night amount (the night preset lights the scene with a high 'sun' for the moon)
  for (const l of cloudLayers) { l.tex.offset.x += l.vx * dt; l.tex.offset.y += l.vz * dt; }
  if (lineMesh) { const want = assist.line && !bIntro && !driveIntro?.active && !replay.active; if (lineMesh.visible !== want) lineMesh.visible = want; }   // the racing-line arrows are the player's HUD: off in the broadcast intro and in replays
  if (replay.active) {
    driving?.car.traverse(o => { if (o.userData.cabinLiner) o.visible = true; }); if (driving) driving.car.userData.linersHidden = false;
    if (replay.cameraCut) { postCut = true; replayPrevOk = false; }
    if (!replay.paused) { updateReplayAudio(dt); replaySpray(dt); }
  } else {
    if (replayAudioState) { postCut = true; replayAudioState = undefined; }
    replayPrevOk = false; if (!photo.active && !quickMenu.isOpen()) { const __d0 = performance.now(); lat.sec.world += __d0 - __t0; stepDrive(dt); lat.sec.drive += performance.now() - __d0; } else countClock = null; }      // photo mode pauses the drive (and the countdown's clock)
  if (trackKit && !mapMode && (!(USE_WEBGPU && perfTier !== 'high') || (frameNo & 1) === 0)) {
    trackKit.update(dt * ((USE_WEBGPU && perfTier !== 'high') ? 2 : 1), camera.position, wx.cur.wind + wx.cur.rain * 0.35, driving ? driving.pos : null, driving ? driving.ps.vel : null);
  }
  // Real-time shallow-water puddle/wet-road wake fluid simulation around the moving car (< 0.12 ms/frame)
  if (!mapMode && (wx.cur.wet > 0.08 || poolLevel > 0.05)) {
    const focusX = driving ? driving.pos.x : camera.position.x;
    const focusZ = driving ? driving.pos.z : camera.position.z;
    roadRipples.recenter(focusX, focusZ);
    if (driving && Math.abs(driving.ps.speedMps) > 3.5) {
      const sy = Math.sin(driving.yaw), cy = Math.cos(driving.yaw);
      const strength = Math.min(0.65, Math.abs(driving.ps.speedMps) / 38) * Math.max(wx.cur.wet, poolLevel);
      for (const [lx, lz] of [[-0.82, 1.38], [0.82, 1.38], [-0.82, -1.38], [0.82, -1.38]]) {
        const wxp = driving.pos.x + cy * lx + sy * lz;
        const wzp = driving.pos.z - sy * lx + cy * lz;
        roadRipples.splat(wxp, wzp, -strength, 0.72);
      }
    }
    roadRipples.step(dt, wx.cur.rain);
  }
  photo.update();
  updateProbe(dt);
  if (!fly && !driving && !cineOn) {
    const pad = driveInput.axes;
    if (Math.abs(pad.mapOrbitX) + Math.abs(pad.mapOrbitY) + Math.abs(pad.mapZoom) > 0) {
      const off = camera.position.clone().sub(controls.target);
      const sph = new THREE.Spherical().setFromVector3(off);
      sph.theta -= pad.mapOrbitX * dt * 1.9;
      sph.phi = Math.max(0.22, Math.min(Math.PI * 0.46, sph.phi - pad.mapOrbitY * dt * 1.4));
      sph.radius = Math.max(120, Math.min(9500, sph.radius * (1 - pad.mapZoom * dt * 1.6)));
      off.setFromSpherical(sph);
      camera.position.copy(controls.target).add(off);
    }
    controls.update();
  }
  // Altitude-adaptive near/far planes in 3D overview/map/fly views: raises 24-bit depth precision by >50x at map altitude
  // so rivers, lakeshores, and distant roads stay rock-solid with zero Z-fighting jitter.
  if (!driving) {
    const gndY = meta && heights ? Math.max(0, hAt(camera.position.x, camera.position.z) * exag) : 0;
    const camClear = Math.max(5, camera.position.y - gndY);
    const wantNear = cineOn ? 0.75 : Math.min(280, Math.max(4, camClear * 0.065));
    const wantFar = cineOn ? 18000 : Math.min(48000, Math.max(24000, camClear * 9.5));
    if (Math.abs(camera.near - wantNear) > wantNear * 0.08 || Math.abs(camera.far - wantFar) > 1500) {
      camera.near = wantNear; camera.far = wantFar; camera.updateProjectionMatrix();
    }
  }
  // Keep main camera world position synced into foliage TSL uniforms every frame so shadow passes
  // never misread the sun shadow camera as the LOD viewer position!
  if (tslRegionCtx) {
    (tslRegionCtx.foliage.uCam.value as THREE.Vector3).copy(camera.position);
  }
  let shadowStride = mapMode ? 6 : sun.intensity < 0.08 ? 90 : tierCfg.shadowStride;
  {
    const ft = driving ? driving.pos : (dbgCam ? dbgCam.pos : controls.target);
    const groundCam = !mapMode && (!!driving || !!dbgCam || camera.position.distanceToSquared(ft) < 320 * 320);
    if (camera.position.distanceToSquared(ft) >= 900 * 900) shadowStride = 4;
    if (csm) {
      sun.target.position.copy(ft);
      sun.position.set(ft.x + sunDir.x * 3000, ft.y + sunDir.y * 3000, ft.z + sunDir.z * 3000);
      sun.target.updateMatrixWorld();
      if (!mapMode) {
        camera.updateMatrixWorld();
        if (
          Math.abs(camera.near - lastCsmNear) > 0.05 ||
          Math.abs(camera.far - lastCsmFar) > 50 ||
          Math.abs(camera.aspect - lastCsmAspect) > 0.005
        ) {
          lastCsmNear = camera.near; lastCsmFar = camera.far; lastCsmAspect = camera.aspect;
          csm.updateFrustums();
        }
        csm.lightDirection.copy(sunDir).negate();
        csm.update();
        for (let i = 0; i < csm.lights.length; i++) { const l = csm.lights[i]; l.intensity = sun.intensity; l.color.copy(sun.color); l.castShadow = csmCast[i]; }        // constant: flipping it recompiles every shader
        csmSweep();
      }
    } else if (sunShadows) {
      sunShadows.update({
        focus: ft,
        sunDir,
        tightMode: groundCam,
        overviewHalfExtent: 380,
      });
      sun.castShadow = true;
    } else {
      // Legacy WebGL single-shadow fallback (forward-biased tight frustum via Playkit helper when initialized lazily)
      sunShadows = new PlaykitSunShadowController(
        sun as unknown as THREE_GPU.DirectionalLight,
        camera as unknown as THREE_GPU.PerspectiveCamera,
        {
          tier: perfTier,
          useWebGpu: false,
          enableWebGpuCsm: false,
          tightHalfExtent: { high: 96, mid: 78, low: 56 },
          forwardBias: 0.42,
        },
      );
      sunShadows.update({ focus: ft, sunDir, tightMode: groundCam, overviewHalfExtent: 380 });
      sun.castShadow = true;
    }
  }
  const sh = terrainMat?.userData.shader;
  if (sh) sh.uniforms.uCam.value.copy(camera.position);
  if (dbgCam) { camera.position.copy(dbgCam.pos); camera.lookAt(dbgCam.at); camera.updateMatrixWorld(); }
  else if (xrayCam) xrayCamera();
  if (cinePass) {
    const u = cinePass.uniforms;
    u.uTime.value = ((Number.isFinite(u.uTime.value) ? u.uTime.value : 0) + dt) % 100;
    u.uAspect.value = Math.max(0.25, innerWidth / Math.max(1, innerHeight));
    const kmh = driving && !replay.active && Number.isFinite(driving.ps.speedMps) ? Math.abs(driving.ps.speedMps) : 0;
    const prevSpeed = Number.isFinite(u.uSpeed.value) ? u.uSpeed.value : 0;
    u.uSpeed.value = prevSpeed + (speedFeel(kmh).fx - prevSpeed) * Math.min(1, dt * 4);   // (kmh holds m/s: speedFeel takes m/s)
    // where the sun is on screen, and how much of it is there to shine through (a low sun in a clear sky; none under overcast or at night)
    const sv = tmpSun.copy(camera.position).addScaledVector(sunDir, 20000).project(camera);
    const svFinite = Number.isFinite(sv.x) && Number.isFinite(sv.y) && Number.isFinite(sv.z);
    const w = wx.cur, nk = curTod.nightK;
    const vis = svFinite && sv.z < 1 ? 1 : 0;
    const clear = Math.max(0, 1 - w.cloudDark * 1.4) * Math.max(0, 1 - w.fogGrey * 0.8);
    if (svFinite) u.uSun.value.set(Math.max(-2, Math.min(3, sv.x * 0.5 + 0.5)), Math.max(-2, Math.min(3, sv.y * 0.5 + 0.5)));
    else u.uSun.value.set(0.5, 0.8);
    const prevShaft = Number.isFinite(u.uShaft.value) ? u.uShaft.value : 0;
    const targetShaft = vis * clear * (1 - nk) * (mapMode ? 0 : 0.74);
    u.uShaft.value = Number.isFinite(targetShaft) ? prevShaft + (targetShaft - prevShaft) * Math.min(1, dt * 3) : 0;
    u.uHasSkyMask.value = aoPass?.aoOn ? 1 : 0;
    (u.uSunCol.value as THREE.Color).copy(sun.color);
  }
  // Update Playkit unified SH9 GI probes, district LocalLookVolumes, clustered streetlamps/tunnels & real 3D car headlights
  {
    const nk = curTod.nightK;
    const wDim = Math.min(1, wx.cur.cloudDark * 0.68 + wx.cur.rain * 0.42);
    const recorded = replay.active ? replay.currentSample : undefined;
    const focus = driving ? (recorded ? driving.car.position : driving.pos) : controls.target;
    const yaw = recorded?.yaw ?? driving?.yaw ?? 0;
    // Remove last frame's baked multiplier BEFORE the live probe controller lerps.
    // Otherwise the previous canyon darkening compounds on every frame.
    if (probeGrids.count || streetBounce) {
      const u = apexLighting.uniforms;
      const colors = [u.uPkGiUpper.value, u.uPkGiLower.value, u.uPkGiHorizon.value];
      for (let i = 0; i < 3; i++) {
        const st = pgState[i];
        if (st.has && colors[i].equals(st.wrote)) colors[i].copy(st.base);
      }
    }
    apexLighting.update(dt, camera, focus, nk, wDim, sunDir, mapMode);
    stepProbeGrids(dt, focus);
    const interior = apexLighting.controller.fogMod.interiorMix;
    exposureGain = shotExposure.step(dt, interior, pgState[0].ratio.g,
      adaptLight && !!driving && !photo.active && !mapMode && apexLighting.controller.enabled,
      replay.active && replay.cameraCut);
    renderer.toneMappingExposure *= exposureGain * (replay.active ? replay.exposureBias : 1);   // the replay's action cam: its auto exposure lags
    // in a tunnel: no sky fill under the rock (sky light and IBL turned down with the camera's depth inside), and the eye opens slowly going in (the
    // portal ahead blows out) and closes fast coming out. The tunnels' own materials take the daylight at their portals from one uniform.
    {
      const tunK = mapMode ? 0 : tunnelDepth(camera.position.x, camera.position.y, camera.position.z);
      tunnelDaylight.value = Math.max(0.03, (1 - nk) * (0.4 + 0.6 * Math.min(1, wx.cur.sun)));
      if (tunK > 0) { scene.environmentIntensity *= 1 - 0.85 * tunK; hemi.intensity *= 1 - 0.8 * tunK; }
      const tunGain = tunnelEye.step(dt, tunK, replay.active && replay.cameraCut);
      renderer.toneMappingExposure *= tunGain; exposureGain *= tunGain;
      updateTunnels(dt, camera.position);
    }
    const duskK = Math.max(0, Math.min(1, (0.24 - sunDir.y) * 2.6));
    const hlStrength = recorded ? Math.max(0.2, recorded.wetNight, interior)
      : Math.min(1, Math.max(nk * 1.15, duskK * 0.85, wx.cur.wet * 0.72, interior, tunnelEye.stops / 1.35));
    const hlOn = !!driving && !mapMode && (recorded
      ? !!(recorded.flags & REPLAY_FLAG_HEADLIGHTS) || recorded.wetNight > 0.25
      : hlStrength > 0.12);
    setHeadBeamDarkness(Math.max(nk * 1.2, duskK * 0.6, interior * 0.7, wx.cur.cloudDark * 0.3));   // every car's beam scatter: lost against daylight
    const brkAmt = recorded?.brake ?? (driving && (keys.has('Space') || keys.has('KeyS') || keys.has('ArrowDown')) ? 0.9 : 0);
    apexLighting.updateVehicleLights(!!driving && !mapMode, focus, yaw, hlOn, brkAmt);
    if (hlOn && driving) {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const cyBase = Number.isFinite(driving.car.position.y) ? driving.car.position.y : focus.y;
      if (tslRegionCtx) {
        (tslRegionCtx.shared.uHlPos.value as THREE.Vector3).set(focus.x + fx * 2.15, cyBase + 0.96, focus.z + fz * 2.15);
        (tslRegionCtx.shared.uHlDir.value as THREE.Vector3).set(fx, -0.055, fz).normalize();
        tslRegionCtx.shared.uHlPower.value = hlStrength;
      }
      if (playerHeadlightSpot && playerHeadlightNear) {
        playerHeadlightSpot.position.set(focus.x + fx * 2.15, cyBase + 0.94, focus.z + fz * 2.15);
        playerHeadlightSpot.target.position.set(focus.x + fx * 30.0, cyBase + 0.05, focus.z + fz * 30.0);
        playerHeadlightSpot.target.updateMatrixWorld();
        playerHeadlightSpot.intensity = hlStrength * 240;
        playerHeadlightNear.position.set(focus.x + fx * 8.5, cyBase + 1.35, focus.z + fz * 8.5);
        playerHeadlightNear.intensity = hlStrength * 44;
      }
    } else {
      if (tslRegionCtx) tslRegionCtx.shared.uHlPower.value = 0;
      if (playerHeadlightSpot) playerHeadlightSpot.intensity = 0;
      if (playerHeadlightNear) playerHeadlightNear.intensity = 0;
    }
  }
  if (aoPass) {
    // 60 FPS map overview mode: disable full-screen AO/atmosphere pass completely while on the high map!
    aoPass.enabled = !mapMode;
    if (!mapMode) {
      // the atmosphere (ao.ts): dual-layer Rayleigh aerial perspective + coastal/valley mist + Mie sun scatter + optional real-time cinematic optical DOF
      const f = aoPass.fog, w = wx.cur;
      const nk = curTod.nightK;
      const fm = apexLighting.controller.fogMod;
      aoPass.aoOn = tierCfg.aoEnabled;
      f.on = true;
      f.density = 0.000165 * (1 + w.fogGrey * 4.5 + w.rain * 1.4) * fm.densityMul * (cineOn ? 0.48 : 1.0);
      f.falloff = 1 / 410;
      if (scene.fog instanceof THREE.Fog) {
        f.color.copy(scene.fog.color);
        if (fm.tintWeight > 0.002) f.color.lerp(fm.tintColor, fm.tintWeight);
      }
      f.sunColor.copy(sun.color).multiplyScalar(Math.min(1.75, 0.38 + sun.intensity * 0.50));
      f.sunDir.copy(sunDir);
      aoPass.mistBoost = Math.min(1, curTod.mistBoost + w.rain * 0.45 + w.fogGrey * 0.70);
      aoPass.contactShadow = Math.max(0, (1 - w.cloudDark * 1.15) * (1 - nk)) * 0.88;
      aoPass.blur = !photo.active && driving ? (replay.active ? 0.4 : 0.36 + 0.3 * speedFeel(Math.abs(driving.ps.speedMps)).fx) : 0;   // camera motion blur (ao.ts), opening up with speed
      if (replay.active && replay.cameraCut) aoPass.cut = true;                                // a replay cut: no blur from the last shot's camera
      const wantDof = dofEnabled && !photo.active && perfTier !== 'low';
      const replayFocus = replay.active && driving ? camera.position.distanceTo(driving.car.position) : 0;
      aoPass.dof.strength = wantDof ? (replay.active ? 0.5 : cineOn ? 0.46 : driving ? 0.30 : 0.22) : 0;
      aoPass.dof.focus = replay.active && driving ? replayFocus : driving ? (driving.camView >= 3 ? 30 : 10.5) : 26.0;
      aoPass.dof.farStart = replay.active ? replayFocus * 1.9 + 6 : cineOn ? 95 : driving ? 90 : 190;
    }
  }
  if (bloomPass) bloomPass.enabled = !mapMode;
  if (webgpuPost && perfTier === 'high' && HERO.fog) {
    // WebGPU height fog: the same density, falloff and colour as the WebGL atmosphere pass above, so both renderers haze alike
    const w = wx.cur, fm = apexLighting.controller.fogMod;
    _apFogCol.copy(scene.fog instanceof THREE.Fog ? scene.fog.color : skyFog);
    if (fm.tintWeight > 0.002) _apFogCol.lerp(fm.tintColor, fm.tintWeight);
    _apSunCol.copy(sun.color).multiplyScalar(Math.min(1.75, 0.38 + sun.intensity * 0.5) * 0.6);
    webgpuPost.setAerial({ density: mapMode ? 0 : 0.000165 * (1 + w.fogGrey * 4.5 + w.rain * 1.4) * fm.densityMul * (cineOn ? 0.48 : 1.0), falloff: 1 / 410, color: _apFogCol, sunColor: _apSunCol, sunDir });
  }
  {
    // water on the glass, every view: the chase / hood lens, the windscreen from the Dash and Driver seats, and the replay cameras.
    // The wind is taken across the view (it drives drops sideways) and into it (a head wind drives more rain at the glass).
    lensSplashCd = Math.max(0, lensSplashCd - dt);
    const me = camera.matrixWorld.elements;
    const rx = me[0], rz = me[2], fx = -me[8], fz = -me[10];
    const rl = Math.hypot(rx, rz) || 1, fl = Math.hypot(fx, fz) || 1;
    const underCover = !!driving && ((!!cliffTunnelNear && cliffTunnelNear(camera.position.x, camera.position.z, 14)) || inTunnelTube(camera.position.x, camera.position.z));
    const view = driving?.camView ?? 0;
    lensRain.update({
      dt: replay.active && replay.paused ? 0 : dt, rain: wx.cur.rain,
      speed: replay.active ? Math.max(0, replay.currentSample?.speed ?? 0) : Math.max(0, driving?.ps.forwardSpeed ?? 0),
      crossWind: (wx.windVec.x * rx + wx.windVec.y * rz) / rl,
      headWind: -(wx.windVec.x * fx + wx.windVec.y * fz) / fl,
      gust: wx.gust,
      exposed: !mapMode && !!driving && !walker.active && !photo.active && !underCover,
      mode: !replay.active && (view === 3 || view === 4) ? 'windscreen' : 'lens',
      aspect: innerWidth / Math.max(1, innerHeight),
    });
  }
  socialHud.setDrivingMode(!mapMode && !!driving && !photo.active);
  if (USE_WEBGPU && webgpuLighting) {
    (webgpuLighting.uniforms.uGiUpper.value as THREE.Color).copy(apexLighting.uniforms.uPkGiUpper.value);
    (webgpuLighting.uniforms.uGiLower.value as THREE.Color).copy(apexLighting.uniforms.uPkGiLower.value);
    const bounce = webgpuLighting.uniforms.directional;
    if (bounce) {
      bounce.horizon.value.copy(apexLighting.uniforms.uPkGiHorizon.value);
      bounce.direction.value.copy(apexLighting.uniforms.uPkGiBounceDir.value);
      bounce.weight.value = apexLighting.controller.enabled ? apexLighting.uniforms.uPkGiStrength.value / 0.22 : 0;
    }
    webgpuLighting.uniforms.uGiInteriorMix.value = apexLighting.uniforms.uPkGiInteriorMix.value;
    webgpuLighting.uniforms.uDetailStrength.value = apexLighting.controller.enabled ? 1.0 : 0.0;
  }
  if (USE_WEBGPU && apexPostStage) {
    const kmh = driving && !replay.active && Number.isFinite(driving.ps.speedMps) ? Math.abs(driving.ps.speedMps) : 0;
    const speed01 = speedFeel(kmh).fx;                                                    // (kmh holds m/s: speedFeel takes m/s)
    const w = wx.cur;
    const fm = apexLighting.controller.fogMod;
    const fogC = scene.fog instanceof THREE.Fog ? scene.fog.color.clone() : skyFog.clone();
    if (fm.tintWeight > 0.002) fogC.lerp(fm.tintColor, fm.tintWeight);
    const wantDof = dofEnabled && !photo.active && perfTier !== 'low' && !mapMode;
    apexPostStage.update({
      dt,
      speed01: mapMode ? 0 : speed01,
      streak: mapMode || replay.active ? 0 : speedFeel(kmh, driving?.camView ?? 0).streak,
      aspect: Math.max(0.25, innerWidth / Math.max(1, innerHeight)),
      lens: webgpuActiveLens,
      lensRain: !mapMode ? lensRain : null,
      lensDirt: !mapMode && sfxRig ? sfxRig.lens : null,
      barrel: replay.active ? replay.lensBarrel : 0,                                       // the replay's action cam fisheye (0 = off)
      hazeOn: !mapMode,
      hazeDensity: 0.000135 * (1 + w.fogGrey * 2.0 + w.rain * 0.65) * fm.densityMul * (cineOn ? 0.48 : 1.0) * (hazeLook === 'cine' ? 7 : 1),
      // cine: haze from 140 m (the racing corridor stays crisp), about 38% at 2 km and 65% at 5 km on a clear day, warmed toward the sun colour
      hazeStart: hazeLook === 'cine' ? 140 : 380,
      hazeCap: hazeLook === 'cine' ? 0.80 * (1 - curTod.nightK * 0.35) : 0.38,
      hazeSun: hazeLook === 'cine' ? 0.10 * (1 - curTod.nightK) * (1 - w.cloudDark) : 0,
      mistBoost: Math.min(1, curTod.mistBoost + w.rain * 0.45 + w.fogGrey * 0.70),
      fogColor: fogC,
      sunColor: sun.color,
      ...postFocus(wantDof),
      camNear: camera.near,
      camFar: camera.far,
      invWidth: 1 / Math.max(1, Math.round(renderer.domElement.width * (perfTier === 'high' && !fastHigh ? 1.0 : Math.max(0.72, Math.min(1.0, renderScale))))),
      invHeight: 1 / Math.max(1, Math.round(renderer.domElement.height * (perfTier === 'high' && !fastHigh ? 1.0 : Math.max(0.72, Math.min(1.0, renderScale))))),
      sharpness: mapMode ? 0.20 : 0.32 + 0.14 * THREE.MathUtils.smoothstep(1 - renderScale, 0, 0.35),
      vibrance: perfTier === 'high' && HERO.grade ? 0 : 0.065,     // hero grade: no vibrance push (the reference is low-saturation)
    });
  }
  postCut = false;
  const gradeActive = !!gradePass?.active;
  if (gradePass) gradePass.enabled = gradeActive;
  if (outputPass) outputPass.enabled = gradeActive;
  if (!Number.isFinite(renderer.toneMappingExposure) || renderer.toneMappingExposure <= 0.05) renderer.toneMappingExposure = 1.08;
  if (cinePass) {
    cinePass.uniforms.uToneMap.value = gradeActive ? 0 : 1;
    cinePass.uniforms.uExposure.value = renderer.toneMappingExposure;
  }
  if (aaPass && 'uniforms' in aaPass && aaPass.uniforms?.uInvRes) {
    const aw = Math.max(1, composer?.renderTarget2.width ?? Math.floor(innerWidth * renderer.getPixelRatio()));
    const ah = Math.max(1, composer?.renderTarget2.height ?? Math.floor(innerHeight * renderer.getPixelRatio()));
    aaPass.uniforms.uInvRes.value.set(1 / aw, 1 / ah);
  }
  const __t2 = performance.now();
  // Throttle live car cubemap probe (and disable on WebGPU mid/low iGPUs where CubeCamera target switches trigger ~200 ms WGSL pipeline/draw hitches; cars reflect crisp scene.environment PMREM instead!)
  const probeStride = (fastHigh || TV_MODE || perfTier !== 'high' || IS_INTEL_IGPU) ? 24 : 6;
  // replay cameras: a face every frame (every other frame below high tier) around the replayed car, so body and glass reflect where it is now.
  // On WebGPU the probe exists only for the replay; on exit the cars go back to the scene environment.
  syncPlayerShot(replay.active || bIntro?.active || driveIntro?.active || (gridCuts && (driving?.lock ?? 0) > 0.62) ? driving?.car : undefined);
  if (replay.active !== replayHeroOn) { replayHeroOn = replay.active; setReplayHeroCars(replayHeroOn); }
  // WebGPU: the probe's pipelines compile in the background while driving (mid/high; re-warmed every ~20 s as districts stream in), and a replay
  // uses the probe once they are ready; low tier (iGPUs) keeps the sky environment in replays too
  const gpuProbeTier = !USE_WEBGPU || (perfTier !== 'low' && (!fastHigh || liveProbeForce));
  // live driving on the high tier (a discrete GPU with proven 60 FPS headroom, not an iGPU or TV):
  // the car reflects where it is, not a fixed sky — gated on govAvgMs in browsers so an extra scene render never drags FPS down!
  const hasSecondaryPassHeadroom = liveProbeForce || govAvgMs <= 16.5;
  const liveProbeTier = USE_WEBGPU && liveProbeOn && perfTier === 'high' && !IS_INTEL_IGPU && (!fastHigh || liveProbeForce) && !TV_MODE && hasSecondaryPassHeadroom;
  // warm-up: on the high tier as soon as a drive starts (the live probe waits for it), else every ~20 s for the replay
  if (carProbe && USE_WEBGPU && gpuProbeTier && PROBE_WARM && driving && !mapMode && (frameNo % 1200 === 300 || (replay.active && !carProbe.ready) || (liveProbeTier && !carProbe.ready))) carProbe.warm(renderer, scene, probePos.set(driving.car.position.x, driving.car.position.y + 1.1, driving.car.position.z), !replay.active);
  const replayProbe = replay.active && !!driving && !mapMode && gpuProbeTier && (!USE_WEBGPU || !PROBE_WARM || !!carProbe?.ready);
  const liveProbe = liveProbeTier && !replay.active && !!driving && !mapMode && (!PROBE_WARM || !!carProbe?.ready);
  const probeOn = replayProbe || liveProbe;
  if (carProbe && USE_WEBGPU && carProbe.active !== probeOn) {
    carProbe.active = probeOn;
    if (!probeOn) { carProbe.release(driving?.car ?? scene, 0.85); carProbe.release(aiGroup, 0.85); carProbe.release(trafficGroup, 0.78); }
  }
  // the replay probe's rate by tier: every frame on high (the RTX desktops), every other on mid, every 4th on low (an iGPU: a face is a scene render)
  // live (high tier): a face every 3rd frame, so a new environment every 18 frames (3.3 Hz at 60 fps): the frame is CPU-bound on render submission,
  // and a face is one more scene submission
  const probeEvery = replayProbe ? (perfTier === 'high' ? 1 : perfTier === 'mid' ? 2 : 4) : liveProbe ? 3 : probeStride;
  if (carProbe && (probeOn || !USE_WEBGPU) && driving && !mapMode && (frameNo % probeEvery) === 0) {
    // the trees stay in a replay capture (instanced, a few draws): under a canopy the paint should show leaves, not open sky
    const hideList: THREE.Object3D[] = probeOn && perfTier !== 'low' ? [driving.car, spray.points, dust.points, aiGroup, trafficGroup, roofGroup] : [driving.car, spray.points, dust.points, forestGroup, scapeGroup, aiGroup, trafficGroup, roofGroup];
    if (liveProbe) hideList.push(furnitureGroup);                                    // live: poles, fences and signs (thousands of draws) are specks in a 128 px cube
    if (simLayer?.group) hideList.push(simLayer.group);
    if (vegetation?.group) hideList.push(vegetation.group);
    if (grassField?.group) hideList.push(grassField.group);
    const probeAt = replay.active ? driving.car.position : driving.pos;               // the replayed car, not where the live one was parked
    if (withSceneMatrices(frameNo > 2 ? 'skip' : 'once', () => carProbe!.step(renderer, scene, probePos.set(probeAt.x, driving!.car.position.y + 1.1, probeAt.z), hideList))) {
      carProbe.apply(driving.car, 0.85);
      carProbe.apply(aiGroup, 0.85);
      carProbe.apply(trafficGroup, 0.78);
    }
  }
  if (!mapMode) {
    const firstDriveFrame = showcaseCut || !(window as unknown as { __didDriveCull?: boolean }).__didDriveCull;
    (window as unknown as { __didDriveCull?: boolean }).__didDriveCull = true;
    const baseCityView = tierCfg.cityViewDist;
    const baseCullView = tierCfg.cullViewDist;
    cityVisibility.viewDist = cineOn ? Math.max(baseCityView, 1850) : baseCityView;
    cityVisibility.shadowDist = tierCfg.cityShadowDist;
    const activeShadowLights = csm
      ? csm.lights
      : sunShadows
        ? (sunShadows.shadowLights as unknown as THREE.DirectionalLight[])
        : [sun];
    cityVisibility.update(camera, activeShadowLights, firstDriveFrame ? 0 : frameNo % 3, firstDriveFrame ? 1 : 3);
    if (cityBatches) { cityBatches.viewDist = cityVisibility.viewDist; cityBatches.shadowDist = cityVisibility.shadowDist; cityBatches.update(camera.position, frameNo % 3, 3); }
    if (cityCellBatches) { cityCellBatches.update(camera, cityVisibility.viewDist, cityVisibility.shadowDist); }
    spatialCuller.update(camera, renderer, false, baseCullView, tierCfg.cullShadowDist, shadowStride, sun);
    if (sunShadows?.csmNode && sun.shadow.needsUpdate) {
      sunShadows.requestUpdate(firstDriveFrame);
    }
  }
  furnitureFreeze?.step(now);
  stepStaticFreeze(now);
  const __t3 = performance.now();
  frameProfiler.context = { mode: mapMode ? 'map' : driving ? 'drive' : 'review', weather: wx.name, camera: camera.position.toArray().map((v) => Math.round(v)) };
  // Update Downtown architectural building lighting waves, live LED marquee banners & live 3D race broadcast video walls!
  if (signatureTowers && !mapMode && signatureTowers.group.visible) {
    signatureTowers.update(curTod.nightK);
  }
  if (cityBroadcastLights && !mapMode && cityBroadcastLights.group.visible) {
    const nearDowntown = (driving?.circuitId === 'ironport_grand_circuit')
      || Math.hypot(camera.position.x - 5550, camera.position.z - 950) < 1750;
    if (nearDowntown) {
      const meRacer = competition?.racers.find((r) => r.isPlayer);
      const totalCars = competition?.racers.length ?? 6;
      const lapTot = driving && CLOSED_CIRCUITS.has(driving.circuitId) ? 3 : 1;
      const lapCur = Math.min(lapTot, Math.max(1, (meRacer?.lap ?? 0) + 1));
      const elapsedRace = raceClockStart > 0 ? Math.max(0, driveClock - raceClockStart) : 0;
      const lb: BroadcastLeaderEntry[] = competition?.racers?.length
        ? [...competition.racers]
            .sort((a, b) => a.position - b.position)
            .slice(0, 4)
            .map((r) => ({
              pos: r.position,
              name: r.isPlayer ? 'YOU · APEX GT' : r.driverName.toUpperCase(),
              gap: r.position === 1 ? 'LEADER' : `+${Math.max(0, r.gapToLeaderSec).toFixed(2)}s`,
              isPlayer: r.isPlayer,
            }))
        : [
            { pos: 1, name: 'YOU · KESTREL GT-R', gap: 'LEADER', isPlayer: true },
            { pos: 2, name: 'V. ROSSI · AURELIA', gap: '+0.42s', isPlayer: false },
            { pos: 3, name: 'K. TAKAHASHI · APEX', gap: '+1.18s', isPlayer: false },
          ];
      const psNow = driving?.ps;
      const spdMps = psNow && Number.isFinite(psNow.speedMps) ? Math.abs(psNow.speedMps) : 0;
      const gNow = psNow ? (psNow.forwardSpeed < -0.5 ? 'R' : psNow.gear <= 0 ? 'N' : String(psNow.gear)) : 'N';
      const rpm01 = psNow && Number.isFinite(psNow.rpm) ? Math.max(0.08, Math.min(1, psNow.rpm / 8200)) : 0.16;
      const flagText = !driving ? 'APEX LIVE' : driving.lock > 0 ? 'GRID HOLD' : lapCur >= lapTot ? 'FINAL LAP' : 'GREEN FLAG';
      cityBroadcastLights.update(dt, now, {
        active: !!driving,
        circuitName: driving && driving.circuitId !== 'free' ? (meta.circuits[driving.circuitId]?.name ?? 'Ironport Grand Circuit') : 'Ironport Grand Circuit',
        lapText: `LAP ${lapCur}/${lapTot}`,
        raceTimeText: fmtT(elapsedRace),
        speedKmh: spdMps * 3.6,
        gearLabel: gNow,
        rpm01,
        posText: meRacer ? `POS ${meRacer.position}/${totalCars}` : 'FREE ROAM',
        flagText,
        nightK: curTod.nightK,
        playerPos: driving ? driving.pos : null,
        playerYaw: driving ? driving.yaw : 0,
        playerSpeedMps: spdMps,
        leaderboard: lb,
      });
      // Capture throttled 320x180 live 3D broadcast footage of the race on desktop when frame headroom allows
      // (skipping this extra offscreen 3D scene pass on mobile TBDR or loaded browsers keeps 60 FPS locked while preserving LED leaderboards!)
      if (!droneHigh && !mobileProfile.isMobile && hasSecondaryPassHeadroom) {
        cityBroadcastLights.renderBroadcastFeed(
          renderer,
          scene,
          [
            vegetation?.group, grassField?.group, forestGroup, wildlifeWorld?.group, trackKit?.group,
            spray.points, dust.points, scapeGroup, roofGroup, harborGroup, zoneGroup,
            simLayer?.group, parked?.group, parkingLots?.group, townWalks?.group, refDress?.group,
            lineMesh,                                                         // the racing-line arrows are the player's HUD, not part of the world: never on the TV feed
          ],
          false,
        );
      }
    }
  }
  const mineUndo = saltMineRt?.underground ? saltMineRt.dimWorld(sun, hemi, scene) : null;   // under ground the sun and the sky stay up top
  const __r0 = performance.now();
  frameProfiler.beginRender();
  atmosphere?.update(scene, camera, sunDir, sun.color, wx.cur.fogGrey, wx.cur.sun, curTod.nightK, mapMode, now);
  if (countryScenes?.mist) {                                                    // creek mist: wisps on a clear day, a blanket in fog and overcast
    const m = countryScenes.mist.material as THREE.MeshLambertMaterial;
    m.opacity = THREE.MathUtils.clamp(0.05 + wx.cur.fogGrey * 0.32, 0, 0.32) * (1 - curTod.nightK * 0.5);   // per sheet: up to three stack round the bridge
    countryScenes.mist.visible = !mapMode && m.opacity > 0.02;
  }
  countryScenes?.setNight(curTod.nightK);                                       // the delineators' reflectors (WebGL; on WebGPU the headlights light them)
  if (USE_WEBGPU) {
    const wAny = window as unknown as { __webgpuErrLogged?: boolean; __webgpuPostDisabled?: boolean };
    try {
      stepCsmNode();
      if (webgpuPost && fxOn && !mapMode && !wAny.__webgpuPostDisabled) {
        withSceneMatrices('once', () => webgpuPost!.render());
      } else {
        withSceneMatrices('once', () => renderer.render(scene, camera));
      }
    } catch (err) {
      if (!wAny.__webgpuErrLogged) {
        wAny.__webgpuErrLogged = true;
        console.error('[apex-webgpu] frame render error:', err instanceof Error ? (err.stack || err.message) : err);
        sanitizeObjectForWebGPU(scene);
      }
      resetRendererAfterThrow();
      if (webgpuPost && fxOn && !mapMode && !wAny.__webgpuPostDisabled) {
        wAny.__webgpuPostDisabled = true;
        console.warn('[apex-webgpu] post pipeline failed; falling back to direct WebGPU render');
        try { renderer.render(scene, camera); } catch { resetRendererAfterThrow(); }
      }
    }
  } else if (composer && fxOn) {
    // Always align ping-pong so RenderPass writes renderTarget2 (with depthTexture) even after tier/AA pass toggles
    composer.readBuffer = composer.renderTarget2;
    composer.writeBuffer = composer.renderTarget1;
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
  if (mapMode && USE_WEBGPU) watchMenuQueue();
  desktopUltraSync?.pushFrame(dt);
  blackGuard.check();
  mineUndo?.();
  frameProfiler.end();
  {
    const __e = performance.now();
    if (driving && !mapMode) {
      lat.sec.render += __e - __r0; lat.sec.n++;
      if (lat.changeAt) { lat.samples.push(__e - lat.changeAt); if (lat.samples.length > 240) lat.samples.shift(); }
    }
    lat.changeAt = 0;
  }
  {
    const __t4 = performance.now();
    const q = ((window as any).__seg ??= { sim: [], mid: [], city: [], render: [] });
    q.sim.push(__t1 - __t0); q.mid.push(__t2 - __t1); q.city.push(__t3 - __t2); q.render.push(__t4 - __t3);
    if (q.sim.length > 600) for (const k in q) q[k].shift();
    if (mobileProfile.isAndroidApp && driving && (frameNo & 7) === 0) {
      PlajahAndroidRuntimeBridge.reportFrameDurationNs((__t4 - __t0) * 1_000_000);
    }
  }
  if (meta && heights && now - lastHudMs > 100) {
    lastHudMs = now;
    const e = hAt(camera.position.x, camera.position.z);
    hud.innerHTML = `camera ${Math.round(camera.position.x)}, ${Math.round(camera.position.z)}<br>alt over ground ${Math.round(camera.position.y - e * exag)} m<br>ground ${e.toFixed(0)} m above lake`;
  }
  keys.endFrame(now);                                                                 // this frame has read its keys: retire the presses it covered
  requestAnimationFrame(frame);
}
// dev benchmark: renders n frames from a fixed camera with the real per-frame culling and post chain, and forces the GPU to finish each one
// (a 1-pixel read-back), so the times are true frame costs even when the page is in the background (no requestAnimationFrame). Returns ms stats.
(window as unknown as { __bench: unknown }).__bench = (n: number, pos: number[], at: number[], plain = false) => {
  camera.position.set(pos[0], pos[1], pos[2]); camera.lookAt(at[0], at[1], at[2]); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const gl = !USE_WEBGPU ? renderer.getContext() : null, px = new Uint8Array(4), t: number[] = [], cull: number[] = [], veg: number[] = [], rend: number[] = [];
  const auto = renderer.info.autoReset; renderer.info.autoReset = false;
  const wasMap = mapMode; if (wasMap) setMapMode(false);                       // measure the game as it is played, not the overview map (which shows everything)
  let calls = 0, tris = 0;
  const warm = 12;                                                               // let vegetation and streaming settle after the camera jump
  for (let i = 0; i < n + warm; i++) {
    renderer.info.reset();
    const t0 = performance.now();
    cullPlaces(performance.now() + i * 1000);
    if (vegetation) vegetation.update(0.016, camera.position);
    if (grassField) grassField.update(0.016, camera.position);
    for (const tf of treeFields) tf.update(0.016, camera.position);
    const t1 = performance.now();
    cityVisibility.viewDist = tierCfg.cityViewDist; cityVisibility.shadowDist = tierCfg.cityShadowDist;
    cityVisibility.update(camera, csm ? csm.lights : [sun], i % 3, 3);
    if (cityBatches) { cityBatches.viewDist = cityVisibility.viewDist; cityBatches.shadowDist = cityVisibility.shadowDist; cityBatches.update(camera.position, i % 3, 3); }
    if (cityCellBatches) { cityCellBatches.update(camera, cityVisibility.viewDist, cityVisibility.shadowDist); }
    spatialCuller.update(camera, renderer, false, tierCfg.cullViewDist, tierCfg.cullShadowDist, tierCfg.shadowStride);
    if (csm) csm.update();
    const t2 = performance.now();
    if (USE_WEBGPU && webgpuPost && fxOn && !plain) webgpuPost.render();
    else if (composer && fxOn && !plain) composer.render();
    else renderer.render(scene, camera);
    if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t3 = performance.now();
    if (i >= warm) { t.push(t3 - t0); veg.push(t1 - t0); cull.push(t2 - t1); rend.push(t3 - t2); calls = renderer.info.render.calls; tris = renderer.info.render.triangles; }
  }
  renderer.info.autoReset = auto;
  if (wasMap) setMapMode(true);
  const med = (a: number[]): number => { const b = [...a].sort((x, y) => x - y); return +b[b.length >> 1].toFixed(1); };
  const p90 = (a: number[]): number => { const b = [...a].sort((x, y) => x - y); return +b[Math.floor(b.length * 0.9)].toFixed(1); };
  return { median: med(t), p90: p90(t), vegMs: med(veg), cullMs: med(cull), renderMs: med(rend), calls, tris, w: renderer.domElement.width, h: renderer.domElement.height };
};
boot().catch((e) => {
  dismissBootSplash();
  msg.style.display = 'block';
  msg.textContent = 'failed: ' + e;
  console.error(e);
});
requestAnimationFrame(frame);
