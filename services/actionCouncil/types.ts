// services/actionCouncil/types.ts
//
// The Stunt Coordinator & Action Designer Council — shared across Fabula Edit
// (visual storytelling, storyboards, multi-model video/still prompting) and
// Plajah Games / Game Studio (interactive set pieces, combat beats, rules,
// trigger zones, and Playkit controller scaffolds).
//
// Core mandate: action never exists as empty spectacle. Once the scene scope is
// known, the council works with Story Intelligence to flesh out what the
// sequence means for the characters, relationships, theme, and wider story
// before choreographing every physical beat, camera move, storyboard, and
// interactive state transition.

import type { ShotSpec } from '../fabula/genAgent';
import type { Marker, Rule, Vec3, Zone } from '../gamestudio/schema';

export type ActionCouncilSeatId =
  | 'STUNT_COORDINATOR'
  | 'ACTION_DESIGNER'
  | 'ACTION_CINEMATOGRAPHER'
  | 'NARRATIVE_DRAMATURG'
  | 'SETPIECE_ARCHITECT';

export const ACTION_COUNCIL_SEAT_IDS: ActionCouncilSeatId[] = [
  'STUNT_COORDINATOR',
  'ACTION_DESIGNER',
  'ACTION_CINEMATOGRAPHER',
  'NARRATIVE_DRAMATURG',
  'SETPIECE_ARCHITECT',
];

export interface ActionCouncilSeat {
  id: ActionCouncilSeatId;
  name: string;
  epithet: string;
  discipline: string;
  conviction: string;
  challenges: string;
  protects: string;
  voice: string;
  questions: string[];
  signatureMoves: string[];
  tensions: Partial<Record<ActionCouncilSeatId, string>>;
}

export type ActionMedium = 'fabula' | 'game' | 'hybrid';

export type ActionStyle =
  | 'martial_duel'
  | 'brawl'
  | 'chase'
  | 'stealth_ambush'
  | 'boss_encounter'
  | 'disaster_escape'
  | 'aerial_vehicle'
  | 'gun_fu'
  | 'environmental_action';

export const ACTION_STYLES: ActionStyle[] = [
  'martial_duel',
  'brawl',
  'chase',
  'stealth_ambush',
  'boss_encounter',
  'disaster_escape',
  'aerial_vehicle',
  'gun_fu',
  'environmental_action',
];

export type ActionBeatPhase = 'setup' | 'escalation' | 'reversal' | 'climax' | 'aftermath';
export const ACTION_BEAT_PHASES: ActionBeatPhase[] = ['setup', 'escalation', 'reversal', 'climax', 'aftermath'];

export interface ActionParticipantScope {
  id?: string;
  name: string;
  role: 'protagonist' | 'antagonist' | 'ally' | 'rival' | 'boss' | 'bystander';
  want?: string;
  need?: string;
  fear?: string;
  arcInScene?: string;
  fightingStyle?: string;
  injuryOrLimit?: string;
  visualLock?: string;
  worldRef?: string;
}

export interface ActionSceneScope {
  id?: string;
  medium: ActionMedium;
  title: string;
  location: string;
  timeOfDay?: string;
  premise: string;
  actionStyle: ActionStyle;
  participants: ActionParticipantScope[];
  environmentHazards: string[];
  keyProps: string[];
  emotionalStake: string;
  targetDurationSec?: number;
  interactive: boolean;
  /** Optional references linking back to Fabula scene or Game Studio level. */
  sceneId?: string;
  levelId?: string;
  /** Story Intelligence context carried in from Fabula, Game Studio, or Worlds. */
  storyContext?: {
    projectTitle?: string;
    logline?: string;
    themes?: string[];
    precedingBeat?: string;
    followingBeat?: string;
    continuityNotes?: string[];
    activeThreads?: string[];
    lightingPlan?: string;
    environmentLock?: string;
  };
}

export interface CharacterActionArc {
  name: string;
  entersAs: string;
  midFightTurn: string;
  exitsAs: string;
  /** How their psychology shows up in their body mechanics / fighting vocabulary. */
  fightingTell: string;
  /** Emotional or physical price they pay in this sequence. */
  hiddenCost: string;
}

export interface EnvironmentalStoryPayoff {
  feature: string;
  storyMeaning: string;
  payoffBeat: ActionBeatPhase;
}

/** Output of the Story Intelligence handshake once the scene scope is known. */
export interface StoryIntelActionFleshOut {
  dramaticQuestion: string;
  thematicLayer: string;
  subtextUnderMovement: string;
  characterArcs: CharacterActionArc[];
  environmentalPayoffs: EnvironmentalStoryPayoff[];
  continuityCarryIn: string[];
  continuityCarryOut: string[];
  /** How this sequence echoes across mediums on Plajah. */
  crossMediumEchoes: {
    fabula: string;
    game: string;
    comic: string;
    worldLore: string;
  };
  source: 'ai' | 'deterministic';
}

