/**
 * gameCharacterDirector.ts — Shared Multi-Character Runtime Director & Benchmark Suite
 * for Plajah Games (Apex Motorsport, Era Clash 3D, Ravencrest, Vesselbound / Rift Realm, Fabula).
 *
 * Orchestrates 1..60 concurrent characters cleanly under ONE shared `CharacterQualityGovernor`:
 *   • **In-Game High-FPS Mode (60–120 FPS):** Distance-sorted LOD bands (`ingame_hero`,
 *     `ingame_mid`, `ingame_crowd`, `distant`) automatically govern WASM SIMD soft-physics LOD
 *     (`full` / `reduced` / `frozen`), update strides, micro-expression gating, and WebGPU TSL
 *     optics (`skinLightAmount`, `eyeOpticsAmount`, `hairLightAmount` via `syncWebGpuFaceLightUniforms`).
 *   • **Cutscene / Cinema MetaHuman Ultra Mode:** Calling `enterCutscene(heroId)` promotes the
 *     active hero character to full MetaHuman fidelity (`cutscene_ultra`, full WASM substeps,
 *     `<180ms` micro-expressions, autonomic pupil dilation, dynamic expression wrinkles, 100%
 *     WebGPU optics) while cleanly throttling off-focus background NPCs.
 *   • Includes ready-to-use game presets:
 *       - `createApexBroadcastDirector()` — maps Apex `ANCHOR_CLIPS` IDs onto live broadcast
 *         emotional beats, gaze lock, and pre-phonation breaths for Rhea Castellanos.
 *       - `createEraClashCombatDirector()` — combat adrenaline, dominant gaze, exertion flush,
 *         and multi-NPC battle LOD management.
 *   • Includes `runMultiCharacterBenchmark()` for real CPU/WASM profiling across 1 / 10 / 25 / 40
 *     concurrent characters in In-Game vs. Cutscene modes.
 */

import {
  MetaHumanActingDirector,
  type ActingDirectorFrame,
  type GazeBehavior,
} from './actingDirector';
import {
  CharacterPhysicsBridge,
  derivePoseFleshFeatures,
  type CharacterPhysicsTelemetry,
} from './characterPhysicsBridge';
import {
  CharacterQualityGovernor,
  syncWebGpuFaceLightUniforms,
  type CharacterLodBand,
  type CharacterQualityBudget,
  type CharacterQualityMode,
  type WebGpuFaceLightUniforms,
} from './characterQualityTier';
import type { EmotionId } from './emotionEngine';
import type { SoftTissueBiomechanics } from './humanPhysiology';
import type { Quat, Vec3 } from '../physics/core/solverTs';
import type { PlajahCharacterDoc } from './holisticRig';
import {
  deriveRigDirectivesFromStory,
  evaluateNpcBaseInteraction,
  type NpcInteractionEvent,
  type NpcInteractionResponse,
} from './characterStoryStudio';

export interface GameCharacterActorSpec {
  id: string;
  role: 'hero' | 'anchor' | 'fighter' | 'npc' | 'crowd';
  position: Vec3;
  headOffsetY?: number;
  enablePhysics?: boolean;
  biomechanics?: SoftTissueBiomechanics;
  initialEmotion?: EmotionId;
  initialGaze?: GazeBehavior;
  /** Optional authored character document carrying Story, Lore, Traits & NPC Base-Interaction profile. */
  characterDoc?: PlajahCharacterDoc;
}

export interface ManagedGameCharacter {
  readonly id: string;
  readonly role: GameCharacterActorSpec['role'];
  position: Vec3;
  headRot: Quat;
  motion: 'still' | 'walk' | 'run' | 'jump';
  gaitPhase: number;
  gaitForce: number;
  muscleTone: number;
  exertion: number;
  voiceEnergy: number;
  readonly acting: MetaHumanActingDirector;
  readonly physics: CharacterPhysicsBridge | null;
  characterDoc?: PlajahCharacterDoc;
  lastInteraction: NpcInteractionResponse | null;
  lastBudget: CharacterQualityBudget | null;
  lastActing: ActingDirectorFrame | null;
  lastPhysics: CharacterPhysicsTelemetry | null;
  readonly entityOffset: number;
}

