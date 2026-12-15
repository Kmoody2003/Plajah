// services/actionCouncil/choreographyEngine.ts
//
// Core engine for the Stunt Coordinator & Action Designer Council:
//   1. Story Intelligence Handshake (actionStoryFleshOutTask / buildDeterministicFleshOut)
//      — once the scene scope is known, Story Intelligence deepens the dramatic question,
//        character fighting tells, mid-fight emotional turns, environmental payoffs, and
//        continuity carry-in/out BEFORE choreography locks.
//   2. 5-Seat Council Choreography (actionCouncilDeliberateTask / buildDeterministicActionSequence)
//      — produces beat-by-beat choreography with character layers, camera & staging,
//        Fabula generation prompts, storyboards, and interactive set-piece specs.
//   3. Compilers:
//      • compileActionStoryboards       -> Fabula ShotSpec[] for boards, stills & video
//      • compileFabulaActionPrompts     -> Model-dialect prompts via promptCompiler.ts
//      • compileFabulaShotsFromBlueprint -> SLATE shots + StagingOverrides + action script
//      • compileInteractiveSetPiece     -> State machine + Game Studio Zones/Markers/Rules + Playkit TS
//      • buildSetPieceOps               -> One undoable Game Studio batch Op

import type { Connector, GenRef, ShotSpec } from '../fabula/genAgent';
import { ACTION_BOARD_STYLE, applyDirection, type DirectedPrompt, type ShotDirection } from '../fabula/story/promptCompiler';
import type { StagingOverrides } from '../fabula/story/staging';
import type { Op } from '../gamestudio/ops';
import type { Marker, Rule, Vec3, Zone } from '../gamestudio/schema';
import { ACTION_COUNCIL_LIST, ACTION_COUNCIL_SEATS } from './councilSeats';
import {
  ACTION_BEAT_PHASES,
  ACTION_COUNCIL_SEAT_IDS,
  type ActionBeat,
  type ActionBeatPhase,
  type ActionCouncilDeliberation,
  type ActionCouncilSeatId,
  type ActionParticipantScope,
  type ActionSceneScope,
  type ActionSeatContribution,
  type ActionSequenceBlueprint,
  type ActionStageMark,
  type ActionStoryboardPanel,
  type ActionStyle,
  type CharacterActionArc,
  type EnvironmentalStoryPayoff,
  type InteractiveBeatMode,
  type InteractiveBeatSpec,
  type InteractiveSetPieceProgram,
  type SetPieceStateNode,
  type StoryIntelActionFleshOut,
} from './types';

export interface ActionCouncilTask {
  system: string;
  user: string;
}

const JSON_ONLY =
  'Respond with valid JSON only — no markdown fences, no preamble. Escape quotes inside strings and avoid raw newlines inside string values.';

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const slug = (s: string, fallback = 'seq') =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36) || fallback;

function primaryPair(scope: ActionSceneScope): [ActionParticipantScope, ActionParticipantScope] {
  const list = scope.participants.length
    ? scope.participants
    : [
        { name: 'Protagonist', role: 'protagonist' as const, want: 'protect what matters', fear: 'losing control' },
        { name: 'Opponent', role: 'antagonist' as const, want: 'force surrender', fear: 'being exposed' },
      ];
  const hero = list.find((p) => p.role === 'protagonist' || p.role === 'ally') || list[0];
  const foe =
    list.find((p) => p !== hero && (p.role === 'antagonist' || p.role === 'boss' || p.role === 'rival')) ||
    list.find((p) => p !== hero) ||
    { name: 'The Threat', role: 'antagonist' as const, want: 'break the hero’s resolve', fear: 'losing dominance' };
  return [hero, foe];
}

