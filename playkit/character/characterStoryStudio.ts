/**
 * characterStoryStudio.ts — Unified Character Story Intelligence, Writer's Notebook,
 * Lore-to-Rig Compiler & In-Game NPC Base-Interaction Engine.
 *
 * Bridges character creation directly into writing, worldbuilding, acting performance,
 * voice development, and live game NPC behavior:
 *   • **Cast Tiers (`hero`, `supporting`, `npc`, `background`):** Same pipeline powers lead
 *     cinematic protagonists AND lightweight background NPCs with quick story & trait cards.
 *   • **Character Writer's Notebook:** Timestamped, tagged, pinnable notes (`backstory`,
 *     `appearance`, `voice_note`, `acting_note`, `dialogue`, `scene_idea`) embedded in the
 *     character document and syncable with Plajah's `notebookService` & `worldHub`.
 *   • **Lore-to-Rig Intelligence (`deriveRigDirectivesFromStory`):** Translates role, lore,
 *     want/need/fear, traits, and social attitude into concrete acting direction (resting
 *     emotion, subtext, gaze, gait style, posture poise/openness, voice casting hints, and
 *     tailored audition script lines).
 *   • **Deterministic In-Game NPC Interaction Engine (`evaluateNpcBaseInteraction`):** Drives
 *     zero-LLM-latency base reactions (`player_approach`, `player_greet`, `player_bump`,
 *     `combat_or_danger`, `ask_lore`, `idle_ambient`) for NPCs and crowd characters across
 *     Apex, Era Clash 3D, Ravencrest, Vesselbound / Rift Realm, and Fabula.
 *
 * Pure TypeScript (no DOM, no three.js) so it runs identically in browser, Node tests,
 * game runtimes, and workers.
 */

import type { EmotionId } from './emotionEngine';
import type { GazeBehavior } from './actingDirector';
import type { EmotionalGestureStyle, GaitStyleId } from '../avatar/avatarPoser';
import type { PlajahCharacterDoc } from './holisticRig';

export type CharacterCastTier = 'hero' | 'supporting' | 'npc' | 'background';
export type CharacterNoteKind =
  | 'backstory'
  | 'appearance'
  | 'voice_note'
  | 'acting_note'
  | 'dialogue'
  | 'scene_idea';

