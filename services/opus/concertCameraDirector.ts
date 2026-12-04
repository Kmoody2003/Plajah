// Opus 8.4 — Real-Life Live Concert Broadcast Cinematography Director (`concertCameraDirector.ts`).
//
// Built directly on Plajah's calibrated `services/cameraRig/rig.ts` (`CameraSpec`, `mmToHfov`),
// directing authentic 11-camera PBS Great Performances / Digital Concert Hall coverage across all
// 12 indoor concert halls & outdoor amphitheaters:
//   • Clean live multi-camera Director Cuts between moving broadcast rigs (zero dizzy flying
//     through music stands!), paired with continuous crane, jib-arc, Steadicam dolly rail, and
//     telephoto tracking motion within every single shot!
//   • Phrase- & energy-aware broadcast pacing: long dignified 12–16 s glides on lyrical adagios,
//     crisp 7–10 s orchestral multi-cam coverage during dramatic tuttis, brass fanfares, and
//     concerto solo cadenzas!
//
// Pure TypeScript with zero DOM dependency so both `OrchestraHallStage3D` and headless unit tests
// share the exact same deterministic broadcast director.

import { mmToHfov, type CameraSpec, type Vec3 } from '../cameraRig/rig';
import { OPUS_RIGS } from './orchestraRigs';
import type { OpusRigId } from './types';

export type ConcertShotId =
  | 'auto'
  | 'orchestra-wide'
  | 'jib-crane-sweep'
  | 'dolly-track-front'
  | 'spotlight-focus'
  | 'piano-profile'
  | 'conductor-pov'
  | 'violin-bowing-rake'
  | 'brass-choir-risers'
  | 'wings-low'
  | 'balcony-vista'
  | 'audience-glide';

export type CameraMotionStyle =
  | 'ESTABLISHING'
  | 'JIB ARC'
  | 'DOLLY TRACK'
  | 'TELEPHOTO'
  | 'REVERSE'
  | 'PANORAMA';

export interface ConcertShotPreset {
  id: Exclude<ConcertShotId, 'auto'>;
  cameraNum: number;
  label: string;
  shortLabel: string;
  motionStyle: CameraMotionStyle;
  spec: CameraSpec;
  /** Broadcast dolly/jib/crane travel vector `[dx, dy, dz]` in metres over the course of the shot. */
  drift: Vec3;
  /** Subtle target pan vector `[dx, dy, dz]` synchronized with the camera move. */
  targetDrift?: Vec3;
  /** Motion angular rate (rad/s) — authentic slow broadcast camera mechanics. */
  driftRate: number;
  /** Minimum dignified hold duration (seconds) before Auto Director considers cutting. */
  minHoldSec: number;
}

export interface ConcertDirectorInput {
  /** Monotonic wall/playback time in seconds. */
  timeSec: number;
  /** Live normalized acoustic energy per orchestral chair (`0..1`). */
  chairLevels: Partial<Record<OpusRigId, number>>;
  /** Chairs currently sounding or present in this movement. */
  activeRigs: readonly OpusRigId[];
  /** Overall musical energy (`0..1`) from `OpusStreamEngine` telemetry. */
  dynamicEnergy: number;
  /** Whether the current score features a Concert Grand / keyboard soloist. */
  hasPiano?: boolean;
  /** Whether the current score features the SATB Concert Choir loft. */
  hasChoir?: boolean;
  /** True during post-work applause or live host introduction (prefers wide/balcony/audience shots). */
  inIntermission?: boolean;
  /** True when broadcasting from one of the 6 outdoor amphitheaters (gives sky/architecture vistas extra air). */
  isOutdoorVenue?: boolean;
}