export interface GameDirectorFrameSummary {
  mode: CharacterQualityMode;
  cutsceneHeroId: string | null;
  totalCharacters: number;
  steppedPhysicsCount: number;
  steppedActingCount: number;
  lodCounts: Record<CharacterLodBand, number>;
  physicsLodCounts: { full: number; reduced: number; frozen: number };
  cpuMs: number;
  /** Peak optics weights synced to shared WebGPU TSL face/eye/hair light uniforms this frame. */
  webgpuUniforms: { skinLightAmount: number; eyeOpticsAmount: number; hairLightAmount: number };
}

export interface MultiCharacterBenchmarkRow {
  characterCount: number;
  mode: CharacterQualityMode;
  backend: 'wasm' | 'ts';
  avgFrameCpuMs: number;
  perCharUs: number;
  projectedMaxFps: number;
  physicsLodCounts: { full: number; reduced: number; frozen: number };
  meets60FpsCpuBudget: boolean;
}

export interface MultiCharacterBenchmarkReport {
  backend: 'wasm' | 'ts';
  rows: MultiCharacterBenchmarkRow[];
  summary: string;
}

export class GameCharacterDirector {
  readonly governor: CharacterQualityGovernor;
  private readonly actors = new Map<string, ManagedGameCharacter>();
  private cutsceneHeroId: string | null = null;
  private prevModeBeforeCutscene: CharacterQualityMode = 'in_game';
  private nextOffset = 0;

  constructor(initialMode: CharacterQualityMode = 'in_game') {
    this.governor = new CharacterQualityGovernor(initialMode);
  }

  register(spec: GameCharacterActorSpec, forceBackend?: 'wasm' | 'ts'): ManagedGameCharacter {
    const existing = this.actors.get(spec.id);
    if (existing) {
      existing.physics?.dispose();
      this.actors.delete(spec.id);
    }
    const acting = new MetaHumanActingDirector();
    const storyDir = spec.characterDoc ? deriveRigDirectivesFromStory(spec.characterDoc) : null;
    acting.setTarget({
      surfaceEmotion: spec.initialEmotion ?? storyDir?.restingEmotion ?? (spec.role === 'fighter' ? 'focused_determined' : 'confident'),
      subtextEmotion: storyDir?.subtextEmotion ?? null,
      suppression: storyDir?.suppression ?? 0,
      gazeBehavior: spec.initialGaze ?? storyDir?.gazeBehavior ?? (spec.role === 'anchor' ? 'camera_lock' : spec.role === 'fighter' ? 'dominant_hold' : 'conversational'),
    });
    const usePhysics = spec.enablePhysics ?? (spec.role !== 'crowd');
    const physics = usePhysics
      ? new CharacterPhysicsBridge({
          biomechanics: spec.biomechanics,
          forceBackend,
          enableHair: spec.role === 'hero' || spec.role === 'anchor' || spec.role === 'fighter',
          enableCloth: spec.role === 'hero' || spec.role === 'anchor',
          hairStrands: spec.role === 'hero' || spec.role === 'anchor' ? 10 : 6,
        })
      : null;

    const actor: ManagedGameCharacter = {
      id: spec.id,
      role: spec.role,
      position: [...spec.position],
      headRot: [0, 0, 0, 1],
      motion: 'still',
      gaitPhase: 0,
      gaitForce: 1.0,
      muscleTone: 0.55,
      exertion: 0,
      voiceEnergy: 0,
      acting,
      physics,
      characterDoc: spec.characterDoc,
      lastInteraction: null,
      lastBudget: null,
      lastActing: null,
      lastPhysics: null,
      entityOffset: this.nextOffset++,
    };
    this.actors.set(spec.id, actor);
    return actor;
  }

