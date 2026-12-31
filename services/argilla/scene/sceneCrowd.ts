/**
 * sceneCrowd.ts — Argilla 3D Scene & Shot Crowd Simulation Bridge.
 *
 * Bridges Argilla's real-metre `Scene` (`services/argilla/scene/sceneModel.ts`) and optional SDF clay
 * boundaries directly into `PlajahCrowdSimulation` (`playkit/crowd/crowdSimulation.ts`):
 *   • Every ground-standing `SceneObject` automatically becomes a real-metre collision obstacle (zero
 *     manual proxy authoring!).
 *   • Supports deterministic time-scrubbing (`sampleSceneCrowdAtTime`) so Argilla Shot playback and
 *     video export to Fabula reproduce identical crowd motion on every frame (`PLAJAH_RENDERER.md` Rule 4).
 */

import {
  PlajahCrowdSimulation,
  type CrowdFormationPresetId,
  type CrowdObstacle,
  type CrowdSdfSampler,
  type CrowdWorldEventKind,
} from '../../../playkit/crowd/crowdSimulation';
import type { Scene } from './sceneModel';

export interface ArgillaSceneCrowdOptions {
  presetId: CrowdFormationPresetId;
  count: number;
  seed?: number;
  sampleSdf?: CrowdSdfSampler;
  /** Optional scripted crowd event triggered cleanly during Shot timeline playback / Fabula export. */
  scriptedEvent?: { atSec: number; kind: CrowdWorldEventKind; x?: number; z?: number };
}

/** Convert every ground-standing `SceneObject` in an Argilla `Scene` into real-metre crowd collision obstacles. */
export function extractSceneCrowdObstacles(scene: Scene): CrowdObstacle[] {
  const out: CrowdObstacle[] = [];
  for (const obj of scene.objects) {
    if (obj.on) continue; // items perched on tables/shelves don't block floor walkways
    const w = Math.max(0.25, obj.size[0]);
    const h = Math.max(0.2, obj.size[1]);
    const d = Math.max(0.25, obj.size[2]);
    // Ignore tiny floor clutter under 15 cm tall or elevated overhead fixtures above 2.2 m head clearance
    if (h < 0.15) continue;
    if (obj.position[1] - h * 0.5 > 2.2) continue;
    const isRound = Math.abs(w - d) / Math.max(w, d) < 0.25;
    out.push({
      id: obj.id,
      kind: isRound ? 'circle' : 'box',
      x: obj.position[0],
      z: obj.position[2],
      radiusOrHalfX: isRound ? Math.max(w, d) * 0.52 : w * 0.52,
      halfZ: d * 0.52,
      height: h,
    });
  }
  return out;
}

/** Instantiate a live deterministic crowd simulation sized to the Argilla `Scene`'s real-metre extent. */
export function createArgillaSceneCrowd(scene: Scene, opts: ArgillaSceneCrowdOptions): PlajahCrowdSimulation {
  const obstacles = extractSceneCrowdObstacles(scene);
  const arenaRadiusM = Math.max(6.5, Math.min(40, (scene.extent || 10) * 0.72));
  return new PlajahCrowdSimulation({
    presetId: opts.presetId,
    count: opts.count,
    seed: opts.seed ?? 2026,
    arenaRadiusM,
    obstacles,
    heroClearRadiusM: 0,
    sampleSdf: opts.sampleSdf,
    maxHeroPromotions: 6,
  });
}

/**
 * Deterministic frame evaluator for Argilla Shot scrubbing & Fabula video export:
 * Steps cleanly from `t = 0` at fixed `1/30 s` increments using `seed` so any frame `t` is 100% reproducible.
 */
export function sampleArgillaSceneCrowdAtTime(
  scene: Scene,
  opts: ArgillaSceneCrowdOptions,
  targetTimeSec: number,
  fixedDt = 1 / 30,
): PlajahCrowdSimulation {
  const sim = createArgillaSceneCrowd(scene, opts);
  const steps = Math.max(0, Math.min(1800, Math.round(Math.max(0, targetTimeSec) / fixedDt)));
  let fired = false;
  for (let s = 0; s < steps; s++) {
    const t = s * fixedDt;
    if (opts.scriptedEvent && !fired && t >= opts.scriptedEvent.atSec) {
      sim.triggerWorldEvent(opts.scriptedEvent.kind, opts.scriptedEvent.x ?? 0, opts.scriptedEvent.z ?? 0);
      fired = true;
    }
    sim.step(fixedDt);
  }
  return sim;
}
