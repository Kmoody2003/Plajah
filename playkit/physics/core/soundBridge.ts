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

// ── Live `plajah_audio.wasm` Modal + Spatial Bridge (`modal.rs` + `spatial.rs`) ──────────────

export type AudioSpatialLayout = 'stereo' | 'quad' | 'surround51' | 'surround714' | 'ambisonicFoa';

export const AUDIO_LAYOUT_CODE: Record<AudioSpatialLayout, number> = {
  stereo: 0,
  quad: 1,
  surround51: 2,
  surround714: 3,
  ambisonicFoa: 4,
};

export const AUDIO_LAYOUT_CHANNELS: Record<AudioSpatialLayout, number> = {
  stereo: 2,
  quad: 4,
  surround51: 6,
  surround714: 12,
  ambisonicFoa: 4,
};

/** Minimal C-ABI surface of `rust/plajah-audio` (`plajah_audio.wasm`). */
export interface PlajahAudioWasmExports {
  memory: WebAssembly.Memory;
  pa_abi_version(): number;
  pa_create(sampleRate: number): number;
  pa_destroy(eng: number): void;
  pa_channels(eng: number): number;
  pa_out_ptr(eng: number, channel: number): number;
  pa_render(eng: number, frames: number): void;
  pa_note_on(eng: number, note: number, velocity: number, voiceId: number, frameOffset: number): void;
  pa_note_off(eng: number, voiceId: number): void;
  pa_all_notes_off(eng: number, hard: number): void;
  pa_set_param(eng: number, id: number, value: number): void;
  pa_set_position(eng: number, x: number, y: number, z: number): void;
  pa_set_layout(eng: number, layout: number): void;
  pa_active_voices?(eng: number): number;
}

// Exact parameter IDs from `rust/plajah-audio/src/params.rs`
const PA_MASTER_GAIN = 0;
const PA_OSC0_ENABLE = 100;
const PA_NOISE_LEVEL = 410;
const PA_NOISE_COLOR = 411;
const PA_FLT0_ENABLE = 500;
const PA_FLT0_TYPE = 501;
const PA_FLT0_MODE = 502;
const PA_FLT0_CUTOFF = 503;
const PA_FLT0_RES = 504;
const PA_FLT0_MIX = 508;
const PA_ENV0_ATTACK = 700;
const PA_ENV0_DECAY = 701;
const PA_ENV0_SUSTAIN = 702;
const PA_ENV0_RELEASE = 703;
const PA_MODAL_ENABLE = 1000;
const PA_MODAL_PARTIALS = 1001;
const PA_MODAL_INHARM = 1002;
const PA_MODAL_DECAY = 1004;
const PA_MODAL_MATERIAL = 1006;
const PA_MODAL_SWELL = 1012;
const PA_MODAL_MODE = 1015;
const PA_EXC_TYPE = 1100;
const PA_EXC_PRESSURE = 1101;
const PA_EXC_GRAIN = 1102;
const PA_EXC_TONE = 1103;
const PA_VEIL_SIZE = 1200;
const PA_VEIL_DECAY = 1201;
const PA_VEIL_MIX = 1207;

const PA_MAX_BLOCK = 512;

function hzToMidi(hz: number): number {
  const clamped = Math.max(24, Math.min(8000, hz));
  return 69 + 12 * Math.log2(clamped / 440);
}

function cutoffHzToNorm(hz: number): number {
  const clamped = Math.max(20, Math.min(20000, hz));
  return Math.max(0, Math.min(1, Math.log(clamped / 20) / Math.log(1000)));
}

function modalDecaySecToNorm(decaySec: number): number {
  const clamped = Math.max(0.2, Math.min(45, decaySec));
  return Math.cbrt((clamped - 0.2) / 44.8);
}

/** Instantiate `plajah_audio.wasm` synchronously from raw bytes (Node/workers/tests). */
export function loadPlajahAudioWasmSync(bytes: BufferSource): PlajahAudioWasmExports {
  const mod = new WebAssembly.Module(bytes);
  const inst = new WebAssembly.Instance(mod, {});
  return inst.exports as unknown as PlajahAudioWasmExports;
}

