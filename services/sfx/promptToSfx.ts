/**
 * services/sfx/promptToSfx.ts — Natural-language Prompt → 4-Layer Performative SfxDesign Compiler.
 *
 * Turns descriptive prompts like:
 *   "heavy wet bone-crunch punch in a tiled subway tunnel"
 *   "rainy midnight cafe crowd with distant thunder"
 *   "sci-fi hydraulic airlock door slam with metallic ring"
 * into an instant, playable, 4-layer performative multi-engine design (Transient + Body + Texture + Tail)
 * with meaningful XY macro axes and deterministic variation seeds.
 */

import { hashStringToSeed, seededRng, clamp } from './dspCore';
import { createPlajahOwnedRights } from './rights';
import { inferUcsCategory } from './ucsTaxonomy';
import {
  DEFAULT_MASTER_CHAIN,
  LAYER_COLORS,
  type ProceduralEngineId,
  type ProceduralRecipe,
  type SfxDesign,
  type SfxLayer,
} from './types';

function makeLayer(
  id: string,
  name: string,
  role: SfxLayer['role'],
  colorIndex: number,
  procedural: ProceduralRecipe,
  overrides: Partial<SfxLayer> = {},
): SfxLayer {
  return {
    id,
    name,
    role,
    color: LAYER_COLORS[colorIndex % LAYER_COLORS.length],
    sourceKind: 'procedural',
    procedural,
    enabled: true,
    muted: false,
    solo: false,
    offsetSec: 0,
    trimStartSec: 0,
    fadeInSec: 0.002,
    fadeOutSec: 0.02,
    gainDb: 0,
    pan: 0,
    pitchSemis: 0,
    rate: 1,
    reverse: false,
    loop: !!procedural.seamlessLoop,
    hpfHz: 0,
    lpfHz: 0,
    xyWeightX: 0,
    xyWeightY: 0,
    ...overrides,
  };
}

