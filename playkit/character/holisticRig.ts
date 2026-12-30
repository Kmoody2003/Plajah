/**
 * holisticRig.ts — Plajah Holistic Character Rig Standard (`plajah.character/2`).
 *
 * One unified, hand-editable character document and hardware-aware pipeline contract that bridges:
 *   • Plajah Body Contract v1/v2 (VRM 1.0, `playkit/avatar/*`)
 *   • Character Forge (`forge58`, 30 SDF muscles, pose correctives, `extras.forge` in `playkit/character/*`)
 *   • Plajah Build Fashion & Cloth (`services/soft/*`, `services/soft/drape/*` CAD sewing patterns & WebGPU XPBD)
 *   • 2D & 2.5D Layered Mesh Rigs (`Anima`, `puppet2D`, `rig2d.js`, `See-through` layer decomposition)
 *   • Voice, Real-Time Full-Duplex Interaction, Audio2Face-3D, Foley Sound & Living Personality
 *
 * Pure TypeScript (no DOM, no three.js) so it runs identically in Node tests, WinUI bridges, workers, and UI.
 */

import type { AvatarConfig } from '../avatar/bodyKit';
import type { OutfitSelection } from '../avatar/wardrobe/catalog';
import type { HairSheetProfile } from '../avatar/wardrobe/hairEngine';
import { createDefaultStoryProfile, type HolisticStoryProfile } from './characterStoryStudio';

export const HOLISTIC_CHARACTER_SCHEMA = 'plajah.character/2' as const;
export const HOLISTIC_STORAGE_KEY = 'plajah.character.rig.v2';

export type CharacterMorphology = 'humanoid' | 'quadruped' | 'creature' | 'stylized';
export type SkeletonContractKind = 'bodyContract_v2' | 'forge58' | 'creature33' | 'unirig_custom';
export type ActiveMediumPreview = '3d_layered' | '3d_splat' | '2d_rig';
export type GarmentOrigin = 'plajah_build_pattern' | 'sewformer_drape' | 'forge_kit' | 'avatar_cut' | 'omnipart_mesh';
export type GarmentSimMode = 'xpbd_cloth' | 'spring_bones' | 'rigid_socket' | 'skinned';
export type FaceDriverKind = 'audio2face_trt' | 'maxine_ar' | 'mediapipe_live' | 'viseme_onnx';
export type VoiceEngineKind = 'personaplex_duplex' | 'cascade_local' | 'cloud_consent';
export type TtsProviderKind = 'chatterbox' | 'qwen3_tts' | 'kokoro' | 'native';
export type AsrProviderKind = 'parakeet_onnx' | 'whisper_local' | 'web_speech';
export type LicensePolicy = 'permissive_worldwide' | 'dev_all';

export interface HumanTuneParams {
  /** Standing height in metres (crown, hair excluded). */
  height: number;
  /** Shoulder breadth multiplier (1.0 = average). */
  build: number;
  /** 0 soft … 1 hard-trained muscle volume. */
  musculature: number;
  /** 0 lean … 1 heavy body fat over muscle. */
  weight: number;
  /** Age in years (16–90). */
  age: number;
  /** 0 masculine … 1 feminine (note: opposite of MakeHuman slider where 1 = masculine; converters handle inversion). */
  sex: number;
}

export interface CharacterBearing {
  label: string;
  chest: number;
  chin: number;
  shoulders: number;
  stanceWidth: number;
  knees: number;
}

export interface HolisticGarmentPiece {
  id: string;
  name: string;
  slot: 'full' | 'top' | 'outer' | 'bottom' | 'feet' | 'hands' | 'armor' | 'prop';
  origin: GarmentOrigin;
  /** Plajah Build (`services/soft/patterns.ts`) template id (e.g. 'tee', 'hoodie', 'trousers', 'dress', 'skirt', 'leggings'). */
  buildTemplateId?: string;
  /** Parametric pattern inputs for Plajah Build (`services/soft/patterns.ts`). */
  buildParams?: Record<string, number | string | boolean>;
  /** Plajah Build (`services/soft/drape/fabrics.ts`) physical fabric id (e.g. 'linen', 'denim', 'poplin', 'satin', 'jersey', 'fleece', 'wool', 'leather'). */
  fabricId: string;
  /** Optional colour override (#rrggbb). */
  colour?: string;
  /** Character Forge kit piece id (when origin === 'forge_kit'). */
  forgePieceId?: string;
  /** Avatar wardrobe catalog id (when origin === 'avatar_cut'). */
  avatarGarmentId?: string;
  /** Runtime simulation strategy. */
  sim: GarmentSimMode;
  /** Optional de-lit albedo/normal/ORM texture reference extracted from photo. */
  delitTextureRef?: string;
  /** Layering order (0 = base layer next to skin, higher = outerwear/armor). */
  layerOrder?: number;
}

