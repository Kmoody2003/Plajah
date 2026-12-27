// playkit/physics/core/soundBridge.ts
//
// Step 3: Physics-to-Sound Bridge & Acoustic Room Path Tracer.
// - Translates ranked `ContactEvent[]` into modal synthesis strikes matching
//   `rust/plajah-audio/src/modal.rs` and spatial positions matching `spatial.rs` (+X right, +Y up, -Z front).
// - Merges excess collapse contacts into a continuous rumble bus signal.
// - Computes sound paths through the physics world's shapes: direct line-of-sight, wall muffling/transmission,
//   diffraction around openings/edges, and first-order reflections. When a wall breaks/falls, transmission opens up.

import { rankCollapseContacts, type ContactEvent, type ContactKind, type RumbleSummary } from './contacts';
import {
  getMaterialRecord,
  MODAL_MATERIAL_CODE,
  type ModalMaterialKind,
  type PhysicsMaterialId,
} from './materials';
import type { CorePhysicsWorldLike, Vec3 } from './solverTs';

export interface ListenerPose {
  position: Vec3;
  /** Unit forward vector (Web Audio / `spatial.rs` convention: default [0, 0, -1]). */
  forward: Vec3;
  /** Unit up vector (default [0, 1, 0]). */
  up: Vec3;
}

export interface ModalStrikeCommand {
  kind: ContactKind;
  modalMaterial: ModalMaterialKind;
  modalMaterialIndex: number;
  fundamentalHz: number;
  decaySec: number;
  scrapeRoughness: number;
  /** Normalized strike gain [0..1] after acoustic path attenuation. */
  gain: number;
  /** Low-pass cutoff Hz (20000 = unobstructed direct path, lower = muffled through walls). */
  lowpassHz: number;
  /** Source position in listener-local space (+X right, +Y up, -Z front) for `spatial.rs`. */
  localPosition: Vec3;
  worldPosition: Vec3;
  earlyReflectionGain: number;
  earlyReflectionDelayMs: number;
}

export interface SoundFrameOutput {
  strikes: ModalStrikeCommand[];
  rumble: RumbleSummary & { gain: number; localCentroid: Vec3; lowpassHz: number };
}

export interface AcousticPathResult {
  /** Direct / transmitted gain factor [0..1] (0 = completely blocked, 1 = clear LOS). */
  transmissionGain: number;
  /** Low-pass filter cutoff Hz reflecting wall muffling (20000 Hz open, ~450-3500 Hz behind masonry). */
  lowpassHz: number;
  /** Number of wall barriers crossed along the direct ray. */
  occluderCount: number;
  /** Diffraction gain around wall edges when direct path is blocked. */
  diffractionGain: number;
  /** Combined first-order wall reflection gain & average delay in milliseconds. */
  earlyReflectionGain: number;
  earlyReflectionDelayMs: number;
}

function sub(a: Vec3, b: Vec3): Vec3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dot(a: Vec3, b: Vec3): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(v: Vec3, fb: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-6 ? [v[0] / l, v[1] / l, v[2] / l] : fb;
}

/** Transform world point into head-tracked listener space (+X right, +Y up, -Z front). */
export function worldToListenerSpace(worldPoint: Vec3, listener: ListenerPose): Vec3 {
  const fwd = norm(listener.forward, [0, 0, -1]);
  const up0 = norm(listener.up, [0, 1, 0]);
  const right = norm(cross(fwd, up0), [1, 0, 0]);
  const up = cross(right, fwd);
  const rel = sub(worldPoint, listener.position);
  return [dot(rel, right), dot(rel, up), -dot(rel, fwd)];
}

/**
 * Trace direct occlusion/transmission, around-corner diffraction probes, and first-order reflections
 * through the live physics world. A wall that falls immediately disappears from the ray path.
 */
