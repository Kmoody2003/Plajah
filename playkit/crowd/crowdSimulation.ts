/**
 * crowdSimulation.ts — Plajah Unified Crowd Simulation Engine (`plajah.crowd/1`).
 *
 * Shared deterministic creative & engineering crowd core powering:
 *   • **Plajah Render (Stage 4: Moving Things):** Data-oriented SoA buffers, frustum + screen-coverage
 *     4-tier LOD promotion (`hero_full` -> `skinned_mid` -> `instanced_vat` -> `impostor_far`), and
 *     compact 64-byte WebGPU instance packing (`playkit/render/crowdInstancer.ts`).
 *   • **Argilla 3D Scenes & Shots:** Real-metre obstacle & SDF-field avoidance (`sampleSdf`) with
 *     strict seed + fixed-timestep determinism (`PLAJAH_RENDERER.md` Rule 4) so Fabula video renders
 *     reproduce identical crowd motion on every frame scrub or export.
 *   • **Character Rig & Story / NPC Brain:** Every crowd agent carries an authored `NPC_ARCHETYPE_PRESETS`
 *     or `PlajahCharacterDoc` story profile (`routine`, `socialAttitude`, `talkativeness`, `reactivity`,
 *     `gaitStyle`), firing zero-LLM-latency `evaluateNpcBaseInteraction()` reactions and promoting the
 *     nearest agents seamlessly into full `GameCharacterDirector` actors!
 *
 * Zero Three.js, zero DOM — runs identically in WebGPU/Three runtimes, workers, Node tests, and WinUI.
 */

import {
  buildFrustumPlanes,
  sphereInFrustum,
  type FrustumPlane,
} from '../render/gpuCuller';
import type { Vec3 } from '../physics/core/solverTs';
import type { EmotionId } from '../character/emotionEngine';
import type { GaitStyleId } from '../avatar/avatarPoser';
import {
  NPC_ARCHETYPE_PRESETS,
  evaluateNpcBaseInteraction,
  type NpcArchetypePreset,
  type NpcInteractionEvent,
  type NpcInteractionResponse,
  type NpcRoutineId,
  type NpcSocialAttitude,
} from '../character/characterStoryStudio';
import {
  createDefaultHolisticCharacter,
  type PlajahCharacterDoc,
} from '../character/holisticRig';
import { applyNpcArchetypePreset } from '../character/characterStoryStudio';

export const CROWD_SCHEMA = 'plajah.crowd/1' as const;

export type CrowdFormationPresetId =
  | 'city-promenade'
  | 'market-bazaar'
  | 'race-paddock'
  | 'village-square'
  | 'battle-formation'
  | 'stadium-surge';

export type CrowdAgentState =
  | 0 // idle / conversational pause
  | 1 // walking toward waypoint / flow
  | 2 // brisk / running
  | 3 // cheering / spectating
  | 4 // fleeing / panic scatter
  | 5; // interacting / reacting

export type CrowdLodTier = 0 | 1 | 2 | 3; // 0 = Hero Full, 1 = Skinned Mid, 2 = Instanced VAT, 3 = Far Impostor

export type CrowdWorldEventKind = 'cheer_wave' | 'danger_panic' | 'rally_gather' | 'player_bump' | 'calm_resume';

export interface CrowdObstacle {
  id: string;
  kind: 'circle' | 'box';
  x: number;
  z: number;
  /** Radius for circle obstacles; half-width (X) for box obstacles. */
  radiusOrHalfX: number;
  /** Half-depth (Z) for box obstacles. */
  halfZ?: number;
  /** Optional height in metres (used by Argilla scenes). */
  height?: number;
}

/** Optional Argilla SDF field callback: returns signed distance in metres (> 0 outside solid, <= 0 inside). */
export type CrowdSdfSampler = (x: number, y: number, z: number) => number;

export interface CrowdArchetypeSpec {
  id: string;
  label: string;
  routine: NpcRoutineId;
  socialAttitude: NpcSocialAttitude;
  gaitStyle: GaitStyleId;
  walkSpeedMs: number;
  runSpeedMs: number;
  heightRange: [number, number];
  skinPalette: string[];
  topPalette: string[];
  bottomPalette: string[];
  hairPalette: string[];
  /** Optional full Character Rig document for Hero-tier promotion & NPC dialogue barks. */
  doc?: PlajahCharacterDoc;
}

export interface CrowdFormationPreset {
  id: CrowdFormationPresetId;
  label: string;
  description: string;
  defaultCount: number;
  arenaRadiusM: number;
  flowMode: 'promenade' | 'plaza_hub' | 'paddock_ring' | 'battle_march' | 'stadium_arc';
  archetypeIds: string[];
}

export interface CrowdWorldEvent {
  kind: CrowdWorldEventKind;
  x: number;
  z: number;
  radius: number;
  intensity: number;
  triggeredAtSec: number;
  durationSec: number;
}

export interface CrowdSimConfig {
  seed?: number;
  count: number;
  presetId?: CrowdFormationPresetId;
  arenaRadiusM?: number;
  flowMode?: CrowdFormationPreset['flowMode'];
  archetypes?: CrowdArchetypeSpec[];
  obstacles?: CrowdObstacle[];
  /** Optional keep-clear center radius (e.g. around the hero avatar in Character Rigger). */
  heroClearRadiusM?: number;
  /** Optional Argilla SDF boundary sampler for zero-proxy obstacle collision. */
  sampleSdf?: CrowdSdfSampler;
  /** Max agents promoted to Tier 0 full Character Rig actors around the camera/player. */
  maxHeroPromotions?: number;
}

export interface CrowdPromotedHeroSlot {
  agentIndex: number;
  archetypeId: string;
  position: Vec3;
  yaw: number;
  speed: number;
  phase: number;
  state: CrowdAgentState;
  gaitStyle: GaitStyleId;
  distanceM: number;
  lastReaction?: NpcInteractionResponse;
}

export interface CrowdStepTelemetry {
  totalAgents: number;
  visibleAgents: number;
  culledAgents: number;
  lodCounts: [number, number, number, number]; // [T0 Hero, T1 Mid, T2 Instanced, T3 Far]
  stateCounts: { idle: number; walk: number; run: number; cheer: number; flee: number; interact: number };
  promotedHeroes: CrowdPromotedHeroSlot[];
  stepCpuMs: number;
  simTimeSec: number;
  activeEvent: CrowdWorldEventKind | null;
  recentBark: { agentIndex: number; name: string; line: string; emotion: EmotionId } | null;
}