export interface DirectedCameraState {
  shotId: Exclude<ConcertShotId, 'auto'>;
  cameraNum: number;
  shotLabel: string;
  motionStyle: CameraMotionStyle;
  /** True on the exact frame a live broadcast multi-cam cut occurred. */
  justCut: boolean;
  /** Leading orchestral chair currently highlighted by lighting & camera director. */
  focusRig: OpusRigId | null;
  focusRigLabel: string;
  /** Target world-space `[x, y, z]` of the lead chair/section on stage. */
  spotlightWorld: Vec3;
  /** Current calibrated camera specification ready for `place(camera, spec)` or damped lerping. */
  cameraSpec: CameraSpec;
  /** Current camera position `[x, y, z]`. */
  position: Vec3;
  /** Current camera look-at target `[x, y, z]`. */
  target: Vec3;
  /** Horizontal FOV in degrees. */
  hfovDeg: number;
  /** Seconds elapsed on the current directed shot. */
  shotElapsedSec: number;
}

/**
 * Convert an Opus acoustic chair's normalized `(stageX, stageDepth)` into concert-stage 3D world
 * coordinates in metres (stage center apron = `x: 0, z: 0`; rear shell = `z: -11.5 m`).
 */
export function chairToStageWorld(rigId: OpusRigId): Vec3 {
  const spec = OPUS_RIGS[rigId];
  const x = spec.stageX * 6.8;
  const z = -1.2 - spec.stageDepth * 9.2;
  let riserY = 0.85;
  if (rigId === 'symphonicChoir') riserY = 2.45;
  else if (spec.stageDepth > 0.72) riserY = 1.62;
  else if (spec.stageDepth > 0.48) riserY = 1.24;
  return [x, riserY, z];
}