export interface ActionSeatContribution {
  seatId: ActionCouncilSeatId;
  proposal: string;
  signatureChoice: string;
  objectionTo?: { seatId: ActionCouncilSeatId; why: string };
}

export interface ActionCouncilDeliberation {
  lead: ActionCouncilSeatId;
  counterpoint: ActionCouncilSeatId;
  editor: ActionCouncilSeatId;
  synthesis: string;
  keyTension: string;
  contributions: ActionSeatContribution[];
}

export interface ActionStageMark {
  name: string;
  x: number;
  y: number;
  from?: { x: number; y: number };
  posture?: string;
}

export type InteractiveBeatMode =
  | 'free_combat'
  | 'qte_window'
  | 'parry_clash'
  | 'traversal_hazard'
  | 'choice_under_fire'
  | 'boss_phase_shift'
  | 'camera_rail';

export interface InteractiveBeatSpec {
  mode: InteractiveBeatMode;
  triggerEvent: string;
  playerGoal: string;
  /** What happens when the player nails the beat. */
  successOutcome: string;
  /** Fail-forward branch: missing the timing shifts the choreography/story instead of flat game-over. */
  failForwardOutcome: string;
  cameraCue: string;
  slowMoScale?: number;
  hitStopMs?: number;
  hazardName?: string;
  zoneBox?: { center: Vec3; size: Vec3 };
  windowSec?: number;
}

export interface ActionBeat {
  id: string;
  index: number;
  slug: string;
  phase: ActionBeatPhase;
  title: string;
  durationSec: number;
  /** 1 calm … 5 peak kinetic/emotional impact */
  intensity: number;
  /** Concrete physical stunt mechanics, footwork, timing, momentum. */
  choreography: string;
  /** Why this physical beat matters to character & story — the emotional layer. */
  characterLayer: string;
  participants: string[];
  camera: {
    framing: string;
    lens: string;
    movement: string;
    rig: string;
    axisNote: string;
  };
  staging: {
    marks: ActionStageMark[];
    cameraPos: { x: number; y: number };
    aim: { x: number; y: number };
  };
  vfxAndLighting: string;
  soundAndFoley: string;
  continuityDelta: string[];
  safetyOrPhysicsNote: string;
  fabulaPrompts: {
    stillPrompt: string;
    videoPrompt: string;
    storyboardPrompt: string;
    motionArrows: string;
  };
  interactiveBeat?: InteractiveBeatSpec;
}

export interface ActionStoryboardPanel {
  beatId: string;
  slug: string;
  phase: ActionBeatPhase;
  title: string;
  framing: string;
  cameraNote: string;
  actionCaption: string;
  characterSubtext: string;
  motionArrows: string;
  durationSec: number;
  /** Ready for Fabula's GeneratePanel (images/storyboards across every connector). */
  boardSpec: ShotSpec;
  /** Ready for Fabula's GeneratePanel (final keyframe still). */
  stillSpec: ShotSpec;
  /** Ready for Fabula's GeneratePanel (video take across Kling, Veo, Runway, Wan, Flow…). */
  videoSpec: ShotSpec;
}

export interface SetPieceStateNode {
  id: string;
  beatId: string;
  phase: ActionBeatPhase;
  name: string;
  entryEvent: string;
  playerAgency: string;
  cameraCue: string;
  transitions: Array<{
    on: string;
    to: string;
    narrativeEffect: string;
  }>;
}

export interface InteractiveSetPieceProgram {
  id: string;
  title: string;
  levelId?: string;
  summary: string;
  stateMachine: SetPieceStateNode[];
  /** Executable Game Studio trigger/hazard zones. */
  zones: Zone[];
  /** Executable Game Studio camera/enemy/event markers. */
  markers: Marker[];
  /** Executable Game Studio rules (services/gamestudio/rules.ts + rulePlayer.ts). */
  rules: Rule[];
  /** Idiomatic TypeScript Playkit controller scaffold for custom game runtime integration. */
  playkitScript: string;
}

export interface ActionSequenceBlueprint {
  id: string;
  createdAt: number;
  title: string;
  scope: ActionSceneScope;
  storyFleshOut: StoryIntelActionFleshOut;
  deliberation: ActionCouncilDeliberation;
  beats: ActionBeat[];
  storyboards: ActionStoryboardPanel[];
  interactiveProgram?: InteractiveSetPieceProgram;
  source: 'ai' | 'deterministic';
}