  /**
   * Fire an in-game base interaction event (`player_approach`, `player_greet`, `player_bump`,
   * `combat_or_danger`, `ask_lore`, `idle_ambient`) for any NPC or background character carrying
   * a `characterDoc`. Immediately drives their facial acting, gaze, micro-expression, and breath,
   * and returns the complete spoken bark + posture directive for the game runtime.
   */
  triggerNpcEvent(actorId: string, event: NpcInteractionEvent, seed = 0): NpcInteractionResponse | null {
    const actor = this.actors.get(actorId);
    if (!actor || !actor.characterDoc) return null;
    const res = evaluateNpcBaseInteraction(actor.characterDoc, event, seed);
    actor.lastInteraction = res;
    actor.acting.setTarget({
      surfaceEmotion: res.emotion,
      subtextEmotion: res.subtextEmotion,
      suppression: res.suppression,
      gazeBehavior: res.gaze,
      intensity: res.intensity,
    });
    if (res.triggerMicroExpression) actor.acting.triggerMicroExpression(res.subtextEmotion ?? res.emotion);
    if (res.triggerPreBreath) actor.acting.triggerPrePhonationBreath(0.26);
    return res;
  }

  get(id: string): ManagedGameCharacter | undefined {
    return this.actors.get(id);
  }

  list(): ManagedGameCharacter[] {
    return [...this.actors.values()];
  }

  unregister(id: string): void {
    const a = this.actors.get(id);
    if (!a) return;
    a.physics?.dispose();
    this.actors.delete(id);
    if (this.cutsceneHeroId === id) this.exitCutscene();
  }

  /** Promote a specific character into full MetaHuman Cutscene Ultra mode cleanly. */
  enterCutscene(heroId: string): void {
    if (this.governor.getMode() !== 'cutscene') {
      this.prevModeBeforeCutscene = this.governor.getMode();
    }
    this.cutsceneHeroId = heroId;
    this.governor.setMode('cutscene');
  }

  /** Return smoothly to In-Game High-FPS (or previous) mode. */
  exitCutscene(): void {
    this.cutsceneHeroId = null;
    this.governor.setMode(this.prevModeBeforeCutscene);
  }

  async initAllPhysics(): Promise<void> {
    await Promise.all(
      [...this.actors.values()]
        .map((a) => a.physics?.init())
        .filter((p): p is Promise<any> => Boolean(p)),
    );
  }

