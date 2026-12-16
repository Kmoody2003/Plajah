/**
 * rigLessonMemory.ts — Persistent Self-Learning Lesson & Prior Memory for Plajah's Agentic Character Rigger.
 *
 * Records every mistake discovered by the rigorous multi-view 3D/visual inspector and every verified
 * parameter repair that genuinely improved fidelity (`deltaScore > 0` or reduced blockers). Decays
 * confidence when a repair regresses and gets rolled back. Automatically applies high-confidence
 * matching priors on Pass 0 of future character extractions so the rigger gets smarter over time.
 */

import defaultPriors from '../../playkit/avatar/wardrobe/rigPriors.json';

export type RigDefectCode =
  | 'hair_scalp_gap'
  | 'hair_crown_too_tall'
  | 'hair_crown_too_flat'
  | 'hair_ear_occlusion'
  | 'hair_length_mismatch'
  | 'eye_recessed'
  | 'eye_protruding'
  | 'eye_asymmetry'
  | 'profile_forehead_bump'
  | 'skin_neck_seam'
  | 'skin_tone_mismatch'
  | 'garment_outer_color_mismatch'
  | 'garment_bottom_color_mismatch'
  | 'hair_color_mismatch'
  | 'body_shoulders_mismatch'
  | 'body_waist_mismatch'
  | 'body_hips_mismatch'
  | 'body_thighs_mismatch'
  | 'body_depth_mismatch'
  | 'silhouette_low'
  | 'color_mismatch';

export interface RigLearnedLesson {
  id: string;
  defectCode: RigDefectCode;
  contextTags: string[];
  /** Action identifier (e.g. `hair.crownScale`, `hair.earExposed`, `eye.zOffsetM`, `body.waistDelta`). */
  actionKey: string;
  /** Exponential moving average of verified correction magnitude / target value. */
  deltaValue: number;
  verifiedHits: number;
  rollbacks: number;
  avgScoreGain: number;
  /** Confidence in `[0.05..0.99]`; only lessons >= 0.65 auto-apply as Pass 0 priors. */
  confidence: number;
  lastLearnedAt: number;
  note: string;
}

export interface RigLessonStore {
  version: 1;
  totalRuns: number;
  lessons: RigLearnedLesson[];
}

export const RIG_LESSONS_STORAGE_KEY = 'plajah.rig.lessons.v1';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function createSeedLessonStore(): RigLessonStore {
  const raw = defaultPriors as unknown as RigLessonStore;
  return {
    version: 1,
    totalRuns: raw.totalRuns ?? 0,
    lessons: (raw.lessons ?? []).map((l) => ({ ...l, contextTags: [...l.contextTags] })),
  };
}

/** Merge two lesson stores cleanly (preserving highest verified evidence per lesson ID). */
export function mergeLessonStores(base: RigLessonStore, incoming: Partial<RigLessonStore> | null | undefined): RigLessonStore {
  const byId = new Map<string, RigLearnedLesson>();
  for (const l of base.lessons) byId.set(l.id, { ...l, contextTags: [...l.contextTags] });
  if (incoming?.lessons) {
    for (const l of incoming.lessons) {
      if (!l?.id || !l.defectCode || !l.actionKey) continue;
      const prev = byId.get(l.id);
      if (!prev || (l.lastLearnedAt ?? 0) >= prev.lastLearnedAt) {
        byId.set(l.id, { ...l, contextTags: Array.isArray(l.contextTags) ? [...l.contextTags] : [] });
      }
    }
  }
  return {
    version: 1,
    totalRuns: Math.max(base.totalRuns, incoming?.totalRuns ?? 0),
    lessons: [...byId.values()].sort((a, b) => b.confidence - a.confidence),
  };
}

/** Compute normalized context tags describing a character's style & wardrobe archetype for lesson matching. */
export function buildCharacterContextTags(info: {
  hairStyleId?: string;
  earExposed?: boolean;
  halfUpGather?: boolean;
  hasOuterLayer?: boolean;
  sex?: number;
}): string[] {
  const tags = new Set<string>(['all_heads', 'all_hair']);
  if (info.hairStyleId) tags.add(info.hairStyleId);
  if (info.earExposed) tags.add('earExposed');
  if (info.halfUpGather) tags.add('halfUpGather');
  if (info.hasOuterLayer) tags.add('outer_blazer');
  if (info.sex != null) tags.add(info.sex < 0.42 ? 'female_frame' : info.sex > 0.58 ? 'male_frame' : 'neutral_frame');
  return [...tags];
}