/** Calibrated 11-Camera Live Symphonic Television Rig (metres, Y-up). */
export const CONCERT_SHOT_PRESETS: Record<Exclude<ConcertShotId, 'auto'>, ConcertShotPreset> = {
  'orchestra-wide': {
    id: 'orchestra-wide',
    cameraNum: 1,
    label: 'CAM 1 · 10th Row Master Establishing',
    shortLabel: 'Cam 1 · Master Wide',
    motionStyle: 'ESTABLISHING',
    spec: {
      id: 'orchestra-wide',
      name: '10th Row Master',
      position: [0.0, 3.15, 10.6],
      target: [0.0, 3.25, -7.2],
      hfovDeg: mmToHfov(28),
      follow: 'none',
    },
    drift: [0.95, 0.16, -0.55],
    targetDrift: [0.25, 0.15, 0.0],
    driftRate: 0.13,
    minHoldSec: 11.5,
  },
  'jib-crane-sweep': {
    id: 'jib-crane-sweep',
    cameraNum: 2,
    label: 'CAM 2 · Jimmy Jib Sweeping Arc',
    shortLabel: 'Cam 2 · Jimmy Jib Arc',
    motionStyle: 'JIB ARC',
    spec: {
      id: 'jib-crane-sweep',
      name: 'Jimmy Jib Sweeping Arc',
      position: [-6.4, 2.35, 4.6],
      target: [0.4, 2.55, -6.2],
      hfovDeg: mmToHfov(32),
      follow: 'none',
    },
    drift: [6.2, 2.35, -1.8],
    targetDrift: [-0.8, 0.75, -1.2],
    driftRate: 0.11,
    minHoldSec: 11.0,
  },
  'dolly-track-front': {
    id: 'dolly-track-front',
    cameraNum: 3,
    label: 'CAM 3 · Stage-Edge Steadicam Track',
    shortLabel: 'Cam 3 · Apron Dolly Rail',
    motionStyle: 'DOLLY TRACK',
    spec: {
      id: 'dolly-track-front',
      name: 'Stage-Edge Dolly Rail',
      position: [-4.6, 1.88, 1.45],
      target: [0.0, 1.78, -4.6],
      hfovDeg: mmToHfov(42),
      follow: 'none',
    },
    drift: [5.4, 0.06, 0.25],
    targetDrift: [1.6, 0.08, -0.4],
    driftRate: 0.12,
    minHoldSec: 10.0,
  },
  'spotlight-focus': {
    id: 'spotlight-focus',
    cameraNum: 4,
    label: 'CAM 4 · Soloist Telephoto Close-Up',
    shortLabel: 'Cam 4 · Soloist Telephoto',
    motionStyle: 'TELEPHOTO',
    spec: {
      id: 'spotlight-focus',
      name: 'Soloist Telephoto',
      position: [0.0, 2.45, 2.1],
      target: [0.0, 1.65, -5.2],
      hfovDeg: mmToHfov(66),
      follow: 'pan',
    },
    drift: [0.55, 0.08, 0.20],
    driftRate: 0.17,
    minHoldSec: 8.5,
  },
  'piano-profile': {
    id: 'piano-profile',
    cameraNum: 5,
    label: 'CAM 5 · Steinway 88-Key Pianist Close-Up',
    shortLabel: 'Cam 5 · Pianist Tight Shot',
    motionStyle: 'TELEPHOTO',
    spec: {
      id: 'piano-profile',
      name: 'Steinway 88-Key Pianist Tight Shot',
      // Exact Carnegie Hall treble-cheek camera position (`localX = -1.87 m, localZ = -0.48 m`
      // in piano frame — right off the treble end of the 88 keys!), framing BOTH hands depressing
      // the ivory & ebony keys, live engraved sheet music, Pianist's delighted face, golden harp
      // & open propped lid with ZERO rim/desk/violinist occlusion!
      position: [-1.85, 2.18, -0.92],
      target: [-1.32, 1.68, -2.68],
      hfovDeg: mmToHfov(44),
      follow: 'none',
    },
    drift: [0.22, 0.06, 0.14],
    targetDrift: [0.05, -0.02, 0.04],
    driftRate: 0.13,
    minHoldSec: 9.5,
  },
  'conductor-pov': {
    id: 'conductor-pov',
    cameraNum: 6,
    label: 'CAM 6 · Conductor Reverse Shot',
    shortLabel: 'Cam 6 · Conductor Reverse',
    motionStyle: 'REVERSE',
    spec: {
      id: 'conductor-pov',
      name: 'Conductor Reverse',
      position: [-1.15, 2.15, -5.85],
      target: [0.0, 2.18, -0.95],
      hfovDeg: mmToHfov(52),
      follow: 'none',
    },
    drift: [1.35, 0.12, 0.35],
    targetDrift: [0.0, 0.06, 0.0],
    driftRate: 0.14,
    minHoldSec: 8.0,
  },
  'violin-bowing-rake': {
    id: 'violin-bowing-rake',
    cameraNum: 7,
    label: 'CAM 7 · First Violin Bowing Rake',
    shortLabel: 'Cam 7 · Violin Rake',
    motionStyle: 'DOLLY TRACK',
    spec: {
      id: 'violin-bowing-rake',
      name: 'Violin Bowing Rake',
      position: [-6.9, 1.92, -0.55],
      target: [-1.8, 1.68, -4.4],
      hfovDeg: mmToHfov(64),
      follow: 'none',
    },
    drift: [0.45, 0.12, 1.15],
    targetDrift: [0.95, 0.08, -0.35],
    driftRate: 0.15,
    minHoldSec: 8.5,
  },
  'brass-choir-risers': {
    id: 'brass-choir-risers',
    cameraNum: 8,
    label: 'CAM 8 · Brass, Timpani & Choir Hero',
    shortLabel: 'Cam 8 · Brass & Timpani',
    motionStyle: 'JIB ARC',
    spec: {
      id: 'brass-choir-risers',
      name: 'Upper Risers Hero',
      position: [4.2, 3.35, 0.45],
      target: [-0.35, 2.65, -9.2],
      hfovDeg: mmToHfov(48),
      follow: 'none',
    },
    drift: [-1.65, 0.32, 0.45],
    targetDrift: [0.45, 0.15, 0.0],
    driftRate: 0.15,
    minHoldSec: 9.0,
  },
  'wings-low': {
    id: 'wings-low',
    cameraNum: 9,
    label: 'CAM 9 · Concertmaster Wings Profile',
    shortLabel: 'Cam 9 · Stage Wings',
    motionStyle: 'DOLLY TRACK',
    spec: {
      id: 'wings-low',
      name: 'Stage Wings Glide',
      position: [-7.5, 2.08, -1.95],
      target: [1.65, 2.25, -5.85],
      hfovDeg: mmToHfov(40),
      follow: 'none',
    },
    drift: [0.42, 0.20, 1.25],
    driftRate: 0.15,
    minHoldSec: 9.0,
  },
  'balcony-vista': {
    id: 'balcony-vista',
    cameraNum: 10,
    label: 'CAM 10 · Grand Balcony & Sky Panorama',
    shortLabel: 'Cam 10 · Balcony Panorama',
    motionStyle: 'PANORAMA',
    spec: {
      id: 'balcony-vista',
      name: 'Grand Balcony Panorama',
      position: [5.6, 7.7, 12.6],
      target: [0.0, 3.45, -7.8],
      hfovDeg: mmToHfov(24),
      follow: 'none',
    },
    drift: [-3.2, 0.25, 0.45],
    targetDrift: [0.0, 0.45, -0.8],
    driftRate: 0.10,
    minHoldSec: 12.5,
  },
  'audience-glide': {
    id: 'audience-glide',
    cameraNum: 11,
    label: 'CAM 11 · Parterre Audience Silhouette',
    shortLabel: 'Cam 11 · Audience Glide',
    motionStyle: 'DOLLY TRACK',
    spec: {
      id: 'audience-glide',
      name: 'Audience Silhouette Glide',
      position: [-4.8, 2.25, 13.4],
      target: [0.2, 3.15, -6.5],
      hfovDeg: mmToHfov(34),
      follow: 'none',
    },
    drift: [3.8, 0.18, -0.6],
    driftRate: 0.11,
    minHoldSec: 11.0,
  },
};