  /**
   * Step all registered characters for this frame using camera-distance LOD, update-stride
   * throttling, Rust WASM SIMD physics, MetaHuman acting, and optional WebGPU TSL face-light sync.
   */
  stepAll(
    dt: number,
    camPos: Vec3,
    opts: {
      wind?: Vec3;
      webgpuUniforms?: WebGpuFaceLightUniforms;
      frameDtForGovernor?: number;
    } = {},
  ): GameDirectorFrameSummary {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const wind: Vec3 = opts.wind ?? [0, 0, 0];
    const mode = this.governor.getMode();
    const lodCounts: Record<CharacterLodBand, number> = {
      cutscene_ultra: 0,
      ingame_hero: 0,
      ingame_mid: 0,
      ingame_crowd: 0,
      distant: 0,
    };
    const physicsLodCounts = { full: 0, reduced: 0, frozen: 0 };
    let steppedPhysicsCount = 0;
    let steppedActingCount = 0;
    let maxSkin = 0, maxEye = 0, maxHair = 0;

    for (const actor of this.actors.values()) {
      const dx = actor.position[0] - camPos[0];
      const dy = actor.position[1] + 1.55 - camPos[1];
      const dz = actor.position[2] - camPos[2];
      const dist = Math.hypot(dx, dy, dz);
      const isHero = actor.id === this.cutsceneHeroId || actor.role === 'hero' || actor.role === 'anchor';
      const isSpeaking = actor.voiceEnergy > 0.04;

      // During a cutscene, only the hero gets Cutscene Ultra; background NPCs evaluate as In-Game crowd!
      let budget: CharacterQualityBudget;
      if (mode === 'cutscene' && this.cutsceneHeroId && actor.id !== this.cutsceneHeroId) {
        this.governor.setMode('in_game');
        budget = { ...this.governor.evaluate(dist, { isHero: false, isSpeaking }) };
        this.governor.setMode('cutscene');
      } else {
        budget = { ...this.governor.evaluate(dist, { isHero, isSpeaking }) };
      }
      actor.lastBudget = budget;
      lodCounts[budget.band]++;
      physicsLodCounts[budget.physicsLod]++;
      if (budget.skinSssWeight > maxSkin) maxSkin = budget.skinSssWeight;
      if (budget.eyeOpticsWeight > maxEye) maxEye = budget.eyeOpticsWeight;
      if (budget.hairScatterWeight > maxHair) maxHair = budget.hairScatterWeight;

      // Step MetaHuman Acting Director at band-appropriate stride
      if (this.governor.shouldRunStep(budget.faceUpdateStride, actor.entityOffset)) {
        actor.lastActing = actor.acting.step(dt * budget.faceUpdateStride, {
          voiceEnergy: actor.voiceEnergy,
          allowMicroExpressions: budget.microExpressionsEnabled,
          allowPupilDilation: budget.pupilDilationEnabled,
        });
        steppedActingCount++;
      }

      // Step Rust WASM SIMD / TS Soft Physics only when not frozen and on stride
      if (
        actor.physics
        && budget.physicsLod !== 'frozen'
        && this.governor.shouldRunStep(budget.physicsTickStride, actor.entityOffset)
      ) {
        const bp: Vec3 = [actor.position[0], actor.position[1] + 0.96, actor.position[2]];
        const hp: Vec3 = [actor.position[0], actor.position[1] + 1.62, actor.position[2]];
        actor.lastPhysics = actor.physics.step({
          dt: dt * budget.physicsTickStride,
          bodyPos: bp,
          headPos: hp,
          headRot: actor.headRot,
          camPos,
          wind,
          forcedLod: budget.physicsLod,
          poseFeatures: derivePoseFleshFeatures({
            motion: actor.motion,
            phase: actor.gaitPhase,
            gaitForce: actor.gaitForce,
            muscleTone: actor.muscleTone,
            exertion: actor.exertion,
            actingTension: actor.lastActing?.bodyActing.shoulderTension ?? 0,
          }),
          gaitPhase: actor.gaitPhase,
          locomotionAmp: actor.motion === 'run' ? 1.0 : actor.motion === 'walk' ? 0.55 : 0,
        });
        steppedPhysicsCount++;
      }
    }

    // Sync peak visible hero/near-NPC optics cleanly to WebGPU TSL uniforms (`skinLightAmount`, `eyeOpticsAmount`, `hairLightAmount`)
    if (opts.webgpuUniforms) {
      syncWebGpuFaceLightUniforms(
        {
          ...(this.governor.evaluate(1.5, { isHero: true })),
          skinSssWeight: maxSkin,
          eyeOpticsWeight: maxEye,
          hairScatterWeight: maxHair,
        },
        opts.webgpuUniforms,
      );
    }

    const cpuMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    this.governor.recordFrame(opts.frameDtForGovernor ?? dt, cpuMs);

    return {
      mode,
      cutsceneHeroId: this.cutsceneHeroId,
      totalCharacters: this.actors.size,
      steppedPhysicsCount,
      steppedActingCount,
      lodCounts,
      physicsLodCounts,
      cpuMs,
      webgpuUniforms: {
        skinLightAmount: maxSkin,
        eyeOpticsAmount: maxEye,
        hairLightAmount: maxHair,
      },
    };
  }

  /**
   * Seamlessly sync Tier-0 promoted crowd agents (`PlajahCrowdSimulation` `promotedHeroes`)
   * into live `GameCharacterDirector` NPC/crowd actors — registering newly nearby agents
   * and demoting agents that walk back into instanced Tier 1–3 crowd bands.
   */
  syncCrowdPromotions(
    promoted: ReadonlyArray<{
      agentIndex: number;
      archetypeId: string;
      position: Vec3;
      speed: number;
      phase: number;
      state: number;
    }>,
    resolveDoc?: (archetypeId: string) => PlajahCharacterDoc | undefined,
  ): string[] {
    const activeIds = new Set<string>();
    const promotedIds: string[] = [];
    for (const slot of promoted) {
      const id = `crowd-hero-${slot.agentIndex}`;
      activeIds.add(id);
      promotedIds.push(id);
      let actor = this.actors.get(id);
      if (!actor) {
        actor = this.register({
          id,
          role: 'npc',
          position: [...slot.position],
          enablePhysics: false,
          characterDoc: resolveDoc?.(slot.archetypeId),
        });
      }
      actor.position = [slot.position[0], slot.position[1], slot.position[2]];
      actor.gaitPhase = slot.phase;
      actor.motion = slot.speed > 2.2 || slot.state === 4 ? 'run' : slot.speed > 0.14 ? 'walk' : 'still';
      actor.exertion = slot.state === 4 ? 0.72 : slot.speed > 2.2 ? 0.55 : slot.speed > 0.14 ? 0.2 : 0.05;
    }
    for (const id of [...this.actors.keys()]) {
      if (id.startsWith('crowd-hero-') && !activeIds.has(id)) {
        this.unregister(id);
      }
    }
    return promotedIds;
  }