export interface Rig2DLayerSpec {
  id: string;
  role: 'back_hair' | 'cape' | 'back_arm' | 'torso' | 'legs' | 'front_arm' | 'neck' | 'head' | 'eye_l' | 'eye_r' | 'mouth' | 'front_hair' | 'prop';
  zOrder: number;
  /** Bone driving this 2D layer (canonical bodyContract name). */
  bone: string;
  /** Optional child bone for 2-bone mesh bending. */
  childBone?: string;
  /** Normalized bounding box [x, y, w, h] in 0..1 image space. */
  bbox: [number, number, number, number];
  /** Pivot anchor in normalized 0..1 image space. */
  anchor: [number, number];
  /** Relative depth (0 far … 1 near) from MoGe-2 / Depth Anything / See-through. */
  pseudoDepth: number;
  /** Physics sway mode for 2D secondary motion (hair, cape, skirt). */
  spring?: { stiffness: number; damping: number; maxDeg: number };
  assetRef?: string;
}

export interface HolisticVoiceRig {
  engine: VoiceEngineKind;
  ttsProvider: TtsProviderKind;
  asrProvider: AsrProviderKind;
  /** Zero-shot 3–10 s voice cloning reference audio URL/data URI (Chatterbox / Qwen3-TTS / PersonaPlex). */
  voicePromptAudioRef?: string;
  /** Natural-language voice casting prompt (timbre, accent, cadence — Qwen3-TTS / Voice Design). */
  voiceDesignPrompt: string;
  /** Always-available lightweight local preset (Kokoro-82M voice id). */
  kokoroFallbackId: string;
  /** Speaking rate multiplier (0.6–1.6). */
  rate: number;
  /** Pitch shift in semitones (-6..+6). */
  pitch: number;
  /** Emotional expressiveness / prosody gain (0..1, maps to Chatterbox exaggeration). */
  emotionExaggeration: number;
  /** Full-duplex barge-in VAD threshold in milliseconds (lower = snappier interruption). */
  bargeInMs: number;
  /** Optional live microphone voice-changer DSP preset for VTuber/performer booth. */
  realtimeVoiceChanger: { enabled: boolean; timbreShift: number; formantShift: number; gravel: number };
  /** Character-specific physical sound & foley rig (MMAudio / Stable Audio Small / Plajah Audio Host). */
  foley: {
    footstepMaterial: 'barefoot' | 'soft_shoe' | 'leather_boot' | 'heavy_boot' | 'armoured_sabaton';
    clothRustleProfile: 'none' | 'linen_light' | 'cotton_mid' | 'silk_swish' | 'denim_heavy' | 'leather_creak' | 'plate_clink';
    vocalEffortBankRef?: string;
  };
}

export interface HolisticReaction {
  on: string;
  say: string[];
  gesture?: 'nod' | 'smile' | 'lean-in' | 'point' | 'think' | 'laugh' | 'wince' | 'bow' | 'ready';
  facs?: Record<string, number>;
  cooldownS: number;
}

export interface HolisticPersonalityRig {
  archetype: string;
  tradition?: string;
  pronouns: string;
  bio: string;
  lore: string;
  greeting: string;
  traits: { warmth: number; humor: number; directness: number; energy: number; formality: number };
  speechStyle: { sentences: 'short' | 'medium' | 'long'; catchphrases: string[]; neverSays: string[] };
  /** Default emotional baseline in FACS Action Units (e.g., { AU6: 0.15, AU12: 0.2 }). */
  emotionalBaseline: Record<string, number>;
  reactions: HolisticReaction[];
  brainProvider:
    | { kind: 'LOCAL_LLM'; model?: string }
    | { kind: 'PLAJAH_MAI'; model?: string }
    | { kind: 'BYO_OPENAI'; model: string; keyRef: string }
    | { kind: 'BYO_ANTHROPIC'; model: string; keyRef: string }
    | { kind: 'WEBHOOK'; endpoint: string; authRef?: string };
  /** Opt-in creator-gated public character profile (PLAJAH_CHARACTER_AVATARS_BLUEPRINT.md). */
  accountEnabled: boolean;
  /** Violet hue band (~275°) identifying fictional AI persona profiles. */
  themeHue: number;
}

export interface VoiceTakeMeta {
  id: string;
  cueId: string;
  label: string;
  text: string;
  source: 'mic_record' | 'model_synth' | 'imported';
  emotion: string;
  durationSec: number;
  isHero?: boolean;
  /** Audio URL (`/__voice-takes/...`), blob URL, or compact data URI for small clips. */
  audioRef?: string;
  createdAt: number;
}

