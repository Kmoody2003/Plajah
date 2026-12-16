// services/gamestudio/ariaVibeDirector.ts
//
// Wave 1 "Vibe Door" Co-Director built directly on top of AriaStudioAgent, pure undoable Ops,
// RulePlayer vocabulary, and Playkit STAGE_VISUAL_PRESETS.
//
// Design principles:
//   1. Zero-cost deterministic procedural engine by default (works locally & offline at $0 API cost).
//   2. Optional LLM tool-calling adapter (cloud Gemini/Claude or local Desktop LLamaSharp Vulkan)
//      strictly constrained to emit validated pure JSON Ops — never arbitrary raw DOM/project mutation.
//   3. Every turn produces ONE atomic undoable `batch` Op validated through `validateProject` before return.

import type { QualityTier } from '../../playkit/core/engine';
import { STAGE_VISUAL_PRESETS } from '../../playkit/render/pipeline';
import { AriaStudioAgent, type AriaProductionResult } from './ariaAgent';
import { createModeBehavior, dryRunBehavior } from './behaviorSandbox';
import { applyOp, type Op } from './ops';
import { newPath } from './paths';
import {
  DEFAULT_PHYSICS,
  type GameLevel,
  type GameProject,
  type LevelPhysics,
  type Look,
  type PathKind,
  type PathSurface,
  type Rule,
  type ScriptBehavior,
  type Vec3,
  type WeatherKind,
} from './schema';
import { validateProject } from './validate';

export interface VibeRemixChip {
  id: string;
  label: string;
  prompt: string;
  category: 'physics' | 'look' | 'world' | 'gameplay';
}

export const VIBE_REMIX_CHIPS: readonly VibeRemixChip[] = [
  { id: 'koth', label: 'King of the Hill', prompt: 'Start King of the Hill mode to 50 points', category: 'gameplay' },
  { id: 'lava', label: 'Floor Is Lava', prompt: 'Turn on Floor Is Lava mode with high jump', category: 'gameplay' },
  { id: 'tag', label: 'Arena Tag', prompt: 'Start a multiplayer Arena Tag game with speed boost', category: 'gameplay' },
  { id: 'orb-rush', label: 'Orb Rush', prompt: 'Start an Orb Rush coin hunt to 10 orbs', category: 'gameplay' },
  { id: 'jump-pads', label: 'Jump Pads', prompt: 'Add Jump Pad Chaos boost pads around the arena', category: 'gameplay' },
  { id: 'lunar', label: 'Lunar Gravity', prompt: 'Set gravity to lunar low gravity with double jump', category: 'physics' },
  { id: 'turbo', label: 'Turbo Speed', prompt: 'Double player speed and make surfaces bouncy', category: 'physics' },
  { id: 'neon-storm', label: 'Neon Storm', prompt: 'Switch to neon atelier night with neon-mist storm', category: 'look' },
  { id: 'music-synth', label: 'Synthwave Beat', prompt: 'Play neon synthwave boss music at 128 bpm', category: 'look' },
  { id: 'music-lofi', label: 'Chill Lofi', prompt: 'Set music to chill garden lofi at 92 bpm', category: 'look' },
  { id: 'storybook', label: 'Sunlit Garden', prompt: 'Switch to storybook garden bright sunny weather', category: 'look' },
  { id: 'tavern', label: 'Spawn Tavern', prompt: 'Build a Fable dark-fantasy tavern with walkable interior', category: 'world' },
  { id: 'track', label: 'Neon Track Loop', prompt: 'Draw a looping asphalt race track around the arena', category: 'world' },
  { id: 'boss-wave', label: 'Boss Wave Rule', prompt: 'When the level starts spawn a wave of 5 enemies and start a 60 second timer', category: 'gameplay' },
  { id: 'reset-physics', label: 'Reset Physics', prompt: 'Reset physics to normal Earth gravity and normal speed', category: 'physics' },
];