export interface CrowdExportPackage {
  schema: typeof CROWD_SCHEMA;
  presetId: CrowdFormationPresetId;
  seed: number;
  count: number;
  arenaRadiusM: number;
  flowMode: CrowdFormationPreset['flowMode'];
  archetypes: Array<Omit<CrowdArchetypeSpec, 'doc'> & { characterName?: string }>;
  obstacles: CrowdObstacle[];
  exportedAt: number;
}

export const CROWD_FORMATION_PRESETS: CrowdFormationPreset[] = [
  {
    id: 'city-promenade',
    label: 'City Promenade',
    description: 'Bi-directional urban sidewalks with commuters, café regulars, and friendly greetings.',
    defaultCount: 72,
    arenaRadiusM: 18,
    flowMode: 'promenade',
    archetypeIds: ['city-commuter', 'cafe-regular', 'street-vendor', 'wandering-traveler'],
  },
  {
    id: 'race-paddock',
    label: 'Race Paddock & Fans',
    description: 'Motorsport paddock crew, rivals, and cheering grandstand spectators around the hero car/driver.',
    defaultCount: 110,
    arenaRadiusM: 22,
    flowMode: 'paddock_ring',
    archetypeIds: ['pit-mechanic', 'rival-racer', 'city-commuter', 'street-vendor'],
  },
  {
    id: 'market-bazaar',
    label: 'Market Bazaar',
    description: 'Bustling plaza clusters around merchants, scholars, and curious travelers.',
    defaultCount: 90,
    arenaRadiusM: 16,
    flowMode: 'plaza_hub',
    archetypeIds: ['street-vendor', 'wandering-traveler', 'lore-archivist', 'cafe-regular'],
  },
  {
    id: 'village-square',
    label: 'Village & Citadel Square',
    description: 'Patrolling gate sentinels, artisans, archivists, and townsfolk across medieval/fantasy streets.',
    defaultCount: 84,
    arenaRadiusM: 20,
    flowMode: 'plaza_hub',
    archetypeIds: ['village-guard', 'street-vendor', 'lore-archivist', 'wandering-traveler'],
  },
  {
    id: 'battle-formation',
    label: 'Battle / Army Vanguard',
    description: 'Coordinated flanking ranks advancing together with tight formation spacing and high reactivity.',
    defaultCount: 180,
    arenaRadiusM: 28,
    flowMode: 'battle_march',
    archetypeIds: ['village-guard', 'rival-racer', 'pit-mechanic'],
  },
  {
    id: 'stadium-surge',
    label: 'Stadium Crowd (400+)',
    description: 'High-density amphitheater / arena crowd engineered to benchmark GPU instancing & wave cheers.',
    defaultCount: 400,
    arenaRadiusM: 34,
    flowMode: 'stadium_arc',
    archetypeIds: ['city-commuter', 'cafe-regular', 'pit-mechanic', 'street-vendor', 'rival-racer'],
  },
];

const DEFAULT_SKINS = ['#f2d2be', '#dfb191', '#c68d68', '#a66c49', '#834e32', '#5b3320', '#3d2216'];
const DEFAULT_HAIR = ['#181412', '#2c1f18', '#4f3524', '#7a5738', '#a88456', '#722c20', '#969490'];

const PALETTE_BY_NPC: Record<string, { top: string[]; bottom: string[] }> = {
  'pit-mechanic': { top: ['#2b3446', '#9e2639', '#32363f', '#1d4d6b'], bottom: ['#1e222b', '#2a2e38', '#333840'] },
  'street-vendor': { top: ['#a8462c', '#3d6b52', '#c2832e', '#6d3e72'], bottom: ['#2c2b30', '#4a3d33', '#273647'] },
  'city-commuter': { top: ['#475264', '#6b676d', '#304a63', '#8b5a4d', '#d6cfc7'], bottom: ['#20242c', '#2c3648', '#383430'] },
  'village-guard': { top: ['#4b525c', '#5e4632', '#2e3c4f', '#6b302b'], bottom: ['#242429', '#352b22', '#2a3038'] },
  'cafe-regular': { top: ['#6d5c50', '#48594b', '#7b4d5a', '#4a4f66'], bottom: ['#242228', '#38363c', '#2d3b4d'] },
  'rival-racer': { top: ['#8a1b43', '#1e2128', '#52227a', '#b53a2a'], bottom: ['#15171c', '#24222c', '#1e2630'] },
  'lore-archivist': { top: ['#4d3d5c', '#3c524b', '#6b5a45', '#2f3a4f'], bottom: ['#26232b', '#332e29', '#252e3a'] },
  'wandering-traveler': { top: ['#5d5846', '#4a5c46', '#72553d', '#49525e'], bottom: ['#2e2c26', '#3c362e', '#283036'] },
};

/** Build a `CrowdArchetypeSpec` directly from any `NpcArchetypePreset` or preset ID string (linked to `PlajahCharacterDoc`). */
export function archetypeFromNpcPreset(presetOrId: NpcArchetypePreset | string): CrowdArchetypeSpec {
  const preset = typeof presetOrId === 'string'
    ? (NPC_ARCHETYPE_PRESETS.find((p) => p.id === presetOrId) ?? NPC_ARCHETYPE_PRESETS[0])
    : presetOrId;
  const doc = createDefaultHolisticCharacter(`crowd-${preset.id}`, preset.label);
  applyNpcArchetypePreset(doc, preset.id);
  const pal = PALETTE_BY_NPC[preset.id] ?? { top: ['#4a5264', '#6d5852', '#3c564a'], bottom: ['#22252e', '#323642'] };
  const isBrisk = preset.gaitStyle === 'athletic' || preset.gaitStyle === 'confident_stride';
  return {
    id: preset.id,
    label: preset.label,
    routine: preset.routine,
    socialAttitude: preset.socialAttitude,
    gaitStyle: preset.gaitStyle,
    walkSpeedMs: isBrisk ? 1.52 : preset.gaitStyle === 'guarded_cautious' ? 1.12 : 1.32,
    runSpeedMs: isBrisk ? 4.2 : 3.5,
    heightRange: [0.91, 1.09],
    skinPalette: DEFAULT_SKINS,
    topPalette: pal.top,
    bottomPalette: pal.bottom,
    hairPalette: DEFAULT_HAIR,
    doc,
  };
}