/** Instantiate `plajah_audio.wasm` asynchronously in browsers (via fetch) or Node (via fs). */
export async function loadPlajahAudioWasm(urlOrBytes?: string | BufferSource): Promise<PlajahAudioWasmExports> {
  if (urlOrBytes && typeof urlOrBytes !== 'string') {
    const { instance } = await WebAssembly.instantiate(urlOrBytes, {});
    return instance.exports as unknown as PlajahAudioWasmExports;
  }
  if (typeof fetch === 'function' && typeof location !== 'undefined' && !/^(file|node):/.test(location.href)) {
    const urls = typeof urlOrBytes === 'string'
      ? [urlOrBytes]
      : ['/audio/plajah_audio.wasm', '/services/melos/beats/engine/dsp/plajah_audio.wasm'];
    for (const u of urls) {
      try {
        const res = await fetch(u);
        if (res.ok) {
          const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
          return instance.exports as unknown as PlajahAudioWasmExports;
        }
      } catch {
        // try next url
      }
    }
  }
  throw new Error('Could not fetch plajah_audio.wasm; pass raw bytes to loadPlajahAudioWasmSync() in Node.');
}

interface PooledAudioVoice {
  eng: number;
  voiceId: number;
  worldPos: Vec3;
  active: boolean;
  isContinuous: boolean;
  lastGain: number;
}

/**
 * Real-time & offline physics-driven modal audio renderer wired directly to `plajah_audio.wasm`
 * (`rust/plajah-audio/src/modal.rs` + `spatial.rs`).
 *
 * Each ranked `ModalStrikeCommand` gets its own spatialized VELA modal voice with per-strike
 * material, fundamental frequency, decay, exciter roughness, acoustic low-pass occlusion, and
 * Veil early reflections; excess collapse contacts drive a dedicated pink-noise rumble engine.
 * Updating `setListenerPose()` immediately re-spatializes all ringing bodies for VR/MR head tracking.
 */
export class PhysicsModalAudioEngine {
  readonly sampleRate: number;
  readonly maxVoices: number;
  private readonly x: PlajahAudioWasmExports;
  private readonly voices: PooledAudioVoice[] = [];
  private readonly rumbleEng: number;
  private rumbleWorldPos: Vec3 = [0, 0, -2];
  private rumbleActive = false;
  private layout: AudioSpatialLayout;
  private listener: ListenerPose;
  private nextVoiceSlot = 0;
  private nextVoiceId = 1;
  private disposed = false;

  constructor(
    exports: PlajahAudioWasmExports,
    opts?: {
      sampleRate?: number;
      maxVoices?: number;
      layout?: AudioSpatialLayout;
      listener?: ListenerPose;
    },
  ) {
    this.x = exports;
    this.sampleRate = opts?.sampleRate ?? 48000;
    this.maxVoices = Math.max(2, Math.min(16, opts?.maxVoices ?? 8));
    this.layout = opts?.layout ?? 'stereo';
    this.listener = opts?.listener ?? { position: [0, 1.6, 0], forward: [0, 0, -1], up: [0, 1, 0] };

    const layoutCode = AUDIO_LAYOUT_CODE[this.layout];
    for (let i = 0; i < this.maxVoices; i++) {
      const eng = this.x.pa_create(this.sampleRate);
      this.configureModalDefaults(eng, layoutCode);
      this.voices.push({
        eng,
        voiceId: 0,
        worldPos: [0, 0, -1],
        active: false,
        isContinuous: false,
        lastGain: 0,
      });
    }

    this.rumbleEng = this.x.pa_create(this.sampleRate);
    this.configureRumbleDefaults(this.rumbleEng, layoutCode);
  }

  private configureModalDefaults(eng: number, layoutCode: number): void {
    const x = this.x;
    x.pa_set_layout(eng, layoutCode);
    x.pa_set_param(eng, PA_OSC0_ENABLE, 0);
    x.pa_set_param(eng, PA_NOISE_LEVEL, 0);
    x.pa_set_param(eng, PA_MODAL_ENABLE, 1);
    x.pa_set_param(eng, PA_MODAL_PARTIALS, 0.25); // 24 partials per physics voice
    x.pa_set_param(eng, PA_MODAL_INHARM, 0.08);
    x.pa_set_param(eng, PA_MODAL_SWELL, 0);
    x.pa_set_param(eng, PA_FLT0_ENABLE, 1);
    x.pa_set_param(eng, PA_FLT0_TYPE, 1); // SVF
    x.pa_set_param(eng, PA_FLT0_MODE, 0); // Low-pass
    x.pa_set_param(eng, PA_FLT0_RES, 0.08);
    x.pa_set_param(eng, PA_FLT0_MIX, 1);
    x.pa_set_param(eng, PA_ENV0_ATTACK, 0);
    x.pa_set_param(eng, PA_ENV0_DECAY, 0.45);
    x.pa_set_param(eng, PA_ENV0_SUSTAIN, 0.0);
    x.pa_set_param(eng, PA_ENV0_RELEASE, 0.28);
    x.pa_set_param(eng, PA_MASTER_GAIN, 0.8);
  }