/** Match lessons whose required `contextTags` are all satisfied by the current character's context. */
export function findMatchingLessons(
  store: RigLessonStore,
  contextTags: readonly string[],
  minConfidence = 0.65,
): RigLearnedLesson[] {
  const tagSet = new Set(contextTags);
  return store.lessons
    .filter((l) => l.confidence >= minConfidence && l.contextTags.every((t) => tagSet.has(t)))
    .sort((a, b) => b.confidence - a.confidence);
}

/**
 * Update the self-learning store after testing a repair in the recursive loop:
 *   • Verified improvement (`scoreGain > 0` or `blockersReduced > 0`): boosts confidence & updates EMA delta.
 *   • Regression (`rolledBack === true`): decays confidence & increments rollback counter so bad fixes don't repeat.
 */
export function recordLessonOutcome(
  store: RigLessonStore,
  params: {
    defectCode: RigDefectCode;
    contextTags: string[];
    actionKey: string;
    deltaValue: number;
    scoreGain: number;
    blockersReduced: number;
    rolledBack: boolean;
    note: string;
  },
): RigLearnedLesson {
  const sigTags = params.contextTags.filter((t) => t !== 'all_heads' && t !== 'all_hair').slice(0, 2);
  const keyTags = sigTags.length ? sigTags : ['all_heads'];
  const id = `learned-${params.defectCode}-${params.actionKey.replace(/[^a-z0-9]+/gi, '_')}-${keyTags.join('_')}`;
  let existing = store.lessons.find((l) => l.id === id)
    ?? store.lessons.find((l) => l.defectCode === params.defectCode && l.actionKey === params.actionKey);

  const now = Date.now();
  if (!existing) {
    existing = {
      id,
      defectCode: params.defectCode,
      contextTags: [...keyTags],
      actionKey: params.actionKey,
      deltaValue: params.deltaValue,
      verifiedHits: 0,
      rollbacks: 0,
      avgScoreGain: 0,
      confidence: 0.55,
      lastLearnedAt: now,
      note: params.note,
    };
    store.lessons.push(existing);
  }

  if (params.rolledBack) {
    existing.rollbacks += 1;
    existing.confidence = Math.round(clamp(existing.confidence * 0.72, 0.08, 0.99) * 100) / 100;
    existing.lastLearnedAt = now;
  } else {
    const n = existing.verifiedHits;
    const alpha = n === 0 ? 1 : 0.35;
    existing.deltaValue = Math.round((existing.deltaValue * (1 - alpha) + params.deltaValue * alpha) * 10000) / 10000;
    existing.avgScoreGain = Math.round(((existing.avgScoreGain * n + Math.max(0, params.scoreGain)) / (n + 1)) * 100) / 100;
    existing.verifiedHits = n + 1;
    const boost = 0.07 + Math.min(0.10, Math.max(0, params.scoreGain) * 0.015 + params.blockersReduced * 0.04);
    existing.confidence = Math.round(clamp(existing.confidence + boost, 0.1, 0.99) * 100) / 100;
    existing.lastLearnedAt = now;
    if (params.note) existing.note = params.note;
  }

  store.lessons.sort((a, b) => b.confidence - a.confidence);
  return existing;
}

/** Load persisted lessons from `/__rig-lessons` (workspace JSON) + `localStorage`, merged with built-in seeds. */
export async function loadRigLessonStore(): Promise<RigLessonStore> {
  let store = createSeedLessonStore();
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(RIG_LESSONS_STORAGE_KEY);
      if (raw) store = mergeLessonStores(store, JSON.parse(raw));
    } catch { /* ignore */ }
  }
  if (typeof fetch === 'function' && typeof window !== 'undefined') {
    try {
      const r = await fetch('/__rig-lessons', { cache: 'no-store' });
      if (r.ok) store = mergeLessonStores(store, await r.json());
    } catch { /* offline / static build */ }
  }
  return store;
}

/** Persist updated self-learning lessons back to `localStorage` AND Avatar Lab disk (`rigPriors.json`). */
export async function saveRigLessonStore(store: RigLessonStore): Promise<boolean> {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(RIG_LESSONS_STORAGE_KEY, JSON.stringify(store));
    } catch { /* ignore */ }
  }
  if (typeof fetch === 'function' && typeof window !== 'undefined') {
    try {
      const r = await fetch('/__rig-lessons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(store),
      });
      return r.ok;
    } catch {
      return false;
    }
  }
  return false;
}