export const ALL_CONCERT_SHOTS: readonly ConcertShotPreset[] = [
  CONCERT_SHOT_PRESETS['orchestra-wide'],
  CONCERT_SHOT_PRESETS['jib-crane-sweep'],
  CONCERT_SHOT_PRESETS['dolly-track-front'],
  CONCERT_SHOT_PRESETS['spotlight-focus'],
  CONCERT_SHOT_PRESETS['piano-profile'],
  CONCERT_SHOT_PRESETS['conductor-pov'],
  CONCERT_SHOT_PRESETS['violin-bowing-rake'],
  CONCERT_SHOT_PRESETS['brass-choir-risers'],
  CONCERT_SHOT_PRESETS['wings-low'],
  CONCERT_SHOT_PRESETS['balcony-vista'],
  CONCERT_SHOT_PRESETS['audience-glide'],
];

/** Pick the strongest currently playing chair with smooth hysteresis so spotlights never jitter. */
export function pickLeadChair(
  chairLevels: Partial<Record<OpusRigId, number>>,
  activeRigs: readonly OpusRigId[],
  prevLead: OpusRigId | null,
): OpusRigId | null {
  let best: OpusRigId | null = null;
  let bestScore = 0.03;

  const entries = Object.entries(chairLevels) as Array<[OpusRigId, number | undefined]>;
  for (const [rig, raw] of entries) {
    if (!raw || raw <= 0.015 || !OPUS_RIGS[rig]) continue;
    let weight = 1.0;
    if (rig === 'concertGrand' || rig === 'fortepiano' || rig === 'harpsichord') weight = 1.30;
    else if (rig === 'violin1' || rig === 'cello' || rig === 'symphonicChoir') weight = 1.15;
    else if (rig === 'frenchHorn' || rig === 'trumpet' || rig === 'trombone' || rig === 'oboe' || rig === 'clarinet' || rig === 'flute') weight = 1.14;
    else if (rig === 'timpani' || rig === 'pedalHarp') weight = 1.18;
    else if (rig === 'stringOrchestra') weight = 0.72;
    if (rig === prevLead) weight *= 1.16;

    const s = raw * weight;
    if (s > bestScore) {
      bestScore = s;
      best = rig;
    }
  }

  if (best) return best;
  if (prevLead && activeRigs.includes(prevLead)) return prevLead;
  return activeRigs[0] ?? null;
}