  private configureRumbleDefaults(eng: number, layoutCode: number): void {
    const x = this.x;
    x.pa_set_layout(eng, layoutCode);
    x.pa_set_param(eng, PA_OSC0_ENABLE, 0);
    x.pa_set_param(eng, PA_MODAL_ENABLE, 0);
    x.pa_set_param(eng, PA_NOISE_LEVEL, 0.0);
    x.pa_set_param(eng, PA_NOISE_COLOR, 1.0); // Pink noise for deep collapse rumble
    x.pa_set_param(eng, PA_FLT0_ENABLE, 1);
    x.pa_set_param(eng, PA_FLT0_TYPE, 1);
    x.pa_set_param(eng, PA_FLT0_MODE, 0);
    x.pa_set_param(eng, PA_FLT0_CUTOFF, cutoffHzToNorm(420));
    x.pa_set_param(eng, PA_FLT0_RES, 0.15);
    x.pa_set_param(eng, PA_FLT0_MIX, 1);
    x.pa_set_param(eng, PA_ENV0_ATTACK, 0.05);
    x.pa_set_param(eng, PA_ENV0_DECAY, 0.3);
    x.pa_set_param(eng, PA_ENV0_SUSTAIN, 1.0);
    x.pa_set_param(eng, PA_ENV0_RELEASE, 0.22);
    x.pa_set_param(eng, PA_MASTER_GAIN, 0.75);
  }

  get channelCount(): number {
    return AUDIO_LAYOUT_CHANNELS[this.layout];
  }

  setLayout(layout: AudioSpatialLayout): void {
    this.layout = layout;
    const code = AUDIO_LAYOUT_CODE[layout];
    for (const v of this.voices) this.x.pa_set_layout(v.eng, code);
    this.x.pa_set_layout(this.rumbleEng, code);
  }

  /** Update head-tracked listener pose and re-spatialize every ringing voice immediately. */
  setListenerPose(listener: ListenerPose): void {
    this.listener = {
      position: [...listener.position],
      forward: [...listener.forward],
      up: [...listener.up],
    };
    for (const v of this.voices) {
      if (!v.active) continue;
      const lp = worldToListenerSpace(v.worldPos, this.listener);
      this.x.pa_set_position(v.eng, lp[0], lp[1], lp[2]);
    }
    if (this.rumbleActive) {
      const rp = worldToListenerSpace(this.rumbleWorldPos, this.listener);
      this.x.pa_set_position(this.rumbleEng, rp[0], rp[1], rp[2]);
    }
  }