  dispose(): void {
    for (const a of this.actors.values()) a.physics?.dispose();
    this.actors.clear();
  }
}

/**
 * Apex Motorsport Broadcast Anchor Preset: maps Rhea's live broadcast clip cues (`open-a`,
 * `hero-a`, `lineup-a`, `pitlane`, `signoff`, etc.) onto authentic MetaHuman broadcast acting.
 */
export function createApexBroadcastDirector(forceBackend?: 'wasm' | 'ts') {
  const director = new GameCharacterDirector('cutscene');
  const rhea = director.register(
    {
      id: 'rhea',
      role: 'anchor',
      position: [0, 0, 0],
      initialEmotion: 'confident',
      initialGaze: 'camera_lock',
    },
    forceBackend,
  );
  director.enterCutscene('rhea');

  const CLIP_EMOTIONS: Record<string, { surface: EmotionId; subtext?: EmotionId; gaze: GazeBehavior; intensity: number }> = {
    'open-a': { surface: 'confident', subtext: 'joyful', gaze: 'camera_lock', intensity: 0.96 },
    'open-b': { surface: 'joyful', subtext: 'confident', gaze: 'camera_lock', intensity: 1.0 },
    'track-a': { surface: 'focused_determined', subtext: 'confident', gaze: 'conversational', intensity: 0.92 },
    'track-b': { surface: 'focused_determined', subtext: 'warm_empathy', gaze: 'conversational', intensity: 0.92 },
    'lineup-a': { surface: 'confident', subtext: 'urgent_tense', gaze: 'camera_lock', intensity: 0.98 },
    'lineup-b': { surface: 'urgent_tense', subtext: 'confident', gaze: 'camera_lock', intensity: 1.02 },
    'hero-a': { surface: 'warm_empathy', subtext: 'focused_determined', gaze: 'camera_lock', intensity: 1.0 },
    'hero-b': { surface: 'surprised_awe', subtext: 'focused_determined', gaze: 'camera_lock', intensity: 1.04 },
    'hero-c': { surface: 'urgent_tense', subtext: 'confident', gaze: 'dominant_hold', intensity: 1.06 },
    pitlane: { surface: 'focused_determined', subtext: 'urgent_tense', gaze: 'conversational', intensity: 0.95 },
    signoff: { surface: 'confident', subtext: 'warm_empathy', gaze: 'camera_lock', intensity: 0.94 },
  };

  return {
    director,
    rhea,
    onBroadcastClipStart(clipId: string) {
      const cue = CLIP_EMOTIONS[clipId] ?? { surface: 'confident' as EmotionId, gaze: 'camera_lock' as GazeBehavior, intensity: 0.95 };
      rhea.acting.setTarget({
        surfaceEmotion: cue.surface,
        subtextEmotion: cue.subtext ?? null,
        suppression: 0.18,
        intensity: cue.intensity,
        gazeBehavior: cue.gaze,
      });
      rhea.acting.triggerPrePhonationBreath(0.28);
    },
  };
}

/**
 * Era Clash 3D Fighter & Battle Crowd Preset: high-adrenaline combat hero + multi-NPC crowd LODs.
 */
export function createEraClashCombatDirector(npcCount = 12, forceBackend?: 'wasm' | 'ts') {
  const director = new GameCharacterDirector('in_game');
  const hero = director.register(
    {
      id: 'hero-fighter',
      role: 'fighter',
      position: [0, 0, 0],
      initialEmotion: 'focused_determined',
      initialGaze: 'dominant_hold',
    },
    forceBackend,
  );
  for (let i = 0; i < npcCount; i++) {
    const ring = 4.5 + i * 2.2;
    const ang = i * 1.15;
    director.register(
      {
        id: `npc-${i}`,
        role: i < 4 ? 'npc' : 'crowd',
        position: [Math.cos(ang) * ring, 0, Math.sin(ang) * ring],
        initialEmotion: i % 2 === 0 ? 'urgent_tense' : 'angry_intense',
        initialGaze: 'guarded_dart',
      },
      forceBackend,
    );
  }
  return { director, hero };
}