/** Compile any text prompt into a complete 4-layer performative SfxDesign immediately (0 ms network). */
export function compilePromptToSfxDesign(
  prompt: string,
  opts: { durationSec?: number; sampleRate?: number; seed?: number; seamlessLoop?: boolean } = {},
): SfxDesign {
  const clean = (prompt || 'cinematic impact punch').trim();
  const lower = clean.toLowerCase();
  const { category, subcategory } = inferUcsCategory(clean);
  const seed = opts.seed ?? hashStringToSeed(lower);
  const now = new Date().toISOString();

  // Semantic acoustic modifiers parsed from the prompt
  const isHeavy = /\b(heavy|massive|huge|giant|deep|brutal|hard|bass|sub|colossal|loud)\b/.test(lower);
  const isLight = /\b(light|soft|subtle|quiet|gentle|small|tiny|delicate|distant|far)\b/.test(lower);
  const isWet = /\b(wet|crunch|bone|blood|flesh|squish|mud|puddle|splash)\b/.test(lower);
  const isMetal = /\b(metal|steel|iron|armor|sword|blade|clang|tin|grate|chain|hydraulic|bulkhead)\b/.test(lower);
  const isWood = /\b(wood|wooden|cabin|floor|plank|bat|knock|twig|branch)\b/.test(lower);
  const isGlass = /\b(glass|window|shatter|crystal|bottle|ceramic)\b/.test(lower);
  const isReverbSpace = /\b(tunnel|subway|cathedral|hall|cave|cavern|stadium|canyon|arena|warehouse|echo)\b/.test(lower);
  const isContinuous =
    opts.seamlessLoop === true ||
    category === 'AMB' ||
    category === 'ROOM' ||
    category === 'CROWD' ||
    category === 'WETH' ||
    category === 'FIRE' ||
    (category === 'WATR' && !/splash|dive|drop|drip/.test(lower)) ||
    /\b(ambience|ambient|room tone|loop|crowd|rain|wind|ocean|stream|fire|campfire|hum|drone)\b/.test(lower);

  const defaultDur = isContinuous ? 6.0 : category === 'EXPL' || category === 'CINE' ? 2.4 : category === 'WSH' ? 1.1 : 0.85;
  const durationSec = clamp(opts.durationSec ?? defaultDur, 0.15, 30);

  const weight = clamp((isHeavy ? 0.88 : isLight ? 0.32 : 0.62), 0.1, 1);
  const hard = clamp((isHeavy || isMetal || isWet ? 0.85 : isLight ? 0.32 : 0.6), 0.1, 1);
  const bright = clamp((isMetal || isGlass ? 0.82 : isHeavy ? 0.48 : 0.6), 0.1, 1);
  const dist = clamp((isReverbSpace ? 0.55 : isLight ? 0.45 : 0.14), 0, 0.9);
  const variant = [
    isWet ? 'wet_bone' : '',
    isMetal ? 'metal' : '',
    isWood ? 'wood' : '',
    isGlass ? 'glass' : '',
    /slap|whip/.test(lower) ? 'slap' : '',
    /thunder|storm/.test(lower) ? 'thunder' : '',
    /stadium|roar|cheer/.test(lower) ? 'stadium' : '',
    /applause|clap/.test(lower) ? 'applause' : '',
    /cafe|coffee|restaurant/.test(lower) ? 'cafe' : '',
    /subway|tunnel/.test(lower) ? 'subway' : '',
    /cathedral|hall/.test(lower) ? 'cathedral' : '',
    /office|fluorescent|server/.test(lower) ? 'fluorescent' : '',
    /tin|roof/.test(lower) ? 'tin' : '',
    /window/.test(lower) ? 'window' : '',
    /ocean|surf|wave/.test(lower) ? 'ocean' : '',
    /splash|dive/.test(lower) ? 'splash' : '',
    /underwater|submerged/.test(lower) ? 'underwater' : '',
    /gravel|snow|leaves/.test(lower) ? 'gravel' : '',
    /cloth|fabric|rustle|paper/.test(lower) ? 'cloth' : '',
    /creak|hinge/.test(lower) ? 'creak' : '',
    /hydraulic|airlock|bulkhead/.test(lower) ? 'hydraulic' : '',
    /gun|shot|pistol|rifle/.test(lower) ? 'gun' : '',
    /growl|roar|monster|beast/.test(lower) ? 'growl' : '',
    /bird|owl/.test(lower) ? 'bird' : '',
    /riser|build/.test(lower) ? 'riser' : '',
    /braam|horn/.test(lower) ? 'braam' : '',
    /click|ui|confirm|hud/.test(lower) ? 'ui' : '',
    /starship|drone|forcefield|portal/.test(lower) ? 'drone' : '',
    /glitch|telemetry/.test(lower) ? 'glitch' : '',
    /vehicle|car|jet/.test(lower) ? 'vehicle' : '',
    /sword|blade/.test(lower) ? 'sword' : '',
    /howl|whistle|blizzard/.test(lower) ? 'howl' : '',
  ]
    .filter(Boolean)
    .join('_') || subcategory.toLowerCase();

  let layers: SfxLayer[] = [];
  let xLabel = 'Size / Tone';
  let yLabel = 'Intensity / Force';

  if (category === 'FGHT' || category === 'WEAP') {
    xLabel = 'Surface / Flesh ↔ Metal';
    yLabel = 'Impact Force';
    layers = [
      makeLayer('layer-a', 'Impact Snap / Slap', 'transient', 0, {
        engine: 'impact_punch',
        variant: isWet ? 'wet_bone' : isMetal ? 'metal' : 'slap',
        baseFreqHz: isMetal ? 340 : 180,
        brightness: bright,
        hardness: clamp(hard + 0.15, 0, 1),
        weight: 0.35,
        density: isWet ? 0.85 : 0.45,
        distance: 0.05,
        chaos: 0.35,
        width: 0.55,
      }, { gainDb: -1, hpfHz: 180, xyWeightX: 0.3, xyWeightY: 0.5 }),
      makeLayer('layer-b', 'Visceral Body Weight', 'body', 1, {
        engine: 'impact_punch',
        variant: variant || 'heavy_body',
        baseFreqHz: isHeavy ? 68 : 95,
        brightness: 0.35,
        hardness: hard,
        weight: clamp(weight + 0.15, 0, 1),
        density: 0.3,
        distance: 0.05,
        chaos: 0.25,
        width: 0.2,
      }, { gainDb: 1, lpfHz: 950, xyWeightX: -0.35, xyWeightY: 0.6 }),
      makeLayer('layer-c', isWet ? 'Bone Crunch / Foley' : 'Pre-Hit Whoosh & Grit', 'texture', 2, {
        engine: isMetal ? 'mechanical_door' : isWet ? 'footstep_foley' : 'whoosh_passby',
        variant: isMetal ? 'metal' : isWet ? 'gravel' : 'sword',
        baseFreqHz: isMetal ? 420 : 280,
        brightness: bright,
        hardness: hard,
        weight: 0.4,
        density: 0.7,
        distance: 0.1,
        chaos: 0.5,
        width: 0.7,
      }, { gainDb: -5, offsetSec: isWet ? 0.012 : 0, xyWeightX: 0.25, xyWeightY: 0.4 }),
      makeLayer('layer-d', isReverbSpace ? 'Tunnel / Hall Tail' : 'Sub Air Tail', 'tail', 3, {
        engine: isReverbSpace ? 'room_tone' : 'cinema_ui',
        variant: isReverbSpace ? 'subway' : 'boom',
        baseFreqHz: 52,
        brightness: 0.35,
        hardness: 0.3,
        weight: 0.85,
        density: 0.4,
        distance: clamp(dist + 0.35, 0.2, 0.9),
        chaos: 0.2,
        width: 0.85,
      }, { gainDb: -8, offsetSec: 0.015, xyWeightX: -0.1, xyWeightY: 0.25 }),
    ];
  } else if (category === 'CROWD') {
    xLabel = 'Crowd Size / Distance';
    yLabel = 'Excitement / Energy';
    layers = [
      makeLayer('layer-a', 'Near Conversational Walla', 'transient', 0, {
        engine: 'crowd_walla',
        variant,
        baseFreqHz: 170,
        brightness: bright,
        hardness: 0.55,
        weight: 0.45,
        density: 0.68,
        distance: 0.08,
        chaos: 0.5,
        width: 0.85,
        seamlessLoop: true,
      }, { gainDb: 0, hpfHz: 110, xyWeightX: -0.25, xyWeightY: 0.45 }),
      makeLayer('layer-b', 'Deep Crowd Murmur Bed', 'body', 1, {
        engine: 'crowd_walla',
        variant: 'stadium',
        baseFreqHz: 120,
        brightness: 0.38,
        hardness: 0.35,
        weight: 0.72,
        density: 0.88,
        distance: 0.35,
        chaos: 0.4,
        width: 0.92,
        seamlessLoop: true,
      }, { gainDb: -4, lpfHz: 2400, xyWeightX: 0.4, xyWeightY: 0.5 }),
      makeLayer('layer-c', 'Room Interior & Footsteps', 'texture', 2, {
        engine: 'room_tone',
        variant: isReverbSpace ? 'cathedral' : 'office',
        baseFreqHz: 95,
        brightness: 0.45,
        hardness: 0.3,
        weight: 0.65,
        density: 0.5,
        distance: 0.2,
        chaos: 0.3,
        width: 0.8,
        seamlessLoop: true,
      }, { gainDb: -10, xyWeightX: 0.2, xyWeightY: -0.15 }),
      makeLayer('layer-d', 'Applause / Clinks / Accents', 'tail', 3, {
        engine: 'crowd_walla',
        variant: /applause|clap|stadium|cheer/.test(lower) ? 'applause' : 'cafe',
        baseFreqHz: 210,
        brightness: 0.72,
        hardness: 0.7,
        weight: 0.3,
        density: 0.5,
        distance: 0.25,
        chaos: 0.65,
        width: 0.95,
        seamlessLoop: true,
      }, { gainDb: -7, xyWeightX: 0.15, xyWeightY: 0.65 }),
    ];
  } else if (category === 'ROOM' || category === 'AMB' || category === 'WETH' || category === 'WATR' || category === 'FIRE') {
    const primaryEngine: ProceduralEngineId =
      category === 'ROOM'
        ? 'room_tone'
        : category === 'WETH'
        ? /wind|gale|blizzard|breeze/.test(lower)
          ? 'wind_air'
          : 'rain_weather'
        : category === 'WATR'
        ? 'water_liquid'
        : category === 'FIRE'
        ? 'fire_crackle'
        : /rain|storm/.test(lower)
        ? 'rain_weather'
        : /wind|mountain|desert/.test(lower)
        ? 'wind_air'
        : /ocean|coast|harbor|river/.test(lower)
        ? 'water_liquid'
        : 'room_tone';

    xLabel = 'Close ↔ Distant Space';
    yLabel = 'Weather / Activity Density';
    layers = [
      makeLayer('layer-a', 'Primary Acoustic Bed', 'body', 1, {
        engine: primaryEngine,
        variant,
        baseFreqHz: category === 'ROOM' ? 88 : 260,
        brightness: bright,
        hardness: hard,
        weight,
        density: 0.7,
        distance: dist,
        chaos: 0.45,
        width: 0.9,
        seamlessLoop: isContinuous,
      }, { gainDb: 0, xyWeightX: 0.1, xyWeightY: 0.5 }),
      makeLayer('layer-b', 'Low Air & Architectural Floor', 'tail', 3, {
        engine: 'room_tone',
        variant: isReverbSpace ? 'subway' : variant,
        baseFreqHz: 68,
        brightness: 0.32,
        hardness: 0.25,
        weight: 0.85,
        density: 0.45,
        distance: 0.25,
        chaos: 0.3,
        width: 0.78,
        seamlessLoop: isContinuous,
      }, { gainDb: -6, lpfHz: 800, xyWeightX: -0.25, xyWeightY: 0.2 }),
      makeLayer('layer-c', 'Wind / Surface Detail', 'texture', 2, {
        engine: primaryEngine === 'wind_air' ? 'footstep_foley' : primaryEngine === 'fire_crackle' ? 'wind_air' : 'wind_air',
        variant: primaryEngine === 'wind_air' ? 'cloth' : 'breeze',
        baseFreqHz: 340,
        brightness: 0.65,
        hardness: 0.45,
        weight: 0.35,
        density: 0.55,
        distance: 0.3,
        chaos: 0.6,
        width: 0.95,
        seamlessLoop: isContinuous,
      }, { gainDb: -9, hpfHz: 220, xyWeightX: 0.3, xyWeightY: 0.45 }),
      makeLayer('layer-d', /crowd|city|street|cafe/.test(lower) ? 'Distant Crowd Walla' : 'Wildlife / Distant Accents', 'transient', 0, {
        engine: /crowd|city|street|cafe/.test(lower) ? 'crowd_walla' : /thunder|storm/.test(lower) ? 'rain_weather' : 'creature_nature',
        variant: /crowd|city|street|cafe/.test(lower) ? 'cafe' : /thunder|storm/.test(lower) ? 'thunder' : 'cricket',
        baseFreqHz: 420,
        brightness: 0.62,
        hardness: 0.5,
        weight: 0.4,
        density: 0.4,
        distance: 0.45,
        chaos: 0.55,
        width: 0.9,
        seamlessLoop: isContinuous,
      }, { gainDb: -11, enabled: !/quiet room|booth|silence/.test(lower), xyWeightX: 0.25, xyWeightY: 0.55 }),
    ];
  } else {
    const primaryEngine: ProceduralEngineId =
      category === 'EXPL'
        ? 'explosion_debris'
        : category === 'FOLEY'
        ? 'footstep_foley'
        : category === 'WSH'
        ? 'whoosh_passby'
        : category === 'MECH'
        ? 'mechanical_door'
        : category === 'CREA'
        ? 'creature_nature'
        : category === 'SCIFI'
        ? 'scifi_energy'
        : 'cinema_ui';

    xLabel = 'Tone / Material';
    yLabel = 'Intensity / Scale';
    layers = [
      makeLayer('layer-a', 'Primary Transient', 'transient', 0, {
        engine: primaryEngine,
        variant,
        baseFreqHz: primaryEngine === 'cinema_ui' ? 110 : 240,
        brightness: bright,
        hardness: hard,
        weight,
        density: 0.65,
        distance: dist,
        chaos: 0.4,
        width: 0.65,
        seamlessLoop: isContinuous,
      }, { gainDb: 0, xyWeightX: 0.3, xyWeightY: 0.5 }),
      makeLayer('layer-b', 'Low Weight & Sub Core', 'body', 1, {
        engine: primaryEngine === 'explosion_debris' ? 'explosion_debris' : 'impact_punch',
        variant: isHeavy ? 'heavy_sub' : variant,
        baseFreqHz: 62,
        brightness: 0.3,
        hardness: 0.45,
        weight: 0.9,
        density: 0.35,
        distance: 0.1,
        chaos: 0.25,
        width: 0.25,
      }, { gainDb: category === 'UI' ? -14 : -3, lpfHz: 520, enabled: category !== 'UI', xyWeightX: -0.35, xyWeightY: 0.55 }),
      makeLayer('layer-c', 'Motion / Air Texture', 'texture', 2, {
        engine: primaryEngine === 'whoosh_passby' ? 'wind_air' : 'whoosh_passby',
        variant,
        baseFreqHz: 320,
        brightness: bright,
        hardness: 0.5,
        weight: 0.4,
        density: 0.55,
        distance: 0.2,
        chaos: 0.45,
        width: 0.85,
      }, { gainDb: -7, enabled: category !== 'UI', xyWeightX: 0.2, xyWeightY: 0.35 }),
      makeLayer('layer-d', 'Space / Tail Resonance', 'tail', 3, {
        engine: primaryEngine === 'scifi_energy' ? 'scifi_energy' : 'room_tone',
        variant: primaryEngine === 'scifi_energy' ? 'drone' : isReverbSpace ? 'cathedral' : 'hall',
        baseFreqHz: 110,
        brightness: 0.45,
        hardness: 0.3,
        weight: 0.6,
        density: 0.4,
        distance: clamp(dist + 0.35, 0.25, 0.9),
        chaos: 0.35,
        width: 0.9,
        seamlessLoop: isContinuous,
      }, { gainDb: -10, xyWeightX: 0.15, xyWeightY: 0.2 }),
    ];
  }

  return {
    id: `sfx_${seed.toString(36)}`,
    name: clean.slice(0, 64),
    prompt: clean,
    category,
    subcategory,
    tags: Array.from(new Set(lower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3).slice(0, 10))),
    cueTimeSec: 0,
    durationSec,
    version: 1,
    sampleRate: opts.sampleRate ?? 48000,
    channels: 2,
    seed,
    xy: {
      x: 0.5,
      y: isHeavy ? 0.78 : isLight ? 0.3 : 0.6,
      xLabel,
      yLabel,
      mode: isContinuous ? 'continuous' : 'oneshot',
    },
    layers,
    master: {
      ...DEFAULT_MASTER_CHAIN,
      reverbMix: isReverbSpace ? 0.38 : isContinuous ? 0.14 : 0.12,
      reverbSize: isReverbSpace ? 0.72 : 0.38,
      transientPunch: category === 'FGHT' || category === 'WEAP' ? 0.35 : 0.05,
      seamlessLoopSec: isContinuous ? Math.min(0.5, durationSec * 0.14) : 0,
    },
    rights: createPlajahOwnedRights(`prompt_${seed.toString(36)}`),
    generation: {
      runtime: 'procedural',
      engineId: 'plajah-sfx-compiler-v1',
      modelName: 'Plajah 4-Layer Physical SFX Compiler',
      prompt: clean,
      seed,
      durationSec,
      payer: 'free-local',
      creditsCharged: 0,
      generatedAt: now,
    },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Deterministic multi-take Variations generator (FABULA_SOUND_DESIGN_SPEC.md §5.4).
 * Produces `count` seeded alternates without substituting source assets.
 */
export function generateDesignVariations(
  design: SfxDesign,
  count = 4,
  amount = 0.5,
  baseSeed?: number,
): SfxDesign[] {
  const amt = clamp(amount, 0.05, 1);
  const out: SfxDesign[] = [];
  const rootSeed = baseSeed ?? (design.seed ^ 0x51a7b3);

  for (let i = 0; i < count; i++) {
    const vSeed = ((rootSeed + (i + 1) * 2654435761) >>> 0) || (i + 17);
    const rng = seededRng(vSeed);
    const layers: SfxLayer[] = design.layers.map((layer) => {
      const pitchDelta = (rng() * 2 - 1) * 4.5 * amt;
      const gainDelta = (rng() * 2 - 1) * 3.0 * amt;
      const panDelta = (rng() * 2 - 1) * 0.25 * amt;
      const offsetDelta = layer.role === 'transient' ? 0 : Math.max(0, layer.offsetSec + (rng() * 2 - 1) * 0.03 * amt);
      const nextProc = layer.procedural
        ? {
            ...layer.procedural,
            baseFreqHz: clamp(layer.procedural.baseFreqHz * Math.pow(2, ((rng() * 2 - 1) * 2.5 * amt) / 12), 20, 10000),
            brightness: clamp(layer.procedural.brightness + (rng() * 2 - 1) * 0.18 * amt, 0.05, 1),
            hardness: clamp(layer.procedural.hardness + (rng() * 2 - 1) * 0.18 * amt, 0.05, 1),
            chaos: clamp(layer.procedural.chaos + (rng() * 2 - 1) * 0.15 * amt, 0.05, 1),
          }
        : undefined;
      return {
        ...layer,
        pitchSemis: Math.round(clamp(layer.pitchSemis + pitchDelta, -24, 24) * 10) / 10,
        gainDb: Math.round(clamp(layer.gainDb + gainDelta, -36, 12) * 10) / 10,
        pan: Math.round(clamp(layer.pan + panDelta, -1, 1) * 100) / 100,
        offsetSec: Math.round(offsetDelta * 1000) / 1000,
        procedural: nextProc,
      };
    });

    out.push({
      ...design,
      id: `${design.id}_v${i + 1}`,
      name: `${design.name} · Var ${i + 1}`,
      seed: vSeed,
      version: design.version + 1,
      xy: {
        ...design.xy,
        x: Math.round(clamp(design.xy.x + (rng() * 2 - 1) * 0.22 * amt, 0, 1) * 100) / 100,
        y: Math.round(clamp(design.xy.y + (rng() * 2 - 1) * 0.22 * amt, 0, 1) * 100) / 100,
      },
      layers,
      updatedAt: new Date().toISOString(),
    });
  }
  return out;
}
