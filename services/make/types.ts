// services/make/types.ts — Plajah Make: one generation engine behind every room (docs/plajah-make.md).
// A request becomes a plan of steps; each step runs on this PC or in Plajah Cloud; nothing in the cloud
// runs without the user's "Run it".

export type MakeSource = 'photos' | 'fabula' | 'chora' | 'tela' | 'aria' | 'app' | 'studio';
export type RunMode = 'auto' | 'local' | 'cloud';
export type StepKind = 'image' | 'edit' | 'video' | 'voice' | 'music' | 'place' | 'part';

/** A code-built game part (playkit/parts): family + params + seed. Built on the device, free. */
export interface PartRecipeRef { family: string; params: Record<string, number | string | boolean>; seed: number }
export type Aspect = '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '4:5';
export type Where = 'local' | 'cloud' | 'room';

/** What the room already knows, so the user never fills settings in. */
export interface MakeContext {
  source: MakeSource;
  /** Shown in the header, e.g. "Fabula · Harbor Lights cut". */
  label?: string;
  aspect?: Aspect;
  /** A selected image/clip frame the look should follow (already in Plajah storage). */
  refImageUrl?: string;
  refLabel?: string;
  /** Chora: musical context. */
  key?: string;
  bpm?: number;
  bars?: number;
  /** Where "place" puts the result, e.g. "V2 at 00:00" or "Pad track, bar 9". */
  placeTarget?: string;
}

export interface MakeStep {
  id: string;
  kind: StepKind;
  /** One line the user reads: "4 stills to pick a frame". */
  label: string;
  prompt: string;
  /** Catalog engine id for the cloud path (spark-image, motion…). Absent for music/place. */
  engine?: string;
  count?: number;
  seconds?: number;
  resolution?: '720p' | '1080p' | '4k';
  aspect?: Aspect;
  /** Camera move for video. */
  move?: 'push_in' | 'pull_out' | 'pan_left' | 'pan_right' | 'orbit' | 'static';
  /** Use the picked output of this earlier step as the input (first frame / source image). */
  fromStep?: string;
  /** kind 'part': the recipe to build. */
  part?: PartRecipeRef;
  /** Filled by the router. */
  where?: Where;
  credits?: number;
  estSeconds?: number;
  /** Set when the step cannot run in the chosen mode; the plan cannot run until it is fixed. */
  blocked?: string;
}

export interface MakePlan {
  title: string;
  /** Aria's one-sentence reply above the plan. */
  reply: string;
  steps: MakeStep[];
  /** Who wrote the plan: on-device model, cloud text lane, or the rule planner. */
  plannedBy: 'device' | 'cloud' | 'rules';
}

export interface PricedPlan extends MakePlan {
  mode: RunMode;
  totalCredits: number;
  needsApproval: boolean;
  blocked: boolean;
}

export interface MakeOutput {
  url: string; mime: string; stepId: string; where: Where; width?: number; height?: number; seconds?: number;
  /** kind 'part': what was built (the recipe rebuilds it anywhere; the hash proves it's the same). */
  part?: { id: string; name: string; hash: string; recipe: PartRecipeRef; triangles: number[]; checks: { label: string; ok: boolean; detail: string }[] };
}

export type StepStatus = 'waiting' | 'running' | 'done' | 'failed' | 'skipped';

export interface MakeRun {
  id: string;
  title: string;
  source: MakeSource;
  request: string;
  plan: PricedPlan;
  status: Record<string, StepStatus>;
  errors: Record<string, string>;
  outputs: MakeOutput[];
  /** stepId → index into that step's outputs the user picked (default 0). */
  picks: Record<string, number>;
  /** stepId → the pick its later step was actually made from (so the UI knows when a remake is due). */
  used?: Record<string, number>;
  creditsSpent: number;
  createdAt: number;
  starred?: boolean;
  parentRunId?: string;
}

/** What this PC can make (from the desktop engine). Web = all false. */
export interface LocalCaps { image: boolean; edit: boolean; video: boolean; voice: boolean; music: boolean; planner: boolean; asr: boolean }
export const NO_LOCAL: LocalCaps = { image: false, edit: false, video: false, voice: false, music: false, planner: false, asr: false };
