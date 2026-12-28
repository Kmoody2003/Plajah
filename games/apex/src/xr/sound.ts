import type { Camera } from 'three/webgpu';
import {
  createXrAudioListenerSync,
  type XrAudioListenerSync,
} from '../../../../playkit/xr/audio';
import type { XrHapticsController, XrHapticTarget } from '../../../../playkit/xr/haptics';
import type { XrInputFrame } from '../../../../playkit/xr/input';
import { InCarEngineSynth } from '../inCarEngineAudio';
import type { CarSpec } from '../manufacturers';
import type { CarState } from '../physics';
import { RoadHaptics, type HapticSurface, type WheelSample } from '../roadHaptics';
import type { CourseHeightField } from './course';

export interface ApexVrAudioAndHaptics {
  readonly audioContext: AudioContext | null;
  readonly unlocked: boolean;
  /** Unlock Web Audio on first user gesture (e.g. clicking Enter VR or Drive). */
  unlock: () => Promise<void>;
  /** Immediately mute on pause / visible-blurred / hidden (Rule 3). */
  setMuted: (muted: boolean) => void;
  /** Per-frame update of engine, tyres, cabin wind, spatial head listener, and wheel haptics. */
  update: (options: {
    dtSec: number;
    camera: Camera;
    carState: CarState;
    spec: CarSpec;
    throttle: number;
    drivingActive: boolean;
    paused: boolean;
    course: CourseHeightField | null;
    input: XrInputFrame;
    haptics: XrHapticsController;
    wheelGrabHand: XrHapticTarget | null;
  }) => void;
  dispose: () => void;
}

function makeNoiseBuffer(ctx: AudioContext, seconds = 2.0): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 1337;
  for (let i = 0; i < len; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 1073741824) - 1;
  }
  return buf;
}

/**
 * Spatial cabin audio + road haptics for Apex VR:
 * - Real Apex `InCarEngineAudio` locked 1:1 to CarState RPM/gear/boost
 * - Tyre scrub & drift squeal driven by wheelSlip & isDrifting
 * - Speed-reactive cabin wind rush (for true VR sense of speed without FOV kick!)
 * - Real Apex `RoadHaptics` routed directly to whichever hand(s) hold the steering wheel
 * - Automatic Rule 3 mute on pause / visible-blurred / hidden.
 */