export function traceAcousticPath(
  world: CorePhysicsWorldLike,
  source: Vec3,
  listenerPos: Vec3,
): AcousticPathResult {
  const delta = sub(listenerPos, source);
  const dist = Math.hypot(delta[0], delta[1], delta[2]);
  if (dist < 0.05) {
    return {
      transmissionGain: 1,
      lowpassHz: 20000,
      occluderCount: 0,
      diffractionGain: 0,
      earlyReflectionGain: 0,
      earlyReflectionDelayMs: 0,
    };
  }

  const dir: Vec3 = [delta[0] / dist, delta[1] / dist, delta[2] / dist];
  // Step along ray up to 4 walls to accumulate material transmission & muffling
  let cur: Vec3 = [source[0] + dir[0] * 0.08, source[1] + dir[1] * 0.08, source[2] + dir[2] * 0.08];
  let remaining = dist - 0.16;
  let transmissionGain = 1.0;
  let lowpassHz = 20000;
  let occluderCount = 0;

  for (let step = 0; step < 4 && remaining > 0.1; step++) {
    const hit = world.raycast(cur, dir, remaining);
    if (!hit) break;
    occluderCount++;
    const mat = getMaterialRecord(hit.materialId);
    const trans = Math.max(0.03, mat.sound.transmission);
    transmissionGain *= trans;
    lowpassHz = Math.min(lowpassHz, 450 + trans * 9500);
    const advance = hit.distance + 0.12;
    cur = [cur[0] + dir[0] * advance, cur[1] + dir[1] * advance, cur[2] + dir[2] * advance];
    remaining -= advance;
  }

  // Diffraction probes around left/right/top offsets when direct path is occluded
  let diffractionGain = 0;
  if (occluderCount > 0) {
    const right = norm(cross(dir, [0, 1, 0]), [1, 0, 0]);
    const offsets: Vec3[] = [
      [right[0] * 2.2, 0.5, right[2] * 2.2],
      [-right[0] * 2.2, 0.5, -right[2] * 2.2],
      [0, 2.5, 0],
    ];
    for (const off of offsets) {
      const mid: Vec3 = [
        0.5 * (source[0] + listenerPos[0]) + off[0],
        0.5 * (source[1] + listenerPos[1]) + off[1],
        0.5 * (source[2] + listenerPos[2]) + off[2],
      ];
      const leg1 = sub(mid, source), d1 = Math.hypot(leg1[0], leg1[1], leg1[2]);
      const leg2 = sub(listenerPos, mid), d2 = Math.hypot(leg2[0], leg2[1], leg2[2]);
      const h1 = d1 > 0.15 ? world.raycast([source[0] + leg1[0] / d1 * 0.08, source[1] + leg1[1] / d1 * 0.08, source[2] + leg1[2] / d1 * 0.08], leg1, d1 - 0.12) : null;
      const h2 = d2 > 0.15 ? world.raycast(mid, leg2, d2 - 0.12) : null;
      if (!h1 && !h2) {
        const extraDist = Math.max(0, d1 + d2 - dist);
        diffractionGain = Math.max(diffractionGain, 0.42 / (1 + extraDist * 0.4));
      }
    }
  }

  // First-order reflections along 6 cardinal room directions from the source
  const probeDirs: Vec3[] = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ];
  let reflGainSum = 0;
  let reflDelayWeighted = 0;
  for (const pd of probeDirs) {
    const wallHit = world.raycast(source, pd, 25);
    if (!wallHit || wallHit.distance < 0.2) continue;
    const mat = getMaterialRecord(wallHit.materialId);
    const toListener = sub(listenerPos, wallHit.point);
    const d2 = Math.hypot(toListener[0], toListener[1], toListener[2]);
    if (d2 < 0.15 || d2 > 30) continue;
    const pathLen = wallHit.distance + d2;
    const rg = (mat.sound.reflection * (1 - mat.sound.absorption)) / (1 + 0.18 * pathLen);
    reflGainSum += rg;
    reflDelayWeighted += (pathLen / 343) * 1000 * rg;
  }

  const earlyReflectionGain = Math.min(0.85, reflGainSum / 6);
  const earlyReflectionDelayMs = reflGainSum > 1e-5 ? reflDelayWeighted / reflGainSum : 0;

  return {
    transmissionGain,
    lowpassHz: occluderCount === 0 ? 20000 : Math.max(lowpassHz, diffractionGain > 0 ? 1800 : lowpassHz),
    occluderCount,
    diffractionGain,
    earlyReflectionGain,
    earlyReflectionDelayMs,
  };
}