/** Convert an authored `PlajahCharacterDoc` (from Character Rigger) directly into a spawnable crowd archetype! */
export function archetypeFromCharacterDoc(doc: PlajahCharacterDoc): CrowdArchetypeSpec {
  const s = doc.story;
  const routine = s?.npcBehavior?.routine ?? 'socialize';
  const socialAttitude = s?.npcBehavior?.socialAttitude ?? 'friendly';
  const gaitStyle = s?.preferredGaitStyle ?? 'natural';
  const topCol = doc.wardrobe.garments[0]?.colour ?? '#565c6b';
  const botCol = doc.wardrobe.garments[1]?.colour ?? '#232632';
  return {
    id: `custom-${doc.id}`,
    label: doc.name || 'Authored Character',
    routine,
    socialAttitude,
    gaitStyle,
    walkSpeedMs: gaitStyle === 'athletic' || gaitStyle === 'confident_stride' ? 1.5 : 1.3,
    runSpeedMs: 3.9,
    heightRange: [0.94, 1.06],
    skinPalette: [doc.anatomy.skin || '#c68a64', ...DEFAULT_SKINS.slice(0, 3)],
    topPalette: [topCol, '#485266', '#664a58'],
    bottomPalette: [botCol, '#222630'],
    hairPalette: [doc.hair.color || '#241b16', ...DEFAULT_HAIR.slice(0, 3)],
    doc,
  };
}

export const DEFAULT_CROWD_ARCHETYPES: CrowdArchetypeSpec[] = NPC_ARCHETYPE_PRESETS.map(archetypeFromNpcPreset);
const ARCHETYPE_BY_ID = new Map(DEFAULT_CROWD_ARCHETYPES.map((a) => [a.id, a]));

/** Deterministic Mulberry32 PRNG — guarantees identical crowd simulation across live games & Fabula exports. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseHexRgb01(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0.5, 0.5, 0.5];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const EMOTION_TO_IDX: Record<EmotionId, number> = {
  neutral: 0,
  confident: 1,
  joyful: 2,
  warm_empathy: 3,
  focused_determined: 4,
  urgent_tense: 5,
  vulnerable_sad: 6,
  surprised_awe: 7,
  playful_amused: 8,
  angry_intense: 9,
};

/**
 * O(N) Spatial Hash Grid for reciprocal velocity obstacle avoidance & social contagion.
 */
class SpatialHashGrid {
  private readonly cellSize: number;
  private readonly invCell: number;
  private readonly buckets = new Map<number, number[]>();
  private readonly pool: number[][] = [];

  constructor(cellSize = 2.2) {
    this.cellSize = cellSize;
    this.invCell = 1 / cellSize;
  }

  private key(cx: number, cz: number): number {
    return ((cx + 32768) & 0xffff) | (((cz + 32768) & 0xffff) << 16);
  }

  clear(): void {
    for (const arr of this.buckets.values()) {
      arr.length = 0;
      this.pool.push(arr);
    }
    this.buckets.clear();
  }

  insert(index: number, x: number, z: number): void {
    const cx = Math.floor(x * this.invCell);
    const cz = Math.floor(z * this.invCell);
    const k = this.key(cx, cz);
    let b = this.buckets.get(k);
    if (!b) {
      b = this.pool.pop() ?? [];
      this.buckets.set(k, b);
    }
    b.push(index);
  }

  queryNeighbors(x: number, z: number, radius: number, out: number[]): number {
    out.length = 0;
    const span = Math.max(1, Math.ceil(radius * this.invCell));
    const cx0 = Math.floor(x * this.invCell);
    const cz0 = Math.floor(z * this.invCell);
    for (let dz = -span; dz <= span; dz++) {
      for (let dx = -span; dx <= span; dx++) {
        const b = this.buckets.get(this.key(cx0 + dx, cz0 + dz));
        if (!b) continue;
        for (let i = 0; i < b.length; i++) out.push(b[i]);
      }
    }
    return out.length;
  }
}

/**
 * PlajahCrowdSimulation — Data-Oriented SoA Crowd Solver powering Render, Argilla, Character Rig & Games.
 */
export class PlajahCrowdSimulation {
  readonly count: number;
  readonly seed: number;
  readonly presetId: CrowdFormationPresetId;
  readonly arenaRadiusM: number;
  readonly flowMode: CrowdFormationPreset['flowMode'];
  readonly archetypes: CrowdArchetypeSpec[];
  readonly obstacles: CrowdObstacle[];
  readonly heroClearRadiusM: number;
  readonly maxHeroPromotions: number;
  private readonly sampleSdf?: CrowdSdfSampler;

  // Data-Oriented Structure-of-Arrays (cache-friendly + zero GC allocations per frame!)
  readonly posX: Float32Array;
  readonly posY: Float32Array;
  readonly posZ: Float32Array;
  readonly velX: Float32Array;
  readonly velZ: Float32Array;
  readonly goalX: Float32Array;
  readonly goalZ: Float32Array;
  readonly yaw: Float32Array;
  readonly speed: Float32Array;
  readonly baseWalkSpeed: Float32Array;
  readonly phase: Float32Array;
  readonly radius: Float32Array;
  readonly heightScale: Float32Array;
  readonly buildScale: Float32Array;
  readonly pauseTimer: Float32Array;
  readonly groupId: Int16Array;
  readonly archetypeIdx: Uint16Array;
  readonly state: Uint8Array;
  readonly emotionIdx: Uint8Array;
  readonly lodTier: Uint8Array;
  readonly visible: Uint8Array;
  readonly skinRgb: Float32Array;   // count * 3
  readonly topRgb: Float32Array;    // count * 3
  readonly bottomRgb: Float32Array; // count * 3
  readonly hairRgb: Float32Array;   // count * 3

  simTimeSec = 0;
  activeEvent: CrowdWorldEvent | null = null;
  recentBark: CrowdStepTelemetry['recentBark'] = null;
  private lastEventSeed = 0;
  private readonly grid = new SpatialHashGrid(2.2);
  private readonly neighborScratch: number[] = [];
  private readonly rand: () => number;

