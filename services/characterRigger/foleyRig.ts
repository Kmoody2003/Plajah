/**
 * foleyRig.ts — Character-specific Physical Foley Sound & Wardrobe Rustle Rig.
 *
 * Binds `doc.voice.foley` (derived directly from Plajah Build fabrics & Forge armor presets:
 * `linen_light`, `silk_swish`, `leather_creak`, `heavy_cloth`, `plate_clink`, plus footwear materials)
 * to character footstep contact phases and cloth/body speed.
 *
 * Pure deterministic event detection works in Node tests; optional Web Audio procedural synthesis
 * gives instant audible feedback during Walk / Run / Jump in Character Rigger with zero external packs.
 */

import type { PlajahCharacterDoc } from '../../playkit/character/holisticRig';

export type FoleyProfile = PlajahCharacterDoc['voice']['foley'];

export interface FoleyEvent {
  kind: 'footstep' | 'cloth_rustle' | 'landing';
  material: string;
  gain: number;
  pitch: number;
}

export interface MotionFoleyInput {
  /** Locomotion phase in radians (from `ContractPoser.walk`). */
  phase: number;
  /** Horizontal speed in m/s (0 = still, ~1.6 = walk, ~5.5 = run). */
  speed: number;
  /** True on the frame the character touches down from a jump. */
  landed?: boolean;
  /** Optional cloth/spring velocity magnitude (m/s). */
  clothSpeed?: number;
}

/**
 * Pure deterministic motion-to-foley trigger tracker + optional Web Audio procedural synthesizer.
 */
export class CharacterFoleyRig {
  enabled = true;
  private lastHalfCycle = 0;
  private rustleCooldown = 0;
  private audioCtx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;

  reset(): void {
    this.lastHalfCycle = 0;
    this.rustleCooldown = 0;
  }

  /**
   * Step locomotion & cloth motion by `dt` seconds and return any physical foley events fired on this frame.
   */
  step(dt: number, input: MotionFoleyInput, profile: FoleyProfile): FoleyEvent[] {
    const events: FoleyEvent[] = [];
    this.rustleCooldown = Math.max(0, this.rustleCooldown - dt);

    if (input.landed) {
      events.push({
        kind: 'landing',
        material: profile.footstepMaterial,
        gain: 0.72,
        pitch: profile.footstepMaterial === 'armoured_sabaton' ? 0.85 : 0.92,
      });
      events.push({
        kind: 'cloth_rustle',
        material: profile.clothRustleProfile,
        gain: 0.55,
        pitch: 1.0,
      });
    }

    if (input.speed > 0.25) {
      // Two foot plants per full 2π walk cycle (left & right contact)
      const halfCycle = Math.floor(input.phase / Math.PI);
      if (halfCycle > this.lastHalfCycle) {
        this.lastHalfCycle = halfCycle;
        const speedGain = Math.min(1, 0.28 + input.speed * 0.11);
        events.push({
          kind: 'footstep',
          material: profile.footstepMaterial,
          gain: Math.round(speedGain * 100) / 100,
          pitch: halfCycle % 2 === 0 ? 0.97 : 1.04,
        });
      }
    }

    const effClothSpeed = input.clothSpeed ?? input.speed;
    if (effClothSpeed > 0.9 && this.rustleCooldown <= 0) {
      this.rustleCooldown = Math.max(0.18, 0.52 - effClothSpeed * 0.05);
      const gain = Math.min(0.65, 0.14 + effClothSpeed * 0.08);
      events.push({
        kind: 'cloth_rustle',
        material: profile.clothRustleProfile,
        gain: Math.round(gain * 100) / 100,
        pitch: profile.clothRustleProfile === 'silk_swish' ? 1.35 : profile.clothRustleProfile === 'leather_creak' ? 0.72 : 1.0,
      });
    }

    if (this.enabled && events.length) {
      for (const ev of events) this.playProcedural(ev);
    }
    return events;
  }

  /** Synthesize crisp zero-dependency physical foley via Web Audio API when running in a browser. */
  playProcedural(ev: FoleyEvent): void {
    if (typeof window === 'undefined') return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    try {
      if (!this.audioCtx) this.audioCtx = new AC();
      if (this.audioCtx.state === 'suspended') return; // Wait until user gesture unlocks audio
      const ctx = this.audioCtx;
      const now = ctx.currentTime;

      if (!this.noiseBuf) {
        const len = Math.floor(ctx.sampleRate * 0.4);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      }

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      if (ev.kind === 'footstep' || ev.kind === 'landing') {
        filter.type = ev.material === 'armoured_sabaton' ? 'bandpass' : 'lowpass';
        const baseFreq =
          ev.material === 'armoured_sabaton' ? 1450
            : ev.material === 'heavy_boot' ? 380
              : ev.material === 'leather_boot' ? 440
                : ev.material === 'barefoot' ? 260 : 340;
        filter.frequency.setValueAtTime(baseFreq * ev.pitch, now);
        filter.Q.setValueAtTime(ev.material === 'armoured_sabaton' ? 6.0 : 1.2, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.01, ev.gain * 0.22), now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0005, now + (ev.kind === 'landing' ? 0.16 : 0.095));
      } else {
        filter.type = 'bandpass';
        const freq =
          ev.material === 'silk_swish' ? 3200
            : ev.material === 'linen_light' ? 2100
              : ev.material === 'leather_creak' ? 620
                : ev.material === 'plate_clink' ? 2850 : 1250;
        filter.frequency.setValueAtTime(freq * ev.pitch, now);
        filter.Q.setValueAtTime(ev.material === 'plate_clink' ? 9.5 : ev.material === 'leather_creak' ? 4.2 : 1.4, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.01, ev.gain * 0.14), now + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.18);
      }

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.22);
    } catch { /* ignore headless / blocked audio */ }
  }

  /** Call inside a click handler so Web Audio unlocks cleanly on user interaction. */
  unlockAudio(): void {
    if (typeof window === 'undefined') return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!this.audioCtx) this.audioCtx = new AC();
    if (this.audioCtx.state === 'suspended') void this.audioCtx.resume().catch(() => {});
  }
}