export interface PlajahCharacterDoc {
  schema: typeof HOLISTIC_CHARACTER_SCHEMA;
  id: string;
  worldId?: string;
  name: string;
  updatedAt: number;
  mediums: {
    mode3d: boolean;
    mode2d: boolean;
    activePreview: ActiveMediumPreview;
    /** Optional feed-forward 3DGS animatable avatar splat reference (e.g. LHM++ / GUAVA `.ply`). */
    splatRef?: string;
  };
  sources: {
    photo?: string;
    portrait?: string;
    turnaround?: string;
    headSheet?: string;
    flatLay?: string;
    video?: string;
  };
  /** Optional closed-loop accuracy report verified against the character sheet(s) & video(s). */
  accuracy?: {
    targetPct: number;
    overallPct: number;
    passesGate: boolean;
    silhouettePct: number;
    proportionPct: number;
    colorPct: number;
    appearanceSsimPct: number | null;
    faceIdentityPct: number | null;
    videoExpressionPct: number | null;
    viewsVerified: string[];
    diagnostics: Array<{
      area: string;
      severity: 'blocker' | 'warning';
      currentPct: number;
      targetPct: number;
      message: string;
      remediation: string;
    }>;
    measuredAt: number;
  };
  anatomy: {
    morphology: CharacterMorphology;
    contract: SkeletonContractKind;
    tune: HumanTuneParams;
    sliders: Record<string, number>;
    sculpt: Record<string, number>;
    shapeControls?: Partial<import("./humanPhysiology").AnatomicalShapeControls>;
    skin: string;
    iris: string;
    muscleCorrectives: boolean;
    dualQuaternionSkinning: boolean;
    softTissue: { enabled: boolean; preset: 'athletic' | 'average' | 'soft' | 'custom'; intensity: number };
    bearing?: CharacterBearing;
  };
  face: {
    faceLook?: string;
    likeness?: { v: number[]; d: string };
    arkit52: boolean;
    livingSkin: { wrinkles: boolean; pores: boolean; bloodFlush: boolean; sss: boolean };
    driver: FaceDriverKind;
  };
  hair: {
    source: 'extracted_strands' | 'preset' | 'hybrid_gs';
    styleId: string;
    color: string;
    beardId: string;
    browsId: string;
    springChains: boolean;
    guideCurvesRef?: string;
    /** Continuous multi-view hair grooming parameters measured directly from the character sheet. */
    sheetProfile?: HairSheetProfile;
  };
  wardrobe: {
    /** Plajah Build fashion & draped garments (primary cloth system) + Forge kits + Avatar slots. */
    garments: HolisticGarmentPiece[];
    /** Active Forge period kit preset if wearing Era Clash / historical armour. */
    forgeKitPreset?: string;
    /** Active avatar designer outfit mirror (for instant AvatarDresser sync). */
    avatarOutfit: OutfitSelection;
  };
  rig2d: {
    enabled: boolean;
    jawSplit: number;
    layers: Rig2DLayerSpec[];
  };
  voice: HolisticVoiceRig;
  personality: HolisticPersonalityRig;
  /** Connected Story Bible, Writer's Notebook, Cast Tier & In-Game NPC Base-Interaction Profile. */
  story?: HolisticStoryProfile;
  /** Recorded & model-synthesized vocal takes attached to this character rig. */
  voiceTakes?: VoiceTakeMeta[];
  exports: {
    heroGlb?: string;
    webGlb?: string;
    crowdGlb?: string;
    vrm1?: string;
    splatPly?: string;
    rig2dBundle?: string;
  };
}

// ── Slider ↔ Forge HumanTune conversion ──────────────────────────────────────────────────────────────────────

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Convert Plajah Body Contract sliders (sex 0=fem..1=masc, height 0..1, mass, muscle, age) into Character Forge `HumanTune`. */
export function slidersToHumanTune(sliders: Record<string, number>): HumanTuneParams {
  const heightNorm = clamp01(sliders.height ?? 0.5);
  const mass = clamp01(sliders.mass ?? 0.5);
  const muscle = clamp01(sliders.muscle ?? 0.5);
  const masc = clamp01(sliders.sex ?? 0.5);
  const age = Math.max(16, Math.min(90, Math.round(sliders.age ?? 28)));
  return {
    height: Math.round((1.52 + heightNorm * 0.44) * 1000) / 1000, // 1.52 m … 1.96 m
    build: Math.round((0.86 + masc * 0.16 + muscle * 0.14 + (mass - 0.5) * 0.12) * 100) / 100,
    musculature: Math.round(muscle * 100) / 100,
    weight: Math.round(mass * 100) / 100,
    age,
    sex: Math.round((1 - masc) * 100) / 100, // Forge uses 0=male..1=female
  };
}