  /** Trigger all ranked modal strikes & update the continuous collapse rumble bus for one physics frame. */
  triggerSoundFrame(frame: SoundFrameOutput, listener?: ListenerPose): number {
    if (this.disposed) return 0;
    if (listener) this.setListenerPose(listener);

    let triggered = 0;
    for (const s of frame.strikes) {
      if (s.gain < 0.004) continue;
      const slot = this.voices[this.nextVoiceSlot];
      this.nextVoiceSlot = (this.nextVoiceSlot + 1) % this.voices.length;
      const eng = slot.eng;
      const isScrape = s.kind === 'scrape' || s.kind === 'roll';

      if (slot.voiceId > 0) {
        this.x.pa_note_off(eng, slot.voiceId);
      }
      const vid = this.nextVoiceId++;
      slot.voiceId = vid;
      slot.worldPos = [...s.worldPosition];
      slot.active = true;
      slot.isContinuous = isScrape;
      slot.lastGain = s.gain;

      const lp = worldToListenerSpace(s.worldPosition, this.listener);
      this.x.pa_set_position(eng, lp[0], lp[1], lp[2]);
      this.x.pa_set_param(eng, PA_MODAL_MATERIAL, s.modalMaterialIndex);
      this.x.pa_set_param(eng, PA_MODAL_DECAY, modalDecaySecToNorm(s.decaySec));
      this.x.pa_set_param(eng, PA_MODAL_MODE, isScrape ? 2 : 0);
      this.x.pa_set_param(eng, PA_EXC_TYPE, isScrape ? 3 : 2);
      this.x.pa_set_param(eng, PA_EXC_PRESSURE, isScrape ? 0.65 : 0.92);
      this.x.pa_set_param(eng, PA_EXC_GRAIN, Math.max(0, Math.min(1, s.scrapeRoughness)));
      this.x.pa_set_param(eng, PA_EXC_TONE, Math.max(0.08, Math.min(1, s.lowpassHz / 16000)));
      this.x.pa_set_param(eng, PA_FLT0_CUTOFF, cutoffHzToNorm(s.lowpassHz));
      this.x.pa_set_param(eng, PA_ENV0_SUSTAIN, isScrape ? 0.5 : 0.0);
      this.x.pa_set_param(eng, PA_VEIL_SIZE, Math.max(0.05, Math.min(1, s.earlyReflectionDelayMs / 60)));
      this.x.pa_set_param(eng, PA_VEIL_DECAY, 0.25);
      this.x.pa_set_param(eng, PA_VEIL_MIX, Math.max(0, Math.min(0.55, s.earlyReflectionGain * 0.65)));
      this.x.pa_set_param(eng, PA_MASTER_GAIN, Math.max(0.02, Math.min(1, s.gain)));

      const velocity = Math.max(0.12, Math.min(1, Math.sqrt(s.gain)));
      this.x.pa_note_on(eng, hzToMidi(s.fundamentalHz), velocity, vid, 0);
      if (!isScrape) {
        // Release struck resonator gate cleanly so modal decay controls tail
        this.x.pa_note_off(eng, vid);
      }
      triggered++;
    }

    // Update continuous merged collapse rumble bus
    const r = frame.rumble;
    if (r.count > 0 && r.gain > 0.01) {
      this.rumbleWorldPos = [...r.centroid];
      const rp = worldToListenerSpace(this.rumbleWorldPos, this.listener);
      this.x.pa_set_position(this.rumbleEng, rp[0], rp[1], rp[2]);
      this.x.pa_set_param(this.rumbleEng, PA_NOISE_LEVEL, Math.max(0.05, Math.min(1, r.gain)));
      this.x.pa_set_param(this.rumbleEng, PA_FLT0_CUTOFF, cutoffHzToNorm(Math.min(1800, r.lowpassHz)));
      this.x.pa_set_param(this.rumbleEng, PA_MASTER_GAIN, Math.max(0.05, Math.min(1, r.gain)));
      if (!this.rumbleActive) {
        this.x.pa_note_on(this.rumbleEng, 36, 0.85, 999999, 0);
        this.rumbleActive = true;
      }
    } else if (this.rumbleActive) {
      this.x.pa_note_off(this.rumbleEng, 999999);
      this.x.pa_set_param(this.rumbleEng, PA_NOISE_LEVEL, 0);
      this.rumbleActive = false;
    }

    return triggered;
  }

  /** Render `frames` multi-channel PCM samples from all active modal voices + collapse rumble. */
  renderBlock(frames: number, outChannels?: Float32Array[]): Float32Array[] {
    const chCount = this.channelCount;
    const out = outChannels && outChannels.length >= chCount
      ? outChannels
      : Array.from({ length: chCount }, () => new Float32Array(frames));
    for (let c = 0; c < chCount; c++) out[c].fill(0, 0, frames);
    if (this.disposed || frames <= 0) return out;

    let offset = 0;
    while (offset < frames) {
      const chunk = Math.min(PA_MAX_BLOCK, frames - offset);
      for (const v of this.voices) {
        if (!v.active) continue;
        this.x.pa_render(v.eng, chunk);
        for (let c = 0; c < chCount; c++) {
          const ptr = this.x.pa_out_ptr(v.eng, c);
          const src = new Float32Array(this.x.memory.buffer, ptr, chunk);
          const dst = out[c];
          for (let i = 0; i < chunk; i++) dst[offset + i] += src[i];
        }
        if (this.x.pa_active_voices && this.x.pa_active_voices(v.eng) === 0) {
          v.active = false;
        }
      }
      if (this.rumbleActive || (this.x.pa_active_voices && this.x.pa_active_voices(this.rumbleEng) > 0)) {
        this.x.pa_render(this.rumbleEng, chunk);
        for (let c = 0; c < chCount; c++) {
          const ptr = this.x.pa_out_ptr(this.rumbleEng, c);
          const src = new Float32Array(this.x.memory.buffer, ptr, chunk);
          const dst = out[c];
          for (let i = 0; i < chunk; i++) dst[offset + i] += src[i];
        }
      }
      offset += chunk;
    }

    // Soft-clip limiter only when dense collapse polyphony approaches 0 dBFS
    for (let c = 0; c < chCount; c++) {
      const buf = out[c];
      for (let i = 0; i < frames; i++) {
        const s = buf[i];
        if (s > 0.98 || s < -0.98) buf[i] = Math.tanh(s);
      }
    }
    return out;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const v of this.voices) {
      this.x.pa_all_notes_off(v.eng, 1);
      this.x.pa_destroy(v.eng);
    }
    this.voices.length = 0;
    this.x.pa_all_notes_off(this.rumbleEng, 1);
    this.x.pa_destroy(this.rumbleEng);
  }
}

export type { PhysicsMaterialId };