export class ConcertCameraDirector {
  private mode: ConcertShotId = 'auto';
  private activeShot: Exclude<ConcertShotId, 'auto'> = 'orchestra-wide';
  private shotStartSec = 0;
  private shotCycleIdx = 0;
  private focusRig: OpusRigId | null = null;
  private pinnedRig: OpusRigId | null = null;
  private lastTimeSec = 0;
  private pendingCut = false;

  private curPos: Vec3 = [...CONCERT_SHOT_PRESETS['orchestra-wide'].spec.position];
  private curTarget: Vec3 = [...CONCERT_SHOT_PRESETS['orchestra-wide'].spec.target];
  private curHfov: number = CONCERT_SHOT_PRESETS['orchestra-wide'].spec.hfovDeg;
  private curSpot: Vec3 = [0, 1.3, -4.2];

  setMode(mode: ConcertShotId, nowSec = this.lastTimeSec): void {
    this.mode = mode;
    this.pinnedRig = null;
    if (mode !== 'auto') {
      if (this.activeShot !== mode) this.pendingCut = true;
      this.activeShot = mode;
      this.shotStartSec = nowSec;
    }
  }

  getMode(): ConcertShotId {
    return this.mode;
  }

  /** Lock Camera 4 telephoto and the follow-spot directly onto a user-clicked instrument chair! */
  focusOnChair(rigId: OpusRigId, nowSec = this.lastTimeSec): void {
    this.pinnedRig = rigId;
    this.focusRig = rigId;
    if (this.activeShot !== 'spotlight-focus') this.pendingCut = true;
    this.mode = 'spotlight-focus';
    this.activeShot = 'spotlight-focus';
    this.shotStartSec = nowSec;
  }

  /** Reset to automatic broadcast direction (called on new work start or venue switch). */
  resetToAuto(nowSec = this.lastTimeSec): void {
    this.mode = 'auto';
    this.pinnedRig = null;
    this.activeShot = 'orchestra-wide';
    this.shotStartSec = nowSec;
    this.shotCycleIdx = 0;
    this.pendingCut = true;
  }

  /**
   * Immediately cut to a hero opening camera (e.g. `piano-profile` for a piano prelude) while
   * staying in live `auto` Broadcast Director mode so cameras continue cutting across all 11 angles!
   */
  cueOpeningShot(shotId: Exclude<ConcertShotId, 'auto'>, nowSec = this.lastTimeSec): void {
    this.mode = 'auto';
    this.pinnedRig = null;
    this.activeShot = shotId;
    this.shotStartSec = nowSec;
    this.pendingCut = true;
  }