/** Convert Character Forge `HumanTune` back into Plajah Body Contract sliders. */
export function humanTuneToSliders(tune: HumanTuneParams): Record<string, number> {
  return {
    height: clamp01((tune.height - 1.52) / 0.44),
    mass: clamp01(tune.weight),
    muscle: clamp01(tune.musculature),
    sex: clamp01(1 - tune.sex),
    age: Math.max(16, Math.min(90, Math.round(tune.age))),
    proportions: 0.5,
  };
}

// ── Foley & Persona Builders ─────────────────────────────────────────────────────────────────────────────────

/** Auto-derive physical foley profile from the character's Plajah Build fabrics, footwear, and Forge kit. */
export function deriveFoleyProfile(
  garments: readonly HolisticGarmentPiece[],
  forgeKitPreset?: string,
): HolisticVoiceRig['foley'] {
  const hasPlate = !!forgeKitPreset && /tosei|plate|harness|raider/.test(forgeKitPreset)
    || garments.some((g) => g.slot === 'armor' || g.fabricId === 'plate');
  const feet = garments.find((g) => g.slot === 'feet');
  let footstepMaterial: HolisticVoiceRig['foley']['footstepMaterial'] = 'soft_shoe';
  if (hasPlate && (!feet || /sabaton|greave/.test(feet.name.toLowerCase()))) footstepMaterial = 'armoured_sabaton';
  else if (!feet) footstepMaterial = 'barefoot';
  else if (/boot/.test(feet.name.toLowerCase()) || feet.fabricId === 'leather') footstepMaterial = 'leather_boot';
  else if (/heavy|work|combat/.test(feet.name.toLowerCase())) footstepMaterial = 'heavy_boot';

  const fabricPriority = garments
    .slice()
    .sort((a, b) => (b.layerOrder ?? 0) - (a.layerOrder ?? 0))
    .map((g) => g.fabricId);

  let clothRustleProfile: HolisticVoiceRig['foley']['clothRustleProfile'] = 'cotton_mid';
  if (hasPlate) clothRustleProfile = 'plate_clink';
  else if (fabricPriority.includes('leather')) clothRustleProfile = 'leather_creak';
  else if (fabricPriority.includes('satin') || fabricPriority.includes('silk')) clothRustleProfile = 'silk_swish';
  else if (fabricPriority.includes('linen') || fabricPriority.includes('poplin')) clothRustleProfile = 'linen_light';
  else if (fabricPriority.includes('denim') || fabricPriority.includes('wool') || fabricPriority.includes('felt')) clothRustleProfile = 'denim_heavy';
  else if (garments.length === 0) clothRustleProfile = 'none';

  return { footstepMaterial, clothRustleProfile };
}

/** Deterministic guardrailed system prompt uniting Persona, Speech Style, Canon, and Honest-AI disclosure. */
export function buildHolisticSystemPrompt(doc: PlajahCharacterDoc): string {
  const p = doc.personality;
  const v = doc.voice;
  const traits = [
    p.traits.warmth >= 0.65 ? 'warm' : p.traits.warmth <= 0.35 ? 'guarded' : 'measured',
    p.traits.humor >= 0.65 ? 'playful and witty' : p.traits.humor <= 0.35 ? 'earnest' : 'lightly humorous',
    p.traits.directness >= 0.65 ? 'direct and concise' : 'gentle and reflective',
    p.traits.energy >= 0.65 ? 'energetic' : p.traits.energy <= 0.35 ? 'calm and unhurried' : 'steady',
  ].join(', ');
  const never = p.speechStyle.neverSays.length ? ` Never use these phrases: ${p.speechStyle.neverSays.join('; ')}.` : '';
  const phrases = p.speechStyle.catchphrases.length ? ` Occasional natural phrasing: ${p.speechStyle.catchphrases.slice(0, 4).join(' | ')}.` : '';
  const s = doc.story;
  const pinnedNotes = (s?.notebook ?? [])
    .filter((n) => n.pinned && n.body.trim())
    .slice(0, 3)
    .map((n) => `${n.title}: ${n.body.trim()}`)
    .join(' | ');
  const storyLines = s ? [
    `Cast tier: ${s.castTier}${s.occupation ? `, Occupation: ${s.occupation}` : ''}${s.faction ? `, Faction: ${s.faction}` : ''}${s.homeLocation ? `, Home: ${s.homeLocation}` : ''}.`,
    s.want ? `Core want: ${s.want}` : '',
    s.fear ? `Core fear: ${s.fear}` : '',
    s.npcBehavior?.enabled ? `In-game social stance: ${s.npcBehavior.socialAttitude} (routine: ${s.npcBehavior.routine}, knows about: ${s.npcBehavior.topics.slice(0, 3).join('; ')}).` : '',
    pinnedNotes ? `Author notes: ${pinnedNotes}` : '',
  ] : [];
  return [
    `You are ${doc.name} (${p.pronouns}), a fictional AI character persona${p.archetype ? ` (${p.archetype}${p.tradition ? `, ${p.tradition}` : ''})` : ''} on Plajah.`,
    p.bio ? `Identity: ${p.bio}` : '',
    p.lore ? `World & Canon: ${p.lore}` : '',
    ...storyLines,
    `Temperament: ${traits}. Reply in ${p.speechStyle.sentences} sentences suitable for live spoken conversation.${phrases}${never}`,
    v.voiceDesignPrompt ? `Vocal delivery cue: ${v.voiceDesignPrompt}` : '',
    'Always stay honest about being a fictional AI character if asked directly; never claim to be a real living person.',
  ].filter(Boolean).join(' ');
}