function digestScope(scope: ActionSceneScope): string {
  const ctx = scope.storyContext;
  const lines = [
    `MEDIUM: ${scope.medium.toUpperCase()} (${scope.interactive ? 'INTERACTIVE SET PIECE' : 'CINEMATIC SEQUENCE'})`,
    `TITLE: ${scope.title}`,
    `LOCATION: ${scope.location}${scope.timeOfDay ? ` — ${scope.timeOfDay}` : ''}`,
    `ACTION STYLE: ${scope.actionStyle}`,
    `PREMISE: ${scope.premise}`,
    `EMOTIONAL STAKE: ${scope.emotionalStake}`,
    scope.targetDurationSec ? `TARGET DURATION: ~${scope.targetDurationSec}s` : '',
    `PARTICIPANTS:\n${scope.participants
      .map(
        (p) =>
          `- ${p.name} (${p.role})${p.fightingStyle ? ` | style: ${p.fightingStyle}` : ''}${p.want ? ` | wants: ${p.want}` : ''}${p.need ? ` | needs: ${p.need}` : ''}${p.fear ? ` | fears: ${p.fear}` : ''}${p.arcInScene ? ` | arc: ${p.arcInScene}` : ''}${p.injuryOrLimit ? ` | limit: ${p.injuryOrLimit}` : ''}`,
      )
      .join('\n') || '- (unspecified — infer from premise)'}`,
    scope.environmentHazards.length ? `ENVIRONMENT HAZARDS: ${scope.environmentHazards.join(', ')}` : '',
    scope.keyProps.length ? `KEY PROPS: ${scope.keyProps.join(', ')}` : '',
    ctx?.projectTitle ? `PROJECT: ${ctx.projectTitle}` : '',
    ctx?.logline ? `STORY LOGLINE: ${ctx.logline}` : '',
    ctx?.themes?.length ? `THEMES: ${ctx.themes.join(', ')}` : '',
    ctx?.precedingBeat ? `PRECEDING BEAT: ${ctx.precedingBeat}` : '',
    ctx?.followingBeat ? `FOLLOWING BEAT: ${ctx.followingBeat}` : '',
    ctx?.continuityNotes?.length ? `CONTINUITY IN: ${ctx.continuityNotes.join('; ')}` : '',
    ctx?.activeThreads?.length ? `ACTIVE STORY THREADS: ${ctx.activeThreads.join('; ')}` : '',
    ctx?.environmentLock ? `ENVIRONMENT LOCK: ${ctx.environmentLock}` : '',
    ctx?.lightingPlan ? `LIGHTING PLAN: ${ctx.lightingPlan}` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

// ── 1. Story Intelligence Handshake ──────────────────────────────────────────

/**
 * Step 1: Once the scene scope is known, Story Intelligence fleshes out the narrative,
 * character, thematic, and cross-medium layers BEFORE the Stunt & Action Council locks choreography.
 */
export function actionStoryFleshOutTask(scope: ActionSceneScope): ActionCouncilTask {
  return {
    system: [
      'You are Plajah Story Intelligence collaborating with the Stunt Coordinator & Action Designer Council.',
      'Your job is NOT to summarize a fight — your job is to deepen what this action sequence MEANS for the characters, relationships, themes, and wider story across mediums.',
      'Action is an argument conducted with bodies under pressure. Uncover each participant’s hidden fighting tell, their mid-fight emotional turn, how a room prop or hazard becomes a story payoff, and what continuity cost carries out of the sequence.',
      JSON_ONLY,
      'Schema:',
      '{"dramaticQuestion":"string","thematicLayer":"string","subtextUnderMovement":"string","characterArcs":[{"name":"string","entersAs":"string","midFightTurn":"string","exitsAs":"string","fightingTell":"string","hiddenCost":"string"}],"environmentalPayoffs":[{"feature":"string","storyMeaning":"string","payoffBeat":"setup|escalation|reversal|climax|aftermath"}],"continuityCarryIn":["string"],"continuityCarryOut":["string"],"crossMediumEchoes":{"fabula":"string","game":"string","comic":"string","worldLore":"string"}}',
    ].join('\n\n'),
    user: digestScope(scope),
  };
}

export function buildDeterministicFleshOut(scope: ActionSceneScope): StoryIntelActionFleshOut {
  const [hero, foe] = primaryPair(scope);
  const prop = scope.keyProps[0] || 'a personal keepsake in the room';
  const hazard = scope.environmentHazards[0] || `the unstable geometry of ${scope.location}`;
  const theme = scope.storyContext?.themes?.[0] || 'what survival costs the soul';

  const characterArcs: CharacterActionArc[] = (scope.participants.length ? scope.participants : [hero, foe]).map((p) => {
    const isHero = p.role === 'protagonist' || p.role === 'ally';
    const arcParts = (p.arcInScene || '').split(/→|->|\bto\b/i).map((s) => s.trim()).filter(Boolean);
    const entersAs = arcParts[0] || (isHero ? `guarded, trying to ${p.want || 'keep control'}` : `commanding, pressing to ${p.want || 'dominate the space'}`);
    const exitsAs = arcParts[1] || (isHero ? 'bloodied but morally clearer' : 'shaken by an unexpected resistance');
    const fightingTell =
      p.fightingStyle
        ? `${p.fightingStyle} — ${p.injuryOrLimit ? `compensating for ${p.injuryOrLimit}` : `revealing ${p.fear ? `a fear of ${p.fear}` : 'calculated restraint under pressure'}`}`
        : isHero
          ? `protective, economical parries that turn desperate when ${p.fear || 'someone vulnerable is threatened'}`
          : `forward-leaning pressure that over-commits whenever ${p.fear || 'their authority is mocked'}`;
    const midFightTurn = isHero
      ? `Realizes brute force alone will lose ${scope.emotionalStake || 'what matters'} and pivots to using ${prop} and the room itself.`
      : `Stops treating ${hero.name} as an obstacle and reveals the personal grudge underneath the assault.`;
    const hiddenCost = p.injuryOrLimit
      ? `Aggravates ${p.injuryOrLimit}, leaving a visible mark for the next beat.`
      : isHero
        ? `Crosses a line or sacrifices ${prop} to survive the turn.`
        : `Loses composure and leaves behind decisive evidence of their true motive.`;
    return { name: p.name, entersAs, midFightTurn, exitsAs, fightingTell, hiddenCost };
  });

  const environmentalPayoffs: EnvironmentalStoryPayoff[] = [
    {
      feature: hazard,
      storyMeaning: `Mirrors the mounting pressure of "${theme}" — the environment punishes hesitation.`,
      payoffBeat: 'escalation',
    },
    {
      feature: prop,
      storyMeaning: `Carries the emotional bond at the heart of ${scope.title}; losing or repurposing it forces the reversal.`,
      payoffBeat: 'reversal',
    },
  ];
  if (scope.environmentHazards[1]) {
    environmentalPayoffs.push({
      feature: scope.environmentHazards[1],
      storyMeaning: 'Reshapes the arena into a point of no return during the climax.',
      payoffBeat: 'climax',
    });
  }

  return {
    dramaticQuestion: `Can ${hero.name} hold onto ${scope.emotionalStake || 'their humanity'} when ${foe.name} forces them to fight on ${foe.name}’s terms inside ${scope.location}?`,
    thematicLayer: `Every exchange tests "${theme}" — turning physical survival into a moral choice rather than a simple strength contest.`,
    subtextUnderMovement: `${hero.name} fights to protect and endure while ${foe.name} fights to prove control; the moment their footwork reverses, the relationship permanently changes.`,
    characterArcs,
    environmentalPayoffs,
    continuityCarryIn: scope.storyContext?.continuityNotes?.length
      ? [...scope.storyContext.continuityNotes]
      : [`${hero.name} enters ${scope.location} carrying ${prop}.`],
    continuityCarryOut: [
      `${hero.name} leaves ${scope.location} marked by dust, bruising, and the altered state of ${prop}.`,
      `${hazard} remains visibly scarred or breached in subsequent scenes/levels.`,
    ],
    crossMediumEchoes: {
      fabula: `Play the emotional turn on an 85mm close-up inside the dust before the final kinetic impact lands.`,
      game: `Give the player live agency during the reversal — letting a parry, dodge, or environmental trigger decide how ${prop} survives.`,
      comic: `Shatter the regular panel grid at the reversal into a diagonal 3-beat impact cascade leading into an open-bleed splash.`,
      worldLore: `Record the scar left on ${scope.location} and the shifting rivalry between ${hero.name} and ${foe.name} on the World timeline.`,
    },
    source: 'deterministic',
  };
}

export function normalizeActionStoryFleshOut(raw: any, scope: ActionSceneScope): StoryIntelActionFleshOut {
  const fb = buildDeterministicFleshOut(scope);
  if (!raw || typeof raw !== 'object') return fb;
  const arcs: CharacterActionArc[] = arr(raw.characterArcs)
    .filter((a) => str(a?.name))
    .map((a, i) => ({
      name: str(a.name),
      entersAs: str(a.entersAs, fb.characterArcs[i]?.entersAs || 'guarded'),
      midFightTurn: str(a.midFightTurn, fb.characterArcs[i]?.midFightTurn || 'forced to adapt under pressure'),
      exitsAs: str(a.exitsAs, fb.characterArcs[i]?.exitsAs || 'changed by the cost'),
      fightingTell: str(a.fightingTell, fb.characterArcs[i]?.fightingTell || 'grounded weight and reactive footwork'),
      hiddenCost: str(a.hiddenCost, fb.characterArcs[i]?.hiddenCost || 'physical fatigue and visible wear'),
    }));
  const payoffs: EnvironmentalStoryPayoff[] = arr(raw.environmentalPayoffs)
    .filter((e) => str(e?.feature))
    .map((e) => ({
      feature: str(e.feature),
      storyMeaning: str(e.storyMeaning, 'Raises the emotional stakes inside the space.'),
      payoffBeat: (ACTION_BEAT_PHASES.includes(e.payoffBeat) ? e.payoffBeat : 'reversal') as ActionBeatPhase,
    }));
  return {
    dramaticQuestion: str(raw.dramaticQuestion, fb.dramaticQuestion),
    thematicLayer: str(raw.thematicLayer, fb.thematicLayer),
    subtextUnderMovement: str(raw.subtextUnderMovement, fb.subtextUnderMovement),
    characterArcs: arcs.length ? arcs : fb.characterArcs,
    environmentalPayoffs: payoffs.length ? payoffs : fb.environmentalPayoffs,
    continuityCarryIn: arr(raw.continuityCarryIn).map((x) => str(x)).filter(Boolean).length
      ? arr(raw.continuityCarryIn).map((x) => str(x)).filter(Boolean)
      : fb.continuityCarryIn,
    continuityCarryOut: arr(raw.continuityCarryOut).map((x) => str(x)).filter(Boolean).length
      ? arr(raw.continuityCarryOut).map((x) => str(x)).filter(Boolean)
      : fb.continuityCarryOut,
    crossMediumEchoes: {
      fabula: str(raw.crossMediumEchoes?.fabula, fb.crossMediumEchoes.fabula),
      game: str(raw.crossMediumEchoes?.game, fb.crossMediumEchoes.game),
      comic: str(raw.crossMediumEchoes?.comic, fb.crossMediumEchoes.comic),
      worldLore: str(raw.crossMediumEchoes?.worldLore, fb.crossMediumEchoes.worldLore),
    },
    source: 'ai',
  };
}

// ── 2. Stunt Coordinator & Action Designer Council Deliberation ──────────────

export function actionCouncilDeliberateTask(
  scope: ActionSceneScope,
  fleshOut: StoryIntelActionFleshOut,
): ActionCouncilTask {
  const seatsBlock = ACTION_COUNCIL_LIST.map(
    (s) => `- ${s.id} (${s.name}): ${s.conviction} Protects: ${s.protects}.`,
  ).join('\n');
  return {
    system: [
      'You are convening Plajah’s Stunt Coordinator & Action Designer Council for Games and Fabula Visual Storytelling.',
      'The five specialist lenses at the table are:',
      seatsBlock,
      'Do NOT average their opinions. Let them propose concrete craft choices, surface the sharpest disagreement, and synthesize a Lead, Counterpoint, and Editor.',
      'Design 5 choreographed beats in sequence: setup -> escalation -> reversal -> climax -> aftermath.',
      'CRITICAL RULES:',
      '1. Every beat must explicitly serve the character and story (characterLayer), grounded in the Story Intelligence flesh-out below.',
      '2. Every beat must give concrete physical stunt mechanics (footwork, weight transfer, guard breaks, recoil, timing) — NEVER vague "they fight intensely".',
      '3. Every beat must include Fabula-ready prompts (stillPrompt, videoPrompt, storyboardPrompt, motionArrows) and clean 180-degree axis camera/staging coordinates (0..1 stage space).',
      scope.interactive
        ? '4. This is an INTERACTIVE SET PIECE: every beat MUST include interactiveBeat with player agency, fail-forward outcome (missing a beat alters choreography/story instead of stopping dead), cameraCue, and trigger zone geometry.'
        : '4. Focus on cinematic clarity, emotional framing, and multi-model Fabula generation precision.',
      JSON_ONLY,
      'Schema:',
      '{"deliberation":{"lead":"STUNT_COORDINATOR|ACTION_DESIGNER|ACTION_CINEMATOGRAPHER|NARRATIVE_DRAMATURG|SETPIECE_ARCHITECT","counterpoint":"seatId","editor":"seatId","synthesis":"string","keyTension":"string","contributions":[{"seatId":"seatId","proposal":"string","signatureChoice":"string","objectionTo":{"seatId":"seatId","why":"string"}}]},"beats":[{"slug":"A1","phase":"setup|escalation|reversal|climax|aftermath","title":"string","durationSec":4,"intensity":3,"choreography":"string","characterLayer":"string","participants":["name"],"camera":{"framing":"WIDE|MED|OTS|CU|ECU|TRACKING|LOW ANGLE","lens":"24mm|35mm|50mm|85mm","movement":"string","rig":"string","axisNote":"string"},"staging":{"marks":[{"name":"string","x":0.35,"y":0.5,"posture":"string"}],"cameraPos":{"x":0.5,"y":0.9},"aim":{"x":0.5,"y":0.45}},"vfxAndLighting":"string","soundAndFoley":"string","continuityDelta":["string"],"safetyOrPhysicsNote":"string","fabulaPrompts":{"stillPrompt":"string","videoPrompt":"string","storyboardPrompt":"string","motionArrows":"string"},"interactiveBeat":{"mode":"free_combat|qte_window|parry_clash|traversal_hazard|choice_under_fire|boss_phase_shift|camera_rail","triggerEvent":"string","playerGoal":"string","successOutcome":"string","failForwardOutcome":"string","cameraCue":"string","slowMoScale":0.4,"hitStopMs":90,"hazardName":"string","windowSec":2.5}}]}',
    ].join('\n\n'),
    user: [
      digestScope(scope),
      '',
      'STORY INTELLIGENCE FLESH-OUT (build the choreography directly from these character & story layers):',
      JSON.stringify(fleshOut),
    ].join('\n'),
  };
}

const STYLE_CHOREO: Record<
  ActionStyle,
  {
    rig: string;
    setupMove: string;
    escalationMove: string;
    reversalMove: string;
    climaxMove: string;
    aftermathMove: string;
    sound: string;
    vfx: string;
  }
> = {
  martial_duel: {
    rig: 'Steadicam 360 arc on the master side',
    setupMove: 'measured circling, probing lead-hand feints, testing reach and footing across the floor',
    escalationMove: 'rapid three-beat strike exchange — deflected forearm, tight elbow counter, boot skidding for traction',
    reversalMove: 'guard broken on a feint; defender absorbs a shoulder blow to trap the attacker’s wrist and pivot inside their center of gravity',
    climaxMove: 'decisive close-quarters redirect sending the opponent into the room’s focal structure, weapon clattering free',
    aftermathMove: 'both fighters chest-heaving at half-stance, bruised knuckles trembling as silence drops back into the room',
    sound: 'crisp cloth snaps, shoe scuff on stone, sharp exhales, bone-dry forearm blocks',
    vfx: 'sweat mist backlit by key rim light, dust rising from boot pivots',
  },
  brawl: {
    rig: 'handheld low-axis rig tight to shoulder height',
    setupMove: 'shoulders squaring up, cramped space closing in as bystanders scatter and furniture becomes cover',
    escalationMove: 'wild haymaker ducked into a body slam across a table, splinters erupting as momentum spills sideways',
    reversalMove: 'pinned against the wall, grabbing an improvised prop from the environment to break the chokehold',
    climaxMove: 'exhausted heavy collision shattering the central barrier, both combatants hitting the deck hard',
    aftermathMove: 'slow rise on shaking knees amid broken timber, eye contact locking through split-lip breathing',
    sound: 'heavy wood crack, ragged breath, knuckles on jaw, scraping chairs',
    vfx: 'flying splinters, dust plume in practical overhead lamp beam',
  },
  chase: {
    rig: 'low tracking gimbal + whip-pan lead vehicle mount',
    setupMove: 'explosive launch off the mark, cutting hard through a narrow choke point to seize the inner line',
    escalationMove: 'weaving through collapsing obstacles at full sprint, vaulting a low barrier while pursuit closes from frame-left',
    reversalMove: 'deliberate hard brake and sharp angle cut using the environmental hazard to blindside the pursuer',
    climaxMove: 'all-or-nothing leap across the widening gap as the path gives way directly underneath',
    aftermathMove: 'skidding to a ragged halt on the far side, looking back through rising smoke across the broken divide',
    sound: 'pounding footfalls, metallic screech, rushing wind shear, debris tumbling behind',
    vfx: 'directional motion streaks, sparks and grit kicked up in backlight',
  },
  stealth_ambush: {
    rig: 'slow creeping dolly locking onto shadow silhouettes',
    setupMove: 'silent weight-shift along the perimeter shadow line, timing footsteps to ambient room noise',
    escalationMove: 'tripwire tension — a patrol sweep crosses the light shaft, forcing a split-second vertical climb or drop behind cover',
    reversalMove: 'cover blown; instant switch from stealth to tight close-quarters takedown before the alarm can sound',
    climaxMove: 'synchronized double-beat neutralization under flickering light, catching the falling prop before it hits the floor',
    aftermathMove: 'stillness restored in the half-dark, pulse pounding as the target objective stands unguarded ahead',
    sound: 'whispered breath, distant boots, muffled grapple, single metallic catch',
    vfx: 'hard venetian light shafts, drifting dust motes, deep chiaroscuro shadow pockets',
  },
  boss_encounter: {
    rig: 'heroic low-angle crane sweeping into reactive over-the-shoulder lock-on',
    setupMove: 'colossal silhouette enters, telegraphing its signature sweep that scars the arena floor and defines safe spacing',
    escalationMove: 'escalating attack cadence — rolling under the wide cleave, countering exposed flank while dodging arena shockwaves',
    reversalMove: 'phase-two transformation reshapes the room; boss seizes the emotional prop/vantage, forcing the hero to change tactic mid-fight',
    climaxMove: 'timed parry-clash at peak intensity, driving through the broken guard for the narrative turning-point blow',
    aftermathMove: 'boss drops to one knee as hex/energy fractures away, delivering the revelation that recontextualizes the whole campaign',
    sound: 'sub-bass ground slam, resonant weapon ring, choral swell breaking into stark breath',
    vfx: 'shockwave dust ring, glowing fracture lines, volumetric rim glow carving both silhouettes',
  },
  disaster_escape: {
    rig: 'tilted Dutch-angle tracking rig reacting to structural tremor',
    setupMove: 'first structural fracture tears across the room; floor tilts as characters lunge to grab each other and the vital prop',
    escalationMove: 'sprinting down a buckling corridor while debris shears overhead, sliding under a jamming bulkhead',
    reversalMove: 'the direct exit collapses; split-second choice between saving the trapped companion/prop or taking the last clear ledge',
    climaxMove: 'gravity-defying sprint and vault as the superstructure shears away behind the camera',
    aftermathMove: 'coughing in open air beside the wreckage, clutching what survived while taking in the altered horizon',
    sound: 'groaning steel beams, shattering glass cascade, roaring wind, desperate shouts',
    vfx: 'falling embers, volumetric smoke wall, flickering emergency strobes',
  },
  aerial_vehicle: {
    rig: 'wing-tip chase camera + cockpit tight reaction',
    setupMove: 'throttle slam and bank hard into the canyon corridor, locking onto the rival’s wake turbulence',
    escalationMove: 'side-by-side paint-trading drift through a narrow hazard choke, sparks shearing off the chassis',
    reversalMove: 'rival forces a blind turn; hero kills throttle to drop into the slipstream and thread an impossible interior line',
    climaxMove: 'full-boost overtake through the crumbling arch with inches of clearance on both flanks',
    aftermathMove: 'coasting out into clean horizon light, engine ticking hot as the rival concedes the line',
    sound: 'screaming RPM shift, tire howl / thruster wash, metal scrape, wind roar',
    vfx: 'heat shimmer, spark ribbons, radial speed blur, golden sun flare across canopy',
  },
  gun_fu: {
    rig: 'fluid whip-pan Steadicam holding geometry across cover planes',
    setupMove: 'clear room-entry pieing the corner, establishing cover angles and sightlines cleanly before the first shot',
    escalationMove: 'controlled two-shot bursts transitioning seamlessly into close-range weapon retention and disarm pivot',
    reversalMove: 'slide locks empty mid-exchange; forced into tight hand-to-hand clinch to strip cover and reload under fire',
    climaxMove: 'decisive angled shot through fractured cover that neutralizes the threat without harming the innocent stake',
    aftermathMove: 'muzzle smoke curling into a silent beam of light, breathing slowing as brass casings finish bouncing',
    sound: 'tight suppressed cracks, slide-lock click, brass ping on concrete, heavy cover impact',
    vfx: 'sharp directional muzzle flash illuminating faces, plaster dust cloud, drifting cordite haze',
  },
  environmental_action: {
    rig: 'wide architectural tracking dolly linking foreground player to mechanism',
    setupMove: 'reading the room’s live hazard rhythm — observing the moving mechanism and sightline to the goal',
    escalationMove: 'chaining movement across shifting platforms while enemy pressure disrupts the timing window',
    reversalMove: 'triggering the central environmental mechanism against the pursuer, inverting who owns the high ground',
    climaxMove: 'riding the cascading environmental chain reaction straight to the objective before the room seals',
    aftermathMove: 'mechanism locks into its new permanent state, opening a story path that could not exist before',
    sound: 'heavy stone gears, resonant bell/chime cues, rushing water/wind, triumphant latch',
    vfx: 'kinetic dust trails, volumetric light shafts shifting as architecture moves',
  },
};

const PHASE_META: Record<
  ActionBeatPhase,
  {
    slug: string;
    label: string;
    intensity: number;
    framing: string;
    lens: string;
    interactiveMode: InteractiveBeatMode;
    slowMo?: number;
    hitStopMs?: number;
    zonePos: Vec3;
  }
> = {
  setup: {
    slug: 'A1',
    label: 'Establish Geography & Tension',
    intensity: 2,
    framing: 'WIDE — MASTER',
    lens: '24mm',
    interactiveMode: 'free_combat',
    zonePos: [0, 1.5, -10],
  },
  escalation: {
    slug: 'A2',
    label: 'Escalation & Environmental Pressure',
    intensity: 3,
    framing: 'TRACKING MED',
    lens: '35mm',
    interactiveMode: 'traversal_hazard',
    zonePos: [6, 1.5, -2],
  },
  reversal: {
    slug: 'A3',
    label: 'The Mid-Fight Character Turn',
    intensity: 4,
    framing: 'OTS — TIGHT CLASH',
    lens: '50mm',
    interactiveMode: 'choice_under_fire',
    slowMo: 0.45,
    hitStopMs: 85,
    zonePos: [0, 1.5, 2],
  },
  climax: {
    slug: 'A4',
    label: 'Peak Collision & Payoff',
    intensity: 5,
    framing: 'LOW ANGLE IMPACT',
    lens: '35mm',
    interactiveMode: 'parry_clash',
    slowMo: 0.35,
    hitStopMs: 120,
    zonePos: [-4, 1.5, 8],
  },
  aftermath: {
    slug: 'A5',
    label: 'The Cost & New Truth',
    intensity: 2,
    framing: 'CU — REACTION',
    lens: '85mm',
    interactiveMode: 'camera_rail',
    zonePos: [0, 1.5, 12],
  },
};

function makeStageMarks(
  phase: ActionBeatPhase,
  heroName: string,
  foeName: string,
  extras: string[],
): { marks: ActionStageMark[]; cameraPos: { x: number; y: number }; aim: { x: number; y: number } } {
  const layout: Record<
    ActionBeatPhase,
    { h: [number, number]; hFrom?: [number, number]; f: [number, number]; fFrom?: [number, number]; cam: [number, number]; aim: [number, number]; hPosture: string; fPosture: string }
  > = {
    setup: { h: [0.3, 0.56], f: [0.7, 0.44], cam: [0.5, 0.92], aim: [0.5, 0.5], hPosture: 'low guarded stance', fPosture: 'advancing across threshold' },
    escalation: { h: [0.42, 0.52], hFrom: [0.3, 0.56], f: [0.58, 0.48], fFrom: [0.7, 0.44], cam: [0.36, 0.84], aim: [0.5, 0.5], hPosture: 'pivoting off cover', fPosture: 'pressing strike vector' },
    reversal: { h: [0.54, 0.48], hFrom: [0.42, 0.52], f: [0.44, 0.42], fFrom: [0.58, 0.48], cam: [0.64, 0.78], aim: [0.49, 0.45], hPosture: 'absorbing blow to seize leverage', fPosture: 'over-extended, stunned' },
    climax: { h: [0.6, 0.44], hFrom: [0.54, 0.48], f: [0.32, 0.36], fFrom: [0.44, 0.42], cam: [0.52, 0.74], aim: [0.46, 0.4], hPosture: 'full-weight follow-through', fPosture: 'driven back into hazard' },
    aftermath: { h: [0.55, 0.48], f: [0.3, 0.36], cam: [0.58, 0.68], aim: [0.55, 0.48], hPosture: 'chest heaving, lowered guard', fPosture: 'kneeling in wreckage' },
  };
  const cfg = layout[phase];
  const marks: ActionStageMark[] = [
    { name: heroName, x: cfg.h[0], y: cfg.h[1], ...(cfg.hFrom ? { from: { x: cfg.hFrom[0], y: cfg.hFrom[1] } } : {}), posture: cfg.hPosture },
    { name: foeName, x: cfg.f[0], y: cfg.f[1], ...(cfg.fFrom ? { from: { x: cfg.fFrom[0], y: cfg.fFrom[1] } } : {}), posture: cfg.fPosture },
    ...extras.slice(0, 2).map((name, i) => ({
      name,
      x: i === 0 ? 0.2 : 0.82,
      y: 0.28,
      posture: 'reacting from perimeter',
    })),
  ];
  return {
    marks,
    cameraPos: { x: cfg.cam[0], y: cfg.cam[1] },
    aim: { x: cfg.aim[0], y: cfg.aim[1] },
  };
}

export function buildDeterministicActionSequence(
  scope: ActionSceneScope,
  providedFleshOut?: StoryIntelActionFleshOut,
  now = Date.now(),
): ActionSequenceBlueprint {
  const fleshOut = providedFleshOut ?? buildDeterministicFleshOut(scope);
  const [hero, foe] = primaryPair(scope);
  const extras = scope.participants.filter((p) => p.name !== hero.name && p.name !== foe.name).map((p) => p.name);
  const style = STYLE_CHOREO[scope.actionStyle] ?? STYLE_CHOREO.martial_duel;
  const prop = scope.keyProps[0] || 'the key story object';
  const hazard = scope.environmentHazards[0] || `the shifting structure of ${scope.location}`;
  const totalDur = clamp(Number(scope.targetDurationSec) || 28, 12, 180);
  const weights = [0.18, 0.22, 0.22, 0.23, 0.15];
  const heroArc = fleshOut.characterArcs.find((c) => c.name === hero.name) || fleshOut.characterArcs[0];
  const foeArc = fleshOut.characterArcs.find((c) => c.name === foe.name) || fleshOut.characterArcs[1] || heroArc;

  const beatMoves: Record<ActionBeatPhase, { title: string; choreo: string; charLayer: string; arrows: string; delta: string[] }> = {
    setup: {
      title: `Size-Up in ${scope.location}`,
      choreo: `${hero.name} and ${foe.name} lock sightlines across ${scope.location}: ${style.setupMove}. ${prop} is visibly placed in frame so both combatants and the audience register what is at stake.`,
      charLayer: `${hero.name} enters ${heroArc?.entersAs || 'guarded'} (${heroArc?.fightingTell || 'economical guard'}); ${foe.name} claims the room’s center to test ${hero.name}’s resolve.`,
      arrows: `RED arrow: ${foe.name} advances right-to-left -> BLUE arrow: ${hero.name} holds ground and tracks -> GREEN curved camera push-in.`,
      delta: [`${prop} established in active reach`],
    },
    escalation: {
      title: `Pressure & ${hazard}`,
      choreo: `Tempo spikes: ${style.escalationMove}. ${foe.name} drives ${hero.name} straight toward ${hazard}, turning ${scope.location} into an active danger.`,
      charLayer: `The environment exposes ${hero.name}’s fear (${hero.fear || 'losing control'}), forcing them off textbook defense into raw survival.`,
      arrows: `DOUBLE RED strike arc left-to-right -> BLUE evasive pivot downward -> CAMERA lateral dolly tracking impact.`,
      delta: [`${hazard} triggered and visibly damaged`],
    },
    reversal: {
      title: `The Turn: ${scope.emotionalStake.slice(0, 36) || 'Choice Under Fire'}`,
      choreo: `${style.reversalMove}. Instead of trading another blind blow, ${hero.name} leverages ${prop} and redirects ${foe.name}’s own momentum.`,
      charLayer: `Mid-fight turn: ${heroArc?.midFightTurn || `${hero.name} chooses truth over brute force.`} ${foeArc?.midFightTurn || `${foe.name}’s mask cracks.`}`,
      arrows: `GOLD pivot spiral around center grip -> SUDDEN 180-degree pressure flip -> CAMERA tight arc onto eyes.`,
      delta: [`${hero.name} bears fresh abrasion / torn sleeve`, `${prop} changes hands or cracks`],
    },
    climax: {
      title: `Breaking Point at ${scope.location}`,
      choreo: `Full kinetic release: ${style.climaxMove} straight through ${hazard}. Every visual motif set up in Beat 1 pays off in a single unmistakable impact silhouette.`,
      charLayer: `${fleshOut.dramaticQuestion} Answered in motion — ${hero.name} wins the physical exchange only by accepting ${heroArc?.hiddenCost || 'a lasting personal cost'}.`,
      arrows: `EXPLOSIVE starburst at impact point -> LONG diagonal follow-through vector -> LOW-ANGLE whip-push.`,
      delta: [...fleshOut.continuityCarryOut.slice(0, 2)],
    },
    aftermath: {
      title: 'Silence & What Changed',
      choreo: `${style.aftermathMove}. No rushed cut away — hold two full seconds on the physical toll and the changed space.`,
      charLayer: `${hero.name} exits ${heroArc?.exitsAs || 'changed'}; ${foe.name} exits ${foeArc?.exitsAs || 'shaken'}. ${fleshOut.subtextUnderMovement}`,
      arrows: `STATIC held portrait frame -> SUBTLE slow drift-in on trembling hand and scarred room.`,
      delta: [`Relationship permanently shifted between ${hero.name} and ${foe.name}`],
    },
  };

  const lead: ActionCouncilSeatId = scope.interactive
    ? 'SETPIECE_ARCHITECT'
    : scope.actionStyle === 'disaster_escape' || scope.actionStyle === 'environmental_action'
      ? 'ACTION_DESIGNER'
      : 'STUNT_COORDINATOR';
  const counterpoint: ActionCouncilSeatId = 'NARRATIVE_DRAMATURG';
  const editor: ActionCouncilSeatId = 'ACTION_CINEMATOGRAPHER';

  const contributions: ActionSeatContribution[] = [
    {
      seatId: 'NARRATIVE_DRAMATURG',
      proposal: `Anchor the whole sequence around the dramatic question: "${fleshOut.dramaticQuestion}" Let Beat 3 slow down for half a second so ${hero.name}’s choice lands before the climax.`,
      signatureChoice: `Tie ${prop} directly into Beat 3’s reversal so the fight resolves an emotional argument, not just a health bar.`,
      objectionTo: { seatId: 'ACTION_DESIGNER', why: `Do not let ${hazard} drown out the eye contact between ${hero.name} and ${foe.name} during the reversal.` },
    },
    {
      seatId: 'STUNT_COORDINATOR',
      proposal: `Differentiate the fighters from frame one: give ${hero.name} ${hero.fightingStyle || 'economical protective parries'} and ${foe.name} ${foe.fightingStyle || 'over-committing power pressure'}. Build visible fatigue by Beat 4.`,
      signatureChoice: `Hold the wide on Beat 2 and Beat 4 so weight transfer, foot skids, and recoil sell the impact honestly.`,
      objectionTo: { seatId: 'ACTION_CINEMATOGRAPHER', why: 'Avoid rapid mid-impact cuts that hide the stunt mechanics — cut on the recoil, not the strike.' },
    },
    {
      seatId: 'ACTION_DESIGNER',
      proposal: `Transform ${scope.location} across three spatial states using ${hazard} and ${prop}: open sightlines in Beat 1, choked hazard corridor in Beat 2, shattered climax stage in Beat 4.`,
      signatureChoice: `Make ${hazard} punish the opening tactic so ${hero.name} is forced to invent a new solution in Beat 3.`,
      objectionTo: { seatId: 'NARRATIVE_DRAMATURG', why: 'Keep the physical pressure relentless during Beats 2–4 so the silence in Beat 5 feels earned.' },
    },
    {
      seatId: 'ACTION_CINEMATOGRAPHER',
      proposal: `Keep the camera locked to the master side of the 180-degree line through Beats 1–2 (${style.rig}), then shift to a compressed 85mm close-up after the reversal so the audience feels the emotional shift in focal length.`,
      signatureChoice: `Every Fabula prompt locks silhouette separation, lighting key, and motion vector so image and video models never melt faces during motion.`,
      objectionTo: { seatId: 'SETPIECE_ARCHITECT', why: 'When triggering live camera cues in play, blend along the line of action so left/right orientation never snaps.' },
    },
    {
      seatId: 'SETPIECE_ARCHITECT',
      proposal: scope.interactive
        ? `Turn all 5 beats into a live playable state machine with trigger zones, a ${hazard} timing window, a Beat 3 choice-under-fire, and a Beat 4 parry-clash with fail-forward branching.`
        : `Structure the beats cleanly enough that if this scene later crosses into a Plajah Game, Beats 2–4 drop straight onto trigger zones and fail-forward states.`,
      signatureChoice: `Missing the Beat 3 or Beat 4 timing never throws a flat reload screen — it branches into a grittier fail-forward recovery that adds a continuity scar.`,
      objectionTo: { seatId: 'ACTION_CINEMATOGRAPHER', why: 'Never steal player camera control during live dodge/parry windows — signal with slow-mo and rim-light cues instead.' },
    },
  ];

  const deliberation: ActionCouncilDeliberation = {
    lead,
    counterpoint,
    editor,
    synthesis: `${ACTION_COUNCIL_SEATS[lead].epithet} leads the kinetic architecture, countered by ${ACTION_COUNCIL_SEATS[counterpoint].epithet} to ensure every stunt beat reveals character depth, and edited by ${ACTION_COUNCIL_SEATS[editor].epithet} for unmistakable spatial readability across storyboards, Fabula generation, and play.`,
    keyTension: `Spectacle & hazard escalation (${ACTION_COUNCIL_SEATS.ACTION_DESIGNER.epithet}) vs. character intimacy and earned emotional pause (${ACTION_COUNCIL_SEATS.NARRATIVE_DRAMATURG.epithet}) — resolved by tying ${prop} and ${hazard} directly to ${hero.name}’s Beat 3 moral pivot.`,
    contributions,
  };

  const beats: ActionBeat[] = ACTION_BEAT_PHASES.map((phase, idx) => {
    const meta = PHASE_META[phase];
    const mv = beatMoves[phase];
    const dur = Math.max(2, Math.round(totalDur * weights[idx]));
    const st = makeStageMarks(phase, hero.name, foe.name, extras);
    const lighting = scope.storyContext?.lightingPlan || `dramatic practical light inside ${scope.location}${scope.timeOfDay ? ` (${scope.timeOfDay})` : ''}, crisp rim separation`;
    const envLock = scope.storyContext?.environmentLock || scope.location;
    const axisNote =
      phase === 'reversal'
        ? `Controlled pivot onto the axis as power flips between ${hero.name} and ${foe.name}.`
        : `Hold master side of the 180° line (${hero.name} frame-left anchor, ${foe.name} frame-right pressure).`;

    const stillPrompt = `${meta.framing}, ${meta.lens} lens, ${hero.name} and ${foe.name} in ${envLock}. ${mv.choreo} ${style.vfx}. Lighting: ${lighting}. Subtext visible in posture: ${mv.charLayer}`;
    const videoPrompt = `${meta.framing}, ${meta.lens}, ${hero.name} and ${foe.name} in ${scope.location} (${style.rig}). ${mv.choreo} Camera: ${phase === 'aftermath' ? 'slow creeping push-in, holding on breath and eyes' : 'dynamic tracking following line of force without losing silhouette clarity'}. ${style.vfx}.`;
    const storyboardPrompt = `Action storyboard beat ${meta.slug} (${phase.toUpperCase()}): ${meta.framing}, ${hero.name} and ${foe.name} in ${scope.location}. ${mv.choreo} Motion cues: ${mv.arrows}`;

    const interactiveBeat: InteractiveBeatSpec | undefined =
      scope.interactive || scope.medium === 'game' || scope.medium === 'hybrid'
        ? {
            mode: meta.interactiveMode,
            triggerEvent:
              phase === 'setup'
                ? 'levelStart'
                : phase === 'escalation'
                  ? 'enterZone'
                  : phase === 'reversal'
                    ? 'hazardTriggered'
                    : phase === 'climax'
                      ? 'parryClash'
                      : 'setPieceBeat',
            playerGoal:
              phase === 'setup'
                ? `Read ${foe.name}’s stance and advance into the central zone of ${scope.location}.`
                : phase === 'escalation'
                  ? `Navigate ${hazard} while holding off ${foe.name}’s pressure.`
                  : phase === 'reversal'
                    ? `Seize ${prop} under fire or exploit the room’s weak point to flip the fight.`
                    : phase === 'climax'
                      ? `Land the timed parry-clash during ${foe.name}’s heavy lunge to break their guard.`
                      : `Take in the aftermath and choose how to move forward with the new truth.`,
            successOutcome:
              phase === 'climax'
                ? `Clean counter-redirect drives ${foe.name} into ${hazard}; ${prop} stays intact and Story Intelligence logs a decisive victory beat.`
                : `Smooth kinetic transition into the next beat with momentum advantage.`,
            failForwardOutcome:
              phase === 'climax'
                ? `${hero.name} takes a glancing hit and sacrifices ${prop} to still force the separation — fight resolves with a heavier personal scar logged to Story Intelligence.`
                : `${hero.name} absorbs grazing pressure and scrambles through an improvised alternate path, escalating tension into the next beat without a hard reset.`,
            cameraCue: `${slug(scope.title)}_${phase}_${meta.lens}`,
            slowMoScale: meta.slowMo,
            hitStopMs: meta.hitStopMs,
            hazardName: phase === 'escalation' || phase === 'climax' ? hazard : undefined,
            zoneBox: { center: meta.zonePos, size: [7, 3.5, 7] },
            windowSec: meta.slowMo ? 2.4 : undefined,
          }
        : undefined;

    return {
      id: `beat_${slug(scope.title)}_${idx + 1}`,
      index: idx + 1,
      slug: meta.slug,
      phase,
      title: mv.title,
      durationSec: dur,
      intensity: meta.intensity,
      choreography: mv.choreo,
      characterLayer: mv.charLayer,
      participants: [hero.name, foe.name, ...extras.slice(0, 2)],
      camera: {
        framing: meta.framing,
        lens: meta.lens,
        movement:
          phase === 'setup'
            ? 'Measured lateral reveal establishing spatial landmarks'
            : phase === 'escalation'
              ? 'Fast tracking dolly matching sprint/strike velocity'
              : phase === 'reversal'
                ? 'Tight orbital arc pivoting with the reversal grip'
                : phase === 'climax'
                  ? 'Low-angle kinetic push-in with subtle impact shutter punch'
                  : 'Still, held portrait with breathing room',
        rig: style.rig,
        axisNote,
      },
      staging: st,
      vfxAndLighting: `${lighting}. ${style.vfx}.`,
      soundAndFoley: style.sound,
      continuityDelta: mv.delta,
      safetyOrPhysicsNote:
        phase === 'climax'
          ? 'Anchor weight through hips before recoil; wire/pad fall landing away from sharp prop edges; maintain consistent inertia.'
          : 'Preserve grounded center-of-gravity and visible recovery breath between strikes.',
      fabulaPrompts: {
        stillPrompt,
        videoPrompt,
        storyboardPrompt,
        motionArrows: mv.arrows,
      },
      ...(interactiveBeat ? { interactiveBeat } : {}),
    };
  });

  const base: ActionSequenceBlueprint = {
    id: `actseq_${slug(scope.title)}_${now.toString(36)}`,
    createdAt: now,
    title: scope.title,
    scope,
    storyFleshOut: fleshOut,
    deliberation,
    beats,
    storyboards: [],
    source: 'deterministic',
  };

  base.storyboards = compileActionStoryboards(base);
  if (scope.interactive || scope.medium === 'game' || scope.medium === 'hybrid') {
    base.interactiveProgram = compileInteractiveSetPiece(base);
  }
  return base;
}

export function normalizeActionSequence(
  raw: any,
  scope: ActionSceneScope,
  fleshOut: StoryIntelActionFleshOut,
  now = Date.now(),
): ActionSequenceBlueprint {
  const fb = buildDeterministicActionSequence(scope, fleshOut, now);
  if (!raw || typeof raw !== 'object') return fb;

  const isSeat = (x: unknown): x is ActionCouncilSeatId =>
    typeof x === 'string' && ACTION_COUNCIL_SEAT_IDS.includes(x as ActionCouncilSeatId);

  const rawDelib = raw.deliberation || {};
  const contribs: ActionSeatContribution[] = arr(rawDelib.contributions)
    .filter((c) => isSeat(c?.seatId) && str(c?.proposal))
    .map((c) => ({
      seatId: c.seatId as ActionCouncilSeatId,
      proposal: str(c.proposal),
      signatureChoice: str(c.signatureChoice, 'Grounded craft choice aligned to story stakes.'),
      ...(isSeat(c.objectionTo?.seatId) && str(c.objectionTo?.why)
        ? { objectionTo: { seatId: c.objectionTo.seatId as ActionCouncilSeatId, why: str(c.objectionTo.why) } }
        : {}),
    }));

  const deliberation: ActionCouncilDeliberation = {
    lead: isSeat(rawDelib.lead) ? rawDelib.lead : fb.deliberation.lead,
    counterpoint: isSeat(rawDelib.counterpoint) ? rawDelib.counterpoint : fb.deliberation.counterpoint,
    editor: isSeat(rawDelib.editor) ? rawDelib.editor : fb.deliberation.editor,
    synthesis: str(rawDelib.synthesis, fb.deliberation.synthesis),
    keyTension: str(rawDelib.keyTension, fb.deliberation.keyTension),
    contributions: contribs.length >= 2 ? contribs : fb.deliberation.contributions,
  };

  const rawBeats = arr(raw.beats);
  const beats: ActionBeat[] = rawBeats.length
    ? rawBeats.slice(0, 10).map((b, i) => {
        const fbBeat = fb.beats[Math.min(i, fb.beats.length - 1)];
        const phase = (ACTION_BEAT_PHASES.includes(b?.phase) ? b.phase : fbBeat.phase) as ActionBeatPhase;
        const rawMarks = arr(b?.staging?.marks)
          .filter((m) => str(m?.name))
          .map((m) => ({
            name: str(m.name),
            x: clamp(Number(m.x) || 0.5, 0.05, 0.95),
            y: clamp(Number(m.y) || 0.5, 0.05, 0.95),
            ...(m.from ? { from: { x: clamp(Number(m.from.x) || 0.5, 0.05, 0.95), y: clamp(Number(m.from.y) || 0.5, 0.05, 0.95) } } : {}),
            ...(str(m.posture) ? { posture: str(m.posture) } : {}),
          }));
        const ibRaw = b?.interactiveBeat;
        const interactiveModes: InteractiveBeatMode[] = [
          'free_combat',
          'qte_window',
          'parry_clash',
          'traversal_hazard',
          'choice_under_fire',
          'boss_phase_shift',
          'camera_rail',
        ];
        const interactiveBeat: InteractiveBeatSpec | undefined =
          scope.interactive || scope.medium === 'game' || scope.medium === 'hybrid'
            ? {
                mode: (interactiveModes.includes(ibRaw?.mode) ? ibRaw.mode : fbBeat.interactiveBeat?.mode || 'free_combat') as InteractiveBeatMode,
                triggerEvent: str(ibRaw?.triggerEvent, fbBeat.interactiveBeat?.triggerEvent || 'enterZone'),
                playerGoal: str(ibRaw?.playerGoal, fbBeat.interactiveBeat?.playerGoal || 'Execute the action beat.'),
                successOutcome: str(ibRaw?.successOutcome, fbBeat.interactiveBeat?.successOutcome || 'Advance cleanly into the next phase.'),
                failForwardOutcome: str(ibRaw?.failForwardOutcome, fbBeat.interactiveBeat?.failForwardOutcome || 'Absorb grazing pressure and continue via alternate route.'),
                cameraCue: str(ibRaw?.cameraCue, fbBeat.interactiveBeat?.cameraCue || `cue_${i + 1}`),
                slowMoScale: Number.isFinite(Number(ibRaw?.slowMoScale)) ? clamp(Number(ibRaw.slowMoScale), 0.15, 1) : fbBeat.interactiveBeat?.slowMoScale,
                hitStopMs: Number.isFinite(Number(ibRaw?.hitStopMs)) ? clamp(Math.round(Number(ibRaw.hitStopMs)), 20, 400) : fbBeat.interactiveBeat?.hitStopMs,
                hazardName: str(ibRaw?.hazardName, fbBeat.interactiveBeat?.hazardName || '') || undefined,
                zoneBox: fbBeat.interactiveBeat?.zoneBox,
                windowSec: Number.isFinite(Number(ibRaw?.windowSec)) ? clamp(Number(ibRaw.windowSec), 0.5, 15) : fbBeat.interactiveBeat?.windowSec,
              }
            : undefined;
        return {
          id: `beat_${slug(scope.title)}_${i + 1}`,
          index: i + 1,
          slug: str(b?.slug, `A${i + 1}`),
          phase,
          title: str(b?.title, fbBeat.title),
          durationSec: clamp(Math.round(Number(b?.durationSec) || fbBeat.durationSec), 1, 45),
          intensity: clamp(Math.round(Number(b?.intensity) || fbBeat.intensity), 1, 5),
          choreography: str(b?.choreography, fbBeat.choreography),
          characterLayer: str(b?.characterLayer, fbBeat.characterLayer),
          participants: arr(b?.participants).map((x) => str(x)).filter(Boolean).length
            ? arr(b.participants).map((x) => str(x)).filter(Boolean)
            : fbBeat.participants,
          camera: {
            framing: str(b?.camera?.framing, fbBeat.camera.framing),
            lens: str(b?.camera?.lens, fbBeat.camera.lens),
            movement: str(b?.camera?.movement, fbBeat.camera.movement),
            rig: str(b?.camera?.rig, fbBeat.camera.rig),
            axisNote: str(b?.camera?.axisNote, fbBeat.camera.axisNote),
          },
          staging: {
            marks: rawMarks.length ? rawMarks : fbBeat.staging.marks,
            cameraPos: b?.staging?.cameraPos
              ? { x: clamp(Number(b.staging.cameraPos.x) || 0.5, 0.05, 0.95), y: clamp(Number(b.staging.cameraPos.y) || 0.9, 0.05, 0.95) }
              : fbBeat.staging.cameraPos,
            aim: b?.staging?.aim
              ? { x: clamp(Number(b.staging.aim.x) || 0.5, 0.05, 0.95), y: clamp(Number(b.staging.aim.y) || 0.45, 0.05, 0.95) }
              : fbBeat.staging.aim,
          },
          vfxAndLighting: str(b?.vfxAndLighting, fbBeat.vfxAndLighting),
          soundAndFoley: str(b?.soundAndFoley, fbBeat.soundAndFoley),
          continuityDelta: arr(b?.continuityDelta).map((x) => str(x)).filter(Boolean),
          safetyOrPhysicsNote: str(b?.safetyOrPhysicsNote, fbBeat.safetyOrPhysicsNote),
          fabulaPrompts: {
            stillPrompt: str(b?.fabulaPrompts?.stillPrompt, fbBeat.fabulaPrompts.stillPrompt),
            videoPrompt: str(b?.fabulaPrompts?.videoPrompt, fbBeat.fabulaPrompts.videoPrompt),
            storyboardPrompt: str(b?.fabulaPrompts?.storyboardPrompt, fbBeat.fabulaPrompts.storyboardPrompt),
            motionArrows: str(b?.fabulaPrompts?.motionArrows, fbBeat.fabulaPrompts.motionArrows),
          },
          ...(interactiveBeat ? { interactiveBeat } : {}),
        };
      })
    : fb.beats;

  const blueprint: ActionSequenceBlueprint = {
    id: `actseq_${slug(scope.title)}_${now.toString(36)}`,
    createdAt: now,
    title: scope.title,
    scope,
    storyFleshOut: fleshOut,
    deliberation,
    beats,
    storyboards: [],
    source: 'ai',
  };
  blueprint.storyboards = compileActionStoryboards(blueprint);
  if (scope.interactive || scope.medium === 'game' || scope.medium === 'hybrid') {
    blueprint.interactiveProgram = compileInteractiveSetPiece(blueprint);
  }
  return blueprint;
}

// ── 3. Fabula Storyboard, Prompt & SLATE Compilers ───────────────────────────

function refsFromScope(scope: ActionSceneScope, beatParticipants: string[]): GenRef[] {
  const refs: GenRef[] = [];
  for (const p of scope.participants) {
    if (!p.visualLock) continue;
    if (beatParticipants.length && !beatParticipants.some((n) => n.toLowerCase() === p.name.toLowerCase())) continue;
    refs.push({ role: 'character', name: p.name, lock: p.visualLock, worldEntityId: p.worldRef });
  }
  if (scope.storyContext?.environmentLock) {
    refs.push({ role: 'location', name: scope.location, lock: scope.storyContext.environmentLock });
  }
  return refs;
}

function blockingTextForBeat(beat: ActionBeat): string {
  const bits = beat.staging.marks.map((m) => {
    const side = m.x < 0.42 ? 'frame-left' : m.x > 0.58 ? 'frame-right' : 'centre frame';
    const move = m.from ? `, driving in from ${m.from.x < m.x ? 'screen-left' : 'screen-right'}` : '';
    return `${m.name} ${side}${m.posture ? ` (${m.posture})` : ''}${move}`;
  });
  return bits.length ? `Blocking (${beat.camera.framing}): ${bits.join('; ')}.` : '';
}

export function directionForActionBeat(beat: ActionBeat, opts: { board?: boolean } = {}): ShotDirection {
  return {
    blocking: blockingTextForBeat(beat) || undefined,
    actionChoreography: {
      beatPhase: beat.phase,
      physicalMove: beat.choreography,
      kineticVector: beat.fabulaPrompts.motionArrows,
      impactTiming: beat.interactiveBeat?.hitStopMs
        ? `anticipation beat, ${beat.interactiveBeat.hitStopMs}ms impact crunch, clear recoil follow-through`
        : `${beat.durationSec}s beat, clear weight transfer and readable impact recoil`,
      cameraRig: `${beat.camera.framing}, ${beat.camera.lens}, ${beat.camera.movement} (${beat.camera.rig})`,
      characterSubtext: beat.characterLayer,
      vfxCue: beat.vfxAndLighting,
    },
    ...(opts.board ? { boardStyle: ACTION_BOARD_STYLE } : {}),
  };
}

/** Build ready-to-generate storyboard, still, and video ShotSpecs for every choreographed beat. */
export function compileActionStoryboards(
  blueprint: ActionSequenceBlueprint,
  opts: { aspect?: string; extraRefs?: GenRef[] } = {},
): ActionStoryboardPanel[] {
  const aspect = opts.aspect || '16:9';
  return blueprint.beats.map((beat) => {
    const refs = [...refsFromScope(blueprint.scope, beat.participants), ...(opts.extraRefs || [])];
    const baseSpec = {
      refs,
      aspect,
      sceneId: blueprint.scope.sceneId,
      shotId: beat.id,
      slug: beat.slug,
    };
    return {
      beatId: beat.id,
      slug: beat.slug,
      phase: beat.phase,
      title: beat.title,
      framing: `${beat.camera.framing} · ${beat.camera.lens}`,
      cameraNote: `${beat.camera.movement} — ${beat.camera.axisNote}`,
      actionCaption: beat.choreography,
      characterSubtext: beat.characterLayer,
      motionArrows: beat.fabulaPrompts.motionArrows,
      durationSec: beat.durationSec,
      boardSpec: {
        ...baseSpec,
        prompt: beat.fabulaPrompts.storyboardPrompt,
        direction: directionForActionBeat(beat, { board: true }),
      },
      stillSpec: {
        ...baseSpec,
        prompt: beat.fabulaPrompts.stillPrompt,
        direction: directionForActionBeat(beat),
      },
      videoSpec: {
        ...baseSpec,
        prompt: beat.fabulaPrompts.videoPrompt,
        direction: directionForActionBeat(beat),
      },
    };
  });
}

/** Compile model-specific Fabula prompts (Kling, Veo, Runway, Flux, Midjourney, Local Wan, etc.) for one beat. */
export function compileFabulaActionPrompts(
  beat: ActionBeat,
  blueprint: ActionSequenceBlueprint,
  connector: Connector,
  mode: 'board' | 'still' | 'video' = 'video',
): DirectedPrompt {
  const panel =
    blueprint.storyboards.find((s) => s.beatId === beat.id) ||
    compileActionStoryboards(blueprint).find((s) => s.beatId === beat.id)!;
  const spec = mode === 'board' ? panel.boardSpec : mode === 'still' ? panel.stillSpec : panel.videoSpec;
  return applyDirection(spec.prompt, spec, connector);
}

/**
 * Convert a choreographed ActionSequenceBlueprint into Fabula SLATE shots,
 * StageMap StagingOverrides, and a formatted Fountain action block.
 */
export function compileFabulaShotsFromBlueprint(
  blueprint: ActionSequenceBlueprint,
  mkId: () => string = () => `sh_${Math.random().toString(36).slice(2, 8)}`,
): {
  shots: Array<{
    id: string;
    slug: string;
    type: string;
    subject: string;
    character: string;
    lines: string;
    camera: string;
    purpose: string;
    still: string;
    video: string;
    voice: string;
    continuity: string;
    notes: string;
    status: string;
    frameUrl: string;
    actionPhase: ActionBeatPhase;
    actionBeatId: string;
  }>;
  staging: StagingOverrides;
  scriptBlock: string;
} {
  const staging: StagingOverrides = { marks: {}, shots: {} };
  const scriptLines: string[] = [
    `/* ACTION SEQUENCE: ${blueprint.title.toUpperCase()} — ${blueprint.storyFleshOut.dramaticQuestion} */`,
    '',
  ];

  const shots = blueprint.beats.map((beat, idx) => {
    const id = mkId();
    if (idx === 0) {
      for (const m of beat.staging.marks) staging.marks![m.name] = { x: m.x, y: m.y };
    }
    staging.shots![id] = {
      camera: { x: beat.staging.cameraPos.x, y: beat.staging.cameraPos.y },
      marks: Object.fromEntries(beat.staging.marks.map((m) => [m.name, { x: m.x, y: m.y }])),
    };

    scriptLines.push(`[${beat.slug} · ${beat.phase.toUpperCase()} · ${beat.camera.framing} ${beat.camera.lens}] ${beat.choreography}`);
    scriptLines.push(`(Story layer: ${beat.characterLayer})`);
    scriptLines.push('');

    return {
      id,
      slug: beat.slug,
      type: `${beat.camera.framing} (${beat.phase.toUpperCase()})`,
      subject: `${beat.title} — ${beat.choreography}`,
      character: beat.participants[0] || '',
      lines: '',
      camera: `${beat.camera.lens}, ${beat.camera.movement} (${beat.camera.rig})`,
      purpose: beat.characterLayer,
      still: beat.fabulaPrompts.stillPrompt,
      video: beat.fabulaPrompts.videoPrompt,
      voice: beat.soundAndFoley,
      continuity: beat.continuityDelta.join('; '),
      notes: `Stunt & Action Council (${blueprint.deliberation.lead}) · ${beat.safetyOrPhysicsNote}`,
      status: 'planned',
      frameUrl: '',
      actionPhase: beat.phase,
      actionBeatId: beat.id,
    };
  });

  return { shots, staging, scriptBlock: scriptLines.join('\n').trim() };
}

// ── 4. Interactive Set-Piece Programmer (Game Studio Ops + Playkit Script) ───

export function compileInteractiveSetPiece(
  blueprint: ActionSequenceBlueprint,
  opts: { levelId?: string } = {},
): InteractiveSetPieceProgram {
  const prefix = `sp_${slug(blueprint.title, 'setpiece')}`;
  const levelId = opts.levelId || blueprint.scope.levelId;
  const [hero, foe] = primaryPair(blueprint.scope);
  const foeId = foe.id || slug(foe.name, 'foe');

  const zones: Zone[] = [];
  const markers: Marker[] = [];
  const rules: Rule[] = [];
  const stateMachine: SetPieceStateNode[] = [];

  blueprint.beats.forEach((beat, idx) => {
    const next = blueprint.beats[idx + 1];
    const ib = beat.interactiveBeat;
    const nodeId = `${prefix}_state_${idx + 1}`;
    const nextNodeId = next ? `${prefix}_state_${idx + 2}` : `${prefix}_complete`;
    const zoneId = `${prefix}_zone_${beat.phase}`;
    const camMarkerId = `${prefix}_cam_${beat.phase}`;
    const box = ib?.zoneBox || PHASE_META[beat.phase].zonePos;
    const zoneBox = 'center' in box ? box : { center: box as Vec3, size: [7, 3.5, 7] as Vec3 };

    zones.push({
      id: zoneId,
      kind: 'trigger',
      name: `Set Piece · ${beat.slug}: ${beat.title}`,
      box: zoneBox,
    });

    markers.push({
      id: camMarkerId,
      kind: 'camera',
      name: `Cam ${beat.slug} (${beat.camera.lens})`,
      pos: [
        Math.round((zoneBox.center[0] + (beat.staging.cameraPos.x - 0.5) * 14) * 10) / 10,
        Math.round((zoneBox.center[1] + 2.2) * 10) / 10,
        Math.round((zoneBox.center[2] + (beat.staging.cameraPos.y - 0.5) * 14) * 10) / 10,
      ],
    });

    if (beat.phase === 'setup') {
      rules.push({
        id: `${prefix}_r_${idx + 1}_start`,
        enabled: true,
        when: { event: 'levelStart' },
        if: [],
        do: [
          { action: 'startSetPiece', setPiece: blueprint.title },
          { action: 'setCameraCue', cue: ib?.cameraCue || `${prefix}_setup` },
          { action: 'showText', text: `${beat.title}: ${beat.characterLayer}` },
        ],
      });
    } else if (beat.phase === 'escalation') {
      rules.push({
        id: `${prefix}_r_${idx + 1}_esc`,
        enabled: true,
        when: { event: 'enterZone', zone: zoneId },
        if: [],
        do: [
          { action: 'advanceSetPiece', beat: beat.slug },
          ...(ib?.hazardName ? [{ action: 'triggerHazard', hazard: ib.hazardName }] : []),
          { action: 'setCameraCue', cue: ib?.cameraCue || `${prefix}_escalation` },
          { action: 'playActionBeat', beat: `${beat.slug}: ${beat.title}` },
        ],
      });
    } else if (beat.phase === 'reversal') {
      rules.push({
        id: `${prefix}_r_${idx + 1}_rev`,
        enabled: true,
        when: { event: 'enterZone', zone: zoneId },
        if: [],
        do: [
          { action: 'advanceSetPiece', beat: beat.slug },
          { action: 'slowMotion', seconds: ib?.windowSec ?? 2.4 },
          { action: 'setCameraCue', cue: ib?.cameraCue || `${prefix}_reversal` },
          { action: 'showText', text: ib?.playerGoal || beat.characterLayer },
        ],
      });
    } else if (beat.phase === 'climax') {
      rules.push({
        id: `${prefix}_r_${idx + 1}_climax`,
        enabled: true,
        when: { event: 'parryClash', who: foeId },
        if: [],
        do: [
          { action: 'advanceSetPiece', beat: beat.slug },
          { action: 'slowMotion', seconds: 1.5 },
          { action: 'playActionBeat', beat: `${beat.slug}: ${beat.title}` },
          { action: 'recordStoryBeat', beat: blueprint.storyFleshOut.continuityCarryOut[0] || beat.characterLayer },
        ],
      });
      // Fail-forward backup rule so reaching the climax zone always keeps the set piece alive
      rules.push({
        id: `${prefix}_r_${idx + 1}_climax_zone`,
        enabled: true,
        when: { event: 'enterZone', zone: zoneId },
        if: [],
        do: [
          { action: 'setCameraCue', cue: ib?.cameraCue || `${prefix}_climax` },
          ...(ib?.hazardName ? [{ action: 'triggerHazard', hazard: ib.hazardName }] : []),
          { action: 'showText', text: ib?.playerGoal || `Break ${foe.name}’s guard!` },
        ],
      });
    } else {
      rules.push({
        id: `${prefix}_r_${idx + 1}_after`,
        enabled: true,
        when: { event: 'setPieceBeat', beat: 'A4' },
        if: [],
        do: [
          { action: 'setCameraCue', cue: ib?.cameraCue || `${prefix}_aftermath` },
          { action: 'recordStoryBeat', beat: blueprint.storyFleshOut.dramaticQuestion },
          { action: 'showText', text: beat.characterLayer },
        ],
      });
    }

    stateMachine.push({
      id: nodeId,
      beatId: beat.id,
      phase: beat.phase,
      name: `${beat.slug} · ${beat.title}`,
      entryEvent: ib?.triggerEvent || 'enterZone',
      playerAgency: ib?.playerGoal || `Navigate ${beat.title} as ${hero.name}.`,
      cameraCue: ib?.cameraCue || `${prefix}_${beat.phase}`,
      transitions: [
        {
          on: ib?.mode === 'parry_clash' ? 'parrySuccess' : ib?.mode === 'choice_under_fire' ? 'choiceCommitted' : 'beatCleared',
          to: nextNodeId,
          narrativeEffect: ib?.successOutcome || beat.characterLayer,
        },
        {
          on: 'failForward',
          to: nextNodeId,
          narrativeEffect: ib?.failForwardOutcome || 'Absorb grazing cost and press forward with altered stakes.',
        },
      ],
    });
  });

  const playkitScript = generatePlaykitSetPieceScript(blueprint, stateMachine);

  return {
    id: prefix,
    title: blueprint.title,
    levelId,
    summary: `5-phase interactive set piece (${zones.length} trigger zones, ${markers.length} camera cues, ${rules.length} executable Game Studio rules) with fail-forward story continuity.`,
    stateMachine,
    zones,
    markers,
    rules,
    playkitScript,
  };
}

function generatePlaykitSetPieceScript(
  blueprint: ActionSequenceBlueprint,
  states: SetPieceStateNode[],
): string {
  const fnName =
    'create' +
    blueprint.title
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join('') +
    'SetPiece';
  const safeFn = /^create[A-Z]/.test(fnName) ? fnName : 'createActionSetPiece';
  const phasesLiteral = JSON.stringify(
    blueprint.beats.map((b, i) => ({
      stateId: states[i]?.id || `state_${i + 1}`,
      slug: b.slug,
      phase: b.phase,
      title: b.title,
      cameraCue: b.interactiveBeat?.cameraCue || `cam_${b.phase}`,
      slowMoScale: b.interactiveBeat?.slowMoScale ?? 1,
      hitStopMs: b.interactiveBeat?.hitStopMs ?? 0,
      hazard: b.interactiveBeat?.hazardName ?? null,
      characterLayer: b.characterLayer,
      failForward: b.interactiveBeat?.failForwardOutcome ?? '',
    })),
    null,
    2,
  );

  return [
    `// Auto-generated by Plajah Stunt Coordinator & Action Designer Council`,
    `// Sequence: ${blueprint.title}`,
    `// Dramatic Question: ${blueprint.storyFleshOut.dramaticQuestion}`,
    ``,
    `export interface SetPieceRuntimeHooks {`,
    `  setCameraCue(cue: string): void;`,
    `  setTimeScale(scale: number, durationSec?: number): void;`,
    `  triggerHitStop(ms: number): void;`,
    `  triggerHazard(name: string): void;`,
    `  showNarrativeBeat(text: string): void;`,
    `  recordStoryContinuity(note: string): void;`,
    `}`,
    ``,
    `export const SET_PIECE_BEATS = ${phasesLiteral} as const;`,
    ``,
    `export function ${safeFn}(hooks: SetPieceRuntimeHooks) {`,
    `  let index = -1;`,
    `  const scars: string[] = [];`,
    ``,
    `  function enter(nextIndex: number) {`,
    `    const beat = SET_PIECE_BEATS[nextIndex];`,
    `    if (!beat) return null;`,
    `    index = nextIndex;`,
    `    hooks.setCameraCue(beat.cameraCue);`,
    `    if (beat.hazard) hooks.triggerHazard(beat.hazard);`,
    `    if (beat.slowMoScale < 1) hooks.setTimeScale(beat.slowMoScale, 2.0);`,
    `    if (beat.hitStopMs > 0) hooks.triggerHitStop(beat.hitStopMs);`,
    `    hooks.showNarrativeBeat(\`[\${beat.slug}] \${beat.title} — \${beat.characterLayer}\`);`,
    `    return beat;`,
    `  }`,
    ``,
    `  return {`,
    `    start: () => enter(0),`,
    `    current: () => (index >= 0 ? SET_PIECE_BEATS[index] : null),`,
    `    completeBeat: () => {`,
    `      const cur = SET_PIECE_BEATS[index];`,
    `      if (cur) hooks.recordStoryContinuity(\`Cleared \${cur.slug}: \${cur.characterLayer}\`);`,
    `      return enter(index + 1);`,
    `    },`,
    `    failForward: () => {`,
    `      const cur = SET_PIECE_BEATS[index];`,
    `      if (cur && cur.failForward) {`,
    `        scars.push(cur.failForward);`,
    `        hooks.recordStoryContinuity(\`Fail-forward \${cur.slug}: \${cur.failForward}\`);`,
    `      }`,
    `      return enter(index + 1);`,
    `    },`,
    `    continuityScars: () => [...scars],`,
    `  };`,
    `}`,
  ].join('\n');
}

/**
 * Compile an InteractiveSetPieceProgram into ONE undoable Game Studio batch Op
 * that places trigger zones, camera markers, and executable rules on `levelId`.
 */
export function buildSetPieceOps(
  program: InteractiveSetPieceProgram,
  levelId: string,
  existingMarkerIds: string[] = [],
  label?: string,
): Op {
  const taken = new Set(existingMarkerIds);
  const ops: Op[] = [
    ...program.zones.map((zone): Op => ({ op: 'putZone', levelId, zone })),
    ...program.markers.map((marker): Op =>
      taken.has(marker.id)
        ? { op: 'updateMarker', levelId, markerId: marker.id, patch: { name: marker.name, pos: marker.pos } }
        : { op: 'addMarker', levelId, marker },
    ),
    ...program.rules.map((rule): Op => ({ op: 'putRule', levelId, rule })),
  ];
  return {
    op: 'batch',
    label: label || `Programmed interactive set piece "${program.title}" (${program.zones.length} zones, ${program.rules.length} rules)`,
    ops,
  };
}