export interface CharacterNotebookEntry {
  id: string;
  kind: CharacterNoteKind;
  title: string;
  body: string;
  pinned?: boolean;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface CharacterRelationship {
  withName: string;
  kind: string;
  dynamic: string;
}

export type NpcRoutineId =
  | 'work_station'
  | 'patrol'
  | 'commute'
  | 'socialize'
  | 'spectate'
  | 'guard'
  | 'tend_shop'
  | 'wander';

export type NpcSocialAttitude =
  | 'friendly'
  | 'neutral'
  | 'guarded'
  | 'gruff'
  | 'curious'
  | 'nervous';

export type NpcInteractionEvent =
  | 'player_approach'
  | 'player_greet'
  | 'player_bump'
  | 'combat_or_danger'
  | 'ask_lore'
  | 'idle_ambient';

export interface NpcBehaviorProfile {
  /** Whether in-game base interaction behaviors are active for this character. */
  enabled: boolean;
  /** Default world routine when idle in a game level. */
  routine: NpcRoutineId;
  /** Baseline social stance toward unfamiliar players. */
  socialAttitude: NpcSocialAttitude;
  /** 0 (quiet/terse) .. 1 (chatty/expressive). */
  talkativeness: number;
  /** 0 (stoic/unbothered) .. 1 (quick, vivid reactions to bumps/danger/greetings). */
  reactivity: number;
  /** Neighborhood, district, paddock, or village zone this NPC belongs to. */
  homeZone: string;
  /** World rumors, tips, or lore topics this NPC knows and shares when asked. */
  topics: string[];
  /** Optional creator-written custom bark pools per event (overrides auto-generated barks). */
  baseLines: Partial<Record<NpcInteractionEvent, string[]>>;
}

export interface TrainedActingPreset {
  id: string;
  name: string;
  note: string;
  surfaceEmotion: EmotionId;
  subtextEmotion: EmotionId | null;
  suppression: number;
  intensity: number;
  gazeBehavior: GazeBehavior;
  gaitStyle: GaitStyleId;
  sampleLine: string;
  createdAt: number;
}

export interface HolisticStoryProfile {
  castTier: CharacterCastTier;
  worldName: string;
  faction: string;
  occupation: string;
  homeLocation: string;
  want: string;
  need: string;
  fear: string;
  flaw: string;
  arcSummary: string;
  relationships: CharacterRelationship[];
  notebook: CharacterNotebookEntry[];
  npcBehavior: NpcBehaviorProfile;
  preferredGaitStyle: GaitStyleId;
  trainedActingPresets: TrainedActingPreset[];
}

export interface StoryRigDirectives {
  restingEmotion: EmotionId;
  subtextEmotion: EmotionId | null;
  suppression: number;
  gazeBehavior: GazeBehavior;
  gaitStyle: GaitStyleId;
  idlePoise: number;
  idleOpenness: number;
  voiceHint: {
    rate: number;
    pitch: number;
    emotionExaggeration: number;
    designPrompt: string;
    recommendedKokoroId: string;
  };
  suggestedLines: Array<{
    id: string;
    label: string;
    emotion: EmotionId;
    subtext: EmotionId | null;
    text: string;
  }>;
  summary: string;
}

export interface NpcInteractionResponse {
  event: NpcInteractionEvent;
  shouldSpeak: boolean;
  line: string;
  emotion: EmotionId;
  subtextEmotion: EmotionId | null;
  suppression: number;
  gaze: GazeBehavior;
  gestureStyle: EmotionalGestureStyle;
  intensity: number;
  triggerMicroExpression: boolean;
  triggerPreBreath: boolean;
  durationSec: number;
}

export interface NpcArchetypePreset {
  id: string;
  label: string;
  castTier: CharacterCastTier;
  occupation: string;
  faction: string;
  homeZone: string;
  routine: NpcRoutineId;
  socialAttitude: NpcSocialAttitude;
  talkativeness: number;
  reactivity: number;
  traits: { warmth: number; humor: number; directness: number; energy: number; formality: number };
  want: string;
  fear: string;
  lore: string;
  topics: string[];
  gaitStyle: GaitStyleId;
  voicePrompt: string;
}

export const NPC_ARCHETYPE_PRESETS: NpcArchetypePreset[] = [
  {
    id: 'pit-mechanic',
    label: 'Circuit Mechanic',
    castTier: 'npc',
    occupation: 'Race Telemetry & Pit Engineer',
    faction: 'Apex Paddock Crew',
    homeZone: 'Pit Lane Garage',
    routine: 'work_station',
    socialAttitude: 'friendly',
    talkativeness: 0.72,
    reactivity: 0.68,
    traits: { warmth: 0.68, humor: 0.55, directness: 0.82, energy: 0.74, formality: 0.25 },
    want: 'Dial in a razor-sharp qualifying setup before sunset.',
    fear: 'A missed tire-pressure call costing the team a podium.',
    lore: 'Spent ten seasons wrenching endurance prototypes across coastal circuits; hears a misfire before the telemetry screen flags it.',
    topics: ['Tire compound wear on the canyon sector', 'New aero packages in Garage 4', 'Tonight’s harbor weather shift'],
    gaitStyle: 'athletic',
    voicePrompt: 'Grounded, energetic, clear-spoken paddock engineer with brisk practical cadence.',
  },
  {
    id: 'street-vendor',
    label: 'Market Vendor',
    castTier: 'npc',
    occupation: 'Street Food & Curio Merchant',
    faction: 'Harbor Market Guild',
    homeZone: 'Lantern Arcade',
    routine: 'tend_shop',
    socialAttitude: 'friendly',
    talkativeness: 0.88,
    reactivity: 0.72,
    traits: { warmth: 0.86, humor: 0.78, directness: 0.60, energy: 0.78, formality: 0.22 },
    want: 'Turn every passerby into a loyal regular and trade the freshest local gossip.',
    fear: 'Quiet streets when trade dries up.',
    lore: 'Knows every shortcut, courier, and neighborhood rumor within six blocks.',
    topics: ['Fresh spice shipments from the docks', 'Who won big at the street circuit last night', 'Hidden rooftop lookout points'],
    gaitStyle: 'casual_relaxed',
    voicePrompt: 'Warm, lively, musical street merchant with welcoming charm and quick wit.',
  },
  {
    id: 'city-commuter',
    label: 'City Commuter',
    castTier: 'background',
    occupation: 'Urban Commuter & Designer',
    faction: 'Plajah Metro Residents',
    homeZone: 'Midtown Promenade',
    routine: 'commute',
    socialAttitude: 'neutral',
    talkativeness: 0.36,
    reactivity: 0.58,
    traits: { warmth: 0.52, humor: 0.40, directness: 0.58, energy: 0.56, formality: 0.48 },
    want: 'Catch the express transit on time without spilling coffee.',
    fear: 'Being stuck behind a roadblock before a deadline.',
    lore: 'Lives two districts over and walks the boulevard every morning watching the skyline change.',
    topics: ['Express train delays near Central Plaza', 'New gallery opening downtown'],
    gaitStyle: 'natural',
    voicePrompt: 'Natural, conversational modern city resident with crisp everyday rhythm.',
  },
  {
    id: 'village-guard',
    label: 'Gate Sentinel',
    castTier: 'npc',
    occupation: 'Watch Captain & Gatekeeper',
    faction: 'Citadel Watch',
    homeZone: 'North Gate',
    routine: 'guard',
    socialAttitude: 'guarded',
    talkativeness: 0.42,
    reactivity: 0.85,
    traits: { warmth: 0.34, humor: 0.22, directness: 0.88, energy: 0.64, formality: 0.76 },
    want: 'Keep the district safe and spot trouble three blocks early.',
    fear: 'Letting a threat slip past on their shift.',
    lore: 'Veteran watch officer who respects discipline, remembers every face, and softens only once trust is earned.',
    topics: ['Recent patrol sightings along the ridge', 'Curfew rules after dusk', 'Supply wagons arriving from the valley'],
    gaitStyle: 'confident_stride',
    voicePrompt: 'Steady, authoritative, low-register sentinel with measured cadence and calm command.',
  },
  {
    id: 'cafe-regular',
    label: 'Café / Lounge Regular',
    castTier: 'background',
    occupation: 'Freelance Writer & Observer',
    faction: 'Old Quarter Arts',
    homeZone: 'Corner Espresso Bar',
    routine: 'socialize',
    socialAttitude: 'curious',
    talkativeness: 0.68,
    reactivity: 0.50,
    traits: { warmth: 0.74, humor: 0.66, directness: 0.48, energy: 0.46, formality: 0.34 },
    want: 'Overhear an unforgettable story for their next chapter.',
    fear: 'Running out of inspiration.',
    lore: 'Always nurses a warm cup by the window, sketching characters and noticing small details everyone else misses.',
    topics: ['Local musicians playing tonight', 'Strange rumors from the waterfront', 'Quiet alleyways with the best light'],
    gaitStyle: 'casual_relaxed',
    voicePrompt: 'Relaxed, thoughtful, textured conversational voice with gentle warmth and curious lilt.',
  },
  {
    id: 'rival-racer',
    label: 'Rival Competitor',
    castTier: 'supporting',
    occupation: 'Pro Circuit Challenger',
    faction: 'Valkyrie Motorsport',
    homeZone: 'Paddock Lounge',
    routine: 'spectate',
    socialAttitude: 'gruff',
    talkativeness: 0.58,
    reactivity: 0.82,
    traits: { warmth: 0.30, humor: 0.45, directness: 0.92, energy: 0.84, formality: 0.35 },
    want: 'Prove nobody can match their late-braking line through Turn 7.',
    fear: 'Becoming yesterday’s headline.',
    lore: 'Came up through brutal midnight street circuits; fiercely competitive, secretly respects anyone who holds clean racing lines.',
    topics: ['Lap record split times', 'Who really deserves the factory seat', 'High-stakes twilight runs'],
    gaitStyle: 'confident_stride',
    voicePrompt: 'Sharp, confident, slightly husky competitive voice with punchy pacing and edge.',
  },
  {
    id: 'lore-archivist',
    label: 'Scholar / Archivist',
    castTier: 'npc',
    occupation: 'Keeper of Chronicles',
    faction: 'Grand Museion Archive',
    homeZone: 'Hall of Records',
    routine: 'work_station',
    socialAttitude: 'curious',
    talkativeness: 0.76,
    reactivity: 0.52,
    traits: { warmth: 0.64, humor: 0.42, directness: 0.54, energy: 0.44, formality: 0.78 },
    want: 'Preserve forgotten histories and piece together fragments of ancient lineage.',
    fear: 'Seeing vital primary records lost to neglect.',
    lore: 'Catalogues maps, songs, and genealogies across centuries; lights up whenever someone asks a sharp question.',
    topics: ['Founding charter of the harbor district', 'Lost relics from the coastal ruins', 'Old trade routes across the hills'],
    gaitStyle: 'natural',
    voicePrompt: 'Articulate, poised, reflective narrator timbre with crisp diction and quiet fascination.',
  },
  {
    id: 'wandering-traveler',
    label: 'Wandering Traveler',
    castTier: 'background',
    occupation: 'Scout & Wayfarer',
    faction: 'Unaligned',
    homeZone: 'Crossroads Plaza',
    routine: 'wander',
    socialAttitude: 'nervous',
    talkativeness: 0.48,
    reactivity: 0.78,
    traits: { warmth: 0.56, humor: 0.38, directness: 0.50, energy: 0.60, formality: 0.30 },
    want: 'Find safe passage and trustworthy allies before nightfall.',
    fear: 'Getting cornered in unfamiliar territory.',
    lore: 'Recently arrived from distant roads carrying weathered maps and guarded tales.',
    topics: ['Road conditions beyond the outer pass', 'Rumors from neighboring towns'],
    gaitStyle: 'guarded_cautious',
    voicePrompt: 'Soft, watchful, slightly breathy traveler voice with careful pauses.',
  },
];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function createDefaultStoryProfile(name = 'Character', castTier: CharacterCastTier = 'hero'): HolisticStoryProfile {
  const now = Date.now();
  return {
    castTier,
    worldName: 'Plajah Universe',
    faction: 'Independent',
    occupation: castTier === 'hero' ? 'Protagonist' : castTier === 'npc' ? 'Local Specialist' : 'Resident',
    homeLocation: 'Central District',
    want: 'Carve out a lasting legacy on their own terms.',
    need: 'Learn when to trust allies instead of carrying every burden alone.',
    fear: 'Losing the people and craft that define them.',
    flaw: 'Pushes past exhaustion before asking for help.',
    arcSummary: 'Begins self-reliant and guarded; grows into an authentic leader whose presence inspires the room.',
    relationships: [],
    notebook: [
      {
        id: `note-origin-${now}`,
        kind: 'backstory',
        title: `${name} — Character Seed`,
        body: 'Capture appearance notes, backstory beats, vocal cadence ideas, and key scene lines here. Everything saves with the 3D rig.',
        pinned: true,
        tags: ['origin', 'canon'],
        createdAt: now,
        updatedAt: now,
      },
    ],
    npcBehavior: {
      enabled: castTier === 'npc' || castTier === 'background',
      routine: castTier === 'background' ? 'commute' : 'socialize',
      socialAttitude: 'friendly',
      talkativeness: 0.62,
      reactivity: 0.65,
      homeZone: 'Central Plaza',
      topics: ['Latest news around the district', 'Local landmarks and shortcuts'],
      baseLines: {},
    },
    preferredGaitStyle: 'natural',
    trainedActingPresets: [],
  };
}

/** Ensure any loaded `PlajahCharacterDoc` always carries a valid, populated `story` object. */
export function ensureStoryProfile(doc: PlajahCharacterDoc): HolisticStoryProfile {
  if (!doc.story) {
    doc.story = createDefaultStoryProfile(doc.name || 'Character', 'hero');
  }
  const s = doc.story;
  if (!s.npcBehavior) {
    s.npcBehavior = createDefaultStoryProfile(doc.name || 'Character', s.castTier ?? 'hero').npcBehavior;
  }
  if (!Array.isArray(s.notebook)) s.notebook = [];
  if (!Array.isArray(s.relationships)) s.relationships = [];
  if (!Array.isArray(s.trainedActingPresets)) s.trainedActingPresets = [];
  if (!Array.isArray(s.npcBehavior.topics)) s.npcBehavior.topics = [];
  if (!s.npcBehavior.baseLines) s.npcBehavior.baseLines = {};
  return s;
}

/** Apply a 1-click NPC / Background Character archetype preset cleanly onto `doc`. */
export function applyNpcArchetypePreset(doc: PlajahCharacterDoc, presetId: string): NpcArchetypePreset | null {
  const preset = NPC_ARCHETYPE_PRESETS.find((p) => p.id === presetId);
  if (!preset) return null;
  const story = ensureStoryProfile(doc);
  story.castTier = preset.castTier;
  story.occupation = preset.occupation;
  story.faction = preset.faction;
  story.homeLocation = preset.homeZone;
  story.want = preset.want;
  story.fear = preset.fear;
  story.preferredGaitStyle = preset.gaitStyle;
  story.npcBehavior = {
    enabled: true,
    routine: preset.routine,
    socialAttitude: preset.socialAttitude,
    talkativeness: preset.talkativeness,
    reactivity: preset.reactivity,
    homeZone: preset.homeZone,
    topics: [...preset.topics],
    baseLines: {},
  };
  doc.personality.archetype = preset.label;
  doc.personality.lore = preset.lore;
  doc.personality.bio = `${preset.occupation} (${preset.faction}) stationed around ${preset.homeZone}. ${preset.lore}`;
  doc.personality.traits = { ...preset.traits };
  doc.voice.voiceDesignPrompt = preset.voicePrompt;
  return preset;
}

/** Add a timestamped note into the character's writer notebook. */
export function addCharacterNotebookEntry(
  doc: PlajahCharacterDoc,
  input: { kind: CharacterNoteKind; title: string; body: string; tags?: string[]; pinned?: boolean },
): CharacterNotebookEntry {
  const story = ensureStoryProfile(doc);
  const now = Date.now();
  const entry: CharacterNotebookEntry = {
    id: `note-${now}-${Math.random().toString(36).slice(2, 7)}`,
    kind: input.kind,
    title: input.title.trim() || 'Character Note',
    body: input.body.trim(),
    pinned: Boolean(input.pinned),
    tags: (input.tags ?? [input.kind]).map((t) => t.trim()).filter(Boolean),
    createdAt: now,
    updatedAt: now,
  };
  story.notebook = [entry, ...story.notebook].slice(0, 80);
  return entry;
}

/**
 * Intelligent Lore-to-Rig Compiler:
 * Analyzes character lore, cast tier, want/fear, personality traits, and NPC social attitude to produce
 * coherent acting direction, posture poise/openness, gait style, voice casting guidance, and custom
 * performance script lines ready to audition or record in the Voice Studio.
 */
export function deriveRigDirectivesFromStory(doc: PlajahCharacterDoc): StoryRigDirectives {
  const story = ensureStoryProfile(doc);
  const tr = doc.personality.traits;
  const att = story.npcBehavior.socialAttitude;
  const corpus = [
    doc.personality.archetype,
    doc.personality.bio,
    doc.personality.lore,
    story.occupation,
    story.want,
    story.fear,
    story.flaw,
  ].join(' ').toLowerCase();

  const isGuardedText = /guard|sentinel|watch|wary|secret|survivor|shadow|spy|nervous|haunted|cautious/.test(corpus);
  const isFierceText = /rival|fighter|warrior|fierce|command|captain|battle|storm|revenge|champion/.test(corpus);
  const isWarmText = /mentor|healer|merchant|host|artist|warm|compassion|friendly|music|singer|writer/.test(corpus);
  const isScholarText = /scholar|archivist|doctor|scientist|engineer|analyst|tactician|curious/.test(corpus);

  let restingEmotion: EmotionId = 'confident';
  if (att === 'gruff' || (isFierceText && tr.warmth < 0.45)) restingEmotion = 'focused_determined';
  else if (att === 'nervous' || (isGuardedText && tr.directness < 0.55)) restingEmotion = 'urgent_tense';
  else if (att === 'friendly' || (tr.warmth >= 0.68 && tr.humor >= 0.58)) restingEmotion = 'playful_amused';
  else if (isWarmText && tr.warmth >= 0.65) restingEmotion = 'warm_empathy';
  else if (isScholarText && tr.energy < 0.55) restingEmotion = 'warm_empathy';
  else if (tr.directness >= 0.72) restingEmotion = 'confident';

  let subtextEmotion: EmotionId | null = null;
  let suppression = 0;
  if (story.fear && /losing|betray|fail|cornered|alone|threat/.test(story.fear.toLowerCase())) {
    subtextEmotion = att === 'gruff' || isFierceText ? 'vulnerable_sad' : 'urgent_tense';
    suppression = story.castTier === 'hero' || story.castTier === 'supporting' ? 0.55 : 0.35;
  } else if (att === 'guarded') {
    subtextEmotion = 'urgent_tense';
    suppression = 0.45;
  }

  const gazeBehavior: GazeBehavior =
    isFierceText || tr.directness > 0.78 ? 'dominant_hold'
      : att === 'nervous' || att === 'guarded' ? 'guarded_dart'
        : isScholarText ? 'thoughtful_avert'
          : 'conversational';

  const gaitStyle: GaitStyleId =
    story.preferredGaitStyle && story.preferredGaitStyle !== 'natural'
      ? story.preferredGaitStyle
      : isFierceText || tr.directness > 0.74 ? 'confident_stride'
        : att === 'guarded' || att === 'nervous' ? 'guarded_cautious'
          : tr.energy > 0.72 ? 'athletic'
            : tr.warmth > 0.65 && tr.formality < 0.45 ? 'casual_relaxed'
              : 'natural';

  const idlePoise = Math.max(-0.85, Math.min(0.95, (tr.directness - 0.45) * 1.1 + (tr.formality - 0.4) * 0.45 - (att === 'nervous' ? 0.45 : 0)));
  const idleOpenness = Math.max(-0.85, Math.min(0.95, (tr.warmth - 0.48) * 1.25 - (att === 'guarded' || att === 'gruff' ? 0.42 : 0)));

  const isFem = (doc.anatomy.sliders.sex ?? 0.5) < 0.45;
  const age = doc.anatomy.sliders.age ?? 28;
  const agePitch = age > 50 ? -1.5 : age < 23 ? 0.8 : 0;
  const pitch = Math.round(((tr.energy - 0.5) * 1.6 - (tr.directness - 0.5) * 1.4 + agePitch) * 2) / 2;
  const rate = Math.round((0.88 + tr.energy * 0.26 - tr.formality * 0.08) * 100) / 100;
  const emotionExaggeration = Math.round(clamp01(0.35 + tr.warmth * 0.28 + tr.energy * 0.28 - (att === 'guarded' ? 0.18 : 0)) * 100) / 100;
  const recommendedKokoroId = isFem
    ? (tr.warmth > 0.65 ? 'af_bella' : tr.formality > 0.6 ? 'bf_emma' : 'af_sarah')
    : (tr.formality > 0.6 ? 'bm_george' : tr.directness > 0.7 ? 'am_adam' : 'am_michael');

  const timbreWords = [
    tr.warmth > 0.65 ? 'warm' : tr.warmth < 0.38 ? 'dry' : 'natural',
    tr.directness > 0.7 ? 'decisive' : 'measured',
    tr.energy > 0.68 ? 'energetic' : 'unhurried',
    story.occupation ? `${story.occupation.toLowerCase()} cadence` : 'clear conversational cadence',
  ];
  const designPrompt = `${timbreWords.join(', ')} voice (${story.faction || 'independent'}) with ${att} delivery.`;

  const name = doc.name || 'Character';
  const topic0 = story.npcBehavior.topics[0] || `what's happening around ${story.homeLocation || 'the district'}`;
  const suggestedLines: StoryRigDirectives['suggestedLines'] = [
    {
      id: 'cue-intro',
      label: 'Introduction / Greeting',
      emotion: restingEmotion,
      subtext: null,
      text: doc.personality.greeting?.trim() || `I'm ${name}. If you're looking for ${story.occupation.toLowerCase() || 'help'} around ${story.homeLocation || 'here'}, you came to the right place.`,
    },
    {
      id: 'cue-desire',
      label: 'Core Motivation Beat',
      emotion: tr.directness > 0.6 ? 'focused_determined' : 'warm_empathy',
      subtext: subtextEmotion,
      text: story.want?.trim()
        ? `Listen — all I care about right now is this: ${story.want.replace(/\.$/, '')}. Everything else is noise.`
        : `We don't get a second shot at this, so let's make it count.`,
    },
    {
      id: 'cue-vulnerable',
      label: 'Hidden Fear / Subtext Beat',
      emotion: subtextEmotion ?? 'vulnerable_sad',
      subtext: 'confident',
      text: story.fear?.trim()
        ? `I don't talk about it much, alright? What keeps me awake is ${story.fear.charAt(0).toLowerCase() + story.fear.slice(1).replace(/\.$/, '')}.`
        : `Everyone thinks I never hesitate. They just don't see what's riding on this.`,
    },
    {
      id: 'cue-lore',
      label: 'World Lore / NPC Tip',
      emotion: 'warm_empathy',
      subtext: null,
      text: `You want to know what people around ${story.npcBehavior.homeZone || story.homeLocation || 'here'} are whispering about? Keep an eye on ${topic0}.`,
    },
  ];

  const summary = `${story.castTier.toUpperCase()} · Resting ${restingEmotion.replace(/_/g, ' ')}${subtextEmotion ? ` (subtext: ${subtextEmotion.replace(/_/g, ' ')})` : ''} · Gaze ${gazeBehavior.replace(/_/g, ' ')} · Gait ${gaitStyle.replace(/_/g, ' ')}`;

  return {
    restingEmotion,
    subtextEmotion,
    suppression,
    gazeBehavior,
    gaitStyle,
    idlePoise,
    idleOpenness,
    voiceHint: { rate, pitch, emotionExaggeration, designPrompt, recommendedKokoroId },
    suggestedLines,
    summary,
  };
}

/**
 * Deterministic, zero-LLM-cost in-game NPC / Background Character interaction evaluator.
 * Translates authored story, occupation, faction, traits, and social attitude into live
 * expressions, gaze shifts, body gesture style, and contextual dialogue barks for games.
 */
export function evaluateNpcBaseInteraction(
  doc: PlajahCharacterDoc,
  event: NpcInteractionEvent,
  seed = 0,
): NpcInteractionResponse {
  const story = ensureStoryProfile(doc);
  const npc = story.npcBehavior;
  const tr = doc.personality.traits;
  const name = doc.name || 'Character';
  const zone = npc.homeZone || story.homeLocation || 'this district';
  const topic = npc.topics.length ? npc.topics[Math.abs(seed) % npc.topics.length] : `what's moving through ${zone}`;
  const att = npc.socialAttitude;
  const customPool = npc.baseLines[event]?.filter((l) => l.trim().length > 0);

  const pick = (pool: string[]): string => {
    const src = customPool && customPool.length > 0 ? customPool : pool;
    return src[Math.abs(seed) % src.length] ?? '';
  };

  const react = clamp01(npc.reactivity);
  const talk = clamp01(npc.talkativeness);

  if (event === 'player_approach') {
    const emotion: EmotionId =
      att === 'friendly' ? 'warm_empathy'
        : att === 'curious' ? 'playful_amused'
          : att === 'guarded' ? 'focused_determined'
            : att === 'nervous' ? 'urgent_tense'
              : att === 'gruff' ? 'focused_determined'
                : 'confident';
    const gaze: GazeBehavior =
      att === 'nervous' || att === 'guarded' ? 'guarded_dart'
        : att === 'gruff' ? 'dominant_hold'
          : 'conversational';
    const line = pick(
      att === 'friendly'
        ? [`Hey there — welcome over to ${zone}.`, `Good to see a familiar pace around here.`]
        : att === 'gruff'
          ? [`You need something, or just passing through?`, `Keep moving unless you’ve got business with ${story.faction || 'us'}.`]
          : att === 'guarded'
            ? [`Hold on — state your business around ${zone}.`, `Easy. I’ve got eyes on this sector.`]
            : att === 'nervous'
              ? [`Oh! Didn't hear you walk up… everything alright?`, `Stay sharp — ${zone} feels tense today.`]
              : att === 'curious'
                ? [`Interesting timing — haven't seen you around ${zone} before.`, `You look like someone with a story.`]
                : [`Morning. Busy day out in ${zone}.`, `Heading somewhere in a hurry?`],
    );
    return {
      event,
      shouldSpeak: talk >= 0.25 || Boolean(customPool?.length),
      line,
      emotion,
      subtextEmotion: att === 'guarded' ? 'urgent_tense' : null,
      suppression: att === 'guarded' ? 0.45 : 0,
      gaze,
      gestureStyle: att === 'friendly' ? 'open_expansive' : att === 'guarded' || att === 'nervous' ? 'guarded_inward' : 'calm_poised',
      intensity: 0.55 + react * 0.35,
      triggerMicroExpression: react > 0.65,
      triggerPreBreath: talk >= 0.35,
      durationSec: 3.2,
    };
  }

  if (event === 'player_greet') {
    const emotion: EmotionId =
      att === 'friendly' || tr.warmth > 0.65 ? 'joyful'
        : att === 'curious' ? 'playful_amused'
          : att === 'gruff' ? 'confident'
            : att === 'nervous' ? 'warm_empathy'
              : 'confident';
    const line = pick(
      doc.personality.greeting?.trim() && seed === 0
        ? [doc.personality.greeting.trim()]
        : att === 'friendly'
          ? [`Great to see you! I'm ${name} — ${story.occupation.toLowerCase() || 'around here most days'}.`, `Hey! Need anything in ${zone}, just ask.`]
          : att === 'gruff'
            ? [`Yeah, ${name}. Make it quick — I’ve got work to finish.`, `Hmph. Respect the hustle. What do you need?`]
            : att === 'guarded'
              ? [`Name’s ${name}, ${story.faction || 'on duty'}. Keep it clean and we’ll get along.`, `Evening. Quiet shift so far — hope you plan to keep it that way.`]
              : [`Hi — ${name} here. Keeping things running over at ${zone}.`, `Good to meet you. Everything’s moving fast out here today.`],
    );
    return {
      event,
      shouldSpeak: true,
      line,
      emotion,
      subtextEmotion: null,
      suppression: 0,
      gaze: 'conversational',
      gestureStyle: tr.warmth > 0.6 ? 'open_expansive' : 'calm_poised',
      intensity: 0.72 + react * 0.25,
      triggerMicroExpression: false,
      triggerPreBreath: true,
      durationSec: 4.0,
    };
  }

  if (event === 'player_bump') {
    const angry = att === 'gruff' || tr.directness > 0.72;
    const emotion: EmotionId = angry ? 'angry_intense' : att === 'nervous' ? 'surprised_awe' : 'urgent_tense';
    const line = pick(
      angry
        ? [`Watch the shoulder! Plenty of room out here.`, `Hey! Eyes up when you cut across ${zone}.`]
        : att === 'friendly'
          ? [`Whoa — easy there! All good, no harm done.`, `Haha, careful! Almost lost my balance.`]
          : [`Whoa — watch your step!`, `Easy now, didn't see you coming.`],
    );
    return {
      event,
      shouldSpeak: react >= 0.30 || Boolean(customPool?.length),
      line,
      emotion,
      subtextEmotion: angry ? 'urgent_tense' : null,
      suppression: 0.15,
      gaze: angry ? 'dominant_hold' : 'camera_lock',
      gestureStyle: angry ? 'sharp_command' : 'guarded_inward',
      intensity: Math.min(1.25, 0.78 + react * 0.42),
      triggerMicroExpression: true,
      triggerPreBreath: false,
      durationSec: 2.6,
    };
  }

  if (event === 'combat_or_danger') {
    const brave = att === 'guarded' || att === 'gruff' || tr.directness > 0.74;
    const emotion: EmotionId = brave ? 'angry_intense' : 'urgent_tense';
    const line = pick(
      brave
        ? [`Stay behind me — ${story.faction || 'we'} don't back down here!`, `Heads up! Lock down ${zone} right now!`]
        : [`Get clear! Something’s going wrong over here!`, `Whoa — move, move, clear the lane!`],
    );
    return {
      event,
      shouldSpeak: true,
      line,
      emotion,
      subtextEmotion: brave ? 'focused_determined' : 'surprised_awe',
      suppression: brave ? 0.25 : 0.05,
      gaze: brave ? 'dominant_hold' : 'guarded_dart',
      gestureStyle: brave ? 'sharp_command' : 'guarded_inward',
      intensity: 1.15,
      triggerMicroExpression: true,
      triggerPreBreath: true,
      durationSec: 3.4,
    };
  }

  if (event === 'ask_lore') {
    const line = pick([
      `If you want the real word around ${zone}: ${topic}. ${story.want ? `Personally, I'm focused on one thing — ${story.want.charAt(0).toLowerCase() + story.want.slice(1)}` : ''}`.trim(),
      `Word around ${story.faction || zone} is all about ${topic}. Remember where you heard it.`,
    ]);
    return {
      event,
      shouldSpeak: true,
      line,
      emotion: 'warm_empathy',
      subtextEmotion: att === 'guarded' ? 'urgent_tense' : null,
      suppression: att === 'guarded' ? 0.35 : 0,
      gaze: 'conversational',
      gestureStyle: 'emphatic_drive',
      intensity: 0.78,
      triggerMicroExpression: false,
      triggerPreBreath: true,
      durationSec: 4.8,
    };
  }

  // idle_ambient
  const line = pick([
    `Just another shift at ${zone}… wonder what’s next with ${topic}.`,
    story.want ? `Focus, ${name} — ${story.want.charAt(0).toLowerCase() + story.want.slice(1)}` : `Quiet stretch out here today.`,
  ]);
  return {
    event: 'idle_ambient',
    shouldSpeak: talk >= 0.48 || Boolean(customPool?.length),
    line,
    emotion: tr.warmth > 0.6 ? 'warm_empathy' : 'confident',
    subtextEmotion: null,
    suppression: 0,
    gaze: 'thoughtful_avert',
    gestureStyle: 'calm_poised',
    intensity: 0.48,
    triggerMicroExpression: false,
    triggerPreBreath: false,
    durationSec: 3.0,
  };
}

/**
 * Compile a `PlajahCharacterDoc` into a World Hub sync payload (`services/worldHub.ts` shape)
 * so characters authored inside the Character Rigger flow directly into Plajah Worlds, Fabula,
 * and Lorea without duplicating or isolating story work!
 */
export function buildCharacterWorldSyncPayload(doc: PlajahCharacterDoc): {
  character: { refId: string; name: string; bio: string; role: string; tags: string[] };
  lore: Array<{ refId: string; title: string; content: string; type: 'BACKSTORY' | 'FACTION' | 'LOCATION'; tags: string[] }>;
} {
  const story = ensureStoryProfile(doc);
  const bioParts = [
    doc.personality.bio,
    story.occupation && `Occupation: ${story.occupation}`,
    story.faction && `Faction: ${story.faction}`,
    story.want && `Wants: ${story.want}`,
    story.need && `Needs: ${story.need}`,
    story.fear && `Fears: ${story.fear}`,
    story.arcSummary && `Arc: ${story.arcSummary}`,
    doc.voice.voiceDesignPrompt && `Voice: ${doc.voice.voiceDesignPrompt}`,
    story.relationships.length
      ? `Relationships:\n${story.relationships.map((r) => `- ${r.withName} (${r.kind}): ${r.dynamic}`).join('\n')}`
      : '',
  ].filter(Boolean);

  const lore: Array<{ refId: string; title: string; content: string; type: 'BACKSTORY' | 'FACTION' | 'LOCATION'; tags: string[] }> = [];
  if (doc.personality.lore.trim()) {
    lore.push({
      refId: `char-lore:${doc.id}`,
      title: `${doc.name} — Backstory & Lore`,
      content: doc.personality.lore.trim(),
      type: 'BACKSTORY',
      tags: ['character-rigger', story.castTier],
    });
  }
  for (const note of story.notebook.filter((n) => n.pinned || n.kind === 'backstory')) {
    if (!note.body.trim()) continue;
    lore.push({
      refId: `char-note:${doc.id}:${note.id}`,
      title: `${doc.name} · ${note.title}`,
      content: note.body.trim(),
      type: 'BACKSTORY',
      tags: ['character-notebook', ...note.tags],
    });
  }
  if (story.homeLocation.trim()) {
    lore.push({
      refId: `char-loc:${story.homeLocation.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      title: story.homeLocation.trim(),
      content: `Home location / operational zone for ${doc.name} (${story.occupation || story.castTier}).`,
      type: 'LOCATION',
      tags: ['character-rigger'],
    });
  }

  return {
    character: {
      refId: `rig:${doc.id}`,
      name: doc.name || 'Character',
      bio: bioParts.join('\n\n'),
      role: story.occupation || doc.personality.archetype || story.castTier,
      tags: ['character-rigger', story.castTier, ...(story.faction ? [story.faction.toLowerCase()] : [])],
    },
    lore,
  };
}