// ── Default Factory & AvatarConfig Conversion ────────────────────────────────────────────────────────────────

export function createDefaultHolisticCharacter(id = 'char-new', name = 'Character'): PlajahCharacterDoc {
  const defaultSliders: Record<string, number> = {
    sex: 0.5, age: 28, height: 0.5, mass: 0.5, muscle: 0.5, proportions: 0.5, blendA: 0.33, blendB: 0.33, blendC: 0.34,
  };
  const garments: HolisticGarmentPiece[] = [
    {
      id: 'garment-top',
      name: 'Linen Relaxed Tee',
      slot: 'top',
      origin: 'plajah_build_pattern',
      buildTemplateId: 'tee',
      buildParams: { size: 'M', ease: 60 },
      fabricId: 'linen',
      colour: '#e6dfd3',
      sim: 'xpbd_cloth',
      layerOrder: 1,
    },
    {
      id: 'garment-bottom',
      name: 'Tailored Trousers',
      slot: 'bottom',
      origin: 'plajah_build_pattern',
      buildTemplateId: 'trousers',
      buildParams: { size: 'M' },
      fabricId: 'denim',
      colour: '#2f455c',
      sim: 'xpbd_cloth',
      layerOrder: 1,
    },
  ];
  return {
    schema: HOLISTIC_CHARACTER_SCHEMA,
    id,
    name,
    updatedAt: Date.now(),
    mediums: { mode3d: true, mode2d: true, activePreview: '3d_layered' },
    sources: {},
    anatomy: {
      morphology: 'humanoid',
      contract: 'bodyContract_v2',
      tune: slidersToHumanTune(defaultSliders),
      sliders: defaultSliders,
      sculpt: {},
      skin: '#c68a64',
      iris: '#5a3a22',
      muscleCorrectives: true,
      dualQuaternionSkinning: true,
      softTissue: { enabled: true, preset: 'average', intensity: 0.6 },
    },
    face: {
      arkit52: true,
      livingSkin: { wrinkles: true, pores: true, bloodFlush: true, sss: true },
      driver: 'audio2face_trt',
    },
    hair: {
      source: 'preset',
      styleId: 'shortWave',
      color: '#1e1916',
      beardId: 'none',
      browsId: 'natural',
      springChains: true,
    },
    wardrobe: {
      garments,
      avatarOutfit: { hair: 'shortWave', hairColor: '#1e1916', beard: 'none', brows: 'natural', gear: [] },
    },
    rig2d: {
      enabled: true,
      jawSplit: 0.62,
      layers: [
        { id: 'back_hair', role: 'back_hair', zOrder: 0, bone: 'head', bbox: [0.22, 0.04, 0.56, 0.34], anchor: [0.5, 0.18], pseudoDepth: 0.2, spring: { stiffness: 28, damping: 0.35, maxDeg: 18 } },
        { id: 'legs', role: 'legs', zOrder: 1, bone: 'hips', childBone: 'leftUpperLeg', bbox: [0.28, 0.52, 0.44, 0.46], anchor: [0.5, 0.54], pseudoDepth: 0.45 },
        { id: 'torso', role: 'torso', zOrder: 2, bone: 'chest', childBone: 'spine', bbox: [0.26, 0.24, 0.48, 0.34], anchor: [0.5, 0.42], pseudoDepth: 0.55 },
        { id: 'back_arm', role: 'back_arm', zOrder: 3, bone: 'rightUpperArm', childBone: 'rightLowerArm', bbox: [0.14, 0.26, 0.2, 0.34], anchor: [0.28, 0.29], pseudoDepth: 0.48 },
        { id: 'front_arm', role: 'front_arm', zOrder: 4, bone: 'leftUpperArm', childBone: 'leftLowerArm', bbox: [0.66, 0.26, 0.2, 0.34], anchor: [0.72, 0.29], pseudoDepth: 0.65 },
        { id: 'head', role: 'head', zOrder: 5, bone: 'head', bbox: [0.32, 0.05, 0.36, 0.24], anchor: [0.5, 0.24], pseudoDepth: 0.8 },
        { id: 'front_hair', role: 'front_hair', zOrder: 6, bone: 'head', bbox: [0.3, 0.04, 0.4, 0.16], anchor: [0.5, 0.1], pseudoDepth: 0.9, spring: { stiffness: 36, damping: 0.4, maxDeg: 12 } },
      ],
    },
    voice: {
      engine: 'cascade_local',
      ttsProvider: 'chatterbox',
      asrProvider: 'parakeet_onnx',
      voiceDesignPrompt: 'Warm, grounded conversational voice with natural breath and crisp articulation.',
      kokoroFallbackId: 'af_heart',
      rate: 1.0,
      pitch: 0,
      emotionExaggeration: 0.5,
      bargeInMs: 180,
      realtimeVoiceChanger: { enabled: false, timbreShift: 0, formantShift: 0, gravel: 0 },
      foley: deriveFoleyProfile(garments),
    },
    personality: {
      archetype: 'adventurer',
      pronouns: 'they/them',
      bio: '',
      lore: '',
      greeting: 'Hey there — ready when you are.',
      traits: { warmth: 0.7, humor: 0.5, directness: 0.6, energy: 0.55, formality: 0.35 },
      speechStyle: { sentences: 'short', catchphrases: [], neverSays: [] },
      emotionalBaseline: { AU6: 0.1, AU12: 0.15 },
      reactions: [
        { on: 'user.greet', say: ['Good to see you. What are we working on?'], gesture: 'smile', facs: { AU6: 0.5, AU12: 0.7 }, cooldownS: 30 },
        { on: 'user.barge_in', say: ['Go ahead — I am listening.'], gesture: 'nod', cooldownS: 10 },
      ],
      brainProvider: { kind: 'LOCAL_LLM', model: 'gemma-4' },
      accountEnabled: false,
      themeHue: 275,
    },
    story: createDefaultStoryProfile(name, 'hero'),
    voiceTakes: [],
    exports: {},
  };
}