  constructor(cfg: CrowdSimConfig) {
    const preset = CROWD_FORMATION_PRESETS.find((p) => p.id === cfg.presetId) ?? CROWD_FORMATION_PRESETS[0];
    this.presetId = preset.id;
    this.seed = cfg.seed ?? 1337;
    this.rand = mulberry32(this.seed);
    this.count = Math.max(1, Math.min(4096, Math.round(cfg.count)));
    this.arenaRadiusM = Math.max(4, cfg.arenaRadiusM ?? preset.arenaRadiusM);
    this.flowMode = cfg.flowMode ?? preset.flowMode;
    this.heroClearRadiusM = Math.max(0, cfg.heroClearRadiusM ?? 1.85);
    this.maxHeroPromotions = Math.max(0, Math.min(24, cfg.maxHeroPromotions ?? 8));
    this.obstacles = (cfg.obstacles ?? []).map((o) => ({ ...o }));
    this.sampleSdf = cfg.sampleSdf;

    const resolvedArchetypes = cfg.archetypes?.length
      ? cfg.archetypes
      : preset.archetypeIds.map((id) => ARCHETYPE_BY_ID.get(id)).filter((a): a is CrowdArchetypeSpec => Boolean(a));
    this.archetypes = resolvedArchetypes.length ? resolvedArchetypes : DEFAULT_CROWD_ARCHETYPES.slice(0, 4);

    const n = this.count;
    this.posX = new Float32Array(n);
    this.posY = new Float32Array(n);
    this.posZ = new Float32Array(n);
    this.velX = new Float32Array(n);
    this.velZ = new Float32Array(n);
    this.goalX = new Float32Array(n);
    this.goalZ = new Float32Array(n);
    this.yaw = new Float32Array(n);
    this.speed = new Float32Array(n);
    this.baseWalkSpeed = new Float32Array(n);
    this.phase = new Float32Array(n);
    this.radius = new Float32Array(n);
    this.heightScale = new Float32Array(n);
    this.buildScale = new Float32Array(n);
    this.pauseTimer = new Float32Array(n);
    this.groupId = new Int16Array(n);
    this.archetypeIdx = new Uint16Array(n);
    this.state = new Uint8Array(n);
    this.emotionIdx = new Uint8Array(n);
    this.lodTier = new Uint8Array(n);
    this.visible = new Uint8Array(n);
    this.skinRgb = new Float32Array(n * 3);
    this.topRgb = new Float32Array(n * 3);
    this.bottomRgb = new Float32Array(n * 3);
    this.hairRgb = new Float32Array(n * 3);

    this.initializeAgents();
  }

  private initializeAgents(): void {
    const rMax = this.arenaRadiusM;
    const clearR = this.heroClearRadiusM;
    let curGroup = 0;
    let groupRemain = 0;

    for (let i = 0; i < this.count; i++) {
      const aIdx = Math.floor(this.rand() * this.archetypes.length);
      const arch = this.archetypes[aIdx];
      this.archetypeIdx[i] = aIdx;

      // Natural social grouping (~38% walk in pairs/trios, ~62% solo)
      if (groupRemain <= 0) {
        if (this.rand() < 0.38 && this.flowMode !== 'battle_march') {
          curGroup++;
          groupRemain = this.rand() < 0.65 ? 2 : 3;
          this.groupId[i] = curGroup;
        } else {
          this.groupId[i] = -1;
        }
      } else {
        this.groupId[i] = curGroup;
      }
      groupRemain--;

      let x = 0;
      let z = 0;
      if (this.flowMode === 'battle_march') {
        const cols = Math.max(6, Math.ceil(Math.sqrt(this.count * 1.6)));
        const col = i % cols;
        const row = Math.floor(i / cols);
        x = (col - (cols - 1) * 0.5) * 1.45 + (this.rand() - 0.5) * 0.35;
        z = -rMax * 0.45 - row * 1.55 + (this.rand() - 0.5) * 0.35;
      } else if (this.flowMode === 'stadium_arc') {
        const ang = -Math.PI * 0.85 + (i / Math.max(1, this.count - 1)) * Math.PI * 1.7 + (this.rand() - 0.5) * 0.08;
        const ring = clearR + 3.0 + Math.sqrt(this.rand()) * (rMax - clearR - 3.0);
        x = Math.cos(ang) * ring;
        z = Math.sin(ang) * ring;
      } else if (this.flowMode === 'paddock_ring') {
        const ang = this.rand() * Math.PI * 2;
        const ring = clearR + 2.2 + Math.sqrt(this.rand()) * (rMax - clearR - 2.2);
        x = Math.cos(ang) * ring;
        z = Math.sin(ang) * ring;
      } else if (this.flowMode === 'promenade') {
        const lane = this.rand() < 0.5 ? -1 : 1;
        x = (this.rand() * 2 - 1) * rMax * 0.9;
        z = lane * (clearR + 1.4 + this.rand() * (rMax * 0.48));
      } else {
        // Plaza hub: clustered organic rings outside hero clearance
        const ang = this.rand() * Math.PI * 2;
        const rad = clearR + 1.6 + Math.sqrt(this.rand()) * (rMax - clearR - 1.6);
        x = Math.cos(ang) * rad;
        z = Math.sin(ang) * rad;
      }

      // Push cleanly outside any obstacle or center hero zone
      const pushed = this.pushOutsideObstacles(x, z, 0.42);
      this.posX[i] = pushed[0];
      this.posY[i] = 0;
      this.posZ[i] = pushed[1];

      const spd = arch.walkSpeedMs * (0.86 + this.rand() * 0.28);
      this.baseWalkSpeed[i] = spd;
      this.radius[i] = 0.34 + this.rand() * 0.07;
      this.heightScale[i] = arch.heightRange[0] + this.rand() * (arch.heightRange[1] - arch.heightRange[0]);
      this.buildScale[i] = 0.88 + this.rand() * 0.26;
      this.phase[i] = this.rand() * Math.PI * 2;
      this.visible[i] = 1;
      this.lodTier[i] = 2;

      const skin = parseHexRgb01(arch.skinPalette[Math.floor(this.rand() * arch.skinPalette.length)]);
      const top = parseHexRgb01(arch.topPalette[Math.floor(this.rand() * arch.topPalette.length)]);
      const bot = parseHexRgb01(arch.bottomPalette[Math.floor(this.rand() * arch.bottomPalette.length)]);
      const hair = parseHexRgb01(arch.hairPalette[Math.floor(this.rand() * arch.hairPalette.length)]);
      this.skinRgb[i * 3] = skin[0]; this.skinRgb[i * 3 + 1] = skin[1]; this.skinRgb[i * 3 + 2] = skin[2];
      this.topRgb[i * 3] = top[0]; this.topRgb[i * 3 + 1] = top[1]; this.topRgb[i * 3 + 2] = top[2];
      this.bottomRgb[i * 3] = bot[0]; this.bottomRgb[i * 3 + 1] = bot[1]; this.bottomRgb[i * 3 + 2] = bot[2];
      this.hairRgb[i * 3] = hair[0]; this.hairRgb[i * 3 + 1] = hair[1]; this.hairRgb[i * 3 + 2] = hair[2];

      this.assignNextGoal(i);
      const dx = this.goalX[i] - this.posX[i];
      const dz = this.goalZ[i] - this.posZ[i];
      this.yaw[i] = Math.atan2(dx, dz);

      if (this.flowMode === 'stadium_arc' && this.rand() < 0.65) {
        this.state[i] = 3; // cheering spectators
        this.yaw[i] = Math.atan2(-this.posX[i], -this.posZ[i]);
      } else if (arch.routine === 'guard' || arch.routine === 'tend_shop') {
        this.state[i] = this.rand() < 0.45 ? 0 : 1;
        this.pauseTimer[i] = this.state[i] === 0 ? 1.5 + this.rand() * 4.0 : 0;
      } else {
        this.state[i] = 1;
      }
      this.emotionIdx[i] = arch.socialAttitude === 'friendly' ? EMOTION_TO_IDX.warm_empathy : EMOTION_TO_IDX.confident;
    }
  }