export type VibeToolCall =
  | { tool: 'set_physics'; physics: LevelPhysics }
  | { tool: 'set_look'; look: Look }
  | { tool: 'add_rule'; rule: Rule }
  | { tool: 'put_behavior'; behavior: ScriptBehavior }
  | { tool: 'remove_behavior'; behaviorId: string }
  | { tool: 'produce_asset'; prompt: string; pos?: Vec3; tier?: QualityTier }
  | { tool: 'draw_path'; kind: PathKind; points: Vec3[]; closed?: boolean; width?: number; surface?: PathSurface; name?: string };

export interface VibeLlmAdapter {
  /** Optional model planner (cloud or local NativeLlmService). Must return structured VibeToolCalls. */
  plan(input: { prompt: string; contextSummary: string }): Promise<VibeToolCall[]>;
}

export interface VibeTurnRequest {
  prompt: string;
  project: GameProject;
  levelId: string;
  /** Player or camera anchor so new assets/paths spawn right in front of the creator. */
  anchorPos?: Vec3;
  targetTier?: QualityTier;
  authorUid?: string;
}

export interface VibeTurnResult {
  ok: boolean;
  /** One atomic undoable Op (usually a `batch`) ready for History.apply() and realtime broadcast. */
  op: Op | null;
  summary: string;
  appliedSteps: string[];
  qaNotes: string[];
  producedAssets: AriaProductionResult[];
  /** Validation errors if the planned batch failed project validation (op will be null). */
  errors?: string[];
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function uid(prefix: string, seq: number): string {
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}`;
}

function summarizeContext(project: GameProject, level: GameLevel, anchorPos?: Vec3): string {
  return JSON.stringify({
    project: project.name,
    template: project.template,
    runtime: project.runtime.game,
    level: level.name,
    instances: level.instances.length,
    paths: (level.paths ?? []).length,
    rules: level.rules.length,
    behaviors: (level.behaviors ?? []).map(b => ({ id: b.id, name: b.name, mode: b.mode, enabled: b.enabled })),
    look: level.look,
    physics: level.physics ?? DEFAULT_PHYSICS,
    anchorPos: anchorPos ?? [0, 0, 0],
    presets: Object.keys(STAGE_VISUAL_PRESETS),
  });
}

/** Deterministic intent parser converting natural-language game vibe prompts into typed tool calls at $0 cost. */
export function parseDeterministicVibeCalls(
  prompt: string,
  level: GameLevel,
  anchorPos: Vec3 = [0, 0, 0],
  seqBase = 1,
  targetTier: QualityTier = 'medium',
): VibeToolCall[] {
  const raw = prompt.trim();
  const text = raw.toLowerCase();
  const calls: VibeToolCall[] = [];
  let seq = seqBase;

  // 1. Physics intents
  const physics: LevelPhysics = {};
  if (/\b(reset physics|normal gravity|earth gravity|default physics|normal speed)\b/.test(text)) {
    physics.gravity = DEFAULT_PHYSICS.gravity;
    physics.timeScale = DEFAULT_PHYSICS.timeScale;
    physics.playerSpeedMult = DEFAULT_PHYSICS.playerSpeedMult;
    physics.jumpMult = DEFAULT_PHYSICS.jumpMult;
    physics.bounciness = DEFAULT_PHYSICS.bounciness;
  } else {
    const explicitGrav = text.match(/gravity\s*(?:to|=|at)?\s*(-?\d+(?:\.\d+)?)/);
    if (explicitGrav) {
      const val = Number(explicitGrav[1]);
      physics.gravity = clamp(val > 0 && !/antigrav|upward|reverse/.test(text) ? -val : val, -50, 20);
    } else if (/\b(zero[- ]?g|zero gravity|weightless|no gravity)\b/.test(text)) {
      physics.gravity = -0.2;
    } else if (/\b(lunar|moon|low gravity|floaty)\b/.test(text)) {
      physics.gravity = -1.62;
    } else if (/\b(heavy gravity|high gravity|crushing gravity)\b/.test(text)) {
      physics.gravity = -19.6;
    }

    if (/\b(slow[- ]?mo|slow motion|bullet[- ]?time)\b/.test(text)) {
      physics.timeScale = 0.4;
    } else if (/\b(fast forward|hyper time|double time)\b/.test(text)) {
      physics.timeScale = 1.6;
    }

    if (/\b(turbo|double (?:player )?speed|super speed|fast speed|speed boost)\b/.test(text)) {
      physics.playerSpeedMult = 2.0;
    } else if (/\b(slow walk|half speed|sluggish)\b/.test(text)) {
      physics.playerSpeedMult = 0.55;
    }

    if (/\b(double jump|super jump|high jump|giant jump|mega jump)\b/.test(text)) {
      physics.jumpMult = 2.0;
    }

    if (/\b(bounc(?:y|e|ier)|trampoline|rubber)\b/.test(text)) {
      physics.bounciness = 0.9;
    }
  }
  if (Object.keys(physics).length > 0) {
    calls.push({ tool: 'set_physics', physics });
  }

  // 2. Look / Atmosphere / Weather / Soundtrack intents
  const look: Look = {};
  if (/\b(neon atelier|cyberpunk|neon night|synthwave)\b/.test(text)) {
    look.preset = 'parlor-atelier-3d';
    look.skyPreset = 'neon-night';
    look.sunElevation = -12;
  } else if (/\b(fable|sanctum|dark fantasy|void|twilight)\b/.test(text) && !/\btavern\b/.test(text)) {
    look.preset = 'fable-void-sanctum';
    look.skyPreset = 'amber-twilight';
    look.sunElevation = 10;
  } else if (/\b(storybook|garden|sunny|lush)\b/.test(text)) {
    look.preset = 'kith-storybook-garden';
    look.skyPreset = 'clear-day';
    look.sunElevation = 52;
  } else if (/\b(stadium|primetime|floodlight|broadcast)\b/.test(text)) {
    look.preset = 'firstlight-primetime-stadium';
    look.skyPreset = 'stadium-night';
    look.sunElevation = -5;
  } else if (/\b(candlelit|cozy hearth)\b/.test(text)) {
    look.preset = 'parlor-fable-tavern-3d';
    look.skyPreset = 'hearth-dusk';
    look.sunElevation = 6;
  }

  let weather: WeatherKind | undefined;
  if (/\b(neon[- ]?mist|cyber fog)\b/.test(text)) weather = 'neon-mist';
  else if (/\b(storm|stormy|thunder|lightning)\b/.test(text)) weather = 'storm';
  else if (/\b(rain|rainy|drizzle)\b/.test(text)) weather = 'rain';
  else if (/\b(snow|snowy|blizzard|winter)\b/.test(text)) weather = 'snow';
  else if (/\b(clear sky|clear weather|sunny)\b/.test(text)) weather = 'clear';
  if (weather) look.weather = weather;

  if (/\b(foggy|heavy fog|misty|thick fog)\b/.test(text)) look.fogDensity = 0.65;
  else if (/\b(no fog|clear fog|crisp air)\b/.test(text)) look.fogDensity = 0.05;

  if (/\b(midnight|night|dark night)\b/.test(text) && look.sunElevation === undefined) look.sunElevation = -18;
  else if (/\b(sunset|golden hour|dusk)\b/.test(text) && look.sunElevation === undefined) look.sunElevation = 7;
  else if (/\b(noon|high noon|midday)\b/.test(text) && look.sunElevation === undefined) look.sunElevation = 72;

  if (/\b(bright|brighter)\b/.test(text)) look.exposure = 1.35;
  else if (/\b(moody|dim|darker)\b/.test(text)) look.exposure = 0.8;

  const musicMatch = raw.match(/(?:music|soundtrack|beats?|song)\s*(?:to|like|:)?\s*([^.,;]+)/i);
  if (musicMatch && musicMatch[1].trim().length >= 3) {
    look.musicPrompt = musicMatch[1].trim().slice(0, 80);
  } else if (/\b(play|switch|set|add)\b.*\b(music|soundtrack|beat|lofi|lo-fi|synthwave|dnb|drum and bass|eurobeat|techno|choir)\b/.test(text) || /\b\d{2,3}\s*bpm\b/.test(text)) {
    look.musicPrompt = raw.slice(0, 80);
  }

  if (Object.keys(look).length > 0) {
    calls.push({ tool: 'set_look', look });
  }

  // 3. Path / Track drawing intents
  if (/\b(race track|racetrack|circuit|looping.*track|draw.*track|add.*road|draw.*road|add.*river|draw.*river|dirt trail|draw.*trail)\b/.test(text)) {
    const kind: PathKind = /\briver\b/.test(text) ? 'river' : /\b(track|circuit|racetrack)\b/.test(text) ? 'track' : /\broad\b/.test(text) ? 'road' : 'trail';
    const closed = /\b(loop|looping|circuit|oval|around)\b/.test(text) || kind === 'track';
    const surface: PathSurface | undefined =
      /\bobsidian\b/.test(text) ? 'obsidian'
        : /\bsnow\b/.test(text) ? 'snow'
          : /\bmarble\b/.test(text) ? 'marble'
            : /\bplanks|wood\b/.test(text) ? 'planks'
              : /\bdirt\b/.test(text) ? 'dirt'
                : /\bgravel\b/.test(text) ? 'gravel'
                  : kind === 'track' || /\basphalt\b/.test(text) ? 'asphalt'
                    : undefined;
    const [ax, ay, az] = anchorPos;
    const r = kind === 'track' ? 28 : 18;
    const points: Vec3[] = closed
      ? [
          [ax + r, ay, az],
          [ax + r * 0.5, ay, az + r],
          [ax - r * 0.5, ay, az + r],
          [ax - r, ay, az],
          [ax - r * 0.5, ay, az - r],
          [ax + r * 0.5, ay, az - r],
        ]
      : [
          [ax - r, ay, az],
          [ax, ay, az + r * 0.4],
          [ax + r, ay, az],
        ];
    calls.push({
      tool: 'draw_path',
      kind,
      points,
      closed,
      width: kind === 'track' ? 10 : kind === 'road' ? 7 : 4,
      surface,
      name: kind === 'track' ? 'Vibe Circuit' : kind === 'river' ? 'Vibe River' : kind === 'road' ? 'Vibe Road' : 'Vibe Trail',
    });
  }

  // 4. Gameplay Rule intents
  const ruleActions: Rule['do'] = [];
  const waveMatch = text.match(/wave\s+of\s+(\d+)\s*([a-z0-9_-]*)/);
  if (waveMatch || /\b(spawn.*wave|enemy wave)\b/.test(text)) {
    const count = clamp(Number(waveMatch?.[1] ?? 5), 1, 25);
    const who = (waveMatch?.[2] && !/enemies?|foes?|mobs?/.test(waveMatch[2])) ? waveMatch[2] : 'raider';
    ruleActions.push({ action: 'spawnWave', count, who });
  }
  if (/\b(boss wave|spawn.*boss|bring in.*boss)\b/.test(text)) {
    ruleActions.push({ action: 'spawnBoss', who: 'guardian' });
  }
  const timerMatch = text.match(/(\d+)\s*(?:s|sec|second|seconds)\s*timer|timer\s*(?:of|for)?\s*(\d+)/);
  if (timerMatch) {
    const seconds = clamp(Number(timerMatch[1] ?? timerMatch[2] ?? 60), 5, 3600);
    ruleActions.push({ action: 'startTimer', seconds });
  }
  if (/\b(win the level|win when)\b/.test(text)) {
    ruleActions.push({ action: 'winLevel' });
  }
  if (/\b(slow motion on|slow-mo on)\b/.test(text)) {
    ruleActions.push({ action: 'slowMotion', seconds: 2.5 });
  }
  const toastMatch = raw.match(/(?:say|show text|announce|toast)\s+"([^"]+)"/i);
  if (toastMatch) {
    ruleActions.push({ action: 'showText', text: toastMatch[1].slice(0, 120) });
  }

  if (ruleActions.length > 0) {
    const event =
      /\b(reach|enter|goal|zone)\b/.test(text) && level.zones.length > 0
        ? { event: 'enterZone', zone: level.zones[0].id }
        : /\b(all enemies|every enemy|clear all)\b/.test(text)
          ? { event: 'allEnemiesDown' }
          : /\b(timer runs out|time up)\b/.test(text)
            ? { event: 'timerEnds' }
            : /\bparry|clash\b/.test(text)
              ? { event: 'parryClash' }
              : { event: 'levelStart' };
    calls.push({
      tool: 'add_rule',
      rule: { id: uid('rule', seq++), enabled: true, when: event, if: [], do: ruleActions },
    });
  }

  // 4b. Sandboxed Multiplayer Game Mode / Behavior intents (Wave 2)
  const targetNumMatch = text.match(/\b(?:to|first to|target|collect)\s+(\d+)\s*(?:pts?|points?|orbs?|coins?)?/);
  const parsedTarget = targetNumMatch ? clamp(Number(targetNumMatch[1]), 3, 500) : undefined;

  if (/\b(clear|stop|remove|disable)\s+(?:all\s+)?(?:game\s*modes?|modes?|behaviors?)\b/.test(text)) {
    for (const b of level.behaviors ?? []) {
      calls.push({ tool: 'remove_behavior', behaviorId: b.id });
    }
  } else {
    if (/\b(king of the hill|koth|capture (?:the )?(?:hill|zone|point))\b/.test(text)) {
      calls.push({
        tool: 'put_behavior',
        behavior: createModeBehavior('king-of-the-hill', {
          center: [Math.round(anchorPos[0] * 10) / 10, Math.round(anchorPos[1] * 10) / 10, Math.round(anchorPos[2] * 10) / 10],
          targetScore: parsedTarget ?? 50,
        }),
      });
    }
    if (/\b(floor is lava|rising lava|lava mode|hot lava)\b/.test(text)) {
      calls.push({
        tool: 'put_behavior',
        behavior: createModeBehavior('floor-is-lava', {
          targetScore: parsedTarget ?? 60,
        }),
      });
    }
    if (/\b(arena tag|tag mode|tag game|play tag|freeze tag|infection tag)\b/.test(text)) {
      calls.push({
        tool: 'put_behavior',
        behavior: createModeBehavior('tag', {
          targetScore: parsedTarget ?? 50,
        }),
      });
    }
    if (/\b(jump pads?|boost pads?|trampoline pads?|launch pads?)\b/.test(text)) {
      calls.push({
        tool: 'put_behavior',
        behavior: createModeBehavior('jump-pad-chaos', {
          center: [Math.round(anchorPos[0] * 10) / 10, Math.round(anchorPos[1] * 10) / 10, Math.round(anchorPos[2] * 10) / 10],
        }),
      });
    }
    if (/\b(coin rush|orb rush|orb hunt|coin hunt|collectathon|collect orbs|collect coins)\b/.test(text)) {
      calls.push({
        tool: 'put_behavior',
        behavior: createModeBehavior('coin-rush', {
          center: [Math.round(anchorPos[0] * 10) / 10, Math.round(anchorPos[1] * 10) / 10, Math.round(anchorPos[2] * 10) / 10],
          targetScore: parsedTarget ?? 10,
        }),
      });
    }
  }

  // 5. 3D Asset / World Building intents (delegates to AriaStudioAgent's real CAD/BIM/Vegetation/Organic/Hard-Surface pipelines!)
  const wantsAsset = /\b(build|spawn|place|add|create|make)\b/.test(text) &&
    /\b(tavern|cathedral|house|castle|tower|keep|shrine|bunker|workshop|stadium|building|temple|tree|oak|pine|willow|forest|grove|bush|kart|car|vehicle|sword|blade|rifle|weapon|chair|table|chest|guardian|dragon|statue|archangel|stage|parlor|monster|creature|ramp|bridge|gate)\b/.test(text);
  const onlyNonAssetIntent = calls.length > 0 && !wantsAsset;
  if (wantsAsset || (!onlyNonAssetIntent && calls.length === 0)) {
    const offset = (level.instances.length % 8) * 3.5;
    calls.push({
      tool: 'produce_asset',
      prompt: raw,
      pos: [Math.round((anchorPos[0] + offset) * 10) / 10, anchorPos[1], Math.round((anchorPos[2] - 6) * 10) / 10],
      tier: targetTier,
    });
  }

  return calls;
}

export class AriaVibeDirector {
  readonly assetAgent: AriaStudioAgent;
  private seq = 1;

  constructor(opts: { assetAgent?: AriaStudioAgent; privateLlm?: VibeLlmAdapter } = {}) {
    this.assetAgent = opts.assetAgent ?? new AriaStudioAgent();
    this.llm = opts.privateLlm;
  }

  private readonly llm?: VibeLlmAdapter;

  /** Execute one natural-language Vibe prompt and return a validated, atomic undoable Op batch. */
  async direct(req: VibeTurnRequest): Promise<VibeTurnResult> {
    const prompt = req.prompt.trim();
    if (!prompt) {
      return { ok: false, op: null, summary: 'Type what you want to change in the world.', appliedSteps: [], qaNotes: [], producedAssets: [], errors: ['Empty prompt'] };
    }
    const level = req.project.levels.find(l => l.id === req.levelId);
    if (!level) {
      return { ok: false, op: null, summary: `Level "${req.levelId}" was not found.`, appliedSteps: [], qaNotes: [], producedAssets: [], errors: [`Unknown level "${req.levelId}"`] };
    }

    const anchorPos: Vec3 = req.anchorPos ?? [0, 0, 0];
    const targetTier: QualityTier = req.targetTier ?? 'medium';

    let calls: VibeToolCall[] = [];
    if (this.llm) {
      try {
        calls = await this.llm.plan({ prompt, contextSummary: summarizeContext(req.project, level, anchorPos) });
      } catch {
        calls = [];
      }
    }
    if (!calls.length) {
      calls = parseDeterministicVibeCalls(prompt, level, anchorPos, this.seq, targetTier);
    }

    const ops: Op[] = [];
    const appliedSteps: string[] = [];
    const qaNotes: string[] = [];
    const producedAssets: AriaProductionResult[] = [];
    const takenIds = [
      ...level.markers.map(m => m.id),
      ...level.instances.map(i => i.id),
      ...(level.paths ?? []).map(p => p.id),
      ...level.zones.map(z => z.id),
      ...level.rules.map(r => r.id),
      ...(level.behaviors ?? []).map(b => b.id),
    ];

    for (const call of calls) {
      this.seq++;
      switch (call.tool) {
        case 'set_physics': {
          const clean: LevelPhysics = {};
          if (call.physics.gravity !== undefined) clean.gravity = clamp(Number(call.physics.gravity), -50, 20);
          if (call.physics.timeScale !== undefined) clean.timeScale = clamp(Number(call.physics.timeScale), 0.05, 5);
          if (call.physics.playerSpeedMult !== undefined) clean.playerSpeedMult = clamp(Number(call.physics.playerSpeedMult), 0.1, 10);
          if (call.physics.jumpMult !== undefined) clean.jumpMult = clamp(Number(call.physics.jumpMult), 0.1, 10);
          if (call.physics.bounciness !== undefined) clean.bounciness = clamp(Number(call.physics.bounciness), 0, 2);
          ops.push({ op: 'setPhysics', levelId: level.id, physics: clean });
          appliedSteps.push(`Physics (${Object.entries(clean).map(([k, v]) => `${k}=${v}`).join(', ')})`);
          break;
        }
        case 'set_look': {
          const clean: Look = { ...call.look };
          if (clean.exposure !== undefined) clean.exposure = clamp(Number(clean.exposure), 0.15, 4);
          if (clean.fogDensity !== undefined) clean.fogDensity = clamp(Number(clean.fogDensity), 0, 1);
          if (clean.sunElevation !== undefined) clean.sunElevation = clamp(Number(clean.sunElevation), -90, 90);
          ops.push({ op: 'setLook', levelId: level.id, look: clean });
          appliedSteps.push(`Look (${Object.entries(clean).map(([k, v]) => `${k}=${v}`).join(', ')})`);
          break;
        }
        case 'add_rule': {
          const rule: Rule = { ...call.rule, id: call.rule.id || uid('rule', this.seq) };
          if (takenIds.includes(rule.id)) rule.id = uid('rule', this.seq + 100);
          takenIds.push(rule.id);
          ops.push({ op: 'putRule', levelId: level.id, rule });
          appliedSteps.push(`Rule (${rule.when.event} -> ${rule.do.map(a => a.action).join(', ')})`);
          break;
        }
        case 'put_behavior': {
          const bh: ScriptBehavior = {
            ...call.behavior,
            id: call.behavior.id || uid('mode', this.seq),
          };
          const dry = dryRunBehavior(bh, 10);
          if (!dry.ok) {
            qaNotes.push(`Blocked behavior "${bh.name}": ${dry.errors.join('; ')}`);
            return {
              ok: false,
              op: null,
              summary: `Blocked unsafe behavior "${bh.name}": ${dry.errors[0] ?? 'failed sandbox dry-run'}`,
              appliedSteps,
              qaNotes,
              producedAssets,
              errors: dry.errors,
            };
          }
          qaNotes.push(`Sandbox dry-run OK for "${bh.name}" (max ${dry.maxTickMs.toFixed(2)} ms/tick)`);
          ops.push({ op: 'putBehavior', levelId: level.id, behavior: bh });
          appliedSteps.push(`Mode "${bh.name}" (${bh.mode})`);
          break;
        }
        case 'remove_behavior': {
          if ((level.behaviors ?? []).some(b => b.id === call.behaviorId)) {
            ops.push({ op: 'removeBehavior', levelId: level.id, behaviorId: call.behaviorId });
            appliedSteps.push(`Removed mode ${call.behaviorId}`);
          }
          break;
        }
        case 'draw_path': {
          const created = newPath(call.kind, call.points, takenIds, Boolean(call.closed));
          if (call.width !== undefined) created.width = clamp(Number(call.width), 0.5, 60);
          if (call.surface) created.surface = call.surface;
          if (call.name) created.name = call.name;
          takenIds.push(created.id);
          ops.push({ op: 'putPath', levelId: level.id, path: created });
          appliedSteps.push(`${created.name ?? created.kind} (${created.points.length} pts${created.closed ? ', loop' : ''})`);
          break;
        }
        case 'produce_asset': {
          const res = this.assetAgent.produce({
            prompt: call.prompt,
            targetTier: call.tier ?? targetTier,
            targetLevelId: level.id,
            placeAt: call.pos ?? anchorPos,
            authorUid: req.authorUid,
          });
          producedAssets.push(res);
          qaNotes.push(...res.qa.notes);
          if (res.projectOp) {
            if (res.projectOp.op === 'putInstance') {
              const inst = { ...res.projectOp.instance };
              if (takenIds.includes(inst.id)) inst.id = uid('aria', this.seq);
              takenIds.push(inst.id);
              ops.push({ op: 'putInstance', levelId: level.id, instance: inst });
            } else {
              ops.push(res.projectOp);
            }
            appliedSteps.push(res.summarySentence);
          }
          break;
        }
      }
    }

    if (ops.length === 0) {
      return { ok: false, op: null, summary: 'Aria could not turn that into a level edit.', appliedSteps: [], qaNotes, producedAssets };
    }

    const label = `Aria Vibe: ${prompt.length > 56 ? `${prompt.slice(0, 53)}…` : prompt}`;
    const batchOp: Op = ops.length === 1 ? ops[0] : { op: 'batch', label, ops };

    // Atomic dry-run + project validation before committing or broadcasting to peers.
    try {
      const next = applyOp(req.project, batchOp).project;
      const v = validateProject(next);
      if (!v.ok) {
        return {
          ok: false,
          op: null,
          summary: `Blocked invalid edit: ${v.errors[0].path} ${v.errors[0].message}`,
          appliedSteps,
          qaNotes,
          producedAssets,
          errors: v.errors.map(e => `${e.path}: ${e.message}`),
        };
      }
    } catch (e) {
      return {
        ok: false,
        op: null,
        summary: `Edit failed: ${(e as Error).message}`,
        appliedSteps,
        qaNotes,
        producedAssets,
        errors: [(e as Error).message],
      };
    }

    return {
      ok: true,
      op: batchOp,
      summary: `Applied ${appliedSteps.join(' · ')}`,
      appliedSteps,
      qaNotes,
      producedAssets,
    };
  }
}