/** Upgrade an existing `AvatarConfig` (from Apex / Avatar Designer) into a full `PlajahCharacterDoc`. */
export function fromAvatarConfig(cfg: AvatarConfig, id = 'player-avatar'): PlajahCharacterDoc {
  const base = createDefaultHolisticCharacter(id, cfg.name || 'Character');
  const sliders = { ...base.anatomy.sliders, ...cfg.sliders };
  base.anatomy.sliders = sliders;
  base.anatomy.tune = slidersToHumanTune(sliders);
  base.anatomy.sculpt = { ...(cfg.sculpt ?? {}) };
  base.anatomy.skin = cfg.skin || base.anatomy.skin;
  base.anatomy.iris = cfg.iris || base.anatomy.iris;
  base.face.faceLook = cfg.faceLook;
  base.face.likeness = cfg.faceShape;
  base.hair.styleId = cfg.outfit.hair;
  base.hair.color = cfg.outfit.hairColor;
  base.hair.beardId = cfg.outfit.beard;
  base.hair.browsId = cfg.outfit.brows;
  base.wardrobe.avatarOutfit = { ...cfg.outfit, gear: [...cfg.outfit.gear] };
  base.voice.foley = deriveFoleyProfile(base.wardrobe.garments, base.wardrobe.forgeKitPreset);
  return base;
}

/** Project a `PlajahCharacterDoc` back down to `AvatarConfig` so Apex / legacy consumers keep working unchanged. */
export function toAvatarConfig(doc: PlajahCharacterDoc): AvatarConfig {
  return {
    version: 1,
    name: doc.name,
    sliders: { ...doc.anatomy.sliders },
    skin: doc.anatomy.skin,
    iris: doc.anatomy.iris,
    outfit: {
      ...doc.wardrobe.avatarOutfit,
      hair: doc.hair.styleId,
      hairColor: doc.hair.color,
      beard: doc.hair.beardId,
      brows: doc.hair.browsId,
      gear: [...(doc.wardrobe.avatarOutfit.gear ?? [])],
      ...(doc.hair.sheetProfile ? { hairProfile: doc.hair.sheetProfile } : {}),
    },
    sculpt: { ...doc.anatomy.sculpt },
    faceLook: doc.face.faceLook,
    faceShape: doc.face.likeness,
  };
}