  private assignNextGoal(i: number): void {
    const r = this.arenaRadiusM * 0.88;
    if (this.flowMode === 'promenade') {
      const goingRight = this.posX[i] < 0;
      this.goalX[i] = goingRight ? r : -r;
      const laneSign = this.posZ[i] >= 0 ? 1 : -1;
      this.goalZ[i] = laneSign * (this.heroClearRadiusM + 1.5 + this.rand() * (r * 0.42));
    } else if (this.flowMode === 'battle_march') {
      this.goalX[i] = this.posX[i] + (this.rand() - 0.5) * 1.4;
      this.goalZ[i] = this.posZ[i] > r * 0.45 ? -r * 0.75 : r * 0.72;
    } else if (this.flowMode === 'paddock_ring' || this.flowMode === 'stadium_arc') {
      const curAng = Math.atan2(this.posZ[i], this.posX[i]);
      const dir = (i % 2 === 0 ? 1 : -1);
      const nextAng = curAng + dir * (0.55 + this.rand() * 0.75);
      const ring = clamp(Math.hypot(this.posX[i], this.posZ[i]) + (this.rand() - 0.5) * 2.5, this.heroClearRadiusM + 2.0, r);
      this.goalX[i] = Math.cos(nextAng) * ring;
      this.goalZ[i] = Math.sin(nextAng) * ring;
    } else {
      const ang = this.rand() * Math.PI * 2;
      const rad = this.heroClearRadiusM + 1.6 + Math.sqrt(this.rand()) * (r - this.heroClearRadiusM - 1.6);
      this.goalX[i] = Math.cos(ang) * rad;
      this.goalZ[i] = Math.sin(ang) * rad;
    }
  }