/**
 * Real CPU/WASM multi-character stress profiler testing 1 Cutscene Hero + 10 / 25 / 40 In-Game
 * characters on the current machine (runs cleanly in both desktop browsers and Node tests!).
 */
export function runMultiCharacterBenchmark(opts: {
  counts?: readonly number[];
  framesPerScenario?: number;
  forceBackend?: 'wasm' | 'ts';
} = {}): MultiCharacterBenchmarkReport {
  const scenarios: Array<{ count: number; mode: CharacterQualityMode }> = [
    { count: 1, mode: 'cutscene' },
    ...(opts.counts ?? [10, 25, 40]).map((count) => ({ count, mode: 'in_game' as CharacterQualityMode })),
  ];
  const frames = Math.max(8, Math.min(60, opts.framesPerScenario ?? 24));
  const rows: MultiCharacterBenchmarkRow[] = [];
  let detectedBackend: 'wasm' | 'ts' = 'ts';

  for (const sc of scenarios) {
    const dir = new GameCharacterDirector(sc.mode);
    for (let i = 0; i < sc.count; i++) {
      // Realistic spatial distribution: hero at 2m, close squad 4-8m, mid 9-16m, crowd 18-32m
      const dist = i === 0 ? 2.0 : i < 4 ? 4.5 + i * 1.1 : i < 12 ? 8.5 + (i - 4) * 1.0 : 18.0 + (i - 12) * 0.9;
      const ang = i * 0.85;
      const a = dir.register(
        {
          id: `bench-${i}`,
          role: i === 0 ? 'hero' : i < 10 ? 'npc' : 'crowd',
          position: [Math.sin(ang) * dist, 0, -Math.cos(ang) * dist],
        },
        opts.forceBackend,
      );
      a.motion = i % 3 === 0 ? 'run' : 'walk';
      a.gaitPhase = i * 0.7;
      if (i === 0 && a.physics) detectedBackend = a.physics.backend;
    }
    if (sc.mode === 'cutscene') dir.enterCutscene('bench-0');

    // Warm-up 3 frames
    for (let w = 0; w < 3; w++) dir.stepAll(1 / 60, [0, 1.5, 0], { wind: [2.2, 0, 0.8] });

    let totalMs = 0;
    let lastLod = { full: 0, reduced: 0, frozen: 0 };
    for (let f = 0; f < frames; f++) {
      const res = dir.stepAll(1 / 60, [0, 1.5, 0], { wind: [2.5, 0.1, 1.0] });
      totalMs += res.cpuMs;
      lastLod = res.physicsLodCounts;
    }
    const avgMs = totalMs / frames;
    const perCharUs = (avgMs * 1000) / Math.max(1, sc.count);
    rows.push({
      characterCount: sc.count,
      mode: sc.mode,
      backend: detectedBackend,
      avgFrameCpuMs: Math.round(avgMs * 1000) / 1000,
      perCharUs: Math.round(perCharUs * 10) / 10,
      projectedMaxFps: Math.min(240, Math.round(1000 / Math.max(4.16, avgMs + 4.5))),
      physicsLodCounts: lastLod,
      meets60FpsCpuBudget: avgMs < 6.0,
    });
    dir.dispose();
  }

  const cutRow = rows[0];
  const crowd25 = rows.find((r) => r.characterCount === 25) ?? rows[rows.length - 1];
  const summary = `Backend ${detectedBackend.toUpperCase()} · Cutscene Hero: ${cutRow.avgFrameCpuMs.toFixed(2)} ms · ${crowd25.characterCount} In-Game NPCs: ${crowd25.avgFrameCpuMs.toFixed(2)} ms (${crowd25.perCharUs.toFixed(0)} µs/char · ${crowd25.physicsLodCounts.full} full / ${crowd25.physicsLodCounts.reduced} reduced / ${crowd25.physicsLodCounts.frozen} frozen)`;
  return { backend: detectedBackend, rows, summary };
}