// ── Multi-Chip Hardware Execution Planner (8 GB RTX 4070 + Intel Arc iGPU + AI Boost NPU) ────────────────────

export interface HardwareCapabilities {
  rtxVramGb: number;
  hasArcIgpu: boolean;
  hasNpu: boolean;
  gpuTempC?: number | null;
  maxGpuTempC?: number;
  licensePolicy?: LicensePolicy;
}

export interface ExecutionLanePlan {
  tier: 'rtx_16gb_plus' | 'rtx_8gb_baseline' | 'arc_igpu_npu' | 'cpu_web';
  thermalPaused: boolean;
  perceptionLane: {
    matting: { model: string; device: 'ARC_OPENVINO' | 'NPU' | 'RTX_CUDA' | 'WEBGPU' };
    depth: { model: string; device: 'ARC_OPENVINO' | 'NPU' | 'RTX_CUDA' | 'WEBGPU' };
    segmentation: { model: string; device: 'ARC_OPENVINO' | 'RTX_CUDA' | 'WEBGPU' };
  };
  reconstructionBursts: Array<{
    stage: string;
    model: string;
    device: 'RTX_CUDA' | 'ARC_OPENVINO' | 'WEBGPU';
    peakVramGb: number;
    unloadAfter: boolean;
    license: string;
  }>;
  liveStageBudget: {
    asr: { model: string; device: 'ARC_OPENVINO' | 'CPU_ONNX' | 'NPU' };
    brain: { model: string; device: 'RTX_VULKAN' | 'ARC_VULKAN' | 'CLOUD' };
    tts: { model: string; device: 'RTX_CUDA' | 'CPU_ONNX' | 'ARC_OPENVINO' };
    faceDriver: { model: FaceDriverKind; device: 'RTX_TRT' | 'CPU_ONNX' | 'WEBGPU' };
    fullDuplexMode: 'native_personaplex' | 'split_chip_cascade';
    estimatedRtxVramGb: number;
    fitsBudget: boolean;
  };
}

/**
 * Compute a thermal-safe, zero-thrash multi-chip schedule for photo-to-rig and live full-duplex interaction.
 * Guarantees at most one heavy RTX burst model is resident at a time on 8 GB GPUs.
 */