  update(input: ConcertDirectorInput): DirectedCameraState {
    const dt = Math.max(0.001, Math.min(0.25, input.timeSec - this.lastTimeSec || 0.016));
    this.lastTimeSec = input.timeSec;

    // 1. Track leading active instrument for follow-spot & soloist close-ups
    this.focusRig = this.pinnedRig ?? pickLeadChair(input.chairLevels, input.activeRigs, this.focusRig);
    const desiredSpot: Vec3 = this.focusRig ? chairToStageWorld(this.focusRig) : [0, 1.35, -4.6];

    // 2. Choose active camera angle when in Auto Director mode (real-life broadcast multi-cam cuts!)
    const presetNow = CONCERT_SHOT_PRESETS[this.activeShot];
    const elapsed = Math.max(0, input.timeSec - this.shotStartSec);
    let didCut = this.pendingCut;
    this.pendingCut = false;

    if (this.mode === 'auto') {
      if (input.inIntermission) {
        if (this.activeShot !== 'audience-glide' && this.activeShot !== 'balcony-vista' && this.activeShot !== 'orchestra-wide') {
          this.activeShot = 'audience-glide';
          this.shotStartSec = input.timeSec;
          didCut = true;
        }
      } else {
        // Authentic live broadcast pacing: dignified 9–11 s glides on hushed passages, brisk 6–8 s cuts on climaxes
        const holdTarget = presetNow.minHoldSec * (0.98 - 0.34 * Math.min(1, input.dynamicEnergy));
        if (elapsed >= holdTarget) {
          const nextShot = this.chooseNextAutoShot(input);
          if (nextShot !== this.activeShot) {
            this.activeShot = nextShot;
            this.shotStartSec = input.timeSec;
            didCut = true;
          }
        }
      }
    }

    // 3. Compute calibrated camera pose with authentic continuous crane / jib / dolly motion!
    const preset = CONCERT_SHOT_PRESETS[this.activeShot];
    const shotAge = Math.max(0, input.timeSec - this.shotStartSec);
    // Smooth eased progression (`0 -> 1` gentle S-curve over the hold, oscillating seamlessly on long locks)
    const u = 0.5 - 0.5 * Math.cos(Math.min(Math.PI, shotAge * preset.driftRate * 2.2));
    const sway = Math.sin(shotAge * preset.driftRate);
    const td = preset.targetDrift ?? [0, 0, 0];

    let desPos: Vec3 = [
      preset.spec.position[0] + (preset.motionStyle === 'JIB ARC' || preset.motionStyle === 'DOLLY TRACK' ? u * preset.drift[0] : sway * preset.drift[0]),
      preset.spec.position[1] + (preset.motionStyle === 'JIB ARC' ? Math.sin(u * Math.PI) * preset.drift[1] : Math.sin(shotAge * preset.driftRate * 0.7) * preset.drift[1]),
      preset.spec.position[2] + (preset.motionStyle === 'JIB ARC' ? u * preset.drift[2] : (Math.cos(shotAge * preset.driftRate * 0.6) - 1) * 0.5 * preset.drift[2]),
    ];
    let desTgt: Vec3 = [
      preset.spec.target[0] + u * td[0],
      preset.spec.target[1] + u * td[1],
      preset.spec.target[2] + u * td[2],
    ];
    let desHfov = preset.spec.hfovDeg;

    if (this.activeShot === 'spotlight-focus' && this.focusRig) {
      const [sx, sy, sz] = desiredSpot;
      const sideSign = sx >= 0 ? -1 : 1;
      desPos = [
        sx + sideSign * 2.25 + Math.sin(shotAge * 0.22) * 0.42,
        sy + 1.48 + Math.sin(shotAge * 0.16) * 0.09,
        Math.min(4.4, sz + 4.35),
      ];
      desTgt = [sx * 0.92, sy + 0.82, sz - 0.35];
      desHfov = mmToHfov(this.focusRig === 'concertGrand' ? 62 : 66);
    }

    // 4. Live Multi-Camera Cut vs. Smooth Within-Shot Dolly & Follow-Spot Tracking!
    const spotSmooth = 1 - Math.exp(-dt * 4.2);
    if (didCut) {
      // Crisp broadcast director cut straight onto the new camera's live moving feed!
      this.curPos = [...desPos];
      this.curTarget = [...desTgt];
      this.curHfov = desHfov;
    } else {
      const camSmooth = 1 - Math.exp(-dt * 2.6);
      for (let i = 0; i < 3; i++) {
        this.curPos[i] += (desPos[i] - this.curPos[i]) * camSmooth;
        this.curTarget[i] += (desTgt[i] - this.curTarget[i]) * camSmooth;
      }
      this.curHfov += (desHfov - this.curHfov) * camSmooth;
    }
    for (let i = 0; i < 3; i++) {
      this.curSpot[i] += (desiredSpot[i] - this.curSpot[i]) * spotSmooth;
    }

    const rigSpec = this.focusRig ? OPUS_RIGS[this.focusRig] : null;
    return {
      shotId: this.activeShot,
      cameraNum: preset.cameraNum,
      shotLabel: preset.label,
      motionStyle: preset.motionStyle,
      justCut: didCut,
      focusRig: this.focusRig,
      focusRigLabel: rigSpec ? rigSpec.name.replace(/\s*\([^)]*\)\s*/g, '') : 'Full Orchestra',
      spotlightWorld: [...this.curSpot] as Vec3,
      cameraSpec: {
        ...preset.spec,
        position: [...this.curPos] as Vec3,
        target: [...this.curTarget] as Vec3,
        hfovDeg: this.curHfov,
      },
      position: [...this.curPos] as Vec3,
      target: [...this.curTarget] as Vec3,
      hfovDeg: this.curHfov,
      shotElapsedSec: shotAge,
    };
  }

  private chooseNextAutoShot(input: ConcertDirectorInput): Exclude<ConcertShotId, 'auto'> {
    this.shotCycleIdx++;
    const lead = this.focusRig;
    const isPianoLead = lead === 'concertGrand' || lead === 'fortepiano' || lead === 'harpsichord';
    const isViolinLead = lead === 'violin1' || lead === 'violin2' || lead === 'viola';
    const isRearLead = lead !== null && (
      OPUS_RIGS[lead].section === 'Brass' ||
      OPUS_RIGS[lead].section === 'Percussion' ||
      OPUS_RIGS[lead].section === 'Chorus'
    );

    // Every 4th cut returns to an iconic hall / outdoor-sky establishing shot or Jimmy Jib arc!
    if (this.shotCycleIdx % 4 === 0) {
      if (input.isOutdoorVenue && this.activeShot !== 'balcony-vista') return 'balcony-vista';
      return this.activeShot === 'orchestra-wide' ? 'jib-crane-sweep' : 'orchestra-wide';
    }
    // Piano showcase: alternate hero Pianist Tight Shot with crane, dolly, wings & wide hall perspectives!
    if (isPianoLead && this.shotCycleIdx % 3 === 1 && this.activeShot !== 'piano-profile') {
      return 'piano-profile';
    }
    if ((isRearLead || (input.hasChoir && input.dynamicEnergy > 0.55)) && this.shotCycleIdx % 2 === 1 && this.activeShot !== 'brass-choir-risers') {
      return 'brass-choir-risers';
    }
    if (isViolinLead && this.shotCycleIdx % 3 === 1 && this.activeShot !== 'violin-bowing-rake') {
      return 'violin-bowing-rake';
    }

    const rotation: Array<Exclude<ConcertShotId, 'auto'>> = isPianoLead
      ? [
          'jib-crane-sweep',
          'piano-profile',
          'dolly-track-front',
          'wings-low',
          'balcony-vista',
          'piano-profile',
          'orchestra-wide',
          'audience-glide',
        ]
      : [
          'jib-crane-sweep',
          'spotlight-focus',
          'dolly-track-front',
          'conductor-pov',
          input.hasPiano ? 'piano-profile' : 'violin-bowing-rake',
          'balcony-vista',
          'brass-choir-risers',
          'wings-low',
          'audience-glide',
          'orchestra-wide',
        ];
    const next = rotation[this.shotCycleIdx % rotation.length];
    return next === this.activeShot ? rotation[(this.shotCycleIdx + 1) % rotation.length] : next;
  }
}
