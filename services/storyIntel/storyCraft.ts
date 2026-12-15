// services/storyIntel/storyCraft.ts
//
// Platform-wide Story Intelligence Co-Creator & Discovery Engine.
//
// Story Intelligence is NOT just post-hoc analysis of finished media: it runs
// live on Plajah Games, Fabula Edit productions, Comics, Scripts, and Worlds to
// help creators CRAFT, DISCOVER, and DEVELOP the story along the way — and it
// hands rich character/story context directly to the Stunt & Action Design Council
// whenever an action or fight sequence needs to serve the story.
//
// Pure & deterministic-capable: every workflow has BOTH an LLM task builder +
// normalizer AND a rich deterministic fallback so it always works offline and in tests.

import type { ActionSceneScope, ActionStyle } from '../actionCouncil/types';
import type { GameProject } from '../gamestudio/schema';
import { RUNTIMES } from '../gamestudio/runtime';
import {
  allLevels,
  GAME_STORY_KIND,
  GAME_STORY_VERSION,
  type CrossMediumBridgeNote,
  type GameCharacterArc,
  type GameStory,
  type StoryDevelopmentThread,
  type StoryLevel,
  type StoryLevelLayers,
  type StoryThreadKind,
} from '../gamestudio/story/schema';
import type { CharacterMotivation } from '../fabula/story/performance';
import type { SceneLedger } from '../fabula/story/continuityLedger';

export type CraftMedium = 'game' | 'fabula' | 'comic' | 'world' | 'script' | 'hybrid';

export interface StoryCraftContext {
  medium: CraftMedium;
  title: string;
  logline?: string;
  themes?: string[];
  premise?: string;
  characters: Array<{
    id?: string;
    name: string;
    role?: string;
    blurb?: string;
    want?: string;
    need?: string;
    fear?: string;
    arc?: string;
  }>;
  places: Array<{ id?: string; name: string; mood?: string; blurb?: string }>;
  items?: Array<{ id?: string; name: string; blurb?: string }>;
  beats: Array<{
    id: string;
    title: string;
    kind?: string;
    summary: string;
    verb?: string;
    intensity?: number;
    participants?: string[];
    place?: string;
  }>;
  existingThreads?: StoryDevelopmentThread[];
  creatorAsk?: string;
}

export interface StoryDiscoveryResult {
  northStar: string;
  themes: string[];
  characterArcs: GameCharacterArc[];
  threads: StoryDevelopmentThread[];
  /** High-leverage moments where an action/stunt sequence could carry a major story turn. */
  actionOpportunities: Array<{
    beatId?: string;
    title: string;
    whyActionServesStory: string;
    suggestedStyle: ActionStyle;
    interactive: boolean;
  }>;
  nextQuestions: string[];
  source: 'ai' | 'deterministic';
}

export interface BeatDevelopmentTarget {
  beatId: string;
  title: string;
  currentStory: string;
  beatKind?: string;
  place?: string;
  verb?: string;
  participants?: string[];
  ask?: string;
}

export interface BeatDevelopmentResult {
  beatId: string;
  developedStory: string;
  layers: StoryLevelLayers;
  alternativeAngles: Array<{ title: string; pitch: string; emotionalCost: string }>;
  /** Ready-to-pass scene scope if the creator wants the Stunt & Action Council to choreograph this beat. */
  actionScopeSeed?: ActionSceneScope;
  source: 'ai' | 'deterministic';
}

export interface CrossMediumAdaptationResult {
  coreThesis: string;
  sharedContinuityAnchors: string[];
  adaptations: {
    game: { playableLoop: string; environmentalStorytelling: string; setPieceHook: string; choiceAndConsequence: string };
    fabula: { sceneSlugline: string; visualGrammar: string; performanceArc: string; openingShotPrompt: string };
    comic: { pageArchetype: string; gutterPacing: string; splashMoment: string; captionVoice: string };
    world: { canonSummary: string; timelineEvent: string; loreHooks: string[] };
  };
  notes: CrossMediumBridgeNote[];
  source: 'ai' | 'deterministic';
}

export interface CraftTask {
  system: string;
  user: string;
}

const JSON_ONLY =
  'Respond with valid JSON only — no preamble, no code fences. Escape double quotes inside strings and keep no raw line breaks inside string values.';
const str = (v: unknown, fb = ''): string => (typeof v === 'string' && v.trim() ? v.trim() : fb);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const slug = (s: string, fb = 'item') =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36) || fb;