  private pushOutsideObstacles(x: number, z: number, pad: number): [number, number] {
    let px = x;
    let pz = z;
    if (this.heroClearRadiusM > 0.1) {
      const d = Math.hypot(px, pz);
      const minD = this.heroClearRadiusM + pad;
      if (d < minD) {
        const inv = d > 1e-4 ? 1 / d : 1;
        px = (d > 1e-4 ? px * inv : 1) * minD;
        pz = (d > 1e-4 ? pz * inv : 0) * minD;
      }
    }
    for (let k = 0; k < this.obstacles.length; k++) {
      const ob = this.obstacles[k];
      if (ob.kind === 'circle') {
        const dx = px - ob.x;
        const dz = pz - ob.z;
        const d = Math.hypot(dx, dz);
        const minD = ob.radiusOrHalfX + pad;
        if (d < minD) {
          const inv = d > 1e-4 ? 1 / d : 1;
          px = ob.x + (d > 1e-4 ? dx * inv : 1) * minD;
          pz = ob.z + (d > 1e-4 ? dz * inv : 0) * minD;
        }
      } else {
        const hx = ob.radiusOrHalfX + pad;
        const hz = (ob.halfZ ?? ob.radiusOrHalfX) + pad;
        const dx = px - ob.x;
        const dz = pz - ob.z;
        if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
          const ox = hx - Math.abs(dx);
          const oz = hz - Math.abs(dz);
          if (ox < oz) px = ob.x + (dx >= 0 ? hx : -hx);
          else pz = ob.z + (dz >= 0 ? hz : -hz);
        }
      }
    }
    return [px, pz];
  }

  /** Trigger a crowd-wide social contagion wave (cheer, panic scatter, rally around hero, or bump). */
  triggerWorldEvent(
    kind: CrowdWorldEventKind,
    x = 0,
    z = 0,
    radius = this.arenaRadiusM * 0.9,
    durationSec = 5.5,
  ): CrowdStepTelemetry['recentBark'] {
    if (kind === 'calm_resume') {
      this.activeEvent = null;
      for (let i = 0; i < this.count; i++) {
        this.state[i] = this.flowMode === 'stadium_arc' && i % 3 === 0 ? 3 : 1;
        this.emotionIdx[i] = EMOTION_TO_IDX.confident;
      }
      this.recentBark = null;
      return null;
    }

    this.activeEvent = {
      kind,
      x,
      z,
      radius: Math.max(2, radius),
      intensity: 1.0,
      triggeredAtSec: this.simTimeSec,
      durationSec: Math.max(1.5, durationSec),
    };

    // Find closest agent to the epicenter to deliver an authored Story/NPC reaction bark!
    let bestIdx = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < this.count; i++) {
      const dx = this.posX[i] - x;
      const dz = this.posZ[i] - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; bestIdx = i; }
    }
    const arch = this.archetypes[this.archetypeIdx[bestIdx]];
    const npcEvent: NpcInteractionEvent =
      kind === 'danger_panic' ? 'combat_or_danger'
        : kind === 'player_bump' ? 'player_bump'
          : kind === 'cheer_wave' ? 'player_greet'
            : 'player_approach';
    if (arch?.doc) {
      const resp = evaluateNpcBaseInteraction(arch.doc, npcEvent, this.lastEventSeed++);
      this.recentBark = {
        agentIndex: bestIdx,
        name: arch.doc.name || arch.label,
        line: resp.line,
        emotion: resp.emotion,
      };
    } else {
      this.recentBark = {
        agentIndex: bestIdx,
        name: arch?.label ?? 'Citizen',
        line: kind === 'danger_panic' ? 'Clear the way!' : kind === 'cheer_wave' ? 'Let’s go!!' : 'Coming over!',
        emotion: kind === 'danger_panic' ? 'urgent_tense' : 'joyful',
      };
    }
    return this.recentBark;
  }

  /**
   * Step the entire crowd forward by `dtRaw` seconds (deterministic given seed & inputs).
   * Optionally accepts camera pose for frustum culling + 4-tier LOD promotion into Hero actors.
   */
  step(
    dtRaw: number,
    view?: {
      camPos: Vec3;
      camForward?: Vec3;
      camRight?: Vec3;
      camUp?: Vec3;
      fovYRad?: number;
      aspect?: number;
      heroFocusPos?: Vec3;
    },
  ): CrowdStepTelemetry {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const dt = clamp(Number.isFinite(dtRaw) ? dtRaw : 1 / 60, 1 / 240, 0.05);
    this.simTimeSec += dt;

    // Expire finished world events smoothly
    if (this.activeEvent && this.simTimeSec - this.activeEvent.triggeredAtSec > this.activeEvent.durationSec) {
      this.activeEvent = null;
    }

    // 1. Rebuild spatial hash grid in O(N)
    this.grid.clear();
    const n = this.count;
    for (let i = 0; i < n; i++) {
      this.grid.insert(i, this.posX[i], this.posZ[i]);
    }

    const ev = this.activeEvent;
    const evElapsed = ev ? this.simTimeSec - ev.triggeredAtSec : 0;
    // Social contagion wavefront expands at ~14 m/s from epicenter so crowds react organically in waves!
    const waveFrontR = ev ? Math.min(ev.radius, 3.0 + evElapsed * 14.0) : 0;
    const boundR = this.arenaRadiusM;

    const stateCounts = { idle: 0, walk: 0, run: 0, cheer: 0, flee: 0, interact: 0 };

    // 2. Multi-force steering + ORCA-like predictive avoidance + obstacle/SDF repulsion
    for (let i = 0; i < n; i++) {
      const arch = this.archetypes[this.archetypeIdx[i]];
      const px = this.posX[i];
      const pz = this.posZ[i];
      const vx = this.velX[i];
      const vz = this.velZ[i];
      const ri = this.radius[i];

      let desiredX = 0;
      let desiredZ = 0;
      let wantSpeed = this.baseWalkSpeed[i];
      let st = this.state[i] as CrowdAgentState;

      // Check active social contagion event
      let underEvent = false;
      if (ev) {
        const edx = px - ev.x;
        const edz = pz - ev.z;
        const ed = Math.hypot(edx, edz);
        if (ed <= waveFrontR) {
          underEvent = true;
          const invEd = ed > 1e-4 ? 1 / ed : 1;
          if (ev.kind === 'danger_panic') {
            st = 4; // flee radially outward!
            wantSpeed = arch.runSpeedMs;
            desiredX = (ed > 1e-4 ? edx * invEd : 1) * wantSpeed;
            desiredZ = (ed > 1e-4 ? edz * invEd : 0) * wantSpeed;
            this.emotionIdx[i] = EMOTION_TO_IDX.urgent_tense;
          } else if (ev.kind === 'cheer_wave') {
            st = 3; // stop & cheer facing epicenter!
            wantSpeed = 0;
            this.emotionIdx[i] = EMOTION_TO_IDX.joyful;
            const targetYaw = Math.atan2(-edx, -edz);
            this.yaw[i] = wrapAngle(this.yaw[i] + wrapAngle(targetYaw - this.yaw[i]) * Math.min(1, dt * 6));
          } else if (ev.kind === 'rally_gather') {
            const standR = Math.max(this.heroClearRadiusM + 1.2, 2.8);
            if (ed > standR + 0.6) {
              st = 2;
              wantSpeed = Math.min(arch.runSpeedMs * 0.72, 2.4);
              desiredX = (-edx * invEd) * wantSpeed;
              desiredZ = (-edz * invEd) * wantSpeed;
            } else {
              st = 5;
              wantSpeed = 0;
              const targetYaw = Math.atan2(-edx, -edz);
              this.yaw[i] = wrapAngle(this.yaw[i] + wrapAngle(targetYaw - this.yaw[i]) * Math.min(1, dt * 5));
            }
            this.emotionIdx[i] = EMOTION_TO_IDX.warm_empathy;
          } else if (ev.kind === 'player_bump' && ed < 4.5) {
            st = 5;
            wantSpeed = 0.25;
            desiredX = (ed > 1e-4 ? edx * invEd : 1) * 0.4;
            desiredZ = (ed > 1e-4 ? edz * invEd : 0) * 0.4;
            this.emotionIdx[i] = arch.socialAttitude === 'gruff' ? EMOTION_TO_IDX.angry_intense : EMOTION_TO_IDX.surprised_awe;
          }
        }
      }

      if (!underEvent) {
        if (st === 4 || st === 5 || (st === 3 && this.flowMode !== 'stadium_arc')) {
          st = 1;
          this.emotionIdx[i] = arch.socialAttitude === 'friendly' ? EMOTION_TO_IDX.warm_empathy : EMOTION_TO_IDX.confident;
        }
        if (st === 0) {
          this.pauseTimer[i] -= dt;
          wantSpeed = 0;
          if (this.pauseTimer[i] <= 0) {
            st = 1;
            this.assignNextGoal(i);
          }
        } else if (st === 3) {
          wantSpeed = 0;
          const targetYaw = Math.atan2(-px, -pz);
          this.yaw[i] = wrapAngle(this.yaw[i] + wrapAngle(targetYaw - this.yaw[i]) * Math.min(1, dt * 3));
        } else {
          const gdx = this.goalX[i] - px;
          const gdz = this.goalZ[i] - pz;
          const gd = Math.hypot(gdx, gdz);
          if (gd < 1.1) {
            if (this.flowMode === 'plaza_hub' && this.rand() < 0.35) {
              st = 0;
              this.pauseTimer[i] = 1.6 + this.rand() * 3.2;
              wantSpeed = 0;
            } else {
              this.assignNextGoal(i);
            }
          } else {
            desiredX = (gdx / gd) * wantSpeed;
            desiredZ = (gdz / gd) * wantSpeed;
          }
        }
      }

      // 3. Local predictive neighbor avoidance + right-hand passing bias + social group cohesion
      let steerX = (desiredX - vx) * 3.4;
      let steerZ = (desiredZ - vz) * 3.4;
      const nbCount = this.grid.queryNeighbors(px, pz, 2.3, this.neighborScratch);
      let grpSumX = 0, grpSumZ = 0, grpCnt = 0;
      const myGrp = this.groupId[i];

      for (let k = 0; k < nbCount; k++) {
        const j = this.neighborScratch[k];
        if (j === i) continue;
        const dx = px - this.posX[j];
        const dz = pz - this.posZ[j];
        const d2 = dx * dx + dz * dz;
        if (d2 > 5.29 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const minSep = ri + this.radius[j] + 0.34;
        if (d < minSep) {
          // Strong soft personal-space separation + subtle right-side passing bias
          const push = ((minSep - d) / minSep) * 7.5;
          const nx = dx / d;
          const nz = dz / d;
          steerX += (nx + nz * 0.22) * push;
          steerZ += (nz - nx * 0.22) * push;
        } else if (d < 2.1 && wantSpeed > 0.2) {
          // Predictive time-to-closest-approach avoidance (ORCA-style horizon 1.3s)
          const rvx = vx - this.velX[j];
          const rvz = vz - this.velZ[j];
          const rv2 = rvx * rvx + rvz * rvz;
          if (rv2 > 0.04) {
            const tca = clamp(-(dx * rvx + dz * rvz) / rv2, 0, 1.3);
            const fx = dx + rvx * tca;
            const fz = dz + rvz * tca;
            const fd = Math.hypot(fx, fz);
            if (fd < minSep && fd > 1e-4) {
              const avoid = ((minSep - fd) / minSep) * 3.2;
              steerX += (fx / fd) * avoid;
              steerZ += (fz / fd) * avoid;
            }
          }
        }
        // Gentle social-group cohesion for pairs/friends
        if (myGrp > 0 && this.groupId[j] === myGrp && st === 1) {
          grpSumX += this.posX[j];
          grpSumZ += this.posZ[j];
          grpCnt++;
        }
      }
      if (grpCnt > 0) {
        const cx = grpSumX / grpCnt - px;
        const cz = grpSumZ / grpCnt - pz;
        const cd = Math.hypot(cx, cz);
        if (cd > 1.35) {
          steerX += (cx / cd) * 1.1;
          steerZ += (cz / cd) * 1.1;
        }
      }

      // 4. Hero center clearance + static obstacles + optional Argilla SDF boundary field!
      if (this.heroClearRadiusM > 0.1) {
        const hd = Math.hypot(px, pz);
        const keepOut = this.heroClearRadiusM + ri + 0.35;
        if (hd < keepOut) {
          const inv = hd > 1e-4 ? 1 / hd : 1;
          const push = ((keepOut - hd) / keepOut) * 12.0;
          steerX += (hd > 1e-4 ? px * inv : 1) * push;
          steerZ += (hd > 1e-4 ? pz * inv : 0) * push;
        }
      }
      for (let o = 0; o < this.obstacles.length; o++) {
        const ob = this.obstacles[o];
        if (ob.kind === 'circle') {
          const ox = px - ob.x;
          const oz = pz - ob.z;
          const od = Math.hypot(ox, oz);
          const clear = ob.radiusOrHalfX + ri + 0.45;
          if (od < clear) {
            const inv = od > 1e-4 ? 1 / od : 1;
            const push = ((clear - od) / clear) * 11.0;
            steerX += (od > 1e-4 ? ox * inv : 1) * push;
            steerZ += (od > 1e-4 ? oz * inv : 0) * push;
          }
        } else {
          const hx = ob.radiusOrHalfX + ri + 0.35;
          const hz = (ob.halfZ ?? ob.radiusOrHalfX) + ri + 0.35;
          const ox = px - ob.x;
          const oz = pz - ob.z;
          if (Math.abs(ox) < hx && Math.abs(oz) < hz) {
            const pxPen = hx - Math.abs(ox);
            const pzPen = hz - Math.abs(oz);
            if (pxPen < pzPen) steerX += (ox >= 0 ? 1 : -1) * 10.0;
            else steerZ += (oz >= 0 ? 1 : -1) * 10.0;
          }
        }
      }
      if (this.sampleSdf) {
        const sd = this.sampleSdf(px, 0.9, pz);
        const sdfClear = ri + 0.35;
        if (sd < sdfClear) {
          const eps = 0.08;
          const gx = this.sampleSdf(px + eps, 0.9, pz) - this.sampleSdf(px - eps, 0.9, pz);
          const gz = this.sampleSdf(px, 0.9, pz + eps) - this.sampleSdf(px, 0.9, pz - eps);
          const gl = Math.hypot(gx, gz) || 1;
          const push = ((sdfClear - sd) / sdfClear) * 12.0;
          steerX += (gx / gl) * push;
          steerZ += (gz / gl) * push;
        }
      }

      // Soft arena tether keeps fleeing / wandering crowds inside the world bounds
      const distOrigin = Math.hypot(px, pz);
      if (distOrigin > boundR) {
        const pull = (distOrigin - boundR) * 4.5;
        steerX -= (px / distOrigin) * pull;
        steerZ -= (pz / distOrigin) * pull;
      }

      // 5. Semi-implicit Euler integration + speed cap + natural heading alignment & stride phase
      let nvx = vx + steerX * dt;
      let nvz = vz + steerZ * dt;
      const maxSpd = st === 4 ? arch.runSpeedMs : st === 2 ? arch.runSpeedMs * 0.78 : Math.max(0.4, wantSpeed * 1.18);
      const nSpd = Math.hypot(nvx, nvz);
      if (nSpd > maxSpd) {
        nvx = (nvx / nSpd) * maxSpd;
        nvz = (nvz / nSpd) * maxSpd;
      }
      if (wantSpeed < 0.05 && !underEvent) {
        const damp = Math.exp(-dt * 6.0);
        nvx *= damp;
        nvz *= damp;
      }
      const finalSpd = Math.hypot(nvx, nvz);
      const nextPos = this.pushOutsideObstacles(px + nvx * dt, pz + nvz * dt, ri * 0.85);
      this.posX[i] = nextPos[0];
      this.posZ[i] = nextPos[1];
      this.velX[i] = nvx;
      this.velZ[i] = nvz;
      this.speed[i] = finalSpd;
      this.state[i] = st;

      if (finalSpd > 0.14) {
        const targetYaw = Math.atan2(nvx, nvz);
        this.yaw[i] = wrapAngle(this.yaw[i] + wrapAngle(targetYaw - this.yaw[i]) * Math.min(1, dt * 7.5));
        // Stride phase scales proportionally with real ground speed (no foot skate!)
        const cadenceRadPerS = finalSpd > 2.4 ? 8.6 : 5.4 * (finalSpd / Math.max(0.8, arch.walkSpeedMs));
        this.phase[i] = (this.phase[i] + dt * cadenceRadPerS) % (Math.PI * 2);
      } else {
        // Gentle idle breathing / cheering bounce clock
        this.phase[i] = (this.phase[i] + dt * (st === 3 ? 6.2 : 1.45)) % (Math.PI * 2);
      }

      if (st === 0) stateCounts.idle++;
      else if (st === 1) stateCounts.walk++;
      else if (st === 2) stateCounts.run++;
      else if (st === 3) stateCounts.cheer++;
      else if (st === 4) stateCounts.flee++;
      else stateCounts.interact++;
    }

    // 3. Frustum Culling + 4-Tier Plajah Render LOD Classification & Nearest Hero Promotion
    let planes: FrustumPlane[] | null = null;
    if (view?.camForward && view.camRight && view.camUp) {
      planes = buildFrustumPlanes(
        view.camPos,
        view.camForward,
        view.camRight,
        view.camUp,
        view.fovYRad ?? (40 * Math.PI) / 180,
        view.aspect ?? 16 / 9,
        0.1,
        240,
      );
    }

    const cam = view?.camPos ?? [0, 3, 12];
    const focus = view?.heroFocusPos ?? cam;
    const lodCounts: [number, number, number, number] = [0, 0, 0, 0];
    let visibleAgents = 0;
    const heroCandidates: Array<{ idx: number; dist: number }> = [];

    for (let i = 0; i < n; i++) {
      const cx = this.posX[i], cy = this.posY[i] + 0.9, cz = this.posZ[i];
      const vis = planes ? sphereInFrustum([cx, cy, cz], 1.15, planes) : true;
      this.visible[i] = vis ? 1 : 0;
      if (!vis) {
        this.lodTier[i] = 3;
        continue;
      }
      visibleAgents++;
      const distCam = Math.hypot(cx - cam[0], cy - cam[1], cz - cam[2]);
      const distFocus = Math.hypot(cx - focus[0], cz - focus[2]);
      if (distFocus < 11.5 && this.maxHeroPromotions > 0) {
        heroCandidates.push({ idx: i, dist: distFocus });
      }
      const tier: CrowdLodTier = distCam < 10 ? 1 : distCam < 35 ? 1 : distCam < 110 ? 2 : 3;
      this.lodTier[i] = tier;
    }

    // Promote up to `maxHeroPromotions` closest visible agents to Tier 0 (full Hero Character Rig!)
    heroCandidates.sort((a, b) => a.dist - b.dist);
    const promotedHeroes: CrowdPromotedHeroSlot[] = [];
    const promoCount = Math.min(this.maxHeroPromotions, heroCandidates.length);
    for (let p = 0; p < promoCount; p++) {
      const idx = heroCandidates[p].idx;
      this.lodTier[idx] = 0;
      const arch = this.archetypes[this.archetypeIdx[idx]];
      promotedHeroes.push({
        agentIndex: idx,
        archetypeId: arch.id,
        position: [this.posX[idx], this.posY[idx], this.posZ[idx]],
        yaw: this.yaw[idx],
        speed: this.speed[idx],
        phase: this.phase[idx],
        state: this.state[idx] as CrowdAgentState,
        gaitStyle: arch.gaitStyle,
        distanceM: Math.round(heroCandidates[p].dist * 100) / 100,
      });
    }
    for (let i = 0; i < n; i++) {
      if (this.visible[i]) lodCounts[this.lodTier[i]]++;
    }

    const stepCpuMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    return {
      totalAgents: n,
      visibleAgents,
      culledAgents: n - visibleAgents,
      lodCounts,
      stateCounts,
      promotedHeroes,
      stepCpuMs,
      simTimeSec: this.simTimeSec,
      activeEvent: this.activeEvent?.kind ?? null,
      recentBark: this.recentBark,
    };
  }

  /** Export a portable `plajah.crowd/1` package shared across Plajah Render, Argilla, Character Rig & Games. */
  toExportPackage(): CrowdExportPackage {
    return {
      schema: CROWD_SCHEMA,
      presetId: this.presetId,
      seed: this.seed,
      count: this.count,
      arenaRadiusM: this.arenaRadiusM,
      flowMode: this.flowMode,
      archetypes: this.archetypes.map(({ doc, ...rest }) => ({
        ...rest,
        ...(doc?.name ? { characterName: doc.name } : {}),
      })),
      obstacles: this.obstacles.map((o) => ({ ...o })),
      exportedAt: Date.now(),
    };
  }
}