export function createApexVrAudioAndHaptics(): ApexVrAudioAndHaptics {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let listenerSync: XrAudioListenerSync | null = null;
  let engineAudio: InCarEngineSynth | null = null;
  let windGain: GainNode | null = null;
  let windFilter: BiquadFilterNode | null = null;
  let tyreGain: GainNode | null = null;
  let tyreFilter: BiquadFilterNode | null = null;
  let muted = false;
  let unlocked = false;

  const roadHaptics = new RoadHaptics();

  const ensureGraph = () => {
    if (ctx || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.72;
    masterGain.connect(ctx.destination);

    listenerSync = createXrAudioListenerSync(ctx);
    const noiseBuf = makeNoiseBuffer(ctx, 2.0);
    engineAudio = new InCarEngineSynth(ctx, masterGain, noiseBuf);
    void engineAudio.preloadBank('sc_v8_blower');

    // Speed-reactive cabin wind rush
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 0.7;
    windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    windSrc.connect(windFilter).connect(windGain).connect(masterGain);
    windSrc.start();

    // Tyre scrub / corner squeal
    const tyreSrc = ctx.createBufferSource();
    tyreSrc.buffer = noiseBuf;
    tyreSrc.loop = true;
    tyreFilter = ctx.createBiquadFilter();
    tyreFilter.type = 'bandpass';
    tyreFilter.frequency.value = 1150;
    tyreFilter.Q.value = 4.2;
    tyreGain = ctx.createGain();
    tyreGain.gain.value = 0.0001;
    tyreSrc.connect(tyreFilter).connect(tyreGain).connect(masterGain);
    tyreSrc.start();
  };

  return {
    get audioContext() {
      return ctx;
    },
    get unlocked() {
      return unlocked;
    },
    async unlock() {
      ensureGraph();
      if (!ctx) return;
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        unlocked = ctx.state === 'running';
      } catch {
        // user gesture may still be pending
      }
    },
    setMuted(nextMuted) {
      muted = nextMuted;
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.72, ctx.currentTime, 0.04);
      }
      if (muted) {
        engineAudio?.setMuted(true);
      }
    },
    update({
      dtSec,
      camera,
      carState,
      spec,
      throttle,
      drivingActive,
      paused,
      course,
      input,
      haptics,
      wheelGrabHand,
    }) {
      if (ctx && listenerSync) {
        listenerSync.sync(camera);
      }

      const silent = muted || paused || !drivingActive;
      if (ctx && masterGain) {
        if (silent) {
          engineAudio?.setMuted(true);
          windGain?.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04);
          tyreGain?.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04);
        } else if (ctx.state === 'running') {
          const now = ctx.currentTime;
          if (spec.engine.aspiration === 'Electric') {
            engineAudio?.updateEv(carState, spec, throttle);
          } else {
            engineAudio?.update(
              carState,
              spec,
              throttle,
              spec.engine.soundBank ?? 'sc_v8_blower',
              dtSec,
            );
          }

          // Cabin wind scales smoothly with speed^1.6
          const spd = Math.abs(carState.speedMps);
          const wind01 = Math.min(1, Math.pow(spd / 72, 1.55));
          windFilter?.frequency.setTargetAtTime(220 + wind01 * 920, now, 0.06);
          windGain?.gain.setTargetAtTime(0.0001 + wind01 * 0.14, now, 0.06);

          // Tyre slip / lateral scrub squeal
          const maxSlip = Math.max(
            carState.wheelSlip[0],
            carState.wheelSlip[1],
            carState.wheelSlip[2],
            carState.wheelSlip[3],
          );
          const slip01 =
            spd > 4
              ? Math.max(0, Math.min(1, (maxSlip - 0.14) * 1.9 + (carState.isDrifting ? 0.35 : 0)))
              : 0;
          tyreFilter?.frequency.setTargetAtTime(980 + slip01 * 520, now, 0.04);
          tyreGain?.gain.setTargetAtTime(0.0001 + slip01 * 0.12, now, 0.04);
        }
      }

      // Road haptics (kerb hits, gravel rumble, landings) routed to hand(s) holding wheel
      if (!silent && course) {
        const sinY = Math.sin(carState.yaw);
        const cosY = Math.cos(carState.yaw);
        const hw = spec.trackWidth * 0.5;
        const hl = spec.wheelbase * 0.5;
        const corners: Array<[number, number]> = [
          [hw, hl],
          [-hw, hl],
          [hw, -hl],
          [-hw, -hl],
        ];
        const samples: WheelSample[] = corners.map(([lx, lz]) => {
          const wx = carState.pos.x + cosY * lx + sinY * lz;
          const wz = carState.pos.z - sinY * lx + cosY * lz;
          const g = course.sample(wx, wz);
          const surf: HapticSurface =
            g.surface === 'asphalt' ||
            g.surface === 'gravel' ||
            g.surface === 'grass' ||
            g.surface === 'sand'
              ? g.surface
              : 'asphalt';
          return { y: g.y, surf };
        });

        const rumble = roadHaptics.step(
          dtSec,
          samples,
          carState.speedMps,
          carState.isAirborne,
          false,
        );
        if (rumble) {
          const strength = Math.max(rumble.strong, rumble.weak * 0.65);
          const target: XrHapticTarget = wheelGrabHand ?? 'both';
          haptics.pulse(input, target, strength, rumble.ms);
        }
      }
    },
    dispose() {
      if (ctx) {
        void ctx.close();
        ctx = null;
      }
    },
  };
}
