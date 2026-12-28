import type { XrHandSide, XrInputFrame } from './input';

export type XrHapticTarget = XrHandSide | 'both';
export type XrUiSoundKind = 'hover' | 'press' | 'release' | 'confirm';

interface HapticActuatorLike {
  pulse?: (value: number, duration: number) => Promise<boolean> | void;
  playEffect?: (
    type: string,
    params: {
      duration: number;
      strongMagnitude?: number;
      weakMagnitude?: number;
    },
  ) => Promise<string> | void;
}

export interface XrHapticsController {
  intensity: number;
  /** Pulse XR controller actuator(s) or gamepad rumble. Does nothing quietly if unsupported. */
  pulse: (
    input: XrInputFrame | null,
    target: XrHapticTarget,
    strength: number,
    durationMs: number,
  ) => void;
  /** Play a crisp UI interaction tone (hover, press, release, confirm) if AudioContext is unlocked. */
  playUiTone: (kind: XrUiSoundKind) => void;
  setAudioContext: (ctx: AudioContext | null) => void;
  setMuted: (muted: boolean) => void;
}

export function createXrHapticsController(initialIntensity = 1.0): XrHapticsController {
  let intensity = Math.max(0, Math.min(1.5, initialIntensity));
  let audioCtx: AudioContext | null = null;
  let muted = false;
  let lastLeftMs = 0;
  let lastRightMs = 0;
  let lastPadMs = 0;

  const pulseSource = (src: XRInputSource | null, value: number, durationMs: number) => {
    if (!src?.gamepad) return;
    const gp = src.gamepad as Gamepad & {
      hapticActuators?: ArrayLike<HapticActuatorLike>;
      vibrationActuator?: HapticActuatorLike;
    };
    const v = Math.max(0, Math.min(1, value));
    const ms = Math.max(8, Math.min(400, durationMs));

    const first = gp.hapticActuators?.[0];
    if (first && typeof first.pulse === 'function') {
      try {
        void first.pulse(v, ms);
      } catch {
        // unsupported on this runtime
      }
      return;
    }
    if (gp.vibrationActuator && typeof gp.vibrationActuator.playEffect === 'function') {
      try {
        void gp.vibrationActuator.playEffect('dual-rumble', {
          duration: ms,
          strongMagnitude: v,
          weakMagnitude: v * 0.75,
        });
      } catch {
        // ignore unsupported vibration effect
      }
    }
  };

  const pulseStandardGamepad = (value: number, durationMs: number) => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i] as (Gamepad & { vibrationActuator?: HapticActuatorLike }) | null;
      if (p?.connected && p.vibrationActuator?.playEffect) {
        try {
          void p.vibrationActuator.playEffect('dual-rumble', {
            duration: Math.max(12, Math.min(350, durationMs)),
            strongMagnitude: Math.max(0, Math.min(1, value)),
            weakMagnitude: Math.max(0, Math.min(1, value * 0.8)),
          });
        } catch {
          // ignore
        }
        return;
      }
    }
  };

  return {
    get intensity() {
      return intensity;
    },
    set intensity(v: number) {
      intensity = Math.max(0, Math.min(1.5, Number.isFinite(v) ? v : 1));
    },
    setAudioContext(ctx) {
      audioCtx = ctx;
    },
    setMuted(m) {
      muted = m;
    },
    pulse(input, target, strength, durationMs) {
      if (muted || intensity <= 0.01) return;
      const scaled = Math.max(0, Math.min(1, strength * intensity));
      if (scaled < 0.02) return;

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      let sentToXr = false;

      if (input) {
        if ((target === 'left' || target === 'both') && input.left.inputSource) {
          if (now - lastLeftMs >= 24) {
            lastLeftMs = now;
            pulseSource(input.left.inputSource, scaled, durationMs);
          }
          sentToXr = true;
        }
        if ((target === 'right' || target === 'both') && input.right.inputSource) {
          if (now - lastRightMs >= 24) {
            lastRightMs = now;
            pulseSource(input.right.inputSource, scaled, durationMs);
          }
          sentToXr = true;
        }
      }

      if (!sentToXr && input?.gamepad.connected && now - lastPadMs >= 40) {
        lastPadMs = now;
        pulseStandardGamepad(scaled, durationMs);
      }
    },
    playUiTone(kind) {
      if (muted || !audioCtx || audioCtx.state !== 'running') return;
      try {
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = kind === 'hover' ? 'sine' : 'triangle';

        const freqMap: Record<XrUiSoundKind, [number, number, number, number]> = {
          hover: [640, 720, 0.032, 0.035],
          press: [480, 620, 0.055, 0.05],
          release: [760, 580, 0.04, 0.04],
          confirm: [540, 860, 0.08, 0.095],
        };
        const [f0, f1, amp, dur] = freqMap[kind];
        osc.frequency.setValueAtTime(f0, now);
        osc.frequency.exponentialRampToValueAtTime(f1, now + dur);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(amp, now + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        osc.connect(gain).connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.01);
      } catch {
        // ignore audio scheduling edge cases
      }
    },
  };
}