/**
 * Convert a step's physics `ContactEvent[]` into ranked modal voice commands + rumble bus,
 * incorporating live room acoustics and head-tracked listener orientation.
 */
export function buildSoundFrameFromContacts(
  world: CorePhysicsWorldLike,
  events: readonly ContactEvent[],
  listener: ListenerPose,
  opts?: { maxVoices?: number; tracePaths?: boolean },
): SoundFrameOutput {
  const maxVoices = opts?.maxVoices ?? 12;
  const tracePaths = opts?.tracePaths ?? true;
  const ranked = rankCollapseContacts(events, listener.position, maxVoices);

  const strikes: ModalStrikeCommand[] = ranked.individual.map((ev) => {
    const matA = getMaterialRecord(ev.matA);
    const matB = getMaterialRecord(ev.matB);
    const primary = matA.sound.ringDecay >= matB.sound.ringDecay ? matA : matB;
    const dist = Math.hypot(
      ev.point[0] - listener.position[0],
      ev.point[1] - listener.position[1],
      ev.point[2] - listener.position[2],
    );
    const distAtten = 1 / (1 + 0.25 * Math.max(0, dist - 1));
    const path = tracePaths
      ? traceAcousticPath(world, ev.point, listener.position)
      : { transmissionGain: 1, lowpassHz: 20000, occluderCount: 0, diffractionGain: 0, earlyReflectionGain: 0, earlyReflectionDelayMs: 0 };

    const acousticFactor = Math.min(1, path.transmissionGain + path.diffractionGain);
    const rawGain = Math.min(1, Math.sqrt(Math.max(0, ev.energy)) * 0.08);
    const fundamentalHz = Math.max(65, Math.min(2800, 260 * primary.sound.pitchScale * (ev.kind === 'break' ? 1.25 : 1.0)));

    return {
      kind: ev.kind,
      modalMaterial: primary.sound.modalMaterial,
      modalMaterialIndex: MODAL_MATERIAL_CODE[primary.sound.modalMaterial],
      fundamentalHz,
      decaySec: primary.sound.ringDecay,
      scrapeRoughness: primary.sound.scrapeRoughness,
      gain: rawGain * distAtten * acousticFactor,
      lowpassHz: path.lowpassHz,
      localPosition: worldToListenerSpace(ev.point, listener),
      worldPosition: ev.point,
      earlyReflectionGain: path.earlyReflectionGain,
      earlyReflectionDelayMs: path.earlyReflectionDelayMs,
    };
  });

  const r = ranked.rumble;
  const rPath = r.count > 0 && tracePaths
    ? traceAcousticPath(world, r.centroid, listener.position)
    : { transmissionGain: 1, lowpassHz: 6000, occluderCount: 0, diffractionGain: 0, earlyReflectionGain: 0, earlyReflectionDelayMs: 0 };
  const rGain = r.count > 0
    ? Math.min(1, Math.sqrt(r.totalEnergy) * 0.025) * Math.min(1, rPath.transmissionGain + rPath.diffractionGain)
    : 0;

  return {
    strikes,
    rumble: {
      ...r,
      gain: rGain,
      localCentroid: worldToListenerSpace(r.centroid, listener),
      lowpassHz: Math.min(3500, rPath.lowpassHz),
    },
  };
}

export type { PhysicsMaterialId };