export function planHardwareExecution(hw: HardwareCapabilities): ExecutionLanePlan {
  const maxTemp = hw.maxGpuTempC ?? 86;
  const thermalPaused = hw.gpuTempC != null && hw.gpuTempC >= maxTemp;
  const tier: ExecutionLanePlan['tier'] =
    hw.rtxVramGb >= 16 ? 'rtx_16gb_plus'
      : hw.rtxVramGb >= 7.5 ? 'rtx_8gb_baseline'
        : hw.hasArcIgpu ? 'arc_igpu_npu'
          : 'cpu_web';

  const perceptionDevice = hw.hasArcIgpu ? 'ARC_OPENVINO' : hw.rtxVramGb >= 7.5 ? 'RTX_CUDA' : 'WEBGPU';
  const perceptionLane: ExecutionLanePlan['perceptionLane'] = {
    matting: { model: hw.hasArcIgpu || hw.rtxVramGb >= 7.5 ? 'BiRefNet-FP16' : 'alphaMattingEngine', device: perceptionDevice },
    depth: { model: hw.hasArcIgpu ? 'MoGe-2 / Depth-Anything-V2-Small-OV' : hw.hasNpu ? 'Depth-Anything-V2-Small-NPU' : 'Depth-Anything-V2-Small', device: hw.hasArcIgpu ? 'ARC_OPENVINO' : hw.hasNpu ? 'NPU' : perceptionDevice },
    segmentation: { model: 'SAM-2.1-Hiera-Small-Split', device: perceptionDevice },
  };

  const bursts: ExecutionLanePlan['reconstructionBursts'] = [];
  if (tier === 'rtx_16gb_plus' || tier === 'rtx_8gb_baseline') {
    const strictUnload = tier === 'rtx_8gb_baseline';
    bursts.push(
      { stage: 'body_mhr', model: 'SAM-3D-Body-INT8-FP16-TRT', device: 'RTX_CUDA', peakVramGb: 2.2, unloadAfter: strictUnload, license: 'Meta SAM 3D License' },
      { stage: 'splat_oracle', model: 'LHM++ (or GUAVA)', device: 'RTX_CUDA', peakVramGb: 7.3, unloadAfter: true, license: 'Apache-2.0 / Check Checkpoint' },
      { stage: 'garment_pattern', model: 'SewFormer -> Plajah Build WebGPU XPBD', device: 'RTX_CUDA', peakVramGb: 2.5, unloadAfter: strictUnload, license: 'Apache-2.0 / MIT' },
      { stage: 'hair_strands', model: 'HairStep -> hairSystem.ts', device: 'RTX_CUDA', peakVramGb: 2.2, unloadAfter: strictUnload, license: 'MIT / Research' },
      { stage: 'rig2d_layers', model: 'See-through Layer Decomposition', device: 'RTX_CUDA', peakVramGb: 6.2, unloadAfter: true, license: 'Apache-2.0' },
    );
  } else {
    bursts.push(
      { stage: 'body_parametric', model: 'MediaPipe + bodyContract / HumanAnatomy Fit', device: 'ARC_OPENVINO', peakVramGb: 0, unloadAfter: false, license: 'Apache-2.0' },
      { stage: 'garment_drape', model: 'Plajah Build Pattern + WebGPU XPBD (services/soft/drape/gpu.ts)', device: 'WEBGPU', peakVramGb: 0, unloadAfter: false, license: 'Plajah Native' },
    );
  }

  const liveStageBudget: ExecutionLanePlan['liveStageBudget'] =
    tier === 'rtx_16gb_plus'
      ? {
          asr: { model: 'NVIDIA PersonaPlex-7B (Integrated Mimi)', device: 'CPU_ONNX' },
          brain: { model: 'NVIDIA PersonaPlex-7B (BF16 Full-Duplex)', device: 'RTX_VULKAN' },
          tts: { model: 'NVIDIA PersonaPlex-7B (Voice Prompt)', device: 'RTX_CUDA' },
          faceDriver: { model: 'audio2face_trt', device: 'RTX_TRT' },
          fullDuplexMode: 'native_personaplex',
          estimatedRtxVramGb: 16.5,
          fitsBudget: hw.rtxVramGb >= 18,
        }
      : tier === 'rtx_8gb_baseline'
        ? {
            asr: { model: 'NVIDIA Parakeet-TDT-0.6B-v3 (ONNX) + Silero VAD', device: hw.hasArcIgpu ? 'ARC_OPENVINO' : 'CPU_ONNX' },
            brain: { model: 'Gemma-4-E4B / Nemotron-Mini-4B (Q4_K_M)', device: 'RTX_VULKAN' },
            tts: { model: 'Chatterbox (Zero-Shot Clone) / Kokoro-82M', device: 'RTX_CUDA' },
            faceDriver: { model: 'audio2face_trt', device: 'RTX_TRT' },
            fullDuplexMode: 'split_chip_cascade',
            estimatedRtxVramGb: 5.8,
            fitsBudget: 5.8 <= hw.rtxVramGb - 1.2,
          }
        : {
            asr: { model: 'NVIDIA Parakeet-TDT-0.6B-v3 (ONNX) + Silero VAD', device: hw.hasNpu ? 'NPU' : 'CPU_ONNX' },
            brain: { model: 'Gemma-2-2B / Nemotron-Mini-4B (Q4)', device: 'ARC_VULKAN' },
            tts: { model: 'Kokoro-82M (ONNX)', device: 'CPU_ONNX' },
            faceDriver: { model: 'viseme_onnx', device: 'CPU_ONNX' },
            fullDuplexMode: 'split_chip_cascade',
            estimatedRtxVramGb: 0,
            fitsBudget: true,
          };

  return { tier, thermalPaused, perceptionLane, reconstructionBursts: bursts, liveStageBudget };
}

/** Validate a holistic character document; returns a list of issues (empty = valid). */
export function validateHolisticCharacter(doc: unknown): string[] {
  const issues: string[] = [];
  const d = doc as Partial<PlajahCharacterDoc>;
  if (!d || typeof d !== 'object') return ['Document must be an object'];
  if (d.schema !== HOLISTIC_CHARACTER_SCHEMA) issues.push(`schema must be ${HOLISTIC_CHARACTER_SCHEMA}`);
  if (!d.id || typeof d.id !== 'string') issues.push('id is required');
  if (!d.name || typeof d.name !== 'string') issues.push('name is required');
  if (!d.mediums?.mode3d && !d.mediums?.mode2d) issues.push('At least one medium (mode3d or mode2d) must be enabled');
  if (!d.anatomy?.tune || d.anatomy.tune.height < 0.5 || d.anatomy.tune.height > 3.0) issues.push('anatomy.tune.height must be between 0.5 and 3.0 m');
  if (!d.voice?.kokoroFallbackId) issues.push('voice.kokoroFallbackId is required for zero-VRAM fallback');
  if (!d.personality?.pronouns) issues.push('personality.pronouns is required');
  if (d.personality && (d.personality.themeHue < 245 || d.personality.themeHue > 305)) {
    issues.push('personality.themeHue must stay inside the violet AI persona band (245..305)');
  }
  return issues;
}