function digestCraftContext(ctx: StoryCraftContext): string {
  return [
    `MEDIUM: ${ctx.medium.toUpperCase()}`,
    `TITLE: ${ctx.title}`,
    ctx.logline ? `LOGLINE: ${ctx.logline}` : '',
    ctx.premise ? `PREMISE / NOTES: ${ctx.premise}` : '',
    ctx.themes?.length ? `THEMES: ${ctx.themes.join(', ')}` : '',
    ctx.characters.length
      ? `CHARACTERS:\n${ctx.characters
          .map(
            (c) =>
              `- ${c.name}${c.role ? ` (${c.role})` : ''}${c.blurb ? `: ${c.blurb}` : ''}${c.want ? ` | wants: ${c.want}` : ''}${c.fear ? ` | fears: ${c.fear}` : ''}`,
          )
          .join('\n')}`
      : 'CHARACTERS: (still discovering)',
    ctx.places.length
      ? `PLACES: ${ctx.places.map((p) => `${p.name}${p.mood ? ` [${p.mood}]` : ''}`).join(', ')}`
      : '',
    ctx.items?.length ? `KEY ITEMS: ${ctx.items.map((i) => i.name).join(', ')}` : '',
    ctx.beats.length
      ? `CURRENT BEATS / LEVELS / SCENES:\n${ctx.beats
          .map(
            (b, i) =>
              `${i + 1}. [${b.id}] ${b.title}${b.kind ? ` (${b.kind})` : ''}${b.place ? ` @ ${b.place}` : ''}${b.verb ? ` | player verb: ${b.verb}` : ''} — ${b.summary}`,
          )
          .join('\n')}`
      : 'CURRENT BEATS: (early discovery — help craft the spine)',
    ctx.existingThreads?.length
      ? `LIVING STORY THREADS ALREADY EXPLORED:\n${ctx.existingThreads.map((t) => `- [${t.status}] ${t.title}: ${t.prompt}`).join('\n')}`
      : '',
    ctx.creatorAsk ? `CREATOR'S QUESTION / DIRECTION: ${ctx.creatorAsk}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

// ── Context builders from existing GameStory, GameProject, or Fabula Prod ────

export function craftContextFromGameStory(story: GameStory, creatorAsk?: string): StoryCraftContext {
  const placeName = (id: string) => story.places.find((p) => p.id === id)?.name || id;
  const castName = (id: string) => story.cast.find((c) => c.id === id)?.name || id;
  const arcById = new Map((story.characterArcs || []).map((a) => [a.castId, a]));

  return {
    medium: 'game',
    title: story.title,
    logline: story.logline,
    themes: story.themes || [],
    premise: story.templateWhy,
    characters: story.cast.map((c) => {
      const a = arcById.get(c.id);
      return {
        id: c.id,
        name: c.name,
        role: c.role,
        blurb: c.blurb,
        want: a?.want,
        need: a?.need,
        fear: a?.fear,
        arc: a?.arc,
      };
    }),
    places: story.places.map((p) => ({ id: p.id, name: p.name, mood: p.mood, blurb: p.blurb })),
    items: story.items.map((i) => ({ id: i.id, name: i.name, blurb: i.blurb })),
    beats: allLevels(story).map((l) => ({
      id: l.id,
      title: l.title,
      kind: l.beat,
      summary: l.story,
      verb: l.verb,
      intensity: l.intensity,
      place: placeName(l.place),
      participants: l.cast.map((lc) => castName(lc.castId)),
    })),
    existingThreads: story.threads || [],
    creatorAsk,
  };
}

/**
 * Run Story Intelligence directly on an existing GameProject — even when no GameStory
 * has been authored yet! Reads its runtime, levels, zones, markers, instances, and rules
 * to seed a living, editable GameStory that the creator can discover and grow along the way.
 */
export function discoverStoryFromGameProject(project: GameProject, now = Date.now()): GameStory {
  if (project.story) return project.story;
  const rt = RUNTIMES[project.runtime.game];
  const places = project.levels.map((lvl, idx) => ({
    id: slug(lvl.id || lvl.name, `place-${idx + 1}`),
    name: lvl.name,
    mood: lvl.look?.preset || (idx === project.levels.length - 1 ? 'storm-lit climax' : 'charged frontier'),
    module: lvl.module.id,
  }));

  const bossNames = new Set<string>();
  const enemyNames = new Set<string>();
  const itemNames = new Set<string>();
  for (const lvl of project.levels) {
    for (const r of lvl.rules || []) {
      for (const a of r.do || []) {
        if (a.action === 'spawnBoss' && typeof a.who === 'string' && a.who.trim()) bossNames.add(a.who.trim());
        if (a.action === 'spawnWave' && typeof a.who === 'string' && a.who.trim()) enemyNames.add(a.who.trim());
        if (a.action === 'giveItem' && typeof a.item === 'string' && a.item.trim()) itemNames.add(a.item.trim());
      }
      if (r.when.event === 'itemsCollected' && typeof r.when.item === 'string' && r.when.item.trim()) {
        itemNames.add(r.when.item.trim());
      }
    }
  }

  const cast: GameStory['cast'] = [
    { id: 'hero', name: `${project.name} Protagonist`, role: 'hero', blurb: 'The playable lead — refine their name, wound, and want with Story Intelligence.' },
    ...[...bossNames].map((n) => ({ id: slug(n, 'boss'), name: n, role: 'boss' as const, blurb: 'Discovered from level boss rules.' })),
    ...[...enemyNames]
      .filter((n) => !bossNames.has(n))
      .map((n) => ({ id: slug(n, 'foe'), name: n, role: 'enemy' as const, blurb: 'Discovered from level wave rules.' })),
  ];
  if (cast.length === 1) {
    cast.push({ id: 'rival', name: 'The Warden', role: 'rival', blurb: 'Counterforce guarding the heart of the world — ready to be named and fleshed out.' });
  }

  const items: GameStory['items'] = itemNames.size
    ? [...itemNames].map((n) => ({ id: slug(n, 'item'), name: n, blurb: 'Discovered from level rules.' }))
    : [{ id: 'key-relic', name: 'The Anchor Relic', blurb: 'A tangible object tying the player’s journey to the world’s stakes.' }];

  const beatForIdx = (i: number, n: number): StoryLevel['beat'] => {
    if (i === 0) return 'hook';
    if (i === n - 1) return n >= 3 ? 'climax' : 'test';
    if (i === 1) return 'teach';
    if (i === n - 2 && n >= 4) return 'twist';
    return i % 2 === 0 ? 'breather' : 'test';
  };

  const levels: StoryLevel[] = project.levels.map((lvl, i) => {
    const placeId = places[i].id;
    const hasGoalZone = lvl.zones.some((z) => z.kind === 'trigger');
    const bossRule = lvl.rules.find((r) => r.do.some((a) => a.action === 'spawnBoss'));
    const bossTarget = bossRule?.do.find((a) => a.action === 'spawnBoss')?.who;
    const goal: StoryLevel['goal'] =
      typeof bossTarget === 'string' && cast.some((c) => c.id === slug(bossTarget, 'boss'))
        ? { kind: 'defeat', target: slug(bossTarget, 'boss') }
        : hasGoalZone
          ? { kind: 'reach', target: placeId }
          : project.template === 'adventure'
            ? { kind: 'explore' }
            : { kind: 'clear' };
    const beat = beatForIdx(i, project.levels.length);
    return {
      id: slug(lvl.id || lvl.name, `lvl-${i + 1}`),
      title: lvl.name,
      beat,
      place: placeId,
      goal,
      story:
        lvl.rules.find((r) => r.do.some((a) => a.action === 'showText'))?.do.find((a) => a.action === 'showText')?.text?.toString() ||
        `Play unfolds across ${lvl.name}${lvl.instances.length ? ` (${lvl.instances.length} placed set pieces)` : ''}. Use Story Intelligence to discover what turns here.`,
      cast: cast.slice(1, 3).map((c) => ({ castId: c.id, as: c.role === 'boss' ? 'boss' : 'enemy', count: c.role === 'boss' ? 1 : 4 })),
      tellBy: ['environment', 'play'],
      minutes: project.template === 'adventure' ? 6 : 4,
      intensity: beat === 'climax' ? 5 : beat === 'twist' ? 4 : beat === 'breather' ? 2 : 3,
    };
  });

  const seeded: GameStory = {
    kind: GAME_STORY_KIND,
    version: GAME_STORY_VERSION,
    id: `story_${slug(project.id)}_${now.toString(36)}`,
    title: project.name,
    logline: `Living story discovered from ${project.name}${rt ? ` (${rt.name} runtime)` : ''} — craft characters, themes, choices, and interactive action set pieces as you build.`,
    source: { kind: 'idea', ref: project.id },
    template: project.template,
    templateWhy: `Running natively on ${rt?.name || project.runtime.game} (${project.template}) with ${project.levels.length} playable level${project.levels.length === 1 ? '' : 's'}.`,
    cast,
    places,
    items,
    chapters: [{ id: 'act-1', title: 'Act I · Discovered Campaign', act: 1, levels }],
    themes: ['What we fight for reshapes the world we leave behind'],
    createdAt: now,
    updatedAt: now,
  };

  const discovery = deterministicStoryDiscovery(craftContextFromGameStory(seeded), now);
  seeded.characterArcs = discovery.characterArcs;
  seeded.threads = discovery.threads;
  return seeded;
}

export function craftContextFromFabulaProd(prod: any, creatorAsk?: string): StoryCraftContext {
  const rels = prod?.storyIntel?.relationships;
  const charReads = new Map<string, any>((rels?.characters || []).map((c: any) => [String(c.name || '').toLowerCase(), c]));
  const beats: StoryCraftContext['beats'] = [];
  for (const act of arr(prod?.acts)) {
    for (const sc of arr(act?.scenes)) {
      beats.push({
        id: sc.id || slug(sc.title || sc.slugline, 'sc'),
        title: sc.slugline || sc.title || 'Scene',
        kind: sc.mode || 'scene',
        summary: str(sc.bible?.intent || sc.script?.slice(0, 260) || sc.summary, '(unwritten beat)'),
        place: sc.slugline || sc.title,
        participants: arr(sc.bible?.characters).map((c: any) => c.name).filter(Boolean),
      });
    }
  }
  return {
    medium: 'fabula',
    title: str(prod?.title, 'Untitled Production'),
    logline: str(prod?.description),
    themes: typeof prod?.themes === 'string' ? prod.themes.split(/[,;]+/).map((s: string) => s.trim()).filter(Boolean) : arr(prod?.themes),
    characters: arr(prod?.cast)
      .filter((c: any) => c?.name)
      .map((c: any) => {
        const rd = charReads.get(String(c.name).toLowerCase());
        return {
          id: c.id,
          name: c.name,
          role: c.role,
          blurb: c.looks || c.personality,
          want: rd?.want,
          need: rd?.need,
          fear: rd?.fear,
          arc: rd?.arc,
        };
      }),
    places: arr(prod?.worldCats?.places).map((p: any) => ({ id: p.id, name: p.name, blurb: p.notes || p.content })),
    items: arr(prod?.worldCats?.props).map((p: any) => ({ id: p.id, name: p.name, blurb: p.notes || p.content })),
    beats,
    existingThreads: arr(prod?.storyIntel?.threads),
    creatorAsk,
  };
}

// ── Scope builders for handing off from Story Intelligence -> Action Council ─

export function actionScopeFromGameLevel(
  story: GameStory,
  level: StoryLevel,
  opts: { actionStyle?: ActionStyle; interactive?: boolean } = {},
): ActionSceneScope {
  const place = story.places.find((p) => p.id === level.place);
  const arcMap = new Map((story.characterArcs || []).map((a) => [a.castId, a]));
  const flat = allLevels(story);
  const idx = flat.findIndex((l) => l.id === level.id);
  const prev = idx > 0 ? flat[idx - 1] : undefined;
  const next = idx >= 0 && idx < flat.length - 1 ? flat[idx + 1] : undefined;

  const hero = story.cast.find((c) => c.role === 'hero');
  const levelMembers = [
    ...(hero ? [{ cast: hero, role: 'protagonist' as const }] : []),
    ...level.cast
      .map((lc) => {
        const c = story.cast.find((x) => x.id === lc.castId);
        if (!c || c.id === hero?.id) return null;
        return {
          cast: c,
          role: (lc.as === 'boss' ? 'boss' : lc.as === 'ally' ? 'ally' : lc.as === 'enemy' ? 'antagonist' : 'bystander') as ActionSceneScope['participants'][number]['role'],
        };
      })
      .filter((x): x is NonNullable<typeof x> => !!x),
  ];

  const hasBoss = level.cast.some((c) => c.as === 'boss');
  const inferredStyle: ActionStyle =
    opts.actionStyle ||
    (story.template === 'racer'
      ? 'aerial_vehicle'
      : hasBoss
        ? 'boss_encounter'
        : level.goal.kind === 'escape'
          ? 'disaster_escape'
          : level.verb && /sound|silent|stealth|sneak/i.test(level.verb)
            ? 'stealth_ambush'
            : story.template === 'fighter'
              ? 'martial_duel'
              : 'environmental_action');

  const item = level.item ? story.items.find((i) => i.id === level.item) : undefined;
  const hazards = [
    place?.mood ? `${place.mood} environmental pressure in ${place.name}` : `shifting terrain across ${place?.name || level.title}`,
    ...(level.verb ? [`mechanic hazard tied to "${level.verb}"`] : []),
  ];

  return {
    medium: 'game',
    title: `${level.title} — Action Set Piece`,
    location: place?.name || level.title,
    timeOfDay: place?.mood,
    premise: level.story,
    actionStyle: inferredStyle,
    participants: levelMembers.map(({ cast, role }) => {
      const arc = arcMap.get(cast.id);
      return {
        id: cast.id,
        name: cast.name,
        role,
        want: arc?.want,
        need: arc?.need,
        fear: arc?.fear,
        arcInScene: arc?.arc || level.storyLayers?.characterTurn,
        fightingStyle: arc?.gameplayExpression || cast.blurb,
        worldRef: cast.worldRef,
      };
    }),
    environmentHazards: hazards,
    keyProps: [
      ...(item ? [item.name] : []),
      ...(level.storyLayers?.environmentalTells?.slice(0, 2) || []),
    ],
    emotionalStake: level.storyLayers?.subtext || level.storyLayers?.characterTurn || `${story.title}: ${level.beat} turn at ${place?.name || level.title}`,
    targetDurationSec: clamp((level.minutes || 4) * 8, 20, 90),
    interactive: opts.interactive ?? true,
    levelId: level.id,
    storyContext: {
      projectTitle: story.title,
      logline: story.logline,
      themes: story.themes,
      precedingBeat: prev ? `${prev.title}: ${prev.story}` : undefined,
      followingBeat: next ? `${next.title}: ${next.story}` : undefined,
      activeThreads: (story.threads || []).filter((t) => t.status !== 'parked').map((t) => `${t.title}: ${t.payoff}`),
    },
  };
}

export function actionScopeFromFabulaScene(
  prod: any,
  scene: any,
  motivations: Record<string, CharacterMotivation> = {},
  ledger?: SceneLedger,
  opts: { actionStyle?: ActionStyle; interactive?: boolean } = {},
): ActionSceneScope {
  const flat: any[] = arr(prod?.acts).flatMap((a: any) => arr(a?.scenes));
  const idx = flat.findIndex((s) => s.id === scene?.id);
  const prev = idx > 0 ? flat[idx - 1] : undefined;
  const next = idx >= 0 && idx < flat.length - 1 ? flat[idx + 1] : undefined;
  const bibleChars = arr(scene?.bible?.characters);
  const castList = bibleChars.length ? bibleChars : arr(prod?.cast).slice(0, 3);

  const continuityNotes: string[] = [];
  if (ledger?.shots?.[0]) {
    for (const c of ledger.shots[0].characters) {
      if (c.props.length) continuityNotes.push(`${c.name} holds ${c.props.join(', ')}`);
      if (c.marks.length) continuityNotes.push(`${c.name} carries ${c.marks.join(', ')}`);
      if (c.wardrobe.length) continuityNotes.push(`${c.name}: ${c.wardrobe.join(', ')}`);
    }
    if (ledger.shots[0].environment.keySide) {
      continuityNotes.push(`Key light from ${ledger.shots[0].environment.keySide}`);
    }
  }

  const keyProps = [
    ...(ledger?.shots?.[0]?.environment?.required || []),
    ...arr(prod?.worldCats?.props).slice(0, 3).map((p: any) => p.name).filter(Boolean),
  ];

  const text = `${scene?.slugline || ''} ${scene?.title || ''} ${scene?.script || ''}`.toLowerCase();
  const inferredStyle: ActionStyle =
    opts.actionStyle ||
    (/chase|pursuit|flee|escape|run|car|ship|road/.test(text)
      ? 'chase'
      : /gun|shoot|rifle|firefight|pistol/.test(text)
        ? 'gun_fu'
        : /sneak|stealth|shadow|silent|ambush/.test(text)
          ? 'stealth_ambush'
          : /collapse|fire|flood|crash|explod/.test(text)
            ? 'disaster_escape'
            : /sword|blade|knife|duel|parry|martial/.test(text)
              ? 'martial_duel'
              : 'brawl');

  return {
    medium: opts.interactive ? 'hybrid' : 'fabula',
    title: str(scene?.title || scene?.slugline, 'Action Sequence'),
    location: str(scene?.slugline || scene?.bible?.environment_lock, 'Scene Location'),
    timeOfDay: ledger?.shots?.[0]?.environment?.timeOfDay,
    premise: str(scene?.bible?.intent || scene?.script?.slice(0, 500) || scene?.summary, 'A pivotal physical confrontation that turns the scene.'),
    actionStyle: inferredStyle,
    participants: castList.map((c: any, i: number) => {
      const name = str(c?.name, `Character ${i + 1}`);
      const m = motivations[name] || motivations[name.toLowerCase()] || motivations[name.toUpperCase()];
      const prodCast = arr(prod?.cast).find((x: any) => String(x?.name || '').toLowerCase() === name.toLowerCase());
      return {
        id: c.id || prodCast?.id,
        name,
        role: i === 0 ? 'protagonist' : i === 1 ? 'antagonist' : 'ally',
        want: m?.want,
        need: m?.need,
        fear: m?.fear,
        arcInScene: c.arc_in_scene,
        visualLock: c.visual_lock || prodCast?.looks,
      };
    }),
    environmentHazards: ledger?.shots?.[0]?.environment?.dressing?.slice(0, 3) || [str(scene?.bible?.environment_lock, 'Tight architectural obstacles')],
    keyProps: keyProps.slice(0, 4),
    emotionalStake: str(scene?.bible?.subtext_read || scene?.bible?.intent, 'What breaks between these characters if neither yields'),
    targetDurationSec: 26,
    interactive: !!opts.interactive,
    sceneId: scene?.id,
    storyContext: {
      projectTitle: prod?.title,
      logline: prod?.description,
      themes: typeof prod?.themes === 'string' ? prod.themes.split(/[,;]+/).map((s: string) => s.trim()).filter(Boolean) : arr(prod?.themes),
      precedingBeat: prev ? `${prev.slugline || prev.title}: ${str(prev.bible?.intent || prev.script?.slice(0, 140))}` : undefined,
      followingBeat: next ? `${next.slugline || next.title}: ${str(next.bible?.intent || next.script?.slice(0, 140))}` : undefined,
      continuityNotes,
      activeThreads: arr(prod?.storyIntel?.threads).filter((t: any) => t?.status !== 'parked').map((t: any) => `${t.title}: ${t.payoff}`),
      lightingPlan: scene?.bible?.lighting_plan,
      environmentLock: scene?.bible?.environment_lock,
    },
  };
}

// ── 1. Discover Story Layers (Co-Creation & Discovery) ───────────────────────

export function discoverStoryLayersTask(ctx: StoryCraftContext): CraftTask {
  return {
    system: [
      'You are Plajah Story Intelligence acting as a creative story-development partner across Games, Fabula Film/Edit, Comics, and Worlds.',
      'You are NOT just analyzing finished work — you are actively helping the creator DISCOVER and CRAFT the story along the way.',
      'Look for hidden narrative gold inside what already exists: character want/need/fear contradictions, how gameplay verbs or visual motifs can express emotional theme, organic twist seeds, and high-leverage moments where an action/stunt sequence should carry a character turn.',
      'Never overwrite the creator’s voice; offer concrete, evocative discoveries grounded in their names, places, and beats.',
      JSON_ONLY,
      'Schema:',
      '{"northStar":"1-2 sentences naming the emotional core hiding in this project","themes":["string"],"characterArcs":[{"castId":"id or slug","want":"string","need":"string","fear":"string","wound":"string","arc":"start -> end","gameplayExpression":"how their arc shows in play or physical movement"}],"threads":[{"kind":"character_layer|mystery_hook|mechanic_metaphor|twist_seed|world_echo|action_payoff","title":"string","prompt":"what if / creative discovery question","payoff":"what this adds to the story","linkedLevelIds":["beat id"],"linkedCastIds":["cast id"],"mediums":["game","fabula","comic","world"]}],"actionOpportunities":[{"beatId":"beat id","title":"string","whyActionServesStory":"string","suggestedStyle":"martial_duel|brawl|chase|stealth_ambush|boss_encounter|disaster_escape|aerial_vehicle|gun_fu|environmental_action","interactive":true}],"nextQuestions":["3 sharp questions that help the creator unlock the next chapter"]}',
    ].join('\n\n'),
    user: digestCraftContext(ctx),
  };
}

export function deterministicStoryDiscovery(ctx: StoryCraftContext, now = Date.now()): StoryDiscoveryResult {
  const hero = ctx.characters[0] || { id: 'hero', name: 'The Lead', role: 'hero' };
  const foe = ctx.characters.find((c) => c !== hero && /boss|rival|enemy|antag/i.test(c.role || '')) || ctx.characters[1];
  const firstBeat = ctx.beats[0];
  const peakBeat = [...ctx.beats].sort((a, b) => (b.intensity || 0) - (a.intensity || 0))[0] || firstBeat;
  const verbBeat = ctx.beats.find((b) => b.verb);

  const themes = ctx.themes?.length
    ? [...ctx.themes]
    : [
        `What ${hero.name} protects vs. what surviving costs them`,
        foe ? `The shared fracture uniting ${hero.name} and ${foe.name}` : 'Every place remembers what happened there',
      ];

  const characterArcs: GameCharacterArc[] = (ctx.characters.length ? ctx.characters : [hero]).slice(0, 6).map((c) => {
    const isLead = c === hero;
    const isFoe = c === foe;
    return {
      castId: c.id || slug(c.name, 'char'),
      want: c.want || (isLead ? `survive ${ctx.title} and restore what was broken` : isFoe ? 'control the outcome at any price' : 'protect their corner of the world'),
      need: c.need || (isLead ? 'trust allies instead of carrying the burden alone' : isFoe ? 'face the truth they buried' : 'choose a side when pressure rises'),
      fear: c.fear || (isLead ? 'failing the people who count on them' : 'losing power and being seen as vulnerable'),
      wound: isLead ? 'A past loss that taught them never to lower their guard.' : isFoe ? 'A betrayal that curdled their conviction into ruthlessness.' : undefined,
      arc: c.arc || (isLead ? 'guarded survival -> deliberate sacrifice for others' : isFoe ? 'unquestioned control -> exposed desperation' : 'reluctant witness -> active ally'),
      gameplayExpression: isLead
        ? verbBeat?.verb
          ? `Using "${verbBeat.verb}" begins as pure survival, then becomes how ${c.name} rescues others.`
          : 'Defensive parries and protective positioning evolve into decisive momentum shifts.'
        : 'Telegraphs over-committed force whenever their composure cracks.',
    };
  });

  const threads: StoryDevelopmentThread[] = [
    {
      id: `th_char_${now.toString(36)}_1`,
      kind: 'character_layer',
      title: `${hero.name}’s Private Contradiction`,
      prompt: `What does ${hero.name} insist they are fighting for in "${firstBeat?.title || ctx.title}" that hides what they actually fear losing?`,
      payoff: 'Turns every confrontation and quiet breather into a two-level emotional scene with real subtext.',
      status: 'exploring',
      linkedLevelIds: firstBeat ? [firstBeat.id] : [],
      linkedCastIds: [hero.id || slug(hero.name)],
      mediums: ['game', 'fabula', 'comic', 'world'],
      createdAt: now,
    },
    {
      id: `th_mech_${now.toString(36)}_2`,
      kind: 'mechanic_metaphor',
      title: verbBeat?.verb ? `Turn "${verbBeat.verb}" Into Emotional Theme` : 'Let Gameplay Verbs Speak Character Truth',
      prompt: verbBeat?.verb
        ? `How can "${verbBeat.verb}" in ${verbBeat.title} evolve by the climax so the player feels ${hero.name}’s emotional growth in their hands?`
        : `Which core action the player repeats across ${ctx.title} can reverse its meaning at the midpoint twist?`,
      payoff: 'Fuses gameplay and narrative so the story is discovered through play, never dumped in exposition.',
      status: 'exploring',
      linkedLevelIds: verbBeat ? [verbBeat.id] : peakBeat ? [peakBeat.id] : [],
      mediums: ['game', 'world'],
      createdAt: now,
    },
    {
      id: `th_act_${now.toString(36)}_3`,
      kind: 'action_payoff',
      title: `Character-Revealing Set Piece at ${peakBeat?.title || ctx.places[0]?.name || 'the Climax'}`,
      prompt: `Instead of a straight victory in "${peakBeat?.title || ctx.title}", what mid-fight reversal forces ${hero.name}${foe ? ` and ${foe.name}` : ''} to reveal who they really are?`,
      payoff: 'Feeds directly into the Stunt & Action Council to build a signature sequence that leaves lasting story scars.',
      status: 'exploring',
      linkedLevelIds: peakBeat ? [peakBeat.id] : [],
      linkedCastIds: [hero.id || slug(hero.name), ...(foe ? [foe.id || slug(foe.name)] : [])],
      mediums: ['game', 'fabula', 'comic'],
      createdAt: now,
    },
    {
      id: `th_world_${now.toString(36)}_4`,
      kind: 'world_echo',
      title: `Environmental Witness in ${ctx.places[0]?.name || 'the World'}`,
      prompt: `What physical trace left behind in ${ctx.places[0]?.name || 'the opening location'} quietly foreshadows the true antagonist before anyone speaks their name?`,
      payoff: 'Rewards observant players and viewers across Games, Fabula Edit, Comics, and Plajah Worlds.',
      status: 'exploring',
      mediums: ['game', 'fabula', 'world'],
      createdAt: now,
    },
  ];

  const actionOpportunities: StoryDiscoveryResult['actionOpportunities'] = (peakBeat ? [peakBeat] : []).concat(
    ctx.beats.filter((b) => b !== peakBeat && (b.intensity ?? 0) >= 4).slice(0, 1),
  ).map((b) => ({
    beatId: b.id,
    title: `${b.title} — Signature Sequence`,
    whyActionServesStory: `High-pressure turning point where ${hero.name}’s physical choices in ${b.place || b.title} can externalize their internal arc without stopping for a lecture.`,
    suggestedStyle: b.kind === 'climax' ? 'boss_encounter' : b.verb && /stealth|sound/i.test(b.verb) ? 'stealth_ambush' : 'environmental_action',
    interactive: ctx.medium === 'game' || ctx.medium === 'hybrid',
  }));

  return {
    northStar: `${ctx.title} comes alive when ${hero.name}’s outer objective collides with their hidden fear — turning ${ctx.places[0]?.name || 'every setting'} and every kinetic clash into a crucible of character change.`,
    themes,
    characterArcs,
    threads,
    actionOpportunities,
    nextQuestions: [
      `What secret truth about ${foe?.name || 'the central threat'} makes them believe they are right?`,
      `Which single object or landmark should appear intact at the start of ${ctx.title} and visibly transformed by the end?`,
      `Where should the player or audience be forced to make an irreversible choice under pressure?`,
    ],
    source: 'deterministic',
  };
}

export function normalizeStoryDiscovery(raw: any, ctx: StoryCraftContext, now = Date.now()): StoryDiscoveryResult {
  const fb = deterministicStoryDiscovery(ctx, now);
  if (!raw || typeof raw !== 'object') return fb;
  const threadKinds: StoryThreadKind[] = ['character_layer', 'mystery_hook', 'mechanic_metaphor', 'twist_seed', 'world_echo', 'action_payoff'];
  const arcs: GameCharacterArc[] = arr(raw.characterArcs)
    .filter((a) => str(a?.castId) || str(a?.want))
    .map((a, i) => ({
      castId: str(a.castId, fb.characterArcs[i]?.castId || `char-${i + 1}`),
      want: str(a.want, fb.characterArcs[i]?.want || 'achieve the goal'),
      need: str(a.need, fb.characterArcs[i]?.need || 'confront the truth'),
      fear: str(a.fear, fb.characterArcs[i]?.fear || 'losing what matters'),
      wound: str(a.wound) || undefined,
      arc: str(a.arc, fb.characterArcs[i]?.arc || 'guarded -> transformed'),
      gameplayExpression: str(a.gameplayExpression) || undefined,
    }));
  const threads: StoryDevelopmentThread[] = arr(raw.threads)
    .filter((t) => str(t?.title) && str(t?.prompt))
    .slice(0, 8)
    .map((t, i) => ({
      id: `th_${now.toString(36)}_${i + 1}`,
      kind: (threadKinds.includes(t.kind) ? t.kind : 'character_layer') as StoryThreadKind,
      title: str(t.title),
      prompt: str(t.prompt),
      payoff: str(t.payoff, 'Deepens emotional stakes and narrative cohesion.'),
      status: 'exploring',
      linkedLevelIds: arr(t.linkedLevelIds).map((x) => str(x)).filter(Boolean),
      linkedCastIds: arr(t.linkedCastIds).map((x) => str(x)).filter(Boolean),
      mediums: arr(t.mediums).filter((m) => ['game', 'fabula', 'comic', 'world'].includes(m)),
      createdAt: now,
    }));
  const opps = arr(raw.actionOpportunities)
    .filter((o) => str(o?.title))
    .slice(0, 4)
    .map((o) => ({
      beatId: str(o.beatId) || undefined,
      title: str(o.title),
      whyActionServesStory: str(o.whyActionServesStory, 'Turns kinetic action into character revelation.'),
      suggestedStyle: (str(o.suggestedStyle, 'environmental_action') as ActionStyle),
      interactive: typeof o.interactive === 'boolean' ? o.interactive : ctx.medium === 'game',
    }));

  return {
    northStar: str(raw.northStar, fb.northStar),
    themes: arr(raw.themes).map((x) => str(x)).filter(Boolean).length ? arr(raw.themes).map((x) => str(x)).filter(Boolean) : fb.themes,
    characterArcs: arcs.length ? arcs : fb.characterArcs,
    threads: threads.length ? threads : fb.threads,
    actionOpportunities: opps.length ? opps : fb.actionOpportunities,
    nextQuestions: arr(raw.nextQuestions).map((x) => str(x)).filter(Boolean).length
      ? arr(raw.nextQuestions).map((x) => str(x)).filter(Boolean).slice(0, 5)
      : fb.nextQuestions,
    source: 'ai',
  };
}

// ── 2. Develop & Co-Craft a Specific Level / Scene Beat ──────────────────────

export function developStoryBeatTask(ctx: StoryCraftContext, target: BeatDevelopmentTarget): CraftTask {
  return {
    system: [
      'You are Plajah Story Intelligence co-writing and deepening a specific game level or story beat alongside the creator.',
      'Build out subtext, a concrete mid-beat character turn, environmental storytelling details the audience/player discovers without exposition, an organic player choice with downstream consequence (when in a game), crisp in-moment dialogue/bark lines, and 2 genuinely different alternative angles.',
      JSON_ONLY,
      'Schema:',
      '{"developedStory":"rich 2-3 sentence story description for this beat","layers":{"subtext":"what is unsaid underneath","characterTurn":"who changes and why","environmentalTells":["3 concrete visual details in the room"],"playerChoice":{"prompt":"choice under pressure","consequence":"what shifts later"},"dialogueBarks":["2-3 short authentic lines heard during play or action"]},"alternativeAngles":[{"title":"string","pitch":"string","emotionalCost":"string"}]}',
    ].join('\n\n'),
    user: [
      digestCraftContext(ctx),
      '',
      `BEAT TO DEVELOP: [${target.beatId}] ${target.title}`,
      target.beatKind ? `BEAT ROLE: ${target.beatKind}` : '',
      target.place ? `PLACE: ${target.place}` : '',
      target.verb ? `GAMEPLAY VERB: ${target.verb}` : '',
      target.participants?.length ? `PARTICIPANTS: ${target.participants.join(', ')}` : '',
      `CURRENT STORY: ${target.currentStory || '(just a seed so far)'}`,
      target.ask ? `CREATOR NOTE: ${target.ask}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

export function deterministicBeatDevelopment(ctx: StoryCraftContext, target: BeatDevelopmentTarget): BeatDevelopmentResult {
  const lead = target.participants?.[0] || ctx.characters[0]?.name || 'The hero';
  const place = target.place || ctx.places[0]?.name || target.title;
  const theme = ctx.themes?.[0] || 'what survival asks of the soul';

  const developedStory = [
    target.currentStory?.trim() || `${lead} crosses ${place} as pressure closes in.`,
    `Beneath the immediate objective${target.verb ? ` (${target.verb})` : ''}, ${lead} uncovers an unsettling echo of "${theme}" that forces a shift in loyalty before the exit opens.`,
  ].join(' ');

  const layers: StoryLevelLayers = {
    subtext: `${lead} treats the mission as purely tactical so they don’t have to admit how personal ${place} has become.`,
    characterTurn: `Halfway through ${target.title}, ${lead} realizes pushing harder only mirrors the antagonist — and must risk vulnerability to move forward.`,
    environmentalTells: [
      `A scarred landmark inside ${place} showing someone tried — and failed — to hold this ground before.`,
      `Personal remnants left near cover that humanize the people caught in the conflict.`,
      `Lighting and sound shifting as the beat approaches its turning point, telegraphing danger without HUD text.`,
    ],
    playerChoice: {
      prompt: `At the pivot of ${target.title}, save the endangered witness/artifact or press the tactical advantage?`,
      consequence: 'Carries forward into later ally dialogue, environmental state, and the final confrontation’s stakes.',
    },
    dialogueBarks: [
      `"Look at the walls — we aren't the first ones trapped in here."`,
      `"Hold the line! If we drop this now, we lose more than ground."`,
    ],
  };

  return {
    beatId: target.beatId,
    developedStory,
    layers,
    alternativeAngles: [
      {
        title: 'Intimate Restraint',
        pitch: `Strip away reinforcements in ${place} so the beat plays as a quiet cat-and-mouse confrontation carried by environmental clues.`,
        emotionalCost: 'Forces the player/viewer to sit with the silence and witness the human cost up close.',
      },
      {
        title: 'Escalating Kinetic Crucible',
        pitch: `Turn ${place} into a collapsing interactive set piece where ${target.verb || 'movement and timing'} must execute while the story turn hits mid-action.`,
        emotionalCost: 'The landmark is permanently altered and one ally/item cannot make it through untouched.',
      },
    ],
    source: 'deterministic',
  };
}

export function normalizeBeatDevelopment(raw: any, ctx: StoryCraftContext, target: BeatDevelopmentTarget): BeatDevelopmentResult {
  const fb = deterministicBeatDevelopment(ctx, target);
  if (!raw || typeof raw !== 'object') return fb;
  const rL = raw.layers || {};
  return {
    beatId: target.beatId,
    developedStory: str(raw.developedStory, fb.developedStory),
    layers: {
      subtext: str(rL.subtext, fb.layers.subtext),
      characterTurn: str(rL.characterTurn, fb.layers.characterTurn),
      environmentalTells: arr(rL.environmentalTells).map((x) => str(x)).filter(Boolean).length
        ? arr(rL.environmentalTells).map((x) => str(x)).filter(Boolean).slice(0, 5)
        : fb.layers.environmentalTells,
      playerChoice:
        str(rL.playerChoice?.prompt)
          ? { prompt: str(rL.playerChoice.prompt), consequence: str(rL.playerChoice.consequence, 'Shifts later alliances and scene tone.') }
          : fb.layers.playerChoice,
      dialogueBarks: arr(rL.dialogueBarks).map((x) => str(x)).filter(Boolean).length
        ? arr(rL.dialogueBarks).map((x) => str(x)).filter(Boolean).slice(0, 5)
        : fb.layers.dialogueBarks,
    },
    alternativeAngles: arr(raw.alternativeAngles)
      .filter((a) => str(a?.title) && str(a?.pitch))
      .slice(0, 3)
      .map((a) => ({
        title: str(a.title),
        pitch: str(a.pitch),
        emotionalCost: str(a.emotionalCost, 'Changes what the characters carry forward.'),
      })),
    source: 'ai',
  };
}

// ── 3. Cross-Medium Story Development (Game ↔ Fabula ↔ Comic ↔ World) ───────

export function crossMediumAdaptTask(ctx: StoryCraftContext, focusBeat?: string): CraftTask {
  return {
    system: [
      'You are Plajah Story Intelligence developing ONE living story across every creative medium on the platform: Games (playable agency), Fabula Edit (cinematic visuals, camera & performance), Comics / Graphic Novels (sequential panel choreography & gutters), and Plajah Worlds (canonical timeline & lore).',
      'Never flatten mediums into copy-paste summaries. Show what ONLY each medium can express best while keeping characters, props, scars, and themes canonically locked across all four.',
      JSON_ONLY,
      'Schema:',
      '{"coreThesis":"string","sharedContinuityAnchors":["3 concrete props/scars/truths that stay identical across every medium"],"adaptations":{"game":{"playableLoop":"string","environmentalStorytelling":"string","setPieceHook":"string","choiceAndConsequence":"string"},"fabula":{"sceneSlugline":"string","visualGrammar":"string","performanceArc":"string","openingShotPrompt":"string"},"comic":{"pageArchetype":"string","gutterPacing":"string","splashMoment":"string","captionVoice":"string"},"world":{"canonSummary":"string","timelineEvent":"string","loreHooks":["string"]}}}',
    ].join('\n\n'),
    user: `${digestCraftContext(ctx)}${focusBeat ? `\n\nFOCUS BEAT / SCENE: ${focusBeat}` : ''}`,
  };
}

export function deterministicCrossMediumAdaptation(
  ctx: StoryCraftContext,
  focusBeat?: string,
  now = Date.now(),
): CrossMediumAdaptationResult {
  const lead = ctx.characters[0]?.name || 'The Lead';
  const place = ctx.places[0]?.name || 'the central landmark';
  const item = ctx.items?.[0]?.name || 'the signature artifact';
  const beat = ctx.beats.find((b) => b.id === focusBeat || b.title === focusBeat) || ctx.beats[0];
  const beatTitle = beat?.title || ctx.title;

  const adaptations: CrossMediumAdaptationResult['adaptations'] = {
    game: {
      playableLoop: `Express "${beatTitle}" through tactile play${beat?.verb ? ` (${beat.verb})` : ''} where player movement and timing embody ${lead}’s emotional state.`,
      environmentalStorytelling: `Dress ${place} with physical clues and lighting gradients so players discover the backstory by exploring rather than stopping for text walls.`,
      setPieceHook: `Stage a 5-beat interactive set piece with fail-forward branching around ${item} so failing a clash leaves a visible story scar instead of a flat game-over.`,
      choiceAndConsequence: `Offer one irreversible decision under pressure whose fallout alters later level alliances and world timeline state.`,
    },
    fabula: {
      sceneSlugline: `INT./EXT. ${place.toUpperCase()} - NIGHT`,
      visualGrammar: `Open on a 24mm spatial wide establishing ${place}, tighten through 50mm kinetic blocking, and land the emotional reversal on an 85mm close-up.`,
      performanceArc: `${lead} moves from guarded resolve to exposed conviction; carry ${item} and any combat marks unbroken through Fabula’s continuity ledger.`,
      openingShotPrompt: `Wide establishing cinema frame of ${place}, ${lead} framed on screen-left holding ${item}, practical dramatic rim lighting, atmospheric depth, clear silhouette composition.`,
    },
    comic: {
      pageArchetype: 'Widescreen letterbox setup tiers shattering into a diagonal 3-beat kinetic cascade and an open-bleed splash reveal.',
      gutterPacing: 'Tight dark gutters during escalation that open into generous breathing space on the quiet aftermath panel.',
      splashMoment: `Full-bleed vertical turn at "${beatTitle}" as ${lead} pivots around ${item} with directional SFX riding the motion arc.`,
      captionVoice: 'Clipped, subtext-heavy captions docked strictly in perimeter negative space — never covering faces or central action.',
    },
    world: {
      canonSummary: `${ctx.title} — ${ctx.logline || `the turning chapter of ${lead} at ${place}`}.`,
      timelineEvent: `${beatTitle}: ${lead}’s pivotal turn at ${place}, permanently reshaping the status of ${item}.`,
      loreHooks: [
        `${place}: architectural history and the scar left after ${beatTitle}`,
        `${item}: provenance and why multiple factions fear its activation`,
        `${lead}: character dossier linking game milestones, Fabula scenes, and comic issues`,
      ],
    },
  };

  const notes: CrossMediumBridgeNote[] = [
    { id: `cm_game_${now.toString(36)}`, medium: 'game', title: `Game · ${beatTitle}`, adaptation: `${adaptations.game.playableLoop} ${adaptations.game.setPieceHook}`, linkedLevelId: beat?.id, createdAt: now },
    { id: `cm_fab_${now.toString(36)}`, medium: 'fabula', title: `Fabula Edit · ${adaptations.fabula.sceneSlugline}`, adaptation: `${adaptations.fabula.visualGrammar} ${adaptations.fabula.performanceArc}`, linkedLevelId: beat?.id, createdAt: now },
    { id: `cm_com_${now.toString(36)}`, medium: 'comic', title: `Comic · ${beatTitle}`, adaptation: `${adaptations.comic.pageArchetype} ${adaptations.comic.splashMoment}`, linkedLevelId: beat?.id, createdAt: now },
    { id: `cm_wld_${now.toString(36)}`, medium: 'world', title: `World Canon · ${place}`, adaptation: adaptations.world.timelineEvent, linkedLevelId: beat?.id, createdAt: now },
  ];

  return {
    coreThesis: `${ctx.title} carries one unbroken character truth across every medium: ${lead}’s struggle at ${place} transforms ${item} from a tactical object into an emotional choice.`,
    sharedContinuityAnchors: [
      `${lead}’s visual identity, posture, and wounds carry across Game, Fabula, and Comic.`,
      `${item} tracks the exact same physical state across every medium.`,
      `${place}’s landmarks and scars remain canonically linked through Plajah Worlds.`,
    ],
    adaptations,
    notes,
    source: 'deterministic',
  };
}

export function normalizeCrossMediumAdaptation(
  raw: any,
  ctx: StoryCraftContext,
  focusBeat?: string,
  now = Date.now(),
): CrossMediumAdaptationResult {
  const fb = deterministicCrossMediumAdaptation(ctx, focusBeat, now);
  if (!raw || typeof raw !== 'object') return fb;
  const a = raw.adaptations || {};
  const adaptations: CrossMediumAdaptationResult['adaptations'] = {
    game: {
      playableLoop: str(a.game?.playableLoop, fb.adaptations.game.playableLoop),
      environmentalStorytelling: str(a.game?.environmentalStorytelling, fb.adaptations.game.environmentalStorytelling),
      setPieceHook: str(a.game?.setPieceHook, fb.adaptations.game.setPieceHook),
      choiceAndConsequence: str(a.game?.choiceAndConsequence, fb.adaptations.game.choiceAndConsequence),
    },
    fabula: {
      sceneSlugline: str(a.fabula?.sceneSlugline, fb.adaptations.fabula.sceneSlugline),
      visualGrammar: str(a.fabula?.visualGrammar, fb.adaptations.fabula.visualGrammar),
      performanceArc: str(a.fabula?.performanceArc, fb.adaptations.fabula.performanceArc),
      openingShotPrompt: str(a.fabula?.openingShotPrompt, fb.adaptations.fabula.openingShotPrompt),
    },
    comic: {
      pageArchetype: str(a.comic?.pageArchetype, fb.adaptations.comic.pageArchetype),
      gutterPacing: str(a.comic?.gutterPacing, fb.adaptations.comic.gutterPacing),
      splashMoment: str(a.comic?.splashMoment, fb.adaptations.comic.splashMoment),
      captionVoice: str(a.comic?.captionVoice, fb.adaptations.comic.captionVoice),
    },
    world: {
      canonSummary: str(a.world?.canonSummary, fb.adaptations.world.canonSummary),
      timelineEvent: str(a.world?.timelineEvent, fb.adaptations.world.timelineEvent),
      loreHooks: arr(a.world?.loreHooks).map((x) => str(x)).filter(Boolean).length
        ? arr(a.world.loreHooks).map((x) => str(x)).filter(Boolean)
        : fb.adaptations.world.loreHooks,
    },
  };
  const notes: CrossMediumBridgeNote[] = [
    { id: `cm_game_${now.toString(36)}`, medium: 'game', title: `Game · ${ctx.title}`, adaptation: `${adaptations.game.playableLoop} ${adaptations.game.setPieceHook}`, linkedLevelId: focusBeat, createdAt: now },
    { id: `cm_fab_${now.toString(36)}`, medium: 'fabula', title: `Fabula · ${adaptations.fabula.sceneSlugline}`, adaptation: `${adaptations.fabula.visualGrammar} ${adaptations.fabula.performanceArc}`, linkedLevelId: focusBeat, createdAt: now },
    { id: `cm_com_${now.toString(36)}`, medium: 'comic', title: `Comic · ${ctx.title}`, adaptation: `${adaptations.comic.pageArchetype} ${adaptations.comic.splashMoment}`, linkedLevelId: focusBeat, createdAt: now },
    { id: `cm_wld_${now.toString(36)}`, medium: 'world', title: `World Canon · ${ctx.title}`, adaptation: adaptations.world.timelineEvent, linkedLevelId: focusBeat, createdAt: now },
  ];
  return {
    coreThesis: str(raw.coreThesis, fb.coreThesis),
    sharedContinuityAnchors: arr(raw.sharedContinuityAnchors).map((x) => str(x)).filter(Boolean).length
      ? arr(raw.sharedContinuityAnchors).map((x) => str(x)).filter(Boolean)
      : fb.sharedContinuityAnchors,
    adaptations,
    notes,
    source: 'ai',
  };
}
